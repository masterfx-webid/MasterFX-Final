import React, { useId, useMemo } from 'react';
import { AutoSignalItem } from '../types';

export interface IndicatorEquityPoint {
  index: number;
  cumulativePips: number;
  deltaPips: number;
  timestampSec: number;
  signal?: AutoSignalItem | null;
}

export interface IndicatorCardEquityGraphProps {
  points: IndicatorEquityPoint[];
  netPips: number;
  peakPips: number;
  isLoading?: boolean;
  emptyLabel?: string;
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

function formatCompactAxisPips(pips: number): string {
  if (!Number.isFinite(pips) || Math.abs(pips) < 0.05) return '0';
  const abs = Math.abs(pips);
  const sign = pips > 0 ? '+' : '-';
  if (abs >= 1000) {
    return `${sign}${(abs / 1000).toFixed(1).replace('.', ',')}k`;
  }
  return `${sign}${Math.round(abs)}`;
}

function formatShortDate(epochSec: number): string {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return '';
  const d = new Date(epochSec * 1000);
  return `${d.getDate()} ${SHORT_MONTHS_ID[d.getMonth()] || ''}`;
}

function buildMonotonePath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`;
  if (coords.length === 2) {
    return `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)} L ${coords[1].x.toFixed(2)} ${coords[1].y.toFixed(2)}`;
  }

  const n = coords.length;
  const dx: number[] = [];
  const slopes: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    const ddx = coords[i + 1].x - coords[i].x || 1e-6;
    const ddy = coords[i + 1].y - coords[i].y;
    dx.push(ddx);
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

const VIEW_W = 360;
const VIEW_H = 84;
const PAD_L = 4;
const PAD_R = 38;
const PAD_T = 8;
const PAD_B = 14;
const PLOT_W = VIEW_W - PAD_L - PAD_R;
const PLOT_H = VIEW_H - PAD_T - PAD_B;

export const IndicatorCardEquityGraph: React.FC<IndicatorCardEquityGraphProps> = React.memo(
  ({ points, netPips, peakPips, isLoading = false, emptyLabel = 'Siap diuji untuk menampilkan grafik' }) => {
    const uid = useId().replace(/:/g, '');

    const model = useMemo(() => {
      if (!points || points.length < 2) {
        return {
          hasData: false,
          minPips: 0,
          maxPips: 0,
          coords: [] as Array<{ x: number; y: number }>,
          linePath: '',
          areaPath: '',
          zeroY: PAD_T + PLOT_H / 2,
          zeroRatio: 0.5,
          peakIdx: -1,
          startLabel: '',
          endLabel: '',
        };
      }

      let minVal = 0;
      let maxVal = 0;
      let peakIdx = 0;
      let peakVal = -Infinity;

      for (let i = 0; i < points.length; i++) {
        const v = points[i].cumulativePips;
        if (v < minVal) minVal = v;
        if (v > maxVal) maxVal = v;
        if (v >= peakVal) {
          peakVal = v;
          peakIdx = i;
        }
      }

      const rawRange = maxVal - minVal;
      const padMargin = rawRange > 0 ? rawRange * 0.12 : 12;
      const domainMin = minVal < 0 ? minVal - padMargin : Math.min(0, minVal - padMargin * 0.15);
      const domainMax = maxVal > 0 ? maxVal + padMargin : Math.max(10, maxVal + padMargin);
      const domainRange = domainMax - domainMin || 1;

      const mapY = (val: number) => {
        const norm = (val - domainMin) / domainRange;
        return PAD_T + PLOT_H - norm * PLOT_H;
      };

      const zeroY = Math.max(PAD_T, Math.min(PAD_T + PLOT_H, mapY(0)));
      const zeroRatio = Math.max(0, Math.min(1, (zeroY - PAD_T) / PLOT_H));

      const coords = points.map((pt, idx) => {
        const x = PAD_L + (idx / Math.max(1, points.length - 1)) * PLOT_W;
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

      return {
        hasData: true,
        minPips: minVal,
        maxPips: maxVal,
        coords,
        linePath,
        areaPath,
        zeroY,
        zeroRatio,
        peakIdx,
        startLabel: formatShortDate(points[0]?.timestampSec || 0),
        endLabel: formatShortDate(points[points.length - 1]?.timestampSec || 0),
      };
    }, [points]);

    if (isLoading && !model.hasData) {
      return (
        <div aria-busy="true" aria-label="Memuat grafik indikator" className="h-[78px] w-full rounded-lg border border-dashed border-[#e5e5e5] dark:border-[#2a2e39] bg-[#f0f0f0]/60 dark:bg-[#1e222d]/60 flex items-center justify-center px-3 pointer-events-none">
          <div className="w-full space-y-1.5">
            <div className="h-2 mfx-skeleton rounded-full w-3/4 mx-auto" />
            <div className="h-8 mfx-skeleton mfx-skeleton-accent rounded-lg w-full" />
          </div>
        </div>
      );
    }

    if (!model.hasData) {
      return (
        <div className="relative h-[78px] w-full rounded-lg overflow-hidden border border-dashed border-[#e5e5e5] dark:border-[#2a2e39] bg-[#f0f0f0]/55 dark:bg-[#1e222d]/55 flex items-center justify-center px-4 text-center pointer-events-none">
          <svg
            viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
            className="absolute inset-0 w-full h-full opacity-45"
            preserveAspectRatio="none"
          >
            <line
              x1={PAD_L}
              y1={VIEW_H * 0.28}
              x2={VIEW_W - PAD_R}
              y2={VIEW_H * 0.28}
              stroke="currentColor"
              strokeWidth="0.6"
              strokeDasharray="2 4"
              className="text-[#e5e5e5] dark:text-[#363a45]"
            />
            <line
              x1={PAD_L}
              y1={VIEW_H * 0.56}
              x2={VIEW_W - PAD_R}
              y2={VIEW_H * 0.56}
              stroke="currentColor"
              strokeWidth="0.9"
              strokeDasharray="3 3"
              className="text-[#e5e5e5] dark:text-[#404040]"
            />
            <line
              x1={PAD_L}
              y1={VIEW_H * 0.8}
              x2={VIEW_W - PAD_R}
              y2={VIEW_H * 0.8}
              stroke="currentColor"
              strokeWidth="0.6"
              strokeDasharray="2 4"
              className="text-[#e5e5e5] dark:text-[#363a45]"
            />
          </svg>
          <span className="relative z-10 text-[10px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
            {emptyLabel}
          </span>
        </div>
      );
    }

    const lastCoord = model.coords[model.coords.length - 1];
    const peakCoord =
      model.peakIdx >= 0 && model.peakIdx < model.coords.length - 1
        ? model.coords[model.peakIdx]
        : null;
    const isPositive = netPips >= 0;
    const strokeGradId = `card-line-${uid}`;
    const fillGradId = `card-fill-${uid}`;
    const glowGradId = `card-glow-${uid}`;

    return (
      <div className="relative w-full h-[78px] select-none pointer-events-none">
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className="w-full h-full block overflow-visible"
          preserveAspectRatio="none"
          aria-hidden="true"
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
              <stop offset={`${(model.zeroRatio * 100).toFixed(2)}%`} stopColor="#10b981" />
              <stop offset={`${(model.zeroRatio * 100).toFixed(2)}%`} stopColor="#f43f5e" />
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
              <stop offset="0%" stopColor="#10b981" stopOpacity="0.34" />
              <stop
                offset={`${(model.zeroRatio * 100).toFixed(2)}%`}
                stopColor="#10b981"
                stopOpacity="0.03"
              />
              <stop
                offset={`${(model.zeroRatio * 100).toFixed(2)}%`}
                stopColor="#f43f5e"
                stopOpacity="0.04"
              />
              <stop offset="100%" stopColor="#e11d48" stopOpacity="0.30" />
            </linearGradient>

            <radialGradient id={glowGradId} cx="50%" cy="50%" r="50%">
              <stop
                offset="0%"
                stopColor={isPositive ? '#10b981' : '#f43f5e'}
                stopOpacity="0.55"
              />
              <stop
                offset="100%"
                stopColor={isPositive ? '#10b981' : '#f43f5e'}
                stopOpacity="0"
              />
            </radialGradient>
          </defs>

          {/* Subtle institutional horizontal gridlines */}
          {[0.25, 0.75].map((ratio) => {
            const gy = PAD_T + PLOT_H * ratio;
            return (
              <line
                key={ratio}
                x1={PAD_L}
                y1={gy}
                x2={PAD_L + PLOT_W}
                y2={gy}
                stroke="currentColor"
                strokeWidth="0.6"
                strokeDasharray="2 4"
                className="text-[#e5e5e5] dark:text-[#2a2e39]"
              />
            );
          })}

          {/* Vertical subtle session dividers */}
          {[0.33, 0.66].map((ratio) => {
            const gx = PAD_L + PLOT_W * ratio;
            return (
              <line
                key={ratio}
                x1={gx}
                y1={PAD_T}
                x2={gx}
                y2={PAD_T + PLOT_H}
                stroke="currentColor"
                strokeWidth="0.5"
                strokeDasharray="2 4"
                className="text-[#f0f0f0] dark:text-[#2a2e39]"
              />
            );
          })}

          {/* Zero baseline */}
          <line
            x1={PAD_L}
            y1={model.zeroY}
            x2={PAD_L + PLOT_W}
            y2={model.zeroY}
            stroke="currentColor"
            strokeWidth="0.9"
            strokeDasharray="3 3"
            className="text-[#e5e5e5] dark:text-[#404040]"
          />

          {/* Area under equity curve */}
          {model.areaPath && <path d={model.areaPath} fill={`url(#${fillGradId})`} />}

          {/* Primary smooth equity stroke */}
          {model.linePath && (
            <path
              d={model.linePath}
              fill="none"
              stroke={`url(#${strokeGradId})`}
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Peak marker when peak precedes final point */}
          {peakCoord && peakPips > 0 && (
            <g>
              <circle
                cx={peakCoord.x}
                cy={peakCoord.y}
                r="2.6"
                fill="#ea580c"
                stroke="#ffffff"
                strokeWidth="1"
              />
            </g>
          )}

          {/* Active endpoint halo + dot */}
          {lastCoord && (
            <g>
              <circle cx={lastCoord.x} cy={lastCoord.y} r="9" fill={`url(#${glowGradId})`} />
              <circle
                cx={lastCoord.x}
                cy={lastCoord.y}
                r="3.2"
                fill={isPositive ? '#10b981' : '#f43f5e'}
                stroke="#ffffff"
                strokeWidth="1.2"
              />
            </g>
          )}

          {/* Right Y-axis institutional labels */}
          <text
            x={PAD_L + PLOT_W + 6}
            y={PAD_T + 7}
            className="fill-[#737373] dark:fill-[#8a8a8a] text-[8.5px] font-mono-num"
          >
            {formatCompactAxisPips(model.maxPips)}
          </text>
          <text
            x={PAD_L + PLOT_W + 6}
            y={Math.min(PAD_T + PLOT_H - 1, Math.max(PAD_T + 15, model.zeroY + 3))}
            className="fill-[#737373] dark:fill-[#737373] text-[8.5px] font-mono-num"
          >
            0p
          </text>
          {model.minPips < -0.5 && (
            <text
              x={PAD_L + PLOT_W + 6}
              y={PAD_T + PLOT_H + 1}
              className="fill-[#e11d48] dark:fill-[#fb7185] text-[8.5px] font-mono-num"
            >
              {formatCompactAxisPips(model.minPips)}
            </text>
          )}

          {/* Bottom axis date span */}
          <text
            x={PAD_L}
            y={VIEW_H - 3}
            className="fill-[#737373] dark:fill-[#737373] text-[8.5px] font-mono-num"
          >
            {model.startLabel}
          </text>
          <text
            x={PAD_L + PLOT_W}
            y={VIEW_H - 3}
            textAnchor="end"
            className="fill-[#737373] dark:fill-[#737373] text-[8.5px] font-mono-num"
          >
            {model.endLabel}
          </text>
        </svg>
      </div>
    );
  }
);

IndicatorCardEquityGraph.displayName = 'IndicatorCardEquityGraph';
