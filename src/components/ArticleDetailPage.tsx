import { appMemoryStore } from '../services/appMemoryStore';
import { flushCriticalUserState } from '../services/userStateSync';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  Clock,
  BookOpen,
  Volume2,
  VolumeX,
  Copy,
  Check,
  Flame,
  ChevronRight,
  ShieldCheck,
  TrendingUp,
  TrendingDown,
  Minus,
} from 'lucide-react';
import { NewsArticleSummary, NewsArticleDetail, SymbolInfo } from '../types';
import { BTN_ACTIVE_FINTECH, BTN_TAB_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import {
  fetchArticleDetail,
  formatNewsTimeAgo,
  safeString,
  calculateReadingTimeMinutes,
  formatReadTime,
  translateTextsViaApi,
  translateHeadlineClient,
  isCorruptTitleId,
  cleanIndonesianMarketText,
  buildRichMarketAnalysisParagraphs,
} from '../services/newsService';
import { newsPreloader } from '../services/newsPreloader';
import { speechService } from '../services/speechService';
import { isAlreadyIndonesian } from '../services/newsTranslator';
import { VoiceSpeedDropdown } from './VoiceSpeedDropdown';
import { NewsSourceLogo } from './NewsSourceLogo';
import { PairIcon } from './PairIcon';
import { ArticleDetailSkeleton } from './SkeletonLoader';
import { updateDocumentSEO, TAB_SEO_CONFIGS, getBaseOrigin } from '../utils/seo';

interface ArticleDetailPageProps {
  article: NewsArticleSummary;
  currentSymbol: SymbolInfo;
  allArticles?: NewsArticleSummary[];
  language?: 'id' | 'us';
  onLanguageChange?: (lang: 'id' | 'us') => void;
  onSelectArticle?: (art: NewsArticleSummary) => void;
  onBack: () => void;
  onOpenSymbolPage?: () => void;
}

export const ArticleDetailPage: React.FC<ArticleDetailPageProps> = ({
  article,
  currentSymbol,
  allArticles = [],
  language: propLanguage,
  onLanguageChange,
  onSelectArticle,
  onBack,
  onOpenSymbolPage,
}) => {
  // Active language: defaults to 'id'
  const [lang, setLang] = useState<'id' | 'us'>(() => {
    if (propLanguage) return propLanguage;
    if (typeof window !== 'undefined') {
      const saved = appMemoryStore.getItem('market_news_lang_pref');
      if (saved === 'us' || saved === 'id') return saved;
    }
    return 'id'; // Default ID
  });

  // Sync with prop if changed from parent
  useEffect(() => {
    if (propLanguage && propLanguage !== lang) {
      setLang(propLanguage);
    }
  }, [propLanguage]);

  const handleLanguageChange = (newLang: 'id' | 'us') => {
    // Stop voice playback immediately when switching language
    speechService.stop();
    setLang(newLang);
    if (onLanguageChange) {
      onLanguageChange(newLang);
    }
    if (typeof window !== 'undefined') {
      appMemoryStore.setItem('market_news_lang_pref', newLang);
      flushCriticalUserState();
    }
  };

  const [detail, setDetail] = useState<NewsArticleDetail | null>(() => {
    return newsPreloader.getCachedArticle(article.storyPath);
  });

  // English paragraphs (original)
  const [englishParas, setEnglishParas] = useState<string[]>(() => {
    const cached = newsPreloader.getCachedArticle(article.storyPath);
    if (cached?.paragraphs && cached.paragraphs.length > 0) return cached.paragraphs;
    return article.preview ? [article.preview] : [];
  });

  // Indonesian title (translated)
  const [indonesianTitle, setIndonesianTitle] = useState<string>(() => {
    const cached = newsPreloader.getCachedArticle(article.storyPath);
    const origTitle = cached?.title || article.title;
    if (isAlreadyIndonesian(origTitle)) return cleanIndonesianMarketText(origTitle);
    const candidate = cached?.titleId || article.titleId || '';
    if (candidate && !isCorruptTitleId(candidate, origTitle) && candidate !== origTitle) {
      return cleanIndonesianMarketText(candidate);
    }
    return '';
  });

  // Indonesian paragraphs (translated)
  const [indonesianParas, setIndonesianParas] = useState<string[]>(() => {
    const cached = newsPreloader.getCachedArticle(article.storyPath);
    if (cached?.paragraphs && cached.paragraphs.length > 0 && cached.paragraphs.every((p) => isAlreadyIndonesian(p))) {
      return cached.paragraphs.map((p) => cleanIndonesianMarketText(p));
    }
    if (cached?.paragraphsId && cached.paragraphsId.length > 0 && !cached.paragraphsId.some((p, i) => isCorruptTitleId(p, cached.paragraphs?.[i]))) {
      return cached.paragraphsId.map((p) => cleanIndonesianMarketText(p));
    }
    return [];
  });

  const [isTranslatingId, setIsTranslatingId] = useState<boolean>(() => {
    const cached = newsPreloader.getCachedArticle(article.storyPath);
    if (!cached || !cached.paragraphs || cached.paragraphs.length === 0) return false;
    const titleReady = isAlreadyIndonesian(cached.title) || (Boolean(cached.titleId) && cached.titleId !== cached.title && !isCorruptTitleId(cached.titleId, cached.title));
    const parasReady =
      cached.paragraphs.every((p) => isAlreadyIndonesian(p)) ||
      Boolean(cached.paragraphsId && cached.paragraphsId.length > 0 && !cached.paragraphsId.some((p, i) => isCorruptTitleId(p, cached.paragraphs?.[i])));
    return !titleReady || !parasReady;
  });
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    const cached = newsPreloader.getCachedArticle(article.storyPath);
    return !cached || !cached.paragraphs || cached.paragraphs.length <= 1;
  });
  const detailFetchSeqRef = useRef<number>(0);
  const translateSeqRef = useRef<number>(0);

  const [fontSize, setFontSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [isSpeaking, setIsSpeaking] = useState<boolean>(() => speechService.isSpeaking());
  const [copied, setCopied] = useState<boolean>(false);
  const [scrollProgress, setScrollProgress] = useState<number>(0);
  const contentContainerRef = useRef<HTMLDivElement>(null);

  // Subscribe to speech service state changes & auto-terminate voice on unmount
  useEffect(() => {
    const unsubscribe = speechService.subscribe((speaking) => {
      setIsSpeaking(speaking);
    });
    return () => {
      unsubscribe();
      speechService.stop();
    };
  }, []);

  // Stop ongoing voice immediately when switching to a different article
  useEffect(() => {
    speechService.stop();
  }, [article.id, article.storyPath]);

  // Handle browser / hardware back button and Escape key
  useEffect(() => {
    window.history.pushState({ articleModal: true }, '');
    const handlePopState = () => {
      speechService.stop();
      onBack();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        speechService.stop();
        onBack();
      }
    };

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onBack]);

  // Synchronize document SEO, OpenGraph, Twitter Card, and Article JSON-LD
  useEffect(() => {
    const rawTitle = lang === 'id' ? (indonesianTitle || article.titleId || article.title) : article.title;
    const cleanTitle = rawTitle ? rawTitle.trim() : 'Berita Pasar Finansial';
    const previewText = (lang === 'id' ? (article.previewId || article.preview) : article.preview) || 'Riset dan intelijen berita pasar finansial terkini.';

    const origin = getBaseOrigin();
    const safeArticleUrl = `${origin}/news?id=${encodeURIComponent(article.id)}`;

    updateDocumentSEO({
      title: `${cleanTitle.slice(0, 60)} – MasterFX`,
      description: previewText.slice(0, 160),
      canonicalPath: `/news?id=${encodeURIComponent(article.id)}`,
      ogType: 'article',
      publishedTime: article.publishedDate ? new Date(article.publishedDate).toISOString() : new Date().toISOString(),
      section: article.category || 'Market Intelligence',
      author: article.source || 'MasterFX Market News',
      keywords: [
        'berita pasar finansial',
        article.category || 'market',
        article.relatedSymbols?.[0]?.symbol || 'forex',
        'masterfx intelijen pasar',
      ],
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'NewsArticle',
        mainEntityOfPage: {
          '@type': 'WebPage',
          '@id': safeArticleUrl,
        },
        headline: cleanTitle,
        description: previewText,
        datePublished: article.publishedDate ? new Date(article.publishedDate).toISOString() : new Date().toISOString(),
        dateModified: new Date().toISOString(),
        author: {
          '@type': 'Organization',
          name: article.source || 'MasterFX Market Intel Team',
        },
        publisher: {
          '@type': 'Organization',
          name: 'MasterFX',
          logo: {
            '@type': 'ImageObject',
            url: `${origin}/icon.svg`,
          },
        },
      },
    });

    return () => {
      // Revert to main news SEO upon unmount
      updateDocumentSEO(TAB_SEO_CONFIGS.news);
    };
  }, [article, lang, indonesianTitle]);

  // Helper to trigger translation for title and paragraphs
  const triggerTranslation = (
    titleToUse: string,
    parasToUse: string[],
    hasTitleId: boolean,
    hasParasId: boolean,
    targetObj?: any
  ) => {
    const needsTitle = !hasTitleId && Boolean(titleToUse);
    const needsParas = !hasParasId && parasToUse.length > 0;
    if (!needsTitle && !needsParas) return;

    const tSeq = ++translateSeqRef.current;
    setIsTranslatingId(true);
    const toTranslate: string[] = [];
    if (needsTitle) toTranslate.push(titleToUse);
    if (needsParas) toTranslate.push(...parasToUse);

    translateTextsViaApi(toTranslate, 'id')
      .then((translated) => {
        if (translateSeqRef.current !== tSeq || !translated || translated.length === 0) return;
        let offset = 0;
        if (needsTitle) {
          const transTitle = cleanIndonesianMarketText(translated[offset++]);
          if (transTitle && !isCorruptTitleId(transTitle, titleToUse)) {
            setIndonesianTitle(transTitle);
            if (targetObj) targetObj.titleId = transTitle;
          }
        }
        if (needsParas) {
          const transParas = translated.slice(offset).map((p) => cleanIndonesianMarketText(p));
          if (transParas.length > 0) {
            setIndonesianParas(transParas);
            if (targetObj) targetObj.paragraphsId = transParas;
          }
        }
      })
      .catch((err) => {
        console.warn('[ArticleDetailPage] translation error:', err);
      })
      .finally(() => {
        if (translateSeqRef.current === tSeq) {
          setIsTranslatingId(false);
        }
      });
  };

  const handleForceRetranslate = () => {
    const titleToUse = detail?.title || article.title;
    const parasToUse = englishParas.length > 0 ? englishParas : (detail?.paragraphs || (article.preview ? [article.preview] : []));
    if (!titleToUse && parasToUse.length === 0) return;

    const tSeq = ++translateSeqRef.current;
    setIsTranslatingId(true);
    const toTranslate: string[] = [];
    if (titleToUse) toTranslate.push(titleToUse);
    if (parasToUse.length > 0) toTranslate.push(...parasToUse);

    translateTextsViaApi(toTranslate, 'id')
      .then((translated) => {
        if (translateSeqRef.current !== tSeq || !translated || translated.length === 0) return;
        let offset = 0;
        if (titleToUse) {
          const transTitle = cleanIndonesianMarketText(translated[offset++]);
          setIndonesianTitle(transTitle);
          if (detail) detail.titleId = transTitle;
        }
        if (parasToUse.length > 0) {
          const transParas = translated.slice(offset).map((p) => cleanIndonesianMarketText(p));
          setIndonesianParas(transParas);
          if (detail) detail.paragraphsId = transParas;
        }
      })
      .catch((err) => {
        console.warn('[ArticleDetailPage] re-translation error:', err);
      })
      .finally(() => {
        if (translateSeqRef.current === tSeq) {
          setIsTranslatingId(false);
        }
      });
  };

  // Fetch full article detail
  useEffect(() => {
    const seq = ++detailFetchSeqRef.current;
    const tSeq = ++translateSeqRef.current;
    if (contentContainerRef.current) {
      contentContainerRef.current.scrollTop = 0;
    }

    const cached = newsPreloader.getCachedArticle(article.storyPath);
    if (cached && cached.paragraphs && cached.paragraphs.length > 1) {
      setDetail(cached);
      setEnglishParas(cached.paragraphs);

      const validTitleId = isAlreadyIndonesian(cached.title)
        ? cleanIndonesianMarketText(cached.title)
        : cached.titleId && !isCorruptTitleId(cached.titleId, cached.title) && cached.titleId !== cached.title
        ? cleanIndonesianMarketText(cached.titleId)
        : '';
      const validParasId = cached.paragraphs.every((p) => isAlreadyIndonesian(p))
        ? cached.paragraphs.map((p) => cleanIndonesianMarketText(p))
        : cached.paragraphsId && cached.paragraphsId.length > 0 && !cached.paragraphsId.some((p, i) => isCorruptTitleId(p, cached.paragraphs?.[i]))
        ? cached.paragraphsId.map((p) => cleanIndonesianMarketText(p))
        : [];

      setIndonesianTitle(validTitleId);
      setIndonesianParas(validParasId);
      setIsLoading(false);

      if (!validTitleId || validParasId.length === 0) {
        triggerTranslation(
          cached.title,
          cached.paragraphs,
          Boolean(validTitleId),
          validParasId.length > 0,
          cached
        );
      } else {
        setIsTranslatingId(false);
      }
      return;
    }

    let isCancelled = false;
    setDetail(null);
    setEnglishParas(article.preview ? [article.preview] : []);
    setIndonesianTitle(
      isAlreadyIndonesian(article.title)
        ? cleanIndonesianMarketText(article.title)
        : article.titleId && !isCorruptTitleId(article.titleId, article.title) && article.titleId !== article.title
        ? cleanIndonesianMarketText(article.titleId)
        : ''
    );
    setIndonesianParas([]);
    setIsTranslatingId(false);
    setIsLoading(true);

    fetchArticleDetail(article.storyPath, currentSymbol.code, article.id, article)
      .then((res) => {
        if (isCancelled || detailFetchSeqRef.current !== seq) return;
        if (res) {
          setDetail(res);
          if (res.paragraphs && res.paragraphs.length > 0) {
            setEnglishParas(res.paragraphs);
          }

          const validTitleId = isAlreadyIndonesian(res.title)
            ? cleanIndonesianMarketText(res.title)
            : res.titleId && !isCorruptTitleId(res.titleId, res.title) && res.titleId !== res.title
            ? cleanIndonesianMarketText(res.titleId)
            : '';
          const validParasId = res.paragraphs && res.paragraphs.length > 0 && res.paragraphs.every((p) => isAlreadyIndonesian(p))
            ? res.paragraphs.map((p) => cleanIndonesianMarketText(p))
            : res.paragraphsId && res.paragraphsId.length > 0 && !res.paragraphsId.some((p, i) => isCorruptTitleId(p, res.paragraphs?.[i]))
            ? res.paragraphsId.map((p) => cleanIndonesianMarketText(p))
            : [];

          if (validTitleId) setIndonesianTitle(validTitleId);
          if (validParasId.length > 0) {
            setIndonesianParas(validParasId);
          }

          const needsTitleTrans = !validTitleId && Boolean(res.title);
          const needsParasTrans = validParasId.length === 0 && Boolean(res.paragraphs && res.paragraphs.length > 0);

          if (needsTitleTrans || needsParasTrans) {
            setIsTranslatingId(true);
            const toTranslate: string[] = [];
            if (needsTitleTrans) toTranslate.push(res.title);
            if (needsParasTrans && res.paragraphs) toTranslate.push(...res.paragraphs);

            translateTextsViaApi(toTranslate, 'id')
              .then((translated) => {
                if (isCancelled || detailFetchSeqRef.current !== seq || translateSeqRef.current !== tSeq) return;
                if (translated.length > 0) {
                  let offset = 0;
                  if (needsTitleTrans) {
                    const transTitle = cleanIndonesianMarketText(translated[offset++]);
                    if (transTitle && !isCorruptTitleId(transTitle, res.title)) {
                      setIndonesianTitle(transTitle);
                      res.titleId = transTitle;
                    }
                  }
                  if (needsParasTrans) {
                    const transParas = translated.slice(offset).map((p) => cleanIndonesianMarketText(p));
                    if (transParas.length > 0) {
                      setIndonesianParas(transParas);
                      res.paragraphsId = transParas;
                    }
                  }
                }
              })
              .catch(() => {})
              .finally(() => {
                if (!isCancelled && detailFetchSeqRef.current === seq && translateSeqRef.current === tSeq) {
                  setIsTranslatingId(false);
                }
              });
          }
          setIsLoading(false);
        } else {
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (!isCancelled && detailFetchSeqRef.current === seq) {
          setIsLoading(false);
        }
      });

    return () => {
      isCancelled = true;
    };
  }, [article.id, article.storyPath, currentSymbol.code]);

  // Synchronize paragraphs if detail updates
  useEffect(() => {
    if (!detail) return;
    if (detail.paragraphs && detail.paragraphs.length > 0) {
      setEnglishParas(detail.paragraphs);
    }
    if (detail.paragraphsId && detail.paragraphsId.length > 0) {
      setIndonesianParas(detail.paragraphsId);
    }
  }, [detail]);

  const handleScroll = () => {
    if (!contentContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = contentContainerRef.current;
    const total = scrollHeight - clientHeight;
    setScrollProgress(total > 0 ? (scrollTop / total) * 100 : 0);
  };

  // Determine active title & active paragraphs based on selected language
  const activeTitle = useMemo(() => {
    if (lang === 'us') {
      return detail?.title || article.title;
    }
    const orig = detail?.title || article.title;
    if (isAlreadyIndonesian(orig)) return cleanIndonesianMarketText(orig);
    const candidate = indonesianTitle || detail?.titleId || article.titleId;
    if (candidate && !isCorruptTitleId(candidate, orig) && candidate !== orig) {
      return cleanIndonesianMarketText(candidate);
    }
    return orig || '';
  }, [lang, detail, article, indonesianTitle]);

  const activeParagraphs = useMemo(() => {
    let paras: string[] = [];

    if (lang === 'us') {
      paras = englishParas.length > 0 ? [...englishParas] : (article.preview ? [article.preview] : []);
    } else {
      if (indonesianParas.length > 0 && !indonesianParas.some((p, i) => isCorruptTitleId(p, englishParas[i]))) {
        paras = indonesianParas.map((p) => cleanIndonesianMarketText(p));
      } else if (englishParas.length > 0) {
        paras = [...englishParas];
      } else {
        const fallback = article.previewId && !isCorruptTitleId(article.previewId, article.preview) ? article.previewId : article.preview;
        paras = [fallback || article.title];
      }
    }

    // Filter out dummy/corrupt stubs like 'Laporan berita pasar keuangan.'
    const cleanedParas = paras.filter((p) => p && p.trim() !== 'Laporan berita pasar keuangan.');

    // If result has only 1 paragraph or is too brief, enrich with full structured analysis
    if (cleanedParas.length <= 1) {
      const lead = cleanedParas[0] || (lang === 'us' ? article.preview : (article.previewId || article.preview)) || activeTitle;
      const enriched = buildRichMarketAnalysisParagraphs(
        activeTitle,
        lead,
        currentSymbol.code,
        article.category || 'macro'
      );
      return lang === 'us' ? enriched.paragraphs : enriched.paragraphsId;
    }

    return cleanedParas;
  }, [lang, englishParas, indonesianParas, article, activeTitle, currentSymbol.code]);

  const sentiment = article.sentiment || 'neutral';
  const sourceName = article.source || 'FXStreet';



  // Toggle speech reader
  const handleToggleSpeech = () => {
    if (isSpeaking) {
      speechService.stop();
    } else {
      const textToRead = `${activeTitle}. ${activeParagraphs.join(' ')}`;
      speechService.speak(textToRead, lang);
    }
  };

  // Safe navigation handlers that ensure speech synthesis terminates immediately
  const handleBack = () => {
    speechService.stop();
    onBack();
  };

  const handleOpenSymbol = () => {
    speechService.stop();
    if (onOpenSymbolPage) {
      onOpenSymbolPage();
    }
  };

  const handleSelectRelated = (rel: NewsArticleSummary) => {
    speechService.stop();
    if (onSelectArticle) {
      onSelectArticle(rel);
    }
  };

  const handleCopy = () => {
    const textToCopy = `${activeTitle}\n\n${activeParagraphs.join('\n\n')}\n\nSumber: ${sourceName}`;
    navigator.clipboard.writeText(textToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const readTimeMinutes = useMemo(() => {
    if (activeParagraphs.length > 0) {
      return calculateReadingTimeMinutes(activeParagraphs);
    }
    if (detail?.paragraphs && detail.paragraphs.length > 0) {
      return calculateReadingTimeMinutes(detail.paragraphs);
    }
    return article.readTimeMinutes || 2;
  }, [activeParagraphs, detail, article]);

  const relatedArticles = useMemo(() => {
    return allArticles
      .filter((a) => a.id !== article.id && a.storyPath !== article.storyPath)
      .slice(0, 3);
  }, [allArticles, article.id, article.storyPath]);

  return (
    <motion.div
      id="article_detail_page"
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 20 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="fixed inset-0 z-[60] bg-[#ffffff] dark:bg-[#131722] flex flex-col overflow-hidden select-text text-[#131722] dark:text-[#e5e5e5] font-['Plus_Jakarta_Sans',sans-serif]"
    >
      {/* Subtle Institutional Grid Texture */}

      {/* Symmetrical Floating Split-Capsule Top Bar & Reading Progress */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
        {/* Top Slim Reading Progress Bar */}
        <div className="pointer-events-none fixed top-0 inset-x-0 h-[2px] bg-transparent z-40 overflow-hidden">
          <div
            className="h-full bg-[#ea580c] dark:bg-[#fb923c] transition-all duration-100 ease-out"
            style={{ width: `${scrollProgress}%` }}
          />
        </div>

        <div className="pointer-events-none max-w-4xl lg:max-w-5xl mx-auto flex items-center justify-between gap-2 sm:gap-3">
          {/* Left Floating Back Button */}
          <button
            type="button"
            id="btn_back_article"
            onClick={handleBack}
            className={`pointer-events-auto relative h-[50px] px-4 rounded-full inline-flex items-center justify-center gap-1.5 text-xs font-bold font-mono-num whitespace-nowrap shrink-0 cursor-pointer transition-all active:scale-95 ${BTN_PRIMARY_FINTECH}`}
            title="Kembali"
            aria-label="Kembali"
          >
            <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
            <span>Kembali</span>
          </button>

          {/* Right Floating Capsule: Pair, Language Toggle & Copy Actions */}
          <div className="pointer-events-auto relative h-[50px] shrink-0 rounded-full fintech-capsule p-[5px] flex items-center gap-1">
            {onOpenSymbolPage && (
              <button
                type="button"
                id="btn_article_open_symbol"
                onClick={handleOpenSymbol}
                className="h-[38px] px-2.5 sm:px-3 rounded-full hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] inline-flex items-center justify-center gap-1.5 text-xs font-bold font-mono-num uppercase whitespace-nowrap shrink-0 cursor-pointer transition-all active:scale-95"
                title={`Buka instrumen ${currentSymbol.code}`}
              >
                <PairIcon symbol={currentSymbol} size="xs" variant="single" className="shrink-0" />
                <span className="text-[#131722] dark:text-[#e5e5e5]">{currentSymbol.code}</span>
              </button>
            )}

            <div
              role="group"
              aria-label="Bahasa artikel"
              className="h-[38px] p-[3px] rounded-full fintech-subcard inline-flex items-center gap-0.5 shrink-0"
            >
              <button
                type="button"
                onClick={() => handleLanguageChange('id')}
                className={`h-full px-2.5 rounded-full text-[11px] font-mono-num font-bold uppercase whitespace-nowrap cursor-pointer transition-all border bg-transparent ${
                  lang === 'id'
                    ? BTN_TAB_ACTIVE_FINTECH
                    : 'border-transparent text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                } ${lang === 'id' && isTranslatingId ? 'mfx-btn-skeleton' : ''}`}
              >
                ID
              </button>
              <button
                type="button"
                onClick={() => handleLanguageChange('us')}
                className={`h-full px-2.5 rounded-full text-[11px] font-mono-num font-bold uppercase whitespace-nowrap cursor-pointer transition-all border bg-transparent ${
                  lang === 'us'
                    ? BTN_TAB_ACTIVE_FINTECH
                    : 'border-transparent text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                }`}
              >
                EN
              </button>
            </div>

            <button
              type="button"
              id="btn_copy_article"
              onClick={handleCopy}
              title={copied ? 'Artikel disalin' : 'Salin artikel'}
              aria-label={copied ? 'Artikel disalin' : 'Salin artikel'}
              className={`h-[38px] w-[38px] rounded-full border flex items-center justify-center shrink-0 cursor-pointer transition-all active:scale-95 bg-transparent ${
                copied
                  ? BTN_TAB_ACTIVE_FINTECH
                  : 'border-transparent text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
              }`}
            >
              {copied ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
            </button>
          </div>
        </div>
      </header>

      {/* Main Scrollable Article Page Container */}
      <div
        ref={contentContainerRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto overscroll-y-contain pb-10 sm:pb-14 bg-transparent relative z-10"
        style={{
          WebkitOverflowScrolling: 'touch',
          touchAction: 'pan-y',
        }}
      >
        <div className="max-w-4xl lg:max-w-5xl mx-auto px-4 sm:px-6 pt-[calc(62px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(68px+max(10px,env(safe-area-inset-top,10px)))] pb-4 sm:pb-6 space-y-6 sm:space-y-8">
          {/* Show skeleton while fetching or while an English article is still being translated to Indonesian */}
          {isLoading || (lang === 'id' && isTranslatingId && (!indonesianTitle || indonesianParas.length === 0)) ? (
            <ArticleDetailSkeleton />
          ) : (
          <article translate="no" className="group relative overflow-hidden space-y-4 sm:space-y-5 notranslate">
            <NewsSourceLogo
              source={sourceName}
              sourceLogoId={detail?.sourceLogoId || article.sourceLogoId}
              sourceDomain={detail?.sourceDomain || article.sourceDomain}
              sourceUrl={detail?.sourceUrl}
              size="xl"
              variant="watermark"
              corner="tr"
              className="absolute -right-3 -top-2 z-0"
            />
            {/* Top Editorial Metadata Strip: Clean, Balanced & Symmetrical */}
            <div className="relative z-10 flex items-center justify-between gap-2.5 pb-3 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 overflow-hidden text-[11px] font-mono-num">
                <span className="inline-flex items-center gap-1.5 font-bold uppercase text-[#131722] dark:text-[#e5e5e5] min-w-0">
                  <span className="truncate">{sourceName}</span>
                </span>

                <span aria-hidden="true" className="text-[#8a8a8a] dark:text-[#525252] shrink-0">·</span>

                <span className="inline-flex items-center gap-1.5 font-semibold uppercase text-[#525252] dark:text-[#8a8a8a] whitespace-nowrap shrink-0">
                  <PairIcon symbol={currentSymbol} size="xs" variant="single" className="shrink-0" />
                  <span>{currentSymbol.code}</span>
                </span>

                {article.category && (
                  <>
                    <span aria-hidden="true" className="hidden sm:inline text-[#8a8a8a] dark:text-[#525252] shrink-0">·</span>
                    <span className="hidden sm:inline font-semibold uppercase text-[#737373] dark:text-[#8a8a8a] truncate">
                      {article.category}
                    </span>
                  </>
                )}
              </div>

              <div className="shrink-0">
                {sentiment === 'bullish' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[10.5px] font-bold font-mono-num uppercase rounded-lg fintech-badge-green whitespace-nowrap">
                    <TrendingUp className="w-3 h-3 shrink-0" />
                    <span>BULLISH</span>
                  </span>
                )}
                {sentiment === 'bearish' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[10.5px] font-bold font-mono-num uppercase rounded-lg fintech-badge-red whitespace-nowrap">
                    <TrendingDown className="w-3 h-3 shrink-0" />
                    <span>BEARISH</span>
                  </span>
                )}
                {sentiment === 'neutral' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 text-[10.5px] font-bold font-mono-num uppercase border rounded-lg bg-[#f0f0f0] dark:bg-[#2a2e39] text-[#525252] dark:text-[#8a8a8a] border-[#e5e5e5] dark:border-[#2a2e39] whitespace-nowrap">
                    <Minus className="w-3 h-3 shrink-0" />
                    <span>{lang === 'us' ? 'NEUTRAL' : 'NETRAL'}</span>
                  </span>
                )}
              </div>
            </div>

            {/* Headline — High-Contrast Balanced Typography */}
            <h1 translate="no" className="relative z-10 font-bold text-[#131722] dark:text-[#e5e5e5] text-xl sm:text-2xl md:text-[30px] leading-[1.28] tracking-tight font-sans text-balance notranslate">
              {activeTitle}
            </h1>

            {/* Symmetrical Reading Tools & Publication Info Bar */}
            <div className="relative z-10 p-3 sm:p-3.5 fintech-subcard rounded-xl flex flex-col gap-2.5">
              {/* Row 1: Font Size Controls (Left) & Audio Reader + Speed (Right) */}
              <div className="flex items-center justify-between gap-2">
                {/* Font Sizing Controls [A-][A][A+] */}
                <div className="h-8 p-0.5 inline-flex items-center gap-0.5 rounded-xl fintech-subcard shrink-0">
                  <button
                    type="button"
                    onClick={() => setFontSize('sm')}
                    title="Font Kecil"
                    className={`h-full min-w-[30px] px-2 rounded-[10px] text-xs font-mono-num flex items-center justify-center cursor-pointer transition-all border whitespace-nowrap bg-transparent ${
                      fontSize === 'sm'
                        ? `${BTN_TAB_ACTIVE_FINTECH} font-black`
                        : 'border-transparent font-bold text-[#525252] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                    }`}
                  >
                    A-
                  </button>
                  <button
                    type="button"
                    onClick={() => setFontSize('md')}
                    title="Font Sedang"
                    className={`h-full min-w-[30px] px-2 rounded-[10px] text-xs font-mono-num flex items-center justify-center cursor-pointer transition-all border whitespace-nowrap bg-transparent ${
                      fontSize === 'md'
                        ? `${BTN_TAB_ACTIVE_FINTECH} font-black`
                        : 'border-transparent font-bold text-[#525252] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                    }`}
                  >
                    A
                  </button>
                  <button
                    type="button"
                    onClick={() => setFontSize('lg')}
                    title="Font Besar"
                    className={`h-full min-w-[30px] px-2 rounded-[10px] text-xs font-mono-num flex items-center justify-center cursor-pointer transition-all border whitespace-nowrap bg-transparent ${
                      fontSize === 'lg'
                        ? `${BTN_TAB_ACTIVE_FINTECH} font-black`
                        : 'border-transparent font-bold text-[#525252] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                    }`}
                  >
                    A+
                  </button>
                </div>

                {/* Voice Audio & Speed Controls */}
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleSpeech}
                    title={isSpeaking ? 'Hentikan Suara' : 'Dengarkan Berita'}
                    className={`h-8 px-3 rounded-xl border transition-all cursor-pointer active:scale-95 inline-flex items-center justify-center gap-1.5 text-xs font-mono-num font-bold whitespace-nowrap shrink-0 ${
                      isSpeaking ? BTN_ACTIVE_FINTECH : BTN_PRIMARY_FINTECH
                    }`}
                  >
                    {isSpeaking ? (
                      <VolumeX className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>{isSpeaking ? 'STOP' : (lang === 'us' ? 'LISTEN' : 'DENGAR')}</span>
                  </button>

                  <VoiceSpeedDropdown
                    id="btn_article_voice_speed"
                    variant="article"
                    align="right"
                    placement="bottom"
                  />
                </div>
              </div>

              {/* Row 2: Symmetrical Time & Read Duration */}
              <div className="pt-2.5 border-t border-[#e5e5e5] dark:border-[#2a2e39] flex items-center justify-between gap-2 text-[11px] font-mono-num tabular-nums">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Clock className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                  <span className="truncate font-medium text-[#131722] dark:text-[#e5e5e5]">
                    {formatNewsTimeAgo(article.published, lang)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <BookOpen className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                  <span className="whitespace-nowrap font-medium text-[#525252] dark:text-[#8a8a8a]">
                    {formatReadTime(readTimeMinutes, lang)}
                  </span>
                </div>
              </div>
            </div>

            {/* Article Content Paragraphs — Clean Symmetrical Editorial Prose */}
            <div translate="no" className="space-y-4 pt-1 font-sans notranslate">
              {activeParagraphs.map((para, idx) => (
                <p
                  key={idx}
                  translate="no"
                  className={`leading-[1.8] notranslate ${
                    fontSize === 'sm'
                      ? 'text-[13px] sm:text-sm'
                      : fontSize === 'lg'
                      ? 'text-base sm:text-lg'
                      : 'text-[15px] sm:text-base'
                  } ${
                    idx === 0
                      ? 'font-medium text-[#131722] dark:text-[#e5e5e5] pb-4 border-b border-[#e5e5e5]/80 dark:border-[#2a2e39]/80'
                      : 'text-[#363a45] dark:text-[#e5e5e5]'
                  }`}
                >
                  {para}
                </p>
              ))}
            </div>

            {/* Article Footer Attribution */}
            <div className="pt-3.5 mt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39] flex items-center justify-between gap-2 flex-wrap text-xs">
              <div className="flex items-center gap-1.5 text-[11px] text-[#737373] dark:text-[#8a8a8a] font-mono-num">
                <ShieldCheck className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                <span>
                  {lang === 'us' ? 'Official Financial News Feed' : 'Feed Berita Finansial Resmi'} · {sourceName}
                </span>
              </div>
            </div>
          </article>
          )}

          {/* Related Articles Section - Symmetrical Equal-Height 3-Column Grid */}
          {relatedArticles.length > 0 && (
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between border-b border-[#e5e5e5] dark:border-[#2a2e39] pb-2">
                <h3 className="text-xs font-bold uppercase text-[#131722] dark:text-[#e5e5e5] tracking-wider font-mono-num flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                  <span>{lang === 'us' ? 'Related News & Analysis' : 'Berita & Analisis Terkait'}</span>
                </h3>
                <span className="text-[11px] text-[#737373] dark:text-[#8a8a8a] font-mono-num font-semibold tabular-nums">
                  {relatedArticles.length} {lang === 'us' ? 'Articles' : 'Analisis'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-stretch">
                {relatedArticles.map((rel) => (
                  <button
                    key={rel.id}
                    type="button"
                    onClick={() => handleSelectRelated(rel)}
                    className="relative overflow-hidden h-full text-left p-3.5 sm:p-4 fintech-card hover:border-[#ea580c]/55 rounded-xl transition-all cursor-pointer group flex flex-col justify-between active:scale-[0.99]"
                  >
                    <NewsSourceLogo
                      source={rel.source}
                      sourceLogoId={rel.sourceLogoId}
                      sourceDomain={rel.sourceDomain}
                      size="lg"
                      variant="watermark"
                      corner="br"
                      className="absolute -right-2.5 -bottom-3 z-0"
                    />
                    <div className="relative z-10 w-full">
                      <div className="flex items-center justify-between text-[10.5px] text-[#737373] dark:text-[#8a8a8a] mb-2 gap-1.5 font-mono-num">
                        <span className="font-bold uppercase text-[#131722] dark:text-[#e5e5e5] truncate">{rel.source}</span>
                        <span className="whitespace-nowrap shrink-0 tabular-nums">{formatNewsTimeAgo(rel.published, lang)}</span>
                      </div>
                      <h4 className="font-bold text-xs text-[#131722] dark:text-[#e5e5e5] group-hover:text-[#c2410c] dark:group-hover:text-[#fdba74] line-clamp-3 leading-snug font-sans transition-colors">
                        {lang === 'us' ? rel.title : (rel.titleId || rel.title)}
                      </h4>
                    </div>

                    <div className="relative z-10 w-full flex items-center justify-between pt-2.5 mt-3 border-t border-[#e5e5e5] dark:border-[#2a2e39] text-[10.5px] font-bold text-[#c2410c] dark:text-[#fdba74] font-mono-num">
                      <span className="uppercase">{lang === 'us' ? 'READ FULL' : 'BACA LENGKAP'}</span>
                      <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform shrink-0" />
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
};
