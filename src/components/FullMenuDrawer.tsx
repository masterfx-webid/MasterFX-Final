import React, { useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { NavigationTab, SymbolInfo } from '../types';
import { speechService } from '../services/speechService';
import {
  BarChart2,
  Bot,
  Compass,
  Newspaper,
  Calendar,
  Tv,
  X,
  BookOpen,
  Users,
} from 'lucide-react';
import { BTN_ACTIVE_FINTECH } from '../utils/buttonStyles';

export interface FullMenuDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: NavigationTab;
  onSelectTab: (tab: NavigationTab) => void;
  currentSymbol: SymbolInfo;
  currentGranularity: number;
  onOpenSymbolPage?: () => void;
  onOpenTimeframeModal?: () => void;
  onOpenChartSettings?: () => void;
  onToggleReplay?: () => void;
  onOpenSmcModal?: () => void;
}

interface MenuRadialItem {
  id: string;
  name: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  tab: NavigationTab;
  isSpecialAction?: boolean;
}

export const FullMenuDrawer: React.FC<FullMenuDrawerProps> = ({
  isOpen,
  onClose,
  activeTab,
  onSelectTab,
}) => {
  // Close drawer on Escape key
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isOpen) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Haptic feedback
  const triggerHaptic = () => {
    try {
      if (typeof window !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(10);
      }
    } catch {
      // ignore
    }
  };

  const handleSelectNavTab = (tab: NavigationTab) => {
    // Note: Do NOT stop speechService here. Mentor Trading MasterFX remains active in background.
    triggerHaptic();
    onSelectTab(tab);
    onClose();
  };

  // 5 Menu modules
  const menuItems: MenuRadialItem[] = [
    {
      id: 'calendar',
      name: 'Kalender Ekonomi',
      shortLabel: 'Kalender',
      icon: Calendar,
      tab: 'calendar',
    },
    {
      id: 'chart',
      name: 'Grafik Chart',
      shortLabel: 'Chart',
      icon: BarChart2,
      tab: 'chart',
    },
    {
      id: 'journal',
      name: 'MasterFX Jurnal',
      shortLabel: 'Jurnal',
      icon: BookOpen,
      tab: 'journal',
    },
    {
      id: 'news',
      name: 'Berita Pasar',
      shortLabel: 'Berita',
      icon: Newspaper,
      tab: 'news',
    },
    {
      id: 'tv',
      name: 'Live TV',
      shortLabel: 'TV',
      icon: Tv,
      tab: 'tv',
    },
    {
      id: 'messages',
      name: 'Community',
      shortLabel: 'Community',
      icon: Users,
      tab: 'messages',
    },
  ];

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          id="radial_menu_overlay_wrapper"
          className="fixed inset-0 z-[10000] pointer-events-auto select-none font-['Plus_Jakarta_Sans',sans-serif]"
        >
          {/* Subtle click-outside backdrop dimmer */}
          <motion.div
            id="radial_menu_backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#131722]/55 cursor-pointer"
          />

          {/* Quarter-Circle Radial Sector / Arc Fan Menu emerging directly from the bottom-right corner */}
          <motion.div
            id="radial_arc_menu_container"
            initial={{ opacity: 0, scale: 0.25, x: 20, y: 20 }}
            animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, scale: 0.25, x: 20, y: 20 }}
            transition={{ type: 'spring', damping: 25, stiffness: 350, mass: 0.8 }}
            style={{ transformOrigin: 'bottom right' }}
            className="fixed bottom-12 sm:bottom-13 right-0 z-50 w-[275px] h-[275px] sm:w-[295px] sm:h-[295px] fintech-sheet rounded-tl-[240px] sm:rounded-tl-[260px] overflow-hidden flex flex-col justify-between p-3.5 sm:p-4 text-left"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Top Arc Indicator & Micro Title */}
            <div className="flex items-center justify-between pl-14 sm:pl-16 pr-1 pt-0.5 shrink-0 relative z-10">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase truncate">
                NAVIGASI DESK
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  id="btn_close_radial_menu"
                  onClick={onClose}
                  className="w-6 h-6 rounded-full flex items-center justify-center fintech-pill-inactive hover:bg-[#ea580c] text-[#737373] dark:text-[#8a8a8a] hover:text-[#ffffff] hover:border-[#ea580c] transition-colors cursor-pointer active:scale-90 shrink-0"
                  title="Tutup Menu"
                  aria-label="Tutup Menu"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Radial Fan Grid */}
            <div className="flex-1 flex flex-col justify-center gap-2 sm:gap-2.5 pt-1 pl-6 sm:pl-7 pr-1 pb-1 relative z-10">
              {/* Row 1 (Top Apex): Kalender & Grafik */}
              <div className="flex items-center justify-end gap-5 sm:gap-6 pr-2">
                {/* Grafik */}
                <button
                  type="button"
                  id="btn_radial_chart"
                  onClick={() => handleSelectNavTab('chart')}
                  className="flex flex-col items-center group cursor-pointer active:scale-90 transition-transform"
                >
                  <div
                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border flex items-center justify-center transition-all ${
                      activeTab === 'chart'
                        ? BTN_ACTIVE_FINTECH
                        : 'fintech-pill-inactive'
                    }`}
                  >
                    <BarChart2 className="w-5 h-5" />
                  </div>
                  <span className={`text-[10px] font-mono-num font-black uppercase mt-1 tracking-tight ${activeTab === 'chart' ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#737373] dark:text-[#8a8a8a]'}`}>
                    Chart
                  </span>
                </button>

                {/* Feed Mapping AI */}
                <button
                  type="button"
                  id="btn_radial_feed"
                  onClick={() => handleSelectNavTab('feed')}
                  className="flex flex-col items-center group cursor-pointer active:scale-90 transition-transform"
                >
                  <div
                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border flex items-center justify-center transition-all ${
                      activeTab === 'feed'
                        ? BTN_ACTIVE_FINTECH
                        : 'fintech-pill-inactive'
                    }`}
                  >
                    <Compass className="w-5 h-5" />
                  </div>
                  <span className={`text-[10px] font-mono-num font-black uppercase mt-1 tracking-tight ${activeTab === 'feed' ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#737373] dark:text-[#8a8a8a]'}`}>
                    Feed
                  </span>
                </button>

                {/* Kalender */}
                <button
                  type="button"
                  id="btn_radial_calendar"
                  onClick={() => handleSelectNavTab('calendar')}
                  className="flex flex-col items-center group cursor-pointer active:scale-90 transition-transform"
                >
                  <div
                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border flex items-center justify-center transition-all ${
                      activeTab === 'calendar'
                        ? BTN_ACTIVE_FINTECH
                        : 'fintech-pill-inactive'
                    }`}
                  >
                    <Calendar className="w-5 h-5" />
                  </div>
                  <span className={`text-[10px] font-mono-num font-black uppercase mt-1 tracking-tight ${activeTab === 'calendar' ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#737373] dark:text-[#8a8a8a]'}`}>
                    Kalender
                  </span>
                </button>
              </div>

              {/* Row 2 (Middle Arc): Robot, Jurnal & News */}
              <div className="flex items-center justify-end gap-3.5 sm:gap-4 pr-2">
                {/* Robot */}
                <button
                  type="button"
                  id="btn_radial_signals"
                  onClick={() => handleSelectNavTab('signals')}
                  className="flex flex-col items-center group cursor-pointer active:scale-90 transition-transform"
                >
                  <div
                    className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full border flex items-center justify-center transition-all ${
                      activeTab === 'signals'
                        ? BTN_ACTIVE_FINTECH
                        : 'fintech-pill-inactive'
                    }`}
                  >
                    <Bot className="w-4 h-4 sm:w-5 sm:h-5" />
                  </div>
                  <span className={`text-[10px] font-mono-num font-black uppercase mt-1 tracking-tight ${activeTab === 'signals' ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#737373] dark:text-[#8a8a8a]'}`}>
                    Robot
                  </span>
                </button>

                {/* Jurnal */}
                <button
                  type="button"
                  id="btn_radial_journal"
                  onClick={() => handleSelectNavTab('journal')}
                  className="flex flex-col items-center group cursor-pointer active:scale-90 transition-transform"
                >
                  <div
                    className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full border flex items-center justify-center transition-all ${
                      activeTab === 'journal'
                        ? BTN_ACTIVE_FINTECH
                        : 'fintech-pill-inactive'
                    }`}
                  >
                    <BookOpen className="w-4 h-4 sm:w-5 sm:h-5" />
                  </div>
                  <span className={`text-[10px] font-mono-num font-black uppercase mt-1 tracking-tight ${activeTab === 'journal' ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#737373] dark:text-[#8a8a8a]'}`}>
                    Jurnal
                  </span>
                </button>

                {/* News */}
                <button
                  type="button"
                  id="btn_radial_news"
                  onClick={() => handleSelectNavTab('news')}
                  className="flex flex-col items-center group cursor-pointer active:scale-90 transition-transform"
                >
                  <div
                    className={`w-10 h-10 sm:w-11 sm:h-11 rounded-full border flex items-center justify-center transition-all ${
                      activeTab === 'news'
                        ? BTN_ACTIVE_FINTECH
                        : 'fintech-pill-inactive'
                    }`}
                  >
                    <Newspaper className="w-4 h-4 sm:w-5 sm:h-5" />
                  </div>
                  <span className={`text-[10px] font-mono-num font-black uppercase mt-1 tracking-tight ${activeTab === 'news' ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#737373] dark:text-[#8a8a8a]'}`}>
                    Berita
                  </span>
                </button>
              </div>

              {/* Row 3 (Bottom Arc): Community & TV */}
              <div className="flex items-center justify-end gap-5 sm:gap-6 pr-2">
                {/* Community */}
                <button
                  type="button"
                  id="btn_radial_messages"
                  onClick={() => handleSelectNavTab('messages')}
                  className="flex flex-col items-center group cursor-pointer active:scale-90 transition-transform"
                >
                  <div
                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border flex items-center justify-center transition-all ${
                      activeTab === 'messages'
                        ? BTN_ACTIVE_FINTECH
                        : 'fintech-pill-inactive'
                    }`}
                  >
                    <Users className="w-5 h-5" />
                  </div>
                  <span className={`text-[10px] font-mono-num font-black uppercase mt-1 tracking-tight ${activeTab === 'messages' ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#737373] dark:text-[#8a8a8a]'}`}>
                    Community
                  </span>
                </button>

                {/* TV */}
                <button
                  type="button"
                  id="btn_radial_tv"
                  onClick={() => handleSelectNavTab('tv')}
                  className="flex flex-col items-center group cursor-pointer active:scale-90 transition-transform"
                >
                  <div
                    className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full border flex items-center justify-center transition-all ${
                      activeTab === 'tv'
                        ? BTN_ACTIVE_FINTECH
                        : 'fintech-pill-inactive'
                    }`}
                  >
                    <Tv className="w-5 h-5" />
                  </div>
                  <span className={`text-[10px] font-mono-num font-black uppercase mt-1 tracking-tight ${activeTab === 'tv' ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#737373] dark:text-[#8a8a8a]'}`}>
                    TV
                  </span>
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
