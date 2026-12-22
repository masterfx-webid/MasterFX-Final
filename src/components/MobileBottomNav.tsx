import React from 'react';
import { NavigationTab } from '../types';
import {
  BarChart2,
  Bot,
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
          : 'pointer-events-auto relative w-full max-w-3xl mx-auto h-[52px] px-1.5 rounded-full fintech-capsule touch-manipulation'
      }
    >
      <div className="relative grid grid-cols-6 items-center h-full">
        {/* GPU-composited sliding active pill (zero JS layout measurement) */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute left-0 w-1/6 ${
            isInline ? 'inset-y-[2px] px-[1px]' : 'inset-y-[5px] px-[1px]'
          } transition-transform duration-200 ease-[cubic-bezier(0.2,0,0,1)] will-change-transform ${
            activeIndex >= 0 ? 'opacity-100' : 'opacity-0'
          }`}
          style={{
            transform: `translate3d(${Math.max(0, activeIndex) * 100}%, 0, 0)`,
          }}
        >
          <div className="w-full h-full rounded-full bg-[#ea580c]" />
        </div>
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
                isInline ? 'gap-[2px] px-1 h-[36px]' : 'gap-[2px] h-[42px]'
              } cursor-pointer transition-colors duration-150 active:scale-95 ${
                isActive
                  ? 'text-[#ffffff]'
                  : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
              }`}
            >
              <span className="relative inline-flex items-center justify-center shrink-0">
                <Icon
                  className={`${
                    isInline ? 'w-[16px] h-[16px]' : 'w-[18px] h-[18px]'
                  } shrink-0`}
                />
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
                    ? 'text-[9px] leading-none tracking-tight'
                    : 'text-[9.5px] leading-none tracking-tight'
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
