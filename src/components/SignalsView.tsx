import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AutoSignalBbmaConfig,
  AutoSignalBeTriggerMode,
  AutoSignalBotExecutionRules,
  AutoSignalIndicatorKey,
  AutoSignalIndicatorSettings,
  AutoSignalItem,
  AutoSignalSlTpConfig,
  AutoSignalStats,
  DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES,
  DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS,
  DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
  EXPECTED_VPS_WORKER_BUILD_VERSION,
  InstitutionalSidewaysSensitivity,
  JournalAccountSession,
  JournalAccountSummary,
  JournalBrokerSymbol,
  JournalPendingOrder,
  JournalTrade,
  MtAutoTradeRecord,
  SymbolInfo,
  TradingAccountMode,
} from '../types';
import {
  ALL_SYMBOLS,
  buildBrokerSymbolInfo,
  findAnySymbol,
  resolveCanonicalSymbolCode,
} from '../constants/symbols';
import {
  ALL_SCAN_TIMEFRAMES,
  autoSignalService,
  AutoSignalServiceSnapshot,
  DEFAULT_SCAN_SYMBOL_CODES,
  HistoryPeriodMode,
  PeriodCoverageSnapshot,
} from '../services/autoSignalService';
import { journalService, JournalLoadingState } from '../services/journalService';
import { mtAutoTradeService, MtAutoTradeSnapshot } from '../services/mtAutoTradeService';
import { vpsAutoTradeService, VpsServiceSnapshot } from '../services/vpsAutoTradeService';
import {
  areIndicatorSubConfigsEqual,
  collectStrategySymbolIds,
  computePricePips,
  doesSignalMatchIndicatorConfig,
  formatSignalTimeframeLabel,
  getDefaultSlTpConfigForSymbol,
  getPipMultiplier,
  getStrategyBotRules,
  getStrategySlTpConfig,
  getStrategySymbolId,
  isIndicatorActiveOnTimeframe,
  isSignalMatchingUserConfig,
  normalizeIndicatorSettings,
} from '../services/autoSignalEngine';
import {
  isBotOrderComment,
  isBrokerTradeConsistentWithSignal,
  isRecordScopedToSignalAndAccount,
  matchesBotOrderComment,
  parseTradeTimeSec,
} from '../services/botOrderMatcher';
import {
  isStopGridOrderComment,
  stopGridBotService,
  StopGridServiceSnapshot,
} from '../services/stopGridBotService';
import {
  evaluateInstitutionalSidewaysGuard,
  getInstitutionalSpreadBaseline,
} from '../services/institutionalRobotGuard';
import { marketPriceService, MarketTicker } from '../services/marketPriceService';
import { BTN_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import {
  ProfessionalSelect,
} from './ProfessionalSelect';
import { NumberStepper } from './settings/SettingsControls';
import { VpsSettingsPage } from './VpsSettingsPage';
import { MetaTraderSettingsPage } from './MetaTraderSettingsPage';
import { MetaTraderIcon } from './MetaTraderIcon';
import { MasterFxBrandLogo } from './MasterFxBrandLogo';
import {
  HistoryOutcomeFilter,
  SignalGrowthChartCard,
} from './SignalGrowthChartCard';
import {
  DataSamplingInfoCard,
  SignalHistoryPeriodBar,
} from './SignalHistoryPeriodPanel';
import { SignalIndicatorDetailHub } from './SignalIndicatorDetailHub';
import {
  StopGridStrategyCard,
  StopGridStrategyDetailPage,
} from './StopGridStrategyPanel';
import {
  BbmaHelpId,
  BbmaTooltipContext,
  BbmaTooltipPanel,
  BbmaTooltipTrigger,
} from './BbmaSettingTooltip';
import {
  IndicatorCardEquityGraph,
  IndicatorEquityPoint,
} from './IndicatorCardEquityGraph';
import { PairIcon } from './PairIcon';
import { InstrumentPickerModal } from './InstrumentPickerModal';
import { RobotRiskConfirmModal } from './RobotRiskConfirmModal';
import {
  SignalsCardListSkeleton,
  SkeletonBox,
  SkeletonLine,
} from './SkeletonLoader';
import {
  BarChart2,
  Bot,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileText,
  Play,
  Power,
  RefreshCw,
  RotateCcw,
  Server,
  Settings,
  Target,
  X,
} from 'lucide-react';

export interface SignalsViewProps {
  isActive: boolean;
  currentSymbol: SymbolInfo;
  availableSymbols?: SymbolInfo[];
  isLoadingSymbols?: boolean;
  tradingMode?: TradingAccountMode;
  onOpenSignalOnChart: (signal: AutoSignalItem) => void;
  deepLinkRequest?: {
    view?: 'vps' | 'main';
    signalId?: string;
    nonce: number;
  } | null;
}

type SignalPageScreen =
  | 'main'
  | 'history'
  | 'history_settings'
  | 'settings'
  | 'indicator_edit'
  | 'stop_grid_edit'
  | 'bot_settings'
  | 'vps_settings'
  | 'mt_settings';
type SettingsPickerType = 'symbol' | null;

function formatStrategyTimeframeSummary(tfs: number[]): string {
  if (!Array.isArray(tfs) || tfs.length === 0) return 'Semua TF';
  const sorted = [...tfs].sort((a, b) => a - b);
  if (sorted.length <= 3) {
    return sorted.map((sec) => formatSignalTimeframeLabel(sec)).join(' · ');
  }
  return `${sorted
    .slice(0, 2)
    .map((sec) => formatSignalTimeframeLabel(sec))
    .join(' · ')} +${sorted.length - 2}`;
}

function formatSignalTimeframeSummary(tfs: number[]): string {
  if (!Array.isArray(tfs) || tfs.length === 0) return 'Semua TF';
  const sorted = [...tfs].sort((a, b) => a - b);
  if (sorted.length <= 3) {
    return sorted.map((sec) => formatSignalTimeframeLabel(sec)).join(', ');
  }
  return `${sorted
    .slice(0, 2)
    .map((sec) => formatSignalTimeframeLabel(sec))
    .join(', ')} +${sorted.length - 2}`;
}

const SIGNAL_INDICATOR_META: Record<
  AutoSignalIndicatorKey,
  {
    title: string;
    shortTitle: string;
    badge: string;
    subtitle: string;
  }
> = {
  bbma: {
    title: 'BBMA OMA ALLY',
    shortTitle: 'BBMA Oma Ally',
    badge: 'BB 20 · MA 5/10 · EMA 50',
    subtitle: 'Siklus Extreme, MHV, CSAK, Momentum & Reentry MTF',
  },
};

const SIGNAL_INDICATOR_ORDER: AutoSignalIndicatorKey[] = ['bbma'];

const INDICATOR_LABELS: Record<AutoSignalIndicatorKey, string> = {
  bbma: 'BBMA Oma Ally',
};

const INDICATOR_SHORT_BADGES: Record<AutoSignalIndicatorKey, string> = {
  bbma: 'BBMA',
};

const INITIAL_VISIBLE_CARDS = 5;
const SCROLL_LOAD_STEP = 5;
const DEFAULT_SIGNAL_SYMBOL_ID = 'bq_XAUUSD';
const DEFAULT_SIGNAL_INDICATOR_FILTERS: AutoSignalIndicatorKey[] = ['bbma'];

const VALID_INDICATORS = new Set<AutoSignalIndicatorKey>(['bbma']);

const SHORT_MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const FULL_MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function formatIndoNumber(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '-';
  const safeDec = Math.max(0, Math.min(8, decimals));
  const fixed = Math.abs(value).toFixed(safeDec);
  const [intPart, fracPart] = fixed.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const sign = value < 0 ? '-' : '';
  return fracPart !== undefined ? `${sign}${formattedInt},${fracPart}` : `${sign}${formattedInt}`;
}

function formatSignedPips(pips: number, decimals = 1): string {
  if (!Number.isFinite(pips)) return '0';
  const rounded = Math.abs(pips) >= 100 && decimals === 0 ? Math.round(pips) : pips;
  const dec = Number.isInteger(rounded) && Math.abs(rounded) >= 100 ? 0 : decimals;
  const formatted = formatIndoNumber(Math.abs(rounded), dec);
  if (rounded > 0) return `+${formatted}`;
  if (rounded < 0) return `-${formatted}`;
  return formatted;
}

function formatShortIndoDateTime(epochSec: number): string {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return '-';
  const d = new Date(epochSec * 1000);
  const day = d.getDate();
  const mon = SHORT_MONTHS_ID[d.getMonth()] || '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${mon} ${hh}:${mm}`;
}

function formatFullIndoDate(epochSec: number): string {
  const d = new Date(epochSec * 1000);
  return `${d.getDate()} ${FULL_MONTHS_ID[d.getMonth()] || ''} ${d.getFullYear()}`;
}

function getStatusPillDisplay(sig: AutoSignalItem): {
  label: string;
  toneClass: string;
} {
  if (sig.status === 'TP1' || sig.status === 'TP2' || sig.status === 'TP3') {
    const pipsText = formatSignedPips(sig.resultPips, 1);
    const activeTpCount =
      (sig.tp1Enabled !== false ? 1 : 0) +
      (sig.tp2Enabled !== false ? 1 : 0) +
      (sig.tp3Enabled !== false ? 1 : 0);
    const isSingleTp = activeTpCount === 1;
    if (sig.closedReason === 'be') {
      return {
        label: isSingleTp ? `HIT · BE (${pipsText})` : `${sig.status} · BE (${pipsText})`,
        toneClass: 'fintech-badge-green',
      };
    }
    if (!sig.isClosed && sig.beTriggered) {
      return {
        label: isSingleTp ? `HIT · BE (${pipsText})` : `${sig.status} · BE (${pipsText})`,
        toneClass: 'fintech-badge-green',
      };
    }
    return {
      label: isSingleTp ? `HIT (${pipsText})` : `${sig.status} HIT (${pipsText})`,
      toneClass:
        'fintech-badge-green',
    };
  }
  if (sig.status === 'SL') {
    const pipsText = formatSignedPips(sig.resultPips, 1);
    return {
      label: `SL HIT (${pipsText})`,
      toneClass:
        'fintech-badge-red',
    };
  }
  if (sig.status === 'RUNNING') {
    if (sig.closedReason === 'be') {
      const pipsText = sig.resultPips === 0 ? '0' : formatSignedPips(sig.resultPips, 1);
      return {
        label: `BE (${pipsText})`,
        toneClass:
          sig.resultPips > 0
            ? 'fintech-badge-green'
            : 'fintech-badge bg-[#f59e0b]/12 border-[#d97706]/30 text-[#b45309] dark:bg-[#fbbf24]/12 dark:border-[#fbbf24]/30 dark:text-[#fbbf24]',
      };
    }
    if (sig.isClosed) {
      const pipsText = formatSignedPips(sig.resultPips, 1);
      return {
        label: `CLOSED (${pipsText})`,
        toneClass: sig.resultPips >= 0 ? 'fintech-badge-green' : 'fintech-badge-red',
      };
    }
    return {
      label: sig.beTriggered ? 'ACTIVE · BE' : 'ACTIVE',
      toneClass:
        'fintech-badge-green',
    };
  }
  if (sig.isClosed) {
    return {
      label: 'CLOSED (0)',
      toneClass:
        'fintech-badge text-[#544d42] dark:text-[#a69e91]',
    };
  }
  return {
    label: 'PENDING',
    toneClass:
      'fintech-badge text-[#544d42] dark:text-[#a69e91]',
  };
}

function formatReasonDescription(reason: string): string {
  return reason
    .replace(/\s*\bSMA\s*20\b/gi, '')
    .replace(/^Sentuh Order Block\b/i, 'Reaksi Zona Order Block')
    .replace(/^Sentuh Zona\b/i, 'Reaksi Zona')
    .replace(/^Sentuh OCL\b/i, 'Reaksi Level OCL')
    .replace(/^Sentuh Area\b/i, 'Reaksi Area')
    .replace(/^SL Invalid Indikator\b/i, 'Batas Invalidasi Pola')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const TAPERED_ORBITAL_SEGMENTS = 26;
const TAPERED_ORBITAL_ARC_RAD = Math.PI * 1.55; // ~279deg graceful comet tail

function buildTaperedOrbitalSlices(
  radius: number,
  maxThickness: number,
  tone: 'green' | 'orange' = 'green'
) {
  const slices: Array<{ d: string; opacity: number; fill: string }> = [];
  const minW = 0.35;
  for (let i = 0; i < TAPERED_ORBITAL_SEGMENTS; i++) {
    const t0 = i / TAPERED_ORBITAL_SEGMENTS;
    const t1 = Math.min(1, (i + 1.06) / TAPERED_ORBITAL_SEGMENTS); // slight overlap eliminates seams
    const a0 = t0 * TAPERED_ORBITAL_ARC_RAD;
    const a1 = t1 * TAPERED_ORBITAL_ARC_RAD;
    const w0 = minW + (maxThickness - minW) * Math.pow(t0, 1.65);
    const w1 = minW + (maxThickness - minW) * Math.pow(t1, 1.65);

    const x0Out = (50 + (radius + w0 * 0.5) * Math.cos(a0)).toFixed(2);
    const y0Out = (50 + (radius + w0 * 0.5) * Math.sin(a0)).toFixed(2);
    const x1Out = (50 + (radius + w1 * 0.5) * Math.cos(a1)).toFixed(2);
    const y1Out = (50 + (radius + w1 * 0.5) * Math.sin(a1)).toFixed(2);
    const x1In = (50 + (radius - w1 * 0.5) * Math.cos(a1)).toFixed(2);
    const y1In = (50 + (radius - w1 * 0.5) * Math.sin(a1)).toFixed(2);
    const x0In = (50 + (radius - w0 * 0.5) * Math.cos(a0)).toFixed(2);
    const y0In = (50 + (radius - w0 * 0.5) * Math.sin(a0)).toFixed(2);

    const tMid = (t0 + t1) * 0.5;
    const opacity = Number((0.03 + 0.97 * Math.pow(tMid, 1.45)).toFixed(3));
    const fill =
      tone === 'orange'
        ? tMid > 0.85
          ? '#fb923c'
          : tMid > 0.55
            ? '#f97316'
            : '#ea580c'
        : tMid > 0.85
          ? '#34d399'
          : tMid > 0.55
            ? '#10b981'
            : '#059669';

    slices.push({
      d: `M ${x0Out} ${y0Out} L ${x1Out} ${y1Out} L ${x1In} ${y1In} L ${x0In} ${y0In} Z`,
      opacity,
      fill,
    });
  }
  const headAngle = TAPERED_ORBITAL_ARC_RAD;
  const headX = Number((50 + radius * Math.cos(headAngle)).toFixed(2));
  const headY = Number((50 + radius * Math.sin(headAngle)).toFixed(2));
  return { slices, headX, headY, headRadius: maxThickness * 0.5 };
}

const TaperedOrbitalRing: React.FC<{
  radius?: number;
  maxThickness?: number;
  durationSec?: number;
  tone?: 'green' | 'orange';
  className?: string;
}> = ({ radius = 46, maxThickness = 7.5, durationSec = 2.2, tone = 'green', className = '' }) => {
  const resolvedTone: 'green' | 'orange' = tone === 'orange' ? 'orange' : 'green';
  const { slices, headX, headY, headRadius } = React.useMemo(
    () => buildTaperedOrbitalSlices(radius, maxThickness, resolvedTone),
    [radius, maxThickness, resolvedTone]
  );
  const trackStroke = resolvedTone === 'orange' ? '#ea580c' : '#089981';
  const headFill = resolvedTone === 'orange' ? '#fb923c' : '#34d399';
  const coreFill = resolvedTone === 'orange' ? '#ffedd5' : '#ecfdf5';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 w-full h-full ${className}`}
    >
      {/* Subtle static orbital track */}
      <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full">
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke={trackStroke}
          strokeWidth="1"
          strokeOpacity="0.18"
        />
      </svg>
      {/* Rotating tapered comet ring: thick rounded leading head -> razor-thin tail */}
      <svg
        viewBox="0 0 100 100"
        className="absolute inset-0 w-full h-full animate-spin will-change-transform"
        style={{ animationDuration: `${durationSec}s` }}
      >
        {slices.map((s, idx) => (
          <path key={idx} d={s.d} fill={s.fill} fillOpacity={s.opacity} />
        ))}
        <circle cx={headX} cy={headY} r={headRadius} fill={headFill} />
        <circle cx={headX} cy={headY} r={headRadius * 0.45} fill={coreFill} fillOpacity="0.92" />
      </svg>
    </div>
  );
};

export const SignalsView: React.FC<SignalsViewProps> = ({
  isActive,
  currentSymbol,
  availableSymbols,
  isLoadingSymbols = false,
  tradingMode,
  onOpenSignalOnChart,
  deepLinkRequest = null,
}) => {
  const [snapshot, setSnapshot] = useState<AutoSignalServiceSnapshot>(() =>
    autoSignalService.getSnapshot()
  );
  const [mtSession, setMtSession] = useState<JournalAccountSession | null>(() =>
    journalService.getSession()
  );
  const [mtSummary, setMtSummary] = useState<JournalAccountSummary | null>(() =>
    journalService.getLatestSummary()
  );
  const [mtOpenTrades, setMtOpenTrades] = useState<JournalTrade[]>(() =>
    journalService.getLatestOpenTrades()
  );
  const [mtPendingOrders, setMtPendingOrders] = useState<JournalPendingOrder[]>(() =>
    journalService.getLatestPendingOrders()
  );
  const [mtClosedTrades, setMtClosedTrades] = useState<JournalTrade[]>(() =>
    journalService.getLatestClosedTrades()
  );
  const [isMtOrdersVerified, setIsMtOrdersVerified] = useState<boolean>(() =>
    journalService.hasVerifiedOrders()
  );
  const [isMtOpenTradesVerified, setIsMtOpenTradesVerified] = useState<boolean>(() =>
    journalService.hasVerifiedOpenTrades()
  );
  const [brokerRawSymbols, setBrokerRawSymbols] = useState<JournalBrokerSymbol[]>(() =>
    journalService.getBrokerSymbols()
  );
  const [mtLoadingState, setMtLoadingState] = useState<JournalLoadingState>(() =>
    journalService.getLoadingState()
  );
  const [journalTradingMode, setJournalTradingMode] = useState<TradingAccountMode>(() =>
    journalService.getTradingMode()
  );
  const [mtSnapshot, setMtSnapshot] = useState<MtAutoTradeSnapshot>(() =>
    mtAutoTradeService.getSnapshot()
  );
  const [vpsSnapshot, setVpsSnapshot] = useState<VpsServiceSnapshot>(() =>
    vpsAutoTradeService.getSnapshot()
  );
  const [stopGridSnapshot, setStopGridSnapshot] = useState<StopGridServiceSnapshot>(() =>
    stopGridBotService.getSnapshot()
  );
  const [symbolPickerTarget, setSymbolPickerTarget] = useState<'indicator' | 'stop_grid'>('indicator');
  const [mtManualBusyId, setMtManualBusyId] = useState<string | null>(null);
  const [heroTickerPrice, setHeroTickerPrice] = useState<number | null>(null);
  const [mtQuoteTickSeq, setMtQuoteTickSeq] = useState(0);
  const [sidewaysPreviewTick, setSidewaysPreviewTick] = useState(0);
  const [screen, setScreen] = useState<SignalPageScreen>('main');
  const [editingIndicator, setEditingIndicator] = useState<AutoSignalIndicatorKey>('bbma');
  const [activeBbmaHelpId, setActiveBbmaHelpId] = useState<BbmaHelpId | null>(null);
  const toggleBbmaHelp = (id: BbmaHelpId) => {
    setActiveBbmaHelpId((prev) => (prev === id ? null : id));
  };
  const [isResettingIndicator, setIsResettingIndicator] = useState(false);
  const [returnScreen, setReturnScreen] = useState<'main' | 'history'>('main');
  const [mtReturnScreen, setMtReturnScreen] = useState<
    'main' | 'history' | 'bot_settings' | 'vps_settings'
  >('bot_settings');
  const [showRobotRiskConfirm, setShowRobotRiskConfirm] = useState(false);

  const initialSymbolId =
    availableSymbols && availableSymbols.length > 0
      ? (findAnySymbol(currentSymbol.code, availableSymbols) || availableSymbols[0]).id
      : currentSymbol.isBrokerLive
        ? currentSymbol.id
        : DEFAULT_SIGNAL_SYMBOL_ID;

  const [historyOutcomeFilter, setHistoryOutcomeFilter] =
    useState<HistoryOutcomeFilter>('all');
  const [historyPeriodMode, setHistoryPeriodMode] =
    useState<HistoryPeriodMode>('daily');
  const [historyCustomStartDate, setHistoryCustomStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 6);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  });
  const [historyCustomEndDate, setHistoryCustomEndDate] = useState<string>(() => {
    const d = new Date();
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  });
  const [periodCoverageSnap, setPeriodCoverageSnap] =
    useState<PeriodCoverageSnapshot | null>(null);
  const [periodCoverageRefreshTick, setPeriodCoverageRefreshTick] = useState(0);
  const periodCoverageForceRef = useRef(false);
  const [expandedSignalId, setExpandedSignalId] = useState<string | null>(null);
  const [actionChoiceSignalId, setActionChoiceSignalId] = useState<string | null>(null);
  const [heroActionMode, setHeroActionMode] = useState<'idle' | 'choices' | 'detail'>('idle');
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_CARDS);
  const [activePicker, setActivePicker] = useState<SettingsPickerType>(null);
  const initialEditingSlTp = getStrategySlTpConfig(
    snapshot.indicatorConfig,
    'bbma',
    snapshot.slTpConfig
  );
  const [slPipsDraft, setSlPipsDraft] = useState<string>(() =>
    initialEditingSlTp.slPips ? String(initialEditingSlTp.slPips) : ''
  );
  const [tp1PipsDraft, setTp1PipsDraft] = useState<string>(() =>
    initialEditingSlTp.tp1Pips ? String(initialEditingSlTp.tp1Pips) : ''
  );
  const [tp2PipsDraft, setTp2PipsDraft] = useState<string>(() =>
    initialEditingSlTp.tp2Pips ? String(initialEditingSlTp.tp2Pips) : ''
  );
  const [tp3PipsDraft, setTp3PipsDraft] = useState<string>(() =>
    initialEditingSlTp.tp3Pips ? String(initialEditingSlTp.tp3Pips) : ''
  );
  const [bePctDraft, setBePctDraft] = useState<string>(() =>
    initialEditingSlTp.beTriggerPct
      ? String(initialEditingSlTp.beTriggerPct)
      : String(DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.beTriggerPct ?? 20)
  );
  const [beTrigPipsDraft, setBeTrigPipsDraft] = useState<string>(() =>
    initialEditingSlTp.beTriggerPips ? String(initialEditingSlTp.beTriggerPips) : ''
  );
  const [beOffsetDraft, setBeOffsetDraft] = useState<string>(() =>
    initialEditingSlTp.beOffsetPips && initialEditingSlTp.beOffsetPips > 0
      ? String(initialEditingSlTp.beOffsetPips)
      : ''
  );
  const [maxSpreadDraft, setMaxSpreadDraft] = useState<string>(() => {
    const r = getStrategyBotRules(snapshot.indicatorConfig, 'bbma', mtSnapshot.config);
    return r.maxSpreadPips && r.maxSpreadPips > 0 ? String(r.maxSpreadPips) : '';
  });

  const rootContainerRef = React.useRef<HTMLDivElement | null>(null);
  const scrollContainerRef = React.useRef<HTMLDivElement | null>(null);
  const savedScrollTopByScreenRef = React.useRef<Partial<Record<SignalPageScreen, number>>>({});
  const prevScreenRef = React.useRef<SignalPageScreen>(screen);
  const loadMoreSentinelRef = React.useRef<HTMLDivElement | null>(null);
  const hasScrolledRef = React.useRef<boolean>(false);
  const lastLoadMoreTsRef = React.useRef<number>(0);
  const heroSymbolIdRef = React.useRef<string | null>(null);
  const consumedDeepLinkRef = React.useRef<number>(0);

  useEffect(() => {
    if (!deepLinkRequest || !deepLinkRequest.nonce) return;
    if (consumedDeepLinkRef.current === deepLinkRequest.nonce) return;
    consumedDeepLinkRef.current = deepLinkRequest.nonce;
    if (deepLinkRequest.view === 'vps') {
      setScreen('vps_settings');
      return;
    }
    setScreen('main');
    if (deepLinkRequest.signalId) {
      setExpandedSignalId(deepLinkRequest.signalId);
      setVisibleCount((prev) => Math.max(prev, 25));
    }
  }, [deepLinkRequest]);
  const slTpCommitTimerRef = React.useRef<number | null>(null);
  const slTpCommitTargetIndRef = React.useRef<AutoSignalIndicatorKey>(editingIndicator);
  const editingIndicatorRef = React.useRef<AutoSignalIndicatorKey>(editingIndicator);
  editingIndicatorRef.current = editingIndicator;
  const lastDraftContextKeyRef = React.useRef<string>('');
  const indicatorRescanTimerRef = React.useRef<number | null>(null);
  const indicatorNeedsRescanRef = React.useRef<boolean>(false);
  const focusedFieldRef = React.useRef<
    Record<'sl' | 'tp1' | 'tp2' | 'tp3' | 'bePct' | 'beTrigPips' | 'beOffset' | 'maxSpread', boolean>
  >({
    sl: false,
    tp1: false,
    tp2: false,
    tp3: false,
    bePct: false,
    beTrigPips: false,
    beOffset: false,
    maxSpread: false,
  });
  const draftsRef = React.useRef<
    Record<'sl' | 'tp1' | 'tp2' | 'tp3' | 'bePct' | 'beTrigPips' | 'beOffset', string>
  >({
    sl: slPipsDraft,
    tp1: tp1PipsDraft,
    tp2: tp2PipsDraft,
    tp3: tp3PipsDraft,
    bePct: bePctDraft,
    beTrigPips: beTrigPipsDraft,
    beOffset: beOffsetDraft,
  });
  draftsRef.current = {
    sl: slPipsDraft,
    tp1: tp1PipsDraft,
    tp2: tp2PipsDraft,
    tp3: tp3PipsDraft,
    bePct: bePctDraft,
    beTrigPips: beTrigPipsDraft,
    beOffset: beOffsetDraft,
  };

  useEffect(() => {
    return () => {
      if (slTpCommitTimerRef.current !== null) {
        clearTimeout(slTpCommitTimerRef.current);
        slTpCommitTimerRef.current = null;
        const parseOnUnmount = (raw: string): number | null => {
          const cleaned = raw.trim().replace(',', '.');
          if (!cleaned) return null;
          const n = Number(cleaned);
          return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : null;
        };
        const parsePctOnUnmount = (raw: string): number => {
          const cleaned = raw.trim().replace(',', '.');
          const n = Number(cleaned);
          if (!Number.isFinite(n) || n <= 0) {
            return DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.beTriggerPct ?? 20;
          }
          return Math.max(5, Math.min(95, Math.round(n)));
        };
        const parseOffsetOnUnmount = (raw: string): number => {
          const cleaned = raw.trim().replace(',', '.');
          if (!cleaned) return 0;
          const n = Number(cleaned);
          if (!Number.isFinite(n) || n <= 0) return 0;
          return Math.min(500, Math.round(n * 10) / 10);
        };
        const targetInd = slTpCommitTargetIndRef.current || editingIndicatorRef.current;
        const latestDrafts = draftsRef.current;
        const baseCfg = getStrategySlTpConfig(
          autoSignalService.getIndicatorConfig(),
          targetInd,
          autoSignalService.getSlTpConfig()
        );
        autoSignalService.setIndicatorConfig({
          [targetInd]: {
            slTpConfig: {
              ...baseCfg,
              slPips: parseOnUnmount(latestDrafts.sl),
              tp1Pips: parseOnUnmount(latestDrafts.tp1),
              tp2Pips: parseOnUnmount(latestDrafts.tp2),
              tp3Pips: parseOnUnmount(latestDrafts.tp3),
              beTriggerPct: parsePctOnUnmount(latestDrafts.bePct),
              beTriggerPips: parseOnUnmount(latestDrafts.beTrigPips),
              beOffsetPips: parseOffsetOnUnmount(latestDrafts.beOffset),
            },
          },
        });
      }
      if (indicatorRescanTimerRef.current !== null) {
        clearTimeout(indicatorRescanTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isActive) return;
    setSnapshot(autoSignalService.getSnapshot());
    const unsubSignals = autoSignalService.subscribe((next) => {
      setSnapshot(next);
    });
    const unsubStopGrid = stopGridBotService.subscribe((next) => {
      setStopGridSnapshot(next);
    });
    return () => {
      unsubSignals();
      unsubStopGrid();
    };
  }, [isActive]);

  useEffect(() => {
    const syncMt = () => {
      const nextSession = journalService.getSession();
      setMtSession(nextSession);
      setMtSummary(journalService.getLatestSummary());
      setMtOpenTrades(journalService.getLatestOpenTrades());
      setMtPendingOrders(journalService.getLatestPendingOrders());
      setMtClosedTrades(journalService.getLatestClosedTrades());
      setIsMtOrdersVerified(
        nextSession ? journalService.hasVerifiedOrders(nextSession.accountNumber) : false
      );
      setIsMtOpenTradesVerified(
        nextSession ? journalService.hasVerifiedOpenTrades(nextSession.accountNumber) : false
      );
      setBrokerRawSymbols(journalService.getBrokerSymbols());
      setMtLoadingState(journalService.getLoadingState(nextSession?.accountNumber));
      setJournalTradingMode(journalService.getTradingMode());
    };
    syncMt();
    const unsubJournal = journalService.subscribeState(syncMt);
    const unsubJournalQuote = journalService.onQuoteTick(() => {
      setMtQuoteTickSeq((v) => (v + 1) % 1_000_000);
    });
    const unsubAuto = mtAutoTradeService.subscribe((next) => {
      setMtSnapshot(next);
    });
    const unsubVps = vpsAutoTradeService.subscribe((next) => {
      setVpsSnapshot(next);
    });
    return () => {
      unsubJournal();
      unsubJournalQuote();
      unsubAuto();
      unsubVps();
    };
  }, []);

  // Actively verify real MetaTrader open positions, pending orders, and closed history
  useEffect(() => {
    if (!isActive || !mtSession) return;
    let cancelled = false;
    const verifyMetaTraderAccountOrders = async (force: boolean) => {
      if (cancelled || journalService.isOrderInFlight()) return;
      await journalService.syncAll(force).catch(() => null);
    };

    void verifyMetaTraderAccountOrders(false);

    const timer = window.setInterval(() => {
      void verifyMetaTraderAccountOrders(false);
    }, 25_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isActive, mtSession?.sessionId, mtSession?.accountNumber]);

  // Dismiss mobile keyboard / browser autofill accessory bar when switching subpages or tabs
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const active = document.activeElement as HTMLElement | null;
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
      active.blur();
    }
  }, [isActive, screen]);

  const prevMtOpenCountRef = useRef<number>(mtOpenTrades.length);
  useEffect(() => {
    const prevCount = prevMtOpenCountRef.current;
    prevMtOpenCountRef.current = mtOpenTrades.length;
    if (isActive && mtSession && mtOpenTrades.length < prevCount && !journalService.isOrderInFlight()) {
      void journalService.fetchOrders(undefined, undefined, false).catch(() => null);
    }
  }, [isActive, mtSession?.sessionId, mtOpenTrades.length]);

  const brokerAccountSymbols = useMemo(
    () => brokerRawSymbols.map((item) => buildBrokerSymbolInfo(item)),
    [brokerRawSymbols]
  );

  const effectiveTradingMode = tradingMode ?? journalTradingMode;
  const isBrokerSymbolsActive = Boolean(
    effectiveTradingMode === 'metatrader' && mtSession && brokerAccountSymbols.length > 0
  );

  const accountSymbols = useMemo(() => {
    if (availableSymbols && availableSymbols.length > 0) {
      return availableSymbols;
    }
    if (isBrokerSymbolsActive) {
      return brokerAccountSymbols;
    }
    if (currentSymbol.isBrokerLive && effectiveTradingMode === 'metatrader') {
      return [currentSymbol, ...ALL_SYMBOLS.filter((s) => s.id !== currentSymbol.id)];
    }
    return ALL_SYMBOLS;
  }, [availableSymbols, isBrokerSymbolsActive, brokerAccountSymbols, currentSymbol, effectiveTradingMode]);

  const defaultSignalSymbolId = useMemo(() => {
    const matched =
      accountSymbols.find((s) => s.id === currentSymbol.id) ||
      findAnySymbol(currentSymbol.code, accountSymbols) ||
      findAnySymbol('XAUUSD', accountSymbols) ||
      accountSymbols[0];
    return matched ? matched.id : DEFAULT_SIGNAL_SYMBOL_ID;
  }, [accountSymbols, currentSymbol]);

  useEffect(() => {
    autoSignalService.setAvailableSymbols(accountSymbols);
  }, [accountSymbols]);

  const resolveStrategySymbol = React.useCallback(
    (key: AutoSignalIndicatorKey, indCfg = snapshot.indicatorConfig): SymbolInfo => {
      const symId = getStrategySymbolId(indCfg, key, defaultSignalSymbolId);
      return (
        accountSymbols.find((s) => s.id === symId) ||
        findAnySymbol(symId, accountSymbols) ||
        accountSymbols.find((s) => s.id === defaultSignalSymbolId) ||
        accountSymbols.find((s) => s.id === currentSymbol.id) ||
        accountSymbols[0] ||
        currentSymbol
      );
    },
    [accountSymbols, defaultSignalSymbolId, currentSymbol, snapshot.indicatorConfig]
  );

  const editingStrategySymbol = useMemo(
    () => resolveStrategySymbol(editingIndicator, snapshot.indicatorConfig),
    [resolveStrategySymbol, editingIndicator, snapshot.indicatorConfig]
  );

  const editingStrategySlTp = useMemo(
    () =>
      getStrategySlTpConfig(
        snapshot.indicatorConfig,
        editingIndicator,
        snapshot.slTpConfig,
        editingStrategySymbol.code
      ),
    [snapshot.indicatorConfig, editingIndicator, snapshot.slTpConfig, editingStrategySymbol.code]
  );

  const editingStrategyBotRules = useMemo(
    () =>
      getStrategyBotRules(
        snapshot.indicatorConfig,
        editingIndicator,
        mtSnapshot.config
      ),
    [snapshot.indicatorConfig, editingIndicator, mtSnapshot.config]
  );

  useEffect(() => {
    const contextKey = `${screen === 'indicator_edit' ? 'edit' : 'other'}:${editingIndicator}`;
    const switchedContext = lastDraftContextKeyRef.current !== contextKey;
    if (switchedContext) {
      lastDraftContextKeyRef.current = contextKey;
      focusedFieldRef.current = {
        sl: false,
        tp1: false,
        tp2: false,
        tp3: false,
        bePct: false,
        beTrigPips: false,
        beOffset: false,
        maxSpread: false,
      };
    }

    const cfg = editingStrategySlTp;
    if (switchedContext || !focusedFieldRef.current.sl) {
      const nextStr = cfg.slPips ? String(cfg.slPips) : '';
      setSlPipsDraft((prev) => (prev === nextStr ? prev : nextStr));
    }
    if (switchedContext || !focusedFieldRef.current.tp1) {
      const nextStr = cfg.tp1Pips ? String(cfg.tp1Pips) : '';
      setTp1PipsDraft((prev) => (prev === nextStr ? prev : nextStr));
    }
    if (switchedContext || !focusedFieldRef.current.tp2) {
      const nextStr = cfg.tp2Pips ? String(cfg.tp2Pips) : '';
      setTp2PipsDraft((prev) => (prev === nextStr ? prev : nextStr));
    }
    if (switchedContext || !focusedFieldRef.current.tp3) {
      const nextStr = cfg.tp3Pips ? String(cfg.tp3Pips) : '';
      setTp3PipsDraft((prev) => (prev === nextStr ? prev : nextStr));
    }
    if (switchedContext || !focusedFieldRef.current.bePct) {
      const nextStr = cfg.beTriggerPct
        ? String(cfg.beTriggerPct)
        : String(DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.beTriggerPct ?? 20);
      setBePctDraft((prev) => (prev === nextStr ? prev : nextStr));
    }
    if (switchedContext || !focusedFieldRef.current.beTrigPips) {
      const nextStr = cfg.beTriggerPips ? String(cfg.beTriggerPips) : '';
      setBeTrigPipsDraft((prev) => (prev === nextStr ? prev : nextStr));
    }
    if (switchedContext || !focusedFieldRef.current.beOffset) {
      const nextStr = cfg.beOffsetPips && cfg.beOffsetPips > 0 ? String(cfg.beOffsetPips) : '';
      setBeOffsetDraft((prev) => (prev === nextStr ? prev : nextStr));
    }
    if (switchedContext || !focusedFieldRef.current.maxSpread) {
      const nextSpreadStr =
        editingStrategyBotRules.maxSpreadPips && editingStrategyBotRules.maxSpreadPips > 0
          ? String(editingStrategyBotRules.maxSpreadPips)
          : '';
      setMaxSpreadDraft((prev) => (prev === nextSpreadStr ? prev : nextSpreadStr));
    }
  }, [editingIndicator, editingStrategySlTp, editingStrategyBotRules.maxSpreadPips, screen]);

  useEffect(() => {
    if (!isActive) return;
    const syncHeroPrice = (allTickers: Record<string, MarketTicker>) => {
      const targetId = heroSymbolIdRef.current;
      if (!targetId) return;
      const ticker = allTickers[targetId] || marketPriceService.getTicker(targetId);
      const nextPrice =
        ticker?.verifiedLivePrice && ticker.verifiedLivePrice > 0
          ? ticker.verifiedLivePrice
          : ticker?.price && ticker.price > 0
            ? ticker.price
            : null;
      setHeroTickerPrice((prev) => (prev === nextPrice ? prev : nextPrice));
    };
    syncHeroPrice(marketPriceService.getAllTickers());
    return marketPriceService.subscribe(syncHeroPrice);
  }, [isActive]);

  const selectedTargetSymbols = useMemo(() => {
    const rawIds = collectStrategySymbolIds(snapshot.indicatorConfig, {
      enabledOnly: true,
      fallbackSymbolIds: [defaultSignalSymbolId],
    });
    const validIds = new Set(accountSymbols.map((s) => s.id));
    const resolved: SymbolInfo[] = [];
    const seen = new Set<string>();
    for (const id of rawIds) {
      const found =
        (validIds.has(id)
          ? accountSymbols.find((s) => s.id === id)
          : findAnySymbol(id, accountSymbols)) || undefined;
      if (found && !seen.has(found.id)) {
        seen.add(found.id);
        resolved.push(found);
      }
    }
    if (resolved.length > 0) return resolved;
    const fallbackSym =
      accountSymbols.find((s) => s.id === defaultSignalSymbolId) ||
      accountSymbols.find((s) => s.id === currentSymbol.id) ||
      accountSymbols[0] ||
      currentSymbol;
    return [fallbackSym];
  }, [snapshot.indicatorConfig, accountSymbols, defaultSignalSymbolId, currentSymbol]);

  const activeTargetSymbol = selectedTargetSymbols[0] || currentSymbol;

  useEffect(() => {
    const ids = selectedTargetSymbols.map((s) => s.id);
    if (ids.length > 0) {
      autoSignalService.setActiveScanSymbols(ids);
      mtAutoTradeService.setSignalScope(ids);
    }
  }, [selectedTargetSymbols]);

  useEffect(() => {
    if (!isActive || activePicker === 'symbol') return;
    const watchedCodes = Array.from(
      new Set([...selectedTargetSymbols.map((s) => s.code), editingStrategySymbol.code])
    );
    marketPriceService.setWatchedSignalSymbols(watchedCodes);
  }, [isActive, activePicker, selectedTargetSymbols, editingStrategySymbol.code]);

  // Poll fresh broker quotes for watched signal instruments when MetaTrader account is connected
  useEffect(() => {
    if (!isActive || !mtSession || activePicker === 'symbol') return;
    const watchedPool = [...selectedTargetSymbols, editingStrategySymbol];
    const brokerCodes = Array.from(
      new Set(
        watchedPool
          .filter((s) => s.isBrokerLive || s.id.startsWith('bq_broker_'))
          .map((s) => s.brokerSymbol || s.code)
          .filter(Boolean)
      )
    );
    if (brokerCodes.length === 0) return;

    let cancelled = false;
    const pollSignalQuotes = async () => {
      if (cancelled || journalService.isOrderInFlight()) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const quotes = await journalService.fetchQuotes(brokerCodes);
      if (!cancelled && quotes.length > 0) {
        marketPriceService.applyBrokerLiveQuotes(quotes, accountSymbols);
      }
    };
    void pollSignalQuotes();
    const timer = window.setInterval(pollSignalQuotes, 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isActive, mtSession, activePicker, selectedTargetSymbols, editingStrategySymbol, accountSymbols]);

  // Ensure live Filter Sideways preview has fresh OHLC candles even before a manual/background scan populates that timeframe
  const editingPreviewTfSec = useMemo(() => {
    const tfs = snapshot.indicatorConfig[editingIndicator]?.signalTimeframes;
    return Array.isArray(tfs) && tfs.length > 0 ? tfs[0] : 300;
  }, [snapshot.indicatorConfig, editingIndicator]);

  useEffect(() => {
    if (
      !isActive ||
      screen !== 'indicator_edit' ||
      !editingStrategyBotRules.sidewaysFilterEnabled
    ) {
      return;
    }

    let cancelled = false;
    const tfSec = editingPreviewTfSec;
    const maxStaleSec = Math.max(tfSec * 3, 180);
    const isFresh = (bars: ReturnType<typeof autoSignalService.getCandlesForSignalOverlay>) => {
      if (!bars || bars.length < 30) return false;
      const last = bars[bars.length - 1];
      return Boolean(last && Math.floor(Date.now() / 1000) - last.time <= maxStaleSec);
    };

    const loadPreviewCandles = async () => {
      let bars = autoSignalService.getCandlesForSignalOverlay(editingStrategySymbol.id, tfSec);
      if (!isFresh(bars)) {
        try {
          bars = await autoSignalService.fetchCandlesForTimeframeIsolated(
            editingStrategySymbol,
            tfSec,
            bars.length >= 30
          );
        } catch {
          // ignore fetch error and fall back below if needed
        }
      }

      if (
        bars.length < 30 &&
        (editingStrategySymbol.isBrokerLive || editingStrategySymbol.id.startsWith('bq_broker_'))
      ) {
        const canonSym = findAnySymbol(resolveCanonicalSymbolCode(editingStrategySymbol.code));
        if (canonSym && canonSym.id !== editingStrategySymbol.id) {
          const canonCached = autoSignalService.getCandlesForSignalOverlay(canonSym.id, tfSec);
          if (!isFresh(canonCached)) {
            try {
              await autoSignalService.fetchCandlesForTimeframeIsolated(canonSym, tfSec, false);
            } catch {
              // ignore
            }
          }
        }
      }

      if (!cancelled) {
        setSidewaysPreviewTick((t) => t + 1);
      }
    };

    void loadPreviewCandles();
    const refreshTimer = window.setInterval(() => {
      void loadPreviewCandles();
    }, Math.min(Math.max(tfSec * 500, 15_000), 60_000));

    return () => {
      cancelled = true;
      clearInterval(refreshTimer);
    };
  }, [
    isActive,
    screen,
    editingStrategyBotRules.sidewaysFilterEnabled,
    editingStrategySymbol,
    editingPreviewTfSec,
  ]);

  const isMtConnected = Boolean(mtSession);
  const isMtInvestor = Boolean(
    mtSession && (mtSummary?.isInvestor ?? mtSession.isInvestor) === true
  );
  const mtAutoEnabled = Boolean(isMtConnected && !isMtInvestor && mtSnapshot.config.enabled);
  const isVpsConnected = Boolean(vpsSnapshot.profile);
  const isVpsRunningAuto = Boolean(
    vpsSnapshot.profile &&
      mtAutoEnabled &&
      (vpsSnapshot.status?.autoTradeEnabled ?? true) &&
      (vpsSnapshot.status?.mtConnected ?? (isMtConnected && !isMtInvestor))
  );

  const enabledStrategyKey = useMemo(
    () => JSON.stringify(snapshot.indicatorConfig),
    [snapshot.indicatorConfig]
  );
  const slTpKey = useMemo(
    () => JSON.stringify(snapshot.slTpConfig),
    [snapshot.slTpConfig]
  );

  useEffect(() => {
    if (!isActive || activePicker === 'symbol') return;
    const runScan = (isPeriodic = false) => {
      if (isPeriodic && autoSignalService.getSnapshot().isScanning) {
        return;
      }
      if (selectedTargetSymbols.length === 1) {
        void autoSignalService.scanSymbolAcrossTimeframes(selectedTargetSymbols[0], undefined, {
          background: isPeriodic,
        });
      } else {
        void autoSignalService.scanWatchlist(selectedTargetSymbols, undefined, {
          background: isPeriodic,
        });
      }
    };
    runScan(false);
    const hasLocalTargets = selectedTargetSymbols.some((sym) =>
      autoSignalService.shouldRunLocalFallbackScan(sym)
    );
    if (!hasLocalTargets) return;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      runScan(true);
    }, 20_000);
    return () => clearInterval(timer);
  }, [
    isActive,
    activePicker,
    selectedTargetSymbols,
    mtSession?.sessionId,
    enabledStrategyKey,
    slTpKey,
    isVpsConnected,
    vpsSnapshot.status?.mtConnected,
    vpsSnapshot.syncConfirmed,
  ]);
  const combinedAutoRecords = useMemo(() => {
    const merged = new Map<string, MtAutoTradeRecord>();
    const isLegacyGuardSkip = (r: MtAutoTradeRecord) =>
      r.status === 'skipped' && String(r.note || '').startsWith('[Filter Institusi]');
    const makeKey = (r: MtAutoTradeRecord) =>
      `${r.signalId}__${r.primaryIndicator || ''}__${String(r.accountNumber || '').trim()}`;
    for (const r of mtSnapshot.records) {
      if (isLegacyGuardSkip(r)) continue;
      merged.set(makeKey(r), r);
    }
    for (const r of vpsSnapshot.status?.records || []) {
      if (isLegacyGuardSkip(r)) continue;
      const k = makeKey(r);
      const existing = merged.get(k);
      if (!existing || r.createdAtMs >= existing.createdAtMs) {
        merged.set(k, r);
      }
    }
    const existingGridTickets = new Set<string>();
    for (const r of merged.values()) {
      if (r.timeframeLabel === 'GRID' && r.ticket !== undefined && r.ticket !== null) {
        existingGridTickets.add(String(r.ticket).trim());
      }
    }
    for (const log of stopGridSnapshot.logs) {
      const ticketStr = log.ticket !== undefined && log.ticket !== null ? String(log.ticket).trim() : '';
      if (ticketStr && existingGridTickets.has(ticketStr)) continue;
      const rec: MtAutoTradeRecord = {
        signalId: log.id,
        accountNumber: log.accountNumber,
        platform: log.platform,
        comment: log.comment,
        symbolCode: log.symbolCode,
        brokerSymbol: log.brokerSymbol,
        side: log.side,
        timeframeLabel: 'GRID',
        lots: log.lots,
        ticket: log.ticket,
        entryPrice: log.price,
        stopLoss: log.stopLoss,
        takeProfit: log.takeProfit,
        status: log.status,
        note: log.note,
        createdAtMs: log.createdAtMs,
      };
      merged.set(makeKey(rec), rec);
    }
    return Array.from(merged.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [mtSnapshot.records, vpsSnapshot.status?.records, stopGridSnapshot.logs]);

  const autoRecordsBySignalId = useMemo(() => {
    const map = new Map<string, MtAutoTradeRecord[]>();
    for (const rec of combinedAutoRecords) {
      const list = map.get(rec.signalId);
      if (list) {
        list.push(rec);
      } else {
        map.set(rec.signalId, [rec]);
      }
    }
    return map;
  }, [combinedAutoRecords]);

  const mtOpenTradesByTicket = useMemo(() => {
    const map = new Map<string, JournalTrade>();
    for (const trade of mtOpenTrades) {
      map.set(String(trade.ticket), trade);
    }
    return map;
  }, [mtOpenTrades]);

  const mtPendingOrdersByTicket = useMemo(() => {
    const map = new Map<string, JournalPendingOrder>();
    for (const order of mtPendingOrders) {
      map.set(String(order.ticket), order);
    }
    return map;
  }, [mtPendingOrders]);

  const mtClosedTradesByTicket = useMemo(() => {
    const map = new Map<string, JournalTrade>();
    for (const trade of mtClosedTrades) {
      map.set(String(trade.ticket), trade);
    }
    return map;
  }, [mtClosedTrades]);

  const resolveActiveMtAccountRef = () => {
    if (mtSession?.accountNumber) {
      return {
        accountNumber: String(mtSession.accountNumber).trim(),
        platform: mtSession.platform,
      };
    }
    if (vpsSnapshot.status?.mtConnected && vpsSnapshot.status?.mtAccountNumber) {
      return {
        accountNumber: String(vpsSnapshot.status.mtAccountNumber).trim(),
        platform: vpsSnapshot.status.mtPlatform,
      };
    }
    if (vpsSnapshot.profile?.mtAccountNumber) {
      return {
        accountNumber: String(vpsSnapshot.profile.mtAccountNumber).trim(),
        platform: vpsSnapshot.profile.mtPlatform,
      };
    }
    return null;
  };

  const findScopedRecordForSignal = (sig: AutoSignalItem): MtAutoTradeRecord | undefined => {
    const accRef = resolveActiveMtAccountRef();
    if (!accRef || !accRef.accountNumber) return undefined;
    const { accountNumber: activeAccount, platform: activePlatform } = accRef;

    const candidates = autoRecordsBySignalId.get(sig.id) || [];
    const directMatch = candidates.find((r) =>
      isRecordScopedToSignalAndAccount(r, sig, activeAccount, activePlatform)
    );
    if (directMatch) return directMatch;

    // Fallback: match records whose built-in bot comment / scope matches this signal even if signalId was regenerated
    const commentOrScopeMatch = combinedAutoRecords.find((r) =>
      isRecordScopedToSignalAndAccount(r, sig, activeAccount, activePlatform)
    );
    if (commentOrScopeMatch) return commentOrScopeMatch;

    const fallbackRec = mtAutoTradeService.getRecordForSignal(sig.id);
    if (
      fallbackRec &&
      isRecordScopedToSignalAndAccount(fallbackRec, sig, activeAccount, activePlatform)
    ) {
      return fallbackRec;
    }
    return undefined;
  };

  const getSignalBotOrderMatch = (
    sig: AutoSignalItem
  ): {
    state: 'active' | 'pending' | 'closed';
    ticket?: string | number;
    lots?: number;
    brokerSymbol?: string;
    netProfit?: number;
    openPrice?: number;
    closePrice?: number;
    stopLoss?: number;
    takeProfit?: number;
    title: string;
  } | null => {
    const accRef = resolveActiveMtAccountRef();
    if (!accRef || !accRef.accountNumber) return null;

    const activeAccount = accRef.accountNumber;
    const activePlatformLabel = (accRef.platform || 'MT').toUpperCase();

    const rec = findScopedRecordForSignal(sig);
    const trustedTicket =
      rec &&
      (rec.status === 'ordered' || rec.status === 'closed') &&
      rec.ticket !== undefined &&
      rec.ticket !== null &&
      String(rec.ticket).trim() !== '' &&
      String(rec.ticket).trim() !== '0' &&
      !String(rec.ticket).startsWith('opt_')
        ? String(rec.ticket).trim()
        : undefined;

    const matchOptions = { requireExactSymbolMatchWhenNoRec: true };
    let rejectedByBrokerVerification = false;

    // 1. Check open positions on the connected MetaTrader account (verified or optimistic)
    const canVerifyOpenTrades =
      isMtOpenTradesVerified ||
      mtOpenTrades.some((t) => String(t.ticket).startsWith('opt_'));
    if (canVerifyOpenTrades) {
      const openByTicket =
        trustedTicket !== undefined ? mtOpenTradesByTicket.get(trustedTicket) : undefined;
      if (openByTicket && !isBrokerTradeConsistentWithSignal(openByTicket, sig, rec, matchOptions)) {
        rejectedByBrokerVerification = true;
      }
      const validOpenByTicket =
        openByTicket && isBrokerTradeConsistentWithSignal(openByTicket, sig, rec, matchOptions)
          ? openByTicket
          : undefined;
      const openTrade =
        validOpenByTicket ||
        mtOpenTrades.find(
          (t) =>
            matchesBotOrderComment(t.comment, sig) &&
            isBrokerTradeConsistentWithSignal(t, sig, rec, matchOptions)
        );

      if (openTrade) {
        const lots = openTrade.lots || rec?.lots;
        const openPrice =
          typeof openTrade.openPrice === 'number' && openTrade.openPrice > 0
            ? openTrade.openPrice
            : rec?.entryPrice && rec.entryPrice > 0
              ? rec.entryPrice
              : undefined;
        return {
          state: 'active',
          ticket: openTrade.ticket,
          lots,
          brokerSymbol: openTrade.symbol || rec?.brokerSymbol,
          netProfit: openTrade.netProfit,
          openPrice,
          stopLoss: typeof openTrade.stopLoss === 'number' ? openTrade.stopLoss : rec?.stopLoss ?? undefined,
          takeProfit: typeof openTrade.takeProfit === 'number' ? openTrade.takeProfit : rec?.takeProfit ?? undefined,
          title: `Order Aktif ${activePlatformLabel} #${activeAccount} · Ticket #${openTrade.ticket}${lots ? ` (${lots.toFixed(2)} lot)` : ''}`,
        };
      }
    }

    // 2. Check pending orders currently active on the connected MetaTrader account
    if (isMtOpenTradesVerified) {
      const pendingByTicket =
        trustedTicket !== undefined ? mtPendingOrdersByTicket.get(trustedTicket) : undefined;
      if (
        pendingByTicket &&
        !isBrokerTradeConsistentWithSignal(pendingByTicket, sig, rec, matchOptions)
      ) {
        rejectedByBrokerVerification = true;
      }
      const validPendingByTicket =
        pendingByTicket && isBrokerTradeConsistentWithSignal(pendingByTicket, sig, rec, matchOptions)
          ? pendingByTicket
          : undefined;
      const pendingOrder =
        validPendingByTicket ||
        mtPendingOrders.find(
          (p) =>
            matchesBotOrderComment(p.comment, sig) &&
            isBrokerTradeConsistentWithSignal(p, sig, rec, matchOptions)
        );

      if (pendingOrder) {
        const lots = pendingOrder.lots || rec?.lots;
        const openPrice =
          typeof pendingOrder.openPrice === 'number' && pendingOrder.openPrice > 0
            ? pendingOrder.openPrice
            : rec?.entryPrice && rec.entryPrice > 0
              ? rec.entryPrice
              : undefined;
        return {
          state: 'pending',
          ticket: pendingOrder.ticket,
          lots,
          brokerSymbol: pendingOrder.symbol || rec?.brokerSymbol,
          openPrice,
          stopLoss: typeof pendingOrder.stopLoss === 'number' ? pendingOrder.stopLoss : rec?.stopLoss ?? undefined,
          takeProfit: typeof pendingOrder.takeProfit === 'number' ? pendingOrder.takeProfit : rec?.takeProfit ?? undefined,
          title: `Pending Order ${activePlatformLabel} #${activeAccount} · Ticket #${pendingOrder.ticket}`,
        };
      }
    }

    // 3. Check closed trade history (already account- & platform-scoped via journalService) by ticket or built-in order comment
    if (mtClosedTrades.length > 0 && (isMtOrdersVerified || isMtConnected)) {
      const closedByTicket =
        trustedTicket !== undefined ? mtClosedTradesByTicket.get(trustedTicket) : undefined;
      if (
        closedByTicket &&
        !isBrokerTradeConsistentWithSignal(closedByTicket, sig, rec, matchOptions)
      ) {
        rejectedByBrokerVerification = true;
      }
      const validClosedByTicket =
        closedByTicket && isBrokerTradeConsistentWithSignal(closedByTicket, sig, rec, matchOptions)
          ? closedByTicket
          : undefined;
      const closedTrade =
        validClosedByTicket ||
        mtClosedTrades.find(
          (t) =>
            matchesBotOrderComment(t.comment, sig) &&
            isBrokerTradeConsistentWithSignal(t, sig, rec, matchOptions)
        );

      if (closedTrade) {
        const lots = closedTrade.lots || rec?.lots;
        const openPrice =
          typeof closedTrade.openPrice === 'number' && closedTrade.openPrice > 0
            ? closedTrade.openPrice
            : rec?.entryPrice && rec.entryPrice > 0
              ? rec.entryPrice
              : undefined;
        const closePrice =
          typeof closedTrade.closePrice === 'number' && closedTrade.closePrice > 0
            ? closedTrade.closePrice
            : undefined;
        return {
          state: 'closed',
          ticket: closedTrade.ticket,
          lots,
          brokerSymbol: closedTrade.symbol || rec?.brokerSymbol,
          netProfit: closedTrade.netProfit,
          openPrice,
          closePrice,
          stopLoss: typeof closedTrade.stopLoss === 'number' ? closedTrade.stopLoss : rec?.stopLoss ?? undefined,
          takeProfit: typeof closedTrade.takeProfit === 'number' ? closedTrade.takeProfit : rec?.takeProfit ?? undefined,
          title: `Riwayat Order ${activePlatformLabel} #${activeAccount} · Ticket #${closedTrade.ticket}${lots ? ` (${lots.toFixed(2)} lot)` : ''}`,
        };
      }
    }

    // 4. Fallback to verified execution record only when broker verification did not reject it
    // and either broker history isn't fully verified yet or we are within the brief post-fill/close sync grace window
    if (
      !rejectedByBrokerVerification &&
      rec &&
      trustedTicket &&
      (rec.status === 'closed' || rec.status === 'ordered')
    ) {
      const fullyVerifiedEmptyFromBroker = isMtOpenTradesVerified && isMtOrdersVerified;
      const recLatestTs = Math.max(rec.createdAtMs || 0, rec.closedAtMs || 0);
      const withinSyncGraceWindow = recLatestTs > 0 && Date.now() - recLatestTs < 120_000;
      if (!fullyVerifiedEmptyFromBroker || withinSyncGraceWindow) {
        const isClosedState = rec.status === 'closed' || sig.isClosed || isMtOpenTradesVerified;
        return {
          state: isClosedState ? 'closed' : 'active',
          ticket: rec.ticket,
          lots: rec.lots,
          brokerSymbol: rec.brokerSymbol,
          openPrice: rec.entryPrice > 0 ? rec.entryPrice : undefined,
          stopLoss: rec.stopLoss ?? undefined,
          takeProfit: rec.takeProfit ?? undefined,
          title: `${isClosedState ? 'Riwayat Order' : 'Order Aktif'} ${activePlatformLabel} #${activeAccount} · Ticket #${rec.ticket}${rec.lots ? ` (${rec.lots.toFixed(2)} lot)` : ''}`,
        };
      }
    }

    // 5. Only allow in-flight pending state while actively sending to the same MT account
    if (rec && rec.status === 'pending' && Date.now() - rec.createdAtMs < 45_000) {
      return {
        state: 'pending',
        lots: rec.lots,
        brokerSymbol: rec.brokerSymbol,
        openPrice: rec.entryPrice > 0 ? rec.entryPrice : undefined,
        stopLoss: rec.stopLoss ?? undefined,
        takeProfit: rec.takeProfit ?? undefined,
        title: `Mengirim Order Bot ke MetaTrader #${activeAccount} (${rec.lots.toFixed(2)} lot ${rec.brokerSymbol})`,
      };
    }

    return null;
  };

  const resolveBrokerSignalDisplayMetrics = (
    sig: AutoSignalItem,
    mtMatch: ReturnType<typeof getSignalBotOrderMatch>
  ) => {
    const matchedBrokerSym =
      mtSession && brokerAccountSymbols.length > 0
        ? findAnySymbol(mtMatch?.brokerSymbol || sig.symbolCode, brokerAccountSymbols)
        : undefined;
    const decimals = matchedBrokerSym?.decimals ?? sig.decimals;
    const pipSize = matchedBrokerSym?.pipSize ?? sig.pipSize;
    const hasBrokerEntry = Boolean(mtMatch?.openPrice && mtMatch.openPrice > 0);
    const entryPrice = hasBrokerEntry ? mtMatch!.openPrice! : sig.entryPrice;
    const eps = Math.pow(10, -Math.max(0, Math.min(8, decimals))) * 0.5;
    const isBuy = sig.side === 'BUY';

    const hasMtActiveSl =
      mtMatch?.state === 'active' && typeof mtMatch.stopLoss === 'number' && mtMatch.stopLoss > 0;
    const slPrice = hasMtActiveSl ? mtMatch!.stopLoss! : sig.slPrice;
    const slEnabled =
      mtMatch?.state === 'active' && typeof mtMatch.stopLoss === 'number'
        ? mtMatch.stopLoss > 0 || sig.slEnabled !== false
        : sig.slEnabled !== false;

    const brokerSlAtBe = Boolean(
      hasMtActiveSl &&
        entryPrice > 0 &&
        (isBuy ? mtMatch!.stopLoss! >= entryPrice - eps : mtMatch!.stopLoss! <= entryPrice + eps)
    );
    const beTriggered =
      mtMatch?.state === 'active'
        ? brokerSlAtBe || Boolean(sig.beTriggered && !hasMtActiveSl)
        : Boolean(sig.beTriggered);
    const beLockPrice = brokerSlAtBe
      ? mtMatch!.stopLoss!
      : sig.beLockPrice;
    const beOffsetPips = brokerSlAtBe
      ? Math.max(
          0,
          Number(
            computePricePips(
              isBuy ? mtMatch!.stopLoss! - entryPrice : entryPrice - mtMatch!.stopLoss!,
              sig.symbolCode,
              decimals,
              pipSize,
              undefined,
              entryPrice
            ).toFixed(1)
          )
        )
      : sig.beOffsetPips ?? 0;

    const activeTpCount =
      (sig.tp1Enabled !== false ? 1 : 0) +
      (sig.tp2Enabled !== false ? 1 : 0) +
      (sig.tp3Enabled !== false ? 1 : 0);
    const hasMtActiveTp =
      mtMatch?.state === 'active' && typeof mtMatch.takeProfit === 'number' && mtMatch.takeProfit > 0;

    const tp1Price =
      hasMtActiveTp && activeTpCount <= 1 && sig.tp1Enabled !== false
        ? mtMatch!.takeProfit!
        : sig.tp1Price;
    const tp2Price =
      hasMtActiveTp &&
      ((activeTpCount <= 1 && sig.tp1Enabled === false && sig.tp2Enabled !== false) ||
        (sig.tp2Enabled !== false && sig.tp3Enabled === false))
        ? mtMatch!.takeProfit!
        : sig.tp2Price;
    const tp3Price =
      hasMtActiveTp && sig.tp3Enabled !== false ? mtMatch!.takeProfit! : sig.tp3Price;

    const realizedClosedPips =
      mtMatch?.state === 'closed' &&
      mtMatch.closePrice &&
      mtMatch.closePrice > 0 &&
      mtMatch.openPrice &&
      mtMatch.openPrice > 0
        ? Number(
            computePricePips(
              isBuy ? mtMatch.closePrice - mtMatch.openPrice : mtMatch.openPrice - mtMatch.closePrice,
              sig.symbolCode,
              decimals,
              pipSize,
              undefined,
              mtMatch.openPrice
            ).toFixed(1)
          )
        : null;

    return {
      brokerSymbol: matchedBrokerSym?.brokerSymbol || mtMatch?.brokerSymbol || sig.symbolCode,
      decimals,
      pipSize,
      entryPrice,
      hasBrokerEntry,
      slPrice,
      slEnabled,
      beTriggered,
      beLockPrice,
      beOffsetPips,
      tp1Price,
      tp2Price,
      tp3Price,
      realizedClosedPips,
    };
  };

  const renderMetaTraderCornerNotchOverlay = (
    match: ReturnType<typeof getSignalBotOrderMatch>
  ) => {
    if (!match) return null;
    const isPending = match.state === 'pending';

    return (
      <>
        {/* Matching concave curved border along the punched top-left corner */}
        <svg
          viewBox="0 0 32 32"
          aria-hidden="true"
          className="pointer-events-none select-none absolute top-0 left-0 w-[32px] h-[32px] z-10 fintech-notch-arc"
          fill="none"
        >
          <path
            d="M 0.5 26.5 A 26 26 0 0 0 26.5 0.5"
            stroke="currentColor"
            strokeWidth="1.15"
            strokeLinecap="round"
          />
        </svg>

        {/* Crisp checkmark nestled inside the punched top-left cutout */}
        <svg
          viewBox="0 0 24 24"
          aria-hidden="true"
          className={`pointer-events-none select-none absolute top-[1px] left-[1px] w-[19px] h-[19px] z-10 ${
            isPending
              ? 'text-[#ea580c] dark:text-[#fb923c]'
              : 'text-[#089981] dark:text-[#34d399]'
          }`}
          fill="none"
        >
          <path
            d="M5 12.5 L9.8 17.3 L19.2 6.8"
            stroke="currentColor"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </>
    );
  };

  const openMetaTraderSettingsPage = (
    from: 'main' | 'history' | 'bot_settings' | 'vps_settings'
  ) => {
    setMtReturnScreen(from);
    setScreen('mt_settings');
  };

  const handleToggleMtAutoTrade = () => {
    if (!isMtConnected || isMtInvestor) {
      openMetaTraderSettingsPage(screen === 'bot_settings' ? 'bot_settings' : 'main');
      return;
    }
    if (mtSnapshot.config.enabled) {
      setShowRobotRiskConfirm(false);
      vpsAutoTradeService.clearError();
      mtAutoTradeService.updateConfig({ enabled: false });
      void vpsAutoTradeService.flushPendingSync();
      return;
    }
    setShowRobotRiskConfirm(true);
  };

  const handleConfirmRobotRiskActivation = () => {
    setShowRobotRiskConfirm(false);
    if (!isMtConnected || isMtInvestor) {
      openMetaTraderSettingsPage(screen === 'bot_settings' ? 'bot_settings' : 'main');
      return;
    }
    vpsAutoTradeService.clearError();
    mtAutoTradeService.updateConfig({ enabled: true });
    void vpsAutoTradeService.flushPendingSync();
  };

  const handleManualMtOrder = async (sig: AutoSignalItem) => {
    if (!isMtConnected || isMtInvestor) {
      openMetaTraderSettingsPage(screen === 'history' ? 'history' : 'main');
      return;
    }
    setMtManualBusyId(sig.id);
    try {
      await mtAutoTradeService.executeSignalOrder(sig, true);
    } finally {
      setMtManualBusyId((prev) => (prev === sig.id ? null : prev));
    }
  };

  const handleManualMtClose = async (sigId: string, fallbackTicket?: string | number) => {
    setMtManualBusyId(sigId);
    try {
      const res = await mtAutoTradeService.closeSignalOrderManually(sigId);
      if (!res.success && fallbackTicket !== undefined) {
        await journalService.closeOrder({ ticket: fallbackTicket });
      }
    } finally {
      setMtManualBusyId((prev) => (prev === sigId ? null : prev));
    }
  };

  const handleManualScan = async () => {
    flushSlTpPipsDrafts();
    if (mtSession && !journalService.isOrderInFlight()) {
      void journalService.syncAll(true).catch(() => null);
    }
    const hasVpsTargets = selectedTargetSymbols.some((sym) =>
      autoSignalService.isVpsAuthoritativeForSymbol(sym)
    );
    const flushPromise = vpsAutoTradeService.flushPendingSync();
    if (flushPromise && hasVpsTargets) {
      await flushPromise.catch(() => false);
    }
    if (hasVpsTargets || vpsSnapshot.status?.ok) {
      await vpsAutoTradeService.syncSignalsFromVpsNow(true).catch(() => null);
    }
    if (selectedTargetSymbols.length === 1) {
      void autoSignalService.scanSymbolAcrossTimeframes(
        selectedTargetSymbols[0],
        ALL_SCAN_TIMEFRAMES.map((t) => t.value),
        { forceRefresh: true }
      );
    } else {
      void autoSignalService.scanWatchlist(
        selectedTargetSymbols,
        ALL_SCAN_TIMEFRAMES.map((t) => t.value),
        { forceRefresh: true }
      );
    }
  };

  // Scope by chosen pair(s) (and strictly exclude sub-minute timeframes)
  const symbolScopedSignals = useMemo(() => {
    if (!isActive) return [];
    const allowedIds = new Set(selectedTargetSymbols.map((s) => s.id));
    const allowedCanonCodes = new Set(
      selectedTargetSymbols.map((s) => resolveCanonicalSymbolCode(s.code))
    );
    const exactMatchCanonCodes = new Set<string>();
    for (const s of snapshot.signals) {
      if (s.timeframeSec >= 60 && allowedIds.has(s.symbolId)) {
        exactMatchCanonCodes.add(resolveCanonicalSymbolCode(s.symbolCode));
      }
    }
    return snapshot.signals.filter((s) => {
      if (s.timeframeSec < 60) return false;
      if (allowedIds.has(s.symbolId)) return true;
      const canon = resolveCanonicalSymbolCode(s.symbolCode);
      if (!allowedCanonCodes.has(canon)) return false;
      return !exactMatchCanonCodes.has(canon);
    });
  }, [isActive, snapshot.signals, selectedTargetSymbols]);

  const indicatorCardStatsMap = useMemo(() => {
    type StrategyCardRecapStats = {
      hasData: boolean;
      timeframeLabel: string;
      symbolCode: string;
      stats: AutoSignalStats;
      expectancyPips: number;
      peakPips: number;
      maxDrawdownPips: number;
      equityCurve: IndicatorEquityPoint[];
    };

    if (!isActive || screen !== 'settings') {
      return {} as Partial<Record<AutoSignalIndicatorKey, StrategyCardRecapStats>>;
    }

    const normInd = normalizeIndicatorSettings(snapshot.indicatorConfig);
    const map: Partial<Record<AutoSignalIndicatorKey, StrategyCardRecapStats>> = {};

    for (const key of SIGNAL_INDICATOR_ORDER) {
      const stratSym = resolveStrategySymbol(key, normInd);
      const targetCanon = resolveCanonicalSymbolCode(stratSym.code);
      const hasExactForStrat = snapshot.signals.some(
        (s) => s.timeframeSec >= 60 && s.symbolId === stratSym.id
      );
      const stratScopedSignals = snapshot.signals.filter((s) => {
        if (s.timeframeSec < 60) return false;
        if (s.symbolId === stratSym.id) return true;
        if (hasExactForStrat) return false;
        return resolveCanonicalSymbolCode(s.symbolCode) === targetCanon;
      });

      const matchingToday: AutoSignalItem[] = [];
      if (isMtConnected && mtClosedTrades.length > 0) {
        const activeAccount = String(mtSession?.accountNumber || '').trim();
        const trustedTicketSet = new Set<string>();
        for (const rec of combinedAutoRecords) {
          if (rec.status !== 'ordered' && rec.status !== 'closed') continue;
          if (activeAccount && rec.accountNumber && rec.accountNumber !== activeAccount) continue;
          if (rec.primaryIndicator && rec.primaryIndicator !== key) continue;
          const tk = String(rec.ticket || '').trim();
          if (tk && tk !== '0' && !tk.startsWith('opt_')) trustedTicketSet.add(tk);
        }
        const dayStart = new Date();
        dayStart.setHours(0, 0, 0, 0);
        const dayStartSec = Math.floor(dayStart.getTime() / 1000);
        for (const t of mtClosedTrades) {
          if (t.state !== 'closed') continue;
          const tk = String(t.ticket || '').trim();
          if (!tk || tk === '0' || tk.startsWith('opt_')) continue;
          if (isStopGridOrderComment(t.comment)) continue;
          const isBotTrade = isBotOrderComment(t.comment) || trustedTicketSet.has(tk);
          if (!isBotTrade) continue;
          const symCode = resolveCanonicalSymbolCode(t.symbol) || t.symbol.toUpperCase();
          if (symCode !== targetCanon) continue;
          const closeParsed = parseTradeTimeSec(t.closeTime) || parseTradeTimeSec(t.openTime);
          const closeSec = closeParsed?.sec ?? 0;
          if (closeSec < dayStartSec) continue;
          const openParsed = parseTradeTimeSec(t.openTime);
          const openSec = openParsed?.sec ?? closeSec;
          const isSell = String(t.type || '').toUpperCase().includes('SELL');
          const openPx = Number(t.openPrice || 0);
          const closePx = Number(t.closePrice || 0);
          const symDigits =
            stratSym.decimals ?? (symCode === 'XAUUSD' ? 2 : symCode.includes('JPY') ? 3 : 5);
          const pipSize = getPipMultiplier(
            symCode,
            symDigits,
            stratSym.pipSize,
            stratSym.category,
            openPx || closePx || undefined
          );
          const resPips =
            openPx > 0 && closePx > 0 && pipSize > 0
              ? Number((((isSell ? openPx - closePx : closePx - openPx) / pipSize)).toFixed(1))
              : 0;
          const isWin = resPips > 0 || (resPips === 0 && Number(t.netProfit ?? 0) > 0);
          const slVal = Number(t.stopLoss || 0);
          const tpVal = Number(t.takeProfit || 0);
          const riskDist = slVal > 0 && openPx > 0 ? Math.abs(openPx - slVal) : 0;
          const resR =
            riskDist > 0 && openPx > 0 && closePx > 0
              ? Number((((isSell ? openPx - closePx : closePx - openPx) / riskDist)).toFixed(2))
              : isWin
                ? 1
                : -1;
          matchingToday.push({
            id: `mt_${tk}`,
            symbolId: stratSym.id,
            symbolCode: symCode,
            symbolName: stratSym.name || symCode,
            decimals: symDigits,
            pipSize,
            timeframeSec: 60,
            timeframeLabel: 'MT',
            side: isSell ? 'SELL' : 'BUY',
            zoneTouchTime: openSec,
            confirmCandleTime: openSec,
            createdAtSec: openSec,
            entryPrice: openPx,
            slPrice: slVal,
            slEnabled: Boolean(slVal),
            tp1Enabled: true,
            tp2Enabled: false,
            tp3Enabled: false,
            beEnabled: false,
            beTriggered: false,
            atrValue: 0,
            rrRatio: 2,
            tp1Price: tpVal,
            tp2Price: 0,
            tp3Price: 0,
            zoneTop: openPx,
            zoneBottom: openPx,
            primaryIndicator: key,
            indicators: [key],
            zonesUsed: [],
            reasons: [`Order MetaTrader #${tk}`],
            status: isWin ? 'TP1' : 'SL',
            activatedAtSec: openSec,
            tp1HitAtSec: isWin ? closeSec : undefined,
            slHitAtSec: isWin ? undefined : closeSec,
            closedAtSec: closeSec,
            closedReason: isWin ? 'tp' : 'sl',
            closedPrice: closePx,
            isClosed: true,
            resultPips: resPips,
            resultR: resR,
            verificationMethod: 'live_tick',
            isHistoricalReconstruction: false,
            lastEvaluatedAtSec: closeSec,
          });
        }
      }

      const stats = autoSignalService.computeStats(matchingToday);
      const chronological = [...matchingToday].sort((a, b) => {
        const ta = a.closedAtSec ?? a.createdAtSec;
        const tb = b.closedAtSec ?? b.createdAtSec;
        if (ta !== tb) return ta - tb;
        return a.createdAtSec - b.createdAtSec;
      });

      const equityCurve: IndicatorEquityPoint[] = [];
      let runningSum = 0;
      let peak = 0;
      let maxDd = 0;

      if (chronological.length > 0) {
        equityCurve.push({
          index: 0,
          cumulativePips: 0,
          deltaPips: 0,
          timestampSec: chronological[0].createdAtSec,
          signal: null,
        });
        for (let i = 0; i < chronological.length; i++) {
          const sig = chronological[i];
          const delta = Number.isFinite(sig.resultPips) ? sig.resultPips : 0;
          runningSum = Number((runningSum + delta).toFixed(2));
          if (runningSum > peak) peak = runningSum;
          const dd = peak - runningSum;
          if (dd > maxDd) maxDd = dd;
          equityCurve.push({
            index: i + 1,
            cumulativePips: runningSum,
            deltaPips: delta,
            timestampSec: sig.closedAtSec ?? sig.createdAtSec,
            signal: sig,
          });
        }
      }

      const expectancyBasis =
        stats.closedCount > 0 ? stats.closedCount : matchingToday.length;
      const expectancyPips =
        expectancyBasis > 0 ? Number((stats.netPips / expectancyBasis).toFixed(1)) : 0;

      map[key] = {
        hasData: matchingToday.length > 0,
        timeframeLabel: formatSignalTimeframeSummary(normInd[key].signalTimeframes),
        symbolCode: stratSym.code,
        stats,
        expectancyPips,
        peakPips: Number(peak.toFixed(1)),
        maxDrawdownPips: Number(maxDd.toFixed(1)),
        equityCurve,
      };
    }

    return map;
  }, [
    isActive,
    screen,
    resolveStrategySymbol,
    snapshot.indicatorConfig,
    isMtConnected,
    mtSession?.accountNumber,
    mtClosedTrades,
    combinedAutoRecords,
  ]);

  const sortedIndicatorOrder = useMemo(() => {
    if (!isActive || screen !== 'settings') {
      return SIGNAL_INDICATOR_ORDER;
    }
    return [...SIGNAL_INDICATOR_ORDER].sort((a, b) => {
      const statA = indicatorCardStatsMap[a];
      const statB = indicatorCardStatsMap[b];
      const hasA = Boolean(statA?.hasData);
      const hasB = Boolean(statB?.hasData);
      if (hasA !== hasB) return hasA ? -1 : 1;

      const netA = statA?.stats.netPips ?? 0;
      const netB = statB?.stats.netPips ?? 0;
      if (Math.abs(netB - netA) > 1e-6) return netB - netA;

      const wrA = statA?.stats.winRate ?? 0;
      const wrB = statB?.stats.winRate ?? 0;
      if (Math.abs(wrB - wrA) > 1e-6) return wrB - wrA;

      return SIGNAL_INDICATOR_ORDER.indexOf(a) - SIGNAL_INDICATOR_ORDER.indexOf(b);
    });
  }, [isActive, screen, indicatorCardStatsMap]);

  const isIndicatorActiveForTimeframe = React.useCallback(
    (ind: AutoSignalIndicatorKey, tfSec: number, cfg = snapshot.indicatorConfig) => {
      return isIndicatorActiveOnTimeframe(cfg, ind, tfSec);
    },
    [snapshot.indicatorConfig]
  );

  const formatSlTpSummaryText = React.useCallback((slTp: AutoSignalSlTpConfig): string => {
    const slText = !slTp.slEnabled
      ? 'SL Off'
      : slTp.slPips && slTp.slPips > 0
        ? `SL ${slTp.slPips}p`
        : 'SL Auto';
    const tpParts: string[] = [];
    const activeTpNames: string[] = [];
    if (slTp.tp1Enabled) {
      tpParts.push(slTp.tp1Pips && slTp.tp1Pips > 0 ? `TP1 ${slTp.tp1Pips}p` : 'TP1 1:1');
      activeTpNames.push('TP1');
    }
    if (slTp.tp2Enabled) {
      tpParts.push(slTp.tp2Pips && slTp.tp2Pips > 0 ? `TP2 ${slTp.tp2Pips}p` : 'TP2 1:2');
      activeTpNames.push('TP2');
    }
    if (slTp.tp3Enabled) {
      tpParts.push(slTp.tp3Pips && slTp.tp3Pips > 0 ? `TP3 ${slTp.tp3Pips}p` : 'TP3 1:3');
      activeTpNames.push('TP3');
    }

    const firstTpName = activeTpNames[0] || '1:1';
    let beText = 'BE Off';
    if (slTp.beEnabled !== false) {
      const mode = slTp.beTriggerMode || 'auto';
      if (mode === 'tp_pct') {
        beText = `BE ${slTp.beTriggerPct ?? (DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.beTriggerPct ?? 20)}% ${firstTpName}`;
      } else if (mode === 'pips') {
        beText = `BE +${slTp.beTriggerPips && slTp.beTriggerPips > 0 ? slTp.beTriggerPips : 25}p`;
      } else if (activeTpNames.length === 1) {
        beText = `BE 50% ${firstTpName}`;
      } else if (activeTpNames.length >= 2) {
        beText = `BE ${firstTpName} Hit`;
      } else {
        beText = 'BE 1:1';
      }
      if ((slTp.beOffsetPips ?? 0) > 0) {
        beText += ` (+${slTp.beOffsetPips}p)`;
      }
    }

    return [slText, ...(tpParts.length > 0 ? tpParts : ['TP Off']), beText].join(' · ');
  }, []);

  const botSignalSyncSummary = useMemo(() => {
    const pairText =
      selectedTargetSymbols.length === 0
        ? 'Semua Pair'
        : selectedTargetSymbols.length <= 2
          ? selectedTargetSymbols.map((s) => s.code).join(', ')
          : `${selectedTargetSymbols.slice(0, 2).map((s) => s.code).join(', ')} +${selectedTargetSymbols.length - 2}`;

    const activeTfSet = new Set<number>();
    let hasWildcardTf = false;
    let enabledIndicatorCount = 0;
    const enabledPerStrategySlTp: Array<{ shortTag: string; summary: string }> = [];
    const enabledStrategyDetails: Array<{
      key: AutoSignalIndicatorKey;
      shortTag: string;
      title: string;
      symbolCode: string;
      tfText: string;
      slTpSummary: string;
      botRules: AutoSignalBotExecutionRules;
    }> = [];
    for (const key of SIGNAL_INDICATOR_ORDER) {
      const entry = snapshot.indicatorConfig[key];
      if (!entry || !entry.enabled) continue;
      enabledIndicatorCount += 1;
      const stratSym = resolveStrategySymbol(key, snapshot.indicatorConfig);
      const stratSlTp = getStrategySlTpConfig(
        snapshot.indicatorConfig,
        key,
        snapshot.slTpConfig,
        stratSym.code
      );
      const stratBotRules = getStrategyBotRules(
        snapshot.indicatorConfig,
        key,
        mtSnapshot.config
      );
      const slTpSummary = formatSlTpSummaryText(stratSlTp);
      enabledPerStrategySlTp.push({
        shortTag: INDICATOR_SHORT_BADGES[key],
        summary: slTpSummary,
      });
      const tfs = Array.isArray(entry.signalTimeframes) ? entry.signalTimeframes : [];
      const activeKeyTfs = tfs
        .filter((tf) => isIndicatorActiveOnTimeframe(snapshot.indicatorConfig, key, tf))
        .sort((a, b) => a - b);
      if (tfs.length === 0) {
        hasWildcardTf = true;
      } else {
        for (const tf of activeKeyTfs) {
          activeTfSet.add(tf);
        }
      }
      enabledStrategyDetails.push({
        key,
        shortTag: INDICATOR_SHORT_BADGES[key],
        title: SIGNAL_INDICATOR_META[key].shortTitle,
        symbolCode: stratSym.code,
        tfText:
          tfs.length === 0
            ? 'Semua TF'
            : activeKeyTfs.length > 0
              ? activeKeyTfs.map(formatSignalTimeframeLabel).join(', ')
              : '-',
        slTpSummary,
        botRules: stratBotRules,
      });
    }
    const sortedTfs = Array.from(activeTfSet).sort((a, b) => a - b);
    const sgCfgSummary = stopGridSnapshot.config;
    const sgModeLabel =
      sgCfgSummary.directionMode === 'straddle'
        ? 'Dua Arah'
        : sgCfgSummary.directionMode === 'sell_only'
          ? 'Sell Stop'
          : 'Buy Stop';
    const sgSummaryLine = `${sgModeLabel} · ${sgCfgSummary.lotSize.toFixed(2)} lot × ${sgCfgSummary.layerCount} · Step ${sgCfgSummary.layerStepPips}p · SL ${sgCfgSummary.initialSlPips}p · Trail ${sgCfgSummary.trailingEnabled ? `${sgCfgSummary.trailingDistancePips}p` : 'OFF'}`;
    const tfText =
      enabledIndicatorCount === 0
        ? sgCfgSummary.enabled
          ? `Breakout Stop Grid · ${sgSummaryLine}`
          : 'Semua Strategi Nonaktif'
        : hasWildcardTf
          ? sortedTfs.length > 0
            ? `Semua TF (${sortedTfs.map(formatSignalTimeframeLabel).join(', ')})`
            : 'Semua TF'
          : sortedTfs.length > 0
            ? sortedTfs.map(formatSignalTimeframeLabel).join(', ')
            : 'Tidak ada TF aktif';

    let slTpText: string;
    if (enabledPerStrategySlTp.length === 0) {
      slTpText = formatSlTpSummaryText(snapshot.slTpConfig);
    } else {
      const uniqueSummaries = Array.from(
        new Set(enabledPerStrategySlTp.map((item) => item.summary))
      );
      if (uniqueSummaries.length === 1) {
        slTpText = uniqueSummaries[0];
      } else {
        const preview = enabledPerStrategySlTp
          .slice(0, 2)
          .map((item) => `${item.shortTag}: ${item.summary}`)
          .join(' | ');
        slTpText =
          enabledPerStrategySlTp.length > 2
            ? `${preview} +${enabledPerStrategySlTp.length - 2}`
            : preview;
      }
    }

    let lotText: string;
    if (enabledStrategyDetails.length === 0) {
      lotText = 'Lot per strategi';
    } else {
      const lots = enabledStrategyDetails.map((d) => d.botRules.lotSize);
      const minLot = Math.min(...lots);
      const maxLot = Math.max(...lots);
      lotText =
        Math.abs(maxLot - minLot) < 0.001
          ? `${minLot.toFixed(2)} lot`
          : `${minLot.toFixed(2)}–${maxLot.toFixed(2)} lot`;
    }

    return {
      pairText,
      tfText,
      slTpText,
      lotText,
      enabledStrategyDetails,
    };
  }, [
    selectedTargetSymbols,
    snapshot.indicatorConfig,
    snapshot.slTpConfig,
    mtSnapshot.config,
    resolveStrategySymbol,
    formatSlTpSummaryText,
  ]);

  // Apply indicator & timeframe configuration filter (validates closed history sub-configs too)
  const applySecondaryFilters = React.useCallback(
    (list: AutoSignalItem[]) => {
      const indCfg = snapshot.indicatorConfig;
      return list.filter((sig) =>
        isSignalMatchingUserConfig(sig, null, indCfg, { checkClosedConfig: true })
      );
    },
    [snapshot.indicatorConfig]
  );

  const isStopGridSignal = React.useCallback(
    (sig: AutoSignalItem): boolean =>
      sig.timeframeLabel === 'STOP GRID' ||
      sig.timeframeLabel === 'GRID' ||
      sig.id.startsWith('sg_') ||
      String(sig.reasons?.[0] || '').includes('Breakout Stop Grid'),
    []
  );

  // Build live AutoSignalItem entries from active Stop Grid open trades & pending orders
  const stopGridLiveOrderSignals = useMemo<AutoSignalItem[]>(() => {
    if (!isMtConnected || !mtSession) return [];
    const openMatches = stopGridBotService.getMatchingOpenTrades(
      mtOpenTrades,
      mtSession.accountNumber,
      mtSession.platform
    );
    const pendingMatches = stopGridBotService.getMatchingPendingOrders(
      mtPendingOrders,
      mtSession.accountNumber,
      mtSession.platform
    );
    const out: AutoSignalItem[] = [];
    const nowSec = Math.floor(Date.now() / 1000);
    for (const t of openMatches) {
      const tk = String(t.ticket || '').trim();
      const symCode = resolveCanonicalSymbolCode(t.symbol) || t.symbol.toUpperCase();
      const matchedSym = findAnySymbol(symCode, accountSymbols);
      const symDigits =
        matchedSym?.decimals ?? (symCode === 'XAUUSD' ? 2 : symCode.includes('JPY') ? 3 : 5);
      const isSell = String(t.type || '').toUpperCase().includes('SELL');
      const openPx = Number(t.openPrice || 0);
      const pipSize = getPipMultiplier(
        symCode,
        symDigits,
        matchedSym?.pipSize,
        matchedSym?.category,
        openPx || undefined
      );
      const openParsed = parseTradeTimeSec(t.openTime);
      const openSec = openParsed?.sec ?? nowSec;
      const slVal = Number(t.stopLoss || 0);
      const tpVal = Number(t.takeProfit || 0);
      out.push({
        id: `sg_open_${tk}`,
        symbolId: matchedSym?.id || `bq_${symCode}`,
        symbolCode: symCode,
        symbolName: matchedSym?.name || symCode,
        decimals: symDigits,
        pipSize,
        timeframeSec: 60,
        timeframeLabel: 'STOP GRID',
        side: isSell ? 'SELL' : 'BUY',
        zoneTouchTime: openSec,
        confirmCandleTime: openSec,
        createdAtSec: openSec,
        entryPrice: openPx,
        slPrice: slVal,
        slEnabled: Boolean(slVal),
        tp1Enabled: Boolean(tpVal),
        tp2Enabled: false,
        tp3Enabled: false,
        beEnabled: stopGridSnapshot.config.breakevenEnabled,
        beTriggered: false,
        atrValue: 0,
        rrRatio: 2,
        tp1Price: tpVal,
        tp2Price: 0,
        tp3Price: 0,
        zoneTop: openPx,
        zoneBottom: openPx,
        primaryIndicator: 'bbma',
        indicators: [],
        zonesUsed: [],
        reasons: [`Breakout Stop Grid · Tiket #${tk}`],
        status: 'RUNNING',
        activatedAtSec: openSec,
        isClosed: false,
        resultPips: 0,
        resultR: 0,
        verificationMethod: 'live_tick',
        isHistoricalReconstruction: false,
        lastEvaluatedAtSec: nowSec,
      });
    }
    for (const p of pendingMatches) {
      const tk = String(p.ticket || '').trim();
      const symCode = resolveCanonicalSymbolCode(p.symbol) || p.symbol.toUpperCase();
      const matchedSym = findAnySymbol(symCode, accountSymbols);
      const symDigits =
        matchedSym?.decimals ?? (symCode === 'XAUUSD' ? 2 : symCode.includes('JPY') ? 3 : 5);
      const isSell = String(p.side || p.orderType || '').toUpperCase().includes('SELL');
      const openPx = Number(p.openPrice || 0);
      const pipSize = getPipMultiplier(
        symCode,
        symDigits,
        matchedSym?.pipSize,
        matchedSym?.category,
        openPx || undefined
      );
      const openParsed = parseTradeTimeSec(p.openTime);
      const openSec = openParsed?.sec ?? nowSec;
      const slVal = Number(p.stopLoss || 0);
      const tpVal = Number(p.takeProfit || 0);
      out.push({
        id: `sg_pend_${tk}`,
        symbolId: matchedSym?.id || `bq_${symCode}`,
        symbolCode: symCode,
        symbolName: matchedSym?.name || symCode,
        decimals: symDigits,
        pipSize,
        timeframeSec: 60,
        timeframeLabel: 'STOP GRID',
        side: isSell ? 'SELL' : 'BUY',
        zoneTouchTime: openSec,
        confirmCandleTime: openSec,
        createdAtSec: openSec,
        entryPrice: openPx,
        slPrice: slVal,
        slEnabled: Boolean(slVal),
        tp1Enabled: Boolean(tpVal),
        tp2Enabled: false,
        tp3Enabled: false,
        beEnabled: stopGridSnapshot.config.breakevenEnabled,
        beTriggered: false,
        atrValue: 0,
        rrRatio: 2,
        tp1Price: tpVal,
        tp2Price: 0,
        tp3Price: 0,
        zoneTop: openPx,
        zoneBottom: openPx,
        primaryIndicator: 'bbma',
        indicators: [],
        zonesUsed: [],
        reasons: [`Breakout Stop Grid · Pending #${tk}`],
        status: 'PENDING',
        activatedAtSec: openSec,
        isClosed: false,
        resultPips: 0,
        resultR: 0,
        verificationMethod: 'live_tick',
        isHistoricalReconstruction: false,
        lastEvaluatedAtSec: nowSec,
      });
    }
    return out;
  }, [
    isMtConnected,
    mtSession,
    mtOpenTrades,
    mtPendingOrders,
    stopGridSnapshot.logs,
    stopGridSnapshot.config.breakevenEnabled,
    accountSymbols,
  ]);

  // Main Screen: Hero live signal = active (RUNNING > fresh PENDING > open bot-managed order).
  const heroSignal = useMemo(() => {
    if (!isActive || screen !== 'main') return null;
    const filtered = applySecondaryFilters(symbolScopedSignals);
    const hasEnabledInd = SIGNAL_INDICATOR_ORDER.some((k) => Boolean(snapshot.indicatorConfig[k]?.enabled));
    if (!hasEnabledInd && stopGridSnapshot.config.enabled) {
      const sgRunning = stopGridLiveOrderSignals.find((s) => s.status === 'RUNNING');
      if (sgRunning) return sgRunning;
      const sgPending = stopGridLiveOrderSignals.find((s) => s.status === 'PENDING');
      if (sgPending) return sgPending;
    }
    const running = filtered.find(
      (s) => !s.isClosed && (s.status === 'RUNNING' || s.status === 'TP1' || s.status === 'TP2')
    );
    if (running) return running;
    if (stopGridSnapshot.config.enabled) {
      const sgRunning = stopGridLiveOrderSignals.find((s) => s.status === 'RUNNING');
      if (sgRunning) return sgRunning;
    }
    const pending = filtered.find((s) => s.status === 'PENDING' && !s.isClosed);
    if (pending) return pending;
    if (stopGridSnapshot.config.enabled) {
      const sgPending = stopGridLiveOrderSignals.find((s) => s.status === 'PENDING');
      if (sgPending) return sgPending;
    }
    const activeBotMatched = filtered.find((s) => getSignalBotOrderMatch(s)?.state === 'active');
    if (activeBotMatched) return activeBotMatched;
    return null;
  }, [
    isActive,
    screen,
    symbolScopedSignals,
    applySecondaryFilters,
    mtOpenTrades,
    combinedAutoRecords,
    snapshot.indicatorConfig,
    stopGridSnapshot.config.enabled,
    stopGridLiveOrderSignals,
  ]);

  heroSymbolIdRef.current = heroSignal?.symbolId ?? activeTargetSymbol.id;

  useEffect(() => {
    setHeroActionMode('idle');
  }, [heroSignal?.id, screen]);

  // Live quote & floating pips for hero signal (connected broker Bid/Ask + slipped openPrice aware)
  const heroLiveData = useMemo(() => {
    if (!heroSignal) return null;
    const heroMtMatch = getSignalBotOrderMatch(heroSignal);
    const brokerMetrics = resolveBrokerSignalDisplayMetrics(heroSignal, heroMtMatch);

    const verified =
      marketPriceService.getVerifiedLiveQuote(heroSignal.symbolId) ||
      marketPriceService.getVerifiedLiveQuote(heroSignal.symbolCode);
    const ticker = marketPriceService.getTicker(heroSignal.symbolId);
    const mtLiveQuotes = mtSession ? journalService.getLiveQuotes() : {};
    const mtLiveQuote =
      mtLiveQuotes[brokerMetrics.brokerSymbol] ||
      mtLiveQuotes[heroSignal.symbolCode] ||
      Object.entries(mtLiveQuotes).find(
        ([symKey]) =>
          symKey.toLowerCase() === brokerMetrics.brokerSymbol.toLowerCase() ||
          symKey.toLowerCase() === heroSignal.symbolCode.toLowerCase()
      )?.[1];

    const mtBid =
      mtLiveQuote && typeof mtLiveQuote.bid === 'number' && mtLiveQuote.bid > 0
        ? mtLiveQuote.bid
        : ticker?.isBrokerQuote && typeof ticker.bid === 'number' && ticker.bid > 0
          ? ticker.bid
          : 0;
    const mtAsk =
      mtLiveQuote && typeof mtLiveQuote.ask === 'number' && mtLiveQuote.ask > 0
        ? mtLiveQuote.ask
        : ticker?.isBrokerQuote && typeof ticker.ask === 'number' && ticker.ask > 0
          ? ticker.ask
          : 0;
    const mtQuotePrice =
      mtBid > 0 || mtAsk > 0
        ? heroSignal.status === 'PENDING'
          ? heroSignal.side === 'BUY'
            ? mtAsk || mtBid
            : mtBid || mtAsk
          : heroSignal.side === 'BUY'
            ? mtBid || mtAsk
            : mtAsk || mtBid
        : null;

    const livePrice =
      mtQuotePrice && mtQuotePrice > 0
        ? mtQuotePrice
        : verified?.price ??
          (heroTickerPrice && heroTickerPrice > 0
            ? heroTickerPrice
            : ticker?.verifiedLivePrice && ticker.verifiedLivePrice > 0
              ? ticker.verifiedLivePrice
              : ticker?.price && ticker.price > 0
                ? ticker.price
                : brokerMetrics.entryPrice);

    const diff =
      heroSignal.side === 'BUY'
        ? livePrice - brokerMetrics.entryPrice
        : brokerMetrics.entryPrice - livePrice;
    const floatingPips = computePricePips(
      diff,
      heroSignal.symbolCode,
      brokerMetrics.decimals,
      brokerMetrics.pipSize,
      undefined,
      brokerMetrics.entryPrice
    );
    const tp1Enabled = heroSignal.tp1Enabled !== false;
    const tp2Enabled = heroSignal.tp2Enabled !== false;
    const tp3Enabled = heroSignal.tp3Enabled !== false;
    const slEnabled = brokerMetrics.slEnabled;

    const activeTpCount =
      (tp1Enabled ? 1 : 0) + (tp2Enabled ? 1 : 0) + (tp3Enabled ? 1 : 0);
    const primaryTpLabel =
      activeTpCount === 1
        ? 'TP'
        : tp1Enabled
          ? 'TP 1'
          : tp2Enabled
            ? 'TP 2'
            : tp3Enabled
              ? 'TP 3'
              : 'TP';
    const primaryTpPrice = tp1Enabled
      ? brokerMetrics.tp1Price
      : tp2Enabled
        ? brokerMetrics.tp2Price
        : brokerMetrics.tp3Price;
    const primaryTpActive = tp1Enabled || tp2Enabled || tp3Enabled;

    const tp1Pips = Math.abs(
      computePricePips(
        primaryTpPrice - brokerMetrics.entryPrice,
        heroSignal.symbolCode,
        brokerMetrics.decimals,
        brokerMetrics.pipSize,
        undefined,
        brokerMetrics.entryPrice
      )
    );
    const slPips = Math.abs(
      computePricePips(
        brokerMetrics.slPrice - brokerMetrics.entryPrice,
        heroSignal.symbolCode,
        brokerMetrics.decimals,
        brokerMetrics.pipSize,
        undefined,
        brokerMetrics.entryPrice
      )
    );

    const displayPips = heroSignal.isClosed
      ? brokerMetrics.realizedClosedPips ?? heroSignal.resultPips
      : heroSignal.status === 'PENDING'
        ? 0
        : floatingPips;
    return {
      livePrice,
      isVerifiedLive: Boolean(verified?.price || mtQuotePrice),
      displayPips,
      primaryTpLabel,
      primaryTpPrice,
      primaryTpActive,
      slEnabled,
      tp1Pips,
      slPips,
      effectiveDecimals: brokerMetrics.decimals,
      effectiveEntryPrice: brokerMetrics.entryPrice,
      effectiveSlPrice: brokerMetrics.slPrice,
      effectiveBeTriggered: brokerMetrics.beTriggered,
      effectiveBeLockPrice: brokerMetrics.beLockPrice,
      effectiveBeOffsetPips: brokerMetrics.beOffsetPips,
    };
  }, [
    heroSignal,
    heroTickerPrice,
    mtSession,
    mtQuoteTickSeq,
    brokerAccountSymbols,
    mtOpenTrades,
    mtPendingOrders,
    mtClosedTrades,
  ]);

  const searchingLivePrice = useMemo(() => {
    if (heroSignal || selectedTargetSymbols.length !== 1) return null;
    const sym = activeTargetSymbol;
    const verified =
      marketPriceService.getVerifiedLiveQuote(sym.id) ||
      marketPriceService.getVerifiedLiveQuote(sym.code);
    const ticker = marketPriceService.getTicker(sym.id);
    const mtLiveQuotes = mtSession ? journalService.getLiveQuotes() : {};
    const mtLiveQuote =
      (sym.brokerSymbol ? mtLiveQuotes[sym.brokerSymbol] : undefined) || mtLiveQuotes[sym.code];
    const mtQuotePrice =
      mtLiveQuote && typeof mtLiveQuote.bid === 'number' && mtLiveQuote.bid > 0
        ? mtLiveQuote.bid
        : mtLiveQuote && typeof mtLiveQuote.ask === 'number' && mtLiveQuote.ask > 0
          ? mtLiveQuote.ask
          : null;
    const resolved =
      mtQuotePrice && mtQuotePrice > 0
        ? mtQuotePrice
        : verified?.price ??
          (heroTickerPrice && heroTickerPrice > 0
            ? heroTickerPrice
            : ticker?.verifiedLivePrice && ticker.verifiedLivePrice > 0
              ? ticker.verifiedLivePrice
              : ticker?.price && ticker.price > 0
                ? ticker.price
                : sym.defaultPrice && sym.defaultPrice > 0
                  ? sym.defaultPrice
                  : null);
    return resolved;
  }, [
    heroSignal,
    selectedTargetSymbols.length,
    activeTargetSymbol,
    heroTickerPrice,
    mtSession,
    mtQuoteTickSeq,
  ]);

  const mtExecutedHistorySignals = useMemo<AutoSignalItem[]>(() => {
    if (!isMtConnected || !mtSession || mtClosedTrades.length === 0) {
      return [];
    }
    const activeAccount = String(mtSession.accountNumber || '').trim();
    const trustedTicketMap = new Map<string, MtAutoTradeRecord>();
    for (const rec of combinedAutoRecords) {
      if (rec.status !== 'ordered' && rec.status !== 'closed') continue;
      if (activeAccount && rec.accountNumber && rec.accountNumber !== activeAccount) continue;
      const tk = String(rec.ticket || '').trim();
      if (tk && tk !== '0' && !tk.startsWith('opt_')) {
        trustedTicketMap.set(tk, rec);
      }
    }
    const hasAnyEnabledInd = SIGNAL_INDICATOR_ORDER.some((k) =>
      Boolean(snapshot.indicatorConfig[k]?.enabled)
    );
    const out: AutoSignalItem[] = [];
    for (const t of mtClosedTrades) {
      if (t.state !== 'closed') continue;
      const tk = String(t.ticket || '').trim();
      if (!tk || tk === '0' || tk.startsWith('opt_')) continue;
      const matchedRec = trustedTicketMap.get(tk);
      const isSg =
        isStopGridOrderComment(t.comment) ||
        matchedRec?.timeframeLabel === 'GRID' ||
        matchedRec?.timeframeLabel === 'STOP GRID';
      const isBot = isSg || isBotOrderComment(t.comment) || Boolean(matchedRec);
      if (!isBot) continue;

      if (isSg) {
        if (!stopGridSnapshot.config.enabled) continue;
      } else {
        const recInd = matchedRec?.primaryIndicator;
        if (recInd) {
          if (!snapshot.indicatorConfig[recInd]?.enabled) continue;
        } else if (!hasAnyEnabledInd) {
          continue;
        }
      }

      const symCode = resolveCanonicalSymbolCode(t.symbol) || t.symbol.toUpperCase();
      const matchedSym = findAnySymbol(symCode, accountSymbols);
      const symDigits =
        matchedSym?.decimals ?? (symCode === 'XAUUSD' ? 2 : symCode.includes('JPY') ? 3 : 5);
      const isSell = String(t.type || '').toUpperCase().includes('SELL');
      const openPx = Number(t.openPrice || 0);
      const closePx = Number(t.closePrice || 0);
      const pipSize = getPipMultiplier(
        symCode,
        symDigits,
        matchedSym?.pipSize,
        matchedSym?.category,
        openPx || closePx || undefined
      );
      const resPips =
        openPx > 0 && closePx > 0 && pipSize > 0
          ? Number((((isSell ? openPx - closePx : closePx - openPx) / pipSize)).toFixed(1))
          : 0;
      const openParsed = parseTradeTimeSec(t.openTime);
      const closeParsed = parseTradeTimeSec(t.closeTime) || openParsed;
      const openSec = openParsed?.sec ?? 0;
      const closeSec = closeParsed?.sec ?? openSec;
      const isWin = resPips > 0 || (resPips === 0 && Number(t.netProfit ?? 0) > 0);
      const slVal = Number(t.stopLoss || 0);
      const tpVal = Number(t.takeProfit || 0);
      const riskDist = slVal > 0 && openPx > 0 ? Math.abs(openPx - slVal) : 0;
      const resR =
        riskDist > 0 && openPx > 0 && closePx > 0
          ? Number((((isSell ? openPx - closePx : closePx - openPx) / riskDist)).toFixed(2))
          : isWin
            ? 1
            : -1;

      out.push({
        id: `mt_${tk}`,
        symbolId: matchedSym?.id || `bq_${symCode}`,
        symbolCode: symCode,
        symbolName: matchedSym?.name || symCode,
        decimals: symDigits,
        pipSize,
        timeframeSec: 60,
        timeframeLabel: isSg ? 'STOP GRID' : matchedRec?.timeframeLabel || 'MT',
        side: isSell ? 'SELL' : 'BUY',
        zoneTouchTime: openSec,
        confirmCandleTime: openSec,
        createdAtSec: closeSec || openSec,
        entryPrice: openPx,
        slPrice: slVal,
        slEnabled: Boolean(slVal),
        tp1Enabled: true,
        tp2Enabled: false,
        tp3Enabled: false,
        beEnabled: false,
        beTriggered: false,
        atrValue: 0,
        rrRatio: 2,
        tp1Price: tpVal,
        tp2Price: 0,
        tp3Price: 0,
        zoneTop: openPx,
        zoneBottom: openPx,
        primaryIndicator: matchedRec?.primaryIndicator || 'bbma',
        indicators: isSg
          ? []
          : matchedRec?.primaryIndicator
            ? [matchedRec.primaryIndicator]
            : [],
        zonesUsed: [],
        reasons: [
          isSg
            ? `Breakout Stop Grid · Tiket #${tk}`
            : `Order Bot MetaTrader · Tiket #${tk}`,
        ],
        status: isWin ? 'TP1' : 'SL',
        activatedAtSec: openSec,
        tp1HitAtSec: isWin ? (closeSec || openSec) : undefined,
        slHitAtSec: isWin ? undefined : (closeSec || openSec),
        closedAtSec: closeSec || openSec,
        closedReason: isWin ? 'tp' : 'sl',
        closedPrice: closePx,
        isClosed: true,
        resultPips: resPips,
        resultR: resR,
        verificationMethod: 'live_tick',
        isHistoricalReconstruction: false,
        lastEvaluatedAtSec: closeSec || openSec,
      });
    }
    return out.sort((a, b) => (b.closedAtSec ?? b.createdAtSec) - (a.closedAtSec ?? a.createdAtSec));
  }, [
    isMtConnected,
    mtSession,
    mtClosedTrades,
    combinedAutoRecords,
    accountSymbols,
    snapshot.indicatorConfig,
    stopGridSnapshot.config.enabled,
  ]);

  // Main Screen: "ROBOT HARI INI" includes active indicator signals and Stop Grid MT orders
  const mainTodayFiltered = useMemo(() => {
    if (!isActive || (screen !== 'main' && !(screen === 'settings' && returnScreen === 'main'))) {
      return [];
    }
    const todayRaw = autoSignalService.filterTodaySignals(symbolScopedSignals);
    const indicatorToday = applySecondaryFilters(todayRaw);
    const sgTodayClosed = stopGridSnapshot.config.enabled
      ? autoSignalService.filterTodaySignals(
          mtExecutedHistorySignals.filter((s) => isStopGridSignal(s))
        )
      : [];
    const sgLive = stopGridSnapshot.config.enabled ? stopGridLiveOrderSignals : [];
    const hasEnabledInd = SIGNAL_INDICATOR_ORDER.some((k) => Boolean(snapshot.indicatorConfig[k]?.enabled));
    const combined = hasEnabledInd
      ? [...sgLive, ...indicatorToday, ...sgTodayClosed]
      : [...sgLive, ...sgTodayClosed];
    return combined.sort((a, b) => (b.closedAtSec ?? b.createdAtSec) - (a.closedAtSec ?? a.createdAtSec));
  }, [
    isActive,
    screen,
    returnScreen,
    applySecondaryFilters,
    symbolScopedSignals,
    stopGridSnapshot.config.enabled,
    stopGridLiveOrderSignals,
    mtExecutedHistorySignals,
    isStopGridSignal,
    snapshot.indicatorConfig,
  ]);

  const todayStats = useMemo(() => {
    if (!isActive || screen !== 'main') {
      return autoSignalService.computeStats([]);
    }
    return autoSignalService.computeStats(mainTodayFiltered);
  }, [isActive, screen, mainTodayFiltered]);

  // History Screen: Harian / Mingguan / Custom recap
  const historyPeriodBoundsSec = useMemo(
    () =>
      autoSignalService.getPeriodBoundsSec(
        historyPeriodMode,
        historyCustomStartDate,
        historyCustomEndDate
      ),
    [historyPeriodMode, historyCustomStartDate, historyCustomEndDate]
  );

  const stopGridSymbol = useMemo(
    () =>
      findAnySymbol(
        stopGridSnapshot.config.symbolId.replace(/^bq_broker_/, '').replace(/^bq_/, ''),
        accountSymbols
      ) ||
      ALL_SYMBOLS.find((s) => s.id === stopGridSnapshot.config.symbolId) ||
      currentSymbol,
    [stopGridSnapshot.config.symbolId, accountSymbols, currentSymbol]
  );

  const stopGridPendingOrders = useMemo(
    () =>
      isMtConnected && mtSession
        ? stopGridBotService.getMatchingPendingOrders(
            mtPendingOrders,
            mtSession.accountNumber,
            mtSession.platform
          )
        : [],
    [isMtConnected, mtSession, mtPendingOrders, stopGridSnapshot.logs]
  );

  const stopGridOpenTrades = useMemo(
    () =>
      isMtConnected && mtSession
        ? stopGridBotService.getMatchingOpenTrades(
            mtOpenTrades,
            mtSession.accountNumber,
            mtSession.platform
          )
        : [],
    [isMtConnected, mtSession, mtOpenTrades, stopGridSnapshot.logs]
  );

  const stopGridClosedTrades = useMemo(
    () =>
      isMtConnected && mtSession
        ? stopGridBotService.getMatchingClosedTrades(
            mtClosedTrades,
            mtSession.accountNumber,
            mtSession.platform
          )
        : [],
    [isMtConnected, mtSession, mtClosedTrades, stopGridSnapshot.logs]
  );

  const stopGridStats = useMemo(
    () =>
      stopGridBotService.computeStatsFromClosedTrades(
        stopGridClosedTrades,
        stopGridOpenTrades.length
      ),
    [stopGridClosedTrades, stopGridOpenTrades.length]
  );

  const isHistoryContext =
    screen === 'history' ||
    screen === 'history_settings' ||
    (screen === 'settings' && returnScreen === 'history');

  const historyPeriodCounts = useMemo(() => {
    if (!isActive || !isHistoryContext) {
      return { daily: 0, weekly: 0, custom: 0 };
    }
    return {
      daily: autoSignalService.filterSignalsByPeriod(mtExecutedHistorySignals, 'daily').length,
      weekly: autoSignalService.filterSignalsByPeriod(mtExecutedHistorySignals, 'weekly').length,
      custom: autoSignalService.filterSignalsByPeriod(
        mtExecutedHistorySignals,
        'custom',
        historyCustomStartDate,
        historyCustomEndDate
      ).length,
    };
  }, [
    isActive,
    isHistoryContext,
    mtExecutedHistorySignals,
    historyCustomStartDate,
    historyCustomEndDate,
  ]);

  const historyFilteredSignals = useMemo(() => {
    if (!isActive || (screen !== 'history' && !(screen === 'settings' && returnScreen === 'history'))) {
      return [];
    }
    return autoSignalService.filterSignalsByPeriod(
      mtExecutedHistorySignals,
      historyPeriodMode,
      historyCustomStartDate,
      historyCustomEndDate
    );
  }, [
    isActive,
    screen,
    returnScreen,
    mtExecutedHistorySignals,
    historyPeriodMode,
    historyCustomStartDate,
    historyCustomEndDate,
  ]);

  const historyStats = useMemo(() => {
    if (!isActive || screen !== 'history') {
      return autoSignalService.computeStats([]);
    }
    return autoSignalService.computeStats(historyFilteredSignals);
  }, [isActive, screen, historyFilteredSignals]);

  const historyPeriodLabel = useMemo(() => {
    if (historyPeriodMode === 'weekly') return 'REKAP MINGGUAN';
    if (historyPeriodMode === 'custom') return 'REKAP CUSTOM';
    return 'REKAP HARIAN';
  }, [historyPeriodMode]);

  const historyDateRangeText = useMemo(() => {
    if (!isActive || screen !== 'history') return '';
    if (historyPeriodMode === 'daily') {
      return formatFullIndoDate(
        historyFilteredSignals[0]?.createdAtSec ?? Math.floor(Date.now() / 1000)
      );
    }
    const startD = new Date(historyPeriodBoundsSec.startSec * 1000);
    const endD = new Date(historyPeriodBoundsSec.endSec * 1000);
    const sameDay =
      startD.getFullYear() === endD.getFullYear() &&
      startD.getMonth() === endD.getMonth() &&
      startD.getDate() === endD.getDate();
    if (sameDay) {
      return formatFullIndoDate(historyPeriodBoundsSec.startSec);
    }
    const startTxt = `${startD.getDate()} ${SHORT_MONTHS_ID[startD.getMonth()] || ''}`;
    const endTxt = `${endD.getDate()} ${SHORT_MONTHS_ID[endD.getMonth()] || ''} ${endD.getFullYear()}`;
    return `${startTxt} – ${endTxt}`;
  }, [isActive, screen, historyPeriodMode, historyPeriodBoundsSec, historyFilteredSignals]);

  const historySymbolLabelsById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const sym of selectedTargetSymbols) {
      map[sym.id] = sym.code;
    }
    return map;
  }, [selectedTargetSymbols]);

  const historyTargetSymbolIds = useMemo(
    () => selectedTargetSymbols.map((s) => s.id),
    [selectedTargetSymbols]
  );

  const historyTargetSymbolIdsKey = useMemo(
    () => historyTargetSymbolIds.join(','),
    [historyTargetSymbolIds]
  );

  useEffect(() => {
    if (
      !isActive ||
      (screen !== 'history' && screen !== 'history_settings') ||
      selectedTargetSymbols.length === 0
    ) {
      return;
    }

    const force = periodCoverageForceRef.current;
    periodCoverageForceRef.current = false;

    const totalCount = selectedTargetSymbols.length * 9;

    // Fast path: if already loaded & fresh for this period (and user didn't click Refresh), show instantaneously!
    if (
      !force &&
      autoSignalService.isCoverageAlreadyLoadedForPeriod(
        historyTargetSymbolIds,
        historyPeriodBoundsSec.startSec
      )
    ) {
      const readySnap = autoSignalService.getCachedPeriodCoverageSnapshot(
        historyTargetSymbolIds,
        historyPeriodBoundsSec.startSec,
        historyPeriodBoundsSec.endSec
      );
      if (readySnap) {
        setPeriodCoverageSnap({
          ...readySnap,
          isLoading: false,
          completedCount: totalCount,
          totalCount,
          activeLabel: '',
        });
        return;
      }
    }

    const cachedSnap = autoSignalService.getCachedPeriodCoverageSnapshot(
      historyTargetSymbolIds,
      historyPeriodBoundsSec.startSec,
      historyPeriodBoundsSec.endSec
    );
    if (cachedSnap && !force) {
      setPeriodCoverageSnap(cachedSnap);
    } else if (force || !cachedSnap) {
      setPeriodCoverageSnap({
        isLoading: true,
        completedCount: cachedSnap?.completedCount ?? 0,
        totalCount,
        activeLabel: 'Memeriksa sampel 1m – 1w...',
        entries:
          cachedSnap?.entries && cachedSnap.entries.length > 0
            ? cachedSnap.entries
            : autoSignalService.getCandleCoverageForSymbols(historyTargetSymbolIds),
        exhaustedKeys: cachedSnap?.exhaustedKeys ?? [],
        errorKeys: cachedSnap?.errorKeys ?? [],
        targetStartSec: historyPeriodBoundsSec.startSec,
        targetEndSec: historyPeriodBoundsSec.endSec,
      });
    }

    let cancelled = false;
    void autoSignalService.ensurePeriodCoverageForSymbols(
      selectedTargetSymbols,
      historyPeriodBoundsSec.startSec,
      historyPeriodBoundsSec.endSec,
      {
        forceRefresh: force,
        onProgress: (nextSnap) => {
          if (!cancelled) {
            setPeriodCoverageSnap(nextSnap);
          }
        },
      }
    );

    return () => {
      cancelled = true;
    };
  }, [
    isActive,
    screen,
    historyTargetSymbolIdsKey,
    historyPeriodBoundsSec.startSec,
    historyPeriodBoundsSec.endSec,
    periodCoverageRefreshTick,
  ]);

  const historyCandleCoverage = useMemo(() => {
    if (!isActive || (screen !== 'history' && screen !== 'history_settings')) return [];
    if (periodCoverageSnap && periodCoverageSnap.entries.length > 0) {
      return periodCoverageSnap.entries;
    }
    return autoSignalService.getCandleCoverageForSymbols(historyTargetSymbolIds);
  }, [
    isActive,
    screen,
    historyTargetSymbolIds,
    periodCoverageSnap,
    snapshot.scanProgress,
    snapshot.lastScanCompletedAtMs,
  ]);

  const isLoadingHistoryCoverage = Boolean(periodCoverageSnap?.isLoading);

  // Active ordered list for the currently displayed view (Main = SINYAL HARI INI, History = RIWAYAT SIGNAL)
  const orderedSignals = useMemo(() => {
    if (
      !isActive ||
      screen === 'settings' ||
      screen === 'bot_settings' ||
      screen === 'vps_settings' ||
      screen === 'mt_settings' ||
      screen === 'indicator_edit' ||
      screen === 'stop_grid_edit'
    ) {
      return [];
    }
    if (screen === 'history') {
      if (historyOutcomeFilter === 'profit') {
        return historyFilteredSignals.filter(
          (s) =>
            s.status === 'TP1' ||
            s.status === 'TP2' ||
            s.status === 'TP3' ||
            (s.isClosed && s.status === 'RUNNING' && (s.resultPips ?? 0) > 0)
        );
      }
      if (historyOutcomeFilter === 'loss') {
        return historyFilteredSignals.filter(
          (s) =>
            s.status === 'SL' ||
            (s.isClosed && s.closedReason !== 'be' && s.status === 'RUNNING' && (s.resultPips ?? 0) < 0)
        );
      }
      return historyFilteredSignals;
    }
    const activeOnes = mainTodayFiltered.filter((s) => !s.isClosed);
    const closedOnes = mainTodayFiltered.filter((s) => s.isClosed);
    return [...activeOnes, ...closedOnes];
  }, [isActive, screen, historyFilteredSignals, historyOutcomeFilter, mainTodayFiltered]);

  // Reset rendered cards strictly to 5 whenever view/filters change
  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_CARDS);
    hasScrolledRef.current = false;
  }, [
    screen,
    historyOutcomeFilter,
    historyPeriodMode,
    historyCustomStartDate,
    historyCustomEndDate,
    snapshot.indicatorConfig,
  ]);

  // Restore scroll & carousel position when navigating back from nested pages
  React.useLayoutEffect(() => {
    const prevScreen = prevScreenRef.current;
    prevScreenRef.current = screen;

    const resetViewportContainers = () => {
      if (typeof window !== 'undefined' && (window.scrollX !== 0 || window.scrollY !== 0)) {
        window.scrollTo(0, 0);
      }
      let node: HTMLElement | null = rootContainerRef.current;
      while (node) {
        if (node.scrollTop !== 0) node.scrollTop = 0;
        if (node.scrollLeft !== 0) node.scrollLeft = 0;
        node = node.parentElement;
      }
      if (scrollContainerRef.current && scrollContainerRef.current.scrollLeft !== 0) {
        scrollContainerRef.current.scrollLeft = 0;
      }
    };

    resetViewportContainers();

    const el = scrollContainerRef.current;
    if (!el) return;

    const isReturning =
      prevScreen !== screen &&
      ((prevScreen === 'indicator_edit' && screen === 'settings') ||
        (prevScreen === 'bot_settings' && screen === 'settings') ||
        (prevScreen === 'vps_settings' && screen === 'bot_settings') ||
        (prevScreen === 'mt_settings' && screen !== 'mt_settings') ||
        ((prevScreen === 'settings' || prevScreen === 'bot_settings' || prevScreen === 'history' || prevScreen === 'history_settings') &&
          screen === 'main') ||
        ((prevScreen === 'settings' || prevScreen === 'bot_settings' || prevScreen === 'history_settings') &&
          screen === 'history'));

    if (isReturning) {
      const savedTop = savedScrollTopByScreenRef.current[screen] ?? 0;
      const clampScrollTop = (targetEl: HTMLDivElement) => {
        const maxTop = Math.max(0, targetEl.scrollHeight - targetEl.clientHeight);
        return Math.max(0, Math.min(savedTop, maxTop));
      };
      el.scrollTop = clampScrollTop(el);
      requestAnimationFrame(() => {
        resetViewportContainers();
        if (scrollContainerRef.current && prevScreenRef.current === screen) {
          scrollContainerRef.current.scrollTop = clampScrollTop(scrollContainerRef.current);
        }
      });
    } else if (prevScreen !== screen) {
      savedScrollTopByScreenRef.current[screen] = 0;
      el.scrollTop = 0;
      requestAnimationFrame(() => {
        resetViewportContainers();
      });
    }
  }, [isActive, screen]);

  // Render strictly 5 cards initially, +5 on scroll
  const visibleSignals = useMemo(
    () => orderedSignals.slice(0, visibleCount),
    [orderedSignals, visibleCount]
  );

  const hasMoreSignals = visibleSignals.length < orderedSignals.length;

  const loadMoreBatch = React.useCallback(() => {
    const now = Date.now();
    if (now - lastLoadMoreTsRef.current < 120) return;
    lastLoadMoreTsRef.current = now;
    setVisibleCount((prev) => Math.min(orderedSignals.length, prev + SCROLL_LOAD_STEP));
  }, [orderedSignals.length]);

  const handleBodyScroll = React.useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    savedScrollTopByScreenRef.current[screen] = el.scrollTop;
    if (!hasMoreSignals) return;
    if (el.scrollTop > 12) {
      hasScrolledRef.current = true;
    }
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (hasScrolledRef.current && distanceToBottom <= 160) {
      loadMoreBatch();
    }
  }, [screen, hasMoreSignals, loadMoreBatch]);

  useEffect(() => {
    const rootEl = scrollContainerRef.current;
    const targetEl = loadMoreSentinelRef.current;
    if (!rootEl || !targetEl || !hasMoreSignals || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!hasScrolledRef.current) return;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            loadMoreBatch();
            break;
          }
        }
      },
      { root: rootEl, rootMargin: '140px 0px', threshold: 0.01 }
    );
    observer.observe(targetEl);
    return () => observer.disconnect();
  }, [hasMoreSignals, loadMoreBatch, visibleSignals.length]);

  const timeframeCountsByTf = useMemo(() => {
    const counts = new Map<number, number>();
    if (!isActive || screen !== 'indicator_edit') return counts;
    const indCfg = snapshot.indicatorConfig;
    const stratSymbolId = editingStrategySymbol.id;
    for (let i = 0; i < snapshot.signals.length; i++) {
      const sig = snapshot.signals[i];
      if (sig.timeframeSec < 60 || sig.symbolId !== stratSymbolId) continue;
      const inds =
        Array.isArray(sig.indicators) && sig.indicators.length > 0
          ? sig.indicators
          : sig.primaryIndicator
            ? [sig.primaryIndicator]
            : [];
      if (!inds.includes(editingIndicator)) continue;
      if (!sig.isClosed && !doesSignalMatchIndicatorConfig(sig, editingIndicator, indCfg)) {
        continue;
      }
      if (
        sig.isClosed &&
        sig.configSnapshot?.indicatorConfig &&
        !areIndicatorSubConfigsEqual(
          editingIndicator,
          sig.configSnapshot.indicatorConfig,
          indCfg,
          sig.timeframeSec
        )
      ) {
        continue;
      }
      counts.set(sig.timeframeSec, (counts.get(sig.timeframeSec) || 0) + 1);
    }
    return counts;
  }, [
    isActive,
    screen,
    snapshot.signals,
    editingStrategySymbol.id,
    editingIndicator,
    snapshot.indicatorConfig,
  ]);

  const timeframeMatrix = useMemo(() => {
    if (!isActive || screen !== 'indicator_edit') return [];
    return ALL_SCAN_TIMEFRAMES.map((tf) => {
      const p = snapshot.scanProgress[`${editingStrategySymbol.id}_${tf.value}`];
      const isBusy = p?.status === 'loading' || p?.status === 'scanning';
      return {
        ...tf,
        isBusy,
        totalCount: timeframeCountsByTf.get(tf.value) || 0,
      };
    });
  }, [isActive, screen, editingStrategySymbol.id, snapshot.scanProgress, timeframeCountsByTf]);

  const symbolDropdownOptions = useMemo(() => {
    const ordered: SymbolInfo[] = [];
    const seen = new Set<string>();
    const addUnique = (s?: SymbolInfo) => {
      if (!s || seen.has(s.id)) return;
      seen.add(s.id);
      ordered.push(s);
    };
    addUnique(accountSymbols.find((s) => s.id === currentSymbol.id));
    for (const code of DEFAULT_SCAN_SYMBOL_CODES) {
      addUnique(findAnySymbol(code, accountSymbols));
    }
    for (const s of accountSymbols) {
      addUnique(s);
    }
    return ordered;
  }, [accountSymbols, currentSymbol]);

  const disabledIndicatorCount = SIGNAL_INDICATOR_ORDER.filter(
    (k) => !snapshot.indicatorConfig[k].enabled
  ).length;
  const activeIndicatorCount = SIGNAL_INDICATOR_ORDER.length - disabledIndicatorCount;
  const isTargetSignalsLoading = useMemo(() => {
    if (!isActive || activeIndicatorCount === 0) return false;
    if (snapshot.isScanning) return true;
    if (!snapshot.hasCompletedInitialHydration) return true;
    const completedSet = new Set(snapshot.completedScanSymbolIds);
    const scanningSet = new Set(snapshot.scanningSymbolIds);
    for (const sym of selectedTargetSymbols) {
      if (scanningSet.has(sym.id)) return true;
      const isVpsOnly =
        autoSignalService.isVpsAuthoritativeForSymbol(sym) &&
        !autoSignalService.shouldRunLocalFallbackScan(sym);
      if (!isVpsOnly && !completedSet.has(sym.id)) return true;
      if (isVpsOnly && !completedSet.has(sym.id) && (vpsSnapshot.isSyncing || !vpsSnapshot.status)) {
        return true;
      }
    }
    return false;
  }, [
    isActive,
    activeIndicatorCount,
    snapshot.isScanning,
    snapshot.hasCompletedInitialHydration,
    snapshot.completedScanSymbolIds,
    snapshot.scanningSymbolIds,
    selectedTargetSymbols,
    vpsSnapshot.isSyncing,
    vpsSnapshot.status,
  ]);
  const hasAnyCustomIndicatorEnabled = SIGNAL_INDICATOR_ORDER.some(
    (k) => snapshot.indicatorConfig[k].enabled !== DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS[k].enabled
  );
  const hasAnyCustomSignalTf = SIGNAL_INDICATOR_ORDER.some((k) => {
    const cfgTfs = Array.from(
      new Set<number>(snapshot.indicatorConfig[k].signalTimeframes || [])
    ).sort((a, b) => a - b);
    const defTfs = Array.from(
      new Set<number>(DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS[k].signalTimeframes || [])
    ).sort((a, b) => a - b);
    return cfgTfs.length !== defTfs.length || cfgTfs.some((tf, idx) => tf !== defTfs[idx]);
  });

  const activeFilterCount =
    (hasAnyCustomSignalTf ? 1 : 0) +
    (hasAnyCustomIndicatorEnabled ? 1 : 0);

  const openSettingsScreen = (from: 'main' | 'history') => {
    setReturnScreen(from);
    setScreen('settings');
  };

  const openBotSettingsScreen = (from: 'main' | 'history' = 'main') => {
    setReturnScreen(from);
    setScreen('bot_settings');
  };

  const updateStrategyBotRules = (
    key: AutoSignalIndicatorKey,
    partial: Partial<AutoSignalBotExecutionRules>
  ) => {
    const current = getStrategyBotRules(
      autoSignalService.getIndicatorConfig(),
      key,
      mtAutoTradeService.getSnapshot().config
    );
    autoSignalService.setIndicatorConfig({
      [key]: {
        botRules: {
          ...current,
          ...partial,
        },
      },
    });
  };

  const resetStrategyBotRules = (key: AutoSignalIndicatorKey) => {
    autoSignalService.setIndicatorConfig({
      [key]: {
        botRules: { ...DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES },
      },
    });
  };

  const triggerDebouncedIndicatorRescan = React.useCallback(
    (immediate = false, overrideSymbols?: SymbolInfo[]) => {
      indicatorNeedsRescanRef.current = true;
      if (indicatorRescanTimerRef.current !== null) {
        clearTimeout(indicatorRescanTimerRef.current);
        indicatorRescanTimerRef.current = null;
      }
      const runRescan = async () => {
        if (!indicatorNeedsRescanRef.current) return;
        indicatorNeedsRescanRef.current = false;
        const targets =
          overrideSymbols && overrideSymbols.length > 0
            ? Array.from(
                new Map(
                  [...selectedTargetSymbols, ...overrideSymbols].map((s) => [s.id, s])
                ).values()
              )
            : selectedTargetSymbols;
        const hasVpsTargets = targets.some((sym) =>
          autoSignalService.isVpsAuthoritativeForSymbol(sym)
        );
        const flushPromise = vpsAutoTradeService.flushPendingSync();
        if (flushPromise && hasVpsTargets) {
          await flushPromise.catch(() => false);
        }
        const tfList = ALL_SCAN_TIMEFRAMES.map((t) => t.value);
        if (targets.length === 1) {
          void autoSignalService.scanSymbolAcrossTimeframes(targets[0], tfList, {
            forceRefresh: false,
          });
        } else if (targets.length > 1) {
          void autoSignalService.scanWatchlist(targets, tfList, {
            forceRefresh: false,
          });
        }
      };
      if (immediate) {
        void runRescan();
      } else {
        indicatorRescanTimerRef.current = window.setTimeout(() => {
          void runRescan();
        }, 450);
      }
    },
    [selectedTargetSymbols]
  );

  const updateBbmaConfig = (partial: Partial<AutoSignalBbmaConfig>) => {
    autoSignalService.setIndicatorConfig({ bbma: partial });
    triggerDebouncedIndicatorRescan(false);
  };

  const toggleIndicatorEnabled = (key: AutoSignalIndicatorKey) => {
    const nextEnabled = !autoSignalService.getIndicatorConfig()[key].enabled;
    autoSignalService.setIndicatorConfig({ [key]: { enabled: nextEnabled } });
    triggerDebouncedIndicatorRescan(false);
  };

  const updateIndicatorSignalTimeframes = (
    key: AutoSignalIndicatorKey,
    nextTfs: number[]
  ) => {
    autoSignalService.setIndicatorConfig({ [key]: { signalTimeframes: nextTfs } });
    triggerDebouncedIndicatorRescan(false);
  };

  const toggleIndicatorSignalTimeframe = (
    key: AutoSignalIndicatorKey,
    tfSec: number
  ) => {
    const current = snapshot.indicatorConfig[key].signalTimeframes || [];
    const next = current.includes(tfSec)
      ? current.filter((item) => item !== tfSec)
      : [...current, tfSec];
    updateIndicatorSignalTimeframes(key, next);
  };

  const updateIndicatorStrategyTimeframes = (
    key: AutoSignalIndicatorKey,
    nextTfs: number[]
  ) => {
    autoSignalService.setIndicatorConfig({ [key]: { strategyTimeframes: nextTfs } });
    triggerDebouncedIndicatorRescan(false);
  };

  const toggleIndicatorStrategyTimeframe = (
    key: AutoSignalIndicatorKey,
    tfSec: number
  ) => {
    const current = snapshot.indicatorConfig[key].strategyTimeframes || [];
    const next = current.includes(tfSec)
      ? current.filter((item) => item !== tfSec)
      : [...current, tfSec].sort((a, b) => a - b);
    updateIndicatorStrategyTimeframes(key, next);
  };

  const resetAllSignalFilters = () => {
    if (hasAnyCustomIndicatorEnabled || hasAnyCustomSignalTf) {
      autoSignalService.setIndicatorConfig({
        bbma: {
          enabled: DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.bbma.enabled,
          signalTimeframes: [...DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.bbma.signalTimeframes],
        },
      });
      triggerDebouncedIndicatorRescan(false);
    }
  };

  const parsePipDraft = (raw: string): number | null => {
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed <= 0) return null;
    return Math.round(parsed * 10) / 10;
  };

  const sanitizePipTextInput = (raw: string): string => {
    let out = '';
    let hasDot = false;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (ch >= '0' && ch <= '9') {
        out += ch;
      } else if ((ch === '.' || ch === ',') && !hasDot) {
        out += ch;
        hasDot = true;
      }
    }
    return out;
  };

  const parsePctDraft = (raw: string): number => {
    const cleaned = raw.trim().replace(',', '.');
    const fallbackPct = DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.beTriggerPct ?? 20;
    if (!cleaned) return fallbackPct;
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed <= 0) return fallbackPct;
    return Math.max(5, Math.min(95, Math.round(parsed)));
  };

  const parseOffsetDraft = (raw: string): number => {
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned) return 0;
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.min(500, Math.round(parsed * 10) / 10);
  };

  type SlTpDraftField = 'sl' | 'tp1' | 'tp2' | 'tp3' | 'bePct' | 'beTrigPips' | 'beOffset';

  const commitStrategySlTpDrafts = (
    targetInd: AutoSignalIndicatorKey,
    drafts: Record<SlTpDraftField, string>,
    extraPatch?: Partial<AutoSignalSlTpConfig>
  ) => {
    const latestIndCfg = autoSignalService.getIndicatorConfig();
    const targetSym = resolveStrategySymbol(targetInd, latestIndCfg);
    const baseSlTp = getStrategySlTpConfig(
      latestIndCfg,
      targetInd,
      autoSignalService.getSlTpConfig(),
      targetSym.code
    );
    const nextSlTp: AutoSignalSlTpConfig = {
      ...baseSlTp,
      slPips: parsePipDraft(drafts.sl),
      tp1Pips: parsePipDraft(drafts.tp1),
      tp2Pips: parsePipDraft(drafts.tp2),
      tp3Pips: parsePipDraft(drafts.tp3),
      beTriggerPct: parsePctDraft(drafts.bePct),
      beTriggerPips: parsePipDraft(drafts.beTrigPips),
      beOffsetPips: parseOffsetDraft(drafts.beOffset),
      ...extraPatch,
    };
    autoSignalService.setIndicatorConfig({
      [targetInd]: {
        symbolId: targetSym.id,
        slTpConfig: nextSlTp,
      },
    });
  };

  const flushSlTpPipsDrafts = (
    override?: Partial<Record<SlTpDraftField, string>>
  ) => {
    if (slTpCommitTimerRef.current !== null) {
      clearTimeout(slTpCommitTimerRef.current);
      slTpCommitTimerRef.current = null;
      const targetInd = slTpCommitTargetIndRef.current || editingIndicatorRef.current;
      const merged = { ...draftsRef.current, ...override };
      commitStrategySlTpDrafts(targetInd, merged);
      return;
    }
    if (override) {
      const targetInd = editingIndicatorRef.current;
      const merged = { ...draftsRef.current, ...override };
      commitStrategySlTpDrafts(targetInd, merged);
    }
  };

  const setFieldDraftValue = (field: SlTpDraftField, value: string) => {
    draftsRef.current = { ...draftsRef.current, [field]: value };
    if (field === 'sl') setSlPipsDraft(value);
    else if (field === 'tp1') setTp1PipsDraft(value);
    else if (field === 'tp2') setTp2PipsDraft(value);
    else if (field === 'tp3') setTp3PipsDraft(value);
    else if (field === 'bePct') setBePctDraft(value);
    else if (field === 'beTrigPips') setBeTrigPipsDraft(value);
    else setBeOffsetDraft(value);
  };

  const handlePipDraftChange = (field: SlTpDraftField, rawValue: string) => {
    const sanitized =
      field === 'bePct' ? rawValue.replace(/[^0-9]/g, '').slice(0, 2) : sanitizePipTextInput(rawValue);
    setFieldDraftValue(field, sanitized);
    if (slTpCommitTimerRef.current !== null) {
      clearTimeout(slTpCommitTimerRef.current);
    }
    const targetInd = editingIndicatorRef.current;
    slTpCommitTargetIndRef.current = targetInd;
    const snapshotDrafts = { ...draftsRef.current, [field]: sanitized };
    slTpCommitTimerRef.current = window.setTimeout(() => {
      slTpCommitTimerRef.current = null;
      commitStrategySlTpDrafts(targetInd, snapshotDrafts);
    }, 350);
  };

  const clearSinglePipField = (field: SlTpDraftField) => {
    const fallback =
      field === 'bePct' ? String(DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.beTriggerPct ?? 20) : '';
    setFieldDraftValue(field, fallback);
    flushSlTpPipsDrafts({ [field]: fallback });
  };

  const toggleSlTpField = (
    key: keyof Pick<AutoSignalSlTpConfig, 'slEnabled' | 'tp1Enabled' | 'tp2Enabled' | 'tp3Enabled' | 'beEnabled'>
  ) => {
    if (slTpCommitTimerRef.current !== null) {
      clearTimeout(slTpCommitTimerRef.current);
      slTpCommitTimerRef.current = null;
    }
    const targetInd = editingIndicatorRef.current;
    slTpCommitTargetIndRef.current = targetInd;
    const current = editingStrategySlTp[key];
    commitStrategySlTpDrafts(targetInd, draftsRef.current, { [key]: !current });
  };

  const setBeTriggerMode = (mode: AutoSignalBeTriggerMode) => {
    if (slTpCommitTimerRef.current !== null) {
      clearTimeout(slTpCommitTimerRef.current);
      slTpCommitTimerRef.current = null;
    }
    const targetInd = editingIndicatorRef.current;
    slTpCommitTargetIndRef.current = targetInd;
    const merged = draftsRef.current;
    const nextTriggerPips =
      mode === 'pips' && !parsePipDraft(merged.beTrigPips)
        ? 25
        : parsePipDraft(merged.beTrigPips);
    if (mode === 'pips' && !merged.beTrigPips) {
      setFieldDraftValue('beTrigPips', '25');
    }
    commitStrategySlTpDrafts(targetInd, merged, {
      beTriggerMode: mode,
      beTriggerPips: nextTriggerPips,
    });
  };

  const handleSelectStrategySymbol = (key: AutoSignalIndicatorKey, sym: SymbolInfo) => {
    flushSlTpPipsDrafts();
    const latestIndCfg = autoSignalService.getIndicatorConfig();
    const prevSym = resolveStrategySymbol(key, latestIndCfg);
    const prevSlTp = getStrategySlTpConfig(
      latestIndCfg,
      key,
      autoSignalService.getSlTpConfig(),
      prevSym.code
    );
    const prevDefaults = getDefaultSlTpConfigForSymbol(prevSym);
    const isUsingPrevDefaults = JSON.stringify(prevSlTp) === JSON.stringify(prevDefaults);
    const nextSlTp = isUsingPrevDefaults
      ? { ...getDefaultSlTpConfigForSymbol(sym) }
      : { ...prevSlTp };

    autoSignalService.setIndicatorConfig(
      {
        [key]: {
          symbolId: sym.id,
          slTpConfig: nextSlTp,
        },
      },
      { rescanSymbols: [sym] }
    );
    triggerDebouncedIndicatorRescan(true, [sym]);
  };

  const isCustomIndicatorConfig = useMemo(() => {
    return SIGNAL_INDICATOR_ORDER.some((k) => {
      const cur = snapshot.indicatorConfig[k];
      const def = DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS[k];
      const curRest = { ...cur, symbolId: undefined };
      const defRest = { ...def, symbolId: undefined };
      const curSymId = cur.symbolId || defaultSignalSymbolId;
      return (
        curSymId !== defaultSignalSymbolId ||
        JSON.stringify(curRest) !== JSON.stringify(defRest)
      );
    });
  }, [snapshot.indicatorConfig, defaultSignalSymbolId]);

  const resetAllSettings = () => {
    if (slTpCommitTimerRef.current !== null) {
      clearTimeout(slTpCommitTimerRef.current);
      slTpCommitTimerRef.current = null;
    }
    const resetTargetSym =
      accountSymbols.find((s) => s.id === defaultSignalSymbolId) || currentSymbol;
    const resetDefaults = getDefaultSlTpConfigForSymbol(resetTargetSym);
    resetAllSignalFilters();
    const defaultSlDraft = resetDefaults.slPips ? String(resetDefaults.slPips) : '';
    const defaultTp1Draft = resetDefaults.tp1Pips ? String(resetDefaults.tp1Pips) : '';
    const defaultTp2Draft = resetDefaults.tp2Pips ? String(resetDefaults.tp2Pips) : '';
    const defaultTp3Draft = resetDefaults.tp3Pips ? String(resetDefaults.tp3Pips) : '';
    const defaultBePctDraft = String(resetDefaults.beTriggerPct ?? 20);
    const defaultBeTrigPipsDraft = resetDefaults.beTriggerPips
      ? String(resetDefaults.beTriggerPips)
      : '';
    const defaultBeOffsetDraft =
      resetDefaults.beOffsetPips && resetDefaults.beOffsetPips > 0
        ? String(resetDefaults.beOffsetPips)
        : '';
    draftsRef.current = {
      sl: defaultSlDraft,
      tp1: defaultTp1Draft,
      tp2: defaultTp2Draft,
      tp3: defaultTp3Draft,
      bePct: defaultBePctDraft,
      beTrigPips: defaultBeTrigPipsDraft,
      beOffset: defaultBeOffsetDraft,
    };
    setSlPipsDraft(defaultSlDraft);
    setTp1PipsDraft(defaultTp1Draft);
    setTp2PipsDraft(defaultTp2Draft);
    setTp3PipsDraft(defaultTp3Draft);
    setBePctDraft(defaultBePctDraft);
    setBeTrigPipsDraft(defaultBeTrigPipsDraft);
    setBeOffsetDraft(defaultBeOffsetDraft);
    autoSignalService.resetIndicatorConfig(undefined, [resetTargetSym]);
    autoSignalService.reconcileIndicatorSymbolsForTradingMode(
      effectiveTradingMode,
      accountSymbols
    );
    void autoSignalService.setSlTpConfig({ ...resetDefaults });
    triggerDebouncedIndicatorRescan(true, [resetTargetSym]);
  };

  const returnMatchingCount =
    returnScreen === 'history' ? historyFilteredSignals.length : mainTodayFiltered.length;

  const editingTargetDisplayName =
    editingStrategySymbol.nameId ||
    (editingStrategySymbol.name.startsWith(`${editingStrategySymbol.code} · `)
      ? editingStrategySymbol.name.slice(`${editingStrategySymbol.code} · `.length)
      : editingStrategySymbol.name);

  const editingSymbolLabel = `${editingStrategySymbol.code} — ${editingTargetDisplayName}`;

  const openPicker = (type: Exclude<SettingsPickerType, null>) => {
    setSymbolPickerTarget('indicator');
    setActivePicker(type);
  };

  const slTpRowItems: Array<{
    field: 'sl' | 'tp1' | 'tp2' | 'tp3';
    enabledKey: 'slEnabled' | 'tp1Enabled' | 'tp2Enabled' | 'tp3Enabled';
    label: string;
    ratioBadge: string;
    placeholder: string;
    draft: string;
  }> = [
    {
      field: 'sl',
      enabledKey: 'slEnabled',
      label: 'SL',
      ratioBadge: 'Stop',
      placeholder: 'Auto',
      draft: slPipsDraft,
    },
    {
      field: 'tp1',
      enabledKey: 'tp1Enabled',
      label: 'TP1',
      ratioBadge: '1:1',
      placeholder: 'Auto 1:1',
      draft: tp1PipsDraft,
    },
    {
      field: 'tp2',
      enabledKey: 'tp2Enabled',
      label: 'TP2',
      ratioBadge: '1:2',
      placeholder: 'Auto 1:2',
      draft: tp2PipsDraft,
    },
    {
      field: 'tp3',
      enabledKey: 'tp3Enabled',
      label: 'TP3',
      ratioBadge: '1:3',
      placeholder: 'Auto 1:3',
      draft: tp3PipsDraft,
    },
  ];

  const activeStrategyCount =
    activeIndicatorCount + (stopGridSnapshot.config.enabled ? 1 : 0);
  const totalStrategyCount = SIGNAL_INDICATOR_ORDER.length + 1;

  const buildBbmaTooltipContext = (
    indicatorKey: AutoSignalIndicatorKey,
    extra?: {
      liveSpreadPips?: number | null;
      activeMaxSpreadPips?: number;
      isLiveSpreadWide?: boolean;
      activeGuardsCount?: number;
    }
  ): BbmaTooltipContext | null => {
    if (indicatorKey !== 'bbma') return null;
    const stratSym = editingStrategySymbol;
    const botRules = editingStrategyBotRules;
    const spreadBaseline = getInstitutionalSpreadBaseline(stratSym.code, stratSym.category);
    const defaultGuardsCount = [
      botRules.newsFilterEnabled,
      botRules.hmrFilterEnabled,
      botRules.spreadFilterEnabled,
      botRules.sidewaysFilterEnabled,
    ].filter(Boolean).length;
    const indEntry = snapshot.indicatorConfig[indicatorKey];
    const autoMax =
      botRules.maxSpreadPips !== null && botRules.maxSpreadPips > 0
        ? botRules.maxSpreadPips
        : spreadBaseline.autoMaxPips;
    return {
      symbolCode: stratSym.code,
      strategyTitle: SIGNAL_INDICATOR_META[indicatorKey].shortTitle,
      slTp: editingStrategySlTp,
      botRules,
      bbma: snapshot.indicatorConfig.bbma,
      strategyTfCount: Array.isArray(indEntry.strategyTimeframes)
        ? indEntry.strategyTimeframes.length
        : 0,
      signalTfCount: Array.isArray(indEntry.signalTimeframes)
        ? indEntry.signalTimeframes.length
        : 0,
      liveSpreadPips: extra?.liveSpreadPips ?? null,
      activeMaxSpreadPips: extra?.activeMaxSpreadPips ?? autoMax,
      isLiveSpreadWide: extra?.isLiveSpreadWide ?? false,
      activeGuardsCount: extra?.activeGuardsCount ?? defaultGuardsCount,
    };
  };

  const renderSettingSectionHeader = (
    title: string,
    rightSlot?: React.ReactNode,
    subtitle?: string,
    helpId?: BbmaHelpId,
    tooltipCtx?: BbmaTooltipContext | null
  ) => (
    <div className="flex flex-col gap-1 pb-2.5 border-b border-[#ebe3d4] dark:border-[#2a2520] min-w-0">
      <div className="flex items-center justify-between gap-2.5 min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="w-[3px] h-3.5 rounded-full bg-[#ea580c] dark:bg-[#fb923c] shrink-0" />
          <h4 className="font-sans font-extrabold text-[11.5px] sm:text-[12px] uppercase tracking-[0.07em] text-[#18140f] dark:text-[#f5f2eb] leading-none truncate">
            {title}
          </h4>
          {helpId && tooltipCtx && (
            <BbmaTooltipTrigger
              id={helpId}
              label={title}
              activeHelpId={activeBbmaHelpId}
              onToggle={toggleBbmaHelp}
            />
          )}
        </div>
        {rightSlot && <div className="shrink-0 flex items-center">{rightSlot}</div>}
      </div>
      {subtitle && (
        <p className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug pl-[11px]">
          {subtitle}
        </p>
      )}
      {helpId && tooltipCtx && (
        <BbmaTooltipPanel
          id={helpId}
          activeHelpId={activeBbmaHelpId}
          ctx={tooltipCtx}
          onClose={() => setActiveBbmaHelpId(null)}
          className="mt-1.5"
        />
      )}
    </div>
  );

  const renderSettingFieldLabel = (
    label: string,
    description?: string,
    helpId?: BbmaHelpId,
    tooltipCtx?: BbmaTooltipContext | null
  ) => (
    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
      <div className="flex items-center gap-1.5 min-w-0">
        <span className="text-[12px] font-sans font-semibold text-[#18140f] dark:text-[#f5f2eb] leading-snug truncate">
          {label}
        </span>
        {helpId && tooltipCtx && (
          <BbmaTooltipTrigger
            id={helpId}
            label={label}
            activeHelpId={activeBbmaHelpId}
            onToggle={toggleBbmaHelp}
          />
        )}
      </div>
      {description && (
        <span className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
          {description}
        </span>
      )}
    </div>
  );

  const renderSettingSwitchRow = (opts: {
    id?: string;
    label: string;
    description?: string;
    badge?: string;
    badgeTone?: 'neutral' | 'green' | 'red' | 'amber';
    checked: boolean;
    onChange: (checked: boolean) => void;
    withTopBorder?: boolean;
    helpId?: BbmaHelpId;
    tooltipCtx?: BbmaTooltipContext | null;
  }) => {
    const badgeCls =
      opts.badgeTone === 'green'
        ? 'bg-[#059669]/12 text-[#047857] dark:bg-[#34d399]/15 dark:text-[#34d399]'
        : opts.badgeTone === 'red'
          ? 'bg-[#e11d48]/12 text-[#be123c] dark:bg-[#fb7185]/15 dark:text-[#fb7185]'
          : opts.badgeTone === 'amber'
            ? 'bg-[#ea580c]/12 text-[#c2410c] dark:bg-[#fb923c]/15 dark:text-[#fb923c]'
            : 'bg-[#e7e1d4]/75 text-[#6d665c] dark:bg-[#231f1b] dark:text-[#a69e91]';

    if (opts.helpId && opts.tooltipCtx) {
      return (
        <div
          className={`flex flex-col ${
            opts.withTopBorder ? 'border-t border-[#ebe3d4] dark:border-[#2a2520]' : ''
          }`}
        >
          <div
            onClick={() => opts.onChange(!opts.checked)}
            className="w-full text-left flex items-center justify-between gap-3 min-h-[42px] py-2 cursor-pointer select-none"
          >
            <div className="min-w-0 flex-1 flex flex-col gap-0.5">
              <div className="min-w-0 flex flex-wrap items-center gap-x-1.5 gap-y-1">
                <span className="text-[12px] font-sans font-semibold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                  {opts.label}
                </span>
                <BbmaTooltipTrigger
                  id={opts.helpId}
                  label={opts.label}
                  activeHelpId={activeBbmaHelpId}
                  onToggle={toggleBbmaHelp}
                />
                {opts.badge && (
                  <span
                    className={`px-2 py-0.5 rounded-md text-[9.5px] font-mono-num font-bold tabular-nums whitespace-nowrap shrink-0 ${badgeCls}`}
                  >
                    {opts.badge}
                  </span>
                )}
              </div>
              {opts.description && (
                <span className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
                  {opts.description}
                </span>
              )}
            </div>
            <button
              type="button"
              id={opts.id}
              role="switch"
              aria-checked={opts.checked}
              aria-label={opts.label}
              onClick={(e) => {
                e.stopPropagation();
                opts.onChange(!opts.checked);
              }}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                opts.checked
                  ? 'bg-[#ea580c] border-[#ea580c] dark:bg-[#ea580c] dark:border-[#fb923c]'
                  : 'bg-[#d8cfc0] border-[#c9bfae] dark:bg-[#2a2520] dark:border-[#3a342d]'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                  opts.checked
                    ? 'translate-x-[17px] fintech-knob'
                    : 'translate-x-[2px] bg-[#faf7ef] dark:bg-[#a69e91]'
                }`}
              />
            </button>
          </div>
          <BbmaTooltipPanel
            id={opts.helpId}
            activeHelpId={activeBbmaHelpId}
            ctx={opts.tooltipCtx}
            onClose={() => setActiveBbmaHelpId(null)}
            className="mb-2"
          />
        </div>
      );
    }

    return (
      <button
        type="button"
        id={opts.id}
        role="switch"
        aria-checked={opts.checked}
        onClick={() => opts.onChange(!opts.checked)}
        className={`w-full text-left flex items-center justify-between gap-3 min-h-[42px] py-2 cursor-pointer select-none ${
          opts.withTopBorder ? 'border-t border-[#ebe3d4] dark:border-[#2a2520]' : ''
        }`}
      >
        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
          <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[12px] font-sans font-semibold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
              {opts.label}
            </span>
            {opts.badge && (
              <span
                className={`px-2 py-0.5 rounded-md text-[9.5px] font-mono-num font-bold tabular-nums whitespace-nowrap shrink-0 ${badgeCls}`}
              >
                {opts.badge}
              </span>
            )}
          </div>
          {opts.description && (
            <span className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
              {opts.description}
            </span>
          )}
        </div>
        <span
          aria-hidden="true"
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
            opts.checked
              ? 'bg-[#ea580c] border-[#ea580c] dark:bg-[#ea580c] dark:border-[#fb923c]'
              : 'bg-[#d8cfc0] border-[#c9bfae] dark:bg-[#2a2520] dark:border-[#3a342d]'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
              opts.checked
                ? 'translate-x-[17px] fintech-knob'
                : 'translate-x-[2px] bg-[#faf7ef] dark:bg-[#a69e91]'
            }`}
          />
        </span>
      </button>
    );
  };

  const renderStrategyInstrumentSlTpCard = (indicatorKey: AutoSignalIndicatorKey) => {
    const stratMeta = SIGNAL_INDICATOR_META[indicatorKey];
    const stratSymbol = editingStrategySymbol;
    const stratSlTp = editingStrategySlTp;
    const beEnabled = stratSlTp.beEnabled !== false;
    const beMode: AutoSignalBeTriggerMode = stratSlTp.beTriggerMode || 'auto';
    const activeTpKeys = [
      stratSlTp.tp1Enabled ? 'TP1' : null,
      stratSlTp.tp2Enabled ? 'TP2' : null,
      stratSlTp.tp3Enabled ? 'TP3' : null,
    ].filter((x): x is string => x !== null);
    const activeTpCount = activeTpKeys.length;
    const firstActiveTp = activeTpKeys[0] || null;
    const beOffset = stratSlTp.beOffsetPips ?? 0;
    const bePct =
      stratSlTp.beTriggerPct ?? (DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.beTriggerPct ?? 20);
    const beFixedPips =
      stratSlTp.beTriggerPips && stratSlTp.beTriggerPips > 0
        ? stratSlTp.beTriggerPips
        : 25;

    const beStatusBadge = !beEnabled
      ? 'Nonaktif'
      : beMode === 'auto'
        ? activeTpCount === 1
          ? `Auto · 50% ${firstActiveTp}`
          : activeTpCount >= 2
            ? `Auto · ${firstActiveTp} Hit`
            : 'Auto · 1:1 Risk'
        : beMode === 'tp_pct'
          ? `${bePct}% ${firstActiveTp || '1:1'}`
          : `+${beFixedPips} pips`;

    const bbmaCtx = buildBbmaTooltipContext(indicatorKey);

    return (
      <section
        aria-label={`Pair dan Target Risiko ${stratMeta.shortTitle}`}
        className="fintech-card rounded-2xl p-4 flex flex-col gap-3.5 min-w-0"
      >
        {renderSettingSectionHeader(
          'PAIR & TARGET RISIKO',
          undefined,
          'Pilih aset trading, batas rugi (SL), target untung (TP), dan pengaman modal.',
          'pair_risk',
          bbmaCtx
        )}

        {/* Pair Selector */}
        <button
          type="button"
          id="select_signal_symbol"
          aria-label={`Pilih Pair untuk ${stratMeta.shortTitle}`}
          onClick={() => openPicker('symbol')}
          className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-[#f7f3ea]/85 dark:bg-[#191613] border border-[#dfd7c7] dark:border-[#2f2a24] hover:border-[#ea580c] flex items-center justify-between gap-2.5 text-left cursor-pointer transition-colors"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <PairIcon symbol={stratSymbol} size="sm" className="shrink-0" />
            <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#716d66] dark:text-[#a69e91] shrink-0">
              Pair
            </span>
            <span className="text-[12px] font-mono-num font-bold text-[#18140f] dark:text-[#f5f2eb] truncate">
              {editingSymbolLabel}
            </span>
          </span>
          <ChevronDown className="w-4 h-4 text-[#716d66] dark:text-[#a69e91] shrink-0" />
        </button>

        {/* Target SL / TP Grid */}
        <div className="pt-3 border-t border-[#ebe3d4] dark:border-[#2a2520] flex flex-col gap-2.5">
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb]">
                  SL &amp; TP (Pips)
                </span>
                {bbmaCtx && (
                  <BbmaTooltipTrigger
                    id="sl_tp"
                    label="SL & TP (Pips)"
                    activeHelpId={activeBbmaHelpId}
                    onToggle={toggleBbmaHelp}
                  />
                )}
              </div>
              <span className="text-[10px] font-mono-num font-medium text-[#716d66] dark:text-[#a69e91]">
                Kosong = Auto
              </span>
            </div>
            <p className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
              SL = batas rugi, TP1–3 = target untung bertahap (rasio 1:1–1:3). Kosongkan agar dihitung otomatis.
            </p>
            {bbmaCtx && (
              <BbmaTooltipPanel
                id="sl_tp"
                activeHelpId={activeBbmaHelpId}
                ctx={bbmaCtx}
                onClose={() => setActiveBbmaHelpId(null)}
                className="mt-1.5"
              />
            )}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {slTpRowItems.map((item) => {
              const isEnabled = stratSlTp[item.enabledKey];
              const isSl = item.field === 'sl';
              return (
                <div
                  key={item.field}
                  className={`p-3 rounded-xl border transition-all flex flex-col gap-2.5 ${
                    isEnabled
                      ? 'border-[#e6dfd1] dark:border-[#2f2a24] bg-[#f7f3ea]/80 dark:bg-[#191613]'
                      : 'border-[#e6dfd1]/60 dark:border-[#25211c] bg-[#f4efe4]/45 dark:bg-[#151310]/60 opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          !isEnabled
                            ? 'bg-[#a69e91]'
                            : isSl
                              ? 'bg-[#e11d48]'
                              : 'bg-[#059669]'
                        }`}
                      />
                      <span
                        className={`text-[11.5px] font-mono-num font-extrabold whitespace-nowrap ${
                          isEnabled
                            ? 'text-[#121110] dark:text-[#f5f2eb]'
                            : 'text-[#716d66] dark:text-[#a69e91]'
                        }`}
                      >
                        {item.label}
                      </span>
                      <span className="text-[9.5px] font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91] whitespace-nowrap">
                        {isEnabled ? item.ratioBadge : 'Off'}
                      </span>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={isEnabled}
                      aria-label={`Aktifkan ${item.label}`}
                      id={`toggle_signal_${item.field}`}
                      onClick={() => toggleSlTpField(item.enabledKey)}
                      className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                        isEnabled
                          ? 'bg-[#ea580c] border-[#ea580c] dark:bg-[#ea580c] dark:border-[#fb923c]'
                          : 'bg-[#d8cfc0] border-[#c9bfae] dark:bg-[#2a2520] dark:border-[#3a342d]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3 w-3 rounded-full transition-transform ${
                          isEnabled
                            ? 'translate-x-[15px] fintech-knob'
                            : 'translate-x-[2px] bg-[#faf7ef] dark:bg-[#a69e91]'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="relative w-full">
                    <input
                      id={`input_signal_${item.field}_pips`}
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-form-type="other"
                      data-lpignore="true"
                      disabled={!isEnabled}
                      value={isEnabled ? item.draft : ''}
                      onFocus={() => {
                        focusedFieldRef.current[item.field] = true;
                      }}
                      onChange={(e) => handlePipDraftChange(item.field, e.target.value)}
                      onBlur={() => {
                        focusedFieldRef.current[item.field] = false;
                        const parsed = parsePipDraft(draftsRef.current[item.field]);
                        const normalizedDraft = parsed ? String(parsed) : '';
                        if (draftsRef.current[item.field] !== normalizedDraft) {
                          setFieldDraftValue(item.field, normalizedDraft);
                        }
                        flushSlTpPipsDrafts({ [item.field]: normalizedDraft });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.currentTarget.blur();
                        }
                      }}
                      placeholder={isEnabled ? item.placeholder : 'Nonaktif'}
                      className={`w-full h-9 pl-2.5 pr-9 rounded-lg fintech-input text-[11.5px] font-mono-num font-bold tabular-nums outline-none transition-colors select-text ${
                        !isEnabled
                          ? 'opacity-60 text-[#716d66] placeholder:text-[#8c8478] cursor-not-allowed'
                          : 'text-[#121110] dark:text-[#f5f2eb] placeholder:text-[#716d66] placeholder:font-semibold focus:border-[#ea580c] dark:focus:border-[#fb923c]'
                      }`}
                    />
                    {isEnabled && item.draft.trim() !== '' ? (
                      <button
                        type="button"
                        aria-label={`Reset ${item.label} ke Auto`}
                        onClick={() => clearSinglePipField(item.field)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-[#ded6c5]/70 dark:hover:bg-[#302b26] flex items-center justify-center text-[#716d66] dark:text-[#a69e91] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    ) : (
                      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[9.5px] font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91]">
                        pips
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Break Even Otomatis */}
        <div className="pt-3 border-t border-[#ebe3d4] dark:border-[#2a2520] flex flex-col gap-2.5">
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between gap-3 min-h-[30px] min-w-0">
              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                <span className="text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] truncate">
                  Break Even (BE)
                </span>
                {bbmaCtx && (
                  <BbmaTooltipTrigger
                    id="breakeven"
                    label="Break Even (BE)"
                    activeHelpId={activeBbmaHelpId}
                    onToggle={toggleBbmaHelp}
                  />
                )}
                <span
                  className={`px-2 py-0.5 rounded-md text-[9.5px] font-mono-num font-bold tabular-nums whitespace-nowrap shrink-0 ${
                    beEnabled
                      ? 'bg-[#ea580c]/12 text-[#c2410c] dark:bg-[#fb923c]/15 dark:text-[#fb923c]'
                      : 'bg-[#e7e1d4]/75 text-[#6d665c] dark:bg-[#231f1b] dark:text-[#a69e91]'
                  }`}
                >
                  {beStatusBadge}
                </span>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={beEnabled}
                aria-label="Aktifkan Break Even Otomatis"
                id="toggle_signal_be"
                onClick={() => toggleSlTpField('beEnabled')}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                  beEnabled
                    ? 'bg-[#ea580c] border-[#ea580c] dark:bg-[#ea580c] dark:border-[#fb923c]'
                    : 'bg-[#d8cfc0] border-[#c9bfae] dark:bg-[#2a2520] dark:border-[#3a342d]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                    beEnabled
                      ? 'translate-x-[17px] fintech-knob'
                      : 'translate-x-[2px] bg-[#faf7ef] dark:bg-[#a69e91]'
                  }`}
                />
              </button>
            </div>
            <p className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
              Geser SL otomatis ke titik aman agar posisi tidak berbalik rugi saat sudah profit.
            </p>
            {bbmaCtx && (
              <BbmaTooltipPanel
                id="breakeven"
                activeHelpId={activeBbmaHelpId}
                ctx={bbmaCtx}
                onClose={() => setActiveBbmaHelpId(null)}
                className="mt-1.5"
              />
            )}
          </div>

          {beEnabled && (
            <>
              {/* Segmented Mode Control */}
              <div className="flex flex-col gap-1.5">
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#efe9da]/80 dark:bg-[#141210] border border-[#e6dfd1] dark:border-[#2a2520]">
                  {(
                    [
                      { id: 'auto' as const, label: 'Auto' },
                      { id: 'tp_pct' as const, label: '% Target' },
                      { id: 'pips' as const, label: 'Pips' },
                    ] as const
                  ).map((modeOpt) => {
                    const active = beMode === modeOpt.id;
                    return (
                      <button
                        key={modeOpt.id}
                        type="button"
                        id={`btn_signal_be_mode_${modeOpt.id}`}
                        aria-pressed={active}
                        onClick={() => setBeTriggerMode(modeOpt.id)}
                        className={`h-8 px-2 rounded-lg text-[10.5px] font-mono-num font-bold whitespace-nowrap transition-all cursor-pointer ${
                          active
                            ? 'bg-[#ea580c] text-[#faf7ef] shadow-sm'
                            : 'text-[#544d42] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb]'
                        }`}
                      >
                        {modeOpt.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug px-0.5">
                  {beMode === 'auto'
                    ? 'Mode Auto: pemicu menyesuaikan otomatis (50% TP atau saat TP1 tersentuh).'
                    : beMode === 'tp_pct'
                      ? 'Mode % Target: BE aktif saat profit mencapai persentase jarak menuju TP1.'
                      : 'Mode Pips: BE aktif setelah harga bergerak profit sesuai jumlah pips.'}
                </p>
              </div>

              {/* Symmetrical 2-Column BE Parameters */}
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl border border-[#e5ded1] dark:border-[#2f2a24] bg-[#f7f3ea]/70 dark:bg-[#191613] flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-1 min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-[11px] font-sans font-bold text-[#121110] dark:text-[#f5f2eb] whitespace-nowrap">
                        Pemicu
                      </span>
                      {bbmaCtx && (
                        <BbmaTooltipTrigger
                          id="be_trigger"
                          label="Pemicu Break Even"
                          activeHelpId={activeBbmaHelpId}
                          onToggle={toggleBbmaHelp}
                        />
                      )}
                    </div>
                    <span className="text-[9.5px] font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91] whitespace-nowrap">
                      {beMode === 'auto'
                        ? activeTpCount === 1
                          ? '50% TP'
                          : activeTpCount >= 2
                            ? 'TP Hit'
                            : '1:1'
                        : beMode === 'tp_pct'
                          ? '5–95%'
                          : 'Min Pips'}
                    </span>
                  </div>

                  {beMode === 'auto' ? (
                    <div className="w-full h-9 px-2.5 rounded-lg fintech-input flex items-center justify-between gap-1.5">
                      <span className="text-[11px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] tabular-nums truncate">
                        {activeTpCount === 1
                          ? `50% ${firstActiveTp}`
                          : activeTpCount >= 2
                            ? `${firstActiveTp} Hit`
                            : '1:1 Risk'}
                      </span>
                      <span className="text-[9.5px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] shrink-0">
                        Auto
                      </span>
                    </div>
                  ) : beMode === 'tp_pct' ? (
                    <div className="relative w-full">
                      <input
                        id="input_signal_be_pct"
                        type="text"
                        inputMode="numeric"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-form-type="other"
                        data-lpignore="true"
                        value={bePctDraft}
                        onFocus={() => {
                          focusedFieldRef.current.bePct = true;
                        }}
                        onChange={(e) => handlePipDraftChange('bePct', e.target.value)}
                        onBlur={() => {
                          focusedFieldRef.current.bePct = false;
                          const normalized = String(parsePctDraft(draftsRef.current.bePct));
                          if (draftsRef.current.bePct !== normalized) {
                            setFieldDraftValue('bePct', normalized);
                          }
                          flushSlTpPipsDrafts({ bePct: normalized });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                        }}
                        placeholder="50"
                        className="w-full h-9 pl-2.5 pr-9 rounded-lg fintech-input text-[11.5px] font-mono-num font-bold tabular-nums outline-none text-[#121110] dark:text-[#f5f2eb] placeholder:text-[#716d66] focus:border-[#ea580c] dark:focus:border-[#fb923c] select-text"
                      />
                      {bePctDraft.trim() !== '' && bePctDraft.trim() !== '50' ? (
                        <button
                          type="button"
                          aria-label="Reset Persen BE ke 50%"
                          onClick={() => clearSinglePipField('bePct')}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-[#ded6c5]/70 dark:hover:bg-[#302b26] flex items-center justify-center text-[#716d66] dark:text-[#a69e91] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      ) : (
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[9.5px] font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91]">
                          %
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="relative w-full">
                      <input
                        id="input_signal_be_trigger_pips"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-form-type="other"
                        data-lpignore="true"
                        value={beTrigPipsDraft}
                        onFocus={() => {
                          focusedFieldRef.current.beTrigPips = true;
                        }}
                        onChange={(e) => handlePipDraftChange('beTrigPips', e.target.value)}
                        onBlur={() => {
                          focusedFieldRef.current.beTrigPips = false;
                          const parsed = parsePipDraft(draftsRef.current.beTrigPips);
                          const normalized = parsed ? String(parsed) : '25';
                          if (draftsRef.current.beTrigPips !== normalized) {
                            setFieldDraftValue('beTrigPips', normalized);
                          }
                          flushSlTpPipsDrafts({ beTrigPips: normalized });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                        }}
                        placeholder="25"
                        className="w-full h-9 pl-2.5 pr-9 rounded-lg fintech-input text-[11.5px] font-mono-num font-bold tabular-nums outline-none text-[#121110] dark:text-[#f5f2eb] placeholder:text-[#716d66] focus:border-[#ea580c] dark:focus:border-[#fb923c] select-text"
                      />
                      {beTrigPipsDraft.trim() !== '' ? (
                        <button
                          type="button"
                          aria-label="Reset Pemicu BE Pips"
                          onClick={() => clearSinglePipField('beTrigPips')}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-[#ded6c5]/70 dark:hover:bg-[#302b26] flex items-center justify-center text-[#716d66] dark:text-[#a69e91] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      ) : (
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[9.5px] font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91]">
                          pips
                        </span>
                      )}
                    </div>
                  )}
                  <span className="text-[9.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
                    {beMode === 'auto'
                      ? 'Titik mulai aktifnya BE'
                      : beMode === 'tp_pct'
                        ? 'Aktif saat % TP1 tercapai'
                        : 'Aktif saat profit capai pips'}
                  </span>
                </div>

                <div className="p-2.5 rounded-xl border border-[#e5ded1] dark:border-[#2f2a24] bg-[#f7f3ea]/70 dark:bg-[#191613] flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-1 min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-[11px] font-sans font-bold text-[#121110] dark:text-[#f5f2eb] whitespace-nowrap">
                        Kunci Profit
                      </span>
                      {bbmaCtx && (
                        <BbmaTooltipTrigger
                          id="be_lock"
                          label="Kunci Profit"
                          activeHelpId={activeBbmaHelpId}
                          onToggle={toggleBbmaHelp}
                        />
                      )}
                    </div>
                    <span className="text-[9.5px] font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91] whitespace-nowrap tabular-nums">
                      {beOffset > 0 ? `+${beOffset}p` : 'Entry'}
                    </span>
                  </div>

                  <div className="relative w-full">
                    <input
                      id="input_signal_be_offset_pips"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      data-form-type="other"
                      data-lpignore="true"
                      value={beOffsetDraft}
                      onFocus={() => {
                        focusedFieldRef.current.beOffset = true;
                      }}
                      onChange={(e) => handlePipDraftChange('beOffset', e.target.value)}
                      onBlur={() => {
                        focusedFieldRef.current.beOffset = false;
                        const parsed = parseOffsetDraft(draftsRef.current.beOffset);
                        const normalized = parsed > 0 ? String(parsed) : '';
                        if (draftsRef.current.beOffset !== normalized) {
                          setFieldDraftValue('beOffset', normalized);
                        }
                        flushSlTpPipsDrafts({ beOffset: normalized });
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                      }}
                      placeholder="0 (Entry)"
                      className="w-full h-9 pl-2.5 pr-9 rounded-lg fintech-input text-[11.5px] font-mono-num font-bold tabular-nums outline-none text-[#121110] dark:text-[#f5f2eb] placeholder:text-[#716d66] placeholder:font-semibold focus:border-[#ea580c] dark:focus:border-[#fb923c] select-text"
                    />
                    {beOffsetDraft.trim() !== '' ? (
                      <button
                        type="button"
                        aria-label="Reset Lock Profit ke Entry (0)"
                        onClick={() => clearSinglePipField('beOffset')}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-[#ded6c5]/70 dark:hover:bg-[#302b26] flex items-center justify-center text-[#716d66] dark:text-[#a69e91] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    ) : (
                      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[9.5px] font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91]">
                        pips
                      </span>
                    )}
                  </div>
                  <span className="text-[9.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
                    SL digeser +pips dari entry (0 = impas)
                  </span>
                </div>
              </div>
              {bbmaCtx && (
                <>
                  <BbmaTooltipPanel
                    id="be_trigger"
                    activeHelpId={activeBbmaHelpId}
                    ctx={bbmaCtx}
                    onClose={() => setActiveBbmaHelpId(null)}
                  />
                  <BbmaTooltipPanel
                    id="be_lock"
                    activeHelpId={activeBbmaHelpId}
                    ctx={bbmaCtx}
                    onClose={() => setActiveBbmaHelpId(null)}
                  />
                </>
              )}
            </>
          )}
        </div>
      </section>
    );
  };

  const renderStrategyBotExecutionCard = (indicatorKey: AutoSignalIndicatorKey) => {
    const stratMeta = SIGNAL_INDICATOR_META[indicatorKey];
    const stratSym = resolveStrategySymbol(indicatorKey, snapshot.indicatorConfig);
    const stratBotRules = editingStrategyBotRules;
    const defRules = DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES;
    const spreadBaseline = getInstitutionalSpreadBaseline(stratSym.code, stratSym.category);
    const liveMtQuotes = mtSession ? journalService.getLiveQuotes() : {};
    const liveBrokerQ =
      (stratSym.brokerSymbol ? liveMtQuotes[stratSym.brokerSymbol] : undefined) ||
      liveMtQuotes[stratSym.code];
    const liveSpreadPips =
      liveBrokerQ && liveBrokerQ.bid > 0 && liveBrokerQ.ask > liveBrokerQ.bid
        ? Math.max(
            0,
            Number(
              computePricePips(
                liveBrokerQ.ask - liveBrokerQ.bid,
                stratSym.code,
                stratSym.decimals ?? 5,
                stratSym.pipSize,
                stratSym.category,
                liveBrokerQ.bid
              ).toFixed(1)
            )
          )
        : null;
    const activeMaxSpreadPips =
      stratBotRules.maxSpreadPips !== null && stratBotRules.maxSpreadPips > 0
        ? stratBotRules.maxSpreadPips
        : spreadBaseline.autoMaxPips;
    const isLiveSpreadWide =
      liveSpreadPips !== null &&
      stratBotRules.spreadFilterEnabled &&
      liveSpreadPips > activeMaxSpreadPips;

    const indEntry = snapshot.indicatorConfig[indicatorKey];
    const previewTfSec =
      Array.isArray(indEntry.signalTimeframes) && indEntry.signalTimeframes.length > 0
        ? indEntry.signalTimeframes[0]
        : 300;
    const previewTfLabel = formatSignalTimeframeLabel(previewTfSec);
    void sidewaysPreviewTick;
    let previewCandles = stratBotRules.sidewaysFilterEnabled
      ? autoSignalService.getCandlesForSignalOverlay(stratSym.id, previewTfSec)
      : [];
    if (
      stratBotRules.sidewaysFilterEnabled &&
      previewCandles.length < 30 &&
      (stratSym.isBrokerLive || stratSym.id.startsWith('bq_broker_'))
    ) {
      const canonSym = findAnySymbol(resolveCanonicalSymbolCode(stratSym.code));
      if (canonSym && canonSym.id !== stratSym.id) {
        const canonCandles = autoSignalService.getCandlesForSignalOverlay(canonSym.id, previewTfSec);
        if (canonCandles.length > previewCandles.length) {
          previewCandles = canonCandles;
        }
      }
    }
    const liveSidewaysCheck = stratBotRules.sidewaysFilterEnabled
      ? evaluateInstitutionalSidewaysGuard({
          symbolCode: stratSym.code,
          timeframeLabel: previewTfLabel,
          candles: previewCandles,
          rules: stratBotRules,
        })
      : null;
    const sidewaysSensitivityLabel =
      stratBotRules.sidewaysSensitivity === 'strict'
        ? 'Ketat'
        : stratBotRules.sidewaysSensitivity === 'relaxed'
          ? 'Longgar'
          : 'Seimbang';

    const isCustomRules =
      Math.abs(stratBotRules.lotSize - defRules.lotSize) >= 0.001 ||
      stratBotRules.slEnabled !== defRules.slEnabled ||
      stratBotRules.autoCloseOnSignalEnd !== defRules.autoCloseOnSignalEnd ||
      stratBotRules.autoCloseOnOppositeSignal !== defRules.autoCloseOnOppositeSignal ||
      stratBotRules.newsFilterEnabled !== defRules.newsFilterEnabled ||
      stratBotRules.newsImpactScope !== defRules.newsImpactScope ||
      stratBotRules.newsBeforeMinutes !== defRules.newsBeforeMinutes ||
      stratBotRules.newsAfterMinutes !== defRules.newsAfterMinutes ||
      stratBotRules.hmrFilterEnabled !== defRules.hmrFilterEnabled ||
      stratBotRules.hmrGuardMode !== defRules.hmrGuardMode ||
      stratBotRules.spreadFilterEnabled !== defRules.spreadFilterEnabled ||
      stratBotRules.maxSpreadPips !== defRules.maxSpreadPips ||
      stratBotRules.sidewaysFilterEnabled !== defRules.sidewaysFilterEnabled ||
      stratBotRules.sidewaysSensitivity !== defRules.sidewaysSensitivity;

    const newsMinuteOptions = [5, 10, 15, 30, 45, 60, 90, 120];
    const spreadPresets = [2.0, 3.5, 5.0, 8.0];
    const activeGuardsList = [
      stratBotRules.newsFilterEnabled ? 'News' : null,
      stratBotRules.hmrFilterEnabled ? 'HMR' : null,
      stratBotRules.spreadFilterEnabled ? 'Spread' : null,
      stratBotRules.sidewaysFilterEnabled ? 'Sideways' : null,
    ].filter((x): x is string => x !== null);

    const bbmaCtx = buildBbmaTooltipContext(indicatorKey, {
      liveSpreadPips,
      activeMaxSpreadPips,
      isLiveSpreadWide,
      activeGuardsCount: activeGuardsList.length,
    });

    return (
      <>
        {/* LOT & AUTO-TRADE */}
        <section
          aria-label={`Lot dan Aturan Auto-Trade ${stratMeta.shortTitle}`}
          className="fintech-card rounded-2xl p-4 flex flex-col gap-3.5 min-w-0"
        >
          {renderSettingSectionHeader(
            'LOT & AUTO-TRADE',
            isCustomRules ? (
              <button
                type="button"
                id={`btn_reset_strategy_bot_rules_${indicatorKey}`}
                onClick={() => resetStrategyBotRules(indicatorKey)}
                className="px-2.5 py-1 rounded-lg fintech-pill-inactive text-[10px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c] cursor-pointer transition-colors"
              >
                Reset
              </button>
            ) : undefined,
            'Atur volume transaksi & cara robot mengelola posisi otomatis.',
            'lot_autotrade',
            bbmaCtx
          )}

          {/* Lot Order */}
          <div className="rounded-xl border border-[#e6dfd1] dark:border-[#2f2a24] bg-[#f7f3ea]/80 dark:bg-[#191613] p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb]">
                    Ukuran Lot
                  </span>
                  {bbmaCtx && (
                    <BbmaTooltipTrigger
                      id="lot_size"
                      label="Ukuran Lot"
                      activeHelpId={activeBbmaHelpId}
                      onToggle={toggleBbmaHelp}
                    />
                  )}
                </div>
                <span className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
                  Volume per order yang dibuka robot.
                </span>
              </div>
              <NumberStepper
                min={0.01}
                max={100}
                step={0.01}
                value={stratBotRules.lotSize}
                onChange={(val) => updateStrategyBotRules(indicatorKey, { lotSize: val })}
                className="w-[136px] shrink-0"
              />
            </div>
            {bbmaCtx && (
              <BbmaTooltipPanel
                id="lot_size"
                activeHelpId={activeBbmaHelpId}
                ctx={bbmaCtx}
                onClose={() => setActiveBbmaHelpId(null)}
              />
            )}

            <div
              className="grid grid-cols-3 sm:grid-cols-6 gap-2"
              role="group"
              aria-label={`Pilihan cepat lot order ${stratMeta.shortTitle}`}
            >
              {[0.01, 0.05, 0.1, 0.25, 0.5, 1.0].map((presetLot) => {
                const isSelected = Math.abs(stratBotRules.lotSize - presetLot) < 0.001;
                return (
                  <button
                    key={presetLot}
                    type="button"
                    onClick={() => updateStrategyBotRules(indicatorKey, { lotSize: presetLot })}
                    className={`h-9 rounded-lg border text-[10.5px] font-mono-num font-bold cursor-pointer transition-colors tabular-nums ${
                      isSelected
                        ? BTN_ACTIVE_FINTECH
                        : 'fintech-pill-inactive text-[#18140f] dark:text-[#f5f2eb]'
                    }`}
                  >
                    {presetLot.toFixed(2)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Toggle Aturan Auto-SL & Auto-Close */}
          <div className="flex flex-col">
            {renderSettingSwitchRow({
              id: `chk_strategy_bot_sl_${indicatorKey}`,
              label: 'Auto Stop Loss (SL)',
              description: 'Pasang SL otomatis pada tiap order agar risiko tetap terjaga.',
              checked: stratBotRules.slEnabled,
              onChange: (checked) => updateStrategyBotRules(indicatorKey, { slEnabled: checked }),
              helpId: 'auto_sl',
              tooltipCtx: bbmaCtx,
            })}
            {renderSettingSwitchRow({
              id: `chk_strategy_bot_close_end_${indicatorKey}`,
              label: 'Auto Close saat Selesai',
              description: 'Tutup sisa posisi otomatis saat sinyal mencapai target akhir.',
              checked: stratBotRules.autoCloseOnSignalEnd,
              onChange: (checked) =>
                updateStrategyBotRules(indicatorKey, { autoCloseOnSignalEnd: checked }),
              withTopBorder: true,
              helpId: 'auto_close_end',
              tooltipCtx: bbmaCtx,
            })}
            {renderSettingSwitchRow({
              id: `chk_strategy_bot_close_opp_${indicatorKey}`,
              label: 'Close Posisi Berlawanan',
              description: 'Tutup order lama otomatis jika muncul sinyal baru arah balik.',
              checked: stratBotRules.autoCloseOnOppositeSignal,
              onChange: (checked) =>
                updateStrategyBotRules(indicatorKey, { autoCloseOnOppositeSignal: checked }),
              withTopBorder: true,
              helpId: 'auto_close_opp',
              tooltipCtx: bbmaCtx,
            })}
          </div>
        </section>

        {/* FILTER PROTEKSI */}
        <section
          aria-label={`Proteksi Institusi ${stratMeta.shortTitle}`}
          className="fintech-card rounded-2xl p-4 flex flex-col gap-3 min-w-0"
        >
          {renderSettingSectionHeader(
            'FILTER PROTEKSI',
            <span
              className={`px-2 py-0.5 rounded-md text-[10px] font-mono-num font-bold whitespace-nowrap ${
                activeGuardsList.length > 0
                  ? 'bg-[#059669]/12 text-[#047857] dark:bg-[#34d399]/15 dark:text-[#34d399]'
                  : 'bg-[#e7e1d4]/75 text-[#6d665c] dark:bg-[#231f1b] dark:text-[#a69e91]'
              }`}
            >
              {activeGuardsList.length > 0 ? `${activeGuardsList.length}/4 Aktif` : 'Nonaktif'}
            </span>,
            'Tahan pembuatan sinyal & entry robot saat kondisi pasar sedang berisiko tinggi.',
            'guard_overview',
            bbmaCtx
          )}

          <div className="flex flex-col divide-y divide-[#ebe3d4] dark:divide-[#2a2520]">
            {/* News Filter */}
            <div className="flex flex-col">
              {renderSettingSwitchRow({
                id: `chk_strategy_news_filter_${indicatorKey}`,
                label: 'Filter News',
                description: 'Jeda sinyal & entry robot saat rilis berita ekonomi penting.',
                badge: stratBotRules.newsFilterEnabled
                  ? `${stratBotRules.newsImpactScope === 'high' ? 'High' : 'Med+'} · -${stratBotRules.newsBeforeMinutes}/+${stratBotRules.newsAfterMinutes}m`
                  : undefined,
                badgeTone: 'amber',
                checked: stratBotRules.newsFilterEnabled,
                onChange: (checked) =>
                  updateStrategyBotRules(indicatorKey, { newsFilterEnabled: checked }),
                helpId: 'filter_news',
                tooltipCtx: bbmaCtx,
              })}

              {stratBotRules.newsFilterEnabled && (
                <div className="rounded-xl border border-[#e6dfd1] dark:border-[#2f2a24] bg-[#f7f3ea]/80 dark:bg-[#191613] p-3 mb-2.5 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateStrategyBotRules(indicatorKey, { newsImpactScope: 'high' })
                      }
                      className={`h-9 px-2 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                        stratBotRules.newsImpactScope === 'high'
                          ? BTN_ACTIVE_FINTECH
                          : 'fintech-pill-inactive text-[#544d42] dark:text-[#d6cfc4]'
                      }`}
                    >
                      High Only
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateStrategyBotRules(indicatorKey, { newsImpactScope: 'medium_high' })
                      }
                      className={`h-9 px-2 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                        stratBotRules.newsImpactScope === 'medium_high'
                          ? BTN_ACTIVE_FINTECH
                          : 'fintech-pill-inactive text-[#544d42] dark:text-[#d6cfc4]'
                      }`}
                    >
                      Med &amp; High
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="text-[10px] font-sans font-semibold text-[#716d66] dark:text-[#a69e91]">
                        Sebelum
                      </span>
                      <ProfessionalSelect
                        id={`sel_news_before_${indicatorKey}`}
                        value={String(stratBotRules.newsBeforeMinutes)}
                        options={newsMinuteOptions.map((m) => ({
                          label: `-${m} menit`,
                          value: String(m),
                        }))}
                        onChange={(val) =>
                          updateStrategyBotRules(indicatorKey, {
                            newsBeforeMinutes: Number(val) || 15,
                          })
                        }
                        className="w-full"
                        buttonClassName="h-9 text-[10.5px] font-bold"
                        searchable={false}
                      />
                    </div>
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="text-[10px] font-sans font-semibold text-[#716d66] dark:text-[#a69e91]">
                        Sesudah
                      </span>
                      <ProfessionalSelect
                        id={`sel_news_after_${indicatorKey}`}
                        value={String(stratBotRules.newsAfterMinutes)}
                        options={newsMinuteOptions.map((m) => ({
                          label: `+${m} menit`,
                          value: String(m),
                        }))}
                        onChange={(val) =>
                          updateStrategyBotRules(indicatorKey, {
                            newsAfterMinutes: Number(val) || 15,
                          })
                        }
                        className="w-full"
                        buttonClassName="h-9 text-[10.5px] font-bold"
                        searchable={false}
                      />
                    </div>
                  </div>

                  <div className="text-[10px] font-sans font-semibold text-[#9a5400] dark:text-[#ffb454]">
                    Tahan entry &amp; auto-close order bot saat berita aktif
                  </div>
                </div>
              )}
            </div>

            {/* HMR Guard */}
            <div className="flex flex-col">
              {renderSettingSwitchRow({
                id: `chk_strategy_hmr_filter_${indicatorKey}`,
                label: 'Filter HMR Broker',
                description: 'Hindari entry saat broker naikkan syarat margin (High Margin).',
                badge: stratBotRules.hmrFilterEnabled
                  ? stratBotRules.hmrGuardMode === 'active_only'
                    ? 'Aktif'
                    : 'Aktif & -15m'
                  : undefined,
                badgeTone: 'amber',
                checked: stratBotRules.hmrFilterEnabled,
                onChange: (checked) =>
                  updateStrategyBotRules(indicatorKey, { hmrFilterEnabled: checked }),
                helpId: 'filter_hmr',
                tooltipCtx: bbmaCtx,
              })}

              {stratBotRules.hmrFilterEnabled && (
                <div className="rounded-xl border border-[#e6dfd1] dark:border-[#2f2a24] bg-[#f7f3ea]/80 dark:bg-[#191613] p-3 mb-2.5 flex flex-col gap-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateStrategyBotRules(indicatorKey, { hmrGuardMode: 'active_only' })
                      }
                      className={`h-9 px-2 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                        stratBotRules.hmrGuardMode === 'active_only'
                          ? BTN_ACTIVE_FINTECH
                          : 'fintech-pill-inactive text-[#544d42] dark:text-[#d6cfc4]'
                      }`}
                    >
                      HMR Aktif
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        updateStrategyBotRules(indicatorKey, { hmrGuardMode: 'active_and_imminent' })
                      }
                      className={`h-9 px-2 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                        stratBotRules.hmrGuardMode === 'active_and_imminent'
                          ? BTN_ACTIVE_FINTECH
                          : 'fintech-pill-inactive text-[#544d42] dark:text-[#d6cfc4]'
                      }`}
                    >
                      Aktif &amp; -15m
                    </button>
                  </div>
                  <p className="text-[10px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
                    HMR Aktif: blokir saat aktif · -15m: blokir mulai 15 menit sebelumnya.
                  </p>
                </div>
              )}
            </div>

            {/* Wide Spread Guard */}
            <div className="flex flex-col">
              {renderSettingSwitchRow({
                id: `chk_strategy_spread_filter_${indicatorKey}`,
                label: 'Filter Spread',
                description: 'Tahan sinyal & entry jika selisih harga Bid/Ask broker terlalu lebar.',
                badge: stratBotRules.spreadFilterEnabled
                  ? liveSpreadPips !== null
                    ? `Live ${liveSpreadPips.toFixed(1)}p`
                    : `Max ${activeMaxSpreadPips.toFixed(1)}p`
                  : undefined,
                badgeTone:
                  liveSpreadPips !== null
                    ? isLiveSpreadWide
                      ? 'red'
                      : 'green'
                    : 'neutral',
                checked: stratBotRules.spreadFilterEnabled,
                onChange: (checked) =>
                  updateStrategyBotRules(indicatorKey, { spreadFilterEnabled: checked }),
                helpId: 'filter_spread',
                tooltipCtx: bbmaCtx,
              })}

              {stratBotRules.spreadFilterEnabled && (
                <div className="rounded-xl border border-[#e6dfd1] dark:border-[#2f2a24] bg-[#f7f3ea]/80 dark:bg-[#191613] p-3 mb-2.5 space-y-2.5">
                  <div className="grid grid-cols-5 gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateStrategyBotRules(indicatorKey, { maxSpreadPips: null })}
                      className={`h-9 px-1 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                        stratBotRules.maxSpreadPips === null
                          ? BTN_ACTIVE_FINTECH
                          : 'fintech-pill-inactive text-[#544d42] dark:text-[#d6cfc4]'
                      }`}
                    >
                      Auto
                    </button>
                    {spreadPresets.map((presetSpread) => {
                      const selected =
                        stratBotRules.maxSpreadPips !== null &&
                        Math.abs(stratBotRules.maxSpreadPips - presetSpread) < 0.05;
                      return (
                        <button
                          key={presetSpread}
                          type="button"
                          onClick={() =>
                            updateStrategyBotRules(indicatorKey, { maxSpreadPips: presetSpread })
                          }
                          className={`h-9 px-1 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors tabular-nums ${
                            selected
                              ? BTN_ACTIVE_FINTECH
                              : 'fintech-pill-inactive text-[#544d42] dark:text-[#d6cfc4]'
                          }`}
                        >
                          {presetSpread.toFixed(1)}p
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                      <span className="text-[11.5px] font-sans font-semibold text-[#18140f] dark:text-[#f5f2eb]">
                        Batas Maks
                      </span>
                      <span className="text-[10px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
                        Entry ditahan jika spread di atas nilai ini.
                      </span>
                    </div>
                    <div className="relative w-32 shrink-0">
                      <input
                        id={`input_max_spread_${indicatorKey}`}
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-form-type="other"
                        data-lpignore="true"
                        value={maxSpreadDraft}
                        placeholder={`Auto ${spreadBaseline.autoMaxPips.toFixed(1)}`}
                        onFocus={() => {
                          focusedFieldRef.current.maxSpread = true;
                        }}
                        onChange={(e) => {
                          setMaxSpreadDraft(sanitizePipTextInput(e.target.value));
                        }}
                        onBlur={() => {
                          focusedFieldRef.current.maxSpread = false;
                          const parsed = parsePipDraft(maxSpreadDraft);
                          const clamped =
                            parsed && parsed > 0
                              ? Math.max(0.1, Math.min(500, Math.round(parsed * 10) / 10))
                              : null;
                          const normalized = clamped !== null ? String(clamped) : '';
                          setMaxSpreadDraft(normalized);
                          updateStrategyBotRules(indicatorKey, { maxSpreadPips: clamped });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                        }}
                        className="w-full h-9 pl-2.5 pr-9 rounded-lg fintech-input text-[11px] font-mono-num font-bold tabular-nums outline-none text-[#18140f] dark:text-[#f5f2eb] placeholder:text-[#716d66] focus:border-[#ea580c] select-text"
                      />
                      {maxSpreadDraft.trim() !== '' ? (
                        <button
                          type="button"
                          aria-label="Reset Batas Spread ke Auto"
                          onClick={() => {
                            setMaxSpreadDraft('');
                            updateStrategyBotRules(indicatorKey, { maxSpreadPips: null });
                          }}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-[#ded6c5]/70 dark:hover:bg-[#302b26] flex items-center justify-center text-[#716d66] dark:text-[#a69e91] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      ) : (
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[9.5px] font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91]">
                          pips
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Institutional Sideways Market Filter */}
            <div className="flex flex-col">
              {renderSettingSwitchRow({
                id: `chk_strategy_sideways_filter_${indicatorKey}`,
                label: 'Filter Sideways',
                description: 'Tahan sinyal & order bot saat harga bergerak datar/choppy tanpa arah tren.',
                badge: stratBotRules.sidewaysFilterEnabled
                  ? liveSidewaysCheck?.checked
                    ? liveSidewaysCheck.regime === 'sideways'
                      ? `Sideways · ${liveSidewaysCheck.score}`
                      : liveSidewaysCheck.regime === 'transitional'
                        ? `Transisi · ADX ${liveSidewaysCheck.adx.toFixed(0)}`
                        : `Trending · ADX ${liveSidewaysCheck.adx.toFixed(0)}`
                    : sidewaysSensitivityLabel
                  : undefined,
                badgeTone: liveSidewaysCheck?.checked
                  ? liveSidewaysCheck.regime === 'sideways'
                    ? 'red'
                    : liveSidewaysCheck.regime === 'transitional'
                      ? 'amber'
                      : 'green'
                  : 'neutral',
                checked: stratBotRules.sidewaysFilterEnabled,
                onChange: (checked) =>
                  updateStrategyBotRules(indicatorKey, { sidewaysFilterEnabled: checked }),
                helpId: 'filter_sideways',
                tooltipCtx: bbmaCtx,
              })}

              {stratBotRules.sidewaysFilterEnabled && (
                <div className="rounded-xl border border-[#e6dfd1] dark:border-[#2f2a24] bg-[#f7f3ea]/80 dark:bg-[#191613] p-3 space-y-2.5">
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'relaxed', label: 'Longgar' },
                        { id: 'balanced', label: 'Seimbang' },
                        { id: 'strict', label: 'Ketat' },
                      ] as const satisfies readonly { id: InstitutionalSidewaysSensitivity; label: string }[]
                    ).map((opt) => {
                      const selected = stratBotRules.sidewaysSensitivity === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            updateStrategyBotRules(indicatorKey, { sidewaysSensitivity: opt.id })
                          }
                          className={`h-9 px-2 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                            selected
                              ? BTN_ACTIVE_FINTECH
                              : 'fintech-pill-inactive text-[#544d42] dark:text-[#d6cfc4]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <p className="text-[10px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
                    {stratBotRules.sidewaysSensitivity === 'relaxed'
                      ? 'Longgar: hanya tahan pasar sangat datar; breakout cepat tetap bisa masuk.'
                      : stratBotRules.sidewaysSensitivity === 'strict'
                        ? 'Ketat: hanya izinkan order saat kekuatan tren institusi terkonfirmasi kuat.'
                        : 'Seimbang (Rekomendasi): saring area choppy/konsolidasi, tetap loloskan tren & breakout valid.'}
                  </p>

                  {liveSidewaysCheck?.checked && (
                    <div className="pt-2.5 border-t border-[#e6dfd1] dark:border-[#2f2a24] space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono-num">
                        <span className="font-semibold text-[#716d66] dark:text-[#a69e91]">
                          Analisa Live · {previewTfLabel}
                        </span>
                        <span
                          className={`font-bold tabular-nums ${
                            liveSidewaysCheck.blocked
                              ? 'text-[#be123c] dark:text-[#fb7185]'
                              : 'text-[#047857] dark:text-[#34d399]'
                          }`}
                        >
                          {liveSidewaysCheck.blocked ? 'Sideways · Ditahan' : 'Tren Valid · Lolos'}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 text-center font-mono-num">
                        {[
                          { k: 'ADX', v: liveSidewaysCheck.adx.toFixed(1) },
                          { k: 'CHOP', v: liveSidewaysCheck.choppiness.toFixed(1) },
                          { k: 'ER', v: liveSidewaysCheck.efficiencyRatio.toFixed(2) },
                          { k: 'SKOR', v: `${liveSidewaysCheck.score}/${liveSidewaysCheck.threshold}` },
                        ].map((metric) => (
                          <div
                            key={metric.k}
                            className="rounded-lg border border-[#e6dfd1]/80 dark:border-[#2f2a24] bg-[#fbf8f1]/85 dark:bg-[#1f1b17] py-1.5 px-1 flex flex-col items-center justify-center"
                          >
                            <span className="text-[8.5px] font-bold uppercase tracking-wider text-[#716d66] dark:text-[#a69e91] leading-none">
                              {metric.k}
                            </span>
                            <span className="text-[10.5px] font-extrabold tabular-nums text-[#18140f] dark:text-[#f5f2eb] leading-tight mt-0.5">
                              {metric.v}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </section>
      </>
    );
  };

  const renderSettingsPage = () => (
    <div className="flex flex-col gap-3.5">
      {/* SECTION 1: STRATEGI BOT ORDER (Tanpa Indikator & Tanpa Timeframe) */}
      <section
        aria-label="Strategi Bot Order Tanpa Indikator"
        className="fintech-card rounded-2xl p-3.5 sm:p-4 flex flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <span className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#059669] dark:text-[#34d399] block">
              STRATEGI BOT ORDER
            </span>
            <span className="text-[10px] font-mono-num text-[#716d66] dark:text-[#a69e91] block leading-snug mt-0.5">
              Eksekusi harga murni · Tanpa indikator &amp; tanpa pilihan timeframe
            </span>
          </div>
          <span className="text-[10.5px] font-mono-num font-bold text-[#544d42] dark:text-[#d6cfc4] tabular-nums whitespace-nowrap shrink-0">
            {stopGridSnapshot.config.enabled ? 1 : 0}/1
          </span>
        </div>

        <StopGridStrategyCard
          config={stopGridSnapshot.config}
          symbol={stopGridSymbol}
          stats={stopGridStats}
          pendingCount={stopGridPendingOrders.length}
          openCount={stopGridOpenTrades.length}
          isMtConnected={isMtConnected}
          onToggleEnabled={() =>
            stopGridBotService.updateConfig({ enabled: !stopGridSnapshot.config.enabled })
          }
          onOpenDetail={() => {
            if (scrollContainerRef.current) {
              savedScrollTopByScreenRef.current.settings =
                scrollContainerRef.current.scrollTop;
            }
            setScreen('stop_grid_edit');
          }}
        />
      </section>

      {/* SECTION 2: STRATEGI INDIKATOR (Berbasis Indikator & Timeframe) */}
      <section
        aria-label="Indikator & Strategi Robot"
        className="fintech-card rounded-2xl p-3.5 sm:p-4 flex flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <span className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#716d66] dark:text-[#a69e91] block">
              STRATEGI INDIKATOR
            </span>
            <span className="text-[10px] font-mono-num text-[#716d66] dark:text-[#a69e91] block leading-snug mt-0.5">
              Sinyal berbasis indikator &amp; TF · Hasil pips hanya dari eksekusi MetaTrader
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10.5px] font-mono-num font-bold text-[#544d42] dark:text-[#d6cfc4] tabular-nums whitespace-nowrap">
              {activeIndicatorCount}/{SIGNAL_INDICATOR_ORDER.length}
            </span>
          </div>
        </div>

        {/* Vertical Full-Width Strategy List */}
        <div className="flex flex-col gap-3">
          {sortedIndicatorOrder.map((key, rankIdx) => {
            const meta = SIGNAL_INDICATOR_META[key];
            const cfg = snapshot.indicatorConfig;
            const isEnabled = cfg[key].enabled;
            const cardStats = indicatorCardStatsMap[key];
            const stratSym = resolveStrategySymbol(key, cfg);
            const stratSlTp = getStrategySlTpConfig(
              cfg,
              key,
              snapshot.slTpConfig,
              stratSym.code
            );
            const slShort = !stratSlTp.slEnabled
              ? 'SL Off'
              : stratSlTp.slPips && stratSlTp.slPips > 0
                ? `SL ${stratSlTp.slPips}p`
                : 'SL Auto';
            const beShort =
              stratSlTp.beEnabled === false
                ? 'BE Off'
                : stratSlTp.beTriggerMode === 'pips'
                  ? `BE +${stratSlTp.beTriggerPips ?? 25}p`
                  : stratSlTp.beTriggerMode === 'tp_pct'
                    ? `BE ${stratSlTp.beTriggerPct ?? 20}%`
                    : 'BE Auto';

            const stratBotRules = getStrategyBotRules(cfg, key, mtSnapshot.config);
            const tfSignalSummary = formatSignalTimeframeSummary(cfg[key].signalTimeframes);
            const stratTfSummary = formatStrategyTimeframeSummary(cfg[key].strategyTimeframes);
            let compactConfigLine = `${stratSym.code} · ${stratBotRules.lotSize.toFixed(2)} lot · ${tfSignalSummary} (${stratTfSummary}) · ${slShort} · ${beShort}`;
            if (key === 'bbma') {
              const bbma = cfg.bbma;
              compactConfigLine = `${stratSym.code} · ${stratBotRules.lotSize.toFixed(2)} lot · ${tfSignalSummary} · BB ${bbma.bbmaBbPeriod}${
                bbma.bbmaZeroLossOnly ? ' · Zero Loss' : ''
              } · ${slShort}`;
            }
            const activeGuardTags = [
              stratBotRules.newsFilterEnabled ? 'News' : null,
              stratBotRules.hmrFilterEnabled ? 'HMR' : null,
              stratBotRules.spreadFilterEnabled
                ? stratBotRules.maxSpreadPips
                  ? `Spread ≤${stratBotRules.maxSpreadPips}p`
                  : 'Spread'
                : null,
              stratBotRules.sidewaysFilterEnabled ? 'Anti-Sideways' : null,
            ].filter(Boolean);
            compactConfigLine +=
              activeGuardTags.length > 0 ? ` · ${activeGuardTags.join('+')}` : ' · Filter Off';

            const hasStats = Boolean(cardStats?.hasData);
            const netPips = cardStats?.stats.netPips ?? 0;
            const winRate = cardStats?.stats.winRate ?? 0;
            const tpCount = cardStats?.stats.tpTotalCount ?? 0;
            const slCount = cardStats?.stats.slCount ?? 0;
            const profitFactor = cardStats?.stats.profitFactor ?? 0;
            const expectancyPips = cardStats?.expectancyPips ?? 0;
            const peakPips = cardStats?.peakPips ?? 0;
            const maxDrawdownPips = cardStats?.maxDrawdownPips ?? 0;
            const equityCurve = cardStats?.equityCurve ?? [];
            const isPositive = netPips >= 0;

            const rankNumber = rankIdx + 1;
            const isGoldChampion = hasStats && netPips > 0 && rankNumber === 1;

            const openIndicatorDetail = () => {
              if (scrollContainerRef.current) {
                savedScrollTopByScreenRef.current.settings =
                  scrollContainerRef.current.scrollTop;
              }
              flushSlTpPipsDrafts();
              setEditingIndicator(key);
              setScreen('indicator_edit');
            };

            return (
              <div
                key={key}
                role="button"
                tabIndex={0}
                id={`signal_indicator_card_${key}`}
                onClick={openIndicatorDetail}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openIndicatorDetail();
                  }
                }}
                className={`relative overflow-hidden group w-full flex flex-col gap-3 p-3.5 sm:p-4 rounded-2xl border transition-all cursor-pointer select-none ${
                  isGoldChampion
                    ? 'fintech-subcard border-[#d97706]/55 dark:border-[#fbbf24]/45 shadow-[0_6px_20px_-10px_rgba(180,83,9,0.22)] dark:shadow-[0_8px_22px_-10px_rgba(0,0,0,0.55)]'
                    : isEnabled
                      ? 'fintech-subcard border-[#ea580c]/40 dark:border-[#fb923c]/40'
                      : 'fintech-subcard opacity-95 hover:opacity-100'
                }`}
              >
                {isGoldChampion && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-[2px] z-10 bg-gradient-to-r from-[#d97706]/70 via-[#f59e0b]/90 to-[#d97706]/40 dark:from-[#fbbf24]/60 dark:via-[#fde68a]/85 dark:to-[#fbbf24]/40"
                  />
                )}

                {/* Top Header: Symmetrical Title Row + Clean Config Summary */}
                <div className="relative z-10 flex flex-col gap-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {hasStats && (
                        <span className="h-5 px-1.5 rounded-md border border-[#d97706]/35 bg-[#d97706]/10 text-[#b45309] dark:text-[#fbbf24] text-[10px] font-mono-num font-black tabular-nums inline-flex items-center justify-center shrink-0">
                          #{rankNumber}
                        </span>
                      )}
                      <h3
                        className={`text-[13.5px] sm:text-[14px] font-mono-num font-black uppercase tracking-tight leading-tight truncate min-w-0 ${
                          isEnabled
                            ? 'text-[#121110] dark:text-[#f5f2eb]'
                            : 'text-[#544d42] dark:text-[#d6cfc4]'
                        }`}
                      >
                        {meta.shortTitle}
                      </h3>
                    </div>

                    <div
                      className="flex items-center gap-2 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span
                        className={`text-[9px] font-mono-num font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border whitespace-nowrap leading-none ${
                          isEnabled
                            ? 'border-[#ea580c]/30 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]'
                            : 'border-[#ded6c5] dark:border-[#342f2a] bg-[#f4efe4]/60 dark:bg-[#1c1915]/60 text-[#716d66] dark:text-[#8e8679]'
                        }`}
                      >
                        {isEnabled ? 'Aktif' : 'Standby'}
                      </span>
                      <button
                        type="button"
                        id={`btn_toggle_signal_indicator_${key}`}
                        onClick={() => toggleIndicatorEnabled(key)}
                        title={isEnabled ? 'Nonaktifkan' : 'Aktifkan'}
                        aria-label={`${isEnabled ? 'Nonaktifkan' : 'Aktifkan'} ${meta.shortTitle}`}
                        className={`relative w-9 h-5 p-0.5 rounded-full transition-colors cursor-pointer flex items-center border active:scale-95 ${
                          isEnabled
                            ? 'bg-[#ea580c] border-[#ea580c]'
                            : 'bg-[#ded6c5] dark:bg-[#2a2622] border-[#d0c7b4] dark:border-[#3a342e]'
                        }`}
                      >
                        <span
                          className={`block w-3.5 h-3.5 rounded-full fintech-knob transition-transform transform ${
                            isEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  <p className="text-[10px] font-mono-num text-[#6a6358] dark:text-[#a69e91] tabular-nums leading-[1.45]">
                    {compactConfigLine}
                  </p>
                </div>

                {/* Middle Panel: Equity Growth Chart */}
                <div className="relative z-10 rounded-xl border border-[#e5decb]/90 dark:border-[#2d2823] bg-[#faf7ef]/75 dark:bg-[#141210]/75 p-3 space-y-2 overflow-hidden">
                  {/* Chart Telemetry Header (Non-overlapping symmetrical flex) */}
                  <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 min-w-0">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span
                        className={`text-[16px] sm:text-[17px] font-mono-num font-black tabular-nums leading-none whitespace-nowrap ${
                          hasStats
                            ? isPositive
                              ? 'text-[#059669] dark:text-[#34d399]'
                              : 'text-[#e11d48] dark:text-[#fb7185]'
                            : 'text-[#544d42] dark:text-[#d6cfc4]'
                        }`}
                      >
                        {hasStats ? `${formatSignedPips(netPips, 1)}p` : '0p'}
                      </span>
                      {hasStats && (
                        <span className="text-[10px] font-mono-num font-bold tabular-nums text-[#544d42] dark:text-[#a69e91] whitespace-nowrap">
                          Exp {formatSignedPips(expectancyPips, 1)}p
                        </span>
                      )}
                    </div>

                    <span className="text-[9.5px] font-mono-num font-bold text-[#544d42] dark:text-[#d6cfc4] tabular-nums leading-none whitespace-nowrap shrink-0">
                      Hari Ini · {cardStats?.symbolCode || stratSym.code}{' '}
                      {cardStats?.timeframeLabel || tfSignalSummary}
                    </span>
                  </div>

                  {/* Chart Canvas + Single Transparent MasterFX Symbol */}
                  <div className="relative">
                    <div
                      aria-hidden="true"
                      className="pointer-events-none select-none absolute top-0.5 left-1 z-10 opacity-[0.15] dark:opacity-[0.18]"
                      title="MasterFX"
                    >
                      <MasterFxBrandLogo
                        variant="mark"
                        showBg={false}
                        tight
                        size="md"
                        primaryColor="currentColor"
                        accentColor="#ea580c"
                        className="!w-10 !h-[22px] text-[#121110] dark:text-[#f5f2eb]"
                      />
                    </div>

                    <IndicatorCardEquityGraph
                      points={equityCurve}
                      netPips={netPips}
                      peakPips={peakPips}
                      emptyLabel={
                        isMtConnected
                          ? `Belum ada eksekusi MT ${stratSym.code} hari ini`
                          : `Hubungkan MetaTrader untuk hasil ${stratSym.code}`
                      }
                    />
                  </div>
                </div>

                {/* 4-Column Symmetrical KPI Strip */}
                <div className="relative z-10 grid grid-cols-4 gap-2">
                  <div className="rounded-xl border border-[#e5decb]/85 dark:border-[#2a2520]/85 bg-[#faf7ef]/55 dark:bg-[#191613]/55 px-1.5 py-2 text-center min-w-0 flex flex-col items-center justify-center">
                    <span className="text-[8.5px] font-mono-num font-bold uppercase tracking-normal text-[#716d66] dark:text-[#8e8679] block leading-none whitespace-nowrap">
                      Win Rate
                    </span>
                    <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#121110] dark:text-[#f5f2eb] block mt-1.5 leading-none whitespace-nowrap">
                      {hasStats ? `${formatIndoNumber(winRate, 1)}%` : '--'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#e5decb]/85 dark:border-[#2a2520]/85 bg-[#faf7ef]/55 dark:bg-[#191613]/55 px-1.5 py-2 text-center min-w-0 flex flex-col items-center justify-center">
                    <span className="text-[8.5px] font-mono-num font-bold uppercase tracking-normal text-[#716d66] dark:text-[#8e8679] block leading-none whitespace-nowrap">
                      Profit F.
                    </span>
                    <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#121110] dark:text-[#f5f2eb] block mt-1.5 leading-none whitespace-nowrap">
                      {hasStats ? formatIndoNumber(profitFactor, 2) : '--'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#e5decb]/85 dark:border-[#2a2520]/85 bg-[#faf7ef]/55 dark:bg-[#191613]/55 px-1.5 py-2 text-center min-w-0 flex flex-col items-center justify-center">
                    <span className="text-[8.5px] font-mono-num font-bold uppercase tracking-normal text-[#716d66] dark:text-[#8e8679] block leading-none whitespace-nowrap">
                      TP / SL
                    </span>
                    <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#121110] dark:text-[#f5f2eb] block mt-1.5 leading-none whitespace-nowrap">
                      {hasStats ? `${tpCount}/${slCount}` : '0/0'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#e5decb]/85 dark:border-[#2a2520]/85 bg-[#faf7ef]/55 dark:bg-[#191613]/55 px-1.5 py-2 text-center min-w-0 flex flex-col items-center justify-center">
                    <span className="text-[8.5px] font-mono-num font-bold uppercase tracking-normal text-[#716d66] dark:text-[#8e8679] block leading-none whitespace-nowrap">
                      Max DD
                    </span>
                    <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#e11d48] dark:text-[#fb7185] block mt-1.5 leading-none whitespace-nowrap">
                      {hasStats ? `-${formatIndoNumber(maxDrawdownPips, 0)}p` : '--'}
                    </span>
                  </div>
                </div>

                {/* Footer Row: Symmetrical Action Affordance */}
                <div className="relative z-10 pt-2.5 border-t border-[#e5decb]/80 dark:border-[#2a2520]/80 flex items-center justify-between gap-2 text-[10px] font-mono-num font-bold text-[#716d66] dark:text-[#a69e91] group-hover:text-[#ea580c] dark:group-hover:text-[#fb923c] transition-colors">
                  <span className="truncate min-w-0">Risiko · Eksekusi · TF · Indikator</span>
                  <span className="inline-flex items-center gap-0.5 text-[#ea580c] dark:text-[#fb923c] shrink-0 whitespace-nowrap">
                    <span>Detail</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Primary Apply & Back CTA */}
      <button
        type="button"
        id="btn_apply_signal_settings"
        onClick={() => {
          const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
          if (active && typeof active.blur === 'function') active.blur();
          flushSlTpPipsDrafts();
          if (indicatorNeedsRescanRef.current) {
            triggerDebouncedIndicatorRescan(true);
          } else {
            void vpsAutoTradeService.flushPendingSync();
          }
          setActivePicker(null);
          setScreen(returnScreen);
        }}
        className={`w-full h-11 rounded-xl ${BTN_PRIMARY_FINTECH} text-[12px] font-mono-num font-extrabold uppercase tracking-wider cursor-pointer active:scale-[0.99] transition-all`}
      >
        Terapkan &amp; Lihat Robot ({returnMatchingCount})
      </button>
    </div>
  );

  const renderBotSettingsPage = () => (
    <div className="flex flex-col gap-3.5">
      {/* Hero Card 1: Tombol Power Besar ON/OFF Bot Auto-Trade */}
      <section
        aria-label="Kontrol Power Bot Auto-Trade"
        className="fintech-card rounded-2xl p-4 sm:p-5 flex flex-col items-center text-center gap-3"
      >
        <div className="w-full flex items-center justify-between gap-2">
          <span className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#716d66] dark:text-[#a69e91]">
            KONTROL BOT AUTO-TRADE
          </span>
          <span
            className={`px-2 py-0.5 rounded-lg border text-[9.5px] font-mono-num font-bold uppercase tracking-wide ${
              isVpsRunningAuto
                ? 'fintech-badge-green'
                : isMtConnected
                  ? isMtInvestor
                    ? 'fintech-badge-red'
                    : mtAutoEnabled
                      ? 'fintech-badge-green'
                      : 'fintech-pill-inactive text-[#544d42] dark:text-[#d6cfc4]'
                  : 'fintech-pill-inactive text-[#716d66] dark:text-[#a69e91]'
            }`}
          >
            {isVpsRunningAuto
              ? 'VPS 24/7 Aktif'
              : isMtConnected
                ? isMtInvestor
                  ? 'Read-Only'
                  : mtAutoEnabled
                    ? 'Bot Aktif'
                    : 'Nonaktif'
                : 'Belum Terhubung'}
          </span>
        </div>

        <div className="relative w-[112px] h-[112px] flex items-center justify-center mt-1">
          {(mtAutoEnabled || isVpsRunningAuto) && (
            <TaperedOrbitalRing radius={46.5} maxThickness={6.8} durationSec={2.3} />
          )}
          <button
            type="button"
            role="switch"
            id="toggle_mt_autotrade_master"
            aria-checked={mtAutoEnabled}
            aria-label={
              mtAutoEnabled
                ? 'Matikan Bot Auto-Trade'
                : 'Nyalakan Bot Auto-Trade'
            }
            onClick={handleToggleMtAutoTrade}
            className={`relative w-24 h-24 rounded-full flex items-center justify-center transition-all duration-200 cursor-pointer active:scale-95 border-2 ${
              mtAutoEnabled
                ? 'bg-[#089981] border-[#059669] text-[#faf7ef] shadow-lg shadow-[#089981]/25'
                : !isMtConnected || isMtInvestor
                  ? 'bg-[#f4efe4] dark:bg-[#201d19] border-[#ea580c]/45 text-[#ea580c] dark:text-[#fb923c] ring-8 ring-[#ea580c]/10 hover:border-[#ea580c]'
                  : 'bg-[#f4efe4] dark:bg-[#201d19] border-[#d0c7b4] dark:border-[#3a342e] text-[#544d42] dark:text-[#d6cfc4] ring-8 ring-[#d0c7b4]/25 dark:ring-[#302b26]/35 hover:border-[#089981]/55 hover:text-[#059669]'
            }`}
          >
            <MasterFxBrandLogo
              size="xl"
              rounded="none"
              showBg={false}
              tight
              primaryColor={mtAutoEnabled ? '#faf7ef' : 'currentColor'}
              accentColor={mtAutoEnabled ? '#fb923c' : '#ea580c'}
              className={`transition-all duration-200 ${
                mtAutoEnabled
                  ? 'drop-shadow-[0_1px_2px_rgba(0,0,0,0.22)]'
                  : !isMtConnected || isMtInvestor
                    ? 'text-[#121110] dark:text-[#f5f2eb] opacity-95'
                    : 'text-[#121110] dark:text-[#f5f2eb] opacity-75 grayscale-[25%]'
              }`}
            />
          </button>
        </div>

        <div className="space-y-1 max-w-sm">
          <div
            className={`text-[13.5px] font-mono-num font-black uppercase tracking-wide ${
              mtAutoEnabled
                ? 'text-[#059669] dark:text-[#34d399]'
                : !isMtConnected || isMtInvestor
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'text-[#121110] dark:text-[#f5f2eb]'
            }`}
          >
            {!isMtConnected
              ? 'HUBUNGKAN AKUN METATRADER'
              : isMtInvestor
                ? 'BUTUH TRADING PASSWORD'
                : mtAutoEnabled
                  ? 'BOT AUTO-TRADE AKTIF'
                  : 'BOT AUTO-TRADE NONAKTIF'}
          </div>
          <p className="text-[11px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
            {!isMtConnected || isMtInvestor
              ? 'Tekan tombol power untuk menghubungkan akun MT4/MT5 dengan Trading Password.'
              : mtAutoEnabled
                ? isVpsRunningAuto
                  ? `Berjalan 24/7 di VPS · ${botSignalSyncSummary.lotText} · eksekusi mengikuti aturan tiap strategi.`
                  : `Auto order, pasang SL/TP & close aktif (${botSignalSyncSummary.lotText}) sesuai tiap strategi.`
                : 'Tekan tombol power besar di tengah untuk menyalakan eksekusi robot otomatis.'}
          </p>
        </div>
      </section>

      {/* Card 2: Koneksi Akun MetaTrader & Server VPS 24/7 */}
      <section
        aria-label="Koneksi Terminal dan VPS Bot"
        className="fintech-card rounded-2xl p-4 flex flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#716d66] dark:text-[#a69e91]">
            KONEKSI AKUN &amp; VPS 24/7
          </span>
        </div>

        {/* Account Connection Box */}
        <div className="fintech-subcard rounded-xl p-3 flex flex-col gap-2.5">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border mt-0.5 ${
                  isMtConnected && !isMtInvestor
                    ? 'bg-[#089981]/12 border-[#089981]/30 text-[#059669] dark:text-[#34d399]'
                    : 'bg-[#ea580c]/10 border-[#ea580c]/25 text-[#ea580c] dark:text-[#fb923c]'
                }`}
              >
                <MetaTraderIcon className="w-[18px] h-[18px]" />
              </div>
              <div className="min-w-0 flex-1">
                {isMtConnected && mtSession ? (
                  <>
                    <div className="text-[12px] font-mono-num font-extrabold text-[#121110] dark:text-[#f5f2eb] leading-tight">
                      {mtSession.platform.toUpperCase()} #{mtSession.accountNumber}
                    </div>
                    {!mtLoadingState.hasVerifiedSummary || !mtSummary ? (
                      <SkeletonLine className="h-3.5 w-24 mt-1" accent />
                    ) : (
                      <div className="text-[11px] font-mono-num font-bold text-[#059669] dark:text-[#34d399] mt-0.5 tabular-nums">
                        {formatIndoNumber(mtSummary.balance, 2)} {mtSummary.currency}
                      </div>
                    )}
                    <div className="text-[10.5px] font-mono-num text-[#716d66] dark:text-[#a69e91] mt-0.5 leading-snug break-words">
                      {mtSession.brokerName}
                      {mtSession.server ? ` · ${mtSession.server}` : ''}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[11.5px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] leading-tight">
                      Belum Ada Akun MT4/MT5
                    </div>
                    <div className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] mt-0.5 leading-snug">
                      Hubungkan untuk auto order, close &amp; SL/TP otomatis
                    </div>
                  </>
                )}
              </div>
            </div>

            {isMtConnected && (
              !mtLoadingState.hasVerifiedSummary && !mtSummary && typeof mtSession?.isInvestor !== 'boolean' ? (
                <SkeletonBox className="h-5 w-14 rounded-md shrink-0" />
              ) : (
                <span
                  className={`px-2 py-0.5 rounded-md border text-[9px] font-mono-num font-bold uppercase shrink-0 ${
                    isMtInvestor ? 'fintech-badge-red' : 'fintech-badge-green'
                  }`}
                >
                  {isMtInvestor ? 'Read-Only' : 'Trading'}
                </span>
              )
            )}
          </div>

          {isMtConnected ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                id="btn_mt_switch_account_settings"
                onClick={() => openMetaTraderSettingsPage('bot_settings')}
                className="h-8 px-3 rounded-lg fintech-pill-inactive text-[10.5px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] cursor-pointer flex items-center justify-center"
              >
                Kelola Akun
              </button>
              <button
                type="button"
                id="btn_mt_disconnect_settings"
                onClick={() => journalService.disconnectAccount()}
                className="h-8 px-3 rounded-lg border border-[#e11d48]/35 bg-[#e11d48]/8 hover:bg-[#e11d48]/14 text-[10.5px] font-mono-num font-bold text-[#be123c] dark:text-[#fda4af] cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Power className="w-3.5 h-3.5 shrink-0" />
                <span>Putuskan</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              id="btn_mt_connect_settings"
              onClick={() => openMetaTraderSettingsPage('bot_settings')}
              className={`w-full h-9 px-3 rounded-lg ${BTN_PRIMARY_FINTECH} text-[11px] font-mono-num font-bold cursor-pointer`}
            >
              Hubungkan MetaTrader
            </button>
          )}
        </div>

        {isMtInvestor && (
          <div className="rounded-xl px-3 py-2 border border-[#e11d48]/30 bg-[#e11d48]/8 text-[10.5px] font-sans text-[#be123c] dark:text-[#fda4af] leading-snug">
            Akun ini terhubung dengan Password Investor (Read-Only). Hubungkan ulang menggunakan Trading Password agar MetaTrader dapat eksekusi order &amp; SL/TP otomatis.
          </div>
        )}

        {/* VPS 24/7 Connection Box (Auto-Trade Tanpa Internet HP) */}
        <div className="fintech-subcard rounded-xl p-3 flex flex-col gap-2.5">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border mt-0.5 ${
                  isVpsRunningAuto
                    ? 'bg-[#089981]/12 border-[#089981]/30 text-[#059669] dark:text-[#34d399]'
                    : 'bg-[#ea580c]/10 border-[#ea580c]/25 text-[#ea580c] dark:text-[#fb923c]'
                }`}
              >
                <Server className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                {isVpsConnected && vpsSnapshot.profile ? (
                  <>
                    <div className="text-[12px] font-mono-num font-extrabold text-[#121110] dark:text-[#f5f2eb] leading-tight break-words">
                      VPS 24/7 · {vpsSnapshot.profile.host}
                    </div>
                    {vpsSnapshot.isLoadingStatus && !vpsSnapshot.status ? (
                      <>
                        <SkeletonLine className="h-3 w-44 mt-1.5" />
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          <SkeletonBox className="h-5 w-20 rounded" />
                          <SkeletonBox className="h-5 w-16 rounded" />
                          <SkeletonBox className="h-5 w-20 rounded" />
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] mt-0.5 leading-snug">
                          {!vpsSnapshot.reachableExternally
                            ? `Worker terpasang · Buka port ${vpsSnapshot.profile.agentPort}/tcp`
                            : isVpsRunningAuto
                              ? (() => {
                                  const indCount = vpsSnapshot.status?.activeSignalCount ?? 0;
                                  const gridEnabled = Boolean(
                                    vpsSnapshot.status?.stopGridConfig?.enabled
                                  );
                                  const gridOpen = vpsSnapshot.status?.stopGridOpenCount ?? 0;
                                  const gridPending = vpsSnapshot.status?.stopGridPendingCount ?? 0;
                                  const gridActiveText = gridEnabled
                                    ? gridOpen > 0 || gridPending > 0
                                      ? `Grid ${gridOpen}O/${gridPending}P`
                                      : 'Grid Aktif'
                                    : null;
                                  return gridActiveText
                                    ? `Auto-Trade Enabled · ${indCount} sinyal · ${gridActiveText}`
                                    : `Auto-Trade Enabled · ${indCount} robot aktif`;
                                })()
                              : vpsSnapshot.status?.vpsProcessRunning
                                ? 'VPS Process Running · Auto-Trade Disabled'
                                : 'Worker terpasang · Siap sinkronisasi'}
                        </div>
                        {vpsSnapshot.status && vpsSnapshot.reachableExternally && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5 text-[9.5px] font-mono-num">
                            <span className="px-1.5 py-0.5 rounded fintech-subcard text-[#544d42] dark:text-[#d6cfc4]">
                              {vpsSnapshot.status.mtPlatform === 'mt4' ? 'MT4' : 'MT5'}:{' '}
                              <strong
                                className={
                                  vpsSnapshot.status.mtSessionStatus === 'connected'
                                    ? 'text-[#059669] dark:text-[#34d399]'
                                    : vpsSnapshot.status.mtSessionStatus === 'reconnecting'
                                      ? 'text-[#c2410c] dark:text-[#fb923c]'
                                      : 'text-[#dc2626] dark:text-[#f87171]'
                                }
                              >
                                {vpsSnapshot.status.mtSessionStatus === 'connected'
                                  ? 'Connected'
                                  : vpsSnapshot.status.mtSessionStatus === 'reconnecting'
                                    ? 'Reconnecting'
                                    : 'Disconnected'}
                              </strong>
                            </span>
                            <span className="px-1.5 py-0.5 rounded fintech-subcard text-[#544d42] dark:text-[#d6cfc4]">
                              Feed:{' '}
                              <strong
                                className={
                                  vpsSnapshot.status.marketFeedStatus === 'live'
                                    ? 'text-[#059669] dark:text-[#34d399]'
                                    : vpsSnapshot.status.marketFeedStatus === 'stale'
                                      ? 'text-[#c2410c] dark:text-[#fb923c]'
                                      : 'text-[#dc2626] dark:text-[#f87171]'
                                }
                              >
                                {vpsSnapshot.status.marketFeedStatus === 'live'
                                  ? 'Live'
                                  : vpsSnapshot.status.marketFeedStatus === 'stale'
                                    ? 'Stale'
                                    : 'Offline'}
                              </strong>
                            </span>
                            <span className="px-1.5 py-0.5 rounded fintech-subcard text-[#544d42] dark:text-[#d6cfc4]">
                              Scanner:{' '}
                              <strong
                                className={
                                  vpsSnapshot.status.signalScannerStatus === 'running'
                                    ? 'text-[#059669] dark:text-[#34d399]'
                                    : 'text-[#dc2626] dark:text-[#f87171]'
                                }
                              >
                                {vpsSnapshot.status.signalScannerStatus === 'running'
                                  ? 'Running'
                                  : 'Stopped'}
                              </strong>
                            </span>
                          </div>
                        )}
                      </>
                    )}
                    {vpsSnapshot.status?.lastExecutionError && (
                      <div className="mt-1 text-[9.5px] font-mono-num text-[#dc2626] dark:text-[#f87171] break-words">
                        Error Eksekusi: {vpsSnapshot.status.lastExecutionError}
                      </div>
                    )}
                    {typeof vpsSnapshot.profile.expiresAtMs === 'number' &&
                      vpsSnapshot.profile.expiresAtMs > 0 && (() => {
                        const remMs = vpsSnapshot.profile.expiresAtMs - Date.now();
                        const totalMin = Math.max(0, Math.floor(remMs / 60000));
                        const d = Math.floor(totalMin / 1440);
                        const h = Math.floor((totalMin % 1440) / 60);
                        const m = totalMin % 60;
                        const label =
                          remMs <= 0
                            ? 'Masa aktif VPS habis'
                            : d > 0
                              ? `Sisa VPS: ${d} hari ${h} jam`
                              : h > 0
                                ? `Sisa VPS: ${h} jam ${m} mnt`
                                : `Sisa VPS: ${Math.max(1, m)} mnt`;
                        const toneCls =
                          remMs <= 24 * 3600_000
                            ? 'text-[#dc2626] dark:text-[#f87171]'
                            : remMs <= 3 * 24 * 3600_000
                              ? 'text-[#c2410c] dark:text-[#fb923c]'
                              : 'text-[#059669] dark:text-[#34d399]';
                        return (
                          <div className={`text-[10px] font-mono-num font-bold mt-0.5 tabular-nums ${toneCls}`}>
                            {label}
                          </div>
                        );
                      })()}
                  </>
                ) : (
                  <>
                    <div className="text-[11.5px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] leading-tight">
                      Server VPS 24/7 (Tanpa Internet HP)
                    </div>
                    <div className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] mt-0.5 leading-snug">
                      Bot tetap berjalan 24/7 walau HP mati atau offline
                    </div>
                  </>
                )}
              </div>
            </div>

            {isVpsConnected && (
              vpsSnapshot.isLoadingStatus && !vpsSnapshot.status ? (
                <SkeletonBox className="h-5 w-20 rounded-md shrink-0" />
              ) : (
                <span
                  className={`px-2 py-0.5 rounded-md border text-[9px] font-mono-num font-bold uppercase shrink-0 ${
                    isVpsRunningAuto
                      ? 'fintech-badge-green'
                      : 'fintech-pill-inactive text-[#544d42] dark:text-[#d6cfc4]'
                  }`}
                >
                  {isVpsRunningAuto
                    ? 'Auto Enabled'
                    : vpsSnapshot.status?.vpsProcessRunning
                      ? 'VPS Running'
                      : 'Stopped'}
                </span>
              )
            )}
          </div>

          {isVpsConnected ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                id="btn_vps_sync_settings"
                disabled={vpsSnapshot.isSyncing}
                onClick={() =>
                  void vpsAutoTradeService
                    .syncToVps({ force: true })
                    .then(() => vpsAutoTradeService.syncSignalsFromVpsNow(true))
                }
                className={`h-8 px-3 rounded-lg fintech-pill-inactive text-[10.5px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] cursor-pointer disabled:opacity-75 flex items-center justify-center gap-1.5 whitespace-nowrap ${vpsSnapshot.isSyncing ? 'mfx-btn-skeleton !opacity-95' : ''}`}
              >
                <RefreshCw className="w-3 h-3 shrink-0" />
                <span>{vpsSnapshot.isSyncing ? 'Sinkron...' : 'Sinkron'}</span>
              </button>
              <button
                type="button"
                id="btn_vps_manage_settings"
                onClick={() => setScreen('vps_settings')}
                className="h-8 px-3 rounded-lg fintech-pill-inactive text-[10.5px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] cursor-pointer flex items-center justify-center"
              >
                Kelola Server
              </button>
            </div>
          ) : (
            <button
              type="button"
              id="btn_vps_connect_settings"
              onClick={() => setScreen('vps_settings')}
              className={`w-full h-9 px-3 rounded-lg ${BTN_PRIMARY_FINTECH} text-[11px] font-mono-num font-bold cursor-pointer`}
            >
              Hubungkan VPS 24/7
            </button>
          )}

          {isVpsConnected &&
            vpsSnapshot.status?.ok &&
            (!vpsSnapshot.status.workerBuildVersion ||
              vpsSnapshot.status.workerBuildVersion < EXPECTED_VPS_WORKER_BUILD_VERSION) && (
              <div className="rounded-xl px-3 py-2 border border-[#ea580c]/30 bg-[#ea580c]/8 text-[10.5px] font-sans text-[#c2410c] dark:text-[#fb923c] leading-snug">
                Worker VPS perlu diperbarui (v{vpsSnapshot.status.workerBuildVersion ?? 0} → v{EXPECTED_VPS_WORKER_BUILD_VERSION}) agar aturan eksekusi order &amp; sinkronisasi strategi aktif penuh. Buka <span className="font-bold">Kelola Server</span> lalu hubungkan ulang SSH.
              </div>
            )}

          {isVpsConnected &&
            vpsSnapshot.status?.ok &&
            vpsSnapshot.reachableExternally &&
            !vpsSnapshot.isSyncing &&
            vpsSnapshot.status.autoTradeEnabled &&
            (Object.values(snapshot.indicatorConfig).some((entry: { enabled?: boolean }) =>
              Boolean(entry && entry.enabled)
            ) ||
              stopGridSnapshot.config.enabled) &&
            !Object.values(vpsSnapshot.status.indicatorConfig || {}).some(
              (entry: { enabled?: boolean }) => Boolean(entry && entry.enabled)
            ) &&
            !vpsSnapshot.status.stopGridConfig?.enabled && (
              <div className="rounded-xl px-3 py-2 border border-[#ea580c]/30 bg-[#ea580c]/8 text-[10.5px] font-sans text-[#c2410c] dark:text-[#fb923c] leading-snug">
                Strategi aktif di perangkat belum tersinkron ke VPS (0 strategi aktif di VPS). Tekan <span className="font-bold">Sinkron</span> agar VPS otomatis membuka order.
              </div>
            )}

          {isVpsConnected && (() => {
            const visibleVpsLogs = (vpsSnapshot.status?.logs || []).filter(
              (log) =>
                !(
                  String(log.message || '').includes('[Filter Institusi]') &&
                  String(log.message || '').includes('ditahan')
                )
            );
            if (visibleVpsLogs.length === 0) return null;
            return (
              <div className="pt-2 border-t border-[#e5ded1] dark:border-[#302b26] space-y-1.5">
                {visibleVpsLogs.slice(0, 5).map((log, idx) => (
                  <div
                    key={`${log.ts}_${idx}`}
                    className="flex items-start justify-between gap-2 text-[10px] font-mono-num text-[#716d66] dark:text-[#a69e91]"
                  >
                    <span
                      className={`leading-snug break-words min-w-0 flex-1 ${
                        log.level === 'error'
                          ? 'text-[#e11d48] dark:text-[#fb7185]'
                          : 'text-[#544d42] dark:text-[#d6cfc4]'
                      }`}
                    >
                      {log.message}
                    </span>
                    <span className="shrink-0 tabular-nums text-[9.5px] pt-0.5">
                      {formatShortIndoDateTime(Math.floor(log.ts / 1000))}
                    </span>
                  </div>
                ))}
              </div>
            );
          })()}
        </div>
      </section>

      {/* Card 3: Ringkasan Aturan Per Strategi (Diatur di Setting tiap strategi) */}
      <section
        aria-label="Aturan Eksekusi Per Strategi"
        className="fintech-card rounded-2xl p-4 flex flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#716d66] dark:text-[#a69e91] block">
              ATURAN EKSEKUSI PER STRATEGI
            </span>
            <span className="text-[10px] font-mono-num text-[#716d66] dark:text-[#a69e91] block truncate">
              Lot &amp; aturan auto-trade diatur masing-masing di menu Setting strategi
            </span>
          </div>
          <button
            type="button"
            onClick={() => setScreen('settings')}
            className="text-[10px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] hover:underline cursor-pointer shrink-0"
          >
            Atur Strategi
          </button>
        </div>

        {botSignalSyncSummary.enabledStrategyDetails.length === 0 && !stopGridSnapshot.config.enabled ? (
          <div className="fintech-subcard rounded-xl p-3 text-[11px] font-mono-num text-[#716d66] dark:text-[#a69e91] leading-snug">
            Belum ada strategi yang diaktifkan. Buka menu{' '}
            <button
              type="button"
              onClick={() => setScreen('settings')}
              className="font-bold text-[#ea580c] dark:text-[#fb923c] hover:underline cursor-pointer"
            >
              Atur Strategi
            </button>{' '}
            untuk memilih strategi Bot Order (Pending Stop Grid) atau Strategi Indikator (BBMA).
          </div>
        ) : (
          <div className="space-y-2">
            {stopGridSnapshot.config.enabled && (
              <div className="fintech-subcard rounded-xl p-3 flex items-center justify-between gap-3 border border-[#089981]/30">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="px-1.5 py-[1px] rounded bg-[#089981]/12 text-[#059669] dark:text-[#34d399] text-[9px] font-mono-num font-bold uppercase">
                      Bot Order
                    </span>
                    <span className="text-[11px] font-mono-num font-extrabold text-[#121110] dark:text-[#f5f2eb]">
                      Breakout Stop Grid
                    </span>
                    <span className="px-1.5 py-[1px] rounded bg-[#ea580c]/12 text-[#c2410c] dark:bg-[#fb923c]/15 dark:text-[#fb923c] text-[9.5px] font-mono-num font-bold tabular-nums">
                      {stopGridSnapshot.config.lotSize.toFixed(2)} lot × {stopGridSnapshot.config.layerCount}
                    </span>
                  </div>
                  <div className="text-[10px] font-mono-num text-[#544d42] dark:text-[#d6cfc4] leading-snug">
                    {stopGridSymbol.code} · Tanpa Timeframe ·{' '}
                    {stopGridSnapshot.config.directionMode === 'straddle'
                      ? 'Dua Arah'
                      : stopGridSnapshot.config.directionMode === 'sell_only'
                        ? 'Sell Stop'
                        : 'Buy Stop'}
                  </div>
                  <div className="text-[9.5px] font-mono-num text-[#716d66] dark:text-[#a69e91] leading-snug">
                    Step {stopGridSnapshot.config.layerStepPips}p · SL {stopGridSnapshot.config.initialSlPips}p ·{' '}
                    {stopGridSnapshot.config.trailingEnabled
                      ? `Trailing ${stopGridSnapshot.config.trailingDistancePips}p`
                      : 'Trailing Off'}
                  </div>
                  <div className="text-[9.5px] font-mono-num text-[#059669] dark:text-[#34d399] leading-snug">
                    {stopGridSnapshot.config.newsFilterEnabled
                      ? `News -${stopGridSnapshot.config.newsBeforeMinutes}/+${stopGridSnapshot.config.newsAfterMinutes}m`
                      : 'News Off'}{' '}
                    · {stopGridSnapshot.config.hmrFilterEnabled ? 'HMR Guard' : 'HMR Off'} ·{' '}
                    {stopGridSnapshot.config.spreadFilterEnabled
                      ? stopGridSnapshot.config.maxSpreadPips
                        ? `Spread ≤${stopGridSnapshot.config.maxSpreadPips}p`
                        : 'Spread Auto'
                      : 'Spread Off'}{' '}
                    ·{' '}
                    {stopGridSnapshot.config.sidewaysFilterEnabled
                      ? stopGridSnapshot.config.sidewaysSensitivity === 'strict'
                        ? 'Anti-Sideways Ketat'
                        : stopGridSnapshot.config.sidewaysSensitivity === 'relaxed'
                          ? 'Anti-Sideways Longgar'
                          : 'Anti-Sideways'
                      : 'Sideways Off'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setScreen('stop_grid_edit')}
                  className="h-7 px-2.5 rounded-lg fintech-pill-inactive hover:border-[#ea580c] text-[10px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer shrink-0 transition-colors"
                >
                  Atur
                </button>
              </div>
            )}
            {botSignalSyncSummary.enabledStrategyDetails.map((item) => (
              <div
                key={item.key}
                className="fintech-subcard rounded-xl p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-mono-num font-extrabold text-[#121110] dark:text-[#f5f2eb]">
                      {item.title}
                    </span>
                    <span className="px-1.5 py-[1px] rounded bg-[#ea580c]/12 text-[#c2410c] dark:bg-[#fb923c]/15 dark:text-[#fb923c] text-[9.5px] font-mono-num font-bold tabular-nums">
                      {item.botRules.lotSize.toFixed(2)} lot
                    </span>
                  </div>
                  <div className="text-[10px] font-mono-num text-[#544d42] dark:text-[#d6cfc4] leading-snug">
                    {item.symbolCode} · TF {item.tfText} · {item.slTpSummary}
                  </div>
                  <div className="text-[9.5px] font-mono-num text-[#716d66] dark:text-[#a69e91] leading-snug">
                    {item.botRules.slEnabled ? 'SL Bot On' : 'SL Bot Off'} ·{' '}
                    {item.botRules.autoCloseOnSignalEnd ? 'Auto-Close End' : 'Manual Close'} ·{' '}
                    {item.botRules.autoCloseOnOppositeSignal ? 'Close Lawan' : 'Keep Lawan'}
                  </div>
                  <div className="text-[9.5px] font-mono-num text-[#059669] dark:text-[#34d399] leading-snug">
                    {item.botRules.newsFilterEnabled
                      ? `News -${item.botRules.newsBeforeMinutes}/+${item.botRules.newsAfterMinutes}m`
                      : 'News Off'}{' '}
                    · {item.botRules.hmrFilterEnabled ? 'HMR Guard' : 'HMR Off'} ·{' '}
                    {item.botRules.spreadFilterEnabled
                      ? item.botRules.maxSpreadPips
                        ? `Spread ≤${item.botRules.maxSpreadPips}p`
                        : 'Spread Auto'
                      : 'Spread Off'}{' '}
                    ·{' '}
                    {item.botRules.sidewaysFilterEnabled
                      ? item.botRules.sidewaysSensitivity === 'strict'
                        ? 'Anti-Sideways Ketat'
                        : item.botRules.sidewaysSensitivity === 'relaxed'
                          ? 'Anti-Sideways Longgar'
                          : 'Anti-Sideways'
                      : 'Sideways Off'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    flushSlTpPipsDrafts();
                    setEditingIndicator(item.key);
                    setScreen('indicator_edit');
                  }}
                  className="h-7 px-2.5 rounded-lg fintech-pill-inactive hover:border-[#ea580c] text-[10px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer shrink-0 transition-colors"
                >
                  Atur
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Card 3: Riwayat Eksekusi Bot (Browser + VPS) */}
      {combinedAutoRecords.length > 0 && (
        <section
          aria-label="Riwayat Eksekusi Bot"
          className="fintech-card rounded-2xl p-4 flex flex-col gap-2.5"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-mono-num font-bold uppercase tracking-[0.12em] text-[#716d66] dark:text-[#a69e91]">
              RIWAYAT EKSEKUSI BOT ({combinedAutoRecords.length})
            </span>
            <button
              type="button"
              onClick={() => {
                mtAutoTradeService.clearRecords();
                stopGridBotService.clearLogs();
                void vpsAutoTradeService.clearVpsRecords();
              }}
              className="text-[10.5px] font-mono-num font-bold text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb] hover:underline cursor-pointer"
            >
              Hapus Log
            </button>
          </div>

          <div className="space-y-1.5">
            {combinedAutoRecords.slice(0, 12).map((rec) => (
              <div
                key={`${rec.signalId}_${rec.primaryIndicator || ''}_${rec.accountNumber || ''}_${rec.createdAtMs}`}
                className="fintech-subcard rounded-lg px-2.5 py-2 flex items-start justify-between gap-2 text-[10.5px] font-mono-num"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-bold text-[#121110] dark:text-[#f5f2eb] leading-snug">
                    {rec.side} {rec.lots.toFixed(2)} {rec.brokerSymbol} ({rec.timeframeLabel})
                  </div>
                  <div className="text-[10px] text-[#716d66] dark:text-[#a69e91] mt-0.5 leading-snug break-words">
                    {String(rec.note || '')
                      .replace(/\((\d+\.\d{6,})\)/g, (_, raw) => {
                        const n = Number(raw);
                        return Number.isFinite(n) ? `(${Number(n.toFixed(5))})` : `(${raw})`;
                      })
                      .replace(
                        /Gagal mengeksekusi order MetaTrader:\s*Client with id\s*=\s*[a-f0-9-]+\s*not found(?:\s*\(:0\))?/i,
                        'Sesi MetaTrader kedaluwarsa saat eksekusi (sambungkan ulang / perbarui VPS).'
                      )}
                  </div>
                </div>
                <span
                  className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase shrink-0 ${
                    rec.status === 'ordered'
                      ? 'fintech-badge-green'
                      : rec.status === 'failed'
                        ? 'fintech-badge-red'
                        : rec.status === 'pending'
                          ? 'border-[#ea580c]/35 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]'
                          : 'fintech-pill-inactive text-[#544d42] dark:text-[#a69e91]'
                  }`}
                >
                  {rec.ticket ? `#${rec.ticket}` : rec.status === 'pending' ? 'Mengirim' : rec.status}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Primary Done CTA */}
      <button
        type="button"
        id="btn_apply_bot_settings"
        onClick={() => setScreen(returnScreen)}
        className={`w-full h-11 rounded-xl ${BTN_PRIMARY_FINTECH} text-[12px] font-mono-num font-extrabold uppercase tracking-wider cursor-pointer active:scale-[0.99] transition-all`}
      >
        Selesai &amp; Kembali ke Robot
      </button>
    </div>
  );

  const renderStrategyTimeframesCard = (
    indicatorKey: AutoSignalIndicatorKey,
    indicatorShortTitle: string
  ) => {
    const selectedStratTfs = snapshot.indicatorConfig[indicatorKey].strategyTimeframes || [];
    const selectedSignalTfs = snapshot.indicatorConfig[indicatorKey].signalTimeframes || [];
    const pairScopeLabel = editingStrategySymbol.code;
    const bbmaCtx = buildBbmaTooltipContext(indicatorKey);

    return (
      <section
        aria-label={`Timeframe Analisa dan Entry ${indicatorShortTitle}`}
        className="fintech-card rounded-2xl p-4 flex flex-col gap-3.5 min-w-0 relative z-20"
      >
        {renderSettingSectionHeader(
          'TIMEFRAME',
          undefined,
          'Atur timeframe pembacaan arah tren & pemicu eksekusi sinyal.',
          'tf_overview',
          bbmaCtx
        )}

        {/* A. Timeframe Analisa */}
        <div className="flex flex-col gap-2.5">
          <div className="flex items-start justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1 flex flex-col gap-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] truncate">
                  TF Analisa
                </span>
                {bbmaCtx && (
                  <BbmaTooltipTrigger
                    id="tf_analisa"
                    label="TF Analisa"
                    activeHelpId={activeBbmaHelpId}
                    onToggle={toggleBbmaHelp}
                  />
                )}
              </div>
              <span className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
                Acuan tren &amp; area setup utama strategi.
              </span>
            </div>
            {selectedStratTfs.length > 0 ? (
              <button
                type="button"
                id={`btn_strategy_tf_all_${indicatorKey}`}
                onClick={() => updateIndicatorStrategyTimeframes(indicatorKey, [])}
                className="h-7 px-2.5 rounded-lg fintech-pill-inactive text-[10px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                Semua ({selectedStratTfs.length})
              </button>
            ) : (
              <span className="h-7 px-2.5 rounded-lg border border-[#059669]/30 bg-[#059669]/10 inline-flex items-center text-[10px] font-mono-num font-bold text-[#059669] dark:text-[#34d399] whitespace-nowrap shrink-0">
                Semua TF
              </span>
            )}
          </div>
          {bbmaCtx && (
            <BbmaTooltipPanel
              id="tf_analisa"
              activeHelpId={activeBbmaHelpId}
              ctx={bbmaCtx}
              onClose={() => setActiveBbmaHelpId(null)}
            />
          )}

          <div className="grid grid-cols-3 gap-2">
            {ALL_SCAN_TIMEFRAMES.map((tf) => {
              const isSelected = selectedStratTfs.includes(tf.value);
              return (
                <button
                  key={tf.value}
                  type="button"
                  id={`btn_strategy_tf_matrix_${indicatorKey}_${tf.value}`}
                  onClick={() => toggleIndicatorStrategyTimeframe(indicatorKey, tf.value)}
                  className={`h-9 px-2.5 rounded-xl border flex items-center justify-between gap-1 text-[11px] sm:text-[11.5px] font-mono-num cursor-pointer transition-all ${
                    isSelected
                      ? `${BTN_ACTIVE_FINTECH} font-extrabold`
                      : 'fintech-pill-inactive text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb]'
                  }`}
                >
                  <span className="font-bold">{tf.label}</span>
                  {isSelected ? (
                    <Check className="w-3.5 h-3.5 stroke-[1.5] shrink-0" />
                  ) : (
                    <span className="w-2.5 h-2.5 rounded-full border border-current opacity-25 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* B. Timeframe Entry */}
        <div className="pt-3 border-t border-[#ebe3d4] dark:border-[#2a2520] flex flex-col gap-2.5">
          <div className="flex items-start justify-between gap-2 min-w-0">
            <div className="min-w-0 flex-1 flex flex-col gap-0.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] truncate">
                  TF Entry ({pairScopeLabel})
                </span>
                {bbmaCtx && (
                  <BbmaTooltipTrigger
                    id="tf_entry"
                    label="TF Entry"
                    activeHelpId={activeBbmaHelpId}
                    onToggle={toggleBbmaHelp}
                  />
                )}
              </div>
              <span className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
                Timeframe pemicu sinyal &amp; eksekusi order.
              </span>
            </div>
            {selectedSignalTfs.length > 0 ? (
              <button
                type="button"
                id={`btn_indicator_tf_all_${indicatorKey}`}
                onClick={() => updateIndicatorSignalTimeframes(indicatorKey, [])}
                className="h-7 px-2.5 rounded-lg fintech-pill-inactive text-[10px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                Semua ({selectedSignalTfs.length})
              </button>
            ) : (
              <span className="h-7 px-2.5 rounded-lg border border-[#059669]/30 bg-[#059669]/10 inline-flex items-center text-[10px] font-mono-num font-bold text-[#059669] dark:text-[#34d399] whitespace-nowrap shrink-0">
                Semua TF
              </span>
            )}
          </div>
          {bbmaCtx && (
            <BbmaTooltipPanel
              id="tf_entry"
              activeHelpId={activeBbmaHelpId}
              ctx={bbmaCtx}
              onClose={() => setActiveBbmaHelpId(null)}
            />
          )}

          <div className="grid grid-cols-3 gap-2">
            {timeframeMatrix.map((tf) => {
              const isSelected = selectedSignalTfs.includes(tf.value);
              return (
                <button
                  key={tf.value}
                  type="button"
                  id={`btn_tf_matrix_${tf.value}`}
                  onClick={() => toggleIndicatorSignalTimeframe(indicatorKey, tf.value)}
                  className={`h-9 px-2.5 rounded-xl border flex items-center justify-between gap-1 text-[11px] sm:text-[11.5px] font-mono-num cursor-pointer transition-all ${
                    isSelected
                      ? `${BTN_ACTIVE_FINTECH} font-extrabold`
                      : 'fintech-pill-inactive text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb]'
                  }`}
                >
                  <span className="font-bold">{tf.label}</span>
                  <span className="tabular-nums text-[10px] sm:text-[11px] flex items-center">
                    {tf.isBusy ? <SkeletonLine className="h-3 w-5" /> : tf.totalCount}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>
    );
  };

  const renderIndicatorEditPage = () => {
    const cfg = snapshot.indicatorConfig;
    const activeMeta = SIGNAL_INDICATOR_META[editingIndicator];

    const riskContentNode = renderStrategyInstrumentSlTpCard(editingIndicator);
    const executionContentNode = renderStrategyBotExecutionCard(editingIndicator);
    const timeframeContentNode = renderStrategyTimeframesCard(
      editingIndicator,
      activeMeta.shortTitle
    );
    const bbmaCtx = buildBbmaTooltipContext(editingIndicator);
    const indicatorContentNode =
      editingIndicator === 'bbma' && bbmaCtx ? (
        <section
          aria-label="Parameter BBMA Oma Ally"
          className="fintech-card p-4 rounded-2xl flex flex-col gap-3.5 min-w-0"
        >
          {renderSettingSectionHeader(
            'PARAMETER BBMA',
            undefined,
            'Kombinasi Bollinger Bands & Moving Average untuk membaca jenuh & lanjutan tren.',
            'bbma_overview',
            bbmaCtx
          )}

          {/* Sub-group A: Parameter Indikator */}
          <div className="flex flex-col">
            <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c] mb-1">
              Indikator
            </span>

            <div className="flex flex-col">
              <div className="flex items-center justify-between gap-3 min-h-[44px] py-2">
                {renderSettingFieldLabel(
                  'BB Period',
                  'Periode garis tengah & batas atas/bawah Bollinger Bands.',
                  'bb_period',
                  bbmaCtx
                )}
                <NumberStepper
                  min={5}
                  max={100}
                  step={1}
                  value={cfg.bbma.bbmaBbPeriod}
                  onChange={(val) => updateBbmaConfig({ bbmaBbPeriod: val })}
                  className="w-[124px] shrink-0"
                />
              </div>
              <BbmaTooltipPanel
                id="bb_period"
                activeHelpId={activeBbmaHelpId}
                ctx={bbmaCtx}
                onClose={() => setActiveBbmaHelpId(null)}
                className="mb-2"
              />
            </div>

            <div className="flex flex-col border-t border-[#ebe3d4] dark:border-[#2a2520]">
              <div className="flex items-center justify-between gap-3 min-h-[44px] py-2">
                {renderSettingFieldLabel(
                  'BB Deviation',
                  'Lebar simpangan pita atas & bawah BB.',
                  'bb_deviation',
                  bbmaCtx
                )}
                <NumberStepper
                  min={0.5}
                  max={5}
                  step={0.5}
                  value={cfg.bbma.bbmaBbDeviation}
                  onChange={(val) => updateBbmaConfig({ bbmaBbDeviation: val })}
                  className="w-[124px] shrink-0"
                />
              </div>
              <BbmaTooltipPanel
                id="bb_deviation"
                activeHelpId={activeBbmaHelpId}
                ctx={bbmaCtx}
                onClose={() => setActiveBbmaHelpId(null)}
                className="mb-2"
              />
            </div>

            <div className="flex flex-col border-t border-[#ebe3d4] dark:border-[#2a2520]">
              <div className="flex items-center justify-between gap-3 min-h-[44px] py-2">
                {renderSettingFieldLabel(
                  'LWMA Cepat (5)',
                  'Garis MA cepat pendeteksi Extreme & titik entry.',
                  'ma_fast',
                  bbmaCtx
                )}
                <NumberStepper
                  min={2}
                  max={30}
                  step={1}
                  value={cfg.bbma.bbmaMaFastPeriod}
                  onChange={(val) => updateBbmaConfig({ bbmaMaFastPeriod: val })}
                  className="w-[124px] shrink-0"
                />
              </div>
              <BbmaTooltipPanel
                id="ma_fast"
                activeHelpId={activeBbmaHelpId}
                ctx={bbmaCtx}
                onClose={() => setActiveBbmaHelpId(null)}
                className="mb-2"
              />
            </div>

            <div className="flex flex-col border-t border-[#ebe3d4] dark:border-[#2a2520]">
              <div className="flex items-center justify-between gap-3 min-h-[44px] py-2">
                {renderSettingFieldLabel(
                  'LWMA Lambat (10)',
                  'Garis MA lambat batas area Reentry.',
                  'ma_slow',
                  bbmaCtx
                )}
                <NumberStepper
                  min={3}
                  max={60}
                  step={1}
                  value={cfg.bbma.bbmaMaSlowPeriod}
                  onChange={(val) => updateBbmaConfig({ bbmaMaSlowPeriod: val })}
                  className="w-[124px] shrink-0"
                />
              </div>
              <BbmaTooltipPanel
                id="ma_slow"
                activeHelpId={activeBbmaHelpId}
                ctx={bbmaCtx}
                onClose={() => setActiveBbmaHelpId(null)}
                className="mb-2"
              />
            </div>

            <div className="flex flex-col border-t border-[#ebe3d4] dark:border-[#2a2520]">
              <div className="flex items-center justify-between gap-3 min-h-[44px] py-2">
                {renderSettingFieldLabel(
                  'EMA Trend (50)',
                  'Garis penentu arah tren besar (filter Zero Loss).',
                  'ema_trend',
                  bbmaCtx
                )}
                <NumberStepper
                  min={10}
                  max={200}
                  step={5}
                  value={cfg.bbma.bbmaEmaTrendPeriod}
                  onChange={(val) => updateBbmaConfig({ bbmaEmaTrendPeriod: val })}
                  className="w-[124px] shrink-0"
                />
              </div>
              <BbmaTooltipPanel
                id="ema_trend"
                activeHelpId={activeBbmaHelpId}
                ctx={bbmaCtx}
                onClose={() => setActiveBbmaHelpId(null)}
                className="mb-2"
              />
            </div>
          </div>

          {/* Sub-group B: Setup */}
          <div className="pt-3 border-t border-[#ebe3d4] dark:border-[#2a2520] flex flex-col">
            <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c] mb-1">
              Setup
            </span>

            {renderSettingSwitchRow({
              label: 'Extreme (EXT)',
              description: 'MA 5 keluar dari BB, tanda awal tren mulai jenuh.',
              checked: cfg.bbma.bbmaShowExtreme,
              onChange: (checked) => updateBbmaConfig({ bbmaShowExtreme: checked }),
              helpId: 'setup_extreme',
              tooltipCtx: bbmaCtx,
            })}

            {renderSettingSwitchRow({
              label: 'MHV',
              description: 'Market Hilang Volume, sinyal tren melemah untuk balik arah.',
              checked: cfg.bbma.bbmaShowMhv,
              onChange: (checked) => updateBbmaConfig({ bbmaShowMhv: checked }),
              withTopBorder: true,
              helpId: 'setup_mhv',
              tooltipCtx: bbmaCtx,
            })}

            {renderSettingSwitchRow({
              label: 'CSK & CSAK',
              description: 'Candle arah kukuh penanda konfirmasi perubahan arah.',
              checked: cfg.bbma.bbmaShowCsak,
              onChange: (checked) => updateBbmaConfig({ bbmaShowCsak: checked }),
              withTopBorder: true,
              helpId: 'setup_csak',
              tooltipCtx: bbmaCtx,
            })}

            {renderSettingSwitchRow({
              label: 'Momentum (CSM)',
              description: 'Candle tutup di luar BB, tanda dorongan tren masih kuat.',
              checked: cfg.bbma.bbmaShowMomentum,
              onChange: (checked) => updateBbmaConfig({ bbmaShowMomentum: checked }),
              withTopBorder: true,
              helpId: 'setup_momentum',
              tooltipCtx: bbmaCtx,
            })}

            {renderSettingSwitchRow({
              label: 'Reentry (RE)',
              description: 'Harga koreksi ke area MA 5/10 untuk ikut arah tren.',
              checked: cfg.bbma.bbmaShowReentry,
              onChange: (checked) => updateBbmaConfig({ bbmaShowReentry: checked }),
              withTopBorder: true,
              helpId: 'setup_reentry',
              tooltipCtx: bbmaCtx,
            })}

            {renderSettingSwitchRow({
              label: 'Filter Zero Loss',
              description: 'Hanya ambil setup yang searah dengan EMA 50.',
              checked: cfg.bbma.bbmaZeroLossOnly,
              onChange: (checked) => updateBbmaConfig({ bbmaZeroLossOnly: checked }),
              withTopBorder: true,
              helpId: 'setup_zero_loss',
              tooltipCtx: bbmaCtx,
            })}
          </div>
        </section>
      ) : null;

    const footerContentNode = (
      <button
        type="button"
        id="btn_save_indicator_edit"
        onClick={() => {
          const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
          if (active && typeof active.blur === 'function') active.blur();
          flushSlTpPipsDrafts();
          if (indicatorNeedsRescanRef.current) {
            triggerDebouncedIndicatorRescan(true);
          } else {
            void vpsAutoTradeService.flushPendingSync();
          }
          setActivePicker(null);
          setScreen('settings');
        }}
        className={`w-full h-12 rounded-xl ${BTN_PRIMARY_FINTECH} text-[12.5px] font-mono-num font-extrabold uppercase tracking-wider cursor-pointer active:scale-[0.99] transition-all`}
      >
        Simpan &amp; Terapkan
      </button>
    );

    return (
      <SignalIndicatorDetailHub
        indicatorKey={editingIndicator}
        indicatorTitle={activeMeta.shortTitle}
        riskContent={riskContentNode}
        executionContent={executionContentNode}
        timeframeContent={timeframeContentNode}
        indicatorContent={indicatorContentNode}
        footerContent={footerContentNode}
      />
    );
  };

  const renderActiveBorderOverlay = (side: 'BUY' | 'SELL') => (
    <div aria-hidden="true" className="signal-border-ring">
      <div
        className={`signal-ring-beam signal-ring-beam-cw ${
          side === 'BUY' ? 'signal-ring-buy-a' : 'signal-ring-sell-a'
        }`}
      />
      <div
        className={`signal-ring-beam signal-ring-beam-ccw ${
          side === 'BUY' ? 'signal-ring-buy-b' : 'signal-ring-sell-b'
        }`}
      />
    </div>
  );

  const getSignalIndicatorBadges = (sig: AutoSignalItem): AutoSignalIndicatorKey[] => {
    if (isStopGridSignal(sig)) {
      return [];
    }
    const raw =
      Array.isArray(sig.indicators) && sig.indicators.length > 0
        ? sig.indicators
        : sig.primaryIndicator
          ? [sig.primaryIndicator]
          : [];
    const unique = Array.from(new Set(raw)).filter((k): k is AutoSignalIndicatorKey =>
      Boolean(INDICATOR_SHORT_BADGES[k])
    );
    const activeMatching = unique.filter((k) =>
      isIndicatorActiveForTimeframe(k, sig.timeframeSec)
    );
    return activeMatching.length > 0 ? activeMatching : unique;
  };

  const renderSignalDetailDrawer = (sig: AutoSignalItem, onCloseDrawer?: () => void) => {
    const indicatorBadges = getSignalIndicatorBadges(sig);
    const detailMtMatch = getSignalBotOrderMatch(sig);
    const detailMetrics = resolveBrokerSignalDisplayMetrics(sig, detailMtMatch);
    const dDec = detailMetrics.decimals;

    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="mt-2.5 pt-2.5 border-t border-[#e5ded1] dark:border-[#2a2520] flex flex-col gap-2.5"
      >
        {/* Symmetrical 2-row Level Grid (Entry & SL top, TP1 / TP2 / TP3 bottom) */}
        <div className="fintech-subcard rounded-xl px-2 py-2.5 font-mono-num tabular-nums">
          <div className="grid grid-cols-2 divide-x divide-[#121110]/10 dark:divide-[#f5f2eb]/10 pb-2.5 border-b border-[#121110]/10 dark:border-[#f5f2eb]/10">
            <div className="px-2 text-center min-w-0">
              <div className="h-3.5 flex items-center justify-center text-[9.5px] leading-none text-[#716d66] dark:text-[#a69e91] uppercase tracking-wide">
                Entry
              </div>
              <div className="text-[12.5px] font-extrabold leading-none text-[#121110] dark:text-[#f5f2eb] mt-1.5 truncate">
                {formatIndoNumber(detailMetrics.entryPrice, dDec)}
              </div>
            </div>

            <div className="px-2 text-center min-w-0">
              <div className="h-3.5 flex items-center justify-center gap-1 text-[9.5px] leading-none text-[#716d66] dark:text-[#a69e91] uppercase tracking-wide">
                <span>{detailMetrics.beTriggered && typeof detailMetrics.beLockPrice === 'number' ? 'SL (BE)' : 'SL'}</span>
                <span className="text-[8.5px] opacity-80">
                  ({detailMetrics.beTriggered && typeof detailMetrics.beLockPrice === 'number'
                    ? (detailMetrics.beOffsetPips ?? 0) > 0
                      ? `+${formatIndoNumber(detailMetrics.beOffsetPips ?? 0, 1)}p`
                      : 'Entry'
                    : !detailMetrics.slEnabled
                      ? 'OFF'
                      : sig.customSlPips
                        ? `${formatIndoNumber(sig.customSlPips, 1)}p`
                        : 'Auto'})
                </span>
              </div>
              <div
                className={`text-[12.5px] font-extrabold leading-none mt-1.5 truncate ${
                  detailMetrics.beTriggered && typeof detailMetrics.beLockPrice === 'number'
                    ? 'text-[#059669] dark:text-[#34d399]'
                    : !detailMetrics.slEnabled
                      ? 'text-[#716d66] dark:text-[#a69e91] line-through opacity-60'
                      : 'text-[#e11d48] dark:text-[#fb7185]'
                }`}
              >
                {detailMetrics.beTriggered && typeof detailMetrics.beLockPrice === 'number'
                  ? formatIndoNumber(detailMetrics.beLockPrice, dDec)
                  : !detailMetrics.slEnabled
                    ? 'OFF'
                    : formatIndoNumber(detailMetrics.slPrice, dDec)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 divide-x divide-[#121110]/10 dark:divide-[#f5f2eb]/10 pt-2.5">
            <div className="px-1.5 text-center min-w-0">
              <div className="h-3.5 flex items-center justify-center gap-1 text-[9.5px] leading-none text-[#716d66] dark:text-[#a69e91] uppercase tracking-wide">
                <span>TP1</span>
                <span className="text-[8.5px] opacity-80">
                  {sig.tp1Enabled === false ? 'OFF' : sig.customTp1Pips ? `${formatIndoNumber(sig.customTp1Pips, 1)}p` : '1:1'}
                </span>
              </div>
              <div
                className={`text-[11.5px] font-extrabold leading-none mt-1.5 truncate ${
                  sig.tp1Enabled === false
                    ? 'text-[#716d66] dark:text-[#a69e91] line-through opacity-60'
                    : 'text-[#059669] dark:text-[#34d399]'
                }`}
              >
                {sig.tp1Enabled === false ? 'OFF' : formatIndoNumber(detailMetrics.tp1Price, dDec)}
              </div>
            </div>

            <div className="px-1.5 text-center min-w-0">
              <div className="h-3.5 flex items-center justify-center gap-1 text-[9.5px] leading-none text-[#716d66] dark:text-[#a69e91] uppercase tracking-wide">
                <span>TP2</span>
                <span className="text-[8.5px] opacity-80">
                  {sig.tp2Enabled === false ? 'OFF' : sig.customTp2Pips ? `${formatIndoNumber(sig.customTp2Pips, 1)}p` : '1:2'}
                </span>
              </div>
              <div
                className={`text-[11.5px] font-extrabold leading-none mt-1.5 truncate ${
                  sig.tp2Enabled === false
                    ? 'text-[#716d66] dark:text-[#a69e91] line-through opacity-60'
                    : 'text-[#059669] dark:text-[#34d399]'
                }`}
              >
                {sig.tp2Enabled === false ? 'OFF' : formatIndoNumber(detailMetrics.tp2Price, dDec)}
              </div>
            </div>

            <div className="px-1.5 text-center min-w-0">
              <div className="h-3.5 flex items-center justify-center gap-1 text-[9.5px] leading-none text-[#716d66] dark:text-[#a69e91] uppercase tracking-wide">
                <span>TP3</span>
                <span className="text-[8.5px] opacity-80">
                  {sig.tp3Enabled === false ? 'OFF' : sig.customTp3Pips ? `${formatIndoNumber(sig.customTp3Pips, 1)}p` : '1:3'}
                </span>
              </div>
              <div
                className={`text-[11.5px] font-extrabold leading-none mt-1.5 truncate ${
                  sig.tp3Enabled === false
                    ? 'text-[#716d66] dark:text-[#a69e91] line-through opacity-60'
                    : 'text-[#059669] dark:text-[#34d399]'
                }`}
              >
                {sig.tp3Enabled === false ? 'OFF' : formatIndoNumber(detailMetrics.tp3Price, dDec)}
              </div>
            </div>
          </div>
        </div>

        {/* Symmetrical Key-Value Metadata Rows */}
        <div className="fintech-subcard rounded-xl px-3 py-1 divide-y divide-[#121110]/10 dark:divide-[#f5f2eb]/10 text-[10.5px] font-mono-num">
          <div className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-[#716d66] dark:text-[#a69e91] shrink-0">Strategi</span>
            <span className="font-bold text-[#121110] dark:text-[#f5f2eb] text-right truncate">
              {indicatorBadges
                .map((ind) => INDICATOR_LABELS[ind])
                .filter(Boolean)
                .join(' · ') || '-'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-[#716d66] dark:text-[#a69e91] shrink-0">Zona</span>
            <span className="font-bold tabular-nums text-[#121110] dark:text-[#f5f2eb] text-right truncate">
              {formatIndoNumber(sig.zoneBottom, dDec)} –{' '}
              {formatIndoNumber(sig.zoneTop, dDec)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-[#716d66] dark:text-[#a69e91] shrink-0">Break Even</span>
            <span
              className={`font-bold tabular-nums text-right truncate ${
                detailMetrics.beTriggered
                  ? 'text-[#059669] dark:text-[#34d399]'
                  : sig.beEnabled
                    ? 'text-[#ea580c] dark:text-[#fb923c]'
                    : 'text-[#716d66] dark:text-[#a69e91]'
              }`}
            >
              {!sig.beEnabled
                ? 'Nonaktif'
                : sig.closedReason === 'be'
                  ? `TERTUTUP BE (${sig.beTriggerRuleLabel || 'Auto'})`
                  : detailMetrics.beTriggered && typeof detailMetrics.beLockPrice === 'number'
                    ? `AKTIF · Lock ${formatIndoNumber(detailMetrics.beLockPrice, dDec)}`
                    : typeof sig.beTriggerPrice === 'number' && sig.beTriggerPrice > 0
                      ? `${sig.beTriggerRuleLabel || 'Auto'} @ ${formatIndoNumber(sig.beTriggerPrice, dDec)}`
                      : sig.beTriggerRuleLabel || 'Auto'}
            </span>
          </div>
        </div>

        {/* Clean Confirmation Reasons */}
        {sig.reasons.length > 0 && (
          <ul className="px-1 space-y-1">
            {sig.reasons.map((r, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2 text-[11px] font-sans text-[#544d42] dark:text-[#c7bfb2] leading-snug"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#ea580c] dark:bg-[#fb923c] mt-[5px] shrink-0" />
                <span>{formatReasonDescription(r)}</span>
              </li>
            ))}
          </ul>
        )}

        {(() => {
          const botMatch = getSignalBotOrderMatch(sig);
          const scopedMtRec = findScopedRecordForSignal(sig);
          const isMtTicketOpen = Boolean(
            botMatch?.state === 'active' &&
              botMatch.ticket !== undefined &&
              !String(botMatch.ticket).startsWith('opt_')
          );
          const isMtBusy = mtManualBusyId === sig.id;
          const showMtButton = !sig.isClosed || isMtTicketOpen;
          const verifiedTicket = botMatch?.ticket;
          const verifiedBrokerSym = botMatch?.brokerSymbol ?? scopedMtRec?.brokerSymbol;
          const isLegacyGuardSkip =
            scopedMtRec?.status === 'skipped' &&
            String(scopedMtRec.note || '').startsWith('[Filter Institusi]');
          const showStatusCard = Boolean(
            botMatch ||
              (scopedMtRec &&
                (scopedMtRec.status === 'failed' ||
                  (scopedMtRec.status === 'skipped' && !isLegacyGuardSkip)))
          );

          return (
            <>
              {showStatusCard && (
                <div className="fintech-subcard rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[10px] font-mono-num">
                  <span className="inline-flex items-center gap-1.5 font-bold text-[#121110] dark:text-[#f5f2eb] shrink-0">
                    {botMatch && (
                      <MetaTraderIcon
                        className={`w-3.5 h-3.5 shrink-0 ${
                          botMatch.state === 'pending'
                            ? 'text-[#ea580c] dark:text-[#fb923c]'
                            : 'text-[#059669] dark:text-[#34d399]'
                        }`}
                      />
                    )}
                    <span>
                      MT {verifiedTicket ? `#${verifiedTicket}` : verifiedBrokerSym || ''}
                    </span>
                  </span>
                  <span
                    className={`truncate text-right font-semibold ${
                      botMatch?.state === 'active'
                        ? 'text-[#059669] dark:text-[#34d399]'
                        : botMatch?.state === 'closed'
                          ? 'text-[#047857] dark:text-[#34d399]'
                          : scopedMtRec?.status === 'failed'
                            ? 'text-[#e11d48] dark:text-[#fb7185]'
                            : 'text-[#716d66] dark:text-[#a69e91]'
                    }`}
                  >
                    {botMatch
                      ? botMatch.state === 'active'
                        ? `Aktif di MetaTrader${typeof botMatch.netProfit === 'number' ? ` (${botMatch.netProfit >= 0 ? '+' : ''}${botMatch.netProfit.toFixed(2)})` : ''}`
                        : botMatch.state === 'closed'
                          ? `Tertutup di MetaTrader${typeof botMatch.netProfit === 'number' ? ` (${botMatch.netProfit >= 0 ? '+' : ''}${botMatch.netProfit.toFixed(2)})` : ''}`
                          : scopedMtRec?.note || 'Menunggu eksekusi MetaTrader'
                      : scopedMtRec?.note}
                  </span>
                </div>
              )}

              <div className="flex flex-col gap-2">
                <div className={showMtButton ? 'grid grid-cols-2 gap-2' : ''}>
                  <button
                    type="button"
                    onClick={() => onOpenSignalOnChart(sig)}
                    className="w-full h-9 px-3 rounded-xl fintech-pill-inactive flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] cursor-pointer transition-colors whitespace-nowrap"
                  >
                    <BarChart2 className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                    <span>Lihat Chart</span>
                  </button>

                  {showMtButton && (
                    isMtTicketOpen ? (
                      <button
                        type="button"
                        disabled={isMtBusy}
                        title={`Close MT (#${botMatch!.ticket})`}
                        onClick={() => void handleManualMtClose(sig.id, botMatch?.ticket)}
                        className={`w-full h-9 px-3 rounded-xl border border-[#e11d48]/45 bg-[#e11d48]/10 hover:bg-[#e11d48]/16 text-[#be123c] dark:text-[#fda4af] flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-bold cursor-pointer disabled:opacity-75 transition-colors whitespace-nowrap shrink-0 ${isMtBusy ? 'mfx-btn-skeleton' : ''}`}
                      >
                        <X className="w-3.5 h-3.5 shrink-0" />
                        <span>{isMtBusy ? 'Menutup...' : 'Close MT'}</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isMtBusy}
                        onClick={() => void handleManualMtOrder(sig)}
                        className={`w-full h-9 px-3 rounded-xl flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-bold cursor-pointer disabled:opacity-75 transition-colors whitespace-nowrap shrink-0 ${
                          !isMtConnected || isMtInvestor
                            ? 'fintech-pill-inactive text-[#121110] dark:text-[#f5f2eb]'
                            : BTN_PRIMARY_FINTECH
                        } ${isMtBusy ? 'mfx-btn-skeleton' : ''}`}
                      >
                        {!isMtConnected || isMtInvestor ? (
                          <>
                            <MetaTraderIcon className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                            <span>Hubungkan MT</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3 shrink-0" />
                            <span>{isMtBusy ? 'Mengirim...' : 'Order ke MT'}</span>
                          </>
                        )}
                      </button>
                    )
                  )}
                </div>

                {onCloseDrawer && (
                  <button
                    type="button"
                    onClick={onCloseDrawer}
                    className="w-full h-9 px-3 rounded-xl fintech-pill-inactive flex items-center justify-center gap-1 text-[11px] font-mono-num font-bold text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb] cursor-pointer transition-colors"
                  >
                    <span>Tutup Detail</span>
                  </button>
                )}
              </div>
            </>
          );
        })()}
      </div>
    );
  };

  const renderSignalCard = (sig: AutoSignalItem) => {
    const isBuy = sig.side === 'BUY';
    const isExpanded = expandedSignalId === sig.id;
    const isChoiceOpen = actionChoiceSignalId === sig.id && !isExpanded;
    const indicatorBadges = getSignalIndicatorBadges(sig);
    const mtMatch = getSignalBotOrderMatch(sig);
    const cardMetrics = resolveBrokerSignalDisplayMetrics(sig, mtMatch);
    const effectiveCardSig =
      cardMetrics.realizedClosedPips !== null || cardMetrics.beTriggered !== Boolean(sig.beTriggered)
        ? {
            ...sig,
            ...(cardMetrics.realizedClosedPips !== null ? { resultPips: cardMetrics.realizedClosedPips } : {}),
            beTriggered: cardMetrics.beTriggered,
          }
        : sig;
    const statusPill = getStatusPillDisplay(effectiveCardSig);

    return (
      <div key={sig.id} className="relative">
        <article
          onClick={() => {
            if (isExpanded) {
              setExpandedSignalId(null);
              setActionChoiceSignalId(null);
            } else if (isChoiceOpen) {
              setActionChoiceSignalId(null);
            } else {
              setExpandedSignalId(null);
              setHeroActionMode('idle');
              setActionChoiceSignalId(sig.id);
            }
          }}
          className={`relative fintech-card hover:border-[#b8ae99] dark:hover:border-[#4a4238] rounded-2xl p-3 sm:p-3.5 cursor-pointer transition-colors ${
            mtMatch ? 'fintech-card-mt-notch' : ''
          }`}
        >
          {!sig.isClosed && renderActiveBorderOverlay(sig.side)}
          {isChoiceOpen ? (
            <div className="relative z-10 flex flex-col gap-2.5">
              <div className={`flex items-center justify-between gap-2 ${mtMatch ? 'pl-5' : ''}`}>
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`px-2 py-0.5 rounded-lg text-[10px] font-mono-num font-extrabold uppercase tracking-wide shrink-0 ${
                    isBuy ? 'fintech-badge-green' : 'fintech-badge-red'
                  }`}
                >
                  {sig.side}
                </span>
                <span className="text-[13px] font-mono-num font-black tracking-tight text-[#121110] dark:text-[#f5f2eb] truncate">
                  {sig.symbolCode}
                </span>
                <span className="text-[10.5px] font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91] shrink-0">
                  {sig.timeframeLabel}
                </span>
              </div>
              <button
                type="button"
                aria-label="Tutup Pilihan"
                onClick={(e) => {
                  e.stopPropagation();
                  setActionChoiceSignalId(null);
                }}
                className="w-6 h-6 rounded-lg fintech-pill-inactive flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb] cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div
              onClick={(e) => e.stopPropagation()}
              className="grid grid-cols-2 gap-2"
            >
              <button
                type="button"
                onClick={() => {
                  setActionChoiceSignalId(null);
                  onOpenSignalOnChart(sig);
                }}
                className={`h-9 rounded-xl ${BTN_PRIMARY_FINTECH} flex items-center justify-center gap-1.5 text-[11.5px] font-mono-num font-extrabold cursor-pointer transition-all active:scale-[0.98]`}
              >
                <BarChart2 className="w-3.5 h-3.5 shrink-0" />
                <span>Lihat Chart</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActionChoiceSignalId(null);
                  setExpandedSignalId(sig.id);
                }}
                className="h-9 rounded-xl fintech-pill-inactive flex items-center justify-center gap-1.5 text-[11.5px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] cursor-pointer transition-all active:scale-[0.98]"
              >
                <FileText className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                <span>Detail</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="relative z-10 flex items-center justify-between gap-2">
            {/* Left Side: Color Stripe + BUY/SELL Box + Symbol & Time */}
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <div
                className={`w-1 self-stretch min-h-[38px] rounded-full shrink-0 ${
                  isBuy ? 'bg-[#089981]' : 'bg-[#e11d48]'
                }`}
              />
              <span
                className={`px-2 py-1 rounded-lg text-[10.5px] font-mono-num font-extrabold uppercase tracking-wide shrink-0 ${
                  isBuy
                    ? 'fintech-badge-green'
                    : 'fintech-badge-red'
                }`}
              >
                {sig.side}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-center flex-wrap gap-1 min-w-0">
                  <span className="text-[13.5px] sm:text-[14px] font-mono-num font-black tracking-tight text-[#121110] dark:text-[#f5f2eb] truncate">
                    {sig.symbolCode}
                  </span>
                  <span className="text-[10.5px] font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91] shrink-0">
                    {sig.timeframeLabel}
                  </span>
                  {indicatorBadges.map((indKey) => (
                    <span
                      key={indKey}
                      title={INDICATOR_LABELS[indKey]}
                      className="px-1.5 py-[1px] rounded-[5px] bg-[#efe9dc] dark:bg-[#201d19] border border-[#d6ccb8] dark:border-[#312c26] text-[#544d42] dark:text-[#d6cfc4] text-[8.5px] font-mono-num font-bold uppercase tracking-wider leading-tight shrink-0"
                    >
                      {INDICATOR_SHORT_BADGES[indKey]}
                    </span>
                  ))}
                  {!sig.isClosed && cardMetrics.beTriggered && (
                    <span
                      title={sig.beTriggerRuleLabel ? `Break Even Aktif (${sig.beTriggerRuleLabel})` : 'Break Even Aktif'}
                      className="px-1.5 py-[1px] rounded-[5px] bg-[#059669]/12 border border-[#059669]/30 text-[#059669] dark:text-[#34d399] text-[8.5px] font-mono-num font-extrabold uppercase tracking-wider leading-tight shrink-0"
                    >
                      BE
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-[10px] sm:text-[10.5px] font-mono-num text-[#716d66] dark:text-[#a69e91] mt-0.5">
                  <span className="truncate">{formatShortIndoDateTime(sig.createdAtSec)}</span>
                </div>
              </div>
            </div>

            {/* Right Side: Flush-right Entry Price + Status Box */}
            <div className="flex flex-col items-end gap-1 shrink-0">
              <span className="text-[14px] font-mono-num font-black tabular-nums text-[#121110] dark:text-[#f5f2eb] leading-none">
                {formatIndoNumber(cardMetrics.entryPrice, cardMetrics.decimals)}
              </span>
              <span
                className={`px-2 py-0.5 rounded-lg border text-[10px] font-mono-num font-extrabold uppercase tracking-wide leading-tight whitespace-nowrap ${statusPill.toneClass}`}
              >
                {statusPill.label}
              </span>
            </div>
          </div>
        )}

          {/* Expandable authentic SL/TP1/TP2/TP3 + reasons drawer */}
          {isExpanded && (
            <div className="relative z-10">
              {renderSignalDetailDrawer(sig, () => setExpandedSignalId(null))}
            </div>
          )}
        </article>
        {renderMetaTraderCornerNotchOverlay(mtMatch)}
      </div>
    );
  };

  const floatingFintechCapsule =
    'pointer-events-auto relative rounded-full fintech-capsule';

  return (
    <div
      ref={rootContainerRef}
      id="signals_view_root"
      className="relative w-full h-full flex-1 min-h-0 flex flex-col bg-[#f6f2e9] dark:bg-[#0f0e0d] text-[#121110] dark:text-[#f5f2eb] font-['Plus_Jakarta_Sans',sans-serif] overflow-clip select-none"
    >
      {/* Floating Split-Capsule Top Header */}
      {screen === 'main' ? (
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none max-w-3xl lg:max-w-5xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
            {/* Left Floating Capsule */}
            <div className={`${floatingFintechCapsule} pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] flex items-center gap-2 min-w-0`}>
              <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
                <Bot className="w-[18px] h-[18px]" />
              </div>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                  SMC INTELLIGENCE
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#121110] dark:text-[#f5f2eb] leading-tight truncate">
                  ROBOT TRADING
                </h1>
              </div>
            </div>

            {/* Right Floating Capsule (Action Buttons) */}
            <div className={`${floatingFintechCapsule} pointer-events-auto relative h-[50px] shrink-0 p-[5px] flex items-center gap-1`}>
              <button
                type="button"
                id="btn_header_bot_settings"
                onClick={() => openBotSettingsScreen('main')}
                title="Pengaturan Bot Auto-Trade & VPS"
                aria-label="Pengaturan Bot Auto-Trade"
                className={`relative w-[38px] h-[38px] rounded-full flex items-center justify-center cursor-pointer active:scale-95 transition-colors ${
                  mtAutoEnabled || isVpsRunningAuto
                    ? 'bg-[#089981]/10 text-[#059669] dark:text-[#34d399]'
                    : 'border border-transparent bg-transparent text-[#544d42] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb]'
                }`}
              >
                {(mtAutoEnabled || isVpsRunningAuto) && (
                  <TaperedOrbitalRing radius={45.5} maxThickness={8.5} durationSec={2.1} />
                )}
                <Bot className="relative z-10 w-4 h-4" />
              </button>

              <button
                type="button"
                id="btn_header_rescan"
                onClick={handleManualScan}
                disabled={isTargetSignalsLoading}
                aria-label="Pindai Ulang"
                className={`w-[38px] h-[38px] rounded-full flex items-center justify-center cursor-pointer bg-transparent text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c] disabled:opacity-80 active:scale-95 transition-colors ${isTargetSignalsLoading ? 'mfx-btn-skeleton !opacity-95' : ''}`}
              >
                <RefreshCw
                  className={`w-4 h-4 ${
                    isTargetSignalsLoading ? 'text-[#ea580c] dark:text-[#fb923c]' : ''
                  }`}
                />
              </button>
            </div>
          </div>
        </header>
      ) : screen === 'history' ? (
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none max-w-3xl lg:max-w-5xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
            {/* Left Floating Capsule */}
            <div className={`${floatingFintechCapsule} pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] flex items-center gap-2.5 min-w-0`}>
              <button
                type="button"
                id="btn_back_to_signals_main"
                aria-label="Kembali ke Robot Trading"
                onClick={() => setScreen('main')}
                className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
              >
                <ChevronLeft className="w-4 h-4 text-[#121110] dark:text-[#f5f2eb]" />
              </button>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                  ROBOT TRADING
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#121110] dark:text-[#f5f2eb] leading-tight truncate">
                  RIWAYAT &amp; REKAP
                </h1>
              </div>
            </div>

            {/* Right Floating Capsule (Settings + Refresh) */}
            <div className={`${floatingFintechCapsule} pointer-events-auto relative h-[50px] px-1.5 flex items-center gap-0.5 shrink-0`}>
              <button
                type="button"
                id="btn_open_history_settings"
                onClick={() => setScreen('history_settings')}
                aria-label="Pengaturan Riwayat & Rekap"
                title="Pengaturan Riwayat & Pengambilan Data"
                className="relative w-[38px] h-[38px] rounded-full flex items-center justify-center cursor-pointer text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c] active:scale-95 transition-colors"
              >
                <Settings className="w-4 h-4" />
                {isLoadingHistoryCoverage && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#ea580c] animate-pulse" />
                )}
              </button>
              <span className="w-px h-5 bg-[#e5ded1] dark:bg-[#302b26]" />
              <button
                type="button"
                onClick={() => {
                  periodCoverageForceRef.current = true;
                  setPeriodCoverageRefreshTick((t) => t + 1);
                  void handleManualScan();
                }}
                disabled={isTargetSignalsLoading || isLoadingHistoryCoverage}
                aria-label="Pindai Ulang"
                className={`w-[38px] h-[38px] rounded-full flex items-center justify-center cursor-pointer text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c] disabled:opacity-80 active:scale-95 transition-colors ${isTargetSignalsLoading || isLoadingHistoryCoverage ? 'mfx-btn-skeleton !opacity-95' : ''}`}
              >
                <RefreshCw
                  className={`w-4 h-4 ${
                    isTargetSignalsLoading || isLoadingHistoryCoverage
                      ? 'animate-spin text-[#ea580c] dark:text-[#fb923c]'
                      : ''
                  }`}
                />
              </button>
            </div>
          </div>
        </header>
      ) : screen === 'history_settings' ? (
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none max-w-3xl lg:max-w-5xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
            {/* Left Floating Capsule */}
            <div className={`${floatingFintechCapsule} pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] flex items-center gap-2 min-w-0`}>
              <button
                type="button"
                id="btn_back_from_history_settings"
                aria-label="Kembali ke Riwayat & Rekap"
                onClick={() => setScreen('history')}
                className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
              >
                <ChevronLeft className="w-4 h-4 text-[#121110] dark:text-[#f5f2eb]" />
              </button>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                  RIWAYAT &amp; REKAP
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#121110] dark:text-[#f5f2eb] leading-tight truncate">
                  PENGATURAN REKAP
                </h1>
              </div>
            </div>

            {/* Right Floating Capsule (Refresh Action) */}
            <button
              type="button"
              onClick={() => {
                periodCoverageForceRef.current = true;
                setPeriodCoverageRefreshTick((t) => t + 1);
                void handleManualScan();
              }}
              disabled={isTargetSignalsLoading || isLoadingHistoryCoverage}
              aria-label="Sinkron Ulang Data"
              className={`${floatingFintechCapsule} pointer-events-auto relative w-[50px] h-[50px] flex items-center justify-center cursor-pointer text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c] disabled:opacity-80 active:scale-95 transition-colors shrink-0 ${isTargetSignalsLoading || isLoadingHistoryCoverage ? 'mfx-btn-skeleton !opacity-95' : ''}`}
            >
              <RefreshCw
                className={`w-4 h-4 ${
                  isTargetSignalsLoading || isLoadingHistoryCoverage
                    ? 'animate-spin text-[#ea580c] dark:text-[#fb923c]'
                    : ''
                }`}
              />
            </button>
          </div>
        </header>
      ) : screen === 'indicator_edit' ? (
        (() => {
          const meta = SIGNAL_INDICATOR_META[editingIndicator];
          const isCurrentActive = snapshot.indicatorConfig[editingIndicator].enabled;
          return (
            <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
              <div className="pointer-events-none max-w-3xl lg:max-w-5xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
                {/* Left Floating Capsule */}
                <div className={`${floatingFintechCapsule} pointer-events-auto relative h-[50px] pl-1.5 pr-3 py-[5px] flex items-center gap-2 min-w-0`}>
                  <button
                    type="button"
                    id="btn_back_from_indicator_edit"
                    aria-label="Kembali"
                    onClick={() => {
                      const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
                      if (active && typeof active.blur === 'function') active.blur();
                      flushSlTpPipsDrafts();
                      if (indicatorNeedsRescanRef.current) {
                        triggerDebouncedIndicatorRescan(true);
                      } else {
                        void vpsAutoTradeService.flushPendingSync();
                      }
                      setActivePicker(null);
                      setScreen('settings');
                    }}
                    className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4 text-[#121110] dark:text-[#f5f2eb]" />
                  </button>

                  <div className="min-w-0 text-left">
                    <span className="text-[8.5px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                      {meta.badge}
                    </span>
                    <h1 className="text-[11px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#121110] dark:text-[#f5f2eb] leading-tight truncate">
                      {meta.title}
                    </h1>
                  </div>
                </div>

                {/* Right Floating Capsule (Toggle + Reset) */}
                <div className={`${floatingFintechCapsule} pointer-events-auto relative h-[50px] shrink-0 p-[5px] flex items-center gap-0.5`}>
                  <button
                    type="button"
                    id="btn_toggle_indicator_edit_active"
                    onClick={() => toggleIndicatorEnabled(editingIndicator)}
                    className={`h-[38px] flex items-center gap-1 px-2.5 rounded-full text-[9.5px] font-bold uppercase font-mono-num border transition-colors cursor-pointer active:scale-95 ${
                      isCurrentActive
                        ? BTN_ACTIVE_FINTECH
                        : 'fintech-pill-inactive'
                    }`}
                  >
                    {isCurrentActive && <Check className="w-3 h-3 stroke-[1]" />}
                    <span>{isCurrentActive ? 'AKTIF' : 'NONAKTIF'}</span>
                  </button>

                  <button
                    type="button"
                    id="btn_reset_signal_indicator_edit"
                    onClick={() => {
                      if (slTpCommitTimerRef.current !== null) {
                        clearTimeout(slTpCommitTimerRef.current);
                        slTpCommitTimerRef.current = null;
                      }
                      focusedFieldRef.current = {
                        sl: false,
                        tp1: false,
                        tp2: false,
                        tp3: false,
                        bePct: false,
                        beTrigPips: false,
                        beOffset: false,
                      };
                      setIsResettingIndicator(true);
                      setTimeout(() => setIsResettingIndicator(false), 450);
                      autoSignalService.resetIndicatorConfig(editingIndicator);
                      autoSignalService.reconcileIndicatorSymbolsForTradingMode(
                        effectiveTradingMode,
                        accountSymbols
                      );
                      triggerDebouncedIndicatorRescan(true);
                    }}
                    title={`Reset pengaturan ${meta.shortTitle} ke default`}
                    className="w-[38px] h-[38px] rounded-full flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer active:scale-95"
                  >
                    <RotateCcw
                      className={`w-4 h-4 transition-transform duration-500 ease-out ${
                        isResettingIndicator ? 'rotate-[-360deg]' : ''
                      }`}
                    />
                  </button>
                </div>
              </div>
            </header>
          );
        })()
      ) : screen === 'stop_grid_edit' ? (
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none max-w-3xl lg:max-w-5xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
            {/* Left Floating Capsule */}
            <div className={`${floatingFintechCapsule} pointer-events-auto relative h-[46px] sm:h-[50px] pl-1.5 pr-3 sm:pr-4 py-[5px] flex items-center gap-2 sm:gap-2.5 min-w-0`}>
              <button
                type="button"
                id="btn_back_from_stop_grid_edit"
                aria-label="Kembali"
                onClick={() => {
                  setActivePicker(null);
                  setScreen('settings');
                }}
                className="w-[34px] h-[34px] sm:w-[38px] sm:h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
              >
                <ChevronLeft className="w-4 h-4 text-[#121110] dark:text-[#f5f2eb]" />
              </button>
              <div className="min-w-0 text-left">
                <span className="text-[8.5px] sm:text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#059669] dark:text-[#34d399] block leading-none mb-0.5 whitespace-nowrap">
                  PENDING STOP GRID
                </span>
                <h1 className="text-[11px] sm:text-[13.5px] font-black font-sans tracking-tight uppercase text-[#121110] dark:text-[#f5f2eb] leading-tight whitespace-nowrap">
                  BREAKOUT STOP GRID
                </h1>
              </div>
            </div>

            {/* Right Floating Capsule (Toggle + Reset) */}
            <div className={`${floatingFintechCapsule} pointer-events-auto relative h-[46px] sm:h-[50px] shrink-0 p-[5px] flex items-center gap-0.5`}>
              <button
                type="button"
                id="btn_toggle_stop_grid_edit_active"
                onClick={() =>
                  stopGridBotService.updateConfig({ enabled: !stopGridSnapshot.config.enabled })
                }
                className={`h-[34px] sm:h-[38px] flex items-center gap-1 px-2 sm:px-2.5 rounded-full text-[9px] sm:text-[9.5px] font-bold uppercase font-mono-num border whitespace-nowrap transition-colors cursor-pointer active:scale-95 ${
                  stopGridSnapshot.config.enabled
                    ? BTN_ACTIVE_FINTECH
                    : 'fintech-pill-inactive'
                }`}
              >
                {stopGridSnapshot.config.enabled && <Check className="w-3 h-3 stroke-[1] shrink-0" />}
                <span>{stopGridSnapshot.config.enabled ? 'AKTIF' : 'OFF'}</span>
              </button>

              <button
                type="button"
                id="btn_reset_stop_grid_edit"
                onClick={() => stopGridBotService.resetConfig()}
                title="Reset Breakout Stop Grid ke default"
                className="w-[34px] h-[34px] sm:w-[38px] sm:h-[38px] rounded-full flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer active:scale-95 shrink-0"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            </div>
          </div>
        </header>
      ) : screen === 'bot_settings' ? (
        <header className="relative z-30 shrink-0 px-3 sm:px-5 pt-[max(10px,env(safe-area-inset-top,10px))] pb-1 select-none">
          <div className="max-w-3xl lg:max-w-5xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
            {/* Left Floating Capsule */}
            <div className={`${floatingFintechCapsule} relative h-[50px] pl-1.5 pr-4 py-[5px] flex items-center gap-2.5 min-w-0`}>
              <button
                type="button"
                id="btn_back_from_bot_settings"
                aria-label="Kembali"
                onClick={() => setScreen(returnScreen)}
                className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
              >
                <ChevronLeft className="w-4 h-4 text-[#121110] dark:text-[#f5f2eb]" />
              </button>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                  AUTO-TRADE &amp; VPS
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#121110] dark:text-[#f5f2eb] leading-tight truncate">
                  PENGATURAN BOT
                </h1>
              </div>
            </div>
          </div>

          {/* Underline Tabs Bar: Pengaturan | my.vpshosting.id */}
          <div
            role="tablist"
            aria-label="Navigasi Pengaturan Bot"
            className="max-w-3xl lg:max-w-5xl mx-auto mt-2 flex items-center border-b border-[#ded6c5] dark:border-[#302b26]"
          >
            <button
              type="button"
              id="tab_bot_settings_main"
              role="tab"
              aria-selected={true}
              className="relative flex-1 py-2.5 px-2 text-xs font-bold whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center gap-1.5 text-[#ea580c] dark:text-[#fb923c]"
            >
              <Settings className="w-3.5 h-3.5 shrink-0 text-current" />
              <span className="font-sans font-bold">Pengaturan</span>
              <span className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
            </button>

            <a
              id="tab_bot_vpshosting_portal"
              href="https://my.vpshosting.id"
              target="_blank"
              rel="noopener noreferrer"
              className="relative flex-1 py-2.5 px-2 text-xs font-bold whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center gap-1.5 text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb]"
              title="Buka Portal my.vpshosting.id"
            >
              <Server className="w-3.5 h-3.5 shrink-0 text-current" />
              <span className="font-sans font-bold">my.vpshosting.id</span>
              <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
            </a>
          </div>
        </header>
      ) : screen === 'vps_settings' ? (
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none max-w-3xl lg:max-w-5xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
            {/* Left Floating Capsule */}
            <div className={`${floatingFintechCapsule} pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] flex items-center gap-2.5 min-w-0`}>
              <button
                type="button"
                id="btn_back_from_vps_settings"
                aria-label="Kembali ke Pengaturan Bot"
                onClick={() => setScreen('bot_settings')}
                className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
              >
                <ChevronLeft className="w-4 h-4 text-[#121110] dark:text-[#f5f2eb]" />
              </button>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                  AUTO-TRADE 24/7
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#121110] dark:text-[#f5f2eb] leading-tight truncate">
                  {isVpsConnected ? 'KELOLA SERVER VPS' : 'HUBUNGKAN SERVER VPS'}
                </h1>
              </div>
            </div>

            {isVpsConnected && (
              <button
                type="button"
                id="btn_refresh_vps_status"
                disabled={vpsSnapshot.isSyncing}
                onClick={() => void vpsAutoTradeService.refreshStatus(true)}
                aria-label="Segarkan Status VPS"
                className={`${floatingFintechCapsule} pointer-events-auto relative w-[50px] h-[50px] flex items-center justify-center cursor-pointer text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c] disabled:opacity-80 active:scale-95 transition-colors shrink-0 ${vpsSnapshot.isSyncing ? 'mfx-btn-skeleton !opacity-95' : ''}`}
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>
      ) : screen === 'mt_settings' ? (
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none max-w-3xl lg:max-w-5xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
            {/* Left Floating Capsule */}
            <div className={`${floatingFintechCapsule} pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] flex items-center gap-2.5 min-w-0`}>
              <button
                type="button"
                id="btn_back_from_mt_settings"
                aria-label="Kembali"
                onClick={() => setScreen(mtReturnScreen)}
                className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
              >
                <ChevronLeft className="w-4 h-4 text-[#121110] dark:text-[#f5f2eb]" />
              </button>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                  AKUN TRADER LIVE
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#121110] dark:text-[#f5f2eb] leading-tight truncate">
                  {isMtConnected ? 'KELOLA METATRADER' : 'HUBUNGKAN METATRADER'}
                </h1>
              </div>
            </div>
          </div>
        </header>
      ) : (
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-5 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none max-w-3xl lg:max-w-5xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
            {/* Left Floating Capsule */}
            <div className={`${floatingFintechCapsule} pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] flex items-center gap-2.5 min-w-0`}>
              <button
                type="button"
                id="btn_back_from_signal_settings"
                aria-label="Kembali"
                onClick={() => {
                  const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
                  if (active && typeof active.blur === 'function') active.blur();
                  flushSlTpPipsDrafts();
                  if (indicatorNeedsRescanRef.current) {
                    triggerDebouncedIndicatorRescan(true);
                  } else {
                    void vpsAutoTradeService.flushPendingSync();
                  }
                  setActivePicker(null);
                  setScreen(returnScreen);
                }}
                className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
              >
                <ChevronLeft className="w-4 h-4 text-[#121110] dark:text-[#f5f2eb]" />
              </button>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                  ROBOT TRADING
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#121110] dark:text-[#f5f2eb] leading-tight truncate">
                  STRATEGI ROBOT
                </h1>
              </div>
            </div>

            {(activeFilterCount > 0 || isCustomIndicatorConfig) && (
              <button
                type="button"
                onClick={() => {
                  resetAllSettings();
                }}
                className={`${floatingFintechCapsule} pointer-events-auto relative h-[50px] px-4 flex items-center justify-center text-[11px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer active:scale-95 transition-colors shrink-0`}
              >
                Reset
              </button>
            )}
          </div>
        </header>
      )}

      {/* Scrollable Body */}
      <div
        ref={scrollContainerRef}
        onScroll={handleBodyScroll}
        className={`flex-1 min-h-0 overflow-y-auto overflow-x-clip px-3 sm:px-5 pb-4 ${
          screen === 'bot_settings'
            ? 'pt-3.5'
            : 'pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))]'
        }`}
      >
        <div
          className={`max-w-3xl lg:max-w-5xl mx-auto flex flex-col gap-3.5 ${
            screen === 'main' || screen === 'history' || screen === 'stop_grid_edit' ? 'pb-36' : 'pb-28'
          }`}
        >
          {screen === 'indicator_edit' ? (
            renderIndicatorEditPage()
          ) : screen === 'stop_grid_edit' ? (
            <StopGridStrategyDetailPage
              config={stopGridSnapshot.config}
              symbol={stopGridSymbol}
              brokerSymbols={brokerRawSymbols}
              mtSession={mtSession}
              pendingOrders={stopGridPendingOrders}
              openTrades={stopGridOpenTrades}
              closedTrades={stopGridClosedTrades}
              stats={stopGridStats}
              isDeploying={stopGridSnapshot.isDeploying}
              lastActionNote={stopGridSnapshot.lastActionNote}
              onOpenSymbolPicker={() => {
                setSymbolPickerTarget('stop_grid');
                setActivePicker('symbol');
              }}
              onSaveAndBack={() => {
                setActivePicker(null);
                setScreen('settings');
              }}
            />
          ) : screen === 'vps_settings' ? (
            <VpsSettingsPage
              onOpenMetaTraderConnect={() => openMetaTraderSettingsPage('vps_settings')}
            />
          ) : screen === 'mt_settings' ? (
            <MetaTraderSettingsPage
              onConnected={() => {
                journalService.setTradingMode('metatrader');
                setScreen(mtReturnScreen);
              }}
            />
          ) : screen === 'bot_settings' ? (
            renderBotSettingsPage()
          ) : screen === 'settings' ? (
            renderSettingsPage()
          ) : screen === 'history_settings' ? (
            <>
              <SignalHistoryPeriodBar
                periodMode={historyPeriodMode}
                onChangePeriodMode={setHistoryPeriodMode}
                customStartDate={historyCustomStartDate}
                customEndDate={historyCustomEndDate}
                onChangeCustomStartDate={setHistoryCustomStartDate}
                onChangeCustomEndDate={setHistoryCustomEndDate}
                onApplyPresetDays={(days) => {
                  const end = new Date();
                  const start = new Date();
                  start.setDate(end.getDate() - Math.max(0, days - 1));
                  const toIso = (dt: Date) =>
                    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
                  setHistoryPeriodMode('custom');
                  setHistoryCustomStartDate(toIso(start));
                  setHistoryCustomEndDate(toIso(end));
                }}
                periodCounts={historyPeriodCounts}
              />

              <DataSamplingInfoCard
                coverage={historyCandleCoverage}
                symbolIds={historyTargetSymbolIds}
                symbolLabelsById={historySymbolLabelsById}
                periodBoundsSec={historyPeriodBoundsSec}
                periodMode={historyPeriodMode}
                isScanning={isTargetSignalsLoading}
                isLoadingCoverage={isLoadingHistoryCoverage}
                completedTfCount={periodCoverageSnap?.completedCount ?? 0}
                totalTfCount={periodCoverageSnap?.totalCount ?? historyTargetSymbolIds.length * 9}
                activeLoadLabel={periodCoverageSnap?.activeLabel ?? ''}
                exhaustedKeys={periodCoverageSnap?.exhaustedKeys ?? []}
                errorKeys={periodCoverageSnap?.errorKeys ?? []}
                defaultExpanded
                lastScanCompletedAtMs={snapshot.lastScanCompletedAtMs}
                onRefreshScan={() => {
                  periodCoverageForceRef.current = true;
                  setPeriodCoverageRefreshTick((t) => t + 1);
                  void handleManualScan();
                }}
              />
            </>
          ) : screen === 'main' ? (
            <>
              {/* Hero Live Signal Card */}
              {heroSignal && heroLiveData ? (() => {
                const heroMtMatch = getSignalBotOrderMatch(heroSignal);
                return (
                <div className="relative">
                <section
                  aria-label="Robot Live"
                  onClick={() => {
                    setActionChoiceSignalId(null);
                    setHeroActionMode((prev) => (prev === 'idle' ? 'choices' : 'idle'));
                  }}
                  className={`relative fintech-card hover:border-[#b8ae99] dark:hover:border-[#4a4238] rounded-2xl overflow-hidden cursor-pointer transition-colors ${
                    heroMtMatch ? 'fintech-card-mt-notch' : ''
                  }`}
                >
                  {/* Top gradient accent bar */}
                  <div
                    className={`h-[2px] w-full ${
                      heroSignal.side === 'BUY'
                        ? 'bg-gradient-to-r from-[#089981]/20 via-[#089981] to-[#089981]/20'
                        : 'bg-gradient-to-r from-[#e11d48]/20 via-[#e11d48] to-[#e11d48]/20'
                    }`}
                  />

                  {/* Large Transparent Directional Watermark Arrow + Side Wind Slipstream Particles */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none select-none absolute right-5 sm:right-9 top-11 bottom-2 w-[96px] sm:w-[116px] flex items-center justify-center z-0"
                  >
                    {/* Aerodynamic Wind Slipstream Particles Along Arrow Flanks */}
                    <svg
                      viewBox="0 0 100 130"
                      className="absolute inset-0 w-full h-full overflow-visible"
                      preserveAspectRatio="xMidYMid meet"
                    >
                      <defs>
                        <linearGradient
                          id={heroSignal.side === 'BUY' ? 'signalWindGradBuy' : 'signalWindGradSell'}
                          x1="0"
                          y1="0"
                          x2="0"
                          y2="1"
                        >
                          <stop
                            offset="0%"
                            stopColor={heroSignal.side === 'BUY' ? '#089981' : '#e11d48'}
                            stopOpacity="0"
                          />
                          <stop
                            offset="32%"
                            stopColor={heroSignal.side === 'BUY' ? '#089981' : '#e11d48'}
                            stopOpacity="0.62"
                          />
                          <stop
                            offset="74%"
                            stopColor={heroSignal.side === 'BUY' ? '#10b981' : '#f43f5e'}
                            stopOpacity="0.40"
                          />
                          <stop
                            offset="100%"
                            stopColor={heroSignal.side === 'BUY' ? '#089981' : '#e11d48'}
                            stopOpacity="0"
                          />
                        </linearGradient>
                      </defs>
                      {(() => {
                        const windClass =
                          heroSignal.side === 'BUY' ? 'signal-wind-down' : 'signal-wind-up';
                        const windFill =
                          heroSignal.side === 'BUY'
                            ? 'url(#signalWindGradBuy)'
                            : 'url(#signalWindGradSell)';
                        const particleColor = heroSignal.side === 'BUY' ? '#089981' : '#e11d48';
                        return (
                          <>
                            {/* Left flank wind streaks */}
                            <rect
                              x="1"
                              y="18"
                              width="3.2"
                              height="38"
                              rx="1.6"
                              fill={windFill}
                              className={windClass}
                              style={{ animationDuration: '1.35s', animationDelay: '0s' }}
                            />
                            <rect
                              x="10.5"
                              y="34"
                              width="2.6"
                              height="30"
                              rx="1.3"
                              fill={windFill}
                              className={windClass}
                              style={{ animationDuration: '1.6s', animationDelay: '-0.55s' }}
                            />
                            <rect
                              x="20"
                              y="44"
                              width="3.0"
                              height="34"
                              rx="1.5"
                              fill={windFill}
                              className={windClass}
                              style={{ animationDuration: '1.25s', animationDelay: '-0.95s' }}
                            />
                            <circle
                              cx="6.5"
                              cy="56"
                              r="2.1"
                              fill={particleColor}
                              fillOpacity="0.48"
                              className={windClass}
                              style={{ animationDuration: '1.45s', animationDelay: '-0.3s' }}
                            />
                            <circle
                              cx="16.5"
                              cy="28"
                              r="1.8"
                              fill={particleColor}
                              fillOpacity="0.42"
                              className={windClass}
                              style={{ animationDuration: '1.65s', animationDelay: '-1.1s' }}
                            />

                            {/* Right flank wind streaks */}
                            <rect
                              x="76.5"
                              y="40"
                              width="3.0"
                              height="34"
                              rx="1.5"
                              fill={windFill}
                              className={windClass}
                              style={{ animationDuration: '1.3s', animationDelay: '-0.25s' }}
                            />
                            <rect
                              x="86.5"
                              y="28"
                              width="2.6"
                              height="30"
                              rx="1.3"
                              fill={windFill}
                              className={windClass}
                              style={{ animationDuration: '1.6s', animationDelay: '-0.85s' }}
                            />
                            <rect
                              x="95.5"
                              y="18"
                              width="3.2"
                              height="38"
                              rx="1.6"
                              fill={windFill}
                              className={windClass}
                              style={{ animationDuration: '1.4s', animationDelay: '-0.48s' }}
                            />
                            <circle
                              cx="82"
                              cy="30"
                              r="1.9"
                              fill={particleColor}
                              fillOpacity="0.44"
                              className={windClass}
                              style={{ animationDuration: '1.5s', animationDelay: '-0.72s' }}
                            />
                            <circle
                              cx="92.5"
                              cy="56"
                              r="2.1"
                              fill={particleColor}
                              fillOpacity="0.48"
                              className={windClass}
                              style={{ animationDuration: '1.35s', animationDelay: '-0.12s' }}
                            />
                          </>
                        );
                      })()}
                    </svg>

                    {heroSignal.side === 'BUY' ? (
                      <svg
                        viewBox="0 0 100 130"
                        className="relative w-full h-full signal-arrow-bob-up"
                        preserveAspectRatio="xMidYMid meet"
                      >
                        <defs>
                          <linearGradient id="signalHeroArrowUp" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#089981" stopOpacity="0.25" />
                            <stop offset="55%" stopColor="#089981" stopOpacity="0.14" />
                            <stop offset="100%" stopColor="#089981" stopOpacity="0.02" />
                          </linearGradient>
                        </defs>
                        <path
                          d="M50 2 L98 54 L67 54 L67 128 L33 128 L33 54 L2 54 Z"
                          fill="url(#signalHeroArrowUp)"
                        />
                      </svg>
                    ) : (
                      <svg
                        viewBox="0 0 100 130"
                        className="relative w-full h-full signal-arrow-bob-down"
                        preserveAspectRatio="xMidYMid meet"
                      >
                        <defs>
                          <linearGradient id="signalHeroArrowDown" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#e11d48" stopOpacity="0.02" />
                            <stop offset="45%" stopColor="#e11d48" stopOpacity="0.14" />
                            <stop offset="100%" stopColor="#e11d48" stopOpacity="0.25" />
                          </linearGradient>
                        </defs>
                        <path
                          d="M33 2 L67 2 L67 76 L98 76 L50 128 L2 76 L33 76 Z"
                          fill="url(#signalHeroArrowDown)"
                        />
                      </svg>
                    )}
                  </div>

                  <div className="relative z-10 p-3.5 sm:p-4">
                    {/* Row 1: SINYAL LIVE (never truncated) + BUY/SELL + Live Pips */}
                    <div className={`flex items-center justify-between gap-2 ${heroMtMatch ? 'pl-5' : ''}`}>
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                            heroSignal.status === 'RUNNING'
                              ? 'bg-[#e11d48]'
                              : heroSignal.status === 'PENDING'
                                ? 'bg-[#ea580c]'
                                : heroSignal.status === 'SL'
                                  ? 'bg-[#e11d48]'
                                  : 'bg-[#089981]'
                          }`}
                        />
                        <span
                          className={`text-[11px] font-mono-num font-extrabold tracking-[0.08em] uppercase whitespace-nowrap ${
                            heroSignal.status === 'RUNNING'
                              ? 'text-[#be123c] dark:text-[#fb7185]'
                              : heroSignal.status === 'PENDING'
                                ? 'text-[#ea580c] dark:text-[#fb923c]'
                                : 'text-[#544d42] dark:text-[#a69e91]'
                          }`}
                        >
                          {heroSignal.status === 'RUNNING'
                            ? 'ROBOT LIVE'
                            : heroSignal.status === 'PENDING'
                              ? 'MENUNGGU ENTRY'
                              : `TERBARU · ${heroSignal.status}`}
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`px-2.5 py-0.5 rounded-lg text-[11px] font-mono-num font-extrabold uppercase ${
                            heroSignal.side === 'BUY'
                              ? 'fintech-badge-green'
                              : 'fintech-badge-red'
                          }`}
                        >
                          {heroSignal.side}
                        </span>

                        <span
                          className={`px-2.5 py-0.5 rounded-lg text-[11px] font-mono-num font-extrabold uppercase tabular-nums ${
                            heroLiveData.displayPips >= 0
                              ? 'fintech-badge-green'
                              : 'fintech-badge-red'
                          }`}
                        >
                          {formatSignedPips(heroLiveData.displayPips, 1)} PIPS
                        </span>
                      </div>
                    </div>

                    {/* Row 2: Big Symbol + subtle TF/TP/BE meta + Indicator Badges */}
                    <div className="mt-2.5 flex items-baseline flex-wrap gap-1.5">
                      <span className="text-[26px] sm:text-[28px] font-mono-num font-black tracking-tight text-[#121110] dark:text-[#f5f2eb] leading-none">
                        {heroSignal.symbolCode}
                      </span>
                      <span className="text-[11px] font-mono-num font-bold text-[#716d66] dark:text-[#a69e91]">
                        {heroSignal.timeframeLabel}
                        {heroSignal.beEnabled
                          ? ` · ${heroLiveData.effectiveBeTriggered ? 'BE AKTIF' : `BE ${heroSignal.beTriggerRuleLabel || 'Auto'}`}`
                          : ''}
                      </span>
                      {getSignalIndicatorBadges(heroSignal).map((indKey) => (
                        <span
                          key={indKey}
                          title={INDICATOR_LABELS[indKey]}
                          className="self-center px-1.5 py-[1px] rounded-[5px] bg-[#efe9dc] dark:bg-[#201d19] border border-[#d6ccb8] dark:border-[#312c26] text-[#544d42] dark:text-[#d6cfc4] text-[9px] font-mono-num font-bold uppercase tracking-wider leading-tight shrink-0"
                        >
                          {INDICATOR_SHORT_BADGES[indKey]}
                        </span>
                      ))}
                    </div>

                    {/* Row 3: Live Price */}
                    <div
                      className={`mt-1.5 text-[11.5px] font-mono-num font-bold tracking-[0.04em] tabular-nums ${
                        heroSignal.side === 'BUY'
                          ? 'text-[#047857] dark:text-[#34d399]'
                          : 'text-[#be123c] dark:text-[#fb7185]'
                      }`}
                    >
                      HARGA LIVE: {formatIndoNumber(heroLiveData.livePrice, heroLiveData.effectiveDecimals)}
                    </div>

                    <div className="border-t border-[#e5decb] dark:border-[#2a2520] my-3" />

                    {/* Row 4: ENTRY | TP 1 | SL */}
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#716d66] dark:text-[#a69e91]">
                          ENTRY
                        </div>
                        <div className="text-[15.5px] sm:text-[17px] font-mono-num font-extrabold tabular-nums text-[#121110] dark:text-[#f5f2eb] mt-0.5">
                          {formatIndoNumber(heroLiveData.effectiveEntryPrice, heroLiveData.effectiveDecimals)}
                        </div>
                        <div className="text-[10.5px] font-mono-num text-[#716d66] dark:text-[#a69e91] mt-0.5">
                          Harga Masuk
                        </div>
                      </div>

                      <div className="text-center">
                        <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#716d66] dark:text-[#a69e91]">
                          {heroLiveData.primaryTpLabel}
                        </div>
                        <div
                          className={`text-[15.5px] sm:text-[17px] font-mono-num font-extrabold tabular-nums mt-0.5 ${
                            heroLiveData.primaryTpActive
                              ? 'text-[#059669] dark:text-[#34d399]'
                              : 'text-[#716d66] dark:text-[#a69e91]'
                          }`}
                        >
                          {heroLiveData.primaryTpActive
                            ? formatIndoNumber(heroLiveData.primaryTpPrice, heroLiveData.effectiveDecimals)
                            : 'OFF'}
                        </div>
                        <div
                          className={`text-[10.5px] font-mono-num font-semibold mt-0.5 ${
                            heroLiveData.primaryTpActive
                              ? 'text-[#059669] dark:text-[#34d399]'
                              : 'text-[#716d66] dark:text-[#a69e91]'
                          }`}
                        >
                          {heroLiveData.primaryTpActive
                            ? `+${formatIndoNumber(heroLiveData.tp1Pips, 1)} pips`
                            : 'Nonaktif'}
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#716d66] dark:text-[#a69e91]">
                          {heroLiveData.effectiveBeTriggered && typeof heroLiveData.effectiveBeLockPrice === 'number'
                            ? 'SL (BE)'
                            : 'SL'}
                        </div>
                        <div
                          className={`text-[15.5px] sm:text-[17px] font-mono-num font-extrabold tabular-nums mt-0.5 ${
                            heroLiveData.effectiveBeTriggered && typeof heroLiveData.effectiveBeLockPrice === 'number'
                              ? 'text-[#059669] dark:text-[#34d399]'
                              : heroLiveData.slEnabled
                                ? 'text-[#e11d48] dark:text-[#fb7185]'
                                : 'text-[#716d66] dark:text-[#a69e91]'
                          }`}
                        >
                          {heroLiveData.effectiveBeTriggered && typeof heroLiveData.effectiveBeLockPrice === 'number'
                            ? formatIndoNumber(heroLiveData.effectiveBeLockPrice, heroLiveData.effectiveDecimals)
                            : heroLiveData.slEnabled
                              ? formatIndoNumber(heroLiveData.effectiveSlPrice, heroLiveData.effectiveDecimals)
                              : 'OFF'}
                        </div>
                        <div
                          className={`text-[10.5px] font-mono-num font-semibold mt-0.5 ${
                            heroLiveData.effectiveBeTriggered && typeof heroLiveData.effectiveBeLockPrice === 'number'
                              ? 'text-[#059669] dark:text-[#34d399]'
                              : heroLiveData.slEnabled
                                ? 'text-[#e11d48] dark:text-[#fb7185]'
                                : 'text-[#716d66] dark:text-[#a69e91]'
                          }`}
                        >
                          {heroLiveData.effectiveBeTriggered && typeof heroLiveData.effectiveBeLockPrice === 'number'
                            ? (heroLiveData.effectiveBeOffsetPips ?? 0) > 0
                              ? `+${formatIndoNumber(heroLiveData.effectiveBeOffsetPips ?? 0, 1)}p Lock`
                              : 'BE Entry'
                            : heroLiveData.slEnabled
                              ? `-${formatIndoNumber(heroLiveData.slPips, 1)} pips`
                              : 'Nonaktif'}
                        </div>
                      </div>
                    </div>

                    {heroActionMode === 'detail' &&
                      renderSignalDetailDrawer(heroSignal, () => setHeroActionMode('idle'))}
                  </div>

                  {heroActionMode === 'choices' && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute inset-0 z-20 p-3.5 sm:p-4 bg-[#faf7ef]/95 dark:bg-[#171512]/95 backdrop-blur-md flex flex-col justify-between gap-3"
                    >
                      <div className={`flex items-center justify-between gap-2 ${heroMtMatch ? 'pl-5' : ''}`}>
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10.5px] font-mono-num font-extrabold uppercase shrink-0 ${
                              heroSignal.side === 'BUY'
                                ? 'fintech-badge-green'
                                : 'fintech-badge-red'
                            }`}
                          >
                            {heroSignal.side}
                          </span>
                          <span className="text-[14px] font-mono-num font-black text-[#121110] dark:text-[#f5f2eb] truncate">
                            {heroSignal.symbolCode}
                          </span>
                          <span className="text-[11px] font-mono-num font-bold text-[#716d66] dark:text-[#a69e91] shrink-0">
                            {heroSignal.timeframeLabel}
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label="Tutup Pilihan"
                          onClick={() => setHeroActionMode('idle')}
                          className="w-7 h-7 rounded-lg fintech-pill-inactive flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb] cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-col items-center justify-center gap-1 text-center">
                        <span className="text-[10.5px] font-mono-num font-bold uppercase tracking-[0.12em] text-[#716d66] dark:text-[#a69e91]">
                          Pilih Aksi Robot
                        </span>
                        <span className="text-[12px] font-mono-num font-extrabold tabular-nums text-[#121110] dark:text-[#f5f2eb]">
                          Entry {formatIndoNumber(heroLiveData.effectiveEntryPrice, heroLiveData.effectiveDecimals)}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setHeroActionMode('idle');
                            onOpenSignalOnChart(heroSignal);
                          }}
                          className={`h-10 rounded-xl ${BTN_PRIMARY_FINTECH} flex items-center justify-center gap-1.5 text-[12px] font-mono-num font-extrabold cursor-pointer transition-all active:scale-[0.98]`}
                        >
                          <BarChart2 className="w-4 h-4 shrink-0" />
                          <span>Lihat Chart</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setHeroActionMode('detail')}
                          className="h-10 rounded-xl fintech-pill-inactive flex items-center justify-center gap-1.5 text-[12px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] cursor-pointer transition-all active:scale-[0.98]"
                        >
                          <FileText className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                          <span>Detail</span>
                        </button>
                      </div>
                    </div>
                  )}
                </section>
                {renderMetaTraderCornerNotchOverlay(heroMtMatch)}
                </div>
                );
              })() : (
                <section
                  aria-label="Robot Mencari"
                  onClick={() => {
                    if (!snapshot.isScanning && activeIndicatorCount > 0) {
                      void handleManualScan();
                    }
                  }}
                  className="relative fintech-card hover:border-[#b8ae99] dark:hover:border-[#4a4238] rounded-2xl overflow-hidden cursor-pointer transition-colors"
                >
                  {/* Top gradient accent bar */}
                  <div className="h-[2px] w-full bg-gradient-to-r from-[#ea580c]/20 via-[#ea580c] to-[#ea580c]/20" />

                  {/* Large Transparent Rotating Loading Arrow Watermark */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none select-none absolute right-5 sm:right-9 top-11 bottom-2 w-[96px] sm:w-[116px] flex items-center justify-center z-0"
                  >
                    <svg
                      viewBox="0 0 120 120"
                      className={`w-[92px] h-[92px] sm:w-[110px] sm:h-[110px] overflow-visible ${
                        activeStrategyCount > 0
                          ? 'signal-loading-arrow-spin'
                          : 'opacity-45'
                      }`}
                      preserveAspectRatio="xMidYMid meet"
                    >
                      <defs>
                        <linearGradient
                          id="signalHeroLoadingArrowGrad"
                          x1="28"
                          y1="92"
                          x2="96"
                          y2="82"
                          gradientUnits="userSpaceOnUse"
                        >
                          <stop offset="0%" stopColor="#ea580c" stopOpacity="0.03" />
                          <stop offset="48%" stopColor="#ea580c" stopOpacity="0.16" />
                          <stop offset="100%" stopColor="#ea580c" stopOpacity="0.30" />
                        </linearGradient>
                      </defs>
                      <circle
                        cx="60"
                        cy="60"
                        r="53"
                        fill="none"
                        stroke="#ea580c"
                        strokeOpacity="0.10"
                        strokeWidth="1"
                        strokeDasharray="5 7"
                      />
                      <path
                        d="M 40.2 79.8 L 28.9 91.1 A 44 44 0 1 1 99.88 78.60 L 109.5 83.2 L 76.5 92.5 L 75.5 67.2 L 85.38 71.83 A 28 28 0 1 0 40.2 79.8 Z"
                        fill="url(#signalHeroLoadingArrowGrad)"
                      />
                    </svg>
                  </div>

                  {(() => {
                    const enabledIndKeys = SIGNAL_INDICATOR_ORDER.filter(
                      (k) => snapshot.indicatorConfig[k]?.enabled
                    );
                    const isSgOnly = activeIndicatorCount === 0 && stopGridSnapshot.config.enabled;
                    const sgCfg = stopGridSnapshot.config;
                    const sgDirText =
                      sgCfg.directionMode === 'straddle'
                        ? 'Dua Arah'
                        : sgCfg.directionMode === 'sell_only'
                          ? 'Sell Stop'
                          : 'Buy Stop';
                    return (
                      <div className="relative z-10 p-3.5 sm:p-4">
                        {/* Row 1: MENCARI SINYAL / GRID AKTIF + Status Badge + Strategy Count Badge */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                activeStrategyCount === 0
                                  ? 'bg-[#716d66]'
                                  : isSgOnly
                                    ? 'bg-[#059669] animate-pulse'
                                    : 'bg-[#ea580c] animate-pulse'
                              }`}
                            />
                            <span
                              className={`text-[11px] font-mono-num font-extrabold tracking-[0.08em] uppercase whitespace-nowrap ${
                                activeStrategyCount === 0
                                  ? 'text-[#716d66] dark:text-[#a69e91]'
                                  : isSgOnly
                                    ? 'text-[#059669] dark:text-[#34d399]'
                                    : 'text-[#ea580c] dark:text-[#fb923c]'
                              }`}
                            >
                              {activeStrategyCount === 0
                                ? 'PEMINDAIAN NONAKTIF'
                                : isSgOnly
                                  ? 'BOT ORDER AKTIF'
                                  : snapshot.isScanning
                                    ? 'ROBOT MEMINDAI'
                                    : 'ROBOT MENCARI'}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`px-2.5 py-0.5 rounded-lg text-[11px] font-mono-num font-extrabold uppercase ${
                                activeStrategyCount === 0
                                  ? 'fintech-pill-inactive text-[#716d66] dark:text-[#a69e91]'
                                  : isSgOnly
                                    ? 'fintech-badge-green'
                                    : 'border border-[#ea580c]/30 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]'
                              }`}
                            >
                              {activeStrategyCount === 0
                                ? 'OFF'
                                : isSgOnly
                                  ? 'STOP GRID'
                                  : snapshot.isScanning
                                    ? 'SCANNING'
                                    : 'AUTO SCAN'}
                            </span>

                            <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-mono-num font-extrabold uppercase tabular-nums fintech-pill-inactive text-[#544d42] dark:text-[#d6cfc4]">
                              {activeStrategyCount} STR
                            </span>
                          </div>
                        </div>

                        {/* Row 2: Big Symbol + TF/Grid meta + Enabled Strategy Badges */}
                        <div className="mt-2.5 flex items-baseline flex-wrap gap-1.5">
                          <span className="text-[26px] sm:text-[28px] font-mono-num font-black tracking-tight text-[#121110] dark:text-[#f5f2eb] leading-none">
                            {isSgOnly
                              ? stopGridSymbol.code
                              : selectedTargetSymbols.length > 1
                                ? `${selectedTargetSymbols.length} PAIR`
                                : activeTargetSymbol.code}
                          </span>
                          <span className="text-[11px] font-mono-num font-bold text-[#716d66] dark:text-[#a69e91]">
                            {isSgOnly
                              ? `${sgDirText} · ${sgCfg.lotSize.toFixed(2)} lot × ${sgCfg.layerCount} · Step ${sgCfg.layerStepPips}p · SL ${sgCfg.initialSlPips}p · Trail ${sgCfg.trailingEnabled ? `${sgCfg.trailingDistancePips}p` : 'OFF'}`
                              : selectedTargetSymbols.length > 1
                                ? `${selectedTargetSymbols
                                    .slice(0, 2)
                                    .map((s) => s.code)
                                    .join(' · ')}${
                                    selectedTargetSymbols.length > 2
                                      ? ` +${selectedTargetSymbols.length - 2}`
                                      : ''
                                  }`
                                : `${botSignalSyncSummary.tfText} · ${botSignalSyncSummary.slTpText}`}
                          </span>
                          {enabledIndKeys.map((indKey) => (
                            <span
                              key={indKey}
                              title={INDICATOR_LABELS[indKey]}
                              className="self-center px-1.5 py-[1px] rounded-[5px] bg-[#efe9dc] dark:bg-[#201d19] border border-[#d6ccb8] dark:border-[#312c26] text-[#544d42] dark:text-[#d6cfc4] text-[9px] font-mono-num font-bold uppercase tracking-wider leading-tight shrink-0"
                            >
                              {INDICATOR_SHORT_BADGES[indKey]}
                            </span>
                          ))}
                          {stopGridSnapshot.config.enabled && (
                            <span className="self-center px-1.5 py-[1px] rounded-[5px] bg-[#059669]/12 border border-[#059669]/30 text-[#059669] dark:text-[#34d399] text-[9px] font-mono-num font-bold uppercase tracking-wider leading-tight shrink-0">
                              ORDER
                            </span>
                          )}
                        </div>

                        {/* Row 3: Live Price / Scanning Status */}
                        <div className="mt-1.5 text-[11.5px] font-mono-num font-bold tracking-[0.04em] tabular-nums text-[#c2410c] dark:text-[#fb923c]">
                          {activeStrategyCount === 0
                            ? 'AKTIFKAN MINIMAL 1 STRATEGI DI STRATEGI ROBOT'
                            : searchingLivePrice && searchingLivePrice > 0
                              ? `HARGA LIVE: ${formatIndoNumber(searchingLivePrice, isSgOnly ? stopGridSymbol.decimals : activeTargetSymbol.decimals)}`
                              : isSgOnly
                                ? `${stopGridOpenTrades.length} OPEN · ${stopGridPendingOrders.length} PENDING · MENUNGGU BREAKOUT`
                                : snapshot.isScanning
                                  ? 'MEMINDAI STRUKTUR & KONFLUENSI ZONA...'
                                  : 'MENUNGGU REAKSI ZONA & KONFIRMASI MOMENTUM'}
                        </div>

                        <div className="border-t border-[#e5decb] dark:border-[#2a2520] my-3" />

                        {/* Row 4: TARGET | STRATEGI | STATUS */}
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#716d66] dark:text-[#a69e91]">
                              TARGET
                            </div>
                            <div className="text-[15.5px] sm:text-[17px] font-mono-num font-extrabold tabular-nums text-[#121110] dark:text-[#f5f2eb] mt-0.5 truncate">
                              {isSgOnly
                                ? stopGridSymbol.code
                                : selectedTargetSymbols.length > 1
                                  ? `${selectedTargetSymbols.length} Pair`
                                  : activeTargetSymbol.code}
                            </div>
                            <div className="text-[10.5px] font-mono-num text-[#716d66] dark:text-[#a69e91] mt-0.5">
                              {isSgOnly ? sgDirText : 'BUY & SELL'}
                            </div>
                          </div>

                          <div className="text-center">
                            <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#716d66] dark:text-[#a69e91]">
                              STRATEGI
                            </div>
                            <div
                              className={`text-[15.5px] sm:text-[17px] font-mono-num font-extrabold tabular-nums mt-0.5 ${
                                activeStrategyCount > 0
                                  ? 'text-[#059669] dark:text-[#34d399]'
                                  : 'text-[#716d66] dark:text-[#a69e91]'
                              }`}
                            >
                              {activeStrategyCount > 0 ? `${activeStrategyCount} Aktif` : 'OFF'}
                            </div>
                            <div
                              className={`text-[10.5px] font-mono-num font-semibold mt-0.5 ${
                                activeStrategyCount > 0
                                  ? 'text-[#059669] dark:text-[#34d399]'
                                  : 'text-[#716d66] dark:text-[#a69e91]'
                              }`}
                            >
                              {activeIndicatorCount > 0 && stopGridSnapshot.config.enabled
                                ? 'SMC + Grid'
                                : activeIndicatorCount > 0
                                  ? 'Konfluensi SMC'
                                  : stopGridSnapshot.config.enabled
                                    ? 'Stop Grid'
                                    : 'Nonaktif'}
                            </div>
                          </div>

                          <div className="text-right">
                            <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#716d66] dark:text-[#a69e91]">
                              STATUS
                            </div>
                            <div
                              className={`text-[15.5px] sm:text-[17px] font-mono-num font-extrabold tabular-nums mt-0.5 ${
                                activeStrategyCount === 0
                                  ? 'text-[#716d66] dark:text-[#a69e91]'
                                  : isSgOnly
                                    ? 'text-[#059669] dark:text-[#34d399]'
                                    : 'text-[#ea580c] dark:text-[#fb923c]'
                              }`}
                            >
                              {activeStrategyCount === 0
                                ? 'JEDA'
                                : isSgOnly
                                  ? stopGridOpenTrades.length > 0
                                    ? `${stopGridOpenTrades.length} OPEN`
                                    : stopGridPendingOrders.length > 0
                                      ? `${stopGridPendingOrders.length} PEND`
                                      : 'SIAGA'
                                  : snapshot.isScanning
                                    ? 'SCAN...'
                                    : 'SIAGA'}
                            </div>
                            <div
                              className={`text-[10.5px] font-mono-num font-semibold mt-0.5 ${
                                activeStrategyCount === 0
                                  ? 'text-[#716d66] dark:text-[#a69e91]'
                                  : isSgOnly
                                    ? 'text-[#059669] dark:text-[#34d399]'
                                    : 'text-[#ea580c] dark:text-[#fb923c]'
                              }`}
                            >
                              {activeStrategyCount === 0
                                ? 'Butuh Strategi'
                                : isSgOnly
                                  ? stopGridOpenTrades.length > 0
                                    ? 'Trailing Aktif'
                                    : stopGridPendingOrders.length > 0
                                      ? 'Menunggu Trigger'
                                      : 'Breakout Order'
                                  : 'Cari Momentum'}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })()}
                </section>
              )}

              {/* ROBOT HARI INI Section Header */}
              <section aria-label="Robot Hari Ini" className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <h2 className="text-[11.5px] sm:text-[12px] font-extrabold tracking-tight uppercase text-[#121110] dark:text-[#f5f2eb] whitespace-nowrap">
                    ROBOT HARI INI
                  </h2>

                  <div className="flex items-center gap-2 shrink-0 whitespace-nowrap">
                    {orderedSignals.length === 0 && isTargetSignalsLoading ? (
                      <SkeletonLine className="h-3.5 w-20" accent />
                    ) : (
                      <span
                        className={`text-[11.5px] sm:text-[12px] font-mono-num font-bold tabular-nums ${
                          todayStats.netPips >= 0
                            ? 'text-[#059669] dark:text-[#34d399]'
                            : 'text-[#e11d48] dark:text-[#fb7185]'
                        }`}
                      >
                        {todayStats.total} ({formatSignedPips(todayStats.netPips, 0)} pips)
                      </span>
                    )}

                    <button
                      type="button"
                      id="btn_open_riwayat_rekap"
                      onClick={() => setScreen('history')}
                      className="inline-flex items-center gap-0.5 text-[11.5px] sm:text-[12px] font-bold text-[#047857] dark:text-[#34d399] hover:underline cursor-pointer"
                    >
                      <span>Lihat Semua</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {orderedSignals.length === 0 && isTargetSignalsLoading ? (
                  <SignalsCardListSkeleton count={3} />
                ) : orderedSignals.length === 0 ? (
                  <div className="fintech-card rounded-2xl p-5 text-center">
                    <p className="text-[12px] font-semibold text-[#544d42] dark:text-[#a69e91]">
                      Belum ada riwayat robot tercatat hari ini untuk{' '}
                      {selectedTargetSymbols.length > 1
                        ? selectedTargetSymbols.map((s) => s.code).join(', ')
                        : activeTargetSymbol.code}
                      .
                    </p>
                    <button
                      type="button"
                      onClick={() => setScreen('history')}
                      className="mt-2.5 inline-flex items-center gap-1 px-3.5 py-1.5 rounded-xl fintech-pill-inactive text-[11px] font-mono-num font-bold cursor-pointer"
                    >
                      <span>Buka Riwayat Lengkap</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      {visibleSignals.map((sig) => renderSignalCard(sig))}
                    </div>

                    {hasMoreSignals && (
                      <div ref={loadMoreSentinelRef} className="pt-1 flex justify-center">
                        <button
                          type="button"
                          id="btn_load_more_signals"
                          onClick={() => {
                            hasScrolledRef.current = true;
                            loadMoreBatch();
                          }}
                          className="w-full py-2.5 rounded-xl fintech-pill-inactive text-[11px] font-mono-num font-bold text-[#716d66] dark:text-[#a69e91] cursor-pointer transition-colors"
                        >
                          Scroll ke bawah untuk muat +5 ({orderedSignals.length - visibleSignals.length} tersisa)
                        </button>
                      </div>
                    )}
                  </>
                )}
              </section>
            </>
          ) : (
            <>
              {/* Harian / Mingguan / Custom Period Switcher */}
              <SignalHistoryPeriodBar
                periodMode={historyPeriodMode}
                onChangePeriodMode={setHistoryPeriodMode}
                customStartDate={historyCustomStartDate}
                customEndDate={historyCustomEndDate}
                onChangeCustomStartDate={setHistoryCustomStartDate}
                onChangeCustomEndDate={setHistoryCustomEndDate}
                onApplyPresetDays={(days) => {
                  const end = new Date();
                  const start = new Date();
                  start.setDate(end.getDate() - Math.max(0, days - 1));
                  const toIso = (dt: Date) =>
                    `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
                  setHistoryPeriodMode('custom');
                  setHistoryCustomStartDate(toIso(start));
                  setHistoryCustomEndDate(toIso(end));
                }}
                periodCounts={historyPeriodCounts}
              />

              {/* Interactive Growth Chart + Symmetrical Compact Pips / TP / SL / Win Rate */}
              <SignalGrowthChartCard
                signals={historyFilteredSignals}
                stats={historyStats}
                periodLabel={historyPeriodLabel}
                dateRangeText={historyDateRangeText}
                isScanning={isTargetSignalsLoading || isLoadingHistoryCoverage}
                outcomeFilter={historyOutcomeFilter}
                onChangeOutcomeFilter={setHistoryOutcomeFilter}
                onOpenSignalOnChart={onOpenSignalOnChart}
              />

              {/* RIWAYAT ROBOT List */}
              <section aria-label="Riwayat Robot" className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="text-[12px] font-extrabold tracking-tight uppercase text-[#121110] dark:text-[#f5f2eb] truncate">
                      RIWAYAT ROBOT
                    </h2>
                    {historyOutcomeFilter !== 'all' && (
                      <button
                        type="button"
                        onClick={() => setHistoryOutcomeFilter('all')}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md fintech-pill-inactive text-[10px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] cursor-pointer shrink-0"
                      >
                        <span>{historyOutcomeFilter === 'profit' ? 'Filter: TP' : 'Filter: SL'}</span>
                        <X className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                  {orderedSignals.length === 0 && isTargetSignalsLoading ? (
                    <SkeletonLine className="h-3.5 w-16 shrink-0" />
                  ) : (
                    <span className="text-[12px] font-mono-num text-[#716d66] dark:text-[#a69e91] tabular-nums shrink-0">
                      {orderedSignals.length} robot
                    </span>
                  )}
                </div>

                {orderedSignals.length === 0 && isTargetSignalsLoading ? (
                  <SignalsCardListSkeleton count={3} />
                ) : orderedSignals.length === 0 ? (
                  <div className="fintech-card rounded-2xl py-6 px-6 text-center">
                    <p className="text-[12.5px] font-bold">
                      {!isMtConnected
                        ? 'Belum ada akun MetaTrader terhubung.'
                        : 'Belum ada order robot yang berhasil dieksekusi di MetaTrader untuk periode ini.'}
                    </p>
                    <p className="text-[11px] font-sans text-[#716d66] dark:text-[#a69e91] mt-1">
                      Riwayat &amp; hasil pips hanya menampilkan order yang benar-benar berhasil tereksekusi di MetaTrader.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                      {visibleSignals.map((sig) => renderSignalCard(sig))}
                    </div>

                    {hasMoreSignals && (
                      <div ref={loadMoreSentinelRef} className="pt-1 flex justify-center">
                        <button
                          type="button"
                          id="btn_load_more_signals"
                          onClick={() => {
                            hasScrolledRef.current = true;
                            loadMoreBatch();
                          }}
                          className="w-full py-2.5 rounded-xl fintech-pill-inactive text-[11px] font-mono-num font-bold text-[#716d66] dark:text-[#a69e91] cursor-pointer transition-colors"
                        >
                          Scroll ke bawah untuk muat +5 ({orderedSignals.length - visibleSignals.length} tersisa)
                        </button>
                      </div>
                    )}
                  </>
                )}
              </section>
            </>
          )}
        </div>
      </div>

      {/* Floating Bottom-Right Strategi Robot Button (above MobileBottomNav) */}
      {(screen === 'main' || screen === 'history') && (
        <div
          className="pointer-events-none absolute inset-x-0 z-30 px-3 sm:px-5 select-none"
          style={{
            bottom: 'calc(72px + max(10px, calc(env(safe-area-inset-bottom, 0px) + 6px)))',
          }}
        >
          <div className="pointer-events-none max-w-3xl lg:max-w-5xl mx-auto flex items-center justify-end">
            <button
              type="button"
              id={screen === 'main' ? 'btn_toggle_signal_filters' : 'btn_toggle_history_filters'}
              onClick={() => openSettingsScreen(screen)}
              aria-label={
                activeStrategyCount > 0
                  ? `Strategi Robot (${activeStrategyCount} aktif)`
                  : 'Strategi Robot'
              }
              title={
                activeStrategyCount > 0
                  ? `Strategi Robot (${activeStrategyCount} aktif)`
                  : 'Strategi Robot'
              }
              className={`${floatingFintechCapsule} pointer-events-auto relative w-[50px] h-[50px] flex items-center justify-center cursor-pointer active:scale-95 transition-colors ${
                activeStrategyCount > 0
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'text-[#544d42] dark:text-[#d6cfc4] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
              }`}
            >
              <Target className="w-[19px] h-[19px]" />
              {activeStrategyCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#ea580c] text-[#faf7ef] border border-[#faf7ef] dark:border-[#181614] text-[9.5px] font-mono-num font-bold flex items-center justify-center tabular-nums">
                  {activeStrategyCount}
                </span>
              )}
            </button>
          </div>
        </div>
      )}

      <InstrumentPickerModal
        isOpen={activePicker === 'symbol'}
        mode="single"
        title="PILIH PAIR / INSTRUMEN"
        subtitle={
          symbolPickerTarget === 'stop_grid'
            ? 'Breakout Stop Grid (Bot Order)'
            : SIGNAL_INDICATOR_META[editingIndicator].shortTitle
        }
        symbols={symbolDropdownOptions}
        isLoading={isLoadingSymbols}
        selectedIds={[
          symbolPickerTarget === 'stop_grid'
            ? stopGridSymbol.id
            : editingStrategySymbol.id,
        ]}
        defaultSymbolId={defaultSignalSymbolId}
        restoreSymbolCode={
          symbolPickerTarget === 'stop_grid'
            ? stopGridSymbol.code
            : editingStrategySymbol.code
        }
        onSelectSingle={(sym) => {
          if (symbolPickerTarget === 'stop_grid') {
            stopGridBotService.setSymbol(sym);
            setActivePicker(null);
          } else {
            handleSelectStrategySymbol(editingIndicator, sym);
          }
        }}
        onClose={() => setActivePicker(null)}
      />

      <RobotRiskConfirmModal
        isOpen={
          showRobotRiskConfirm &&
          isMtConnected &&
          !isMtInvestor &&
          !mtSnapshot.config.enabled
        }
        accountLabel={
          mtSession
            ? `${mtSession.platform.toUpperCase()} #${mtSession.accountNumber}`
            : 'Akun MetaTrader'
        }
        brokerLabel={mtSession?.brokerName ?? null}
        lotSize={mtSnapshot.config.lotSize}
        lotSummary={botSignalSyncSummary.lotText}
        activeStrategyCount={activeStrategyCount}
        pairSummary={botSignalSyncSummary.pairText}
        isVpsConnected={isVpsConnected}
        onCancel={() => setShowRobotRiskConfirm(false)}
        onConfirm={handleConfirmRobotRiskActivation}
      />
    </div>
  );
};
