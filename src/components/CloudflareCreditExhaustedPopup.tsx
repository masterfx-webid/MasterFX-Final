import React, { useEffect, useMemo, useRef, useState } from 'react';
import { RefreshCw, Server } from 'lucide-react';
import { CloudflareUsageData } from '../services/cloudflareAnalyticsService';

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
 * Layar kunci penuh (blank screen) saat kredit penggunaan Cloudflare habis (0).
 * Seluruh aplikasi tidak dapat dibuka hingga kredit kembali tersedia (> 0),
 * tetapi pengguna tetap dapat berpindah ke server lainnya melalui tombol Pindah Server.
 */
export const CloudflareCreditExhaustedPopup: React.FC<CloudflareCreditExhaustedPopupProps> =
  React.memo(({ usage, isRefreshing = false, onRefresh, onSwitchServer }) => {
    const [nowMs, setNowMs] = useState<number>(() => Date.now());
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

    const remainingMs = Math.max(0, targetMs - nowMs);
    const { hours, minutes, seconds } = splitDuration(remainingMs);

    return (
      <div
        id="cf_credit_exhausted_screen"
        role="alertdialog"
        aria-modal="true"
        aria-live="polite"
        aria-labelledby="cf_down_heading"
        translate="no"
        className="fixed inset-0 z-[9990] min-h-[100dvh] h-[100dvh] w-full overflow-y-auto bg-[#f6f2e9] dark:bg-[#0f0e0d] text-[#121110] dark:text-[#f5f2eb] font-sans select-none notranslate flex items-center justify-center pt-[max(24px,env(safe-area-inset-top))] pb-[max(24px,env(safe-area-inset-bottom))] pl-[max(20px,env(safe-area-inset-left))] pr-[max(20px,env(safe-area-inset-right))]"
      >
        <main className="w-full max-w-[420px] sm:max-w-[460px] mx-auto px-2 sm:px-6 py-6 sm:py-10 flex flex-col items-center text-center">
          {/* Minimal status rule */}
          <div className="w-10 h-[2px] rounded-full bg-[#c93622] dark:bg-[#ef4444] mb-6 sm:mb-7" aria-hidden="true" />

          {/* Main Heading */}
          <h1
            id="cf_down_heading"
            className="text-[clamp(2.75rem,10vw,4.25rem)] font-bold tracking-[-0.045em] leading-none text-[#121110] dark:text-[#f5f2eb]"
          >
            Down
          </h1>

          {/* Concise Professional Status Description */}
          <p className="mt-3 sm:mt-4 max-w-[300px] sm:max-w-[340px] text-[13px] sm:text-[15px] leading-relaxed text-[#6b655c] dark:text-[#a69e91]">
            Layanan sedang tidak tersedia sementara. Silakan coba kembali nanti atau pilih server lain.
          </p>

          {/* Symmetrical Countdown Timer */}
          <section
            aria-label="Hitung mundur pemulihan"
            className="mt-8 sm:mt-10 pt-7 sm:pt-8 pb-7 sm:pb-8 w-full border-y border-[#e3dbcd] dark:border-[#262320]"
          >
            <p className="text-[11px] sm:text-xs font-semibold uppercase tracking-[0.14em] text-[#7a746a] dark:text-[#8d8579] mb-5 sm:mb-6">
              Akan Kembali dalam
            </p>

            <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-start w-full max-w-[300px] sm:max-w-[348px] mx-auto">
              <div className="flex flex-col items-center">
                <span className="font-mono-num tabular-nums text-[clamp(2.1rem,9vw,3.35rem)] font-semibold leading-none tracking-[-0.02em] text-[#121110] dark:text-[#f5f2eb]">
                  {hours}
                </span>
                <span className="mt-2 text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.12em] text-[#8a8378] dark:text-[#78716c]">
                  Jam
                </span>
              </div>

              <span
                aria-hidden="true"
                className="font-mono-num text-[clamp(1.75rem,7vw,2.75rem)] leading-none text-[#c8bfb0] dark:text-[#3a352f] px-1 sm:px-2 -mt-0.5"
              >
                :
              </span>

              <div className="flex flex-col items-center">
                <span className="font-mono-num tabular-nums text-[clamp(2.1rem,9vw,3.35rem)] font-semibold leading-none tracking-[-0.02em] text-[#121110] dark:text-[#f5f2eb]">
                  {minutes}
                </span>
                <span className="mt-2 text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.12em] text-[#8a8378] dark:text-[#78716c]">
                  Menit
                </span>
              </div>

              <span
                aria-hidden="true"
                className="font-mono-num text-[clamp(1.75rem,7vw,2.75rem)] leading-none text-[#c8bfb0] dark:text-[#3a352f] px-1 sm:px-2 -mt-0.5"
              >
                :
              </span>

              <div className="flex flex-col items-center">
                <span className="font-mono-num tabular-nums text-[clamp(2.1rem,9vw,3.35rem)] font-semibold leading-none tracking-[-0.02em] text-[#c93622] dark:text-[#ef4444]">
                  {seconds}
                </span>
                <span className="mt-2 text-[10px] sm:text-[11px] font-medium uppercase tracking-[0.12em] text-[#8a8378] dark:text-[#78716c]">
                  Detik
                </span>
              </div>
            </div>
          </section>

          {/* Symmetrical Actions */}
          <div className="mt-7 sm:mt-8 flex flex-col items-center w-full">
            <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 w-full max-w-[300px] sm:max-w-[348px]">
              <button
                id="btn_cf_credit_popup_refresh"
                type="button"
                onClick={onRefresh}
                disabled={isRefreshing}
                className="flex-1 min-w-[132px] inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl border border-[#d7cebe] dark:border-[#2f2b27] bg-[#faf7ef] hover:bg-[#efe9dc] active:scale-[0.98] dark:bg-[#191715] dark:hover:bg-[#23201d] text-xs font-semibold tracking-wide text-[#121110] dark:text-[#f5f2eb] transition-all cursor-pointer disabled:opacity-60 disabled:cursor-wait"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
                <span>{isRefreshing ? 'Memeriksa...' : 'Cek Lagi'}</span>
              </button>

              {onSwitchServer && (
                <button
                  id="btn_cf_credit_switch_server"
                  type="button"
                  onClick={onSwitchServer}
                  className="flex-1 min-w-[132px] inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-[#ea580c] hover:bg-[#dc4e07] active:scale-[0.98] text-xs font-semibold tracking-wide text-[#faf7ef] transition-all cursor-pointer"
                >
                  <Server className="w-3.5 h-3.5" />
                  <span>Pindah Server</span>
                </button>
              )}
            </div>
          </div>
        </main>
      </div>
    );
  });

CloudflareCreditExhaustedPopup.displayName = 'CloudflareCreditExhaustedPopup';
