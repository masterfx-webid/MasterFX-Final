import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Home, RefreshCw, Server, X } from 'lucide-react';
import {
  CloudflareUsageData,
  fetchServerStatuses,
  isServerItemDown,
  SERVER_STATUS_UPDATED_EVENT,
  type ServerStatusItem,
  type ServerStatusResponse,
} from '../services/cloudflareAnalyticsService';
import {
  getCurrentBridgeServerId,
  MASTERFX_SERVERS,
  requestSwitchServer,
} from '../services/serverBridgeService';

export interface CloudflareCreditExhaustedPopupProps {
  usage: CloudflareUsageData;
  isRefreshing?: boolean;
  onRefresh: () => void;
  onSwitchServer?: () => void;
}

function getNextUtcMidnightMs(nowMs: number): number {
  const d = new Date(nowMs);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
}

function resolveResetTargetMs(iso: string | null | undefined, nowMs: number): number {
  if (iso) {
    const parsed = Date.parse(iso);
    if (Number.isFinite(parsed) && parsed > nowMs) {
      return parsed;
    }
    if (Number.isFinite(parsed) && parsed <= nowMs) {
      // Target already passed: hold at 00:00:00 while awaiting recovery refresh
      return parsed;
    }
  }
  return getNextUtcMidnightMs(nowMs);
}

function splitDuration(remainingMs: number): { hours: string; minutes: string; seconds: string } {
  const totalSeconds = Math.max(0, Math.floor(remainingMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return {
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
  };
}

/**
 * Layar kunci penuh saat kredit penggunaan habis (0) atau server down.
 * Tombol Pindah Server selalu tersedia (baik di host maupun di dalam iframe server)
 * agar pengguna dapat langsung berpindah ke server lain yang masih Online.
 */
export const CloudflareCreditExhaustedPopup: React.FC<CloudflareCreditExhaustedPopupProps> =
  React.memo(({ usage, isRefreshing = false, onRefresh }) => {
    const [nowMs, setNowMs] = useState<number>(() => Date.now());
    const [isPickerOpen, setIsPickerOpen] = useState(false);
    const [serverStatusMap, setServerStatusMap] = useState<Record<string, ServerStatusItem>>({});
    const lastAutoRefreshRef = useRef<number>(0);
    const onRefreshRef = useRef(onRefresh);

    useEffect(() => {
      onRefreshRef.current = onRefresh;
    }, [onRefresh]);

    const targetMs = useMemo(
      () => resolveResetTargetMs(usage.window?.resetsAtIso, nowMs),
      // Re-resolve only when reset timestamp changes or on mount
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [usage.window?.resetsAtIso]
    );

    useEffect(() => {
      const tick = () => {
        const current = Date.now();
        setNowMs(current);
        if (current >= targetMs && current - lastAutoRefreshRef.current >= 15_000) {
          lastAutoRefreshRef.current = current;
          onRefreshRef.current();
        }
      };
      tick();
      const id = window.setInterval(tick, 1000);
      return () => window.clearInterval(id);
    }, [targetMs]);

    useEffect(() => {
      if (!isPickerOpen) return;
      let active = true;
      const apply = (items: ServerStatusItem[]) => {
        if (!active) return;
        const next: Record<string, ServerStatusItem> = {};
        for (const item of items) next[item.serverId] = item;
        setServerStatusMap(next);
      };
      void fetchServerStatuses(false)
        .then((res) => {
          if (Array.isArray(res?.servers)) apply(res.servers);
        })
        .catch(() => {});

      const onUpdated = (evt: Event) => {
        const detail = (evt as CustomEvent<ServerStatusResponse>)?.detail;
        if (detail && Array.isArray(detail.servers)) apply(detail.servers);
      };
      window.addEventListener(SERVER_STATUS_UPDATED_EVENT, onUpdated);
      return () => {
        active = false;
        window.removeEventListener(SERVER_STATUS_UPDATED_EVENT, onUpdated);
      };
    }, [isPickerOpen]);

    const remainingMs = Math.max(0, targetMs - nowMs);
    const { hours, minutes, seconds } = splitDuration(remainingMs);
    const currentServerId = getCurrentBridgeServerId();
    const homeStatus = serverStatusMap.home;
    const isHomeDown = isServerItemDown(homeStatus);

    return (
      <div
        id="cf_credit_exhausted_screen"
        role="alertdialog"
        aria-modal="true"
        aria-live="polite"
        aria-labelledby="cf_down_heading"
        translate="no"
        className="fixed inset-0 z-[9990] min-h-[100dvh] h-[100dvh] w-full overflow-y-auto bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] font-sans select-none notranslate flex items-center justify-center pt-[max(24px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))] pl-[max(20px,env(safe-area-inset-left))] pr-[max(20px,env(safe-area-inset-right))]"
      >
        <main className="w-full max-w-[420px] sm:max-w-[460px] mx-auto px-2 sm:px-6 py-6 sm:py-10 flex flex-col items-center text-center">
          {/* Minimal status rule */}
          <div className="w-10 h-[2px] rounded-full bg-[#c93622] dark:bg-[#ef4444] mb-6 sm:mb-7" aria-hidden="true" />

          {/* Main Heading */}
          <h1
            id="cf_down_heading"
            className="text-[clamp(2.75rem,10vw,4.25rem)] font-bold tracking-[-0.045em] leading-none text-[#131722] dark:text-[#e5e5e5]"
          >
            Down
          </h1>

          {/* Concise Professional Status Description */}
          <p className="mt-3 sm:mt-4 max-w-[300px] sm:max-w-[340px] text-[13px] sm:text-[15px] leading-relaxed text-[#737373] dark:text-[#8a8a8a]">
            Layanan sedang tidak tersedia sementara. Silakan coba kembali nanti atau pilih server lain.
          </p>

          {/* Symmetrical Countdown Timer */}
          <section
            aria-label="Hitung mundur pemulihan"
            className="mt-8 sm:mt-10 pt-7 sm:pt-8 pb-7 sm:pb-8 w-full border-y border-[#e5e5e5] dark:border-[#2a2e39]"
          >
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-[0.14em] text-[#737373] dark:text-[#737373] mb-5 sm:mb-6">
              Akan Kembali dalam
            </p>

            <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-start w-full max-w-[300px] sm:max-w-[348px] mx-auto">
              <div className="flex flex-col items-center">
                <span className="font-mono-num tabular-nums text-[clamp(2.1rem,9vw,3.35rem)] font-semibold leading-none tracking-[-0.02em] text-[#131722] dark:text-[#e5e5e5]">
                  {hours}
                </span>
                <span className="mt-2 text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.12em] text-[#737373] dark:text-[#737373]">
                  Jam
                </span>
              </div>

              <span
                aria-hidden="true"
                className="font-mono-num text-[clamp(1.75rem,7vw,2.75rem)] leading-none text-[#e5e5e5] dark:text-[#363a45] px-1 sm:px-2 -mt-0.5"
              >
                :
              </span>

              <div className="flex flex-col items-center">
                <span className="font-mono-num tabular-nums text-[clamp(2.1rem,9vw,3.35rem)] font-semibold leading-none tracking-[-0.02em] text-[#131722] dark:text-[#e5e5e5]">
                  {minutes}
                </span>
                <span className="mt-2 text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.12em] text-[#737373] dark:text-[#737373]">
                  Menit
                </span>
              </div>

              <span
                aria-hidden="true"
                className="font-mono-num text-[clamp(1.75rem,7vw,2.75rem)] leading-none text-[#e5e5e5] dark:text-[#363a45] px-1 sm:px-2 -mt-0.5"
              >
                :
              </span>

              <div className="flex flex-col items-center">
                <span className="font-mono-num tabular-nums text-[clamp(2.1rem,9vw,3.35rem)] font-semibold leading-none tracking-[-0.02em] text-[#c93622] dark:text-[#ef4444]">
                  {seconds}
                </span>
                <span className="mt-2 text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.12em] text-[#737373] dark:text-[#737373]">
                  Detik
                </span>
              </div>
            </div>
          </section>

          {/* Symmetrical Actions */}
          <div className="mt-7 sm:mt-8 flex flex-col items-center w-full gap-3">
            <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 w-full max-w-[300px] sm:max-w-[348px]">
              <button
                id="btn_cf_credit_popup_refresh"
                type="button"
                onClick={onRefresh}
                disabled={isRefreshing}
                className="flex-1 min-w-[132px] inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl border border-[#e5e5e5] dark:border-[#2a2e39] bg-[#ffffff] hover:bg-[#f0f0f0] active:scale-[0.98] dark:bg-[#1e222d] dark:hover:bg-[#2a2e39] text-xs font-semibold tracking-wide text-[#131722] dark:text-[#e5e5e5] transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>{isRefreshing ? 'Memeriksa...' : 'Cek Lagi'}</span>
              </button>

              <button
                id="btn_cf_credit_switch_server"
                type="button"
                onClick={() => setIsPickerOpen(true)}
                className="flex-1 min-w-[132px] inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-[#ea580c] hover:bg-[#dc4e07] active:scale-[0.98] text-xs font-semibold tracking-wide text-[#ffffff] transition-all cursor-pointer"
              >
                <Server className="w-3.5 h-3.5" />
                <span>Pindah Server</span>
              </button>
            </div>
          </div>
        </main>

        {/* Built-in Server Picker Sheet (works identically on host & inside bridged server iframes) */}
        {isPickerOpen && (
          <div
            className="fixed inset-0 z-[9995] flex items-end sm:items-center justify-center bg-[#131722]/55 p-3 sm:p-4"
            onClick={() => setIsPickerOpen(false)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Pilih Server"
              className="w-full max-w-[380px] rounded-3xl border border-[#e5e5e5] dark:border-[#2a2e39] bg-[#ffffff] dark:bg-[#1a1e29] text-[#131722] dark:text-[#e5e5e5] p-4 sm:p-5 space-y-3.5 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Server className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                  <h2 className="text-sm font-black tracking-tight">Pilih Server</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setIsPickerOpen(false)}
                  aria-label="Tutup"
                  className="w-8 h-8 rounded-full border border-[#e5e5e5] dark:border-[#2a2e39] inline-flex items-center justify-center text-neutral-500 hover:text-[#131722] dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {MASTERFX_SERVERS.map((srv) => {
                  const st = serverStatusMap[srv.id];
                  const isDown = isServerItemDown(st);
                  const isOnline = !isDown && st?.status === 'online';
                  const isCurrent = currentServerId === srv.id;

                  return (
                    <button
                      key={srv.id}
                      type="button"
                      onClick={() => {
                        setIsPickerOpen(false);
                        requestSwitchServer(srv);
                      }}
                      className={`h-[62px] px-3 rounded-2xl border flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer active:scale-[0.98] ${
                        isDown
                          ? 'border-red-500/45 bg-red-500/5 hover:border-red-500'
                          : isCurrent
                            ? 'border-[#ea580c] bg-[#ea580c]/10'
                            : 'border-[#e5e5e5] dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#131722]/60 hover:border-[#ea580c]'
                      }`}
                    >
                      <span className="text-xs font-bold leading-none">{srv.label}</span>
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-semibold leading-none ${
                          isDown
                            ? 'text-red-600 dark:text-red-400'
                            : isOnline
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-neutral-400'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            isDown
                              ? 'bg-red-500'
                              : isOnline
                                ? 'bg-emerald-500'
                                : 'bg-neutral-400'
                          }`}
                          aria-hidden="true"
                        />
                        <span>{isDown ? 'Down' : isOnline ? 'Online' : 'Memeriksa...'}</span>
                      </span>
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => {
                  setIsPickerOpen(false);
                  requestSwitchServer(null);
                }}
                className={`w-full h-10 rounded-full border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                  isHomeDown
                    ? 'border-red-500/40 bg-red-500/5 text-red-600 dark:text-red-400 hover:bg-red-500/10'
                    : 'border-[#e5e5e5] dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#131722]/60 hover:border-[#ea580c]'
                }`}
              >
                <Home className="w-3.5 h-3.5" />
                <span>{isHomeDown ? 'Server Utama · Down' : 'Server Utama (Home)'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  });

CloudflareCreditExhaustedPopup.displayName = 'CloudflareCreditExhaustedPopup';

