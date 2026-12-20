import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { AnimatePresence } from 'motion/react';
import { SymbolInfo, NewsArticleSummary } from '../types';
import {
  formatNewsTimeAgo,
  calculateReadingTimeMinutes,
  formatReadTime,
  translateTextsViaApi,
  translateHeadlineClient,
  isCorruptTitleId,
  cleanIndonesianMarketText,
  isTodayArticle,
} from '../services/newsService';
import { newsPreloader } from '../services/newsPreloader';
import { speechService } from '../services/speechService';
import { ArticleDetailPage } from './ArticleDetailPage';
import { PairIcon } from './PairIcon';
import { NewsFeedSkeleton } from './SkeletonLoader';
import { BTN_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import {
  Newspaper,
  Search,
  X,
  Flame,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';

interface NewsViewProps {
  currentSymbol: SymbolInfo;
  onOpenSymbolPage: () => void;
  hideHeader?: boolean;
  topTabsSlot?: React.ReactNode;
  deepLinkArticleRequest?: {
    id?: string;
    storyPath?: string;
    title?: string;
    nonce: number;
  } | null;
}

export const NewsView: React.FC<NewsViewProps> = React.memo(({
  currentSymbol,
  onOpenSymbolPage,
  hideHeader = false,
  topTabsSlot,
  deepLinkArticleRequest = null,
}) => {
  // Language State: defaults to 'id'
  const [language, setLanguage] = useState<'id' | 'us'>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('market_news_lang_pref');
      if (saved === 'us' || saved === 'id') return saved;
    }
    return 'id'; // Default ID
  });

  const handleLanguageChange = useCallback((newLang: 'id' | 'us') => {
    setLanguage(newLang);
    if (typeof window !== 'undefined') {
      localStorage.setItem('market_news_lang_pref', newLang);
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
  const [newsSearchQuery, setNewsSearchQuery] = useState('');
  const [selectedSentimentFilter, setSelectedSentimentFilter] = useState<'all' | 'bullish' | 'bearish' | 'neutral'>('all');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [selectedSourceFilter, setSelectedSourceFilter] = useState<string>('all');
  const [selectedArticle, setSelectedArticle] = useState<NewsArticleSummary | null>(null);

  // Terminate any active speech synthesis when leaving NewsView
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

  const consumedDeepLinkNonceRef = useRef<number>(0);
  useEffect(() => {
    if (!deepLinkArticleRequest || !deepLinkArticleRequest.nonce) return;
    if (consumedDeepLinkNonceRef.current === deepLinkArticleRequest.nonce) return;
    const reqId = (deepLinkArticleRequest.id || '').trim();
    const reqPath = (deepLinkArticleRequest.storyPath || '').trim();
    if (!reqId && !reqPath) return;

    const match = newsList.find(
      (a) =>
        (reqId && String(a.id) === reqId) ||
        (reqPath && a.storyPath && a.storyPath === reqPath)
    );
    if (match) {
      consumedDeepLinkNonceRef.current = deepLinkArticleRequest.nonce;
      speechService.stop();
      setSelectedArticle(match);
      return;
    }

    if (reqPath || reqId) {
      consumedDeepLinkNonceRef.current = deepLinkArticleRequest.nonce;
      speechService.stop();
      setSelectedArticle({
        id: reqId || `news_${Date.now()}`,
        title: deepLinkArticleRequest.title || 'Memuat Artikel Berita...',
        titleId: deepLinkArticleRequest.title || 'Memuat Artikel Berita...',
        source: 'MasterFX News',
        published: Math.floor(Date.now() / 1000),
        urgency: 2,
        permission: 'free',
        storyPath: reqPath,
        preview: '',
        previewId: '',
        sentiment: 'neutral',
        relatedSymbols: [{ symbol: currentSymbol.code }],
      });
    }
  }, [deepLinkArticleRequest, newsList, currentSymbol.code]);

  // Sync news with preloader and listen for background real-time updates
  useEffect(() => {
    const seq = ++newsFetchSeqRef.current;
    const cached = newsPreloader.getHeadlines(currentSymbol.code);
    if (cached && cached.length > 0) {
      setNewsList(cached);
      setIsLoadingNews(false);
    } else {
      setNewsList([]); // Reset immediately so previous pair news does not linger!
      setIsLoadingNews(true);
    }
    
    // Subscribe to background preloader updates
    const unsubscribe = newsPreloader.onNewsUpdate((symbol, updatedList) => {
      if (newsFetchSeqRef.current !== seq) return;
      if (symbol === currentSymbol.code && updatedList) {
        const stillInFlight = newsPreloader.isLoadingHeadlines(currentSymbol.code);
        if (updatedList.length > 0 || !stillInFlight) {
          setNewsList(updatedList);
        }
        setIsLoadingNews(stillInFlight && updatedList.length === 0);
      }
    });

    // Background refresh
    newsPreloader.preloadHeadlines(currentSymbol.code).then((data) => {
      if (newsFetchSeqRef.current !== seq) return;
      if (data && data.length > 0) {
        setNewsList(data);
      }
    }).finally(() => {
      if (newsFetchSeqRef.current !== seq) return;
      setIsLoadingNews(newsPreloader.isLoadingHeadlines(currentSymbol.code));
    });

    // Background auto-sync every 45 seconds
    const autoSyncInterval = setInterval(() => {
      newsPreloader.preloadHeadlines(currentSymbol.code).then((data) => {
        if (newsFetchSeqRef.current !== seq) return;
        if (data && data.length > 0) {
          setNewsList(data);
        }
      });
    }, 45000);

    // Listen for midnight day-change event to immediately discard yesterday's news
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
      clearInterval(autoSyncInterval);
      if (typeof window !== 'undefined') {
        window.removeEventListener('masterfx-day-changed', handleDayChanged);
      }
    };
  }, [currentSymbol.code]);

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
      console.error('[NewsView] error refreshing news:', err);
    } finally {
      if (newsFetchSeqRef.current === seq) {
        setIsLoadingNews(newsPreloader.isLoadingHeadlines(currentSymbol.code));
      }
    }
  }, [currentSymbol.code]);

  const translatingTitlesRef = useRef<Set<string>>(new Set());

  // Auto-translate headlines and previews when language is 'id' and articles lack Indonesian translation
  useEffect(() => {
    if (language !== 'id' || newsList.length === 0) return;

    const needsTranslation = newsList.filter(
      (item) =>
        (!item.titleId || item.titleId === item.title || isCorruptTitleId(item.titleId)) &&
        !translatingTitlesRef.current.has(item.title)
    );

    if (needsTranslation.length === 0) return;

    const titlesToTranslate = needsTranslation.slice(0, 25).map((a) => a.title);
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
              const transPreview = (!item.previewId || item.previewId === item.preview || item.preview === item.title || isCorruptTitleId(item.previewId))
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
        console.warn('[NewsView] auto-translation error:', err);
      });

    return () => {
      isCancelled = true;
    };
  }, [language, newsList]);

  // Base articles filtered strictly for current asset integrity and today's session
  const baseArticlesForSymbol = useMemo(() => {
    const isForex = currentSymbol.category === 'Forex';
    const isCommodity = currentSymbol.category === 'Commodity';
    const isIndices = currentSymbol.category === 'Indices';
    const isCrypto = currentSymbol.category === 'Crypto';

    const cleanCode = currentSymbol.code.replace(/^bq_/, '').toUpperCase();
    const isGold = cleanCode.includes('XAU') || cleanCode.includes('GOLD') || cleanCode === 'EMAS';
    const isSilver = cleanCode.includes('XAG') || cleanCode.includes('SILVER') || cleanCode === 'PERAK';
    const isCopper = cleanCode.includes('COPPER') || cleanCode.includes('XCU');
    const isOil = cleanCode.includes('OIL') || cleanCode.includes('WTI') || cleanCode.includes('BRENT') || cleanCode.includes('CL');

    const CRYPTO_REGEX = /\b(bitcoin|btc|ethereum|eth|solana|sol|altcoin|crypto|kripto|kalshi|memecoin|meme coin|uniswap|airdrop|binance|dogecoin|doge|shiba|shib|tether|usdt|usdc|token|tokens|tokenized|defi|nft|web3|blockchain|cardano|ada|ripple|xrp|pump\.fun|sui|avalanche|avax|polkadot|dot|chainlink|link|pepe|wif|tron|trx|toncoin|ton|bybit|coinbase|kraken|okx|metamask|ledger|cold wallet|crypto deriv|saham kripto|aset kripto)\b/i;
    const PURE_GOLD_REGEX = /\b(harga emas|emas spot|emas antam|logam mulia antam|emas berjangka|kontrak emas|xau\/usd|xauusd|gold futures|spot gold|gold prices?|gold climbs|gold rises|gold rallies|gold hits|gold slips|emas naik|emas melonjak|emas melemah|emas terkoreksi|emas berkonsolidasi|reli emas)\b/i;
    const PURE_SILVER_REGEX = /\b(harga perak|perak spot|xag\/usd|xagusd|silver futures|spot silver|silver prices?)\b/i;

    return newsList.filter((item) => {
      // STRICT REQUIREMENT: Only keep today's articles
      if (!isTodayArticle(item.published)) {
        return false;
      }

      // Purge Market Intelligence & CNBC Indonesia source articles completely
      const srcLower = (item.source || '').trim().toLowerCase();
      const provLower = (item.provider || '').trim().toLowerCase();
      if (
        srcLower === 'market intelligence' ||
        srcLower === 'market intel' ||
        provLower === 'market-intel' ||
        (item.id && item.id.startsWith('market_intel_')) ||
        srcLower.includes('cnbc indonesia') ||
        provLower.includes('cnbcindonesia') ||
        (item.id && item.id.startsWith('cnbc_id_'))
      ) {
        return false;
      }

      // STRICT ASSET INTEGRITY: Never show crypto news on Forex / Commodities / Indices
      const fullText = `${item.title} ${item.titleId || ''} ${item.preview || ''}`.toLowerCase();
      const titleLower = (item.titleId || item.title || '').toLowerCase();

      if (isForex || isCommodity || isIndices) {
        if (CRYPTO_REGEX.test(fullText)) {
          return false;
        }
      } else if (isCrypto) {
        if (!CRYPTO_REGEX.test(fullText) && item.category !== 'crypto') {
          return false;
        }
      }

      // If active pair is NOT Gold: purge pure gold news!
      if (!isGold) {
        if (PURE_GOLD_REGEX.test(titleLower) && !fullText.includes(cleanCode.toLowerCase())) {
          return false;
        }
      }

      // If active pair is NOT Silver: purge pure silver news!
      if (!isSilver) {
        if (PURE_SILVER_REGEX.test(titleLower) && !fullText.includes(cleanCode.toLowerCase())) {
          return false;
        }
      }

      return true;
    }).sort((a, b) => {
      // Prioritize articles specifically matching current pair / asset
      const aMatchesPair = (a.relatedSymbols || []).some((s: any) => (s?.symbol || '').toUpperCase().includes(cleanCode)) ||
        (a.titleId || a.title || '').toLowerCase().includes(currentSymbol.nameId?.toLowerCase() || '') ||
        (a.titleId || a.title || '').toLowerCase().includes(currentSymbol.code.toLowerCase()) ||
        (isCopper && /(copper|tembaga)/i.test(`${a.title} ${a.titleId || ''}`)) ||
        (isOil && /(oil|minyak|wti|brent|crude)/i.test(`${a.title} ${a.titleId || ''}`));

      const bMatchesPair = (b.relatedSymbols || []).some((s: any) => (s?.symbol || '').toUpperCase().includes(cleanCode)) ||
        (b.titleId || b.title || '').toLowerCase().includes(currentSymbol.nameId?.toLowerCase() || '') ||
        (b.titleId || b.title || '').toLowerCase().includes(currentSymbol.code.toLowerCase()) ||
        (isCopper && /(copper|tembaga)/i.test(`${b.title} ${b.titleId || ''}`)) ||
        (isOil && /(oil|minyak|wti|brent|crude)/i.test(`${b.title} ${b.titleId || ''}`));

      if (bMatchesPair !== aMatchesPair) {
        return bMatchesPair ? 1 : -1;
      }
      return (b.published || 0) - (a.published || 0);
    });
  }, [newsList, currentSymbol]);

  // Dynamically extract unique sources from existing articles:
  // "tabs itu menyesuaikan sumber dari artikelnya jika ada sumber terbaru maka otomatis menampilkan tabsnya jika tidak maka tidak ada, jadi tabs bukan bawaan tapi dari sumber artikel yang ada"
  const availableSources = useMemo(() => {
    const countsMap = new Map<string, number>();
    for (const art of baseArticlesForSymbol) {
      const src = (art.source || '').trim();
      if (src) {
        countsMap.set(src, (countsMap.get(src) || 0) + 1);
      }
    }

    // Sort sources by number of articles descending, then alphabetically
    return Array.from(countsMap.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));
  }, [baseArticlesForSymbol]);

  // Automatically reset selectedSourceFilter to 'all' if selected source no longer exists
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

  // Filtered and strictly sorted articles (TERBARU DI PALING ATAS / NEWEST FIRST)
  const filteredArticles = useMemo(() => {
    const list = baseArticlesForSymbol.filter((item) => {
      // Sentiment filter
      if (selectedSentimentFilter !== 'all' && item.sentiment !== selectedSentimentFilter) {
        return false;
      }
      // Category filter
      if (selectedCategoryFilter !== 'all' && item.category !== selectedCategoryFilter) {
        return false;
      }
      // Dynamic Source Tab filter
      if (selectedSourceFilter !== 'all') {
        const itemSource = (item.source || '').trim().toLowerCase();
        const targetSource = selectedSourceFilter.trim().toLowerCase();
        if (itemSource !== targetSource) {
          return false;
        }
      }
      // Search query filter
      if (newsSearchQuery.trim()) {
        const q = newsSearchQuery.toLowerCase();
        const title = (language === 'us' ? item.title : (item.titleId || item.title)).toLowerCase();
        const preview = (language === 'us' ? item.preview : (item.previewId || item.preview)).toLowerCase();
        const tags = (item.tags || []).join(' ').toLowerCase();
        const source = (item.source || '').toLowerCase();
        return title.includes(q) || preview.includes(q) || tags.includes(q) || source.includes(q);
      }
      return true;
    });

    // STRICT CHRONOLOGICAL ORDER: Terbaru di paling atas (Newest published timestamp first)
    return list.sort((a, b) => {
      const timeA = typeof a.published === 'number' ? (a.published > 1e11 ? a.published / 1000 : a.published) : 0;
      const timeB = typeof b.published === 'number' ? (b.published > 1e11 ? b.published / 1000 : b.published) : 0;
      return timeB - timeA;
    });
  }, [
    baseArticlesForSymbol,
    selectedSentimentFilter,
    selectedCategoryFilter,
    selectedSourceFilter,
    newsSearchQuery,
    language,
  ]);

  return (
    <div
      id="market_news_intelligence_view"
      translate="no"
      className="w-full h-full flex flex-col bg-[#f6f2e9] dark:bg-[#0f0e0d] text-[#121110] dark:text-[#f5f2eb] overflow-y-auto overscroll-y-contain font-['Plus_Jakarta_Sans',sans-serif] notranslate relative"
      style={{
        WebkitOverflowScrolling: 'touch',
        touchAction: 'pan-y',
      }}
    >
      <div className="absolute inset-0 pointer-events-none opacity-25 editorial-ledger-lines z-0" />

      {/* Top Floating Split-Capsule Header Bar */}
      {!hideHeader && (
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none max-w-4xl lg:max-w-6xl mx-auto w-full flex items-center justify-between gap-2 sm:gap-3">
            {/* Left Floating Capsule */}
            <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0">
              <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
                <Flame className="w-[18px] h-[18px]" />
              </div>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                  {language === 'us' ? 'MARKET NEWS' : 'BERITA PASAR'}
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#121110] dark:text-[#f5f2eb] tracking-tight uppercase truncate leading-tight">
                  {language === 'us' ? 'MARKET NEWS & SENTIMENT' : 'BERITA PASAR GLOBAL'}
                </h1>
              </div>
            </div>

            {/* Right Floating Capsule: Symbol Switcher */}
            <button
              type="button"
              onClick={onOpenSymbolPage}
              className="pointer-events-auto relative h-[50px] shrink-0 rounded-full fintech-capsule px-3.5 sm:px-4 flex items-center gap-1.5 hover:bg-[#f4f0e6] dark:hover:bg-[#24201c] active:scale-95 text-[#121110] dark:text-[#f5f2eb] transition-all cursor-pointer text-xs font-bold uppercase font-mono-num"
              title="Ganti Pasangan Pasar"
            >
              <PairIcon symbol={currentSymbol} size="sm" variant="single" className="shrink-0" />
              <span className="text-[#ea580c] dark:text-[#fb923c] font-black">{currentSymbol.code}</span>
              <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] hidden sm:inline">({currentSymbol.nameId || currentSymbol.name})</span>
            </button>
          </div>
        </header>
      )}

      {/* Main Content Area */}
      <div className={`max-w-4xl lg:max-w-6xl mx-auto w-full px-3 sm:px-6 ${hideHeader && topTabsSlot ? 'pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(68px+max(10px,env(safe-area-inset-top,10px)))]' : hideHeader ? 'pt-[calc(108px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(112px+max(10px,env(safe-area-inset-top,10px)))]' : 'pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))]'} pb-24 sm:pb-24 space-y-3.5 sm:space-y-4 flex-1 relative z-10`}>
        {topTabsSlot && <div className="w-full">{topTabsSlot}</div>}
        {/* Search & Filter Bar */}
        <div className="p-3 sm:p-3.5 fintech-card rounded-2xl space-y-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 sm:w-4 sm:h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#716d66] dark:text-[#a69e91] pointer-events-none" />
            <input
              type="text"
              value={newsSearchQuery}
              onChange={(e) => setNewsSearchQuery(e.target.value)}
              placeholder={language === 'us' ? 'Search market analysis, central bank releases, commodities...' : 'Cari analisis pasar, rilis bank sentral, komoditas...'}
              className="w-full h-[38px] pl-8 sm:pl-9 pr-8 text-xs sm:text-sm fintech-input rounded-lg text-[#121110] dark:text-[#f5f2eb] placeholder-[#716d66] dark:placeholder-[#a69e91] focus:outline-none focus:border-[#ea580c] font-sans font-medium transition-colors"
            />
            {newsSearchQuery && (
              <button
                onClick={() => setNewsSearchQuery('')}
                className="w-7 h-7 absolute right-1 top-1/2 -translate-y-1/2 text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb] flex items-center justify-center cursor-pointer rounded-md"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Symmetrical 4-Column Sentiment Chips */}
          <div className="grid grid-cols-4 gap-1.5 text-[10px]">
            {(['all', 'bullish', 'bearish', 'neutral'] as const).map((sent) => {
              const isSelected = selectedSentimentFilter === sent;
              const label = language === 'us'
                ? (sent === 'all' ? 'All' : sent === 'bullish' ? 'Bullish' : sent === 'bearish' ? 'Bearish' : 'Neutral')
                : (sent === 'all' ? 'Semua' : sent === 'bullish' ? 'Bullish' : sent === 'bearish' ? 'Bearish' : 'Netral');
              return (
                <button
                  key={sent}
                  type="button"
                  onClick={() => setSelectedSentimentFilter(sent)}
                  className={`h-[30px] px-1.5 rounded-lg border font-bold uppercase whitespace-nowrap cursor-pointer transition-all font-mono-num flex items-center justify-center ${
                    isSelected
                      ? BTN_ACTIVE_FINTECH
                      : 'fintech-pill-inactive'
                  }`}
                >
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>

          {/* Dynamic Symmetrical Source Tabs */}
          {availableSources.length > 0 && (
            <div className="pt-2 border-t border-[#121110]/10 dark:border-[#f5f2eb]/10">
              <div
                className={`text-[10px] select-none ${
                  availableSources.length === 1
                    ? 'grid grid-cols-2 gap-1.5'
                    : availableSources.length === 2
                    ? 'grid grid-cols-3 gap-1.5'
                    : 'flex items-center gap-1.5 overflow-x-auto no-scrollbar'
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
                        ? 'bg-[#c2410c] text-[#faf7ef]'
                        : 'bg-[#e5ded1] dark:bg-[#2a2621] text-[#121110] dark:text-[#f5f2eb]'
                    }`}
                  >
                    {baseArticlesForSymbol.length}
                  </span>
                </button>

                {availableSources.map((sourceItem) => {
                  const isSelected = selectedSourceFilter.toLowerCase() === sourceItem.name.toLowerCase();
                  return (
                    <button
                      key={sourceItem.name}
                      type="button"
                      onClick={() => setSelectedSourceFilter(sourceItem.name)}
                      className={`h-[30px] px-2 rounded-lg border font-bold uppercase whitespace-nowrap cursor-pointer transition-all font-mono-num flex items-center justify-center gap-1.5 min-w-0 ${
                        availableSources.length > 2 ? 'shrink-0 px-2.5' : ''
                      } ${
                        isSelected
                          ? BTN_ACTIVE_FINTECH
                          : 'fintech-pill-inactive'
                      }`}
                    >
                      <span className="truncate">{sourceItem.name}</span>
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-bold leading-none tabular-nums shrink-0 ${
                          isSelected
                            ? 'bg-[#c2410c] text-[#faf7ef]'
                            : 'bg-[#e5ded1] dark:bg-[#2a2621] text-[#121110] dark:text-[#f5f2eb]'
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
        </div>

        {/* Articles List */}
        <div className="space-y-4">
          {(() => {
            const isNewsSyncing =
              isLoadingNews ||
              newsPreloader.isLoadingHeadlines(currentSymbol.code) ||
              (!newsPreloader.hasLoadedHeadlines(currentSymbol.code) && baseArticlesForSymbol.length === 0);
            if (filteredArticles.length === 0 && isNewsSyncing) {
              return <NewsFeedSkeleton count={5} />;
            }
            if (filteredArticles.length === 0) {
              return (
            <div className="p-12 text-center rounded-2xl fintech-card text-[#716d66] dark:text-[#a69e91]">
              <Newspaper className="w-8 h-8 mx-auto mb-2 text-[#ea580c] dark:text-[#fb923c] opacity-80" />
              <p className="text-xs font-bold uppercase text-[#121110] dark:text-[#f5f2eb] mb-1 font-sans">
                {language === 'us' ? 'No matching news articles found' : 'Tidak ada artikel berita yang cocok'}
              </p>
              <p className="text-[11px] text-[#716d66] dark:text-[#a69e91] max-w-sm mx-auto mb-3 font-sans">
                {selectedSentimentFilter !== 'all' || selectedSourceFilter !== 'all' || newsSearchQuery
                  ? (language === 'us' ? 'Try changing sentiment filter, source tab, or clearing search keywords.' : 'Coba ganti filter sentimen, tab sumber berita, atau bersihkan kata kunci pencarian.')
                  : (language === 'us' ? 'No news articles available at the moment.' : 'Belum ada data berita yang tersedia untuk saat ini.')}
              </p>
              {(selectedSentimentFilter !== 'all' || selectedSourceFilter !== 'all' || newsSearchQuery) && (
                <button
                  onClick={() => {
                    setSelectedSentimentFilter('all');
                    setSelectedSourceFilter('all');
                    setNewsSearchQuery('');
                  }}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold uppercase cursor-pointer transition-all ${BTN_PRIMARY_FINTECH}`}
                >
                  {language === 'us' ? 'Show All News' : 'Tampilkan Semua Berita'}
                </button>
              )}
            </div>
              );
            }
            return (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredArticles.map((art) => {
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
                    className="group relative p-3.5 sm:p-5 fintech-card hover:border-[#ea580c]/50 dark:hover:border-[#ea580c]/60 rounded-2xl transition-all cursor-pointer flex flex-col justify-between gap-3 notranslate"
                  >
                    {/* 1. Sumber berita, waktu publikasi, Kategori, Sentimen */}
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1 overflow-hidden">
                        <span className="px-2 py-0.5 rounded-md bg-[#f2ede2] dark:bg-[#201d1a] border border-[#ded6c5] dark:border-[#302b26] text-[#121110] dark:text-[#f5f2eb] font-bold text-[9.5px] uppercase font-mono-num whitespace-nowrap shrink-0">
                          {art.source || 'WARTA PASAR'}
                        </span>
                        {art.category && (
                          <span className="px-2 py-0.5 rounded-md bg-[#f2ede2] dark:bg-[#201d1a] border border-[#ded6c5] dark:border-[#302b26] text-[#544d42] dark:text-[#d6cfc4] font-bold text-[9px] uppercase font-mono-num whitespace-nowrap shrink-0">
                            {art.category}
                          </span>
                        )}
                        <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] font-medium font-mono-num truncate">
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
                          <span className="inline-flex px-2 py-0.5 rounded-md bg-[#f2ede2] dark:bg-[#201d1a] border border-[#ded6c5] dark:border-[#302b26] text-[#544d42] dark:text-[#a69e91] whitespace-nowrap">
                            {language === 'us' ? 'Neutral' : 'Netral'}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* 5. Judul artikel */}
                    <h3 translate="no" className="font-bold text-base sm:text-lg text-[#121110] dark:text-[#f5f2eb] group-hover:text-[#ea580c] dark:group-hover:text-[#fb923c] transition-colors leading-snug tracking-tight font-sans notranslate">
                      {title}
                    </h3>

                    {/* 6. Ringkasan artikel */}
                    <p translate="no" className="text-xs sm:text-[13px] text-[#544d42] dark:text-[#a69e91] leading-relaxed line-clamp-2 font-sans notranslate">
                      {preview}
                    </p>

                    {/* 7. Waktu baca & 8. Tombol BACA LENGKAP */}
                    <div className="flex items-center justify-between pt-2.5 border-t border-[#e5ded1] dark:border-[#302b26] text-[11px] text-[#716d66] dark:text-[#a69e91]">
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
                      <span className="font-bold text-[#ea580c] dark:text-[#fb923c] group-hover:underline flex items-center gap-1 uppercase font-mono-num">
                        {language === 'us' ? 'Read Full' : 'Baca Lengkap'}
                        <ChevronRight className="w-3 h-3" />
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
            );
          })()}
        </div>

        <div className="h-4 pointer-events-none shrink-0" />
      </div>

      {/* Full-Page Article Reader View */}
      <AnimatePresence>
        {selectedArticle && (
          <ArticleDetailPage
            article={selectedArticle}
            currentSymbol={currentSymbol}
            allArticles={filteredArticles.length > 0 ? filteredArticles : newsList}
            language={language}
            onLanguageChange={handleLanguageChange}
            onSelectArticle={handleSelectArticle}
            onBack={handleCloseArticle}
            onOpenSymbolPage={onOpenSymbolPage}
          />
        )}
      </AnimatePresence>
    </div>
  );
});

NewsView.displayName = 'NewsView';
