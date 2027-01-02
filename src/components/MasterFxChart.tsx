import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, useCallback, memo } from 'react';
import {
  createChart,
  IChartApi,
  ISeriesApi,
  ITimeScaleApi,
  IPriceLine,
  ColorType,
  CrosshairMode,
  PriceScaleMode,
  LineStyle,
  TrackingModeExitMode,
  UTCTimestamp,
  TickMarkType,
} from 'lightweight-charts';
import {
  TransformedCandle,
  computeBaselinePrice,
  computeVolumeRatios,
  createSeriesForChartType,
  getTransformedSeriesCandles,
  setSeriesDataForChartType,
} from '../utils/chartTypeEngine';
import {
  Candle,
  SymbolInfo,
  ChartSettings,
  DEFAULT_CHART_SETTINGS,
  SmcMtfSettings,
  SmcCalculatedOutput,
  BacktestCurrency,
  BacktestPosition,
  EconomicEvent,
  CalendarImpactFilter,
  AutoSignalItem,
  BrokerSpreadInfo,
} from '../types';
import { ChartEconomicMarkersOverlay, clusterChartEconomicEvents, PositionedChartEvent } from './ChartEconomicMarkersOverlay';
import { FloatingTimeAxisOverlay } from './FloatingTimeAxisOverlay';
import { calculatePositionPnl, formatCurrencyCompact } from '../services/backtestService';
import { matchesImpactFilter, matchesPair } from '../services/economicCalendarService';
import { resolveCanonicalSymbolCode } from '../constants/symbols';
import {
  renderSmcOverlay,
  renderKramatFlowLayer,
  KramatFlowPolygonBatch,
  resolveThemeVolumeProfileColors,
  hexToRgba,
  SmcTopHudClearance,
} from '../utils/smcCanvasRenderer';
import { renderFocusedAutoSignalOverlay } from '../utils/autoSignalChartRenderer';
import {
  getActiveSmcLayerIds,
  getUnifiedLayerTokens,
  mergeStoredLayerOrder,
  moveTokenByDirection,
  normalizeSmcLayerId,
  SmcLayerId,
  splitRenderStacks,
  toStrokeToken,
} from '../utils/objectLayerOrder';
import {
  areSmcSettingsEqual,
  areStrokesEqual,
  buildUndoRedoState,
  ChartHistoryEntry,
  ChartHistoryStack,
  cloneSmcSettings,
  cloneStrokes,
  createEmptyHistoryStack,
  pushChartHistoryEntry,
} from '../utils/chartHistory';
import { formatCountdown, formatPrice, formatPipDifference, formatTickMark, formatCrosshairDateTime, getSymbolPipInfo, isColorLight } from '../utils/formatters';
import { BTN_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import { ChevronRight, Scissors, Mic, X, Trash2, Check } from 'lucide-react';
import { AnimatePresence } from 'motion/react';
import {
  captureChartComposite,
  ChartCaptureOptions,
  CapturedOrderOverlayItem,
  CapturedOrderTone,
  CapturedLivePriceBadge,
  CapturedEconomicMarker,
  CapturedFocusedSignalStrip,
} from '../utils/chartCapture';
import { patchChartTouchSafety } from '../utils/chartPolyfills';
import {
  CanvasSurfaceMetrics,
  DevicePixelBoxSize,
  getAdaptiveChartDpr,
  syncCanvasBackingStore,
  snapLineWidth,
  snapHairlineWidth,
  snapStrokeCoord,
  snapFillRect,
  snapTextCoord,
  subscribeViewportAndDprChanges,
} from '../utils/canvasResolution';
import { biquoteService } from '../services/biquoteService';
import { vpsStreamService } from '../services/vpsStreamService';
import { isScheduledMarketClosure } from '../utils/cache';
import { BacktestChartOrderOverlay, ChartOrderDraft } from './BacktestChartOrderOverlay';
import {
  DrawingToolsBottomModal,
  DrawingToolItem,
  DRAWING_TOOLS_LIST,
  DRAWING_FAVORITES_SYNC_EVENT,
  PenBaseDrawType,
  PenFibLevel,
  PenFibConfig,
  getDrawingToolLabel,
  loadFavoriteToolIds,
  loadShowFavoritesOnChart,
} from './DrawingToolsBottomModal';
import { FavoriteDrawingToolsBar } from './FavoriteDrawingToolsBar';
import {
  AiCameraActionLabel,
  AiCameraBounds,
  AiCameraPlan,
  AiDrawingAnimationState,
  AiSparkParticle,
  buildAiCameraPlan,
  buildAiInterpolatedStroke,
  createAiDrawingAnimationState,
  evaluateAiCameraFrame,
  getAiAnimSandboxShapeProgress,
  getAiAnimStrokeProgress,
  renderAiDrawingAnimationOverlay,
} from '../utils/aiChartDrawingAnimator';
import type { AiSandboxPrimitive } from '../utils/aiChartDrawingEngine';
import {
  PROCEDURAL_SCENE_TOOL_ID,
  type ProceduralSceneSpec,
  renderProceduralSceneToCanvas,
} from '../utils/aiProceduralSceneEngine';
import {
  DrawingSelectionOverlay,
  SelectionOverlayGeometry,
} from './DrawingSelectionOverlay';
import { DrawingSettingsModal, DrawingSettingsTab } from './DrawingSettingsModal';
import {
  PenLineStyle,
  MagnetMode,
  DrawingVisibilityConfig,
  DrawingTemplateStyle,
  DrawingStatsItemsConfig,
  ChannelConfig,
  RegressionTrendConfig,
  PitchforkConfig,
  FibTimeConfig,
  FibSpeedFanConfig,
  FibGeoShapeConfig,
  FibSpiralConfig,
  GannBoxConfig,
  GannSquareConfig,
  GannFanConfig,
  HarmonicPatternConfig,
  ElliottWaveConfig,
  PositionToolConfig,
  ForecastConfig,
  BarsPatternConfig,
  GhostFeedConfig,
  SectorConfig,
  AnchoredVwapConfig,
  VolumeProfileConfig,
  RangeToolConfig,
  AnnotationConfig,
  DEFAULT_ENGINE_FIB_CONFIG,
  normalizeFibConfig,
  normalizeChannelConfig,
  normalizeRegressionConfig,
  normalizePitchforkConfig,
  normalizeFibTimeConfig,
  normalizeFibSpeedFanConfig,
  normalizeFibGeoShapeConfig,
  normalizeFibSpiralConfig,
  normalizeGannBoxConfig,
  normalizeGannSquareConfig,
  normalizeGannFanConfig,
  normalizeHarmonicPatternConfig,
  normalizeElliottWaveConfig,
  normalizePositionToolConfig,
  normalizeForecastConfig,
  normalizeBarsPatternConfig,
  normalizeGhostFeedConfig,
  normalizeSectorConfig,
  normalizeAnchoredVwapConfig,
  normalizeVolumeProfileConfig,
  normalizeRangeToolConfig,
  normalizeAnnotationConfig,
  formatElliottWaveLabel,
  getToolPointSpec,
  resolveStrokeStatsItems,
  lineStyleToDash,
  getStrokeDefaultLabelText,
  getPositionScreenGeometry,
  getStrokeControlHandles,
  getArrowMarkerPolygon,
  computeStrokeBounds,
  hitTestPenStroke,
  isStrokeVisibleForGranularity,
  snapScreenPointTo45Deg,
  supportsAngleSnap,
  applyLastToolStyleToStroke,
  loadLastToolStyle,
  saveLastToolStyle,
  clearLastToolStyle,
  isStrokeStyleAtDefault,
  StrokeControlHandle,
  TEXT_ANNOTATION_TOOLS as ENGINE_TEXT_ANNOTATION_TOOLS,
  DEFAULT_DRAWING_ACCENT_COLOR,
  DEFAULT_DRAWING_SECONDARY_COLOR,
  DEFAULT_DRAWING_BULL_COLOR,
  DEFAULT_DRAWING_BEAR_COLOR,
  resolveDefaultToolColor,
} from '../utils/drawingToolsEngine';

export type { PenFibLevel, PenFibConfig, PenLineStyle };

export interface PenPoint {
  x: number;
  y: number;
  time?: number | null;
  price?: number | null;
  logical?: number | null;
}

export const DEFAULT_PEN_FIB_CONFIG: PenFibConfig = DEFAULT_ENGINE_FIB_CONFIG;

export interface PenStroke {
  id: string;
  color: string;
  width: number;
  type?: PenBaseDrawType;
  toolId?: string;
  labelText?: string;
  textColor?: string;
  fontSize?: number;
  textBold?: boolean;
  textItalic?: boolean;
  textVAlign?: 'top' | 'middle' | 'bottom';
  textHAlign?: 'left' | 'center' | 'right';
  arrowHead?: boolean;
  leftArrow?: boolean;
  rightArrow?: boolean;
  showMidpoint?: boolean;
  midlineColor?: string;
  midlineOpacity?: number;
  midlineWidth?: number;
  midlineStyle?: PenLineStyle;
  showPriceLabels?: boolean;
  priceLabelColor?: string;
  priceLabelFontSize?: number;
  priceLabelBold?: boolean;
  priceLabelItalic?: boolean;
  statsMode?: 'hidden' | 'show' | 'selected';
  statsItems?: DrawingStatsItemsConfig;
  statsPosition?: 'left' | 'center' | 'right' | 'top' | 'bottom';
  alwaysShowStats?: boolean;
  fibConfig?: PenFibConfig;
  fibTimeConfig?: FibTimeConfig;
  fibSpeedFanConfig?: FibSpeedFanConfig;
  fibGeoShapeConfig?: FibGeoShapeConfig;
  fibSpiralConfig?: FibSpiralConfig;
  gannBoxConfig?: GannBoxConfig;
  gannSquareConfig?: GannSquareConfig;
  gannFanConfig?: GannFanConfig;
  patternConfig?: HarmonicPatternConfig;
  elliottConfig?: ElliottWaveConfig;
  positionConfig?: PositionToolConfig;
  forecastConfig?: ForecastConfig;
  barsPatternConfig?: BarsPatternConfig;
  ghostFeedConfig?: GhostFeedConfig;
  sectorConfig?: SectorConfig;
  anchoredVwapConfig?: AnchoredVwapConfig;
  volumeProfileConfig?: VolumeProfileConfig;
  rangeConfig?: RangeToolConfig;
  annotationConfig?: AnnotationConfig;
  channelConfig?: ChannelConfig;
  regressionConfig?: RegressionTrendConfig;
  pitchforkConfig?: PitchforkConfig;
  points: PenPoint[];
  lineStyle?: PenLineStyle;
  lineOpacity?: number;
  showBorder?: boolean;
  fillEnabled?: boolean;
  fillColor?: string;
  fillOpacity?: number;
  extendLeft?: boolean;
  extendRight?: boolean;
  /** Dynamic forward bar-index offset past latest candle (used by AI zones to advance like indicators) */
  extendBarsForward?: number;
  /** True when user manually dragged right handle or AI explicitly emitted extendRight:false */
  aiManuallyBounded?: boolean;
  showLabel?: boolean;
  locked?: boolean;
  hidden?: boolean;
  angleSnap?: boolean;
  tpPrice?: number | null;
  slPrice?: number | null;
  visibility?: DrawingVisibilityConfig;
  sandboxShapes?: AiSandboxPrimitive[];
  proceduralScene?: ProceduralSceneSpec;
  /** Optional 0..1 progressive render pass value for ai_procedural_scene animation */
  proceduralProgress?: number;
  /** Optional origin timeframe (seconds + short label) so AI & chart track cross-TF drawings */
  sourceGranularity?: number;
  timeframeTag?: string;
}

interface MasterFxChartProps {
  candles: Candle[];
  totalCandlesCount?: number;
  replayIndex?: number;
  symbolInfo: SymbolInfo;
  granularity: number;
  livePrice: number | null;
  prevPrice: number | null;
  brokerSpread?: BrokerSpreadInfo | null;
  connectionStatus: string;
  lastLiveTickAtMs?: number;
  onHoverCandle?: (candle: Candle | null) => void;
  isReplayActive?: boolean;
  isCutMode?: boolean;
  onSelectCutPoint?: (candleIndex: number, timestamp?: number) => void;
  isPaused?: boolean;
  chartSettings?: ChartSettings;
  onLoadMoreHistory?: () => void;
  isHistoryLoading?: boolean;
  isLoadingMoreHistory?: boolean;
  smcSettings?: SmcMtfSettings;
  onUpdateSmcSettings?: (settings: Partial<SmcMtfSettings>) => void;
  onApplySmcSettingsFromHistory?: (settings: SmcMtfSettings) => void;
  smcData?: SmcCalculatedOutput;
  onRegisterCapture?: (captureFn: (options?: ChartCaptureOptions) => HTMLCanvasElement | null) => void;
  onOpenTodayNews?: () => void;
  isAutoScale?: boolean;
  isLogScale?: boolean;
  onToggleAutoScale?: () => void;
  onToggleLogScale?: () => void;
  backtestOrders?: BacktestPosition[];
  backtestCurrency?: BacktestCurrency;
  backtestUsdIdrRate?: number;
  selectedChartOrderId?: string | null;
  chartOrderDraft?: ChartOrderDraft | null;
  draftOrder?: BacktestPosition | null;
  isDraftOrderActive?: boolean;
  onSelectChartOrder?: (order: BacktestPosition) => void;
  onUpdateChartOrderDraft?: (updates: Partial<Omit<ChartOrderDraft, 'orderId'>>) => void;
  onCloseChartOrder?: (order: BacktestPosition) => void;
  isPenMode?: boolean;
  onSetIsPenMode?: React.Dispatch<React.SetStateAction<boolean>>;
  isPenToolbarOpen?: boolean;
  onSetIsPenToolbarOpen?: React.Dispatch<React.SetStateAction<boolean>>;
  onRegisterPenHistoryActions?: (actions: {
    undo: () => void;
    redo: () => void;
    clearAll: () => void;
    removeById: (id: string) => void;
    removeManyByIds?: (ids: string[]) => void;
    toggleHiddenById?: (id: string) => void;
    setHiddenByIds?: (ids: string[], hidden: boolean) => void;
    toggleLockById?: (id: string) => void;
    setLockByIds?: (ids: string[], locked: boolean) => void;
    assignGroupByIds?: (ids: string[], groupId: string | null) => void;
    setAllHidden?: (hidden: boolean) => void;
    reorderStrokes?: (orderedStrokeIdsBackToFront: string[]) => void;
    openSettingsById?: (id: string) => void;
    selectById?: (id: string | null) => void;
    duplicateById?: (id: string) => void;
    replaceAiPlanStrokes?: (targetSymbolId: string, aiStrokes: PenStroke[], options?: { animate?: boolean; isFinalStroke?: boolean; onAnimationComplete?: () => void }) => void;
    applyAllPenStrokes?: (targetSymbolId: string, nextStrokes: PenStroke[], options?: { animateIds?: string[]; label?: string; isFinalStroke?: boolean; onAnimationComplete?: () => void }) => void;
    clearAiPlanStrokes?: (targetSymbolId: string) => void;
    replayAiDrawAnimation?: (targetSymbolId?: string) => void;
    recordSmcHistory?: (
      before: SmcMtfSettings,
      after: SmcMtfSettings,
      label: string,
      originalLabel: string,
      mergeKey?: string
    ) => void;
    clearHistory?: () => void;
  }) => void;
  onOpenObjectTree?: () => void;
  onPenHistoryStateChange?: (state: {
    canUndo: boolean;
    canRedo: boolean;
    undoText?: string;
    originalUndoText?: string;
    redoText?: string;
    originalRedoText?: string;
    strokesCount: number;
    strokes: PenStroke[];
    selectedStrokeId?: string | null;
  }) => void;
  magnetMode?: MagnetMode;
  onSetMagnetMode?: (mode: MagnetMode) => void;
  stayInDrawingMode?: boolean;
  hideIndicators?: boolean;
  onActiveDrawingToolChange?: (toolId: string) => void;
  economicEvents?: EconomicEvent[];
  calendarImpactFilter?: CalendarImpactFilter;
  selectedChartEventMarkerKey?: string | null;
  onSelectChartEconomicEvents?: (events: EconomicEvent[], markerKey: string) => void;
  focusedAutoSignal?: AutoSignalItem | null;
  signalJumpNonce?: number;
  onClearFocusedAutoSignal?: () => void;
  bottomOverlayInset?: number;
  topHudClearancePx?: number;
  topHudLayout?: SmcTopHudClearance;
  onPriceScaleWidthChange?: (width: number) => void;
}

// Convert ChartSettings grid/crosshair line styles to LineStyle enum
function getLineStyle(style?: 'dashed' | 'solid' | 'dotted'): LineStyle {
  switch (style) {
    case 'solid':
      return LineStyle.Solid;
    case 'dotted':
      return LineStyle.Dotted;
    case 'dashed':
    default:
      return LineStyle.Dashed;
  }
}

interface ResponsiveChartMetrics {
  tier: 'phone-sm' | 'phone' | 'tablet' | 'laptop' | 'desktop' | 'ultrawide';
  barSpacing: number;
  rightOffset: number;
  minBarSpacing: number;
  maxBarSpacing: number;
  priceScaleMinWidth: number;
  fontSize: number;
}

function getResponsiveChartMetrics(containerWidth: number): ResponsiveChartMetrics {
  const w = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 1024;
  if (w < 420) {
    return {
      tier: 'phone-sm',
      barSpacing: 6.5,
      rightOffset: 6,
      minBarSpacing: 1.0,
      maxBarSpacing: 42,
      priceScaleMinWidth: 64,
      fontSize: 10,
    };
  }
  if (w < 640) {
    return {
      tier: 'phone',
      barSpacing: 7,
      rightOffset: 8,
      minBarSpacing: 0.8,
      maxBarSpacing: 48,
      priceScaleMinWidth: 68,
      fontSize: 10,
    };
  }
  if (w < 1024) {
    return {
      tier: 'tablet',
      barSpacing: 7.5,
      rightOffset: 10,
      minBarSpacing: 0.6,
      maxBarSpacing: 52,
      priceScaleMinWidth: 72,
      fontSize: 10.5,
    };
  }
  if (w < 1440) {
    return {
      tier: 'laptop',
      barSpacing: 8,
      rightOffset: 12,
      minBarSpacing: 0.5,
      maxBarSpacing: 56,
      priceScaleMinWidth: 74,
      fontSize: 10.5,
    };
  }
  if (w < 1920) {
    return {
      tier: 'desktop',
      barSpacing: 8.5,
      rightOffset: 14,
      minBarSpacing: 0.5,
      maxBarSpacing: 60,
      priceScaleMinWidth: 78,
      fontSize: 10.5,
    };
  }
  return {
    tier: 'ultrawide',
    barSpacing: 9.5,
    rightOffset: 16,
    minBarSpacing: 0.5,
    maxBarSpacing: 64,
    priceScaleMinWidth: 82,
    fontSize: 11,
  };
}

export const MasterFxChart = memo<MasterFxChartProps>(
  ({
    candles,
    replayIndex,
    symbolInfo,
    granularity,
    onHoverCandle,
    isReplayActive = false,
    isCutMode = false,
    onSelectCutPoint,
    isPaused = false,
    chartSettings = DEFAULT_CHART_SETTINGS,
    livePrice = null,
    brokerSpread = null,
    connectionStatus = 'connected',
    lastLiveTickAtMs = 0,
    onLoadMoreHistory,
    isHistoryLoading = false,
    isLoadingMoreHistory = false,
    smcSettings,
    onUpdateSmcSettings,
    onApplySmcSettingsFromHistory,
    smcData,
    onRegisterCapture,
    onOpenTodayNews,
    isAutoScale: isAutoScaleProp,
    isLogScale: isLogScaleProp,
    onToggleAutoScale: onToggleAutoScaleProp,
    onToggleLogScale: onToggleLogScaleProp,
    backtestOrders = [],
    backtestCurrency = 'USD' as BacktestCurrency,
    backtestUsdIdrRate,
    selectedChartOrderId = null,
    chartOrderDraft = null,
    draftOrder = null,
    isDraftOrderActive = false,
    onSelectChartOrder,
    onUpdateChartOrderDraft,
    onCloseChartOrder,
    isPenMode: isPenModeProp,
    onSetIsPenMode: onSetIsPenModeProp,
    isPenToolbarOpen: isPenToolbarOpenProp,
    onSetIsPenToolbarOpen: onSetIsPenToolbarOpenProp,
    onRegisterPenHistoryActions,
    onOpenObjectTree,
    onPenHistoryStateChange,
    magnetMode: magnetModeProp,
    onSetMagnetMode: onSetMagnetModeProp,
    stayInDrawingMode = false,
    hideIndicators = false,
    onActiveDrawingToolChange,
    economicEvents = [],
    calendarImpactFilter = 'high',
    selectedChartEventMarkerKey = null,
    onSelectChartEconomicEvents,
    focusedAutoSignal = null,
    signalJumpNonce = 0,
    onClearFocusedAutoSignal,
    bottomOverlayInset = 0,
    topHudClearancePx,
    topHudLayout,
    onPriceScaleWidthChange,
  }) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const kramatFlowCanvasRef = useRef<HTMLCanvasElement>(null);
    const kramatFlowBatchesRef = useRef<KramatFlowPolygonBatch[]>([]);
    const kramatFlowRenderRef = useRef<((animTimeMs?: number) => void) | null>(null);
    const smcCanvasRef = useRef<HTMLCanvasElement>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const mainSeriesRef = useRef<ISeriesApi<any> | null>(null);
    const volumeSeriesRef = useRef<ISeriesApi<any> | null>(null);
    const baselinePriceLineRef = useRef<IPriceLine | null>(null);
    const prevClosePriceLineRef = useRef<IPriceLine | null>(null);
    const highPriceLineRef = useRef<IPriceLine | null>(null);
    const lowPriceLineRef = useRef<IPriceLine | null>(null);
    const spreadPriceLineRef = useRef<IPriceLine | null>(null);
    const spreadLineStateRef = useRef<{
      price: number;
      color: string;
      axisLabelVisible: boolean;
    } | null>(null);
    const brokerSpreadRef = useRef<BrokerSpreadInfo | null>(brokerSpread ?? null);
    brokerSpreadRef.current = brokerSpread ?? null;
    const syncSpreadPriceLineRef = useRef<(() => void) | null>(null);
    const backtestPriceLinesMapRef = useRef<
      Map<
        string,
        {
          line: IPriceLine;
          price: number;
          color: string;
          lineWidth: 1 | 2 | 3 | 4;
          lineStyle: LineStyle;
          title: string;
        }
      >
    >(new Map());
    const backtestPriceLinesSeriesRef = useRef<ISeriesApi<any> | null>(null);


    const smcSettingsRef = useRef(smcSettings);
    smcSettingsRef.current = smcSettings;
    const onUpdateSmcSettingsRef = useRef(onUpdateSmcSettings);
    onUpdateSmcSettingsRef.current = onUpdateSmcSettings;
    const onApplySmcSettingsFromHistoryRef = useRef(onApplySmcSettingsFromHistory);
    onApplySmcSettingsFromHistoryRef.current = onApplySmcSettingsFromHistory;
    const smcDataRef = useRef(smcData);
    smcDataRef.current = smcData;
    const focusedAutoSignalRef = useRef<AutoSignalItem | null>(focusedAutoSignal);
    focusedAutoSignalRef.current = focusedAutoSignal;
    const pendingSignalJumpRef = useRef<{ signal: AutoSignalItem; nonce: number } | null>(null);
    const lastHandledSignalJumpNonceRef = useRef<number>(0);
    const lastSignalHistoryLoadKeyRef = useRef<string>('');
    const doesFocusedSignalMatchSymbol = useCallback(
      (sig: AutoSignalItem | null | undefined, sym: { id: string; code?: string } | null | undefined): boolean => {
        if (!sig || !sym) return false;
        if (sig.symbolId === sym.id) return true;
        const sigIsBroker = sig.symbolId.startsWith('bq_broker_');
        const symIsBroker = sym.id.startsWith('bq_broker_');
        if (sigIsBroker !== symIsBroker) return false;
        const sigCode = resolveCanonicalSymbolCode(sig.symbolCode || '');
        const symCode = resolveCanonicalSymbolCode(sym.code || '');
        return Boolean(sigCode && symCode && sigCode === symCode);
      },
      []
    );
    const applyFocusedSignalJumpRef = useRef<
      ((signal: AutoSignalItem, candles: Candle[], nonce: number) => boolean) | null
    >(null);

    const replayIndexRef = useRef<number | undefined>(replayIndex);
    replayIndexRef.current = replayIndex;

    const livePriceRef = useRef<number | null>(livePrice);
    livePriceRef.current = livePrice;
    const connectionStatusRef = useRef<string>(connectionStatus);
    connectionStatusRef.current = connectionStatus;
    const lastLiveTickAtMsRef = useRef<number>(lastLiveTickAtMs);
    const symbolSubscribedAtMsRef = useRef<number>(Date.now());
    const prevTrackedSymbolIdRef = useRef<string>(symbolInfo.id);
    if (prevTrackedSymbolIdRef.current !== symbolInfo.id) {
      prevTrackedSymbolIdRef.current = symbolInfo.id;
      lastLiveTickAtMsRef.current = 0;
      symbolSubscribedAtMsRef.current = Date.now();
    } else if (lastLiveTickAtMs > lastLiveTickAtMsRef.current) {
      lastLiveTickAtMsRef.current = lastLiveTickAtMs;
    }

    const backtestOrdersRef = useRef<BacktestPosition[]>(backtestOrders);
    backtestOrdersRef.current = backtestOrders;
    const draftOrderRef = useRef<BacktestPosition | null>(draftOrder);
    draftOrderRef.current = draftOrder;
    const chartOrderDraftRef = useRef<ChartOrderDraft | null>(chartOrderDraft);
    chartOrderDraftRef.current = chartOrderDraft;
    const isDraftOrderActiveRef = useRef<boolean>(Boolean(isDraftOrderActive));
    isDraftOrderActiveRef.current = Boolean(isDraftOrderActive);
    const economicEventsRef = useRef<EconomicEvent[]>(economicEvents);
    economicEventsRef.current = economicEvents;
    const calendarImpactFilterRef = useRef<CalendarImpactFilter>(calendarImpactFilter);
    calendarImpactFilterRef.current = calendarImpactFilter;
    const overlayOrders = useMemo(
      () => (draftOrder ? [...backtestOrders, draftOrder] : backtestOrders),
      [backtestOrders, draftOrder]
    );
    const selectedChartOrderIdRef = useRef<string | null>(selectedChartOrderId);
    selectedChartOrderIdRef.current = selectedChartOrderId;
    const onSelectChartOrderRef = useRef(onSelectChartOrder);
    onSelectChartOrderRef.current = onSelectChartOrder;
    const isPenDrawingActiveRef = useRef<boolean>(false);
    const handleChartPenHoverRef = useRef<((clientX: number, clientY: number) => void) | null>(null);
    const getTimeScaleAffineRef = useRef<((timeScale: ITimeScaleApi<any> | null) => { i0: number; x0: number; barSpacing: number } | null) | null>(null);
    const continuousLogicalToCoordinateRef = useRef<((logical: number, timeScale: ITimeScaleApi<any> | null, cachedAffine?: { i0: number; x0: number; barSpacing: number } | null) => number | null) | null>(null);
    const customBgImageElRef = useRef<HTMLImageElement | null>(null);
    const bottomOverlayInsetRef = useRef<number>(bottomOverlayInset);
    bottomOverlayInsetRef.current = bottomOverlayInset;
    const topHudClearancePxRef = useRef<number | undefined>(topHudClearancePx);
    topHudClearancePxRef.current = topHudClearancePx;
    const topHudLayoutRef = useRef<SmcTopHudClearance | undefined>(topHudLayout);
    topHudLayoutRef.current = topHudLayout;
    const isCutModeValRef = useRef<boolean>(isCutMode);
    isCutModeValRef.current = isCutMode;
    const isPenToolbarOpenValRef = useRef<boolean>(Boolean(isPenToolbarOpenProp));
    isPenToolbarOpenValRef.current = Boolean(isPenToolbarOpenProp);
    const syncFloatingCrosshairRef = useRef<((point: { x: number; time: number } | null) => void) | null>(null);

    useEffect(() => {
      const src = chartSettings.customBgImage;
      if (!src) {
        customBgImageElRef.current = null;
        return;
      }
      let cancelled = false;
      const img = new Image();
      img.onload = () => {
        if (!cancelled) {
          customBgImageElRef.current = img;
        }
      };
      img.onerror = () => {
        if (!cancelled) {
          customBgImageElRef.current = null;
        }
      };
      img.src = src;
      if (img.complete && img.naturalWidth > 0) {
        customBgImageElRef.current = img;
      }
      return () => {
        cancelled = true;
      };
    }, [chartSettings.customBgImage]);

    // Register Chart Image Capture Hook (Instant Synchronous UHD Offscreen Engine matching live chart proportions)
    const captureChart = useCallback(
      (options?: ChartCaptureOptions): HTMLCanvasElement | null => {
        const isMobilePreset = options?.preset === 'mobile';
        const liveChart = chartRef.current;
        const liveContainer = containerRef.current;
        const activeCandles = sanitizedCandlesRef.current;
        const currentSettings = chartSettingsRef.current;

        const liveContainerW = liveContainer?.clientWidth || 0;
        const liveContainerH = liveContainer?.clientHeight || 0;
        const isLiveMobile = liveContainerW > 0 && liveContainerW < 768;
        const isSameViewportPreset =
          (isMobilePreset && isLiveMobile) ||
          (!isMobilePreset && liveContainerW >= 768);

        const rawDpr =
          typeof window !== 'undefined' &&
          Number.isFinite(window.devicePixelRatio) &&
          window.devicePixelRatio > 0
            ? window.devicePixelRatio
            : 1;

        // Build ordered visible indicator titles matching live ChartHeaderOverlay
        const curSmcSettings = smcSettingsRef.current;
        const activeIndicatorTitles: string[] = [];
        if (
          curSmcSettings?.enabled &&
          !hideIndicatorsRef.current &&
          options?.includeSmc !== false
        ) {
          const titleByLayerId: Record<SmcLayerId, string> = {
            ob: 'Order Block',
            liq: 'Likuiditas',
            fvg: 'Fair Value Gap',
            fib: 'Fibonacci',
            tl: 'Garis Tren',
            sr: 'Support & Resistance',
            ocl: 'OCL (Open Close)',
            daily_bias: 'Daily Bias',
            kramat: 'Arus Trend',
            vp: 'Volume Transaksi',
            obos: 'Overbought / Oversold',
            butterfly: 'Patterns',
            candle_patterns: 'Candle Patterns',
            bbma: 'BBMA Oma Ally',
            ma: 'Moving Average',
            session: 'Sesi Killzone',
            rally_smc: 'Rally SMC Pro',
            market_structure: 'Market Structure',
          };
          const hiddenSmcTitleSet = new Set(
            (curSmcSettings.hiddenLayerIds || []).map((id) => normalizeSmcLayerId(id) || id)
          );
          const activeSmcList = getActiveSmcLayerIds(curSmcSettings);
          const orderedSmcTokens = getUnifiedLayerTokens(
            curSmcSettings.layerOrder,
            activeSmcList,
            []
          );
          for (const tok of orderedSmcTokens) {
            if (!tok.startsWith('smc:')) continue;
            const lid = tok.slice(4) as SmcLayerId;
            if (hiddenSmcTitleSet.has(lid)) continue;
            const label = titleByLayerId[lid];
            if (label) activeIndicatorTitles.push(label);
          }
        }

        let livePriceScaleW = 74;
        let liveBarSpacing = 7;
        let liveRightOffset = 12;
        let liveAutoScale = true;
        let livePriceScaleRange: { from: number; to: number } | null = null;
        if (liveChart) {
          try {
            const ps = liveChart.priceScale('right');
            const w = ps?.width?.();
            if (typeof w === 'number' && Number.isFinite(w) && w > 0) {
              livePriceScaleW = w;
            }
            const psOpts = ps?.options?.();
            if (psOpts && typeof psOpts.autoScale === 'boolean') {
              liveAutoScale = psOpts.autoScale;
            }
            const pr = ps?.getVisibleRange?.();
            if (pr && Number.isFinite(pr.from) && Number.isFinite(pr.to)) {
              livePriceScaleRange = { from: pr.from, to: pr.to };
            }
            const tsOpts = liveChart.timeScale()?.options?.();
            if (tsOpts) {
              if (typeof tsOpts.barSpacing === 'number' && Number.isFinite(tsOpts.barSpacing) && tsOpts.barSpacing > 0) {
                liveBarSpacing = tsOpts.barSpacing;
              }
              if (typeof tsOpts.rightOffset === 'number' && Number.isFinite(tsOpts.rightOffset)) {
                liveRightOffset = tsOpts.rightOffset;
              }
            }
          } catch {
            // keep defaults
          }
        }

        // Collect active order PnL overlays, live price + countdown badge, economic markers & focused signal strip
        const collectCaptureOverlayData = (
          targetChart: IChartApi | null,
          targetSeries: ISeriesApi<any> | null,
          plotWidthRefPx: number
        ): {
          orderOverlays: CapturedOrderOverlayItem[];
          livePriceBadge: CapturedLivePriceBadge | null;
          economicMarkers: CapturedEconomicMarker[];
          focusedSignalStrip: CapturedFocusedSignalStrip | null;
        } => {
          const safePriceY = (price: number): number | null => {
            if (!targetSeries || !Number.isFinite(price)) return null;
            try {
              const y = targetSeries.priceToCoordinate(price);
              return typeof y === 'number' && Number.isFinite(y) ? y : null;
            } catch {
              return null;
            }
          };

          const dec = currentSettings.precision >= 0 ? currentSettings.precision : symbolInfo.decimals;
          const rawCandles = candlesRef.current;
          const rawLastCandle = rawCandles[rawCandles.length - 1];
          const snapRefPrice =
            typeof livePriceRef.current === 'number' && livePriceRef.current > 0
              ? livePriceRef.current
              : rawLastCandle?.close || symbolInfo.defaultPrice || 0;

          // 1. Active Order Lines + Bold PnL Badges
          const orderOverlays: CapturedOrderOverlayItem[] = [];
          if (!isPenDrawingActiveRef.current && !isCutModeValRef.current) {
            const rawOrders = draftOrderRef.current
              ? [...(backtestOrdersRef.current || []), draftOrderRef.current]
              : [...(backtestOrdersRef.current || [])];
            const seenIds = new Set<string>();
            const activeBrokerCodeUpper = (symbolInfo.brokerSymbol || symbolInfo.code).toUpperCase();
            const selId = selectedChartOrderIdRef.current;
            const draft = chartOrderDraftRef.current;
            const isNewDraftActive = isDraftOrderActiveRef.current;
            const newDraftId = draftOrderRef.current?.id;

            for (const ord of rawOrders) {
              if (!ord || seenIds.has(ord.id)) continue;
              seenIds.add(ord.id);
              const matchesSymbol =
                ord.symbolId === symbolInfo.id ||
                ord.symbolCode.toUpperCase() === activeBrokerCodeUpper;
              if (!matchesSymbol || (ord.status !== 'open' && ord.status !== 'pending')) continue;

              const isSelected = Boolean(selId && ord.id === selId);
              const useDraft = Boolean(isSelected && draft && draft.orderId === ord.id);
              const effEntry = useDraft && draft ? draft.entryPrice : ord.entryPrice;
              const effTp = useDraft && draft ? draft.takeProfit : ord.takeProfit;
              const effSl = useDraft && draft ? draft.stopLoss : ord.stopLoss;
              const isBuy = ord.side === 'BUY';
              const isPending = ord.status === 'pending';
              const isNewDraft = Boolean(isNewDraftActive && newDraftId && ord.id === newDraftId);
              const entryColor = isPending ? '#ea580c' : isBuy ? '#089981' : '#dc2626';

              const sideLabel = isPending
                ? isSelected
                  ? ord.orderType.replace('_', ' ')
                  : `${ord.orderType.replace('_', ' ')} ${ord.lots.toFixed(2)}`
                : isNewDraft
                ? ord.side
                : `${ord.side} ${ord.lots.toFixed(2)}`;

              let entryRightText: string | undefined;
              let entryRightTone: CapturedOrderTone = 'neutral';
              if (isPending || isNewDraft) {
                if (isSelected || isNewDraft) {
                  entryRightText = `${ord.lots.toFixed(2)} lot`;
                  entryRightTone = 'neutral';
                }
              } else {
                const floatingPnl =
                  typeof ord.unrealizedPnl === 'number' && Number.isFinite(ord.unrealizedPnl)
                    ? ord.unrealizedPnl
                    : snapRefPrice > 0
                      ? calculatePositionPnl({ ...ord, entryPrice: effEntry }, snapRefPrice, backtestCurrency)
                      : 0;
                entryRightText = formatCurrencyCompact(floatingPnl, backtestCurrency, { signed: true });
                entryRightTone = floatingPnl > 0 ? 'profit' : floatingPnl < 0 ? 'loss' : 'neutral';
              }

              let tpY: number | null = null;
              let tpPriceText: string | undefined;
              let tpRightText: string | undefined;
              let tpRightTone: CapturedOrderTone = 'profit';
              if (typeof effTp === 'number' && effTp > 0) {
                tpY = safePriceY(effTp);
                tpPriceText = formatPrice(effTp, dec);
                const tpPnl = calculatePositionPnl(
                  { ...ord, entryPrice: effEntry },
                  effTp,
                  backtestCurrency
                );
                tpRightText = formatCurrencyCompact(tpPnl, backtestCurrency, { signed: true });
                tpRightTone = tpPnl >= 0 ? 'profit' : 'loss';
              }

              let slY: number | null = null;
              let slPriceText: string | undefined;
              let slRightText: string | undefined;
              let slRightTone: CapturedOrderTone = 'loss';
              if (typeof effSl === 'number' && effSl > 0) {
                slY = safePriceY(effSl);
                slPriceText = formatPrice(effSl, dec);
                const slPnl = calculatePositionPnl(
                  { ...ord, entryPrice: effEntry },
                  effSl,
                  backtestCurrency
                );
                slRightText = formatCurrencyCompact(slPnl, backtestCurrency, { signed: true });
                slRightTone = slPnl >= 0 ? 'profit' : 'loss';
              }

              orderOverlays.push({
                id: ord.id,
                sideLabel,
                entryPriceText: formatPrice(effEntry, dec),
                entryY: safePriceY(effEntry),
                entryColor,
                entryRightText,
                entryRightTone,
                tpPriceText,
                tpY,
                tpRightText,
                tpRightTone,
                slPriceText,
                slY,
                slRightText,
                slRightTone,
                orderLineStyle: currentSettings.orderLineStyle || 'solid',
                isSelected,
              });
            }
          }

          // 2. Live Price + Bar Countdown Right-Scale Badge
          let livePriceBadge: CapturedLivePriceBadge | null = null;
          const ct = currentSettings.chartType;
          const useSanitizedTail =
            (ct === 'heikin_ashi' || ct === 'renko' || ct === 'point_figure') &&
            activeCandles.length > 0;
          const tailCandle = useSanitizedTail
            ? activeCandles[activeCandles.length - 1]
            : rawLastCandle || activeCandles[activeCandles.length - 1];
          if (tailCandle && typeof tailCandle.close === 'number' && Number.isFinite(tailCandle.close) && tailCandle.close > 0) {
            const bullColor = currentSettings.bullishBodyColor || '#141312';
            const bearColor = currentSettings.bearishBodyColor || '#ea580c';
            const openVal =
              typeof tailCandle.open === 'number' && !isNaN(tailCandle.open)
                ? tailCandle.open
                : tailCandle.close;
            const badgeColor = tailCandle.close >= openVal ? bullColor : bearColor;
            const countdownText = currentSettings.showCountdown
              ? computeBarCountdown(rawLastCandle || (tailCandle as Candle), granularity, isReplayActiveRef.current)
              : null;
            livePriceBadge = {
              y: safePriceY(tailCandle.close),
              priceText: formatPrice(tailCandle.close, dec),
              countdownText,
              badgeColor,
            };
          }

          // 3. Economic Calendar Markers
          const economicMarkers: CapturedEconomicMarker[] = [];
          const evList = economicEventsRef.current || [];
          const markerCandles = activeCandles.length > 0 ? activeCandles : rawCandles;
          if (
            targetChart &&
            currentSettings.showEconomicEvents !== false &&
            !isCutModeValRef.current &&
            !isPenToolbarOpenValRef.current &&
            !isPausedRef.current &&
            evList.length > 0 &&
            markerCandles.length > 0 &&
            plotWidthRefPx > 36
          ) {
            const filteredEvs = evList.filter(
              (ev) =>
                matchesPair(ev, symbolInfo.code) &&
                matchesImpactFilter(ev, calendarImpactFilterRef.current) &&
                Number.isFinite(ev.timestamp)
            );
            if (filteredEvs.length > 0) {
              try {
                const ts = targetChart.timeScale();
                const gran = Math.max(1, granularity || 300);
                const getCoordAtIdx = (idx: number): number | null => {
                  const c = markerCandles[idx];
                  if (!c) return null;
                  const direct = ts.timeToCoordinate(c.time as UTCTimestamp);
                  if (typeof direct === 'number' && Number.isFinite(direct)) return direct;
                  const logical = ts.logicalToCoordinate(idx as any);
                  return typeof logical === 'number' && Number.isFinite(logical) ? logical : null;
                };
                let barSp = 8;
                if (markerCandles.length >= 2) {
                  const x1 = getCoordAtIdx(markerCandles.length - 1);
                  const x0 = getCoordAtIdx(markerCandles.length - 2);
                  if (x1 !== null && x0 !== null && Math.abs(x1 - x0) > 0.05) {
                    barSp = Math.abs(x1 - x0);
                  }
                }
                const firstC = markerCandles[0];
                const lastC = markerCandles[markerCandles.length - 1];
                const positioned: PositionedChartEvent[] = [];
                for (const ev of filteredEvs) {
                  const t = ev.timestamp;
                  let x: number | null = null;
                  if (t < firstC.time) {
                    const diffBars = (firstC.time - t) / gran;
                    if (diffBars <= 48) {
                      const fx = getCoordAtIdx(0);
                      if (fx !== null) x = fx - diffBars * barSp;
                    }
                  } else if (t > lastC.time) {
                    const diffBars = (t - lastC.time) / gran;
                    if (diffBars <= 500) {
                      const lx = getCoordAtIdx(markerCandles.length - 1);
                      if (lx !== null) x = lx + diffBars * barSp;
                    }
                  } else {
                    let lo = 0;
                    let hi = markerCandles.length - 1;
                    let bestIdx = 0;
                    while (lo <= hi) {
                      const mid = (lo + hi) >> 1;
                      if (markerCandles[mid].time <= t) {
                        bestIdx = mid;
                        lo = mid + 1;
                      } else {
                        hi = mid - 1;
                      }
                    }
                    const c1 = markerCandles[bestIdx];
                    const x1 = getCoordAtIdx(bestIdx);
                    if (x1 !== null) {
                      if (c1.time === t || bestIdx >= markerCandles.length - 1) {
                        x = x1;
                      } else {
                        const c2 = markerCandles[bestIdx + 1];
                        const dt = c2.time - c1.time;
                        if (dt > 0 && dt <= Math.max(gran * 2, 7200)) {
                          const x2 = getCoordAtIdx(bestIdx + 1);
                          if (x2 !== null) {
                            const frac = Math.max(0, Math.min(1, (t - c1.time) / dt));
                            x = x1 + frac * (x2 - x1);
                          } else {
                            x = x1;
                          }
                        } else {
                          x = x1;
                        }
                      }
                    }
                  }
                  if (x !== null && Number.isFinite(x) && x >= -150 && x <= plotWidthRefPx + 150) {
                    positioned.push({ event: ev, x });
                  }
                }
                const clusters = clusterChartEconomicEvents(positioned, plotWidthRefPx, 28);
                for (const cl of clusters) {
                  const firstEv = cl.events[0];
                  economicMarkers.push({
                    x: cl.x,
                    label:
                      cl.events.length > 1
                        ? String(cl.events.length)
                        : (firstEv.currency || 'ECO').toUpperCase().slice(0, 4),
                    isCluster: cl.events.length > 1,
                    showVerticalLine: currentSettings.showEconomicEventLines !== false,
                    verticalLineStyle: currentSettings.economicEventLineStyle || 'dotted',
                    verticalLineColor: currentSettings.economicEventLineColor || '#ea580c',
                  });
                }
              } catch {
                // ignore transient coordinate errors
              }
            }
          }

          // 4. Focused Auto Signal Strip
          let focusedSignalStrip: CapturedFocusedSignalStrip | null = null;
          const snapSig = focusedAutoSignalRef.current;
          if (doesFocusedSignalMatchSymbol(snapSig, symbolInfo) && snapSig) {
            const stratTag = snapSig.primaryIndicator ? snapSig.primaryIndicator.toUpperCase() : '';
            focusedSignalStrip = {
              side: snapSig.side,
              detailText: `${stratTag ? `${stratTag} · ` : ''}${snapSig.timeframeLabel} · TP 1:1–1:3 · ${snapSig.status}`,
            };
          }

          return {
            orderOverlays,
            livePriceBadge,
            economicMarkers,
            focusedSignalStrip,
          };
        };

        // Fast & exact live screen capture when preset matches the active device screen and native resolution is crisp
        if (
          isSameViewportPreset &&
          liveChart &&
          liveContainer &&
          liveContainerW > 0 &&
          liveContainerH > 0 &&
          rawDpr >= 1.75
        ) {
          try {
            const needTempTimeScale = bottomOverlayInsetRef.current > 0;
            if (needTempTimeScale) {
              try {
                liveChart.applyOptions({ timeScale: { visible: true } });
              } catch {
                // ignore
              }
            }
            let liveBaseCanvas: HTMLCanvasElement | null = null;
            let liveOverlays: ReturnType<typeof collectCaptureOverlayData> | null = null;
            try {
              liveBaseCanvas = liveChart.takeScreenshot(true, false);
              liveOverlays = collectCaptureOverlayData(
                liveChart,
                mainSeriesRef.current,
                Math.max(100, liveContainerW - livePriceScaleW)
              );
            } finally {
              if (needTempTimeScale) {
                try {
                  liveChart.applyOptions({ timeScale: { visible: false } });
                } catch {
                  // ignore
                }
              }
            }
            if (liveBaseCanvas && liveBaseCanvas.width > 0 && liveBaseCanvas.height > 0) {
              const livePixelScale = liveBaseCanvas.width / Math.max(1, liveContainerW);
              const exactComposite = captureChartComposite(
                liveChart,
                liveContainer,
                smcCanvasRef.current,
                {
                  symbolInfo,
                  granularity,
                  livePrice: livePriceRef.current,
                  theme: currentSettings.theme,
                  backgroundColor: currentSettings.backgroundColor,
                  ...options,
                  baseCanvasOverride: liveBaseCanvas,
                  kramatFlowCanvasOverride: kramatFlowCanvasRef.current,
                  targetWidth: liveBaseCanvas.width,
                  targetHeight: liveBaseCanvas.height,
                  overlayScale: livePixelScale,
                  priceScaleWidthPx: Math.round(livePriceScaleW * livePixelScale),
                  activeIndicatorTitles,
                  showBullBearBg: currentSettings.showBullBearBg,
                  bullBearOpacity: currentSettings.bullBearOpacity,
                  customBgImageEl: customBgImageElRef.current,
                  customBgFit: currentSettings.customBgFit,
                  orderOverlays: liveOverlays?.orderOverlays,
                  livePriceBadge: liveOverlays?.livePriceBadge,
                  economicMarkers: liveOverlays?.economicMarkers,
                  focusedSignalStrip: liveOverlays?.focusedSignalStrip,
                }
              );
              if (exactComposite) return exactComposite;
            }
          } catch {
            // Fall through to 4K offscreen renderer
          }
        }

        let REF_WIDTH: number;
        let REF_HEIGHT: number;
        let targetPixelW: number;

        if (isMobilePreset) {
          if (isLiveMobile && liveContainerH > 0) {
            REF_WIDTH = Math.max(320, liveContainerW);
            REF_HEIGHT = Math.max(420, liveContainerH);
          } else {
            REF_WIDTH = 390;
            REF_HEIGHT = 693;
          }
          targetPixelW = isLiveMobile ? 1170 : 1440;
        } else {
          if (liveContainerW >= 768 && liveContainerH > 0) {
            REF_WIDTH = liveContainerW;
            REF_HEIGHT = liveContainerH;
          } else {
            REF_WIDTH = 960;
            REF_HEIGHT = 540;
          }
          targetPixelW = isLiveMobile ? 1920 : 2560;
        }

        if (!liveChart || !activeCandles || activeCandles.length === 0 || typeof document === 'undefined') {
          const fallbackOverlays = collectCaptureOverlayData(
            liveChart,
            mainSeriesRef.current,
            Math.max(100, (liveContainerW || 360) - livePriceScaleW)
          );
          return captureChartComposite(liveChart, liveContainer, smcCanvasRef.current, {
            symbolInfo,
            granularity,
            livePrice: livePriceRef.current,
            theme: currentSettings.theme,
            backgroundColor: currentSettings.backgroundColor,
            ...options,
            kramatFlowCanvasOverride: kramatFlowCanvasRef.current,
            activeIndicatorTitles,
            showBullBearBg: currentSettings.showBullBearBg,
            bullBearOpacity: currentSettings.bullBearOpacity,
            customBgImageEl: customBgImageElRef.current,
            customBgFit: currentSettings.customBgFit,
            orderOverlays: fallbackOverlays.orderOverlays,
            livePriceBadge: fallbackOverlays.livePriceBadge,
            economicMarkers: fallbackOverlays.economicMarkers,
            focusedSignalStrip: fallbackOverlays.focusedSignalStrip,
          });
        }

        const desiredUhdDpr = Math.max(2.5, targetPixelW / REF_WIDTH);
        const cssScaleTarget = desiredUhdDpr / rawDpr;
        const cssW = Math.max(200, Math.round(REF_WIDTH * cssScaleTarget));
        const cssH = Math.max(200, Math.round(REF_HEIGHT * cssScaleTarget));
        const actualCssScaleX = cssW / REF_WIDTH;
        const actualCssScaleY = cssH / REF_HEIGHT;
        const cssScale = (actualCssScaleX + actualCssScaleY) / 2;
        const UHD_WIDTH = Math.round(cssW * rawDpr);
        const UHD_HEIGHT = Math.round(cssH * rawDpr);
        const UHD_DPR = UHD_WIDTH / REF_WIDTH;

        const offscreenContainer = document.createElement('div');
        offscreenContainer.style.cssText = `position:fixed;left:-99999px;top:0;width:${cssW}px;height:${cssH}px;overflow:hidden;pointer-events:none;opacity:0;z-index:-1;`;
        document.body.appendChild(offscreenContainer);

        let offscreenChart: IChartApi | null = null;

        try {
          let liveRange: { from: number; to: number } | null = null;
          try {
            const r = liveChart.timeScale().getVisibleLogicalRange();
            if (r && typeof r.from === 'number' && typeof r.to === 'number' && Number.isFinite(r.from) && Number.isFinite(r.to)) {
              liveRange = { from: r.from, to: r.to };
            }
          } catch {
            liveRange = null;
          }

          let targetRange = liveRange;
          if (liveRange) {
            const liveSpan = liveRange.to - liveRange.from;
            // Only tighten if converting a wide desktop chart into narrow mobile portrait
            if (isMobilePreset && liveContainerW >= 640 && liveSpan > 65) {
              targetRange = { from: liveRange.to - 55, to: liveRange.to };
            }
          }

          const refBasePriceScaleW = isSameViewportPreset ? Math.max(74, livePriceScaleW) : 74;

          const isDark = currentSettings.theme === 'dark' || currentSettings.theme === 'black';
          const textColor = isDark ? '#e5e5e5' : '#737373';
          const borderColor = isDark ? 'rgba(209, 212, 220, 0.15)' : '#e5e5e5';
          const gridColor = currentSettings.gridColor || (isDark ? 'rgba(209, 212, 220, 0.05)' : 'rgba(0, 0, 0, 0.04)');

          offscreenChart = createChart(offscreenContainer, {
            autoSize: false,
            width: Math.max(100, cssW - 1),
            height: Math.max(100, cssH - 1),
            layout: {
              background: {
                type: ColorType.Solid,
                color: 'transparent',
              },
              textColor,
              fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
              fontSize: Number((10.5 * cssScale).toFixed(2)),
              attributionLogo: false,
            },
            localization: {
              locale: 'id-ID',
              dateFormat: "dd MMM 'yy",
              timeFormatter: (time: any) => {
                const tz = currentSettings.timezone || 'Asia/Jakarta';
                if (typeof time === 'number') {
                  return formatCrosshairDateTime(time, tz, granularity < 60);
                }
                return String(time);
              },
            },
            grid: {
              vertLines: {
                visible: currentSettings.showGridVert ?? true,
                color: gridColor,
                style: getLineStyle(currentSettings.gridStyle),
              },
              horzLines: {
                visible: currentSettings.showGridHorz ?? true,
                color: gridColor,
                style: getLineStyle(currentSettings.gridStyle),
              },
            },
            crosshair: {
              mode: CrosshairMode.Hidden,
            },
            rightPriceScale: {
              borderColor,
              visible: true,
              autoScale: isSameViewportPreset ? liveAutoScale : true,
              mode: currentSettings.logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
              scaleMargins: {
                top: 0.12,
                bottom: 0.28,
              },
              alignLabels: true,
              minimumWidth: Math.round(refBasePriceScaleW * cssScale),
            },
            timeScale: {
              borderColor,
              visible: true,
              timeVisible: true,
              secondsVisible: granularity < 60,
              rightOffset: isSameViewportPreset ? liveRightOffset : 12,
              barSpacing: (isSameViewportPreset ? liveBarSpacing : 7) * cssScale,
              minBarSpacing: 0.5 * cssScale,
              maxBarSpacing: 160 * cssScale,
              shiftVisibleRangeOnNewBar: false,
              allowBoldLabels: false,
              tickMarkFormatter: (time: any, tickMarkType: TickMarkType) => {
                const tz = currentSettings.timezone || 'Asia/Jakarta';
                if (typeof time === 'number') {
                  return formatTickMark(time, tickMarkType, tz, granularity);
                }
                return null;
              },
            },
          });

          const scaledThinLineWidth = Math.min(4, Math.max(1, Math.round(1 * cssScale))) as 1 | 2 | 3 | 4;
          const offscreenBaselinePrice =
            currentSettings.chartType === 'baseline'
              ? computeBaselinePrice(activeCandles as TransformedCandle[])
              : undefined;

          const { series: offscreenSeries, volumeSeries: offscreenVolumeSeries } =
            createSeriesForChartType(
              offscreenChart,
              currentSettings.chartType,
              currentSettings,
              symbolInfo.decimals,
              {
                lineWidthScale: cssScale,
                lastValueVisible: false,
                baselinePrice: offscreenBaselinePrice,
              }
            );

          setSeriesDataForChartType(
            offscreenSeries,
            offscreenVolumeSeries,
            currentSettings.chartType,
            activeCandles as TransformedCandle[],
            currentSettings,
            smcSettingsRef.current,
            smcDataRef.current
          );

          // Prev Close & Session High/Low lines
          if (activeCandles.length >= 2) {
            if (currentSettings.showPrevCloseLine) {
              const lastCandle = activeCandles[activeCandles.length - 1];
              const prevCandle = activeCandles[activeCandles.length - 2];
              offscreenSeries.createPriceLine({
                price: prevCandle ? prevCandle.close : lastCandle.open,
                color: currentSettings.prevCloseLineColor || '#737373',
                lineWidth: scaledThinLineWidth,
                lineStyle: LineStyle.Dashed,
                axisLabelVisible: true,
                title: 'Kemarin',
              });
            }
            if (currentSettings.showHighLowLine) {
              const recent = activeCandles.slice(-100);
              let sHigh = -Infinity;
              let sLow = Infinity;
              for (let i = 0; i < recent.length; i++) {
                if (recent[i].high > sHigh) sHigh = recent[i].high;
                if (recent[i].low < sLow) sLow = recent[i].low;
              }
              if (sHigh > 0 && sHigh !== -Infinity) {
                offscreenSeries.createPriceLine({
                  price: sHigh,
                  color: currentSettings.highLowLineColor || '#3b82f6',
                  lineWidth: scaledThinLineWidth,
                  lineStyle: LineStyle.Dotted,
                  axisLabelVisible: true,
                  title: 'High Sesi',
                });
              }
              if (sLow > 0 && sLow !== Infinity) {
                offscreenSeries.createPriceLine({
                  price: sLow,
                  color: currentSettings.highLowLineColor || '#3b82f6',
                  lineWidth: scaledThinLineWidth,
                  lineStyle: LineStyle.Dotted,
                  axisLabelVisible: true,
                  title: 'Low Sesi',
                });
              }
            }
          }

          // Active order Entry/TP/SL lines & bold PnL badges are rendered vector-crisp in captureChartComposite() below

          if (targetRange) {
            try {
              offscreenChart.timeScale().setVisibleLogicalRange(targetRange);
            } catch {
              offscreenChart.timeScale().scrollToRealTime();
            }
          } else {
            offscreenChart.timeScale().scrollToRealTime();
          }

          // Synchronous layout + price scale + repaint at exact 4K dimensions
          offscreenChart.resize(cssW, cssH, true);

          if (targetRange) {
            try {
              offscreenChart.timeScale().setVisibleLogicalRange(targetRange);
            } catch {
              // ignore
            }
          }

          if (isSameViewportPreset && !liveAutoScale && livePriceScaleRange) {
            try {
              offscreenChart.priceScale('right').setVisibleRange(livePriceScaleRange);
            } catch {
              // ignore
            }
          }

          // IMPORTANT: Force Lightweight Charts synchronous layout & price-scale fit via takeScreenshot()
          // BEFORE calling renderSmcOverlay() / drawPenStroke(), otherwise priceToCoordinate() returns null!
          const offscreenBaseCanvas = offscreenChart.takeScreenshot(true, false);

          const rawPriceScaleCssW = offscreenChart.priceScale('right')?.width?.() ?? refBasePriceScaleW * actualCssScaleX;
          const refPriceScaleW = rawPriceScaleCssW / actualCssScaleX;
          const priceScaleWidthPx = Math.round(refPriceScaleW * UHD_DPR);

          // Adapter so SMC and Pen overlays draw crisply in exact REF_WIDTH×REF_HEIGHT @ UHD_DPR device-independent space
          const adaptedTimeScale = {
            logicalToCoordinate: (l: number) => {
              const v = offscreenChart!.timeScale().logicalToCoordinate(l as any);
              return typeof v === 'number' && !isNaN(v) ? v / actualCssScaleX : null;
            },
            timeToCoordinate: (t: UTCTimestamp) => {
              const v = offscreenChart!.timeScale().timeToCoordinate(t);
              return typeof v === 'number' && !isNaN(v) ? v / actualCssScaleX : null;
            },
            getVisibleLogicalRange: () => offscreenChart!.timeScale().getVisibleLogicalRange(),
          };
          const adaptedChart = {
            timeScale: () => adaptedTimeScale,
            priceScale: () => ({
              width: () => refPriceScaleW,
            }),
          } as unknown as IChartApi;
          const adaptedSeries = {
            priceToCoordinate: (p: number) => {
              const v = offscreenSeries.priceToCoordinate(p);
              return typeof v === 'number' && !isNaN(v) ? v / actualCssScaleY : null;
            },
          } as unknown as ISeriesApi<any>;

          const strokesToDraw = [
            ...penStrokesRef.current,
            ...(currentPenStrokeRef.current ? [currentPenStrokeRef.current] : []),
          ];

          const refDrawW = Math.max(0, REF_WIDTH - refPriceScaleW);
          const adaptedAffine = getTimeScaleAffineRef.current
            ? getTimeScaleAffineRef.current(adaptedTimeScale as unknown as ITimeScaleApi<any>)
            : null;
          const logToCoord = (
            logical: number,
            ts: any,
            aff: { i0: number; x0: number; barSpacing: number } | null
          ): number | null => {
            if (continuousLogicalToCoordinateRef.current) {
              return continuousLogicalToCoordinateRef.current(logical, ts, aff);
            }
            return aff ? aff.x0 + (logical - aff.i0) * aff.barSpacing : null;
          };
          const adaptedPointToCoord = (time: number, price: number): { x: number; y: number } | null => {
            const cy = adaptedSeries.priceToCoordinate(price);
            if (cy === null || typeof cy !== 'number' || isNaN(cy)) return null;
            const dx = adaptedTimeScale.timeToCoordinate(time as UTCTimestamp);
            if (dx !== null && typeof dx === 'number' && !isNaN(dx)) {
              return { x: dx, y: cy };
            }
            const firstC = activeCandles[0];
            const lastC = activeCandles[activeCandles.length - 1];
            const gran = granularity > 0 ? granularity : 60;
            if (time > lastC.time) {
              const lastX =
                adaptedTimeScale.timeToCoordinate(lastC.time as UTCTimestamp) ??
                logToCoord(activeCandles.length - 1, adaptedTimeScale, adaptedAffine);
              if (lastX !== null && adaptedAffine) {
                return { x: lastX + ((time - lastC.time) / gran) * adaptedAffine.barSpacing, y: cy };
              }
            }
            if (time < firstC.time) {
              const firstX =
                adaptedTimeScale.timeToCoordinate(firstC.time as UTCTimestamp) ??
                logToCoord(0, adaptedTimeScale, adaptedAffine);
              if (firstX !== null && adaptedAffine) {
                return { x: firstX - ((firstC.time - time) / gran) * adaptedAffine.barSpacing, y: cy };
              }
            }
            let lo = 0;
            let hi = activeCandles.length - 1;
            let bestIdx = 0;
            while (lo <= hi) {
              const mid = (lo + hi) >> 1;
              if (activeCandles[mid].time <= time) {
                bestIdx = mid;
                lo = mid + 1;
              } else {
                hi = mid - 1;
              }
            }
            const nextIdx = Math.min(bestIdx + 1, activeCandles.length - 1);
            const tA = activeCandles[bestIdx].time;
            const tB = activeCandles[nextIdx].time;
            const frac = nextIdx > bestIdx && tB > tA ? (time - tA) / (tB - tA) : 0;
            const px = logToCoord(bestIdx + frac, adaptedTimeScale, adaptedAffine);
            return px !== null ? { x: px, y: cy } : null;
          };

          const includeSmcFlag =
            !hideIndicatorsRef.current &&
            options?.includeSmc !== false &&
            Boolean(smcSettingsRef.current?.enabled) &&
            Boolean(smcDataRef.current);
          const snapActiveSmc = includeSmcFlag ? getActiveSmcLayerIds(smcSettingsRef.current) : [];
          const snapHiddenSet = new Set(smcSettingsRef.current?.hiddenLayerIds || []);
          const snapVisibleSmc = snapActiveSmc.filter((id) => !snapHiddenSet.has(id));
          const snapUnified = getUnifiedLayerTokens(
            smcSettingsRef.current?.layerOrder,
            snapActiveSmc,
            strokesToDraw.map((s) => s.id)
          );
          const { smcCanvasTokens: snapSmcTokens, penCanvasStrokeIds: snapPenIds } =
            splitRenderStacks(snapUnified, snapVisibleSmc);
          const strokeMap4k = new Map<string, PenStroke>(strokesToDraw.map((s) => [s.id, s]));

          // Render crisp native UHD SMC overlay canvas + Kramat Flow + any strokes interleaved behind SMC + Focused Auto Signal
          let smc4kCanvas: HTMLCanvasElement | null = null;
          let kramatFlow4kCanvas: HTMLCanvasElement | null = null;
          const snapFocusedSig = focusedAutoSignalRef.current;
          const includeFocusedSigFlag = Boolean(
            doesFocusedSignalMatchSymbol(snapFocusedSig, symbolInfo)
          );
          const shouldRenderSnapSmc =
            includeSmcFlag &&
            (snapVisibleSmc.length > 0 || snapSmcTokens.some((t) => t.startsWith('stroke:')));

          if (shouldRenderSnapSmc || includeFocusedSigFlag) {
            smc4kCanvas = document.createElement('canvas');
            smc4kCanvas.width = UHD_WIDTH;
            smc4kCanvas.height = UHD_HEIGHT;
            const smcCtx = smc4kCanvas.getContext('2d');
            if (smcCtx) {
              const outFlowBatches4k: KramatFlowPolygonBatch[] = [];
              smcCtx.save();
              smcCtx.setTransform(UHD_WIDTH / REF_WIDTH, 0, 0, UHD_HEIGHT / REF_HEIGHT, 0, 0);
              if (shouldRenderSnapSmc) {
                renderSmcOverlay(
                  smcCtx,
                  REF_WIDTH,
                  REF_HEIGHT,
                  adaptedChart,
                  adaptedSeries,
                  activeCandles,
                  granularity,
                  smcSettingsRef.current!,
                  smcDataRef.current!,
                  isDarkThemeRef.current,
                  UHD_DPR,
                  {
                    outFlowBatches: outFlowBatches4k,
                    chartSettings: chartSettingsRef.current,
                    renderOrder: snapSmcTokens,
                    topHudClearance:
                      options?.includeHeader !== false
                        ? {
                            totalHeightPx:
                              46 +
                              (activeIndicatorTitles.length > 0
                                ? Math.min(4, activeIndicatorTitles.length) * 14 + 18
                                : 0),
                            row1BottomPx: 40,
                            leftHudRightPx: 220,
                          }
                        : undefined,
                    onRenderStroke: (strokeId, targetCtx) => {
                      const st = strokeMap4k.get(strokeId);
                      if (!st) return;
                      targetCtx.save();
                      targetCtx.beginPath();
                      targetCtx.rect(0, 0, refDrawW, REF_HEIGHT);
                      targetCtx.clip();
                      drawPenStroke(
                        targetCtx,
                        st,
                        adaptedChart,
                        adaptedSeries,
                        adaptedAffine,
                        UHD_DPR,
                        refDrawW,
                        adaptedPointToCoord
                      );
                      targetCtx.restore();
                    },
                  }
                );
              }
              if (includeFocusedSigFlag && snapFocusedSig) {
                renderFocusedAutoSignalOverlay(
                  smcCtx,
                  REF_WIDTH,
                  REF_HEIGHT,
                  adaptedChart,
                  adaptedSeries,
                  activeCandles,
                  snapFocusedSig,
                  granularity,
                  isDarkThemeRef.current,
                  UHD_DPR,
                  priceScaleWidthPx,
                  {
                    chartSmcSettings: smcSettingsRef.current,
                    chartSmcData: smcDataRef.current,
                    chartIndicatorsVisible: shouldRenderSnapSmc,
                    chartSettings: chartSettingsRef.current,
                  }
                );
              }
              smcCtx.restore();

              if (outFlowBatches4k.length > 0) {
                kramatFlow4kCanvas = document.createElement('canvas');
                kramatFlow4kCanvas.width = UHD_WIDTH;
                kramatFlow4kCanvas.height = UHD_HEIGHT;
                const flowCtx = kramatFlow4kCanvas.getContext('2d');
                if (flowCtx) {
                  flowCtx.save();
                  flowCtx.setTransform(UHD_WIDTH / REF_WIDTH, 0, 0, UHD_HEIGHT / REF_HEIGHT, 0, 0);
                  renderKramatFlowLayer(flowCtx, REF_WIDTH, REF_HEIGHT, outFlowBatches4k);
                  flowCtx.restore();
                }
              }
            }
          }

          // Render crisp native 4K Pen/Doodle overlay canvas for remaining foreground strokes
          let pen4kCanvas: HTMLCanvasElement | null = null;
          const foregroundStrokes4k = snapPenIds
            .map((id) => strokeMap4k.get(id))
            .filter((s): s is PenStroke => Boolean(s));
          if (foregroundStrokes4k.length > 0) {
            pen4kCanvas = document.createElement('canvas');
            pen4kCanvas.width = UHD_WIDTH;
            pen4kCanvas.height = UHD_HEIGHT;
            const penCtx = pen4kCanvas.getContext('2d');
            if (penCtx) {
              penCtx.save();
              penCtx.setTransform(UHD_WIDTH / REF_WIDTH, 0, 0, UHD_HEIGHT / REF_HEIGHT, 0, 0);
              penCtx.beginPath();
              penCtx.rect(0, 0, refDrawW, REF_HEIGHT);
              penCtx.clip();
              for (const stroke of foregroundStrokes4k) {
                drawPenStroke(
                  penCtx,
                  stroke,
                  adaptedChart,
                  adaptedSeries,
                  adaptedAffine,
                  UHD_DPR,
                  refDrawW,
                  adaptedPointToCoord
                );
              }
              penCtx.restore();
            }
          }

          const offscreenOverlays = collectCaptureOverlayData(
            adaptedChart,
            adaptedSeries,
            refDrawW
          );

          if (offscreenChart) {
            try {
              offscreenChart.remove();
            } catch {
              // ignore
            }
            offscreenChart = null;
          }

          return captureChartComposite(null, null, smc4kCanvas, {
            symbolInfo,
            granularity,
            livePrice: livePriceRef.current,
            theme: currentSettings.theme,
            backgroundColor: currentSettings.backgroundColor,
            ...options,
            baseCanvasOverride: offscreenBaseCanvas,
            kramatFlowCanvasOverride: kramatFlow4kCanvas,
            targetWidth: UHD_WIDTH,
            targetHeight: UHD_HEIGHT,
            overlayScale: UHD_DPR,
            priceScaleWidthPx,
            penCanvasOverride: pen4kCanvas,
            activeIndicatorTitles,
            showBullBearBg: currentSettings.showBullBearBg,
            bullBearOpacity: currentSettings.bullBearOpacity,
            customBgImageEl: customBgImageElRef.current,
            customBgFit: currentSettings.customBgFit,
            orderOverlays: offscreenOverlays.orderOverlays,
            livePriceBadge: offscreenOverlays.livePriceBadge,
            economicMarkers: offscreenOverlays.economicMarkers,
            focusedSignalStrip: offscreenOverlays.focusedSignalStrip,
          });
        } catch (err) {
          console.warn('4K UHD offscreen capture failed, falling back to live canvas:', err);
          const fallbackOverlays = collectCaptureOverlayData(
            liveChart,
            mainSeriesRef.current,
            Math.max(100, (liveContainerW || 360) - livePriceScaleW)
          );
          return captureChartComposite(liveChart, liveContainer, smcCanvasRef.current, {
            symbolInfo,
            granularity,
            livePrice: livePriceRef.current,
            theme: currentSettings.theme,
            backgroundColor: currentSettings.backgroundColor,
            ...options,
            kramatFlowCanvasOverride: kramatFlowCanvasRef.current,
            activeIndicatorTitles,
            showBullBearBg: currentSettings.showBullBearBg,
            bullBearOpacity: currentSettings.bullBearOpacity,
            customBgImageEl: customBgImageElRef.current,
            customBgFit: currentSettings.customBgFit,
            orderOverlays: fallbackOverlays.orderOverlays,
            livePriceBadge: fallbackOverlays.livePriceBadge,
            economicMarkers: fallbackOverlays.economicMarkers,
            focusedSignalStrip: fallbackOverlays.focusedSignalStrip,
          });
        } finally {
          if (offscreenChart) {
            try {
              offscreenChart.remove();
            } catch {
              // ignore
            }
          }
          try {
            offscreenContainer.remove();
          } catch {
            // ignore
          }
        }
      },
      [symbolInfo, granularity, backtestCurrency]
    );

    useEffect(() => {
      if (onRegisterCapture) {
        onRegisterCapture(captureChart);
      }
    }, [onRegisterCapture, captureChart]);

    const onLoadMoreHistoryRef = useRef(onLoadMoreHistory);
    onLoadMoreHistoryRef.current = onLoadMoreHistory;

    const candlesPropRef = useRef<Candle[]>(candles);
    const candlesRef = useRef<Candle[]>(candles);
    const lastVpsBrokerTickAtMsRef = useRef<number>(0);
    if (candlesPropRef.current !== candles) {
      candlesPropRef.current = candles;
      candlesRef.current = candles;
    }

    const sanitizedCandlesRef = useRef<Array<{ time: UTCTimestamp; open: number; high: number; low: number; close: number }>>([]);

    // Fast O(1) lookup map for candles by timestamp to prevent array traversal on mouse move
    const candlesMapRef = useRef<Map<number, Candle>>(new Map());
    useEffect(() => {
      const map = candlesMapRef.current;
      if (candles.length === 0) {
        map.clear();
        return;
      }
      if (map.size === 0 || Math.abs(map.size - candles.length) > 5) {
        map.clear();
        for (let i = 0; i < candles.length; i++) {
          map.set(candles[i].time, candles[i]);
        }
      } else {
        for (let i = Math.max(0, candles.length - 3); i < candles.length; i++) {
          map.set(candles[i].time, candles[i]);
        }
      }
    }, [candles]);

    const symbolInfoRef = useRef<SymbolInfo>(symbolInfo);
    symbolInfoRef.current = symbolInfo;

    const granularityRef = useRef<number>(granularity);
    granularityRef.current = granularity;

    const isCutModeRef = useRef<boolean>(isCutMode);
    isCutModeRef.current = isCutMode;

    const isReplayActiveRef = useRef<boolean>(!!isReplayActive);
    isReplayActiveRef.current = !!isReplayActive;

    const onSelectCutPointRef = useRef(onSelectCutPoint);
    onSelectCutPointRef.current = onSelectCutPoint;

    const onHoverCandleRef = useRef(onHoverCandle);
    onHoverCandleRef.current = onHoverCandle;

    const isPausedRef = useRef<boolean>(!!isPaused);
    isPausedRef.current = !!isPaused;

    const isLoadingMoreHistoryRef = useRef<boolean>(!!isLoadingMoreHistory);
    isLoadingMoreHistoryRef.current = !!isLoadingMoreHistory;

    const chartSettingsRef = useRef<ChartSettings>(chartSettings);
    chartSettingsRef.current = chartSettings;

    // Track previous data signature to determine when to use lightweight series.update() vs full series.setData()
    const lastDataSignatureRef = useRef<{
      symbolId: string;
      granularity: number;
      chartType: string;
      firstTimestamp: number;
      lastTimestamp: number;
      length: number;
      isReplayActive: boolean;
      lastBarSnapshot?: { time: number; open: number; high: number; low: number; close: number };
      prevLastBarSnapshot?: { time: number; open: number; high: number; low: number; close: number };
    }>({
      symbolId: symbolInfo.id,
      granularity,
      chartType: chartSettings.chartType,
      firstTimestamp: 0,
      lastTimestamp: 0,
      length: 0,
      isReplayActive,
      lastBarSnapshot: undefined,
      prevLastBarSnapshot: undefined,
    });

    const lastLoadMoreTriggerTimeRef = useRef<number>(0);

    // UI state for bottom controls (Auto-scale, Log-scale, Scroll to real-time chevron)
    const [isAutoScale, setIsAutoScale] = useState<boolean>(true);
    const [isLogScale, setIsLogScale] = useState<boolean>(chartSettings.logScale || false);
    const [showScrollToRealtime, setShowScrollToRealtime] = useState<boolean>(false);
    const [priceScaleWidth, setPriceScaleWidth] = useState<number>(74);
    const priceScaleWidthRef = useRef<number>(74);
    useEffect(() => {
      onPriceScaleWidthChange?.(priceScaleWidth);
    }, [onPriceScaleWidthChange, priceScaleWidth]);
    const [chartVersion, setChartVersion] = useState<number>(0);
    const economicMarkersRecomputeRef = useRef<(() => void) | null>(null);

    // Viewport & scroll position preservation refs to prevent jumping to latest bar
    const isUserScrolledAwayRef = useRef<boolean>(false);
    const showScrollToRealtimeRef = useRef<boolean>(false);
    const userVisibleLogicalRangeRef = useRef<{ from: number; to: number } | null>(null);
    const visibleAnchorTimeRef = useRef<{ centerTime: number; span: number; offsetFromCenter: number } | null>(null);
    const isUserDraggingRef = useRef<boolean>(false);
    const currentShiftVisibleRangeRef = useRef<boolean>(true);
    const lastUserInteractAtMsRef = useRef<number>(0);
    const lastDatasetReloadAtMsRef = useRef<number>(0);
    const pendingRangeRestoreRafRef = useRef<number | null>(null);
    const hasUserAdjustedZoomRef = useRef<boolean>(false);
    const lastViewportTierRef = useRef<ResponsiveChartMetrics['tier'] | ''>('');

    // Synchronize isLogScale with chartSettings.logScale
    useEffect(() => {
      setIsLogScale(chartSettings.logScale || false);
    }, [chartSettings.logScale]);

    // Direct DOM ref for Live Price & Countdown Badge to avoid triggering React component re-renders during dragging
    const priceBadgeRef = useRef<HTMLDivElement>(null);
    const priceTextRef = useRef<HTMLDivElement>(null);
    const countdownDomRef = useRef<HTMLDivElement>(null);
    const currentCountdownTextRef = useRef<string>('');
    const badgeSyncRafRef = useRef<number | null>(null);

    useLayoutEffect(() => {
      const badgeEl = priceBadgeRef.current;
      if (badgeEl) {
        badgeEl.style.display = 'none';
        badgeEl.style.top = '0px';
        badgeEl.style.backgroundColor = '#131722';
      }
      if (countdownDomRef.current) {
        countdownDomRef.current.style.display = 'none';
      }
      return () => {
        if (badgeSyncRafRef.current !== null) {
          cancelAnimationFrame(badgeSyncRafRef.current);
          badgeSyncRafRef.current = null;
        }
      };
    }, []);

    // Replay Cut Mode vertical guideline state and visible logical range preservation ref
    const [cutGuideX, setCutGuideX] = useState<number | null>(null);
    const isDraggingCutLineRef = useRef<boolean>(false);
    const lastHoveredTimeRef = useRef<number | null>(null);
    const savedReplayRangeRef = useRef<{ from: number; to: number } | null>(null);
    const replayCutPreservedRangeRef = useRef<{ from: number; to: number } | null>(null);
    const isReplayCutInProgressRef = useRef<boolean>(false);
    const isUpdatingDatasetRef = useRef<boolean>(false);
    const smcOverlayRenderRef = useRef<(() => void) | null>(null);

    // Ballpoint Pen Scribble / Drawing State (supports controlled props from BottomBar)
    const penCanvasRef = useRef<HTMLCanvasElement>(null);
    const [internalIsPenMode, setInternalIsPenMode] = useState<boolean>(false);
    const [internalIsPenToolbarOpen, setInternalIsPenToolbarOpen] = useState<boolean>(false);
    const isPenMode = isPenModeProp !== undefined ? isPenModeProp : internalIsPenMode;
    const setIsPenMode = onSetIsPenModeProp || setInternalIsPenMode;
    const isPenToolbarOpen = isPenToolbarOpenProp !== undefined ? isPenToolbarOpenProp : internalIsPenToolbarOpen;
    const setIsPenToolbarOpen = onSetIsPenToolbarOpenProp || setInternalIsPenToolbarOpen;
    const [penDrawType, setPenDrawType] = useState<PenBaseDrawType>('free');
    const penDrawTypeRef = useRef<PenBaseDrawType>(penDrawType);
    penDrawTypeRef.current = penDrawType;
    const [activeDrawingToolId, setActiveDrawingToolId] = useState<string>('brush');
    const activeDrawingToolIdRef = useRef<string>(activeDrawingToolId);
    activeDrawingToolIdRef.current = activeDrawingToolId;
    const [favoriteToolIds, setFavoriteToolIds] = useState<string[]>(() => loadFavoriteToolIds());
    const [showFavoritesOnChart, setShowFavoritesOnChart] = useState<boolean>(() =>
      loadShowFavoritesOnChart()
    );

    useEffect(() => {
      const syncFavoritesState = () => {
        setFavoriteToolIds(loadFavoriteToolIds());
        setShowFavoritesOnChart(loadShowFavoritesOnChart());
      };
      window.addEventListener(DRAWING_FAVORITES_SYNC_EVENT, syncFavoritesState);
      window.addEventListener('storage', syncFavoritesState);
      return () => {
        window.removeEventListener(DRAWING_FAVORITES_SYNC_EVENT, syncFavoritesState);
        window.removeEventListener('storage', syncFavoritesState);
      };
    }, []);

    const favoriteToolItems = useMemo(
      () =>
        favoriteToolIds
          .map((id) => DRAWING_TOOLS_LIST.find((t) => t.id === id))
          .filter((t): t is DrawingToolItem => Boolean(t)),
      [favoriteToolIds]
    );
    const [pendingTextAnnotation, setPendingTextAnnotation] = useState<{
      stroke: PenStroke;
      text: string;
      placeholder: string;
    } | null>(null);
    const pendingTextAnnotationRef = useRef(pendingTextAnnotation);
    pendingTextAnnotationRef.current = pendingTextAnnotation;
    const [penFibConfig] = useState<PenFibConfig>(() => {
      try {
        const saved = localStorage.getItem('masterfx_pen_fib_config_v2');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && Array.isArray(parsed.levels)) {
            return normalizeFibConfig(parsed);
          }
        }
      } catch {}
      return normalizeFibConfig(DEFAULT_PEN_FIB_CONFIG);
    });
    const [autoStraighten, setAutoStraighten] = useState<boolean>(() => {
      try {
        return localStorage.getItem('masterfx_pen_angle_snap') === 'true';
      } catch {
        return false;
      }
    });
    const autoStraightenRef = useRef<boolean>(autoStraighten);
    autoStraightenRef.current = autoStraighten;
    const toggleAutoStraighten = useCallback(() => {
      setAutoStraighten((prev) => {
        const next = !prev;
        autoStraightenRef.current = next;
        try {
          localStorage.setItem('masterfx_pen_angle_snap', String(next));
        } catch {}
        return next;
      });
    }, []);

    const [internalMagnetMode, setInternalMagnetMode] = useState<MagnetMode>(() => {
      try {
        const saved = localStorage.getItem('masterfx_pen_magnet_mode');
        if (saved === 'weak' || saved === 'strong' || saved === 'off') return saved;
      } catch {}
      return 'off';
    });
    const magnetMode = magnetModeProp !== undefined ? magnetModeProp : internalMagnetMode;
    const magnetModeRef = useRef<MagnetMode>(magnetMode);
    magnetModeRef.current = magnetMode;
    const setMagnetModeValue = useCallback(
      (next: MagnetMode) => {
        magnetModeRef.current = next;
        try {
          localStorage.setItem('masterfx_pen_magnet_mode', next);
        } catch {}
        if (onSetMagnetModeProp) {
          onSetMagnetModeProp(next);
        } else {
          setInternalMagnetMode(next);
        }
      },
      [onSetMagnetModeProp]
    );
    const cycleMagnetMode = useCallback(() => {
      const prev = magnetModeRef.current;
      const next: MagnetMode = prev === 'off' ? 'weak' : prev === 'weak' ? 'strong' : 'off';
      setMagnetModeValue(next);
    }, [setMagnetModeValue]);

    const stayInDrawingModeRef = useRef<boolean>(stayInDrawingMode);
    stayInDrawingModeRef.current = stayInDrawingMode;
    const hideIndicatorsRef = useRef<boolean>(hideIndicators);
    hideIndicatorsRef.current = hideIndicators;
    const hasAimedPointRef = useRef<boolean>(false);
    const [drawingStepState, setDrawingStepState] = useState<{
      placedCount: number;
      hasAimed: boolean;
    }>({ placedCount: 0, hasAimed: false });

    const snapIndicatorRef = useRef<{ x: number; y: number; badge?: string } | null>(null);
    const activeCrosshairRef = useRef<{ x: number; y: number; price: number | null; time: number | null } | null>(null);
    const isNativeCrosshairActiveRef = useRef<boolean>(false);
    const isNativeCrosshairHiddenRef = useRef<boolean>(false);
    const crosshairPriceBadgeRef = useRef<HTMLDivElement | null>(null);
    const crosshairTimeBadgeRef = useRef<HTMLDivElement | null>(null);
    const selectedPriceBandRef = useRef<HTMLDivElement | null>(null);
    const selectedPriceBadgeRefs = useRef<[HTMLDivElement | null, HTMLDivElement | null, HTMLDivElement | null]>([null, null, null]);
    const selectedTimeBandRef = useRef<HTMLDivElement | null>(null);
    const selectedTimeBadgeRefs = useRef<[HTMLDivElement | null, HTMLDivElement | null]>([null, null]);
    const annotationImageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
    const upgradedLegacyImageIdsRef = useRef<Set<string>>(new Set());
    const isDraggingStrokeRef = useRef<boolean>(false);

    const setNativeCrosshairHidden = useCallback((shouldHide: boolean) => {
      const chart = chartRef.current;
      if (shouldHide) {
        isNativeCrosshairActiveRef.current = false;
        if (chart) {
          try {
            chart.clearCrosshairPosition();
          } catch {}
          if (!isNativeCrosshairHiddenRef.current) {
            isNativeCrosshairHiddenRef.current = true;
            try {
              chart.applyOptions({ crosshair: { mode: CrosshairMode.Hidden } });
            } catch {}
          }
        } else {
          isNativeCrosshairHiddenRef.current = true;
        }
      } else {
        if (chart && isNativeCrosshairHiddenRef.current) {
          isNativeCrosshairHiddenRef.current = false;
          try {
            chart.clearCrosshairPosition();
            chart.applyOptions({ crosshair: { mode: CrosshairMode.Normal } });
          } catch {}
        } else {
          isNativeCrosshairHiddenRef.current = false;
        }
      }
    }, []);
    const [penArrowEnabled, setPenArrowEnabled] = useState<boolean>(() => {
      try {
        const saved = localStorage.getItem('masterfx_pen_arrow_enabled');
        return saved !== null ? saved === 'true' : true;
      } catch {
        return true;
      }
    });
    const [penColor] = useState<string>(DEFAULT_DRAWING_ACCENT_COLOR);
    const [penWidth] = useState<number>(1);
    const getThemeCandlePalette = useCallback(() => {
      const s = chartSettingsRef.current;
      return {
        bullColor: s.bullishBodyColor || DEFAULT_DRAWING_BULL_COLOR,
        bearColor: s.bearishBodyColor || DEFAULT_DRAWING_BEAR_COLOR,
        accentColor: DEFAULT_DRAWING_ACCENT_COLOR,
      };
    }, []);
    const getThemeDefaultDrawingColor = useCallback(
      (toolId?: string) => resolveDefaultToolColor(toolId, getThemeCandlePalette()),
      [getThemeCandlePalette]
    );
    const buildThemePositionConfig = useCallback(() => {
      const { bullColor, bearColor } = getThemeCandlePalette();
      return normalizePositionToolConfig({
        targetFillColor: bullColor,
        stopFillColor: bearColor,
      });
    }, [getThemeCandlePalette]);
    const ensurePenWidth1pxMigrated = () => {
      try {
        const MIGRATION_KEY = 'masterfx_pen_width_1px_migrated_v1';
        if (localStorage.getItem(MIGRATION_KEY) === '1') return;
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (!key) continue;
          if (key.startsWith('masterfx_pen_doodles_')) {
            const raw = localStorage.getItem(key);
            if (!raw) continue;
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              const updated = parsed.map((stroke: PenStroke) =>
                stroke.toolId === 'highlighter' ? stroke : { ...stroke, width: 1 }
              );
              localStorage.setItem(key, JSON.stringify(updated));
            }
          }
        }
        const tplRaw = localStorage.getItem('masterfx_drawing_templates_v1');
        if (tplRaw) {
          const tplParsed = JSON.parse(tplRaw);
          if (Array.isArray(tplParsed)) {
            const updatedTpls = tplParsed.map((tpl: any) =>
              tpl?.toolId !== 'highlighter' && tpl?.style?.width === 2.5
                ? { ...tpl, style: { ...tpl.style, width: 1 } }
                : tpl
            );
            localStorage.setItem('masterfx_drawing_templates_v1', JSON.stringify(updatedTpls));
          }
        }
        localStorage.setItem(MIGRATION_KEY, '1');
      } catch {}
    };
    const ensureAiDrawingsProfessionalStyleMigrated = () => {
      try {
        const MIGRATION_KEY = 'masterfx_ai_drawings_thin_borderless_v1';
        if (localStorage.getItem(MIGRATION_KEY) === '1') return;
        const borderlessTools = new Set([
          'rectangle',
          'rotated_rectangle',
          'circle',
          'ellipse',
          'triangle',
          'arc',
          'long_position',
          'short_position',
          'price_range',
          'date_range',
          'date_price_range',
          'anchored_vp',
          'fixed_range_vp',
          'gann_box',
        ]);
        const filledSandboxKinds = new Set(['zone', 'rect', 'polygon', 'circle', 'ellipse']);
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (!key || !key.startsWith('masterfx_pen_doodles_')) continue;
          const raw = localStorage.getItem(key);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed)) continue;
          let changed = false;
          const updated = parsed.map((stroke: PenStroke) => {
            if (!stroke || typeof stroke.id !== 'string' || !stroke.id.startsWith('ai_plan_')) {
              return stroke;
            }
            changed = true;
            const isBox = stroke.type === 'box' || (stroke.toolId ? borderlessTools.has(stroke.toolId) : false);
            const nextStroke: PenStroke = {
              ...stroke,
              width: 1,
              ...(isBox
                ? {
                    showBorder: false,
                    fillEnabled: stroke.fillEnabled !== false,
                    fillOpacity:
                      typeof stroke.fillOpacity === 'number' && stroke.fillOpacity > 0
                        ? stroke.fillOpacity
                        : 0.16,
                  }
                : {}),
              ...(stroke.fibConfig
                ? { fibConfig: { ...stroke.fibConfig, lineWidth: 1 } }
                : {}),
              ...(Array.isArray(stroke.sandboxShapes)
                ? {
                    sandboxShapes: stroke.sandboxShapes.map((sh) => {
                      const isFilled = filledSandboxKinds.has(sh.kind);
                      return {
                        ...sh,
                        width: 1,
                        ...(isFilled
                          ? {
                              showBorder: false,
                              fillOpacity:
                                typeof sh.fillOpacity === 'number' && sh.fillOpacity > 0
                                  ? sh.fillOpacity
                                  : 0.16,
                            }
                          : {}),
                      };
                    }),
                  }
                : {}),
            };
            return nextStroke;
          });
          if (changed) {
            localStorage.setItem(key, JSON.stringify(updated));
          }
        }
        localStorage.setItem(MIGRATION_KEY, '1');
      } catch {}
    };
    const ensureAiDrawingsForwardBarsMigrated = () => {
      try {
        const MIGRATION_KEY = 'masterfx_ai_drawings_forward_bars_v1';
        if (localStorage.getItem(MIGRATION_KEY) === '1') return;
        const forwardTools = new Set([
          'rectangle',
          'rotated_rectangle',
          'long_position',
          'short_position',
          'fib_retracement',
          'fib_extension',
          'fib_channel',
        ]);
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (!key || !key.startsWith('masterfx_pen_doodles_')) continue;
          const raw = localStorage.getItem(key);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed)) continue;
          let changed = false;
          const updated = parsed.map((stroke: PenStroke) => {
            if (!stroke || typeof stroke.id !== 'string' || !stroke.id.startsWith('ai_plan_')) {
              return stroke;
            }
            if (stroke.aiManuallyBounded) return stroke;
            const toolId = stroke.toolId || '';
            const isSandboxExtending =
              toolId === 'ai_sandbox' &&
              Array.isArray(stroke.sandboxShapes) &&
              stroke.sandboxShapes.some(
                (sh) => (sh.kind === 'zone' || sh.kind === 'rect') && sh.extendRight !== false
              );
            const isForwardTool =
              forwardTools.has(toolId) || (stroke.type === 'box' && !toolId) || isSandboxExtending;
            if (!isForwardTool) return stroke;
            if (typeof stroke.extendBarsForward === 'number' && stroke.extendBarsForward >= 10) {
              return stroke;
            }
            changed = true;
            return {
              ...stroke,
              extendBarsForward:
                toolId === 'long_position' || toolId === 'short_position' ? 14 : 10,
            };
          });
          if (changed) {
            localStorage.setItem(key, JSON.stringify(updated));
          }
        }
        localStorage.setItem(MIGRATION_KEY, '1');
      } catch {}
    };
    const ensureDrawingColorsThemeMigrated = () => {
      try {
        const MIGRATION_KEY = 'masterfx_drawing_colors_theme_v1';
        if (localStorage.getItem(MIGRATION_KEY) === '1') return;
        const bullColor = chartSettingsRef.current.bullishBodyColor || DEFAULT_DRAWING_BULL_COLOR;
        const bearColor = chartSettingsRef.current.bearishBodyColor || DEFAULT_DRAWING_BEAR_COLOR;
        const accent = DEFAULT_DRAWING_ACCENT_COLOR;
        const secondary = DEFAULT_DRAWING_SECONDARY_COLOR;
        const legacyNeutral = new Set([
          '#000000',
          '#131722',
          '#1e222d',
          '#334155',
          '#525866',
          '#64748b',
          '#737373',
          '#94a3b8',
        ]);
        const isLegacy = (c: unknown): c is string =>
          typeof c === 'string' && legacyNeutral.has(c.trim().toLowerCase());
        const upgradeLevelArr = (arr: any, mapFn?: (lvl: any) => string) => {
          if (!Array.isArray(arr)) return { arr, changed: false };
          let changed = false;
          const next = arr.map((lvl: any) => {
            if (!lvl || !isLegacy(lvl.color)) return lvl;
            changed = true;
            return { ...lvl, color: mapFn ? mapFn(lvl) : accent };
          });
          return { arr: next, changed };
        };
        const upgradeColorKeys = (
          obj: any,
          mapping: Record<string, string>
        ): { obj: any; changed: boolean } => {
          if (!obj || typeof obj !== 'object') return { obj, changed: false };
          let changed = false;
          let next = obj;
          for (const [k, target] of Object.entries(mapping)) {
            if (isLegacy(obj[k])) {
              if (!changed) next = { ...obj };
              next[k] = target;
              changed = true;
            }
          }
          return { obj: next, changed };
        };
        const upgradeStyleObject = (target: any, toolId?: string): { obj: any; changed: boolean } => {
          if (!target || typeof target !== 'object') return { obj: target, changed: false };
          let changed = false;
          const next: any = { ...target };
          const defaultToolCol = resolveDefaultToolColor(toolId, {
            bullColor,
            bearColor,
            accentColor: accent,
          });
          if (isLegacy(next.color)) {
            next.color = defaultToolCol;
            changed = true;
          }
          if (isLegacy(next.fillColor)) {
            next.fillColor = accent;
            changed = true;
          }
          if ((toolId === 'text' || toolId === 'anchored_text') && isLegacy(next.textColor)) {
            next.textColor = accent;
            changed = true;
          }
          if (next.fibConfig) {
            const c = upgradeColorKeys(next.fibConfig, {
              trendLineColor: secondary,
              oneColor: accent,
            });
            const lv = upgradeLevelArr(c.obj.levels, (l) =>
              Math.abs(l.ratio - 0.5) < 0.001
                ? bullColor
                : l.ratio === 0 || Math.abs(l.ratio - 0.618) < 0.001 || Math.abs(l.ratio - 0.786) < 0.001 || l.ratio === 1
                  ? accent
                  : Math.abs(l.ratio + 0.618) < 0.001 || Math.abs(l.ratio - 1.618) < 0.001
                    ? bearColor
                    : secondary
            );
            if (c.changed || lv.changed) {
              next.fibConfig = { ...c.obj, levels: lv.arr };
              changed = true;
            }
          }
          if (next.channelConfig) {
            const c = upgradeColorKeys(next.channelConfig, { backgroundColor: accent });
            const lv = upgradeLevelArr(c.obj.levels, (l) =>
              l.ratio === 0 || l.ratio === 1 ? accent : secondary
            );
            if (c.changed || lv.changed) {
              next.channelConfig = { ...c.obj, levels: lv.arr };
              changed = true;
            }
          }
          if (next.regressionConfig) {
            const c = upgradeColorKeys(next.regressionConfig, {
              baseColor: accent,
              upColor: bullColor,
              downColor: bearColor,
            });
            if (c.changed) {
              next.regressionConfig = c.obj;
              changed = true;
            }
          }
          if (next.pitchforkConfig) {
            const c = upgradeColorKeys(next.pitchforkConfig, {
              medianColor: accent,
              oneColor: accent,
            });
            const lv = upgradeLevelArr(c.obj.levels, (l) =>
              l.ratio === 0.5 ? bullColor : l.ratio === 1 || Math.abs(l.ratio - 0.618) < 0.001 ? accent : secondary
            );
            if (c.changed || lv.changed) {
              next.pitchforkConfig = { ...c.obj, levels: lv.arr };
              changed = true;
            }
          }
          if (next.fibTimeConfig) {
            const c = upgradeColorKeys(next.fibTimeConfig, {
              trendLineColor: secondary,
              oneColor: accent,
            });
            const lv = upgradeLevelArr(c.obj.levels, (l) =>
              l.ratio === 0.5 ? bullColor : l.ratio === 0 || l.ratio === 1 || Math.abs(l.ratio - 0.618) < 0.001 ? accent : secondary
            );
            if (c.changed || lv.changed) {
              next.fibTimeConfig = { ...c.obj, levels: lv.arr };
              changed = true;
            }
          }
          if (next.fibSpeedFanConfig) {
            const c = upgradeColorKeys(next.fibSpeedFanConfig, {
              oneColor: accent,
              gridColor: secondary,
            });
            const pl = upgradeLevelArr(c.obj.priceLevels, (l) =>
              l.ratio === 0.5 ? bullColor : l.ratio === 0 || l.ratio === 1 || Math.abs(l.ratio - 0.618) < 0.001 ? accent : secondary
            );
            const tl = upgradeLevelArr(c.obj.timeLevels, (l) =>
              l.ratio === 0.5 ? bullColor : l.ratio === 0 || l.ratio === 1 || Math.abs(l.ratio - 0.618) < 0.001 ? accent : secondary
            );
            if (c.changed || pl.changed || tl.changed) {
              next.fibSpeedFanConfig = { ...c.obj, priceLevels: pl.arr, timeLevels: tl.arr };
              changed = true;
            }
          }
          if (next.fibGeoShapeConfig) {
            const c = upgradeColorKeys(next.fibGeoShapeConfig, {
              trendLineColor: secondary,
              oneColor: accent,
            });
            const lv = upgradeLevelArr(c.obj.levels, (l) =>
              l.ratio === 0.5 ? bullColor : l.ratio === 1 || Math.abs(l.ratio - 0.618) < 0.001 ? accent : secondary
            );
            if (c.changed || lv.changed) {
              next.fibGeoShapeConfig = { ...c.obj, levels: lv.arr };
              changed = true;
            }
          }
          if (next.gannBoxConfig) {
            const c = upgradeColorKeys(next.gannBoxConfig, {
              oneColor: accent,
              anglesColor: secondary,
            });
            const pl = upgradeLevelArr(c.obj.priceLevels, (l) =>
              l.ratio === 0.5 ? bullColor : l.ratio === 0 || l.ratio === 1 || Math.abs(l.ratio - 0.618) < 0.001 ? accent : secondary
            );
            const tl = upgradeLevelArr(c.obj.timeLevels, (l) =>
              l.ratio === 0.5 ? bullColor : l.ratio === 0 || l.ratio === 1 || Math.abs(l.ratio - 0.618) < 0.001 ? accent : secondary
            );
            if (c.changed || pl.changed || tl.changed) {
              next.gannBoxConfig = { ...c.obj, priceLevels: pl.arr, timeLevels: tl.arr };
              changed = true;
            }
          }
          if (next.gannSquareConfig) {
            const c = upgradeColorKeys(next.gannSquareConfig, { oneColor: accent });
            const lv = upgradeLevelArr(c.obj.levels, (l) => (l.ratio === 3 ? bullColor : accent));
            const fn = upgradeLevelArr(c.obj.fans, (l) => (l.ratio === 0.5 ? bullColor : l.ratio === 1 ? accent : secondary));
            const ar = upgradeLevelArr(c.obj.arcs, (l) => (l.ratio === 3 ? bullColor : accent));
            if (c.changed || lv.changed || fn.changed || ar.changed) {
              next.gannSquareConfig = { ...c.obj, levels: lv.arr, fans: fn.arr, arcs: ar.arr };
              changed = true;
            }
          }
          if (next.gannFanConfig) {
            const c = upgradeColorKeys(next.gannFanConfig, { oneColor: accent });
            const an = upgradeLevelArr(c.obj.angles, (l) => (l.ratio === 0.5 ? bullColor : l.ratio === 1 ? accent : secondary));
            if (c.changed || an.changed) {
              next.gannFanConfig = { ...c.obj, angles: an.arr };
              changed = true;
            }
          }
          if (next.forecastConfig) {
            const c = upgradeColorKeys(next.forecastConfig, {
              sourceBgColor: accent,
              sourceBorderColor: accent,
              targetBgColor: secondary,
              targetBorderColor: secondary,
            });
            if (c.changed) {
              next.forecastConfig = c.obj;
              changed = true;
            }
          }
          if (next.ghostFeedConfig) {
            const c = upgradeColorKeys(next.ghostFeedConfig, { wickColor: secondary });
            if (c.changed) {
              next.ghostFeedConfig = c.obj;
              changed = true;
            }
          }
          if (next.sectorConfig) {
            const c = upgradeColorKeys(next.sectorConfig, { fill1Color: bullColor });
            if (c.changed) {
              next.sectorConfig = c.obj;
              changed = true;
            }
          }
          if (next.anchoredVwapConfig) {
            const c = upgradeColorKeys(next.anchoredVwapConfig, {
              lowerBand1Color: secondary,
              upperBand1Color: secondary,
              bg1Color: accent,
              lowerBand2Color: '#fb923c',
              upperBand2Color: '#fb923c',
            });
            if (c.changed) {
              next.anchoredVwapConfig = c.obj;
              changed = true;
            }
          }
          if (next.volumeProfileConfig) {
            const c = upgradeColorKeys(next.volumeProfileConfig, {
              valuesColor: accent,
              vahColor: bullColor,
              valColor: bearColor,
              pocColor: accent,
              devPocColor: accent,
              devVaColor: secondary,
              histogramBoxColor: accent,
            });
            if (c.changed) {
              next.volumeProfileConfig = c.obj;
              changed = true;
            }
          }
          if (next.rangeConfig) {
            const c = upgradeColorKeys(next.rangeConfig, {
              borderColor: accent,
              labelBgColor: accent,
            });
            if (c.changed) {
              next.rangeConfig = c.obj;
              changed = true;
            }
          }
          if (next.annotationConfig) {
            const isDarkPill =
              toolId === 'price_label' ||
              toolId === 'price_note' ||
              toolId === 'comment' ||
              toolId === 'signpost';
            const c = upgradeColorKeys(next.annotationConfig, {
              ...(isDarkPill ? { textBgColor: accent, textBorderColor: accent } : {}),
              lineColor: accent,
            });
            if (c.changed) {
              next.annotationConfig = c.obj;
              changed = true;
            }
          }
          if (Array.isArray(next.sandboxShapes)) {
            let shChanged = false;
            const nextShapes = next.sandboxShapes.map((sh: any) => {
              if (!sh || typeof sh !== 'object') return sh;
              const c = upgradeColorKeys(sh, { color: accent, fillColor: accent });
              if (c.changed) shChanged = true;
              return c.obj;
            });
            if (shChanged) {
              next.sandboxShapes = nextShapes;
              changed = true;
            }
          }
          return { obj: next, changed };
        };
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (!key || !key.startsWith('masterfx_pen_doodles_')) continue;
          const raw = localStorage.getItem(key);
          if (!raw) continue;
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed)) continue;
          let changed = false;
          const updated = parsed.map((stroke: PenStroke) => {
            const res = upgradeStyleObject(stroke, stroke?.toolId);
            if (res.changed) changed = true;
            return res.obj;
          });
          if (changed) localStorage.setItem(key, JSON.stringify(updated));
        }
        const lastRaw = localStorage.getItem('masterfx_drawing_last_styles_v2');
        if (lastRaw) {
          const parsed = JSON.parse(lastRaw);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            let changed = false;
            const nextMap: Record<string, any> = {};
            for (const [scopeKey, style] of Object.entries(parsed)) {
              const res = upgradeStyleObject(style, scopeKey);
              if (res.changed) changed = true;
              nextMap[scopeKey] = res.obj;
            }
            if (changed) {
              localStorage.setItem('masterfx_drawing_last_styles_v2', JSON.stringify(nextMap));
            }
          }
        }
        const tplRaw = localStorage.getItem('masterfx_drawing_templates_v1');
        if (tplRaw) {
          const tplParsed = JSON.parse(tplRaw);
          if (Array.isArray(tplParsed)) {
            let changed = false;
            const nextTpls = tplParsed.map((tpl: any) => {
              if (!tpl?.style) return tpl;
              const res = upgradeStyleObject(tpl.style, tpl.toolId || tpl.toolScope);
              if (!res.changed) return tpl;
              changed = true;
              return { ...tpl, style: res.obj };
            });
            if (changed) {
              localStorage.setItem('masterfx_drawing_templates_v1', JSON.stringify(nextTpls));
            }
          }
        }
        const fibRaw = localStorage.getItem('masterfx_pen_fib_config_v2');
        if (fibRaw) {
          const fibParsed = JSON.parse(fibRaw);
          const wrapped = upgradeStyleObject({ fibConfig: fibParsed }, 'fib_retracement');
          if (wrapped.changed) {
            localStorage.setItem('masterfx_pen_fib_config_v2', JSON.stringify(wrapped.obj.fibConfig));
          }
        }
        localStorage.setItem(MIGRATION_KEY, '1');
      } catch {}
    };
    const [penStrokes, setPenStrokes] = useState<PenStroke[]>(() => {
      ensurePenWidth1pxMigrated();
      ensureAiDrawingsProfessionalStyleMigrated();
      ensureAiDrawingsForwardBarsMigrated();
      ensureDrawingColorsThemeMigrated();
      try {
        const saved = localStorage.getItem(`masterfx_pen_doodles_${symbolInfo.id}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            return parsed.map((stroke: PenStroke) => ({
              ...stroke,
              points: (stroke.points || []).map((pt: PenPoint) => ({
                ...pt,
                logical: null, // Clear stale bar index so drawings are anchored by universal timestamp & price
              })),
            }));
          }
        }
        return [];
      } catch {
        return [];
      }
    });
    const penStrokesRef = useRef<PenStroke[]>(penStrokes);
    const aiDrawingAnimRef = useRef<AiDrawingAnimationState | null>(null);
    const aiCameraPlanRef = useRef<AiCameraPlan | null>(null);
    const aiCameraActionLabelRef = useRef<AiCameraActionLabel | null>(null);
    const aiSparkParticlesRef = useRef<AiSparkParticle[]>([]);
    const aiDrawingRafRef = useRef<number | null>(null);
    const aiAnimPausedRef = useRef<boolean>(false);
    const aiAnimPausedAtMsRef = useRef<number | null>(null);
    const aiAnimResumeTimerRef = useRef<number | null>(null);
    const aiWheelPauseTimerRef = useRef<number | null>(null);
    const aiActiveTouchCountRef = useRef<number>(0);
    const aiActivePointerIdsRef = useRef<Set<number>>(new Set());
    const aiCameraResumeBlendRef = useRef<{
      fromLogical: number;
      toLogical: number;
      minPrice: number | null;
      maxPrice: number | null;
      startedAtMs: number;
      durationMs: number;
    } | null>(null);
    const pauseAiAnimationRef = useRef<(() => void) | null>(null);
    const scheduleResumeAiAnimationRef = useRef<((delayMs?: number) => void) | null>(null);
    const isSameSymbolId = (a?: string | null, b?: string | null): boolean =>
      String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
    useEffect(() => {
      if (!isDraggingStrokeRef.current) {
        penStrokesRef.current = penStrokes;
      }
    }, [penStrokes]);
    useEffect(() => {
      return () => {
        if (aiDrawingRafRef.current !== null) {
          cancelAnimationFrame(aiDrawingRafRef.current);
          aiDrawingRafRef.current = null;
        }
        if (aiAnimResumeTimerRef.current !== null) {
          window.clearTimeout(aiAnimResumeTimerRef.current);
          aiAnimResumeTimerRef.current = null;
        }
        if (aiWheelPauseTimerRef.current !== null) {
          window.clearTimeout(aiWheelPauseTimerRef.current);
          aiWheelPauseTimerRef.current = null;
        }
      };
    }, []);
    const historyBySymbolRef = useRef<Map<string, ChartHistoryStack>>(new Map());
    const [historyVersion, setHistoryVersion] = useState<number>(0);
    const getActiveHistoryStack = useCallback((): ChartHistoryStack => {
      const key = symbolInfoRef.current.id;
      let stack = historyBySymbolRef.current.get(key);
      if (!stack) {
        stack = createEmptyHistoryStack();
        historyBySymbolRef.current.set(key, stack);
      }
      return stack;
    }, []);
    const setActiveHistoryStack = useCallback((nextStack: ChartHistoryStack) => {
      historyBySymbolRef.current.set(symbolInfoRef.current.id, nextStack);
      setHistoryVersion((v) => v + 1);
    }, []);
    const recordChartHistory = useCallback(
      (entry: Omit<ChartHistoryEntry, 'id' | 'timestamp'> & { timestamp?: number }) => {
        const current = getActiveHistoryStack();
        const next = pushChartHistoryEntry(current, entry);
        setActiveHistoryStack(next);
      },
      [getActiveHistoryStack, setActiveHistoryStack]
    );
    const currentPenStrokeRef = useRef<PenStroke | null>(null);
    const penPlacedPointsRef = useRef<PenPoint[]>([]);
    const lastPolyTapRef = useRef<{ x: number; y: number; time: number } | null>(null);
    const lastDrawingTapRef = useRef<{ strokeId: string; x: number; y: number; time: number } | null>(null);
    const [selectedStrokeId, setSelectedStrokeId] = useState<string | null>(null);
    const selectedStrokeIdRef = useRef<string | null>(null);
    selectedStrokeIdRef.current = selectedStrokeId;
    const [isDrawingToolbarVisible, setIsDrawingToolbarVisible] = useState<boolean>(true);
    const isDrawingToolbarVisibleRef = useRef<boolean>(true);
    const setDrawingToolbarVisible = useCallback((visible: boolean) => {
      isDrawingToolbarVisibleRef.current = visible;
      setIsDrawingToolbarVisible((prev) => (prev === visible ? prev : visible));
    }, []);
    const [editingStrokeId, setEditingStrokeId] = useState<string | null>(null);
    const editingStrokeIdRef = useRef<string | null>(null);
    editingStrokeIdRef.current = editingStrokeId;
    const editingStartStrokesRef = useRef<PenStroke[] | null>(null);
    const editingTargetLabelRef = useRef<string>('Gambar');
    const prevEditingStrokeIdRef = useRef<string | null>(null);
    useEffect(() => {
      const prevId = prevEditingStrokeIdRef.current;
      prevEditingStrokeIdRef.current = editingStrokeId;
      if (!prevId && editingStrokeId) {
        editingStartStrokesRef.current = cloneStrokes(penStrokesRef.current);
        const target = penStrokesRef.current.find((s) => s.id === editingStrokeId);
        editingTargetLabelRef.current = target
          ? getDrawingToolLabel(target.toolId, target.type)
          : 'Gambar';
      } else if (prevId && !editingStrokeId) {
        const before = editingStartStrokesRef.current;
        const label = editingTargetLabelRef.current || 'Gambar';
        editingStartStrokesRef.current = null;
        if (before && !areStrokesEqual(before, penStrokesRef.current)) {
          recordChartHistory({
            kind: 'strokes',
            label: `Ubah Properti ${label}`,
            originalLabel: `Edit ${label} Properties`,
            beforeStrokes: before,
            afterStrokes: cloneStrokes(penStrokesRef.current),
          });
        }
      }
    }, [editingStrokeId, recordChartHistory]);
    const [editingInitialTab, setEditingInitialTab] = useState<DrawingSettingsTab>('style');
    const activeLastToolStyleRef = useRef<DrawingTemplateStyle | null>(
      loadLastToolStyle(activeDrawingToolId, penDrawType)
    );
    useEffect(() => {
      activeLastToolStyleRef.current = loadLastToolStyle(activeDrawingToolId, penDrawType);
    }, [activeDrawingToolId, penDrawType, isPenMode, editingStrokeId]);
    const selectionOverlaySyncRef = useRef<(() => void) | null>(null);
    const handleRegisterSelectionOverlaySync = useCallback((fn: (() => void) | null) => {
      selectionOverlaySyncRef.current = fn;
    }, []);
    const getLiveStroke = useCallback(
      (id: string): PenStroke | null =>
        penStrokesRef.current.find((s) => s.id === id) || null,
      []
    );
    const handleTapSelectPenStrokeRef = useRef<((clientX: number, clientY: number) => boolean) | null>(null);
    const renderPenCanvasRef = useRef<(() => void) | null>(null);
    const penCanvasRafRef = useRef<number | null>(null);
    const containerSizeRef = useRef<{
      cssWidth: number;
      cssHeight: number;
      devicePixelBox: DevicePixelBoxSize | null;
    }>({
      cssWidth: 0,
      cssHeight: 0,
      devicePixelBox: null,
    });
    const penSurfaceMetricsRef = useRef<CanvasSurfaceMetrics | null>(null);
    const isPenCanvasCleanRef = useRef<boolean>(false);

    const schedulePenCanvasRender = useCallback(() => {
      if (penCanvasRafRef.current !== null) return;
      penCanvasRafRef.current = requestAnimationFrame(() => {
        penCanvasRafRef.current = null;
        try {
          renderPenCanvasRef.current?.();
        } catch (err) {
          console.error('[MasterFxChart] renderPenCanvas error:', err);
        }
      });
    }, []);

    // Guarantee pen canvas always repaints after any penStrokes update (including when market is TUTUP)
    useEffect(() => {
      schedulePenCanvasRender();
    }, [penStrokes, schedulePenCanvasRender]);

    useEffect(() => {
      return () => {
        if (penCanvasRafRef.current !== null) {
          cancelAnimationFrame(penCanvasRafRef.current);
          penCanvasRafRef.current = null;
        }
      };
    }, []);

    // Sync pen strokes when symbol changes - sanitize logical indices
    useEffect(() => {
      editingStartStrokesRef.current = null;
      prevEditingStrokeIdRef.current = null;
      setSelectedStrokeId(null);
      setEditingStrokeId(null);
      setHistoryVersion((v) => v + 1);
      try {
        const saved = localStorage.getItem(`masterfx_pen_doodles_${symbolInfo.id}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            const sanitized = parsed.map((stroke: PenStroke) => ({
              ...stroke,
              points: (stroke.points || []).map((pt: PenPoint) => ({
                ...pt,
                logical: null,
              })),
            }));
            setPenStrokes(sanitized);
            return;
          }
        }
        setPenStrokes([]);
      } catch {
        setPenStrokes([]);
      }
    }, [symbolInfo.id]);

    // Keep chart scroll & scale configured with explicit TradingView touch/pinch/inertia options

    // Continuous sub-pixel affine horizontal coordinate mapping for Lightweight Charts time scale.
    // Guaranteed to find valid screen bar spacing across any zoom level, dataset length, or timeframe.
    const getTimeScaleAffine = useCallback((timeScale: ITimeScaleApi<any> | null): { i0: number; x0: number; barSpacing: number } | null => {
      if (!timeScale) return null;
      try {
        const visibleRange = timeScale.getVisibleLogicalRange();
        if (visibleRange && typeof visibleRange.from === 'number' && typeof visibleRange.to === 'number') {
          const from = visibleRange.from;
          const to = visibleRange.to;
          const span = to - from;
          if (span >= 1) {
            // Pick two points reliably inside visible range where logicalToCoordinate is guaranteed non-null
            const i0 = Math.floor(from + span * 0.2);
            const i1 = Math.floor(from + span * 0.8);
            if (i1 > i0) {
              const x0 = timeScale.logicalToCoordinate(i0 as any);
              const x1 = timeScale.logicalToCoordinate(i1 as any);
              if (typeof x0 === 'number' && !isNaN(x0) && typeof x1 === 'number' && !isNaN(x1)) {
                const barSpacing = (x1 - x0) / (i1 - i0);
                if (Math.abs(barSpacing) > 0.0001) {
                  return { i0, x0, barSpacing };
                }
              }
            }
          }

          // Fallback inside visible range: from and from + 1
          const i0 = Math.floor(from);
          const i1 = i0 + 1;
          const x0 = timeScale.logicalToCoordinate(i0 as any);
          const x1 = timeScale.logicalToCoordinate(i1 as any);
          if (typeof x0 === 'number' && !isNaN(x0) && typeof x1 === 'number' && !isNaN(x1)) {
            const barSpacing = x1 - x0;
            if (Math.abs(barSpacing) > 0.0001) {
              return { i0, x0, barSpacing };
            }
          }
        }

        // Fallback 1: try index 0 and 1
        const fb0 = timeScale.logicalToCoordinate(0 as any);
        const fb1 = timeScale.logicalToCoordinate(1 as any);
        if (
          typeof fb0 === 'number' &&
          !isNaN(fb0) &&
          typeof fb1 === 'number' &&
          !isNaN(fb1)
        ) {
          const barSpacing = fb1 - fb0;
          if (Math.abs(barSpacing) > 0.0001) {
            return { i0: 0, x0: fb0, barSpacing };
          }
        }

        // Fallback 2: using active candles timeToCoordinate
        const activeCandles = sanitizedCandlesRef.current.length > 0 ? sanitizedCandlesRef.current : candlesRef.current;
        if (activeCandles && activeCandles.length >= 2) {
          const lastIdx = activeCandles.length - 1;
          const xt1 = timeScale.timeToCoordinate(activeCandles[lastIdx].time as UTCTimestamp);
          const xt0 = timeScale.timeToCoordinate(activeCandles[lastIdx - 1].time as UTCTimestamp);
          if (typeof xt1 === 'number' && !isNaN(xt1) && typeof xt0 === 'number' && !isNaN(xt0)) {
            const barSpacing = Math.abs(xt1 - xt0);
            if (barSpacing > 0.0001) {
              return { i0: lastIdx, x0: xt1, barSpacing };
            }
          }
        }

        // Fallback 3: single logical anchor + configured barSpacing
        const optBarSpacing = Number((timeScale.options() as any)?.barSpacing);
        if (Number.isFinite(optBarSpacing) && optBarSpacing > 0.0001) {
          const vr = timeScale.getVisibleLogicalRange();
          const anchorIdx = vr && Number.isFinite(vr.from) ? Math.floor(vr.from) : 0;
          const anchorX = timeScale.logicalToCoordinate(anchorIdx as any);
          if (typeof anchorX === 'number' && !isNaN(anchorX)) {
            return { i0: anchorIdx, x0: anchorX, barSpacing: optBarSpacing };
          }
          if (anchorIdx !== 0) {
            const xZero = timeScale.logicalToCoordinate(0 as any);
            if (typeof xZero === 'number' && !isNaN(xZero)) {
              return { i0: 0, x0: xZero, barSpacing: optBarSpacing };
            }
          }
        }

        return null;
      } catch {
        return null;
      }
    }, []);

    const continuousLogicalToCoordinate = useCallback(
      (
        logical: number,
        timeScale: ITimeScaleApi<any> | null,
        cachedAffine?: { i0: number; x0: number; barSpacing: number } | null
      ): number | null => {
        const aff = cachedAffine ?? getTimeScaleAffine(timeScale);
        if (!aff) return null;
        return aff.x0 + (logical - aff.i0) * aff.barSpacing;
      },
      [getTimeScaleAffine]
    );

    getTimeScaleAffineRef.current = getTimeScaleAffine;
    continuousLogicalToCoordinateRef.current = continuousLogicalToCoordinate;

    const continuousCoordinateToLogical = useCallback(
      (
        x: number,
        timeScale: ITimeScaleApi<any> | null,
        cachedAffine?: { i0: number; x0: number; barSpacing: number } | null
      ): number | null => {
        const aff = cachedAffine ?? getTimeScaleAffine(timeScale);
        if (!aff) return null;
        return aff.i0 + (x - aff.x0) / aff.barSpacing;
      },
      [getTimeScaleAffine]
    );

    const coordXToChartTime = useCallback(
      (x: number): number | null => {
        const chart = chartRef.current;
        const activeCandles =
          sanitizedCandlesRef.current.length > 0
            ? sanitizedCandlesRef.current
            : candlesRef.current;

        if (!chart || activeCandles.length === 0) return null;

        try {
          const timeScale = chart.timeScale();
          const gran = granularityRef.current > 0 ? granularityRef.current : 60;
          const logical = continuousCoordinateToLogical(x, timeScale);

          if (logical !== null && typeof logical === 'number' && !isNaN(logical)) {
            const idx = Math.floor(logical);
            const frac = logical - idx;

            if (idx < 0) {
              return activeCandles[0].time + logical * gran;
            } else if (idx >= activeCandles.length - 1) {
              const lastCandle = activeCandles[activeCandles.length - 1];
              const barsAfter = logical - (activeCandles.length - 1);
              return lastCandle.time + barsAfter * gran;
            } else {
              const t1 = activeCandles[idx].time;
              const t2 = activeCandles[idx + 1].time;
              return t1 + frac * (t2 - t1);
            }
          }

          const directTime = timeScale.coordinateToTime(x as any);
          if (typeof directTime === 'number' && !isNaN(directTime)) {
            return directTime;
          }
          return null;
        } catch {
          return null;
        }
      },
      [continuousCoordinateToLogical]
    );

    const chartTimeToCoordX = useCallback(
      (time: number): number | null => {
        const chart = chartRef.current;
        const activeCandles =
          sanitizedCandlesRef.current.length > 0
            ? sanitizedCandlesRef.current
            : candlesRef.current;

        if (!chart || activeCandles.length === 0) return null;

        try {
          const timeScale = chart.timeScale();
          const gran = granularityRef.current > 0 ? granularityRef.current : 60;

          // 1. Direct TimeScale lookup from Lightweight Charts engine
          const directX = timeScale.timeToCoordinate(time as UTCTimestamp);
          if (directX !== null && typeof directX === 'number' && !isNaN(directX)) {
            return directX;
          }

          const firstCandle = activeCandles[0];
          const lastCandle = activeCandles[activeCandles.length - 1];

          // 2. Beyond last candle (future bars projection)
          if (time > lastCandle.time) {
            const lastCoord =
              timeScale.timeToCoordinate(lastCandle.time as UTCTimestamp) ??
              continuousLogicalToCoordinate(activeCandles.length - 1, timeScale);
            if (lastCoord !== null && typeof lastCoord === 'number' && !isNaN(lastCoord)) {
              const barsAfter = (time - lastCandle.time) / gran;
              const aff = getTimeScaleAffine(timeScale);
              const barSpacing = aff?.barSpacing || Number((timeScale.options() as any)?.barSpacing) || 8;
              return lastCoord + barsAfter * barSpacing;
            }
          }

          // 3. Before first candle (past bars projection)
          if (time < firstCandle.time) {
            const firstCoord =
              timeScale.timeToCoordinate(firstCandle.time as UTCTimestamp) ??
              continuousLogicalToCoordinate(0, timeScale);
            if (firstCoord !== null && typeof firstCoord === 'number' && !isNaN(firstCoord)) {
              const barsBefore = (firstCandle.time - time) / gran;
              const aff = getTimeScaleAffine(timeScale);
              const barSpacing = aff?.barSpacing || Number((timeScale.options() as any)?.barSpacing) || 8;
              return firstCoord - barsBefore * barSpacing;
            }
          }

          // 4. Continuous sub-pixel linear interpolation between neighboring candles
          let low = 0;
          let high = activeCandles.length - 1;
          let bestIdx = 0;

          while (low <= high) {
            const mid = (low + high) >> 1;
            if (activeCandles[mid].time <= time) {
              bestIdx = mid;
              low = mid + 1;
            } else {
              high = mid - 1;
            }
          }

          const c1 = activeCandles[bestIdx];
          const c2 = bestIdx < activeCandles.length - 1 ? activeCandles[bestIdx + 1] : null;

          if (c1 && c2 && c2.time > c1.time) {
            const x1 =
              timeScale.timeToCoordinate(c1.time as UTCTimestamp) ??
              continuousLogicalToCoordinate(bestIdx, timeScale);
            const x2 =
              timeScale.timeToCoordinate(c2.time as UTCTimestamp) ??
              continuousLogicalToCoordinate(bestIdx + 1, timeScale);
            if (x1 !== null && x2 !== null && typeof x1 === 'number' && typeof x2 === 'number') {
              const frac = Math.max(0, Math.min(1, (time - c1.time) / (c2.time - c1.time)));
              return x1 + frac * (x2 - x1);
            }
          }

          // 5. Continuous logical fallback
          let logical = bestIdx;
          if (c2 && c2.time > c1.time) {
            const frac = Math.max(0, Math.min(1, (time - c1.time) / (c2.time - c1.time)));
            logical = bestIdx + frac;
          } else if (gran > 0) {
            logical = bestIdx + (time - c1.time) / gran;
          }

          const coord = continuousLogicalToCoordinate(logical, timeScale);
          if (coord !== null && typeof coord === 'number' && !isNaN(coord)) {
            return coord;
          }

          return null;
        } catch {
          return null;
        }
      },
      [continuousLogicalToCoordinate, getTimeScaleAffine]
    );

    // Helper to convert screen coordinates (X, Y) to chart domain (Time & Price) with continuous float precision
    const coordToChartPoint = useCallback(
      (x: number, y: number): { time: number; price: number } | null => {
        const series = mainSeriesRef.current;
        if (!series) return null;

        try {
          const price = series.coordinateToPrice(y);
          if (price === null || typeof price !== 'number' || isNaN(price)) return null;
          const time = coordXToChartTime(x);
          if (time === null || typeof time !== 'number' || isNaN(time)) return null;
          return { time, price };
        } catch {
          return null;
        }
      },
      [coordXToChartTime]
    );

    // Helper to convert chart domain (Time & Price) back to screen coordinates (X, Y) with zero stair-stepping
    const chartPointToCoord = useCallback(
      (time: number, price: number): { x: number; y: number } | null => {
        const series = mainSeriesRef.current;
        if (!series) return null;

        try {
          const cy = series.priceToCoordinate(price);
          if (cy === null || typeof cy !== 'number' || isNaN(cy)) return null;
          const cx = chartTimeToCoordX(time);
          if (cx === null || typeof cx !== 'number' || isNaN(cx)) return null;
          return { x: cx, y: cy };
        } catch {
          return null;
        }
      },
      [chartTimeToCoordX]
    );

    const persistPenStrokes = useCallback(
      (next: PenStroke[]) => {
        try {
          if (next.length === 0) {
            localStorage.removeItem(`masterfx_pen_doodles_${symbolInfo.id}`);
          } else {
            localStorage.setItem(`masterfx_pen_doodles_${symbolInfo.id}`, JSON.stringify(next));
          }
        } catch {}
      },
      [symbolInfo.id]
    );

    const resolveStrokePointScreen = useCallback(
      (
        pt: PenPoint,
        series: ISeriesApi<any> | null,
        overridePointToCoord?: (time: number, price: number) => { x: number; y: number } | null
      ): { x: number; y: number } => {
        if (overridePointToCoord && typeof pt.time === 'number' && typeof pt.price === 'number') {
          const coord = overridePointToCoord(pt.time, pt.price);
          if (coord) {
            return { x: coord.x, y: coord.y };
          }
        }
        let px = Number.isFinite(pt.x) ? pt.x : 0;
        let py = Number.isFinite(pt.y) ? pt.y : 0;
        if (typeof pt.time === 'number' && Number.isFinite(pt.time)) {
          const cx = chartTimeToCoordX(pt.time);
          if (cx !== null && typeof cx === 'number' && Number.isFinite(cx)) {
            px = cx;
          } else if (overridePointToCoord && typeof pt.price === 'number' && Number.isFinite(pt.price)) {
            const coord = overridePointToCoord(pt.time, pt.price);
            if (coord && Number.isFinite(coord.x)) px = coord.x;
          }
        }
        if (series && typeof pt.price === 'number' && Number.isFinite(pt.price)) {
          try {
            const cy = series.priceToCoordinate(pt.price);
            if (typeof cy === 'number' && Number.isFinite(cy)) py = cy;
          } catch {}
        }
        return { x: px, y: py };
      },
      [chartTimeToCoordX]
    );

    const isAiForwardProjectedBox = useCallback((stroke: PenStroke): boolean => {
      if (!stroke || typeof stroke.id !== 'string' || !stroke.id.startsWith('ai_plan_')) return false;
      if (stroke.aiManuallyBounded || stroke.extendBarsForward === 0) return false;
      const toolId = stroke.toolId || '';
      if (
        toolId === 'rectangle' ||
        toolId === 'rotated_rectangle' ||
        toolId === 'long_position' ||
        toolId === 'short_position'
      ) {
        return true;
      }
      if (stroke.type === 'box' && !toolId) return true;
      if (
        toolId === 'trendline' &&
        typeof stroke.extendBarsForward === 'number' &&
        stroke.extendBarsForward > 0 &&
        Array.isArray(stroke.points) &&
        stroke.points.length >= 2 &&
        typeof stroke.points[0].price === 'number' &&
        typeof stroke.points[1].price === 'number' &&
        Math.abs(stroke.points[0].price - stroke.points[1].price) <=
          Math.max(Math.abs(stroke.points[0].price) * 1e-6, 1e-8)
      ) {
        return true;
      }
      return false;
    }, []);

    const getAiForwardBarX = useCallback(
      (stroke: PenStroke, chart: IChartApi | null): number | null => {
        if (!stroke || typeof stroke.id !== 'string' || !stroke.id.startsWith('ai_plan_')) return null;
        if (stroke.aiManuallyBounded || stroke.extendBarsForward === 0) return null;
        const activeCandles =
          sanitizedCandlesRef.current.length > 0
            ? sanitizedCandlesRef.current
            : candlesRef.current;
        if (!chart || activeCandles.length === 0) return null;
        const barsForward =
          typeof stroke.extendBarsForward === 'number' && stroke.extendBarsForward > 0
            ? stroke.extendBarsForward
            : 10;
        const lastIdx = activeCandles.length - 1;
        const lastCandle = activeCandles[lastIdx];
        const gran = granularityRef.current > 0 ? granularityRef.current : 60;
        try {
          const ts = chart.timeScale();
          const xLogical = continuousLogicalToCoordinate(lastIdx + barsForward, ts);
          if (xLogical !== null && typeof xLogical === 'number' && Number.isFinite(xLogical)) {
            return xLogical;
          }
        } catch {
          // fallback to time extrapolation
        }
        return chartTimeToCoordX(lastCandle.time + barsForward * gran);
      },
      [continuousLogicalToCoordinate, chartTimeToCoordX]
    );

    const applyAiForwardProjectionToPoints = useCallback(
      (
        stroke: PenStroke,
        pts: Array<{ x: number; y: number }>,
        chart: IChartApi | null
      ): Array<{ x: number; y: number }> => {
        if (pts.length < 2 || !isAiForwardProjectedBox(stroke)) return pts;
        const forwardX = getAiForwardBarX(stroke, chart);
        if (forwardX === null || !Number.isFinite(forwardX)) return pts;
        const rightIdx = pts[1].x >= pts[0].x ? 1 : 0;
        if (pts[rightIdx].x >= forwardX) return pts;
        const next = pts.map((p) => ({ ...p }));
        next[rightIdx].x = forwardX;
        return next;
      },
      [isAiForwardProjectedBox, getAiForwardBarX]
    );

    const buildImageBoxPoints = useCallback(
      (
        cx: number,
        cy: number,
        widthPx: number,
        heightPx: number,
        fallbackTime?: number | null,
        fallbackPrice?: number | null
      ): PenPoint[] => {
        const halfW = Math.max(12, widthPx / 2);
        const halfH = Math.max(12, heightPx / 2);
        const x0 = cx - halfW;
        const y0 = cy - halfH;
        const x1 = cx + halfW;
        const y1 = cy + halfH;
        const m0 = coordToChartPoint(x0, y0);
        const m1 = coordToChartPoint(x1, y1);
        const gran = granularityRef.current > 0 ? granularityRef.current : 60;
        const baseTime = fallbackTime ?? m0?.time ?? m1?.time ?? Math.floor(Date.now() / 1000);
        const basePrice = fallbackPrice ?? m0?.price ?? m1?.price ?? 100;
        return [
          {
            x: x0,
            y: y0,
            time: m0?.time ?? baseTime - gran * 6,
            price: m0?.price ?? basePrice * 1.002,
            logical: null,
          },
          {
            x: x1,
            y: y1,
            time: m1?.time ?? baseTime + gran * 6,
            price: m1?.price ?? basePrice * 0.998,
            logical: null,
          },
        ];
      },
      [coordToChartPoint]
    );

    const drawPenStroke = (
      ctx: CanvasRenderingContext2D,
      stroke: PenStroke,
      chart: IChartApi | null,
      series: ISeriesApi<any> | null,
      _cachedAffine?: { i0: number; x0: number; barSpacing: number } | null,
      dpr: number = 1,
      overrideChartDrawWidth?: number,
      overridePointToCoord?: (time: number, price: number) => { x: number; y: number } | null,
      getSandboxShapeProgress?: (shapeIndex: number) => number
    ) => {
      if (!stroke.points || stroke.points.length === 0 || stroke.hidden) return;
      if (!isStrokeVisibleForGranularity(stroke, granularityRef.current)) return;

      const activeDpr = dpr > 0 ? dpr : 1;
      const canvas = penCanvasRef.current;
      const container = containerRef.current;
      const cssContainerW = containerSizeRef.current.cssWidth || container?.clientWidth || canvas?.clientWidth || 2000;
      const chartDrawHeight = containerSizeRef.current.cssHeight || container?.clientHeight || canvas?.clientHeight || 2000;
      const chartDrawWidth =
        typeof overrideChartDrawWidth === 'number'
          ? overrideChartDrawWidth
          : Math.max(0, cssContainerW - (priceScaleWidthRef.current || 74));
      const resolvePointToCoord = overridePointToCoord || chartPointToCoord;
      const toolId = stroke.toolId || '';
      const spec = getToolPointSpec(toolId, stroke.type);
      const strokeDash = lineStyleToDash(stroke.lineStyle, stroke.width);
      const activeFillColor = stroke.fillColor || stroke.color;
      const activeFillEnabled = stroke.fillEnabled !== false;
      const activeFillAlpha = !activeFillEnabled
        ? 0
        : typeof stroke.fillOpacity === 'number'
          ? Math.max(0, Math.min(1, stroke.fillOpacity))
          : 0.2;
      const activeLineAlpha =
        typeof stroke.lineOpacity === 'number'
          ? Math.max(0, Math.min(1, stroke.lineOpacity))
          : 1;
      const showStats = stroke.showLabel !== false;
      const dec = chartSettingsRef.current.precision >= 0 ? chartSettingsRef.current.precision : symbolInfoRef.current.decimals;
      const isDarkChart =
        chartSettingsRef.current.theme === 'dark' || chartSettingsRef.current.theme === 'black';
      const resolveInk = (col?: string): string => {
        const raw = col || DEFAULT_DRAWING_ACCENT_COLOR;
        const c = raw.toLowerCase();
        if (isDarkChart && (c === '#131722' || c === '#131722')) return '#d4d4d4';
        if (!isDarkChart && isColorLight(c)) return '#131722';
        return raw;
      };
      type TextCutoutRect = { x: number; y: number; w: number; h: number };
      const textFontSize = stroke.fontSize || 9.5;
      const textFontPrefix = `${stroke.textItalic ? 'italic ' : ''}${stroke.textBold !== false ? 'bold ' : ''}`;
      const activeTextColor = resolveInk(stroke.textColor || stroke.color);
      const isAiDrawing = typeof stroke.id === 'string' && stroke.id.startsWith('ai_plan_');

      const measureLabelCutout = (
        text: string,
        fontStr: string,
        anchorX: number,
        anchorY: number,
        textAlign: CanvasTextAlign,
        textBaseline: CanvasTextBaseline,
        fontPx: number = textFontSize,
        padX: number = 6,
        padY: number = 3
      ): TextCutoutRect | null => {
        const trimmed = text.trim();
        if (!trimmed) return null;
        ctx.save();
        ctx.font = fontStr;
        const tw = ctx.measureText(trimmed).width;
        ctx.restore();
        if (tw <= 0) return null;
        const th = fontPx + padY * 2;
        const left =
          textAlign === 'center'
            ? anchorX - tw / 2
            : textAlign === 'right' || textAlign === 'end'
              ? anchorX - tw
              : anchorX;
        const top =
          textBaseline === 'middle'
            ? anchorY - th / 2
            : textBaseline === 'bottom' || textBaseline === 'alphabetic'
              ? anchorY - fontPx - padY
              : anchorY - padY;
        return {
          x: left - padX,
          y: top,
          w: tw + padX * 2,
          h: th,
        };
      };

      const applyTextCutoutClip = (rects: Array<TextCutoutRect | null | undefined>) => {
        const valid = rects.filter((r): r is TextCutoutRect => Boolean(r && r.w > 0 && r.h > 0));
        if (valid.length === 0) return;
        ctx.beginPath();
        ctx.rect(-4096, -4096, chartDrawWidth + 8192, chartDrawHeight + 8192);
        for (const r of valid) {
          ctx.rect(r.x, r.y, r.w, r.h);
        }
        ctx.clip('evenodd');
      };

      const drawMidlineSegment = (
        mx1: number,
        my1: number,
        mx2: number,
        my2: number,
        cutouts?: Array<TextCutoutRect | null | undefined>
      ) => {
        const mStyle = stroke.midlineStyle ?? 'DASHED';
        const mWidth = typeof stroke.midlineWidth === 'number' ? stroke.midlineWidth : 1;
        const mAlpha =
          typeof stroke.midlineOpacity === 'number'
            ? Math.max(0, Math.min(1, stroke.midlineOpacity))
            : 1;
        if (mAlpha <= 0) return;
        const mLw =
          mWidth < 1 ? snapHairlineWidth(mWidth, activeDpr) : snapLineWidth(mWidth, activeDpr);
        const isHorzMid = Math.abs(my2 - my1) < 0.05;
        const isVertMid = Math.abs(mx2 - mx1) < 0.05;
        const rx1 = isVertMid ? snapStrokeCoord(mx1, activeDpr, mLw.physicalPx) : mx1;
        const rx2 = isVertMid ? rx1 : mx2;
        const ry1 = isHorzMid ? snapStrokeCoord(my1, activeDpr, mLw.physicalPx) : my1;
        const ry2 = isHorzMid ? ry1 : my2;
        ctx.save();
        if (cutouts && cutouts.length > 0) {
          applyTextCutoutClip(cutouts);
        }
        ctx.strokeStyle = resolveInk(stroke.midlineColor || stroke.color);
        ctx.lineWidth = mLw.width;
        ctx.globalAlpha = mAlpha;
        ctx.lineCap = 'butt';
        ctx.setLineDash(lineStyleToDash(mStyle, mWidth));
        ctx.beginPath();
        ctx.moveTo(rx1, ry1);
        ctx.lineTo(rx2, ry2);
        ctx.stroke();
        ctx.restore();
      };

      const resolvePointScreen = (pt: PenPoint): { x: number; y: number } =>
        resolveStrokePointScreen(pt, series, overridePointToCoord);

      const priceToY = (px: number): number | null => {
        if (!series) return null;
        try {
          const y = series.priceToCoordinate(px);
          return typeof y === 'number' && !isNaN(y) ? y : null;
        } catch {
          return null;
        }
      };

      const drawArrowHead = (x0: number, y0: number, x1: number, y1: number) => {
        const dist = Math.hypot(x1 - x0, y1 - y0);
        if (dist <= 6) return;
        const angle = Math.atan2(y1 - y0, x1 - x0);
        const headLen = Math.max(9, stroke.width * 3.5);
        ctx.save();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - headLen * Math.cos(angle - Math.PI / 6), y1 - headLen * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(x1, y1);
        ctx.lineTo(x1 - headLen * Math.cos(angle + Math.PI / 6), y1 - headLen * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
        ctx.restore();
      };

      // 0a. Procedural 8-layer CGI Scene (100% code-generated, zoom/pan/selectable/draggable)
      if (
        toolId === PROCEDURAL_SCENE_TOOL_ID &&
        stroke.proceduralScene &&
        stroke.points.length >= 2
      ) {
        const sp0 = resolvePointScreen(stroke.points[0]);
        const sp1 = resolvePointScreen(stroke.points[1]);
        const bx = Math.min(sp0.x, sp1.x);
        const by = Math.min(sp0.y, sp1.y);
        const bw = Math.max(40, Math.abs(sp1.x - sp0.x));
        const bh = Math.max(40, Math.abs(sp1.y - sp0.y));
        const sceneProgress =
          typeof stroke.proceduralProgress === 'number'
            ? Math.max(0.02, Math.min(1, stroke.proceduralProgress))
            : 1;
        ctx.save();
        ctx.globalAlpha = activeLineAlpha;
        renderProceduralSceneToCanvas(
          ctx,
          stroke.proceduralScene,
          bx,
          by,
          bw,
          bh,
          sceneProgress,
          activeDpr
        );
        if (stroke.id === selectedStrokeIdRef.current) {
          ctx.strokeStyle = '#ff6d00';
          ctx.lineWidth = Math.max(1.5, snapLineWidth(1.5, activeDpr).width);
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(bx, by, bw, bh, 12);
          } else {
            ctx.rect(bx, by, bw, bh);
          }
          ctx.stroke();
        }
        ctx.restore();
        return;
      }

      // 0. Declarative AI Sandbox custom shapes (100% AI-composed, zoom/pan/4K-aware)
      if (toolId === 'ai_sandbox' && Array.isArray(stroke.sandboxShapes) && stroke.sandboxShapes.length > 0) {
        const resolveAnchor = (a: { time?: number | null; price: number }) =>
          resolvePointScreen({ x: 0, y: 0, time: a.time ?? null, price: a.price, logical: null });
        const drawMiniArrowHead = (x0: number, y0: number, x1: number, y1: number, col: string, lw: number) => {
          const dist = Math.hypot(x1 - x0, y1 - y0);
          if (dist < 4) return;
          const angle = Math.atan2(y1 - y0, x1 - x0);
          const headLen = Math.max(8, lw * 3.8);
          ctx.save();
          ctx.setLineDash([]);
          ctx.strokeStyle = col;
          ctx.lineWidth = lw;
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x1 - headLen * Math.cos(angle - Math.PI / 6), y1 - headLen * Math.sin(angle - Math.PI / 6));
          ctx.moveTo(x1, y1);
          ctx.lineTo(x1 - headLen * Math.cos(angle + Math.PI / 6), y1 - headLen * Math.sin(angle + Math.PI / 6));
          ctx.stroke();
          ctx.restore();
        };
        const drawRoundedRect = (x: number, y: number, w: number, h: number, r: number) => {
          const rr = Math.max(0, Math.min(r, Math.min(Math.abs(w), Math.abs(h)) / 2));
          ctx.beginPath();
          if (rr > 0 && typeof ctx.roundRect === 'function') {
            ctx.roundRect(x, y, w, h, rr);
          } else {
            ctx.rect(x, y, w, h);
          }
        };

        const globalAlpha = typeof stroke.lineOpacity === 'number' ? Math.max(0.05, Math.min(1, stroke.lineOpacity)) : 1;
        ctx.save();
        ctx.globalAlpha = globalAlpha;

        for (let shIdx = 0; shIdx < stroke.sandboxShapes.length; shIdx++) {
          const sh = stroke.sandboxShapes[shIdx];
          if (!sh || !Array.isArray(sh.points) || sh.points.length === 0) continue;
          const shapeP = getSandboxShapeProgress ? getSandboxShapeProgress(shIdx) : 1;
          if (shapeP <= 0.002) continue;
          const labelAlpha = shapeP >= 1 ? 1 : Math.max(0, Math.min(1, (shapeP - 0.6) / 0.4));

          const shColor = resolveInk(sh.color || stroke.color);
          const shFill = sh.fillColor || sh.color || stroke.fillColor || stroke.color;
          const shFillAlpha = typeof sh.fillOpacity === 'number' ? Math.max(0, Math.min(0.85, sh.fillOpacity)) : 0;
          const shWidth = typeof sh.width === 'number' ? Math.max(0.75, Math.min(6, sh.width)) : 1;
          const shLw = shWidth < 1 ? snapHairlineWidth(shWidth, activeDpr) : snapLineWidth(shWidth, activeDpr);
          const shDash = lineStyleToDash(sh.style || 'SOLID', shWidth);
          const shFontPx = typeof sh.fontSize === 'number' ? Math.max(8, Math.min(18, sh.fontSize)) : 9.5;
          const shFont = `${sh.bold !== false ? 'bold ' : ''}${shFontPx}px "Plus Jakarta Sans", "JetBrains Mono", sans-serif`;
          const shTextCol = sh.textColor ? resolveInk(sh.textColor) : shColor;
          const pts = sh.points.map(resolveAnchor);

          if (sh.kind === 'level') {
            const a0 = sh.points[0];
            const p0 = pts[0];
            const hasSecondAnchor = pts.length >= 2;
            const p1 = hasSecondAnchor ? pts[1] : null;
            const crispY = snapStrokeCoord(p0.y, activeDpr, shLw.physicalPx);
            const hasStartTime = typeof a0.time === 'number' && a0.time > 0;
            const rawX0 = hasSecondAnchor && p1 ? Math.min(p0.x, p1.x) : p0.x;
            const rawX1 = hasSecondAnchor && p1 ? Math.max(p0.x, p1.x) : p0.x + 120;
            const xStart =
              sh.extendLeft || !hasStartTime
                ? 0
                : Math.max(0, Math.min(chartDrawWidth, rawX0));
            const xEnd =
              sh.extendRight === false
                ? Math.max(xStart + 8, Math.min(chartDrawWidth, rawX1))
                : chartDrawWidth;
            const curXEnd = xStart + (xEnd - xStart) * shapeP;

            ctx.save();
            const hasMiddleLabel =
              Boolean(sh.label) && labelAlpha > 0.01 && sh.labelVAlign === 'middle';
            if (hasMiddleLabel && sh.label) {
              ctx.save();
              ctx.font = shFont;
              const align = sh.labelAlign || 'center';
              const lx =
                align === 'right'
                  ? xEnd - 6
                  : align === 'center'
                    ? (xStart + xEnd) / 2
                    : xStart + 6;
              const cutout = measureLabelCutout(
                sh.label,
                shFont,
                lx,
                crispY,
                align,
                'middle',
                shFontPx,
                6,
                3
              );
              applyTextCutoutClip([cutout]);
              ctx.strokeStyle = shColor;
              ctx.lineWidth = shLw.width;
              ctx.setLineDash(shDash);
              ctx.beginPath();
              ctx.moveTo(xStart, crispY);
              ctx.lineTo(curXEnd, crispY);
              ctx.stroke();
              ctx.restore();
            } else {
              ctx.strokeStyle = shColor;
              ctx.lineWidth = shLw.width;
              ctx.setLineDash(shDash);
              ctx.beginPath();
              ctx.moveTo(xStart, crispY);
              ctx.lineTo(curXEnd, crispY);
              ctx.stroke();
            }

            if (sh.label && labelAlpha > 0.01) {
              ctx.globalAlpha = globalAlpha * labelAlpha;
              ctx.setLineDash([]);
              ctx.font = shFont;
              ctx.fillStyle = shTextCol;
              ctx.textAlign = sh.labelAlign || 'left';
              ctx.textBaseline =
                sh.labelVAlign === 'bottom'
                  ? 'top'
                  : sh.labelVAlign === 'middle'
                    ? 'middle'
                    : 'bottom';
              const lx =
                sh.labelAlign === 'right'
                  ? xEnd - 4
                  : sh.labelAlign === 'center'
                    ? (xStart + xEnd) / 2
                    : xStart + 4;
              const ly =
                sh.labelVAlign === 'bottom'
                  ? crispY + 3
                  : sh.labelVAlign === 'middle'
                    ? crispY
                    : crispY - 3;
              ctx.fillText(sh.label, lx, ly);
            }

            if (sh.showPrice && typeof a0.price === 'number' && labelAlpha > 0.01) {
              ctx.globalAlpha = globalAlpha * labelAlpha;
              const pStr = a0.price.toFixed(dec);
              ctx.font = 'bold 9px "JetBrains Mono", monospace';
              const tw = ctx.measureText(pStr).width + 10;
              const px = Math.max(4, chartDrawWidth - tw - 4);
              ctx.fillStyle = shColor;
              drawRoundedRect(px, crispY - 8, tw, 16, 3);
              ctx.fill();
              ctx.fillStyle = isColorLight(shColor) ? '#131722' : '#ffffff';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(pStr, px + tw / 2, crispY + 0.5);
            }
            ctx.restore();
            continue;
          }

          if ((sh.kind === 'zone' || sh.kind === 'rect') && pts.length >= 2) {
            const xMin = Math.min(pts[0].x, pts[1].x);
            let xMax = Math.max(pts[0].x, pts[1].x);
            if (sh.extendRight !== false && !stroke.aiManuallyBounded && stroke.extendBarsForward !== 0) {
              const forwardX = getAiForwardBarX(stroke, chart);
              if (forwardX !== null && Number.isFinite(forwardX) && forwardX > xMax) {
                xMax = forwardX;
              }
            }
            const yMin = Math.min(pts[0].y, pts[1].y);
            const yMax = Math.max(pts[0].y, pts[1].y);
            const w = Math.max(4, xMax - xMin);
            const h = Math.max(4, yMax - yMin);
            const curW = Math.max(2, w * shapeP);
            const rx = sh.radius ?? (sh.kind === 'zone' ? 2 : 0);

            ctx.save();
            if (shapeP < 0.998) {
              ctx.beginPath();
              ctx.rect(xMin - 2, yMin - 2, curW + 4, h + 4);
              ctx.clip();
            }
            const effectiveFillAlpha = shFillAlpha > 0 ? shFillAlpha : sh.showBorder !== true ? 0.16 : 0;
            if (effectiveFillAlpha > 0) {
              ctx.globalAlpha = globalAlpha * effectiveFillAlpha;
              ctx.fillStyle = shFill;
              drawRoundedRect(xMin, yMin, w, h, rx);
              ctx.fill();
            }
            if (sh.showBorder === true) {
              ctx.globalAlpha = globalAlpha * 0.92;
              ctx.strokeStyle = shColor;
              ctx.lineWidth = shLw.width;
              ctx.setLineDash(shDash);
              drawRoundedRect(xMin, yMin, w, h, rx);
              ctx.stroke();
            }

            if (sh.midline) {
              const midLw = snapLineWidth(1, activeDpr);
              const midY = snapStrokeCoord((yMin + yMax) / 2, activeDpr, midLw.physicalPx);
              ctx.strokeStyle = shColor;
              ctx.lineWidth = midLw.width;
              ctx.setLineDash([4, 3]);
              ctx.globalAlpha = globalAlpha * 0.65;
              ctx.beginPath();
              ctx.moveTo(xMin, midY);
              ctx.lineTo(xMax, midY);
              ctx.stroke();
            }
            ctx.restore();

            if (sh.label && labelAlpha > 0.01) {
              ctx.save();
              ctx.globalAlpha = globalAlpha * labelAlpha;
              ctx.setLineDash([]);
              ctx.font = shFont;
              ctx.fillStyle = shTextCol;
              const align = sh.labelAlign || 'left';
              ctx.textAlign = align;
              ctx.textBaseline = sh.labelVAlign || 'top';
              const lx =
                align === 'right'
                  ? xMax - 6
                  : align === 'center'
                    ? (Math.max(0, xMin) + Math.min(chartDrawWidth, xMax)) / 2
                    : Math.min(xMax - 6, Math.max(xMin + 6, 8));
              const ly = sh.labelVAlign === 'bottom' ? yMax - 4 : sh.labelVAlign === 'middle' ? (yMin + yMax) / 2 : yMin + 4;
              ctx.fillText(sh.label, lx, ly);
              if (sh.sublabel) {
                ctx.font = `500 ${Math.max(8, shFontPx - 1)}px "Plus Jakarta Sans", sans-serif`;
                ctx.globalAlpha = globalAlpha * labelAlpha * 0.82;
                ctx.fillText(sh.sublabel, lx, ly + shFontPx + 3);
              }
              ctx.restore();
            }
            continue;
          }

          if ((sh.kind === 'line' || sh.kind === 'ray' || sh.kind === 'arrow') && pts.length >= 2) {
            let x0 = pts[0].x;
            let y0 = pts[0].y;
            let x1 = pts[1].x;
            let y1 = pts[1].y;
            const dx = x1 - x0;
            const dy = y1 - y0;
            if ((sh.kind === 'ray' || sh.extendRight) && Math.abs(dx) > 0.5) {
              const t = dx > 0 ? (chartDrawWidth - x0) / dx : (0 - x0) / dx;
              if (t > 1) {
                x1 = x0 + dx * t;
                y1 = y0 + dy * t;
              }
            }
            if (sh.extendLeft && Math.abs(dx) > 0.5) {
              const t = dx > 0 ? (0 - x1) / -dx : (chartDrawWidth - x1) / -dx;
              if (t > 1) {
                x0 = x1 - dx * t;
                y0 = y1 - dy * t;
              }
            }

            const curX1 = x0 + (x1 - x0) * shapeP;
            const curY1 = y0 + (y1 - y0) * shapeP;

            ctx.save();
            ctx.strokeStyle = shColor;
            ctx.lineWidth = shLw.width;
            ctx.setLineDash(shDash);
            ctx.beginPath();
            ctx.moveTo(x0, y0);
            ctx.lineTo(curX1, curY1);
            ctx.stroke();

            if ((sh.arrowEnd || sh.kind === 'arrow') && shapeP >= 0.82) {
              ctx.globalAlpha = globalAlpha * Math.min(1, (shapeP - 0.82) / 0.18);
              drawMiniArrowHead(x0, y0, curX1, curY1, shColor, shLw.width);
            }
            if (sh.arrowStart && shapeP >= 0.15) {
              drawMiniArrowHead(curX1, curY1, x0, y0, shColor, shLw.width);
            }
            if (sh.label && labelAlpha > 0.01) {
              ctx.globalAlpha = globalAlpha * labelAlpha;
              ctx.setLineDash([]);
              ctx.font = shFont;
              ctx.fillStyle = shTextCol;
              ctx.textAlign = sh.labelAlign || 'center';
              const vAlign = sh.labelVAlign || 'top';
              ctx.textBaseline = vAlign === 'bottom' ? 'top' : vAlign === 'middle' ? 'middle' : 'bottom';
              const mx = (pts[0].x + pts[1].x) / 2;
              const my =
                vAlign === 'bottom'
                  ? (pts[0].y + pts[1].y) / 2 + 5
                  : vAlign === 'middle'
                    ? (pts[0].y + pts[1].y) / 2
                    : (pts[0].y + pts[1].y) / 2 - 5;
              ctx.fillText(sh.label, mx, my);
            }
            ctx.restore();
            continue;
          }

          if ((sh.kind === 'polyline' || sh.kind === 'polygon') && pts.length >= 2) {
            const segCount = pts.length - 1;
            const scaled = shapeP * segCount;
            const fullSegs = Math.floor(scaled);
            const frac = scaled - fullSegs;

            ctx.save();
            ctx.beginPath();
            ctx.moveTo(pts[0].x, pts[0].y);
            let tipX = pts[0].x;
            let tipY = pts[0].y;
            let prevTipX = pts[0].x;
            let prevTipY = pts[0].y;

            if (shapeP >= 0.998 && sh.smooth && pts.length >= 3) {
              for (let i = 1; i < pts.length - 1; i++) {
                const xc = (pts[i].x + pts[i + 1].x) / 2;
                const yc = (pts[i].y + pts[i + 1].y) / 2;
                ctx.quadraticCurveTo(pts[i].x, pts[i].y, xc, yc);
              }
              ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
              prevTipX = pts[pts.length - 2].x;
              prevTipY = pts[pts.length - 2].y;
              tipX = pts[pts.length - 1].x;
              tipY = pts[pts.length - 1].y;
            } else {
              for (let i = 1; i <= Math.min(fullSegs, segCount); i++) {
                ctx.lineTo(pts[i].x, pts[i].y);
                prevTipX = pts[i - 1].x;
                prevTipY = pts[i - 1].y;
                tipX = pts[i].x;
                tipY = pts[i].y;
              }
              if (fullSegs < segCount && frac > 0.001) {
                const a = pts[fullSegs];
                const b = pts[fullSegs + 1];
                prevTipX = a.x;
                prevTipY = a.y;
                tipX = a.x + (b.x - a.x) * frac;
                tipY = a.y + (b.y - a.y) * frac;
                ctx.lineTo(tipX, tipY);
              }
            }
            if (sh.kind === 'polygon' && pts.length >= 3 && shapeP >= 0.92) {
              ctx.closePath();
              const polyFillAlpha = shFillAlpha > 0 ? shFillAlpha : sh.showBorder !== true ? 0.16 : 0;
              if (polyFillAlpha > 0) {
                ctx.globalAlpha = globalAlpha * polyFillAlpha * Math.min(1, (shapeP - 0.92) / 0.08);
                ctx.fillStyle = shFill;
                ctx.fill();
                ctx.globalAlpha = globalAlpha;
              }
            }
            if (sh.kind !== 'polygon' || sh.showBorder === true) {
              ctx.strokeStyle = shColor;
              ctx.lineWidth = shLw.width;
              ctx.setLineDash(shDash);
              ctx.stroke();
            }

            if (sh.arrowEnd && shapeP >= 0.9) {
              drawMiniArrowHead(prevTipX, prevTipY, tipX, tipY, shColor, shLw.width);
            }
            if (sh.label && labelAlpha > 0.01) {
              const lastP = pts[pts.length - 1];
              ctx.globalAlpha = globalAlpha * labelAlpha;
              ctx.setLineDash([]);
              ctx.font = shFont;
              ctx.fillStyle = shTextCol;
              ctx.textAlign = sh.labelAlign || 'left';
              ctx.textBaseline = 'bottom';
              ctx.fillText(sh.label, lastP.x + 5, lastP.y - 5);
            }
            ctx.restore();
            continue;
          }

          if ((sh.kind === 'circle' || sh.kind === 'ellipse') && pts.length >= 2) {
            const p0 = pts[0];
            const p1 = pts[1];
            const rx = sh.kind === 'circle' ? Math.max(8, Math.hypot(p1.x - p0.x, p1.y - p0.y)) : Math.max(8, Math.abs(p1.x - p0.x) / 2);
            const ry = sh.kind === 'circle' ? rx : Math.max(8, Math.abs(p1.y - p0.y) / 2);
            const cx = sh.kind === 'circle' ? p0.x : (p0.x + p1.x) / 2;
            const cy = sh.kind === 'circle' ? p0.y : (p0.y + p1.y) / 2;
            ctx.save();
            ctx.beginPath();
            ctx.ellipse(cx, cy, rx, ry, 0, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * shapeP);
            const ellipseFillAlpha = shFillAlpha > 0 ? shFillAlpha : sh.showBorder !== true ? 0.16 : 0;
            if (ellipseFillAlpha > 0 && shapeP >= 0.65) {
              const fillFade = Math.min(1, (shapeP - 0.65) / 0.35);
              ctx.globalAlpha = globalAlpha * ellipseFillAlpha * fillFade;
              ctx.fillStyle = shFill;
              ctx.fill();
              ctx.globalAlpha = globalAlpha;
            }
            if (sh.showBorder === true) {
              ctx.strokeStyle = shColor;
              ctx.lineWidth = shLw.width;
              ctx.setLineDash(shDash);
              ctx.stroke();
            }
            if (sh.label && labelAlpha > 0.01) {
              ctx.globalAlpha = globalAlpha * labelAlpha;
              ctx.setLineDash([]);
              ctx.font = shFont;
              ctx.fillStyle = shTextCol;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'bottom';
              ctx.fillText(sh.label, cx, cy - ry - 4);
            }
            ctx.restore();
            continue;
          }

          if ((sh.kind === 'badge' || sh.kind === 'callout' || sh.kind === 'text') && sh.label) {
            const p0 = pts[0];
            const liftY = (1 - shapeP) * 6;
            ctx.save();
            ctx.globalAlpha = globalAlpha * Math.min(1, shapeP * 1.25);
            ctx.translate(0, liftY);
            ctx.font = shFont;
            if (sh.kind === 'text') {
              const vAlign = sh.labelVAlign || 'top';
              const isBelow = vAlign === 'bottom';
              const isMiddle = vAlign === 'middle';
              ctx.fillStyle = shTextCol;
              ctx.textAlign = sh.labelAlign || 'center';
              ctx.textBaseline = isBelow ? 'top' : isMiddle ? 'middle' : 'bottom';
              const textY = isBelow ? p0.y + 8 : isMiddle ? p0.y : p0.y - 8;
              ctx.fillText(sh.label, p0.x, textY);
              if (sh.sublabel) {
                ctx.font = `500 ${Math.max(8, shFontPx - 1)}px "Plus Jakarta Sans", sans-serif`;
                const subY = isBelow ? textY + shFontPx + 2 : textY - shFontPx - 2;
                ctx.fillText(sh.sublabel, p0.x, subY);
              }
            } else {
              const tw1 = ctx.measureText(sh.label).width;
              let tw2 = 0;
              if (sh.sublabel) {
                ctx.font = `500 ${Math.max(8, shFontPx - 1)}px "Plus Jakarta Sans", sans-serif`;
                tw2 = ctx.measureText(sh.sublabel).width;
              }
              const bw = Math.max(tw1, tw2) + 12;
              const bh = sh.sublabel ? shFontPx * 2 + 10 : shFontPx + 8;
              const isBelow = sh.labelVAlign === 'bottom';
              const bx = Math.max(4, Math.min(chartDrawWidth - bw - 4, p0.x - bw / 2));
              const rawBy = isBelow ? p0.y + 10 : p0.y - bh - 10;
              const by = Math.max(4, Math.min(chartDrawHeight - bh - 4, rawBy));

              if (sh.kind === 'callout') {
                const calloutLw = snapLineWidth(1, activeDpr);
                ctx.strokeStyle = shColor;
                ctx.lineWidth = calloutLw.width;
                ctx.beginPath();
                ctx.moveTo(p0.x, p0.y);
                ctx.lineTo(bx + bw / 2, isBelow ? by : by + bh);
                ctx.stroke();
                ctx.fillStyle = shColor;
                ctx.beginPath();
                ctx.arc(p0.x, p0.y, 2.2, 0, Math.PI * 2);
                ctx.fill();
              }

              ctx.font = shFont;
              ctx.fillStyle = resolveInk(shTextCol || shColor);
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(sh.label, bx + bw / 2, sh.sublabel ? by + shFontPx * 0.65 + 2 : by + bh / 2 + 0.5);
              if (sh.sublabel) {
                ctx.font = `500 ${Math.max(8, shFontPx - 1)}px "Plus Jakarta Sans", sans-serif`;
                ctx.fillStyle = isDarkChart ? '#cbd5e1' : '#475569';
                ctx.fillText(sh.sublabel, bx + bw / 2, by + shFontPx * 1.65 + 4);
              }
            }
            ctx.restore();
          }
        }

        ctx.restore();
        return;
      }

      // 0a. Single-point Horizontal / Ray / Vertical / Cross Line
      if (['horizontal', 'horizontal_ray', 'vertical', 'cross_line'].includes(toolId) || (stroke.type === 'horizontal' && !toolId)) {
        const pt = stroke.points[0];
        const sc = resolvePointScreen(pt);
        const hLw = stroke.width < 1 ? snapHairlineWidth(stroke.width, activeDpr) : snapLineWidth(stroke.width, activeDpr);
        const crispY = snapStrokeCoord(sc.y, activeDpr, hLw.physicalPx);
        const crispX = snapStrokeCoord(sc.x, activeDpr, hLw.physicalPx);
        const timeAxisInset = bottomOverlayInsetRef.current > 0 ? bottomOverlayInsetRef.current + 26 : 26;
        const plotBottomY = Math.max(0, chartDrawHeight - timeAxisInset);

        if (toolId === 'horizontal_ray' && crispX > chartDrawWidth) {
          return;
        }

        ctx.save();
        ctx.strokeStyle = resolveInk(stroke.color);
        ctx.lineWidth = hLw.width;
        ctx.globalAlpha = activeLineAlpha;
        ctx.lineCap = 'butt';
        ctx.setLineDash(strokeDash);

        const trimmedLabel = stroke.labelText?.trim() || '';
        const hFontStr = `${textFontPrefix}${textFontSize}px "Plus Jakarta Sans", sans-serif`;
        let hLabelAlign: CanvasTextAlign = 'left';
        let hLabelBaseline: CanvasTextBaseline = 'bottom';
        let hLabelX = 10;
        let hLabelY = crispY - 5;
        let hCutout: TextCutoutRect | null = null;

        if (trimmedLabel) {
          if (toolId === 'vertical') {
            const vHAlign = stroke.textHAlign || 'left';
            const vVAlign = stroke.textVAlign || 'top';
            hLabelAlign =
              vHAlign === 'center' ? 'center' : vHAlign === 'right' ? 'left' : 'right';
            hLabelBaseline =
              vVAlign === 'bottom' ? 'bottom' : vVAlign === 'middle' ? 'middle' : 'top';
            hLabelX =
              vHAlign === 'center' ? crispX : vHAlign === 'right' ? crispX + 6 : crispX - 6;
            hLabelY =
              vVAlign === 'bottom'
                ? plotBottomY - 12
                : vVAlign === 'middle'
                  ? plotBottomY / 2
                  : 24;
            if (vHAlign === 'center') {
              hCutout = measureLabelCutout(
                trimmedLabel,
                hFontStr,
                hLabelX,
                hLabelY,
                hLabelAlign,
                hLabelBaseline,
                textFontSize,
                6,
                5
              );
            }
          } else {
            const hHAlign = stroke.textHAlign || 'left';
            const hVAlign = stroke.textVAlign || 'top';
            hLabelAlign =
              hHAlign === 'right' ? 'right' : hHAlign === 'center' ? 'center' : 'left';
            hLabelBaseline =
              hVAlign === 'bottom' ? 'top' : hVAlign === 'middle' ? 'middle' : 'bottom';
            const rayStartX = Math.max(0, crispX);
            hLabelX =
              hHAlign === 'right'
                ? chartDrawWidth - 10
                : hHAlign === 'center'
                  ? toolId === 'horizontal_ray'
                    ? (rayStartX + chartDrawWidth) / 2
                    : chartDrawWidth / 2
                  : toolId === 'horizontal_ray'
                    ? Math.max(10, rayStartX + 12)
                    : 10;
            hLabelY =
              hVAlign === 'middle' ? crispY : hVAlign === 'bottom' ? crispY + 5 : crispY - 5;
            if (hVAlign === 'middle') {
              hCutout = measureLabelCutout(
                trimmedLabel,
                hFontStr,
                hLabelX,
                hLabelY,
                hLabelAlign,
                hLabelBaseline,
                textFontSize,
                7,
                4
              );
            }
          }
        }

        ctx.save();
        if (hCutout) {
          applyTextCutoutClip([hCutout]);
        }
        if (toolId === 'vertical') {
          const isExtended = stroke.extendLeft !== false;
          const yStart = isExtended ? 0 : Math.max(8, crispY - 120);
          const yEnd = isExtended
            ? snapTextCoord(plotBottomY, activeDpr)
            : Math.min(plotBottomY, crispY + 120);
          ctx.beginPath();
          ctx.moveTo(crispX, yStart);
          ctx.lineTo(crispX, yEnd);
          ctx.stroke();
        } else if (toolId === 'cross_line') {
          ctx.beginPath();
          ctx.moveTo(0, crispY);
          ctx.lineTo(snapTextCoord(chartDrawWidth, activeDpr), crispY);
          ctx.moveTo(crispX, 0);
          ctx.lineTo(crispX, snapTextCoord(plotBottomY, activeDpr));
          ctx.stroke();
        } else if (toolId === 'horizontal_ray') {
          ctx.beginPath();
          ctx.moveTo(Math.max(0, crispX), crispY);
          ctx.lineTo(snapTextCoord(chartDrawWidth, activeDpr), crispY);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(0, crispY);
          ctx.lineTo(snapTextCoord(chartDrawWidth, activeDpr), crispY);
          ctx.stroke();
        }
        ctx.restore();

        if (toolId === 'cross_line' || toolId === 'horizontal_ray') {
          ctx.fillStyle = resolveInk(stroke.color);
          ctx.beginPath();
          ctx.arc(crispX, crispY, Math.max(2.5, hLw.width + 1), 0, Math.PI * 2);
          ctx.fill();
        }

        const shouldShowPriceTag =
          toolId !== 'vertical' &&
          stroke.showPriceLabels !== false &&
          typeof pt?.price === 'number';
        const priceTagText = shouldShowPriceTag && typeof pt?.price === 'number' ? formatPrice(pt.price, dec) : '';
        const priceTagWidth = priceTagText
          ? (() => {
              ctx.save();
              ctx.font = '600 9px "JetBrains Mono", monospace';
              const w = ctx.measureText(priceTagText).width + 8;
              ctx.restore();
              return w;
            })()
          : 0;

        ctx.globalAlpha = 1;
        if (trimmedLabel) {
          ctx.font = hFontStr;
          // Push right-aligned labels left of the price tag so they never collide on the same edge
          let drawLabelX = hLabelX;
          if (toolId !== 'vertical' && hLabelAlign === 'right' && shouldShowPriceTag && priceTagWidth > 0) {
            drawLabelX = Math.min(hLabelX, chartDrawWidth - priceTagWidth - 10);
          }
          ctx.fillStyle = activeTextColor;
          ctx.textAlign = hLabelAlign;
          ctx.textBaseline = hLabelBaseline;
          ctx.fillText(trimmedLabel, snapTextCoord(drawLabelX, activeDpr), snapTextCoord(hLabelY, activeDpr));
        }

        if (shouldShowPriceTag && typeof pt?.price === 'number') {
          const pTxt = priceTagText;
          const tagCol = resolveInk(stroke.color);
          ctx.save();
          ctx.font = '600 9px "JetBrains Mono", monospace';
          const tw = priceTagWidth;
          const bh = 14;
          const bx = Math.max(4, chartDrawWidth - tw - 4);
          const by = Math.max(2, Math.min(plotBottomY - bh - 2, crispY - bh / 2));
          ctx.fillStyle = tagCol;
          ctx.fillRect(bx, by, tw, bh);
          ctx.fillStyle = isColorLight(tagCol) ? '#131722' : '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(pTxt, bx + tw / 2, by + bh / 2);
          ctx.restore();
        }

        if ((toolId === 'vertical' || toolId === 'cross_line') && stroke.showLabel !== false && typeof pt?.time === 'number') {
          const tz = chartSettingsRef.current.timezone || 'Asia/Jakarta';
          const timeStr = formatCrosshairDateTime(Math.round(pt.time), tz, granularityRef.current < 60);
          const tagCol = resolveInk(stroke.color);
          ctx.save();
          ctx.font = '600 9px "JetBrains Mono", monospace';
          const tw = ctx.measureText(timeStr).width + 8;
          const bh = 15;
          const bx = Math.max(4, Math.min(chartDrawWidth - tw - 4, crispX - tw / 2));
          const by = Math.max(4, plotBottomY - bh);
          ctx.fillStyle = tagCol;
          ctx.fillRect(bx, by, tw, bh);
          ctx.fillStyle = isColorLight(tagCol) ? '#131722' : '#ffffff';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(timeStr, bx + tw / 2, by + bh / 2);
          ctx.restore();
        }

        ctx.restore();
        return;
      }

      const screenPoints: Array<{ x: number; y: number }> = [];
      for (let i = 0; i < stroke.points.length; i++) {
        const resolved = resolvePointScreen(stroke.points[i]);
        const isLast = i === stroke.points.length - 1;
        const lastPt = screenPoints[screenPoints.length - 1];
        if (
          !lastPt ||
          isLast ||
          spec.maxPoints > 2 ||
          (resolved.x - lastPt.x) * (resolved.x - lastPt.x) + (resolved.y - lastPt.y) * (resolved.y - lastPt.y) >= 0.25
        ) {
          screenPoints.push(resolved);
        }
      }
      if (screenPoints.length === 0) return;

      // Dynamically advance active AI-drawn zones/rectangles +10 bar index ahead like SMC indicators
      if (isAiForwardProjectedBox(stroke) && screenPoints.length >= 2) {
        const forwardX = getAiForwardBarX(stroke, chart);
        if (forwardX !== null && Number.isFinite(forwardX)) {
          const rightIdx = screenPoints[screenPoints.length - 1].x >= screenPoints[0].x
            ? screenPoints.length - 1
            : 0;
          if (screenPoints[rightIdx].x < forwardX) {
            screenPoints[rightIdx] = { ...screenPoints[rightIdx], x: forwardX };
          }
        }
      }

      const strokeLw = stroke.width < 1 ? snapHairlineWidth(stroke.width, activeDpr) : snapLineWidth(stroke.width, activeDpr);
      ctx.save();
      ctx.strokeStyle = resolveInk(stroke.color);
      ctx.lineWidth = strokeLw.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.setLineDash(strokeDash);

      // 0b. Long / Short Position (TradingView interactive Entry / TP / SL / R:R box)
      if (toolId === 'long_position' || toolId === 'short_position') {
        const posCfg = normalizePositionToolConfig(stroke.positionConfig);
        const geo = getPositionScreenGeometry(stroke, screenPoints, priceToY);
        const boxW = Math.max(28, geo.xRight - geo.xLeft);
        const tpTop = Math.min(geo.entryY, geo.tpY);
        const tpBottom = Math.max(geo.entryY, geo.tpY);
        const tpH = Math.max(2, tpBottom - tpTop);
        const slTop = Math.min(geo.entryY, geo.slY);
        const slBottom = Math.max(geo.entryY, geo.slY);
        const slH = Math.max(2, slBottom - slTop);

        const isSelected =
          stroke.id === selectedStrokeIdRef.current ||
          stroke.id === currentPenStrokeRef.current?.id;

        ctx.setLineDash([]);
        ctx.fillStyle = posCfg.targetFillColor;
        ctx.globalAlpha = posCfg.targetFillOpacity;
        ctx.fillRect(geo.xLeft, tpTop, boxW, tpH);

        ctx.fillStyle = posCfg.stopFillColor;
        ctx.globalAlpha = posCfg.stopFillOpacity;
        ctx.fillRect(geo.xLeft, slTop, boxW, slH);

        ctx.globalAlpha = activeLineAlpha;
        ctx.setLineDash(strokeDash);
        ctx.strokeStyle = resolveInk(stroke.color || getThemeDefaultDrawingColor(toolId));
        ctx.lineWidth = strokeLw.width;
        ctx.beginPath();
        ctx.moveTo(geo.xLeft, geo.entryY);
        ctx.lineTo(geo.xRight, geo.entryY);
        ctx.stroke();

        ctx.setLineDash([]);
        ctx.globalAlpha = 0.65;
        ctx.strokeStyle = posCfg.targetFillColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(geo.xLeft, geo.tpY);
        ctx.lineTo(geo.xRight, geo.tpY);
        ctx.stroke();

        ctx.strokeStyle = posCfg.stopFillColor;
        ctx.beginPath();
        ctx.moveTo(geo.xLeft, geo.slY);
        ctx.lineTo(geo.xRight, geo.slY);
        ctx.stroke();

        const shouldShowPosStats =
          stroke.showLabel !== false && (posCfg.alwaysShowStats || isSelected);
        if (shouldShowPosStats) {
          const sItems = posCfg.statsItems;
          const risk = Math.abs(geo.entryPrice - geo.slPrice);
          const reward = Math.abs(geo.tpPrice - geo.entryPrice);
          const rrNum = risk > 1e-8 ? reward / risk : 0;
          const rrStr = rrNum > 0 ? String(Number(rrNum.toFixed(2))) : '—';
          const tickSz = Math.pow(10, -Math.max(0, dec));
          const tpTicks = Math.round(reward / tickSz);
          const slTicks = Math.round(risk / tickSz);
          const tpPct = geo.entryPrice > 1e-8 ? (reward / geo.entryPrice) * 100 : 0;
          const slPct = geo.entryPrice > 1e-8 ? (risk / geo.entryPrice) * 100 : 0;
          const tpPctStr = `${tpPct < 1 ? tpPct.toFixed(3) : tpPct.toFixed(2)}%`;
          const slPctStr = `${slPct < 1 ? slPct.toFixed(3) : slPct.toFixed(2)}%`;

          const riskCash =
            posCfg.riskMode === 'percent'
              ? (posCfg.accountSize * posCfg.riskAmount) / 100
              : posCfg.riskAmount;
          const rewardCash = risk > 1e-8 ? riskCash * (reward / risk) : 0;
          const tpAmountVal = Number((posCfg.accountSize + rewardCash).toFixed(2));
          const slAmountVal = Number((posCfg.accountSize - riskCash).toFixed(2));

          const qtyRaw = risk > 1e-8 ? riskCash / risk : posCfg.lotSize;
          const qtyStr =
            qtyRaw >= 10 ? String(Math.round(qtyRaw)) : String(Number(qtyRaw.toFixed(2)));

          const activeCandles =
            sanitizedCandlesRef.current.length > 0 ? sanitizedCandlesRef.current : candlesRef.current;
          const liveClose =
            activeCandles.length > 0
              ? activeCandles[activeCandles.length - 1].close
              : geo.entryPrice;
          const openPnlRaw = geo.isLong
            ? liveClose - geo.entryPrice
            : geo.entryPrice - liveClose;
          const openPnlStr =
            openPnlRaw < 0
              ? `-${formatPrice(Math.abs(openPnlRaw), dec)}`
              : formatPrice(openPnlRaw, dec);

          const fs = Math.max(7, Math.min(20, posCfg.fontSize || stroke.fontSize || 9));
          const lineH = Math.max(10, Math.round(fs * 1.28));
          const pillPadX = fs <= 9 ? 6 : 8;
          const pillPadY = fs <= 9 ? 2.5 : 4;
          const pillGap = fs <= 9 ? 4 : 6;
          ctx.font = `600 ${fs}px "Plus Jakarta Sans", sans-serif`;

          const drawRoundedPill = (
            lines: string[],
            bgCol: string,
            anchorY: number
          ) => {
            if (lines.length === 0) return;
            const maxTw = Math.max(...lines.map((l) => ctx.measureText(l).width));
            const bw = Math.min(Math.max(34, chartDrawWidth - 12), maxTw + pillPadX * 2);
            const bh = lines.length * lineH + pillPadY * 2;
            const midX = (geo.xLeft + geo.xRight) / 2;
            const bx = Math.max(6, Math.min(chartDrawWidth - bw - 6, midX - bw / 2));
            const by = Math.max(6, Math.min(chartDrawHeight - bh - 32, anchorY - bh / 2));
            const r = Math.min(5, bw / 2, bh / 2);

            ctx.save();
            if (!isAiDrawing) {
              ctx.globalAlpha = 0.86;
              ctx.fillStyle = bgCol;
              ctx.beginPath();
              ctx.moveTo(bx + r, by);
              ctx.lineTo(bx + bw - r, by);
              ctx.quadraticCurveTo(bx + bw, by, bx + bw, by + r);
              ctx.lineTo(bx + bw, by + bh - r);
              ctx.quadraticCurveTo(bx + bw, by + bh, bx + bw - r, by + bh);
              ctx.lineTo(bx + r, by + bh);
              ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - r);
              ctx.lineTo(bx, by + r);
              ctx.quadraticCurveTo(bx, by, bx + r, by);
              ctx.closePath();
              ctx.fill();
            }

            ctx.globalAlpha = 1;
            ctx.fillStyle = isAiDrawing ? resolveInk(bgCol) : (posCfg.textColor || '#ffffff');
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            lines.forEach((ln, idx) => {
              const ly = by + pillPadY + lineH * idx + lineH / 2;
              ctx.fillText(ln, bx + bw / 2, ly, bw - 6);
            });
            ctx.restore();
          };

          // 1. Target Pill (never duplicate price offset and raw tick integer side by side)
          const tpParts: string[] = [];
          const tpLead: string[] = [];
          if (sItems.tpPriceOffset) tpLead.push(formatPrice(reward, dec));
          if (sItems.tpPercentOffset) tpLead.push(`(${tpPctStr})`);
          if (sItems.tpTickOffset && !sItems.tpPriceOffset) tpLead.push(`${tpTicks}pt`);
          if (tpLead.length > 0) {
            tpParts.push(posCfg.compactStats ? tpLead.join(' ') : `Target: ${tpLead.join(' ')}`);
          }
          if (sItems.tpAmount) {
            tpParts.push(posCfg.compactStats ? String(tpAmountVal) : `Jumlah: ${tpAmountVal}`);
          }
          if (sItems.tpPl) {
            const plVal = Number(rewardCash.toFixed(2));
            tpParts.push(posCfg.compactStats ? `+${plVal}` : `PL: +${plVal}`);
          }
          if (tpParts.length > 0) {
            const tpPillH = lineH + pillPadY * 2;
            const tpAnchorY = geo.isLong
              ? tpTop - tpPillH / 2 - pillGap
              : tpBottom + tpPillH / 2 + pillGap;
            drawRoundedPill([tpParts.join(', ')], posCfg.targetFillColor, tpAnchorY);
          }

          // 2. Entry / Center Pill
          const centerLine1Parts: string[] = [];
          if (sItems.openClosePl) {
            centerLine1Parts.push(
              posCfg.compactStats ? `PnL: ${openPnlStr}` : `Pembukaan PnL: ${openPnlStr}`
            );
          }
          if (sItems.quantity) {
            centerLine1Parts.push(
              posCfg.compactStats ? `Qty: ${qtyStr}` : `Kuantitas: ${qtyStr}`
            );
          }
          const centerLines: string[] = [];
          if (centerLine1Parts.length > 0) centerLines.push(centerLine1Parts.join(', '));
          if (sItems.riskRewardRatio) {
            centerLines.push(
              posCfg.compactStats ? `R/R ${rrStr}` : `Rasio risk/reward: ${rrStr}`
            );
          }
          if (centerLines.length > 0) {
            const centerBg = openPnlRaw < 0 ? posCfg.stopFillColor : posCfg.targetFillColor;
            const centerPillH = centerLines.length * lineH + pillPadY * 2;
            const centerAnchorY = geo.isLong
              ? geo.entryY + centerPillH / 2 + pillGap
              : geo.entryY - centerPillH / 2 - pillGap;
            drawRoundedPill(centerLines, centerBg, centerAnchorY);
          }

          // 3. Stop Pill (never duplicate price offset and raw tick integer side by side)
          const slParts: string[] = [];
          const slLead: string[] = [];
          if (sItems.slPriceOffset) slLead.push(formatPrice(risk, dec));
          if (sItems.slPercentOffset) slLead.push(`(${slPctStr})`);
          if (sItems.slTickOffset && !sItems.slPriceOffset) slLead.push(`${slTicks}pt`);
          if (slLead.length > 0) {
            slParts.push(posCfg.compactStats ? slLead.join(' ') : `Stop: ${slLead.join(' ')}`);
          }
          if (sItems.slAmount) {
            slParts.push(posCfg.compactStats ? String(slAmountVal) : `Jumlah: ${slAmountVal}`);
          }
          if (sItems.slPl) {
            const slPlVal = Number(riskCash.toFixed(2));
            slParts.push(posCfg.compactStats ? `-${slPlVal}` : `PL: -${slPlVal}`);
          }
          if (slParts.length > 0) {
            const slPillH = lineH + pillPadY * 2;
            const slAnchorY = geo.isLong
              ? slBottom + slPillH / 2 + pillGap
              : slTop - slPillH / 2 - pillGap;
            drawRoundedPill([slParts.join(', ')], posCfg.stopFillColor, slAnchorY);
          }
        }
        ctx.restore();
        return;
      }

      // 0c. Anchored VWAP (computed from live candles starting at anchor time)
      if (toolId === 'anchored_vwap') {
        const vwCfg = normalizeAnchoredVwapConfig(stroke.anchoredVwapConfig);
        const pt = stroke.points[0];
        const p0 = screenPoints[0];
        const activeCandles = sanitizedCandlesRef.current.length > 0 ? sanitizedCandlesRef.current : candlesRef.current;
        const anchorTime = typeof pt.time === 'number' ? pt.time : activeCandles[0]?.time ?? 0;
        let startIdx = activeCandles.findIndex((c) => c.time >= anchorTime);
        if (startIdx < 0) startIdx = Math.max(0, activeCandles.length - 1);

        const pickSrc = (c: Candle) => {
          switch (vwCfg.source) {
            case 'close':
              return c.close;
            case 'open':
              return c.open;
            case 'high':
              return c.high;
            case 'low':
              return c.low;
            case 'hl2':
              return (c.high + c.low) / 2;
            case 'ohlc4':
              return (c.open + c.high + c.low + c.close) / 4;
            default:
              return (c.high + c.low + c.close) / 3;
          }
        };

        let cumPV = 0;
        let cumP2V = 0;
        let cumV = 0;
        const vwapSeries: Array<{ time: number; vwap: number; dev: number }> = [];
        for (let i = startIdx; i < activeCandles.length; i++) {
          const c = activeCandles[i];
          const src = pickSrc(c);
          const vol = Math.max(1e-6, (c.volume && c.volume > 0 ? c.volume : Math.abs(c.high - c.low) + Math.abs(c.close - c.open)));
          cumPV += src * vol;
          cumP2V += src * src * vol;
          cumV += vol;
          const vwap = cumPV / cumV;
          const variance = Math.max(0, cumP2V / cumV - vwap * vwap);
          const dev = Math.sqrt(variance);
          vwapSeries.push({ time: c.time, vwap, dev });
        }

        const toBandPts = (mult: number, sign: 1 | -1) => {
          const out: Array<{ x: number; y: number }> = [];
          for (const item of vwapSeries) {
            const offset =
              vwCfg.bandMode === 'percent' ? item.vwap * (mult / 100) : item.dev * mult;
            const coord = resolvePointToCoord(item.time, item.vwap + sign * offset);
            if (coord && coord.x <= chartDrawWidth + 24) out.push(coord);
          }
          return out;
        };

        const mainPts: Array<{ x: number; y: number }> = [];
        for (const item of vwapSeries) {
          const coord = resolvePointToCoord(item.time, item.vwap);
          if (coord && coord.x <= chartDrawWidth + 24) mainPts.push(coord);
        }

        const drawBandLine = (
          pts: Array<{ x: number; y: number }>,
          color: string,
          width: number,
          style: PenLineStyle
        ) => {
          if (pts.length < 2) return;
          ctx.save();
          const bLw = width < 1 ? snapHairlineWidth(width, activeDpr) : snapLineWidth(width, activeDpr);
          ctx.strokeStyle = color;
          ctx.lineWidth = bLw.width;
          ctx.setLineDash(lineStyleToDash(style, width));
          ctx.beginPath();
          pts.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
          ctx.stroke();
          ctx.restore();
        };

        // Band 1 fill + upper/lower
        if (vwCfg.band1Enabled && vwapSeries.length >= 2) {
          const u1 = toBandPts(vwCfg.band1Mult, 1);
          const l1 = toBandPts(vwCfg.band1Mult, -1);
          if (vwCfg.bg1Enabled && vwCfg.bg1Opacity > 0 && u1.length >= 2 && l1.length >= 2) {
            ctx.save();
            ctx.fillStyle = vwCfg.bg1Color;
            ctx.globalAlpha = vwCfg.bg1Opacity;
            ctx.beginPath();
            u1.forEach((p, idx) => (idx === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
            for (let i = l1.length - 1; i >= 0; i--) ctx.lineTo(l1[i].x, l1[i].y);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
          if (vwCfg.upperBand1Enabled) {
            drawBandLine(u1, vwCfg.upperBand1Color, vwCfg.upperBand1Width, vwCfg.upperBand1Style);
          }
          if (vwCfg.lowerBand1Enabled) {
            drawBandLine(l1, vwCfg.lowerBand1Color, vwCfg.lowerBand1Width, vwCfg.lowerBand1Style);
          }
        }
        if (vwCfg.band2Enabled && vwapSeries.length >= 2) {
          if (vwCfg.upperBand2Enabled) {
            drawBandLine(
              toBandPts(vwCfg.band2Mult, 1),
              vwCfg.upperBand2Color,
              vwCfg.upperBand2Width,
              vwCfg.upperBand2Style
            );
          }
          if (vwCfg.lowerBand2Enabled) {
            drawBandLine(
              toBandPts(vwCfg.band2Mult, -1),
              vwCfg.lowerBand2Color,
              vwCfg.lowerBand2Width,
              vwCfg.lowerBand2Style
            );
          }
        }
        if (vwCfg.band3Enabled && vwapSeries.length >= 2) {
          if (vwCfg.upperBand3Enabled) {
            drawBandLine(
              toBandPts(vwCfg.band3Mult, 1),
              vwCfg.upperBand3Color,
              vwCfg.upperBand3Width,
              vwCfg.upperBand3Style
            );
          }
          if (vwCfg.lowerBand3Enabled) {
            drawBandLine(
              toBandPts(vwCfg.band3Mult, -1),
              vwCfg.lowerBand3Color,
              vwCfg.lowerBand3Width,
              vwCfg.lowerBand3Style
            );
          }
        }

        if (mainPts.length >= 2) {
          drawBandLine(mainPts, vwCfg.vwapColor, vwCfg.vwapWidth, vwCfg.vwapLineStyle);
        } else {
          drawBandLine(
            [
              { x: p0.x, y: p0.y },
              { x: chartDrawWidth, y: p0.y },
            ],
            vwCfg.vwapColor,
            vwCfg.vwapWidth,
            vwCfg.vwapLineStyle
          );
        }

        ctx.fillStyle = vwCfg.vwapColor;
        ctx.beginPath();
        ctx.arc(p0.x, p0.y, 4, 0, Math.PI * 2);
        ctx.fill();
        if (vwCfg.showPriceLabels && vwapSeries.length > 0 && mainPts.length > 0) {
          const lastV = vwapSeries[vwapSeries.length - 1].vwap;
          const lastCoord = mainPts[mainPts.length - 1];
          const txt = formatPrice(lastV, dec);
          ctx.save();
          ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
          const tw = ctx.measureText(txt).width + 8;
          if (lastCoord.x >= -tw && lastCoord.x <= chartDrawWidth + 16) {
            const vwBx = Math.min(chartDrawWidth - tw - 2, lastCoord.x + 4);
            ctx.fillStyle = vwCfg.vwapColor;
            ctx.fillRect(vwBx, lastCoord.y - 8, tw, 16);
            ctx.fillStyle = '#ffffff';
            ctx.textBaseline = 'middle';
            ctx.fillText(txt, vwBx + 4, lastCoord.y);
          }
          ctx.restore();
        }
        ctx.restore();
        return;
      }

      // 0d. Anchored Volume Profile (single anchor -> bar histogram forward)
      if (toolId === 'anchored_vp') {
        const vpCfg = normalizeVolumeProfileConfig(stroke.volumeProfileConfig, 'anchored_vp');
        const pt = stroke.points[0];
        const p0 = screenPoints[0];
        const activeCandles = sanitizedCandlesRef.current.length > 0 ? sanitizedCandlesRef.current : candlesRef.current;
        const anchorTime = typeof pt.time === 'number' ? pt.time : activeCandles[0]?.time ?? 0;
        let startIdx = activeCandles.findIndex((c) => c.time >= anchorTime);
        if (startIdx < 0) startIdx = Math.max(0, activeCandles.length - 50);
        const slice = activeCandles.slice(startIdx);
        let minP = Infinity;
        let maxP = -Infinity;
        for (const c of slice) {
          if (c.low < minP) minP = c.low;
          if (c.high > maxP) maxP = c.high;
        }
        const bins = Math.max(6, Math.min(64, Math.round(vpCfg.rowSize)));
        const upVols = new Array(bins).fill(0);
        const downVols = new Array(bins).fill(0);
        const totVols = new Array(bins).fill(0);
        if (maxP > minP && slice.length > 0) {
          for (const c of slice) {
            const mid = (c.high + c.low) / 2;
            const b = Math.min(bins - 1, Math.max(0, Math.floor(((mid - minP) / (maxP - minP)) * bins)));
            const v = Math.max(1e-6, c.volume && c.volume > 0 ? c.volume : Math.abs(c.high - c.low) + Math.abs(c.close - c.open));
            if (c.close >= c.open) upVols[b] += v;
            else downVols[b] += v;
            totVols[b] += v;
          }
          const maxVol = Math.max(...totVols, 1e-6);
          const totalSum = totVols.reduce((s, v) => s + v, 0);
          let pocIdx = 0;
          for (let i = 1; i < bins; i++) if (totVols[i] > totVols[pocIdx]) pocIdx = i;

          // Compute Value Area around POC
          const targetVa = totalSum * (vpCfg.valueAreaPercent / 100);
          let vaLo = pocIdx;
          let vaHi = pocIdx;
          let vaSum = totVols[pocIdx];
          while (vaSum < targetVa && (vaLo > 0 || vaHi < bins - 1)) {
            const leftV = vaLo > 0 ? totVols[vaLo - 1] : -1;
            const rightV = vaHi < bins - 1 ? totVols[vaHi + 1] : -1;
            if (rightV >= leftV && vaHi < bins - 1) {
              vaHi++;
              vaSum += totVols[vaHi];
            } else if (vaLo > 0) {
              vaLo--;
              vaSum += totVols[vaLo];
            } else break;
          }

          const yTop = priceToY(maxP) ?? p0.y - 80;
          const yBot = priceToY(minP) ?? p0.y + 80;
          const boxTop = Math.min(yTop, yBot);
          const totalH = Math.max(24, Math.abs(yBot - yTop));
          const rowH = totalH / bins;
          const spanW = Math.max(40, chartDrawWidth - p0.x);
          if (p0.x > chartDrawWidth) {
            ctx.restore();
            return;
          }
          const maxBarW = Math.max(24, spanW * (vpCfg.widthPercent / 100));

          ctx.save();
          if (vpCfg.histogramBoxOpacity > 0) {
            ctx.fillStyle = vpCfg.histogramBoxColor;
            ctx.globalAlpha = vpCfg.histogramBoxOpacity;
            ctx.fillRect(p0.x, boxTop, spanW, totalH);
          }

          ctx.setLineDash([]);
          for (let i = 0; i < bins; i++) {
            const inVa = i >= vaLo && i <= vaHi;
            const rowY = boxTop + (bins - 1 - i) * rowH;
            const barH = Math.max(1, rowH - 1.5);
            if (vpCfg.showProfile) {
              if (vpCfg.volumeType === 'up_down') {
                const upW = (upVols[i] / maxVol) * maxBarW;
                const dnW = (downVols[i] / maxVol) * maxBarW;
                const startX = vpCfg.placement === 'right' ? chartDrawWidth - (upW + dnW) : p0.x;
                ctx.fillStyle = inVa ? vpCfg.vaUpColor : vpCfg.upVolumeColor;
                ctx.globalAlpha = inVa ? vpCfg.vaUpOpacity : vpCfg.upVolumeOpacity;
                ctx.fillRect(startX, rowY + 0.75, upW, barH);
                ctx.fillStyle = inVa ? vpCfg.vaDownColor : vpCfg.downVolumeColor;
                ctx.globalAlpha = inVa ? vpCfg.vaDownOpacity : vpCfg.downVolumeOpacity;
                ctx.fillRect(startX + upW, rowY + 0.75, dnW, barH);
              } else {
                const w = (totVols[i] / maxVol) * maxBarW;
                const startX = vpCfg.placement === 'right' ? chartDrawWidth - w : p0.x;
                const isBullDom = upVols[i] >= downVols[i];
                ctx.fillStyle =
                  vpCfg.volumeType === 'delta'
                    ? isBullDom
                      ? vpCfg.vaUpColor
                      : vpCfg.vaDownColor
                    : inVa
                      ? vpCfg.vaUpColor
                      : vpCfg.upVolumeColor;
                ctx.globalAlpha = inVa ? vpCfg.vaUpOpacity : vpCfg.upVolumeOpacity;
                ctx.fillRect(startX, rowY + 0.75, w, barH);
              }
            }
            if (vpCfg.showValues && rowH >= 10) {
              ctx.globalAlpha = 0.9;
              ctx.fillStyle = vpCfg.valuesColor;
              ctx.font = '8.5px "JetBrains Mono", monospace';
              ctx.textBaseline = 'middle';
              const vx = vpCfg.placement === 'right' ? chartDrawWidth - 36 : p0.x + 4;
              ctx.fillText(Math.round(totVols[i]).toString(), vx, rowY + rowH / 2);
            }
          }

          const drawProfileLine = (yVal: number, color: string, width: number, style: PenLineStyle, label?: string) => {
            ctx.save();
            const lLw = width < 1 ? snapHairlineWidth(width, activeDpr) : snapLineWidth(width, activeDpr);
            ctx.globalAlpha = 0.92;
            ctx.strokeStyle = color;
            ctx.lineWidth = lLw.width;
            ctx.setLineDash(lineStyleToDash(style, width));
            ctx.beginPath();
            ctx.moveTo(p0.x, yVal);
            ctx.lineTo(chartDrawWidth, yVal);
            ctx.stroke();
            if (label && vpCfg.showPriceScaleLabel) {
              ctx.font = 'bold 8.5px "JetBrains Mono", monospace';
              ctx.fillStyle = color;
              ctx.fillText(label, p0.x + 4, yVal - 4);
            }
            ctx.restore();
          };

          if (vpCfg.showPoc) {
            const pocY = boxTop + (bins - 1 - pocIdx) * rowH + rowH / 2;
            drawProfileLine(pocY, vpCfg.pocColor, vpCfg.pocWidth, vpCfg.pocStyle, 'POC');
          }
          if (vpCfg.showVah) {
            const vahY = boxTop + (bins - 1 - vaHi) * rowH;
            drawProfileLine(vahY, vpCfg.vahColor, vpCfg.vahWidth, vpCfg.vahStyle, 'VAH');
          }
          if (vpCfg.showVal) {
            const valY = boxTop + (bins - 1 - vaLo) * rowH + rowH;
            drawProfileLine(valY, vpCfg.valColor, vpCfg.valWidth, vpCfg.valStyle, 'VAL');
          }
          if (vpCfg.showDevPoc) {
            const devPocY = boxTop + (bins - 1 - pocIdx) * rowH + rowH / 2 - rowH * 0.25;
            drawProfileLine(devPocY, vpCfg.devPocColor, vpCfg.devPocWidth, vpCfg.devPocStyle);
          }
          if (vpCfg.showDevVa) {
            const devVaY = boxTop + (bins - 1 - vaHi) * rowH + rowH * 0.25;
            drawProfileLine(devVaY, vpCfg.devVaColor, vpCfg.devVaWidth, vpCfg.devVaStyle);
          }
          ctx.restore();
        }
        ctx.restore();
        return;
      }

      // 0e. Annotation / Marker Stamps (Full TradingView Vector Renderers)
      const singleMarkerTools = [
        'arrow_up',
        'arrow_down',
        'pin',
        'flag',
        'signpost',
        'price_label',
        'price_note',
        'text',
        'anchored_text',
        'note',
        'callout',
        'comment',
        'table',
        'image_stamp',
      ];
      if (singleMarkerTools.includes(toolId)) {
        const pt = screenPoints[0];
        const rawPt = stroke.points[0];
        const cx = snapTextCoord(pt.x, activeDpr);
        const cy = snapTextCoord(pt.y, activeDpr);
        const priceStr = typeof rawPt?.price === 'number' ? formatPrice(rawPt.price, dec) : '';
        const isSelected = stroke.id === selectedStrokeIdRef.current;
        const annCfg = normalizeAnnotationConfig(stroke.annotationConfig, toolId);

        const traceRoundedRect = (rx: number, ry: number, rw: number, rh: number, rad: number) => {
          const r = Math.max(0, Math.min(rad, rw / 2, rh / 2));
          ctx.beginPath();
          ctx.moveTo(rx + r, ry);
          ctx.lineTo(rx + rw - r, ry);
          ctx.quadraticCurveTo(rx + rw, ry, rx + rw, ry + r);
          ctx.lineTo(rx + rw, ry + rh - r);
          ctx.quadraticCurveTo(rx + rw, ry + rh, rx + rw - r, ry + rh);
          ctx.lineTo(rx + r, ry + rh);
          ctx.quadraticCurveTo(rx, ry + rh, rx, ry + rh - r);
          ctx.lineTo(rx, ry + r);
          ctx.quadraticCurveTo(rx, ry, rx + r, ry);
          ctx.closePath();
        };

        const wrapTextLines = (raw: string, maxW: number): string[] => {
          const paragraphs = raw.split('\n');
          if (!annCfg.textWrap || maxW <= 30) return paragraphs;
          const out: string[] = [];
          paragraphs.forEach((p) => {
            const words = p.split(/\s+/);
            let cur = '';
            words.forEach((w) => {
              const test = cur ? `${cur} ${w}` : w;
              if (ctx.measureText(test).width > maxW && cur) {
                out.push(cur);
                cur = w;
              } else {
                cur = test;
              }
            });
            out.push(cur);
          });
          return out.length > 0 ? out : [''];
        };

        if (toolId === 'arrow_up' || toolId === 'arrow_down') {
          const dir = toolId === 'arrow_up' ? -1 : 1;
          ctx.fillStyle = stroke.color;
          ctx.beginPath();
          ctx.moveTo(cx, cy + dir * 11);
          ctx.lineTo(cx - 7.5, cy - dir * 1);
          ctx.lineTo(cx - 2.5, cy - dir * 1);
          ctx.lineTo(cx - 2.5, cy - dir * 11);
          ctx.lineTo(cx + 2.5, cy - dir * 11);
          ctx.lineTo(cx + 2.5, cy - dir * 1);
          ctx.lineTo(cx + 7.5, cy - dir * 1);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
          return;
        }

        if (toolId === 'pin') {
          const pinCol = stroke.color || '#ea580c';
          ctx.save();
          ctx.fillStyle = pinCol;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.bezierCurveTo(cx - 7, cy - 7, cx - 7.5, cy - 17, cx, cy - 18);
          ctx.bezierCurveTo(cx + 7.5, cy - 17, cx + 7, cy - 7, cx, cy);
          ctx.closePath();
          ctx.fill();

          ctx.fillStyle = '#ffffff';
          ctx.beginPath();
          ctx.arc(cx, cy - 12, 2.5, 0, Math.PI * 2);
          ctx.fill();

          const rawPinTxt = stroke.labelText?.trim() || '';
          const isAiEmptyPin =
            isAiDrawing &&
            (stroke.showLabel === false ||
              !rawPinTxt ||
              /^(?:teks|text|label|catatan|komentar)$/i.test(rawPinTxt));
          if (!isAiEmptyPin && (rawPinTxt || isSelected)) {
            const lbl = rawPinTxt || 'Catatan';
            const fz = stroke.fontSize ?? 9.5;
            ctx.font = `${stroke.textItalic || !rawPinTxt ? 'italic ' : ''}${stroke.textBold ? '700' : '500'} ${fz}px "Plus Jakarta Sans", sans-serif`;
            const tw = Math.max(64, ctx.measureText(lbl).width + 12);
            const bh = Math.max(20, fz + 8);
            const bx = cx - tw / 2;
            const by = cy - 22 - bh;
            ctx.fillStyle = isDarkChart ? '#1e222d' : '#ffffff';
            traceRoundedRect(bx, by, tw, bh, 2);
            ctx.fill();
            ctx.strokeStyle = isSelected ? '#ea580c' : (isDarkChart ? '#363a45' : '#e5e5e5');
            ctx.lineWidth = 1;
            ctx.stroke();

            ctx.fillStyle = rawPinTxt ? resolveInk(stroke.textColor || (isDarkChart ? '#f0f0f0' : '#131722')) : '#737373';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(lbl, cx, by + bh / 2);
          }
          ctx.restore();
          ctx.restore();
          return;
        }

        if (toolId === 'flag') {
          const flagCol = stroke.color || '#ea580c';
          ctx.save();
          ctx.strokeStyle = flagCol;
          ctx.lineWidth = snapLineWidth(1, activeDpr).width;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx, cy - 20);
          ctx.stroke();

          ctx.fillStyle = flagCol;
          ctx.beginPath();
          ctx.moveTo(cx, cy - 20);
          ctx.lineTo(cx + 16, cy - 20);
          ctx.lineTo(cx + 11.5, cy - 15);
          ctx.lineTo(cx + 16, cy - 10);
          ctx.lineTo(cx, cy - 10);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
          ctx.restore();
          return;
        }

        if (toolId === 'signpost') {
          const postCol = stroke.color || DEFAULT_DRAWING_ACCENT_COLOR;
          const txt = `${annCfg.pinEmoji && annCfg.emoji ? `${annCfg.emoji} ` : ''}${stroke.labelText?.trim() || 'Tanda Petunjuk'}`;
          const fz = stroke.fontSize ?? 9.5;
          const timeAxisInset = bottomOverlayInsetRef.current > 0 ? bottomOverlayInsetRef.current + 26 : 26;
          const plotBottomY = Math.max(cy + 16, chartDrawHeight - timeAxisInset);
          ctx.save();
          ctx.strokeStyle = annCfg.lineColor || postCol;
          ctx.lineWidth = snapLineWidth(1, activeDpr).width;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(cx, plotBottomY);
          ctx.stroke();

          ctx.font = `${stroke.textItalic ? 'italic ' : ''}${stroke.textBold !== false ? '700' : '500'} ${fz}px "Plus Jakarta Sans", sans-serif`;
          const tw = Math.max(54, ctx.measureText(txt).width + 12);
          const bh = Math.max(18, fz + 8);
          const bx = cx - tw / 2;
          const by = cy - bh / 2;
          if (!isAiDrawing) {
            const bgFill = annCfg.textBgColor || postCol;
            ctx.fillStyle = bgFill;
            ctx.globalAlpha = Math.max(0.15, annCfg.textBgOpacity || 0.92);
            traceRoundedRect(bx, by, tw, bh, 2);
            ctx.fill();
            ctx.globalAlpha = 1;
            if (annCfg.textBorderEnabled || isSelected) {
              ctx.strokeStyle = isSelected ? '#ea580c' : (annCfg.textBorderColor || '#e5e5e5');
              ctx.lineWidth = 1;
              ctx.stroke();
            }
            ctx.fillStyle = stroke.textColor || (isColorLight(bgFill) ? '#131722' : '#ffffff');
          } else {
            ctx.globalAlpha = 1;
            ctx.fillStyle = resolveInk(stroke.color || postCol);
          }
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(txt, cx, cy);
          ctx.restore();
          ctx.restore();
          return;
        }

        if (toolId === 'note') {
          const lineCol = resolveInk(annCfg.lineColor || stroke.color || DEFAULT_DRAWING_ACCENT_COLOR);
          const topX = cx + 8;
          const topY = cy - 34;
          const rawTxt = stroke.labelText?.trim() || '';
          if (
            isAiDrawing &&
            (stroke.showLabel === false ||
              !rawTxt ||
              /^(?:teks|text|label|catatan|komentar)$/i.test(rawTxt))
          ) {
            ctx.restore();
            return;
          }
          const txt = rawTxt || 'Catatan';
          const fz = stroke.fontSize ?? 10;
          ctx.save();
          ctx.strokeStyle = lineCol;
          ctx.lineWidth = 1;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(topX, topY);
          ctx.stroke();

          ctx.fillStyle = lineCol;
          ctx.beginPath();
          ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.font = `${stroke.textItalic || !rawTxt ? 'italic ' : ''}${stroke.textBold ? '700' : '500'} ${fz}px "Plus Jakarta Sans", sans-serif`;
          const tw = Math.max(82, ctx.measureText(txt).width + 14);
          const bh = Math.max(24, fz + 10);
          const bx = topX - tw / 2;
          const by = topY - bh;

          if (!isAiDrawing) {
            ctx.fillStyle = annCfg.textBgEnabled
              ? annCfg.textBgColor
              : isDarkChart
                ? '#1e222d'
                : '#ffffff';
            ctx.globalAlpha = annCfg.textBgEnabled ? Math.max(0.15, annCfg.textBgOpacity) : 0.96;
            traceRoundedRect(bx, by, tw, bh, 2);
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.strokeStyle = isSelected ? '#ea580c' : (annCfg.textBorderEnabled ? annCfg.textBorderColor : (isDarkChart ? '#363a45' : '#e5e5e5'));
            ctx.lineWidth = isSelected ? 1.25 : 1;
            ctx.stroke();
          } else {
            ctx.globalAlpha = 1;
          }

          ctx.fillStyle = rawTxt
            ? resolveInk(isAiDrawing ? (stroke.textColor || stroke.color || (isDarkChart ? '#f0f0f0' : '#131722')) : (stroke.textColor || (isDarkChart ? '#f0f0f0' : '#131722')))
            : '#737373';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(txt, topX, by + bh / 2);
          ctx.restore();
          ctx.restore();
          return;
        }

        if (toolId === 'price_note') {
          const lineCol = resolveInk(annCfg.lineColor || stroke.color || DEFAULT_DRAWING_ACCENT_COLOR);
          const bgCol = annCfg.textBgColor || stroke.fillColor || DEFAULT_DRAWING_ACCENT_COLOR;
          const hasSecond =
            screenPoints.length >= 2 &&
            Math.hypot(screenPoints[1].x - pt.x, screenPoints[1].y - pt.y) >= 3;
          const p1Screen = hasSecond ? screenPoints[1] : { x: pt.x + 14, y: pt.y - 36 };
          const topX = snapTextCoord(p1Screen.x, activeDpr);
          const topY = snapTextCoord(p1Screen.y, activeDpr);
          const txt = stroke.labelText?.trim()
            ? `${priceStr} ${stroke.labelText.trim()}`
            : priceStr || 'Harga';
          const fz = stroke.fontSize ?? 9.5;
          ctx.save();
          ctx.strokeStyle = lineCol;
          ctx.lineWidth = 1;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(topX, topY);
          ctx.stroke();

          ctx.fillStyle = lineCol;
          ctx.beginPath();
          ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.font = `${stroke.textItalic ? 'italic ' : ''}${stroke.textBold !== false ? '700' : '500'} ${fz}px "JetBrains Mono", monospace`;
          const tw = Math.max(56, ctx.measureText(txt).width + 12);
          const bh = Math.max(18, fz + 8);
          const bx = topX - tw / 2;
          const by = topY - bh / 2;
          if (!isAiDrawing) {
            ctx.fillStyle = bgCol;
            ctx.globalAlpha = Math.max(0.2, annCfg.textBgOpacity || 0.94);
            traceRoundedRect(bx, by, tw, bh, 2);
            ctx.fill();
            ctx.globalAlpha = 1;
            if (annCfg.textBorderEnabled || isSelected) {
              ctx.strokeStyle = isSelected ? '#ea580c' : (annCfg.textBorderColor || '#e5e5e5');
              ctx.lineWidth = 1;
              ctx.stroke();
            }
            ctx.fillStyle = stroke.textColor || (isColorLight(bgCol) ? '#131722' : '#ffffff');
          } else {
            ctx.globalAlpha = 1;
            ctx.fillStyle = resolveInk(stroke.color || bgCol);
          }
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(txt, topX, topY);
          ctx.restore();
          ctx.restore();
          return;
        }

        if (toolId === 'price_label') {
          const lineCol = resolveInk(annCfg.textBorderColor || stroke.color || DEFAULT_DRAWING_ACCENT_COLOR);
          const bgCol = annCfg.textBgColor || stroke.fillColor || DEFAULT_DRAWING_ACCENT_COLOR;
          const txt = priceStr || stroke.labelText?.trim() || 'Harga';
          const fz = stroke.fontSize ?? 9.5;
          ctx.save();
          ctx.fillStyle = lineCol;
          ctx.beginPath();
          ctx.arc(cx, cy, 2.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.font = `${stroke.textItalic ? 'italic ' : ''}${stroke.textBold !== false ? '700' : '600'} ${fz}px "JetBrains Mono", monospace`;
          const tw = Math.max(52, ctx.measureText(txt).width + 12);
          const bh = Math.max(17, fz + 7);
          const bx = cx + 8;
          const by = cy - bh / 2;

          ctx.strokeStyle = lineCol;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(bx, cy);
          ctx.stroke();

          if (!isAiDrawing) {
            ctx.fillStyle = bgCol;
            ctx.globalAlpha = Math.max(0.2, annCfg.textBgOpacity || 0.94);
            traceRoundedRect(bx, by, tw, bh, 2);
            ctx.fill();
            ctx.globalAlpha = 1;
            if (annCfg.textBorderEnabled || isSelected) {
              ctx.strokeStyle = isSelected ? '#ea580c' : (annCfg.textBorderColor || '#e5e5e5');
              ctx.lineWidth = 1;
              ctx.stroke();
            }
            ctx.fillStyle = stroke.textColor || (isColorLight(bgCol) ? '#131722' : '#ffffff');
          } else {
            ctx.globalAlpha = 1;
            ctx.fillStyle = resolveInk(stroke.color || bgCol);
          }
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(txt, bx + tw / 2, cy);
          ctx.restore();
          ctx.restore();
          return;
        }

        if (toolId === 'callout') {
          const bgCol = annCfg.textBgColor || (isDarkChart ? '#1e222d' : '#ffffff');
          const hasSecond =
            screenPoints.length >= 2 &&
            Math.hypot(screenPoints[1].x - pt.x, screenPoints[1].y - pt.y) >= 3;
          const p1Screen = hasSecond ? screenPoints[1] : { x: pt.x, y: pt.y - 36 };
          const cxBox = snapTextCoord(p1Screen.x, activeDpr);
          const cyBox = snapTextCoord(p1Screen.y, activeDpr);
          const rawTxt = stroke.labelText?.trim() || '';
          if (
            isAiDrawing &&
            (stroke.showLabel === false ||
              !rawTxt ||
              /^(?:teks|text|label|catatan|komentar)$/i.test(rawTxt))
          ) {
            ctx.restore();
            return;
          }
          const txt = rawTxt || 'Catatan';
          const fz = stroke.fontSize ?? 10;
          const lineH = Math.round(fz * 1.3);
          ctx.save();
          ctx.font = `${stroke.textItalic || !rawTxt ? 'italic ' : ''}${stroke.textBold ? '700' : '500'} ${fz}px "Plus Jakarta Sans", sans-serif`;
          const lines = wrapTextLines(txt, Math.max(82, Math.round(chartDrawWidth * 0.42)));
          const maxLineW = lines.reduce((acc, l) => Math.max(acc, ctx.measureText(l).width), 0);
          const tw = Math.max(82, maxLineW + 16);
          const bh = Math.max(22, lines.length * lineH + 10);
          const bx = cxBox - tw / 2;
          const by = cyBox - bh / 2;
          const r = 2;

          const dx = cx - cxBox;
          const dy = cy - cyBox;
          const isPointerOutside =
            Math.abs(dx) > tw / 2 + 2 || Math.abs(dy) > bh / 2 + 2;

          if (!isPointerOutside) {
            traceRoundedRect(bx, by, tw, bh, r);
          } else {
            const side =
              Math.abs(dx) / (tw / 2) >= Math.abs(dy) / (bh / 2)
                ? dx >= 0
                  ? 'right'
                  : 'left'
                : dy >= 0
                  ? 'bottom'
                  : 'top';
            const anchorX = Math.max(bx + r + 8, Math.min(bx + tw - r - 8, cx));
            const anchorY = Math.max(by + r + 5, Math.min(by + bh - r - 5, cy));
            const halfCollarX = Math.min(7, Math.max(3, (tw - 2 * r) * 0.22));
            const halfCollarY = Math.min(5, Math.max(3, (bh - 2 * r) * 0.3));

            ctx.beginPath();
            ctx.moveTo(bx + r, by);
            if (side === 'top') {
              ctx.lineTo(anchorX - halfCollarX, by);
              ctx.lineTo(cx, cy);
              ctx.lineTo(anchorX + halfCollarX, by);
            }
            ctx.lineTo(bx + tw - r, by);
            ctx.quadraticCurveTo(bx + tw, by, bx + tw, by + r);
            if (side === 'right') {
              ctx.lineTo(bx + tw, anchorY - halfCollarY);
              ctx.lineTo(cx, cy);
              ctx.lineTo(bx + tw, anchorY + halfCollarY);
            }
            ctx.lineTo(bx + tw, by + bh - r);
            ctx.quadraticCurveTo(bx + tw, by + bh, bx + tw - r, by + bh);
            if (side === 'bottom') {
              ctx.lineTo(anchorX + halfCollarX, by + bh);
              ctx.lineTo(cx, cy);
              ctx.lineTo(anchorX - halfCollarX, by + bh);
            }
            ctx.lineTo(bx + r, by + bh);
            ctx.quadraticCurveTo(bx, by + bh, bx, by + bh - r);
            if (side === 'left') {
              ctx.lineTo(bx, anchorY + halfCollarY);
              ctx.lineTo(cx, cy);
              ctx.lineTo(bx, anchorY - halfCollarY);
            }
            ctx.lineTo(bx, by + r);
            ctx.quadraticCurveTo(bx, by, bx + r, by);
            ctx.closePath();
          }

          if (!isAiDrawing) {
            ctx.fillStyle = bgCol;
            ctx.globalAlpha = Math.max(0.1, annCfg.textBgOpacity);
            ctx.fill();
            ctx.globalAlpha = 1;
            ctx.strokeStyle = isSelected ? '#ea580c' : (annCfg.textBorderColor || (isDarkChart ? '#363a45' : '#e5e5e5'));
            ctx.lineWidth = annCfg.textBorderWidth || 1;
            ctx.setLineDash(lineStyleToDash(annCfg.textBorderStyle, annCfg.textBorderWidth || 1));
            ctx.stroke();
          } else {
            ctx.globalAlpha = 1;
          }

          ctx.fillStyle = rawTxt
            ? resolveInk(isAiDrawing ? (stroke.textColor || stroke.color || (isDarkChart ? '#f0f0f0' : '#131722')) : (stroke.textColor || (isColorLight(bgCol) ? '#131722' : '#ffffff')))
            : '#737373';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          const startLineY = cyBox - ((lines.length - 1) * lineH) / 2;
          lines.forEach((lineTxt, li) => {
            ctx.fillText(lineTxt, cxBox, snapTextCoord(startLineY + li * lineH, activeDpr));
          });
          ctx.restore();
          ctx.restore();
          return;
        }

        if (toolId === 'comment') {
          const bgCol = annCfg.textBgColor || DEFAULT_DRAWING_ACCENT_COLOR;
          const rawTxt = stroke.labelText?.trim() || '';
          if (
            isAiDrawing &&
            (stroke.showLabel === false ||
              !rawTxt ||
              /^(?:teks|text|label|catatan|komentar)$/i.test(rawTxt))
          ) {
            ctx.restore();
            return;
          }
          const txt = rawTxt || 'Komentar';
          const fz = stroke.fontSize ?? 10;
          ctx.save();
          ctx.font = `${stroke.textItalic ? 'italic ' : ''}${stroke.textBold ? '700' : '500'} ${fz}px "Plus Jakarta Sans", sans-serif`;
          const tw = Math.max(84, ctx.measureText(txt).width + 14);
          const bh = Math.max(22, fz + 10);
          const bx = cx;
          const by = cy - bh - 6;
          const r = 2;

          ctx.beginPath();
          ctx.moveTo(bx + r, by);
          ctx.lineTo(bx + tw - r, by);
          ctx.quadraticCurveTo(bx + tw, by, bx + tw, by + r);
          ctx.lineTo(bx + tw, by + bh - r);
          ctx.quadraticCurveTo(bx + tw, by + bh, bx + tw - r, by + bh);
          ctx.lineTo(bx + 10, by + bh);
          ctx.lineTo(cx, cy);
          ctx.lineTo(bx + 3, by + bh - 4);
          ctx.lineTo(bx, by + r);
          ctx.quadraticCurveTo(bx, by, bx + r, by);
          ctx.closePath();

          if (!isAiDrawing) {
            ctx.fillStyle = bgCol;
            ctx.globalAlpha = Math.max(0.2, annCfg.textBgOpacity || 0.94);
            ctx.fill();
            ctx.globalAlpha = 1;
            if (annCfg.textBorderEnabled || isSelected) {
              ctx.strokeStyle = isSelected ? '#ea580c' : (annCfg.textBorderColor || '#e5e5e5');
              ctx.lineWidth = annCfg.textBorderWidth || 1;
              ctx.stroke();
            }
            ctx.fillStyle = stroke.textColor || (isColorLight(bgCol) ? '#131722' : '#ffffff');
          } else {
            ctx.globalAlpha = 1;
            ctx.fillStyle = resolveInk(stroke.color || bgCol);
          }
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(txt, bx + tw / 2, by + bh / 2);
          ctx.restore();
          ctx.restore();
          return;
        }

        if (toolId === 'table') {
          const rawRows = Math.max(1, annCfg.tableRows || 2);
          const rawCols = Math.max(1, annCfg.tableCols || 2);
          // Drop completely empty trailing rows so tables never render blank hanging bands
          const visibleRowIndices: number[] = [];
          for (let r = 0; r < rawRows; r++) {
            let hasContent = false;
            for (let c = 0; c < rawCols; c++) {
              if ((annCfg.tableCells[r * rawCols + c] || '').trim()) {
                hasContent = true;
                break;
              }
            }
            if (hasContent) visibleRowIndices.push(r);
          }
          if (visibleRowIndices.length === 0) visibleRowIndices.push(0);

          let cols = rawCols;
          while (
            cols > 1 &&
            visibleRowIndices.every((r) => !(annCfg.tableCells[r * rawCols + (cols - 1)] || '').trim())
          ) {
            cols -= 1;
          }
          const rows = visibleRowIndices.length;
          const fz = Math.max(7.5, Math.min(16, stroke.fontSize ?? 8.5));
          const cellH = Math.max(16, Math.round(fz * 2.0));
          const padH = 8;

          ctx.save();
          const colWidths: number[] = new Array(cols).fill(42);
          for (let c = 0; c < cols; c++) {
            let maxW = 38;
            for (let ri = 0; ri < rows; ri++) {
              const r = visibleRowIndices[ri];
              const cellTxt = (annCfg.tableCells[r * rawCols + c] || '').trim();
              if (!cellTxt) continue;
              ctx.font = `${ri === 0 ? '700' : stroke.textBold ? '600' : '500'} ${fz}px "Plus Jakarta Sans", sans-serif`;
              maxW = Math.max(maxW, Math.ceil(ctx.measureText(cellTxt).width) + padH * 2);
            }
            colWidths[c] = Math.min(156, maxW);
          }

          let totalW = colWidths.reduce((a, b) => a + b, 0);
          const maxTableW = Math.max(96, chartDrawWidth - 16);
          if (totalW > maxTableW) {
            const scale = maxTableW / totalW;
            for (let c = 0; c < cols; c++) colWidths[c] = Math.max(28, Math.floor(colWidths[c] * scale));
            totalW = colWidths.reduce((a, b) => a + b, 0);
          }
          const totalH = rows * cellH;
          const safeTopY = chartDrawWidth < 520 ? 112 : 76;
          const safeBottomInset = bottomOverlayInsetRef.current > 0 ? bottomOverlayInsetRef.current + 56 : 56;
          const maxTableY = Math.max(safeTopY, chartDrawHeight - totalH - safeBottomInset);
          const tblX = Math.max(8, Math.min(chartDrawWidth - totalW - 8, cx));
          const tblY = Math.max(safeTopY, Math.min(maxTableY, cy));
          const radius = 6;

          const drawRoundedTablePath = () => {
            ctx.beginPath();
            ctx.moveTo(tblX + radius, tblY);
            ctx.lineTo(tblX + totalW - radius, tblY);
            ctx.quadraticCurveTo(tblX + totalW, tblY, tblX + totalW, tblY + radius);
            ctx.lineTo(tblX + totalW, tblY + totalH - radius);
            ctx.quadraticCurveTo(tblX + totalW, tblY + totalH, tblX + totalW - radius, tblY + totalH);
            ctx.lineTo(tblX + radius, tblY + totalH);
            ctx.quadraticCurveTo(tblX, tblY + totalH, tblX, tblY + totalH - radius);
            ctx.lineTo(tblX, tblY + radius);
            ctx.quadraticCurveTo(tblX, tblY, tblX + radius, tblY);
            ctx.closePath();
          };

          // Clean card surface with subtle elevation
          ctx.fillStyle = annCfg.textBgColor || (isDarkChart ? '#161b26' : '#ffffff');
          ctx.globalAlpha = Math.max(0.25, Math.min(1, annCfg.textBgOpacity ?? 0.94));
          drawRoundedTablePath();
          ctx.fill();

          // Tinted header strip
          if (rows > 1) {
            ctx.save();
            drawRoundedTablePath();
            ctx.clip();
            ctx.fillStyle = isDarkChart ? 'rgba(255,255,255,0.06)' : 'rgba(19,23,34,0.045)';
            ctx.globalAlpha = 1;
            ctx.fillRect(tblX, tblY, totalW, cellH);
            ctx.restore();
          }

          ctx.globalAlpha = 1;
          ctx.strokeStyle = annCfg.textBorderColor || (isDarkChart ? '#363a45' : '#e2e8f0');
          ctx.lineWidth = snapLineWidth(1, activeDpr).width;
          ctx.setLineDash([]);
          drawRoundedTablePath();
          ctx.stroke();

          for (let ri = 1; ri < rows; ri++) {
            const ry = snapStrokeCoord(tblY + ri * cellH, activeDpr, 1);
            ctx.beginPath();
            ctx.moveTo(tblX, ry);
            ctx.lineTo(tblX + totalW, ry);
            ctx.stroke();
          }
          let curColX = tblX;
          for (let c = 1; c < cols; c++) {
            curColX += colWidths[c - 1];
            const rx = snapStrokeCoord(curColX, activeDpr, 1);
            ctx.beginPath();
            ctx.moveTo(rx, tblY);
            ctx.lineTo(rx, tblY + totalH);
            ctx.stroke();
          }

          if (isSelected) {
            ctx.strokeStyle = chartSettingsRef.current.bullishBodyColor || '#089981';
            ctx.lineWidth = 1.4;
            drawRoundedTablePath();
            ctx.stroke();
          }

          // Match candle theme colors subtly for semantic keywords; neutral high-contrast ink otherwise
          const tblBullCol = resolveInk(chartSettingsRef.current.bullishBodyColor || (isDarkChart ? '#2dd4bf' : '#089981'));
          const tblBearCol = resolveInk(chartSettingsRef.current.bearishBodyColor || (isDarkChart ? '#fb7185' : '#f23645'));
          const isLegacyOrange =
            typeof stroke.textColor === 'string' &&
            ['#ea580c', '#f97316', '#d97706', '#c2410c'].includes(stroke.textColor.trim().toLowerCase());
          const baseHeaderInk = !isLegacyOrange && stroke.textColor
            ? resolveInk(stroke.textColor)
            : isDarkChart ? '#f8fafc' : '#0f172a';
          const baseBodyInk = isDarkChart ? '#cbd5e1' : '#334155';

          ctx.textBaseline = 'middle';
          for (let ri = 0; ri < rows; ri++) {
            const r = visibleRowIndices[ri];
            const isHeader = ri === 0 && rows > 1;
            ctx.font = `${stroke.textItalic ? 'italic ' : ''}${isHeader || stroke.textBold ? '700' : '500'} ${fz}px "Plus Jakarta Sans", sans-serif`;
            let colStart = tblX;
            for (let c = 0; c < cols; c++) {
              const cw = colWidths[c];
              const cellTxt = (annCfg.tableCells[r * rawCols + c] || '').trim();
              if (cellTxt) {
                const lowerCell = cellTxt.toLowerCase();
                const hasBullHint = /\b(bull|bullish|buy|long|demand|uptrend|support|sup)\b/.test(lowerCell);
                const hasBearHint = /\b(bear|bearish|sell|short|supply|downtrend|resistance|res)\b/.test(lowerCell);
                ctx.fillStyle =
                  hasBullHint && !hasBearHint
                    ? tblBullCol
                    : hasBearHint && !hasBullHint
                      ? tblBearCol
                      : isHeader
                        ? baseHeaderInk
                        : baseBodyInk;
                const align = annCfg.tableAlign || (c === 0 ? 'left' : 'left');
                ctx.textAlign = align;
                const tx =
                  align === 'left'
                    ? colStart + 6
                    : align === 'right'
                      ? colStart + cw - 6
                      : colStart + cw / 2;
                ctx.fillText(cellTxt, tx, tblY + ri * cellH + cellH / 2, cw - 8);
              }
              colStart += cw;
            }
          }
          ctx.restore();
          ctx.restore();
          return;
        }

        if (toolId === 'image_stamp') {
          const hasBox = screenPoints.length >= 2;
          const p1 = hasBox ? screenPoints[1] : null;
          const url = annCfg.imageDataUrl;
          let img: HTMLImageElement | undefined;

          if (url) {
            img = annotationImageCacheRef.current.get(url);
            if (!img) {
              img = new Image();
              img.onload = () => schedulePenCanvasRender();
              img.src = url;
              annotationImageCacheRef.current.set(url, img);
            }
          }

          let boxX: number;
          let boxY: number;
          let boxW: number;
          let boxH: number;

          if (hasBox && p1) {
            const minX = Math.min(pt.x, p1.x);
            const maxX = Math.max(pt.x, p1.x);
            const minY = Math.min(pt.y, p1.y);
            const maxY = Math.max(pt.y, p1.y);
            boxX = minX;
            boxY = minY;
            boxW = Math.max(2, maxX - minX);
            boxH = Math.max(2, maxY - minY);
          } else {
            const targetW = Math.max(48, Math.min(480, annCfg.imageWidthPx || 160));
            const hasLoadedImg = Boolean(img && img.complete && img.naturalWidth > 0);
            const ratio = hasLoadedImg && img ? img.naturalHeight / img.naturalWidth : 0.65;
            const drawH = hasLoadedImg ? Math.max(32, Math.round(targetW * ratio)) : Math.round(targetW * 0.65);
            boxX = url ? pt.x - targetW / 2 : pt.x - 46;
            boxY = url ? pt.y - drawH / 2 : pt.y - 28;
            boxW = url ? targetW : 92;
            boxH = url ? drawH : 56;

            // Auto-migrate legacy 1-point image_stamp strokes to 2-point chart-anchored boxes
            const isCommittedStroke =
              stroke.id !== currentPenStrokeRef.current?.id &&
              penStrokesRef.current.some((s) => s.id === stroke.id && s.points.length === 1);
            if (
              isCommittedStroke &&
              !upgradedLegacyImageIdsRef.current.has(stroke.id) &&
              candlesRef.current.length > 0 &&
              chartRef.current &&
              mainSeriesRef.current &&
              (!url || hasLoadedImg)
            ) {
              upgradedLegacyImageIdsRef.current.add(stroke.id);
              const upgradeId = stroke.id;
              const upgradeCenterX = pt.x;
              const upgradeCenterY = pt.y;
              const upgradeW = url ? targetW : 140;
              const upgradeH = url ? drawH : 86;
              const fallbackT = rawPt?.time ?? null;
              const fallbackP = rawPt?.price ?? null;
              requestAnimationFrame(() => {
                const newPts = buildImageBoxPoints(
                  upgradeCenterX,
                  upgradeCenterY,
                  upgradeW,
                  upgradeH,
                  fallbackT,
                  fallbackP
                );
                setPenStrokes((prev) => {
                  let changed = false;
                  const next = prev.map((s) => {
                    if (s.id === upgradeId && s.points.length === 1) {
                      changed = true;
                      return { ...s, points: newPts };
                    }
                    return s;
                  });
                  if (!changed) return prev;
                  penStrokesRef.current = next;
                  persistPenStrokes(next);
                  return next;
                });
              });
            }
          }

          if (url && img && img.complete && img.naturalWidth > 0) {
            ctx.save();
            ctx.globalAlpha = Math.max(0.05, Math.min(1, annCfg.imageOpacity ?? 0.92));
            ctx.drawImage(img, boxX, boxY, boxW, boxH);
            if (isSelected) {
              ctx.globalAlpha = 1;
              ctx.strokeStyle = '#ea580c';
              ctx.lineWidth = 1.25;
              ctx.strokeRect(boxX, boxY, boxW, boxH);
            }
            ctx.restore();
            ctx.restore();
            return;
          }

          ctx.save();
          ctx.fillStyle = isDarkChart ? '#1e222d' : '#ffffff';
          ctx.strokeStyle = isSelected ? '#ea580c' : DEFAULT_DRAWING_ACCENT_COLOR;
          ctx.lineWidth = 1;
          ctx.setLineDash([4, 3]);
          traceRoundedRect(boxX, boxY, boxW, boxH, 2);
          ctx.fill();
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = DEFAULT_DRAWING_ACCENT_COLOR;
          ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('Gambar', boxX + boxW / 2, boxY + boxH / 2);
          ctx.restore();
          ctx.restore();
          return;
        }

        // 'text' & 'anchored_text'
        const rawTxt = stroke.labelText?.trim() || '';
        if (
          isAiDrawing &&
          (stroke.showLabel === false ||
            !rawTxt ||
            /^(?:teks|text|label|tulisan|catatan|komentar|placeholder)$/i.test(rawTxt))
        ) {
          ctx.restore();
          return;
        }
        const displayText = rawTxt || 'Teks';
        const fz = stroke.fontSize ?? 10;
        ctx.save();
        ctx.font = `${stroke.textItalic || !rawTxt ? 'italic ' : ''}${stroke.textBold ? '700' : '500'} ${fz}px "Plus Jakarta Sans", sans-serif`;
        const lines = wrapTextLines(displayText, Math.max(140, Math.round(chartDrawWidth * 0.68)));
        const maxLineW = Math.max(60, ...lines.map((ln) => ctx.measureText(ln).width));
        const lineH = Math.round(fz * 1.3);
        const padX = 6;
        const padY = 3;
        const boxW = maxLineW + padX * 2;
        const boxH = lines.length * lineH + padY * 2;
        const align = stroke.textHAlign || 'left';
        const boxX = align === 'center' ? cx - boxW / 2 : align === 'right' ? cx - boxW : cx;
        const boxY = cy - boxH / 2;

        if (!isAiDrawing && annCfg.textBgEnabled) {
          ctx.fillStyle = annCfg.textBgColor;
          ctx.globalAlpha = Math.max(0.05, annCfg.textBgOpacity);
          traceRoundedRect(boxX, boxY, boxW, boxH, 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        if ((!isAiDrawing && annCfg.textBorderEnabled) || isSelected) {
          ctx.strokeStyle = isSelected ? '#ea580c' : (annCfg.textBorderColor || '#e5e5e5');
          ctx.lineWidth = annCfg.textBorderEnabled ? (annCfg.textBorderWidth || 1) : 1;
          ctx.setLineDash(
            annCfg.textBorderEnabled
              ? lineStyleToDash(annCfg.textBorderStyle, annCfg.textBorderWidth || 1)
              : []
          );
          traceRoundedRect(boxX, boxY, boxW, boxH, 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        ctx.fillStyle = rawTxt ? resolveInk(stroke.textColor || activeTextColor) : '#737373';
        ctx.textAlign = align;
        ctx.textBaseline = 'middle';
        const textAnchorX =
          align === 'center'
            ? boxX + boxW / 2
            : align === 'right'
              ? boxX + boxW - padX
              : boxX + padX;
        lines.forEach((ln, idx) => {
          ctx.fillText(ln, textAnchorX, boxY + padY + (idx + 0.5) * lineH);
        });
        ctx.restore();
        ctx.restore();
        return;
      }

      // 1. Multi-point anchor preview while still placing vertices
      if (screenPoints.length < spec.minPoints) {
        if (screenPoints.length > 1) {
          ctx.beginPath();
          screenPoints.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          });
          ctx.stroke();
        }
        ctx.restore();
        return;
      }

      const p0 = screenPoints[0];
      const p1 = screenPoints[screenPoints.length - 1];

      // 2. 3-Point Pitchforks (Andrews, Schiff, Modified Schiff, Inside) & Pitchfan
      if (['pitchfork', 'schiff_pitchfork', 'modified_schiff_pitchfork', 'inside_pitchfork', 'pitchfan'].includes(toolId) && screenPoints.length >= 3) {
        const pA = screenPoints[1];
        const pB = screenPoints[2];
        const midX = (pA.x + pB.x) / 2;
        const midY = (pA.y + pB.y) / 2;

        if (toolId === 'pitchfan') {
          const pfCfg = normalizePitchforkConfig(stroke.pitchforkConfig, 'pitchfan');
          const activeLevels = pfCfg.levels.filter((l) => l.enabled).sort((a, b) => a.ratio - b.ratio);
          const halfVecX = (pB.x - pA.x) / 2;
          const halfVecY = (pB.y - pA.y) / 2;
          const extendFanRay = (tx: number, ty: number) => {
            const rdx = tx - p0.x;
            const rdy = ty - p0.y;
            if (Math.abs(rdx) > 0.5) {
              const extX = rdx >= 0 ? chartDrawWidth : 0;
              const s = (extX - p0.x) / rdx;
              return { x: extX, y: p0.y + rdy * s };
            }
            if (Math.abs(rdy) > 0.5) {
              const extY = rdy >= 0 ? chartDrawHeight : 0;
              return { x: p0.x, y: extY };
            }
            return { x: tx, y: ty };
          };

          if (pfCfg.showBackground && pfCfg.backgroundOpacity > 0 && activeLevels.length > 0) {
            const maxRatio = activeLevels[activeLevels.length - 1].ratio;
            const upEnd = extendFanRay(midX - halfVecX * maxRatio, midY - halfVecY * maxRatio);
            const dnEnd = extendFanRay(midX + halfVecX * maxRatio, midY + halfVecY * maxRatio);
            ctx.save();
            ctx.fillStyle = pfCfg.useOneColor ? pfCfg.oneColor : activeLevels[activeLevels.length - 1].color;
            ctx.globalAlpha = Math.max(0.02, Math.min(0.6, pfCfg.backgroundOpacity));
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(upEnd.x, upEnd.y);
            ctx.lineTo(dnEnd.x, dnEnd.y);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }

          // Crossbar pA <-> pB and Median ray
          const medEnd = extendFanRay(midX, midY);
          ctx.save();
          ctx.strokeStyle = pfCfg.useOneColor ? pfCfg.oneColor : pfCfg.medianColor;
          ctx.lineWidth = snapLineWidth(pfCfg.medianWidth, activeDpr).width;
          ctx.setLineDash(lineStyleToDash(pfCfg.medianLineStyle, pfCfg.medianWidth));
          ctx.beginPath();
          ctx.moveTo(pA.x, pA.y);
          ctx.lineTo(pB.x, pB.y);
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(medEnd.x, medEnd.y);
          ctx.stroke();
          ctx.restore();

          // Symmetrical fan rays
          activeLevels.forEach((lvl) => {
            const col = pfCfg.useOneColor ? pfCfg.oneColor : lvl.color;
            ctx.save();
            ctx.strokeStyle = col;
            ctx.lineWidth = snapLineWidth(lvl.width, activeDpr).width;
            ctx.setLineDash(lineStyleToDash(lvl.lineStyle, lvl.width));
            [-1, 1].forEach((side) => {
              const rayEnd = extendFanRay(midX + halfVecX * lvl.ratio * side, midY + halfVecY * lvl.ratio * side);
              ctx.beginPath();
              ctx.moveTo(p0.x, p0.y);
              ctx.lineTo(rayEnd.x, rayEnd.y);
              ctx.stroke();
            });
            ctx.restore();
          });

          ctx.restore();
          return;
        }

        const pCfg = normalizePitchforkConfig(stroke.pitchforkConfig, toolId);
        const isInside = pCfg.styleType === 'inside';
        let originX = p0.x;
        let originY = p0.y;
        if (pCfg.styleType === 'schiff') {
          originY = (p0.y + pA.y) / 2;
        } else if (pCfg.styleType === 'modified_schiff' || isInside) {
          originX = (p0.x + pA.x) / 2;
          originY = (p0.y + pA.y) / 2;
        }

        const targetX = isInside ? pB.x : midX;
        const targetY = isInside ? pB.y : midY;
        const dx = targetX - originX;
        const dy = targetY - originY;
        const dirSign = dx >= 0 ? 1 : -1;
        const fwdX = dirSign >= 0 ? chartDrawWidth : 0;
        const bwdX = dirSign >= 0 ? 0 : chartDrawWidth;
        const slope = Math.abs(dx) > 0.5 ? dy / dx : 0;

        const medAnchorX = isInside ? midX : originX;
        const medAnchorY = isInside ? midY : originY;
        const medStartX = pCfg.extendLines ? bwdX : medAnchorX;
        const medStartY = medAnchorY + slope * (medStartX - medAnchorX);
        const medEndX = fwdX;
        const medEndY = medAnchorY + slope * (medEndX - medAnchorX);

        const halfVecX = (pB.x - pA.x) / 2;
        const halfVecY = (pB.y - pA.y) / 2;

        // Enabled levels sorted ascending for symmetrical banded shading
        const activeLevels = pCfg.levels
          .filter((l) => l.enabled)
          .sort((a, b) => a.ratio - b.ratio);

        if (pCfg.showBackground && pCfg.backgroundOpacity > 0 && activeLevels.length > 0) {
          const fillAlpha = Math.max(0.02, Math.min(0.65, pCfg.backgroundOpacity));
          for (let i = 0; i < activeLevels.length; i++) {
            const prevRatio = i === 0 ? 0 : activeLevels[i - 1].ratio;
            const curRatio = activeLevels[i].ratio;
            const bandColor = pCfg.useOneColor ? pCfg.oneColor : activeLevels[i].color;
            [-1, 1].forEach((side) => {
              const aX0 = midX + halfVecX * prevRatio * side;
              const aY0 = midY + halfVecY * prevRatio * side;
              const aX1 = midX + halfVecX * curRatio * side;
              const aY1 = midY + halfVecY * curRatio * side;

              const sX0 = pCfg.extendLines ? bwdX : prevRatio === 0 ? medStartX : aX0;
              const sY0 = aY0 + slope * (sX0 - aX0);
              const eX0 = fwdX;
              const eY0 = aY0 + slope * (eX0 - aX0);

              const sX1 = pCfg.extendLines ? bwdX : aX1;
              const sY1 = aY1 + slope * (sX1 - aX1);
              const eX1 = fwdX;
              const eY1 = aY1 + slope * (eX1 - aX1);

              ctx.save();
              ctx.fillStyle = bandColor;
              ctx.globalAlpha = fillAlpha;
              ctx.beginPath();
              ctx.moveTo(sX0, sY0);
              ctx.lineTo(eX0, eY0);
              ctx.lineTo(eX1, eY1);
              ctx.lineTo(sX1, sY1);
              ctx.closePath();
              ctx.fill();
              ctx.restore();
            });
          }
        }

        // Anchor structure connectors (crossbar pA <-> pB + Schiff/Inside legs)
        ctx.save();
        ctx.strokeStyle = pCfg.useOneColor ? pCfg.oneColor : pCfg.medianColor;
        ctx.lineWidth = snapLineWidth(pCfg.medianWidth, activeDpr).width;
        ctx.setLineDash(lineStyleToDash(pCfg.medianLineStyle, pCfg.medianWidth));
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pB.x, pB.y);
        if (isInside) {
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(pA.x, pA.y);
          ctx.moveTo(originX, originY);
          ctx.lineTo(pB.x, pB.y);
        } else if (pCfg.styleType === 'schiff' || pCfg.styleType === 'modified_schiff') {
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(originX, originY);
        }
        ctx.stroke();

        // Median line
        ctx.beginPath();
        ctx.moveTo(medStartX, medStartY);
        ctx.lineTo(medEndX, medEndY);
        ctx.stroke();
        ctx.restore();

        // Symmetrical parallel tines for each enabled level
        activeLevels.forEach((lvl) => {
          const col = pCfg.useOneColor ? pCfg.oneColor : lvl.color;
          ctx.save();
          ctx.strokeStyle = col;
          ctx.lineWidth = snapLineWidth(lvl.width, activeDpr).width;
          ctx.setLineDash(lineStyleToDash(lvl.lineStyle, lvl.width));

          [-1, 1].forEach((side) => {
            const anchorX = midX + halfVecX * lvl.ratio * side;
            const anchorY = midY + halfVecY * lvl.ratio * side;
            const sX = pCfg.extendLines ? bwdX : anchorX;
            const sY = anchorY + slope * (sX - anchorX);
            const eX = fwdX;
            const eY = anchorY + slope * (eX - anchorX);
            ctx.beginPath();
            ctx.moveTo(sX, sY);
            ctx.lineTo(eX, eY);
            ctx.stroke();
          });

          ctx.restore();
        });

        ctx.restore();
        return;
      }

      // 3. 3-Point Channels & Fib Channel
      if (['parallel_channel', 'disjoint_channel', 'flat_top_bottom', 'fib_channel'].includes(toolId) && screenPoints.length >= 3) {
        const pBase0 = screenPoints[0];
        const pBase1 = screenPoints[1];
        const pWidth = screenPoints[2];
        const dx = pBase1.x - pBase0.x;
        const dy = pBase1.y - pBase0.y;
        const offY = pWidth.y - pBase0.y;
        const offX = 0;

        let xL = pBase0.x;
        let yL0 = pBase0.y;
        let xR = pBase1.x;
        let yR0 = pBase1.y;
        if ((stroke.extendLeft || stroke.extendRight) && Math.abs(dx) > 0.5) {
          const slope = dy / dx;
          if (dx >= 0) {
            if (stroke.extendLeft) {
              xL = Math.min(pBase0.x, 0);
              yL0 = pBase0.y + slope * (xL - pBase0.x);
            }
            if (stroke.extendRight) {
              xR = Math.max(pBase1.x, chartDrawWidth);
              yR0 = pBase0.y + slope * (xR - pBase0.x);
            }
          } else {
            if (stroke.extendLeft) {
              xR = Math.min(pBase1.x, 0);
              yR0 = pBase0.y + slope * (xR - pBase0.x);
            }
            if (stroke.extendRight) {
              xL = Math.max(pBase0.x, chartDrawWidth);
              yL0 = pBase0.y + slope * (xL - pBase0.x);
            }
          }
        }

        let yL1 = yL0 + offY;
        let yR1 = yR0 + offY;
        if (toolId === 'flat_top_bottom') {
          yL1 = pWidth.y;
          yR1 = pWidth.y;
        } else if (toolId === 'disjoint_channel') {
          const t2 = Math.abs(dx) > 1 ? Math.max(0, Math.min(1, (pWidth.x - pBase0.x) / dx)) : 0.5;
          const yL1Base = pWidth.y + t2 * dy;
          const oppSlope = Math.abs(dx) > 0.5 ? -dy / dx : 0;
          yL1 = yL1Base + oppSlope * (xL - pBase0.x);
          yR1 = yL1Base + oppSlope * (xR - pBase0.x);
        }

        if (toolId === 'parallel_channel') {
          const chCfg = normalizeChannelConfig(stroke.channelConfig);
          ctx.save();
          if (chCfg.showBackground && chCfg.backgroundOpacity > 0) {
            ctx.fillStyle = chCfg.backgroundColor || stroke.fillColor || stroke.color;
            ctx.globalAlpha = Math.max(0.02, Math.min(0.85, chCfg.backgroundOpacity));
            ctx.beginPath();
            ctx.moveTo(xL, yL0);
            ctx.lineTo(xR, yR0);
            ctx.lineTo(xR, yR1);
            ctx.lineTo(xL, yL1);
            ctx.closePath();
            ctx.fill();
            ctx.globalAlpha = 1;
          }

          const chTextStr = stroke.labelText?.trim() || '';
          const chFz = stroke.fontSize ?? 12;
          const chFontStr = `${stroke.textItalic ? 'italic ' : ''}${stroke.textBold ? '700' : '500'} ${chFz}px "Plus Jakarta Sans", sans-serif`;
          const chHAlign: CanvasTextAlign =
            stroke.textHAlign === 'left' ? 'left' : stroke.textHAlign === 'right' ? 'right' : 'center';
          const chVAlign = stroke.textVAlign || 'middle';
          const chBaseline: CanvasTextBaseline =
            chVAlign === 'top' ? 'top' : chVAlign === 'bottom' ? 'bottom' : 'middle';
          const yBaseMid = (pBase0.y + pBase1.y) / 2;
          const yOppMid = yBaseMid + offY;
          const chCx =
            chHAlign === 'left'
              ? Math.min(pBase0.x, pBase1.x) + 8
              : chHAlign === 'right'
                ? Math.max(pBase0.x, pBase1.x) - 8
                : (pBase0.x + pBase1.x) / 2;
          const chCy =
            chVAlign === 'top'
              ? Math.min(yBaseMid, yOppMid) + 6
              : chVAlign === 'bottom'
                ? Math.max(yBaseMid, yOppMid) - 6
                : (yBaseMid + yOppMid) / 2;
          const chSnapX = snapTextCoord(chCx, activeDpr);
          const chSnapY = snapTextCoord(chCy, activeDpr);
          const chCutout = chTextStr
            ? measureLabelCutout(chTextStr, chFontStr, chSnapX, chSnapY, chHAlign, chBaseline, chFz, 6, 4)
            : null;

          chCfg.levels.forEach((lvl) => {
            if (!lvl.fixed && !lvl.enabled) return;
            const yStart = yL0 + (yL1 - yL0) * lvl.ratio;
            const yEnd = yR0 + (yR1 - yR0) * lvl.ratio;
            ctx.save();
            if (chCutout) {
              applyTextCutoutClip([chCutout]);
            }
            ctx.strokeStyle = lvl.color || stroke.color;
            ctx.lineWidth = snapLineWidth(lvl.width || 1, activeDpr).width;
            ctx.setLineDash(lineStyleToDash(lvl.lineStyle, lvl.width || 1));
            ctx.beginPath();
            ctx.moveTo(xL, yStart);
            ctx.lineTo(xR, yEnd);
            ctx.stroke();
            ctx.restore();
          });

          if (chTextStr) {
            ctx.font = chFontStr;
            ctx.fillStyle = stroke.textColor || stroke.color;
            ctx.textAlign = chHAlign;
            ctx.textBaseline = chBaseline;
            ctx.fillText(chTextStr, chSnapX, chSnapY);
          }

          ctx.restore();
          ctx.restore();
          return;
        }

        if (toolId === 'fib_channel') {
          const fcCfg = normalizeFibConfig(stroke.fibConfig || penFibConfig);
          const baseDy = yL1 - yL0;
          const levelWidth = typeof fcCfg.lineWidth === 'number' ? fcCfg.lineWidth : stroke.width;
          const fcDash = lineStyleToDash(fcCfg.lineStyle || stroke.lineStyle || 'SOLID', levelWidth);
          const fcLw = levelWidth < 1 ? snapHairlineWidth(levelWidth, activeDpr) : snapLineWidth(levelWidth, activeDpr);
          const p0Price = stroke.points[0]?.price;
          const p2Price = stroke.points[2]?.price;
          const hasChPrices = typeof p0Price === 'number' && typeof p2Price === 'number';

          const computedChLevels = fcCfg.levels
            .filter((lvl) => lvl.enabled)
            .map((lvl) => ({
              lvl,
              yL: yL0 + baseDy * lvl.ratio,
              yR: yR0 + baseDy * lvl.ratio,
              lvlPrice: hasChPrices ? p0Price! + (p2Price! - p0Price!) * lvl.ratio : null,
              color: fcCfg.useOneColor ? resolveInk(fcCfg.oneColor || stroke.color || DEFAULT_DRAWING_ACCENT_COLOR) : resolveInk(lvl.color || stroke.color),
            }))
            .sort((a, b) => a.lvl.ratio - b.lvl.ratio);

          const chBgAlpha = typeof fcCfg.backgroundOpacity === 'number' ? fcCfg.backgroundOpacity : 0.08;
          if (fcCfg.showBackground !== false && chBgAlpha > 0 && computedChLevels.length >= 2) {
            ctx.save();
            for (let i = 0; i < computedChLevels.length - 1; i++) {
              const a = computedChLevels[i];
              const b = computedChLevels[i + 1];
              ctx.fillStyle = b.color;
              ctx.globalAlpha = Math.min(0.45, Math.max(0.02, chBgAlpha * 0.35));
              ctx.beginPath();
              ctx.moveTo(xL, a.yL);
              ctx.lineTo(xR, a.yR);
              ctx.lineTo(xR, b.yR);
              ctx.lineTo(xL, b.yL);
              ctx.closePath();
              ctx.fill();
            }
            ctx.restore();
          }

          const fcFontSize = fcCfg.fontSize || stroke.fontSize || 9.5;
          const labelsH = fcCfg.labelsHAlign || 'right';
          const labelsV = fcCfg.labelsVAlign || 'middle';
          const showLevels = fcCfg.showLevels !== false;
          const showPrices = fcCfg.showPrices !== false;
          const drawnChLabelYs: number[] = [];

          computedChLevels.forEach(({ lvl, yL, yR, lvlPrice, color: lvlColor }) => {
            let plannedLbl: {
              txt: string;
              tx: number;
              ty: number;
              align: CanvasTextAlign;
              baseline: CanvasTextBaseline;
              fontStr: string;
              cutout: TextCutoutRect | null;
            } | null = null;

            if (showStats && (showLevels || showPrices)) {
              const ratioText = showLevels
                ? fcCfg.levelsFormat === 'percent'
                  ? `${Number((lvl.ratio * 100).toFixed(2))}%`
                  : `${lvl.ratio}`
                : '';
              const priceText = showPrices && lvlPrice !== null ? `(${formatPrice(lvlPrice, dec)})` : '';
              const lblTxt = [ratioText, priceText].filter(Boolean).join(' ');
              if (lblTxt) {
                const minChX = Math.min(xL, xR);
                const maxChX = Math.max(xL, xR);
                const tBaseY =
                  labelsH === 'center'
                    ? (yL + yR) / 2
                    : labelsH === 'right'
                      ? (xR >= xL ? yR : yL)
                      : (xL <= xR ? yL : yR);
                const ty = labelsV === 'top' ? tBaseY - 2 : labelsV === 'bottom' ? tBaseY + 2 : tBaseY;
                if (drawnChLabelYs.every((prevY) => Math.abs(prevY - ty) >= fcFontSize + 2)) {
                  drawnChLabelYs.push(ty);
                  const fontStr = `500 ${fcFontSize}px "JetBrains Mono", monospace`;
                  const tx =
                    labelsH === 'center'
                      ? (xL + xR) / 2
                      : labelsH === 'right'
                        ? maxChX - 4
                        : minChX + 4;
                  const align: CanvasTextAlign =
                    labelsH === 'center' ? 'center' : labelsH === 'right' ? 'right' : 'left';
                  const baseline: CanvasTextBaseline =
                    labelsV === 'top' ? 'bottom' : labelsV === 'bottom' ? 'top' : 'middle';
                  const snapTx = snapTextCoord(tx, activeDpr);
                  const snapTy = snapTextCoord(ty, activeDpr);
                  plannedLbl = {
                    txt: lblTxt,
                    tx: snapTx,
                    ty: snapTy,
                    align,
                    baseline,
                    fontStr,
                    cutout: measureLabelCutout(
                      lblTxt,
                      fontStr,
                      snapTx,
                      snapTy,
                      align,
                      baseline,
                      fcFontSize,
                      5,
                      2
                    ),
                  };
                }
              }
            }

            ctx.save();
            if (plannedLbl?.cutout) {
              applyTextCutoutClip([plannedLbl.cutout]);
            }
            ctx.strokeStyle = lvlColor;
            ctx.lineWidth = fcLw.width;
            ctx.setLineDash(fcDash);
            ctx.beginPath();
            ctx.moveTo(xL, yL);
            ctx.lineTo(xR, yR);
            ctx.stroke();
            ctx.restore();

            if (plannedLbl) {
              ctx.save();
              ctx.font = plannedLbl.fontStr;
              ctx.fillStyle = lvlColor;
              ctx.textAlign = plannedLbl.align;
              ctx.textBaseline = plannedLbl.baseline;
              ctx.fillText(plannedLbl.txt, plannedLbl.tx, plannedLbl.ty);
              ctx.restore();
            }
          });

          ctx.restore();
          return;
        }

        ctx.save();
        if (activeFillAlpha > 0) {
          ctx.fillStyle = activeFillColor;
          ctx.globalAlpha = activeFillAlpha;
          ctx.beginPath();
          ctx.moveTo(xL, yL0);
          ctx.lineTo(xR, yR0);
          ctx.lineTo(xR + offX, yR1);
          ctx.lineTo(xL + offX, yL1);
          ctx.closePath();
          ctx.fill();
        }
        const dcTextStr = stroke.labelText?.trim() || '';
        const dcFz = stroke.fontSize ?? 12;
        const dcFontStr = `${stroke.textItalic ? 'italic ' : ''}${stroke.textBold ? '700' : '500'} ${dcFz}px "Plus Jakarta Sans", sans-serif`;
        const dcHAlign: CanvasTextAlign =
          stroke.textHAlign === 'left' ? 'left' : stroke.textHAlign === 'right' ? 'right' : 'center';
        const dcVAlign = stroke.textVAlign || 'middle';
        const dcBaseline: CanvasTextBaseline =
          dcVAlign === 'top' ? 'top' : dcVAlign === 'bottom' ? 'bottom' : 'middle';
        const dcTopMid = Math.min((pBase0.y + pBase1.y) / 2, (yL1 + yR1) / 2);
        const dcBotMid = Math.max((pBase0.y + pBase1.y) / 2, (yL1 + yR1) / 2);
        const dcCx =
          dcHAlign === 'left'
            ? Math.min(pBase0.x, pBase1.x) + 8
            : dcHAlign === 'right'
              ? Math.max(pBase0.x, pBase1.x) - 8
              : (pBase0.x + pBase1.x + offX) / 2;
        const dcCy =
          dcVAlign === 'top'
            ? dcTopMid + 6
            : dcVAlign === 'bottom'
              ? dcBotMid - 6
              : (dcTopMid + dcBotMid) / 2;
        const dcSnapX = snapTextCoord(dcCx, activeDpr);
        const dcSnapY = snapTextCoord(dcCy, activeDpr);
        const dcCutout = dcTextStr
          ? measureLabelCutout(dcTextStr, dcFontStr, dcSnapX, dcSnapY, dcHAlign, dcBaseline, dcFz, 6, 4)
          : null;

        ctx.globalAlpha = 1;
        ctx.save();
        if (dcCutout) {
          applyTextCutoutClip([dcCutout]);
        }
        ctx.beginPath();
        ctx.moveTo(xL, yL0);
        ctx.lineTo(xR, yR0);
        ctx.moveTo(xL + offX, yL1);
        ctx.lineTo(xR + offX, yR1);
        ctx.stroke();

        // Optional endpoint arrows for disjoint_channel / flat_top_bottom
        const drawLeftArr = Boolean(stroke.leftArrow);
        const drawRightArr = Boolean(stroke.rightArrow);
        if (drawLeftArr || drawRightArr) {
          const drawEdgeArrows = (ax0: number, ay0: number, ax1: number, ay1: number) => {
            const ang = Math.atan2(ay1 - ay0, ax1 - ax0);
            const hl = Math.max(8, stroke.width * 3.5);
            if (drawRightArr) {
              ctx.beginPath();
              ctx.moveTo(ax1, ay1);
              ctx.lineTo(ax1 - hl * Math.cos(ang - Math.PI / 6), ay1 - hl * Math.sin(ang - Math.PI / 6));
              ctx.moveTo(ax1, ay1);
              ctx.lineTo(ax1 - hl * Math.cos(ang + Math.PI / 6), ay1 - hl * Math.sin(ang + Math.PI / 6));
              ctx.stroke();
            }
            if (drawLeftArr) {
              const revAng = ang + Math.PI;
              ctx.beginPath();
              ctx.moveTo(ax0, ay0);
              ctx.lineTo(ax0 - hl * Math.cos(revAng - Math.PI / 6), ay0 - hl * Math.sin(revAng - Math.PI / 6));
              ctx.moveTo(ax0, ay0);
              ctx.lineTo(ax0 - hl * Math.cos(revAng + Math.PI / 6), ay0 - hl * Math.sin(revAng + Math.PI / 6));
              ctx.stroke();
            }
          };
          drawEdgeArrows(xL, yL0, xR, yR0);
          drawEdgeArrows(xL + offX, yL1, xR + offX, yR1);
        }
        ctx.restore();

        // Optional Price Labels (Harga) for disjoint_channel / flat_top_bottom
        if (stroke.showPriceLabels && (toolId === 'disjoint_channel' || toolId === 'flat_top_bottom')) {
          const pLblColor = stroke.priceLabelColor || stroke.color;
          const pLblSize = stroke.priceLabelFontSize ?? 12;
          ctx.font = `${stroke.priceLabelItalic ? 'italic ' : ''}${stroke.priceLabelBold ? '700' : '500'} ${pLblSize}px "JetBrains Mono", monospace`;
          ctx.fillStyle = pLblColor;
          ctx.textBaseline = 'middle';
          const pxBase0 = stroke.points[0]?.price;
          const pxBase1 = stroke.points[1]?.price;
          const pxWidth = stroke.points[2]?.price;
          if (typeof pxBase0 === 'number') {
            ctx.textAlign = 'right';
            ctx.fillText(formatPrice(pxBase0, dec), snapTextCoord(pBase0.x - 6, activeDpr), snapTextCoord(pBase0.y, activeDpr));
          }
          if (typeof pxBase1 === 'number') {
            ctx.textAlign = 'left';
            ctx.fillText(formatPrice(pxBase1, dec), snapTextCoord(pBase1.x + 6, activeDpr), snapTextCoord(pBase1.y, activeDpr));
          }
          if (typeof pxWidth === 'number') {
            ctx.textAlign = 'left';
            ctx.fillText(formatPrice(pxWidth, dec), snapTextCoord(pWidth.x + 6, activeDpr), snapTextCoord(pWidth.y, activeDpr));
          }
        }

        // Optional text label
        if (dcTextStr) {
          ctx.font = dcFontStr;
          ctx.fillStyle = stroke.textColor || stroke.color;
          ctx.textAlign = dcHAlign;
          ctx.textBaseline = dcBaseline;
          ctx.fillText(dcTextStr, dcSnapX, dcSnapY);
        }

        ctx.restore();
        ctx.restore();
        return;
      }

      if (toolId === 'triangle' && screenPoints.length >= 3) {
        const [ta, tb, tc] = screenPoints;
        const triText = stroke.labelText?.trim() || '';
        const triFont = `${textFontPrefix}${textFontSize}px "Plus Jakarta Sans", sans-serif`;
        const triCx = snapTextCoord((ta.x + tb.x + tc.x) / 3, activeDpr);
        const triCy = snapTextCoord((ta.y + tb.y + tc.y) / 3, activeDpr);
        const triCutout = triText
          ? measureLabelCutout(triText, triFont, triCx, triCy, 'center', 'middle', textFontSize, 6, 3)
          : null;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ta.x, ta.y);
        ctx.lineTo(tb.x, tb.y);
        ctx.lineTo(tc.x, tc.y);
        ctx.closePath();
        if (activeFillAlpha > 0) {
          ctx.fillStyle = activeFillColor;
          ctx.globalAlpha = activeFillAlpha;
          ctx.fill();
        }
        if (stroke.showBorder !== false && activeLineAlpha > 0) {
          ctx.save();
          if (triCutout) applyTextCutoutClip([triCutout]);
          ctx.globalAlpha = activeLineAlpha;
          ctx.stroke();
          ctx.restore();
        }
        if (triText) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = activeTextColor;
          ctx.font = triFont;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(triText, triCx, triCy);
        }
        ctx.restore();
        ctx.restore();
        return;
      }

      if (toolId === 'rotated_rectangle' && screenPoints.length >= 3) {
        const [ra, rb, rc] = screenPoints;
        const ux = rb.x - ra.x;
        const uy = rb.y - ra.y;
        const lenSq = ux * ux + uy * uy || 1;
        const t = ((rc.x - ra.x) * ux + (rc.y - ra.y) * uy) / lenSq;
        const projX = ra.x + t * ux;
        const projY = ra.y + t * uy;
        const perpX = rc.x - projX;
        const perpY = rc.y - projY;

        const rrText = stroke.labelText?.trim() || '';
        const rrFont = `${textFontPrefix}${textFontSize}px "Plus Jakarta Sans", sans-serif`;
        const rrCx = snapTextCoord((ra.x + rb.x) * 0.5 + perpX * 0.5, activeDpr);
        const rrCy = snapTextCoord((ra.y + rb.y) * 0.5 + perpY * 0.5, activeDpr);
        const rrCutout = rrText
          ? measureLabelCutout(rrText, rrFont, rrCx, rrCy, 'center', 'middle', textFontSize, 6, 3)
          : null;

        ctx.save();
        ctx.beginPath();
        ctx.moveTo(ra.x, ra.y);
        ctx.lineTo(rb.x, rb.y);
        ctx.lineTo(rb.x + perpX, rb.y + perpY);
        ctx.lineTo(ra.x + perpX, ra.y + perpY);
        ctx.closePath();
        if (activeFillAlpha > 0) {
          ctx.fillStyle = activeFillColor;
          ctx.globalAlpha = activeFillAlpha;
          ctx.fill();
        }
        if (stroke.showBorder !== false && activeLineAlpha > 0) {
          ctx.save();
          if (rrCutout) applyTextCutoutClip([rrCutout]);
          ctx.globalAlpha = activeLineAlpha;
          ctx.stroke();
          ctx.restore();
        }
        if (stroke.showMidpoint) {
          drawMidlineSegment(
            ra.x + perpX * 0.5,
            ra.y + perpY * 0.5,
            rb.x + perpX * 0.5,
            rb.y + perpY * 0.5,
            rrCutout ? [rrCutout] : undefined
          );
        }
        if (rrText) {
          ctx.globalAlpha = 1;
          ctx.fillStyle = activeTextColor;
          ctx.font = rrFont;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(rrText, rrCx, rrCy);
        }
        ctx.restore();
        ctx.restore();
        return;
      }

      if (toolId === 'double_curve' && screenPoints.length >= 3) {
        const [ca, cb, cc] = screenPoints;
        const midX = (ca.x + cc.x) / 2;
        const midY = (ca.y + cc.y) / 2;
        const invX = 2 * midX - cb.x;
        const invY = 2 * midY - cb.y;
        ctx.globalAlpha = activeLineAlpha;
        ctx.beginPath();
        ctx.moveTo(ca.x, ca.y);
        ctx.bezierCurveTo(cb.x, cb.y, invX, invY, cc.x, cc.y);
        ctx.stroke();
        ctx.restore();
        return;
      }

      if (toolId === 'arc' && screenPoints.length >= 3) {
        const [aa, ab, ac] = screenPoints;
        const ctrlX = 2 * ac.x - 0.5 * (aa.x + ab.x);
        const ctrlY = 2 * ac.y - 0.5 * (aa.y + ab.y);
        ctx.save();
        if (activeFillAlpha > 0) {
          ctx.fillStyle = activeFillColor;
          ctx.globalAlpha = activeFillAlpha;
          ctx.beginPath();
          ctx.moveTo(aa.x, aa.y);
          ctx.quadraticCurveTo(ctrlX, ctrlY, ab.x, ab.y);
          ctx.closePath();
          ctx.fill();
        }
        if (stroke.showBorder !== false && activeLineAlpha > 0) {
          ctx.globalAlpha = activeLineAlpha;
          ctx.beginPath();
          ctx.moveTo(aa.x, aa.y);
          ctx.quadraticCurveTo(ctrlX, ctrlY, ab.x, ab.y);
          ctx.stroke();
        }
        ctx.restore();
        ctx.restore();
        return;
      }

      if (toolId === 'projection' && screenPoints.length >= 3) {
        const secCfg = normalizeSectorConfig(stroke.sectorConfig);
        const [pa, pb, pc] = screenPoints;
        const r = Math.max(18, Math.hypot(pb.x - pa.x, pb.y - pa.y), Math.hypot(pc.x - pa.x, pc.y - pa.y));
        const a1 = Math.atan2(pb.y - pa.y, pb.x - pa.x);
        const a2 = Math.atan2(pc.y - pa.y, pc.x - pa.x);
        let diff = a2 - a1;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const midAng = a1 + diff * 0.5;
        const endAng = a1 + diff;
        const ccw = diff < 0;

        ctx.save();
        if (secCfg.fill1Opacity > 0) {
          ctx.fillStyle = secCfg.fill1Color;
          ctx.globalAlpha = secCfg.fill1Opacity;
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.arc(pa.x, pa.y, r, a1, midAng, ccw);
          ctx.closePath();
          ctx.fill();
        }
        if (secCfg.fill2Opacity > 0) {
          ctx.fillStyle = secCfg.fill2Color;
          ctx.globalAlpha = secCfg.fill2Opacity;
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.arc(pa.x, pa.y, r, midAng, endAng, ccw);
          ctx.closePath();
          ctx.fill();
        }

        if (activeLineAlpha > 0) {
          ctx.globalAlpha = activeLineAlpha;
          ctx.strokeStyle = stroke.color;
          ctx.lineWidth = strokeLw.width;
          ctx.setLineDash(strokeDash);
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.arc(pa.x, pa.y, r, a1, endAng, ccw);
          ctx.closePath();
          ctx.stroke();

          ctx.globalAlpha = 0.65 * activeLineAlpha;
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pa.x + Math.cos(midAng) * r, pa.y + Math.sin(midAng) * r);
          ctx.stroke();
        }
        ctx.restore();
        ctx.restore();
        return;
      }

      if (toolId === 'fib_wedge' && screenPoints.length >= 3) {
        const fwCfg = normalizeFibGeoShapeConfig(stroke.fibGeoShapeConfig, 'fib_wedge');
        const [va, vb, vc] = screenPoints;
        const rMax = Math.max(12, Math.hypot(vb.x - va.x, vb.y - va.y), Math.hypot(vc.x - va.x, vc.y - va.y));
        const ang1 = Math.atan2(vb.y - va.y, vb.x - va.x);
        const ang2 = Math.atan2(vc.y - va.y, vc.x - va.x);
        let diff = ang2 - ang1;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        const endAng = ang1 + diff;
        const ccw = diff < 0;
        const activeLevels = fwCfg.levels.filter((l) => l.enabled).sort((a, b) => a.ratio - b.ratio);

        if (fwCfg.showBackground && fwCfg.backgroundOpacity > 0 && activeLevels.length > 0) {
          ctx.save();
          let prevR = 0;
          activeLevels.forEach((lvl) => {
            const nextR = rMax * lvl.ratio;
            if (nextR > prevR + 0.5) {
              const col = fwCfg.useOneColor ? fwCfg.oneColor : lvl.color;
              ctx.fillStyle = col;
              ctx.globalAlpha = Math.max(0.02, Math.min(0.6, fwCfg.backgroundOpacity * 0.45));
              ctx.beginPath();
              if (prevR <= 0.5) {
                ctx.moveTo(va.x, va.y);
                ctx.arc(va.x, va.y, nextR, ang1, endAng, ccw);
                ctx.closePath();
              } else {
                ctx.arc(va.x, va.y, nextR, ang1, endAng, ccw);
                ctx.arc(va.x, va.y, prevR, endAng, ang1, !ccw);
                ctx.closePath();
              }
              ctx.fill();
            }
            prevR = nextR;
          });
          ctx.restore();
        }

        if (fwCfg.trendLineEnabled) {
          ctx.save();
          ctx.strokeStyle = fwCfg.trendLineColor;
          ctx.lineWidth = snapLineWidth(fwCfg.trendLineWidth, activeDpr).width;
          ctx.setLineDash(lineStyleToDash(fwCfg.trendLineStyle, fwCfg.trendLineWidth));
          ctx.beginPath();
          ctx.moveTo(va.x, va.y);
          ctx.lineTo(vb.x, vb.y);
          ctx.moveTo(va.x, va.y);
          ctx.lineTo(vc.x, vc.y);
          ctx.stroke();
          ctx.restore();
        }

        const midAng = ang1 + diff * 0.5;
        activeLevels.forEach((lvl) => {
          const col = fwCfg.useOneColor ? fwCfg.oneColor : lvl.color;
          const r = rMax * lvl.ratio;
          ctx.save();
          ctx.strokeStyle = col;
          ctx.lineWidth = snapLineWidth(lvl.width, activeDpr).width;
          ctx.setLineDash(lineStyleToDash(lvl.lineStyle, lvl.width));
          ctx.beginPath();
          ctx.arc(va.x, va.y, r, ang1, endAng, ccw);
          ctx.stroke();
          if (showStats && fwCfg.showLevels) {
            ctx.fillStyle = col;
            ctx.font = 'bold 9px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
              `${lvl.ratio}`,
              snapTextCoord(va.x + Math.cos(midAng) * r, activeDpr),
              snapTextCoord(va.y + Math.sin(midAng) * r - 7, activeDpr)
            );
          }
          ctx.restore();
        });
        ctx.restore();
        return;
      }

      if (toolId === 'fib_trend_time' && screenPoints.length >= 3) {
        const ftCfg = normalizeFibTimeConfig(stroke.fibTimeConfig, 'fib_trend_time');
        const [ta, tb, tc] = screenPoints;
        const baseDx = Math.max(8, Math.abs(tb.x - ta.x));
        const dir = tb.x >= ta.x ? 1 : -1;

        if (ftCfg.trendLineEnabled) {
          ctx.save();
          ctx.strokeStyle = ftCfg.trendLineColor;
          ctx.lineWidth = snapLineWidth(ftCfg.trendLineWidth, activeDpr).width;
          ctx.setLineDash(lineStyleToDash(ftCfg.trendLineStyle, ftCfg.trendLineWidth));
          ctx.beginPath();
          ctx.moveTo(ta.x, ta.y);
          ctx.lineTo(tb.x, tb.y);
          ctx.lineTo(tc.x, tc.y);
          ctx.stroke();
          ctx.restore();
        }

        const activeLevels = ftCfg.levels
          .filter((l) => l.enabled)
          .map((lvl) => {
            const lw = snapLineWidth(lvl.width, activeDpr);
            return {
              lvl,
              lw,
              xPos: snapStrokeCoord(tc.x + dir * baseDx * lvl.ratio, activeDpr, lw.physicalPx),
              color: ftCfg.useOneColor ? ftCfg.oneColor : lvl.color,
            };
          })
          .sort((a, b) => a.xPos - b.xPos);

        if (ftCfg.showBackground && ftCfg.backgroundOpacity > 0 && activeLevels.length >= 2) {
          ctx.save();
          for (let i = 0; i < activeLevels.length - 1; i++) {
            const a = activeLevels[i];
            const b = activeLevels[i + 1];
            const x1 = Math.max(0, Math.min(chartDrawWidth, a.xPos));
            const x2 = Math.max(0, Math.min(chartDrawWidth, b.xPos));
            if (x2 - x1 > 0.5) {
              ctx.fillStyle = b.color;
              ctx.globalAlpha = Math.max(0.02, Math.min(0.5, ftCfg.backgroundOpacity * 0.4));
              ctx.fillRect(x1, 0, x2 - x1, chartDrawHeight);
            }
          }
          ctx.restore();
        }

        activeLevels.forEach(({ lvl, lw, xPos, color }) => {
          if (xPos < 0 || xPos > chartDrawWidth) return;
          ctx.save();
          ctx.strokeStyle = color;
          ctx.lineWidth = lw.width;
          ctx.setLineDash(lineStyleToDash(lvl.lineStyle, lvl.width));
          ctx.beginPath();
          ctx.moveTo(xPos, 0);
          ctx.lineTo(xPos, chartDrawHeight);
          ctx.stroke();
          if (showStats && ftCfg.showLabels) {
            ctx.fillStyle = color;
            ctx.font = 'bold 9px "JetBrains Mono", monospace';
            const hAlign = ftCfg.labelsHAlign || 'right';
            const vAlign = ftCfg.labelsVAlign || 'bottom';
            ctx.textAlign = hAlign === 'left' ? 'right' : hAlign === 'center' ? 'center' : 'left';
            ctx.textBaseline = vAlign === 'top' ? 'top' : vAlign === 'middle' ? 'middle' : 'bottom';
            const lx = hAlign === 'left' ? xPos - 4 : hAlign === 'center' ? xPos : xPos + 4;
            const ly = vAlign === 'top' ? 12 : vAlign === 'middle' ? chartDrawHeight / 2 : chartDrawHeight - 12;
            ctx.fillText(`${lvl.ratio}`, snapTextCoord(lx, activeDpr), snapTextCoord(ly, activeDpr));
          }
          ctx.restore();
        });
        ctx.restore();
        return;
      }

      // 4. Harmonic & Elliott Wave Multi-Point Patterns (4–7 real placed points!)
      if (
        ['xabcd', 'cypher', 'head_shoulders', 'abcd', 'triangle_pattern', 'three_drives', 'elliott_impulse', 'elliott_correction', 'elliott_triangle', 'elliott_double_combo', 'elliott_triple_combo'].includes(toolId)
      ) {
        const isElliott = toolId.startsWith('elliott_');
        const labels = spec.pointLabels || screenPoints.map((_, i) => String(i + 1));

        if (isElliott) {
          const eCfg = normalizeElliottWaveConfig(stroke.elliottConfig);
          if (eCfg.showWave && screenPoints.length >= 2) {
            ctx.save();
            ctx.strokeStyle = stroke.color;
            ctx.lineWidth = strokeLw.width;
            ctx.setLineDash(lineStyleToDash(stroke.lineStyle, stroke.width));
            ctx.beginPath();
            screenPoints.forEach((pt, idx) => {
              if (idx === 0) ctx.moveTo(pt.x, pt.y);
              else ctx.lineTo(pt.x, pt.y);
            });
            ctx.stroke();
            ctx.restore();
          }

          ctx.save();
          ctx.fillStyle = resolveInk(stroke.color);
          ctx.font = 'bold 9.5px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          screenPoints.forEach((pt, idx) => {
            const prevPt = idx > 0 ? screenPoints[idx - 1] : null;
            const nextPt = idx < screenPoints.length - 1 ? screenPoints[idx + 1] : null;
            const isAbove =
              (prevPt && nextPt && pt.y <= prevPt.y && pt.y <= nextPt.y) ||
              (!prevPt && nextPt && pt.y <= nextPt.y) ||
              (prevPt && !nextPt && pt.y <= prevPt.y);
            const yOff = isAbove ? -8 : 11;
            ctx.textBaseline = 'middle';
            const displayLabel = formatElliottWaveLabel(labels[idx] || String(idx), eCfg.degree);
            ctx.fillText(displayLabel, snapTextCoord(pt.x, activeDpr), snapTextCoord(pt.y + yOff, activeDpr));
          });
          ctx.restore();
          ctx.restore();
          return;
        }

        // Harmonic & Chart Patterns (xabcd, cypher, head_shoulders, abcd, triangle_pattern, three_drives)
        const pCfg = normalizeHarmonicPatternConfig(stroke.patternConfig, toolId);
        if (spec.supportsFill && activeFillAlpha > 0 && screenPoints.length >= 3) {
          ctx.save();
          ctx.fillStyle = activeFillColor;
          ctx.globalAlpha = activeFillAlpha;
          if (toolId === 'head_shoulders') {
            if (screenPoints.length >= 3) {
              ctx.beginPath();
              ctx.moveTo(screenPoints[0].x, screenPoints[0].y);
              ctx.lineTo(screenPoints[1].x, screenPoints[1].y);
              ctx.lineTo(screenPoints[2].x, screenPoints[2].y);
              ctx.closePath();
              ctx.fill();
            }
            if (screenPoints.length >= 5) {
              ctx.beginPath();
              ctx.moveTo(screenPoints[2].x, screenPoints[2].y);
              ctx.lineTo(screenPoints[3].x, screenPoints[3].y);
              ctx.lineTo(screenPoints[4].x, screenPoints[4].y);
              ctx.closePath();
              ctx.fill();
            }
            if (screenPoints.length >= 7) {
              ctx.beginPath();
              ctx.moveTo(screenPoints[4].x, screenPoints[4].y);
              ctx.lineTo(screenPoints[5].x, screenPoints[5].y);
              ctx.lineTo(screenPoints[6].x, screenPoints[6].y);
              ctx.closePath();
              ctx.fill();
            }
          } else if (toolId === 'triangle_pattern') {
            ctx.beginPath();
            ctx.moveTo(screenPoints[0].x, screenPoints[0].y);
            ctx.lineTo(screenPoints[1].x, screenPoints[1].y);
            ctx.lineTo(screenPoints[2].x, screenPoints[2].y);
            ctx.closePath();
            ctx.fill();
            if (screenPoints.length >= 4) {
              ctx.beginPath();
              ctx.moveTo(screenPoints[1].x, screenPoints[1].y);
              ctx.lineTo(screenPoints[2].x, screenPoints[2].y);
              ctx.lineTo(screenPoints[3].x, screenPoints[3].y);
              ctx.closePath();
              ctx.fill();
            }
          } else {
            ctx.beginPath();
            ctx.moveTo(screenPoints[0].x, screenPoints[0].y);
            ctx.lineTo(screenPoints[1].x, screenPoints[1].y);
            ctx.lineTo(screenPoints[2].x, screenPoints[2].y);
            ctx.closePath();
            ctx.fill();
            if (screenPoints.length >= 5) {
              ctx.beginPath();
              ctx.moveTo(screenPoints[2].x, screenPoints[2].y);
              ctx.lineTo(screenPoints[3].x, screenPoints[3].y);
              ctx.lineTo(screenPoints[4].x, screenPoints[4].y);
              ctx.closePath();
              ctx.fill();
            }
          }
          ctx.restore();
        }

        // Main boundary polyline
        ctx.save();
        if (activeLineAlpha > 0) {
          ctx.globalAlpha = activeLineAlpha;
          ctx.strokeStyle = stroke.color;
          ctx.lineWidth = strokeLw.width;
          ctx.setLineDash(lineStyleToDash(stroke.lineStyle, stroke.width));
          ctx.beginPath();
          screenPoints.forEach((pt, idx) => {
            if (idx === 0) ctx.moveTo(pt.x, pt.y);
            else ctx.lineTo(pt.x, pt.y);
          });
          ctx.stroke();
        }

        // Dashed harmonic diagonals / trend boundaries / neckline
        const innerAlpha = typeof pCfg.innerLineOpacity === 'number' ? pCfg.innerLineOpacity : 1;
        if (pCfg.showInnerLines !== false && innerAlpha > 0) {
          const innerW = pCfg.innerLineWidth ?? 1;
          ctx.globalAlpha = innerAlpha;
          ctx.strokeStyle = resolveInk(pCfg.innerLineColor || stroke.color);
          ctx.lineWidth = snapLineWidth(innerW, activeDpr).width;
          ctx.setLineDash(lineStyleToDash(pCfg.innerLineStyle ?? 'DASHED', innerW));
          if ((toolId === 'xabcd' || toolId === 'cypher') && screenPoints.length >= 3) {
            const pairs: Array<[number, number]> = [
              [0, 2],
              [1, 3],
              [2, 4],
              [0, 4],
            ];
            pairs.forEach(([a, b]) => {
              if (screenPoints[a] && screenPoints[b]) {
                ctx.beginPath();
                ctx.moveTo(screenPoints[a].x, screenPoints[a].y);
                ctx.lineTo(screenPoints[b].x, screenPoints[b].y);
                ctx.stroke();
              }
            });
          } else if (toolId === 'triangle_pattern' && screenPoints.length >= 3) {
            if (screenPoints[0] && screenPoints[2]) {
              ctx.beginPath();
              ctx.moveTo(screenPoints[0].x, screenPoints[0].y);
              ctx.lineTo(screenPoints[2].x, screenPoints[2].y);
              ctx.stroke();
            }
            if (screenPoints[1] && screenPoints[3]) {
              ctx.beginPath();
              ctx.moveTo(screenPoints[1].x, screenPoints[1].y);
              ctx.lineTo(screenPoints[3].x, screenPoints[3].y);
              ctx.stroke();
            }
          } else if (toolId === 'head_shoulders' && screenPoints.length >= 5) {
            ctx.beginPath();
            ctx.moveTo(screenPoints[2].x, screenPoints[2].y);
            ctx.lineTo(screenPoints[4].x, screenPoints[4].y);
            ctx.stroke();
          }
        }
        ctx.restore();

        // Vertex dots + colored pill labels
        const labelFont = `${pCfg.italic ? 'italic ' : ''}${pCfg.bold ? 'bold ' : '600 '}${pCfg.fontSize}px "Plus Jakarta Sans", sans-serif`;
        ctx.save();
        ctx.font = labelFont;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        screenPoints.forEach((pt, idx) => {
          ctx.fillStyle = stroke.color;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 3, 0, Math.PI * 2);
          ctx.fill();

          const lbl = labels[idx] || '';
          if (lbl) {
            const prevPt = idx > 0 ? screenPoints[idx - 1] : null;
            const nextPt = idx < screenPoints.length - 1 ? screenPoints[idx + 1] : null;
            const isAbove =
              (prevPt && nextPt && pt.y <= prevPt.y && pt.y <= nextPt.y) ||
              (!prevPt && nextPt && pt.y <= nextPt.y) ||
              (prevPt && !nextPt && pt.y <= prevPt.y);
            const metrics = ctx.measureText(lbl);
            const padX = Math.max(3, Math.round(pCfg.fontSize * 0.35));
            const pillW = Math.max(pCfg.fontSize + 4, metrics.width + padX * 2);
            const pillH = Math.max(12, pCfg.fontSize + 4);
            const cy = isAbove ? pt.y - pillH * 0.75 : pt.y + pillH * 0.75;
            const px = pt.x - pillW / 2;
            const py = cy - pillH / 2;
            ctx.fillStyle = stroke.color;
            ctx.beginPath();
            if (typeof ctx.roundRect === 'function') {
              ctx.roundRect(px, py, pillW, pillH, 2);
            } else {
              ctx.rect(px, py, pillW, pillH);
            }
            ctx.fill();
            ctx.fillStyle = pCfg.labelColor;
            ctx.fillText(lbl, snapTextCoord(pt.x, activeDpr), snapTextCoord(cy, activeDpr));
          }
        });
        ctx.restore();
        ctx.restore();
        return;
      }

      // 5. Geometric & Range Boxes
      if (stroke.type === 'box' && toolId !== 'fib_extension' && toolId !== 'projection') {
        const minX = Math.min(p0.x, p1.x);
        const maxX = Math.max(p0.x, p1.x);
        const minY = Math.min(p0.y, p1.y);
        const maxY = Math.max(p0.y, p1.y);
        const boxW = Math.max(1, maxX - minX);
        const boxH = Math.max(1, maxY - minY);
        const crispBox = snapFillRect(minX, minY, boxW, boxH, activeDpr);
        const sbX1 = snapStrokeCoord(minX, activeDpr, strokeLw.physicalPx);
        const sbY1 = snapStrokeCoord(minY, activeDpr, strokeLw.physicalPx);
        const sbX2 = snapStrokeCoord(minX + boxW, activeDpr, strokeLw.physicalPx);
        const sbY2 = snapStrokeCoord(minY + boxH, activeDpr, strokeLw.physicalPx);
        const strokeBox = {
          x: sbX1,
          y: sbY1,
          w: Math.max(1, sbX2 - sbX1),
          h: Math.max(1, sbY2 - sbY1),
        };

        if (toolId === 'circle' || toolId === 'ellipse') {
          const rx = toolId === 'circle' ? Math.max(6, Math.hypot(p1.x - p0.x, p1.y - p0.y)) : Math.max(6, boxW / 2);
          const ry = toolId === 'circle' ? rx : Math.max(6, boxH / 2);
          const centerX = toolId === 'circle' ? p0.x : (minX + maxX) / 2;
          const centerY = toolId === 'circle' ? p0.y : (minY + maxY) / 2;
          const ceText = stroke.labelText?.trim() || '';
          const ceFont = `${textFontPrefix}${textFontSize}px "Plus Jakarta Sans", sans-serif`;
          const ceSnapX = snapTextCoord(centerX, activeDpr);
          const ceSnapY = snapTextCoord(centerY, activeDpr);
          const ceCutout = ceText
            ? measureLabelCutout(ceText, ceFont, ceSnapX, ceSnapY, 'center', 'middle', textFontSize, 6, 3)
            : null;

          ctx.save();
          ctx.beginPath();
          ctx.ellipse(centerX, centerY, rx, ry, 0, 0, Math.PI * 2);
          if (activeFillAlpha > 0) {
            ctx.fillStyle = activeFillColor;
            ctx.globalAlpha = activeFillAlpha;
            ctx.fill();
          }
          if (stroke.showBorder !== false && activeLineAlpha > 0) {
            ctx.save();
            if (ceCutout && ry < textFontSize + 10) applyTextCutoutClip([ceCutout]);
            ctx.globalAlpha = activeLineAlpha;
            ctx.stroke();
            ctx.restore();
          }
          if (ceText) {
            ctx.globalAlpha = 1;
            ctx.fillStyle = activeTextColor;
            ctx.font = ceFont;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(ceText, ceSnapX, ceSnapY);
          }
          ctx.restore();
          ctx.restore();
          return;
        }

        if (toolId === 'gann_box') {
          const gbCfg = normalizeGannBoxConfig(stroke.gannBoxConfig);
          if (gbCfg.showBackground && gbCfg.backgroundOpacity > 0) {
            ctx.save();
            ctx.fillStyle = gbCfg.useOneColor ? gbCfg.oneColor : stroke.fillColor || DEFAULT_DRAWING_ACCENT_COLOR;
            ctx.globalAlpha = Math.max(0.02, Math.min(0.45, gbCfg.backgroundOpacity * 0.4));
            ctx.fillRect(crispBox.x, crispBox.y, crispBox.w, crispBox.h);
            ctx.restore();
          }

          gbCfg.priceLevels.forEach((lvl) => {
            if (!lvl.enabled) return;
            const col = gbCfg.useOneColor ? gbCfg.oneColor : lvl.color;
            const yPos = gbCfg.reverse
              ? strokeBox.y + strokeBox.h * (1 - lvl.ratio)
              : strokeBox.y + strokeBox.h * lvl.ratio;
            ctx.save();
            ctx.strokeStyle = col;
            ctx.lineWidth = snapHairlineWidth(1, activeDpr).width;
            ctx.beginPath();
            ctx.moveTo(strokeBox.x, yPos);
            ctx.lineTo(strokeBox.x + strokeBox.w, yPos);
            ctx.stroke();
            if (showStats) {
              ctx.fillStyle = col;
              ctx.font = '600 9px "JetBrains Mono", monospace';
              ctx.textBaseline = 'middle';
              if (gbCfg.leftLabels) {
                ctx.textAlign = 'right';
                ctx.fillText(`${lvl.ratio}`, snapTextCoord(strokeBox.x - 4, activeDpr), snapTextCoord(yPos, activeDpr));
              }
              if (gbCfg.rightLabels) {
                ctx.textAlign = 'left';
                ctx.fillText(`${lvl.ratio}`, snapTextCoord(strokeBox.x + strokeBox.w + 4, activeDpr), snapTextCoord(yPos, activeDpr));
              }
            }
            ctx.restore();
          });

          gbCfg.timeLevels.forEach((lvl) => {
            if (!lvl.enabled) return;
            const col = gbCfg.useOneColor ? gbCfg.oneColor : lvl.color;
            const xPos = strokeBox.x + strokeBox.w * lvl.ratio;
            ctx.save();
            ctx.strokeStyle = col;
            ctx.lineWidth = snapHairlineWidth(1, activeDpr).width;
            ctx.beginPath();
            ctx.moveTo(xPos, strokeBox.y);
            ctx.lineTo(xPos, strokeBox.y + strokeBox.h);
            ctx.stroke();
            if (showStats) {
              ctx.fillStyle = col;
              ctx.font = '600 9px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              if (gbCfg.topLabels) {
                ctx.textBaseline = 'bottom';
                ctx.fillText(`${lvl.ratio}`, snapTextCoord(xPos, activeDpr), snapTextCoord(strokeBox.y - 3, activeDpr));
              }
              if (gbCfg.bottomLabels) {
                ctx.textBaseline = 'top';
                ctx.fillText(`${lvl.ratio}`, snapTextCoord(xPos, activeDpr), snapTextCoord(strokeBox.y + strokeBox.h + 3, activeDpr));
              }
            }
            ctx.restore();
          });

          if (gbCfg.showAngles) {
            ctx.save();
            ctx.strokeStyle = gbCfg.useOneColor ? gbCfg.oneColor : gbCfg.anglesColor;
            ctx.lineWidth = snapHairlineWidth(1, activeDpr).width;
            ctx.beginPath();
            ctx.moveTo(strokeBox.x, strokeBox.y);
            ctx.lineTo(strokeBox.x + strokeBox.w, strokeBox.y + strokeBox.h);
            ctx.moveTo(strokeBox.x, strokeBox.y + strokeBox.h);
            ctx.lineTo(strokeBox.x + strokeBox.w, strokeBox.y);
            ctx.moveTo(strokeBox.x, strokeBox.y);
            ctx.lineTo(strokeBox.x + strokeBox.w * 0.5, strokeBox.y + strokeBox.h);
            ctx.moveTo(strokeBox.x, strokeBox.y + strokeBox.h);
            ctx.lineTo(strokeBox.x + strokeBox.w * 0.5, strokeBox.y);
            ctx.stroke();
            ctx.restore();
          }
          ctx.restore();
          return;
        }

        if (toolId === 'gann_square' || toolId === 'gann_square_fixed') {
          const gsCfg = normalizeGannSquareConfig(stroke.gannSquareConfig);
          if (gsCfg.showBackground && gsCfg.backgroundOpacity > 0) {
            ctx.save();
            ctx.fillStyle = gsCfg.useOneColor ? gsCfg.oneColor : stroke.fillColor || DEFAULT_DRAWING_ACCENT_COLOR;
            ctx.globalAlpha = Math.max(0.02, Math.min(0.45, gsCfg.backgroundOpacity * 0.4));
            ctx.fillRect(crispBox.x, crispBox.y, crispBox.w, crispBox.h);
            ctx.restore();
          }

          const enabledLevels = gsCfg.levels.filter((l) => l.enabled);
          const maxRatio = Math.max(1, ...enabledLevels.map((l) => l.ratio));
          enabledLevels.forEach((lvl) => {
            const frac = Math.min(1, Math.max(0, lvl.ratio / maxRatio));
            const col = gsCfg.useOneColor ? gsCfg.oneColor : lvl.color;
            const yPos = gsCfg.reverse
              ? strokeBox.y + strokeBox.h * frac
              : strokeBox.y + strokeBox.h * (1 - frac);
            const xPos = strokeBox.x + strokeBox.w * frac;
            ctx.save();
            ctx.strokeStyle = col;
            ctx.lineWidth = snapLineWidth(lvl.width, activeDpr).width;
            ctx.setLineDash(lineStyleToDash(lvl.lineStyle, lvl.width));
            ctx.beginPath();
            ctx.moveTo(strokeBox.x, yPos);
            ctx.lineTo(strokeBox.x + strokeBox.w, yPos);
            ctx.moveTo(xPos, strokeBox.y);
            ctx.lineTo(xPos, strokeBox.y + strokeBox.h);
            ctx.stroke();
            ctx.restore();
          });

          const fanOriginY = gsCfg.reverse ? strokeBox.y : strokeBox.y + strokeBox.h;
          const fanDirY = gsCfg.reverse ? 1 : -1;
          gsCfg.fans.forEach((fan) => {
            if (!fan.enabled) return;
            const col = gsCfg.useOneColor ? gsCfg.oneColor : fan.color;
            const xEnd = strokeBox.x + strokeBox.w * (fan.ratio > 1 ? 1 / fan.ratio : 1);
            const yEnd = fanOriginY + fanDirY * strokeBox.h * (fan.ratio > 1 ? 1 : fan.ratio);
            ctx.save();
            ctx.strokeStyle = col;
            ctx.lineWidth = snapLineWidth(fan.width, activeDpr).width;
            ctx.setLineDash(lineStyleToDash(fan.lineStyle, fan.width));
            ctx.beginPath();
            ctx.moveTo(strokeBox.x, fanOriginY);
            ctx.lineTo(xEnd, yEnd);
            ctx.stroke();
            ctx.restore();
          });

          ctx.save();
          ctx.beginPath();
          ctx.rect(strokeBox.x, strokeBox.y, strokeBox.w, strokeBox.h);
          ctx.clip();
          gsCfg.arcs.forEach((arcItem) => {
            if (!arcItem.enabled) return;
            const col = gsCfg.useOneColor ? gsCfg.oneColor : arcItem.color;
            const scale = Math.max(0.1, arcItem.ratio / maxRatio);
            const rx = strokeBox.w * scale;
            const ry = strokeBox.h * scale;
            ctx.save();
            ctx.strokeStyle = col;
            ctx.lineWidth = snapLineWidth(arcItem.width, activeDpr).width;
            ctx.setLineDash(lineStyleToDash(arcItem.lineStyle, arcItem.width));
            ctx.beginPath();
            ctx.ellipse(
              strokeBox.x,
              fanOriginY,
              rx,
              ry,
              0,
              gsCfg.reverse ? 0 : -Math.PI / 2,
              gsCfg.reverse ? Math.PI / 2 : 0
            );
            ctx.stroke();
            ctx.restore();
          });
          ctx.restore();

          if (showStats && gsCfg.showRangesAndRatios) {
            const pt0 = stroke.points[0];
            const pt1 = stroke.points[stroke.points.length - 1];
            const priceDiff =
              typeof pt0?.price === 'number' && typeof pt1?.price === 'number'
                ? Math.abs(pt1.price - pt0.price)
                : 0;
            const gran = granularityRef.current > 0 ? granularityRef.current : 60;
            const barsCount =
              typeof pt0?.time === 'number' && typeof pt1?.time === 'number'
                ? Math.max(1, Math.round(Math.abs(pt1.time - pt0.time) / gran))
                : 1;
            const ratioVal = gsCfg.priceBarRatio ?? (barsCount > 0 ? priceDiff / barsCount : 0);
            const fz = gsCfg.fontSize || 9.5;
            const infoTxt = `${formatPrice(priceDiff, dec)} / ${barsCount} bar (${ratioVal.toFixed(2)})`;
            ctx.save();
            ctx.fillStyle = gsCfg.useOneColor ? gsCfg.oneColor : stroke.color;
            ctx.font = `${gsCfg.italic ? 'italic ' : ''}${gsCfg.bold ? '700' : '500'} ${fz}px "JetBrains Mono", monospace`;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'top';
            ctx.fillText(infoTxt, snapTextCoord(strokeBox.x, activeDpr), snapTextCoord(strokeBox.y + strokeBox.h + 4, activeDpr));
            ctx.restore();
          }

          ctx.restore();
          return;
        }

        if (toolId === 'price_range' || toolId === 'date_range' || toolId === 'date_price_range') {
          const rCfg = normalizeRangeToolConfig(stroke.rangeConfig);
          const sItems = resolveStrokeStatsItems(stroke);
          const extLeft = Boolean(stroke.extendLeft);
          const extRight = Boolean(stroke.extendRight);

          let drawX = crispBox.x;
          let drawW = crispBox.w;
          let drawY = crispBox.y;
          let drawH = crispBox.h;
          if (toolId === 'price_range') {
            if (extLeft && drawX > 0) {
              drawW += drawX;
              drawX = 0;
            }
            if (extRight) {
              drawW = Math.max(drawW, chartDrawWidth - drawX);
            }
          } else if (toolId === 'date_range') {
            if (extLeft && drawY > 0) {
              drawH += drawY;
              drawY = 0;
            }
            if (extRight) {
              drawH = Math.max(drawH, chartDrawHeight - drawY);
            }
          }

          if (activeFillAlpha > 0) {
            ctx.fillStyle = activeFillColor;
            ctx.globalAlpha = activeFillAlpha;
            ctx.fillRect(drawX, drawY, drawW, drawH);
          }

          ctx.globalAlpha = 0.95;
          if (toolId === 'date_price_range') {
            if (rCfg.showBorder) {
              const bLw = rCfg.borderWidth < 1 ? snapHairlineWidth(rCfg.borderWidth, activeDpr) : snapLineWidth(rCfg.borderWidth, activeDpr);
              ctx.save();
              ctx.strokeStyle = rCfg.borderColor;
              ctx.lineWidth = bLw.width;
              ctx.setLineDash(lineStyleToDash(rCfg.borderLineStyle, rCfg.borderWidth));
              ctx.strokeRect(strokeBox.x, strokeBox.y, strokeBox.w, strokeBox.h);
              ctx.restore();
            }
            // Cross lines inside date_price_range
            ctx.strokeStyle = stroke.color;
            ctx.lineWidth = strokeLw.width;
            ctx.setLineDash(strokeDash);
            ctx.beginPath();
            ctx.moveTo(drawX, p0.y);
            ctx.lineTo(drawX + drawW, p0.y);
            ctx.moveTo(p0.x, drawY);
            ctx.lineTo(p0.x, drawY + drawH);
            ctx.stroke();
          } else if (toolId === 'price_range') {
            ctx.strokeStyle = stroke.color;
            ctx.lineWidth = strokeLw.width;
            ctx.setLineDash(strokeDash);
            ctx.beginPath();
            ctx.moveTo(drawX, drawY);
            ctx.lineTo(drawX + drawW, drawY);
            ctx.moveTo(drawX, drawY + drawH);
            ctx.lineTo(drawX + drawW, drawY + drawH);
            const midX = crispBox.x + crispBox.w / 2;
            ctx.moveTo(midX, p0.y);
            ctx.lineTo(midX, p1.y);
            ctx.stroke();
            drawArrowHead(midX, p0.y, midX, p1.y);
          } else {
            ctx.strokeStyle = stroke.color;
            ctx.lineWidth = strokeLw.width;
            ctx.setLineDash(strokeDash);
            ctx.beginPath();
            ctx.moveTo(drawX, drawY);
            ctx.lineTo(drawX, drawY + drawH);
            ctx.moveTo(drawX + drawW, drawY);
            ctx.lineTo(drawX + drawW, drawY + drawH);
            const midY = crispBox.y + crispBox.h / 2;
            ctx.moveTo(p0.x, midY);
            ctx.lineTo(p1.x, midY);
            ctx.stroke();
            drawArrowHead(p0.x, midY, p1.x, midY);
          }

          const pt0 = stroke.points[0];
          const pt1 = stroke.points[stroke.points.length - 1];
          const diffPrice =
            typeof pt0?.price === 'number' && typeof pt1?.price === 'number'
              ? pt1.price - pt0.price
              : null;
          const pct = diffPrice !== null && pt0.price ? (diffPrice / pt0.price) * 100 : null;
          const refRulerPrice =
            typeof pt0?.price === 'number' && pt0.price > 0
              ? pt0.price
              : typeof pt1?.price === 'number' && pt1.price > 0
                ? pt1.price
                : undefined;
          const rulerPipInfo = getSymbolPipInfo(
            dec,
            symbolInfoRef.current.id,
            symbolInfoRef.current.category,
            refRulerPrice
          );
          const pipsVal = diffPrice !== null ? Math.round(diffPrice * rulerPipInfo.pipMultiplier * 10) / 10 : null;
          const gran = granularityRef.current > 0 ? granularityRef.current : 60;
          const dtSec =
            typeof pt0?.time === 'number' && typeof pt1?.time === 'number'
              ? Math.abs(pt1.time - pt0.time)
              : null;
          const barsCount = dtSec !== null ? Math.max(1, Math.round(dtSec / gran)) : null;

          const lines: string[] = [];
          if (stroke.labelText && stroke.labelText.trim()) {
            lines.push(stroke.labelText.trim());
          }
          const line1Parts: string[] = [];
          if (sItems.priceRange && diffPrice !== null && (toolId === 'price_range' || toolId === 'date_price_range')) {
            line1Parts.push(`${diffPrice >= 0 ? '+' : ''}${formatPrice(diffPrice, dec)}`);
          }
          if (sItems.percentChange && pct !== null && (toolId === 'price_range' || toolId === 'date_price_range')) {
            line1Parts.push(`(${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`);
          }
          if (sItems.pipsChange && pipsVal !== null && (toolId === 'price_range' || toolId === 'date_price_range')) {
            line1Parts.push(`${pipsVal} ${rulerPipInfo.pipLabel}`);
          }
          if (line1Parts.length > 0) lines.push(line1Parts.join(' '));

          const line2Parts: string[] = [];
          if (sItems.barsRange && barsCount !== null && (toolId === 'date_range' || toolId === 'date_price_range')) {
            line2Parts.push(`${barsCount} bar`);
          }
          if (sItems.dateTimeRange && dtSec !== null && (toolId === 'date_range' || toolId === 'date_price_range')) {
            const hrs = Math.floor(dtSec / 3600);
            const days = Math.floor(hrs / 24);
            const mins = Math.floor((dtSec % 3600) / 60);
            line2Parts.push(days > 0 ? `${days}h ${hrs % 24}j` : `${hrs}j ${mins}m`);
          }
          if (line2Parts.length > 0) lines.push(line2Parts.join(', '));

          if (sItems.volume && (toolId === 'date_range' || toolId === 'date_price_range')) {
            const tMin = Math.min(pt0?.time ?? 0, pt1?.time ?? 0);
            const tMax = Math.max(pt0?.time ?? 0, pt1?.time ?? 0);
            const activeCandles = sanitizedCandlesRef.current.length > 0 ? sanitizedCandlesRef.current : candlesRef.current;
            const volSum = activeCandles
              .filter((c) => c.time >= tMin && c.time <= tMax)
              .reduce((s, c) => s + (c.volume && c.volume > 0 ? c.volume : Math.abs(c.high - c.low) * 100), 0);
            lines.push(`Vol ${volSum >= 1000 ? `${(volSum / 1000).toFixed(1)}K` : Math.round(volSum)}`);
          }

          if (lines.length > 0) {
            const lblFs = Math.max(8, Math.min(18, stroke.priceLabelFontSize || stroke.fontSize || 9.5));
            ctx.save();
            ctx.setLineDash([]);
            ctx.font = `600 ${lblFs}px "JetBrains Mono", monospace`;
            const maxTw = Math.max(...lines.map((l) => ctx.measureText(l).width));
            const padX = 6;
            const lineH = lblFs + 3;
            const bw = maxTw + padX * 2;
            const bh = lines.length * lineH + 5;
            const bx = crispBox.x + crispBox.w / 2 - bw / 2;
            const by =
              toolId === 'price_range'
                ? p1.y >= p0.y
                  ? crispBox.y + crispBox.h + 4
                  : crispBox.y - bh - 4
                : crispBox.y + crispBox.h + 4;

            if (rCfg.labelBgEnabled && rCfg.labelBgOpacity > 0) {
              ctx.fillStyle = rCfg.labelBgColor;
              ctx.globalAlpha = rCfg.labelBgOpacity;
              ctx.fillRect(bx, by, bw, bh);
            }
            ctx.globalAlpha = 1;
            ctx.fillStyle = stroke.priceLabelColor || stroke.textColor || '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'top';
            lines.forEach((line, idx) => {
              ctx.fillText(line, bx + bw / 2, by + 3 + idx * lineH);
            });
            ctx.restore();
          }
          ctx.restore();
          return;
        }

        if (toolId === 'fixed_range_vp') {
          const rawVp = stroke.volumeProfileConfig;
          const vpCfg = normalizeVolumeProfileConfig(rawVp, 'fixed_range_vp');
          const pt0 = stroke.points[0];
          const pt1 = stroke.points[stroke.points.length - 1];
          const tMin = Math.min(pt0.time ?? 0, pt1.time ?? 0);
          const tMax = Math.max(pt0.time ?? 0, pt1.time ?? 0);
          const activeCandles =
            sanitizedCandlesRef.current.length > 0 ? sanitizedCandlesRef.current : candlesRef.current;
          const inRange = activeCandles.filter(
            (c) => c.time >= tMin && (vpCfg.extendRight ? true : c.time <= tMax)
          );

          const vpTheme = resolveThemeVolumeProfileColors(
            chartSettingsRef.current,
            isDarkChart,
            smcSettingsRef.current,
            false
          );

          const hasCustomBoxColor = Boolean(
            rawVp?.histogramBoxColor &&
              rawVp.histogramBoxColor.toLowerCase() !== '#64748b' &&
              rawVp.histogramBoxColor.toLowerCase() !== DEFAULT_DRAWING_ACCENT_COLOR
          );
          const hasCustomBoxOpacity =
            typeof rawVp?.histogramBoxOpacity === 'number' &&
            Math.abs(rawVp.histogramBoxOpacity - 0.05) > 0.001 &&
            Math.abs(rawVp.histogramBoxOpacity - 0.075) > 0.001;
          const hasCustomUpColor = Boolean(
            rawVp?.upVolumeColor && rawVp.upVolumeColor.toLowerCase() !== '#089981'
          );
          const hasCustomDownColor = Boolean(
            rawVp?.downVolumeColor && rawVp.downVolumeColor.toLowerCase() !== '#f23645'
          );
          const hasCustomPocColor = Boolean(
            rawVp?.pocColor &&
              rawVp.pocColor.toLowerCase() !== '#1e222d' &&
              rawVp.pocColor.toLowerCase() !== '#ea580c'
          );

          const buyColor = hasCustomUpColor ? vpCfg.upVolumeColor : vpTheme.buyColor;
          const sellColor = hasCustomDownColor ? vpCfg.downVolumeColor : vpTheme.sellColor;
          const boxBgColor = hasCustomBoxColor ? vpCfg.histogramBoxColor : vpTheme.boxBgColor;
          const pocColor = hasCustomPocColor ? vpCfg.pocColor : vpTheme.pocColor;
          const bgAlpha = hasCustomBoxOpacity ? vpCfg.histogramBoxOpacity : vpTheme.bgAlpha;
          const barAlpha =
            typeof rawVp?.upVolumeOpacity === 'number' &&
            Math.abs(rawVp.upVolumeOpacity - 0.35) > 0.001 &&
            Math.abs(rawVp.upVolumeOpacity - 0.42) > 0.001
              ? vpCfg.upVolumeOpacity
              : vpTheme.barAlpha;

          const drawW = vpCfg.extendRight
            ? Math.max(crispBox.w, chartDrawWidth - crispBox.x)
            : crispBox.w;
          const x1 = crispBox.x;
          const yTop = crispBox.y;
          const yBtm = crispBox.y + crispBox.h;
          const visLeft = Math.max(0, x1);
          const visRight = Math.min(chartDrawWidth, x1 + drawW);
          const visW = Math.max(0, visRight - visLeft);

          // 1. Subtle translucent background box without outer stroke border (matches Volume Transaksi)
          if (bgAlpha > 0 && drawW >= 2 && crispBox.h >= 2) {
            const bgRect = snapFillRect(x1, yTop, drawW, crispBox.h, activeDpr);
            ctx.fillStyle = hexToRgba(boxBgColor, bgAlpha);
            ctx.globalAlpha = 1;
            ctx.fillRect(bgRect.x, bgRect.y, bgRect.w, bgRect.h);
          }

          // 2. Volume distribution matching smcMtfEngine Volume Transaksi (overlap fraction + buy/sell ratio)
          const bins = Math.max(6, Math.min(64, Math.round(vpCfg.rowSize)));
          const upVols = new Array(bins).fill(0);
          const downVols = new Array(bins).fill(0);
          const totVols = new Array(bins).fill(0);
          const pLow = Math.min(pt0.price ?? 0, pt1.price ?? 0);
          const pHigh = Math.max(pt0.price ?? 0, pt1.price ?? 0);
          const priceSpan = pHigh - pLow;
          let totalBuyVol = 0;
          let totalSellVol = 0;

          if (inRange.length > 0 && priceSpan > 0) {
            const hasRealVol = inRange.some(
              (c) => typeof c.volume === 'number' && Number.isFinite(c.volume) && c.volume > 0
            );
            const step = priceSpan / bins;

            for (const c of inRange) {
              if (c.high < pLow || c.low > pHigh) continue;
              const barRange = Math.max(0, c.high - c.low);
              const effVol =
                hasRealVol && typeof c.volume === 'number' && Number.isFinite(c.volume) && c.volume > 0
                  ? c.volume
                  : Math.max(priceSpan * 0.015, barRange + Math.abs(c.close - c.open) * 0.6);

              const buyRatio =
                barRange > 1e-12
                  ? Math.max(0.08, Math.min(0.92, (c.close - c.low) / barRange))
                  : c.close >= c.open
                    ? 0.82
                    : 0.18;
              const cBuy = effVol * buyRatio;
              const cSell = effVol * (1 - buyRatio);

              if (barRange <= 1e-12) {
                const idx = Math.min(bins - 1, Math.max(0, Math.floor((c.close - pLow) / step)));
                upVols[idx] += cBuy;
                downVols[idx] += cSell;
                totVols[idx] += effVol;
                totalBuyVol += cBuy;
                totalSellVol += cSell;
              } else {
                const firstRow = Math.max(0, Math.floor((c.low - pLow) / step));
                const lastRow = Math.min(bins - 1, Math.floor((c.high - pLow) / step));
                let assignedWeight = 0;
                for (let r = firstRow; r <= lastRow; r++) {
                  const rowLow = pLow + r * step;
                  const rowHigh = r === bins - 1 ? pHigh : pLow + (r + 1) * step;
                  const ov = Math.max(0, Math.min(c.high, rowHigh) - Math.max(c.low, rowLow));
                  if (ov > 0) {
                    const frac = ov / barRange;
                    upVols[r] += cBuy * frac;
                    downVols[r] += cSell * frac;
                    totVols[r] += effVol * frac;
                    totalBuyVol += cBuy * frac;
                    totalSellVol += cSell * frac;
                    assignedWeight += frac;
                  }
                }
                if (assignedWeight <= 0) {
                  const clampedP = Math.max(pLow, Math.min(pHigh, (c.high + c.low) * 0.5));
                  const fallbackIdx = Math.min(bins - 1, Math.max(0, Math.floor((clampedP - pLow) / step)));
                  upVols[fallbackIdx] += cBuy;
                  downVols[fallbackIdx] += cSell;
                  totVols[fallbackIdx] += effVol;
                  totalBuyVol += cBuy;
                  totalSellVol += cSell;
                }
              }
            }
          }

          const totalSum = totVols.reduce((s, v) => s + v, 0);
          if (totalSum <= 0) {
            for (let i = 0; i < bins; i++) {
              const synth = Math.sin(((i + 0.5) / bins) * Math.PI) * 100;
              upVols[i] = synth * 0.54;
              downVols[i] = synth * 0.46;
              totVols[i] = synth;
              totalBuyVol += upVols[i];
              totalSellVol += downVols[i];
            }
          }

          const maxVol = Math.max(...totVols, 1e-6);
          const finalTotalSum = totVols.reduce((s, v) => s + v, 0);
          const rowH = crispBox.h / bins;
          let poc = 0;
          for (let i = 1; i < bins; i++) if (totVols[i] > totVols[poc]) poc = i;

          const targetVa = finalTotalSum * (vpCfg.valueAreaPercent / 100);
          let vaLo = poc;
          let vaHi = poc;
          let vaSum = totVols[poc];
          while (vaSum < targetVa && (vaLo > 0 || vaHi < bins - 1)) {
            const lv = vaLo > 0 ? totVols[vaLo - 1] : -1;
            const rv = vaHi < bins - 1 ? totVols[vaHi + 1] : -1;
            if (rv >= lv && vaHi < bins - 1) {
              vaHi++;
              vaSum += totVols[vaHi];
            } else if (vaLo > 0) {
              vaLo--;
              vaSum += totVols[vaLo];
            } else break;
          }

          // 3. Pixel-snapped Horizontal Stacked Buy (left) + Sell (right) Bars
          const maxHistWidth = Math.max(
            4,
            Math.min(drawW - 2, Math.min(drawW * (vpCfg.widthPercent / 100), 168))
          );
          const gap = rowH >= 3.5 ? 0.75 : rowH >= 2 ? 0.35 : 0;

          if (drawW >= 8 && rowH > 0.3) {
            ctx.globalAlpha = 1;
            for (let i = 0; i < bins; i++) {
              if (totVols[i] <= 0) continue;
              const rowTop = yTop + (bins - 1 - i) * rowH;
              const drawTop = rowTop + gap * 0.5;
              const drawH = Math.max(0.8, rowH - gap);

              if (vpCfg.showProfile) {
                const totalBarW = (totVols[i] / maxVol) * maxHistWidth;
                if (totalBarW >= 0.6) {
                  if (vpCfg.volumeType === 'up_down') {
                    const buyFrac = upVols[i] / totVols[i];
                    const buyW = totalBarW * buyFrac;
                    const sellW = Math.max(0, totalBarW - buyW);
                    const startX = vpCfg.placement === 'right' ? x1 + drawW - totalBarW : x1;
                    if (buyW >= 0.4) {
                      const buyRect = snapFillRect(startX, drawTop, buyW, drawH, activeDpr);
                      ctx.fillStyle = hexToRgba(buyColor, barAlpha);
                      ctx.fillRect(buyRect.x, buyRect.y, buyRect.w, buyRect.h);
                    }
                    if (sellW >= 0.4) {
                      const sellRect = snapFillRect(startX + buyW, drawTop, sellW, drawH, activeDpr);
                      ctx.fillStyle = hexToRgba(sellColor, barAlpha);
                      ctx.fillRect(sellRect.x, sellRect.y, sellRect.w, sellRect.h);
                    }
                  } else {
                    const startX = vpCfg.placement === 'right' ? x1 + drawW - totalBarW : x1;
                    const isBullDom = upVols[i] >= downVols[i];
                    const singleColor =
                      vpCfg.volumeType === 'delta' ? (isBullDom ? buyColor : sellColor) : buyColor;
                    const barRect = snapFillRect(startX, drawTop, totalBarW, drawH, activeDpr);
                    ctx.fillStyle = hexToRgba(singleColor, barAlpha);
                    ctx.fillRect(barRect.x, barRect.y, barRect.w, barRect.h);
                  }
                }
              }

              if (vpCfg.showValues && rowH >= 10) {
                ctx.save();
                ctx.globalAlpha = 0.9;
                ctx.fillStyle = vpCfg.valuesColor;
                ctx.font = '8.5px "JetBrains Mono", monospace';
                ctx.textBaseline = 'middle';
                ctx.textAlign = 'left';
                const vx = vpCfg.placement === 'right' ? x1 + drawW - 32 : x1 + 4;
                ctx.fillText(Math.round(totVols[i]).toString(), vx, rowTop + rowH / 2);
                ctx.restore();
              }
            }
          }

          const drawFrvpLine = (yVal: number, color: string, width: number, style: PenLineStyle) => {
            ctx.save();
            const fLw = width < 1 ? snapHairlineWidth(width, activeDpr) : snapLineWidth(width, activeDpr);
            const crispLineY = snapStrokeCoord(yVal, activeDpr, fLw.physicalPx);
            ctx.globalAlpha = 0.94;
            ctx.strokeStyle = color;
            ctx.lineWidth = fLw.width;
            ctx.lineCap = 'butt';
            ctx.setLineDash(lineStyleToDash(style, width));
            ctx.beginPath();
            ctx.moveTo(snapTextCoord(x1, activeDpr), crispLineY);
            ctx.lineTo(snapTextCoord(x1 + drawW, activeDpr), crispLineY);
            ctx.stroke();
            ctx.restore();
            return crispLineY;
          };

          // 4. Optional VAH/VAL/Dev lines
          if (vpCfg.showVah) drawFrvpLine(yTop + (bins - 1 - vaHi) * rowH, vpCfg.vahColor, vpCfg.vahWidth, vpCfg.vahStyle);
          if (vpCfg.showVal) drawFrvpLine(yTop + (bins - 1 - vaLo) * rowH + rowH, vpCfg.valColor, vpCfg.valWidth, vpCfg.valStyle);
          if (vpCfg.showDevPoc) drawFrvpLine(yTop + (bins - 1 - poc) * rowH + rowH * 0.25, vpCfg.devPocColor, vpCfg.devPocWidth, vpCfg.devPocStyle);
          if (vpCfg.showDevVa) drawFrvpLine(yTop + (bins - 1 - vaHi) * rowH + rowH * 0.25, vpCfg.devVaColor, vpCfg.devVaWidth, vpCfg.devVaStyle);

          // 5. Thick POC Horizontal Line + POC Label (matches Volume Transaksi)
          let crispPocY: number | null = null;
          let pocLabelTop = Infinity;
          let pocLabelBtm = -Infinity;
          let pocLabelLeft = Infinity;
          let pocLabelRight = -Infinity;
          const vpFontSize = 10;

          if (vpCfg.showPoc) {
            const rawPocY = yTop + (bins - 1 - poc) * rowH + rowH / 2;
            crispPocY = drawFrvpLine(rawPocY, pocColor, vpCfg.pocWidth || 2.1, vpCfg.pocStyle);

            if (visW >= 34) {
              ctx.save();
              ctx.font = `bold ${vpFontSize}px "JetBrains Mono", monospace`;
              const pocLabel = 'POC';
              const tw = ctx.measureText(pocLabel).width;
              if (visW >= tw + 14) {
                const labelRight = visRight - 4;
                const labelLeft = labelRight - tw;
                const preferAbove = crispPocY - yTop >= vpFontSize + 5;
                const pocLabelY = preferAbove ? crispPocY - 3 : crispPocY + 3;
                const pocBase: CanvasTextBaseline = preferAbove ? 'bottom' : 'top';
                pocLabelLeft = labelLeft - 2;
                pocLabelRight = labelRight + 2;
                pocLabelTop = preferAbove ? crispPocY - 3 - vpFontSize : crispPocY + 2;
                pocLabelBtm = preferAbove ? crispPocY - 2 : crispPocY + 3 + vpFontSize;

                ctx.globalAlpha = 0.95;
                ctx.textAlign = 'right';
                ctx.textBaseline = pocBase;
                ctx.fillStyle = pocColor;
                ctx.fillText(
                  pocLabel,
                  snapTextCoord(labelRight, activeDpr),
                  snapTextCoord(pocLabelY, activeDpr)
                );
              }
              ctx.restore();
            }
          }

          // 6. Buyer & Seller Percentage Summary inside Box (top-right / bottom-right fallback)
          const totalBuySell = totalBuyVol + totalSellVol;
          if (totalBuySell > 0 && drawW >= 44 && crispBox.h >= 16 && visW >= 42) {
            const buyPct = Math.round((totalBuyVol / totalBuySell) * 100);
            const sellPct = Math.max(0, 100 - buyPct);

            ctx.save();
            ctx.font = `bold ${vpFontSize}px "JetBrains Mono", monospace`;
            const candidatesPairs = [
              { buyText: `Buyer ${buyPct}%`, sepText: ' · ', sellText: `Seller ${sellPct}%` },
              { buyText: `Buy ${buyPct}%`, sepText: ' · ', sellText: `Sell ${sellPct}%` },
              { buyText: `B ${buyPct}%`, sepText: ' ', sellText: `S ${sellPct}%` },
            ];
            const measurePair = (p: { buyText: string; sepText: string; sellText: string }) =>
              ctx.measureText(p.buyText).width +
              ctx.measureText(p.sepText).width +
              ctx.measureText(p.sellText).width;

            const maxAvailW = visW - 10;
            let chosenPair: { buyText: string; sepText: string; sellText: string } | null = null;
            let pairW = 0;
            for (const cand of candidatesPairs) {
              const w = measurePair(cand);
              if (w <= maxAvailW) {
                chosenPair = cand;
                pairW = w;
                break;
              }
            }

            if (chosenPair) {
              const rightAnchor = visRight - 5;
              const leftBound = rightAnchor - pairW;
              const topCandY = yTop + 4;
              const btmCandY = yBtm - 4;
              const posCandidates = [
                { y: topCandY, base: 'top' as CanvasTextBaseline, top: topCandY - 1, btm: topCandY + vpFontSize + 2 },
                { y: btmCandY, base: 'bottom' as CanvasTextBaseline, top: btmCandY - vpFontSize - 2, btm: btmCandY + 1 },
                { y: topCandY + vpFontSize + 5, base: 'top' as CanvasTextBaseline, top: topCandY + vpFontSize + 4, btm: topCandY + vpFontSize * 2 + 7 },
                { y: btmCandY - vpFontSize - 5, base: 'bottom' as CanvasTextBaseline, top: btmCandY - vpFontSize * 2 - 7, btm: btmCandY - vpFontSize - 4 },
              ];

              const overlapsPocLabel = (top: number, btm: number) =>
                !(rightAnchor + 3 < pocLabelLeft || leftBound - 3 > pocLabelRight || btm < pocLabelTop || top > pocLabelBtm);

              const validCand =
                posCandidates.find((c) => {
                  if (c.top < yTop || c.btm > yBtm) return false;
                  if (crispPocY !== null && crispPocY >= c.top - 2 && crispPocY <= c.btm + 2) return false;
                  if (overlapsPocLabel(c.top, c.btm)) return false;
                  return true;
                }) || (yBtm - yTop >= vpFontSize + 6 ? posCandidates[0] : null);

              if (validCand) {
                const buyW = ctx.measureText(chosenPair.buyText).width;
                const sepW = ctx.measureText(chosenPair.sepText).width;
                const startX = rightAnchor - pairW;
                const textY = snapTextCoord(validCand.y, activeDpr);

                ctx.textAlign = 'left';
                ctx.textBaseline = validCand.base;
                ctx.globalAlpha = 0.96;

                ctx.fillStyle = hasCustomUpColor ? buyColor : vpTheme.buyTextColor;
                ctx.fillText(chosenPair.buyText, snapTextCoord(startX, activeDpr), textY);

                ctx.fillStyle = vpTheme.sepTextColor;
                ctx.fillText(chosenPair.sepText, snapTextCoord(startX + buyW, activeDpr), textY);

                ctx.fillStyle = hasCustomDownColor ? sellColor : vpTheme.sellTextColor;
                ctx.fillText(chosenPair.sellText, snapTextCoord(startX + buyW + sepW, activeDpr), textY);
              }
            }
            ctx.restore();
          }

          ctx.restore();
          return;
        }

        if (toolId === 'bars_pattern') {
          const bpCfg = normalizeBarsPatternConfig(stroke.barsPatternConfig);
          const pt0 = stroke.points[0];
          const pt1 = stroke.points[stroke.points.length - 1];
          const tMin = Math.min(pt0.time ?? 0, pt1.time ?? 0);
          const tMax = Math.max(pt0.time ?? 0, pt1.time ?? 0);
          const activeCandles = sanitizedCandlesRef.current.length > 0 ? sanitizedCandlesRef.current : candlesRef.current;
          let sampled = activeCandles.filter((c) => c.time >= tMin && c.time <= tMax);
          if (sampled.length < 3) {
            sampled = activeCandles.slice(-16);
          }
          if (bpCfg.mirrored) {
            sampled = [...sampled].reverse();
          }

          ctx.save();
          ctx.fillStyle = activeFillColor;
          ctx.globalAlpha = Math.max(0.05, activeFillAlpha * 0.4);
          ctx.fillRect(crispBox.x, crispBox.y, crispBox.w, crispBox.h);
          ctx.globalAlpha = 0.7;
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(strokeBox.x, strokeBox.y, strokeBox.w, strokeBox.h);
          ctx.setLineDash([]);

          if (sampled.length >= 2) {
            const basePrice = sampled[0].open || sampled[0].close || 1;
            const prices = sampled.flatMap((c) => [c.high, c.low]);
            const pMin = Math.min(...prices);
            const pMax = Math.max(...prices);
            const pSpan = Math.max(1e-6, pMax - pMin);
            const projXStart = p1.x;
            const projW = Math.max(36, Math.abs(p1.x - p0.x));
            const stepW = projW / sampled.length;
            const candleW = Math.max(2, Math.min(8, stepW * 0.65));
            const invSign = bpCfg.inverted ? -1 : 1;
            const scaleH = Math.max(30, boxH);
            const mapPriceY = (px: number) => p1.y - invSign * ((px - basePrice) / pSpan) * scaleH;

            if (bpCfg.mode.startsWith('line_')) {
              ctx.strokeStyle = stroke.color;
              ctx.lineWidth = strokeLw.width;
              ctx.globalAlpha = 0.9;
              ctx.beginPath();
              sampled.forEach((c, idx) => {
                const cx = projXStart + (idx + 0.5) * stepW;
                const val =
                  bpCfg.mode === 'line_close'
                    ? c.close
                    : bpCfg.mode === 'line_open'
                      ? c.open
                      : bpCfg.mode === 'line_high'
                        ? c.high
                        : bpCfg.mode === 'line_hl2'
                          ? (c.high + c.low) / 2
                          : c.low;
                const cy = mapPriceY(val);
                if (idx === 0) ctx.moveTo(cx, cy);
                else ctx.lineTo(cx, cy);
              });
              ctx.stroke();
            } else {
              sampled.forEach((c, idx) => {
                const cx = projXStart + (idx + 0.5) * stepW;
                if (cx < 0 || cx > chartDrawWidth) return;
                const yH = mapPriceY(c.high);
                const yL = mapPriceY(c.low);
                const yO = mapPriceY(c.open);
                const yC = mapPriceY(c.close);
                ctx.strokeStyle = stroke.color;
                ctx.fillStyle = stroke.color;
                ctx.globalAlpha = 0.78;
                ctx.beginPath();
                ctx.moveTo(cx, yH);
                ctx.lineTo(cx, yL);
                ctx.stroke();
                if (bpCfg.mode === 'bar_oc') {
                  const bodyTop = Math.min(yO, yC);
                  const bodyH = Math.max(2, Math.abs(yC - yO));
                  ctx.fillRect(cx - candleW / 2, bodyTop, candleW, bodyH);
                } else {
                  ctx.beginPath();
                  ctx.moveTo(cx - candleW * 0.45, yO);
                  ctx.lineTo(cx, yO);
                  ctx.moveTo(cx, yC);
                  ctx.lineTo(cx + candleW * 0.45, yC);
                  ctx.stroke();
                }
              });
            }
          }
          ctx.restore();
          ctx.restore();
          return;
        }

        // Standard Transparent Zone Rectangle + extend + optional text + optional center line (Garis tengah)
        const rectExtLeft = Boolean(stroke.extendLeft);
        const rectExtRight = Boolean(stroke.extendRight);
        const fillLeft = rectExtLeft ? Math.min(crispBox.x, 0) : crispBox.x;
        const fillRight = rectExtRight ? Math.max(crispBox.x + crispBox.w, chartDrawWidth) : crispBox.x + crispBox.w;
        const fillW = Math.max(1, fillRight - fillLeft);
        const sLeft = rectExtLeft ? Math.min(strokeBox.x, 0) : strokeBox.x;
        const sRight = rectExtRight ? Math.max(strokeBox.x + strokeBox.w, chartDrawWidth) : strokeBox.x + strokeBox.w;
        if (fillRight < 0 || fillLeft > chartDrawWidth) {
          ctx.restore();
          return;
        }

        const rectText = showStats && stroke.labelText ? stroke.labelText.trim() : '';
        const rectFont = `${textFontPrefix}${textFontSize}px "Plus Jakarta Sans", sans-serif`;
        const rectHAlign = stroke.textHAlign || 'left';
        const rectVAlign = stroke.textVAlign || 'top';
        const rectBaseline: CanvasTextBaseline =
          rectVAlign === 'middle' ? 'middle' : rectVAlign === 'bottom' ? 'bottom' : 'top';
        const rectTx =
          rectHAlign === 'center'
            ? (Math.max(0, fillLeft) + Math.min(chartDrawWidth, fillRight)) / 2
            : rectHAlign === 'right'
              ? fillRight - 6
              : Math.min(fillRight - 6, Math.max(fillLeft + 6, 8));
        const rectTy =
          rectVAlign === 'middle'
            ? crispBox.y + crispBox.h / 2
            : rectVAlign === 'bottom'
              ? crispBox.y + crispBox.h - 6
              : crispBox.y + 6;
        const rectCutout = rectText
          ? measureLabelCutout(
              rectText,
              rectFont,
              rectTx,
              rectTy,
              rectHAlign,
              rectBaseline,
              textFontSize,
              6,
              3
            )
          : null;

        if (activeFillAlpha > 0) {
          ctx.fillStyle = activeFillColor;
          ctx.globalAlpha = activeFillAlpha;
          ctx.fillRect(fillLeft, crispBox.y, fillW, crispBox.h);
        }
        if (stroke.showBorder !== false && activeLineAlpha > 0) {
          ctx.save();
          if (rectCutout && crispBox.h < textFontSize + 14) {
            applyTextCutoutClip([rectCutout]);
          }
          ctx.globalAlpha = activeLineAlpha;
          if (!rectExtLeft && !rectExtRight) {
            ctx.strokeRect(strokeBox.x, strokeBox.y, strokeBox.w, strokeBox.h);
          } else {
            const topY = strokeBox.y;
            const botY = strokeBox.y + strokeBox.h;
            ctx.beginPath();
            ctx.moveTo(sLeft, topY);
            ctx.lineTo(sRight, topY);
            ctx.moveTo(sLeft, botY);
            ctx.lineTo(sRight, botY);
            if (!rectExtLeft) {
              ctx.moveTo(strokeBox.x, topY);
              ctx.lineTo(strokeBox.x, botY);
            }
            if (!rectExtRight) {
              ctx.moveTo(strokeBox.x + strokeBox.w, topY);
              ctx.lineTo(strokeBox.x + strokeBox.w, botY);
            }
            ctx.stroke();
          }
          ctx.restore();
        }
        if (stroke.showMidpoint) {
          const midY = crispBox.y + crispBox.h / 2;
          drawMidlineSegment(
            sLeft,
            midY,
            sRight,
            midY,
            rectCutout ? [rectCutout] : undefined
          );
        }
        if (rectText) {
          ctx.save();
          ctx.globalAlpha = 1;
          ctx.font = rectFont;
          ctx.fillStyle = activeTextColor;
          ctx.textAlign = rectHAlign;
          ctx.textBaseline = rectBaseline;
          ctx.fillText(rectText, rectTx, rectTy);
          ctx.restore();
        }
        ctx.restore();
        return;
      }

      // 6. Fibonacci Retracement / Extension / Timezone / Arc / Speed Fan
      if (stroke.type === 'fib') {
        if (toolId === 'fib_timezone') {
          const tzCfg = normalizeFibTimeConfig(stroke.fibTimeConfig, 'fib_timezone');
          const dx = Math.max(8, Math.abs(p1.x - p0.x));
          const dir = p1.x >= p0.x ? 1 : -1;
          const activeLevels = tzCfg.levels
            .filter((l) => l.enabled)
            .map((lvl) => {
              const lw = snapLineWidth(lvl.width, activeDpr);
              return {
                lvl,
                lw,
                xPos: snapStrokeCoord(p0.x + dir * dx * lvl.ratio, activeDpr, lw.physicalPx),
                color: tzCfg.useOneColor ? tzCfg.oneColor : lvl.color,
              };
            })
            .sort((a, b) => a.xPos - b.xPos);

          if (tzCfg.showBackground && tzCfg.backgroundOpacity > 0 && activeLevels.length >= 2) {
            ctx.save();
            for (let i = 0; i < activeLevels.length - 1; i++) {
              const a = activeLevels[i];
              const b = activeLevels[i + 1];
              const x1 = Math.max(0, Math.min(chartDrawWidth, a.xPos));
              const x2 = Math.max(0, Math.min(chartDrawWidth, b.xPos));
              if (x2 - x1 > 0.5) {
                ctx.fillStyle = b.color;
                ctx.globalAlpha = Math.max(0.02, Math.min(0.5, tzCfg.backgroundOpacity * 0.4));
                ctx.fillRect(x1, 0, x2 - x1, chartDrawHeight);
              }
            }
            ctx.restore();
          }

          activeLevels.forEach(({ lvl, lw, xPos, color }) => {
            if (xPos < 0 || xPos > chartDrawWidth) return;
            ctx.save();
            ctx.strokeStyle = color;
            ctx.lineWidth = lw.width;
            ctx.setLineDash(lineStyleToDash(lvl.lineStyle, lvl.width));
            ctx.beginPath();
            ctx.moveTo(xPos, 0);
            ctx.lineTo(xPos, chartDrawHeight);
            ctx.stroke();
            if (showStats && tzCfg.showLabels) {
              ctx.fillStyle = color;
              ctx.font = 'bold 9px "JetBrains Mono", monospace';
              const hAlign = tzCfg.labelsHAlign || 'right';
              const vAlign = tzCfg.labelsVAlign || 'bottom';
              ctx.textAlign = hAlign === 'left' ? 'right' : hAlign === 'center' ? 'center' : 'left';
              ctx.textBaseline = vAlign === 'top' ? 'top' : vAlign === 'middle' ? 'middle' : 'bottom';
              const lx = hAlign === 'left' ? xPos - 4 : hAlign === 'center' ? xPos : xPos + 4;
              const ly = vAlign === 'top' ? 12 : vAlign === 'middle' ? chartDrawHeight / 2 : chartDrawHeight - 12;
              ctx.fillText(`${lvl.ratio}`, snapTextCoord(lx, activeDpr), snapTextCoord(ly, activeDpr));
            }
            ctx.restore();
          });
          ctx.restore();
          return;
        }

        if (toolId === 'fib_spiral') {
          const spCfg = normalizeFibSpiralConfig(stroke.fibSpiralConfig);
          const dir = spCfg.counterClockwise ? -1 : 1;
          const baseRadius = Math.max(10, Math.hypot(p1.x - p0.x, p1.y - p0.y) * 0.28);
          const baseAngle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
          const phi = 1.61803398875;
          ctx.beginPath();
          const steps = 110;
          const maxTheta = Math.PI * 4.5;
          for (let i = 0; i <= steps; i++) {
            const theta = (i / steps) * maxTheta;
            const r = baseRadius * Math.pow(phi, theta / (Math.PI / 2));
            if (r > Math.max(chartDrawWidth, chartDrawHeight) * 1.4) break;
            const px = p0.x + Math.cos(baseAngle + dir * theta) * r;
            const py = p0.y + Math.sin(baseAngle + dir * theta) * r;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
          ctx.restore();
          return;
        }

        if (toolId === 'fib_circles' || toolId === 'fib_arcs') {
          const fgCfg = normalizeFibGeoShapeConfig(stroke.fibGeoShapeConfig, toolId);
          const radius = Math.max(12, Math.hypot(p1.x - p0.x, p1.y - p0.y));
          const isArcs = toolId === 'fib_arcs';
          const isFull = !isArcs || fgCfg.fullCircles;
          const arcStart = isFull ? 0 : p1.y >= p0.y ? 0 : Math.PI;
          const arcEnd = isFull ? Math.PI * 2 : p1.y >= p0.y ? Math.PI : Math.PI * 2;
          const activeLevels = fgCfg.levels.filter((l) => l.enabled).sort((a, b) => a.ratio - b.ratio);

          if (fgCfg.showBackground && fgCfg.backgroundOpacity > 0 && activeLevels.length > 0) {
            ctx.save();
            let prevR = 0;
            activeLevels.forEach((lvl) => {
              const nextR = radius * lvl.ratio;
              if (nextR > prevR + 0.5) {
                const col = fgCfg.useOneColor ? fgCfg.oneColor : lvl.color;
                ctx.fillStyle = col;
                ctx.globalAlpha = Math.max(0.02, Math.min(0.5, fgCfg.backgroundOpacity * 0.35));
                ctx.beginPath();
                if (prevR <= 0.5) {
                  if (!isFull) ctx.moveTo(p0.x, p0.y);
                  ctx.arc(p0.x, p0.y, nextR, arcStart, arcEnd, false);
                  ctx.closePath();
                } else {
                  ctx.arc(p0.x, p0.y, nextR, arcStart, arcEnd, false);
                  ctx.arc(p0.x, p0.y, prevR, arcEnd, arcStart, true);
                  ctx.closePath();
                }
                ctx.fill();
              }
              prevR = nextR;
            });
            ctx.restore();
          }

          if (fgCfg.trendLineEnabled) {
            ctx.save();
            ctx.strokeStyle = fgCfg.trendLineColor;
            ctx.lineWidth = snapLineWidth(fgCfg.trendLineWidth, activeDpr).width;
            ctx.setLineDash(lineStyleToDash(fgCfg.trendLineStyle, fgCfg.trendLineWidth));
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
            ctx.restore();
          }

          activeLevels.forEach((lvl) => {
            const col = fgCfg.useOneColor ? fgCfg.oneColor : lvl.color;
            const r = radius * lvl.ratio;
            ctx.save();
            ctx.strokeStyle = col;
            ctx.lineWidth = snapLineWidth(lvl.width, activeDpr).width;
            ctx.setLineDash(lineStyleToDash(lvl.lineStyle, lvl.width));
            ctx.beginPath();
            ctx.arc(p0.x, p0.y, r, arcStart, arcEnd, false);
            ctx.stroke();
            if (showStats && fgCfg.showLevels) {
              const lbl =
                toolId === 'fib_circles' && fgCfg.coeffsAsPercent
                  ? `${Number((lvl.ratio * 100).toFixed(2))}%`
                  : `${lvl.ratio}`;
              const ly = isArcs && !isFull && p1.y >= p0.y ? p0.y + r - 8 : p0.y - r - 5;
              ctx.fillStyle = col;
              ctx.font = 'bold 9px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(lbl, snapTextCoord(p0.x, activeDpr), snapTextCoord(ly, activeDpr));
            }
            ctx.restore();
          });
          ctx.restore();
          return;
        }

        if (toolId === 'fib_speed_fan') {
          const sfCfg = normalizeFibSpeedFanConfig(stroke.fibSpeedFanConfig);
          const minX = Math.min(p0.x, p1.x);
          const maxX = Math.max(p0.x, p1.x);
          const minY = Math.min(p0.y, p1.y);
          const maxY = Math.max(p0.y, p1.y);
          const boxW = Math.max(1, maxX - minX);
          const boxH = Math.max(1, maxY - minY);
          const dx = p1.x - p0.x;
          const dy = p1.y - p0.y;
          const dirX = dx >= 0 ? 1 : -1;
          const extX = dirX >= 0 ? chartDrawWidth : 0;

          if (sfCfg.showBackground && sfCfg.backgroundOpacity > 0) {
            ctx.save();
            ctx.fillStyle = sfCfg.useOneColor ? sfCfg.oneColor : sfCfg.gridColor;
            ctx.globalAlpha = Math.max(0.02, Math.min(0.5, sfCfg.backgroundOpacity * 0.45));
            ctx.fillRect(minX, minY, boxW, boxH);
            ctx.restore();
          }

          if (sfCfg.showGrid) {
            ctx.save();
            ctx.strokeStyle = sfCfg.useOneColor ? sfCfg.oneColor : sfCfg.gridColor;
            ctx.lineWidth = snapLineWidth(sfCfg.gridWidth, activeDpr).width;
            ctx.setLineDash(lineStyleToDash(sfCfg.gridLineStyle, sfCfg.gridWidth));
            ctx.strokeRect(minX, minY, boxW, boxH);
            ctx.restore();
          }

          sfCfg.priceLevels.forEach((lvl) => {
            if (!lvl.enabled) return;
            const col = sfCfg.useOneColor ? sfCfg.oneColor : lvl.color;
            const ty = sfCfg.reverse ? p1.y - dy * lvl.ratio : p0.y + dy * lvl.ratio;
            const rdy = ty - p0.y;
            const scale = Math.abs(dx) > 1 ? (extX - p0.x) / dx : 1;
            ctx.save();
            ctx.strokeStyle = col;
            ctx.lineWidth = snapLineWidth(stroke.width || 1, activeDpr).width;
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(extX, p0.y + rdy * scale);
            ctx.stroke();

            if (sfCfg.showGrid) {
              ctx.globalAlpha = 0.55;
              ctx.lineWidth = snapHairlineWidth(1, activeDpr).width;
              ctx.setLineDash(lineStyleToDash(sfCfg.gridLineStyle, sfCfg.gridWidth));
              ctx.beginPath();
              ctx.moveTo(minX, ty);
              ctx.lineTo(maxX, ty);
              ctx.stroke();
              ctx.globalAlpha = 1;
            }

            if (showStats) {
              ctx.fillStyle = col;
              ctx.font = '600 9px "JetBrains Mono", monospace';
              ctx.textBaseline = 'middle';
              if (sfCfg.leftLabels) {
                ctx.textAlign = 'right';
                ctx.fillText(`${lvl.ratio}`, snapTextCoord(minX - 4, activeDpr), snapTextCoord(ty, activeDpr));
              }
              if (sfCfg.rightLabels) {
                ctx.textAlign = 'left';
                ctx.fillText(`${lvl.ratio}`, snapTextCoord(maxX + 4, activeDpr), snapTextCoord(ty, activeDpr));
              }
            }
            ctx.restore();
          });

          sfCfg.timeLevels.forEach((lvl) => {
            if (!lvl.enabled) return;
            const col = sfCfg.useOneColor ? sfCfg.oneColor : lvl.color;
            const tx = p0.x + dx * lvl.ratio;
            const rdx = tx - p0.x;
            const scale = Math.abs(rdx) > 1 ? (extX - p0.x) / rdx : 1;
            ctx.save();
            ctx.strokeStyle = col;
            ctx.lineWidth = snapLineWidth(stroke.width || 1, activeDpr).width;
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(Math.abs(rdx) > 1 ? extX : p0.x, p0.y + dy * scale);
            ctx.stroke();

            if (sfCfg.showGrid) {
              ctx.globalAlpha = 0.55;
              ctx.lineWidth = snapHairlineWidth(1, activeDpr).width;
              ctx.setLineDash(lineStyleToDash(sfCfg.gridLineStyle, sfCfg.gridWidth));
              ctx.beginPath();
              ctx.moveTo(tx, minY);
              ctx.lineTo(tx, maxY);
              ctx.stroke();
              ctx.globalAlpha = 1;
            }

            if (showStats) {
              ctx.fillStyle = col;
              ctx.font = '600 9px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              if (sfCfg.topLabels) {
                ctx.textBaseline = 'bottom';
                ctx.fillText(`${lvl.ratio}`, snapTextCoord(tx, activeDpr), snapTextCoord(minY - 3, activeDpr));
              }
              if (sfCfg.bottomLabels) {
                ctx.textBaseline = 'top';
                ctx.fillText(`${lvl.ratio}`, snapTextCoord(tx, activeDpr), snapTextCoord(maxY + 3, activeDpr));
              }
            }
            ctx.restore();
          });

          ctx.restore();
          return;
        }

        const isFibExt = (toolId === 'fib_extension' || toolId === 'projection') && screenPoints.length >= 3;
        const p2Screen = isFibExt ? screenPoints[2] : p1;
        const pt0 = stroke.points[0];
        const pt1 = stroke.points[1] || pt0;
        const pt2 = isFibExt ? stroke.points[2] : pt1;
        const cfg = normalizeFibConfig(stroke.fibConfig || penFibConfig);

        const minScrX = Math.min(...screenPoints.map((s) => s.x));
        const maxScrX = Math.max(...screenPoints.map((s) => s.x));
        let rawFibRight = Math.max(maxScrX, minScrX + 56);
        if (
          isAiDrawing &&
          !stroke.aiManuallyBounded &&
          stroke.extendBarsForward !== 0 &&
          !stroke.extendRight
        ) {
          const fibForwardX = getAiForwardBarX(stroke, chart);
          if (fibForwardX !== null && Number.isFinite(fibForwardX) && fibForwardX > rawFibRight) {
            rawFibRight = fibForwardX;
          }
        }
        const xLeft = stroke.extendLeft ? Math.min(minScrX, 0) : snapTextCoord(minScrX, activeDpr);
        const xRight = stroke.extendRight ? Math.max(rawFibRight, chartDrawWidth) : snapTextCoord(rawFibRight, activeDpr);

        // 1. Garis tren (diagonal anchor line connecting P0 -> P1)
        if (cfg.trendLineEnabled !== false) {
          const tlWidth = typeof cfg.trendLineWidth === 'number' ? cfg.trendLineWidth : 1;
          const anchorLw = tlWidth < 1 ? snapHairlineWidth(tlWidth, activeDpr) : snapLineWidth(tlWidth, activeDpr);
          const tlDash = lineStyleToDash(cfg.trendLineStyle || 'DASHED', tlWidth);
          ctx.save();
          ctx.strokeStyle = cfg.trendLineColor || DEFAULT_DRAWING_SECONDARY_COLOR;
          ctx.lineWidth = anchorLw.width;
          ctx.globalAlpha = 0.85;
          ctx.setLineDash(tlDash);
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.lineTo(screenPoints[1].x, screenPoints[1].y);
          if (isFibExt) ctx.lineTo(p2Screen.x, p2Screen.y);
          ctx.stroke();
          ctx.restore();
        }

        const levelWidth = typeof cfg.lineWidth === 'number' ? cfg.lineWidth : stroke.width;
        const fibDash = lineStyleToDash(cfg.lineStyle || stroke.lineStyle || 'SOLID', levelWidth);
        const fibLw =
          levelWidth < 1
            ? snapHairlineWidth(levelWidth, activeDpr)
            : snapLineWidth(levelWidth, activeDpr);
        const hasPrices = typeof pt0?.price === 'number' && typeof pt1?.price === 'number' && typeof pt2?.price === 'number';
        const isReversed = Boolean(cfg.reverse);
        const isLogFib = Boolean(cfg.logScale);
        const resolveLevelColor = (lvl: PenFibLevel) =>
          cfg.useOneColor ? resolveInk(cfg.oneColor || stroke.color || DEFAULT_DRAWING_ACCENT_COLOR) : resolveInk(lvl.color || stroke.color);

        const computedLevels: Array<{
          lvl: PenFibLevel;
          yLvl: number;
          crispY: number;
          lvlPrice: number | null;
          color: string;
        }> = [];

        cfg.levels.forEach((lvl) => {
          if (!lvl.enabled) return;
          let yLvl: number | null = null;
          let lvlPrice: number | null = null;

          if (hasPrices) {
            const basePrice = isFibExt ? pt2.price! : isReversed ? pt0.price! : pt1.price!;
            const targetPrice = isFibExt
              ? isReversed
                ? pt0.price!
                : pt1.price!
              : isReversed
                ? pt1.price!
                : pt0.price!;
            const originPrice = isFibExt ? (isReversed ? pt1.price! : pt0.price!) : basePrice;

            if (isFibExt) {
              if (isLogFib && basePrice > 0 && originPrice > 0 && targetPrice > 0) {
                lvlPrice = basePrice * Math.pow(targetPrice / originPrice, lvl.ratio);
              } else {
                lvlPrice = basePrice + (targetPrice - originPrice) * lvl.ratio;
              }
            } else {
              if (isLogFib && basePrice > 0 && targetPrice > 0) {
                lvlPrice = Math.exp(Math.log(basePrice) + (Math.log(targetPrice) - Math.log(basePrice)) * lvl.ratio);
              } else {
                lvlPrice = basePrice + (targetPrice - basePrice) * lvl.ratio;
              }
            }
            yLvl = priceToY(lvlPrice);
          }

          if (yLvl === null) {
            if (isFibExt) {
              const dyExt = isReversed ? p0.y - screenPoints[1].y : screenPoints[1].y - p0.y;
              yLvl = p2Screen.y + dyExt * lvl.ratio;
            } else {
              const yBase = isReversed ? p0.y : p1.y;
              const yTarget = isReversed ? p1.y : p0.y;
              yLvl = yBase + (yTarget - yBase) * lvl.ratio;
            }
          }
          if (typeof yLvl !== 'number' || isNaN(yLvl)) return;

          const crispY = snapStrokeCoord(yLvl, activeDpr, fibLw.physicalPx);
          computedLevels.push({
            lvl,
            yLvl,
            crispY,
            lvlPrice,
            color: resolveLevelColor(lvl),
          });
        });

        // 2. Latar (background bands between consecutive enabled Fib levels)
        const bgAlpha = typeof cfg.backgroundOpacity === 'number' ? cfg.backgroundOpacity : 0.08;
        if (cfg.showBackground !== false && bgAlpha > 0 && computedLevels.length >= 2) {
          const sortedBands = [...computedLevels].sort((a, b) => a.yLvl - b.yLvl);
          const bandW = Math.max(1, xRight - xLeft);
          ctx.save();
          for (let i = 0; i < sortedBands.length - 1; i++) {
            const upper = sortedBands[i];
            const lower = sortedBands[i + 1];
            const bandH = Math.max(0, lower.crispY - upper.crispY);
            if (bandH <= 0.5) continue;
            const fillBox = snapFillRect(xLeft, upper.crispY, bandW, bandH, activeDpr);
            ctx.fillStyle = lower.color;
            ctx.globalAlpha = Math.min(0.45, Math.max(0.02, bgAlpha * 0.35));
            ctx.fillRect(fillBox.x, fillBox.y, fillBox.w, fillBox.h);
          }
          ctx.restore();
        }

        // 3. Level lines & Labels (ICT/SMC clean small labels + anti-overlap on tight swings)
        const fibFontSize = cfg.fontSize || stroke.fontSize || 9.5;
        const labelsH = cfg.labelsHAlign || 'right';
        const labelsV = cfg.labelsVAlign || 'middle';
        const showLevels = cfg.showLevels !== false;
        const showPrices = cfg.showPrices !== false;
        const fibLabelFontStr = `500 ${fibFontSize}px "JetBrains Mono", monospace`;

        const plannedFibLabels: Array<{
          crispY: number;
          lvlColor: string;
          labelText: string;
          tx: number;
          ty: number;
          textAlign: CanvasTextAlign;
          textBaseline: CanvasTextBaseline;
          cutout: TextCutoutRect | null;
        }> = [];

        if (showStats && (showLevels || showPrices)) {
          const priorityRatios = new Set([0, 0.5, 0.618, 0.705, 0.786, 1]);
          const labelOrder = [...computedLevels].sort((a, b) => {
            const ap = priorityRatios.has(a.lvl.ratio) ? 0 : 1;
            const bp = priorityRatios.has(b.lvl.ratio) ? 0 : 1;
            if (ap !== bp) return ap - bp;
            return a.lvl.ratio - b.lvl.ratio;
          });
          const drawnLabelYs: number[] = [];

          labelOrder.forEach(({ lvl, crispY, lvlPrice, color: lvlColor }) => {
            const ratioText = showLevels
              ? cfg.levelsFormat === 'percent'
                ? `${Number((lvl.ratio * 100).toFixed(2))}%`
                : `${lvl.ratio}`
              : '';
            const priceText = showPrices && lvlPrice !== null ? `(${formatPrice(lvlPrice, dec)})` : '';
            const labelText = [ratioText, priceText].filter(Boolean).join(' ');
            if (!labelText) return;

            const ty =
              labelsV === 'top' ? crispY - 2 : labelsV === 'bottom' ? crispY + 2 : crispY;
            if (drawnLabelYs.some((prevY) => Math.abs(prevY - ty) < fibFontSize + 2)) {
              return;
            }
            drawnLabelYs.push(ty);

            ctx.save();
            ctx.font = fibLabelFontStr;
            const textWidth = ctx.measureText(labelText).width;
            ctx.restore();

            let textAlign: CanvasTextAlign;
            let tx: number;
            if (labelsH === 'center') {
              textAlign = 'center';
              tx = Math.max(textWidth / 2 + 6, Math.min(chartDrawWidth - textWidth / 2 - 6, (xLeft + xRight) / 2));
            } else if (labelsH === 'right') {
              if (!stroke.extendRight && labelsV === 'middle' && xRight + 6 + textWidth <= chartDrawWidth) {
                textAlign = 'left';
                tx = xRight + 4;
              } else {
                textAlign = 'right';
                tx = Math.min(chartDrawWidth - 6, Math.max(textWidth + 6, xRight - 4));
              }
            } else {
              if (!stroke.extendLeft && labelsV === 'middle' && xLeft - textWidth - 6 >= 4) {
                textAlign = 'right';
                tx = xLeft - 4;
              } else {
                textAlign = 'left';
                tx = Math.max(6, Math.min(chartDrawWidth - textWidth - 6, xLeft + 4));
              }
            }

            const textBaseline: CanvasTextBaseline =
              labelsV === 'top' ? 'bottom' : labelsV === 'bottom' ? 'top' : 'middle';
            const snapTx = snapTextCoord(tx, activeDpr);
            const snapTy = snapTextCoord(ty, activeDpr);
            const cutout =
              labelsV === 'middle'
                ? measureLabelCutout(
                    labelText,
                    fibLabelFontStr,
                    snapTx,
                    snapTy,
                    textAlign,
                    textBaseline,
                    fibFontSize,
                    5,
                    2
                  )
                : null;

            plannedFibLabels.push({
              crispY,
              lvlColor,
              labelText,
              tx: snapTx,
              ty: snapTy,
              textAlign,
              textBaseline,
              cutout,
            });
          });
        }

        let fibCustomTextSpec: {
          text: string;
          fontStr: string;
          tx: number;
          ty: number;
          textAlign: CanvasTextAlign;
          textBaseline: CanvasTextBaseline;
          cutout: TextCutoutRect | null;
        } | null = null;
        if (showStats && cfg.showText !== false && stroke.labelText && stroke.labelText.trim() && computedLevels.length > 0) {
          const minY = Math.min(...computedLevels.map((l) => l.crispY));
          const maxY = Math.max(...computedLevels.map((l) => l.crispY));
          const th = cfg.textHAlign || stroke.textHAlign || 'center';
          const tv = cfg.textVAlign || stroke.textVAlign || 'middle';
          const customFont = `bold ${fibFontSize}px "Plus Jakarta Sans", sans-serif`;
          const customTxt = stroke.labelText.trim();
          const textBaseline: CanvasTextBaseline =
            tv === 'top' ? 'top' : tv === 'bottom' ? 'bottom' : 'middle';
          const tx = snapTextCoord(
            th === 'left' ? xLeft + 6 : th === 'right' ? xRight - 6 : (xLeft + xRight) / 2,
            activeDpr
          );
          const ty = snapTextCoord(
            tv === 'top' ? minY + 6 : tv === 'bottom' ? maxY - 6 : (minY + maxY) / 2,
            activeDpr
          );
          fibCustomTextSpec = {
            text: customTxt,
            fontStr: customFont,
            tx,
            ty,
            textAlign: th,
            textBaseline,
            cutout: measureLabelCutout(
              customTxt,
              customFont,
              tx,
              ty,
              th,
              textBaseline,
              fibFontSize,
              6,
              3
            ),
          };
        }

        computedLevels.forEach(({ crispY, color: lvlColor }) => {
          const lineCutouts: TextCutoutRect[] = [];
          for (const lbl of plannedFibLabels) {
            if (lbl.cutout && Math.abs(lbl.crispY - crispY) < 1) {
              lineCutouts.push(lbl.cutout);
            }
          }
          if (
            fibCustomTextSpec?.cutout &&
            crispY >= fibCustomTextSpec.cutout.y &&
            crispY <= fibCustomTextSpec.cutout.y + fibCustomTextSpec.cutout.h
          ) {
            lineCutouts.push(fibCustomTextSpec.cutout);
          }

          ctx.save();
          if (lineCutouts.length > 0) {
            applyTextCutoutClip(lineCutouts);
          }
          ctx.lineCap = 'butt';
          ctx.strokeStyle = lvlColor;
          ctx.lineWidth = fibLw.width;
          ctx.setLineDash(fibDash);
          ctx.beginPath();
          ctx.moveTo(xLeft, crispY);
          ctx.lineTo(xRight, crispY);
          ctx.stroke();
          ctx.restore();
        });

        plannedFibLabels.forEach((lbl) => {
          ctx.save();
          ctx.font = fibLabelFontStr;
          ctx.fillStyle = lbl.lvlColor;
          ctx.textAlign = lbl.textAlign;
          ctx.textBaseline = lbl.textBaseline;
          ctx.fillText(lbl.labelText, lbl.tx, lbl.ty);
          ctx.restore();
        });

        // 4. Optional Fib Custom Text ("Teks")
        if (fibCustomTextSpec) {
          ctx.save();
          ctx.font = fibCustomTextSpec.fontStr;
          ctx.fillStyle = stroke.textColor || stroke.color;
          ctx.textAlign = fibCustomTextSpec.textAlign;
          ctx.textBaseline = fibCustomTextSpec.textBaseline;
          ctx.fillText(fibCustomTextSpec.text, fibCustomTextSpec.tx, fibCustomTextSpec.ty);
          ctx.restore();
        }

        ctx.restore();
        return;
      }

      // 7. Linear Regression Trend (Computed from candles in range + configurable deviations)
      if (toolId === 'regression_trend') {
        const pt0 = stroke.points[0];
        const pt1 = stroke.points[stroke.points.length - 1];
        const tMin = Math.min(pt0.time ?? 0, pt1.time ?? 0);
        const tMax = Math.max(pt0.time ?? 0, pt1.time ?? 0);
        const activeCandles = sanitizedCandlesRef.current.length > 0 ? sanitizedCandlesRef.current : candlesRef.current;
        const slice = activeCandles.filter((c) => c.time >= tMin && c.time <= tMax);

        if (slice.length >= 3) {
          const rCfg = normalizeRegressionConfig(stroke.regressionConfig);
          const getSrc = (c: Candle) => {
            switch (rCfg.source) {
              case 'open':
                return c.open;
              case 'high':
                return c.high;
              case 'low':
                return c.low;
              case 'hl2':
                return (c.high + c.low) / 2;
              case 'hlc3':
                return (c.high + c.low + c.close) / 3;
              case 'ohlc4':
                return (c.open + c.high + c.low + c.close) / 4;
              default:
                return c.close;
            }
          };

          const n = slice.length;
          let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0, sumY2 = 0;
          for (let i = 0; i < n; i++) {
            const val = getSrc(slice[i]);
            sumX += i;
            sumY += val;
            sumXY += i * val;
            sumX2 += i * i;
            sumY2 += val * val;
          }
          const denom = n * sumX2 - sumX * sumX || 1;
          const slope = (n * sumXY - sumX * sumY) / denom;
          const intercept = (sumY - slope * sumX) / n;
          let sqErr = 0;
          for (let i = 0; i < n; i++) {
            const pred = slope * i + intercept;
            sqErr += Math.pow(getSrc(slice[i]) - pred, 2);
          }
          const stdDev = Math.sqrt(sqErr / n);
          const upMult = rCfg.useUpperDeviation ? rCfg.upperDeviation : 0;
          const dnMult = rCfg.useLowerDeviation ? rCfg.lowerDeviation : 0;
          const upOffset = upMult * stdDev;
          const dnOffset = dnMult * stdDev;

          const xL = resolvePointToCoord(slice[0].time, intercept)?.x ?? Math.min(p0.x, p1.x);
          const xRBase = resolvePointToCoord(slice[n - 1].time, slope * (n - 1) + intercept)?.x ?? Math.max(p0.x, p1.x);
          const yStart = priceToY(intercept) ?? p0.y;
          const yEndBase = priceToY(slope * (n - 1) + intercept) ?? p1.y;
          const yUp0 = priceToY(intercept + upOffset) ?? yStart - 28;
          const yUp1Base = priceToY(slope * (n - 1) + intercept + upOffset) ?? yEndBase - 28;
          const yDn0 = priceToY(intercept + dnOffset) ?? yStart + 28;
          const yDn1Base = priceToY(slope * (n - 1) + intercept + dnOffset) ?? yEndBase + 28;

          let xR = xRBase;
          let yEnd = yEndBase;
          let yUp1 = yUp1Base;
          let yDn1 = yDn1Base;
          if (rCfg.extendLines && xRBase > xL + 1 && xRBase < chartDrawWidth) {
            const extFactor = (chartDrawWidth - xL) / (xRBase - xL);
            xR = chartDrawWidth;
            yEnd = yStart + (yEndBase - yStart) * extFactor;
            yUp1 = yUp0 + (yUp1Base - yUp0) * extFactor;
            yDn1 = yDn0 + (yDn1Base - yDn0) * extFactor;
          }

          ctx.save();
          if (rCfg.showUp && rCfg.upFillOpacity > 0) {
            ctx.fillStyle = rCfg.upColor;
            ctx.globalAlpha = Math.max(0.02, Math.min(0.85, rCfg.upFillOpacity));
            ctx.beginPath();
            ctx.moveTo(xL, yUp0);
            ctx.lineTo(xR, yUp1);
            ctx.lineTo(xR, yEnd);
            ctx.lineTo(xL, yStart);
            ctx.closePath();
            ctx.fill();
          }
          if (rCfg.showDown && rCfg.downFillOpacity > 0) {
            ctx.fillStyle = rCfg.downColor;
            ctx.globalAlpha = Math.max(0.02, Math.min(0.85, rCfg.downFillOpacity));
            ctx.beginPath();
            ctx.moveTo(xL, yStart);
            ctx.lineTo(xR, yEnd);
            ctx.lineTo(xR, yDn1);
            ctx.lineTo(xL, yDn0);
            ctx.closePath();
            ctx.fill();
          }

          ctx.globalAlpha = 1;
          if (rCfg.showUp) {
            ctx.save();
            ctx.strokeStyle = rCfg.upColor;
            ctx.lineWidth = snapLineWidth(rCfg.upWidth, activeDpr).width;
            ctx.setLineDash(lineStyleToDash(rCfg.upLineStyle, rCfg.upWidth));
            ctx.beginPath();
            ctx.moveTo(xL, yUp0);
            ctx.lineTo(xR, yUp1);
            ctx.stroke();
            ctx.restore();
          }
          if (rCfg.showDown) {
            ctx.save();
            ctx.strokeStyle = rCfg.downColor;
            ctx.lineWidth = snapLineWidth(rCfg.downWidth, activeDpr).width;
            ctx.setLineDash(lineStyleToDash(rCfg.downLineStyle, rCfg.downWidth));
            ctx.beginPath();
            ctx.moveTo(xL, yDn0);
            ctx.lineTo(xR, yDn1);
            ctx.stroke();
            ctx.restore();
          }
          if (rCfg.showBase) {
            ctx.save();
            ctx.strokeStyle = rCfg.baseColor;
            ctx.lineWidth = snapLineWidth(rCfg.baseWidth, activeDpr).width;
            ctx.setLineDash(lineStyleToDash(rCfg.baseLineStyle, rCfg.baseWidth));
            ctx.beginPath();
            ctx.moveTo(xL, yStart);
            ctx.lineTo(xR, yEnd);
            ctx.stroke();
            ctx.restore();
          }

          if (rCfg.showPearsonsR) {
            const num = n * sumXY - sumX * sumY;
            const denR = Math.sqrt((n * sumX2 - sumX * sumX) * Math.max(0, n * sumY2 - sumY * sumY));
            const pearsonsR = denR > 1e-12 ? num / denR : 0;
            ctx.font = '600 11px "JetBrains Mono", monospace';
            ctx.fillStyle = rCfg.baseColor;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';
            ctx.fillText(
              `R = ${pearsonsR.toFixed(4)}`,
              snapTextCoord(xL + 4, activeDpr),
              snapTextCoord(Math.min(yUp0, yDn0) - 4, activeDpr)
            );
          }

          ctx.restore();
          ctx.restore();
          return;
        }
      }

      // 8. Specialized 2-Point Line / Fan / Cycles / Sine / Curve / Arrow Tools
      if (stroke.type === 'line' || stroke.type === 'arrow') {
        const dx = p1.x - p0.x;
        const dy = p1.y - p0.y;

        const drawLineStatsCard = (lx0: number, ly0: number, lx1: number, ly1: number) => {
          const sItems = resolveStrokeStatsItems(stroke);
          const hasAnyStatsItem =
            sItems.priceRange ||
            sItems.percentChange ||
            sItems.pipsChange ||
            sItems.barsRange ||
            sItems.dateTimeRange ||
            sItems.distance ||
            sItems.angle;
          if (!hasAnyStatsItem) return;

          const isSelectedOrPreview =
            stroke.id === selectedStrokeIdRef.current ||
            currentPenStrokeRef.current?.id === stroke.id;
          const alwaysShow =
            typeof stroke.alwaysShowStats === 'boolean'
              ? stroke.alwaysShowStats
              : toolId === 'info_line' || toolId === 'trend_angle';
          if (!alwaysShow && !isSelectedOrPreview) return;

          const pt0 = stroke.points[0];
          const pt1 = stroke.points[1];
          const diffPx =
            typeof pt0?.price === 'number' && typeof pt1?.price === 'number'
              ? pt1.price - pt0.price
              : null;
          const pct = diffPx !== null && pt0?.price ? (diffPx / pt0.price) * 100 : null;
          const gran = granularityRef.current > 0 ? granularityRef.current : 60;
          const timeDiffSec =
            typeof pt0?.time === 'number' && typeof pt1?.time === 'number'
              ? Math.abs(pt1.time - pt0.time)
              : null;
          const barsCount = timeDiffSec !== null ? Math.max(0, Math.round(timeDiffSec / gran)) : null;
          const distPx = Math.round(Math.hypot(lx1 - lx0, ly1 - ly0));
          const angleDeg = (-Math.atan2(ly1 - ly0, lx1 - lx0) * 180) / Math.PI;

          const rows: Array<{ icon: 'price' | 'bars' | 'angle'; text: string }> = [];

          const row1Segments: string[] = [];
          if (diffPx !== null) {
            const pricePart = sItems.priceRange
              ? `${diffPx > 0 ? '+' : ''}${formatPrice(diffPx, dec)}`
              : '';
            const pctPart =
              sItems.percentChange && pct !== null
                ? `(${pct > 0 ? '+' : ''}${pct.toFixed(2).replace('.', ',')}%)`
                : '';
            if (pricePart && pctPart) {
              row1Segments.push(`${pricePart} ${pctPart}`);
            } else if (pricePart) {
              row1Segments.push(pricePart);
            } else if (pctPart) {
              row1Segments.push(pctPart);
            }
            if (sItems.pipsChange) {
              const refInfoPrice =
                typeof pt0?.price === 'number' && pt0.price > 0
                  ? pt0.price
                  : typeof pt1?.price === 'number' && pt1.price > 0
                    ? pt1.price
                    : undefined;
              const pipStr = formatPipDifference(
                diffPx,
                dec,
                symbolInfoRef.current.id,
                symbolInfoRef.current.category,
                { showSign: true, showUnit: false, referencePrice: refInfoPrice }
              );
              row1Segments.push(pipStr);
            }
          }
          if (row1Segments.length > 0) {
            rows.push({ icon: 'price', text: row1Segments.join(', ') });
          }

          const row2Segments: string[] = [];
          let barDurStr = '';
          if (sItems.barsRange && barsCount !== null) {
            barDurStr += `${barsCount} bar`;
          }
          if (sItems.dateTimeRange && timeDiffSec !== null) {
            let dur = '';
            if (timeDiffSec < 60) dur = `${Math.round(timeDiffSec)}d`;
            else if (timeDiffSec < 3600) dur = `${Math.round(timeDiffSec / 60)}m`;
            else if (timeDiffSec < 86400) {
              const h = Math.floor(timeDiffSec / 3600);
              const m = Math.floor((timeDiffSec % 3600) / 60);
              dur = m > 0 ? `${h}j ${m}m` : `${h}j`;
            } else {
              const d = Math.floor(timeDiffSec / 86400);
              const h = Math.floor((timeDiffSec % 86400) / 3600);
              dur = h > 0 ? `${d}h ${h}j` : `${d}h`;
            }
            barDurStr = barDurStr ? `${barDurStr} (${dur})` : `(${dur})`;
          }
          if (barDurStr) row2Segments.push(barDurStr);
          if (sItems.distance) {
            row2Segments.push(`jarak: ${distPx} px`);
          }
          if (row2Segments.length > 0) {
            rows.push({ icon: 'bars', text: row2Segments.join(', ') });
          }

          if (sItems.angle) {
            const cleanDeg = Math.abs(angleDeg) < 0.005 ? 0 : angleDeg;
            rows.push({ icon: 'angle', text: `${cleanDeg.toFixed(2)}°` });
          }

          if (rows.length === 0) return;

          ctx.save();
          const fontStr = '500 9.5px "Plus Jakarta Sans", sans-serif';
          ctx.font = fontStr;
          const padX = 8;
          const padY = 6;
          const iconSize = 12;
          const iconGap = 6;
          const rowHeight = 15;
          const rowGap = 2;

          let maxTextW = 0;
          for (const r of rows) {
            const w = ctx.measureText(r.text).width;
            if (w > maxTextW) maxTextW = w;
          }
          const cardW = Math.ceil(padX * 2 + iconSize + iconGap + maxTextW);
          const cardH = Math.ceil(padY * 2 + rows.length * rowHeight + Math.max(0, rows.length - 1) * rowGap);

          const pos = stroke.statsPosition || (toolId === 'info_line' ? 'center' : 'right');
          const minX = Math.min(lx0, lx1);
          const maxX = Math.max(lx0, lx1);
          const minY = Math.min(ly0, ly1);
          const maxY = Math.max(ly0, ly1);
          const midX = (lx0 + lx1) / 2;
          const midY = (ly0 + ly1) / 2;

          let cardX: number;
          let cardY: number;
          if (pos === 'left') {
            cardX = minX - cardW - 10;
            if (cardX < 8) cardX = minX + 10;
            cardY = midY - cardH / 2;
          } else if (pos === 'right') {
            cardX = maxX + 10;
            if (cardX + cardW > chartDrawWidth - 8) cardX = maxX - cardW - 10;
            cardY = midY - cardH / 2;
          } else if (pos === 'top') {
            cardX = midX - cardW / 2;
            cardY = minY - cardH - 10;
          } else if (pos === 'bottom') {
            cardX = midX - cardW / 2;
            cardY = maxY + 10;
          } else {
            cardX = midX + 12;
            if (cardX + cardW > chartDrawWidth - 8) {
              cardX = midX - cardW - 12;
            }
            cardY = midY - cardH / 2;
          }

          if (maxX < -16 || minX > chartDrawWidth + 16 || maxY < -16 || minY > chartDrawHeight + 16) {
            ctx.restore();
            return;
          }
          if (midX >= 0 && midX <= chartDrawWidth) {
            cardX = Math.max(8, Math.min(Math.max(8, chartDrawWidth - cardW - 8), cardX));
          }
          if (midY >= 0 && midY <= chartDrawHeight) {
            cardY = Math.max(52, Math.min(Math.max(52, chartDrawHeight - cardH - 12), cardY));
          }

          const isDarkBg = isDarkThemeRef.current;
          ctx.beginPath();
          if (typeof ctx.roundRect === 'function') {
            ctx.roundRect(cardX, cardY, cardW, cardH, 2);
          } else {
            ctx.rect(cardX, cardY, cardW, cardH);
          }
          ctx.fillStyle = isDarkBg ? 'rgba(30, 34, 45, 0.94)' : 'rgba(255, 255, 255, 0.95)';
          ctx.fill();

          ctx.lineWidth = 1;
          ctx.strokeStyle = isDarkBg ? 'rgba(209, 212, 220, 0.12)' : '#e5e5e5';
          ctx.stroke();

          const fg = isDarkBg ? '#f0f0f0' : '#131722';
          const iconColor = isDarkBg ? '#d4d4d4' : '#525866';

          rows.forEach((r, idx) => {
            const ry = cardY + padY + idx * (rowHeight + rowGap);
            const cy = ry + rowHeight / 2;
            const ix = cardX + padX;

            ctx.save();
            ctx.strokeStyle = iconColor;
            ctx.fillStyle = iconColor;
            ctx.lineWidth = 1.3;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';

            if (r.icon === 'price') {
              const cx = ix + iconSize / 2;
              ctx.beginPath();
              ctx.moveTo(ix + 2, cy - 6);
              ctx.lineTo(ix + iconSize - 2, cy - 6);
              ctx.moveTo(ix + 2, cy + 6);
              ctx.lineTo(ix + iconSize - 2, cy + 6);
              ctx.moveTo(cx, cy - 4);
              ctx.lineTo(cx, cy + 4);
              ctx.moveTo(cx - 2.3, cy - 2);
              ctx.lineTo(cx, cy - 4.3);
              ctx.lineTo(cx + 2.3, cy - 2);
              ctx.moveTo(cx - 2.3, cy + 2);
              ctx.lineTo(cx, cy + 4.3);
              ctx.lineTo(cx + 2.3, cy + 2);
              ctx.stroke();
            } else if (r.icon === 'bars') {
              ctx.beginPath();
              ctx.moveTo(ix + 1.5, cy - 5.5);
              ctx.lineTo(ix + 1.5, cy + 5.5);
              ctx.moveTo(ix + iconSize - 1.5, cy - 5.5);
              ctx.lineTo(ix + iconSize - 1.5, cy + 5.5);
              ctx.moveTo(ix + 3.5, cy);
              ctx.lineTo(ix + iconSize - 3.5, cy);
              ctx.moveTo(ix + 5.5, cy - 2.3);
              ctx.lineTo(ix + 3.3, cy);
              ctx.lineTo(ix + 5.5, cy + 2.3);
              ctx.moveTo(ix + iconSize - 5.5, cy - 2.3);
              ctx.lineTo(ix + iconSize - 3.3, cy);
              ctx.lineTo(ix + iconSize - 5.5, cy + 2.3);
              ctx.stroke();
            } else {
              const vx = ix + 2;
              const vy = cy + 5;
              ctx.beginPath();
              ctx.moveTo(vx, vy);
              ctx.lineTo(ix + iconSize - 1, vy);
              ctx.moveTo(vx, vy);
              ctx.lineTo(ix + iconSize - 3, cy - 5.5);
              ctx.stroke();
              ctx.beginPath();
              ctx.arc(vx, vy, 7.5, -Math.PI * 0.36, 0);
              ctx.stroke();
            }
            ctx.restore();

            ctx.font = fontStr;
            ctx.fillStyle = fg;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(r.text, ix + iconSize + iconGap, cy + 0.5);
          });

          ctx.restore();
        };

        const effectiveExtendLeft =
          typeof stroke.extendLeft === 'boolean' ? stroke.extendLeft : toolId === 'extended_line';
        const effectiveExtendRight =
          typeof stroke.extendRight === 'boolean'
            ? stroke.extendRight
            : toolId === 'ray' || toolId === 'extended_line';

        if (effectiveExtendLeft || effectiveExtendRight) {
          let sx0 = p0.x;
          let sy0 = p0.y;
          let sx1 = p1.x;
          let sy1 = p1.y;
          if (Math.abs(dx) > 0.5) {
            const slope = dy / dx;
            if (effectiveExtendLeft && effectiveExtendRight) {
              sx0 = 0;
              sy0 = p0.y + slope * (0 - p0.x);
              sx1 = chartDrawWidth;
              sy1 = p0.y + slope * (chartDrawWidth - p0.x);
            } else if (effectiveExtendRight) {
              sx1 = dx >= 0 ? chartDrawWidth : 0;
              sy1 = p0.y + slope * (sx1 - p0.x);
            } else if (effectiveExtendLeft) {
              sx0 = dx >= 0 ? 0 : chartDrawWidth;
              sy0 = p0.y + slope * (sx0 - p0.x);
            }
          }
          const extTrimmed = stroke.labelText?.trim() || '';
          const extFont = `${textFontPrefix}${textFontSize}px "Plus Jakarta Sans", sans-serif`;
          const extAlign: CanvasTextAlign = stroke.textHAlign || 'center';
          const extBaseline: CanvasTextBaseline =
            stroke.textVAlign === 'bottom'
              ? 'top'
              : stroke.textVAlign === 'middle'
                ? 'middle'
                : 'bottom';
          const extLx =
            stroke.textHAlign === 'left'
              ? p0.x
              : stroke.textHAlign === 'right'
                ? p1.x
                : (p0.x + p1.x) / 2;
          const extLy =
            (stroke.textHAlign === 'left'
              ? p0.y
              : stroke.textHAlign === 'right'
                ? p1.y
                : (p0.y + p1.y) / 2) +
            (stroke.textVAlign === 'bottom' ? 8 : stroke.textVAlign === 'middle' ? 0 : -7);
          const extCutout = extTrimmed
            ? measureLabelCutout(
                extTrimmed,
                extFont,
                extLx,
                extLy,
                extAlign,
                extBaseline,
                textFontSize,
                7,
                4
              )
            : null;

          ctx.save();
          if (extCutout) {
            applyTextCutoutClip([extCutout]);
          }
          ctx.globalAlpha = activeLineAlpha;
          ctx.beginPath();
          ctx.moveTo(sx0, sy0);
          ctx.lineTo(sx1, sy1);
          ctx.stroke();
          ctx.restore();

          if (stroke.leftArrow === true) drawArrowHead(sx1, sy1, sx0, sy0);
          if (typeof stroke.rightArrow === 'boolean' ? stroke.rightArrow : stroke.arrowHead === true) {
            drawArrowHead(sx0, sy0, sx1, sy1);
          }
          ctx.globalAlpha = 1;

          drawLineStatsCard(p0.x, p0.y, p1.x, p1.y);

          if (stroke.showPriceLabels && Math.max(sx0, sx1) >= 0 && Math.min(sx0, sx1) <= chartDrawWidth) {
            [
              { pt: stroke.points[0], py: p0.y },
              { pt: stroke.points[1], py: p1.y },
            ].forEach(({ pt, py }) => {
              if (typeof pt?.price !== 'number' || py < -12 || py > chartDrawHeight + 12) return;
              const pTxt = formatPrice(pt.price, dec);
              ctx.save();
              ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
              const tw = ctx.measureText(pTxt).width + 10;
              const bh = 16;
              const bx = Math.max(4, chartDrawWidth - tw - 4);
              const by = py - bh / 2;
              ctx.fillStyle = stroke.color;
              ctx.fillRect(bx, by, tw, bh);
              ctx.fillStyle = '#ffffff';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(pTxt, bx + tw / 2, py);
              ctx.restore();
            });
          }

          if (extTrimmed) {
            ctx.fillStyle = activeTextColor;
            ctx.font = extFont;
            ctx.textAlign = extAlign;
            ctx.textBaseline = extBaseline;
            ctx.fillText(extTrimmed, extLx, extLy);
          }
          ctx.restore();
          return;
        }

        if (toolId === 'gann_fan') {
          const gfCfg = normalizeGannFanConfig(stroke.gannFanConfig);
          const baseDx = Math.abs(dx) > 1 ? dx : 48;
          const baseDy = Math.abs(dy) > 1 ? dy : -48;
          const extX = baseDx >= 0 ? chartDrawWidth : 0;
          const activeAngles = gfCfg.angles.filter((a) => a.enabled);
          const rayEndpoints = activeAngles.map((ang) => {
            const targetY = p0.y + baseDy * ang.ratio;
            const rdy = targetY - p0.y;
            const scale = (extX - p0.x) / baseDx;
            return {
              ang,
              endX: extX,
              endY: p0.y + rdy * scale,
              color: gfCfg.useOneColor ? gfCfg.oneColor : ang.color,
            };
          });

          if (gfCfg.showBackground && gfCfg.backgroundOpacity > 0 && rayEndpoints.length >= 2) {
            ctx.save();
            for (let i = 0; i < rayEndpoints.length - 1; i++) {
              const a = rayEndpoints[i];
              const b = rayEndpoints[i + 1];
              ctx.fillStyle = a.color;
              ctx.globalAlpha = Math.max(0.02, Math.min(0.45, gfCfg.backgroundOpacity * 0.38));
              ctx.beginPath();
              ctx.moveTo(p0.x, p0.y);
              ctx.lineTo(a.endX, a.endY);
              ctx.lineTo(b.endX, b.endY);
              ctx.closePath();
              ctx.fill();
            }
            ctx.restore();
          }

          rayEndpoints.forEach(({ ang, endX, endY, color }) => {
            ctx.save();
            ctx.strokeStyle = color;
            ctx.lineWidth = snapLineWidth(ang.width, activeDpr).width;
            ctx.setLineDash(lineStyleToDash(ang.lineStyle, ang.width));
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(endX, endY);
            ctx.stroke();

            if (showStats && gfCfg.showLabels && ang.label) {
              const lx = p0.x + baseDx * 0.72;
              const ly = p0.y + baseDy * ang.ratio * 0.72;
              if (lx >= 8 && lx <= chartDrawWidth - 18 && ly >= 10 && ly <= chartDrawHeight - 10) {
                ctx.fillStyle = color;
                ctx.font = 'bold 9px "JetBrains Mono", monospace';
                ctx.textAlign = 'left';
                ctx.textBaseline = 'middle';
                ctx.fillText(ang.label, snapTextCoord(lx + 4, activeDpr), snapTextCoord(ly, activeDpr));
              }
            }
            ctx.restore();
          });
          ctx.restore();
          return;
        }

        if (toolId === 'cyclic_lines' || toolId === 'time_cycles') {
          const step = Math.max(12, Math.abs(dx));
          const dir = dx >= 0 ? 1 : -1;
          for (let i = 0; i < 10; i++) {
            const xLine = p0.x + dir * step * i;
            if (xLine < 0 || xLine > chartDrawWidth) break;
            if (toolId === 'time_cycles') {
              const cx = xLine + (dir * step) / 2;
              const radius = step / 2;
              ctx.beginPath();
              ctx.arc(cx, p0.y, radius, 0, Math.PI * 2);
              if (activeFillAlpha > 0) {
                ctx.save();
                ctx.fillStyle = activeFillColor;
                ctx.globalAlpha = activeFillAlpha;
                ctx.fill();
                ctx.restore();
              }
              if (activeLineAlpha > 0) {
                ctx.save();
                ctx.globalAlpha = activeLineAlpha;
                ctx.stroke();
                ctx.restore();
              }
            } else if (activeLineAlpha > 0) {
              ctx.save();
              ctx.globalAlpha = activeLineAlpha;
              ctx.beginPath();
              ctx.moveTo(xLine, 0);
              ctx.lineTo(xLine, chartDrawHeight);
              ctx.stroke();
              ctx.restore();
            }
          }
          ctx.restore();
          return;
        }

        if (toolId === 'sine_line') {
          const amp = Math.max(10, Math.abs(dy) || 24);
          const period = Math.max(24, Math.abs(dx));
          if (activeLineAlpha > 0) {
            ctx.globalAlpha = activeLineAlpha;
            ctx.beginPath();
            const steps = 48;
            for (let i = 0; i <= steps; i++) {
              const t = i / steps;
              const px = p0.x + dx * t;
              const py = p0.y + Math.sin(((px - p0.x) / period) * Math.PI * 2) * amp;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.stroke();
          }
          ctx.restore();
          return;
        }

        if (toolId === 'ghost_feed') {
          const gfCfg = normalizeGhostFeedConfig(stroke.ghostFeedConfig);
          const count = Math.max(6, Math.min(24, Math.round(Math.abs(dx) / 10)));
          const stepX = dx / count;
          const stepY = dy / count;
          const varianceFactor = Math.max(0.15, gfCfg.variance / 50);
          const amp = Math.max(8, Math.abs(dy) * 0.16 * varianceFactor, Math.min(24, gfCfg.avgHlMinticks / 400));
          const gfAlpha = Math.max(0.08, Math.min(1, 1 - gfCfg.transparency));
          ctx.save();
          ctx.lineWidth = Math.max(1, strokeLw.width);
          for (let i = 0; i < count; i++) {
            const cx = p0.x + (i + 0.5) * stepX;
            const prevY = p0.y + i * stepY + Math.sin(i * 1.15) * amp;
            const nextY = p0.y + (i + 1) * stepY + Math.sin((i + 1) * 1.15) * amp;
            const isBull = nextY <= prevY;
            const bodyTop = Math.min(prevY, nextY);
            const bodyH = Math.max(2, Math.abs(nextY - prevY));
            const cw = Math.max(3, Math.min(8, Math.abs(stepX) * 0.65));
            ctx.globalAlpha = gfAlpha;
            if (gfCfg.showWicks) {
              ctx.strokeStyle = gfCfg.wickColor;
              const wickTop = bodyTop - amp * 0.42;
              const wickBot = bodyTop + bodyH + amp * 0.42;
              ctx.beginPath();
              ctx.moveTo(cx, wickTop);
              ctx.lineTo(cx, wickBot);
              ctx.stroke();
            }
            ctx.fillStyle = isBull ? gfCfg.bullColor : gfCfg.bearColor;
            ctx.fillRect(cx - cw / 2, bodyTop, cw, bodyH);
            if (gfCfg.showBorders) {
              ctx.strokeStyle = isBull ? gfCfg.bullBorderColor : gfCfg.bearBorderColor;
              ctx.strokeRect(cx - cw / 2, bodyTop, cw, bodyH);
            }
          }
          ctx.restore();
          ctx.restore();
          return;
        }

        if (toolId === 'forecast') {
          const fcCfg = normalizeForecastConfig(stroke.forecastConfig);
          const pt0 = stroke.points[0];
          const pt1 = stroke.points[1];
          const p0Px = typeof pt0?.price === 'number' ? pt0.price : 0;
          const p1Px = typeof pt1?.price === 'number' ? pt1.price : 0;
          const activeCandles = sanitizedCandlesRef.current.length > 0 ? sanitizedCandlesRef.current : candlesRef.current;
          const lastCandle = activeCandles[activeCandles.length - 1];
          const lastClose = lastCandle?.close ?? p1Px;
          const lastCandleTime = typeof lastCandle?.time === 'number' ? lastCandle.time : 0;
          const targetTime = typeof pt1?.time === 'number' ? pt1.time : 0;
          const isSuccess = (p1Px >= p0Px && lastClose >= p1Px) || (p1Px < p0Px && lastClose <= p1Px);
          const isFail = !isSuccess && targetTime > 0 && lastCandleTime >= targetTime;

          ctx.save();
          if (activeLineAlpha > 0) {
            ctx.globalAlpha = activeLineAlpha;
            ctx.strokeStyle = stroke.color;
            ctx.lineWidth = strokeLw.width;
            ctx.setLineDash(strokeDash);
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
            drawArrowHead(p0.x, p0.y, p1.x, p1.y);
          }

          const drawForecastBadge = (
            cx: number,
            cy: number,
            label: string,
            bgCol: string,
            bgAlpha: number,
            borderCol: string,
            textCol: string
          ) => {
            ctx.save();
            ctx.setLineDash([]);
            ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
            const tw = ctx.measureText(label).width + 12;
            const bh = 18;
            ctx.fillStyle = bgCol;
            ctx.globalAlpha = bgAlpha;
            ctx.fillRect(cx - tw / 2, cy - bh / 2, tw, bh);
            ctx.globalAlpha = 1;
            ctx.strokeStyle = borderCol;
            ctx.lineWidth = 1;
            ctx.strokeRect(cx - tw / 2, cy - bh / 2, tw, bh);
            ctx.fillStyle = textCol;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(label, cx, cy);
            ctx.restore();
          };

          drawForecastBadge(
            p0.x,
            p0.y,
            formatPrice(p0Px, dec),
            fcCfg.sourceBgColor,
            fcCfg.sourceBgOpacity,
            fcCfg.sourceBorderColor,
            fcCfg.sourceTextColor
          );

          const diffPx = p1Px - p0Px;
          const pct = p0Px ? (diffPx / p0Px) * 100 : 0;
          const tgtLabel = `${formatPrice(p1Px, dec)} (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`;
          const outcomeBg = isSuccess
            ? fcCfg.successBgColor
            : isFail
              ? fcCfg.failBgColor
              : fcCfg.targetBgColor;
          const outcomeBgOp = isSuccess
            ? fcCfg.successBgOpacity
            : isFail
              ? fcCfg.failBgOpacity
              : fcCfg.targetBgOpacity;
          const outcomeTxt = isSuccess
            ? fcCfg.successTextColor
            : isFail
              ? fcCfg.failTextColor
              : fcCfg.targetTextColor;
          drawForecastBadge(
            p1.x,
            p1.y,
            tgtLabel,
            outcomeBg,
            outcomeBgOp,
            fcCfg.targetBorderColor,
            outcomeTxt
          );
          ctx.restore();
          ctx.restore();
          return;
        }

        if (toolId === 'curve') {
          const ctrlX = (p0.x + p1.x) / 2;
          const ctrlY = Math.min(p0.y, p1.y) - 42;
          ctx.globalAlpha = activeLineAlpha;
          ctx.beginPath();
          ctx.moveTo(p0.x, p0.y);
          ctx.quadraticCurveTo(ctrlX, ctrlY, p1.x, p1.y);
          ctx.stroke();
          ctx.restore();
          return;
        }

        if (toolId === 'arrow_marker') {
          const poly = getArrowMarkerPolygon(p0.x, p0.y, p1.x, p1.y, stroke.width);
          const arrowFillColor = resolveInk(stroke.fillColor || stroke.color);
          const arrowFillAlpha =
            stroke.fillEnabled === false
              ? 0
              : typeof stroke.fillOpacity === 'number'
                ? Math.max(0, Math.min(1, stroke.fillOpacity))
                : activeFillAlpha;

          ctx.save();
          if (poly.length >= 3) {
            ctx.beginPath();
            ctx.moveTo(poly[0].x, poly[0].y);
            for (let i = 1; i < poly.length; i++) {
              ctx.lineTo(poly[i].x, poly[i].y);
            }
            ctx.closePath();

            if (arrowFillAlpha > 0) {
              ctx.fillStyle = arrowFillColor;
              ctx.globalAlpha = arrowFillAlpha;
              ctx.fill();
            }

            if (stroke.showBorder !== false && activeLineAlpha > 0) {
              ctx.strokeStyle = resolveInk(stroke.color);
              ctx.lineWidth = strokeLw.width;
              ctx.lineJoin = 'miter';
              ctx.miterLimit = 4;
              ctx.setLineDash(strokeDash);
              ctx.globalAlpha = activeLineAlpha;
              ctx.stroke();
            }
          } else {
            ctx.beginPath();
            ctx.arc(p0.x, p0.y, 4, 0, Math.PI * 2);
            if (arrowFillAlpha > 0) {
              ctx.fillStyle = arrowFillColor;
              ctx.globalAlpha = arrowFillAlpha;
              ctx.fill();
            }
            if (stroke.showBorder !== false && activeLineAlpha > 0) {
              ctx.strokeStyle = resolveInk(stroke.color);
              ctx.lineWidth = strokeLw.width;
              ctx.setLineDash(strokeDash);
              ctx.globalAlpha = activeLineAlpha;
              ctx.stroke();
            }
          }
          ctx.restore();

          if (stroke.labelText && stroke.labelText.trim()) {
            ctx.save();
            ctx.globalAlpha = 1;
            ctx.fillStyle = activeTextColor;
            ctx.font = `${textFontPrefix}${textFontSize}px "Plus Jakarta Sans", sans-serif`;
            ctx.textAlign = stroke.textHAlign || 'center';
            ctx.textBaseline =
              stroke.textVAlign === 'bottom'
                ? 'top'
                : stroke.textVAlign === 'middle'
                  ? 'middle'
                  : 'bottom';
            const lx =
              stroke.textHAlign === 'left'
                ? p0.x
                : stroke.textHAlign === 'right'
                  ? p1.x
                  : (p0.x + p1.x) / 2;
            const ly =
              (stroke.textHAlign === 'left'
                ? p0.y
                : stroke.textHAlign === 'right'
                  ? p1.y
                  : (p0.y + p1.y) / 2) +
              (stroke.textVAlign === 'bottom' ? 12 : stroke.textVAlign === 'middle' ? 0 : -12);
            ctx.fillText(stroke.labelText.trim(), lx, ly);
            ctx.restore();
          }

          ctx.restore();
          return;
        }

        const isHorz = Math.abs(p1.y - p0.y) < 0.05;
        const isVert = Math.abs(p1.x - p0.x) < 0.05;
        const x0 = isVert ? snapStrokeCoord(p0.x, activeDpr, strokeLw.physicalPx) : p0.x;
        const x1 = isVert ? x0 : p1.x;
        const y0 = isHorz ? snapStrokeCoord(p0.y, activeDpr, strokeLw.physicalPx) : p0.y;
        const y1 = isHorz ? y0 : p1.y;

        if (toolId === 'trend_angle') {
          const rArc = Math.max(18, Math.min(48, Math.hypot(x1 - x0, y1 - y0) * 0.45));
          const ang = Math.atan2(y1 - y0, x1 - x0);
          ctx.save();
          ctx.setLineDash([4, 4]);
          ctx.globalAlpha = 0.65 * activeLineAlpha;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x0 + rArc + 16, y0);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.arc(x0, y0, rArc, ang < 0 ? ang : 0, ang < 0 ? 0 : ang);
          ctx.stroke();
          ctx.restore();
        }

        const segTrimmed = stroke.labelText?.trim() || '';
        const segFont = `${textFontPrefix}${textFontSize}px "Plus Jakarta Sans", sans-serif`;
        const segAlign: CanvasTextAlign = stroke.textHAlign || 'center';
        const segBaseline: CanvasTextBaseline =
          stroke.textVAlign === 'bottom'
            ? 'top'
            : stroke.textVAlign === 'middle'
              ? 'middle'
              : 'bottom';
        const segLx =
          stroke.textHAlign === 'left' ? x0 : stroke.textHAlign === 'right' ? x1 : (x0 + x1) / 2;
        const segLy =
          (stroke.textHAlign === 'left' ? y0 : stroke.textHAlign === 'right' ? y1 : (y0 + y1) / 2) +
          (stroke.textVAlign === 'bottom' ? 8 : stroke.textVAlign === 'middle' ? 0 : -7);
        const segCutout = segTrimmed
          ? measureLabelCutout(
              segTrimmed,
              segFont,
              segLx,
              segLy,
              segAlign,
              segBaseline,
              textFontSize,
              7,
              4
            )
          : null;

        ctx.save();
        if (segCutout) {
          applyTextCutoutClip([segCutout]);
        }
        ctx.globalAlpha = activeLineAlpha;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.restore();

        ctx.globalAlpha = 1;

        {
          const sItems = resolveStrokeStatsItems(stroke);
          const hasAnyStatsItem =
            sItems.priceRange ||
            sItems.percentChange ||
            sItems.pipsChange ||
            sItems.barsRange ||
            sItems.dateTimeRange ||
            sItems.distance ||
            sItems.angle;
          const isSelectedOrPreview =
            stroke.id === selectedStrokeIdRef.current ||
            currentPenStrokeRef.current?.id === stroke.id;
          const alwaysShow =
            typeof stroke.alwaysShowStats === 'boolean'
              ? stroke.alwaysShowStats
              : toolId === 'info_line' || toolId === 'trend_angle';

          if (hasAnyStatsItem && (alwaysShow || isSelectedOrPreview)) {
            const pt0 = stroke.points[0];
            const pt1 = stroke.points[1];
            const diffPx =
              typeof pt0?.price === 'number' && typeof pt1?.price === 'number'
                ? pt1.price - pt0.price
                : null;
            const pct = diffPx !== null && pt0?.price ? (diffPx / pt0.price) * 100 : null;
            const gran = granularityRef.current > 0 ? granularityRef.current : 60;
            const timeDiffSec =
              typeof pt0?.time === 'number' && typeof pt1?.time === 'number'
                ? Math.abs(pt1.time - pt0.time)
                : null;
            const barsCount = timeDiffSec !== null ? Math.max(0, Math.round(timeDiffSec / gran)) : null;
            const distPx = Math.round(Math.hypot(x1 - x0, y1 - y0));
            const angleDeg = (-Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;

            const rows: Array<{ icon: 'price' | 'bars' | 'angle'; text: string }> = [];

            const row1Segments: string[] = [];
            if (diffPx !== null) {
              const pricePart = sItems.priceRange
                ? `${diffPx > 0 ? '+' : ''}${formatPrice(diffPx, dec)}`
                : '';
              const pctPart =
                sItems.percentChange && pct !== null
                  ? `(${pct > 0 ? '+' : ''}${pct.toFixed(2).replace('.', ',')}%)`
                  : '';
              if (pricePart && pctPart) row1Segments.push(`${pricePart} ${pctPart}`);
              else if (pricePart) row1Segments.push(pricePart);
              else if (pctPart) row1Segments.push(pctPart);

              if (sItems.pipsChange) {
                const refLinePrice =
                  typeof pt0?.price === 'number' && pt0.price > 0
                    ? pt0.price
                    : typeof pt1?.price === 'number' && pt1.price > 0
                      ? pt1.price
                      : undefined;
                const pipStr = formatPipDifference(
                  diffPx,
                  dec,
                  symbolInfoRef.current.id,
                  symbolInfoRef.current.category,
                  { showSign: true, showUnit: false, referencePrice: refLinePrice }
                );
                row1Segments.push(pipStr);
              }
            }
            if (row1Segments.length > 0) {
              rows.push({ icon: 'price', text: row1Segments.join(', ') });
            }

            const row2Segments: string[] = [];
            let barDurStr = '';
            if (sItems.barsRange && barsCount !== null) {
              barDurStr += `${barsCount} bar`;
            }
            if (sItems.dateTimeRange && timeDiffSec !== null) {
              let dur = '';
              if (timeDiffSec < 60) dur = `${Math.round(timeDiffSec)}d`;
              else if (timeDiffSec < 3600) dur = `${Math.round(timeDiffSec / 60)}m`;
              else if (timeDiffSec < 86400) {
                const h = Math.floor(timeDiffSec / 3600);
                const m = Math.floor((timeDiffSec % 3600) / 60);
                dur = m > 0 ? `${h}j ${m}m` : `${h}j`;
              } else {
                const d = Math.floor(timeDiffSec / 86400);
                const h = Math.floor((timeDiffSec % 86400) / 3600);
                dur = h > 0 ? `${d}h ${h}j` : `${d}h`;
              }
              barDurStr = barDurStr ? `${barDurStr} (${dur})` : `(${dur})`;
            }
            if (barDurStr) row2Segments.push(barDurStr);
            if (sItems.distance) row2Segments.push(`jarak: ${distPx} px`);
            if (row2Segments.length > 0) {
              rows.push({ icon: 'bars', text: row2Segments.join(', ') });
            }

            if (sItems.angle) {
              const cleanDeg = Math.abs(angleDeg) < 0.005 ? 0 : angleDeg;
              rows.push({ icon: 'angle', text: `${cleanDeg.toFixed(2)}°` });
            }

            if (rows.length > 0) {
              ctx.save();
              const fontStr = '500 9.5px "Plus Jakarta Sans", sans-serif';
              ctx.font = fontStr;
              const padX = 8;
              const padY = 6;
              const iconSize = 12;
              const iconGap = 6;
              const rowHeight = 15;
              const rowGap = 2;

              let maxTextW = 0;
              for (const r of rows) {
                const w = ctx.measureText(r.text).width;
                if (w > maxTextW) maxTextW = w;
              }
              const cardW = Math.ceil(padX * 2 + iconSize + iconGap + maxTextW);
              const cardH = Math.ceil(padY * 2 + rows.length * rowHeight + Math.max(0, rows.length - 1) * rowGap);

              const pos = stroke.statsPosition || (toolId === 'info_line' ? 'center' : 'right');
              const minX = Math.min(x0, x1);
              const maxX = Math.max(x0, x1);
              const minY = Math.min(y0, y1);
              const maxY = Math.max(y0, y1);
              const midX = (x0 + x1) / 2;
              const midY = (y0 + y1) / 2;

              let cardX: number;
              let cardY: number;
              if (pos === 'left') {
                cardX = minX - cardW - 10;
                if (cardX < 8) cardX = minX + 10;
                cardY = midY - cardH / 2;
              } else if (pos === 'right') {
                cardX = maxX + 10;
                if (cardX + cardW > chartDrawWidth - 8) cardX = maxX - cardW - 10;
                cardY = midY - cardH / 2;
              } else if (pos === 'top') {
                cardX = midX - cardW / 2;
                cardY = minY - cardH - 10;
              } else if (pos === 'bottom') {
                cardX = midX - cardW / 2;
                cardY = maxY + 10;
              } else {
                cardX = midX + 12;
                if (cardX + cardW > chartDrawWidth - 8) {
                  cardX = midX - cardW - 12;
                }
                cardY = midY - cardH / 2;
              }

              const isStatsInView =
                maxX >= -16 && minX <= chartDrawWidth + 16 && maxY >= -16 && minY <= chartDrawHeight + 16;
              if (isStatsInView) {
                if (midX >= 0 && midX <= chartDrawWidth) {
                  cardX = Math.max(8, Math.min(Math.max(8, chartDrawWidth - cardW - 8), cardX));
                }
                if (midY >= 0 && midY <= chartDrawHeight) {
                  cardY = Math.max(52, Math.min(Math.max(52, chartDrawHeight - cardH - 12), cardY));
                }

                const isDarkBg = isDarkThemeRef.current;
                ctx.beginPath();
                if (typeof ctx.roundRect === 'function') {
                  ctx.roundRect(cardX, cardY, cardW, cardH, 2);
                } else {
                  ctx.rect(cardX, cardY, cardW, cardH);
                }
                ctx.fillStyle = isDarkBg ? 'rgba(30, 34, 45, 0.94)' : 'rgba(255, 255, 255, 0.95)';
                ctx.fill();

                ctx.lineWidth = 1;
                ctx.strokeStyle = isDarkBg ? 'rgba(209, 212, 220, 0.12)' : '#e5e5e5';
                ctx.stroke();

                const fg = isDarkBg ? '#f0f0f0' : '#131722';
                const iconColor = isDarkBg ? '#d4d4d4' : '#525866';

                rows.forEach((r, idx) => {
                  const ry = cardY + padY + idx * (rowHeight + rowGap);
                  const cy = ry + rowHeight / 2;
                  const ix = cardX + padX;

                  ctx.save();
                  ctx.strokeStyle = iconColor;
                  ctx.fillStyle = iconColor;
                  ctx.lineWidth = 1.3;
                  ctx.lineCap = 'round';
                  ctx.lineJoin = 'round';

                  if (r.icon === 'price') {
                    const cx = ix + iconSize / 2;
                    ctx.beginPath();
                    ctx.moveTo(ix + 2, cy - 6);
                    ctx.lineTo(ix + iconSize - 2, cy - 6);
                    ctx.moveTo(ix + 2, cy + 6);
                    ctx.lineTo(ix + iconSize - 2, cy + 6);
                    ctx.moveTo(cx, cy - 4);
                    ctx.lineTo(cx, cy + 4);
                    ctx.moveTo(cx - 2.3, cy - 2);
                    ctx.lineTo(cx, cy - 4.3);
                    ctx.lineTo(cx + 2.3, cy - 2);
                    ctx.moveTo(cx - 2.3, cy + 2);
                    ctx.lineTo(cx, cy + 4.3);
                    ctx.lineTo(cx + 2.3, cy + 2);
                    ctx.stroke();
                  } else if (r.icon === 'bars') {
                    ctx.beginPath();
                    ctx.moveTo(ix + 1.5, cy - 5.5);
                    ctx.lineTo(ix + 1.5, cy + 5.5);
                    ctx.moveTo(ix + iconSize - 1.5, cy - 5.5);
                    ctx.lineTo(ix + iconSize - 1.5, cy + 5.5);
                    ctx.moveTo(ix + 3.5, cy);
                    ctx.lineTo(ix + iconSize - 3.5, cy);
                    ctx.moveTo(ix + 5.5, cy - 2.3);
                    ctx.lineTo(ix + 3.3, cy);
                    ctx.lineTo(ix + 5.5, cy + 2.3);
                    ctx.moveTo(ix + iconSize - 5.5, cy - 2.3);
                    ctx.lineTo(ix + iconSize - 3.3, cy);
                    ctx.lineTo(ix + iconSize - 5.5, cy + 2.3);
                    ctx.stroke();
                  } else {
                    const vx = ix + 2;
                    const vy = cy + 5;
                    ctx.beginPath();
                    ctx.moveTo(vx, vy);
                    ctx.lineTo(ix + iconSize - 1, vy);
                    ctx.moveTo(vx, vy);
                    ctx.lineTo(ix + iconSize - 3, cy - 5.5);
                    ctx.stroke();
                    ctx.beginPath();
                    ctx.arc(vx, vy, 7.5, -Math.PI * 0.36, 0);
                    ctx.stroke();
                  }
                  ctx.restore();

                  ctx.font = fontStr;
                  ctx.fillStyle = fg;
                  ctx.textAlign = 'left';
                  ctx.textBaseline = 'middle';
                  ctx.fillText(r.text, ix + iconSize + iconGap, cy + 0.5);
                });
              }

              ctx.restore();
            }
          }
        }

        if (stroke.showPriceLabels && Math.max(x0, x1) >= 0 && Math.min(x0, x1) <= chartDrawWidth) {
          const tagCol = resolveInk(stroke.color);
          [
            { pt: stroke.points[0], py: y0 },
            { pt: stroke.points[1], py: y1 },
          ].forEach(({ pt, py }) => {
            if (typeof pt?.price !== 'number' || py < -12 || py > chartDrawHeight + 12) return;
            const pTxt = formatPrice(pt.price, dec);
            ctx.save();
            ctx.font = '600 9px "JetBrains Mono", monospace';
            const tw = ctx.measureText(pTxt).width + 8;
            const bh = 14;
            const bx = Math.max(4, chartDrawWidth - tw - 4);
            const by = py - bh / 2;
            ctx.fillStyle = tagCol;
            ctx.fillRect(bx, by, tw, bh);
            ctx.fillStyle = isColorLight(tagCol) ? '#131722' : '#ffffff';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(pTxt, bx + tw / 2, py);
            ctx.restore();
          });
        }

        if (segTrimmed) {
          ctx.fillStyle = activeTextColor;
          ctx.font = segFont;
          ctx.textAlign = segAlign;
          ctx.textBaseline = segBaseline;
          ctx.fillText(segTrimmed, segLx, segLy);
        }

        if (stroke.leftArrow === true) {
          drawArrowHead(x1, y1, x0, y0);
        }
        if (
          typeof stroke.rightArrow === 'boolean'
            ? stroke.rightArrow
            : stroke.type === 'arrow'
              ? stroke.arrowHead !== false
              : stroke.arrowHead === true
        ) {
          drawArrowHead(x0, y0, x1, y1);
        }

        ctx.restore();
        return;
      }

      // 9. Variable Multi-Point Path, Polyline, Brush, Highlighter
      if (toolId === 'highlighter') {
        ctx.globalAlpha = typeof stroke.lineOpacity === 'number' ? stroke.lineOpacity : typeof stroke.fillOpacity === 'number' ? stroke.fillOpacity : 0.25;
        ctx.lineWidth = Math.max(strokeLw.width * 2.6, 5);
      } else if (toolId === 'brush') {
        ctx.globalAlpha = typeof stroke.lineOpacity === 'number' ? stroke.lineOpacity : typeof stroke.fillOpacity === 'number' ? stroke.fillOpacity : 1;
      } else {
        ctx.globalAlpha = activeLineAlpha;
      }

      if (toolId === 'polyline' && screenPoints.length >= 3 && activeFillAlpha > 0) {
        ctx.save();
        ctx.fillStyle = activeFillColor;
        ctx.globalAlpha = activeFillAlpha;
        ctx.beginPath();
        screenPoints.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      if (stroke.showBorder !== false || toolId !== 'polyline') {
        ctx.beginPath();
        ctx.moveTo(screenPoints[0].x, screenPoints[0].y);

        if (toolId === 'path' || toolId === 'polyline' || screenPoints.length <= 3) {
          for (let i = 1; i < screenPoints.length; i++) {
            ctx.lineTo(screenPoints[i].x, screenPoints[i].y);
          }
          if (toolId === 'polyline' && screenPoints.length >= 3) {
            ctx.closePath();
          }
        } else {
          for (let i = 1; i < screenPoints.length - 1; i++) {
            const xc = (screenPoints[i].x + screenPoints[i + 1].x) / 2;
            const yc = (screenPoints[i].y + screenPoints[i + 1].y) / 2;
            ctx.quadraticCurveTo(screenPoints[i].x, screenPoints[i].y, xc, yc);
          }
          const last = screenPoints[screenPoints.length - 1];
          ctx.lineTo(last.x, last.y);
        }
        ctx.stroke();
      }

      if ((toolId === 'path' || stroke.arrowHead === true) && screenPoints.length >= 2) {
        const a = screenPoints[screenPoints.length - 2];
        const b = screenPoints[screenPoints.length - 1];
        drawArrowHead(a.x, a.y, b.x, b.y);
      }

      ctx.restore();
    };

    const renderPenCanvas = useCallback(() => {
      const canvas = penCanvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const measured = containerSizeRef.current;
      let width = measured.cssWidth;
      let height = measured.cssHeight;
      if (width <= 0 || height <= 0) {
        const rect = container.getBoundingClientRect();
        width = rect.width || container.clientWidth;
        height = rect.height || container.clientHeight;
      }
      if (width <= 0 || height <= 0) return;

      const adaptiveDpr = getAdaptiveChartDpr(width, height);
      const hasStrokes = penStrokesRef.current.length > 0 || currentPenStrokeRef.current !== null;
      const hasCrosshairOrSnap = activeCrosshairRef.current !== null || snapIndicatorRef.current !== null;
      const hasAiAnim =
        Boolean(aiDrawingAnimRef.current?.active) &&
        isSameSymbolId(aiDrawingAnimRef.current?.symbolId, symbolInfoRef.current.id);
      const hasOverlayContent = hasStrokes || hasCrosshairOrSnap || hasAiAnim;
      const prevMetrics = penSurfaceMetricsRef.current;

      const syncSelectionAxisBadges = (chartDrawW: number, chartH: number) => {
        const pBand = selectedPriceBandRef.current;
        const [pB0, pB1, pB2] = selectedPriceBadgeRefs.current;
        const tBand = selectedTimeBandRef.current;
        const [tB0, tB1] = selectedTimeBadgeRefs.current;

        const hideAllSel = () => {
          if (pBand) pBand.style.display = 'none';
          if (pB0) pB0.style.display = 'none';
          if (pB1) pB1.style.display = 'none';
          if (pB2) pB2.style.display = 'none';
          if (tBand) tBand.style.display = 'none';
          if (tB0) tB0.style.display = 'none';
          if (tB1) tB1.style.display = 'none';
        };

        const selId = selectedStrokeIdRef.current;
        if (
          !selId ||
          isPenDrawingActiveRef.current ||
          isCutModeRef.current ||
          activeCrosshairRef.current !== null ||
          isDraggingStrokeRef.current ||
          isNativeCrosshairActiveRef.current
        ) {
          hideAllSel();
          return;
        }
        const selStroke = penStrokesRef.current.find((s) => s.id === selId);
        if (!selStroke || selStroke.hidden || !isStrokeVisibleForGranularity(selStroke, granularityRef.current) || selStroke.points.length === 0) {
          hideAllSel();
          return;
        }

        const series = mainSeriesRef.current;
        const screenPts = selStroke.points.map((p) => resolveStrokePointScreen(p, series));
        const plotH = Math.max(1, chartH - 26);
        const curSettings = chartSettingsRef.current;
        const dec = curSettings.precision >= 0 ? curSettings.precision : symbolInfoRef.current.decimals;
        const tz = curSettings.timezone || 'Asia/Jakarta';
        const gran = granularityRef.current;
        const tid = selStroke.toolId || '';

        const priceEntries = screenPts
          .map((sp, i) => ({ y: sp.y, price: selStroke.points[i]?.price }))
          .filter((e): e is { y: number; price: number } => typeof e.price === 'number' && Number.isFinite(e.price) && Number.isFinite(e.y));

        const timeEntries = screenPts
          .map((sp, i) => ({ x: sp.x, time: selStroke.points[i]?.time }))
          .filter((e): e is { x: number; time: number } => typeof e.time === 'number' && Number.isFinite(e.time) && Number.isFinite(e.x));

        // Price axis highlight band & badges
        if (tid === 'long_position' || tid === 'short_position') {
          const posCfg = normalizePositionToolConfig(selStroke.positionConfig);
          const posGeo = getPositionScreenGeometry(selStroke, screenPts, (px) => {
            if (!series) return null;
            try {
              const y = series.priceToCoordinate(px);
              return typeof y === 'number' && !isNaN(y) ? y : null;
            } catch {
              return null;
            }
          });
          const topY = Math.min(posGeo.tpY, posGeo.slY);
          const botY = Math.max(posGeo.tpY, posGeo.slY);
          const spanPx = Math.abs(botY - topY);
          if (pBand) {
            if (spanPx >= 4) {
              const topPx = Math.max(0, Math.min(plotH, topY));
              const botPx = Math.max(0, Math.min(plotH, botY));
              pBand.style.top = `${Math.round(topPx)}px`;
              pBand.style.height = `${Math.max(2, Math.round(botPx - topPx))}px`;
              pBand.style.backgroundColor = 'rgba(234, 88, 12, 0.14)';
              pBand.style.display = 'block';
            } else {
              pBand.style.display = 'none';
            }
          }

          if (selStroke.showPriceLabels !== false) {
            const clampAxisY = (yVal: number) => Math.max(10, Math.min(plotH - 10, yVal));
            if (pB0) {
              pB0.textContent = formatPrice(posGeo.tpPrice, dec);
              pB0.style.top = `${Math.round(clampAxisY(posGeo.tpY))}px`;
              pB0.style.backgroundColor = posCfg.targetFillColor;
              pB0.style.display = 'flex';
            }
            if (pB1) {
              pB1.textContent = formatPrice(posGeo.entryPrice, dec);
              pB1.style.top = `${Math.round(clampAxisY(posGeo.entryY))}px`;
              pB1.style.backgroundColor = selStroke.color || getThemeDefaultDrawingColor(selStroke.toolId);
              pB1.style.display = 'flex';
            }
            if (pB2) {
              pB2.textContent = formatPrice(posGeo.slPrice, dec);
              pB2.style.top = `${Math.round(clampAxisY(posGeo.slY))}px`;
              pB2.style.backgroundColor = posCfg.stopFillColor;
              pB2.style.display = 'flex';
            }
          } else {
            if (pB0) pB0.style.display = 'none';
            if (pB1) pB1.style.display = 'none';
            if (pB2) pB2.style.display = 'none';
          }
        } else if (tid === 'vertical' || priceEntries.length === 0) {
          if (pBand) pBand.style.display = 'none';
          if (pB0) pB0.style.display = 'none';
          if (pB1) pB1.style.display = 'none';
          if (pB2) pB2.style.display = 'none';
        } else {
          if (pBand) pBand.style.backgroundColor = '';
          if (pB0) pB0.style.backgroundColor = '';
          if (pB1) pB1.style.backgroundColor = '';
          if (pB2) pB2.style.display = 'none';
          let lo = priceEntries[0];
          let hi = priceEntries[0];
          for (const e of priceEntries) {
            if (e.y < lo.y) lo = e;
            if (e.y > hi.y) hi = e;
          }
          const spanPx = Math.abs(hi.y - lo.y);
          if (pBand) {
            if (spanPx >= 6) {
              const topPx = Math.max(0, Math.min(plotH, lo.y));
              const botPx = Math.max(0, Math.min(plotH, hi.y));
              pBand.style.top = `${Math.round(topPx)}px`;
              pBand.style.height = `${Math.max(2, Math.round(botPx - topPx))}px`;
              pBand.style.display = 'block';
            } else {
              pBand.style.display = 'none';
            }
          }
          const loY = Math.max(10, Math.min(plotH - 10, lo.y));
          const hiY = Math.max(10, Math.min(plotH - 10, hi.y));
          if (pB0) {
            pB0.textContent = formatPrice(lo.price, dec);
            pB0.style.top = `${Math.round(loY)}px`;
            pB0.style.display = 'flex';
          }
          if (pB1) {
            if (spanPx >= 18 && Math.abs(hiY - loY) >= 20) {
              pB1.textContent = formatPrice(hi.price, dec);
              pB1.style.top = `${Math.round(hiY)}px`;
              pB1.style.display = 'flex';
            } else {
              pB1.style.display = 'none';
            }
          }
        }

        // Bottom time axis: always strictly ONE black time badge (matching crosshair)
        if (tBand) tBand.style.display = 'none';
        if (tB1) tB1.style.display = 'none';
        if (tid === 'horizontal' || tid === 'horizontal_ray' || timeEntries.length === 0) {
          if (tB0) tB0.style.display = 'none';
        } else if (tB0) {
          const anchorEntry = timeEntries[timeEntries.length - 1];
          tB0.textContent = formatCrosshairDateTime(Math.round(anchorEntry.time), tz, gran < 60);
          tB0.style.display = 'flex';
          const half0 = (tB0.offsetWidth || 132) / 2 + 2;
          const maxX0 = Math.max(half0, chartDrawW - half0);
          tB0.style.left = `${Math.round(Math.max(half0, Math.min(maxX0, anchorEntry.x)))}px`;
        }
      };

      const syncCrosshairBadges = (chartDrawW: number, chartH: number) => {
        syncSelectionAxisBadges(chartDrawW, chartH);
        const ch = activeCrosshairRef.current;
        const pBadge = crosshairPriceBadgeRef.current;
        const tBadge = crosshairTimeBadgeRef.current;
        if (!ch) {
          if (pBadge) pBadge.style.display = 'none';
          if (tBadge) tBadge.style.display = 'none';
          return;
        }
        const plotH = Math.max(1, chartH - 26);
        const clampedY = Math.max(10, Math.min(plotH - 10, ch.y));
        const curSettings = chartSettingsRef.current;
        const dec = curSettings.precision >= 0 ? curSettings.precision : symbolInfoRef.current.decimals;
        const tz = curSettings.timezone || 'Asia/Jakarta';
        const gran = granularityRef.current;

        if (pBadge) {
          if (typeof ch.price === 'number' && Number.isFinite(ch.price)) {
            pBadge.textContent = formatPrice(ch.price, dec);
            pBadge.style.top = `${Math.round(clampedY)}px`;
            pBadge.style.display = 'flex';
          } else {
            pBadge.style.display = 'none';
          }
        }
        if (tBadge) {
          if (typeof ch.time === 'number' && Number.isFinite(ch.time)) {
            tBadge.textContent = formatCrosshairDateTime(Math.round(ch.time), tz, gran < 60);
            tBadge.style.display = 'flex';
            const halfW = (tBadge.offsetWidth || 124) / 2 + 2;
            const clampedX = Math.max(halfW, Math.min(Math.max(halfW, chartDrawW - halfW), ch.x));
            tBadge.style.left = `${Math.round(clampedX)}px`;
          } else {
            tBadge.style.display = 'none';
          }
        }
      };

      const rightMargin = priceScaleWidthRef.current || 74;
      const chartDrawWidth = Math.max(0, width - rightMargin);

      if (
        !hasOverlayContent &&
        isPenCanvasCleanRef.current &&
        prevMetrics &&
        Math.abs(prevMetrics.cssWidth - width) < 0.1 &&
        Math.abs(prevMetrics.cssHeight - height) < 0.1 &&
        Math.abs(prevMetrics.dpr - adaptiveDpr) < 0.01 &&
        canvas.width === prevMetrics.targetW &&
        canvas.height === prevMetrics.targetH
      ) {
        syncCrosshairBadges(chartDrawWidth, height);
        selectionOverlaySyncRef.current?.();
        return;
      }

      const metrics = syncCanvasBackingStore(
        canvas,
        width,
        height,
        adaptiveDpr,
        measured.devicePixelBox
      );
      penSurfaceMetricsRef.current = metrics;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.setTransform(metrics.scaleX, 0, 0, metrics.scaleY, 0, 0);
      ctx.clearRect(0, 0, width + 2, height + 2);

      if (!hasOverlayContent) {
        isPenCanvasCleanRef.current = true;
        ctx.restore();
        syncCrosshairBadges(chartDrawWidth, height);
        selectionOverlaySyncRef.current?.();
        return;
      }

      isPenCanvasCleanRef.current = false;

      // STRICT CLIPPING TO CHART AREA: Never bleed into or overlap the right price scale
      ctx.beginPath();
      ctx.rect(0, 0, chartDrawWidth, height);
      ctx.clip();

      const chart = chartRef.current;
      const series = mainSeriesRef.current;
      const timeScale = chart ? chart.timeScale() : null;
      const affine = timeScale ? getTimeScaleAffine(timeScale) : null;

      const curSmc = smcSettingsRef.current;
      const activeSmcIds = getActiveSmcLayerIds(curSmc);
      const hiddenSmcSet = new Set(curSmc?.hiddenLayerIds || []);
      const visibleSmcIds =
        hideIndicatorsRef.current || !curSmc?.enabled || !smcDataRef.current
          ? []
          : activeSmcIds.filter((id) => !hiddenSmcSet.has(id));
      const unifiedTopToBottom = getUnifiedLayerTokens(
        curSmc?.layerOrder,
        activeSmcIds,
        penStrokesRef.current.map((s) => s.id)
      );
      const { smcCanvasTokens, penCanvasStrokeIds } = splitRenderStacks(
        unifiedTopToBottom,
        visibleSmcIds
      );
      const strokeById = new Map<string, PenStroke>(penStrokesRef.current.map((s) => [s.id, s]));
      const activeAiAnim =
        aiDrawingAnimRef.current &&
        aiDrawingAnimRef.current.active &&
        isSameSymbolId(aiDrawingAnimRef.current.symbolId, symbolInfoRef.current.id)
          ? aiDrawingAnimRef.current
          : null;
      const aiNowMs = activeAiAnim
        ? aiAnimPausedRef.current && aiAnimPausedAtMsRef.current !== null
          ? aiAnimPausedAtMsRef.current
          : performance.now()
        : 0;

      const activeAiAnimIdSet = activeAiAnim
        ? new Set(activeAiAnim.items.map((it) => it.stroke.id))
        : null;

      const singlePointAnnotationIds = new Set([
        'text',
        'anchored_text',
        'note',
        'callout',
        'comment',
        'price_label',
        'table',
        'pin',
        'flag',
        'signpost',
        'arrow_up',
        'arrow_down',
      ]);

      penCanvasStrokeIds.forEach((strokeId) => {
        const stroke = strokeById.get(strokeId);
        if (!stroke) return;
        ctx.save();
        try {
          if (activeAiAnim && activeAiAnimIdSet?.has(stroke.id)) {
            // For ai_sandbox diagrams, animate each individual primitive sequentially step-by-step
            if (stroke.toolId === 'ai_sandbox' && Array.isArray(stroke.sandboxShapes) && stroke.sandboxShapes.length > 0) {
              drawPenStroke(
                ctx,
                stroke,
                chart,
                series,
                affine,
                metrics.dpr,
                undefined,
                undefined,
                (shIdx) => getAiAnimSandboxShapeProgress(activeAiAnim, stroke.id, shIdx, aiNowMs)
              );
              return;
            }
            const progress = getAiAnimStrokeProgress(activeAiAnim, stroke.id, aiNowMs);
            if (progress <= 0.002) return;
            if (progress < 0.998) {
              // For forward-projected AI boxes, interpolate right edge smoothly to final projected bar so zero pop occurs at 100%
              let strokeForInterp = stroke;
              if (
                isAiForwardProjectedBox(stroke) &&
                stroke.points.length === 2
              ) {
                const activeCandles =
                  sanitizedCandlesRef.current.length > 0
                    ? sanitizedCandlesRef.current
                    : candlesRef.current;
                const gran = granularityRef.current > 0 ? granularityRef.current : 60;
                const barsForward =
                  typeof stroke.extendBarsForward === 'number' && stroke.extendBarsForward > 0
                    ? stroke.extendBarsForward
                    : 10;
                const lastCandle = activeCandles[activeCandles.length - 1];
                if (lastCandle) {
                  const targetProjTime = lastCandle.time + barsForward * gran;
                  const p0 = stroke.points[0];
                  const p1 = stroke.points[1];
                  const rightIdx =
                    (typeof p1.time === 'number' ? p1.time : 0) >=
                    (typeof p0.time === 'number' ? p0.time : 0)
                      ? 1
                      : 0;
                  const existingRightTime = stroke.points[rightIdx].time;
                  if (typeof existingRightTime === 'number' && targetProjTime > existingRightTime) {
                    const nextPts = stroke.points.map((pt, idx) =>
                      idx === rightIdx ? { ...pt, time: targetProjTime } : pt
                    );
                    strokeForInterp = {
                      ...stroke,
                      points: nextPts,
                      aiManuallyBounded: true,
                    };
                  }
                }
              }

              const animStroke = buildAiInterpolatedStroke(strokeForInterp, progress);
              if (!animStroke) return;

              if (stroke.toolId === 'horizontal' || stroke.toolId === 'horizontal_ray' || stroke.toolId === 'vertical') {
                const rawP0 = stroke.points[0] ? resolveStrokePointScreen(stroke.points[0], series) : null;
                ctx.beginPath();
                if (stroke.toolId === 'horizontal') {
                  const originX = rawP0 && Number.isFinite(rawP0.x) ? Math.max(0, Math.min(chartDrawWidth, rawP0.x)) : 0;
                  const lineProgress = Math.min(1, progress / 0.72);
                  const leftReveal = originX * (1 - lineProgress);
                  const rightReveal = originX + (chartDrawWidth - originX) * lineProgress;
                  ctx.rect(leftReveal - 4, 0, Math.max(8, rightReveal - leftReveal + 8), height);
                } else if (stroke.toolId === 'horizontal_ray' && rawP0 && Number.isFinite(rawP0.x)) {
                  const startX = Math.max(0, rawP0.x);
                  const lineProgress = Math.min(1, progress / 0.72);
                  const revealW = Math.max(2, (chartDrawWidth - startX) * lineProgress);
                  ctx.rect(startX - 4, 0, revealW + 8, height);
                } else {
                  ctx.rect(0, 0, chartDrawWidth, Math.max(12, height * Math.min(1, progress / 0.72)));
                }
                ctx.clip();
                drawPenStroke(ctx, animStroke, chart, series, affine, metrics.dpr);
                return;
              }

              drawPenStroke(ctx, animStroke, chart, series, affine, metrics.dpr);
              return;
            }
          }
          drawPenStroke(ctx, stroke, chart, series, affine, metrics.dpr);
        } catch (err) {
          console.error('[MasterFxChart] drawPenStroke failed:', stroke.id, stroke.toolId, err);
        } finally {
          ctx.restore();
        }
      });

      if (smcCanvasTokens.some((t) => t.startsWith('stroke:')) && isDraggingStrokeRef.current) {
        smcOverlayRenderRef.current?.();
      }

      if (currentPenStrokeRef.current) {
        drawPenStroke(ctx, currentPenStrokeRef.current, chart, series, affine, metrics.dpr);
      }

      if (activeCrosshairRef.current) {
        const ch = activeCrosshairRef.current;
        const plotH = Math.max(0, height - 26);
        const curSettings = chartSettingsRef.current;
        const isDarkCh = curSettings.theme === 'dark' || curSettings.theme === 'black';
        const chColor = curSettings.crosshairColor || (isDarkCh ? '#e5e5e5' : '#2a2e39');
        const chLw = snapHairlineWidth(1, metrics.dpr);
        const cx = snapStrokeCoord(ch.x, metrics.dpr, chLw.physicalPx);
        const cy = snapStrokeCoord(ch.y, metrics.dpr, chLw.physicalPx);

        ctx.save();
        ctx.strokeStyle = chColor;
        ctx.lineWidth = chLw.width;
        ctx.globalAlpha = 0.85;
        if (curSettings.crosshairStyle === 'solid') {
          ctx.setLineDash([]);
        } else if (curSettings.crosshairStyle === 'dotted') {
          ctx.setLineDash([2, 3]);
        } else {
          ctx.setLineDash([4, 4]);
        }

        ctx.beginPath();
        if (cx >= 0 && cx <= chartDrawWidth) {
          ctx.moveTo(cx, 0);
          ctx.lineTo(cx, plotH);
        }
        if (cy >= 0 && cy <= plotH) {
          ctx.moveTo(0, cy);
          ctx.lineTo(chartDrawWidth, cy);
        }
        ctx.stroke();

        ctx.restore();
      }

      if (snapIndicatorRef.current) {
        const ind = snapIndicatorRef.current;
        ctx.save();
        ctx.strokeStyle = '#ea580c';
        ctx.fillStyle = '#ffffff';
        ctx.lineWidth = snapHairlineWidth(1, metrics.dpr).width;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(ind.x, ind.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (ind.badge) {
          ctx.font = 'bold 9px "JetBrains Mono", monospace';
          const tw = ctx.measureText(ind.badge).width + 8;
          const bx = Math.min(chartDrawWidth - tw - 4, ind.x + 8);
          const by = Math.max(16, ind.y - 10);
          ctx.fillStyle = '#131722';
          ctx.fillRect(bx, by - 10, tw, 14);
          ctx.fillStyle = '#ffffff';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(ind.badge, bx + 4, by - 3);
        }
        ctx.restore();
      }

      if (activeAiAnim) {
        const isDarkAi =
          chartSettingsRef.current.theme === 'dark' || chartSettingsRef.current.theme === 'black';
        let stillRunning = false;
        ctx.save();
        try {
          stillRunning = renderAiDrawingAnimationOverlay({
            ctx,
            anim: activeAiAnim,
            nowMs: aiNowMs,
            chartDrawWidth,
            chartDrawHeight: height,
            isDark: isDarkAi,
            particles: aiSparkParticlesRef.current,
            cameraActionLabel: aiCameraActionLabelRef.current,
            paused: aiAnimPausedRef.current,
            resolvePointScreen: (stroke, ptIndex) => {
              const pt = stroke.points[ptIndex];
              if (!pt) return null;
              return resolveStrokePointScreen(pt, series);
            },
            resolvePriceY: (price) => {
              if (!series) return null;
              try {
                const y = series.priceToCoordinate(price);
                return typeof y === 'number' && Number.isFinite(y) ? y : null;
              } catch {
                return null;
              }
            },
            resolveSandboxShapeAnchor: (stroke, shapeIndex) => {
              const sh = stroke.sandboxShapes?.[shapeIndex];
              if (!sh || !sh.points || sh.points.length === 0) return null;
              const resolveAnchorPt = (a: { time?: number | null; price: number }) =>
                resolveStrokePointScreen(
                  { x: 0, y: 0, time: a.time ?? null, price: a.price, logical: null },
                  series
                );
              const a0 = sh.points[0];
              const p0 = resolveAnchorPt(a0);
              if (!p0) return null;
              if (sh.kind === 'level') {
                const hasStartTime = typeof a0.time === 'number' && a0.time > 0;
                const p1 = sh.points.length >= 2 ? resolveAnchorPt(sh.points[1]) : null;
                const rawX0 = p1 ? Math.min(p0.x, p1.x) : p0.x;
                const rawX1 = p1 ? Math.max(p0.x, p1.x) : p0.x + 120;
                const xStart = sh.extendLeft || !hasStartTime ? 12 : rawX0;
                const xEnd =
                  sh.extendRight === false
                    ? Math.max(xStart + 8, Math.min(chartDrawWidth - 12, rawX1))
                    : chartDrawWidth - 18;
                return { x0: xStart, y0: p0.y, x1: xEnd, y1: p0.y, isBox: false };
              }
              if (sh.kind === 'text' || sh.kind === 'badge' || sh.kind === 'callout' || sh.points.length < 2) {
                return { x0: p0.x, y0: p0.y, x1: p0.x, y1: p0.y, isBox: false, isPoint: true };
              }
              const pLast = resolveAnchorPt(sh.points[sh.points.length - 1]);
              if (!pLast) {
                return { x0: p0.x, y0: p0.y, x1: p0.x, y1: p0.y, isBox: false, isPoint: true };
              }
              if (sh.kind === 'zone' || sh.kind === 'rect') {
                const xMin = Math.min(p0.x, pLast.x);
                const xMax = Math.max(p0.x, pLast.x);
                return { x0: xMin, y0: p0.y, x1: xMax, y1: pLast.y, isBox: true };
              }
              if (sh.kind === 'ray' || sh.extendRight) {
                const dx = pLast.x - p0.x;
                const dy = pLast.y - p0.y;
                let ex = pLast.x;
                let ey = pLast.y;
                if (Math.abs(dx) > 0.5) {
                  const t = dx > 0 ? (chartDrawWidth - p0.x) / dx : (0 - p0.x) / dx;
                  if (t > 1) {
                    ex = p0.x + dx * t;
                    ey = p0.y + dy * t;
                  }
                }
                return { x0: p0.x, y0: p0.y, x1: ex, y1: ey, isBox: false };
              }
              return { x0: p0.x, y0: p0.y, x1: pLast.x, y1: pLast.y, isBox: false };
            },
          });
        } catch (err) {
          console.error('[MasterFxChart] renderAiDrawingAnimationOverlay error:', err);
          stillRunning = false;
        } finally {
          ctx.restore();
        }
        if (!stillRunning) {
          aiDrawingAnimRef.current = null;
          if (!aiCameraPlanRef.current || aiCameraPlanRef.current.cancelled) {
            aiCameraActionLabelRef.current = null;
          }
        }
      }

      ctx.restore();
      syncCrosshairBadges(chartDrawWidth, height);
      selectionOverlaySyncRef.current?.();
    }, [chartPointToCoord, getTimeScaleAffine, continuousLogicalToCoordinate, resolveStrokePointScreen]);

    renderPenCanvasRef.current = renderPenCanvas;

    const snapPointToCandleOHLC = useCallback(
      (
        rawX: number,
        rawY: number,
        mode: MagnetMode
      ): { x: number; y: number; time: number; price: number; label: string } | null => {
        if (mode === 'off') return null;
        const chart = chartRef.current;
        const series = mainSeriesRef.current;
        const activeCandles =
          sanitizedCandlesRef.current.length > 0 ? sanitizedCandlesRef.current : candlesRef.current;
        if (!chart || !series || activeCandles.length === 0) return null;

        try {
          const timeScale = chart.timeScale();
          const logical = continuousCoordinateToLogical(rawX, timeScale);
          if (logical === null || typeof logical !== 'number' || isNaN(logical)) return null;
          const idx = Math.max(0, Math.min(activeCandles.length - 1, Math.round(logical)));
          const candle = activeCandles[idx];
          if (!candle) return null;

          const candleX =
            timeScale.timeToCoordinate(candle.time as UTCTimestamp) ??
            continuousLogicalToCoordinate(idx, timeScale);
          if (candleX === null || typeof candleX !== 'number' || isNaN(candleX)) return null;

          const maxHorzDist = mode === 'strong' ? 48 : 30;
          if (Math.abs(rawX - candleX) > maxHorzDist) return null;

          const candidates = [
            { key: 'H', price: candle.high },
            { key: 'L', price: candle.low },
            { key: 'O', price: candle.open },
            { key: 'C', price: candle.close },
          ];

          let bestKey = 'C';
          let bestPrice = candle.close;
          let bestY = rawY;
          let bestDist = Infinity;

          for (const cand of candidates) {
            const py = series.priceToCoordinate(cand.price);
            if (typeof py === 'number' && !isNaN(py)) {
              const d = Math.abs(py - rawY);
              if (d < bestDist) {
                bestDist = d;
                bestKey = cand.key;
                bestPrice = cand.price;
                bestY = py;
              }
            }
          }

          if (bestDist === Infinity) return null;
          if (mode === 'weak' && bestDist > 26) return null;

          return {
            x: candleX,
            y: bestY,
            time: candle.time,
            price: bestPrice,
            label: bestKey,
          };
        } catch {
          return null;
        }
      },
      [continuousCoordinateToLogical, continuousLogicalToCoordinate]
    );

    const resolveLocalPoint = useCallback(
      (
        rawX: number,
        rawY: number,
        clampInside: boolean = false,
        anchorScreen?: { x: number; y: number } | null,
        allowMagnet: boolean = true
      ): PenPoint | null => {
        const canvas = penCanvasRef.current;
        const container = containerRef.current;
        if (!canvas && !container) return null;
        const rect = canvas?.getBoundingClientRect() || container?.getBoundingClientRect();
        const rightMargin = priceScaleWidthRef.current || 74;
        const cssW = containerSizeRef.current.cssWidth || container?.clientWidth || rect?.width || 0;
        const cssH = containerSizeRef.current.cssHeight || container?.clientHeight || rect?.height || 0;
        if (cssW <= 0 || cssH <= 0) return null;
        const chartDrawWidth = Math.max(0, cssW - rightMargin);
        const chartDrawHeight = Math.max(0, cssH - 26);
        const maxPlotY = chartDrawHeight > 40 ? chartDrawHeight : cssH;

        if (!clampInside && (rawX < 0 || rawX >= chartDrawWidth || rawY < 0 || rawY > maxPlotY)) {
          return null;
        }

        let x = clampInside ? Math.max(1, Math.min(Math.max(1, chartDrawWidth - 1), rawX)) : rawX;
        let y = clampInside ? Math.max(1, Math.min(Math.max(1, chartDrawHeight - 1), rawY)) : rawY;
        let nextSnapIndicator: { x: number; y: number; badge?: string } | null = null;
        let snappedOhlcTime: number | null = null;
        let snappedOhlcPrice: number | null = null;

        if (allowMagnet && magnetModeRef.current !== 'off') {
          const magnetHit = snapPointToCandleOHLC(x, y, magnetModeRef.current);
          if (magnetHit) {
            x = Math.max(1, Math.min(Math.max(1, chartDrawWidth - 1), magnetHit.x));
            y = Math.max(1, Math.min(Math.max(1, chartDrawHeight - 1), magnetHit.y));
            snappedOhlcTime = magnetHit.time;
            snappedOhlcPrice = magnetHit.price;
            nextSnapIndicator = { x, y, badge: magnetHit.label };
          }
        }

        if (anchorScreen && autoStraightenRef.current) {
          const snappedAngle = snapScreenPointTo45Deg(anchorScreen, { x, y });
          x = Math.max(1, Math.min(Math.max(1, chartDrawWidth - 1), snappedAngle.x));
          y = Math.max(1, Math.min(Math.max(1, chartDrawHeight - 1), snappedAngle.y));
          snappedOhlcTime = null;
          snappedOhlcPrice = null;
          nextSnapIndicator = { x, y, badge: `${snappedAngle.angleDeg}°` };
        }

        snapIndicatorRef.current = nextSnapIndicator;

        const series = mainSeriesRef.current;
        const chartPt = coordToChartPoint(x, y);
        let price: number | null = snappedOhlcPrice ?? chartPt?.price ?? null;
        if (price === null && series) {
          try {
            const p = series.coordinateToPrice(y);
            if (typeof p === 'number' && !isNaN(p)) price = p;
          } catch {}
        }

        return {
          x,
          y,
          time: snappedOhlcTime ?? chartPt?.time ?? coordXToChartTime(x) ?? null,
          price,
          logical: null,
        };
      },
      [coordToChartPoint, coordXToChartTime, snapPointToCandleOHLC]
    );

    const resolveClientPoint = useCallback(
      (
        clientX: number,
        clientY: number,
        clampInside: boolean = false,
        anchorScreen?: { x: number; y: number } | null,
        allowMagnet: boolean = true
      ): PenPoint | null => {
        const canvas = penCanvasRef.current;
        const container = containerRef.current;
        const target = canvas || container;
        if (!target) return null;
        const rect = target.getBoundingClientRect();
        return resolveLocalPoint(
          clientX - rect.left,
          clientY - rect.top,
          clampInside,
          anchorScreen,
          allowMagnet
        );
      },
      [resolveLocalPoint]
    );

    // Sync Crosshair-First initial target when entering a non-freehand drawing tool
    useEffect(() => {
      const spec = getToolPointSpec(activeDrawingToolId, penDrawType);
      if (!isPenMode) {
        penPlacedPointsRef.current = [];
        lastPolyTapRef.current = null;
        currentPenStrokeRef.current = null;
        snapIndicatorRef.current = null;
        hasAimedPointRef.current = false;
        setDrawingStepState((prev) =>
          prev.placedCount === 0 && !prev.hasAimed ? prev : { placedCount: 0, hasAimed: false }
        );
        if (!isDraggingStrokeRef.current) {
          activeCrosshairRef.current = null;
        }
        setNativeCrosshairHidden(isDraggingStrokeRef.current);
        renderPenCanvas();
        const raf = requestAnimationFrame(() => renderPenCanvas());
        return () => cancelAnimationFrame(raf);
      }

      if (!isCutMode && !isPenToolbarOpen && !spec.isFreehand) {
        setNativeCrosshairHidden(true);
        const container = containerRef.current;
        const cssW = containerSizeRef.current.cssWidth || container?.clientWidth || 0;
        const cssH = containerSizeRef.current.cssHeight || container?.clientHeight || 0;
        const rightMargin = priceScaleWidthRef.current || 74;
        const chartDrawWidth = Math.max(40, cssW - rightMargin);
        const plotH = Math.max(40, cssH - 26);

        if (cssW > 0 && cssH > 0) {
          const existingCh = activeCrosshairRef.current;
          const targetX = existingCh ? existingCh.x : Math.round(chartDrawWidth * 0.5);
          const targetY = existingCh ? existingCh.y : Math.round(plotH * 0.46);
          const lastPlaced =
            penPlacedPointsRef.current.length > 0
              ? penPlacedPointsRef.current[penPlacedPointsRef.current.length - 1]
              : null;
          const anchorScreen = lastPlaced
            ? resolveStrokePointScreen(lastPlaced, mainSeriesRef.current)
            : null;
          const initPt = resolveLocalPoint(targetX, targetY, true, anchorScreen, true);
          if (initPt) {
            activeCrosshairRef.current = {
              x: initPt.x,
              y: initPt.y,
              price: initPt.price ?? null,
              time: initPt.time ?? null,
            };
          }
        }
      } else {
        if (!isDraggingStrokeRef.current) {
          activeCrosshairRef.current = null;
        }
        setNativeCrosshairHidden(isDraggingStrokeRef.current);
      }

      renderPenCanvas();
      smcOverlayRenderRef.current?.();
      const raf = requestAnimationFrame(() => {
        renderPenCanvas();
        smcOverlayRenderRef.current?.();
      });
      return () => cancelAnimationFrame(raf);
    }, [
      isPenMode,
      isCutMode,
      isPenToolbarOpen,
      penDrawType,
      activeDrawingToolId,
      penArrowEnabled,
      autoStraighten,
      magnetMode,
      penFibConfig,
      penStrokes,
      granularity,
      candles,
      renderPenCanvas,
      resolveLocalPoint,
      resolveStrokePointScreen,
      setNativeCrosshairHidden,
    ]);

    const commitNewPenStroke = useCallback(
      (finishedStroke: PenStroke) => {
        penPlacedPointsRef.current = [];
        lastPolyTapRef.current = null;
        currentPenStrokeRef.current = null;
        snapIndicatorRef.current = null;
        activeCrosshairRef.current = null;
        hasAimedPointRef.current = false;
        setDrawingStepState({ placedCount: 0, hasAimed: false });

        const withSnap: PenStroke =
          autoStraightenRef.current && supportsAngleSnap(finishedStroke.toolId, finishedStroke.type)
            ? { ...finishedStroke, angleSnap: true }
            : finishedStroke;

        if (ENGINE_TEXT_ANNOTATION_TOOLS.has(withSnap.toolId || '')) {
          if (!stayInDrawingModeRef.current) {
            setIsPenMode(false);
          }
          setPendingTextAnnotation({
            stroke: withSnap,
            text: '',
            placeholder: `Ketik ${getDrawingToolLabel(withSnap.toolId, withSnap.type).toLowerCase()}...`,
          });
          renderPenCanvas();
          return;
        }

        const finishedSpec = getToolPointSpec(withSnap.toolId, withSnap.type);
        const beforeStrokes = cloneStrokes(penStrokesRef.current);
        const nextStrokes = [...penStrokesRef.current, withSnap];
        penStrokesRef.current = nextStrokes;
        setPenStrokes(nextStrokes);
        persistPenStrokes(nextStrokes);
        const toolLabel = getDrawingToolLabel(withSnap.toolId, withSnap.type);
        recordChartHistory({
          kind: 'strokes',
          label: `Tambah ${toolLabel}`,
          originalLabel: `Create ${toolLabel}`,
          beforeStrokes,
          afterStrokes: cloneStrokes(nextStrokes),
        });
        if (stayInDrawingModeRef.current) {
          setSelectedStrokeId(null);
        } else {
          setIsPenMode(false);
          if (finishedSpec.isFreehand) {
            setSelectedStrokeId(null);
          } else {
            setDrawingToolbarVisible(true);
            setSelectedStrokeId(withSnap.id);
          }
        }
        renderPenCanvas();
      },
      [persistPenStrokes, recordChartHistory, renderPenCanvas, setDrawingToolbarVisible, setIsPenMode]
    );

    const finalizeVariablePenStroke = useCallback(() => {
      const pts = penPlacedPointsRef.current;
      if (pts.length < 2) {
        penPlacedPointsRef.current = [];
        lastPolyTapRef.current = null;
        currentPenStrokeRef.current = null;
        snapIndicatorRef.current = null;
        activeCrosshairRef.current = null;
        hasAimedPointRef.current = false;
        setDrawingStepState({ placedCount: 0, hasAimed: false });
        if (!stayInDrawingModeRef.current) {
          setIsPenMode(false);
        }
        renderPenCanvas();
        return;
      }
      const draft = currentPenStrokeRef.current;
      const baseFinished: PenStroke = {
        id: draft?.id || `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        color: draft?.color || getThemeDefaultDrawingColor(draft?.toolId || activeDrawingToolId),
        width: draft?.width || penWidth,
        type: draft?.type || penDrawType,
        toolId: draft?.toolId || activeDrawingToolId,
        arrowHead: draft?.arrowHead ?? (activeDrawingToolId === 'path'),
        points: pts,
      };
      const finished = draft
        ? {
            ...draft,
            id: baseFinished.id,
            points: pts,
          }
        : applyLastToolStyleToStroke(
            baseFinished,
            loadLastToolStyle(baseFinished.toolId, baseFinished.type)
          );
      commitNewPenStroke(finished);
    }, [activeDrawingToolId, commitNewPenStroke, getThemeDefaultDrawingColor, penDrawType, penWidth, renderPenCanvas, setIsPenMode]);

    const handleCancelActiveDrawing = useCallback(() => {
      penPlacedPointsRef.current = [];
      lastPolyTapRef.current = null;
      currentPenStrokeRef.current = null;
      snapIndicatorRef.current = null;
      activeCrosshairRef.current = null;
      hasAimedPointRef.current = false;
      setDrawingStepState({ placedCount: 0, hasAimed: false });
      setIsPenMode(false);
      renderPenCanvas();
    }, [renderPenCanvas, setIsPenMode]);

    // TradingView Brush / Highlighter freehand capture: press-and-drag draws smoothly without panning chart
    useEffect(() => {
      const container = containerRef.current;
      const spec = getToolPointSpec(activeDrawingToolId, penDrawType);
      if (!container || !isPenMode || isCutMode || isPenToolbarOpen || !spec.isFreehand) return;

      let activeFreehandCleanup: (() => void) | null = null;

      const handleFreehandPointerDown = (e: PointerEvent) => {
        if (!e.isPrimary) return;
        const targetEl = e.target as HTMLElement | null;
        if (
          targetEl?.closest(
            'button, input, textarea, select, form, #drawing_floating_toolbar, #favorite_drawing_tools_bar'
          )
        ) {
          return;
        }
        const startPt = resolveClientPoint(e.clientX, e.clientY, false, null, false);
        if (!startPt) return;

        // Intercept before lightweight-charts receives pointerdown so chart stays still during brush stroke
        e.stopPropagation();
        e.preventDefault();

        const chart = chartRef.current;
        if (chart) {
          try {
            chart.applyOptions({ handleScroll: false, handleScale: false });
          } catch {}
        }

        const activePointerId = e.pointerId;
        const baseFreehandStroke: PenStroke = {
          id: `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          color: getThemeDefaultDrawingColor(activeDrawingToolId),
          width: activeDrawingToolId === 'highlighter' ? 5 : penWidth,
          fillOpacity: activeDrawingToolId === 'highlighter' ? 0.25 : undefined,
          type: 'free',
          toolId: activeDrawingToolId,
          arrowHead: false,
          points: [startPt],
        };
        const draftStroke = applyLastToolStyleToStroke(
          baseFreehandStroke,
          loadLastToolStyle(activeDrawingToolId, 'free')
        );
        currentPenStrokeRef.current = draftStroke;
        penPlacedPointsRef.current = [startPt];
        hasAimedPointRef.current = true;
        setDrawingStepState({ placedCount: 1, hasAimed: true });
        renderPenCanvasRef.current?.();

        const blockTouchScroll = (te: TouchEvent) => {
          te.stopPropagation();
          if (te.cancelable) te.preventDefault();
        };

        const onMove = (ev: PointerEvent) => {
          if (ev.pointerId !== activePointerId) return;
          const nextPt = resolveClientPoint(ev.clientX, ev.clientY, true, null, false);
          if (!nextPt || !currentPenStrokeRef.current) return;
          const pts = currentPenStrokeRef.current.points;
          const last = pts[pts.length - 1];
          if (!last || Math.hypot(nextPt.x - last.x, nextPt.y - last.y) >= 2.5) {
            pts.push(nextPt);
            penPlacedPointsRef.current = pts;
            schedulePenCanvasRender();
          }
        };

        const cleanupListeners = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', finishFreehand);
          window.removeEventListener('pointercancel', finishFreehand);
          container.removeEventListener('touchmove', blockTouchScroll, { capture: true });
          activeFreehandCleanup = null;
          if (chart) {
            try {
              chart.applyOptions({
                handleScroll: isCutModeRef.current
                  ? false
                  : {
                      mouseWheel: true,
                      pressedMouseMove: true,
                      horzTouchDrag: true,
                      vertTouchDrag: true,
                    },
                handleScale: isCutModeRef.current
                  ? false
                  : {
                      axisPressedMouseMove: true,
                      mouseWheel: true,
                      pinch: true,
                      axisDoubleClickReset: true,
                    },
              });
            } catch {}
          }
        };

        const finishFreehand = (ev: PointerEvent) => {
          if (ev.pointerId !== activePointerId) return;
          cleanupListeners();

          const finished = currentPenStrokeRef.current;
          if (!finished || finished.points.length === 0) {
            penPlacedPointsRef.current = [];
            currentPenStrokeRef.current = null;
            snapIndicatorRef.current = null;
            hasAimedPointRef.current = false;
            setDrawingStepState({ placedCount: 0, hasAimed: false });
            renderPenCanvasRef.current?.();
            return;
          }

          if (finished.points.length === 1) {
            const p = finished.points[0];
            finished.points.push({
              ...p,
              x: p.x + 2,
              y: p.y + 2,
            });
          } else if (autoStraightenRef.current && finished.points.length >= 2) {
            const series = mainSeriesRef.current;
            const p0 = finished.points[0];
            const pEnd = finished.points[finished.points.length - 1];
            const s0 = resolveStrokePointScreen(p0, series);
            const sEnd = resolveStrokePointScreen(pEnd, series);
            const snapped = snapScreenPointTo45Deg(s0, sEnd);
            const mapped = coordToChartPoint(snapped.x, snapped.y);
            finished.points = [
              p0,
              {
                x: snapped.x,
                y: snapped.y,
                time: mapped?.time ?? pEnd.time ?? null,
                price: mapped?.price ?? pEnd.price ?? null,
                logical: null,
              },
            ];
            finished.angleSnap = true;
          }
          commitNewPenStroke(finished);
        };

        activeFreehandCleanup = cleanupListeners;
        container.addEventListener('touchmove', blockTouchScroll, { capture: true, passive: false });
        window.addEventListener('pointermove', onMove, { passive: true });
        window.addEventListener('pointerup', finishFreehand);
        window.addEventListener('pointercancel', finishFreehand);
      };

      container.addEventListener('pointerdown', handleFreehandPointerDown, { capture: true });
      return () => {
        activeFreehandCleanup?.();
        container.removeEventListener('pointerdown', handleFreehandPointerDown, { capture: true });
      };
    }, [
      activeDrawingToolId,
      penDrawType,
      isPenMode,
      isCutMode,
      isPenToolbarOpen,
      penColor,
      penWidth,
      resolveClientPoint,
      resolveStrokePointScreen,
      coordToChartPoint,
      schedulePenCanvasRender,
      commitNewPenStroke,
    ]);

    // Crosshair-First Drawing Mode with Two-Point (and Multi-Point) Anchor Placement
    // Touch/mouse dragging aims the Crosshair smoothly without committing prematurely;
    // tapping or pressing "Pasang" places Anchor 1 first, keeps Crosshair active with live preview,
    // and tapping / pressing "Pasang" again places Anchor 2 (or subsequent points) to commit.
    useEffect(() => {
      const container = containerRef.current;
      const spec = getToolPointSpec(activeDrawingToolId, penDrawType);
      if (!container || !isPenMode || isCutMode || isPenToolbarOpen || spec.isFreehand) {
        return;
      }

      const cachedToolStyle = loadLastToolStyle(activeDrawingToolId, penDrawType);
      activeLastToolStyleRef.current = cachedToolStyle;

      const buildDraftStroke = (
        pts: PenPoint[],
        existingId?: string,
        tpPrice?: number | null,
        slPrice?: number | null
      ): PenStroke =>
        applyLastToolStyleToStroke(
          {
            id: existingId || `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            color: getThemeDefaultDrawingColor(activeDrawingToolId),
            width: spec.isPositionTool ? 1 : penWidth,
            type: penDrawType,
            toolId: activeDrawingToolId,
            arrowHead:
              activeDrawingToolId === 'path' ||
              (penDrawType === 'arrow' ? penArrowEnabled : false),
            fibConfig: spec.supportsFib ? JSON.parse(JSON.stringify(penFibConfig)) : undefined,
            positionConfig: spec.isPositionTool ? buildThemePositionConfig() : undefined,
            showPriceLabels: spec.isPositionTool ? true : undefined,
            tpPrice: tpPrice ?? null,
            slPrice: slPrice ?? null,
            points: pts,
          },
          cachedToolStyle
        );

      const computePositionExtra = (pt: PenPoint) => {
        let tpPrice: number | null = null;
        let slPrice: number | null = null;
        let extraPoints: PenPoint[] = [pt];
        if (spec.isPositionTool && typeof pt.price === 'number') {
          const isLong = activeDrawingToolId !== 'short_position';
          const activeCandles =
            sanitizedCandlesRef.current.length > 0
              ? sanitizedCandlesRef.current
              : candlesRef.current;
          const recent = activeCandles.slice(-20);
          const avgRange =
            recent.length > 0
              ? recent.reduce((acc, c) => acc + Math.abs(c.high - c.low), 0) / recent.length
              : pt.price * 0.004;
          const step = Math.max(avgRange * 1.4, pt.price * 0.0025);
          tpPrice = isLong ? pt.price + step * 2 : pt.price - step * 2;
          slPrice = isLong ? pt.price - step : pt.price + step;
          const gran = granularityRef.current > 0 ? granularityRef.current : 60;
          if (typeof pt.time === 'number') {
            extraPoints = [pt, { ...pt, time: pt.time + gran * 10, price: tpPrice }];
          }
        }
        return { tpPrice, slPrice, extraPoints };
      };

      const syncPreviewAtCrosshair = (chPt: PenPoint | null) => {
        const draftId =
          currentPenStrokeRef.current?.id ||
          `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const placed = penPlacedPointsRef.current;
        if (!chPt) {
          currentPenStrokeRef.current = placed.length > 0 ? buildDraftStroke(placed, draftId) : null;
          return;
        }
        if (spec.maxPoints === 1) {
          const pos = computePositionExtra(chPt);
          currentPenStrokeRef.current = buildDraftStroke(
            pos.extraPoints,
            draftId,
            pos.tpPrice,
            pos.slPrice
          );
        } else if (placed.length > 0) {
          currentPenStrokeRef.current = buildDraftStroke([...placed, chPt], draftId);
        } else {
          currentPenStrokeRef.current = null;
        }
      };

      // Ensure 1-point live preview tracks the current crosshair right away
      if (activeCrosshairRef.current && spec.maxPoints === 1 && !currentPenStrokeRef.current) {
        const initialPt = resolveLocalPoint(
          activeCrosshairRef.current.x,
          activeCrosshairRef.current.y,
          true,
          null,
          true
        );
        syncPreviewAtCrosshair(initialPt);
        renderPenCanvasRef.current?.();
      }

      const placeAnchorPoint = (anchorPt: PenPoint, eventClientX?: number, eventClientY?: number) => {
        const draftId =
          currentPenStrokeRef.current?.id ||
          `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const existing = [...penPlacedPointsRef.current];

        activeCrosshairRef.current = {
          x: anchorPt.x,
          y: anchorPt.y,
          price: anchorPt.price ?? null,
          time: anchorPt.time ?? null,
        };

        // Case A: 1-Point tool -> place and commit
        if (spec.maxPoints === 1) {
          if (activeDrawingToolId === 'image_stamp') {
            const boxPts = buildImageBoxPoints(anchorPt.x, anchorPt.y, 140, 86, anchorPt.time, anchorPt.price);
            commitNewPenStroke(buildDraftStroke(boxPts, draftId));
            return;
          }
          const pos = computePositionExtra(anchorPt);
          commitNewPenStroke(
            buildDraftStroke(pos.extraPoints, draftId, pos.tpPrice, pos.slPrice)
          );
          return;
        }

        // Case B: Variable-point tools (Path / Polyline)
        if (spec.isVariablePoly) {
          const now = Date.now();
          if (
            typeof eventClientX === 'number' &&
            typeof eventClientY === 'number' &&
            existing.length >= spec.minPoints
          ) {
            const prevTap = lastPolyTapRef.current;
            const isDoubleTap =
              prevTap !== null &&
              now - prevTap.time < 340 &&
              Math.hypot(eventClientX - prevTap.x, eventClientY - prevTap.y) <= 18;
            if (isDoubleTap) {
              finalizeVariablePenStroke();
              return;
            }
          }

          if (activeDrawingToolId === 'polyline' && existing.length >= 3) {
            const firstScreen = resolveStrokePointScreen(existing[0], mainSeriesRef.current);
            if (Math.hypot(anchorPt.x - firstScreen.x, anchorPt.y - firstScreen.y) <= 18) {
              finalizeVariablePenStroke();
              return;
            }
          }

          if (typeof eventClientX === 'number' && typeof eventClientY === 'number') {
            lastPolyTapRef.current = { x: eventClientX, y: eventClientY, time: now };
          }
          const nextPts = [...existing, anchorPt];
          if (nextPts.length >= spec.maxPoints) {
            commitNewPenStroke(buildDraftStroke(nextPts, draftId));
            return;
          }
          penPlacedPointsRef.current = nextPts;
          currentPenStrokeRef.current = buildDraftStroke([...nextPts, anchorPt], draftId);
          hasAimedPointRef.current = false;
          setDrawingStepState({ placedCount: nextPts.length, hasAimed: false });
          renderPenCanvasRef.current?.();
          return;
        }

        // Case C: Fixed 2-7 point tools (Trendline, Fib, Rectangle, Channel, Pitchfork, XABCD, etc.)
        const nextPts = [...existing, anchorPt];
        if (nextPts.length >= spec.maxPoints) {
          commitNewPenStroke(buildDraftStroke(nextPts, draftId));
          return;
        }

        // Anchor 1 (or intermediate vertex) placed: keep Crosshair active for aiming next anchor!
        penPlacedPointsRef.current = nextPts;
        currentPenStrokeRef.current = buildDraftStroke([...nextPts, anchorPt], draftId);
        hasAimedPointRef.current = false;
        setDrawingStepState({ placedCount: nextPts.length, hasAimed: false });
        renderPenCanvasRef.current?.();
      };

      let activeDrawCleanup: (() => void) | null = null;

      const handleInteractiveDrawPointerDown = (e: PointerEvent) => {
        if (!e.isPrimary) return;
        const targetEl = e.target as HTMLElement | null;
        if (
          targetEl?.closest(
            'button, input, textarea, select, form, #drawing_floating_toolbar, #favorite_drawing_tools_bar'
          )
        ) {
          return;
        }

        const rect = (penCanvasRef.current || container).getBoundingClientRect();
        const rawLocalX = e.clientX - rect.left;
        const rawLocalY = e.clientY - rect.top;
        const rightMargin = priceScaleWidthRef.current || 74;
        const cssW = containerSizeRef.current.cssWidth || container.clientWidth || rect.width;
        const cssH = containerSizeRef.current.cssHeight || container.clientHeight || rect.height;
        const chartDrawWidth = Math.max(0, cssW - rightMargin);
        const chartDrawHeight = Math.max(0, cssH - 26);
        const maxPlotY = chartDrawHeight > 40 ? chartDrawHeight : cssH;

        if (rawLocalX < 0 || rawLocalX >= chartDrawWidth || rawLocalY < 0 || rawLocalY > maxPlotY) {
          return;
        }

        // Intercept before Lightweight Charts so touch dragging aims Crosshair instead of panning chart
        e.stopPropagation();
        e.preventDefault();

        const chart = chartRef.current;
        if (chart) {
          try {
            chart.clearCrosshairPosition();
          } catch {}
        }

        const activePointerId = e.pointerId;
        const isMouse = e.pointerType === 'mouse';
        const startClientX = e.clientX;
        const startClientY = e.clientY;
        const startChX = activeCrosshairRef.current?.x ?? rawLocalX;
        const startChY = activeCrosshairRef.current?.y ?? rawLocalY;

        const existing = [...penPlacedPointsRef.current];
        const lastExisting = existing.length > 0 ? existing[existing.length - 1] : null;
        const existingAnchorScreen = lastExisting
          ? resolveStrokePointScreen(lastExisting, mainSeriesRef.current)
          : null;

        let hasDragged = false;

        const blockTouchScroll = (te: TouchEvent) => {
          const teTarget = te.target as HTMLElement | null;
          if (
            teTarget?.closest(
              'button, input, textarea, select, form, #drawing_floating_toolbar, #favorite_drawing_tools_bar'
            )
          ) {
            return;
          }
          te.stopPropagation();
          if (te.cancelable) te.preventDefault();
        };

        const onMove = (ev: PointerEvent) => {
          if (ev.pointerId !== activePointerId) return;
          const dist = Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY);
          if (!hasDragged && dist >= 7) {
            hasDragged = true;
          }
          if (!hasDragged) return;

          let movedPt: PenPoint | null = null;
          if (isMouse) {
            movedPt = resolveClientPoint(
              ev.clientX,
              ev.clientY,
              true,
              existing.length > 0 ? existingAnchorScreen : null,
              true
            );
          } else {
            // Smooth relative delta aiming on touch so fingertip never obscures the crosshair target
            const aimX = startChX + (ev.clientX - startClientX);
            const aimY = startChY + (ev.clientY - startClientY);
            movedPt = resolveLocalPoint(
              aimX,
              aimY,
              true,
              existing.length > 0 ? existingAnchorScreen : null,
              true
            );
          }

          if (!movedPt) return;

          try {
            chart?.clearCrosshairPosition();
          } catch {}

          activeCrosshairRef.current = {
            x: movedPt.x,
            y: movedPt.y,
            price: movedPt.price ?? null,
            time: movedPt.time ?? null,
          };

          if (!hasAimedPointRef.current) {
            hasAimedPointRef.current = true;
            setDrawingStepState((prev) => (prev.hasAimed ? prev : { ...prev, hasAimed: true }));
          }

          syncPreviewAtCrosshair(movedPt);
          schedulePenCanvasRender();
        };

        const cleanupListeners = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onCancel);
          container.removeEventListener('touchmove', blockTouchScroll, { capture: true });
          activeDrawCleanup = null;
        };

        const onCancel = (ev: PointerEvent) => {
          if (ev.pointerId !== activePointerId) return;
          cleanupListeners();
          renderPenCanvasRef.current?.();
        };

        const onUp = (ev: PointerEvent) => {
          if (ev.pointerId !== activePointerId) return;
          cleanupListeners();

          // Dragging ONLY aims/positions the Crosshair; lifting finger leaves Crosshair parked cleanly
          if (hasDragged) {
            renderPenCanvasRef.current?.();
            return;
          }

          // Tap / Click places the Anchor point!
          const currentCh = activeCrosshairRef.current;

          let tapPt: PenPoint | null = null;
          if (!isMouse && currentCh) {
            // On touch: tapping ANYWHERE on the chart drops the anchor right at the aimed Crosshair position
            tapPt = resolveLocalPoint(
              currentCh.x,
              currentCh.y,
              true,
              existing.length > 0 ? existingAnchorScreen : null,
              true
            );
          } else {
            tapPt = resolveClientPoint(
              ev.clientX,
              ev.clientY,
              false,
              existing.length > 0 ? existingAnchorScreen : null,
              true
            );
          }

          if (!tapPt) {
            renderPenCanvasRef.current?.();
            return;
          }

          placeAnchorPoint(tapPt, ev.clientX, ev.clientY);
        };

        activeDrawCleanup = cleanupListeners;
        container.addEventListener('touchmove', blockTouchScroll, { capture: true, passive: false });
        window.addEventListener('pointermove', onMove, { passive: true });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onCancel);
      };

      const handleTouchStartCapture = (te: TouchEvent) => {
        const teTarget = te.target as HTMLElement | null;
        if (
          teTarget?.closest(
            'button, input, textarea, select, form, #drawing_floating_toolbar, #favorite_drawing_tools_bar'
          )
        ) {
          return;
        }
        if (te.touches.length === 1) {
          te.stopPropagation();
        }
      };

      container.addEventListener('touchstart', handleTouchStartCapture, { capture: true, passive: true });
      container.addEventListener('pointerdown', handleInteractiveDrawPointerDown, {
        capture: true,
      });
      return () => {
        activeDrawCleanup?.();
        container.removeEventListener('touchstart', handleTouchStartCapture, { capture: true });
        container.removeEventListener('pointerdown', handleInteractiveDrawPointerDown, {
          capture: true,
        });
      };
    }, [
      activeDrawingToolId,
      penDrawType,
      isPenMode,
      isCutMode,
      isPenToolbarOpen,
      penColor,
      penWidth,
      penArrowEnabled,
      penFibConfig,
      resolveLocalPoint,
      resolveClientPoint,
      resolveStrokePointScreen,
      buildImageBoxPoints,
      schedulePenCanvasRender,
      commitNewPenStroke,
      finalizeVariablePenStroke,
    ]);

    const handleChartPenHover = (clientX: number, clientY: number) => {
      if (!isPenMode) return;
      const spec = getToolPointSpec(activeDrawingToolId, penDrawType);
      if (spec.isFreehand) return;
      const lastPlaced =
        penPlacedPointsRef.current.length > 0
          ? penPlacedPointsRef.current[penPlacedPointsRef.current.length - 1]
          : null;
      const anchorScreen = lastPlaced ? resolveStrokePointScreen(lastPlaced, mainSeriesRef.current) : null;
      const pt = resolveClientPoint(clientX, clientY, false, anchorScreen, true);
      if (!pt) {
        return;
      }
      try {
        chartRef.current?.clearCrosshairPosition();
      } catch {}
      activeCrosshairRef.current = {
        x: pt.x,
        y: pt.y,
        price: pt.price ?? null,
        time: pt.time ?? null,
      };
      if (!hasAimedPointRef.current) {
        hasAimedPointRef.current = true;
        setDrawingStepState((prev) => (prev.hasAimed ? prev : { ...prev, hasAimed: true }));
      }
      if (penPlacedPointsRef.current.length > 0) {
        if (currentPenStrokeRef.current) {
          currentPenStrokeRef.current.points = [...penPlacedPointsRef.current, pt];
        } else {
          currentPenStrokeRef.current = applyLastToolStyleToStroke(
            {
              id: `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              color: getThemeDefaultDrawingColor(activeDrawingToolId),
              width: penWidth,
              type: penDrawType,
              toolId: activeDrawingToolId,
              arrowHead:
                activeDrawingToolId === 'path' ||
                (penDrawType === 'arrow' ? penArrowEnabled : false),
              fibConfig: spec.supportsFib ? JSON.parse(JSON.stringify(penFibConfig)) : undefined,
              points: [...penPlacedPointsRef.current, pt],
            },
            activeLastToolStyleRef.current
          );
        }
      } else if (spec.maxPoints === 1) {
        let tpPrice: number | null = null;
        let slPrice: number | null = null;
        let extraPoints: PenPoint[] = [pt];
        if (spec.isPositionTool && typeof pt.price === 'number') {
          const isLong = activeDrawingToolId !== 'short_position';
          const activeCandles =
            sanitizedCandlesRef.current.length > 0
              ? sanitizedCandlesRef.current
              : candlesRef.current;
          const recent = activeCandles.slice(-20);
          const avgRange =
            recent.length > 0
              ? recent.reduce((acc, c) => acc + Math.abs(c.high - c.low), 0) / recent.length
              : pt.price * 0.004;
          const step = Math.max(avgRange * 1.4, pt.price * 0.0025);
          tpPrice = isLong ? pt.price + step * 2 : pt.price - step * 2;
          slPrice = isLong ? pt.price - step : pt.price + step;
          const gran = granularityRef.current > 0 ? granularityRef.current : 60;
          if (typeof pt.time === 'number') {
            extraPoints = [pt, { ...pt, time: pt.time + gran * 10, price: tpPrice }];
          }
        }
        currentPenStrokeRef.current = applyLastToolStyleToStroke(
          {
            id: currentPenStrokeRef.current?.id || `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            color: getThemeDefaultDrawingColor(activeDrawingToolId),
            width: spec.isPositionTool ? 1 : penWidth,
            type: penDrawType,
            toolId: activeDrawingToolId,
            arrowHead: penDrawType === 'arrow' ? penArrowEnabled : false,
            positionConfig: spec.isPositionTool ? buildThemePositionConfig() : undefined,
            showPriceLabels: spec.isPositionTool ? true : undefined,
            tpPrice,
            slPrice,
            points: extraPoints,
          },
          activeLastToolStyleRef.current
        );
      }
      renderPenCanvas();
    };
    handleChartPenHoverRef.current = handleChartPenHover;

    const computeSelectionOverlayGeometry = useCallback(
      (stroke: PenStroke): SelectionOverlayGeometry | null => {
        const container = containerRef.current;
        const canvas = penCanvasRef.current;
        const cssW = containerSizeRef.current.cssWidth || container?.clientWidth || canvas?.clientWidth || 0;
        const cssH = containerSizeRef.current.cssHeight || container?.clientHeight || canvas?.clientHeight || 0;
        if (cssW <= 0 || cssH <= 0) return null;
        const chartDrawWidth = Math.max(0, cssW - (priceScaleWidthRef.current || 74));
        const series = mainSeriesRef.current;
        const rawScreenPoints = stroke.points.map((pt) => resolveStrokePointScreen(pt, series));
        const screenPoints = applyAiForwardProjectionToPoints(stroke, rawScreenPoints, chartRef.current);
        const priceToY = (px: number): number | null => {
          if (!series) return null;
          try {
            const y = series.priceToCoordinate(px);
            return typeof y === 'number' && !isNaN(y) ? y : null;
          } catch {
            return null;
          }
        };
        return {
          handles: getStrokeControlHandles(stroke, screenPoints, priceToY),
          bounds: computeStrokeBounds(stroke, screenPoints, chartDrawWidth, cssH, priceToY),
          chartDrawWidth,
          chartDrawHeight: cssH,
        };
      },
      [resolveStrokePointScreen, applyAiForwardProjectionToPoints]
    );

    const handleTapSelectPenStroke = useCallback(
      (clientX: number, clientY: number): boolean => {
        const canvas = penCanvasRef.current;
        const container = containerRef.current;
        if (!canvas || !container) return false;
        const rect = canvas.getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        const chartDrawWidth = Math.max(0, (container.clientWidth || rect.width) - (priceScaleWidthRef.current || 74));
        const chartDrawHeight = container.clientHeight || rect.height;
        if (x < 0 || x >= chartDrawWidth || y < 0 || y > chartDrawHeight) {
          return false;
        }
        const series = mainSeriesRef.current;
        const priceToY = (px: number): number | null => {
          if (!series) return null;
          try {
            const cy = series.priceToCoordinate(px);
            return typeof cy === 'number' && !isNaN(cy) ? cy : null;
          } catch {
            return null;
          }
        };

        const strokes = penStrokesRef.current;
        for (let i = strokes.length - 1; i >= 0; i--) {
          const st = strokes[i];
          if (st.hidden || !isStrokeVisibleForGranularity(st, granularityRef.current)) continue;
          const rawScreenPts = st.points.map((p) => resolveStrokePointScreen(p, series));
          const screenPts = applyAiForwardProjectionToPoints(st, rawScreenPts, chartRef.current);
          if (hitTestPenStroke(x, y, st, screenPts, chartDrawWidth, chartDrawHeight, priceToY, 16)) {
            isNativeCrosshairActiveRef.current = false;
            try {
              chartRef.current?.clearCrosshairPosition();
            } catch {}
            const now = Date.now();
            const prevTap = lastDrawingTapRef.current;
            if (
              prevTap &&
              prevTap.strokeId === st.id &&
              now - prevTap.time <= 420 &&
              Math.hypot(clientX - prevTap.x, clientY - prevTap.y) <= 28
            ) {
              lastDrawingTapRef.current = null;
              setDrawingToolbarVisible(true);
              setSelectedStrokeId(st.id);
              setEditingInitialTab('style');
              setEditingStrokeId(st.id);
            } else {
              lastDrawingTapRef.current = { strokeId: st.id, x: clientX, y: clientY, time: now };
              setDrawingToolbarVisible(true);
              setSelectedStrokeId(st.id);
            }
            return true;
          }
        }
        lastDrawingTapRef.current = null;
        setSelectedStrokeId(null);
        setDrawingToolbarVisible(true);
        return false;
      },
      [resolveStrokePointScreen, applyAiForwardProjectionToPoints, setDrawingToolbarVisible]
    );
    handleTapSelectPenStrokeRef.current = handleTapSelectPenStroke;

    const handleUpdatePenStroke = useCallback(
      (updated: PenStroke) => {
        let finalUpdated = updated;
        if (updated.toolId === 'image_stamp') {
          const prevStroke = penStrokesRef.current.find((s) => s.id === updated.id);
          const prevUrl = prevStroke?.annotationConfig?.imageDataUrl;
          const nextUrl = updated.annotationConfig?.imageDataUrl;
          const urlChanged = Boolean(nextUrl && nextUrl !== prevUrl);
          const needsTwoPoints = Boolean(nextUrl && updated.points.length < 2);
          if (urlChanged || needsTwoPoints) {
            const natW = updated.annotationConfig?.imageNaturalWidth;
            const natH = updated.annotationConfig?.imageNaturalHeight;
            if (natW && natH && natW > 0 && natH > 0) {
              const series = mainSeriesRef.current;
              const cssH = containerSizeRef.current.cssHeight || containerRef.current?.clientHeight || 500;
              const cssW = containerSizeRef.current.cssWidth || containerRef.current?.clientWidth || 360;
              const drawWMax = Math.max(120, cssW - (priceScaleWidthRef.current || 74) - 24);
              const drawHMax = Math.max(120, cssH * 0.65);

              let cx = drawWMax / 2;
              let cy = cssH / 2;
              let curW = 180;
              if (updated.points.length >= 2) {
                const s0 = resolveStrokePointScreen(updated.points[0], series);
                const s1 = resolveStrokePointScreen(updated.points[1], series);
                cx = (s0.x + s1.x) / 2;
                cy = (s0.y + s1.y) / 2;
                const existingW = Math.abs(s1.x - s0.x);
                curW = !prevUrl && existingW <= 150 ? 180 : Math.max(48, existingW);
              } else if (updated.points.length === 1) {
                const s0 = resolveStrokePointScreen(updated.points[0], series);
                cx = s0.x;
                cy = s0.y;
                curW = Math.max(48, Math.min(480, updated.annotationConfig?.imageWidthPx || 180));
              }

              let targetW = Math.min(curW, drawWMax);
              let targetH = targetW * (natH / natW);
              if (targetH > drawHMax) {
                const scale = drawHMax / targetH;
                targetH = drawHMax;
                targetW = Math.max(36, targetW * scale);
              }
              const refPt = updated.points[0];
              finalUpdated = {
                ...updated,
                points: buildImageBoxPoints(cx, cy, targetW, targetH, refPt?.time, refPt?.price),
              };
            }
          }
        }

        const prevSnapshot = penStrokesRef.current;
        const prevTarget = prevSnapshot.find((s) => s.id === finalUpdated.id);
        const nextStrokes = prevSnapshot.map((s) => (s.id === finalUpdated.id ? finalUpdated : s));
        const shouldRecord =
          !editingStrokeIdRef.current &&
          prevTarget &&
          !areStrokesEqual(prevSnapshot, nextStrokes);

        penStrokesRef.current = nextStrokes;
        setPenStrokes(nextStrokes);
        persistPenStrokes(nextStrokes);

        if (shouldRecord && prevTarget) {
          const toolLabel = getDrawingToolLabel(finalUpdated.toolId, finalUpdated.type);
          const onlyLabelChanged =
            prevTarget.labelText !== finalUpdated.labelText &&
            prevTarget.color === finalUpdated.color &&
            prevTarget.width === finalUpdated.width &&
            prevTarget.locked === finalUpdated.locked &&
            prevTarget.hidden === finalUpdated.hidden;
          const label =
            prevTarget.locked !== finalUpdated.locked
              ? finalUpdated.locked
                ? `Kunci ${toolLabel}`
                : `Buka Kunci ${toolLabel}`
              : prevTarget.hidden !== finalUpdated.hidden
                ? finalUpdated.hidden
                  ? `Sembunyikan ${toolLabel}`
                  : `Tampilkan ${toolLabel}`
                : `Ubah ${toolLabel}`;
          const originalLabel =
            prevTarget.locked !== finalUpdated.locked
              ? finalUpdated.locked
                ? `Lock ${toolLabel}`
                : `Unlock ${toolLabel}`
              : prevTarget.hidden !== finalUpdated.hidden
                ? finalUpdated.hidden
                  ? `Hide ${toolLabel}`
                  : `Show ${toolLabel}`
                : `Change ${toolLabel} Properties`;
          recordChartHistory({
            kind: 'strokes',
            label,
            originalLabel,
            beforeStrokes: cloneStrokes(prevSnapshot),
            afterStrokes: cloneStrokes(nextStrokes),
            mergeKey: onlyLabelChanged ? `stroke_text:${finalUpdated.id}` : undefined,
          });
        }
        if (!editingStrokeIdRef.current) {
          if (isStrokeStyleAtDefault(finalUpdated)) {
            clearLastToolStyle(finalUpdated.toolId, finalUpdated.type);
          } else {
            saveLastToolStyle(finalUpdated);
          }
          activeLastToolStyleRef.current = loadLastToolStyle(
            activeDrawingToolIdRef.current,
            penDrawTypeRef.current
          );
        }
        if (finalUpdated.hidden && selectedStrokeIdRef.current === finalUpdated.id) {
          setSelectedStrokeId(null);
        }
        smcOverlayRenderRef.current?.();
        renderPenCanvasRef.current?.();
      },
      [buildImageBoxPoints, persistPenStrokes, recordChartHistory, resolveStrokePointScreen]
    );

    const handleDuplicatePenStroke = useCallback(
      (source: PenStroke) => {
        const gran = granularityRef.current > 0 ? granularityRef.current : 60;
        const prices = source.points.map((p) => p.price).filter((p): p is number => typeof p === 'number');
        const refPrice = prices[0] ?? 1;
        const deltaPrice = refPrice * 0.0012;
        const cloned: PenStroke = {
          ...JSON.parse(JSON.stringify(source)),
          id: `stroke_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          locked: false,
          hidden: false,
          points: source.points.map((p) => ({
            ...p,
            x: p.x + 16,
            y: p.y + 12,
            time: typeof p.time === 'number' ? p.time + gran * 2 : p.time,
            price: typeof p.price === 'number' ? p.price - deltaPrice : p.price,
            logical: null,
          })),
          tpPrice: typeof source.tpPrice === 'number' ? source.tpPrice - deltaPrice : source.tpPrice,
          slPrice: typeof source.slPrice === 'number' ? source.slPrice - deltaPrice : source.slPrice,
        };
        const beforeStrokes = cloneStrokes(penStrokesRef.current);
        const nextStrokes = [...penStrokesRef.current, cloned];
        penStrokesRef.current = nextStrokes;
        setPenStrokes(nextStrokes);
        persistPenStrokes(nextStrokes);
        const toolLabel = getDrawingToolLabel(cloned.toolId, cloned.type);
        recordChartHistory({
          kind: 'strokes',
          label: `Duplikat ${toolLabel}`,
          originalLabel: `Clone ${toolLabel}`,
          beforeStrokes,
          afterStrokes: cloneStrokes(nextStrokes),
        });
        setDrawingToolbarVisible(true);
        setSelectedStrokeId(cloned.id);
      },
      [persistPenStrokes, recordChartHistory, setDrawingToolbarVisible]
    );

    const handleReorderPenStroke = useCallback(
      (id: string, dir: 'front' | 'back' | 'forward' | 'backward') => {
        const currentStrokes = penStrokesRef.current;
        if (!currentStrokes.some((s) => s.id === id)) return;
        const curSmc = smcSettingsRef.current;
        const activeSmcIds = getActiveSmcLayerIds(curSmc);
        const unified = getUnifiedLayerTokens(
          curSmc?.layerOrder,
          activeSmcIds,
          currentStrokes.map((s) => s.id)
        );
        const nextUnified = moveTokenByDirection(unified, toStrokeToken(id), dir);

        // Sync relative penStrokes array order (back-to-front)
        const strokeOrderBackToFront = [...nextUnified]
          .reverse()
          .filter((t) => t.startsWith('stroke:'))
          .map((t) => t.slice(7));
        const byId = new Map<string, PenStroke>(currentStrokes.map((s) => [s.id, s]));
        const nextStrokes = strokeOrderBackToFront
          .map((sid) => byId.get(sid))
          .filter((s): s is PenStroke => Boolean(s));

        const beforeStrokes = cloneStrokes(currentStrokes);
        const beforeSmc = curSmc ? cloneSmcSettings(curSmc) : undefined;
        const nextLayerOrder = mergeStoredLayerOrder(curSmc?.layerOrder, nextUnified);
        const nextSmc = curSmc
          ? { ...curSmc, layerOrder: nextLayerOrder }
          : undefined;

        penStrokesRef.current = nextStrokes;
        setPenStrokes(nextStrokes);
        persistPenStrokes(nextStrokes);

        if (nextSmc) {
          if (onApplySmcSettingsFromHistoryRef.current) {
            onApplySmcSettingsFromHistoryRef.current(nextSmc);
          } else if (onUpdateSmcSettingsRef.current) {
            onUpdateSmcSettingsRef.current({ layerOrder: nextLayerOrder });
          }
        }

        const strokesChanged = !areStrokesEqual(beforeStrokes, nextStrokes);
        const smcChanged =
          Boolean(beforeSmc && nextSmc && !areSmcSettingsEqual(beforeSmc, nextSmc));
        if (strokesChanged || smcChanged) {
          const dirLabelId =
            dir === 'front'
              ? 'Bawa ke Depan'
              : dir === 'back'
                ? 'Kirim ke Belakang'
                : dir === 'forward'
                  ? 'Majukan Layer'
                  : 'Mundurkan Layer';
          const dirLabelEn =
            dir === 'front'
              ? 'Bring to Front'
              : dir === 'back'
                ? 'Send to Back'
                : dir === 'forward'
                  ? 'Bring Forward'
                  : 'Send Backward';
          recordChartHistory({
            kind: strokesChanged && smcChanged ? 'both' : strokesChanged ? 'strokes' : 'indicators',
            label: dirLabelId,
            originalLabel: dirLabelEn,
            ...(strokesChanged
              ? { beforeStrokes, afterStrokes: cloneStrokes(nextStrokes) }
              : {}),
            ...(smcChanged && beforeSmc && nextSmc
              ? { beforeSmc, afterSmc: cloneSmcSettings(nextSmc) }
              : {}),
          });
        }
        smcOverlayRenderRef.current?.();
        schedulePenCanvasRender();
      },
      [persistPenStrokes, recordChartHistory, schedulePenCanvasRender]
    );

    const handleToggleStrokeAngleSnap = useCallback(
      (stroke: PenStroke) => {
        const nextSnap = !stroke.angleSnap;
        let nextStroke: PenStroke = { ...stroke, angleSnap: nextSnap };

        if (nextSnap && stroke.points.length >= 2) {
          const series = mainSeriesRef.current;
          const spec = getToolPointSpec(stroke.toolId, stroke.type);

          if (spec.isFreehand && stroke.points.length >= 2) {
            const p0 = stroke.points[0];
            const pEnd = stroke.points[stroke.points.length - 1];
            const s0 = resolveStrokePointScreen(p0, series);
            const sEnd = resolveStrokePointScreen(pEnd, series);
            const snapped = snapScreenPointTo45Deg(s0, sEnd);
            const mapped = coordToChartPoint(snapped.x, snapped.y);
            nextStroke = {
              ...nextStroke,
              points: [
                p0,
                {
                  x: snapped.x,
                  y: snapped.y,
                  time: mapped?.time ?? pEnd.time ?? null,
                  price: mapped?.price ?? pEnd.price ?? null,
                  logical: null,
                },
              ],
            };
          } else {
            const p0 = stroke.points[0];
            const s0 = resolveStrokePointScreen(p0, series);
            const p1 = stroke.points[1];
            const s1 = resolveStrokePointScreen(p1, series);
            const snapped = snapScreenPointTo45Deg(s0, s1);
            const mapped = coordToChartPoint(snapped.x, snapped.y);
            const updatedPoints = [...stroke.points];
            updatedPoints[1] = {
              x: snapped.x,
              y: snapped.y,
              time: mapped?.time ?? p1.time ?? null,
              price: mapped?.price ?? p1.price ?? null,
              logical: null,
            };
            nextStroke = {
              ...nextStroke,
              points: updatedPoints,
            };
          }
        }

        handleUpdatePenStroke(nextStroke);
        renderPenCanvasRef.current?.();
      },
      [coordToChartPoint, handleUpdatePenStroke, resolveStrokePointScreen]
    );

    const handleStartHandleDrag = useCallback(
      (handle: StrokeControlHandle, downEvent: React.PointerEvent<HTMLButtonElement>) => {
        const activeId = selectedStrokeIdRef.current;
        if (!activeId) return;
        const targetStroke = penStrokesRef.current.find((s) => s.id === activeId);
        if (!targetStroke) return;
        if (targetStroke.locked) {
          setDrawingToolbarVisible(true);
          return;
        }

        isDraggingStrokeRef.current = true;
        setNativeCrosshairHidden(true);

        const chart = chartRef.current;
        if (chart) {
          try {
            chart.applyOptions({ handleScroll: false, handleScale: false });
          } catch {}
        }

        // Show single unified crosshair immediately on anchor handle touch/drag
        const handleIdx = handle.index ?? 0;
        const isVirtualCorner = handle.kind === 'box_tr' || handle.kind === 'box_bl';
        const initInitPt = !isVirtualCorner ? targetStroke.points[handleIdx] : undefined;
        const virtualInitPt = !initInitPt ? coordToChartPoint(handle.x, handle.y) : null;
        activeCrosshairRef.current = {
          x: handle.x,
          y: handle.y,
          price:
            handle.kind === 'tp'
              ? (targetStroke.tpPrice ?? null)
              : handle.kind === 'sl'
                ? (targetStroke.slPrice ?? null)
                : (initInitPt?.price ?? virtualInitPt?.price ?? null),
          time: initInitPt?.time ?? virtualInitPt?.time ?? null,
        };
        renderPenCanvasRef.current?.();

        const activePointerId = downEvent.pointerId;
        const startClientX = downEvent.clientX;
        const startClientY = downEvent.clientY;
        const startStroke: PenStroke = JSON.parse(JSON.stringify(targetStroke));
        let latestStroke: PenStroke = startStroke;
        let hasDragged = false;

        const onMove = (ev: PointerEvent) => {
          if (ev.pointerId !== activePointerId) return;
          if (!hasDragged && Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY) < 5) {
            return;
          }
          const canvas = penCanvasRef.current;
          const series = mainSeriesRef.current;
          if (!canvas) return;
          const rect = canvas.getBoundingClientRect();
          const chartDrawW = Math.max(1, (containerRef.current?.clientWidth || rect.width) - (priceScaleWidthRef.current || 74));
          const plotMaxH = Math.max(1, (containerRef.current?.clientHeight || rect.height) - 26);
          let relX = Math.max(0, Math.min(chartDrawW, ev.clientX - rect.left));
          let relY = Math.max(0, Math.min(plotMaxH, ev.clientY - rect.top));
          let nextSnapBadge: { x: number; y: number; badge?: string } | null = null;
          let snappedTime: number | null = null;
          let snappedPrice: number | null = null;

          if (handle.kind === 'point' && magnetModeRef.current !== 'off') {
            const mag = snapPointToCandleOHLC(relX, relY, magnetModeRef.current);
            if (mag) {
              relX = Math.max(0, Math.min(chartDrawW, mag.x));
              relY = Math.max(0, Math.min(plotMaxH, mag.y));
              snappedTime = mag.time;
              snappedPrice = mag.price;
              nextSnapBadge = { x: relX, y: relY, badge: mag.label };
            }
          }

          if (
            handle.kind === 'point' &&
            typeof handle.index === 'number' &&
            (latestStroke.angleSnap || autoStraightenRef.current) &&
            latestStroke.points.length >= 2 &&
            supportsAngleSnap(latestStroke.toolId, latestStroke.type)
          ) {
            const idx = handle.index;
            const anchorIdx = idx === 0 ? 1 : idx - 1;
            const anchorPt = latestStroke.points[anchorIdx];
            if (anchorPt) {
              const anchorScreen = resolveStrokePointScreen(anchorPt, series);
              const snapped45 = snapScreenPointTo45Deg(anchorScreen, { x: relX, y: relY });
              relX = Math.max(0, Math.min(chartDrawW, snapped45.x));
              relY = Math.max(0, Math.min(plotMaxH, snapped45.y));
              snappedTime = null;
              snappedPrice = null;
              nextSnapBadge = { x: relX, y: relY, badge: `${snapped45.angleDeg}°` };
            }
          }

          snapIndicatorRef.current = nextSnapBadge;

          const mapped = coordToChartPoint(relX, relY);
          let mappedPrice: number | null = snappedPrice ?? mapped?.price ?? null;
          if (mappedPrice === null && series) {
            try {
              const p = series.coordinateToPrice(relY);
              if (typeof p === 'number' && !isNaN(p)) mappedPrice = p;
            } catch {}
          }
          const resolvedTime = snappedTime ?? mapped?.time ?? null;

          activeCrosshairRef.current = {
            x: relX,
            y: relY,
            price: mappedPrice,
            time: resolvedTime,
          };

          const updated: PenStroke = { ...latestStroke, points: [...latestStroke.points] };
          const isPosStroke =
            updated.toolId === 'long_position' || updated.toolId === 'short_position';
          const isLongPos = updated.toolId !== 'short_position';
          const curEntryPx =
            typeof updated.points[0]?.price === 'number' ? updated.points[0].price : null;

          if (handle.kind === 'point' && typeof handle.index === 'number') {
            const idx = handle.index;
            const prevPt = updated.points[idx];
            let nextPrice = mappedPrice ?? prevPt?.price ?? null;
            if (isPosStroke && idx === 0 && typeof nextPrice === 'number') {
              const tpP = typeof updated.tpPrice === 'number' ? updated.tpPrice : null;
              const slP = typeof updated.slPrice === 'number' ? updated.slPrice : null;
              if (tpP !== null && slP !== null) {
                nextPrice = isLongPos
                  ? Math.max(slP, Math.min(tpP, nextPrice))
                  : Math.max(tpP, Math.min(slP, nextPrice));
              }
            }
            if (prevPt) {
              updated.points[idx] = {
                x: relX,
                y: relY,
                time: resolvedTime ?? prevPt.time ?? null,
                price: nextPrice,
                logical: null,
              };
            } else if (idx >= 0 && idx <= updated.points.length) {
              updated.points[idx] = {
                x: relX,
                y: relY,
                time: resolvedTime ?? null,
                price: nextPrice,
                logical: null,
              };
            }
            if (isPosStroke && idx === 0 && updated.points[1]) {
              const gran = granularityRef.current > 0 ? granularityRef.current : 60;
              const t0 = updated.points[0]?.time;
              const t1 = updated.points[1]?.time;
              if (typeof t0 === 'number' && (typeof t1 !== 'number' || t1 <= t0 + gran)) {
                updated.points[1] = { ...updated.points[1], time: t0 + gran * 3 };
              }
            } else if (idx === 1 && isAiForwardProjectedBox(updated)) {
              updated.extendBarsForward = 0;
              updated.aiManuallyBounded = true;
            }
          } else if (handle.kind === 'disjoint_left') {
            if (updated.points[0]) {
              updated.points[0] = {
                ...updated.points[0],
                x: relX,
                time: resolvedTime ?? updated.points[0].time ?? null,
                logical: null,
              };
            }
            const prevP2 = updated.points[2];
            updated.points[2] = {
              x: relX,
              y: relY,
              time: resolvedTime ?? prevP2?.time ?? null,
              price: mappedPrice ?? prevP2?.price ?? null,
              logical: null,
            };
          } else if (handle.kind === 'flat_right') {
            if (updated.points[1]) {
              updated.points[1] = {
                ...updated.points[1],
                x: relX,
                time: resolvedTime ?? updated.points[1].time ?? null,
                logical: null,
              };
            }
            const prevP2 = updated.points[2];
            updated.points[2] = {
              x: relX,
              y: relY,
              time: resolvedTime ?? prevP2?.time ?? null,
              price: mappedPrice ?? prevP2?.price ?? null,
              logical: null,
            };
          } else if (handle.kind === 'tp' && mappedPrice !== null) {
            const clampedTp =
              isPosStroke && curEntryPx !== null
                ? isLongPos
                  ? Math.max(curEntryPx, mappedPrice)
                  : Math.min(curEntryPx, mappedPrice)
                : mappedPrice;
            updated.tpPrice = clampedTp;
            if (updated.points[1]) {
              updated.points[1] = { ...updated.points[1], price: clampedTp };
            }
          } else if (handle.kind === 'sl' && mappedPrice !== null) {
            const clampedSl =
              isPosStroke && curEntryPx !== null
                ? isLongPos
                  ? Math.min(curEntryPx, mappedPrice)
                  : Math.max(curEntryPx, mappedPrice)
                : mappedPrice;
            updated.slPrice = clampedSl;
          } else if (handle.kind === 'box_tr' && updated.points.length >= 2) {
            const p0 = updated.points[0];
            const p1 = updated.points[1];
            updated.extendBarsForward = 0;
            updated.aiManuallyBounded = true;
            updated.points[0] = {
              ...p0,
              y: relY,
              price: mappedPrice ?? p0.price ?? null,
              logical: null,
            };
            updated.points[1] = {
              ...p1,
              x: relX,
              time: resolvedTime ?? p1.time ?? null,
              logical: null,
            };
          } else if (handle.kind === 'box_bl' && updated.points.length >= 2) {
            const p0 = updated.points[0];
            const p1 = updated.points[1];
            updated.points[0] = {
              ...p0,
              x: relX,
              time: resolvedTime ?? p0.time ?? null,
              logical: null,
            };
            updated.points[1] = {
              ...p1,
              y: relY,
              price: mappedPrice ?? p1.price ?? null,
              logical: null,
            };
          } else if (handle.kind === 'right_edge') {
            updated.extendBarsForward = 0;
            updated.aiManuallyBounded = true;
            const p0 = updated.points[0];
            const gran = granularityRef.current > 0 ? granularityRef.current : 60;
            let nextTime = mapped?.time ?? updated.points[1]?.time ?? null;
            if (typeof p0?.time === 'number' && typeof nextTime === 'number' && nextTime < p0.time + gran) {
              nextTime = p0.time + gran;
            }
            const minRightX = p0 ? resolveStrokePointScreen(p0, series).x + 28 : relX;
            const nextX = Math.max(minRightX, relX);
            if (updated.points[1]) {
              updated.points[1] = { ...updated.points[1], x: nextX, time: nextTime };
            } else {
              updated.points.push({ x: nextX, y: relY, time: nextTime, price: updated.tpPrice ?? updated.points[0]?.price ?? null, logical: null });
            }
          }

          if (!hasDragged) {
            hasDragged = true;
            setDrawingToolbarVisible(false);
          }
          latestStroke = updated;
          penStrokesRef.current = penStrokesRef.current.map((s) => (s.id === updated.id ? updated : s));
          renderPenCanvasRef.current?.();
        };

        const container = containerRef.current;
        const blockTouchScroll = (te: TouchEvent) => {
          te.stopPropagation();
          if (te.cancelable) te.preventDefault();
        };

        const cleanup = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          container?.removeEventListener('touchmove', blockTouchScroll, { capture: true });
          snapIndicatorRef.current = null;
          activeCrosshairRef.current = null;
          isDraggingStrokeRef.current = false;
          setNativeCrosshairHidden(Boolean(isPenDrawingActiveRef.current));
          if (chart) {
            try {
              chart.applyOptions({
                handleScroll: isCutModeRef.current
                  ? false
                  : {
                      mouseWheel: true,
                      pressedMouseMove: true,
                      horzTouchDrag: true,
                      vertTouchDrag: true,
                    },
                handleScale: isCutModeRef.current
                  ? false
                  : {
                      axisPressedMouseMove: true,
                      mouseWheel: true,
                      pinch: true,
                      axisDoubleClickReset: true,
                    },
              });
            } catch {}
          }
          if (hasDragged) {
            const beforeStrokes = cloneStrokes(
              penStrokesRef.current.map((s) => (s.id === startStroke.id ? startStroke : s))
            );
            const nextStrokes = penStrokesRef.current.map((s) =>
              s.id === latestStroke.id ? latestStroke : s
            );
            penStrokesRef.current = nextStrokes;
            setPenStrokes(nextStrokes);
            persistPenStrokes(nextStrokes);
            if (!areStrokesEqual(beforeStrokes, nextStrokes)) {
              const toolLabel = getDrawingToolLabel(latestStroke.toolId, latestStroke.type);
              recordChartHistory({
                kind: 'strokes',
                label: `Ubah Titik ${toolLabel}`,
                originalLabel: `Modify ${toolLabel}`,
                beforeStrokes,
                afterStrokes: cloneStrokes(nextStrokes),
              });
            }
          }
          renderPenCanvasRef.current?.();
        };

        const onUp = (ev: PointerEvent) => {
          if (ev.pointerId !== activePointerId) return;
          const wasTap = !hasDragged;
          cleanup();
          if (wasTap) {
            setDrawingToolbarVisible(true);
            const now = Date.now();
            const prevTap = lastDrawingTapRef.current;
            if (
              prevTap &&
              prevTap.strokeId === targetStroke.id &&
              now - prevTap.time <= 420 &&
              Math.hypot(ev.clientX - prevTap.x, ev.clientY - prevTap.y) <= 28
            ) {
              lastDrawingTapRef.current = null;
              setEditingInitialTab('style');
              setEditingStrokeId(targetStroke.id);
            } else {
              lastDrawingTapRef.current = {
                strokeId: targetStroke.id,
                x: ev.clientX,
                y: ev.clientY,
                time: now,
              };
            }
          } else {
            lastDrawingTapRef.current = null;
          }
        };

        try {
          downEvent.currentTarget.setPointerCapture(downEvent.pointerId);
        } catch {}
        container?.addEventListener('touchmove', blockTouchScroll, { capture: true, passive: false });
        window.addEventListener('pointermove', onMove, { passive: true });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      },
      [coordToChartPoint, persistPenStrokes, recordChartHistory, resolveStrokePointScreen, setDrawingToolbarVisible, setNativeCrosshairHidden, snapPointToCandleOHLC]
    );

    // Body drag on selected unlocked drawing (capture-phase on container so unselected areas still pan chart normally)
    useEffect(() => {
      const container = containerRef.current;
      if (!container || isPenMode || isCutMode || !selectedStrokeId) return;

      let activeBodyCleanup: (() => void) | null = null;

      const handleBodyPointerDown = (e: PointerEvent) => {
        if (!e.isPrimary) return;
        const targetEl = e.target as HTMLElement | null;
        if (
          targetEl?.closest(
            'button, input, textarea, select, form, #drawing_floating_toolbar, #favorite_drawing_tools_bar'
          )
        )
          return;

        const targetStroke = penStrokesRef.current.find((s) => s.id === selectedStrokeIdRef.current);
        if (!targetStroke || targetStroke.hidden || targetStroke.locked) return;

        const canvas = penCanvasRef.current;
        const series = mainSeriesRef.current;
        if (!canvas || !container) return;
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const chartDrawWidth = Math.max(0, (container.clientWidth || rect.width) - (priceScaleWidthRef.current || 74));
        const chartDrawHeight = container.clientHeight || rect.height;
        const screenPts = targetStroke.points.map((p) => resolveStrokePointScreen(p, series));
        const priceToY = (px: number): number | null => {
          if (!series) return null;
          try {
            const cy = series.priceToCoordinate(px);
            return typeof cy === 'number' && !isNaN(cy) ? cy : null;
          } catch {
            return null;
          }
        };

        if (!hitTestPenStroke(x, y, targetStroke, screenPts, chartDrawWidth, chartDrawHeight, priceToY, 14)) {
          return;
        }

        // Start direct body drag of selected drawing
        e.stopPropagation();
        e.preventDefault();
        isDraggingStrokeRef.current = true;
        isNativeCrosshairActiveRef.current = false;
        const chart = chartRef.current;
        if (chart) {
          try {
            chart.clearCrosshairPosition();
            chart.applyOptions({ handleScroll: false, handleScale: false });
          } catch {}
        }

        const activePointerId = e.pointerId;
        const startClientX = e.clientX;
        const startClientY = e.clientY;
        const origPointsScreen = screenPts;
        const origStroke: PenStroke = JSON.parse(JSON.stringify(targetStroke));
        const origPointerChart = coordToChartPoint(x, y);
        let latestStroke: PenStroke = origStroke;
        let hasDragged = false;

        const onMove = (ev: PointerEvent) => {
          if (ev.pointerId !== activePointerId) return;
          const dx = ev.clientX - startClientX;
          const dy = ev.clientY - startClientY;
          if (!hasDragged && Math.hypot(dx, dy) < 6) return;
          if (!hasDragged) {
            hasDragged = true;
            setDrawingToolbarVisible(false);
          }
          lastDrawingTapRef.current = null;

          const curPointerChart = coordToChartPoint(x + dx, y + dy);
          const priceDelta =
            origPointerChart && curPointerChart ? curPointerChart.price - origPointerChart.price : null;

          const movedPoints: PenPoint[] = origStroke.points.map((pt, idx) => {
            const baseSc = origPointsScreen[idx] || { x: pt.x, y: pt.y };
            const nx = baseSc.x + dx;
            const ny = baseSc.y + dy;
            const mapped = coordToChartPoint(nx, ny);
            return {
              x: nx,
              y: ny,
              time: mapped?.time ?? pt.time ?? null,
              price: mapped?.price ?? pt.price ?? null,
              logical: null,
            };
          });

          const updated: PenStroke = {
            ...origStroke,
            points: movedPoints,
            tpPrice:
              typeof origStroke.tpPrice === 'number' && priceDelta !== null
                ? origStroke.tpPrice + priceDelta
                : origStroke.tpPrice,
            slPrice:
              typeof origStroke.slPrice === 'number' && priceDelta !== null
                ? origStroke.slPrice + priceDelta
                : origStroke.slPrice,
          };

          latestStroke = updated;
          penStrokesRef.current = penStrokesRef.current.map((s) => (s.id === updated.id ? updated : s));
          renderPenCanvasRef.current?.();
        };

        const blockTouchScroll = (te: TouchEvent) => {
          te.stopPropagation();
          if (te.cancelable) te.preventDefault();
        };

        const cleanup = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          container.removeEventListener('touchmove', blockTouchScroll, { capture: true });
          activeBodyCleanup = null;
          isDraggingStrokeRef.current = false;
          if (chart) {
            try {
              chart.applyOptions({
                handleScroll: isCutModeRef.current
                  ? false
                  : {
                      mouseWheel: true,
                      pressedMouseMove: true,
                      horzTouchDrag: true,
                      vertTouchDrag: true,
                    },
                handleScale: isCutModeRef.current
                  ? false
                  : {
                      axisPressedMouseMove: true,
                      mouseWheel: true,
                      pinch: true,
                      axisDoubleClickReset: true,
                    },
              });
            } catch {}
          }
          if (hasDragged) {
            const beforeStrokes = cloneStrokes(
              penStrokesRef.current.map((s) => (s.id === origStroke.id ? origStroke : s))
            );
            const nextStrokes = penStrokesRef.current.map((s) =>
              s.id === latestStroke.id ? latestStroke : s
            );
            penStrokesRef.current = nextStrokes;
            setPenStrokes(nextStrokes);
            persistPenStrokes(nextStrokes);
            if (!areStrokesEqual(beforeStrokes, nextStrokes)) {
              const toolLabel = getDrawingToolLabel(latestStroke.toolId, latestStroke.type);
              recordChartHistory({
                kind: 'strokes',
                label: `Geser ${toolLabel}`,
                originalLabel: `Move ${toolLabel}`,
                beforeStrokes,
                afterStrokes: cloneStrokes(nextStrokes),
              });
            }
          }
          renderPenCanvasRef.current?.();
        };

        const onUp = (ev: PointerEvent) => {
          if (ev.pointerId !== activePointerId) return;
          const wasTap = !hasDragged;
          cleanup();
          if (wasTap) {
            setDrawingToolbarVisible(true);
            const now = Date.now();
            const prevTap = lastDrawingTapRef.current;
            if (
              prevTap &&
              prevTap.strokeId === targetStroke.id &&
              now - prevTap.time <= 420 &&
              Math.hypot(ev.clientX - prevTap.x, ev.clientY - prevTap.y) <= 28
            ) {
              lastDrawingTapRef.current = null;
              setEditingInitialTab('style');
              setEditingStrokeId(targetStroke.id);
            } else {
              lastDrawingTapRef.current = {
                strokeId: targetStroke.id,
                x: ev.clientX,
                y: ev.clientY,
                time: now,
              };
            }
          } else {
            lastDrawingTapRef.current = null;
          }
        };

        activeBodyCleanup = cleanup;
        container.addEventListener('touchmove', blockTouchScroll, { capture: true, passive: false });
        window.addEventListener('pointermove', onMove, { passive: true });
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      };

      const handleBodyTouchStartCapture = (te: TouchEvent) => {
        if (te.touches.length !== 1) return;
        const targetEl = te.target as HTMLElement | null;
        if (
          targetEl?.closest(
            'button, input, textarea, select, form, #drawing_floating_toolbar, #favorite_drawing_tools_bar'
          )
        )
          return;

        const targetStroke = penStrokesRef.current.find((s) => s.id === selectedStrokeIdRef.current);
        if (!targetStroke || targetStroke.hidden || targetStroke.locked) return;

        const canvas = penCanvasRef.current;
        const series = mainSeriesRef.current;
        if (!canvas || !container) return;
        const rect = canvas.getBoundingClientRect();
        const touch = te.touches[0];
        const x = touch.clientX - rect.left;
        const y = touch.clientY - rect.top;
        const chartDrawWidth = Math.max(0, (container.clientWidth || rect.width) - (priceScaleWidthRef.current || 74));
        const chartDrawHeight = container.clientHeight || rect.height;
        const screenPts = targetStroke.points.map((p) => resolveStrokePointScreen(p, series));
        const priceToY = (px: number): number | null => {
          if (!series) return null;
          try {
            const cy = series.priceToCoordinate(px);
            return typeof cy === 'number' && !isNaN(cy) ? cy : null;
          } catch {
            return null;
          }
        };

        if (hitTestPenStroke(x, y, targetStroke, screenPts, chartDrawWidth, chartDrawHeight, priceToY, 14)) {
          te.stopPropagation();
        }
      };

      container.addEventListener('touchstart', handleBodyTouchStartCapture, { capture: true, passive: true });
      container.addEventListener('pointerdown', handleBodyPointerDown, { capture: true });
      return () => {
        activeBodyCleanup?.();
        container.removeEventListener('touchstart', handleBodyTouchStartCapture, { capture: true });
        container.removeEventListener('pointerdown', handleBodyPointerDown, { capture: true });
      };
    }, [selectedStrokeId, isPenMode, isCutMode, coordToChartPoint, persistPenStrokes, recordChartHistory, resolveStrokePointScreen, setDrawingToolbarVisible]);

    const applyHistoryEntry = useCallback(
      (entry: ChartHistoryEntry, direction: 'undo' | 'redo') => {
        const targetStrokes = direction === 'undo' ? entry.beforeStrokes : entry.afterStrokes;
        const targetSmc = direction === 'undo' ? entry.beforeSmc : entry.afterSmc;

        if (targetStrokes) {
          const restored = cloneStrokes(targetStrokes);
          penStrokesRef.current = restored;
          setPenStrokes(restored);
          persistPenStrokes(restored);
          if (
            selectedStrokeIdRef.current &&
            !restored.some((s) => s.id === selectedStrokeIdRef.current && !s.hidden)
          ) {
            setSelectedStrokeId(null);
          }
          if (
            editingStrokeIdRef.current &&
            !restored.some((s) => s.id === editingStrokeIdRef.current)
          ) {
            editingStartStrokesRef.current = null;
            prevEditingStrokeIdRef.current = null;
            setEditingStrokeId(null);
          }
        }

        if (targetSmc) {
          const clonedSmc = cloneSmcSettings(targetSmc);
          if (onApplySmcSettingsFromHistoryRef.current) {
            onApplySmcSettingsFromHistoryRef.current(clonedSmc);
          } else if (onUpdateSmcSettingsRef.current) {
            onUpdateSmcSettingsRef.current(clonedSmc);
          }
        }

        smcOverlayRenderRef.current?.();
        schedulePenCanvasRender();
        requestAnimationFrame(() => {
          selectionOverlaySyncRef.current?.();
        });
      },
      [persistPenStrokes, schedulePenCanvasRender]
    );

    const handleUndoPenStroke = useCallback(() => {
      if (isDraggingStrokeRef.current || editingStrokeIdRef.current || pendingTextAnnotationRef.current) {
        return;
      }
      const stack = getActiveHistoryStack();
      if (stack.past.length === 0) return;
      const entry = stack.past[stack.past.length - 1];
      const nextStack: ChartHistoryStack = {
        past: stack.past.slice(0, -1),
        future: [...stack.future, entry],
      };
      setActiveHistoryStack(nextStack);
      applyHistoryEntry(entry, 'undo');
    }, [applyHistoryEntry, getActiveHistoryStack, setActiveHistoryStack]);

    const handleRedoPenStroke = useCallback(() => {
      if (isDraggingStrokeRef.current || editingStrokeIdRef.current || pendingTextAnnotationRef.current) {
        return;
      }
      const stack = getActiveHistoryStack();
      if (stack.future.length === 0) return;
      const entry = stack.future[stack.future.length - 1];
      const nextStack: ChartHistoryStack = {
        past: [...stack.past, entry],
        future: stack.future.slice(0, -1),
      };
      setActiveHistoryStack(nextStack);
      applyHistoryEntry(entry, 'redo');
    }, [applyHistoryEntry, getActiveHistoryStack, setActiveHistoryStack]);

    const handleRemovePenStrokeById = useCallback(
      (id: string) => {
        const current = penStrokesRef.current;
        const target = current.find((s) => s.id === id);
        if (!target) return;
        const beforeStrokes = cloneStrokes(current);
        const next = current.filter((s) => s.id !== id);
        penStrokesRef.current = next;
        setPenStrokes(next);
        if (selectedStrokeIdRef.current === id) setSelectedStrokeId(null);
        if (editingStrokeIdRef.current === id) {
          editingStartStrokesRef.current = null;
          prevEditingStrokeIdRef.current = null;
          setEditingStrokeId(null);
        }
        persistPenStrokes(next);
        const toolLabel = getDrawingToolLabel(target.toolId, target.type);
        recordChartHistory({
          kind: 'strokes',
          label: `Hapus ${toolLabel}`,
          originalLabel: `Remove ${toolLabel}`,
          beforeStrokes,
          afterStrokes: cloneStrokes(next),
        });
        smcOverlayRenderRef.current?.();
        schedulePenCanvasRender();
      },
      [persistPenStrokes, recordChartHistory, schedulePenCanvasRender]
    );

    const handleRemoveManyPenStrokesByIds = useCallback(
      (ids: string[]) => {
        if (!ids.length) return;
        const idSet = new Set(ids);
        const current = penStrokesRef.current;
        const targets = current.filter((s) => idSet.has(s.id));
        if (targets.length === 0) return;
        const beforeStrokes = cloneStrokes(current);
        const next = current.filter((s) => !idSet.has(s.id));
        penStrokesRef.current = next;
        setPenStrokes(next);
        if (selectedStrokeIdRef.current && idSet.has(selectedStrokeIdRef.current)) {
          setSelectedStrokeId(null);
        }
        if (editingStrokeIdRef.current && idSet.has(editingStrokeIdRef.current)) {
          editingStartStrokesRef.current = null;
          prevEditingStrokeIdRef.current = null;
          setEditingStrokeId(null);
        }
        persistPenStrokes(next);
        recordChartHistory({
          kind: 'strokes',
          label: targets.length === 1
            ? `Hapus ${getDrawingToolLabel(targets[0].toolId, targets[0].type)}`
            : `Hapus ${targets.length} Gambar`,
          originalLabel: targets.length === 1
            ? `Remove ${getDrawingToolLabel(targets[0].toolId, targets[0].type)}`
            : `Remove ${targets.length} Drawings`,
          beforeStrokes,
          afterStrokes: cloneStrokes(next),
        });
        smcOverlayRenderRef.current?.();
        schedulePenCanvasRender();
      },
      [persistPenStrokes, recordChartHistory, schedulePenCanvasRender]
    );

    const handleClearPenStrokes = useCallback(() => {
      const current = penStrokesRef.current;
      if (current.length === 0) return;
      const beforeStrokes = cloneStrokes(current);
      penStrokesRef.current = [];
      setPenStrokes([]);
      setSelectedStrokeId(null);
      editingStartStrokesRef.current = null;
      prevEditingStrokeIdRef.current = null;
      setEditingStrokeId(null);
      persistPenStrokes([]);
      recordChartHistory({
        kind: 'strokes',
        label: 'Hapus Semua Gambar',
        originalLabel: 'Remove All Drawings',
        beforeStrokes,
        afterStrokes: [],
      });
      smcOverlayRenderRef.current?.();
      schedulePenCanvasRender();
    }, [persistPenStrokes, recordChartHistory, schedulePenCanvasRender]);

    const handleToggleHiddenById = useCallback(
      (id: string) => {
        const current = penStrokesRef.current;
        const target = current.find((s) => s.id === id);
        if (!target) return;
        const nextHidden = !target.hidden;
        const beforeStrokes = cloneStrokes(current);
        const next = current.map((s) => (s.id === id ? { ...s, hidden: nextHidden } : s));
        penStrokesRef.current = next;
        setPenStrokes(next);
        if (nextHidden && selectedStrokeIdRef.current === id) {
          setSelectedStrokeId(null);
        }
        persistPenStrokes(next);
        const toolLabel = getDrawingToolLabel(target.toolId, target.type);
        recordChartHistory({
          kind: 'strokes',
          label: nextHidden ? `Sembunyikan ${toolLabel}` : `Tampilkan ${toolLabel}`,
          originalLabel: nextHidden ? `Hide ${toolLabel}` : `Show ${toolLabel}`,
          beforeStrokes,
          afterStrokes: cloneStrokes(next),
        });
        smcOverlayRenderRef.current?.();
        schedulePenCanvasRender();
      },
      [persistPenStrokes, recordChartHistory, schedulePenCanvasRender]
    );

    const handleSetPenHiddenByIds = useCallback(
      (ids: string[], hidden: boolean) => {
        if (!ids.length) return;
        const idSet = new Set(ids);
        const current = penStrokesRef.current;
        const next = current.map((s) => (idSet.has(s.id) ? { ...s, hidden } : s));
        if (areStrokesEqual(current, next)) return;
        const beforeStrokes = cloneStrokes(current);
        penStrokesRef.current = next;
        setPenStrokes(next);
        if (hidden && selectedStrokeIdRef.current && idSet.has(selectedStrokeIdRef.current)) {
          setSelectedStrokeId(null);
        }
        persistPenStrokes(next);
        recordChartHistory({
          kind: 'strokes',
          label: hidden ? `Sembunyikan ${ids.length} Gambar` : `Tampilkan ${ids.length} Gambar`,
          originalLabel: hidden ? `Hide ${ids.length} Drawings` : `Show ${ids.length} Drawings`,
          beforeStrokes,
          afterStrokes: cloneStrokes(next),
        });
        smcOverlayRenderRef.current?.();
        schedulePenCanvasRender();
      },
      [persistPenStrokes, recordChartHistory, schedulePenCanvasRender]
    );

    const handleToggleLockById = useCallback(
      (id: string) => {
        const current = penStrokesRef.current;
        const target = current.find((s) => s.id === id);
        if (!target) return;
        const nextLocked = !target.locked;
        const beforeStrokes = cloneStrokes(current);
        const next = current.map((s) => (s.id === id ? { ...s, locked: nextLocked } : s));
        penStrokesRef.current = next;
        setPenStrokes(next);
        persistPenStrokes(next);
        const toolLabel = getDrawingToolLabel(target.toolId, target.type);
        recordChartHistory({
          kind: 'strokes',
          label: nextLocked ? `Kunci ${toolLabel}` : `Buka Kunci ${toolLabel}`,
          originalLabel: nextLocked ? `Lock ${toolLabel}` : `Unlock ${toolLabel}`,
          beforeStrokes,
          afterStrokes: cloneStrokes(next),
        });
        schedulePenCanvasRender();
      },
      [persistPenStrokes, recordChartHistory, schedulePenCanvasRender]
    );

    const handleSetPenLockByIds = useCallback(
      (ids: string[], locked: boolean) => {
        if (!ids.length) return;
        const idSet = new Set(ids);
        const current = penStrokesRef.current;
        const next = current.map((s) => (idSet.has(s.id) ? { ...s, locked } : s));
        if (areStrokesEqual(current, next)) return;
        const beforeStrokes = cloneStrokes(current);
        penStrokesRef.current = next;
        setPenStrokes(next);
        persistPenStrokes(next);
        recordChartHistory({
          kind: 'strokes',
          label: locked ? `Kunci ${ids.length} Gambar` : `Buka Kunci ${ids.length} Gambar`,
          originalLabel: locked ? `Lock ${ids.length} Drawings` : `Unlock ${ids.length} Drawings`,
          beforeStrokes,
          afterStrokes: cloneStrokes(next),
        });
        schedulePenCanvasRender();
      },
      [persistPenStrokes, recordChartHistory, schedulePenCanvasRender]
    );

    const handleAssignPenGroupByIds = useCallback(
      (ids: string[], groupId: string | null) => {
        if (!ids.length) return;
        const idSet = new Set(ids);
        const current = penStrokesRef.current;
        const next = current.map((s) =>
          idSet.has(s.id) ? { ...s, groupId: groupId || undefined } : s
        );
        if (areStrokesEqual(current, next)) return;
        const beforeStrokes = cloneStrokes(current);
        penStrokesRef.current = next;
        setPenStrokes(next);
        persistPenStrokes(next);
        recordChartHistory({
          kind: 'strokes',
          label: groupId ? 'Ubah Grup Gambar' : 'Keluarkan dari Grup',
          originalLabel: groupId ? 'Group Drawings' : 'Ungroup Drawings',
          beforeStrokes,
          afterStrokes: cloneStrokes(next),
        });
      },
      [persistPenStrokes, recordChartHistory]
    );

    const handleSetAllPenHidden = useCallback(
      (hidden: boolean) => {
        const current = penStrokesRef.current;
        if (current.length === 0) return;
        const next = current.map((s) => ({ ...s, hidden }));
        if (areStrokesEqual(current, next)) return;
        const beforeStrokes = cloneStrokes(current);
        penStrokesRef.current = next;
        setPenStrokes(next);
        persistPenStrokes(next);
        if (hidden) {
          setSelectedStrokeId(null);
        }
        recordChartHistory({
          kind: 'strokes',
          label: hidden ? 'Sembunyikan Semua Gambar' : 'Tampilkan Semua Gambar',
          originalLabel: hidden ? 'Hide All Drawings' : 'Show All Drawings',
          beforeStrokes,
          afterStrokes: cloneStrokes(next),
        });
        smcOverlayRenderRef.current?.();
        schedulePenCanvasRender();
      },
      [persistPenStrokes, recordChartHistory, schedulePenCanvasRender]
    );

    const handleReorderPenStrokes = useCallback(
      (orderedStrokeIdsBackToFront: string[]) => {
        const prev = penStrokesRef.current;
        const byId = new Map<string, PenStroke>(prev.map((s) => [s.id, s]));
        const reordered: PenStroke[] = [];
        const seen = new Set<string>();
        for (const sid of orderedStrokeIdsBackToFront) {
          const found = byId.get(sid);
          if (found && !seen.has(sid)) {
            reordered.push(found);
            seen.add(sid);
          }
        }
        for (const s of prev) {
          if (!seen.has(s.id)) {
            reordered.push(s);
          }
        }
        if (areStrokesEqual(prev, reordered)) return;
        const beforeStrokes = cloneStrokes(prev);
        penStrokesRef.current = reordered;
        setPenStrokes(reordered);
        persistPenStrokes(reordered);
        recordChartHistory({
          kind: 'strokes',
          label: 'Ubah Urutan Layer',
          originalLabel: 'Reorder Layers',
          beforeStrokes,
          afterStrokes: cloneStrokes(reordered),
        });
        smcOverlayRenderRef.current?.();
        schedulePenCanvasRender();
      },
      [persistPenStrokes, recordChartHistory, schedulePenCanvasRender]
    );

    const handleOpenSettingsById = useCallback((id: string) => {
      setDrawingToolbarVisible(true);
      setSelectedStrokeId(id);
      setEditingInitialTab('style');
      setEditingStrokeId(id);
    }, [setDrawingToolbarVisible]);

    const handleSelectPenStrokeById = useCallback(
      (id: string | null) => {
        if (id) {
          const exists = penStrokesRef.current.some((s) => s.id === id);
          if (!exists) return;
          setDrawingToolbarVisible(true);
        }
        setSelectedStrokeId(id);
        schedulePenCanvasRender();
      },
      [setDrawingToolbarVisible, schedulePenCanvasRender]
    );

    const handleDuplicatePenStrokeById = useCallback(
      (id: string) => {
        const target = penStrokesRef.current.find((s) => s.id === id);
        if (!target) return;
        handleDuplicatePenStroke(target);
      },
      [handleDuplicatePenStroke]
    );

    const startAiDrawAnimation = useCallback(
      (
        targetSymbolId: string,
        aiStrokes: PenStroke[],
        onAnimationComplete?: () => void,
        options?: { isFinalStroke?: boolean }
      ) => {
        if (aiDrawingRafRef.current !== null) {
          cancelAnimationFrame(aiDrawingRafRef.current);
          aiDrawingRafRef.current = null;
        }
        if (aiAnimResumeTimerRef.current !== null) {
          window.clearTimeout(aiAnimResumeTimerRef.current);
          aiAnimResumeTimerRef.current = null;
        }
        if (aiWheelPauseTimerRef.current !== null) {
          window.clearTimeout(aiWheelPauseTimerRef.current);
          aiWheelPauseTimerRef.current = null;
        }
        aiAnimPausedRef.current = false;
        aiAnimPausedAtMsRef.current = null;
        aiCameraResumeBlendRef.current = null;
        aiSparkParticlesRef.current = [];
        aiCameraPlanRef.current = null;
        aiCameraActionLabelRef.current = null;
        if (aiStrokes.length === 0 || !isSameSymbolId(targetSymbolId, symbolInfoRef.current.id)) {
          aiDrawingAnimRef.current = null;
          onAnimationComplete?.();
          return;
        }

        const startedAtMs = performance.now();
        const animState = createAiDrawingAnimationState(
          targetSymbolId,
          aiStrokes,
          startedAtMs
        );
        aiDrawingAnimRef.current = animState;

        // Build synchronized full-chart camera choreography (pan, zoom in/out, vertical scale, overview)
        const chart = chartRef.current;
        const activeCandles =
          sanitizedCandlesRef.current.length > 0
            ? sanitizedCandlesRef.current
            : candlesRef.current;
        if (chart && activeCandles.length > 0) {
          try {
            const timeScale = chart.timeScale();
            const currentRange = timeScale.getVisibleLogicalRange();
            const gran = granularityRef.current > 0 ? granularityRef.current : 60;
            const firstCandle = activeCandles[0];
            const lastCandle = activeCandles[activeCandles.length - 1];

            const resolveLogical = (pt: { time?: number | null; logical?: number | null }): number | null => {
              if (typeof pt.logical === 'number' && Number.isFinite(pt.logical)) {
                return pt.logical;
              }
              if (typeof pt.time !== 'number' || !Number.isFinite(pt.time) || pt.time <= 0) {
                return null;
              }
              if (pt.time <= firstCandle.time) {
                return -(firstCandle.time - pt.time) / gran;
              }
              if (pt.time >= lastCandle.time) {
                return activeCandles.length - 1 + (pt.time - lastCandle.time) / gran;
              }
              // Binary search nearest candle index
              let lo = 0;
              let hi = activeCandles.length - 1;
              while (lo <= hi) {
                const mid = (lo + hi) >> 1;
                const mt = activeCandles[mid].time;
                if (mt === pt.time) return mid;
                if (mt < pt.time) lo = mid + 1;
                else hi = mid - 1;
              }
              const i0 = Math.max(0, hi);
              const i1 = Math.min(activeCandles.length - 1, lo);
              if (i0 === i1) return i0;
              const t0 = activeCandles[i0].time;
              const t1 = activeCandles[i1].time;
              const frac = t1 > t0 ? (pt.time - t0) / (t1 - t0) : 0;
              return i0 + frac;
            };

            const getCandlePriceBounds = (fromL: number, toL: number) => {
              const sIdx = Math.max(0, Math.floor(fromL));
              const eIdx = Math.min(activeCandles.length - 1, Math.ceil(toL));
              if (eIdx < sIdx) return null;
              let mn = Infinity;
              let mx = -Infinity;
              for (let i = sIdx; i <= eIdx; i++) {
                const c = activeCandles[i];
                if (Number.isFinite(c.low) && c.low < mn) mn = c.low;
                if (Number.isFinite(c.high) && c.high > mx) mx = c.high;
              }
              if (!Number.isFinite(mn) || !Number.isFinite(mx) || mx < mn) return null;
              return { minPrice: mn, maxPrice: mx };
            };

            const itemBoundsList: Array<AiCameraBounds | null> = animState.items.map((item) => {
              const st = item.stroke;
              let pts: Array<{ time?: number | null; price?: number | null; logical?: number | null }> = [];
              if (
                typeof item.sandboxShapeIndex === 'number' &&
                Array.isArray(st.sandboxShapes) &&
                st.sandboxShapes[item.sandboxShapeIndex]
              ) {
                pts = st.sandboxShapes[item.sandboxShapeIndex].points || [];
              } else {
                pts = st.points || [];
              }
              let minL = Infinity;
              let maxL = -Infinity;
              let minP = Infinity;
              let maxP = -Infinity;
              for (const p of pts) {
                const l = resolveLogical(p);
                if (l !== null && Number.isFinite(l)) {
                  minL = Math.min(minL, l);
                  maxL = Math.max(maxL, l);
                }
                if (typeof p.price === 'number' && Number.isFinite(p.price) && p.price > 0) {
                  minP = Math.min(minP, p.price);
                  maxP = Math.max(maxP, p.price);
                }
              }
              if (!Number.isFinite(minL) || !Number.isFinite(minP)) return null;
              return {
                fromLogical: minL,
                toLogical: maxL,
                minPrice: minP,
                maxPrice: maxP,
              };
            });

            if (currentRange) {
              const initPBounds = getCandlePriceBounds(currentRange.from, currentRange.to) || {
                minPrice: lastCandle.low,
                maxPrice: lastCandle.high,
              };
              const containerW = containerRef.current?.clientWidth || 380;
              const plan = buildAiCameraPlan({
                anim: animState,
                initialRange: { from: currentRange.from, to: currentRange.to },
                initialPriceBounds: initPBounds,
                itemBoundsList,
                candleCount: activeCandles.length,
                containerWidth: containerW,
                includeOverview: options?.isFinalStroke !== false,
                getCandlePriceBounds,
              });
              if (plan) {
                aiCameraPlanRef.current = plan;
                hasUserAdjustedZoomRef.current = true;
              }
            }
          } catch {
            // Gracefully animate without camera move if chart API unavailable
          }
        }

        const tick = () => {
          const nowMs = performance.now();
          const isPaused = aiAnimPausedRef.current;
          let cameraStillMoving = false;
          const plan = aiCameraPlanRef.current;

          if (isPaused) {
            // While user is holding/touching/panning, yield 100% chart camera control to user
            cameraStillMoving = Boolean(plan && plan.active && !plan.cancelled);
          } else if (plan && plan.active && !plan.cancelled && isSameSymbolId(plan.symbolId, symbolInfoRef.current.id)) {
            const sample = evaluateAiCameraFrame(plan, nowMs, animState.startedAtMs);
            const liveChart = chartRef.current;
            if (sample && liveChart) {
              try {
                let targetFrom = sample.fromLogical;
                let targetTo = sample.toLogical;
                let targetMinP = sample.minPrice;
                let targetMaxP = sample.maxPrice;

                const blend = aiCameraResumeBlendRef.current;
                if (blend) {
                  const rawBt = (nowMs - blend.startedAtMs) / Math.max(1, blend.durationMs);
                  if (rawBt >= 1) {
                    aiCameraResumeBlendRef.current = null;
                  } else {
                    const c = Math.max(0, Math.min(1, rawBt));
                    const be = c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
                    targetFrom = blend.fromLogical + (targetFrom - blend.fromLogical) * be;
                    targetTo = blend.toLogical + (targetTo - blend.toLogical) * be;
                    if (
                      blend.minPrice !== null &&
                      blend.maxPrice !== null &&
                      Number.isFinite(targetMinP) &&
                      Number.isFinite(targetMaxP)
                    ) {
                      targetMinP = blend.minPrice + (targetMinP - blend.minPrice) * be;
                      targetMaxP = blend.maxPrice + (targetMaxP - blend.maxPrice) * be;
                    }
                  }
                }

                if (
                  Number.isFinite(targetFrom) &&
                  Number.isFinite(targetTo) &&
                  targetTo - targetFrom >= 2
                ) {
                  const nextRange = {
                    from: targetFrom,
                    to: targetTo,
                  };
                  liveChart.timeScale().setVisibleLogicalRange(nextRange);
                  userVisibleLogicalRangeRef.current = nextRange;
                }
                if (
                  Number.isFinite(targetMinP) &&
                  Number.isFinite(targetMaxP) &&
                  targetMaxP > targetMinP
                ) {
                  try {
                    const rightScale = liveChart.priceScale('right');
                    rightScale.applyOptions({ autoScale: false });
                    rightScale.setVisibleRange({
                      from: targetMinP,
                      to: targetMaxP,
                    });
                  } catch {
                    // Keep drawing animation running even if price scale range adjustment is unavailable
                  }
                }
                aiCameraActionLabelRef.current = sample.actionLabel;
                if (sample.isDone) {
                  plan.active = false;
                  aiCameraPlanRef.current = null;
                  aiCameraActionLabelRef.current = null;
                  aiCameraResumeBlendRef.current = null;
                } else {
                  cameraStillMoving = true;
                }
              } catch {
                plan.cancelled = true;
                aiCameraPlanRef.current = null;
                aiCameraActionLabelRef.current = null;
                aiCameraResumeBlendRef.current = null;
              }
            }
          }

          let frameFailed = false;
          try {
            renderPenCanvasRef.current?.();
          } catch (err) {
            console.error('[MasterFxChart] AI animation frame error:', err);
            frameFailed = true;
          }

          if (!frameFailed && (isPaused || aiDrawingAnimRef.current?.active || cameraStillMoving)) {
            aiDrawingRafRef.current = requestAnimationFrame(tick);
          } else {
            aiDrawingRafRef.current = null;
            aiDrawingAnimRef.current = null;
            aiCameraActionLabelRef.current = null;
            aiAnimPausedRef.current = false;
            aiAnimPausedAtMsRef.current = null;
            aiCameraResumeBlendRef.current = null;
            try {
              renderPenCanvasRef.current?.();
            } catch (err) {
              console.error('[MasterFxChart] Final static pen render error:', err);
            }
            if (onAnimationComplete) {
              onAnimationComplete();
            }
          }
        };
        aiDrawingRafRef.current = requestAnimationFrame(tick);
      },
      []
    );

    pauseAiAnimationRef.current = () => {
      const hasActiveAnim =
        Boolean(aiDrawingAnimRef.current?.active) ||
        Boolean(aiCameraPlanRef.current?.active && !aiCameraPlanRef.current.cancelled);
      if (!hasActiveAnim) return;
      if (aiAnimResumeTimerRef.current !== null) {
        window.clearTimeout(aiAnimResumeTimerRef.current);
        aiAnimResumeTimerRef.current = null;
      }
      if (!aiAnimPausedRef.current) {
        aiAnimPausedRef.current = true;
        aiAnimPausedAtMsRef.current = performance.now();
        aiCameraActionLabelRef.current = null;
        aiCameraResumeBlendRef.current = null;
        renderPenCanvasRef.current?.();
      }
    };

    scheduleResumeAiAnimationRef.current = (delayMs = 380) => {
      if (!aiAnimPausedRef.current) return;
      if (aiActiveTouchCountRef.current > 0 || aiActivePointerIdsRef.current.size > 0) return;
      if (aiAnimResumeTimerRef.current !== null) {
        window.clearTimeout(aiAnimResumeTimerRef.current);
      }
      aiAnimResumeTimerRef.current = window.setTimeout(() => {
        aiAnimResumeTimerRef.current = null;
        if (!aiAnimPausedRef.current) return;
        if (aiActiveTouchCountRef.current > 0 || aiActivePointerIdsRef.current.size > 0) return;

        const pausedAt = aiAnimPausedAtMsRef.current ?? performance.now();
        const pausedDelta = Math.max(0, performance.now() - pausedAt);
        if (aiDrawingAnimRef.current) {
          aiDrawingAnimRef.current.startedAtMs += pausedDelta;
        }

        // Smoothly ease camera back from wherever the user released the chart
        const liveChart = chartRef.current;
        if (liveChart && aiCameraPlanRef.current?.active && !aiCameraPlanRef.current.cancelled) {
          try {
            const vr = liveChart.timeScale().getVisibleLogicalRange();
            if (vr && Number.isFinite(vr.from) && Number.isFinite(vr.to) && vr.to - vr.from >= 2) {
              let minP: number | null = null;
              let maxP: number | null = null;
              try {
                const pr = liveChart.priceScale('right').getVisibleRange();
                if (pr && Number.isFinite(pr.from) && Number.isFinite(pr.to) && pr.to > pr.from) {
                  minP = pr.from;
                  maxP = pr.to;
                }
              } catch {}
              aiCameraResumeBlendRef.current = {
                fromLogical: vr.from,
                toLogical: vr.to,
                minPrice: minP,
                maxPrice: maxP,
                startedAtMs: performance.now(),
                durationMs: 320,
              };
            }
          } catch {}
        }

        aiAnimPausedRef.current = false;
        aiAnimPausedAtMsRef.current = null;
        renderPenCanvasRef.current?.();
      }, delayMs);
    };

    const handleReplayAiDrawAnimation = useCallback(
      (targetSymbolId?: string) => {
        const activeId = targetSymbolId || symbolInfoRef.current.id;
        if (!isSameSymbolId(activeId, symbolInfoRef.current.id)) return;
        const isAiStroke = (s: PenStroke) =>
          (typeof s.id === 'string' && s.id.startsWith('ai_plan_')) ||
          s.toolId === 'ai_sandbox' ||
          s.toolId === PROCEDURAL_SCENE_TOOL_ID;

        let pool = penStrokesRef.current;
        if (!pool.some(isAiStroke)) {
          // Recover from localStorage if state wasn't hydrated yet
          try {
            const raw = localStorage.getItem(`masterfx_pen_doodles_${activeId}`);
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed) && parsed.some(isAiStroke)) {
                pool = parsed;
                penStrokesRef.current = parsed;
                setPenStrokes(parsed);
              }
            }
          } catch {
            // ignore
          }
        }

        const lastIds = aiDrawingAnimRef.current?.items?.map((it) => it.stroke.id) || [];
        const matchedLast =
          lastIds.length > 0 ? pool.filter((s) => lastIds.includes(s.id)) : [];
        let aiStrokes =
          matchedLast.length > 0 ? matchedLast : pool.filter(isAiStroke);
        if (aiStrokes.length === 0) return;

        // Unhide any hidden AI strokes before replaying so the user always sees them drawn
        if (aiStrokes.some((s) => s.hidden)) {
          const targetIdSet = new Set(aiStrokes.map((s) => s.id));
          const unhidden = pool.map((s) =>
            targetIdSet.has(s.id) && s.hidden ? { ...s, hidden: false } : s
          );
          penStrokesRef.current = unhidden;
          setPenStrokes(unhidden);
          persistPenStrokes(unhidden);
          aiStrokes = unhidden.filter((s) => targetIdSet.has(s.id));
        }

        startAiDrawAnimation(activeId, aiStrokes);
      },
      [persistPenStrokes, startAiDrawAnimation]
    );

    const handleApplyAllPenStrokes = useCallback(
      (
        targetSymbolId: string,
        nextStrokes: PenStroke[],
        options?: { animateIds?: string[]; label?: string; isFinalStroke?: boolean; onAnimationComplete?: () => void }
      ) => {
        if (!isSameSymbolId(targetSymbolId, symbolInfoRef.current.id)) {
          try {
            const storageKey = `masterfx_pen_doodles_${targetSymbolId}`;
            if (nextStrokes.length === 0) {
              localStorage.removeItem(storageKey);
            } else {
              localStorage.setItem(storageKey, JSON.stringify(nextStrokes));
            }
          } catch {}
          options?.onAnimationComplete?.();
          return;
        }
        const current = penStrokesRef.current;
        const isSame = areStrokesEqual(current, nextStrokes);
        const animateIds = options?.animateIds || [];
        const strokesToAnimate =
          animateIds.length > 0
            ? nextStrokes.filter((s) => animateIds.includes(s.id))
            : [];

        if (isSame) {
          if (strokesToAnimate.length > 0) {
            startAiDrawAnimation(targetSymbolId, strokesToAnimate, options?.onAnimationComplete, {
              isFinalStroke: options?.isFinalStroke,
            });
          } else {
            schedulePenCanvasRender();
            options?.onAnimationComplete?.();
          }
          return;
        }

        const beforeStrokes = cloneStrokes(current);
        penStrokesRef.current = nextStrokes;
        setPenStrokes(nextStrokes);
        if (
          selectedStrokeIdRef.current &&
          !nextStrokes.some((s) => s.id === selectedStrokeIdRef.current)
        ) {
          setSelectedStrokeId(null);
        }
        if (
          editingStrokeIdRef.current &&
          !nextStrokes.some((s) => s.id === editingStrokeIdRef.current)
        ) {
          editingStartStrokesRef.current = null;
          prevEditingStrokeIdRef.current = null;
          setEditingStrokeId(null);
        }
        persistPenStrokes(nextStrokes);
        recordChartHistory({
          kind: 'strokes',
          label: options?.label || 'Modifikasi Gambar oleh AI',
          originalLabel: options?.label || 'AI Modify Chart Drawings',
          beforeStrokes,
          afterStrokes: cloneStrokes(nextStrokes),
        });
        smcOverlayRenderRef.current?.();
        if (strokesToAnimate.length > 0) {
          startAiDrawAnimation(targetSymbolId, strokesToAnimate, options?.onAnimationComplete, {
            isFinalStroke: options?.isFinalStroke,
          });
        } else {
          aiDrawingAnimRef.current = null;
          schedulePenCanvasRender();
          options?.onAnimationComplete?.();
        }
      },
      [persistPenStrokes, recordChartHistory, schedulePenCanvasRender, startAiDrawAnimation]
    );

    const handleReplaceAiPlanStrokes = useCallback(
      (
        targetSymbolId: string,
        aiStrokes: PenStroke[],
        options?: { animate?: boolean; isFinalStroke?: boolean; onAnimationComplete?: () => void }
      ) => {
        const isAiPlanStroke = (s: PenStroke) =>
          typeof s.id === 'string' && s.id.startsWith('ai_plan_');

        if (!isSameSymbolId(targetSymbolId, symbolInfoRef.current.id)) {
          try {
            const storageKey = `masterfx_pen_doodles_${targetSymbolId}`;
            const raw = localStorage.getItem(storageKey);
            const existing: PenStroke[] = raw ? JSON.parse(raw) : [];
            const preserved = Array.isArray(existing)
              ? existing.filter((s) => !isAiPlanStroke(s))
              : [];
            const next = [...preserved, ...aiStrokes];
            if (next.length === 0) {
              localStorage.removeItem(storageKey);
            } else {
              localStorage.setItem(storageKey, JSON.stringify(next));
            }
          } catch {}
          options?.onAnimationComplete?.();
          return;
        }

        const current = penStrokesRef.current;
        const preserved = current.filter((s) => !isAiPlanStroke(s));
        const next = [...preserved, ...aiStrokes];
        const isSame = areStrokesEqual(current, next);
        if (isSame) {
          if (aiStrokes.length > 0 && options?.animate !== false) {
            startAiDrawAnimation(targetSymbolId, aiStrokes, options?.onAnimationComplete, {
              isFinalStroke: options?.isFinalStroke,
            });
          } else {
            schedulePenCanvasRender();
            options?.onAnimationComplete?.();
          }
          return;
        }
        const beforeStrokes = cloneStrokes(current);
        penStrokesRef.current = next;
        setPenStrokes(next);
        if (selectedStrokeIdRef.current && selectedStrokeIdRef.current.startsWith('ai_plan_')) {
          setSelectedStrokeId(null);
        }
        if (editingStrokeIdRef.current && editingStrokeIdRef.current.startsWith('ai_plan_')) {
          editingStartStrokesRef.current = null;
          prevEditingStrokeIdRef.current = null;
          setEditingStrokeId(null);
        }
        persistPenStrokes(next);
        recordChartHistory({
          kind: 'strokes',
          label: aiStrokes.length > 0 ? 'Tampilkan Gambar Analisa AI' : 'Hapus Gambar Analisa AI',
          originalLabel: aiStrokes.length > 0 ? 'Apply AI Chart Drawings' : 'Remove AI Chart Drawings',
          beforeStrokes,
          afterStrokes: cloneStrokes(next),
        });
        smcOverlayRenderRef.current?.();
        if (aiStrokes.length > 0 && options?.animate !== false) {
          startAiDrawAnimation(targetSymbolId, aiStrokes, options?.onAnimationComplete, {
            isFinalStroke: options?.isFinalStroke,
          });
        } else {
          aiDrawingAnimRef.current = null;
          schedulePenCanvasRender();
          options?.onAnimationComplete?.();
        }
      },
      [persistPenStrokes, recordChartHistory, schedulePenCanvasRender, startAiDrawAnimation]
    );

    const handleClearAiPlanStrokes = useCallback(
      (targetSymbolId: string) => {
        handleReplaceAiPlanStrokes(targetSymbolId, [], { animate: false });
      },
      [handleReplaceAiPlanStrokes]
    );

    const handleRecordSmcHistory = useCallback(
      (
        before: SmcMtfSettings,
        after: SmcMtfSettings,
        label: string,
        originalLabel: string,
        mergeKey?: string
      ) => {
        if (areSmcSettingsEqual(before, after)) return;
        recordChartHistory({
          kind: 'indicators',
          label,
          originalLabel,
          beforeSmc: cloneSmcSettings(before),
          afterSmc: cloneSmcSettings(after),
          mergeKey,
        });
      },
      [recordChartHistory]
    );

    const handleClearChartHistory = useCallback(() => {
      setActiveHistoryStack(createEmptyHistoryStack());
    }, [setActiveHistoryStack]);

    useEffect(() => {
      if (onRegisterPenHistoryActions) {
        onRegisterPenHistoryActions({
          undo: handleUndoPenStroke,
          redo: handleRedoPenStroke,
          clearAll: handleClearPenStrokes,
          removeById: handleRemovePenStrokeById,
          removeManyByIds: handleRemoveManyPenStrokesByIds,
          toggleHiddenById: handleToggleHiddenById,
          setHiddenByIds: handleSetPenHiddenByIds,
          toggleLockById: handleToggleLockById,
          setLockByIds: handleSetPenLockByIds,
          assignGroupByIds: handleAssignPenGroupByIds,
          setAllHidden: handleSetAllPenHidden,
          reorderStrokes: handleReorderPenStrokes,
          openSettingsById: handleOpenSettingsById,
          selectById: handleSelectPenStrokeById,
          duplicateById: handleDuplicatePenStrokeById,
          replaceAiPlanStrokes: handleReplaceAiPlanStrokes,
          applyAllPenStrokes: handleApplyAllPenStrokes,
          clearAiPlanStrokes: handleClearAiPlanStrokes,
          replayAiDrawAnimation: handleReplayAiDrawAnimation,
          recordSmcHistory: handleRecordSmcHistory,
          clearHistory: handleClearChartHistory,
        });
      }
    }, [
      onRegisterPenHistoryActions,
      handleUndoPenStroke,
      handleRedoPenStroke,
      handleClearPenStrokes,
      handleRemovePenStrokeById,
      handleRemoveManyPenStrokesByIds,
      handleToggleHiddenById,
      handleSetPenHiddenByIds,
      handleToggleLockById,
      handleSetPenLockByIds,
      handleAssignPenGroupByIds,
      handleSetAllPenHidden,
      handleReorderPenStrokes,
      handleOpenSettingsById,
      handleSelectPenStrokeById,
      handleDuplicatePenStrokeById,
      handleReplaceAiPlanStrokes,
      handleApplyAllPenStrokes,
      handleClearAiPlanStrokes,
      handleReplayAiDrawAnimation,
      handleRecordSmcHistory,
      handleClearChartHistory,
    ]);

    useEffect(() => {
      const undoRedoState = buildUndoRedoState(getActiveHistoryStack());
      onPenHistoryStateChange?.({
        canUndo: undoRedoState.enableUndo,
        canRedo: undoRedoState.enableRedo,
        undoText: undoRedoState.undoText,
        originalUndoText: undoRedoState.originalUndoText,
        redoText: undoRedoState.redoText,
        originalRedoText: undoRedoState.originalRedoText,
        strokesCount: penStrokes.length,
        strokes: penStrokes,
        selectedStrokeId,
      });
    }, [onPenHistoryStateChange, penStrokes, historyVersion, selectedStrokeId, symbolInfo.id, getActiveHistoryStack]);

    // Reset or initialize cut guideline when cut mode is toggled
    useEffect(() => {
      if (isCutMode) {
        if (containerRef.current && chartRef.current && candlesRef.current.length) {
          try {
            const logicalRange = chartRef.current.timeScale().getVisibleLogicalRange();
            if (logicalRange) {
              const targetLogical = Math.min(candlesRef.current.length - 1, Math.floor(logicalRange.to - 4));
              const coord = chartRef.current.timeScale().logicalToCoordinate(Math.max(0, targetLogical));
              if (coord !== null && typeof coord === 'number' && !isNaN(coord)) {
                setCutGuideX(Math.round(coord));
                return;
              }
            }
          } catch {
            // fallback
          }
          const width = containerRef.current.clientWidth || 300;
          setCutGuideX(Math.max(50, width - 110));
        }
      } else {
        setCutGuideX(null);
        isDraggingCutLineRef.current = false;
      }
    }, [isCutMode]);

    // Lock chart scroll and zoom during Cut Mode or Crosshair-First Drawing aiming
    useEffect(() => {
      if (!chartRef.current) return;
      const spec = getToolPointSpec(activeDrawingToolId, penDrawType);
      const isCrosshairAimLocked =
        isPenMode && !isPenToolbarOpen && !spec.isFreehand;
      const shouldLock = isCutMode || isCrosshairAimLocked;
      try {
        chartRef.current.applyOptions({
          handleScroll: shouldLock
            ? false
            : {
                mouseWheel: true,
                pressedMouseMove: true,
                horzTouchDrag: true,
                vertTouchDrag: true,
              },
          handleScale: shouldLock
            ? false
            : {
                axisPressedMouseMove: true,
                mouseWheel: true,
                pinch: true,
                axisDoubleClickReset: true,
              },
        });
      } catch {}
    }, [isCutMode, isPenMode, isPenToolbarOpen, activeDrawingToolId, penDrawType]);

    // Cut Mode Pointer Drag Handlers
    const updateCutGuideFromClientX = useCallback((clientX: number) => {
      if (!containerRef.current || !chartRef.current || !candlesRef.current.length) return;
      const rect = containerRef.current.getBoundingClientRect();
      const rightMargin = 68;
      const relX = Math.max(0, Math.min(rect.width - rightMargin, clientX - rect.left));

      try {
        const logical = chartRef.current.timeScale().coordinateToLogical(relX);
        if (logical !== null && typeof logical === 'number') {
          const snappedLogical = Math.max(0, Math.min(candlesRef.current.length - 1, Math.round(logical)));
          const snappedCoord = chartRef.current.timeScale().logicalToCoordinate(snappedLogical);
          if (snappedCoord !== null && typeof snappedCoord === 'number' && !isNaN(snappedCoord)) {
            setCutGuideX(Math.round(snappedCoord));
            const candle = candlesRef.current[snappedLogical];
            if (candle && onHoverCandleRef.current) {
              onHoverCandleRef.current(candle);
            }
            return;
          }
        }
      } catch {
        // fallback
      }
      setCutGuideX(Math.round(relX));
    }, []);

    const applyCutAtClientX = useCallback((clientX: number) => {
      if (!containerRef.current || !chartRef.current || !candlesRef.current.length || !onSelectCutPointRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const rightMargin = priceScaleWidthRef.current || 68;
      const relX = Math.max(0, Math.min(rect.width - rightMargin, clientX - rect.left));

      try {
        const logical = chartRef.current.timeScale().coordinateToLogical(relX);
        if (logical !== null && typeof logical === 'number' && !isNaN(logical)) {
          const targetIdx = Math.max(0, Math.min(candlesRef.current.length - 1, Math.round(logical)));
          const targetCandle = candlesRef.current[targetIdx];
          const targetTimestamp = targetCandle?.time;

          const currentVisibleRange = chartRef.current.timeScale().getVisibleLogicalRange();
          if (currentVisibleRange && typeof currentVisibleRange.from === 'number' && typeof currentVisibleRange.to === 'number') {
            replayCutPreservedRangeRef.current = {
              from: currentVisibleRange.from,
              to: currentVisibleRange.to,
            };
            userVisibleLogicalRangeRef.current = {
              from: currentVisibleRange.from,
              to: currentVisibleRange.to,
            };
          }
          isReplayCutInProgressRef.current = true;
          isUserScrolledAwayRef.current = true;
          visibleAnchorTimeRef.current = null;

          onSelectCutPointRef.current(targetIdx, targetTimestamp);
          return;
        }
      } catch {
        // ignore conversion error
      }
    }, []);

    const handleCutPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      isDraggingCutLineRef.current = true;
      updateCutGuideFromClientX(e.clientX);
    }, [updateCutGuideFromClientX]);

    const handleCutPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
      if (!isDraggingCutLineRef.current && e.buttons === 0) {
        updateCutGuideFromClientX(e.clientX);
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      updateCutGuideFromClientX(e.clientX);
    }, [updateCutGuideFromClientX]);

    const handleCutPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      isDraggingCutLineRef.current = false;
      applyCutAtClientX(e.clientX);
    }, [applyCutAtClientX]);

    const handleCutPointerCancel = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      isDraggingCutLineRef.current = false;
    }, []);

    // Helper to calculate accurate countdown based on active live candle time
    const computeBarCountdown = useCallback((
      lastCandle: Candle | undefined,
      gran: number,
      isReplay: boolean
    ): string => {
      if (!lastCandle) return '00:00';
      if (isReplay) {
        return '00:00';
      }

      const activeGran = gran > 0 ? gran : 60;
      const candleStartTime = lastCandle.time;
      const candleEndTime = candleStartTime + activeGran;
      const nowMs = Date.now();
      const serverNow = Math.floor(nowMs / 1000);
      const lastTickMs = lastLiveTickAtMsRef.current;
      const hasRecentTick15s = lastTickMs > 0 && nowMs - lastTickMs <= 15_000;
      const hasRecentTick30s = lastTickMs > 0 && nowMs - lastTickMs <= 30_000;
      const hasRecentTick60s = lastTickMs > 0 && nowMs - lastTickMs <= 60_000;
      const subElapsedMs = Math.max(0, nowMs - symbolSubscribedAtMsRef.current);
      const conn = connectionStatusRef.current;

      const remaining = candleEndTime - serverNow;

      // Disconnected / error without recent tick -> TUTUP
      if ((conn === 'disconnected' || conn === 'error') && !hasRecentTick15s) {
        return 'TUTUP';
      }

      // Scheduled market closure without recent live tick -> TUTUP
      if (isScheduledMarketClosure(candleStartTime, serverNow) && !hasRecentTick15s) {
        return 'TUTUP';
      }

      // Last candle already expired (> 20s past close) and no recent live tick received -> TUTUP
      if (remaining <= -20 && !hasRecentTick60s) {
        return 'TUTUP';
      }

      // Still inside bar window (e.g. 1h/4h/1d during rollover/weekend) but no tick received for > 60s
      if (lastTickMs > 0 && !hasRecentTick60s) {
        return 'TUTUP';
      }
      if (lastTickMs === 0 && subElapsedMs > 45_000 && !hasRecentTick30s) {
        return 'TUTUP';
      }

      if (remaining <= 0) {
        const offset = activeGran === 604800 ? 345600 : 0;
        const rollover = activeGran - ((((serverNow - offset) % activeGran) + activeGran) % activeGran);
        return formatCountdown(rollover);
      }
      if (remaining > activeGran) {
        const offset = activeGran === 604800 ? 345600 : 0;
        const fallback = activeGran - ((((serverNow - offset) % activeGran) + activeGran) % activeGran);
        return formatCountdown(fallback);
      }

      return formatCountdown(remaining);
    }, []);



    // Direct DOM updater for Price Badge
    const updatePriceBadgePosition = useCallback(() => {
      const badgeEl = priceBadgeRef.current;
      if (!badgeEl) return;

      if (!mainSeriesRef.current || !chartRef.current || !candlesRef.current.length) {
        if (badgeEl.style.display !== 'none') {
          badgeEl.style.display = 'none';
        }
        return;
      }

      const rawLastCandle = candlesRef.current[candlesRef.current.length - 1];
      const currentSettings = chartSettingsRef.current;
      if (currentSettings.showMainSeries === false) {
        if (badgeEl.style.display !== 'none') {
          badgeEl.style.display = 'none';
        }
        return;
      }
      const ct = currentSettings.chartType;
      const useSanitizedTail =
        (ct === 'heikin_ashi' || ct === 'renko' || ct === 'point_figure') &&
        sanitizedCandlesRef.current.length > 0;
      const lastCandle = useSanitizedTail
        ? sanitizedCandlesRef.current[sanitizedCandlesRef.current.length - 1]
        : rawLastCandle;

      if (!lastCandle || typeof lastCandle.close !== 'number' || isNaN(lastCandle.close) || lastCandle.close <= 0) {
        if (badgeEl.style.display !== 'none') {
          badgeEl.style.display = 'none';
        }
        return;
      }

      const bullColor = currentSettings.bullishBodyColor || '#141312';
      const bearColor = currentSettings.bearishBodyColor || '#ea580c';
      const openVal = typeof lastCandle.open === 'number' && !isNaN(lastCandle.open) ? lastCandle.open : lastCandle.close;
      const isBullish = lastCandle.close >= openVal;
      const badgeColor = isBullish ? bullColor : bearColor;

      const dec = currentSettings.precision >= 0 ? currentSettings.precision : symbolInfoRef.current.decimals;
      const formattedPrice = formatPrice(lastCandle.close, dec);

      try {
        const y = mainSeriesRef.current.priceToCoordinate(lastCandle.close);
        const containerHeight = containerRef.current?.clientHeight || 600;

        if (y !== null && typeof y === 'number' && Number.isFinite(y) && y >= -4 && y <= containerHeight + 4) {
          const isLight = isColorLight(badgeColor);
          const textColor = isLight ? '#131722' : '#ffffff';
          const countdownTextColor = isLight ? '#131722' : 'rgba(255, 255, 255, 0.92)';
          const countdownBorderTop = isLight ? '1px solid rgba(19, 23, 34, 0.25)' : '1px solid rgba(255, 255, 255, 0.2)';
          const badgeBorder = isLight ? '1px solid rgba(19, 23, 34, 0.45)' : '1px solid rgba(209, 212, 220, 0.15)';
          const nextTop = `${Math.round(y)}px`;

          if (badgeEl.style.display !== 'flex') badgeEl.style.display = 'flex';
          if (badgeEl.style.top !== nextTop) badgeEl.style.top = nextTop;
          badgeEl.style.backgroundColor = badgeColor;
          badgeEl.style.border = badgeBorder;

          if (priceTextRef.current) {
            priceTextRef.current.style.color = textColor;
            if (priceTextRef.current.textContent !== formattedPrice) {
              priceTextRef.current.textContent = formattedPrice;
            }
          }

          if (countdownDomRef.current) {
            countdownDomRef.current.style.color = countdownTextColor;
            countdownDomRef.current.style.borderTop = countdownBorderTop;

            if (currentSettings.showCountdown) {
              const formattedCountdown = computeBarCountdown(
                rawLastCandle || lastCandle,
                granularityRef.current,
                isReplayActiveRef.current
              );
              currentCountdownTextRef.current = formattedCountdown;
              if (countdownDomRef.current.style.display !== 'block') {
                countdownDomRef.current.style.display = 'block';
              }
              const isClosedLabel = formattedCountdown === 'TUTUP';
              countdownDomRef.current.style.letterSpacing = isClosedLabel ? '0.04em' : '';
              countdownDomRef.current.style.fontSize = isClosedLabel ? '9px' : '';
              if (countdownDomRef.current.textContent !== formattedCountdown) {
                countdownDomRef.current.textContent = formattedCountdown;
              }
            } else if (countdownDomRef.current.style.display !== 'none') {
              countdownDomRef.current.style.display = 'none';
            }
          }
        } else if (badgeEl.style.display !== 'none') {
          badgeEl.style.display = 'none';
        }
      } catch {
        if (badgeEl.style.display !== 'none') {
          badgeEl.style.display = 'none';
        }
      }
      try {
        const pw = chartRef.current?.priceScale('right')?.width();
        if (pw && pw > 0 && Math.abs(pw - priceScaleWidthRef.current) > 1) {
          priceScaleWidthRef.current = pw;
          setPriceScaleWidth(pw);
        }
      } catch {
        // ignore
      }
      if (!isUserDraggingRef.current) {
        try {
          syncSpreadPriceLineRef.current?.();
        } catch {
          // ignore
        }
      }
      try {
        smcOverlayRenderRef.current?.();
        if (penStrokesRef.current.length > 0 || currentPenStrokeRef.current !== null) {
          schedulePenCanvasRender();
        }
      } catch {
        // ignore
      }
    }, [computeBarCountdown, schedulePenCanvasRender]);

    const schedulePriceBadgeSync = useCallback(() => {
      if (badgeSyncRafRef.current !== null) return;
      badgeSyncRafRef.current = requestAnimationFrame(() => {
        badgeSyncRafRef.current = null;
        updatePriceBadgePosition();
      });
    }, [updatePriceBadgePosition]);

    // Countdown Timer interval calculation
    useEffect(() => {
      if (!chartSettings.showCountdown) {
        currentCountdownTextRef.current = '';
        if (countdownDomRef.current) countdownDomRef.current.style.display = 'none';
        return;
      }

      const updateTimer = () => {
        const rawLastCandle = candlesRef.current[candlesRef.current.length - 1];
        if (!rawLastCandle) return;

        const currentSettings = chartSettingsRef.current;
        const ct = currentSettings.chartType;
        const useSanitizedTail =
          (ct === 'heikin_ashi' || ct === 'renko' || ct === 'point_figure') &&
          sanitizedCandlesRef.current.length > 0;
        const colorCandle = useSanitizedTail
          ? sanitizedCandlesRef.current[sanitizedCandlesRef.current.length - 1]
          : rawLastCandle;

        const bullColor = currentSettings.bullishBodyColor || '#141312';
        const bearColor = currentSettings.bearishBodyColor || '#ea580c';
        const openVal = typeof colorCandle.open === 'number' && !isNaN(colorCandle.open) ? colorCandle.open : colorCandle.close;
        const isBullish = colorCandle.close >= openVal;
        const badgeColor = isBullish ? bullColor : bearColor;
        const isLight = isColorLight(badgeColor);

        const formattedCountdown = computeBarCountdown(
          rawLastCandle,
          granularityRef.current,
          isReplayActiveRef.current
        );
        currentCountdownTextRef.current = formattedCountdown;
        if (countdownDomRef.current) {
          if (countdownDomRef.current.style.display !== 'block') {
            countdownDomRef.current.style.display = 'block';
          }
          countdownDomRef.current.style.color = isLight ? '#131722' : 'rgba(255, 255, 255, 0.92)';
          countdownDomRef.current.style.borderTop = isLight ? '1px solid rgba(19, 23, 34, 0.25)' : '1px solid rgba(255, 255, 255, 0.2)';
          const isClosedLabel = formattedCountdown === 'TUTUP';
          countdownDomRef.current.style.letterSpacing = isClosedLabel ? '0.04em' : '';
          countdownDomRef.current.style.fontSize = isClosedLabel ? '9px' : '';
          if (countdownDomRef.current.textContent !== formattedCountdown) {
            countdownDomRef.current.textContent = formattedCountdown;
          }
        }
      };

      updateTimer();
      const interval = setInterval(updateTimer, 500);
      return () => clearInterval(interval);
    }, [chartSettings.showCountdown, granularity, isReplayActive, computeBarCountdown]);

    // Initialize Chart and Series Engine
    useEffect(() => {
      if (!containerRef.current) return;

      const container = containerRef.current;
      const currentSettings = chartSettingsRef.current;

      const isDark = currentSettings.theme === 'dark' || currentSettings.theme === 'black';
      const bgSolid = isDark ? (currentSettings.theme === 'black' ? '#000000' : '#131722') : '#ffffff';
      const textColor = isDark ? '#e5e5e5' : '#737373';
      const borderColor = isDark ? 'rgba(209, 212, 220, 0.15)' : '#e5e5e5';
      const gridColor = currentSettings.gridColor || (isDark ? 'rgba(209, 212, 220, 0.05)' : 'rgba(19, 23, 34, 0.04)');

      const initWidth = container.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1024);
      const initMetrics = getResponsiveChartMetrics(initWidth);
      lastViewportTierRef.current = initMetrics.tier;
      currentShiftVisibleRangeRef.current = true;
      hasUserAdjustedZoomRef.current = false;

      const chart = createChart(container, {
        autoSize: true,
        width: initWidth,
        height: container.clientHeight || 500,
        layout: {
          background: {
            type: ColorType.Solid,
            color: 'transparent',
          },
          textColor,
          fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
          fontSize: initMetrics.fontSize,
          attributionLogo: false,
        },
        localization: {
          locale: 'id-ID',
          dateFormat: 'dd MMM \'yy',
          timeFormatter: (time: any) => {
            const tz = chartSettingsRef.current?.timezone || 'Asia/Jakarta';
            const gran = granularityRef.current;
            if (typeof time === 'number') {
              return formatCrosshairDateTime(time, tz, gran < 60);
            }
            return String(time);
          },
        },
        grid: {
          vertLines: {
            visible: currentSettings.showGridVert ?? true,
            color: gridColor,
            style: getLineStyle(currentSettings.gridStyle),
          },
          horzLines: {
            visible: currentSettings.showGridHorz ?? true,
            color: gridColor,
            style: getLineStyle(currentSettings.gridStyle),
          },
        },
        crosshair: {
          mode: CrosshairMode.Normal,
          vertLine: {
            color: currentSettings.crosshairColor || (isDark ? '#e5e5e5' : '#2a2e39'),
            width: 1,
            style: getLineStyle(currentSettings.crosshairStyle),
            visible: true,
            labelBackgroundColor: '#131722',
          },
          horzLine: {
            color: currentSettings.crosshairColor || (isDark ? '#e5e5e5' : '#2a2e39'),
            width: 1,
            style: getLineStyle(currentSettings.crosshairStyle),
            visible: true,
            labelBackgroundColor: '#131722',
          },
        },
        rightPriceScale: {
          borderColor,
          visible: true,
          autoScale: true,
          mode: currentSettings.logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
          scaleMargins: {
            top: 0.12,
            bottom: 0.28,
          },
          alignLabels: true,
          minimumWidth: initMetrics.priceScaleMinWidth,
        },
        timeScale: {
          borderColor,
          visible: bottomOverlayInsetRef.current <= 0,
          timeVisible: true,
          secondsVisible: granularityRef.current < 60,
          rightOffset: initMetrics.rightOffset,
          barSpacing: initMetrics.barSpacing,
          minBarSpacing: initMetrics.minBarSpacing,
          maxBarSpacing: initMetrics.maxBarSpacing,
          lockVisibleTimeRangeOnResize: true,
          shiftVisibleRangeOnNewBar: true,
          allowShiftVisibleRangeOnWhitespaceReplacement: false,
          allowBoldLabels: false,
          uniformDistribution: false,
          tickMarkFormatter: (time: any, tickMarkType: TickMarkType) => {
            const tz = chartSettingsRef.current?.timezone || 'Asia/Jakarta';
            const gran = granularityRef.current;
            if (typeof time === 'number') {
              return formatTickMark(time, tickMarkType, tz, gran);
            }
            return null;
          },
        },
        handleScroll: {
          mouseWheel: true,
          pressedMouseMove: true,
          horzTouchDrag: true,
          vertTouchDrag: true,
        },
        handleScale: {
          axisPressedMouseMove: {
            time: true,
            price: true,
          },
          mouseWheel: true,
          pinch: true,
          axisDoubleClickReset: {
            time: true,
            price: true,
          },
        },
        kineticScroll: {
          touch: true,
          mouse: true,
        },
        trackingMode: {
          exitMode: TrackingModeExitMode.OnNextTap,
        },
      });

      // Apply runtime safety patches to prevent "Value is null" assertions during rapid touch events
      patchChartTouchSafety(chart);

      chartRef.current = chart;
      setChartVersion((v) => v + 1);

      requestAnimationFrame(() => {
        try {
          const pw = chart.priceScale('right')?.width();
          if (pw && pw > 0 && Math.abs(pw - priceScaleWidthRef.current) > 1) {
            priceScaleWidthRef.current = pw;
            setPriceScaleWidth(pw);
          }
        } catch {
          // ignore
        }
      });

      // Subscribe to crosshair movement
      chart.subscribeCrosshairMove((param) => {
        try {
          if (isNativeCrosshairHiddenRef.current) {
            if (param && param.point) {
              try {
                chart.clearCrosshairPosition();
              } catch {}
            }
            if (isNativeCrosshairActiveRef.current) {
              isNativeCrosshairActiveRef.current = false;
              schedulePenCanvasRender();
            }
            syncFloatingCrosshairRef.current?.(null);
            return;
          }

          const nextNativeActive = Boolean(param && param.point && param.time);
          if (nextNativeActive !== isNativeCrosshairActiveRef.current) {
            isNativeCrosshairActiveRef.current = nextNativeActive;
            schedulePenCanvasRender();
          }

          if (isCutModeRef.current && param && param.point) {
            setCutGuideX(Math.round(param.point.x));
          }

          if (!param || !param.time) {
            syncFloatingCrosshairRef.current?.(null);
            if (lastHoveredTimeRef.current !== null) {
              lastHoveredTimeRef.current = null;
              onHoverCandleRef.current?.(null);
            }
            return;
          }

          const timeVal = typeof param.time === 'number' ? param.time : (param.time as any)?.timestamp || null;
          if (
            bottomOverlayInsetRef.current > 0 &&
            !activeCrosshairRef.current &&
            param.point &&
            typeof timeVal === 'number'
          ) {
            syncFloatingCrosshairRef.current?.({ x: param.point.x, time: timeVal });
          } else {
            syncFloatingCrosshairRef.current?.(null);
          }

          if (timeVal !== lastHoveredTimeRef.current) {
            lastHoveredTimeRef.current = timeVal;
            if (timeVal) {
              const found = candlesMapRef.current.get(timeVal) || null;
              onHoverCandleRef.current?.(found);
            } else {
              onHoverCandleRef.current?.(null);
            }
          }
        } catch {
          // ignore crosshair hover calculation race
        }
      });

      // Subscribe to click for Cut Mode in Replay bar & Backtest Order Line tap selection
      chart.subscribeClick((param) => {
        try {
          if (!isCutModeRef.current) {
            if (
              !isPenDrawingActiveRef.current &&
              param &&
              param.point &&
              mainSeriesRef.current &&
              onSelectChartOrderRef.current
            ) {
              const activeBrokerCodeUpper = (
                symbolInfoRef.current.brokerSymbol || symbolInfoRef.current.code
              ).toUpperCase();
              const activeSymbolOrders = (backtestOrdersRef.current || []).filter(
                (o) =>
                  (o.symbolId === symbolInfoRef.current.id ||
                    o.symbolCode.toUpperCase() === activeBrokerCodeUpper) &&
                  (o.status === 'open' || o.status === 'pending')
              );
              let bestOrder: BacktestPosition | null = null;
              let bestDist = 18;
              for (const ord of activeSymbolOrders) {
                const candidatePrices: number[] = [ord.entryPrice];
                if (typeof ord.takeProfit === 'number' && ord.takeProfit > 0) {
                  candidatePrices.push(ord.takeProfit);
                }
                if (typeof ord.stopLoss === 'number' && ord.stopLoss > 0) {
                  candidatePrices.push(ord.stopLoss);
                }
                for (const px of candidatePrices) {
                  try {
                    const coordY = mainSeriesRef.current.priceToCoordinate(px);
                    if (typeof coordY === 'number' && Number.isFinite(coordY)) {
                      const d = Math.abs(coordY - param.point.y);
                      if (d < bestDist) {
                        bestDist = d;
                        bestOrder = ord;
                      }
                    }
                  } catch {
                    // ignore
                  }
                }
              }
              if (bestOrder && bestOrder.id !== selectedChartOrderIdRef.current) {
                onSelectChartOrderRef.current(bestOrder);
              }
            }
            return;
          }
          if (!onSelectCutPointRef.current) return;
          
          let currentVisibleRange: any = null;
          try {
            currentVisibleRange = chart.timeScale().getVisibleLogicalRange();
          } catch {
            currentVisibleRange = null;
          }
          if (currentVisibleRange && typeof currentVisibleRange.from === 'number' && typeof currentVisibleRange.to === 'number') {
            replayCutPreservedRangeRef.current = {
              from: currentVisibleRange.from,
              to: currentVisibleRange.to,
            };
            userVisibleLogicalRangeRef.current = {
              from: currentVisibleRange.from,
              to: currentVisibleRange.to,
            };
          }
          isReplayCutInProgressRef.current = true;
          isUserScrolledAwayRef.current = true;
          visibleAnchorTimeRef.current = null;

          if (param && param.time) {
            const timeVal = typeof param.time === 'number' ? param.time : (param.time as any)?.timestamp || null;
            if (timeVal) {
              const foundIdx = candlesRef.current.findIndex((c) => c.time === timeVal);
              if (foundIdx !== -1) {
                onSelectCutPointRef.current(foundIdx, timeVal);
                return;
              }
            }
          }

          // Fallback: coordinate to logical index
          if (param && param.point) {
            try {
              const logical = chart.timeScale().coordinateToLogical(param.point.x);
              if (logical !== null && typeof logical === 'number' && !isNaN(logical)) {
                const targetIdx = Math.max(0, Math.min(candlesRef.current.length - 1, Math.round(logical)));
                const targetCandle = candlesRef.current[targetIdx];
                onSelectCutPointRef.current(targetIdx, targetCandle?.time);
              }
            } catch {
              // ignore coordinate conversion error
            }
          }
        } catch {
          // ignore
        }
      });

      // Track when user scrolls away from latest real-time bar
      chart.timeScale().subscribeVisibleLogicalRangeChange((logicalRange) => {
        try {
          if (!logicalRange) return;
          // CRITICAL: Ignore range changes while updating dataset or during an active cut operation
          // to prevent internal lightweight-charts reset from overwriting user range or anchor time!
          if (isUpdatingDatasetRef.current || isReplayCutInProgressRef.current) {
            return;
          }

          const activeBars = sanitizedCandlesRef.current;
          const count = activeBars.length || candlesRef.current.length;
          if (
            count > 0 &&
            typeof logicalRange.to === 'number' &&
            Number.isFinite(logicalRange.to) &&
            Number.isFinite(logicalRange.from) &&
            logicalRange.from < logicalRange.to
          ) {
            const lastIdx = count - 1;
            const span = Math.max(8, logicalRange.to - logicalRange.from);
            const minVisibleBars = Math.min(count, 2);

            // Allow generous TradingView-style free panning left into history and right into future
            // whitespace so kinetic scroll inertia never hits a stiff rubber-band wall.
            const metrics = getResponsiveChartMetrics(
              containerRef.current?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1024)
            );
            const maxAllowedRightMargin = Math.max(
              Math.round(span * 0.85),
              metrics.rightOffset + 10,
              28
            );
            const isCompletelyStranded =
              logicalRange.from > lastIdx || logicalRange.to < 0;
            const isOutOfComfortBounds =
              !isUserDraggingRef.current &&
              (logicalRange.from > lastIdx + 1 - minVisibleBars ||
                logicalRange.to > lastIdx + maxAllowedRightMargin ||
                logicalRange.to < minVisibleBars - 1);

            if (isCompletelyStranded || isOutOfComfortBounds) {
              let clampedFrom: number = Number(logicalRange.from);
              let clampedTo: number = Number(logicalRange.to);
              if (logicalRange.from > lastIdx + 1 - minVisibleBars || logicalRange.to > lastIdx + maxAllowedRightMargin) {
                const maxTo = Math.max(lastIdx + maxAllowedRightMargin, lastIdx + span - minVisibleBars);
                clampedTo = maxTo;
                clampedFrom = clampedTo - span;
              } else {
                clampedTo = minVisibleBars - 1;
                clampedFrom = clampedTo - span;
              }
              if (Number.isFinite(clampedFrom) && Number.isFinite(clampedTo) && clampedFrom < clampedTo) {
                const prevUpdating = isUpdatingDatasetRef.current;
                isUpdatingDatasetRef.current = true;
                try {
                  chart.timeScale().setVisibleLogicalRange({ from: clampedFrom, to: clampedTo });
                } catch {
                  // ignore
                } finally {
                  isUpdatingDatasetRef.current = prevUpdating;
                }
                userVisibleLogicalRangeRef.current = { from: clampedFrom, to: clampedTo };
                const farRightAfterClamp = clampedTo < count - 3;
                isUserScrolledAwayRef.current = farRightAfterClamp;
                showScrollToRealtimeRef.current = farRightAfterClamp;
                setShowScrollToRealtime((prev) => (prev !== farRightAfterClamp ? farRightAfterClamp : prev));
                schedulePriceBadgeSync();
                return;
              }
            }

            const isFarFromRight = logicalRange.to < count - 3;
            isUserScrolledAwayRef.current = isFarFromRight;
            showScrollToRealtimeRef.current = isFarFromRight;
            userVisibleLogicalRangeRef.current = { from: logicalRange.from, to: logicalRange.to };
            setShowScrollToRealtime((prev) => (prev !== isFarFromRight ? isFarFromRight : prev));

            // Only call applyOptions after drag + kinetic scroll inertia settle (>1200ms),
            // preventing mobile touch inertia cancellation & horizontal snap-back jitter.
            const desiredShift = !isFarFromRight;
            if (
              currentShiftVisibleRangeRef.current !== desiredShift &&
              !isUserDraggingRef.current &&
              Date.now() - lastUserInteractAtMsRef.current > 1200
            ) {
              currentShiftVisibleRangeRef.current = desiredShift;
              chart.timeScale().applyOptions({
                shiftVisibleRangeOnNewBar: desiredShift,
                allowShiftVisibleRangeOnWhitespaceReplacement: false,
              });
            }

            // Only anchor historical timestamp when user is genuinely scrolled away from live edge.
            // Storing exact fractional offset prevents ±0.5–1 bar rounding jumps ("maju mundur") on reload.
            if (isFarFromRight && activeBars.length > 0) {
              const centerLogical = (logicalRange.from + logicalRange.to) / 2;
              const anchorIdx = Math.max(0, Math.min(activeBars.length - 1, Math.round(centerLogical)));
              const anchorCandle = activeBars[anchorIdx];
              if (anchorCandle && anchorCandle.time > 0) {
                visibleAnchorTimeRef.current = {
                  centerTime: anchorCandle.time,
                  span: Math.max(1, logicalRange.to - logicalRange.from),
                  offsetFromCenter: logicalRange.to - anchorIdx,
                };
              }
            } else if (!isFarFromRight) {
              visibleAnchorTimeRef.current = null;
            }
          }
          if (
            logicalRange.from !== null &&
            logicalRange.from !== undefined &&
            logicalRange.from < 35 &&
            !isLoadingMoreHistoryRef.current &&
            Date.now() - lastDatasetReloadAtMsRef.current > 300
          ) {
            const now = Date.now();
            if (now - lastLoadMoreTriggerTimeRef.current > 800) {
              lastLoadMoreTriggerTimeRef.current = now;
              onLoadMoreHistoryRef.current?.();
            }
          }
          if (!isUserDraggingRef.current) {
            try {
              const pw = chart.priceScale('right')?.width();
              if (pw && pw > 0 && Math.abs(pw - priceScaleWidthRef.current) > 1) {
                priceScaleWidthRef.current = pw;
                setPriceScaleWidth(pw);
              }
            } catch {
              // ignore
            }
          }
          schedulePriceBadgeSync();
        } catch {
          // ignore
        }
      });

      let tapOrigin: { x: number; y: number; time: number; pointerId: number } | null = null;
      let chartPanOrigin: { x: number; y: number; pointerId: number } | null = null;
      let touchPanOrigin: { x: number; y: number } | null = null;
      let verticalSettleRaf: number | null = null;

      const scheduleVerticalSettleSync = () => {
        if (verticalSettleRaf !== null) {
          cancelAnimationFrame(verticalSettleRaf);
          verticalSettleRaf = null;
        }
        const startTs = performance.now();
        let lastAnchorY: number | null = null;
        let stableFrames = 0;

        const step = () => {
          updatePriceBadgePosition();
          const series = mainSeriesRef.current;
          const activeCandles = sanitizedCandlesRef.current.length > 0 ? sanitizedCandlesRef.current : candlesRef.current;
          const refPrice = activeCandles[activeCandles.length - 1]?.close;
          let curAnchorY: number | null = null;
          if (series && typeof refPrice === 'number') {
            try {
              const py = series.priceToCoordinate(refPrice);
              if (typeof py === 'number' && Number.isFinite(py)) curAnchorY = py;
            } catch {}
          }
          if (lastAnchorY !== null && curAnchorY !== null && Math.abs(curAnchorY - lastAnchorY) < 0.05) {
            stableFrames += 1;
          } else {
            stableFrames = 0;
          }
          lastAnchorY = curAnchorY;
          if (performance.now() - startTs < 480 && stableFrames < 4) {
            verticalSettleRaf = requestAnimationFrame(step);
          } else {
            verticalSettleRaf = null;
          }
        };

        verticalSettleRaf = requestAnimationFrame(step);
      };

      const handlePointerDown = (e: PointerEvent) => {
        aiActivePointerIdsRef.current.add(e.pointerId);
        pauseAiAnimationRef.current?.();
        isUserDraggingRef.current = true;
        lastUserInteractAtMsRef.current = Date.now();
        if (verticalSettleRaf !== null) {
          cancelAnimationFrame(verticalSettleRaf);
          verticalSettleRaf = null;
        }
        if (
          e.isPrimary &&
          !(e.target as HTMLElement | null)?.closest(
            'button, input, textarea, select, form, #drawing_floating_toolbar, #favorite_drawing_tools_bar'
          )
        ) {
          tapOrigin = { x: e.clientX, y: e.clientY, time: Date.now(), pointerId: e.pointerId };
          chartPanOrigin = { x: e.clientX, y: e.clientY, pointerId: e.pointerId };
        } else {
          tapOrigin = null;
          chartPanOrigin = null;
        }
      };

      const handlePointerMove = (e: PointerEvent) => {
        if (e.buttons > 0 || isUserDraggingRef.current) {
          lastUserInteractAtMsRef.current = Date.now();
          schedulePriceBadgeSync();
        }
        if (
          chartPanOrigin &&
          e.pointerId === chartPanOrigin.pointerId &&
          (Math.abs(e.clientX - chartPanOrigin.x) > 6 || Math.abs(e.clientY - chartPanOrigin.y) > 6)
        ) {
          if (selectedStrokeIdRef.current && isDrawingToolbarVisibleRef.current) {
            setDrawingToolbarVisible(false);
          }
          chartPanOrigin = null;
        }
        if (
          tapOrigin &&
          (e.pointerId !== tapOrigin.pointerId ||
            Math.abs(e.clientX - tapOrigin.x) > 9 ||
            Math.abs(e.clientY - tapOrigin.y) > 9)
        ) {
          tapOrigin = null;
        }
        if (
          e.pointerType === 'mouse' &&
          e.buttons === 0 &&
          !isCutModeRef.current &&
          isPenDrawingActiveRef.current
        ) {
          handleChartPenHoverRef.current?.(e.clientX, e.clientY);
        }
      };

      const handleTouchStartSync = (te: TouchEvent) => {
        if (
          (te.target as HTMLElement | null)?.closest(
            'button, input, textarea, select, form, #drawing_floating_toolbar, #favorite_drawing_tools_bar'
          )
        ) {
          touchPanOrigin = null;
          return;
        }
        isUserDraggingRef.current = true;
        lastUserInteractAtMsRef.current = Date.now();
        aiActiveTouchCountRef.current = te.touches.length;
        pauseAiAnimationRef.current?.();
        if (te.touches.length >= 2) {
          hasUserAdjustedZoomRef.current = true;
          if (selectedStrokeIdRef.current && isDrawingToolbarVisibleRef.current) {
            setDrawingToolbarVisible(false);
          }
          touchPanOrigin = null;
        } else if (te.touches.length === 1) {
          touchPanOrigin = { x: te.touches[0].clientX, y: te.touches[0].clientY };
        }
      };

      const handleTouchMoveSync = (te: TouchEvent) => {
        lastUserInteractAtMsRef.current = Date.now();
        schedulePriceBadgeSync();
        if (
          (te.target as HTMLElement | null)?.closest(
            'button, input, textarea, select, form, #drawing_floating_toolbar, #favorite_drawing_tools_bar'
          )
        ) {
          return;
        }
        if (te.touches.length >= 2) {
          hasUserAdjustedZoomRef.current = true;
          if (selectedStrokeIdRef.current && isDrawingToolbarVisibleRef.current) {
            setDrawingToolbarVisible(false);
          }
          touchPanOrigin = null;
        } else if (touchPanOrigin && te.touches.length === 1) {
          if (
            Math.hypot(te.touches[0].clientX - touchPanOrigin.x, te.touches[0].clientY - touchPanOrigin.y) > 6
          ) {
            if (selectedStrokeIdRef.current && isDrawingToolbarVisibleRef.current) {
              setDrawingToolbarVisible(false);
            }
            touchPanOrigin = null;
          }
        }
      };

      const handleTouchEndSync = (te: TouchEvent) => {
        aiActiveTouchCountRef.current = te.touches.length;
        if (te.touches.length === 0) {
          isUserDraggingRef.current = false;
          scheduleResumeAiAnimationRef.current?.(380);
        }
        lastUserInteractAtMsRef.current = Date.now();
        touchPanOrigin = null;
      };

      const handlePointerLeave = () => {
        // Keep active Crosshair-First target parked when pointer leaves so touch aiming or HUD clicks never wipe it
      };

      const handlePointerCancel = (e: PointerEvent) => {
        aiActivePointerIdsRef.current.delete(e.pointerId);
        isUserDraggingRef.current = false;
        lastUserInteractAtMsRef.current = Date.now();
        tapOrigin = null;
        chartPanOrigin = null;
        touchPanOrigin = null;
        scheduleResumeAiAnimationRef.current?.(380);
        updatePriceBadgePosition();
        scheduleVerticalSettleSync();
      };

      const handlePointerUp = (e: PointerEvent) => {
        aiActivePointerIdsRef.current.delete(e.pointerId);
        isUserDraggingRef.current = false;
        lastUserInteractAtMsRef.current = Date.now();
        scheduleResumeAiAnimationRef.current?.(380);
        updatePriceBadgePosition();
        scheduleVerticalSettleSync();

        const isValidTap =
          tapOrigin &&
          e.pointerId === tapOrigin.pointerId &&
          Date.now() - tapOrigin.time < 450 &&
          Math.abs(e.clientX - tapOrigin.x) <= 9 &&
          Math.abs(e.clientY - tapOrigin.y) <= 9 &&
          !(e.target as HTMLElement | null)?.closest(
            'button, input, form, #favorite_drawing_tools_bar'
          );

        if (isValidTap && !isCutModeRef.current && !isPenDrawingActiveRef.current) {
          const hitDrawing = handleTapSelectPenStrokeRef.current?.(e.clientX, e.clientY) ?? false;
          if (hitDrawing) {
            tapOrigin = null;
            return;
          }
        }

        if (
          isValidTap &&
          !isCutModeRef.current &&
          !isPenDrawingActiveRef.current &&
          mainSeriesRef.current &&
          onSelectChartOrderRef.current
        ) {
          const rect = container.getBoundingClientRect();
          const localY = e.clientY - rect.top;
          const activeBrokerCodeUpper = (
            symbolInfoRef.current.brokerSymbol || symbolInfoRef.current.code
          ).toUpperCase();
          const activeSymbolOrders = (backtestOrdersRef.current || []).filter(
            (o) =>
              (o.symbolId === symbolInfoRef.current.id ||
                o.symbolCode.toUpperCase() === activeBrokerCodeUpper) &&
              (o.status === 'open' || o.status === 'pending')
          );
          let bestOrder: BacktestPosition | null = null;
          let bestDist = 24;
          for (const ord of activeSymbolOrders) {
            const candidatePrices: number[] = [ord.entryPrice];
            if (typeof ord.takeProfit === 'number' && ord.takeProfit > 0) {
              candidatePrices.push(ord.takeProfit);
            }
            if (typeof ord.stopLoss === 'number' && ord.stopLoss > 0) {
              candidatePrices.push(ord.stopLoss);
            }
            for (const px of candidatePrices) {
              try {
                const coordY = mainSeriesRef.current.priceToCoordinate(px);
                if (typeof coordY === 'number' && Number.isFinite(coordY)) {
                  const d = Math.abs(coordY - localY);
                  if (d < bestDist) {
                    bestDist = d;
                    bestOrder = ord;
                  }
                }
              } catch {
                // ignore
              }
            }
          }
          if (bestOrder && bestOrder.id !== selectedChartOrderIdRef.current) {
            onSelectChartOrderRef.current(bestOrder);
          }
        }
        tapOrigin = null;
        chartPanOrigin = null;
      };

      const handleWheel = (e: WheelEvent) => {
        pauseAiAnimationRef.current?.();
        if (aiWheelPauseTimerRef.current !== null) {
          window.clearTimeout(aiWheelPauseTimerRef.current);
        }
        aiWheelPauseTimerRef.current = window.setTimeout(() => {
          aiWheelPauseTimerRef.current = null;
          scheduleResumeAiAnimationRef.current?.(160);
        }, 550);
        lastUserInteractAtMsRef.current = Date.now();
        if (Math.abs(e.deltaY) > 0 || e.ctrlKey) {
          hasUserAdjustedZoomRef.current = true;
        }
        if (
          selectedStrokeIdRef.current &&
          isDrawingToolbarVisibleRef.current &&
          !(e.target as HTMLElement | null)?.closest('#drawing_floating_toolbar')
        ) {
          setDrawingToolbarVisible(false);
        }
        schedulePriceBadgeSync();
        scheduleVerticalSettleSync();
      };

      const handleDblClick = () => {
        hasUserAdjustedZoomRef.current = false;
        lastUserInteractAtMsRef.current = Date.now();
        schedulePriceBadgeSync();
        scheduleVerticalSettleSync();
      };

      const handleWindowPointerEnd = (e: PointerEvent) => {
        if (aiActivePointerIdsRef.current.has(e.pointerId)) {
          aiActivePointerIdsRef.current.delete(e.pointerId);
          if (aiActivePointerIdsRef.current.size === 0 && aiActiveTouchCountRef.current === 0) {
            isUserDraggingRef.current = false;
            scheduleResumeAiAnimationRef.current?.(380);
          }
        }
      };

      container.addEventListener('pointerdown', handlePointerDown, { passive: true });
      container.addEventListener('pointermove', handlePointerMove, { passive: true });
      container.addEventListener('touchstart', handleTouchStartSync, { passive: true });
      container.addEventListener('touchmove', handleTouchMoveSync, { passive: true });
      container.addEventListener('touchend', handleTouchEndSync, { passive: true });
      container.addEventListener('touchcancel', handleTouchEndSync, { passive: true });
      container.addEventListener('pointerup', handlePointerUp, { passive: true });
      container.addEventListener('pointercancel', handlePointerCancel, { passive: true });
      container.addEventListener('pointerleave', handlePointerLeave, { passive: true });
      container.addEventListener('wheel', handleWheel, { passive: true });
      container.addEventListener('dblclick', handleDblClick, { passive: true });
      window.addEventListener('pointerup', handleWindowPointerEnd, { passive: true });
      window.addEventListener('pointercancel', handleWindowPointerEnd, { passive: true });

      return () => {
        if (verticalSettleRaf !== null) {
          cancelAnimationFrame(verticalSettleRaf);
          verticalSettleRaf = null;
        }
        if (pendingRangeRestoreRafRef.current !== null) {
          cancelAnimationFrame(pendingRangeRestoreRafRef.current);
          pendingRangeRestoreRafRef.current = null;
        }
        container.removeEventListener('pointerdown', handlePointerDown);
        container.removeEventListener('pointermove', handlePointerMove);
        container.removeEventListener('touchstart', handleTouchStartSync);
        container.removeEventListener('touchmove', handleTouchMoveSync);
        container.removeEventListener('touchend', handleTouchEndSync);
        container.removeEventListener('touchcancel', handleTouchEndSync);
        container.removeEventListener('pointerup', handlePointerUp);
        container.removeEventListener('pointercancel', handlePointerCancel);
        container.removeEventListener('pointerleave', handlePointerLeave);
        container.removeEventListener('wheel', handleWheel);
        container.removeEventListener('dblclick', handleDblClick);
        window.removeEventListener('pointerup', handleWindowPointerEnd);
        window.removeEventListener('pointercancel', handleWindowPointerEnd);
        chart.remove();
        chartRef.current = null;
        mainSeriesRef.current = null;
        volumeSeriesRef.current = null;
        baselinePriceLineRef.current = null;
        spreadPriceLineRef.current = null;
        spreadLineStateRef.current = null;
      };
    }, [updatePriceBadgePosition, schedulePriceBadgeSync]);

    // Helper to compute / transform sanitized candles for active chart type
    const getTransformedCandles = useCallback(
      (raw: Candle[], type: ChartSettings['chartType'], decimals: number): TransformedCandle[] => {
        return getTransformedSeriesCandles(raw, type, granularityRef.current, decimals);
      },
      []
    );

    // Helper to update previous close & session high/low price lines on series
    const updatePriceLines = useCallback((sanitizedCandles: Array<{ time: UTCTimestamp; open: number; high: number; low: number; close: number }>, settings: ChartSettings) => {
      const series = mainSeriesRef.current;
      if (!series) return;

      if (prevClosePriceLineRef.current) {
        try {
          series.removePriceLine(prevClosePriceLineRef.current);
        } catch {
          // ignore
        }
        prevClosePriceLineRef.current = null;
      }
      if (highPriceLineRef.current) {
        try {
          series.removePriceLine(highPriceLineRef.current);
        } catch {
          // ignore
        }
        highPriceLineRef.current = null;
      }
      if (lowPriceLineRef.current) {
        try {
          series.removePriceLine(lowPriceLineRef.current);
        } catch {
          // ignore
        }
        lowPriceLineRef.current = null;
      }

      if (sanitizedCandles.length < 2 || settings.showMainSeries === false) return;

      // Prev Close Line
      if (settings.showPrevCloseLine) {
        const lastCandle = sanitizedCandles[sanitizedCandles.length - 1];
        const prevCandle = sanitizedCandles[sanitizedCandles.length - 2];
        const prevClosePrice = prevCandle ? prevCandle.close : lastCandle.open;

        try {
          prevClosePriceLineRef.current = series.createPriceLine({
            price: prevClosePrice,
            color: settings.prevCloseLineColor || '#737373',
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: 'Kemarin',
          });
        } catch {
          // ignore
        }
      }

      // High / Low Lines
      if (settings.showHighLowLine) {
        const recentCandles = sanitizedCandles.slice(-100);
        let sessionHigh = -Infinity;
        let sessionLow = Infinity;
        for (let i = 0; i < recentCandles.length; i++) {
          if (recentCandles[i].high > sessionHigh) sessionHigh = recentCandles[i].high;
          if (recentCandles[i].low < sessionLow) sessionLow = recentCandles[i].low;
        }

        if (sessionHigh > 0 && sessionHigh !== -Infinity) {
          try {
            highPriceLineRef.current = series.createPriceLine({
              price: sessionHigh,
              color: settings.highLowLineColor || '#3b82f6',
              lineWidth: 1,
              lineStyle: LineStyle.Dotted,
              axisLabelVisible: true,
              title: 'High Sesi',
            });
          } catch {
            // ignore
          }
        }

        if (sessionLow > 0 && sessionLow !== Infinity) {
          try {
            lowPriceLineRef.current = series.createPriceLine({
              price: sessionLow,
              color: settings.highLowLineColor || '#3b82f6',
              lineWidth: 1,
              lineStyle: LineStyle.Dotted,
              axisLabelVisible: true,
              title: 'Low Sesi',
            });
          } catch {
            // ignore
          }
        }
      }
    }, []);

    // Sync broker Ask/Spread horizontal line in-place without recreating the series
    const syncSpreadPriceLine = useCallback(() => {
      const series = mainSeriesRef.current;
      const chart = chartRef.current;
      if (!series || !chart) {
        spreadPriceLineRef.current = null;
        spreadLineStateRef.current = null;
        return;
      }

      const currentSettings = chartSettingsRef.current;
      const spreadInfo = brokerSpreadRef.current;
      const shouldShow = Boolean(
        spreadInfo &&
          !isReplayActiveRef.current &&
          currentSettings.showMainSeries !== false &&
          (currentSettings.showSpreadLine ?? true) &&
          spreadInfo.bid > 0 &&
          spreadInfo.ask >= spreadInfo.bid
      );

      if (!shouldShow || !spreadInfo) {
        if (spreadPriceLineRef.current) {
          try {
            series.removePriceLine(spreadPriceLineRef.current);
          } catch {
            // ignore
          }
          spreadPriceLineRef.current = null;
        }
        spreadLineStateRef.current = null;
        return;
      }

      const rawLast = candlesRef.current[candlesRef.current.length - 1];
      const chartBid =
        rawLast && typeof rawLast.close === 'number' && Number.isFinite(rawLast.close) && rawLast.close > 0
          ? rawLast.close
          : spreadInfo.bid;
      const askLinePrice = chartBid + Math.max(0, spreadInfo.spreadPrice);
      if (!Number.isFinite(askLinePrice) || askLinePrice <= 0) {
        return;
      }

      let axisLabelVisible = false;
      try {
        const yBid = series.priceToCoordinate(chartBid);
        const yAsk = series.priceToCoordinate(askLinePrice);
        if (
          yBid !== null &&
          yAsk !== null &&
          typeof yBid === 'number' &&
          typeof yAsk === 'number' &&
          Number.isFinite(yBid) &&
          Number.isFinite(yAsk)
        ) {
          axisLabelVisible = Math.abs(yAsk - yBid) >= 24;
        }
      } catch {
        axisLabelVisible = false;
      }

      const lineColor = currentSettings.spreadLineColor || '#ea580c';
      const prev = spreadLineStateRef.current;
      if (
        spreadPriceLineRef.current &&
        prev &&
        prev.price === askLinePrice &&
        prev.color === lineColor &&
        prev.axisLabelVisible === axisLabelVisible
      ) {
        return;
      }

      const options = {
        price: askLinePrice,
        color: lineColor,
        lineWidth: 1 as const,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible,
        title: axisLabelVisible ? 'Ask' : '',
      };

      if (spreadPriceLineRef.current) {
        try {
          spreadPriceLineRef.current.applyOptions(options);
          spreadLineStateRef.current = {
            price: askLinePrice,
            color: lineColor,
            axisLabelVisible,
          };
        } catch {
          spreadPriceLineRef.current = null;
          spreadLineStateRef.current = null;
        }
      } else {
        try {
          spreadPriceLineRef.current = series.createPriceLine(options);
          spreadLineStateRef.current = {
            price: askLinePrice,
            color: lineColor,
            axisLabelVisible,
          };
        } catch {
          spreadPriceLineRef.current = null;
          spreadLineStateRef.current = null;
        }
      }
    }, []);
    syncSpreadPriceLineRef.current = syncSpreadPriceLine;

    useEffect(() => {
      syncSpreadPriceLine();
    }, [
      brokerSpread,
      chartSettings.showSpreadLine,
      chartSettings.spreadLineColor,
      chartSettings.showMainSeries,
      chartSettings.chartType,
      isReplayActive,
      symbolInfo.id,
      syncSpreadPriceLine,
    ]);

    // Create / Reconfigure Series based on chartType and style settings
    useEffect(() => {
      if (!chartRef.current) return;
      const chart = chartRef.current;
      const currentSettings = chartSettingsRef.current;

      if (baselinePriceLineRef.current && mainSeriesRef.current) {
        try {
          mainSeriesRef.current.removePriceLine(baselinePriceLineRef.current);
        } catch {
          // ignore
        }
        baselinePriceLineRef.current = null;
      }
      if (spreadPriceLineRef.current && mainSeriesRef.current) {
        try {
          mainSeriesRef.current.removePriceLine(spreadPriceLineRef.current);
        } catch {
          // ignore
        }
      }
      spreadPriceLineRef.current = null;
      spreadLineStateRef.current = null;

      if (mainSeriesRef.current) {
        try {
          chart.removeSeries(mainSeriesRef.current);
        } catch {
          // ignore
        }
        mainSeriesRef.current = null;
      }
      if (volumeSeriesRef.current) {
        try {
          chart.removeSeries(volumeSeriesRef.current);
        } catch {
          // ignore
        }
        volumeSeriesRef.current = null;
      }

      const prevChartType = lastDataSignatureRef.current.chartType;
      const transformed = getTransformedCandles(
        candlesRef.current,
        currentSettings.chartType,
        symbolInfo.decimals
      );
      const baselinePrice =
        currentSettings.chartType === 'baseline' && transformed.length > 0
          ? computeBaselinePrice(transformed)
          : undefined;

      const { series, volumeSeries, baselinePriceLine } = createSeriesForChartType(
        chart,
        currentSettings.chartType,
        currentSettings,
        symbolInfo.decimals,
        {
          lineWidthScale: 1,
          lastValueVisible: false,
          baselinePrice,
        }
      );

      mainSeriesRef.current = series;
      volumeSeriesRef.current = volumeSeries;
      baselinePriceLineRef.current = baselinePriceLine;
      sanitizedCandlesRef.current = transformed;

      if (transformed.length > 0) {
        try {
          setSeriesDataForChartType(
            series,
            volumeSeries,
            currentSettings.chartType,
            transformed,
            currentSettings,
            smcSettingsRef.current,
            smcDataRef.current
          );
          const isSeriesVisible = currentSettings.showMainSeries !== false;
          series.applyOptions({
            visible: isSeriesVisible,
            priceLineVisible: isSeriesVisible ? (currentSettings.showLastPriceLine ?? true) : false,
          });
          if (volumeSeries) {
            volumeSeries.applyOptions({ visible: isSeriesVisible });
          }
          if (!isSeriesVisible) {
            const ps = chart.priceScale('right');
            if (!ps.getVisibleRange()) {
              const recent = transformed.slice(-80);
              let minP = Infinity;
              let maxP = -Infinity;
              for (const bar of recent) {
                if (bar.low < minP) minP = bar.low;
                if (bar.high > maxP) maxP = bar.high;
              }
              if (Number.isFinite(minP) && Number.isFinite(maxP) && maxP > minP) {
                ps.setVisibleRange({ from: minP, to: maxP });
              }
            }
          }
        } catch {
          // ignore series initialization data race
        }

        updatePriceLines(transformed, currentSettings);

        const lastItem = transformed[transformed.length - 1];
        const prevLastItem = transformed.length > 1 ? transformed[transformed.length - 2] : undefined;
        lastDataSignatureRef.current = {
          symbolId: symbolInfo.id,
          granularity,
          chartType: currentSettings.chartType,
          firstTimestamp: transformed[0]?.time || 0,
          lastTimestamp: lastItem?.time || 0,
          length: transformed.length,
          isReplayActive,
          lastBarSnapshot: lastItem
            ? { time: lastItem.time, open: lastItem.open, high: lastItem.high, low: lastItem.low, close: lastItem.close }
            : undefined,
          prevLastBarSnapshot: prevLastItem
            ? {
                time: prevLastItem.time,
                open: prevLastItem.open,
                high: prevLastItem.high,
                low: prevLastItem.low,
                close: prevLastItem.close,
              }
            : undefined,
        };

        const switchedPriceBasedType =
          prevChartType !== currentSettings.chartType &&
          (currentSettings.chartType === 'renko' ||
            currentSettings.chartType === 'point_figure' ||
            prevChartType === 'renko' ||
            prevChartType === 'point_figure');

        if (!switchedPriceBasedType && userVisibleLogicalRangeRef.current && isUserScrolledAwayRef.current) {
          try {
            chart.timeScale().setVisibleLogicalRange(userVisibleLogicalRangeRef.current);
          } catch {
            chart.timeScale().scrollToRealTime();
          }
        } else {
          try {
            chart.priceScale('right').applyOptions({ autoScale: true });
            chart.timeScale().scrollToRealTime();
          } catch {
            // ignore
          }
        }
        requestAnimationFrame(() => {
          updatePriceBadgePosition();
          syncSpreadPriceLine();
          smcOverlayRenderRef.current?.();
        });
      } else {
        lastDataSignatureRef.current = {
          ...lastDataSignatureRef.current,
          chartType: currentSettings.chartType,
          firstTimestamp: 0,
          lastTimestamp: 0,
          length: 0,
          lastBarSnapshot: undefined,
          prevLastBarSnapshot: undefined,
        };
      }
    }, [chartSettings.chartType, symbolInfo.decimals, getTransformedCandles, updatePriceBadgePosition, updatePriceLines]);

    // Apply Real-time Chart Options & Style updates
    useEffect(() => {
      if (!chartRef.current || !mainSeriesRef.current) return;
      const chart = chartRef.current;
      const series = mainSeriesRef.current;
      const currentSettings = chartSettings;

      const isDark = currentSettings.theme === 'dark' || currentSettings.theme === 'black';
      const textColor = isDark ? '#e5e5e5' : '#737373';
      const borderColor = isDark ? 'rgba(209, 212, 220, 0.15)' : '#e5e5e5';
      const gridColor = currentSettings.gridColor || (isDark ? 'rgba(209, 212, 220, 0.05)' : 'rgba(0, 0, 0, 0.04)');

      chart.applyOptions({
        layout: {
          background: {
            type: ColorType.Solid,
            color: 'transparent',
          },
          textColor,
        },
        grid: {
          vertLines: {
            visible: currentSettings.showGridVert ?? true,
            color: gridColor,
            style: getLineStyle(currentSettings.gridStyle),
          },
          horzLines: {
            visible: currentSettings.showGridHorz ?? true,
            color: gridColor,
            style: getLineStyle(currentSettings.gridStyle),
          },
        },
        crosshair: {
          mode: isNativeCrosshairHiddenRef.current ? CrosshairMode.Hidden : CrosshairMode.Normal,
          vertLine: {
            color: currentSettings.crosshairColor || (isDark ? '#e5e5e5' : '#2a2e39'),
            width: 1,
            style: getLineStyle(currentSettings.crosshairStyle),
            visible: true,
            labelBackgroundColor: '#131722',
          },
          horzLine: {
            color: currentSettings.crosshairColor || (isDark ? '#e5e5e5' : '#2a2e39'),
            width: 1,
            style: getLineStyle(currentSettings.crosshairStyle),
            visible: true,
            labelBackgroundColor: '#131722',
          },
        },
        rightPriceScale: {
          borderColor,
          mode: currentSettings.logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
          scaleMargins: {
            top: 0.12,
            bottom: 0.28,
          },
          alignLabels: true,
        },
        timeScale: {
          borderColor,
          visible: bottomOverlayInsetRef.current <= 0,
          secondsVisible: granularityRef.current < 60,
        },
      });

      const bullColor = currentSettings.bullishBodyColor || '#089981';
      const bearColor = currentSettings.bearishBodyColor || '#f23645';
      const bullBorder = currentSettings.bullishBorderColor || bullColor;
      const bearBorder = currentSettings.bearishBorderColor || bearColor;
      const bullWick = currentSettings.bullishWickColor || bullColor;
      const bearWick = currentSettings.bearishWickColor || bearColor;

      const effectiveDecimals = currentSettings.precision >= 0 ? currentSettings.precision : symbolInfo.decimals;
      const priceFormat = {
        type: 'price' as const,
        precision: effectiveDecimals,
        minMove: 1 / Math.pow(10, effectiveDecimals),
      };

      const showLastPriceLine = currentSettings.showLastPriceLine ?? true;
      const lastPriceColor = currentSettings.lastPriceLineColor || bullColor;
      const isMainSeriesVisible = currentSettings.showMainSeries !== false;

      try {
        if (!isMainSeriesVisible) {
          const ps = chart.priceScale('right');
          const curRange = ps.getVisibleRange();
          if (curRange && Number.isFinite(curRange.from) && Number.isFinite(curRange.to)) {
            ps.setVisibleRange(curRange);
          } else if (sanitizedCandlesRef.current.length > 0) {
            const recent = sanitizedCandlesRef.current.slice(-80);
            let minP = Infinity;
            let maxP = -Infinity;
            for (const bar of recent) {
              if (bar.low < minP) minP = bar.low;
              if (bar.high > maxP) maxP = bar.high;
            }
            if (Number.isFinite(minP) && Number.isFinite(maxP) && maxP > minP) {
              ps.setVisibleRange({ from: minP, to: maxP });
            }
          }
        }
        series.applyOptions({
          visible: isMainSeriesVisible,
          priceFormat,
          priceLineVisible: isMainSeriesVisible ? showLastPriceLine : false,
          priceLineColor: lastPriceColor,
        });
        if (volumeSeriesRef.current) {
          volumeSeriesRef.current.applyOptions({ visible: isMainSeriesVisible });
        }
        if (isMainSeriesVisible && isAutoScaleRef.current) {
          try {
            chart.priceScale('right').setAutoScale(true);
          } catch {}
        }

        const ct = currentSettings.chartType;
        if (ct === 'line' || ct === 'line_markers' || ct === 'step_line') {
          series.applyOptions({
            color: bullColor,
            pointMarkersVisible: ct === 'line_markers',
          });
        } else if (ct === 'area') {
          series.applyOptions({
            topColor: `${bullColor}44`,
            bottomColor: `${bullColor}05`,
            lineColor: bullColor,
          });
        } else if (ct === 'area_hlc') {
          series.applyOptions({
            highLineColor: bullColor,
            lowLineColor: bearColor,
            closeLineColor: isDark ? '#f0f0f0' : '#131722',
            upperFillColor: `${bullColor}30`,
            lowerFillColor: `${bearColor}28`,
          });
        } else if (ct === 'baseline') {
          series.applyOptions({
            topLineColor: bullColor,
            topFillColor1: `${bullColor}45`,
            topFillColor2: `${bullColor}08`,
            bottomLineColor: bearColor,
            bottomFillColor1: `${bearColor}08`,
            bottomFillColor2: `${bearColor}45`,
          });
        } else if (ct === 'columns' || ct === 'point_figure') {
          series.applyOptions({
            upColor: bullColor,
            downColor: bearColor,
          });
        } else if (ct === 'high_low') {
          series.applyOptions({
            upColor: bullColor,
            downColor: bearColor,
            borderVisible: currentSettings.showBorders ?? true,
          });
        } else if (ct === 'candle_volume') {
          series.applyOptions({
            showBorders: currentSettings.showBorders ?? true,
            showWicks: currentSettings.showWicks ?? true,
          });
        } else if (ct === 'bar') {
          series.applyOptions({
            upColor: bullColor,
            downColor: bearColor,
          });
        } else if (ct === 'candle' || ct === 'hollow' || ct === 'heikin_ashi' || ct === 'renko') {
          const isHollow = ct === 'hollow';
          const isRenko = ct === 'renko';
          series.applyOptions({
            upColor: isHollow ? 'transparent' : (currentSettings.showBody ? bullColor : 'transparent'),
            downColor: currentSettings.showBody ? bearColor : 'transparent',
            borderVisible: isHollow || isRenko ? true : currentSettings.showBorders,
            borderUpColor: bullBorder,
            borderDownColor: bearBorder,
            wickVisible: isRenko ? false : currentSettings.showWicks,
            wickUpColor: isRenko ? 'transparent' : bullWick,
            wickDownColor: isRenko ? 'transparent' : bearWick,
          });
        }
      } catch {
        // ignore series options update race
      }

      if (sanitizedCandlesRef.current.length > 0) {
        updatePriceLines(sanitizedCandlesRef.current, currentSettings);
        const ct = currentSettings.chartType;
        if (
          ct === 'candle' ||
          ct === 'hollow' ||
          ct === 'bar' ||
          ct === 'heikin_ashi' ||
          ct === 'renko' ||
          ct === 'candle_volume' ||
          ct === 'columns' ||
          ct === 'high_low'
        ) {
          const prevUpdating = isUpdatingDatasetRef.current;
          isUpdatingDatasetRef.current = true;
          try {
            let curRange: any = null;
            try {
              curRange = chart.timeScale().getVisibleLogicalRange();
            } catch {
              curRange = null;
            }
            setSeriesDataForChartType(
              series,
              volumeSeriesRef.current,
              ct,
              sanitizedCandlesRef.current,
              currentSettings,
              smcSettingsRef.current,
              smcDataRef.current
            );
            if (curRange && Number.isFinite(curRange.from) && Number.isFinite(curRange.to) && curRange.from < curRange.to) {
              try {
                const count = sanitizedCandlesRef.current.length;
                if (count > 0) {
                  const lastIdx = count - 1;
                  const span = Math.max(8, curRange.to - curRange.from);
                  const minVis = Math.min(count, Math.max(4, Math.round(span * 0.15)), 12);
                  let from = curRange.from;
                  let to = curRange.to;
                  if (from > lastIdx + 1 - minVis) {
                    from = lastIdx + 1 - minVis;
                    to = from + span;
                  } else if (to < minVis - 1) {
                    to = minVis - 1;
                    from = to - span;
                  }
                  chart.timeScale().setVisibleLogicalRange({ from, to });
                } else {
                  chart.timeScale().setVisibleLogicalRange(curRange);
                }
              } catch {
                // ignore
              }
            }
          } catch {
            // ignore
          } finally {
            isUpdatingDatasetRef.current = prevUpdating;
          }
        }
      }
      syncSpreadPriceLine();
      requestAnimationFrame(updatePriceBadgePosition);
    }, [chartSettings, symbolInfo.decimals, updatePriceLines, updatePriceBadgePosition, syncSpreadPriceLine]);

    // Toggle native bottom timeScale visibility when FloatingTimeAxisOverlay is rendered above BottomBar
    useEffect(() => {
      const chart = chartRef.current;
      if (!chart) return;
      try {
        chart.applyOptions({
          timeScale: {
            visible: bottomOverlayInset <= 0,
          },
        });
      } catch {
        // ignore if chart disposed
      }
    }, [bottomOverlayInset, chartVersion]);

    // Sync Backtest/MT Entry / TP / SL horizontal price lines via diffing & applyOptions (zero recreation thrash on live ticks)
    useEffect(() => {
      const series = mainSeriesRef.current;
      const registry = backtestPriceLinesMapRef.current;

      if (!series || backtestPriceLinesSeriesRef.current !== series) {
        if (backtestPriceLinesSeriesRef.current && registry.size > 0) {
          for (const entry of registry.values()) {
            try {
              backtestPriceLinesSeriesRef.current.removePriceLine(entry.line);
            } catch {
              // ignore
            }
          }
          registry.clear();
        }
        backtestPriceLinesSeriesRef.current = series;
      }

      if (!series) return;

      const activeBrokerCodeUpper = (symbolInfo.brokerSymbol || symbolInfo.code).toUpperCase();
      const activeSymbolOrders = (backtestOrders || []).filter(
        (o) =>
          (o.symbolId === symbolInfo.id ||
            o.symbolCode.toUpperCase() === activeBrokerCodeUpper) &&
          (o.status === 'open' || o.status === 'pending')
      );

      interface DesiredPriceLineSpec {
        price: number;
        color: string;
        lineWidth: 1 | 2 | 3 | 4;
        lineStyle: LineStyle;
        title: string;
      }

      const desiredSpecs = new Map<string, DesiredPriceLineSpec>();

      const resolvedOrderLineStyle =
        chartSettings.orderLineStyle === 'dashed'
          ? LineStyle.Dashed
          : chartSettings.orderLineStyle === 'dotted'
          ? LineStyle.Dotted
          : LineStyle.Solid;

      if (activeSymbolOrders.length > 0) {
        for (const ord of activeSymbolOrders) {
          // When an order is selected on the chart, BacktestChartOrderOverlay renders its interactive Entry/TP/SL lines & tags
          if (selectedChartOrderId && ord.id === selectedChartOrderId) {
            continue;
          }
          const isBuy = ord.side === 'BUY';
          const isPending = ord.status === 'pending';
          const entryColor = isPending
            ? 'rgba(234, 88, 12, 0.85)'
            : isBuy
            ? 'rgba(8, 153, 129, 0.85)'
            : 'rgba(220, 38, 38, 0.88)';

          desiredSpecs.set(`${ord.id}:entry`, {
            price: ord.entryPrice,
            color: entryColor,
            lineWidth: 1,
            lineStyle: resolvedOrderLineStyle,
            title: '',
          });

          if (typeof ord.takeProfit === 'number' && ord.takeProfit > 0) {
            desiredSpecs.set(`${ord.id}:tp`, {
              price: ord.takeProfit,
              color: 'rgba(8, 153, 129, 0.72)',
              lineWidth: 1,
              lineStyle: resolvedOrderLineStyle,
              title: '',
            });
          }

          if (typeof ord.stopLoss === 'number' && ord.stopLoss > 0) {
            desiredSpecs.set(`${ord.id}:sl`, {
              price: ord.stopLoss,
              color: 'rgba(220, 38, 38, 0.72)',
              lineWidth: 1,
              lineStyle: resolvedOrderLineStyle,
              title: '',
            });
          }
        }
      }

      // Remove only lines no longer active
      const staleKeys: string[] = [];
      registry.forEach((existing, key) => {
        if (!desiredSpecs.has(key)) {
          try {
            series.removePriceLine(existing.line);
          } catch {
            // ignore
          }
          staleKeys.push(key);
        }
      });
      for (let i = 0; i < staleKeys.length; i++) {
        registry.delete(staleKeys[i]);
      }

      // Update changed options in-place or create missing lines
      desiredSpecs.forEach((spec, key) => {
        const existing = registry.get(key);
        if (existing) {
          if (
            existing.price !== spec.price ||
            existing.color !== spec.color ||
            existing.lineWidth !== spec.lineWidth ||
            existing.lineStyle !== spec.lineStyle ||
            existing.title !== spec.title
          ) {
            try {
              existing.line.applyOptions({
                price: spec.price,
                color: spec.color,
                lineWidth: spec.lineWidth,
                lineStyle: spec.lineStyle,
                axisLabelVisible: false,
                title: '',
              });
              existing.price = spec.price;
              existing.color = spec.color;
              existing.lineWidth = spec.lineWidth;
              existing.lineStyle = spec.lineStyle;
              existing.title = spec.title;
            } catch {
              // ignore
            }
          }
        } else {
          try {
            const line = series.createPriceLine({
              price: spec.price,
              color: spec.color,
              lineWidth: spec.lineWidth,
              lineStyle: spec.lineStyle,
              axisLabelVisible: false,
              title: '',
            });
            registry.set(key, { line, ...spec });
          } catch {
            // ignore
          }
        }
      });
    }, [backtestOrders, selectedChartOrderId, symbolInfo.id, symbolInfo.code, symbolInfo.brokerSymbol, chartSettings.chartType, chartSettings.orderLineStyle]);

    useEffect(() => {
      return () => {
        const s = backtestPriceLinesSeriesRef.current;
        const registry = backtestPriceLinesMapRef.current;
        if (s && registry.size > 0) {
          for (const entry of registry.values()) {
            try {
              s.removePriceLine(entry.line);
            } catch {
              // ignore
            }
          }
        }
        registry.clear();
        backtestPriceLinesSeriesRef.current = null;
      };
    }, []);

    // Data updater
    useEffect(() => {
      if (!mainSeriesRef.current || !chartRef.current) return;
      if (isPaused) return;

      const currentSettings = chartSettingsRef.current;
      const bullColor = currentSettings.bullishBodyColor || '#089981';
      const bearColor = currentSettings.bearishBodyColor || '#f23645';

      const prevSigEarly = lastDataSignatureRef.current;
      const isPriceBasedEarly =
        currentSettings.chartType === 'renko' || currentSettings.chartType === 'point_figure';
      const isSameSeriesEarly =
        !isPriceBasedEarly &&
        prevSigEarly.symbolId === symbolInfo.id &&
        prevSigEarly.granularity === granularity &&
        prevSigEarly.chartType === currentSettings.chartType &&
        prevSigEarly.isReplayActive === isReplayActive &&
        prevSigEarly.length > 0;

      // O(1) fast path for live ticks & single-bar rollover: skips transforming all 500–5000 bars
      // and never calls setData() or touches timeScale, keeping candle history strictly locked in place.
      if (isSameSeriesEarly && candles.length > 0 && candles[0]?.time === prevSigEarly.firstTimestamp) {
        const rawLast = candles[candles.length - 1];
        const rawPrev = candles.length > 1 ? candles[candles.length - 2] : undefined;
        const rawPrevPrev = candles.length > 2 ? candles[candles.length - 3] : undefined;
        const snapMatch = (
          snap: { time: number; open: number; high: number; low: number; close: number } | undefined,
          bar: Candle | undefined
        ) =>
          Boolean(
            snap &&
              bar &&
              snap.time === bar.time &&
              snap.open === bar.open &&
              snap.high === bar.high &&
              snap.low === bar.low &&
              snap.close === bar.close
          );

        const isFastSameBar =
          candles.length === prevSigEarly.length &&
          rawLast?.time === prevSigEarly.lastTimestamp &&
          (candles.length < 2 || currentSettings.chartType === 'heikin_ashi' || snapMatch(prevSigEarly.prevLastBarSnapshot, rawPrev));
        const isFastAppendOne =
          candles.length === prevSigEarly.length + 1 &&
          Boolean(rawPrev && rawPrev.time === prevSigEarly.lastTimestamp && rawLast && rawLast.time > prevSigEarly.lastTimestamp) &&
          (candles.length < 3 || currentSettings.chartType === 'heikin_ashi' || snapMatch(prevSigEarly.prevLastBarSnapshot, rawPrevPrev));

        if ((isFastSameBar || isFastAppendOne) && rawLast && currentSettings.chartType !== 'heikin_ashi' && currentSettings.chartType !== 'candle_volume') {
          const sanTailCheck = sanitizedCandlesRef.current;
          const tailUnchanged =
            isFastSameBar &&
            snapMatch(prevSigEarly.lastBarSnapshot, rawLast) &&
            sanTailCheck.length === candles.length &&
            sanTailCheck[sanTailCheck.length - 1]?.time === rawLast.time &&
            sanTailCheck[sanTailCheck.length - 1]?.close === rawLast.close &&
            sanTailCheck[sanTailCheck.length - 1]?.high === rawLast.high &&
            sanTailCheck[sanTailCheck.length - 1]?.low === rawLast.low;

          if (tailUnchanged) {
            updatePriceBadgePosition();
            return;
          }

          const ct = currentSettings.chartType;
          const toTransformed = (bar: Candle): TransformedCandle => ({
            time: bar.time as UTCTimestamp,
            open: bar.open,
            high: bar.high,
            low: bar.low,
            close: bar.close,
            volume: bar.volume,
          });
          const pushFastBar = (targetBar: TransformedCandle, priorBar: Candle | undefined) => {
            if (ct === 'line' || ct === 'line_markers' || ct === 'step_line' || ct === 'area' || ct === 'baseline') {
              mainSeriesRef.current.update({ time: targetBar.time, value: targetBar.close });
            } else if (ct === 'area_hlc') {
              mainSeriesRef.current.update({ time: targetBar.time, high: targetBar.high, low: targetBar.low, close: targetBar.close });
            } else if (ct === 'columns') {
              const isBull = priorBar ? targetBar.close >= priorBar.close : targetBar.close >= targetBar.open;
              mainSeriesRef.current.update({ time: targetBar.time, value: targetBar.close, columnColor: isBull ? bullColor : bearColor });
            } else if (ct === 'high_low') {
              const isBull = currentSettings.colorBarByPrevClose && priorBar ? targetBar.close >= priorBar.close : targetBar.close >= targetBar.open;
              mainSeriesRef.current.update({
                time: targetBar.time,
                high: targetBar.high,
                low: targetBar.low,
                close: targetBar.close,
                fillColor: isBull ? `${bullColor}d8` : `${bearColor}d8`,
                borderColor: isBull ? bullColor : bearColor,
              });
            } else if (ct === 'bar') {
              const isBull = currentSettings.colorBarByPrevClose && priorBar ? targetBar.close >= priorBar.close : targetBar.close >= targetBar.open;
              mainSeriesRef.current.update({
                time: targetBar.time,
                open: targetBar.open,
                high: targetBar.high,
                low: targetBar.low,
                close: targetBar.close,
                color: isBull ? (currentSettings.bullishBorderColor || bullColor) : (currentSettings.bearishBorderColor || bearColor),
              });
            } else {
              const isHollow = ct === 'hollow';
              const isBullColor =
                isHollow || (currentSettings.colorBarByPrevClose && priorBar)
                  ? priorBar
                    ? targetBar.close >= priorBar.close
                    : targetBar.close >= targetBar.open
                  : targetBar.close >= targetBar.open;
              const shouldBeHollow = isHollow && targetBar.close > targetBar.open;
              const bodyCol = currentSettings.showBody ? (shouldBeHollow ? 'transparent' : isBullColor ? bullColor : bearColor) : 'transparent';
              const borderCol =
                currentSettings.showBorders || isHollow
                  ? isBullColor
                    ? (currentSettings.bullishBorderColor || bullColor)
                    : (currentSettings.bearishBorderColor || bearColor)
                  : isBullColor
                  ? bullColor
                  : bearColor;
              const wickCol = currentSettings.showWicks
                ? isBullColor
                  ? (currentSettings.bullishWickColor || bullColor)
                  : (currentSettings.bearishWickColor || bearColor)
                : isBullColor
                ? bullColor
                : bearColor;
              mainSeriesRef.current.update({
                time: targetBar.time,
                open: targetBar.open,
                high: targetBar.high,
                low: targetBar.low,
                close: targetBar.close,
                color: bodyCol,
                borderColor: borderCol,
                wickColor: wickCol,
              });
            }
          };

          try {
            const lastT = toTransformed(rawLast);
            if (isFastAppendOne && rawPrev) {
              if (!snapMatch(prevSigEarly.lastBarSnapshot, rawPrev)) {
                pushFastBar(toTransformed(rawPrev), rawPrevPrev);
              }
              pushFastBar(lastT, rawPrev);
              const nextSan = sanitizedCandlesRef.current;
              if (nextSan.length === candles.length - 1) {
                nextSan.push(lastT);
                if (rawPrev) nextSan[nextSan.length - 2] = toTransformed(rawPrev);
              } else if (nextSan.length === candles.length) {
                nextSan[nextSan.length - 1] = lastT;
                if (rawPrev) nextSan[nextSan.length - 2] = toTransformed(rawPrev);
              }
            } else {
              pushFastBar(lastT, rawPrev);
              const nextSan = sanitizedCandlesRef.current;
              if (nextSan.length === candles.length) {
                nextSan[nextSan.length - 1] = lastT;
              }
            }
            lastDataSignatureRef.current = {
              symbolId: symbolInfo.id,
              granularity,
              chartType: currentSettings.chartType,
              firstTimestamp: candles[0].time,
              lastTimestamp: rawLast.time,
              length: candles.length,
              isReplayActive,
              lastBarSnapshot: { time: rawLast.time, open: rawLast.open, high: rawLast.high, low: rawLast.low, close: rawLast.close },
              prevLastBarSnapshot: rawPrev
                ? { time: rawPrev.time, open: rawPrev.open, high: rawPrev.high, low: rawPrev.low, close: rawPrev.close }
                : undefined,
            };
            updatePriceBadgePosition();
            schedulePriceBadgeSync();
            return;
          } catch {
            // Fall through to full sanitization path if lightweight-charts rejects incremental update
          }
        }
      }

      const sanitized = getTransformedCandles(candles, currentSettings.chartType, symbolInfo.decimals);

      if (sanitized.length === 0) {
        sanitizedCandlesRef.current = [];
        lastDataSignatureRef.current = {
          symbolId: symbolInfo.id,
          granularity,
          chartType: currentSettings.chartType,
          firstTimestamp: 0,
          lastTimestamp: 0,
          length: 0,
          isReplayActive,
          lastBarSnapshot: undefined,
          prevLastBarSnapshot: undefined,
        };
        try {
          mainSeriesRef.current.setData([]);
          if (volumeSeriesRef.current) volumeSeriesRef.current.setData([]);
        } catch {
          // ignore
        }
        updatePriceBadgePosition();
        return;
      }

      const prevSig = lastDataSignatureRef.current;
      const lastCandle = sanitized[sanitized.length - 1];
      const prevCandle = sanitized.length > 1 ? sanitized[sanitized.length - 2] : undefined;
      const prevPrevCandle = sanitized.length > 2 ? sanitized[sanitized.length - 3] : undefined;

      const isBarEqualToSnapshot = (
        snap: { time: number; open: number; high: number; low: number; close: number } | undefined,
        bar: Candle | undefined
      ) =>
        Boolean(
          snap &&
            bar &&
            snap.time === bar.time &&
            snap.open === bar.open &&
            snap.high === bar.high &&
            snap.low === bar.low &&
            snap.close === bar.close
        );

      const makeBarSnapshot = (bar: Candle | undefined) =>
        bar
          ? { time: bar.time, open: bar.open, high: bar.high, low: bar.low, close: bar.close }
          : undefined;

      const isPriceBasedType =
        currentSettings.chartType === 'renko' || currentSettings.chartType === 'point_figure';

      const isSameSymbolAndTF =
        prevSig.symbolId === symbolInfo.id &&
        prevSig.granularity === granularity &&
        prevSig.chartType === currentSettings.chartType &&
        prevSig.isReplayActive === isReplayActive;

      const canIncrementallyUpdateSameBar =
        sanitized.length === prevSig.length &&
        lastCandle?.time === prevSig.lastTimestamp &&
        (sanitized.length < 2 || isBarEqualToSnapshot(prevSig.prevLastBarSnapshot, prevCandle));

      const canIncrementallyAppendOneBar =
        sanitized.length === prevSig.length + 1 &&
        Boolean(prevCandle && prevCandle.time === prevSig.lastTimestamp && lastCandle.time > prevSig.lastTimestamp) &&
        (sanitized.length < 3 || isBarEqualToSnapshot(prevSig.prevLastBarSnapshot, prevPrevCandle));

      const isAppendedOrUpdated =
        !isPriceBasedType &&
        isSameSymbolAndTF &&
        prevSig.length > 0 &&
        prevSig.firstTimestamp === sanitized[0]?.time &&
        (canIncrementallyUpdateSameBar || canIncrementallyAppendOneBar);

      const pushIncrementalBar = (targetBar: any, priorBar: any | undefined, ratioIdxOffset: number) => {
        const ct = currentSettings.chartType;
        if (
          ct === 'line' ||
          ct === 'line_markers' ||
          ct === 'step_line' ||
          ct === 'area' ||
          ct === 'baseline'
        ) {
          mainSeriesRef.current.update({
            time: targetBar.time,
            value: targetBar.close,
          });
        } else if (ct === 'area_hlc') {
          mainSeriesRef.current.update({
            time: targetBar.time,
            high: targetBar.high,
            low: targetBar.low,
            close: targetBar.close,
          });
        } else if (ct === 'columns') {
          const isBull = priorBar ? targetBar.close >= priorBar.close : targetBar.close >= targetBar.open;
          mainSeriesRef.current.update({
            time: targetBar.time,
            value: targetBar.close,
            columnColor: isBull ? bullColor : bearColor,
          });
        } else if (ct === 'high_low') {
          const isBull =
            currentSettings.colorBarByPrevClose && priorBar
              ? targetBar.close >= priorBar.close
              : targetBar.close >= targetBar.open;
          mainSeriesRef.current.update({
            time: targetBar.time,
            high: targetBar.high,
            low: targetBar.low,
            close: targetBar.close,
            fillColor: isBull ? `${bullColor}d8` : `${bearColor}d8`,
            borderColor: isBull ? bullColor : bearColor,
          });
        } else if (ct === 'bar') {
          const isBull =
            currentSettings.colorBarByPrevClose && priorBar
              ? targetBar.close >= priorBar.close
              : targetBar.close >= targetBar.open;
          const col = isBull
            ? (currentSettings.bullishBorderColor || bullColor)
            : (currentSettings.bearishBorderColor || bearColor);
          mainSeriesRef.current.update({
            time: targetBar.time,
            open: targetBar.open,
            high: targetBar.high,
            low: targetBar.low,
            close: targetBar.close,
            color: col,
          });
        } else {
          const isHollow = ct === 'hollow';
          const isBullColor =
            isHollow || (currentSettings.colorBarByPrevClose && priorBar)
              ? priorBar
                ? targetBar.close >= priorBar.close
                : targetBar.close >= targetBar.open
              : targetBar.close >= targetBar.open;
          const shouldBeHollow = isHollow && targetBar.close > targetBar.open;

          let bodyCol = currentSettings.showBody
            ? shouldBeHollow
              ? 'transparent'
              : isBullColor
              ? bullColor
              : bearColor
            : 'transparent';

          let borderCol =
            currentSettings.showBorders || isHollow
              ? isBullColor
                ? (currentSettings.bullishBorderColor || bullColor)
                : (currentSettings.bearishBorderColor || bearColor)
              : isBullColor
              ? bullColor
              : bearColor;

          let wickCol = currentSettings.showWicks
            ? isBullColor
              ? (currentSettings.bullishWickColor || bullColor)
              : (currentSettings.bearishWickColor || bearColor)
            : isBullColor
            ? bullColor
            : bearColor;

          if (ct === 'candle_volume') {
            const ratios = computeVolumeRatios(sanitized);
            const volRatio = ratios[Math.max(0, ratios.length - 1 - ratioIdxOffset)] ?? 0.5;
            mainSeriesRef.current.update({
              time: targetBar.time,
              open: targetBar.open,
              high: targetBar.high,
              low: targetBar.low,
              close: targetBar.close,
              volumeRatio: volRatio,
              bodyColor: bodyCol,
              borderColor: borderCol,
              wickColor: wickCol,
            });
            if (volumeSeriesRef.current) {
              volumeSeriesRef.current.update({
                time: targetBar.time,
                value: Math.max(1, Math.round(volRatio * 1000)),
                color: targetBar.close >= targetBar.open ? `${bullColor}55` : `${bearColor}55`,
              });
            }
          } else {
            mainSeriesRef.current.update({
              time: targetBar.time,
              open: targetBar.open,
              high: targetBar.high,
              low: targetBar.low,
              close: targetBar.close,
              color: bodyCol,
              borderColor: borderCol,
              wickColor: wickCol,
            });
          }
        }
      };

      let incrementalSucceeded = false;
      if (isAppendedOrUpdated && lastCandle) {
        try {
          // If N rolled into N+1 and N's final OHLC changed since the previous render, update N before N+1
          if (canIncrementallyAppendOneBar && prevCandle && !isBarEqualToSnapshot(prevSig.lastBarSnapshot, prevCandle)) {
            pushIncrementalBar(prevCandle, prevPrevCandle, 1);
          }
          pushIncrementalBar(lastCandle, prevCandle, 0);
          incrementalSucceeded = true;
        } catch {
          // If incremental update fails (e.g. out-of-order assertion), fall back cleanly to full setData reload
          incrementalSucceeded = false;
        }
      }

      if (incrementalSucceeded && lastCandle) {
        sanitizedCandlesRef.current = sanitized;
        updatePriceBadgePosition();
        schedulePriceBadgeSync();
        requestAnimationFrame(() => {
          smcOverlayRenderRef.current?.();
          economicMarkersRecomputeRef.current?.();
        });

        lastDataSignatureRef.current = {
          symbolId: symbolInfo.id,
          granularity,
          chartType: currentSettings.chartType,
          firstTimestamp: sanitized[0]?.time || 0,
          lastTimestamp: lastCandle.time,
          length: sanitized.length,
          isReplayActive,
          lastBarSnapshot: makeBarSnapshot(lastCandle),
          prevLastBarSnapshot: makeBarSnapshot(prevCandle),
        };
      } else {
        // Full dataset reload: cancel any stale deferred restore RAF so older ranges never fight newer updates
        if (pendingRangeRestoreRafRef.current !== null) {
          cancelAnimationFrame(pendingRangeRestoreRafRef.current);
          pendingRangeRestoreRafRef.current = null;
        }
        lastDatasetReloadAtMsRef.current = Date.now();

        const preservedCutRange = replayCutPreservedRangeRef.current;
        replayCutPreservedRangeRef.current = null;

        let currentVisibleRange: { from: number; to: number } | null = null;
        try {
          const r = chartRef.current ? chartRef.current.timeScale().getVisibleLogicalRange() : null;
          if (r && Number.isFinite(r.from) && Number.isFinite(r.to) && r.from < r.to) {
            currentVisibleRange = { from: r.from, to: r.to };
          }
        } catch {
          currentVisibleRange = null;
        }
        const savedRange = preservedCutRange || savedReplayRangeRef.current || null;
        const baseRange = savedRange || currentVisibleRange || userVisibleLogicalRangeRef.current;
        savedReplayRangeRef.current = null;

        // Snapshot previous bars and timestamp anchor BEFORE setData overwrites series indices
        const prevBars = sanitizedCandlesRef.current;
        const prevBarsLen = prevBars.length;
        let prevAnchor: { time: number; span: number; offsetFromCenter: number } | null = null;
        if (
          prevBarsLen > 0 &&
          baseRange &&
          Number.isFinite(baseRange.from) &&
          Number.isFinite(baseRange.to) &&
          baseRange.from < baseRange.to
        ) {
          const centerLogical = (baseRange.from + baseRange.to) / 2;
          const anchorIdx = Math.max(0, Math.min(prevBarsLen - 1, Math.round(centerLogical)));
          const anchorBar = prevBars[anchorIdx];
          if (anchorBar && anchorBar.time > 0) {
            prevAnchor = {
              time: anchorBar.time,
              span: Math.max(8, baseRange.to - baseRange.from),
              offsetFromCenter: baseRange.to - anchorIdx,
            };
          }
        }

        // Suppress range-change event triggers while updating data
        isUpdatingDatasetRef.current = true;

        try {
          if (currentSettings.chartType === 'baseline') {
            const basePrice = computeBaselinePrice(sanitized);
            mainSeriesRef.current.applyOptions({
              baseValue: { type: 'price', price: basePrice },
            });
            if (currentSettings.showMainSeries === false) {
              if (baselinePriceLineRef.current) {
                try {
                  mainSeriesRef.current.removePriceLine(baselinePriceLineRef.current);
                } catch {}
                baselinePriceLineRef.current = null;
              }
            } else if (baselinePriceLineRef.current) {
              try {
                baselinePriceLineRef.current.applyOptions({ price: basePrice });
              } catch {
                // ignore
              }
            } else if (basePrice > 0) {
              try {
                const isDark = currentSettings.theme === 'dark' || currentSettings.theme === 'black';
                baselinePriceLineRef.current = mainSeriesRef.current.createPriceLine({
                  price: basePrice,
                  color: isDark ? 'rgba(226, 224, 216, 0.35)' : 'rgba(19, 23, 34, 0.28)',
                  lineWidth: 1,
                  lineStyle: LineStyle.Dashed,
                  axisLabelVisible: false,
                });
              } catch {
                // ignore
              }
            }
          }

          setSeriesDataForChartType(
            mainSeriesRef.current,
            volumeSeriesRef.current,
            currentSettings.chartType,
            sanitized,
            currentSettings,
            smcSettingsRef.current,
            smcDataRef.current
          );
        } catch {
          // Ignore data format edge case
        }

        updatePriceLines(sanitized, currentSettings);

        sanitizedCandlesRef.current = sanitized;
        updatePriceBadgePosition();
        economicMarkersRecomputeRef.current?.();

        lastDataSignatureRef.current = {
          symbolId: symbolInfo.id,
          granularity,
          chartType: currentSettings.chartType,
          firstTimestamp: sanitized[0]?.time || 0,
          lastTimestamp: lastCandle.time,
          length: sanitized.length,
          isReplayActive,
          lastBarSnapshot: makeBarSnapshot(lastCandle),
          prevLastBarSnapshot: makeBarSnapshot(prevCandle),
        };

        const isSwitchingSymbolOrTimeframe =
          prevSig.symbolId !== symbolInfo.id ||
          prevSig.granularity !== granularity ||
          prevSig.length === 0;

        const prevFirstTime = prevSig.firstTimestamp || 0;
        let prependedBars = 0;
        if (
          !isSwitchingSymbolOrTimeframe &&
          prevFirstTime > 0 &&
          sanitized.length > prevSig.length &&
          sanitized[0].time < prevFirstTime
        ) {
          const newIdxOfOldFirst = sanitized.findIndex((c) => c.time === prevFirstTime);
          if (newIdxOfOldFirst > 0) {
            prependedBars = newIdxOfOldFirst;
          }
        }

        if (chartRef.current) {
          const pendingJump = pendingSignalJumpRef.current;
          const matchesPendingJump =
            pendingJump &&
            doesFocusedSignalMatchSymbol(pendingJump.signal, symbolInfoRef.current) &&
            pendingJump.signal.timeframeSec === granularity &&
            sanitized.length > 0;

          if (matchesPendingJump && pendingJump) {
            const didApplyJump = Boolean(
              applyFocusedSignalJumpRef.current?.(
                pendingJump.signal,
                sanitized,
                pendingJump.nonce
              )
            );
            isUpdatingDatasetRef.current = false;
            isReplayCutInProgressRef.current = false;
            if (didApplyJump) {
              requestAnimationFrame(() => {
                renderPenCanvasRef.current?.();
                smcOverlayRenderRef.current?.();
                economicMarkersRecomputeRef.current?.();
              });
            }
          } else if (isSwitchingSymbolOrTimeframe) {
            const metrics = getResponsiveChartMetrics(
              containerRef.current?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1024)
            );
            isUserScrolledAwayRef.current = false;
            showScrollToRealtimeRef.current = false;
            userVisibleLogicalRangeRef.current = null;
            visibleAnchorTimeRef.current = null;
            setShowScrollToRealtime(false);
            try {
              chartRef.current.priceScale('right').applyOptions({
                autoScale: true,
                minimumWidth: metrics.priceScaleMinWidth,
              });
              currentShiftVisibleRangeRef.current = true;
              chartRef.current.timeScale().applyOptions({
                shiftVisibleRangeOnNewBar: true,
                allowShiftVisibleRangeOnWhitespaceReplacement: false,
                rightOffset: metrics.rightOffset,
              });
              chartRef.current.timeScale().scrollToRealTime();
            } catch {
              // ignore
            } finally {
              isUpdatingDatasetRef.current = false;
              isReplayCutInProgressRef.current = false;
              requestAnimationFrame(() => {
                renderPenCanvasRef.current?.();
                smcOverlayRenderRef.current?.();
                economicMarkersRecomputeRef.current?.();
              });
            }
          } else {
            const metrics = getResponsiveChartMetrics(
              containerRef.current?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1024)
            );
            const newLastIdx = sanitized.length - 1;
            const clampRangeToSanitized = (range: { from: number; to: number }) => {
              if (!Number.isFinite(range.from) || !Number.isFinite(range.to) || range.from >= range.to) {
                return null;
              }
              const span = Math.max(8, range.to - range.from);
              const minVis = Math.min(sanitized.length, 2);
              const maxFutureMargin = Math.max(Math.round(span * 0.85), metrics.rightOffset + 10, 28);
              let from = range.from;
              let to = range.to;
              if (from > newLastIdx + 1 - minVis || to > newLastIdx + maxFutureMargin) {
                to = newLastIdx + Math.min(maxFutureMargin, Math.max(metrics.rightOffset, span - minVis));
                from = to - span;
              } else if (to < minVis - 1) {
                to = minVis - 1;
                from = to - span;
              }
              return { from, to };
            };

            const findClosestIdxByTime = (targetTime: number): number => {
              if (sanitized.length === 0 || !Number.isFinite(targetTime) || targetTime <= 0) return -1;
              let lo = 0;
              let hi = sanitized.length - 1;
              while (lo < hi) {
                const mid = (lo + hi) >> 1;
                if (sanitized[mid].time < targetTime) lo = mid + 1;
                else hi = mid;
              }
              if (lo > 0 && Math.abs(sanitized[lo - 1].time - targetTime) < Math.abs(sanitized[lo].time - targetTime)) {
                return lo - 1;
              }
              return lo;
            };

            const wasScrolledAway =
              isUserScrolledAwayRef.current ||
              showScrollToRealtimeRef.current ||
              Boolean(
                baseRange &&
                  typeof baseRange.to === 'number' &&
                  prevSig.length > 0 &&
                  baseRange.to < prevSig.length - 3
              );

            const isActivelyInteracting =
              isUserDraggingRef.current || Date.now() - lastUserInteractAtMsRef.current < 1000;

            const hasValidBaseRange = Boolean(
              baseRange &&
                Number.isFinite(baseRange.from) &&
                Number.isFinite(baseRange.to) &&
                baseRange.from < baseRange.to
            );

            const releaseUpdateLockNextFrame = () => {
              pendingRangeRestoreRafRef.current = requestAnimationFrame(() => {
                pendingRangeRestoreRafRef.current = null;
                isUpdatingDatasetRef.current = false;
                isReplayCutInProgressRef.current = false;
                smcOverlayRenderRef.current?.();
                economicMarkersRecomputeRef.current?.();
              });
            };

            let targetRange: { from: number; to: number } | null = null;
            let forceScrolledAwayState: boolean | null = null;

            // PRIORITY 1: Replay Cut preservation - maintain exact viewport, zoom, and horizontal positioning
            if (
              preservedCutRange &&
              Number.isFinite(preservedCutRange.from) &&
              Number.isFinite(preservedCutRange.to) &&
              preservedCutRange.from < preservedCutRange.to
            ) {
              targetRange = clampRangeToSanitized({
                from: preservedCutRange.from,
                to: preservedCutRange.to,
              });
              forceScrolledAwayState = true;
            }
            // PRIORITY 2: Timestamp-anchored preservation when user is scrolled into history, in Replay,
            // or when older history bars were prepended on the left.
            // Using actual candle timestamp prevents double-shifts or jumps when dataset shrinks/replaces.
            else if ((wasScrolledAway || isReplayActive || prependedBars > 0) && sanitized.length > 0) {
              const anchor =
                (wasScrolledAway && visibleAnchorTimeRef.current && visibleAnchorTimeRef.current.centerTime > 0
                  ? {
                      time: visibleAnchorTimeRef.current.centerTime,
                      span: Math.max(8, visibleAnchorTimeRef.current.span || 60),
                      offsetFromCenter:
                        visibleAnchorTimeRef.current.offsetFromCenter ??
                        Math.max(8, visibleAnchorTimeRef.current.span || 60) / 2,
                    }
                  : null) || prevAnchor;

              if (!wasScrolledAway && !isReplayActive && prependedBars > 0 && hasValidBaseRange && baseRange) {
                const span = Math.max(8, baseRange.to - baseRange.from);
                const prevRightOffset = prevBarsLen > 0 ? baseRange.to - (prevBarsLen - 1) : metrics.rightOffset;
                const safeRightOffset =
                  Number.isFinite(prevRightOffset) && prevRightOffset >= -1 && prevRightOffset <= metrics.rightOffset + 6
                    ? prevRightOffset
                    : metrics.rightOffset;
                targetRange = clampRangeToSanitized({
                  from: newLastIdx + safeRightOffset - span,
                  to: newLastIdx + safeRightOffset,
                });
                forceScrolledAwayState = targetRange ? targetRange.to < sanitized.length - 3 : false;
              } else if (anchor) {
                const closestIdx = findClosestIdxByTime(anchor.time);
                if (closestIdx !== -1) {
                  targetRange = clampRangeToSanitized({
                    from: closestIdx - (anchor.span - anchor.offsetFromCenter),
                    to: closestIdx + anchor.offsetFromCenter,
                  });
                  forceScrolledAwayState = targetRange ? targetRange.to < sanitized.length - 3 : false;
                }
              } else if (prependedBars > 0 && hasValidBaseRange && baseRange) {
                targetRange = clampRangeToSanitized({
                  from: baseRange.from + prependedBars,
                  to: baseRange.to + prependedBars,
                });
                forceScrolledAwayState = targetRange ? targetRange.to < sanitized.length - 3 : false;
              } else if (hasValidBaseRange && baseRange) {
                targetRange = clampRangeToSanitized({ from: baseRange.from, to: baseRange.to });
                forceScrolledAwayState = targetRange ? targetRange.to < sanitized.length - 3 : false;
              }
            }
            // PRIORITY 3: User is near the LIVE right edge -> preserve span & rightOffset relative to NEW last bar
            // so shrinking/growing reloads never throw the viewport off-screen into empty future or old history.
            else if (!wasScrolledAway && !isReplayActive) {
              if (isSameSymbolAndTF && hasValidBaseRange && baseRange) {
                const span = Math.max(8, baseRange.to - baseRange.from);
                const prevRightOffset = prevBarsLen > 0 ? baseRange.to - (prevBarsLen - 1) : metrics.rightOffset;
                const safeRightOffset =
                  Number.isFinite(prevRightOffset) && prevRightOffset >= -1 && prevRightOffset <= metrics.rightOffset + 6
                    ? prevRightOffset
                    : metrics.rightOffset;
                targetRange = clampRangeToSanitized({
                  from: newLastIdx + safeRightOffset - span,
                  to: newLastIdx + safeRightOffset,
                });
                forceScrolledAwayState = targetRange ? targetRange.to < sanitized.length - 3 : false;
              } else {
                isUserScrolledAwayRef.current = false;
                showScrollToRealtimeRef.current = false;
                visibleAnchorTimeRef.current = null;
                setShowScrollToRealtime((prev) => (prev ? false : prev));
                try {
                  if (!currentShiftVisibleRangeRef.current) {
                    currentShiftVisibleRangeRef.current = true;
                    chartRef.current.timeScale().applyOptions({
                      shiftVisibleRangeOnNewBar: true,
                      allowShiftVisibleRangeOnWhitespaceReplacement: false,
                    });
                  }
                  if (!isActivelyInteracting) {
                    const postRange = chartRef.current.timeScale().getVisibleLogicalRange();
                    if (!postRange || postRange.to < sanitized.length - 2 || postRange.from > newLastIdx - 4) {
                      chartRef.current.timeScale().scrollToRealTime();
                    }
                  }
                } catch {
                  // ignore
                }
                releaseUpdateLockNextFrame();
              }
            }

            if (targetRange && Number.isFinite(targetRange.from) && Number.isFinite(targetRange.to) && targetRange.from < targetRange.to) {
              const nextScrolledAway =
                forceScrolledAwayState !== null
                  ? forceScrolledAwayState
                  : targetRange.to < sanitized.length - 3;
              userVisibleLogicalRangeRef.current = targetRange;
              isUserScrolledAwayRef.current = nextScrolledAway;
              showScrollToRealtimeRef.current = nextScrolledAway;
              setShowScrollToRealtime((prev) => (prev !== nextScrolledAway ? nextScrolledAway : prev));
              if (!nextScrolledAway) {
                visibleAnchorTimeRef.current = null;
              }
              try {
                const desiredShift = !nextScrolledAway;
                if (currentShiftVisibleRangeRef.current !== desiredShift && !isActivelyInteracting) {
                  currentShiftVisibleRangeRef.current = desiredShift;
                  chartRef.current.timeScale().applyOptions({
                    shiftVisibleRangeOnNewBar: desiredShift,
                    allowShiftVisibleRangeOnWhitespaceReplacement: false,
                  });
                }
                // Check if lightweight-charts already kept the viewport aligned within 0.5 bar after setData;
                // avoids calling setVisibleLogicalRange mid-drag or fighting active kinetic scroll inertia.
                const postRange = chartRef.current.timeScale().getVisibleLogicalRange();
                const alreadyAligned = Boolean(
                  postRange &&
                    Number.isFinite(postRange.from) &&
                    Number.isFinite(postRange.to) &&
                    Math.abs(postRange.from - targetRange.from) <= 0.5 &&
                    Math.abs(postRange.to - targetRange.to) <= 0.5
                );
                const shouldForceSet =
                  Boolean(preservedCutRange) ||
                  (!alreadyAligned && !isActivelyInteracting);
                if (shouldForceSet) {
                  chartRef.current.timeScale().setVisibleLogicalRange(targetRange);
                }
              } catch {
                // ignore
              }
              releaseUpdateLockNextFrame();
            } else {
              releaseUpdateLockNextFrame();
            }
          }
        } else {
          isUpdatingDatasetRef.current = false;
        }
      }

      requestAnimationFrame(() => {
        updatePriceBadgePosition();
        smcOverlayRenderRef.current?.();
        economicMarkersRecomputeRef.current?.();
      });
    }, [candles, isPaused, symbolInfo.id, symbolInfo.decimals, granularity, isReplayActive, getTransformedCandles, updatePriceBadgePosition, updatePriceLines]);

    // 3. Pembaruan Grafis Inkremental (candlestickSeries.update)
    // Direct tick subscription from Singleton biquoteService & vpsStreamService:
    // When tick arrives, updates ONLY the 1 active candle in O(1) time complexity.
    useEffect(() => {
      const applyIncrementalLiveCandle = (candleAktif: Candle) => {
        if (isPausedRef.current || isReplayActiveRef.current || isCutModeRef.current) return;
        if (isUpdatingDatasetRef.current) return;
        if (!mainSeriesRef.current || !chartRef.current) return;
        if (candleAktif.time <= 0 || isNaN(candleAktif.close) || candleAktif.close <= 0) return;

        // Fast sync for internal raw candles ref buffer without mutating shared React state object references
        const list = candlesRef.current;
        if (list && list.length > 0) {
          const lastIdx = list.length - 1;
          const prevLast = list[lastIdx];
          if (candleAktif.time < prevLast.time) {
            return;
          }
          if (prevLast.time === candleAktif.time) {
            const updatedTail: Candle = {
              time: prevLast.time,
              open: candleAktif.open > 0 ? candleAktif.open : prevLast.open,
              high: Math.max(prevLast.high, candleAktif.high),
              low: Math.min(prevLast.low, candleAktif.low),
              close: candleAktif.close,
              volume: candleAktif.volume ?? prevLast.volume,
            };
            // Copy-on-write once per React array so every tick updates tail in O(1) without cloning 50k bars
            if (candlesRef.current === candlesPropRef.current) {
              candlesRef.current = list.slice();
            }
            candlesRef.current[lastIdx] = updatedTail;
          } else if (candleAktif.time > prevLast.time) {
            const gran = Math.max(60, granularityRef.current);
            if (gran > 60 && candleAktif.time - prevLast.time < gran * 0.7) {
              const updatedTail: Candle = {
                time: prevLast.time,
                open: prevLast.open,
                high: Math.max(prevLast.high, candleAktif.high),
                low: Math.min(prevLast.low, candleAktif.low),
                close: candleAktif.close,
                volume: candleAktif.volume ?? prevLast.volume,
              };
              if (candlesRef.current === candlesPropRef.current) {
                candlesRef.current = list.slice();
              }
              candlesRef.current[lastIdx] = updatedTail;
            } else {
              const isGap =
                candleAktif.time - prevLast.time > Math.max(gran * 1.8, 120) &&
                !isScheduledMarketClosure(prevLast.time, candleAktif.time);
              if (isGap) {
                return;
              }
              if (candlesRef.current === candlesPropRef.current) {
                candlesRef.current = list.slice();
              }
              candlesRef.current.push({ ...candleAktif });
            }
          }
        }

        const currentSettings = chartSettingsRef.current;
        const ct = currentSettings.chartType;
        const bullColor = currentSettings.bullishBodyColor || '#089981';
        const bearColor = currentSettings.bearishBodyColor || '#f23645';

        // Price-based chart types (Renko & Point & Figure): recompute bricks/columns cleanly when needed
        if (ct === 'renko' || ct === 'point_figure') {
          try {
            const nextTransformed = getTransformedSeriesCandles(
              candlesRef.current,
              ct,
              granularityRef.current,
              symbolInfoRef.current.decimals
            );
            const prev = sanitizedCandlesRef.current;
            const prevLast = prev[prev.length - 1];
            const nextLast = nextTransformed[nextTransformed.length - 1];
            const changed =
              nextTransformed.length !== prev.length ||
              !prevLast ||
              !nextLast ||
              prevLast.time !== nextLast.time ||
              prevLast.close !== nextLast.close ||
              prevLast.high !== nextLast.high ||
              prevLast.low !== nextLast.low;

            if (changed && nextTransformed.length > 0) {
              sanitizedCandlesRef.current = nextTransformed;
              setSeriesDataForChartType(
                mainSeriesRef.current,
                volumeSeriesRef.current,
                ct,
                nextTransformed,
                currentSettings,
                smcSettingsRef.current,
                smcDataRef.current
              );
            }
          } catch {
            // ignore
          }
          updatePriceBadgePosition();
          return;
        }

        // Compute live bar from the reconciled tail in candlesRef (never emit a misaligned raw timestamp that was merged into prevLast)
        const tailRaw = candlesRef.current[candlesRef.current.length - 1];
        const sourceBar = tailRaw || candleAktif;
        let activeBar: TransformedCandle = {
          time: sourceBar.time as UTCTimestamp,
          open: sourceBar.open,
          high: sourceBar.high,
          low: sourceBar.low,
          close: sourceBar.close,
          volume: sourceBar.volume,
        };

        const sanList = sanitizedCandlesRef.current;
        const prevSanIdx =
          sanList.length > 0 && sanList[sanList.length - 1].time === sourceBar.time
            ? sanList.length - 2
            : sanList.length - 1;
        const prevSan = prevSanIdx >= 0 ? sanList[prevSanIdx] : undefined;

        if (ct === 'heikin_ashi') {
          const haClose = (sourceBar.open + sourceBar.high + sourceBar.low + sourceBar.close) / 4;
          const haOpen = prevSan
            ? (prevSan.open + prevSan.close) / 2
            : (sourceBar.open + sourceBar.close) / 2;
          activeBar = {
            time: sourceBar.time as UTCTimestamp,
            open: haOpen,
            high: Math.max(sourceBar.high, haOpen, haClose),
            low: Math.min(sourceBar.low, haOpen, haClose),
            close: haClose,
            volume: sourceBar.volume,
          };
        }

        // Sync sanitizedCandlesRef tail
        if (sanList.length > 0 && sanList[sanList.length - 1].time === activeBar.time) {
          sanList[sanList.length - 1] = activeBar;
        } else if (sanList.length === 0 || activeBar.time > sanList[sanList.length - 1].time) {
          sanList.push(activeBar);
        }

        const isHollow = ct === 'hollow';
        const isUpBar = activeBar.close >= activeBar.open;
        const prevRaw =
          candlesRef.current.length > 1
            ? candlesRef.current[candlesRef.current.length - 1].time === sourceBar.time
              ? candlesRef.current[candlesRef.current.length - 2]
              : candlesRef.current[candlesRef.current.length - 1]
            : undefined;
        const prevBar = prevSan || prevRaw;
        const isBullColor =
          isHollow || currentSettings.colorBarByPrevClose
            ? prevBar
              ? activeBar.close >= prevBar.close
              : isUpBar
            : isUpBar;
        const shouldBeHollow = isHollow && activeBar.close > activeBar.open;

        let bodyCol = currentSettings.showBody
          ? shouldBeHollow
            ? 'transparent'
            : isBullColor
            ? bullColor
            : bearColor
          : 'transparent';

        let borderCol =
          currentSettings.showBorders || isHollow
            ? isBullColor
              ? (currentSettings.bullishBorderColor || bullColor)
              : (currentSettings.bearishBorderColor || bearColor)
            : isBullColor
            ? bullColor
            : bearColor;

        let wickCol = currentSettings.showWicks
          ? isBullColor
            ? (currentSettings.bullishWickColor || bullColor)
            : (currentSettings.bearishWickColor || bearColor)
          : isBullColor
          ? bullColor
          : bearColor;

        try {
          if (
            ct === 'line' ||
            ct === 'line_markers' ||
            ct === 'step_line' ||
            ct === 'area' ||
            ct === 'baseline'
          ) {
            mainSeriesRef.current.update({
              time: activeBar.time,
              value: activeBar.close,
            });
          } else if (ct === 'area_hlc') {
            mainSeriesRef.current.update({
              time: activeBar.time,
              high: activeBar.high,
              low: activeBar.low,
              close: activeBar.close,
            });
          } else if (ct === 'columns') {
            const colBull = prevBar ? activeBar.close >= prevBar.close : isUpBar;
            mainSeriesRef.current.update({
              time: activeBar.time,
              value: activeBar.close,
              columnColor: colBull ? bullColor : bearColor,
            });
          } else if (ct === 'high_low') {
            mainSeriesRef.current.update({
              time: activeBar.time,
              high: activeBar.high,
              low: activeBar.low,
              close: activeBar.close,
              fillColor: isBullColor ? `${bullColor}d8` : `${bearColor}d8`,
              borderColor: isBullColor ? bullColor : bearColor,
            });
          } else if (ct === 'bar') {
            mainSeriesRef.current.update({
              time: activeBar.time,
              open: activeBar.open,
              high: activeBar.high,
              low: activeBar.low,
              close: activeBar.close,
              color: borderCol,
            });
          } else if (ct === 'candle_volume') {
            const ratios = computeVolumeRatios(sanList);
            const volRatio = ratios[ratios.length - 1] ?? 0.5;
            mainSeriesRef.current.update({
              time: activeBar.time,
              open: activeBar.open,
              high: activeBar.high,
              low: activeBar.low,
              close: activeBar.close,
              volumeRatio: volRatio,
              bodyColor: bodyCol,
              borderColor: borderCol,
              wickColor: wickCol,
            });
            if (volumeSeriesRef.current) {
              volumeSeriesRef.current.update({
                time: activeBar.time,
                value: Math.max(1, Math.round(volRatio * 1000)),
                color: isUpBar ? `${bullColor}55` : `${bearColor}55`,
              });
            }
          } else {
            mainSeriesRef.current.update({
              time: activeBar.time,
              open: activeBar.open,
              high: activeBar.high,
              low: activeBar.low,
              close: activeBar.close,
              color: bodyCol,
              borderColor: borderCol,
              wickColor: wickCol,
            });
          }
        } catch {
          // ignore
        }

        // 4. Update box harga di price scale dan hitung mundur bar via direct DOM (0 React re-renders, 0-frame delay)
        updatePriceBadgePosition();
      };

      let isRegisteringBiquote = true;
      const unsubBiquote = biquoteService.onLiveCandle((candleAktif, isNewCandle, meta) => {
        if (isRegisteringBiquote) return;
        if (isPausedRef.current || isReplayActiveRef.current || isCutModeRef.current) return;
        if (candlesRef.current.length === 0) return;
        if (biquoteService.isDestroyedState()) return;
        if (
          biquoteService.getCurrentSymbolId() !== symbolInfoRef.current.id ||
          biquoteService.getCurrentGranularity() !== granularityRef.current
        ) {
          return;
        }
        const isMrpcSource = biquoteService.getLatestTick()?.source === 'mrpc';
        const vpsConnected = vpsStreamService.isConnected();
        if (vpsConnected && !isMrpcSource) return;
        if (vpsConnected && isMrpcSource) {
          const lastVpsBroker = lastVpsBrokerTickAtMsRef.current;
          if (lastVpsBroker > 0 && Date.now() - lastVpsBroker <= 1000) {
            return;
          }
        }
        const nowMs = Date.now();
        const isGenuineLiveTick = meta ? meta.isLiveTick === true : true;
        if (isGenuineLiveTick || isNewCandle) {
          lastLiveTickAtMsRef.current = nowMs;
        }
        livePriceRef.current = candleAktif.close;
        applyIncrementalLiveCandle(candleAktif);
      });
      isRegisteringBiquote = false;

      const unsubVps = vpsStreamService.onTick((evt) => {
        if (isPausedRef.current || isReplayActiveRef.current || isCutModeRef.current) return;
        if (evt.symbolId !== symbolInfoRef.current.id || evt.granularity !== granularityRef.current) {
          return;
        }
        if (candlesRef.current.length === 0) return;
        const c = evt.candle;
        if (!c || c.time <= 0 || isNaN(c.close) || c.close <= 0) return;
        const nowMs = Date.now();
        const nextPrice = evt.livePrice > 0 ? evt.livePrice : c.close;
        if (evt.source === 'broker') {
          lastVpsBrokerTickAtMsRef.current = nowMs;
        }
        lastLiveTickAtMsRef.current = nowMs;
        livePriceRef.current = nextPrice;
        applyIncrementalLiveCandle(c);
      });

      return () => {
        unsubBiquote();
        unsubVps();
      };
    }, [updatePriceBadgePosition]);

    // Scroll to realtime bar
    const handleScrollToRealtime = useCallback(() => {
      if (chartRef.current) {
        const metrics = getResponsiveChartMetrics(
          containerRef.current?.clientWidth || (typeof window !== 'undefined' ? window.innerWidth : 1024)
        );
        isUserScrolledAwayRef.current = false;
        showScrollToRealtimeRef.current = false;
        userVisibleLogicalRangeRef.current = null;
        visibleAnchorTimeRef.current = null;
        setShowScrollToRealtime(false);
        try {
          currentShiftVisibleRangeRef.current = true;
          chartRef.current.timeScale().applyOptions({
            shiftVisibleRangeOnNewBar: true,
            allowShiftVisibleRangeOnWhitespaceReplacement: false,
            rightOffset: metrics.rightOffset,
          });
          chartRef.current.timeScale().scrollToRealTime();
        } catch {
          // ignore
        }
      }
    }, []);

    // Toggle Auto-scale mode
    const handleToggleAutoScale = useCallback(() => {
      if (onToggleAutoScaleProp) {
        onToggleAutoScaleProp();
        requestAnimationFrame(updatePriceBadgePosition);
        return;
      }
      if (!chartRef.current) return;
      setIsAutoScale((prev) => {
        const next = !prev;
        chartRef.current?.priceScale('right').applyOptions({
          autoScale: next,
        });
        requestAnimationFrame(updatePriceBadgePosition);
        return next;
      });
    }, [onToggleAutoScaleProp, updatePriceBadgePosition]);

    // Toggle Logarithmic scale mode
    const handleToggleLogScale = useCallback(() => {
      if (onToggleLogScaleProp) {
        onToggleLogScaleProp();
        requestAnimationFrame(updatePriceBadgePosition);
        return;
      }
      if (!chartRef.current) return;
      setIsLogScale((prev) => {
        const next = !prev;
        chartRef.current?.priceScale('right').applyOptions({
          mode: next ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
        });
        requestAnimationFrame(updatePriceBadgePosition);
        return next;
      });
    }, [onToggleLogScaleProp, updatePriceBadgePosition]);

    // Disable auto-scale when user auto-pans the price range while dragging SL/TP
    const isAutoScaleRef = useRef<boolean>(isAutoScale);
    isAutoScaleRef.current = isAutoScale;

    const handleDisableAutoScale = useCallback(() => {
      if (!isAutoScaleRef.current) return;
      isAutoScaleRef.current = false;
      setIsAutoScale(false);
      if (onToggleAutoScaleProp && isAutoScaleProp !== false) {
        onToggleAutoScaleProp();
      }
    }, [onToggleAutoScaleProp, isAutoScaleProp]);

    // Sync external auto-scale prop to chart
    useEffect(() => {
      if (!chartRef.current || isAutoScaleProp === undefined) return;
      setIsAutoScale(isAutoScaleProp);
      try {
        chartRef.current.priceScale('right').applyOptions({
          autoScale: isAutoScaleProp,
        });
        requestAnimationFrame(updatePriceBadgePosition);
      } catch {
        // ignore
      }
    }, [isAutoScaleProp, updatePriceBadgePosition]);

    // Sync external log-scale prop to chart
    useEffect(() => {
      if (!chartRef.current || isLogScaleProp === undefined) return;
      setIsLogScale(isLogScaleProp);
      try {
        chartRef.current.priceScale('right').applyOptions({
          mode: isLogScaleProp ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
        });
        requestAnimationFrame(updatePriceBadgePosition);
      } catch {
        // ignore
      }
    }, [isLogScaleProp, updatePriceBadgePosition]);

    const isDarkTheme = chartSettings.theme === 'dark' || chartSettings.theme === 'black';
    const isDarkThemeRef = useRef(isDarkTheme);
    isDarkThemeRef.current = isDarkTheme;
    isPenDrawingActiveRef.current = isPenMode;

    // SMC Multi-Timeframe High-Precision Overlay & Cross-Layer Resolution Sync Engine
    // Synchronized directly with Lightweight Charts internal render cycle, DPR shifts, orientation, and ResizeObserver
    useEffect(() => {
      const canvas = smcCanvasRef.current;
      const chart = chartRef.current;
      const series = mainSeriesRef.current;
      const container = containerRef.current;

      if (!canvas || !chart || !series || !container) return;

      const syncMeasuredContainerSize = (
        fallbackRect?: { width: number; height: number } | null,
        devicePixelBox?: DevicePixelBoxSize | null
      ) => {
        let cssWidth = fallbackRect?.width || 0;
        let cssHeight = fallbackRect?.height || 0;
        if (cssWidth <= 0 || cssHeight <= 0) {
          const rect = container.getBoundingClientRect();
          cssWidth = rect.width || container.clientWidth || 0;
          cssHeight = rect.height || container.clientHeight || 0;
        }
        if (cssWidth > 0 && cssHeight > 0) {
          containerSizeRef.current = {
            cssWidth,
            cssHeight,
            devicePixelBox: devicePixelBox !== undefined ? devicePixelBox : containerSizeRef.current.devicePixelBox,
          };
        }
      };

      syncMeasuredContainerSize();

      let hadKramatFlowPixels = false;
      const paintKramatFlow = (animTimeMs?: number) => {
        const flowCanvas = kramatFlowCanvasRef.current;
        if (!flowCanvas) return;
        const batches = kramatFlowBatchesRef.current;
        if (!batches || batches.length === 0) {
          if (!hadKramatFlowPixels) return;
          hadKramatFlowPixels = false;
          const flowCtx = flowCanvas.getContext('2d');
          flowCtx?.clearRect(0, 0, flowCanvas.width, flowCanvas.height);
          return;
        }
        const width = containerSizeRef.current.cssWidth;
        const height = containerSizeRef.current.cssHeight;
        if (width <= 0 || height <= 0) return;

        // 1x CSS pixel backing store: keeps soft translucent wave smooth at 9x fewer pixels on 3x DPR mobile displays
        const targetW = Math.max(1, Math.round(width));
        const targetH = Math.max(1, Math.round(height));
        if (flowCanvas.width !== targetW || flowCanvas.height !== targetH) {
          flowCanvas.width = targetW;
          flowCanvas.height = targetH;
          flowCanvas.style.width = `${width}px`;
          flowCanvas.style.height = `${height}px`;
        }

        const flowCtx = flowCanvas.getContext('2d');
        if (!flowCtx) return;
        hadKramatFlowPixels = true;
        renderKramatFlowLayer(flowCtx, width, height, batches, animTimeMs);
      };

      const render = () => {
        const currentCanvas = smcCanvasRef.current;
        const currentChart = chartRef.current;
        const currentSeries = mainSeriesRef.current;
        if (!currentCanvas || !currentChart || !currentSeries) return;

        let width = containerSizeRef.current.cssWidth;
        let height = containerSizeRef.current.cssHeight;
        if (width <= 0 || height <= 0) {
          syncMeasuredContainerSize();
          width = containerSizeRef.current.cssWidth;
          height = containerSizeRef.current.cssHeight;
        }
        if (width <= 0 || height <= 0) return;

        const currentSettings = smcSettingsRef.current;
        const currentData = smcDataRef.current;
        const currentFocusedSig = focusedAutoSignalRef.current;
        const hasSignalOverlay = Boolean(
          doesFocusedSignalMatchSymbol(currentFocusedSig, symbolInfoRef.current)
        );

        if ((!currentSettings?.enabled || !currentData) && !hasSignalOverlay) {
          kramatFlowBatchesRef.current = [];
          paintKramatFlow();
          const ctx = currentCanvas.getContext('2d');
          if (ctx) {
            ctx.save();
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, currentCanvas.width, currentCanvas.height);
            ctx.restore();
          }
          return;
        }

        const adaptiveDpr = getAdaptiveChartDpr(width, height);
        const metrics = syncCanvasBackingStore(
          currentCanvas,
          width,
          height,
          adaptiveDpr,
          containerSizeRef.current.devicePixelBox
        );

        const ctx = currentCanvas.getContext('2d');
        if (!ctx) return;

        ctx.save();
        ctx.setTransform(metrics.scaleX, 0, 0, metrics.scaleY, 0, 0);

        const activeCandles =
          sanitizedCandlesRef.current.length > 0
            ? sanitizedCandlesRef.current
            : candlesRef.current;

        const rightMarginForSmc = priceScaleWidthRef.current || 74;
        const outFlowBatches: KramatFlowPolygonBatch[] = [];

        if (currentSettings?.enabled && currentData) {
          const curPenStrokes = penStrokesRef.current;
          const curHiddenFlag = hideIndicatorsRef.current;
          let metaCache = (render as any)._layerMetaCache as {
            settings: typeof currentSettings;
            penStrokes: typeof curPenStrokes;
            hidden: boolean;
            smcCanvasTokens: string[];
            strokeById: Map<string, PenStroke>;
            effectiveSmcSettings: typeof currentSettings;
          } | undefined;
          if (
            !metaCache ||
            metaCache.settings !== currentSettings ||
            metaCache.penStrokes !== curPenStrokes ||
            metaCache.hidden !== curHiddenFlag
          ) {
            const activeSmcIds = getActiveSmcLayerIds(currentSettings);
            const hiddenSmcSet = new Set(currentSettings.hiddenLayerIds || []);
            const visibleSmcIds = curHiddenFlag
              ? []
              : activeSmcIds.filter((id) => !hiddenSmcSet.has(id));
            const unifiedTopToBottom = getUnifiedLayerTokens(
              currentSettings.layerOrder,
              activeSmcIds,
              curPenStrokes.map((s) => s.id)
            );
            const { smcCanvasTokens } = splitRenderStacks(unifiedTopToBottom, visibleSmcIds);
            const strokeById = new Map<string, PenStroke>(curPenStrokes.map((s) => [s.id, s]));
            const effectiveSmcSettings = curHiddenFlag
              ? { ...currentSettings, enabled: false }
              : currentSettings;
            metaCache = {
              settings: currentSettings,
              penStrokes: curPenStrokes,
              hidden: curHiddenFlag,
              smcCanvasTokens,
              strokeById,
              effectiveSmcSettings,
            };
            (render as any)._layerMetaCache = metaCache;
          }
          const { smcCanvasTokens, strokeById, effectiveSmcSettings } = metaCache;
          const smcAffine = getTimeScaleAffine(currentChart.timeScale());
          const smcDrawW = Math.max(0, width - rightMarginForSmc);

          const liveTopHudClearance: SmcTopHudClearance | undefined =
            isPenDrawingActiveRef.current &&
            !isPenToolbarOpenValRef.current &&
            !isCutModeValRef.current
              ? { totalHeightPx: 54, row1BottomPx: 54, leftHudRightPx: 0 }
              : topHudLayoutRef.current &&
                  (topHudLayoutRef.current.totalHeightPx > 0 ||
                    topHudLayoutRef.current.row1BottomPx > 0)
                ? topHudLayoutRef.current
                : typeof topHudClearancePxRef.current === 'number' &&
                    topHudClearancePxRef.current > 0
                  ? {
                      totalHeightPx: topHudClearancePxRef.current,
                      row1BottomPx: topHudClearancePxRef.current,
                      leftHudRightPx: 0,
                    }
                  : undefined;

          renderSmcOverlay(
            ctx,
            width,
            height,
            currentChart,
            currentSeries,
            activeCandles,
            granularityRef.current,
            effectiveSmcSettings,
            currentData,
            isDarkThemeRef.current,
            metrics.dpr,
            {
              outFlowBatches,
              chartSettings: chartSettingsRef.current,
              renderOrder: smcCanvasTokens,
              topHudClearance: liveTopHudClearance,
              onRenderStroke: (strokeId, targetCtx) => {
                const st = strokeById.get(strokeId);
                if (!st) return;
                targetCtx.save();
                targetCtx.beginPath();
                targetCtx.rect(0, 0, smcDrawW, height);
                targetCtx.clip();
                drawPenStroke(targetCtx, st, currentChart, currentSeries, smcAffine, metrics.dpr);
                targetCtx.restore();
              },
            }
          );
        } else {
          ctx.clearRect(0, 0, width, height);
        }

        if (hasSignalOverlay && currentFocusedSig) {
          renderFocusedAutoSignalOverlay(
            ctx,
            width,
            height,
            currentChart,
            currentSeries,
            activeCandles,
            currentFocusedSig,
            granularityRef.current,
            isDarkThemeRef.current,
            metrics.dpr,
            rightMarginForSmc,
            {
              chartSmcSettings: currentSettings,
              chartSmcData: currentData,
              chartIndicatorsVisible: Boolean(
                !hideIndicatorsRef.current && currentSettings?.enabled && currentData
              ),
              chartSettings: chartSettingsRef.current,
            }
          );
        }

        ctx.restore();

        kramatFlowBatchesRef.current = outFlowBatches;
        paintKramatFlow();
      };

      let rafId: number | null = null;
      const scheduledRender = () => {
        if (rafId !== null) return;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          render();
        });
      };

      kramatFlowRenderRef.current = paintKramatFlow;
      smcOverlayRenderRef.current = scheduledRender;
      // Immediate initial paint
      render();
      schedulePenCanvasRender();

      // High performance range-change renderer: coalesces both overlays into 1 RAF per frame
      const onRangeChange = () => {
        scheduledRender();
        economicMarkersRecomputeRef.current?.();
        if (
          penStrokesRef.current.length > 0 ||
          currentPenStrokeRef.current !== null ||
          activeCrosshairRef.current !== null
        ) {
          schedulePenCanvasRender();
        }
      };

      try {
        chart.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange);
      } catch {
        // ignore subscription race
      }

      const applyResponsiveMetricsForWidth = (width: number) => {
        if (!width || width <= 0) return;
        const metrics = getResponsiveChartMetrics(width);
        if (lastViewportTierRef.current === metrics.tier) return;
        lastViewportTierRef.current = metrics.tier;
        try {
          chart.applyOptions({
            layout: {
              fontSize: metrics.fontSize,
            },
            rightPriceScale: {
              minimumWidth: metrics.priceScaleMinWidth,
            },
            timeScale: {
              minBarSpacing: metrics.minBarSpacing,
              maxBarSpacing: metrics.maxBarSpacing,
              ...(!isUserScrolledAwayRef.current ? { rightOffset: metrics.rightOffset } : {}),
              ...(!hasUserAdjustedZoomRef.current && !isUserScrolledAwayRef.current
                ? { barSpacing: metrics.barSpacing }
                : {}),
            },
          });
          const pw = chart.priceScale('right')?.width();
          if (pw && pw > 0 && Math.abs(pw - priceScaleWidthRef.current) > 1) {
            priceScaleWidthRef.current = pw;
            setPriceScaleWidth(pw);
          }
        } catch {
          // ignore
        }
      };

      const ro = new ResizeObserver((entries) => {
        const entry = entries[entries.length - 1];
        if (!entry) return;
        const cr = entry.contentRect;
        if (cr && cr.width > 0 && cr.height > 0) {
          const dpBox =
            'devicePixelContentBoxSize' in entry &&
            Array.isArray(entry.devicePixelContentBoxSize) &&
            entry.devicePixelContentBoxSize[0]
              ? {
                  inlineSize: entry.devicePixelContentBoxSize[0].inlineSize,
                  blockSize: entry.devicePixelContentBoxSize[0].blockSize,
                }
              : null;
          syncMeasuredContainerSize({ width: cr.width, height: cr.height }, dpBox);
          applyResponsiveMetricsForWidth(cr.width);
          scheduledRender();
          schedulePenCanvasRender();
          economicMarkersRecomputeRef.current?.();
        }
      });

      try {
        ro.observe(container, { box: 'device-pixel-content-box' });
      } catch {
        ro.observe(container);
      }

      const unsubViewport = subscribeViewportAndDprChanges(() => {
        // Clear stale hardware pixel box so fresh DPR re-computes accurately on zoom/DPI shift
        containerSizeRef.current.devicePixelBox = null;
        syncMeasuredContainerSize(null, null);
        applyResponsiveMetricsForWidth(containerSizeRef.current.cssWidth || container.clientWidth);
        scheduledRender();
        schedulePenCanvasRender();
        updatePriceBadgePosition();
        economicMarkersRecomputeRef.current?.();
      });

      return () => {
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        kramatFlowRenderRef.current = null;
        smcOverlayRenderRef.current = null;
        try {
          chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange);
        } catch {
          // ignore
        }
        ro.disconnect();
        unsubViewport();
      };
    }, [schedulePenCanvasRender, updatePriceBadgePosition]);

    // When returning to Chart tab from paused state (or restoring from hidden overlay),
    // re-sync overlay canvas backing stores and coordinates cleanly.
    useEffect(() => {
      if (isPaused || !containerRef.current) return;
      const raf = requestAnimationFrame(() => {
        if (!containerRef.current) return;
        const rect = containerRef.current.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          containerSizeRef.current = {
            cssWidth: rect.width,
            cssHeight: rect.height,
            devicePixelBox: null,
          };
          const chart = chartRef.current;
          if (chart) {
            const metrics = getResponsiveChartMetrics(rect.width);
            if (lastViewportTierRef.current !== metrics.tier) {
              lastViewportTierRef.current = metrics.tier;
              try {
                chart.applyOptions({
                  layout: { fontSize: metrics.fontSize },
                  rightPriceScale: { minimumWidth: metrics.priceScaleMinWidth },
                  timeScale: {
                    minBarSpacing: metrics.minBarSpacing,
                    maxBarSpacing: metrics.maxBarSpacing,
                    ...(!isUserScrolledAwayRef.current ? { rightOffset: metrics.rightOffset } : {}),
                    ...(!hasUserAdjustedZoomRef.current && !isUserScrolledAwayRef.current
                      ? { barSpacing: metrics.barSpacing }
                      : {}),
                  },
                });
              } catch {
                // ignore
              }
            }
          }
        }
        const pendingJump = pendingSignalJumpRef.current;
        if (pendingJump) {
          const activeCandles =
            sanitizedCandlesRef.current.length > 0
              ? sanitizedCandlesRef.current
              : candlesRef.current;
          if (activeCandles.length > 0) {
            applyFocusedSignalJumpRef.current?.(
              pendingJump.signal,
              activeCandles,
              pendingJump.nonce
            );
          }
        }
        smcOverlayRenderRef.current?.();
        schedulePenCanvasRender();
        updatePriceBadgePosition();
      });
      return () => cancelAnimationFrame(raf);
    }, [isPaused, schedulePenCanvasRender, updatePriceBadgePosition]);

    applyFocusedSignalJumpRef.current = (
      signal: AutoSignalItem,
      activeCandles: Candle[],
      nonce: number
    ): boolean => {
      if (isPausedRef.current) return false;
      const chart = chartRef.current;
      const containerEl = containerRef.current;
      if (!chart || !containerEl || activeCandles.length === 0) return false;
      if (
        !doesFocusedSignalMatchSymbol(signal, symbolInfoRef.current) ||
        signal.timeframeSec !== granularityRef.current
      ) {
        return false;
      }
      const cssWidth = containerEl.clientWidth || containerSizeRef.current.cssWidth || 0;
      if (cssWidth <= 0) return false;

      const targetTime = signal.confirmCandleTime;
      const isOlderThanLoaded = targetTime < activeCandles[0].time;
      let closestIdx = 0;
      let minDiff = Infinity;
      for (let i = 0; i < activeCandles.length; i++) {
        const diff = Math.abs(activeCandles[i].time - targetTime);
        if (diff < minDiff) {
          minDiff = diff;
          closestIdx = i;
          if (diff === 0) break;
        }
      }

      const isMobileViewport = cssWidth < 640;
      const leftBars = isMobileViewport ? 14 : 24;
      const rightBars = isMobileViewport ? 24 : 36;
      const span = leftBars + rightBars;
      const targetRange = {
        from: Math.max(-5, closestIdx - leftBars),
        to: closestIdx + rightBars,
      };
      const isAwayFromRealtime = closestIdx < activeCandles.length - 6;

      // Always hold viewport at the robot signal position instead of snapping back to live edge
      isUserScrolledAwayRef.current = true;
      showScrollToRealtimeRef.current = isAwayFromRealtime;
      userVisibleLogicalRangeRef.current = targetRange;
      visibleAnchorTimeRef.current = {
        centerTime: activeCandles[closestIdx].time,
        span,
        offsetFromCenter: rightBars,
      };
      setShowScrollToRealtime(isAwayFromRealtime);

      if (isOlderThanLoaded) {
        const loadKey = `${nonce}:${activeCandles[0].time}`;
        if (lastSignalHistoryLoadKeyRef.current !== loadKey) {
          lastSignalHistoryLoadKeyRef.current = loadKey;
          onLoadMoreHistoryRef.current?.();
        }
      } else {
        pendingSignalJumpRef.current = null;
      }

      try {
        chart.priceScale('right').applyOptions({ autoScale: true });
        currentShiftVisibleRangeRef.current = false;
        chart.timeScale().applyOptions({
          shiftVisibleRangeOnNewBar: false,
          allowShiftVisibleRangeOnWhitespaceReplacement: false,
        });
        chart.timeScale().setVisibleLogicalRange(targetRange);
      } catch {
        // ignore
      }

      requestAnimationFrame(() => {
        if (!chartRef.current || isPausedRef.current) return;
        try {
          chartRef.current.timeScale().setVisibleLogicalRange(targetRange);
        } catch {
          // ignore
        }
        renderPenCanvasRef.current?.();
        smcOverlayRenderRef.current?.();
        economicMarkersRecomputeRef.current?.();
      });
      return true;
    };

    useEffect(() => {
      if (!focusedAutoSignal || !signalJumpNonce || signalJumpNonce === lastHandledSignalJumpNonceRef.current) {
        smcOverlayRenderRef.current?.();
        return;
      }
      lastHandledSignalJumpNonceRef.current = signalJumpNonce;
      pendingSignalJumpRef.current = { signal: focusedAutoSignal, nonce: signalJumpNonce };

      const activeCandles =
        sanitizedCandlesRef.current.length > 0
          ? sanitizedCandlesRef.current
          : candlesRef.current;

      if (activeCandles.length > 0 && !isPaused) {
        applyFocusedSignalJumpRef.current?.(focusedAutoSignal, activeCandles, signalJumpNonce);
      }

      requestAnimationFrame(() => {
        smcOverlayRenderRef.current?.();
      });
    }, [focusedAutoSignal, signalJumpNonce, symbolInfo.id, granularity, isPaused]);

    useEffect(() => {
      smcOverlayRenderRef.current?.();
    }, [
      topHudClearancePx,
      topHudLayout?.totalHeightPx,
      topHudLayout?.row1BottomPx,
      topHudLayout?.leftHudRightPx,
      isPenMode,
      isPenToolbarOpen,
      isCutMode,
    ]);

    // Re-render SMC overlay immediately whenever settings, data, granularity, or theme change
    useEffect(() => {
      smcOverlayRenderRef.current?.();
      schedulePenCanvasRender();
    }, [
      hideIndicators,
      smcSettings,
      smcData,
      granularity,
      isDarkTheme,
      chartSettings.theme,
      chartSettings.backgroundColor,
      chartSettings.bullishBodyColor,
      chartSettings.bearishBodyColor,
      chartSettings.bullishBorderColor,
      chartSettings.bearishBorderColor,
      chartSettings.bullishWickColor,
      chartSettings.bearishWickColor,
    ]);

    // Lightweight ~24fps ticker driving ONLY the isolated 1x CSS Arus Trend flow layer (cached Path2D + pattern)
    // so smcCanvasRef (lines, badges, Killzones, S&R, MS) does zero redundant redraws during idle animation.
    useEffect(() => {
      const isKramatFlowActive = Boolean(
        !isPaused &&
        !hideIndicators &&
        smcSettings?.enabled &&
        !smcSettings?.hiddenLayerIds?.includes('kramat') &&
        smcSettings?.showKramat &&
        (smcSettings?.kramatTF1Enabled !== false || smcSettings?.kramatTF2Enabled !== false)
      );
      if (!isKramatFlowActive) return;

      let animFrameId: number | null = null;
      let lastFrameTime = 0;

      const tick = (now: number) => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          animFrameId = null;
          return;
        }
        if (now - lastFrameTime >= 42) {
          lastFrameTime = now;
          if (kramatFlowBatchesRef.current.length > 0) {
            kramatFlowRenderRef.current?.(now);
          }
        }
        animFrameId = requestAnimationFrame(tick);
      };

      const startLoop = () => {
        if (animFrameId === null && (typeof document === 'undefined' || document.visibilityState !== 'hidden')) {
          animFrameId = requestAnimationFrame(tick);
        }
      };

      const handleVisibilityChange = () => {
        if (document.visibilityState === 'hidden') {
          if (animFrameId !== null) {
            cancelAnimationFrame(animFrameId);
            animFrameId = null;
          }
        } else {
          lastFrameTime = 0;
          startLoop();
        }
      };

      startLoop();
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVisibilityChange);
      }
      return () => {
        if (animFrameId !== null) {
          cancelAnimationFrame(animFrameId);
        }
        if (typeof document !== 'undefined') {
          document.removeEventListener('visibilitychange', handleVisibilityChange);
        }
      };
    }, [
      isPaused,
      hideIndicators,
      smcSettings?.enabled,
      smcSettings?.hiddenLayerIds,
      smcSettings?.showKramat,
      smcSettings?.kramatTF1Enabled,
      smcSettings?.kramatTF2Enabled,
    ]);

    return (
      <div
        ref={containerRef}
        id="chart_canvas_container"
        className={`w-full h-full relative overflow-hidden select-none touch-none ${
          isDarkTheme ? (chartSettings.theme === 'black' ? 'bg-[#000000]' : 'bg-[#131722]') : 'bg-[#ffffff]'
        } ${isCutMode ? 'cursor-crosshair' : 'cursor-default'}`}
        style={{
          backgroundColor: isDarkTheme
            ? (chartSettings.backgroundColor || (chartSettings.theme === 'black' ? '#000000' : '#131722'))
            : (!chartSettings.backgroundColor ||
              ['#f5f5f5', '#f5f5f5', '#f0f0f0'].includes(chartSettings.backgroundColor.toLowerCase())
                ? '#ffffff'
                : chartSettings.backgroundColor),
        }}
      >
        {/* Background Flat chart surface */}

        {/* Editorial Banteng & Beruang (Bull & Bear) or Custom Uploaded Background Artwork */}
        {/* Besar dari sudut kiri bawah ke sudut kanan atas, skala harga kanan dieksklusikan */}
        {chartSettings.showBullBearBg !== false && (() => {
          const hasCustomBg = Boolean(chartSettings.customBgImage);
          const rawOpacity =
            typeof chartSettings.bullBearOpacity === 'number' &&
            chartSettings.bullBearOpacity >= 0 &&
            chartSettings.bullBearOpacity <= 100
              ? chartSettings.bullBearOpacity
              : 4;
          const fitClass =
            hasCustomBg && chartSettings.customBgFit === 'contain'
              ? 'object-contain'
              : 'object-cover';

          return (
            <div
              id="chart_bull_bear_background"
              className="absolute top-0 bottom-0 left-0 pointer-events-none select-none overflow-hidden z-0 flex items-center justify-center"
              style={{
                right: `${priceScaleWidth}px`,
              }}
            >
              <img
                src={chartSettings.customBgImage || '/bull_bear_chart_bg.webp'}
                alt={hasCustomBg ? (chartSettings.customBgImageName || 'Gambar Latar Belakang Chart') : 'Banteng dan Beruang Diagonal Heroic MasterFX'}
                className={`w-full h-full ${fitClass} ${hasCustomBg ? '' : 'scale-[1.06]'} pointer-events-none select-none transition-opacity duration-200 ${
                  hasCustomBg
                    ? isDarkTheme
                      ? ''
                      : 'mix-blend-multiply'
                    : isDarkTheme
                    ? 'brightness-105 invert hue-rotate-180 contrast-125 mix-blend-screen'
                    : 'mix-blend-multiply'
                }`}
                style={{
                  opacity: (rawOpacity / 100) * (!hasCustomBg && isDarkTheme ? 0.45 : 1),
                }}
                loading="eager"
                decoding="async"
              />
            </div>
          );
        })()}

        {/* Dedicated 1x CSS-resolution Flowing Current Fill Layer for Arus Trend (0-overhead animation) */}
        <canvas
          ref={kramatFlowCanvasRef}
          id="kramat_flow_overlay_canvas"
          className="absolute top-0 left-0 z-[9] pointer-events-none"
        />

        {/* SMC Multi-Timeframe High-Precision Overlay Canvas */}
        <canvas
          ref={smcCanvasRef}
          id="smc_mtf_overlay_canvas"
          className="absolute top-0 left-0 z-10 pointer-events-none"
        />

        {/* Pen / Drawing Canvas Overlay (Always pointer-events-none so chart stays 100% scrollable/zoomable) */}
        <canvas
          ref={penCanvasRef}
          id="chart_pen_doodle_canvas"
          className="absolute top-0 left-0 z-20 select-none overflow-hidden pointer-events-none"
        />
        {/* Interactive Touch/Hand Drag Surface for Cut Mode */}
        {isCutMode && (
          <div
            id="replay_cut_interactive_touch_surface"
            className="absolute inset-0 z-25 touch-none select-none cursor-ew-resize"
            onPointerDown={handleCutPointerDown}
            onPointerMove={handleCutPointerMove}
            onPointerUp={handleCutPointerUp}
            onPointerCancel={handleCutPointerCancel}
          >
            {/* Translucent Vermilion Shaded Area on the Right with Vertical Cut Line & Handle */}
            {cutGuideX !== null && (
              <div
                id="replay_cut_shaded_area"
                className="absolute top-0 bottom-[26px] pointer-events-none select-none"
                style={{
                  left: `${cutGuideX}px`,
                  right: `${priceScaleWidth}px`,
                  background: 'linear-gradient(to right, rgba(235, 68, 15, 0.22), rgba(235, 68, 15, 0.08))',
                }}
              >
                {/* Vertical Dashed Cut Guideline */}
                <div className="absolute top-0 bottom-0 left-0 w-px border-l border-dashed border-[#ea580c] opacity-95" />

                {/* Center Circular Scissors Handle */}
                <div className="absolute top-1/2 -translate-y-1/2 -left-3.5 w-7 h-7 rounded-full bg-[#ea580c] text-[#ffffff] border border-[#ffffff]/80 flex items-center justify-center pointer-events-none active:scale-110 transition-transform">
                  <Scissors className="w-3.5 h-3.5 text-[#ffffff]" />
                </div>

                {/* Floating Minimalist Cut Label - Never overflows price scale or top HUD */}
                <div
                  style={{ top: `${Math.max(56, (topHudClearancePx || 0) + 8)}px` }}
                  className={`absolute flex items-center gap-1.5 rounded-lg bg-[#ea580c] border border-[#c2410c] text-[#ffffff] px-2.5 py-1 text-[10px] font-mono-num font-bold uppercase tracking-wider pointer-events-none whitespace-nowrap ${
                    (containerRef.current ? containerRef.current.clientWidth - priceScaleWidth - cutGuideX < 140 : cutGuideX > 220)
                      ? 'right-full mr-2.5'
                      : 'left-3'
                  }`}
                >
                  <Scissors className="w-3 h-3 text-[#ffffff] shrink-0" />
                  <span>POTONG HISTORI</span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Price Scale Badge (Live Price + Bar Countdown) */}
        <div
          ref={priceBadgeRef}
          id="price_scale_live_badge"
          className="absolute right-0 z-20 pointer-events-none -translate-y-1/2 flex flex-col items-stretch justify-center select-none rounded-l-md overflow-hidden"
          style={{
            width: `${priceScaleWidth}px`,
          }}
        >
          {/* Live Price Row */}
          <div
            ref={priceTextRef}
            className="px-1.5 py-0.5 text-right font-mono text-[11px] font-bold tracking-tight leading-tight"
          />

          {/* Countdown Row */}
          <div
            ref={countdownDomRef}
            className="px-1.5 pb-0.5 pt-[1px] text-right font-mono text-[10px] font-semibold tracking-tighter leading-none"
          />
        </div>

        {/* Selected Drawing Axis Highlight Bands & light Badges */}
        <div
          ref={selectedPriceBandRef}
          className="absolute right-0 z-25 pointer-events-none bg-[#ea580c]/12"
          style={{ display: 'none', top: '0px', height: '0px', width: `${priceScaleWidth}px` }}
        />
        <div
          ref={(el) => {
            selectedPriceBadgeRefs.current[0] = el;
          }}
          className="absolute right-0 z-30 pointer-events-none -translate-y-1/2 items-center justify-end px-1.5 py-0.5 font-mono text-[9.5px] font-bold tracking-tight text-[#ffffff] bg-[#ea580c] rounded-l-md select-none"
          style={{ display: 'none', top: '0px', width: `${priceScaleWidth}px` }}
        />
        <div
          ref={(el) => {
            selectedPriceBadgeRefs.current[1] = el;
          }}
          className="absolute right-0 z-30 pointer-events-none -translate-y-1/2 items-center justify-end px-1.5 py-0.5 font-mono text-[9.5px] font-bold tracking-tight text-[#ffffff] bg-[#ea580c] rounded-l-md select-none"
          style={{ display: 'none', top: '0px', width: `${priceScaleWidth}px` }}
        />
        <div
          ref={(el) => {
            selectedPriceBadgeRefs.current[2] = el;
          }}
          className="absolute right-0 z-30 pointer-events-none -translate-y-1/2 items-center justify-end px-1.5 py-0.5 font-mono text-[9.5px] font-bold tracking-tight text-[#ffffff] bg-[#ea580c] rounded-l-md select-none"
          style={{ display: 'none', top: '0px', width: `${priceScaleWidth}px` }}
        />
        <div
          ref={selectedTimeBandRef}
          className="absolute z-[29] pointer-events-none bg-[#ea580c]/12 h-[26px]"
          style={{ display: 'none', left: '0px', width: '0px', bottom: `${bottomOverlayInset}px` }}
        />
        <div
          ref={(el) => {
            selectedTimeBadgeRefs.current[0] = el;
          }}
          className="absolute z-30 pointer-events-none -translate-x-1/2 items-center justify-center px-2 h-[22px] font-mono text-[9.5px] font-bold tracking-tight text-[#ffffff] bg-[#131722] rounded-md whitespace-nowrap select-none"
          style={{ display: 'none', left: '0px', bottom: `${bottomOverlayInset > 0 ? bottomOverlayInset + 2 : 0}px` }}
        />
        <div
          ref={(el) => {
            selectedTimeBadgeRefs.current[1] = el;
          }}
          className="absolute z-30 pointer-events-none -translate-x-1/2 items-center justify-center px-2 h-[22px] font-mono text-[9.5px] font-bold tracking-tight text-[#ffffff] bg-[#131722] rounded-md whitespace-nowrap select-none"
          style={{ display: 'none', left: '0px', bottom: `${bottomOverlayInset > 0 ? bottomOverlayInset + 2 : 0}px` }}
        />

        {/* Drawing / Anchor-Drag Crosshair Axis Labels (Unified Black Price & Time Tags) */}
        <div
          ref={crosshairPriceBadgeRef}
          id="drawing_crosshair_price_badge"
          className="absolute right-0 z-40 pointer-events-none -translate-y-1/2 items-center justify-end px-1.5 py-0.5 font-mono text-[9.5px] font-bold tracking-tight text-[#ffffff] bg-[#131722] rounded-l-md select-none"
          style={{
            display: 'none',
            top: '0px',
            width: `${priceScaleWidth}px`,
          }}
        />
        <div
          ref={crosshairTimeBadgeRef}
          id="drawing_crosshair_time_badge"
          className="absolute z-40 pointer-events-none -translate-x-1/2 items-center justify-center px-2 h-[22px] font-mono text-[9.5px] font-bold tracking-tight text-[#ffffff] bg-[#131722] rounded-md whitespace-nowrap select-none"
          style={{
            display: 'none',
            left: '0px',
            bottom: `${bottomOverlayInset > 0 ? bottomOverlayInset + 2 : 0}px`,
          }}
        />

        {/* Top Drawing Placement Banner ("1 dari 4" | Instruction | Trash / Hapus) */}
        {isPenMode && !isPenToolbarOpen && !isCutMode && (() => {
          const spec = getToolPointSpec(activeDrawingToolId, penDrawType);
          const placedCount = drawingStepState.placedCount;
          const hasAimed = drawingStepState.hasAimed;
          let stepBadge = '';
          let instruction = '';

          if (spec.isFreehand) {
            stepBadge = getDrawingToolLabel(activeDrawingToolId, penDrawType);
            instruction =
              placedCount > 0
                ? 'Lepas untuk menyelesaikan gambar'
                : 'Tahan dan geser pada chart untuk menggambar';
          } else if (spec.isVariablePoly) {
            stepBadge = `Titik ${placedCount + 1}`;
            if (placedCount === 0) {
              instruction = hasAimed
                ? 'Ketuk untuk atur titik pertama'
                : 'Gerakkan kursor ke titik awal';
            } else if (placedCount < spec.minPoints) {
              instruction = hasAimed
                ? 'Ketuk untuk atur titik berikutnya'
                : 'Gerakkan kursor ke titik berikutnya';
            } else {
              instruction = 'Ketuk titik berikut atau tekan Selesai';
            }
          } else {
            const totalSteps = Math.max(2, spec.maxPoints * 2);
            const clampedPlaced = Math.min(Math.max(0, spec.maxPoints - 1), placedCount);
            const currentStep = Math.min(totalSteps, clampedPlaced * 2 + (hasAimed ? 2 : 1));
            stepBadge = `${currentStep} dari ${totalSteps}`;
            if (clampedPlaced === 0) {
              instruction = hasAimed
                ? 'Ketuk untuk atur titik pertama'
                : 'Gerakkan kursor ke titik awal';
            } else {
              const rawLabel = spec.pointLabels?.[clampedPlaced];
              const targetPointText =
                rawLabel && rawLabel !== 'Titik 2' && rawLabel !== 'Posisi'
                  ? `titik ${rawLabel}`
                  : clampedPlaced === 1
                  ? 'titik kedua'
                  : `titik ke-${clampedPlaced + 1}`;
              instruction = hasAimed
                ? `Ketuk untuk atur ${targetPointText}`
                : `Gerakkan kursor ke ${targetPointText}`;
            }
          }

          return (
            <div
              id="chart_drawing_top_banner"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              style={{ top: 'max(8px, env(safe-area-inset-top, 8px))' }}
              className="absolute left-2 right-2 sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-[560px] z-[45] fintech-popover text-[#131722] dark:text-[#e5e5e5] border-b-2 border-b-[#ea580c] rounded-xl px-2 py-1.5 grid grid-cols-[minmax(76px,auto)_1fr_minmax(76px,auto)] items-center gap-2 pointer-events-auto select-none overflow-hidden"
            >

              <span className="relative z-10 justify-self-start h-[30px] px-2.5 inline-flex items-center justify-center rounded-lg bg-[#f0f0f0] dark:bg-[#2a2e39] text-[#ea580c] text-[10.5px] font-mono-num font-bold tracking-tight whitespace-nowrap">
                {stepBadge}
              </span>

              <span className="relative z-10 min-w-0 text-center text-[11.5px] sm:text-xs font-bold text-[#131722] dark:text-[#e5e5e5] tracking-tight truncate">
                {instruction}
              </span>

              <div className="relative z-10 justify-self-end flex items-center gap-1 shrink-0">
                {spec.isVariablePoly && placedCount >= spec.minPoints && (
                  <button
                    type="button"
                    id="btn_drawing_top_finish_poly"
                    onClick={(e) => {
                      e.stopPropagation();
                      finalizeVariablePenStroke();
                    }}
                    title="Selesaikan Gambar"
                    className={`h-[30px] px-2.5 rounded-lg text-[10.5px] font-bold uppercase tracking-wider flex items-center gap-1 cursor-pointer active:scale-95 transition-all ${BTN_PRIMARY_FINTECH}`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Selesai</span>
                  </button>
                )}

                <button
                  type="button"
                  id="btn_drawing_top_delete"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCancelActiveDrawing();
                  }}
                  title="Hapus & Batalkan Gambar"
                  aria-label="Hapus gambar aktif"
                  className="w-[30px] h-[30px] rounded-lg flex items-center justify-center bg-[#f0f0f0] dark:bg-[#2a2e39] text-[#737373] dark:text-[#8a8a8a] hover:bg-[#f23645] hover:text-[#ffffff] active:scale-95 transition-colors cursor-pointer shrink-0"
                >
                  <Trash2 className="w-[15px] h-[15px] stroke-[1]" />
                </button>
              </div>
            </div>
          );
        })()}

        {/* Interactive Backtest Order Lines & Draggable SL/TP Handles Overlay */}
        {onSelectChartOrder && onUpdateChartOrderDraft && onCloseChartOrder && (
          <BacktestChartOrderOverlay
            chartRef={chartRef}
            seriesRef={mainSeriesRef}
            containerRef={containerRef}
            priceScaleWidth={priceScaleWidth}
            symbolInfo={symbolInfo}
            livePrice={livePrice}
            currency={backtestCurrency}
            isDarkTheme={isDarkTheme}
            isPenDrawingActive={isPenMode}
            isCutMode={isCutMode}
            orders={overlayOrders}
            selectedOrderId={selectedChartOrderId}
            draftValues={chartOrderDraft}
            orderLineStyle={chartSettings.orderLineStyle || 'solid'}
            onSelectOrder={onSelectChartOrder}
            onUpdateDraft={onUpdateChartOrderDraft}
            onCloseOrder={onCloseChartOrder}
            onDisableAutoScale={handleDisableAutoScale}
            isDraftEntryDraggable={isDraftOrderActive}
            isNewDraftOrder={isDraftOrderActive}
            priceDecimals={
              chartSettings.precision >= 0 ? chartSettings.precision : symbolInfo.decimals
            }
            bottomOffset={bottomOverlayInset}
          />
        )}


        {/* Interactive Selected Drawing Handles + Floating Popup Toolbar + Context Menu */}
        {!isPenMode && !isCutMode && selectedStrokeId && (
          <DrawingSelectionOverlay
            selectedStroke={(() => {
              const st = penStrokes.find((s) => s.id === selectedStrokeId);
              return st && !st.hidden && isStrokeVisibleForGranularity(st, granularity) ? st : null;
            })()}
            getLiveStroke={getLiveStroke}
            isDarkTheme={isDarkTheme}
            magnetMode={magnetMode}
            isToolbarVisible={isDrawingToolbarVisible}
            topHudClearancePx={topHudClearancePx}
            bottomOverlayInset={bottomOverlayInset}
            computeGeometry={computeSelectionOverlayGeometry}
            onRegisterSyncDom={handleRegisterSelectionOverlaySync}
            onStartHandleDrag={handleStartHandleDrag}
            onOpenSettings={(tab) => {
              setEditingInitialTab(tab || 'style');
              setEditingStrokeId(selectedStrokeId);
            }}
            onOpenObjectTree={onOpenObjectTree}
            onUpdateStroke={handleUpdatePenStroke}
            onToggleAngleSnap={handleToggleStrokeAngleSnap}
            onCycleMagnetMode={cycleMagnetMode}
            onDuplicateStroke={handleDuplicatePenStroke}
            onDeleteStroke={handleRemovePenStrokeById}
            onBringToFront={(id) => handleReorderPenStroke(id, 'front')}
            onSendToBack={(id) => handleReorderPenStroke(id, 'back')}
            onBringForward={(id) => handleReorderPenStroke(id, 'forward')}
            onSendBackward={(id) => handleReorderPenStroke(id, 'backward')}
          />
        )}

        {/* Per-Tool TradingView Properties / Settings Modal */}
        {editingStrokeId && (() => {
          const target = penStrokes.find((s) => s.id === editingStrokeId);
          if (!target) return null;
          const dec = chartSettings.precision >= 0 ? chartSettings.precision : symbolInfo.decimals;
          const activeCandles = sanitizedCandlesRef.current.length > 0 ? sanitizedCandlesRef.current : candles;
          return (
            <DrawingSettingsModal
              stroke={target}
              isDarkTheme={isDarkTheme}
              decimals={dec}
              granularity={granularity}
              candles={activeCandles}
              initialTab={editingInitialTab}
              onClose={() => setEditingStrokeId(null)}
              onUpdateStroke={handleUpdatePenStroke}
              onDuplicateStroke={handleDuplicatePenStroke}
              onDeleteStroke={handleRemovePenStrokeById}
            />
          );
        })()}

        {/* Floating Draggable Favorite Drawing Tools Bar on Chart */}
        {showFavoritesOnChart &&
          favoriteToolItems.length > 0 &&
          !isCutMode &&
          !isPenToolbarOpen &&
          !editingStrokeId &&
          !pendingTextAnnotation && (
            <FavoriteDrawingToolsBar
              favoriteTools={favoriteToolItems}
              activeToolId={activeDrawingToolId}
              isPenMode={isPenMode}
              isDarkTheme={isDarkTheme}
              containerRef={containerRef}
              priceScaleWidth={priceScaleWidth}
              bottomOverlayInset={bottomOverlayInset}
              topClearancePx={topHudClearancePx}
              onSelectTool={(tool: DrawingToolItem) => {
                penPlacedPointsRef.current = [];
                lastPolyTapRef.current = null;
                currentPenStrokeRef.current = null;
                snapIndicatorRef.current = null;
                activeCrosshairRef.current = null;
                hasAimedPointRef.current = false;
                setDrawingStepState({ placedCount: 0, hasAimed: false });
                setSelectedStrokeId(null);
                setActiveDrawingToolId(tool.id);
                onActiveDrawingToolChange?.(tool.id);
                setPenDrawType(tool.baseType);
                if (tool.id === 'arrow' || tool.id === 'arrow_marker') {
                  setPenArrowEnabled(true);
                }
                setIsPenMode(true);
              }}
              onDisablePenMode={() => {
                penPlacedPointsRef.current = [];
                lastPolyTapRef.current = null;
                currentPenStrokeRef.current = null;
                snapIndicatorRef.current = null;
                activeCrosshairRef.current = null;
                hasAimedPointRef.current = false;
                setDrawingStepState({ placedCount: 0, hasAimed: false });
                setIsPenMode(false);
              }}
            />
          )}

        {/* Slide-Up Bottom Sheet ("Gambar") — Clean TradingView-style Tool Selector */}
        <AnimatePresence>
          {isPenToolbarOpen && (
            <DrawingToolsBottomModal
              isOpen={isPenToolbarOpen}
              onClose={() => setIsPenToolbarOpen(false)}
              isDarkTheme={isDarkTheme}
              isPenMode={isPenMode}
              activeToolId={activeDrawingToolId}
              showFavoritesOnChart={showFavoritesOnChart}
              onToggleShowFavoritesOnChart={(next) => setShowFavoritesOnChart(next)}
              onFavoriteToolsChange={(ids) => setFavoriteToolIds(ids)}
              onSelectTool={(tool: DrawingToolItem) => {
                penPlacedPointsRef.current = [];
                lastPolyTapRef.current = null;
                currentPenStrokeRef.current = null;
                snapIndicatorRef.current = null;
                activeCrosshairRef.current = null;
                hasAimedPointRef.current = false;
                setDrawingStepState({ placedCount: 0, hasAimed: false });
                setSelectedStrokeId(null);
                setActiveDrawingToolId(tool.id);
                onActiveDrawingToolChange?.(tool.id);
                setPenDrawType(tool.baseType);
                if (tool.id === 'arrow' || tool.id === 'arrow_marker') {
                  setPenArrowEnabled(true);
                }
                setIsPenMode(true);
              }}
              onDisablePenMode={() => {
                penPlacedPointsRef.current = [];
                lastPolyTapRef.current = null;
                currentPenStrokeRef.current = null;
                snapIndicatorRef.current = null;
                activeCrosshairRef.current = null;
                hasAimedPointRef.current = false;
                setDrawingStepState({ placedCount: 0, hasAimed: false });
                setIsPenMode(false);
                setIsPenToolbarOpen(false);
              }}
            />
          )}
        </AnimatePresence>

        {/* Inline light Annotation Text Input Prompt (No window.prompt) */}
        {pendingTextAnnotation && (
          <div
            onClick={() => setPendingTextAnnotation(null)}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed inset-0 z-[110] flex items-center justify-center bg-[#131722]/55 px-4 select-none"
          >
            <form
              onClick={(e) => e.stopPropagation()}
              onSubmit={(e) => {
                e.preventDefault();
                const finalStroke: PenStroke = {
                  ...pendingTextAnnotation.stroke,
                  labelText: pendingTextAnnotation.text.trim() || 'Catatan',
                };
                const beforeStrokes = cloneStrokes(penStrokesRef.current);
                const nextStrokes = [...penStrokesRef.current, finalStroke];
                penStrokesRef.current = nextStrokes;
                setPenStrokes(nextStrokes);
                persistPenStrokes(nextStrokes);
                const toolLabel = getDrawingToolLabel(finalStroke.toolId, finalStroke.type);
                recordChartHistory({
                  kind: 'strokes',
                  label: `Tambah ${toolLabel}`,
                  originalLabel: `Create ${toolLabel}`,
                  beforeStrokes,
                  afterStrokes: cloneStrokes(nextStrokes),
                });
                setPendingTextAnnotation(null);
                if (!stayInDrawingModeRef.current) {
                  setDrawingToolbarVisible(true);
                  setSelectedStrokeId(finalStroke.id);
                }
                renderPenCanvas();
              }}
              className="w-full max-w-sm fintech-sheet rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="text-[9.5px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block">
                    ANOTASI CHART
                  </span>
                  <h3 className="text-sm font-black text-[#131722] dark:text-[#e5e5e5]">
                    {getDrawingToolLabel(pendingTextAnnotation.stroke.toolId, pendingTextAnnotation.stroke.type)}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingTextAnnotation(null)}
                  className="w-7 h-7 rounded-lg flex items-center justify-center bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] text-[#737373] hover:text-[#ea580c] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <input
                type="text"
                autoFocus
                value={pendingTextAnnotation.text}
                onChange={(e) =>
                  setPendingTextAnnotation((prev) => (prev ? { ...prev, text: e.target.value } : null))
                }
                placeholder={pendingTextAnnotation.placeholder}
                className="w-full px-3 py-2 rounded-xl bg-[#f5f5f5] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] focus:border-[#ea580c] text-xs font-medium text-[#131722] dark:text-[#e5e5e5] focus:outline-none"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingTextAnnotation(null)}
                  className="px-3 py-1.5 rounded-lg border border-[#e5e5e5] dark:border-[#2a2e39] bg-[#f0f0f0] dark:bg-[#2a2e39] text-xs font-bold text-[#737373] dark:text-[#8a8a8a] cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer active:scale-95 transition-all ${BTN_PRIMARY_FINTECH}`}
                >
                  Pasang
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Pen button is integrated into BottomBar next to Timeframe and Backtest */}

        {/* Economic Calendar Event Markers along bottom timeline */}
        {onSelectChartEconomicEvents &&
          economicEvents.length > 0 &&
          chartSettings.showEconomicEvents !== false && (
            <ChartEconomicMarkersOverlay
              chartRef={chartRef}
              containerRef={containerRef}
              candles={candles}
              sanitizedCandlesRef={sanitizedCandlesRef}
              chartVersion={chartVersion}
              recomputeRef={economicMarkersRecomputeRef}
              granularity={granularity}
              priceScaleWidth={priceScaleWidth}
              symbolInfo={symbolInfo}
              events={economicEvents}
              impactFilter={calendarImpactFilter}
              isDarkTheme={isDarkTheme}
              isHidden={isCutMode || isPenToolbarOpen || Boolean(pendingTextAnnotation) || isPaused}
              selectedMarkerKey={selectedChartEventMarkerKey}
              showVerticalLine={chartSettings.showEconomicEventLines !== false}
              verticalLineStyle={chartSettings.economicEventLineStyle || 'dotted'}
              verticalLineColor={chartSettings.economicEventLineColor || '#ea580c'}
              bottomOffset={bottomOverlayInset}
              onSelectCluster={onSelectChartEconomicEvents}
            />
          )}

        {/* Floating Time Axis Strip aligned beside A/L above BottomBar while candles pass underneath */}
        {bottomOverlayInset > 0 && (
          <FloatingTimeAxisOverlay
            chartRef={chartRef}
            containerRef={containerRef}
            sanitizedCandlesRef={sanitizedCandlesRef}
            candlesLength={candles.length}
            granularity={granularity}
            timezone={chartSettings.timezone || 'Asia/Jakarta'}
            priceScaleWidth={priceScaleWidth}
            bottomOffset={bottomOverlayInset}
            isDarkTheme={isDarkTheme}
            chartVersion={chartVersion}
            getTimeScaleAffine={getTimeScaleAffine}
            syncCrosshairRef={syncFloatingCrosshairRef}
          />
        )}

        {/* Tombol Panah (Scroll to Real-time) - Di kanan menyentuh batas & di atas bulat bergerak menu, HANYA muncul saat scroll ke histori lampau, hilang saat sudah di depan */}
        {showScrollToRealtime && (
          <button
            type="button"
            id="btn_scroll_to_realtime"
            onClick={(e) => {
              e.stopPropagation();
              handleScrollToRealtime();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            title="Kembali ke candle terkini (Scroll to Real-time)"
            aria-label="Kembali ke candle terkini"
            style={{
              right: `calc(${priceScaleWidth}px + 6px)`,
              bottom: `${(bottomOverlayInset > 0 ? bottomOverlayInset : 0) + (isCutMode ? 92 : 36)}px`,
            }}
            className={`absolute z-35 h-[30px] w-[30px] sm:h-[32px] sm:w-[32px] rounded-xl flex items-center justify-center cursor-pointer active:scale-90 transition-all select-none pointer-events-auto group ${BTN_PRIMARY_FINTECH}`}
          >
            <ChevronRight className="w-4 h-4 stroke-[1] transition-transform group-hover:translate-x-0.5" />
          </button>
        )}

        {/* Focused Auto Signal Chart Info Strip */}
        {doesFocusedSignalMatchSymbol(focusedAutoSignal, symbolInfo) && focusedAutoSignal && (
          <div
            id="chart_focused_autosignal_strip"
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              bottom: `${bottomOverlayInset > 0 ? bottomOverlayInset + 36 : 36}px`,
            }}
            className={`absolute left-2.5 z-35 max-w-[calc(100%-96px)] flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] font-mono-num select-none pointer-events-auto ${
              isDarkTheme
                ? 'bg-[#1e222d]/95 border-[#2a2e39] text-[#e5e5e5]'
                : 'bg-[#ffffff]/95 border-[#e5e5e5] text-[#131722]'
            }`}
          >
            <span
              className={`font-extrabold ${
                focusedAutoSignal.side === 'BUY'
                  ? 'text-[#089981] dark:text-[#34d399]'
                  : 'text-[#f23645] dark:text-[#fb7185]'
              }`}
            >
              {focusedAutoSignal.side}
            </span>
            {focusedAutoSignal.primaryIndicator && (
              <span className="px-1.5 py-0.5 rounded bg-[#f59e0b]/15 text-[#d97706] dark:text-[#fbbf24] font-bold text-[10px] leading-none shrink-0 uppercase">
                {focusedAutoSignal.primaryIndicator}
              </span>
            )}
            <span className="text-[#737373] dark:text-[#8a8a8a] truncate">
              {focusedAutoSignal.timeframeLabel} · TP 1:1–1:3 · {focusedAutoSignal.status}
            </span>
            {onClearFocusedAutoSignal && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onClearFocusedAutoSignal();
                }}
                title="Tutup Overlay Sinyal"
                aria-label="Tutup Overlay Sinyal"
                className="p-0.5 rounded hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] text-[#737373] dark:text-[#8a8a8a] cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {/* Tombol A (Auto) dan L (Log) - Di bawah kolom harga sebelah kanan tanpa bingkai */}
        <div
          id="chart_price_scale_al_buttons"
          style={{
            width: `${priceScaleWidth}px`,
            bottom: `${bottomOverlayInset}px`,
            backgroundColor: isDarkTheme
              ? (chartSettings.backgroundColor || (chartSettings.theme === 'black' ? '#000000' : '#131722'))
              : (!chartSettings.backgroundColor ||
                ['#f5f5f5', '#f5f5f5', '#f0f0f0'].includes(chartSettings.backgroundColor.toLowerCase())
                  ? '#ffffff'
                  : chartSettings.backgroundColor),
          }}
          className="absolute right-0 z-35 h-[26px] flex items-stretch p-[2px] gap-[2px] select-none pointer-events-auto"
        >
          {/* Tombol A - Auto Scale */}
          <button
            type="button"
            id="btn_chart_scale_auto"
            onClick={(e) => {
              e.stopPropagation();
              handleToggleAutoScale();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            title={isAutoScale ? "Auto-scale Aktif (Klik untuk nonaktifkan)" : "Aktifkan Auto-scale (A)"}
            aria-label="Toggle Auto-scale"
            aria-pressed={isAutoScale}
            className={`flex-1 flex items-center justify-center rounded-md border font-mono-num font-extrabold text-[11px] sm:text-[11.5px] leading-none cursor-pointer active:scale-95 transition-all outline-none ${
              isAutoScale
                ? BTN_ACTIVE_FINTECH
                : isDarkTheme
                ? 'border-transparent text-[#8a8a8a] hover:text-[#e5e5e5] hover:bg-[#2a2e39]/80'
                : 'border-transparent text-[#525252] hover:text-[#131722] hover:bg-[#f0f0f0]/80'
            }`}
          >
            A
          </button>

          {/* Tombol L - Log Scale */}
          <button
            type="button"
            id="btn_chart_scale_log"
            onClick={(e) => {
              e.stopPropagation();
              handleToggleLogScale();
            }}
            onPointerDown={(e) => e.stopPropagation()}
            title={isLogScale ? "Logarithmic Scale Aktif (Klik untuk nonaktifkan)" : "Aktifkan Logarithmic Scale (L)"}
            aria-label="Toggle Logarithmic Scale"
            aria-pressed={isLogScale}
            className={`flex-1 flex items-center justify-center rounded-md border font-mono-num font-extrabold text-[11px] sm:text-[11.5px] leading-none cursor-pointer active:scale-95 transition-all outline-none ${
              isLogScale
                ? BTN_ACTIVE_FINTECH
                : isDarkTheme
                ? 'border-transparent text-[#8a8a8a] hover:text-[#e5e5e5] hover:bg-[#2a2e39]/80'
                : 'border-transparent text-[#525252] hover:text-[#131722] hover:bg-[#f0f0f0]/80'
            }`}
          >
            L
          </button>
        </div>
      </div>
    );
  }
);

MasterFxChart.displayName = 'MasterFxChart';
