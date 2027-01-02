import { BacktestOrderType } from '../types';
import { RawAiChartDrawingCommand } from '../utils/aiChartDrawingEngine';

export type FeedSessionKey = 'asia' | 'london' | 'newyork';

export type FeedScheduleInterval =
  | 'manual'
  | 'ai_auto'
  | 'custom'
  | '1h'
  | '2h'
  | '4h'
  | '6h'
  | '8h'
  | 'session';

export type FeedCustomIntervalUnit = 'minutes' | 'hours';

export interface FeedSessionWindow {
  key: FeedSessionKey;
  label: string;
  enabled: boolean;
  startHour: number;
  startMinute: number;
  endHour: number;
  endMinute: number;
}

export interface FeedMappingSettings {
  selectedModelId: string;
  customPrompt: string;
  symbolCode: string;
  granularity: number;
  granularities: number[];
  maxBarsWindow?: number;
  interval: FeedScheduleInterval;
  customIntervalValue: number;
  customIntervalUnit: FeedCustomIntervalUnit;
  sessions: Record<FeedSessionKey, FeedSessionWindow>;
  autoUpdateEnabled: boolean;
  lastAutoRunAt: number | null;
  lastAiCheckAt?: number | null;
  lastAiDecisionReason?: string;
}

export interface FeedTakeProfitTarget {
  label: string;
  price: number;
  riskReward?: string;
}

export interface FeedExtractedSetup {
  orderType: BacktestOrderType; // BUY, SELL, BUY_LIMIT, SELL_LIMIT, BUY_STOP, SELL_STOP
  side: 'BUY' | 'SELL';
  orderMode: 'market' | 'pending';
  entryPrice: number;
  stopLoss: number | null;
  takeProfit: number | null;
  takeProfit2?: number | null;
  takeProfit3?: number | null;
  takeProfits?: FeedTakeProfitTarget[];
  riskReward?: string;
  note?: string;
}

export interface FeedKeyLevel {
  label: string;
  price: number;
  priceMax?: number;
  kind: 'support' | 'resistance' | 'pivot' | 'entry' | 'sl' | 'tp' | 'zone';
}

export interface FeedRevisionEntry {
  id: string;
  timestamp: number;
  trigger: 'initial' | 'scheduled' | 'manual';
  sessionLabel: string;
  livePrice: number;
  priceChangePct: number;
  bias: 'bullish' | 'bearish' | 'neutral';
  summary: string;
  modelName: string;
}

export type FeedContentMode = 'mapping' | 'drawing' | 'general';

export interface FeedMappingItem {
  id: string;
  contentMode?: FeedContentMode;
  title: string;
  symbolId: string;
  symbolCode: string;
  symbolName: string;
  decimals: number;
  granularity: number;
  timeframeLabel: string;
  createdAt: number;
  updatedAt: number;
  sessionKey: FeedSessionKey | 'custom';
  sessionLabel: string;
  modelId: string;
  modelName: string;
  promptUsed: string;
  bias: 'bullish' | 'bearish' | 'neutral';
  summary: string;
  fullAnalysis: string;
  entryPriceRef: number;
  latestPrice: number;
  priceRangeStartTime: number;
  priceRangeEndTime: number;
  maxBarsWindow?: number;
  rawCommands: RawAiChartDrawingCommand[];
  setup: FeedExtractedSetup | null;
  keyLevels: FeedKeyLevel[];
  revisions: FeedRevisionEntry[];
  trigger: 'manual' | 'scheduled';
  updateCount: number;
  boostCount: number;
  boostedByMe?: boolean;
}

export interface CorrelatedAssetConfig {
  code: string;
  label: string;
  relationship: 'positive' | 'inverse' | 'context';
  note: string;
}

export interface CorrelatedAssetLiveQuote {
  code: string;
  label: string;
  relationship: 'positive' | 'inverse' | 'context';
  note: string;
  price: number | null;
  changePct: number | null;
  direction: 'up' | 'down' | 'flat';
  alignment: 'searah' | 'berlawanan' | 'netral' | 'menunggu';
  updatedAt: number | null;
}

export interface FeedWindowBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}
