import React, { useMemo, useState, useEffect } from 'react';
import { SymbolInfo, EconomicEvent } from '../types';
import {
  getPairCountryMapping,
  formatEventCountdown,
} from '../services/economicCalendarService';
import { Flame, Calendar } from 'lucide-react';

interface EconomicCalendarHeaderPillProps {
  currentSymbol: SymbolInfo;
  events: EconomicEvent[];
  onOpenCalendar: () => void;
  isLoading?: boolean;
}

export const EconomicCalendarHeaderPill: React.FC<EconomicCalendarHeaderPillProps> = ({
  currentSymbol,
  events,
  onOpenCalendar,
  isLoading = false,
}) => {
  const [nowSec, setNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const timer = setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 10000);
    return () => clearInterval(timer);
  }, []);

  const pairMapping = useMemo(() => {
    return getPairCountryMapping(currentSymbol.code);
  }, [currentSymbol.code]);

  // Find nearest upcoming high impact event for the current pair
  const nearestHighEvent = useMemo(() => {
    const relevantHighEvents = events
      .filter((ev) => {
        const isPairMatch =
          pairMapping.countries.includes(ev.country) ||
          pairMapping.currencies.includes(ev.currency);
        return ev.importance >= 1 && ev.timestamp >= nowSec - 300 && isPairMatch;
      })
      .sort((a, b) => a.timestamp - b.timestamp);

    return relevantHighEvents[0] || null;
  }, [events, pairMapping, nowSec]);

  const countdown = nearestHighEvent
    ? formatEventCountdown(nearestHighEvent.timestamp, nowSec)
    : null;

  return (
    <button
      id="btn_header_economic_calendar"
      onClick={onOpenCalendar}
      title={
        nearestHighEvent
          ? `Peristiwa: ${nearestHighEvent.title} (${countdown?.text})`
          : 'Buka Kalender Ekonomi Real-Time'
      }
      className={`pointer-events-auto shrink-0 inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-black transition-all cursor-pointer rounded-lg select-none h-[28px] uppercase font-mono-num ${
        nearestHighEvent && countdown?.isUrgent
          ? 'bg-[#dc2626] text-[#ffffff] border border-[#dc2626]'
          : nearestHighEvent
          ? 'fintech-chip text-[#ea580c] dark:text-[#fb923c]'
          : 'fintech-chip text-[#131722] dark:text-[#e5e5e5]'
      }`}
    >
      {nearestHighEvent ? (
        <>
          <Flame className={`w-3 h-3 shrink-0 ${countdown?.isUrgent ? 'text-[#ffffff] fill-[#ffffff]' : 'text-[#ea580c] dark:text-[#fb923c]'}`} />
          <span className="font-mono-num text-[10px] font-black leading-none">
            {nearestHighEvent.currency} {countdown?.text}
          </span>
        </>
      ) : (
        <>
          <Calendar className="w-3 h-3 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
          <span className="font-mono-num text-[10px] font-black leading-none">
            KALENDER
          </span>
        </>
      )}
    </button>
  );
};
