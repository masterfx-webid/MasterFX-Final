import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, X } from 'lucide-react';
import { BTN_ACTIVE_FINTECH } from '../utils/buttonStyles';

export interface BottomSheetOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
}

interface VpsBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  icon: React.ReactNode;
  zIndexClass?: string;
  maxHeightClass?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
  id?: string;
  closeOnEscape?: boolean;
}

export const VpsBottomSheet: React.FC<VpsBottomSheetProps> = ({
  open,
  onClose,
  title,
  icon,
  zIndexClass = 'z-[220]',
  maxHeightClass = 'max-h-[86dvh]',
  footer,
  children,
  id,
  closeOnEscape = true,
}) => {
  useEffect(() => {
    if (!open || !closeOnEscape) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, closeOnEscape, onClose]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          id={id}
          className={`fixed inset-0 ${zIndexClass} flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]`}
        >
          {/* Backdrop Overlay */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#131722]/65 cursor-pointer"
          />

          {/* Sliding Bottom Sheet Drawer (matching TimeframeModal) */}
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
            onClick={(e) => e.stopPropagation()}
            className={`relative w-full max-w-xl md:max-w-2xl mx-auto ${maxHeightClass} fintech-sheet border-t border-x sm:border-b flex flex-col rounded-t-[20px] sm:rounded-[20px] sm:mb-4 overflow-hidden z-10`}
          >
            {/* Floating Split-Capsule Header */}
            <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
              <div className="pointer-events-auto relative h-[46px] pl-3 pr-4 rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
                <span className="text-[#ea580c] shrink-0 flex items-center">{icon}</span>
                <h2 className="text-[14px] font-semibold text-[#131722] dark:text-[#e5e5e5] tracking-tight truncate leading-tight">
                  {title}
                </h2>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label={`Tutup ${title}`}
                className="pointer-events-auto relative w-[46px] h-[46px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#131722] dark:text-[#e5e5e5] hover:text-white hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            {/* Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-[68px] pb-6">
              {children}
            </div>

            {/* Optional Sticky Footer */}
            {footer && (
              <div className="shrink-0 px-4 pt-3 pb-[calc(14px+env(safe-area-inset-bottom,0px))] border-t border-[#e5e5e5] dark:border-[#2a2e39] bg-white/95 dark:bg-[#131722]/95">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};

interface VpsOptionBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  icon: React.ReactNode;
  value: string;
  options: BottomSheetOption[];
  onSelect: (value: string) => void;
  columnsClassName?: string;
  id?: string;
}

export const VpsOptionBottomSheet: React.FC<VpsOptionBottomSheetProps> = ({
  open,
  onClose,
  title,
  icon,
  value,
  options,
  onSelect,
  columnsClassName = 'grid-cols-2 sm:grid-cols-3',
  id,
}) => {
  return (
    <VpsBottomSheet
      id={id}
      open={open}
      onClose={onClose}
      title={title}
      icon={icon}
      zIndexClass="z-[240]"
      maxHeightClass="max-h-[78dvh]"
    >
      <div className={`grid ${columnsClassName} gap-2 sm:gap-2.5 pb-2`}>
        {options.map((opt) => {
          const isSelected = opt.value === value;
          return (
            <button
              key={opt.value || '__empty__'}
              type="button"
              onClick={() => {
                onSelect(opt.value);
                onClose();
              }}
              style={{ borderWidth: '1px', borderStyle: 'solid' }}
              className={`group relative min-h-[64px] px-2.5 py-2.5 flex flex-col items-center justify-center text-center rounded-xl transition-all cursor-pointer border active:scale-95 select-none outline-none focus:outline-none ring-0 focus:ring-0 ${
                isSelected
                  ? BTN_ACTIVE_FINTECH
                  : 'fintech-subcard text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/40'
              }`}
            >
              {isSelected && (
                <div className="absolute top-1.5 right-1.5 w-3.5 h-3.5 flex items-center justify-center pointer-events-none text-white">
                  <Check className="w-3 h-3 stroke-[2.2]" />
                </div>
              )}

              <span
                className={`text-xs font-bold leading-snug line-clamp-2 ${
                  isSelected
                    ? 'text-white'
                    : 'text-[#131722] dark:text-[#e5e5e5] group-hover:text-[#ea580c]'
                }`}
              >
                {opt.label}
              </span>

              {(opt.description || opt.badge) && (
                <span
                  className={`text-[10px] mt-0.5 truncate max-w-full font-medium ${
                    isSelected
                      ? 'text-white/90 font-semibold'
                      : 'text-[#737373] dark:text-[#8a8a8a]'
                  }`}
                >
                  {opt.description || opt.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </VpsBottomSheet>
  );
};
