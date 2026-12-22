import React, { useEffect, useState } from 'react';
import {
  Activity,
  Clock,
  SlidersHorizontal,
  Target,
} from 'lucide-react';
import { AutoSignalIndicatorKey } from '../types';

export type IndicatorDetailSettingsTab = 'risk' | 'execution' | 'timeframe' | 'indicator';

export interface SignalIndicatorDetailHubProps {
  indicatorKey: AutoSignalIndicatorKey;
  indicatorTitle: string;
  riskContent: React.ReactNode;
  executionContent: React.ReactNode;
  timeframeContent: React.ReactNode;
  indicatorContent: React.ReactNode;
  footerContent?: React.ReactNode;
  initialTab?: IndicatorDetailSettingsTab;
}

export const SignalIndicatorDetailHub: React.FC<SignalIndicatorDetailHubProps> = ({
  indicatorKey,
  indicatorTitle,
  riskContent,
  executionContent,
  timeframeContent,
  indicatorContent,
  footerContent,
  initialTab = 'risk',
}) => {
  const [activeTab, setActiveTab] = useState<IndicatorDetailSettingsTab>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [indicatorKey, initialTab]);

  const tabItems: Array<{
    id: IndicatorDetailSettingsTab;
    label: string;
    icon: React.FC<{ className?: string }>;
  }> = [
    { id: 'risk', label: 'Risiko', icon: Target },
    { id: 'execution', label: 'Eksekusi', icon: SlidersHorizontal },
    { id: 'timeframe', label: 'Timeframe', icon: Clock },
    { id: 'indicator', label: 'Indikator', icon: Activity },
  ];

  return (
    <div className="flex flex-col gap-3.5 text-xs">
      {/* Top 4-Tab Full Strategy & Indicator Settings Switcher */}
      <nav
        aria-label={`Pengaturan strategi dan indikator ${indicatorTitle}`}
        className="fintech-card rounded-2xl p-1.5 flex items-center justify-between gap-1 sm:grid sm:grid-cols-4 sm:gap-1.5 overflow-hidden"
      >
        {tabItems.map((tab) => {
          const Icon = tab.icon;
          const isCurrent = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              id={`tab_indicator_${tab.id}`}
              onClick={() => setActiveTab(tab.id)}
              aria-pressed={isCurrent}
              className={`min-h-[38px] sm:min-h-[40px] px-2 sm:px-3 py-1.5 rounded-xl bg-transparent flex items-center justify-center gap-1 sm:gap-1.5 font-sans text-[11px] sm:text-xs font-bold tracking-tight whitespace-nowrap shrink-0 sm:shrink transition-colors cursor-pointer active:opacity-75 ${
                isCurrent
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'text-[#525252] dark:text-[#8a8a8a] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {activeTab === 'risk' && <div className="flex flex-col gap-3">{riskContent}</div>}
      {activeTab === 'execution' && <div className="flex flex-col gap-3">{executionContent}</div>}
      {activeTab === 'timeframe' && <div className="flex flex-col gap-3">{timeframeContent}</div>}
      {activeTab === 'indicator' && <div className="flex flex-col gap-3">{indicatorContent}</div>}

      {footerContent}
    </div>
  );
};
