import React, { useMemo } from 'react';
import { Power } from 'lucide-react';
import { MasterFxBrandLogo } from './MasterFxBrandLogo';

export interface VpsRackFaceplateProps {
  host: string;
  hostname?: string | null;
  osName?: string | null;
  vpsRunning: boolean;
  reachableExternally: boolean;
  autoTradeEnabled: boolean;
  brokerStatus: 'connected' | 'disconnected' | 'reconnecting';
  mtStatus: 'connected' | 'disconnected' | 'reconnecting';
  mtPlatform?: 'mt4' | 'mt5';
  mtAccountNumber?: string;
  marketFeedStatus: 'live' | 'stale' | 'offline';
  hasExecutionError: boolean;
  cpuCores?: number | null;
  cpuUsagePct?: number | null;
  ramTotalBytes?: number | null;
  ramUsedBytes?: number | null;
  processRssBytes?: number | null;
  diskTotalBytes?: number | null;
  diskUsedBytes?: number | null;
  uptimeLabel: string;
  lastTickLabel: string;
  syncConfirmed: boolean;
  onPowerClick?: () => void;
}

type FaceplateState = 'optimal' | 'warning' | 'error' | 'offline';

function resolveFaceplateState(props: VpsRackFaceplateProps): FaceplateState {
  if (!props.vpsRunning || !props.reachableExternally) return 'offline';
  if (props.hasExecutionError) return 'warning';
  if (
    props.brokerStatus === 'disconnected' ||
    props.mtStatus === 'disconnected' ||
    props.marketFeedStatus === 'offline'
  ) {
    return 'error';
  }
  if (
    props.brokerStatus === 'reconnecting' ||
    props.mtStatus === 'reconnecting' ||
    props.marketFeedStatus === 'stale' ||
    !props.syncConfirmed
  ) {
    return 'warning';
  }
  return 'optimal';
}

function formatCapacity(bytes?: number | null, fallback = '—'): string {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) {
    return fallback;
  }
  const mb = bytes / (1024 * 1024);
  if (mb >= 990) {
    const gb = bytes / (1024 * 1024 * 1024);
    return gb >= 10 ? `${Math.round(gb)} GB` : `${gb.toFixed(1).replace(/\.0$/, '')} GB`;
  }
  return `${Math.round(mb)} MB`;
}

/**
 * Pure JS & CSS MasterFX-branded VPS hardware telemetry panel.
 * Light institutional white/black/orange aesthetic with full dark-mode support.
 */
export const VpsRackFaceplate: React.FC<VpsRackFaceplateProps> = React.memo((props) => {
  const state = resolveFaceplateState(props);

  const displayName = useMemo(() => {
    const hn = (props.hostname || '').trim();
    if (hn) return hn;
    return (props.host || 'masterfx-vps').trim();
  }, [props.hostname, props.host]);

  const displayOs = useMemo(() => {
    const raw = (props.osName || '').trim();
    if (!raw) return 'linux server';
    return raw.toLowerCase().slice(0, 28);
  }, [props.osName]);

  const sessionLine = useMemo(() => {
    const parts: string[] = [];
    if (props.mtAccountNumber) {
      parts.push(`${(props.mtPlatform || 'mt5').toLowerCase()} #${props.mtAccountNumber}`);
    } else if (props.vpsRunning) {
      parts.push(props.autoTradeEnabled ? 'auto-trade aktif' : 'standby');
    } else {
      parts.push('offline');
    }
    if (props.uptimeLabel && props.uptimeLabel !== '-') {
      parts.push(props.uptimeLabel.toLowerCase());
    }
    return parts.join(' · ');
  }, [
    props.mtAccountNumber,
    props.mtPlatform,
    props.vpsRunning,
    props.autoTradeEnabled,
    props.uptimeLabel,
  ]);

  // CPU 2x8 LED Matrix calculations
  const cpuPct =
    typeof props.cpuUsagePct === 'number' && Number.isFinite(props.cpuUsagePct)
      ? Math.max(0, Math.min(100, props.cpuUsagePct))
      : props.vpsRunning
        ? 8
        : 0;
  const totalDots = 16;
  const litDotCount = !props.vpsRunning
    ? 0
    : Math.max(1, Math.min(totalDots, Math.round((cpuPct / 100) * totalDots)));
  const cpuCoreLabel = `${props.cpuCores && props.cpuCores > 0 ? props.cpuCores : 1} vCPU`;

  // RAM 7-slot vertical stack calculations (ink black = system used, MasterFX orange = process RSS)
  const ramTotal =
    typeof props.ramTotalBytes === 'number' && props.ramTotalBytes > 0
      ? props.ramTotalBytes
      : null;
  const ramUsed =
    typeof props.ramUsedBytes === 'number' && props.ramUsedBytes >= 0
      ? props.ramUsedBytes
      : null;
  const rssBytes =
    typeof props.processRssBytes === 'number' && props.processRssBytes >= 0
      ? props.processRssBytes
      : null;

  const ramTotalLabel = formatCapacity(ramTotal, '— MB');
  const ramSlotCount = 7;
  const ramUsedPct =
    ramTotal && ramUsed !== null
      ? Math.max(0, Math.min(100, (ramUsed / ramTotal) * 100))
      : props.vpsRunning
        ? 22
        : 0;
  const ramFilledSlots = !props.vpsRunning
    ? 0
    : Math.max(1, Math.min(ramSlotCount, Math.ceil((ramUsedPct / 100) * ramSlotCount)));
  const rssRatioWithinUsed =
    ramUsed && rssBytes !== null && ramUsed > 0
      ? Math.max(0.24, Math.min(0.65, rssBytes / ramUsed))
      : 0.36;

  // Disk 2x2 SSD bar array calculations
  const diskTotal =
    typeof props.diskTotalBytes === 'number' && props.diskTotalBytes > 0
      ? props.diskTotalBytes
      : null;
  const diskUsed =
    typeof props.diskUsedBytes === 'number' && props.diskUsedBytes >= 0
      ? props.diskUsedBytes
      : null;
  const diskTotalLabel = formatCapacity(diskTotal, '— GB');
  const diskPct =
    diskTotal && diskUsed !== null
      ? Math.max(0, Math.min(100, (diskUsed / diskTotal) * 100))
      : props.vpsRunning
        ? 12
        : 0;

  const statusTag =
    state === 'optimal'
      ? 'LIVE'
      : state === 'warning'
        ? props.hasExecutionError
          ? 'WARN'
          : 'SYNC'
        : state === 'error'
          ? 'ALERT'
          : 'OFF';

  const statusTextClass =
    state === 'optimal'
      ? 'text-[#089981] dark:text-[#34d399]'
      : state === 'warning'
        ? 'text-[#ea580c] dark:text-[#fb923c]'
        : state === 'error'
          ? 'text-[#f23645] dark:text-[#f87171]'
          : 'text-[#737373] dark:text-[#8a8a8a]';

  const statusDotClass =
    state === 'optimal'
      ? 'bg-[#089981]'
      : state === 'warning'
        ? 'bg-[#ea580c]'
        : state === 'error'
          ? 'bg-[#f23645]'
          : 'bg-[#a3a3a3] dark:bg-[#52525b]';

  const powerOuterClass =
    state === 'optimal'
      ? 'bg-[#089981]/10 border-[#089981]/25 hover:border-[#ea580c]/50'
      : state === 'warning'
        ? 'bg-[#ea580c]/10 border-[#ea580c]/30 hover:border-[#ea580c]/60'
        : state === 'error'
          ? 'bg-[#f23645]/10 border-[#f23645]/30 hover:border-[#f23645]/60'
          : 'bg-[#f4f4f5] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] hover:border-[#ea580c]/40';

  const powerIconClass =
    state === 'optimal'
      ? 'text-[#089981] dark:text-[#34d399]'
      : state === 'warning'
        ? 'text-[#ea580c] dark:text-[#fb923c]'
        : state === 'error'
          ? 'text-[#f23645] dark:text-[#f87171]'
          : 'text-[#737373] dark:text-[#8a8a8a]';

  const cpuActiveColor = cpuPct >= 75 ? '#f23645' : '#ea580c';
  const cpuActiveGlow =
    cpuPct >= 75 ? '0 0 5px rgba(242,54,69,0.45)' : '0 0 5px rgba(234,88,12,0.38)';

  const diskGradient =
    diskPct >= 90
      ? 'linear-gradient(90deg, #dc2626 0%, #f23645 100%)'
      : diskPct >= 75
        ? 'linear-gradient(90deg, #c2410c 0%, #ea580c 100%)'
        : 'linear-gradient(90deg, #059669 0%, #089981 100%)';

  return (
    <section
      aria-label="Panel Server VPS MasterFX"
      className="relative w-full select-none rounded-2xl bg-white dark:bg-[#1a1e28] border border-[#e5e5e5] dark:border-[#2a2e39] overflow-hidden shadow-[0_1px_3px_rgba(19,23,34,0.04)]"
    >
      {/* Signature MasterFX Orange + Black Architectural Top Accent */}
      <div aria-hidden="true" className="h-[3px] w-full flex">
        <span className="h-full w-[62%] bg-[#ea580c]" />
        <span className="h-full w-[2px] bg-white dark:bg-[#1a1e28]" />
        <span className="h-full flex-1 bg-[#131722] dark:bg-[#e5e5e5]" />
      </div>

      {/* Upper Identity Row: MasterFX Symbol + Host Metadata + Power/Refresh Control */}
      <div className="px-3.5 py-3.5 sm:px-5 sm:py-4 flex items-center gap-3 sm:gap-3.5 bg-[#fafafa] dark:bg-[#151922] border-b border-[#ececec] dark:border-[#262b36]">
        <div className="relative shrink-0">
          <MasterFxBrandLogo
            size="lg"
            rounded="lg"
            bg="#ffffff"
            primaryColor="#131722"
            accentColor="#ea580c"
            className="w-11 h-11 sm:w-12 sm:h-12 !border-[#e5e5e5] dark:!border-[#2a2e39] shadow-[0_1px_2px_rgba(19,23,34,0.06)]"
          />
        </div>

        <div className="flex-1 min-w-0 flex flex-col gap-0.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[10px] font-bold tracking-[0.06em] uppercase text-[#ea580c] whitespace-nowrap shrink-0">
                MasterFX
              </span>
              <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#3f4554] text-[10px]">
                ·
              </span>
              <span
                className={`inline-flex items-center gap-1 text-[10px] font-mono-num font-bold tracking-[0.06em] whitespace-nowrap shrink-0 ${statusTextClass}`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${statusDotClass}`} />
                {statusTag}
              </span>
            </div>
          </div>

          <h2 className="text-[16px] sm:text-[18px] font-mono-num font-extrabold tracking-tight text-[#131722] dark:text-[#f5f5f5] leading-tight truncate">
            {displayName}
          </h2>

          <p className="text-[10.5px] sm:text-[11.5px] font-mono-num font-medium text-[#737373] dark:text-[#9ca3af] leading-snug truncate">
            {sessionLine}
          </p>
          <p className="text-[9.5px] sm:text-[10.5px] font-mono-num text-[#8a8a8a] dark:text-[#7a8291] leading-none truncate">
            {displayOs}
          </p>
        </div>

        {/* Tactile Circular Power / Refresh Control */}
        <button
          type="button"
          onClick={props.onPowerClick}
          title="Segarkan Status VPS"
          aria-label={`Status VPS ${statusTag}. Ketuk untuk segarkan status.`}
          className={`relative shrink-0 w-11 h-11 sm:w-12 sm:h-12 rounded-full border p-1 flex items-center justify-center cursor-pointer active:scale-95 transition-[transform,border-color,background-color] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] ${powerOuterClass}`}
        >
          <span className="w-full h-full rounded-full bg-white dark:bg-[#1a1e28] border border-[#e5e5e5]/80 dark:border-[#2a2e39] flex items-center justify-center shadow-[0_1px_2px_rgba(19,23,34,0.08)]">
            <Power className={`w-4.5 h-4.5 sm:w-5 sm:h-5 transition-colors duration-200 ${powerIconClass}`} />
          </span>
        </button>
      </div>

      {/* Lower Row: 3 Precision Hardware Meters (CPU | RAM | Storage) */}
      <div className="px-3.5 py-3.5 sm:px-5 sm:py-4 grid grid-cols-3 gap-2.5 sm:gap-4 items-start bg-white dark:bg-[#1a1e28]">
        {/* Module 1: CPU 2x8 Matrix (MasterFX Orange) */}
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex items-baseline justify-between gap-1 px-0.5">
            <span className="text-[9.5px] sm:text-[10px] font-bold tracking-[0.06em] uppercase text-[#737373] dark:text-[#8a8a8a]">
              CPU
            </span>
            <span className="text-[10px] sm:text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5]">
              {props.vpsRunning ? `${cpuPct < 10 ? cpuPct.toFixed(1).replace(/\.0$/, '') : Math.round(cpuPct)}%` : '—'}
            </span>
          </div>

          <div className="w-full h-[38px] sm:h-[42px] rounded-lg px-1.5 sm:px-2 py-1.5 grid grid-cols-8 grid-rows-2 gap-[3px] sm:gap-1 items-center justify-items-center bg-[#f4f4f5] dark:bg-[#11141c] border border-[#e5e5e5] dark:border-[#262b36]">
            {Array.from({ length: totalDots }).map((_, idx) => {
              const isLit = idx < litDotCount;
              return (
                <span
                  key={idx}
                  className={
                    isLit
                      ? 'w-[6px] h-[6px] sm:w-2 sm:h-2 rounded-full transition-colors duration-300'
                      : 'w-[6px] h-[6px] sm:w-2 sm:h-2 rounded-full bg-[#d4d4d8] dark:bg-[#2a2f3d] transition-colors duration-300'
                  }
                  style={
                    isLit
                      ? {
                          backgroundColor: cpuActiveColor,
                          boxShadow: cpuActiveGlow,
                        }
                      : undefined
                  }
                />
              );
            })}
          </div>

          <span className="text-[10.5px] sm:text-[11.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] tracking-tight leading-none truncate px-0.5">
            {cpuCoreLabel}
          </span>
        </div>

        {/* Module 2: RAM 7-Segment Stack (MasterFX Black + Orange) */}
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex items-baseline justify-between gap-1 px-0.5">
            <span className="text-[9.5px] sm:text-[10px] font-bold tracking-[0.06em] uppercase text-[#737373] dark:text-[#8a8a8a]">
              RAM
            </span>
            <span className="text-[10px] sm:text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5]">
              {props.vpsRunning ? `${Math.round(ramUsedPct)}%` : '—'}
            </span>
          </div>

          <div className="w-full h-[38px] sm:h-[42px] rounded-lg px-1.5 py-1.5 grid grid-cols-7 gap-[3px] sm:gap-1 items-stretch bg-[#f4f4f5] dark:bg-[#11141c] border border-[#e5e5e5] dark:border-[#262b36]">
            {Array.from({ length: ramSlotCount }).map((_, idx) => {
              const isActive = idx < ramFilledSlots;
              const topPct = Math.round((1 - rssRatioWithinUsed) * 100);
              return (
                <span
                  key={idx}
                  className="w-full h-full rounded-[2.5px] overflow-hidden flex flex-col bg-[#e4e4e7] dark:bg-[#232833]"
                >
                  {isActive && (
                    <>
                      <span
                        className="w-full bg-[#131722] dark:bg-[#e5e5e5] transition-[height] duration-300"
                        style={{ height: `${topPct}%` }}
                      />
                      <span className="w-full flex-1 bg-[#ea580c]" />
                    </>
                  )}
                </span>
              );
            })}
          </div>

          <span className="text-[10.5px] sm:text-[11.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] tracking-tight leading-none truncate px-0.5">
            {ramTotalLabel}
          </span>
        </div>

        {/* Module 3: Storage 2x2 SSD Array */}
        <div className="flex flex-col gap-1.5 min-w-0">
          <div className="flex items-baseline justify-between gap-1 px-0.5">
            <span className="text-[9.5px] sm:text-[10px] font-bold tracking-[0.06em] uppercase text-[#737373] dark:text-[#8a8a8a]">
              Disk
            </span>
            <span className="text-[10px] sm:text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5]">
              {props.vpsRunning ? `${Math.round(diskPct)}%` : '—'}
            </span>
          </div>

          <div className="w-full h-[38px] sm:h-[42px] rounded-lg px-1.5 py-1.5 grid grid-cols-2 grid-rows-2 gap-1 items-stretch bg-[#f4f4f5] dark:bg-[#11141c] border border-[#e5e5e5] dark:border-[#262b36]">
            {[0, 1, 2, 3].map((slotIdx) => {
              const slotStart = slotIdx * 25;
              const fillPct = props.vpsRunning
                ? Math.max(0, Math.min(100, ((diskPct - slotStart) / 25) * 100))
                : 0;
              const showFill = props.vpsRunning && (slotIdx === 0 ? Math.max(14, fillPct) : fillPct);
              return (
                <span
                  key={slotIdx}
                  className="relative w-full h-full rounded-[3px] overflow-hidden bg-[#e4e4e7] dark:bg-[#232833]"
                >
                  {showFill > 0 && (
                    <span
                      className="absolute inset-y-0 left-0 rounded-[2px] transition-[width] duration-500"
                      style={{
                        width: `${showFill}%`,
                        background: diskGradient,
                      }}
                    />
                  )}
                </span>
              );
            })}
          </div>

          <span className="text-[10.5px] sm:text-[11.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] tracking-tight leading-none truncate px-0.5">
            {diskTotalLabel}
          </span>
        </div>
      </div>

      {/* Quiet Footer Micro-Strip: Real Last Tick & RAM Legend */}
      <div className="px-3.5 py-2 sm:px-5 border-t border-[#f0f0f0] dark:border-[#262b36] bg-[#fafafa] dark:bg-[#151922] flex items-center justify-between gap-2 text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
        <div className="flex items-center gap-3 min-w-0">
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="w-2 h-2 rounded-[2px] bg-[#131722] dark:bg-[#e5e5e5]" />
            <span>Sys</span>
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="w-2 h-2 rounded-[2px] bg-[#ea580c]" />
            <span>App</span>
          </span>
        </div>
        <span className="truncate whitespace-nowrap">
          {props.lastTickLabel && props.lastTickLabel !== '-'
            ? `Tick · ${props.lastTickLabel}`
            : 'MasterFX Cloud Node'}
        </span>
      </div>
    </section>
  );
});

VpsRackFaceplate.displayName = 'VpsRackFaceplate';
