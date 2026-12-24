import React, { useMemo } from 'react';
import { Power } from 'lucide-react';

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
 * Pure JS & CSS industrial rack-mount VPS hardware faceplate.
 * Zero WebGL / zero Three.js / near-zero CPU & RAM usage.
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

  const metaLine = useMemo(() => {
    const parts: string[] = [];
    if (props.mtAccountNumber) {
      parts.push(`${(props.mtPlatform || 'mt5').toLowerCase()} #${props.mtAccountNumber}`);
    } else if (props.vpsRunning) {
      parts.push(props.autoTradeEnabled ? 'auto-trade on' : 'standby');
    } else {
      parts.push('offline');
    }
    if (props.uptimeLabel && props.uptimeLabel !== '-') {
      parts.push(props.uptimeLabel.toLowerCase());
    }
    return parts.join(' · ');
  }, [props.mtAccountNumber, props.mtPlatform, props.vpsRunning, props.autoTradeEnabled, props.uptimeLabel]);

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

  // RAM 7-slot vertical stack calculations (blue = worker/system used, amber = process RSS)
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

  // Screen & power button phosphor palettes
  const screenTextColor =
    state === 'optimal'
      ? '#6ee7a8'
      : state === 'warning'
        ? '#86efac'
        : state === 'error'
          ? '#fca5a5'
          : '#64748b';

  const screenGlowBg =
    state === 'error'
      ? 'radial-gradient(ellipse at 28% 35%, rgba(127,29,29,0.42), rgba(10,15,14,0.98) 72%)'
      : state === 'offline'
        ? 'radial-gradient(ellipse at 28% 35%, rgba(30,41,59,0.38), rgba(11,13,15,0.98) 72%)'
        : 'radial-gradient(ellipse at 28% 35%, rgba(16,64,44,0.55), rgba(8,14,12,0.98) 74%)';

  const powerColor =
    state === 'optimal'
      ? '#4ade80'
      : state === 'warning'
        ? '#fb923c'
        : state === 'error'
          ? '#f87171'
          : '#64748b';

  const powerGlow =
    state === 'optimal'
      ? '0 0 12px rgba(74,222,128,0.45)'
      : state === 'warning'
        ? '0 0 12px rgba(251,146,60,0.45)'
        : state === 'error'
          ? '0 0 12px rgba(248,113,113,0.45)'
          : 'none';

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

  return (
    <section
      aria-label="Panel Hardware Server VPS MasterFX"
      className="relative w-full select-none"
    >
      {/* Tactile Anodized Rack-Mount Chassis */}
      <div
        className="relative w-full rounded-[18px] p-[5px] sm:p-[6px] flex items-stretch gap-0"
        style={{
          background: 'linear-gradient(180deg, #343638 0%, #1d1f21 16%, #17191a 88%, #101112 100%)',
          boxShadow:
            '0 14px 28px -12px rgba(0,0,0,0.42), 0 4px 10px -2px rgba(0,0,0,0.28), inset 0 1px 0 rgba(255,255,255,0.14)',
        }}
      >
        {/* Left Mounting Ear + 2 Screw Holes */}
        <div
          aria-hidden="true"
          className="w-4 sm:w-5 shrink-0 flex flex-col justify-between items-center py-9 sm:py-11 rounded-l-[13px] border-r border-black/60"
          style={{
            background: 'linear-gradient(90deg, #2b2d2f 0%, #222426 100%)',
            boxShadow: 'inset -1px 0 0 rgba(255,255,255,0.06)',
          }}
        >
          {[0, 1].map((idx) => (
            <span
              key={idx}
              className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#0c0d0f]"
              style={{
                boxShadow:
                  'inset 0 2px 3px rgba(0,0,0,0.95), 0 1px 0 rgba(255,255,255,0.22)',
              }}
            />
          ))}
        </div>

        {/* Main Ribbed Brushed Faceplate Body */}
        <div
          className="flex-1 min-w-0 rounded-[11px] px-3.5 py-3.5 sm:px-5 sm:py-4 flex flex-col gap-3.5 sm:gap-4"
          style={{
            backgroundColor: '#1b1d1e',
            backgroundImage:
              'repeating-linear-gradient(90deg, rgba(255,255,255,0.028) 0px, rgba(255,255,255,0.028) 1px, transparent 1px, transparent 4px, rgba(0,0,0,0.16) 4px, rgba(0,0,0,0.16) 5px)',
            boxShadow:
              'inset 0 1px 0 rgba(255,255,255,0.08), inset 0 -1px 0 rgba(0,0,0,0.55), 0 0 0 1px rgba(0,0,0,0.65)',
          }}
        >
          {/* Upper Row: Recessed Phosphor Screen + Circular Power Button */}
          <div className="flex items-center gap-3 sm:gap-4">
            {/* Phosphor CRT/OLED Display */}
            <div
              className="relative flex-1 min-w-0 rounded-[10px] px-3.5 py-2.5 sm:px-4 sm:py-3 overflow-hidden border border-black/80"
              style={{
                background: screenGlowBg,
                boxShadow:
                  'inset 0 3px 10px rgba(0,0,0,0.75), 0 1px 0 rgba(255,255,255,0.06)',
              }}
            >
              {/* Ultra-subtle horizontal CRT scanlines */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 opacity-20"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(0deg, rgba(0,0,0,0.4) 0px, rgba(0,0,0,0.4) 1px, transparent 1px, transparent 3px)',
                }}
              />

              <div className="relative z-10 flex flex-col gap-0.5 font-mono-num">
                <div className="flex items-center justify-between gap-2">
                  <div
                    className="text-[16px] sm:text-[21px] font-black tracking-tight leading-tight truncate"
                    style={{
                      color: screenTextColor,
                      textShadow:
                        state === 'offline' ? 'none' : `0 0 10px ${screenTextColor}55`,
                    }}
                  >
                    {displayName}
                  </div>
                  <span
                    className="shrink-0 text-[8.5px] sm:text-[9px] font-black tracking-[0.14em] px-1.5 py-0.5 rounded border"
                    style={{
                      color: state === 'warning' ? '#fb923c' : screenTextColor,
                      borderColor:
                        state === 'warning' ? 'rgba(251,146,60,0.45)' : `${screenTextColor}44`,
                      backgroundColor:
                        state === 'warning' ? 'rgba(251,146,60,0.12)' : `${screenTextColor}14`,
                    }}
                  >
                    {statusTag}
                  </span>
                </div>

                <div
                  className="text-[11px] sm:text-[13.5px] font-semibold leading-snug truncate opacity-90"
                  style={{ color: screenTextColor }}
                >
                  {displayOs}
                </div>

                <div
                  className="text-[10.5px] sm:text-[13px] font-medium leading-snug truncate opacity-75"
                  style={{ color: screenTextColor }}
                >
                  {metaLine}
                </div>
              </div>
            </div>

            {/* Tactile Circular Recessed Power Button */}
            <button
              type="button"
              onClick={props.onPowerClick}
              title="Refresh Status VPS"
              aria-label={`Status VPS ${statusTag}. Ketuk untuk segarkan status.`}
              className="relative shrink-0 w-[62px] h-[62px] sm:w-[74px] sm:h-[74px] rounded-full flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
              style={{
                background: 'linear-gradient(180deg, #101112 0%, #2a2c2e 100%)',
                boxShadow:
                  'inset 0 3px 6px rgba(0,0,0,0.9), 0 1px 0 rgba(255,255,255,0.08)',
              }}
            >
              <span
                className="w-[46px] h-[46px] sm:w-[56px] sm:h-[56px] rounded-full flex items-center justify-center border border-black/80"
                style={{
                  background: 'radial-gradient(circle at 50% 25%, #2b2e31 0%, #151718 85%)',
                  boxShadow:
                    'inset 0 1px 1px rgba(255,255,255,0.1), 0 3px 6px rgba(0,0,0,0.65)',
                }}
              >
                <Power
                  className="w-5 h-5 sm:w-6 sm:h-6 transition-colors duration-300"
                  style={{
                    color: powerColor,
                    filter: powerGlow !== 'none' ? `drop-shadow(${powerGlow})` : undefined,
                  }}
                />
              </span>
            </button>
          </div>

          {/* Lower Row: 3 Tactile Hardware Meters (CPU Dots | RAM Stack | Disk SSD Bars) */}
          <div className="grid grid-cols-3 gap-2.5 sm:gap-4 items-start">
            {/* Module 1: CPU 2x8 LED Matrix */}
            <div className="flex flex-col items-center gap-1.5 min-w-0">
              <div
                className="w-full h-[38px] sm:h-[44px] rounded-[7px] px-1.5 sm:px-2 py-1.5 grid grid-cols-8 grid-rows-2 gap-1 items-center justify-items-center border border-black/80"
                style={{
                  background: '#111314',
                  boxShadow:
                    'inset 0 2px 5px rgba(0,0,0,0.85), 0 1px 0 rgba(255,255,255,0.06)',
                }}
              >
                {Array.from({ length: totalDots }).map((_, idx) => {
                  const isLit = idx < litDotCount;
                  const dotColor =
                    cpuPct >= 75
                      ? '#ef4444'
                      : idx < 1
                        ? '#ef4444'
                        : cpuPct >= 45
                          ? '#f59e0b'
                          : '#4ade80';
                  return (
                    <span
                      key={idx}
                      className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full transition-colors duration-300"
                      style={
                        isLit
                          ? {
                              background: `radial-gradient(circle at 35% 35%, #ffffffaa 0%, ${dotColor} 55%)`,
                              boxShadow: `0 0 6px ${dotColor}cc`,
                            }
                          : {
                              background: '#26292c',
                              boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.7)',
                            }
                      }
                    />
                  );
                })}
              </div>
              <span className="text-[10.5px] sm:text-[12px] font-mono-num font-bold text-[#a8adb3] tracking-wide leading-none truncate">
                {cpuCoreLabel}
              </span>
            </div>

            {/* Module 2: RAM 7-Segment Vertical Bar Stack */}
            <div className="flex flex-col items-center gap-1.5 min-w-0">
              <div
                className="w-full h-[38px] sm:h-[44px] rounded-[7px] px-1.5 py-1.5 grid grid-cols-7 gap-1 items-stretch border border-black/80"
                style={{
                  background: '#111314',
                  boxShadow:
                    'inset 0 2px 5px rgba(0,0,0,0.85), 0 1px 0 rgba(255,255,255,0.06)',
                }}
              >
                {Array.from({ length: ramSlotCount }).map((_, idx) => {
                  const isActive = idx < ramFilledSlots;
                  const topPct = Math.round((1 - rssRatioWithinUsed) * 100);
                  return (
                    <span
                      key={idx}
                      className="w-full h-full rounded-[2.5px] overflow-hidden flex flex-col"
                      style={{
                        background: '#232629',
                        boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.65)',
                      }}
                    >
                      {isActive && (
                        <>
                          <span
                            className="w-full"
                            style={{
                              height: `${topPct}%`,
                              background: 'linear-gradient(180deg, #60a5fa 0%, #3b82f6 100%)',
                              boxShadow: '0 0 4px rgba(59,130,246,0.6)',
                            }}
                          />
                          <span
                            className="w-full flex-1"
                            style={{
                              background: 'linear-gradient(180deg, #facc15 0%, #ca8a04 100%)',
                            }}
                          />
                        </>
                      )}
                    </span>
                  );
                })}
              </div>
              <span className="text-[10.5px] sm:text-[12px] font-mono-num font-bold text-[#a8adb3] tracking-wide leading-none truncate">
                {ramTotalLabel}
              </span>
            </div>

            {/* Module 3: Storage 2x2 SSD Drive Array */}
            <div className="flex flex-col items-center gap-1.5 min-w-0">
              <div
                className="w-full h-[38px] sm:h-[44px] rounded-[7px] px-1.5 py-1.5 grid grid-cols-2 grid-rows-2 gap-1 items-stretch border border-black/80"
                style={{
                  background: '#111314',
                  boxShadow:
                    'inset 0 2px 5px rgba(0,0,0,0.85), 0 1px 0 rgba(255,255,255,0.06)',
                }}
              >
                {[0, 1, 2, 3].map((slotIdx) => {
                  const slotStart = slotIdx * 25;
                  const fillPct = props.vpsRunning
                    ? Math.max(0, Math.min(100, ((diskPct - slotStart) / 25) * 100))
                    : 0;
                  const showFill = props.vpsRunning && (slotIdx === 0 ? Math.max(14, fillPct) : fillPct);
                  return (
                    <span
                      key={slotIdx}
                      className="relative w-full h-full rounded-[3px] overflow-hidden"
                      style={{
                        background: '#25282b',
                        boxShadow: 'inset 0 1px 2px rgba(0,0,0,0.7)',
                      }}
                    >
                      {showFill > 0 && (
                        <span
                          className="absolute inset-y-0 left-0 rounded-[2px] transition-[width] duration-500"
                          style={{
                            width: `${showFill}%`,
                            background: 'linear-gradient(90deg, #16a34a 0%, #4ade80 100%)',
                            boxShadow: '0 0 6px rgba(74,222,128,0.55)',
                          }}
                        />
                      )}
                    </span>
                  );
                })}
              </div>
              <span className="text-[10.5px] sm:text-[12px] font-mono-num font-bold text-[#a8adb3] tracking-wide leading-none truncate">
                {diskTotalLabel}
              </span>
            </div>
          </div>
        </div>

        {/* Right Mounting Ear + 2 Screw Holes */}
        <div
          aria-hidden="true"
          className="w-4 sm:w-5 shrink-0 flex flex-col justify-between items-center py-9 sm:py-11 rounded-r-[13px] border-l border-black/60"
          style={{
            background: 'linear-gradient(270deg, #2b2d2f 0%, #222426 100%)',
            boxShadow: 'inset 1px 0 0 rgba(255,255,255,0.06)',
          }}
        >
          {[0, 1].map((idx) => (
            <span
              key={idx}
              className="w-2.5 h-2.5 sm:w-3 sm:h-3 rounded-full bg-[#0c0d0f]"
              style={{
                boxShadow:
                  'inset 0 2px 3px rgba(0,0,0,0.95), 0 1px 0 rgba(255,255,255,0.22)',
              }}
            />
          ))}
        </div>
      </div>
    </section>
  );
});

VpsRackFaceplate.displayName = 'VpsRackFaceplate';
