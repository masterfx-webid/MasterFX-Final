import { appMemoryStore } from '../services/appMemoryStore';
import { USER_STATE_HYDRATED_EVENT } from '../services/userStateSync';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { SymbolInfo, NewsArticleSummary, EconomicEvent } from '../types';
import {
  formatNewsTimeAgo,
  calculateReadingTimeMinutes,
  formatReadTime,
  groupNewsByDate,
  translateTextsViaApi,
  translateHeadlineClient,
  isCorruptTitleId,
  cleanIndonesianMarketText,
} from '../services/newsService';
import { newsPreloader } from '../services/newsPreloader';
import { speechService } from '../services/speechService';
import { getInitialEconomicEvents, fetchEconomicEvents } from '../services/economicCalendarService';
import { ArticleDetailPage } from './ArticleDetailPage';
import { NewsSourceLogo } from './NewsSourceLogo';
import { BTN_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import { UpcomingEconomicEventsSection } from './UpcomingEconomicEventsSection';
import { NewsFeedSkeleton, SkeletonLine } from './SkeletonLoader';
import {
  Calendar,
  X,
  ChevronRight,
  RefreshCw,
  Minus,
  Flame,
} from 'lucide-react';

interface TodayNewsModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentSymbol: SymbolInfo;
  onOpenSymbolPage?: () => void;
  events?: EconomicEvent[];
  onOpenCalendar?: () => void;
}

export const TodayNewsModal: React.FC<TodayNewsModalProps> = React.memo(({
  isOpen,
  onClose,
  currentSymbol,
  onOpenSymbolPage,
  events: propEvents,
  onOpenCalendar,
}) => {
  // Language State: defaults to 'id'
  const [language, setLanguage] = useState<'id' | 'us'>(() => {
    if (typeof window !== 'undefined') {
      const saved = appMemoryStore.getItem('market_news_lang_pref');
      if (saved === 'us' || saved === 'id') return saved;
    }
    return 'id';
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHydrated = () => {
      const saved = appMemoryStore.getItem('market_news_lang_pref');
      if (saved === 'us' || saved === 'id') setLanguage(saved);
    };
    window.addEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
    return () => window.removeEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
  }, []);

  const handleLanguageChange = useCallback((newLang: 'id' | 'us') => {
    setLanguage(newLang);
    if (typeof window !== 'undefined') {
      appMemoryStore.setItem('market_news_lang_pref', newLang);
    }
  }, []);

  // News states
  const [newsList, setNewsList] = useState<NewsArticleSummary[]>(() => {
    return newsPreloader.getHeadlines(currentSymbol.code);
  });
  const [isLoadingNews, setIsLoadingNews] = useState<boolean>(() => {
    const initial = newsPreloader.getHeadlines(currentSymbol.code);
    return initial.length === 0 && (
      newsPreloader.isLoadingHeadlines(currentSymbol.code) ||
      !newsPreloader.hasLoadedHeadlines(currentSymbol.code)
    );
  });
  const newsFetchSeqRef = useRef<number>(0);
  const eventsFetchSeqRef = useRef<number>(0);
  const [selectedArticle, setSelectedArticle] = useState<NewsArticleSummary | null>(null);
  const [selectedSourceFilter, setSelectedSourceFilter] = useState<string>('all');

  // Economic Calendar Events state (upcoming releases with countdown)
  const [calendarEvents, setCalendarEvents] = useState<EconomicEvent[]>(() => {
    return propEvents && propEvents.length > 0 ? propEvents : getInitialEconomicEvents();
  });
  const [isLoadingEvents, setIsLoadingEvents] = useState<boolean>(() => {
    const initial = propEvents && propEvents.length > 0 ? propEvents : getInitialEconomicEvents();
    return initial.length === 0;
  });

  useEffect(() => {
    if (propEvents && propEvents.length > 0) {
      setCalendarEvents(propEvents);
    }
  }, [propEvents]);

  useEffect(() => {
    if (!isOpen) return;
    if (calendarEvents.length === 0) {
      const evSeq = ++eventsFetchSeqRef.current;
      let isMounted = true;
      setIsLoadingEvents(true);
      fetchEconomicEvents({
        countries: ['US', 'EU', 'DE', 'FR', 'GB', 'JP', 'AU', 'CA', 'CH', 'NZ'],
        minImportance: -1,
      })
        .then((evs) => {
          if (isMounted && eventsFetchSeqRef.current === evSeq && evs && evs.length > 0) {
            setCalendarEvents(evs);
          }
        })
        .catch((e) => {
          console.warn('[TodayNewsModal] failed to load economic events:', e);
        })
        .finally(() => {
          if (isMounted && eventsFetchSeqRef.current === evSeq) {
            setIsLoadingEvents(false);
          }
        });
      return () => {
        isMounted = false;
      };
    }
  }, [isOpen, calendarEvents.length]);

  // Terminate any speech synthesis when modal unmounts or closes
  useEffect(() => {
    return () => {
      speechService.stop();
    };
  }, []);

  const handleCloseArticle = useCallback(() => {
    speechService.stop();
    setSelectedArticle(null);
  }, []);

  const handleSelectArticle = useCallback((art: NewsArticleSummary) => {
    speechService.stop();
    setSelectedArticle(art);
  }, []);

  // Sync news with preloader and listen for background real-time updates
  useEffect(() => {
    const seq = ++newsFetchSeqRef.current;
    const cached = newsPreloader.getHeadlines(currentSymbol.code);
    if (cached && cached.length > 0) {
      setNewsList(cached);
      setIsLoadingNews(false);
    } else {
      setNewsList([]); // Reset immediately so previous pair news does not linger
      setIsLoadingNews(true);
    }

    const unsubscribe = newsPreloader.onNewsUpdate((symbol) => {
      if (newsFetchSeqRef.current !== seq) return;
      if (symbol === currentSymbol.code || !symbol) {
        const updated = newsPreloader.getHeadlines(currentSymbol.code);
        const stillInFlight = newsPreloader.isLoadingHeadlines(currentSymbol.code);
        if (updated && (updated.length > 0 || !stillInFlight)) {
          setNewsList(updated);
        }
        setIsLoadingNews(stillInFlight && (!updated || updated.length === 0));
      }
    });

    newsPreloader.preloadHeadlines(currentSymbol.code).then((data) => {
      if (newsFetchSeqRef.current !== seq) return;
      if (data && data.length > 0) {
        setNewsList(data);
      }
    }).finally(() => {
      if (newsFetchSeqRef.current !== seq) return;
      setIsLoadingNews(newsPreloader.isLoadingHeadlines(currentSymbol.code));
    });

    const handleDayChanged = () => {
      const daySeq = ++newsFetchSeqRef.current;
      setNewsList([]);
      setIsLoadingNews(true);
      newsPreloader.preloadHeadlines(currentSymbol.code).then((data) => {
        if (newsFetchSeqRef.current !== daySeq) return;
        if (data) {
          setNewsList(data);
        }
      }).finally(() => {
        if (newsFetchSeqRef.current !== daySeq) return;
        setIsLoadingNews(newsPreloader.isLoadingHeadlines(currentSymbol.code));
      });
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('masterfx-day-changed', handleDayChanged);
    }

    return () => {
      unsubscribe();
      if (typeof window !== 'undefined') {
        window.removeEventListener('masterfx-day-changed', handleDayChanged);
      }
    };
  }, [currentSymbol.code]);

  const translatingTitlesRef = useRef<Set<string>>(new Set());

  // Refresh handler
  const handleRefreshNews = useCallback(async () => {
    const seq = ++newsFetchSeqRef.current;
    setIsLoadingNews(true);
    try {
      const data = await newsPreloader.preloadHeadlines(currentSymbol.code);
      if (newsFetchSeqRef.current !== seq) return;
      if (data && data.length > 0) {
        setNewsList(data);
      }
    } catch (err) {
      console.error('[TodayNewsModal] error refreshing news:', err);
    } finally {
      if (newsFetchSeqRef.current === seq) {
        setIsLoadingNews(newsPreloader.isLoadingHeadlines(currentSymbol.code));
      }
    }
  }, [currentSymbol.code]);

  // Auto-translate headlines and previews when language is 'id' and articles lack Indonesian translation
  useEffect(() => {
    if (language !== 'id' || newsList.length === 0) return;

    const needsTranslation = newsList.filter(
      (item) =>
        (!item.titleId || item.titleId === item.title || isCorruptTitleId(item.titleId)) &&
        !translatingTitlesRef.current.has(item.title)
    );

    if (needsTranslation.length === 0) return;

    const titlesToTranslate = needsTranslation.slice(0, 20).map((a) => a.title);
    titlesToTranslate.forEach((t) => translatingTitlesRef.current.add(t));
    let isCancelled = false;

    translateTextsViaApi(titlesToTranslate, 'id')
      .then((translations) => {
        if (isCancelled || !Array.isArray(translations) || translations.length === 0) return;
        setNewsList((prevList) => {
          let changed = false;
          const nextList = prevList.map((item) => {
            const idx = titlesToTranslate.indexOf(item.title);
            if (idx !== -1 && translations[idx]) {
              const transTitle = cleanIndonesianMarketText(translations[idx]);
              const transPreview =
                !item.previewId ||
                item.previewId === item.preview ||
                item.preview === item.title ||
                isCorruptTitleId(item.previewId)
                  ? transTitle
                  : cleanIndonesianMarketText(item.previewId);
              if (transTitle !== item.titleId || transPreview !== item.previewId) {
                changed = true;
                return {
                  ...item,
                  titleId: transTitle,
                  previewId: transPreview,
                };
              }
            }
            return item;
          });
          return changed ? nextList : prevList;
        });
      })
      .catch((err) => {
        console.warn('[TodayNewsModal] auto-translation error:', err);
      });

    return () => {
      isCancelled = true;
    };
  }, [language, newsList]);

  // Group by date to strictly extract today's articles
  const groupedNewsArticles = useMemo(() => {
    return groupNewsByDate(newsList, language);
  }, [newsList, language]);

  // Find today's group specifically
  const todayGroup = useMemo(() => {
    return groupedNewsArticles.find((g) => g.isToday);
  }, [groupedNewsArticles]);

  // Today's base articles list with asset integrity protection
  const baseTodayArticles = useMemo(() => {
    const raw = todayGroup ? todayGroup.articles : [];
    const isForex = currentSymbol.category === 'Forex';
    const isCommodity = currentSymbol.category === 'Commodity';
    const isIndices = currentSymbol.category === 'Indices';
    const isCrypto = currentSymbol.category === 'Crypto';

    const CRYPTO_REGEX = /\b(bitcoin|btc|ethereum|eth|solana|sol|altcoin|crypto|kripto|kalshi|memecoin|meme coin|uniswap|airdrop|binance|dogecoin|doge|shiba|shib|tether|usdt|usdc|token|tokens|tokenized|defi|nft|web3|blockchain|cardano|ada|ripple|xrp|pump\.fun|sui|avalanche|avax|polkadot|dot|chainlink|link|pepe|wif|tron|trx|toncoin|ton|bybit|coinbase|kraken|okx|metamask|ledger|cold wallet|crypto deriv|saham kripto|aset kripto)\b/i;

    return raw.filter((item) => {
      const fullText = `${item.title} ${item.titleId || ''} ${item.preview || ''}`.toLowerCase();
      if (isForex || isCommodity || isIndices) {
        if (CRYPTO_REGEX.test(fullText)) {
          return false;
        }
      } else if (isCrypto) {
        if (!CRYPTO_REGEX.test(fullText) && item.category !== 'crypto') {
          return false;
        }
      }
      return true;
    });
  }, [todayGroup, currentSymbol.category]);

  // Dynamically extract unique sources from existing articles in this session
  const availableSources = useMemo(() => {
    const countsMap = new Map<string, { count: number; logoId?: string; domain?: string }>();
    for (const art of baseTodayArticles) {
      const src = (art.source || '').trim();
      if (src) {
        const existing = countsMap.get(src);
        if (existing) {
          existing.count += 1;
          if (!existing.logoId && art.sourceLogoId) existing.logoId = art.sourceLogoId;
          if (!existing.domain && art.sourceDomain) existing.domain = art.sourceDomain;
        } else {
          countsMap.set(src, {
            count: 1,
            logoId: art.sourceLogoId,
            domain: art.sourceDomain,
          });
        }
      }
    }

    return Array.from(countsMap.entries())
      .sort((a, b) => b[1].count - a[1].count || a[0].localeCompare(b[0]))
      .map(([name, meta]) => ({
        name,
        count: meta.count,
        logoId: meta.logoId,
        domain: meta.domain,
      }));
  }, [baseTodayArticles]);

  // Reset selected source filter if it no longer exists
  useEffect(() => {
    if (selectedSourceFilter !== 'all') {
      const exists = availableSources.some(
        (s) => s.name.toLowerCase() === selectedSourceFilter.toLowerCase()
      );
      if (!exists) {
        setSelectedSourceFilter('all');
      }
    }
  }, [availableSources, selectedSourceFilter]);

  // Filtered by source & strictly sorted newest first
  const todayArticles = useMemo(() => {
    const list = baseTodayArticles.filter((item) => {
      if (selectedSourceFilter !== 'all') {
        const itemSource = (item.source || '').trim().toLowerCase();
        const targetSource = selectedSourceFilter.trim().toLowerCase();
        if (itemSource !== targetSource) {
          return false;
        }
      }
      return true;
    });

    // STRICT CHRONOLOGICAL ORDER: Terbaru di paling atas (Newest published first)
    return list.sort((a, b) => {
      const timeA = typeof a.published === 'number' ? (a.published > 1e11 ? a.published / 1000 : a.published) : 0;
      const timeB = typeof b.published === 'number' ? (b.published > 1e11 ? b.published / 1000 : b.published) : 0;
      return timeB - timeA;
    });
  }, [baseTodayArticles, selectedSourceFilter]);

  // ESC key handler to close modal
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (selectedArticle) {
          handleCloseArticle();
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, selectedArticle, handleCloseArticle, onClose]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center select-none font-['Plus_Jakarta_Sans',sans-serif]">
      {/* Backdrop Overlay */}
      <motion.div
        id="today_news_modal_backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
        className="fixed inset-0 bg-[#131722]/65 cursor-pointer"
      />

      {/* Sliding Bottom Sheet Drawer */}
      <motion.div
        id="today_news_modal_container"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
        translate="no"
        className="relative w-full max-w-xl sm:max-w-2xl mx-auto fintech-sheet border-t border-x sm:border-b sm:mb-4 flex flex-col rounded-t-2xl sm:rounded-2xl overflow-hidden z-10 h-[85vh] sm:h-[80vh] notranslate"
        onClick={(e) => e.stopPropagation()}
      >

        {/* Floating Split Capsule Header Bar */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
          <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
            <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
              <Flame className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                {language === 'us' ? 'DAILY HIGHLIGHTS' : 'KABAR TERBARU'}
              </span>
              <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#131722] dark:text-[#e5e5e5] tracking-tight uppercase truncate leading-tight">
                {language === 'us' ? "TODAY'S NEWS" : 'BERITA HARI INI'}
              </h1>
            </div>
          </div>

          <div className="pointer-events-auto relative h-[50px] px-3.5 py-[5px] rounded-full fintech-capsule flex items-center shrink-0">
            <span className="text-[10px] sm:text-[11px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] uppercase whitespace-nowrap">
              Auto-Sync
            </span>
          </div>
        </header>

        {/* Scrollable List: Today's Articles & Calendar */}
        <div
          id="today_news_modal_scrollable"
          className="flex-1 overflow-y-auto overscroll-y-contain px-3.5 sm:px-4 pt-[68px] pb-4 space-y-3 relative z-10"
          style={{
            WebkitOverflowScrolling: 'touch',
            touchAction: 'pan-y',
          }}
        >
          {/* Clean Date Sub-bar */}
          <div className="py-2 px-3 rounded-xl fintech-subcard flex items-center justify-between text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Calendar className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
              <span className="font-sans font-bold text-[#131722] dark:text-[#e5e5e5] capitalize truncate">
                {todayGroup?.dateFormatted || (language === 'us' ? 'Today' : 'Hari Ini')}
              </span>
            </div>
            <span className="text-[11px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] shrink-0">
              {todayArticles.length === 0 && (isLoadingNews || newsPreloader.isLoadingHeadlines(currentSymbol.code) || !newsPreloader.hasLoadedHeadlines(currentSymbol.code)) ? (
                <SkeletonLine className="h-3.5 w-16" />
              ) : (
                `${todayArticles.length} ${language === 'us' ? 'Articles' : 'Berita'}`
              )}
            </span>
          </div>
          {/* NEWS KALENDER YANG AKAN DATANG & HITUNGAN MUNDUR */}
          <UpcomingEconomicEventsSection
            currentSymbol={currentSymbol}
            events={calendarEvents}
            language={language}
            onOpenCalendar={onOpenCalendar}
            isLoading={isLoadingEvents}
          />

          {/* Section Divider Header */}
          <div className="flex items-center justify-between pt-1 pb-0.5 text-xs text-[#737373] dark:text-[#8a8a8a]">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
              {language === 'us' ? "TODAY'S NEWS" : 'BERITA HARI INI'}
            </span>
            <span className="text-[10.5px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a]">
              {todayArticles.length === 0 && (isLoadingNews || newsPreloader.isLoadingHeadlines(currentSymbol.code) || !newsPreloader.hasLoadedHeadlines(currentSymbol.code)) ? (
                <SkeletonLine className="h-3.5 w-16" />
              ) : (
                `${todayArticles.length} ${language === 'us' ? 'Articles' : 'Berita'}`
              )}
            </span>
          </div>

          {/* Dynamic Symmetrical Source Tabs */}
          {availableSources.length > 0 && (
            <div className="py-1">
              <div
                className={`text-[10px] select-none ${
                  availableSources.length === 1
                    ? 'grid grid-cols-2 gap-1.5'
                    : availableSources.length === 2
                    ? 'grid grid-cols-3 gap-1.5'
                    : 'flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedSourceFilter('all')}
                  className={`h-[30px] px-2 rounded-lg border font-bold uppercase whitespace-nowrap cursor-pointer transition-all font-mono-num flex items-center justify-center gap-1.5 min-w-0 ${
                    availableSources.length > 2 ? 'shrink-0 px-2.5' : ''
                  } ${
                    selectedSourceFilter === 'all'
                      ? BTN_ACTIVE_FINTECH
                      : 'fintech-pill-inactive'
                  }`}
                >
                  <span className="truncate">{language === 'us' ? 'All' : 'Semua'}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-bold leading-none tabular-nums shrink-0 ${
                      selectedSourceFilter === 'all'
                        ? 'bg-white/20 text-[#ffffff]'
                        : 'bg-[#e5e5e5] dark:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5]'
                    }`}
                  >
                    {baseTodayArticles.length}
                  </span>
                </button>

                {availableSources.map((sourceItem) => {
                  const isSelected = selectedSourceFilter.toLowerCase() === sourceItem.name.toLowerCase();
                  return (
                    <button
                      key={sourceItem.name}
                      type="button"
                      onClick={() => setSelectedSourceFilter(sourceItem.name)}
                      className={`group relative overflow-hidden h-[32px] px-2.5 rounded-lg border font-bold uppercase whitespace-nowrap cursor-pointer transition-all font-mono-num flex items-center justify-center gap-1.5 min-w-0 ${
                        availableSources.length > 2 ? 'shrink-0 px-3' : ''
                      } ${
                        isSelected
                          ? BTN_ACTIVE_FINTECH
                          : 'fintech-pill-inactive'
                      }`}
                    >
                      <NewsSourceLogo
                        source={sourceItem.name}
                        sourceLogoId={sourceItem.logoId}
                        sourceDomain={sourceItem.domain}
                        size="md"
                        variant="watermark"
                        corner="br"
                        onAccent={isSelected}
                        className="absolute -right-1.5 -bottom-2 z-0"
                      />
                      <span className="relative z-10 truncate">{sourceItem.name}</span>
                      <span
                        className={`relative z-10 px-1.5 py-0.5 rounded text-[9px] font-bold leading-none tabular-nums shrink-0 ${
                          isSelected
                            ? 'bg-white/20 text-[#ffffff]'
                            : 'bg-[#e5e5e5] dark:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5]'
                        }`}
                      >
                        {sourceItem.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {todayArticles.length > 0 ? (
            todayArticles.map((art) => {
              const title = language === 'us'
                ? art.title
                : (art.titleId && art.titleId !== art.title && !isCorruptTitleId(art.titleId)
                  ? art.titleId
                  : art.title);
              const preview = language === 'us'
                ? art.preview
                : (art.previewId && art.previewId !== art.preview && !isCorruptTitleId(art.previewId)
                  ? art.previewId
                  : (art.preview || art.title));
              const sentiment = art.sentiment || 'neutral';

              return (
                <div
                  key={art.id}
                  onClick={() => handleSelectArticle(art)}
                  translate="no"
                  className="group relative overflow-hidden p-3 sm:p-4 fintech-card hover:border-[#ea580c]/50 rounded-2xl transition-all cursor-pointer text-left space-y-3 notranslate"
                >
                  <NewsSourceLogo
                    source={art.source || 'MARKET INTEL'}
                    sourceLogoId={art.sourceLogoId}
                    sourceDomain={art.sourceDomain}
                    size="lg"
                    variant="watermark"
                    corner="br"
                    className="absolute -right-2.5 -bottom-3 z-0"
                  />
                  <div className="relative z-10 flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                      <span className="inline-flex items-center font-bold text-[10px] uppercase font-mono-num text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap shrink-0">
                        {art.source || 'MARKET INTEL'}
                      </span>
                      <span aria-hidden="true" className="text-[#e5e5e5] dark:text-[#404040] shrink-0">·</span>
                      <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] font-medium font-mono-num truncate">
                        {formatNewsTimeAgo(art.published, language)}
                      </span>
                    </div>

                    {/* Sentiment Badge */}
                    <div className="text-[9.5px] font-bold uppercase font-mono-num shrink-0">
                      {sentiment === 'bullish' && (
                        <span className="inline-flex px-2 py-0.5 rounded-md fintech-badge-green whitespace-nowrap">
                          Bullish
                        </span>
                      )}
                      {sentiment === 'bearish' && (
                        <span className="inline-flex px-2 py-0.5 rounded-md fintech-badge-red whitespace-nowrap">
                          Bearish
                        </span>
                      )}
                      {sentiment === 'neutral' && (
                        <span className="inline-flex px-2 py-0.5 rounded-md bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] text-[#525252] dark:text-[#8a8a8a] whitespace-nowrap">
                          {language === 'us' ? 'Neutral' : 'Netral'}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Judul artikel */}
                  <h3 translate="no" className="relative z-10 font-bold text-sm sm:text-base text-[#131722] dark:text-[#e5e5e5] group-hover:text-[#ea580c] dark:group-hover:text-[#fb923c] transition-colors leading-snug tracking-tight notranslate">
                    {title}
                  </h3>

                  {/* Ringkasan artikel */}
                  <p translate="no" className="relative z-10 text-xs text-[#525252] dark:text-[#8a8a8a] mt-1.5 leading-relaxed line-clamp-2 notranslate">
                    {preview}
                  </p>

                  <div className="relative z-10 flex items-center justify-between pt-3 mt-3 border-t border-[#e5e5e5] dark:border-[#2a2e39] text-[11px] text-[#737373] dark:text-[#8a8a8a]">
                    <span className="font-semibold font-mono-num">
                      ⏱ {(() => {
                        const cached = newsPreloader.getCachedArticle(art.storyPath);
                        const minutes = cached?.readTimeMinutes
                          || (cached?.paragraphs?.length ? calculateReadingTimeMinutes(cached.paragraphs) : null)
                          || (typeof art.readTimeMinutes === 'number' && art.readTimeMinutes > 0 ? art.readTimeMinutes : null)
                          || calculateReadingTimeMinutes(art.preview || art.previewId || art.title);
                        return formatReadTime(minutes, language);
                      })()}
                    </span>
                    <span className="font-bold text-[#ea580c] dark:text-[#fb923c] group-hover:underline flex items-center gap-1 uppercase">
                      {language === 'us' ? 'Read Full' : 'Baca Lengkap'}
                      <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              );
            })
          ) : (isLoadingNews || newsPreloader.isLoadingHeadlines(currentSymbol.code) || !newsPreloader.hasLoadedHeadlines(currentSymbol.code)) ? (
            <NewsFeedSkeleton count={3} />
          ) : (
            <div className="p-6 text-center space-y-3 fintech-subcard rounded-2xl my-4">
              <div className="w-10 h-10 mx-auto rounded-xl bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c]">
                <Calendar className="w-5 h-5 text-[#ea580c] dark:text-[#fb923c]" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-[#131722] dark:text-[#e5e5e5]">
                  {language === 'us' ? 'No Articles Published Today' : 'Belum Ada Artikel Baru Hari Ini'}
                </h3>
                <p className="text-xs text-[#737373] dark:text-[#8a8a8a] mt-1">
                  {language === 'us'
                    ? `No news releases published yet for ${currentSymbol.code} today.`
                    : `Belum ada rilis berita pasar terbit hari ini untuk ${currentSymbol.code}.`}
                </p>
              </div>
              <button
                type="button"
                onClick={handleRefreshNews}
                disabled={isLoadingNews}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-bold uppercase transition-all inline-flex items-center gap-1.5 cursor-pointer ${BTN_PRIMARY_FINTECH} ${isLoadingNews ? 'mfx-btn-skeleton !opacity-95' : ''}`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {language === 'us' ? 'Refresh News' : 'Perbarui Berita'}
              </button>
            </div>
          )}
          {/* Dismiss button at bottom */}
          <div className="pt-2 pb-4">
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-xl fintech-pill-inactive text-[#131722] dark:text-[#e5e5e5] text-xs font-bold uppercase font-mono-num transition-colors flex items-center justify-center cursor-pointer"
            >
              {language === 'us' ? 'Close Window' : 'Tutup Jendela'}
            </button>
          </div>
        </div>

        {/* Full-Page Article Reader View */}
        <AnimatePresence>
          {selectedArticle && (
            <ArticleDetailPage
              article={selectedArticle}
              currentSymbol={currentSymbol}
              allArticles={todayArticles.length > 0 ? todayArticles : newsList}
              language={language}
              onLanguageChange={handleLanguageChange}
              onSelectArticle={handleSelectArticle}
              onBack={handleCloseArticle}
              onOpenSymbolPage={onOpenSymbolPage}
            />
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
});

TodayNewsModal.displayName = 'TodayNewsModal';

export default TodayNewsModal;
