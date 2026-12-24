import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { ChevronDown, Check, Search, X } from 'lucide-react';

export interface SelectOption {
  label: string;
  value: string;
  badge?: string;
  description?: string;
  category?: string;
}

export interface ProfessionalSelectProps {
  id?: string;
  label?: string;
  title?: string;
  subtitle?: string;
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  buttonClassName?: string;
  align?: 'auto' | 'left' | 'right' | 'full';
  iconType?: 'time' | 'settings' | 'none';
  showCategoryTabs?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  menuPlacement?: 'bottom' | 'top';
}

export const PROFESSIONAL_TIMEFRAME_OPTIONS: SelectOption[] = [
  { label: '1 Menit (1m)', value: '1', badge: 'Scalp' },
  { label: '3 Menit (3m)', value: '3', badge: 'Scalp' },
  { label: '5 Menit (5m)', value: '5', badge: 'M5' },
  { label: '15 Menit (15m)', value: '15', badge: 'M15' },
  { label: '30 Menit (30m)', value: '30', badge: 'M30' },
  { label: '1 Jam (H1)', value: '60', badge: 'HTF' },
  { label: '2 Jam (H2)', value: '120', badge: 'HTF' },
  { label: '4 Jam (H4)', value: '240', badge: 'HTF' },
  { label: '1 Hari (D)', value: 'D', badge: 'D' },
  { label: '1 Minggu (1w)', value: 'W', badge: 'W' },
];

interface PopoverPosition {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
  isTop: boolean;
}

export const ProfessionalSelect: React.FC<ProfessionalSelectProps> = ({
  id,
  label,
  value,
  options,
  onChange,
  disabled = false,
  className = '',
  buttonClassName = '',
  align = 'auto',
  searchable = false,
  searchPlaceholder = 'Cari jenis MA...',
  menuPlacement = 'bottom',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [popoverPos, setPopoverPos] = useState<PopoverPosition | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || options[0],
    [options, value]
  );

  const filteredOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!searchable || !q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.value.toLowerCase().includes(q) ||
        (opt.badge && opt.badge.toLowerCase().includes(q)) ||
        (opt.description && opt.description.toLowerCase().includes(q))
    );
  }, [options, searchable, searchQuery]);

  const isCompact =
    align === 'right' ||
    (align === 'auto' &&
      (className.includes('w-') || className.includes('shrink')));

  const updatePopoverPosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    if (!triggerEl || typeof window === 'undefined') return;

    const rect = triggerEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const hMargin = 12;
    const topChromeClearance = 66;
    const bottomChromeClearance = 74;
    const gap = 6;
    const desiredMaxHeight = searchable && options.length > 6 ? 276 : 244;

    const minMenuWidth = align === 'left' || isCompact ? 228 : rect.width;
    const width = Math.min(vw - hMargin * 2, Math.max(rect.width, minMenuWidth));

    let left =
      align === 'right' || (align === 'auto' && isCompact)
        ? rect.right - width
        : rect.left;

    if (left < hMargin) left = hMargin;
    if (left + width > vw - hMargin) left = Math.max(hMargin, vw - width - hMargin);

    const spaceBelowStrict = Math.max(0, vh - bottomChromeClearance - rect.bottom - gap);
    const spaceAboveStrict = Math.max(0, rect.top - topChromeClearance - gap);
    const spaceBelowFull = Math.max(0, vh - 12 - rect.bottom - gap);
    const spaceAboveFull = Math.max(0, rect.top - 12 - gap);

    const openTop =
      menuPlacement === 'top'
        ? spaceAboveStrict >= 150 || spaceAboveFull >= spaceBelowFull
        : spaceBelowStrict < 165 && spaceAboveStrict > spaceBelowStrict;

    const availableSpace = openTop
      ? Math.max(spaceAboveStrict, Math.min(spaceAboveFull, desiredMaxHeight))
      : Math.max(spaceBelowStrict, Math.min(spaceBelowFull, desiredMaxHeight));

    const maxHeight = Math.max(140, Math.min(desiredMaxHeight, Math.floor(availableSpace)));
    const nextLeft = Math.round(left);
    const nextWidth = Math.round(width);
    const nextTop = openTop
      ? undefined
      : Math.max(12, Math.min(vh - 12 - maxHeight, Math.round(rect.bottom + gap)));
    const nextBottom = openTop
      ? Math.max(12, Math.round(vh - rect.top + gap))
      : undefined;

    setPopoverPos((prev) =>
      prev &&
      prev.top === nextTop &&
      prev.bottom === nextBottom &&
      prev.left === nextLeft &&
      prev.width === nextWidth &&
      prev.maxHeight === maxHeight &&
      prev.isTop === openTop
        ? prev
        : {
            top: nextTop,
            bottom: nextBottom,
            left: nextLeft,
            width: nextWidth,
            maxHeight,
            isTop: openTop,
          }
    );
  }, [align, isCompact, menuPlacement, options.length, searchable]);

  useLayoutEffect(() => {
    if (!isOpen) {
      setPopoverPos(null);
      setSearchQuery('');
      return;
    }
    updatePopoverPosition();
  }, [isOpen, updatePopoverPosition]);

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDownOutside = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      const inTrigger = containerRef.current?.contains(target);
      const inMenu = menuRef.current?.contains(target);
      if (!inTrigger && !inMenu) {
        setIsOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };

    const handleReposition = () => {
      updatePopoverPosition();
    };

    document.addEventListener('pointerdown', handlePointerDownOutside);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);

    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [isOpen, updatePopoverPosition]);

  const handleSelect = (val: string) => {
    onChange(val);
    setIsOpen(false);
  };

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {label && (
        <label
          htmlFor={id}
          className="block text-[10px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] mb-1"
        >
          {label}
        </label>
      )}

      {/* Trigger Button */}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          if (!disabled) setIsOpen((prev) => !prev);
        }}
        className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg fintech-pill-inactive transition-all font-mono-num text-xs text-left cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed select-none ${
          isOpen
            ? '!border-[#ea580c] ring-2 ring-[#ea580c]/20'
            : 'hover:!border-[#ea580c]/50'
        } ${buttonClassName}`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span className="truncate font-semibold text-[#131722] dark:text-[#e5e5e5]">
            {selectedOption?.label || value}
          </span>
          {selectedOption?.badge && (
            <span className="shrink-0 px-1.5 py-0.5 text-[9.5px] font-mono-num font-bold bg-[#f0f0f0] dark:bg-[#2a2e39] text-[#ea580c] dark:text-[#fb923c] border border-[#e5e5e5] dark:border-[#363a45] rounded-md tracking-tight">
              {selectedOption.badge}
            </span>
          )}
        </div>

        <ChevronDown
          className={`w-3.5 h-3.5 text-[#737373] dark:text-[#8a8a8a] shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-[#ea580c]' : ''
          }`}
        />
      </button>

      {/* Portal Dropdown Menu (Always clears floating header/footer & scroll clipping) */}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {isOpen && popoverPos && (
              <motion.div
                ref={menuRef}
                initial={{ opacity: 0, y: popoverPos.isTop ? 4 : -4, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: popoverPos.isTop ? 4 : -4, scale: 0.985 }}
                transition={{ duration: 0.12 }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: 'fixed',
                  ...(typeof popoverPos.top === 'number' ? { top: `${popoverPos.top}px` } : {}),
                  ...(typeof popoverPos.bottom === 'number' ? { bottom: `${popoverPos.bottom}px` } : {}),
                  left: `${popoverPos.left}px`,
                  width: `${popoverPos.width}px`,
                  maxHeight: `${popoverPos.maxHeight}px`,
                }}
                className="z-[240] rounded-xl fintech-popover flex flex-col overflow-hidden font-['Plus_Jakarta_Sans',sans-serif]"
              >
                {searchable && options.length > 6 && (
                  <div className="p-2 border-b border-[#e5e5e5] dark:border-[#2a2e39] bg-[#f0f0f0]/90 dark:bg-[#1e222d]/90 shrink-0">
                    <div className="h-8 px-2.5 rounded-lg bg-[#ffffff] dark:bg-[#131722] border border-[#e5e5e5] dark:border-[#363a45] focus-within:border-[#ea580c] flex items-center gap-1.5">
                      <Search className="w-3.5 h-3.5 text-[#737373] dark:text-[#8a8a8a] shrink-0" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder={searchPlaceholder}
                        aria-label={searchPlaceholder}
                        className="w-full min-w-0 bg-transparent text-[11px] font-mono-num text-[#131722] dark:text-[#e5e5e5] placeholder-[#737373] dark:placeholder-[#737373] focus:outline-none select-text"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label="Hapus pencarian"
                          className="text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer shrink-0"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="overflow-y-auto overscroll-contain flex-1">
                  {filteredOptions.length === 0 ? (
                    <div className="px-3 py-4 text-center text-[11px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                      Tidak ada pilihan yang cocok
                    </div>
                  ) : (
                    filteredOptions.map((opt) => {
                      const isSelected = opt.value === value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleSelect(opt.value);
                          }}
                          className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono-num text-left transition-colors cursor-pointer border-b border-[#f0f0f0] dark:border-[#2a2e39] last:border-b-0 select-none ${
                            isSelected
                              ? 'bg-[#ea580c]/10 dark:bg-[#fb923c]/14 text-[#c2410c] dark:text-[#fb923c] font-bold'
                              : 'bg-transparent text-[#131722] dark:text-[#e5e5e5] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="truncate">{opt.label}</span>
                              {opt.badge && (
                                <span
                                  className={`shrink-0 text-[9.5px] font-mono-num px-1.5 py-0.5 rounded-md border ${
                                    isSelected
                                      ? 'bg-[#ea580c]/12 dark:bg-[#fb923c]/15 text-[#c2410c] dark:text-[#fb923c] border-[#ea580c]/25 font-bold'
                                      : 'fintech-badge text-[#737373] dark:text-[#8a8a8a] font-medium'
                                  }`}
                                >
                                  {opt.badge}
                                </span>
                              )}
                            </div>
                            {opt.description && (
                              <div className="text-[10px] font-sans font-normal text-[#737373] dark:text-[#8a8a8a] truncate mt-0.5">
                                {opt.description}
                              </div>
                            )}
                          </div>

                          {isSelected && (
                            <Check className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] stroke-[2] shrink-0" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </div>
  );
};
