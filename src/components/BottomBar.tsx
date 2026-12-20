import React, { useRef, useCallback, useState, useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  NavigationTab,
  SymbolInfo,
} from '../types';
import { BIQUOTE_SYMBOLS, resolveCanonicalSymbolCode, TIMEFRAMES } from '../constants/symbols';
import {
  PenLine,
  MoreHorizontal,
  Undo2,
  Redo2,
  Maximize,
  Minimize,
  Share,
  Settings,
  Layers,
  Rewind,
  Bell,
  X,
} from 'lucide-react';
import { MasterFxBrandLogo } from './MasterFxBrandLogo';
import { PairIcon } from './PairIcon';
import { BTN_TAB_ACTIVE_FINTECH } from '../utils/buttonStyles';
import { notificationService, NotificationStateSnapshot } from '../services/notificationService';
import {
  isRunningInHostBridgeIframe,
  requestParentPushToggle,
} from '../services/serverBridgeService';

export interface BottomBarProps {
  currentSymbol: SymbolInfo;
  onSelectSymbol: (symbol: SymbolInfo) => void;
  onOpenSymbolPage: () => void;
  currentGranularity: number;
  onSelectGranularity: (granularity: number) => void;
  onOpenTimeframeModal: () => void;
  activeTab: NavigationTab;
  onSelectTab: (tab: NavigationTab) => void;
  onOpenEconomicCalendar?: () => void;
  onToggleReplay?: () => void;
  onOpenChartSettings?: () => void;
  onOpenSmcModal?: () => void;
  onOpenIndicators?: () => void;
  activeIndicatorCount?: number;
  isIndicatorOpen?: boolean;
  onCaptureChart?: () => void;
  // Drawings / Pen controls
  isPenMode?: boolean;
  onTogglePenMode?: () => void;
  symbols?: SymbolInfo[];
  // Undo / Redo on chart (TradingView UndoRedoState)
  canUndo?: boolean;
  canRedo?: boolean;
  undoText?: string;
  redoText?: string;
  onUndo?: () => void;
  onRedo?: () => void;
  // Fullscreen chart toggle
  isFullscreen?: boolean;
  onToggleFullscreen?: () => void;
  // Additional More Bottom Sheet Actions
  onOpenChartType?: () => void;
  onOpenObjectTree?: () => void;
  onOpenAiAnalysis?: () => void;
  // Unified Desktop Bottom Navigation Capsule (rendered inline between Pair/TF & Tools on lg+)
  inlineNavSlot?: React.ReactNode;
  // True when ReplayBar (or another lower dock row) is stacked directly beneath BottomBar
  hasLowerDock?: boolean;
}

function getSymbolDisplay(sym: SymbolInfo): string {
  return sym.code;
}

const ITEM_HEIGHT = 19;
const CONTAINER_HEIGHT = 54;
const CENTER_Y = (CONTAINER_HEIGHT - ITEM_HEIGHT) / 2;

export const BottomBar: React.FC<BottomBarProps> = React.memo(({
  currentSymbol,
  onSelectSymbol,
  onOpenSymbolPage,
  currentGranularity,
  onSelectGranularity,
  onOpenTimeframeModal,
  onToggleReplay,
  onOpenChartSettings,
  onOpenIndicators,
  activeIndicatorCount = 0,
  onCaptureChart,
  isPenMode = false,
  onTogglePenMode,
  symbols,
  canUndo = false,
  canRedo = false,
  undoText = '',
  redoText = '',
  onUndo,
  onRedo,
  isFullscreen = false,
  onToggleFullscreen,
  onOpenChartType,
  onOpenObjectTree,
  onOpenAiAnalysis,
  inlineNavSlot,
  hasLowerDock = false,
}) => {
  const [pairDragOffset, setPairDragOffset] = useState<number>(0);
  const [tfDragOffset, setTfDragOffset] = useState<number>(0);
  const [isMoreOpen, setIsMoreOpen] = useState<boolean>(false);
  const [notifSnap, setNotifSnap] = useState<NotificationStateSnapshot>(() => notificationService.getState());
  const [pushBusy, setPushBusy] = useState<boolean>(false);
  const [pushErrorToast, setPushErrorToast] = useState<string | null>(null);

  useEffect(() => {
    const unsub = notificationService.subscribe(setNotifSnap);
    return unsub;
  }, []);

  useEffect(() => {
    if (isMoreOpen) {
      notificationService.refreshPermissionState();
      void notificationService.refreshAll();
    } else {
      setPushErrorToast(null);
    }
  }, [isMoreOpen]);

  useEffect(() => {
    if (!pushErrorToast) return;
    const t = window.setTimeout(() => setPushErrorToast(null), 7000);
    return () => window.clearTimeout(t);
  }, [pushErrorToast]);

  const isBackgroundPushOn = Boolean(
    notifSnap.isPushSubscribed &&
      notifSnap.preferences.enabled &&
      notifSnap.permissionState === 'granted'
  );

  const handleActivatePush = async () => {
    if (pushBusy) return;
    setPushBusy(true);
    setPushErrorToast(null);
    try {
      const res = await notificationService.enablePushNotifications(true);
      if (res.ok) {
        if (!isRunningInHostBridgeIframe() && !notificationService.getState().preferences.enabled) {
          await notificationService.updatePreferences({ enabled: true });
        }
      } else if (res.error) {
        setPushErrorToast(res.error);
      }
    } finally {
      setPushBusy(false);
    }
  };

  const handleTogglePushSwitch = async () => {
    if (pushBusy) return;
    if (!isBackgroundPushOn) {
      await handleActivatePush();
      return;
    }
    setPushBusy(true);
    setPushErrorToast(null);
    try {
      if (isRunningInHostBridgeIframe()) {
        const res = await requestParentPushToggle(false);
        if (!res.ok && res.error) {
          setPushErrorToast(res.error);
        }
      } else {
        await notificationService.updatePreferences({ enabled: false });
      }
    } finally {
      setPushBusy(false);
    }
  };

  const { activeSymbols, safeSymbolIndex } = useMemo(() => {
    const rawPool = symbols && symbols.length > 0 ? symbols : BIQUOTE_SYMBOLS;
    const findMatchIndex = (pool: SymbolInfo[]): number => {
      const exactIdIdx = pool.findIndex((s) => s.id === currentSymbol.id);
      if (exactIdIdx >= 0) return exactIdIdx;

      const curCodeUpper = String(currentSymbol.code || '').trim().toUpperCase();
      const curBrokerUpper = String(currentSymbol.brokerSymbol || '').trim().toUpperCase();
      const exactCodeIdx = pool.findIndex(
        (s) =>
          s.code.toUpperCase() === curCodeUpper ||
          (curBrokerUpper && s.brokerSymbol && s.brokerSymbol.toUpperCase() === curBrokerUpper)
      );
      if (exactCodeIdx >= 0) return exactCodeIdx;

      const curCanon = resolveCanonicalSymbolCode(currentSymbol.code || currentSymbol.id);
      if (curCanon) {
        const canonTradableIdx = pool.findIndex(
          (s) => s.tradeAllowed !== false && resolveCanonicalSymbolCode(s.code) === curCanon
        );
        if (canonTradableIdx >= 0) return canonTradableIdx;
        const canonIdx = pool.findIndex((s) => resolveCanonicalSymbolCode(s.code) === curCanon);
        if (canonIdx >= 0) return canonIdx;
      }
      return -1;
    };

    const matchedIdx = findMatchIndex(rawPool);
    if (matchedIdx >= 0) {
      return { activeSymbols: rawPool, safeSymbolIndex: matchedIdx };
    }
    return {
      activeSymbols: [currentSymbol, ...rawPool],
      safeSymbolIndex: 0,
    };
  }, [symbols, currentSymbol]);

  useEffect(() => {
    if (!isMoreOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMoreOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isMoreOpen]);

  const currentTfIndex = TIMEFRAMES.findIndex((t) => t.value === currentGranularity);
  const safeTfIndex = currentTfIndex >= 0 ? currentTfIndex : Math.max(0, TIMEFRAMES.findIndex((t) => t.value === 300));

  const pairTouchStartY = useRef<number>(0);
  const pairWheelThrottle = useRef<number>(0);
  const isPairDragging = useRef<boolean>(false);
  const pairMovedDistance = useRef<number>(0);
  const ignoreNextPairClickRef = useRef<boolean>(false);

  const tfTouchStartY = useRef<number>(0);
  const tfWheelThrottle = useRef<number>(0);
  const isTfDragging = useRef<boolean>(false);
  const tfMovedDistance = useRef<number>(0);
  const ignoreNextTfClickRef = useRef<boolean>(false);

  const triggerHaptic = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(8);
      }
    } catch {
      // ignore
    }
  }, []);

  const goToSymbolIndex = useCallback(
    (index: number) => {
      let targetIndex = index;
      if (targetIndex < 0) targetIndex = activeSymbols.length - 1;
      if (targetIndex >= activeSymbols.length) targetIndex = 0;
      triggerHaptic();
      onSelectSymbol(activeSymbols[targetIndex]);
    },
    [activeSymbols, onSelectSymbol]
  );

  const goToTfIndex = useCallback(
    (index: number) => {
      let targetIndex = index;
      if (targetIndex < 0) targetIndex = TIMEFRAMES.length - 1;
      if (targetIndex >= TIMEFRAMES.length) targetIndex = 0;
      triggerHaptic();
      onSelectGranularity(TIMEFRAMES[targetIndex].value);
    },
    [onSelectGranularity]
  );

  // Pair wheel touch & mouse handlers
  const handlePairTouchStart = (e: React.TouchEvent) => {
    pairTouchStartY.current = e.touches[0].clientY;
    pairMovedDistance.current = 0;
    isPairDragging.current = true;
    ignoreNextPairClickRef.current = false;
  };

  const handlePairTouchMove = (e: React.TouchEvent) => {
    if (!isPairDragging.current) return;
    const deltaY = e.touches[0].clientY - pairTouchStartY.current;
    pairMovedDistance.current = deltaY;
    setPairDragOffset(deltaY * 0.7);
  };

  const handlePairTouchEnd = () => {
    if (!isPairDragging.current) return;
    isPairDragging.current = false;
    setPairDragOffset(0);
    const deltaY = pairMovedDistance.current;

    if (Math.abs(deltaY) > 12) {
      ignoreNextPairClickRef.current = true;
      setTimeout(() => {
        ignoreNextPairClickRef.current = false;
      }, 250);
      if (deltaY < -12) {
        goToSymbolIndex(safeSymbolIndex + 1);
      } else {
        goToSymbolIndex(safeSymbolIndex - 1);
      }
    }
  };

  const handlePairContainerClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (ignoreNextPairClickRef.current) {
      ignoreNextPairClickRef.current = false;
      return;
    }
    onOpenSymbolPage();
  };

  const handlePairWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const now = Date.now();
    if (now - pairWheelThrottle.current < 90) return;
    pairWheelThrottle.current = now;

    if (e.deltaY > 0) {
      goToSymbolIndex(safeSymbolIndex + 1);
    } else if (e.deltaY < 0) {
      goToSymbolIndex(safeSymbolIndex - 1);
    }
  };

  // Timeframe wheel touch & mouse handlers
  const handleTfTouchStart = (e: React.TouchEvent) => {
    tfTouchStartY.current = e.touches[0].clientY;
    tfMovedDistance.current = 0;
    isTfDragging.current = true;
    ignoreNextTfClickRef.current = false;
  };

  const handleTfTouchMove = (e: React.TouchEvent) => {
    if (!isTfDragging.current) return;
    const deltaY = e.touches[0].clientY - tfTouchStartY.current;
    tfMovedDistance.current = deltaY;
    setTfDragOffset(deltaY * 0.7);
  };

  const handleTfTouchEnd = () => {
    if (!isTfDragging.current) return;
    isTfDragging.current = false;
    setTfDragOffset(0);
    const deltaY = tfMovedDistance.current;

    if (Math.abs(deltaY) > 12) {
      ignoreNextTfClickRef.current = true;
      setTimeout(() => {
        ignoreNextTfClickRef.current = false;
      }, 250);
      if (deltaY < -12) {
        goToTfIndex(safeTfIndex + 1);
      } else {
        goToTfIndex(safeTfIndex - 1);
      }
    }
  };

  const handleTfContainerClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (ignoreNextTfClickRef.current) {
      ignoreNextTfClickRef.current = false;
      return;
    }
    onOpenTimeframeModal();
  };

  const handleTfWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const now = Date.now();
    if (now - tfWheelThrottle.current < 90) return;
    tfWheelThrottle.current = now;

    if (e.deltaY > 0) {
      goToTfIndex(safeTfIndex + 1);
    } else if (e.deltaY < 0) {
      goToTfIndex(safeTfIndex - 1);
    }
  };

  const pairTrackY = CENTER_Y - safeSymbolIndex * ITEM_HEIGHT + pairDragOffset;
  const tfTrackY = CENTER_Y - safeTfIndex * ITEM_HEIGHT + tfDragOffset;

  return (
    <>
      <div
        className={`w-full px-2.5 sm:px-4 pt-1 shrink-0 z-40 bg-transparent pointer-events-none select-none ${
          hasLowerDock
            ? 'pb-[2px]'
            : isFullscreen
            ? 'pb-[max(10px,calc(env(safe-area-inset-bottom,0px)+6px))]'
            : inlineNavSlot
            ? 'pb-[2px] lg:pb-[max(10px,calc(env(safe-area-inset-bottom,0px)+6px))]'
            : 'pb-[2px]'
        }`}
      >
        <div
          id="app_bottom_bar"
          className="pointer-events-none relative w-full max-w-[540px] sm:max-w-[560px] lg:max-w-6xl mx-auto flex items-center justify-between lg:justify-center gap-2 lg:gap-2.5"
        >
          {/* Left Capsule: Symbol Token + Pair Wheel + Timeframe Wheel */}
          <div className="pointer-events-auto relative h-[54px] shrink-0 rounded-full overflow-hidden fintech-capsule pl-2.5 pr-3.5 sm:pl-3 sm:pr-4 flex items-center gap-2 sm:gap-2.5">
            {/* Subtle institutional micro-grid */}
            <div className="absolute inset-0 pointer-events-none opacity-25 dark:opacity-15 editorial-halftone z-0" />

            {/* Symbol Circular Token */}
            <button
              type="button"
              onClick={handlePairContainerClick}
              title="Pilih instrumen pasar"
              aria-label="Pilih instrumen pasar"
              className="relative z-10 shrink-0 rounded-full flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
            >
              <PairIcon symbol={currentSymbol} customSize={30} variant="single" />
            </button>

            {/* Continuous Sliding Pair Reel */}
            <div
              id="wheel_pair_selector"
              onTouchStart={handlePairTouchStart}
              onTouchMove={handlePairTouchMove}
              onTouchEnd={handlePairTouchEnd}
              onTouchCancel={handlePairTouchEnd}
              onWheel={handlePairWheel}
              onClick={handlePairContainerClick}
              className="relative z-10 h-[54px] min-w-[66px] sm:min-w-[74px] overflow-hidden flex items-center justify-start cursor-pointer select-none group"
              title="Pilih instrumen pasar"
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-2.5 bg-gradient-to-b from-[#f4efe4]/60 dark:from-[#1c1b19]/55 to-transparent z-10" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2.5 bg-gradient-to-t from-[#f4efe4]/60 dark:from-[#1c1b19]/55 to-transparent z-10" />

              <motion.div
                animate={{ y: pairTrackY }}
                transition={{
                  type: 'spring',
                  stiffness: 420,
                  damping: 34,
                  mass: 0.8,
                }}
                className="absolute top-0 inset-x-0 flex flex-col items-start pointer-events-none"
              >
                {activeSymbols.map((sym, idx) => {
                  const distance = Math.abs(idx - safeSymbolIndex);
                  const isActive = idx === safeSymbolIndex;
                  const isAdjacent = distance === 1;

                  return (
                    <div
                      key={sym.id}
                      style={{ height: ITEM_HEIGHT }}
                      className={`flex items-center justify-start transition-all duration-200 select-none w-full ${
                        isActive
                          ? 'text-[14.5px] sm:text-[15.5px] font-black text-[#121110] dark:text-[#f5f2eb] opacity-100 z-10'
                          : isAdjacent
                          ? 'text-[11px] sm:text-[11.5px] font-semibold text-[#716d66] dark:text-[#a69e91] opacity-55'
                          : 'opacity-0'
                      }`}
                    >
                      <span className="leading-none tracking-tight whitespace-nowrap font-mono-num uppercase">
                        {getSymbolDisplay(isActive ? currentSymbol : sym)}
                      </span>
                    </div>
                  );
                })}
              </motion.div>
            </div>

            {/* Continuous Sliding Timeframe Reel */}
            <div
              id="wheel_timeframe_selector"
              onTouchStart={handleTfTouchStart}
              onTouchMove={handleTfTouchMove}
              onTouchEnd={handleTfTouchEnd}
              onTouchCancel={handleTfTouchEnd}
              onWheel={handleTfWheel}
              onClick={handleTfContainerClick}
              className="relative z-10 h-[54px] min-w-[34px] sm:min-w-[42px] overflow-hidden flex items-center justify-center cursor-pointer select-none px-0.5 group"
              title="Pilih timeframe chart"
            >
              <div className="pointer-events-none absolute inset-x-0 top-0 h-2.5 bg-gradient-to-b from-[#f4efe4]/60 dark:from-[#1c1b19]/55 to-transparent z-10" />
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-2.5 bg-gradient-to-t from-[#f4efe4]/60 dark:from-[#1c1b19]/55 to-transparent z-10" />

              <motion.div
                animate={{ y: tfTrackY }}
                transition={{
                  type: 'spring',
                  stiffness: 420,
                  damping: 34,
                  mass: 0.8,
                }}
                className="absolute top-0 inset-x-0 flex flex-col items-center pointer-events-none"
              >
                {TIMEFRAMES.map((tf, idx) => {
                  const distance = Math.abs(idx - safeTfIndex);
                  const isActive = idx === safeTfIndex;
                  const isAdjacent = distance === 1;

                  return (
                    <div
                      key={tf.value}
                      style={{ height: ITEM_HEIGHT }}
                      className={`flex items-center justify-center transition-all duration-200 select-none w-full ${
                        isActive
                          ? 'text-[14.5px] sm:text-[15.5px] font-black text-[#121110] dark:text-[#f5f2eb] opacity-100 z-10'
                          : isAdjacent
                          ? 'text-[11px] sm:text-[11.5px] font-semibold text-[#716d66] dark:text-[#a69e91] opacity-55'
                          : 'opacity-0'
                      }`}
                    >
                      <span className="leading-none tracking-tight whitespace-nowrap font-mono-num">
                        {tf.label}
                      </span>
                    </div>
                  );
                })}
              </motion.div>
            </div>
          </div>

          {/* Center Capsule (lg+ Desktop): Unified Navigation Bar */}
          {inlineNavSlot && (
            <div className="hidden lg:flex items-center shrink-0 w-[380px] xl:w-[430px]">
              {inlineNavSlot}
            </div>
          )}

          {/* Right Capsule: Scrollable Icon Toolbar */}
          <div className="pointer-events-auto relative h-[54px] min-w-0 flex-1 lg:flex-initial max-w-full rounded-full overflow-hidden fintech-capsule flex items-center">
            {/* Subtle institutional micro-grid */}
            <div className="absolute inset-0 pointer-events-none opacity-25 dark:opacity-15 editorial-halftone z-0" />

            <div
              id="chart_bottom_tools_scroll"
              className="relative z-10 w-full overflow-x-auto no-scrollbar flex items-center px-1.5 sm:px-2.5"
            >
              <div className="flex items-center gap-0.5 sm:gap-1 mx-auto shrink-0">
                {/* 1. Drawings — Membuka alat gambar / coret */}
                {onTogglePenMode && (
                  <button
                    id="btn_bottom_pen_tool"
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerHaptic();
                      onTogglePenMode();
                    }}
                    title={isPenMode ? 'Drawings — Atur / Tutup Alat Gambar' : 'Drawings — Membuka alat gambar'}
                    aria-label="Drawings — Membuka alat gambar"
                    aria-pressed={isPenMode}
                    className={`h-[38px] w-[38px] sm:w-[40px] flex items-center justify-center rounded-full border cursor-pointer transition-colors active:scale-95 shrink-0 bg-transparent ${
                      isPenMode
                        ? BTN_TAB_ACTIVE_FINTECH
                        : 'border-transparent text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                    }`}
                  >
                    <PenLine className="w-[19px] h-[19px] stroke-[1]" />
                  </button>
                )}

                {/* 2. Analisa — Mentor Trading MasterFX (simbol MasterFX) */}
                {onOpenAiAnalysis && (
                  <button
                    id="btn_bottom_analisa_ai"
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerHaptic();
                      onOpenAiAnalysis();
                    }}
                    title="Analisa — Mentor Trading MasterFX"
                    aria-label="Analisa — Mentor Trading MasterFX"
                    className="h-[38px] w-[38px] sm:w-[40px] flex items-center justify-center rounded-full bg-transparent text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer transition-colors active:scale-95 shrink-0"
                  >
                    <MasterFxBrandLogo
                      size="sm"
                      rounded="md"
                    />
                  </button>
                )}

                {/* 3. More — Menu tindakan tambahan */}
                <button
                  id="btn_bottom_more_actions"
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerHaptic();
                    setIsMoreOpen((prev) => !prev);
                  }}
                  title="More — Menu tindakan tambahan"
                  aria-label="More — Menu tindakan tambahan"
                  aria-expanded={isMoreOpen}
                  className={`relative h-[38px] w-[38px] sm:w-[40px] flex items-center justify-center rounded-full border cursor-pointer transition-colors active:scale-95 shrink-0 bg-transparent ${
                    isMoreOpen
                      ? BTN_TAB_ACTIVE_FINTECH
                      : 'border-transparent text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                  }`}
                >
                  <MoreHorizontal className="w-[20px] h-[20px] stroke-[1]" />
                  {activeIndicatorCount > 0 && (
                    <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                  )}
                </button>

                {/* Hairline Divider */}
                <div className="h-5 w-px bg-[#121110]/12 dark:bg-[#f5f2eb]/14 mx-0.5 shrink-0" />

                {/* 5. Undo — Membatalkan tindakan terakhir pada chart (TradingView UndoRedoState) */}
                <button
                  id="btn_bottom_undo"
                  type="button"
                  disabled={!canUndo}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!canUndo) return;
                    triggerHaptic();
                    onUndo?.();
                  }}
                  title={canUndo ? (undoText ? `Undo ${undoText} (Ctrl+Z)` : 'Undo (Ctrl+Z)') : 'Tidak ada tindakan untuk di-undo'}
                  aria-label={canUndo ? (undoText ? `Undo ${undoText}` : 'Undo') : 'Tidak ada tindakan untuk di-undo'}
                  className={`h-[38px] w-[38px] sm:w-[40px] flex items-center justify-center rounded-full bg-transparent transition-colors shrink-0 ${
                    canUndo
                      ? 'text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer active:scale-95'
                      : 'text-[#c8c0b0] dark:text-[#544b42] cursor-not-allowed'
                  }`}
                >
                  <Undo2 className="w-[19px] h-[19px] stroke-[1]" />
                </button>

                {/* 6. Redo — Mengulangi tindakan yang sebelumnya dibatalkan (TradingView UndoRedoState) */}
                <button
                  id="btn_bottom_redo"
                  type="button"
                  disabled={!canRedo}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!canRedo) return;
                    triggerHaptic();
                    onRedo?.();
                  }}
                  title={canRedo ? (redoText ? `Redo ${redoText} (Ctrl+Y)` : 'Redo (Ctrl+Y)') : 'Tidak ada tindakan untuk di-redo'}
                  aria-label={canRedo ? (redoText ? `Redo ${redoText}` : 'Redo') : 'Tidak ada tindakan untuk di-redo'}
                  className={`h-[38px] w-[38px] sm:w-[40px] flex items-center justify-center rounded-full bg-transparent transition-colors shrink-0 ${
                    canRedo
                      ? 'text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer active:scale-95'
                      : 'text-[#c8c0b0] dark:text-[#544b42] cursor-not-allowed'
                  }`}
                >
                  <Redo2 className="w-[19px] h-[19px] stroke-[1]" />
                </button>

                {/* 7. Fullscreen — Memperluas tampilan chart */}
                {onToggleFullscreen && (
                  <button
                    id="btn_bottom_fullscreen"
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerHaptic();
                      onToggleFullscreen();
                    }}
                    title={isFullscreen ? 'Keluar Fullscreen' : 'Fullscreen — Memperluas tampilan chart'}
                    aria-label="Fullscreen — Memperluas tampilan chart"
                    aria-pressed={isFullscreen}
                    className={`h-[38px] w-[38px] sm:w-[40px] flex items-center justify-center rounded-full border cursor-pointer transition-colors active:scale-95 shrink-0 bg-transparent ${
                      isFullscreen
                        ? BTN_TAB_ACTIVE_FINTECH
                        : 'border-transparent text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                    }`}
                  >
                    {isFullscreen ? (
                      <Minimize className="w-[19px] h-[19px] stroke-[1]" />
                    ) : (
                      <Maximize className="w-[19px] h-[19px] stroke-[1]" />
                    )}
                  </button>
                )}

                {/* Hairline Divider */}
                <div className="h-5 w-px bg-[#121110]/12 dark:bg-[#f5f2eb]/14 mx-0.5 shrink-0" />

                {/* 8. Share / Snapshot — Membagikan atau mengambil gambar chart */}
                {onCaptureChart && (
                  <button
                    id="btn_bottom_share_snapshot"
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerHaptic();
                      onCaptureChart();
                    }}
                    title="Share / Snapshot — Membagikan atau mengambil gambar chart"
                    aria-label="Share / Snapshot — Membagikan atau mengambil gambar chart"
                    className="h-[38px] w-[38px] sm:w-[40px] flex items-center justify-center rounded-full bg-transparent text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer transition-colors active:scale-95 shrink-0"
                  >
                    <Share className="w-[19px] h-[19px] stroke-[1]" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* More Actions Slide-Up Bottom Sheet — Institutional ICT/SMC Desk */}
      <AnimatePresence>
        {isMoreOpen && (
          <div
            id="menu_bottom_more_wrapper"
            className="pointer-events-auto fixed inset-0 z-[95] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
            style={{ contain: 'layout style paint' }}
          >
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14, ease: 'easeOut' }}
              onClick={() => setIsMoreOpen(false)}
              className="pointer-events-auto fixed inset-0 bg-[#121110]/65 cursor-pointer"
            />

            {/* Sliding Bottom Sheet Drawer */}
            <motion.div
              id="menu_bottom_more_actions"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              onClick={(e) => e.stopPropagation()}
              style={{ contain: 'layout style paint' }}
              className="pointer-events-auto relative z-10 w-full max-w-xl md:max-w-2xl mx-auto max-h-[85dvh] fintech-sheet flex flex-col rounded-t-2xl sm:rounded-2xl sm:mb-4 overflow-hidden"
            >
              {/* Subtle Institutional Precision Grid */}
              <div className="absolute inset-0 pointer-events-none opacity-35 dark:opacity-15 editorial-halftone z-0" />

              {/* Floating Split-Capsule Header Bar */}
              <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 fintech-floating-header text-left select-none">
                <div className="pointer-events-none flex items-center justify-between gap-2">
                  {/* Left Floating Capsule */}
                  <div
                    className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left"
                    style={{ backdropFilter: 'none', WebkitBackdropFilter: 'none' }}
                  >
                    <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
                      <Settings className="w-5 h-5" strokeWidth={1} />
                    </div>
                    <div className="min-w-0 text-left">
                      <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                        ALAT &amp; MENU CHART
                      </span>
                      <h2 className="text-[13px] sm:text-sm font-black font-sans text-[#121110] dark:text-[#f5f2eb] tracking-tight uppercase truncate leading-tight">
                        TINDAKAN LAINNYA
                      </h2>
                    </div>
                  </div>

                  {/* Right Floating Close Button */}
                  <button
                    id="btn_close_more_sheet"
                    type="button"
                    onClick={() => setIsMoreOpen(false)}
                    style={{ backdropFilter: 'none', WebkitBackdropFilter: 'none' }}
                    className="pointer-events-auto relative w-[50px] h-[50px] flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#716d66] dark:text-[#a69e91] hover:text-[#faf7ef] hover:border-[#ea580c] rounded-full transition-colors cursor-pointer active:scale-95 shrink-0"
                    title="Tutup Menu"
                    aria-label="Tutup Menu"
                  >
                    <X className="w-4 h-4" strokeWidth={1} />
                  </button>
                </div>
              </header>

              <div
                className="relative z-10 flex-1 overflow-y-auto overscroll-contain px-3.5 sm:px-4 pt-[70px] space-y-2 sm:space-y-2.5"
                style={{
                  contain: 'layout style',
                  paddingBottom: 'max(20px, env(safe-area-inset-bottom, 20px))',
                }}
              >
                {/* Row 1 (2 Columns): Indikator & Putar Ulang Bar */}
                <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
                  <button
                    id="btn_more_indikator"
                    type="button"
                    onClick={() => {
                      triggerHaptic();
                      setIsMoreOpen(false);
                      onOpenIndicators?.();
                    }}
                    className="group relative h-[84px] rounded-xl fintech-subcard hover:border-[#ea580c] active:scale-[0.98] transition-colors flex flex-col items-center justify-center gap-2 px-2 cursor-pointer text-[#121110] dark:text-[#f5f2eb]"
                  >
                    <svg
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="group-hover:text-[#ea580c] transition-colors"
                      aria-hidden="true"
                    >
                      <polyline points="4.5,11 9.5,6 14,9.5 19.5,4.5" />
                      <rect x="5" y="15.5" width="3" height="4" rx="0.5" />
                      <rect x="10.5" y="12.5" width="3" height="7" rx="0.5" />
                      <rect x="16" y="10.5" width="3" height="9" rx="0.5" />
                    </svg>
                    <span className="text-[12.5px] font-bold leading-tight">Indikator</span>
                    {activeIndicatorCount > 0 && (
                      <span className="absolute top-2 right-2 min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#ea580c] text-[#faf7ef] text-[10px] font-mono-num font-black flex items-center justify-center leading-none">
                        {activeIndicatorCount}
                      </span>
                    )}
                  </button>

                  <button
                    id="btn_more_putar_ulang_bar"
                    type="button"
                    onClick={() => {
                      triggerHaptic();
                      setIsMoreOpen(false);
                      onToggleReplay?.();
                    }}
                    className="group h-[84px] rounded-xl fintech-subcard hover:border-[#ea580c] active:scale-[0.98] transition-colors flex flex-col items-center justify-center gap-2 px-2 cursor-pointer text-[#121110] dark:text-[#f5f2eb]"
                  >
                    <Rewind className="w-[24px] h-[24px] stroke-[1] group-hover:text-[#ea580c] transition-colors" />
                    <span className="text-[12.5px] font-bold leading-tight">Putar Ulang Bar</span>
                  </button>
                </div>

                {/* Row 2 (2 Columns): Tipe chart & Objek */}
                <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
                  <button
                    id="btn_more_tipe_chart"
                    type="button"
                    onClick={() => {
                      triggerHaptic();
                      setIsMoreOpen(false);
                      if (onOpenChartType) {
                        onOpenChartType();
                      } else {
                        onOpenChartSettings?.();
                      }
                    }}
                    className="group h-[84px] rounded-xl fintech-subcard hover:border-[#ea580c] active:scale-[0.98] transition-colors flex flex-col items-center justify-center gap-2 px-2 cursor-pointer text-[#121110] dark:text-[#f5f2eb]"
                  >
                    <svg
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="group-hover:text-[#ea580c] transition-colors"
                      aria-hidden="true"
                    >
                      <line x1="8.5" y1="4" x2="8.5" y2="7.5" />
                      <rect x="6.5" y="7.5" width="4" height="8" rx="0.6" />
                      <line x1="8.5" y1="15.5" x2="8.5" y2="19" />
                      <line x1="15.5" y1="5" x2="15.5" y2="8.5" />
                      <rect x="13.5" y="8.5" width="4" height="8" rx="0.6" />
                      <line x1="15.5" y1="16.5" x2="15.5" y2="20" />
                    </svg>
                    <span className="text-[12.5px] font-bold leading-tight text-center">
                      Tipe chart
                    </span>
                  </button>

                  <button
                    id="btn_more_pohon_objek"
                    type="button"
                    onClick={() => {
                      triggerHaptic();
                      setIsMoreOpen(false);
                      onOpenObjectTree?.();
                    }}
                    className="group h-[84px] rounded-xl fintech-subcard hover:border-[#ea580c] active:scale-[0.98] transition-colors flex flex-col items-center justify-center gap-2 px-2 cursor-pointer text-[#121110] dark:text-[#f5f2eb]"
                  >
                    <Layers className="w-[24px] h-[24px] stroke-[1] group-hover:text-[#ea580c] transition-colors" />
                    <span className="text-[12.5px] font-bold leading-tight text-center">
                      Objek
                    </span>
                  </button>
                </div>

                {/* Compact Secondary Chart Utility Strip (Pengaturan & Push Notifikasi Background) */}
                <div className="pt-2.5 border-t border-[#121110]/10 dark:border-[#f5f2eb]/10">
                  <div className="flex items-center gap-2 sm:gap-2.5">
                    {onOpenChartSettings && (
                      <button
                        id="btn_more_pengaturan"
                        type="button"
                        onClick={() => {
                          triggerHaptic();
                          setIsMoreOpen(false);
                          onOpenChartSettings();
                        }}
                        className="flex-1 h-10 rounded-xl fintech-pill-inactive hover:border-[#ea580c] text-xs font-bold text-[#121110] dark:text-[#f5f2eb] flex items-center justify-center gap-1.5 cursor-pointer transition-colors active:scale-[0.98]"
                      >
                        <Settings className="w-3.5 h-3.5 text-[#ea580c]" strokeWidth={1} />
                        <span>Pengaturan</span>
                      </button>
                    )}

                    <div className="shrink-0 h-10 px-2.5 rounded-xl fintech-pill-inactive flex items-center gap-2.5">
                      <button
                        id="btn_more_activate_push"
                        type="button"
                        disabled={pushBusy}
                        onClick={() => {
                          triggerHaptic();
                          void handleActivatePush();
                        }}
                        title="Aktifkan Push Notifikasi Background (Cloud VPS 24/7)"
                        aria-label="Aktifkan Push Notifikasi Background"
                        className="h-full px-0.5 flex items-center gap-1.5 text-xs font-bold text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer disabled:opacity-60 transition-colors whitespace-nowrap"
                      >
                        <Bell
                          strokeWidth={1}
                          className={`w-3.5 h-3.5 ${
                            isBackgroundPushOn ? 'text-emerald-500' : 'text-[#ea580c]'
                          }`}
                        />
                        <span>
                          {pushBusy
                            ? 'Proses...'
                            : isBackgroundPushOn
                              ? 'Push Aktif'
                              : 'Aktifkan Push'}
                        </span>
                      </button>

                      <button
                        id="switch_more_push_background"
                        type="button"
                        role="switch"
                        aria-checked={isBackgroundPushOn}
                        aria-label="Switch Push Notifikasi Background"
                        disabled={pushBusy}
                        onClick={() => {
                          triggerHaptic();
                          void handleTogglePushSwitch();
                        }}
                        className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-60 ${
                          isBackgroundPushOn
                            ? 'bg-emerald-500 border-emerald-600'
                            : 'bg-[#d8d1c5] dark:bg-[#2f2b27] border-[#c4bcb0] dark:border-[#3e3832]'
                        }`}
                      >
                        <span
                          className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-sm transition-transform ${
                            isBackgroundPushOn ? 'translate-x-[15px]' : 'translate-x-[1px]'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {pushErrorToast && (
                    <div
                      role="alert"
                      className="mt-2 px-3 py-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] font-medium text-[#92400e] dark:text-amber-300 leading-snug"
                    >
                      {pushErrorToast}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
});

BottomBar.displayName = 'BottomBar';
