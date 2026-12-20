import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import { BrokerHmrStatus, BrokerSpreadInfo } from '../types';
import { formatHmrCountdown } from '../services/brokerHmrService';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

interface BrokerHmrModalProps {
  isOpen: boolean;
  hmrStatus: BrokerHmrStatus | null;
  brokerSpread?: BrokerSpreadInfo | null;
  onClose: () => void;
  onOpenCalendar?: () => void;
  onOpenMetaTraderSettings?: () => void;
}

function formatWibDateTime(epochSec: number): string {
  try {
    const d = new Date(epochSec * 1000);
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return '—';
  }
}

export const BrokerHmrModal: React.FC<BrokerHmrModalProps> = ({
  isOpen,
  hmrStatus,
  brokerSpread = null,
  onClose,
  onOpenCalendar,
  onOpenMetaTraderSettings,
}) => {
  const isActive = hmrStatus?.severity === 'active';
  const isImminent = hmrStatus?.severity === 'imminent';
  const isUpcoming = hmrStatus?.severity === 'upcoming';
  const isExempt = hmrStatus?.severity === 'exempt';

  const statusBadgeClass = isActive
    ? 'fintech-badge-red'
    : isImminent || isUpcoming
      ? 'fintech-badge-amber'
      : 'fintech-badge-green';

  const statusBadgeLabel = isActive
    ? 'HMR AKTIF'
    : isImminent
      ? 'SEGERA AKTIF'
      : isUpcoming
        ? 'TERJADWAL'
        : isExempt
          ? 'KEBAL HMR'
          : 'NORMAL';

  const heroAccentClass = isActive
    ? 'border-[#dc2626]/35 bg-[#dc2626]/8'
    : isImminent
      ? 'border-[#ea580c]/35 bg-[#ea580c]/8'
      : isUpcoming
        ? 'border-[#d97706]/35 bg-[#d97706]/6'
        : 'border-[#089981]/35 bg-[#089981]/8';

  const hasFooterActions = Boolean(onOpenCalendar || onOpenMetaTraderSettings);

  return (
    <AnimatePresence>
      {isOpen && hmrStatus && (
        <div
          id="broker_hmr_modal_backdrop"
          className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center select-none font-['Plus_Jakarta_Sans',sans-serif]"
        >
          {/* Backdrop Overlay */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#0f0e0d]/65 backdrop-blur-[2px] cursor-pointer"
          />

          {/* Sliding Sheet Card */}
          <motion.div
            id="broker_hmr_modal_card"
            initial={{ opacity: 0, y: 28, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.985 }}
            transition={{ type: 'spring', damping: 30, stiffness: 360, mass: 0.9 }}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full sm:max-w-lg max-h-[88dvh] sm:mx-4 flex flex-col rounded-t-2xl sm:rounded-2xl fintech-sheet text-[#121110] dark:text-[#f5f2eb] overflow-hidden shadow-2xl"
          >
            {/* Subtle Ledger Texture */}
            <div className="absolute inset-0 pointer-events-none opacity-25 dark:opacity-10 editorial-ledger-lines z-0" />

            {/* Floating Split-Capsule Header */}
            <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 fintech-floating-header select-none">
              <div className="pointer-events-none flex items-center justify-between gap-2">
                <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
                  <div
                    className={`w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center shrink-0 ${
                      isActive
                        ? 'text-[#dc2626] dark:text-[#f87171]'
                        : isImminent || isUpcoming
                          ? 'text-[#ea580c] dark:text-[#fb923c]'
                          : 'text-[#059669] dark:text-[#34d399]'
                    }`}
                  >
                    {isActive || isImminent ? (
                      <ShieldAlert className="w-[18px] h-[18px]" />
                    ) : (
                      <ShieldCheck className="w-[18px] h-[18px]" />
                    )}
                  </div>
                  <div className="min-w-0 text-left">
                    <span className="text-[9px] font-mono-num font-bold tracking-[0.1em] text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                      {hmrStatus.profile.displayName} · {hmrStatus.symbolCode}
                    </span>
                    <h2 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase truncate leading-tight">
                      DETEKSI HMR
                    </h2>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Tutup"
                  title="Tutup"
                  className="pointer-events-auto relative w-[50px] h-[50px] rounded-full fintech-capsule flex items-center justify-center cursor-pointer transition-colors hover:bg-[#ea580c] hover:text-[#faf7ef] hover:border-[#ea580c] active:scale-95 shrink-0 text-[#716d66] dark:text-[#a69e91]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* Scrollable Body (Flows cleanly behind floating header & floating footer) */}
            <div
              className={`relative z-10 flex-1 min-h-0 overflow-y-auto no-scrollbar px-3.5 sm:px-4 pt-[72px] space-y-3 ${
                hasFooterActions ? 'pb-[84px]' : 'pb-6'
              }`}
            >
              {/* Status Hero */}
              <div className={`rounded-2xl border p-3.5 space-y-2 ${heroAccentClass}`}>
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-md border text-[9.5px] font-mono-num font-black uppercase tracking-wider shrink-0 ${statusBadgeClass}`}
                  >
                    {statusBadgeLabel}
                  </span>
                  {hmrStatus.countdownLabel && (
                    <span className="px-2 py-0.5 rounded-md bg-black/8 dark:bg-white/10 text-[10.5px] font-mono-num font-bold tabular-nums shrink-0">
                      {hmrStatus.isHmrWindowNow
                        ? `Sisa ${hmrStatus.countdownLabel}`
                        : `Dalam ${hmrStatus.countdownLabel}`}
                    </span>
                  )}
                </div>
                <div className="text-[13px] font-black font-sans tracking-tight leading-snug">
                  {hmrStatus.headline}
                </div>
                <p className="text-[11.5px] text-[#544d42] dark:text-[#d6cfc4] leading-relaxed">
                  {hmrStatus.summaryText}
                </p>
              </div>

              {/* Symmetrical 3-Column Leverage & Margin Impact Grid */}
              <div className="grid grid-cols-3 gap-2 text-center font-mono-num">
                <div className="fintech-subcard rounded-xl px-2 py-2.5 flex flex-col items-center justify-center">
                  <span className="text-[9px] uppercase tracking-wider text-[#716d66] dark:text-[#a69e91] leading-tight">
                    Leverage
                  </span>
                  <strong className="text-xs font-black tabular-nums mt-1 leading-tight whitespace-nowrap">
                    1:{hmrStatus.accountLeverage}
                  </strong>
                </div>
                <div className="fintech-subcard rounded-xl px-2 py-2.5 flex flex-col items-center justify-center">
                  <span className="text-[9px] uppercase tracking-wider text-[#716d66] dark:text-[#a69e91] leading-tight">
                    Batas HMR
                  </span>
                  <strong className="text-xs font-black tabular-nums mt-1 leading-tight whitespace-nowrap text-[#ea580c] dark:text-[#fb923c]">
                    {hmrStatus.instrumentExempt ? 'Bebas' : `1:${hmrStatus.hmrCapLeverage}`}
                  </strong>
                </div>
                <div className="fintech-subcard rounded-xl px-2 py-2.5 flex flex-col items-center justify-center">
                  <span className="text-[9px] uppercase tracking-wider text-[#716d66] dark:text-[#a69e91] leading-tight">
                    Dampak
                  </span>
                  <strong
                    className={`text-xs font-black tabular-nums mt-1 leading-tight whitespace-nowrap ${
                      hmrStatus.marginMultiplier > 1
                        ? 'text-[#dc2626] dark:text-[#f87171]'
                        : 'text-[#059669] dark:text-[#34d399]'
                    }`}
                  >
                    {hmrStatus.marginMultiplier > 1
                      ? `${hmrStatus.marginMultiplier}× Margin`
                      : '1× Normal'}
                  </strong>
                </div>
              </div>

              {/* Trigger Windows Breakdown */}
              <div className="fintech-card rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-dashed border-[#ded6c5] dark:border-[#302b26]">
                  <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#716d66] dark:text-[#a69e91] truncate">
                    Aturan &amp; Jadwal HMR
                  </span>
                  <span className="text-[9.5px] font-mono-num font-bold uppercase text-[#ea580c] dark:text-[#fb923c] shrink-0">
                    {hmrStatus.profile.displayName}
                  </span>
                </div>

                {/* News HMR Row */}
                <div className="flex items-start justify-between gap-2.5 py-1.5 border-b border-[#ded6c5]/60 dark:border-[#302b26]/70">
                  <div className="flex items-start gap-2 min-w-0">
                    <Calendar className="w-3.5 h-3.5 text-[#ea580c] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-bold">
                        HMR Berita High-Impact
                      </div>
                      <div className="text-[10.5px] text-[#716d66] dark:text-[#a69e91] leading-snug">
                        {!hmrStatus.profile.supportsNewsHmr
                          ? 'Broker tidak menerapkan auto-cap 15m pra-berita rutin (waspadai pelebaran spread).'
                          : hmrStatus.instrumentExempt
                            ? `Bebas HMR untuk ${hmrStatus.instrumentCategory}.`
                            : hmrStatus.activeWindow?.source === 'news'
                              ? `Aktif: ${hmrStatus.activeWindow.eventTitle} (sisa ${formatHmrCountdown(Math.max(0, hmrStatus.activeWindow.endAtSec - hmrStatus.evaluatedAtSec))})`
                              : hmrStatus.nextNewsWindow
                                ? `Berikutnya: ${hmrStatus.nextNewsWindow.eventCurrency} ${hmrStatus.nextNewsWindow.eventTitle} (${formatWibDateTime(hmrStatus.nextNewsWindow.startAtSec)})`
                                : `Aktif -${hmrStatus.profile.newsBeforeMinutes}m s/d +${hmrStatus.profile.newsAfterMinutes}m saat rilis High-Impact.`}
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono-num font-bold shrink-0 text-[#716d66] dark:text-[#a69e91]">
                    {hmrStatus.profile.supportsNewsHmr
                      ? `-${hmrStatus.profile.newsBeforeMinutes}m/+${hmrStatus.profile.newsAfterMinutes}m`
                      : 'ECN'}
                  </span>
                </div>

                {/* Weekend HMR Row */}
                <div className="flex items-start justify-between gap-2.5 py-1.5 border-b border-[#ded6c5]/60 dark:border-[#302b26]/70">
                  <div className="flex items-start gap-2 min-w-0">
                    <Clock className="w-3.5 h-3.5 text-[#ea580c] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-bold">
                        HMR Tutup Pasar Akhir Pekan
                      </div>
                      <div className="text-[10.5px] text-[#716d66] dark:text-[#a69e91] leading-snug">
                        {hmrStatus.instrumentExempt
                          ? `Pasar ${hmrStatus.instrumentCategory} buka 24/7 (bebas Weekend HMR).`
                          : hmrStatus.activeWindow?.source === 'weekend'
                            ? `Sedang berlangsung hingga ${formatWibDateTime(hmrStatus.activeWindow.endAtSec)}`
                            : hmrStatus.nextWeekendWindow
                              ? `Mulai ${formatWibDateTime(hmrStatus.nextWeekendWindow.startAtSec)} (dalam ${formatHmrCountdown(Math.max(0, hmrStatus.nextWeekendWindow.startAtSec - hmrStatus.evaluatedAtSec))})`
                              : 'Tidak terjadwal.'}
                      </div>
                    </div>
                  </div>
                  <span className="text-[10px] font-mono-num font-bold shrink-0 text-[#716d66] dark:text-[#a69e91]">
                    {hmrStatus.profile.supportsWeekendHmr
                      ? `-${Math.round(hmrStatus.profile.weekendBeforeMinutes / 60)}j/+${Math.round(hmrStatus.profile.weekendAfterMinutes / 60)}j`
                      : 'Off'}
                  </span>
                </div>

                {/* Live Telemetry Row */}
                <div className="flex items-start justify-between gap-2.5 pt-1">
                  <div className="flex items-start gap-2 min-w-0">
                    <TrendingUp className="w-3.5 h-3.5 text-[#ea580c] shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-bold">
                        Telemetri Margin &amp; Spread Live
                      </div>
                      <div className="text-[10.5px] text-[#716d66] dark:text-[#a69e91] leading-snug">
                        {hmrStatus.liveMarginSpikeDetected
                          ? `Terdeteksi margin aktual broker ${hmrStatus.observedMarginRatio?.toFixed(1)}× di atas standar.`
                          : hmrStatus.observedMarginRatio !== null
                            ? `Rasio margin aktual posisi terbuka: ${hmrStatus.observedMarginRatio.toFixed(2)}× (normal).`
                            : 'Belum ada posisi terbuka untuk verifikasi rasio margin live.'}
                        {brokerSpread ? ` · Spread: ${brokerSpread.spreadFormatted}` : ''}
                        {hmrStatus.wideSpreadDetected ? ' (Spread melebar!)' : ''}
                      </div>
                    </div>
                  </div>
                  {hmrStatus.liveMarginSpikeDetected || hmrStatus.wideSpreadDetected ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-[#dc2626] shrink-0 mt-0.5" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#059669] shrink-0 mt-0.5" />
                  )}
                </div>
              </div>

              {/* Policy Note */}
              <p className="text-[10.5px] text-[#716d66] dark:text-[#a69e91] leading-relaxed px-1">
                {hmrStatus.profile.policySummaryId}
              </p>
            </div>

            {/* Floating Split-Capsule Action Footer */}
            {hasFooterActions && (
              <footer
                className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-4 pt-2 fintech-floating-footer select-none"
                style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
              >
                <div className="pointer-events-none flex items-center justify-between gap-2">
                  {onOpenCalendar && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenCalendar();
                      }}
                      className={`pointer-events-auto relative h-[48px] sm:h-[50px] px-4 sm:px-5 rounded-full fintech-capsule hover:bg-[#eae3d5] dark:hover:bg-[#2a2621] hover:border-[#cbc1ae] dark:hover:border-[#423b34] text-[#121110] dark:text-[#f5f2eb] font-bold text-[11px] sm:text-xs tracking-wide transition-all cursor-pointer active:scale-[0.98] flex items-center justify-center gap-1.5 whitespace-nowrap ${
                        onOpenMetaTraderSettings ? 'flex-1' : 'w-full'
                      }`}
                    >
                      <Calendar className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                      <span>Kalender Ekonomi</span>
                    </button>
                  )}
                  {onOpenMetaTraderSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenMetaTraderSettings();
                      }}
                      className={`pointer-events-auto relative h-[48px] sm:h-[50px] px-4 sm:px-5 rounded-full ${BTN_PRIMARY_FINTECH} shadow-md shadow-[#ea580c]/20 font-mono-num font-black text-[11px] sm:text-xs uppercase tracking-wider transition-all cursor-pointer active:scale-[0.98] flex items-center justify-center whitespace-nowrap ${
                        onOpenCalendar ? 'flex-1' : 'w-full'
                      }`}
                    >
                      Kelola Broker
                    </button>
                  )}
                </div>
              </footer>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
