import { appMemoryStore } from '../services/appMemoryStore';
import React, { useState, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'motion/react';
import { Plus, RotateCcw } from 'lucide-react';
import type { PenLineStyle } from '../utils/drawingToolsEngine';
import { BTN_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

export interface AnchorRectLike {
  top: number;
  left: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface StylePickerCommitPayload {
  color: string;
  opacity?: number;
  width?: number;
  lineStyle?: PenLineStyle;
}

export interface StylePickerSheetProps {
  isOpen: boolean;
  onClose: () => void;
  color: string;
  opacity?: number;
  width?: number;
  lineStyle?: PenLineStyle;
  showOpacity?: boolean;
  showWidth?: boolean;
  showLineStyle?: boolean;
  minOpacity?: number;
  maxOpacity?: number;
  modalTitle?: string;
  modalSubtitle?: string;
  allowMultiColorReset?: boolean;
  isOneColorActive?: boolean;
  onToggleMultiColor?: () => void;
  onCommit: (payload: StylePickerCommitPayload) => void;
  anchorRect?: AnchorRectLike | null;
}

export interface ColorPickerButtonProps {
  value: string;
  onChange?: (color: string) => void;
  onCommit?: (payload: StylePickerCommitPayload) => void;
  opacity?: number;
  onOpacityChange?: (opacity: number) => void;
  width?: number;
  onWidthChange?: (width: number) => void;
  lineStyle?: PenLineStyle;
  onLineStyleChange?: (style: PenLineStyle) => void;
  showOpacity?: boolean;
  showWidth?: boolean;
  showLineStyle?: boolean;
  minOpacity?: number;
  maxOpacity?: number;
  variant?: 'swatch' | 'line' | 'fill' | 'oneColor';
  allowMultiColorReset?: boolean;
  isOneColorActive?: boolean;
  onToggleMultiColor?: () => void;
  disabled?: boolean;
  fullWidth?: boolean;
  title?: string;
  className?: string;
  modalTitle?: string;
  modalSubtitle?: string;
}

const CUSTOM_SWATCHES_STORAGE_KEY = 'masterfx_custom_swatches_v1';

// TradingView-style 10x8 matrix (10 grayscale + 10 vivid primaries + 60 tints/shades)
const TV_PALETTE_ROWS: string[][] = [
  // Row 1: 10 Grayscale
  ['#ffffff', '#e0e3eb', '#b2b5be', '#9598a1', '#787b86', '#5d606b', '#434651', '#2a2e39', '#131722', '#000000'],
  // Row 2: 10 Vivid Primaries
  ['#f23645', '#ff9800', '#fdd835', '#4caf50', '#089981', '#00bcd4', '#2962ff', '#673ab7', '#9c27b0', '#e91e63'],
  // Row 3: Tint 1 (Lightest)
  ['#fccbcd', '#ffe0b2', '#fff9c4', '#c8e6c9', '#ace5dc', '#b2ebf2', '#bbd9fb', '#d1c4e9', '#e1bee7', '#f8bbd0'],
  // Row 4: Tint 2
  ['#f7a1a8', '#ffcc80', '#fff59d', '#a5d6a7', '#70ccbd', '#80deea', '#90bff9', '#b39ddb', '#ce93d8', '#f48fb1'],
  // Row 5: Tint 3
  ['#f4717d', '#ffb74d', '#fff176', '#81c784', '#42bda8', '#4dd0e1', '#5b9cf6', '#9575cd', '#ba68c8', '#f06292'],
  // Row 6: Medium
  ['#f7525f', '#ffa726', '#ffee58', '#66bb6a', '#22ab94', '#26c6da', '#3179f5', '#7e57c2', '#ab47bc', '#ec407a'],
  // Row 7: Shade 1
  ['#b22833', '#e65100', '#f57f17', '#2e7d32', '#056656', '#00838f', '#1848cc', '#4527a0', '#6a1b9a', '#ad1457'],
  // Row 8: Shade 2 (Darkest)
  ['#801922', '#bf360c', '#e65100', '#1b5e20', '#00332a', '#004d40', '#0c3299', '#311b92', '#4a148c', '#880e4f'],
];

const DEFAULT_CUSTOM_SWATCHES: string[] = [
  '#ffffff', '#131722', '#f0f0f0', '#737373', '#8a8a8a',
  '#9a3412', '#d97706', '#089981', '#ea580c', '#9c27b0',
];

const THICKNESS_OPTIONS: number[] = [1, 2, 3, 4];
const LINE_STYLE_OPTIONS: PenLineStyle[] = ['SOLID', 'DASHED', 'DOTTED'];

export function normalizeHex(input: string, fallback = '#737373'): string {
  const clean = (input || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean.toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const expanded = clean
      .split('')
      .map((ch) => ch + ch)
      .join('');
    return `#${expanded.toLowerCase()}`;
  }
  return fallback;
}

function hexToHsv(hex: string): { h: number; s: number; v: number } {
  const norm = normalizeHex(hex);
  const r = parseInt(norm.slice(1, 3), 16) / 255;
  const g = parseInt(norm.slice(3, 5), 16) / 255;
  const b = parseInt(norm.slice(5, 7), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;
  const s = max === 0 ? 0 : d / max;
  const v = max;

  if (d !== 0) {
    if (max === r) {
      h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    } else if (max === g) {
      h = ((b - r) / d + 2) / 6;
    } else {
      h = ((r - g) / d + 4) / 6;
    }
  }

  return { h: Math.round(h * 360), s, v };
}

function hsvToHex(h: number, s: number, v: number): string {
  const hue = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = v - c;

  let r = 0;
  let g = 0;
  let b = 0;

  if (hue < 60) {
    r = c; g = x; b = 0;
  } else if (hue < 120) {
    r = x; g = c; b = 0;
  } else if (hue < 180) {
    r = 0; g = c; b = x;
  } else if (hue < 240) {
    r = 0; g = x; b = c;
  } else if (hue < 300) {
    r = x; g = 0; b = c;
  } else {
    r = c; g = 0; b = x;
  }

  const toHex = (val: number) =>
    Math.max(0, Math.min(255, Math.round((val + m) * 255)))
      .toString(16)
      .padStart(2, '0');

  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToRgba(hex: string, alpha: number): string {
  const norm = normalizeHex(hex);
  const r = parseInt(norm.slice(1, 3), 16);
  const g = parseInt(norm.slice(3, 5), 16);
  const b = parseInt(norm.slice(5, 7), 16);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function loadCustomSwatches(): string[] {
  try {
    const raw = appMemoryStore.getItem(CUSTOM_SWATCHES_STORAGE_KEY);
    if (!raw) return DEFAULT_CUSTOM_SWATCHES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed
        .filter((x): x is string => typeof x === 'string')
        .map((x) => normalizeHex(x));
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_CUSTOM_SWATCHES;
}

function saveCustomSwatches(list: string[]): void {
  try {
    appMemoryStore.setItem(CUSTOM_SWATCHES_STORAGE_KEY, JSON.stringify(list.slice(0, 29)));
  } catch {
    // ignore storage errors
  }
}

export const InlineLinePreviewSvg: React.FC<{
  styleType?: PenLineStyle;
  width: number;
  color?: string;
  opacity?: number;
  className?: string;
}> = ({ styleType = 'SOLID', width, color = 'currentColor', opacity = 1, className = 'w-9 h-3' }) => {
  const dash = styleType === 'DASHED' ? '6 4' : styleType === 'DOTTED' ? '2 3' : undefined;
  return (
    <svg viewBox="0 0 42 12" className={className}>
      <line
        x1="2"
        y1="6"
        x2="40"
        y2="6"
        stroke={color}
        strokeOpacity={Math.max(0.15, Math.min(1, opacity))}
        strokeWidth={Math.min(4, Math.max(1.2, width))}
        strokeLinecap="butt"
        strokeDasharray={dash}
      />
    </svg>
  );
};

export const StylePickerSheet: React.FC<StylePickerSheetProps> = ({
  isOpen,
  onClose,
  color,
  opacity = 1,
  width = 2,
  lineStyle = 'SOLID',
  showOpacity = false,
  showWidth = false,
  showLineStyle = false,
  minOpacity = 0,
  maxOpacity = 1,
  allowMultiColorReset = false,
  isOneColorActive = true,
  onToggleMultiColor,
  onCommit,
  anchorRect = null,
}) => {
  const safeColor = normalizeHex(color);
  const clampedInitOpacity = Math.max(minOpacity, Math.min(maxOpacity, opacity));

  const [draftHex, setDraftHex] = useState(safeColor);
  const [hsv, setHsv] = useState(() => hexToHsv(safeColor));
  const [hexInput, setHexInput] = useState(safeColor.toUpperCase());
  const [draftOpacity, setDraftOpacity] = useState(clampedInitOpacity);
  const [draftWidth, setDraftWidth] = useState(width || 2);
  const [draftLineStyle, setDraftLineStyle] = useState<PenLineStyle>(lineStyle || 'SOLID');
  const [showCustomCreator, setShowCustomCreator] = useState(false);
  const [customSwatches, setCustomSwatches] = useState<string[]>(() => loadCustomSwatches());

  const popoverRef = useRef<HTMLDivElement>(null);
  const [popoverCoords, setPopoverCoords] = useState<{ top: number; left: number; maxHeight?: number } | null>(null);

  const svPadRef = useRef<HTMLDivElement>(null);
  const hueBarRef = useRef<HTMLDivElement>(null);
  const opacityBarRef = useRef<HTMLDivElement>(null);
  const draggingSvRef = useRef(false);
  const draggingHueRef = useRef(false);
  const draggingOpacityRef = useRef(false);

  const hasExtraControls = showOpacity || showWidth || showLineStyle;

  useEffect(() => {
    if (!isOpen) return;
    const norm = normalizeHex(color);
    setDraftHex(norm);
    setHsv(hexToHsv(norm));
    setHexInput(norm.toUpperCase());
    setDraftOpacity(Math.max(minOpacity, Math.min(maxOpacity, opacity)));
    setDraftWidth(width || 2);
    setDraftLineStyle(lineStyle || 'SOLID');
    setShowCustomCreator(false);
    setCustomSwatches(loadCustomSwatches());
  }, [isOpen, color, opacity, width, lineStyle, minOpacity, maxOpacity]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const recalculatePosition = useCallback(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const el = popoverRef.current;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 10;
    const popW = el ? el.offsetWidth : Math.min(256, vw - margin * 2);
    const popH = el ? Math.min(el.scrollHeight || el.offsetHeight || 320, vh - margin * 2) : 320;

    if (!anchorRect) {
      const left = Math.max(margin, Math.round((vw - popW) / 2));
      const top = Math.max(margin, Math.min(vh - popH - 68, Math.round((vh - popH) / 2)));
      setPopoverCoords((prev) =>
        prev && prev.top === top && prev.left === left && !prev.maxHeight ? prev : { top, left }
      );
      return;
    }

    // Align horizontally to the right edge of trigger (matching TradingView), or clamp within viewport
    let left = anchorRect.right - popW;
    if (left < margin) {
      left = anchorRect.left;
    }
    if (left + popW > vw - margin) {
      left = vw - popW - margin;
    }
    left = Math.max(margin, Math.round(left));

    // Place strictly below or strictly above trigger with generous gap, capping maxHeight so it never covers trigger
    const gap = 8;
    const spaceBelow = Math.max(0, vh - anchorRect.bottom - gap - margin);
    const spaceAbove = Math.max(0, anchorRect.top - gap - margin);
    const placeBelow = spaceBelow >= popH || spaceBelow >= spaceAbove;
    const availSpace = placeBelow ? spaceBelow : spaceAbove;
    const maxHeight = availSpace >= 160 ? Math.floor(availSpace) : vh - margin * 2;
    const effectiveH = Math.min(popH, maxHeight);

    let top: number;
    if (availSpace >= 160) {
      top = placeBelow ? anchorRect.bottom + gap : Math.max(margin, anchorRect.top - gap - effectiveH);
    } else {
      top = Math.max(margin, Math.round((vh - effectiveH) / 2));
    }
    top = Math.max(margin, Math.min(vh - margin - effectiveH, Math.round(top)));

    setPopoverCoords((prev) =>
      prev && prev.top === top && prev.left === left && prev.maxHeight === maxHeight
        ? prev
        : { top, left, maxHeight }
    );
  }, [isOpen, anchorRect]);

  useLayoutEffect(() => {
    if (!isOpen) {
      setPopoverCoords(null);
      return;
    }
    recalculatePosition();
  }, [isOpen, showCustomCreator, showOpacity, showWidth, showLineStyle, recalculatePosition]);

  useEffect(() => {
    if (!isOpen) return;
    const onResize = () => recalculatePosition();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isOpen, recalculatePosition]);

  const emitCommit = useCallback(
    (
      nextColor: string,
      nextOpacity = draftOpacity,
      nextWidth = draftWidth,
      nextLineStyle = draftLineStyle
    ) => {
      onCommit({
        color: nextColor,
        ...(showOpacity ? { opacity: nextOpacity } : {}),
        ...(showWidth ? { width: nextWidth } : {}),
        ...(showLineStyle ? { lineStyle: nextLineStyle } : {}),
      });
    },
    [draftOpacity, draftWidth, draftLineStyle, onCommit, showOpacity, showWidth, showLineStyle]
  );

  const applyHsv = useCallback(
    (nextH: number, nextS: number, nextV: number) => {
      const clampedH = Math.max(0, Math.min(360, nextH));
      const clampedS = Math.max(0, Math.min(1, nextS));
      const clampedV = Math.max(0, Math.min(1, nextV));
      const hex = hsvToHex(clampedH, clampedS, clampedV);
      setHsv({ h: clampedH, s: clampedS, v: clampedV });
      setDraftHex(hex);
      setHexInput(hex.toUpperCase());
      emitCommit(hex);
    },
    [emitCommit]
  );

  const updateSvFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const el = svPadRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const s = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const v = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / rect.height));
      applyHsv(hsv.h, s, v);
    },
    [applyHsv, hsv.h]
  );

  const updateHueFromPointer = useCallback(
    (clientX: number) => {
      const el = hueBarRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const nextH = Math.round(ratio * 359);
      applyHsv(nextH, hsv.s, hsv.v);
    },
    [applyHsv, hsv.s, hsv.v]
  );

  const updateOpacityFromPointer = useCallback(
    (clientX: number) => {
      const el = opacityBarRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const stepped = Math.round(ratio * 100) / 100;
      const clamped = Math.max(minOpacity, Math.min(maxOpacity, stepped));
      setDraftOpacity(clamped);
      emitCommit(draftHex, clamped);
    },
    [minOpacity, maxOpacity, draftHex, emitCommit]
  );

  const handleSelectColor = (hex: string) => {
    const norm = normalizeHex(hex);
    setDraftHex(norm);
    setHsv(hexToHsv(norm));
    setHexInput(norm.toUpperCase());
    emitCommit(norm);
    if (!hasExtraControls && !showCustomCreator) {
      onClose();
    }
  };

  const handleHexInputChange = (raw: string) => {
    setHexInput(raw.toUpperCase());
    const clean = raw.trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
      const norm = `#${clean.toLowerCase()}`;
      setDraftHex(norm);
      setHsv(hexToHsv(norm));
      emitCommit(norm);
    }
  };

  const handleSaveCustomSwatch = () => {
    const norm = normalizeHex(draftHex);
    const next = [norm, ...customSwatches.filter((c) => c.toLowerCase() !== norm.toLowerCase())].slice(0, 29);
    setCustomSwatches(next);
    saveCustomSwatches(next);
    emitCommit(norm);
    setShowCustomCreator(false);
  };

  const huePureColor = hsvToHex(hsv.h, 1, 1);
  const opacityPct = Math.round(draftOpacity * 100);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          key="style-picker-popover-root"
          className="fixed inset-0 z-[250] select-none font-['Plus_Jakarta_Sans',sans-serif]"
          onPointerDown={(e) => e.stopPropagation()}
        >
          {/* Subtle click-outside backdrop */}
          <div
            onClick={onClose}
            className="fixed inset-0 bg-[#131722]/20 cursor-default"
          />

          {/* Compact Floating Color & Style Popover (Institutional light & Rounded) */}
          <motion.div
            ref={popoverRef}
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.12, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: popoverCoords ? `${popoverCoords.top}px` : '50%',
              left: popoverCoords ? `${popoverCoords.left}px` : '50%',
              ...(popoverCoords?.maxHeight ? { maxHeight: `${popoverCoords.maxHeight}px` } : {}),
              ...(popoverCoords ? {} : { transform: 'translate(-50%, -50%)' }),
            }}
            className="w-[254px] max-w-[calc(100vw-20px)] max-h-[calc(100vh-20px)] overflow-y-auto fintech-popover rounded-xl p-2.5 space-y-2 z-10"
          >
            {/* 1. 10x8 Color Palette Matrix */}
            <div className="space-y-[5px]">
              {TV_PALETTE_ROWS.map((row, rowIdx) => (
                <div key={rowIdx} className="grid grid-cols-10 gap-[5px]">
                  {row.map((hex) => {
                    const isSelected = hex.toLowerCase() === draftHex.toLowerCase();
                    return (
                      <button
                        key={`${rowIdx}-${hex}`}
                        type="button"
                        onClick={() => handleSelectColor(hex)}
                        className={`aspect-square w-full rounded-[4px] transition-transform cursor-pointer ${
                          isSelected
                            ? 'ring-[1.5px] ring-[#131722] dark:ring-[#d4d4d4] ring-offset-[1.5px] ring-offset-[#ffffff] dark:ring-offset-[#1e222d] scale-[1.06] z-10'
                            : hex === '#ffffff'
                              ? 'border border-[#e5e5e5] dark:border-[#363a45] hover:scale-105'
                              : 'border border-black/10 dark:border-[#d4d4d4]/10 hover:scale-105'
                        }`}
                        style={{ backgroundColor: hex }}
                        title={hex.toUpperCase()}
                      />
                    );
                  })}
                </div>
              ))}
            </div>

            {/* 2. Divider + Saved Custom Swatches Grid + '+' Creator Toggle */}
            <div className="pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
              <div className="grid grid-cols-10 gap-[5px]">
                {customSwatches.map((hex, idx) => {
                  const isSelected = hex.toLowerCase() === draftHex.toLowerCase();
                  return (
                    <button
                      key={`custom-${idx}-${hex}`}
                      type="button"
                      onClick={() => handleSelectColor(hex)}
                      className={`aspect-square w-full rounded-[4px] transition-transform cursor-pointer ${
                        isSelected
                          ? 'ring-[1.5px] ring-[#131722] dark:ring-[#d4d4d4] ring-offset-[1.5px] ring-offset-[#ffffff] dark:ring-offset-[#1e222d] scale-[1.06] z-10'
                          : 'border border-[#e5e5e5] dark:border-[#2a2e39] hover:scale-105'
                      }`}
                      style={{ backgroundColor: hex }}
                      title={hex.toUpperCase()}
                    />
                  );
                })}
                <button
                  type="button"
                  onClick={() => setShowCustomCreator((p) => !p)}
                  title="Tambah warna kustom"
                  aria-label="Tambah warna kustom"
                  className={`aspect-square w-full rounded-[4px] border flex items-center justify-center cursor-pointer transition-colors ${
                    showCustomCreator
                      ? BTN_ACTIVE_FINTECH
                      : 'bg-[#f0f0f0] dark:bg-[#2a2e39] border-[#e5e5e5] dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39]'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5 stroke-[1]" />
                </button>
              </div>
            </div>

            {/* Compact Custom Color Creator */}
            {showCustomCreator && (
              <div className="p-2 bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-lg space-y-1.5">
                <div
                  ref={svPadRef}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    draggingSvRef.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    updateSvFromPointer(e.clientX, e.clientY);
                  }}
                  onPointerMove={(e) => {
                    if (!draggingSvRef.current) return;
                    updateSvFromPointer(e.clientX, e.clientY);
                  }}
                  onPointerUp={(e) => {
                    draggingSvRef.current = false;
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                  }}
                  onPointerCancel={() => {
                    draggingSvRef.current = false;
                  }}
                  className="relative w-full h-24 rounded-md border border-[#e5e5e5] dark:border-[#2a2e39] cursor-crosshair touch-none overflow-hidden"
                  style={{
                    backgroundColor: huePureColor,
                    backgroundImage:
                      'linear-gradient(to top, #000000, transparent), linear-gradient(to right, #ffffff, transparent)',
                  }}
                >
                  <div
                    className="absolute w-3 h-3 -ml-[6px] -mt-[6px] rounded-full border-2 border-[#ffffff] ring-1 ring-black/60 pointer-events-none"
                    style={{
                      left: `${hsv.s * 100}%`,
                      top: `${(1 - hsv.v) * 100}%`,
                      backgroundColor: draftHex,
                    }}
                  />
                </div>

                {/* Hue Spectrum Bar */}
                <div
                  ref={hueBarRef}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    draggingHueRef.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    updateHueFromPointer(e.clientX);
                  }}
                  onPointerMove={(e) => {
                    if (!draggingHueRef.current) return;
                    updateHueFromPointer(e.clientX);
                  }}
                  onPointerUp={(e) => {
                    draggingHueRef.current = false;
                    try {
                      e.currentTarget.releasePointerCapture(e.pointerId);
                    } catch {
                      // ignore
                    }
                  }}
                  onPointerCancel={() => {
                    draggingHueRef.current = false;
                  }}
                  className="relative w-full h-3 rounded-full border border-[#e5e5e5] dark:border-[#2a2e39] cursor-ew-resize touch-none"
                  style={{
                    background:
                      'linear-gradient(to right, #ff0000 0%, #ffff00 17%, #00ff00 33%, #00ffff 50%, #0000ff 67%, #ff00ff 83%, #ff0000 100%)',
                  }}
                >
                  <div
                    className="absolute top-1/2 -translate-y-1/2 w-2.5 h-3.5 -ml-[5px] rounded-[4px] fintech-knob border border-[#131722] pointer-events-none"
                    style={{ left: `${(hsv.h / 360) * 100}%` }}
                  />
                </div>

                {/* Hex Input + Save Swatch */}
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-7 h-7 rounded-md border border-[#e5e5e5] dark:border-[#d4d4d4]/15 shrink-0"
                    style={{ backgroundColor: draftHex }}
                  />
                  <input
                    type="text"
                    value={hexInput}
                    maxLength={7}
                    onChange={(e) => handleHexInputChange(e.target.value)}
                    onBlur={() => setHexInput(draftHex.toUpperCase())}
                    aria-label="Kode Hex Warna"
                    className="flex-1 min-w-0 h-7 px-2 rounded-lg bg-[#ffffff] dark:bg-[#131722] border border-[#e5e5e5] dark:border-[#2a2e39] focus:border-[#ea580c] focus:outline-none text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] uppercase"
                  />
                  <button
                    type="button"
                    onClick={handleSaveCustomSwatch}
                    className={`h-7 px-2.5 rounded-lg ${BTN_PRIMARY_FINTECH} text-[10.5px] font-bold uppercase tracking-wide cursor-pointer shrink-0`}
                  >
                    Simpan
                  </button>
                </div>
              </div>
            )}

            {/* 3. Opacity */}
            {showOpacity && (
              <div className="space-y-1 pt-0.5">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                  Opacity
                </span>
                <div className="flex items-center gap-2">
                  <div
                    ref={opacityBarRef}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      draggingOpacityRef.current = true;
                      e.currentTarget.setPointerCapture(e.pointerId);
                      updateOpacityFromPointer(e.clientX);
                    }}
                    onPointerMove={(e) => {
                      if (!draggingOpacityRef.current) return;
                      updateOpacityFromPointer(e.clientX);
                    }}
                    onPointerUp={(e) => {
                      draggingOpacityRef.current = false;
                      try {
                        e.currentTarget.releasePointerCapture(e.pointerId);
                      } catch {
                        // ignore
                      }
                    }}
                    onPointerCancel={() => {
                      draggingOpacityRef.current = false;
                    }}
                    className="relative flex-1 h-2.5 rounded-full border border-[#e5e5e5] dark:border-[#2a2e39] cursor-ew-resize touch-none"
                    style={{
                      backgroundImage: 'repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)',
                      backgroundSize: '6px 6px',
                    }}
                  >
                    <div
                      className="absolute inset-0 rounded-full pointer-events-none"
                      style={{
                        background: `linear-gradient(to right, ${hexToRgba(draftHex, 0)} 0%, ${hexToRgba(draftHex, 1)} 100%)`,
                      }}
                    />
                    <div
                      className="absolute top-1/2 -translate-y-1/2 -ml-[5px] w-2.5 h-3.5 rounded-[4px] fintech-knob border-[1.5px] border-[#131722] pointer-events-none"
                      style={{ left: `${Math.max(0, Math.min(100, opacityPct))}%` }}
                    />
                  </div>
                  <label className="w-[54px] h-7 px-1.5 rounded-lg bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] focus-within:border-[#ea580c] flex items-center justify-end gap-0.5 text-[11px] font-mono-num font-semibold text-[#131722] dark:text-[#e5e5e5] shrink-0 cursor-text">
                    <input
                      type="number"
                      min={Math.round(minOpacity * 100)}
                      max={Math.round(maxOpacity * 100)}
                      value={opacityPct}
                      aria-label="Persentase transparansi"
                      onChange={(e) => {
                        const parsed = parseInt(e.target.value, 10);
                        if (!Number.isFinite(parsed)) return;
                        const minPct = Math.round(minOpacity * 100);
                        const maxPct = Math.round(maxOpacity * 100);
                        const clampedPct = Math.max(minPct, Math.min(maxPct, parsed));
                        const nextOp = clampedPct / 100;
                        setDraftOpacity(nextOp);
                        emitCommit(draftHex, nextOp);
                      }}
                      className="w-7 bg-transparent text-right focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <span>%</span>
                  </label>
                </div>
              </div>
            )}

            {/* 4. Thickness */}
            {showWidth && (
              <div className="space-y-1 pt-0.5">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                  Thickness
                </span>
                <div className="grid grid-cols-4 rounded-lg overflow-hidden border border-[#e5e5e5] dark:border-[#2a2e39] divide-x divide-[#e5e5e5] dark:divide-[#2a2e39]">
                  {THICKNESS_OPTIONS.map((w) => {
                    const active = Math.abs(draftWidth - w) < 0.35;
                    return (
                      <button
                        key={w}
                        type="button"
                        onClick={() => {
                          setDraftWidth(w);
                          emitCommit(draftHex, draftOpacity, w, draftLineStyle);
                        }}
                        title={`${w}px`}
                        aria-label={`Ketebalan ${w}px`}
                        className={`h-7 flex items-center justify-center cursor-pointer transition-colors ${
                          active
                            ? BTN_ACTIVE_FINTECH
                            : 'bg-[#f0f0f0] dark:bg-[#2a2e39] text-[#525252] dark:text-[#e5e5e5] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39]'
                        }`}
                      >
                        <span
                          className="block w-6 rounded-full"
                          style={{
                            height: `${w}px`,
                            backgroundColor: 'currentColor',
                          }}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 5. Line style */}
            {showLineStyle && (
              <div className="space-y-1 pt-0.5">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                  Line style
                </span>
                <div className="grid grid-cols-3 rounded-lg overflow-hidden border border-[#e5e5e5] dark:border-[#2a2e39] divide-x divide-[#e5e5e5] dark:divide-[#2a2e39]">
                  {LINE_STYLE_OPTIONS.map((st) => {
                    const active = draftLineStyle === st;
                    const dash = st === 'DASHED' ? '6 4' : st === 'DOTTED' ? '2 3' : undefined;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => {
                          setDraftLineStyle(st);
                          emitCommit(draftHex, draftOpacity, draftWidth, st);
                        }}
                        title={st === 'SOLID' ? 'Solid' : st === 'DASHED' ? 'Putus-putus' : 'Titik-titik'}
                        aria-label={st}
                        className={`h-7 flex items-center justify-center cursor-pointer transition-colors ${
                          active
                            ? BTN_ACTIVE_FINTECH
                            : 'bg-[#f0f0f0] dark:bg-[#2a2e39] text-[#525252] dark:text-[#e5e5e5] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39]'
                        }`}
                      >
                        <svg viewBox="0 0 42 12" className="w-7 h-3">
                          <line
                            x1="2"
                            y1="6"
                            x2="40"
                            y2="6"
                            stroke="currentColor"
                            strokeWidth="2"
                            strokeLinecap="butt"
                            strokeDasharray={dash}
                          />
                        </svg>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Multi-Color Reset Option (when applicable) */}
            {allowMultiColorReset && onToggleMultiColor && isOneColorActive && (
              <button
                type="button"
                onClick={() => {
                  onToggleMultiColor();
                  onClose();
                }}
                className="w-full h-7 flex items-center justify-center gap-1.5 rounded-lg bg-[#f0f0f0] dark:bg-[#2a2e39] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] border border-[#e5e5e5] dark:border-[#2a2e39] text-[10.5px] font-bold uppercase cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Mode Multi-Warna</span>
              </button>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};

export const ColorPickerButton: React.FC<ColorPickerButtonProps> = ({
  value,
  onChange,
  onCommit,
  opacity = 1,
  onOpacityChange,
  width = 2,
  onWidthChange,
  lineStyle = 'SOLID',
  onLineStyleChange,
  showOpacity = false,
  showWidth = false,
  showLineStyle = false,
  minOpacity = 0,
  maxOpacity = 1,
  variant = 'swatch',
  allowMultiColorReset = false,
  isOneColorActive = true,
  onToggleMultiColor,
  disabled = false,
  fullWidth = false,
  title = 'Pilih warna',
  className,
  modalTitle = 'PENGATURAN WARNA',
  modalSubtitle = 'KUSTOMISASI WARNA & CORAK',
}) => {
  const safeValue = normalizeHex(value);
  const [isOpen, setIsOpen] = useState(false);
  const [anchorRect, setAnchorRect] = useState<AnchorRectLike | null>(null);

  const openModal = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setAnchorRect({
      top: rect.top,
      left: rect.left,
      right: rect.right,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    });
    setIsOpen(true);
  };

  const handleCommit = (payload: StylePickerCommitPayload) => {
    onChange?.(payload.color);
    if (typeof payload.opacity === 'number') onOpacityChange?.(payload.opacity);
    if (typeof payload.width === 'number') onWidthChange?.(payload.width);
    if (payload.lineStyle) onLineStyleChange?.(payload.lineStyle);
    onCommit?.(payload);
  };

  const renderTrigger = () => {
    if (variant === 'line') {
      return (
        <button
          type="button"
          disabled={disabled}
          onClick={openModal}
          title={title}
          aria-label={title}
          className={
            className ||
            `${fullWidth ? 'w-full justify-between px-1.5 sm:px-2.5 gap-1 sm:gap-2.5' : 'px-2.5 gap-2.5'} h-10 min-w-0 overflow-hidden rounded-lg border border-[#e5e5e5] dark:border-[#2a2e39] bg-[#ffffff] dark:bg-[#2a2e39] flex items-center cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed hover:border-[#8a8a8a] dark:hover:border-[#525252]`
          }
        >
          <span
            className="w-6 h-6 rounded-md border border-black/15 dark:border-[#d4d4d4]/15 shrink-0 relative overflow-hidden block"
            style={{
              backgroundImage: 'repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)',
              backgroundSize: '6px 6px',
            }}
          >
            <span
              className="absolute inset-0"
              style={{
                backgroundColor: safeValue,
                opacity: showOpacity ? Math.max(0.08, Math.min(1, opacity)) : 1,
              }}
            />
          </span>
          <InlineLinePreviewSvg
            styleType={lineStyle}
            width={width}
            color={safeValue}
            opacity={showOpacity ? opacity : 1}
            className={fullWidth ? 'flex-1 min-w-[14px] h-3' : 'w-9 h-3'}
          />
          {fullWidth && (
            <span className="text-[11px] font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a] shrink-0 tabular-nums">
              {showWidth ? `${width}px` : safeValue.toUpperCase()}
            </span>
          )}
        </button>
      );
    }

    if (variant === 'fill') {
      return (
        <button
          type="button"
          disabled={disabled}
          onClick={openModal}
          title={title}
          aria-label={title}
          className={
            className ||
            `${
              fullWidth
                ? 'w-full px-1.5 sm:px-2.5 justify-between gap-1.5 sm:gap-2.5'
                : 'w-10 justify-center'
            } h-10 min-w-0 overflow-hidden rounded-lg border border-[#e5e5e5] dark:border-[#2a2e39] bg-[#ffffff] dark:bg-[#2a2e39] flex items-center cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed hover:border-[#8a8a8a] dark:hover:border-[#525252]`
          }
        >
          <span
            className="w-6 h-6 rounded-md border border-black/15 dark:border-[#d4d4d4]/15 shrink-0 relative overflow-hidden block"
            style={{
              backgroundImage: 'repeating-conic-gradient(#e5e5e5 0% 25%, #ffffff 0% 50%)',
              backgroundSize: '6px 6px',
            }}
          >
            <span
              className="absolute inset-0"
              style={{
                backgroundColor: safeValue,
                opacity: Math.max(0.12, Math.min(1, opacity)),
              }}
            />
          </span>
          {fullWidth && (
            <span className="text-[12px] font-mono-num font-medium text-[#131722] dark:text-[#e5e5e5] tabular-nums shrink-0">
              {Math.round(Math.max(0, Math.min(1, opacity)) * 100)}%
            </span>
          )}
        </button>
      );
    }

    if (variant === 'oneColor') {
      return (
        <button
          type="button"
          disabled={disabled}
          onClick={openModal}
          title={title}
          aria-label={title}
          className={
            className ||
            `${
              fullWidth
                ? 'w-full px-1.5 sm:px-2.5 justify-between gap-1.5 sm:gap-2.5'
                : 'w-10 justify-center'
            } h-10 min-w-0 overflow-hidden rounded-lg border border-[#e5e5e5] dark:border-[#2a2e39] bg-[#ffffff] dark:bg-[#2a2e39] flex items-center cursor-pointer transition-colors disabled:opacity-45 hover:border-[#8a8a8a] dark:hover:border-[#525252]`
          }
        >
          <span
            className="w-6 h-6 rounded-md border border-black/15 dark:border-[#d4d4d4]/15 shrink-0 block"
            style={{
              background: isOneColorActive
                ? safeValue
                : 'linear-gradient(180deg, #a3a3a3 0%, #f23645 25%, #ff9800 50%, #4caf50 75%, #ea580c 100%)',
            }}
          />
          {fullWidth && (
            <span className="text-[12px] font-mono-num font-medium text-[#131722] dark:text-[#e5e5e5] truncate">
              {isOneColorActive ? safeValue.toUpperCase() : 'Multi-warna'}
            </span>
          )}
        </button>
      );
    }

    if (fullWidth) {
      return (
        <button
          type="button"
          disabled={disabled}
          onClick={openModal}
          title={title}
          aria-label={title}
          className={
            className ||
            'w-full h-10 min-w-0 overflow-hidden px-1.5 sm:px-2.5 rounded-lg border border-[#e5e5e5] dark:border-[#2a2e39] bg-[#ffffff] dark:bg-[#2a2e39] flex items-center justify-between gap-1.5 sm:gap-2.5 cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed hover:border-[#8a8a8a] dark:hover:border-[#525252]'
          }
        >
          <span
            className="w-6 h-6 rounded-md border border-black/15 dark:border-[#d4d4d4]/15 shrink-0 block"
            style={{ backgroundColor: safeValue }}
          />
          <span className="text-[12px] font-mono-num font-medium text-[#131722] dark:text-[#e5e5e5] truncate">
            {safeValue.toUpperCase()}
          </span>
        </button>
      );
    }

    return (
      <button
        type="button"
        disabled={disabled}
        onClick={openModal}
        title={title}
        aria-label={title}
        className={`inline-block shrink-0 transition-transform active:scale-95 disabled:cursor-not-allowed ${
          className ||
          'w-6 h-6 border border-[#e5e5e5] dark:border-[#2a2e39] cursor-pointer rounded-md disabled:opacity-40'
        }`}
        style={{ backgroundColor: safeValue }}
      />
    );
  };

  return (
    <>
      {renderTrigger()}
      <StylePickerSheet
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        color={safeValue}
        opacity={opacity}
        width={width}
        lineStyle={lineStyle}
        showOpacity={showOpacity}
        showWidth={showWidth}
        showLineStyle={showLineStyle}
        minOpacity={minOpacity}
        maxOpacity={maxOpacity}
        modalTitle={modalTitle}
        modalSubtitle={modalSubtitle}
        allowMultiColorReset={allowMultiColorReset}
        isOneColorActive={isOneColorActive}
        onToggleMultiColor={onToggleMultiColor}
        onCommit={handleCommit}
        anchorRect={anchorRect}
      />
    </>
  );
};
