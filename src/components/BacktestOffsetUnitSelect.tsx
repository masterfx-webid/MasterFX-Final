import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { BacktestCurrency, BacktestOffsetUnit } from '../types';

interface BacktestOffsetUnitSelectProps {
  value: BacktestOffsetUnit;
  currency: BacktestCurrency;
  onChange: (unit: BacktestOffsetUnit) => void;
  isDarkTheme?: boolean;
  ariaLabel?: string;
  pipUnitLabel?: 'pips' | 'pts';
}

export const BacktestOffsetUnitSelect: React.FC<BacktestOffsetUnitSelectProps> = ({
  value,
  currency,
  onChange,
  isDarkTheme = false,
  ariaLabel = 'Pilih satuan target',
  pipUnitLabel = 'pips',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuStyle, setMenuStyle] = useState<{
    left: number;
    width: number;
    top?: number;
    bottom?: number;
  } | null>(null);

  const options: { value: BacktestOffsetUnit; label: string }[] = [
    { value: 'price', label: 'Harga' },
    { value: 'pips', label: pipUnitLabel === 'pts' ? 'Point' : 'Pips' },
    { value: 'usd', label: currency },
    { value: 'percent', label: '%' },
  ];

  const selectedOption = options.find((o) => o.value === value) || options[0];

  const computePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const menuWidth = Math.max(rect.width, 116);
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rect.right - menuWidth));
    const estimatedHeight = 148;
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;

    if (spaceBelow >= estimatedHeight || spaceBelow >= spaceAbove) {
      setMenuStyle({
        left,
        width: menuWidth,
        top: rect.bottom + 4,
      });
    } else {
      setMenuStyle({
        left,
        width: menuWidth,
        bottom: window.innerHeight - rect.top + 4,
      });
    }
  }, []);

  const handleToggle = () => {
    if (!isOpen) {
      computePosition();
      setIsOpen(true);
    } else {
      setIsOpen(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        target &&
        !triggerRef.current?.contains(target) &&
        !menuRef.current?.contains(target)
      ) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    const handleScrollOrResize = (e: Event) => {
      if (e.type === 'scroll' && menuRef.current?.contains(e.target as Node)) {
        return;
      }
      setIsOpen(false);
    };

    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isOpen]);

  const textCol = isDarkTheme ? 'text-[#e5e5e5]' : 'text-[#131722]';
  const mutedCol = isDarkTheme ? 'text-[#8a8a8a]' : 'text-[#737373]';
  const rowDivider = isDarkTheme ? 'border-[#2a2e39]' : 'border-[#e5e5e5]';
  const rowHover = isDarkTheme ? 'hover:text-[#fb923c]' : 'hover:text-[#ea580c]';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleToggle}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
        className={`w-full h-full flex items-center justify-between gap-1.5 px-2.5 text-xs font-mono-num font-bold cursor-pointer transition-colors select-none focus:outline-none rounded-r-lg bg-transparent ${
          isOpen ? 'text-[#ea580c] dark:text-[#fb923c]' : `${textCol} ${rowHover}`
        }`}
      >
        <span className="truncate">{selectedOption.label}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-[#ea580c]' : mutedCol
          }`}
        />
      </button>

      {isOpen &&
        menuStyle &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel}
            style={{
              position: 'fixed',
              left: `${menuStyle.left}px`,
              width: `${menuStyle.width}px`,
              ...(menuStyle.top !== undefined ? { top: `${menuStyle.top}px` } : {}),
              ...(menuStyle.bottom !== undefined ? { bottom: `${menuStyle.bottom}px` } : {}),
            }}
            className={`z-[90] rounded-xl overflow-hidden fintech-popover select-none ${textCol}`}
          >
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.value);
                    setIsOpen(false);
                  }}
                  className={`w-full h-9 px-3 flex items-center justify-between gap-2 text-xs font-mono-num text-left cursor-pointer border-b last:border-b-0 transition-colors bg-transparent ${rowDivider} ${
                    isSelected
                      ? 'text-[#ea580c] dark:text-[#fb923c] font-extrabold'
                      : `font-semibold ${rowHover}`
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] stroke-[1] shrink-0" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
};
