import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  TvChannelItem,
  TV_CATEGORIES,
  TvCategoryKey,
  isChannelWorking,
  getIsLoadingTvChannels,
  subscribeTvChannelsLoading,
} from '../data/tvChannelsData';
import { tvHealthService } from '../services/tvHealthService';
import { UniversalTvChannelLogo } from './TvLogos';
import { TvChannelGridSkeleton } from './SkeletonLoader';
import {
  Tv,
  X,
  Search,
  Radio,
  ChevronRight,
  Globe,
  Play,
  RotateCcw,
  Clock,
} from 'lucide-react';
import { BTN_ACTIVE_FINTECH, BTN_BADGE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

interface TvChannelDrawerModalProps {
  isOpen: boolean;
  onClose: () => void;
  channels: TvChannelItem[];
  selectedChannelId: string;
  onSelectChannel: (channel: TvChannelItem) => void;
}

export const TvChannelDrawerModal: React.FC<TvChannelDrawerModalProps> = ({
  isOpen,
  onClose,
  channels,
  selectedChannelId,
  onSelectChannel,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<TvCategoryKey>('all');
  const [displayLimit, setDisplayLimit] = useState<number>(40);
  const [healthTick, setHealthTick] = useState<number>(0);
  const [isLoadingChannels, setIsLoadingChannels] = useState<boolean>(() => getIsLoadingTvChannels());
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Subscribe to reactive background health checks and channel catalog loading state
  useEffect(() => {
    const unsubHealth = tvHealthService.subscribe(() => {
      setHealthTick((v) => v + 1);
    });
    const unsubLoading = subscribeTvChannelsLoading((loading) => {
      setIsLoadingChannels(loading);
    });
    return () => {
      unsubHealth();
      unsubLoading();
    };
  }, []);

  // Focus search input when modal opens
  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 100);
    } else {
      setSearchQuery('');
      setSelectedCategory('all');
      setDisplayLimit(40);
    }
  }, [isOpen]);

  // Reset display limit when filter or search changes
  useEffect(() => {
    setDisplayLimit(40);
  }, [searchQuery, selectedCategory]);

  // Filter channels: ONLY working channels are shown! If a channel does not work, it is removed (hilang)
  const filteredChannels = useMemo(() => {
    // 1. Strictly filter only verified functioning channels
    let result = channels.filter((c) => isChannelWorking(c));

    // 2. Category filter
    if (selectedCategory !== 'all') {
      if (selectedCategory === 'featured') {
        result = result.filter((c) => c.isFeatured);
      } else if (selectedCategory === 'indonesia') {
        result = result.filter((c) => c.country === 'ID');
      } else if (selectedCategory === 'tvri') {
        result = result.filter((c) => c.category === 'tvri' || c.name.toLowerCase().includes('tvri'));
      } else {
        result = result.filter((c) => c.category === selectedCategory);
      }
    }

    // 3. Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.shortName.toLowerCase().includes(q) ||
          c.desc.toLowerCase().includes(q) ||
          c.categoryLabel.toLowerCase().includes(q) ||
          c.country.toLowerCase().includes(q)
      );
    }

    // Currently playing channel placed at the top if present
    const sorted = [...result].sort((a, b) => {
      if (a.id === selectedChannelId) return -1;
      if (b.id === selectedChannelId) return 1;
      return 0;
    });

    return sorted;
  }, [channels, selectedCategory, searchQuery, selectedChannelId, healthTick]);

  const activeCount = useMemo(() => {
    return filteredChannels.length;
  }, [filteredChannels]);

  const visibleChannels = useMemo(() => {
    return filteredChannels.slice(0, displayLimit);
  }, [filteredChannels, displayLimit]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[#0f0e0d]/65 font-['Plus_Jakarta_Sans',sans-serif]">
      {/* Modal Card */}
      <div
        className="w-full max-w-3xl h-[92vh] sm:h-[86vh] fintech-sheet rounded-t-2xl sm:rounded-2xl flex flex-col overflow-hidden relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Floating Split Capsule Header */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
          <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
            <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
              <Tv className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                SIARAN RESMI 24 JAM
              </span>
              <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#121110] dark:text-[#f5f2eb] tracking-tight uppercase truncate leading-tight">
                SALURAN TV
              </h1>
            </div>
          </div>

          <button
            id="btn_close_tv_channel_modal"
            type="button"
            onClick={onClose}
            className="pointer-events-auto relative w-[50px] h-[50px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#716d66] dark:text-[#a69e91] hover:text-[#faf7ef] hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
            title="Tutup Menu Saluran TV"
            aria-label="Tutup Menu Saluran TV"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Channel Grid List */}
        <div className="flex-1 px-3 sm:px-4 pt-[68px] pb-4 overflow-y-auto overscroll-y-contain relative z-10 space-y-3">
          {/* Search & Category Filter Section */}
          <div className="flex flex-col gap-2.5">
            {/* Search Input Bar */}
            <div className="relative w-full">
              <Search className="w-4 h-4 text-[#716d66] dark:text-[#a69e91] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari saluran TV (contoh: TVRI, Kompas, Metro, Bloomberg, DW, CNBC)..."
                className="w-full h-10 pl-9 pr-8 fintech-input rounded-xl text-xs sm:text-sm text-[#121110] dark:text-[#f5f2eb] placeholder-[#716d66] dark:placeholder-[#a69e91] focus:outline-none focus:border-[#ea580c] transition-colors font-sans"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Category Tabs Pill Bar */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
              {TV_CATEGORIES.map((cat) => {
                const isActive = selectedCategory === cat.key;
                return (
                  <button
                    key={cat.key}
                    type="button"
                    onClick={() => setSelectedCategory(cat.key)}
                    className={`flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-bold shrink-0 whitespace-nowrap transition-colors cursor-pointer border ${
                      isActive
                        ? BTN_ACTIVE_FINTECH
                        : 'fintech-pill-inactive'
                    }`}
                  >
                    <span
                      className={`text-[9.5px] font-mono-num font-black px-1.5 py-0.2 rounded-full uppercase tracking-wider bg-[#e5ded1] dark:bg-[#2a2621] ${
                        isActive ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#716d66] dark:text-[#a69e91]'
                      }`}
                    >
                      {cat.code}
                    </span>
                    <span>{cat.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          {filteredChannels.length === 0 ? (
            isLoadingChannels ? (
              <div className="py-1">
                <TvChannelGridSkeleton count={6} />
              </div>
            ) : (
            <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-[#716d66] dark:text-[#a69e91] space-y-2">
              <Tv className="w-10 h-10 text-[#ded6c5] dark:text-[#3a342e]" />
              <p className="text-sm font-bold text-[#121110] dark:text-[#f5f2eb]">Tidak ada saluran yang cocok</p>
              <p className="text-xs text-[#716d66] dark:text-[#a69e91] max-w-sm">
                Coba kata kunci pencarian lain atau pilih kategori &quot;Semua Saluran&quot;.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategory('all');
                }}
                className={`mt-2 px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer active:scale-95 transition-all ${BTN_PRIMARY_FINTECH}`}
              >
                Reset Pencarian
              </button>
            </div>
            )
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2 sm:gap-2.5">
                {visibleChannels.map((channel) => {
                  const isPlaying = channel.id === selectedChannelId;
                  return (
                    <button
                      key={channel.id}
                      type="button"
                      onClick={() => {
                        onSelectChannel(channel);
                        onClose();
                      }}
                      className={`flex items-center justify-between p-2.5 sm:p-3 rounded-xl text-left transition-all cursor-pointer border ${
                        isPlaying
                          ? 'fintech-card border-[#ea580c] dark:border-[#fb923c] text-[#121110] dark:text-[#f5f2eb]'
                          : 'fintech-subcard hover:border-[#cfc6b5] dark:hover:border-[#423b34] text-[#121110] dark:text-[#f5f2eb]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 pr-2">
                        {/* Square Symmetrical Logo Frame */}
                        <div className="shrink-0 w-10 h-10 flex items-center justify-center fintech-subcard rounded-lg p-1">
                          <UniversalTvChannelLogo channel={channel} className="h-5 w-auto max-w-full max-h-full object-contain" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs sm:text-sm font-black text-[#121110] dark:text-[#f5f2eb] truncate block leading-snug">
                              {channel.name}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                            <span
                              className={`text-[9.5px] font-mono-num font-bold uppercase px-1.5 py-0.2 rounded-md border whitespace-nowrap ${
                                isPlaying
                                  ? 'bg-[#121110]/8 dark:bg-[#f5f2eb]/14 text-[#121110] dark:text-[#f5f2eb] border-[#121110]/14 dark:border-[#f5f2eb]/20'
                                  : 'fintech-badge text-[#716d66] dark:text-[#a69e91]'
                              }`}
                            >
                              {channel.categoryLabel || channel.category}
                            </span>
                            <span className="text-[9.5px] font-mono-num font-bold px-1.5 py-0.2 rounded-md fintech-badge-green whitespace-nowrap">
                              <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#059669] dark:bg-[#34d399] mr-1" />
                              {channel.badge || 'Live HD'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0 flex items-center pl-1">
                        {isPlaying ? (
                          <span className={`flex items-center gap-1 text-[10px] font-mono-num font-black px-2 py-1 rounded-md whitespace-nowrap ${BTN_BADGE_FINTECH}`}>
                            <Radio className="w-2.5 h-2.5" />
                            PLAYING
                          </span>
                        ) : (
                          <div className="w-7 h-7 flex items-center justify-center rounded-lg fintech-pill-inactive hover:bg-[#ea580c] hover:text-[#faf7ef] hover:border-[#ea580c] transition-colors">
                            <Play className="w-3.5 h-3.5 ml-0.5" />
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Load more button */}
              {visibleChannels.length < filteredChannels.length && (
                <div className="pt-3 pb-4 text-center">
                  <button
                    type="button"
                    onClick={() => setDisplayLimit((prev) => prev + 40)}
                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer active:scale-95 ${BTN_PRIMARY_FINTECH}`}
                  >
                    Tampilkan Lebih Banyak ({filteredChannels.length - visibleChannels.length} saluran lagi)
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
