import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Clock, ShieldAlert, ShieldCheck, X } from 'lucide-react';

const ARM_CONFIRM_COUNTDOWN_MS = 5000;

export interface RobotRiskConfirmModalProps {
  isOpen: boolean;
  accountLabel: string;
  brokerLabel?: string | null;
  lotSize: number;
  lotSummary?: string;
  activeStrategyCount: number;
  pairSummary: string;
  isVpsConnected: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

const RISK_DISCLOSURE_ITEMS = [
  {
    title: 'Resiko Modal & Leverage',
    description:
      'Trading forex, komoditas, indeks, dan aset digital dengan leverage beresiko tinggi dan dapat mengakibatkan kerugian sebagian maupun seluruh saldo akun.',
  },
  {
    title: 'Eksekusi Order Otomatis',
    description:
      'Saat diaktifkan, robot langsung membuka order, menerapkan SL/TP, Break Even (BE), dan menutup posisi sesuai setting tiap strategi tanpa konfirmasi ulang per order.',
  },
  {
    title: 'Slippage, Spread & Volatilitas',
    description:
      'Performa historis dan backtest tidak menjamin hasil di masa depan. Pelebaran spread, gap pasar saat berita berdampak tinggi, serta latensi koneksi dapat memengaruhi harga eksekusi nyata.',
  },
  {
    title: 'Tanggung Jawab Penuh Pengguna',
    description:
      'Anda memahami seluruh resiko perdagangan algoritmik dan bertanggung jawab penuh atas ukuran lot, strategi aktif, serta hasil transaksi pada akun MetaTrader Anda.',
  },
] as const;

export const RobotRiskConfirmModal: React.FC<RobotRiskConfirmModalProps> = ({
  isOpen,
  accountLabel,
  brokerLabel,
  lotSize,
  lotSummary,
  activeStrategyCount,
  pairSummary,
  isVpsConnected,
  onCancel,
  onConfirm,
}) => {
  const [remainingMs, setRemainingMs] = useState<number>(ARM_CONFIRM_COUNTDOWN_MS);

  useEffect(() => {
    if (!isOpen) {
      setRemainingMs(ARM_CONFIRM_COUNTDOWN_MS);
      return;
    }

    setRemainingMs(ARM_CONFIRM_COUNTDOWN_MS);
    const unlockAt = Date.now() + ARM_CONFIRM_COUNTDOWN_MS;

    const timer = window.setInterval(() => {
      const left = Math.max(0, unlockAt - Date.now());
      setRemainingMs(left);
      if (left <= 0) {
        window.clearInterval(timer);
      }
    }, 80);

    return () => {
      window.clearInterval(timer);
    };
  }, [isOpen]);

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

  const remainingSec = Math.max(0, Math.ceil(remainingMs / 1000));
  const isReady = remainingMs <= 0;
  const progressPct = Math.max(
    0,
    Math.min(100, ((ARM_CONFIRM_COUNTDOWN_MS - remainingMs) / ARM_CONFIRM_COUNTDOWN_MS) * 100)
  );

  const handleConfirmClick = () => {
    if (!isReady) return;
    onConfirm();
  };

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[115] flex items-end sm:items-center justify-center bg-[#0f0e0d]/65 backdrop-blur-[2px] text-[#121110] dark:text-[#f5f2eb] select-none font-['Plus_Jakarta_Sans',sans-serif] sm:p-4"
          onClick={onCancel}
          role="dialog"
          aria-modal="true"
          aria-labelledby="robot_risk_modal_title"
        >
          <motion.div
            initial={{ y: 48, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 48, opacity: 0, scale: 0.98 }}
            transition={{ type: 'spring', damping: 30, stiffness: 360 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-lg max-h-[88dvh] flex flex-col rounded-t-[24px] sm:rounded-[24px] fintech-sheet overflow-hidden shadow-2xl"
          >
            <div className="absolute inset-0 pointer-events-none opacity-20 dark:opacity-5 editorial-ledger-lines z-0" />

            {/* Floating Split-Capsule Header */}
            <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 fintech-floating-header text-left select-none">
              <div className="pointer-events-none flex items-center justify-between gap-2">
                {/* Left Floating Capsule: Risk Shield Status + Title */}
                <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
                  <motion.div
                    animate={
                      isReady
                        ? { scale: [1, 1.08, 1] }
                        : { scale: [1, 1.05, 1] }
                    }
                    transition={
                      isReady
                        ? { duration: 0.35 }
                        : { duration: 1.6, repeat: Infinity, ease: 'easeInOut' }
                    }
                    className={`w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center shrink-0 transition-colors duration-300 ${
                      isReady
                        ? 'text-[#059669] dark:text-[#34d399]'
                        : 'text-[#ea580c] dark:text-[#fb923c]'
                    }`}
                  >
                    {isReady ? (
                      <ShieldCheck className="w-[18px] h-[18px]" />
                    ) : (
                      <ShieldAlert className="w-[18px] h-[18px]" />
                    )}
                  </motion.div>

                  <div className="min-w-0 text-left">
                    <span className="text-[9px] font-mono-num font-bold tracking-[0.12em] text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                      PENGUNGKAPAN RESIKO EKSEKUSI
                    </span>
                    <h3
                      id="robot_risk_modal_title"
                      className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase truncate leading-tight"
                    >
                      KONFIRMASI ROBOT TRADING
                    </h3>
                  </div>
                </div>

                {/* Right Floating Close Capsule */}
                <button
                  type="button"
                  onClick={onCancel}
                  title="Tutup"
                  aria-label="Tutup"
                  className="pointer-events-auto relative w-[50px] h-[50px] rounded-full fintech-capsule flex items-center justify-center cursor-pointer transition-colors hover:bg-[#ea580c] hover:text-[#faf7ef] hover:border-[#ea580c] active:scale-95 shrink-0 text-[#716d66] dark:text-[#a69e91]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </header>

            {/* Scrollable Body (Flows cleanly behind floating header & footer) */}
            <div className="relative z-10 flex-1 min-h-0 overflow-y-auto no-scrollbar px-3.5 sm:px-4 pt-[72px] pb-[86px] space-y-3">
              {/* Active Configuration Summary */}
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, delay: 0.03 }}
                className="fintech-subcard rounded-2xl px-3.5 py-2.5 divide-y divide-[#e3dac9] dark:divide-[#2b2621]"
              >
                <div className="py-1.5 flex items-start justify-between gap-4 text-[11px]">
                  <span className="text-[#716d66] dark:text-[#a69e91] shrink-0">
                    Akun Eksekusi
                  </span>
                  <div className="text-right min-w-0">
                    <div className="font-mono-num font-extrabold leading-snug">
                      {accountLabel}
                    </div>
                    {brokerLabel && (
                      <div className="text-[10px] text-[#716d66] dark:text-[#a69e91] leading-tight mt-0.5 break-words">
                        {brokerLabel}
                      </div>
                    )}
                  </div>
                </div>

                <div className="py-1.5 flex items-center justify-between gap-4 text-[11px]">
                  <span className="text-[#716d66] dark:text-[#a69e91] shrink-0">
                    Volume &amp; Mode
                  </span>
                  <span className="font-mono-num font-bold tabular-nums text-right">
                    {lotSummary || `${lotSize.toFixed(2)} lot`} ·{' '}
                    {isVpsConnected ? 'Server VPS 24/7' : 'Perangkat Lokal'}
                  </span>
                </div>

                <div className="py-1.5 flex items-start justify-between gap-4 text-[11px]">
                  <span className="text-[#716d66] dark:text-[#a69e91] shrink-0">
                    Strategi &amp; Pair
                  </span>
                  <span className="font-mono-num font-bold tabular-nums text-right break-words">
                    {activeStrategyCount} aktif · {pairSummary}
                  </span>
                </div>

                {activeStrategyCount === 0 && (
                  <p className="pt-2 pb-1 text-[10.5px] leading-snug text-[#c2410c] dark:text-[#fb923c]">
                    Belum ada strategi sinyal yang diaktifkan. Robot akan tetap siaga tanpa membuka order hingga minimal 1 strategi diaktifkan.
                  </p>
                )}
              </motion.div>

              {/* Professional Algorithmic Risk Disclosures */}
              <div className="fintech-subcard rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-dashed border-[#ded6c5] dark:border-[#302b26]">
                  <span className="text-[10px] font-mono-num font-extrabold uppercase tracking-[0.09em] text-[#ea580c] dark:text-[#fb923c]">
                    KETENTUAN &amp; RESIKO ROBOT OTOMATIS
                  </span>
                  <span className="text-[9.5px] font-mono-num font-bold tabular-nums text-[#716d66] dark:text-[#a69e91] shrink-0">
                    4 POIN
                  </span>
                </div>

                <ol className="space-y-2.5">
                  {RISK_DISCLOSURE_ITEMS.map((item, idx) => (
                    <motion.li
                      key={item.title}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{
                        duration: 0.24,
                        delay: 0.06 + idx * 0.05,
                        ease: 'easeOut',
                      }}
                      className={
                        idx > 0
                          ? 'pt-2.5 border-t border-[#e5ded1] dark:border-[#2a2520]'
                          : undefined
                      }
                    >
                      <div className="flex items-start gap-2.5">
                        <span className="text-[10px] font-mono-num font-black tabular-nums text-[#ea580c] dark:text-[#fb923c] pt-[2px] shrink-0">
                          0{idx + 1}
                        </span>
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-[11.5px] font-bold tracking-tight leading-snug">
                            {item.title}
                          </div>
                          <p className="text-[10.5px] leading-relaxed text-[#544d42] dark:text-[#a69e91]">
                            {item.description}
                          </p>
                        </div>
                      </div>
                    </motion.li>
                  ))}
                </ol>
              </div>
            </div>

            {/* Floating Split-Capsule Action Buttons */}
            <footer
              className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-4 pt-2 fintech-floating-footer select-none"
              style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
            >
              <div className="pointer-events-none flex items-center justify-between gap-2">
                <button
                  type="button"
                  id="btn_cancel_robot_risk"
                  onClick={onCancel}
                  className="pointer-events-auto relative h-[48px] sm:h-[50px] px-5 fintech-capsule hover:bg-[#eae3d5] dark:hover:bg-[#2a2621] hover:border-[#cbc1ae] dark:hover:border-[#423b34] text-[#544d42] dark:text-[#d6cfc4] hover:text-[#121110] dark:hover:text-[#f5f2eb] font-semibold text-[11px] sm:text-xs tracking-wider uppercase transition-colors cursor-pointer rounded-full active:scale-[0.98] font-mono-num whitespace-nowrap shrink-0 flex items-center justify-center"
                >
                  Batal
                </button>

                <motion.button
                  type="button"
                  id="btn_confirm_robot_risk_ready"
                  disabled={!isReady}
                  aria-disabled={!isReady}
                  onClick={handleConfirmClick}
                  animate={isReady ? { scale: [0.97, 1.02, 1] } : { scale: 1 }}
                  transition={{ duration: 0.28, ease: 'easeOut' }}
                  className={`pointer-events-auto relative overflow-hidden h-[48px] sm:h-[50px] px-5 sm:px-6 rounded-full text-[11px] sm:text-xs font-mono-num font-black uppercase tracking-wider flex items-center justify-center gap-1.5 transition-all whitespace-nowrap shrink-0 tabular-nums ${
                    isReady
                      ? 'bg-[#089981] hover:bg-[#059669] active:scale-[0.98] text-[#faf7ef] shadow-md shadow-[#089981]/25 cursor-pointer'
                      : 'fintech-capsule text-[#716d66] dark:text-[#a69e91] cursor-not-allowed'
                  }`}
                >
                  {!isReady && (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-0 bg-[#ea580c]/14 dark:bg-[#ea580c]/20 transition-[width] duration-100 ease-linear"
                      style={{ width: `${progressPct}%` }}
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-1.5">
                    {isReady ? (
                      <>
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Siap</span>
                      </>
                    ) : (
                      <>
                        <Clock className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                        <span>Siap ({remainingSec}d)</span>
                      </>
                    )}
                  </span>
                </motion.button>
              </div>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
