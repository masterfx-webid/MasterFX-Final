import React, { useState, useRef, useEffect, useMemo } from 'react';
import { motion } from 'motion/react';
import { SymbolInfo, AssetCategory } from '../types';
import { ALL_SYMBOLS } from '../constants/symbols';
import { PairIcon } from './PairIcon';
import { ArrowLeft, Search, X, TrendingUp, RefreshCw } from 'lucide-react';
import { formatPrice, resolveBrokerPipUnitInfo } from '../utils/formatters';
import { formatBrokerStepSize } from '../utils/brokerUnitMath';
import { marketPriceService, MarketTicker } from '../services/marketPriceService';
import { idleScheduler } from '../utils/idleScheduler';
import { BTN_ACTIVE_FINTECH } from '../utils/buttonStyles';
import { PairListSkeleton, SkeletonLine } from './SkeletonLoader';

interface PairPageProps {
  currentSymbol: SymbolInfo;
  onSelectSymbol: (symbol: SymbolInfo) => void;
  onBack?: () => void;
  onClose?: () => void;
  livePrice?: number | null;
  symbols?: SymbolInfo[];
  sourceBadgeLabel?: string;
  isLoadingSymbols?: boolean;
  onRefreshSymbols?: () => void;
}

export const PairPage: React.FC<PairPageProps> = ({
  currentSymbol,
  onSelectSymbol,
  onBack,
  onClose,
  livePrice,
  symbols,
  sourceBadgeLabel,
  isLoadingSymbols = false,
  onRefreshSymbols,
}) => {
  const handleClose = () => {
    if (typeof onBack === 'function') {
      onBack();
    } else if (typeof onClose === 'function') {
      onClose();
    }
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<AssetCategory | 'Semua'>('Semua');
  const searchInputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const listContainerRef = useRef<HTMLDivElement>(null);
  const scrollRafRef = useRef<number | null>(null);

  // Dynamic real-time tickers state from live tick stream
  const [tickers, setTickers] = useState<Record<string, MarketTicker>>(() => marketPriceService.getAllTickers());

  // Subscribe to real-time market price service (deferred during scroll/touch)
  useEffect(() => {
    let pendingTickers: Record<string, MarketTicker> | null = null;
    let flushTimer: number | null = null;
    const flush = () => {
      flushTimer = null;
      if (!pendingTickers) return;
      if (idleScheduler.getIsInteracting()) {
        flushTimer = window.setTimeout(flush, 90);
        return;
      }
      const next = pendingTickers;
      pendingTickers = null;
      setTickers(next);
    };
    const unsubscribe = marketPriceService.subscribe((updatedTickers) => {
      if (idleScheduler.getIsInteracting()) {
        pendingTickers = updatedTickers;
        if (flushTimer === null) {
          flushTimer = window.setTimeout(flush, 90);
        }
        return;
      }
      setTickers(updatedTickers);
    });

    return () => {
      unsubscribe();
      if (flushTimer !== null) clearTimeout(flushTimer);
    };
  }, []);

  // 14 rows overscan window configuration with responsive grid columns (1 col <640px, 2 cols sm, 3 cols lg)
  const ITEM_SLOT_HEIGHT = 76; // 68px item card + 8px gap
  const VISIBLE_ROWS = 14;
  const [gridCols, setGridCols] = useState<number>(() => {
    if (typeof window === 'undefined') return 1;
    if (window.innerWidth >= 1024) return 3;
    if (window.innerWidth >= 640) return 2;
    return 1;
  });
  const [startIndex, setStartIndex] = useState<number>(0);

  useEffect(() => {
    const syncCols = () => {
      const next = window.innerWidth >= 1024 ? 3 : window.innerWidth >= 640 ? 2 : 1;
      setGridCols((prev) => (prev === next ? prev : next));
    };
    syncCols();
    window.addEventListener('resize', syncCols);
    return () => window.removeEventListener('resize', syncCols);
  }, []);

  // Sync active chart live price into market price service (skip when broker live quote is already authoritative)
  useEffect(() => {
    if (!livePrice || livePrice <= 0) return;
    const existing = marketPriceService.getTicker(currentSymbol.id);
    if (currentSymbol.isBrokerLive && existing?.isBrokerQuote) return;
    marketPriceService.updateSymbolPrice(currentSymbol.id, livePrice);
  }, [livePrice, currentSymbol.id, currentSymbol.isBrokerLive]);

  // Focus search input whenever search mode is opened
  useEffect(() => {
    if (!isSearchOpen) return;
    const t = setTimeout(() => {
      searchInputRef.current?.focus();
    }, 60);
    return () => clearTimeout(t);
  }, [isSearchOpen]);

  const activeSymbols = useMemo(
    () => (symbols !== undefined ? symbols : ALL_SYMBOLS),
    [symbols]
  );

  const hasStocks = useMemo(
    () => activeSymbols.some((s) => s.category === 'Stocks'),
    [activeSymbols]
  );

  const categories = useMemo<Array<AssetCategory | 'Semua' | 'Komoditas' | 'Indeks' | 'Kripto' | 'Saham'>>(
    () =>
      hasStocks
        ? ['Semua', 'Komoditas', 'Forex', 'Indeks', 'Kripto', 'Saham']
        : ['Semua', 'Komoditas', 'Forex', 'Indeks', 'Kripto'],
    [hasStocks]
  );

  const filteredSymbols = useMemo(
    () =>
      activeSymbols.filter((sym) => {
        const matchesCat =
          selectedCategory === 'Semua' ||
          (selectedCategory === 'Komoditas' && sym.category === 'Commodity') ||
          (selectedCategory === 'Indeks' && sym.category === 'Indices') ||
          (selectedCategory === 'Kripto' && sym.category === 'Crypto') ||
          ((selectedCategory as string) === 'Saham' && sym.category === 'Stocks') ||
          sym.category === selectedCategory;

        const query = searchQuery.toLowerCase().trim();
        if (!query) return matchesCat;

        const matchesSearch =
          sym.name.toLowerCase().includes(query) ||
          sym.code.toLowerCase().includes(query) ||
          (sym.brokerSymbol && sym.brokerSymbol.toLowerCase().includes(query)) ||
          sym.nameId.toLowerCase().includes(query) ||
          (sym.description && sym.description.toLowerCase().includes(query)) ||
          (sym.groupName && sym.groupName.toLowerCase().includes(query));

        return matchesCat && matchesSearch;
      }),
    [activeSymbols, selectedCategory, searchQuery]
  );

  // Synchronize active visible pairs with marketPriceService
  useEffect(() => {
    const itemStart = startIndex * gridCols;
    const visibleSlice = filteredSymbols.slice(itemStart, itemStart + VISIBLE_ROWS * gridCols);
    marketPriceService.setActiveVisibleSymbols(visibleSlice.map((s) => s.code));
  }, [startIndex, gridCols, filteredSymbols]);

  // Reset scroll and window offset when search query, category, or grid columns change
  useEffect(() => {
    setStartIndex(0);
    if (containerRef.current) {
      containerRef.current.scrollTop = 0;
    }
  }, [searchQuery, selectedCategory, gridCols]);

  // Clean up on unmount: restore active chart symbol in marketPriceService
  useEffect(() => {
    return () => {
      if (scrollRafRef.current !== null) {
        window.cancelAnimationFrame(scrollRafRef.current);
      }
      marketPriceService.setActiveVisibleSymbols([currentSymbol.code]);
    };
  }, [currentSymbol.code]);

  // Windowed scroll handler: dynamically adjusts visible rows based on scroll offset
  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const top = e.currentTarget.scrollTop;
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = window.requestAnimationFrame(() => {
      scrollRafRef.current = null;
      const listOffsetTop = listContainerRef.current?.offsetTop ?? 116;
      const listScrollTop = Math.max(0, top - listOffsetTop);
      const totalRows = Math.ceil(filteredSymbols.length / gridCols);
      const maxStart = Math.max(0, totalRows - VISIBLE_ROWS);
      const newIdx = Math.min(Math.max(0, Math.floor(listScrollTop / ITEM_SLOT_HEIGHT)), maxStart);
      setStartIndex((prev) => (prev !== newIdx ? newIdx : prev));
    });
  };

  const handleOpenSearch = () => {
    setIsSearchOpen(true);
  };

  const handleCloseSearch = () => {
    setSearchQuery('');
    setIsSearchOpen(false);
  };

  return (
    <motion.div 
      id="pair_selection_page"
      initial={{ x: '100%', opacity: 0.95 }}
      animate={{ x: '0%', opacity: 1 }}
      exit={{ x: '100%', opacity: 0.95 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-[80] bg-[#ffffff] dark:bg-[#131722] flex flex-col w-full h-full overflow-hidden select-none will-change-transform font-['Plus_Jakarta_Sans',sans-serif]"
    >
      {/* Subtle Institutional Micro-Grid */}

      {/* Floating Split-Capsule Top App Bar */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-6xl mx-auto w-full flex items-center justify-between gap-2 sm:gap-3">
          {isSearchOpen ? (
            <>
              {/* Active Search Capsule (replaces left title header) */}
              <div className="pointer-events-auto relative flex-1 h-[50px] pl-3.5 pr-2.5 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0">
                <Search className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                <input
                  ref={searchInputRef}
                  id="input_search_pair"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      handleCloseSearch();
                    }
                  }}
                  placeholder="Cari instrumen (Gold, XAU, BTC, EUR)..."
                  className="flex-1 min-w-0 bg-transparent border-0 text-xs sm:text-sm text-[#131722] dark:text-[#e5e5e5] placeholder-[#737373] dark:placeholder-[#8a8a8a] focus:outline-none font-medium font-sans"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    className="px-2 py-1 rounded-full text-[10px] font-mono-num font-bold uppercase text-[#737373] dark:text-[#8a8a8a] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer shrink-0 transition-colors"
                  >
                    Hapus
                  </button>
                )}
              </div>

              {/* Right Floating Capsule: Close Search (single button, single capsule) */}
              <button
                type="button"
                id="btn_close_pair_search"
                onClick={handleCloseSearch}
                className="pointer-events-auto relative w-[50px] h-[50px] shrink-0 rounded-full fintech-capsule hover:bg-[#ea580c] hover:border-[#ea580c] flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:text-[#ffffff] transition-colors cursor-pointer active:scale-95"
                title="Tutup Pencarian"
                aria-label="Tutup Pencarian"
              >
                <X className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              {/* Left Floating Capsule */}
              <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
                <button
                  type="button"
                  id="btn_back_to_chart"
                  onClick={handleClose}
                  className="w-[38px] h-[38px] shrink-0 fintech-pill-inactive active:scale-95 flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] transition-all cursor-pointer rounded-full"
                  title="Kembali ke Grafik"
                  aria-label="Kembali ke Grafik"
                >
                  <ArrowLeft className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                </button>

                <div className="min-w-0 text-left">
                  <span className="text-[9px] font-mono-num font-bold tracking-wide text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate tabular-nums">
                    {(() => {
                      const raw = sourceBadgeLabel?.trim();
                      if (!raw) {
                        return isLoadingSymbols && filteredSymbols.length === 0 ? (
                          <span className="inline-flex items-center gap-1.5">
                            <span>BURSA GLOBAL</span>
                            <span>·</span>
                            <SkeletonLine className="inline-block h-2.5 w-14 align-middle" />
                          </span>
                        ) : `BURSA GLOBAL · ${filteredSymbols.length} PAIR`;
                      }
                      const parts = raw.split('·').map((p) => p.trim()).filter(Boolean);
                      let shortSource = raw.toUpperCase();
                      if (parts.length >= 2) {
                        const platform = parts[0].toUpperCase();
                        const rawBroker = parts.slice(1).join(' ');
                        const cleanedBroker = rawBroker
                          .replace(/\([^)]*\)/g, ' ')
                          .replace(/[.,]/g, ' ')
                          .replace(
                            /\b(TECHNOLOGIES|TECHNOLOGY|SOFTWARE|LIMITED|LTD|LLC|INC|CORP|CORPORATION|INCORPORATED|PLC|PTY|GMBH|HOLDINGS|INTERNATIONAL|FINANCIAL|SERVICES|TRADING|GROUP|CYPRUS|SEYCHELLES|MAURITIUS|CO)\b/gi,
                            ' '
                          )
                          .replace(/\s+/g, ' ')
                          .trim();
                        const baseBroker = (cleanedBroker || rawBroker.trim()).toUpperCase();
                        const words = baseBroker.split(/\s+/).filter(Boolean);
                        let shortBroker = words[0] || baseBroker;
                        if (words.length > 1 && `${words[0]} ${words[1]}`.length <= 12) {
                          shortBroker = `${words[0]} ${words[1]}`;
                        }
                        if (shortBroker.length > 14) {
                          shortBroker = shortBroker.slice(0, 14).trim();
                        }
                        shortSource = `${platform} · ${shortBroker}`;
                      } else if (shortSource.length > 18) {
                        shortSource = shortSource.slice(0, 18).trim();
                      }
                      return isLoadingSymbols && filteredSymbols.length === 0 ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span>{shortSource}</span>
                          <span>·</span>
                          <SkeletonLine className="inline-block h-2.5 w-14 align-middle" />
                        </span>
                      ) : `${shortSource} · ${filteredSymbols.length} PAIR`;
                    })()}
                  </span>
                  <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#131722] dark:text-[#e5e5e5] tracking-tight uppercase truncate leading-tight">
                    INSTRUMEN PASAR
                  </h1>
                </div>
              </div>

              {/* Right Floating Capsule: Search Button (single button, single capsule) */}
              <button
                type="button"
                id="btn_open_pair_search"
                onClick={handleOpenSearch}
                className="pointer-events-auto relative w-[50px] h-[50px] shrink-0 rounded-full fintech-capsule hover:bg-[#ea580c] hover:border-[#ea580c] flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:text-[#ffffff] transition-colors cursor-pointer active:scale-95"
                title="Cari Instrumen"
                aria-label="Cari Instrumen"
              >
                <Search className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </header>

      {/* Transparent Full-Height Scrollable Area (Scrolls behind floating header like other views) */}
      <div
        ref={containerRef}
        onScroll={handleScroll}
        className="relative z-10 flex-1 overflow-y-auto overscroll-y-contain px-2.5 sm:px-6 pt-[calc(58px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(62px+max(10px,env(safe-area-inset-top,10px)))] pb-6 scroll-smooth bg-transparent"
        style={{
          WebkitOverflowScrolling: 'touch',
          touchAction: 'pan-y',
        }}
      >
        <div className="max-w-6xl mx-auto w-full">
        {/* Category Filters (Transparent row, scrolls smoothly under floating header) */}
        <div className="flex items-center gap-1.5 mb-2.5 pt-0.5 overflow-x-auto pb-0.5 no-scrollbar pr-2">
          {categories.map((cat) => {
            const isSelected = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat as any)}
                className={`px-3 py-1 rounded-xl text-xs font-bold whitespace-nowrap transition-all cursor-pointer border shrink-0 font-mono-num ${
                  isSelected
                    ? BTN_ACTIVE_FINTECH
                    : 'fintech-pill-inactive'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        {isLoadingSymbols && activeSymbols.length === 0 ? (
          <div className="pt-1">
            <PairListSkeleton count={8} />
          </div>
        ) : filteredSymbols.length === 0 ? (
          <div className="py-16 text-center text-[#737373] dark:text-[#8a8a8a] rounded-2xl fintech-card p-6 m-1">
            <TrendingUp className="w-8 h-8 mx-auto mb-2 text-[#ea580c] opacity-60" />
            <p className="text-xs font-bold uppercase tracking-wider text-[#131722] dark:text-[#e5e5e5] font-sans">
              {activeSymbols.length === 0 ? 'Belum Ada Pair Akun' : 'Instrumen Tidak Ditemukan'}
            </p>
            <p className="text-xs text-[#737373] dark:text-[#8a8a8a] mt-1 font-sans">
              {activeSymbols.length === 0
                ? 'Hubungkan akun MetaTrader atau beralih ke mode Backtest untuk melihat daftar pair.'
                : 'Coba kata kunci lain atau pilih kategori Semua'}
            </p>
            {onRefreshSymbols && (
              <button
                type="button"
                disabled={isLoadingSymbols}
                onClick={onRefreshSymbols}
                className={`mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-[#ea580c] text-[#ffffff] cursor-pointer active:scale-95 transition-transform ${isLoadingSymbols ? 'mfx-btn-skeleton opacity-90' : ''}`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>{isLoadingSymbols ? 'Menyelaraskan Pair...' : 'Muat Ulang Pair Broker'}</span>
              </button>
            )}
          </div>
        ) : (
          (() => {
            const totalRows = Math.ceil(filteredSymbols.length / gridCols);
            const totalHeight = totalRows * ITEM_SLOT_HEIGHT;
            const topSpacer = startIndex * ITEM_SLOT_HEIGHT;
            const itemStart = startIndex * gridCols;
            const visibleSymbols = filteredSymbols.slice(itemStart, itemStart + VISIBLE_ROWS * gridCols);

            return (
              <div
                ref={listContainerRef}
                style={{ height: `${totalHeight}px`, position: 'relative', width: '100%' }}
              >
                <div
                  style={{
                    transform: `translateY(${topSpacer}px)`,
                    width: '100%',
                  }}
                  className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2"
                >
                  {visibleSymbols.map((sym) => {
                    const isSelected = sym.id === currentSymbol.id;
                    const ticker = tickers[sym.id] || marketPriceService.getTicker(sym.id);
                    const price = ticker?.price ?? (sym.defaultPrice ?? 0);
                    const change24h = ticker?.change24h ?? (sym.defaultChange ?? 0);
                    const isPositiveChange = change24h >= 0;
                    const isBullish = ticker?.signal ? (ticker.signal === 'Bullish' || ticker.signal === 'Buy') : isPositiveChange;
                    const displaySignal = isBullish ? 'Bullish' : 'Bearish';

                    const categoryLabel =
                      sym.category === 'Commodity' ? 'Komoditas' :
                      sym.category === 'Indices' ? 'Indeks' :
                      sym.category === 'Crypto' ? 'Kripto' :
                      sym.category === 'Stocks' ? 'Saham' : sym.category;

                    return (
                      <div
                        key={sym.id}
                        id={`pair_item_${sym.code}`}
                        onClick={() => {
                          onSelectSymbol(sym);
                          handleClose();
                        }}
                        className="flex items-center justify-between px-2.5 py-2.5 sm:p-3 h-[68px] box-border overflow-hidden cursor-pointer transition-all rounded-2xl border fintech-subcard"
                      >
                        {/* Left: Dual Icon + Name + Code + Category + Signal */}
                        <div className="flex items-center gap-2.5 sm:gap-3 flex-1 min-w-0 mr-1.5 sm:mr-2">
                          <PairIcon symbol={sym} size="lg" />

                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0 flex-nowrap">
                              <span className={`font-bold text-xs sm:text-sm truncate ${sym.isBrokerLive ? '' : 'uppercase'} font-mono-num leading-tight ${isSelected ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#131722] dark:text-[#e5e5e5]'}`}>
                                {sym.code}
                              </span>
                              <span className={`text-[10px] font-medium truncate hidden sm:inline font-sans leading-tight ${isSelected ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#737373] dark:text-[#8a8a8a]'}`}>
                                · {sym.nameId || sym.name}
                              </span>
                            </div>

                            <div className="flex items-center gap-1 mt-1 flex-nowrap overflow-hidden">
                              <span className="text-[8.5px] sm:text-[9px] px-1.5 py-0.5 rounded-md fintech-subcard text-[#737373] dark:text-[#8a8a8a] font-semibold font-mono-num leading-none shrink-0 whitespace-nowrap">
                                {categoryLabel}
                              </span>

                              {(() => {
                                const pip = resolveBrokerPipUnitInfo(
                                  sym.decimals,
                                  sym.brokerSymbol || sym.code || sym.id,
                                  {
                                    point: sym.point,
                                    tickSize: sym.tickSize,
                                    category: sym.category,
                                    referencePrice: sym.defaultPrice,
                                  }
                                );
                                const pipSizeDisplay = formatBrokerStepSize(pip.pipSize);
                                const pipStr =
                                  pip.pipLabel === 'pts'
                                    ? `1 Pt = ${pipSizeDisplay}`
                                    : `1 Pip = ${pipSizeDisplay}`;
                                return (
                                  <span className="text-[8.5px] sm:text-[9px] px-1.5 py-0.5 rounded-md fintech-subcard text-[#737373] dark:text-[#8a8a8a] font-mono-num font-medium leading-none tabular-nums shrink-0 whitespace-nowrap">
                                    {pipStr}
                                  </span>
                                );
                              })()}

                              <span
                                className={`text-[8.5px] sm:text-[9px] px-1.5 py-0.5 rounded-md font-bold uppercase tracking-normal sm:tracking-wider border font-mono-num leading-none shrink-0 whitespace-nowrap ${
                                  isBullish
                                    ? 'bg-[#059669] text-[#ffffff] border-[#059669]'
                                    : 'bg-[#dc2626] text-[#ffffff] border-[#dc2626]'
                                }`}
                              >
                                {displaySignal}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Right: Live Price & 24h Change */}
                        <div className="text-right shrink-0 flex flex-col items-end justify-center">
                          {price > 0 ? (
                            <>
                              <div className="font-bold text-xs sm:text-sm text-[#131722] dark:text-[#e5e5e5] font-mono-num leading-tight tabular-nums">
                                {formatPrice(price, sym.decimals)}
                              </div>

                              <div
                                className={`inline-flex items-center gap-0.5 text-[10.5px] font-bold mt-0.5 font-mono-num leading-tight tabular-nums ${
                                  isPositiveChange ? 'text-[#059669]' : 'text-[#dc2626]'
                                }`}
                              >
                                <span>{isPositiveChange ? '+' : ''}{(typeof change24h === 'number' && !isNaN(change24h) ? change24h : 0).toFixed(2)}%</span>
                              </div>
                            </>
                          ) : (
                            <>
                              <SkeletonLine className="h-3.5 w-14" />
                              <SkeletonLine className="h-2.5 w-10 mt-1" />
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()
        )}
        </div>
      </div>
    </motion.div>
  );
};
