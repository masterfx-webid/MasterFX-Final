import React, { useState, useEffect } from 'react';
import { CalendarImpactFilter, EconomicEvent, SymbolInfo } from '../types';
import { NewsView } from './NewsView';
import { EconomicCalendarModal } from './EconomicCalendarModal';
import { LiveTvView } from './LiveTvView';
import { PairIcon } from './PairIcon';
import { GlobalMenuButton } from './GlobalNavMenu';
import { Newspaper, Calendar, Tv, Flame } from 'lucide-react';

export type NewsHubSubTab = 'news' | 'calendar' | 'tv';

export interface NewsHubViewProps {
  activeSubTab: NewsHubSubTab;
  onSelectSubTab: (subTab: NewsHubSubTab) => void;
  isActiveRootTab: boolean;
  isPausedOverlays?: boolean;
  currentSymbol: SymbolInfo;
  onOpenSymbolPage: () => void;
  economicEvents: EconomicEvent[];
  isCalendarLoading: boolean;
  onRefreshCalendar: () => void;
  calendarLastUpdated: Date | null;
  calendarImpactFilter: CalendarImpactFilter;
  onChangeCalendarImpactFilter: (filter: CalendarImpactFilter) => void;
  livePrice: number | null;
  onNavigateToChart: () => void;
  deepLinkArticleRequest?: {
    id?: string;
    storyPath?: string;
    title?: string;
    nonce: number;
  } | null;
}

const SUB_TABS: Array<{
  id: NewsHubSubTab;
  label: string;
  eyebrow: string;
  heading: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'news',
    label: 'Berita',
    eyebrow: 'BERITA PASAR',
    heading: 'BERITA PASAR GLOBAL',
    icon: Newspaper,
  },
  {
    id: 'calendar',
    label: 'Kalender',
    eyebrow: 'JADWAL RILIS MAKRO',
    heading: 'KALENDER EKONOMI',
    icon: Calendar,
  },
  {
    id: 'tv',
    label: 'TV',
    eyebrow: 'STREAMING RESMI',
    heading: 'SIARAN TV',
    icon: Tv,
  },
];

export const NewsHubView: React.FC<NewsHubViewProps> = React.memo(({
  activeSubTab,
  onSelectSubTab,
  isActiveRootTab,
  isPausedOverlays = false,
  currentSymbol,
  onOpenSymbolPage,
  economicEvents,
  isCalendarLoading,
  onRefreshCalendar,
  calendarLastUpdated,
  calendarImpactFilter,
  onChangeCalendarImpactFilter,
  livePrice,
  onNavigateToChart,
  deepLinkArticleRequest = null,
}) => {
  const activeMeta = SUB_TABS.find((t) => t.id === activeSubTab) || SUB_TABS[0];
  const [visitedSubTabs, setVisitedSubTabs] = useState<Set<NewsHubSubTab>>(
    () => new Set([activeSubTab])
  );

  useEffect(() => {
    setVisitedSubTabs((prev) => {
      if (prev.has(activeSubTab)) return prev;
      const next = new Set(prev);
      next.add(activeSubTab);
      return next;
    });
  }, [activeSubTab]);

  const triggerHaptic = () => {
    try {
      if (typeof window !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(8);
      }
    } catch {
      // ignore
    }
  };

  const segmentedTabsBar = (
    <div
      role="tablist"
      aria-label="Kategori News"
      className="flex items-center border-b border-[#e5e5e5] dark:border-[#2a2e39]"
    >
      {SUB_TABS.map((tab) => {
        const Icon = tab.icon;
        const isSelected = activeSubTab === tab.id;

        return (
          <button
            key={tab.id}
            id={`btn_news_subtab_${tab.id}`}
            type="button"
            role="tab"
            aria-selected={isSelected}
            onClick={() => {
              triggerHaptic();
              onSelectSubTab(tab.id);
            }}
            className={`relative flex-1 py-2.5 px-2 text-xs font-bold whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center gap-1.5 min-w-0 ${
              isSelected
                ? 'text-[#ea580c] dark:text-[#fb923c]'
                : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0 text-current" />
            <span className="whitespace-nowrap font-sans font-bold">
              {tab.label}
            </span>
            {tab.id === 'tv' && (
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full shrink-0 bg-[#059669] dark:bg-[#34d399]"
              />
            )}
            {isSelected && (
              <span className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <div
      id="news_hub_view"
      translate="no"
      className="w-full h-full flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] overflow-hidden font-['Plus_Jakarta_Sans',sans-serif] notranslate relative"
    >
      {/* Floating Split-Capsule Header (only top bar stays fixed; tabs scroll with content) */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-4xl lg:max-w-6xl mx-auto w-full flex items-center justify-between gap-2 sm:gap-3">
          {/* Left Floating Capsule */}
          <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0">
            <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
              {activeSubTab === 'tv' ? (
                <Tv className="w-[18px] h-[18px]" />
              ) : activeSubTab === 'calendar' ? (
                <Calendar className="w-[18px] h-[18px]" />
              ) : (
                <Flame className="w-[18px] h-[18px]" />
              )}
            </div>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                {activeMeta.eyebrow}
              </span>
              <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#131722] dark:text-[#e5e5e5] tracking-tight uppercase truncate leading-tight">
                {activeMeta.heading}
              </h1>
            </div>
          </div>

          {/* Right Floating Capsules: Symbol Switcher */}
          <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenSymbolPage}
              className="relative h-[50px] shrink-0 rounded-full fintech-capsule px-3.5 sm:px-4 flex items-center gap-1.5 active:scale-95 text-[#131722] dark:text-[#e5e5e5] transition-colors cursor-pointer text-xs font-bold uppercase font-mono-num"
              title="Ganti Pasangan Pasar"
            >
              <PairIcon symbol={currentSymbol} size="sm" variant="single" className="shrink-0" />
              <span className="text-[#ea580c] dark:text-[#fb923c] font-black">
                {currentSymbol.code}
              </span>
              <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] hidden sm:inline">
                ({currentSymbol.nameId || currentSymbol.name})
              </span>
            </button>
            <GlobalMenuButton id="btn_news_hamburger_menu" variant="capsule" />
          </div>
        </div>
      </header>

      {/* Active Sub-Tab Content Area — keep visited sub-tabs warm in DOM like native Android tabs */}
      <div className="flex-1 min-h-0 relative overflow-hidden">
        {visitedSubTabs.has('news') && (
          <div
            className={`w-full h-full relative overflow-hidden flex flex-col ${
              isActiveRootTab && activeSubTab === 'news' ? '' : 'hidden'
            }`}
          >
            <NewsView
              currentSymbol={currentSymbol}
              onOpenSymbolPage={onOpenSymbolPage}
              hideHeader={true}
              topTabsSlot={segmentedTabsBar}
              deepLinkArticleRequest={deepLinkArticleRequest}
            />
          </div>
        )}

        {visitedSubTabs.has('calendar') && (
          <div
            className={`w-full h-full relative overflow-hidden flex flex-col ${
              isActiveRootTab && activeSubTab === 'calendar' ? '' : 'hidden'
            }`}
          >
            <EconomicCalendarModal
              isOpen={isActiveRootTab && activeSubTab === 'calendar'}
              isEmbeddedView={true}
              hideHeader={true}
              topTabsSlot={segmentedTabsBar}
              onClose={onNavigateToChart}
              currentSymbol={currentSymbol}
              events={economicEvents}
              isLoading={isCalendarLoading}
              onRefresh={onRefreshCalendar}
              lastUpdated={calendarLastUpdated}
              onOpenSymbolPage={onOpenSymbolPage}
              impactFilter={calendarImpactFilter}
              onChangeImpactFilter={onChangeCalendarImpactFilter}
            />
          </div>
        )}

        {/* Keep LiveTvView mounted so HLS stream state & channel cache persist, while pausing cleanly when hidden */}
        <div
          className={`w-full h-full relative overflow-hidden flex flex-col ${
            isActiveRootTab && activeSubTab === 'tv' ? '' : 'hidden'
          }`}
        >
          <LiveTvView
            isActiveTab={isActiveRootTab && activeSubTab === 'tv' && !isPausedOverlays}
            currentSymbol={currentSymbol}
            livePrice={livePrice}
            onNavigateToChart={onNavigateToChart}
            onNavigateToNews={() => onSelectSubTab('news')}
            onNavigateToCalendar={() => onSelectSubTab('calendar')}
            hideHeader={true}
            topTabsSlot={segmentedTabsBar}
          />
        </div>
      </div>
    </div>
  );
});

NewsHubView.displayName = 'NewsHubView';
