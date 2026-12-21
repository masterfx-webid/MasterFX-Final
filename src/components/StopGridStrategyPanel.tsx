import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  History,
  Layers,
  Play,
  ShieldCheck,
  Square,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  InstitutionalSidewaysSensitivity,
  JournalAccountSession,
  JournalBrokerSymbol,
  JournalPendingOrder,
  JournalTrade,
  StopGridBotStrategyConfig,
  StopGridDirectionMode,
  SymbolInfo,
} from '../types';
import {
  getLiveQuoteForBrokerSymbol,
  resolveBrokerSymbolForStopGrid,
  stopGridBotService,
  StopGridExecutedTradeItem,
  StopGridStats,
} from '../services/stopGridBotService';
import { getPipMultiplier } from '../services/autoSignalEngine';
import { autoSignalService } from '../services/autoSignalService';
import {
  evaluateInstitutionalSidewaysGuard,
  getInstitutionalSpreadBaseline,
} from '../services/institutionalRobotGuard';
import { BTN_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import { NumberStepper } from './settings/SettingsControls';
import { PairIcon } from './PairIcon';
import { MasterFxBrandLogo } from './MasterFxBrandLogo';
import { IndicatorCardEquityGraph, IndicatorEquityPoint } from './IndicatorCardEquityGraph';
import { ProfessionalSelect } from './ProfessionalSelect';
import {
  StopGridHelpId,
  StopGridTooltipContext,
  StopGridTooltipPanel,
  StopGridTooltipTrigger,
} from './StopGridSettingTooltip';

function formatIndo(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return '0';
  const safeDec = Math.max(0, Math.min(6, decimals));
  const fixed = Math.abs(value).toFixed(safeDec);
  const [iPart, fPart] = fixed.split('.');
  const formattedInt = iPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const sign = value < 0 ? '-' : '';
  return fPart !== undefined ? `${sign}${formattedInt},${fPart}` : `${sign}${formattedInt}`;
}

function formatSignedPips(pips: number, decimals = 1): string {
  if (!Number.isFinite(pips) || Math.abs(pips) < 0.05) return '0';
  const abs = formatIndo(Math.abs(pips), decimals);
  return pips > 0 ? `+${abs}` : `-${abs}`;
}

function formatShortTime(epochSec: number): string {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return '-';
  const d = new Date(epochSec * 1000);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${dd}/${mm} ${hh}:${min}`;
}

function directionLabel(mode: StopGridDirectionMode): string {
  if (mode === 'straddle') return 'Dua Arah';
  if (mode === 'sell_only') return 'Sell Stop';
  return 'Buy Stop';
}

export interface StopGridStrategyCardProps {
  config: StopGridBotStrategyConfig;
  symbol: SymbolInfo;
  stats: StopGridStats;
  pendingCount: number;
  openCount: number;
  isMtConnected: boolean;
  onToggleEnabled: () => void;
  onOpenDetail: () => void;
}

export const StopGridStrategyCard: React.FC<StopGridStrategyCardProps> = ({
  config,
  symbol,
  stats,
  pendingCount,
  openCount,
  isMtConnected,
  onToggleEnabled,
  onOpenDetail,
}) => {
  const hasStats = isMtConnected && stats.totalClosed > 0;
  const isPositive = stats.netPips >= 0;

  const equityPoints: IndicatorEquityPoint[] = useMemo(() => {
    if (!hasStats) return [];
    return stats.equityCurve.map((pt) => ({
      index: pt.index,
      cumulativePips: pt.cumulativePips,
      deltaPips: pt.deltaPips,
      timestampSec: pt.timestampSec,
      signal: null,
    }));
  }, [hasStats, stats.equityCurve]);

  const activeGuardCount =
    (config.newsFilterEnabled ? 1 : 0) +
    (config.hmrFilterEnabled ? 1 : 0) +
    (config.spreadFilterEnabled ? 1 : 0) +
    (config.sidewaysFilterEnabled ? 1 : 0);

  const configSummary = [
    symbol.code,
    `${config.lotSize.toFixed(2)} lot × ${config.layerCount}`,
    directionLabel(config.directionMode),
    `Step ${config.layerStepPips}p`,
    config.initialSlPips > 0 ? `SL ${config.initialSlPips}p` : 'SL Off',
    config.trailingEnabled ? `Trail ${config.trailingDistancePips}p` : 'Trail Off',
  ].join(' · ');

  return (
    <div
      role="button"
      tabIndex={0}
      id="signal_bot_order_card_stop_grid"
      onClick={onOpenDetail}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenDetail();
        }
      }}
      className={`relative overflow-hidden group w-full flex flex-col gap-3 p-3.5 sm:p-4 rounded-2xl border transition-all cursor-pointer select-none ${
        config.enabled
          ? 'fintech-subcard border-[#ea580c]/45 dark:border-[#fb923c]/45'
          : 'fintech-subcard opacity-95 hover:opacity-100'
      }`}
    >
      {/* Header Row — symmetrical 2-line layout so title never truncates */}
      <div className="relative z-10 flex flex-col gap-1.5 min-w-0">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="h-5 px-1.5 rounded-md border border-[#089981]/35 bg-[#089981]/10 text-[#059669] dark:text-[#34d399] text-[9px] font-mono-num font-black uppercase tracking-wider inline-flex items-center justify-center shrink-0">
              ORDER
            </span>
            <span className="text-[9.5px] font-mono-num font-bold text-[#059669] dark:text-[#34d399] whitespace-nowrap">
              Tanpa Timeframe
            </span>
          </div>

          <div
            className="flex items-center gap-2 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <span
              className={`text-[9px] font-mono-num font-bold uppercase tracking-wider px-2 py-0.5 rounded-md border whitespace-nowrap leading-none ${
                config.enabled
                  ? 'border-[#ea580c]/30 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]'
                  : 'border-[#ded6c5] dark:border-[#342f2a] bg-[#f4efe4]/60 dark:bg-[#1c1915]/60 text-[#716d66] dark:text-[#8e8679]'
              }`}
            >
              {config.enabled ? 'Aktif' : 'Standby'}
            </span>
            <button
              type="button"
              id="btn_toggle_stop_grid_enabled"
              onClick={onToggleEnabled}
              title={config.enabled ? 'Nonaktifkan' : 'Aktifkan'}
              aria-label={`${config.enabled ? 'Nonaktifkan' : 'Aktifkan'} Breakout Stop Grid`}
              className={`relative w-9 h-5 p-0.5 rounded-full transition-colors cursor-pointer flex items-center border active:scale-95 ${
                config.enabled
                  ? 'bg-[#ea580c] border-[#ea580c]'
                  : 'bg-[#ded6c5] dark:bg-[#2a2622] border-[#d0c7b4] dark:border-[#3a342e]'
              }`}
            >
              <span
                className={`block w-3.5 h-3.5 rounded-full fintech-knob transition-transform transform ${
                  config.enabled ? 'translate-x-4' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        <h3
          className={`text-[14px] sm:text-[15px] font-mono-num font-black uppercase tracking-tight leading-snug ${
            config.enabled
              ? 'text-[#121110] dark:text-[#f5f2eb]'
              : 'text-[#544d42] dark:text-[#d6cfc4]'
          }`}
        >
          Breakout Stop Grid
        </h3>

        <p className="text-[10px] font-mono-num text-[#6a6358] dark:text-[#a69e91] tabular-nums leading-[1.45]">
          {configSummary}
        </p>
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[9.5px] font-mono-num">
          <span className="text-[#544d42] dark:text-[#a69e91] whitespace-nowrap">
            Eksekusi MetaTrader
          </span>
          <span aria-hidden="true" className="text-[#b8ae99] dark:text-[#4e473e]">·</span>
          <span
            className={`whitespace-nowrap ${
              activeGuardCount > 0
                ? 'text-[#059669] dark:text-[#34d399] font-bold'
                : 'text-[#716d66] dark:text-[#8e8679]'
            }`}
          >
            {activeGuardCount > 0 ? `Proteksi ${activeGuardCount}/4` : 'Proteksi Off'}
          </span>
          {(openCount > 0 || pendingCount > 0) && (
            <>
              <span aria-hidden="true" className="text-[#b8ae99] dark:text-[#4e473e]">·</span>
              <span className="font-bold text-[#ea580c] dark:text-[#fb923c] whitespace-nowrap">
                {openCount} Open / {pendingCount} Pending
              </span>
            </>
          )}
        </div>
      </div>

      {/* Real MT-Only Equity Graph */}
      <div className="relative z-10 rounded-xl border border-[#e5decb]/90 dark:border-[#2d2823] bg-[#faf7ef]/75 dark:bg-[#141210]/75 p-3 space-y-2 overflow-hidden">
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
              {hasStats ? `${formatSignedPips(stats.netPips, 1)}p` : '0p'}
            </span>
            {hasStats && (
              <span className="text-[10px] font-mono-num font-bold tabular-nums text-[#544d42] dark:text-[#a69e91] whitespace-nowrap">
                Exp {formatSignedPips(stats.expectancyPips, 1)}p
              </span>
            )}
          </div>
          <span className="text-[9.5px] font-mono-num font-bold text-[#544d42] dark:text-[#d6cfc4] tabular-nums leading-none whitespace-nowrap shrink-0">
            Real MT · {symbol.code}
          </span>
        </div>

        <div className="relative">
          <div
            aria-hidden="true"
            className="pointer-events-none select-none absolute top-0.5 left-1 z-10 opacity-[0.15] dark:opacity-[0.18]"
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
            points={equityPoints}
            netPips={stats.netPips}
            peakPips={stats.peakPips}
            emptyLabel={
              isMtConnected
                ? 'Belum ada eksekusi MetaTrader'
                : 'Hubungkan MetaTrader untuk hasil real'
            }
          />
        </div>
      </div>

      {/* 4-Column Real MT KPI Strip */}
      <div className="relative z-10 grid grid-cols-4 gap-2">
        <div className="rounded-xl border border-[#e5decb]/85 dark:border-[#2a2520]/85 bg-[#faf7ef]/55 dark:bg-[#191613]/55 px-1.5 py-2 text-center min-w-0">
          <span className="text-[8.5px] font-mono-num font-bold uppercase text-[#716d66] dark:text-[#8e8679] block leading-none">
            Win Rate
          </span>
          <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#121110] dark:text-[#f5f2eb] block mt-1.5 leading-none">
            {hasStats ? `${formatIndo(stats.winRate, 1)}%` : '--'}
          </span>
        </div>
        <div className="rounded-xl border border-[#e5decb]/85 dark:border-[#2a2520]/85 bg-[#faf7ef]/55 dark:bg-[#191613]/55 px-1.5 py-2 text-center min-w-0">
          <span className="text-[8.5px] font-mono-num font-bold uppercase text-[#716d66] dark:text-[#8e8679] block leading-none">
            Profit F.
          </span>
          <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#121110] dark:text-[#f5f2eb] block mt-1.5 leading-none">
            {hasStats ? formatIndo(stats.profitFactor, 2) : '--'}
          </span>
        </div>
        <div className="rounded-xl border border-[#e5decb]/85 dark:border-[#2a2520]/85 bg-[#faf7ef]/55 dark:bg-[#191613]/55 px-1.5 py-2 text-center min-w-0">
          <span className="text-[8.5px] font-mono-num font-bold uppercase text-[#716d66] dark:text-[#8e8679] block leading-none">
            TP / SL
          </span>
          <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#121110] dark:text-[#f5f2eb] block mt-1.5 leading-none">
            {hasStats ? `${stats.winCount}/${stats.lossCount}` : '0/0'}
          </span>
        </div>
        <div className="rounded-xl border border-[#e5decb]/85 dark:border-[#2a2520]/85 bg-[#faf7ef]/55 dark:bg-[#191613]/55 px-1.5 py-2 text-center min-w-0">
          <span className="text-[8.5px] font-mono-num font-bold uppercase text-[#716d66] dark:text-[#8e8679] block leading-none">
            Max DD
          </span>
          <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#e11d48] dark:text-[#fb7185] block mt-1.5 leading-none">
            {hasStats ? `-${formatIndo(stats.maxDrawdownPips, 0)}p` : '--'}
          </span>
        </div>
      </div>

      {/* Footer Affordance */}
      <div className="relative z-10 pt-2.5 border-t border-[#e5decb]/80 dark:border-[#2a2520]/80 flex items-center justify-between gap-2 text-[10px] font-mono-num font-bold text-[#716d66] dark:text-[#a69e91] group-hover:text-[#ea580c] dark:group-hover:text-[#fb923c] transition-colors">
        <span className="whitespace-nowrap">Grid · Trailing · Riwayat MT</span>
        <span className="inline-flex items-center gap-0.5 text-[#ea580c] dark:text-[#fb923c] shrink-0 whitespace-nowrap">
          <span>Detail</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </span>
      </div>
    </div>
  );
};

export interface StopGridStrategyDetailPageProps {
  config: StopGridBotStrategyConfig;
  symbol: SymbolInfo;
  brokerSymbols: JournalBrokerSymbol[];
  mtSession: JournalAccountSession | null;
  pendingOrders: JournalPendingOrder[];
  openTrades: JournalTrade[];
  closedTrades: StopGridExecutedTradeItem[];
  stats: StopGridStats;
  isDeploying: boolean;
  lastActionNote: string | null;
  onOpenSymbolPicker: () => void;
  onSaveAndBack: () => void;
}

type StopGridTab = 'orders' | 'trailing' | 'history';

export const StopGridStrategyDetailPage: React.FC<StopGridStrategyDetailPageProps> = ({
  config,
  symbol,
  brokerSymbols,
  mtSession,
  pendingOrders,
  openTrades,
  closedTrades,
  stats,
  isDeploying,
  lastActionNote,
  onOpenSymbolPicker,
  onSaveAndBack,
}) => {
  const [activeTab, setActiveTab] = useState<StopGridTab>('orders');
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [localToast, setLocalToast] = useState<string | null>(null);
  const [confirmCloseOpen, setConfirmCloseOpen] = useState(false);
  const confirmCloseTimerRef = useRef<number | null>(null);
  const [maxSpreadDraft, setMaxSpreadDraft] = useState<string>(() =>
    config.maxSpreadPips !== null && config.maxSpreadPips > 0 ? String(config.maxSpreadPips) : ''
  );
  const maxSpreadFocusedRef = useRef(false);
  const [sidewaysTick, setSidewaysTick] = useState(0);
  const [activeHelpId, setActiveHelpId] = useState<StopGridHelpId | null>(null);
  const toggleHelp = (id: StopGridHelpId) => {
    setActiveHelpId((prev) => (prev === id ? null : id));
  };

  useEffect(() => {
    return () => {
      if (confirmCloseTimerRef.current !== null) {
        window.clearTimeout(confirmCloseTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!maxSpreadFocusedRef.current) {
      setMaxSpreadDraft(
        config.maxSpreadPips !== null && config.maxSpreadPips > 0 ? String(config.maxSpreadPips) : ''
      );
    }
  }, [config.maxSpreadPips]);

  const isMtConnected = Boolean(mtSession);
  const isInvestor = Boolean(mtSession?.isInvestor);
  const canExecute = isMtConnected && !isInvestor;

  const resolvedBroker = useMemo(
    () => resolveBrokerSymbolForStopGrid(config.symbolId, brokerSymbols),
    [config.symbolId, brokerSymbols]
  );

  const liveQuote = useMemo(() => {
    if (!resolvedBroker) return null;
    return getLiveQuoteForBrokerSymbol(resolvedBroker.brokerSymbol, resolvedBroker.symbolCode);
  }, [resolvedBroker, openTrades.length, pendingOrders.length]);

  // Silently preload internal M5 candles for live sideways regime preview (no user timeframe selector)
  useEffect(() => {
    if (activeTab !== 'trailing' || !config.sidewaysFilterEnabled) return;
    let cancelled = false;
    const cached = autoSignalService.getCandlesForSignalOverlay(symbol.id, 300);
    if (cached.length >= 30) return;
    void autoSignalService
      .fetchCandlesForTimeframeIsolated(symbol, 300, false)
      .then((bars) => {
        if (!cancelled && Array.isArray(bars) && bars.length >= 30) {
          setSidewaysTick((t) => t + 1);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeTab, config.sidewaysFilterEnabled, symbol]);

  const spreadBaseline = useMemo(
    () => getInstitutionalSpreadBaseline(resolvedBroker?.symbolCode || symbol.code, symbol.category),
    [resolvedBroker?.symbolCode, symbol.code, symbol.category]
  );
  const activeMaxSpreadPips =
    config.maxSpreadPips !== null && config.maxSpreadPips > 0
      ? config.maxSpreadPips
      : spreadBaseline.autoMaxPips;
  const liveSpreadPips = liveQuote?.spreadPips ?? null;
  const isLiveSpreadWide =
    liveSpreadPips !== null && config.spreadFilterEnabled && liveSpreadPips > activeMaxSpreadPips;

  const liveSidewaysCheck = useMemo(() => {
    void sidewaysTick;
    if (!config.sidewaysFilterEnabled) return null;
    const bars = autoSignalService.getCandlesForSignalOverlay(symbol.id, 300);
    return evaluateInstitutionalSidewaysGuard({
      symbolCode: resolvedBroker?.symbolCode || symbol.code,
      candles: bars,
      rules: {
        sidewaysFilterEnabled: config.sidewaysFilterEnabled,
        sidewaysSensitivity: config.sidewaysSensitivity,
      },
    });
  }, [
    sidewaysTick,
    config.sidewaysFilterEnabled,
    config.sidewaysSensitivity,
    symbol.id,
    symbol.code,
    resolvedBroker?.symbolCode,
  ]);

  const activeGuardsList = [
    config.newsFilterEnabled ? 'News' : null,
    config.hmrFilterEnabled ? 'HMR' : null,
    config.spreadFilterEnabled ? 'Spread' : null,
    config.sidewaysFilterEnabled ? 'Sideways' : null,
  ].filter(Boolean) as string[];
  const newsMinuteOptions = [5, 10, 15, 30, 45, 60, 90, 120];
  const spreadPresets = [2.0, 3.5, 5.0, 8.0];
  const sidewaysSensitivityLabel =
    config.sidewaysSensitivity === 'strict'
      ? 'Ketat'
      : config.sidewaysSensitivity === 'relaxed'
        ? 'Longgar'
        : 'Seimbang';

  const previewLadder = useMemo(() => {
    const code = resolvedBroker?.symbolCode || symbol.code;
    const digits = liveQuote?.digits ?? symbol.decimals ?? 2;
    const pipSize = getPipMultiplier(
      code,
      digits,
      symbol.pipSize,
      symbol.category,
      liveQuote?.bid ?? undefined
    );
    const refBid = liveQuote?.bid ?? null;
    const refAsk = liveQuote?.ask ?? null;
    if (!refBid || !refAsk || !Number.isFinite(pipSize) || pipSize <= 0) return [];

    const rows: Array<{
      side: 'BUY_STOP' | 'SELL_STOP';
      layer: number;
      price: string;
      sl: string;
      tp: string;
    }> = [];

    if (config.directionMode === 'buy_only' || config.directionMode === 'straddle') {
      for (let i = config.layerCount; i >= 1; i--) {
        const off = config.startOffsetPips + (i - 1) * config.layerStepPips;
        const entry = refAsk + off * pipSize;
        rows.push({
          side: 'BUY_STOP',
          layer: i,
          price: entry.toFixed(digits),
          sl: config.initialSlPips > 0 ? (entry - config.initialSlPips * pipSize).toFixed(digits) : 'OFF',
          tp: config.takeProfitPips > 0 ? (entry + config.takeProfitPips * pipSize).toFixed(digits) : 'TRAIL',
        });
      }
    }
    if (config.directionMode === 'sell_only' || config.directionMode === 'straddle') {
      for (let i = 1; i <= config.layerCount; i++) {
        const off = config.startOffsetPips + (i - 1) * config.layerStepPips;
        const entry = refBid - off * pipSize;
        rows.push({
          side: 'SELL_STOP',
          layer: i,
          price: entry.toFixed(digits),
          sl: config.initialSlPips > 0 ? (entry + config.initialSlPips * pipSize).toFixed(digits) : 'OFF',
          tp: config.takeProfitPips > 0 ? (entry - config.takeProfitPips * pipSize).toFixed(digits) : 'TRAIL',
        });
      }
    }
    return rows;
  }, [config, resolvedBroker, symbol, liveQuote]);

  const update = (partial: Partial<StopGridBotStrategyConfig>) => {
    stopGridBotService.updateConfig(partial);
  };

  const handleManualDeploy = async () => {
    setActionBusy('deploy');
    setLocalToast(null);
    try {
      const res = await stopGridBotService.deployGridNow();
      setLocalToast(res.message);
    } finally {
      setActionBusy(null);
    }
  };

  const handleCancelPending = async () => {
    setActionBusy('cancel');
    setLocalToast(null);
    try {
      const res = await stopGridBotService.cancelAllPending();
      setLocalToast(res.message);
    } finally {
      setActionBusy(null);
    }
  };

  const handleCloseAllOpen = async () => {
    if (openTrades.length === 0) return;
    if (!confirmCloseOpen) {
      setConfirmCloseOpen(true);
      if (confirmCloseTimerRef.current !== null) {
        window.clearTimeout(confirmCloseTimerRef.current);
      }
      confirmCloseTimerRef.current = window.setTimeout(() => {
        setConfirmCloseOpen(false);
        confirmCloseTimerRef.current = null;
      }, 4500);
      return;
    }
    if (confirmCloseTimerRef.current !== null) {
      window.clearTimeout(confirmCloseTimerRef.current);
      confirmCloseTimerRef.current = null;
    }
    setConfirmCloseOpen(false);
    setActionBusy('close');
    setLocalToast(null);
    try {
      const res = await stopGridBotService.closeAllOpen();
      setLocalToast(res.message);
    } finally {
      setActionBusy(null);
    }
  };

  const gridProfiles: Array<{
    id: 'scalp' | 'intraday' | 'swing';
    label: string;
    patch: Partial<StopGridBotStrategyConfig>;
  }> = [
    {
      id: 'scalp',
      label: 'Scalping',
      patch: {
        layerCount: 3,
        startOffsetPips: 6,
        layerStepPips: 4,
        initialSlPips: 18,
        takeProfitPips: 60,
        breakevenEnabled: true,
        breakevenTriggerPips: 20,
        breakevenLockPips: 5,
        trailingEnabled: true,
        trailingStartPips: 25,
        trailingDistancePips: 20,
        trailingStepPips: 3,
      },
    },
    {
      id: 'intraday',
      label: 'Intraday',
      patch: {
        layerCount: 5,
        startOffsetPips: 10,
        layerStepPips: 7,
        initialSlPips: 25,
        takeProfitPips: 150,
        breakevenEnabled: true,
        breakevenTriggerPips: 35,
        breakevenLockPips: 8,
        trailingEnabled: true,
        trailingStartPips: 45,
        trailingDistancePips: 45,
        trailingStepPips: 5,
      },
    },
    {
      id: 'swing',
      label: 'Swing',
      patch: {
        layerCount: 5,
        startOffsetPips: 20,
        layerStepPips: 15,
        initialSlPips: 50,
        takeProfitPips: 300,
        breakevenEnabled: true,
        breakevenTriggerPips: 70,
        breakevenLockPips: 15,
        trailingEnabled: true,
        trailingStartPips: 90,
        trailingDistancePips: 65,
        trailingStepPips: 10,
      },
    },
  ];

  const activeProfileId = gridProfiles.find((p) => {
    const k = p.patch;
    return (
      config.layerCount === k.layerCount &&
      config.startOffsetPips === k.startOffsetPips &&
      config.layerStepPips === k.layerStepPips &&
      config.initialSlPips === k.initialSlPips &&
      config.takeProfitPips === k.takeProfitPips
    );
  })?.id;

  const sideMultiplier = config.directionMode === 'straddle' ? 2 : 1;
  const totalOrdersCount = config.layerCount * sideMultiplier;
  const totalLotExposure = config.lotSize * totalOrdersCount;
  const maxOffsetPips = config.startOffsetPips + Math.max(0, config.layerCount - 1) * config.layerStepPips;
  const rrRatioLabel =
    config.initialSlPips > 0 && config.takeProfitPips > 0
      ? `1:${(config.takeProfitPips / config.initialSlPips).toFixed(1)}`
      : config.takeProfitPips === 0 && config.trailingEnabled
        ? 'Trail'
        : 'Manual';
  const totalSideSlPips = config.initialSlPips > 0 ? config.layerCount * config.initialSlPips : 0;
  const trailingFirstLockPips = config.trailingStartPips - config.trailingDistancePips;
  const buyPreviewRows = previewLadder.filter((r) => r.side === 'BUY_STOP');
  const sellPreviewRows = previewLadder.filter((r) => r.side === 'SELL_STOP');
  const priceDigits = liveQuote?.digits ?? symbol.decimals ?? 2;
  const feedbackMessage = localToast || lastActionNote;

  const tooltipContext: StopGridTooltipContext = {
    symbolCode: resolvedBroker?.brokerSymbol || symbol.code,
    liveSpreadPips,
    activeMaxSpreadPips,
    isLiveSpreadWide,
    openCount: openTrades.length,
    pendingCount: pendingOrders.length,
    canExecute,
    isMtConnected,
    activeGuardsCount: activeGuardsList.length,
  };

  const renderSwitch = (
    label: string,
    description: string,
    checked: boolean,
    onChange: (next: boolean) => void,
    withBorder = false,
    helpId?: StopGridHelpId
  ) => (
    <div
      className={`flex flex-col ${
        withBorder ? 'border-t border-[#ebe3d4] dark:border-[#2a2520]' : ''
      }`}
    >
      <div className="flex items-center justify-between gap-3 py-2.5">
        <div className="min-w-0 flex-1 pr-1">
          <div className="flex items-center flex-wrap gap-1.5 text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
            <span>{label}</span>
            {helpId && (
              <StopGridTooltipTrigger
                id={helpId}
                label={label}
                activeHelpId={activeHelpId}
                onToggle={toggleHelp}
              />
            )}
          </div>
          <div className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
            {description}
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={checked}
          onClick={() => onChange(!checked)}
          className={`relative w-10 h-6 p-0.5 rounded-full transition-colors cursor-pointer flex items-center border shrink-0 active:scale-95 ${
            checked
              ? 'bg-[#ea580c] border-[#ea580c]'
              : 'bg-[#ded6c5] dark:bg-[#2a2622] border-[#d0c7b4] dark:border-[#3a342e]'
          }`}
        >
          <span
            className={`block w-4 h-4 rounded-full fintech-knob transition-transform transform ${
              checked ? 'translate-x-4' : 'translate-x-0'
            }`}
          />
        </button>
      </div>
      {helpId && (
        <StopGridTooltipPanel
          id={helpId}
          activeHelpId={activeHelpId}
          config={config}
          ctx={tooltipContext}
          onClose={() => setActiveHelpId(null)}
          className="mb-2.5"
        />
      )}
    </div>
  );

  const tabItems: Array<{ id: StopGridTab; label: string; icon: React.FC<{ className?: string }> }> = [
    { id: 'orders', label: 'Order & Layer', icon: Layers },
    { id: 'trailing', label: 'Trailing & Guard', icon: ShieldCheck },
    { id: 'history', label: 'Riwayat MT', icon: History },
  ];

  const hasClosedHistory = isMtConnected && stats.totalClosed > 0;

  return (
    <div className="flex flex-col gap-3 text-xs">
      {/* 3-Tab Switcher — symmetrical, non-truncating on mobile */}
      <nav
        aria-label="Pengaturan Breakout Stop Grid"
        className="fintech-card rounded-full p-[5px] grid grid-cols-3 gap-1"
      >
        {tabItems.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              id={`tab_stop_grid_${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              className={`min-h-[38px] px-1.5 sm:px-2.5 rounded-full flex items-center justify-center gap-1 sm:gap-1.5 font-sans text-[10.5px] sm:text-xs font-bold whitespace-nowrap transition-all cursor-pointer active:scale-[0.98] ${
                active
                  ? 'bg-[#ea580c] text-[#faf7ef] shadow-xs'
                  : 'text-[#544d42] dark:text-[#a69e91] hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Dismissible Execution Status Feedback */}
      {feedbackMessage && (
        <div className="rounded-xl border border-[#ea580c]/30 bg-[#ea580c]/8 px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-mono-num text-[#c2410c] dark:text-[#fdba74] leading-snug">
          <span className="min-w-0 flex-1">{feedbackMessage}</span>
          <button
            type="button"
            aria-label="Tutup pesan"
            onClick={() => {
              setLocalToast(null);
              stopGridBotService.clearActionNote();
            }}
            className="w-6 h-6 rounded-full hover:bg-[#ea580c]/15 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeTab === 'orders' && (
        <div className="flex flex-col gap-3">
          {/* Card 1: Pair & Direction Mode */}
          <section className="fintech-card rounded-2xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-[11px] font-mono-num font-black uppercase tracking-[0.12em] text-[#716d66] dark:text-[#a69e91]">
                  PAIR &amp; ARAH GRID
                </h2>
                <StopGridTooltipTrigger
                  id="pair_direction"
                  label="Pair & Arah Grid"
                  activeHelpId={activeHelpId}
                  onToggle={toggleHelp}
                />
              </div>
              {liveQuote && (
                <span className="text-[10px] font-mono-num font-bold text-[#059669] dark:text-[#34d399] tabular-nums whitespace-nowrap">
                  Spread {liveQuote.spreadPips}p
                </span>
              )}
            </div>
            <StopGridTooltipPanel
              id="pair_direction"
              activeHelpId={activeHelpId}
              config={config}
              ctx={tooltipContext}
              onClose={() => setActiveHelpId(null)}
            />

            <button
              type="button"
              id="btn_stop_grid_select_symbol"
              onClick={onOpenSymbolPicker}
              className="w-full h-11 px-3.5 rounded-xl bg-[#f7f3ea]/85 dark:bg-[#191613] border border-[#dfd7c7] dark:border-[#2f2a24] hover:border-[#ea580c] flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <PairIcon symbol={symbol} size="sm" className="shrink-0" />
                <span className="flex flex-col min-w-0">
                  <span className="text-[12px] font-mono-num font-bold text-[#18140f] dark:text-[#f5f2eb] leading-tight truncate">
                    {resolvedBroker?.brokerSymbol || symbol.code}
                  </span>
                  {liveQuote && (
                    <span className="text-[9.5px] font-mono-num text-[#716d66] dark:text-[#a69e91] tabular-nums leading-tight">
                      Bid {liveQuote.bid.toFixed(priceDigits)} · Ask {liveQuote.ask.toFixed(priceDigits)}
                    </span>
                  )}
                </span>
              </span>
              <ChevronRight className="w-4 h-4 text-[#716d66] shrink-0" />
            </button>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'buy_only', label: 'Buy Stop' },
                  { id: 'sell_only', label: 'Sell Stop' },
                  { id: 'straddle', label: 'Dua Arah' },
                ] as Array<{ id: StopGridDirectionMode; label: string }>
              ).map((opt) => {
                const active = config.directionMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => update({ directionMode: opt.id })}
                    className={`h-9 rounded-full border text-[11px] font-mono-num font-bold whitespace-nowrap cursor-pointer transition-all active:scale-95 ${
                      active
                        ? BTN_ACTIVE_FINTECH
                        : 'fintech-pill-inactive text-[#544d42] dark:text-[#a69e91]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {/* Compact 4-Column Exposure Summary */}
            <div className="grid grid-cols-4 gap-1.5 pt-2 border-t border-[#ebe3d4] dark:border-[#2a2520]">
              <div className="rounded-xl border border-[#e5decb]/85 dark:border-[#2a2520]/85 bg-[#faf7ef]/65 dark:bg-[#191613]/65 px-1.5 py-2 text-center min-w-0">
                <span className="text-[8.5px] font-mono-num font-bold uppercase text-[#716d66] dark:text-[#8e8679] block leading-none whitespace-nowrap">
                  Order
                </span>
                <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#121110] dark:text-[#f5f2eb] block mt-1 leading-none whitespace-nowrap">
                  {totalOrdersCount}
                </span>
              </div>
              <div className="rounded-xl border border-[#e5decb]/85 dark:border-[#2a2520]/85 bg-[#faf7ef]/65 dark:bg-[#191613]/65 px-1.5 py-2 text-center min-w-0">
                <span className="text-[8.5px] font-mono-num font-bold uppercase text-[#716d66] dark:text-[#8e8679] block leading-none whitespace-nowrap">
                  Total Lot
                </span>
                <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#121110] dark:text-[#f5f2eb] block mt-1 leading-none whitespace-nowrap">
                  {totalLotExposure.toFixed(2)}
                </span>
              </div>
              <div className="rounded-xl border border-[#e5decb]/85 dark:border-[#2a2520]/85 bg-[#faf7ef]/65 dark:bg-[#191613]/65 px-1.5 py-2 text-center min-w-0">
                <span className="text-[8.5px] font-mono-num font-bold uppercase text-[#716d66] dark:text-[#8e8679] block leading-none whitespace-nowrap">
                  Rentang
                </span>
                <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#121110] dark:text-[#f5f2eb] block mt-1 leading-none whitespace-nowrap">
                  {config.startOffsetPips}–{maxOffsetPips}p
                </span>
              </div>
              <div className="rounded-xl border border-[#e5decb]/85 dark:border-[#2a2520]/85 bg-[#faf7ef]/65 dark:bg-[#191613]/65 px-1.5 py-2 text-center min-w-0">
                <span className="text-[8.5px] font-mono-num font-bold uppercase text-[#716d66] dark:text-[#8e8679] block leading-none whitespace-nowrap">
                  R:R
                </span>
                <span className="text-[11.5px] font-mono-num font-extrabold tabular-nums text-[#059669] dark:text-[#34d399] block mt-1 leading-none whitespace-nowrap">
                  {rrRatioLabel}
                </span>
              </div>
            </div>
          </section>

          {/* Card 2: Professional Grid Parameters & Quick Profiles */}
          <section className="fintech-card rounded-2xl p-4 flex flex-col gap-3">
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h2 className="text-[11px] font-mono-num font-black uppercase tracking-[0.12em] text-[#716d66] dark:text-[#a69e91]">
                    PARAMETER GRID
                  </h2>
                  <StopGridTooltipTrigger
                    id="grid_profile"
                    label="Parameter Grid"
                    activeHelpId={activeHelpId}
                    onToggle={toggleHelp}
                  />
                </div>
                <span className="text-[10px] font-mono-num font-bold text-[#716d66] dark:text-[#a69e91] tabular-nums whitespace-nowrap">
                  {totalSideSlPips > 0 ? `SL/Sisi ${totalSideSlPips}p` : 'SL Nonaktif'}
                </span>
              </div>
              <StopGridTooltipPanel
                id="grid_profile"
                activeHelpId={activeHelpId}
                config={config}
                ctx={tooltipContext}
                onClose={() => setActiveHelpId(null)}
              />

              <div className="grid grid-cols-3 gap-1.5">
                {gridProfiles.map((profile) => {
                  const selected = activeProfileId === profile.id;
                  return (
                    <button
                      key={profile.id}
                      type="button"
                      onClick={() => update(profile.patch)}
                      className={`h-8 rounded-lg border text-[10.5px] font-mono-num font-bold whitespace-nowrap cursor-pointer transition-all active:scale-95 ${
                        selected
                          ? BTN_ACTIVE_FINTECH
                          : 'fintech-pill-inactive text-[#544d42] dark:text-[#d6cfc4]'
                      }`}
                    >
                      {profile.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col divide-y divide-[#ebe3d4] dark:divide-[#2a2520] border-t border-[#ebe3d4] dark:border-[#2a2520]">
              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1 pr-1">
                    <div className="flex items-center flex-wrap gap-1.5 text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                      <span>Lot per Layer</span>
                      <StopGridTooltipTrigger
                        id="lot_size"
                        label="Lot per Layer"
                        activeHelpId={activeHelpId}
                        onToggle={toggleHelp}
                      />
                    </div>
                    <div className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                      Ukuran posisi tiap order stop.
                    </div>
                  </div>
                  <NumberStepper
                    min={0.01}
                    max={50}
                    step={0.01}
                    value={config.lotSize}
                    onChange={(v) => update({ lotSize: Number(v.toFixed(2)) })}
                    className="w-[118px] sm:w-[126px] shrink-0"
                  />
                </div>
                <StopGridTooltipPanel
                  id="lot_size"
                  activeHelpId={activeHelpId}
                  config={config}
                  ctx={tooltipContext}
                  onClose={() => setActiveHelpId(null)}
                  className="mb-2.5"
                />
              </div>

              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1 pr-1">
                    <div className="flex items-center flex-wrap gap-1.5 text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                      <span>Jumlah Layer</span>
                      <StopGridTooltipTrigger
                        id="layer_count"
                        label="Jumlah Layer"
                        activeHelpId={activeHelpId}
                        onToggle={toggleHelp}
                      />
                    </div>
                    <div className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                      Order per sisi (1–10 layer).
                    </div>
                  </div>
                  <NumberStepper
                    min={1}
                    max={10}
                    step={1}
                    value={config.layerCount}
                    onChange={(v) => update({ layerCount: Math.round(v) })}
                    className="w-[118px] sm:w-[126px] shrink-0"
                  />
                </div>
                <StopGridTooltipPanel
                  id="layer_count"
                  activeHelpId={activeHelpId}
                  config={config}
                  ctx={tooltipContext}
                  onClose={() => setActiveHelpId(null)}
                  className="mb-2.5"
                />
              </div>

              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1 pr-1">
                    <div className="flex items-center flex-wrap gap-1.5 text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                      <span>Jarak Awal (Pips)</span>
                      <StopGridTooltipTrigger
                        id="start_offset"
                        label="Jarak Awal (Pips)"
                        activeHelpId={activeHelpId}
                        onToggle={toggleHelp}
                      />
                    </div>
                    <div className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                      Offset layer #1 dari harga pasar.
                    </div>
                  </div>
                  <NumberStepper
                    min={1}
                    max={300}
                    step={1}
                    value={config.startOffsetPips}
                    onChange={(v) => update({ startOffsetPips: v })}
                    className="w-[118px] sm:w-[126px] shrink-0"
                  />
                </div>
                <StopGridTooltipPanel
                  id="start_offset"
                  activeHelpId={activeHelpId}
                  config={config}
                  ctx={tooltipContext}
                  onClose={() => setActiveHelpId(null)}
                  className="mb-2.5"
                />
              </div>

              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1 pr-1">
                    <div className="flex items-center flex-wrap gap-1.5 text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                      <span>Jarak Layer (Pips)</span>
                      <StopGridTooltipTrigger
                        id="layer_step"
                        label="Jarak Layer (Pips)"
                        activeHelpId={activeHelpId}
                        onToggle={toggleHelp}
                      />
                    </div>
                    <div className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                      Spasi antar order berurutan.
                    </div>
                  </div>
                  <NumberStepper
                    min={1}
                    max={150}
                    step={1}
                    value={config.layerStepPips}
                    onChange={(v) => update({ layerStepPips: v })}
                    className="w-[118px] sm:w-[126px] shrink-0"
                  />
                </div>
                <StopGridTooltipPanel
                  id="layer_step"
                  activeHelpId={activeHelpId}
                  config={config}
                  ctx={tooltipContext}
                  onClose={() => setActiveHelpId(null)}
                  className="mb-2.5"
                />
              </div>

              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1 pr-1">
                    <div className="flex items-center flex-wrap gap-1.5 text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                      <span>Initial SL (Pips)</span>
                      <StopGridTooltipTrigger
                        id="initial_sl"
                        label="Initial SL (Pips)"
                        activeHelpId={activeHelpId}
                        onToggle={toggleHelp}
                      />
                    </div>
                    <div className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                      Stop Loss awal (0 = nonaktif).
                    </div>
                  </div>
                  <NumberStepper
                    min={0}
                    max={500}
                    step={1}
                    value={config.initialSlPips}
                    onChange={(v) => update({ initialSlPips: v })}
                    className="w-[118px] sm:w-[126px] shrink-0"
                  />
                </div>
                <StopGridTooltipPanel
                  id="initial_sl"
                  activeHelpId={activeHelpId}
                  config={config}
                  ctx={tooltipContext}
                  onClose={() => setActiveHelpId(null)}
                  className="mb-2.5"
                />
              </div>

              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1 pr-1">
                    <div className="flex items-center flex-wrap gap-1.5 text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                      <span>Take Profit (Pips)</span>
                      <StopGridTooltipTrigger
                        id="take_profit"
                        label="Take Profit (Pips)"
                        activeHelpId={activeHelpId}
                        onToggle={toggleHelp}
                      />
                    </div>
                    <div className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                      Target TP (0 = ikut trailing).
                    </div>
                  </div>
                  <NumberStepper
                    min={0}
                    max={2000}
                    step={5}
                    value={config.takeProfitPips}
                    onChange={(v) => update({ takeProfitPips: v })}
                    className="w-[118px] sm:w-[126px] shrink-0"
                  />
                </div>
                <StopGridTooltipPanel
                  id="take_profit"
                  activeHelpId={activeHelpId}
                  config={config}
                  ctx={tooltipContext}
                  onClose={() => setActiveHelpId(null)}
                  className="mb-2.5"
                />
              </div>
            </div>
          </section>

          {/* Card 3: Aligned Live Pending Ladder Table */}
          {previewLadder.length > 0 && liveQuote && (
            <section className="fintech-card rounded-2xl p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h2 className="text-[11px] font-mono-num font-black uppercase tracking-[0.12em] text-[#716d66] dark:text-[#a69e91]">
                    SIMULASI HARGA LIVE
                  </h2>
                  <StopGridTooltipTrigger
                    id="live_ladder"
                    label="Simulasi Harga Live"
                    activeHelpId={activeHelpId}
                    onToggle={toggleHelp}
                  />
                </div>
                <span className="text-[10px] font-mono-num font-bold text-[#544d42] dark:text-[#a69e91] whitespace-nowrap">
                  {config.lotSize.toFixed(2)} lot/layer
                </span>
              </div>
              <StopGridTooltipPanel
                id="live_ladder"
                activeHelpId={activeHelpId}
                config={config}
                ctx={tooltipContext}
                onClose={() => setActiveHelpId(null)}
              />

              <div className="grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,0.9fr)] gap-1.5 px-2.5 text-[9px] font-mono-num font-bold uppercase tracking-wider text-[#716d66] dark:text-[#8e8679]">
                <span>Order</span>
                <span className="text-right">Trigger</span>
                <span className="text-right">SL</span>
                <span className="text-right">TP</span>
              </div>

              <div className="space-y-1">
                {buyPreviewRows.map((row) => (
                  <div
                    key={`${row.side}_${row.layer}`}
                    className="fintech-subcard rounded-lg px-2.5 py-1.5 grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,0.9fr)] gap-1.5 items-center text-[10px] sm:text-[10.5px] font-mono-num tabular-nums"
                  >
                    <span className="font-bold text-[#059669] dark:text-[#34d399] whitespace-nowrap">
                      BUY STOP #{row.layer}
                    </span>
                    <span className="text-right font-bold text-[#121110] dark:text-[#f5f2eb] whitespace-nowrap">
                      {row.price}
                    </span>
                    <span className="text-right text-[#716d66] dark:text-[#a69e91] whitespace-nowrap">
                      {row.sl}
                    </span>
                    <span className="text-right text-[#716d66] dark:text-[#a69e91] whitespace-nowrap">
                      {row.tp}
                    </span>
                  </div>
                ))}

                {/* Current Live Spread Midpoint */}
                <div className="rounded-lg border border-dashed border-[#ea580c]/40 bg-[#ea580c]/6 px-2.5 py-1.5 flex items-center justify-between gap-2 text-[9.5px] sm:text-[10px] font-mono-num tabular-nums">
                  <span className="font-bold uppercase tracking-wider text-[#c2410c] dark:text-[#fb923c] whitespace-nowrap">
                    Harga Live
                  </span>
                  <span className="font-bold text-[#121110] dark:text-[#f5f2eb] whitespace-nowrap">
                    {liveQuote.bid.toFixed(priceDigits)} / {liveQuote.ask.toFixed(priceDigits)}
                  </span>
                  <span className="font-bold text-[#c2410c] dark:text-[#fb923c] whitespace-nowrap">
                    {liveQuote.spreadPips}p
                  </span>
                </div>

                {sellPreviewRows.map((row) => (
                  <div
                    key={`${row.side}_${row.layer}`}
                    className="fintech-subcard rounded-lg px-2.5 py-1.5 grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,0.9fr)] gap-1.5 items-center text-[10px] sm:text-[10.5px] font-mono-num tabular-nums"
                  >
                    <span className="font-bold text-[#e11d48] dark:text-[#fb7185] whitespace-nowrap">
                      SELL STOP #{row.layer}
                    </span>
                    <span className="text-right font-bold text-[#121110] dark:text-[#f5f2eb] whitespace-nowrap">
                      {row.price}
                    </span>
                    <span className="text-right text-[#716d66] dark:text-[#a69e91] whitespace-nowrap">
                      {row.sl}
                    </span>
                    <span className="text-right text-[#716d66] dark:text-[#a69e91] whitespace-nowrap">
                      {row.tp}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Card 4: Direct Execution Controls (MetaTrader Only) */}
          <section className="fintech-card rounded-2xl p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-[11px] font-mono-num font-black uppercase tracking-[0.12em] text-[#716d66] dark:text-[#a69e91]">
                  EKSEKUSI METATRADER
                </h2>
                <StopGridTooltipTrigger
                  id="mt_execution"
                  label="Eksekusi MetaTrader"
                  activeHelpId={activeHelpId}
                  onToggle={toggleHelp}
                />
              </div>
              <span
                className={`px-2 py-0.5 rounded-md text-[9.5px] font-mono-num font-bold whitespace-nowrap ${
                  canExecute
                    ? 'bg-[#059669]/12 text-[#047857] dark:bg-[#34d399]/15 dark:text-[#34d399]'
                    : isMtConnected
                      ? 'bg-[#d97706]/12 text-[#9a5400] dark:bg-[#f59e0b]/15 dark:text-[#ffb454]'
                      : 'bg-[#e7e1d4]/75 text-[#6d665c] dark:bg-[#231f1b] dark:text-[#a69e91]'
                }`}
              >
                {canExecute ? 'Siap Eksekusi' : isMtConnected ? 'Read-Only' : 'Offline'}
              </span>
            </div>
            <StopGridTooltipPanel
              id="mt_execution"
              activeHelpId={activeHelpId}
              config={config}
              ctx={tooltipContext}
              onClose={() => setActiveHelpId(null)}
            />

            <button
              type="button"
              id="btn_stop_grid_deploy_now"
              disabled={!canExecute || isDeploying || actionBusy !== null}
              onClick={() => void handleManualDeploy()}
              className={`w-full h-11 px-4 rounded-full text-[11.5px] font-mono-num font-extrabold uppercase tracking-wide flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 ${BTN_PRIMARY_FINTECH}`}
            >
              <Play className="w-3.5 h-3.5 shrink-0" />
              <span>{isDeploying || actionBusy === 'deploy' ? 'Memasang Grid...' : 'Pasang Grid Sekarang'}</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                id="btn_stop_grid_cancel_pending"
                disabled={!canExecute || actionBusy !== null || pendingOrders.length === 0}
                onClick={() => void handleCancelPending()}
                className="h-10 px-2.5 rounded-full fintech-pill-inactive text-[10.5px] sm:text-[11px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45"
              >
                <XCircle className="w-3.5 h-3.5 shrink-0 text-[#ea580c]" />
                <span>Batal Pending ({pendingOrders.length})</span>
              </button>

              <button
                type="button"
                id="btn_stop_grid_close_open"
                disabled={!canExecute || actionBusy !== null || openTrades.length === 0}
                onClick={() => void handleCloseAllOpen()}
                className={`h-10 px-2.5 rounded-full border text-[10.5px] sm:text-[11px] font-mono-num font-bold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-45 transition-colors ${
                  confirmCloseOpen
                    ? 'border-[#e11d48] bg-[#e11d48] text-white'
                    : 'border-[#e11d48]/35 bg-[#e11d48]/10 text-[#be123c] dark:text-[#fda4af]'
                }`}
              >
                <Square className="w-3.5 h-3.5 shrink-0" />
                <span>{confirmCloseOpen ? 'Yakin Tutup?' : `Tutup Posisi (${openTrades.length})`}</span>
              </button>
            </div>

            {!canExecute && (
              <p className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug">
                {isMtConnected
                  ? 'Akun MetaTrader menggunakan password Investor (Read-Only). Gunakan Trading Password untuk eksekusi.'
                  : 'Hubungkan akun MetaTrader di Pengaturan Bot untuk memasang & mengelola order grid.'}
              </p>
            )}
          </section>
        </div>
      )}

      {activeTab === 'trailing' && (
        <div className="flex flex-col gap-3">
          {/* Card 1: Breakeven Otomatis */}
          <section className="fintech-card rounded-2xl p-4 flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-[11px] font-mono-num font-black uppercase tracking-[0.12em] text-[#716d66] dark:text-[#a69e91]">
                  BREAKEVEN OTOMATIS
                </h2>
                <StopGridTooltipTrigger
                  id="breakeven"
                  label="Breakeven Otomatis"
                  activeHelpId={activeHelpId}
                  onToggle={toggleHelp}
                />
              </div>
              {config.breakevenEnabled && (
                <span className="text-[10px] font-mono-num font-bold text-[#059669] dark:text-[#34d399] tabular-nums whitespace-nowrap">
                  +{config.breakevenTriggerPips}p → +{config.breakevenLockPips}p
                </span>
              )}
            </div>
            <StopGridTooltipPanel
              id="breakeven"
              activeHelpId={activeHelpId}
              config={config}
              ctx={tooltipContext}
              onClose={() => setActiveHelpId(null)}
              className="mb-1.5"
            />

            {renderSwitch(
              'Aktifkan Breakeven',
              'Geser SL ke titik aman setelah profit menyentuh trigger.',
              config.breakevenEnabled,
              (v) => update({ breakevenEnabled: v })
            )}

            {config.breakevenEnabled && (
              <div className="flex flex-col divide-y divide-[#ebe3d4] dark:divide-[#2a2520] border-t border-[#ebe3d4] dark:border-[#2a2520]">
                <div className="flex flex-col">
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1 pr-1">
                      <div className="flex items-center flex-wrap gap-1.5 text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                        <span>Trigger BE (Pips)</span>
                        <StopGridTooltipTrigger
                          id="be_trigger"
                          label="Trigger BE (Pips)"
                          activeHelpId={activeHelpId}
                          onToggle={toggleHelp}
                        />
                      </div>
                      <div className="text-[10.5px] text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                        Profit minimum aktivasi breakeven.
                      </div>
                    </div>
                    <NumberStepper
                      min={2}
                      max={500}
                      step={1}
                      value={config.breakevenTriggerPips}
                      onChange={(v) => update({ breakevenTriggerPips: v })}
                      className="w-[118px] sm:w-[126px] shrink-0"
                    />
                  </div>
                  <StopGridTooltipPanel
                    id="be_trigger"
                    activeHelpId={activeHelpId}
                    config={config}
                    ctx={tooltipContext}
                    onClose={() => setActiveHelpId(null)}
                    className="mb-2.5"
                  />
                </div>

                <div className="flex flex-col">
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1 pr-1">
                      <div className="flex items-center flex-wrap gap-1.5 text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                        <span>Kunci Profit (Pips)</span>
                        <StopGridTooltipTrigger
                          id="be_lock"
                          label="Kunci Profit (Pips)"
                          activeHelpId={activeHelpId}
                          onToggle={toggleHelp}
                        />
                      </div>
                      <div className="text-[10.5px] text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                        Jarak SL di atas/bawah entry saat aktif.
                      </div>
                    </div>
                    <NumberStepper
                      min={0}
                      max={200}
                      step={1}
                      value={config.breakevenLockPips}
                      onChange={(v) => update({ breakevenLockPips: v })}
                      className="w-[118px] sm:w-[126px] shrink-0"
                    />
                  </div>
                  <StopGridTooltipPanel
                    id="be_lock"
                    activeHelpId={activeHelpId}
                    config={config}
                    ctx={tooltipContext}
                    onClose={() => setActiveHelpId(null)}
                    className="mb-2.5"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Card 2: Trailing Stop Satu Arah */}
          <section className="fintech-card rounded-2xl p-4 flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <h2 className="text-[11px] font-mono-num font-black uppercase tracking-[0.12em] text-[#716d66] dark:text-[#a69e91]">
                  TRAILING STOP SATU ARAH
                </h2>
                <StopGridTooltipTrigger
                  id="trailing"
                  label="Trailing Stop Satu Arah"
                  activeHelpId={activeHelpId}
                  onToggle={toggleHelp}
                />
              </div>
              {config.trailingEnabled && (
                <span
                  className={`text-[10px] font-mono-num font-bold tabular-nums whitespace-nowrap ${
                    trailingFirstLockPips >= 0
                      ? 'text-[#059669] dark:text-[#34d399]'
                      : 'text-[#d97706] dark:text-[#fbbf24]'
                  }`}
                >
                  Kunci awal {trailingFirstLockPips >= 0 ? `+${trailingFirstLockPips}p` : `${trailingFirstLockPips}p`}
                </span>
              )}
            </div>
            <StopGridTooltipPanel
              id="trailing"
              activeHelpId={activeHelpId}
              config={config}
              ctx={tooltipContext}
              onClose={() => setActiveHelpId(null)}
              className="mb-1.5"
            />

            {renderSwitch(
              'Aktifkan Trailing Stop',
              'Geser SL mengikuti puncak harga tanpa pernah mundur.',
              config.trailingEnabled,
              (v) => update({ trailingEnabled: v })
            )}

            {config.trailingEnabled && (
              <div className="flex flex-col divide-y divide-[#ebe3d4] dark:divide-[#2a2520] border-t border-[#ebe3d4] dark:border-[#2a2520]">
                <div className="flex flex-col">
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1 pr-1">
                      <div className="flex items-center flex-wrap gap-1.5 text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                        <span>Mulai Trailing (Pips)</span>
                        <StopGridTooltipTrigger
                          id="trail_start"
                          label="Mulai Trailing (Pips)"
                          activeHelpId={activeHelpId}
                          onToggle={toggleHelp}
                        />
                      </div>
                      <div className="text-[10.5px] text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                        Profit minimum sebelum SL mengejar.
                      </div>
                    </div>
                    <NumberStepper
                      min={3}
                      max={1000}
                      step={1}
                      value={config.trailingStartPips}
                      onChange={(v) => update({ trailingStartPips: v })}
                      className="w-[118px] sm:w-[126px] shrink-0"
                    />
                  </div>
                  <StopGridTooltipPanel
                    id="trail_start"
                    activeHelpId={activeHelpId}
                    config={config}
                    ctx={tooltipContext}
                    onClose={() => setActiveHelpId(null)}
                    className="mb-2.5"
                  />
                </div>

                <div className="flex flex-col">
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1 pr-1">
                      <div className="flex items-center flex-wrap gap-1.5 text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                        <span>Jarak Trailing (Pips)</span>
                        <StopGridTooltipTrigger
                          id="trail_distance"
                          label="Jarak Trailing (Pips)"
                          activeHelpId={activeHelpId}
                          onToggle={toggleHelp}
                        />
                      </div>
                      <div className="text-[10.5px] text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                        Jarak SL di belakang puncak harga.
                      </div>
                    </div>
                    <NumberStepper
                      min={3}
                      max={500}
                      step={1}
                      value={config.trailingDistancePips}
                      onChange={(v) => update({ trailingDistancePips: v })}
                      className="w-[118px] sm:w-[126px] shrink-0"
                    />
                  </div>
                  <StopGridTooltipPanel
                    id="trail_distance"
                    activeHelpId={activeHelpId}
                    config={config}
                    ctx={tooltipContext}
                    onClose={() => setActiveHelpId(null)}
                    className="mb-2.5"
                  />
                </div>

                <div className="flex flex-col">
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1 pr-1">
                      <div className="flex items-center flex-wrap gap-1.5 text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                        <span>Step Geser (Pips)</span>
                        <StopGridTooltipTrigger
                          id="trail_step"
                          label="Step Geser (Pips)"
                          activeHelpId={activeHelpId}
                          onToggle={toggleHelp}
                        />
                      </div>
                      <div className="text-[10.5px] text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                        Kenaikan minimum per modifikasi SL.
                      </div>
                    </div>
                    <NumberStepper
                      min={1}
                      max={100}
                      step={1}
                      value={config.trailingStepPips}
                      onChange={(v) => update({ trailingStepPips: v })}
                      className="w-[118px] sm:w-[126px] shrink-0"
                    />
                  </div>
                  <StopGridTooltipPanel
                    id="trail_step"
                    activeHelpId={activeHelpId}
                    config={config}
                    ctx={tooltipContext}
                    onClose={() => setActiveHelpId(null)}
                    className="mb-2.5"
                  />
                </div>
              </div>
            )}
          </section>

          {/* Card 3: Manajemen Siklus */}
          <section className="fintech-card rounded-2xl p-4 flex flex-col">
            <h2 className="text-[11px] font-mono-num font-black uppercase tracking-[0.12em] text-[#716d66] dark:text-[#a69e91] pb-1">
              MANAJEMEN SIKLUS
            </h2>

            {renderSwitch(
              'OCO Batal Sisi Lawan',
              'Pada mode Dua Arah, batalkan sisi lawan saat salah satu terisi.',
              config.cancelOppositeOnFill,
              (v) => update({ cancelOppositeOnFill: v }),
              false,
              'oco_cancel'
            )}

            {renderSwitch(
              'Auto-Pasang Ulang',
              'Pasang siklus baru otomatis setelah semua posisi tertutup.',
              config.autoRestartAfterClose,
              (v) => update({ autoRestartAfterClose: v }),
              true,
              'auto_restart'
            )}

            {config.autoRestartAfterClose && (
              <div className="flex flex-col border-t border-[#ebe3d4] dark:border-[#2a2520]">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1 pr-1">
                    <div className="flex items-center flex-wrap gap-1.5 text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                      <span>Cooldown (Detik)</span>
                      <StopGridTooltipTrigger
                        id="cooldown"
                        label="Cooldown (Detik)"
                        activeHelpId={activeHelpId}
                        onToggle={toggleHelp}
                      />
                    </div>
                    <div className="text-[10.5px] text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                      Jeda aman sebelum siklus berikutnya.
                    </div>
                  </div>
                  <NumberStepper
                    min={5}
                    max={600}
                    step={5}
                    value={config.cooldownSeconds}
                    onChange={(v) => update({ cooldownSeconds: Math.round(v) })}
                    className="w-[118px] sm:w-[126px] shrink-0"
                  />
                </div>
                <StopGridTooltipPanel
                  id="cooldown"
                  activeHelpId={activeHelpId}
                  config={config}
                  ctx={tooltipContext}
                  onClose={() => setActiveHelpId(null)}
                  className="mb-2"
                />
              </div>
            )}
          </section>

          {/* FILTER PROTEKSI — selaras dengan strategi Robot Bot Order lainnya */}
          <section
            aria-label="Proteksi Institusi Breakout Stop Grid"
            className="fintech-card rounded-2xl p-4 flex flex-col gap-3 min-w-0"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <h2 className="text-[11px] font-mono-num font-black uppercase tracking-[0.12em] text-[#716d66] dark:text-[#a69e91]">
                    FILTER PROTEKSI
                  </h2>
                  <StopGridTooltipTrigger
                    id="guard_overview"
                    label="Filter Proteksi"
                    activeHelpId={activeHelpId}
                    onToggle={toggleHelp}
                  />
                </div>
                <p className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] mt-0.5 leading-snug">
                  Tahan pemasangan grid &amp; pending order robot saat kondisi pasar sedang berisiko tinggi.
                </p>
              </div>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-mono-num font-bold whitespace-nowrap shrink-0 ${
                  activeGuardsList.length > 0
                    ? 'bg-[#059669]/12 text-[#047857] dark:bg-[#34d399]/15 dark:text-[#34d399]'
                    : 'bg-[#e7e1d4]/75 text-[#6d665c] dark:bg-[#231f1b] dark:text-[#a69e91]'
                }`}
              >
                {activeGuardsList.length > 0 ? `${activeGuardsList.length}/4 Aktif` : 'Nonaktif'}
              </span>
            </div>
            <StopGridTooltipPanel
              id="guard_overview"
              activeHelpId={activeHelpId}
              config={config}
              ctx={tooltipContext}
              onClose={() => setActiveHelpId(null)}
            />

            <div className="flex flex-col divide-y divide-[#ebe3d4] dark:divide-[#2a2520]">
              {/* 1. Filter News */}
              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center flex-wrap gap-1.5">
                      <span className="text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                        Filter News
                      </span>
                      <StopGridTooltipTrigger
                        id="filter_news"
                        label="Filter News"
                        activeHelpId={activeHelpId}
                        onToggle={toggleHelp}
                      />
                      {config.newsFilterEnabled && (
                        <span className="px-1.5 py-0.5 rounded bg-[#d97706]/12 text-[#9a5400] dark:bg-[#f59e0b]/15 dark:text-[#ffb454] text-[9.5px] font-mono-num font-bold whitespace-nowrap">
                          {config.newsImpactScope === 'high' ? 'High' : 'Med+'} · -{config.newsBeforeMinutes}/+{config.newsAfterMinutes}m
                        </span>
                      )}
                    </div>
                    <div className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                      Jeda pemasangan grid &amp; batalkan pending belum terisi saat rilis berita penting.
                    </div>
                  </div>
                  <button
                    type="button"
                    id="chk_stop_grid_news_filter"
                    role="switch"
                    aria-checked={config.newsFilterEnabled}
                    onClick={() => update({ newsFilterEnabled: !config.newsFilterEnabled })}
                    className={`relative w-10 h-6 p-0.5 rounded-full transition-colors cursor-pointer flex items-center border shrink-0 active:scale-95 ${
                      config.newsFilterEnabled
                        ? 'bg-[#ea580c] border-[#ea580c]'
                        : 'bg-[#ded6c5] dark:bg-[#2a2622] border-[#d0c7b4] dark:border-[#3a342e]'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full fintech-knob transition-transform transform ${
                        config.newsFilterEnabled ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
                <StopGridTooltipPanel
                  id="filter_news"
                  activeHelpId={activeHelpId}
                  config={config}
                  ctx={tooltipContext}
                  onClose={() => setActiveHelpId(null)}
                  className="mb-2.5"
                />

                {config.newsFilterEnabled && (
                  <div className="rounded-xl border border-[#e6dfd1] dark:border-[#2f2a24] bg-[#f7f3ea]/80 dark:bg-[#191613] p-3 mb-2.5 space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => update({ newsImpactScope: 'high' })}
                        className={`h-9 px-2 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                          config.newsImpactScope === 'high'
                            ? BTN_ACTIVE_FINTECH
                            : 'fintech-pill-inactive text-[#544d42] dark:text-[#d6cfc4]'
                        }`}
                      >
                        High Only
                      </button>
                      <button
                        type="button"
                        onClick={() => update({ newsImpactScope: 'medium_high' })}
                        className={`h-9 px-2 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                          config.newsImpactScope === 'medium_high'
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
                          id="sel_stop_grid_news_before"
                          value={String(config.newsBeforeMinutes)}
                          options={newsMinuteOptions.map((m) => ({
                            label: `-${m} menit`,
                            value: String(m),
                          }))}
                          onChange={(val) => update({ newsBeforeMinutes: Number(val) || 15 })}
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
                          id="sel_stop_grid_news_after"
                          value={String(config.newsAfterMinutes)}
                          options={newsMinuteOptions.map((m) => ({
                            label: `+${m} menit`,
                            value: String(m),
                          }))}
                          onChange={(val) => update({ newsAfterMinutes: Number(val) || 15 })}
                          className="w-full"
                          buttonClassName="h-9 text-[10.5px] font-bold"
                          searchable={false}
                        />
                      </div>
                    </div>

                    <div className="text-[10px] font-sans font-semibold text-[#9a5400] dark:text-[#ffb454]">
                      Tahan deploy &amp; batalkan pending grid belum terisi saat berita aktif
                    </div>
                  </div>
                )}
              </div>

              {/* 2. Filter HMR Broker */}
              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center flex-wrap gap-1.5">
                      <span className="text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                        Filter HMR Broker
                      </span>
                      <StopGridTooltipTrigger
                        id="filter_hmr"
                        label="Filter HMR Broker"
                        activeHelpId={activeHelpId}
                        onToggle={toggleHelp}
                      />
                      {config.hmrFilterEnabled && (
                        <span className="px-1.5 py-0.5 rounded bg-[#d97706]/12 text-[#9a5400] dark:bg-[#f59e0b]/15 dark:text-[#ffb454] text-[9.5px] font-mono-num font-bold whitespace-nowrap">
                          {config.hmrGuardMode === 'active_only' ? 'Aktif' : 'Aktif & -15m'}
                        </span>
                      )}
                    </div>
                    <div className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                      Hindari deploy grid saat broker menaikkan syarat margin (High Margin).
                    </div>
                  </div>
                  <button
                    type="button"
                    id="chk_stop_grid_hmr_filter"
                    role="switch"
                    aria-checked={config.hmrFilterEnabled}
                    onClick={() => update({ hmrFilterEnabled: !config.hmrFilterEnabled })}
                    className={`relative w-10 h-6 p-0.5 rounded-full transition-colors cursor-pointer flex items-center border shrink-0 active:scale-95 ${
                      config.hmrFilterEnabled
                        ? 'bg-[#ea580c] border-[#ea580c]'
                        : 'bg-[#ded6c5] dark:bg-[#2a2622] border-[#d0c7b4] dark:border-[#3a342e]'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full fintech-knob transition-transform transform ${
                        config.hmrFilterEnabled ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
                <StopGridTooltipPanel
                  id="filter_hmr"
                  activeHelpId={activeHelpId}
                  config={config}
                  ctx={tooltipContext}
                  onClose={() => setActiveHelpId(null)}
                  className="mb-2.5"
                />

                {config.hmrFilterEnabled && (
                  <div className="rounded-xl border border-[#e6dfd1] dark:border-[#2f2a24] bg-[#f7f3ea]/80 dark:bg-[#191613] p-3 mb-2.5 flex flex-col gap-2">
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => update({ hmrGuardMode: 'active_only' })}
                        className={`h-9 px-2 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                          config.hmrGuardMode === 'active_only'
                            ? BTN_ACTIVE_FINTECH
                            : 'fintech-pill-inactive text-[#544d42] dark:text-[#d6cfc4]'
                        }`}
                      >
                        HMR Aktif
                      </button>
                      <button
                        type="button"
                        onClick={() => update({ hmrGuardMode: 'active_and_imminent' })}
                        className={`h-9 px-2 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                          config.hmrGuardMode === 'active_and_imminent'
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

              {/* 3. Filter Spread */}
              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center flex-wrap gap-1.5">
                      <span className="text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                        Filter Spread
                      </span>
                      <StopGridTooltipTrigger
                        id="filter_spread"
                        label="Filter Spread"
                        activeHelpId={activeHelpId}
                        onToggle={toggleHelp}
                      />
                      {config.spreadFilterEnabled && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono-num font-bold whitespace-nowrap ${
                            liveSpreadPips !== null
                              ? isLiveSpreadWide
                                ? 'bg-[#e11d48]/12 text-[#be123c] dark:bg-[#fb7185]/15 dark:text-[#fb7185]'
                                : 'bg-[#059669]/12 text-[#047857] dark:bg-[#34d399]/15 dark:text-[#34d399]'
                              : 'bg-[#e7e1d4]/75 text-[#6d665c] dark:bg-[#231f1b] dark:text-[#a69e91]'
                          }`}
                        >
                          {liveSpreadPips !== null
                            ? `Live ${liveSpreadPips.toFixed(1)}p`
                            : `Max ${activeMaxSpreadPips.toFixed(1)}p`}
                        </span>
                      )}
                    </div>
                    <div className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                      Tahan pemasangan grid jika selisih harga Bid/Ask broker terlalu lebar.
                    </div>
                  </div>
                  <button
                    type="button"
                    id="chk_stop_grid_spread_filter"
                    role="switch"
                    aria-checked={config.spreadFilterEnabled}
                    onClick={() => update({ spreadFilterEnabled: !config.spreadFilterEnabled })}
                    className={`relative w-10 h-6 p-0.5 rounded-full transition-colors cursor-pointer flex items-center border shrink-0 active:scale-95 ${
                      config.spreadFilterEnabled
                        ? 'bg-[#ea580c] border-[#ea580c]'
                        : 'bg-[#ded6c5] dark:bg-[#2a2622] border-[#d0c7b4] dark:border-[#3a342e]'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full fintech-knob transition-transform transform ${
                        config.spreadFilterEnabled ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
                <StopGridTooltipPanel
                  id="filter_spread"
                  activeHelpId={activeHelpId}
                  config={config}
                  ctx={tooltipContext}
                  onClose={() => setActiveHelpId(null)}
                  className="mb-2.5"
                />

                {config.spreadFilterEnabled && (
                  <div className="rounded-xl border border-[#e6dfd1] dark:border-[#2f2a24] bg-[#f7f3ea]/80 dark:bg-[#191613] p-3 mb-2.5 space-y-2.5">
                    <div className="grid grid-cols-5 gap-1.5">
                      <button
                        type="button"
                        onClick={() => update({ maxSpreadPips: null })}
                        className={`h-9 px-1 rounded-lg border text-[10.5px] font-mono-num font-bold flex items-center justify-center text-center whitespace-nowrap cursor-pointer transition-colors ${
                          config.maxSpreadPips === null
                            ? BTN_ACTIVE_FINTECH
                            : 'fintech-pill-inactive text-[#544d42] dark:text-[#d6cfc4]'
                        }`}
                      >
                        Auto
                      </button>
                      {spreadPresets.map((presetSpread) => {
                        const selected =
                          config.maxSpreadPips !== null &&
                          Math.abs(config.maxSpreadPips - presetSpread) < 0.05;
                        return (
                          <button
                            key={presetSpread}
                            type="button"
                            onClick={() => update({ maxSpreadPips: presetSpread })}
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
                          Deploy ditahan jika spread di atas nilai ini.
                        </span>
                      </div>
                      <div className="relative w-32 shrink-0">
                        <input
                          id="input_stop_grid_max_spread"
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
                            maxSpreadFocusedRef.current = true;
                          }}
                          onChange={(e) => {
                            setMaxSpreadDraft(e.target.value.replace(/[^0-9.,]/g, '').replace(',', '.'));
                          }}
                          onBlur={() => {
                            maxSpreadFocusedRef.current = false;
                            const parsed = Number(maxSpreadDraft.trim());
                            const clamped =
                              Number.isFinite(parsed) && parsed > 0
                                ? Math.max(0.1, Math.min(500, Math.round(parsed * 10) / 10))
                                : null;
                            setMaxSpreadDraft(clamped !== null ? String(clamped) : '');
                            update({ maxSpreadPips: clamped });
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
                              update({ maxSpreadPips: null });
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

              {/* 4. Filter Sideways */}
              <div className="flex flex-col">
                <div className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center flex-wrap gap-1.5">
                      <span className="text-[12px] font-sans font-bold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
                        Filter Sideways
                      </span>
                      <StopGridTooltipTrigger
                        id="filter_sideways"
                        label="Filter Sideways"
                        activeHelpId={activeHelpId}
                        onToggle={toggleHelp}
                      />
                      {config.sidewaysFilterEnabled && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono-num font-bold whitespace-nowrap ${
                            liveSidewaysCheck?.checked
                              ? liveSidewaysCheck.regime === 'sideways'
                                ? 'bg-[#e11d48]/12 text-[#be123c] dark:bg-[#fb7185]/15 dark:text-[#fb7185]'
                                : liveSidewaysCheck.regime === 'transitional'
                                  ? 'bg-[#d97706]/12 text-[#9a5400] dark:bg-[#f59e0b]/15 dark:text-[#ffb454]'
                                  : 'bg-[#059669]/12 text-[#047857] dark:bg-[#34d399]/15 dark:text-[#34d399]'
                              : 'bg-[#e7e1d4]/75 text-[#6d665c] dark:bg-[#231f1b] dark:text-[#a69e91]'
                          }`}
                        >
                          {liveSidewaysCheck?.checked
                            ? liveSidewaysCheck.regime === 'sideways'
                              ? `Sideways · ${liveSidewaysCheck.score}`
                              : liveSidewaysCheck.regime === 'transitional'
                                ? `Transisi · ADX ${liveSidewaysCheck.adx.toFixed(0)}`
                                : `Trending · ADX ${liveSidewaysCheck.adx.toFixed(0)}`
                            : sidewaysSensitivityLabel}
                        </span>
                      )}
                    </div>
                    <div className="text-[10.5px] font-sans text-[#716d66] dark:text-[#a69e91] leading-snug mt-0.5">
                      Tahan deploy grid saat harga bergerak datar/choppy tanpa arah tren.
                    </div>
                  </div>
                  <button
                    type="button"
                    id="chk_stop_grid_sideways_filter"
                    role="switch"
                    aria-checked={config.sidewaysFilterEnabled}
                    onClick={() => update({ sidewaysFilterEnabled: !config.sidewaysFilterEnabled })}
                    className={`relative w-10 h-6 p-0.5 rounded-full transition-colors cursor-pointer flex items-center border shrink-0 active:scale-95 ${
                      config.sidewaysFilterEnabled
                        ? 'bg-[#ea580c] border-[#ea580c]'
                        : 'bg-[#ded6c5] dark:bg-[#2a2622] border-[#d0c7b4] dark:border-[#3a342e]'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full fintech-knob transition-transform transform ${
                        config.sidewaysFilterEnabled ? 'translate-x-4' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
                <StopGridTooltipPanel
                  id="filter_sideways"
                  activeHelpId={activeHelpId}
                  config={config}
                  ctx={tooltipContext}
                  onClose={() => setActiveHelpId(null)}
                  className="mb-2.5"
                />

                {config.sidewaysFilterEnabled && (
                  <div className="rounded-xl border border-[#e6dfd1] dark:border-[#2f2a24] bg-[#f7f3ea]/80 dark:bg-[#191613] p-3 space-y-2.5">
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'relaxed', label: 'Longgar' },
                          { id: 'balanced', label: 'Seimbang' },
                          { id: 'strict', label: 'Ketat' },
                        ] as const satisfies readonly { id: InstitutionalSidewaysSensitivity; label: string }[]
                      ).map((opt) => {
                        const selected = config.sidewaysSensitivity === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => update({ sidewaysSensitivity: opt.id })}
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
                      {config.sidewaysSensitivity === 'relaxed'
                        ? 'Longgar: hanya tahan pasar sangat datar; breakout cepat tetap bisa masuk.'
                        : config.sidewaysSensitivity === 'strict'
                          ? 'Ketat: hanya izinkan deploy saat kekuatan tren institusi terkonfirmasi kuat.'
                          : 'Seimbang (Rekomendasi): saring area choppy/konsolidasi, tetap loloskan tren & breakout valid.'}
                    </p>

                    {liveSidewaysCheck?.checked && (
                      <div className="pt-2.5 border-t border-[#e6dfd1] dark:border-[#2f2a24] space-y-2">
                        <div className="flex items-center justify-between gap-2 text-[10px] font-mono-num">
                          <span className="font-semibold text-[#716d66] dark:text-[#a69e91]">
                            Analisa Live · Momentum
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
        </div>
      )}

      {activeTab === 'history' && (
        <div className="flex flex-col gap-3">
          {/* Real MT Summary KPIs */}
          <section className="fintech-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-mono-num font-black uppercase tracking-[0.12em] text-[#716d66] dark:text-[#a69e91]">
                REKAP EKSEKUSI REAL METATRADER
              </span>
              {stopGridBotService.getSnapshot().logs.length > 0 && (
                <button
                  type="button"
                  onClick={() => stopGridBotService.clearLogs()}
                  className="inline-flex items-center gap-1 text-[10px] font-mono-num font-bold text-[#716d66] hover:text-[#e11d48] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Bersihkan Log</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="fintech-subcard rounded-xl p-2.5 text-center">
                <span className="text-[9px] font-mono-num uppercase text-[#716d66] dark:text-[#a69e91] block">
                  Net Pips
                </span>
                <span
                  className={`text-[14px] font-mono-num font-black tabular-nums block mt-0.5 ${
                    hasClosedHistory
                      ? stats.netPips >= 0
                        ? 'text-[#059669] dark:text-[#34d399]'
                        : 'text-[#e11d48] dark:text-[#fb7185]'
                      : 'text-[#544d42] dark:text-[#d6cfc4]'
                  }`}
                >
                  {hasClosedHistory ? `${formatSignedPips(stats.netPips, 1)}p` : '0p'}
                </span>
              </div>
              <div className="fintech-subcard rounded-xl p-2.5 text-center">
                <span className="text-[9px] font-mono-num uppercase text-[#716d66] dark:text-[#a69e91] block">
                  Win Rate
                </span>
                <span className="text-[14px] font-mono-num font-black tabular-nums block mt-0.5">
                  {hasClosedHistory ? `${formatIndo(stats.winRate, 1)}%` : '--'}
                </span>
              </div>
              <div className="fintech-subcard rounded-xl p-2.5 text-center">
                <span className="text-[9px] font-mono-num uppercase text-[#716d66] dark:text-[#a69e91] block">
                  Order Selesai
                </span>
                <span className="text-[14px] font-mono-num font-black tabular-nums block mt-0.5">
                  {hasClosedHistory ? stats.totalClosed : 0}
                </span>
              </div>
              <div className="fintech-subcard rounded-xl p-2.5 text-center">
                <span className="text-[9px] font-mono-num uppercase text-[#716d66] dark:text-[#a69e91] block">
                  Aktif / Pending
                </span>
                <span className="text-[14px] font-mono-num font-black tabular-nums block mt-0.5 text-[#ea580c] dark:text-[#fb923c]">
                  {openTrades.length}/{pendingOrders.length}
                </span>
              </div>
            </div>
          </section>

          {/* Active Pending & Open MT Orders */}
          {(pendingOrders.length > 0 || openTrades.length > 0) && (
            <section className="fintech-card rounded-2xl p-4 space-y-2">
              <div className="text-[10.5px] font-mono-num font-black uppercase tracking-[0.12em] text-[#716d66] dark:text-[#a69e91]">
                ORDER AKTIF DI METATRADER
              </div>
              {openTrades.map((t) => (
                <div
                  key={String(t.ticket)}
                  className="fintech-subcard rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-mono-num"
                >
                  <div className="min-w-0">
                    <div className="font-bold">
                      {t.type} {Number(t.lots || 0).toFixed(2)} {t.symbol} #{t.ticket}
                    </div>
                    <div className="text-[10px] text-[#716d66] dark:text-[#a69e91]">
                      Entry {t.openPrice} · SL {t.stopLoss || 0} · TP {t.takeProfit || 0}
                    </div>
                  </div>
                  <span
                    className={`font-extrabold tabular-nums shrink-0 ${
                      Number(t.netProfit || 0) >= 0
                        ? 'text-[#059669] dark:text-[#34d399]'
                        : 'text-[#e11d48] dark:text-[#fb7185]'
                    }`}
                  >
                    {Number(t.netProfit || 0) >= 0 ? '+' : ''}
                    {formatIndo(Number(t.netProfit || 0), 2)}
                  </span>
                </div>
              ))}
              {pendingOrders.map((p) => (
                <div
                  key={String(p.ticket)}
                  className="fintech-subcard rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-mono-num"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-[#ea580c] dark:text-[#fb923c]">
                      {p.orderType} {Number(p.lots || 0).toFixed(2)} {p.symbol} #{p.ticket}
                    </div>
                    <div className="text-[10px] text-[#716d66] dark:text-[#a69e91]">
                      Trigger {p.openPrice} · SL {p.stopLoss || 0} · TP {p.takeProfit || 0}
                    </div>
                  </div>
                  <span className="text-[9.5px] font-bold uppercase px-1.5 py-0.5 rounded bg-[#ea580c]/10 text-[#ea580c]">
                    Pending
                  </span>
                </div>
              ))}
            </section>
          )}

          {/* Closed MT Orders Only (Empty if none succeeded) */}
          <section className="fintech-card rounded-2xl p-4 space-y-2.5">
            <div className="text-[10.5px] font-mono-num font-black uppercase tracking-[0.12em] text-[#716d66] dark:text-[#a69e91]">
              RIWAYAT TRANSAKSI SELESAI ({closedTrades.length})
            </div>

            {!isMtConnected || closedTrades.length === 0 ? (
              <div className="py-6 px-3 text-center text-[11.5px] font-sans text-[#716d66] dark:text-[#a69e91]">
                {!isMtConnected
                  ? 'Belum ada akun MetaTrader terhubung. Riwayat & hasil pips tetap kosong sampai order benar-benar tereksekusi.'
                  : 'Belum ada order Breakout Stop Grid yang berhasil dieksekusi & tertutup di MetaTrader.'}
              </div>
            ) : (
              <div className="space-y-1.5">
                {closedTrades.map((item) => (
                  <div
                    key={item.ticket}
                    className="fintech-subcard rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-mono-num"
                  >
                    <div className="min-w-0">
                      <div className="font-bold">
                        {item.side} {item.lots.toFixed(2)} {item.symbol} #{item.ticket}
                      </div>
                      <div className="text-[10px] text-[#716d66] dark:text-[#a69e91]">
                        {item.openPrice} → {item.closePrice} · {formatShortTime(item.closeTimeSec)}
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div
                        className={`font-black ${
                          item.pips >= 0
                            ? 'text-[#059669] dark:text-[#34d399]'
                            : 'text-[#e11d48] dark:text-[#fb7185]'
                        }`}
                      >
                        {formatSignedPips(item.pips, 1)}p
                      </div>
                      <div className="text-[9.5px] text-[#716d66] dark:text-[#a69e91]">
                        {item.netProfit >= 0 ? '+' : ''}
                        {formatIndo(item.netProfit, 2)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Save & Apply CTA */}
      <button
        type="button"
        id="btn_save_stop_grid_edit"
        onClick={onSaveAndBack}
        className={`w-full h-12 rounded-full ${BTN_PRIMARY_FINTECH} text-[12.5px] font-mono-num font-extrabold uppercase tracking-wider cursor-pointer active:scale-[0.99] transition-all`}
      >
        Simpan &amp; Terapkan
      </button>
    </div>
  );
};
