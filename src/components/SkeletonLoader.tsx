import React from 'react';

interface SkeletonShapeProps {
  className?: string;
  accent?: boolean;
}

export const SkeletonBox: React.FC<SkeletonShapeProps> = ({ className = '', accent = false }) => (
  <div
    aria-hidden="true"
    className={`mfx-skeleton ${accent ? 'mfx-skeleton-accent' : ''} ${className}`}
  />
);

export const SkeletonLine: React.FC<SkeletonShapeProps> = ({ className = 'h-3 w-full', accent = false }) => (
  <div
    aria-hidden="true"
    className={`mfx-skeleton rounded-md ${accent ? 'mfx-skeleton-accent' : ''} ${className}`}
  />
);

export const SkeletonCircle: React.FC<SkeletonShapeProps> = ({ className = 'w-8 h-8', accent = false }) => (
  <div
    aria-hidden="true"
    className={`mfx-skeleton rounded-full shrink-0 ${accent ? 'mfx-skeleton-accent' : ''} ${className}`}
  />
);

export const SkeletonButtonPill: React.FC<{
  label?: string;
  className?: string;
  widthClass?: string;
}> = ({ label, className = '', widthClass = 'w-20' }) => (
  <span
    aria-hidden="true"
    className={`inline-flex items-center gap-1.5 align-middle ${className}`}
  >
    <span className={`mfx-skeleton inline-block h-3.5 rounded-md ${widthClass}`} />
    {label ? <span className="sr-only">{label}</span> : null}
  </span>
);

export const SignalsCardListSkeleton: React.FC<{ count?: number; compact?: boolean }> = ({
  count = 3,
  compact = false,
}) => (
  <div
    aria-busy="true"
    aria-label="Memuat sinyal robot trading"
    className="space-y-2.5"
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="fintech-card rounded-2xl p-3.5 sm:p-4 space-y-3"
      >
        {/* Top row: Pair + TF + Direction badge + Status pill */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <SkeletonCircle className="w-7 h-7" />
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <SkeletonLine className="h-3.5 w-20" />
                <SkeletonLine className="h-3.5 w-10" accent />
              </div>
              <SkeletonLine className="h-2.5 w-28" />
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <SkeletonBox className="h-6 w-16 rounded-lg" accent />
            <SkeletonBox className="h-6 w-20 rounded-lg" />
          </div>
        </div>

        {/* Price grid: Entry / SL / TP */}
        <div className="grid grid-cols-3 gap-2">
          {[0, 1, 2].map((cell) => (
            <div key={cell} className="fintech-subcard rounded-xl p-2 space-y-1.5">
              <SkeletonLine className="h-2.5 w-12" />
              <SkeletonLine className="h-3.5 w-16" />
            </div>
          ))}
        </div>

        {/* Footer strip */}
        {!compact && (
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
            <div className="flex items-center gap-1.5">
              <SkeletonBox className="h-5 w-14 rounded-md" />
              <SkeletonBox className="h-5 w-12 rounded-md" />
            </div>
            <SkeletonBox className="h-7 w-24 rounded-xl" />
          </div>
        )}
      </div>
    ))}
  </div>
);

export const SignalGrowthChartSkeleton: React.FC = () => (
  <div
    aria-busy="true"
    aria-label="Memuat grafik pertumbuhan robot"
    className="w-full space-y-2.5 py-1"
  >
    <div className="grid grid-cols-3 gap-2">
      {[0, 1, 2].map((i) => (
        <div key={i} className="fintech-subcard rounded-xl p-2.5 space-y-1.5">
          <SkeletonLine className="h-2.5 w-16" />
          <SkeletonLine className="h-4 w-20" accent={i === 0} />
        </div>
      ))}
    </div>
    <div className="relative h-40 w-full rounded-xl fintech-subcard overflow-hidden p-3 flex flex-col justify-between">
      <div className="flex items-center justify-between">
        <SkeletonLine className="h-2.5 w-24" />
        <SkeletonLine className="h-2.5 w-16" />
      </div>
      <div className="flex items-end gap-1.5 h-20 pt-2">
        {[32, 46, 38, 58, 52, 68, 63, 78, 72, 88, 82, 95].map((pct, i) => (
          <div
            key={i}
            style={{ height: `${pct}%` }}
            className="flex-1 mfx-skeleton rounded-t-md"
          />
        ))}
      </div>
      <div className="flex items-center justify-between">
        <SkeletonLine className="h-2 w-12" />
        <SkeletonLine className="h-2 w-12" />
        <SkeletonLine className="h-2 w-12" />
      </div>
    </div>
  </div>
);

export const NewsFeedSkeleton: React.FC<{ count?: number }> = ({ count = 5 }) => (
  <div aria-busy="true" aria-label="Memuat berita pasar" className="space-y-3">
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="fintech-card rounded-2xl p-3.5 sm:p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <SkeletonBox className="h-5 w-16 rounded-md" />
            <SkeletonLine className="h-3 w-20" />
          </div>
          <SkeletonBox className="h-5 w-16 rounded-lg" accent />
        </div>
        <SkeletonLine className="h-4 w-11/12" />
        <SkeletonLine className="h-4 w-3/4" />
        <div className="space-y-1.5 pt-0.5">
          <SkeletonLine className="h-3 w-full" />
          <SkeletonLine className="h-3 w-5/6" />
        </div>
        <div className="flex items-center justify-between pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
          <SkeletonLine className="h-2.5 w-24" />
          <SkeletonLine className="h-3 w-20" accent />
        </div>
      </div>
    ))}
  </div>
);

export const ArticleDetailSkeleton: React.FC = () => (
  <div aria-busy="true" aria-label="Memuat isi berita" className="space-y-4 py-1">
    <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
      <div className="flex items-center gap-2">
        <SkeletonLine className="h-3.5 w-20" />
        <SkeletonLine className="h-3.5 w-14" />
      </div>
      <SkeletonBox className="h-6 w-20 rounded-lg" accent />
    </div>
    <div className="space-y-2">
      <SkeletonLine className="h-6 w-full" />
      <SkeletonLine className="h-6 w-5/6" />
    </div>
    <div className="p-3.5 fintech-subcard rounded-xl space-y-2.5">
      <div className="flex items-center justify-between">
        <SkeletonBox className="h-8 w-28 rounded-xl" />
        <SkeletonBox className="h-8 w-32 rounded-xl" />
      </div>
      <div className="flex items-center justify-between pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
        <SkeletonLine className="h-3 w-28" />
        <SkeletonLine className="h-3 w-24" />
      </div>
    </div>
    <div className="space-y-3 pt-1">
      {[100, 96, 88, 100, 92, 78, 100, 94, 84].map((w, idx) => (
        <SkeletonLine
          key={idx}
          className="h-3.5"
          accent={false}
        />
      )).map((node, idx) => (
        <div key={idx} style={{ width: `${[100, 96, 88, 100, 92, 78, 100, 94, 84][idx]}%` }}>
          {node}
        </div>
      ))}
    </div>
  </div>
);

export const CalendarListSkeleton: React.FC<{ count?: number }> = ({ count = 6 }) => (
  <div aria-busy="true" aria-label="Memuat kalender ekonomi" className="space-y-2.5">
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="fintech-card rounded-2xl p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <SkeletonCircle className="w-6 h-6" />
            <SkeletonLine className="h-3.5 w-14" />
            <SkeletonBox className="h-5 w-16 rounded-md" accent />
          </div>
          <SkeletonLine className="h-3 w-16" />
        </div>
        <SkeletonLine className="h-4 w-4/5" />
        <div className="grid grid-cols-3 gap-2 pt-1">
          {[0, 1, 2].map((cell) => (
            <div key={cell} className="fintech-subcard rounded-xl p-2 space-y-1">
              <SkeletonLine className="h-2.5 w-12" />
              <SkeletonLine className="h-3.5 w-14" />
            </div>
          ))}
        </div>
      </div>
    ))}
  </div>
);

export const UpcomingEventsSkeleton: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <div aria-busy="true" aria-label="Memuat rilis ekonomi berikutnya" className="space-y-2">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="p-2.5 fintech-subcard rounded-xl flex items-center justify-between gap-2.5"
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <SkeletonCircle className="w-5 h-5" />
          <div className="space-y-1.5 flex-1 min-w-0">
            <SkeletonLine className="h-3 w-4/5" />
            <SkeletonLine className="h-2.5 w-1/2" />
          </div>
        </div>
        <SkeletonBox className="h-6 w-14 rounded-lg shrink-0" accent />
      </div>
    ))}
  </div>
);

export const JournalKpiGridSkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div
    aria-busy="true"
    aria-label="Memuat metrik akun"
    className="grid grid-cols-2 sm:grid-cols-4 gap-2"
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="fintech-subcard rounded-xl p-2.5 space-y-1.5">
        <SkeletonLine className="h-2.5 w-16" />
        <SkeletonLine className="h-4 w-24" accent={idx === 0} />
      </div>
    ))}
  </div>
);

export const JournalEvaluationSkeleton: React.FC = () => (
  <div aria-busy="true" aria-label="Memuat evaluasi performa" className="space-y-3">
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
      {Array.from({ length: 4 }).map((_, idx) => (
        <div key={idx} className="fintech-subcard rounded-xl p-3 space-y-2">
          <SkeletonLine className="h-2.5 w-20" />
          <SkeletonLine className="h-5 w-16" accent={idx === 0} />
          <SkeletonLine className="h-2 w-24" />
        </div>
      ))}
    </div>
    <div className="fintech-subcard rounded-xl p-3 space-y-2">
      <div className="flex items-center justify-between">
        <SkeletonLine className="h-3 w-32" />
        <SkeletonLine className="h-3 w-16" />
      </div>
      <div className="h-36 flex items-end gap-1.5 pt-2">
        {[28, 36, 44, 41, 56, 62, 58, 71, 79, 86, 82, 94].map((h, i) => (
          <div key={i} style={{ height: `${h}%` }} className="flex-1 mfx-skeleton rounded-t-md" />
        ))}
      </div>
    </div>
  </div>
);

export const JournalCalendarSkeleton: React.FC = () => (
  <div aria-busy="true" aria-label="Memuat kalender jurnal" className="space-y-2">
    <div className="grid grid-cols-7 gap-1.5">
      {Array.from({ length: 7 }).map((_, i) => (
        <SkeletonLine key={`hd_${i}`} className="h-3 w-full" />
      ))}
    </div>
    <div className="grid grid-cols-7 gap-1.5">
      {Array.from({ length: 35 }).map((_, i) => (
        <div key={i} className="h-14 sm:h-16 rounded-xl fintech-subcard p-1.5 flex flex-col justify-between">
          <SkeletonLine className="h-2.5 w-5" />
          <SkeletonLine className="h-2.5 w-10" />
        </div>
      ))}
    </div>
  </div>
);

export const JournalTableSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => (
  <div aria-busy="true" aria-label="Memuat daftar transaksi" className="space-y-2">
    {Array.from({ length: rows }).map((_, idx) => (
      <div
        key={idx}
        className="fintech-subcard rounded-xl p-3 flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <SkeletonCircle className="w-7 h-7" />
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <SkeletonLine className="h-3.5 w-20" />
              <SkeletonBox className="h-4 w-12 rounded-md" accent />
            </div>
            <SkeletonLine className="h-2.5 w-36" />
          </div>
        </div>
        <div className="text-right space-y-1.5 shrink-0">
          <SkeletonLine className="h-3.5 w-16 ml-auto" />
          <SkeletonLine className="h-2.5 w-12 ml-auto" />
        </div>
      </div>
    ))}
  </div>
);

export const MessagesChatSkeleton: React.FC<{ count?: number }> = ({ count = 5 }) => (
  <div aria-busy="true" aria-label="Memuat pesan komunitas" className="space-y-3 py-2">
    {Array.from({ length: count }).map((_, idx) => {
      const isMine = idx % 3 === 1;
      return (
        <div
          key={idx}
          className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
        >
          <div
            className={`rounded-2xl p-3 space-y-2 ${
              isMine
                ? 'fintech-bubble-mine w-[72%] sm:w-[54%]'
                : 'fintech-card w-[82%] sm:w-[64%]'
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <SkeletonLine className="h-2.5 w-20" accent />
              <SkeletonLine className="h-2.5 w-10" />
            </div>
            <SkeletonLine className="h-3.5 w-full" />
            <SkeletonLine className="h-3.5 w-4/5" />
          </div>
        </div>
      );
    })}
  </div>
);

export const LiveTvPlayerSkeleton: React.FC = () => (
  <div
    aria-busy="true"
    aria-label="Memuat siaran langsung"
    className="w-full h-full flex flex-col justify-between p-4 bg-[#131722]"
  >
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-2">
        <SkeletonBox className="h-6 w-20 rounded-md" accent />
        <SkeletonLine className="h-3.5 w-32" />
      </div>
      <SkeletonBox className="h-6 w-14 rounded-md" />
    </div>
    <div className="flex flex-col items-center gap-3 my-auto">
      <SkeletonCircle className="w-14 h-14" accent />
      <SkeletonLine className="h-3.5 w-44" />
      <SkeletonLine className="h-2.5 w-32" />
    </div>
    <div className="flex items-center justify-between gap-3">
      <div className="flex items-center gap-2">
        <SkeletonBox className="h-7 w-7 rounded-lg" />
        <SkeletonBox className="h-7 w-7 rounded-lg" />
        <SkeletonBox className="h-5 w-12 rounded-md" />
      </div>
      <SkeletonBox className="h-7 w-16 rounded-lg" />
    </div>
  </div>
);

export const TvScheduleSkeleton: React.FC = () => (
  <div aria-busy="true" aria-label="Memuat jadwal siaran TV" className="space-y-3.5 py-1">
    <div className="p-3.5 sm:p-4 rounded-2xl fintech-subcard space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <SkeletonBox className="h-5 w-28 rounded-md" accent />
          <SkeletonBox className="h-5 w-20 rounded-md" />
        </div>
        <SkeletonBox className="h-5 w-24 rounded-md" />
      </div>
      <SkeletonLine className="h-5 w-3/4" />
      <SkeletonLine className="h-3.5 w-1/3" />
      <div className="space-y-1.5">
        <SkeletonLine className="h-3 w-full" />
        <SkeletonLine className="h-3 w-4/5" />
      </div>
      <div className="fintech-card p-2.5 rounded-xl space-y-2">
        <div className="flex items-center justify-between">
          <SkeletonLine className="h-3 w-28" />
          <SkeletonLine className="h-3 w-24" />
        </div>
        <SkeletonBox className="h-2 w-full rounded-full" accent />
      </div>
    </div>

    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
      {Array.from({ length: 4 }).map((_, idx) => (
        <div key={idx} className="p-3 fintech-subcard rounded-xl space-y-2">
          <div className="flex items-center justify-between">
            <SkeletonLine className="h-4 w-36" />
            <SkeletonBox className="h-4 w-20 rounded-md" />
          </div>
          <SkeletonLine className="h-3 w-1/2" />
          <SkeletonLine className="h-3 w-full" />
        </div>
      ))}
    </div>
  </div>
);

export const TvChannelGridSkeleton: React.FC<{ count?: number }> = ({ count = 8 }) => (
  <div
    aria-busy="true"
    aria-label="Memuat daftar saluran TV"
    className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
  >
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="p-3 rounded-2xl fintech-subcard flex items-center gap-3">
        <SkeletonBox className="w-11 h-11 rounded-xl shrink-0" />
        <div className="flex-1 min-w-0 space-y-1.5">
          <SkeletonLine className="h-3.5 w-32" />
          <SkeletonLine className="h-2.5 w-24" />
        </div>
        <SkeletonBox className="h-6 w-14 rounded-lg shrink-0" accent />
      </div>
    ))}
  </div>
);

export const PairListSkeleton: React.FC<{ count?: number }> = ({ count = 8 }) => (
  <div aria-busy="true" aria-label="Memuat daftar instrumen pasar" className="space-y-2">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="flex items-center justify-between px-2.5 py-2.5 sm:p-3 h-[68px] rounded-2xl fintech-subcard"
      >
        <div className="flex items-center gap-2.5 sm:gap-3 flex-1 min-w-0">
          <SkeletonCircle className="w-9 h-9" />
          <div className="space-y-1.5 flex-1 min-w-0">
            <div className="flex items-center gap-1.5">
              <SkeletonLine className="h-3.5 w-20" />
              <SkeletonLine className="h-3 w-28 hidden sm:block" />
            </div>
            <div className="flex items-center gap-1.5">
              <SkeletonBox className="h-4 w-14 rounded-md" />
              <SkeletonBox className="h-4 w-16 rounded-md" />
            </div>
          </div>
        </div>
        <div className="text-right space-y-1.5 shrink-0">
          <SkeletonLine className="h-3.5 w-16 ml-auto" />
          <SkeletonLine className="h-3 w-12 ml-auto" accent />
        </div>
      </div>
    ))}
  </div>
);

export const BrokerSearchSkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div aria-busy="true" aria-label="Mencari broker dan server" className="space-y-1.5 p-1.5 rounded-xl fintech-subcard">
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="p-2.5 rounded-xl fintech-card flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <SkeletonBox className="w-7 h-7 rounded-lg shrink-0" />
          <div className="space-y-1.5 min-w-0 flex-1">
            <SkeletonLine className="h-3.5 w-36" />
            <SkeletonLine className="h-2.5 w-24" />
          </div>
        </div>
        <SkeletonBox className="h-6 w-14 rounded-md shrink-0" />
      </div>
    ))}
  </div>
);

export const DonationMetricsSkeleton: React.FC = () => (
  <div aria-busy="true" aria-label="Memuat ringkasan donasi" className="space-y-3.5">
    <SkeletonBox className="h-11 w-52 mx-auto rounded-xl" />
    <div className="grid grid-cols-2 gap-3 border-y border-[#e5e5e5] dark:border-[#2a2e39] py-3">
      {[0, 1].map((i) => (
        <div key={i} className="space-y-1.5 flex flex-col items-center">
          <SkeletonLine className="h-2.5 w-24" />
          <SkeletonLine className="h-5 w-28" />
        </div>
      ))}
    </div>
    <SkeletonBox className="h-2.5 w-full rounded-full" accent />
  </div>
);

export const ChartCanvasSkeleton: React.FC<{
  bottomOffset?: number;
  topOffset?: number;
  isFullscreen?: boolean;
}> = ({ bottomOffset = 0, topOffset = 0, isFullscreen = false }) => {
  const dynamicBottomPadding =
    bottomOffset > 0
      ? `${bottomOffset + 48}px`
      : isFullscreen
      ? 'calc(112px + env(safe-area-inset-bottom, 0px))'
      : 'calc(176px + env(safe-area-inset-bottom, 0px))';
  const dynamicTopPadding =
    topOffset > 0
      ? `${topOffset + 12}px`
      : undefined;

  return (
    <div
      aria-busy="true"
      aria-label="Memuat grafik harga"
      style={{
        paddingBottom: dynamicBottomPadding,
        ...(dynamicTopPadding ? { paddingTop: dynamicTopPadding } : {}),
      }}
      className="w-full h-full flex flex-col justify-between px-4 sm:px-6 pt-[calc(118px+env(safe-area-inset-top,0px))] sm:pt-[calc(126px+env(safe-area-inset-top,0px))] bg-[#ffffff] dark:bg-[#131722] select-none"
    >
      {/* Simulated Candlestick Field + Price Axis */}
      <div className="flex-1 flex items-end gap-3 py-2 sm:py-4 min-h-0">
        <div className="flex-1 h-full flex items-end justify-between gap-1.5 px-1">
          {[
            { h: 36, o: 12 },
            { h: 52, o: 18 },
            { h: 44, o: 24 },
            { h: 64, o: 30 },
            { h: 58, o: 26 },
            { h: 72, o: 38 },
            { h: 48, o: 22 },
            { h: 68, o: 34 },
            { h: 82, o: 42 },
            { h: 74, o: 36 },
            { h: 62, o: 28 },
            { h: 88, o: 46 },
            { h: 76, o: 40 },
            { h: 92, o: 48 },
          ].map((bar, i) => (
            <div
              key={i}
              className="flex-1 h-full flex flex-col justify-end items-center"
              style={{ paddingBottom: `${bar.o * 0.45}%` }}
            >
              <div className="w-[2px] h-3 mfx-skeleton rounded-full mb-0.5" />
              <div
                style={{ height: `${Math.max(18, bar.h * 0.55)}%` }}
                className={`w-full max-w-[14px] mfx-skeleton rounded-sm ${i % 3 === 0 ? 'mfx-skeleton-accent' : ''}`}
              />
              <div className="w-[2px] h-3 mfx-skeleton rounded-full mt-0.5" />
            </div>
          ))}
        </div>

        {/* Simulated Right Price Axis */}
        <div className="w-14 sm:w-16 h-full flex flex-col justify-between py-2 border-l border-[#e5e5e5]/70 dark:border-[#2a2e39]/70 pl-2">
          {Array.from({ length: 6 }).map((_, idx) => (
            <SkeletonLine
              key={idx}
              className="h-3 w-full"
              accent={idx === 2}
            />
          ))}
        </div>
      </div>

      {/* Bottom Status Pill — positioned cleanly above BacktestQuickTradeBar, BottomBar & MobileBottomNav */}
      <div className="flex items-center justify-center pt-2 shrink-0">
        <div className="fintech-capsule rounded-full px-3.5 py-1.5 sm:px-4 sm:py-2 flex items-center gap-2 max-w-full">
          <span className="w-2 h-2 rounded-full bg-[#ea580c] dark:bg-[#fb923c] animate-pulse shrink-0" />
          <span className="text-[10px] sm:text-[11px] font-mono-num font-bold uppercase tracking-wider text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap">
            Memuat Data Chart Live...
          </span>
        </div>
      </div>
    </div>
  );
};

export const VpsTelemetrySkeleton: React.FC = () => (
  <div aria-busy="true" aria-label="Memuat telemetri VPS" className="grid grid-cols-1 sm:grid-cols-3 gap-2">
    {Array.from({ length: 3 }).map((_, idx) => (
      <div key={idx} className="fintech-subcard rounded-xl p-2.5 space-y-2">
        <div className="flex items-center justify-between">
          <SkeletonLine className="h-2.5 w-14" />
          <SkeletonLine className="h-2.5 w-16" accent />
        </div>
        <SkeletonLine className="h-4 w-20" />
        <SkeletonBox className="h-1.5 w-full rounded-full" accent />
        <SkeletonLine className="h-2.5 w-32" />
      </div>
    ))}
  </div>
);

export const AiMessageSkeleton: React.FC = () => (
  <div aria-busy="true" aria-label="Menyusun analisis AI" className="space-y-2.5 py-1">
    <div className="flex items-center gap-2">
      <SkeletonBox className="h-3.5 w-24 rounded-md" accent />
      <SkeletonLine className="h-2.5 w-16" />
    </div>
    <SkeletonLine className="h-3 w-full" />
    <SkeletonLine className="h-3 w-11/12" />
    <SkeletonLine className="h-3 w-4/5" />
    <SkeletonLine className="h-3 w-2/3" />
  </div>
);

export const BacktestAccountSummarySkeleton: React.FC = () => (
  <div aria-busy="true" aria-label="Memuat ringkasan akun trading" className="space-y-3">
    <div className="flex items-start justify-between gap-2">
      <div className="space-y-2 flex-1 min-w-0">
        <div className="flex items-baseline gap-2">
          <SkeletonLine className="h-7 w-32" accent />
          <SkeletonLine className="h-4 w-10" />
        </div>
        <SkeletonLine className="h-3 w-44" />
      </div>
      <SkeletonBox className="h-6 w-24 rounded-full shrink-0" />
    </div>
    <div className="space-y-2 pt-1">
      <div className="flex items-center justify-between">
        <SkeletonLine className="h-3 w-16" />
        <SkeletonLine className="h-3.5 w-24" />
      </div>
      <div className="flex items-center justify-between">
        <SkeletonLine className="h-3 w-24" />
        <SkeletonLine className="h-3.5 w-24" />
      </div>
    </div>
  </div>
);

export const BacktestPositionListSkeleton: React.FC<{
  count?: number;
  withHeaderBar?: boolean;
}> = ({ count = 3, withHeaderBar = true }) => (
  <div aria-busy="true" aria-label="Memuat daftar posisi trading" className="space-y-2.5">
    {withHeaderBar && (
      <div className="flex items-center justify-between gap-2 px-0.5 pb-1">
        <div className="flex items-center gap-2">
          <SkeletonLine className="h-3 w-16" />
          <SkeletonLine className="h-4 w-20" accent />
        </div>
        <SkeletonBox className="h-8 w-28 rounded-xl" />
      </div>
    )}
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="fintech-subcard rounded-2xl p-3 flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <SkeletonCircle className="w-8 h-8" />
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <SkeletonLine className="h-3.5 w-20" />
              <SkeletonBox className="h-4 w-8 rounded-md" />
              <SkeletonBox className="h-4 w-8 rounded-md" />
            </div>
            <SkeletonLine className="h-3 w-36" />
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="space-y-1.5 text-right">
            <SkeletonLine className="h-3.5 w-16 ml-auto" accent />
            <SkeletonLine className="h-3 w-14 ml-auto" />
          </div>
          <SkeletonBox className="w-8 h-8 rounded-xl" />
        </div>
      </div>
    ))}
  </div>
);

export const BacktestStatsSkeleton: React.FC = () => (
  <div aria-busy="true" aria-label="Memuat statistik trading" className="space-y-3">
    <div className="grid grid-cols-2 gap-2.5">
      {Array.from({ length: 4 }).map((_, idx) => (
        <div key={idx} className="fintech-subcard rounded-2xl p-3 space-y-2">
          <SkeletonLine className="h-2.5 w-20" />
          <SkeletonLine className="h-5 w-24" accent={idx === 0} />
          <SkeletonLine className="h-2.5 w-16" />
        </div>
      ))}
    </div>
    <div className="fintech-subcard rounded-2xl p-3.5 space-y-2.5">
      <div className="flex items-center justify-between">
        <SkeletonLine className="h-3 w-28" />
        <SkeletonLine className="h-3 w-16" />
      </div>
      <div className="h-28 flex items-end gap-1.5 pt-2">
        {[24, 40, 35, 55, 62, 50, 74, 82, 76, 92].map((h, i) => (
          <div key={i} style={{ height: `${h}%` }} className="flex-1 mfx-skeleton rounded-t-md" />
        ))}
      </div>
    </div>
  </div>
);

export const MetaTraderSummaryGridSkeleton: React.FC = () => (
  <div
    aria-busy="true"
    aria-label="Memuat saldo MetaTrader"
    className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1"
  >
    {Array.from({ length: 4 }).map((_, idx) => (
      <div key={idx} className="p-2.5 rounded-xl fintech-subcard space-y-1.5">
        <SkeletonLine className="h-2.5 w-16" />
        <SkeletonLine className="h-4 w-20" accent={idx === 0} />
      </div>
    ))}
  </div>
);

export const VpsStatusGridSkeleton: React.FC = () => (
  <div
    aria-busy="true"
    aria-label="Memuat status engine VPS"
    className="grid grid-cols-2 sm:grid-cols-3 gap-2"
  >
    {Array.from({ length: 6 }).map((_, idx) => (
      <div key={idx} className="p-2.5 rounded-xl fintech-subcard space-y-1.5">
        <SkeletonLine className="h-2.5 w-20" />
        <SkeletonLine className="h-4 w-24" accent={idx === 0 || idx === 3} />
      </div>
    ))}
  </div>
);

