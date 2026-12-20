import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronDown, Check, Gauge } from 'lucide-react';
import { speechService } from '../services/speechService';
import { BTN_ACTIVE_FINTECH, BTN_TAB_ACTIVE_FINTECH } from '../utils/buttonStyles';

export interface VoiceSpeedOption {
  value: number;
  label: string;
  desc: string;
}

export const VOICE_SPEED_OPTIONS: VoiceSpeedOption[] = [
  { value: 0.75, label: '0.75x', desc: 'Lambat' },
  { value: 1.0, label: '1.0x', desc: 'Normal' },
  { value: 1.25, label: '1.25x', desc: 'Cepat' },
  { value: 1.5, label: '1.5x', desc: 'Lincah' },
  { value: 1.75, label: '1.75x', desc: 'Tinggi' },
  { value: 2.0, label: '2.0x', desc: 'Maks' },
];

export interface VoiceSpeedDropdownProps {
  id?: string;
  variant?: 'modal' | 'article' | 'compact';
  align?: 'left' | 'right';
  placement?: 'bottom' | 'top';
  className?: string;
}

export const VoiceSpeedDropdown: React.FC<VoiceSpeedDropdownProps> = ({
  id = 'voice_speed_dropdown',
  variant = 'modal',
  align = 'right',
  placement = 'bottom',
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [currentSpeed, setCurrentSpeed] = useState<number>(() => speechService.getPlaybackRate());
  const dropdownRef = useRef<HTMLDivElement>(null);

  // Subscribe to speech service playback rate changes
  useEffect(() => {
    const unsub = speechService.onPlaybackRateChange((rate) => {
      setCurrentSpeed(rate);
    });
    return unsub;
  }, []);

  // Close when pressing Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen]);

  const handleSelectSpeed = (speed: number) => {
    speechService.setPlaybackRate(speed);
    setCurrentSpeed(speed);
    setIsOpen(false);
  };

  // Formatted display text (e.g., '1x' if 1.0, else '1.25x')
  const displayLabel = currentSpeed === 1.0 ? '1x' : `${currentSpeed}x`;

  return (
    <div ref={dropdownRef} className={`relative inline-block select-none ${className}`}>
      {/* Trigger Button */}
      <button
        type="button"
        id={id}
        onClick={() => setIsOpen((prev) => !prev)}
        title={`Ubah Kecepatan Suara (Saat ini: ${displayLabel})`}
        aria-label={`Kecepatan Suara ${displayLabel}`}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        className={`flex items-center justify-center gap-1 font-mono-num font-bold uppercase transition-all cursor-pointer active:scale-95 ${
          variant === 'article'
            ? 'h-8 px-2.5 rounded-xl text-xs border fintech-pill-inactive text-[#121110] dark:text-[#f5f2eb]'
            : variant === 'compact'
            ? 'h-6 px-1.5 rounded-xl text-[9.5px] border fintech-pill-inactive text-[#121110] dark:text-[#f5f2eb]'
            : 'h-7 sm:h-8 px-1.5 sm:px-2.5 rounded-full text-[9.5px] sm:text-[10px] border border-[#d1c6b2] dark:border-[#36312b] bg-[#efe9dc] dark:bg-[#221f1b] hover:bg-[#e6decb] dark:hover:bg-[#2c2722] text-[#121110] dark:text-[#f5f2eb]'
        } ${isOpen ? BTN_ACTIVE_FINTECH : ''}`}
      >
        <span className="font-mono-num tracking-tight">{displayLabel}</span>
        <ChevronDown
          className={`w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-[#c2410c] dark:text-[#fdba74]' : 'text-[#716d66] dark:text-[#a69e91]'
          }`}
        />
      </button>

      {/* Outside Click Dismiss Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 z-40 bg-transparent"
          onClick={() => setIsOpen(false)}
        />
      )}

      {/* Dropdown Menu Popup */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            role="listbox"
            aria-label="Pilih kecepatan suara"
            initial={{ opacity: 0, y: placement === 'top' ? 4 : -4, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: placement === 'top' ? 4 : -4, scale: 0.96 }}
            transition={{ duration: 0.12 }}
            className={`absolute ${align === 'right' ? 'right-0' : 'left-0'} ${
              placement === 'top' ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
            } w-36 sm:w-40 rounded-2xl fintech-popover p-1.5 z-50 text-left select-none`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header label */}
            <div className="flex items-center gap-1.5 px-2 py-1 mb-1 border-b border-[#ded6c5] dark:border-[#302b26]">
              <Gauge className="w-3 h-3 text-[#ea580c] shrink-0" />
              <span className="text-[9px] font-mono-num font-black uppercase tracking-wider text-[#716d66] dark:text-[#a69e91]">
                KECEPATAN SUARA
              </span>
            </div>

            {/* Speed Options List */}
            <div className="flex flex-col gap-0.5">
              {VOICE_SPEED_OPTIONS.map((opt) => {
                const isSelected = Math.abs(currentSpeed - opt.value) < 0.05;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelectSpeed(opt.value)}
                    className={`w-full px-2 py-1.5 rounded-lg border text-left flex items-center justify-between transition-colors cursor-pointer active:scale-[0.98] bg-transparent ${
                      isSelected
                        ? `${BTN_TAB_ACTIVE_FINTECH} font-bold`
                        : 'border-transparent text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[11px] font-mono-num font-bold tracking-tight">
                        {opt.label}
                      </span>
                      <span
                        className={`text-[9px] font-sans truncate ${
                          isSelected ? 'opacity-80' : 'text-[#716d66] dark:text-[#a69e91]'
                        }`}
                      >
                        {opt.desc}
                      </span>
                    </div>

                    {isSelected && (
                      <Check className="w-3 h-3 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
