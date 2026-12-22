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
        className="fixed inset-0 bg-[#131722]/65 cursor-pointer"
      />

      {/* Sliding Bottom Sheet Drawer - Institutional ICT/SMC Terminal */}
      <motion.div
        id="timeframe_modal_container"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
        className="relative w-full max-w-xl md:max-w-2xl mx-auto fintech-sheet border-t border-x sm:border-b flex flex-col rounded-t-[20px] sm:rounded-[20px] sm:mb-4 overflow-hidden z-10"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Floating Split-Capsule Header */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
          <div className="pointer-events-auto relative h-[46px] pl-3 pr-4 rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
            <Clock className="w-[17px] h-[17px] text-[#ea580c] shrink-0" />
            <h1 className="text-[14px] font-semibold text-[#131722] dark:text-[#e5e5e5] tracking-tight truncate leading-tight">
              Interval Waktu
            </h1>
          </div>

          <button
            id="btn_close_timeframe_modal"
            type="button"
            onClick={onClose}
            className="pointer-events-auto relative w-[46px] h-[46px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#131722] dark:text-[#e5e5e5] hover:text-white hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
            title="Tutup Timeframe"
            aria-label="Tutup Timeframe"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Timeframe Matrix */}
        <div className="px-4 pt-[66px] pb-6 sm:pb-7 space-y-2.5 relative z-10">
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
                      : 'fintech-subcard text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/40'
                  }`}
                >
                  {isSelected && (
                    <div className="absolute top-1.5 right-1.5 w-3.5 h-3.5 flex items-center justify-center pointer-events-none text-[#ffffff]">
                      <Check className="w-3 h-3 stroke-[1]" />
                    </div>
                  )}

                  <span
                    className={`text-sm sm:text-base font-black font-mono-num leading-tight ${
                      isSelected ? 'text-[#ffffff]' : 'text-[#131722] dark:text-[#e5e5e5] group-hover:text-[#ea580c]'
                    }`}
                  >
                    {tf.label}
                  </span>

                  <span
                    className={`text-[9.5px] sm:text-[11px] mt-0.5 truncate max-w-full font-medium ${
                      isSelected ? 'text-[#ffffff]/90 font-bold' : 'text-[#737373] dark:text-[#8a8a8a]'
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
                      : 'fintech-subcard text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/40'
                  }`}
                >
                  {isSelected && (
                    <div className="absolute top-1.5 right-1.5 w-4 h-4 flex items-center justify-center pointer-events-none text-[#ffffff]">
                      <Check className="w-3 h-3 stroke-[1]" />
                    </div>
                  )}

                  <span
                    className={`text-sm sm:text-base font-black font-mono-num leading-tight ${
                      isSelected ? 'text-[#ffffff]' : 'text-[#131722] dark:text-[#e5e5e5] group-hover:text-[#ea580c]'
                    }`}
                  >
                    {tf.label}
                  </span>

                  <span
                    className={`text-[10px] sm:text-[11px] mt-0.5 truncate max-w-full font-medium ${
                      isSelected ? 'text-[#ffffff]/90 font-bold' : 'text-[#737373] dark:text-[#8a8a8a]'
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
