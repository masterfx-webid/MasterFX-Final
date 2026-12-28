export interface Candle {
  time: number; // Unix timestamp in seconds (epoch)
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type AssetCategory = 'Commodity' | 'Forex' | 'Crypto' | 'Indices' | 'Stocks';

export type MarketDataSource = 'biquote';

export interface DataSourceInfo {
  id: MarketDataSource;
  name: string;
  shortName: string;
  fullName: string;
  badge: string;
  sourceUrl: string;
  provider: string;
  protocol: string;
  description: string;
  accentColor: string;
}

export type NavigationTab = 'chart' | 'signals' | 'news' | 'calendar' | 'tv' | 'journal' | 'messages' | 'account' | 'donation' | '404';

export interface SymbolInfo {
  id: string;
  code: string;
  name: string;
  nameId: string; // Indonesian asset display name
  category: AssetCategory;
  decimals: number;
  point?: number;
  tickSize?: number;
  tickValue?: number;
  tickValueProfit?: number;
  tickValueLoss?: number;
  stopsLevel?: number;
  freezeLevel?: number;
  pipSize?: number;
  description?: string;
  badge?: string;
  is24_7?: boolean;
  icon?: string;
  defaultPrice?: number;
  defaultChange?: number;
  signal?: 'Bullish' | 'Bearish' | 'Buy' | 'Sell';
  source?: MarketDataSource;
  brokerSymbol?: string;
  isBrokerLive?: boolean;
  groupName?: string;
  contractSize?: number;
  minVolume?: number;
  maxVolume?: number;
  volumeStep?: number;
  spread?: number;
  currencyBase?: string;
  currencyProfit?: string;
  currencyMargin?: string;
  tradeAllowed?: boolean;
  specsVersion?: number;
}

export type TimeframeCategory = 'all' | 'minutes' | 'hours_days';

export interface TimeframeOption {
  label: string;
  value: number; // in seconds
  description: string;
  category?: 'minutes' | 'hours_days';
  unit?: 'm' | 'h' | 'd' | 'w';
}

export type ConnectionStatus = 'connected' | 'connecting' | 'disconnected' | 'error';

export interface CrosshairInfo {
  x: number;
  y: number;
  candle: Candle | null;
  price: number;
  visible: boolean;
}

export type ChartStyle = 'candles' | 'hollow' | 'line' | 'area';


export type ChartType =
  | 'candle'
  | 'hollow'
  | 'bar'
  | 'candle_volume'
  | 'line'
  | 'line_markers'
  | 'step_line'
  | 'area'
  | 'area_hlc'
  | 'baseline'
  | 'columns'
  | 'high_low'
  | 'heikin_ashi'
  | 'renko'
  | 'point_figure';

export interface ChartSettings {
  // Simbol & Lilin
  showMainSeries?: boolean;
  chartType: ChartType;
  colorBarByPrevClose: boolean;
  showBody: boolean;
  bullishBodyColor: string;
  bearishBodyColor: string;
  showBorders: boolean;
  bullishBorderColor: string;
  bearishBorderColor: string;
  showWicks: boolean;
  bullishWickColor: string;
  bearishWickColor: string;
  precision: number; // -1 for auto/default, or 0, 1, 2, 3, 4, 5, 6, 7, 8
  timezone: string; // 'Asia/Jakarta', 'UTC', 'America/New_York', 'Europe/London', 'Asia/Tokyo', etc.

  // Garis Status & Skala
  showLastPriceLine: boolean;
  lastPriceLineColor: string;
  showSpreadLine?: boolean;
  spreadLineColor?: string;
  showPrevCloseLine: boolean;
  prevCloseLineColor: string;
  showHighLowLine: boolean;
  highLowLineColor: string;
  orderLineStyle?: 'solid' | 'dashed' | 'dotted';
  showCountdown: boolean;
  showOHLCHeader: boolean;
  logScale: boolean;

  // Kanvas & Tampilan
  theme: 'light' | 'dark' | 'black';
  backgroundColor: string;
  showBullBearBg?: boolean; // Tampilkan gambar latar / gambar kustom di latar chart
  bullBearOpacity?: number; // Opasitas gambar latar (1-100, default 4)
  customBgImage?: string; // Data URL gambar latar belakang kustom yang diunggah pengguna
  customBgImageName?: string; // Nama file gambar kustom
  customBgFit?: 'cover' | 'contain'; // Mode ukuran gambar latar kustom
  showGridVert: boolean;
  showGridHorz: boolean;
  gridColor: string;
  gridStyle: 'dashed' | 'solid' | 'dotted';
  crosshairColor: string;
  crosshairStyle: 'dashed' | 'solid' | 'dotted';

  // Economic Events on Chart
  showEconomicEvents?: boolean;
  showEconomicEventLines?: boolean;
  economicEventLineStyle?: 'dotted' | 'dashed' | 'solid';
  economicEventLineColor?: string;

  _version?: number;
}

export const DEFAULT_CHART_SETTINGS: ChartSettings = {
  _version: 7,
  showMainSeries: true,
  chartType: 'candle',
  colorBarByPrevClose: false,
  showBody: true,
  bullishBodyColor: '#089981', // TradingView Bullish Emerald Green
  bearishBodyColor: '#f23645', // TradingView Bearish Ruby Red
  showBorders: true,
  bullishBorderColor: '#089981',
  bearishBorderColor: '#f23645',
  showWicks: true,
  bullishWickColor: '#089981',
  bearishWickColor: '#f23645',
  precision: -1,
  timezone: 'Asia/Jakarta',

  showLastPriceLine: true,
  lastPriceLineColor: '#089981',
  showSpreadLine: true,
  spreadLineColor: '#ea580c',
  showPrevCloseLine: false,
  prevCloseLineColor: '#737373',
  showHighLowLine: false,
  highLowLineColor: '#089981',
  orderLineStyle: 'solid',
  showCountdown: true,
  showOHLCHeader: true,
  logScale: false,

  theme: 'light',
  backgroundColor: '#ffffff', // TradingView iOS Neutral White Canvas
  showBullBearBg: false,
  bullBearOpacity: 4,
  customBgImage: '',
  customBgImageName: '',
  customBgFit: 'cover',
  showGridVert: true,
  showGridHorz: true,
  gridColor: '#f0f0f0',
  gridStyle: 'solid',
  crosshairColor: '#8a8a8a',
  crosshairStyle: 'dashed',

  showEconomicEvents: true,
  showEconomicEventLines: true,
  economicEventLineStyle: 'dotted',
  economicEventLineColor: '#ea580c',
};

export interface ReplayState {
  isActive: boolean;
  isCutMode: boolean;
  isPlaying: boolean;
  replayIndex: number; // Current index in rawCandles
  speed: number; // in milliseconds per bar or multiplier
}

export type ImpactLevel = 'high' | 'medium' | 'low';

export type EventCategory = 'all' | 'nfp' | 'cpi' | 'fed' | 'pmi' | 'gdp' | 'retail' | 'other';
export type EventStatus = 'all' | 'upcoming' | 'passed';
export type TimeFilter = 'all' | 'today' | 'tomorrow' | 'week';
export type CalendarTimeTab =
  | 'hari_ini'
  | 'akan_datang'
  | 'sudah_terjadi'
  | 'minggu_ini'
  | 'semua'
  | 'all'
  | 'today'
  | 'upcoming'
  | 'past'
  | 'this_week';
export type CalendarImpactFilter = 'high' | 'medium' | 'low' | 'all';
export type ImpactFilter = 'top_monthly' | 'high' | 'medium' | 'low' | 'all';
export type TimezoneMode = 'WIB' | 'UTC';

export interface MarketImpactAnalysis {
  sentiment: 'bullish' | 'bearish' | 'neutral' | 'pending';
  deviation: number | null;
  deviationFormatted: string | null;
  status: 'beat' | 'miss' | 'in_line' | 'pending';
  currencySentimentLabel: string;
  goldOrPairReaction: string;
  bullishScenario: string;
  bearishScenario: string;
  inLineScenario: string;
}

export interface EconomicEvent {
  id: string;
  title: string;
  indicator?: string;
  country: string;
  currency: string;
  date: string;
  time: string;
  timestamp: number;
  importance: number;
  impactLevel: ImpactLevel;
  category: EventCategory;
  actual: string | number | null;
  forecast: string | number | null;
  previous: string | number | null;
  unit?: string;
  comment?: string;
  source?: string;
  marketImpact?: MarketImpactAnalysis;
}

export interface EconomicCalendarFilter {
  pairOnly: boolean;
  impactFilter: ImpactFilter;
  timeFilter: TimeFilter;
  statusFilter: EventStatus;
  categoryFilter: EventCategory;
  selectedCountry: string;
  searchQuery: string;
  timezone: TimezoneMode;
}

export type NewsSentimentType = 'bullish' | 'bearish' | 'neutral';

export interface NewsRelatedSymbol {
  symbol: string;
  logoid?: string;
  currencyLogoId?: string;
  baseCurrencyLogoId?: string;
}

export interface NewsArticleSummary {
  id: string;
  title: string;
  titleId?: string; // Optional legacy Indonesian title
  source: string;
  provider: string;
  sourceLogoId?: string;
  sourceDomain?: string;
  published: number; // Unix timestamp in seconds
  publishedIso?: string;
  urgency?: number;
  permission?: string;
  storyPath: string;
  preview?: string;
  previewId?: string; // Optional legacy Indonesian preview
  sentiment?: NewsSentimentType;
  relatedSymbols?: NewsRelatedSymbol[];
  category?: string;
  author?: string;
  readTimeMinutes?: number;
  region?: 'id' | 'us';
  originalLanguage?: string;
}

export interface NewsArticleDetail extends NewsArticleSummary {
  author?: string;
  fullText: string; // Complete original article text
  fullTextId?: string; // Optional legacy Indonesian full text
  paragraphs: string[]; // Original paragraphs
  paragraphsId?: string[]; // Optional legacy Indonesian paragraphs
  copyright?: string;
  tags?: string[];
  sourceUrl: string;
  originalLanguage?: string;
}

export interface NewsFilterOptions {
  pairOnly: boolean;
  category: 'all' | 'pair' | 'forex' | 'commodities' | 'crypto' | 'indices';
  searchQuery: string;
  sentiment: 'all' | 'bullish' | 'bearish' | 'neutral';
}

// ==========================================
// SMC (SMART MONEY CONCEPTS) MULTI-TIMEFRAME
// Inspired by SOWANTRADING Final SMC (Pine Script v6)
// ==========================================

export interface SmcOrderBlockItem {
  id: string;
  type: 'Bull' | 'Bear';
  top: number;
  bottom: number;
  openPrice?: number;
  closePrice?: number;
  startTime: number;
  endTime: number;
  timeframeStr: string;
  tfSlot?: 1 | 2;
  breaker: boolean;
  breakTime?: number;
  combined?: boolean;
  confirmedTime?: number;
}

export interface SmcLiquidityLevelItem {
  id: string;
  type: 'buy' | 'sell';
  price: number;
  boxTop: number;
  boxBottom: number;
  startTime: number;
  endTime: number;
  timeframeStr: string;
  tfSlot?: 1 | 2;
  volume: number;
  volumePercent: number;
  mitigated: boolean;
  confirmedTime?: number;
}

export interface SmcFvgItem {
  id: string;
  type: 'bullish' | 'bearish';
  top: number;
  bottom: number;
  mid: number;
  startTime: number;
  endTime: number;
  timeframeStr: string;
  tfSlot?: 1 | 2;
  volume: number;
  percentage: number;
  mitigated: boolean;
  mitigatedPrice?: number;
  confirmedTime?: number;
}

export interface SmcTrendlineItem {
  id: string;
  type: 'bullish' | 'bearish';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  angle: number;
  timeframeStr: string;
  tfSlot?: 1 | 2;
  parallelOffsetPercent: number;
  hasParallelLine: boolean;
}

export interface SmcFibonacciState {
  enabled: boolean;
  timeframeStr: string;
  tfSlot?: 1 | 2;
  direction: 1 | -1 | 0; // 1 = Bullish impulse (retracing down), -1 = Bearish impulse (retracing up)
  swingHigh: number;
  swingLow: number;
  swingHighTime: number;
  swingLowTime: number;
  fib0: number;
  fib50: number;
  fib618: number;
  fib705: number;
  fib786: number;
  fib100: number;
}

export type KzLineStyle = 'Solid' | 'Dotted' | 'Dashed';

export interface KzBoxItem {
  id: string;
  kzIndex: number;
  title: string;
  color: string;
  startTime: number;
  endTime: number;
  high: number;
  low: number;
  startBarIndex: number;
  endBarIndex: number;
}

export interface KzLineItem {
  id: string;
  category: 'pivot_hi' | 'pivot_lo' | 'pivot_md';
  labelText: string;
  color: string;
  style: KzLineStyle;
  width: number;
  price: number;
  startTime: number;
  endTime: number;
  labelAlign?: 'left' | 'right';
  labelPosition?: 'above' | 'below' | 'right';
  valid?: boolean;
}

export interface IctKillzonesOutput {
  boxes: KzBoxItem[];
  lines: KzLineItem[];
  activeOnTimeframe: boolean;
}

export type MsnrLevelKind = 'A' | 'V' | 'RBS' | 'SBR' | 'GAP';
export type MsnrLevelStatus = 'fresh' | 'tested' | 'broken';

export interface SmcSupportResistanceZoneItem {
  id: string;
  isSupport: boolean;
  initialIsSupport: boolean;
  topLevel: number;
  botLevel: number;
  center: number;
  startTime: number;
  endTime: number;
  createBar: number;
  ageBars: number;
  decayRatio: number;
  strikeCount: number;
  timeframeStr: string;
  tfSlot: 1 | 2;
  combined?: boolean;
  confirmedTime?: number;
  msnrKind?: MsnrLevelKind;
  initialMsnrKind?: 'A' | 'V' | 'GAP';
  status?: MsnrLevelStatus;
  linePrice?: number;
  touchCount?: number;
  firstTouchTime?: number;
  flipTime?: number;
  breakTime?: number;
  hasGap?: boolean;
}

export interface SmcKramatBarPoint {
  time: number;
  trend: 1 | -1;
  stopLevel: number;
  ohlc4: number;
}

export interface SmcKramatSeriesItem {
  id: string;
  tfSlot: 1 | 2;
  timeframeStr: string;
  tfSeconds: number;
  points: SmcKramatBarPoint[];
}

export interface SmcVolumeProfileRow {
  priceLow: number;
  priceHigh: number;
  priceMid: number;
  buyVol: number;
  sellVol: number;
  totalVol: number;
}

export interface SmcVolumeProfileBoxItem {
  id: string;
  tfSlot: 1 | 2;
  timeframeStr: string;
  startTime: number;
  endTime: number;
  highLevel: number;
  lowLevel: number;
  pocPrice: number;
  pocEndTime?: number;
  pocBroken?: boolean;
  maxRowVol: number;
  totalBuyVol: number;
  totalSellVol: number;
  direction: 'bullish' | 'bearish';
  isActiveWave?: boolean;
  rows: SmcVolumeProfileRow[];
}

export interface SmcObOsBarPoint {
  time: number;
  upper: number;
  middle: number;
  lower: number;
  signal?: 'crossunder' | 'crossover';
  signalTime?: number;
  signalPrice?: number;
}

export interface SmcObOsSeriesItem {
  id: string;
  tfSlot: 1 | 2;
  timeframeStr: string;
  tfSeconds: number;
  points: SmcObOsBarPoint[];
}

export type BbmaSignalKind =
  | 'EXT_BUY'
  | 'EXT_SELL'
  | 'MAGIC_BUY'
  | 'MAGIC_SELL'
  | 'MHV_BUY'
  | 'MHV_SELL'
  | 'CSK_BUY'
  | 'CSK_SELL'
  | 'CSAK_BUY'
  | 'CSAK_SELL'
  | 'CSM_BUY'
  | 'CSM_SELL'
  | 'RE_BUY'
  | 'RE_SELL';

export interface SmcBbmaBarPoint {
  time: number;
  topBb: number;
  midBb: number;
  lowBb: number;
  ma5High: number;
  ma10High: number;
  ma5Low: number;
  ma10Low: number;
  ema50: number;
  signal?: BbmaSignalKind;
  signalLabel?: string;
  signalDirection?: 'bullish' | 'bearish';
  signalTime?: number;
  signalPrice?: number;
  isZeroLoss?: boolean;
  /** Target TP Wajib (opposite MA 5/10 or Mid BB) saat fase Extreme aktif */
  tpWajibLevel?: number;
  /** Apakah TP Wajib sudah tersentuh sejak Extreme aktif */
  isTpWajibHit?: boolean;
}

export interface SmcBbmaSeriesItem {
  id: string;
  tfSlot: 1 | 2;
  timeframeStr: string;
  tfSeconds: number;
  points: SmcBbmaBarPoint[];
  latestState: string;
  latestDirection: 'bullish' | 'bearish' | 'neutral';
  ema50Bias: 'bullish' | 'bearish' | 'neutral';
  lastSignal?: BbmaSignalKind;
  lastSignalTime?: number;
  mtfCode?: string;
  mtfDirection?: 'bullish' | 'bearish' | 'neutral';
}

export type SmcPatternCategory = 'harmonic' | 'reversal' | 'continuation';

export interface SmcPatternPoint {
  time: number;
  price: number;
  label?: string;
}

export interface SmcPatternLegRatio {
  x1Time: number;
  x1Price: number;
  x2Time: number;
  x2Price: number;
  ratio: number;
  label?: string;
}

export interface SmcButterflyVertex {
  time: number;
  price: number;
}

export type RsiDivergenceKind =
  | 'regular_bull'
  | 'hidden_bull'
  | 'regular_bear'
  | 'hidden_bear';

export interface SmcRsiDivergenceItem {
  id: string;
  tfSlot: 1 | 2;
  timeframeStr: string;
  tfSeconds: number;
  kind: RsiDivergenceKind;
  direction: 'bullish' | 'bearish';
  label: 'Bull' | 'H Bull' | 'Bear' | 'H Bear';
  prevBar: number;
  prevTime: number;
  prevPrice: number;
  prevRsi: number;
  currBar: number;
  currTime: number;
  currPrice: number;
  currRsi: number;
  confirmBar: number;
  confirmTime: number;
  isForming?: boolean;
}

export interface SmcRsiDivergenceSummary {
  tfSlot: 1 | 2;
  timeframeStr: string;
  tfSeconds: number;
  rsiLength: number;
  currentRsi: number | null;
  regularBullCount: number;
  hiddenBullCount: number;
  regularBearCount: number;
  hiddenBearCount: number;
  lastSignal: 'None' | 'Bullish' | 'Hidden bull' | 'Bearish' | 'Hidden bear';
}

export interface SmcButterflyPatternItem {
  id: string;
  tfSlot: 1 | 2;
  timeframeStr: string;
  tfSeconds: number;
  direction: 'bullish' | 'bearish';
  patternId?: number;
  patternName?: string;
  category?: SmcPatternCategory;
  extraMatches?: number;
  points?: SmcPatternPoint[];
  legRatios?: SmcPatternLegRatio[];
  entryPrice?: number;
  necklinePrice?: number;
  isForming?: boolean;
  isProjected?: boolean;
  X: SmcButterflyVertex;
  A: SmcButterflyVertex;
  B: SmcButterflyVertex;
  C: SmcButterflyVertex;
  D: SmcButterflyVertex;
  xbRatio: number;
  acRatio: number;
  bdRatio: number;
  xdRatio: number;
  prz127: number;
  prz1414: number;
  prz1618: number;
  przLow: number;
  przHigh: number;
  invalidPrice: number;
  tp1Price: number;
  tp2Price: number;
  retracementLow?: number;
  retracementHigh?: number;
  /** Konfirmasi RSI Divergence searah pada timeframe yang sama dengan pattern */
  rsiDivergence?: SmcRsiDivergenceItem;
}

export type SmcPatternItem = SmcButterflyPatternItem;

export interface SmcOclItem {
  id: string;
  type: 'bullish' | 'bearish';
  linePrice: number;
  top: number;
  bottom: number;
  c1Close: number;
  c2Open: number;
  startTime: number;
  endTime: number;
  timeframeStr: string;
  tfSlot: 1 | 2;
  status: 'fresh' | 'used' | 'broken';
  touchCount: number;
  firstTouchTime?: number;
  breakTime?: number;
  combined?: boolean;
  confirmedTime?: number;
}

export type DailyBiasDirection = 'bullish' | 'bearish' | 'neutral';
export type DailyBiasMethod = 'HYBRID' | 'ICT_PDHL' | 'CRT_AMD' | 'MSNR_OCL' | 'OPEN_EQ';
export type DailyBiasAmdPhaseType = 'accumulation' | 'manipulation' | 'distribution';
export type DailyBiasCrtPattern = 'CRT_BULL' | 'CRT_BEAR' | 'PO3_BULL' | 'PO3_BEAR' | 'RANGE';

export interface DailyBiasAmdBox {
  phase: DailyBiasAmdPhaseType;
  startTime: number;
  endTime: number;
  high: number;
  low: number;
  label: string;
  shortLabel: string;
  direction?: DailyBiasDirection;
  sweepPrice?: number;
  confirmed?: boolean;
}

export interface SmcDailyBiasItem {
  id: string;
  tfSlot: 1 | 2;
  timeframeStr: string;
  tfSeconds: number;
  periodStartTime: number;
  periodEndTime: number;
  isCurrent: boolean;
  bias: DailyBiasDirection;
  liveConfirmed?: boolean;
  reason: string;
  prevHigh: number;
  prevLow: number;
  prevHighTime?: number;
  prevLowTime?: number;
  prevOpen: number;
  prevClose: number;
  prevMid: number;
  currentOpen: number;
  currentHigh: number;
  currentLow: number;
  currentClose: number;
  oclLevel?: number;
  oclType?: 'bullish' | 'bearish';
  oclStartTime?: number;
  targetLevel: number;
  invalidationLevel: number;
  amdPhase?: DailyBiasAmdPhaseType;
  amdDirection?: DailyBiasDirection;
  crtPattern?: DailyBiasCrtPattern;
  amdBoxes?: DailyBiasAmdBox[];
}

export type CandlePatternId =
  | 'bullish_engulfing'
  | 'bearish_engulfing'
  | 'hammer'
  | 'shooting_star'
  | 'pin_bar'
  | 'morning_star'
  | 'evening_star'
  | 'inside_bar'
  | 'doji'
  | 'marubozu';

export type CandlePatternGrade = 'A+' | 'A' | 'B' | 'C';
export type CandlePatternFilterMode = 'ALL' | 'SMC_ONLY' | 'HIGH_GRADE';
export type CandlePatternConfluenceTag =
  | 'SWEEP'
  | 'OB'
  | 'FVG'
  | 'DISC'
  | 'PREM'
  | 'KZ'
  | 'DISP';

export interface SmcCandlePatternItem {
  id: string;
  pattern: CandlePatternId;
  name: string;
  shortCode: string;
  subType?: string;
  direction: 'bullish' | 'bearish' | 'neutral';
  time: number;
  startTime: number;
  barIndex: number;
  barsCount: number;
  high: number;
  low: number;
  open: number;
  close: number;
  anchorPrice: number;
  boxTop?: number;
  boxBottom?: number;
  cePrice?: number;
  score: number;
  grade: CandlePatternGrade;
  confluences: CandlePatternConfluenceTag[];
  isSmcAligned: boolean;
  bodyToRangeRatio: number;
  atrMultiple: number;
  killzoneName?: string;
  timeframeStr?: string;
  tfSlot?: 1 | 2;
  tfSeconds?: number;
}

export type MovingAverageType =
  | 'SMA'
  | 'EMA'
  | 'SMMA'
  | 'RMA'
  | 'WMA'
  | 'LWMA'
  | 'VWMA'
  | 'HMA'
  | 'DEMA'
  | 'TEMA'
  | 'KAMA'
  | 'ALMA'
  | 'LSMA'
  | 'ZLEMA'
  | 'T3'
  | 'TRIMA'
  | 'MCGINLEY';

export type MovingAverageSource =
  | 'close'
  | 'open'
  | 'high'
  | 'low'
  | 'hl2'
  | 'hlc3'
  | 'ohlc4';

export interface MovingAveragePeriodConfig {
  id: string;
  enabled: boolean;
  type: MovingAverageType;
  period: number;
  source: MovingAverageSource;
  timeframes?: string[];
  color: string;
  lineWidth: number;
  lineStyle: 'SOLID' | 'DASHED' | 'DOTTED';
  lineOpacity?: number;
  showLabel?: boolean;
  labelFontSize?: number;
  labelShowTimeframe?: boolean;
}

export interface SmcMovingAveragePoint {
  time: number;
  value: number;
}

export interface SmcMovingAverageSeriesItem {
  id: string;
  configId: string;
  timeframeStr: string;
  tfSlot: 1 | 2;
  tfSeconds: number;
  type: MovingAverageType;
  period: number;
  source: MovingAverageSource;
  color: string;
  lineWidth: number;
  lineStyle: 'SOLID' | 'DASHED' | 'DOTTED';
  lineOpacity?: number;
  showLabel?: boolean;
  labelFontSize?: number;
  labelShowTimeframe?: boolean;
  points: SmcMovingAveragePoint[];
}

export type RallySmcSizeOption = 'Tiny' | 'Small' | 'Normal' | 'Large';
export type RallySmcDashSizeOption = 'Small' | 'Normal' | 'Large';

export interface RallySmcEmaPoint {
  time: number;
  value: number;
}

export interface RallySmcMaConfig {
  id: string;
  enabled: boolean;
  type: MovingAverageType;
  period: number;
  source?: MovingAverageSource;
  color: string;
}

export interface RallySmcMaLineSeries {
  id: string;
  type: MovingAverageType;
  period: number;
  source: MovingAverageSource;
  color: string;
  points: RallySmcEmaPoint[];
}

export interface RallySmcEmaSeries {
  id: string;
  timeframeStr: string;
  tfSeconds: number;
  tfSlot: 1 | 2;
  ema1Points: RallySmcEmaPoint[];
  ema2Points: RallySmcEmaPoint[];
  maLines?: RallySmcMaLineSeries[];
  isBullTrend: boolean;
}

export interface RallySmcTargetItem {
  id: string;
  price: number;
  isHigh: boolean;
  isIntra: boolean;
  startTime: number;
  endTime: number;
  label: string;
  timeframeStr: string;
  tfSeconds: number;
  tfSlot: 1 | 2;
}

export interface RallySmcOrderBlockItem {
  id: string;
  direction: 'bullish' | 'bearish';
  startTime: number;
  endTime: number;
  top: number;
  bottom: number;
  splitPrice: number;
  label: string;
  timeframeStr: string;
  tfSeconds: number;
  tfSlot: 1 | 2;
}

export interface RallySmcFiboLevelItem {
  level: number;
  price: number;
  prefix: string;
  colorKind: 'ote' | 'eq' | 'ext' | 'base';
}

export interface RallySmcFiboState {
  id: string;
  timeframeStr: string;
  tfSeconds: number;
  tfSlot: 1 | 2;
  isBullish: boolean;
  startTime: number;
  endTime: number;
  hh: number;
  ll: number;
  price618: number;
  price786: number;
  price0: number;
  price236: number;
  hasTouched: boolean;
  isInvalid: boolean;
  isActiveNow: boolean;
  statusText: string;
  statusColorKind: 'invalid' | 'active' | 'touched' | 'waiting';
  levels: RallySmcFiboLevelItem[];
}

export interface RallySmcSignalItem {
  id: string;
  time: number;
  price: number;
  direction: 'buy' | 'sell';
  stochK: number;
  label: string;
  timeframeStr: string;
  tfSeconds: number;
  tfSlot: 1 | 2;
}

export interface RallySmcDashboardInfo {
  timeframeLabel: string;
  tfSeconds?: number;
  isBullTrend: boolean;
  stochK: number;
  stochKLen: number;
  stochDLen: number;
  stochSmooth: number;
  planText: string;
  planTone:
    | 'exec_buy'
    | 'exec_sell'
    | 'setup_buy'
    | 'setup_sell'
    | 'wait_discount'
    | 'wait_premium'
    | 'wait';
}

export interface SmcRallyOutput {
  ema1Points: RallySmcEmaPoint[];
  ema2Points: RallySmcEmaPoint[];
  emaSeries: RallySmcEmaSeries[];
  targets: RallySmcTargetItem[];
  orderBlocks: RallySmcOrderBlockItem[];
  fibo: RallySmcFiboState | null;
  fibos: RallySmcFiboState[];
  signals: RallySmcSignalItem[];
  dashboard: RallySmcDashboardInfo | null;
  dashboardRows: RallySmcDashboardInfo[];
  lastTime: number;
}

export type MarketStructureTrendDirection = 'bullish' | 'bearish' | 'neutral';

export type MarketStructureSwingLabelType = 'HH' | 'HL' | 'LH' | 'LL';

export interface MarketStructureSwingLabelItem {
  id: string;
  time: number;
  price: number;
  kind: 'high' | 'low';
  label: MarketStructureSwingLabelType;
  confirmedAtTime: number;
  timeframeStr?: string;
  tfSlot?: 1 | 2;
}

export interface MarketStructureBreakItem {
  id: string;
  startTime: number;
  endTime: number;
  price: number;
  direction: 'bullish' | 'bearish';
  type: 'BOS' | 'CHOCH';
  label: 'BOS' | 'CHoCH' | 'MSS';
  timeframeStr?: string;
  tfSlot?: 1 | 2;
}

export interface MarketStructureEqLevelItem {
  id: string;
  startTime: number;
  endTime: number;
  price: number;
  kind: 'EQH' | 'EQL';
  timeframeStr?: string;
  tfSlot?: 1 | 2;
}

export interface MarketStructureBoundaryLevel {
  startTime: number;
  price: number;
  label: string;
  kind: 'strong_high' | 'weak_high' | 'strong_low' | 'weak_low';
  direction: 'bullish' | 'bearish';
  timeframeStr?: string;
  tfSlot?: 1 | 2;
}

export interface MarketStructureInducementItem {
  id: string;
  startTime: number;
  endTime: number | null;
  price: number;
  direction: 'bullish' | 'bearish';
  swept: boolean;
  label: 'IDM';
  timeframeStr?: string;
  tfSlot?: 1 | 2;
}

export interface SmcMarketStructureTfOutput {
  timeframeStr: string;
  tfSlot: 1 | 2;
  labels: MarketStructureSwingLabelItem[];
  breaks: MarketStructureBreakItem[];
  eqLevels: MarketStructureEqLevelItem[];
  inducements: MarketStructureInducementItem[];
  strongHigh: MarketStructureBoundaryLevel | null;
  weakHigh: MarketStructureBoundaryLevel | null;
  strongLow: MarketStructureBoundaryLevel | null;
  weakLow: MarketStructureBoundaryLevel | null;
  trend: MarketStructureTrendDirection;
  lastBreakLabel: string | null;
  lastBreakDirection: MarketStructureTrendDirection;
  lastTime: number;
}

export interface SmcMarketStructureOutput {
  labels: MarketStructureSwingLabelItem[];
  breaks: MarketStructureBreakItem[];
  eqLevels: MarketStructureEqLevelItem[];
  inducements: MarketStructureInducementItem[];
  strongHigh: MarketStructureBoundaryLevel | null;
  weakHigh: MarketStructureBoundaryLevel | null;
  strongLow: MarketStructureBoundaryLevel | null;
  weakLow: MarketStructureBoundaryLevel | null;
  trend: MarketStructureTrendDirection;
  lastBreakLabel: string | null;
  lastBreakDirection: MarketStructureTrendDirection;
  lastTime: number;
  byTimeframe?: SmcMarketStructureTfOutput[];
}

export interface SmcCalculatedOutput {
  orderBlocks: SmcOrderBlockItem[];
  liquidityLevels: SmcLiquidityLevelItem[];
  fvgGaps: SmcFvgItem[];
  trendlines: SmcTrendlineItem[];
  fibonacci: SmcFibonacciState | null;
  fibonacci2?: SmcFibonacciState | null;
  fibonaccis?: SmcFibonacciState[];
  ictKillzones?: IctKillzonesOutput;
  supportResistanceZones?: SmcSupportResistanceZoneItem[];
  kramatSignals?: SmcKramatSeriesItem[];
  volumeProfileBoxes?: SmcVolumeProfileBoxItem[];
  obOsSignals?: SmcObOsSeriesItem[];
  butterflyPatterns?: SmcButterflyPatternItem[];
  rsiDivergences?: SmcRsiDivergenceItem[];
  rsiDivergenceSummaries?: SmcRsiDivergenceSummary[];
  oclLevels?: SmcOclItem[];
  dailyBiases?: SmcDailyBiasItem[];
  candlePatterns?: SmcCandlePatternItem[];
  bbmaSignals?: SmcBbmaSeriesItem[];
  movingAverages?: SmcMovingAverageSeriesItem[];
  rallySmc?: SmcRallyOutput | null;
  marketStructure?: SmcMarketStructureOutput | null;
}

export interface SmcMtfSettings {
  enabled: boolean;

  // 1. Order Blocks & Breaker Blocks (MTF)
  timeframe1Enabled: boolean;
  timeframe1: string; // e.g. '15' or '15m'
  timeframe2Enabled: boolean;
  timeframe2: string; // e.g. '60' or '1h'
  showOBs: boolean;
  swingLengthOption: 'SHORT' | 'MID' | 'LONG' | 'CUSTOM';
  swingLength: number;
  obEndMethod: 'Wick' | 'Close';
  showBBs: boolean;
  zoneCountBullish: number;
  zoneCountBearish: number;
  bullOrderBlockColor: string;
  bearOrderBlockColor: string;
  bullOrderBlockColorTF2?: string;
  bearOrderBlockColorTF2?: string;
  showOBBody: boolean;
  obBodyLineStyle?: 'SOLID' | 'DASHED' | 'DOTTED';
  showTimeframeOB: boolean;
  obBoxLengthOption: 'RANGE' | 'CUSTOM';
  adjustableLength: number;
  combineOBs: boolean;
  obFontSizeTF1?: number;
  obFontSizeTF2?: number;

  // 2. Liquidity Levels (MTF)
  currentTF: boolean;
  htfTF: string; // e.g. '' (chart) or '15'
  secondTFEnabled: boolean;
  secondHTF: string; // e.g. 'D' (1D) or '60'
  showLiquidity: boolean;
  liquidityLengthOption: 'SHORT' | 'MID' | 'LONG' | 'CUSTOM';
  liquidityswingLength: number;
  _candleType: 'Close' | 'Wick';
  mitiOptions: 'Remove' | 'Show';
  displayLimitBuy: number;
  displayLimitSell: number;
  highLineColorHTF: string;
  lowLineColorHTF: string;
  highLineColorTF2?: string;
  lowLineColorTF2?: string;
  liquidityLineStyle?: 'SOLID' | 'DASHED' | 'DOTTED';
  box_width: number;
  length_extend_liq: number;
  extentionMax: boolean;
  show_text: boolean;
  show_volume_liq: boolean;
  show_percent_liq: boolean;
  combineLiquidity: boolean;
  liqFontSizeTF1?: number;
  liqFontSizeTF2?: number;

  // 3. Fair Value Gaps (MTF)
  show_fvg: boolean;
  i_tf: string; // e.g. '5'
  show_fvg2: boolean;
  second_fvg_tf: string; // e.g. '15'
  mittigation_filt_fvg: 'Touch' | 'Wicks' | 'Close' | 'Average';
  show_mitigated_fvg: boolean;
  fvg_color_fill: boolean;
  fvg_shade_fill: boolean;
  max_bullish_fvg: number;
  max_bearish_fvg: number;
  i_mtfbullishfvgcolor: string;
  i_mtfbearishfvgcolor: string;
  i_mtfbullishfvgcolorTF2?: string;
  i_mtfbearishfvgcolorTF2?: string;
  length_extend: number;
  fvg_extend: boolean;
  fvg_extend_B: boolean;
  max_width_fvg: number;
  remove_small: boolean;
  mid_style: 'Solid' | 'Dashed' | 'Dotted';
  i_midPointColor: string;
  i_midPointColorTF2?: string;
  fvg_show_text: boolean;
  fvg_show_volume: boolean;
  fvg_show_percent: boolean;
  combineFVG: boolean;
  fvgFontSizeTF1?: number;
  fvgFontSizeTF2?: number;

  // 4. Trendlines (MTF)
  showTrendlines: boolean;
  tlTF1Enabled?: boolean;
  tlTF?: string; // Anchor MTF for trendline detection #1 (e.g. '' for chart or '15', '60')
  tlTF2Enabled?: boolean;
  tlTF2?: string; // Anchor MTF for trendline detection #2 (e.g. '60' or '240')
  percent_from_first_line: number;
  lengthOptionTL: 'SHORT' | 'MID' | 'LONG' | 'CUSTOM';
  lengthCustomTL: number;
  maxBearishCountTL: number;
  maxBullishCountTL: number;
  dnCssTL: string;
  upCssTL: string;
  dnCssTL2?: string;
  upCssTL2?: string;
  showATL: boolean; // Show degrees °
  useAngleFilterTL: boolean;
  anglATL: number;
  anglBTL: number;
  LineStyle1TL: 'SOLID' | 'DASHED' | 'DOTTED';
  LineStyle2TL: 'SOLID' | 'DASHED' | 'DOTTED';
  lineThicknessTL: number;
  combineTrendlines: boolean;
  tlFontSizeTF1?: number;
  tlFontSizeTF2?: number;

  // 5. Fibonacci ICT OTE (MTF)
  showFibInput: boolean;
  fibTFInput: string; // e.g. '15'
  showFib2Input: boolean;
  fibTF2Input: string; // e.g. '60'
  swingLenInput: number;
  atrFilterInput: boolean;
  atrMultInput: number;
  fibExtendInput: number;
  fibExtendMaxInput: boolean;
  showFib0Input: boolean;
  showFib50Input: boolean;
  showFib618Input: boolean;
  showFib705Input: boolean;
  showFib786Input: boolean;
  showFib100Input: boolean;
  bullColorInput: string;
  bearColorInput: string;
  fibColorInput: string;
  fibTF1Color?: string;
  fibTF2Color?: string;
  fibLineStyle?: 'SOLID' | 'DASHED' | 'DOTTED';
  fibLineWidth?: number;
  combineFibonacci: boolean;
  fibFontSizeTF1?: number;
  fibFontSizeTF2?: number;

  // 8. Sesi Killzone (Box Sesi Asia, London, NY & Garis Pivot/Titik Tengah)
  showSessions: boolean;
  kz_show_boxes: boolean;
  kz_max_days: number;
  kz_box_opacity: number;

  kz1_enabled: boolean;
  kz1_color: string;
  kz1_txt: string;
  kz1_session: string;

  kz2_enabled: boolean;
  kz2_color: string;
  kz2_txt: string;
  kz2_session: string;

  kz3_enabled: boolean;
  kz3_color: string;
  kz3_txt: string;
  kz3_session: string;

  kz4_enabled: boolean;
  kz4_color: string;
  kz4_txt: string;
  kz4_session: string;

  // Pivots
  kz_show_pivots: boolean;
  kz_pivot_style: KzLineStyle;
  kz_pivot_width: number;
  kz_show_midpoints: boolean;
  kz_mid_style: KzLineStyle;
  kz_mid_width: number;
  kz_show_labels: boolean;
  kz_label_right: boolean;
  kz_ext_pivots: 'Until Mitigated' | 'Past Mitigation';
  kz_ext_which: 'Most Recent' | 'All';

  // 7. Support & Resistance (Malaysian SNR Profesional Institusi — A/V, Fresh/Tested, RBS/SBR Flip - Duo MTF)
  showSR?: boolean;
  srTF1Enabled?: boolean;
  srTF1?: string;
  srTF2Enabled?: boolean;
  srTF2?: string;
  srMode?: 'msnr' | 'pivot';
  srZoneMode?: 'BodyToWick' | 'BodySeam' | 'LineOnly';
  srTouchFilter?: 'FreshOnly' | 'FreshAndTested' | 'All';
  srShowFlipRbsSbr?: boolean;
  srMaxFlips?: number;
  srDetectGap?: boolean;
  srShowFreshStatus?: boolean;
  srLineStyle?: 'SOLID' | 'DASHED' | 'DOTTED';
  srLineWidth?: number;
  srMaxZones?: number;
  srPivotLength?: number;
  srOverlapAtrMul?: number;
  srUseVolFilter?: boolean;
  srUseMitigation?: boolean;
  srShowPoiLabels?: boolean;
  srShowText?: boolean;
  srUseAlphaDecay?: boolean;
  srSupportColorTF1?: string;
  srResistanceColorTF1?: string;
  srSupportColorTF2?: string;
  srResistanceColorTF2?: string;
  srPoiTextColor?: string;
  srFontSizeTF1?: number;
  srFontSizeTF2?: number;
  srCombineZones?: boolean;

  // 9. Arus Trend (ATR SuperTrend Duo MTF Fill)
  showKramat?: boolean;
  kramatTF1Enabled?: boolean;
  kramatTF1?: string;
  kramatTF2Enabled?: boolean;
  kramatTF2?: string;
  kramatAtrPeriod?: number;
  kramatSource?: 'hl2' | 'close' | 'ohlc4' | 'hlc3';
  kramatMultiplier?: number;
  kramatChangeAtr?: boolean;
  kramatSyncCandleTheme?: boolean;
  kramatBullColorTF1?: string;
  kramatBearColorTF1?: string;
  kramatBullColorTF2?: string;
  kramatBearColorTF2?: string;

  // 10. Volume Transaksi (Profil Volume & POC Duo MTF)
  showVolumeProfile?: boolean;
  vpTF1Enabled?: boolean;
  vpTF1?: string;
  vpTF2Enabled?: boolean;
  vpTF2?: string;
  vpPivotLength?: number;
  vpRowCount?: number;
  vpMaxBoxes?: number;
  vpShowBoxBg?: boolean;
  vpShowPoc?: boolean;
  vpShowPocLabel?: boolean;
  vpShowPercent?: boolean;
  vpSyncCandleTheme?: boolean;
  vpIncludeActiveWave?: boolean;
  vpBuyColorTF1?: string;
  vpSellColorTF1?: string;
  vpPocColorTF1?: string;
  vpBoxColorTF1?: string;
  vpBuyColorTF2?: string;
  vpSellColorTF2?: string;
  vpPocColorTF2?: string;
  vpBoxColorTF2?: string;
  vpFontSizeTF1?: number;
  vpFontSizeTF2?: number;

  // 11. Overbought / Oversold Engine (Gaussian Smoothing Channel Duo MTF)
  showObOs?: boolean;
  obOsTF1Enabled?: boolean;
  obOsTF1?: string;
  obOsTF2Enabled?: boolean;
  obOsTF2?: string;
  obOsSmoothingLength?: number;
  obOsMultiplier?: number;
  obOsSource?: 'close' | 'hl2' | 'ohlc4' | 'hlc3';
  obOsRepaint?: boolean;
  obOsLineWidth?: number;
  obOsShowSignals?: boolean;
  obOsShowLabels?: boolean;
  obOsUpColorTF1?: string;
  obOsDnColorTF1?: string;
  obOsMidColorTF1?: string;
  obOsUpColorTF2?: string;
  obOsDnColorTF2?: string;
  obOsMidColorTF2?: string;
  obOsFontSizeTF1?: number;
  obOsFontSizeTF2?: number;

  // 12. Patterns (Harmonic, Reversal & Continuation — Duo MTF)
  showButterfly?: boolean;
  butterflyTF1Enabled?: boolean;
  butterflyTF1?: string;
  butterflyTF2Enabled?: boolean;
  butterflyTF2?: string;
  butterflyPivotLength?: number;
  patternMinSwingPct?: number;
  butterflyTolerancePct?: number;
  butterflyShowFill?: boolean;
  butterflyShowRatios?: boolean;
  butterflyShowArrow?: boolean;
  butterflyShowForming?: boolean;
  butterflyShowPrz?: boolean;
  butterflyShowInvalid?: boolean;
  butterflyShowTargets?: boolean;
  patternMaxVisible?: number;
  patternShowLabels?: boolean;
  patternEnableHarmonic?: boolean;
  patternEnableReversal?: boolean;
  patternEnableContinuation?: boolean;
  patternDisabledIds?: number[];
  butterflyBullColorTF1?: string;
  butterflyBearColorTF1?: string;
  butterflyBullColorTF2?: string;
  butterflyBearColorTF2?: string;
  patternChartBullColorTF1?: string;
  patternChartBearColorTF1?: string;
  patternChartBullColorTF2?: string;
  patternChartBearColorTF2?: string;
  butterflyFontSizeTF1?: number;
  butterflyFontSizeTF2?: number;
  // Konfirmasi RSI Divergence (MTF mengikuti Patterns)
  patternRequireRsiDiv?: boolean;
  patternRsiLength?: number;
  patternRsiPivotLeft?: number;
  patternRsiPivotRight?: number;
  patternRsiMinGap?: number;
  patternRsiMaxGap?: number;
  patternRsiShowRsiLines?: boolean;
  patternRsiShowPriceLines?: boolean;
  patternRsiShowLabels?: boolean;
  patternRsiShowTable?: boolean;

  // 13. OCL (Open Close Level MSNR — Duo MTF)
  showOcl?: boolean;
  oclTF1Enabled?: boolean;
  oclTF1?: string;
  oclTF2Enabled?: boolean;
  oclTF2?: string;
  oclMinConsecutive?: number;
  oclMinBodyAtr?: number;
  oclMaxZonesPerSide?: number;
  oclBreakMethod?: 'Close' | 'Wick';
  oclTouchFilter?: 'FreshOnly' | 'FreshAndUsed' | 'All';
  oclZoneMode?: 'ZoneAndLine' | 'LineOnly';
  oclZoneAtrWidth?: number;
  oclLineStyle?: 'SOLID' | 'DASHED' | 'DOTTED';
  oclLineWidth?: number;
  oclShowText?: boolean;
  oclShowFreshStatus?: boolean;
  oclCombineZones?: boolean;
  oclBullColorTF1?: string;
  oclBearColorTF1?: string;
  oclBullColorTF2?: string;
  oclBearColorTF2?: string;
  oclFontSizeTF1?: number;
  oclFontSizeTF2?: number;

  // 14. Daily Bias (ICT PDH/PDL & MSNR OCL — Duo MTF)
  showDailyBias?: boolean;
  dailyBiasTF1Enabled?: boolean;
  dailyBiasTF1?: string;
  dailyBiasTF2Enabled?: boolean;
  dailyBiasTF2?: string;
  dailyBiasMethod?: DailyBiasMethod;
  dailyBiasHistoryDays?: number;
  dailyBiasShowPdhl?: boolean;
  dailyBiasShowOpen?: boolean;
  dailyBiasShowMid?: boolean;
  dailyBiasShowOcl?: boolean;
  dailyBiasShowCandleBox?: boolean;
  dailyBiasShowDashboard?: boolean;
  dailyBiasShowLabels?: boolean;
  dailyBiasShowAmdBoxes?: boolean;
  dailyBiasShowAmdLabels?: boolean;
  dailyBiasAmdBoxOpacity?: number;
  dailyBiasAccColor?: string;
  dailyBiasManipColor?: string;
  dailyBiasLineStyle?: 'SOLID' | 'DASHED' | 'DOTTED';
  dailyBiasLineWidth?: number;
  dailyBiasBullColorTF1?: string;
  dailyBiasBearColorTF1?: string;
  dailyBiasNeutralColor?: string;
  dailyBiasBullColorTF2?: string;
  dailyBiasBearColorTF2?: string;
  dailyBiasFontSizeTF1?: number;
  dailyBiasFontSizeTF2?: number;

  // Multi-Timeframe multi-select arrays (M1..W1) per indicator
  obTimeframes?: string[];
  liqTimeframes?: string[];
  fvgTimeframes?: string[];
  tlTimeframes?: string[];
  fibTimeframes?: string[];
  srTimeframes?: string[];
  oclTimeframes?: string[];
  dailyBiasTimeframes?: string[];
  kramatTimeframes?: string[];
  vpTimeframes?: string[];
  obOsTimeframes?: string[];
  butterflyTimeframes?: string[];

  // Per-timeframe style overrides (colors & fontSize keyed by normalized TF code: '1'..'W')
  indicatorTfStyles?: Partial<Record<string, Record<string, ChartIndicatorTfStyleOverride>>>;

  // 15. Institutional SMC / ICT Candle Patterns (Multi-Timeframe)
  showCandlePatterns?: boolean;
  candlePatternTimeframes?: string[];
  candlePatternTF1Enabled?: boolean;
  candlePatternTF1?: string;
  candlePatternTF2Enabled?: boolean;
  candlePatternTF2?: string;
  candlePatternFilterMode?: CandlePatternFilterMode;
  candlePatternStrictMode?: boolean;
  candlePatternMaxVisible?: number;
  candlePatternLookback?: number;
  candlePatternLabelMode?: 'SHORT' | 'FULL';
  candlePatternShowTimeframe?: boolean;
  candlePatternShowGrade?: boolean;
  candlePatternShowConfluence?: boolean;
  candlePatternShowBoxes?: boolean;
  candlePatternShowCeLine?: boolean;
  candlePatternDisabledIds?: CandlePatternId[];
  candlePatternBullColor?: string;
  candlePatternBearColor?: string;
  candlePatternBullColorTF2?: string;
  candlePatternBearColorTF2?: string;
  candlePatternNeutralColor?: string;
  candlePatternFontSize?: number;
  candlePatternFontSizeTF2?: number;

  // 16. BBMA Oma Ally (Bollinger Bands + MA 5/10 High/Low + EMA 50 — Multi-Timeframe)
  showBbma?: boolean;
  bbmaTimeframes?: string[];
  bbmaTF1Enabled?: boolean;
  bbmaTF1?: string;
  bbmaTF2Enabled?: boolean;
  bbmaTF2?: string;
  bbmaTF3Enabled?: boolean;
  bbmaTF3?: string;
  bbmaBbPeriod?: number;
  bbmaBbDeviation?: number;
  bbmaMaFastPeriod?: number;
  bbmaMaSlowPeriod?: number;
  bbmaEmaTrendPeriod?: number;
  bbmaShowBands?: boolean;
  bbmaShowBbFill?: boolean;
  bbmaShowMaHigh?: boolean;
  bbmaShowMaLow?: boolean;
  bbmaShowEma50?: boolean;
  bbmaShowSignals?: boolean;
  bbmaShowExtreme?: boolean;
  bbmaShowMhv?: boolean;
  bbmaShowCsak?: boolean;
  bbmaShowMomentum?: boolean;
  bbmaShowReentry?: boolean;
  bbmaZeroLossOnly?: boolean;
  bbmaShowTpWajib?: boolean;
  bbmaShowDashboard?: boolean;
  bbmaLineWidth?: number;
  bbmaBbColorTF1?: string;
  bbmaBbMidColorTF1?: string;
  bbmaMa5HiColor?: string;
  bbmaMa10HiColor?: string;
  bbmaMa5LoColor?: string;
  bbmaMa10LoColor?: string;
  bbmaEma50Color?: string;
  bbmaBbColorTF2?: string;
  bbmaBullColorTF1?: string;
  bbmaBearColorTF1?: string;
  bbmaBullColorTF2?: string;
  bbmaBearColorTF2?: string;
  bbmaFontSizeTF1?: number;
  bbmaFontSizeTF2?: number;

  // 17. Moving Average (Semua Jenis MA + Multi-Timeframe Per Periode Tanpa Batas)
  showMovingAverages?: boolean;
  maTimeframes?: string[];
  maTF1Enabled?: boolean;
  maTF1?: string;
  maTF2Enabled?: boolean;
  maTF2?: string;
  maPeriodList?: MovingAveragePeriodConfig[];
  maConfigsByTf?: Record<string, MovingAveragePeriodConfig[]>;
  maShowLabels?: boolean;
  maFontSizeTF1?: number;
  maFontSizeTF2?: number;

  // 18. Rally Mode SMC (Target & Liquidity + Clean OB + Auto Fibo OTE + EMA & Stoch + Dashboard)
  showRallySmc?: boolean;
  rallyTargetTimeframes?: string[];
  rallyObTimeframes?: string[];
  rallyFiboTimeframes?: string[];
  rallyEmaTimeframes?: string[];
  rallyStochTimeframes?: string[];
  rallyShowTargets?: boolean;
  rallyTgtScalpLen?: number;
  rallyTgtIntraLen?: number;
  rallyTgtLblSize?: RallySmcSizeOption;
  rallyShowFibo?: boolean;
  rallyFiboLen?: number;
  rallyShowRevBox?: boolean;
  rallyFiboSize?: RallySmcSizeOption;
  rallyFiboTagStyle?: boolean;
  rallyShowOteTxt?: boolean;
  rallyOteTxtSize?: RallySmcSizeOption;
  rallyFiboColorOte?: string;
  rallyFiboColorEq?: string;
  rallyFiboColorExt?: string;
  rallyShowHighProbOb?: boolean;
  rallyObBuyColor?: string;
  rallyObSellColor?: string;
  rallyEma1Len?: number;
  rallyEma2Len?: number;
  rallyEma1Color?: string;
  rallyEma2Color?: string;
  rallyMaList?: RallySmcMaConfig[];
  rallyShowBuySig?: boolean;
  rallyShowSellSig?: boolean;
  rallyFilterSigTrend?: boolean;
  rallyMaxSigCount?: number;
  rallyStochKLen?: number;
  rallyStochDLen?: number;
  rallyStochSmooth?: number;
  rallyStochOb?: number;
  rallyStochOs?: number;
  rallySigSize?: RallySmcSizeOption;
  rallyShowDash?: boolean;
  rallyDashSize?: RallySmcDashSizeOption;

  // 19. Market Structure (BOS / CHoCH / MSS + HH/HL/LH/LL + Strong/Weak + EQH/EQL + IDM)
  showMarketStructure?: boolean;
  marketStructureTimeframes?: string[];
  msTF1Enabled?: boolean;
  msTF1?: string;
  msTF2Enabled?: boolean;
  msTF2?: string;
  msShowBreaks?: boolean;
  msShowLabels?: boolean;
  msShowBosChoch?: boolean;
  msBreakLabelStyle?: 'CHOCH' | 'MSS';
  msBreakMode?: 'close' | 'wick';
  msPivotLength?: number;
  msShowStrongWeak?: boolean;
  msShowEqhEql?: boolean;
  msShowInducement?: boolean;
  msMaxInducements?: number;
  msEqhEqlThresholdAtr?: number;
  msMaxBreaks?: number;
  msMaxLabels?: number;
  msExtendBars?: number;
  msBullColor?: string;
  msBearColor?: string;
  msEqColor?: string;
  msBullColorTF2?: string;
  msBearColorTF2?: string;
  msEqColorTF2?: string;
  msShowTrendBadge?: boolean;
  msFontSize?: number;
  msFontSizeTF1?: number;
  msFontSizeTF2?: number;

  // Object Tree (Objek) Visual Z-Order & Visibility
  layerOrder?: string[];
  hiddenLayerIds?: string[];

  _version?: number;
}

export interface ChartIndicatorTfStyleOverride {
  colors?: Record<string, string>;
  fontSize?: number;
}

export const DEFAULT_SMC_MTF_SETTINGS: SmcMtfSettings = {
  _version: 92,
  enabled: true,

  obTimeframes: ['5', '15'],
  liqTimeframes: ['5', '15'],
  fvgTimeframes: ['5', '15'],
  tlTimeframes: ['15', '60'],
  fibTimeframes: ['15', '60'],
  srTimeframes: ['5'],
  oclTimeframes: ['15', '60'],
  dailyBiasTimeframes: ['D'],
  kramatTimeframes: ['1'],
  vpTimeframes: ['15'],
  obOsTimeframes: ['15'],
  butterflyTimeframes: ['15'],
  bbmaTimeframes: ['15', '60', '240'],
  maTimeframes: ['15', '60'],
  indicatorTfStyles: {},

  // 1. Order Blocks & Breaker Blocks (MTF 1: M5, MTF 2: M15)
  timeframe1Enabled: true, // [x] Aktifkan TF #1 (Intraday M5)
  timeframe1: '5', // 5 Menit (5m) M5
  timeframe2Enabled: true, // [x] Aktifkan TF #2 (HTF M15)
  timeframe2: '15', // 15 Menit (15m) M15
  showOBs: false,
  swingLengthOption: 'CUSTOM',
  swingLength: 10,
  obEndMethod: 'Close',
  showBBs: false,
  zoneCountBullish: 1,
  zoneCountBearish: 1,
  bullOrderBlockColor: '#64748b',
  bearOrderBlockColor: '#a85c60',
  bullOrderBlockColorTF2: '#475569',
  bearOrderBlockColorTF2: '#78716c',
  showOBBody: true,
  obBodyLineStyle: 'DOTTED',
  showTimeframeOB: true,
  obBoxLengthOption: 'CUSTOM',
  adjustableLength: 30000,
  combineOBs: false,
  obFontSizeTF1: 9,
  obFontSizeTF2: 9,

  // 2. Liquidity Levels (MTF 1: M5, MTF 2: M15)
  currentTF: true, // [x] TF #1 (Primary M5)
  htfTF: '5', // 5 Menit (5m) M5
  secondTFEnabled: true, // [x] TF #2 (Higher Timeframe M15)
  secondHTF: '15', // 15 Menit (15m) M15
  showLiquidity: false,
  liquidityLengthOption: 'SHORT',
  liquidityswingLength: 10,
  _candleType: 'Close',
  mitiOptions: 'Remove',
  displayLimitBuy: 1,
  displayLimitSell: 1,
  highLineColorHTF: '#475569',
  lowLineColorHTF: '#64748b',
  highLineColorTF2: '#52525b',
  lowLineColorTF2: '#78716c',
  liquidityLineStyle: 'SOLID',
  box_width: -3,
  length_extend_liq: 20,
  extentionMax: false,
  show_text: true,
  show_volume_liq: false,
  show_percent_liq: true,
  combineLiquidity: false,
  liqFontSizeTF1: 9,
  liqFontSizeTF2: 9,

  // 3. Fair Value Gaps (MTF 1: M5, MTF 2: M15)
  show_fvg: false, // [ ] TF #1 FVG (M5)
  i_tf: '5', // 5 Menit (5m) M5
  show_fvg2: false, // [ ] TF #2 FVG (M15)
  second_fvg_tf: '15', // 15 Menit (15m) M15
  mittigation_filt_fvg: 'Wicks',
  show_mitigated_fvg: false,
  fvg_color_fill: true,
  fvg_shade_fill: false,
  max_bullish_fvg: 1,
  max_bearish_fvg: 1,
  i_mtfbullishfvgcolor: '#52796f',
  i_mtfbearishfvgcolor: '#a85c60',
  i_mtfbullishfvgcolorTF2: '#64748b',
  i_mtfbearishfvgcolorTF2: '#78716c',
  length_extend: 20,
  fvg_extend: false,
  fvg_extend_B: true,
  max_width_fvg: 1.0,
  remove_small: true,
  mid_style: 'Dashed',
  i_midPointColor: '#52796f',
  i_midPointColorTF2: '#64748b',
  fvg_show_text: true,
  fvg_show_volume: false,
  fvg_show_percent: true,
  combineFVG: false,
  fvgFontSizeTF1: 9,
  fvgFontSizeTF2: 9,

  // 4. Trendlines (MTF 1: M15, MTF 2: H1)
  showTrendlines: false,
  tlTF1Enabled: true, // [x] Aktifkan TF #1 (M15)
  tlTF: '15', // 15 Menit (15m) M15
  tlTF2Enabled: true, // [x] Aktifkan TF #2 (H1)
  tlTF2: '60', // TF #2 (HTF 1 Jam H1)
  percent_from_first_line: 0.1,
  lengthOptionTL: 'SHORT',
  lengthCustomTL: 5,
  maxBearishCountTL: 1,
  maxBullishCountTL: 1,
  dnCssTL: '#a85c60',
  upCssTL: '#475569',
  dnCssTL2: '#78716c',
  upCssTL2: '#64748b',
  showATL: true,
  useAngleFilterTL: true,
  anglATL: 10,
  anglBTL: 90,
  LineStyle1TL: 'SOLID',
  LineStyle2TL: 'SOLID',
  lineThicknessTL: 1,
  combineTrendlines: false,
  tlFontSizeTF1: 9,
  tlFontSizeTF2: 9,

  // 5. Fibonacci ICT OTE (MTF 1: M15, MTF 2: H1)
  showFibInput: false, // [ ] Aktifkan TF #1 (M15)
  fibTFInput: '15', // 15 Menit (15m) M15
  showFib2Input: false, // [ ] Aktifkan TF #2 (H1)
  fibTF2Input: '60', // 1 Jam (H1) HTF
  swingLenInput: 10,
  atrFilterInput: true,
  atrMultInput: 0.5,
  fibExtendInput: 10,
  fibExtendMaxInput: false,
  showFib0Input: true,
  showFib50Input: true,
  showFib618Input: true,
  showFib705Input: true,
  showFib786Input: true,
  showFib100Input: true,
  bullColorInput: '#52796f',
  bearColorInput: '#a85c60',
  fibColorInput: '#475569',
  fibTF1Color: '#475569',
  fibTF2Color: '#78716c',
  fibLineStyle: 'SOLID',
  fibLineWidth: 1,
  combineFibonacci: false,
  fibFontSizeTF1: 9,
  fibFontSizeTF2: 9,

  // 8. Sesi Killzone ICT Institusional (EST/EDT New York Otomatis)
  showSessions: false,
  kz_show_boxes: true,
  kz_max_days: 1,
  kz_box_opacity: 0.08,

  kz1_enabled: true,
  kz1_color: '#64748b',
  kz1_txt: 'Asia',
  kz1_session: '20:00-00:00',

  kz2_enabled: true,
  kz2_color: '#475569',
  kz2_txt: 'London',
  kz2_session: '02:00-05:00',

  kz3_enabled: true,
  kz3_color: '#a85c60',
  kz3_txt: 'NY AM',
  kz3_session: '08:30-11:00',

  kz4_enabled: true,
  kz4_color: '#52796f',
  kz4_txt: 'NY PM',
  kz4_session: '13:30-16:00',

  // Pivots
  kz_show_pivots: true,
  kz_pivot_style: 'Solid',
  kz_pivot_width: 1,
  kz_show_midpoints: false,
  kz_mid_style: 'Dotted',
  kz_mid_width: 1,
  kz_show_labels: true,
  kz_label_right: false,
  kz_ext_pivots: 'Until Mitigated',
  kz_ext_which: 'Most Recent',

  // 7. Support & Resistance (Malaysian SNR Profesional Institusi - M5 & TF2 OFF)
  showSR: false,
  srTF1Enabled: true,
  srTF1: '5',
  srTF2Enabled: false,
  srTF2: '60',
  srMode: 'msnr',
  srZoneMode: 'BodyToWick',
  srTouchFilter: 'FreshAndTested',
  srShowFlipRbsSbr: true,
  srMaxFlips: 1,
  srDetectGap: true,
  srShowFreshStatus: true,
  srLineStyle: 'SOLID',
  srLineWidth: 1.5,
  srMaxZones: 4,
  srPivotLength: 5,
  srOverlapAtrMul: 1.2,
  srUseVolFilter: false,
  srUseMitigation: true,
  srShowPoiLabels: false,
  srShowText: true,
  srUseAlphaDecay: false,
  srSupportColorTF1: '#52796f',
  srResistanceColorTF1: '#a85c60',
  srSupportColorTF2: '#64748b',
  srResistanceColorTF2: '#78716c',
  srPoiTextColor: '#475569',
  srFontSizeTF1: 9,
  srFontSizeTF2: 9,
  srCombineZones: false,

  // 9. Arus Trend (ATR SuperTrend Duo MTF Fill: M1 & TF2 OFF)
  showKramat: false,
  kramatTF1Enabled: true,
  kramatTF1: '1',
  kramatTF2Enabled: false,
  kramatTF2: '60',
  kramatAtrPeriod: 1,
  kramatSource: 'hl2',
  kramatMultiplier: 1.0,
  kramatChangeAtr: true,
  kramatSyncCandleTheme: true,
  kramatBullColorTF1: '#52796f',
  kramatBearColorTF1: '#a85c60',
  kramatBullColorTF2: '#64748b',
  kramatBearColorTF2: '#78716c',

  // 10. Volume Transaksi (Profil Volume & POC Duo MTF)
  showVolumeProfile: false,
  vpTF1Enabled: true,
  vpTF1: '15',
  vpTF2Enabled: false,
  vpTF2: '60',
  vpPivotLength: 10,
  vpRowCount: 24,
  vpMaxBoxes: 6,
  vpShowBoxBg: true,
  vpShowPoc: true,
  vpShowPocLabel: true,
  vpShowPercent: true,
  vpSyncCandleTheme: true,
  vpIncludeActiveWave: true,
  vpBuyColorTF1: '#52796f',
  vpSellColorTF1: '#a85c60',
  vpPocColorTF1: '#334155',
  vpBoxColorTF1: '#64748b',
  vpBuyColorTF2: '#64748b',
  vpSellColorTF2: '#78716c',
  vpPocColorTF2: '#475569',
  vpBoxColorTF2: '#94a3b8',
  vpFontSizeTF1: 9,
  vpFontSizeTF2: 9,

  // 11. Overbought / Oversold Engine (Gaussian Channel Duo MTF)
  showObOs: false,
  obOsTF1Enabled: true,
  obOsTF1: '15',
  obOsTF2Enabled: false,
  obOsTF2: '60',
  obOsSmoothingLength: 10,
  obOsMultiplier: 3,
  obOsSource: 'close',
  obOsRepaint: true,
  obOsLineWidth: 1,
  obOsShowSignals: true,
  obOsShowLabels: true,
  obOsUpColorTF1: '#a85c60',
  obOsDnColorTF1: '#52796f',
  obOsMidColorTF1: '#64748b',
  obOsUpColorTF2: '#78716c',
  obOsDnColorTF2: '#475569',
  obOsMidColorTF2: '#94a3b8',
  obOsFontSizeTF1: 10,
  obOsFontSizeTF2: 9,

  // 12. Patterns (Harmonic, Reversal & Continuation — Duo MTF)
  showButterfly: false,
  butterflyTF1Enabled: true,
  butterflyTF1: '15',
  butterflyTF2Enabled: false,
  butterflyTF2: '60',
  butterflyPivotLength: 10,
  patternMinSwingPct: 0,
  butterflyTolerancePct: 12,
  butterflyShowFill: true,
  butterflyShowRatios: true,
  butterflyShowArrow: true,
  butterflyShowForming: true,
  butterflyShowPrz: true,
  butterflyShowInvalid: true,
  butterflyShowTargets: true,
  patternMaxVisible: 2,
  patternShowLabels: true,
  patternEnableHarmonic: true,
  patternEnableReversal: true,
  patternEnableContinuation: true,
  patternDisabledIds: [],
  butterflyBullColorTF1: '#52796f',
  butterflyBearColorTF1: '#a85c60',
  butterflyBullColorTF2: '#64748b',
  butterflyBearColorTF2: '#78716c',
  patternChartBullColorTF1: '#52796f',
  patternChartBearColorTF1: '#a85c60',
  patternChartBullColorTF2: '#64748b',
  patternChartBearColorTF2: '#78716c',
  butterflyFontSizeTF1: 10,
  butterflyFontSizeTF2: 9,
  // Konfirmasi RSI Divergence (MTF mengikuti Patterns) — opsional & responsif
  patternRequireRsiDiv: false,
  patternRsiLength: 14,
  patternRsiPivotLeft: 3,
  patternRsiPivotRight: 2,
  patternRsiMinGap: 3,
  patternRsiMaxGap: 60,
  patternRsiShowRsiLines: true,
  patternRsiShowPriceLines: true,
  patternRsiShowLabels: true,
  patternRsiShowTable: true,

  // 13. OCL (Open Close Level MSNR — Duo MTF)
  showOcl: false,
  oclTF1Enabled: true,
  oclTF1: '15',
  oclTF2Enabled: true,
  oclTF2: '60',
  oclMinConsecutive: 2,
  oclMinBodyAtr: 0.3,
  oclMaxZonesPerSide: 3,
  oclBreakMethod: 'Close',
  oclTouchFilter: 'FreshAndUsed',
  oclZoneMode: 'ZoneAndLine',
  oclZoneAtrWidth: 0.15,
  oclLineStyle: 'SOLID',
  oclLineWidth: 1,
  oclShowText: true,
  oclShowFreshStatus: true,
  oclCombineZones: false,
  oclBullColorTF1: '#52796f',
  oclBearColorTF1: '#a85c60',
  oclBullColorTF2: '#64748b',
  oclBearColorTF2: '#78716c',
  oclFontSizeTF1: 9,
  oclFontSizeTF2: 9,

  // 14. Daily Bias (ICT PDH/PDL & MSNR OCL — Duo MTF)
  showDailyBias: false,
  dailyBiasTF1Enabled: true,
  dailyBiasTF1: 'D',
  dailyBiasTF2Enabled: false,
  dailyBiasTF2: 'W',
  dailyBiasMethod: 'HYBRID',
  dailyBiasHistoryDays: 1,
  dailyBiasShowPdhl: true,
  dailyBiasShowOpen: true,
  dailyBiasShowMid: true,
  dailyBiasShowOcl: true,
  dailyBiasShowCandleBox: true,
  dailyBiasShowDashboard: true,
  dailyBiasShowLabels: true,
  dailyBiasShowAmdBoxes: true,
  dailyBiasShowAmdLabels: true,
  dailyBiasAmdBoxOpacity: 0.12,
  dailyBiasAccColor: '#64748b',
  dailyBiasManipColor: '#b07d4f',
  dailyBiasLineStyle: 'DASHED',
  dailyBiasLineWidth: 1,
  dailyBiasBullColorTF1: '#52796f',
  dailyBiasBearColorTF1: '#a85c60',
  dailyBiasNeutralColor: '#64748b',
  dailyBiasBullColorTF2: '#475569',
  dailyBiasBearColorTF2: '#78716c',
  dailyBiasFontSizeTF1: 9,
  dailyBiasFontSizeTF2: 9,

  // 15. Institutional SMC / ICT Candle Patterns (Multi-Timeframe)
  showCandlePatterns: true,
  candlePatternTimeframes: ['15', '60'],
  candlePatternTF1Enabled: true,
  candlePatternTF1: '15',
  candlePatternTF2Enabled: true,
  candlePatternTF2: '60',
  candlePatternFilterMode: 'ALL',
  candlePatternStrictMode: false,
  candlePatternMaxVisible: 4,
  candlePatternLookback: 260,
  candlePatternLabelMode: 'SHORT',
  candlePatternShowTimeframe: true,
  candlePatternShowGrade: false,
  candlePatternShowConfluence: false,
  candlePatternShowBoxes: false,
  candlePatternShowCeLine: false,
  candlePatternDisabledIds: [],
  candlePatternBullColor: '#52796f',
  candlePatternBearColor: '#a85c60',
  candlePatternBullColorTF2: '#475569',
  candlePatternBearColorTF2: '#78716c',
  candlePatternNeutralColor: '#64748b',
  candlePatternFontSize: 9,
  candlePatternFontSizeTF2: 9,

  // 16. BBMA Oma Ally (Bollinger Bands 20 Dev 2 Close + LWMA 5/10 High/Low + EMA 50 Close — MTF)
  showBbma: false,
  bbmaTF1Enabled: true,
  bbmaTF1: '15',
  bbmaTF2Enabled: true,
  bbmaTF2: '60',
  bbmaTF3Enabled: true,
  bbmaTF3: '240',
  bbmaBbPeriod: 20,
  bbmaBbDeviation: 2,
  bbmaMaFastPeriod: 5,
  bbmaMaSlowPeriod: 10,
  bbmaEmaTrendPeriod: 50,
  bbmaShowBands: true,
  bbmaShowBbFill: true,
  bbmaShowMaHigh: true,
  bbmaShowMaLow: true,
  bbmaShowEma50: true,
  bbmaShowSignals: true,
  bbmaShowExtreme: true,
  bbmaShowMhv: true,
  bbmaShowCsak: true,
  bbmaShowMomentum: true,
  bbmaShowReentry: true,
  bbmaZeroLossOnly: false,
  bbmaShowTpWajib: true,
  bbmaShowDashboard: true,
  bbmaLineWidth: 1.25,
  // Palet Warna Resmi BBMA Oma Ally (MT4/MT5)
  bbmaBbColorTF1: '#2563eb',    // Blue — Top & Low Bollinger Bands (20, Dev 2, Close)
  bbmaBbMidColorTF1: '#0284c7', // Sky Blue — Mid BB (SMA 20)
  bbmaMa5HiColor: '#dc2626',    // Red — LWMA 5 High
  bbmaMa10HiColor: '#eab308',   // Yellow — LWMA 10 High
  bbmaMa5LoColor: '#d946ef',    // Magenta — LWMA 5 Low
  bbmaMa10LoColor: '#0891b2',   // White (dark mode) / Cyan (light mode) — LWMA 10 Low
  bbmaEma50Color: '#10b981',    // Aqua/Lime — EMA 50 Close
  bbmaBbColorTF2: '#60a5fa',
  bbmaBullColorTF1: '#089981',
  bbmaBearColorTF1: '#e11d48',
  bbmaBullColorTF2: '#059669',
  bbmaBearColorTF2: '#be123c',
  bbmaFontSizeTF1: 9,
  bbmaFontSizeTF2: 8,

  // 17. Moving Average (Semua Jenis MA + Multi-Timeframe Per Periode Tanpa Batas)
  showMovingAverages: false,
  maTF1Enabled: true,
  maTF1: '15',
  maTF2Enabled: true,
  maTF2: '60',
  maShowLabels: true,
  maFontSizeTF1: 9,
  maFontSizeTF2: 8,
  maPeriodList: [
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
  ],
  maConfigsByTf: {
    '15': [
      {
        id: 'ma_15_1',
        enabled: true,
        type: 'EMA',
        period: 20,
        source: 'close',
        color: '#475569',
        lineWidth: 1.2,
        lineStyle: 'SOLID',
      },
      {
        id: 'ma_15_2',
        enabled: true,
        type: 'EMA',
        period: 50,
        source: 'close',
        color: '#b07d4f',
        lineWidth: 1.2,
        lineStyle: 'SOLID',
      },
    ],
    '60': [
      {
        id: 'ma_60_1',
        enabled: true,
        type: 'EMA',
        period: 50,
        source: 'close',
        color: '#52796f',
        lineWidth: 1.15,
        lineStyle: 'DASHED',
      },
      {
        id: 'ma_60_2',
        enabled: true,
        type: 'SMA',
        period: 200,
        source: 'close',
        color: '#a85c60',
        lineWidth: 1.25,
        lineStyle: 'DASHED',
      },
    ],
  },

  // 18. Rally Mode SMC (Target & Liquidity + Clean OB + Auto Fibo OTE + EMA & Stoch + Dashboard)
  showRallySmc: false,
  rallyTargetTimeframes: ['CHART'],
  rallyObTimeframes: ['CHART'],
  rallyFiboTimeframes: ['CHART'],
  rallyEmaTimeframes: ['CHART'],
  rallyStochTimeframes: ['CHART'],
  rallyShowTargets: true,
  rallyTgtScalpLen: 8,
  rallyTgtIntraLen: 30,
  rallyTgtLblSize: 'Normal',
  rallyShowFibo: true,
  rallyFiboLen: 50,
  rallyShowRevBox: true,
  rallyFiboSize: 'Normal',
  rallyFiboTagStyle: true,
  rallyShowOteTxt: true,
  rallyOteTxtSize: 'Normal',
  rallyFiboColorOte: '#ff9800',
  rallyFiboColorEq: '#eab308',
  rallyFiboColorExt: '#ef4444',
  rallyShowHighProbOb: true,
  rallyObBuyColor: '#22c55e',
  rallyObSellColor: '#ef4444',
  rallyEma1Len: 50,
  rallyEma2Len: 200,
  rallyEma1Color: '#2196F3',
  rallyEma2Color: '#FF9800',
  rallyMaList: [
    { id: 'rally_ma_1', enabled: true, type: 'EMA', period: 50, source: 'close', color: '#2196F3' },
    { id: 'rally_ma_2', enabled: true, type: 'EMA', period: 200, source: 'close', color: '#FF9800' },
  ],
  rallyShowBuySig: true,
  rallyShowSellSig: true,
  rallyFilterSigTrend: false,
  rallyMaxSigCount: 5,
  rallyStochKLen: 5,
  rallyStochDLen: 3,
  rallyStochSmooth: 3,
  rallyStochOb: 80,
  rallyStochOs: 20,
  rallySigSize: 'Normal',
  rallyShowDash: true,
  rallyDashSize: 'Large',

  // 19. Market Structure (BOS / CHoCH / MSS + HH/HL/LH/LL + Strong/Weak + EQH/EQL + IDM)
  showMarketStructure: false,
  marketStructureTimeframes: ['15', '60'],
  msTF1Enabled: true,
  msTF1: '15',
  msTF2Enabled: true,
  msTF2: '60',
  msShowBreaks: true,
  msShowLabels: true,
  msShowBosChoch: true,
  msBreakLabelStyle: 'CHOCH',
  msBreakMode: 'close',
  msPivotLength: 5,
  msShowStrongWeak: true,
  msShowEqhEql: true,
  msShowInducement: true,
  msMaxInducements: 4,
  msEqhEqlThresholdAtr: 0.12,
  msMaxBreaks: 12,
  msMaxLabels: 18,
  msExtendBars: 10,
  msBullColor: '#22c55e',
  msBearColor: '#ef4444',
  msEqColor: '#ff9800',
  msBullColorTF2: '#22c55e',
  msBearColorTF2: '#ef4444',
  msEqColorTF2: '#eab308',
  msShowTrendBadge: false,
  msFontSize: 9,
  msFontSizeTF1: 9,
  msFontSizeTF2: 9.5,

  // Object Tree (Objek) Visual Z-Order & Visibility
  layerOrder: [],
  hiddenLayerIds: [],
};

// ==========================================
// MASTERFX JURNAL TRADING (MT4 & MT5) TYPES
// ==========================================

export type MetaTraderPlatform = 'mt4' | 'mt5';

export interface JournalAccountSession {
  sessionId: string;
  mtapiId?: string;
  provider?: 'mrpc' | 'mtapi';
  mrpcRegion?: 'de' | 'sg';
  mrpcPingMs?: number;
  accountNumber: string;
  platform: MetaTraderPlatform;
  brokerName: string;
  serverName: string;
  accountName?: string;
  companyName?: string;
  tradeMode?: 'REAL' | 'DEMO' | 'CONTEST';
  isInvestor?: boolean;
  tradingAccessVerified?: boolean;
  host: string;
  port: number;
  accessList?: string[];
  connectedAt: number;
  isAutoRenewActive?: boolean;
  renewCount?: number;
  lastRenewedAt?: number;
}

export interface SavedJournalAccount {
  id: string;
  platform: MetaTraderPlatform;
  accountNumber: string;
  password: string;
  brokerName: string;
  serverName: string;
  accountName?: string;
  tradeMode?: 'REAL' | 'DEMO' | 'CONTEST';
  isInvestor?: boolean;
  host: string;
  port: number;
  accessList?: string[];
  lastConnectedAt: number;
  lastBalance?: number;
  lastEquity?: number;
  lastCurrency?: string;
}

export interface JournalAccountSummary {
  balance: number;
  equity: number;
  currency: string;
  freeMargin: number;
  margin: number;
  marginLevel: number;
  profit: number;
  leverage: number;
  credit: number;
  accountName?: string;
  companyName?: string;
  tradeMode?: 'REAL' | 'DEMO' | 'CONTEST';
  isInvestor?: boolean;
}

export interface JournalTrade {
  ticket: number | string;
  positionTicket?: number | string;
  orderTicket?: number | string;
  dealTicket?: number | string;
  magic?: number;
  currentPrice?: number;
  broker?: string;
  platform?: MetaTraderPlatform;
  accountNumber?: string;
  symbol: string;
  type: 'BUY' | 'SELL' | string;
  lots: number;
  openPrice: number;
  closePrice: number;
  openTime: string;
  closeTime: string;
  commission: number;
  swap: number;
  profit: number; // gross
  netProfit: number; // profit + commission + swap
  stopLoss?: number;
  takeProfit?: number;
  comment?: string;
  state: 'closed' | 'open';
}

export type JournalPendingOrderType = 'BUY_LIMIT' | 'SELL_LIMIT' | 'BUY_STOP' | 'SELL_STOP';

export interface JournalPendingOrder {
  ticket: number | string;
  symbol: string;
  orderType: JournalPendingOrderType;
  side: 'BUY' | 'SELL';
  lots: number;
  openPrice: number;
  currentPrice?: number;
  openTime: string;
  stopLoss?: number;
  takeProfit?: number;
  comment?: string;
}

export interface JournalBrokerSymbol {
  symbol: string;
  description?: string;
  digits: number;
  point?: number;
  tickSize?: number;
  tickValue?: number;
  tickValueProfit?: number;
  tickValueLoss?: number;
  stopsLevel?: number;
  freezeLevel?: number;
  pipSize?: number;
  contractSize?: number;
  minVolume?: number;
  maxVolume?: number;
  volumeStep?: number;
  tradeAllowed?: boolean;
  currencyBase?: string;
  currencyProfit?: string;
  currencyMargin?: string;
  spread?: number;
  groupName?: string;
  bid?: number;
  ask?: number;
  specsVersion?: number;
}

export interface JournalQuote {
  symbol: string;
  bid: number;
  ask: number;
  last?: number;
  spread?: number;
  digits?: number;
  time?: number;
  timeMsc?: number;
  volume?: number;
  provider?: 'mrpc' | 'mtapi';
  fromSnapshot?: boolean;
}

export interface BrokerSpreadInfo {
  brokerSymbol: string;
  bid: number;
  ask: number;
  spreadPrice: number;
  spreadPoints: number;
  spreadValue: number;
  spreadUnit: 'pips' | 'pts';
  spreadFormatted: string;
  digits: number;
  pointSize: number;
  updatedAtMs: number;
}

export type BrokerHmrProfileId =
  | 'exness'
  | 'hfm'
  | 'fxtm'
  | 'fbs'
  | 'octa'
  | 'roboforex'
  | 'xm'
  | 'justmarkets'
  | 'icmarkets'
  | 'pepperstone'
  | 'tickmill'
  | 'vantage'
  | 'eightcap'
  | 'avatrade'
  | 'generic';

export type BrokerHmrSeverity = 'active' | 'imminent' | 'upcoming' | 'exempt' | 'normal';

export type BrokerHmrTriggerSource =
  | 'news'
  | 'weekend'
  | 'rollover'
  | 'live_margin'
  | 'spread'
  | 'none';

export interface BrokerHmrRuleProfile {
  id: BrokerHmrProfileId;
  displayName: string;
  tierLabel: string;
  supportsNewsHmr: boolean;
  newsBeforeMinutes: number;
  newsAfterMinutes: number;
  newsTier1Only?: boolean;
  supportsWeekendHmr: boolean;
  weekendBeforeMinutes: number;
  weekendAfterMinutes: number;
  supportsDailyBreakHmr: boolean;
  dailyBreakBeforeMinutes: number;
  dailyBreakAfterMinutes: number;
  hmrMaxLeverage: number;
  metalsHmrMaxLeverage?: number;
  indicesHmrMaxLeverage?: number;
  cryptoExempt: boolean;
  policySummaryId: string;
}

export interface BrokerHmrWindowInfo {
  source: BrokerHmrTriggerSource;
  label: string;
  detail: string;
  startAtSec: number;
  endAtSec: number;
  eventTitle?: string;
  eventCurrency?: string;
  eventTimestampSec?: number;
}

export interface BrokerHmrStatus {
  brokerDetected: string;
  profile: BrokerHmrRuleProfile;
  symbolCode: string;
  instrumentCategory: string;
  instrumentExempt: boolean;
  instrumentExemptReason?: string;
  severity: BrokerHmrSeverity;
  isHmrWindowNow: boolean;
  isAccountAffected: boolean;
  accountLeverage: number;
  hmrCapLeverage: number;
  effectiveLeverage: number;
  marginMultiplier: number;
  activeWindow: BrokerHmrWindowInfo | null;
  nextWindow: BrokerHmrWindowInfo | null;
  nextNewsWindow: BrokerHmrWindowInfo | null;
  nextWeekendWindow: BrokerHmrWindowInfo | null;
  countdownSec: number | null;
  countdownLabel: string;
  liveMarginSpikeDetected: boolean;
  observedMarginRatio: number | null;
  expectedStandardMargin: number | null;
  reportedBrokerMargin: number | null;
  wideSpreadDetected: boolean;
  headline: string;
  summaryText: string;
  evaluatedAtSec: number;
}

export interface JournalOrderActionResult {
  success: boolean;
  ticket?: number | string;
  positionTicket?: number | string;
  orderTicket?: number | string;
  dealTicket?: number | string;
  price?: number;
  symbol?: string;
  error?: string;
  rawCode?: string;
  isReadOnlyInvestor?: boolean;
}

export type TradingAccountMode = 'backtest' | 'metatrader';

export interface JournalBrokerServerResult {
  name: string;
  access: string[];
}

export interface JournalBrokerSearchResult {
  companyName: string;
  results: JournalBrokerServerResult[];
}

export interface JournalPerformanceStats {
  totalTrades: number;
  totalProfit: number;
  totalLoss: number;
  netProfit: number;
  winCount: number;
  lossCount: number;
  winRate: number;
  profitFactor: number;
  averageProfit: number;
  averageLoss: number;
  bestTrade: number;
  worstTrade: number;
  largestWinningTrade?: JournalTrade | null;
  largestLosingTrade?: JournalTrade | null;
  maxConsecutiveWins: number;
  maxConsecutiveLosses: number;
  equityCurve: Array<{
    date: string;
    ticket: string | number;
    symbol: string;
    netProfit: number;
    cumulativeProfit: number;
  }>;
}

// ==========================================
// MASTERFX BACKTEST & TRADING SIMULATION TYPES
// ==========================================

export type BacktestOrderType =
  | 'BUY'
  | 'SELL'
  | 'BUY_LIMIT'
  | 'SELL_LIMIT'
  | 'BUY_STOP'
  | 'SELL_STOP';

export type BacktestCurrency = 'USD' | 'IDR' | 'CENT';

export type BacktestOffsetUnit = 'price' | 'pips' | 'usd' | 'percent';

export interface BacktestPosition {
  id: string;
  ticket: number;
  symbolId: string;
  symbolCode: string;
  symbolName: string;
  decimals: number;
  side: 'BUY' | 'SELL';
  orderType: BacktestOrderType;
  lots: number;
  entryPrice: number;
  openTime: number; // Unix timestamp in seconds
  stopLoss?: number | null;
  takeProfit?: number | null;
  status: 'open' | 'pending' | 'closed';
  closePrice?: number;
  closeTime?: number;
  realizedPnl?: number;
  closeReason?: 'manual' | 'tp' | 'sl' | 'partial' | 'close_by' | 'stop_out';
  isReplayTrade?: boolean;
  commission?: number;
  swap?: number;
  brokerTicket?: string | number;
  unrealizedPnl?: number;
}

export interface BacktestTransaction {
  id: string;
  type: 'deposit' | 'withdraw' | 'reset';
  amount: number;
  balanceAfter: number;
  timestamp: number;
}

export interface BacktestAccountState {
  accountNumber: string;
  accountLabel: string;
  currency: BacktestCurrency;
  balance: number;
  initialBalance: number;
  leverage: number;
  defaultLots: number;
  oneTapTrading?: boolean;
  showQuickTradeBar?: boolean;
  nextTicket: number;
  openPositions: BacktestPosition[];
  pendingOrders: BacktestPosition[];
  closedTrades: BacktestPosition[];
  transactions: BacktestTransaction[];
}

export type AutoSignalRiskReward = 1 | 2 | 3 | 4;

export type AutoSignalBeTriggerMode = 'auto' | 'tp_pct' | 'pips';

export interface AutoSignalSlTpConfig {
  slEnabled: boolean;
  slPips: number | null;
  tp1Enabled: boolean;
  tp1Pips: number | null;
  tp2Enabled: boolean;
  tp2Pips: number | null;
  tp3Enabled: boolean;
  tp3Pips: number | null;
  beEnabled: boolean;
  beTriggerMode: AutoSignalBeTriggerMode;
  beTriggerPct: number | null;
  beTriggerPips: number | null;
  beOffsetPips: number | null;
}

export const DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG: AutoSignalSlTpConfig = {
  slEnabled: true,
  slPips: 50,
  tp1Enabled: true,
  tp1Pips: 100,
  tp2Enabled: false,
  tp2Pips: null,
  tp3Enabled: false,
  tp3Pips: null,
  beEnabled: true,
  beTriggerMode: 'tp_pct',
  beTriggerPct: 20,
  beTriggerPips: null,
  beOffsetPips: 0,
};

export const DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG_AUTO: AutoSignalSlTpConfig = {
  slEnabled: true,
  slPips: 50,
  tp1Enabled: true,
  tp1Pips: 100,
  tp2Enabled: false,
  tp2Pips: null,
  tp3Enabled: false,
  tp3Pips: null,
  beEnabled: true,
  beTriggerMode: 'tp_pct',
  beTriggerPct: 20,
  beTriggerPips: null,
  beOffsetPips: 0,
};

export type AutoSignalStatus = 'PENDING' | 'RUNNING' | 'TP1' | 'TP2' | 'TP3' | 'SL';

export type AutoSignalIndicatorKey = 'bbma' | 'grid';

export type InstitutionalNewsImpactScope = 'high' | 'medium_high';
export type InstitutionalHmrGuardMode = 'active_only' | 'active_and_imminent';
export type BasketTakeProfitMode = 'currency' | 'pips' | 'percent';

export interface AutoSignalBotExecutionRules {
  lotSize: number;
  slEnabled: boolean;
  autoCloseOnSignalEnd: boolean;
  autoCloseOnOppositeSignal: boolean;
  newsFilterEnabled: boolean;
  newsImpactScope: InstitutionalNewsImpactScope;
  newsBeforeMinutes: number;
  newsAfterMinutes: number;
  hmrFilterEnabled: boolean;
  hmrGuardMode: InstitutionalHmrGuardMode;
  spreadFilterEnabled: boolean;
  maxSpreadPips: number | null;
  basketTpEnabled: boolean;
  basketTpMode: BasketTakeProfitMode;
  basketTpTarget: number | null;
}

export const DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES: AutoSignalBotExecutionRules = {
  lotSize: 0.01,
  slEnabled: true,
  autoCloseOnSignalEnd: true,
  autoCloseOnOppositeSignal: true,
  newsFilterEnabled: true,
  newsImpactScope: 'high',
  newsBeforeMinutes: 15,
  newsAfterMinutes: 15,
  hmrFilterEnabled: true,
  hmrGuardMode: 'active_and_imminent',
  spreadFilterEnabled: true,
  maxSpreadPips: null,
  basketTpEnabled: false,
  basketTpMode: 'currency',
  basketTpTarget: 50,
};

export interface AutoSignalBbmaConfig {
  enabled: boolean;
  symbolId?: string;
  slTpConfig?: AutoSignalSlTpConfig;
  botRules?: AutoSignalBotExecutionRules;
  signalTimeframes: number[];
  bbmaBbPeriod: number;
  bbmaBbDeviation: number;
  bbmaMaFastPeriod: number;
  bbmaMaSlowPeriod: number;
  bbmaEmaTrendPeriod: number;
  bbmaShowExtreme: boolean;
  bbmaShowMhv: boolean;
  bbmaShowCsak: boolean;
  bbmaShowMomentum: boolean;
  bbmaShowReentry: boolean;
  bbmaZeroLossOnly: boolean;
  /** Konfirmasi MTF: blokir entry yang melawan CSM/CSAK pada timeframe lebih tinggi */
  bbmaRequireMtf?: boolean;
}

export type GridSpacingMode = 'arithmetic' | 'geometric';
export type GridDirectionMode = 'neutral' | 'long' | 'short';
export type GridRangeMode = 'auto' | 'manual';

export interface AutoSignalGridLevelSnapshot {
  index: number;
  price: number;
  side: 'BUY' | 'SELL' | 'IDLE';
  isFilled?: boolean;
}

export interface AutoSignalGridSnapshot {
  spacing: GridSpacingMode;
  direction: GridDirectionMode;
  rangeMode: GridRangeMode;
  lower: number;
  upper: number;
  gridCount: number;
  stepValue: number;
  profitPerGridPct: number;
  filledLevelIndex: number;
  filledLevelPrice: number;
  pairedTpPrice: number;
  levels: AutoSignalGridLevelSnapshot[];
}

export interface AutoSignalGridConfig {
  enabled: boolean;
  symbolId?: string;
  slTpConfig?: AutoSignalSlTpConfig;
  botRules?: AutoSignalBotExecutionRules;
  signalTimeframes: number[];
  /** Metode jarak grid: Arithmetic (selisih harga tetap) atau Geometric (rasio % tetap) */
  gridSpacing: GridSpacingMode;
  /** Arah bot: Neutral (Buy bawah + Sell atas seperti video), Long, atau Short */
  gridDirection: GridDirectionMode;
  /** Mode rentang harga: Auto (lookback kausal) atau Manual (Upper/Lower) */
  gridRangeMode: GridRangeMode;
  /** Jumlah order/level grid aktif (default 8 = 4 Buy + 4 Sell) */
  gridCount: number;
  /** Jumlah candle lampau tertutup untuk menghitung rentang Auto secara kausal */
  gridLookbackBars: number;
  /** Tambahan buffer ATR di atas/bawah rentang Auto */
  gridRangeAtrMult: number;
  /** Batas atas manual ketika mode range = 'manual' */
  gridManualUpper: number | null;
  /** Batas bawah manual ketika mode range = 'manual' */
  gridManualLower: number | null;
  /** Hentikan penempatan Buy baru saat harga menembus batas bawah */
  gridStopBelowLower: boolean;
  /** Hentikan penempatan Sell baru saat harga menembus batas atas */
  gridStopAboveUpper: boolean;
  /** Geser & susun ulang grid otomatis saat breakout bertahan 2 candle tertutup */
  gridTrailEnabled: boolean;
  /** Pasang order berlawanan otomatis 1 level saat grid terisi (sesuai video) */
  gridAutoFlipEnabled: boolean;
  /** Estimasi biaya/spread per transaksi (%) untuk perhitungan Profit/Grid bersih */
  gridFeePct: number;
  /** Batas minimum Profit/Grid bersih (%) setelah biaya bolak-balik */
  gridMinProfitPct: number;
  /** Jeda bar minimum antar fill grid agar tidak duplikat di 1 candle */
  gridCooldownBars: number;
  /** Tampilkan garis tangga Buy/Sell dashed pada preview chart sinyal */
  gridShowPreviewLines: boolean;
}

export interface AutoSignalIndicatorSettings {
  bbma: AutoSignalBbmaConfig;
  grid: AutoSignalGridConfig;
}

export const DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS: AutoSignalIndicatorSettings = {
  bbma: {
    enabled: true,
    symbolId: 'bq_XAUUSD',
    slTpConfig: { ...DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG_AUTO },
    botRules: { ...DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES },
    signalTimeframes: [900],
    bbmaBbPeriod: 20,
    bbmaBbDeviation: 2,
    bbmaMaFastPeriod: 5,
    bbmaMaSlowPeriod: 10,
    bbmaEmaTrendPeriod: 50,
    // Sesuai SOP Oma Ally: Extreme (peringatan awal) & CSM (jangan kejar luar BB) default OFF pada robot
    bbmaShowExtreme: false,
    bbmaShowMhv: true,
    bbmaShowCsak: true,
    bbmaShowMomentum: false,
    bbmaShowReentry: true,
    bbmaZeroLossOnly: true,
    bbmaRequireMtf: true,
  },
  grid: {
    enabled: false,
    symbolId: 'bq_BTCUSD',
    // Default Auto: TP1 otomatis mengunci level grid pasangan (1 step), SL otomatis di luar batas range, BE off agar osilasi tidak terpotong dini
    slTpConfig: {
      ...DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG_AUTO,
      slPips: null,
      tp1Pips: null,
      tp2Enabled: false,
      tp2Pips: null,
      tp3Enabled: false,
      tp3Pips: null,
      beEnabled: false,
    },
    // Sesuai dokumentasi Grid Bot (Binance/Pionex): order berlawanan tidak boleh menutup order grid lain
    botRules: {
      ...DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES,
      autoCloseOnOppositeSignal: false,
    },
    signalTimeframes: [900],
    gridSpacing: 'arithmetic',
    gridDirection: 'neutral',
    gridRangeMode: 'auto',
    gridCount: 8,
    gridLookbackBars: 48,
    gridRangeAtrMult: 0.5,
    gridManualUpper: null,
    gridManualLower: null,
    gridStopBelowLower: true,
    gridStopAboveUpper: true,
    gridTrailEnabled: true,
    gridAutoFlipEnabled: true,
    gridFeePct: 0.02,
    gridMinProfitPct: 0.02,
    gridCooldownBars: 1,
    gridShowPreviewLines: true,
  },
};

export interface AutoSignalZoneSummary {
  indicator: AutoSignalIndicatorKey;
  label: string;
  timeframeStr?: string;
  top: number;
  bottom: number;
  formedAtSec: number;
  bbmaSignalKind?: BbmaSignalKind;
  bbmaSignalLabel?: string;
}

export interface AutoSignalConfigSnapshot {
  capturedAtSec: number;
  configHash: string;
  strategy: string;
  timeframeSec: number;
  timeframeLabel: string;
  rrRatio: AutoSignalRiskReward;
  indicatorConfig: AutoSignalIndicatorSettings;
  slTpConfig: AutoSignalSlTpConfig;
}

export interface AutoSignalItem {
  id: string;
  symbolId: string;
  symbolCode: string;
  symbolName: string;
  decimals: number;
  pipSize?: number;
  timeframeSec: number;
  timeframeLabel: string;
  side: 'BUY' | 'SELL';
  /** Candle open time where zone touch happened */
  zoneTouchTime: number;
  /** Candle open time of the closed confirmation candle */
  confirmCandleTime: number;
  /** Authentic timestamp when confirmation candle closed (non-repaint creation time) */
  createdAtSec: number;
  /** Authentic OHLC entry price */
  entryPrice: number;
  /** Stop loss price (custom pips when configured, otherwise outside indicator zone + ATR buffer) */
  slPrice: number;
  /** Original indicator zone + ATR stop loss price preserved for reverting from custom SL pips */
  autoSlPrice?: number;
  /** Optional structural target price (e.g. Daily Bias Equilibrium) preserved for reverting from custom TP pips */
  autoTpPrice?: number;
  /** Whether SL is active for this signal (default true) */
  slEnabled?: boolean;
  /** Whether TP1, TP2, TP3 are active for this signal (default true) */
  tp1Enabled?: boolean;
  tp2Enabled?: boolean;
  tp3Enabled?: boolean;
  /** Custom SL distance in pips when configured by user (null/undefined = Auto) */
  customSlPips?: number | null;
  /** Custom TP1/TP2/TP3 distance in pips when configured by user (null/undefined = Auto 1:1, 1:2, 1:3) */
  customTp1Pips?: number | null;
  customTp2Pips?: number | null;
  customTp3Pips?: number | null;
  /** Legacy single custom TP pips field */
  customTpPips?: number | null;
  /** Whether adaptive Break Even (BE) protection is enabled on this signal */
  beEnabled?: boolean;
  /** BE trigger rule mode captured for this signal */
  beTriggerMode?: AutoSignalBeTriggerMode;
  /** Price threshold that arms Break Even protection */
  beTriggerPrice?: number;
  /** Stop-loss lock price once Break Even is armed (entry + offset) */
  beLockPrice?: number;
  /** Profit-lock offset in pips once Break Even triggers (0 = Entry) */
  beOffsetPips?: number | null;
  /** Short rule summary label (e.g. '50% TP1' or 'TP1 Hit') */
  beTriggerRuleLabel?: string;
  /** True once market price has crossed beTriggerPrice */
  beTriggered?: boolean;
  /** Timestamp when Break Even was armed */
  beTriggeredAtSec?: number;
  /** Timestamp when price retraced to hit beLockPrice after Break Even armed */
  beHitAtSec?: number;
  /** ATR(14) at signal confirmation */
  atrValue: number;
  rrRatio: AutoSignalRiskReward;
  tp1Price: number;
  tp2Price: number;
  tp3Price: number;
  /** Triggered indicator zone bounds */
  zoneTop: number;
  zoneBottom: number;
  primaryIndicator: AutoSignalIndicatorKey;
  indicators: AutoSignalIndicatorKey[];
  zonesUsed: AutoSignalZoneSummary[];
  reasons: string[];
  status: AutoSignalStatus;
  activatedAtSec?: number;
  tp1HitAtSec?: number;
  tp2HitAtSec?: number;
  tp3HitAtSec?: number;
  slHitAtSec?: number;
  closedAtSec?: number;
  /** True if TP1/TP2/TP3 was achieved prior to a later SL touch */
  slHitAfterTp?: boolean;
  /** Reason this signal closed (TP/SL/BE hit, opposite signal, robot protection filter, or broker/manual close) */
  closedReason?:
    | 'tp'
    | 'sl'
    | 'be'
    | 'opposite_signal'
    | 'basket_tp'
    | 'news_filter'
    | 'broker_close'
    | 'manual_close';
  /** Execution/market price at which the signal was closed early */
  closedPrice?: number;
  /** ID of the opposite signal that triggered auto-close */
  closedBySignalId?: string;
  isClosed: boolean;
  /** Net points/pips using real OHLC levels */
  resultPips: number;
  /** Net Risk:Reward multiple realized or open milestone */
  resultR: number;
  verificationMethod: 'ltf_candles' | 'tf_candles' | 'live_tick';
  isEstimated?: boolean;
  estimateReason?: 'missing_ltf' | 'ltf_intracandle_collision';
  isHistoricalReconstruction: boolean;
  lastEvaluatedAtSec: number;
  configSnapshot?: AutoSignalConfigSnapshot;
  /** Snapshot tangga level Grid Bot saat eksekusi untuk visualisasi chart & audit */
  gridSnapshot?: AutoSignalGridSnapshot;
}

export interface AutoSignalStats {
  total: number;
  pending: number;
  running: number;
  tp1Count: number;
  tp2Count: number;
  tp3Count: number;
  tpTotalCount: number;
  beCount: number;
  slCount: number;
  closedCount: number;
  winRate: number;
  netPips: number;
  netR: number;
  profitFactor: number;
}

export interface AutoSignalTimeframeProgress {
  timeframeSec: number;
  timeframeLabel: string;
  status: 'idle' | 'loading' | 'scanning' | 'ready' | 'error';
  candleCount: number;
  firstCandleSec?: number;
  lastCandleSec?: number;
  signalsFound: number;
  lastScannedAtMs?: number;
  error?: string;
}

export interface MtAutoTradeConfig {
  enabled: boolean;
  armedAtSec: number | null;
  lotSize: number;
  slEnabled: boolean;
  autoCloseOnSignalEnd: boolean;
  autoCloseOnOppositeSignal: boolean;
}

export const DEFAULT_MT_AUTOTRADE_CONFIG: MtAutoTradeConfig = {
  enabled: false,
  armedAtSec: null,
  lotSize: 0.01,
  slEnabled: true,
  autoCloseOnSignalEnd: true,
  autoCloseOnOppositeSignal: true,
};

export interface MtAutoTradeRecord {
  signalId: string;
  accountNumber?: string;
  platform?: MetaTraderPlatform;
  broker?: string;
  primaryIndicator?: AutoSignalIndicatorKey;
  indicators?: AutoSignalIndicatorKey[];
  comment?: string;
  symbolCode: string;
  brokerSymbol: string;
  side: 'BUY' | 'SELL';
  timeframeLabel: string;
  lots: number;
  ticket?: string | number;
  positionTicket?: string | number;
  orderTicket?: string | number;
  dealTicket?: string | number;
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  status: 'pending' | 'ordered' | 'closed' | 'skipped' | 'failed';
  note: string;
  createdAtMs: number;
  closedAtMs?: number;
  manual?: boolean;
  vpsOwnership?: boolean;
}

export interface VpsOrderIntent {
  intentId: string;
  userId: string;
  signalId: string;
  setupKey: string;
  comment: string;
  brokerSymbol: string;
  side: 'BUY' | 'SELL';
  lots: number;
  primaryIndicator?: AutoSignalIndicatorKey;
  status: 'pending_send' | 'sent' | 'failed';
  ticket?: string | null;
  errorMessage?: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface VpsHostNetworkInfo {
  ip: string;
  isp?: string | null;
  org?: string | null;
  asn?: string | null;
  country?: string | null;
  countryCode?: string | null;
  region?: string | null;
  city?: string | null;
  timezone?: string | null;
  reverseDns?: string | null;
  latencyMs?: number | null;
  fetchedAtMs: number;
}

export interface VpsSystemTelemetry {
  hostname: string;
  osName: string;
  platform: string;
  arch: string;
  kernel: string;
  nodeVersion: string;
  virtualization?: string | null;
  osUptimeSec: number;
  osInstalledAtMs?: number | null;
  workerFirstStartedAtMs?: number | null;
  cpuCores: number;
  cpuModel?: string | null;
  cpuUsagePct: number;
  cpuRemainingPct: number;
  loadAvg1m: number;
  loadAvg5m: number;
  loadAvg15m: number;
  ramTotalBytes: number;
  ramUsedBytes: number;
  ramFreeBytes: number;
  ramFreePct: number;
  swapTotalBytes?: number;
  swapFreeBytes?: number;
  processRssBytes: number;
  diskTotalBytes: number | null;
  diskUsedBytes: number | null;
  diskFreeBytes: number | null;
  diskFreePct: number | null;
  dbFileSizeBytes: number;
  collectedAtMs: number;
}

export interface VpsConnectionProfile {
  host: string;
  sshPort: number;
  username: string;
  agentPort: number;
  agentToken: string;
  label: string;
  provisionedAtMs: number;
  lastSyncedAtMs?: number;
  expiresAtMs?: number | null;
  billingCycleDays?: number | null;
  osInstalledAtMs?: number | null;
  workerFirstStartedAtMs?: number | null;
  hostInfo?: VpsHostNetworkInfo | null;
}

export interface SavedVpsProfile extends VpsConnectionProfile {
  id: string;
  lastConnectedAtMs: number;
  lastMtAccountNumber?: string;
  reachableExternally?: boolean;
}

export interface VpsMtCredentialsPayload {
  platform: MetaTraderPlatform;
  accountNumber: string;
  password?: string;
  brokerName?: string;
  serverName?: string;
  host?: string;
  port?: number;
  sessionId?: string;
}

export type VpsMarketSource = 'tradingview' | 'broker';

export interface VpsActiveChartConfig {
  source: VpsMarketSource;
  symbolId: string;
  symbolCode: string;
  brokerSymbol?: string;
  granularity: number;
  mtSessionId?: string;
}

export interface VpsSubsystemHealth {
  status: 'running' | 'idle' | 'degraded' | 'stopped';
  lastActivityAtMs: number | null;
  detail?: string;
}

export interface VpsEngineHealth {
  marketData: VpsSubsystemHealth;
  indicatorEngine: VpsSubsystemHealth;
  signalEngine: VpsSubsystemHealth;
  autoTradeEngine: VpsSubsystemHealth;
}

export interface VpsCacheStats {
  cachedSeriesCount: number;
  totalCachedBars: number;
  dbEngine: 'sqlite' | 'json-wal';
  connectedClients: number;
  trackedUsers: number;
  encryptedCredentials: boolean;
}

export type PositionOwnershipType = 'robot' | 'manual' | 'unidentified';

export type PositionOwnershipSource =
  | 'position_ticket'
  | 'order_ticket_alias'
  | 'ticket_mapping'
  | 'db_record'
  | 'order_intent'
  | 'comment_v2'
  | 'comment_legacy'
  | 'heuristic_fill'
  | 'manual_comment'
  | 'unmatched';

export interface TicketMappingRecord {
  accountId: string;
  platform: MetaTraderPlatform;
  orderTicket: string;
  positionTicket: string;
  dealTicket?: string;
  signalId?: string;
  strategyId?: string;
  indicatorKey?: AutoSignalIndicatorKey;
  comment?: string;
  updatedAtMs: number;
}

export interface ReconciledPosition {
  positionTicket: string;
  orderTicket?: string;
  dealTicket?: string;
  ticket: string;
  accountId: string;
  broker: string;
  platform: MetaTraderPlatform;
  symbol: string;
  direction: 'BUY' | 'SELL';
  lot: number;
  entryPrice: number;
  currentPrice: number;
  sl: number;
  tp: number;
  floatingProfit: number;
  commission: number;
  swap: number;
  netProfit: number;
  positionStatus: 'open' | 'closed';
  ownership: PositionOwnershipType;
  ownershipSource: PositionOwnershipSource;
  strategyId?: string;
  indicatorKey?: AutoSignalIndicatorKey;
  signalId?: string;
  comment?: string;
  vpsOwnership: boolean;
  isDuplicate: boolean;
  duplicateTickets?: string[];
  openTime?: string;
  closeTime?: string;
  lastSyncAtMs: number;
}

export type VpsConnectionTierState =
  | 'CONNECTING'
  | 'CONNECTED'
  | 'DEGRADED'
  | 'RECONNECTING'
  | 'DISCONNECTED';

export interface VpsSubsystemStatuses {
  vpsServerAlive: boolean;
  vpsAgentActive: boolean;
  wsActive: boolean;
  wsState: VpsConnectionTierState;
  mtConnected: boolean;
  robotActive: boolean;
}

export interface VpsDiagnosticLogEntry {
  ts: number;
  level: 'info' | 'warn' | 'error';
  event: string;
  state: VpsConnectionTierState;
  disconnectReason?: string | null;
  wsCloseCode?: number | null;
  latencyMs?: number | null;
  httpStatus?: number | null;
  reconnectCount?: number;
  mtConnectionStatus?: VpsConnectionStatus | null;
  message: string;
}

export interface VpsConnectionDiagnostics {
  state: VpsConnectionTierState;
  mode: 'remote-vps' | 'cloud-vps' | 'offline';
  subsystems: VpsSubsystemStatuses;
  disconnectReason: string | null;
  wsCloseCode: number | null;
  lastHeartbeatAtMs: number | null;
  lastPongAtMs: number | null;
  consecutiveMissedHeartbeats: number;
  latencyMs: number | null;
  reconnectCount: number;
  maxReconnectAttempts: number;
  httpStatus: number | null;
  httpFailureCount: number;
  mtConnectionStatus: VpsConnectionStatus;
  logs: VpsDiagnosticLogEntry[];
}

export type ProtectionExecutorMode = 'vps' | 'browser' | 'paused_disconnected';

export interface ExecutionAuthorityState {
  activeExecutor: ProtectionExecutorMode;
  executorSubState?: 'live' | 'reconciling' | 'reconnecting' | 'paused_disconnected' | 'browser';
  vpsConfigured: boolean;
  vpsConnected: boolean;
  browserReadOnly: boolean;
  failoverActive: boolean;
  reconciledAfterReconnect: boolean;
  lockKey: string;
  lockOwnerId: string | null;
  fencingToken: number;
  heartbeatAtMs: number | null;
  expiresAtMs: number | null;
  reason: string;
}

export interface SyncDiagnostics {
  brokerTotalCount: number;
  robotCount: number;
  manualCount: number;
  unidentifiedCount: number;
  duplicateCount: number;
  staleRecordCount: number;
  unsyncedCount: number;
  perStrategyCounts: Partial<Record<AutoSignalIndicatorKey, { total: number; buy: number; sell: number; lots: number }>>;
  discrepancyReasons: string[];
  lastSyncAtMs: number | null;
  wsConnected?: boolean;
  wsLastMessageAtMs?: number | null;
  mtConnected: boolean;
  vpsConnected: boolean;
  activeExecutor: ProtectionExecutorMode;
  lockOwner: string | null;
  lockHeartbeatAtMs: number | null;
  reconciledAfterReconnect: boolean;
  connectionState?: VpsConnectionTierState;
  subsystems?: VpsSubsystemStatuses;
  connectionDiagnostics?: VpsConnectionDiagnostics | null;
}

export interface ProtectionExecutionHistoryEntry {
  idempotencyKey: string;
  accountId: string;
  protectionType: 'basket_tp' | 'news_close' | 'hmr_close' | 'opposite_close' | 'signal_end' | 'be_lock';
  strategyKey?: string;
  symbol?: string;
  ticketList: string[];
  status: 'pending' | 'verified_closed' | 'partial' | 'failed';
  verifiedClosedTickets: string[];
  failedTickets: string[];
  totalPips?: number;
  totalMoney?: number;
  createdAtMs: number;
  verifiedAtMs?: number | null;
  note?: string;
}

export interface UnifiedReconciliationSnapshot {
  accountId: string;
  broker: string;
  platform: MetaTraderPlatform;
  positions: ReconciledPosition[];
  staleRecordSignalIds: string[];
  ticketAliases: TicketMappingRecord[];
  categories: {
    brokerTotalCount: number;
    robotCount: number;
    manualCount: number;
    unidentifiedCount: number;
    robotBuyCount: number;
    robotSellCount: number;
  };
  perStrategyCounts: Partial<Record<AutoSignalIndicatorKey, { total: number; buy: number; sell: number; lots: number }>>;
  diagnostics: SyncDiagnostics;
  authority?: ExecutionAuthorityState;
  lastSyncAtMs: number;
  version: number;
}

export const EXPECTED_VPS_WORKER_BUILD_VERSION = 30;

export interface VpsSyncPayload {
  userId?: string;
  autoTradeConfig: MtAutoTradeConfig;
  signalScope: {
    symbolIds: string[];
  };
  slTpConfig: AutoSignalSlTpConfig;
  indicatorConfig: AutoSignalIndicatorSettings;
  smcSettings?: SmcMtfSettings;
  activeChart?: VpsActiveChartConfig;
  mtCredentials?: VpsMtCredentialsPayload | null;
  mtSessionId?: string;
  expiresAtMs?: number | null;
  billingCycleDays?: number | null;
  clientUpdatedAtMs?: number;
  clientConfigSeq?: number;
  forceSync?: boolean;
}

export type VpsConnectionStatus = 'connected' | 'disconnected' | 'reconnecting';
export type VpsMarketFeedStatus = 'live' | 'stale' | 'offline';

export interface VpsWorkerStatus {
  ok: boolean;
  service: string;
  uptimeSec: number;
  autoTradeEnabled: boolean;
  armedAtSec: number | null;
  lastScanAtMs: number | null;
  lastError: string | null;
  isScanning: boolean;
  mtConnected: boolean;
  mtAccountNumber?: string;
  mtPlatform?: MetaTraderPlatform;
  mtServerName?: string;
  mtIsInvestor?: boolean;
  mtBalance?: number;
  mtEquity?: number;
  mtCurrency?: string;
  mtOpenTradesCount: number;
  scopedSymbolIds: string[];
  slTpConfig?: AutoSignalSlTpConfig;
  indicatorConfig?: AutoSignalIndicatorSettings;
  signalConfigHash?: string;
  workerBuildVersion?: number;
  activeSignalCount: number;
  expiresAtMs?: number | null;
  billingCycleDays?: number | null;
  workerFirstStartedAtMs?: number | null;
  latencyMs?: number | null;
  hostInfo?: VpsHostNetworkInfo | null;
  systemTelemetry?: VpsSystemTelemetry | null;
  records: MtAutoTradeRecord[];
  logs: Array<{ ts: number; level: 'info' | 'warn' | 'error'; message: string }>;
  userId?: string;
  dataSource?: VpsMarketSource;
  engineHealth?: VpsEngineHealth;
  cacheStats?: VpsCacheStats;
  vpsProcessRunning?: boolean;
  brokerConnectionStatus?: VpsConnectionStatus;
  mtSessionStatus?: VpsConnectionStatus;
  marketFeedStatus?: VpsMarketFeedStatus;
  lastTickAtMs?: number | null;
  signalScannerStatus?: 'running' | 'stopped';
  autoTradeStatus?: 'enabled' | 'disabled';
  lastSignalAtMs?: number | null;
  lastOrderAtMs?: number | null;
  lastExecutionError?: string | null;
  configUpdatedAtMs?: number;
  lastClientConfigSeq?: number;
  hasPersistedConfig?: boolean;
  persistentFeedSymbols?: string[];
  reconnectBackoffSec?: number | null;
  reconciliation?: UnifiedReconciliationSnapshot | null;
  executionAuthority?: ExecutionAuthorityState | null;
  syncDiagnostics?: SyncDiagnostics | null;
  protectionExecutions?: ProtectionExecutionHistoryEntry[];
}

export type NotificationCategory = 'signal' | 'order' | 'news' | 'calendar' | 'community';

export type NotificationPriority = 'high' | 'normal';

export type NotificationDeliveryStatus =
  | 'pending'
  | 'ws_only'
  | 'queued'
  | 'sent'
  | 'retrying'
  | 'failed'
  | 'expired'
  | 'skipped';

export interface NotificationPreferences {
  userId: string;
  enabled: boolean;
  signalNewAndStatus: boolean;
  newsArticles: boolean;
  breakingNews: boolean;
  economicCalendar: boolean;
  communityReplies: boolean;
  orderEntry: boolean;
  orderSlTp: boolean;
  autoTrade: boolean;
  vpsStatus: boolean;
  sound: boolean;
  vibration: boolean;
  priority: NotificationPriority;
  communitySenderId?: string;
  communityName?: string;
  updatedAtMs: number;
}

export const DEFAULT_NOTIFICATION_PREFERENCES: Omit<NotificationPreferences, 'userId' | 'updatedAtMs'> = {
  enabled: true,
  signalNewAndStatus: true,
  newsArticles: true,
  breakingNews: true,
  economicCalendar: true,
  communityReplies: true,
  orderEntry: true,
  orderSlTp: true,
  autoTrade: true,
  vpsStatus: true,
  sound: true,
  vibration: true,
  priority: 'high',
};

export interface NotificationItem {
  id: string;
  eventId: string;
  userId: string;
  category: NotificationCategory;
  subType: string;
  title: string;
  body: string;
  deepLink: string;
  data: Record<string, any>;
  timestampMs: number;
  read: boolean;
  deliveryStatus: NotificationDeliveryStatus;
  createdAtMs: number;
}

export interface PushSubscriptionRecord {
  id: string;
  userId: string;
  endpoint: string;
  subscription: {
    endpoint: string;
    expirationTime?: number | null;
    keys: {
      p256dh: string;
      auth: string;
    };
  };
  deviceName: string;
  userAgent: string;
  platform: string;
  active: boolean;
  failureCount: number;
  lastError: string | null;
  lastSuccessAtMs: number | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface PushSubscriptionPublic {
  id: string;
  userId: string;
  endpointPreview: string;
  endpointHash?: string;
  deviceName: string;
  platform: string;
  active: boolean;
  failureCount: number;
  lastError: string | null;
  lastSuccessAtMs: number | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface NotificationQueueItem {
  id: string;
  notificationId: string;
  eventId: string;
  userId: string;
  subscriptionId: string;
  payloadJson: string;
  attempts: number;
  maxAttempts: number;
  nextAttemptAtMs: number;
  status: 'queued' | 'retrying' | 'sent' | 'failed' | 'expired';
  lastError: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface NotificationDeliveryLog {
  id?: number;
  notificationId: string;
  eventId: string;
  userId: string;
  subscriptionId: string | null;
  channel: 'push' | 'ws';
  status: 'queued' | 'sent' | 'retry' | 'failed' | 'expired' | 'skipped';
  attemptCount: number;
  statusCode?: number | null;
  errorMessage?: string | null;
  timestampMs: number;
}




