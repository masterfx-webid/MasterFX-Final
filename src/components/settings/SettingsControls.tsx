import React from 'react';
import { Check } from 'lucide-react';
import { ColorPickerButton } from '../ColorPickerButton';
import { BTN_ACTIVE_FINTECH } from '../../utils/buttonStyles';

export type IndicatorLineStyle = 'solid' | 'dashed' | 'dotted';

// Default curated institutional palette for ICT/SMC indicators
export const TRADING_COLOR_PRESETS = [
  '#059669', // Bullish Emerald
  '#10b981', // Mint Liquidity
  '#dc2626', // Bearish Crimson
  '#ef4444', // Bright Red
  '#ea580c', // Signal Orange
  '#ea580c', // Warm Amber Orange
  '#8b5cf6', // Violet
  '#d97706', // Killzone Amber
  '#737373', // Warm Slate
  '#131722', // Obsidian Ink
];

/* -------------------------------------------------------------------------- */
/*  1. UNIFIED COLOR ITEM / PICKER                                            */
/* -------------------------------------------------------------------------- */
interface SettingsColorItemProps {
  label: string;
  value: string;
  onChange: (color: string) => void;
  presets?: string[];
  subLabel?: string;
  id?: string;
}

export const SettingsColorItem: React.FC<SettingsColorItemProps> = ({
  label,
  value = '#059669',
  onChange,
  presets = ['#059669', '#10b981', '#dc2626', '#ef4444', '#ea580c', '#ea580c', '#8b5cf6'],
  subLabel,
  id,
}) => {
  return (
    <div id={id} className="p-2.5 rounded-xl fintech-subcard space-y-2 select-none">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="w-3.5 h-3.5 rounded-md inline-block border border-[#ffffff]/60 dark:border-[#d4d4d4]/25 shrink-0"
            style={{ backgroundColor: value }}
          />
          <div>
            <span className="font-sans font-bold text-[#131722] dark:text-[#e5e5e5] text-[11px] block truncate leading-none">
              {label}
            </span>
            {subLabel && (
              <span className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a] font-sans block mt-0.5 leading-none">
                {subLabel}
              </span>
            )}
          </div>
        </div>
        <span className="font-mono-num font-bold text-[10px] text-[#737373] dark:text-[#8a8a8a] uppercase">
          {value}
        </span>
      </div>

      <div className="flex items-center gap-1.5 pt-0.5">
        <ColorPickerButton
          value={value}
          onChange={onChange}
          title={`Pilih warna ${label}`}
          modalTitle={`WARNA ${label.toUpperCase()}`}
          className="w-7 h-7 rounded-lg border border-[#e5e5e5] dark:border-[#2a2e39] hover:border-[#ea580c] cursor-pointer shrink-0"
        />

        {/* Quick Color Swatches */}
        <div className="flex items-center gap-1 flex-1 overflow-x-auto no-scrollbar py-0.5">
          {presets.map((presetColor) => {
            const isSelected = presetColor.toLowerCase() === value.toLowerCase();
            return (
              <button
                key={presetColor}
                type="button"
                onClick={() => onChange(presetColor)}
                className={`flex-1 min-w-[22px] h-6 rounded-md border transition-all cursor-pointer flex items-center justify-center ${
                  isSelected
                    ? 'border-[#131722] dark:border-[#d4d4d4] ring-1 ring-[#131722] dark:ring-[#d4d4d4] scale-105 z-10'
                    : 'border-[#e5e5e5] dark:border-[#2a2e39] hover:border-[#737373] hover:scale-105'
                }`}
                style={{ backgroundColor: presetColor }}
                title={presetColor}
              >
                {isSelected && <Check className="w-3 h-3 text-[#ffffff]" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  2. UNIFIED LINE STYLE SELECTOR                                            */
/* -------------------------------------------------------------------------- */
interface SettingsLineStyleProps {
  label?: string;
  value: IndicatorLineStyle;
  onChange: (style: IndicatorLineStyle) => void;
  id?: string;
}

export const SettingsLineStyle: React.FC<SettingsLineStyleProps> = ({
  label = 'Tipe Garis',
  value = 'solid',
  onChange,
  id,
}) => {
  const styles: { id: IndicatorLineStyle; label: string; preview: string }[] = [
    { id: 'solid', label: 'Solid', preview: 'border-t border-solid' },
    { id: 'dashed', label: 'Dashed', preview: 'border-t border-dashed' },
    { id: 'dotted', label: 'Dotted', preview: 'border-t border-dotted' },
  ];

  return (
    <div id={id} className="p-2.5 rounded-xl fintech-subcard space-y-1.5 select-none">
      <div className="flex items-center justify-between">
        <span className="font-sans font-bold text-[#131722] dark:text-[#e5e5e5] text-[11px]">{label}</span>
        <span className="font-mono-num font-black text-[#ea580c] uppercase text-[10px]">
          {value}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5">
        {styles.map((item) => {
          const isActive = value === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChange(item.id)}
              className={`py-1.5 px-1.5 rounded-lg border flex flex-col items-center justify-center gap-1 cursor-pointer transition-all ${
                isActive
                  ? `${BTN_ACTIVE_FINTECH} font-bold`
                  : 'fintech-pill-inactive'
              }`}
            >
              <div
                className={`w-full h-0 ${item.preview} ${
                  isActive ? 'border-[#ffffff]' : 'border-[#737373] dark:border-[#8a8a8a]'
                }`}
              />
              <span className="text-[10px] font-sans">{item.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  3. UNIFIED LINE WIDTH SELECTOR                                            */
/* -------------------------------------------------------------------------- */
interface SettingsLineWidthProps {
  label?: string;
  value: number;
  onChange: (width: number) => void;
  options?: number[];
  id?: string;
}

export const SettingsLineWidth: React.FC<SettingsLineWidthProps> = ({
  label = 'Tebal Garis',
  value = 0.5,
  onChange,
  options = [0.5, 1, 1.5, 2, 3],
  id,
}) => {
  const safeOptions = Array.isArray(options) && options.length > 0 ? options : [0.5, 1, 1.5, 2, 3];
  return (
    <div id={id} className="p-2.5 rounded-xl fintech-subcard space-y-1.5 select-none">
      <div className="flex items-center justify-between">
        <span className="font-sans font-bold text-[#131722] dark:text-[#e5e5e5] text-[11px]">{label}</span>
        <span className="font-mono-num font-black text-[#ea580c] text-[10px]">{value}px</span>
      </div>
      <div
        className="grid gap-1.5 font-mono-num"
        style={{ gridTemplateColumns: `repeat(${safeOptions.length}, minmax(0, 1fr))` }}
      >
        {safeOptions.map((w) => {
          const isActive = value === w;
          return (
            <button
              key={w}
              type="button"
              onClick={() => onChange(w)}
              className={`py-1.5 rounded-lg text-[11px] border font-bold cursor-pointer transition-all text-center ${
                isActive
                  ? BTN_ACTIVE_FINTECH
                  : 'fintech-pill-inactive text-[#131722] dark:text-[#e5e5e5]'
              }`}
            >
              {w}
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  4. UNIFIED TEXT SIZE SELECTOR                                             */
/* -------------------------------------------------------------------------- */
interface SettingsTextSizeProps {
  label?: string;
  value: number;
  onChange: (size: number) => void;
  options?: number[];
  id?: string;
}

export const SettingsTextSize: React.FC<SettingsTextSizeProps> = ({
  label = 'Ukuran Teks',
  value = 9,
  onChange,
  options = [8, 9, 10, 11, 12],
  id,
}) => {
  const safeOptions = Array.isArray(options) && options.length > 0 ? options : [8, 9, 10, 11, 12];
  return (
    <div id={id} className="p-2.5 rounded-xl fintech-subcard space-y-1.5 select-none">
      <div className="flex items-center justify-between">
        <span className="font-sans font-bold text-[#131722] dark:text-[#e5e5e5] text-[11px]">{label}</span>
        <span className="font-mono-num font-black text-[#ea580c] text-[10px]">{value}px</span>
      </div>
      <div
        className="grid gap-1.5 font-mono-num"
        style={{ gridTemplateColumns: `repeat(${safeOptions.length}, minmax(0, 1fr))` }}
      >
        {safeOptions.map((sz) => {
          const isActive = value === sz;
          return (
            <button
              key={sz}
              type="button"
              onClick={() => onChange(sz)}
              className={`py-1.5 rounded-lg text-[11px] border font-bold cursor-pointer transition-all text-center ${
                isActive
                  ? BTN_ACTIVE_FINTECH
                  : 'fintech-pill-inactive text-[#131722] dark:text-[#e5e5e5]'
              }`}
            >
              {sz}
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  5. UNIFIED TOGGLE SWITCH CARD                                             */
/* -------------------------------------------------------------------------- */
interface SettingsToggleProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  subLabel?: string;
  activeLabel?: string;
  inactiveLabel?: string;
  id?: string;
}

export const SettingsToggle: React.FC<SettingsToggleProps> = ({
  label,
  checked,
  onChange,
  subLabel,
  activeLabel = 'AKTIF',
  inactiveLabel = 'OFF',
  id,
}) => {
  return (
    <button
      id={id}
      type="button"
      onClick={() => onChange(!checked)}
      className={`p-2.5 rounded-xl border flex items-center justify-between cursor-pointer transition-all select-none text-left w-full fintech-subcard ${
        checked
          ? 'text-[#131722] dark:text-[#e5e5e5]'
          : 'hover:border-[#a3a3a3] dark:hover:border-[#404040] text-[#737373] dark:text-[#8a8a8a]'
      }`}
    >
      <div className="min-w-0 pr-2">
        <span className={`font-sans font-bold text-xs block ${checked ? 'text-[#131722] dark:text-[#e5e5e5]' : 'text-[#525252] dark:text-[#e5e5e5]'}`}>
          {label}
        </span>
        {subLabel && (
          <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] block mt-0.5 truncate">{subLabel}</span>
        )}
      </div>

      <span
        className={`text-[10px] font-black uppercase px-2.5 py-1 rounded-md font-mono-num shrink-0 transition-colors bg-[#e5e5e5] dark:bg-[#2a2e39] ${
          checked ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#525252] dark:text-[#e5e5e5]'
        }`}
      >
        {checked ? activeLabel : inactiveLabel}
      </span>
    </button>
  );
};

/* -------------------------------------------------------------------------- */
/*  6. UNIFIED SEGMENTED VALUE SELECTOR                                       */
/* -------------------------------------------------------------------------- */
interface SettingsSegmentedOption<T> {
  value: T;
  label: string;
  subLabel?: string;
}

interface SettingsSegmentedPickerProps<T> {
  label?: string;
  value: T;
  options: (SettingsSegmentedOption<T> | T)[];
  onChange: (value: T) => void;
  unit?: string;
  id?: string;
}

export function SettingsSegmentedPicker<T extends string | number>({
  label,
  value,
  options = [],
  onChange,
  unit = '',
  id,
}: SettingsSegmentedPickerProps<T>) {
  const safeOptions = Array.isArray(options) ? options : [];
  return (
    <div id={id} className="p-2.5 rounded-xl fintech-subcard space-y-1.5 select-none">
      {label && (
        <div className="flex items-center justify-between">
          <span className="font-sans font-bold text-[#131722] dark:text-[#e5e5e5] text-[11px]">{label}</span>
          <span className="font-mono-num font-black text-[#ea580c] text-[10px]">
            {String(value)}
            {unit}
          </span>
        </div>
      )}
      <div
        className="grid gap-1.5 font-mono-num text-xs"
        style={{ gridTemplateColumns: `repeat(${safeOptions.length || 1}, minmax(0, 1fr))` }}
      >
        {safeOptions.map((opt) => {
          const optVal = typeof opt === 'object' && opt !== null ? (opt as SettingsSegmentedOption<T>).value : opt;
          const optLabel = typeof opt === 'object' && opt !== null ? (opt as SettingsSegmentedOption<T>).label : `${opt}${unit}`;
          const isActive = value === optVal;

          return (
            <button
              key={String(optVal)}
              type="button"
              onClick={() => onChange(optVal as T)}
              className={`py-1.5 rounded-lg text-[11px] border font-bold cursor-pointer transition-all text-center truncate ${
                isActive
                  ? BTN_ACTIVE_FINTECH
                  : 'fintech-pill-inactive text-[#131722] dark:text-[#e5e5e5]'
              }`}
            >
              {optLabel}
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  7. UNIFIED SETTINGS SECTION CONTAINER                                     */
/* -------------------------------------------------------------------------- */
interface SettingsSectionProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  rightElement?: React.ReactNode;
  children: React.ReactNode;
  id?: string;
}

export const SettingsSection: React.FC<SettingsSectionProps> = ({
  icon,
  title,
  description,
  rightElement,
  children,
  id,
}) => {
  return (
    <div id={id} className="p-3.5 sm:p-4 rounded-2xl fintech-card space-y-3 select-none">
      <div className="flex items-center justify-between border-b border-black/8 dark:border-[#d4d4d4]/10 pb-2.5">
        <div className="flex items-center gap-2 font-sans font-bold text-xs uppercase text-[#131722] dark:text-[#e5e5e5]">
          {icon && <span className="text-[#ea580c]">{icon}</span>}
          <div>
            <span className="block">{title}</span>
            {description && (
              <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] font-normal normal-case block">
                {description}
              </span>
            )}
          </div>
        </div>
        {rightElement && <div>{rightElement}</div>}
      </div>

      <div className="space-y-2.5">{children}</div>
    </div>
  );
};

export interface NumberStepperProps {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (val: number) => void;
  className?: string;
  unit?: string;
  disabled?: boolean;
}

export const NumberStepper: React.FC<NumberStepperProps> = ({
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  className = '',
  unit = '',
  disabled = false,
}) => {
  const stepDecimals = React.useMemo(() => {
    const s = String(step);
    const dot = s.indexOf('.');
    return dot === -1 ? 0 : s.length - dot - 1;
  }, [step]);

  const roundPrecision = Math.max(stepDecimals, 4);

  const formatNum = React.useCallback(
    (num: number): string => {
      if (!Number.isFinite(num)) return String(min ?? 0);
      return String(Number(num.toFixed(roundPrecision)));
    },
    [min, roundPrecision],
  );

  const clampAndRound = React.useCallback(
    (num: number): number => {
      let clamped = num;
      if (min !== undefined && clamped < min) clamped = min;
      if (max !== undefined && clamped > max) clamped = max;
      return Number(clamped.toFixed(roundPrecision));
    },
    [min, max, roundPrecision],
  );

  const [isFocused, setIsFocused] = React.useState(false);
  const [draftText, setDraftText] = React.useState<string>(() => formatNum(value));

  React.useEffect(() => {
    if (!isFocused) {
      setDraftText(formatNum(value));
    }
  }, [value, isFocused, formatNum]);

  const handleDecrement = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    const base = Number.isFinite(value) ? value : (min ?? 0);
    const next = clampAndRound(base - step);
    if (min !== undefined && base <= min) return;
    setDraftText(formatNum(next));
    onChange(next);
  };

  const handleIncrement = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    const base = Number.isFinite(value) ? value : (min ?? 0);
    const next = clampAndRound(base + step);
    if (max !== undefined && base >= max) return;
    setDraftText(formatNum(next));
    onChange(next);
  };

  const commitDraft = React.useCallback(
    (rawText: string) => {
      const normalized = rawText.replace(/,/g, '.').trim();
      const parsed = parseFloat(normalized);
      if (!Number.isFinite(parsed)) {
        setDraftText(formatNum(value));
        return;
      }
      const next = clampAndRound(parsed);
      setDraftText(formatNum(next));
      if (next !== value) {
        onChange(next);
      }
    },
    [clampAndRound, formatNum, onChange, value],
  );

  const allowNegative = min !== undefined && min < 0;

  return (
    <div
      className={`inline-flex items-stretch h-8 rounded-lg overflow-hidden border border-[#e5e5e5] dark:border-[#363a45] bg-[#ffffff] dark:bg-[#1e222d] select-none ${
        disabled ? 'opacity-40 pointer-events-none' : ''
      } ${className}`}
    >
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleDecrement}
        disabled={disabled || (min !== undefined && value <= min)}
        className="w-8 shrink-0 flex items-center justify-center bg-[#f0f0f0] dark:bg-[#2a2e39] hover:bg-[#e5e5e5] dark:hover:bg-[#2a2e39] active:bg-[#e5e5e5] disabled:opacity-30 disabled:pointer-events-none text-[#131722] dark:text-[#e5e5e5] font-black text-sm border-r border-[#e5e5e5] dark:border-[#363a45] transition-colors cursor-pointer"
        title="Kurangi nilai"
      >
        −
      </button>
      <div className="flex-1 min-w-[2.75rem] flex items-center justify-center bg-[#ffffff] dark:bg-[#1e222d] px-1.5">
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          data-form-type="other"
          data-lpignore="true"
          value={draftText}
          disabled={disabled}
          onFocus={() => {
            setIsFocused(true);
            setDraftText(formatNum(value));
          }}
          onChange={(e) => {
            const rawInput = e.target.value;
            const normalized = rawInput.replace(/,/g, '.');
            const validPattern = allowNegative ? /^-?\d*\.?\d*$/ : /^\d*\.?\d*$/;
            if (!validPattern.test(normalized)) return;

            setDraftText(rawInput);

            if (
              normalized === '' ||
              normalized === '-' ||
              normalized === '.' ||
              normalized === '-.' ||
              normalized.endsWith('.')
            ) {
              return;
            }

            const parsed = parseFloat(normalized);
            if (!Number.isFinite(parsed)) return;
            if (min !== undefined && parsed < min) return;
            if (max !== undefined && parsed > max) return;

            const rounded = Number(parsed.toFixed(roundPrecision));
            if (rounded !== value) {
              onChange(rounded);
            }
          }}
          onBlur={() => {
            setIsFocused(false);
            commitDraft(draftText);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              setDraftText(formatNum(value));
              setIsFocused(false);
              e.currentTarget.blur();
            }
          }}
          className="w-full h-full text-center font-mono-num font-bold text-xs text-[#131722] dark:text-[#e5e5e5] bg-transparent focus:outline-none select-text"
        />
        {unit && (
          <span className="shrink-0 text-[10px] text-[#737373] dark:text-[#8a8a8a] font-mono-num ml-0.5 select-none">
            {unit}
          </span>
        )}
      </div>
      <button
        type="button"
        onMouseDown={(e) => e.preventDefault()}
        onClick={handleIncrement}
        disabled={disabled || (max !== undefined && value >= max)}
        className="w-8 h-8 shrink-0 flex items-center justify-center bg-[#f0f0f0] dark:bg-[#2a2e39] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] active:bg-[#e5e5e5] disabled:opacity-30 disabled:pointer-events-none text-[#131722] dark:text-[#e5e5e5] font-black text-sm border-l border-[#e5e5e5] dark:border-[#2a2e39] transition-colors cursor-pointer"
        title="Tambah nilai"
      >
        +
      </button>
    </div>
  );
};
