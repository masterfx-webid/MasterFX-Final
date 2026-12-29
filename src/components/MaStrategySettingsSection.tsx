import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Crosshair,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import {
  AutoSignalMaConfig,
  AutoSignalMaLineConfig,
  AutoSignalMaRuleConfig,
  AutoSignalMaRuleOperator,
  AutoSignalMaTriggerMode,
  MovingAverageSource,
  MovingAverageType,
} from '../types';
import {
  formatMaLineLabel,
  formatSignalTimeframeLabel,
  getMaLineTimeframes,
} from '../services/autoSignalEngine';
import { MOVING_AVERAGE_TYPES } from '../services/movingAverageEngine';
import { NumberStepper } from './settings/SettingsControls';

interface TimeframeOption {
  value: number;
  label: string;
}

interface MaStrategySettingsSectionProps {
  config: AutoSignalMaConfig;
  timeframeOptions: TimeframeOption[];
  activeBtnClass: string;
  timeframeSummary: string;
  onUpdate: (partial: Partial<AutoSignalMaConfig>) => void;
  sectionHeader: React.ReactNode;
  mirrorSwitchNode: React.ReactNode;
  renderFieldLabel: (label: string, description: string) => React.ReactNode;
}

type ActiveMaPickerState =
  | { kind: 'type'; lineId: string }
  | { kind: 'source'; lineId: string }
  | { kind: 'ruleLine'; side: 'buy' | 'sell'; ruleId: string; position: 'left' | 'right' }
  | { kind: 'triggerLine' }
  | null;

const MA_SOURCE_OPTIONS: Array<{ value: MovingAverageSource; label: string; desc: string }> = [
  { value: 'close', label: 'Close', desc: 'Harga penutupan' },
  { value: 'open', label: 'Open', desc: 'Harga pembukaan' },
  { value: 'high', label: 'High', desc: 'Harga tertinggi' },
  { value: 'low', label: 'Low', desc: 'Harga terendah' },
  { value: 'hl2', label: 'HL2', desc: '(High + Low) / 2' },
  { value: 'hlc3', label: 'HLC3', desc: '(High + Low + Close) / 3' },
  { value: 'ohlc4', label: 'OHLC4', desc: '(Open + High + Low + Close) / 4' },
];

const TRIGGER_MODE_OPTIONS: Array<{ value: AutoSignalMaTriggerMode; label: string }> = [
  { value: 'candle_cross', label: 'Candle Cross' },
  { value: 'ma_cross', label: 'Cross MA' },
  { value: 'both', label: 'Keduanya' },
];

function formatCompactMaName(line: Pick<AutoSignalMaLineConfig, 'type' | 'period'>): string {
  return `${line.type} ${line.period}`;
}

function formatLineTfTag(line: AutoSignalMaLineConfig): string {
  const tfs = getMaLineTimeframes(line);
  if (tfs.length === 0) return 'Semua TF';
  if (tfs.length <= 2) return tfs.map((t) => formatSignalTimeframeLabel(t)).join(', ');
  return `${formatSignalTimeframeLabel(tfs[0])} +${tfs.length - 1}`;
}

export const MaStrategySettingsSection: React.FC<MaStrategySettingsSectionProps> = ({
  config: m,
  timeframeOptions,
  activeBtnClass,
  timeframeSummary,
  onUpdate,
  sectionHeader,
  mirrorSwitchNode,
  renderFieldLabel,
}) => {
  const [picker, setPicker] = useState<ActiveMaPickerState>(null);
  const lines = m.maLines;

  useEffect(() => {
    if (!picker) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPicker(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [picker]);

  const lineById = useMemo(() => {
    const map = new Map<string, AutoSignalMaLineConfig>();
    for (const l of lines) map.set(l.id, l);
    return map;
  }, [lines]);

  const updateLine = (lineId: string, patch: Partial<AutoSignalMaLineConfig>) => {
    onUpdate({
      maLines: lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)),
    });
  };

  const toggleLineTimeframe = (lineId: string, tfSec: number) => {
    const target = lineById.get(lineId);
    if (!target) return;
    const current = getMaLineTimeframes(target);
    const nextTfs = current.includes(tfSec)
      ? current.filter((v) => v !== tfSec)
      : [...current, tfSec].sort((a, b) => a - b);
    updateLine(lineId, {
      timeframes: nextTfs,
      timeframeSec: nextTfs.length === 1 ? nextTfs[0] : null,
    });
  };

  const addLine = () => {
    const last = lines[lines.length - 1];
    const nextPeriod = last ? Math.min(500, Math.max(5, Math.round(last.period * 1.6))) : 21;
    let seq = lines.length + 1;
    let nextId = `ma_${seq}`;
    while (lines.some((l) => l.id === nextId)) {
      seq += 1;
      nextId = `ma_${seq}`;
    }
    const inheritedTfs = last ? getMaLineTimeframes(last) : [900];
    const newLine: AutoSignalMaLineConfig = {
      id: nextId,
      type: last?.type || 'EMA',
      period: nextPeriod,
      source: last?.source || 'close',
      timeframes: [...inheritedTfs],
      timeframeSec: inheritedTfs.length === 1 ? inheritedTfs[0] : null,
    };
    onUpdate({ maLines: [...lines, newLine] });
  };

  const removeLine = (lineId: string) => {
    if (lines.length <= 2) return;
    const nextLines = lines.filter((l) => l.id !== lineId);
    const nextBuy = m.maBuyRules.filter((r) => r.leftLineId !== lineId && r.rightLineId !== lineId);
    const nextSell = m.maSellRules.filter(
      (r) => r.leftLineId !== lineId && r.rightLineId !== lineId
    );
    const nextTrig = m.maTriggerLineId === lineId ? nextLines[0]?.id ?? null : m.maTriggerLineId;
    onUpdate({
      maLines: nextLines,
      maBuyRules: nextBuy,
      maSellRules: nextSell,
      maTriggerLineId: nextTrig,
    });
  };

  const applyChainPreset = (operator: AutoSignalMaRuleOperator) => {
    if (lines.length < 2) return;
    const sorted = [...lines].sort((a, b) => a.period - b.period);
    const chained: AutoSignalMaRuleConfig[] = [];
    for (let idx = 0; idx < sorted.length - 1; idx++) {
      chained.push({
        id: `preset_${Date.now()}_${idx}`,
        leftLineId: sorted[idx].id,
        operator,
        rightLineId: sorted[idx + 1].id,
      });
    }
    onUpdate({ maBuyRules: chained });
  };

  const updateRule = (
    side: 'buy' | 'sell',
    ruleId: string,
    patch: Partial<AutoSignalMaRuleConfig>
  ) => {
    const list = side === 'buy' ? m.maBuyRules : m.maSellRules;
    const nextList = list.map((r) => (r.id === ruleId ? { ...r, ...patch } : r));
    if (side === 'buy') onUpdate({ maBuyRules: nextList });
    else onUpdate({ maSellRules: nextList });
  };

  const addRule = (side: 'buy' | 'sell') => {
    if (lines.length < 2) return;
    const list = side === 'buy' ? m.maBuyRules : m.maSellRules;
    const newRule: AutoSignalMaRuleConfig = {
      id: `rule_${side}_${Date.now()}_${list.length}`,
      leftLineId: lines[0].id,
      operator: side === 'buy' ? 'below' : 'above',
      rightLineId: lines[Math.min(1, lines.length - 1)].id,
    };
    if (side === 'buy') onUpdate({ maBuyRules: [...list, newRule] });
    else onUpdate({ maSellRules: [...list, newRule] });
  };

  const removeRule = (side: 'buy' | 'sell', ruleId: string) => {
    const list = side === 'buy' ? m.maBuyRules : m.maSellRules;
    const nextList = list.filter((r) => r.id !== ruleId);
    if (side === 'buy') onUpdate({ maBuyRules: nextList });
    else onUpdate({ maSellRules: nextList });
  };

  const renderRuleEditor = (side: 'buy' | 'sell', rules: AutoSignalMaRuleConfig[]) => (
    <div className="flex flex-col gap-2">
      {rules.length === 0 ? (
        <div className="fintech-subcard rounded-xl px-3 py-2.5 text-center text-[11px] font-sans text-[#737373] dark:text-[#8a8a8a]">
          Belum ada aturan {side.toUpperCase()}. Tambahkan minimal 1 aturan.
        </div>
      ) : (
        rules.map((rule) => {
          const leftLine = lineById.get(rule.leftLineId);
          const rightLine = lineById.get(rule.rightLineId);
          const isAbove = rule.operator === 'above';
          return (
            <div
              key={rule.id}
              className="fintech-subcard rounded-xl p-2.5 flex flex-col gap-2 min-w-0"
            >
              {/* Row 1: Two symmetric MA pickers + Delete */}
              <div className="grid grid-cols-[1fr_1fr_36px] gap-1.5 items-center min-w-0">
                <button
                  type="button"
                  onClick={() =>
                    setPicker({ kind: 'ruleLine', side, ruleId: rule.id, position: 'left' })
                  }
                  className="h-9 px-2.5 rounded-lg bg-white dark:bg-[#1a1d24] border border-[#e5e5e5] dark:border-[#2a2e39] flex items-center justify-between gap-1 text-[11.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c] cursor-pointer min-w-0 transition-colors"
                >
                  <span className="truncate">
                    {leftLine ? formatCompactMaName(leftLine) : rule.leftLineId}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#737373] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setPicker({ kind: 'ruleLine', side, ruleId: rule.id, position: 'right' })
                  }
                  className="h-9 px-2.5 rounded-lg bg-white dark:bg-[#1a1d24] border border-[#e5e5e5] dark:border-[#2a2e39] flex items-center justify-between gap-1 text-[11.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c] cursor-pointer min-w-0 transition-colors"
                >
                  <span className="truncate">
                    {rightLine ? formatCompactMaName(rightLine) : rule.rightLineId}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-[#737373] shrink-0" />
                </button>

                <button
                  type="button"
                  aria-label="Hapus aturan"
                  onClick={() => removeRule(side, rule.id)}
                  className="h-9 w-9 rounded-lg border border-[#e5e5e5] dark:border-[#2a2e39] bg-white dark:bg-[#1a1d24] flex items-center justify-center text-[#737373] hover:text-[#e11d48] hover:border-[#e11d48]/50 shrink-0 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Row 2: Full-width one-tap operator flip pill */}
              <button
                type="button"
                onClick={() =>
                  updateRule(side, rule.id, { operator: isAbove ? 'below' : 'above' })
                }
                className={`h-8 w-full px-3 rounded-lg border flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-extrabold cursor-pointer active:scale-[0.99] transition-all ${
                  isAbove
                    ? 'bg-[#059669]/10 border-[#059669]/35 text-[#059669] dark:text-[#34d399]'
                    : 'bg-[#e11d48]/10 border-[#e11d48]/35 text-[#e11d48] dark:text-[#fb7185]'
                }`}
              >
                {isAbove ? (
                  <ArrowUp className="w-3.5 h-3.5 shrink-0" />
                ) : (
                  <ArrowDown className="w-3.5 h-3.5 shrink-0" />
                )}
                <span className="truncate">
                  {leftLine ? formatCompactMaName(leftLine) : rule.leftLineId}{' '}
                  {isAbove ? 'DI ATAS' : 'DI BAWAH'}{' '}
                  {rightLine ? formatCompactMaName(rightLine) : rule.rightLineId}
                </span>
              </button>
            </div>
          );
        })
      )}

      <button
        type="button"
        onClick={() => addRule(side)}
        disabled={lines.length < 2}
        className="h-9 w-full px-3 rounded-xl border border-dashed border-[#d4d4d4] dark:border-[#3a3f4b] flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-bold text-[#525252] dark:text-[#a3a3a3] hover:border-[#ea580c] hover:text-[#ea580c] disabled:opacity-40 cursor-pointer transition-colors"
      >
        <Plus className="w-3.5 h-3.5 shrink-0" />
        Tambah Aturan {side.toUpperCase()}
      </button>
    </div>
  );

  const activeTriggerLine =
    (m.maTriggerLineId ? lineById.get(m.maTriggerLineId) : undefined) || lines[0];

  const renderPickerSheet = () => {
    if (typeof document === 'undefined') return null;

    let title = '';
    let icon: React.ReactNode = null;
    let content: React.ReactNode = null;

    if (picker) {
      if (picker.kind === 'type') {
        const target = lineById.get(picker.lineId);
        icon = <Activity className="w-[17px] h-[17px] text-[#ea580c] shrink-0" />;
        title = `Jenis MA${target ? ` · #${lines.findIndex((l) => l.id === target.id) + 1}` : ''}`;
        content = (
          <div className="grid grid-cols-3 gap-2">
            {MOVING_AVERAGE_TYPES.map((mt) => {
              const selected = target?.type === mt.type;
              return (
                <button
                  key={mt.type}
                  type="button"
                  onClick={() => {
                    updateLine(picker.lineId, { type: mt.type as MovingAverageType });
                    setPicker(null);
                  }}
                  style={{ borderWidth: '1px', borderStyle: 'solid' }}
                  className={`group relative h-12 px-2 rounded-xl border text-[12px] font-mono-num flex items-center justify-center gap-1 cursor-pointer active:scale-95 transition-all select-none outline-none ${
                    selected
                      ? `${activeBtnClass} font-extrabold`
                      : 'fintech-subcard text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/40'
                  }`}
                >
                  {selected && (
                    <span className="absolute top-1 right-1.5 text-white pointer-events-none">
                      <Check className="w-3 h-3 stroke-[2]" />
                    </span>
                  )}
                  <span className={`truncate ${selected ? 'text-white' : 'group-hover:text-[#ea580c]'}`}>
                    {mt.type}
                  </span>
                </button>
              );
            })}
          </div>
        );
      } else if (picker.kind === 'source') {
        const target = lineById.get(picker.lineId);
        icon = <SlidersHorizontal className="w-[17px] h-[17px] text-[#ea580c] shrink-0" />;
        title = 'Sumber Harga';
        content = (
          <div className="grid grid-cols-2 gap-2">
            {MA_SOURCE_OPTIONS.map((src) => {
              const selected = target?.source === src.value;
              return (
                <button
                  key={src.value}
                  type="button"
                  onClick={() => {
                    updateLine(picker.lineId, { source: src.value });
                    setPicker(null);
                  }}
                  style={{ borderWidth: '1px', borderStyle: 'solid' }}
                  className={`group relative px-3.5 py-3 rounded-xl border text-left flex flex-col gap-0.5 cursor-pointer active:scale-95 transition-all select-none outline-none ${
                    selected
                      ? `${activeBtnClass}`
                      : 'fintech-subcard text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/40'
                  }`}
                >
                  {selected && (
                    <span className="absolute top-2 right-2.5 text-white pointer-events-none">
                      <Check className="w-3.5 h-3.5 stroke-[2]" />
                    </span>
                  )}
                  <span
                    className={`text-[13px] font-mono-num font-black leading-tight ${
                      selected ? 'text-white' : 'group-hover:text-[#ea580c]'
                    }`}
                  >
                    {src.label}
                  </span>
                  <span
                    className={`text-[10.5px] font-medium truncate max-w-full ${
                      selected ? 'text-white/90 font-semibold' : 'text-[#737373] dark:text-[#8a8a8a]'
                    }`}
                  >
                    {src.desc}
                  </span>
                </button>
              );
            })}
          </div>
        );
      } else if (picker.kind === 'ruleLine' || picker.kind === 'triggerLine') {
        const isTrigger = picker.kind === 'triggerLine';
        let currentSelectedId = '';
        if (isTrigger) {
          currentSelectedId = activeTriggerLine?.id || '';
        } else {
          const list = picker.side === 'buy' ? m.maBuyRules : m.maSellRules;
          const rule = list.find((r) => r.id === picker.ruleId);
          currentSelectedId = rule
            ? picker.position === 'left'
              ? rule.leftLineId
              : rule.rightLineId
            : '';
        }

        icon = <Crosshair className="w-[17px] h-[17px] text-[#ea580c] shrink-0" />;
        title = isTrigger
          ? 'Garis Acuan Cross Candle'
          : picker.position === 'left'
            ? 'Pilih Garis Pertama'
            : 'Pilih Garis Kedua';

        content = (
          <div className="flex flex-col gap-2">
            {lines.map((l, idx) => {
              const selected = l.id === currentSelectedId;
              return (
                <button
                  key={l.id}
                  type="button"
                  onClick={() => {
                    if (isTrigger) {
                      onUpdate({ maTriggerLineId: l.id });
                    } else {
                      updateRule(
                        picker.side,
                        picker.ruleId,
                        picker.position === 'left'
                          ? { leftLineId: l.id }
                          : { rightLineId: l.id }
                      );
                    }
                    setPicker(null);
                  }}
                  style={{ borderWidth: '1px', borderStyle: 'solid' }}
                  className={`group w-full px-3.5 py-3 rounded-xl border flex items-center justify-between gap-2 cursor-pointer active:scale-[0.98] transition-all select-none outline-none ${
                    selected
                      ? `${activeBtnClass}`
                      : 'fintech-subcard text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/40'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`text-[11px] font-mono-num font-extrabold shrink-0 ${
                        selected ? 'text-white/90' : 'text-[#ea580c] dark:text-[#fb923c]'
                      }`}
                    >
                      #{idx + 1}
                    </span>
                    <div className="flex flex-col items-start min-w-0">
                      <span
                        className={`text-[13.5px] font-mono-num font-black leading-tight truncate ${
                          selected ? 'text-white' : 'group-hover:text-[#ea580c]'
                        }`}
                      >
                        {formatCompactMaName(l)}
                      </span>
                      <span
                        className={`text-[10.5px] font-medium truncate mt-0.5 ${
                          selected ? 'text-white/85' : 'text-[#737373] dark:text-[#8a8a8a]'
                        }`}
                      >
                        {formatLineTfTag(l)} · {l.source.toUpperCase()}
                      </span>
                    </div>
                  </div>
                  {selected && <Check className="w-4 h-4 text-white shrink-0 stroke-[2]" />}
                </button>
              );
            })}
          </div>
        );
      }
    }

    return createPortal(
      <AnimatePresence>
        {picker && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={title}
            className="fixed inset-0 z-[140] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
          >
            {/* Backdrop Overlay */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setPicker(null)}
              className="fixed inset-0 bg-[#131722]/65 cursor-pointer"
            />

            {/* Sliding Bottom Sheet Drawer — matches TimeframeModal */}
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-xl md:max-w-2xl mx-auto fintech-sheet border-t border-x sm:border-b flex flex-col rounded-t-[20px] sm:rounded-[20px] sm:mb-4 overflow-hidden z-10 max-h-[82dvh]"
            >
              {/* Floating Split-Capsule Header */}
              <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
                <div className="pointer-events-auto relative h-[46px] pl-3 pr-4 rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
                  {icon}
                  <h2 className="text-[14px] font-semibold text-[#131722] dark:text-[#e5e5e5] tracking-tight truncate leading-tight">
                    {title}
                  </h2>
                </div>

                <button
                  type="button"
                  aria-label="Tutup"
                  title="Tutup"
                  onClick={() => setPicker(null)}
                  className="pointer-events-auto relative w-[46px] h-[46px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#131722] dark:text-[#e5e5e5] hover:text-white hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </header>

              {/* Scrollable Content */}
              <div
                className="px-4 pt-[66px] overflow-y-auto overscroll-contain relative z-10"
                style={{ paddingBottom: 'max(24px, env(safe-area-inset-bottom, 24px))' }}
              >
                {content}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>,
      document.body
    );
  };

  return (
    <>
      <section
        aria-label="Parameter Moving Average"
        className="fintech-card p-4 rounded-2xl flex flex-col gap-4 min-w-0"
      >
        {sectionHeader}

        {/* Active Execution TF Strip */}
        <div className="fintech-subcard rounded-xl px-3 py-2.5 flex items-center justify-between gap-2 min-w-0">
          <span className="text-[11px] font-sans font-semibold text-[#525252] dark:text-[#a3a3a3] truncate">
            Timeframe Eksekusi Aktif
          </span>
          <span className="text-[11px] font-mono-num font-extrabold text-[#ea580c] dark:text-[#fb923c] whitespace-nowrap shrink-0">
            {timeframeSummary}
          </span>
        </div>

        {/* MA Lines & Multi-Timeframe */}
        <div className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c] truncate">
              Garis MA &amp; MTF ({lines.length})
            </span>
            <button
              type="button"
              id="btn_ma_add_line"
              onClick={addLine}
              className="h-7.5 px-2.5 rounded-lg fintech-pill-inactive flex items-center gap-1 text-[10.5px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-3 h-3 shrink-0" />
              Tambah Periode
            </button>
          </div>

          <div className="flex flex-col gap-2.5">
            {lines.map((line, idx) => {
              const lineTfs = getMaLineTimeframes(line);
              const lineTfSummary =
                lineTfs.length === 0
                  ? 'Semua TF'
                  : lineTfs.length <= 3
                    ? lineTfs.map((t) => formatSignalTimeframeLabel(t)).join(', ')
                    : `${lineTfs.length} TF dipilih`;
              const srcObj = MA_SOURCE_OPTIONS.find((s) => s.value === line.source);

              return (
                <div
                  key={line.id}
                  className="fintech-subcard rounded-xl p-3 flex flex-col gap-2.5 min-w-0"
                >
                  {/* Row 1: #idx + Type Picker + Period + Delete (symmetrical edges) */}
                  <div className="grid grid-cols-[24px_1fr_72px_36px] gap-1.5 items-center min-w-0">
                    <span className="text-[11px] font-mono-num font-extrabold text-[#ea580c] dark:text-[#fb923c] text-center">
                      #{idx + 1}
                    </span>

                    <button
                      type="button"
                      aria-label={`Jenis MA baris ${idx + 1}`}
                      onClick={() => setPicker({ kind: 'type', lineId: line.id })}
                      className="h-9 px-2.5 rounded-lg bg-white dark:bg-[#1a1d24] border border-[#e5e5e5] dark:border-[#2a2e39] flex items-center justify-between gap-1 text-[12px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c] cursor-pointer min-w-0 transition-colors"
                    >
                      <span className="truncate">{line.type}</span>
                      <ChevronDown className="w-3.5 h-3.5 text-[#737373] shrink-0" />
                    </button>

                    <input
                      type="number"
                      min={1}
                      max={500}
                      aria-label={`Periode MA baris ${idx + 1}`}
                      value={line.period}
                      onChange={(e) => {
                        const val = Math.round(Number(e.target.value));
                        if (Number.isFinite(val)) {
                          updateLine(line.id, { period: Math.max(1, Math.min(500, val)) });
                        }
                      }}
                      className="h-9 w-full px-2 rounded-lg bg-white dark:bg-[#1a1d24] border border-[#e5e5e5] dark:border-[#2a2e39] text-[12.5px] font-mono-num font-extrabold text-center text-[#131722] dark:text-[#e5e5e5] tabular-nums"
                    />

                    <button
                      type="button"
                      aria-label={`Hapus MA baris ${idx + 1}`}
                      disabled={lines.length <= 2}
                      onClick={() => removeLine(line.id)}
                      className="h-9 w-9 rounded-lg border border-[#e5e5e5] dark:border-[#2a2e39] bg-white dark:bg-[#1a1d24] flex items-center justify-center text-[#737373] hover:text-[#e11d48] hover:border-[#e11d48]/50 disabled:opacity-35 shrink-0 cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Row 2: Price Source (full balanced width) */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5]/70 dark:border-[#2a2e39]/70">
                    <span className="text-[10.5px] font-sans font-semibold text-[#737373] dark:text-[#8a8a8a]">
                      Sumber Harga
                    </span>
                    <button
                      type="button"
                      onClick={() => setPicker({ kind: 'source', lineId: line.id })}
                      className="h-8 px-2.5 rounded-lg bg-white dark:bg-[#1a1d24] border border-[#e5e5e5] dark:border-[#2a2e39] flex items-center gap-1.5 text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c] cursor-pointer transition-colors"
                    >
                      <span>{srcObj?.label || line.source}</span>
                      <ChevronDown className="w-3.5 h-3.5 text-[#737373] shrink-0" />
                    </button>
                  </div>

                  {/* Row 3: Symmetrical 3x3 Multi-Timeframe Grid */}
                  <div className="flex flex-col gap-1.5 pt-2 border-t border-[#e5e5e5]/70 dark:border-[#2a2e39]/70">
                    <div className="flex items-center justify-between gap-2 min-w-0">
                      <span className="text-[10.5px] font-sans font-semibold text-[#737373] dark:text-[#8a8a8a]">
                        Multi-Timeframe (MTF)
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          updateLine(line.id, { timeframes: [], timeframeSec: null })
                        }
                        className={`text-[10px] font-mono-num font-bold whitespace-nowrap cursor-pointer transition-colors ${
                          lineTfs.length > 0
                            ? 'text-[#ea580c] dark:text-[#fb923c] hover:underline'
                            : 'text-[#059669] dark:text-[#34d399]'
                        }`}
                      >
                        {lineTfs.length > 0 ? `${lineTfSummary} · Reset` : 'Semua TF'}
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {timeframeOptions.map((tf) => {
                        const selected = lineTfs.includes(tf.value);
                        return (
                          <button
                            key={tf.value}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => toggleLineTimeframe(line.id, tf.value)}
                            className={`h-8 rounded-lg border text-[11px] font-mono-num cursor-pointer transition-all ${
                              selected
                                ? `${activeBtnClass} font-extrabold`
                                : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                            }`}
                          >
                            {tf.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Ordering / Above-Below Rules */}
        <div className="flex flex-col gap-2.5 pt-3 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
          <div className="flex flex-col gap-2">
            <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c]">
              Aturan Urutan Posisi BUY
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => applyChainPreset('below')}
                className="h-8.5 px-2 rounded-lg fintech-pill-inactive text-[10.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c] cursor-pointer transition-colors truncate"
              >
                Cepat &lt; Lambat
              </button>
              <button
                type="button"
                onClick={() => applyChainPreset('above')}
                className="h-8.5 px-2 rounded-lg fintech-pill-inactive text-[10.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c] cursor-pointer transition-colors truncate"
              >
                Cepat &gt; Lambat
              </button>
            </div>
          </div>

          {renderRuleEditor('buy', m.maBuyRules)}

          {mirrorSwitchNode}

          {!m.maAutoMirrorSell && (
            <div className="flex flex-col gap-2 pt-1">
              <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#e11d48] dark:text-[#fb7185]">
                Aturan Urutan Posisi SELL (Kustom)
              </span>
              {renderRuleEditor('sell', m.maSellRules)}
            </div>
          )}
        </div>

        {/* Closed Candle Trigger */}
        <div className="flex flex-col gap-3 pt-3 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
          <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c]">
            Pemicu Order Saat Candle Tertutup
          </span>

          <div className="flex flex-col gap-1.5">
            {renderFieldLabel(
              'Mode Pemicu Eksekusi',
              'Semua pemicu hanya dieksekusi setelah candle benar-benar tertutup (non-repaint).'
            )}
            <div className="grid grid-cols-3 gap-1.5">
              {TRIGGER_MODE_OPTIONS.map((opt) => {
                const active = m.maTriggerMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onUpdate({ maTriggerMode: opt.value })}
                    className={`h-8.5 px-1.5 rounded-xl border text-[10.5px] font-mono-num cursor-pointer transition-all ${
                      active
                        ? `${activeBtnClass} font-extrabold`
                        : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {m.maTriggerMode !== 'ma_cross' && (
            <div className="flex items-center justify-between gap-3">
              {renderFieldLabel(
                'Garis Acuan Cross Candle',
                'Candle harus menembus & tutup melewati garis MA ini saat urutan terpenuhi.'
              )}
              <button
                type="button"
                aria-label="Garis acuan candle cross"
                onClick={() => setPicker({ kind: 'triggerLine' })}
                className="h-9 px-3 rounded-xl bg-white dark:bg-[#1a1d24] border border-[#e5e5e5] dark:border-[#2a2e39] flex items-center gap-1.5 text-[11.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c] shrink-0 max-w-[160px] cursor-pointer transition-colors"
              >
                <span className="truncate">
                  {activeTriggerLine ? formatMaLineLabel(activeTriggerLine) : 'Pilih MA'}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[#737373] shrink-0" />
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            {renderFieldLabel(
              'Cooldown Antar Sinyal (Bar)',
              'Jeda bar minimum antara 2 sinyal searah berurutan.'
            )}
            <NumberStepper
              min={0}
              max={50}
              step={1}
              value={m.maCooldownBars}
              onChange={(val) => onUpdate({ maCooldownBars: val })}
              className="w-[124px] shrink-0"
            />
          </div>
        </div>
      </section>

      {renderPickerSheet()}
    </>
  );
};
