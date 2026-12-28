import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import masterfxRobot104 from '../assets/images/masterfx_robot_mascot_104.png';
import masterfxRobot156 from '../assets/images/masterfx_robot_mascot_156.png';
import masterfxRobot208 from '../assets/images/masterfx_robot_mascot_208.png';
import {
  AutoSignalBbmaConfig,
  AutoSignalBeTriggerMode,
  AutoSignalBotExecutionRules,
  AutoSignalGridConfig,
  AutoSignalIndicatorKey,
  AutoSignalIndicatorSettings,
  AutoSignalItem,
  AutoSignalSlTpConfig,
  AutoSignalStats,
  BasketTakeProfitMode,
  DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES,
  DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS,
  DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
  EXPECTED_VPS_WORKER_BUILD_VERSION,
  GridDirectionMode,
  GridRangeMode,
  GridSpacingMode,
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
  BIQUOTE_SYMBOLS,
  buildBrokerSymbolInfo,
  findAnySymbol,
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
  computeGridProfitPerGridStats,
  computePricePips,
  doesSignalMatchIndicatorConfig,
  formatSignalTimeframeLabel,
  getDefaultSlTpConfigForSymbol,
  getStrategyBotRules,
  getStrategySlTpConfig,
  getStrategySymbolId,
  isIndicatorActiveOnTimeframe,
  isSignalMatchingUserConfig,
  normalizeIndicatorSettings,
} from '../services/autoSignalEngine';
import {
  deriveBrokerPipSize,
  getBrokerUnitInfo,
  getUnitDisplayLabels,
  rescalePipsBetweenUnits,
} from '../utils/brokerUnitMath';
import {
  isBrokerTradeConsistentWithSignal,
  isRecordScopedToSignalAndAccount,
  matchesBotOrderComment,
  parseBotOrderComment,
} from '../services/botOrderMatcher';
import { getInstitutionalSpreadBaseline } from '../services/institutionalRobotGuard';
import {
  buildBasketInputsFromReconciledPositions,
  evaluateBasketTakeProfit,
  formatBasketTargetLabel,
  formatBasketValue,
  getBasketCurrencyLabel,
  getBasketPresetsForMode,
  getDefaultBasketTarget,
} from '../services/basketTakeProfit';
import { useUnifiedTradingState } from '../services/unifiedReconciliationClient';
import {
  SyncDiagnosticsPanel,
  UnifiedPositionCategoriesBar,
} from './SyncDiagnosticsCard';
import { marketPriceService, MarketTicker } from '../services/marketPriceService';
import { idleScheduler } from '../utils/idleScheduler';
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
  | 'bot_settings'
  | 'vps_settings'
  | 'mt_settings';
type SettingsPickerType = 'symbol' | null;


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
  grid: {
    title: 'GRID TRADING BOT',
    shortTitle: 'Grid Trading Bot',
    badge: '8 Level · Neutral Flip',
    subtitle: 'Tangga Buy/Sell simetris otomatis dengan flip order 1 level',
  },
};

const SIGNAL_INDICATOR_ORDER: AutoSignalIndicatorKey[] = ['bbma', 'grid'];

const INDICATOR_LABELS: Record<AutoSignalIndicatorKey, string> = {
  bbma: 'BBMA Oma Ally',
  grid: 'Grid Trading Bot',
};

const INDICATOR_SHORT_BADGES: Record<AutoSignalIndicatorKey, string> = {
  bbma: 'BBMA',
  grid: 'GRID',
};

const INITIAL_VISIBLE_CARDS = 5;
const SCROLL_LOAD_STEP = 5;
const DEFAULT_SIGNAL_SYMBOL_ID = 'bq_XAUUSD';
const DEFAULT_SIGNAL_INDICATOR_FILTERS: AutoSignalIndicatorKey[] = ['bbma', 'grid'];

const VALID_INDICATORS = new Set<AutoSignalIndicatorKey>(['bbma', 'grid']);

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
    if (sig.closedReason === 'basket_tp' || sig.closedReason === 'news_filter' || sig.closedReason === 'opposite_signal' || sig.closedReason === 'broker_close' || sig.closedReason === 'manual_close') {
      const reasonShort =
        sig.closedReason === 'basket_tp'
          ? 'BASKET'
          : sig.closedReason === 'news_filter'
            ? 'NEWS'
            : sig.closedReason === 'opposite_signal'
              ? 'OPP'
              : sig.closedReason === 'broker_close'
                ? 'BRK'
                : 'CLS';
      return {
        label: isSingleTp ? `${reasonShort} (${pipsText})` : `${sig.status} · ${reasonShort} (${pipsText})`,
        toneClass: sig.resultPips >= 0 ? 'fintech-badge-green' : 'fintech-badge-red',
      };
    }
    if ((sig.isClosed || sig.slHitAfterTp) && sig.resultPips < 0 && !sig.beTriggered) {
      return {
        label: isSingleTp ? `SL (${pipsText})` : `${sig.status} · SL (${pipsText})`,
        toneClass: 'fintech-badge-red',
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
      const reasonTag =
        sig.closedReason === 'basket_tp'
          ? 'BASKET TP'
          : sig.closedReason === 'news_filter'
            ? 'NEWS CLOSE'
            : sig.closedReason === 'opposite_signal'
              ? 'OPP CLOSE'
              : sig.closedReason === 'broker_close'
                ? 'BROKER CLOSE'
                : 'CLOSED';
      return {
        label: `${reasonTag} (${pipsText})`,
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
        'fintech-badge text-[#525252] dark:text-[#8a8a8a]',
    };
  }
  return {
    label: 'PENDING',
    toneClass:
      'fintech-badge text-[#525252] dark:text-[#8a8a8a]',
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

const TAPERED_ORBITAL_SEGMENTS = 18;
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
            ? '#ea580c'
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
  paused?: boolean;
  className?: string;
}> = ({ radius = 46, maxThickness = 7.5, durationSec = 2.2, tone = 'green', paused = false, className = '' }) => {
  const resolvedTone: 'green' | 'orange' = tone === 'orange' ? 'orange' : 'green';
  const { slices, headX, headY, headRadius } = React.useMemo(
    () => buildTaperedOrbitalSlices(radius, maxThickness, resolvedTone),
    [radius, maxThickness, resolvedTone]
  );
  if (paused) return null;
  const trackStroke = resolvedTone === 'orange' ? '#ea580c' : '#089981';
  const headFill = resolvedTone === 'orange' ? '#fb923c' : '#34d399';
  const coreFill = resolvedTone === 'orange' ? '#ffedd5' : '#ecfdf5';

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 w-full h-full ${className}`}
    >
      {/* Subtle static orbital track */}
      <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full block">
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
      {/* Rotate a pure HTML div wrapper (not inline SVG) so Android WebView GPU compositor never stalls */}
      <div
        className="absolute inset-0 w-full h-full mfx-gpu-spin"
        style={{ animationDuration: `${durationSec}s` }}
      >
        <svg viewBox="0 0 100 100" className="w-full h-full block">
          {slices.map((s, idx) => (
            <path key={idx} d={s.d} fill={s.fill} fillOpacity={s.opacity} />
          ))}
          <circle cx={headX} cy={headY} r={headRadius} fill={headFill} />
          <circle cx={headX} cy={headY} r={headRadius * 0.45} fill={coreFill} fillOpacity="0.92" />
        </svg>
      </div>
    </div>
  );
};

interface HeroWindStreakDef {
  kind: 'streak' | 'dot';
  style: React.CSSProperties;
}

const HERO_WIND_PARTICLES: readonly HeroWindStreakDef[] = [
  // Left flank wind streaks
  { kind: 'streak', style: { left: '1%', top: '13.85%', width: '3.2%', height: '29.23%', animationDuration: '1.35s', animationDelay: '0s' } },
  { kind: 'streak', style: { left: '10.5%', top: '26.15%', width: '2.6%', height: '23.08%', animationDuration: '1.6s', animationDelay: '-0.55s' } },
  { kind: 'streak', style: { left: '20%', top: '33.85%', width: '3%', height: '26.15%', animationDuration: '1.25s', animationDelay: '-0.95s' } },
  { kind: 'dot', style: { left: '4.4%', top: '41.46%', width: '4.2px', height: '4.2px', opacity: 0.48, animationDuration: '1.45s', animationDelay: '-0.3s' } },
  { kind: 'dot', style: { left: '14.7%', top: '20.15%', width: '3.6px', height: '3.6px', opacity: 0.42, animationDuration: '1.65s', animationDelay: '-1.1s' } },
  // Right flank wind streaks
  { kind: 'streak', style: { left: '76.5%', top: '30.77%', width: '3%', height: '26.15%', animationDuration: '1.3s', animationDelay: '-0.25s' } },
  { kind: 'streak', style: { left: '86.5%', top: '21.54%', width: '2.6%', height: '23.08%', animationDuration: '1.6s', animationDelay: '-0.85s' } },
  { kind: 'streak', style: { left: '95.5%', top: '13.85%', width: '3.2%', height: '29.23%', animationDuration: '1.4s', animationDelay: '-0.48s' } },
  { kind: 'dot', style: { left: '80.1%', top: '21.62%', width: '3.8px', height: '3.8px', opacity: 0.44, animationDuration: '1.5s', animationDelay: '-0.72s' } },
  { kind: 'dot', style: { left: '90.4%', top: '41.46%', width: '4.2px', height: '4.2px', opacity: 0.48, animationDuration: '1.35s', animationDelay: '-0.12s' } },
];

const HeroSignalWatermark: React.FC<{ side: 'BUY' | 'SELL' }> = React.memo(({ side }) => {
  const isBuy = side === 'BUY';
  const windClass = isBuy ? 'signal-wind-down' : 'signal-wind-up';
  const streakToneClass = isBuy ? 'signal-wind-streak-buy' : 'signal-wind-streak-sell';
  const dotBgClass = isBuy ? 'bg-[#089981]' : 'bg-[#e11d48]';

  return (
    <div
      aria-hidden="true"
      className="signal-hero-watermark pointer-events-none select-none absolute right-5 sm:right-9 top-11 bottom-2 w-[96px] sm:w-[116px] flex items-center justify-center z-0"
    >
      {/* Pure GPU-composited HTML wind slipstream particles (never repaints SVG on mobile WebView) */}
      <div className="absolute inset-0 pointer-events-none">
        {HERO_WIND_PARTICLES.map((p, idx) =>
          p.kind === 'streak' ? (
            <span
              key={idx}
              className={`absolute rounded-full ${streakToneClass} ${windClass}`}
              style={p.style}
            />
          ) : (
            <span
              key={idx}
              className={`absolute rounded-full ${dotBgClass} ${windClass}`}
              style={p.style}
            />
          )
        )}
      </div>

      {/* Static SVG arrow promoted inside a dedicated GPU-composited HTML div wrapper */}
      <div
        className={`signal-hero-arrow-layer relative w-full h-full ${
          isBuy ? 'signal-arrow-bob-up' : 'signal-arrow-bob-down'
        }`}
      >
        {isBuy ? (
          <svg
            viewBox="0 0 100 130"
            className="w-full h-full block"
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
            className="w-full h-full block"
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
    </div>
  );
});

export const SignalsView: React.FC<SignalsViewProps> = React.memo(({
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
  const unifiedState = useUnifiedTradingState();
  const [mtManualBusyId, setMtManualBusyId] = useState<string | null>(null);
  const [heroTickerPrice, setHeroTickerPrice] = useState<number | null>(null);
  const [mtQuoteTickSeq, setMtQuoteTickSeq] = useState(0);
  const [screen, setScreen] = useState<SignalPageScreen>('main');
  const [editingIndicator, setEditingIndicator] = useState<AutoSignalIndicatorKey>('bbma');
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
  const [loadingMoreHistoryKeys, setLoadingMoreHistoryKeys] = useState<string[]>([]);
  const [isLoadingMoreAllHistory, setIsLoadingMoreAllHistory] = useState(false);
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
  const [basketTpDraft, setBasketTpDraft] = useState<string>(() => {
    const r = getStrategyBotRules(snapshot.indicatorConfig, 'bbma', mtSnapshot.config);
    return r.basketTpTarget && r.basketTpTarget > 0 ? String(r.basketTpTarget) : '';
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
    Record<
      'sl' | 'tp1' | 'tp2' | 'tp3' | 'bePct' | 'beTrigPips' | 'beOffset' | 'maxSpread' | 'basketTp',
      boolean
    >
  >({
    sl: false,
    tp1: false,
    tp2: false,
    tp3: false,
    bePct: false,
    beTrigPips: false,
    beOffset: false,
    maxSpread: false,
    basketTp: false,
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
          return Math.max(1, Math.round(n));
        };
        const parseOffsetOnUnmount = (raw: string): number => {
          const cleaned = raw.trim().replace(',', '.');
          if (!cleaned) return 0;
          const n = Number(cleaned);
          if (!Number.isFinite(n) || n <= 0) return 0;
          return Math.round(n * 10) / 10;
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
      React.startTransition(() => {
        setSnapshot(next);
      });
    });
    return () => {
      unsubSignals();
    };
  }, [isActive]);

  const isActiveRef = useRef<boolean>(isActive);
  isActiveRef.current = isActive;
  const screenRef = useRef<SignalPageScreen>(screen);
  screenRef.current = screen;

  const hiddenDirtyStoresRef = useRef<{ mt: boolean; auto: boolean; vps: boolean }>({
    mt: false,
    auto: false,
    vps: false,
  });

  const syncMtNow = React.useCallback(() => {
    const nextSession = journalService.getSession();
    React.startTransition(() => {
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
    });
  }, []);

  // Flush any store updates that occurred while Robot tab was hidden
  useEffect(() => {
    if (!isActive) return;
    if (hiddenDirtyStoresRef.current.mt) {
      hiddenDirtyStoresRef.current.mt = false;
      syncMtNow();
    }
    if (hiddenDirtyStoresRef.current.auto) {
      hiddenDirtyStoresRef.current.auto = false;
      React.startTransition(() => {
        setMtSnapshot(mtAutoTradeService.getSnapshot());
      });
    }
    if (hiddenDirtyStoresRef.current.vps) {
      hiddenDirtyStoresRef.current.vps = false;
      React.startTransition(() => {
        setVpsSnapshot(vpsAutoTradeService.getSnapshot());
      });
    }
  }, [isActive, syncMtNow]);

  useEffect(() => {
    const syncMt = () => {
      if (!isActiveRef.current) {
        hiddenDirtyStoresRef.current.mt = true;
        return;
      }
      syncMtNow();
    };
    syncMtNow();
    const unsubJournal = journalService.subscribeState(syncMt);
    let quoteFlushTimer: number | null = null;
    let lastQuoteFlushMs = 0;
    let pendingQuoteTick = false;
    const flushQuoteTick = () => {
      quoteFlushTimer = null;
      if (!pendingQuoteTick) return;
      if (!isActiveRef.current || screenRef.current !== 'main') {
        pendingQuoteTick = false;
        return;
      }
      if (idleScheduler.getIsInteracting()) {
        quoteFlushTimer = window.setTimeout(flushQuoteTick, 110);
        return;
      }
      pendingQuoteTick = false;
      lastQuoteFlushMs = Date.now();
      setMtQuoteTickSeq((v) => (v + 1) % 1_000_000);
    };
    const unsubJournalQuote = journalService.onQuoteTick((quote) => {
      if (!isActiveRef.current || screenRef.current !== 'main') return;
      const targetId = heroSymbolIdRef.current || '';
      const targetUpper = targetId.replace(/^bq_broker_/i, '').replace(/^bq_/i, '').toUpperCase();
      const qSymUpper = String(quote?.symbol || '').toUpperCase();
      if (targetUpper && qSymUpper && qSymUpper !== targetUpper && !qSymUpper.startsWith(targetUpper)) {
        return;
      }
      const elapsed = Date.now() - lastQuoteFlushMs;
      if (!idleScheduler.getIsInteracting() && quoteFlushTimer === null && elapsed >= 180) {
        lastQuoteFlushMs = Date.now();
        setMtQuoteTickSeq((v) => (v + 1) % 1_000_000);
        return;
      }
      pendingQuoteTick = true;
      if (quoteFlushTimer === null) {
        quoteFlushTimer = window.setTimeout(
          flushQuoteTick,
          idleScheduler.getIsInteracting() ? 110 : Math.max(40, 180 - elapsed)
        );
      }
    });
    const unsubAuto = mtAutoTradeService.subscribe((next) => {
      if (!isActiveRef.current) {
        hiddenDirtyStoresRef.current.auto = true;
        return;
      }
      React.startTransition(() => {
        setMtSnapshot(next);
      });
    });
    const unsubVps = vpsAutoTradeService.subscribe((next) => {
      if (!isActiveRef.current) {
        hiddenDirtyStoresRef.current.vps = true;
        return;
      }
      React.startTransition(() => {
        setVpsSnapshot(next);
      });
    });
    return () => {
      unsubJournal();
      unsubJournalQuote();
      if (quoteFlushTimer !== null) clearTimeout(quoteFlushTimer);
      unsubAuto();
      unsubVps();
    };
  }, [syncMtNow]);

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
    if (effectiveTradingMode === 'metatrader') {
      if (availableSymbols && availableSymbols.length > 0) {
        const brokerOnly = availableSymbols.filter((s) => s.isBrokerLive || s.id.startsWith('bq_broker_'));
        if (brokerOnly.length > 0) return brokerOnly;
      }
      if (isBrokerSymbolsActive) {
        return brokerAccountSymbols;
      }
      return [];
    }
    if (availableSymbols && availableSymbols.length > 0) {
      const nonBroker = availableSymbols.filter((s) => !s.isBrokerLive && !s.id.startsWith('bq_broker_'));
      if (nonBroker.length > 0) return nonBroker;
    }
    return BIQUOTE_SYMBOLS;
  }, [availableSymbols, isBrokerSymbolsActive, brokerAccountSymbols, effectiveTradingMode]);

  const defaultSignalSymbolId = useMemo(() => {
    const matched =
      accountSymbols.find((s) => s.id === currentSymbol.id) ||
      findAnySymbol(currentSymbol.code, accountSymbols) ||
      findAnySymbol('XAUUSD', accountSymbols) ||
      accountSymbols[0];
    return matched ? matched.id : DEFAULT_SIGNAL_SYMBOL_ID;
  }, [accountSymbols, currentSymbol]);

  useEffect(() => {
    autoSignalService.setTradingMode(effectiveTradingMode);
    autoSignalService.setAvailableSymbols(accountSymbols);
  }, [accountSymbols, effectiveTradingMode]);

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
        basketTp: false,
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
    if (switchedContext || !focusedFieldRef.current.basketTp) {
      const nextBasketStr =
        editingStrategyBotRules.basketTpTarget && editingStrategyBotRules.basketTpTarget > 0
          ? String(editingStrategyBotRules.basketTpTarget)
          : '';
      setBasketTpDraft((prev) => (prev === nextBasketStr ? prev : nextBasketStr));
    }
  }, [
    editingIndicator,
    editingStrategySlTp,
    editingStrategyBotRules.maxSpreadPips,
    editingStrategyBotRules.basketTpTarget,
    screen,
  ]);

  useEffect(() => {
    if (!isActive || screen !== 'main') return;
    let heroTimer: number | null = null;
    let lastHeroFlushMs = 0;
    let pendingHeroPrice: number | null = null;
    let hasPendingHero = false;

    const flushHeroPrice = () => {
      heroTimer = null;
      if (!hasPendingHero) return;
      if (!isActiveRef.current || screenRef.current !== 'main') {
        hasPendingHero = false;
        return;
      }
      if (idleScheduler.getIsInteracting()) {
        heroTimer = window.setTimeout(flushHeroPrice, 110);
        return;
      }
      const next = pendingHeroPrice;
      hasPendingHero = false;
      lastHeroFlushMs = Date.now();
      setHeroTickerPrice((prev) => (prev === next ? prev : next));
    };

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
      const elapsed = Date.now() - lastHeroFlushMs;
      if (!idleScheduler.getIsInteracting() && heroTimer === null && elapsed >= 180) {
        lastHeroFlushMs = Date.now();
        setHeroTickerPrice((prev) => (prev === nextPrice ? prev : nextPrice));
        return;
      }
      pendingHeroPrice = nextPrice;
      hasPendingHero = true;
      if (heroTimer === null) {
        heroTimer = window.setTimeout(
          flushHeroPrice,
          idleScheduler.getIsInteracting() ? 110 : Math.max(40, 180 - elapsed)
        );
      }
    };
    syncHeroPrice(marketPriceService.getAllTickers());
    const unsub = marketPriceService.subscribe(syncHeroPrice);
    return () => {
      unsub();
      if (heroTimer !== null) clearTimeout(heroTimer);
    };
  }, [isActive, screen]);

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
    if (accountSymbols.length === 0) return [];
    const fallbackSym =
      accountSymbols.find((s) => s.id === defaultSignalSymbolId) ||
      accountSymbols.find((s) => s.id === currentSymbol.id) ||
      accountSymbols[0];
    return fallbackSym ? [fallbackSym] : [];
  }, [snapshot.indicatorConfig, accountSymbols, defaultSignalSymbolId, currentSymbol]);

  const activeTargetSymbol = selectedTargetSymbols[0] || accountSymbols[0] || currentSymbol;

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

  // Poll fresh broker quotes for watched signal instruments ONLY in MetaTrader mode
  useEffect(() => {
    if (
      !isActive ||
      effectiveTradingMode !== 'metatrader' ||
      !mtSession ||
      activePicker === 'symbol' ||
      screen === 'bot_settings' ||
      screen === 'vps_settings' ||
      screen === 'mt_settings'
    ) {
      return;
    }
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
    let isPolling = false;
    const pollSignalQuotes = async () => {
      if (cancelled || isPolling || journalService.isOrderInFlight()) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const lastTickAt = journalService.getLastQuoteStreamTickAtMs();
      if (
        journalService.isQuoteStreamHealthy() &&
        lastTickAt > 0 &&
        Date.now() - lastTickAt < 2500
      ) {
        return;
      }
      isPolling = true;
      try {
        const quotes = await journalService.fetchQuotes(brokerCodes);
        if (!cancelled && quotes.length > 0) {
          marketPriceService.applyBrokerLiveQuotes(quotes, accountSymbols);
        }
      } finally {
        isPolling = false;
      }
    };
    void pollSignalQuotes();
    const timer = window.setInterval(pollSignalQuotes, 1500);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isActive, screen, effectiveTradingMode, mtSession, activePicker, selectedTargetSymbols, editingStrategySymbol, accountSymbols]);

  const isMtConnected = Boolean(mtSession);
  const isMtInvestor = Boolean(
    mtSession && (mtSummary?.isInvestor ?? mtSession.isInvestor) === true
  );
  const mtAutoEnabled = Boolean(isMtConnected && !isMtInvestor && mtSnapshot.config.enabled);
  const isVpsConnected = Boolean(vpsSnapshot.profile);
  const isVpsRunningAuto = Boolean(
    vpsSnapshot.profile &&
      mtAutoEnabled &&
      unifiedState.authority.activeExecutor === 'vps' &&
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
    if (
      !isActive ||
      activePicker === 'symbol' ||
      screen === 'bot_settings' ||
      screen === 'vps_settings' ||
      screen === 'mt_settings'
    ) {
      return;
    }
    if (selectedTargetSymbols.length === 0) return;
    if (effectiveTradingMode === 'metatrader' && !isBrokerSymbolsActive) return;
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
    screen,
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
    return Array.from(merged.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
  }, [mtSnapshot.records, vpsSnapshot.status?.records]);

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
      for (const rawTicket of [trade.ticket, trade.positionTicket, trade.orderTicket, trade.dealTicket]) {
        const key = String(rawTicket ?? '').trim();
        if (key && key !== '0') {
          map.set(key, trade);
        }
      }
    }
    for (const alias of unifiedState.reconciliation.ticketAliases || []) {
      const posTrade = map.get(String(alias.positionTicket || '').trim());
      if (!posTrade) continue;
      for (const rawAlias of [alias.orderTicket, alias.dealTicket]) {
        const key = String(rawAlias ?? '').trim();
        if (key && key !== '0' && !map.has(key)) {
          map.set(key, posTrade);
        }
      }
    }
    return map;
  }, [mtOpenTrades, unifiedState.reconciliation.ticketAliases]);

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

  // Pre-index MT trades & auto-trade records by parsed bot comment for O(1) lookup per signal card
  // (avoids scanning 1,692+ closed trades linearly for every signal on every quote tick).
  const buildTradeCommentIndex = <T extends { comment?: string | null }>(list: T[]) => {
    const byV2 = new Map<string, T[]>();
    const byLegacy = new Map<string, T[]>();
    for (const item of list) {
      const parsed = parseBotOrderComment(item.comment);
      if (!parsed) continue;
      if (parsed.isStructuredV2 && parsed.confirmTimeSec && parsed.side) {
        const key = `${parsed.timeframeLabel}|${parsed.confirmTimeSec}|${parsed.side}`;
        const bucket = byV2.get(key);
        if (bucket) bucket.push(item);
        else byV2.set(key, [item]);
      } else if (parsed.legacyTail) {
        const key = `${parsed.timeframeLabel}|${parsed.legacyTail}`;
        const bucket = byLegacy.get(key);
        if (bucket) bucket.push(item);
        else byLegacy.set(key, [item]);
      }
    }
    return { byV2, byLegacy };
  };

  const findCommentIndexedTrade = <T extends { comment?: string | null }>(
    index: { byV2: Map<string, T[]>; byLegacy: Map<string, T[]> },
    sig: AutoSignalItem,
    predicate: (item: T) => boolean
  ): T | undefined => {
    const tf = String(sig.timeframeLabel || '').trim().toUpperCase();
    if (!tf) return undefined;
    const confirmSec = Math.floor(sig.confirmCandleTime || 0);
    const createdSec = Math.floor(sig.createdAtSec || 0);
    if (confirmSec > 0) {
      const bucket = index.byV2.get(`${tf}|${confirmSec}|${sig.side}`);
      if (bucket) {
        for (const item of bucket) {
          if (predicate(item)) return item;
        }
      }
    }
    if (createdSec > 0 && createdSec !== confirmSec) {
      const bucket = index.byV2.get(`${tf}|${createdSec}|${sig.side}`);
      if (bucket) {
        for (const item of bucket) {
          if (predicate(item)) return item;
        }
      }
    }
    if (index.byLegacy.size > 0) {
      for (const bucket of index.byLegacy.values()) {
        for (const item of bucket) {
          if (matchesBotOrderComment(item.comment, sig) && predicate(item)) {
            return item;
          }
        }
      }
    }
    return undefined;
  };

  const mtOpenTradesCommentIndex = useMemo(
    () => buildTradeCommentIndex<JournalTrade>(mtOpenTrades),
    [mtOpenTrades]
  );
  const mtPendingOrdersCommentIndex = useMemo(
    () => buildTradeCommentIndex<JournalPendingOrder>(mtPendingOrders),
    [mtPendingOrders]
  );
  const mtClosedTradesCommentIndex = useMemo(
    () => buildTradeCommentIndex<JournalTrade>(mtClosedTrades),
    [mtClosedTrades]
  );
  const autoRecordsCommentIndex = useMemo(
    () => buildTradeCommentIndex<MtAutoTradeRecord>(combinedAutoRecords),
    [combinedAutoRecords]
  );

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

    // Fallback: O(1) lookup via indexed bot order comment
    const commentMatch = findCommentIndexedTrade<MtAutoTradeRecord>(
      autoRecordsCommentIndex,
      sig,
      (r) => isRecordScopedToSignalAndAccount(r, sig, activeAccount, activePlatform)
    );
    if (commentMatch) return commentMatch;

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

    // 1. Check unified reconciled open positions first, then live MT5 open positions
    const reconciledRobotPos = unifiedState.reconciliation.positions.find(
      (p) =>
        p.positionStatus === 'open' &&
        p.ownership === 'robot' &&
        ((p.signalId && p.signalId === sig.id) ||
          (trustedTicket !== undefined &&
            [p.positionTicket, p.orderTicket, p.dealTicket].some(
              (t) => t && String(t).trim() === trustedTicket
            )))
    );
    if (reconciledRobotPos) {
      return {
        state: 'active',
        ticket: reconciledRobotPos.positionTicket,
        lots: reconciledRobotPos.lot,
        brokerSymbol: reconciledRobotPos.symbol || rec?.brokerSymbol,
        netProfit: reconciledRobotPos.netProfit,
        openPrice: reconciledRobotPos.entryPrice > 0 ? reconciledRobotPos.entryPrice : undefined,
        stopLoss: reconciledRobotPos.sl ?? rec?.stopLoss ?? undefined,
        takeProfit: reconciledRobotPos.tp ?? rec?.takeProfit ?? undefined,
        title: `Order Aktif ${activePlatformLabel} #${activeAccount} · Ticket #${reconciledRobotPos.positionTicket} (${reconciledRobotPos.lot.toFixed(2)} lot)`,
      };
    }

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
        findCommentIndexedTrade<JournalTrade>(
          mtOpenTradesCommentIndex,
          sig,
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
        findCommentIndexedTrade<JournalPendingOrder>(
          mtPendingOrdersCommentIndex,
          sig,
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

    // 3. Check closed trade history (already account- & platform-scoped via journalService) by ticket or indexed bot comment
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
        findCommentIndexedTrade<JournalTrade>(
          mtClosedTradesCommentIndex,
          sig,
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
    const refEntry =
      mtMatch?.openPrice && mtMatch.openPrice > 0 ? mtMatch.openPrice : sig.entryPrice;
    const pipSize = matchedBrokerSym
      ? deriveBrokerPipSize(
          decimals,
          matchedBrokerSym.point,
          matchedBrokerSym.tickSize,
          matchedBrokerSym.brokerSymbol || matchedBrokerSym.code || sig.symbolCode,
          matchedBrokerSym.category,
          refEntry
        )
      : deriveBrokerPipSize(decimals, undefined, undefined, sig.symbolCode, undefined, refEntry);
    const hasBrokerEntry = Boolean(mtMatch?.openPrice && mtMatch.openPrice > 0);
    const entryPrice = refEntry;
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

    const rescaledResultPips =
      realizedClosedPips !== null
        ? realizedClosedPips
        : sig.isClosed &&
            typeof sig.resultPips === 'number' &&
            Number.isFinite(sig.resultPips) &&
            typeof sig.pipSize === 'number' &&
            sig.pipSize > 0 &&
            pipSize > 0 &&
            Math.abs(sig.pipSize - pipSize) > Math.min(sig.pipSize, pipSize) * 1e-4
          ? Number(((sig.resultPips * sig.pipSize) / pipSize).toFixed(1))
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
      realizedClosedPips: rescaledResultPips,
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

  // Scope strictly by active trading mode + chosen pair(s) (no cross-mode leakage)
  const symbolScopedSignals = useMemo(() => {
    if (!isActive || selectedTargetSymbols.length === 0) return [];
    const expectBroker = effectiveTradingMode === 'metatrader';
    if (expectBroker && !isBrokerSymbolsActive) return [];
    const allowedIds = new Set(selectedTargetSymbols.map((s) => s.id));
    return snapshot.signals.filter((s) => {
      if (s.timeframeSec < 60) return false;
      const isBrokerSig = s.symbolId.startsWith('bq_broker_');
      if (isBrokerSig !== expectBroker) return false;
      return allowedIds.has(s.symbolId);
    });
  }, [isActive, snapshot.signals, selectedTargetSymbols, effectiveTradingMode, isBrokerSymbolsActive]);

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

    const expectBroker = effectiveTradingMode === 'metatrader';
    const normInd = normalizeIndicatorSettings(snapshot.indicatorConfig);
    const map: Partial<Record<AutoSignalIndicatorKey, StrategyCardRecapStats>> = {};

    for (const key of SIGNAL_INDICATOR_ORDER) {
      const stratSym = resolveStrategySymbol(key, normInd);
      const stratScopedSignals =
        expectBroker && !isBrokerSymbolsActive
          ? []
          : snapshot.signals.filter((s) => {
              if (s.timeframeSec < 60) return false;
              const isBrokerSig = s.symbolId.startsWith('bq_broker_');
              if (isBrokerSig !== expectBroker) return false;
              return s.symbolId === stratSym.id;
            });

      const dailySignals = autoSignalService.filterTodaySignals(stratScopedSignals);
      const isolatedCfg: AutoSignalIndicatorSettings = {
        bbma: { ...normInd.bbma, enabled: key === 'bbma' },
        grid: { ...normInd.grid, enabled: key === 'grid' },
      };
      const matchingToday = dailySignals.filter((sig) =>
        doesSignalMatchIndicatorConfig(sig, key, isolatedCfg, {
          checkClosedConfig: true,
          ignoreSymbolMatch: true,
        })
      );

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
          const currentPip = deriveBrokerPipSize(
            sig.decimals,
            undefined,
            undefined,
            sig.symbolCode,
            undefined,
            sig.entryPrice
          );
          const delta = Number.isFinite(sig.resultPips)
            ? rescalePipsBetweenUnits(sig.resultPips, sig.pipSize, currentPip)
            : 0;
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
  }, [isActive, screen, snapshot.signals, resolveStrategySymbol, snapshot.indicatorConfig, effectiveTradingMode, isBrokerSymbolsActive]);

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

  const formatSlTpSummaryText = React.useCallback((slTp: AutoSignalSlTpConfig, unitShort: 'p' | 'pt' = 'p'): string => {
    const slText = !slTp.slEnabled
      ? 'SL Off'
      : slTp.slPips && slTp.slPips > 0
        ? `SL ${slTp.slPips}${unitShort}`
        : 'SL Auto';
    const tpParts: string[] = [];
    const activeTpNames: string[] = [];
    if (slTp.tp1Enabled) {
      tpParts.push(slTp.tp1Pips && slTp.tp1Pips > 0 ? `TP1 ${slTp.tp1Pips}${unitShort}` : 'TP1 1:1');
      activeTpNames.push('TP1');
    }
    if (slTp.tp2Enabled) {
      tpParts.push(slTp.tp2Pips && slTp.tp2Pips > 0 ? `TP2 ${slTp.tp2Pips}${unitShort}` : 'TP2 1:2');
      activeTpNames.push('TP2');
    }
    if (slTp.tp3Enabled) {
      tpParts.push(slTp.tp3Pips && slTp.tp3Pips > 0 ? `TP3 ${slTp.tp3Pips}${unitShort}` : 'TP3 1:3');
      activeTpNames.push('TP3');
    }

    const firstTpName = activeTpNames[0] || '1:1';
    let beText = 'BE Off';
    if (slTp.beEnabled !== false) {
      const mode = slTp.beTriggerMode || 'auto';
      if (mode === 'tp_pct') {
        beText = `BE ${slTp.beTriggerPct ?? (DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.beTriggerPct ?? 20)}% ${firstTpName}`;
      } else if (mode === 'pips') {
        beText = `BE +${slTp.beTriggerPips && slTp.beTriggerPips > 0 ? slTp.beTriggerPips : 25}${unitShort}`;
      } else if (activeTpNames.length === 1) {
        beText = `BE 50% ${firstTpName}`;
      } else if (activeTpNames.length >= 2) {
        beText = `BE ${firstTpName} Hit`;
      } else {
        beText = 'BE 1:1';
      }
      if ((slTp.beOffsetPips ?? 0) > 0) {
        beText += ` (+${slTp.beOffsetPips}${unitShort})`;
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
      unitShort: 'p' | 'pt';
      tfText: string;
      slTpSummary: string;
      botRules: AutoSignalBotExecutionRules;
    }> = [];
    for (const key of SIGNAL_INDICATOR_ORDER) {
      const entry = snapshot.indicatorConfig[key];
      if (!entry || !entry.enabled) continue;
      enabledIndicatorCount += 1;
      const stratSym = resolveStrategySymbol(key, snapshot.indicatorConfig);
      const stratUnit = getUnitDisplayLabels(
        getBrokerUnitInfo({
          symbol: stratSym.code,
          decimals: stratSym.decimals,
          category: stratSym.category,
        }).pipLabel
      );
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
      const slTpSummary = formatSlTpSummaryText(stratSlTp, stratUnit.short);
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
        unitShort: stratUnit.short,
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
    const tfText =
      enabledIndicatorCount === 0
        ? 'Semua Strategi Nonaktif'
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

  // Main Screen: Hero live signal = active (RUNNING > fresh PENDING > open bot-managed order).
  const heroSignal = useMemo(() => {
    if (!isActive || screen !== 'main') return null;
    const filtered = applySecondaryFilters(symbolScopedSignals);
    const running = filtered.find(
      (s) => !s.isClosed && (s.status === 'RUNNING' || s.status === 'TP1' || s.status === 'TP2')
    );
    if (running) return running;
    const pending = filtered.find((s) => s.status === 'PENDING' && !s.isClosed);
    if (pending) return pending;
    const activeBotMatched = filtered.find((s) => getSignalBotOrderMatch(s)?.state === 'active');
    if (activeBotMatched) return activeBotMatched;
    return null;
  }, [isActive, screen, symbolScopedSignals, applySecondaryFilters, mtOpenTrades, combinedAutoRecords]);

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
    const mtLiveQuotes = effectiveTradingMode === 'metatrader' && mtSession ? journalService.getLiveQuotes() : {};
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

    // Match candle chart live price (Bid-based in MT4/MT5 mode), while keeping Bid/Ask exact for P/L
    const chartLivePrice =
      mtBid > 0
        ? mtBid
        : heroTickerPrice && heroTickerPrice > 0
          ? heroTickerPrice
          : verified?.price ??
            (ticker?.verifiedLivePrice && ticker.verifiedLivePrice > 0
              ? ticker.verifiedLivePrice
              : ticker?.price && ticker.price > 0
                ? ticker.price
                : brokerMetrics.entryPrice);

    const livePrice =
      mtQuotePrice && mtQuotePrice > 0
        ? mtQuotePrice
        : chartLivePrice;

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

    const heroUnitLabels = getUnitDisplayLabels(
      getBrokerUnitInfo({
        symbol: brokerMetrics.brokerSymbol || heroSignal.symbolCode,
        decimals: brokerMetrics.decimals,
        referencePrice: brokerMetrics.entryPrice,
      }).pipLabel
    );
    const isHeroMtActive = heroMtMatch?.state === 'active';
    const displayPips = isHeroMtActive
      ? floatingPips
      : heroSignal.isClosed || heroSignal.slHitAfterTp
        ? brokerMetrics.realizedClosedPips ?? heroSignal.resultPips
        : heroSignal.status === 'PENDING'
          ? 0
          : floatingPips;
    return {
      livePrice,
      chartLivePrice,
      isVerifiedLive: Boolean(verified?.price || mtQuotePrice),
      displayPips,
      unitLabels: heroUnitLabels,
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
    effectiveTradingMode,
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
    const mtLiveQuotes = effectiveTradingMode === 'metatrader' && mtSession ? journalService.getLiveQuotes() : {};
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
    effectiveTradingMode,
    mtQuoteTickSeq,
  ]);

  // Main Screen: "SINYAL HARI INI" uses all today's SMC signals
  const mainTodayFiltered = useMemo(() => {
    if (!isActive || (screen !== 'main' && !(screen === 'settings' && returnScreen === 'main'))) {
      return [];
    }
    const todayRaw = autoSignalService.filterTodaySignals(symbolScopedSignals);
    return applySecondaryFilters(todayRaw);
  }, [
    isActive,
    screen,
    returnScreen,
    applySecondaryFilters,
    symbolScopedSignals,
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

  const isHistoryContext =
    screen === 'history' ||
    screen === 'history_settings' ||
    (screen === 'settings' && returnScreen === 'history');

  const historyPeriodCounts = useMemo(() => {
    if (!isActive || !isHistoryContext) {
      return { daily: 0, weekly: 0, custom: 0 };
    }
    const base = applySecondaryFilters(symbolScopedSignals);
    return {
      daily: autoSignalService.filterSignalsByPeriod(base, 'daily').length,
      weekly: autoSignalService.filterSignalsByPeriod(base, 'weekly').length,
      custom: autoSignalService.filterSignalsByPeriod(
        base,
        'custom',
        historyCustomStartDate,
        historyCustomEndDate
      ).length,
    };
  }, [
    isActive,
    isHistoryContext,
    applySecondaryFilters,
    symbolScopedSignals,
    historyCustomStartDate,
    historyCustomEndDate,
  ]);

  const historyFilteredSignals = useMemo(() => {
    if (!isActive || (screen !== 'history' && !(screen === 'settings' && returnScreen === 'history'))) {
      return [];
    }
    const periodRaw = autoSignalService.filterSignalsByPeriod(
      symbolScopedSignals,
      historyPeriodMode,
      historyCustomStartDate,
      historyCustomEndDate
    );
    return applySecondaryFilters(periodRaw);
  }, [
    isActive,
    screen,
    returnScreen,
    applySecondaryFilters,
    symbolScopedSignals,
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

    const controller = new AbortController();
    const force = periodCoverageForceRef.current;
    periodCoverageForceRef.current = false;

    const totalCount = selectedTargetSymbols.length * 9;
    setPeriodCoverageSnap({
      isLoading: true,
      completedCount: 0,
      totalCount,
      activeLabel: 'Memeriksa sampel 1m – 1w...',
      entries: autoSignalService.getCandleCoverageForSymbols(historyTargetSymbolIds),
      exhaustedKeys: [],
      errorKeys: [],
      targetStartSec: historyPeriodBoundsSec.startSec,
      targetEndSec: historyPeriodBoundsSec.endSec,
    });

    void autoSignalService.ensurePeriodCoverageForSymbols(
      selectedTargetSymbols,
      historyPeriodBoundsSec.startSec,
      historyPeriodBoundsSec.endSec,
      {
        forceRefresh: force,
        signal: controller.signal,
        onProgress: (nextSnap) => {
          if (!controller.signal.aborted) {
            setPeriodCoverageSnap(nextSnap);
          }
        },
      }
    );

    return () => {
      controller.abort();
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

  const handleLoadMoreHistory = useCallback(
    async (symbolId: string, timeframeSec: number) => {
      const sym = selectedTargetSymbols.find((s) => s.id === symbolId);
      if (!sym) return;
      const key = `${symbolId}_${timeframeSec}`;
      setLoadingMoreHistoryKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
      setPeriodCoverageSnap((prev) =>
        prev
          ? {
              ...prev,
              exhaustedKeys: prev.exhaustedKeys.filter((k) => k !== key),
              errorKeys: prev.errorKeys.filter((k) => k !== key),
              activeLabel: `Menarik history ${sym.code}...`,
            }
          : prev
      );
      try {
        await autoSignalService.loadMoreHistoryForSymbolTimeframe(sym, timeframeSec, {
          onProgress: (info) => {
            const entries = autoSignalService.getCandleCoverageForSymbols(historyTargetSymbolIds);
            setPeriodCoverageSnap((prev) => ({
              isLoading: prev?.isLoading ?? false,
              completedCount: prev?.completedCount ?? entries.length,
              totalCount: prev?.totalCount ?? historyTargetSymbolIds.length * 9,
              activeLabel: info.activeLabel,
              entries,
              exhaustedKeys: (prev?.exhaustedKeys ?? []).filter((k) => k !== key),
              errorKeys: (prev?.errorKeys ?? []).filter((k) => k !== key),
              targetStartSec: historyPeriodBoundsSec.startSec,
              targetEndSec: historyPeriodBoundsSec.endSec,
            }));
          },
        });
      } finally {
        setLoadingMoreHistoryKeys((prev) => prev.filter((k) => k !== key));
        const finalEntries = autoSignalService.getCandleCoverageForSymbols(historyTargetSymbolIds);
        setPeriodCoverageSnap((prev) =>
          prev
            ? {
                ...prev,
                activeLabel: '',
                entries: finalEntries,
              }
            : prev
        );
      }
    },
    [
      selectedTargetSymbols,
      historyTargetSymbolIds,
      historyPeriodBoundsSec.startSec,
      historyPeriodBoundsSec.endSec,
    ]
  );

  const handleLoadMoreAllHistory = useCallback(async () => {
    if (selectedTargetSymbols.length === 0 || isLoadingMoreAllHistory) return;
    setIsLoadingMoreAllHistory(true);
    try {
      const orderedTfs = [60, 180, 300, 900, 1800, 3600, 14400, 86400, 604800];
      const coverageByKey = new Map(
        autoSignalService
          .getCandleCoverageForSymbols(historyTargetSymbolIds)
          .map((c) => [`${c.symbolId}_${c.timeframeSec}`, c])
      );
      const targets: Array<{ sym: SymbolInfo; tfSec: number }> = [];
      for (const sym of selectedTargetSymbols) {
        for (const tfSec of orderedTfs) {
          const entry = coverageByKey.get(`${sym.id}_${tfSec}`);
          const isComplete =
            entry &&
            entry.candleCount > 0 &&
            entry.firstCandleSec > 0 &&
            entry.firstCandleSec <= historyPeriodBoundsSec.startSec;
          if (!isComplete) {
            targets.push({ sym, tfSec });
          }
        }
      }
      // If every timeframe already covers the current filter window, load even deeper history for all timeframes
      const queue =
        targets.length > 0
          ? targets
          : selectedTargetSymbols.flatMap((sym) => orderedTfs.map((tfSec) => ({ sym, tfSec })));

      for (const item of queue) {
        await handleLoadMoreHistory(item.sym.id, item.tfSec);
      }
    } finally {
      setIsLoadingMoreAllHistory(false);
    }
  }, [
    selectedTargetSymbols,
    isLoadingMoreAllHistory,
    historyTargetSymbolIds,
    historyPeriodBoundsSec.startSec,
    handleLoadMoreHistory,
  ]);

  // Active ordered list for the currently displayed view (Main = SINYAL HARI INI, History = RIWAYAT SIGNAL)
  const orderedSignals = useMemo(() => {
    if (
      !isActive ||
      screen === 'settings' ||
      screen === 'bot_settings' ||
      screen === 'vps_settings' ||
      screen === 'mt_settings' ||
      screen === 'indicator_edit'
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
    const isSigActive = (s: AutoSignalItem) =>
      !s.isClosed || getSignalBotOrderMatch(s)?.state === 'active';
    const activeOnes = mainTodayFiltered.filter(isSigActive);
    const closedOnes = mainTodayFiltered.filter((s) => !isSigActive(s));
    return [...activeOnes, ...closedOnes];
  }, [isActive, screen, historyFilteredSignals, historyOutcomeFilter, mainTodayFiltered, mtOpenTrades, combinedAutoRecords]);

  const selectedTargetSymbolsKey = useMemo(
    () => selectedTargetSymbols.map((s) => s.id).join(','),
    [selectedTargetSymbols]
  );

  // Reset rendered cards strictly to 5 whenever view/filters/pair change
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
    selectedTargetSymbolsKey,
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
    const expectBroker = effectiveTradingMode === 'metatrader';
    if (expectBroker && !isBrokerSymbolsActive) return counts;
    for (let i = 0; i < snapshot.signals.length; i++) {
      const sig = snapshot.signals[i];
      if (sig.timeframeSec < 60 || sig.symbolId !== stratSymbolId) continue;
      if (sig.symbolId.startsWith('bq_broker_') !== expectBroker) continue;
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
    effectiveTradingMode,
    isBrokerSymbolsActive,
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
      if (!completedSet.has(sym.id)) return true;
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
  ]);
  const isHistoryDataLoading = isTargetSignalsLoading || isLoadingHistoryCoverage;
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

  const updateGridConfig = (partial: Partial<AutoSignalGridConfig>) => {
    autoSignalService.setIndicatorConfig({ grid: partial });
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


  const resetAllSignalFilters = () => {
    if (hasAnyCustomIndicatorEnabled || hasAnyCustomSignalTf) {
      autoSignalService.setIndicatorConfig({
        bbma: {
          enabled: DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.bbma.enabled,
          signalTimeframes: [...DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.bbma.signalTimeframes],
          bbmaShowExtreme: DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.bbma.bbmaShowExtreme,
          bbmaShowMhv: DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.bbma.bbmaShowMhv,
          bbmaShowCsak: DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.bbma.bbmaShowCsak,
          bbmaShowMomentum: DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.bbma.bbmaShowMomentum,
          bbmaShowReentry: DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.bbma.bbmaShowReentry,
          bbmaZeroLossOnly: DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.bbma.bbmaZeroLossOnly,
          bbmaRequireMtf: DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.bbma.bbmaRequireMtf,
        },
        grid: {
          ...DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.grid,
          signalTimeframes: [...DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.grid.signalTimeframes],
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
    return Math.max(1, Math.round(parsed));
  };

  const parseOffsetDraft = (raw: string): number => {
    const cleaned = raw.trim().replace(',', '.');
    if (!cleaned) return 0;
    const parsed = Number(cleaned);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return Math.round(parsed * 10) / 10;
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
    const isSwitchingPair = prevSym.id !== sym.id;
    const prevSlTp = getStrategySlTpConfig(
      latestIndCfg,
      key,
      autoSignalService.getSlTpConfig(),
      prevSym.code
    );
    const nextSlTp = isSwitchingPair
      ? { ...getDefaultSlTpConfigForSymbol(sym) }
      : { ...prevSlTp };

    if (isSwitchingPair) {
      setActionChoiceSignalId(null);
      setExpandedSignalId(null);
      setHeroActionMode('idle');
    }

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

  const activeStrategyCount = activeIndicatorCount;
  const totalStrategyCount = SIGNAL_INDICATOR_ORDER.length;

  const renderSettingSectionHeader = (
    title: string,
    rightSlot?: React.ReactNode,
    subtitle?: string
  ) => (
    <div className="flex flex-col gap-1 pb-2.5 border-b border-[#f0f0f0] dark:border-[#2a2e39] min-w-0">
      <div className="flex items-center justify-between gap-2.5 min-w-0">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span className="w-[3px] h-3.5 rounded-full bg-[#ea580c] dark:bg-[#fb923c] shrink-0" />
          <h4 className="font-sans font-extrabold text-[11.5px] sm:text-[12px] uppercase tracking-[0.07em] text-[#1e222d] dark:text-[#e5e5e5] leading-none truncate">
            {title}
          </h4>
        </div>
        {rightSlot && <div className="shrink-0 flex items-center">{rightSlot}</div>}
      </div>
      {subtitle && (
        <p className="text-[10.5px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug pl-[11px]">
          {subtitle}
        </p>
      )}
    </div>
  );

  const renderSettingFieldLabel = (label: string, description?: string) => (
    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
      <span className="text-[12px] font-sans font-semibold text-[#1e222d] dark:text-[#e5e5e5] leading-snug truncate">
        {label}
      </span>
      {description && (
        <span className="text-[10.5px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug">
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
  }) => {
    const badgeCls =
      opts.badgeTone === 'green'
        ? 'bg-[#059669]/12 text-[#047857] dark:bg-[#34d399]/15 dark:text-[#34d399]'
        : opts.badgeTone === 'red'
          ? 'bg-[#e11d48]/12 text-[#be123c] dark:bg-[#fb7185]/15 dark:text-[#fb7185]'
          : opts.badgeTone === 'amber'
            ? 'bg-[#ea580c]/12 text-[#c2410c] dark:bg-[#fb923c]/15 dark:text-[#fb923c]'
            : 'bg-[#f0f0f0]/75 text-[#737373] dark:bg-[#2a2e39] dark:text-[#8a8a8a]';

    return (
      <button
        type="button"
        id={opts.id}
        role="switch"
        aria-checked={opts.checked}
        onClick={() => opts.onChange(!opts.checked)}
        className={`w-full text-left flex items-center justify-between gap-3 min-h-[42px] py-2 cursor-pointer select-none ${
          opts.withTopBorder ? 'border-t border-[#f0f0f0] dark:border-[#2a2e39]' : ''
        }`}
      >
        <div className="min-w-0 flex-1 flex flex-col gap-0.5">
          <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-[12px] font-sans font-semibold text-[#1e222d] dark:text-[#e5e5e5] leading-snug">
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
            <span className="text-[10.5px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug">
              {opts.description}
            </span>
          )}
        </div>
        <span
          aria-hidden="true"
          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
            opts.checked
              ? 'bg-[#ea580c] border-[#ea580c] dark:bg-[#ea580c] dark:border-[#fb923c]'
              : 'bg-[#e5e5e5] border-[#d4d4d4] dark:bg-[#2a2e39] dark:border-[#363a45]'
          }`}
        >
          <span
            className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
              opts.checked
                ? 'translate-x-[17px] fintech-knob'
                : 'translate-x-[2px] bg-[#ffffff] dark:bg-[#8a8a8a]'
            }`}
          />
        </span>
      </button>
    );
  };

  const renderStrategyInstrumentSlTpCard = (indicatorKey: AutoSignalIndicatorKey) => {
    const stratMeta = SIGNAL_INDICATOR_META[indicatorKey];
    const stratSymbol = editingStrategySymbol;
    const stratUnit = getUnitDisplayLabels(
      getBrokerUnitInfo({
        symbol: stratSymbol.code,
        decimals: stratSymbol.decimals,
        category: stratSymbol.category,
      }).pipLabel
    );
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
          : `+${beFixedPips} ${stratUnit.lower}`;

    return (
      <section
        aria-label={`Pair dan Target Risiko ${stratMeta.shortTitle}`}
        className="fintech-card rounded-2xl p-4 flex flex-col gap-3.5 min-w-0"
      >
        {renderSettingSectionHeader(
          'PAIR & TARGET RISIKO',
          undefined,
          'Pilih aset trading, batas rugi (SL), target untung (TP), dan pengaman modal.'
        )}

        {/* Pair Selector */}
        <button
          type="button"
          id="select_signal_symbol"
          aria-label={`Pilih Pair untuk ${stratMeta.shortTitle}`}
          onClick={() => openPicker('symbol')}
          className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-[#f5f5f5]/85 dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] hover:border-[#ea580c] flex items-center justify-between gap-2.5 text-left cursor-pointer transition-colors"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <PairIcon symbol={stratSymbol} size="sm" className="shrink-0" />
            <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] shrink-0">
              Pair
            </span>
            <span className="text-[12px] font-mono-num font-bold text-[#1e222d] dark:text-[#e5e5e5] truncate">
              {editingSymbolLabel}
            </span>
          </span>
          <ChevronDown className="w-4 h-4 text-[#737373] dark:text-[#8a8a8a] shrink-0" />
        </button>

        {/* Target SL / TP Grid */}
        <div className="pt-3 border-t border-[#f0f0f0] dark:border-[#2a2e39] flex flex-col gap-2.5">
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-sans font-bold text-[#1e222d] dark:text-[#e5e5e5]">
                SL &amp; TP ({stratUnit.title})
              </span>
              <span className="text-[10px] font-mono-num font-medium text-[#737373] dark:text-[#8a8a8a]">
                Kosong = Auto
              </span>
            </div>
            <p className="text-[10.5px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug">
              SL = batas rugi, TP1–3 = target untung bertahap (rasio 1:1–1:3). Kosongkan agar dihitung otomatis.
            </p>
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
                      ? 'border-[#f0f0f0] dark:border-[#2a2e39] bg-[#f5f5f5]/80 dark:bg-[#1e222d]'
                      : 'border-[#f0f0f0]/60 dark:border-[#2a2e39] bg-[#f0f0f0]/45 dark:bg-[#131722]/60 opacity-75'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          !isEnabled
                            ? 'bg-[#8a8a8a]'
                            : isSl
                              ? 'bg-[#e11d48]'
                              : 'bg-[#059669]'
                        }`}
                      />
                      <span
                        className={`text-[11.5px] font-mono-num font-extrabold whitespace-nowrap ${
                          isEnabled
                            ? 'text-[#131722] dark:text-[#e5e5e5]'
                            : 'text-[#737373] dark:text-[#8a8a8a]'
                        }`}
                      >
                        {item.label}
                      </span>
                      <span className="text-[9.5px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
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
                          : 'bg-[#e5e5e5] border-[#d4d4d4] dark:bg-[#2a2e39] dark:border-[#363a45]'
                      }`}
                    >
                      <span
                        className={`inline-block h-3 w-3 rounded-full transition-transform ${
                          isEnabled
                            ? 'translate-x-[15px] fintech-knob'
                            : 'translate-x-[2px] bg-[#ffffff] dark:bg-[#8a8a8a]'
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
                          ? 'opacity-60 text-[#737373] placeholder:text-[#737373] cursor-not-allowed'
                          : 'text-[#131722] dark:text-[#e5e5e5] placeholder:text-[#737373] placeholder:font-semibold focus:border-[#ea580c] dark:focus:border-[#fb923c]'
                      }`}
                    />
                    {isEnabled && item.draft.trim() !== '' ? (
                      <button
                        type="button"
                        aria-label={`Reset ${item.label} ke Auto`}
                        onClick={() => clearSinglePipField(item.field)}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-[#e5e5e5]/70 dark:hover:bg-[#2a2e39] flex items-center justify-center text-[#737373] dark:text-[#8a8a8a] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    ) : (
                      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[9.5px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
                        {stratUnit.lower}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Break Even Otomatis */}
        <div className="pt-3 border-t border-[#f0f0f0] dark:border-[#2a2e39] flex flex-col gap-2.5">
          <div className="flex flex-col gap-0.5">
            <div className="flex items-center justify-between gap-3 min-h-[30px] min-w-0">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <span className="text-[12px] font-sans font-bold text-[#1e222d] dark:text-[#e5e5e5] truncate">
                  Break Even (BE)
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[9.5px] font-mono-num font-bold tabular-nums whitespace-nowrap shrink-0 ${
                    beEnabled
                      ? 'bg-[#ea580c]/12 text-[#c2410c] dark:bg-[#fb923c]/15 dark:text-[#fb923c]'
                      : 'bg-[#f0f0f0]/75 text-[#737373] dark:bg-[#2a2e39] dark:text-[#8a8a8a]'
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
                    : 'bg-[#e5e5e5] border-[#d4d4d4] dark:bg-[#2a2e39] dark:border-[#363a45]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                    beEnabled
                      ? 'translate-x-[17px] fintech-knob'
                      : 'translate-x-[2px] bg-[#ffffff] dark:bg-[#8a8a8a]'
                  }`}
                />
              </button>
            </div>
            <p className="text-[10.5px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug">
              Geser SL otomatis ke titik aman agar posisi tidak berbalik rugi saat sudah profit.
            </p>
          </div>

          {beEnabled && (
            <>
              {/* Segmented Mode Control */}
              <div className="flex flex-col gap-1.5">
                <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#f0f0f0]/80 dark:bg-[#131722] border border-[#f0f0f0] dark:border-[#2a2e39]">
                  {(
                    [
                      { id: 'auto' as const, label: 'Auto' },
                      { id: 'tp_pct' as const, label: '% Target' },
                      { id: 'pips' as const, label: stratUnit.title },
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
                        className={`h-8 px-2 rounded-lg text-[10.5px] font-mono-num font-bold whitespace-nowrap transition-colors cursor-pointer bg-transparent ${
                          active
                            ? 'text-[#ea580c] dark:text-[#fb923c]'
                            : 'text-[#525252] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                        }`}
                      >
                        {modeOpt.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug px-0.5">
                  {beMode === 'auto'
                    ? 'Mode Auto: pemicu menyesuaikan otomatis (50% TP atau saat TP1 tersentuh).'
                    : beMode === 'tp_pct'
                      ? 'Mode % Target: BE aktif saat profit mencapai persentase jarak menuju TP1.'
                      : `Mode ${stratUnit.title}: BE aktif setelah harga bergerak profit sesuai jumlah ${stratUnit.lower}.`}
                </p>
              </div>

              {/* Symmetrical 2-Column BE Parameters */}
              <div className="grid grid-cols-2 gap-2">
                <div className="p-2.5 rounded-xl border border-[#e5e5e5] dark:border-[#2a2e39] bg-[#f5f5f5]/70 dark:bg-[#1e222d] flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-1 min-w-0">
                    <span className="text-[11px] font-sans font-bold text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap">
                      Pemicu
                    </span>
                    <span className="text-[9.5px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                      {beMode === 'auto'
                        ? activeTpCount === 1
                          ? '50% TP'
                          : activeTpCount >= 2
                            ? 'TP Hit'
                            : '1:1'
                        : beMode === 'tp_pct'
                          ? '% TP1'
                          : `Min ${stratUnit.title}`}
                    </span>
                  </div>

                  {beMode === 'auto' ? (
                    <div className="w-full h-9 px-2.5 rounded-lg fintech-input flex items-center justify-between gap-1.5">
                      <span className="text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] tabular-nums truncate">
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
                        className="w-full h-9 pl-2.5 pr-9 rounded-lg fintech-input text-[11.5px] font-mono-num font-bold tabular-nums outline-none text-[#131722] dark:text-[#e5e5e5] placeholder:text-[#737373] focus:border-[#ea580c] dark:focus:border-[#fb923c] select-text"
                      />
                      {bePctDraft.trim() !== '' && bePctDraft.trim() !== '50' ? (
                        <button
                          type="button"
                          aria-label="Reset Persen BE ke 50%"
                          onClick={() => clearSinglePipField('bePct')}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-[#e5e5e5]/70 dark:hover:bg-[#2a2e39] flex items-center justify-center text-[#737373] dark:text-[#8a8a8a] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      ) : (
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[9.5px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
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
                        className="w-full h-9 pl-2.5 pr-9 rounded-lg fintech-input text-[11.5px] font-mono-num font-bold tabular-nums outline-none text-[#131722] dark:text-[#e5e5e5] placeholder:text-[#737373] focus:border-[#ea580c] dark:focus:border-[#fb923c] select-text"
                      />
                      {beTrigPipsDraft.trim() !== '' ? (
                        <button
                          type="button"
                          aria-label={`Reset Pemicu BE ${stratUnit.title}`}
                          onClick={() => clearSinglePipField('beTrigPips')}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-[#e5e5e5]/70 dark:hover:bg-[#2a2e39] flex items-center justify-center text-[#737373] dark:text-[#8a8a8a] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      ) : (
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[9.5px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
                          {stratUnit.lower}
                        </span>
                      )}
                    </div>
                  )}
                  <span className="text-[9.5px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug">
                    {beMode === 'auto'
                      ? 'Titik mulai aktifnya BE'
                      : beMode === 'tp_pct'
                        ? 'Aktif saat % TP1 tercapai'
                        : `Aktif saat profit capai ${stratUnit.lower}`}
                  </span>
                </div>

                <div className="p-2.5 rounded-xl border border-[#e5e5e5] dark:border-[#2a2e39] bg-[#f5f5f5]/70 dark:bg-[#1e222d] flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-1 min-w-0">
                    <span className="text-[11px] font-sans font-bold text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap">
                      Kunci Profit
                    </span>
                    <span className="text-[9.5px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap tabular-nums">
                      {beOffset > 0 ? `+${beOffset}${stratUnit.short}` : 'Entry'}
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
                      className="w-full h-9 pl-2.5 pr-9 rounded-lg fintech-input text-[11.5px] font-mono-num font-bold tabular-nums outline-none text-[#131722] dark:text-[#e5e5e5] placeholder:text-[#737373] placeholder:font-semibold focus:border-[#ea580c] dark:focus:border-[#fb923c] select-text"
                    />
                    {beOffsetDraft.trim() !== '' ? (
                      <button
                        type="button"
                        aria-label="Reset Lock Profit ke Entry (0)"
                        onClick={() => clearSinglePipField('beOffset')}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-[#e5e5e5]/70 dark:hover:bg-[#2a2e39] flex items-center justify-center text-[#737373] dark:text-[#8a8a8a] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    ) : (
                      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[9.5px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
                        {stratUnit.lower}
                      </span>
                    )}
                  </div>
                  <span className="text-[9.5px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug">
                    {`SL digeser +${stratUnit.lower} dari entry (0 = impas)`}
                  </span>
                </div>
              </div>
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
    const stratBotUnit = getUnitDisplayLabels(
      getBrokerUnitInfo({
        symbol: stratSym.brokerSymbol || stratSym.code,
        decimals: stratSym.decimals,
        category: stratSym.category,
      }).pipLabel
    );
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
                stratSym.brokerSymbol || stratSym.code,
                stratSym.decimals ?? 5,
                undefined,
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
      stratBotRules.basketTpEnabled !== defRules.basketTpEnabled ||
      stratBotRules.basketTpMode !== defRules.basketTpMode ||
      stratBotRules.basketTpTarget !== defRules.basketTpTarget;

    const newsMinuteOptions = [5, 10, 15, 30, 45, 60, 90, 120];
    const spreadPresets = [2.0, 3.5, 5.0, 8.0];
    const brokerCurrency = getBasketCurrencyLabel(mtSummary?.currency || 'USD');
    const brokerBalance = Number(mtSummary?.balance || 0);
    const basketMode: BasketTakeProfitMode = stratBotRules.basketTpMode || 'currency';
    const basketPresets = getBasketPresetsForMode(basketMode, brokerCurrency, stratBotUnit.short);
    const activeBasketTarget =
      stratBotRules.basketTpTarget && stratBotRules.basketTpTarget > 0
        ? stratBotRules.basketTpTarget
        : getDefaultBasketTarget(basketMode, brokerCurrency);
    const basketTradeInputs = buildBasketInputsFromReconciledPositions(
      unifiedState.reconciliation.positions,
      {
        indicatorKey,
        resolveSymbolSpec: (symbol) => {
          const symMeta =
            mtSession && brokerAccountSymbols.length > 0
              ? findAnySymbol(symbol, brokerAccountSymbols)
              : undefined;
          return symMeta
            ? { decimals: symMeta.decimals, pipSize: symMeta.pipSize }
            : undefined;
        },
        resolveLiveClosePrice: (symbol, side) => {
          const q = liveMtQuotes[symbol];
          if (!q) return undefined;
          const px = side === 'BUY' ? q.bid || q.ask || 0 : q.ask || q.bid || 0;
          return px > 0 ? px : undefined;
        },
      }
    );
    const basketEval = evaluateBasketTakeProfit({
      mode: basketMode,
      target: activeBasketTarget,
      trades: basketTradeInputs,
      accountBalance: brokerBalance,
      currency: brokerCurrency,
    });
    const activeGuardsList = [
      stratBotRules.newsFilterEnabled ? 'News' : null,
      stratBotRules.hmrFilterEnabled ? 'HMR' : null,
      stratBotRules.spreadFilterEnabled ? 'Spread' : null,
      stratBotRules.basketTpEnabled ? 'Basket TP' : null,
    ].filter((x): x is string => x !== null);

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
            'Atur volume transaksi & cara robot mengelola posisi otomatis.'
          )}

          {/* Lot Order */}
          <div className="rounded-xl border border-[#f0f0f0] dark:border-[#2a2e39] bg-[#f5f5f5]/80 dark:bg-[#1e222d] p-3 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2.5">
              <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                <span className="text-[12px] font-sans font-bold text-[#1e222d] dark:text-[#e5e5e5]">
                  Ukuran Lot
                </span>
                <span className="text-[10.5px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug">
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
                        : 'fintech-pill-inactive text-[#1e222d] dark:text-[#e5e5e5]'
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
            })}
            {renderSettingSwitchRow({
              id: `chk_strategy_bot_close_end_${indicatorKey}`,
              label: 'Auto Close saat Selesai',
              description: 'Tutup sisa posisi otomatis saat sinyal mencapai target akhir.',
              checked: stratBotRules.autoCloseOnSignalEnd,
              onChange: (checked) =>
                updateStrategyBotRules(indicatorKey, { autoCloseOnSignalEnd: checked }),
              withTopBorder: true,
            })}
            {renderSettingSwitchRow({
              id: `chk_strategy_bot_close_opp_${indicatorKey}`,
              label: 'Close Posisi Berlawanan',
              description: 'Tutup order lama otomatis jika muncul sinyal baru arah balik.',
              checked: stratBotRules.autoCloseOnOppositeSignal,
              onChange: (checked) =>
                updateStrategyBotRules(indicatorKey, { autoCloseOnOppositeSignal: checked }),
              withTopBorder: true,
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
                  : 'bg-[#f0f0f0]/75 text-[#737373] dark:bg-[#2a2e39] dark:text-[#8a8a8a]'
              }`}
            >
              {activeGuardsList.length > 0 ? `${activeGuardsList.length}/4 Aktif` : 'Nonaktif'}
            </span>,
            'Tahan pembuatan sinyal & entry robot saat kondisi pasar sedang berisiko tinggi.'
          )}

          <div className="flex flex-col divide-y divide-[#f0f0f0] dark:divide-[#2a2e39]">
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
              })}

              {stratBotRules.newsFilterEnabled && (
                <div className="rounded-xl border border-[#f0f0f0] dark:border-[#2a2e39] bg-[#f5f5f5]/80 dark:bg-[#1e222d] p-3 mb-2.5 space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateStrategyBotRules(indicatorKey, { newsImpactScope: 'high' })
                      }
                      className={`h-9 px-2 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                        stratBotRules.newsImpactScope === 'high'
                          ? BTN_ACTIVE_FINTECH
                          : 'fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]'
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
                          : 'fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]'
                      }`}
                    >
                      Med &amp; High
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1 min-w-0">
                      <span className="text-[10px] font-sans font-semibold text-[#737373] dark:text-[#8a8a8a]">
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
                      <span className="text-[10px] font-sans font-semibold text-[#737373] dark:text-[#8a8a8a]">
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
              })}

              {stratBotRules.hmrFilterEnabled && (
                <div className="rounded-xl border border-[#f0f0f0] dark:border-[#2a2e39] bg-[#f5f5f5]/80 dark:bg-[#1e222d] p-3 mb-2.5 flex flex-col gap-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateStrategyBotRules(indicatorKey, { hmrGuardMode: 'active_only' })
                      }
                      className={`h-9 px-2 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                        stratBotRules.hmrGuardMode === 'active_only'
                          ? BTN_ACTIVE_FINTECH
                          : 'fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]'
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
                          : 'fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]'
                      }`}
                    >
                      Aktif &amp; -15m
                    </button>
                  </div>
                  <p className="text-[10px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug">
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
                    ? `Live ${liveSpreadPips.toFixed(1)}${stratBotUnit.short}`
                    : `Max ${activeMaxSpreadPips.toFixed(1)}${stratBotUnit.short}`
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
              })}

              {stratBotRules.spreadFilterEnabled && (
                <div className="rounded-xl border border-[#f0f0f0] dark:border-[#2a2e39] bg-[#f5f5f5]/80 dark:bg-[#1e222d] p-3 mb-2.5 space-y-2.5">
                  <div className="grid grid-cols-5 gap-1.5">
                    <button
                      type="button"
                      onClick={() => updateStrategyBotRules(indicatorKey, { maxSpreadPips: null })}
                      className={`h-9 px-1 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                        stratBotRules.maxSpreadPips === null
                          ? BTN_ACTIVE_FINTECH
                          : 'fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]'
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
                              : 'fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]'
                          }`}
                        >
                          {presetSpread.toFixed(1)}{stratBotUnit.short}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                      <span className="text-[11.5px] font-sans font-semibold text-[#1e222d] dark:text-[#e5e5e5]">
                        Batas Maks
                      </span>
                      <span className="text-[10px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug">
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
                        className="w-full h-9 pl-2.5 pr-9 rounded-lg fintech-input text-[11px] font-mono-num font-bold tabular-nums outline-none text-[#1e222d] dark:text-[#e5e5e5] placeholder:text-[#737373] focus:border-[#ea580c] select-text"
                      />
                      {maxSpreadDraft.trim() !== '' ? (
                        <button
                          type="button"
                          aria-label="Reset Batas Spread ke Auto"
                          onClick={() => {
                            setMaxSpreadDraft('');
                            updateStrategyBotRules(indicatorKey, { maxSpreadPips: null });
                          }}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full hover:bg-[#e5e5e5]/70 dark:hover:bg-[#2a2e39] flex items-center justify-center text-[#737373] dark:text-[#8a8a8a] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      ) : (
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[9.5px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
                          {stratBotUnit.lower}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Auto Basket Take Profit */}
            <div className="flex flex-col">
              {renderSettingSwitchRow({
                id: `chk_strategy_basket_tp_${indicatorKey}`,
                label: 'Auto Basket TP',
                description:
                  'Tutup semua posisi BUY & SELL robot sekaligus saat akumulasi profit mencapai target.',
                badge: stratBotRules.basketTpEnabled
                  ? `Target ${formatBasketTargetLabel(basketMode, activeBasketTarget, brokerCurrency, stratBotUnit.short)}`
                  : undefined,
                badgeTone: stratBotRules.basketTpEnabled
                  ? basketEval.orderCount > 0 && basketEval.currentValue >= 0
                    ? 'green'
                    : 'amber'
                  : 'neutral',
                checked: stratBotRules.basketTpEnabled,
                onChange: (checked) =>
                  updateStrategyBotRules(indicatorKey, {
                    basketTpEnabled: checked,
                    ...(checked && (!stratBotRules.basketTpTarget || stratBotRules.basketTpTarget <= 0)
                      ? { basketTpTarget: getDefaultBasketTarget(basketMode, brokerCurrency) }
                      : {}),
                  }),
              })}

              {stratBotRules.basketTpEnabled && (
                <div className="rounded-xl border border-[#f0f0f0] dark:border-[#2a2e39] bg-[#f5f5f5]/80 dark:bg-[#1e222d] p-3 mb-2.5 space-y-2.5">
                  {/* Mode Selector: Currency / Pips / % Balance */}
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'currency' as BasketTakeProfitMode, label: brokerCurrency },
                        { id: 'pips' as BasketTakeProfitMode, label: stratBotUnit.title },
                        { id: 'percent' as BasketTakeProfitMode, label: '% Saldo' },
                      ]
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          const nextDef = getDefaultBasketTarget(m.id, brokerCurrency);
                          setBasketTpDraft(String(nextDef));
                          updateStrategyBotRules(indicatorKey, {
                            basketTpMode: m.id,
                            basketTpTarget: nextDef,
                          });
                        }}
                        className={`h-9 px-2 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                          basketMode === m.id
                            ? BTN_ACTIVE_FINTECH
                            : 'fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]'
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                  </div>

                  {/* Quick Presets */}
                  <div className="grid grid-cols-4 gap-1.5">
                    {basketPresets.map((preset) => {
                      const selected =
                        Math.abs(activeBasketTarget - preset.value) < 0.01;
                      return (
                        <button
                          key={preset.value}
                          type="button"
                          onClick={() => {
                            setBasketTpDraft(String(preset.value));
                            updateStrategyBotRules(indicatorKey, {
                              basketTpTarget: preset.value,
                            });
                          }}
                          className={`h-8 px-1 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors tabular-nums ${
                            selected
                              ? BTN_ACTIVE_FINTECH
                              : 'fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Custom Target Input */}
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                      <span className="text-[11.5px] font-sans font-semibold text-[#1e222d] dark:text-[#e5e5e5]">
                        Target Basket
                      </span>
                      <span className="text-[10px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug">
                        {basketMode === 'currency'
                          ? `Sesuai mata uang akun broker (${brokerCurrency}).`
                          : basketMode === 'pips'
                            ? `Total akumulasi ${stratBotUnit.lower} semua pair terbuka.`
                            : brokerBalance > 0
                              ? `Setara ${formatBasketValue('currency', (brokerBalance * activeBasketTarget) / 100, brokerCurrency)} dari saldo.`
                              : 'Dihitung dari persentase saldo broker.'}
                      </span>
                    </div>
                    <div className="relative w-32 shrink-0">
                      <input
                        id={`input_basket_tp_${indicatorKey}`}
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        autoCorrect="off"
                        autoCapitalize="off"
                        spellCheck={false}
                        data-form-type="other"
                        data-lpignore="true"
                        value={basketTpDraft}
                        placeholder={String(getDefaultBasketTarget(basketMode, brokerCurrency))}
                        onFocus={() => {
                          focusedFieldRef.current.basketTp = true;
                        }}
                        onChange={(e) => {
                          setBasketTpDraft(sanitizePipTextInput(e.target.value));
                        }}
                        onBlur={() => {
                          focusedFieldRef.current.basketTp = false;
                          const parsed = parsePipDraft(basketTpDraft);
                          const clamped =
                            parsed && parsed > 0
                              ? Math.max(0.1, Math.min(100_000_000, Math.round(parsed * 100) / 100))
                              : getDefaultBasketTarget(basketMode, brokerCurrency);
                          setBasketTpDraft(String(clamped));
                          updateStrategyBotRules(indicatorKey, { basketTpTarget: clamped });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') e.currentTarget.blur();
                        }}
                        className="w-full h-9 pl-2.5 pr-11 rounded-lg fintech-input text-[11px] font-mono-num font-bold tabular-nums outline-none text-[#1e222d] dark:text-[#e5e5e5] placeholder:text-[#737373] focus:border-[#ea580c] select-text"
                      />
                      <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[9.5px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
                        {basketMode === 'pips' ? stratBotUnit.lower : basketMode === 'percent' ? '%' : brokerCurrency}
                      </span>
                    </div>
                  </div>

                  {/* Live Basket Status */}
                  <div className="rounded-lg border border-[#f0f0f0] dark:border-[#2a2e39] bg-white/75 dark:bg-[#131722]/75 px-2.5 py-2 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono-num tabular-nums">
                      <span className="text-[#737373] dark:text-[#8a8a8a] font-semibold">
                        Robot: {basketEval.orderCount} ({basketEval.buyCount}B / {basketEval.sellCount}S)
                      </span>
                      <span
                        className={`font-black ${
                          basketEval.currentValue > 0
                            ? 'text-[#059669] dark:text-[#34d399]'
                            : basketEval.currentValue < 0
                              ? 'text-[#f23645]'
                              : 'text-[#525252] dark:text-[#e5e5e5]'
                        }`}
                      >
                        {formatBasketValue(basketMode, basketEval.currentValue, brokerCurrency, true, stratBotUnit.short)} /{' '}
                        {formatBasketTargetLabel(basketMode, activeBasketTarget, brokerCurrency, stratBotUnit.short)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[#e5e5e5] dark:bg-[#2a2e39] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#ea580c] transition-all duration-300"
                        style={{ width: `${basketEval.progressPct}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[9px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                      <span>
                        MT5: {unifiedState.reconciliation.categories.brokerTotalCount} · Robot: {unifiedState.reconciliation.categories.robotCount} · Manual: {unifiedState.reconciliation.categories.manualCount}
                      </span>
                      <span>
                        {basketEval.totalLots.toFixed(2)} lot{basketEval.hasMixedLots ? ' (bobot vol)' : ''}
                      </span>
                    </div>
                  </div>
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
      {/* INDIKATOR & STRATEGI (Pair & SL/TP diatur di dalam Setting masing-masing strategi) */}
      <section
        aria-label="Indikator & Strategi Robot"
        className="fintech-card rounded-2xl p-3.5 sm:p-4 flex flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <span className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#737373] dark:text-[#8a8a8a] block">
              INDIKATOR &amp; STRATEGI
            </span>
            <span className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] block leading-snug mt-0.5">
              Urutan perolehan tertinggi · Ketuk kartu untuk Pair, SL/TP &amp; TF
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[10.5px] font-mono-num font-bold text-[#525252] dark:text-[#e5e5e5] tabular-nums whitespace-nowrap">
              {activeStrategyCount}/{totalStrategyCount}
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
            const stratCardUnit = getUnitDisplayLabels(
              getBrokerUnitInfo({
                symbol: stratSym.code,
                decimals: stratSym.decimals,
                category: stratSym.category,
              }).pipLabel
            );
            const stratSlTp = getStrategySlTpConfig(
              cfg,
              key,
              snapshot.slTpConfig,
              stratSym.code
            );
            const slShort = !stratSlTp.slEnabled
              ? 'SL Off'
              : stratSlTp.slPips && stratSlTp.slPips > 0
                ? `SL ${stratSlTp.slPips}${stratCardUnit.short}`
                : 'SL Auto';
            const beShort =
              stratSlTp.beEnabled === false
                ? 'BE Off'
                : stratSlTp.beTriggerMode === 'pips'
                  ? `BE +${stratSlTp.beTriggerPips ?? 25}${stratCardUnit.short}`
                  : stratSlTp.beTriggerMode === 'tp_pct'
                    ? `BE ${stratSlTp.beTriggerPct ?? 20}%`
                    : 'BE Auto';

            const stratBotRules = getStrategyBotRules(cfg, key, mtSnapshot.config);
            const tfSignalSummary = formatSignalTimeframeSummary(cfg[key].signalTimeframes);
            let compactConfigLine = `${stratSym.code} · ${stratBotRules.lotSize.toFixed(2)} lot · ${tfSignalSummary} · ${slShort} · ${beShort}`;
            if (key === 'bbma') {
              const bbma = cfg.bbma;
              compactConfigLine = `${stratSym.code} · ${stratBotRules.lotSize.toFixed(2)} lot · ${tfSignalSummary} · BB ${bbma.bbmaBbPeriod}${
                bbma.bbmaZeroLossOnly ? ' · ZL' : ''
              }${(bbma.bbmaRequireMtf ?? true) ? ' · MTF' : ''} · ${slShort}`;
            } else if (key === 'grid') {
              const g = cfg.grid;
              const dirShort =
                g.gridDirection === 'long' ? 'Long' : g.gridDirection === 'short' ? 'Short' : 'Neutral';
              const spShort = g.gridSpacing === 'geometric' ? 'Geom' : 'Arith';
              compactConfigLine = `${stratSym.code} · ${stratBotRules.lotSize.toFixed(2)} lot · ${tfSignalSummary} · ${dirShort} · ${spShort} ${g.gridCount}G · ${slShort}`;
            }
            const activeGuardTags = [
              stratBotRules.newsFilterEnabled ? 'News' : null,
              stratBotRules.hmrFilterEnabled ? 'HMR' : null,
              stratBotRules.spreadFilterEnabled
                ? stratBotRules.maxSpreadPips
                  ? `Spread ≤${stratBotRules.maxSpreadPips}${stratCardUnit.short}`
                  : 'Spread'
                : null,
              stratBotRules.basketTpEnabled
                ? `Basket ${formatBasketTargetLabel(
                    stratBotRules.basketTpMode,
                    stratBotRules.basketTpTarget,
                    mtSummary?.currency || 'USD',
                    stratCardUnit.short
                  )}`
                : null,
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
                    ? 'fintech-subcard border-[#d97706]/55 dark:border-[#fbbf24]/45'
                    : isEnabled
                      ? 'fintech-subcard border-[#ea580c]/40 dark:border-[#fb923c]/40'
                      : 'fintech-subcard opacity-95 hover:opacity-100'
                }`}
              >
                {isGoldChampion && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 top-0 h-[2px] z-10 bg-[#f59e0b]"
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
                            ? 'text-[#131722] dark:text-[#e5e5e5]'
                            : 'text-[#525252] dark:text-[#e5e5e5]'
                        }`}
                      >
                        {meta.shortTitle}
                      </h3>
                    </div>

                    <div
                      className="flex items-center gap-2 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {(unifiedState.reconciliation.perStrategyCounts[key]?.total ?? 0) > 0 && (
                        <span className="text-[9px] font-mono-num font-bold uppercase px-1.5 py-0.5 rounded-md border fintech-badge-green whitespace-nowrap leading-none">
                          {unifiedState.reconciliation.perStrategyCounts[key]?.total} Aktif MT5
                        </span>
                      )}
                      <span
                        className={`text-[9px] font-mono-num font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border whitespace-nowrap leading-none ${
                          isEnabled
                            ? 'border-[#ea580c]/30 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]'
                            : 'border-[#e5e5e5] dark:border-[#363a45] bg-[#f0f0f0]/60 dark:bg-[#1e222d]/60 text-[#737373] dark:text-[#737373]'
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
                            : 'bg-[#e5e5e5] dark:bg-[#2a2e39] border-[#e5e5e5] dark:border-[#363a45]'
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

                  <p className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] tabular-nums leading-[1.45]">
                    {compactConfigLine}
                  </p>
                </div>

                {/* Middle Panel: Equity Growth Chart */}
                <div className="relative z-10 rounded-xl border border-[#f0f0f0]/90 dark:border-[#2a2e39] bg-[#ffffff]/75 dark:bg-[#131722]/75 p-3 space-y-2 overflow-hidden">
                  {/* Chart Telemetry Header (Non-overlapping symmetrical flex) */}
                  <div className="relative z-10 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 min-w-0">
                    <div className="flex items-baseline gap-2 min-w-0">
                      <span
                        className={`text-[16px] sm:text-[17px] font-mono-num font-black tabular-nums leading-none whitespace-nowrap ${
                          hasStats
                            ? isPositive
                              ? 'text-[#059669] dark:text-[#34d399]'
                              : 'text-[#e11d48] dark:text-[#fb7185]'
                            : 'text-[#525252] dark:text-[#e5e5e5]'
                        }`}
                      >
                        {hasStats ? `${formatSignedPips(netPips, 1)}${stratCardUnit.short}` : `0${stratCardUnit.short}`}
                      </span>
                      {hasStats && (
                        <span className="text-[10px] font-mono-num font-bold tabular-nums text-[#525252] dark:text-[#8a8a8a] whitespace-nowrap">
                          Exp {formatSignedPips(expectancyPips, 1)}{stratCardUnit.short}
                        </span>
                      )}
                    </div>

                    <span className="text-[9.5px] font-mono-num font-bold text-[#525252] dark:text-[#e5e5e5] tabular-nums leading-none whitespace-nowrap shrink-0">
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
                        className="!w-10 !h-[22px] text-[#131722] dark:text-[#e5e5e5]"
                      />
                    </div>

                    <IndicatorCardEquityGraph
                      points={equityCurve}
                      netPips={netPips}
                      peakPips={peakPips}
                      emptyLabel={`Belum ada riwayat ${stratSym.code} hari ini`}
                    />
                  </div>
                </div>

                {/* 4-Column Symmetrical KPI Strip */}
                <div className="relative z-10 grid grid-cols-4 gap-2">
                  <div className="rounded-xl border border-[#f0f0f0]/85 dark:border-[#2a2e39]/85 bg-[#ffffff]/55 dark:bg-[#1e222d]/55 px-1.5 py-2 text-center min-w-0 flex flex-col items-center justify-center">
                    <span className="text-[8.5px] font-mono-num font-bold uppercase tracking-normal text-[#737373] dark:text-[#737373] block leading-none whitespace-nowrap">
                      Win Rate
                    </span>
                    <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#131722] dark:text-[#e5e5e5] block mt-1.5 leading-none whitespace-nowrap">
                      {hasStats ? `${formatIndoNumber(winRate, 1)}%` : '--'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#f0f0f0]/85 dark:border-[#2a2e39]/85 bg-[#ffffff]/55 dark:bg-[#1e222d]/55 px-1.5 py-2 text-center min-w-0 flex flex-col items-center justify-center">
                    <span className="text-[8.5px] font-mono-num font-bold uppercase tracking-normal text-[#737373] dark:text-[#737373] block leading-none whitespace-nowrap">
                      Profit F.
                    </span>
                    <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#131722] dark:text-[#e5e5e5] block mt-1.5 leading-none whitespace-nowrap">
                      {hasStats ? formatIndoNumber(profitFactor, 2) : '--'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#f0f0f0]/85 dark:border-[#2a2e39]/85 bg-[#ffffff]/55 dark:bg-[#1e222d]/55 px-1.5 py-2 text-center min-w-0 flex flex-col items-center justify-center">
                    <span className="text-[8.5px] font-mono-num font-bold uppercase tracking-normal text-[#737373] dark:text-[#737373] block leading-none whitespace-nowrap">
                      TP / SL
                    </span>
                    <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#131722] dark:text-[#e5e5e5] block mt-1.5 leading-none whitespace-nowrap">
                      {hasStats ? `${tpCount}/${slCount}` : '0/0'}
                    </span>
                  </div>

                  <div className="rounded-xl border border-[#f0f0f0]/85 dark:border-[#2a2e39]/85 bg-[#ffffff]/55 dark:bg-[#1e222d]/55 px-1.5 py-2 text-center min-w-0 flex flex-col items-center justify-center">
                    <span className="text-[8.5px] font-mono-num font-bold uppercase tracking-normal text-[#737373] dark:text-[#737373] block leading-none whitespace-nowrap">
                      Max DD
                    </span>
                    <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#e11d48] dark:text-[#fb7185] block mt-1.5 leading-none whitespace-nowrap">
                      {hasStats ? `-${formatIndoNumber(maxDrawdownPips, 0)}${stratCardUnit.short}` : '--'}
                    </span>
                  </div>
                </div>

                {/* Footer Row: Symmetrical Action Affordance */}
                <div className="relative z-10 pt-2.5 border-t border-[#f0f0f0]/80 dark:border-[#2a2e39]/80 flex items-center justify-between gap-2 text-[10px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] group-hover:text-[#ea580c] dark:group-hover:text-[#fb923c] transition-colors">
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
          <span className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#737373] dark:text-[#8a8a8a]">
            KONTROL BOT AUTO-TRADE
          </span>
          <span
            className={`px-2 py-0.5 rounded-lg border text-[9.5px] font-mono-num font-bold uppercase tracking-wide ${
              unifiedState.authority.activeExecutor === 'paused_disconnected'
                ? unifiedState.authority.executorSubState === 'reconnecting' ||
                  unifiedState.vpsConnectionState === 'RECONNECTING' ||
                  unifiedState.vpsConnectionState === 'CONNECTING'
                  ? 'border-[#ea580c]/35 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]'
                  : 'fintech-badge-red'
                : isVpsRunningAuto
                  ? unifiedState.authority.executorSubState === 'reconciling'
                    ? 'border-[#ea580c]/35 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]'
                    : 'fintech-badge-green'
                  : isMtConnected
                    ? isMtInvestor
                      ? 'fintech-badge-red'
                      : mtAutoEnabled
                        ? 'fintech-badge-green'
                        : 'fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]'
                    : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a]'
            }`}
          >
            {unifiedState.authority.activeExecutor === 'paused_disconnected'
              ? unifiedState.authority.executorSubState === 'reconnecting' ||
                unifiedState.vpsConnectionState === 'RECONNECTING' ||
                unifiedState.vpsConnectionState === 'CONNECTING'
                ? 'Menyambung Ulang'
                : 'VPS Terputus'
              : isVpsRunningAuto
                ? unifiedState.authority.executorSubState === 'reconciling'
                  ? 'Rekonsiliasi MT5'
                  : 'VPS 24/7 Aktif'
                : isMtConnected
                  ? isMtInvestor
                    ? 'Read-Only'
                    : mtAutoEnabled
                      ? unifiedState.authority.failoverActive
                        ? 'Failover Browser'
                        : 'Bot Aktif'
                      : 'Nonaktif'
                  : 'Belum Terhubung'}
          </span>
        </div>

        <div className="relative w-[112px] h-[112px] flex items-center justify-center mt-1">
          {(mtAutoEnabled || isVpsRunningAuto) && (
            <TaperedOrbitalRing radius={46.5} maxThickness={6.8} durationSec={2.3} paused={!isActive} />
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
                ? 'bg-[#089981] border-[#059669] text-[#ffffff]'
                : !isMtConnected || isMtInvestor
                  ? 'bg-[#f0f0f0] dark:bg-[#1e222d] border-[#ea580c]/45 text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c]'
                  : 'bg-[#f0f0f0] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#363a45] text-[#525252] dark:text-[#e5e5e5] hover:border-[#089981]/55 hover:text-[#059669]'
            }`}
          >
            <MasterFxBrandLogo
              size="xl"
              rounded="none"
              showBg={false}
              tight
              primaryColor={mtAutoEnabled ? '#ffffff' : 'currentColor'}
              accentColor={mtAutoEnabled ? '#fb923c' : '#ea580c'}
              className={`transition-all duration-200 ${
                mtAutoEnabled
                  ? ''
                  : !isMtConnected || isMtInvestor
                    ? 'text-[#131722] dark:text-[#e5e5e5] opacity-95'
                    : 'text-[#131722] dark:text-[#e5e5e5] opacity-75 grayscale-[25%]'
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
                  : 'text-[#131722] dark:text-[#e5e5e5]'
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
          <p className="text-[11px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug">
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
          <span className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#737373] dark:text-[#8a8a8a]">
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
                    <div className="text-[12px] font-mono-num font-extrabold text-[#131722] dark:text-[#e5e5e5] leading-tight">
                      {mtSession.platform.toUpperCase()} #{mtSession.accountNumber}
                    </div>
                    {!mtLoadingState.hasVerifiedSummary || !mtSummary ? (
                      <SkeletonLine className="h-3.5 w-24 mt-1" accent />
                    ) : (
                      <div className="text-[11px] font-mono-num font-bold text-[#059669] dark:text-[#34d399] mt-0.5 tabular-nums">
                        {formatIndoNumber(mtSummary.balance, 2)} {mtSummary.currency}
                      </div>
                    )}
                    <div className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] mt-0.5 leading-snug break-words">
                      {mtSession.brokerName}
                      {mtSession.server ? ` · ${mtSession.server}` : ''}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="text-[11.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] leading-tight">
                      Belum Ada Akun MT4/MT5
                    </div>
                    <div className="text-[10.5px] font-sans text-[#737373] dark:text-[#8a8a8a] mt-0.5 leading-snug">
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
                className="h-8 px-3 rounded-lg fintech-pill-inactive text-[10.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer flex items-center justify-center"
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
                    <div className="text-[12px] font-mono-num font-extrabold text-[#131722] dark:text-[#e5e5e5] leading-tight break-words">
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
                        <div className="text-[10.5px] font-sans text-[#737373] dark:text-[#8a8a8a] mt-0.5 leading-snug">
                          {!vpsSnapshot.reachableExternally
                            ? `Worker terpasang · Buka port ${vpsSnapshot.profile.agentPort}/tcp`
                            : isVpsRunningAuto
                              ? `Auto-Trade Enabled · ${Object.values(snapshot.indicatorConfig || {}).filter((cfg) => Boolean((cfg as { enabled?: boolean } | null)?.enabled)).length} strategi · ${vpsSnapshot.status?.activeSignalCount ?? 0} sinyal aktif`
                              : vpsSnapshot.status?.vpsProcessRunning
                                ? 'VPS Process Running · Auto-Trade Disabled'
                                : 'Worker terpasang · Siap sinkronisasi'}
                        </div>
                        {vpsSnapshot.status && vpsSnapshot.reachableExternally && (
                          <div className="mt-1.5 flex flex-wrap gap-1.5 text-[9.5px] font-mono-num">
                            <span className="px-1.5 py-0.5 rounded fintech-subcard text-[#525252] dark:text-[#e5e5e5]">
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
                            <span className="px-1.5 py-0.5 rounded fintech-subcard text-[#525252] dark:text-[#e5e5e5]">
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
                            <span className="px-1.5 py-0.5 rounded fintech-subcard text-[#525252] dark:text-[#e5e5e5]">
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
                    {(vpsSnapshot.status?.lastExecutionError || vpsSnapshot.status?.lastError) && (
                      <div className="mt-1 text-[9.5px] font-mono-num text-[#dc2626] dark:text-[#f87171] break-words">
                        Error Eksekusi: {vpsSnapshot.status.lastExecutionError || vpsSnapshot.status.lastError}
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
                    <div className="text-[11.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] leading-tight">
                      Server VPS 24/7 (Tanpa Internet HP)
                    </div>
                    <div className="text-[10.5px] font-sans text-[#737373] dark:text-[#8a8a8a] mt-0.5 leading-snug">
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
                      : 'fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]'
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
                className={`h-8 px-3 rounded-lg fintech-pill-inactive text-[10.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer disabled:opacity-75 flex items-center justify-center gap-1.5 whitespace-nowrap ${vpsSnapshot.isSyncing ? 'mfx-btn-skeleton !opacity-95' : ''}`}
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
            Object.values(snapshot.indicatorConfig).some((entry: { enabled?: boolean }) =>
              Boolean(entry && entry.enabled)
            ) &&
            !Object.values(vpsSnapshot.status.indicatorConfig || {}).some(
              (entry: { enabled?: boolean }) => Boolean(entry && entry.enabled)
            ) && (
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
              <div className="pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39] space-y-1.5">
                {visibleVpsLogs.slice(0, 4).map((log, idx) => (
                  <div
                    key={`${log.ts}_${idx}`}
                    className="flex items-start justify-between gap-2 text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a]"
                  >
                    <span
                      className={`leading-snug break-words min-w-0 flex-1 ${
                        log.level === 'error'
                          ? 'text-[#e11d48] dark:text-[#fb7185]'
                          : 'text-[#525252] dark:text-[#e5e5e5]'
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

      {/* Unified Trade Reconciliation & Execution Authority */}
      <UnifiedPositionCategoriesBar
        reconciliation={unifiedState.reconciliation}
        isSyncing={vpsSnapshot.isSyncing}
        onSyncNow={() => {
          void journalService.fetchLiveState(true);
          void vpsAutoTradeService.refreshStatus(true);
        }}
      />

      <SyncDiagnosticsPanel
        reconciliation={unifiedState.reconciliation}
        protectionHistory={vpsSnapshot.status?.protectionHistory}
        quoteStreamStatus={unifiedState.quoteStreamStatus}
        vpsWsConnected={unifiedState.vpsWsConnected}
        subsystems={unifiedState.subsystems}
        connectionDiagnostics={unifiedState.connectionDiagnostics}
        onSyncNow={() => {
          void journalService.fetchLiveState(true);
          void vpsAutoTradeService.refreshStatus(true);
        }}
      />

      {/* Card 3: Ringkasan Aturan Per Strategi (Diatur di Setting tiap strategi) */}
      <section
        aria-label="Aturan Eksekusi Per Strategi"
        className="fintech-card rounded-2xl p-4 flex flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <span className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#737373] dark:text-[#8a8a8a] block">
              ATURAN EKSEKUSI PER STRATEGI
            </span>
            <span className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] block truncate">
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

        {botSignalSyncSummary.enabledStrategyDetails.length === 0 ? (
          <div className="fintech-subcard rounded-xl p-3 text-[11px] font-mono-num text-[#737373] dark:text-[#8a8a8a] leading-snug">
            Belum ada strategi yang diaktifkan. Buka menu{' '}
            <button
              type="button"
              onClick={() => setScreen('settings')}
              className="font-bold text-[#ea580c] dark:text-[#fb923c] hover:underline cursor-pointer"
            >
              Atur Strategi
            </button>{' '}
            untuk memilih pair, lot, SL/TP, dan aturan bot per strategi.
          </div>
        ) : (
          <div className="space-y-2">
            {botSignalSyncSummary.enabledStrategyDetails.map((item) => (
              <div
                key={item.key}
                className="fintech-subcard rounded-xl p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] font-mono-num font-extrabold text-[#131722] dark:text-[#e5e5e5]">
                      {item.title}
                    </span>
                    <span className="px-1.5 py-[1px] rounded bg-[#ea580c]/12 text-[#c2410c] dark:bg-[#fb923c]/15 dark:text-[#fb923c] text-[9.5px] font-mono-num font-bold tabular-nums">
                      {item.botRules.lotSize.toFixed(2)} lot
                    </span>
                  </div>
                  <div className="text-[10px] font-mono-num text-[#525252] dark:text-[#e5e5e5] leading-snug">
                    {item.symbolCode} · TF {item.tfText} · {item.slTpSummary}
                  </div>
                  <div className="text-[9.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] leading-snug">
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
                        ? `Spread ≤${item.botRules.maxSpreadPips}${item.unitShort}`
                        : 'Spread Auto'
                      : 'Spread Off'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    flushSlTpPipsDrafts();
                    setEditingIndicator(item.key);
                    setScreen('indicator_edit');
                  }}
                  className="h-7 px-2.5 rounded-lg fintech-pill-inactive hover:border-[#ea580c] text-[10px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer shrink-0 transition-colors"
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
            <span className="text-[10.5px] font-mono-num font-bold uppercase tracking-[0.12em] text-[#737373] dark:text-[#8a8a8a]">
              RIWAYAT EKSEKUSI BOT ({combinedAutoRecords.length})
            </span>
            <button
              type="button"
              onClick={() => {
                mtAutoTradeService.clearRecords();
                void vpsAutoTradeService.clearVpsRecords();
              }}
              className="text-[10.5px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] hover:underline cursor-pointer"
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
                  <div className="font-bold text-[#131722] dark:text-[#e5e5e5] leading-snug">
                    {rec.side} {rec.lots.toFixed(2)} {rec.brokerSymbol} ({rec.timeframeLabel})
                  </div>
                  <div className="text-[10px] text-[#737373] dark:text-[#8a8a8a] mt-0.5 leading-snug break-words">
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
                          : 'fintech-pill-inactive text-[#525252] dark:text-[#8a8a8a]'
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
    const selectedSignalTfs = snapshot.indicatorConfig[indicatorKey].signalTimeframes || [];
    const pairScopeLabel = editingStrategySymbol.code;

    return (
      <section
        aria-label={`Timeframe ${indicatorShortTitle}`}
        className="fintech-card rounded-2xl p-4 flex flex-col gap-3.5 min-w-0 relative z-20"
      >
        {renderSettingSectionHeader(
          'TIMEFRAME',
          undefined,
          indicatorKey === 'grid'
            ? `Pilih timeframe eksekusi ${indicatorShortTitle} (${pairScopeLabel}) untuk menghitung rentang harga & mendeteksi lintasan level grid.`
            : `Pilih timeframe indikator ${indicatorShortTitle} (${pairScopeLabel}) untuk mendeteksi & mengeksekusi sinyal (EXT, MHV, CSAK, CSM, Reentry).`
        )}

        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <span className="text-[11px] font-sans font-semibold text-[#737373] dark:text-[#8a8a8a] truncate">
              Timeframe Indikator ({pairScopeLabel})
            </span>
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
                      : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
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
    const indicatorContentNode =
      editingIndicator === 'bbma' ? (
        <section
          aria-label="Parameter BBMA Oma Ally"
          className="fintech-card p-4 rounded-2xl flex flex-col gap-3.5 min-w-0"
        >
          {renderSettingSectionHeader(
            'PARAMETER BBMA',
            undefined,
            'Kombinasi Bollinger Bands & Moving Average untuk membaca jenuh & lanjutan tren.'
          )}

          {/* Sub-group A: Parameter Indikator */}
          <div className="flex flex-col">
            <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c] mb-1">
              Indikator
            </span>

            <div className="flex items-center justify-between gap-3 min-h-[44px] py-2">
              {renderSettingFieldLabel(
                'BB Period',
                'Periode garis tengah & batas atas/bawah Bollinger Bands.'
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

            <div className="flex items-center justify-between gap-3 min-h-[44px] py-2 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
              {renderSettingFieldLabel(
                'BB Deviation',
                'Lebar simpangan pita atas & bawah BB.'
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

            <div className="flex items-center justify-between gap-3 min-h-[44px] py-2 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
              {renderSettingFieldLabel(
                'LWMA Cepat (5)',
                'Garis MA cepat pendeteksi Extreme & titik entry.'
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

            <div className="flex items-center justify-between gap-3 min-h-[44px] py-2 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
              {renderSettingFieldLabel(
                'LWMA Lambat (10)',
                'Garis MA lambat batas area Reentry.'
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

            <div className="flex items-center justify-between gap-3 min-h-[44px] py-2 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
              {renderSettingFieldLabel(
                'EMA Trend (50)',
                'Garis penentu arah tren besar (filter Zero Loss).'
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
          </div>

          {/* Sub-group B: Setup */}
          <div className="pt-3 border-t border-[#f0f0f0] dark:border-[#2a2e39] flex flex-col">
            <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c] mb-1">
              Setup
            </span>

            {renderSettingSwitchRow({
              label: 'Extreme (EXT)',
              description: 'Peringatan awal MA 5 keluar BB (bukan entry utama; nonaktif default di Robot).',
              checked: cfg.bbma.bbmaShowExtreme,
              onChange: (checked) => updateBbmaConfig({ bbmaShowExtreme: checked }),
            })}

            {renderSettingSwitchRow({
              label: 'MHV',
              description: 'Market Hilang Volume pasca Extreme + TP Wajib (reversal terkonfirmasi).',
              checked: cfg.bbma.bbmaShowMhv,
              onChange: (checked) => updateBbmaConfig({ bbmaShowMhv: checked }),
              withTopBorder: true,
            })}

            {renderSettingSwitchRow({
              label: 'CSK & CSAK',
              description: 'CSA tembus MA 5/10; CSAK tembus MA 5/10 & Mid BB sebagai arah kukuh.',
              checked: cfg.bbma.bbmaShowCsak,
              onChange: (checked) => updateBbmaConfig({ bbmaShowCsak: checked }),
              withTopBorder: true,
            })}

            {renderSettingSwitchRow({
              label: 'Momentum (CSM)',
              description: 'Candle tutup luar BB (lanjutan tren — SOP menyarankan tunggu Reentry).',
              checked: cfg.bbma.bbmaShowMomentum,
              onChange: (checked) => updateBbmaConfig({ bbmaShowMomentum: checked }),
              withTopBorder: true,
            })}

            {renderSettingSwitchRow({
              label: 'Reentry (RE)',
              description: 'Setup utama: koreksi ke MA 5/10 pasca CSAK/CSM tanpa close menembus MA.',
              checked: cfg.bbma.bbmaShowReentry,
              onChange: (checked) => updateBbmaConfig({ bbmaShowReentry: checked }),
              withTopBorder: true,
            })}

            {renderSettingSwitchRow({
              label: 'Filter Zero Loss',
              description: 'Hanya ambil setup yang searah dengan EMA 50.',
              checked: cfg.bbma.bbmaZeroLossOnly,
              onChange: (checked) => updateBbmaConfig({ bbmaZeroLossOnly: checked }),
              withTopBorder: true,
            })}

            {renderSettingSwitchRow({
              label: 'Konfirmasi Multi-Timeframe (MTF)',
              description: 'Blokir entry yang melawan Momentum (CSM) / CSAK pada timeframe lebih besar.',
              checked: cfg.bbma.bbmaRequireMtf ?? true,
              onChange: (checked) => updateBbmaConfig({ bbmaRequireMtf: checked }),
              withTopBorder: true,
            })}
          </div>
        </section>
      ) : editingIndicator === 'grid' ? (
        (() => {
          const g = cfg.grid;
          const stratSym = editingStrategySymbol;
          const halfLevels = Math.floor(g.gridCount / 2);
          const hasManualBounds =
            g.gridRangeMode === 'manual' &&
            typeof g.gridManualLower === 'number' &&
            typeof g.gridManualUpper === 'number' &&
            g.gridManualLower > 0 &&
            g.gridManualUpper > g.gridManualLower;
          const manualStats = hasManualBounds
            ? computeGridProfitPerGridStats({
                lower: g.gridManualLower!,
                upper: g.gridManualUpper!,
                gridCount: g.gridCount,
                spacing: g.gridSpacing,
                feePct: g.gridFeePct,
              })
            : null;
          const spacingOptions: Array<{ value: GridSpacingMode; label: string }> = [
            { value: 'arithmetic', label: 'Arithmetic' },
            { value: 'geometric', label: 'Geometric' },
          ];
          const dirOptions: Array<{ value: GridDirectionMode; label: string }> = [
            { value: 'neutral', label: 'Neutral' },
            { value: 'long', label: 'Long' },
            { value: 'short', label: 'Short' },
          ];
          const rangeOptions: Array<{ value: GridRangeMode; label: string }> = [
            { value: 'auto', label: 'Auto' },
            { value: 'manual', label: 'Manual' },
          ];

          return (
            <section
              aria-label="Parameter Grid Trading Bot"
              className="fintech-card p-4 rounded-2xl flex flex-col gap-3.5 min-w-0"
            >
              {renderSettingSectionHeader(
                'PARAMETER GRID BOT',
                undefined,
                'Tangga order Buy di bawah & Sell di atas harga dengan ukuran lot sama dan flip otomatis 1 level (Binance/Pionex SOP).'
              )}

              {/* Sub-group A: Metode & Arah */}
              <div className="flex flex-col gap-2.5">
                <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c]">
                  Metode &amp; Arah
                </span>

                <div className="flex flex-col gap-1.5">
                  {renderSettingFieldLabel(
                    'Arah Grid Bot',
                    'Neutral memasang Buy di bawah & Sell di atas sekaligus (sesuai video). Long/Short hanya bias satu arah.'
                  )}
                  <div className="grid grid-cols-3 gap-1.5">
                    {dirOptions.map((opt) => {
                      const active = g.gridDirection === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          id={`btn_grid_dir_${opt.value}`}
                          onClick={() => updateGridConfig({ gridDirection: opt.value })}
                          className={`h-9 rounded-xl border text-[11px] font-mono-num font-bold cursor-pointer transition-all ${
                            active
                              ? BTN_ACTIVE_FINTECH
                              : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 pt-2 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                  {renderSettingFieldLabel(
                    'Jarak Grid (Spacing)',
                    'Arithmetic = selisih harga tetap (ideal FX/Gold intraday). Geometric = rasio % tetap (ideal Crypto/range lebar).'
                  )}
                  <div className="grid grid-cols-2 gap-1.5">
                    {spacingOptions.map((opt) => {
                      const active = g.gridSpacing === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          id={`btn_grid_spacing_${opt.value}`}
                          onClick={() => updateGridConfig({ gridSpacing: opt.value })}
                          className={`h-9 rounded-xl border text-[11px] font-mono-num font-bold cursor-pointer transition-all ${
                            active
                              ? BTN_ACTIVE_FINTECH
                              : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 pt-2 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                  {renderSettingFieldLabel(
                    'Mode Rentang Harga',
                    'Auto menghitung batas atas/bawah dari lookback candle tertutup secara kausal. Manual memakai harga pilihan Anda.'
                  )}
                  <div className="grid grid-cols-2 gap-1.5">
                    {rangeOptions.map((opt) => {
                      const active = g.gridRangeMode === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          id={`btn_grid_range_${opt.value}`}
                          onClick={() => updateGridConfig({ gridRangeMode: opt.value })}
                          className={`h-9 rounded-xl border text-[11px] font-mono-num font-bold cursor-pointer transition-all ${
                            active
                              ? BTN_ACTIVE_FINTECH
                              : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Sub-group B: Skala & Rentang */}
              <div className="pt-3 border-t border-[#f0f0f0] dark:border-[#2a2e39] flex flex-col">
                <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c] mb-1">
                  Skala &amp; Rentang ({stratSym.code})
                </span>

                <div className="flex items-center justify-between gap-3 min-h-[44px] py-2">
                  {renderSettingFieldLabel(
                    'Jumlah Grid',
                    `Default 8 (${halfLevels} Sell atas + ${halfLevels} Buy bawah pada mode Neutral).`
                  )}
                  <NumberStepper
                    min={4}
                    max={40}
                    step={2}
                    value={g.gridCount}
                    onChange={(val) => updateGridConfig({ gridCount: val })}
                    className="w-[124px] shrink-0"
                  />
                </div>

                {g.gridRangeMode === 'auto' ? (
                  <>
                    <div className="flex items-center justify-between gap-3 min-h-[44px] py-2 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                      {renderSettingFieldLabel(
                        'Lookback Range (Bar)',
                        'Jumlah candle tertutup sebelumnya untuk menentukan batas High/Low otomatis.'
                      )}
                      <NumberStepper
                        min={12}
                        max={300}
                        step={6}
                        value={g.gridLookbackBars}
                        onChange={(val) => updateGridConfig({ gridLookbackBars: val })}
                        className="w-[124px] shrink-0"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-3 min-h-[44px] py-2 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                      {renderSettingFieldLabel(
                        'Padding ATR',
                        'Buffer volatilitas ATR(14) tambahan di luar batas atas & bawah otomatis.'
                      )}
                      <NumberStepper
                        min={0}
                        max={3}
                        step={0.1}
                        value={g.gridRangeAtrMult}
                        onChange={(val) => updateGridConfig({ gridRangeAtrMult: val })}
                        className="w-[124px] shrink-0"
                      />
                    </div>
                  </>
                ) : (
                  <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                    <label className="flex flex-col gap-1 min-w-0">
                      <span className="text-[10.5px] font-sans font-semibold text-[#525252] dark:text-[#b2b5be]">
                        Batas Bawah (Lower)
                      </span>
                      <input
                        type="number"
                        step="any"
                        inputMode="decimal"
                        placeholder="mis. 92000"
                        value={g.gridManualLower ?? ''}
                        onChange={(e) => {
                          const v = e.target.value.trim();
                          const num = v ? Number(v) : null;
                          updateGridConfig({
                            gridManualLower: num && Number.isFinite(num) && num > 0 ? num : null,
                          });
                        }}
                        className="h-10 px-3 rounded-xl border border-[#e5e5e5] dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-[12px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] focus:outline-none focus:border-[#ea580c]"
                      />
                    </label>
                    <label className="flex flex-col gap-1 min-w-0">
                      <span className="text-[10.5px] font-sans font-semibold text-[#525252] dark:text-[#b2b5be]">
                        Batas Atas (Upper)
                      </span>
                      <input
                        type="number"
                        step="any"
                        inputMode="decimal"
                        placeholder="mis. 98000"
                        value={g.gridManualUpper ?? ''}
                        onChange={(e) => {
                          const v = e.target.value.trim();
                          const num = v ? Number(v) : null;
                          updateGridConfig({
                            gridManualUpper: num && Number.isFinite(num) && num > 0 ? num : null,
                          });
                        }}
                        className="h-10 px-3 rounded-xl border border-[#e5e5e5] dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-[12px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] focus:outline-none focus:border-[#ea580c]"
                      />
                    </label>
                    {!hasManualBounds && (
                      <p className="col-span-2 text-[10.5px] font-sans text-[#d97706] dark:text-[#fbbf24]">
                        Isi Batas Atas lebih besar dari Batas Bawah untuk mengaktifkan mode Manual.
                      </p>
                    )}
                  </div>
                )}

                {manualStats && (
                  <div className="mt-2.5 p-3 rounded-xl border border-[#e5e5e5] dark:border-[#2a2e39] bg-[#fafafa] dark:bg-[#131722]/60 grid grid-cols-2 gap-2 text-[10.5px] font-mono-num">
                    <div className="flex flex-col">
                      <span className="text-[#737373] dark:text-[#8a8a8a] font-sans font-medium">
                        Jarak per Grid
                      </span>
                      <span className="font-bold text-[#131722] dark:text-[#e5e5e5] tabular-nums">
                        {g.gridSpacing === 'geometric'
                          ? `${manualStats.stepRatioPct.toFixed(3)}%`
                          : manualStats.stepValue.toFixed(stratSym.decimals)}
                      </span>
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[#737373] dark:text-[#8a8a8a] font-sans font-medium">
                        Net Profit / Grid
                      </span>
                      <span
                        className={`font-bold tabular-nums ${
                          manualStats.minNetPct >= g.gridMinProfitPct
                            ? 'text-[#059669] dark:text-[#34d399]'
                            : 'text-[#dc2626] dark:text-[#fb7185]'
                        }`}
                      >
                        {g.gridSpacing === 'geometric'
                          ? `${manualStats.minNetPct.toFixed(2)}%`
                          : `${manualStats.minNetPct.toFixed(2)}% – ${manualStats.maxNetPct.toFixed(2)}%`}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Sub-group C: Mekanisme & Proteksi */}
              <div className="pt-3 border-t border-[#f0f0f0] dark:border-[#2a2e39] flex flex-col">
                <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c] mb-1">
                  Mekanisme &amp; Biaya
                </span>

                {renderSettingSwitchRow({
                  label: 'Auto Flip Order (Buy ↔ Sell)',
                  description: 'Saat Buy terisi langsung pasang Sell 1 level di atas; saat Sell terisi pasang Buy 1 level di bawah.',
                  checked: g.gridAutoFlipEnabled,
                  onChange: (checked) => updateGridConfig({ gridAutoFlipEnabled: checked }),
                })}

                {renderSettingSwitchRow({
                  label: 'Auto Re-center / Trail Grid',
                  description: 'Susun ulang rentang otomatis bila harga breakout bertahan 2 candle tertutup di mode Auto.',
                  checked: g.gridTrailEnabled,
                  onChange: (checked) => updateGridConfig({ gridTrailEnabled: checked }),
                  withTopBorder: true,
                })}

                {renderSettingSwitchRow({
                  label: 'Jeda Buy di Bawah Range',
                  description: 'Hentikan entry Buy baru ketika harga menembus batas bawah grid.',
                  checked: g.gridStopBelowLower,
                  onChange: (checked) => updateGridConfig({ gridStopBelowLower: checked }),
                  withTopBorder: true,
                })}

                {renderSettingSwitchRow({
                  label: 'Jeda Sell di Atas Range',
                  description: 'Hentikan entry Sell baru ketika harga menembus batas atas grid.',
                  checked: g.gridStopAboveUpper,
                  onChange: (checked) => updateGridConfig({ gridStopAboveUpper: checked }),
                  withTopBorder: true,
                })}

                {renderSettingSwitchRow({
                  label: 'Tampilkan Tangga Grid di Preview',
                  description: 'Gambar garis putus-putus Buy/Sell dan label level pada pratinjau chart sinyal.',
                  checked: g.gridShowPreviewLines,
                  onChange: (checked) => updateGridConfig({ gridShowPreviewLines: checked }),
                  withTopBorder: true,
                })}

                <div className="flex items-center justify-between gap-3 min-h-[44px] py-2 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                  {renderSettingFieldLabel(
                    'Estimasi Fee / Sisi (%)',
                    'Digunakan untuk menghitung profit bersih per grid setelah biaya bolak-balik.'
                  )}
                  <NumberStepper
                    min={0}
                    max={1}
                    step={0.01}
                    value={g.gridFeePct}
                    onChange={(val) => updateGridConfig({ gridFeePct: val })}
                    className="w-[124px] shrink-0"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 min-h-[44px] py-2 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                  {renderSettingFieldLabel(
                    'Min. Profit / Grid (%)',
                    'Tolak eksekusi grid bila estimasi profit bersih lebih kecil dari batas ini.'
                  )}
                  <NumberStepper
                    min={0}
                    max={5}
                    step={0.01}
                    value={g.gridMinProfitPct}
                    onChange={(val) => updateGridConfig({ gridMinProfitPct: val })}
                    className="w-[124px] shrink-0"
                  />
                </div>

                <div className="flex items-center justify-between gap-3 min-h-[44px] py-2 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                  {renderSettingFieldLabel(
                    'Cooldown Antar Fill (Bar)',
                    'Jeda bar minimum antara 2 eksekusi level grid berurutan.'
                  )}
                  <NumberStepper
                    min={0}
                    max={10}
                    step={1}
                    value={g.gridCooldownBars}
                    onChange={(val) => updateGridConfig({ gridCooldownBars: val })}
                    className="w-[124px] shrink-0"
                  />
                </div>
              </div>
            </section>
          );
        })()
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
    const dUnit = getUnitDisplayLabels(
      getBrokerUnitInfo({
        symbol: detailMetrics.brokerSymbol || sig.symbolCode,
        decimals: dDec,
        referencePrice: detailMetrics.entryPrice,
      }).pipLabel
    );

    return (
      <div
        onClick={(e) => e.stopPropagation()}
        className="mt-2.5 pt-2.5 border-t border-[#e5e5e5] dark:border-[#2a2e39] flex flex-col gap-2.5"
      >
        {/* Symmetrical 2-row Level Grid (Entry & SL top, TP1 / TP2 / TP3 bottom) */}
        <div className="fintech-subcard rounded-xl px-2 py-2.5 font-mono-num tabular-nums">
          <div className="grid grid-cols-2 divide-x divide-[#131722]/10 dark:divide-[#d4d4d4]/10 pb-2.5 border-b border-[#131722]/10 dark:border-[#d4d4d4]/10">
            <div className="px-2 text-center min-w-0">
              <div className="h-3.5 flex items-center justify-center text-[9.5px] leading-none text-[#737373] dark:text-[#8a8a8a] uppercase tracking-wide">
                Entry
              </div>
              <div className="text-[12.5px] font-extrabold leading-none text-[#131722] dark:text-[#e5e5e5] mt-1.5 truncate">
                {formatIndoNumber(detailMetrics.entryPrice, dDec)}
              </div>
            </div>

            <div className="px-2 text-center min-w-0">
              <div className="h-3.5 flex items-center justify-center gap-1 text-[9.5px] leading-none text-[#737373] dark:text-[#8a8a8a] uppercase tracking-wide">
                <span>{detailMetrics.beTriggered && typeof detailMetrics.beLockPrice === 'number' ? 'SL (BE)' : 'SL'}</span>
                <span className="text-[8.5px] opacity-80">
                  ({detailMetrics.beTriggered && typeof detailMetrics.beLockPrice === 'number'
                    ? (detailMetrics.beOffsetPips ?? 0) > 0
                      ? `+${formatIndoNumber(detailMetrics.beOffsetPips ?? 0, 1)}${dUnit.short}`
                      : 'Entry'
                    : !detailMetrics.slEnabled
                      ? 'OFF'
                      : sig.customSlPips
                        ? `${formatIndoNumber(sig.customSlPips, 1)}${dUnit.short}`
                        : 'Auto'})
                </span>
              </div>
              <div
                className={`text-[12.5px] font-extrabold leading-none mt-1.5 truncate ${
                  detailMetrics.beTriggered && typeof detailMetrics.beLockPrice === 'number'
                    ? 'text-[#059669] dark:text-[#34d399]'
                    : !detailMetrics.slEnabled
                      ? 'text-[#737373] dark:text-[#8a8a8a] line-through opacity-60'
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

          <div className="grid grid-cols-3 divide-x divide-[#131722]/10 dark:divide-[#d4d4d4]/10 pt-2.5">
            <div className="px-1.5 text-center min-w-0">
              <div className="h-3.5 flex items-center justify-center gap-1 text-[9.5px] leading-none text-[#737373] dark:text-[#8a8a8a] uppercase tracking-wide">
                <span>TP1</span>
                <span className="text-[8.5px] opacity-80">
                  {sig.tp1Enabled === false ? 'OFF' : sig.customTp1Pips ? `${formatIndoNumber(sig.customTp1Pips, 1)}${dUnit.short}` : '1:1'}
                </span>
              </div>
              <div
                className={`text-[11.5px] font-extrabold leading-none mt-1.5 truncate ${
                  sig.tp1Enabled === false
                    ? 'text-[#737373] dark:text-[#8a8a8a] line-through opacity-60'
                    : 'text-[#059669] dark:text-[#34d399]'
                }`}
              >
                {sig.tp1Enabled === false ? 'OFF' : formatIndoNumber(detailMetrics.tp1Price, dDec)}
              </div>
            </div>

            <div className="px-1.5 text-center min-w-0">
              <div className="h-3.5 flex items-center justify-center gap-1 text-[9.5px] leading-none text-[#737373] dark:text-[#8a8a8a] uppercase tracking-wide">
                <span>TP2</span>
                <span className="text-[8.5px] opacity-80">
                  {sig.tp2Enabled === false ? 'OFF' : sig.customTp2Pips ? `${formatIndoNumber(sig.customTp2Pips, 1)}${dUnit.short}` : '1:2'}
                </span>
              </div>
              <div
                className={`text-[11.5px] font-extrabold leading-none mt-1.5 truncate ${
                  sig.tp2Enabled === false
                    ? 'text-[#737373] dark:text-[#8a8a8a] line-through opacity-60'
                    : 'text-[#059669] dark:text-[#34d399]'
                }`}
              >
                {sig.tp2Enabled === false ? 'OFF' : formatIndoNumber(detailMetrics.tp2Price, dDec)}
              </div>
            </div>

            <div className="px-1.5 text-center min-w-0">
              <div className="h-3.5 flex items-center justify-center gap-1 text-[9.5px] leading-none text-[#737373] dark:text-[#8a8a8a] uppercase tracking-wide">
                <span>TP3</span>
                <span className="text-[8.5px] opacity-80">
                  {sig.tp3Enabled === false ? 'OFF' : sig.customTp3Pips ? `${formatIndoNumber(sig.customTp3Pips, 1)}${dUnit.short}` : '1:3'}
                </span>
              </div>
              <div
                className={`text-[11.5px] font-extrabold leading-none mt-1.5 truncate ${
                  sig.tp3Enabled === false
                    ? 'text-[#737373] dark:text-[#8a8a8a] line-through opacity-60'
                    : 'text-[#059669] dark:text-[#34d399]'
                }`}
              >
                {sig.tp3Enabled === false ? 'OFF' : formatIndoNumber(detailMetrics.tp3Price, dDec)}
              </div>
            </div>
          </div>
        </div>

        {/* Symmetrical Key-Value Metadata Rows */}
        <div className="fintech-subcard rounded-xl px-3 py-1 divide-y divide-[#131722]/10 dark:divide-[#d4d4d4]/10 text-[10.5px] font-mono-num">
          <div className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-[#737373] dark:text-[#8a8a8a] shrink-0">Strategi</span>
            <span className="font-bold text-[#131722] dark:text-[#e5e5e5] text-right truncate">
              {indicatorBadges
                .map((ind) => INDICATOR_LABELS[ind])
                .filter(Boolean)
                .join(' · ') || '-'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-[#737373] dark:text-[#8a8a8a] shrink-0">Zona</span>
            <span className="font-bold tabular-nums text-[#131722] dark:text-[#e5e5e5] text-right truncate">
              {formatIndoNumber(sig.zoneBottom, dDec)} –{' '}
              {formatIndoNumber(sig.zoneTop, dDec)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-3 py-1.5">
            <span className="text-[#737373] dark:text-[#8a8a8a] shrink-0">Break Even</span>
            <span
              className={`font-bold tabular-nums text-right truncate ${
                detailMetrics.beTriggered
                  ? 'text-[#059669] dark:text-[#34d399]'
                  : sig.beEnabled
                    ? 'text-[#ea580c] dark:text-[#fb923c]'
                    : 'text-[#737373] dark:text-[#8a8a8a]'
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
                className="flex items-start gap-2 text-[11px] font-sans text-[#525252] dark:text-[#e5e5e5] leading-snug"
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
                  <span className="inline-flex items-center gap-1.5 font-bold text-[#131722] dark:text-[#e5e5e5] shrink-0">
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
                            : 'text-[#737373] dark:text-[#8a8a8a]'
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
                    className="w-full h-9 px-3 rounded-xl fintech-pill-inactive flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer transition-colors whitespace-nowrap"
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
                            ? 'fintech-pill-inactive text-[#131722] dark:text-[#e5e5e5]'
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
                    className="w-full h-9 px-3 rounded-xl fintech-pill-inactive flex items-center justify-center gap-1 text-[11px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer transition-colors"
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
    const isMtActive = mtMatch?.state === 'active';
    const isCardLive = !sig.isClosed || isMtActive;
    const cardMetrics = resolveBrokerSignalDisplayMetrics(sig, mtMatch);
    const effectiveCardSig =
      isMtActive && (sig.isClosed || sig.status === 'PENDING')
        ? {
            ...sig,
            isClosed: false,
            status: 'RUNNING' as const,
            beTriggered: cardMetrics.beTriggered,
          }
        : cardMetrics.realizedClosedPips !== null || cardMetrics.beTriggered !== Boolean(sig.beTriggered)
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
          className={`relative fintech-card hover:border-[#d4d4d4] dark:hover:border-[#404040] rounded-2xl p-3 sm:p-3.5 cursor-pointer transition-colors ${
            mtMatch ? 'fintech-card-mt-notch' : ''
          }`}
        >
          {isCardLive && renderActiveBorderOverlay(sig.side)}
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
                <span className="text-[13px] font-mono-num font-black tracking-tight text-[#131722] dark:text-[#e5e5e5] truncate">
                  {sig.symbolCode}
                </span>
                <span className="text-[10.5px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a] shrink-0">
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
                className="w-6 h-6 rounded-lg fintech-pill-inactive flex items-center justify-center text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer shrink-0"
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
                className="h-9 rounded-xl fintech-pill-inactive flex items-center justify-center gap-1.5 text-[11.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer transition-all active:scale-[0.98]"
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
                  <span className="text-[13.5px] sm:text-[14px] font-mono-num font-black tracking-tight text-[#131722] dark:text-[#e5e5e5] truncate">
                    {sig.symbolCode}
                  </span>
                  <span className="text-[10.5px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a] shrink-0">
                    {sig.timeframeLabel}
                  </span>
                  {indicatorBadges.map((indKey) => (
                    <span
                      key={indKey}
                      title={INDICATOR_LABELS[indKey]}
                      className="px-1.5 py-[1px] rounded-[5px] bg-[#f0f0f0] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] text-[#525252] dark:text-[#e5e5e5] text-[8.5px] font-mono-num font-bold uppercase tracking-wider leading-tight shrink-0"
                    >
                      {INDICATOR_SHORT_BADGES[indKey]}
                    </span>
                  ))}
                  {isCardLive && cardMetrics.beTriggered && (
                    <span
                      title={sig.beTriggerRuleLabel ? `Break Even Aktif (${sig.beTriggerRuleLabel})` : 'Break Even Aktif'}
                      className="px-1.5 py-[1px] rounded-[5px] bg-[#059669]/12 border border-[#059669]/30 text-[#059669] dark:text-[#34d399] text-[8.5px] font-mono-num font-extrabold uppercase tracking-wider leading-tight shrink-0"
                    >
                      BE
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-[10px] sm:text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] mt-0.5">
                  <span className="truncate">{formatShortIndoDateTime(sig.createdAtSec)}</span>
                </div>
              </div>
            </div>

            {/* Right Side: Flush-right Entry Price + Status Box */}
            <div className="flex flex-col items-end gap-1 shrink-0">
              <span className="text-[14px] font-mono-num font-black tabular-nums text-[#131722] dark:text-[#e5e5e5] leading-none">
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
      className="relative w-full h-full flex-1 min-h-0 flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] font-['Plus_Jakarta_Sans',sans-serif] overflow-clip select-none"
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
                <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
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
                    : 'border border-transparent bg-transparent text-[#525252] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                }`}
              >
                {(mtAutoEnabled || isVpsRunningAuto) && (
                  <TaperedOrbitalRing radius={45.5} maxThickness={8.5} durationSec={2.1} paused={!isActive} />
                )}
                <Bot className="relative z-10 w-4 h-4" />
              </button>

              <button
                type="button"
                id="btn_header_rescan"
                onClick={handleManualScan}
                disabled={isTargetSignalsLoading}
                aria-label="Pindai Ulang"
                className={`w-[38px] h-[38px] rounded-full flex items-center justify-center cursor-pointer bg-transparent text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] disabled:opacity-80 active:scale-95 transition-colors ${isTargetSignalsLoading ? 'mfx-btn-skeleton !opacity-95' : ''}`}
              >
                <span
                  className={`inline-flex items-center justify-center ${
                    isTargetSignalsLoading ? 'mfx-gpu-spin text-[#ea580c] dark:text-[#fb923c]' : ''
                  }`}
                  style={isTargetSignalsLoading ? { animationDuration: '1s' } : undefined}
                >
                  <RefreshCw className="w-4 h-4" />
                </span>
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
                <ChevronLeft className="w-4 h-4 text-[#131722] dark:text-[#e5e5e5]" />
              </button>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                  ROBOT TRADING
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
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
                className="relative w-[38px] h-[38px] rounded-full flex items-center justify-center cursor-pointer text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] active:scale-95 transition-colors"
              >
                <Settings className="w-4 h-4" />
                {isLoadingHistoryCoverage && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#ea580c] animate-pulse" />
                )}
              </button>
              <span className="w-px h-5 bg-[#e5e5e5] dark:bg-[#2a2e39]" />
              <button
                type="button"
                onClick={() => {
                  periodCoverageForceRef.current = true;
                  setPeriodCoverageRefreshTick((t) => t + 1);
                  void handleManualScan();
                }}
                disabled={isTargetSignalsLoading || isLoadingHistoryCoverage}
                aria-label="Pindai Ulang"
                className={`w-[38px] h-[38px] rounded-full flex items-center justify-center cursor-pointer text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] disabled:opacity-80 active:scale-95 transition-colors ${isTargetSignalsLoading || isLoadingHistoryCoverage ? 'mfx-btn-skeleton !opacity-95' : ''}`}
              >
                <span
                  className={`inline-flex items-center justify-center ${
                    isTargetSignalsLoading || isLoadingHistoryCoverage
                      ? 'mfx-gpu-spin text-[#ea580c] dark:text-[#fb923c]'
                      : ''
                  }`}
                  style={isTargetSignalsLoading || isLoadingHistoryCoverage ? { animationDuration: '1s' } : undefined}
                >
                  <RefreshCw className="w-4 h-4" />
                </span>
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
                <ChevronLeft className="w-4 h-4 text-[#131722] dark:text-[#e5e5e5]" />
              </button>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                  RIWAYAT &amp; REKAP
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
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
              className={`${floatingFintechCapsule} pointer-events-auto relative w-[50px] h-[50px] flex items-center justify-center cursor-pointer text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] disabled:opacity-80 active:scale-95 transition-colors shrink-0 ${isTargetSignalsLoading || isLoadingHistoryCoverage ? 'mfx-btn-skeleton !opacity-95' : ''}`}
            >
              <span
                className={`inline-flex items-center justify-center ${
                  isTargetSignalsLoading || isLoadingHistoryCoverage
                    ? 'mfx-gpu-spin text-[#ea580c] dark:text-[#fb923c]'
                    : ''
                }`}
                style={isTargetSignalsLoading || isLoadingHistoryCoverage ? { animationDuration: '1s' } : undefined}
              >
                <RefreshCw className="w-4 h-4" />
              </span>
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
                    <ChevronLeft className="w-4 h-4 text-[#131722] dark:text-[#e5e5e5]" />
                  </button>

                  <div className="min-w-0 text-left">
                    <span className="text-[8.5px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                      {meta.badge}
                    </span>
                    <h1 className="text-[11px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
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
                        maxSpread: false,
                        basketTp: false,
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
                    className="w-[38px] h-[38px] rounded-full flex items-center justify-center text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] transition-colors cursor-pointer active:scale-95"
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
                <ChevronLeft className="w-4 h-4 text-[#131722] dark:text-[#e5e5e5]" />
              </button>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                  AUTO-TRADE &amp; VPS
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
                  PENGATURAN BOT
                </h1>
              </div>
            </div>
          </div>

          {/* Underline Tabs Bar: Pengaturan | my.vpshosting.id */}
          <div
            role="tablist"
            aria-label="Navigasi Pengaturan Bot"
            className="max-w-3xl lg:max-w-5xl mx-auto mt-2 flex items-center border-b border-[#e5e5e5] dark:border-[#2a2e39]"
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
              className="relative flex-1 py-2.5 px-2 text-xs font-bold whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center gap-1.5 text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]"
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
                <ChevronLeft className="w-4 h-4 text-[#131722] dark:text-[#e5e5e5]" />
              </button>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                  AUTO-TRADE 24/7
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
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
                className={`${floatingFintechCapsule} pointer-events-auto relative w-[50px] h-[50px] flex items-center justify-center cursor-pointer text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] disabled:opacity-80 active:scale-95 transition-colors shrink-0 ${vpsSnapshot.isSyncing ? 'mfx-btn-skeleton !opacity-95' : ''}`}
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
                <ChevronLeft className="w-4 h-4 text-[#131722] dark:text-[#e5e5e5]" />
              </button>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                  AKUN TRADER LIVE
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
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
                <ChevronLeft className="w-4 h-4 text-[#131722] dark:text-[#e5e5e5]" />
              </button>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                  ROBOT TRADING
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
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
                className={`${floatingFintechCapsule} pointer-events-auto relative h-[50px] px-4 flex items-center justify-center text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer active:scale-95 transition-colors shrink-0`}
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
        className={`flex-1 min-h-0 overflow-y-auto overflow-x-clip overscroll-y-contain touch-pan-y px-3 sm:px-5 pb-4 ${
          screen === 'bot_settings'
            ? 'pt-3.5'
            : 'pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))]'
        }`}
      >
        <div
          className={`max-w-3xl lg:max-w-5xl mx-auto flex flex-col gap-3.5 ${
            screen === 'main' || screen === 'history' ? 'pb-36' : 'pb-28'
          }`}
        >
          {screen === 'indicator_edit' ? (
            renderIndicatorEditPage()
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
                isLoading={isHistoryDataLoading}
              />

              <DataSamplingInfoCard
                coverage={historyCandleCoverage}
                symbolIds={historyTargetSymbolIds}
                symbolLabelsById={historySymbolLabelsById}
                periodBoundsSec={historyPeriodBoundsSec}
                periodMode={historyPeriodMode}
                isScanning={isTargetSignalsLoading}
                isLoadingCoverage={isLoadingHistoryCoverage}
                isLoadingMoreAll={isLoadingMoreAllHistory}
                loadingMoreKeys={loadingMoreHistoryKeys}
                completedTfCount={periodCoverageSnap?.completedCount ?? 0}
                totalTfCount={periodCoverageSnap?.totalCount ?? historyTargetSymbolIds.length * 9}
                activeLoadLabel={periodCoverageSnap?.activeLabel ?? ''}
                exhaustedKeys={periodCoverageSnap?.exhaustedKeys ?? []}
                errorKeys={periodCoverageSnap?.errorKeys ?? []}
                defaultExpanded
                lastScanCompletedAtMs={snapshot.lastScanCompletedAtMs}
                onLoadMoreHistory={(symId, tfSec) => {
                  void handleLoadMoreHistory(symId, tfSec);
                }}
                onLoadMoreAllHistory={() => {
                  void handleLoadMoreAllHistory();
                }}
                onRefreshScan={() => {
                  periodCoverageForceRef.current = true;
                  setPeriodCoverageRefreshTick((t) => t + 1);
                  void handleManualScan();
                }}
              />
            </>
          ) : screen === 'main' ? (
            <>
              {(isMtConnected || isVpsConnected) &&
                (unifiedState.reconciliation.categories.brokerTotalCount > 0 ||
                  unifiedState.authority.activeExecutor === 'paused_disconnected') && (
                  <UnifiedPositionCategoriesBar
                    compact
                    reconciliation={unifiedState.reconciliation}
                    isSyncing={vpsSnapshot.isSyncing}
                    onSyncNow={() => {
                      void journalService.fetchLiveState(true);
                      void vpsAutoTradeService.refreshStatus(true);
                    }}
                  />
                )}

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
                  className={`relative fintech-card hover:border-[#d4d4d4] dark:hover:border-[#404040] rounded-2xl overflow-hidden cursor-pointer transition-colors ${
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
                  <HeroSignalWatermark side={heroSignal.side} />

                  <div className="relative z-10 p-3.5 sm:p-4">
                    {/* Row 1: SINYAL LIVE (never truncated) + BUY/SELL + Live Pips */}
                    <div className={`flex items-center justify-between gap-2 ${heroMtMatch ? 'pl-5' : ''}`}>
                      <div className="flex items-center gap-2 min-w-0">
                        {(() => {
                          const isHeroTrulyLive =
                            heroMtMatch?.state === 'active' ||
                            (!heroSignal.isClosed &&
                              (heroSignal.status === 'RUNNING' ||
                                heroSignal.status === 'TP1' ||
                                heroSignal.status === 'TP2'));
                          const isHeroPending = !isHeroTrulyLive && !heroSignal.isClosed && heroSignal.status === 'PENDING';
                          return (
                            <>
                              <span
                                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                  isHeroTrulyLive
                                    ? 'bg-[#e11d48]'
                                    : isHeroPending
                                      ? 'bg-[#ea580c]'
                                      : heroSignal.status === 'SL'
                                        ? 'bg-[#e11d48]'
                                        : 'bg-[#089981]'
                                }`}
                              />
                              <span
                                className={`text-[11px] font-mono-num font-extrabold tracking-[0.08em] uppercase whitespace-nowrap ${
                                  isHeroTrulyLive
                                    ? 'text-[#be123c] dark:text-[#fb7185]'
                                    : isHeroPending
                                      ? 'text-[#ea580c] dark:text-[#fb923c]'
                                      : 'text-[#525252] dark:text-[#8a8a8a]'
                                }`}
                              >
                                {isHeroTrulyLive
                                  ? 'ROBOT LIVE'
                                  : isHeroPending
                                    ? 'MENUNGGU ENTRY'
                                    : `TERBARU · ${heroSignal.status}`}
                              </span>
                            </>
                          );
                        })()}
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
                          {formatSignedPips(heroLiveData.displayPips, 1)} {heroLiveData.unitLabels.upper}
                        </span>
                      </div>
                    </div>

                    {/* Row 2: Big Symbol + subtle TF/TP/BE meta + Indicator Badges */}
                    <div className="mt-2.5 flex items-baseline flex-wrap gap-1.5">
                      <span className="text-[26px] sm:text-[28px] font-mono-num font-black tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-none">
                        {heroSignal.symbolCode}
                      </span>
                      <span className="text-[11px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a]">
                        {heroSignal.timeframeLabel}
                        {heroSignal.beEnabled
                          ? ` · ${heroLiveData.effectiveBeTriggered ? 'BE AKTIF' : `BE ${heroSignal.beTriggerRuleLabel || 'Auto'}`}`
                          : ''}
                      </span>
                      {getSignalIndicatorBadges(heroSignal).map((indKey) => (
                        <span
                          key={indKey}
                          title={INDICATOR_LABELS[indKey]}
                          className="self-center px-1.5 py-[1px] rounded-[5px] bg-[#f0f0f0] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] text-[#525252] dark:text-[#e5e5e5] text-[9px] font-mono-num font-bold uppercase tracking-wider leading-tight shrink-0"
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
                      HARGA LIVE: {formatIndoNumber(heroLiveData.chartLivePrice, heroLiveData.effectiveDecimals)}
                    </div>

                    <div className="border-t border-[#f0f0f0] dark:border-[#2a2e39] my-3" />

                    {/* Row 4: ENTRY | TP 1 | SL */}
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#737373] dark:text-[#8a8a8a]">
                          ENTRY
                        </div>
                        <div className="text-[15.5px] sm:text-[17px] font-mono-num font-extrabold tabular-nums text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                          {formatIndoNumber(heroLiveData.effectiveEntryPrice, heroLiveData.effectiveDecimals)}
                        </div>
                        <div className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] mt-0.5">
                          Harga Masuk
                        </div>
                      </div>

                      <div className="text-center">
                        <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#737373] dark:text-[#8a8a8a]">
                          {heroLiveData.primaryTpLabel}
                        </div>
                        <div
                          className={`text-[15.5px] sm:text-[17px] font-mono-num font-extrabold tabular-nums mt-0.5 ${
                            heroLiveData.primaryTpActive
                              ? 'text-[#059669] dark:text-[#34d399]'
                              : 'text-[#737373] dark:text-[#8a8a8a]'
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
                              : 'text-[#737373] dark:text-[#8a8a8a]'
                          }`}
                        >
                          {heroLiveData.primaryTpActive
                            ? `+${formatIndoNumber(heroLiveData.tp1Pips, 1)} ${heroLiveData.unitLabels.lower}`
                            : 'Nonaktif'}
                        </div>
                      </div>

                      <div className="text-right">
                        <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#737373] dark:text-[#8a8a8a]">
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
                                : 'text-[#737373] dark:text-[#8a8a8a]'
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
                                : 'text-[#737373] dark:text-[#8a8a8a]'
                          }`}
                        >
                          {heroLiveData.effectiveBeTriggered && typeof heroLiveData.effectiveBeLockPrice === 'number'
                            ? (heroLiveData.effectiveBeOffsetPips ?? 0) > 0
                              ? `+${formatIndoNumber(heroLiveData.effectiveBeOffsetPips ?? 0, 1)}${heroLiveData.unitLabels.short} Lock`
                              : 'BE Entry'
                            : heroLiveData.slEnabled
                              ? `-${formatIndoNumber(heroLiveData.slPips, 1)} ${heroLiveData.unitLabels.lower}`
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
                      className="absolute inset-0 z-20 p-3.5 sm:p-4 bg-white dark:bg-[#1e222d] flex flex-col justify-between gap-3"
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
                          <span className="text-[14px] font-mono-num font-black text-[#131722] dark:text-[#e5e5e5] truncate">
                            {heroSignal.symbolCode}
                          </span>
                          <span className="text-[11px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] shrink-0">
                            {heroSignal.timeframeLabel}
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label="Tutup Pilihan"
                          onClick={() => setHeroActionMode('idle')}
                          className="w-7 h-7 rounded-lg fintech-pill-inactive flex items-center justify-center text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer shrink-0"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-col items-center justify-center gap-1 text-center">
                        <span className="text-[10.5px] font-mono-num font-bold uppercase tracking-[0.12em] text-[#737373] dark:text-[#8a8a8a]">
                          Pilih Aksi Robot
                        </span>
                        <span className="text-[12px] font-mono-num font-extrabold tabular-nums text-[#131722] dark:text-[#e5e5e5]">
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
                          className="h-10 rounded-xl fintech-pill-inactive flex items-center justify-center gap-1.5 text-[12px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer transition-all active:scale-[0.98]"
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
                  className="relative fintech-card hover:border-[#d4d4d4] dark:hover:border-[#404040] rounded-2xl overflow-hidden cursor-pointer transition-colors"
                >
                  {/* Top gradient accent bar */}
                  <div className="h-[2px] w-full bg-gradient-to-r from-[#ea580c]/20 via-[#ea580c] to-[#ea580c]/20" />

                  {/* Large Transparent Rotating Loading Arrow Watermark (rotated on div wrapper for 60fps Android WebView) */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none select-none absolute right-5 sm:right-9 top-11 bottom-2 w-[96px] sm:w-[116px] flex items-center justify-center z-0"
                  >
                    <div
                      className={`w-[92px] h-[92px] sm:w-[110px] sm:h-[110px] flex items-center justify-center ${
                        activeStrategyCount > 0 && isActive
                          ? 'signal-loading-arrow-spin'
                          : 'opacity-45'
                      }`}
                    >
                      <svg
                        viewBox="0 0 120 120"
                        className="w-full h-full block"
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
                  </div>

                  {(() => {
                    const enabledIndKeys = SIGNAL_INDICATOR_ORDER.filter(
                      (k) => snapshot.indicatorConfig[k]?.enabled
                    );
                    return (
                      <div className="relative z-10 p-3.5 sm:p-4">
                        {/* Row 1: MENCARI SINYAL + Status Badge + Strategy Count Badge */}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                activeStrategyCount === 0
                                  ? 'bg-[#737373]'
                                  : 'bg-[#ea580c] animate-pulse'
                              }`}
                            />
                            <span
                              className={`text-[11px] font-mono-num font-extrabold tracking-[0.08em] uppercase whitespace-nowrap ${
                                activeStrategyCount === 0
                                  ? 'text-[#737373] dark:text-[#8a8a8a]'
                                  : 'text-[#ea580c] dark:text-[#fb923c]'
                              }`}
                            >
                              {activeStrategyCount === 0
                                ? 'PEMINDAIAN NONAKTIF'
                                : snapshot.isScanning
                                  ? 'ROBOT MEMINDAI'
                                  : 'ROBOT MENCARI'}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <span
                              className={`px-2.5 py-0.5 rounded-lg text-[11px] font-mono-num font-extrabold uppercase ${
                                activeStrategyCount === 0
                                  ? 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a]'
                                  : 'border border-[#ea580c]/30 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]'
                              }`}
                            >
                              {activeStrategyCount === 0
                                ? 'OFF'
                                : snapshot.isScanning
                                  ? 'SCANNING'
                                  : 'AUTO SCAN'}
                            </span>

                            <span className="px-2.5 py-0.5 rounded-lg text-[11px] font-mono-num font-extrabold uppercase tabular-nums fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]">
                              {activeStrategyCount} STR
                            </span>
                          </div>
                        </div>

                        {/* Row 2: Big Symbol + TF/TP meta + Enabled Strategy Badges */}
                        <div className="mt-2.5 flex items-baseline flex-wrap gap-1.5">
                          <span className="text-[26px] sm:text-[28px] font-mono-num font-black tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-none">
                            {selectedTargetSymbols.length > 1
                              ? `${selectedTargetSymbols.length} PAIR`
                              : activeTargetSymbol.code}
                          </span>
                          <span className="text-[11px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a]">
                            {selectedTargetSymbols.length > 1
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
                              className="self-center px-1.5 py-[1px] rounded-[5px] bg-[#f0f0f0] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] text-[#525252] dark:text-[#e5e5e5] text-[9px] font-mono-num font-bold uppercase tracking-wider leading-tight shrink-0"
                            >
                              {INDICATOR_SHORT_BADGES[indKey]}
                            </span>
                          ))}
                        </div>

                        {/* Row 3: Live Price / Scanning Status */}
                        <div className="mt-1.5 text-[11.5px] font-mono-num font-bold tracking-[0.04em] tabular-nums text-[#c2410c] dark:text-[#fb923c]">
                          {activeStrategyCount === 0
                            ? 'AKTIFKAN MINIMAL 1 STRATEGI DI STRATEGI ROBOT'
                            : searchingLivePrice && searchingLivePrice > 0
                              ? `HARGA LIVE: ${formatIndoNumber(searchingLivePrice, activeTargetSymbol.decimals)}`
                              : snapshot.isScanning
                                ? 'MEMINDAI STRUKTUR & KONFLUENSI ZONA...'
                                : 'MENUNGGU REAKSI ZONA & KONFIRMASI MOMENTUM'}
                        </div>

                        <div className="border-t border-[#f0f0f0] dark:border-[#2a2e39] my-3" />

                        {/* Row 4: TARGET | STRATEGI | STATUS */}
                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#737373] dark:text-[#8a8a8a]">
                              TARGET
                            </div>
                            <div className="text-[15.5px] sm:text-[17px] font-mono-num font-extrabold tabular-nums text-[#131722] dark:text-[#e5e5e5] mt-0.5 truncate">
                              {selectedTargetSymbols.length > 1
                                ? `${selectedTargetSymbols.length} Pair`
                                : activeTargetSymbol.code}
                            </div>
                            <div className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] mt-0.5">
                              BUY &amp; SELL
                            </div>
                          </div>

                          <div className="text-center">
                            <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#737373] dark:text-[#8a8a8a]">
                              STRATEGI
                            </div>
                            <div
                              className={`text-[15.5px] sm:text-[17px] font-mono-num font-extrabold tabular-nums mt-0.5 ${
                                activeStrategyCount > 0
                                  ? 'text-[#059669] dark:text-[#34d399]'
                                  : 'text-[#737373] dark:text-[#8a8a8a]'
                              }`}
                            >
                              {activeStrategyCount > 0 ? `${activeStrategyCount} Aktif` : 'OFF'}
                            </div>
                            <div
                              className={`text-[10.5px] font-mono-num font-semibold mt-0.5 ${
                                activeStrategyCount > 0
                                  ? 'text-[#059669] dark:text-[#34d399]'
                                  : 'text-[#737373] dark:text-[#8a8a8a]'
                              }`}
                            >
                              {activeIndicatorCount > 0 ? 'Konfluensi SMC' : 'Nonaktif'}
                            </div>
                          </div>

                          <div className="text-right">
                            <div className="text-[10px] font-mono-num uppercase tracking-[0.06em] text-[#737373] dark:text-[#8a8a8a]">
                              STATUS
                            </div>
                            <div
                              className={`text-[15.5px] sm:text-[17px] font-mono-num font-extrabold tabular-nums mt-0.5 ${
                                activeStrategyCount === 0
                                  ? 'text-[#737373] dark:text-[#8a8a8a]'
                                  : 'text-[#ea580c] dark:text-[#fb923c]'
                              }`}
                            >
                              {activeStrategyCount === 0
                                ? 'JEDA'
                                : snapshot.isScanning
                                  ? 'SCAN...'
                                  : 'SIAGA'}
                            </div>
                            <div
                              className={`text-[10.5px] font-mono-num font-semibold mt-0.5 ${
                                activeStrategyCount === 0
                                  ? 'text-[#737373] dark:text-[#8a8a8a]'
                                  : 'text-[#ea580c] dark:text-[#fb923c]'
                              }`}
                            >
                              {activeStrategyCount === 0 ? 'Butuh Strategi' : 'Cari Momentum'}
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
                  <h2 className="text-[11.5px] sm:text-[12px] font-extrabold tracking-tight uppercase text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap">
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
                        {todayStats.total} ({formatSignedPips(todayStats.netPips, 0)}{' '}
                        {selectedTargetSymbols.length > 0 &&
                        selectedTargetSymbols.every(
                          (s) =>
                            getBrokerUnitInfo({
                              symbol: s.code,
                              decimals: s.decimals,
                              category: s.category,
                            }).pipLabel === 'pts'
                        )
                          ? 'pts'
                          : 'pips'}
                        )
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
                    <p className="text-[12px] font-semibold text-[#525252] dark:text-[#8a8a8a]">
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
                          className="w-full py-2.5 rounded-xl fintech-pill-inactive text-[11px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] cursor-pointer transition-colors"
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
                isLoading={isHistoryDataLoading}
              />

              {/* Interactive Growth Chart + Symmetrical Compact Pips / TP / SL / Win Rate */}
              <SignalGrowthChartCard
                signals={historyFilteredSignals}
                stats={historyStats}
                periodLabel={historyPeriodLabel}
                dateRangeText={historyDateRangeText}
                isScanning={isHistoryDataLoading}
                outcomeFilter={historyOutcomeFilter}
                onChangeOutcomeFilter={setHistoryOutcomeFilter}
                onOpenSignalOnChart={onOpenSignalOnChart}
                unitLabel={
                  selectedTargetSymbols.length > 0 &&
                  selectedTargetSymbols.every(
                    (s) =>
                      getBrokerUnitInfo({
                        symbol: s.code,
                        decimals: s.decimals,
                        category: s.category,
                      }).pipLabel === 'pts'
                  )
                    ? 'pts'
                    : undefined
                }
              />

              {/* RIWAYAT ROBOT List */}
              <section aria-label="Riwayat Robot" className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="text-[12px] font-extrabold tracking-tight uppercase text-[#131722] dark:text-[#e5e5e5] truncate">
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
                  {orderedSignals.length === 0 && isHistoryDataLoading ? (
                    <SkeletonLine className="h-3.5 w-16 shrink-0" />
                  ) : (
                    <span className="text-[12px] font-mono-num text-[#737373] dark:text-[#8a8a8a] tabular-nums shrink-0">
                      {orderedSignals.length} robot
                    </span>
                  )}
                </div>

                {orderedSignals.length === 0 && isHistoryDataLoading ? (
                  <SignalsCardListSkeleton count={3} />
                ) : orderedSignals.length === 0 ? (
                  <div className="fintech-card rounded-2xl py-6 px-10 sm:px-6 text-center">
                    <p className="text-[12.5px] font-bold">
                      Belum ada riwayat robot untuk periode ini.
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
                          className="w-full py-2.5 rounded-xl fintech-pill-inactive text-[11px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] cursor-pointer transition-colors"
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
              className="pointer-events-auto relative w-[52px] h-[52px] p-0 border-0 bg-transparent shadow-none flex items-center justify-center cursor-pointer active:scale-95 transition-transform focus:outline-none focus-visible:outline-none"
            >
              <span className="relative block w-full h-full pointer-events-none select-none">
                <img
                  src={masterfxRobot156}
                  srcSet={`${masterfxRobot104} 104w, ${masterfxRobot156} 156w, ${masterfxRobot208} 208w`}
                  sizes="52px"
                  width={52}
                  height={52}
                  decoding="sync"
                  alt="Karakter Anime Robot MasterFX"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain select-none pointer-events-none"
                />
                <span aria-hidden="true" className="mfx-robot-eyelid mfx-robot-eyelid-left" />
                <span aria-hidden="true" className="mfx-robot-eyelid mfx-robot-eyelid-right" />
              </span>
              {activeStrategyCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 z-10 min-w-[18px] h-[18px] px-1 rounded-full bg-[#ea580c] text-[#ffffff] border border-[#ffffff] dark:border-[#1e222d] text-[9.5px] font-mono-num font-bold flex items-center justify-center tabular-nums">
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
        subtitle={SIGNAL_INDICATOR_META[editingIndicator].shortTitle}
        symbols={symbolDropdownOptions}
        isLoading={isLoadingSymbols}
        selectedIds={[editingStrategySymbol.id]}
        defaultSymbolId={defaultSignalSymbolId}
        restoreSymbolCode={editingStrategySymbol.code}
        onSelectSingle={(sym) => handleSelectStrategySymbol(editingIndicator, sym)}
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
});
