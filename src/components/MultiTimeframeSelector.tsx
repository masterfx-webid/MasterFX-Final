import React from 'react';
import { Layers, Clock, Check, RotateCcw, Calendar } from 'lucide-react';
import { TIMEFRAMES } from '../constants/symbols';
import { BTN_ACTIVE_FINTECH, BTN_BADGE_FINTECH } from '../utils/buttonStyles';

export interface MultiTimeframeSelectorProps {
  activeTimeframes?: number[];
  selectedTimeframes?: number[];
  onChange: (newTimeframes: number[]) => void;
  currentGranularity?: number;
  title?: string;
  subtitle?: string;
  accentColor?: string; // default '#ff4600'
}

export const ALL_TIMEFRAME_VALUES = [
  60, 180, 300, 900, 1800, // 5 Menit (1m, 3m, 5m, 15m, 30m)
  3600, 14400, 86400, 604800, // 4 Jam, Hari & Minggu (1h, 4h, 1d, 1w)
];

export const PRESET_TIMEFRAMES = {
  auto: [0],
  intraday: [60, 180, 300, 900, 1800],
  swing: [3600, 14400, 86400, 604800],
  all: ALL_TIMEFRAME_VALUES,
};

export const MultiTimeframeSelector: React.FC<MultiTimeframeSelectorProps> = ({
  activeTimeframes,
  onChange,
  currentGranularity = 300,
  title = 'PILIHAN MULTITIMEFRAME (9 INTERVAL + AUTO)',
  subtitle = 'Pilih satu, kombinasi beberapa, atau semua timeframe untuk kalkulasi simultan',
  accentColor: _accentColor = '#ea580c',
  selectedTimeframes,
}) => {
  const effectiveTfs = activeTimeframes ?? selectedTimeframes;
  const currentTfs = effectiveTfs && effectiveTfs.length > 0 ? effectiveTfs : [0];
  const isAutoActive = currentTfs.includes(0);
  const isAllActive = ALL_TIMEFRAME_VALUES.every((v) => currentTfs.includes(v));

  // Determine current chart granularity label
  const currentChartTf = TIMEFRAMES.find((t) => t.value === currentGranularity);
  const chartLabel = currentChartTf ? currentChartTf.label : `${currentGranularity}s`;

  const handleToggleTf = (value: number) => {
    if (value === 0) {
      // Toggle Auto: reset to Auto
      onChange([0]);
      return;
    }

    let next: number[];
    if (currentTfs.includes(value)) {
      next = currentTfs.filter((v) => v !== value);
      if (next.length === 0) {
        next = [0];
      }
    } else {
      next = currentTfs.filter((v) => v !== 0).concat(value);
    }
    onChange(next);
  };

  const handleSelectPreset = (presetKey: keyof typeof PRESET_TIMEFRAMES) => {
    onChange([...PRESET_TIMEFRAMES[presetKey]]);
  };

  const minutesTfs = TIMEFRAMES.filter((t) => t.category === 'minutes');
  const hoursDaysTfs = TIMEFRAMES.filter((t) => t.category === 'hours_days');

  // Count active specific timeframes
  const activeCount = currentTfs.filter((v) => v !== 0).length;

  return (
    <div className="flex flex-col gap-3 font-sans">
      {/* Header & Status Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-[#ded6c5] dark:border-[#302b26] pb-2">
        <div className="flex flex-col text-left">
          <div className="flex items-center gap-2 text-left">
            <Clock className="w-3.5 h-3.5 text-[#ea580c]" />
            <span className="text-[11px] font-bold uppercase tracking-wider text-[#121110] dark:text-[#f5f2eb]">
              {title}
            </span>
          </div>
          {subtitle && (
            <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] mt-0.5 text-left">{subtitle}</span>
          )}
        </div>

        {/* Counter Badge */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isAllActive ? (
            <span className={`px-2 py-0.5 ${BTN_BADGE_FINTECH} text-[10px] font-bold font-mono-num rounded-md`}>
              SEMUA 9 TF RESMI
            </span>
          ) : isAutoActive ? (
            <span className="px-2 py-0.5 fintech-badge text-[#121110] dark:text-[#f5f2eb] text-[10px] font-bold font-mono-num rounded-md">
              AUTO ({chartLabel})
            </span>
          ) : (
            <span className="px-2 py-0.5 fintech-badge-green text-[10px] font-bold font-mono-num rounded-md">
              {activeCount} TF AKTIF
            </span>
          )}
        </div>
      </div>

      {/* Quick Presets Bar */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={() => handleSelectPreset('auto')}
          style={{ borderWidth: '1px' }}
          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold font-mono-num border transition-all cursor-pointer flex items-center gap-1 ${
            isAutoActive && currentTfs.length === 1
              ? BTN_ACTIVE_FINTECH
              : 'fintech-pill-inactive hover:border-[#ea580c]'
          }`}
          title="Gunakan timeframe grafik saat ini saja"
        >
          <RotateCcw className="w-2.5 h-2.5" />
          <span>Auto ({chartLabel})</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectPreset('intraday')}
          style={{ borderWidth: '1px' }}
          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold font-mono-num border transition-all cursor-pointer flex items-center gap-1 ${
            !isAutoActive &&
            PRESET_TIMEFRAMES.intraday.every((v) => currentTfs.includes(v)) &&
            currentTfs.length === PRESET_TIMEFRAMES.intraday.length
              ? BTN_ACTIVE_FINTECH
              : 'fintech-pill-inactive hover:border-[#ea580c]'
          }`}
          title="Pilih 5 timeframe menit: 1m, 3m, 5m, 15m, 30m"
        >
          <Clock className="w-2.5 h-2.5" />
          <span>Intraday (5 TF)</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectPreset('swing')}
          style={{ borderWidth: '1px' }}
          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold font-mono-num border transition-all cursor-pointer flex items-center gap-1 ${
            !isAutoActive &&
            PRESET_TIMEFRAMES.swing.every((v) => currentTfs.includes(v)) &&
            currentTfs.length === PRESET_TIMEFRAMES.swing.length
              ? BTN_ACTIVE_FINTECH
              : 'fintech-pill-inactive hover:border-[#ea580c]'
          }`}
          title="Pilih 4 timeframe makro: 1h, 4h, 1d, 1w"
        >
          <Calendar className="w-2.5 h-2.5" />
          <span>Makro Swing (4 TF)</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectPreset('all')}
          style={{ borderWidth: '1px' }}
          className={`px-2.5 py-1 rounded-lg text-[10px] font-black font-mono-num border transition-all cursor-pointer flex items-center gap-1 ${
            isAllActive
              ? BTN_ACTIVE_FINTECH
              : 'fintech-pill-inactive text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
          }`}
          title="Aktifkan seluruh 9 timeframe resmi"
        >
          <Layers className="w-2.5 h-2.5" />
          <span>Semua (9 TF)</span>
        </button>
      </div>

      {/* Auto Card */}
      <button
        type="button"
        onClick={() => handleToggleTf(0)}
        style={{ borderWidth: '1px' }}
        className={`w-full px-3 py-2 rounded-xl border text-left flex items-center justify-between transition-all cursor-pointer ${
          isAutoActive
            ? BTN_ACTIVE_FINTECH
            : 'fintech-pill-inactive hover:border-[#ea580c]'
        }`}
      >
        <div className="flex items-center gap-2.5">
          <div
            className={`w-4 h-4 rounded-md border flex items-center justify-center ${
              isAutoActive ? BTN_ACTIVE_FINTECH : 'border-[#a69e91]'
            }`}
          >
            {isAutoActive && <Check className="w-3 h-3 stroke-[1]" />}
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase font-mono-num">
                Auto (Timeframe Grafik Aktif: {chartLabel})
              </span>
            </div>
          </div>
        </div>
        <span
          className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded-md ${
            isAutoActive ? BTN_BADGE_FINTECH : 'bg-[#ede7db] dark:bg-[#302b26] text-[#716d66] dark:text-[#a69e91]'
          }`}
        >
          Dynamic
        </span>
      </button>

      {/* Section 1: Menit (Minutes - 5 TF) */}
      <div className="flex flex-col gap-1.5 rounded-xl fintech-subcard p-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Clock className="w-3 h-3 text-[#ea580c]" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#121110] dark:text-[#f5f2eb]">
              Menit • Intraday (5 Timeframe)
            </span>
          </div>
          <span className="text-[9px] text-[#716d66] dark:text-[#a69e91] font-mono-num">1m - 30m</span>
        </div>

        <div className="grid grid-cols-5 gap-1.5">
          {minutesTfs.map((tf) => {
            const isSelected = currentTfs.includes(tf.value);
            return (
              <button
                key={tf.value}
                type="button"
                onClick={() => handleToggleTf(tf.value)}
                style={{ borderWidth: '1px' }}
                className={`flex flex-col items-center justify-center p-2 rounded-lg border transition-all cursor-pointer ${
                  isSelected
                    ? BTN_ACTIVE_FINTECH
                    : 'fintech-pill-inactive hover:border-[#ea580c]'
                }`}
              >
                <div className="flex items-center gap-1">
                  <span className="text-xs font-black font-mono-num">{tf.label}</span>
                  {isSelected && <Check className="w-2.5 h-2.5 stroke-[1]" />}
                </div>
                <span
                  className={`text-[8.5px] font-mono-num ${
                    isSelected ? 'opacity-80' : 'text-[#716d66] dark:text-[#a69e91]'
                  }`}
                >
                  {tf.description}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 2: Jam, Hari & Minggu (Hours, Days & Weeks - 4 TF) */}
      <div className="flex flex-col gap-1.5 rounded-xl fintech-subcard p-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Calendar className="w-3 h-3 text-[#121110] dark:text-[#fb923c]" />
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#121110] dark:text-[#f5f2eb]">
              Jam, Hari & Minggu • Struktur Makro (4 Timeframe)
            </span>
          </div>
          <span className="text-[9px] text-[#716d66] dark:text-[#a69e91] font-mono-num">1h - 1w</span>
        </div>

        <div className="grid grid-cols-4 gap-1.5">
          {hoursDaysTfs.map((tf) => {
            const isSelected = currentTfs.includes(tf.value);
            return (
              <button
                key={tf.value}
                type="button"
                onClick={() => handleToggleTf(tf.value)}
                style={{ borderWidth: '1px' }}
                className={`flex flex-col items-center justify-center p-2 rounded-lg border transition-all cursor-pointer ${
                  isSelected
                    ? BTN_ACTIVE_FINTECH
                    : 'fintech-pill-inactive hover:border-[#ea580c]'
                }`}
              >
                <div className="flex items-center gap-1">
                  <span className="text-xs font-black font-mono-num">{tf.label}</span>
                  {isSelected && <Check className="w-2.5 h-2.5 stroke-[1]" />}
                </div>
                <span
                  className={`text-[8.5px] font-mono-num ${
                    isSelected ? 'opacity-80' : 'text-[#716d66] dark:text-[#a69e91]'
                  }`}
                >
                  {tf.description}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
