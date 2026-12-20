import React, { useEffect } from 'react';
import { motion } from 'motion/react';
import { TIMEFRAMES } from '../constants/symbols';
import { X, Clock, Check } from 'lucide-react';
import { BTN_ACTIVE_FINTECH, BTN_BADGE_FINTECH } from '../utils/buttonStyles';

interface TimeframeModalProps {
  currentGranularity: number;
  onSelectGranularity: (granularity: number) => void;
  onClose: () => void;
}

export const TimeframeModal: React.FC<TimeframeModalProps> = ({
  currentGranularity,
  onSelectGranularity,
  onClose,
}) => {
  // ESC key handler to close modal
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div
      id="timeframe_modal_wrapper"
      className="fixed inset-0 z-[100] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
    >
      {/* Backdrop Overlay */}
      <motion.div
        id="timeframe_modal_backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
        className="fixed inset-0 bg-[#121110]/65 cursor-pointer"
      />

      {/* Sliding Bottom Sheet Drawer - Institutional ICT/SMC Terminal */}
      <motion.div
        id="timeframe_modal_container"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
        className="relative w-full max-w-xl md:max-w-2xl mx-auto fintech-sheet border-t border-x sm:border-b flex flex-col rounded-t-2xl sm:rounded-2xl sm:mb-4 overflow-hidden z-10"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Subtle Institutional Micro-Grid */}
        <div className="absolute inset-0 pointer-events-none opacity-20 editorial-ledger-lines z-0" />

        {/* Floating Split Capsule Header */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
          <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
            <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
              <Clock className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                INTERVAL WAKTU
              </span>
              <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#121110] dark:text-[#f5f2eb] tracking-tight uppercase truncate leading-tight">
                TIMEFRAME
              </h1>
            </div>
          </div>

          <button
            id="btn_close_timeframe_modal"
            type="button"
            onClick={onClose}
            className="pointer-events-auto relative w-[50px] h-[50px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#716d66] dark:text-[#a69e91] hover:text-[#faf7ef] hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
            title="Tutup Timeframe"
            aria-label="Tutup Timeframe"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Timeframe Matrix */}
        <div className="px-3.5 sm:px-4 pt-[70px] pb-6 sm:pb-7 space-y-2 sm:space-y-2.5 relative z-10">
          {/* Baris 1: Menit */}
          <div className="grid grid-cols-5 gap-1.5 sm:gap-2.5">
            {TIMEFRAMES.filter((t) => t.category === 'minutes').map((tf) => {
              const isSelected = tf.value === currentGranularity;
              return (
                <button
                  key={tf.value}
                  id={`btn_timeframe_${tf.label}`}
                  type="button"
                  onClick={() => {
                    onSelectGranularity(tf.value);
                    onClose();
                  }}
                  style={{ borderWidth: '1px', borderStyle: 'solid' }}
                  className={`group relative h-16 sm:h-18 p-1 sm:p-1.5 flex flex-col items-center justify-center rounded-xl transition-all cursor-pointer border active:scale-95 select-none outline-none focus:outline-none ring-0 focus:ring-0 ${
                    isSelected
                      ? BTN_ACTIVE_FINTECH
                      : 'fintech-subcard text-[#121110] dark:text-[#f5f2eb] hover:border-[#ea580c]/40'
                  }`}
                >
                  {isSelected && (
                    <div className="absolute top-1.5 right-1.5 w-3.5 h-3.5 flex items-center justify-center pointer-events-none text-[#faf7ef]">
                      <Check className="w-3 h-3 stroke-[1]" />
                    </div>
                  )}

                  <span
                    className={`text-sm sm:text-base font-black font-mono-num leading-tight ${
                      isSelected ? 'text-[#faf7ef]' : 'text-[#121110] dark:text-[#f5f2eb] group-hover:text-[#ea580c]'
                    }`}
                  >
                    {tf.label}
                  </span>

                  <span
                    className={`text-[9.5px] sm:text-[11px] mt-0.5 truncate max-w-full font-medium ${
                      isSelected ? 'text-[#faf7ef]/90 font-bold' : 'text-[#716d66] dark:text-[#a69e91]'
                    }`}
                  >
                    {tf.description}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Baris 3: Jam, Hari & Minggu */}
          <div className="grid grid-cols-4 gap-1.5 sm:gap-2.5">
            {TIMEFRAMES.filter((t) => t.category === 'hours_days').map((tf) => {
              const isSelected = tf.value === currentGranularity;
              return (
                <button
                  key={tf.value}
                  id={`btn_timeframe_${tf.label}`}
                  type="button"
                  onClick={() => {
                    onSelectGranularity(tf.value);
                    onClose();
                  }}
                  style={{ borderWidth: '1px', borderStyle: 'solid' }}
                  className={`group relative h-16 sm:h-18 p-1.5 flex flex-col items-center justify-center rounded-xl transition-all cursor-pointer border active:scale-95 select-none outline-none focus:outline-none ring-0 focus:ring-0 ${
                    isSelected
                      ? BTN_ACTIVE_FINTECH
                      : 'fintech-subcard text-[#121110] dark:text-[#f5f2eb] hover:border-[#ea580c]/40'
                  }`}
                >
                  {isSelected && (
                    <div className="absolute top-1.5 right-1.5 w-4 h-4 flex items-center justify-center pointer-events-none text-[#faf7ef]">
                      <Check className="w-3 h-3 stroke-[1]" />
                    </div>
                  )}

                  <span
                    className={`text-sm sm:text-base font-black font-mono-num leading-tight ${
                      isSelected ? 'text-[#faf7ef]' : 'text-[#121110] dark:text-[#f5f2eb] group-hover:text-[#ea580c]'
                    }`}
                  >
                    {tf.label}
                  </span>

                  <span
                    className={`text-[10px] sm:text-[11px] mt-0.5 truncate max-w-full font-medium ${
                      isSelected ? 'text-[#faf7ef]/90 font-bold' : 'text-[#716d66] dark:text-[#a69e91]'
                    }`}
                  >
                    {tf.description}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </motion.div>
    </div>
  );
};
