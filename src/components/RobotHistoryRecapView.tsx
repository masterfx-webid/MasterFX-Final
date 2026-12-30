import React, { useEffect, useMemo, useState } from 'react';
import { AutoSignalItem } from '../types';
import { BTN_TAB_ACTIVE_FINTECH } from '../utils/buttonStyles';
import {
  computeRobotPerformanceMetrics,
  formatCardMoney,
  formatCardPips,
  PerformanceCardPeriod,
  PerformanceOrderMeta,
} from '../utils/robotPerformanceCard';
import { Share2 } from 'lucide-react';
import { SignalsCardListSkeleton } from './SkeletonLoader';

export interface RobotHistoryRecapViewProps {
  signals: AutoSignalItem[];
  metaBySignalId: Map<string, PerformanceOrderMeta>;
  period: PerformanceCardPeriod;
  onPeriodChange: (period: PerformanceCardPeriod) => void;
  currency?: string;
  accountBalance?: number | null;
  isConnected?: boolean;
  isLoading?: boolean;
  onOpenShareCard: () => void;
  renderOrderCard: (sig: AutoSignalItem) => React.ReactNode;
}

type StatusFilter = 'all' | 'profit' | 'loss' | 'open';

const PERIOD_TABS: Array<{ id: PerformanceCardPeriod; label: string }> = [
  { id: 'today', label: 'Hari Ini' },
  { id: 'week', label: '7 Hari' },
  { id: 'all', label: 'Semua' },
];

const STATUS_TABS: Array<{ id: StatusFilter; label: string }> = [
  { id: 'all', label: 'Semua' },
  { id: 'profit', label: 'Profit' },
  { id: 'loss', label: 'Loss' },
  { id: 'open', label: 'Aktif' },
];

const PAGE_STEP = 20;

const ID_MONTHS = [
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

function formatNumberId(value: number, decimals: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

function formatShortTime(sec: number): string {
  const d = new Date(sec * 1000);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${ID_MONTHS[d.getMonth()]} ${hh}:${mm}`;
}

export const RobotHistoryRecapView: React.FC<RobotHistoryRecapViewProps> = ({
  signals,
  metaBySignalId,
  period,
  onPeriodChange,
  currency = 'USD',
  accountBalance = null,
  isConnected = true,
  isLoading = false,
  onOpenShareCard,
  renderOrderCard,
}) => {
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_STEP);
  const [todayDayKey, setTodayDayKey] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  });

  useEffect(() => {
    let timerId: number | undefined;
    const getKey = () => {
      const d = new Date();
      return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    };
    const scheduleNextMidnight = () => {
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 500);
      timerId = window.setTimeout(() => {
        setTodayDayKey(getKey());
        scheduleNextMidnight();
      }, Math.max(1000, next.getTime() - now.getTime()));
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        const k = getKey();
        setTodayDayKey((prev) => (prev === k ? prev : k));
      }
    };
    scheduleNextMidnight();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      if (timerId !== undefined) window.clearTimeout(timerId);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  const metrics = useMemo(
    () =>
      computeRobotPerformanceMetrics(
        signals,
        metaBySignalId,
        period,
        accountBalance,
        false,
        new Date()
      ),
    [signals, metaBySignalId, period, accountBalance, todayDayKey]
  );

  const filteredList = useMemo(() => {
    const base = metrics.filteredSignals;
    if (statusFilter === 'all') return base;
    return base.filter((sig) => {
      if (statusFilter === 'open') return !sig.isClosed;
      if (!sig.isClosed) return false;
      const meta = metaBySignalId.get(sig.id);
      const hasMoney = typeof meta?.netProfit === 'number' && Number.isFinite(meta.netProfit);
      if (hasMoney) {
        const val = meta!.netProfit as number;
        if (statusFilter === 'profit') return val > 0.01;
        if (statusFilter === 'loss') return val < -0.01;
        return true;
      }
      const pips = Number.isFinite(sig.resultPips) ? sig.resultPips : 0;
      if (statusFilter === 'profit') return pips > 0.1;
      if (statusFilter === 'loss') return pips < -0.1;
      return true;
    });
  }, [metrics.filteredSignals, statusFilter, metaBySignalId]);

  const visibleList = useMemo(
    () => filteredList.slice(0, visibleCount),
    [filteredList, visibleCount]
  );

  const handlePeriodSelect = (next: PerformanceCardPeriod) => {
    onPeriodChange(next);
    setVisibleCount(PAGE_STEP);
  };

  const handleStatusSelect = (next: StatusFilter) => {
    setStatusFilter(next);
    setVisibleCount(PAGE_STEP);
  };

  const showMoney = metrics.hasMoneyData;
  const heroPositive = showMoney ? metrics.netMoney >= 0 : metrics.netPips >= 0;
  const heroColorClass = heroPositive
    ? 'text-[#059669] dark:text-[#34d399]'
    : 'text-[#e11d48] dark:text-[#fb7185]';
  const strokeColor = heroPositive ? '#089981' : '#e11d48';

  // Build SVG equity curve path from real cumulative series
  const curveSvg = useMemo(() => {
    const series = metrics.equitySeries;
    if (series.length < 2) return null;
    const W = 560;
    const H = 132;
    const padX = 10;
    const padY = 14;
    const vals = series.map((p) => p.value);
    let minVal = Math.min(0, ...vals);
    let maxVal = Math.max(0, ...vals);
    if (Math.abs(maxVal - minVal) < 0.001) {
      minVal -= 1;
      maxVal += 1;
    } else {
      const margin = (maxVal - minVal) * 0.1;
      minVal -= margin * 0.4;
      maxVal += margin * 0.6;
    }

    const toX = (i: number) => padX + (i / (series.length - 1)) * (W - padX * 2);
    const toY = (v: number) => padY + ((maxVal - v) / (maxVal - minVal)) * (H - padY * 2);
    const zeroY = toY(0);

    const linePoints = series.map((pt, i) => `${toX(i).toFixed(1)},${toY(pt.value).toFixed(1)}`);
    const linePath = `M ${linePoints.join(' L ')}`;
    const areaPath = `M ${toX(0).toFixed(1)},${zeroY.toFixed(1)} L ${linePoints.join(' L ')} L ${toX(
      series.length - 1
    ).toFixed(1)},${zeroY.toFixed(1)} Z`;

    const lastPt = {
      x: toX(series.length - 1),
      y: toY(series[series.length - 1].value),
    };

    return {
      W,
      H,
      zeroY,
      linePath,
      areaPath,
      lastPt,
      startTime: formatShortTime(series[0].ts),
      endTime: formatShortTime(series[series.length - 1].ts),
      gradId: heroPositive ? 'mfx_recap_grad_pos' : 'mfx_recap_grad_neg',
    };
  }, [metrics.equitySeries, heroPositive]);

  const periodTitle =
    period === 'today'
      ? 'Profit Hari Ini'
      : period === 'week'
        ? 'Profit 7 Hari'
        : 'Total Profit';

  const pfLabel = metrics.isProfitFactorInfinite
    ? '∞'
    : metrics.closedTrades > 0 && metrics.profitFactor !== null
      ? formatNumberId(metrics.profitFactor, 2)
      : '--';

  const ddLabel = showMoney
    ? metrics.maxDrawdownMoney > 0
      ? `-${formatCardMoney(metrics.maxDrawdownMoney, currency, false)}`
      : formatCardMoney(0, currency, false)
    : metrics.maxDrawdownPips > 0
      ? `-${formatNumberId(metrics.maxDrawdownPips, 1)}p`
      : '0,0p';

  return (
    <div className="flex flex-col gap-3.5">
      {/* Period Selector: Hari Ini | 7 Hari | Semua */}
      <div
        role="tablist"
        aria-label="Pilih periode riwayat"
        className="grid grid-cols-3 gap-1 p-1 rounded-2xl fintech-subcard"
      >
        {PERIOD_TABS.map((tab) => {
          const active = period === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              id={`btn_history_period_${tab.id}`}
              onClick={() => handlePeriodSelect(tab.id)}
              className={`h-9 rounded-xl text-[12px] font-mono-num font-bold whitespace-nowrap transition-colors cursor-pointer ${
                active
                  ? BTN_TAB_ACTIVE_FINTECH
                  : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Main Recap Summary Card */}
      <section aria-label="Rekap Performa" className="fintech-card rounded-2xl overflow-hidden">
        <div
          className={`h-[2px] w-full bg-gradient-to-r ${
            heroPositive
              ? 'from-[#089981]/20 via-[#089981] to-[#089981]/20'
              : 'from-[#e11d48]/20 via-[#e11d48] to-[#e11d48]/20'
          }`}
        />

        <div className="p-4 flex flex-col gap-3.5">
          {/* Top Hero Metric Row */}
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
                {periodTitle} · {metrics.dateRangeLabel}
              </div>
              <div className="mt-1 flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
                <span
                  className={`text-[26px] sm:text-[30px] font-mono-num font-extrabold tracking-tight tabular-nums leading-none ${heroColorClass}`}
                >
                  {showMoney
                    ? formatCardMoney(metrics.netMoney, currency, true)
                    : `${formatCardPips(metrics.netPips, 1)} pips`}
                </span>
                {showMoney && metrics.returnPct !== null && (
                  <span
                    className={`text-[12.5px] font-mono-num font-bold tabular-nums ${heroColorClass}`}
                  >
                    ({metrics.returnPct > 0 ? '+' : ''}
                    {formatNumberId(metrics.returnPct, 2)}% ROI)
                  </span>
                )}
              </div>
              {showMoney && (
                <div className="mt-1 text-[11.5px] font-mono-num font-semibold text-[#525252] dark:text-[#a3a3a3] tabular-nums">
                  {formatCardPips(metrics.netPips, 1)} pips
                  {typeof accountBalance === 'number' && accountBalance > 0
                    ? ` · Saldo ${formatCardMoney(accountBalance, currency, false)}`
                    : ''}
                  {metrics.openTrades > 0 && metrics.hasFloatingMoney
                    ? ` · Float ${formatCardMoney(metrics.floatingMoney, currency, true)}`
                    : ''}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenShareCard}
              className="h-9 px-3 rounded-xl fintech-pill-inactive inline-flex items-center gap-1.5 text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] shrink-0 whitespace-nowrap cursor-pointer active:scale-95 transition-colors"
            >
              <Share2 className="w-3.5 h-3.5 shrink-0" />
              <span>Share</span>
            </button>
          </div>

          {/* 4-Column Hairline KPI Strip */}
          <div className="pt-3 border-t border-[#f0f0f0] dark:border-[#2a2e39] grid grid-cols-2 sm:grid-cols-4 gap-y-3 divide-x-0 sm:divide-x divide-[#f0f0f0] dark:divide-[#2a2e39]">
            <div className="sm:pr-2">
              <div className="text-[10px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
                Win Rate
              </div>
              <div className="mt-0.5 text-[15px] font-mono-num font-extrabold tabular-nums text-[#131722] dark:text-[#e5e5e5]">
                {metrics.wins + metrics.losses > 0
                  ? `${formatNumberId(metrics.winRate, 1)}%`
                  : '--'}
              </div>
              <div className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] tabular-nums">
                {metrics.wins}W · {metrics.losses}L
                {metrics.beCount > 0 ? ` · ${metrics.beCount}BE` : ''}
              </div>
            </div>

            <div className="sm:px-3">
              <div className="text-[10px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
                Total Order
              </div>
              <div className="mt-0.5 text-[15px] font-mono-num font-extrabold tabular-nums text-[#131722] dark:text-[#e5e5e5]">
                {metrics.totalTrades}
              </div>
              <div className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] tabular-nums">
                {metrics.closedTrades} closed
                {metrics.openTrades > 0 ? ` · ${metrics.openTrades} aktif` : ''}
              </div>
            </div>

            <div className="sm:px-3">
              <div className="text-[10px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
                Profit Factor
              </div>
              <div className="mt-0.5 text-[15px] font-mono-num font-extrabold tabular-nums text-[#131722] dark:text-[#e5e5e5]">
                {pfLabel}
              </div>
              <div className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                Avg {formatCardPips(metrics.avgPipsPerTrade, 1)}p
              </div>
            </div>

            <div className="sm:pl-3">
              <div className="text-[10px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
                Max Drawdown
              </div>
              <div
                className={`mt-0.5 text-[15px] font-mono-num font-extrabold tabular-nums ${
                  (showMoney ? metrics.maxDrawdownMoney : metrics.maxDrawdownPips) > 0
                    ? 'text-[#e11d48] dark:text-[#fb7185]'
                    : 'text-[#131722] dark:text-[#e5e5e5]'
                }`}
              >
                {ddLabel}
              </div>
              <div className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                Peak-to-trough
              </div>
            </div>
          </div>

          {/* Cumulative Equity Curve */}
          {curveSvg && (
            <div className="pt-3 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
              <div className="flex items-center justify-between text-[10.5px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a] mb-1.5">
                <span>Kurva Ekuitas ({metrics.periodLabel})</span>
                <span className="tabular-nums">{curveSvg.endTime}</span>
              </div>
              <div className="rounded-xl fintech-subcard px-2 py-1.5">
                <svg
                  viewBox={`0 0 ${curveSvg.W} ${curveSvg.H}`}
                  className="w-full h-[96px] sm:h-[116px] overflow-visible"
                  preserveAspectRatio="none"
                  aria-label="Kurva Ekuitas"
                >
                  <defs>
                    <linearGradient id={curveSvg.gradId} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={strokeColor} stopOpacity="0.24" />
                      <stop offset="100%" stopColor={strokeColor} stopOpacity="0.01" />
                    </linearGradient>
                  </defs>
                  <line
                    x1="6"
                    y1={curveSvg.zeroY}
                    x2={curveSvg.W - 6}
                    y2={curveSvg.zeroY}
                    stroke="currentColor"
                    strokeOpacity="0.16"
                    strokeDasharray="4 4"
                    strokeWidth="1"
                  />
                  <path d={curveSvg.areaPath} fill={`url(#${curveSvg.gradId})`} />
                  <path
                    d={curveSvg.linePath}
                    fill="none"
                    stroke={strokeColor}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                  <circle
                    cx={curveSvg.lastPt.x}
                    cy={curveSvg.lastPt.y}
                    r="4"
                    fill={strokeColor}
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  />
                </svg>
                <div className="flex items-center justify-between text-[9.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] mt-0.5 px-1">
                  <span>{curveSvg.startTime}</span>
                  <span>{curveSvg.endTime}</span>
                </div>
              </div>
            </div>
          )}

          {/* Strategy Breakdown */}
          {metrics.strategyBreakdown.length > 0 && (
            <div className="pt-3 border-t border-[#f0f0f0] dark:border-[#2a2e39] flex flex-col gap-2">
              <div className="text-[10.5px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
                Breakdown Strategi
              </div>
              <div className="flex flex-col divide-y divide-[#f0f0f0] dark:divide-[#2a2e39]">
                {metrics.strategyBreakdown.map((s) => {
                  const useMoney = showMoney && s.hasMoney;
                  const pos = useMoney ? s.netMoney >= 0 : s.netPips >= 0;
                  return (
                    <div key={s.key} className="py-2 first:pt-0 last:pb-0 flex items-center gap-3">
                      <div className="w-20 shrink-0">
                        <div className="text-[11.5px] font-mono-num font-extrabold text-[#131722] dark:text-[#e5e5e5]">
                          {s.label}
                        </div>
                        <div className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] tabular-nums">
                          {s.trades} trade
                        </div>
                      </div>

                      <div className="flex-1 min-w-0 flex items-center gap-2">
                        <div className="flex-1 h-1.5 rounded-full bg-[#e5e5e5] dark:bg-[#2a2e39] overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              s.winRate >= 50 ? 'bg-[#089981]' : 'bg-[#e11d48]'
                            }`}
                            style={{ width: `${Math.min(100, Math.max(0, s.winRate))}%` }}
                          />
                        </div>
                        <span className="w-9 text-right text-[10.5px] font-mono-num font-bold text-[#525252] dark:text-[#d4d4d4] tabular-nums shrink-0">
                          {s.wins + s.losses > 0 ? `${formatNumberId(s.winRate, 0)}%` : '--'}
                        </span>
                      </div>

                      <div
                        className={`w-24 text-right text-[11.5px] font-mono-num font-extrabold tabular-nums shrink-0 ${
                          pos
                            ? 'text-[#059669] dark:text-[#34d399]'
                            : 'text-[#e11d48] dark:text-[#fb7185]'
                        }`}
                      >
                        {useMoney
                          ? formatCardMoney(s.netMoney, currency, true)
                          : `${formatCardPips(s.netPips, 1)}p`}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Order History Section Header + Status Filter */}
      <section aria-label="Daftar Riwayat Order" className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2 pt-1">
          <h2 className="text-[11.5px] sm:text-[12px] font-extrabold tracking-tight uppercase text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap">
            Daftar Order ({filteredList.length})
          </h2>
          <span className="text-[11px] font-mono-num font-bold tabular-nums text-[#737373] dark:text-[#8a8a8a]">
            {metrics.periodLabel}
          </span>
        </div>

        <div className="grid grid-cols-4 gap-1 p-1 rounded-xl fintech-subcard">
          {STATUS_TABS.map((st) => {
            const active = statusFilter === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => handleStatusSelect(st.id)}
                className={`h-8 rounded-lg text-[11px] font-mono-num font-bold whitespace-nowrap transition-colors cursor-pointer ${
                  active
                    ? BTN_TAB_ACTIVE_FINTECH
                    : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                }`}
              >
                {st.label}
              </button>
            );
          })}
        </div>

        {isLoading && filteredList.length === 0 ? (
          <SignalsCardListSkeleton count={4} />
        ) : filteredList.length === 0 ? (
          <div className="fintech-card rounded-2xl p-6 text-center">
            <p className="text-[12px] font-semibold text-[#525252] dark:text-[#8a8a8a]">
              {!isConnected
                ? 'Hubungkan VPS dan akun MetaTrader untuk menampilkan riwayat order yang tereksekusi.'
                : `Belum ada order MetaTrader tersimpan di VPS pada filter ${metrics.periodLabel}${
                    statusFilter !== 'all'
                      ? ` (${STATUS_TABS.find((t) => t.id === statusFilter)?.label})`
                      : ''
                  }.`}
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {visibleList.map((sig) => renderOrderCard(sig))}
            </div>

            {visibleList.length < filteredList.length && (
              <button
                type="button"
                id="btn_history_load_more"
                onClick={() => setVisibleCount((prev) => prev + PAGE_STEP)}
                className="w-full py-2.5 rounded-xl fintech-pill-inactive text-[11px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer transition-colors"
              >
                Muat +{Math.min(PAGE_STEP, filteredList.length - visibleList.length)} lagi (
                {filteredList.length - visibleList.length} tersisa)
              </button>
            )}
          </>
        )}
      </section>
    </div>
  );
};
