import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { EconomicEvent, SymbolInfo } from '../types';
import {
  formatEventTime,
  matchesPair,
  getEventImpactBucket,
} from '../services/economicCalendarService';
import { CountryFlagIcon } from './CountryFlagIcon';
import { UpcomingEventsSkeleton } from './SkeletonLoader';
import {
  CalendarDays,
  Timer,
  ExternalLink,
} from 'lucide-react';

interface UpcomingEconomicEventsSectionProps {
  currentSymbol: SymbolInfo;
  events: EconomicEvent[];
  language: 'id' | 'us';
  onOpenCalendar?: () => void;
  isLoading?: boolean;
}

export const UpcomingEconomicEventsSection: React.FC<UpcomingEconomicEventsSectionProps> = React.memo(({
  currentSymbol,
  events,
  language,
  onOpenCalendar,
  isLoading = false,
}) => {
  // Live ticking clock updated every second for real-time countdown
  const [nowSec, setNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    const timer = setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Filter only future/upcoming events (prioritize High Impact first, then Medium, then Low)
  const upcomingEvents = useMemo(() => {
    const valid = events
      .filter((ev) => ev.timestamp >= nowSec - 60)
      .sort((a, b) => {
        const impDiff = (b.importance ?? 0) - (a.importance ?? 0);
        if (impDiff !== 0) return impDiff;
        return a.timestamp - b.timestamp;
      });

    const highOrMed = valid.filter((ev) => (ev.importance ?? 1) >= 0);
    const pool = highOrMed.length > 0 ? highOrMed : valid;
    const pairMatches = pool.filter((ev) => matchesPair(ev, currentSymbol.code));
    const list = pairMatches.length > 0 ? pairMatches : pool;

    return [...list].sort((a, b) => a.timestamp - b.timestamp).slice(0, 2);
  }, [events, nowSec, currentSymbol.code]);

  // Format compact countdown: "Terjadi dalam X jam Y menit"
  const getCountdownInfo = useCallback(
    (timestamp: number) => {
      const diffSec = timestamp - nowSec;
      if (diffSec <= 0) {
        return {
          label: language === 'us' ? 'Released' : 'Baru Rilis',
          isUrgent: false,
        };
      }

      const isUrgent = diffSec <= 3600; // < 1 hour
      const days = Math.floor(diffSec / 86400);
      const hours = Math.floor((diffSec % 86400) / 3600);
      const minutes = Math.floor((diffSec % 3600) / 60);
      const seconds = diffSec % 60;

      let label = '';
      if (diffSec < 60) {
        label = language === 'us' ? `In ${seconds}s` : `Dalam ${seconds} dtk`;
      } else if (diffSec < 3600) {
        label = language === 'us'
          ? `In ${minutes}m ${seconds}s`
          : `Dalam ${minutes} mnt ${seconds} dtk`;
      } else if (diffSec < 86400) {
        label = language === 'us'
          ? `In ${hours}h ${minutes}m`
          : `Dalam ${hours} jam ${minutes} mnt`;
      } else {
        label = language === 'us'
          ? `In ${days}d ${hours}h`
          : `Dalam ${days} hari ${hours} jam`;
      }

      return { label, isUrgent };
    },
    [nowSec, language]
  );

  if (upcomingEvents.length === 0 && !isLoading) {
    return null;
  }

  return (
    <div
      id="upcoming_calendar_section"
      className="fintech-card rounded-2xl p-3 text-left"
    >
      {/* Sleek Header Bar */}
      <div className="flex items-center justify-between pb-1.5 mb-2 border-b border-[#e5e5e5] dark:border-[#2a2e39] gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <CalendarDays className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
          <span className="text-[10.5px] font-mono-num font-black uppercase tracking-tight text-[#131722] dark:text-[#e5e5e5] truncate">
            {language === 'us' ? 'UPCOMING ECONOMIC RELEASES' : 'JADWAL RILIS NEWS TERDEKAT'}
          </span>
          <span className="text-[#e5e5e5] dark:text-[#525252] hidden sm:inline">•</span>
          <span className="text-[9.5px] font-bold text-[#ea580c] dark:text-[#fb923c] uppercase font-mono-num hidden sm:inline shrink-0">
            {currentSymbol.code}
          </span>
        </div>

        {onOpenCalendar && (
          <button
            type="button"
            onClick={onOpenCalendar}
            title={language === 'us' ? 'Open Full Calendar' : 'Buka Kalender Lengkap'}
            className="inline-flex items-center gap-1 text-[9px] font-bold uppercase font-mono-num text-[#737373] dark:text-[#8a8a8a] hover:text-[#ea580c] transition-colors cursor-pointer shrink-0"
          >
            <span>{language === 'us' ? 'CALENDAR' : 'KALENDER LENGKAP'}</span>
            <ExternalLink className="w-2.5 h-2.5 shrink-0" />
          </button>
        )}
      </div>

      {/* Symmetrical & Readable Event Cards */}
      {isLoading && upcomingEvents.length === 0 ? (
        <UpcomingEventsSkeleton count={2} />
      ) : (
      <div className="space-y-2">
        {upcomingEvents.map((ev) => {
          const wibInfo = formatEventTime(ev.date, 'WIB');
          const utcInfo = formatEventTime(ev.date, 'UTC');
          const cd = getCountdownInfo(ev.timestamp);
          const impactBucket = getEventImpactBucket(ev);
          const impactLabel = impactBucket === 'high' ? 'HIGH' : impactBucket === 'medium' ? 'MEDIUM' : 'LOW';

          return (
            <div
              key={ev.id}
              className={`p-2.5 bg-[#f0f0f0] dark:bg-[#2a2e39] border rounded-xl flex flex-col gap-1.5 transition-all ${
                cd.isUrgent
                  ? 'border-[#e5e5e5] dark:border-[#363a45]'
                  : 'border-[#e5e5e5] dark:border-[#2a2e39] hover:border-[#ea580c]/50'
              }`}
            >
              {/* Row 1 (Meta Header): Flag, Dual Time WIB · UTC & Impact on Left | Countdown Badge on Right */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                  <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-md font-mono-num font-bold text-[9.5px] text-[#131722] dark:text-[#e5e5e5] shrink-0">
                    <CountryFlagIcon country={ev.country} size={10} />
                    <span>{ev.currency || ev.country}</span>
                  </span>
                  <span className="px-1.5 py-0.5 bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-md font-mono-num font-bold text-[9.5px] text-[#131722] dark:text-[#e5e5e5] shrink-0 whitespace-nowrap">
                    {wibInfo.timeStr} <span className="text-[8px] text-[#737373] dark:text-[#8a8a8a]">WIB</span>
                    <span className="mx-1 text-[#e5e5e5] dark:text-[#525252]">·</span>
                    {utcInfo.timeStr} <span className="text-[8px] text-[#737373] dark:text-[#8a8a8a]">UTC</span>
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[8px] font-bold uppercase font-mono-num shrink-0 ${
                      impactBucket === 'high'
                        ? 'fintech-badge-red'
                        : impactBucket === 'medium'
                        ? 'fintech-badge-amber'
                        : 'bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] text-[#737373] dark:text-[#8a8a8a]'
                    }`}
                  >
                    {impactLabel}
                  </span>
                </div>

                {/* Countdown Badge */}
                <div
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9px] font-black font-mono-num uppercase border shrink-0 whitespace-nowrap ${
                    cd.isUrgent
                      ? 'bg-[#dc2626] text-[#ffffff] border-[#dc2626]'
                      : 'bg-[#ffffff] dark:bg-[#1e222d] text-[#ea580c] dark:text-[#fb923c] border-[#e5e5e5] dark:border-[#2a2e39]'
                  }`}
                >
                  <Timer className={`w-2.5 h-2.5 ${cd.isUrgent ? 'text-[#ffffff]' : 'text-[#ea580c] dark:text-[#fb923c]'}`} />
                  <span>{cd.label}</span>
                </div>
              </div>

              {/* Row 2 (Content): Full Event Title on Left | Forecast / Previous on Right */}
              <div className="flex items-baseline justify-between gap-2 pt-1 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                <span className="font-extrabold text-[11.5px] sm:text-[12px] text-[#131722] dark:text-[#e5e5e5] leading-snug">
                  {ev.title}
                </span>

                {(ev.forecast || ev.previous) && (
                  <div className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a] font-mono-num shrink-0 text-right whitespace-nowrap">
                    {ev.forecast && (
                      <span>
                        <span className="text-[#737373] dark:text-[#8a8a8a]">{language === 'us' ? 'F: ' : 'Kons: '}</span>
                        <span className="font-bold text-[#131722] dark:text-[#e5e5e5]">{ev.forecast}{ev.unit || ''}</span>
                      </span>
                    )}
                    {ev.forecast && ev.previous && <span className="mx-1 text-[#e5e5e5] dark:text-[#525252]">•</span>}
                    {ev.previous && (
                      <span>
                        <span className="text-[#737373] dark:text-[#8a8a8a]">{language === 'us' ? 'P: ' : 'Seb: '}</span>
                        <span>{ev.previous}{ev.unit || ''}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
      )}
    </div>
  );
});

UpcomingEconomicEventsSection.displayName = 'UpcomingEconomicEventsSection';
