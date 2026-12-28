import React, { useId, useMemo, useRef, useState } from 'react';
import { AutoSignalItem, AutoSignalStats } from '../types';
import { BarChart2, RotateCcw, TrendingDown, TrendingUp } from 'lucide-react';
import { SignalGrowthChartSkeleton, SkeletonLine } from './SkeletonLoader';
import {
  deriveBrokerPipSize,
  getBrokerUnitInfo,
  getUnitDisplayLabels,
  rescalePipsBetweenUnits,
} from '../utils/brokerUnitMath';

export type HistoryOutcomeFilter = 'all' | 'profit' | 'loss';

export interface SignalGrowthChartCardProps {
  signals: AutoSignalItem[];
  stats: AutoSignalStats;
  periodLabel: string;
  dateRangeText: string;
  isScanning: boolean;
  outcomeFilter: HistoryOutcomeFilter;
  onChangeOutcomeFilter: (next: HistoryOutcomeFilter) => void;
  onOpenSignalOnChart?: (signal: AutoSignalItem) => void;
  unitLabel?: 'pips' | 'pts';
}

interface GrowthPoint {
  index: number;
  cumulativePips: number;
  deltaPips: number;
  timestampSec: number;
  signal: AutoSignalItem | null;
}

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

function formatIndoNum(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '0';
  const safeDec = Math.max(0, Math.min(4, decimals));
  const fixed = Math.abs(value).toFixed(safeDec);
  const [intPart, fracPart] = fixed.split('.');
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const sign = value < 0 ? '-' : '';
  return fracPart !== undefined ? `${sign}${formattedInt},${fracPart}` : `${sign}${formattedInt}`;
}

function formatSignedPips(pips: number, decimals = 1): string {
  if (!Number.isFinite(pips)) return '0';
  const dec = Number.isInteger(pips) && Math.abs(pips) >= 100 ? 0 : decimals;
  const formatted = formatIndoNum(Math.abs(pips), dec);
  if (pips > 0) return `+${formatted}`;
  if (pips < 0) return `-${formatted}`;
  return formatted;
}

function formatCompactAxisPips(pips: number): string {
  if (!Number.isFinite(pips) || Math.abs(pips) < 0.05) return '0';
  const abs = Math.abs(pips);
  const sign = pips > 0 ? '+' : '-';
  if (abs >= 1000) {
    const kVal = (abs / 1000).toFixed(1).replace('.', ',');
    return `${sign}${kVal}k`;
  }
  return `${sign}${Math.round(abs)}`;
}

function formatShortDate(epochSec: number): string {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return '';
  const d = new Date(epochSec * 1000);
  const day = d.getDate();
  const mon = SHORT_MONTHS_ID[d.getMonth()] || '';
  return `${day} ${mon}`;
}

function formatShortDateTime(epochSec: number): string {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return '-';
  const d = new Date(epochSec * 1000);
  const day = d.getDate();
  const mon = SHORT_MONTHS_ID[d.getMonth()] || '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${mon} ${hh}:${mm}`;
}

function buildMonotonePath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
  if (coords.length === 2) {
    return `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)} L ${coords[1].x.toFixed(2)} ${coords[1].y.toFixed(2)}`;
  }

  const n = coords.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    const ddx = coords[i + 1].x - coords[i].x || 1e-6;
    const ddy = coords[i + 1].y - coords[i].y;
    dx.push(ddx);
    dy.push(ddy);
    slopes.push(ddy / ddx);
  }

  const tangents: number[] = new Array(n).fill(0);
  tangents[0] = slopes[0];
  tangents[n - 1] = slopes[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (slopes[i - 1] + slopes[i]) / 2;
      const maxSlope = 2.2 * Math.min(Math.abs(slopes[i - 1]), Math.abs(slopes[i]));
      if (Math.abs(tangents[i]) > maxSlope) {
        tangents[i] = Math.sign(tangents[i]) * maxSlope;
      }
    }
  }

  let d = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
  for (let i = 0; i < n - 1; i++) {
    const segDx = dx[i] / 3;
    const cp1x = coords[i].x + segDx;
    const cp1y = coords[i].y + tangents[i] * segDx;
    const cp2x = coords[i + 1].x - segDx;
    const cp2y = coords[i + 1].y - tangents[i + 1] * segDx;
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${coords[i + 1].x.toFixed(2)} ${coords[i + 1].y.toFixed(2)}`;
  }
  return d;
}

const VIEW_W = 520;
const VIEW_H = 148;
const PAD_L = 2;
const PAD_R = 46;
const PAD_T = 12;
const PAD_B = 20;
const PLOT_W = VIEW_W - PAD_L - PAD_R;
const PLOT_H = VIEW_H - PAD_T - PAD_B;

export const SignalGrowthChartCard: React.FC<SignalGrowthChartCardProps> = React.memo(
  ({
    signals,
    stats,
    periodLabel,
    dateRangeText,
    isScanning,
    outcomeFilter,
    onChangeOutcomeFilter,
    onOpenSignalOnChart,
    unitLabel,
  }) => {
    const uid = useId().replace(/:/g, '');
    const chartBoxRef = useRef<HTMLDivElement | null>(null);
    const isTouchingRef = useRef<boolean>(false);
    const lastScrubIdxRef = useRef<number | null>(null);
    const [scrubIndex, setScrubIndex] = useState<number | null>(null);

    const unitLabels = useMemo(() => {
      if (unitLabel) return getUnitDisplayLabels(unitLabel);
      const uniqueCodes = Array.from(
        new Set<string>((signals || []).map((s) => s.symbolCode).filter((c): c is string => Boolean(c)))
      );
      if (uniqueCodes.length === 1) {
        const sample = signals[0];
        return getUnitDisplayLabels(
          getBrokerUnitInfo({
            symbol: sample.symbolCode,
            decimals: sample.decimals,
            referencePrice: sample.entryPrice,
          }).pipLabel
        );
      }
      const allPts =
        uniqueCodes.length > 0 &&
        uniqueCodes.every((code) => getBrokerUnitInfo({ symbol: code }).pipLabel === 'pts');
      return getUnitDisplayLabels(allPts ? 'pts' : 'pips');
    }, [unitLabel, signals]);

    const growthModel = useMemo(() => {
      if (!signals || signals.length === 0) {
        return {
          points: [] as GrowthPoint[],
          minPips: 0,
          maxPips: 0,
          peakPips: 0,
          maxDrawdownPips: 0,
          coords: [] as Array<{ x: number; y: number }>,
          linePath: '',
          areaPath: '',
          zeroY: PAD_T + PLOT_H / 2,
          zeroRatio: 0.5,
          startLabel: '',
          midLabel: '',
          endLabel: '',
        };
      }

      const chronological = [...signals].sort((a, b) => {
        const ta = a.closedAtSec ?? a.createdAtSec;
        const tb = b.closedAtSec ?? b.createdAtSec;
        if (ta !== tb) return ta - tb;
        return a.createdAtSec - b.createdAtSec;
      });

      const points: GrowthPoint[] = [
        {
          index: 0,
          cumulativePips: 0,
          deltaPips: 0,
          timestampSec: chronological[0].createdAtSec,
          signal: null,
        },
      ];

      let runningSum = 0;
      let peak = 0;
      let maxDd = 0;
      let minVal = 0;
      let maxVal = 0;

      for (let i = 0; i < chronological.length; i++) {
        const sig = chronological[i];
        const currentPipSize = deriveBrokerPipSize(
          sig.decimals,
          undefined,
          undefined,
          sig.symbolCode,
          undefined,
          sig.entryPrice
        );
        const rawDelta = Number.isFinite(sig.resultPips) ? sig.resultPips : 0;
        const delta = rescalePipsBetweenUnits(rawDelta, sig.pipSize, currentPipSize);
        runningSum = Number((runningSum + delta).toFixed(2));
        if (runningSum > peak) peak = runningSum;
        const dd = peak - runningSum;
        if (dd > maxDd) maxDd = dd;
        if (runningSum < minVal) minVal = runningSum;
        if (runningSum > maxVal) maxVal = runningSum;

        points.push({
          index: i + 1,
          cumulativePips: runningSum,
          deltaPips: delta,
          timestampSec: sig.closedAtSec ?? sig.createdAtSec,
          signal: sig,
        });
      }

      const rawRange = maxVal - minVal;
      const padMargin = rawRange > 0 ? rawRange * 0.08 : 10;
      const domainMin = minVal < 0 ? minVal - padMargin : Math.min(0, minVal);
      const domainMax = maxVal > 0 ? maxVal + padMargin : Math.max(0, maxVal + padMargin);
      const domainRange = domainMax - domainMin || 1;

      const mapY = (val: number) => {
        const norm = (val - domainMin) / domainRange;
        return PAD_T + PLOT_H - norm * PLOT_H;
      };

      const zeroY = Math.max(PAD_T, Math.min(PAD_T + PLOT_H, mapY(0)));
      const zeroRatio = Math.max(0, Math.min(1, (zeroY - PAD_T) / PLOT_H));

      const coords = points.map((pt, idx) => {
        const x =
          points.length <= 1
            ? PAD_L + PLOT_W
            : PAD_L + (idx / (points.length - 1)) * PLOT_W;
        const y = mapY(pt.cumulativePips);
        return { x, y };
      });

      const linePath = buildMonotonePath(coords);
      const firstCoord = coords[0];
      const lastCoord = coords[coords.length - 1];
      const areaPath =
        linePath && firstCoord && lastCoord
          ? `${linePath} L ${lastCoord.x.toFixed(2)} ${zeroY.toFixed(2)} L ${firstCoord.x.toFixed(2)} ${zeroY.toFixed(2)} Z`
          : '';

      const firstSec = points[0].timestampSec;
      const midSec = points[Math.floor(points.length / 2)].timestampSec;
      const lastSec = points[points.length - 1].timestampSec;

      const startLabel = formatShortDate(firstSec);
      const endLabel = formatShortDate(lastSec);
      const midLabel =
        startLabel === endLabel
          ? formatShortDateTime(midSec).split(' ').slice(2).join('')
          : formatShortDate(midSec);

      return {
        points,
        minPips: minVal,
        maxPips: maxVal,
        peakPips: peak,
        maxDrawdownPips: maxDd,
        coords,
        linePath,
        areaPath,
        zeroY,
        zeroRatio,
        startLabel,
        midLabel,
        endLabel,
      };
    }, [signals]);

    const resolvedScrubIndex =
      scrubIndex !== null && scrubIndex >= 0 && scrubIndex < growthModel.points.length
        ? scrubIndex
        : null;

    const activePoint =
      resolvedScrubIndex !== null
        ? growthModel.points[resolvedScrubIndex]
        : growthModel.points.length > 0
          ? growthModel.points[growthModel.points.length - 1]
          : null;

    const activeCoord =
      resolvedScrubIndex !== null
        ? growthModel.coords[resolvedScrubIndex]
        : growthModel.coords.length > 0
          ? growthModel.coords[growthModel.coords.length - 1]
          : null;

    const updateScrubFromClientX = (clientX: number, withHaptic: boolean) => {
      const box = chartBoxRef.current;
      if (!box || growthModel.points.length <= 1) return;
      const rect = box.getBoundingClientRect();
      if (rect.width <= 0) return;

      const plotLeftPx = (PAD_L / VIEW_W) * rect.width;
      const plotWidthPx = (PLOT_W / VIEW_W) * rect.width;
      const relX = Math.max(0, Math.min(plotWidthPx, clientX - rect.left - plotLeftPx));
      const ratio = plotWidthPx > 0 ? relX / plotWidthPx : 1;
      const nextIdx = Math.max(
        0,
        Math.min(growthModel.points.length - 1, Math.round(ratio * (growthModel.points.length - 1)))
      );

      if (lastScrubIdxRef.current !== nextIdx) {
        lastScrubIdxRef.current = nextIdx;
        setScrubIndex(nextIdx);
        if (withHaptic && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
          try {
            navigator.vibrate(4);
          } catch {
            // ignore
          }
        }
      }
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (growthModel.points.length <= 1) return;
      isTouchingRef.current = true;
      updateScrubFromClientX(e.clientX, e.pointerType !== 'mouse');
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      if (growthModel.points.length <= 1) return;
      if (e.pointerType === 'mouse') {
        updateScrubFromClientX(e.clientX, false);
      } else if (isTouchingRef.current) {
        updateScrubFromClientX(e.clientX, true);
      }
    };

    const handlePointerUpOrCancel = () => {
      isTouchingRef.current = false;
    };

    const handlePointerLeave = (e: React.PointerEvent<HTMLDivElement>) => {
      isTouchingRef.current = false;
      if (e.pointerType === 'mouse') {
        lastScrubIdxRef.current = null;
        setScrubIndex(null);
      }
    };

    const displayPips =
      resolvedScrubIndex !== null && activePoint
        ? activePoint.cumulativePips
        : stats.netPips;

    const isPositive = displayPips >= 0;
    const strokeGradId = `growthStroke_${uid}`;
    const fillGradId = `growthFill_${uid}`;
    const zeroPct = `${(growthModel.zeroRatio * 100).toFixed(2)}%`;

    const activeSignal = activePoint?.signal || null;
    const isScrubbing = resolvedScrubIndex !== null;

    return (
      <section
        aria-label="Grafik Pertumbuhan dan Rekap Performa"
        className="fintech-card rounded-2xl overflow-hidden select-none"
      >
        {/* Top subtle status hairline */}
        <div
          className={`h-[2px] w-full ${
            isPositive
              ? 'bg-gradient-to-r from-[#059669]/20 via-[#059669] to-[#059669]/20'
              : 'bg-gradient-to-r from-[#e11d48]/20 via-[#e11d48] to-[#e11d48]/20'
          }`}
        />

        {/* Symmetrical Two-Row Card Header */}
        <div className="px-3.5 sm:px-4 pt-3 pb-2.5 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[10px] font-mono-num font-extrabold tracking-[0.11em] uppercase text-[#525252] dark:text-[#8a8a8a] whitespace-nowrap">
                {periodLabel}
              </span>
              {stats.profitFactor > 0 && (
                <span className="text-[10px] font-mono-num font-bold text-[#737373] dark:text-[#737373] tabular-nums whitespace-nowrap">
                  · PF {formatIndoNum(stats.profitFactor, 2)}
                </span>
              )}
            </div>
            <span className="text-[10px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a] tabular-nums whitespace-nowrap shrink-0 text-right">
              {dateRangeText}
            </span>
          </div>

          <div className="flex items-baseline justify-between gap-2 min-w-0">
            {isScanning && signals.length === 0 ? (
              <SkeletonLine className="h-5 w-28" accent />
            ) : (
              <div
                className={`inline-flex items-center gap-1 text-[16.5px] sm:text-[18px] font-mono-num font-black tabular-nums leading-none whitespace-nowrap ${
                  isPositive
                    ? 'text-[#059669] dark:text-[#34d399]'
                    : 'text-[#e11d48] dark:text-[#fb7185]'
                }`}
              >
                {isPositive ? (
                  <TrendingUp className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{formatSignedPips(displayPips, 1)} {unitLabels.lower}</span>
              </div>
            )}
            <span className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] tabular-nums whitespace-nowrap shrink-0 text-right">
              {isScanning && signals.length === 0 ? (
                <SkeletonLine className="h-3 w-24" />
              ) : isScrubbing && activePoint ? (
                `Trade #${activePoint.index} dari ${Math.max(0, growthModel.points.length - 1)}`
              ) : (
                `Peak ${formatSignedPips(growthModel.peakPips, 0)} · DD -${formatIndoNum(growthModel.maxDrawdownPips, 0)}`
              )}
            </span>
          </div>
        </div>

        {/* Fixed-Height Interactive Scrubbing Readout Strip (Zero Layout Shift) */}
        <div className="px-3.5 sm:px-4 h-7 flex items-center justify-between gap-2 border-y border-[#f0f0f0]/70 dark:border-[#2a2e39]/80 bg-[#ffffff]/55 dark:bg-[#131722]/55">
          {isScrubbing && activePoint ? (
            <>
              <div className="flex items-center gap-1.5 min-w-0 text-[10.5px] font-mono-num">
                {activeSignal ? (
                  <>
                    <span
                      className={`font-extrabold uppercase shrink-0 ${
                        activeSignal.side === 'BUY'
                          ? 'text-[#059669] dark:text-[#34d399]'
                          : 'text-[#e11d48] dark:text-[#fb7185]'
                      }`}
                    >
                      {activeSignal.side}
                    </span>
                    <span className="font-bold text-[#131722] dark:text-[#e5e5e5] truncate">
                      {activeSignal.symbolCode} {activeSignal.timeframeLabel}
                    </span>
                    <span
                      className={`font-extrabold tabular-nums shrink-0 ${
                        activePoint.deltaPips >= 0
                          ? 'text-[#059669] dark:text-[#34d399]'
                          : 'text-[#e11d48] dark:text-[#fb7185]'
                      }`}
                    >
                      ({formatSignedPips(activePoint.deltaPips, 1)})
                    </span>
                    <span className="text-[#737373] dark:text-[#8a8a8a] hidden min-[390px]:inline shrink-0">
                      · {formatShortDateTime(activePoint.timestampSec)}
                    </span>
                  </>
                ) : (
                  <span className="font-semibold text-[#737373] dark:text-[#8a8a8a] truncate">
                    Titik Awal Periode · 0,0 {unitLabels.lower}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {activeSignal && onOpenSignalOnChart && (
                  <button
                    type="button"
                    onClick={() => onOpenSignalOnChart(activeSignal)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#ea580c]/12 text-[#ea580c] dark:text-[#fb923c] text-[10px] font-mono-num font-bold cursor-pointer hover:bg-[#ea580c]/20 transition-colors"
                  >
                    <BarChart2 className="w-2.5 h-2.5" />
                    <span>Chart</span>
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Reset posisi grafik"
                  onClick={() => {
                    lastScrubIdxRef.current = null;
                    setScrubIndex(null);
                  }}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] text-[10px] font-mono-num font-semibold cursor-pointer transition-colors"
                >
                  <RotateCcw className="w-2.5 h-2.5" />
                  <span>Total</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <span className="text-[10px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a] truncate">
                Grafik Pertumbuhan {unitLabels.title}
              </span>
              <span className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] shrink-0">
                Sentuh &amp; geser kurva
              </span>
            </>
          )}
        </div>

        {/* Interactive Touch-Scrubbable SVG Growth Curve */}
        <div
          ref={chartBoxRef}
          style={{ touchAction: 'pan-y' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUpOrCancel}
          onPointerCancel={handlePointerUpOrCancel}
          onPointerLeave={handlePointerLeave}
          className="relative w-full h-[148px] sm:h-[168px] px-3.5 sm:px-4 pt-1.5 pb-1 cursor-crosshair"
        >
          {growthModel.points.length > 1 ? (
            <svg
              viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
              preserveAspectRatio="none"
              className="w-full h-full overflow-visible block"
              role="img"
              aria-label={`Grafik pertumbuhan ${formatSignedPips(stats.netPips, 1)} ${unitLabels.lower}`}
            >
              <defs>
                <linearGradient
                  id={strokeGradId}
                  x1="0"
                  y1={PAD_T}
                  x2="0"
                  y2={PAD_T + PLOT_H}
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" stopColor="#059669" />
                  <stop offset={zeroPct} stopColor="#059669" />
                  <stop offset={zeroPct} stopColor="#e11d48" />
                  <stop offset="100%" stopColor="#e11d48" />
                </linearGradient>

                <linearGradient
                  id={fillGradId}
                  x1="0"
                  y1={PAD_T}
                  x2="0"
                  y2={PAD_T + PLOT_H}
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" stopColor="#059669" stopOpacity="0.28" />
                  <stop offset={zeroPct} stopColor="#059669" stopOpacity="0.02" />
                  <stop offset={zeroPct} stopColor="#e11d48" stopOpacity="0.03" />
                  <stop offset="100%" stopColor="#e11d48" stopOpacity="0.26" />
                </linearGradient>
              </defs>

              {/* Top Gridline & Max Label */}
              <line
                x1={PAD_L}
                y1={PAD_T}
                x2={PAD_L + PLOT_W}
                y2={PAD_T}
                className="stroke-[#f0f0f0] dark:stroke-[#2a2e39]"
                strokeWidth="1"
                strokeDasharray="3 4"
              />
              <text
                x={VIEW_W - 2}
                y={PAD_T + 3}
                textAnchor="end"
                className="fill-[#737373] dark:fill-[#737373] font-mono text-[9.5px] font-semibold"
              >
                {formatCompactAxisPips(growthModel.maxPips)}
              </text>

              {/* Zero Baseline */}
              <line
                x1={PAD_L}
                y1={growthModel.zeroY}
                x2={PAD_L + PLOT_W}
                y2={growthModel.zeroY}
                className="stroke-[#e5e5e5] dark:stroke-[#363a45]"
                strokeWidth="1.2"
                strokeDasharray="4 4"
              />
              {Math.abs(growthModel.zeroY - PAD_T) > 14 &&
                Math.abs(growthModel.zeroY - (PAD_T + PLOT_H)) > 14 && (
                  <text
                    x={VIEW_W - 2}
                    y={growthModel.zeroY + 3}
                    textAnchor="end"
                    className="fill-[#737373] dark:fill-[#737373] font-mono text-[9.5px] font-bold"
                  >
                    0
                  </text>
                )}

              {/* Bottom Gridline & Min Label */}
              <line
                x1={PAD_L}
                y1={PAD_T + PLOT_H}
                x2={PAD_L + PLOT_W}
                y2={PAD_T + PLOT_H}
                className="stroke-[#f0f0f0] dark:stroke-[#2a2e39]"
                strokeWidth="1"
                strokeDasharray="3 4"
              />
              <text
                x={VIEW_W - 2}
                y={PAD_T + PLOT_H + 3}
                textAnchor="end"
                className="fill-[#737373] dark:fill-[#737373] font-mono text-[9.5px] font-semibold"
              >
                {formatCompactAxisPips(growthModel.minPips)}
              </text>

              {/* Area Fill Under Growth Curve */}
              {growthModel.areaPath && (
                <path d={growthModel.areaPath} fill={`url(#${fillGradId})`} />
              )}

              {/* Primary Smooth Growth Curve */}
              {growthModel.linePath && (
                <path
                  d={growthModel.linePath}
                  fill="none"
                  stroke={`url(#${strokeGradId})`}
                  strokeWidth="2.35"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Active Crosshair & Point Marker */}
              {activeCoord && (
                <>
                  {isScrubbing && (
                    <>
                      <line
                        x1={activeCoord.x}
                        y1={PAD_T}
                        x2={activeCoord.x}
                        y2={PAD_T + PLOT_H}
                        className="stroke-[#ea580c]/60 dark:stroke-[#fb923c]/60"
                        strokeWidth="1.2"
                        strokeDasharray="3 3"
                      />
                      <line
                        x1={PAD_L}
                        y1={activeCoord.y}
                        x2={PAD_L + PLOT_W}
                        y2={activeCoord.y}
                        className="stroke-[#ea580c]/30 dark:stroke-[#fb923c]/30"
                        strokeWidth="1"
                        strokeDasharray="2 3"
                      />
                    </>
                  )}
                  <circle
                    cx={activeCoord.x}
                    cy={activeCoord.y}
                    r={isScrubbing ? 8.5 : 6.5}
                    fill={isPositive ? '#059669' : '#e11d48'}
                    fillOpacity={isScrubbing ? 0.2 : 0.16}
                  />
                  <circle
                    cx={activeCoord.x}
                    cy={activeCoord.y}
                    r={isScrubbing ? 4.2 : 3.4}
                    fill={isPositive ? '#059669' : '#e11d48'}
                    stroke="#ffffff"
                    strokeWidth="1.75"
                  />
                </>
              )}

              {/* X-Axis Timeline Labels */}
              <text
                x={PAD_L}
                y={VIEW_H - 4}
                textAnchor="start"
                className="fill-[#737373] dark:fill-[#737373] font-mono text-[9.5px] font-semibold"
              >
                {growthModel.startLabel}
              </text>
              {growthModel.midLabel && (
                <text
                  x={PAD_L + PLOT_W / 2}
                  y={VIEW_H - 4}
                  textAnchor="middle"
                  className="fill-[#737373] dark:fill-[#737373] font-mono text-[9.5px] font-semibold"
                >
                  {growthModel.midLabel}
                </text>
              )}
              <text
                x={PAD_L + PLOT_W}
                y={VIEW_H - 4}
                textAnchor="end"
                className="fill-[#737373] dark:fill-[#737373] font-mono text-[9.5px] font-semibold"
              >
                {growthModel.endLabel}
              </text>
            </svg>
          ) : isScanning ? (
            <SignalGrowthChartSkeleton />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-[11px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
              Belum ada data kurva pertumbuhan untuk periode ini.
            </div>
          )}
        </div>

        {/* Symmetrical 4-Column Compact Metrics Strip (PIPS/PTS · TP · SL · WIN RATE) */}
        <div
          aria-label={`Ringkasan ${unitLabels.title}, TP, SL, dan Win Rate`}
          className="grid grid-cols-4 divide-x divide-[#f0f0f0] dark:divide-[#2a2e39] border-t border-[#f0f0f0] dark:border-[#2a2e39]"
        >
          {/* Col 1: Net Pips/Pts */}
          <button
            type="button"
            id="btn_recap_metric_all"
            onClick={() => onChangeOutcomeFilter('all')}
            className={`py-2.5 px-1 flex flex-col items-center justify-center text-center cursor-pointer transition-colors min-w-0 ${
              outcomeFilter === 'all'
                ? 'bg-[#ea580c]/[0.05] dark:bg-[#fb923c]/[0.07]'
                : 'hover:bg-[#f0f0f0]/60 dark:hover:bg-[#1e222d]'
            }`}
          >
            <span className="text-[9px] font-mono-num font-bold tracking-[0.08em] uppercase text-[#737373] dark:text-[#8a8a8a] leading-none whitespace-nowrap">
              {unitLabels.upper}
            </span>
            <span
              className={`mt-1 text-[13px] sm:text-[14px] font-mono-num font-black tabular-nums leading-none whitespace-nowrap ${
                stats.netPips >= 0
                  ? 'text-[#059669] dark:text-[#34d399]'
                  : 'text-[#e11d48] dark:text-[#fb7185]'
              }`}
            >
              {isScanning && signals.length === 0 ? (
                <SkeletonLine className="h-3.5 w-12 mx-auto" accent />
              ) : (
                formatSignedPips(stats.netPips, 1)
              )}
            </span>
            <span className="mt-1 text-[9px] font-mono-num text-[#737373] dark:text-[#8a8a8a] leading-none whitespace-nowrap">
              Net Total
            </span>
          </button>

          {/* Col 2: TP (Profit) */}
          <button
            type="button"
            id="btn_recap_metric_tp"
            onClick={() =>
              onChangeOutcomeFilter(outcomeFilter === 'profit' ? 'all' : 'profit')
            }
            aria-pressed={outcomeFilter === 'profit'}
            className={`py-2.5 px-1 flex flex-col items-center justify-center text-center cursor-pointer transition-colors min-w-0 ${
              outcomeFilter === 'profit'
                ? 'bg-[#059669]/12 dark:bg-[#059669]/18'
                : 'hover:bg-[#059669]/[0.05]'
            }`}
          >
            <span className="text-[9px] font-mono-num font-bold tracking-[0.08em] uppercase text-[#737373] dark:text-[#8a8a8a] leading-none whitespace-nowrap">
              TP
            </span>
            <span className="mt-1 text-[13px] sm:text-[14px] font-mono-num font-black tabular-nums text-[#059669] dark:text-[#34d399] leading-none whitespace-nowrap">
              {isScanning && signals.length === 0 ? (
                <SkeletonLine className="h-3.5 w-8 mx-auto" />
              ) : (
                stats.tpTotalCount
              )}
            </span>
            <span
              className={`mt-1 text-[9px] font-mono-num leading-none whitespace-nowrap ${
                outcomeFilter === 'profit'
                  ? 'font-bold text-[#059669] dark:text-[#34d399]'
                  : 'text-[#737373] dark:text-[#8a8a8a]'
              }`}
            >
              {outcomeFilter === 'profit' ? 'Filter Aktif' : 'Profit'}
            </span>
          </button>

          {/* Col 3: SL (Loss) */}
          <button
            type="button"
            id="btn_recap_metric_sl"
            onClick={() =>
              onChangeOutcomeFilter(outcomeFilter === 'loss' ? 'all' : 'loss')
            }
            aria-pressed={outcomeFilter === 'loss'}
            className={`py-2.5 px-1 flex flex-col items-center justify-center text-center cursor-pointer transition-colors min-w-0 ${
              outcomeFilter === 'loss'
                ? 'bg-[#e11d48]/12 dark:bg-[#e11d48]/18'
                : 'hover:bg-[#e11d48]/[0.05]'
            }`}
          >
            <span className="text-[9px] font-mono-num font-bold tracking-[0.08em] uppercase text-[#737373] dark:text-[#8a8a8a] leading-none whitespace-nowrap">
              SL
            </span>
            <span className="mt-1 text-[13px] sm:text-[14px] font-mono-num font-black tabular-nums text-[#e11d48] dark:text-[#fb7185] leading-none whitespace-nowrap">
              {isScanning && signals.length === 0 ? (
                <SkeletonLine className="h-3.5 w-8 mx-auto" />
              ) : (
                stats.slCount
              )}
            </span>
            <span
              className={`mt-1 text-[9px] font-mono-num leading-none whitespace-nowrap ${
                outcomeFilter === 'loss'
                  ? 'font-bold text-[#e11d48] dark:text-[#fb7185]'
                  : 'text-[#737373] dark:text-[#8a8a8a]'
              }`}
            >
              {outcomeFilter === 'loss' ? 'Filter Aktif' : 'Loss'}
            </span>
          </button>

          {/* Col 4: Win Rate */}
          <button
            type="button"
            id="btn_recap_metric_winrate"
            onClick={() => onChangeOutcomeFilter('all')}
            className="py-2.5 px-1 flex flex-col items-center justify-center text-center cursor-pointer hover:bg-[#f0f0f0]/60 dark:hover:bg-[#1e222d] transition-colors min-w-0"
          >
            <span className="text-[9px] font-mono-num font-bold tracking-[0.08em] uppercase text-[#737373] dark:text-[#8a8a8a] leading-none whitespace-nowrap">
              WIN RATE
            </span>
            <span className="mt-1 text-[13px] sm:text-[14px] font-mono-num font-black tabular-nums text-[#131722] dark:text-[#e5e5e5] leading-none whitespace-nowrap">
              {isScanning && signals.length === 0 ? (
                <SkeletonLine className="h-3.5 w-10 mx-auto" />
              ) : (
                `${formatIndoNum(stats.winRate, 1)}%`
              )}
            </span>
            <span className="mt-1 text-[9px] font-mono-num text-[#737373] dark:text-[#8a8a8a] leading-none whitespace-nowrap">
              {isScanning && signals.length === 0 ? (
                <SkeletonLine className="h-2.5 w-12 mx-auto" />
              ) : (
                `${stats.closedCount} selesai`
              )}
            </span>
          </button>
        </div>
      </section>
    );
  }
);

SignalGrowthChartCard.displayName = 'SignalGrowthChartCard';
