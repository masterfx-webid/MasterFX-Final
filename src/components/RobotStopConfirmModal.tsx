import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { PowerOff, X } from 'lucide-react';

export interface RobotStopConfirmModalProps {
  isOpen: boolean;
  accountLabel: string;
  brokerLabel?: string | null;
  activeStrategyCount: number;
  isVpsConnected: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const RobotStopConfirmModal: React.FC<RobotStopConfirmModalProps> = ({
  isOpen,
  accountLabel,
  brokerLabel,
  activeStrategyCount,
  isVpsConnected,
  onCancel,
  onConfirm,
}) => {
  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCancel]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-[115] flex items-end sm:items-center justify-center bg-[#131722]/65 text-[#131722] dark:text-[#e5e5e5] select-none font-['Plus_Jakarta_Sans',sans-serif] sm:p-4"
          onClick={onCancel}
          role="dialog"
          aria-modal="true"
          aria-labelledby="robot_stop_modal_title"
        >
          <motion.div
            initial={{ y: 36, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 36, opacity: 0, scale: 0.98 }}
            transition={{ type: 'spring', damping: 32, stiffness: 380 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-md flex flex-col rounded-t-[24px] sm:rounded-[24px] fintech-sheet overflow-hidden p-4 sm:p-5 space-y-4"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#ef4444]/12 border border-[#ef4444]/25 text-[#dc2626] dark:text-[#f87171] flex items-center justify-center shrink-0">
                  <PowerOff className="w-[18px] h-[18px]" />
                </div>
                <div className="min-w-0">
                  <span className="text-[9px] font-mono-num font-bold tracking-[0.12em] text-[#dc2626] dark:text-[#f87171] uppercase block leading-none mb-1">
                    KONFIRMASI STOP BOT
                  </span>
                  <h3
                    id="robot_stop_modal_title"
                    className="text-[14px] sm:text-[15px] font-black font-sans tracking-tight leading-tight"
                  >
                    Nonaktifkan Robot Trading?
                  </h3>
                </div>
              </div>

              <button
                type="button"
                onClick={onCancel}
                title="Tutup"
                aria-label="Tutup"
                className="w-9 h-9 rounded-full fintech-capsule flex items-center justify-center cursor-pointer transition-colors hover:bg-[#e5e5e5] dark:hover:bg-[#2a2e39] active:scale-95 shrink-0 text-[#737373] dark:text-[#8a8a8a]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Message */}
            <p className="text-[12px] leading-relaxed text-[#525252] dark:text-[#a3a3a3]">
              Robot akan berhenti membuka order otomatis baru. Posisi yang sedang berjalan di MetaTrader tetap terbuka sampai menyentuh SL/TP atau ditutup manual.
            </p>

            {/* Summary */}
            <div className="fintech-subcard rounded-2xl px-3.5 py-2.5 divide-y divide-[#e5e5e5] dark:divide-[#2a2e39]">
              <div className="py-1.5 flex items-start justify-between gap-4 text-[11px]">
                <span className="text-[#737373] dark:text-[#8a8a8a] shrink-0">
                  Akun Eksekusi
                </span>
                <div className="text-right min-w-0">
                  <div className="font-mono-num font-extrabold leading-snug">
                    {accountLabel}
                  </div>
                  {brokerLabel && (
                    <div className="text-[10px] text-[#737373] dark:text-[#8a8a8a] leading-tight mt-0.5 break-words">
                      {brokerLabel}
                    </div>
                  )}
                </div>
              </div>

              <div className="py-1.5 flex items-center justify-between gap-4 text-[11px]">
                <span className="text-[#737373] dark:text-[#8a8a8a] shrink-0">
                  Mode &amp; Strategi
                </span>
                <span className="font-mono-num font-bold tabular-nums text-right">
                  {isVpsConnected ? 'Server VPS 24/7' : 'Perangkat Lokal'} · {activeStrategyCount} aktif
                </span>
              </div>
            </div>

            {/* Actions */}
            <div
              className="flex items-center gap-2.5 pt-1"
              style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
            >
              <button
                type="button"
                id="btn_cancel_robot_stop"
                onClick={onCancel}
                className="flex-1 h-[46px] px-4 rounded-full fintech-capsule hover:bg-[#e6e6e6] dark:hover:bg-[#2a2e39] text-[#525252] dark:text-[#e5e5e5] font-mono-num font-bold text-[11.5px] uppercase tracking-wider cursor-pointer transition-colors active:scale-[0.98]"
              >
                Batal
              </button>

              <button
                type="button"
                id="btn_confirm_robot_stop"
                onClick={onConfirm}
                className="flex-1 h-[46px] px-4 rounded-full bg-[#dc2626] hover:bg-[#b91c1c] text-[#ffffff] font-mono-num font-black text-[11.5px] uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-colors active:scale-[0.98]"
              >
                <PowerOff className="w-4 h-4 shrink-0" />
                <span>Nonaktifkan</span>
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
