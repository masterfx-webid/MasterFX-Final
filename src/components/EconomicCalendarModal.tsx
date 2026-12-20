import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useDeferredValue,
  useRef,
} from 'react';
import { motion } from 'motion/react';
import {
  SymbolInfo,
  EconomicEvent,
  CalendarTimeTab,
  CalendarImpactFilter,
} from '../types';
import { BTN_ACTIVE_FINTECH, BTN_TAB_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import {
  getCountryName,
  formatEventCountdown,
  formatEventTime,
  getCategoryLabel,
  isTopMonthlyImpactEvent,
  matchesPair,
  matchesImpactFilter,
  getEventImpactBucket,
  getSavedCalendarImpactFilter,
  saveCalendarImpactFilter,
  CALENDAR_IMPACT_CHANGE_EVENT,
  isEventToday,
  isEventUpcoming,
  isEventPast,
  isEventThisWeek,
  groupEventsByDate,
  getPrexzyEventAnalysis,
} from '../services/economicCalendarService';
import { PairIcon } from './PairIcon';
import { CountryFlagIcon } from './CountryFlagIcon';
import { CalendarListSkeleton, SkeletonLine } from './SkeletonLoader';
import { cleanMacroDescription } from '../utils/formatters';
import {
  Calendar,
  Clock,
  Flame,
  Search,
  ChevronDown,
  ChevronUp,
  Globe,
  CheckCircle2,
  X,
} from 'lucide-react';

const PAGE_SIZE = 5;

const IMPACT_OPTIONS: Array<{
  id: CalendarImpactFilter;
  label: string;
  swatchClass: string;
}> = [
  { id: 'high', label: 'HIGH', swatchClass: 'bg-[#dc2626]' },
  { id: 'medium', label: 'MEDIUM', swatchClass: 'bg-[#d97706]' },
  { id: 'low', label: 'LOW', swatchClass: 'bg-[#716d66]' },
  { id: 'all', label: 'SEMUA', swatchClass: 'bg-[#121110] dark:bg-[#f5f2eb]' },
];

interface EconomicCalendarModalProps {
  isOpen?: boolean;
  onClose?: () => void;
  currentSymbol: SymbolInfo;
  events: EconomicEvent[];
  isLoading: boolean;
  onRefresh: () => void;
  lastUpdated?: Date | null;
  isEmbeddedView?: boolean;
  hideHeader?: boolean;
  topTabsSlot?: React.ReactNode;
  onOpenSymbolPage?: () => void;
  impactFilter?: CalendarImpactFilter;
  onChangeImpactFilter?: (filter: CalendarImpactFilter) => void;
}

export const EventCountdownBadge: React.FC<{ timestamp: number; nowSec: number }> = React.memo(
  ({ timestamp, nowSec }) => {
    const cd = useMemo(() => formatEventCountdown(timestamp, nowSec), [timestamp, nowSec]);
    return (
      <span
        className={`text-[10px] font-mono-num font-bold px-2 py-0.5 border rounded-md whitespace-nowrap inline-flex items-center gap-1 leading-none shrink-0 ${
          cd.isPast
            ? 'bg-[#f4efe4] dark:bg-[#201d1a] text-[#716d66] dark:text-[#a69e91] border-[#ded6c5] dark:border-[#302b26]'
            : cd.isUrgent
            ? 'fintech-badge-red'
            : 'bg-[#faf7ef] dark:bg-[#201d1a] text-[#121110] dark:text-[#f5f2eb] border-[#ded6c5] dark:border-[#302b26]'
        }`}
      >
        {cd.isPast ? (
          <CheckCircle2 className="w-2.5 h-2.5 text-[#716d66] dark:text-[#a69e91] shrink-0" />
        ) : (
          <Clock className={`w-2.5 h-2.5 shrink-0 ${cd.isUrgent ? 'text-[#dc2626]' : 'text-[#ea580c]'}`} />
        )}
        <span>{cd.shortText && cd.isPast && !cd.shortText.includes('Rilis') ? cd.shortText : cd.text}</span>
      </span>
    );
  }
);
EventCountdownBadge.displayName = 'EventCountdownBadge';

export interface EconomicEventCardProps {
  ev: EconomicEvent;
  isExpanded: boolean;
  nowSec: number;
  currentSymbol: SymbolInfo;
  showPairBadge?: boolean;
  onToggleExpand: (id: string) => void;
}

export const EconomicEventCard: React.FC<EconomicEventCardProps> = React.memo(
  ({
    ev,
    isExpanded,
    nowSec,
    currentSymbol,
    showPairBadge = false,
    onToggleExpand,
  }) => {
    const wibInfo = useMemo(() => formatEventTime(ev.date, 'WIB'), [ev.date]);
    const utcInfo = useMemo(() => formatEventTime(ev.date, 'UTC'), [ev.date]);
    const isTopImpact = useMemo(() => isTopMonthlyImpactEvent(ev), [ev]);
    const isPairRelevant = useMemo(() => matchesPair(ev, currentSymbol.code), [ev, currentSymbol.code]);
    const impactBucket = useMemo(() => getEventImpactBucket(ev), [ev]);

    const [aiTrigger, setAiTrigger] = useState(0);

    useEffect(() => {
      if (!isExpanded) return;
      const handleUpdate = () => {
        setAiTrigger((prev) => prev + 1);
      };
      window.addEventListener('masterfx_prexzy_event_update', handleUpdate);
      return () => window.removeEventListener('masterfx_prexzy_event_update', handleUpdate);
    }, [isExpanded]);

    const aiAnalysis = useMemo(() => {
      if (!isExpanded) return null;
      return getPrexzyEventAnalysis(
        {
          title: ev.title,
          country: ev.country,
          currency: ev.currency,
          actual: ev.actual !== null && ev.actual !== undefined ? String(ev.actual) : null,
          forecast: ev.forecast !== null && ev.forecast !== undefined ? String(ev.forecast) : null,
          previous: ev.previous !== null && ev.previous !== undefined ? String(ev.previous) : null,
          unit: ev.unit,
          timeStr: wibInfo.timeStr,
        },
        currentSymbol,
        () => setAiTrigger((prev) => prev + 1)
      );
    }, [isExpanded, ev, currentSymbol, wibInfo.timeStr, aiTrigger]);

    const impact = ev.marketImpact;
    const hasActual = ev.actual !== null && ev.actual !== undefined && String(ev.actual).trim() !== '';

    let actualBoxClass =
      'bg-[#f4efe4] dark:bg-[#201d1a] text-[#121110] dark:text-[#f5f2eb] border-[#e5ded1] dark:border-[#302b26]';
    let actualValueClass = 'text-[#121110] dark:text-[#f5f2eb]';
    let actualBadgeText = '';

    if (hasActual && impact) {
      if (impact.status === 'beat') {
        actualBoxClass =
          'fintech-badge-green';
        actualValueClass = 'text-[#059669] dark:text-[#34d399] font-black';
        actualBadgeText = 'TINGGI';
      } else if (impact.status === 'miss') {
        actualBoxClass =
          'fintech-badge-red';
        actualValueClass = 'text-[#dc2626] dark:text-[#f87171] font-black';
        actualBadgeText = 'RENDAH';
      } else if (impact.status === 'in_line') {
        actualBoxClass =
          'bg-[#f4efe4] dark:bg-[#201d1a] border-[#ded6c5] dark:border-[#302b26] text-[#121110] dark:text-[#f5f2eb]';
        actualValueClass = 'text-[#121110] dark:text-[#f5f2eb] font-black';
        actualBadgeText = 'SESUAI';
      }
    }

    return (
      <div
        id={`event_card_modal_${ev.id}`}
        className={`relative rounded-2xl transition-all duration-150 select-none ${
          isExpanded
            ? 'fintech-card border-[#ea580c] ring-1 ring-[#ea580c]/20'
            : isTopImpact
            ? 'fintech-card border-[#ea580c]/70'
            : 'fintech-card hover:border-[#ea580c]/40'
        }`}
      >
        <div
          role="button"
          tabIndex={0}
          aria-expanded={isExpanded}
          onClick={() => onToggleExpand(ev.id)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onToggleExpand(ev.id);
            }
          }}
          className="px-3.5 py-3 cursor-pointer flex flex-col gap-2.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c]/50 rounded-2xl"
        >
          {/* Symmetrical Event Card Header Row */}
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-lg fintech-subcard flex items-center justify-center shrink-0">
                <CountryFlagIcon
                  country={ev.country}
                  size={14}
                  className="rounded-[2px] shrink-0"
                />
              </div>
              <div className="min-w-0 flex-1">
                <h4
                  className={`font-bold text-[12.5px] sm:text-[13.5px] text-[#121110] dark:text-[#f5f2eb] leading-snug tracking-tight font-mono-num ${
                    isExpanded ? '' : 'line-clamp-2'
                  }`}
                >
                  {ev.title}
                </h4>
                <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91] whitespace-nowrap truncate">
                  <span
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      isTopImpact || impactBucket === 'high'
                        ? 'bg-[#dc2626]'
                        : impactBucket === 'medium'
                          ? 'bg-[#d97706]'
                          : 'bg-[#716d66]'
                    }`}
                  />
                  <span className="tabular-nums">{wibInfo.timeStr} WIB</span>
                  <span className="opacity-50">·</span>
                  <span className="uppercase">{ev.currency || ev.country}</span>
                  {hasActual && (
                    <>
                      <span className="opacity-50">·</span>
                      <span className="font-bold text-[#121110] dark:text-[#f5f2eb] tabular-nums">
                        {ev.actual}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <EventCountdownBadge timestamp={ev.timestamp} nowSec={nowSec} />
              <ChevronDown
                className={`w-3.5 h-3.5 text-[#716d66] dark:text-[#a69e91] shrink-0 transition-transform duration-150 ${
                  isExpanded ? 'rotate-180 text-[#ea580c] dark:text-[#fb923c]' : ''
                }`}
              />
            </div>
          </div>

          {/* Full Release Data & Analysis (Visible when card is clicked/expanded) */}
          {isExpanded && (
            <div className="pt-2.5 border-t border-[#121110]/10 dark:border-[#f5f2eb]/10 flex flex-col gap-2.5">
              {/* Meta Row: Currency + Dual Time (WIB · UTC) + Impact + Optional Pair Badge */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                  <div className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#f4efe4] dark:bg-[#201d1a] border border-[#ded6c5] dark:border-[#302b26] rounded-md font-bold text-[10.5px] text-[#121110] dark:text-[#f5f2eb] font-mono-num uppercase shrink-0">
                    <span>{ev.currency || ev.country}</span>
                  </div>

                  <div className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#f4efe4] dark:bg-[#201d1a] border border-[#ded6c5] dark:border-[#302b26] rounded-md font-mono-num text-[11px] font-bold text-[#121110] dark:text-[#f5f2eb] shrink-0 whitespace-nowrap">
                    <span>{wibInfo.timeStr}</span>
                    <span className="text-[9px] font-semibold text-[#716d66] dark:text-[#a69e91] uppercase">WIB</span>
                    <span className="text-[#ded6c5] dark:text-[#544d42] mx-0.5">·</span>
                    <span>{utcInfo.timeStr}</span>
                    <span className="text-[9px] font-semibold text-[#716d66] dark:text-[#a69e91] uppercase">UTC</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {isTopImpact ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9.5px] font-black font-mono-num bg-[#ea580c] text-[#faf7ef] uppercase shrink-0 leading-none">
                      <Flame className="w-2.5 h-2.5" />
                      <span>TOP BULANAN</span>
                    </span>
                  ) : impactBucket === 'high' ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[9.5px] font-bold font-mono-num fintech-badge-red uppercase shrink-0 leading-none">
                      HIGH
                    </span>
                  ) : impactBucket === 'medium' ? (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[9.5px] font-bold font-mono-num fintech-badge-amber uppercase shrink-0 leading-none">
                      MEDIUM
                    </span>
                  ) : (
                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[9.5px] font-bold font-mono-num bg-[#f2ede2] dark:bg-[#201d1a] text-[#716d66] dark:text-[#a69e91] border border-[#ded6c5] dark:border-[#302b26] uppercase shrink-0 leading-none">
                      LOW
                    </span>
                  )}

                  {showPairBadge && isPairRelevant && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9.5px] font-black font-mono-num fintech-badge uppercase shrink-0 leading-none">
                      <PairIcon symbol={currentSymbol} customSize={12} variant="single" className="shrink-0" />
                      <span>{currentSymbol.code}</span>
                    </span>
                  )}
                </div>
              </div>

              {/* Symmetrical 3-Column Metrics Grid (Aktual | Konsensus | Sebelumnya) */}
              <div className="grid grid-cols-3 gap-1.5 text-center font-mono-num text-[11px]">
                <div className={`p-2 border rounded-xl flex flex-col justify-center ${actualBoxClass}`}>
                  <span className="block text-[9px] uppercase font-bold text-[#716d66] dark:text-[#a69e91] mb-0.5">
                    Aktual
                  </span>
                  <span className={`text-xs ${actualValueClass}`}>
                    {hasActual ? ev.actual : '—'}
                  </span>
                  {actualBadgeText && (
                    <span className="block text-[8.5px] mt-0.5 font-black uppercase tracking-wide">
                      {actualBadgeText}
                    </span>
                  )}
                </div>

                <div className="p-2 fintech-subcard rounded-xl text-[#121110] dark:text-[#f5f2eb] flex flex-col justify-center">
                  <span className="block text-[9px] uppercase font-bold text-[#716d66] dark:text-[#a69e91] mb-0.5">
                    Konsensus
                  </span>
                  <span className="font-extrabold text-xs">
                    {ev.forecast !== null && ev.forecast !== undefined && String(ev.forecast).trim() !== ''
                      ? ev.forecast
                      : '—'}
                  </span>
                </div>

                <div className="p-2 fintech-subcard rounded-xl text-[#121110] dark:text-[#f5f2eb] flex flex-col justify-center">
                  <span className="block text-[9px] uppercase font-bold text-[#716d66] dark:text-[#a69e91] mb-0.5">
                    Sebelumnya
                  </span>
                  <span className="font-extrabold text-xs">
                    {ev.previous !== null && ev.previous !== undefined && String(ev.previous).trim() !== ''
                      ? ev.previous
                      : '—'}
                  </span>
                </div>
              </div>

              {/* AI Macro Analysis & Country/Category Footer */}
              <div className="text-xs text-[#716d66] dark:text-[#a69e91] space-y-2">
                <div className="fintech-subcard rounded-xl p-2.5 flex items-stretch gap-2">
                  <span className="w-[3px] rounded-full bg-[#ea580c] shrink-0" />
                  <p className="leading-relaxed text-[11.5px] text-[#121110] dark:text-[#e5ded1] font-sans">
                    {cleanMacroDescription(aiAnalysis?.text || ev.comment) || 'Data rilis makroekonomi resmi.'}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 flex-wrap text-[10px] font-mono-num pt-0.5 text-[#716d66] dark:text-[#a69e91]">
                  <span>
                    Negara: <strong className="text-[#121110] dark:text-[#f5f2eb]">{getCountryName(ev.country)}</strong>
                  </span>
                  <span>
                    Kategori: <strong className="text-[#121110] dark:text-[#f5f2eb]">{getCategoryLabel(ev.category)}</strong>
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }
);
EconomicEventCard.displayName = 'EconomicEventCard';

export const EconomicCalendarModal: React.FC<EconomicCalendarModalProps> = ({
  isOpen,
  onClose,
  currentSymbol,
  events,
  isLoading,
  onRefresh,
  isEmbeddedView = false,
  hideHeader = false,
  topTabsSlot,
  impactFilter: controlledImpactFilter,
  onChangeImpactFilter,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [pairOnly, setPairOnly] = useState(true);
  const [internalImpactFilter, setInternalImpactFilter] = useState<CalendarImpactFilter>(() =>
    getSavedCalendarImpactFilter()
  );
  const impactFilter = controlledImpactFilter ?? internalImpactFilter;

  const [isImpactDropdownOpen, setIsImpactDropdownOpen] = useState(false);
  const impactDropdownRef = useRef<HTMLDivElement>(null);

  const [activeTab, setActiveTab] = useState<CalendarTimeTab>(() => {
    const initialImpact = controlledImpactFilter ?? getSavedCalendarImpactFilter();
    const hasToday = events.some(
      (ev) => matchesImpactFilter(ev, initialImpact) && isEventToday(ev, 'WIB')
    );
    return hasToday ? 'hari_ini' : 'akan_datang';
  });
  const userSelectedTabRef = useRef(false);

  const [visibleLimit, setVisibleLimit] = useState<number>(PAGE_SIZE);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);

  const [expandedEventId, setExpandedEventId] = useState<string | null>(null);
  const [nowSec, setNowSec] = useState<number>(() => Math.floor(Date.now() / 1000));

  useEffect(() => {
    setPairOnly(true);
  }, [currentSymbol.id]);

  // Keep internal state synced if external storage event updates impact filter
  useEffect(() => {
    if (controlledImpactFilter !== undefined) return;
    const handleSync = (e: Event) => {
      const detail = (e as CustomEvent<{ filter?: CalendarImpactFilter }>).detail;
      if (detail?.filter) {
        setInternalImpactFilter(detail.filter);
      } else {
        setInternalImpactFilter(getSavedCalendarImpactFilter());
      }
    };
    window.addEventListener(CALENDAR_IMPACT_CHANGE_EVENT, handleSync);
    return () => window.removeEventListener(CALENDAR_IMPACT_CHANGE_EVENT, handleSync);
  }, [controlledImpactFilter]);

  const handleSelectImpactFilter = useCallback(
    (next: CalendarImpactFilter) => {
      saveCalendarImpactFilter(next);
      if (onChangeImpactFilter) {
        onChangeImpactFilter(next);
      } else {
        setInternalImpactFilter(next);
      }
      setIsImpactDropdownOpen(false);
      setVisibleLimit(PAGE_SIZE);
    },
    [onChangeImpactFilter]
  );

  // Close impact dropdown on outside click or Escape
  useEffect(() => {
    if (!isImpactDropdownOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (
        impactDropdownRef.current &&
        !impactDropdownRef.current.contains(e.target as Node)
      ) {
        setIsImpactDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsImpactDropdownOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isImpactDropdownOpen]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowSec(Math.floor(Date.now() / 1000));
    }, 10000);
    return () => clearInterval(timer);
  }, []);

  // Background auto-sync every 60 seconds
  useEffect(() => {
    if (!isOpen && !isEmbeddedView) return;
    const autoRefreshTimer = setInterval(() => {
      if (onRefresh && !isLoading) {
        onRefresh();
      }
    }, 60000);
    return () => clearInterval(autoRefreshTimer);
  }, [isOpen, isEmbeddedView, onRefresh, isLoading]);

  const matchesSearch = useCallback(
    (ev: EconomicEvent) => {
      const q = deferredSearchQuery.trim().toLowerCase();
      if (!q) return true;
      const title = (ev.title || '').toLowerCase();
      const ctry = (ev.country || '').toLowerCase();
      const curr = (ev.currency || '').toLowerCase();
      const countryName = getCountryName(ev.country).toLowerCase();
      return (
        title.includes(q) ||
        ctry.includes(q) ||
        curr.includes(q) ||
        countryName.includes(q)
      );
    },
    [deferredSearchQuery]
  );

  const matchesTimeTab = useCallback(
    (ev: EconomicEvent, tab: CalendarTimeTab) => {
      if (tab === 'hari_ini' || tab === 'today') return isEventToday(ev, 'WIB');
      if (tab === 'akan_datang' || tab === 'upcoming') return isEventUpcoming(ev, nowSec);
      if (tab === 'sudah_terjadi' || tab === 'past') return isEventPast(ev, nowSec);
      if (tab === 'minggu_ini' || tab === 'this_week') return isEventThisWeek(ev, 'WIB');
      return true;
    },
    [nowSec]
  );

  // Live counts for each Impact option inside the dropdown (scoped by current pairOnly, activeTab, searchQuery)
  const impactCounts = useMemo(() => {
    const counts = { high: 0, medium: 0, low: 0, all: 0 };
    events.forEach((ev) => {
      if (pairOnly && !matchesPair(ev, currentSymbol.code)) return;
      if (!matchesTimeTab(ev, activeTab)) return;
      if (!matchesSearch(ev)) return;
      const bucket = getEventImpactBucket(ev);
      counts[bucket] += 1;
      counts.all += 1;
    });
    return counts;
  }, [events, pairOnly, currentSymbol.code, activeTab, matchesTimeTab, matchesSearch]);

  // Live counts for each Time Filter Tab (scoped by selected impactFilter + pairOnly)
  const tabCounts = useMemo(() => {
    const counts = {
      semua: 0,
      hari_ini: 0,
      akan_datang: 0,
      sudah_terjadi: 0,
      minggu_ini: 0,
    };

    events.forEach((ev) => {
      if (!matchesImpactFilter(ev, impactFilter)) return;
      if (pairOnly && !matchesPair(ev, currentSymbol.code)) return;
      counts.semua += 1;
      if (isEventToday(ev, 'WIB')) counts.hari_ini += 1;
      if (isEventUpcoming(ev, nowSec)) counts.akan_datang += 1;
      if (isEventPast(ev, nowSec)) counts.sudah_terjadi += 1;
      if (isEventThisWeek(ev, 'WIB')) counts.minggu_ini += 1;
    });

    return counts;
  }, [events, impactFilter, pairOnly, currentSymbol.code, nowSec]);

  // Auto-select upcoming if today has 0 events before user manually picks a tab
  useEffect(() => {
    if (userSelectedTabRef.current) return;
    if (activeTab === 'hari_ini' && tabCounts.hari_ini === 0 && tabCounts.akan_datang > 0) {
      setActiveTab('akan_datang');
    } else if (activeTab === 'akan_datang' && tabCounts.akan_datang === 0 && tabCounts.hari_ini > 0) {
      setActiveTab('hari_ini');
    }
  }, [activeTab, tabCounts.hari_ini, tabCounts.akan_datang]);

  const filteredEvents = useMemo(() => {
    const list = events.filter((ev) => {
      if (!matchesImpactFilter(ev, impactFilter)) return false;
      if (pairOnly && !matchesPair(ev, currentSymbol.code)) return false;
      if (!matchesTimeTab(ev, activeTab)) return false;
      if (!matchesSearch(ev)) return false;
      return true;
    });

    // Past events are most helpful newest-first, while upcoming/all remain chronological
    if (activeTab === 'sudah_terjadi' || activeTab === 'past') {
      return [...list].sort((a, b) => b.timestamp - a.timestamp);
    }
    return [...list].sort((a, b) => a.timestamp - b.timestamp);
  }, [events, impactFilter, pairOnly, currentSymbol.code, activeTab, matchesTimeTab, matchesSearch]);

  // Reset pagination to 5 whenever any filter criterion or symbol changes
  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [impactFilter, activeTab, pairOnly, deferredSearchQuery, currentSymbol.id]);

  const visibleEvents = useMemo(() => {
    return filteredEvents.slice(0, visibleLimit);
  }, [filteredEvents, visibleLimit]);

  const hasMoreEvents = visibleEvents.length < filteredEvents.length;

  const groupedEvents = useMemo(() => {
    const groups = groupEventsByDate(visibleEvents, 'WIB');
    if (activeTab === 'sudah_terjadi' || activeTab === 'past') {
      return [...groups].reverse().map((g) => ({
        ...g,
        events: [...g.events].sort((a, b) => b.timestamp - a.timestamp),
      }));
    }
    return groups;
  }, [visibleEvents, activeTab]);

  const loadMoreEvents = useCallback(() => {
    setVisibleLimit((prev) => {
      if (prev >= filteredEvents.length) return prev;
      return Math.min(filteredEvents.length, prev + PAGE_SIZE);
    });
  }, [filteredEvents.length]);

  // Infinite scroll via IntersectionObserver + scroll bottom check
  useEffect(() => {
    if (!hasMoreEvents) return;
    const sentinel = loadMoreSentinelRef.current;
    const root = scrollContainerRef.current;
    if (!sentinel || !root || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMoreEvents();
        }
      },
      {
        root,
        rootMargin: '120px 0px',
        threshold: 0.01,
      }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreEvents, loadMoreEvents, visibleEvents.length]);

  const handleScrollContainer = useCallback(() => {
    if (!hasMoreEvents) return;
    const el = scrollContainerRef.current;
    if (!el) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 100) {
      loadMoreEvents();
    }
  }, [hasMoreEvents, loadMoreEvents]);

  const handleToggleExpand = useCallback((id: string) => {
    setExpandedEventId((prev) => (prev === id ? null : id));
  }, []);

  const handleSelectTimeTab = useCallback((tab: CalendarTimeTab) => {
    userSelectedTabRef.current = true;
    setActiveTab(tab);
  }, []);

  const activeImpactOption =
    IMPACT_OPTIONS.find((opt) => opt.id === impactFilter) || IMPACT_OPTIONS[0];

  if (!isOpen && !isEmbeddedView) return null;

  const content = (
    <div
      id="economic_calendar_page"
      ref={scrollContainerRef}
      onScroll={handleScrollContainer}
      className={
        isEmbeddedView
          ? "w-full h-full flex flex-col bg-[#f6f2e9] dark:bg-[#0f0e0d] text-[#121110] dark:text-[#f5f2eb] overflow-y-auto overscroll-y-contain select-none font-['Plus_Jakarta_Sans',sans-serif] relative"
          : "fixed inset-0 z-[85] bg-[#f6f2e9] dark:bg-[#0f0e0d] text-[#121110] dark:text-[#f5f2eb] flex flex-col w-full h-full overflow-y-auto overscroll-y-contain select-none will-change-transform font-['Plus_Jakarta_Sans',sans-serif]"
      }
      style={{
        WebkitOverflowScrolling: 'touch',
        touchAction: 'pan-y',
      }}
    >
      {/* Background Institutional Ledger Lines Texture */}
      <div className="absolute inset-0 pointer-events-none opacity-15 dark:opacity-5 editorial-ledger-lines z-0" />

      {/* Header (Standalone Modal Mode - Floating Split Capsules) */}
      {!hideHeader && (
        <header className="pointer-events-none fixed top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none max-w-4xl lg:max-w-6xl mx-auto w-full flex items-center justify-between gap-2 sm:gap-3">
            {/* Left Floating Capsule */}
            <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0">
              <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
                <Calendar className="w-[18px] h-[18px]" />
              </div>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                  JADWAL RILIS MAKRO
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#121110] dark:text-[#f5f2eb] tracking-tight uppercase truncate leading-tight">
                  KALENDER EKONOMI
                </h1>
              </div>
            </div>

            {!isEmbeddedView && onClose && (
              <button
                type="button"
                onClick={onClose}
                className="pointer-events-auto relative w-[50px] h-[50px] shrink-0 rounded-full fintech-capsule flex items-center justify-center hover:bg-[#ea580c] hover:border-[#ea580c] hover:text-[#faf7ef] text-[#121110] dark:text-[#f5f2eb] transition-all cursor-pointer active:scale-95"
                title="Tutup Kalender"
                aria-label="Tutup Kalender"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </header>
      )}

      {/* Symmetrical Filter Controls Card */}
      <div className={`px-3 sm:px-6 ${hideHeader && topTabsSlot ? 'pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(68px+max(10px,env(safe-area-inset-top,10px)))]' : hideHeader ? 'pt-[calc(106px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(112px+max(10px,env(safe-area-inset-top,10px)))]' : 'pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))]'} shrink-0 relative z-20`}>
        {topTabsSlot && (
          <div className="max-w-4xl lg:max-w-6xl mx-auto w-full mb-3.5 sm:mb-4">{topTabsSlot}</div>
        )}
        <div className="max-w-4xl lg:max-w-6xl mx-auto w-full p-3 sm:p-3.5 fintech-card rounded-2xl space-y-2.5">
          {/* Row 1: Search Input + Impact Filter Dropdown Side-by-Side */}
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-stretch gap-2">
            <div className="relative min-w-0">
              <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#716d66] dark:text-[#a69e91] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="input_calendar_search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari rilis (NFP, CPI)..."
                className="w-full h-[38px] fintech-input rounded-lg pl-8 sm:pl-9 pr-7 text-xs sm:text-sm text-[#121110] dark:text-[#f5f2eb] placeholder-[#716d66] dark:placeholder-[#716d66] focus:outline-none focus:border-[#ea580c] transition-all font-medium"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Hapus pencarian"
                  className="w-7 h-7 rounded-md flex items-center justify-center text-[#716d66] hover:text-[#121110] dark:hover:text-[#f5f2eb] absolute right-1 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Impact Filter Selector directly next to Search */}
            <div ref={impactDropdownRef} className="relative shrink-0">
              <button
                id="btn_calendar_impact_filter"
                type="button"
                aria-haspopup="listbox"
                aria-expanded={isImpactDropdownOpen}
                onClick={() => setIsImpactDropdownOpen((prev) => !prev)}
                className={`h-[38px] min-w-[104px] sm:min-w-[126px] px-2.5 sm:px-3 border rounded-lg flex items-center justify-between gap-2 text-xs font-mono-num font-black uppercase tracking-tight cursor-pointer transition-all ${
                  isImpactDropdownOpen
                    ? BTN_ACTIVE_FINTECH
                    : 'fintech-pill-inactive'
                }`}
              >
                <span className="inline-flex items-center gap-1.5 sm:gap-2 min-w-0">
                  <span className={`w-2.5 h-2.5 rounded-[4px] shrink-0 ${activeImpactOption.swatchClass}`} />
                  <span className="truncate">{activeImpactOption.label}</span>
                </span>
                {isImpactDropdownOpen ? (
                  <ChevronUp className="w-3.5 h-3.5 shrink-0 text-current" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 shrink-0 opacity-75" />
                )}
              </button>

              {isImpactDropdownOpen && (
                <div
                  role="listbox"
                  aria-label="Pilih tingkat dampak"
                  className="absolute right-0 top-full mt-1 w-[178px] z-50 fintech-popover rounded-xl overflow-hidden divide-y divide-[#e5ded1] dark:divide-[#302b26]"
                >
                  {IMPACT_OPTIONS.map((opt) => {
                    const isSelected = impactFilter === opt.id;
                    const count = impactCounts[opt.id];
                    return (
                      <button
                        key={opt.id}
                        id={`btn_calendar_impact_option_${opt.id}`}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onClick={() => handleSelectImpactFilter(opt.id)}
                        className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-xs font-mono-num uppercase cursor-pointer transition-colors bg-transparent ${
                          isSelected
                            ? `${BTN_TAB_ACTIVE_FINTECH} font-black`
                            : 'hover:text-[#ea580c] dark:hover:text-[#fb923c] text-[#121110] dark:text-[#f5f2eb] font-bold'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2">
                          <span className={`w-2.5 h-2.5 rounded-[4px] shrink-0 ${opt.swatchClass}`} />
                          <span>{opt.label}</span>
                        </span>
                        <span
                          className={`text-[11px] font-bold ${
                            isSelected
                              ? 'text-[#ea580c] dark:text-[#fb923c]'
                              : 'text-[#716d66] dark:text-[#a69e91]'
                          }`}
                        >
                          {isLoading && events.length === 0 ? (
                            <SkeletonLine className="h-3 w-5 inline-block align-middle" />
                          ) : (
                            count
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Row 2: Compact Symmetrical Time Filter Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar sm:grid sm:grid-cols-5 text-[10px]">
            <button
              id="btn_calendar_tab_hari_ini"
              type="button"
              onClick={() => handleSelectTimeTab('hari_ini')}
              className={`h-[30px] px-2.5 sm:px-2 border rounded-lg font-bold uppercase transition-colors cursor-pointer flex items-center justify-center gap-1.5 font-mono-num whitespace-nowrap shrink-0 sm:shrink ${
                activeTab === 'hari_ini'
                  ? BTN_ACTIVE_FINTECH
                  : 'fintech-pill-inactive'
              }`}
            >
              <span>Hari Ini</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-bold leading-none tabular-nums inline-flex items-center justify-center ${
                  activeTab === 'hari_ini'
                    ? 'bg-[#c2410c] text-[#faf7ef]'
                    : 'bg-[#e5ded1] dark:bg-[#2a2621] text-[#121110] dark:text-[#f5f2eb]'
                }`}
              >
                {isLoading && events.length === 0 ? <SkeletonLine className="h-2.5 w-4" /> : tabCounts.hari_ini}
              </span>
            </button>

            <button
              id="btn_calendar_tab_akan_datang"
              type="button"
              onClick={() => handleSelectTimeTab('akan_datang')}
              className={`h-[30px] px-2.5 sm:px-2 border rounded-lg font-bold uppercase transition-colors cursor-pointer flex items-center justify-center gap-1.5 font-mono-num whitespace-nowrap shrink-0 sm:shrink ${
                activeTab === 'akan_datang'
                  ? BTN_ACTIVE_FINTECH
                  : 'fintech-pill-inactive'
              }`}
            >
              <span>Akan Datang</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-bold leading-none tabular-nums inline-flex items-center justify-center ${
                  activeTab === 'akan_datang'
                    ? 'bg-[#c2410c] text-[#faf7ef]'
                    : 'bg-[#e5ded1] dark:bg-[#2a2621] text-[#121110] dark:text-[#f5f2eb]'
                }`}
              >
                {isLoading && events.length === 0 ? <SkeletonLine className="h-2.5 w-4" /> : tabCounts.akan_datang}
              </span>
            </button>

            <button
              id="btn_calendar_tab_minggu_ini"
              type="button"
              onClick={() => handleSelectTimeTab('minggu_ini')}
              className={`h-[30px] px-2.5 sm:px-2 border rounded-lg font-bold uppercase transition-colors cursor-pointer flex items-center justify-center gap-1.5 font-mono-num whitespace-nowrap shrink-0 sm:shrink ${
                activeTab === 'minggu_ini'
                  ? BTN_ACTIVE_FINTECH
                  : 'fintech-pill-inactive'
              }`}
            >
              <span>Minggu Ini</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-bold leading-none tabular-nums inline-flex items-center justify-center ${
                  activeTab === 'minggu_ini'
                    ? 'bg-[#c2410c] text-[#faf7ef]'
                    : 'bg-[#e5ded1] dark:bg-[#2a2621] text-[#121110] dark:text-[#f5f2eb]'
                }`}
              >
                {isLoading && events.length === 0 ? <SkeletonLine className="h-2.5 w-4" /> : tabCounts.minggu_ini}
              </span>
            </button>

            <button
              id="btn_calendar_tab_sudah_terjadi"
              type="button"
              onClick={() => handleSelectTimeTab('sudah_terjadi')}
              className={`h-[30px] px-2.5 sm:px-2 border rounded-lg font-bold uppercase transition-colors cursor-pointer flex items-center justify-center gap-1.5 font-mono-num whitespace-nowrap shrink-0 sm:shrink ${
                activeTab === 'sudah_terjadi'
                  ? BTN_ACTIVE_FINTECH
                  : 'fintech-pill-inactive'
              }`}
            >
              <span>Sudah Terjadi</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-bold leading-none tabular-nums inline-flex items-center justify-center ${
                  activeTab === 'sudah_terjadi'
                    ? 'bg-[#c2410c] text-[#faf7ef]'
                    : 'bg-[#e5ded1] dark:bg-[#2a2621] text-[#121110] dark:text-[#f5f2eb]'
                }`}
              >
                {isLoading && events.length === 0 ? <SkeletonLine className="h-2.5 w-4" /> : tabCounts.sudah_terjadi}
              </span>
            </button>

            <button
              id="btn_calendar_tab_semua"
              type="button"
              onClick={() => handleSelectTimeTab('semua')}
              className={`h-[30px] px-2.5 sm:px-2 border rounded-lg font-bold uppercase transition-colors cursor-pointer flex items-center justify-center gap-1.5 font-mono-num whitespace-nowrap shrink-0 sm:shrink ${
                activeTab === 'semua'
                  ? BTN_ACTIVE_FINTECH
                  : 'fintech-pill-inactive'
              }`}
            >
              <span>Semua</span>
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-bold leading-none tabular-nums inline-flex items-center justify-center ${
                  activeTab === 'semua'
                    ? 'bg-[#c2410c] text-[#faf7ef]'
                    : 'bg-[#e5ded1] dark:bg-[#2a2621] text-[#121110] dark:text-[#f5f2eb]'
                }`}
              >
                {isLoading && events.length === 0 ? <SkeletonLine className="h-2.5 w-4" /> : tabCounts.semua}
              </span>
            </button>
          </div>

          {/* Row 3: Total & Visible Count Summary on Left | Symmetrical Pair Toggle on Right */}
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <div className="flex items-center gap-2 min-w-0 font-mono-num text-[10.5px] sm:text-[11px] font-bold uppercase tracking-wide text-[#716d66] dark:text-[#a69e91]">
              <span className={`w-2 h-2 rounded-full bg-[#ea580c] shrink-0 ${isLoading ? 'animate-pulse' : ''}`} />
              {isLoading && filteredEvents.length === 0 ? (
                <SkeletonLine className="h-3.5 w-32" accent />
              ) : (
                <span className="truncate">
                  TOTAL: <strong className="text-[#121110] dark:text-[#f5f2eb] font-black">{filteredEvents.length}</strong> RILIS
                  <span className="mx-1.5 opacity-60">·</span>
                  TAMPIL <strong className="text-[#ea580c] dark:text-[#fb923c] font-black">{visibleEvents.length}</strong>
                </span>
              )}
            </div>

            <button
              id="btn_calendar_pair_toggle"
              type="button"
              onClick={() => setPairOnly((prev) => !prev)}
              title={
                pairOnly
                  ? `Menampilkan pair ${currentSymbol.code} — klik untuk semua pair`
                  : `Menampilkan semua pair — klik untuk filter ${currentSymbol.code}`
              }
              className={`h-[30px] px-2.5 text-[11px] font-bold border rounded-lg uppercase flex items-center gap-1.5 transition-all cursor-pointer shrink-0 font-mono-num ${
                pairOnly
                  ? 'fintech-pill-inactive'
                  : BTN_ACTIVE_FINTECH
              }`}
            >
              {pairOnly ? (
                <>
                  <PairIcon symbol={currentSymbol} customSize={15} variant="single" className="shrink-0" />
                  <span className="font-black tracking-tight">{currentSymbol.code}</span>
                </>
              ) : (
                <>
                  <Globe className="w-3.5 h-3.5 shrink-0" />
                  <span>Semua Pair</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Main List (Progressive 5-item render with infinite scroll expansion) */}
      <div
        className={`max-w-4xl lg:max-w-6xl mx-auto w-full px-3 sm:px-6 pt-3.5 sm:pt-4 space-y-4 bg-transparent relative z-10 ${
          isEmbeddedView ? 'pb-24 sm:pb-24' : 'pb-10'
        }`}
      >
        {isLoading && filteredEvents.length === 0 ? (
          <CalendarListSkeleton count={6} />
        ) : filteredEvents.length === 0 ? (
          <div className="p-10 sm:p-12 text-center rounded-2xl fintech-card text-[#716d66] dark:text-[#a69e91]">
            <Calendar className="w-8 h-8 mx-auto mb-2 text-[#ea580c] opacity-70" />
            <p className="text-xs font-black uppercase font-mono-num text-[#121110] dark:text-[#f5f2eb] mb-1">
              Tidak ada rilis data untuk filter ini
            </p>
            <p className="text-[11px] text-[#716d66] dark:text-[#a69e91] max-w-sm mx-auto">
              {pairOnly
                ? `Coba matikan filter khusus pair ${currentSymbol.code} atau pilih tingkat dampak lainnya.`
                : 'Ganti tab waktu, tingkat dampak, atau kata kunci pencarian Anda.'}
            </p>
            <div className="mt-3 flex items-center justify-center gap-2 flex-wrap">
              {pairOnly && (
                <button
                  type="button"
                  onClick={() => setPairOnly(false)}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-black uppercase font-mono-num cursor-pointer transition-all ${BTN_PRIMARY_FINTECH}`}
                >
                  TAMPILKAN SEMUA PAIR
                </button>
              )}
              {impactFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => handleSelectImpactFilter('all')}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-black uppercase font-mono-num cursor-pointer transition-all ${BTN_PRIMARY_FINTECH}`}
                >
                  LIHAT SEMUA IMPACT
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {groupedEvents.map((group) => (
              <div key={group.dateKey} className="space-y-2.5">
                {/* Date Group Bar */}
                <div
                  className={`sticky ${
                    hideHeader && !topTabsSlot ? 'top-[116px] sm:top-[122px]' : 'top-[74px] sm:top-[78px]'
                  } z-10 flex items-center justify-between gap-2 py-2 px-3 fintech-subcard rounded-xl`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <Calendar className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                    <span className="capitalize text-[11px] sm:text-xs font-black font-mono-num text-[#121110] dark:text-[#f5f2eb] tracking-tight truncate">
                      {group.dateFormatted}
                    </span>
                    {group.isToday && (
                      <span className="px-1.5 py-0.5 rounded-md text-[9px] font-black font-mono-num bg-[#ea580c] text-[#faf7ef] uppercase leading-none whitespace-nowrap shrink-0">
                        HARI INI
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] font-mono-num font-bold text-[#716d66] dark:text-[#a69e91] whitespace-nowrap shrink-0 tabular-nums">
                    {group.events?.length || 0} RILIS
                  </span>
                </div>

                {/* Events for this specific date */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 items-start">
                  {(group.events || []).map((ev) => (
                    <EconomicEventCard
                      key={ev.id}
                      ev={ev}
                      isExpanded={expandedEventId === ev.id}
                      nowSec={nowSec}
                      currentSymbol={currentSymbol}
                      showPairBadge={!pairOnly}
                      onToggleExpand={handleToggleExpand}
                    />
                  ))}
                </div>
              </div>
            ))}

            {/* Progressive Scroll Sentinel & Manual Fallback */}
            {hasMoreEvents && (
              <div
                ref={loadMoreSentinelRef}
                className="pt-2 pb-1 flex flex-col items-center justify-center gap-2"
              >
                <button
                  type="button"
                  onClick={loadMoreEvents}
                  className="px-4 py-2 rounded-xl fintech-pill-inactive text-[10.5px] font-mono-num font-bold uppercase hover:text-[#ea580c] cursor-pointer transition-colors"
                >
                  Scroll untuk muat {Math.min(PAGE_SIZE, filteredEvents.length - visibleEvents.length)} rilis berikutnya · ({filteredEvents.length - visibleEvents.length} tersisa)
                </button>
              </div>
            )}
          </>
        )}

        <div className="h-4 pointer-events-none shrink-0" />
      </div>
    </div>
  );

  if (isEmbeddedView) {
    return content;
  }

  return (
    <motion.div
      initial={{ x: '100%', opacity: 0.95 }}
      animate={{ x: '0%', opacity: 1 }}
      exit={{ x: '100%', opacity: 0.95 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-50"
    >
      {content}
    </motion.div>
  );
};
