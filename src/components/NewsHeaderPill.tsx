import React, { useState, useEffect } from 'react';
import { Newspaper } from 'lucide-react';
import { SymbolInfo, NewsArticleSummary } from '../types';
import { fetchNewsHeadlines } from '../services/newsService';

interface NewsHeaderPillProps {
  currentSymbol: SymbolInfo;
  onOpenNews: () => void;
}

export const NewsHeaderPill: React.FC<NewsHeaderPillProps> = ({
  currentSymbol,
  onOpenNews,
}) => {
  const [latestArticle, setLatestArticle] = useState<NewsArticleSummary | null>(null);

  useEffect(() => {
    let isMounted = true;
    fetchNewsHeadlines(currentSymbol.code, '', 5)
      .then((items) => {
        if (isMounted && items && items.length > 0) {
          setLatestArticle(items[0]);
        }
      })
      .catch((err) => console.warn('[NewsHeaderPill] error:', err));

    return () => {
      isMounted = false;
    };
  }, [currentSymbol.code]);

  const sentiment = latestArticle?.sentiment || 'neutral';

  return (
    <button
      id="btn_header_news_pill"
      onClick={onOpenNews}
      title={
        latestArticle
          ? `Berita: ${latestArticle.titleId || latestArticle.title}`
          : `Buka Berita Pasar ${currentSymbol.nameId || currentSymbol.name}`
      }
      className="pointer-events-auto shrink-0 inline-flex items-center gap-1.5 px-2.5 py-0.5 text-xs font-black transition-all cursor-pointer rounded-lg select-none h-[28px] fintech-chip text-[#121110] dark:text-[#f5f2eb] uppercase font-mono-num"
    >
      <div className="relative flex items-center justify-center">
        <Newspaper className="w-3 h-3 text-[#ea580c] dark:text-[#fb923c]" />
      </div>

      <span className="text-[10px] font-black leading-none">
        BERITA
      </span>

      {latestArticle && (
        <span
          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
            sentiment === 'bullish'
              ? 'bg-[#059669]'
              : sentiment === 'bearish'
              ? 'bg-[#dc2626]'
              : 'bg-[#716d66] dark:bg-[#a69e91]'
          }`}
          title={`Sentimen: ${sentiment}`}
        />
      )}
    </button>
  );
};
