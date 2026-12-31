import type { PenBaseDrawType, PenFibConfig } from '../components/DrawingToolsBottomModal';

export type PenLineStyle = 'SOLID' | 'DASHED' | 'DOTTED';
export type MagnetMode = 'off' | 'weak' | 'strong';

export interface EnginePenPoint {
  x: number;
  y: number;
  time?: number | null;
  price?: number | null;
  logical?: number | null;
}

export interface DrawingVisibilityConfig {
  ticks: boolean;
  seconds: boolean;
  secondsMin: number;
  secondsMax: number;
  minutes: boolean;
  minutesMin: number;
  minutesMax: number;
  hours: boolean;
  hoursMin: number;
  hoursMax: number;
  days: boolean;
  daysMin: number;
  daysMax: number;
  weeks: boolean;
  weeksMin: number;
  weeksMax: number;
  months: boolean;
  monthsMin: number;
  monthsMax: number;
  ranges: boolean;
}

export const DEFAULT_DRAWING_VISIBILITY: DrawingVisibilityConfig = {
  ticks: true,
  seconds: true,
  secondsMin: 1,
  secondsMax: 59,
  minutes: true,
  minutesMin: 1,
  minutesMax: 59,
  hours: true,
  hoursMin: 1,
  hoursMax: 24,
  days: true,
  daysMin: 1,
  daysMax: 366,
  weeks: true,
  weeksMin: 1,
  weeksMax: 52,
  months: true,
  monthsMin: 1,
  monthsMax: 12,
  ranges: true,
};

export interface DrawingStatsItemsConfig {
  priceRange: boolean;
  percentChange: boolean;
  pipsChange: boolean;
  barsRange: boolean;
  dateTimeRange: boolean;
  distance: boolean;
  angle: boolean;
  volume?: boolean;
}

export const DEFAULT_STATS_ITEMS_OFF: DrawingStatsItemsConfig = {
  priceRange: false,
  percentChange: false,
  pipsChange: false,
  barsRange: false,
  dateTimeRange: false,
  distance: false,
  angle: false,
  volume: false,
};

export const DEFAULT_STATS_ITEMS_ALL: DrawingStatsItemsConfig = {
  priceRange: true,
  percentChange: true,
  pipsChange: true,
  barsRange: true,
  dateTimeRange: true,
  distance: true,
  angle: true,
  volume: true,
};

export function getDefaultStatsItems(toolId?: string): DrawingStatsItemsConfig {
  if (toolId === 'info_line') return { ...DEFAULT_STATS_ITEMS_ALL };
  if (toolId === 'trend_angle') {
    return { ...DEFAULT_STATS_ITEMS_OFF, angle: true };
  }
  if (toolId === 'price_range') {
    return { ...DEFAULT_STATS_ITEMS_OFF, priceRange: true, percentChange: true, pipsChange: true };
  }
  if (toolId === 'date_range') {
    return { ...DEFAULT_STATS_ITEMS_OFF, barsRange: true, dateTimeRange: true, volume: true };
  }
  if (toolId === 'date_price_range') {
    return {
      ...DEFAULT_STATS_ITEMS_OFF,
      priceRange: true,
      percentChange: true,
      pipsChange: true,
      barsRange: true,
      dateTimeRange: true,
      volume: true,
    };
  }
  return { ...DEFAULT_STATS_ITEMS_OFF };
}

export function resolveStrokeStatsItems(stroke: {
  toolId?: string;
  statsItems?: Partial<DrawingStatsItemsConfig> | null;
  statsMode?: 'hidden' | 'show' | 'selected';
}): DrawingStatsItemsConfig {
  if (stroke.statsItems) {
    return { ...DEFAULT_STATS_ITEMS_OFF, ...stroke.statsItems };
  }
  if (stroke.statsMode === 'show' || stroke.statsMode === 'selected') {
    return stroke.toolId === 'trend_angle'
      ? { ...DEFAULT_STATS_ITEMS_OFF, angle: true }
      : { ...DEFAULT_STATS_ITEMS_ALL };
  }
  return getDefaultStatsItems(stroke.toolId);
}

export interface ChannelLevelConfig {
  ratio: number;
  enabled: boolean;
  color: string;
  width: number;
  lineStyle: PenLineStyle;
  fixed?: boolean;
}

export interface ChannelConfig {
  levels: ChannelLevelConfig[];
  showBackground: boolean;
  backgroundColor?: string;
  backgroundOpacity: number;
}

export type RegressionSource = 'close' | 'open' | 'high' | 'low' | 'hl2' | 'hlc3' | 'ohlc4';

export interface RegressionTrendConfig {
  upperDeviation: number;
  lowerDeviation: number;
  useUpperDeviation: boolean;
  useLowerDeviation: boolean;
  source: RegressionSource;
  showBase: boolean;
  baseColor: string;
  baseWidth: number;
  baseLineStyle: PenLineStyle;
  showUp: boolean;
  upColor: string;
  upWidth: number;
  upLineStyle: PenLineStyle;
  upFillOpacity: number;
  showDown: boolean;
  downColor: string;
  downWidth: number;
  downLineStyle: PenLineStyle;
  downFillOpacity: number;
  extendLines: boolean;
  showPearsonsR: boolean;
}

export type PitchforkStyleType = 'original' | 'schiff' | 'modified_schiff' | 'inside';

export interface PitchforkLevelConfig {
  ratio: number;
  enabled: boolean;
  color: string;
  width: number;
  lineStyle: PenLineStyle;
}

export interface PitchforkConfig {
  extendLines: boolean;
  medianColor: string;
  medianWidth: number;
  medianLineStyle: PenLineStyle;
  levels: PitchforkLevelConfig[];
  useOneColor: boolean;
  oneColor: string;
  showBackground: boolean;
  backgroundOpacity: number;
  styleType: PitchforkStyleType;
}

export interface StyledRatioLevel {
  ratio: number;
  enabled: boolean;
  color: string;
  width: number;
  lineStyle: PenLineStyle;
  label?: string;
}

export interface SimpleColorLevel {
  ratio: number;
  enabled: boolean;
  color: string;
}

export interface FibTimeConfig {
  trendLineEnabled: boolean;
  trendLineColor: string;
  trendLineWidth: number;
  trendLineStyle: PenLineStyle;
  levels: StyledRatioLevel[];
  useOneColor: boolean;
  oneColor: string;
  showBackground: boolean;
  backgroundOpacity: number;
  showLabels: boolean;
  labelsHAlign: 'left' | 'center' | 'right';
  labelsVAlign: 'top' | 'middle' | 'bottom';
}

export interface FibSpeedFanConfig {
  priceLevels: SimpleColorLevel[];
  leftLabels: boolean;
  rightLabels: boolean;
  timeLevels: SimpleColorLevel[];
  topLabels: boolean;
  bottomLabels: boolean;
  useOneColor: boolean;
  oneColor: string;
  showBackground: boolean;
  backgroundOpacity: number;
  showGrid: boolean;
  gridColor: string;
  gridWidth: number;
  gridLineStyle: PenLineStyle;
  reverse: boolean;
}

export interface FibGeoShapeConfig {
  trendLineEnabled: boolean;
  trendLineColor: string;
  trendLineWidth: number;
  trendLineStyle: PenLineStyle;
  levels: StyledRatioLevel[];
  useOneColor: boolean;
  oneColor: string;
  showBackground: boolean;
  backgroundOpacity: number;
  showLevels: boolean;
  coeffsAsPercent: boolean;
  fullCircles: boolean;
}

export interface FibSpiralConfig {
  counterClockwise: boolean;
}

export interface GannBoxConfig {
  priceLevels: SimpleColorLevel[];
  leftLabels: boolean;
  rightLabels: boolean;
  timeLevels: SimpleColorLevel[];
  topLabels: boolean;
  bottomLabels: boolean;
  showBackground: boolean;
  backgroundOpacity: number;
  useOneColor: boolean;
  oneColor: string;
  showAngles: boolean;
  anglesColor: string;
  reverse: boolean;
}

export interface GannSquareConfig {
  levels: StyledRatioLevel[];
  fans: StyledRatioLevel[];
  arcs: StyledRatioLevel[];
  useOneColor: boolean;
  oneColor: string;
  showBackground: boolean;
  backgroundOpacity: number;
  reverse: boolean;
  priceBarRatio: number | null;
  showRangesAndRatios: boolean;
  fontSize: number;
  bold: boolean;
  italic: boolean;
}

export interface GannFanConfig {
  angles: StyledRatioLevel[];
  useOneColor: boolean;
  oneColor: string;
  showBackground: boolean;
  backgroundOpacity: number;
  showLabels: boolean;
}

export interface HarmonicPatternConfig {
  labelColor: string;
  fontSize: number;
  bold: boolean;
  italic: boolean;
  showInnerLines?: boolean;
  innerLineColor?: string;
  innerLineWidth?: number;
  innerLineStyle?: PenLineStyle;
  innerLineOpacity?: number;
}

export type ElliottWaveDegree =
  | 'submicro'
  | 'micro'
  | 'subminuette'
  | 'minuette'
  | 'minute'
  | 'minor'
  | 'intermediate'
  | 'primary'
  | 'cycle'
  | 'supercycle'
  | 'grand_supercycle';

export interface ElliottWaveConfig {
  showWave: boolean;
  degree: ElliottWaveDegree;
}

export interface PositionStatsItemsConfig {
  tpPriceOffset: boolean;
  tpPercentOffset: boolean;
  tpTickOffset: boolean;
  tpAmount: boolean;
  tpPl: boolean;
  openClosePl: boolean;
  quantity: boolean;
  riskRewardRatio: boolean;
  slPriceOffset: boolean;
  slPercentOffset: boolean;
  slTickOffset: boolean;
  slAmount: boolean;
  slPl: boolean;
}

export const DEFAULT_POSITION_STATS_ITEMS: PositionStatsItemsConfig = {
  tpPriceOffset: true,
  tpPercentOffset: true,
  tpTickOffset: true,
  tpAmount: true,
  tpPl: false,
  openClosePl: true,
  quantity: true,
  riskRewardRatio: true,
  slPriceOffset: true,
  slPercentOffset: true,
  slTickOffset: true,
  slAmount: true,
  slPl: false,
};

export interface PositionToolConfig {
  accountSize: number;
  accountCurrency: string;
  lotSize: number;
  riskAmount: number;
  riskMode: 'percent' | 'currency';
  leverage: number;
  qtyPrecision: string;
  targetFillColor: string;
  targetFillOpacity: number;
  stopFillColor: string;
  stopFillOpacity: number;
  textColor: string;
  fontSize: number;
  alwaysShowStats: boolean;
  compactStats: boolean;
  statsItems: PositionStatsItemsConfig;
}

export interface ForecastConfig {
  sourceTextColor: string;
  sourceBgColor: string;
  sourceBgOpacity: number;
  sourceBorderColor: string;
  targetTextColor: string;
  targetBgColor: string;
  targetBgOpacity: number;
  targetBorderColor: string;
  successTextColor: string;
  successBgColor: string;
  successBgOpacity: number;
  failTextColor: string;
  failBgColor: string;
  failBgOpacity: number;
}

export type BarsPatternMode =
  | 'bar_hl'
  | 'bar_oc'
  | 'line_close'
  | 'line_open'
  | 'line_high'
  | 'line_low'
  | 'line_hl2';

export interface BarsPatternConfig {
  mode: BarsPatternMode;
  mirrored: boolean;
  inverted: boolean;
}

export interface GhostFeedConfig {
  avgHlMinticks: number;
  variance: number;
  bullColor: string;
  bearColor: string;
  showBorders: boolean;
  bullBorderColor: string;
  bearBorderColor: string;
  showWicks: boolean;
  wickColor: string;
  transparency: number;
}

export interface SectorConfig {
  fill1Color: string;
  fill1Opacity: number;
  fill2Color: string;
  fill2Opacity: number;
}

export interface AnchoredVwapConfig {
  bandMode: 'stdev' | 'percent';
  band1Enabled: boolean;
  band1Mult: number;
  band2Enabled: boolean;
  band2Mult: number;
  band3Enabled: boolean;
  band3Mult: number;
  source: RegressionSource;
  vwapColor: string;
  vwapWidth: number;
  vwapLineStyle: PenLineStyle;
  lowerBand1Enabled: boolean;
  lowerBand1Color: string;
  lowerBand1Width: number;
  lowerBand1Style: PenLineStyle;
  upperBand1Enabled: boolean;
  upperBand1Color: string;
  upperBand1Width: number;
  upperBand1Style: PenLineStyle;
  bg1Enabled: boolean;
  bg1Color: string;
  bg1Opacity: number;
  lowerBand2Enabled: boolean;
  lowerBand2Color: string;
  lowerBand2Width: number;
  lowerBand2Style: PenLineStyle;
  upperBand2Enabled: boolean;
  upperBand2Color: string;
  upperBand2Width: number;
  upperBand2Style: PenLineStyle;
  lowerBand3Enabled: boolean;
  lowerBand3Color: string;
  lowerBand3Width: number;
  lowerBand3Style: PenLineStyle;
  upperBand3Enabled: boolean;
  upperBand3Color: string;
  upperBand3Width: number;
  upperBand3Style: PenLineStyle;
  showPriceLabels: boolean;
}

export interface VolumeProfileConfig {
  rowLayout: 'rows' | 'ticks';
  rowSize: number;
  volumeType: 'up_down' | 'total' | 'delta';
  valueAreaPercent: number;
  extendRight: boolean;
  showProfile: boolean;
  showValues: boolean;
  valuesColor: string;
  widthPercent: number;
  placement: 'left' | 'right';
  upVolumeColor: string;
  upVolumeOpacity: number;
  downVolumeColor: string;
  downVolumeOpacity: number;
  vaUpColor: string;
  vaUpOpacity: number;
  vaDownColor: string;
  vaDownOpacity: number;
  showVah: boolean;
  vahColor: string;
  vahWidth: number;
  vahStyle: PenLineStyle;
  showVal: boolean;
  valColor: string;
  valWidth: number;
  valStyle: PenLineStyle;
  showPoc: boolean;
  pocColor: string;
  pocWidth: number;
  pocStyle: PenLineStyle;
  showDevPoc: boolean;
  devPocColor: string;
  devPocWidth: number;
  devPocStyle: PenLineStyle;
  showDevVa: boolean;
  devVaColor: string;
  devVaWidth: number;
  devVaStyle: PenLineStyle;
  histogramBoxColor: string;
  histogramBoxOpacity: number;
  showPriceScaleLabel: boolean;
}

export interface RangeToolConfig {
  showBorder: boolean;
  borderColor: string;
  borderWidth: number;
  borderLineStyle: PenLineStyle;
  labelBgEnabled: boolean;
  labelBgColor: string;
  labelBgOpacity: number;
}

export interface AnnotationConfig {
  textBgEnabled: boolean;
  textBgColor: string;
  textBgOpacity: number;
  textBorderEnabled: boolean;
  textBorderColor: string;
  textBorderWidth: number;
  textBorderStyle: PenLineStyle;
  textWrap: boolean;
  lineColor: string;
  pinEmoji: boolean;
  emoji: string;
  tableRows: number;
  tableCols: number;
  tableCells: string[];
  tableAlign: 'left' | 'center' | 'right';
  imageDataUrl?: string;
  imageName?: string;
  imageOpacity: number;
  imageWidthPx?: number;
  imageNaturalWidth?: number;
  imageNaturalHeight?: number;
}

export interface EnginePenStroke {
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
  points: EnginePenPoint[];
  lineStyle?: PenLineStyle;
  lineOpacity?: number;
  showBorder?: boolean;
  fillColor?: string;
  fillOpacity?: number;
  fillEnabled?: boolean;
  midlineColor?: string;
  midlineOpacity?: number;
  midlineWidth?: number;
  midlineStyle?: PenLineStyle;
  extendLeft?: boolean;
  extendRight?: boolean;
  showLabel?: boolean;
  locked?: boolean;
  hidden?: boolean;
  groupId?: string | null;
  angleSnap?: boolean;
  tpPrice?: number | null;
  slPrice?: number | null;
  visibility?: DrawingVisibilityConfig;
}

export interface DrawingToolPointSpec {
  minPoints: number;
  maxPoints: number;
  isVariablePoly?: boolean;
  isFreehand?: boolean;
  isPositionTool?: boolean;
  pointLabels?: string[];
  supportsFill?: boolean;
  supportsExtend?: boolean;
  supportsLineStyle?: boolean;
  supportsArrow?: boolean;
  supportsStyle?: boolean;
  supportsText?: boolean;
  supportsFib?: boolean;
  supportsInputs?: boolean;
  supportsCoordinates?: boolean;
  supportsLabelStats?: boolean;
}

export interface StrokeControlHandle {
  key: string;
  kind: 'point' | 'tp' | 'sl' | 'right_edge' | 'disjoint_left' | 'flat_right' | 'box_tr' | 'box_bl';
  index?: number;
  x: number;
  y: number;
  label?: string;
  color?: string;
  shape?: 'circle' | 'square';
}

export const SINGLE_POINT_TOOLS = new Set<string>([
  'horizontal',
  'horizontal_ray',
  'vertical',
  'cross_line',
  'anchored_vwap',
  'anchored_vp',
  'long_position',
  'short_position',
  'arrow_up',
  'arrow_down',
  'pin',
  'flag',
  'signpost',
  'price_label',
  'text',
  'anchored_text',
  'note',
  'comment',
  'table',
  'image_stamp',
]);

export const ANNOTATION_TOOL_IDS = new Set<string>([
  'text',
  'anchored_text',
  'note',
  'price_note',
  'pin',
  'table',
  'callout',
  'comment',
  'price_label',
  'signpost',
  'flag',
  'image_stamp',
]);

const ANNOTATION_NO_STYLE_TOOLS = new Set<string>([
  'text',
  'anchored_text',
  'callout',
  'comment',
  'image_stamp',
]);

const ANNOTATION_NO_COORDS_TOOLS = new Set<string>([
  'text',
  'anchored_text',
  'table',
  'image_stamp',
]);

const ANNOTATION_TEXT_TAB_TOOLS = new Set<string>([
  'text',
  'anchored_text',
  'note',
  'price_note',
  'pin',
  'callout',
  'comment',
  'signpost',
]);

export const TEXT_ANNOTATION_TOOLS = new Set<string>([
  'text',
  'anchored_text',
  'note',
  'comment',
  'signpost',
]);

const THREE_POINT_LABELS: Record<string, string[]> = {
  parallel_channel: ['P1', 'P2', 'Lebar Kanal'],
  disjoint_channel: ['P1', 'P2', 'Lebar'],
  flat_top_bottom: ['P1', 'P2', 'Batas Datar'],
  pitchfork: ['Origin', 'High/Low 1', 'High/Low 2'],
  schiff_pitchfork: ['Origin', 'High/Low 1', 'High/Low 2'],
  modified_schiff_pitchfork: ['Origin', 'High/Low 1', 'High/Low 2'],
  inside_pitchfork: ['Origin', 'High/Low 1', 'High/Low 2'],
  pitchfan: ['Origin', 'Swing A', 'Swing B'],
  fib_extension: ['Origin (0)', 'Swing (1)', 'Retrace'],
  fib_channel: ['P1', 'P2', 'Lebar'],
  fib_trend_time: ['Titik 1', 'Titik 2', 'Proyeksi'],
  fib_wedge: ['Vertex', 'Sisi 1', 'Sisi 2'],
  triangle: ['Sudut 1', 'Sudut 2', 'Sudut 3'],
  rotated_rectangle: ['Sudut 1', 'Sudut 2', 'Tinggi'],
  double_curve: ['Awal', 'Kontrol', 'Akhir'],
  arc: ['Awal', 'Akhir', 'Lengkungan'],
  projection: ['Asal', 'Target', 'Span'],
};

const MULTI_PATTERN_SPECS: Record<string, { count: number; labels: string[] }> = {
  abcd: { count: 4, labels: ['A', 'B', 'C', 'D'] },
  triangle_pattern: { count: 4, labels: ['A', 'B', 'C', 'D'] },
  elliott_correction: { count: 4, labels: ['0', 'A', 'B', 'C'] },
  elliott_double_combo: { count: 4, labels: ['0', 'W', 'X', 'Y'] },
  xabcd: { count: 5, labels: ['X', 'A', 'B', 'C', 'D'] },
  cypher: { count: 5, labels: ['X', 'A', 'B', 'C', 'D'] },
  elliott_impulse: { count: 6, labels: ['0', '1', '2', '3', '4', '5'] },
  elliott_triangle: { count: 6, labels: ['0', 'A', 'B', 'C', 'D', 'E'] },
  elliott_triple_combo: { count: 6, labels: ['0', 'W', 'X', 'Y', 'X2', 'Z'] },
  three_drives: { count: 7, labels: ['0', '1', 'A', '2', 'B', '3', 'C'] },
  head_shoulders: { count: 7, labels: ['Kiri', 'Bahu 1', 'Leher 1', 'Kepala', 'Leher 2', 'Bahu 2', 'Kanan'] },
};

export function getToolPointSpec(toolId?: string, baseType?: PenBaseDrawType): DrawingToolPointSpec {
  const id = toolId || '';

  if (id === 'long_position' || id === 'short_position') {
    return {
      minPoints: 1,
      maxPoints: 1,
      isPositionTool: true,
      pointLabels: ['Entry'],
      supportsFill: true,
      supportsLineStyle: true,
      supportsInputs: true,
      supportsText: false,
      supportsCoordinates: false,
      supportsLabelStats: false,
    };
  }

  if (id === 'anchored_vwap' || id === 'anchored_vp') {
    return {
      minPoints: 1,
      maxPoints: 1,
      pointLabels: ['Jangkar'],
      supportsFill: id === 'anchored_vp',
      supportsLineStyle: true,
      supportsInputs: true,
      supportsText: false,
      supportsCoordinates: id === 'anchored_vp',
      supportsLabelStats: id === 'anchored_vp',
    };
  }

  if (['horizontal', 'horizontal_ray', 'vertical', 'cross_line'].includes(id)) {
    return {
      minPoints: 1,
      maxPoints: 1,
      pointLabels: ['Posisi'],
      supportsLineStyle: true,
      supportsText: true,
      supportsLabelStats: false,
    };
  }

  if (id === 'price_note' || id === 'callout') {
    return {
      minPoints: 2,
      maxPoints: 2,
      pointLabels: id === 'price_note' ? ['Harga', 'Catatan'] : ['Jangkar', 'Kotak'],
      supportsFill: true,
      supportsStyle: id === 'price_note',
      supportsLineStyle: false,
      supportsText: true,
      supportsCoordinates: true,
      supportsLabelStats: false,
    };
  }

  if (SINGLE_POINT_TOOLS.has(id) || (baseType === 'horizontal' && !id)) {
    return {
      minPoints: 1,
      maxPoints: 1,
      pointLabels: ['Posisi'],
      supportsFill: ['comment', 'note', 'price_label', 'table', 'text', 'anchored_text'].includes(id),
      supportsStyle: !ANNOTATION_NO_STYLE_TOOLS.has(id),
      supportsText: ANNOTATION_TEXT_TAB_TOOLS.has(id),
      supportsCoordinates: !ANNOTATION_NO_COORDS_TOOLS.has(id),
      supportsLabelStats: false,
    };
  }

  if (id === 'brush' || id === 'highlighter') {
    return {
      minPoints: 2,
      maxPoints: 2000,
      isVariablePoly: false,
      isFreehand: true,
      supportsLineStyle: false,
      supportsFill: false,
      supportsArrow: false,
      supportsText: false,
    };
  }

  if (id === 'path' || id === 'polyline') {
    return {
      minPoints: 2,
      maxPoints: 40,
      isVariablePoly: true,
      isFreehand: false,
      supportsLineStyle: true,
      supportsFill: id === 'polyline',
      supportsArrow: false,
      supportsText: false,
    };
  }

  if (MULTI_PATTERN_SPECS[id]) {
    const m = MULTI_PATTERN_SPECS[id];
    return {
      minPoints: m.count,
      maxPoints: m.count,
      pointLabels: m.labels,
      supportsFill: id === 'xabcd' || id === 'cypher' || id === 'triangle_pattern' || id === 'head_shoulders',
      supportsLineStyle: true,
      supportsText: false,
      supportsCoordinates: true,
      supportsLabelStats: false,
    };
  }

  if (THREE_POINT_LABELS[id]) {
    const isFib = id.startsWith('fib_') || id === 'pitchfan';
    const isShape = id === 'triangle' || id === 'rotated_rectangle' || id === 'projection';
    const isChannelTextTool = id === 'parallel_channel' || id === 'disjoint_channel' || id === 'flat_top_bottom';
    const isFlatOrDisjoint = id === 'disjoint_channel' || id === 'flat_top_bottom';
    return {
      minPoints: 3,
      maxPoints: 3,
      pointLabels: THREE_POINT_LABELS[id],
      supportsFill: id !== 'double_curve',
      supportsExtend:
        id === 'parallel_channel' ||
        id === 'disjoint_channel' ||
        id === 'flat_top_bottom' ||
        id === 'fib_channel' ||
        id === 'fib_extension',
      supportsLineStyle: true,
      supportsArrow: isFlatOrDisjoint,
      supportsFib: isFib,
      supportsText: isChannelTextTool || id === 'rotated_rectangle' || id === 'triangle',
      supportsCoordinates: !isFlatOrDisjoint && id !== 'fib_wedge' && id !== 'projection',
      supportsLabelStats: !isShape || id === 'triangle',
    };
  }

  if (id === 'gann_fan') {
    return {
      minPoints: 2,
      maxPoints: 2,
      pointLabels: ['Origin', 'Titik 2'],
      supportsFill: true,
      supportsLineStyle: true,
      supportsText: false,
      supportsCoordinates: true,
      supportsLabelStats: false,
    };
  }

  if (id === 'fib_retracement' || baseType === 'fib' || id.startsWith('fib_')) {
    return {
      minPoints: 2,
      maxPoints: 2,
      pointLabels: ['Titik 1', 'Titik 2'],
      supportsFib: true,
      supportsExtend: id === 'fib_retracement',
      supportsLineStyle: true,
      supportsFill: true,
      supportsText: false,
      supportsCoordinates: true,
      supportsLabelStats: id === 'fib_retracement',
    };
  }

  if (
    baseType === 'box' ||
    ['rectangle', 'circle', 'ellipse', 'gann_box', 'gann_square', 'gann_square_fixed', 'price_range', 'date_range', 'date_price_range', 'fixed_range_vp', 'bars_pattern'].includes(id)
  ) {
    const isRangeTool = id === 'price_range' || id === 'date_range' || id === 'date_price_range';
    return {
      minPoints: 2,
      maxPoints: 2,
      pointLabels: ['Titik 1', 'Titik 2'],
      supportsFill: true,
      supportsLineStyle: true,
      supportsInputs: id === 'fixed_range_vp',
      supportsExtend: id === 'price_range' || id === 'date_range' || id === 'rectangle',
      supportsText: id === 'rectangle' || id === 'circle' || id === 'ellipse' || isRangeTool,
      supportsCoordinates: id !== 'bars_pattern',
      supportsLabelStats: ['price_range', 'date_range', 'date_price_range', 'fixed_range_vp'].includes(id),
    };
  }

  if (id === 'arrow_marker') {
    return {
      minPoints: 2,
      maxPoints: 2,
      pointLabels: ['Titik 1', 'Titik 2'],
      supportsLineStyle: true,
      supportsArrow: false,
      supportsExtend: false,
      supportsFill: true,
      supportsText: true,
      supportsCoordinates: true,
      supportsLabelStats: false,
    };
  }

  if (baseType === 'arrow' || id === 'arrow') {
    return {
      minPoints: 2,
      maxPoints: 2,
      pointLabels: ['Awal', 'Ujung'],
      supportsLineStyle: true,
      supportsArrow: true,
      supportsExtend: true,
      supportsText: true,
      supportsCoordinates: true,
    };
  }

  return {
    minPoints: 2,
    maxPoints: 2,
    pointLabels: ['Titik 1', 'Titik 2'],
    supportsLineStyle: true,
    supportsArrow: ['trendline', 'ray', 'info_line', 'extended_line'].includes(id),
    supportsExtend: ['trendline', 'ray', 'info_line'].includes(id),
    supportsFill: id === 'regression_trend' || id === 'time_cycles' || id === 'forecast',
    supportsInputs: id === 'regression_trend' || id === 'ghost_feed',
    supportsText: ['trendline', 'ray', 'info_line', 'extended_line'].includes(id),
    supportsCoordinates: true,
    supportsLabelStats: ['trendline', 'info_line', 'trend_angle', 'regression_trend'].includes(id),
  };
}

export function lineStyleToDash(style?: PenLineStyle, width: number = 2): number[] {
  if (style === 'DASHED') return [Math.max(6, width * 3), Math.max(4, width * 2)];
  if (style === 'DOTTED') return [Math.max(2, width * 0.9), Math.max(3, width * 1.8)];
  return [];
}

export function getStrokeDefaultLabelText(stroke: EnginePenStroke): string {
  if (stroke.labelText && stroke.labelText.trim().length > 0) return stroke.labelText;
  switch (stroke.toolId) {
    case 'pin':
      return 'PIN';
    case 'flag':
      return 'FLAG';
    case 'signpost':
      return 'SIGN';
    default:
      return '';
  }
}

export function pointToSegmentDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.0001) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function supportsAngleSnap(toolId?: string, baseType?: PenBaseDrawType): boolean {
  const id = toolId || '';
  if (!id && baseType === 'horizontal') return false;
  if (SINGLE_POINT_TOOLS.has(id) || ANNOTATION_TOOL_IDS.has(id)) return false;
  return true;
}

export function snapScreenPointTo45Deg(
  anchor: { x: number; y: number },
  target: { x: number; y: number }
): { x: number; y: number; angleDeg: number } {
  const dx = target.x - anchor.x;
  const dy = target.y - anchor.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1) {
    return { x: target.x, y: target.y, angleDeg: 0 };
  }
  const step = Math.PI / 4;
  const snappedAngle = Math.round(Math.atan2(dy, dx) / step) * step;
  const rawCos = Math.cos(snappedAngle);
  const rawSin = Math.sin(snappedAngle);
  const ux = Math.abs(rawCos) < 1e-6 ? 0 : rawCos;
  const uy = Math.abs(rawSin) < 1e-6 ? 0 : rawSin;
  let deg = Math.round((-snappedAngle * 180) / Math.PI);
  if (Object.is(deg, -0)) deg = 0;
  return {
    x: anchor.x + ux * dist,
    y: anchor.y + uy * dist,
    angleDeg: deg,
  };
}

export function getPositionScreenGeometry(
  stroke: EnginePenStroke,
  screenPoints: Array<{ x: number; y: number }>,
  priceToY: (price: number) => number | null
): {
  xLeft: number;
  xRight: number;
  entryY: number;
  tpY: number;
  slY: number;
  entryPrice: number;
  tpPrice: number;
  slPrice: number;
  isLong: boolean;
} {
  const p0 = screenPoints[0] || { x: 100, y: 100 };
  const p1 = screenPoints.length > 1 ? screenPoints[screenPoints.length - 1] : null;
  const isLong = stroke.toolId !== 'short_position';
  const entryPrice = typeof stroke.points[0]?.price === 'number' ? stroke.points[0].price : 0;

  let tpPrice = typeof stroke.tpPrice === 'number' && !isNaN(stroke.tpPrice) ? stroke.tpPrice : null;
  let slPrice = typeof stroke.slPrice === 'number' && !isNaN(stroke.slPrice) ? stroke.slPrice : null;

  if (tpPrice === null || slPrice === null) {
    if (stroke.points[1] && typeof stroke.points[1].price === 'number' && Math.abs(stroke.points[1].price - entryPrice) > 1e-8) {
      const altTp = stroke.points[1].price;
      const dist = Math.abs(altTp - entryPrice);
      tpPrice = tpPrice ?? (isLong ? entryPrice + dist : entryPrice - dist);
      slPrice = slPrice ?? (isLong ? entryPrice - dist * 0.5 : entryPrice + dist * 0.5);
    } else if (entryPrice > 0) {
      const step = Math.max(entryPrice * 0.0035, 1e-5);
      tpPrice = tpPrice ?? (isLong ? entryPrice + step * 2 : entryPrice - step * 2);
      slPrice = slPrice ?? (isLong ? entryPrice - step : entryPrice + step);
    } else {
      tpPrice = tpPrice ?? 0;
      slPrice = slPrice ?? 0;
    }
  }

  const entryY = priceToY(entryPrice) ?? p0.y;
  const tpY = priceToY(tpPrice) ?? (isLong ? entryY - 56 : entryY + 56);
  const slY = priceToY(slPrice) ?? (isLong ? entryY + 28 : entryY - 28);
  const xLeft = p0.x;
  const rawRight = p1 ? p1.x : xLeft + 115;
  const xRight = Math.abs(rawRight - xLeft) < 28 ? xLeft + 115 : Math.max(xLeft + 28, rawRight);

  return {
    xLeft,
    xRight,
    entryY,
    tpY,
    slY,
    entryPrice,
    tpPrice,
    slPrice,
    isLong,
  };
}

export function getStrokeControlHandles(
  stroke: EnginePenStroke,
  screenPoints: Array<{ x: number; y: number }>,
  priceToY: (price: number) => number | null
): StrokeControlHandle[] {
  if (!screenPoints.length) return [];
  const toolId = stroke.toolId || '';

  if (toolId === 'long_position' || toolId === 'short_position') {
    const geo = getPositionScreenGeometry(stroke, screenPoints, priceToY);
    return [
      { key: 'pt-0', kind: 'point', index: 0, x: geo.xLeft, y: geo.entryY, label: 'Entry', color: '#ea580c', shape: 'circle' },
      { key: 'tp', kind: 'tp', x: geo.xLeft, y: geo.tpY, label: 'Target', color: '#089981', shape: 'square' },
      { key: 'sl', kind: 'sl', x: geo.xLeft, y: geo.slY, label: 'Stop', color: '#f23645', shape: 'square' },
      { key: 'right-edge', kind: 'right_edge', x: geo.xRight, y: geo.entryY, label: 'Lebar', color: '#ea580c', shape: 'square' },
    ];
  }

  const spec = getToolPointSpec(toolId, stroke.type);
  if (spec.isFreehand && screenPoints.length > 12) {
    // Show start, mid, and end handles for freehand strokes so user can stretch or relocate cleanly
    const midIdx = Math.floor(screenPoints.length / 2);
    return [
      { key: 'pt-0', kind: 'point', index: 0, x: screenPoints[0].x, y: screenPoints[0].y, label: 'Awal' },
      { key: `pt-${midIdx}`, kind: 'point', index: midIdx, x: screenPoints[midIdx].x, y: screenPoints[midIdx].y, label: 'Tengah' },
      {
        key: `pt-${screenPoints.length - 1}`,
        kind: 'point',
        index: screenPoints.length - 1,
        x: screenPoints[screenPoints.length - 1].x,
        y: screenPoints[screenPoints.length - 1].y,
        label: 'Akhir',
      },
    ];
  }

  if (toolId === 'disjoint_channel' && screenPoints.length >= 3) {
    const [p0, p1, p2] = screenPoints;
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const t2 = Math.abs(dx) > 1 ? Math.max(0, Math.min(1, (p2.x - p0.x) / dx)) : 0.5;
    const yL1 = p2.y + t2 * dy;
    const yR1 = yL1 - dy;
    return [
      { key: 'pt-0', kind: 'point', index: 0, x: p0.x, y: p0.y, label: 'Titik 1', shape: 'circle' },
      { key: 'pt-1', kind: 'point', index: 1, x: p1.x, y: p1.y, label: 'Titik 2', shape: 'circle' },
      { key: 'pt-2', kind: 'point', index: 2, x: p1.x, y: yR1, label: 'Kanan', shape: 'circle' },
      { key: 'disjoint-left', kind: 'disjoint_left', x: p0.x, y: yL1, label: 'Kiri', shape: 'square' },
    ];
  }

  if (toolId === 'flat_top_bottom' && screenPoints.length >= 3) {
    const [p0, p1, p2] = screenPoints;
    return [
      { key: 'pt-0', kind: 'point', index: 0, x: p0.x, y: p0.y, label: 'Titik 1', shape: 'circle' },
      { key: 'pt-1', kind: 'point', index: 1, x: p1.x, y: p1.y, label: 'Titik 2', shape: 'circle' },
      { key: 'pt-2', kind: 'point', index: 2, x: p0.x, y: p2.y, label: 'Datar Kiri', shape: 'circle' },
      { key: 'flat-right', kind: 'flat_right', x: p1.x, y: p2.y, label: 'Datar Kanan', shape: 'circle' },
    ];
  }

  if (toolId === 'price_note' || toolId === 'callout') {
    const p0 = screenPoints[0];
    const hasSecond =
      screenPoints.length >= 2 &&
      Math.hypot(screenPoints[1].x - p0.x, screenPoints[1].y - p0.y) >= 3;
    const p1 = hasSecond
      ? screenPoints[1]
      : { x: p0.x + (toolId === 'price_note' ? 14 : 0), y: p0.y - 36 };
    return [
      {
        key: 'pt-0',
        kind: 'point',
        index: 0,
        x: p0.x,
        y: p0.y,
        label: spec.pointLabels?.[0] || 'Jangkar',
        shape: 'circle',
      },
      {
        key: 'pt-1',
        kind: 'point',
        index: 1,
        x: p1.x,
        y: p1.y,
        label: spec.pointLabels?.[1] || 'Posisi',
        shape: 'circle',
      },
    ];
  }

  if (toolId === 'image_stamp' && screenPoints.length >= 2) {
    const [p0, p1] = screenPoints;
    return [
      { key: 'pt-0', kind: 'point', index: 0, x: p0.x, y: p0.y, label: 'Sudut 1', shape: 'circle' },
      { key: 'pt-1', kind: 'point', index: 1, x: p1.x, y: p1.y, label: 'Sudut 2', shape: 'circle' },
      { key: 'img-tr', kind: 'box_tr', x: p1.x, y: p0.y, label: 'Sudut 3', shape: 'circle' },
      { key: 'img-bl', kind: 'box_bl', x: p0.x, y: p1.y, label: 'Sudut 4', shape: 'circle' },
    ];
  }

  const isSquareSingleHandle = ['horizontal', 'horizontal_ray', 'vertical', 'cross_line', 'signpost'].includes(toolId);

  return screenPoints.map((pt, idx) => ({
    key: `pt-${idx}`,
    kind: 'point' as const,
    index: idx,
    x: pt.x,
    y: pt.y,
    label: spec.pointLabels?.[idx] || `P${idx + 1}`,
    shape: isSquareSingleHandle ? ('square' as const) : ('circle' as const),
  }));
}

function estimateAnnotationTextMetrics(
  rawText: string | undefined,
  fallbackText: string,
  fontSize: number,
  maxWrapWidth: number,
  minWidth: number,
  padX: number,
  padY: number,
  minHeight: number
): { width: number; height: number } {
  const txt = (rawText || '').trim() || fallbackText;
  const charW = fontSize * 0.62;
  const paragraphs = txt.split(/\r?\n/);
  const maxCharsPerLine = Math.max(8, Math.floor((maxWrapWidth - padX * 2) / charW));
  let lineCount = 0;
  let longestLineChars = 0;

  for (const para of paragraphs) {
    const words = para.split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      lineCount += 1;
      continue;
    }
    let currentLen = 0;
    for (const w of words) {
      const nextLen = currentLen === 0 ? w.length : currentLen + 1 + w.length;
      if (nextLen > maxCharsPerLine && currentLen > 0) {
        lineCount += 1;
        longestLineChars = Math.max(longestLineChars, currentLen);
        currentLen = w.length;
      } else {
        currentLen = nextLen;
      }
    }
    lineCount += 1;
    longestLineChars = Math.max(longestLineChars, currentLen);
  }

  lineCount = Math.max(1, lineCount);
  const lineH = Math.round(fontSize * 1.3);
  const width = Math.max(minWidth, Math.min(maxWrapWidth + padX * 2, Math.ceil(longestLineChars * charW + padX * 2)));
  const height = Math.max(minHeight, lineCount * lineH + padY * 2);
  return { width, height };
}

export function computeStrokeBounds(
  stroke: EnginePenStroke,
  screenPoints: Array<{ x: number; y: number }>,
  chartDrawWidth: number,
  chartDrawHeight: number,
  priceToY: (price: number) => number | null
): { minX: number; minY: number; maxX: number; maxY: number } {
  if (!screenPoints.length) {
    return { minX: chartDrawWidth / 2 - 20, minY: chartDrawHeight / 2 - 20, maxX: chartDrawWidth / 2 + 20, maxY: chartDrawHeight / 2 + 20 };
  }

  const toolId = stroke.toolId || '';
  if (toolId === 'long_position' || toolId === 'short_position') {
    const geo = getPositionScreenGeometry(stroke, screenPoints, priceToY);
    return {
      minX: Math.min(geo.xLeft, geo.xRight),
      maxX: Math.max(geo.xLeft, geo.xRight),
      minY: Math.min(geo.entryY, geo.tpY, geo.slY),
      maxY: Math.max(geo.entryY, geo.tpY, geo.slY),
    };
  }

  if (toolId === 'horizontal' || toolId === 'horizontal_ray') {
    const p0 = screenPoints[0];
    return {
      minX: Math.max(16, Math.min(chartDrawWidth - 60, p0.x - 60)),
      maxX: Math.min(chartDrawWidth - 16, Math.max(80, p0.x + 60)),
      minY: p0.y - 10,
      maxY: p0.y + 10,
    };
  }

  if (toolId === 'vertical') {
    const p0 = screenPoints[0];
    return {
      minX: p0.x - 10,
      maxX: p0.x + 10,
      minY: Math.max(40, Math.min(chartDrawHeight - 80, p0.y - 40)),
      maxY: Math.min(chartDrawHeight - 30, Math.max(100, p0.y + 40)),
    };
  }

  if (toolId === 'price_note' || toolId === 'callout') {
    const p0 = screenPoints[0];
    const hasSecond =
      screenPoints.length >= 2 &&
      Math.hypot(screenPoints[1].x - p0.x, screenPoints[1].y - p0.y) >= 3;
    const p1 = hasSecond
      ? screenPoints[1]
      : { x: p0.x + (toolId === 'price_note' ? 14 : 0), y: p0.y - 36 };

    if (toolId === 'callout') {
      const fz = stroke.fontSize ?? 10;
      const metrics = estimateAnnotationTextMetrics(
        stroke.labelText,
        'Catatan',
        fz,
        Math.max(82, Math.round(chartDrawWidth * 0.42)),
        82,
        10,
        5,
        22
      );
      const halfW = metrics.width / 2;
      const halfH = metrics.height / 2;
      return {
        minX: Math.min(p0.x - 8, p1.x - halfW),
        maxX: Math.max(p0.x + 8, p1.x + halfW),
        minY: Math.min(p0.y - 8, p1.y - halfH),
        maxY: Math.max(p0.y + 8, p1.y + halfH),
      };
    }

    const fz = stroke.fontSize ?? 9.5;
    const extraTxt = stroke.labelText?.trim() ? ` ${stroke.labelText.trim()}` : '';
    const metrics = estimateAnnotationTextMetrics(
      `88888.88${extraTxt}`,
      '88888.88',
      fz,
      Math.max(120, Math.round(chartDrawWidth * 0.5)),
      64,
      8,
      4,
      Math.max(18, fz + 8)
    );
    const halfW = metrics.width / 2;
    const halfH = metrics.height / 2;
    return {
      minX: Math.min(p0.x - 8, p1.x - halfW),
      maxX: Math.max(p0.x + 8, p1.x + halfW),
      minY: Math.min(p0.y - 8, p1.y - halfH),
      maxY: Math.max(p0.y + 8, p1.y + halfH),
    };
  }

  if (SINGLE_POINT_TOOLS.has(toolId)) {
    const p0 = screenPoints[0];
    if (toolId === 'table') {
      const cfg = normalizeAnnotationConfig(stroke.annotationConfig, 'table');
      const w = cfg.tableCols * 68;
      const h = cfg.tableRows * 20;
      return { minX: p0.x, maxX: p0.x + w, minY: p0.y, maxY: p0.y + h };
    }
    if (toolId === 'image_stamp') {
      if (screenPoints.length >= 2) {
        const p1 = screenPoints[1];
        return {
          minX: Math.min(p0.x, p1.x),
          maxX: Math.max(p0.x, p1.x),
          minY: Math.min(p0.y, p1.y),
          maxY: Math.max(p0.y, p1.y),
        };
      }
      const cfg = normalizeAnnotationConfig(stroke.annotationConfig, 'image_stamp');
      const w = cfg.imageWidthPx || 180;
      const h = Math.round(w * 0.65);
      return { minX: p0.x - w / 2, maxX: p0.x + w / 2, minY: p0.y - h / 2, maxY: p0.y + h / 2 };
    }
    if (toolId === 'signpost') {
      const cfg = normalizeAnnotationConfig(stroke.annotationConfig, 'signpost');
      const fz = stroke.fontSize ?? 9.5;
      const prefix = cfg.pinEmoji && cfg.emoji ? `${cfg.emoji} ` : '';
      const metrics = estimateAnnotationTextMetrics(
        `${prefix}${stroke.labelText?.trim() || 'Tanda Petunjuk'}`,
        'Tanda Petunjuk',
        fz,
        Math.max(120, Math.round(chartDrawWidth * 0.5)),
        54,
        8,
        4,
        Math.max(18, fz + 8)
      );
      return {
        minX: p0.x - metrics.width / 2,
        maxX: p0.x + metrics.width / 2,
        minY: p0.y - metrics.height / 2,
        maxY: p0.y + metrics.height / 2 + 6,
      };
    }
    if (toolId === 'comment') {
      const fz = stroke.fontSize ?? 10;
      const metrics = estimateAnnotationTextMetrics(
        stroke.labelText,
        'Komentar',
        fz,
        Math.max(120, Math.round(chartDrawWidth * 0.5)),
        84,
        9,
        5,
        Math.max(22, fz + 10)
      );
      return {
        minX: p0.x - 6,
        maxX: p0.x + metrics.width,
        minY: p0.y - metrics.height - 6,
        maxY: p0.y + 6,
      };
    }
    if (toolId === 'price_label') {
      const fz = stroke.fontSize ?? 9.5;
      const bh = Math.max(17, fz + 7);
      const tw = Math.max(66, ((stroke.labelText?.trim() || '88888.88').length + 2) * fz * 0.62 + 14);
      return {
        minX: p0.x - 6,
        maxX: p0.x + 8 + tw,
        minY: p0.y - bh / 2 - 2,
        maxY: p0.y + bh / 2 + 2,
      };
    }
    if (toolId === 'note') {
      const fz = stroke.fontSize ?? 10;
      const topX = p0.x + 8;
      const topY = p0.y - 34;
      const metrics = estimateAnnotationTextMetrics(
        stroke.labelText,
        'Catatan',
        fz,
        Math.max(120, Math.round(chartDrawWidth * 0.5)),
        82,
        9,
        5,
        Math.max(24, fz + 10)
      );
      return {
        minX: Math.min(p0.x - 6, topX - metrics.width / 2),
        maxX: Math.max(p0.x + 6, topX + metrics.width / 2),
        minY: topY - metrics.height,
        maxY: p0.y + 6,
      };
    }
    if (toolId === 'pin') {
      const fz = stroke.fontSize ?? 9.5;
      const metrics = estimateAnnotationTextMetrics(
        stroke.labelText,
        'Catatan',
        fz,
        Math.max(120, Math.round(chartDrawWidth * 0.5)),
        64,
        8,
        4,
        Math.max(20, fz + 8)
      );
      return {
        minX: Math.min(p0.x - 10, p0.x - metrics.width / 2),
        maxX: Math.max(p0.x + 10, p0.x + metrics.width / 2),
        minY: p0.y - 22 - metrics.height,
        maxY: p0.y + 6,
      };
    }
    if (toolId === 'flag') {
      return { minX: p0.x - 6, maxX: p0.x + 20, minY: p0.y - 22, maxY: p0.y + 6 };
    }
    // 'text' & 'anchored_text'
    const fz = stroke.fontSize ?? 10;
    const metrics = estimateAnnotationTextMetrics(
      stroke.labelText,
      'Teks',
      fz,
      Math.max(140, Math.round(chartDrawWidth * 0.68)),
      72,
      6,
      3,
      Math.round(fz * 1.3) + 6
    );
    const align = stroke.textHAlign || 'left';
    const boxX =
      align === 'center'
        ? p0.x - metrics.width / 2
        : align === 'right'
          ? p0.x - metrics.width
          : p0.x;
    return {
      minX: Math.min(p0.x - 8, boxX),
      maxX: Math.max(p0.x + 8, boxX + metrics.width),
      minY: p0.y - metrics.height / 2 - 2,
      maxY: p0.y + metrics.height / 2 + 2,
    };
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const pt of screenPoints) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  if (toolId === 'circle' && screenPoints.length >= 2) {
    const r = Math.hypot(screenPoints[1].x - screenPoints[0].x, screenPoints[1].y - screenPoints[0].y);
    minX = screenPoints[0].x - r;
    maxX = screenPoints[0].x + r;
    minY = screenPoints[0].y - r;
    maxY = screenPoints[0].y + r;
  } else if (toolId === 'rotated_rectangle' && screenPoints.length >= 3) {
    const [ra, rb, rc] = screenPoints;
    const ux = rb.x - ra.x;
    const uy = rb.y - ra.y;
    const lenSq = ux * ux + uy * uy || 1;
    const t = ((rc.x - ra.x) * ux + (rc.y - ra.y) * uy) / lenSq;
    const perpX = rc.x - (ra.x + t * ux);
    const perpY = rc.y - (ra.y + t * uy);
    const xs = [ra.x, rb.x, ra.x + perpX, rb.x + perpX];
    const ys = [ra.y, rb.y, ra.y + perpY, rb.y + perpY];
    minX = Math.min(...xs);
    maxX = Math.max(...xs);
    minY = Math.min(...ys);
    maxY = Math.max(...ys);
  } else if (toolId === 'arrow_marker' && screenPoints.length >= 2) {
    const poly = getArrowMarkerPolygon(
      screenPoints[0].x,
      screenPoints[0].y,
      screenPoints[1].x,
      screenPoints[1].y,
      stroke.width
    );
    for (const pt of poly) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  }

  return { minX, minY, maxX, maxY };
}

/**
 * Computes the 7-vertex filled tapered wedge polygon for TradingView's Arrow Marker ("Penanda Panah").
 * Point 0 (x0, y0) is the narrow tail start; Point 1 (x1, y1) is the sharp arrowhead tip.
 * Dimensions scale proportionally with drag distance so the marker grows bold and stretchable.
 */
export function getArrowMarkerPolygon(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  strokeWidth: number = 2
): Array<{ x: number; y: number }> {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 1.5) return [];

  const ux = dx / dist;
  const uy = dy / dist;
  const nx = -uy;
  const ny = ux;

  const w = Math.max(1, Math.min(8, Number.isFinite(strokeWidth) ? strokeWidth : 2));
  const thicknessScale = 0.88 + w * 0.12;

  const headLen = Math.min(dist * 0.64, Math.max(20 * thicknessScale, dist * 0.3));
  const neckDist = headLen * 0.87;
  const headHalfW = Math.min(dist * 0.46, headLen * 0.55 * thicknessScale);
  const neckHalfW = headHalfW * 0.46;
  const tailHalfW = Math.max(0.9, Math.min(4.5, neckHalfW * 0.14));

  return [
    { x: x1, y: y1 },
    { x: x1 - ux * headLen + nx * headHalfW, y: y1 - uy * headLen + ny * headHalfW },
    { x: x1 - ux * neckDist + nx * neckHalfW, y: y1 - uy * neckDist + ny * neckHalfW },
    { x: x0 + nx * tailHalfW, y: y0 + ny * tailHalfW },
    { x: x0 - nx * tailHalfW, y: y0 - ny * tailHalfW },
    { x: x1 - ux * neckDist - nx * neckHalfW, y: y1 - uy * neckDist - ny * neckHalfW },
    { x: x1 - ux * headLen - nx * headHalfW, y: y1 - uy * headLen - ny * headHalfW },
  ];
}

export function hitTestPenStroke(
  tapX: number,
  tapY: number,
  stroke: EnginePenStroke,
  screenPoints: Array<{ x: number; y: number }>,
  chartDrawWidth: number,
  chartDrawHeight: number,
  priceToY: (price: number) => number | null,
  tolerance: number = 16
): boolean {
  if (stroke.hidden || screenPoints.length === 0) return false;
  const toolId = stroke.toolId || '';
  const p0 = screenPoints[0];

  // Control handles always match first
  const handles = getStrokeControlHandles(stroke, screenPoints, priceToY);
  for (const h of handles) {
    if (Math.hypot(tapX - h.x, tapY - h.y) <= tolerance + 4) {
      return true;
    }
  }

  if (toolId === 'horizontal') {
    return Math.abs(tapY - p0.y) <= tolerance;
  }
  if (toolId === 'horizontal_ray') {
    return Math.abs(tapY - p0.y) <= tolerance && tapX >= p0.x - tolerance;
  }
  if (toolId === 'vertical') {
    return Math.abs(tapX - p0.x) <= tolerance;
  }
  if (toolId === 'cross_line') {
    return Math.abs(tapY - p0.y) <= tolerance || Math.abs(tapX - p0.x) <= tolerance;
  }

  if (toolId === 'long_position' || toolId === 'short_position') {
    const geo = getPositionScreenGeometry(stroke, screenPoints, priceToY);
    const top = Math.min(geo.tpY, geo.slY, geo.entryY) - 8;
    const bottom = Math.max(geo.tpY, geo.slY, geo.entryY) + 8;
    return tapX >= geo.xLeft - 10 && tapX <= geo.xRight + 10 && tapY >= top && tapY <= bottom;
  }

  if (toolId === 'anchored_vwap') {
    return Math.hypot(tapX - p0.x, tapY - p0.y) <= tolerance + 8 || (tapX >= p0.x && Math.abs(tapY - p0.y) <= 44);
  }

  if (toolId === 'anchored_vp') {
    return tapX >= p0.x - 10 && tapX <= p0.x + 125 && Math.abs(tapY - p0.y) <= 95;
  }

  if (toolId === 'price_note' || toolId === 'callout') {
    const p1 =
      screenPoints.length >= 2
        ? screenPoints[1]
        : { x: p0.x + (toolId === 'price_note' ? 14 : 0), y: p0.y - 36 };
    if (pointToSegmentDistance(tapX, tapY, p0.x, p0.y, p1.x, p1.y) <= tolerance + 4) {
      return true;
    }
    const halfW = toolId === 'callout' ? 54 : 46;
    const halfH = toolId === 'callout' ? 20 : 18;
    return (
      tapX >= p1.x - halfW &&
      tapX <= p1.x + halfW &&
      tapY >= p1.y - halfH &&
      tapY <= p1.y + halfH
    );
  }

  if (SINGLE_POINT_TOOLS.has(toolId)) {
    if (toolId === 'table') {
      const cfg = normalizeAnnotationConfig(stroke.annotationConfig, 'table');
      const w = cfg.tableCols * 68;
      const h = cfg.tableRows * 20;
      return tapX >= p0.x - 10 && tapX <= p0.x + w + 10 && tapY >= p0.y - 10 && tapY <= p0.y + h + 10;
    }
    if (toolId === 'image_stamp') {
      if (screenPoints.length >= 2) {
        const p1 = screenPoints[1];
        const minX = Math.min(p0.x, p1.x);
        const maxX = Math.max(p0.x, p1.x);
        const minY = Math.min(p0.y, p1.y);
        const maxY = Math.max(p0.y, p1.y);
        return (
          tapX >= minX - 12 &&
          tapX <= maxX + 12 &&
          tapY >= minY - 12 &&
          tapY <= maxY + 12
        );
      }
      const cfg = normalizeAnnotationConfig(stroke.annotationConfig, 'image_stamp');
      const w = cfg.imageWidthPx || 180;
      const h = Math.round(w * 0.65);
      return (
        tapX >= p0.x - w / 2 - 12 &&
        tapX <= p0.x + w / 2 + 12 &&
        tapY >= p0.y - h / 2 - 12 &&
        tapY <= p0.y + h / 2 + 12
      );
    }
    if (toolId === 'signpost') {
      return tapX >= p0.x - 52 && tapX <= p0.x + 52 && tapY >= p0.y - 44 && tapY <= chartDrawHeight;
    }
    if (toolId === 'comment') {
      return tapX >= p0.x - 12 && tapX <= p0.x + 112 && tapY >= p0.y - 40 && tapY <= p0.y + 12;
    }
    if (toolId === 'price_label') {
      return tapX >= p0.x - 12 && tapX <= p0.x + 92 && tapY >= p0.y - 20 && tapY <= p0.y + 20;
    }
    if (toolId === 'note') {
      return tapX >= p0.x - 48 && tapX <= p0.x + 92 && tapY >= p0.y - 68 && tapY <= p0.y + 14;
    }
    if (toolId === 'pin' || toolId === 'flag') {
      return tapX >= p0.x - 22 && tapX <= p0.x + 36 && tapY >= p0.y - 36 && tapY <= p0.y + 12;
    }
    return tapX >= p0.x - 24 && tapX <= p0.x + 105 && Math.abs(tapY - p0.y) <= 22;
  }

  if (screenPoints.length === 1) {
    return Math.hypot(tapX - p0.x, tapY - p0.y) <= tolerance + 6;
  }

  const p1 = screenPoints[screenPoints.length - 1];

  // Extended / Ray lines
  const effectiveExtendLeft =
    typeof stroke.extendLeft === 'boolean' ? stroke.extendLeft : toolId === 'extended_line';
  const effectiveExtendRight =
    typeof stroke.extendRight === 'boolean'
      ? stroke.extendRight
      : toolId === 'ray' || toolId === 'extended_line';

  if (effectiveExtendLeft || effectiveExtendRight) {
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    if (Math.hypot(dx, dy) > 0.5) {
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
      if (pointToSegmentDistance(tapX, tapY, sx0, sy0, sx1, sy1) <= tolerance) return true;
    }
  }

  if (toolId === 'arrow_marker' && screenPoints.length >= 2) {
    const poly = getArrowMarkerPolygon(p0.x, p0.y, p1.x, p1.y, stroke.width);
    if (poly.length >= 3) {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        if (pointToSegmentDistance(tapX, tapY, a.x, a.y, b.x, b.y) <= tolerance) {
          return true;
        }
      }
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i].x;
        const yi = poly[i].y;
        const xj = poly[j].x;
        const yj = poly[j].y;
        const intersect =
          yi > tapY !== yj > tapY &&
          tapX < ((xj - xi) * (tapY - yi)) / (yj - yi || 1e-9) + xi;
        if (intersect) inside = !inside;
      }
      if (inside) return true;
    }
    if (pointToSegmentDistance(tapX, tapY, p0.x, p0.y, p1.x, p1.y) <= tolerance) {
      return true;
    }
    return false;
  }

  if (toolId === 'circle' && screenPoints.length >= 2) {
    const r = Math.max(8, Math.hypot(p1.x - p0.x, p1.y - p0.y));
    const d = Math.hypot(tapX - p0.x, tapY - p0.y);
    return d <= r + tolerance;
  }

  if (toolId === 'ellipse' && screenPoints.length >= 2) {
    const cx = (p0.x + p1.x) / 2;
    const cy = (p0.y + p1.y) / 2;
    const rx = Math.max(8, Math.abs(p1.x - p0.x) / 2) + tolerance * 0.5;
    const ry = Math.max(8, Math.abs(p1.y - p0.y) / 2) + tolerance * 0.5;
    const norm = ((tapX - cx) * (tapX - cx)) / (rx * rx) + ((tapY - cy) * (tapY - cy)) / (ry * ry);
    return norm <= 1.05;
  }

  if (toolId === 'rotated_rectangle' && screenPoints.length >= 3) {
    const [ra, rb, rc] = screenPoints;
    const ux = rb.x - ra.x;
    const uy = rb.y - ra.y;
    const lenSq = ux * ux + uy * uy || 1;
    const projT = ((rc.x - ra.x) * ux + (rc.y - ra.y) * uy) / lenSq;
    const perpX = rc.x - (ra.x + projT * ux);
    const perpY = rc.y - (ra.y + projT * uy);
    const c0 = ra;
    const c1 = rb;
    const c2 = { x: rb.x + perpX, y: rb.y + perpY };
    const c3 = { x: ra.x + perpX, y: ra.y + perpY };
    if (
      pointToSegmentDistance(tapX, tapY, c0.x, c0.y, c1.x, c1.y) <= tolerance ||
      pointToSegmentDistance(tapX, tapY, c1.x, c1.y, c2.x, c2.y) <= tolerance ||
      pointToSegmentDistance(tapX, tapY, c2.x, c2.y, c3.x, c3.y) <= tolerance ||
      pointToSegmentDistance(tapX, tapY, c3.x, c3.y, c0.x, c0.y) <= tolerance
    ) {
      return true;
    }
    const rx = tapX - ra.x;
    const ry = tapY - ra.y;
    const uCoord = (rx * ux + ry * uy) / lenSq;
    const perpLenSq = perpX * perpX + perpY * perpY || 1;
    const vCoord = (rx * perpX + ry * perpY) / perpLenSq;
    if (uCoord >= -0.05 && uCoord <= 1.05 && vCoord >= -0.05 && vCoord <= 1.05) {
      return true;
    }
  }

  if (toolId === 'triangle' && screenPoints.length >= 3) {
    const [ta, tb, tc] = screenPoints;
    const area2 = Math.abs((tb.x - ta.x) * (tc.y - ta.y) - (tc.x - ta.x) * (tb.y - ta.y));
    if (area2 > 1) {
      const a1 = Math.abs((ta.x - tapX) * (tb.y - tapY) - (tb.x - tapX) * (ta.y - tapY));
      const a2 = Math.abs((tb.x - tapX) * (tc.y - tapY) - (tc.x - tapX) * (tb.y - tapY));
      const a3 = Math.abs((tc.x - tapX) * (ta.y - tapY) - (ta.x - tapX) * (tc.y - tapY));
      if (a1 + a2 + a3 <= area2 + tolerance * 2) {
        return true;
      }
    }
  }

  if (toolId === 'curve' && screenPoints.length >= 2) {
    const cx = (p0.x + p1.x) / 2;
    const cy = Math.min(p0.y, p1.y) - 42;
    let prevX = p0.x;
    let prevY = p0.y;
    for (let i = 1; i <= 16; i++) {
      const t = i / 16;
      const omt = 1 - t;
      const qx = omt * omt * p0.x + 2 * omt * t * cx + t * t * p1.x;
      const qy = omt * omt * p0.y + 2 * omt * t * cy + t * t * p1.y;
      if (pointToSegmentDistance(tapX, tapY, prevX, prevY, qx, qy) <= tolerance) return true;
      prevX = qx;
      prevY = qy;
    }
  }

  if (toolId === 'arc' && screenPoints.length >= 3) {
    const [aa, ab, ac] = screenPoints;
    const ctrlX = 2 * ac.x - 0.5 * (aa.x + ab.x);
    const ctrlY = 2 * ac.y - 0.5 * (aa.y + ab.y);
    let prevX = aa.x;
    let prevY = aa.y;
    for (let i = 1; i <= 16; i++) {
      const t = i / 16;
      const omt = 1 - t;
      const qx = omt * omt * aa.x + 2 * omt * t * ctrlX + t * t * ab.x;
      const qy = omt * omt * aa.y + 2 * omt * t * ctrlY + t * t * ab.y;
      if (pointToSegmentDistance(tapX, tapY, prevX, prevY, qx, qy) <= tolerance) return true;
      prevX = qx;
      prevY = qy;
    }
  }

  if (toolId === 'double_curve' && screenPoints.length >= 3) {
    const [ca, cb, cc] = screenPoints;
    const midX = (ca.x + cc.x) / 2;
    const midY = (ca.y + cc.y) / 2;
    const invX = 2 * midX - cb.x;
    const invY = 2 * midY - cb.y;
    let prevX = ca.x;
    let prevY = ca.y;
    for (let i = 1; i <= 18; i++) {
      const t = i / 18;
      const omt = 1 - t;
      const qx = omt * omt * omt * ca.x + 3 * omt * omt * t * cb.x + 3 * omt * t * t * invX + t * t * t * cc.x;
      const qy = omt * omt * omt * ca.y + 3 * omt * omt * t * cb.y + 3 * omt * t * t * invY + t * t * t * cc.y;
      if (pointToSegmentDistance(tapX, tapY, prevX, prevY, qx, qy) <= tolerance) return true;
      prevX = qx;
      prevY = qy;
    }
  }

  // Fib retracement / channel / extension / box / pattern tools -> check bounding zone
  if (
    stroke.type === 'fib' ||
    stroke.type === 'box' ||
    ['bars_pattern', 'ghost_feed', 'forecast', 'projection', 'arc', 'double_curve'].includes(toolId)
  ) {
    if (toolId === 'fib_timezone') {
      const dx = Math.max(8, Math.abs(p1.x - p0.x));
      const dir = p1.x >= p0.x ? 1 : -1;
      for (const n of [0, 1, 2, 3, 5, 8, 13, 21]) {
        const xLine = p0.x + dir * dx * n;
        if (Math.abs(tapX - xLine) <= tolerance) return true;
      }
      return false;
    }

    const rawMinX = Math.min(...screenPoints.map((p) => p.x)) - tolerance * 0.5;
    const rawMaxX = Math.max(...screenPoints.map((p) => p.x)) + tolerance * 0.5;
    const minX = (toolId === 'rectangle' || (!toolId && stroke.type === 'box')) && stroke.extendLeft ? 0 : rawMinX;
    const maxX = (toolId === 'rectangle' || (!toolId && stroke.type === 'box')) && stroke.extendRight ? chartDrawWidth : rawMaxX;
    const minY = Math.min(...screenPoints.map((p) => p.y)) - tolerance * 0.5;
    const maxY = Math.max(...screenPoints.map((p) => p.y)) + tolerance * 0.5;
    if (tapX >= minX && tapX <= maxX && tapY >= minY && tapY <= maxY) {
      return true;
    }
    if (stroke.type === 'fib' && stroke.extendRight && tapX >= minX && tapY >= minY && tapY <= maxY) {
      return true;
    }
  }

  // 3-pt parallel / disjoint / flat channel check
  if ((toolId === 'parallel_channel' || toolId === 'disjoint_channel' || toolId === 'flat_top_bottom') && screenPoints.length >= 3) {
    const p2 = screenPoints[2];
    const p1b = screenPoints[1];
    if (pointToSegmentDistance(tapX, tapY, p0.x, p0.y, p1b.x, p1b.y) <= tolerance) return true;
    let yL1 = p2.y;
    let yR1 = p2.y;
    if (toolId === 'parallel_channel') {
      const offY = p2.y - p0.y;
      yL1 = p0.y + offY;
      yR1 = p1b.y + offY;
    } else if (toolId === 'disjoint_channel') {
      const dx = p1b.x - p0.x;
      const dy = p1b.y - p0.y;
      const t2 = Math.abs(dx) > 1 ? Math.max(0, Math.min(1, (p2.x - p0.x) / dx)) : 0.5;
      yL1 = p2.y + t2 * dy;
      yR1 = yL1 - dy;
    }
    if (pointToSegmentDistance(tapX, tapY, p0.x, yL1, p1b.x, yR1) <= tolerance) return true;
    const minX = Math.min(p0.x, p1b.x);
    const maxX = Math.max(p0.x, p1b.x);
    if (tapX >= minX - 4 && tapX <= maxX + 4) {
      const spanX = p1b.x - p0.x;
      const t = Math.abs(spanX) > 1 ? Math.max(0, Math.min(1, (tapX - p0.x) / spanX)) : 0.5;
      const topAtX = p0.y + (p1b.y - p0.y) * t;
      const botAtX = yL1 + (yR1 - yL1) * t;
      const lo = Math.min(topAtX, botAtX) - tolerance * 0.5;
      const hi = Math.max(topAtX, botAtX) + tolerance * 0.5;
      if (tapY >= lo && tapY <= hi) return true;
    }
  }

  // Multi-segment check (lines, patterns, pitchfork arms, path, polyline, brush)
  for (let i = 0; i < screenPoints.length - 1; i++) {
    const a = screenPoints[i];
    const b = screenPoints[i + 1];
    if (pointToSegmentDistance(tapX, tapY, a.x, a.y, b.x, b.y) <= tolerance) {
      return true;
    }
  }

  // Also check triangle / polyline closure edge
  if ((toolId === 'triangle' || toolId === 'polyline') && screenPoints.length >= 3) {
    const first = screenPoints[0];
    const last = screenPoints[screenPoints.length - 1];
    if (pointToSegmentDistance(tapX, tapY, last.x, last.y, first.x, first.y) <= tolerance) {
      return true;
    }
  }

  // Pitchfork & Pitchfan quick check
  if ((toolId.includes('pitchfork') || toolId === 'pitchfan') && screenPoints.length >= 3) {
    const pA = screenPoints[1];
    const pB = screenPoints[2];
    const pCfg = normalizePitchforkConfig(stroke.pitchforkConfig, toolId);
    const midX = (pA.x + pB.x) / 2;
    const midY = (pA.y + pB.y) / 2;
    let ox = p0.x;
    let oy = p0.y;
    let tx = midX;
    let ty = midY;
    if (toolId !== 'pitchfan') {
      if (pCfg.styleType === 'schiff') {
        oy = (p0.y + pA.y) / 2;
      } else if (pCfg.styleType === 'modified_schiff') {
        ox = (p0.x + pA.x) / 2;
        oy = (p0.y + pA.y) / 2;
      } else if (pCfg.styleType === 'inside') {
        ox = (p0.x + pA.x) / 2;
        oy = (p0.y + pA.y) / 2;
        tx = pB.x;
        ty = pB.y;
      }
    }
    const rdx = tx - ox;
    const rdy = ty - oy;
    const endX = rdx >= 0 ? chartDrawWidth : 0;
    const slope = Math.abs(rdx) > 0.5 ? rdy / rdx : 0;
    const startX = toolId !== 'pitchfan' && pCfg.styleType === 'inside' ? midX : ox;
    const startY = toolId !== 'pitchfan' && pCfg.styleType === 'inside' ? midY : oy;
    if (pointToSegmentDistance(tapX, tapY, startX, startY, endX, startY + slope * (endX - startX)) <= tolerance) {
      return true;
    }
    if (pointToSegmentDistance(tapX, tapY, pA.x, pA.y, pB.x, pB.y) <= tolerance) return true;
  }

  // Gann Fan quick check
  if (toolId === 'gann_fan' && screenPoints.length >= 2) {
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    for (const mult of [0.125, 0.25, 0.3333, 0.5, 1, 2, 3, 4, 8]) {
      const endX = dx >= 0 ? chartDrawWidth : 0;
      const scale = Math.abs(dx) > 1 ? (endX - p0.x) / dx : 1;
      const endY = p0.y + (dy / mult) * scale;
      if (pointToSegmentDistance(tapX, tapY, p0.x, p0.y, endX, endY) <= tolerance) return true;
    }
  }

  return false;
}

export function isStrokeVisibleForGranularity(
  stroke: EnginePenStroke,
  granularitySeconds?: number
): boolean {
  if (stroke.hidden) return false;
  const vis = stroke.visibility;
  if (!vis || typeof granularitySeconds !== 'number' || !Number.isFinite(granularitySeconds)) {
    return true;
  }

  if (granularitySeconds < 60) {
    if (!vis.seconds) return false;
    return granularitySeconds >= vis.secondsMin && granularitySeconds <= vis.secondsMax;
  }
  if (granularitySeconds < 3600) {
    if (!vis.minutes) return false;
    const mins = Math.round(granularitySeconds / 60);
    return mins >= vis.minutesMin && mins <= vis.minutesMax;
  }
  if (granularitySeconds < 86400) {
    if (!vis.hours) return false;
    const hrs = Math.round(granularitySeconds / 3600);
    return hrs >= vis.hoursMin && hrs <= vis.hoursMax;
  }
  if (granularitySeconds < 604800) {
    if (!vis.days) return false;
    const days = Math.round(granularitySeconds / 86400);
    return days >= vis.daysMin && days <= vis.daysMax;
  }
  if (granularitySeconds < 2592000) {
    if (!vis.weeks) return false;
    const weeks = Math.round(granularitySeconds / 604800);
    return weeks >= vis.weeksMin && weeks <= vis.weeksMax;
  }
  if (!vis.months) return false;
  const months = Math.max(1, Math.round(granularitySeconds / 2592000));
  return months >= vis.monthsMin && months <= vis.monthsMax;
}

export const DEFAULT_DRAWING_ACCENT_COLOR = '#ea580c';
export const DEFAULT_DRAWING_SECONDARY_COLOR = '#f97316';
export const DEFAULT_DRAWING_BULL_COLOR = '#089981';
export const DEFAULT_DRAWING_BEAR_COLOR = '#f23645';

export function resolveDefaultToolColor(
  toolId?: string,
  palette?: { bullColor?: string; bearColor?: string; accentColor?: string }
): string {
  const bull = palette?.bullColor || DEFAULT_DRAWING_BULL_COLOR;
  const bear = palette?.bearColor || DEFAULT_DRAWING_BEAR_COLOR;
  const accent = palette?.accentColor || DEFAULT_DRAWING_ACCENT_COLOR;
  if (toolId === 'long_position' || toolId === 'arrow_up') return bull;
  if (toolId === 'short_position' || toolId === 'arrow_down') return bear;
  return accent;
}

export const DEFAULT_ENGINE_FIB_CONFIG: PenFibConfig = {
  levels: [
    { ratio: 0, enabled: true, color: '#ea580c' },
    { ratio: 0.236, enabled: false, color: '#f97316' },
    { ratio: 0.382, enabled: false, color: '#f97316' },
    { ratio: 0.5, enabled: true, color: '#089981' },
    { ratio: 0.618, enabled: true, color: '#ea580c' },
    { ratio: 0.705, enabled: true, color: '#f23645' },
    { ratio: 0.786, enabled: true, color: '#ea580c' },
    { ratio: 1, enabled: true, color: '#ea580c' },
    { ratio: -0.272, enabled: false, color: '#089981' },
    { ratio: -0.618, enabled: false, color: '#f23645' },
    { ratio: 1.272, enabled: false, color: '#f97316' },
    { ratio: 1.414, enabled: false, color: '#f97316' },
    { ratio: 1.618, enabled: false, color: '#f23645' },
    { ratio: 2, enabled: false, color: '#f97316' },
    { ratio: 2.272, enabled: false, color: '#f97316' },
    { ratio: 2.414, enabled: false, color: '#f97316' },
    { ratio: 2.618, enabled: false, color: '#f97316' },
    { ratio: 3, enabled: false, color: '#f97316' },
    { ratio: 3.272, enabled: false, color: '#f97316' },
    { ratio: 3.618, enabled: false, color: '#f97316' },
    { ratio: 4, enabled: false, color: '#f97316' },
    { ratio: 4.236, enabled: false, color: '#f97316' },
    { ratio: 4.414, enabled: false, color: '#f97316' },
    { ratio: 4.618, enabled: false, color: '#f97316' },
  ],
  lineStyle: 'SOLID',
  lineWidth: 1,
  showPrices: true,
  trendLineEnabled: true,
  trendLineColor: '#f97316',
  trendLineStyle: 'DASHED',
  trendLineWidth: 1,
  useOneColor: false,
  oneColor: '#ea580c',
  showBackground: false,
  backgroundOpacity: 0.08,
  reverse: false,
  showLevels: true,
  levelsFormat: 'value',
  labelsHAlign: 'right',
  labelsVAlign: 'middle',
  showText: true,
  textHAlign: 'center',
  textVAlign: 'middle',
  fontSize: 9.5,
  logScale: false,
};

export function normalizeFibConfig(cfg?: PenFibConfig | null): PenFibConfig {
  const baseLevels = DEFAULT_ENGINE_FIB_CONFIG.levels.map((d) => ({ ...d }));
  if (!cfg || !Array.isArray(cfg.levels) || cfg.levels.length === 0) {
    return {
      ...DEFAULT_ENGINE_FIB_CONFIG,
      levels: baseLevels,
    };
  }
  const hasFull24 = cfg.levels.length >= DEFAULT_ENGINE_FIB_CONFIG.levels.length;
  const mergedLevels = hasFull24
    ? cfg.levels.map((l, idx) => ({
        ratio: Number.isFinite(l.ratio) ? l.ratio : DEFAULT_ENGINE_FIB_CONFIG.levels[idx]?.ratio ?? 0,
        enabled: Boolean(l.enabled),
        color: l.color || DEFAULT_ENGINE_FIB_CONFIG.levels[idx]?.color || DEFAULT_DRAWING_ACCENT_COLOR,
      }))
    : baseLevels.map((defLvl) => {
        const found = cfg.levels.find((l) => Math.abs(l.ratio - defLvl.ratio) < 0.0001);
        return found
          ? {
              ratio: found.ratio,
              enabled: Boolean(found.enabled),
              color: found.color || defLvl.color,
            }
          : defLvl;
      });
  return {
    levels: mergedLevels,
    lineStyle: cfg.lineStyle ?? DEFAULT_ENGINE_FIB_CONFIG.lineStyle,
    lineWidth: typeof cfg.lineWidth === 'number' ? cfg.lineWidth : DEFAULT_ENGINE_FIB_CONFIG.lineWidth,
    showPrices: typeof cfg.showPrices === 'boolean' ? cfg.showPrices : DEFAULT_ENGINE_FIB_CONFIG.showPrices,
    trendLineEnabled:
      typeof cfg.trendLineEnabled === 'boolean'
        ? cfg.trendLineEnabled
        : DEFAULT_ENGINE_FIB_CONFIG.trendLineEnabled,
    trendLineColor: cfg.trendLineColor ?? DEFAULT_ENGINE_FIB_CONFIG.trendLineColor,
    trendLineStyle: cfg.trendLineStyle ?? DEFAULT_ENGINE_FIB_CONFIG.trendLineStyle,
    trendLineWidth:
      typeof cfg.trendLineWidth === 'number'
        ? cfg.trendLineWidth
        : DEFAULT_ENGINE_FIB_CONFIG.trendLineWidth,
    useOneColor:
      typeof cfg.useOneColor === 'boolean' ? cfg.useOneColor : DEFAULT_ENGINE_FIB_CONFIG.useOneColor,
    oneColor: cfg.oneColor ?? DEFAULT_ENGINE_FIB_CONFIG.oneColor,
    showBackground:
      typeof cfg.showBackground === 'boolean'
        ? cfg.showBackground
        : DEFAULT_ENGINE_FIB_CONFIG.showBackground,
    backgroundOpacity:
      typeof cfg.backgroundOpacity === 'number'
        ? cfg.backgroundOpacity
        : DEFAULT_ENGINE_FIB_CONFIG.backgroundOpacity,
    reverse: typeof cfg.reverse === 'boolean' ? cfg.reverse : DEFAULT_ENGINE_FIB_CONFIG.reverse,
    showLevels:
      typeof cfg.showLevels === 'boolean' ? cfg.showLevels : DEFAULT_ENGINE_FIB_CONFIG.showLevels,
    levelsFormat: cfg.levelsFormat ?? DEFAULT_ENGINE_FIB_CONFIG.levelsFormat,
    labelsHAlign: cfg.labelsHAlign ?? DEFAULT_ENGINE_FIB_CONFIG.labelsHAlign,
    labelsVAlign: cfg.labelsVAlign ?? DEFAULT_ENGINE_FIB_CONFIG.labelsVAlign,
    showText: typeof cfg.showText === 'boolean' ? cfg.showText : DEFAULT_ENGINE_FIB_CONFIG.showText,
    textHAlign: cfg.textHAlign ?? DEFAULT_ENGINE_FIB_CONFIG.textHAlign,
    textVAlign: cfg.textVAlign ?? DEFAULT_ENGINE_FIB_CONFIG.textVAlign,
    fontSize: typeof cfg.fontSize === 'number' ? cfg.fontSize : DEFAULT_ENGINE_FIB_CONFIG.fontSize,
    logScale: typeof cfg.logScale === 'boolean' ? cfg.logScale : DEFAULT_ENGINE_FIB_CONFIG.logScale,
  };
}

export const DEFAULT_CHANNEL_CONFIG: ChannelConfig = {
  levels: [
    { ratio: -0.25, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
    { ratio: 0, enabled: true, fixed: true, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
    { ratio: 0.25, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
    { ratio: 0.5, enabled: true, color: '#f97316', width: 1, lineStyle: 'DASHED' },
    { ratio: 0.75, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
    { ratio: 1, enabled: true, fixed: true, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
    { ratio: 1.25, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  ],
  showBackground: true,
  backgroundColor: '#ea580c',
  backgroundOpacity: 0.08,
};

export function normalizeChannelConfig(cfg?: Partial<ChannelConfig> | null): ChannelConfig {
  const baseLevels = DEFAULT_CHANNEL_CONFIG.levels.map((l) => ({ ...l }));
  const levels =
    cfg && Array.isArray(cfg.levels) && cfg.levels.length === baseLevels.length
      ? cfg.levels.map((l, idx) => {
          const def = baseLevels[idx];
          return {
            ratio: typeof l.ratio === 'number' && Number.isFinite(l.ratio) ? l.ratio : def.ratio,
            enabled: def.fixed ? true : Boolean(l.enabled),
            fixed: def.fixed,
            color: l.color || def.color,
            width: typeof l.width === 'number' ? l.width : def.width,
            lineStyle: l.lineStyle ?? def.lineStyle,
          };
        })
      : baseLevels;
  return {
    levels,
    showBackground:
      typeof cfg?.showBackground === 'boolean'
        ? cfg.showBackground
        : DEFAULT_CHANNEL_CONFIG.showBackground,
    backgroundColor: cfg?.backgroundColor || DEFAULT_CHANNEL_CONFIG.backgroundColor,
    backgroundOpacity:
      typeof cfg?.backgroundOpacity === 'number'
        ? cfg.backgroundOpacity
        : DEFAULT_CHANNEL_CONFIG.backgroundOpacity,
  };
}

export const DEFAULT_REGRESSION_CONFIG: RegressionTrendConfig = {
  upperDeviation: 2,
  lowerDeviation: -2,
  useUpperDeviation: true,
  useLowerDeviation: true,
  source: 'close',
  showBase: true,
  baseColor: '#ea580c',
  baseWidth: 1,
  baseLineStyle: 'DASHED',
  showUp: true,
  upColor: '#089981',
  upWidth: 1,
  upLineStyle: 'SOLID',
  upFillOpacity: 0.08,
  showDown: true,
  downColor: '#f23645',
  downWidth: 1,
  downLineStyle: 'SOLID',
  downFillOpacity: 0.08,
  extendLines: false,
  showPearsonsR: false,
};

export function normalizeRegressionConfig(
  cfg?: Partial<RegressionTrendConfig> | null
): RegressionTrendConfig {
  return {
    upperDeviation:
      typeof cfg?.upperDeviation === 'number' && Number.isFinite(cfg.upperDeviation)
        ? cfg.upperDeviation
        : DEFAULT_REGRESSION_CONFIG.upperDeviation,
    lowerDeviation:
      typeof cfg?.lowerDeviation === 'number' && Number.isFinite(cfg.lowerDeviation)
        ? cfg.lowerDeviation
        : DEFAULT_REGRESSION_CONFIG.lowerDeviation,
    useUpperDeviation:
      typeof cfg?.useUpperDeviation === 'boolean'
        ? cfg.useUpperDeviation
        : DEFAULT_REGRESSION_CONFIG.useUpperDeviation,
    useLowerDeviation:
      typeof cfg?.useLowerDeviation === 'boolean'
        ? cfg.useLowerDeviation
        : DEFAULT_REGRESSION_CONFIG.useLowerDeviation,
    source: cfg?.source ?? DEFAULT_REGRESSION_CONFIG.source,
    showBase: typeof cfg?.showBase === 'boolean' ? cfg.showBase : DEFAULT_REGRESSION_CONFIG.showBase,
    baseColor: cfg?.baseColor || DEFAULT_REGRESSION_CONFIG.baseColor,
    baseWidth: typeof cfg?.baseWidth === 'number' ? cfg.baseWidth : DEFAULT_REGRESSION_CONFIG.baseWidth,
    baseLineStyle: cfg?.baseLineStyle ?? DEFAULT_REGRESSION_CONFIG.baseLineStyle,
    showUp: typeof cfg?.showUp === 'boolean' ? cfg.showUp : DEFAULT_REGRESSION_CONFIG.showUp,
    upColor: cfg?.upColor || DEFAULT_REGRESSION_CONFIG.upColor,
    upWidth: typeof cfg?.upWidth === 'number' ? cfg.upWidth : DEFAULT_REGRESSION_CONFIG.upWidth,
    upLineStyle: cfg?.upLineStyle ?? DEFAULT_REGRESSION_CONFIG.upLineStyle,
    upFillOpacity:
      typeof cfg?.upFillOpacity === 'number'
        ? cfg.upFillOpacity
        : DEFAULT_REGRESSION_CONFIG.upFillOpacity,
    showDown: typeof cfg?.showDown === 'boolean' ? cfg.showDown : DEFAULT_REGRESSION_CONFIG.showDown,
    downColor: cfg?.downColor || DEFAULT_REGRESSION_CONFIG.downColor,
    downWidth: typeof cfg?.downWidth === 'number' ? cfg.downWidth : DEFAULT_REGRESSION_CONFIG.downWidth,
    downLineStyle: cfg?.downLineStyle ?? DEFAULT_REGRESSION_CONFIG.downLineStyle,
    downFillOpacity:
      typeof cfg?.downFillOpacity === 'number'
        ? cfg.downFillOpacity
        : DEFAULT_REGRESSION_CONFIG.downFillOpacity,
    extendLines:
      typeof cfg?.extendLines === 'boolean'
        ? cfg.extendLines
        : DEFAULT_REGRESSION_CONFIG.extendLines,
    showPearsonsR:
      typeof cfg?.showPearsonsR === 'boolean'
        ? cfg.showPearsonsR
        : DEFAULT_REGRESSION_CONFIG.showPearsonsR,
  };
}

export function getDefaultPitchforkStyle(toolId?: string): PitchforkStyleType {
  if (toolId === 'schiff_pitchfork') return 'schiff';
  if (toolId === 'modified_schiff_pitchfork') return 'modified_schiff';
  if (toolId === 'inside_pitchfork') return 'inside';
  return 'original';
}

export const DEFAULT_PITCHFORK_LEVELS: PitchforkLevelConfig[] = [
  { ratio: 0.25, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 0.382, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 0.5, enabled: true, color: '#089981', width: 1, lineStyle: 'DASHED' },
  { ratio: 0.618, enabled: false, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
  { ratio: 0.75, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 1, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
  { ratio: 1.5, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 1.75, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 2, enabled: false, color: '#f23645', width: 1, lineStyle: 'SOLID' },
];

export function normalizePitchforkConfig(
  cfg?: Partial<PitchforkConfig> | null,
  toolId?: string
): PitchforkConfig {
  const baseLevels = DEFAULT_PITCHFORK_LEVELS.map((l) => ({ ...l }));
  const levels =
    cfg && Array.isArray(cfg.levels) && cfg.levels.length === baseLevels.length
      ? cfg.levels.map((l, idx) => {
          const def = baseLevels[idx];
          return {
            ratio: typeof l.ratio === 'number' && Number.isFinite(l.ratio) ? l.ratio : def.ratio,
            enabled: Boolean(l.enabled),
            color: l.color || def.color,
            width: typeof l.width === 'number' ? l.width : def.width,
            lineStyle: l.lineStyle ?? def.lineStyle,
          };
        })
      : baseLevels;
  return {
    extendLines: typeof cfg?.extendLines === 'boolean' ? cfg.extendLines : false,
    medianColor: cfg?.medianColor || DEFAULT_DRAWING_ACCENT_COLOR,
    medianWidth: typeof cfg?.medianWidth === 'number' ? cfg.medianWidth : 1,
    medianLineStyle: cfg?.medianLineStyle ?? 'SOLID',
    levels,
    useOneColor: typeof cfg?.useOneColor === 'boolean' ? cfg.useOneColor : false,
    oneColor: cfg?.oneColor || DEFAULT_DRAWING_ACCENT_COLOR,
    showBackground: typeof cfg?.showBackground === 'boolean' ? cfg.showBackground : false,
    backgroundOpacity:
      typeof cfg?.backgroundOpacity === 'number' ? cfg.backgroundOpacity : 0.08,
    styleType: cfg?.styleType ?? getDefaultPitchforkStyle(toolId),
  };
}

function mergeStyledLevels(
  defaults: StyledRatioLevel[],
  incoming?: Partial<StyledRatioLevel>[] | null
): StyledRatioLevel[] {
  if (!Array.isArray(incoming) || incoming.length !== defaults.length) {
    return defaults.map((d) => ({ ...d }));
  }
  return defaults.map((def, idx) => {
    const item = incoming[idx];
    return {
      ratio: typeof item?.ratio === 'number' && Number.isFinite(item.ratio) ? item.ratio : def.ratio,
      enabled: typeof item?.enabled === 'boolean' ? item.enabled : def.enabled,
      color: item?.color || def.color,
      width: typeof item?.width === 'number' ? item.width : def.width,
      lineStyle: item?.lineStyle ?? def.lineStyle,
      label: item?.label ?? def.label,
    };
  });
}

function mergeSimpleLevels(
  defaults: SimpleColorLevel[],
  incoming?: Partial<SimpleColorLevel>[] | null
): SimpleColorLevel[] {
  if (!Array.isArray(incoming) || incoming.length !== defaults.length) {
    return defaults.map((d) => ({ ...d }));
  }
  return defaults.map((def, idx) => {
    const item = incoming[idx];
    return {
      ratio: typeof item?.ratio === 'number' && Number.isFinite(item.ratio) ? item.ratio : def.ratio,
      enabled: typeof item?.enabled === 'boolean' ? item.enabled : def.enabled,
      color: item?.color || def.color,
    };
  });
}

export const DEFAULT_FIB_TIMEZONE_LEVELS: StyledRatioLevel[] = [
  { ratio: 0, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
  { ratio: 1, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
  { ratio: 2, enabled: true, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 3, enabled: true, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 5, enabled: true, color: '#089981', width: 1, lineStyle: 'SOLID' },
  { ratio: 8, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
  { ratio: 13, enabled: true, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 21, enabled: true, color: '#089981', width: 1, lineStyle: 'SOLID' },
  { ratio: 34, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
  { ratio: 55, enabled: true, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 89, enabled: true, color: '#f23645', width: 1, lineStyle: 'SOLID' },
];

export const DEFAULT_FIB_TREND_TIME_LEVELS: StyledRatioLevel[] = [
  { ratio: 0, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
  { ratio: 0.382, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 0.5, enabled: true, color: '#089981', width: 1, lineStyle: 'SOLID' },
  { ratio: 0.618, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
  { ratio: 1, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
  { ratio: 1.382, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 1.618, enabled: true, color: '#f23645', width: 1, lineStyle: 'SOLID' },
  { ratio: 2, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 2.382, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 2.618, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 3, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
];

export function normalizeFibTimeConfig(
  cfg?: Partial<FibTimeConfig> | null,
  toolId?: string
): FibTimeConfig {
  const isTimezone = toolId === 'fib_timezone';
  const defLevels = isTimezone ? DEFAULT_FIB_TIMEZONE_LEVELS : DEFAULT_FIB_TREND_TIME_LEVELS;
  return {
    trendLineEnabled: typeof cfg?.trendLineEnabled === 'boolean' ? cfg.trendLineEnabled : true,
    trendLineColor: cfg?.trendLineColor || DEFAULT_DRAWING_SECONDARY_COLOR,
    trendLineWidth: typeof cfg?.trendLineWidth === 'number' ? cfg.trendLineWidth : 1,
    trendLineStyle: cfg?.trendLineStyle ?? 'DASHED',
    levels: mergeStyledLevels(defLevels, cfg?.levels),
    useOneColor: typeof cfg?.useOneColor === 'boolean' ? cfg.useOneColor : false,
    oneColor: cfg?.oneColor || DEFAULT_DRAWING_ACCENT_COLOR,
    showBackground:
      typeof cfg?.showBackground === 'boolean' ? cfg.showBackground : false,
    backgroundOpacity: typeof cfg?.backgroundOpacity === 'number' ? cfg.backgroundOpacity : 0.08,
    showLabels: typeof cfg?.showLabels === 'boolean' ? cfg.showLabels : true,
    labelsHAlign: cfg?.labelsHAlign ?? 'right',
    labelsVAlign: cfg?.labelsVAlign ?? 'bottom',
  };
}

export const DEFAULT_FIB_SPEED_FAN_PRICE_LEVELS: SimpleColorLevel[] = [
  { ratio: 0, enabled: true, color: '#ea580c' },
  { ratio: 0.236, enabled: false, color: '#f97316' },
  { ratio: 0.382, enabled: false, color: '#f97316' },
  { ratio: 0.5, enabled: true, color: '#089981' },
  { ratio: 0.618, enabled: true, color: '#ea580c' },
  { ratio: 0.75, enabled: true, color: '#f23645' },
  { ratio: 1, enabled: true, color: '#ea580c' },
];

export const DEFAULT_FIB_SPEED_FAN_TIME_LEVELS: SimpleColorLevel[] = [
  { ratio: 0, enabled: false, color: '#ea580c' },
  { ratio: 0.25, enabled: false, color: '#f97316' },
  { ratio: 0.382, enabled: false, color: '#f97316' },
  { ratio: 0.5, enabled: false, color: '#089981' },
  { ratio: 0.618, enabled: false, color: '#ea580c' },
  { ratio: 0.75, enabled: false, color: '#f23645' },
  { ratio: 1, enabled: false, color: '#ea580c' },
];

export function normalizeFibSpeedFanConfig(
  cfg?: Partial<FibSpeedFanConfig> | null
): FibSpeedFanConfig {
  return {
    priceLevels: mergeSimpleLevels(DEFAULT_FIB_SPEED_FAN_PRICE_LEVELS, cfg?.priceLevels),
    leftLabels: typeof cfg?.leftLabels === 'boolean' ? cfg.leftLabels : true,
    rightLabels: typeof cfg?.rightLabels === 'boolean' ? cfg.rightLabels : true,
    timeLevels: mergeSimpleLevels(DEFAULT_FIB_SPEED_FAN_TIME_LEVELS, cfg?.timeLevels),
    topLabels: typeof cfg?.topLabels === 'boolean' ? cfg.topLabels : true,
    bottomLabels: typeof cfg?.bottomLabels === 'boolean' ? cfg.bottomLabels : true,
    useOneColor: typeof cfg?.useOneColor === 'boolean' ? cfg.useOneColor : false,
    oneColor: cfg?.oneColor || DEFAULT_DRAWING_ACCENT_COLOR,
    showBackground: typeof cfg?.showBackground === 'boolean' ? cfg.showBackground : false,
    backgroundOpacity: typeof cfg?.backgroundOpacity === 'number' ? cfg.backgroundOpacity : 0.08,
    showGrid: typeof cfg?.showGrid === 'boolean' ? cfg.showGrid : true,
    gridColor: cfg?.gridColor || DEFAULT_DRAWING_SECONDARY_COLOR,
    gridWidth: typeof cfg?.gridWidth === 'number' ? cfg.gridWidth : 1,
    gridLineStyle: cfg?.gridLineStyle ?? 'DASHED',
    reverse: typeof cfg?.reverse === 'boolean' ? cfg.reverse : false,
  };
}

export const DEFAULT_FIB_GEO_SHAPE_LEVELS: StyledRatioLevel[] = [
  { ratio: 0.236, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 0.382, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 0.5, enabled: true, color: '#089981', width: 1, lineStyle: 'SOLID' },
  { ratio: 0.618, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
  { ratio: 0.786, enabled: true, color: '#f23645', width: 1, lineStyle: 'SOLID' },
  { ratio: 1, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
  { ratio: 1.618, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 2.618, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 3.618, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 4.236, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 4.618, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
];

export const DEFAULT_FIB_WEDGE_LEVELS: StyledRatioLevel[] = [
  { ratio: 0.236, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 0.382, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 0.5, enabled: true, color: '#089981', width: 1, lineStyle: 'SOLID' },
  { ratio: 0.618, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
  { ratio: 0.786, enabled: true, color: '#f23645', width: 1, lineStyle: 'SOLID' },
  { ratio: 1, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID' },
  { ratio: 1.618, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 2.618, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 3.618, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 4.236, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
  { ratio: 4.618, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID' },
];

export function normalizeFibGeoShapeConfig(
  cfg?: Partial<FibGeoShapeConfig> | null,
  toolId?: string
): FibGeoShapeConfig {
  const isWedge = toolId === 'fib_wedge';
  const defLevels = isWedge ? DEFAULT_FIB_WEDGE_LEVELS : DEFAULT_FIB_GEO_SHAPE_LEVELS;
  return {
    trendLineEnabled: typeof cfg?.trendLineEnabled === 'boolean' ? cfg.trendLineEnabled : true,
    trendLineColor: cfg?.trendLineColor || DEFAULT_DRAWING_SECONDARY_COLOR,
    trendLineWidth: typeof cfg?.trendLineWidth === 'number' ? cfg.trendLineWidth : 1,
    trendLineStyle: cfg?.trendLineStyle ?? (isWedge ? 'SOLID' : 'DASHED'),
    levels: mergeStyledLevels(defLevels, cfg?.levels),
    useOneColor: typeof cfg?.useOneColor === 'boolean' ? cfg.useOneColor : false,
    oneColor: cfg?.oneColor || DEFAULT_DRAWING_ACCENT_COLOR,
    showBackground: typeof cfg?.showBackground === 'boolean' ? cfg.showBackground : false,
    backgroundOpacity: typeof cfg?.backgroundOpacity === 'number' ? cfg.backgroundOpacity : 0.08,
    showLevels: typeof cfg?.showLevels === 'boolean' ? cfg.showLevels : true,
    coeffsAsPercent: typeof cfg?.coeffsAsPercent === 'boolean' ? cfg.coeffsAsPercent : false,
    fullCircles: typeof cfg?.fullCircles === 'boolean' ? cfg.fullCircles : false,
  };
}

export function normalizeFibSpiralConfig(cfg?: Partial<FibSpiralConfig> | null): FibSpiralConfig {
  return {
    counterClockwise: Boolean(cfg?.counterClockwise),
  };
}

export const DEFAULT_GANN_BOX_LEVELS: SimpleColorLevel[] = [
  { ratio: 0, enabled: true, color: '#ea580c' },
  { ratio: 0.25, enabled: false, color: '#f97316' },
  { ratio: 0.382, enabled: false, color: '#f97316' },
  { ratio: 0.5, enabled: true, color: '#089981' },
  { ratio: 0.618, enabled: true, color: '#ea580c' },
  { ratio: 0.75, enabled: true, color: '#f23645' },
  { ratio: 1, enabled: true, color: '#ea580c' },
];

export function normalizeGannBoxConfig(cfg?: Partial<GannBoxConfig> | null): GannBoxConfig {
  return {
    priceLevels: mergeSimpleLevels(DEFAULT_GANN_BOX_LEVELS, cfg?.priceLevels),
    leftLabels: typeof cfg?.leftLabels === 'boolean' ? cfg.leftLabels : false,
    rightLabels: typeof cfg?.rightLabels === 'boolean' ? cfg.rightLabels : true,
    timeLevels: mergeSimpleLevels(DEFAULT_GANN_BOX_LEVELS, cfg?.timeLevels),
    topLabels: typeof cfg?.topLabels === 'boolean' ? cfg.topLabels : true,
    bottomLabels: typeof cfg?.bottomLabels === 'boolean' ? cfg.bottomLabels : false,
    showBackground: typeof cfg?.showBackground === 'boolean' ? cfg.showBackground : false,
    backgroundOpacity: typeof cfg?.backgroundOpacity === 'number' ? cfg.backgroundOpacity : 0.08,
    useOneColor: typeof cfg?.useOneColor === 'boolean' ? cfg.useOneColor : false,
    oneColor: cfg?.oneColor || DEFAULT_DRAWING_ACCENT_COLOR,
    showAngles: typeof cfg?.showAngles === 'boolean' ? cfg.showAngles : false,
    anglesColor: cfg?.anglesColor || DEFAULT_DRAWING_SECONDARY_COLOR,
    reverse: typeof cfg?.reverse === 'boolean' ? cfg.reverse : false,
  };
}

export const DEFAULT_GANN_SQUARE_LEVELS: StyledRatioLevel[] = [
  { ratio: 0, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID', label: '0' },
  { ratio: 1, enabled: true, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '1' },
  { ratio: 2, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID', label: '2' },
  { ratio: 3, enabled: true, color: '#089981', width: 1, lineStyle: 'SOLID', label: '3' },
  { ratio: 4, enabled: true, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '4' },
  { ratio: 5, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID', label: '5' },
];

export const DEFAULT_GANN_SQUARE_FANS: StyledRatioLevel[] = [
  { ratio: 8, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '8x1' },
  { ratio: 5, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '5x1' },
  { ratio: 4, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '4x1' },
  { ratio: 3, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '3x1' },
  { ratio: 2, enabled: true, color: '#f23645', width: 1, lineStyle: 'DASHED', label: '2x1' },
  { ratio: 1, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID', label: '1x1' },
  { ratio: 0.5, enabled: true, color: '#089981', width: 1, lineStyle: 'DASHED', label: '1x2' },
  { ratio: 1 / 3, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '1x3' },
  { ratio: 0.25, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '1x4' },
  { ratio: 0.2, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '1x5' },
  { ratio: 0.125, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '1x8' },
];

export const DEFAULT_GANN_SQUARE_ARCS: StyledRatioLevel[] = [
  { ratio: 1, enabled: true, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '1x0' },
  { ratio: 1, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID', label: '1x1' },
  { ratio: 1.5, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '1.5x0' },
  { ratio: 2, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID', label: '2x0' },
  { ratio: 2, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '2x1' },
  { ratio: 3, enabled: true, color: '#089981', width: 1, lineStyle: 'SOLID', label: '3x0' },
  { ratio: 3, enabled: false, color: '#089981', width: 1, lineStyle: 'SOLID', label: '3x1' },
  { ratio: 4, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '4x0' },
  { ratio: 4, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '4x1' },
  { ratio: 5, enabled: true, color: '#f23645', width: 1, lineStyle: 'SOLID', label: '5x0' },
  { ratio: 5, enabled: false, color: '#f23645', width: 1, lineStyle: 'SOLID', label: '5x1' },
];

export function normalizeGannSquareConfig(cfg?: Partial<GannSquareConfig> | null): GannSquareConfig {
  return {
    levels: mergeStyledLevels(DEFAULT_GANN_SQUARE_LEVELS, cfg?.levels),
    fans: mergeStyledLevels(DEFAULT_GANN_SQUARE_FANS, cfg?.fans),
    arcs: mergeStyledLevels(DEFAULT_GANN_SQUARE_ARCS, cfg?.arcs),
    useOneColor: typeof cfg?.useOneColor === 'boolean' ? cfg.useOneColor : false,
    oneColor: cfg?.oneColor || DEFAULT_DRAWING_ACCENT_COLOR,
    showBackground: typeof cfg?.showBackground === 'boolean' ? cfg.showBackground : false,
    backgroundOpacity: typeof cfg?.backgroundOpacity === 'number' ? cfg.backgroundOpacity : 0.08,
    reverse: Boolean(cfg?.reverse),
    priceBarRatio:
      typeof cfg?.priceBarRatio === 'number' && Number.isFinite(cfg.priceBarRatio)
        ? cfg.priceBarRatio
        : null,
    showRangesAndRatios:
      typeof cfg?.showRangesAndRatios === 'boolean' ? cfg.showRangesAndRatios : true,
    fontSize: typeof cfg?.fontSize === 'number' ? cfg.fontSize : 9.5,
    bold: Boolean(cfg?.bold),
    italic: Boolean(cfg?.italic),
  };
}

export const DEFAULT_GANN_FAN_ANGLES: StyledRatioLevel[] = [
  { ratio: 0.125, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '1/8' },
  { ratio: 0.25, enabled: true, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '1/4' },
  { ratio: 1 / 3, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '1/3' },
  { ratio: 0.5, enabled: true, color: '#089981', width: 1, lineStyle: 'SOLID', label: '1/2' },
  { ratio: 1, enabled: true, color: '#ea580c', width: 1, lineStyle: 'SOLID', label: '1/1' },
  { ratio: 2, enabled: true, color: '#f23645', width: 1, lineStyle: 'SOLID', label: '2/1' },
  { ratio: 3, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '3/1' },
  { ratio: 4, enabled: true, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '4/1' },
  { ratio: 8, enabled: false, color: '#f97316', width: 1, lineStyle: 'SOLID', label: '8/1' },
];

export function normalizeGannFanConfig(cfg?: Partial<GannFanConfig> | null): GannFanConfig {
  return {
    angles: mergeStyledLevels(DEFAULT_GANN_FAN_ANGLES, cfg?.angles),
    useOneColor: typeof cfg?.useOneColor === 'boolean' ? cfg.useOneColor : false,
    oneColor: cfg?.oneColor || DEFAULT_DRAWING_ACCENT_COLOR,
    showBackground: typeof cfg?.showBackground === 'boolean' ? cfg.showBackground : false,
    backgroundOpacity: typeof cfg?.backgroundOpacity === 'number' ? cfg.backgroundOpacity : 0.08,
    showLabels: typeof cfg?.showLabels === 'boolean' ? cfg.showLabels : true,
  };
}

export function normalizeHarmonicPatternConfig(
  cfg?: Partial<HarmonicPatternConfig> | null,
  toolId?: string
): HarmonicPatternConfig {
  const base: HarmonicPatternConfig = {
    labelColor: cfg?.labelColor || '#ffffff',
    fontSize: typeof cfg?.fontSize === 'number' ? cfg.fontSize : toolId === 'head_shoulders' ? 8 : 9,
    bold: Boolean(cfg?.bold),
    italic: Boolean(cfg?.italic),
  };
  if (['xabcd', 'cypher', 'triangle_pattern', 'head_shoulders'].includes(toolId || '')) {
    return {
      ...base,
      showInnerLines: typeof cfg?.showInnerLines === 'boolean' ? cfg.showInnerLines : true,
      innerLineColor: cfg?.innerLineColor || '',
      innerLineWidth: typeof cfg?.innerLineWidth === 'number' ? cfg.innerLineWidth : 1,
      innerLineStyle: cfg?.innerLineStyle ?? 'DASHED',
      innerLineOpacity: typeof cfg?.innerLineOpacity === 'number' ? cfg.innerLineOpacity : 1,
    };
  }
  return base;
}

export function normalizeElliottWaveConfig(
  cfg?: Partial<ElliottWaveConfig> | null
): ElliottWaveConfig {
  return {
    showWave: typeof cfg?.showWave === 'boolean' ? cfg.showWave : true,
    degree: cfg?.degree ?? 'intermediate',
  };
}

export function formatElliottWaveLabel(
  rawLabel: string,
  degree: ElliottWaveDegree
): string {
  const numMapRomanUpper: Record<string, string> = {
    '1': 'I',
    '2': 'II',
    '3': 'III',
    '4': 'IV',
    '5': 'V',
  };
  const numMapRomanLower: Record<string, string> = {
    '1': 'i',
    '2': 'ii',
    '3': 'iii',
    '4': 'iv',
    '5': 'v',
  };
  const key = rawLabel.toUpperCase();
  if (key === '0') return '(0)';
  const isDigit = Boolean(numMapRomanUpper[key]);

  switch (degree) {
    case 'grand_supercycle':
      return `((${isDigit ? numMapRomanUpper[key] : key}))`;
    case 'supercycle':
      return `(${isDigit ? numMapRomanUpper[key] : key})`;
    case 'cycle':
      return isDigit ? numMapRomanUpper[key] : key;
    case 'primary':
      return `[${isDigit ? numMapRomanUpper[key] : key}]`;
    case 'intermediate':
      return `(${isDigit ? key : key})`;
    case 'minor':
      return isDigit ? key : key;
    case 'minute':
      return isDigit ? numMapRomanLower[key] : rawLabel.toLowerCase();
    case 'minuette':
      return `(${isDigit ? numMapRomanLower[key] : rawLabel.toLowerCase()})`;
    case 'subminuette':
      return `((${isDigit ? numMapRomanLower[key] : rawLabel.toLowerCase()}))`;
    case 'micro':
      return `[${isDigit ? numMapRomanLower[key] : rawLabel.toLowerCase()}]`;
    case 'submicro':
      return isDigit ? numMapRomanLower[key] : rawLabel.toLowerCase();
    default:
      return `(${rawLabel})`;
  }
}

export function normalizePositionToolConfig(
  cfg?: Partial<PositionToolConfig> | null
): PositionToolConfig {
  return {
    accountSize: typeof cfg?.accountSize === 'number' && Number.isFinite(cfg.accountSize) ? cfg.accountSize : 1000,
    accountCurrency: cfg?.accountCurrency || 'Bawaan',
    lotSize: typeof cfg?.lotSize === 'number' && Number.isFinite(cfg.lotSize) ? cfg.lotSize : 1,
    riskAmount: typeof cfg?.riskAmount === 'number' && Number.isFinite(cfg.riskAmount) ? cfg.riskAmount : 25,
    riskMode: cfg?.riskMode === 'currency' ? 'currency' : 'percent',
    leverage: typeof cfg?.leverage === 'number' && Number.isFinite(cfg.leverage) ? cfg.leverage : 10000,
    qtyPrecision: cfg?.qtyPrecision || 'Bawaan',
    targetFillColor: cfg?.targetFillColor || '#089981',
    targetFillOpacity: typeof cfg?.targetFillOpacity === 'number' ? cfg.targetFillOpacity : 0.2,
    stopFillColor: cfg?.stopFillColor || '#f23645',
    stopFillOpacity: typeof cfg?.stopFillOpacity === 'number' ? cfg.stopFillOpacity : 0.2,
    textColor: cfg?.textColor || '#ffffff',
    fontSize: typeof cfg?.fontSize === 'number' ? cfg.fontSize : 12,
    alwaysShowStats: Boolean(cfg?.alwaysShowStats),
    compactStats: typeof cfg?.compactStats === 'boolean' ? cfg.compactStats : false,
    statsItems: {
      ...DEFAULT_POSITION_STATS_ITEMS,
      ...(cfg?.statsItems || {}),
    },
  };
}

export function normalizeForecastConfig(cfg?: Partial<ForecastConfig> | null): ForecastConfig {
  return {
    sourceTextColor: cfg?.sourceTextColor || '#ffffff',
    sourceBgColor: cfg?.sourceBgColor || DEFAULT_DRAWING_ACCENT_COLOR,
    sourceBgOpacity: typeof cfg?.sourceBgOpacity === 'number' ? cfg.sourceBgOpacity : 0.9,
    sourceBorderColor: cfg?.sourceBorderColor || DEFAULT_DRAWING_ACCENT_COLOR,
    targetTextColor: cfg?.targetTextColor || '#ffffff',
    targetBgColor: cfg?.targetBgColor || DEFAULT_DRAWING_SECONDARY_COLOR,
    targetBgOpacity: typeof cfg?.targetBgOpacity === 'number' ? cfg.targetBgOpacity : 0.88,
    targetBorderColor: cfg?.targetBorderColor || DEFAULT_DRAWING_SECONDARY_COLOR,
    successTextColor: cfg?.successTextColor || '#ffffff',
    successBgColor: cfg?.successBgColor || DEFAULT_DRAWING_BULL_COLOR,
    successBgOpacity: typeof cfg?.successBgOpacity === 'number' ? cfg.successBgOpacity : 0.88,
    failTextColor: cfg?.failTextColor || '#ffffff',
    failBgColor: cfg?.failBgColor || DEFAULT_DRAWING_BEAR_COLOR,
    failBgOpacity: typeof cfg?.failBgOpacity === 'number' ? cfg.failBgOpacity : 0.88,
  };
}

export function normalizeBarsPatternConfig(cfg?: Partial<BarsPatternConfig> | null): BarsPatternConfig {
  return {
    mode: cfg?.mode || 'line_low',
    mirrored: Boolean(cfg?.mirrored),
    inverted: Boolean(cfg?.inverted),
  };
}

export function normalizeGhostFeedConfig(cfg?: Partial<GhostFeedConfig> | null): GhostFeedConfig {
  return {
    avgHlMinticks: typeof cfg?.avgHlMinticks === 'number' && Number.isFinite(cfg.avgHlMinticks) ? cfg.avgHlMinticks : 5907,
    variance: typeof cfg?.variance === 'number' && Number.isFinite(cfg.variance) ? cfg.variance : 50,
    bullColor: cfg?.bullColor || '#80cbc4',
    bearColor: cfg?.bearColor || '#ef9a9a',
    showBorders: typeof cfg?.showBorders === 'boolean' ? cfg.showBorders : true,
    bullBorderColor: cfg?.bullBorderColor || DEFAULT_DRAWING_BULL_COLOR,
    bearBorderColor: cfg?.bearBorderColor || DEFAULT_DRAWING_BEAR_COLOR,
    showWicks: typeof cfg?.showWicks === 'boolean' ? cfg.showWicks : true,
    wickColor: cfg?.wickColor || DEFAULT_DRAWING_SECONDARY_COLOR,
    transparency: typeof cfg?.transparency === 'number' ? cfg.transparency : 0.5,
  };
}

export function normalizeSectorConfig(cfg?: Partial<SectorConfig> | null): SectorConfig {
  return {
    fill1Color: cfg?.fill1Color || DEFAULT_DRAWING_BULL_COLOR,
    fill1Opacity: typeof cfg?.fill1Opacity === 'number' ? cfg.fill1Opacity : 0.1,
    fill2Color: cfg?.fill2Color || DEFAULT_DRAWING_ACCENT_COLOR,
    fill2Opacity: typeof cfg?.fill2Opacity === 'number' ? cfg.fill2Opacity : 0.1,
  };
}

export function normalizeAnchoredVwapConfig(cfg?: Partial<AnchoredVwapConfig> | null): AnchoredVwapConfig {
  return {
    bandMode: cfg?.bandMode === 'percent' ? 'percent' : 'stdev',
    band1Enabled: typeof cfg?.band1Enabled === 'boolean' ? cfg.band1Enabled : true,
    band1Mult: typeof cfg?.band1Mult === 'number' && Number.isFinite(cfg.band1Mult) ? cfg.band1Mult : 1,
    band2Enabled: Boolean(cfg?.band2Enabled),
    band2Mult: typeof cfg?.band2Mult === 'number' && Number.isFinite(cfg.band2Mult) ? cfg.band2Mult : 2,
    band3Enabled: Boolean(cfg?.band3Enabled),
    band3Mult: typeof cfg?.band3Mult === 'number' && Number.isFinite(cfg.band3Mult) ? cfg.band3Mult : 3,
    source: cfg?.source || 'hlc3',
    vwapColor: cfg?.vwapColor || DEFAULT_DRAWING_ACCENT_COLOR,
    vwapWidth: typeof cfg?.vwapWidth === 'number' ? cfg.vwapWidth : 1,
    vwapLineStyle: cfg?.vwapLineStyle || 'SOLID',
    lowerBand1Enabled: typeof cfg?.lowerBand1Enabled === 'boolean' ? cfg.lowerBand1Enabled : true,
    lowerBand1Color: cfg?.lowerBand1Color || DEFAULT_DRAWING_SECONDARY_COLOR,
    lowerBand1Width: typeof cfg?.lowerBand1Width === 'number' ? cfg.lowerBand1Width : 1,
    lowerBand1Style: cfg?.lowerBand1Style || 'DASHED',
    upperBand1Enabled: typeof cfg?.upperBand1Enabled === 'boolean' ? cfg.upperBand1Enabled : true,
    upperBand1Color: cfg?.upperBand1Color || DEFAULT_DRAWING_SECONDARY_COLOR,
    upperBand1Width: typeof cfg?.upperBand1Width === 'number' ? cfg.upperBand1Width : 1,
    upperBand1Style: cfg?.upperBand1Style || 'DASHED',
    bg1Enabled: typeof cfg?.bg1Enabled === 'boolean' ? cfg.bg1Enabled : true,
    bg1Color: cfg?.bg1Color || DEFAULT_DRAWING_ACCENT_COLOR,
    bg1Opacity: typeof cfg?.bg1Opacity === 'number' ? cfg.bg1Opacity : 0.05,
    lowerBand2Enabled: typeof cfg?.lowerBand2Enabled === 'boolean' ? cfg.lowerBand2Enabled : true,
    lowerBand2Color: cfg?.lowerBand2Color || '#fb923c',
    lowerBand2Width: typeof cfg?.lowerBand2Width === 'number' ? cfg.lowerBand2Width : 1,
    lowerBand2Style: cfg?.lowerBand2Style || 'DOTTED',
    upperBand2Enabled: typeof cfg?.upperBand2Enabled === 'boolean' ? cfg.upperBand2Enabled : true,
    upperBand2Color: cfg?.upperBand2Color || '#fb923c',
    upperBand2Width: typeof cfg?.upperBand2Width === 'number' ? cfg.upperBand2Width : 1,
    upperBand2Style: cfg?.upperBand2Style || 'DOTTED',
    lowerBand3Enabled: typeof cfg?.lowerBand3Enabled === 'boolean' ? cfg.lowerBand3Enabled : true,
    lowerBand3Color: cfg?.lowerBand3Color || DEFAULT_DRAWING_BULL_COLOR,
    lowerBand3Width: typeof cfg?.lowerBand3Width === 'number' ? cfg.lowerBand3Width : 1,
    lowerBand3Style: cfg?.lowerBand3Style || 'DOTTED',
    upperBand3Enabled: typeof cfg?.upperBand3Enabled === 'boolean' ? cfg.upperBand3Enabled : true,
    upperBand3Color: cfg?.upperBand3Color || DEFAULT_DRAWING_BULL_COLOR,
    upperBand3Width: typeof cfg?.upperBand3Width === 'number' ? cfg.upperBand3Width : 1,
    upperBand3Style: cfg?.upperBand3Style || 'DOTTED',
    showPriceLabels: typeof cfg?.showPriceLabels === 'boolean' ? cfg.showPriceLabels : true,
  };
}

export function normalizeVolumeProfileConfig(
  cfg?: Partial<VolumeProfileConfig> | null,
  toolId?: string
): VolumeProfileConfig {
  const isAvp = toolId === 'anchored_vp';
  return {
    rowLayout: cfg?.rowLayout === 'ticks' ? 'ticks' : 'rows',
    rowSize: typeof cfg?.rowSize === 'number' && Number.isFinite(cfg.rowSize) ? cfg.rowSize : 24,
    volumeType: cfg?.volumeType || 'up_down',
    valueAreaPercent: typeof cfg?.valueAreaPercent === 'number' && Number.isFinite(cfg.valueAreaPercent) ? cfg.valueAreaPercent : 70,
    extendRight: Boolean(cfg?.extendRight),
    showProfile: typeof cfg?.showProfile === 'boolean' ? cfg.showProfile : true,
    showValues: typeof cfg?.showValues === 'boolean' ? cfg.showValues : false,
    valuesColor: cfg?.valuesColor || DEFAULT_DRAWING_ACCENT_COLOR,
    widthPercent:
      typeof cfg?.widthPercent === 'number' && Number.isFinite(cfg.widthPercent)
        ? cfg.widthPercent
        : isAvp
          ? 26
          : 46,
    placement: cfg?.placement || (isAvp ? 'right' : 'left'),
    upVolumeColor: cfg?.upVolumeColor || DEFAULT_DRAWING_BULL_COLOR,
    upVolumeOpacity: typeof cfg?.upVolumeOpacity === 'number' ? cfg.upVolumeOpacity : (isAvp ? 0.35 : 0.42),
    downVolumeColor: cfg?.downVolumeColor || DEFAULT_DRAWING_BEAR_COLOR,
    downVolumeOpacity: typeof cfg?.downVolumeOpacity === 'number' ? cfg.downVolumeOpacity : (isAvp ? 0.35 : 0.42),
    vaUpColor: cfg?.vaUpColor || DEFAULT_DRAWING_BULL_COLOR,
    vaUpOpacity: typeof cfg?.vaUpOpacity === 'number' ? cfg.vaUpOpacity : (isAvp ? 0.6 : 0.42),
    vaDownColor: cfg?.vaDownColor || DEFAULT_DRAWING_BEAR_COLOR,
    vaDownOpacity: typeof cfg?.vaDownOpacity === 'number' ? cfg.vaDownOpacity : (isAvp ? 0.6 : 0.42),
    showVah: typeof cfg?.showVah === 'boolean' ? cfg.showVah : isAvp,
    vahColor: cfg?.vahColor || DEFAULT_DRAWING_BULL_COLOR,
    vahWidth: typeof cfg?.vahWidth === 'number' ? cfg.vahWidth : 1,
    vahStyle: cfg?.vahStyle || 'DASHED',
    showVal: typeof cfg?.showVal === 'boolean' ? cfg.showVal : isAvp,
    valColor: cfg?.valColor || DEFAULT_DRAWING_BEAR_COLOR,
    valWidth: typeof cfg?.valWidth === 'number' ? cfg.valWidth : 1,
    valStyle: cfg?.valStyle || 'DASHED',
    showPoc: typeof cfg?.showPoc === 'boolean' ? cfg.showPoc : true,
    pocColor: cfg?.pocColor || DEFAULT_DRAWING_ACCENT_COLOR,
    pocWidth: typeof cfg?.pocWidth === 'number' ? cfg.pocWidth : (isAvp ? 1 : 2.1),
    pocStyle: cfg?.pocStyle || 'SOLID',
    showDevPoc: typeof cfg?.showDevPoc === 'boolean' ? cfg.showDevPoc : false,
    devPocColor: cfg?.devPocColor || DEFAULT_DRAWING_ACCENT_COLOR,
    devPocWidth: typeof cfg?.devPocWidth === 'number' ? cfg.devPocWidth : 1,
    devPocStyle: cfg?.devPocStyle || 'SOLID',
    showDevVa: typeof cfg?.showDevVa === 'boolean' ? cfg.showDevVa : false,
    devVaColor: cfg?.devVaColor || DEFAULT_DRAWING_SECONDARY_COLOR,
    devVaWidth: typeof cfg?.devVaWidth === 'number' ? cfg.devVaWidth : 1,
    devVaStyle: cfg?.devVaStyle || 'SOLID',
    histogramBoxColor: cfg?.histogramBoxColor || DEFAULT_DRAWING_ACCENT_COLOR,
    histogramBoxOpacity:
      typeof cfg?.histogramBoxOpacity === 'number' ? cfg.histogramBoxOpacity : (isAvp ? 0.05 : 0.075),
    showPriceScaleLabel: typeof cfg?.showPriceScaleLabel === 'boolean' ? cfg.showPriceScaleLabel : true,
  };
}

export function normalizeRangeToolConfig(cfg?: Partial<RangeToolConfig> | null): RangeToolConfig {
  return {
    showBorder: Boolean(cfg?.showBorder),
    borderColor: cfg?.borderColor || DEFAULT_DRAWING_ACCENT_COLOR,
    borderWidth: typeof cfg?.borderWidth === 'number' ? cfg.borderWidth : 1,
    borderLineStyle: cfg?.borderLineStyle || 'SOLID',
    labelBgEnabled: typeof cfg?.labelBgEnabled === 'boolean' ? cfg.labelBgEnabled : true,
    labelBgColor: cfg?.labelBgColor || DEFAULT_DRAWING_ACCENT_COLOR,
    labelBgOpacity: typeof cfg?.labelBgOpacity === 'number' ? cfg.labelBgOpacity : 0.9,
  };
}

export function normalizeAnnotationConfig(
  cfg?: Partial<AnnotationConfig> | null,
  toolId?: string
): AnnotationConfig {
  const id = toolId || '';
  const isNote = id === 'note';
  const isPriceNote = id === 'price_note';
  const isPriceLabel = id === 'price_label';
  const isCallout = id === 'callout';
  const isComment = id === 'comment';
  const isTable = id === 'table';
  const isSignpost = id === 'signpost';

  const defaultRows = typeof cfg?.tableRows === 'number' && cfg.tableRows >= 1 && cfg.tableRows <= 8 ? Math.round(cfg.tableRows) : 3;
  const defaultCols = typeof cfg?.tableCols === 'number' && cfg.tableCols >= 1 && cfg.tableCols <= 6 ? Math.round(cfg.tableCols) : 2;
  const totalCells = defaultRows * defaultCols;
  const rawCells = Array.isArray(cfg?.tableCells) ? cfg.tableCells.slice(0, totalCells) : [];
  while (rawCells.length < totalCells) rawCells.push('');

  return {
    textBgEnabled:
      typeof cfg?.textBgEnabled === 'boolean'
        ? cfg.textBgEnabled
        : isNote || isPriceNote || isPriceLabel || isCallout || isComment || isTable || isSignpost,
    textBgColor:
      cfg?.textBgColor ||
      (isCallout || isTable || isNote
        ? '#ffffff'
        : isPriceLabel || isPriceNote || isComment || isSignpost
          ? DEFAULT_DRAWING_ACCENT_COLOR
          : '#ffffff'),
    textBgOpacity:
      typeof cfg?.textBgOpacity === 'number'
        ? cfg.textBgOpacity
        : isNote || isTable || isCallout
          ? 0.94
          : isPriceLabel || isPriceNote || isComment || isSignpost
            ? 0.92
            : 0.14,
    textBorderEnabled:
      typeof cfg?.textBorderEnabled === 'boolean'
        ? cfg.textBorderEnabled
        : isCallout || isComment || isPriceLabel || isPriceNote || isTable || isNote,
    textBorderColor:
      cfg?.textBorderColor ||
      (isPriceLabel || isPriceNote || isComment || isSignpost
        ? DEFAULT_DRAWING_ACCENT_COLOR
        : '#e0e3eb'),
    textBorderWidth: typeof cfg?.textBorderWidth === 'number' ? cfg.textBorderWidth : 1,
    textBorderStyle: cfg?.textBorderStyle || 'SOLID',
    textWrap: Boolean(cfg?.textWrap),
    lineColor:
      cfg?.lineColor || DEFAULT_DRAWING_ACCENT_COLOR,
    pinEmoji: Boolean(cfg?.pinEmoji),
    emoji: cfg?.emoji || '🙂',
    tableRows: defaultRows,
    tableCols: defaultCols,
    tableCells: rawCells,
    tableAlign: cfg?.tableAlign === 'center' || cfg?.tableAlign === 'right' ? cfg.tableAlign : 'left',
    imageDataUrl: cfg?.imageDataUrl || undefined,
    imageName: cfg?.imageName || undefined,
    imageOpacity: typeof cfg?.imageOpacity === 'number' ? Math.max(0, Math.min(1, cfg.imageOpacity)) : 1,
    imageWidthPx: typeof cfg?.imageWidthPx === 'number' && cfg.imageWidthPx >= 40 ? cfg.imageWidthPx : 180,
    imageNaturalWidth: typeof cfg?.imageNaturalWidth === 'number' && cfg.imageNaturalWidth > 0 ? cfg.imageNaturalWidth : undefined,
    imageNaturalHeight: typeof cfg?.imageNaturalHeight === 'number' && cfg.imageNaturalHeight > 0 ? cfg.imageNaturalHeight : undefined,
  };
}

export function getDrawingTemplateScopeKey(
  toolId?: string,
  baseType?: PenBaseDrawType
): string {
  const cleanId = toolId?.trim();
  if (cleanId) return cleanId;
  switch (baseType) {
    case 'horizontal':
      return 'horizontal';
    case 'line':
      return 'trendline';
    case 'arrow':
      return 'arrow';
    case 'box':
      return 'rectangle';
    case 'fib':
      return 'fib_retracement';
    case 'free':
      return 'brush';
    default:
      return 'trendline';
  }
}

export interface DrawingTemplateStyle {
  color: string;
  width: number;
  lineStyle?: PenLineStyle;
  lineOpacity?: number;
  showBorder?: boolean;
  fillColor?: string;
  fillOpacity?: number;
  fillEnabled?: boolean;
  extendLeft?: boolean;
  extendRight?: boolean;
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
  showLabel?: boolean;
  labelText?: string;
  statsMode?: 'hidden' | 'show' | 'selected';
  statsItems?: DrawingStatsItemsConfig;
  statsPosition?: 'left' | 'center' | 'right' | 'top' | 'bottom';
  alwaysShowStats?: boolean;
  textColor?: string;
  fontSize?: number;
  textBold?: boolean;
  textItalic?: boolean;
  textVAlign?: 'top' | 'middle' | 'bottom';
  textHAlign?: 'left' | 'center' | 'right';
  angleSnap?: boolean;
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
  visibility?: DrawingVisibilityConfig;
}

const AD_HOC_TEXT_ENTRY_TOOLS = new Set([
  'text',
  'anchored_text',
  'note',
  'callout',
  'comment',
  'table',
  'price_note',
  'pin',
  'flag',
  'signpost',
]);

export interface DrawingTemplateItem {
  id: string;
  name: string;
  toolScope: string;
  toolId?: string;
  baseType?: PenBaseDrawType;
  style: DrawingTemplateStyle;
  createdAt: number;
}

const DRAWING_TEMPLATES_STORAGE_KEY = 'masterfx_drawing_templates_v1';
const DRAWING_LAST_STYLES_STORAGE_KEY = 'masterfx_drawing_last_styles_v2';

function normalizeVisibilityConfig(vis?: DrawingVisibilityConfig | null): DrawingVisibilityConfig {
  const merged = { ...DEFAULT_DRAWING_VISIBILITY, ...(vis || {}) };
  return {
    ticks: Boolean(merged.ticks),
    seconds: Boolean(merged.seconds),
    secondsMin: merged.secondsMin,
    secondsMax: merged.secondsMax,
    minutes: Boolean(merged.minutes),
    minutesMin: merged.minutesMin,
    minutesMax: merged.minutesMax,
    hours: Boolean(merged.hours),
    hoursMin: merged.hoursMin,
    hoursMax: merged.hoursMax,
    days: Boolean(merged.days),
    daysMin: merged.daysMin,
    daysMax: merged.daysMax,
    weeks: Boolean(merged.weeks),
    weeksMin: merged.weeksMin,
    weeksMax: merged.weeksMax,
    months: Boolean(merged.months),
    monthsMin: merged.monthsMin,
    monthsMax: merged.monthsMax,
    ranges: Boolean(merged.ranges),
  };
}

export function extractStyleFromStroke(stroke: EnginePenStroke): DrawingTemplateStyle {
  const spec = getToolPointSpec(stroke.toolId, stroke.type);
  const def = resetStrokeStyleToDefault(stroke);
  const supportsSnap = supportsAngleSnap(stroke.toolId, stroke.type);
  const supportsFillOpacity =
    spec.supportsFill || stroke.toolId === 'highlighter' || stroke.toolId === 'brush';

  const resolvedRightArrow = spec.supportsArrow
    ? typeof stroke.rightArrow === 'boolean'
      ? stroke.rightArrow
      : typeof stroke.arrowHead === 'boolean'
        ? stroke.arrowHead
        : def.rightArrow
    : undefined;
  const resolvedArrowHead = spec.supportsArrow
    ? typeof stroke.arrowHead === 'boolean'
      ? stroke.arrowHead
      : def.arrowHead
    : undefined;

  return {
    color: stroke.color || def.color,
    width: typeof stroke.width === 'number' ? stroke.width : def.width,
    lineStyle: spec.supportsLineStyle ? (stroke.lineStyle ?? def.lineStyle) : undefined,
    lineOpacity: typeof stroke.lineOpacity === 'number' ? stroke.lineOpacity : def.lineOpacity,
    showBorder: typeof stroke.showBorder === 'boolean' ? stroke.showBorder : def.showBorder,
    fillColor: spec.supportsFill ? (stroke.fillColor || undefined) : undefined,
    fillOpacity: supportsFillOpacity
      ? typeof stroke.fillOpacity === 'number'
        ? stroke.fillOpacity
        : def.fillOpacity
      : undefined,
    fillEnabled: supportsFillOpacity
      ? typeof stroke.fillEnabled === 'boolean'
        ? stroke.fillEnabled
        : (typeof stroke.fillOpacity === 'number' ? stroke.fillOpacity > 0 : true)
      : undefined,
    extendLeft: spec.supportsExtend
      ? typeof stroke.extendLeft === 'boolean'
        ? stroke.extendLeft
        : def.extendLeft
      : undefined,
    extendRight: spec.supportsExtend
      ? typeof stroke.extendRight === 'boolean'
        ? stroke.extendRight
        : def.extendRight
      : undefined,
    arrowHead: resolvedArrowHead,
    leftArrow: spec.supportsArrow ? Boolean(stroke.leftArrow) : undefined,
    rightArrow: resolvedRightArrow,
    showMidpoint:
      stroke.toolId === 'rectangle' ||
      stroke.toolId === 'rotated_rectangle' ||
      (!stroke.toolId && stroke.type === 'box')
        ? Boolean(stroke.showMidpoint)
        : undefined,
    midlineColor:
      stroke.toolId === 'rectangle' ||
      stroke.toolId === 'rotated_rectangle' ||
      (!stroke.toolId && stroke.type === 'box')
        ? stroke.midlineColor || undefined
        : undefined,
    midlineOpacity:
      stroke.toolId === 'rectangle' ||
      stroke.toolId === 'rotated_rectangle' ||
      (!stroke.toolId && stroke.type === 'box')
        ? typeof stroke.midlineOpacity === 'number'
          ? stroke.midlineOpacity
          : 1
        : undefined,
    midlineWidth:
      stroke.toolId === 'rectangle' ||
      stroke.toolId === 'rotated_rectangle' ||
      (!stroke.toolId && stroke.type === 'box')
        ? typeof stroke.midlineWidth === 'number'
          ? stroke.midlineWidth
          : 1
        : undefined,
    midlineStyle:
      stroke.toolId === 'rectangle' ||
      stroke.toolId === 'rotated_rectangle' ||
      (!stroke.toolId && stroke.type === 'box')
        ? stroke.midlineStyle ?? 'DASHED'
        : undefined,
    showPriceLabels:
      stroke.toolId === 'long_position' || stroke.toolId === 'short_position'
        ? stroke.showPriceLabels !== false
        : Boolean(stroke.showPriceLabels),
    priceLabelColor: stroke.priceLabelColor || undefined,
    priceLabelFontSize: typeof stroke.priceLabelFontSize === 'number' ? stroke.priceLabelFontSize : 9.5,
    priceLabelBold: Boolean(stroke.priceLabelBold),
    priceLabelItalic: Boolean(stroke.priceLabelItalic),
    showLabel: stroke.showLabel !== false,
    labelText:
      spec.supportsText && !AD_HOC_TEXT_ENTRY_TOOLS.has(stroke.toolId || '')
        ? typeof stroke.labelText === 'string' && stroke.labelText.trim().length > 0
          ? stroke.labelText
          : undefined
        : undefined,
    statsMode: spec.supportsLabelStats ? (stroke.statsMode ?? def.statsMode) : undefined,
    statsItems: spec.supportsLabelStats
      ? resolveStrokeStatsItems(stroke)
      : undefined,
    statsPosition: spec.supportsLabelStats ? (stroke.statsPosition ?? def.statsPosition) : undefined,
    alwaysShowStats: spec.supportsLabelStats
      ? typeof stroke.alwaysShowStats === 'boolean'
        ? stroke.alwaysShowStats
        : def.alwaysShowStats
      : undefined,
    textColor: stroke.textColor || undefined,
    fontSize: typeof stroke.fontSize === 'number' ? stroke.fontSize : def.fontSize,
    textBold: Boolean(stroke.textBold),
    textItalic: Boolean(stroke.textItalic),
    textVAlign: stroke.textVAlign ?? def.textVAlign,
    textHAlign: stroke.textHAlign ?? def.textHAlign,
    angleSnap: supportsSnap ? Boolean(stroke.angleSnap) : undefined,
    fibConfig:
      ['fib_retracement', 'fib_extension', 'fib_channel'].includes(stroke.toolId || '') ||
      (spec.supportsFib && !['fib_timezone', 'fib_trend_time', 'fib_speed_fan', 'fib_circles', 'fib_arcs', 'fib_wedge', 'fib_spiral', 'pitchfan'].includes(stroke.toolId || ''))
        ? normalizeFibConfig(
            stroke.fibConfig ? JSON.parse(JSON.stringify(stroke.fibConfig)) : DEFAULT_ENGINE_FIB_CONFIG
          )
        : undefined,
    fibTimeConfig:
      stroke.toolId === 'fib_timezone' || stroke.toolId === 'fib_trend_time'
        ? normalizeFibTimeConfig(stroke.fibTimeConfig, stroke.toolId)
        : undefined,
    fibSpeedFanConfig:
      stroke.toolId === 'fib_speed_fan'
        ? normalizeFibSpeedFanConfig(stroke.fibSpeedFanConfig)
        : undefined,
    fibGeoShapeConfig:
      stroke.toolId === 'fib_circles' ||
      stroke.toolId === 'fib_arcs' ||
      stroke.toolId === 'fib_wedge'
        ? normalizeFibGeoShapeConfig(stroke.fibGeoShapeConfig, stroke.toolId)
        : undefined,
    fibSpiralConfig:
      stroke.toolId === 'fib_spiral'
        ? normalizeFibSpiralConfig(stroke.fibSpiralConfig)
        : undefined,
    gannBoxConfig:
      stroke.toolId === 'gann_box'
        ? normalizeGannBoxConfig(stroke.gannBoxConfig)
        : undefined,
    gannSquareConfig:
      stroke.toolId === 'gann_square' || stroke.toolId === 'gann_square_fixed'
        ? normalizeGannSquareConfig(stroke.gannSquareConfig)
        : undefined,
    gannFanConfig:
      stroke.toolId === 'gann_fan'
        ? normalizeGannFanConfig(stroke.gannFanConfig)
        : undefined,
    patternConfig: ['xabcd', 'cypher', 'head_shoulders', 'abcd', 'triangle_pattern', 'three_drives'].includes(stroke.toolId || '')
      ? normalizeHarmonicPatternConfig(stroke.patternConfig, stroke.toolId)
      : undefined,
    elliottConfig: (stroke.toolId || '').startsWith('elliott_')
      ? normalizeElliottWaveConfig(stroke.elliottConfig)
      : undefined,
    positionConfig: stroke.toolId === 'long_position' || stroke.toolId === 'short_position'
      ? normalizePositionToolConfig(stroke.positionConfig)
      : undefined,
    forecastConfig: stroke.toolId === 'forecast'
      ? normalizeForecastConfig(stroke.forecastConfig)
      : undefined,
    barsPatternConfig: stroke.toolId === 'bars_pattern'
      ? normalizeBarsPatternConfig(stroke.barsPatternConfig)
      : undefined,
    ghostFeedConfig: stroke.toolId === 'ghost_feed'
      ? normalizeGhostFeedConfig(stroke.ghostFeedConfig)
      : undefined,
    sectorConfig: stroke.toolId === 'projection'
      ? normalizeSectorConfig(stroke.sectorConfig)
      : undefined,
    anchoredVwapConfig: stroke.toolId === 'anchored_vwap'
      ? normalizeAnchoredVwapConfig(stroke.anchoredVwapConfig)
      : undefined,
    volumeProfileConfig: stroke.toolId === 'fixed_range_vp' || stroke.toolId === 'anchored_vp'
      ? normalizeVolumeProfileConfig(stroke.volumeProfileConfig, stroke.toolId)
      : undefined,
    rangeConfig: ['price_range', 'date_range', 'date_price_range'].includes(stroke.toolId || '')
      ? normalizeRangeToolConfig(stroke.rangeConfig)
      : undefined,
    annotationConfig: ANNOTATION_TOOL_IDS.has(stroke.toolId || '')
      ? normalizeAnnotationConfig(stroke.annotationConfig, stroke.toolId)
      : undefined,
    channelConfig:
      stroke.toolId === 'parallel_channel'
        ? normalizeChannelConfig(stroke.channelConfig)
        : undefined,
    regressionConfig:
      stroke.toolId === 'regression_trend'
        ? normalizeRegressionConfig(stroke.regressionConfig)
        : undefined,
    pitchforkConfig: [
      'pitchfork',
      'schiff_pitchfork',
      'modified_schiff_pitchfork',
      'inside_pitchfork',
      'pitchfan',
    ].includes(stroke.toolId || '')
      ? normalizePitchforkConfig(stroke.pitchforkConfig, stroke.toolId)
      : undefined,
    visibility: normalizeVisibilityConfig(stroke.visibility),
  };
}

export function applyStyleToStroke(
  stroke: EnginePenStroke,
  st: DrawingTemplateStyle
): EnginePenStroke {
  const spec = getToolPointSpec(stroke.toolId, stroke.type);
  const supportsSnap = supportsAngleSnap(stroke.toolId, stroke.type);
  const supportsFillOpacity =
    spec.supportsFill || stroke.toolId === 'highlighter' || stroke.toolId === 'brush';

  return {
    ...stroke,
    color: st.color ?? stroke.color,
    width: typeof st.width === 'number' ? st.width : stroke.width,
    lineStyle: spec.supportsLineStyle ? (st.lineStyle ?? stroke.lineStyle) : stroke.lineStyle,
    lineOpacity: typeof st.lineOpacity === 'number' ? st.lineOpacity : stroke.lineOpacity,
    showBorder: typeof st.showBorder === 'boolean' ? st.showBorder : stroke.showBorder,
    fillColor: spec.supportsFill ? st.fillColor : stroke.fillColor,
    fillOpacity: supportsFillOpacity
      ? typeof st.fillOpacity === 'number'
        ? st.fillOpacity
        : stroke.fillOpacity
      : stroke.fillOpacity,
    fillEnabled: supportsFillOpacity
      ? typeof st.fillEnabled === 'boolean'
        ? st.fillEnabled
        : stroke.fillEnabled
      : stroke.fillEnabled,
    extendLeft: spec.supportsExtend ? (st.extendLeft ?? stroke.extendLeft) : stroke.extendLeft,
    extendRight: spec.supportsExtend ? (st.extendRight ?? stroke.extendRight) : stroke.extendRight,
    arrowHead: spec.supportsArrow ? (st.arrowHead ?? stroke.arrowHead) : stroke.arrowHead,
    leftArrow: spec.supportsArrow ? (st.leftArrow ?? stroke.leftArrow) : stroke.leftArrow,
    rightArrow: spec.supportsArrow ? (st.rightArrow ?? stroke.rightArrow) : stroke.rightArrow,
    showMidpoint:
      stroke.toolId === 'rectangle' ||
      stroke.toolId === 'rotated_rectangle' ||
      (!stroke.toolId && stroke.type === 'box')
        ? typeof st.showMidpoint === 'boolean'
          ? st.showMidpoint
          : stroke.showMidpoint
        : false,
    midlineColor:
      stroke.toolId === 'rectangle' ||
      stroke.toolId === 'rotated_rectangle' ||
      (!stroke.toolId && stroke.type === 'box')
        ? st.midlineColor ?? stroke.midlineColor
        : undefined,
    midlineOpacity:
      stroke.toolId === 'rectangle' ||
      stroke.toolId === 'rotated_rectangle' ||
      (!stroke.toolId && stroke.type === 'box')
        ? typeof st.midlineOpacity === 'number'
          ? st.midlineOpacity
          : stroke.midlineOpacity
        : stroke.midlineOpacity,
    midlineWidth:
      stroke.toolId === 'rectangle' ||
      stroke.toolId === 'rotated_rectangle' ||
      (!stroke.toolId && stroke.type === 'box')
        ? typeof st.midlineWidth === 'number'
          ? st.midlineWidth
          : stroke.midlineWidth
        : stroke.midlineWidth,
    midlineStyle:
      stroke.toolId === 'rectangle' ||
      stroke.toolId === 'rotated_rectangle' ||
      (!stroke.toolId && stroke.type === 'box')
        ? st.midlineStyle ?? stroke.midlineStyle
        : stroke.midlineStyle,
    showPriceLabels: typeof st.showPriceLabels === 'boolean' ? st.showPriceLabels : stroke.showPriceLabels,
    priceLabelColor: st.priceLabelColor ?? stroke.priceLabelColor,
    priceLabelFontSize:
      typeof st.priceLabelFontSize === 'number' ? st.priceLabelFontSize : stroke.priceLabelFontSize,
    priceLabelBold:
      typeof st.priceLabelBold === 'boolean' ? st.priceLabelBold : stroke.priceLabelBold,
    priceLabelItalic:
      typeof st.priceLabelItalic === 'boolean' ? st.priceLabelItalic : stroke.priceLabelItalic,
    showLabel: typeof st.showLabel === 'boolean' ? st.showLabel : stroke.showLabel,
    labelText:
      spec.supportsText && !AD_HOC_TEXT_ENTRY_TOOLS.has(stroke.toolId || '')
        ? 'labelText' in st
          ? st.labelText
          : stroke.labelText
        : stroke.labelText,
    statsMode: spec.supportsLabelStats ? (st.statsMode ?? stroke.statsMode) : stroke.statsMode,
    statsItems: spec.supportsLabelStats
      ? st.statsItems
        ? { ...DEFAULT_STATS_ITEMS_OFF, ...st.statsItems }
        : stroke.statsItems
      : stroke.statsItems,
    statsPosition: spec.supportsLabelStats
      ? (st.statsPosition ?? stroke.statsPosition)
      : stroke.statsPosition,
    alwaysShowStats: spec.supportsLabelStats
      ? (st.alwaysShowStats ?? stroke.alwaysShowStats)
      : stroke.alwaysShowStats,
    textColor: st.textColor,
    fontSize: typeof st.fontSize === 'number' ? st.fontSize : stroke.fontSize,
    textBold: typeof st.textBold === 'boolean' ? st.textBold : stroke.textBold,
    textItalic: typeof st.textItalic === 'boolean' ? st.textItalic : stroke.textItalic,
    textVAlign: st.textVAlign ?? stroke.textVAlign,
    textHAlign: st.textHAlign ?? stroke.textHAlign,
    angleSnap: supportsSnap ? (st.angleSnap ?? stroke.angleSnap) : stroke.angleSnap,
    fibConfig:
      spec.supportsFib && st.fibConfig
        ? normalizeFibConfig(JSON.parse(JSON.stringify(st.fibConfig)))
        : stroke.fibConfig,
    fibTimeConfig:
      (stroke.toolId === 'fib_timezone' || stroke.toolId === 'fib_trend_time') && st.fibTimeConfig
        ? normalizeFibTimeConfig(JSON.parse(JSON.stringify(st.fibTimeConfig)), stroke.toolId)
        : stroke.fibTimeConfig,
    fibSpeedFanConfig:
      stroke.toolId === 'fib_speed_fan' && st.fibSpeedFanConfig
        ? normalizeFibSpeedFanConfig(JSON.parse(JSON.stringify(st.fibSpeedFanConfig)))
        : stroke.fibSpeedFanConfig,
    fibGeoShapeConfig:
      (stroke.toolId === 'fib_circles' ||
        stroke.toolId === 'fib_arcs' ||
        stroke.toolId === 'fib_wedge') &&
      st.fibGeoShapeConfig
        ? normalizeFibGeoShapeConfig(
            JSON.parse(JSON.stringify(st.fibGeoShapeConfig)),
            stroke.toolId
          )
        : stroke.fibGeoShapeConfig,
    fibSpiralConfig:
      stroke.toolId === 'fib_spiral' && st.fibSpiralConfig
        ? normalizeFibSpiralConfig(JSON.parse(JSON.stringify(st.fibSpiralConfig)))
        : stroke.fibSpiralConfig,
    gannBoxConfig:
      stroke.toolId === 'gann_box' && st.gannBoxConfig
        ? normalizeGannBoxConfig(JSON.parse(JSON.stringify(st.gannBoxConfig)))
        : stroke.gannBoxConfig,
    gannSquareConfig:
      (stroke.toolId === 'gann_square' || stroke.toolId === 'gann_square_fixed') &&
      st.gannSquareConfig
        ? normalizeGannSquareConfig(JSON.parse(JSON.stringify(st.gannSquareConfig)))
        : stroke.gannSquareConfig,
    gannFanConfig:
      stroke.toolId === 'gann_fan' && st.gannFanConfig
        ? normalizeGannFanConfig(JSON.parse(JSON.stringify(st.gannFanConfig)))
        : stroke.gannFanConfig,
    patternConfig:
      ['xabcd', 'cypher', 'head_shoulders', 'abcd', 'triangle_pattern', 'three_drives'].includes(stroke.toolId || '') &&
      st.patternConfig
        ? normalizeHarmonicPatternConfig(JSON.parse(JSON.stringify(st.patternConfig)), stroke.toolId)
        : stroke.patternConfig,
    elliottConfig:
      (stroke.toolId || '').startsWith('elliott_') && st.elliottConfig
        ? normalizeElliottWaveConfig(JSON.parse(JSON.stringify(st.elliottConfig)))
        : stroke.elliottConfig,
    positionConfig:
      (stroke.toolId === 'long_position' || stroke.toolId === 'short_position') && st.positionConfig
        ? normalizePositionToolConfig(JSON.parse(JSON.stringify(st.positionConfig)))
        : stroke.positionConfig,
    forecastConfig:
      stroke.toolId === 'forecast' && st.forecastConfig
        ? normalizeForecastConfig(JSON.parse(JSON.stringify(st.forecastConfig)))
        : stroke.forecastConfig,
    barsPatternConfig:
      stroke.toolId === 'bars_pattern' && st.barsPatternConfig
        ? normalizeBarsPatternConfig(JSON.parse(JSON.stringify(st.barsPatternConfig)))
        : stroke.barsPatternConfig,
    ghostFeedConfig:
      stroke.toolId === 'ghost_feed' && st.ghostFeedConfig
        ? normalizeGhostFeedConfig(JSON.parse(JSON.stringify(st.ghostFeedConfig)))
        : stroke.ghostFeedConfig,
    sectorConfig:
      stroke.toolId === 'projection' && st.sectorConfig
        ? normalizeSectorConfig(JSON.parse(JSON.stringify(st.sectorConfig)))
        : stroke.sectorConfig,
    anchoredVwapConfig:
      stroke.toolId === 'anchored_vwap' && st.anchoredVwapConfig
        ? normalizeAnchoredVwapConfig(JSON.parse(JSON.stringify(st.anchoredVwapConfig)))
        : stroke.anchoredVwapConfig,
    volumeProfileConfig:
      (stroke.toolId === 'fixed_range_vp' || stroke.toolId === 'anchored_vp') && st.volumeProfileConfig
        ? normalizeVolumeProfileConfig(JSON.parse(JSON.stringify(st.volumeProfileConfig)), stroke.toolId)
        : stroke.volumeProfileConfig,
    rangeConfig:
      ['price_range', 'date_range', 'date_price_range'].includes(stroke.toolId || '') && st.rangeConfig
        ? normalizeRangeToolConfig(JSON.parse(JSON.stringify(st.rangeConfig)))
        : stroke.rangeConfig,
    annotationConfig:
      ANNOTATION_TOOL_IDS.has(stroke.toolId || '') && st.annotationConfig
        ? normalizeAnnotationConfig(JSON.parse(JSON.stringify(st.annotationConfig)), stroke.toolId)
        : stroke.annotationConfig,
    channelConfig:
      stroke.toolId === 'parallel_channel' && st.channelConfig
        ? normalizeChannelConfig(JSON.parse(JSON.stringify(st.channelConfig)))
        : stroke.channelConfig,
    regressionConfig:
      stroke.toolId === 'regression_trend' && st.regressionConfig
        ? normalizeRegressionConfig(JSON.parse(JSON.stringify(st.regressionConfig)))
        : stroke.regressionConfig,
    pitchforkConfig:
      ['pitchfork', 'schiff_pitchfork', 'modified_schiff_pitchfork', 'inside_pitchfork', 'pitchfan'].includes(
        stroke.toolId || ''
      ) && st.pitchforkConfig
        ? normalizePitchforkConfig(
            JSON.parse(JSON.stringify(st.pitchforkConfig)),
            stroke.toolId
          )
        : stroke.pitchforkConfig,
    visibility: st.visibility
      ? normalizeVisibilityConfig(st.visibility)
      : stroke.visibility,
  };
}

function readAllLastToolStyles(): Record<string, DrawingTemplateStyle> {
  try {
    const raw = localStorage.getItem(DRAWING_LAST_STYLES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function writeAllLastToolStyles(map: Record<string, DrawingTemplateStyle>): void {
  try {
    localStorage.setItem(DRAWING_LAST_STYLES_STORAGE_KEY, JSON.stringify(map));
  } catch {}
}

export function loadLastToolStyle(
  toolId?: string,
  baseType?: PenBaseDrawType
): DrawingTemplateStyle | null {
  const scopeKey = getDrawingTemplateScopeKey(toolId, baseType);
  const all = readAllLastToolStyles();
  const saved = all[scopeKey];
  if (!saved || typeof saved !== 'object') return null;
  return saved;
}

export function saveLastToolStyle(stroke: EnginePenStroke): void {
  const scopeKey = getDrawingTemplateScopeKey(stroke.toolId, stroke.type);
  const all = readAllLastToolStyles();
  const style = extractStyleFromStroke(stroke);
  delete style.labelText;
  all[scopeKey] = style;
  writeAllLastToolStyles(all);
}

export function clearLastToolStyle(toolId?: string, baseType?: PenBaseDrawType): void {
  const scopeKey = getDrawingTemplateScopeKey(toolId, baseType);
  const all = readAllLastToolStyles();
  if (scopeKey in all) {
    delete all[scopeKey];
    writeAllLastToolStyles(all);
  }
}

function canonicalizeStyleObject(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalizeStyleObject);
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      const v = (value as Record<string, unknown>)[key];
      if (v !== undefined) {
        out[key] = canonicalizeStyleObject(v);
      }
    }
    return out;
  }
  return value;
}

export function isStrokeStyleAtDefault(stroke: EnginePenStroke): boolean {
  const currentStyle = extractStyleFromStroke(stroke);
  const defaultStyle = extractStyleFromStroke(resetStrokeStyleToDefault(stroke));
  return (
    JSON.stringify(canonicalizeStyleObject(currentStyle)) ===
    JSON.stringify(canonicalizeStyleObject(defaultStyle))
  );
}

export function isStrokeMatchingTemplate(
  stroke: EnginePenStroke,
  template: DrawingTemplateItem
): boolean {
  const strokeScope = getDrawingTemplateScopeKey(stroke.toolId, stroke.type);
  if (template.toolScope && template.toolScope !== strokeScope) return false;
  const currentStyle = extractStyleFromStroke(stroke);
  const appliedStyle = extractStyleFromStroke(applyStyleToStroke(stroke, template.style));
  return (
    JSON.stringify(canonicalizeStyleObject(currentStyle)) ===
    JSON.stringify(canonicalizeStyleObject(appliedStyle))
  );
}

export function applyLastToolStyleToStroke(
  stroke: EnginePenStroke,
  cachedStyle?: DrawingTemplateStyle | null
): EnginePenStroke {
  const style =
    cachedStyle !== undefined
      ? cachedStyle
      : loadLastToolStyle(stroke.toolId, stroke.type);
  const withDefaults: EnginePenStroke = {
    ...stroke,
    color:
      stroke.toolId === 'parallel_channel' ||
      stroke.toolId === 'disjoint_channel' ||
      stroke.toolId === 'flat_top_bottom' ||
      stroke.toolId === 'trendline' ||
      stroke.toolId === 'ray' ||
      stroke.toolId === 'info_line' ||
      stroke.toolId === 'extended_line' ||
      stroke.toolId === 'trend_angle' ||
      stroke.toolId === 'horizontal' ||
      stroke.toolId === 'horizontal_ray' ||
      stroke.toolId === 'vertical' ||
      stroke.toolId === 'cross_line' ||
      stroke.toolId === 'xabcd' ||
      stroke.toolId === 'cypher' ||
      stroke.toolId === 'head_shoulders' ||
      stroke.toolId === 'abcd' ||
      stroke.toolId === 'triangle_pattern' ||
      stroke.toolId === 'three_drives' ||
      stroke.toolId === 'elliott_impulse' ||
      stroke.toolId === 'elliott_correction' ||
      stroke.toolId === 'elliott_triangle' ||
      stroke.toolId === 'elliott_double_combo' ||
      stroke.toolId === 'elliott_triple_combo' ||
      stroke.toolId === 'price_range' ||
      stroke.toolId === 'date_range' ||
      stroke.toolId === 'date_price_range' ||
      stroke.toolId === 'forecast' ||
      stroke.toolId === 'bars_pattern' ||
      stroke.toolId === 'projection' ||
      stroke.toolId === 'fib_spiral' ||
      stroke.toolId === 'cyclic_lines' ||
      stroke.toolId === 'time_cycles' ||
      stroke.toolId === 'sine_line' ||
      stroke.toolId === 'rectangle' ||
      stroke.toolId === 'rotated_rectangle' ||
      stroke.toolId === 'triangle' ||
      stroke.toolId === 'circle' ||
      stroke.toolId === 'ellipse' ||
      stroke.toolId === 'arc' ||
      stroke.toolId === 'curve' ||
      stroke.toolId === 'double_curve' ||
      stroke.toolId === 'polyline' ||
      stroke.toolId === 'path' ||
      stroke.toolId === 'brush' ||
      stroke.toolId === 'arrow_marker'
        ? DEFAULT_DRAWING_ACCENT_COLOR
        : stroke.toolId === 'anchored_vwap' ||
            stroke.toolId === 'pin' ||
            stroke.toolId === 'flag' ||
            stroke.toolId === 'highlighter' ||
            stroke.toolId === 'arrow'
          ? DEFAULT_DRAWING_ACCENT_COLOR
          : stroke.toolId === 'arrow_up' || stroke.toolId === 'long_position'
            ? (stroke.color && stroke.color !== '#64748b' && stroke.color !== '#737373' && stroke.color !== '#131722' ? stroke.color : DEFAULT_DRAWING_BULL_COLOR)
            : stroke.toolId === 'arrow_down' || stroke.toolId === 'short_position'
              ? (stroke.color && stroke.color !== '#64748b' && stroke.color !== '#737373' && stroke.color !== '#131722' ? stroke.color : DEFAULT_DRAWING_BEAR_COLOR)
              : stroke.toolId === 'callout' ||
                  stroke.toolId === 'note' ||
                  stroke.toolId === 'table' ||
                  stroke.toolId === 'signpost' ||
                  stroke.toolId === 'price_label' ||
                  stroke.toolId === 'price_note' ||
                  stroke.toolId === 'comment' ||
                  stroke.toolId === 'anchored_text' ||
                  stroke.toolId === 'text'
                ? DEFAULT_DRAWING_ACCENT_COLOR
                : stroke.color || DEFAULT_DRAWING_ACCENT_COLOR,
    fillColor:
      stroke.fillColor ??
      (stroke.toolId === 'time_cycles' ||
      ['price_range', 'date_range', 'date_price_range', 'rectangle', 'rotated_rectangle', 'triangle', 'circle', 'ellipse', 'arc', 'polyline', 'arrow_marker', 'xabcd', 'cypher', 'head_shoulders', 'abcd', 'triangle_pattern', 'three_drives'].includes(stroke.toolId || '')
        ? DEFAULT_DRAWING_ACCENT_COLOR
        : undefined),
    fillOpacity:
      typeof stroke.fillOpacity === 'number'
        ? stroke.fillOpacity
        : stroke.toolId === 'highlighter'
          ? 0.25
          : stroke.toolId === 'time_cycles' ||
              ['price_range', 'date_range', 'date_price_range', 'rectangle', 'rotated_rectangle', 'triangle', 'circle', 'ellipse', 'arc', 'polyline', 'arrow_marker', 'xabcd', 'cypher', 'head_shoulders', 'abcd', 'triangle_pattern', 'three_drives'].includes(stroke.toolId || '')
            ? 0.1
            : undefined,
    lineOpacity: typeof stroke.lineOpacity === 'number' ? stroke.lineOpacity : 1,
    showBorder: typeof stroke.showBorder === 'boolean' ? stroke.showBorder : true,
    fillEnabled: typeof stroke.fillEnabled === 'boolean' ? stroke.fillEnabled : true,
    showLabel:
      typeof stroke.showLabel === 'boolean'
        ? stroke.showLabel
        : stroke.toolId !== 'parallel_channel',
    midlineOpacity: typeof stroke.midlineOpacity === 'number' ? stroke.midlineOpacity : 1,
    midlineWidth: typeof stroke.midlineWidth === 'number' ? stroke.midlineWidth : 1,
    midlineStyle: stroke.midlineStyle ?? 'DASHED',
    textColor:
      stroke.textColor ??
      (stroke.toolId === 'comment' ||
      stroke.toolId === 'price_label' ||
      stroke.toolId === 'price_note' ||
      stroke.toolId === 'signpost'
        ? '#ffffff'
        : stroke.toolId === 'text' || stroke.toolId === 'anchored_text'
          ? DEFAULT_DRAWING_ACCENT_COLOR
          : ['callout', 'table', 'note', 'pin'].includes(stroke.toolId || '')
            ? '#131722'
            : undefined),
    fontSize:
      typeof stroke.fontSize === 'number'
        ? stroke.fontSize
        : ['note', 'callout', 'comment'].includes(stroke.toolId || '')
          ? 10
          : 9.5,
    extendLeft:
      typeof stroke.extendLeft === 'boolean'
        ? stroke.extendLeft
        : stroke.toolId === 'extended_line',
    extendRight:
      typeof stroke.extendRight === 'boolean'
        ? stroke.extendRight
        : stroke.toolId === 'ray' || stroke.toolId === 'extended_line',
    statsItems: stroke.statsItems ?? getDefaultStatsItems(stroke.toolId),
    statsPosition:
      stroke.statsPosition ?? (stroke.toolId === 'info_line' ? 'center' : 'right'),
    alwaysShowStats:
      typeof stroke.alwaysShowStats === 'boolean'
        ? stroke.alwaysShowStats
        : stroke.toolId === 'info_line' ||
          stroke.toolId === 'trend_angle' ||
          ['price_range', 'date_range', 'date_price_range', 'forecast'].includes(stroke.toolId || ''),
    fibTimeConfig:
      stroke.toolId === 'fib_timezone' || stroke.toolId === 'fib_trend_time'
        ? normalizeFibTimeConfig(stroke.fibTimeConfig, stroke.toolId)
        : stroke.fibTimeConfig,
    fibSpeedFanConfig:
      stroke.toolId === 'fib_speed_fan'
        ? normalizeFibSpeedFanConfig(stroke.fibSpeedFanConfig)
        : stroke.fibSpeedFanConfig,
    fibGeoShapeConfig:
      stroke.toolId === 'fib_circles' ||
      stroke.toolId === 'fib_arcs' ||
      stroke.toolId === 'fib_wedge'
        ? normalizeFibGeoShapeConfig(stroke.fibGeoShapeConfig, stroke.toolId)
        : stroke.fibGeoShapeConfig,
    fibSpiralConfig:
      stroke.toolId === 'fib_spiral'
        ? normalizeFibSpiralConfig(stroke.fibSpiralConfig)
        : stroke.fibSpiralConfig,
    gannBoxConfig:
      stroke.toolId === 'gann_box'
        ? normalizeGannBoxConfig(stroke.gannBoxConfig)
        : stroke.gannBoxConfig,
    gannSquareConfig:
      stroke.toolId === 'gann_square' || stroke.toolId === 'gann_square_fixed'
        ? normalizeGannSquareConfig(stroke.gannSquareConfig)
        : stroke.gannSquareConfig,
    gannFanConfig:
      stroke.toolId === 'gann_fan'
        ? normalizeGannFanConfig(stroke.gannFanConfig)
        : stroke.gannFanConfig,
    patternConfig:
      ['xabcd', 'cypher', 'head_shoulders', 'abcd', 'triangle_pattern', 'three_drives'].includes(
        stroke.toolId || ''
      )
        ? normalizeHarmonicPatternConfig(stroke.patternConfig, stroke.toolId)
        : stroke.patternConfig,
    elliottConfig:
      (stroke.toolId || '').startsWith('elliott_')
        ? normalizeElliottWaveConfig(stroke.elliottConfig)
        : stroke.elliottConfig,
    positionConfig:
      stroke.toolId === 'long_position' || stroke.toolId === 'short_position'
        ? normalizePositionToolConfig(stroke.positionConfig)
        : stroke.positionConfig,
    forecastConfig:
      stroke.toolId === 'forecast'
        ? normalizeForecastConfig(stroke.forecastConfig)
        : stroke.forecastConfig,
    barsPatternConfig:
      stroke.toolId === 'bars_pattern'
        ? normalizeBarsPatternConfig(stroke.barsPatternConfig)
        : stroke.barsPatternConfig,
    ghostFeedConfig:
      stroke.toolId === 'ghost_feed'
        ? normalizeGhostFeedConfig(stroke.ghostFeedConfig)
        : stroke.ghostFeedConfig,
    sectorConfig:
      stroke.toolId === 'projection'
        ? normalizeSectorConfig(stroke.sectorConfig)
        : stroke.sectorConfig,
    anchoredVwapConfig:
      stroke.toolId === 'anchored_vwap'
        ? normalizeAnchoredVwapConfig(stroke.anchoredVwapConfig)
        : stroke.anchoredVwapConfig,
    volumeProfileConfig:
      stroke.toolId === 'fixed_range_vp' || stroke.toolId === 'anchored_vp'
        ? normalizeVolumeProfileConfig(stroke.volumeProfileConfig, stroke.toolId)
        : stroke.volumeProfileConfig,
    rangeConfig:
      ['price_range', 'date_range', 'date_price_range'].includes(stroke.toolId || '')
        ? normalizeRangeToolConfig(stroke.rangeConfig)
        : stroke.rangeConfig,
    annotationConfig: ANNOTATION_TOOL_IDS.has(stroke.toolId || '')
      ? normalizeAnnotationConfig(stroke.annotationConfig, stroke.toolId)
      : stroke.annotationConfig,
    channelConfig:
      stroke.toolId === 'parallel_channel'
        ? normalizeChannelConfig(stroke.channelConfig)
        : stroke.channelConfig,
    regressionConfig:
      stroke.toolId === 'regression_trend'
        ? normalizeRegressionConfig(stroke.regressionConfig)
        : stroke.regressionConfig,
    pitchforkConfig: [
      'pitchfork',
      'schiff_pitchfork',
      'modified_schiff_pitchfork',
      'inside_pitchfork',
      'pitchfan',
    ].includes(stroke.toolId || '')
      ? normalizePitchforkConfig(stroke.pitchforkConfig, stroke.toolId)
      : stroke.pitchforkConfig,
  };
  if (!style) return withDefaults;
  return applyStyleToStroke(withDefaults, style);
}

function readAllDrawingTemplates(): DrawingTemplateItem[] {
  try {
    const raw = localStorage.getItem(DRAWING_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeAllDrawingTemplates(items: DrawingTemplateItem[]): void {
  try {
    localStorage.setItem(DRAWING_TEMPLATES_STORAGE_KEY, JSON.stringify(items));
  } catch {}
}

export function loadDrawingTemplates(
  toolId?: string,
  baseType?: PenBaseDrawType
): DrawingTemplateItem[] {
  const all = readAllDrawingTemplates();
  if (!toolId && !baseType) {
    return all;
  }
  const scopeKey = getDrawingTemplateScopeKey(toolId, baseType);
  return all.filter((t) => t.toolScope === scopeKey);
}

export function saveDrawingTemplate(name: string, stroke: EnginePenStroke): DrawingTemplateItem[] {
  const cleanName = name.trim();
  const scopeKey = getDrawingTemplateScopeKey(stroke.toolId, stroke.type);
  if (!cleanName) return loadDrawingTemplates(stroke.toolId, stroke.type);

  const all = readAllDrawingTemplates();
  const remaining = all.filter(
    (t) => !(t.toolScope === scopeKey && t.name.toLowerCase() === cleanName.toLowerCase())
  );

  const style = extractStyleFromStroke(stroke);

  const newItem: DrawingTemplateItem = {
    id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    toolScope: scopeKey,
    toolId: stroke.toolId,
    baseType: stroke.type,
    createdAt: Date.now(),
    style,
  };

  const nextAll = [...remaining, newItem].sort((a, b) => a.name.localeCompare(b.name));
  writeAllDrawingTemplates(nextAll);
  return nextAll.filter((t) => t.toolScope === scopeKey);
}

export function deleteDrawingTemplate(
  templateId: string,
  toolId?: string,
  baseType?: PenBaseDrawType
): DrawingTemplateItem[] {
  const nextAll = readAllDrawingTemplates().filter((t) => t.id !== templateId);
  writeAllDrawingTemplates(nextAll);
  if (!toolId && !baseType) {
    return nextAll;
  }
  const scopeKey = getDrawingTemplateScopeKey(toolId, baseType);
  return nextAll.filter((t) => t.toolScope === scopeKey);
}

export function applyDrawingTemplateToStroke(
  stroke: EnginePenStroke,
  template: DrawingTemplateItem
): EnginePenStroke {
  const strokeScope = getDrawingTemplateScopeKey(stroke.toolId, stroke.type);
  if (template.toolScope && template.toolScope !== strokeScope) {
    return stroke;
  }
  return applyStyleToStroke(stroke, template.style);
}

export function resetStrokeStyleToDefault(stroke: EnginePenStroke): EnginePenStroke {
  const id = stroke.toolId || '';
  const spec = getToolPointSpec(stroke.toolId, stroke.type);
  const isArrowTool =
    (stroke.type === 'arrow' && id !== 'arrow_marker') ||
    id === 'arrow' ||
    id === 'path';
  const defaultFillOpacity =
    id === 'highlighter'
      ? 0.25
      : spec.isPositionTool
        ? 0.12
        : spec.supportsFill
          ? 0.1
          : undefined;
  const defaultStatsMode: 'hidden' | 'show' | 'selected' =
    id === 'info_line' || id === 'trend_angle' ? 'show' : 'hidden';

  const defaultColor = resolveDefaultToolColor(id);

  return {
    ...stroke,
    color: defaultColor,
    width: id === 'highlighter' ? 5 : 1,
    lineStyle: spec.supportsLineStyle ? 'SOLID' : undefined,
    lineOpacity: 1,
    showBorder: true,
    fillColor:
      id === 'time_cycles' ||
      ['price_range', 'date_range', 'date_price_range', 'rectangle', 'rotated_rectangle', 'triangle', 'circle', 'ellipse', 'arc', 'polyline', 'arrow_marker', 'xabcd', 'cypher', 'head_shoulders', 'abcd', 'triangle_pattern', 'three_drives'].includes(id)
        ? DEFAULT_DRAWING_ACCENT_COLOR
        : undefined,
    fillOpacity: defaultFillOpacity,
    fillEnabled: true,
    extendLeft: id === 'extended_line',
    extendRight: id === 'ray' || id === 'extended_line',
    arrowHead: isArrowTool,
    leftArrow: false,
    rightArrow: isArrowTool,
    showMidpoint: false,
    midlineColor: undefined,
    midlineOpacity: 1,
    midlineWidth: 1,
    midlineStyle: 'DASHED',
    showPriceLabels: id === 'long_position' || id === 'short_position',
    priceLabelColor: undefined,
    priceLabelFontSize: 9.5,
    priceLabelBold: false,
    priceLabelItalic: false,
    showLabel: id !== 'parallel_channel',
    labelText:
      spec.supportsText && !AD_HOC_TEXT_ENTRY_TOOLS.has(id)
        ? undefined
        : stroke.labelText,
    statsMode: defaultStatsMode,
    statsItems: getDefaultStatsItems(id),
    statsPosition: id === 'info_line' ? 'center' : 'right',
    alwaysShowStats:
      id === 'info_line' ||
      id === 'trend_angle' ||
      ['price_range', 'date_range', 'date_price_range', 'forecast'].includes(id),
    textColor:
      id === 'comment' || id === 'price_label' || id === 'price_note' || id === 'signpost'
        ? '#ffffff'
        : id === 'text' || id === 'anchored_text'
          ? DEFAULT_DRAWING_ACCENT_COLOR
          : ['callout', 'table', 'note', 'pin'].includes(id)
            ? '#131722'
            : undefined,
    fontSize:
      ['note', 'callout', 'comment'].includes(id)
        ? 10
        : 9.5,
    textBold: false,
    textItalic: false,
    textVAlign: 'top',
    textHAlign: 'center',
    angleSnap: false,
    fibConfig:
      ['fib_retracement', 'fib_extension', 'fib_channel'].includes(id)
        ? normalizeFibConfig(DEFAULT_ENGINE_FIB_CONFIG)
        : stroke.fibConfig,
    fibTimeConfig:
      id === 'fib_timezone' || id === 'fib_trend_time'
        ? normalizeFibTimeConfig(undefined, id)
        : stroke.fibTimeConfig,
    fibSpeedFanConfig:
      id === 'fib_speed_fan' ? normalizeFibSpeedFanConfig(undefined) : stroke.fibSpeedFanConfig,
    fibGeoShapeConfig:
      id === 'fib_circles' || id === 'fib_arcs' || id === 'fib_wedge'
        ? normalizeFibGeoShapeConfig(undefined, id)
        : stroke.fibGeoShapeConfig,
    fibSpiralConfig:
      id === 'fib_spiral' ? normalizeFibSpiralConfig(undefined) : stroke.fibSpiralConfig,
    gannBoxConfig: id === 'gann_box' ? normalizeGannBoxConfig(undefined) : stroke.gannBoxConfig,
    gannSquareConfig:
      id === 'gann_square' || id === 'gann_square_fixed'
        ? normalizeGannSquareConfig(undefined)
        : stroke.gannSquareConfig,
    gannFanConfig: id === 'gann_fan' ? normalizeGannFanConfig(undefined) : stroke.gannFanConfig,
    patternConfig:
      ['xabcd', 'cypher', 'head_shoulders', 'abcd', 'triangle_pattern', 'three_drives'].includes(id)
        ? normalizeHarmonicPatternConfig(undefined, id)
        : stroke.patternConfig,
    elliottConfig: id.startsWith('elliott_')
      ? normalizeElliottWaveConfig(undefined)
      : stroke.elliottConfig,
    positionConfig:
      id === 'long_position' || id === 'short_position'
        ? normalizePositionToolConfig(undefined)
        : stroke.positionConfig,
    forecastConfig: id === 'forecast' ? normalizeForecastConfig(undefined) : stroke.forecastConfig,
    barsPatternConfig:
      id === 'bars_pattern' ? normalizeBarsPatternConfig(undefined) : stroke.barsPatternConfig,
    ghostFeedConfig:
      id === 'ghost_feed' ? normalizeGhostFeedConfig(undefined) : stroke.ghostFeedConfig,
    sectorConfig: id === 'projection' ? normalizeSectorConfig(undefined) : stroke.sectorConfig,
    anchoredVwapConfig:
      id === 'anchored_vwap' ? normalizeAnchoredVwapConfig(undefined) : stroke.anchoredVwapConfig,
    volumeProfileConfig:
      id === 'fixed_range_vp' || id === 'anchored_vp'
        ? normalizeVolumeProfileConfig(undefined, id)
        : stroke.volumeProfileConfig,
    rangeConfig:
      ['price_range', 'date_range', 'date_price_range'].includes(id)
        ? normalizeRangeToolConfig(undefined)
        : stroke.rangeConfig,
    annotationConfig: ANNOTATION_TOOL_IDS.has(id)
      ? normalizeAnnotationConfig(undefined, id)
      : stroke.annotationConfig,
    channelConfig:
      id === 'parallel_channel' ? normalizeChannelConfig(DEFAULT_CHANNEL_CONFIG) : stroke.channelConfig,
    regressionConfig:
      id === 'regression_trend'
        ? normalizeRegressionConfig(DEFAULT_REGRESSION_CONFIG)
        : stroke.regressionConfig,
    pitchforkConfig: [
      'pitchfork',
      'schiff_pitchfork',
      'modified_schiff_pitchfork',
      'inside_pitchfork',
      'pitchfan',
    ].includes(id)
      ? normalizePitchforkConfig(undefined, id)
      : stroke.pitchforkConfig,
    visibility: { ...DEFAULT_DRAWING_VISIBILITY },
  };
}


