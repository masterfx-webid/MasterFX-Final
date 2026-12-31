import React from 'react';
import { NavigationTab } from '../types';
import {
  BarChart2,
  Bot,
  Layers,
  Newspaper,
  BookOpen,
  Users,
} from 'lucide-react';

const AccountGridIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.5"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
    <rect
      x="14.2"
      y="14.2"
      width="5.6"
      height="5.6"
      rx="1.1"
      transform="rotate(45 17 17)"
    />
  </svg>
);

export interface MobileBottomNavProps {
  activeTab: NavigationTab;
  onSelectTab: (tab: NavigationTab) => void;
  isChartTab?: boolean;
  variant?: 'floating' | 'inline';
  communityUnreadCount?: number;
  autoMappingEnabled?: boolean;
  autoMappingRunning?: boolean;
}

interface NavItem {
  id: string;
  tab: NavigationTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'account', tab: 'account', label: 'Akun', icon: AccountGridIcon, title: 'Menu Akun Trading & Simulasi' },
  { id: 'mapping', tab: 'mapping', label: 'Mapping', icon: Layers, title: 'AI Auto-Mapping Chart Live' },
  { id: 'chart', tab: 'chart', label: 'Chart', icon: BarChart2, title: 'Grafik Interaktif' },
  { id: 'signals', tab: 'signals', label: 'Robot', icon: Bot, title: 'Robot Trading & Auto Signal' },
  { id: 'news', tab: 'news', label: 'News', icon: Newspaper, title: 'Berita, Kalender Ekonomi & Live TV' },
  { id: 'journal', tab: 'journal', label: 'Jurnal', icon: BookOpen, title: 'MasterFX Jurnal Trading' },
  { id: 'messages', tab: 'messages', label: 'Community', icon: Users, title: 'Community & Obrolan Trader' },
];

export const MobileBottomNav: React.FC<MobileBottomNavProps> = React.memo(({
  activeTab,
  onSelectTab,
  variant = 'floating',
  communityUnreadCount = 0,
  autoMappingEnabled = false,
  autoMappingRunning = false,
}) => {
  const triggerHaptic = () => {
    try {
      if (typeof window !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(8);
      }
    } catch {
      // ignore
    }
  };

  const isInline = variant === 'inline';
  const activeIndex = NAV_ITEMS.findIndex(
    (item) =>
      activeTab === item.tab ||
      (item.tab === 'news' && (activeTab === 'calendar' || activeTab === 'tv'))
  );

  const navContent = (
    <nav
      id={isInline ? 'mobile_bottom_nav_inline' : 'mobile_bottom_nav'}
      aria-label="Navigasi Utama"
      className={
        isInline
          ? 'pointer-events-auto relative w-full h-[40px] bg-transparent touch-manipulation'
          : 'pointer-events-auto relative w-full max-w-3xl mx-auto h-[52px] px-1 rounded-full fintech-capsule !bg-white/[0.97] dark:!bg-[#131722]/[0.97] touch-manipulation'
      }
    >
      <div className="relative grid grid-cols-7 items-center h-full">
        {NAV_ITEMS.map((item, idx) => {
          const Icon = item.icon;
          const isActive = idx === activeIndex;

          return (
            <button
              key={item.id}
              id={isInline ? `btn_nav_inline_${item.id}` : `btn_nav_${item.id}`}
              type="button"
              onClick={() => {
                onSelectTab(item.tab);
                triggerHaptic();
              }}
              title={item.title}
              aria-label={item.title}
              aria-current={isActive ? 'page' : undefined}
              className={`relative z-10 min-w-0 flex flex-col items-center justify-center rounded-full touch-manipulation select-none ${
                isInline ? 'gap-[2px] px-0.5 h-[36px]' : 'gap-[2px] px-0.5 h-[42px]'
              } cursor-pointer transition-colors duration-150 active:scale-95 ${
                isActive
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
              }`}
            >
              <span className="relative inline-flex items-center justify-center shrink-0">
                <Icon
                  className={`${
                    isInline ? 'w-[15.5px] h-[15.5px]' : 'w-[17px] h-[17px]'
                  } shrink-0`}
                />
                {item.id === 'mapping' && (autoMappingEnabled || autoMappingRunning) && (
                  <span
                    aria-label="Auto-Mapping aktif"
                    className={`absolute -top-0.5 -right-1 w-[7px] h-[7px] rounded-full border border-white dark:border-[#131722] ${
                      autoMappingRunning
                        ? 'bg-[#ea580c] animate-ping'
                        : 'bg-[#089981]'
                    }`}
                  />
                )}
                {item.id === 'messages' && communityUnreadCount > 0 && (
                  <span
                    aria-label={`${communityUnreadCount} pesan belum dibaca`}
                    className="absolute -top-1.5 -right-2.5 min-w-[15px] h-[15px] px-1 rounded-full bg-[#f23645] text-white text-[9px] font-mono-num font-bold inline-flex items-center justify-center leading-none border border-white dark:border-[#131722]"
                  >
                    {communityUnreadCount > 99 ? '99+' : communityUnreadCount}
                  </span>
                )}
              </span>
              <span
                className={`relative ${
                  isInline
                    ? 'text-[8.5px] leading-none tracking-tight'
                    : 'text-[8.75px] leading-none tracking-tight'
                } whitespace-nowrap ${
                  isActive ? 'font-bold' : 'font-medium'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );

  if (isInline) {
    return navContent;
  }

  return (
    <div
      className="pointer-events-none w-full shrink-0 z-40 px-2.5 sm:px-3 pt-1.5 bg-transparent select-none"
      style={{
        paddingBottom: 'max(8px, env(safe-area-inset-bottom, 8px))',
      }}
    >
      {navContent}
    </div>
  );
});

MobileBottomNav.displayName = 'MobileBottomNav';
