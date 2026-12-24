import React, { useMemo, useState } from 'react';
import { formatIdr } from '../../services/vpsShopService';

export interface DailyRevenuePoint {
  dateKey: string; // YYYY-MM-DD (Asia/Jakarta)
  label: string; // e.g., "24 Des"
  shortLabel: string; // e.g., "24/12"
  donationIdr: number;
  vpsIdr: number;
  donationCount: number;
  vpsCount: number;
}

export function formatCompactIdr(amount: number): string {
  const n = Math.max(0, Number(amount) || 0);
  if (n >= 1_000_000_000) return `Rp ${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000_000) return `Rp ${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}jt`;
  if (n >= 1_000) return `Rp ${Math.round(n / 1_000)}rb`;
  return `Rp ${Math.round(n)}`;
}

export function toJakartaDateKey(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(d);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (!y || !m || !day) return null;
  return `${y}-${m}-${day}`;
}

export function buildDailySeriesDates(days: number): Array<{ dateKey: string; label: string; shortLabel: string }> {
  const now = new Date();
  const out: Array<{ dateKey: string; label: string; shortLabel: string }> = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now.getTime() - i * 86_400_000);
    const dateKey = toJakartaDateKey(d.toISOString()) || d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
    });
    const shortLabel = d.toLocaleDateString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: '2-digit',
    });
    out.push({ dateKey, label, shortLabel });
  }
  return out;
}

interface RevenueTrendChartProps {
  data: DailyRevenuePoint[];
  days: number;
}

export const RevenueTrendChart: React.FC<RevenueTrendChartProps> = ({ data, days }) => {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const { maxTotal, hasAnyValue, yTicks } = useMemo(() => {
    let maxVal = 0;
    for (const pt of data) {
      const sum = pt.donationIdr + pt.vpsIdr;
      if (sum > maxVal) maxVal = sum;
    }
    const any = maxVal > 0;
    const rawStep = any ? maxVal / 4 : 25_000;
    const mag = Math.pow(10, Math.floor(Math.log10(Math.max(1, rawStep))));
    const niceStep = Math.ceil(rawStep / mag) * mag;
    const niceMax = niceStep * 4;
    return {
      maxTotal: niceMax,
      hasAnyValue: any,
      yTicks: [0, niceStep, niceStep * 2, niceStep * 3, niceMax],
    };
  }, [data]);

  const activePoint = hoverIdx !== null && data[hoverIdx] ? data[hoverIdx] : null;
  const vbWidth = 640;
  const vbHeight = 230;
  const padLeft = 58;
  const padRight = 14;
  const padTop = 14;
  const padBottom = 30;
  const plotW = vbWidth - padLeft - padRight;
  const plotH = vbHeight - padTop - padBottom;
  const slotW = data.length > 0 ? plotW / data.length : plotW;
  const barW = Math.max(4, Math.min(28, slotW * 0.62));
  const labelEvery = days <= 7 ? 1 : days <= 14 ? 2 : 5;

  return (
    <div className="space-y-3">
      {/* Legend & Active Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-4 text-neutral-600 dark:text-neutral-300 font-medium">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#ea580c] shrink-0" />
            Donasi PayQRIS
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 shrink-0" />
            Penjualan VPS
          </span>
        </div>

        <div className="font-mono-num tabular-nums text-[11px] text-neutral-500 dark:text-neutral-400 min-h-[16px]">
          {activePoint ? (
            <span className="text-[#131722] dark:text-neutral-100 font-semibold">
              {activePoint.label} · {formatIdr(activePoint.donationIdr + activePoint.vpsIdr)}{' '}
              <span className="text-neutral-400 font-normal">
                ({activePoint.donationCount + activePoint.vpsCount} trx)
              </span>
            </span>
          ) : (
            <span>Arahkan / ketuk batang untuk detail harian</span>
          )}
        </div>
      </div>

      {/* SVG Chart */}
      <div className="relative w-full">
        <svg
          viewBox={`0 0 ${vbWidth} ${vbHeight}`}
          className="w-full h-[210px] sm:h-[228px] overflow-visible select-none"
          role="img"
          aria-label={`Grafik pendapatan harian PayQRIS dan VPS ${days} hari terakhir`}
          onMouseLeave={() => setHoverIdx(null)}
        >
          {/* Horizontal gridlines + Y ticks */}
          {yTicks.map((tick) => {
            const y = padTop + plotH - (tick / maxTotal) * plotH;
            return (
              <g key={tick}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={vbWidth - padRight}
                  y2={y}
                  className="stroke-neutral-200 dark:stroke-[#2a2e39]"
                  strokeDasharray={tick === 0 ? undefined : '3 3'}
                  strokeWidth={1}
                />
                <text
                  x={padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-neutral-400 dark:fill-neutral-500 font-mono"
                  fontSize={10}
                >
                  {formatCompactIdr(tick)}
                </text>
              </g>
            );
          })}

          {/* Empty state overlay note */}
          {!hasAnyValue && (
            <text
              x={padLeft + plotW / 2}
              y={padTop + plotH / 2}
              textAnchor="middle"
              className="fill-neutral-400 dark:fill-neutral-500"
              fontSize={12}
            >
              Belum ada transaksi lunas pada {days} hari terakhir
            </text>
          )}

          {/* Stacked bars */}
          {data.map((pt, idx) => {
            const cx = padLeft + idx * slotW + slotW / 2;
            const bx = cx - barW / 2;
            const donH = pt.donationIdr > 0 ? Math.max(2, (pt.donationIdr / maxTotal) * plotH) : 0;
            const vpsH = pt.vpsIdr > 0 ? Math.max(2, (pt.vpsIdr / maxTotal) * plotH) : 0;
            const donY = padTop + plotH - donH;
            const vpsY = donY - vpsH;
            const isHovered = hoverIdx === idx;
            const showLabel = idx % labelEvery === 0 || idx === data.length - 1;

            return (
              <g
                key={pt.dateKey}
                className="cursor-pointer"
                onMouseEnter={() => setHoverIdx(idx)}
                onClick={() => setHoverIdx((cur) => (cur === idx ? null : idx))}
              >
                {/* Hover column highlight */}
                <rect
                  x={padLeft + idx * slotW}
                  y={padTop}
                  width={slotW}
                  height={plotH}
                  className={isHovered ? 'fill-neutral-900/[0.04] dark:fill-white/[0.05]' : 'fill-transparent'}
                  rx={4}
                />

                {/* Donation segment */}
                {donH > 0 && (
                  <rect
                    x={bx}
                    y={donY}
                    width={barW}
                    height={donH}
                    rx={vpsH > 0 ? 1 : 3}
                    fill="#ea580c"
                    opacity={hoverIdx === null || isHovered ? 0.95 : 0.45}
                  />
                )}

                {/* VPS segment stacked above donation */}
                {vpsH > 0 && (
                  <rect
                    x={bx}
                    y={vpsY}
                    width={barW}
                    height={vpsH}
                    rx={3}
                    fill="#10b981"
                    opacity={hoverIdx === null || isHovered ? 0.95 : 0.45}
                  />
                )}

                {/* X axis tick */}
                {showLabel && (
                  <text
                    x={cx}
                    y={vbHeight - 10}
                    textAnchor="middle"
                    className={`font-mono ${
                      isHovered
                        ? 'fill-[#131722] dark:fill-white font-semibold'
                        : 'fill-neutral-400 dark:fill-neutral-500'
                    }`}
                    fontSize={10}
                  >
                    {days <= 7 ? pt.label : pt.shortLabel}
                  </text>
                )}
              </g>
            );
          })}
        </svg>

        {/* Compact detail strip when hovered/selected */}
        {activePoint && (
          <div className="mt-1 grid grid-cols-3 gap-2 pt-2.5 border-t border-neutral-200/80 dark:border-[#2a2e39] text-[11px]">
            <div>
              <div className="text-neutral-500 dark:text-neutral-400">Donasi PayQRIS</div>
              <div className="font-mono-num tabular-nums font-bold text-[#c2410c] dark:text-[#fb923c]">
                {formatIdr(activePoint.donationIdr)}
                <span className="font-normal text-neutral-400"> · {activePoint.donationCount}x</span>
              </div>
            </div>
            <div>
              <div className="text-neutral-500 dark:text-neutral-400">Penjualan VPS</div>
              <div className="font-mono-num tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                {formatIdr(activePoint.vpsIdr)}
                <span className="font-normal text-neutral-400"> · {activePoint.vpsCount}x</span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-neutral-500 dark:text-neutral-400">Total ({activePoint.label})</div>
              <div className="font-mono-num tabular-nums font-bold text-[#131722] dark:text-white">
                {formatIdr(activePoint.donationIdr + activePoint.vpsIdr)}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

interface DonutSegment {
  key: string;
  label: string;
  value: number;
  count: number;
  color: string;
}

interface RevenueCompositionDonutProps {
  segments: DonutSegment[];
  totalLabel?: string;
}

export const RevenueCompositionDonut: React.FC<RevenueCompositionDonutProps> = ({
  segments,
  totalLabel = 'Total QRIS',
}) => {
  const total = useMemo(() => segments.reduce((acc, s) => acc + Math.max(0, s.value), 0), [segments]);
  const radius = 56;
  const strokeWidth = 14;
  const circumference = 2 * Math.PI * radius;

  const arcs = useMemo(() => {
    let offset = 0;
    return segments.map((seg) => {
      const ratio = total > 0 ? Math.max(0, seg.value) / total : 0;
      const len = ratio * circumference;
      const dashOffset = -offset;
      offset += len;
      return { ...seg, ratio, len, dashOffset };
    });
  }, [segments, total, circumference]);

  return (
    <div className="flex flex-col justify-between gap-4 h-full">
      <div className="relative mx-auto w-[152px] h-[152px] flex items-center justify-center shrink-0">
        <svg viewBox="0 0 144 144" className="w-full h-full -rotate-90" aria-label="Komposisi pendapatan QRIS">
          <circle
            cx="72"
            cy="72"
            r={radius}
            fill="none"
            strokeWidth={strokeWidth}
            className="stroke-neutral-100 dark:stroke-[#1e222d]"
          />
          {total > 0 &&
            arcs.map((arc) =>
              arc.len > 0 ? (
                <circle
                  key={arc.key}
                  cx="72"
                  cy="72"
                  r={radius}
                  fill="none"
                  stroke={arc.color}
                  strokeWidth={strokeWidth}
                  strokeDasharray={`${arc.len} ${circumference}`}
                  strokeDashoffset={arc.dashOffset}
                  strokeLinecap="butt"
                />
              ) : null
            )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4">
          <span className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
            {totalLabel}
          </span>
          <span className="text-sm font-black font-mono-num tabular-nums text-[#131722] dark:text-white leading-tight mt-0.5">
            {formatCompactIdr(total)}
          </span>
        </div>
      </div>

      <div className="divide-y divide-neutral-200/80 dark:divide-[#2a2e39] text-xs">
        {arcs.map((seg) => {
          const pct = total > 0 ? Math.round(seg.ratio * 100) : 0;
          return (
            <div key={seg.key} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: seg.color }} />
                <div className="min-w-0">
                  <div className="font-semibold text-[#131722] dark:text-neutral-100 truncate">{seg.label}</div>
                  <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums">
                    {seg.count} transaksi · {pct}%
                  </div>
                </div>
              </div>
              <div className="font-mono-num tabular-nums font-bold text-[#131722] dark:text-white whitespace-nowrap shrink-0">
                {formatIdr(seg.value)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
