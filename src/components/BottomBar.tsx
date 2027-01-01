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
import masterfxAiAnime80 from '../assets/images/masterfx_ai_anime_bright_80.png';
import masterfxAiAnime120 from '../assets/images/masterfx_ai_anime_bright_120.png';
import masterfxAiAnime160 from '../assets/images/masterfx_ai_anime_bright_160.png';
import { PairIcon } from './PairIcon';
import { AiBrandIcon } from './AiBrandIcon';
import { aiConfigService } from '../services/aiConfigService';
import { AI_DRAWING_STATE_EVENT, type AiDrawingLiveState } from '../utils/aiChartDrawingAnimator';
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
  activeTab,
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
  const [isAiDrawing, setIsAiDrawing] = useState<boolean>(false);
  const [activeAiModelId, setActiveAiModelId] = useState<string>(() =>
    aiConfigService.getActiveProviderAndModel().model
  );
  const barRef = useRef<HTMLDivElement | null>(null);
  const aiButtonRef = useRef<HTMLButtonElement | null>(null);
  const toolsScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const syncModel = () => {
      setActiveAiModelId(aiConfigService.getActiveProviderAndModel().model);
    };
    const unsubCfg = aiConfigService.subscribe(syncModel);
    const onDrawState = (e: Event) => {
      const detail = (e as CustomEvent<AiDrawingLiveState>).detail;
      if (!detail) return;
      setIsAiDrawing(Boolean(detail.active));
      if (detail.active) syncModel();
    };
    window.addEventListener(AI_DRAWING_STATE_EVENT, onDrawState);
    return () => {
      unsubCfg();
      window.removeEventListener(AI_DRAWING_STATE_EVENT, onDrawState);
    };
  }, []);
  const [aiBubbleAnchor, setAiBubbleAnchor] = useState<{
    btnCenterX: number;
    left: number;
    bottom: number;
    tailLeft: number;
  } | null>(null);

  useEffect(() => {
    if (!onOpenAiAnalysis || activeTab !== 'chart' || isMoreOpen) {
      setAiBubbleAnchor(null);
      return;
    }

    const BUBBLE_HALF_W = 39;
    const EDGE_PAD = 10;
    let rafId = 0;

    const updateAnchor = () => {
      rafId = 0;
      const barEl = barRef.current;
      const btn = aiButtonRef.current;
      if (!barEl || !btn) {
        setAiBubbleAnchor(null);
        return;
      }
      const barRect = barEl.getBoundingClientRect();
      const rect = btn.getBoundingClientRect();
      if (barRect.width === 0 || rect.width === 0 || rect.height === 0) {
        setAiBubbleAnchor(null);
        return;
      }
      const scrollEl = toolsScrollRef.current;
      if (scrollEl) {
        const sRect = scrollEl.getBoundingClientRect();
        if (rect.right < sRect.left + 8 || rect.left > sRect.right - 8) {
          setAiBubbleAnchor(null);
          return;
        }
      }
      const btnCenterX = rect.left - barRect.left + rect.width / 2;
      const minCenter = EDGE_PAD + BUBBLE_HALF_W;
      const maxCenter = Math.max(minCenter, barRect.width - EDGE_PAD - BUBBLE_HALF_W);
      const clampedCenter = Math.max(minCenter, Math.min(maxCenter, btnCenterX));
      const left = clampedCenter - BUBBLE_HALF_W;
      const tailLeft = Math.max(12, Math.min(BUBBLE_HALF_W * 2 - 12, btnCenterX - left));
      const bottom = Math.max(barRect.height + 2, barRect.bottom - rect.top + 5);

      setAiBubbleAnchor((prev) => {
        if (
          prev &&
          Math.abs(prev.left - left) < 0.5 &&
          Math.abs(prev.bottom - bottom) < 0.5 &&
          Math.abs(prev.tailLeft - tailLeft) < 0.5
        ) {
          return prev;
        }
        return { btnCenterX, left, bottom, tailLeft };
      });
    };

    const scheduleUpdate = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(updateAnchor);
    };

    updateAnchor();
    const scrollEl = toolsScrollRef.current;
    scrollEl?.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate, { passive: true });
    window.addEventListener('scroll', scheduleUpdate, { passive: true });

    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleUpdate) : null;
    if (ro) {
      if (barRef.current) ro.observe(barRef.current);
      if (aiButtonRef.current) ro.observe(aiButtonRef.current);
      if (scrollEl) ro.observe(scrollEl);
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      scrollEl?.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      window.removeEventListener('scroll', scheduleUpdate);
      ro?.disconnect();
    };
  }, [onOpenAiAnalysis, activeTab, isMoreOpen, inlineNavSlot, hasLowerDock, isFullscreen]);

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
    const rawPool = symbols !== undefined ? symbols : BIQUOTE_SYMBOLS;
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
        className={`pointer-events-none w-full shrink-0 z-40 px-2 sm:px-3 pt-1 bg-transparent select-none ${
          hasLowerDock
            ? 'pb-0'
            : isFullscreen
            ? 'pb-[max(8px,env(safe-area-inset-bottom,8px))]'
            : inlineNavSlot
            ? 'pb-0 lg:pb-[max(8px,env(safe-area-inset-bottom,8px))]'
            : 'pb-0'
        }`}
      >
        <div
          ref={barRef}
          id="app_bottom_bar"
          className="pointer-events-auto relative w-full max-w-6xl mx-auto h-[46px] rounded-full fintech-capsule flex items-center justify-between lg:justify-center px-2 sm:px-3 gap-1 sm:gap-2"
        >
          {/* Left Compact Group: Symbol Wheel + Timeframe Wheel */}
          <div className="relative h-full shrink-0 flex items-center gap-1.5 sm:gap-2 pr-1.5 sm:pr-2 border-r border-[#e5e5e5] dark:border-[#2a2e39]">
            {/* Symbol Circular Token */}
            <button
              type="button"
              onClick={handlePairContainerClick}
              title="Pilih instrumen pasar"
              aria-label="Pilih instrumen pasar"
              className="relative shrink-0 rounded-full flex items-center justify-center cursor-pointer active:opacity-70 transition-opacity"
            >
              <PairIcon symbol={currentSymbol} customSize={22} variant="single" />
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
              className="relative h-[44px] min-w-[62px] sm:min-w-[70px] overflow-hidden flex items-center justify-start cursor-pointer select-none"
              title="Pilih instrumen pasar"
            >
              <motion.div
                animate={{ y: pairTrackY - 5 }}
                transition={{
                  type: 'spring',
                  stiffness: 420,
                  damping: 34,
                  mass: 0.8,
                }}
                className="absolute top-0 inset-x-0 flex flex-col items-start pointer-events-none"
              >
                {activeSymbols.map((sym, idx) => {
                  const isActive = idx === safeSymbolIndex;

                  return (
                    <div
                      key={sym.id}
                      style={{ height: ITEM_HEIGHT }}
                      className={`flex items-center justify-start select-none w-full ${
                        isActive
                          ? 'text-[13px] sm:text-[13.5px] font-bold text-[#131722] dark:text-[#e5e5e5] opacity-100'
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

            <div className="h-4 w-px bg-[#e5e5e5] dark:bg-[#2a2e39] shrink-0" />

            {/* Continuous Sliding Timeframe Reel */}
            <div
              id="wheel_timeframe_selector"
              onTouchStart={handleTfTouchStart}
              onTouchMove={handleTfTouchMove}
              onTouchEnd={handleTfTouchEnd}
              onTouchCancel={handleTfTouchEnd}
              onWheel={handleTfWheel}
              onClick={handleTfContainerClick}
              className="relative h-[44px] min-w-[32px] sm:min-w-[38px] overflow-hidden flex items-center justify-center cursor-pointer select-none px-0.5"
              title="Pilih timeframe chart"
            >
              <motion.div
                animate={{ y: tfTrackY - 5 }}
                transition={{
                  type: 'spring',
                  stiffness: 420,
                  damping: 34,
                  mass: 0.8,
                }}
                className="absolute top-0 inset-x-0 flex flex-col items-center pointer-events-none"
              >
                {TIMEFRAMES.map((tf, idx) => {
                  const isActive = idx === safeTfIndex;

                  return (
                    <div
                      key={tf.value}
                      style={{ height: ITEM_HEIGHT }}
                      className={`flex items-center justify-center select-none w-full ${
                        isActive
                          ? 'text-[13px] sm:text-[13.5px] font-semibold text-[#131722] dark:text-[#e5e5e5] opacity-100'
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

          {/* Center Slot (lg+ Desktop): Unified Navigation Bar */}
          {inlineNavSlot && (
            <div className="hidden lg:flex items-center shrink-0 w-[380px] xl:w-[430px] border-r border-[#e5e5e5] dark:border-[#2a2e39] pr-2">
              {inlineNavSlot}
            </div>
          )}

          {/* Right Compact Icon Toolbar */}
          <div
            ref={toolsScrollRef}
            id="chart_bottom_tools_scroll"
            className="relative min-w-0 flex-1 lg:flex-initial overflow-x-auto no-scrollbar flex items-center h-full"
          >
            <div className="flex items-center gap-0.5 sm:gap-1 ml-auto lg:mx-0 shrink-0">
              {/* 1. Drawings */}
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
                  className={`h-[36px] w-[36px] sm:w-[38px] flex items-center justify-center rounded-md bg-transparent cursor-pointer transition-colors active:opacity-70 shrink-0 ${
                    isPenMode
                      ? 'text-[#ea580c] dark:text-[#fb923c]'
                      : 'text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                  }`}
                >
                  <PenLine className="w-[18px] h-[18px]" />
                </button>
              )}

              {/* 2. Analisa AI — Karakter Anime MasterFX (berubah menjadi simbol model AI inti gurita saat menggambar) */}
              {onOpenAiAnalysis && (
                <button
                  ref={aiButtonRef}
                  id="btn_bottom_analisa_ai"
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerHaptic();
                    onOpenAiAnalysis();
                  }}
                  title={
                    isAiDrawing
                      ? 'MasterFX AI sedang menggambar chart...'
                      : 'Analisa — Mentor Trading MasterFX'
                  }
                  aria-label="Analisa — Mentor Trading MasterFX"
                  className="relative z-10 h-[42px] w-[42px] sm:w-[44px] flex items-center justify-center bg-transparent border-0 p-0 cursor-pointer transition-transform active:scale-95 shrink-0 focus:outline-none focus-visible:outline-none"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {isAiDrawing ? (
                      <motion.span
                        key="ai-core-medallion"
                        initial={{ scale: 0.65, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.72, opacity: 0 }}
                        transition={{ duration: 0.24, ease: 'easeOut' }}
                        className="relative w-[38px] h-[38px] rounded-full bg-[#140e05] border-2 border-[#f59e0b] shadow-[0_0_20px_rgba(245,158,11,0.78),inset_0_0_12px_rgba(251,191,36,0.35)] flex items-center justify-center"
                      >
                        <motion.span
                          aria-hidden="true"
                          animate={{ rotate: 360 }}
                          transition={{ repeat: Infinity, duration: 5.5, ease: 'linear' }}
                          className="pointer-events-none absolute inset-[2px] rounded-full border border-dashed border-[#fde047]/60"
                        />
                        <span className="relative flex items-center justify-center text-[#fef08a] drop-shadow-[0_0_8px_rgba(253,224,71,0.85)]">
                          <AiBrandIcon brand={activeAiModelId} className="w-[20px] h-[20px]" inverted />
                        </span>
                      </motion.span>
                    ) : (
                      <motion.img
                        key="ai-anime-mascot"
                        initial={{ scale: 0.85, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={{ scale: 0.78, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        src={masterfxAiAnime120}
                        srcSet={`${masterfxAiAnime80} 80w, ${masterfxAiAnime120} 120w, ${masterfxAiAnime160} 160w`}
                        sizes="40px"
                        width={40}
                        height={40}
                        decoding="sync"
                        alt="Karakter Anime MasterFX AI"
                        referrerPolicy="no-referrer"
                        className="w-[40px] h-[40px] object-contain object-bottom pointer-events-none select-none self-end"
                      />
                    )}
                  </AnimatePresence>
                </button>
              )}

              {/* 3. More */}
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
                className={`relative h-[36px] w-[36px] sm:w-[38px] flex items-center justify-center rounded-md bg-transparent cursor-pointer transition-colors active:opacity-70 shrink-0 ${
                  isMoreOpen
                    ? 'text-[#ea580c] dark:text-[#fb923c]'
                    : 'text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                }`}
              >
                <MoreHorizontal className="w-[19px] h-[19px]" />
                {activeIndicatorCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#ea580c]" />
                )}
              </button>

              <div className="h-4 w-px bg-[#e5e5e5] dark:bg-[#2a2e39] mx-0.5 shrink-0" />

              {/* 4. Undo */}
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
                className={`h-[36px] w-[34px] sm:w-[36px] flex items-center justify-center rounded-md bg-transparent transition-colors shrink-0 ${
                  canUndo
                    ? 'text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer active:opacity-70'
                    : 'text-[#a3a3a3] dark:text-[#404040] cursor-not-allowed'
                }`}
              >
                <Undo2 className="w-[17px] h-[17px]" />
              </button>

              {/* 5. Redo */}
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
                className={`h-[36px] w-[34px] sm:w-[36px] flex items-center justify-center rounded-md bg-transparent transition-colors shrink-0 ${
                  canRedo
                    ? 'text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer active:opacity-70'
                    : 'text-[#a3a3a3] dark:text-[#404040] cursor-not-allowed'
                }`}
              >
                <Redo2 className="w-[17px] h-[17px]" />
              </button>

              {/* 6. Fullscreen */}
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
                  className={`h-[36px] w-[34px] sm:w-[36px] flex items-center justify-center rounded-md bg-transparent cursor-pointer transition-colors active:opacity-70 shrink-0 ${
                    isFullscreen
                      ? 'text-[#ea580c] dark:text-[#fb923c]'
                      : 'text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                  }`}
                >
                  {isFullscreen ? (
                    <Minimize className="w-[17px] h-[17px]" />
                  ) : (
                    <Maximize className="w-[17px] h-[17px]" />
                  )}
                </button>
              )}

              {/* 7. Share / Snapshot */}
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
                  className="h-[36px] w-[34px] sm:w-[36px] flex items-center justify-center rounded-md bg-transparent text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer transition-colors active:opacity-70 shrink-0"
                >
                  <Share className="w-[17px] h-[17px]" />
                </button>
              )}
            </div>
          </div>
          {/* Floating Speech Bubble ("Hallo" + typing dots) anchored inside BottomBar stacking context so modals always cover it */}
          {onOpenAiAnalysis &&
            activeTab === 'chart' &&
            !isMoreOpen &&
            !isAiDrawing &&
            aiBubbleAnchor && (
              <div
                style={{
                  left: `${aiBubbleAnchor.left + 39}px`,
                  bottom: `${aiBubbleAnchor.bottom}px`,
                }}
                className="pointer-events-none absolute z-[1] -translate-x-1/2"
              >
                <button
                  type="button"
                  id="btn_bottom_analisa_ai_bubble"
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerHaptic();
                    onOpenAiAnalysis();
                  }}
                  aria-label="Buka Mentor Trading MasterFX"
                  className="mfx-ai-bubble pointer-events-auto relative h-[22px] w-fit max-w-[116px] px-2.5 rounded-full inline-flex items-center justify-center gap-1.5 cursor-pointer select-none whitespace-nowrap focus:outline-none focus-visible:outline-none active:scale-95 transition-transform"
                >
                  <span className="mfx-ai-typing-text text-[10.5px] font-sans font-bold tracking-tight leading-none shrink-0">
                    Hallo
                  </span>
                  <span className="inline-flex items-center gap-[2.5px] shrink-0" aria-hidden="true">
                    <span className="mfx-ai-typing-dot" style={{ animationDelay: '0ms' }} />
                    <span className="mfx-ai-typing-dot" style={{ animationDelay: '160ms' }} />
                    <span className="mfx-ai-typing-dot" style={{ animationDelay: '320ms' }} />
                  </span>
                  <span
                    aria-hidden="true"
                    className="mfx-ai-bubble-tail pointer-events-none absolute left-1/2 -bottom-[4px] -translate-x-1/2 w-[7px] h-[7px] rotate-45"
                  />
                </button>
              </div>
            )}
        </div>
      </div>

      {/* More Actions — TradingView Mobile iOS Bottom Sheet */}
      <AnimatePresence>
        {isMoreOpen && (
          <div
            id="menu_bottom_more_wrapper"
            className="pointer-events-auto fixed inset-0 z-[95] flex flex-col justify-end select-none font-sans"
          >
            {/* Flat dimmed backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
              onClick={() => setIsMoreOpen(false)}
              className="pointer-events-auto fixed inset-0 bg-black/45 cursor-pointer"
            />

            {/* iOS Slide-Up Sheet */}
            <motion.div
              id="menu_bottom_more_actions"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="pointer-events-auto relative z-10 w-full max-w-xl mx-auto max-h-[85dvh] fintech-sheet rounded-t-[20px] sm:rounded-[20px] sm:mb-4 flex flex-col overflow-hidden"
            >
              {/* Floating Split-Capsule Sheet Header */}
              <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
                <div className="pointer-events-auto h-[44px] px-4 rounded-full fintech-capsule flex items-center min-w-0">
                  <h2 className="text-[14px] font-semibold text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
                    Tindakan lainnya
                  </h2>
                </div>
                <button
                  id="btn_close_more_sheet"
                  type="button"
                  onClick={() => setIsMoreOpen(false)}
                  className="pointer-events-auto w-[44px] h-[44px] flex items-center justify-center rounded-full fintech-capsule text-[#131722] dark:text-[#e5e5e5] hover:bg-[#ea580c] hover:border-[#ea580c] hover:text-white transition-colors cursor-pointer active:scale-95 shrink-0"
                  title="Tutup Menu"
                  aria-label="Tutup Menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </header>

              <div
                className="flex-1 overflow-y-auto overscroll-contain px-4 pt-[64px] space-y-3"
                style={{
                  paddingBottom: 'max(16px, env(safe-area-inset-bottom, 16px))',
                }}
              >
                {/* Row 1 (2 Columns): Indikator & Putar Ulang Bar */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    id="btn_more_indikator"
                    type="button"
                    onClick={() => {
                      triggerHaptic();
                      setIsMoreOpen(false);
                      onOpenIndicators?.();
                    }}
                    className="relative h-[76px] rounded-xl bg-[#f5f5f5] dark:bg-[#131722] border border-[#e5e5e5] dark:border-[#2a2e39] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] active:opacity-80 transition-colors flex flex-col items-center justify-center gap-1.5 px-2 cursor-pointer text-[#131722] dark:text-[#e5e5e5]"
                  >
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <polyline points="4.5,11 9.5,6 14,9.5 19.5,4.5" />
                      <rect x="5" y="15.5" width="3" height="4" rx="0.5" />
                      <rect x="10.5" y="12.5" width="3" height="7" rx="0.5" />
                      <rect x="16" y="10.5" width="3" height="9" rx="0.5" />
                    </svg>
                    <span className="text-[12.5px] font-medium leading-tight">Indikator</span>
                    {activeIndicatorCount > 0 && (
                      <span className="absolute top-2 right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-[#ea580c] text-white text-[10px] font-mono-num font-semibold flex items-center justify-center leading-none">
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
                    className="h-[76px] rounded-xl bg-[#f5f5f5] dark:bg-[#131722] border border-[#e5e5e5] dark:border-[#2a2e39] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] active:opacity-80 transition-colors flex flex-col items-center justify-center gap-1.5 px-2 cursor-pointer text-[#131722] dark:text-[#e5e5e5]"
                  >
                    <Rewind className="w-[22px] h-[22px]" />
                    <span className="text-[12.5px] font-medium leading-tight">Putar Ulang Bar</span>
                  </button>
                </div>

                {/* Row 2 (2 Columns): Tipe chart & Objek */}
                <div className="grid grid-cols-2 gap-2.5">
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
                    className="h-[76px] rounded-xl bg-[#f5f5f5] dark:bg-[#131722] border border-[#e5e5e5] dark:border-[#2a2e39] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] active:opacity-80 transition-colors flex flex-col items-center justify-center gap-1.5 px-2 cursor-pointer text-[#131722] dark:text-[#e5e5e5]"
                  >
                    <svg
                      width="22"
                      height="22"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <line x1="8.5" y1="4" x2="8.5" y2="7.5" />
                      <rect x="6.5" y="7.5" width="4" height="8" rx="0.6" />
                      <line x1="8.5" y1="15.5" x2="8.5" y2="19" />
                      <line x1="15.5" y1="5" x2="15.5" y2="8.5" />
                      <rect x="13.5" y="8.5" width="4" height="8" rx="0.6" />
                      <line x1="15.5" y1="16.5" x2="15.5" y2="20" />
                    </svg>
                    <span className="text-[12.5px] font-medium leading-tight text-center">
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
                    className="h-[76px] rounded-xl bg-[#f5f5f5] dark:bg-[#131722] border border-[#e5e5e5] dark:border-[#2a2e39] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] active:opacity-80 transition-colors flex flex-col items-center justify-center gap-1.5 px-2 cursor-pointer text-[#131722] dark:text-[#e5e5e5]"
                  >
                    <Layers className="w-[22px] h-[22px]" />
                    <span className="text-[12.5px] font-medium leading-tight text-center">
                      Objek
                    </span>
                  </button>
                </div>

                {/* iOS Grouped Settings Rows */}
                <div className="rounded-xl border border-[#e5e5e5] dark:border-[#2a2e39] divide-y divide-[#e5e5e5] dark:divide-[#2a2e39] overflow-hidden bg-[#f5f5f5] dark:bg-[#131722]">
                  {onOpenChartSettings && (
                    <button
                      id="btn_more_pengaturan"
                      type="button"
                      onClick={() => {
                        triggerHaptic();
                        setIsMoreOpen(false);
                        onOpenChartSettings();
                      }}
                      className="w-full h-11 px-3.5 text-[13px] font-medium text-[#131722] dark:text-[#e5e5e5] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] flex items-center gap-2.5 cursor-pointer transition-colors text-left"
                    >
                      <Settings className="w-4 h-4 text-[#737373]" />
                      <span>Pengaturan chart</span>
                    </button>
                  )}

                  <div className="w-full h-11 px-3.5 flex items-center justify-between gap-2.5">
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
                      className="h-full flex items-center gap-2.5 text-[13px] font-medium text-[#131722] dark:text-[#e5e5e5] cursor-pointer disabled:opacity-60"
                    >
                      <Bell
                        className={`w-4 h-4 ${
                          isBackgroundPushOn ? 'text-[#089981]' : 'text-[#737373]'
                        }`}
                      />
                      <span>
                        {pushBusy
                          ? 'Memproses...'
                          : isBackgroundPushOn
                            ? 'Push Notifikasi Aktif'
                            : 'Push Notifikasi'}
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
                      className={`relative inline-flex h-[24px] w-[42px] shrink-0 items-center rounded-full transition-colors cursor-pointer disabled:opacity-60 ${
                        isBackgroundPushOn
                          ? 'bg-[#089981]'
                          : 'bg-[#d4d4d4] dark:bg-[#363a45]'
                      }`}
                    >
                      <span
                        className={`inline-block h-[20px] w-[20px] rounded-full bg-white transition-transform ${
                          isBackgroundPushOn ? 'translate-x-[20px]' : 'translate-x-[2px]'
                        }`}
                      />
                    </button>
                  </div>
                </div>

                {pushErrorToast && (
                  <div
                    role="alert"
                    className="px-3 py-2 rounded-xl bg-[#f23645]/10 border border-[#f23645]/25 text-[11.5px] font-medium text-[#f23645] leading-snug"
                  >
                    {pushErrorToast}
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
});

BottomBar.displayName = 'BottomBar';
