import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Search, Target, TrendingUp, X } from 'lucide-react';
import { AssetCategory, SymbolInfo } from '../types';
import { PairIcon } from './PairIcon';
import { formatPrice, getSymbolPipInfo } from '../utils/formatters';
import { marketPriceService, MarketTicker } from '../services/marketPriceService';
import { BTN_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import { PairListSkeleton, SkeletonLine } from './SkeletonLoader';

const INITIAL_VISIBLE_PAIRS = 5;
const SCROLL_LOAD_STEP = 5;

export interface InstrumentPickerModalProps {
  isOpen: boolean;
  mode: 'single' | 'multi';
  title?: string;
  subtitle?: string;
  symbols: SymbolInfo[];
  isLoading?: boolean;
  selectedIds: string[];
  defaultSymbolId?: string;
  restoreSymbolCode?: string;
  onSelectSingle?: (symbol: SymbolInfo) => void;
  onChangeMulti?: (nextIds: string[]) => void;
  onResetMulti?: () => void;
  onClose: () => void;
}

type CategoryFilter = AssetCategory | 'Semua' | 'Komoditas' | 'Indeks' | 'Kripto' | 'Saham';

export const InstrumentPickerModal: React.FC<InstrumentPickerModalProps> = ({
  isOpen,
  mode,
  title = 'PILIH PAIR / INSTRUMEN',
  subtitle = 'STRATEGI ROBOT',
  symbols,
  isLoading = false,
  selectedIds,
  defaultSymbolId,
  restoreSymbolCode,
  onSelectSingle,
  onChangeMulti,
  onResetMulti,
  onClose,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<CategoryFilter>('Semua');
  const [visibleCount, setVisibleCount] = useState<number>(INITIAL_VISIBLE_PAIRS);
  const [draftSelectedIds, setDraftSelectedIds] = useState<string[]>(selectedIds);
  const [tickers, setTickers] = useState<Record<string, MarketTicker>>(() =>
    marketPriceService.getAllTickers()
  );
  const listRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);
  const hasScrolledRef = useRef<boolean>(false);
  const lastLoadMoreTsRef = useRef<number>(0);
  const touchStartYRef = useRef<number | null>(null);
  const wasOpenRef = useRef<boolean>(false);

  // Sync draft selection when modal opens or while closed
  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      setDraftSelectedIds(selectedIds);
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      setDraftSelectedIds(selectedIds);
      setSearchQuery('');
      setSelectedCategory('Semua');
      setVisibleCount(INITIAL_VISIBLE_PAIRS);
      hasScrolledRef.current = false;
    }
  }, [isOpen, selectedIds]);

  // Subscribe to real-time market tickers while modal is open
  useEffect(() => {
    if (!isOpen) return;
    setTickers(marketPriceService.getAllTickers());
    const unsub = marketPriceService.subscribe((updated) => {
      setTickers(updated);
    });
    return () => {
      unsub();
    };
  }, [isOpen]);

  // Escape key closes modal
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const hasStocks = useMemo(
    () => symbols.some((s) => s.category === 'Stocks'),
    [symbols]
  );

  const categories = useMemo<CategoryFilter[]>(
    () =>
      hasStocks
        ? ['Semua', 'Komoditas', 'Forex', 'Indeks', 'Kripto', 'Saham']
        : ['Semua', 'Komoditas', 'Forex', 'Indeks', 'Kripto'],
    [hasStocks]
  );

  const filteredSymbols = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return symbols.filter((sym) => {
      const matchesCat =
        selectedCategory === 'Semua' ||
        (selectedCategory === 'Komoditas' && sym.category === 'Commodity') ||
        (selectedCategory === 'Indeks' && sym.category === 'Indices') ||
        (selectedCategory === 'Kripto' && sym.category === 'Crypto') ||
        (selectedCategory === 'Saham' && sym.category === 'Stocks') ||
        sym.category === selectedCategory;

      if (!matchesCat) return false;
      if (!q) return true;

      return (
        sym.code.toLowerCase().includes(q) ||
        sym.name.toLowerCase().includes(q) ||
        (sym.brokerSymbol && sym.brokerSymbol.toLowerCase().includes(q)) ||
        (sym.nameId && sym.nameId.toLowerCase().includes(q)) ||
        (sym.description && sym.description.toLowerCase().includes(q)) ||
        (sym.groupName && sym.groupName.toLowerCase().includes(q))
      );
    });
  }, [symbols, selectedCategory, searchQuery]);

  // Reset rendered items strictly to 5 & scroll to top on filter change
  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_PAIRS);
    hasScrolledRef.current = false;
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [searchQuery, selectedCategory]);

  // Render strictly 5 items initially, +5 adaptively on scroll
  const visibleSymbols = useMemo(
    () => filteredSymbols.slice(0, visibleCount),
    [filteredSymbols, visibleCount]
  );

  const hasMoreSymbols = visibleSymbols.length < filteredSymbols.length;

  const loadMoreBatch = useCallback(() => {
    const now = Date.now();
    if (now - lastLoadMoreTsRef.current < 140) return;
    lastLoadMoreTsRef.current = now;
    setVisibleCount((prev) => Math.min(filteredSymbols.length, prev + SCROLL_LOAD_STEP));
  }, [filteredSymbols.length]);

  const handleListScroll = useCallback(() => {
    const el = listRef.current;
    if (!el || !hasMoreSymbols) return;
    if (el.scrollTop > 8) {
      hasScrolledRef.current = true;
    }
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (hasScrolledRef.current && distanceToBottom <= 140) {
      loadMoreBatch();
    }
  }, [hasMoreSymbols, loadMoreBatch]);

  const handleListWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      if (!hasMoreSymbols || e.deltaY <= 8) return;
      const el = listRef.current;
      if (!el) return;
      const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (distanceToBottom <= 140) {
        hasScrolledRef.current = true;
        loadMoreBatch();
      }
    },
    [hasMoreSymbols, loadMoreBatch]
  );

  const handleListTouchStart = useCallback((e: React.TouchEvent<HTMLDivElement>) => {
    touchStartYRef.current = e.touches[0]?.clientY ?? null;
  }, []);

  const handleListTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      if (!hasMoreSymbols || touchStartYRef.current === null) return;
      const currentY = e.touches[0]?.clientY;
      if (typeof currentY !== 'number') return;
      const swipeUpDelta = touchStartYRef.current - currentY;
      if (swipeUpDelta > 20) {
        const el = listRef.current;
        if (!el) return;
        const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
        if (distanceToBottom <= 140) {
          hasScrolledRef.current = true;
          loadMoreBatch();
          touchStartYRef.current = currentY;
        }
      }
    },
    [hasMoreSymbols, loadMoreBatch]
  );

  useEffect(() => {
    if (!isOpen || !hasMoreSymbols || typeof IntersectionObserver === 'undefined') return;
    const rootEl = listRef.current;
    const targetEl = loadMoreSentinelRef.current;
    if (!rootEl || !targetEl) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!hasScrolledRef.current) return;
        for (const entry of entries) {
          if (entry.isIntersecting) {
            loadMoreBatch();
            break;
          }
        }
      },
      { root: rootEl, rootMargin: '120px 0px', threshold: 0.01 }
    );

    observer.observe(targetEl);
    return () => observer.disconnect();
  }, [isOpen, hasMoreSymbols, loadMoreBatch, visibleSymbols.length]);

  // Only subscribe marketPriceService to currently rendered visible symbols for optimal performance
  useEffect(() => {
    if (!isOpen) return;
    const activeCodes = visibleSymbols.map((s) => s.code);
    if (activeCodes.length > 0) {
      marketPriceService.setActiveVisibleSymbols(activeCodes);
    }
    return () => {
      if (restoreSymbolCode) {
        marketPriceService.setActiveVisibleSymbols([restoreSymbolCode]);
      }
    };
  }, [isOpen, visibleSymbols, restoreSymbolCode]);

  const activeSelectedIds = mode === 'multi' ? draftSelectedIds : selectedIds;
  const selectedSet = useMemo(() => new Set(activeSelectedIds), [activeSelectedIds]);
  const selectedSymbols = useMemo(
    () => symbols.filter((s) => selectedSet.has(s.id)),
    [symbols, selectedSet]
  );

  const canResetMulti = Boolean(
    mode === 'multi' &&
      (onResetMulti || defaultSymbolId) &&
      defaultSymbolId &&
      (activeSelectedIds.length > 1 || activeSelectedIds[0] !== defaultSymbolId)
  );

  const handleApplyMulti = useCallback(() => {
    if (mode === 'multi' && onChangeMulti) {
      const changed =
        draftSelectedIds.length !== selectedIds.length ||
        draftSelectedIds.some((id, idx) => id !== selectedIds[idx]);
      if (changed) {
        onChangeMulti(draftSelectedIds);
      }
    }
    onClose();
  }, [mode, onChangeMulti, draftSelectedIds, selectedIds, onClose]);

  const handleResetDraftMulti = useCallback(() => {
    if (defaultSymbolId) {
      setDraftSelectedIds([defaultSymbolId]);
    } else if (onResetMulti) {
      onResetMulti();
    }
  }, [defaultSymbolId, onResetMulti]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
      className="fixed inset-0 z-[80] bg-[#121110]/65 flex items-end sm:items-center justify-center p-0 sm:p-4 select-none"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-md mx-auto fintech-sheet rounded-t-2xl sm:rounded-2xl flex flex-col h-[84dvh] sm:h-[min(82dvh,680px)] overflow-hidden z-10"
      >
        {/* Subtle Institutional Micro-Grid */}
        <div className="absolute inset-0 pointer-events-none opacity-20 dark:opacity-5 editorial-ledger-lines z-0" />

        {/* Solid Non-Overlapping Top Header + Search + Categories */}
        <header className="shrink-0 relative z-20 px-3 sm:px-4 pt-3 pb-2.5 border-b border-[#e5ded1] dark:border-[#2a2520] bg-[#f6f2e9]/95 dark:bg-[#141210]/95 backdrop-blur-md flex flex-col gap-2.5 text-left">
          {/* Split-Capsule Header Row */}
          <div className="flex items-center justify-between gap-2">
            {/* Left Capsule */}
            <div className="relative h-[48px] pl-1.5 pr-4 py-[4px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
              <div className="w-[36px] h-[36px] rounded-full fintech-pill-inactive flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
                <Target className="w-4 h-4" />
              </div>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate tabular-nums">
                  {isLoading && filteredSymbols.length === 0 ? (
                    <span className="inline-flex items-center gap-1.5">
                      <span>{subtitle}</span>
                      <span>·</span>
                      <SkeletonLine className="inline-block h-2.5 w-14 align-middle" />
                    </span>
                  ) : (
                    `${subtitle} · ${filteredSymbols.length} PAIR`
                  )}
                </span>
                <h2 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#121110] dark:text-[#f5f2eb] leading-tight truncate">
                  {title}
                </h2>
              </div>
            </div>

            {/* Right Close Button */}
            <button
              type="button"
              aria-label="Tutup Pilihan"
              onClick={onClose}
              className="relative w-[48px] h-[48px] flex items-center justify-center fintech-capsule hover:bg-[#ea580c] dark:hover:bg-[#ea580c] text-[#121110] dark:text-[#f5f2eb] hover:text-[#faf7ef] dark:hover:text-[#faf7ef] hover:border-[#ea580c] dark:hover:border-[#ea580c] rounded-full transition-colors cursor-pointer active:scale-95 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Search Input */}
          <div className="relative w-full">
            <Search className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              data-form-type="other"
              data-lpignore="true"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari instrumen (Gold, XAU, BTC, EUR)..."
              className="w-full h-9 pl-9 pr-9 rounded-full fintech-input text-[12px] font-sans font-medium text-[#121110] dark:text-[#f5f2eb] placeholder:text-[#716d66] dark:placeholder:text-[#a69e91] outline-none focus:border-[#ea580c] dark:focus:border-[#fb923c]"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full hover:bg-[#ded6c5]/70 dark:hover:bg-[#302b26] flex items-center justify-center text-[#716d66] dark:text-[#a69e91] cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Category Filter Pills (matches Instrumen Pasar / PairPage) */}
          <div className="flex items-center gap-1 sm:gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {categories.map((cat) => {
              const active = selectedCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-2.5 sm:px-3 py-1 rounded-xl text-[10.5px] sm:text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer border shrink-0 font-mono-num ${
                    active ? BTN_ACTIVE_FINTECH : 'fintech-pill-inactive'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        </header>

        {/* Scrollable Cards List (5 initially, +5 on scroll) */}
        <div
          ref={listRef}
          onScroll={handleListScroll}
          onWheel={handleListWheel}
          onTouchStart={handleListTouchStart}
          onTouchMove={handleListTouchMove}
          className={`flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-2.5 sm:px-3.5 py-2.5 relative z-10 space-y-2 ${
            mode === 'single' ? 'pb-6' : ''
          }`}
          style={{
            WebkitOverflowScrolling: 'touch',
            touchAction: 'pan-y',
          }}
        >
          {isLoading && filteredSymbols.length === 0 ? (
            <PairListSkeleton count={6} />
          ) : filteredSymbols.length === 0 ? (
            <div className="py-14 text-center text-[#716d66] dark:text-[#a69e91] rounded-2xl fintech-card p-6">
              <TrendingUp className="w-8 h-8 mx-auto mb-2 text-[#ea580c] opacity-60" />
              <p className="text-xs font-bold uppercase tracking-wider text-[#121110] dark:text-[#f5f2eb] font-sans">
                Instrumen Tidak Ditemukan
              </p>
              <p className="text-xs text-[#716d66] dark:text-[#a69e91] mt-1 font-sans">
                Coba kata kunci lain atau pilih kategori Semua
              </p>
            </div>
          ) : (
            <>
              {visibleSymbols.map((sym) => {
                const isSelected = selectedSet.has(sym.id);
                const ticker = tickers[sym.id] || marketPriceService.getTicker(sym.id);
                const price = ticker?.price ?? sym.defaultPrice ?? 0;
                const change24h = ticker?.change24h ?? sym.defaultChange ?? 0;
                const isPositiveChange = change24h >= 0;
                const isBullish = ticker?.signal
                  ? ticker.signal === 'Bullish' || ticker.signal === 'Buy'
                  : isPositiveChange;
                const displaySignal = isBullish ? 'Bullish' : 'Bearish';

                const categoryLabel =
                  sym.category === 'Commodity'
                    ? 'Komoditas'
                    : sym.category === 'Indices'
                      ? 'Indeks'
                      : sym.category === 'Crypto'
                        ? 'Kripto'
                        : sym.category === 'Stocks'
                          ? 'Saham'
                          : sym.category;

                const displayName =
                  sym.nameId ||
                  (sym.name.startsWith(`${sym.code} · `)
                    ? sym.name.slice(`${sym.code} · `.length)
                    : sym.name);

                const refPx = price > 0 ? price : sym.defaultPrice;
                const pip = getSymbolPipInfo(sym.decimals, sym.id || sym.code, sym.category, refPx);
                const effPipSize =
                  sym.isBrokerLive && sym.pipSize && sym.pipSize > 0 ? sym.pipSize : pip.pipSize;
                const pipSizeDisplay =
                  effPipSize >= 1
                    ? effPipSize.toFixed(1)
                    : effPipSize.toFixed(
                        Math.min(8, Math.max(1, Math.round(-Math.log10(effPipSize))))
                      );
                const pipStr =
                  pip.pipLabel === 'pts' ? `Pt ${pipSizeDisplay}` : `Pip ${pipSizeDisplay}`;

                return (
                  <button
                    key={sym.id}
                    type="button"
                    onClick={() => {
                      if (mode === 'single') {
                        onSelectSingle?.(sym);
                        onClose();
                      } else if (onChangeMulti) {
                        setDraftSelectedIds((prev) => {
                          if (prev.includes(sym.id)) {
                            if (prev.length <= 1) return prev;
                            return prev.filter((id) => id !== sym.id);
                          }
                          return [...prev, sym.id];
                        });
                      }
                    }}
                    className={`w-full flex items-center justify-between px-2.5 sm:px-3 py-2 h-[66px] box-border overflow-hidden cursor-pointer transition-all rounded-2xl border text-left fintech-card ${
                      isSelected
                        ? 'border-[#ea580c]/75 dark:border-[#fb923c]/75 ring-1 ring-[#ea580c]/20'
                        : 'hover:border-[#b8ae99] dark:hover:border-[#4a4238]'
                    }`}
                  >
                    {/* Left: PairIcon + Code/Name + Badges (symmetrical with Instrumen Pasar) */}
                    <div className="flex items-center gap-2 sm:gap-2.5 flex-1 min-w-0 mr-1.5 sm:mr-2">
                      <PairIcon symbol={sym} customSize={32} />

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1 min-w-0 flex-nowrap">
                          <span
                            className={`font-bold text-xs sm:text-[13px] shrink-0 ${
                              sym.isBrokerLive ? '' : 'uppercase'
                            } font-mono-num leading-tight ${
                              isSelected
                                ? 'text-[#ea580c] dark:text-[#fb923c]'
                                : 'text-[#121110] dark:text-[#f5f2eb]'
                            }`}
                          >
                            {sym.code}
                          </span>
                          <span
                            className={`text-[10px] sm:text-[10.5px] font-medium truncate font-sans leading-tight ${
                              isSelected
                                ? 'text-[#ea580c]/85 dark:text-[#fb923c]/85'
                                : 'text-[#716d66] dark:text-[#a69e91]'
                            }`}
                          >
                            · {displayName}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 mt-1 flex-nowrap overflow-hidden">
                          <span className="text-[8px] sm:text-[8.5px] px-1.5 py-[2.5px] rounded-md fintech-subcard text-[#716d66] dark:text-[#a69e91] font-semibold font-sans leading-none shrink-0 whitespace-nowrap">
                            {categoryLabel}
                          </span>

                          <span className="text-[8px] sm:text-[8.5px] px-1.5 py-[2.5px] rounded-md fintech-subcard text-[#716d66] dark:text-[#a69e91] font-mono-num font-medium leading-none tabular-nums shrink-0 whitespace-nowrap">
                            {pipStr}
                          </span>

                          <span
                            className={`text-[8px] sm:text-[8.5px] px-1.5 py-[2.5px] rounded-md font-bold uppercase tracking-normal border font-mono-num leading-none shrink-0 whitespace-nowrap ${
                              isBullish
                                ? 'bg-[#059669] text-[#faf7ef] border-[#059669]'
                                : 'bg-[#dc2626] text-[#faf7ef] border-[#dc2626]'
                            }`}
                          >
                            {displaySignal}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Right: Aligned Price Column & Symmetrical Selection Control */}
                    <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
                      <div className="w-[66px] sm:w-[76px] text-right flex flex-col items-end justify-center shrink-0">
                        {price > 0 ? (
                          <>
                            <div className="font-bold text-[11.5px] sm:text-[13px] text-[#121110] dark:text-[#f5f2eb] font-mono-num leading-tight tabular-nums whitespace-nowrap">
                              {formatPrice(price, sym.decimals)}
                            </div>
                            <div
                              className={`inline-flex items-center gap-0.5 text-[9.5px] sm:text-[10px] font-bold mt-0.5 font-mono-num leading-tight tabular-nums whitespace-nowrap ${
                                isPositiveChange ? 'text-[#059669]' : 'text-[#dc2626]'
                              }`}
                            >
                              <span>
                                {isPositiveChange ? '+' : ''}
                                {(typeof change24h === 'number' && !isNaN(change24h)
                                  ? change24h
                                  : 0
                                ).toFixed(2)}
                                %
                              </span>
                            </div>
                          </>
                        ) : (
                          <>
                            <SkeletonLine className="h-3.5 w-14" />
                            <SkeletonLine className="h-2.5 w-10 mt-1" />
                          </>
                        )}
                      </div>

                      {mode === 'multi' ? (
                        <span
                          className={`w-[18px] h-[18px] sm:w-5 sm:h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            isSelected
                              ? 'bg-[#ea580c] border-[#ea580c] text-[#faf7ef]'
                              : 'border-[#c8bfae] dark:border-[#3d3730] bg-transparent'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 stroke-[1]" />}
                        </span>
                      ) : (
                        <span
                          className={`w-[18px] h-[18px] sm:w-5 sm:h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                            isSelected
                              ? 'border-[#ea580c] dark:border-[#fb923c]'
                              : 'border-[#c8bfae] dark:border-[#3d3730]'
                          }`}
                        >
                          {isSelected && (
                            <span className="w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                          )}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}

              {hasMoreSymbols && (
                <div ref={loadMoreSentinelRef} className="pt-1 flex justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      hasScrolledRef.current = true;
                      loadMoreBatch();
                    }}
                    className="w-full py-2.5 rounded-xl fintech-pill-inactive text-[11px] font-mono-num font-bold text-[#716d66] dark:text-[#a69e91] cursor-pointer transition-colors"
                  >
                    Scroll ke bawah untuk muat +5 ({filteredSymbols.length - visibleSymbols.length} tersisa)
                  </button>
                </div>
              )}
            </>
          )}
        </div>

        {/* Non-Overlapping Symmetrical Footer (Multi-select mode) */}
        {mode === 'multi' && (
          <footer
            className="shrink-0 relative z-20 px-3 sm:px-4 pt-2.5 border-t border-[#e5ded1] dark:border-[#2a2520] bg-[#f6f2e9]/95 dark:bg-[#141210]/95 backdrop-blur-md flex items-center justify-between gap-2.5"
            style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
          >
            {canResetMulti ? (
              <button
                type="button"
                onClick={handleResetDraftMulti}
                className="h-[46px] px-5 fintech-capsule hover:bg-[#eae3d5] dark:hover:bg-[#2a2621] hover:border-[#cbc1ae] dark:hover:border-[#423b34] text-[#ea580c] dark:text-[#fb923c] font-bold text-[11px] sm:text-xs tracking-wider uppercase transition-colors cursor-pointer rounded-full active:scale-[0.98] font-mono-num whitespace-nowrap shrink-0"
              >
                Reset
              </button>
            ) : (
              <div className="h-[46px] px-4 rounded-full fintech-pill-inactive flex items-center gap-2 min-w-0">
                {selectedSymbols[0] && (
                  <PairIcon symbol={selectedSymbols[0]} size="sm" className="shrink-0" />
                )}
                <span className="text-[11px] font-mono-num font-bold text-[#544d42] dark:text-[#a69e91] truncate tabular-nums">
                  {selectedSymbols.length === 1
                    ? selectedSymbols[0].code
                    : `${selectedSymbols.length} Pair Dipilih`}
                </span>
              </div>
            )}

            <button
              type="button"
              onClick={handleApplyMulti}
              className={`h-[46px] px-5 sm:px-6 ${BTN_PRIMARY_FINTECH} active:scale-[0.98] font-bold text-[11px] sm:text-xs tracking-wider uppercase flex items-center justify-center transition-all cursor-pointer rounded-full font-mono-num whitespace-nowrap shrink-0`}
            >
              {selectedSymbols.length === 1
                ? `Terapkan (${selectedSymbols[0].code})`
                : `Terapkan (${selectedSymbols.length} Pair)`}
            </button>
          </footer>
        )}
      </div>
    </div>
  );
};
