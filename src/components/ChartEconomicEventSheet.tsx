import React, { useMemo, useState, useCallback, useEffect } from 'react';
import { motion } from 'motion/react';
import { EconomicEvent, SymbolInfo } from '../types';
import { groupEventsByDate } from '../services/economicCalendarService';
import { EconomicEventCard } from './EconomicCalendarModal';
import { Calendar, Flame, X } from 'lucide-react';

interface ChartEconomicEventSheetProps {
  events: EconomicEvent[];
  currentSymbol: SymbolInfo;
  onClose: () => void;
  onOpenFullCalendar: () => void;
}

export const ChartEconomicEventSheet: React.FC<ChartEconomicEventSheetProps> = ({
  events,
  currentSymbol,
  onClose,
  onOpenFullCalendar,
}) => {
  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const timer = setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 10000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const groupedEvents = useMemo(() => {
    return groupEventsByDate(events, 'WIB');
  }, [events]);

  const handleToggleExpand = useCallback((id: string) => {
    setExpandedEventId((prev) => (prev === id ? null : id));
  }, []);

  if (!events || events.length === 0) return null;

  return (
    <div
      id="chart_economic_event_sheet_backdrop"
      onClick={onClose}
      className="fixed inset-0 z-50 flex flex-col justify-end bg-[#131722]/65 select-none font-['Plus_Jakarta_Sans',sans-serif]"
    >
      <motion.div
        id="chart_economic_event_sheet"
        initial={{ y: '100%', opacity: 0.95 }}
        animate={{ y: '0%', opacity: 1 }}
        exit={{ y: '100%', opacity: 0.95 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-4xl mx-auto max-h-[64dvh] sm:max-h-[60dvh] fintech-sheet text-[#131722] dark:text-[#e5e5e5] border-t border-x sm:border-b rounded-t-[16px] sm:rounded-2xl sm:mb-4 flex flex-col overflow-hidden"
      >
        {/* Floating Split Capsule Header */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
          <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
            <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
              <Flame className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                JADWAL RILIS MAKRO · {currentSymbol.code}
              </span>
              <h2 className="text-[13px] sm:text-sm font-black text-[#131722] dark:text-[#e5e5e5] tracking-tight uppercase truncate leading-tight">
                KALENDER EKONOMI
              </h2>
            </div>
          </div>

          <div className="pointer-events-auto relative h-[50px] p-[5px] rounded-full fintech-capsule flex items-center gap-1 shrink-0">
            <button
              id="btn_chart_sheet_open_full_calendar"
              type="button"
              onClick={onOpenFullCalendar}
              className="h-[38px] px-3 rounded-full fintech-pill-inactive text-xs font-bold text-[#131722] dark:text-[#e5e5e5] flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Calendar className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
              <span>Kalender</span>
            </button>

            <button
              id="btn_chart_sheet_close"
              type="button"
              onClick={onClose}
              aria-label="Tutup"
              className="w-[38px] h-[38px] rounded-full fintech-pill-inactive hover:bg-[#ea580c] hover:border-[#ea580c] text-[#737373] dark:text-[#8a8a8a] hover:text-[#ffffff] flex items-center justify-center cursor-pointer transition-colors active:scale-95"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Scrollable Event List */}
        <div
          className="flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-3 sm:px-4 pt-[68px] pb-4 space-y-4"
          style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-y' }}
        >
          {groupedEvents.map((group) => (
            <div key={group.dateKey} className="space-y-2.5">
              <div className="flex items-center gap-2 py-1.5 px-3 bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-xl">
                <div className="flex items-center gap-1.5 text-xs font-black font-mono-num text-[#131722] dark:text-[#e5e5e5]">
                  <Calendar className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                  <span className="capitalize">{group.dateFormatted}</span>
                </div>
                {group.isToday && (
                  <span className="px-1.5 py-0.5 rounded-md text-[9px] font-black font-mono-num bg-[#ea580c] text-[#ffffff] uppercase leading-none">
                    HARI INI
                  </span>
                )}
                <div className="h-px bg-[#e5e5e5] dark:bg-[#2a2e39] flex-1" />
                <span className="text-[10px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] shrink-0">
                  {group.events.length} RILIS
                </span>
              </div>

              <div className="space-y-2.5">
                {group.events.map((ev) => (
                  <EconomicEventCard
                    key={ev.id}
                    ev={ev}
                    isExpanded={expandedEventId === ev.id}
                    nowSec={nowSec}
                    currentSymbol={currentSymbol}
                    onToggleExpand={handleToggleExpand}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      </motion.div>
    </div>
  );
};
