import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'motion/react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronLeft,
  Copy,
  History,
  LineChart,
  Minus,
  Palette,
  Plus,
  RefreshCw,
  GitCompare,
  FileText,
  Clock,
} from 'lucide-react';
import {
  CorrelatedAssetLiveQuote,
  FeedMappingItem,
} from '../types/feedMapping';
import {
  fetchLiveCorrelations,
  formatFullDateTimeWib,
  formatShortTfCode,
  resolveFeedItemMode,
  resolveFeedSymbolInfo,
} from '../services/feedMappingService';
import { FeedMappingLiveChart } from './FeedMappingLiveChart';
import { PairIcon } from './PairIcon';
import { AiBrandIcon } from './AiBrandIcon';
import { formatPrice } from '../utils/formatters';

export type DetailTab = 'analysis' | 'correlation' | 'history';

interface FeedMappingDetailPageProps {
  item: FeedMappingItem;
  isDarkTheme: boolean;
  isRefreshing: boolean;
  onBack: () => void;
  onRefreshItem: (item: FeedMappingItem) => void;
  onAddToChart: (item: FeedMappingItem) => void;
}

function formatDateTimeId(ms: number): string {
  return formatFullDateTimeWib(ms);
}

export const FeedMappingDetailPage: React.FC<FeedMappingDetailPageProps> = ({
  item,
  isDarkTheme,
  isRefreshing,
  onBack,
  onRefreshItem,
  onAddToChart,
}) => {
  const mode = resolveFeedItemMode(item);
  const isMapping = mode === 'mapping';
  const isDrawing = mode === 'drawing';
  const isGeneral = mode === 'general';

  const [activeTab, setActiveTab] = useState<DetailTab>('analysis');
  const [livePrice, setLivePrice] = useState<number>(item.latestPrice);
  const [correlations, setCorrelations] = useState<CorrelatedAssetLiveQuote[]>([]);
  const [corrLoading, setCorrLoading] = useState<boolean>(false);
  const [corrUpdatedAt, setCorrUpdatedAt] = useState<number | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  const handleCopyResponse = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(item.fullAnalysis);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  }, [item.fullAnalysis]);

  const loadCorrelations = useCallback(async () => {
    setCorrLoading(true);
    try {
      const data = await fetchLiveCorrelations(item.symbolCode, item.bias);
      setCorrelations(data);
      setCorrUpdatedAt(Date.now());
    } finally {
      setCorrLoading(false);
    }
  }, [item.bias, item.symbolCode]);

  useEffect(() => {
    setLivePrice(item.latestPrice);
  }, [item.latestPrice]);

  useEffect(() => {
    if (!isMapping || activeTab !== 'correlation') return;
    void loadCorrelations();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void loadCorrelations();
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [activeTab, isMapping, loadCorrelations]);

  const priceDeltaPct =
    item.entryPriceRef > 0 ? ((livePrice - item.entryPriceRef) / item.entryPriceRef) * 100 : 0;

  const biasMeta =
    item.bias === 'bullish'
      ? { label: 'Bullish', color: 'text-[#089981]', Icon: ArrowUpRight }
      : item.bias === 'bearish'
        ? { label: 'Bearish', color: 'text-[#f23645]', Icon: ArrowDownRight }
        : { label: 'Netral', color: 'text-[#737373] dark:text-[#9ca3af]', Icon: Minus };
  const BiasIcon = biasMeta.Icon;

  const tabs: Array<{ id: DetailTab; label: string; icon: React.ComponentType<{ className?: string }> }> = isMapping
    ? [
        { id: 'analysis', label: 'Analisa', icon: FileText },
        { id: 'correlation', label: 'Korelasi', icon: GitCompare },
        { id: 'history', label: `Riwayat (${item.revisions.length})`, icon: History },
      ]
    : isDrawing
      ? [
          { id: 'analysis', label: 'Detail', icon: Palette },
          { id: 'history', label: `Riwayat (${item.revisions.length})`, icon: History },
        ]
      : [
          { id: 'analysis', label: 'Respon', icon: FileText },
          { id: 'history', label: `Riwayat (${item.revisions.length})`, icon: History },
        ];

  const analysisParagraphs = item.fullAnalysis
    .split(/\n{1,2}/)
    .map((line) => line.replace(/\*\*/g, '').trim())
    .filter(Boolean);

  return (
    <motion.div
      id="feed_mapping_detail_page"
      initial={{ opacity: 0, x: 18 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 18 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-[120] flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] font-['Plus_Jakarta_Sans',sans-serif] overflow-hidden"
    >
      {/* Floating Split-Capsule Header — fully transparent matching other MasterFX menus */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-4xl lg:max-w-6xl mx-auto w-full flex items-center justify-between gap-2">
          <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              id="btn_feed_detail_back"
              onClick={onBack}
              className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer active:scale-95 transition-all shrink-0"
              aria-label="Kembali ke Feed"
            >
              <ChevronLeft className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
            </button>
            <div className="whitespace-nowrap">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5">
                {isMapping
                  ? `${formatShortTfCode(item.granularity)} · ${item.sessionLabel.replace(/^Sesi\s+/i, '')}`
                  : isDrawing
                    ? `ILUSTRASI · ${formatShortTfCode(item.granularity)}`
                    : 'RESPON AI'}
              </span>
              <h1 className="text-[13px] sm:text-sm font-black tracking-tight uppercase leading-tight">
                {isGeneral ? item.modelName : item.symbolCode}
              </h1>
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="btn_feed_detail_refresh"
              disabled={isRefreshing}
              onClick={() => onRefreshItem(item)}
              className="relative h-[50px] w-[50px] rounded-full fintech-capsule hover:border-[#ea580c]/50 flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] cursor-pointer active:scale-95 transition-all disabled:opacity-60"
              title="Perbarui"
              aria-label="Perbarui"
            >
              <RefreshCw className={`w-4 h-4 text-[#ea580c] dark:text-[#fb923c] ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
            {isGeneral ? (
              <button
                type="button"
                id="btn_feed_detail_copy"
                onClick={() => void handleCopyResponse()}
                className="relative h-[50px] px-4 rounded-full bg-[#ea580c] hover:bg-[#c2410c] border border-[#ea580c] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-colors whitespace-nowrap"
              >
                {copied ? <Check className="w-4 h-4 shrink-0" /> : <Copy className="w-4 h-4 shrink-0" />}
                <span>{copied ? 'Tersalin' : 'Salin'}</span>
              </button>
            ) : (
              <button
                type="button"
                id="btn_feed_detail_add_chart"
                onClick={() => onAddToChart(item)}
                className="relative h-[50px] px-4 rounded-full bg-[#ea580c] hover:bg-[#c2410c] border border-[#ea580c] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-colors whitespace-nowrap"
              >
                <LineChart className="w-4 h-4 shrink-0" />
                <span>{isMapping ? 'Add Chart' : 'Pasang'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Scrollable Body — glides cleanly beneath transparent floating header */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-6 pt-[calc(max(10px,env(safe-area-inset-top,10px))+64px)] pb-[max(28px,env(safe-area-inset-bottom,28px))]">
        <div className="max-w-4xl lg:max-w-6xl mx-auto w-full space-y-4">
          {/* Primary Analysis Card */}
          <div className="fintech-card rounded-2xl p-4 sm:p-5 space-y-4">
            {/* Author & Live Price */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-full bg-[#f5f5f5] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363c4e] flex items-center justify-center shrink-0">
                  <AiBrandIcon brand={item.modelId || item.modelName} className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#131722] dark:text-[#e5e5e5] leading-tight">
                    {item.modelName}
                  </div>
                  <div className="text-[11px] font-medium text-[#737373] dark:text-[#8a8a8a] leading-snug mt-0.5">
                    {isMapping
                      ? `Analisa Mapping AI · ${item.symbolName || item.symbolCode}`
                      : isDrawing
                        ? `Ilustrasi Kanvas AI · ${item.symbolCode}`
                        : `Respon AI · ${formatFullDateTimeWib(item.updatedAt)}`}
                  </div>
                </div>
              </div>
              {isMapping ? (
                <div className="text-right shrink-0">
                  <div className="text-base sm:text-lg font-black font-mono-num tabular-nums text-[#131722] dark:text-[#e5e5e5] leading-tight">
                    {formatPrice(livePrice, item.decimals)}
                  </div>
                  <div className={`text-[11px] font-mono-num font-bold inline-flex items-center gap-0.5 mt-0.5 ${biasMeta.color}`}>
                    <BiasIcon className="w-3.5 h-3.5" />
                    <span>{biasMeta.label} ({priceDeltaPct >= 0 ? '+' : ''}{priceDeltaPct.toFixed(2)}%)</span>
                  </div>
                </div>
              ) : isDrawing ? (
                <span className="px-2.5 py-1 rounded-md border text-[11px] font-bold inline-flex items-center gap-1 shrink-0 whitespace-nowrap bg-[#fff7ed] dark:bg-[#ea580c]/15 border-[#fed7aa] dark:border-[#ea580c]/30 text-[#ea580c] dark:text-[#fb923c]">
                  <Palette className="w-3.5 h-3.5" />
                  <span>Ilustrasi</span>
                </span>
              ) : (
                <span className="px-2.5 py-1 rounded-md border text-[11px] font-bold inline-flex items-center gap-1 shrink-0 whitespace-nowrap bg-[#f5f5f5] dark:bg-[#2a2e39] border-[#e5e5e5] dark:border-[#363c4e] text-[#525252] dark:text-[#d1d5db]">
                  <FileText className="w-3.5 h-3.5" />
                  <span>Respon AI</span>
                </span>
              )}
            </div>

            {/* Complete Symmetric Metadata Grid */}
            {isMapping ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 rounded-xl bg-[#f8f8f8] dark:bg-[#1a1f2c] border border-[#e5e5e5] dark:border-[#2a2e39] overflow-hidden">
                <div className="px-3 py-2 border-b border-r sm:border-b-0 border-[#e5e5e5] dark:border-[#2a2e39]">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                    Timeframe
                  </span>
                  <span className="block text-xs font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                    {formatShortTfCode(item.granularity)} · {item.timeframeLabel}
                  </span>
                </div>
                <div className="px-3 py-2 border-b sm:border-b-0 sm:border-r border-[#e5e5e5] dark:border-[#2a2e39]">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                    Sesi Pasar
                  </span>
                  <span className="block text-xs font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                    {item.sessionLabel}
                  </span>
                </div>
                <div className="px-3 py-2 border-r border-[#e5e5e5] dark:border-[#2a2e39]">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                    Waktu Analisa
                  </span>
                  <span className="block text-xs font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                    {formatFullDateTimeWib(item.updatedAt)}
                  </span>
                </div>
                <div className="px-3 py-2">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                    Pembaruan
                  </span>
                  <span className="block text-xs font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                    {item.updateCount || 1}x Revisi
                  </span>
                </div>
              </div>
            ) : isDrawing ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 rounded-xl bg-[#f8f8f8] dark:bg-[#1a1f2c] border border-[#e5e5e5] dark:border-[#2a2e39] overflow-hidden">
                <div className="px-3 py-2 border-b border-r sm:border-b-0 border-[#e5e5e5] dark:border-[#2a2e39]">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                    Jenis
                  </span>
                  <span className="block text-xs font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                    Ilustrasi Kanvas
                  </span>
                </div>
                <div className="px-3 py-2 border-b sm:border-b-0 sm:border-r border-[#e5e5e5] dark:border-[#2a2e39]">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                    Kanvas
                  </span>
                  <span className="block text-xs font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                    {item.symbolCode} {formatShortTfCode(item.granularity)}
                  </span>
                </div>
                <div className="px-3 py-2 border-r border-[#e5e5e5] dark:border-[#2a2e39]">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                    Waktu
                  </span>
                  <span className="block text-xs font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                    {formatFullDateTimeWib(item.updatedAt)}
                  </span>
                </div>
                <div className="px-3 py-2">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                    Pembaruan
                  </span>
                  <span className="block text-xs font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                    {item.updateCount || 1}x
                  </span>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 divide-x divide-[#e5e5e5] dark:divide-[#2a2e39] rounded-xl bg-[#f8f8f8] dark:bg-[#1a1f2c] border border-[#e5e5e5] dark:border-[#2a2e39] overflow-hidden">
                <div className="px-3 py-2">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                    Jenis
                  </span>
                  <span className="block text-xs font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                    Respon AI
                  </span>
                </div>
                <div className="px-3 py-2">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                    Waktu
                  </span>
                  <span className="block text-xs font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                    {formatFullDateTimeWib(item.updatedAt)}
                  </span>
                </div>
                <div className="px-3 py-2">
                  <span className="block text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                    Pembaruan
                  </span>
                  <span className="block text-xs font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                    {item.updateCount || 1}x
                  </span>
                </div>
              </div>
            )}

            <h2 className="text-base sm:text-lg font-extrabold leading-snug text-[#131722] dark:text-[#e5e5e5]">
              {item.title}
            </h2>

            {/* Isolated Interactive Bounded Live Chart (hidden for general text responses) */}
            {!isGeneral && (
              <FeedMappingLiveChart
                symbolCode={item.symbolCode}
                decimals={item.decimals}
                granularity={item.granularity}
                bias={item.bias}
                showBiasBadge={isMapping}
                rawCommands={item.rawCommands}
                setup={isMapping ? item.setup : null}
                keyLevels={isMapping ? item.keyLevels : []}
                height={280}
                interactive={true}
                isDarkTheme={isDarkTheme}
                onLivePriceUpdate={isMapping ? setLivePrice : undefined}
              />
            )}

            {/* Segmented Underline Tabs */}
            <div
              role="tablist"
              aria-label="Detail Analisa Mapping"
              className="flex items-center border-b border-[#e5e5e5] dark:border-[#2a2e39] pt-1"
            >
              {tabs.map((tab) => {
                const Icon = tab.icon;
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative flex-1 py-2.5 px-2 text-xs font-bold whitespace-nowrap flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                      isSelected
                        ? 'text-[#ea580c] dark:text-[#fb923c]'
                        : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{tab.label}</span>
                    {isSelected && (
                      <span className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Analisa / Detail / Respon */}
            {activeTab === 'analysis' && (
              <div className="space-y-4 pt-1">
                {!isMapping && item.promptUsed && (
                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#1a1f2c] border border-[#e5e5e5] dark:border-[#2a2e39] px-3.5 py-2.5 space-y-1">
                    <span className="block text-[9.5px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                      Perintah
                    </span>
                    <p className="text-xs font-semibold text-[#131722] dark:text-[#e5e5e5] leading-relaxed">
                      {item.promptUsed}
                    </p>
                  </div>
                )}

                {isMapping && item.setup && (
                  <div className="rounded-2xl bg-[#f8f8f8] dark:bg-[#1a1f2c] border border-[#e5e5e5] dark:border-[#2a2e39] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                          Skenario Setup Trading
                        </div>
                        <div className={`text-sm font-black font-mono-num mt-0.5 ${item.setup.side === 'BUY' ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                          {item.setup.orderType.replace('_', ' ')} · {item.symbolCode}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAddToChart(item)}
                        className="h-9 px-3.5 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                        <span>Gambar &amp; Order</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div className="rounded-lg bg-[#ffffff] dark:bg-[#131722] border border-[#e5e5e5] dark:border-[#2a2e39] px-3 py-2 text-center">
                        <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#9ca3af]">Entry</span>
                        <span className="block text-sm font-bold font-mono-num text-[#ea580c] dark:text-[#fb923c] mt-0.5 truncate">
                          {formatPrice(item.setup.entryPrice, item.decimals)}
                        </span>
                      </div>
                      <div className="rounded-lg bg-[#ffffff] dark:bg-[#131722] border border-[#e5e5e5] dark:border-[#2a2e39] px-3 py-2 text-center">
                        <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#9ca3af]">Stop Loss</span>
                        <span className="block text-sm font-bold font-mono-num text-[#f23645] mt-0.5 truncate">
                          {item.setup.stopLoss ? formatPrice(item.setup.stopLoss, item.decimals) : '—'}
                        </span>
                      </div>
                    </div>
                    {(() => {
                      const tpTargets =
                        Array.isArray(item.setup.takeProfits) && item.setup.takeProfits.length > 0
                          ? item.setup.takeProfits
                          : [
                              ...(item.setup.takeProfit
                                ? [{ label: 'Take Profit 1', price: item.setup.takeProfit, riskReward: item.setup.riskReward }]
                                : []),
                              ...(item.setup.takeProfit2
                                ? [{ label: 'Take Profit 2', price: item.setup.takeProfit2, riskReward: undefined }]
                                : []),
                              ...(item.setup.takeProfit3
                                ? [{ label: 'Take Profit 3', price: item.setup.takeProfit3, riskReward: undefined }]
                                : []),
                            ];
                      if (tpTargets.length === 0) {
                        return (
                          <div className="grid grid-cols-2 gap-2">
                            <div className="rounded-lg bg-[#ffffff] dark:bg-[#131722] border border-[#e5e5e5] dark:border-[#2a2e39] px-3 py-2 text-center">
                              <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#9ca3af]">Take Profit</span>
                              <span className="block text-sm font-bold font-mono-num text-[#089981] mt-0.5 truncate">—</span>
                            </div>
                            <div className="rounded-lg bg-[#ffffff] dark:bg-[#131722] border border-[#e5e5e5] dark:border-[#2a2e39] px-3 py-2 text-center">
                              <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#9ca3af]">Risk : Reward</span>
                              <span className="block text-sm font-bold font-mono-num text-[#131722] dark:text-[#e5e5e5] mt-0.5 truncate">
                                {item.setup.riskReward || '—'}
                              </span>
                            </div>
                          </div>
                        );
                      }
                      return (
                        <div className="divide-y divide-[#e5e5e5] dark:divide-[#2a2e39] rounded-lg bg-[#ffffff] dark:bg-[#131722] border border-[#e5e5e5] dark:border-[#2a2e39] overflow-hidden">
                          {tpTargets.map((tp, idx) => (
                            <div
                              key={`${tp.label}_${tp.price}_${idx}`}
                              className="px-3 py-2 flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#9ca3af]">
                                  {tp.label}
                                </span>
                                <span className="block text-sm font-bold font-mono-num text-[#089981] truncate">
                                  {formatPrice(tp.price, item.decimals)}
                                </span>
                              </div>
                              <div className="text-right shrink-0">
                                <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#9ca3af]">
                                  Risk : Reward
                                </span>
                                <span className="block text-sm font-bold font-mono-num text-[#131722] dark:text-[#e5e5e5]">
                                  {tp.riskReward || '—'}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                )}

                {/* Key Price Levels (mapping mode only) */}
                {isMapping && item.keyLevels.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-extrabold text-[#131722] dark:text-[#e5e5e5]">
                      Level Kunci Area Mapping
                    </h3>
                    <div className="divide-y divide-[#e5e5e5] dark:divide-[#2a2e39] rounded-xl border border-[#e5e5e5] dark:border-[#2a2e39] overflow-hidden">
                      {item.keyLevels.map((lvl, idx) => (
                        <div
                          key={`${lvl.label}_${idx}`}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-semibold text-[#374151] dark:text-[#d1d5db] truncate">
                            {lvl.label}
                          </span>
                          <span
                            className={`font-mono-num font-bold shrink-0 ${
                              lvl.kind === 'sl' || lvl.kind === 'resistance'
                                ? 'text-[#f23645]'
                                : lvl.kind === 'tp' || lvl.kind === 'support'
                                  ? 'text-[#089981]'
                                  : lvl.kind === 'entry'
                                    ? 'text-[#ea580c] dark:text-[#fb923c]'
                                    : 'text-[#131722] dark:text-[#e5e5e5]'
                            }`}
                          >
                            {lvl.priceMax
                              ? `${formatPrice(lvl.price, item.decimals)} – ${formatPrice(lvl.priceMax, item.decimals)}`
                              : formatPrice(lvl.price, item.decimals)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Full AI Response / Analysis Text */}
                <div className="space-y-2">
                  <h3 className="text-xs font-extrabold text-[#131722] dark:text-[#e5e5e5]">
                    {isMapping ? 'Penjelasan Analisa' : isDrawing ? 'Deskripsi AI' : 'Respon AI'}
                  </h3>
                  <div className="space-y-2 text-[13px] leading-relaxed text-[#374151] dark:text-[#d1d5db] whitespace-pre-line">
                    {analysisParagraphs.map((p, idx) => (
                      <p key={idx}>{p}</p>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: Korelasi Pasar (mapping mode only) */}
            {isMapping && activeTab === 'correlation' && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-extrabold text-[#131722] dark:text-[#e5e5e5]">
                      Korelasi Live untuk {item.symbolCode}
                    </h3>
                    <p className="text-[11px] text-[#737373] dark:text-[#9ca3af]">
                      Bias utama: {biasMeta.label}{corrUpdatedAt ? ` · Diperbarui ${formatDateTimeId(corrUpdatedAt)}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={corrLoading}
                    onClick={() => void loadCorrelations()}
                    className="h-8 px-3 rounded-full bg-[#f5f5f5] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2e3446] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3 h-3 ${corrLoading ? 'animate-spin' : ''}`} />
                    <span>Perbarui</span>
                  </button>
                </div>

                <div className="divide-y divide-[#e5e5e5] dark:divide-[#2a2e39] rounded-xl border border-[#e5e5e5] dark:border-[#2a2e39] overflow-hidden">
                  {corrLoading && correlations.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[#737373] dark:text-[#9ca3af]">
                      Memuat kuotasi live instrumen korelasi...
                    </div>
                  ) : (
                    correlations.map((c) => {
                      const sym = resolveFeedSymbolInfo(c.code);
                      const alignLabel =
                        c.alignment === 'searah'
                          ? 'Searah Bias'
                          : c.alignment === 'berlawanan'
                            ? 'Divergensi'
                            : c.alignment === 'netral'
                              ? 'Netral'
                              : 'Menunggu';
                      const alignColor =
                        c.alignment === 'searah'
                          ? 'text-[#089981]'
                          : c.alignment === 'berlawanan'
                            ? 'text-[#f23645]'
                            : 'text-[#737373] dark:text-[#9ca3af]';
                      return (
                        <div key={c.code} className="px-3.5 py-3 flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <PairIcon symbol={sym} size="sm" variant="single" className="shrink-0" />
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] flex items-center gap-1.5">
                                <span>{c.code}</span>
                                <span className="font-sans font-normal text-[10.5px] text-[#737373] dark:text-[#9ca3af]">
                                  · {c.relationship === 'positive' ? 'Korelasi +' : c.relationship === 'inverse' ? 'Korelasi −' : 'Konteks'}
                                </span>
                              </div>
                              <div className="text-[11px] text-[#737373] dark:text-[#9ca3af] truncate">
                                {c.note}
                              </div>
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs font-bold font-mono-num text-[#131722] dark:text-[#e5e5e5]">
                              {c.price !== null ? formatPrice(c.price, sym.decimals) : '—'}
                            </div>
                            <div className={`text-[10.5px] font-mono-num font-bold ${alignColor}`}>
                              {c.changePct !== null ? `${c.changePct >= 0 ? '+' : ''}${c.changePct.toFixed(2)}% · ` : ''}
                              {alignLabel}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* Tab 3: Riwayat Pembaruan */}
            {activeTab === 'history' && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold text-[#131722] dark:text-[#e5e5e5]">
                    {isMapping ? 'Log Pembaruan Data Mapping' : 'Riwayat Pembaruan'}
                  </h3>
                  <button
                    type="button"
                    disabled={isRefreshing}
                    onClick={() => onRefreshItem(item)}
                    className="h-8 px-3 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                    <span>Perbarui Sekarang</span>
                  </button>
                </div>

                <div className="divide-y divide-[#e5e5e5] dark:divide-[#2a2e39] rounded-xl border border-[#e5e5e5] dark:border-[#2a2e39] overflow-hidden">
                  {item.revisions.map((rev) => {
                    const triggerLabel =
                      rev.trigger === 'initial'
                        ? isMapping
                          ? 'Mapping Awal'
                          : 'Hasil Awal'
                        : rev.trigger === 'scheduled'
                          ? 'Auto Jadwal'
                          : 'Pembaruan Manual';
                    return (
                      <div key={rev.id} className="px-3.5 py-3 space-y-1">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5]">
                            <Clock className="w-3 h-3 text-[#ea580c]" />
                            <span>{triggerLabel}</span>
                            <span className="font-normal text-[#737373] dark:text-[#9ca3af]">
                              · {isMapping ? `${rev.sessionLabel} · ` : ''}{rev.modelName}
                            </span>
                          </div>
                          <span className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#9ca3af]">
                            {formatDateTimeId(rev.timestamp)}
                          </span>
                        </div>
                        {isMapping && (
                          <div className="text-[11px] font-mono-num text-[#374151] dark:text-[#d1d5db]">
                            Harga {formatPrice(rev.livePrice, item.decimals)} · Bias {rev.bias} · {rev.priceChangePct >= 0 ? '+' : ''}{rev.priceChangePct.toFixed(2)}% dari mapping awal
                          </div>
                        )}
                        <p className="text-xs text-[#737373] dark:text-[#9ca3af] leading-relaxed">
                          {rev.summary}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
};
