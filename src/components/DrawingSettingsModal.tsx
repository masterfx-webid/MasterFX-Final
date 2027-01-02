import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  Lock,
  Pencil,
  RotateCcw,
  Settings,
  Unlock,
  X,
} from 'lucide-react';
import { ColorPickerButton } from './ColorPickerButton';
import { BTN_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import {
  getDrawingToolLabel,
  PenFibConfig,
  PenFibLevel,
} from './DrawingToolsBottomModal';
import {
  DrawingTemplateMenuContent,
  SaveDrawingTemplateModal,
  TemplateGridPlusIcon,
} from './DrawingTemplateMenu';
import type {
  AnnotationConfig,
  ChannelConfig,
  DrawingStatsItemsConfig,
  DrawingTemplateItem,
  DrawingVisibilityConfig,
  EnginePenPoint,
  EnginePenStroke,
  FibGeoShapeConfig,
  FibSpeedFanConfig,
  FibSpiralConfig,
  FibTimeConfig,
  ForecastConfig,
  GannBoxConfig,
  GannFanConfig,
  GannSquareConfig,
  GhostFeedConfig,
  HarmonicPatternConfig,
  ElliottWaveConfig,
  ElliottWaveDegree,
  PenLineStyle,
  PitchforkConfig,
  PitchforkStyleType,
  PositionStatsItemsConfig,
  PositionToolConfig,
  RangeToolConfig,
  RegressionSource,
  RegressionTrendConfig,
  SectorConfig,
  SimpleColorLevel,
  StyledRatioLevel,
  AnchoredVwapConfig,
  BarsPatternConfig,
  BarsPatternMode,
  VolumeProfileConfig,
} from '../utils/drawingToolsEngine';
import {
  ANNOTATION_TOOL_IDS,
  applyDrawingTemplateToStroke,
  clearLastToolStyle,
  DEFAULT_DRAWING_VISIBILITY,
  DEFAULT_ENGINE_FIB_CONFIG,
  deleteDrawingTemplate,
  getToolPointSpec,
  isStrokeStyleAtDefault,
  loadDrawingTemplates,
  normalizeAnchoredVwapConfig,
  normalizeAnnotationConfig,
  normalizeBarsPatternConfig,
  normalizeChannelConfig,
  normalizeElliottWaveConfig,
  normalizeFibConfig,
  normalizeFibGeoShapeConfig,
  normalizeFibSpeedFanConfig,
  normalizeFibSpiralConfig,
  normalizeFibTimeConfig,
  normalizeForecastConfig,
  normalizeGannBoxConfig,
  normalizeGannFanConfig,
  normalizeGannSquareConfig,
  normalizeGhostFeedConfig,
  normalizeHarmonicPatternConfig,
  normalizePitchforkConfig,
  normalizePositionToolConfig,
  normalizeRangeToolConfig,
  normalizeRegressionConfig,
  normalizeSectorConfig,
  normalizeVolumeProfileConfig,
  resetStrokeStyleToDefault,
  resolveStrokeStatsItems,
  saveDrawingTemplate,
  saveLastToolStyle,
} from '../utils/drawingToolsEngine';

export const DEFAULT_FIB_LEVELS_RESET: PenFibConfig = DEFAULT_ENGINE_FIB_CONFIG;

export type DrawingSettingsTab = 'inputs' | 'style' | 'text' | 'coordinates' | 'visibility';

interface DrawingSettingsModalProps {
  stroke: EnginePenStroke;
  isDarkTheme: boolean;
  decimals: number;
  granularity?: number;
  candles?: Array<{ time: number }>;
  initialTab?: DrawingSettingsTab;
  onClose: () => void;
  onUpdateStroke: (updated: EnginePenStroke) => void;
  onDuplicateStroke?: (stroke: EnginePenStroke) => void;
  onDeleteStroke?: (id: string) => void;
}

const FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32];

interface CustomDropdownOption {
  value: string;
  label: string;
}

const STATS_ITEM_OPTIONS: Array<{ key: keyof DrawingStatsItemsConfig; label: string }> = [
  { key: 'priceRange', label: 'Rentang Harga' },
  { key: 'percentChange', label: 'Perubahan persentase' },
  { key: 'pipsChange', label: 'Perubahan pips' },
  { key: 'barsRange', label: 'Rentang bar' },
  { key: 'dateTimeRange', label: 'Rentang tanggal/waktu' },
  { key: 'volume', label: 'Volume' },
  { key: 'distance', label: 'Jarak' },
  { key: 'angle', label: 'Sudut' },
];

const POSITION_STATS_ITEM_OPTIONS: Array<{ key: keyof PositionStatsItemsConfig; label: string }> = [
  { key: 'tpPriceOffset', label: 'Offset harga TP' },
  { key: 'tpPercentOffset', label: 'Offset persen TP' },
  { key: 'tpTickOffset', label: 'Offset tick TP' },
  { key: 'tpAmount', label: 'Jumlah TP' },
  { key: 'tpPl', label: 'PL TP' },
  { key: 'openClosePl', label: 'PL pembukaan/penutupan' },
  { key: 'quantity', label: 'Kuantitas' },
  { key: 'riskRewardRatio', label: 'Rasio risk/reward' },
  { key: 'slPriceOffset', label: 'Offset harga SL' },
  { key: 'slPercentOffset', label: 'Offset persen SL' },
  { key: 'slTickOffset', label: 'Offset tick SL' },
  { key: 'slAmount', label: 'Jumlah SL' },
  { key: 'slPl', label: 'PL SL' },
];

const TvCheckbox: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  isDarkTheme: boolean;
  className?: string;
}> = ({ checked, onChange, label, isDarkTheme, className = '' }) => (
  <label className={`inline-flex items-center gap-3 cursor-pointer select-none ${className}`}>
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={`w-[18px] h-[18px] rounded-md border-[1.5px] flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
        checked
          ? isDarkTheme
            ? 'bg-[#d4d4d4]/18 border-[#d4d4d4]/28 text-[#fb923c]'
            : 'bg-[#f0f0f0]/92 border-[#d4d4d4] text-[#ea580c]'
          : isDarkTheme
            ? 'bg-transparent border-[#363a45] hover:border-[#8a8a8a]'
            : 'bg-transparent border-[#e5e5e5] hover:border-[#737373]'
      }`}
    >
      {checked && <Check className="w-3.5 h-3.5 stroke-[1]" />}
    </button>
    <span className="text-[14px] font-normal leading-snug">{label}</span>
  </label>
);

const ThemedDropdown: React.FC<{
  value: string;
  options: CustomDropdownOption[];
  onChange: (val: string) => void;
  isDarkTheme: boolean;
  className?: string;
  align?: 'left' | 'right';
}> = ({ value, options, onChange, isDarkTheme, className = 'w-[180px]', align = 'right' }) => {
  const [open, setOpen] = useState(false);
  const [openUp, setOpenUp] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const currentLabel = options.find((o) => o.value === value)?.label ?? value;

  return (
    <div ref={wrapRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => {
          if (!open && wrapRef.current) {
            const rect = wrapRef.current.getBoundingClientRect();
            setOpenUp(window.innerHeight - rect.bottom < 220);
          }
          setOpen((p) => !p);
        }}
        className={`w-full h-10 px-2 sm:px-3 rounded-lg border flex items-center justify-between gap-1 sm:gap-2 text-[13.5px] sm:text-[14px] font-normal cursor-pointer transition-colors ${
          isDarkTheme
            ? 'bg-[#2a2e39] border-[#363a45] text-[#e5e5e5] hover:border-[#737373]'
            : 'bg-[#ffffff] border-[#e5e5e5] text-[#131722] hover:border-[#737373]'
        } ${open ? (isDarkTheme ? 'border-[#ea580c]' : 'border-[#ea580c]') : ''}`}
      >
        <span className="truncate">{currentLabel}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-[#737373] dark:text-[#8a8a8a] transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          className={`absolute ${openUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5'} ${
            align === 'right' ? 'right-0' : 'left-0'
          } min-w-full w-max max-w-[270px] z-[230] rounded-xl fintech-popover max-h-60 overflow-y-auto p-1 ${
            isDarkTheme
              ? 'text-[#e5e5e5]'
              : 'text-[#131722]'
          }`}
        >
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full px-3 py-2 rounded-lg flex items-center justify-between gap-3 text-[14px] text-left cursor-pointer transition-colors whitespace-nowrap ${
                  active
                    ? isDarkTheme
                      ? 'bg-[#d4d4d4]/16 text-[#fb923c] font-semibold'
                      : 'bg-[#f0f0f0]/92 text-[#ea580c] font-semibold'
                    : isDarkTheme
                      ? 'hover:bg-[#2a2e39]'
                      : 'hover:bg-[#f0f0f0]'
                }`}
              >
                <span>{opt.label}</span>
                {active && <Check className="w-4 h-4 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

function formatUnixToLocalInput(ts?: number | null): string {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return '';
  const d = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function parseLocalInputToUnix(val: string): number | null {
  if (!val) return null;
  const ms = Date.parse(val);
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 1000);
}

const EndpointToggleIcon: React.FC<{
  side: 'left' | 'right';
  isArrow: boolean;
}> = ({ side, isArrow }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="w-5 h-5"
  >
    {side === 'left' ? (
      isArrow ? (
        <>
          <line x1="5" y1="12" x2="20" y2="12" />
          <polyline points="10 7 4.5 12 10 17" />
        </>
      ) : (
        <>
          <circle cx="7" cy="12" r="2.2" />
          <line x1="9.5" y1="12" x2="20" y2="12" />
        </>
      )
    ) : isArrow ? (
      <>
        <line x1="4" y1="12" x2="19" y2="12" />
        <polyline points="14 7 19.5 12 14 17" />
      </>
    ) : (
      <>
        <line x1="4" y1="12" x2="14.5" y2="12" />
        <circle cx="17" cy="12" r="2.2" />
      </>
    )}
  </svg>
);

export const DrawingSettingsModal: React.FC<DrawingSettingsModalProps> = ({
  stroke,
  isDarkTheme,
  decimals,
  granularity = 60,
  candles = [],
  initialTab = 'style' as DrawingSettingsTab,
  onClose,
  onUpdateStroke,
}) => {
  const resolveValidTab = (
    requested: DrawingSettingsTab | string,
    targetSpec: ReturnType<typeof getToolPointSpec>,
    toolIdStr: string
  ): DrawingSettingsTab => {
    const hasInputs = Boolean(targetSpec.supportsInputs);
    const hasStyle = targetSpec.supportsStyle !== false && toolIdStr !== 'image_stamp';
    const hasText = Boolean(targetSpec.supportsText) && !targetSpec.supportsFib;
    const hasCoords = targetSpec.supportsCoordinates !== false;
    if (requested === 'inputs' && hasInputs) return 'inputs';
    if (requested === 'style' && hasStyle) return 'style';
    if (requested === 'text' && hasText) return 'text';
    if (requested === 'coordinates' && hasCoords) return 'coordinates';
    if (requested === 'visibility') return 'visibility';
    if (hasInputs) return 'inputs';
    if (hasStyle) return 'style';
    if (hasText) return 'text';
    if (hasCoords) return 'coordinates';
    return 'visibility';
  };

  const [activeTab, setActiveTab] = useState<DrawingSettingsTab>(() => {
    const initialSpec = getToolPointSpec(stroke.toolId, stroke.type);
    return resolveValidTab(initialTab, initialSpec, stroke.toolId || '');
  });
  const [draft, setDraft] = useState<EnginePenStroke>(() => JSON.parse(JSON.stringify(stroke)));
  const initialSnapshotRef = useRef<EnginePenStroke>(JSON.parse(JSON.stringify(stroke)));
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const fibTextInputRef = useRef<HTMLInputElement | null>(null);
  const imageFileInputRef = useRef<HTMLInputElement | null>(null);

  const [showStatsSheet, setShowStatsSheet] = useState(false);
  const [activeSubPopover, setActiveSubPopover] = useState<string>('none');
  const [showTemplatePopover, setShowTemplatePopover] = useState(false);
  const [showSaveTemplateModal, setShowSaveTemplateModal] = useState(false);
  const [imageUploadError, setImageUploadError] = useState<string | null>(null);
  const [templates, setTemplates] = useState<DrawingTemplateItem[]>(() =>
    loadDrawingTemplates(stroke.toolId, stroke.type)
  );

  useEffect(() => {
    const snap: EnginePenStroke = JSON.parse(JSON.stringify(stroke));
    initialSnapshotRef.current = snap;
    setDraft(snap);
    const snapSpec = getToolPointSpec(stroke.toolId, stroke.type);
    setActiveTab(resolveValidTab(initialTab, snapSpec, stroke.toolId || ''));
    setShowStatsSheet(false);
    setActiveSubPopover('none');
    setShowTemplatePopover(false);
    setShowSaveTemplateModal(false);
    setImageUploadError(null);
    setTemplates(loadDrawingTemplates(stroke.toolId, stroke.type));
  }, [stroke.id]);

  useEffect(() => {
    if (stroke.toolId === 'image_stamp') {
      setDraft((prev) => ({
        ...prev,
        points: JSON.parse(JSON.stringify(stroke.points)),
      }));
    }
  }, [stroke.points, stroke.toolId]);

  useEffect(() => {
    if (showTemplatePopover || showSaveTemplateModal) {
      setTemplates(loadDrawingTemplates(draft.toolId, draft.type));
    }
  }, [showTemplatePopover, showSaveTemplateModal, draft.toolId, draft.type]);

  const spec = getToolPointSpec(draft.toolId, draft.type);
  const tid = draft.toolId || '';
  const isStandardFibTool =
    tid === 'fib_retracement' ||
    tid === 'fib_extension' ||
    tid === 'fib_channel' ||
    (!tid && draft.type === 'fib');
  const isFibChannelTool = tid === 'fib_channel';
  const isFibTimeTool = tid === 'fib_timezone' || tid === 'fib_trend_time';
  const isFibSpeedFanTool = tid === 'fib_speed_fan';
  const isFibGeoShapeTool = tid === 'fib_circles' || tid === 'fib_arcs' || tid === 'fib_wedge';
  const isFibSpiralTool = tid === 'fib_spiral';
  const isPitchfanTool = tid === 'pitchfan';
  const isGannBoxTool = tid === 'gann_box';
  const isGannSquareTool = tid === 'gann_square' || tid === 'gann_square_fixed';
  const isGannFanTool = tid === 'gann_fan';
  const isFibTool =
    isStandardFibTool ||
    isFibTimeTool ||
    isFibSpeedFanTool ||
    isFibGeoShapeTool ||
    isFibSpiralTool;
  const hasInlineFibText = tid === 'fib_retracement' || tid === 'fib_extension' || (!tid && draft.type === 'fib');
  const isParallelChannelTool = tid === 'parallel_channel';
  const isDisjointOrFlatTool = tid === 'disjoint_channel' || tid === 'flat_top_bottom';
  const isRegressionTool = tid === 'regression_trend';
  const isPitchforkTool = [
    'pitchfork',
    'schiff_pitchfork',
    'modified_schiff_pitchfork',
    'inside_pitchfork',
    'pitchfan',
  ].includes(tid);
  const isHarmonicPatternTool = [
    'xabcd',
    'cypher',
    'head_shoulders',
    'abcd',
    'triangle_pattern',
    'three_drives',
  ].includes(tid);
  const isElliottWaveTool = [
    'elliott_impulse',
    'elliott_correction',
    'elliott_triangle',
    'elliott_double_combo',
    'elliott_triple_combo',
  ].includes(tid);
  const isCycleSimpleTool = tid === 'sine_line' || tid === 'cyclic_lines';
  const isTimeCyclesTool = tid === 'time_cycles';
  const isPositionTool = tid === 'long_position' || tid === 'short_position';
  const isForecastTool = tid === 'forecast';
  const isBarsPatternTool = tid === 'bars_pattern';
  const isGhostFeedTool = tid === 'ghost_feed';
  const isSectorTool = tid === 'projection';
  const isAnchoredVwapTool = tid === 'anchored_vwap';
  const isVolumeProfileTool = tid === 'fixed_range_vp' || tid === 'anchored_vp';
  const isRangeTool = tid === 'price_range' || tid === 'date_range' || tid === 'date_price_range';
  const isAnnotationTool = ANNOTATION_TOOL_IDS.has(tid);
  const isTextAnnotationTool = tid === 'text' || tid === 'anchored_text';
  const isNoteTool = tid === 'note';
  const isPriceNoteTool = tid === 'price_note';
  const isPriceLabelTool = tid === 'price_label';
  const isPinTool = tid === 'pin';
  const isTableTool = tid === 'table';
  const isCalloutTool = tid === 'callout';
  const isCommentTool = tid === 'comment';
  const isSignpostTool = tid === 'signpost';
  const isFlagTool = tid === 'flag';
  const isImageTool = tid === 'image_stamp';
  const supportsStyleTab = spec.supportsStyle !== false && !isImageTool;
  const supportsTextTab = Boolean(spec.supportsText) && !isFibTool;
  const supportsInputsTab = Boolean(spec.supportsInputs);
  const supportsCoordsTab = spec.supportsCoordinates !== false;
  const toolLabel = getDrawingToolLabel(draft.toolId, draft.type);
  const fibCfg: PenFibConfig = useMemo(() => normalizeFibConfig(draft.fibConfig), [draft.fibConfig]);
  const fibTimeCfg: FibTimeConfig = useMemo(
    () => normalizeFibTimeConfig(draft.fibTimeConfig, draft.toolId),
    [draft.fibTimeConfig, draft.toolId]
  );
  const fibSpeedFanCfg: FibSpeedFanConfig = useMemo(
    () => normalizeFibSpeedFanConfig(draft.fibSpeedFanConfig),
    [draft.fibSpeedFanConfig]
  );
  const fibGeoShapeCfg: FibGeoShapeConfig = useMemo(
    () => normalizeFibGeoShapeConfig(draft.fibGeoShapeConfig, draft.toolId),
    [draft.fibGeoShapeConfig, draft.toolId]
  );
  const fibSpiralCfg: FibSpiralConfig = useMemo(
    () => normalizeFibSpiralConfig(draft.fibSpiralConfig),
    [draft.fibSpiralConfig]
  );
  const gannBoxCfg: GannBoxConfig = useMemo(
    () => normalizeGannBoxConfig(draft.gannBoxConfig),
    [draft.gannBoxConfig]
  );
  const gannSquareCfg: GannSquareConfig = useMemo(
    () => normalizeGannSquareConfig(draft.gannSquareConfig),
    [draft.gannSquareConfig]
  );
  const gannFanCfg: GannFanConfig = useMemo(
    () => normalizeGannFanConfig(draft.gannFanConfig),
    [draft.gannFanConfig]
  );
  const patternCfg: HarmonicPatternConfig = useMemo(
    () => normalizeHarmonicPatternConfig(draft.patternConfig, draft.toolId),
    [draft.patternConfig, draft.toolId]
  );
  const elliottCfg: ElliottWaveConfig = useMemo(
    () => normalizeElliottWaveConfig(draft.elliottConfig),
    [draft.elliottConfig]
  );
  const positionCfg: PositionToolConfig = useMemo(
    () => normalizePositionToolConfig(draft.positionConfig),
    [draft.positionConfig]
  );
  const forecastCfg: ForecastConfig = useMemo(
    () => normalizeForecastConfig(draft.forecastConfig),
    [draft.forecastConfig]
  );
  const barsPatternCfg: BarsPatternConfig = useMemo(
    () => normalizeBarsPatternConfig(draft.barsPatternConfig),
    [draft.barsPatternConfig]
  );
  const ghostFeedCfg: GhostFeedConfig = useMemo(
    () => normalizeGhostFeedConfig(draft.ghostFeedConfig),
    [draft.ghostFeedConfig]
  );
  const sectorCfg: SectorConfig = useMemo(
    () => normalizeSectorConfig(draft.sectorConfig),
    [draft.sectorConfig]
  );
  const anchoredVwapCfg: AnchoredVwapConfig = useMemo(
    () => normalizeAnchoredVwapConfig(draft.anchoredVwapConfig),
    [draft.anchoredVwapConfig]
  );
  const vpCfg: VolumeProfileConfig = useMemo(
    () => normalizeVolumeProfileConfig(draft.volumeProfileConfig, draft.toolId),
    [draft.volumeProfileConfig, draft.toolId]
  );
  const rangeCfg: RangeToolConfig = useMemo(
    () => normalizeRangeToolConfig(draft.rangeConfig),
    [draft.rangeConfig]
  );
  const channelCfg: ChannelConfig = useMemo(
    () => normalizeChannelConfig(draft.channelConfig),
    [draft.channelConfig]
  );
  const regressionCfg: RegressionTrendConfig = useMemo(
    () => normalizeRegressionConfig(draft.regressionConfig),
    [draft.regressionConfig]
  );
  const pitchforkCfg: PitchforkConfig = useMemo(
    () => normalizePitchforkConfig(draft.pitchforkConfig, draft.toolId),
    [draft.pitchforkConfig, draft.toolId]
  );
  const annCfg: AnnotationConfig = useMemo(
    () => normalizeAnnotationConfig(draft.annotationConfig, draft.toolId),
    [draft.annotationConfig, draft.toolId]
  );

  const commitDraft = (next: EnginePenStroke) => {
    setDraft(next);
    onUpdateStroke(next);
  };

  const updateFibConfig = (patch: Partial<PenFibConfig>, strokePatch?: Partial<EnginePenStroke>) => {
    commitDraft({
      ...draft,
      ...(strokePatch || {}),
      fibConfig: { ...fibCfg, ...patch },
    });
  };

  const updateFibTimeConfig = (
    patch: Partial<FibTimeConfig>,
    strokePatch?: Partial<EnginePenStroke>
  ) => {
    commitDraft({
      ...draft,
      ...(strokePatch || {}),
      fibTimeConfig: { ...fibTimeCfg, ...patch },
    });
  };

  const updateFibSpeedFanConfig = (patch: Partial<FibSpeedFanConfig>) => {
    commitDraft({
      ...draft,
      fibSpeedFanConfig: { ...fibSpeedFanCfg, ...patch },
    });
  };

  const updateFibGeoShapeConfig = (patch: Partial<FibGeoShapeConfig>) => {
    commitDraft({
      ...draft,
      fibGeoShapeConfig: { ...fibGeoShapeCfg, ...patch },
    });
  };

  const updateFibSpiralConfig = (
    patch: Partial<FibSpiralConfig>,
    strokePatch?: Partial<EnginePenStroke>
  ) => {
    commitDraft({
      ...draft,
      ...(strokePatch || {}),
      fibSpiralConfig: { ...fibSpiralCfg, ...patch },
    });
  };

  const updateGannBoxConfig = (patch: Partial<GannBoxConfig>) => {
    commitDraft({
      ...draft,
      gannBoxConfig: { ...gannBoxCfg, ...patch },
    });
  };

  const updateGannSquareConfig = (patch: Partial<GannSquareConfig>) => {
    commitDraft({
      ...draft,
      gannSquareConfig: { ...gannSquareCfg, ...patch },
    });
  };

  const updateGannFanConfig = (patch: Partial<GannFanConfig>) => {
    commitDraft({
      ...draft,
      gannFanConfig: { ...gannFanCfg, ...patch },
    });
  };

  const updatePatternConfig = (patch: Partial<HarmonicPatternConfig>) => {
    commitDraft({
      ...draft,
      patternConfig: { ...patternCfg, ...patch },
    });
  };

  const updateElliottConfig = (
    patch: Partial<ElliottWaveConfig>,
    strokePatch?: Partial<EnginePenStroke>
  ) => {
    commitDraft({
      ...draft,
      ...(strokePatch || {}),
      elliottConfig: { ...elliottCfg, ...patch },
    });
  };

  const updateChannelConfig = (
    patch: Partial<ChannelConfig>,
    strokePatch?: Partial<EnginePenStroke>
  ) => {
    commitDraft({
      ...draft,
      ...(strokePatch || {}),
      channelConfig: { ...channelCfg, ...patch },
    });
  };

  const updateRegressionConfig = (
    patch: Partial<RegressionTrendConfig>,
    strokePatch?: Partial<EnginePenStroke>
  ) => {
    commitDraft({
      ...draft,
      ...(strokePatch || {}),
      regressionConfig: { ...regressionCfg, ...patch },
    });
  };

  const updatePitchforkConfig = (
    patch: Partial<PitchforkConfig>,
    strokePatch?: Partial<EnginePenStroke>
  ) => {
    commitDraft({
      ...draft,
      ...(strokePatch || {}),
      pitchforkConfig: { ...pitchforkCfg, ...patch },
    });
  };

  const updatePositionConfig = (
    patch: Partial<PositionToolConfig>,
    strokePatch?: Partial<EnginePenStroke>
  ) => {
    commitDraft({
      ...draft,
      ...(strokePatch || {}),
      positionConfig: { ...positionCfg, ...patch },
    });
  };

  const updateForecastConfig = (
    patch: Partial<ForecastConfig>,
    strokePatch?: Partial<EnginePenStroke>
  ) => {
    commitDraft({
      ...draft,
      ...(strokePatch || {}),
      forecastConfig: { ...forecastCfg, ...patch },
    });
  };

  const updateBarsPatternConfig = (
    patch: Partial<BarsPatternConfig>,
    strokePatch?: Partial<EnginePenStroke>
  ) => {
    commitDraft({
      ...draft,
      ...(strokePatch || {}),
      barsPatternConfig: { ...barsPatternCfg, ...patch },
    });
  };

  const updateGhostFeedConfig = (patch: Partial<GhostFeedConfig>) => {
    commitDraft({
      ...draft,
      ghostFeedConfig: { ...ghostFeedCfg, ...patch },
    });
  };

  const updateSectorConfig = (
    patch: Partial<SectorConfig>,
    strokePatch?: Partial<EnginePenStroke>
  ) => {
    commitDraft({
      ...draft,
      ...(strokePatch || {}),
      sectorConfig: { ...sectorCfg, ...patch },
    });
  };

  const updateAnchoredVwapConfig = (patch: Partial<AnchoredVwapConfig>) => {
    commitDraft({
      ...draft,
      anchoredVwapConfig: { ...anchoredVwapCfg, ...patch },
    });
  };

  const updateVolumeProfileConfig = (patch: Partial<VolumeProfileConfig>) => {
    commitDraft({
      ...draft,
      volumeProfileConfig: { ...vpCfg, ...patch },
    });
  };

  const updateRangeConfig = (
    patch: Partial<RangeToolConfig>,
    strokePatch?: Partial<EnginePenStroke>
  ) => {
    commitDraft({
      ...draft,
      ...(strokePatch || {}),
      rangeConfig: { ...rangeCfg, ...patch },
    });
  };

  const updateAnnotationConfig = (
    patch: Partial<AnnotationConfig>,
    strokePatch?: Partial<EnginePenStroke>
  ) => {
    commitDraft({
      ...draft,
      ...(strokePatch || {}),
      annotationConfig: { ...annCfg, ...patch },
    });
  };

  const vis: DrawingVisibilityConfig = useMemo(
    () => ({ ...DEFAULT_DRAWING_VISIBILITY, ...(draft.visibility || {}) }),
    [draft.visibility]
  );

  const handleCancel = () => {
    onUpdateStroke(initialSnapshotRef.current);
    onClose();
  };

  const handleConfirm = () => {
    if (isStrokeStyleAtDefault(draft)) {
      clearLastToolStyle(draft.toolId, draft.type);
    } else {
      saveLastToolStyle(draft);
    }
    onClose();
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showSaveTemplateModal) {
          return;
        }
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (showTemplatePopover) {
          setShowTemplatePopover(false);
          return;
        }
        if (showStatsSheet) {
          setShowStatsSheet(false);
          return;
        }
        onUpdateStroke(initialSnapshotRef.current);
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose, onUpdateStroke, showStatsSheet, showTemplatePopover, showSaveTemplateModal]);

  const updatePoint = (index: number, patch: Partial<EnginePenPoint>) => {
    const nextPoints = draft.points.map((p, i) =>
      i === index ? { ...p, ...patch, logical: null } : p
    );
    commitDraft({ ...draft, points: nextPoints });
  };

  const updateVisibility = (patch: Partial<DrawingVisibilityConfig>) => {
    commitDraft({
      ...draft,
      visibility: { ...vis, ...patch },
    });
  };

  const resolveBarIndexFromTime = (time?: number | null): number | '' => {
    if (typeof time !== 'number' || !Number.isFinite(time)) return '';
    if (!candles || candles.length === 0) return '';
    const firstT = candles[0].time;
    const lastT = candles[candles.length - 1].time;
    const gran = granularity > 0 ? granularity : 60;
    if (time <= firstT) {
      return Math.round((time - firstT) / gran);
    }
    if (time >= lastT) {
      return candles.length - 1 + Math.round((time - lastT) / gran);
    }
    let lo = 0;
    let hi = candles.length - 1;
    let best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (candles[mid].time <= time) {
        best = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    return best;
  };

  const resolveTimeFromBarIndex = (barIdx: number): number | null => {
    if (!Number.isFinite(barIdx)) return null;
    if (!candles || candles.length === 0) return null;
    const gran = granularity > 0 ? granularity : 60;
    const rounded = Math.round(barIdx);
    if (rounded < 0) {
      return candles[0].time + rounded * gran;
    }
    if (rounded >= candles.length) {
      return candles[candles.length - 1].time + (rounded - (candles.length - 1)) * gran;
    }
    return candles[rounded].time;
  };

  const isPosition = draft.toolId === 'long_position' || draft.toolId === 'short_position';
  const entryPx = typeof draft.points[0]?.price === 'number' ? draft.points[0].price : 0;
  const tpPx = typeof draft.tpPrice === 'number' ? draft.tpPrice : entryPx;
  const slPx = typeof draft.slPrice === 'number' ? draft.slPrice : entryPx;
  const risk = Math.abs(entryPx - slPx);
  const reward = Math.abs(tpPx - entryPx);
  const rrRatio = risk > 1e-8 ? (reward / risk).toFixed(2) : '—';

  const effExtendLeft =
    typeof draft.extendLeft === 'boolean' ? draft.extendLeft : draft.toolId === 'extended_line';
  const effExtendRight =
    typeof draft.extendRight === 'boolean'
      ? draft.extendRight
      : draft.toolId === 'ray' || draft.toolId === 'extended_line';

  const extendMode: 'none' | 'left' | 'right' | 'both' =
    effExtendLeft && effExtendRight
      ? 'both'
      : effExtendLeft
        ? 'left'
        : effExtendRight
          ? 'right'
          : 'none';

  const isRightArrowActive =
    typeof draft.rightArrow === 'boolean'
      ? draft.rightArrow
      : draft.type === 'arrow'
        ? draft.arrowHead !== false
        : Boolean(draft.arrowHead);

  const isLeftArrowActive = Boolean(draft.leftArrow);

  const isLineOrHorzTool =
    draft.type === 'line' || draft.type === 'arrow' || draft.type === 'horizontal';

  const visibleStatsOptions = useMemo(() => {
    if (tid === 'price_range') {
      return STATS_ITEM_OPTIONS.filter((o) =>
        ['priceRange', 'percentChange', 'pipsChange'].includes(o.key)
      );
    }
    if (tid === 'date_range') {
      return STATS_ITEM_OPTIONS.filter((o) =>
        ['barsRange', 'dateTimeRange', 'volume'].includes(o.key)
      );
    }
    if (tid === 'date_price_range') {
      return STATS_ITEM_OPTIONS.filter((o) =>
        ['priceRange', 'percentChange', 'pipsChange', 'barsRange', 'dateTimeRange', 'volume'].includes(
          o.key
        )
      );
    }
    return STATS_ITEM_OPTIONS.filter((o) => o.key !== 'volume');
  }, [tid]);

  const resolvedStatsItems = useMemo(() => resolveStrokeStatsItems(draft), [draft]);
  const enabledStatsLabels = useMemo(
    () => visibleStatsOptions.filter((o) => resolvedStatsItems[o.key]).map((o) => o.label),
    [visibleStatsOptions, resolvedStatsItems]
  );
  const statsSummaryLabel =
    enabledStatsLabels.length === 0 ? 'Tersembunyi' : enabledStatsLabels.join(', ');

  const effectiveAlwaysShowStats =
    typeof draft.alwaysShowStats === 'boolean'
      ? draft.alwaysShowStats
      : draft.toolId === 'info_line' || draft.toolId === 'trend_angle';

  const effectiveStatsPosition =
    draft.statsPosition === 'left' || draft.statsPosition === 'center' || draft.statsPosition === 'right'
      ? draft.statsPosition
      : draft.toolId === 'info_line'
        ? 'center'
        : 'right';

  const toggleStatsItem = (key: keyof DrawingStatsItemsConfig) => {
    const nextItems: DrawingStatsItemsConfig = {
      ...resolvedStatsItems,
      [key]: !resolvedStatsItems[key],
    };
    const anyEnabled = Object.values(nextItems).some(Boolean);
    commitDraft({
      ...draft,
      statsItems: nextItems,
      statsMode: anyEnabled ? (effectiveAlwaysShowStats ? 'show' : 'selected') : 'hidden',
    });
  };

  const posStatsItems = positionCfg.statsItems;
  const enabledPosStatsLabels = useMemo(
    () => POSITION_STATS_ITEM_OPTIONS.filter((o) => posStatsItems[o.key]).map((o) => o.label),
    [posStatsItems]
  );
  const posStatsSummaryLabel =
    enabledPosStatsLabels.length === 0 ? 'Tersembunyi' : enabledPosStatsLabels.join(', ');

  const togglePosStatsItem = (key: keyof PositionStatsItemsConfig) => {
    updatePositionConfig({
      statsItems: {
        ...posStatsItems,
        [key]: !posStatsItems[key],
      },
    });
  };

  const handleSaveTemplateByName = (name: string) => {
    const next = saveDrawingTemplate(name, draft);
    setTemplates(next);
  };

  const controlBorderCls = isDarkTheme
    ? 'bg-[#2a2e39] border-[#363a45] text-[#e5e5e5] hover:border-[#737373]'
    : 'bg-[#ffffff] border-[#e5e5e5] text-[#131722] hover:border-[#737373]';

  const popoverPanelCls = isDarkTheme
    ? 'bg-[#2a2e39] border-[#2a2e39]'
    : 'bg-[#f0f0f0] border-[#e5e5e5]';

  const rowDividerCls = isDarkTheme ? 'border-[#2a2e39]' : 'border-[#e5e5e5]';
  const RIGHT_COL_CLS = 'w-[176px] sm:w-[212px] shrink-0';

  const visibilityRangeRows: Array<{
    key: 'seconds' | 'minutes' | 'hours' | 'days' | 'weeks' | 'months';
    minKey: keyof DrawingVisibilityConfig;
    maxKey: keyof DrawingVisibilityConfig;
    label: string;
    absMin: number;
    absMax: number;
  }> = [
    { key: 'seconds', minKey: 'secondsMin', maxKey: 'secondsMax', label: 'Detik', absMin: 1, absMax: 59 },
    { key: 'minutes', minKey: 'minutesMin', maxKey: 'minutesMax', label: 'Menit', absMin: 1, absMax: 59 },
    { key: 'hours', minKey: 'hoursMin', maxKey: 'hoursMax', label: 'Jam', absMin: 1, absMax: 24 },
    { key: 'days', minKey: 'daysMin', maxKey: 'daysMax', label: 'Hari', absMin: 1, absMax: 366 },
    { key: 'weeks', minKey: 'weeksMin', maxKey: 'weeksMax', label: 'Minggu', absMin: 1, absMax: 52 },
    { key: 'months', minKey: 'monthsMin', maxKey: 'monthsMax', label: 'Bulan', absMin: 1, absMax: 12 },
  ];

  const modalContent = (
    <div
      id="drawing_settings_fullscreen_modal"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      className={`fixed inset-0 z-[210] w-full h-full flex flex-col overflow-hidden select-none font-['Plus_Jakarta_Sans',sans-serif] ${
        isDarkTheme ? 'bg-[#131722] text-[#e5e5e5]' : 'bg-[#ffffff] text-[#131722]'
      }`}
    >
      {/* Subtle Institutional Ledger Grid */}

      {/* Floating Split-Capsule Header Bar */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-2xl mx-auto w-full flex items-center justify-between gap-2.5">
          {/* Left Floating Capsule */}
          <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
            <div
              className={`w-[34px] h-[34px] flex items-center justify-center shrink-0 ${
                isDarkTheme ? 'text-[#fb923c]' : 'text-[#ea580c]'
              }`}
            >
              <Settings className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                PENGATURAN ALAT GAMBAR
              </span>
              <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase truncate leading-tight">
                {toolLabel}
              </h1>
            </div>
          </div>

          {/* Right Floating Action(s) */}
          {(hasInlineFibText || supportsTextTab) && !isImageTool ? (
            <div className="pointer-events-auto relative h-[50px] p-[5px] rounded-full fintech-capsule flex items-center gap-1 shrink-0">
              <button
                type="button"
                title="Edit teks gambar"
                aria-label="Edit teks gambar"
                onClick={() => {
                  if (hasInlineFibText) {
                    setActiveTab('style');
                    if (fibCfg.showText === false) {
                      updateFibConfig({ showText: true });
                    }
                    requestAnimationFrame(() => fibTextInputRef.current?.focus());
                  } else {
                    setActiveTab('text');
                    requestAnimationFrame(() => textAreaRef.current?.focus());
                  }
                }}
                className={`w-[38px] h-[38px] rounded-full border flex items-center justify-center cursor-pointer transition-colors active:scale-95 shrink-0 ${
                  isDarkTheme
                    ? 'bg-[#2a2e39]/90 border-[#363a45] text-[#8a8a8a] hover:text-[#fb923c] hover:border-[#ea580c]'
                    : 'bg-[#ffffff]/85 border-[#e5e5e5] text-[#737373] hover:text-[#ea580c] hover:border-[#ea580c]'
                }`}
              >
                <Pencil className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={handleCancel}
                aria-label="Tutup pengaturan gambar"
                title="Tutup"
                className={`w-[38px] h-[38px] rounded-full border flex items-center justify-center transition-colors cursor-pointer active:scale-95 shrink-0 ${
                  isDarkTheme
                    ? 'bg-[#2a2e39]/90 border-[#363a45] text-[#8a8a8a] hover:bg-[#ea580c] hover:border-[#ea580c] hover:text-[#ffffff]'
                    : 'bg-[#ffffff]/85 border-[#e5e5e5] text-[#737373] hover:bg-[#ea580c] hover:border-[#ea580c] hover:text-[#ffffff]'
                }`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleCancel}
              aria-label="Tutup pengaturan gambar"
              title="Tutup"
              className={`pointer-events-auto relative w-[50px] h-[50px] rounded-full fintech-capsule flex items-center justify-center transition-colors cursor-pointer active:scale-95 shrink-0 ${
                isDarkTheme
                  ? 'text-[#8a8a8a] hover:bg-[#ea580c] hover:border-[#ea580c] hover:text-[#ffffff]'
                  : 'text-[#737373] hover:bg-[#ea580c] hover:border-[#ea580c] hover:text-[#ffffff]'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Menu-Akun Style Underline Tab Bar (hidden for Gambar / image_stamp) */}
      {!isImageTool && (() => {
        const visibleTabs: Array<{ id: DrawingSettingsTab; label: string }> = [
          ...(supportsInputsTab ? [{ id: 'inputs' as const, label: 'Input' }] : []),
          ...(supportsStyleTab ? [{ id: 'style' as const, label: 'Corak' }] : []),
          ...(supportsTextTab ? [{ id: 'text' as const, label: 'Teks' }] : []),
          ...(supportsCoordsTab ? [{ id: 'coordinates' as const, label: 'Koordinat' }] : []),
          { id: 'visibility' as const, label: 'Visibilitas' },
        ];
        return (
          <div className="relative z-20 shrink-0 px-4 sm:px-5 pt-[calc(58px+max(10px,env(safe-area-inset-top,10px)))]">
            <div className={`max-w-2xl mx-auto w-full flex items-center border-b ${rowDividerCls}`}>
              {visibleTabs.map((tab) => {
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    id={`btn_drawing_settings_tab_${tab.id}`}
                    type="button"
                    onClick={() => {
                      setActiveTab(tab.id);
                      setActiveSubPopover('none');
                    }}
                    className={`relative flex-1 py-2.5 px-1 text-[11.5px] sm:text-xs font-bold whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center min-w-0 ${
                      active
                        ? 'text-[#ea580c] dark:text-[#fb923c]'
                        : isDarkTheme
                          ? 'text-[#8a8a8a] hover:text-[#e5e5e5]'
                          : 'text-[#737373] hover:text-[#131722]'
                    }`}
                  >
                    <span className="truncate">{tab.label}</span>
                    {active && (
                      <span className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Scrollable Body */}
      <div className="relative z-10 flex-1 overflow-y-auto overscroll-contain">
        <div
          className={`max-w-2xl mx-auto w-full px-4 sm:px-5 pb-[86px] ${
            isImageTool
              ? 'pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))]'
              : 'pt-4'
          }`}
        >
          {/* DEDICATED BODY: GAMBAR (image_stamp) */}
          {isImageTool && (
            <div className="space-y-5">
              <input
                ref={imageFileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (!file) return;
                  if (file.size > 2 * 1024 * 1024) {
                    setImageUploadError('Ukuran file maksimal 2MB.');
                    return;
                  }
                  setImageUploadError(null);
                  const reader = new FileReader();
                  reader.onload = () => {
                    const result = typeof reader.result === 'string' ? reader.result : '';
                    if (!result) return;
                    const img = new Image();
                    img.onload = () => {
                      const maxDim = 900;
                      let dataUrl = result;
                      let finalW = img.width;
                      let finalH = img.height;
                      if (img.width > maxDim || img.height > maxDim) {
                        const scale = Math.min(maxDim / img.width, maxDim / img.height);
                        const canvas = document.createElement('canvas');
                        finalW = Math.max(1, Math.round(img.width * scale));
                        finalH = Math.max(1, Math.round(img.height * scale));
                        canvas.width = finalW;
                        canvas.height = finalH;
                        const ctx2d = canvas.getContext('2d');
                        if (ctx2d) {
                          ctx2d.drawImage(img, 0, 0, canvas.width, canvas.height);
                          dataUrl = canvas.toDataURL('image/png');
                        }
                      }
                      updateAnnotationConfig({
                        imageDataUrl: dataUrl,
                        imageName: file.name,
                        imageNaturalWidth: finalW,
                        imageNaturalHeight: finalH,
                      });
                    };
                    img.src = result;
                  };
                  reader.readAsDataURL(file);
                }}
              />

              <div
                onClick={() => imageFileInputRef.current?.click()}
                className={`w-full min-h-[175px] rounded-xl border-[1.5px] border-dashed flex flex-col items-center justify-center p-5 text-center cursor-pointer transition-colors ${
                  isDarkTheme
                    ? 'border-[#363a45] hover:border-[#ea580c] bg-[#2a2e39]/50'
                    : 'border-[#e5e5e5] hover:border-[#ea580c] bg-[#ffffff]'
                }`}
              >
                {annCfg.imageDataUrl ? (
                  <div className="space-y-3 flex flex-col items-center w-full">
                    <img
                      src={annCfg.imageDataUrl}
                      alt={annCfg.imageName || 'Gambar'}
                      className="max-h-[135px] max-w-full object-contain rounded-lg"
                      style={{ opacity: annCfg.imageOpacity }}
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          imageFileInputRef.current?.click();
                        }}
                        className={`px-3 py-1.5 rounded-lg border text-[13px] font-medium cursor-pointer ${controlBorderCls}`}
                      >
                        Ganti gambar
                      </button>
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          updateAnnotationConfig({
                            imageDataUrl: undefined,
                            imageName: undefined,
                            imageNaturalWidth: undefined,
                            imageNaturalHeight: undefined,
                          });
                        }}
                        className="px-3 py-1.5 rounded-lg border border-[#dc2626]/40 text-[#dc2626] text-[13px] font-medium cursor-pointer hover:bg-[#dc2626]/10"
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <span className="text-[16px] font-medium mb-2.5">Pilih gambar</span>
                    <span className="text-[13.5px] text-[#737373]">JPG, PNG atau WEBP</span>
                    <span className="text-[13.5px] text-[#737373] mt-0.5">Ukuran maks 2MB</span>
                  </>
                )}
              </div>

              {imageUploadError && (
                <p className="text-[13px] text-[#dc2626] font-medium">{imageUploadError}</p>
              )}

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[14px] font-normal shrink-0">Transparansi</span>
                <div className={`${RIGHT_COL_CLS} flex items-center gap-2.5`}>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(annCfg.imageOpacity * 100)}
                    onChange={(e) =>
                      updateAnnotationConfig({ imageOpacity: Number(e.target.value) / 100 })
                    }
                    className="flex-1 accent-[#ea580c] cursor-pointer"
                  />
                  <span className="text-[12px] font-mono-num w-9 text-right shrink-0 tabular-nums text-[#737373] dark:text-[#8a8a8a]">
                    {Math.round(annCfg.imageOpacity * 100)}%
                  </span>
                </div>
              </div>
            </div>
          )}
          {/* TAB 0: INPUT (TREN REGRESI) */}
          {activeTab === 'inputs' && supportsInputsTab && isRegressionTool && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Deviasi Atas</span>
                <input
                  type="number"
                  step="any"
                  value={regressionCfg.upperDeviation}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v)) updateRegressionConfig({ upperDeviation: v });
                  }}
                  className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Deviasi Bawah</span>
                <input
                  type="number"
                  step="any"
                  value={regressionCfg.lowerDeviation}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v)) updateRegressionConfig({ lowerDeviation: v });
                  }}
                  className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                />
              </div>

              <div className="min-h-[40px] flex items-center">
                <TvCheckbox
                  checked={regressionCfg.useUpperDeviation}
                  onChange={(checked) => updateRegressionConfig({ useUpperDeviation: checked })}
                  label="Gunakan Deviasi Atas"
                  isDarkTheme={isDarkTheme}
                />
              </div>

              <div className="min-h-[40px] flex items-center">
                <TvCheckbox
                  checked={regressionCfg.useLowerDeviation}
                  onChange={(checked) => updateRegressionConfig({ useLowerDeviation: checked })}
                  label="Gunakan Deviasi Bawah"
                  isDarkTheme={isDarkTheme}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Sumber</span>
                <ThemedDropdown
                  value={regressionCfg.source}
                  isDarkTheme={isDarkTheme}
                  className={RIGHT_COL_CLS}
                  options={[
                    { value: 'close', label: 'Penutup' },
                    { value: 'open', label: 'Pembukaan' },
                    { value: 'high', label: 'Tertinggi' },
                    { value: 'low', label: 'Terendah' },
                    { value: 'hl2', label: 'HL2' },
                    { value: 'hlc3', label: 'HLC3' },
                    { value: 'ohlc4', label: 'OHLC4' },
                  ]}
                  onChange={(val) =>
                    updateRegressionConfig({ source: val as RegressionSource })
                  }
                />
              </div>
            </div>
          )}

          {/* TAB 0b: INPUT (POSISI PEMBELIAN / PENJUALAN) */}
          {activeTab === 'inputs' && supportsInputsTab && isPositionTool && (() => {
            const tickSize = Math.pow(10, -Math.max(0, decimals));
            const isLongPos = tid === 'long_position';
            const tpTicks = Math.max(0, Math.round(Math.abs(tpPx - entryPx) / tickSize));
            const slTicks = Math.max(0, Math.round(Math.abs(entryPx - slPx) / tickSize));
            return (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Ukuran akun</span>
                  <input
                    type="number"
                    step="any"
                    value={positionCfg.accountSize}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v)) updatePositionConfig({ accountSize: Math.max(0, v) });
                    }}
                    className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                  />
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Ukuran lot</span>
                  <input
                    type="number"
                    step="any"
                    value={positionCfg.lotSize}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v)) updatePositionConfig({ lotSize: Math.max(0.01, v) });
                    }}
                    className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                  />
                </div>

                <div className="flex items-start justify-between gap-3">
                  <span className="text-[14px] font-normal pt-2">Risiko</span>
                  <div className={`flex flex-col gap-2 ${RIGHT_COL_CLS}`}>
                    <input
                      type="number"
                      step="any"
                      value={positionCfg.riskAmount}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v)) updatePositionConfig({ riskAmount: Math.max(0, v) });
                      }}
                      className={`w-full h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                    />
                    <ThemedDropdown
                      value={positionCfg.riskMode}
                      isDarkTheme={isDarkTheme}
                      className="w-full"
                      options={[
                        { value: 'percent', label: '%' },
                        { value: 'currency', label: 'USD' },
                      ]}
                      onChange={(val) =>
                        updatePositionConfig({ riskMode: val === 'currency' ? 'currency' : 'percent' })
                      }
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Harga entri</span>
                  <input
                    type="number"
                    step="any"
                    value={Number(entryPx.toFixed(decimals))}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v)) updatePoint(0, { price: v });
                    }}
                    className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                  />
                </div>

                <div className={`pt-3 border-t ${rowDividerCls} space-y-3.5`}>
                  <span className="text-[11px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                    LEVEL PROFIT
                  </span>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Tick</span>
                    <input
                      type="number"
                      step={1}
                      value={tpTicks}
                      onChange={(e) => {
                        const ticks = parseInt(e.target.value, 10);
                        if (Number.isFinite(ticks) && ticks >= 0) {
                          const nextTp = entryPx + (isLongPos ? 1 : -1) * ticks * tickSize;
                          commitDraft({ ...draft, tpPrice: Number(nextTp.toFixed(decimals)) });
                        }
                      }}
                      className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Harga</span>
                    <input
                      type="number"
                      step="any"
                      value={Number(tpPx.toFixed(decimals))}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v)) {
                          const clamped = isLongPos ? Math.max(entryPx, v) : Math.min(entryPx, v);
                          commitDraft({ ...draft, tpPrice: clamped });
                        }
                      }}
                      className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                    />
                  </div>
                </div>

                <div className={`pt-3 border-t ${rowDividerCls} space-y-3.5`}>
                  <span className="text-[11px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                    LEVEL STOP
                  </span>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Tick</span>
                    <input
                      type="number"
                      step={1}
                      value={slTicks}
                      onChange={(e) => {
                        const ticks = parseInt(e.target.value, 10);
                        if (Number.isFinite(ticks) && ticks >= 0) {
                          const nextSl = entryPx + (isLongPos ? -1 : 1) * ticks * tickSize;
                          commitDraft({ ...draft, slPrice: Number(nextSl.toFixed(decimals)) });
                        }
                      }}
                      className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Harga</span>
                    <input
                      type="number"
                      step="any"
                      value={Number(slPx.toFixed(decimals))}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (Number.isFinite(v)) {
                          const clamped = isLongPos ? Math.min(entryPx, v) : Math.max(entryPx, v);
                          commitDraft({ ...draft, slPrice: clamped });
                        }
                      }}
                      className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                    />
                  </div>
                </div>
              </div>
            );
          })()}

          {/* TAB 0c: INPUT (GHOST FEED) */}
          {activeTab === 'inputs' && supportsInputsTab && isGhostFeedTool && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Rata-Rata HL dalam minticks</span>
                <input
                  type="number"
                  step={1}
                  value={ghostFeedCfg.avgHlMinticks}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (Number.isFinite(v) && v > 0) updateGhostFeedConfig({ avgHlMinticks: v });
                  }}
                  className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                />
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Varian</span>
                <input
                  type="number"
                  step={1}
                  min={1}
                  max={200}
                  value={ghostFeedCfg.variance}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (Number.isFinite(v) && v >= 0) updateGhostFeedConfig({ variance: v });
                  }}
                  className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                />
              </div>
            </div>
          )}

          {/* TAB 0d: INPUT (VWAP TERJANGKAR) */}
          {activeTab === 'inputs' && supportsInputsTab && isAnchoredVwapTool && (
            <div className="space-y-4">
              <span className="text-[11px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                PENGATURAN PITA
              </span>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Mode Perhitungan Pita</span>
                <ThemedDropdown
                  value={anchoredVwapCfg.bandMode}
                  isDarkTheme={isDarkTheme}
                  className={RIGHT_COL_CLS}
                  options={[
                    { value: 'stdev', label: 'Standar Deviasi' },
                    { value: 'percent', label: 'Persentase' },
                  ]}
                  onChange={(val) =>
                    updateAnchoredVwapConfig({ bandMode: val === 'percent' ? 'percent' : 'stdev' })
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={anchoredVwapCfg.band1Enabled}
                  onChange={(checked) => updateAnchoredVwapConfig({ band1Enabled: checked })}
                  label="Pengganda Pita #1"
                  isDarkTheme={isDarkTheme}
                />
                <input
                  type="number"
                  step="any"
                  value={anchoredVwapCfg.band1Mult}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v)) updateAnchoredVwapConfig({ band1Mult: v });
                  }}
                  className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={anchoredVwapCfg.band2Enabled}
                  onChange={(checked) => updateAnchoredVwapConfig({ band2Enabled: checked })}
                  label="Pengganda Pita #2"
                  isDarkTheme={isDarkTheme}
                />
                <input
                  type="number"
                  step="any"
                  value={anchoredVwapCfg.band2Mult}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v)) updateAnchoredVwapConfig({ band2Mult: v });
                  }}
                  className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={anchoredVwapCfg.band3Enabled}
                  onChange={(checked) => updateAnchoredVwapConfig({ band3Enabled: checked })}
                  label="Pengganda Pita #3"
                  isDarkTheme={isDarkTheme}
                />
                <input
                  type="number"
                  step="any"
                  value={anchoredVwapCfg.band3Mult}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    if (Number.isFinite(v)) updateAnchoredVwapConfig({ band3Mult: v });
                  }}
                  className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                />
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[14px] font-normal">Sumber</span>
                <ThemedDropdown
                  value={anchoredVwapCfg.source}
                  isDarkTheme={isDarkTheme}
                  className={RIGHT_COL_CLS}
                  options={[
                    { value: 'hlc3', label: '(H + L + C)/3' },
                    { value: 'close', label: 'Close' },
                    { value: 'open', label: 'Open' },
                    { value: 'high', label: 'High' },
                    { value: 'low', label: 'Low' },
                    { value: 'hl2', label: 'HL/2' },
                    { value: 'ohlc4', label: 'OHLC/4' },
                  ]}
                  onChange={(val) =>
                    updateAnchoredVwapConfig({ source: val as RegressionSource })
                  }
                />
              </div>
            </div>
          )}

          {/* TAB 0e: INPUT (FRVP / AVP) */}
          {activeTab === 'inputs' && supportsInputsTab && isVolumeProfileTool && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Besar Baris</span>
                <input
                  type="number"
                  min={4}
                  max={200}
                  step={1}
                  value={vpCfg.rowSize}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (Number.isFinite(v) && v >= 4) {
                      updateVolumeProfileConfig({ rowSize: Math.min(200, v) });
                    }
                  }}
                  className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Volume</span>
                <ThemedDropdown
                  value={vpCfg.volumeType}
                  isDarkTheme={isDarkTheme}
                  className={RIGHT_COL_CLS}
                  options={[
                    { value: 'up_down', label: 'Naik/Turun' },
                    { value: 'total', label: 'Total' },
                    { value: 'delta', label: 'Delta' },
                  ]}
                  onChange={(val) =>
                    updateVolumeProfileConfig({
                      volumeType: val === 'total' ? 'total' : val === 'delta' ? 'delta' : 'up_down',
                    })
                  }
                />
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Volume Area Nilai</span>
                <input
                  type="number"
                  min={10}
                  max={100}
                  step={1}
                  value={vpCfg.valueAreaPercent}
                  onChange={(e) => {
                    const v = parseInt(e.target.value, 10);
                    if (Number.isFinite(v)) {
                      updateVolumeProfileConfig({ valueAreaPercent: Math.max(10, Math.min(100, v)) });
                    }
                  }}
                  className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                />
              </div>

              {tid === 'fixed_range_vp' && (
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={vpCfg.extendRight}
                    onChange={(checked) => updateVolumeProfileConfig({ extendRight: checked })}
                    label="Perpanjang Kanan"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
              )}
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED FIB RETRACEMENT / EKSTENSI / KANAL LAYOUT) */}
          {activeTab === 'style' && isStandardFibTool && (
            <div className="space-y-4">
              {/* 1. Garis tren (Fib Retracement & Fib ekstensi berbasis tren only) */}
              <div className="space-y-3.5">
                {!isFibChannelTool && (
                  <div className="flex items-center justify-between gap-3">
                    <TvCheckbox
                      checked={fibCfg.trendLineEnabled !== false}
                      onChange={(checked) => updateFibConfig({ trendLineEnabled: checked })}
                      label="Garis tren"
                      isDarkTheme={isDarkTheme}
                    />

                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        variant="line"
                        showOpacity={false}
                        showWidth
                        showLineStyle
                        disabled={fibCfg.trendLineEnabled === false}
                        value={fibCfg.trendLineColor || '#f97316'}
                        width={fibCfg.trendLineWidth ?? 1}
                        lineStyle={fibCfg.trendLineStyle || 'DASHED'}
                        title="Garis tren Fib"
                        modalTitle="GARIS TREN FIB"
                        onCommit={(p) =>
                          updateFibConfig({
                            trendLineColor: p.color,
                            ...(typeof p.width === 'number' ? { trendLineWidth: p.width } : {}),
                            ...(p.lineStyle ? { trendLineStyle: p.lineStyle } : {}),
                          })
                        }
                      />
                    </div>
                  </div>
                )}

                {/* 2. Garis Level */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Garis Level</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="line"
                      showOpacity={false}
                      showWidth
                      showLineStyle
                      value={fibCfg.useOneColor ? fibCfg.oneColor || '#ea580c' : draft.color || '#ea580c'}
                      width={fibCfg.lineWidth ?? draft.width ?? 1}
                      lineStyle={fibCfg.lineStyle || 'SOLID'}
                      title="Gaya garis level Fib"
                      modalTitle="GARIS LEVEL FIB"
                      onCommit={(p) =>
                        updateFibConfig(
                          {
                            ...(typeof p.width === 'number' ? { lineWidth: p.width } : {}),
                            ...(p.lineStyle ? { lineStyle: p.lineStyle } : {}),
                            ...(fibCfg.useOneColor ? { oneColor: p.color } : {}),
                          },
                          {
                            ...(typeof p.width === 'number' ? { width: p.width } : {}),
                            ...(p.lineStyle ? { lineStyle: p.lineStyle } : {}),
                          }
                        )
                      }
                    />
                  </div>
                </div>

                {/* 3. Perpanjang */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Perpanjang</span>
                  <ThemedDropdown
                    value={extendMode}
                    isDarkTheme={isDarkTheme}
                    className={RIGHT_COL_CLS}
                    options={[
                      { value: 'none', label: 'Jangan perpanjang' },
                      { value: 'left', label: 'Perpanjang garis ke kiri' },
                      { value: 'right', label: 'Perpanjang garis ke kanan' },
                      { value: 'both', label: 'Perpanjang keduanya' },
                    ]}
                    onChange={(val) =>
                      commitDraft({
                        ...draft,
                        extendLeft: val === 'left' || val === 'both',
                        extendRight: val === 'right' || val === 'both',
                      })
                    }
                  />
                </div>
              </div>

              {/* 4. Level Fibonacci */}
              <div className={`pt-4 border-t ${rowDividerCls} space-y-3`}>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                    LEVEL FIBONACCI
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      updateFibConfig({
                        levels: DEFAULT_ENGINE_FIB_CONFIG.levels.map((l) => ({ ...l })),
                      })
                    }
                    className={`px-2.5 py-1 rounded-lg border text-[12px] font-medium flex items-center gap-1.5 cursor-pointer ${controlBorderCls}`}
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset Level
                  </button>
                </div>

                <div className="space-y-2.5">
                  {fibCfg.levels.map((lvl: PenFibLevel, idx: number) => (
                    <div key={`fib-lvl-${idx}`} className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 flex-1 min-w-0">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={lvl.enabled}
                          onClick={() => {
                            updateFibConfig({
                              levels: fibCfg.levels.map((l, i) =>
                                i === idx ? { ...l, enabled: !lvl.enabled } : l
                              ),
                            });
                          }}
                          className={`w-[18px] h-[18px] rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                            lvl.enabled
                              ? isDarkTheme
            ? 'bg-[#d4d4d4]/18 border-[#d4d4d4]/28 text-[#fb923c]'
            : 'bg-[#f0f0f0]/92 border-[#d4d4d4] text-[#ea580c]'
                              : isDarkTheme
                                ? 'bg-transparent border-[#363a45]'
                                : 'bg-transparent border-[#e5e5e5]'
                          }`}
                        >
                          {lvl.enabled && <Check className="w-3.5 h-3.5 stroke-[1]" />}
                        </button>
                        <input
                          type="number"
                          step="any"
                          aria-label={`Rasio level ${lvl.ratio}`}
                          value={Number.isFinite(lvl.ratio) ? lvl.ratio : ''}
                          onChange={(e) => {
                            const nextRatio = parseFloat(e.target.value);
                            if (!Number.isFinite(nextRatio)) return;
                            updateFibConfig({
                              levels: fibCfg.levels.map((l, i) =>
                                i === idx ? { ...l, ratio: nextRatio } : l
                              ),
                            });
                          }}
                          className={`flex-1 min-w-0 max-w-[136px] h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls} ${
                            lvl.enabled ? 'font-medium' : 'opacity-50'
                          }`}
                        />
                      </div>
                      <div className={RIGHT_COL_CLS}>
                        <ColorPickerButton
                          fullWidth
                          value={lvl.color || draft.color}
                          onChange={(c) =>
                            updateFibConfig({
                              levels: fibCfg.levels.map((l, i) =>
                                i === idx ? { ...l, color: c } : l
                              ),
                            })
                          }
                          title={`Warna ${lvl.ratio}`}
                          modalTitle={`WARNA LEVEL ${lvl.ratio}`}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* 5. Opsi Fib Lainnya */}
              <div className={`pt-4 border-t ${rowDividerCls} space-y-4`}>
                {/* Gunakan satu warna */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Gunakan satu warna</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="oneColor"
                      allowMultiColorReset
                      isOneColorActive={Boolean(fibCfg.useOneColor)}
                      onToggleMultiColor={() => updateFibConfig({ useOneColor: false })}
                      value={fibCfg.oneColor || '#ea580c'}
                      onChange={(c) => updateFibConfig({ useOneColor: true, oneColor: c })}
                      title="Pilih satu warna untuk semua level"
                      modalTitle="WARNA TUNGGAL FIB"
                    />
                  </div>
                </div>

                {/* Latar */}
                <div className="flex items-center justify-between gap-3">
                  <TvCheckbox
                    checked={fibCfg.showBackground !== false}
                    onChange={(checked) => updateFibConfig({ showBackground: checked })}
                    label="Latar"
                    isDarkTheme={isDarkTheme}
                  />

                  <div
                    className={`${RIGHT_COL_CLS} flex items-center gap-2.5 h-10 ${
                      fibCfg.showBackground === false ? 'opacity-40' : ''
                    }`}
                  >
                    <div className="relative flex-1 h-4 flex items-center">
                      <div
                        className="w-full h-2.5 rounded-full border border-[#e5e5e5] dark:border-[#363a45] overflow-hidden relative pointer-events-none"
                        style={{
                          backgroundImage:
                            'repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)',
                          backgroundSize: '8px 8px',
                        }}
                      >
                        <div
                          className="absolute inset-0 rounded-full"
                          style={{
                            background: `linear-gradient(90deg, rgba(19, 23, 34, 0.12) 0%, #737373 ${Math.round(
                              (fibCfg.backgroundOpacity ?? 0.08) * 100
                            )}%, #131722 100%)`,
                            opacity: Math.max(0.25, fibCfg.backgroundOpacity ?? 0.08),
                          }}
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        disabled={fibCfg.showBackground === false}
                        value={Math.round((fibCfg.backgroundOpacity ?? 0.2) * 100)}
                        onChange={(e) =>
                          updateFibConfig({ backgroundOpacity: Number(e.target.value) / 100 })
                        }
                        aria-label="Transparansi Latar Fibonacci"
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                      <span
                        className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full fintech-knob border-2 border-[#ea580c]"
                        style={{
                          left: `${Math.round((fibCfg.backgroundOpacity ?? 0.2) * 100)}%`,
                        }}
                      />
                    </div>
                    <span className="text-[12px] font-mono-num w-9 text-right shrink-0 tabular-nums text-[#737373] dark:text-[#8a8a8a]">
                      {Math.round((fibCfg.backgroundOpacity ?? 0.2) * 100)}%
                    </span>
                  </div>
                </div>

                {/* Membalik (hidden on Fib Kanal) & Harga */}
                {!isFibChannelTool && (
                  <div className="min-h-[40px] flex items-center">
                    <TvCheckbox
                      checked={Boolean(fibCfg.reverse)}
                      onChange={(checked) => updateFibConfig({ reverse: checked })}
                      label="Membalik"
                      isDarkTheme={isDarkTheme}
                    />
                  </div>
                )}
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={fibCfg.showPrices !== false}
                    onChange={(checked) => updateFibConfig({ showPrices: checked })}
                    label="Harga"
                    isDarkTheme={isDarkTheme}
                  />
                </div>

                {/* Level-Level */}
                <div className="flex items-center justify-between gap-3">
                  <TvCheckbox
                    checked={fibCfg.showLevels !== false}
                    onChange={(checked) => updateFibConfig({ showLevels: checked })}
                    label="Level-Level"
                    isDarkTheme={isDarkTheme}
                  />
                  <ThemedDropdown
                    value={fibCfg.levelsFormat || 'value'}
                    isDarkTheme={isDarkTheme}
                    className={RIGHT_COL_CLS}
                    options={[
                      { value: 'value', label: 'Nilai' },
                      { value: 'percent', label: 'Persen' },
                    ]}
                    onChange={(val) =>
                      updateFibConfig({ levelsFormat: val as 'value' | 'percent' })
                    }
                  />
                </div>

                {/* Label */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Label</span>
                  <div className={`${RIGHT_COL_CLS} grid grid-cols-2 gap-1.5`}>
                    <ThemedDropdown
                      value={fibCfg.labelsHAlign || 'left'}
                      isDarkTheme={isDarkTheme}
                      className="w-full"
                      options={[
                        { value: 'left', label: 'Kiri' },
                        { value: 'center', label: 'Tengah' },
                        { value: 'right', label: 'Kanan' },
                      ]}
                      onChange={(val) =>
                        updateFibConfig({ labelsHAlign: val as 'left' | 'center' | 'right' })
                      }
                    />
                    <ThemedDropdown
                      value={fibCfg.labelsVAlign || 'middle'}
                      isDarkTheme={isDarkTheme}
                      className="w-full"
                      options={[
                        { value: 'top', label: 'Teratas' },
                        { value: 'middle', label: 'Tengah' },
                        { value: 'bottom', label: 'Bawah' },
                      ]}
                      onChange={(val) =>
                        updateFibConfig({ labelsVAlign: val as 'top' | 'middle' | 'bottom' })
                      }
                    />
                  </div>
                </div>

                {/* Teks (hidden on Fib Kanal) */}
                {!isFibChannelTool && (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-3">
                      <TvCheckbox
                        checked={fibCfg.showText !== false}
                        onChange={(checked) => updateFibConfig({ showText: checked })}
                        label="Teks"
                        isDarkTheme={isDarkTheme}
                      />
                      <div className={`${RIGHT_COL_CLS} grid grid-cols-2 gap-1.5`}>
                        <ThemedDropdown
                          value={fibCfg.textHAlign || 'center'}
                          isDarkTheme={isDarkTheme}
                          className="w-full"
                          options={[
                            { value: 'left', label: 'Kiri' },
                            { value: 'center', label: 'Tengah' },
                            { value: 'right', label: 'Kanan' },
                          ]}
                          onChange={(val) =>
                            updateFibConfig(
                              { textHAlign: val as 'left' | 'center' | 'right' },
                              { textHAlign: val as 'left' | 'center' | 'right' }
                            )
                          }
                        />
                        <ThemedDropdown
                          value={fibCfg.textVAlign || 'middle'}
                          isDarkTheme={isDarkTheme}
                          className="w-full"
                          options={[
                            { value: 'top', label: 'Teratas' },
                            { value: 'middle', label: 'Tengah' },
                            { value: 'bottom', label: 'Bawah' },
                          ]}
                          onChange={(val) =>
                            updateFibConfig(
                              { textVAlign: val as 'top' | 'middle' | 'bottom' },
                              { textVAlign: val as 'top' | 'middle' | 'bottom' }
                            )
                          }
                        />
                      </div>
                    </div>

                    {fibCfg.showText !== false && (
                      <input
                        ref={fibTextInputRef}
                        type="text"
                        value={draft.labelText || ''}
                        onChange={(e) => commitDraft({ ...draft, labelText: e.target.value })}
                        placeholder="Tambahkan teks label Fib (opsional)..."
                        className={`w-full h-10 px-3 rounded-lg border text-[13.5px] sm:text-[14px] focus:outline-none ${controlBorderCls}`}
                      />
                    )}
                  </div>
                )}

                {/* Ukuran Font */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Ukuran Font</span>
                  <ThemedDropdown
                    value={String(fibCfg.fontSize ?? draft.fontSize ?? 12)}
                    isDarkTheme={isDarkTheme}
                    className={RIGHT_COL_CLS}
                    options={FONT_SIZES.map((sz) => ({ value: String(sz), label: String(sz) }))}
                    onChange={(val) => {
                      const nextSz = Number(val) || 12;
                      updateFibConfig({ fontSize: nextSz }, { fontSize: nextSz });
                    }}
                  />
                </div>

                {/* Skala Log (hidden on Fib Kanal) */}
                {!isFibChannelTool && (
                  <div className="min-h-[40px] flex items-center">
                    <TvCheckbox
                      checked={Boolean(fibCfg.logScale)}
                      onChange={(checked) => updateFibConfig({ logScale: checked })}
                      label="Level fib berbasis skala log"
                      isDarkTheme={isDarkTheme}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED KANAL PARALEL LAYOUT) */}
          {activeTab === 'style' && isParallelChannelTool && (
            <div className="space-y-4">
              {channelCfg.levels.map((lvl, idx) => {
                const isActive = Boolean(lvl.fixed || lvl.enabled);
                return (
                  <div key={`ch-lvl-${idx}`} className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                      {lvl.fixed ? (
                        <span className="w-[18px] h-[18px] shrink-0" />
                      ) : (
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={lvl.enabled}
                          onClick={() =>
                            updateChannelConfig({
                              levels: channelCfg.levels.map((l, i) =>
                                i === idx ? { ...l, enabled: !l.enabled } : l
                              ),
                            })
                          }
                          className={`w-[18px] h-[18px] rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                            lvl.enabled
                              ? isDarkTheme
            ? 'bg-[#d4d4d4]/18 border-[#d4d4d4]/28 text-[#fb923c]'
            : 'bg-[#f0f0f0]/92 border-[#d4d4d4] text-[#ea580c]'
                              : isDarkTheme
                                ? 'bg-transparent border-[#363a45]'
                                : 'bg-transparent border-[#e5e5e5]'
                          }`}
                        >
                          {lvl.enabled && <Check className="w-3.5 h-3.5 stroke-[1]" />}
                        </button>
                      )}

                      <input
                        type="number"
                        step="any"
                        disabled={!isActive}
                        value={Number.isFinite(lvl.ratio) ? lvl.ratio : ''}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isFinite(v)) return;
                          updateChannelConfig({
                            levels: channelCfg.levels.map((l, i) =>
                              i === idx ? { ...l, ratio: v } : l
                            ),
                          });
                        }}
                        className={`flex-1 min-w-0 max-w-[136px] h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${
                          isActive
                            ? controlBorderCls
                            : isDarkTheme
                              ? 'bg-[#1e222d] border-[#2a2e39] text-[#737373]'
                              : 'bg-[#f0f0f0] border-[#e5e5e5] text-[#737373]'
                        }`}
                      />
                    </div>

                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        variant="line"
                        showOpacity={false}
                        showWidth
                        showLineStyle
                        disabled={!isActive}
                        value={lvl.color}
                        width={lvl.width}
                        lineStyle={lvl.lineStyle}
                        title={`Warna Level ${lvl.ratio}`}
                        modalTitle={`WARNA LEVEL ${lvl.ratio}`}
                        onCommit={(p) =>
                          updateChannelConfig({
                            levels: channelCfg.levels.map((l, i) =>
                              i === idx
                                ? {
                                    ...l,
                                    color: p.color,
                                    width: p.width ?? l.width,
                                    lineStyle: p.lineStyle ?? l.lineStyle,
                                  }
                                : l
                            ),
                          })
                        }
                      />
                    </div>
                  </div>
                );
              })}

              {/* Perpanjang */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[14px] font-normal">Perpanjang</span>
                <ThemedDropdown
                  value={extendMode}
                  isDarkTheme={isDarkTheme}
                  className={RIGHT_COL_CLS}
                  options={[
                    { value: 'none', label: 'Jangan perpanjang' },
                    { value: 'left', label: 'Perpanjang garis ke kiri' },
                    { value: 'right', label: 'Perpanjang garis ke kanan' },
                    { value: 'both', label: 'Perpanjang keduanya' },
                  ]}
                  onChange={(val) =>
                    commitDraft({
                      ...draft,
                      extendLeft: val === 'left' || val === 'both',
                      extendRight: val === 'right' || val === 'both',
                    })
                  }
                />
              </div>

              {/* Latar */}
              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={channelCfg.showBackground}
                  onChange={(checked) => updateChannelConfig({ showBackground: checked })}
                  label="Latar"
                  isDarkTheme={isDarkTheme}
                />
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="fill"
                    showOpacity
                    minOpacity={0.05}
                    maxOpacity={0.85}
                    disabled={!channelCfg.showBackground}
                    value={channelCfg.backgroundColor || draft.color}
                    opacity={channelCfg.backgroundOpacity}
                    title="Warna & Transparansi Latar"
                    modalTitle="WARNA LATAR KANAL"
                    onCommit={(p) =>
                      updateChannelConfig({
                        showBackground: (p.opacity ?? channelCfg.backgroundOpacity) > 0,
                        backgroundColor: p.color,
                        backgroundOpacity: p.opacity ?? channelCfg.backgroundOpacity,
                      })
                    }
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED KANAL DISJOIN / PUNCAK-DASAR DATAR LAYOUT) */}
          {activeTab === 'style' && isDisjointOrFlatTool && (
            <div className="space-y-4">
              {/* Row 1: Garis + [Color + Line Preview] + [o--] [--o] */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Garis</span>
                <div className={`${RIGHT_COL_CLS} flex items-center gap-1.5`}>
                  <div className="flex-1 min-w-0">
                    <ColorPickerButton
                      fullWidth
                      variant="line"
                      showOpacity
                      showWidth
                      showLineStyle
                      value={draft.color}
                      opacity={draft.lineOpacity ?? 1}
                      width={draft.width}
                      lineStyle={draft.lineStyle || 'SOLID'}
                      title={`Gaya garis ${toolLabel}`}
                      modalTitle={`WARNA ${toolLabel.toUpperCase()}`}
                      onCommit={(p) =>
                        commitDraft({
                          ...draft,
                          color: p.color,
                          lineOpacity: p.opacity ?? 1,
                          width: p.width ?? draft.width,
                          lineStyle: p.lineStyle ?? draft.lineStyle,
                        })
                      }
                    />
                  </div>
                  <button
                    type="button"
                    title="Ujung Kiri (Normal / Panah)"
                    aria-label="Ujung Kiri"
                    onClick={() => commitDraft({ ...draft, leftArrow: !isLeftArrowActive })}
                    className={`w-9 sm:w-10 h-10 shrink-0 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                      isLeftArrowActive
                        ? isDarkTheme
                          ? 'border-[#d4d4d4]/28 bg-[#d4d4d4]/18 text-[#fb923c]'
                          : 'border-[#d4d4d4] bg-[#f0f0f0]/92 text-[#ea580c]'
                        : controlBorderCls
                    }`}
                  >
                    <EndpointToggleIcon side="left" isArrow={isLeftArrowActive} />
                  </button>
                  <button
                    type="button"
                    title="Ujung Kanan (Normal / Panah)"
                    aria-label="Ujung Kanan"
                    onClick={() =>
                      commitDraft({
                        ...draft,
                        rightArrow: !isRightArrowActive,
                        arrowHead: !isRightArrowActive,
                      })
                    }
                    className={`w-9 sm:w-10 h-10 shrink-0 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                      isRightArrowActive
                        ? isDarkTheme
                          ? 'border-[#d4d4d4]/28 bg-[#d4d4d4]/18 text-[#fb923c]'
                          : 'border-[#d4d4d4] bg-[#f0f0f0]/92 text-[#ea580c]'
                        : controlBorderCls
                    }`}
                  >
                    <EndpointToggleIcon side="right" isArrow={isRightArrowActive} />
                  </button>
                </div>
              </div>

              {/* Row 2: Perpanjang */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Perpanjang</span>
                <ThemedDropdown
                  value={extendMode}
                  isDarkTheme={isDarkTheme}
                  className={RIGHT_COL_CLS}
                  options={[
                    { value: 'none', label: 'Jangan perpanjang' },
                    { value: 'left', label: 'Perpanjang garis ke kiri' },
                    { value: 'right', label: 'Perpanjang garis ke kanan' },
                    { value: 'both', label: 'Perpanjang keduanya' },
                  ]}
                  onChange={(val) =>
                    commitDraft({
                      ...draft,
                      extendLeft: val === 'left' || val === 'both',
                      extendRight: val === 'right' || val === 'both',
                    })
                  }
                />
              </div>

              {/* Row 3: Harga + Color + Size + B + I */}
              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={Boolean(draft.showPriceLabels)}
                  onChange={(checked) => commitDraft({ ...draft, showPriceLabels: checked })}
                  label="Harga"
                  isDarkTheme={isDarkTheme}
                />
                <div
                  className={`${RIGHT_COL_CLS} flex items-center gap-1 sm:gap-1.5 ${
                    !draft.showPriceLabels ? 'opacity-50 pointer-events-none' : ''
                  }`}
                >
                  <div className={`w-8 sm:w-10 h-10 p-1 shrink-0 rounded-lg border flex items-center justify-center ${controlBorderCls}`}>
                    <ColorPickerButton
                      value={draft.priceLabelColor || draft.color}
                      onChange={(priceLabelColor) => commitDraft({ ...draft, priceLabelColor })}
                      title="Warna teks harga"
                      modalTitle="WARNA HARGA"
                      className="w-6 h-6 rounded-md cursor-pointer"
                    />
                  </div>
                  <ThemedDropdown
                    value={String(draft.priceLabelFontSize ?? 12)}
                    isDarkTheme={isDarkTheme}
                    className="flex-1 min-w-0"
                    options={FONT_SIZES.map((sz) => ({ value: String(sz), label: String(sz) }))}
                    onChange={(val) =>
                      commitDraft({ ...draft, priceLabelFontSize: Number(val) || 12 })
                    }
                  />
                  <button
                    type="button"
                    aria-label="Harga Tebal"
                    onClick={() =>
                      commitDraft({ ...draft, priceLabelBold: !draft.priceLabelBold })
                    }
                    className={`w-8 sm:w-10 h-10 shrink-0 rounded-lg border text-sm font-bold flex items-center justify-center cursor-pointer transition-colors ${
                      draft.priceLabelBold ? BTN_ACTIVE_FINTECH : controlBorderCls
                    }`}
                  >
                    B
                  </button>
                  <button
                    type="button"
                    aria-label="Harga Miring"
                    onClick={() =>
                      commitDraft({ ...draft, priceLabelItalic: !draft.priceLabelItalic })
                    }
                    className={`w-8 sm:w-10 h-10 shrink-0 rounded-lg border text-sm italic font-serif font-bold flex items-center justify-center cursor-pointer transition-colors ${
                      draft.priceLabelItalic ? BTN_ACTIVE_FINTECH : controlBorderCls
                    }`}
                  >
                    I
                  </button>
                </div>
              </div>

              {/* Row 4: Latar */}
              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={draft.fillEnabled !== false && (draft.fillOpacity ?? 0.2) > 0}
                  onChange={(checked) =>
                    commitDraft({
                      ...draft,
                      fillEnabled: checked,
                      fillOpacity: checked
                        ? Math.max(0.15, draft.fillOpacity || 0.2)
                        : 0,
                    })
                  }
                  label="Latar"
                  isDarkTheme={isDarkTheme}
                />
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="fill"
                    showOpacity
                    maxOpacity={0.85}
                    disabled={draft.fillEnabled === false}
                    value={draft.fillColor || draft.color}
                    opacity={draft.fillOpacity ?? 0.2}
                    title="Warna & Opasitas Latar"
                    modalTitle="WARNA LATAR"
                    onCommit={(p) =>
                      commitDraft({
                        ...draft,
                        fillColor: p.color,
                        fillEnabled: (p.opacity ?? 0.2) > 0,
                        fillOpacity: p.opacity ?? 0.2,
                      })
                    }
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED TREN REGRESI LAYOUT) */}
          {activeTab === 'style' && isRegressionTool && (
            <div className="space-y-4">
              {(
                [
                  {
                    key: 'base',
                    label: 'Dasar',
                    checked: regressionCfg.showBase,
                    color: regressionCfg.baseColor,
                    width: regressionCfg.baseWidth,
                    lineStyle: regressionCfg.baseLineStyle,
                    onToggle: (checked: boolean) =>
                      updateRegressionConfig({ showBase: checked }),
                    onColor: (c: string) => updateRegressionConfig({ baseColor: c }),
                    onWidth: (w: number) => updateRegressionConfig({ baseWidth: w }),
                    onLineStyle: (s: PenLineStyle) =>
                      updateRegressionConfig({ baseLineStyle: s }),
                  },
                  {
                    key: 'up',
                    label: 'Naik',
                    checked: regressionCfg.showUp,
                    color: regressionCfg.upColor,
                    width: regressionCfg.upWidth,
                    lineStyle: regressionCfg.upLineStyle,
                    opacity: regressionCfg.upFillOpacity,
                    onToggle: (checked: boolean) => updateRegressionConfig({ showUp: checked }),
                    onColor: (c: string) => updateRegressionConfig({ upColor: c }),
                    onWidth: (w: number) => updateRegressionConfig({ upWidth: w }),
                    onLineStyle: (s: PenLineStyle) =>
                      updateRegressionConfig({ upLineStyle: s }),
                    onOpacity: (o: number) => updateRegressionConfig({ upFillOpacity: o }),
                  },
                  {
                    key: 'down',
                    label: 'Turun',
                    checked: regressionCfg.showDown,
                    color: regressionCfg.downColor,
                    width: regressionCfg.downWidth,
                    lineStyle: regressionCfg.downLineStyle,
                    opacity: regressionCfg.downFillOpacity,
                    onToggle: (checked: boolean) =>
                      updateRegressionConfig({ showDown: checked }),
                    onColor: (c: string) => updateRegressionConfig({ downColor: c }),
                    onWidth: (w: number) => updateRegressionConfig({ downWidth: w }),
                    onLineStyle: (s: PenLineStyle) =>
                      updateRegressionConfig({ downLineStyle: s }),
                    onOpacity: (o: number) => updateRegressionConfig({ downFillOpacity: o }),
                  },
                ] as Array<{
                  key: string;
                  label: string;
                  checked: boolean;
                  color: string;
                  width: number;
                  lineStyle: PenLineStyle;
                  opacity?: number;
                  onToggle: (b: boolean) => void;
                  onColor: (c: string) => void;
                  onWidth: (w: number) => void;
                  onLineStyle: (s: PenLineStyle) => void;
                  onOpacity?: (o: number) => void;
                }>
              ).map((row) => (
                <div key={`reg-${row.key}`} className="flex items-center justify-between gap-3">
                  <TvCheckbox
                    checked={row.checked}
                    onChange={row.onToggle}
                    label={row.label}
                    isDarkTheme={isDarkTheme}
                  />
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="line"
                      showOpacity={typeof row.opacity === 'number'}
                      maxOpacity={0.75}
                      showWidth
                      showLineStyle
                      disabled={!row.checked}
                      value={row.color}
                      opacity={row.opacity ?? 1}
                      width={row.width}
                      lineStyle={row.lineStyle}
                      title={`Gaya garis ${row.label}`}
                      modalTitle={`WARNA ${row.label.toUpperCase()}`}
                      onCommit={(p) => {
                        row.onColor(p.color);
                        if (typeof p.width === 'number') row.onWidth(p.width);
                        if (p.lineStyle) row.onLineStyle(p.lineStyle);
                        if (typeof p.opacity === 'number' && row.onOpacity) row.onOpacity(p.opacity);
                      }}
                    />
                  </div>
                </div>
              ))}

              <div className="min-h-[40px] flex items-center">
                <TvCheckbox
                  checked={regressionCfg.extendLines}
                  onChange={(checked) => updateRegressionConfig({ extendLines: checked })}
                  label="Perpanjang Garis"
                  isDarkTheme={isDarkTheme}
                />
              </div>

              <div className="min-h-[40px] flex items-center">
                <TvCheckbox
                  checked={regressionCfg.showPearsonsR}
                  onChange={(checked) => updateRegressionConfig({ showPearsonsR: checked })}
                  label="Pearson's R"
                  isDarkTheme={isDarkTheme}
                />
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED PITCHFORK LAYOUT) */}
          {activeTab === 'style' && isPitchforkTool && (
            <div className="space-y-4">
              {/* Perpanjang Garis (hidden for Pitchfan) */}
              {!isPitchfanTool && (
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={pitchforkCfg.extendLines}
                    onChange={(checked) => updatePitchforkConfig({ extendLines: checked })}
                    label="Perpanjang Garis"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
              )}

              {/* Median */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Median</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="line"
                    showOpacity={false}
                    showWidth
                    showLineStyle
                    value={pitchforkCfg.medianColor}
                    width={pitchforkCfg.medianWidth}
                    lineStyle={pitchforkCfg.medianLineStyle}
                    title="Warna Median Pitchfork"
                    modalTitle="WARNA MEDIAN"
                    onCommit={(p) =>
                      updatePitchforkConfig({
                        medianColor: p.color,
                        ...(typeof p.width === 'number' ? { medianWidth: p.width } : {}),
                        ...(p.lineStyle ? { medianLineStyle: p.lineStyle } : {}),
                      })
                    }
                  />
                </div>
              </div>

              {/* 9 Pitchfork Levels */}
              {pitchforkCfg.levels.map((lvl, idx) => (
                <div key={`pf-lvl-${idx}`} className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={lvl.enabled}
                      onClick={() =>
                        updatePitchforkConfig({
                          levels: pitchforkCfg.levels.map((l, i) =>
                            i === idx ? { ...l, enabled: !l.enabled } : l
                          ),
                        })
                      }
                      className={`w-[18px] h-[18px] rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                        lvl.enabled
                          ? isDarkTheme
            ? 'bg-[#d4d4d4]/18 border-[#d4d4d4]/28 text-[#fb923c]'
            : 'bg-[#f0f0f0]/92 border-[#d4d4d4] text-[#ea580c]'
                          : isDarkTheme
                            ? 'bg-transparent border-[#363a45]'
                            : 'bg-transparent border-[#e5e5e5]'
                      }`}
                    >
                      {lvl.enabled && <Check className="w-3.5 h-3.5 stroke-[1]" />}
                    </button>

                    <input
                      type="number"
                      step="any"
                      disabled={!lvl.enabled}
                      value={Number.isFinite(lvl.ratio) ? lvl.ratio : ''}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (!Number.isFinite(v)) return;
                        updatePitchforkConfig({
                          levels: pitchforkCfg.levels.map((l, i) =>
                            i === idx ? { ...l, ratio: v } : l
                          ),
                        });
                      }}
                      className={`flex-1 min-w-0 max-w-[136px] h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${
                        lvl.enabled
                          ? controlBorderCls
                          : isDarkTheme
                            ? 'bg-[#1e222d] border-[#2a2e39] text-[#737373]'
                            : 'bg-[#f0f0f0] border-[#e5e5e5] text-[#737373]'
                      }`}
                    />
                  </div>

                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="line"
                      showOpacity={false}
                      showWidth
                      showLineStyle
                      disabled={!lvl.enabled}
                      value={lvl.color}
                      width={lvl.width}
                      lineStyle={lvl.lineStyle}
                      title={`Warna Level ${lvl.ratio}`}
                      modalTitle={`WARNA LEVEL ${lvl.ratio}`}
                      onCommit={(p) =>
                        updatePitchforkConfig({
                          levels: pitchforkCfg.levels.map((l, i) =>
                            i === idx
                              ? {
                                  ...l,
                                  color: p.color,
                                  width: p.width ?? l.width,
                                  lineStyle: p.lineStyle ?? l.lineStyle,
                                }
                              : l
                          ),
                        })
                      }
                    />
                  </div>
                </div>
              ))}

              {/* Gunakan satu warna */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[14px] font-normal">
                  Gunakan satu warna
                </span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="oneColor"
                    allowMultiColorReset
                    isOneColorActive={Boolean(pitchforkCfg.useOneColor)}
                    onToggleMultiColor={() => updatePitchforkConfig({ useOneColor: false })}
                    value={pitchforkCfg.oneColor || '#ea580c'}
                    onChange={(c) => updatePitchforkConfig({ useOneColor: true, oneColor: c })}
                    title="Pilih satu warna untuk semua garis"
                    modalTitle="WARNA TUNGGAL PITCHFORK"
                  />
                </div>
              </div>

              {/* Latar */}
              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={pitchforkCfg.showBackground}
                  onChange={(checked) => updatePitchforkConfig({ showBackground: checked })}
                  label="Latar"
                  isDarkTheme={isDarkTheme}
                />

                <div
                  className={`${RIGHT_COL_CLS} flex items-center gap-2.5 h-10 ${
                    !pitchforkCfg.showBackground ? 'opacity-40' : ''
                  }`}
                >
                  <div className="relative flex-1 h-4 flex items-center">
                    <div
                      className="w-full h-2.5 rounded-full border border-[#e5e5e5] dark:border-[#363a45] overflow-hidden relative pointer-events-none"
                      style={{
                        backgroundImage:
                          'repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)',
                        backgroundSize: '8px 8px',
                      }}
                    >
                      <div
                        className="absolute inset-0 rounded-full"
                        style={{
                          background: `linear-gradient(90deg, rgba(19, 23, 34, 0.12) 0%, #737373 ${Math.round(
                            (pitchforkCfg.backgroundOpacity ?? 0.08) * 100
                          )}%, #131722 100%)`,
                          opacity: Math.max(0.25, pitchforkCfg.backgroundOpacity ?? 0.08),
                        }}
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      disabled={!pitchforkCfg.showBackground}
                      value={Math.round((pitchforkCfg.backgroundOpacity ?? 0.16) * 100)}
                      onChange={(e) =>
                        updatePitchforkConfig({ backgroundOpacity: Number(e.target.value) / 100 })
                      }
                      aria-label="Transparansi Latar Pitchfork"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                    <span
                      className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full fintech-knob border-2 border-[#ea580c]"
                      style={{
                        left: `${Math.round((pitchforkCfg.backgroundOpacity ?? 0.16) * 100)}%`,
                      }}
                    />
                  </div>
                  <span className="text-[12px] font-mono-num w-9 text-right shrink-0 tabular-nums text-[#737373] dark:text-[#8a8a8a]">
                    {Math.round((pitchforkCfg.backgroundOpacity ?? 0.16) * 100)}%
                  </span>
                </div>
              </div>

              {/* Corak (Pitchfork Mode Dropdown — hidden for Pitchfan) */}
              {!isPitchfanTool && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Corak</span>
                  <ThemedDropdown
                    value={pitchforkCfg.styleType}
                    isDarkTheme={isDarkTheme}
                    className={RIGHT_COL_CLS}
                    options={[
                      { value: 'original', label: 'Original' },
                      { value: 'schiff', label: 'Schiff' },
                      { value: 'modified_schiff', label: 'Schiff Termodifikasi' },
                      { value: 'inside', label: 'Di Dalam' },
                    ]}
                    onChange={(val) =>
                      updatePitchforkConfig({ styleType: val as PitchforkStyleType })
                    }
                  />
                </div>
              )}
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED FIB ZONA WAKTU & FIB WAKTU BERBASIS TREN) */}
          {activeTab === 'style' && isFibTimeTool && (
              <div className="space-y-4">
                {tid === 'fib_trend_time' && (
                  <div className="flex items-center justify-between gap-3">
                    <TvCheckbox
                      checked={fibTimeCfg.trendLineEnabled}
                      onChange={(checked) => updateFibTimeConfig({ trendLineEnabled: checked })}
                      label="Garis tren"
                      isDarkTheme={isDarkTheme}
                    />
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        variant="line"
                        showOpacity={false}
                        showWidth
                        showLineStyle
                        disabled={!fibTimeCfg.trendLineEnabled}
                        value={fibTimeCfg.trendLineColor}
                        width={fibTimeCfg.trendLineWidth}
                        lineStyle={fibTimeCfg.trendLineStyle}
                        title="Garis tren Fib"
                        modalTitle="GARIS TREN FIB"
                        onCommit={(p) =>
                          updateFibTimeConfig({
                            trendLineColor: p.color,
                            ...(typeof p.width === 'number' ? { trendLineWidth: p.width } : {}),
                            ...(p.lineStyle ? { trendLineStyle: p.lineStyle } : {}),
                          })
                        }
                      />
                    </div>
                  </div>
                )}

                {fibTimeCfg.levels.map((lvl, idx) => (
                  <div key={`ft-lvl-${idx}`} className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={lvl.enabled}
                        onClick={() =>
                          updateFibTimeConfig({
                            levels: fibTimeCfg.levels.map((l, i) =>
                              i === idx ? { ...l, enabled: !l.enabled } : l
                            ),
                          })
                        }
                        className={`w-[18px] h-[18px] rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                          lvl.enabled
                            ? isDarkTheme
            ? 'bg-[#d4d4d4]/18 border-[#d4d4d4]/28 text-[#fb923c]'
            : 'bg-[#f0f0f0]/92 border-[#d4d4d4] text-[#ea580c]'
                            : isDarkTheme
                              ? 'bg-transparent border-[#363a45]'
                              : 'bg-transparent border-[#e5e5e5]'
                        }`}
                      >
                        {lvl.enabled && <Check className="w-3.5 h-3.5 stroke-[1]" />}
                      </button>
                      <input
                        type="number"
                        step="any"
                        disabled={!lvl.enabled}
                        value={Number.isFinite(lvl.ratio) ? lvl.ratio : ''}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isFinite(v)) return;
                          updateFibTimeConfig({
                            levels: fibTimeCfg.levels.map((l, i) =>
                              i === idx ? { ...l, ratio: v } : l
                            ),
                          });
                        }}
                        className={`flex-1 min-w-0 max-w-[136px] h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${
                          lvl.enabled
                            ? controlBorderCls
                            : isDarkTheme
                              ? 'bg-[#1e222d] border-[#2a2e39] text-[#737373]'
                              : 'bg-[#f0f0f0] border-[#e5e5e5] text-[#737373]'
                        }`}
                      />
                    </div>
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        variant="line"
                        showOpacity={false}
                        showWidth
                        showLineStyle
                        disabled={!lvl.enabled}
                        value={lvl.color}
                        width={lvl.width}
                        lineStyle={lvl.lineStyle}
                        title={`Warna Level ${lvl.ratio}`}
                        modalTitle={`WARNA LEVEL ${lvl.ratio}`}
                        onCommit={(p) =>
                          updateFibTimeConfig({
                            levels: fibTimeCfg.levels.map((l, i) =>
                              i === idx
                                ? {
                                    ...l,
                                    color: p.color,
                                    width: p.width ?? l.width,
                                    lineStyle: p.lineStyle ?? l.lineStyle,
                                  }
                                : l
                            ),
                          })
                        }
                      />
                    </div>
                  </div>
                ))}

                {/* Gunakan satu warna */}
                <div className="flex items-center justify-between gap-3 pt-1">
                  <span className="text-[14px] font-normal">Gunakan satu warna</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="oneColor"
                      allowMultiColorReset
                      isOneColorActive={Boolean(fibTimeCfg.useOneColor)}
                      onToggleMultiColor={() => updateFibTimeConfig({ useOneColor: false })}
                      value={fibTimeCfg.oneColor || '#ea580c'}
                      onChange={(c) => updateFibTimeConfig({ useOneColor: true, oneColor: c })}
                      title="Pilih satu warna"
                      modalTitle="WARNA TUNGGAL"
                    />
                  </div>
                </div>

                {/* Latar */}
                <div className="flex items-center justify-between gap-3">
                  <TvCheckbox
                    checked={fibTimeCfg.showBackground}
                    onChange={(checked) => updateFibTimeConfig({ showBackground: checked })}
                    label="Latar"
                    isDarkTheme={isDarkTheme}
                  />
                  <div className={`${RIGHT_COL_CLS} flex items-center gap-2.5 h-10 ${!fibTimeCfg.showBackground ? 'opacity-40' : ''}`}>
                    <div className="relative flex-1 h-4 flex items-center">
                      <div
                        className="w-full h-2.5 rounded-full border border-[#e5e5e5] dark:border-[#363a45] overflow-hidden relative pointer-events-none"
                        style={{
                          backgroundImage: 'repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)',
                          backgroundSize: '8px 8px',
                        }}
                      >
                        <div
                          className="absolute inset-0 rounded-full"
                          style={{
                            background: `linear-gradient(90deg, rgba(19, 23, 34, 0.12) 0%, #737373 ${Math.round(fibTimeCfg.backgroundOpacity * 100)}%, #131722 100%)`,
                            opacity: Math.max(0.25, fibTimeCfg.backgroundOpacity),
                          }}
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        disabled={!fibTimeCfg.showBackground}
                        value={Math.round(fibTimeCfg.backgroundOpacity * 100)}
                        onChange={(e) => updateFibTimeConfig({ backgroundOpacity: Number(e.target.value) / 100 })}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                      <span
                        className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full fintech-knob border-2 border-[#ea580c]"
                        style={{ left: `${Math.round(fibTimeCfg.backgroundOpacity * 100)}%` }}
                      />
                    </div>
                    <span className="text-[12px] font-mono-num w-9 text-right shrink-0 tabular-nums text-[#737373] dark:text-[#8a8a8a]">
                      {Math.round(fibTimeCfg.backgroundOpacity * 100)}%
                    </span>
                  </div>
                </div>

                {/* Label */}
                <div className="flex items-center justify-between gap-3">
                  <TvCheckbox
                    checked={fibTimeCfg.showLabels}
                    onChange={(checked) => updateFibTimeConfig({ showLabels: checked })}
                    label="Label"
                    isDarkTheme={isDarkTheme}
                  />
                  <div className={`${RIGHT_COL_CLS} grid grid-cols-2 gap-1.5`}>
                    <ThemedDropdown
                      value={fibTimeCfg.labelsHAlign}
                      isDarkTheme={isDarkTheme}
                      className="w-full"
                      options={[
                        { value: 'left', label: 'Kiri' },
                        { value: 'center', label: 'Tengah' },
                        { value: 'right', label: 'Kanan' },
                      ]}
                      onChange={(val) => updateFibTimeConfig({ labelsHAlign: val as 'left' | 'center' | 'right' })}
                    />
                    <ThemedDropdown
                      value={fibTimeCfg.labelsVAlign}
                      isDarkTheme={isDarkTheme}
                      className="w-full"
                      options={[
                        { value: 'top', label: 'Teratas' },
                        { value: 'middle', label: 'Tengah' },
                        { value: 'bottom', label: 'Dasar' },
                      ]}
                      onChange={(val) => updateFibTimeConfig({ labelsVAlign: val as 'top' | 'middle' | 'bottom' })}
                    />
                  </div>
                </div>
              </div>
          )}

          {/* TAB 1: CORAK (DEDICATED FIB KIPAS RESISTEN KECEPATAN) */}
          {activeTab === 'style' && isFibSpeedFanTool && (
            <div className="space-y-5">
              <div className="space-y-3.5">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                  LEVEL HARGA
                </span>
                {fibSpeedFanCfg.priceLevels.map((lvl: SimpleColorLevel, idx: number) => (
                  <div key={`fsf-p-${idx}`} className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={lvl.enabled}
                        onClick={() =>
                          updateFibSpeedFanConfig({
                            priceLevels: fibSpeedFanCfg.priceLevels.map((l, i) =>
                              i === idx ? { ...l, enabled: !l.enabled } : l
                            ),
                          })
                        }
                        className={`w-[18px] h-[18px] rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                          lvl.enabled
                            ? isDarkTheme
            ? 'bg-[#d4d4d4]/18 border-[#d4d4d4]/28 text-[#fb923c]'
            : 'bg-[#f0f0f0]/92 border-[#d4d4d4] text-[#ea580c]'
                            : isDarkTheme
                              ? 'bg-transparent border-[#363a45]'
                              : 'bg-transparent border-[#e5e5e5]'
                        }`}
                      >
                        {lvl.enabled && <Check className="w-3.5 h-3.5 stroke-[1]" />}
                      </button>
                      <input
                        type="number"
                        step="any"
                        disabled={!lvl.enabled}
                        value={Number.isFinite(lvl.ratio) ? lvl.ratio : ''}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isFinite(v)) return;
                          updateFibSpeedFanConfig({
                            priceLevels: fibSpeedFanCfg.priceLevels.map((l, i) =>
                              i === idx ? { ...l, ratio: v } : l
                            ),
                          });
                        }}
                        className={`flex-1 min-w-0 max-w-[136px] h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${
                          lvl.enabled ? controlBorderCls : 'opacity-50 ' + controlBorderCls
                        }`}
                      />
                    </div>
                    <div className={`${RIGHT_COL_CLS} ${!lvl.enabled ? 'opacity-50' : ''}`}>
                      <ColorPickerButton
                        fullWidth
                        disabled={!lvl.enabled}
                        value={lvl.color}
                        onChange={(c) =>
                          updateFibSpeedFanConfig({
                            priceLevels: fibSpeedFanCfg.priceLevels.map((l, i) =>
                              i === idx ? { ...l, color: c } : l
                            ),
                          })
                        }
                        title={`Warna ${lvl.ratio}`}
                        modalTitle={`WARNA LEVEL ${lvl.ratio}`}
                      />
                    </div>
                  </div>
                ))}
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={fibSpeedFanCfg.leftLabels}
                    onChange={(checked) => updateFibSpeedFanConfig({ leftLabels: checked })}
                    label="Label Kiri"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={fibSpeedFanCfg.rightLabels}
                    onChange={(checked) => updateFibSpeedFanConfig({ rightLabels: checked })}
                    label="Label Kanan"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
              </div>

              <div className={`pt-4 border-t ${rowDividerCls} space-y-3.5`}>
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                  LEVEL WAKTU
                </span>
                {fibSpeedFanCfg.timeLevels.map((lvl: SimpleColorLevel, idx: number) => (
                  <div key={`fsf-t-${idx}`} className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={lvl.enabled}
                        onClick={() =>
                          updateFibSpeedFanConfig({
                            timeLevels: fibSpeedFanCfg.timeLevels.map((l, i) =>
                              i === idx ? { ...l, enabled: !l.enabled } : l
                            ),
                          })
                        }
                        className={`w-[18px] h-[18px] rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                          lvl.enabled
                            ? isDarkTheme
            ? 'bg-[#d4d4d4]/18 border-[#d4d4d4]/28 text-[#fb923c]'
            : 'bg-[#f0f0f0]/92 border-[#d4d4d4] text-[#ea580c]'
                            : isDarkTheme
                              ? 'bg-transparent border-[#363a45]'
                              : 'bg-transparent border-[#e5e5e5]'
                        }`}
                      >
                        {lvl.enabled && <Check className="w-3.5 h-3.5 stroke-[1]" />}
                      </button>
                      <input
                        type="number"
                        step="any"
                        disabled={!lvl.enabled}
                        value={Number.isFinite(lvl.ratio) ? lvl.ratio : ''}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isFinite(v)) return;
                          updateFibSpeedFanConfig({
                            timeLevels: fibSpeedFanCfg.timeLevels.map((l, i) =>
                              i === idx ? { ...l, ratio: v } : l
                            ),
                          });
                        }}
                        className={`flex-1 min-w-0 max-w-[136px] h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${
                          lvl.enabled ? controlBorderCls : 'opacity-50 ' + controlBorderCls
                        }`}
                      />
                    </div>
                    <div className={`${RIGHT_COL_CLS} ${!lvl.enabled ? 'opacity-50' : ''}`}>
                      <ColorPickerButton
                        fullWidth
                        disabled={!lvl.enabled}
                        value={lvl.color}
                        onChange={(c) =>
                          updateFibSpeedFanConfig({
                            timeLevels: fibSpeedFanCfg.timeLevels.map((l, i) =>
                              i === idx ? { ...l, color: c } : l
                            ),
                          })
                        }
                        title={`Warna ${lvl.ratio}`}
                        modalTitle={`WARNA LEVEL ${lvl.ratio}`}
                      />
                    </div>
                  </div>
                ))}
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={fibSpeedFanCfg.topLabels}
                    onChange={(checked) => updateFibSpeedFanConfig({ topLabels: checked })}
                    label="Label Teratas"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={fibSpeedFanCfg.bottomLabels}
                    onChange={(checked) => updateFibSpeedFanConfig({ bottomLabels: checked })}
                    label="Label Dasar"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
              </div>

              <div className={`pt-4 border-t ${rowDividerCls} space-y-4`}>
                {/* Gunakan satu warna */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Gunakan satu warna</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="oneColor"
                      allowMultiColorReset
                      isOneColorActive={Boolean(fibSpeedFanCfg.useOneColor)}
                      onToggleMultiColor={() => updateFibSpeedFanConfig({ useOneColor: false })}
                      value={fibSpeedFanCfg.oneColor || '#ea580c'}
                      onChange={(c) => updateFibSpeedFanConfig({ useOneColor: true, oneColor: c })}
                      title="Pilih satu warna"
                      modalTitle="WARNA TUNGGAL"
                    />
                  </div>
                </div>

                {/* Latar */}
                <div className="flex items-center justify-between gap-3">
                  <TvCheckbox
                    checked={fibSpeedFanCfg.showBackground}
                    onChange={(checked) => updateFibSpeedFanConfig({ showBackground: checked })}
                    label="Latar"
                    isDarkTheme={isDarkTheme}
                  />
                  <div className={`${RIGHT_COL_CLS} flex items-center gap-2.5 h-10 ${!fibSpeedFanCfg.showBackground ? 'opacity-40' : ''}`}>
                    <div className="relative flex-1 h-4 flex items-center">
                      <div
                        className="w-full h-2.5 rounded-full border border-[#e5e5e5] dark:border-[#363a45] overflow-hidden relative pointer-events-none"
                        style={{
                          backgroundImage: 'repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)',
                          backgroundSize: '8px 8px',
                        }}
                      >
                        <div
                          className="absolute inset-0 rounded-full"
                          style={{
                            background: `linear-gradient(90deg, rgba(19, 23, 34, 0.12) 0%, #737373 ${Math.round(fibSpeedFanCfg.backgroundOpacity * 100)}%, #131722 100%)`,
                            opacity: Math.max(0.25, fibSpeedFanCfg.backgroundOpacity),
                          }}
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        disabled={!fibSpeedFanCfg.showBackground}
                        value={Math.round(fibSpeedFanCfg.backgroundOpacity * 100)}
                        onChange={(e) => updateFibSpeedFanConfig({ backgroundOpacity: Number(e.target.value) / 100 })}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                      <span
                        className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full fintech-knob border-2 border-[#ea580c]"
                        style={{ left: `${Math.round(fibSpeedFanCfg.backgroundOpacity * 100)}%` }}
                      />
                    </div>
                    <span className="text-[12px] font-mono-num w-9 text-right shrink-0 tabular-nums text-[#737373] dark:text-[#8a8a8a]">
                      {Math.round(fibSpeedFanCfg.backgroundOpacity * 100)}%
                    </span>
                  </div>
                </div>

                {/* Grid */}
                <div className="flex items-center justify-between gap-3">
                  <TvCheckbox
                    checked={fibSpeedFanCfg.showGrid}
                    onChange={(checked) => updateFibSpeedFanConfig({ showGrid: checked })}
                    label="Grid"
                    isDarkTheme={isDarkTheme}
                  />
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="line"
                      showOpacity={false}
                      showWidth
                      showLineStyle
                      disabled={!fibSpeedFanCfg.showGrid}
                      value={fibSpeedFanCfg.gridColor}
                      width={fibSpeedFanCfg.gridWidth}
                      lineStyle={fibSpeedFanCfg.gridLineStyle}
                      title="Warna & Gaya Grid"
                      modalTitle="WARNA GRID"
                      onCommit={(p) =>
                        updateFibSpeedFanConfig({
                          gridColor: p.color,
                          ...(typeof p.width === 'number' ? { gridWidth: p.width } : {}),
                          ...(p.lineStyle ? { gridLineStyle: p.lineStyle } : {}),
                        })
                      }
                    />
                  </div>
                </div>

                {/* Membalik */}
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={fibSpeedFanCfg.reverse}
                    onChange={(checked) => updateFibSpeedFanConfig({ reverse: checked })}
                    label="Membalik"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED FIB LINGKARAN / BUSUR / BAJI LAYOUT) */}
          {activeTab === 'style' && isFibGeoShapeTool && (
            <div className="space-y-4">
              {/* Garis tren / Garis Tren */}
              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={fibGeoShapeCfg.trendLineEnabled}
                  onChange={(checked) => updateFibGeoShapeConfig({ trendLineEnabled: checked })}
                  label={tid === 'fib_wedge' ? 'Garis Tren' : 'Garis tren'}
                  isDarkTheme={isDarkTheme}
                />
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="line"
                    showOpacity={false}
                    showWidth
                    showLineStyle
                    disabled={!fibGeoShapeCfg.trendLineEnabled}
                    value={fibGeoShapeCfg.trendLineColor}
                    width={fibGeoShapeCfg.trendLineWidth}
                    lineStyle={fibGeoShapeCfg.trendLineStyle}
                    title="Garis tren"
                    modalTitle="WARNA GARIS TREN"
                    onCommit={(p) =>
                      updateFibGeoShapeConfig({
                        trendLineColor: p.color,
                        ...(typeof p.width === 'number' ? { trendLineWidth: p.width } : {}),
                        ...(p.lineStyle ? { trendLineStyle: p.lineStyle } : {}),
                      })
                    }
                  />
                </div>
              </div>

              {/* 11 Ratio Levels */}
              {fibGeoShapeCfg.levels.map((lvl: StyledRatioLevel, idx: number) => (
                <div key={`fgs-lvl-${idx}`} className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 flex-1 min-w-0">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={lvl.enabled}
                      onClick={() =>
                        updateFibGeoShapeConfig({
                          levels: fibGeoShapeCfg.levels.map((l, i) =>
                            i === idx ? { ...l, enabled: !l.enabled } : l
                          ),
                        })
                      }
                      className={`w-[18px] h-[18px] rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                        lvl.enabled
                          ? isDarkTheme
            ? 'bg-[#d4d4d4]/18 border-[#d4d4d4]/28 text-[#fb923c]'
            : 'bg-[#f0f0f0]/92 border-[#d4d4d4] text-[#ea580c]'
                          : isDarkTheme
                            ? 'bg-transparent border-[#363a45]'
                            : 'bg-transparent border-[#e5e5e5]'
                      }`}
                    >
                      {lvl.enabled && <Check className="w-3.5 h-3.5 stroke-[1]" />}
                    </button>
                    <input
                      type="number"
                      step="any"
                      disabled={!lvl.enabled}
                      value={Number.isFinite(lvl.ratio) ? lvl.ratio : ''}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (!Number.isFinite(v)) return;
                        updateFibGeoShapeConfig({
                          levels: fibGeoShapeCfg.levels.map((l, i) =>
                            i === idx ? { ...l, ratio: v } : l
                          ),
                        });
                      }}
                      className={`flex-1 min-w-0 max-w-[136px] h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${
                        lvl.enabled ? controlBorderCls : 'opacity-50 ' + controlBorderCls
                      }`}
                    />
                  </div>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="line"
                      showOpacity={false}
                      showWidth
                      showLineStyle
                      disabled={!lvl.enabled}
                      value={lvl.color}
                      width={lvl.width}
                      lineStyle={lvl.lineStyle}
                      title={`Warna Level ${lvl.ratio}`}
                      modalTitle={`WARNA LEVEL ${lvl.ratio}`}
                      onCommit={(p) =>
                        updateFibGeoShapeConfig({
                          levels: fibGeoShapeCfg.levels.map((l, i) =>
                            i === idx
                              ? {
                                  ...l,
                                  color: p.color,
                                  width: p.width ?? l.width,
                                  lineStyle: p.lineStyle ?? l.lineStyle,
                                }
                              : l
                          ),
                        })
                      }
                    />
                  </div>
                </div>
              ))}

              {/* Gunakan satu warna */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[14px] font-normal">Gunakan satu warna</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="oneColor"
                    allowMultiColorReset
                    isOneColorActive={Boolean(fibGeoShapeCfg.useOneColor)}
                    onToggleMultiColor={() => updateFibGeoShapeConfig({ useOneColor: false })}
                    value={fibGeoShapeCfg.oneColor || '#ea580c'}
                    onChange={(c) => updateFibGeoShapeConfig({ useOneColor: true, oneColor: c })}
                    title="Pilih satu warna"
                    modalTitle="WARNA TUNGGAL"
                  />
                </div>
              </div>

              {/* Latar / Latar Belakang */}
              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={fibGeoShapeCfg.showBackground}
                  onChange={(checked) => updateFibGeoShapeConfig({ showBackground: checked })}
                  label={tid === 'fib_wedge' ? 'Latar Belakang' : 'Latar'}
                  isDarkTheme={isDarkTheme}
                />
                <div className={`${RIGHT_COL_CLS} flex items-center gap-2.5 h-10 ${!fibGeoShapeCfg.showBackground ? 'opacity-40' : ''}`}>
                  <div className="relative flex-1 h-4 flex items-center">
                    <div
                      className="w-full h-2.5 rounded-full border border-[#e5e5e5] dark:border-[#363a45] overflow-hidden relative pointer-events-none"
                      style={{
                        backgroundImage: 'repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)',
                        backgroundSize: '8px 8px',
                      }}
                    >
                      <div
                        className="absolute inset-0 rounded-full"
                        style={{
                          background: `linear-gradient(90deg, rgba(19, 23, 34, 0.12) 0%, #737373 ${Math.round(fibGeoShapeCfg.backgroundOpacity * 100)}%, #131722 100%)`,
                          opacity: Math.max(0.25, fibGeoShapeCfg.backgroundOpacity),
                        }}
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      disabled={!fibGeoShapeCfg.showBackground}
                      value={Math.round(fibGeoShapeCfg.backgroundOpacity * 100)}
                      onChange={(e) => updateFibGeoShapeConfig({ backgroundOpacity: Number(e.target.value) / 100 })}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                    <span
                      className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full fintech-knob border-2 border-[#ea580c]"
                      style={{ left: `${Math.round(fibGeoShapeCfg.backgroundOpacity * 100)}%` }}
                    />
                  </div>
                  <span className="text-[12px] font-mono-num w-9 text-right shrink-0 tabular-nums text-[#737373] dark:text-[#8a8a8a]">
                    {Math.round(fibGeoShapeCfg.backgroundOpacity * 100)}%
                  </span>
                </div>
              </div>

              {/* Level-Level / Level */}
              <div className="min-h-[40px] flex items-center">
                <TvCheckbox
                  checked={fibGeoShapeCfg.showLevels}
                  onChange={(checked) => updateFibGeoShapeConfig({ showLevels: checked })}
                  label={tid === 'fib_wedge' ? 'Level' : 'Level-Level'}
                  isDarkTheme={isDarkTheme}
                />
              </div>

              {tid === 'fib_circles' && (
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={fibGeoShapeCfg.coeffsAsPercent}
                    onChange={(checked) => updateFibGeoShapeConfig({ coeffsAsPercent: checked })}
                    label="Koefisien Sebagai Persen"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
              )}

              {tid === 'fib_arcs' && (
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={fibGeoShapeCfg.fullCircles}
                    onChange={(checked) => updateFibGeoShapeConfig({ fullCircles: checked })}
                    label="Lingkaran Penuh"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
              )}
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED FIB SPIRAL LAYOUT) */}
          {activeTab === 'style' && isFibSpiralTool && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Garis</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="line"
                    showOpacity
                    showWidth
                    showLineStyle
                    value={draft.color || '#ea580c'}
                    opacity={draft.lineOpacity ?? 1}
                    width={draft.width || 1}
                    lineStyle={draft.lineStyle || 'SOLID'}
                    title="Warna Fib Spiral"
                    modalTitle="WARNA FIB SPIRAL"
                    onCommit={(p) =>
                      commitDraft({
                        ...draft,
                        color: p.color,
                        lineOpacity: p.opacity ?? 1,
                        width: p.width ?? draft.width,
                        lineStyle: p.lineStyle ?? draft.lineStyle,
                      })
                    }
                  />
                </div>
              </div>

              <div className="min-h-[40px] flex items-center">
                <TvCheckbox
                  checked={fibSpiralCfg.counterClockwise}
                  onChange={(checked) => updateFibSpiralConfig({ counterClockwise: checked })}
                  label="Berlawanan arah jarum jam"
                  isDarkTheme={isDarkTheme}
                />
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED KOTAK GANN LAYOUT) */}
          {activeTab === 'style' && isGannBoxTool && (
            <div className="space-y-5">
              <div className="space-y-3.5">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                  LEVEL HARGA
                </span>
                {gannBoxCfg.priceLevels.map((lvl: SimpleColorLevel, idx: number) => (
                  <div key={`gb-p-${idx}`} className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={lvl.enabled}
                        onClick={() =>
                          updateGannBoxConfig({
                            priceLevels: gannBoxCfg.priceLevels.map((l, i) =>
                              i === idx ? { ...l, enabled: !l.enabled } : l
                            ),
                          })
                        }
                        className={`w-[18px] h-[18px] rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                          lvl.enabled
                            ? isDarkTheme
            ? 'bg-[#d4d4d4]/18 border-[#d4d4d4]/28 text-[#fb923c]'
            : 'bg-[#f0f0f0]/92 border-[#d4d4d4] text-[#ea580c]'
                            : isDarkTheme
                              ? 'bg-transparent border-[#363a45]'
                              : 'bg-transparent border-[#e5e5e5]'
                        }`}
                      >
                        {lvl.enabled && <Check className="w-3.5 h-3.5 stroke-[1]" />}
                      </button>
                      <input
                        type="number"
                        step="any"
                        disabled={!lvl.enabled}
                        value={Number.isFinite(lvl.ratio) ? lvl.ratio : ''}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isFinite(v)) return;
                          updateGannBoxConfig({
                            priceLevels: gannBoxCfg.priceLevels.map((l, i) =>
                              i === idx ? { ...l, ratio: v } : l
                            ),
                          });
                        }}
                        className={`flex-1 min-w-0 max-w-[136px] h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${
                          lvl.enabled ? controlBorderCls : 'opacity-50 ' + controlBorderCls
                        }`}
                      />
                    </div>
                    <div className={`${RIGHT_COL_CLS} ${!lvl.enabled ? 'opacity-50' : ''}`}>
                      <ColorPickerButton
                        fullWidth
                        disabled={!lvl.enabled}
                        value={lvl.color}
                        onChange={(c) =>
                          updateGannBoxConfig({
                            priceLevels: gannBoxCfg.priceLevels.map((l, i) =>
                              i === idx ? { ...l, color: c } : l
                            ),
                          })
                        }
                        title={`Warna ${lvl.ratio}`}
                        modalTitle={`WARNA LEVEL ${lvl.ratio}`}
                      />
                    </div>
                  </div>
                ))}
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={gannBoxCfg.leftLabels}
                    onChange={(checked) => updateGannBoxConfig({ leftLabels: checked })}
                    label="Label Kiri"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={gannBoxCfg.rightLabels}
                    onChange={(checked) => updateGannBoxConfig({ rightLabels: checked })}
                    label="Label Kanan"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
              </div>

              <div className={`pt-4 border-t ${rowDividerCls} space-y-3.5`}>
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                  LEVEL WAKTU
                </span>
                {gannBoxCfg.timeLevels.map((lvl: SimpleColorLevel, idx: number) => (
                  <div key={`gb-t-${idx}`} className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={lvl.enabled}
                        onClick={() =>
                          updateGannBoxConfig({
                            timeLevels: gannBoxCfg.timeLevels.map((l, i) =>
                              i === idx ? { ...l, enabled: !l.enabled } : l
                            ),
                          })
                        }
                        className={`w-[18px] h-[18px] rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                          lvl.enabled
                            ? isDarkTheme
            ? 'bg-[#d4d4d4]/18 border-[#d4d4d4]/28 text-[#fb923c]'
            : 'bg-[#f0f0f0]/92 border-[#d4d4d4] text-[#ea580c]'
                            : isDarkTheme
                              ? 'bg-transparent border-[#363a45]'
                              : 'bg-transparent border-[#e5e5e5]'
                        }`}
                      >
                        {lvl.enabled && <Check className="w-3.5 h-3.5 stroke-[1]" />}
                      </button>
                      <input
                        type="number"
                        step="any"
                        disabled={!lvl.enabled}
                        value={Number.isFinite(lvl.ratio) ? lvl.ratio : ''}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!Number.isFinite(v)) return;
                          updateGannBoxConfig({
                            timeLevels: gannBoxCfg.timeLevels.map((l, i) =>
                              i === idx ? { ...l, ratio: v } : l
                            ),
                          });
                        }}
                        className={`flex-1 min-w-0 max-w-[136px] h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${
                          lvl.enabled ? controlBorderCls : 'opacity-50 ' + controlBorderCls
                        }`}
                      />
                    </div>
                    <div className={`${RIGHT_COL_CLS} ${!lvl.enabled ? 'opacity-50' : ''}`}>
                      <ColorPickerButton
                        fullWidth
                        disabled={!lvl.enabled}
                        value={lvl.color}
                        onChange={(c) =>
                          updateGannBoxConfig({
                            timeLevels: gannBoxCfg.timeLevels.map((l, i) =>
                              i === idx ? { ...l, color: c } : l
                            ),
                          })
                        }
                        title={`Warna ${lvl.ratio}`}
                        modalTitle={`WARNA LEVEL ${lvl.ratio}`}
                      />
                    </div>
                  </div>
                ))}
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={gannBoxCfg.topLabels}
                    onChange={(checked) => updateGannBoxConfig({ topLabels: checked })}
                    label="Label Teratas"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={gannBoxCfg.bottomLabels}
                    onChange={(checked) => updateGannBoxConfig({ bottomLabels: checked })}
                    label="Label Dasar"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
              </div>

              <div className={`pt-4 border-t ${rowDividerCls} space-y-4`}>
                {/* Latar */}
                <div className="flex items-center justify-between gap-3">
                  <TvCheckbox
                    checked={gannBoxCfg.showBackground}
                    onChange={(checked) => updateGannBoxConfig({ showBackground: checked })}
                    label="Latar"
                    isDarkTheme={isDarkTheme}
                  />
                  <div className={`${RIGHT_COL_CLS} flex items-center gap-2.5 h-10 ${!gannBoxCfg.showBackground ? 'opacity-40' : ''}`}>
                    <div className="relative flex-1 h-4 flex items-center">
                      <div
                        className="w-full h-2.5 rounded-full border border-[#e5e5e5] dark:border-[#363a45] overflow-hidden relative pointer-events-none"
                        style={{
                          backgroundImage: 'repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)',
                          backgroundSize: '8px 8px',
                        }}
                      >
                        <div
                          className="absolute inset-0 rounded-full"
                          style={{
                            background: `linear-gradient(90deg, rgba(19, 23, 34, 0.12) 0%, #737373 ${Math.round(gannBoxCfg.backgroundOpacity * 100)}%, #131722 100%)`,
                            opacity: Math.max(0.25, gannBoxCfg.backgroundOpacity),
                          }}
                        />
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={5}
                        disabled={!gannBoxCfg.showBackground}
                        value={Math.round(gannBoxCfg.backgroundOpacity * 100)}
                        onChange={(e) => updateGannBoxConfig({ backgroundOpacity: Number(e.target.value) / 100 })}
                        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                      />
                      <span
                        className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full fintech-knob border-2 border-[#ea580c]"
                        style={{ left: `${Math.round(gannBoxCfg.backgroundOpacity * 100)}%` }}
                      />
                    </div>
                    <span className="text-[12px] font-mono-num w-9 text-right shrink-0 tabular-nums text-[#737373] dark:text-[#8a8a8a]">
                      {Math.round(gannBoxCfg.backgroundOpacity * 100)}%
                    </span>
                  </div>
                </div>

                {/* Gunakan satu warna */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Gunakan satu warna</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="oneColor"
                      allowMultiColorReset
                      isOneColorActive={Boolean(gannBoxCfg.useOneColor)}
                      onToggleMultiColor={() => updateGannBoxConfig({ useOneColor: false })}
                      value={gannBoxCfg.oneColor || '#ea580c'}
                      onChange={(c) => updateGannBoxConfig({ useOneColor: true, oneColor: c })}
                      title="Pilih satu warna"
                      modalTitle="WARNA TUNGGAL"
                    />
                  </div>
                </div>

                {/* Sudut-Sudut */}
                <div className="flex items-center justify-between gap-3">
                  <TvCheckbox
                    checked={gannBoxCfg.showAngles}
                    onChange={(checked) => updateGannBoxConfig({ showAngles: checked })}
                    label="Sudut-Sudut"
                    isDarkTheme={isDarkTheme}
                  />
                  <div className={`${RIGHT_COL_CLS} ${!gannBoxCfg.showAngles ? 'opacity-50' : ''}`}>
                    <ColorPickerButton
                      fullWidth
                      disabled={!gannBoxCfg.showAngles}
                      value={gannBoxCfg.anglesColor}
                      onChange={(c) => updateGannBoxConfig({ anglesColor: c })}
                      title="Warna sudut-sudut"
                      modalTitle="WARNA SUDUT-SUDUT"
                    />
                  </div>
                </div>

                {/* Membalik */}
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={gannBoxCfg.reverse}
                    onChange={(checked) => updateGannBoxConfig({ reverse: checked })}
                    label="Membalik"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED PERSEGI GANN / KOTAK GANN PATEN LAYOUT) */}
          {activeTab === 'style' && isGannSquareTool && (() => {
            const renderSquareGroup = (
              title: string,
              keyPrefix: 'levels' | 'fans' | 'arcs',
              items: StyledRatioLevel[]
            ) => (
              <div className="space-y-3.5">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                  {title}
                </span>
                {items.map((item, idx) => {
                  const popKey = `gs-${keyPrefix}-${idx}`;
                  const updateItem = (patch: Partial<StyledRatioLevel>) => {
                    const nextArr = items.map((x, i) => (i === idx ? { ...x, ...patch } : x));
                    updateGannSquareConfig({ [keyPrefix]: nextArr } as Partial<GannSquareConfig>);
                  };
                  return (
                    <div key={popKey} className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 flex-1 min-w-0">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={item.enabled}
                          onClick={() => updateItem({ enabled: !item.enabled })}
                          className={`w-[18px] h-[18px] rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                            item.enabled
                              ? isDarkTheme
            ? 'bg-[#d4d4d4]/18 border-[#d4d4d4]/28 text-[#fb923c]'
            : 'bg-[#f0f0f0]/92 border-[#d4d4d4] text-[#ea580c]'
                              : isDarkTheme
                                ? 'bg-transparent border-[#363a45]'
                                : 'bg-transparent border-[#e5e5e5]'
                          }`}
                        >
                          {item.enabled && <Check className="w-3.5 h-3.5 stroke-[1]" />}
                        </button>
                        <span className={`text-[14px] font-normal font-mono-num ${!item.enabled ? 'opacity-50' : ''}`}>
                          {item.label ?? item.ratio}
                        </span>
                      </div>
                      <div className={RIGHT_COL_CLS}>
                        <ColorPickerButton
                          fullWidth
                          variant="line"
                          showOpacity={false}
                          showWidth
                          showLineStyle
                          disabled={!item.enabled}
                          value={item.color}
                          width={item.width}
                          lineStyle={item.lineStyle}
                          title={`Warna ${item.label ?? item.ratio}`}
                          modalTitle={`WARNA ${item.label ?? item.ratio}`}
                          onCommit={(p) =>
                            updateItem({
                              color: p.color,
                              ...(typeof p.width === 'number' ? { width: p.width } : {}),
                              ...(p.lineStyle ? { lineStyle: p.lineStyle } : {}),
                            })
                          }
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            );

            const p0Px = draft.points[0]?.price;
            const p1Px = draft.points[draft.points.length - 1]?.price;
            const p0T = draft.points[0]?.time;
            const p1T = draft.points[draft.points.length - 1]?.time;
            const autoRatio =
              typeof p0Px === 'number' && typeof p1Px === 'number' && typeof p0T === 'number' && typeof p1T === 'number'
                ? Number(
                    (
                      Math.abs(p1Px - p0Px) /
                      Math.max(1, Math.round(Math.abs(p1T - p0T) / (granularity > 0 ? granularity : 60)))
                    ).toFixed(6)
                  )
                : 1;

            return (
              <div className="space-y-5">
                {renderSquareGroup('LEVEL-LEVEL', 'levels', gannSquareCfg.levels)}
                <div className={`pt-4 border-t ${rowDividerCls}`}>
                  {renderSquareGroup('KIPAS', 'fans', gannSquareCfg.fans)}
                </div>
                <div className={`pt-4 border-t ${rowDividerCls}`}>
                  {renderSquareGroup('BUSUR-BUSUR', 'arcs', gannSquareCfg.arcs)}
                </div>

                <div className={`pt-4 border-t ${rowDividerCls} space-y-4`}>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Gunakan satu warna</span>
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        variant="oneColor"
                        allowMultiColorReset
                        isOneColorActive={Boolean(gannSquareCfg.useOneColor)}
                        onToggleMultiColor={() => updateGannSquareConfig({ useOneColor: false })}
                        value={gannSquareCfg.oneColor || '#ea580c'}
                        onChange={(c) => updateGannSquareConfig({ useOneColor: true, oneColor: c })}
                        title="Pilih satu warna"
                        modalTitle="WARNA TUNGGAL"
                      />
                    </div>
                  </div>

                  {/* Latar */}
                  <div className="flex items-center justify-between gap-3">
                    <TvCheckbox
                      checked={gannSquareCfg.showBackground}
                      onChange={(checked) => updateGannSquareConfig({ showBackground: checked })}
                      label="Latar"
                      isDarkTheme={isDarkTheme}
                    />
                    <div className={`${RIGHT_COL_CLS} flex items-center gap-2.5 h-10 ${!gannSquareCfg.showBackground ? 'opacity-40' : ''}`}>
                      <div className="relative flex-1 h-4 flex items-center">
                        <div
                          className="w-full h-2.5 rounded-full border border-[#e5e5e5] dark:border-[#363a45] overflow-hidden relative pointer-events-none"
                          style={{
                            backgroundImage: 'repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)',
                            backgroundSize: '8px 8px',
                          }}
                        >
                          <div
                            className="absolute inset-0 rounded-full"
                            style={{
                              background: `linear-gradient(90deg, rgba(19, 23, 34, 0.12) 0%, #737373 ${Math.round(gannSquareCfg.backgroundOpacity * 100)}%, #131722 100%)`,
                              opacity: Math.max(0.25, gannSquareCfg.backgroundOpacity),
                            }}
                          />
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          disabled={!gannSquareCfg.showBackground}
                          value={Math.round(gannSquareCfg.backgroundOpacity * 100)}
                          onChange={(e) => updateGannSquareConfig({ backgroundOpacity: Number(e.target.value) / 100 })}
                          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                        />
                        <span
                          className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full fintech-knob border-2 border-[#ea580c]"
                          style={{ left: `${Math.round(gannSquareCfg.backgroundOpacity * 100)}%` }}
                        />
                      </div>
                      <span className="text-[12px] font-mono-num w-9 text-right shrink-0 tabular-nums text-[#737373] dark:text-[#8a8a8a]">
                        {Math.round(gannSquareCfg.backgroundOpacity * 100)}%
                      </span>
                    </div>
                  </div>

                  {/* Membalik */}
                  <div className="min-h-[40px] flex items-center">
                    <TvCheckbox
                      checked={gannSquareCfg.reverse}
                      onChange={(checked) => updateGannSquareConfig({ reverse: checked })}
                      label="Membalik"
                      isDarkTheme={isDarkTheme}
                    />
                  </div>

                  {/* Rasio Harga/Bar */}
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Rasio Harga/Bar</span>
                    <input
                      type="number"
                      step="any"
                      value={gannSquareCfg.priceBarRatio ?? autoRatio}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        updateGannSquareConfig({ priceBarRatio: Number.isFinite(v) ? v : null });
                      }}
                      className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                    />
                  </div>

                  {/* Rentang dan rasio */}
                  <div className="flex items-center justify-between gap-3">
                    <TvCheckbox
                      checked={gannSquareCfg.showRangesAndRatios}
                      onChange={(checked) => updateGannSquareConfig({ showRangesAndRatios: checked })}
                      label="Rentang dan rasio"
                      isDarkTheme={isDarkTheme}
                    />
                    <div className={`${RIGHT_COL_CLS} flex items-center gap-1 sm:gap-1.5`}>
                      <ThemedDropdown
                        value={String(gannSquareCfg.fontSize)}
                        isDarkTheme={isDarkTheme}
                        className="flex-1 min-w-0"
                        options={FONT_SIZES.map((sz) => ({ value: String(sz), label: String(sz) }))}
                        onChange={(val) => updateGannSquareConfig({ fontSize: Number(val) || 12 })}
                      />
                      <button
                        type="button"
                        onClick={() => updateGannSquareConfig({ bold: !gannSquareCfg.bold })}
                        className={`w-9 sm:w-10 h-10 shrink-0 rounded-lg border text-sm font-bold flex items-center justify-center cursor-pointer transition-colors ${
                          gannSquareCfg.bold ? BTN_ACTIVE_FINTECH : controlBorderCls
                        }`}
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() => updateGannSquareConfig({ italic: !gannSquareCfg.italic })}
                        className={`w-9 sm:w-10 h-10 shrink-0 rounded-lg border text-sm italic font-serif font-bold flex items-center justify-center cursor-pointer transition-colors ${
                          gannSquareCfg.italic ? BTN_ACTIVE_FINTECH : controlBorderCls
                        }`}
                      >
                        I
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* TAB 1: CORAK (DEDICATED KIPAS GANN LAYOUT) */}
          {activeTab === 'style' && isGannFanTool && (
            <div className="space-y-4">
              {gannFanCfg.angles.map((ang: StyledRatioLevel, idx: number) => {
                const updateAng = (patch: Partial<StyledRatioLevel>) =>
                  updateGannFanConfig({
                    angles: gannFanCfg.angles.map((a, i) => (i === idx ? { ...a, ...patch } : a)),
                  });
                return (
                  <div key={`gf-ang-${idx}`} className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 flex-1 min-w-0">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={ang.enabled}
                        onClick={() => updateAng({ enabled: !ang.enabled })}
                        className={`w-[18px] h-[18px] rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                          ang.enabled
                            ? isDarkTheme
            ? 'bg-[#d4d4d4]/18 border-[#d4d4d4]/28 text-[#fb923c]'
            : 'bg-[#f0f0f0]/92 border-[#d4d4d4] text-[#ea580c]'
                            : isDarkTheme
                              ? 'bg-transparent border-[#363a45]'
                              : 'bg-transparent border-[#e5e5e5]'
                        }`}
                      >
                        {ang.enabled && <Check className="w-3.5 h-3.5 stroke-[1]" />}
                      </button>
                      <span className={`text-[14px] font-normal font-mono-num ${!ang.enabled ? 'opacity-50' : ''}`}>
                        {ang.label ?? ang.ratio}
                      </span>
                    </div>
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        variant="line"
                        showOpacity={false}
                        showWidth
                        showLineStyle
                        disabled={!ang.enabled}
                        value={ang.color}
                        width={ang.width}
                        lineStyle={ang.lineStyle}
                        title={`Warna ${ang.label ?? ang.ratio}`}
                        modalTitle={`WARNA ${ang.label ?? ang.ratio}`}
                        onCommit={(p) =>
                          updateAng({
                            color: p.color,
                            ...(typeof p.width === 'number' ? { width: p.width } : {}),
                            ...(p.lineStyle ? { lineStyle: p.lineStyle } : {}),
                          })
                        }
                      />
                    </div>
                  </div>
                );
              })}

              {/* Gunakan satu warna */}
              <div className="flex items-center justify-between gap-3 pt-1">
                <span className="text-[14px] font-normal">Gunakan satu warna</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="oneColor"
                    allowMultiColorReset
                    isOneColorActive={Boolean(gannFanCfg.useOneColor)}
                    onToggleMultiColor={() => updateGannFanConfig({ useOneColor: false })}
                    value={gannFanCfg.oneColor || '#ea580c'}
                    onChange={(c) => updateGannFanConfig({ useOneColor: true, oneColor: c })}
                    title="Pilih satu warna"
                    modalTitle="WARNA TUNGGAL"
                  />
                </div>
              </div>

              {/* Latar */}
              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={gannFanCfg.showBackground}
                  onChange={(checked) => updateGannFanConfig({ showBackground: checked })}
                  label="Latar"
                  isDarkTheme={isDarkTheme}
                />
                <div className={`${RIGHT_COL_CLS} flex items-center gap-2.5 h-10 ${!gannFanCfg.showBackground ? 'opacity-40' : ''}`}>
                  <div className="relative flex-1 h-4 flex items-center">
                    <div
                      className="w-full h-2.5 rounded-full border border-[#e5e5e5] dark:border-[#363a45] overflow-hidden relative pointer-events-none"
                      style={{
                        backgroundImage: 'repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)',
                        backgroundSize: '8px 8px',
                      }}
                    >
                      <div
                        className="absolute inset-0 rounded-full"
                        style={{
                          background: `linear-gradient(90deg, rgba(19, 23, 34, 0.12) 0%, #737373 ${Math.round(gannFanCfg.backgroundOpacity * 100)}%, #131722 100%)`,
                          opacity: Math.max(0.25, gannFanCfg.backgroundOpacity),
                        }}
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      disabled={!gannFanCfg.showBackground}
                      value={Math.round(gannFanCfg.backgroundOpacity * 100)}
                      onChange={(e) => updateGannFanConfig({ backgroundOpacity: Number(e.target.value) / 100 })}
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                    <span
                      className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full fintech-knob border-2 border-[#ea580c]"
                      style={{ left: `${Math.round(gannFanCfg.backgroundOpacity * 100)}%` }}
                    />
                  </div>
                  <span className="text-[12px] font-mono-num w-9 text-right shrink-0 tabular-nums text-[#737373] dark:text-[#8a8a8a]">
                    {Math.round(gannFanCfg.backgroundOpacity * 100)}%
                  </span>
                </div>
              </div>

              {/* Label */}
              <div className="min-h-[40px] flex items-center">
                <TvCheckbox
                  checked={gannFanCfg.showLabels}
                  onChange={(checked) => updateGannFanConfig({ showLabels: checked })}
                  label="Label"
                  isDarkTheme={isDarkTheme}
                />
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED HARMONIC / CHART PATTERN LAYOUT) */}
          {activeTab === 'style' && isHarmonicPatternTool && (
            <div className="space-y-4">
              {/* Row 1: Label -> Color + Size + B + I */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Label</span>
                <div className={`${RIGHT_COL_CLS} flex items-center gap-1 sm:gap-1.5`}>
                  <div className={`w-8 sm:w-10 h-10 p-1 shrink-0 rounded-lg border flex items-center justify-center ${controlBorderCls}`}>
                    <ColorPickerButton
                      value={patternCfg.labelColor}
                      onChange={(labelColor) => updatePatternConfig({ labelColor })}
                      title="Warna label"
                      modalTitle="WARNA LABEL"
                      className="w-6 h-6 rounded-md cursor-pointer border border-black/20 dark:border-[#d4d4d4]/25"
                    />
                  </div>
                  <ThemedDropdown
                    value={String(patternCfg.fontSize)}
                    isDarkTheme={isDarkTheme}
                    className="flex-1 min-w-0"
                    options={FONT_SIZES.map((sz) => ({ value: String(sz), label: String(sz) }))}
                    onChange={(val) => updatePatternConfig({ fontSize: Number(val) || 12 })}
                  />
                  <button
                    type="button"
                    aria-label="Label Tebal"
                    onClick={() => updatePatternConfig({ bold: !patternCfg.bold })}
                    className={`w-8 sm:w-10 h-10 shrink-0 rounded-lg border text-sm font-bold flex items-center justify-center cursor-pointer transition-colors ${
                      patternCfg.bold ? BTN_ACTIVE_FINTECH : controlBorderCls
                    }`}
                  >
                    B
                  </button>
                  <button
                    type="button"
                    aria-label="Label Miring"
                    onClick={() => updatePatternConfig({ italic: !patternCfg.italic })}
                    className={`w-8 sm:w-10 h-10 shrink-0 rounded-lg border text-sm italic font-serif font-bold flex items-center justify-center cursor-pointer transition-colors ${
                      patternCfg.italic ? BTN_ACTIVE_FINTECH : controlBorderCls
                    }`}
                  >
                    I
                  </button>
                </div>
              </div>

              {/* Row 2: Batas -> [Color + Line Preview] */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Batas</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="line"
                    value={draft.color}
                    opacity={draft.lineOpacity ?? 1}
                    width={draft.width}
                    lineStyle={draft.lineStyle || 'SOLID'}
                    showOpacity
                    showWidth
                    showLineStyle
                    modalTitle={`BATAS ${toolLabel.toUpperCase()}`}
                    title="Warna & corak batas"
                    onCommit={(p) =>
                      commitDraft({
                        ...draft,
                        color: p.color,
                        lineOpacity: p.opacity ?? 1,
                        width: p.width ?? draft.width,
                        lineStyle: p.lineStyle ?? draft.lineStyle,
                      })
                    }
                  />
                </div>
              </div>

              {/* Row 2b: Garis Dalam / Garis Leher (xabcd, cypher, triangle_pattern, head_shoulders) */}
              {['xabcd', 'cypher', 'triangle_pattern', 'head_shoulders'].includes(tid) && (
                <div className="flex items-center justify-between gap-3">
                  <TvCheckbox
                    checked={patternCfg.showInnerLines !== false}
                    onChange={(showInnerLines) => updatePatternConfig({ showInnerLines })}
                    label={tid === 'head_shoulders' ? 'Garis Leher' : 'Garis Dalam'}
                    isDarkTheme={isDarkTheme}
                  />
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="line"
                      disabled={patternCfg.showInnerLines === false}
                      value={patternCfg.innerLineColor || draft.color}
                      opacity={patternCfg.innerLineOpacity ?? 1}
                      width={patternCfg.innerLineWidth ?? 1}
                      lineStyle={patternCfg.innerLineStyle || 'DASHED'}
                      showOpacity
                      showWidth
                      showLineStyle
                      modalTitle={tid === 'head_shoulders' ? 'GARIS LEHER' : 'GARIS DALAM'}
                      title={tid === 'head_shoulders' ? 'Warna & corak garis leher' : 'Warna & corak garis dalam'}
                      onCommit={(p) =>
                        updatePatternConfig({
                          innerLineColor: p.color,
                          innerLineOpacity: p.opacity ?? 1,
                          innerLineWidth: p.width ?? (patternCfg.innerLineWidth ?? 1),
                          innerLineStyle: p.lineStyle ?? (patternCfg.innerLineStyle || 'DASHED'),
                        })
                      }
                    />
                  </div>
                </div>
              )}

              {/* Row 3: Latar (shown on xabcd, cypher, triangle_pattern, head_shoulders) */}
              {spec.supportsFill && (
                <div className="flex items-center justify-between gap-3">
                  <TvCheckbox
                    checked={(draft.fillOpacity ?? 0.2) > 0}
                    onChange={(checked) =>
                      commitDraft({
                        ...draft,
                        fillOpacity: checked
                          ? Math.max(0.15, draft.fillOpacity || 0.2)
                          : 0,
                      })
                    }
                    label="Latar"
                    isDarkTheme={isDarkTheme}
                  />
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="fill"
                      value={draft.fillColor || draft.color}
                      opacity={draft.fillOpacity ?? 0.2}
                      showOpacity
                      maxOpacity={0.85}
                      modalTitle="WARNA LATAR"
                      title="Warna & Opasitas Latar"
                      onCommit={(p) =>
                        commitDraft({
                          ...draft,
                          fillColor: p.color,
                          fillOpacity: p.opacity ?? Math.max(0.15, draft.fillOpacity || 0.2),
                        })
                      }
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED ELLIOTT WAVE LAYOUT) */}
          {activeTab === 'style' && isElliottWaveTool && (
            <div className="space-y-4">
              {/* Row 1: Warna */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Warna</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    value={draft.color}
                    onChange={(color) => commitDraft({ ...draft, color })}
                    title="Pilih warna gelombang"
                    modalTitle={`WARNA ${toolLabel.toUpperCase()}`}
                  />
                </div>
              </div>

              {/* Row 2: Gelombang -> Checkbox + Bottom-sheet Style Picker */}
              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={elliottCfg.showWave}
                  onChange={(checked) => updateElliottConfig({ showWave: checked })}
                  label="Gelombang"
                  isDarkTheme={isDarkTheme}
                />
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="line"
                    disabled={!elliottCfg.showWave}
                    value={draft.color}
                    width={draft.width}
                    lineStyle={draft.lineStyle || 'SOLID'}
                    showOpacity={false}
                    showWidth
                    showLineStyle
                    modalTitle="GARIS GELOMBANG"
                    title="Warna, ketebalan & corak gelombang"
                    onCommit={(p) =>
                      commitDraft({
                        ...draft,
                        color: p.color,
                        width: p.width ?? draft.width,
                        lineStyle: p.lineStyle ?? draft.lineStyle,
                      })
                    }
                  />
                </div>
              </div>

              {/* Row 3: Derajat */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Derajat</span>
                <ThemedDropdown
                  value={elliottCfg.degree}
                  isDarkTheme={isDarkTheme}
                  className={RIGHT_COL_CLS}
                  options={[
                    { value: 'grand_supercycle', label: 'Grand Supersiklus' },
                    { value: 'supercycle', label: 'Supersiklus' },
                    { value: 'cycle', label: 'Siklus' },
                    { value: 'primary', label: 'Primer' },
                    { value: 'intermediate', label: 'Menengah' },
                    { value: 'minor', label: 'Minor' },
                    { value: 'minute', label: 'Minute' },
                    { value: 'minuette', label: 'Minuette' },
                    { value: 'subminuette', label: 'Subminuette' },
                    { value: 'micro', label: 'Mikro' },
                    { value: 'submicro', label: 'Submikro' },
                  ]}
                  onChange={(val) =>
                    updateElliottConfig({ degree: val as ElliottWaveDegree })
                  }
                />
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED CYCLE SIMPLE LAYOUT: GARIS SINUS / GARIS SIKLUS) */}
          {activeTab === 'style' && isCycleSimpleTool && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Garis</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="line"
                    value={draft.color}
                    opacity={draft.lineOpacity ?? 1}
                    width={draft.width}
                    lineStyle={draft.lineStyle || 'SOLID'}
                    showOpacity
                    showWidth
                    showLineStyle
                    modalTitle={`GARIS ${toolLabel.toUpperCase()}`}
                    title="Warna & corak garis"
                    onCommit={(p) =>
                      commitDraft({
                        ...draft,
                        color: p.color,
                        lineOpacity: p.opacity ?? 1,
                        width: p.width ?? draft.width,
                        lineStyle: p.lineStyle ?? draft.lineStyle,
                      })
                    }
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED SIKLUS WAKTU LAYOUT) */}
          {activeTab === 'style' && isTimeCyclesTool && (
            <div className="space-y-4">
              {/* Row 1: Garis */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Garis</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="line"
                    value={draft.color}
                    opacity={draft.lineOpacity ?? 1}
                    width={draft.width}
                    lineStyle={draft.lineStyle || 'SOLID'}
                    showOpacity
                    showWidth
                    showLineStyle
                    modalTitle="GARIS SIKLUS WAKTU"
                    title="Warna & corak garis"
                    onCommit={(p) =>
                      commitDraft({
                        ...draft,
                        color: p.color,
                        lineOpacity: p.opacity ?? 1,
                        width: p.width ?? draft.width,
                        lineStyle: p.lineStyle ?? draft.lineStyle,
                      })
                    }
                  />
                </div>
              </div>

              {/* Row 2: Latar */}
              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={(draft.fillOpacity ?? 0.2) > 0}
                  onChange={(checked) =>
                    commitDraft({
                      ...draft,
                      fillOpacity: checked
                        ? Math.max(0.15, draft.fillOpacity || 0.2)
                        : 0,
                    })
                  }
                  label="Latar"
                  isDarkTheme={isDarkTheme}
                />
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="fill"
                    value={draft.fillColor || '#089981'}
                    opacity={draft.fillOpacity ?? 0.12}
                    showOpacity
                    maxOpacity={0.85}
                    modalTitle="WARNA LATAR"
                    title="Warna & Opasitas Latar"
                    onCommit={(p) =>
                      commitDraft({
                        ...draft,
                        fillColor: p.color,
                        fillOpacity: p.opacity ?? Math.max(0.15, draft.fillOpacity || 0.2),
                      })
                    }
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED POSISI PEMBELIAN / PENJUALAN) */}
          {activeTab === 'style' && isPositionTool && (
            <div className="space-y-4">
              {/* Garis */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Garis</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="line"
                    value={draft.color}
                    opacity={draft.lineOpacity ?? 1}
                    width={draft.width}
                    lineStyle={draft.lineStyle || 'SOLID'}
                    showOpacity
                    showWidth
                    showLineStyle
                    modalTitle="WARNA GARIS"
                    title="Warna & corak garis"
                    onCommit={(p) =>
                      commitDraft({
                        ...draft,
                        color: p.color,
                        lineOpacity: p.opacity ?? 1,
                        width: p.width ?? draft.width,
                        lineStyle: p.lineStyle ?? draft.lineStyle,
                      })
                    }
                  />
                </div>
              </div>

              {/* Warna stop */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Warna stop</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="fill"
                    value={positionCfg.stopFillColor}
                    opacity={positionCfg.stopFillOpacity}
                    showOpacity
                    maxOpacity={0.85}
                    modalTitle="WARNA STOP"
                    title="Pilih warna stop"
                    onCommit={(p) =>
                      updatePositionConfig({
                        stopFillColor: p.color,
                        ...(typeof p.opacity === 'number' ? { stopFillOpacity: p.opacity } : {}),
                      })
                    }
                  />
                </div>
              </div>

              {/* Warna target */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Warna target</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="fill"
                    value={positionCfg.targetFillColor}
                    opacity={positionCfg.targetFillOpacity}
                    showOpacity
                    maxOpacity={0.85}
                    modalTitle="WARNA TARGET"
                    title="Pilih warna target"
                    onCommit={(p) =>
                      updatePositionConfig({
                        targetFillColor: p.color,
                        ...(typeof p.opacity === 'number' ? { targetFillOpacity: p.opacity } : {}),
                      })
                    }
                  />
                </div>
              </div>

              {/* Teks (warna & fontSize) */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Teks</span>
                <div className={`${RIGHT_COL_CLS} flex items-center gap-1.5`}>
                  <div className="flex-1 min-w-0">
                    <ColorPickerButton
                      fullWidth
                      value={positionCfg.textColor}
                      onChange={(textColor) => updatePositionConfig({ textColor })}
                      title="Warna teks"
                      modalTitle="WARNA TEKS"
                    />
                  </div>
                  <ThemedDropdown
                    value={String(positionCfg.fontSize)}
                    isDarkTheme={isDarkTheme}
                    className="w-[78px] sm:w-[92px] shrink-0"
                    options={FONT_SIZES.map((sz) => ({ value: String(sz), label: String(sz) }))}
                    onChange={(val) => updatePositionConfig({ fontSize: Number(val) || 12 })}
                  />
                </div>
              </div>

              {/* Label harga */}
              <div className="min-h-[40px] flex items-center">
                <TvCheckbox
                  checked={draft.showPriceLabels !== false}
                  onChange={(checked) => commitDraft({ ...draft, showPriceLabels: checked })}
                  label="Label harga"
                  isDarkTheme={isDarkTheme}
                />
              </div>

              {/* INFO Section */}
              <div className={`pt-3 border-t ${rowDividerCls} space-y-3.5`}>
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                  INFO
                </span>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Statistik</span>
                  <button
                    type="button"
                    onClick={() => setShowStatsSheet((p) => !p)}
                    className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border flex items-center justify-between gap-2 text-[14px] font-normal cursor-pointer transition-colors ${controlBorderCls}`}
                  >
                    <span className="truncate">{posStatsSummaryLabel}</span>
                    <ChevronDown className="w-4 h-4 shrink-0 text-[#737373] dark:text-[#8a8a8a]" />
                  </button>
                </div>

                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={positionCfg.compactStats}
                    onChange={(checked) => updatePositionConfig({ compactStats: checked })}
                    label="Mode statistik ringkas"
                    isDarkTheme={isDarkTheme}
                  />
                </div>

                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={positionCfg.alwaysShowStats}
                    onChange={(checked) => updatePositionConfig({ alwaysShowStats: checked })}
                    label="Selalu tampilkan statistik"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED PREDIKSI POSISI / FORECAST) */}
          {activeTab === 'style' && isForecastTool && (() => {
            const fcBgRows: Array<{
              key: string;
              label: string;
              color: string;
              opacity: number;
              onColor: (c: string) => void;
              onOpacity: (o: number) => void;
            }> = [
              {
                key: 'fc-src-bg',
                label: 'Latar sumber',
                color: forecastCfg.sourceBgColor,
                opacity: forecastCfg.sourceBgOpacity,
                onColor: (sourceBgColor) => updateForecastConfig({ sourceBgColor }),
                onOpacity: (sourceBgOpacity) => updateForecastConfig({ sourceBgOpacity }),
              },
              {
                key: 'fc-tgt-bg',
                label: 'Latar target',
                color: forecastCfg.targetBgColor,
                opacity: forecastCfg.targetBgOpacity,
                onColor: (targetBgColor) => updateForecastConfig({ targetBgColor }),
                onOpacity: (targetBgOpacity) => updateForecastConfig({ targetBgOpacity }),
              },
              {
                key: 'fc-suc-bg',
                label: 'Latar sukses',
                color: forecastCfg.successBgColor,
                opacity: forecastCfg.successBgOpacity,
                onColor: (successBgColor) => updateForecastConfig({ successBgColor }),
                onOpacity: (successBgOpacity) => updateForecastConfig({ successBgOpacity }),
              },
              {
                key: 'fc-fail-bg',
                label: 'Latar gagal',
                color: forecastCfg.failBgColor,
                opacity: forecastCfg.failBgOpacity,
                onColor: (failBgColor) => updateForecastConfig({ failBgColor }),
                onOpacity: (failBgOpacity) => updateForecastConfig({ failBgOpacity }),
              },
            ];
            const renderFcBg = (row: (typeof fcBgRows)[number]) => (
              <div key={row.key} className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">{row.label}</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="fill"
                    value={row.color}
                    opacity={row.opacity}
                    showOpacity
                    minOpacity={0.05}
                    maxOpacity={1}
                    modalTitle={row.label.toUpperCase()}
                    title={`Pilih warna ${row.label}`}
                    onCommit={(p) => {
                      row.onColor(p.color);
                      if (typeof p.opacity === 'number') row.onOpacity(p.opacity);
                    }}
                  />
                </div>
              </div>
            );
            return (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Garis</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="line"
                      value={draft.color}
                      opacity={draft.lineOpacity ?? 1}
                      width={draft.width}
                      lineStyle={draft.lineStyle || 'SOLID'}
                      showOpacity
                      showWidth
                      showLineStyle
                      modalTitle="WARNA GARIS"
                      title="Warna & corak garis"
                      onCommit={(p) =>
                        commitDraft({
                          ...draft,
                          color: p.color,
                          lineOpacity: p.opacity ?? 1,
                          width: p.width ?? draft.width,
                          lineStyle: p.lineStyle ?? draft.lineStyle,
                        })
                      }
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Teks sumber</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      value={forecastCfg.sourceTextColor}
                      onChange={(sourceTextColor) => updateForecastConfig({ sourceTextColor })}
                      title="Teks sumber"
                      modalTitle="TEKS SUMBER"
                    />
                  </div>
                </div>
                {renderFcBg(fcBgRows[0])}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Batas sumber</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      value={forecastCfg.sourceBorderColor}
                      onChange={(sourceBorderColor) => updateForecastConfig({ sourceBorderColor })}
                      title="Batas sumber"
                      modalTitle="BATAS SUMBER"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Teks target</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      value={forecastCfg.targetTextColor}
                      onChange={(targetTextColor) => updateForecastConfig({ targetTextColor })}
                      title="Teks target"
                      modalTitle="TEKS TARGET"
                    />
                  </div>
                </div>
                {renderFcBg(fcBgRows[1])}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Batas target</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      value={forecastCfg.targetBorderColor}
                      onChange={(targetBorderColor) => updateForecastConfig({ targetBorderColor })}
                      title="Batas target"
                      modalTitle="BATAS TARGET"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Teks sukses</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      value={forecastCfg.successTextColor}
                      onChange={(successTextColor) => updateForecastConfig({ successTextColor })}
                      title="Teks sukses"
                      modalTitle="TEKS SUKSES"
                    />
                  </div>
                </div>
                {renderFcBg(fcBgRows[2])}

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Teks gagal</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      value={forecastCfg.failTextColor}
                      onChange={(failTextColor) => updateForecastConfig({ failTextColor })}
                      title="Teks gagal"
                      modalTitle="TEKS GAGAL"
                    />
                  </div>
                </div>
                {renderFcBg(fcBgRows[3])}
              </div>
            );
          })()}

          {/* TAB 1: CORAK (DEDICATED MOTIF BAR / BARS PATTERN) */}
          {activeTab === 'style' && isBarsPatternTool && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Warna</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    value={draft.color}
                    onChange={(color) => commitDraft({ ...draft, color })}
                    title="Warna motif bar"
                    modalTitle="WARNA MOTIF BAR"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Mode</span>
                <ThemedDropdown
                  value={barsPatternCfg.mode}
                  isDarkTheme={isDarkTheme}
                  className={RIGHT_COL_CLS}
                  options={[
                    { value: 'bar_hl', label: 'Bar HL' },
                    { value: 'bar_oc', label: 'Bar OC' },
                    { value: 'line_close', label: 'Garis - Penutupan' },
                    { value: 'line_open', label: 'Garis - Pembukaan' },
                    { value: 'line_high', label: 'Garis - Tertinggi' },
                    { value: 'line_low', label: 'Garis - Terendah' },
                    { value: 'line_hl2', label: 'Garis - HL/2' },
                  ]}
                  onChange={(val) => updateBarsPatternConfig({ mode: val as BarsPatternMode })}
                />
              </div>

              <div className="min-h-[40px] flex items-center">
                <TvCheckbox
                  checked={barsPatternCfg.mirrored}
                  onChange={(checked) => updateBarsPatternConfig({ mirrored: checked })}
                  label="Dicerminkan"
                  isDarkTheme={isDarkTheme}
                />
              </div>

              <div className="min-h-[40px] flex items-center">
                <TvCheckbox
                  checked={barsPatternCfg.inverted}
                  onChange={(checked) => updateBarsPatternConfig({ inverted: checked })}
                  label="Membalik"
                  isDarkTheme={isDarkTheme}
                />
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED GHOST FEED) */}
          {activeTab === 'style' && isGhostFeedTool && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Candle</span>
                <div className={`${RIGHT_COL_CLS} grid grid-cols-2 gap-1.5`}>
                  <ColorPickerButton
                    fullWidth
                    value={ghostFeedCfg.bullColor}
                    onChange={(bullColor) => updateGhostFeedConfig({ bullColor })}
                    title="Candle Naik"
                    modalTitle="WARNA CANDLE NAIK"
                  />
                  <ColorPickerButton
                    fullWidth
                    value={ghostFeedCfg.bearColor}
                    onChange={(bearColor) => updateGhostFeedConfig({ bearColor })}
                    title="Candle Turun"
                    modalTitle="WARNA CANDLE TURUN"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={ghostFeedCfg.showBorders}
                  onChange={(checked) => updateGhostFeedConfig({ showBorders: checked })}
                  label="Batas-Batas"
                  isDarkTheme={isDarkTheme}
                />
                <div className={`${RIGHT_COL_CLS} grid grid-cols-2 gap-1.5 ${!ghostFeedCfg.showBorders ? 'opacity-45' : ''}`}>
                  <ColorPickerButton
                    fullWidth
                    disabled={!ghostFeedCfg.showBorders}
                    value={ghostFeedCfg.bullBorderColor}
                    onChange={(bullBorderColor) => updateGhostFeedConfig({ bullBorderColor })}
                    title="Batas Naik"
                    modalTitle="WARNA BATAS NAIK"
                  />
                  <ColorPickerButton
                    fullWidth
                    disabled={!ghostFeedCfg.showBorders}
                    value={ghostFeedCfg.bearBorderColor}
                    onChange={(bearBorderColor) => updateGhostFeedConfig({ bearBorderColor })}
                    title="Batas Turun"
                    modalTitle="WARNA BATAS TURUN"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={ghostFeedCfg.showWicks}
                  onChange={(checked) => updateGhostFeedConfig({ showWicks: checked })}
                  label="Sumbu"
                  isDarkTheme={isDarkTheme}
                />
                <div className={`${RIGHT_COL_CLS} ${!ghostFeedCfg.showWicks ? 'opacity-45' : ''}`}>
                  <ColorPickerButton
                    fullWidth
                    disabled={!ghostFeedCfg.showWicks}
                    value={ghostFeedCfg.wickColor}
                    onChange={(wickColor) => updateGhostFeedConfig({ wickColor })}
                    title="Warna Sumbu"
                    modalTitle="WARNA SUMBU"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Transparansi</span>
                <div className={`${RIGHT_COL_CLS} flex items-center gap-2.5 h-10`}>
                  <div className="relative flex-1 h-4 flex items-center">
                    <div
                      className="w-full h-2.5 rounded-full border border-[#e5e5e5] dark:border-[#363a45] overflow-hidden relative pointer-events-none"
                      style={{
                        backgroundImage: 'repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)',
                        backgroundSize: '8px 8px',
                      }}
                    >
                      <div
                        className="absolute inset-0 rounded-full"
                        style={{
                          background: `linear-gradient(90deg, rgba(19, 23, 34, 0.12) 0%, #737373 ${Math.round(ghostFeedCfg.transparency * 100)}%, #131722 100%)`,
                          opacity: Math.max(0.25, ghostFeedCfg.transparency),
                        }}
                      />
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={Math.round(ghostFeedCfg.transparency * 100)}
                      onChange={(e) =>
                        updateGhostFeedConfig({ transparency: Number(e.target.value) / 100 })
                      }
                      aria-label="Transparansi Ghost Feed"
                      className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    />
                    <span
                      className="pointer-events-none absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-4 h-4 rounded-full fintech-knob border-2 border-[#ea580c]"
                      style={{ left: `${Math.round(ghostFeedCfg.transparency * 100)}%` }}
                    />
                  </div>
                  <span className="text-[12px] font-mono-num w-9 text-right shrink-0 tabular-nums text-[#737373] dark:text-[#8a8a8a]">
                    {Math.round(ghostFeedCfg.transparency * 100)}%
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED SEKTOR / PROJECTION) */}
          {activeTab === 'style' && isSectorTool && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Latar</span>
                <div className={`${RIGHT_COL_CLS} grid grid-cols-2 gap-1.5`}>
                  <ColorPickerButton
                    fullWidth
                    variant="fill"
                    value={sectorCfg.fill1Color}
                    opacity={sectorCfg.fill1Opacity}
                    showOpacity
                    maxOpacity={0.85}
                    modalTitle="WARNA LATAR 1"
                    title="Pilih warna latar 1"
                    onCommit={(p) =>
                      updateSectorConfig({
                        fill1Color: p.color,
                        ...(typeof p.opacity === 'number' ? { fill1Opacity: p.opacity } : {}),
                      })
                    }
                  />
                  <ColorPickerButton
                    fullWidth
                    variant="fill"
                    value={sectorCfg.fill2Color}
                    opacity={sectorCfg.fill2Opacity}
                    showOpacity
                    maxOpacity={0.85}
                    modalTitle="WARNA LATAR 2"
                    title="Pilih warna latar 2"
                    onCommit={(p) =>
                      updateSectorConfig({
                        fill2Color: p.color,
                        ...(typeof p.opacity === 'number' ? { fill2Opacity: p.opacity } : {}),
                      })
                    }
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Batas</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="line"
                    value={draft.color}
                    opacity={draft.lineOpacity ?? 1}
                    width={draft.width}
                    lineStyle={draft.lineStyle || 'SOLID'}
                    showOpacity
                    showWidth
                    showLineStyle
                    modalTitle="WARNA BATAS"
                    title="Warna & corak batas"
                    onCommit={(p) =>
                      commitDraft({
                        ...draft,
                        color: p.color,
                        lineOpacity: p.opacity ?? 1,
                        width: p.width ?? draft.width,
                        lineStyle: p.lineStyle ?? draft.lineStyle,
                      })
                    }
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (DEDICATED VWAP TERJANGKAR) */}
          {activeTab === 'style' && isAnchoredVwapTool && (() => {
            const vwapBandRows: Array<{
              popKey: string;
              label: string;
              enabled: boolean;
              onToggle: (v: boolean) => void;
              color: string;
              width: number;
              lineStyle: PenLineStyle;
              onChange: (p: { color?: string; width?: number; lineStyle?: PenLineStyle }) => void;
            }> = [
              {
                popKey: 'vw-lb1',
                label: 'Pita Bawah',
                enabled: anchoredVwapCfg.lowerBand1Enabled,
                onToggle: (v) => updateAnchoredVwapConfig({ lowerBand1Enabled: v }),
                color: anchoredVwapCfg.lowerBand1Color,
                width: anchoredVwapCfg.lowerBand1Width,
                lineStyle: anchoredVwapCfg.lowerBand1Style,
                onChange: (p) =>
                  updateAnchoredVwapConfig({
                    ...(p.color ? { lowerBand1Color: p.color } : {}),
                    ...(typeof p.width === 'number' ? { lowerBand1Width: p.width } : {}),
                    ...(p.lineStyle ? { lowerBand1Style: p.lineStyle } : {}),
                  }),
              },
              {
                popKey: 'vw-ub1',
                label: 'Pita Atas',
                enabled: anchoredVwapCfg.upperBand1Enabled,
                onToggle: (v) => updateAnchoredVwapConfig({ upperBand1Enabled: v }),
                color: anchoredVwapCfg.upperBand1Color,
                width: anchoredVwapCfg.upperBand1Width,
                lineStyle: anchoredVwapCfg.upperBand1Style,
                onChange: (p) =>
                  updateAnchoredVwapConfig({
                    ...(p.color ? { upperBand1Color: p.color } : {}),
                    ...(typeof p.width === 'number' ? { upperBand1Width: p.width } : {}),
                    ...(p.lineStyle ? { upperBand1Style: p.lineStyle } : {}),
                  }),
              },
              {
                popKey: 'vw-lb2',
                label: 'Pita bawah #2',
                enabled: anchoredVwapCfg.lowerBand2Enabled,
                onToggle: (v) => updateAnchoredVwapConfig({ lowerBand2Enabled: v }),
                color: anchoredVwapCfg.lowerBand2Color,
                width: anchoredVwapCfg.lowerBand2Width,
                lineStyle: anchoredVwapCfg.lowerBand2Style,
                onChange: (p) =>
                  updateAnchoredVwapConfig({
                    ...(p.color ? { lowerBand2Color: p.color } : {}),
                    ...(typeof p.width === 'number' ? { lowerBand2Width: p.width } : {}),
                    ...(p.lineStyle ? { lowerBand2Style: p.lineStyle } : {}),
                  }),
              },
              {
                popKey: 'vw-ub2',
                label: 'Pita atas #2',
                enabled: anchoredVwapCfg.upperBand2Enabled,
                onToggle: (v) => updateAnchoredVwapConfig({ upperBand2Enabled: v }),
                color: anchoredVwapCfg.upperBand2Color,
                width: anchoredVwapCfg.upperBand2Width,
                lineStyle: anchoredVwapCfg.upperBand2Style,
                onChange: (p) =>
                  updateAnchoredVwapConfig({
                    ...(p.color ? { upperBand2Color: p.color } : {}),
                    ...(typeof p.width === 'number' ? { upperBand2Width: p.width } : {}),
                    ...(p.lineStyle ? { upperBand2Style: p.lineStyle } : {}),
                  }),
              },
              {
                popKey: 'vw-lb3',
                label: 'Pita bawah #3',
                enabled: anchoredVwapCfg.lowerBand3Enabled,
                onToggle: (v) => updateAnchoredVwapConfig({ lowerBand3Enabled: v }),
                color: anchoredVwapCfg.lowerBand3Color,
                width: anchoredVwapCfg.lowerBand3Width,
                lineStyle: anchoredVwapCfg.lowerBand3Style,
                onChange: (p) =>
                  updateAnchoredVwapConfig({
                    ...(p.color ? { lowerBand3Color: p.color } : {}),
                    ...(typeof p.width === 'number' ? { lowerBand3Width: p.width } : {}),
                    ...(p.lineStyle ? { lowerBand3Style: p.lineStyle } : {}),
                  }),
              },
              {
                popKey: 'vw-ub3',
                label: 'Pita atas #3',
                enabled: anchoredVwapCfg.upperBand3Enabled,
                onToggle: (v) => updateAnchoredVwapConfig({ upperBand3Enabled: v }),
                color: anchoredVwapCfg.upperBand3Color,
                width: anchoredVwapCfg.upperBand3Width,
                lineStyle: anchoredVwapCfg.upperBand3Style,
                onChange: (p) =>
                  updateAnchoredVwapConfig({
                    ...(p.color ? { upperBand3Color: p.color } : {}),
                    ...(typeof p.width === 'number' ? { upperBand3Width: p.width } : {}),
                    ...(p.lineStyle ? { upperBand3Style: p.lineStyle } : {}),
                  }),
              },
            ];
            const renderVwapBandRow = (row: (typeof vwapBandRows)[number]) => (
              <div key={row.popKey} className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={row.enabled}
                  onChange={row.onToggle}
                  label={row.label}
                  isDarkTheme={isDarkTheme}
                />
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="line"
                    disabled={!row.enabled}
                    value={row.color}
                    width={row.width}
                    lineStyle={row.lineStyle}
                    showOpacity={false}
                    showWidth
                    showLineStyle
                    modalTitle={row.label.toUpperCase()}
                    title={`Warna & corak ${row.label}`}
                    onCommit={(p) =>
                      row.onChange({
                        color: p.color,
                        width: p.width,
                        lineStyle: p.lineStyle,
                      })
                    }
                  />
                </div>
              </div>
            );
            return (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">VWAP</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="line"
                      value={anchoredVwapCfg.vwapColor}
                      width={anchoredVwapCfg.vwapWidth}
                      lineStyle={anchoredVwapCfg.vwapLineStyle}
                      showOpacity={false}
                      showWidth
                      showLineStyle
                      modalTitle="WARNA VWAP"
                      title="Warna & corak VWAP"
                      onCommit={(p) =>
                        updateAnchoredVwapConfig({
                          vwapColor: p.color,
                          ...(typeof p.width === 'number' ? { vwapWidth: p.width } : {}),
                          ...(p.lineStyle ? { vwapLineStyle: p.lineStyle } : {}),
                        })
                      }
                    />
                  </div>
                </div>

                {renderVwapBandRow(vwapBandRows[0])}
                {renderVwapBandRow(vwapBandRows[1])}

                {/* Latar belakang #1 */}
                <div className="flex items-center justify-between gap-3">
                  <TvCheckbox
                    checked={anchoredVwapCfg.bg1Enabled}
                    onChange={(checked) => updateAnchoredVwapConfig({ bg1Enabled: checked })}
                    label="Latar belakang #1"
                    isDarkTheme={isDarkTheme}
                  />
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="fill"
                      disabled={!anchoredVwapCfg.bg1Enabled}
                      value={anchoredVwapCfg.bg1Color}
                      opacity={anchoredVwapCfg.bg1Opacity}
                      showOpacity
                      maxOpacity={0.85}
                      modalTitle="WARNA LATAR BELAKANG #1"
                      title="Warna latar #1"
                      onCommit={(p) =>
                        updateAnchoredVwapConfig({
                          bg1Color: p.color,
                          ...(typeof p.opacity === 'number' ? { bg1Opacity: p.opacity } : {}),
                        })
                      }
                    />
                  </div>
                </div>

                {renderVwapBandRow(vwapBandRows[2])}
                {renderVwapBandRow(vwapBandRows[3])}
                {renderVwapBandRow(vwapBandRows[4])}
                {renderVwapBandRow(vwapBandRows[5])}

                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={anchoredVwapCfg.showPriceLabels}
                    onChange={(checked) => updateAnchoredVwapConfig({ showPriceLabels: checked })}
                    label="Label Harga"
                    isDarkTheme={isDarkTheme}
                  />
                </div>
              </div>
            );
          })()}

          {/* TAB 1: CORAK (DEDICATED FRVP / AVP) */}
          {activeTab === 'style' && isVolumeProfileTool && (() => {
            const vpFillRows: Array<{
              popKey: string;
              label: string;
              color: string;
              opacity: number;
              onColor: (c: string) => void;
              onOpacity: (o: number) => void;
            }> = [
              {
                popKey: 'vp-up',
                label: 'Volume Naik',
                color: vpCfg.upVolumeColor,
                opacity: vpCfg.upVolumeOpacity,
                onColor: (upVolumeColor) => updateVolumeProfileConfig({ upVolumeColor }),
                onOpacity: (upVolumeOpacity) => updateVolumeProfileConfig({ upVolumeOpacity }),
              },
              {
                popKey: 'vp-down',
                label: 'Volume Turun',
                color: vpCfg.downVolumeColor,
                opacity: vpCfg.downVolumeOpacity,
                onColor: (downVolumeColor) => updateVolumeProfileConfig({ downVolumeColor }),
                onOpacity: (downVolumeOpacity) => updateVolumeProfileConfig({ downVolumeOpacity }),
              },
              {
                popKey: 'vp-va-up',
                label: 'Area Nilai Naik',
                color: vpCfg.vaUpColor,
                opacity: vpCfg.vaUpOpacity,
                onColor: (vaUpColor) => updateVolumeProfileConfig({ vaUpColor }),
                onOpacity: (vaUpOpacity) => updateVolumeProfileConfig({ vaUpOpacity }),
              },
              {
                popKey: 'vp-va-down',
                label: 'Area Nilai Turun',
                color: vpCfg.vaDownColor,
                opacity: vpCfg.vaDownOpacity,
                onColor: (vaDownColor) => updateVolumeProfileConfig({ vaDownColor }),
                onOpacity: (vaDownOpacity) => updateVolumeProfileConfig({ vaDownOpacity }),
              },
            ];
            const vpLineRows: Array<{
              popKey: string;
              label: string;
              enabled: boolean;
              onToggle: (v: boolean) => void;
              color: string;
              width: number;
              lineStyle: PenLineStyle;
              onChange: (p: { color?: string; width?: number; lineStyle?: PenLineStyle }) => void;
            }> = [
              {
                popKey: 'vp-vah',
                label: 'VAH',
                enabled: vpCfg.showVah,
                onToggle: (showVah) => updateVolumeProfileConfig({ showVah }),
                color: vpCfg.vahColor,
                width: vpCfg.vahWidth,
                lineStyle: vpCfg.vahStyle,
                onChange: (p) =>
                  updateVolumeProfileConfig({
                    ...(p.color ? { vahColor: p.color } : {}),
                    ...(typeof p.width === 'number' ? { vahWidth: p.width } : {}),
                    ...(p.lineStyle ? { vahStyle: p.lineStyle } : {}),
                  }),
              },
              {
                popKey: 'vp-val',
                label: 'VAL',
                enabled: vpCfg.showVal,
                onToggle: (showVal) => updateVolumeProfileConfig({ showVal }),
                color: vpCfg.valColor,
                width: vpCfg.valWidth,
                lineStyle: vpCfg.valStyle,
                onChange: (p) =>
                  updateVolumeProfileConfig({
                    ...(p.color ? { valColor: p.color } : {}),
                    ...(typeof p.width === 'number' ? { valWidth: p.width } : {}),
                    ...(p.lineStyle ? { valStyle: p.lineStyle } : {}),
                  }),
              },
              {
                popKey: 'vp-poc',
                label: 'POC',
                enabled: vpCfg.showPoc,
                onToggle: (showPoc) => updateVolumeProfileConfig({ showPoc }),
                color: vpCfg.pocColor,
                width: vpCfg.pocWidth,
                lineStyle: vpCfg.pocStyle,
                onChange: (p) =>
                  updateVolumeProfileConfig({
                    ...(p.color ? { pocColor: p.color } : {}),
                    ...(typeof p.width === 'number' ? { pocWidth: p.width } : {}),
                    ...(p.lineStyle ? { pocStyle: p.lineStyle } : {}),
                  }),
              },
              {
                popKey: 'vp-dev-poc',
                label: 'POC Berjalan',
                enabled: vpCfg.showDevPoc,
                onToggle: (showDevPoc) => updateVolumeProfileConfig({ showDevPoc }),
                color: vpCfg.devPocColor,
                width: vpCfg.devPocWidth,
                lineStyle: vpCfg.devPocStyle,
                onChange: (p) =>
                  updateVolumeProfileConfig({
                    ...(p.color ? { devPocColor: p.color } : {}),
                    ...(typeof p.width === 'number' ? { devPocWidth: p.width } : {}),
                    ...(p.lineStyle ? { devPocStyle: p.lineStyle } : {}),
                  }),
              },
              {
                popKey: 'vp-dev-va',
                label: 'VA Berjalan',
                enabled: vpCfg.showDevVa,
                onToggle: (showDevVa) => updateVolumeProfileConfig({ showDevVa }),
                color: vpCfg.devVaColor,
                width: vpCfg.devVaWidth,
                lineStyle: vpCfg.devVaStyle,
                onChange: (p) =>
                  updateVolumeProfileConfig({
                    ...(p.color ? { devVaColor: p.color } : {}),
                    ...(typeof p.width === 'number' ? { devVaWidth: p.width } : {}),
                    ...(p.lineStyle ? { devVaStyle: p.lineStyle } : {}),
                  }),
              },
            ];
            return (
              <div className="space-y-4">
                <div className="min-h-[40px] flex items-center">
                  <TvCheckbox
                    checked={vpCfg.showProfile}
                    onChange={(showProfile) => updateVolumeProfileConfig({ showProfile })}
                    label="Profil Volume"
                    isDarkTheme={isDarkTheme}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pl-4">
                  <TvCheckbox
                    checked={vpCfg.showValues}
                    onChange={(showValues) => updateVolumeProfileConfig({ showValues })}
                    label="Nilai"
                    isDarkTheme={isDarkTheme}
                  />
                  <div className={`${RIGHT_COL_CLS} ${!vpCfg.showValues ? 'opacity-45' : ''}`}>
                    <ColorPickerButton
                      fullWidth
                      disabled={!vpCfg.showValues}
                      value={vpCfg.valuesColor}
                      onChange={(valuesColor) => updateVolumeProfileConfig({ valuesColor })}
                      title="Warna nilai"
                      modalTitle="WARNA NILAI"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 pl-4">
                  <span className="text-[14px] font-normal">Lebar (% dari Kotak)</span>
                  <input
                    type="number"
                    min={5}
                    max={100}
                    step={5}
                    value={vpCfg.widthPercent}
                    onChange={(e) => {
                      const v = parseInt(e.target.value, 10);
                      if (Number.isFinite(v)) {
                        updateVolumeProfileConfig({ widthPercent: Math.max(5, Math.min(100, v)) });
                      }
                    }}
                    className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border font-mono-num text-[14px] focus:outline-none ${controlBorderCls}`}
                  />
                </div>

                <div className="flex items-center justify-between gap-3 pl-4">
                  <span className="text-[14px] font-normal">Penempatan</span>
                  <ThemedDropdown
                    value={vpCfg.placement}
                    isDarkTheme={isDarkTheme}
                    className={RIGHT_COL_CLS}
                    options={[
                      { value: 'left', label: 'Kiri' },
                      { value: 'right', label: 'Kanan' },
                    ]}
                    onChange={(val) =>
                      updateVolumeProfileConfig({ placement: val === 'right' ? 'right' : 'left' })
                    }
                  />
                </div>

                {vpFillRows.map((row) => (
                  <div key={row.popKey} className="flex items-center justify-between gap-3 pl-4">
                    <span className="text-[14px] font-normal">{row.label}</span>
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        variant="fill"
                        value={row.color}
                        opacity={row.opacity}
                        showOpacity
                        modalTitle={row.label.toUpperCase()}
                        title={`Warna ${row.label}`}
                        onCommit={(p) => {
                          row.onColor(p.color);
                          if (typeof p.opacity === 'number') row.onOpacity(p.opacity);
                        }}
                      />
                    </div>
                  </div>
                ))}

                {vpLineRows.map((row) => (
                  <div key={row.popKey} className="flex items-center justify-between gap-3">
                    <TvCheckbox
                      checked={row.enabled}
                      onChange={row.onToggle}
                      label={row.label}
                      isDarkTheme={isDarkTheme}
                    />
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        variant="line"
                        disabled={!row.enabled}
                        value={row.color}
                        width={row.width}
                        lineStyle={row.lineStyle}
                        showOpacity={false}
                        showWidth
                        showLineStyle
                        modalTitle={row.label.toUpperCase()}
                        title={`Warna & corak ${row.label}`}
                        onCommit={(p) =>
                          row.onChange({
                            color: p.color,
                            width: p.width,
                            lineStyle: p.lineStyle,
                          })
                        }
                      />
                    </div>
                  </div>
                ))}

                {/* Kotak Histogram */}
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Kotak Histogram</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="fill"
                      value={vpCfg.histogramBoxColor}
                      opacity={vpCfg.histogramBoxOpacity}
                      showOpacity
                      maxOpacity={0.85}
                      modalTitle="WARNA KOTAK HISTOGRAM"
                      title="Warna Kotak Histogram"
                      onCommit={(p) =>
                        updateVolumeProfileConfig({
                          histogramBoxColor: p.color,
                          ...(typeof p.opacity === 'number' ? { histogramBoxOpacity: p.opacity } : {}),
                        })
                      }
                    />
                  </div>
                </div>

                {tid === 'anchored_vp' && (
                  <div className="min-h-[40px] flex items-center">
                    <TvCheckbox
                      checked={vpCfg.showPriceScaleLabel}
                      onChange={(showPriceScaleLabel) =>
                        updateVolumeProfileConfig({ showPriceScaleLabel })
                      }
                      label="Label pada skala harga"
                      isDarkTheme={isDarkTheme}
                    />
                  </div>
                )}
              </div>
            );
          })()}

          {/* TAB 1: CORAK (DEDICATED RENTANG HARGA / TANGGAL / TANGGAL & HARGA) */}
          {activeTab === 'style' && isRangeTool && (
            <div className="space-y-4">
              {/* Garis */}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[14px] font-normal">Garis</span>
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="line"
                    value={draft.color}
                    opacity={draft.lineOpacity ?? 1}
                    width={draft.width}
                    lineStyle={draft.lineStyle || 'SOLID'}
                    showOpacity
                    showWidth
                    showLineStyle
                    modalTitle="WARNA GARIS"
                    title="Warna & corak garis"
                    onCommit={(p) =>
                      commitDraft({
                        ...draft,
                        color: p.color,
                        lineOpacity: p.opacity ?? 1,
                        width: p.width ?? draft.width,
                        lineStyle: p.lineStyle ?? draft.lineStyle,
                      })
                    }
                  />
                </div>
              </div>

              {/* Batas (date_price_range only) */}
              {tid === 'date_price_range' && (
                <div className="flex items-center justify-between gap-3">
                  <TvCheckbox
                    checked={rangeCfg.showBorder}
                    onChange={(showBorder) => updateRangeConfig({ showBorder })}
                    label="Batas"
                    isDarkTheme={isDarkTheme}
                  />
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="line"
                      disabled={!rangeCfg.showBorder}
                      value={rangeCfg.borderColor}
                      width={rangeCfg.borderWidth}
                      lineStyle={rangeCfg.borderLineStyle}
                      showOpacity={false}
                      showWidth
                      showLineStyle
                      modalTitle="WARNA BATAS"
                      title="Warna & corak batas"
                      onCommit={(p) =>
                        updateRangeConfig({
                          borderColor: p.color,
                          ...(typeof p.width === 'number' ? { borderWidth: p.width } : {}),
                          ...(p.lineStyle ? { borderLineStyle: p.lineStyle } : {}),
                        })
                      }
                    />
                  </div>
                </div>
              )}

              {/* Latar */}
              <div className="flex items-center justify-between gap-3">
                <TvCheckbox
                  checked={(draft.fillOpacity ?? 0.2) > 0}
                  onChange={(checked) =>
                    commitDraft({
                      ...draft,
                      fillOpacity: checked ? Math.max(0.15, draft.fillOpacity || 0.2) : 0,
                    })
                  }
                  label="Latar"
                  isDarkTheme={isDarkTheme}
                />
                <div className={RIGHT_COL_CLS}>
                  <ColorPickerButton
                    fullWidth
                    variant="fill"
                    disabled={(draft.fillOpacity ?? 0.2) <= 0}
                    value={draft.fillColor || draft.color}
                    opacity={draft.fillOpacity ?? 0.2}
                    showOpacity
                    maxOpacity={0.85}
                    modalTitle="WARNA LATAR"
                    title="Warna & transparansi latar"
                    onCommit={(p) =>
                      commitDraft({
                        ...draft,
                        fillColor: p.color,
                        fillOpacity: p.opacity ?? Math.max(0.15, draft.fillOpacity || 0.2),
                      })
                    }
                  />
                </div>
              </div>

              {/* Perpanjang (price_range & date_range) */}
              {(tid === 'price_range' || tid === 'date_range') && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Perpanjang</span>
                  <ThemedDropdown
                    value={extendMode}
                    isDarkTheme={isDarkTheme}
                    className={RIGHT_COL_CLS}
                    options={[
                      { value: 'none', label: 'Jangan perpanjang' },
                      { value: 'left', label: 'Perpanjang ke kiri' },
                      { value: 'right', label: 'Perpanjang ke kanan' },
                      { value: 'both', label: 'Perpanjang keduanya' },
                    ]}
                    onChange={(val) =>
                      commitDraft({
                        ...draft,
                        extendLeft: val === 'left' || val === 'both',
                        extendRight: val === 'right' || val === 'both',
                      })
                    }
                  />
                </div>
              )}

              {/* INFO Section */}
              <div className={`pt-4 border-t ${rowDividerCls} space-y-4`}>
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                  INFO
                </span>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Statistik</span>
                  <button
                    type="button"
                    onClick={() => setShowStatsSheet((p) => !p)}
                    className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border flex items-center justify-between gap-2 text-[14px] font-normal cursor-pointer transition-colors ${controlBorderCls} ${
                      showStatsSheet ? (isDarkTheme ? '!border-[#ea580c]' : '!border-[#ea580c]') : ''
                    }`}
                  >
                    <span className="truncate">{statsSummaryLabel}</span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 text-[#737373] dark:text-[#8a8a8a] transition-transform ${
                        showStatsSheet ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Label</span>
                  <div className={`${RIGHT_COL_CLS} flex items-center gap-1.5`}>
                    <div className="flex-1 min-w-0">
                      <ColorPickerButton
                        fullWidth
                        value={draft.priceLabelColor || (isDarkTheme ? '#f0f0f0' : '#131722')}
                        onChange={(priceLabelColor) => commitDraft({ ...draft, priceLabelColor })}
                        title="Warna label"
                        modalTitle="WARNA LABEL"
                      />
                    </div>
                    <ThemedDropdown
                      value={String(draft.priceLabelFontSize ?? 12)}
                      isDarkTheme={isDarkTheme}
                      className="w-[78px] sm:w-[92px] shrink-0"
                      options={FONT_SIZES.map((sz) => ({ value: String(sz), label: String(sz) }))}
                      onChange={(val) =>
                        commitDraft({ ...draft, priceLabelFontSize: Number(val) || 12 })
                      }
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3">
                  <TvCheckbox
                    checked={rangeCfg.labelBgEnabled}
                    onChange={(labelBgEnabled) => updateRangeConfig({ labelBgEnabled })}
                    label="Latar Belakang Label"
                    isDarkTheme={isDarkTheme}
                  />
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      variant="fill"
                      disabled={!rangeCfg.labelBgEnabled}
                      value={rangeCfg.labelBgColor}
                      opacity={rangeCfg.labelBgOpacity}
                      showOpacity
                      modalTitle="WARNA LATAR BELAKANG LABEL"
                      title="Warna & transparansi latar label"
                      onCommit={(p) =>
                        updateRangeConfig({
                          labelBgColor: p.color,
                          ...(typeof p.opacity === 'number' ? { labelBgOpacity: p.opacity } : {}),
                          labelBgEnabled: true,
                        })
                      }
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: CORAK (ANNOTATION TOOLS: CATATAN, CATATAN HARGA, LABEL HARGA, PIN, TABEL, SIGNPOST, TANDA BENDERA) */}
          {activeTab === 'style' && !isImageTool && isAnnotationTool && (
            <div className="space-y-4">
              {/* Catatan (note) */}
              {isNoteTool && (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <TvCheckbox
                      checked={annCfg.textBgEnabled}
                      onChange={(textBgEnabled) => updateAnnotationConfig({ textBgEnabled })}
                      label="Latar Belakang Label"
                      isDarkTheme={isDarkTheme}
                    />
                    <div className={`${RIGHT_COL_CLS} ${!annCfg.textBgEnabled ? 'opacity-45' : ''}`}>
                      <ColorPickerButton
                        fullWidth
                        disabled={!annCfg.textBgEnabled}
                        value={annCfg.textBgColor}
                        onChange={(textBgColor) => updateAnnotationConfig({ textBgColor, textBgEnabled: true })}
                        title="Warna latar belakang label"
                        modalTitle="LATAR BELAKANG LABEL"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <TvCheckbox
                      checked={annCfg.textBorderEnabled}
                      onChange={(textBorderEnabled) => updateAnnotationConfig({ textBorderEnabled })}
                      label="Batas Label"
                      isDarkTheme={isDarkTheme}
                    />
                    <div className={`${RIGHT_COL_CLS} ${!annCfg.textBorderEnabled ? 'opacity-45' : ''}`}>
                      <ColorPickerButton
                        fullWidth
                        disabled={!annCfg.textBorderEnabled}
                        value={annCfg.textBorderColor}
                        onChange={(textBorderColor) => updateAnnotationConfig({ textBorderColor, textBorderEnabled: true })}
                        title="Warna batas label"
                        modalTitle="BATAS LABEL"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Warna Garis</span>
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        value={annCfg.lineColor}
                        onChange={(lineColor) => updateAnnotationConfig({ lineColor }, { color: lineColor })}
                        title="Warna garis"
                        modalTitle="WARNA GARIS"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Catatan harga (price_note) */}
              {isPriceNoteTool && (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Teks Label</span>
                    <div className={`${RIGHT_COL_CLS} flex items-center gap-1 sm:gap-1.5`}>
                      <div className={`w-8 sm:w-10 h-10 p-1 shrink-0 rounded-lg border flex items-center justify-center ${controlBorderCls}`}>
                        <ColorPickerButton
                          value={draft.textColor || '#ffffff'}
                          onChange={(textColor) => commitDraft({ ...draft, textColor })}
                          title="Warna teks label"
                          modalTitle="WARNA TEKS LABEL"
                          className="w-6 h-6 rounded-md border border-black/15 cursor-pointer"
                        />
                      </div>
                      <ThemedDropdown
                        value={String(draft.fontSize ?? 12)}
                        isDarkTheme={isDarkTheme}
                        className="flex-1 min-w-0"
                        options={FONT_SIZES.map((sz) => ({ value: String(sz), label: String(sz) }))}
                        onChange={(val) => commitDraft({ ...draft, fontSize: Number(val) || 12 })}
                      />
                      <button
                        type="button"
                        onClick={() => commitDraft({ ...draft, textBold: !draft.textBold })}
                        className={`w-8 sm:w-10 h-10 shrink-0 rounded-lg border text-sm font-bold flex items-center justify-center cursor-pointer transition-colors ${
                          draft.textBold ? BTN_ACTIVE_FINTECH : controlBorderCls
                        }`}
                      >
                        B
                      </button>
                      <button
                        type="button"
                        onClick={() => commitDraft({ ...draft, textItalic: !draft.textItalic })}
                        className={`w-8 sm:w-10 h-10 shrink-0 rounded-lg border text-sm italic font-serif font-bold flex items-center justify-center cursor-pointer transition-colors ${
                          draft.textItalic ? BTN_ACTIVE_FINTECH : controlBorderCls
                        }`}
                      >
                        I
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Latar Belakang Label</span>
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        value={annCfg.textBgColor}
                        onChange={(textBgColor) => updateAnnotationConfig({ textBgColor, textBgEnabled: true })}
                        title="Latar belakang label"
                        modalTitle="LATAR BELAKANG LABEL"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Batas Label</span>
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        value={annCfg.textBorderColor}
                        onChange={(textBorderColor) => updateAnnotationConfig({ textBorderColor, textBorderEnabled: true })}
                        title="Batas label"
                        modalTitle="BATAS LABEL"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Warna Garis</span>
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        value={annCfg.lineColor}
                        onChange={(lineColor) => updateAnnotationConfig({ lineColor }, { color: lineColor })}
                        title="Warna garis"
                        modalTitle="WARNA GARIS"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Label harga (price_label) */}
              {isPriceLabelTool && (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Teks</span>
                    <div className={`${RIGHT_COL_CLS} flex items-center gap-1.5`}>
                      <div className="flex-1 min-w-0">
                        <ColorPickerButton
                          fullWidth
                          value={draft.textColor || '#ffffff'}
                          onChange={(textColor) => commitDraft({ ...draft, textColor })}
                          title="Warna teks"
                          modalTitle="WARNA TEKS"
                        />
                      </div>
                      <ThemedDropdown
                        value={String(draft.fontSize ?? 14)}
                        isDarkTheme={isDarkTheme}
                        className="w-[78px] sm:w-[92px] shrink-0"
                        options={FONT_SIZES.map((sz) => ({ value: String(sz), label: String(sz) }))}
                        onChange={(val) => commitDraft({ ...draft, fontSize: Number(val) || 14 })}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Latar</span>
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        value={annCfg.textBgColor}
                        onChange={(textBgColor) => updateAnnotationConfig({ textBgColor, textBgEnabled: true })}
                        title="Warna latar"
                        modalTitle="WARNA LATAR"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Batas</span>
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        value={annCfg.textBorderColor}
                        onChange={(textBorderColor) => updateAnnotationConfig({ textBorderColor, textBorderEnabled: true })}
                        title="Warna batas"
                        modalTitle="WARNA BATAS"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Pin */}
              {isPinTool && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Label</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      value={draft.color}
                      onChange={(color) => commitDraft({ ...draft, color })}
                      title="Warna label pin"
                      modalTitle="WARNA PIN"
                    />
                  </div>
                </div>
              )}

              {/* Tanda Bendera (flag) */}
              {isFlagTool && (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Bendera</span>
                  <div className={RIGHT_COL_CLS}>
                    <ColorPickerButton
                      fullWidth
                      value={draft.color}
                      onChange={(color) => commitDraft({ ...draft, color })}
                      title="Warna bendera"
                      modalTitle="WARNA BENDERA"
                    />
                  </div>
                </div>
              )}

              {/* Signpost */}
              {isSignpostTool && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <TvCheckbox
                      checked={annCfg.pinEmoji}
                      onChange={(pinEmoji) => updateAnnotationConfig({ pinEmoji })}
                      label="Pin emoji"
                      isDarkTheme={isDarkTheme}
                    />
                    <div className={`${RIGHT_COL_CLS} flex items-center gap-1.5`}>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveSubPopover((p) => (p === 'signpost-emoji' ? 'none' : 'signpost-emoji'))
                        }
                        className={`w-10 h-10 shrink-0 rounded-lg border flex items-center justify-center text-lg cursor-pointer ${controlBorderCls}`}
                        title="Pilih emoji"
                      >
                        {annCfg.emoji || '🙂'}
                      </button>
                      <div className="flex-1 min-w-0">
                        <ColorPickerButton
                          fullWidth
                          value={annCfg.lineColor || draft.color}
                          onChange={(lineColor) =>
                            updateAnnotationConfig({ lineColor, textBgColor: lineColor }, { color: lineColor })
                          }
                          title="Warna signpost"
                          modalTitle="WARNA SIGNPOST"
                        />
                      </div>
                    </div>
                  </div>
                  {activeSubPopover === 'signpost-emoji' && (
                    <div className={`p-3 border rounded-xl grid grid-cols-8 gap-1.5 ${popoverPanelCls}`}>
                      {['🙂', '🚀', '🔥', '⚠️', '✅', '❌', '💡', '🎯', '📈', '📉', '💰', '⭐', '📌', '🏆', '👀', '⚡'].map(
                        (em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => {
                              updateAnnotationConfig({ emoji: em, pinEmoji: true });
                              setActiveSubPopover('none');
                            }}
                            className={`h-9 rounded-lg flex items-center justify-center text-lg cursor-pointer transition-colors ${
                              annCfg.emoji === em
                                ? isDarkTheme
                                  ? 'bg-[#d4d4d4]/18 text-[#fb923c]'
                                  : 'bg-[#f0f0f0]/92 text-[#ea580c]'
                                : isDarkTheme
                                  ? 'hover:bg-[#2a2e39]'
                                  : 'hover:bg-[#f0f0f0]'
                            }`}
                          >
                            {em}
                          </button>
                        )
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Tabel (table) */}
              {isTableTool && (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Latar</span>
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        value={annCfg.textBgColor}
                        onChange={(textBgColor) =>
                          updateAnnotationConfig({ textBgColor, textBgEnabled: true }, { fillColor: textBgColor })
                        }
                        title="Warna latar tabel"
                        modalTitle="WARNA LATAR TABEL"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Batas</span>
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        value={annCfg.textBorderColor}
                        onChange={(textBorderColor) =>
                          updateAnnotationConfig({ textBorderColor, textBorderEnabled: true })
                        }
                        title="Warna batas tabel"
                        modalTitle="WARNA BATAS TABEL"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Teks</span>
                    <div className={`${RIGHT_COL_CLS} flex items-center gap-1.5`}>
                      <div className="flex-1 min-w-0">
                        <ColorPickerButton
                          fullWidth
                          value={draft.textColor || '#131722'}
                          onChange={(textColor) => commitDraft({ ...draft, textColor })}
                          title="Warna teks tabel"
                          modalTitle="WARNA TEKS TABEL"
                        />
                      </div>
                      <ThemedDropdown
                        value={String(draft.fontSize ?? 14)}
                        isDarkTheme={isDarkTheme}
                        className="w-[78px] sm:w-[92px] shrink-0"
                        options={FONT_SIZES.map((sz) => ({ value: String(sz), label: String(sz) }))}
                        onChange={(val) => commitDraft({ ...draft, fontSize: Number(val) || 14 })}
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[14px] font-normal">Perataan teks</span>
                    <ThemedDropdown
                      value={annCfg.tableAlign}
                      isDarkTheme={isDarkTheme}
                      className={RIGHT_COL_CLS}
                      options={[
                        { value: 'left', label: 'Kiri' },
                        { value: 'center', label: 'Tengah' },
                        { value: 'right', label: 'Kanan' },
                      ]}
                      onChange={(val) =>
                        updateAnnotationConfig({ tableAlign: val as 'left' | 'center' | 'right' })
                      }
                    />
                  </div>

                  {/* Compact Editable Table Cells */}
                  <div className={`pt-4 border-t ${rowDividerCls} space-y-3`}>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                        ISI TABEL ({annCfg.tableRows}×{annCfg.tableCols})
                      </span>
                      <div className="flex items-center gap-2 text-[12px]">
                        <button
                          type="button"
                          onClick={() => {
                            const nextRows = Math.min(6, annCfg.tableRows + 1);
                            const nextCells = [...annCfg.tableCells];
                            while (nextCells.length < nextRows * annCfg.tableCols) nextCells.push('');
                            updateAnnotationConfig({ tableRows: nextRows, tableCells: nextCells });
                          }}
                          className={`px-2.5 py-1 rounded-lg border cursor-pointer ${controlBorderCls}`}
                        >
                          +Baris
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const nextCols = Math.min(4, annCfg.tableCols + 1);
                            const nextCells: string[] = [];
                            for (let r = 0; r < annCfg.tableRows; r++) {
                              for (let c = 0; c < nextCols; c++) {
                                nextCells.push(
                                  c < annCfg.tableCols ? annCfg.tableCells[r * annCfg.tableCols + c] || '' : ''
                                );
                              }
                            }
                            updateAnnotationConfig({ tableCols: nextCols, tableCells: nextCells });
                          }}
                          className={`px-2.5 py-1 rounded-lg border cursor-pointer ${controlBorderCls}`}
                        >
                          +Kolom
                        </button>
                      </div>
                    </div>
                    <div
                      className="grid gap-1.5"
                      style={{ gridTemplateColumns: `repeat(${annCfg.tableCols}, minmax(0, 1fr))` }}
                    >
                      {Array.from({ length: annCfg.tableRows * annCfg.tableCols }).map((_, cellIdx) => (
                        <input
                          key={cellIdx}
                          type="text"
                          value={annCfg.tableCells[cellIdx] || ''}
                          placeholder={`Sel ${cellIdx + 1}`}
                          onChange={(e) => {
                            const nextCells = [...annCfg.tableCells];
                            nextCells[cellIdx] = e.target.value;
                            updateAnnotationConfig({ tableCells: nextCells });
                          }}
                          className={`w-full h-9 px-2.5 rounded-lg border text-[13px] focus:outline-none ${controlBorderCls}`}
                        />
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 1: CORAK (CLEAN SYMMETRICAL LAYOUT FOR SHAPES, LINES & BRUSHES) */}
          {activeTab === 'style' &&
            !isImageTool &&
            !isAnnotationTool &&
            !isFibTool &&
            !isParallelChannelTool &&
            !isDisjointOrFlatTool &&
            !isRegressionTool &&
            !isPitchforkTool &&
            !isGannBoxTool &&
            !isGannSquareTool &&
            !isGannFanTool &&
            !isHarmonicPatternTool &&
            !isElliottWaveTool &&
            !isCycleSimpleTool &&
            !isTimeCyclesTool &&
            !isPositionTool &&
            !isForecastTool &&
            !isBarsPatternTool &&
            !isGhostFeedTool &&
            !isSectorTool &&
            !isAnchoredVwapTool &&
            !isVolumeProfileTool &&
            !isRangeTool && (() => {
              const isClosedShapeTool =
                ['rectangle', 'rotated_rectangle', 'circle', 'ellipse', 'triangle', 'arc', 'polyline'].includes(tid) ||
                (!tid && draft.type === 'box');
              const isBoxMidlineTool =
                tid === 'rectangle' ||
                tid === 'rotated_rectangle' ||
                (!tid && draft.type === 'box');
              return (
                <div className="space-y-4">
                  {tid === 'vertical' ? (
                    <>
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[14px] font-normal">Garis</span>
                        <div className={RIGHT_COL_CLS}>
                          <ColorPickerButton
                            fullWidth
                            variant="line"
                            value={draft.color}
                            opacity={draft.lineOpacity ?? 1}
                            width={draft.width}
                            lineStyle={draft.lineStyle || 'SOLID'}
                            showOpacity
                            showWidth
                            showLineStyle={spec.supportsLineStyle}
                            modalTitle={`GARIS ${toolLabel.toUpperCase()}`}
                            title="Warna & corak garis"
                            onCommit={(p) =>
                              commitDraft({
                                ...draft,
                                color: p.color,
                                lineOpacity: p.opacity ?? 1,
                                width: p.width ?? draft.width,
                                lineStyle: p.lineStyle ?? draft.lineStyle,
                              })
                            }
                          />
                        </div>
                      </div>
                      <div className="min-h-[40px] flex items-center">
                        <TvCheckbox
                          checked={draft.extendLeft !== false}
                          onChange={(checked) =>
                            commitDraft({
                              ...draft,
                              extendLeft: checked,
                              extendRight: checked,
                            })
                          }
                          label="Perpanjang"
                          isDarkTheme={isDarkTheme}
                        />
                      </div>
                      <div className="min-h-[40px] flex items-center">
                        <TvCheckbox
                          checked={draft.showLabel !== false}
                          onChange={(checked) => commitDraft({ ...draft, showLabel: checked })}
                          label="Label waktu"
                          isDarkTheme={isDarkTheme}
                        />
                      </div>
                    </>
                  ) : tid === 'arrow_up' || tid === 'arrow_down' ? (
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[14px] font-normal">Warna</span>
                      <div className={RIGHT_COL_CLS}>
                        <ColorPickerButton
                          fullWidth
                          value={draft.color}
                          onChange={(color) => commitDraft({ ...draft, color })}
                          title={`Warna ${toolLabel.toLowerCase()}`}
                          modalTitle={`WARNA ${toolLabel.toUpperCase()}`}
                        />
                      </div>
                    </div>
                  ) : tid === 'arrow_marker' ? (
                    <>
                      <div className="flex items-center justify-between gap-3">
                        <TvCheckbox
                          checked={draft.fillEnabled !== false && (draft.fillOpacity ?? 0.2) > 0}
                          onChange={(checked) =>
                            commitDraft({
                              ...draft,
                              fillEnabled: checked,
                              fillOpacity: checked
                                ? Math.max(0.15, draft.fillOpacity || 0.2)
                                : (draft.fillOpacity ?? 0.2),
                            })
                          }
                          label="Latar"
                          isDarkTheme={isDarkTheme}
                        />
                        <div className={RIGHT_COL_CLS}>
                          <ColorPickerButton
                            fullWidth
                            variant="fill"
                            disabled={draft.fillEnabled === false}
                            value={draft.fillColor || draft.color}
                            opacity={draft.fillOpacity ?? 0.2}
                            showOpacity
                            maxOpacity={1}
                            modalTitle={`LATAR ${toolLabel.toUpperCase()}`}
                            title="Warna & transparansi latar"
                            onCommit={(p) =>
                              commitDraft({
                                ...draft,
                                fillEnabled: (p.opacity ?? 0.2) > 0,
                                fillColor: p.color,
                                fillOpacity: p.opacity ?? (draft.fillOpacity ?? 0.2),
                              })
                            }
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <TvCheckbox
                          checked={draft.showBorder !== false}
                          onChange={(checked) => commitDraft({ ...draft, showBorder: checked })}
                          label="Batas"
                          isDarkTheme={isDarkTheme}
                        />
                        <div className={RIGHT_COL_CLS}>
                          <ColorPickerButton
                            fullWidth
                            variant="line"
                            disabled={draft.showBorder === false}
                            value={draft.color}
                            opacity={draft.lineOpacity ?? 1}
                            width={draft.width}
                            lineStyle={draft.lineStyle || 'SOLID'}
                            showOpacity
                            showWidth
                            showLineStyle={spec.supportsLineStyle}
                            modalTitle={`BATAS ${toolLabel.toUpperCase()}`}
                            title="Warna & corak batas"
                            onCommit={(p) =>
                              commitDraft({
                                ...draft,
                                color: p.color,
                                lineOpacity: p.opacity ?? 1,
                                width: p.width ?? draft.width,
                                lineStyle: p.lineStyle ?? draft.lineStyle,
                              })
                            }
                          />
                        </div>
                      </div>
                    </>
                  ) : isClosedShapeTool ? (
                    <>
                      {/* Row 1: Perpanjang */}
                      {spec.supportsExtend && (
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[14px] font-normal">Perpanjang</span>
                          <ThemedDropdown
                            value={extendMode}
                            isDarkTheme={isDarkTheme}
                            className={RIGHT_COL_CLS}
                            options={[
                              { value: 'none', label: 'Jangan perpanjang' },
                              { value: 'left', label: 'Perpanjang garis ke kiri' },
                              { value: 'right', label: 'Perpanjang garis ke kanan' },
                              { value: 'both', label: 'Perpanjang keduanya' },
                            ]}
                            onChange={(val) =>
                              commitDraft({
                                ...draft,
                                extendLeft: val === 'left' || val === 'both',
                                extendRight: val === 'right' || val === 'both',
                              })
                            }
                          />
                        </div>
                      )}

                      {/* Row 2: Batas */}
                      <div className="flex items-center justify-between gap-3">
                        <TvCheckbox
                          checked={draft.showBorder !== false}
                          onChange={(checked) => commitDraft({ ...draft, showBorder: checked })}
                          label="Batas"
                          isDarkTheme={isDarkTheme}
                        />
                        <div className={RIGHT_COL_CLS}>
                          <ColorPickerButton
                            fullWidth
                            variant="line"
                            disabled={draft.showBorder === false}
                            value={draft.color}
                            opacity={draft.lineOpacity ?? 1}
                            width={draft.width}
                            lineStyle={draft.lineStyle || 'SOLID'}
                            showOpacity
                            showWidth
                            showLineStyle={spec.supportsLineStyle}
                            modalTitle={`BATAS ${toolLabel.toUpperCase()}`}
                            title="Warna & corak batas"
                            onCommit={(p) =>
                              commitDraft({
                                ...draft,
                                color: p.color,
                                lineOpacity: p.opacity ?? 1,
                                width: p.width ?? draft.width,
                                lineStyle: p.lineStyle ?? draft.lineStyle,
                              })
                            }
                          />
                        </div>
                      </div>

                      {/* Row 3: Garis tengah (strictly for box/rectangle tools) */}
                      {isBoxMidlineTool && (
                        <div className="flex items-center justify-between gap-3">
                          <TvCheckbox
                            checked={Boolean(draft.showMidpoint)}
                            onChange={(checked) => commitDraft({ ...draft, showMidpoint: checked })}
                            label="Garis tengah"
                            isDarkTheme={isDarkTheme}
                          />
                          <div className={RIGHT_COL_CLS}>
                            <ColorPickerButton
                              fullWidth
                              variant="line"
                              disabled={!draft.showMidpoint}
                              value={draft.midlineColor || draft.color}
                              opacity={draft.midlineOpacity ?? 0.65}
                              width={draft.midlineWidth ?? 1}
                              lineStyle={draft.midlineStyle || 'DASHED'}
                              showOpacity
                              showWidth
                              showLineStyle
                              modalTitle="GARIS TENGAH"
                              title="Warna & corak garis tengah"
                              onCommit={(p) =>
                                commitDraft({
                                  ...draft,
                                  midlineColor: p.color,
                                  midlineOpacity: p.opacity ?? 0.65,
                                  midlineWidth: p.width ?? (draft.midlineWidth ?? 1),
                                  midlineStyle: p.lineStyle ?? (draft.midlineStyle || 'DASHED'),
                                })
                              }
                            />
                          </div>
                        </div>
                      )}

                      {/* Row 4: Latar */}
                      {spec.supportsFill && (
                        <div className="flex items-center justify-between gap-3">
                          <TvCheckbox
                            checked={draft.fillEnabled !== false && (draft.fillOpacity ?? 0.2) > 0}
                            onChange={(checked) =>
                              commitDraft({
                                ...draft,
                                fillEnabled: checked,
                                fillOpacity: checked
                                  ? Math.max(0.15, draft.fillOpacity || 0.2)
                                  : (draft.fillOpacity ?? 0.2),
                              })
                            }
                            label="Latar"
                            isDarkTheme={isDarkTheme}
                          />
                          <div className={RIGHT_COL_CLS}>
                            <ColorPickerButton
                              fullWidth
                              variant="fill"
                              disabled={draft.fillEnabled === false}
                              value={draft.fillColor || draft.color}
                              opacity={draft.fillOpacity ?? 0.2}
                              showOpacity
                              maxOpacity={0.85}
                              modalTitle={`LATAR ${toolLabel.toUpperCase()}`}
                              title="Warna & transparansi latar"
                              onCommit={(p) =>
                                commitDraft({
                                  ...draft,
                                  fillEnabled: (p.opacity ?? 0.2) > 0,
                                  fillColor: p.color,
                                  fillOpacity: p.opacity ?? (draft.fillOpacity ?? 0.2),
                                })
                              }
                            />
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      {/* Row 1: Garis + Bottom-sheet Style Picker + Endpoint arrows */}
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[14px] font-normal">Garis</span>
                        <div className={`${RIGHT_COL_CLS} flex items-center gap-1.5`}>
                          <div className="flex-1 min-w-0">
                            <ColorPickerButton
                              fullWidth
                              variant="line"
                              value={draft.color}
                              opacity={
                                draft.toolId === 'highlighter'
                                  ? (draft.fillOpacity ?? 0.35)
                                  : (draft.lineOpacity ?? 1)
                              }
                              width={draft.width}
                              lineStyle={draft.lineStyle || 'SOLID'}
                              showOpacity
                              showWidth
                              showLineStyle={spec.supportsLineStyle}
                              minOpacity={spec.isFreehand ? 0.1 : 0}
                              modalTitle={`GARIS ${toolLabel.toUpperCase()}`}
                              title="Warna & corak garis"
                              onCommit={(p) =>
                                commitDraft({
                                  ...draft,
                                  color: p.color,
                                  lineOpacity: p.opacity ?? 1,
                                  ...(spec.isFreehand
                                    ? {
                                        fillOpacity:
                                          p.opacity ??
                                          (draft.toolId === 'highlighter' ? 0.35 : 1),
                                      }
                                    : {}),
                                  width: p.width ?? draft.width,
                                  lineStyle: p.lineStyle ?? draft.lineStyle,
                                })
                              }
                            />
                          </div>

                          {spec.supportsArrow && (
                            <>
                              <button
                                type="button"
                                title="Ujung Kiri (Normal / Panah)"
                                aria-label="Ujung Kiri"
                                onClick={() =>
                                  commitDraft({ ...draft, leftArrow: !isLeftArrowActive })
                                }
                                className={`w-9 sm:w-10 h-10 shrink-0 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                                  isLeftArrowActive
                                    ? isDarkTheme
                                      ? 'border-[#d4d4d4]/28 bg-[#d4d4d4]/18 text-[#fb923c]'
                                      : 'border-[#d4d4d4] bg-[#f0f0f0]/92 text-[#ea580c]'
                                    : controlBorderCls
                                }`}
                              >
                                <EndpointToggleIcon side="left" isArrow={isLeftArrowActive} />
                              </button>
                              <button
                                type="button"
                                title="Ujung Kanan (Normal / Panah)"
                                aria-label="Ujung Kanan"
                                onClick={() =>
                                  commitDraft({
                                    ...draft,
                                    rightArrow: !isRightArrowActive,
                                    arrowHead: !isRightArrowActive,
                                  })
                                }
                                className={`w-9 sm:w-10 h-10 shrink-0 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                                  isRightArrowActive
                                    ? isDarkTheme
                                      ? 'border-[#d4d4d4]/28 bg-[#d4d4d4]/18 text-[#fb923c]'
                                      : 'border-[#d4d4d4] bg-[#f0f0f0]/92 text-[#ea580c]'
                                    : controlBorderCls
                                }`}
                              >
                                <EndpointToggleIcon side="right" isArrow={isRightArrowActive} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Row 2: Perpanjang */}
                      {spec.supportsExtend && (
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[14px] font-normal">Perpanjang</span>
                          <ThemedDropdown
                            value={extendMode}
                            isDarkTheme={isDarkTheme}
                            className={RIGHT_COL_CLS}
                            options={[
                              { value: 'none', label: 'Jangan perpanjang' },
                              { value: 'left', label: 'Perpanjang garis ke kiri' },
                              { value: 'right', label: 'Perpanjang garis ke kanan' },
                              { value: 'both', label: 'Perpanjang keduanya' },
                            ]}
                            onChange={(val) =>
                              commitDraft({
                                ...draft,
                                extendLeft: val === 'left' || val === 'both',
                                extendRight: val === 'right' || val === 'both',
                              })
                            }
                          />
                        </div>
                      )}

                      {/* Row 4: Label harga */}
                      {(['trendline', 'ray', 'info_line', 'extended_line', 'trend_angle', 'arrow', 'horizontal', 'horizontal_ray', 'cross_line'].includes(tid) || (!tid && isLineOrHorzTool)) && (
                        <div className="min-h-[40px] flex items-center">
                          <TvCheckbox
                            checked={
                              isLineOrHorzTool
                                ? draft.showPriceLabels !== false
                                : Boolean(draft.showPriceLabels ?? (draft.showLabel !== false))
                            }
                            onChange={(checked) =>
                              commitDraft(
                                isLineOrHorzTool
                                  ? { ...draft, showPriceLabels: checked }
                                  : { ...draft, showPriceLabels: checked, showLabel: checked }
                              )
                            }
                            label={isLineOrHorzTool ? 'Label Harga' : 'Label harga'}
                            isDarkTheme={isDarkTheme}
                          />
                        </div>
                      )}

                      {/* Row 4b: Label waktu on cross_line */}
                      {tid === 'cross_line' && (
                        <div className="min-h-[40px] flex items-center">
                          <TvCheckbox
                            checked={draft.showLabel !== false}
                            onChange={(checked) => commitDraft({ ...draft, showLabel: checked })}
                            label="Label waktu"
                            isDarkTheme={isDarkTheme}
                          />
                        </div>
                      )}

                      {/* Latar for open curves/paths with fill support */}
                      {spec.supportsFill && (
                        <div className="flex items-center justify-between gap-3">
                          <TvCheckbox
                            checked={draft.fillEnabled !== false && (draft.fillOpacity ?? 0.2) > 0}
                            onChange={(checked) =>
                              commitDraft({
                                ...draft,
                                fillEnabled: checked,
                                fillOpacity: checked
                                  ? Math.max(0.15, draft.fillOpacity || 0.2)
                                  : (draft.fillOpacity ?? 0.2),
                              })
                            }
                            label="Latar"
                            isDarkTheme={isDarkTheme}
                          />
                          <div className={RIGHT_COL_CLS}>
                            <ColorPickerButton
                              fullWidth
                              variant="fill"
                              disabled={draft.fillEnabled === false}
                              value={draft.fillColor || draft.color}
                              opacity={draft.fillOpacity ?? 0.2}
                              showOpacity
                              maxOpacity={0.85}
                              modalTitle={`LATAR ${toolLabel.toUpperCase()}`}
                              title="Warna & transparansi latar"
                              onCommit={(p) =>
                                commitDraft({
                                  ...draft,
                                  fillEnabled: (p.opacity ?? 0.2) > 0,
                                  fillColor: p.color,
                                  fillOpacity: p.opacity ?? (draft.fillOpacity ?? 0.2),
                                })
                              }
                            />
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  {/* Section: INFO */}
                  {spec.supportsLabelStats && spec.minPoints >= 2 && (
                    <div className={`pt-4 border-t ${rowDividerCls} space-y-4`}>
                      <span className="text-[11px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                        INFO
                      </span>

                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[14px] font-normal">Statistik</span>
                        <button
                          type="button"
                          onClick={() => setShowStatsSheet((p) => !p)}
                          className={`${RIGHT_COL_CLS} h-10 px-3 rounded-lg border flex items-center justify-between gap-2 text-[14px] font-normal cursor-pointer transition-colors ${controlBorderCls} ${
                            showStatsSheet ? (isDarkTheme ? '!border-[#ea580c]' : '!border-[#ea580c]') : ''
                          }`}
                        >
                          <span className="truncate">{statsSummaryLabel}</span>
                          <ChevronDown
                            className={`w-4 h-4 shrink-0 text-[#737373] dark:text-[#8a8a8a] transition-transform ${
                              showStatsSheet ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-3">
                        <span className="text-[14px] font-normal">Posisi statistik</span>
                        <ThemedDropdown
                          value={effectiveStatsPosition}
                          isDarkTheme={isDarkTheme}
                          className={RIGHT_COL_CLS}
                          options={[
                            { value: 'left', label: 'Kiri' },
                            { value: 'center', label: 'Tengah' },
                            { value: 'right', label: 'Kanan' },
                          ]}
                          onChange={(val) =>
                            commitDraft({
                              ...draft,
                              statsPosition: val as 'left' | 'center' | 'right',
                            })
                          }
                        />
                      </div>

                      <div className="min-h-[40px] flex items-center">
                        <TvCheckbox
                          checked={effectiveAlwaysShowStats}
                          onChange={(checked) => {
                            const anyEnabled = Object.values(resolvedStatsItems).some(Boolean);
                            commitDraft({
                              ...draft,
                              alwaysShowStats: checked,
                              statsMode: anyEnabled ? (checked ? 'show' : 'selected') : 'hidden',
                            });
                          }}
                          label="Selalu tampilkan statistik"
                          isDarkTheme={isDarkTheme}
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

          {/* TAB 2: TEKS */}
          {activeTab === 'text' && !isImageTool && supportsTextTab && (
            <div className="space-y-4">
              {isCommentTool ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Teks</span>
                  <div className={`${RIGHT_COL_CLS} flex items-center gap-1.5`}>
                    <div className="flex-1 min-w-0">
                      <ColorPickerButton
                        fullWidth
                        value={draft.textColor || '#ffffff'}
                        onChange={(textColor) => commitDraft({ ...draft, textColor })}
                        title="Warna teks"
                        modalTitle="WARNA TEKS"
                      />
                    </div>
                    <ThemedDropdown
                      value={String(draft.fontSize ?? 16)}
                      isDarkTheme={isDarkTheme}
                      className="w-[74px] sm:w-[86px] shrink-0"
                      options={FONT_SIZES.map((sz) => ({ value: String(sz), label: String(sz) }))}
                      onChange={(val) => commitDraft({ ...draft, fontSize: Number(val) || 16 })}
                    />
                  </div>
                </div>
              ) : !isPriceNoteTool && !isRangeTool ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal">Teks</span>
                  <div className={`${RIGHT_COL_CLS} flex items-center gap-1 sm:gap-1.5`}>
                    <div className={`w-8 sm:w-10 h-10 p-1 rounded-lg border flex items-center justify-center shrink-0 ${controlBorderCls}`}>
                      <ColorPickerButton
                        value={draft.textColor || draft.color}
                        onChange={(textColor) => commitDraft({ ...draft, textColor })}
                        title="Warna teks"
                        modalTitle="WARNA TEKS GAMBAR"
                        className="w-6 h-6 rounded-md cursor-pointer border border-black/15"
                      />
                    </div>

                    <ThemedDropdown
                      value={String(draft.fontSize ?? 12)}
                      isDarkTheme={isDarkTheme}
                      align="right"
                      className="flex-1 min-w-0"
                      options={FONT_SIZES.map((sz) => ({
                        value: String(sz),
                        label: isTextAnnotationTool || isCalloutTool ? String(sz) : `${sz} px`,
                      }))}
                      onChange={(val) => commitDraft({ ...draft, fontSize: Number(val) || 12 })}
                    />

                    <button
                      type="button"
                      title="Tebal (Bold)"
                      aria-label="Tebal"
                      onClick={() => commitDraft({ ...draft, textBold: !draft.textBold })}
                      className={`w-8 sm:w-10 h-10 shrink-0 rounded-lg border text-sm font-bold flex items-center justify-center cursor-pointer transition-colors ${
                        draft.textBold ? BTN_ACTIVE_FINTECH : controlBorderCls
                      }`}
                    >
                      B
                    </button>

                    <button
                      type="button"
                      title="Miring (Italic)"
                      aria-label="Miring"
                      onClick={() => commitDraft({ ...draft, textItalic: !draft.textItalic })}
                      className={`w-8 sm:w-10 h-10 shrink-0 rounded-lg border text-sm italic font-serif font-bold flex items-center justify-center cursor-pointer transition-colors ${
                        draft.textItalic ? BTN_ACTIVE_FINTECH : controlBorderCls
                      }`}
                    >
                      I
                    </button>
                  </div>
                </div>
              ) : null}

              <textarea
                id="input_drawing_settings_text"
                ref={textAreaRef}
                rows={4}
                value={draft.labelText || ''}
                onChange={(e) => commitDraft({ ...draft, labelText: e.target.value })}
                placeholder="Tambahkan teks"
                className={`w-full px-3.5 py-2.5 rounded-lg border text-[13.5px] sm:text-[14px] focus:outline-none resize-none ${controlBorderCls}`}
              />

              {/* Latar / Batas / Pembungkus Teks for Teks, Teks terjangkar, Callout (Label), Komentar */}
              {(isTextAnnotationTool || isCalloutTool || isCommentTool) ? (
                <div className="space-y-4 pt-1">
                  {/* Latar */}
                  <div className="flex items-center justify-between gap-3">
                    {isTextAnnotationTool ? (
                      <TvCheckbox
                        checked={annCfg.textBgEnabled}
                        onChange={(textBgEnabled) => updateAnnotationConfig({ textBgEnabled })}
                        label="Latar"
                        isDarkTheme={isDarkTheme}
                      />
                    ) : (
                      <span className="text-[14px] font-normal">Latar</span>
                    )}
                    <div className={RIGHT_COL_CLS}>
                      <ColorPickerButton
                        fullWidth
                        variant="fill"
                        disabled={isTextAnnotationTool && !annCfg.textBgEnabled}
                        value={annCfg.textBgColor}
                        opacity={annCfg.textBgOpacity}
                        showOpacity
                        modalTitle="WARNA LATAR TEKS"
                        title="Warna & transparansi latar teks"
                        onCommit={(p) =>
                          updateAnnotationConfig({
                            textBgColor: p.color,
                            ...(typeof p.opacity === 'number' ? { textBgOpacity: p.opacity } : {}),
                            textBgEnabled: true,
                          })
                        }
                      />
                    </div>
                  </div>

                  {/* Batas */}
                  <div className="flex items-center justify-between gap-3">
                    {isTextAnnotationTool ? (
                      <TvCheckbox
                        checked={annCfg.textBorderEnabled}
                        onChange={(textBorderEnabled) => updateAnnotationConfig({ textBorderEnabled })}
                        label="Batas"
                        isDarkTheme={isDarkTheme}
                      />
                    ) : (
                      <span className="text-[14px] font-normal">Batas</span>
                    )}
                    <div className={RIGHT_COL_CLS}>
                      {isCalloutTool ? (
                        <ColorPickerButton
                          fullWidth
                          variant="line"
                          value={annCfg.textBorderColor}
                          width={annCfg.textBorderWidth}
                          lineStyle={annCfg.textBorderStyle}
                          showOpacity={false}
                          showWidth
                          showLineStyle
                          modalTitle="WARNA BATAS"
                          title="Warna & corak batas"
                          onCommit={(p) =>
                            updateAnnotationConfig({
                              textBorderColor: p.color,
                              ...(typeof p.width === 'number' ? { textBorderWidth: p.width } : {}),
                              ...(p.lineStyle ? { textBorderStyle: p.lineStyle } : {}),
                              textBorderEnabled: true,
                            })
                          }
                        />
                      ) : (
                        <ColorPickerButton
                          fullWidth
                          disabled={isTextAnnotationTool && !annCfg.textBorderEnabled}
                          value={annCfg.textBorderColor}
                          onChange={(textBorderColor) =>
                            updateAnnotationConfig({ textBorderColor, textBorderEnabled: true })
                          }
                          title="Warna batas"
                          modalTitle="WARNA BATAS"
                        />
                      )}
                    </div>
                  </div>

                  {/* Pembungkus Teks */}
                  {(isTextAnnotationTool || isCalloutTool) && (
                    <div className="min-h-[40px] flex items-center">
                      <TvCheckbox
                        checked={annCfg.textWrap}
                        onChange={(textWrap) => updateAnnotationConfig({ textWrap })}
                        label="Pembungkus Teks"
                        isDarkTheme={isDarkTheme}
                      />
                    </div>
                  )}
                </div>
              ) : !['note', 'price_note', 'pin', 'signpost', 'triangle', 'rotated_rectangle', 'circle', 'ellipse'].includes(tid) && !isRangeTool ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[14px] font-normal shrink-0">Perataan teks</span>
                  <div className={`${RIGHT_COL_CLS} grid grid-cols-2 gap-1.5`}>
                    <ThemedDropdown
                      value={draft.textVAlign || 'top'}
                      isDarkTheme={isDarkTheme}
                      className="w-full"
                      options={[
                        { value: 'top', label: 'Teratas' },
                        { value: 'middle', label: 'Tengah' },
                        { value: 'bottom', label: 'Bawah' },
                      ]}
                      onChange={(val) =>
                        commitDraft({
                          ...draft,
                          textVAlign: val as 'top' | 'middle' | 'bottom',
                        })
                      }
                    />

                    <ThemedDropdown
                      value={draft.textHAlign || 'center'}
                      isDarkTheme={isDarkTheme}
                      className="w-full"
                      options={[
                        { value: 'left', label: 'Kiri' },
                        { value: 'center', label: 'Tengah' },
                        { value: 'right', label: 'Kanan' },
                      ]}
                      onChange={(val) =>
                        commitDraft({
                          ...draft,
                          textHAlign: val as 'left' | 'center' | 'right',
                        })
                      }
                    />
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* TAB 3: KOORDINAT */}
          {activeTab === 'coordinates' && supportsCoordsTab && (
            <div className="space-y-4">
              {isPosition && (
                <div className={`p-3.5 border rounded-xl space-y-3 ${popoverPanelCls}`}>
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                      TARGET & STOP LOSS
                    </span>
                    <span className="text-[12px] font-mono-num font-semibold px-2.5 py-0.5 rounded-md bg-[#f0f0f0]/92 text-[#131722] border border-[#e5e5e5] dark:bg-[#d4d4d4]/14 dark:text-[#e5e5e5] dark:border-[#d4d4d4]/20">
                      R:R 1:{rrRatio}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="text-[12px] font-medium text-[#059669] block mb-1.5">
                        Take Profit (TP)
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={typeof draft.tpPrice === 'number' ? Number(draft.tpPrice.toFixed(decimals)) : ''}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (Number.isFinite(v)) commitDraft({ ...draft, tpPrice: v });
                        }}
                        className={`w-full h-10 px-3 rounded-lg border font-mono-num text-[13px] focus:outline-none ${controlBorderCls}`}
                      />
                    </div>
                    <div>
                      <label className="text-[12px] font-medium text-[#dc2626] block mb-1.5">
                        Stop Loss (SL)
                      </label>
                      <input
                        type="number"
                        step="any"
                        value={typeof draft.slPrice === 'number' ? Number(draft.slPrice.toFixed(decimals)) : ''}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (Number.isFinite(v)) commitDraft({ ...draft, slPrice: v });
                        }}
                        className={`w-full h-10 px-3 rounded-lg border font-mono-num text-[13px] focus:outline-none ${controlBorderCls}`}
                      />
                    </div>
                  </div>
                </div>
              )}

              {(() => {
                const pointEntries =
                  spec.isFreehand && draft.points.length > 4
                    ? [
                        { pt: draft.points[0], idx: 0, label: '#1 (awal)' },
                        {
                          pt: draft.points[draft.points.length - 1],
                          idx: draft.points.length - 1,
                          label: '#2 (akhir)',
                        },
                      ]
                    : draft.points.map((pt, idx) => ({
                        pt,
                        idx,
                        label: `#${idx + 1} (harga, bar)`,
                      }));

                const isHorizontalOnly = tid === 'horizontal' || (!tid && draft.type === 'horizontal');

                return (
                  <div className="space-y-3">
                    {pointEntries.length > 0 && (
                      <div className={`flex items-center justify-between gap-3 pb-1 border-b ${rowDividerCls}`}>
                        <span className="text-[10.5px] font-mono-num font-semibold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] shrink-0 w-[108px] sm:w-[126px]">
                          Titik
                        </span>
                        <div className={`grid ${isHorizontalOnly ? 'grid-cols-1' : 'grid-cols-2'} gap-2 flex-1 min-w-0`}>
                          <span className="text-[10.5px] font-mono-num font-semibold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                            Harga
                          </span>
                          {!isHorizontalOnly && (
                            <span className="text-[10.5px] font-mono-num font-semibold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                              {candles.length > 0 ? 'Bar' : 'Waktu'}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                    {pointEntries.map(({ pt, idx, label }) => {
                      const barVal = resolveBarIndexFromTime(pt.time);
                      return (
                        <div key={idx} className="flex items-center justify-between gap-3">
                          <span className="text-[13.5px] sm:text-[14px] font-normal shrink-0 w-[108px] sm:w-[126px] truncate">
                            {isHorizontalOnly ? `#${idx + 1} (harga)` : label}
                          </span>
                          <div className={`grid ${isHorizontalOnly ? 'grid-cols-1' : 'grid-cols-2'} gap-2 flex-1 min-w-0`}>
                            <input
                              type="number"
                              step="any"
                              aria-label={`Harga ${label}`}
                              value={typeof pt.price === 'number' ? Number(pt.price.toFixed(decimals)) : ''}
                              onChange={(e) => {
                                const val = parseFloat(e.target.value);
                                if (Number.isFinite(val)) updatePoint(idx, { price: val });
                              }}
                              className={`w-full h-10 px-3 rounded-lg border font-mono-num text-[13.5px] focus:outline-none ${controlBorderCls}`}
                            />
                            {!isHorizontalOnly && (candles.length > 0 ? (
                              <input
                                type="number"
                                step={1}
                                aria-label={`Bar ${label}`}
                                value={barVal}
                                onChange={(e) => {
                                  const barIdx = parseInt(e.target.value, 10);
                                  const mappedTime = resolveTimeFromBarIndex(barIdx);
                                  if (mappedTime !== null) updatePoint(idx, { time: mappedTime });
                                }}
                                className={`w-full h-10 px-3 rounded-lg border font-mono-num text-[13.5px] focus:outline-none ${controlBorderCls}`}
                              />
                            ) : (
                              <input
                                type="datetime-local"
                                value={formatUnixToLocalInput(pt.time)}
                                onChange={(e) => {
                                  const unix = parseLocalInputToUnix(e.target.value);
                                  if (unix !== null) updatePoint(idx, { time: unix });
                                }}
                                className={`w-full h-10 px-2.5 rounded-lg border font-mono-num text-[12px] focus:outline-none ${controlBorderCls}`}
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>
          )}

          {/* TAB 4: VISIBILITAS */}
          {activeTab === 'visibility' && (
            <div className="space-y-4">
              <div className="min-h-[40px] flex items-center">
                <TvCheckbox
                  checked={vis.ticks}
                  onChange={(checked) => updateVisibility({ ticks: checked })}
                  label="Tick"
                  isDarkTheme={isDarkTheme}
                />
              </div>

              {visibilityRangeRows.map((row) => {
                const enabled = vis[row.key];
                const minVal = vis[row.minKey] as number;
                const maxVal = vis[row.maxKey] as number;
                return (
                  <div key={row.key} className="flex items-center justify-between gap-3">
                    <TvCheckbox
                      checked={enabled}
                      onChange={(checked) => updateVisibility({ [row.key]: checked })}
                      label={row.label}
                      isDarkTheme={isDarkTheme}
                    />

                    <div className={`${RIGHT_COL_CLS} flex items-center gap-1.5 ${!enabled ? 'opacity-45' : ''}`}>
                      <input
                        type="number"
                        min={row.absMin}
                        max={row.absMax}
                        disabled={!enabled}
                        aria-label={`Minimum ${row.label}`}
                        value={minVal}
                        onChange={(e) => {
                          const v = Math.max(
                            row.absMin,
                            Math.min(row.absMax, Number(e.target.value) || row.absMin)
                          );
                          updateVisibility({ [row.minKey]: v });
                        }}
                        className={`flex-1 min-w-0 h-10 px-2 text-center rounded-lg border font-mono-num text-[13.5px] focus:outline-none ${controlBorderCls}`}
                      />
                      <span className="text-[#737373] dark:text-[#8a8a8a] font-medium select-none shrink-0">—</span>
                      <input
                        type="number"
                        min={row.absMin}
                        max={row.absMax}
                        disabled={!enabled}
                        aria-label={`Maksimum ${row.label}`}
                        value={maxVal}
                        onChange={(e) => {
                          const v = Math.max(
                            row.absMin,
                            Math.min(row.absMax, Number(e.target.value) || row.absMax)
                          );
                          updateVisibility({ [row.maxKey]: v });
                        }}
                        className={`flex-1 min-w-0 h-10 px-2 text-center rounded-lg border font-mono-num text-[13.5px] focus:outline-none ${controlBorderCls}`}
                      />
                    </div>
                  </div>
                );
              })}

              <div className="min-h-[40px] flex items-center">
                <TvCheckbox
                  checked={vis.ranges}
                  onChange={(checked) => updateVisibility({ ranges: checked })}
                  label="Ranges"
                  isDarkTheme={isDarkTheme}
                />
              </div>

              <div className={`pt-4 border-t ${rowDividerCls} grid grid-cols-2 gap-2.5`}>
                <button
                  type="button"
                  onClick={() => commitDraft({ ...draft, locked: !draft.locked })}
                  className={`h-10 px-3 rounded-lg border flex items-center justify-center gap-2 text-[13px] font-medium cursor-pointer transition-colors ${
                    draft.locked
                      ? isDarkTheme
                        ? 'border-[#d4d4d4]/28 bg-[#d4d4d4]/18 text-[#fb923c]'
                        : 'border-[#d4d4d4] bg-[#f0f0f0]/92 text-[#ea580c]'
                      : controlBorderCls
                  }`}
                >
                  {draft.locked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                  <span>{draft.locked ? 'Terkunci' : 'Kunci Posisi'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => commitDraft({ ...draft, hidden: !draft.hidden })}
                  className={`h-10 px-3 rounded-lg border flex items-center justify-center gap-2 text-[13px] font-medium cursor-pointer transition-colors ${
                    draft.hidden
                      ? isDarkTheme
                        ? 'border-[#d4d4d4]/28 bg-[#d4d4d4]/18 text-[#fb923c]'
                        : 'border-[#d4d4d4] bg-[#f0f0f0]/92 text-[#ea580c]'
                      : controlBorderCls
                  }`}
                >
                  {draft.hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  <span>{draft.hidden ? 'Disembunyikan' : 'Tampil di Chart'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Floating Split-Capsule Footer Bar */}
      <footer
        className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-5 pt-2 fintech-floating-footer select-none"
        style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
      >
        <div className={`pointer-events-none max-w-2xl mx-auto w-full relative flex items-center ${isImageTool ? 'justify-end' : 'justify-between'} gap-2`}>
          {/* Click-away backdrop for Template Popover */}
          {!isImageTool && showTemplatePopover && (
            <div
              className="pointer-events-auto fixed inset-0 z-20"
              onClick={() => setShowTemplatePopover(false)}
            />
          )}

          {/* Template Menu Popover anchored to bottom-left Template button */}
          {!isImageTool && showTemplatePopover && (
            <div
              className={`pointer-events-auto absolute left-0 bottom-full mb-2.5 w-[276px] sm:w-[292px] max-w-[calc(100vw-24px)] rounded-2xl fintech-popover overflow-hidden z-30 ${
                isDarkTheme ? 'text-[#e5e5e5]' : 'text-[#131722]'
              }`}
            >
              <DrawingTemplateMenuContent
                stroke={draft}
                toolLabel={toolLabel}
                templates={templates}
                isDarkTheme={isDarkTheme}
                onOpenSaveModal={() => {
                  setShowTemplatePopover(false);
                  setShowSaveTemplateModal(true);
                }}
                onApplyDefault={() => {
                  commitDraft(resetStrokeStyleToDefault(draft));
                  setShowTemplatePopover(false);
                }}
                onApplyTemplate={(tpl) => {
                  commitDraft(applyDrawingTemplateToStroke(draft, tpl));
                  setShowTemplatePopover(false);
                }}
                onDeleteTemplate={(tplId) =>
                  setTemplates(deleteDrawingTemplate(tplId, draft.toolId, draft.type))
                }
              />
            </div>
          )}

          {/* Left Floating Template Popover Trigger (TradingView bottom-left Template dropdown) */}
          {!isImageTool && (
            <button
              type="button"
              title="Template Gambar"
              aria-label="Template Gambar"
              aria-expanded={showTemplatePopover}
              onClick={() => setShowTemplatePopover((p) => !p)}
              className={`pointer-events-auto relative h-[50px] pl-3.5 pr-4 rounded-full fintech-capsule flex items-center gap-2 cursor-pointer transition-colors active:scale-95 shrink-0 z-30 ${
                showTemplatePopover
                  ? 'border-[#ea580c] dark:border-[#fb923c] text-[#ea580c] dark:text-[#fb923c]'
                  : isDarkTheme
                    ? 'text-[#e5e5e5] hover:border-[#ea580c]'
                    : 'text-[#131722] hover:border-[#ea580c]'
              }`}
            >
              <TemplateGridPlusIcon className="w-4 h-4 shrink-0" />
              <span className="text-[13px] font-semibold whitespace-nowrap">Template</span>
              <ChevronUp
                className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                  showTemplatePopover ? 'rotate-180' : ''
                }`}
                strokeWidth={1}
              />
            </button>
          )}

          {/* Right Floating Capsule: Batal & Ok */}
          <div className="pointer-events-auto relative h-[50px] p-[5px] rounded-full fintech-capsule flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={handleCancel}
              className={`h-[38px] min-w-[74px] px-4 rounded-full border text-[13px] font-medium cursor-pointer transition-colors ${
                isDarkTheme
                  ? 'bg-[#2a2e39]/90 border-[#363a45] text-[#e5e5e5] hover:bg-[#2a2e39]'
                  : 'bg-[#ffffff]/85 border-[#e5e5e5] text-[#131722] hover:bg-[#f0f0f0]'
              }`}
            >
              Batal
            </button>
            <button
              id="btn_drawing_settings_ok"
              type="button"
              onClick={handleConfirm}
              className={`h-[38px] min-w-[74px] px-5 rounded-full text-[13px] font-bold cursor-pointer transition-all ${BTN_PRIMARY_FINTECH}`}
            >
              Ok
            </button>
          </div>
        </div>
      </footer>

      {/* Multi-select Statistik Bottom Sheet */}
      {showStatsSheet && (
        <div
          className="fixed inset-0 z-[240] flex flex-col justify-end bg-[#131722]/65"
          onClick={() => setShowStatsSheet(false)}
        >
          <div className="flex-1" />
          <div
            onClick={(e) => e.stopPropagation()}
            className={`w-full max-w-2xl mx-auto max-h-[78vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl sm:mb-4 fintech-sheet px-4 sm:px-5 pt-5 pb-7 ${
              isDarkTheme
                ? 'text-[#e5e5e5]'
                : 'text-[#131722]'
            }`}
          >
            <div className="space-y-3">
              {isPositionTool
                ? POSITION_STATS_ITEM_OPTIONS.map((item) => (
                    <div key={item.key} className="min-h-[34px] flex items-center">
                      <TvCheckbox
                        checked={Boolean(posStatsItems[item.key])}
                        onChange={() => togglePosStatsItem(item.key)}
                        label={item.label}
                        isDarkTheme={isDarkTheme}
                        className="w-full"
                      />
                    </div>
                  ))
                : visibleStatsOptions.map((item) => (
                    <div key={item.key} className="min-h-[36px] flex items-center">
                      <TvCheckbox
                        checked={Boolean(resolvedStatsItems[item.key])}
                        onChange={() => toggleStatsItem(item.key)}
                        label={item.label}
                        isDarkTheme={isDarkTheme}
                        className="w-full"
                      />
                    </div>
                  ))}
            </div>
          </div>
        </div>
      )}

      <SaveDrawingTemplateModal
        isOpen={showSaveTemplateModal}
        toolLabel={toolLabel}
        existingTemplates={templates}
        isDarkTheme={isDarkTheme}
        onClose={() => setShowSaveTemplateModal(false)}
        onSave={handleSaveTemplateByName}
      />
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(modalContent, document.body);
};
