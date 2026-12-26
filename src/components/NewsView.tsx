import { appMemoryStore } from '../services/appMemoryStore';
import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { SymbolInfo, NewsArticleSummary } from '../types';
import {
  formatNewsTimeAgo,
  calculateReadingTimeMinutes,
  formatReadTime,
  translateTextsViaApi,
  isCorruptTitleId,
  cleanIndonesianMarketText,
  isTodayArticle,
  NewsRegion,
} from '../services/newsService';
import { newsPreloader } from '../services/newsPreloader';
import { speechService } from '../services/speechService';
import { isAlreadyIndonesian } from '../services/newsTranslator';
import { detectNewsSentiment, isDuplicatePreview } from '../utils/newsSentiment';
import { flushCriticalUserState, USER_STATE_HYDRATED_EVENT } from '../services/userStateSync';
import { ArticleDetailPage } from './ArticleDetailPage';
import { CountryFlagIcon } from './CountryFlagIcon';
import { FloatingScrollButtons } from './FloatingScrollButtons';
import { NewsSourceLogo } from './NewsSourceLogo';
import { PairIcon } from './PairIcon';
import { NewsFeedSkeleton, SkeletonLine } from './SkeletonLoader';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import {
  Newspaper,
  Search,
  X,
  Flame,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Globe,
  TrendingUp,
  TrendingDown,
  Minus,
  Layers,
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
  // Region State: defaults to 'all' (Indonesia + Global/US)
  const [newsRegion, setNewsRegion] = useState<NewsRegion>(() => {
    if (typeof window !== 'undefined') {
      const saved = appMemoryStore.getItem('market_news_region_pref');
      if (saved === 'id' || saved === 'us' || saved === 'all') return saved;
    }
    return 'all';
  });

  // Display Language: restore saved preference, defaulting to Indonesian
  const [language, setLanguage] = useState<'id' | 'us'>(() => {
    if (typeof window !== 'undefined') {
      const saved = appMemoryStore.getItem('market_news_lang_pref');
      if (saved === 'id' || saved === 'us') return saved;
    }
    return 'id';
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHydrated = () => {
      const savedRegion = appMemoryStore.getItem('market_news_region_pref');
      if (savedRegion === 'id' || savedRegion === 'us' || savedRegion === 'all') {
        setNewsRegion(savedRegion);
      }
      const savedLang = appMemoryStore.getItem('market_news_lang_pref');
      if (savedLang === 'id' || savedLang === 'us') {
        setLanguage(savedLang);
      }
    };
    window.addEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
    return () => window.removeEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
  }, []);

  const handleLanguageChange = useCallback((newLang: 'id' | 'us') => {
    setLanguage(newLang);
    if (typeof window !== 'undefined') {
      appMemoryStore.setItem('market_news_lang_pref', newLang);
      flushCriticalUserState();
    }
  }, []);

  // News states
  const [newsList, setNewsList] = useState<NewsArticleSummary[]>(() => {
    return newsPreloader.getHeadlines(currentSymbol.code, newsRegion);
  });
  const [isLoadingNews, setIsLoadingNews] = useState<boolean>(() => {
    const initial = newsPreloader.getHeadlines(currentSymbol.code, newsRegion);
    return initial.length === 0 && (
      newsPreloader.isLoadingHeadlines(currentSymbol.code, newsRegion) ||
      !newsPreloader.hasLoadedHeadlines(currentSymbol.code, newsRegion)
    );
  });
  const newsFetchSeqRef = useRef<number>(0);
  const [newsSearchQuery, setNewsSearchQuery] = useState('');
  const [selectedSentimentFilter, setSelectedSentimentFilter] = useState<'all' | 'bullish' | 'bearish' | 'neutral'>('all');
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<string>('all');
  const [selectedSourceFilter, setSelectedSourceFilter] = useState<string>('all');
  const [showAllSources, setShowAllSources] = useState<boolean>(false);
  const [selectedArticle, setSelectedArticle] = useState<NewsArticleSummary | null>(null);

  const handleRegionChange = useCallback((nextRegion: NewsRegion) => {
    if (nextRegion === newsRegion) return;
    setNewsRegion(nextRegion);
    setSelectedSourceFilter('all');
    setShowAllSources(false);
    // Keep article feed language Indonesian so US/Global sources are auto-translated to Indonesian
    setLanguage('id');
    if (typeof window !== 'undefined') {
      appMemoryStore.setItem('market_news_region_pref', nextRegion);
      appMemoryStore.setItem('market_news_lang_pref', 'id');
      flushCriticalUserState();
    }
    const cached = newsPreloader.getHeadlines(currentSymbol.code, nextRegion);
    if (cached && cached.length > 0) {
      setNewsList(cached);
      setIsLoadingNews(false);
    } else {
      setNewsList([]);
      setIsLoadingNews(true);
    }
  }, [currentSymbol.code, newsRegion]);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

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
    const cached = newsPreloader.getHeadlines(currentSymbol.code, newsRegion);
    if (cached && cached.length > 0) {
      setNewsList(cached);
      setIsLoadingNews(false);
    } else {
      setNewsList([]); // Reset immediately so previous pair/region news does not linger!
      setIsLoadingNews(true);
    }
    
    // Subscribe to background preloader updates
    const unsubscribe = newsPreloader.onNewsUpdate((symbol, updatedList) => {
      if (newsFetchSeqRef.current !== seq) return;
      if (symbol === currentSymbol.code && updatedList) {
        const stillInFlight = newsPreloader.isLoadingHeadlines(currentSymbol.code, newsRegion);
        if (updatedList.length > 0 || !stillInFlight) {
          setNewsList(updatedList);
        }
        setIsLoadingNews(stillInFlight && updatedList.length === 0);
      }
    });

    // Background refresh
    newsPreloader.preloadHeadlines(currentSymbol.code, newsRegion).then((data) => {
      if (newsFetchSeqRef.current !== seq) return;
      if (data && data.length > 0) {
        setNewsList(data);
      }
    }).finally(() => {
      if (newsFetchSeqRef.current !== seq) return;
      setIsLoadingNews(newsPreloader.isLoadingHeadlines(currentSymbol.code, newsRegion));
    });

    // Background auto-sync every 45 seconds
    const autoSyncInterval = setInterval(() => {
      newsPreloader.preloadHeadlines(currentSymbol.code, newsRegion).then((data) => {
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
      newsPreloader.preloadHeadlines(currentSymbol.code, newsRegion).then((data) => {
        if (newsFetchSeqRef.current !== daySeq) return;
        if (data) {
          setNewsList(data);
        }
      }).finally(() => {
        if (newsFetchSeqRef.current !== daySeq) return;
        setIsLoadingNews(newsPreloader.isLoadingHeadlines(currentSymbol.code, newsRegion));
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
  }, [currentSymbol.code, newsRegion]);

  // Refresh handler
  const handleRefreshNews = useCallback(async () => {
    const seq = ++newsFetchSeqRef.current;
    setIsLoadingNews(true);
    try {
      const data = await newsPreloader.preloadHeadlines(currentSymbol.code, newsRegion);
      if (newsFetchSeqRef.current !== seq) return;
      if (data && data.length > 0) {
        setNewsList(data);
      }
    } catch (err) {
      console.error('[NewsView] error refreshing news:', err);
    } finally {
      if (newsFetchSeqRef.current === seq) {
        setIsLoadingNews(newsPreloader.isLoadingHeadlines(currentSymbol.code, newsRegion));
      }
    }
  }, [currentSymbol.code, newsRegion]);

  const translatingTitlesRef = useRef<Set<string>>(new Set());
  const failedTranslationRef = useRef<Set<string>>(new Set());
  const [, setTranslationTick] = useState<number>(0);

  const isArticleIndonesianReady = useCallback((item: NewsArticleSummary): boolean => {
    if (item.region === 'id' || item.originalLanguage === 'id') return true;
    if (isAlreadyIndonesian(item.title)) return true;
    if (
      item.titleId &&
      item.titleId.trim().toLowerCase() !== item.title.trim().toLowerCase() &&
      !isCorruptTitleId(item.titleId, item.title)
    ) {
      return true;
    }
    return false;
  }, []);

  // Auto-translate ALL English headlines (including US/Global region) to Indonesian via online Prexzy AI
  useEffect(() => {
    if (language !== 'id' || newsList.length === 0) return;

    const needsTranslation = newsList.filter(
      (item) =>
        !isArticleIndonesianReady(item) &&
        !translatingTitlesRef.current.has(item.title) &&
        !failedTranslationRef.current.has(item.title)
    );

    if (needsTranslation.length === 0) return;

    // Dispatch up to 2 batches of 8 titles concurrently for fast skeleton -> Indonesian transitions
    const BATCH_SIZE = 8;
    const batches: string[][] = [];
    const selected = needsTranslation.slice(0, 16).map((a) => a.title);
    for (let i = 0; i < selected.length; i += BATCH_SIZE) {
      batches.push(selected.slice(i, i + BATCH_SIZE));
    }

    selected.forEach((t) => translatingTitlesRef.current.add(t));
    let isCancelled = false;

    batches.forEach((batchTitles) => {
      translateTextsViaApi(batchTitles, 'id')
        .then((translations) => {
          if (isCancelled) return;
          const validMap = new Map<string, string>();
          batchTitles.forEach((orig, idx) => {
            const rawTrans = Array.isArray(translations) ? translations[idx] : '';
            const cleaned = rawTrans ? cleanIndonesianMarketText(rawTrans) : '';
            if (cleaned && cleaned.toLowerCase() !== orig.trim().toLowerCase() && !isCorruptTitleId(cleaned, orig)) {
              validMap.set(orig, cleaned);
            } else {
              failedTranslationRef.current.add(orig);
            }
            translatingTitlesRef.current.delete(orig);
          });

          if (validMap.size > 0) {
            setNewsList((prevList) => {
              let changed = false;
              const nextList = prevList.map((item) => {
                const transTitle = validMap.get(item.title);
                if (!transTitle) return item;
                const transPreview =
                  !item.previewId ||
                  item.previewId === item.preview ||
                  item.preview === item.title ||
                  isCorruptTitleId(item.previewId, item.preview)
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
                return item;
              });
              return changed ? nextList : prevList;
            });
          }
          setTranslationTick((t) => t + 1);
        })
        .catch((err) => {
          console.warn('[NewsView] auto-translation error:', err);
          if (!isCancelled) {
            batchTitles.forEach((orig) => {
              translatingTitlesRef.current.delete(orig);
              failedTranslationRef.current.add(orig);
            });
            setTranslationTick((t) => t + 1);
          }
        });
    });

    return () => {
      isCancelled = true;
    };
  }, [language, newsList, isArticleIndonesianReady]);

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

    const CRYPTO_REGEX = /\b(bitcoin|btc|ethereum|eth|solana|altcoin|crypto|kripto|kalshi|memecoin|meme coin|uniswap|airdrop|binance|dogecoin|doge|shiba|shib|tether|usdt|usdc|tokenized|defi|nft|web3|blockchain|cardano|ripple|xrp|pump\.fun|avalanche|avax|polkadot|chainlink|pepe|wif|tron|trx|toncoin|bybit|coinbase|kraken|okx|metamask|ledger|cold wallet|crypto deriv|saham kripto|aset kripto)\b/i;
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

  // Always compute accurate bilingual sentiment from headline + summary so filters & badges match 100%
  const resolvedArticlesForSymbol = useMemo(() => {
    return baseArticlesForSymbol.map((item) => {
      const displayTitle = language === 'us'
        ? item.title
        : (item.titleId && item.titleId !== item.title && !isCorruptTitleId(item.titleId, item.title)
          ? item.titleId
          : item.title);
      const displayPreview = language === 'us'
        ? item.preview
        : (item.previewId && item.previewId !== item.preview && !isCorruptTitleId(item.previewId, item.preview)
          ? item.previewId
          : item.preview);
      const accurateSentiment = detectNewsSentiment(
        `${displayTitle || ''}`,
        `${displayPreview || ''}`
      );
      return item.sentiment === accurateSentiment
        ? item
        : { ...item, sentiment: accurateSentiment };
    });
  }, [baseArticlesForSymbol, language]);

  // Dynamically extract unique sources from existing articles
  const availableSources = useMemo(() => {
    const countsMap = new Map<string, { count: number; logoId?: string; domain?: string }>();
    for (const art of resolvedArticlesForSymbol) {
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
  }, [resolvedArticlesForSymbol]);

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

  // Articles narrowed by category, source, and search (used to compute live sentiment counts)
  const preSentimentArticles = useMemo(() => {
    const q = newsSearchQuery.trim().toLowerCase();
    return resolvedArticlesForSymbol.filter((item) => {
      if (selectedCategoryFilter !== 'all' && item.category !== selectedCategoryFilter) {
        return false;
      }
      if (selectedSourceFilter !== 'all') {
        const itemSource = (item.source || '').trim().toLowerCase();
        const targetSource = selectedSourceFilter.trim().toLowerCase();
        if (itemSource !== targetSource) {
          return false;
        }
      }
      if (q) {
        const title = (language === 'us' ? item.title : (item.titleId || item.title)).toLowerCase();
        const preview = (language === 'us' ? item.preview : (item.previewId || item.preview)).toLowerCase();
        const tags = (item.tags || []).join(' ').toLowerCase();
        const source = (item.source || '').toLowerCase();
        return title.includes(q) || preview.includes(q) || tags.includes(q) || source.includes(q);
      }
      return true;
    });
  }, [
    resolvedArticlesForSymbol,
    selectedCategoryFilter,
    selectedSourceFilter,
    newsSearchQuery,
    language,
  ]);

  const sentimentCounts = useMemo(() => {
    const counts = { all: preSentimentArticles.length, bullish: 0, bearish: 0, neutral: 0 };
    for (const item of preSentimentArticles) {
      if (item.sentiment === 'bullish') counts.bullish += 1;
      else if (item.sentiment === 'bearish') counts.bearish += 1;
      else counts.neutral += 1;
    }
    return counts;
  }, [preSentimentArticles]);

  // Filtered and strictly sorted articles (Newest first)
  const filteredArticles = useMemo(() => {
    const list =
      selectedSentimentFilter === 'all'
        ? preSentimentArticles
        : preSentimentArticles.filter((item) => item.sentiment === selectedSentimentFilter);

    return [...list].sort((a, b) => {
      const timeA = typeof a.published === 'number' ? (a.published > 1e11 ? a.published / 1000 : a.published) : 0;
      const timeB = typeof b.published === 'number' ? (b.published > 1e11 ? b.published / 1000 : b.published) : 0;
      return timeB - timeA;
    });
  }, [preSentimentArticles, selectedSentimentFilter]);

  const formatCategoryLabel = (cat?: string) => {
    const raw = (cat || '').trim().toLowerCase();
    if (!raw) return '';
    if (language === 'us') {
      return raw.charAt(0).toUpperCase() + raw.slice(1);
    }
    if (raw === 'commodities' || raw === 'futures') return 'Komoditas';
    if (raw === 'forex') return 'Valas';
    if (raw === 'indices' || raw === 'stock') return 'Indeks';
    if (raw === 'crypto') return 'Kripto';
    if (raw === 'macro') return 'Makro';
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  };

  return (
    <div
      id="market_news_intelligence_view"
      translate="no"
      className="w-full h-full flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] font-['Plus_Jakarta_Sans',sans-serif] notranslate relative overflow-hidden"
    >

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
                <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#131722] dark:text-[#e5e5e5] tracking-tight uppercase truncate leading-tight">
                  {language === 'us' ? 'MARKET NEWS & SENTIMENT' : 'BERITA PASAR GLOBAL'}
                </h1>
              </div>
            </div>

            {/* Right Floating Capsule: Symbol Switcher */}
            <button
              type="button"
              onClick={onOpenSymbolPage}
              className="pointer-events-auto relative h-[50px] shrink-0 rounded-full fintech-capsule px-3.5 sm:px-4 flex items-center gap-1.5 hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] active:scale-95 text-[#131722] dark:text-[#e5e5e5] transition-all cursor-pointer text-xs font-bold uppercase font-mono-num"
              title="Ganti Pasangan Pasar"
            >
              <PairIcon symbol={currentSymbol} size="sm" variant="single" className="shrink-0" />
              <span className="text-[#ea580c] dark:text-[#fb923c] font-black">{currentSymbol.code}</span>
              <span className="text-[10px] text-[#737373] dark:text-[#8a8a8a] hidden sm:inline">({currentSymbol.nameId || currentSymbol.name})</span>
            </button>
          </div>
        </header>
      )}

      {/* Scrollable Feed Wrapper */}
      <div
        ref={scrollContainerRef}
        className="w-full h-full overflow-y-auto overscroll-y-contain relative z-10"
        style={{
          WebkitOverflowScrolling: 'touch',
          touchAction: 'pan-y',
        }}
      >
      {/* Main Content Area */}
      <div className={`max-w-4xl lg:max-w-6xl mx-auto w-full px-3 sm:px-6 ${hideHeader && topTabsSlot ? 'pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(68px+max(10px,env(safe-area-inset-top,10px)))]' : hideHeader ? 'pt-[calc(108px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(112px+max(10px,env(safe-area-inset-top,10px)))]' : 'pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(64px+max(10px,env(safe-area-inset-top,10px)))]'} pb-28 sm:pb-28 space-y-3.5 sm:space-y-4 flex-1`}>
        {topTabsSlot && <div className="w-full">{topTabsSlot}</div>}
        {/* Search & Filter Bar */}
        <div className="p-3.5 sm:p-4 fintech-card rounded-2xl space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-[#737373] dark:text-[#8a8a8a] pointer-events-none" />
            <input
              type="text"
              value={newsSearchQuery}
              onChange={(e) => setNewsSearchQuery(e.target.value)}
              placeholder={language === 'us' ? 'Search news, symbols, topics...' : 'Cari berita, pair, atau topik...'}
              className="w-full h-10 pl-9 pr-9 text-[13px] fintech-input rounded-xl text-[#131722] dark:text-[#e5e5e5] placeholder-[#737373] dark:placeholder-[#8a8a8a] focus:outline-none focus:border-[#ea580c] font-sans font-medium transition-colors"
            />
            {newsSearchQuery && (
              <button
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => setNewsSearchQuery('')}
                className="w-7 h-7 absolute right-1.5 top-1/2 -translate-y-1/2 text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] flex items-center justify-center cursor-pointer rounded-md"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Region Segmented Filter: symmetrical concise labels on mobile, descriptive on tablet/desktop */}
          <div
            role="tablist"
            aria-label={language === 'us' ? 'News Region' : 'Wilayah Berita'}
            className="grid grid-cols-3 gap-1 p-1 rounded-full bg-[#f5f5f5] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39]"
          >
            {(
              [
                {
                  id: 'all' as const,
                  shortLabel: language === 'us' ? 'All' : 'Semua',
                  fullLabel: language === 'us' ? 'All Regions' : 'Semua Wilayah',
                },
                {
                  id: 'id' as const,
                  shortLabel: 'ID',
                  fullLabel: 'Indonesia',
                },
                {
                  id: 'us' as const,
                  shortLabel: 'US',
                  fullLabel: 'US / Global',
                },
              ]
            ).map((opt) => {
              const isSelected = newsRegion === opt.id;
              return (
                <button
                  key={opt.id}
                  id={`btn_news_region_${opt.id}`}
                  role="tab"
                  aria-selected={isSelected}
                  type="button"
                  onClick={() => handleRegionChange(opt.id)}
                  className={`h-8 px-2 rounded-full text-xs font-bold whitespace-nowrap cursor-pointer transition-all active:scale-[0.96] flex items-center justify-center gap-1.5 min-w-0 border ${
                    isSelected
                      ? 'bg-[#ea580c] border-[#ea580c] text-[#ffffff]'
                      : 'border-transparent bg-transparent text-[#525252] dark:text-[#a3a3a3] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                  }`}
                >
                  {opt.id === 'all' ? (
                    <Globe
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isSelected ? 'text-[#ffffff]' : 'opacity-80'
                      }`}
                    />
                  ) : (
                    <CountryFlagIcon country={opt.id.toUpperCase()} size={12} className="shrink-0" />
                  )}
                  <span className="sm:hidden whitespace-nowrap">{opt.shortLabel}</span>
                  <span className="hidden sm:inline whitespace-nowrap">{opt.fullLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Clean 4-Column Sentiment Segmented Filter with Symbols & Live Counts */}
          <div className="grid grid-cols-4 gap-1 p-1 rounded-full bg-[#f5f5f5] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39]">
            {(['all', 'bullish', 'bearish', 'neutral'] as const).map((sent) => {
              const isSelected = selectedSentimentFilter === sent;
              const label = language === 'us'
                ? (sent === 'all' ? 'All' : sent === 'bullish' ? 'Bullish' : sent === 'bearish' ? 'Bearish' : 'Neutral')
                : (sent === 'all' ? 'Semua' : sent === 'bullish' ? 'Bullish' : sent === 'bearish' ? 'Bearish' : 'Netral');
              const count = sentimentCounts[sent];
              const activeClass =
                sent === 'bullish'
                  ? 'bg-[#089981] text-[#ffffff]'
                  : sent === 'bearish'
                  ? 'bg-[#f23645] text-[#ffffff]'
                  : sent === 'neutral'
                  ? 'bg-[#131722] dark:bg-[#e5e5e5] text-[#ffffff] dark:text-[#131722]'
                  : 'bg-[#ea580c] text-[#ffffff]';
              const SentimentIcon =
                sent === 'bullish'
                  ? TrendingUp
                  : sent === 'bearish'
                  ? TrendingDown
                  : sent === 'neutral'
                  ? Minus
                  : Layers;
              const iconTone = isSelected
                ? 'text-current opacity-95'
                : sent === 'bullish'
                ? 'text-[#2f6b43] dark:text-[#6ec089]'
                : sent === 'bearish'
                ? 'text-[#b04b36] dark:text-[#eb8c76]'
                : sent === 'neutral'
                ? 'text-[#737373] dark:text-[#8a8a8a]'
                : 'text-[#ea580c] dark:text-[#fb923c]';
              return (
                <button
                  key={sent}
                  type="button"
                  id={`btn_news_sentiment_${sent}`}
                  onClick={() => setSelectedSentimentFilter(sent)}
                  className={`h-8 px-0.5 sm:px-2 rounded-full text-[10px] sm:text-xs font-bold tracking-[-0.01em] sm:tracking-normal whitespace-nowrap cursor-pointer transition-all active:scale-[0.96] flex items-center justify-center gap-0.5 sm:gap-1 min-w-0 ${
                    isSelected
                      ? activeClass
                      : 'text-[#404040] dark:text-[#e5e5e5] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                  }`}
                >
                  <SentimentIcon className={`w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0 ${iconTone}`} />
                  <span className="whitespace-nowrap">{label}</span>
                  <span
                    className={`font-mono-num text-[9px] sm:text-[10px] tabular-nums shrink-0 ${
                      isSelected ? 'opacity-90' : 'opacity-65'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Symmetrical Collapsible Source Grid — only shown when 2+ sources exist */}
          {availableSources.length > 1 && (() => {
            const COLLAPSED_COUNT = 4;
            const selectedIdx = selectedSourceFilter === 'all'
              ? -1
              : availableSources.findIndex(
                  (s) => s.name.toLowerCase() === selectedSourceFilter.toLowerCase()
                );
            const hasMoreSources = availableSources.length > COLLAPSED_COUNT;
            const isExpanded = showAllSources || selectedIdx >= COLLAPSED_COUNT;
            const visibleSources = hasMoreSources && !isExpanded
              ? availableSources.slice(0, COLLAPSED_COUNT)
              : availableSources;
            const hiddenCount = availableSources.length - COLLAPSED_COUNT;

            return (
              <div className="pt-2.5 border-t border-[#e5e5e5] dark:border-[#2a2e39] space-y-2 select-none">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                    {language === 'us' ? `Sources (${availableSources.length})` : `Sumber (${availableSources.length})`}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedSourceFilter('all')}
                    className={`h-6 px-2.5 rounded-full border text-[11px] font-bold whitespace-nowrap cursor-pointer transition-all active:scale-[0.96] flex items-center gap-1.5 ${
                      selectedSourceFilter === 'all'
                        ? 'bg-[#ea580c] border-[#ea580c] text-[#ffffff]'
                        : 'bg-[#ffffff] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] text-[#737373] dark:text-[#8a8a8a] hover:border-[#d4d4d4] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                    }`}
                  >
                    <span>{language === 'us' ? 'All' : 'Semua'}</span>
                    <span className="font-mono-num text-[10px] tabular-nums opacity-85">
                      {resolvedArticlesForSymbol.length}
                    </span>
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
                  {visibleSources.map((sourceItem) => {
                    const isSelected = selectedSourceFilter.toLowerCase() === sourceItem.name.toLowerCase();
                    return (
                      <button
                        key={sourceItem.name}
                        type="button"
                        onClick={() => setSelectedSourceFilter(sourceItem.name)}
                        className={`group relative overflow-hidden h-9 px-2.5 rounded-xl border text-[11px] font-bold cursor-pointer transition-all active:scale-[0.97] flex items-center justify-between gap-2 min-w-0 last:odd:col-span-2 sm:last:odd:col-span-1 ${
                          isSelected
                            ? 'bg-[#ea580c] border-[#ea580c] text-[#ffffff]'
                            : 'bg-[#ffffff] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] hover:border-[#d4d4d4] dark:hover:border-[#404040]'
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
                        <span className="relative z-10 truncate text-left">{sourceItem.name}</span>
                        <span className={`relative z-10 font-mono-num text-[10px] tabular-nums shrink-0 ${isSelected ? 'opacity-95' : 'opacity-70'}`}>
                          {sourceItem.count}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {hasMoreSources && (
                  <button
                    type="button"
                    onClick={() => setShowAllSources((prev) => !prev)}
                    className="w-full pt-0.5 flex items-center justify-center gap-1 text-[11px] font-semibold text-[#737373] dark:text-[#8a8a8a] hover:text-[#ea580c] dark:hover:text-[#fb923c] transition-colors cursor-pointer"
                  >
                    <span>
                      {isExpanded
                        ? (language === 'us' ? 'Show fewer sources' : 'Ringkas sumber')
                        : (language === 'us' ? `Show ${hiddenCount} more sources` : `Tampilkan ${hiddenCount} sumber lainnya`)}
                    </span>
                    {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                )}
              </div>
            );
          })()}
        </div>

        {/* Articles List */}
        <div className="space-y-4">
          {(() => {
            const isNewsSyncing =
              isLoadingNews ||
              newsPreloader.isLoadingHeadlines(currentSymbol.code, newsRegion) ||
              (!newsPreloader.hasLoadedHeadlines(currentSymbol.code, newsRegion) && baseArticlesForSymbol.length === 0);
            if (filteredArticles.length === 0 && isNewsSyncing) {
              return <NewsFeedSkeleton count={5} />;
            }
            if (filteredArticles.length === 0) {
              return (
            <div className="p-12 text-center rounded-2xl fintech-card text-[#737373] dark:text-[#8a8a8a]">
              <Newspaper className="w-8 h-8 mx-auto mb-2 text-[#ea580c] dark:text-[#fb923c] opacity-80" />
              <p className="text-xs font-bold uppercase text-[#131722] dark:text-[#e5e5e5] mb-1 font-sans">
                {language === 'us' ? 'No matching news articles found' : 'Tidak ada artikel berita yang cocok'}
              </p>
              <p className="text-[11px] text-[#737373] dark:text-[#8a8a8a] max-w-sm mx-auto mb-3 font-sans">
                {selectedSentimentFilter !== 'all' || selectedSourceFilter !== 'all' || newsSearchQuery
                  ? (language === 'us' ? 'Try changing news region, sentiment filter, source tab, or clearing search keywords.' : 'Coba ganti wilayah berita, filter sentimen, tab sumber berita, atau bersihkan kata kunci pencarian.')
                  : newsRegion !== 'all'
                  ? (language === 'us' ? `No ${newsRegion.toUpperCase()} news articles available for ${currentSymbol.code} today.` : `Belum ada berita wilayah ${newsRegion === 'id' ? 'Indonesia' : 'US / Global'} untuk ${currentSymbol.code} hari ini.`)
                  : (language === 'us' ? 'No news articles available at the moment.' : 'Belum ada data berita yang tersedia untuk saat ini.')}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {(selectedSentimentFilter !== 'all' || selectedSourceFilter !== 'all' || newsSearchQuery) && (
                  <button
                    onClick={() => {
                      setSelectedSentimentFilter('all');
                      setSelectedSourceFilter('all');
                      setNewsSearchQuery('');
                    }}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold uppercase cursor-pointer transition-all ${BTN_PRIMARY_FINTECH}`}
                  >
                    {language === 'us' ? 'Reset Filters' : 'Reset Filter'}
                  </button>
                )}
                {newsRegion !== 'all' && (
                  <button
                    onClick={() => handleRegionChange('all')}
                    className="px-3.5 py-1.5 rounded-lg text-xs font-bold uppercase cursor-pointer transition-all border border-[#e5e5e5] dark:border-[#2a2e39] bg-[#f0f0f0] dark:bg-[#1e222d] text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/50"
                  >
                    {language === 'us' ? 'Show All Regions' : 'Tampilkan Semua Wilayah'}
                  </button>
                )}
              </div>
            </div>
              );
            }
            return (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredArticles.map((art) => {
                const isWaitingForTranslation =
                  language === 'id' &&
                  !isArticleIndonesianReady(art) &&
                  !failedTranslationRef.current.has(art.title);

                if (isWaitingForTranslation) {
                  return (
                    <div
                      key={art.id}
                      aria-busy="true"
                      aria-label="Menerjemahkan artikel ke Bahasa Indonesia"
                      className="group relative overflow-hidden p-4 sm:p-5 fintech-card rounded-2xl flex flex-col justify-between gap-3"
                    >
                      <NewsSourceLogo
                        source={art.source || 'Warta Pasar'}
                        sourceLogoId={art.sourceLogoId}
                        sourceDomain={art.sourceDomain}
                        size="lg"
                        variant="watermark"
                        corner="br"
                        className="absolute -right-2.5 -bottom-3 z-0"
                      />
                      <div className="relative z-10 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <div className="flex items-center gap-1.5 min-w-0 text-[#737373] dark:text-[#8a8a8a]">
                            <span className="font-bold text-[#131722] dark:text-[#e5e5e5] truncate">
                              {art.source || 'Warta Pasar'}
                            </span>
                            {newsRegion === 'all' && art.region && (
                              <>
                                <span aria-hidden="true" className="text-[#e5e5e5] dark:text-[#404040] shrink-0">·</span>
                                <span className="inline-flex items-center gap-1 font-mono-num text-[10px] font-semibold uppercase tracking-wide shrink-0 text-[#404040] dark:text-[#e5e5e5]">
                                  <CountryFlagIcon country={art.region.toUpperCase()} size={9} />
                                  {art.region.toUpperCase()}
                                </span>
                              </>
                            )}
                          </div>
                          <span className="text-[10.5px] font-semibold text-[#ea580c] dark:text-[#fb923c] whitespace-nowrap shrink-0">
                            Menerjemahkan...
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[10.5px] text-[#737373] dark:text-[#8a8a8a] leading-tight">
                          <span className="font-mono-num">
                            {formatNewsTimeAgo(art.published, language)}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-2 py-0.5">
                        <SkeletonLine className="h-4 w-11/12" />
                        <SkeletonLine className="h-4 w-4/5" />
                        <SkeletonLine className="h-3 w-full mt-1" />
                      </div>

                      <div className="flex items-center justify-between pt-2.5 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                        <SkeletonLine className="h-3 w-20" />
                        <SkeletonLine className="h-3 w-24" accent />
                      </div>
                    </div>
                  );
                }

                const title = language === 'us'
                  ? art.title
                  : (art.titleId && art.titleId !== art.title && !isCorruptTitleId(art.titleId, art.title)
                    ? art.titleId
                    : art.title);
                const preview = language === 'us'
                  ? art.preview
                  : (art.previewId && art.previewId !== art.preview && !isCorruptTitleId(art.previewId, art.preview)
                    ? art.previewId
                    : (art.preview || art.title));
                const sentiment = art.sentiment || 'neutral';
                const showPreview = !isDuplicatePreview(title, preview);
                const categoryLabel = formatCategoryLabel(art.category);

                return (
                  <article
                    key={art.id}
                    onClick={() => handleSelectArticle(art)}
                    translate="no"
                    className="group relative overflow-hidden p-4 sm:p-5 fintech-card hover:border-[#ea580c]/50 dark:hover:border-[#ea580c]/60 rounded-2xl transition-colors cursor-pointer flex flex-col justify-between gap-3 notranslate"
                  >
                    <NewsSourceLogo
                      source={art.source || 'Warta Pasar'}
                      sourceLogoId={art.sourceLogoId}
                      sourceDomain={art.sourceDomain}
                      size="lg"
                      variant="watermark"
                      corner="br"
                      className="absolute -right-2.5 -bottom-3 z-0"
                    />
                    {/* Clean Two-Row Editorial Metadata Header (zero truncation on mobile) */}
                    <div className="relative z-10 space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5 min-w-0 text-[#737373] dark:text-[#8a8a8a]">
                          <span className="font-bold text-[#131722] dark:text-[#e5e5e5] truncate">
                            {art.source || 'Warta Pasar'}
                          </span>
                          {newsRegion === 'all' && art.region && (
                            <>
                              <span aria-hidden="true" className="text-[#e5e5e5] dark:text-[#404040] shrink-0">·</span>
                              <span className="inline-flex items-center gap-1 font-mono-num text-[10px] font-semibold uppercase tracking-wide shrink-0 text-[#404040] dark:text-[#e5e5e5]">
                                <CountryFlagIcon country={art.region.toUpperCase()} size={9} />
                                {art.region.toUpperCase()}
                              </span>
                            </>
                          )}
                        </div>

                        {/* Quiet Inline Sentiment Label with Icon */}
                        <span
                          className={`inline-flex items-center gap-1 text-[11px] font-bold whitespace-nowrap shrink-0 ${
                            sentiment === 'bullish'
                              ? 'text-[#2f6b43] dark:text-[#6ec089]'
                              : sentiment === 'bearish'
                              ? 'text-[#b04b36] dark:text-[#eb8c76]'
                              : 'text-[#737373] dark:text-[#8a8a8a]'
                          }`}
                        >
                          {sentiment === 'bullish' ? (
                            <TrendingUp className="w-3 h-3 shrink-0" />
                          ) : sentiment === 'bearish' ? (
                            <TrendingDown className="w-3 h-3 shrink-0" />
                          ) : (
                            <Minus className="w-3 h-3 shrink-0" />
                          )}
                          <span>
                            {sentiment === 'bullish'
                              ? 'Bullish'
                              : sentiment === 'bearish'
                              ? 'Bearish'
                              : language === 'us'
                              ? 'Neutral'
                              : 'Netral'}
                          </span>
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap text-[10.5px] text-[#737373] dark:text-[#8a8a8a] leading-tight">
                        {categoryLabel && (
                          <>
                            <span className="font-medium text-[#404040] dark:text-[#e5e5e5]">{categoryLabel}</span>
                            <span aria-hidden="true" className="text-[#e5e5e5] dark:text-[#404040]">·</span>
                          </>
                        )}
                        <span className="font-mono-num">
                          {formatNewsTimeAgo(art.published, language)}
                        </span>
                      </div>
                    </div>

                    {/* Headline & Optional Non-Duplicate Summary */}
                    <div className="relative z-10 space-y-1.5">
                      <h3
                        translate="no"
                        className="font-bold text-[15px] sm:text-[16.5px] text-[#131722] dark:text-[#e5e5e5] group-hover:text-[#ea580c] dark:group-hover:text-[#fb923c] transition-colors leading-snug tracking-tight font-sans notranslate"
                      >
                        {title}
                      </h3>
                      {showPreview && (
                        <p
                          translate="no"
                          className="text-xs sm:text-[13px] text-[#404040] dark:text-[#8a8a8a] leading-relaxed line-clamp-2 font-sans notranslate"
                        >
                          {preview}
                        </p>
                      )}
                    </div>

                    {/* Footer: Reading Time & Read More */}
                    <div className="relative z-10 flex items-center justify-between pt-2.5 border-t border-[#e5e5e5] dark:border-[#2a2e39] text-[11.5px] text-[#737373] dark:text-[#8a8a8a]">
                      <span className="font-medium font-mono-num">
                        {(() => {
                          const cached = newsPreloader.getCachedArticle(art.storyPath);
                          const minutes = cached?.readTimeMinutes
                            || (cached?.paragraphs?.length ? calculateReadingTimeMinutes(cached.paragraphs) : null)
                            || (typeof art.readTimeMinutes === 'number' && art.readTimeMinutes > 0 ? art.readTimeMinutes : null)
                            || calculateReadingTimeMinutes(art.preview || art.previewId || art.title);
                          return formatReadTime(minutes, language);
                        })()}
                      </span>
                      <span className="font-semibold text-[#ea580c] dark:text-[#fb923c] group-hover:underline flex items-center gap-0.5">
                        {language === 'us' ? 'Read more' : 'Baca selengkapnya'}
                        <ChevronRight className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
            );
          })()}
        </div>

        <div className="h-4 pointer-events-none shrink-0" />
      </div>
      </div>

      {/* Floating Arrow Up / Down Scroll Controls */}
      <FloatingScrollButtons containerRef={scrollContainerRef} idPrefix="news" />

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
