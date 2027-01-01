import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'motion/react';
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronLeft,
  History,
  LineChart,
  Minus,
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
  try {
    return new Date(ms).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const FeedMappingDetailPage: React.FC<FeedMappingDetailPageProps> = ({
  item,
  isDarkTheme,
  isRefreshing,
  onBack,
  onRefreshItem,
  onAddToChart,
}) => {
  const [activeTab, setActiveTab] = useState<DetailTab>('analysis');
  const [livePrice, setLivePrice] = useState<number>(item.latestPrice);
  const [correlations, setCorrelations] = useState<CorrelatedAssetLiveQuote[]>([]);
  const [corrLoading, setCorrLoading] = useState<boolean>(false);
  const [corrUpdatedAt, setCorrUpdatedAt] = useState<number | null>(null);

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
    if (activeTab !== 'correlation') return;
    void loadCorrelations();
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void loadCorrelations();
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [activeTab, loadCorrelations]);

  const priceDeltaPct =
    item.entryPriceRef > 0 ? ((livePrice - item.entryPriceRef) / item.entryPriceRef) * 100 : 0;

  const biasMeta =
    item.bias === 'bullish'
      ? { label: 'Bullish', color: 'text-[#089981]', Icon: ArrowUpRight }
      : item.bias === 'bearish'
        ? { label: 'Bearish', color: 'text-[#f23645]', Icon: ArrowDownRight }
        : { label: 'Netral', color: 'text-[#737373] dark:text-[#9ca3af]', Icon: Minus };
  const BiasIcon = biasMeta.Icon;

  const tabs: Array<{ id: DetailTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'analysis', label: 'Analisa', icon: FileText },
    { id: 'correlation', label: 'Korelasi', icon: GitCompare },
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
      className="fixed inset-0 z-[120] flex flex-col bg-[#f4f5f7] dark:bg-[#0d111a] text-[#131722] dark:text-[#e5e5e5] font-['Plus_Jakarta_Sans',sans-serif] overflow-hidden"
    >
      {/* Floating Split-Capsule Header — fully transparent matching other MasterFX menus */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-4xl lg:max-w-6xl mx-auto w-full flex items-center justify-between gap-2">
          <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              id="btn_feed_detail_back"
              onClick={onBack}
              className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer active:scale-95 transition-all shrink-0"
              aria-label="Kembali ke Feed"
            >
              <ChevronLeft className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
            </button>
            <div className="min-w-0">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                {item.timeframeLabel} · {item.sessionLabel}
              </span>
              <h1 className="text-[13px] sm:text-sm font-black tracking-tight uppercase truncate leading-tight">
                {item.symbolCode}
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
              title="Perbarui Analisa Live"
              aria-label="Perbarui Analisa Live"
            >
              <RefreshCw className={`w-4 h-4 text-[#ea580c] dark:text-[#fb923c] ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              id="btn_feed_detail_add_chart"
              onClick={() => onAddToChart(item)}
              className="relative h-[50px] px-4 rounded-full bg-[#ea580c] hover:bg-[#c2410c] border border-[#ea580c] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-colors whitespace-nowrap"
            >
              <LineChart className="w-4 h-4 shrink-0" />
              <span>Add Chart</span>
            </button>
          </div>
        </div>
      </header>

      {/* Scrollable Body — glides cleanly beneath transparent floating header */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-6 pt-[calc(max(10px,env(safe-area-inset-top,10px))+64px)] pb-[max(28px,env(safe-area-inset-bottom,28px))]">
        <div className="max-w-4xl lg:max-w-6xl mx-auto w-full space-y-4">
          {/* Primary Analysis Card */}
          <div className="rounded-2xl bg-[#ffffff] dark:bg-[#131722] border border-[#e5e7eb] dark:border-[#2a2e39] p-4 space-y-3.5">
            {/* Author & Metadata */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-full bg-[#f4f5f7] dark:bg-[#1e222d] border border-[#e5e7eb] dark:border-[#2e3446] flex items-center justify-center shrink-0">
                  <AiBrandIcon brand={item.modelId || item.modelName} className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#131722] dark:text-[#e5e5e5] truncate">
                    {item.modelName}
                  </div>
                  <div className="text-[11px] text-[#737373] dark:text-[#9ca3af] truncate">
                    {formatDateTimeId(item.updatedAt)} · {item.updateCount}x pembaruan · {item.sessionLabel}
                  </div>
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="text-sm font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5]">
                  {formatPrice(livePrice, item.decimals)}
                </div>
                <div className={`text-[11px] font-mono-num font-bold inline-flex items-center gap-0.5 ${biasMeta.color}`}>
                  <BiasIcon className="w-3.5 h-3.5" />
                  <span>{biasMeta.label} ({priceDeltaPct >= 0 ? '+' : ''}{priceDeltaPct.toFixed(2)}%)</span>
                </div>
              </div>
            </div>

            <h2 className="text-base sm:text-lg font-extrabold leading-snug text-[#131722] dark:text-[#e5e5e5]">
              {item.title}
            </h2>

            {/* Isolated Interactive Bounded Live Chart */}
            <FeedMappingLiveChart
              symbolCode={item.symbolCode}
              decimals={item.decimals}
              granularity={item.granularity}
              timeframeLabel={item.timeframeLabel}
              bias={item.bias}
              rawCommands={item.rawCommands}
              setup={item.setup}
              keyLevels={item.keyLevels}
              height={280}
              interactive={true}
              isDarkTheme={isDarkTheme}
              onLivePriceUpdate={setLivePrice}
            />

            {/* Segmented Underline Tabs */}
            <div
              role="tablist"
              aria-label="Detail Analisa Mapping"
              className="flex items-center border-b border-[#e5e7eb] dark:border-[#2a2e39] pt-1"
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

            {/* Tab 1: Analisa Lengkap */}
            {activeTab === 'analysis' && (
              <div className="space-y-4 pt-1">
                {item.setup && (
                  <div className="rounded-xl bg-[#f8f9fb] dark:bg-[#1a1f2c] border border-[#e5e7eb] dark:border-[#2e3446] p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10.5px] font-semibold text-[#737373] dark:text-[#9ca3af] truncate">
                          Skenario Setup Trading
                        </div>
                        <div className={`text-sm font-extrabold font-mono-num truncate ${item.setup.side === 'BUY' ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                          {item.setup.orderType.replace('_', ' ')} · {item.symbolCode}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onAddToChart(item)}
                        className="h-9 px-3 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5 shrink-0" />
                        <span>Gambar &amp; Order</span>
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="rounded-lg bg-[#ffffff] dark:bg-[#131722] border border-[#e5e7eb] dark:border-[#2a2e39] px-3 py-2 text-center">
                        <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#9ca3af]">Entry</span>
                        <span className="block text-sm font-bold font-mono-num text-[#ea580c] dark:text-[#fb923c] mt-0.5 truncate">
                          {formatPrice(item.setup.entryPrice, item.decimals)}
                        </span>
                      </div>
                      <div className="rounded-lg bg-[#ffffff] dark:bg-[#131722] border border-[#e5e7eb] dark:border-[#2a2e39] px-3 py-2 text-center">
                        <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#9ca3af]">Stop Loss</span>
                        <span className="block text-sm font-bold font-mono-num text-[#f23645] mt-0.5 truncate">
                          {item.setup.stopLoss ? formatPrice(item.setup.stopLoss, item.decimals) : '—'}
                        </span>
                      </div>
                      <div className="rounded-lg bg-[#ffffff] dark:bg-[#131722] border border-[#e5e7eb] dark:border-[#2a2e39] px-3 py-2 text-center">
                        <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#9ca3af]">Take Profit 1</span>
                        <span className="block text-sm font-bold font-mono-num text-[#089981] mt-0.5 truncate">
                          {item.setup.takeProfit ? formatPrice(item.setup.takeProfit, item.decimals) : '—'}
                        </span>
                      </div>
                      <div className="rounded-lg bg-[#ffffff] dark:bg-[#131722] border border-[#e5e7eb] dark:border-[#2a2e39] px-3 py-2 text-center">
                        <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#9ca3af]">Risk : Reward</span>
                        <span className="block text-sm font-bold font-mono-num text-[#131722] dark:text-[#e5e5e5] mt-0.5 truncate">
                          {item.setup.riskReward || '—'}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {/* Key Price Levels */}
                {item.keyLevels.length > 0 && (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-extrabold text-[#131722] dark:text-[#e5e5e5]">
                      Level Kunci Area Mapping
                    </h3>
                    <div className="divide-y divide-[#eef0f3] dark:divide-[#232836] rounded-xl border border-[#e5e7eb] dark:border-[#2a2e39] overflow-hidden">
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
                            {formatPrice(lvl.price, item.decimals)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Full AI Analysis Text */}
                <div className="space-y-2">
                  <h3 className="text-xs font-extrabold text-[#131722] dark:text-[#e5e5e5]">
                    Penjelasan Analisa
                  </h3>
                  <div className="space-y-2 text-[13px] leading-relaxed text-[#374151] dark:text-[#d1d5db]">
                    {analysisParagraphs.map((p, idx) => (
                      <p key={idx}>{p}</p>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: Korelasi Pasar */}
            {activeTab === 'correlation' && (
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
                    className="h-8 px-3 rounded-lg bg-[#f4f5f7] dark:bg-[#1e222d] border border-[#e5e7eb] dark:border-[#2e3446] text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3 h-3 ${corrLoading ? 'animate-spin' : ''}`} />
                    <span>Perbarui</span>
                  </button>
                </div>

                <div className="divide-y divide-[#eef0f3] dark:divide-[#232836] rounded-xl border border-[#e5e7eb] dark:border-[#2a2e39] overflow-hidden">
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
                    Log Pembaruan Data Mapping
                  </h3>
                  <button
                    type="button"
                    disabled={isRefreshing}
                    onClick={() => onRefreshItem(item)}
                    className="h-8 px-3 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-white text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3 h-3 ${isRefreshing ? 'animate-spin' : ''}`} />
                    <span>Perbarui Sekarang</span>
                  </button>
                </div>

                <div className="divide-y divide-[#eef0f3] dark:divide-[#232836] rounded-xl border border-[#e5e7eb] dark:border-[#2a2e39] overflow-hidden">
                  {item.revisions.map((rev) => {
                    const triggerLabel =
                      rev.trigger === 'initial'
                        ? 'Mapping Awal'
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
                              · {rev.sessionLabel} · {rev.modelName}
                            </span>
                          </div>
                          <span className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#9ca3af]">
                            {formatDateTimeId(rev.timestamp)}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono-num text-[#374151] dark:text-[#d1d5db]">
                          Harga {formatPrice(rev.livePrice, item.decimals)} · Bias {rev.bias} · {rev.priceChangePct >= 0 ? '+' : ''}{rev.priceChangePct.toFixed(2)}% dari mapping awal
                        </div>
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
