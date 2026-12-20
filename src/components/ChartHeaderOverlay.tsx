import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import {
  SymbolInfo,
  Candle,
  ChartSettings,
  SmcMtfSettings,
  BrokerSpreadInfo,
  BrokerHmrStatus,
} from '../types';
import { TabType } from './SmcMtfModal';
import { TIMEFRAMES } from '../constants/symbols';
import { formatPrice } from '../utils/formatters';
import { PairIcon } from './PairIcon';
import { SkeletonLine } from './SkeletonLoader';
import {
  ChevronDown,
  Download,
  Eye,
  EyeOff,
  HandHeart,
  RefreshCw,
  Settings,
  Trash2,
} from 'lucide-react';
import { checkIsAppInstalled } from '../hooks/usePWAInstall';
import { triggerTrakteerDonation } from '../services/trakteerService';
import { getUnifiedLayerTokens, normalizeSmcLayerId, SmcLayerId } from '../utils/objectLayerOrder';
import { isChartMtfIndicatorActive } from '../utils/chartTimeframeUtils';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

export interface ChartTopHudLayout {
  totalHeightPx: number;
  row1BottomPx: number;
  leftHudRightPx: number;
}

interface ChartHeaderOverlayProps {
  currentSymbol: SymbolInfo;
  onOpenSymbolPage: () => void;
  granularity?: number;
  onOpenTimeframeModal?: () => void;
  livePrice: number | null;
  openPrice: number | null;
  brokerSpread?: BrokerSpreadInfo | null;
  brokerHmr?: BrokerHmrStatus | null;
  onOpenHmrModal?: () => void;
  hoveredCandle?: Candle | null;
  chartSettings?: ChartSettings;
  onOpenPwaModal?: () => void;
  isAppInstalled?: boolean;
  hasPwaUpdate?: boolean;
  onUpdatePwa?: () => void;
  onOpenDonation?: () => void;
  smcSettings?: SmcMtfSettings;
  onUpdateSmcSettings?: (settings: Partial<SmcMtfSettings>) => void;
  onOpenSmcModal?: (tab: TabType) => void;
  hideIndicators?: boolean;
  quickTradeSlot?: React.ReactNode;
  priceScaleWidth?: number;
  onOverlayHeightChange?: (heightPx: number) => void;
  onHudLayoutChange?: (layout: ChartTopHudLayout) => void;
}

export const ChartHeaderOverlay: React.FC<ChartHeaderOverlayProps> = React.memo(({
  currentSymbol,
  onOpenSymbolPage,
  granularity,
  onOpenTimeframeModal,
  livePrice,
  openPrice,
  brokerSpread = null,
  brokerHmr = null,
  onOpenHmrModal,
  hoveredCandle,
  chartSettings,
  onOpenPwaModal,
  isAppInstalled = false,
  hasPwaUpdate = false,
  onUpdatePwa,
  onOpenDonation,
  smcSettings,
  onUpdateSmcSettings,
  onOpenSmcModal,
  hideIndicators = false,
  quickTradeSlot,
  priceScaleWidth = 74,
  onOverlayHeightChange,
  onHudLayoutChange,
}) => {
  const [isUpdating, setIsUpdating] = useState<boolean>(false);
  const [selectedIndicatorId, setSelectedIndicatorId] = useState<string | null>(null);
  const [isIndicatorsExpanded, setIsIndicatorsExpanded] = useState<boolean>(false);
  const indicatorLegendRef = useRef<HTMLDivElement>(null);
  const headerRootRef = useRef<HTMLDivElement>(null);
  const row1Ref = useRef<HTMLDivElement>(null);
  const priceHudRef = useRef<HTMLDivElement>(null);
  const lastReportedLayoutRef = useRef<ChartTopHudLayout>({
    totalHeightPx: -1,
    row1BottomPx: -1,
    leftHudRightPx: -1,
  });
  const prefersReduced = useReducedMotion();

  const hasQuickTradeSlot = Boolean(quickTradeSlot);
  const showOHLC = chartSettings?.showOHLCHeader ?? true;

  useEffect(() => {
    if (!onOverlayHeightChange && !onHudLayoutChange) return;
    const el = headerRootRef.current;
    if (!el) {
      onOverlayHeightChange?.(0);
      onHudLayoutChange?.({ totalHeightPx: 0, row1BottomPx: 0, leftHudRightPx: 0 });
      return;
    }
    const update = () => {
      const parentRect = el.parentElement?.getBoundingClientRect();
      const rect = el.getBoundingClientRect();
      const parentTop = parentRect ? parentRect.top : 0;
      const parentLeft = parentRect ? parentRect.left : 0;
      const topRel = parentRect ? Math.max(8, rect.top - parentTop) : 8;
      const totalHeightPx = Math.ceil(topRel + rect.height + 6);

      const row1Rect = row1Ref.current?.getBoundingClientRect();
      const row1BottomPx = row1Rect
        ? Math.ceil(Math.max(0, row1Rect.bottom - parentTop) + 6)
        : totalHeightPx;

      const priceRect = priceHudRef.current?.getBoundingClientRect();
      const legendRect = indicatorLegendRef.current?.getBoundingClientRect();
      const priceRight = priceRect && priceRect.width > 0 ? priceRect.right - parentLeft : 0;
      const legendRight = legendRect && legendRect.width > 0 ? legendRect.right - parentLeft : 0;
      const leftHudRightPx = Math.ceil(Math.max(0, priceRight, legendRight));

      const prev = lastReportedLayoutRef.current;
      if (prev.totalHeightPx !== totalHeightPx) {
        onOverlayHeightChange?.(totalHeightPx);
      }
      if (
        prev.totalHeightPx !== totalHeightPx ||
        prev.row1BottomPx !== row1BottomPx ||
        prev.leftHudRightPx !== leftHudRightPx
      ) {
        const nextLayout = { totalHeightPx, row1BottomPx, leftHudRightPx };
        lastReportedLayoutRef.current = nextLayout;
        onHudLayoutChange?.(nextLayout);
      }
    };
    update();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', update);
      return () => {
        window.removeEventListener('resize', update);
        lastReportedLayoutRef.current = { totalHeightPx: -1, row1BottomPx: -1, leftHudRightPx: -1 };
        onOverlayHeightChange?.(0);
        onHudLayoutChange?.({ totalHeightPx: 0, row1BottomPx: 0, leftHudRightPx: 0 });
      };
    }
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (row1Ref.current) ro.observe(row1Ref.current);
    if (priceHudRef.current) ro.observe(priceHudRef.current);
    if (indicatorLegendRef.current) ro.observe(indicatorLegendRef.current);
    return () => {
      ro.disconnect();
      lastReportedLayoutRef.current = { totalHeightPx: -1, row1BottomPx: -1, leftHudRightPx: -1 };
      onOverlayHeightChange?.(0);
      onHudLayoutChange?.({ totalHeightPx: 0, row1BottomPx: 0, leftHudRightPx: 0 });
    };
  }, [onOverlayHeightChange, onHudLayoutChange, hasQuickTradeSlot, showOHLC, isIndicatorsExpanded, selectedIndicatorId, smcSettings, Boolean(brokerSpread), Boolean(brokerHmr), brokerHmr?.severity]);

  useEffect(() => {
    if (isUpdating) {
      const timer = setTimeout(() => {
        window.location.reload();
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [isUpdating]);

  useEffect(() => {
    if (!selectedIndicatorId && !isIndicatorsExpanded) return;
    const handlePointerDownOutside = (e: PointerEvent) => {
      if (
        indicatorLegendRef.current &&
        !indicatorLegendRef.current.contains(e.target as Node)
      ) {
        setSelectedIndicatorId(null);
        setIsIndicatorsExpanded(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    return () => document.removeEventListener('pointerdown', handlePointerDownOutside);
  }, [selectedIndicatorId, isIndicatorsExpanded]);

  const activeIndicators = useMemo(() => {
    if (!smcSettings?.enabled) return [];
    const list: Array<{
      id: string;
      tab: TabType;
      title: string;
      removePatch: Partial<SmcMtfSettings>;
    }> = [];

    if (isChartMtfIndicatorActive(smcSettings, 'ob', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'ob',
        tab: 'ob',
        title: 'Order Block',
        removePatch: { showOBs: false, showBBs: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'liq', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'liq',
        tab: 'liq',
        title: 'Likuiditas',
        removePatch: { showLiquidity: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'fvg', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'fvg',
        tab: 'fvg',
        title: 'Fair Value Gap',
        removePatch: { show_fvg: false, show_fvg2: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'fib', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'fib',
        tab: 'fib',
        title: 'Fibonacci',
        removePatch: { showFibInput: false, showFib2Input: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'tl', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'tl',
        tab: 'tl',
        title: 'Garis Tren',
        removePatch: { showTrendlines: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'sr', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'sr',
        tab: 'sr',
        title: 'Support & Resistance',
        removePatch: { showSR: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'ocl', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'ocl',
        tab: 'ocl',
        title: 'OCL (Open Close)',
        removePatch: { showOcl: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'daily_bias', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'daily_bias',
        tab: 'daily_bias',
        title: 'Daily Bias',
        removePatch: { showDailyBias: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'kramat', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'kramat',
        tab: 'kramat',
        title: 'Arus Trend',
        removePatch: { showKramat: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'vp', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'vp',
        tab: 'vp',
        title: 'Volume Transaksi',
        removePatch: { showVolumeProfile: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'obos', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'obos',
        tab: 'obos',
        title: 'Overbought / Oversold',
        removePatch: { showObOs: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'butterfly', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'butterfly',
        tab: 'butterfly',
        title: 'Patterns',
        removePatch: { showButterfly: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'candle_patterns', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'candle_patterns',
        tab: 'candle_patterns',
        title: 'Candle Patterns',
        removePatch: { showCandlePatterns: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'bbma', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'bbma',
        tab: 'bbma',
        title: 'BBMA Oma Ally',
        removePatch: { showBbma: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'ma', { ignoreMasterEnabled: true })) {
      list.push({
        id: 'ma',
        tab: 'ma',
        title: 'Moving Average',
        removePatch: { showMovingAverages: false },
      });
    }
    if (smcSettings.showSessions) {
      list.push({
        id: 'session',
        tab: 'session',
        title: 'Sesi Killzone',
        removePatch: { showSessions: false },
      });
    }
    if (smcSettings.showRallySmc) {
      list.push({
        id: 'rally_smc',
        tab: 'rally_smc',
        title: 'Rally SMC Pro',
        removePatch: { showRallySmc: false },
      });
    }
    if (isChartMtfIndicatorActive(smcSettings, 'market_structure')) {
      list.push({
        id: 'market_structure',
        tab: 'market_structure',
        title: 'Market Structure',
        removePatch: { showMarketStructure: false },
      });
    }

    const hiddenSet = new Set(
      (smcSettings.hiddenLayerIds || []).map((id) => normalizeSmcLayerId(id) || id)
    );
    const activeIds = list
      .map((item) => normalizeSmcLayerId(item.id))
      .filter((id): id is SmcLayerId => Boolean(id));
    const orderedTokens = getUnifiedLayerTokens(smcSettings.layerOrder, activeIds, []);
    const orderRank = new Map<string, number>();
    orderedTokens.forEach((tok, idx) => {
      if (tok.startsWith('smc:')) {
        orderRank.set(tok.slice(4), idx);
      }
    });

    return list
      .map((item) => ({
        ...item,
        isHidden: hideIndicators || hiddenSet.has(item.id),
      }))
      .sort((a, b) => (orderRank.get(a.id) ?? 999) - (orderRank.get(b.id) ?? 999));
  }, [smcSettings, hideIndicators]);

  useEffect(() => {
    if (
      selectedIndicatorId &&
      !activeIndicators.some((item) => item.id === selectedIndicatorId)
    ) {
      setSelectedIndicatorId(null);
    }
    if (activeIndicators.length <= 2 && isIndicatorsExpanded) {
      setIsIndicatorsExpanded(false);
    }
  }, [activeIndicators, selectedIndicatorId, isIndicatorsExpanded]);

  const visibleIndicators = activeIndicators.slice(0, 2);
  const hiddenIndicators = activeIndicators.slice(2);

  const isCrosshairActive = Boolean(hoveredCandle && typeof hoveredCandle.close === 'number');
  const activeDecimals = chartSettings && chartSettings.precision >= 0 ? chartSettings.precision : currentSymbol.decimals;

  const cOpen = isCrosshairActive
    ? (hoveredCandle?.open ?? 0)
    : (openPrice && openPrice > 0
        ? openPrice
        : (livePrice
            ? (livePrice / (1 + (currentSymbol.defaultChange || 0) / 100))
            : (currentSymbol.defaultPrice || 0)));

  const cClose = isCrosshairActive
    ? (hoveredCandle?.close ?? 0)
    : (livePrice ?? (currentSymbol.defaultPrice || 4533.23));

  const priceChange = cOpen > 0 ? cClose - cOpen : 0;
  const priceChangePct = cOpen > 0 ? (priceChange / cOpen) * 100 : 0;
  const isPositive = priceChange >= 0;
  const changeColor = isPositive ? 'text-[#089981]' : 'text-[#f23645]';

  const timeframeLabel = granularity
    ? (TIMEFRAMES.find((t) => t.value === granularity)?.label || (granularity < 60 ? `${granularity}s` : granularity < 3600 ? `${Math.round(granularity / 60)}m` : granularity < 86400 ? `${Math.round(granularity / 3600)}h` : granularity < 604800 ? '1d' : '1w'))
    : null;

  const safeRightOffset = Math.max(8, (priceScaleWidth || 74) + 6);

  return (
    <div
      ref={headerRootRef}
      id="chart_header_overlay"
      style={{
        top: 'max(8px, env(safe-area-inset-top, 8px))',
        right: `${safeRightOffset}px`,
      }}
      className="absolute left-2 sm:left-3 z-[38] select-none pointer-events-none flex flex-col items-start gap-1"
    >
      {/* Row 1: Pair & Timeframe Selector + MT5 Top One-Click Trade Bar (inline on md+, cleanly stacked on mobile) */}
      <div
        ref={row1Ref}
        className="w-full flex flex-col md:flex-row md:flex-wrap md:items-center md:justify-between gap-1.5 pointer-events-none shrink-0"
      >
        <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar max-w-full pointer-events-auto">
          {/* Pair Selector Pill */}
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={onOpenSymbolPage}
            title="Pilih instrumen"
            className="h-[28px] flex items-center gap-1.5 cursor-pointer fintech-chip hover:border-[#b5ada0] dark:hover:border-[#4a423a] text-[#121110] dark:text-[#f5f2eb] px-2.5 rounded-lg transition-all group shrink-0 whitespace-nowrap"
          >
            <PairIcon symbol={currentSymbol} size="sm" variant="single" className="shrink-0" />
            <div className="flex items-center gap-1.5 whitespace-nowrap">
              <span className={`text-[11px] sm:text-[11.5px] font-black text-[#121110] dark:text-[#f5f2eb] tracking-tight transition-colors leading-none ${currentSymbol.isBrokerLive ? '' : 'uppercase'} font-mono-num`}>
                {currentSymbol.code}
              </span>
              <span className={`text-[9.5px] text-[#716d66] dark:text-[#a69e91] font-medium hidden ${quickTradeSlot ? 'lg:inline' : 'md:inline'}`}>
                · {currentSymbol.nameId || currentSymbol.name}
              </span>
            </div>
          </motion.button>

          {/* Timeframe Selector Pill */}
          {timeframeLabel && onOpenTimeframeModal && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={onOpenTimeframeModal}
              title="Pilih timeframe"
              className="h-[28px] flex items-center justify-center px-2 sm:px-2.5 cursor-pointer fintech-chip hover:border-[#b5ada0] dark:hover:border-[#4a423a] text-[#121110] dark:text-[#f5f2eb] rounded-lg font-extrabold text-[11px] font-mono-num transition-all shrink-0 whitespace-nowrap"
            >
              {timeframeLabel}
            </motion.button>
          )}

          {/* Download APK Quick Action */}
          <AnimatePresence>
            {!isAppInstalled && !(typeof window !== 'undefined' && checkIsAppInstalled()) && onOpenPwaModal && !hasPwaUpdate && (
              <motion.button
                id="btn_header_install_pwa_apk"
                type="button"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8, width: 0, paddingLeft: 0, paddingRight: 0 }}
                transition={{ duration: 0.2 }}
                whileTap={{ scale: 0.95 }}
                onClick={onOpenPwaModal}
                title="Pasang APK"
                className={`h-[28px] flex items-center gap-1 px-2 sm:px-2.5 cursor-pointer active:scale-95 rounded-lg font-bold text-[10px] sm:text-[10.5px] font-mono-num transition-all shrink-0 whitespace-nowrap group ${BTN_PRIMARY_FINTECH}`}
              >
                <Download className="w-3 h-3 shrink-0 group-hover:translate-y-0.5 transition-transform" />
                <span className="font-mono-num uppercase tracking-tight">APK</span>
              </motion.button>
            )}
          </AnimatePresence>

          {/* PWA / APK Update Available Action Button */}
          <AnimatePresence>
            {hasPwaUpdate && onUpdatePwa && (
              <motion.button
                id="btn_header_pwa_update"
                type="button"
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8, width: 0, paddingLeft: 0, paddingRight: 0 }}
                transition={{ duration: 0.2 }}
                whileTap={{ scale: 0.95 }}
                onClick={async () => {
                  if (isUpdating) return;
                  setIsUpdating(true);
                  try {
                    await onUpdatePwa();
                  } catch (err) {
                    console.error('Update PWA error:', err);
                    window.location.reload();
                  }
                }}
                disabled={isUpdating}
                title="Pembaruan Aplikasi Tersedia"
                className={`h-[28px] flex items-center gap-1 px-2 sm:px-2.5 cursor-pointer active:scale-95 disabled:opacity-90 rounded-lg font-bold text-[10px] sm:text-[10.5px] font-mono-num transition-all shrink-0 whitespace-nowrap group ${BTN_PRIMARY_FINTECH} ${isUpdating ? 'mfx-btn-skeleton !opacity-95' : ''}`}
              >
                <RefreshCw className={`w-3 h-3 shrink-0 ${isUpdating ? '' : 'group-hover:rotate-180 transition-transform duration-500'}`} />
                <span className="font-mono-num uppercase tracking-tight">{isUpdating ? 'UPDATING...' : 'UPDATE'}</span>
              </motion.button>
            )}
          </AnimatePresence>

          {/* Trakteer Donation Action Button */}
          <motion.button
            id="btn_header_trakteer_donasi"
            type="button"
            animate={
              prefersReduced
                ? undefined
                : {
                    rotate: [0, -7, 7, -6, 6, -3, 3, 0],
                    x: [0, -1.5, 1.5, -1.2, 1.2, -0.6, 0.6, 0],
                  }
            }
            transition={{
              duration: 0.65,
              repeat: Infinity,
              repeatDelay: 2,
              ease: 'easeInOut',
            }}
            whileTap={{ scale: 0.95 }}
            onClick={() => {
              if (onOpenDonation) {
                onOpenDonation();
              } else {
                triggerTrakteerDonation();
              }
            }}
            title="Buka Halaman Donasi Komunitas MasterFX"
            aria-label="Buka Halaman Donasi Komunitas MasterFX"
            className={`h-[28px] flex items-center justify-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 cursor-pointer active:scale-95 rounded-lg font-bold text-[10px] sm:text-[10.5px] font-mono-num transition-colors shrink-0 whitespace-nowrap group select-none will-change-transform ${BTN_PRIMARY_FINTECH}`}
          >
            <HandHeart
              className="w-3.5 h-3.5 shrink-0 group-hover:scale-110 transition-transform"
              aria-hidden="true"
            />
            <span className="font-mono-num uppercase tracking-tight font-extrabold text-[10px] sm:text-[10.5px]">DONASI</span>
          </motion.button>
        </div>

        {/* MT5 One-Click Buy / Sell Quick Trade Bar at Top of Chart */}
        {quickTradeSlot && (
          <div className="w-full md:w-auto flex items-center justify-start md:justify-end pointer-events-none max-w-full">
            {quickTradeSlot}
          </div>
        )}
      </div>

      {/* Row 2: Live Price HUD Bar */}
      {showOHLC && (
        <div
          ref={priceHudRef}
          className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 w-fit max-w-full px-1 py-0.5 bg-transparent pointer-events-none [text-shadow:0_1px_2px_rgba(246,242,233,0.95)] dark:[text-shadow:0_1px_2px_rgba(15,14,13,0.95)]"
        >
          {/* Main Price display */}
          {!isCrosshairActive && (livePrice === null || livePrice <= 0) ? (
            <div className="inline-flex items-center gap-1.5 py-0.5">
              <SkeletonLine className="h-3.5 w-16" />
              <SkeletonLine className="h-3 w-10" />
            </div>
          ) : (
            <>
              <div className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
                <span className={`text-[12px] font-black font-mono-num tracking-tight ${changeColor}`}>
                  {formatPrice(cClose, activeDecimals)}
                </span>
                <span className={`text-[10px] font-bold font-mono-num ${changeColor}`}>
                  {isPositive ? '+' : ''}
                  {(typeof priceChangePct === 'number' && !isNaN(priceChangePct) ? priceChangePct : 0).toFixed(2)}%
                </span>
              </div>

              {(brokerSpread || brokerHmr) && (
                <>
                  <span
                    className="hidden sm:inline-block w-[1px] h-2.5 self-center bg-[#b8afa0]/70 dark:bg-[#4a423a]/80 shrink-0"
                    aria-hidden="true"
                  />
                  <div className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 max-w-full">
                    {brokerSpread && (
                      <span
                        id="chart_header_broker_spread"
                        title={`Broker ${brokerSpread.brokerSymbol} · Sell (Bid) ${formatPrice(brokerSpread.bid, brokerSpread.digits)} · Buy (Ask) ${formatPrice(brokerSpread.ask, brokerSpread.digits)} · Spread ${brokerSpread.spreadFormatted} (${brokerSpread.spreadPoints} pt)`}
                        className="inline-flex items-baseline gap-1 whitespace-nowrap font-mono-num"
                      >
                        <span className="text-[9.5px] font-bold uppercase tracking-tight text-[#5c564e] dark:text-[#b5ada0]">
                          Spread
                        </span>
                        <span className="text-[10.5px] font-extrabold text-[#ea580c] dark:text-[#fb923c] tabular-nums">
                          {brokerSpread.spreadFormatted}
                        </span>
                      </span>
                    )}
                    {brokerSpread && brokerHmr && (
                      <span
                        className="w-[1px] h-2.5 self-center bg-[#b8afa0]/70 dark:bg-[#4a423a]/80 shrink-0"
                        aria-hidden="true"
                      />
                    )}
                    {brokerHmr && (
                      <button
                        id="chart_header_broker_hmr"
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenHmrModal?.();
                        }}
                        title={`${brokerHmr.profile.displayName} · ${brokerHmr.headline} — Klik untuk detail aturan HMR`}
                        className={`pointer-events-auto inline-flex items-center gap-1 whitespace-nowrap font-mono-num cursor-pointer transition-opacity hover:opacity-80 ${
                          brokerHmr.severity === 'active'
                            ? 'text-[#dc2626] dark:text-[#f87171]'
                            : brokerHmr.severity === 'imminent'
                              ? 'text-[#ea580c] dark:text-[#fb923c]'
                              : brokerHmr.severity === 'upcoming'
                                ? 'text-[#d97706] dark:text-[#fbbf24]'
                                : 'text-[#059669] dark:text-[#34d399]'
                        }`}
                      >
                        {brokerHmr.severity === 'active' && (
                          <span className="relative flex h-1.5 w-1.5 shrink-0">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#dc2626] opacity-75" />
                            <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-[#dc2626]" />
                          </span>
                        )}
                        {brokerHmr.severity === 'imminent' && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#ea580c] shrink-0" />
                        )}
                        <span className="text-[9.5px] font-black uppercase tracking-tight">
                          {brokerHmr.severity === 'active'
                            ? `HMR ${brokerHmr.marginMultiplier > 1 ? `${brokerHmr.marginMultiplier}×` : `1:${brokerHmr.hmrCapLeverage}`}`
                            : brokerHmr.severity === 'imminent'
                              ? `HMR ${brokerHmr.countdownLabel}`
                              : brokerHmr.severity === 'upcoming'
                                ? `HMR ${brokerHmr.countdownLabel}`
                                : brokerHmr.severity === 'exempt'
                                  ? 'HMR KEBAL'
                                  : 'HMR AMAN'}
                        </span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* Row 3: Active Indicators Text Legend (Below Price, Max 2 + Inline Downward Text Expansion) */}
      {activeIndicators.length > 0 && (
        <div
          id="chart_active_indicators_legend"
          ref={indicatorLegendRef}
          className="flex flex-col items-start gap-0.5 max-w-full pointer-events-none"
        >
          {visibleIndicators.map((item) => {
            const isSelected = selectedIndicatorId === item.id;
            return (
              <div
                key={item.id}
                onPointerDown={(e) => e.stopPropagation()}
                className={`inline-flex items-center rounded-lg overflow-hidden transition-all pointer-events-auto bg-transparent border border-transparent ${
                  item.isHidden && !isSelected ? 'opacity-50' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setSelectedIndicatorId((prev) => (prev === item.id ? null : item.id));
                  }}
                  title={`${item.title}${item.isHidden ? ' (Disembunyikan)' : ''} — Tekan untuk pengaturan atau hapus`}
                  aria-expanded={isSelected}
                  className={`py-[1px] px-1 text-[10.5px] sm:text-[11px] font-bold font-sans tracking-tight leading-tight cursor-pointer whitespace-nowrap text-left transition-colors inline-flex items-center gap-1 bg-transparent ${
                    isSelected
                      ? 'text-[#ea580c] dark:text-[#fb923c]'
                      : 'text-[#121110]/90 dark:text-[#f5f2eb]/90 hover:text-[#ea580c] dark:hover:text-[#fb923c] [text-shadow:0_1px_2px_rgba(246,242,233,0.95)] dark:[text-shadow:0_1px_2px_rgba(15,14,13,0.95)]'
                  }`}
                >
                  <span>{item.title}</span>
                  {item.isHidden && <EyeOff className="w-2.5 h-2.5 text-[#ea580c] shrink-0" />}
                </button>

                {isSelected && (
                  <div className="flex items-center border-l border-[#ded6c5] dark:border-[#302b26]">
                    {onUpdateSmcSettings && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const prevHidden = smcSettings?.hiddenLayerIds || [];
                          const nextHidden = item.isHidden
                            ? prevHidden.filter((hid) => (normalizeSmcLayerId(hid) || hid) !== item.id)
                            : [...prevHidden, item.id];
                          onUpdateSmcSettings({ hiddenLayerIds: nextHidden });
                        }}
                        title={item.isHidden ? `Tampilkan ${item.title}` : `Sembunyikan ${item.title}`}
                        aria-label={item.isHidden ? `Tampilkan ${item.title}` : `Sembunyikan ${item.title}`}
                        className="w-[22px] h-[22px] flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer"
                      >
                        {item.isHidden ? <EyeOff className="w-3 h-3 text-[#ea580c]" /> : <Eye className="w-3 h-3" />}
                      </button>
                    )}

                    {onOpenSmcModal && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedIndicatorId(null);
                          setIsIndicatorsExpanded(false);
                          onOpenSmcModal(item.tab);
                        }}
                        title={`Pengaturan ${item.title}`}
                        aria-label={`Pengaturan ${item.title}`}
                        className="w-[22px] h-[22px] flex items-center justify-center border-l border-[#ded6c5] dark:border-[#302b26] text-[#716d66] dark:text-[#a69e91] hover:bg-[#ea580c] hover:text-[#faf7ef] transition-colors cursor-pointer"
                      >
                        <Settings className="w-3 h-3" />
                      </button>
                    )}

                    {onUpdateSmcSettings && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedIndicatorId(null);
                          onUpdateSmcSettings(item.removePatch);
                        }}
                        title={`Hapus ${item.title}`}
                        aria-label={`Hapus ${item.title}`}
                        className="w-[22px] h-[22px] flex items-center justify-center border-l border-[#ded6c5] dark:border-[#302b26] text-[#716d66] dark:text-[#a69e91] hover:bg-[#dc2626] hover:text-[#faf7ef] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Expanded Indicators rendered inline as plain text (no dropdown box) */}
          <AnimatePresence initial={false}>
            {isIndicatorsExpanded && hiddenIndicators.length > 0 && (
              <motion.div
                id="chart_indicators_expanded_list"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.14 }}
                className="flex flex-col items-start gap-0.5 max-w-full pointer-events-none"
              >
                {hiddenIndicators.map((item) => {
                  const isSelected = selectedIndicatorId === item.id;
                  return (
                    <div
                      key={item.id}
                      onPointerDown={(e) => e.stopPropagation()}
                      className={`inline-flex items-center rounded-lg overflow-hidden transition-all pointer-events-auto bg-transparent border border-transparent ${
                        item.isHidden && !isSelected ? 'opacity-50' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedIndicatorId((prev) => (prev === item.id ? null : item.id));
                        }}
                        title={`${item.title}${item.isHidden ? ' (Disembunyikan)' : ''} — Tekan untuk pengaturan atau hapus`}
                        aria-expanded={isSelected}
                        className={`py-[1px] px-1 text-[10.5px] sm:text-[11px] font-bold font-sans tracking-tight leading-tight cursor-pointer whitespace-nowrap text-left transition-colors inline-flex items-center gap-1 bg-transparent ${
                          isSelected
                            ? 'text-[#ea580c] dark:text-[#fb923c]'
                            : 'text-[#121110]/90 dark:text-[#f5f2eb]/90 hover:text-[#ea580c] dark:hover:text-[#fb923c] [text-shadow:0_1px_2px_rgba(246,242,233,0.95)] dark:[text-shadow:0_1px_2px_rgba(15,14,13,0.95)]'
                        }`}
                      >
                        <span>{item.title}</span>
                        {item.isHidden && <EyeOff className="w-2.5 h-2.5 text-[#ea580c] shrink-0" />}
                      </button>

                      {isSelected && (
                        <div className="flex items-center border-l border-[#ded6c5] dark:border-[#302b26]">
                          {onUpdateSmcSettings && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const prevHidden = smcSettings?.hiddenLayerIds || [];
                                const nextHidden = item.isHidden
                                  ? prevHidden.filter((hid) => (normalizeSmcLayerId(hid) || hid) !== item.id)
                                  : [...prevHidden, item.id];
                                onUpdateSmcSettings({ hiddenLayerIds: nextHidden });
                              }}
                              title={item.isHidden ? `Tampilkan ${item.title}` : `Sembunyikan ${item.title}`}
                              aria-label={item.isHidden ? `Tampilkan ${item.title}` : `Sembunyikan ${item.title}`}
                              className="w-[22px] h-[22px] flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer"
                            >
                              {item.isHidden ? <EyeOff className="w-3 h-3 text-[#ea580c]" /> : <Eye className="w-3 h-3" />}
                            </button>
                          )}

                          {onOpenSmcModal && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedIndicatorId(null);
                                setIsIndicatorsExpanded(false);
                                onOpenSmcModal(item.tab);
                              }}
                              title={`Pengaturan ${item.title}`}
                              aria-label={`Pengaturan ${item.title}`}
                              className="w-[22px] h-[22px] flex items-center justify-center border-l border-[#ded6c5] dark:border-[#302b26] text-[#716d66] dark:text-[#a69e91] hover:bg-[#ea580c] hover:text-[#faf7ef] transition-colors cursor-pointer"
                            >
                              <Settings className="w-3 h-3" />
                            </button>
                          )}

                          {onUpdateSmcSettings && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedIndicatorId(null);
                                onUpdateSmcSettings(item.removePatch);
                              }}
                              title={`Hapus ${item.title}`}
                              aria-label={`Hapus ${item.title}`}
                              className="w-[22px] h-[22px] flex items-center justify-center border-l border-[#ded6c5] dark:border-[#302b26] text-[#716d66] dark:text-[#a69e91] hover:bg-[#dc2626] hover:text-[#faf7ef] transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Arrow Expand / Collapse Toggle when active indicators exceed 2 */}
          {hiddenIndicators.length > 0 && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="flex flex-col items-start pointer-events-auto"
            >
              <button
                id="btn_toggle_more_indicators"
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setIsIndicatorsExpanded((prev) => {
                    const next = !prev;
                    if (!next && hiddenIndicators.some((item) => item.id === selectedIndicatorId)) {
                      setSelectedIndicatorId(null);
                    }
                    return next;
                  });
                }}
                aria-expanded={isIndicatorsExpanded}
                aria-label={
                  isIndicatorsExpanded
                    ? 'Sembunyikan indikator lainnya'
                    : `Tampilkan ${hiddenIndicators.length} indikator lainnya`
                }
                title={
                  isIndicatorsExpanded
                    ? 'Tutup daftar indikator'
                    : `Lihat ${hiddenIndicators.length} indikator lainnya`
                }
                className={`px-1 py-[1px] inline-flex items-center gap-0.5 rounded-lg border border-transparent bg-transparent transition-colors cursor-pointer [text-shadow:0_1px_2px_rgba(246,242,233,0.95)] dark:[text-shadow:0_1px_2px_rgba(15,14,13,0.95)] ${
                  isIndicatorsExpanded
                    ? 'text-[#ea580c] dark:text-[#fb923c]'
                    : 'text-[#121110]/90 dark:text-[#f5f2eb]/90 hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                }`}
              >
                <ChevronDown
                  className={`w-3 h-3 transition-transform duration-150 ${
                    isIndicatorsExpanded ? 'rotate-180' : ''
                  }`}
                />
                <span className="text-[10px] font-bold font-mono-num leading-tight">
                  +{hiddenIndicators.length}
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
});

ChartHeaderOverlay.displayName = 'ChartHeaderOverlay';
