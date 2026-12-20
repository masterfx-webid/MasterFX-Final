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
    strokeWidth="1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="3.5" y="3.5" width="7" height="7" rx="1.35" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="1.35" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="1.35" />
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
  isChartTab = false,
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

  const navCapsule = (
    <nav
      id={isInline ? 'mobile_bottom_nav_inline' : 'mobile_bottom_nav'}
      aria-label="Navigasi Utama"
      className={
        isInline
          ? 'pointer-events-auto relative w-full h-[54px] rounded-full overflow-hidden fintech-capsule'
          : 'pointer-events-auto relative w-full max-w-[540px] sm:max-w-[560px] lg:max-w-2xl mx-auto h-[56px] rounded-[28px] overflow-hidden fintech-capsule'
      }
    >
      <div className="relative z-10 grid grid-cols-6 items-stretch h-full p-1 gap-0.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive =
            activeTab === item.tab ||
            (item.tab === 'news' && (activeTab === 'calendar' || activeTab === 'tv'));

          return (
            <button
              key={item.id}
              id={isInline ? `btn_nav_inline_${item.id}` : `btn_nav_${item.id}`}
              type="button"
              onClick={() => {
                triggerHaptic();
                onSelectTab(item.tab);
              }}
              title={item.title}
              aria-label={item.title}
              aria-current={isActive ? 'page' : undefined}
              className={`relative min-w-0 flex flex-col items-center justify-center ${
                isInline ? 'gap-[2px] rounded-full' : 'gap-[3px] rounded-[24px]'
              } h-full cursor-pointer transition-all active:scale-95 border ${
                isActive
                  ? 'fintech-tab-active'
                  : 'bg-transparent border-transparent text-[#544d42] dark:text-[#b5ada0] hover:text-[#121110] dark:hover:text-[#f5f2eb]'
              }`}
            >
              <span className="relative inline-flex items-center justify-center shrink-0">
                <Icon
                  className={`${
                    isInline ? 'w-[16px] h-[16px]' : 'w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]'
                  } shrink-0 transition-transform stroke-[1] ${
                    isActive ? 'scale-105' : ''
                  }`}
                />
                {item.id === 'messages' && communityUnreadCount > 0 && (
                  <span
                    aria-label={`${communityUnreadCount} pesan belum dibaca`}
                    className={`absolute ${
                      isInline ? '-top-1.5 -right-2.5' : '-top-1.5 -right-2.5'
                    } min-w-[15px] h-[15px] px-1 rounded-full bg-[#ea580c] text-[#faf7ef] text-[8.5px] font-mono-num font-black inline-flex items-center justify-center leading-none border border-[#faf7ef] dark:border-[#141210]`}
                  >
                    {communityUnreadCount > 99 ? '99+' : communityUnreadCount}
                  </span>
                )}
              </span>
              <span
                className={`${
                  isInline
                    ? 'text-[9px] xl:text-[9.5px] leading-none tracking-[-0.02em]'
                    : 'text-[8.5px] min-[375px]:text-[9px] min-[420px]:text-[9.5px] sm:text-[10px] leading-none tracking-[-0.02em] sm:tracking-tight'
                } whitespace-nowrap ${
                  isActive ? 'font-extrabold' : 'font-semibold'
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
    return navCapsule;
  }

  return (
    <div
      className={`w-full shrink-0 z-40 px-2.5 sm:px-4 pt-2 pointer-events-none select-none ${
        isChartTab ? 'fintech-floating-footer-soft' : 'fintech-floating-footer'
      }`}
      style={{
        paddingBottom: 'max(10px, calc(env(safe-area-inset-bottom, 0px) + 6px))',
      }}
    >
      {navCapsule}
    </div>
  );
});

MobileBottomNav.displayName = 'MobileBottomNav';
