import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Calendar,
  CalendarDays,
  CalendarRange,
  Check,
  ChevronLeft,
  ChevronRight,
  X,
} from 'lucide-react';
import { HistoryPeriodMode } from '../services/autoSignalService';

const SHORT_MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

const FULL_MONTHS_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const WEEKDAYS_ID = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function formatIndoInteger(value: number): string {
  if (!Number.isFinite(value)) return '0';
  return Math.round(value)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function formatTimeframeFullId(tfSec: number, fallbackLabel: string): string {
  if (!Number.isFinite(tfSec) || tfSec <= 0) return fallbackLabel || '-';
  if (tfSec < 60) return `${tfSec} detik`;
  if (tfSec < 3600) return `${Math.round(tfSec / 60)} menit`;
  if (tfSec < 86400) return `${Math.round(tfSec / 3600)} jam`;
  if (tfSec < 604800) return `${Math.round(tfSec / 86400)} hari`;
  return `${Math.round(tfSec / 604800)} minggu`;
}

function formatDateTimeShort(epochSec: number, includeYear = false): string {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return '-';
  const d = new Date(epochSec * 1000);
  const day = d.getDate();
  const mon = SHORT_MONTHS_ID[d.getMonth()] || '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  if (includeYear) {
    return `${day} ${mon} ${d.getFullYear()} ${hh}:${mm}`;
  }
  return `${day} ${mon} ${hh}:${mm}`;
}

function formatDateRangeShort(startSec: number, endSec: number): string {
  if (startSec <= 0 || endSec <= 0) return 'Belum tersedia';
  const startD = new Date(startSec * 1000);
  const endD = new Date(endSec * 1000);
  const sameDay =
    startD.getFullYear() === endD.getFullYear() &&
    startD.getMonth() === endD.getMonth() &&
    startD.getDate() === endD.getDate();

  if (sameDay) {
    const day = startD.getDate();
    const mon = SHORT_MONTHS_ID[startD.getMonth()] || '';
    const sH = String(startD.getHours()).padStart(2, '0');
    const sM = String(startD.getMinutes()).padStart(2, '0');
    const eH = String(endD.getHours()).padStart(2, '0');
    const eM = String(endD.getMinutes()).padStart(2, '0');
    return `${day} ${mon}, ${sH}:${sM} – ${eH}:${eM}`;
  }
  const diffYear = startD.getFullYear() !== endD.getFullYear();
  if (diffYear) {
    const fmt = (d: Date) =>
      `${d.getDate()} ${SHORT_MONTHS_ID[d.getMonth()] || ''} '${String(d.getFullYear()).slice(-2)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return `${fmt(startD)} – ${fmt(endD)}`;
  }
  return `${formatDateTimeShort(startSec)} – ${formatDateTimeShort(endSec)}`;
}

function formatDurationSpan(startSec: number, endSec: number): string {
  if (startSec <= 0 || endSec <= startSec) return '';
  const diffMin = Math.round((endSec - startSec) / 60);
  if (diffMin < 60) return `${diffMin} mnt`;
  const hours = Math.floor(diffMin / 60);
  if (hours < 48) {
    const remMin = diffMin % 60;
    return remMin > 0 ? `${hours}j ${remMin}m` : `${hours} jam`;
  }
  const days = Math.round(hours / 24);
  return `${formatIndoInteger(days)} hari`;
}

function formatClockTime(epochMs: number): string {
  if (!Number.isFinite(epochMs) || epochMs <= 0) return '-';
  const d = new Date(epochMs);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function toIsoDate(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function parseIsoDate(iso: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((iso || '').trim());
  if (!m) return new Date();
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
}

function formatIsoDisplayId(iso: string): string {
  if (!iso) return '-';
  const d = parseIsoDate(iso);
  return `${d.getDate()} ${SHORT_MONTHS_ID[d.getMonth()] || ''} ${d.getFullYear()}`;
}

function getLocalDateInputValue(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return toIsoDate(d);
}

interface DateRangeModalProps {
  isOpen: boolean;
  initialFocus: 'start' | 'end';
  startDate: string;
  endDate: string;
  maxIso: string;
  onClose: () => void;
  onApply: (startIso: string, endIso: string) => void;
}

const DateRangeModal: React.FC<DateRangeModalProps> = ({
  isOpen,
  initialFocus,
  startDate,
  endDate,
  maxIso,
  onClose,
  onApply,
}) => {
  const [draftStart, setDraftStart] = useState(startDate);
  const [draftEnd, setDraftEnd] = useState(endDate);
  const [activeField, setActiveField] = useState<'start' | 'end'>(initialFocus);
  const [viewYear, setViewYear] = useState(() => parseIsoDate(startDate || maxIso).getFullYear());
  const [viewMonth, setViewMonth] = useState(() => parseIsoDate(startDate || maxIso).getMonth());

  useEffect(() => {
    if (!isOpen) return;
    setDraftStart(startDate);
    setDraftEnd(endDate);
    setActiveField(initialFocus);
    const focusDate = parseIsoDate(
      (initialFocus === 'end' ? endDate : startDate) || maxIso
    );
    setViewYear(focusDate.getFullYear());
    setViewMonth(focusDate.getMonth());
  }, [isOpen, initialFocus, startDate, endDate, maxIso]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const calendarCells = useMemo(() => {
    const firstOfMonth = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    // Monday-first offset: Sun(0) -> 6, Mon(1) -> 0, ...
    const startOffset = (firstOfMonth.getDay() + 6) % 7;

    const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
    for (let i = startOffset - 1; i >= 0; i--) {
      const prevD = new Date(viewYear, viewMonth, -i);
      cells.push({ iso: toIsoDate(prevD), day: prevD.getDate(), inMonth: false });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const curD = new Date(viewYear, viewMonth, day);
      cells.push({ iso: toIsoDate(curD), day, inMonth: true });
    }
    while (cells.length % 7 !== 0) {
      const nextIdx = cells.length - (startOffset + daysInMonth) + 1;
      const nextD = new Date(viewYear, viewMonth + 1, nextIdx);
      cells.push({ iso: toIsoDate(nextD), day: nextD.getDate(), inMonth: false });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const maxDateObj = useMemo(() => parseIsoDate(maxIso), [maxIso]);
  const canGoNextMonth =
    viewYear < maxDateObj.getFullYear() ||
    (viewYear === maxDateObj.getFullYear() && viewMonth < maxDateObj.getMonth());

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (!canGoNextMonth) return;
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handlePickDay = (iso: string) => {
    if (iso > maxIso) return;
    if (activeField === 'start') {
      if (iso > draftEnd) {
        setDraftStart(iso);
        setDraftEnd(iso);
      } else {
        setDraftStart(iso);
      }
      setActiveField('end');
    } else {
      if (iso < draftStart) {
        setDraftStart(iso);
      } else {
        setDraftEnd(iso);
      }
    }
  };

  const handleQuickPreset = (days: number) => {
    const end = getLocalDateInputValue(0);
    const start = getLocalDateInputValue(-(days - 1));
    setDraftStart(start);
    setDraftEnd(end);
    const endObj = parseIsoDate(end);
    setViewYear(endObj.getFullYear());
    setViewMonth(endObj.getMonth());
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          id="history_date_range_modal_wrapper"
          role="dialog"
          aria-modal="true"
          aria-label="Pilih Rentang Tanggal"
          className="fixed inset-0 z-[10020] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
        >
          {/* Dimmed Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#131722]/65 cursor-pointer"
          />

          {/* Slide-Up Bottom Sheet matching TimeframeModal */}
          <motion.div
            id="history_date_range_sheet"
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-xl md:max-w-2xl mx-auto max-h-[90dvh] fintech-sheet border-t border-x sm:border-b flex flex-col rounded-t-2xl sm:rounded-2xl sm:mb-4 overflow-hidden"
          >
            {/* Subtle Institutional Micro-Grid */}

            {/* Floating Split Capsule Header */}
            <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
              <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
                <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
                  <CalendarRange className="w-[18px] h-[18px]" />
                </div>
                <div className="min-w-0 text-left">
                  <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                    RIWAYAT &amp; REKAP
                  </span>
                  <h3 className="text-[13px] sm:text-sm font-black font-sans text-[#131722] dark:text-[#e5e5e5] tracking-tight uppercase truncate leading-tight">
                    RENTANG TANGGAL
                  </h3>
                </div>
              </div>

              <button
                id="btn_close_date_range_modal"
                type="button"
                onClick={onClose}
                title="Tutup Rentang Tanggal"
                aria-label="Tutup Rentang Tanggal"
                className="pointer-events-auto relative w-[50px] h-[50px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#737373] dark:text-[#8a8a8a] hover:text-[#ffffff] hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </header>

            {/* Scrollable Content between floating header and floating footer */}
            <div className="relative z-10 overflow-y-auto px-3.5 sm:px-4 pt-[70px] pb-[78px] space-y-2.5">
              {/* Symmetrical Dari / Sampai Selector Cards */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setActiveField('start');
                    const d = parseIsoDate(draftStart);
                    setViewYear(d.getFullYear());
                    setViewMonth(d.getMonth());
                  }}
                  className={`px-3 py-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                    activeField === 'start'
                      ? 'bg-[#ea580c]/10 dark:bg-[#ea580c]/15 border-[#ea580c] text-[#131722] dark:text-[#e5e5e5]'
                      : 'fintech-subcard text-[#404040] dark:text-[#e5e5e5] hover:border-[#ea580c]/40'
                  }`}
                >
                  <span className="block text-[9px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] leading-none">
                    Dari Tanggal
                  </span>
                  <span className="block mt-1 text-[12.5px] font-mono-num font-extrabold tabular-nums text-[#131722] dark:text-[#e5e5e5] leading-none truncate">
                    {formatIsoDisplayId(draftStart)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveField('end');
                    const d = parseIsoDate(draftEnd);
                    setViewYear(d.getFullYear());
                    setViewMonth(d.getMonth());
                  }}
                  className={`px-3 py-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                    activeField === 'end'
                      ? 'bg-[#ea580c]/10 dark:bg-[#ea580c]/15 border-[#ea580c] text-[#131722] dark:text-[#e5e5e5]'
                      : 'fintech-subcard text-[#404040] dark:text-[#e5e5e5] hover:border-[#ea580c]/40'
                  }`}
                >
                  <span className="block text-[9px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] leading-none">
                    Sampai Tanggal
                  </span>
                  <span className="block mt-1 text-[12.5px] font-mono-num font-extrabold tabular-nums text-[#131722] dark:text-[#e5e5e5] leading-none truncate">
                    {formatIsoDisplayId(draftEnd)}
                  </span>
                </button>
              </div>

              {/* Symmetrical Calendar Subcard */}
              <div className="fintech-subcard rounded-2xl px-2.5 sm:px-3.5 py-3 space-y-2">
                {/* Month Navigation */}
                <div className="grid grid-cols-[36px_1fr_36px] items-center gap-2">
                  <button
                    type="button"
                    onClick={handlePrevMonth}
                    aria-label="Bulan sebelumnya"
                    className="w-9 h-9 rounded-full bg-[#ffffff] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/60 hover:text-[#ea580c] cursor-pointer active:scale-95 transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-center text-[13.5px] font-extrabold text-[#131722] dark:text-[#e5e5e5] tracking-tight">
                    {FULL_MONTHS_ID[viewMonth]} {viewYear}
                  </span>
                  <button
                    type="button"
                    onClick={handleNextMonth}
                    disabled={!canGoNextMonth}
                    aria-label="Bulan berikutnya"
                    className="w-9 h-9 rounded-full bg-[#ffffff] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/60 hover:text-[#ea580c] cursor-pointer active:scale-95 transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {/* Weekday Headers */}
                <div className="grid grid-cols-7 text-center pt-1">
                  {WEEKDAYS_ID.map((dayName) => (
                    <div
                      key={dayName}
                      className="py-1 text-[10px] font-mono-num font-bold uppercase tracking-wide text-[#737373] dark:text-[#8a8a8a]"
                    >
                      {dayName}
                    </div>
                  ))}
                </div>

                {/* Dynamic 5/6-Row Day Grid with Crisp Symmetrical Range Band */}
                <div className="grid grid-cols-7 gap-y-1 text-center">
                  {calendarCells.map((cell, idx) => {
                    const colIdx = idx % 7;
                    const isDisabled = cell.iso > maxIso;
                    const isStart = cell.iso === draftStart;
                    const isEnd = cell.iso === draftEnd;
                    const hasRange = draftStart < draftEnd;
                    const isInRange = cell.iso > draftStart && cell.iso < draftEnd;
                    const isToday = cell.iso === maxIso;

                    const bandClass = isInRange
                      ? `inset-x-0 ${colIdx === 0 ? 'rounded-l-full' : ''} ${colIdx === 6 ? 'rounded-r-full' : ''}`
                      : isStart && hasRange
                        ? 'left-1/2 right-0'
                        : isEnd && hasRange
                          ? 'left-0 right-1/2'
                          : '';

                    return (
                      <div
                        key={cell.iso}
                        className="relative h-9 flex items-center justify-center"
                      >
                        {bandClass && (
                          <span
                            aria-hidden="true"
                            className={`pointer-events-none absolute inset-y-0.5 bg-[#ea580c]/14 dark:bg-[#ea580c]/22 ${bandClass}`}
                          />
                        )}
                        <button
                          type="button"
                          disabled={isDisabled}
                          onClick={() => handlePickDay(cell.iso)}
                          className={`relative z-10 w-8 h-8 rounded-full text-[12px] font-mono-num tabular-nums flex items-center justify-center transition-colors cursor-pointer disabled:cursor-not-allowed ${
                            isStart || isEnd
                              ? 'bg-[#ea580c] text-[#ffffff] font-extrabold'
                              : isDisabled
                                ? 'text-[#e5e5e5] dark:text-[#404040]'
                                : !cell.inMonth
                                  ? 'text-[#8a8a8a] dark:text-[#404040] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39]'
                                  : isToday
                                    ? 'border border-[#ea580c] text-[#ea580c] dark:text-[#fb923c] font-extrabold hover:bg-[#ea580c]/10'
                                    : isInRange
                                      ? 'text-[#131722] dark:text-[#e5e5e5] font-bold hover:bg-[#ea580c]/18'
                                      : 'text-[#131722] dark:text-[#e5e5e5] font-semibold hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39]'
                          }`}
                        >
                          {cell.day}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Symmetrical 4-Column Quick Range Pills */}
              <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                {[
                  { days: 3, label: '3 Hari' },
                  { days: 7, label: '7 Hari' },
                  { days: 14, label: '14 Hari' },
                  { days: 30, label: '30 Hari' },
                ].map(({ days, label }) => {
                  const presetStart = getLocalDateInputValue(-(days - 1));
                  const isActive = draftStart === presetStart && draftEnd === maxIso;
                  return (
                    <button
                      key={days}
                      type="button"
                      onClick={() => handleQuickPreset(days)}
                      className={`h-8 rounded-full text-[11px] font-mono-num font-bold border cursor-pointer transition-colors active:scale-95 whitespace-nowrap ${
                        isActive
                          ? 'bg-[#ea580c]/12 border-[#ea580c] text-[#ea580c] dark:text-[#fb923c]'
                          : 'fintech-subcard text-[#404040] dark:text-[#e5e5e5] hover:border-[#ea580c]/45 hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Floating Split Capsule Footer matching CloseOrderConfirmSheet */}
            <footer
              className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-4 pt-2 fintech-floating-footer select-none"
              style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
            >
              <div className="pointer-events-none flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="pointer-events-auto relative flex-1 h-[46px] sm:h-[48px] px-5 rounded-full fintech-capsule hover:bg-[#e6e6e6] dark:hover:bg-[#2a2e39] text-[#525252] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] font-mono-num font-bold text-[11px] sm:text-xs tracking-wider uppercase transition-colors cursor-pointer active:scale-[0.98] whitespace-nowrap"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onApply(draftStart, draftEnd);
                    onClose();
                  }}
                  className="pointer-events-auto relative flex-1 h-[46px] sm:h-[48px] px-5 rounded-full bg-[#ea580c] hover:bg-[#d94d07] active:scale-[0.98] text-[#ffffff] font-mono-num font-black text-[11px] sm:text-xs tracking-wider uppercase flex items-center justify-center gap-1.5 cursor-pointer transition-all whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.5] shrink-0" />
                  <span>Terapkan</span>
                </button>
              </div>
            </footer>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};

export interface SignalHistoryPeriodBarProps {
  periodMode: HistoryPeriodMode;
  onChangePeriodMode: (mode: HistoryPeriodMode) => void;
  customStartDate: string;
  customEndDate: string;
  onChangeCustomStartDate: (date: string) => void;
  onChangeCustomEndDate: (date: string) => void;
  onApplyPresetDays: (days: number) => void;
  periodCounts: Record<HistoryPeriodMode, number>;
  isLoading?: boolean;
}

export const SignalHistoryPeriodBar: React.FC<SignalHistoryPeriodBarProps> = React.memo(
  ({
    periodMode,
    onChangePeriodMode,
    customStartDate,
    customEndDate,
    onChangeCustomStartDate,
    onChangeCustomEndDate,
    onApplyPresetDays,
    periodCounts,
    isLoading = false,
  }) => {
    const todayIso = useMemo(() => getLocalDateInputValue(0), []);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [pickerFocus, setPickerFocus] = useState<'start' | 'end'>('start');

    const activePresetDays = useMemo(() => {
      if (periodMode !== 'custom' || customEndDate !== todayIso) return null;
      for (const days of [3, 7, 14, 30]) {
        if (customStartDate === getLocalDateInputValue(-(days - 1))) {
          return days;
        }
      }
      return null;
    }, [periodMode, customStartDate, customEndDate, todayIso]);

    const tabs: Array<{
      id: HistoryPeriodMode;
      label: string;
      Icon: React.ComponentType<{ className?: string }>;
    }> = [
      { id: 'daily', label: 'Harian', Icon: Calendar },
      { id: 'weekly', label: 'Mingguan', Icon: CalendarDays },
      { id: 'custom', label: 'Custom', Icon: CalendarRange },
    ];

    return (
      <>
        <section
          aria-label="Filter Periode Rekap"
          className="fintech-card rounded-2xl p-2.5 sm:p-3 space-y-2.5 select-none"
        >
          {/* Symmetrical 3-Column Segmented Period Tabs */}
          <div
            role="tablist"
            aria-label="Pilih periode riwayat dan rekap"
            className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#f5f5f5] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39]"
          >
            {tabs.map((tab) => {
              const isSelected = periodMode === tab.id;
              const TabIcon = tab.Icon;
              return (
                <button
                  key={tab.id}
                  id={`btn_history_period_${tab.id}`}
                  role="tab"
                  aria-selected={isSelected}
                  type="button"
                  onClick={() => onChangePeriodMode(tab.id)}
                  className={`h-8 px-1 sm:px-2.5 rounded-full text-[10px] sm:text-xs font-sans font-bold whitespace-nowrap cursor-pointer transition-all active:scale-[0.96] flex items-center justify-center gap-1 sm:gap-1.5 min-w-0 ${
                    isSelected
                      ? 'bg-[#ea580c] text-[#ffffff]'
                      : 'text-[#404040] dark:text-[#e5e5e5] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                  }`}
                >
                  <TabIcon
                    className={`w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0 ${
                      isSelected ? 'opacity-95' : 'opacity-75'
                    }`}
                  />
                  <span className="whitespace-nowrap">{tab.label}</span>
                  <span
                    className={`font-mono-num text-[9px] sm:text-[10px] tabular-nums shrink-0 ${
                      isSelected ? 'opacity-90' : 'opacity-60'
                    }`}
                  >
                    {isLoading && periodCounts[tab.id] === 0 ? (
                      <span
                        className={`inline-block h-2.5 w-3.5 rounded animate-pulse align-middle ${
                          isSelected
                            ? 'bg-white/45'
                            : 'bg-[#d4d4d4] dark:bg-[#3a3f4b]'
                        }`}
                      />
                    ) : (
                      periodCounts[tab.id]
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {periodMode === 'custom' && (
            <div className="pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39] space-y-2">
              {/* Symmetrical 2-Column Date Triggers */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  id="input_history_custom_start"
                  type="button"
                  onClick={() => {
                    setPickerFocus('start');
                    setPickerOpen(true);
                  }}
                  className="w-full h-11 px-3 rounded-xl fintech-input hover:border-[#ea580c]/55 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors min-w-0"
                >
                  <span className="min-w-0">
                    <span className="block text-[9px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] leading-none">
                      Dari Tanggal
                    </span>
                    <span className="block mt-1 text-[12px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] tabular-nums leading-none truncate">
                      {formatIsoDisplayId(customStartDate)}
                    </span>
                  </span>
                  <Calendar className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                </button>

                <button
                  id="input_history_custom_end"
                  type="button"
                  onClick={() => {
                    setPickerFocus('end');
                    setPickerOpen(true);
                  }}
                  className="w-full h-11 px-3 rounded-xl fintech-input hover:border-[#ea580c]/55 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors min-w-0"
                >
                  <span className="min-w-0">
                    <span className="block text-[9px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] leading-none">
                      Sampai Tanggal
                    </span>
                    <span className="block mt-1 text-[12px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] tabular-nums leading-none truncate">
                      {formatIsoDisplayId(customEndDate)}
                    </span>
                  </span>
                  <Calendar className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                </button>
              </div>

              {/* Flush Symmetrical 4-Column Quick Range Presets */}
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { days: 3, label: '3 Hari' },
                  { days: 7, label: '7 Hari' },
                  { days: 14, label: '14 Hari' },
                  { days: 30, label: '30 Hari' },
                ].map(({ days, label }) => {
                  const isActive = activePresetDays === days;
                  return (
                    <button
                      key={days}
                      type="button"
                      onClick={() => onApplyPresetDays(days)}
                      className={`h-7 rounded-lg text-[10.5px] font-mono-num font-bold border cursor-pointer transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-[#ffffff] dark:bg-[#2a2e39] text-[#ea580c] dark:text-[#fb923c] border-[#ea580c]/60'
                          : 'bg-[#f0f0f0] dark:bg-[#1e222d] text-[#404040] dark:text-[#e5e5e5] border-[#e5e5e5] dark:border-[#2a2e39] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <DateRangeModal
          isOpen={pickerOpen}
          initialFocus={pickerFocus}
          startDate={customStartDate}
          endDate={customEndDate}
          maxIso={todayIso}
          onClose={() => setPickerOpen(false)}
          onApply={(nextStart, nextEnd) => {
            onChangeCustomStartDate(nextStart);
            onChangeCustomEndDate(nextEnd);
          }}
        />
      </>
    );
  }
);
SignalHistoryPeriodBar.displayName = 'SignalHistoryPeriodBar';
