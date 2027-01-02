import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Copy,
  FileText,
  LineChart,
  Lock,
  Minus,
  Palette,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
  MessageSquareText,
} from 'lucide-react';
import {
  aiConfigService,
  AiConfigState,
  formatZrouterTokens,
  isZrouterModelLocked,
  ZrouterModelMeta,
} from '../services/aiConfigService';
import {
  FEED_INTERVAL_OPTIONS,
  FEED_TIMEFRAME_OPTIONS,
  clampCustomIntervalValue,
  evaluateAiAutoMarketTrigger,
  formatHourMin,
  formatFullDateTimeWib,
  formatScheduleIntervalLabel,
  formatShortTfCode,
  formatTimeframesSummary,
  generateAiMappingPrompt,
  generateFeedMappingItem,
  getActiveSessionLabel,
  isScheduleDue,
  isTradingMappingPrompt,
  isWithinEnabledFeedSession,
  loadFeedItems,
  loadFeedSettings,
  normalizeGranularities,
  resolveFeedItemMode,
  resolveFeedSymbolInfo,
  saveFeedItems,
  saveFeedSettings,
} from '../services/feedMappingService';
import {
  FeedCustomIntervalUnit,
  FeedMappingItem,
  FeedMappingSettings,
  FeedScheduleInterval,
  FeedSessionKey,
} from '../types/feedMapping';
import { SymbolInfo } from '../types';
import { BIQUOTE_SYMBOLS } from '../constants/symbols';
import { AiBrandIcon } from './AiBrandIcon';
import { FeedMappingLiveChart } from './FeedMappingLiveChart';
import { FeedMappingDetailPage } from './FeedMappingDetailPage';
import { InstrumentPickerModal } from './InstrumentPickerModal';
import { PairIcon } from './PairIcon';
import { formatPrice } from '../utils/formatters';

interface FeedMappingViewProps {
  isActive: boolean;
  isDarkTheme: boolean;
  activeSymbolCode: string;
  availableSymbols?: SymbolInfo[];
  onAddToChart: (item: FeedMappingItem) => void;
  onOpenAiSettings: () => void;
}

const CUSTOM_INTERVAL_PRESETS: Array<{ label: string; value: number; unit: FeedCustomIntervalUnit }> = [
  { label: '5m', value: 5, unit: 'minutes' },
  { label: '15m', value: 15, unit: 'minutes' },
  { label: '30m', value: 30, unit: 'minutes' },
  { label: '1j', value: 1, unit: 'hours' },
  { label: '4j', value: 4, unit: 'hours' },
];

export const FeedMappingView: React.FC<FeedMappingViewProps> = ({
  isActive,
  isDarkTheme,
  activeSymbolCode,
  availableSymbols,
  onAddToChart,
  onOpenAiSettings,
}) => {
  const [aiState, setAiState] = useState<AiConfigState>(() => aiConfigService.getState());
  const [settings, setSettings] = useState<FeedMappingSettings>(() => loadFeedSettings());
  const [items, setItems] = useState<FeedMappingItem[]>(() => loadFeedItems());
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [selectedItem, setSelectedItem] = useState<FeedMappingItem | null>(null);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [generatingProgress, setGeneratingProgress] = useState<string | null>(null);
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const [isGeneratingPrompt, setIsGeneratingPrompt] = useState<boolean>(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusInfo, setStatusInfo] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [draftSettings, setDraftSettings] = useState<FeedMappingSettings>(() => loadFeedSettings());
  const [isPairPickerOpen, setIsPairPickerOpen] = useState<boolean>(false);
  const [promptSeedInput, setPromptSeedInput] = useState<string>('');
  const [isModelDropdownOpen, setIsModelDropdownOpen] = useState<boolean>(false);
  const [modelSearchQuery, setModelSearchQuery] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const modelDropdownRef = useRef<HTMLDivElement | null>(null);
  const autoRunningRef = useRef<boolean>(false);
  const aiCheckingRef = useRef<boolean>(false);
  const itemsRef = useRef<FeedMappingItem[]>(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const symbolOptions: SymbolInfo[] = useMemo(() => {
    return availableSymbols && availableSymbols.length > 0 ? availableSymbols : BIQUOTE_SYMBOLS;
  }, [availableSymbols]);

  const selectedDraftSymbol: SymbolInfo = useMemo(() => {
    const code = (draftSettings.symbolCode || activeSymbolCode || 'XAUUSD').toUpperCase();
    const match = symbolOptions.find(
      (s) => s.code.toUpperCase() === code || s.id.toUpperCase() === code
    );
    return match || resolveFeedSymbolInfo(code);
  }, [activeSymbolCode, draftSettings.symbolCode, symbolOptions]);

  const draftGranularities = useMemo(
    () => normalizeGranularities(draftSettings.granularities, draftSettings.granularity),
    [draftSettings.granularities, draftSettings.granularity]
  );

  // Subscribe to AI config updates (models & connection status from Pengaturan AI)
  useEffect(() => {
    const unsub = aiConfigService.subscribe(() => setAiState(aiConfigService.getState()));
    void aiConfigService.restoreZrouterSession();
    return unsub;
  }, []);

  // Sort models so unlocked/active models appear first, locked models below
  const sortedModels: ZrouterModelMeta[] = useMemo(() => {
    const list = aiState.zrouterModels || [];
    if (list.length === 0) return [];
    const unlocked: ZrouterModelMeta[] = [];
    const locked: ZrouterModelMeta[] = [];
    for (const m of list) {
      if (isZrouterModelLocked(m)) locked.push(m);
      else unlocked.push(m);
    }
    return [...unlocked, ...locked];
  }, [aiState.zrouterModels]);

  const filteredModels: ZrouterModelMeta[] = useMemo(() => {
    const q = modelSearchQuery.trim().toLowerCase();
    if (!q) return sortedModels;
    return sortedModels.filter(
      (m) =>
        (m.name || '').toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        (m.vendor || '').toLowerCase().includes(q)
    );
  }, [modelSearchQuery, sortedModels]);

  const resolveValidModelId = useCallback(
    (preferredId: string): string => {
      if (sortedModels.length === 0) return preferredId || aiState.zrouterModel || '';
      const exact = sortedModels.find((m) => m.id === preferredId);
      if (exact && !isZrouterModelLocked(exact)) return exact.id;
      const activeGlobal = sortedModels.find((m) => m.id === aiState.zrouterModel);
      if (activeGlobal && !isZrouterModelLocked(activeGlobal)) return activeGlobal.id;
      const firstUnlocked = sortedModels.find((m) => !isZrouterModelLocked(m));
      return firstUnlocked ? firstUnlocked.id : preferredId || sortedModels[0].id;
    },
    [aiState.zrouterModel, sortedModels]
  );

  // Automatically fall back if selected model is empty or locked
  useEffect(() => {
    if (sortedModels.length === 0 && !aiState.zrouterModel) return;
    const validId = resolveValidModelId(settings.selectedModelId);
    if (validId && validId !== settings.selectedModelId) {
      setSettings((prev) => {
        const next = { ...prev, selectedModelId: validId };
        saveFeedSettings(next);
        return next;
      });
    }
  }, [aiState.zrouterModel, resolveValidModelId, settings.selectedModelId, sortedModels.length]);

  // Close model dropdown when clicking outside or pressing Escape
  useEffect(() => {
    if (!isModelDropdownOpen) {
      setModelSearchQuery('');
      return;
    }
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && modelDropdownRef.current && !modelDropdownRef.current.contains(target)) {
        setIsModelDropdownOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsModelDropdownOpen(false);
    };
    document.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [isModelDropdownOpen]);

  // Persist items & settings
  useEffect(() => {
    saveFeedItems(items);
  }, [items]);

  useEffect(() => {
    saveFeedSettings(settings);
  }, [settings]);

  // Auto-dismiss floating toast messages so nothing lingers in the feed
  useEffect(() => {
    if (!statusInfo) return;
    const t = window.setTimeout(() => setStatusInfo(null), 4000);
    return () => window.clearTimeout(t);
  }, [statusInfo]);

  useEffect(() => {
    if (!statusError) return;
    const t = window.setTimeout(() => setStatusError(null), 6000);
    return () => window.clearTimeout(t);
  }, [statusError]);

  const activeDraftModelObj: ZrouterModelMeta | null = useMemo(() => {
    const id = draftSettings.selectedModelId || aiState.zrouterModel;
    return sortedModels.find((m) => m.id === id) || sortedModels[0] || null;
  }, [aiState.zrouterModel, draftSettings.selectedModelId, sortedModels]);

  const handleGenerateNow = useCallback(
    async (overrideSettings?: FeedMappingSettings, trigger: 'manual' | 'scheduled' = 'manual') => {
      const rawCfg = overrideSettings || settings;
      const trimmedPrompt = (rawCfg.customPrompt || '').trim();
      setStatusError(null);
      setStatusInfo(null);
      if (!trimmedPrompt) {
        setStatusError('Tuliskan perintah terlebih dahulu di Pengaturan sebelum menjalankan AI.');
        if (trigger === 'manual') {
          const normalizedTfs = normalizeGranularities(rawCfg.granularities, rawCfg.granularity);
          setDraftSettings({
            ...rawCfg,
            granularity: normalizedTfs[0],
            granularities: normalizedTfs,
            selectedModelId: resolveValidModelId(rawCfg.selectedModelId),
            sessions: {
              asia: { ...rawCfg.sessions.asia },
              london: { ...rawCfg.sessions.london },
              newyork: { ...rawCfg.sessions.newyork },
            },
          });
          setIsSettingsOpen(true);
        }
        return;
      }
      if (!aiState.zrouterConnected) {
        setStatusError('Hubungkan API key zrouter.dev di Pengaturan AI terlebih dahulu.');
        return;
      }
      const isTradingPrompt = isTradingMappingPrompt(trimmedPrompt);
      const allGranularities = normalizeGranularities(rawCfg.granularities, rawCfg.granularity);
      const targetGranularities = isTradingPrompt ? allGranularities : [allGranularities[0]];
      const cfg: FeedMappingSettings = {
        ...rawCfg,
        customPrompt: trimmedPrompt,
        granularity: targetGranularities[0],
        granularities: allGranularities,
        selectedModelId: resolveValidModelId(rawCfg.selectedModelId),
      };
      setIsGenerating(true);
      setGeneratingProgress(targetGranularities.length > 1 ? `0/${targetGranularities.length}` : null);
      const createdLabels: string[] = [];
      let lastError: string | null = null;
      try {
        for (let i = 0; i < targetGranularities.length; i++) {
          const tf = targetGranularities[i];
          if (targetGranularities.length > 1) {
            setGeneratingProgress(`${i + 1}/${targetGranularities.length}`);
          }
          try {
            const item = await generateFeedMappingItem({
              settings: cfg,
              granularity: tf,
              trigger,
            });
            createdLabels.push(item.timeframeLabel);
            setItems((prev) => [item, ...prev].slice(0, 40));
          } catch (innerErr: any) {
            lastError = innerErr?.message || 'Gagal menjalankan perintah AI.';
          }
        }

        if (createdLabels.length > 0) {
          setSettings((prev) => ({
            ...prev,
            selectedModelId: cfg.selectedModelId,
            lastAutoRunAt: Date.now(),
          }));
          setStatusInfo(
            !isTradingPrompt
              ? 'Hasil AI baru berhasil ditambahkan.'
              : createdLabels.length === 1
                ? `Mapping baru ${cfg.symbolCode} (${createdLabels[0]}) berhasil ditambahkan.`
                : `${createdLabels.length} mapping baru ${cfg.symbolCode} (${createdLabels.join(', ')}) berhasil ditambahkan.`
          );
          if (lastError) {
            setStatusError(`Sebagian timeframe gagal: ${lastError}`);
          }
        } else if (lastError) {
          setStatusError(lastError);
        }
      } finally {
        setIsGenerating(false);
        setGeneratingProgress(null);
      }
    },
    [aiState.zrouterConnected, resolveValidModelId, settings]
  );

  const handleRefreshItem = useCallback(
    async (target: FeedMappingItem) => {
      setStatusError(null);
      if (!aiState.zrouterConnected) {
        setStatusError('Hubungkan API key zrouter.dev di Pengaturan AI untuk memperbarui.');
        return;
      }
      setRefreshingId(target.id);
      try {
        const updated = await generateFeedMappingItem({
          settings,
          trigger: 'manual',
          existingItem: target,
        });
        setItems((prev) => prev.map((it) => (it.id === target.id ? updated : it)));
        setSelectedItem((prev) => (prev?.id === target.id ? updated : prev));
        const mode = resolveFeedItemMode(updated);
        setStatusInfo(
          mode === 'mapping'
            ? `Analisa ${updated.symbolCode} diperbarui (revisi ke-${updated.updateCount}).`
            : `Hasil AI diperbarui (revisi ke-${updated.updateCount}).`
        );
      } catch (err: any) {
        setStatusError(err?.message || 'Gagal memperbarui hasil AI.');
      } finally {
        setRefreshingId(null);
      }
    },
    [aiState.zrouterConnected, settings]
  );

  const handleCopyText = useCallback(async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1800);
    } catch {
      setStatusError('Gagal menyalin teks.');
    }
  }, []);

  // Real session, fixed-interval, & AI market-driven scheduler (checks every 30s while tab is active)
  useEffect(() => {
    if (!isActive) return;
    const tick = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (autoRunningRef.current || isGenerating || !aiState.zrouterConnected) return;

      if (settings.interval === 'ai_auto') {
        if (
          aiCheckingRef.current ||
          !settings.autoUpdateEnabled ||
          !(settings.customPrompt || '').trim() ||
          !isWithinEnabledFeedSession(settings, now)
        ) {
          return;
        }
        const targetCode = (settings.symbolCode || 'XAUUSD').toUpperCase();
        const latestForPair =
          itemsRef.current.find((it) => it.symbolCode.toUpperCase() === targetCode) || null;
        aiCheckingRef.current = true;
        void evaluateAiAutoMarketTrigger({
          settings,
          latestItem: latestForPair,
          nowMs: now,
        })
          .then((evalRes) => {
            if (!evalRes.checked) return;
            const updatedMeta = {
              lastAiCheckAt: now,
              lastAiDecisionReason: evalRes.reason,
            };
            setSettings((prev) => {
              const next = { ...prev, ...updatedMeta };
              saveFeedSettings(next);
              return next;
            });
            setDraftSettings((prev) =>
              prev.interval === 'ai_auto' ? { ...prev, ...updatedMeta } : prev
            );
            if (evalRes.shouldPublish && !autoRunningRef.current) {
              autoRunningRef.current = true;
              setStatusInfo(`Otomatis AI: ${evalRes.reason}`);
              void handleGenerateNow({ ...settings, ...updatedMeta }, 'scheduled').finally(() => {
                autoRunningRef.current = false;
              });
            }
          })
          .finally(() => {
            aiCheckingRef.current = false;
          });
        return;
      }

      if (isScheduleDue(settings, now)) {
        autoRunningRef.current = true;
        void handleGenerateNow(settings, 'scheduled').finally(() => {
          autoRunningRef.current = false;
        });
      }
    }, 30_000);
    return () => window.clearInterval(tick);
  }, [aiState.zrouterConnected, handleGenerateNow, isActive, isGenerating, settings]);

  const handleOpenSettings = () => {
    const normalizedTfs = normalizeGranularities(settings.granularities, settings.granularity);
    setDraftSettings({
      ...settings,
      granularity: normalizedTfs[0],
      granularities: normalizedTfs,
      selectedModelId: resolveValidModelId(settings.selectedModelId),
      sessions: {
        asia: { ...settings.sessions.asia },
        london: { ...settings.sessions.london },
        newyork: { ...settings.sessions.newyork },
      },
    });
    setIsPairPickerOpen(false);
    setIsModelDropdownOpen(false);
    setModelSearchQuery('');
    setIsSettingsOpen(true);
  };

  const handleToggleDraftTimeframe = (tfValue: number) => {
    setDraftSettings((prev) => {
      const current = normalizeGranularities(prev.granularities, prev.granularity);
      const exists = current.includes(tfValue);
      let next: number[];
      if (exists) {
        if (current.length <= 1) return prev; // Keep at least 1 timeframe selected
        next = current.filter((v) => v !== tfValue);
      } else {
        next = [...current, tfValue].sort((a, b) => a - b);
      }
      return {
        ...prev,
        granularity: next[0],
        granularities: next,
      };
    });
  };

  const handleAiGeneratePrompt = async () => {
    setStatusError(null);
    if (!aiState.zrouterConnected) {
      setStatusError('Hubungkan akun zrouter.dev di Pengaturan AI agar AI dapat membuat perintah otomatis.');
      return;
    }
    setIsGeneratingPrompt(true);
    try {
      const primaryTf = normalizeGranularities(
        draftSettings.granularities,
        draftSettings.granularity
      )[0];
      const generated = await generateAiMappingPrompt(
        draftSettings.symbolCode,
        primaryTf,
        promptSeedInput.trim(),
        draftSettings.selectedModelId || undefined
      );
      if (generated) {
        setDraftSettings((prev) => ({ ...prev, customPrompt: generated }));
      }
    } catch (err: any) {
      setStatusError(err?.message || 'Gagal membuat perintah dengan AI.');
    } finally {
      setIsGeneratingPrompt(false);
    }
  };

  const handleSaveSettings = (runNow: boolean) => {
    const cleanPair = (draftSettings.symbolCode || activeSymbolCode || 'XAUUSD')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    const normalizedTfs = normalizeGranularities(
      draftSettings.granularities,
      draftSettings.granularity
    );
    const unit: FeedCustomIntervalUnit =
      draftSettings.customIntervalUnit === 'hours' ? 'hours' : 'minutes';
    const safeVal = clampCustomIntervalValue(draftSettings.customIntervalValue, unit);
    const next: FeedMappingSettings = {
      ...draftSettings,
      selectedModelId: resolveValidModelId(draftSettings.selectedModelId),
      symbolCode: cleanPair || 'XAUUSD',
      granularity: normalizedTfs[0],
      granularities: normalizedTfs,
      customIntervalUnit: unit,
      customIntervalValue: safeVal,
      // Auto-enable scheduler when user picks a timed/session interval
      autoUpdateEnabled:
        draftSettings.interval === 'manual' ? false : draftSettings.autoUpdateEnabled,
    };
    setSettings(next);
    saveFeedSettings(next);
    setIsModelDropdownOpen(false);
    setIsPairPickerOpen(false);
    setIsSettingsOpen(false);
    setStatusInfo(
      `Pengaturan disimpan · ${next.symbolCode} (${formatTimeframesSummary(normalizedTfs)}) · ${formatScheduleIntervalLabel(next)}`
    );
    if (runNow) {
      void handleGenerateNow(next, 'manual');
    }
  };

  const handleToggleBoost = (id: string) => {
    setItems((prev) =>
      prev.map((it) =>
        it.id === id
          ? {
              ...it,
              boostedByMe: !it.boostedByMe,
              boostCount: Math.max(0, (it.boostCount || 0) + (it.boostedByMe ? -1 : 1)),
            }
          : it
      )
    );
  };

  const handleDeleteItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
    setSelectedItem((prev) => (prev?.id === id ? null : prev));
  };

  const activeSession = getActiveSessionLabel(settings.sessions, new Date(nowTick));
  const currentPromptIsTrading = isTradingMappingPrompt(settings.customPrompt);

  return (
    <div
      id="feed_mapping_ai_view"
      translate="no"
      className="w-full h-full flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] overflow-hidden font-['Plus_Jakarta_Sans',sans-serif] notranslate relative"
    >
      {/* Floating Split-Capsule Header — fully transparent matching other MasterFX menus */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-4xl lg:max-w-6xl mx-auto w-full flex items-center justify-between gap-2">
          {/* Left Floating Capsule */}
          <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 shrink-0">
            <div className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
              <Compass className="w-4 h-4" />
            </div>
            <div className="text-left whitespace-nowrap">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5">
                FEED AI
              </span>
              <h1 className="text-[13px] sm:text-sm font-black tracking-tight text-[#131722] dark:text-[#e5e5e5] uppercase leading-tight">
                {activeSession.label}
              </h1>
            </div>
          </div>

          {/* Right Floating Split Capsules */}
          <div className="pointer-events-auto flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="btn_feed_open_settings"
              onClick={handleOpenSettings}
              className="relative h-[50px] w-[50px] rounded-full fintech-capsule hover:border-[#ea580c]/50 flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] cursor-pointer active:scale-95 transition-all"
              title="Pengaturan Model, Perintah & Jadwal Sesi"
              aria-label="Pengaturan Model, Perintah & Jadwal Sesi"
            >
              <SlidersHorizontal className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
            </button>
            <button
              type="button"
              id="btn_feed_generate_now"
              disabled={isGenerating}
              onClick={() => void handleGenerateNow(settings, 'manual')}
              className="relative h-[50px] px-4 rounded-full bg-[#ea580c] hover:bg-[#c2410c] border border-[#ea580c] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-colors whitespace-nowrap disabled:opacity-60"
            >
              {isGenerating ? (
                <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
              ) : (
                <Plus className="w-4 h-4 shrink-0" />
              )}
              <span>
                {isGenerating
                  ? generatingProgress
                    ? `Proses ${generatingProgress}`
                    : currentPromptIsTrading
                      ? 'Memetakan...'
                      : 'Memproses...'
                  : currentPromptIsTrading
                    ? 'Mapping'
                    : 'Jalankan'}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Scrollable Feed Body — glides cleanly beneath transparent floating capsules */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-6 pt-[calc(max(10px,env(safe-area-inset-top,10px))+64px)] pb-28">
        <div className="max-w-4xl lg:max-w-6xl mx-auto w-full space-y-4">
          {/* Empty State */}
          {items.length === 0 && !isGenerating && (
            <div className="fintech-card rounded-2xl p-6 sm:p-8 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-[#fff7ed] dark:bg-[#ea580c]/15 border border-[#fed7aa] dark:border-[#ea580c]/30 text-[#ea580c] dark:text-[#fb923c] mx-auto flex items-center justify-center">
                <Compass className="w-6 h-6" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h2 className="text-base font-extrabold text-[#131722] dark:text-[#e5e5e5]">
                  Belum ada Feed AI
                </h2>
                <p className="text-xs text-[#737373] dark:text-[#8a8a8a] leading-relaxed">
                  Tulis perintah bebas untuk AI — mulai dari analisa market, ilustrasi di chart, hingga pertanyaan umum — dan atur jadwalnya.
                </p>
              </div>
              {!aiState.zrouterConnected && (
                <div className="max-w-md mx-auto rounded-xl px-3.5 py-2.5 bg-[#fff7ed] dark:bg-[#ea580c]/10 border border-[#fed7aa] dark:border-[#ea580c]/25 flex items-center justify-between gap-2 text-[11px] text-[#7c3710] dark:text-[#fdba74] text-left">
                  <span>Hubungkan akun zrouter.dev di Pengaturan AI terlebih dahulu.</span>
                  <button
                    type="button"
                    onClick={onOpenAiSettings}
                    className="font-bold underline whitespace-nowrap cursor-pointer shrink-0"
                  >
                    Pengaturan AI
                  </button>
                </div>
              )}
              <div className="grid grid-cols-2 gap-2.5 pt-1 max-w-xs mx-auto">
                <button
                  type="button"
                  onClick={handleOpenSettings}
                  className="h-10 px-4 rounded-full fintech-pill-inactive text-xs font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer active:scale-95 transition-colors whitespace-nowrap"
                >
                  Pengaturan
                </button>
                <button
                  type="button"
                  onClick={() => void handleGenerateNow(settings, 'manual')}
                  className="h-10 px-4 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-bold cursor-pointer active:scale-95 transition-colors whitespace-nowrap"
                >
                  {currentPromptIsTrading ? 'Buat Mapping' : 'Jalankan AI'}
                </button>
              </div>
            </div>
          )}

          {/* Generating Shimmer Card */}
          {isGenerating && (
            <div className="fintech-card rounded-2xl p-4 space-y-2.5">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-full bg-[#fff7ed] dark:bg-[#ea580c]/15 border border-[#fed7aa] dark:border-[#ea580c]/30 flex items-center justify-center shrink-0">
                  <RefreshCw className="w-4 h-4 animate-spin text-[#ea580c] dark:text-[#fb923c]" />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="text-xs font-bold text-[#131722] dark:text-[#e5e5e5] leading-snug">
                    {currentPromptIsTrading
                      ? `Menganalisa ${settings.symbolCode} (${formatTimeframesSummary(normalizeGranularities(settings.granularities, settings.granularity))})`
                      : 'Menjalankan perintah AI...'}
                  </div>
                  <div className="text-[11px] text-[#737373] dark:text-[#8a8a8a] leading-snug">
                    {generatingProgress ? `Progress ${generatingProgress} · ` : ''}
                    {currentPromptIsTrading
                      ? 'Menyusun struktur dan gambar mapping terbaru...'
                      : settings.customPrompt.trim().slice(0, 90)}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Feed Cards Grid (1-col mobile, 2-col desktop, matching screenshot style) */}
          {items.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
              {items.map((item) => {
                const isCardRefreshing = refreshingId === item.id;
                const mode = resolveFeedItemMode(item);
                const isMapping = mode === 'mapping';
                const isDrawing = mode === 'drawing';
                const isGeneral = mode === 'general';
                const BiasIcon =
                  item.bias === 'bullish'
                    ? ArrowUpRight
                    : item.bias === 'bearish'
                      ? ArrowDownRight
                      : Minus;
                const isCopied = copiedId === item.id;

                return (
                  <article
                    key={item.id}
                    className="fintech-card rounded-2xl p-4 sm:p-5 flex flex-col gap-3 transition-colors"
                  >
                    {/* Card Header: Model Avatar + Name + Adaptive Badge */}
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-[#f5f5f5] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363c4e] flex items-center justify-center shrink-0">
                          <AiBrandIcon brand={item.modelId || item.modelName} className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-[13.5px] font-bold text-[#131722] dark:text-[#e5e5e5] leading-tight">
                            {item.modelName}
                          </div>
                          <div className="text-[11px] font-mono-num text-[#737373] dark:text-[#8a8a8a] leading-snug mt-0.5">
                            {formatFullDateTimeWib(item.updatedAt)}
                          </div>
                        </div>
                      </div>
                      {isMapping ? (
                        <span
                          className={`px-2 py-1 rounded-md border text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0 whitespace-nowrap ${
                            item.bias === 'bullish'
                              ? 'bg-[#089981]/10 border-[#089981]/25 text-[#089981]'
                              : item.bias === 'bearish'
                                ? 'bg-[#f23645]/10 border-[#f23645]/25 text-[#f23645]'
                                : 'bg-[#f5f5f5] dark:bg-[#2a2e39] border-[#e5e5e5] dark:border-[#363c4e] text-[#737373] dark:text-[#8a8a8a]'
                          }`}
                        >
                          <BiasIcon className="w-3.5 h-3.5" />
                          <span>{item.bias === 'bullish' ? 'Bullish' : item.bias === 'bearish' ? 'Bearish' : 'Netral'}</span>
                        </span>
                      ) : isDrawing ? (
                        <span className="px-2 py-1 rounded-md border text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0 whitespace-nowrap bg-[#fff7ed] dark:bg-[#ea580c]/15 border-[#fed7aa] dark:border-[#ea580c]/30 text-[#ea580c] dark:text-[#fb923c]">
                          <Palette className="w-3.5 h-3.5" />
                          <span>Ilustrasi</span>
                        </span>
                      ) : (
                        <span className="px-2 py-1 rounded-md border text-[10.5px] font-bold inline-flex items-center gap-1 shrink-0 whitespace-nowrap bg-[#f5f5f5] dark:bg-[#2a2e39] border-[#e5e5e5] dark:border-[#363c4e] text-[#525252] dark:text-[#d1d5db]">
                          <FileText className="w-3.5 h-3.5" />
                          <span>Respon AI</span>
                        </span>
                      )}
                    </div>

                    {/* Symmetric Adaptive Metadata Strip */}
                    {isMapping ? (
                      <div className="grid grid-cols-3 divide-x divide-[#e5e5e5] dark:divide-[#2a2e39] rounded-xl bg-[#f8f8f8] dark:bg-[#1a1f2c] border border-[#e5e5e5] dark:border-[#2a2e39] text-center">
                        <div className="px-2 py-1.5 min-w-0">
                          <span className="block text-[9px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                            Timeframe
                          </span>
                          <span className="block text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                            {formatShortTfCode(item.granularity)} · {item.timeframeLabel}
                          </span>
                        </div>
                        <div className="px-2 py-1.5 min-w-0">
                          <span className="block text-[9px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                            Sesi
                          </span>
                          <span className="block text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                            {item.sessionLabel.replace(/^Sesi\s+/i, '')}
                          </span>
                        </div>
                        <div className="px-2 py-1.5 min-w-0">
                          <span className="block text-[9px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                            Pembaruan
                          </span>
                          <span className="block text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                            {item.updateCount || 1}x Revisi
                          </span>
                        </div>
                      </div>
                    ) : isDrawing ? (
                      <div className="grid grid-cols-3 divide-x divide-[#e5e5e5] dark:divide-[#2a2e39] rounded-xl bg-[#f8f8f8] dark:bg-[#1a1f2c] border border-[#e5e5e5] dark:border-[#2a2e39] text-center">
                        <div className="px-2 py-1.5 min-w-0">
                          <span className="block text-[9px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                            Jenis
                          </span>
                          <span className="block text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                            Ilustrasi
                          </span>
                        </div>
                        <div className="px-2 py-1.5 min-w-0">
                          <span className="block text-[9px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                            Kanvas
                          </span>
                          <span className="block text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                            {item.symbolCode} {formatShortTfCode(item.granularity)}
                          </span>
                        </div>
                        <div className="px-2 py-1.5 min-w-0">
                          <span className="block text-[9px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                            Pembaruan
                          </span>
                          <span className="block text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                            {item.updateCount || 1}x
                          </span>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 divide-x divide-[#e5e5e5] dark:divide-[#2a2e39] rounded-xl bg-[#f8f8f8] dark:bg-[#1a1f2c] border border-[#e5e5e5] dark:border-[#2a2e39] text-center">
                        <div className="px-2 py-1.5 min-w-0">
                          <span className="block text-[9px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                            Jenis
                          </span>
                          <span className="block text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                            Teks AI
                          </span>
                        </div>
                        <div className="px-2 py-1.5 min-w-0">
                          <span className="block text-[9px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                            Model
                          </span>
                          <span className="block text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5 truncate">
                            {item.modelName}
                          </span>
                        </div>
                        <div className="px-2 py-1.5 min-w-0">
                          <span className="block text-[9px] font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                            Pembaruan
                          </span>
                          <span className="block text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                            {item.updateCount || 1}x
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Chart preview only for mapping & drawing modes */}
                    {!isGeneral && (
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedItem(item)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedItem(item);
                          }
                        }}
                        className="cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] rounded-xl"
                      >
                        <FeedMappingLiveChart
                          symbolCode={item.symbolCode}
                          decimals={item.decimals}
                          granularity={item.granularity}
                          bias={item.bias}
                          showBiasBadge={isMapping}
                          rawCommands={item.rawCommands}
                          setup={isMapping ? item.setup : null}
                          keyLevels={isMapping ? item.keyLevels : []}
                          height={224}
                          interactive={false}
                          isDarkTheme={isDarkTheme}
                        />
                      </div>
                    )}

                    {/* Card Title & Mode-Aware Body */}
                    <button
                      type="button"
                      onClick={() => setSelectedItem(item)}
                      className="w-full min-w-0 text-left space-y-2 cursor-pointer group"
                    >
                      <h2 className="text-[15px] sm:text-base font-extrabold leading-snug text-[#131722] dark:text-[#e5e5e5] group-hover:text-[#ea580c] transition-colors">
                        {item.title}
                      </h2>
                      {isMapping && item.setup && (
                        <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#1a1f2c] border border-[#e5e5e5] dark:border-[#2a2e39] px-3 py-2 space-y-1 text-[11px] font-mono-num">
                          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
                            <span className={item.setup.side === 'BUY' ? 'font-bold text-[#089981]' : 'font-bold text-[#f23645]'}>
                              {item.setup.orderType.replace('_', ' ')}
                            </span>
                            <span className="text-[#525252] dark:text-[#d1d5db]">
                              Entry <strong className="text-[#ea580c] dark:text-[#fb923c]">{formatPrice(item.setup.entryPrice, item.decimals)}</strong>
                              {item.setup.stopLoss ? (
                                <> · SL <strong className="text-[#f23645]">{formatPrice(item.setup.stopLoss, item.decimals)}</strong></>
                              ) : null}
                            </span>
                          </div>
                          {Array.isArray(item.setup.takeProfits) && item.setup.takeProfits.length > 0 ? (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-1 border-t border-[#e5e5e5] dark:border-[#2a2e39] text-[#525252] dark:text-[#d1d5db]">
                              {item.setup.takeProfits.map((tp, idx) => (
                                <span key={`${tp.price}_${idx}`}>
                                  TP{idx + 1} <strong className="text-[#089981]">{formatPrice(tp.price, item.decimals)}</strong>
                                  {tp.riskReward ? <span className="text-[#737373] dark:text-[#8a8a8a]"> ({tp.riskReward})</span> : null}
                                </span>
                              ))}
                            </div>
                          ) : item.setup.takeProfit ? (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-1 border-t border-[#e5e5e5] dark:border-[#2a2e39] text-[#525252] dark:text-[#d1d5db]">
                              <span>
                                TP1 <strong className="text-[#089981]">{formatPrice(item.setup.takeProfit, item.decimals)}</strong>
                                {item.setup.riskReward ? <span className="text-[#737373] dark:text-[#8a8a8a]"> ({item.setup.riskReward})</span> : null}
                              </span>
                            </div>
                          ) : null}
                        </div>
                      )}
                      {isDrawing && item.summary && (
                        <p className="text-xs leading-relaxed text-[#525252] dark:text-[#9ca3af] line-clamp-2">
                          {item.summary}
                        </p>
                      )}
                      {isGeneral && (
                        <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#1a1f2c] border border-[#e5e5e5] dark:border-[#2a2e39] p-3.5 text-xs sm:text-[13px] leading-relaxed text-[#374151] dark:text-[#d1d5db] whitespace-pre-line line-clamp-6">
                          {item.fullAnalysis.replace(/\*\*/g, '').trim()}
                        </div>
                      )}
                    </button>

                    {/* Adaptive Action Bar — balanced rounded-full matching MasterFX controls */}
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39] mt-auto min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => handleToggleBoost(item.id)}
                          className={`h-9 px-3 rounded-full border text-xs font-bold font-mono-num inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-colors shrink-0 ${
                            item.boostedByMe
                              ? 'bg-[#fff7ed] dark:bg-[#ea580c]/15 border-[#ea580c]/50 text-[#ea580c] dark:text-[#fb923c]'
                              : 'bg-[#ffffff] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2e3446] text-[#131722] dark:text-[#e5e5e5]'
                          }`}
                          aria-label="Sukai hasil AI"
                        >
                          <Rocket className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.boostCount || 0}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedItem(item)}
                          className="h-9 w-9 min-[420px]:w-auto min-[420px]:px-3 rounded-full bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2e3446] text-xs font-bold text-[#131722] dark:text-[#e5e5e5] inline-flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-colors shrink-0"
                          title={isMapping ? 'Analisa Lengkap' : isDrawing ? 'Detail Ilustrasi' : 'Baca Lengkap'}
                          aria-label={isMapping ? 'Buka analisa lengkap' : isDrawing ? 'Buka detail ilustrasi' : 'Baca respon lengkap'}
                        >
                          <MessageSquareText className="w-3.5 h-3.5 shrink-0" />
                          <span className="hidden min-[420px]:inline">
                            {isMapping ? 'Analisa' : isDrawing ? 'Detail' : 'Baca'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={isCardRefreshing}
                          onClick={() => void handleRefreshItem(item)}
                          className="h-9 w-9 rounded-full bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2e3446] text-[#525252] dark:text-[#9ca3af] inline-flex items-center justify-center cursor-pointer active:scale-95 transition-colors disabled:opacity-50 shrink-0"
                          title="Perbarui"
                          aria-label="Perbarui"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${isCardRefreshing ? 'animate-spin text-[#ea580c]' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item.id)}
                          className="h-9 w-9 rounded-full bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2e3446] text-[#737373] hover:text-[#f23645] inline-flex items-center justify-center cursor-pointer active:scale-95 transition-colors shrink-0"
                          title="Hapus"
                          aria-label="Hapus"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {isGeneral ? (
                        <button
                          type="button"
                          onClick={() => void handleCopyText(item.id, item.fullAnalysis)}
                          className="h-9 px-3.5 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-colors whitespace-nowrap shrink-0"
                        >
                          {isCopied ? (
                            <Check className="w-3.5 h-3.5 shrink-0" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 shrink-0" />
                          )}
                          <span>{isCopied ? 'Tersalin' : 'Salin'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          id={`btn_add_chart_${item.id}`}
                          onClick={() => onAddToChart(item)}
                          className="h-9 px-3.5 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-colors whitespace-nowrap shrink-0"
                        >
                          <LineChart className="w-3.5 h-3.5 shrink-0" />
                          <span>{isMapping ? 'Add Chart' : 'Pasang'}</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Floating Auto-Dismiss Toast (never scrolls behind header capsules) */}
      <AnimatePresence>
        {(statusError || statusInfo) && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={{ duration: 0.16 }}
            className="pointer-events-none fixed bottom-[86px] sm:bottom-6 inset-x-3 z-40 flex justify-center"
          >
            <div
              className={`pointer-events-auto max-w-md w-full rounded-xl px-3.5 py-2.5 border shadow-lg flex items-center gap-2 text-xs font-semibold ${
                statusError
                  ? 'bg-[#fef2f2] dark:bg-[#2a1719] border-[#f23645]/35 text-[#b91c1c] dark:text-[#fca5a5]'
                  : 'bg-[#ecfdf5] dark:bg-[#132620] border-[#089981]/35 text-[#047857] dark:text-[#6ee7b7]'
              }`}
            >
              <span className="flex-1 min-w-0 leading-snug">{statusError || statusInfo}</span>
              {statusError && !aiState.zrouterConnected && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusError(null);
                    onOpenAiSettings();
                  }}
                  className="text-[11px] font-bold underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Pengaturan AI
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setStatusError(null);
                  setStatusInfo(null);
                }}
                aria-label="Tutup notifikasi"
                className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom Sheet: Prompt, Model, Pair & Session Schedule Settings */}
      <AnimatePresence>
        {isSettingsOpen && (
          <div
            className="fixed inset-0 z-[130] flex items-end justify-center font-['Plus_Jakarta_Sans',sans-serif]"
            role="dialog"
            aria-modal="true"
            aria-label="Pengaturan Feed Mapping AI"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setIsSettingsOpen(false)}
              className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
            />

            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 320, mass: 0.9 }}
              className="relative z-10 w-full max-w-2xl max-h-[88vh] flex flex-col rounded-t-3xl fintech-sheet border-t border-x border-[#e5e7eb] dark:border-[#2a2e39] shadow-2xl overflow-hidden"
            >
              {/* Floating Split-Capsule Header — fully transparent matching other MasterFX sheets */}
              <header className="pointer-events-none absolute top-0 inset-x-0 z-20 px-3 sm:px-4 pt-2 fintech-floating-header select-none">
                <div className="flex justify-center pb-2">
                  <div className="w-10 h-1 rounded-full bg-[#131722]/20 dark:bg-white/25" />
                </div>
                <div className="flex items-center justify-between gap-2">
                  {/* Left Capsule */}
                  <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
                    <div className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
                      <SlidersHorizontal className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 text-left">
                      <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate tabular-nums">
                        FEED MAPPING AI · {symbolOptions.length} PAIR
                      </span>
                      <h2 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
                        PERINTAH &amp; JADWAL
                      </h2>
                    </div>
                  </div>

                  {/* Right Floating Close Button */}
                  <button
                    type="button"
                    aria-label="Tutup pengaturan"
                    onClick={() => setIsSettingsOpen(false)}
                    className="pointer-events-auto relative w-[50px] h-[50px] flex items-center justify-center fintech-capsule hover:bg-[#ea580c] dark:hover:bg-[#ea580c] text-[#131722] dark:text-[#e5e5e5] hover:text-[#ffffff] dark:hover:text-[#ffffff] hover:border-[#ea580c] dark:hover:border-[#ea580c] rounded-full transition-colors cursor-pointer active:scale-95 shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </header>

              {/* Scrollable Sheet Body — glides beneath transparent floating header & footer */}
              <div className="flex-1 overflow-y-auto px-4 pt-[86px] pb-[88px] space-y-4">
                {/* Connection notice if disconnected */}
                {!aiState.zrouterConnected && (
                  <div className="rounded-xl px-3 py-2.5 bg-[#fff7ed] dark:bg-[#2a2018] border border-[#ea580c]/25 flex items-center justify-between gap-2 text-[11px] text-[#7c3710] dark:text-[#fdba74]">
                    <span>Akun zrouter.dev belum terhubung.</span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsSettingsOpen(false);
                        onOpenAiSettings();
                      }}
                      className="font-bold underline whitespace-nowrap cursor-pointer shrink-0"
                    >
                      Pengaturan AI
                    </button>
                  </div>
                )}

                {/* Model AI Picker — Solid Opaque Dropdown matching AI Assistant (icons, status dot, plan balance & lock state) */}
                <div className="space-y-1.5" ref={modelDropdownRef}>
                  <label className="text-xs font-bold text-[#131722] dark:text-[#e5e5e5]">
                    Model AI
                  </label>
                  <div className="relative">
                    <button
                      type="button"
                      id="btn_feed_model_picker"
                      aria-haspopup="listbox"
                      aria-expanded={isModelDropdownOpen}
                      onClick={() => setIsModelDropdownOpen((open) => !open)}
                      className={`w-full min-h-[48px] px-3 py-2 rounded-xl bg-[#f8f9fb] dark:bg-[#1a1f2c] border flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer ${
                        isModelDropdownOpen
                          ? 'border-[#ea580c] ring-2 ring-[#ea580c]/15 bg-[#ffffff] dark:bg-[#1a1f2c]'
                          : 'border-[#e5e7eb] dark:border-[#2e3446] hover:border-[#ea580c]/60'
                      }`}
                    >
                      {activeDraftModelObj ? (() => {
                        const locked = isZrouterModelLocked(activeDraftModelObj);
                        return (
                          <div className="flex items-center gap-2.5 min-w-0 flex-1">
                            <div className={`relative shrink-0 w-7 h-7 rounded-lg bg-[#ffffff] dark:bg-[#131722] border border-[#e5e7eb] dark:border-[#2e3446] flex items-center justify-center ${locked ? 'grayscale opacity-75' : ''}`}>
                              <AiBrandIcon
                                brand={activeDraftModelObj.vendor || activeDraftModelObj.name || activeDraftModelObj.id}
                                className="w-4 h-4"
                              />
                              <span
                                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-[#f8f9fb] dark:ring-[#1a1f2c] ${
                                  locked
                                    ? 'bg-[#a3a3a3] dark:bg-[#525252]'
                                    : aiState.zrouterConnected
                                      ? 'bg-[#059669]'
                                      : 'bg-[#a3a3a3] dark:bg-[#525252]'
                                }`}
                              />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-[13px] font-bold text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
                                {activeDraftModelObj.name || activeDraftModelObj.id}
                              </div>
                              <div className="text-[11px] font-mono-num text-[#737373] dark:text-[#9ca3af] leading-tight truncate mt-0.5">
                                {locked
                                  ? 'Terkunci · Di luar plan'
                                  : activeDraftModelObj.hasTokenPlan && typeof activeDraftModelObj.remainingTokens === 'number'
                                    ? `Plan: ${formatZrouterTokens(activeDraftModelObj.remainingTokens)}`
                                    : activeDraftModelObj.free
                                      ? 'Gratis'
                                      : activeDraftModelObj.vendor}
                              </div>
                            </div>
                          </div>
                        );
                      })() : (
                        <span className="text-xs font-semibold text-[#737373] dark:text-[#9ca3af] truncate">
                          Belum ada model · Login zrouter.dev
                        </span>
                      )}
                      <ChevronDown
                        className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
                          isModelDropdownOpen
                            ? 'rotate-180 text-[#ea580c] dark:text-[#fb923c]'
                            : 'text-[#737373] dark:text-[#9ca3af]'
                        }`}
                      />
                    </button>

                    <AnimatePresence>
                      {isModelDropdownOpen && (
                        <motion.div
                          role="listbox"
                          aria-label="Pilih model zrouter.dev"
                          initial={{ opacity: 0, y: -4, scale: 0.99 }}
                          animate={{ opacity: 1, y: 0, scale: 1 }}
                          exit={{ opacity: 0, y: -4, scale: 0.99 }}
                          transition={{ duration: 0.14 }}
                          className="absolute top-[calc(100%+6px)] inset-x-0 z-40 rounded-2xl bg-[#ffffff] dark:bg-[#181c26] border border-[#e5e7eb] dark:border-[#323646] shadow-[0_14px_38px_-10px_rgba(0,0,0,0.22)] dark:shadow-[0_16px_42px_-10px_rgba(0,0,0,0.65)] overflow-hidden"
                        >
                          {/* Dropdown Header */}
                          <div className="px-3 pt-2.5 pb-2 border-b border-[#f0f1f4] dark:border-[#262b38] bg-[#ffffff] dark:bg-[#181c26] space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#9ca3af]">
                                Model zrouter.dev
                              </span>
                              <span className="text-[10px] font-mono-num text-[#9ca3af] dark:text-[#6b7280]">
                                {sortedModels.filter((m) => !isZrouterModelLocked(m)).length} aktif · {sortedModels.length} total
                              </span>
                            </div>

                            {sortedModels.length > 5 && (
                              <div className="h-9 px-2.5 rounded-xl bg-[#f4f5f7] dark:bg-[#11151e] border border-[#e5e7eb] dark:border-[#2e3446] focus-within:border-[#ea580c] flex items-center gap-2">
                                <Search className="w-3.5 h-3.5 text-[#737373] dark:text-[#8a8a8a] shrink-0" />
                                <input
                                  type="text"
                                  value={modelSearchQuery}
                                  onChange={(e) => setModelSearchQuery(e.target.value)}
                                  placeholder="Cari model AI..."
                                  aria-label="Cari model AI"
                                  className="w-full min-w-0 bg-transparent text-xs text-[#131722] dark:text-[#e5e5e5] placeholder-[#737373] dark:placeholder-[#6b7280] focus:outline-none"
                                />
                                {modelSearchQuery && (
                                  <button
                                    type="button"
                                    onClick={() => setModelSearchQuery('')}
                                    aria-label="Hapus pencarian"
                                    className="text-[#737373] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer shrink-0"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {/* Solid Opaque Model List */}
                          <div className="max-h-[268px] overflow-y-auto overscroll-contain p-1.5 space-y-0.5 bg-[#ffffff] dark:bg-[#181c26]">
                            {filteredModels.length === 0 ? (
                              <div className="px-3 py-5 text-center text-xs text-[#737373] dark:text-[#8a8a8a]">
                                {sortedModels.length === 0
                                  ? 'Belum ada model. Hubungkan akun zrouter.dev di Pengaturan AI.'
                                  : 'Tidak ada model yang cocok.'}
                              </div>
                            ) : (
                              filteredModels.map((model) => {
                                const isLocked = isZrouterModelLocked(model);
                                const isSelected =
                                  !isLocked &&
                                  (draftSettings.selectedModelId || aiState.zrouterModel) === model.id;
                                return (
                                  <button
                                    key={model.id}
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    aria-disabled={isLocked}
                                    disabled={isLocked}
                                    onClick={() => {
                                      if (isLocked) return;
                                      setDraftSettings((prev) => ({
                                        ...prev,
                                        selectedModelId: model.id,
                                      }));
                                      setIsModelDropdownOpen(false);
                                    }}
                                    className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2.5 rounded-xl text-left transition-colors ${
                                      isLocked
                                        ? 'opacity-55 cursor-not-allowed text-[#737373] dark:text-[#8a8a8a] bg-transparent'
                                        : isSelected
                                          ? 'bg-[#fff7ed] dark:bg-[#2a2018] text-[#ea580c] dark:text-[#fb923c] cursor-pointer'
                                          : 'hover:bg-[#f4f5f7] dark:hover:bg-[#222836] text-[#131722] dark:text-[#e5e5e5] cursor-pointer'
                                    }`}
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                      <div
                                        className={`relative shrink-0 w-7 h-7 rounded-lg flex items-center justify-center border ${
                                          isLocked
                                            ? 'bg-[#f4f5f7] dark:bg-[#1f2430] border-[#e5e7eb] dark:border-[#2e3446] grayscale'
                                            : isSelected
                                              ? 'bg-[#ffffff] dark:bg-[#1a1614] border-[#ea580c]/30'
                                              : 'bg-[#f4f5f7] dark:bg-[#232938] border-[#e5e7eb] dark:border-[#2e3446]'
                                        }`}
                                      >
                                        <AiBrandIcon
                                          brand={model.vendor || model.name || model.id}
                                          className="w-4 h-4"
                                        />
                                        <span
                                          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ${
                                            isSelected
                                              ? 'ring-[#fff7ed] dark:ring-[#2a2018]'
                                              : 'ring-[#ffffff] dark:ring-[#181c26]'
                                          } ${
                                            isLocked
                                              ? 'bg-[#a3a3a3] dark:bg-[#525252]'
                                              : aiState.zrouterConnected
                                                ? 'bg-[#059669]'
                                                : 'bg-[#a3a3a3] dark:bg-[#525252]'
                                          }`}
                                        />
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        <div className="text-[13px] font-bold leading-tight truncate">
                                          {model.name || model.id}
                                        </div>
                                        <div className="text-[11px] font-mono-num text-[#737373] dark:text-[#9ca3af] leading-tight truncate mt-0.5">
                                          {isLocked
                                            ? 'Terkunci · Di luar plan'
                                            : model.hasTokenPlan && typeof model.remainingTokens === 'number'
                                              ? `Plan: ${formatZrouterTokens(model.remainingTokens)}`
                                              : model.free
                                                ? 'Gratis'
                                                : model.vendor}
                                        </div>
                                      </div>
                                    </div>
                                    {isLocked ? (
                                      <Lock className="w-4 h-4 shrink-0 text-[#8a8a8a] dark:text-[#737373]" />
                                    ) : isSelected ? (
                                      <Check className="w-4 h-4 shrink-0 text-[#ea580c] dark:text-[#fb923c]" />
                                    ) : null}
                                  </button>
                                );
                              })
                            )}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                {/* Pair (Robot-style full picker) & Multi-Timeframe */}
                <div className="space-y-3">
                  {/* Pair Picker Button — opens InstrumentPickerModal with all pairs */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-[#131722] dark:text-[#e5e5e5]">
                      Pair / Instrumen
                    </label>
                    <button
                      type="button"
                      id="btn_feed_pair_picker"
                      onClick={() => setIsPairPickerOpen(true)}
                      className="w-full min-h-[52px] px-3 py-2 rounded-xl bg-[#f8f9fb] dark:bg-[#1a1f2c] border border-[#e5e7eb] dark:border-[#2e3446] hover:border-[#ea580c]/60 flex items-center justify-between gap-2.5 text-left transition-colors cursor-pointer active:scale-[0.99]"
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <div className="shrink-0 flex items-center justify-center">
                          <PairIcon symbol={selectedDraftSymbol} size="md" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-black font-mono-num text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
                            {selectedDraftSymbol.code}
                          </div>
                          <div className="text-[11px] text-[#737373] dark:text-[#9ca3af] leading-tight truncate mt-0.5">
                            {selectedDraftSymbol.name}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10.5px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] whitespace-nowrap">
                          {symbolOptions.length} Pair
                        </span>
                        <ChevronRight className="w-4 h-4 text-[#737373] dark:text-[#9ca3af]" />
                      </div>
                    </button>
                  </div>

                  {/* Multi-Timeframe Selector — All 9 Official App Timeframes (5 Minutes + 4 Hours/Days/Week) */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-[#131722] dark:text-[#e5e5e5]">
                        Timeframe ({FEED_TIMEFRAME_OPTIONS.length} tersedia)
                      </label>
                      <span className="text-[10.5px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] truncate max-w-[52%] text-right">
                        {draftGranularities.length === FEED_TIMEFRAME_OPTIONS.length
                          ? `Semua ${FEED_TIMEFRAME_OPTIONS.length} TF`
                          : formatTimeframesSummary(draftGranularities)}
                      </span>
                    </div>

                    {/* Quick Presets */}
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          {
                            key: 'intraday',
                            label: 'Intraday (5)',
                            values: FEED_TIMEFRAME_OPTIONS.filter((t) => t.category === 'minutes').map((t) => t.value),
                          },
                          {
                            key: 'swing',
                            label: 'Swing (4)',
                            values: FEED_TIMEFRAME_OPTIONS.filter((t) => t.category === 'hours_days').map((t) => t.value),
                          },
                          {
                            key: 'all',
                            label: `Semua (${FEED_TIMEFRAME_OPTIONS.length})`,
                            values: FEED_TIMEFRAME_OPTIONS.map((t) => t.value),
                          },
                        ] as const
                      ).map((preset) => {
                        const isPresetActive =
                          draftGranularities.length === preset.values.length &&
                          preset.values.every((v) => draftGranularities.includes(v));
                        return (
                          <button
                            key={preset.key}
                            type="button"
                            onClick={() =>
                              setDraftSettings((prev) => ({
                                ...prev,
                                granularity: preset.values[0],
                                granularities: [...preset.values].sort((a, b) => a - b),
                              }))
                            }
                            className={`h-8 px-2 rounded-lg border text-[10.5px] font-bold cursor-pointer transition-colors whitespace-nowrap truncate ${
                              isPresetActive
                                ? 'bg-[#fff7ed] dark:bg-[#2a2018] border-[#ea580c] text-[#ea580c] dark:text-[#fb923c]'
                                : 'bg-[#f4f5f7] dark:bg-[#1e222d] border-[#e5e7eb] dark:border-[#2e3446] text-[#525252] dark:text-[#9ca3af] hover:border-[#ea580c]/50'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>

                    {/* Minutes Row (M1, M3, M5, M15, M30) */}
                    <div className="grid grid-cols-5 gap-1.5">
                      {FEED_TIMEFRAME_OPTIONS.filter((tf) => tf.category === 'minutes').map((tf) => {
                        const active = draftGranularities.includes(tf.value);
                        return (
                          <button
                            key={tf.value}
                            type="button"
                            aria-pressed={active}
                            onClick={() => handleToggleDraftTimeframe(tf.value)}
                            className={`h-10 rounded-xl border text-[11px] font-mono-num font-bold cursor-pointer transition-colors inline-flex items-center justify-center gap-0.5 active:scale-95 ${
                              active
                                ? 'bg-[#ea580c] border-[#ea580c] text-white shadow-sm'
                                : 'bg-[#f8f9fb] dark:bg-[#1e222d] border-[#e5e7eb] dark:border-[#2e3446] text-[#525252] dark:text-[#9ca3af] hover:border-[#ea580c]/50'
                            }`}
                          >
                            {active && <Check className="w-3 h-3 shrink-0" />}
                            <span>{tf.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Hours / Days / Week Row (H1, H4, D1, W1) */}
                    <div className="grid grid-cols-4 gap-1.5">
                      {FEED_TIMEFRAME_OPTIONS.filter((tf) => tf.category === 'hours_days').map((tf) => {
                        const active = draftGranularities.includes(tf.value);
                        return (
                          <button
                            key={tf.value}
                            type="button"
                            aria-pressed={active}
                            onClick={() => handleToggleDraftTimeframe(tf.value)}
                            className={`h-10 rounded-xl border text-[11px] font-mono-num font-bold cursor-pointer transition-colors inline-flex items-center justify-center gap-1 active:scale-95 ${
                              active
                                ? 'bg-[#ea580c] border-[#ea580c] text-white shadow-sm'
                                : 'bg-[#f8f9fb] dark:bg-[#1e222d] border-[#e5e7eb] dark:border-[#2e3446] text-[#525252] dark:text-[#9ca3af] hover:border-[#ea580c]/50'
                            }`}
                          >
                            {active && <Check className="w-3 h-3 shrink-0" />}
                            <span>{tf.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Custom Prompt + AI Generate Prompt */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#131722] dark:text-[#e5e5e5]">
                      Perintah AI
                    </label>
                    <button
                      type="button"
                      disabled={isGeneratingPrompt}
                      onClick={() => void handleAiGeneratePrompt()}
                      className="h-8 px-2.5 rounded-lg bg-[#fff7ed] dark:bg-[#2a2018] border border-[#ea580c]/35 text-[11px] font-bold text-[#ea580c] dark:text-[#fb923c] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                    >
                      {isGeneratingPrompt ? (
                        <RefreshCw className="w-3 h-3 animate-spin" />
                      ) : (
                        <Sparkles className="w-3 h-3" />
                      )}
                      <span>{isGeneratingPrompt ? 'Menyusun...' : 'AI Buat Perintah'}</span>
                    </button>
                  </div>

                  <input
                    type="text"
                    value={promptSeedInput}
                    onChange={(e) => setPromptSeedInput(e.target.value)}
                    placeholder="Ide singkat untuk bantu susun perintah (opsional)"
                    className="w-full h-9 px-3 rounded-xl bg-[#f8f9fb] dark:bg-[#1e222d] border border-[#e5e7eb] dark:border-[#2e3446] text-xs outline-none focus:border-[#ea580c]"
                  />

                  <textarea
                    rows={4}
                    value={draftSettings.customPrompt}
                    onChange={(e) =>
                      setDraftSettings((prev) => ({ ...prev, customPrompt: e.target.value }))
                    }
                    className="w-full p-3 rounded-xl bg-[#f8f9fb] dark:bg-[#1e222d] border border-[#e5e7eb] dark:border-[#2e3446] text-xs leading-relaxed outline-none focus:border-[#ea580c] resize-none"
                    placeholder="Tulis perintah bebas untuk AI (misal: analisa mapping XAUUSD, gambar ilustrasi di chart, atau pertanyaan umum)..."
                  />
                </div>

                {/* Trading Sessions (Asia / London / New York) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-[#131722] dark:text-[#e5e5e5]">
                      Jadwal Sesi Trading (WIB)
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draftSettings.autoUpdateEnabled}
                        onChange={(e) =>
                          setDraftSettings((prev) => ({
                            ...prev,
                            autoUpdateEnabled: e.target.checked,
                          }))
                        }
                        className="accent-[#ea580c] w-4 h-4"
                      />
                      <span>Auto aktif</span>
                    </label>
                  </div>

                  <div className="space-y-2">
                    {(['asia', 'london', 'newyork'] as FeedSessionKey[]).map((key) => {
                      const s = draftSettings.sessions[key];
                      const updateSession = (patch: Partial<typeof s>) => {
                        setDraftSettings((prev) => ({
                          ...prev,
                          sessions: {
                            ...prev.sessions,
                            [key]: { ...prev.sessions[key], ...patch },
                          },
                        }));
                      };
                      return (
                        <div
                          key={key}
                          className="rounded-xl bg-[#f8f9fb] dark:bg-[#1e222d] border border-[#e5e7eb] dark:border-[#2e3446] p-3 flex items-center justify-between gap-2 flex-wrap"
                        >
                          <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer min-w-[100px]">
                            <input
                              type="checkbox"
                              checked={s.enabled}
                              onChange={(e) => updateSession({ enabled: e.target.checked })}
                              className="accent-[#ea580c] w-4 h-4"
                            />
                            <span>{s.label}</span>
                          </label>
                          <div className="flex items-center gap-1.5 text-xs font-mono-num">
                            <input
                              type="time"
                              value={formatHourMin(s.startHour, s.startMinute)}
                              onChange={(e) => {
                                const [h, m] = e.target.value.split(':').map(Number);
                                if (Number.isFinite(h) && Number.isFinite(m)) {
                                  updateSession({ startHour: h, startMinute: m });
                                }
                              }}
                              className="h-8 px-2 rounded-lg bg-white dark:bg-[#131722] border border-[#e5e7eb] dark:border-[#323646] text-xs"
                            />
                            <span className="text-[#9ca3af]">—</span>
                            <input
                              type="time"
                              value={formatHourMin(s.endHour, s.endMinute)}
                              onChange={(e) => {
                                const [h, m] = e.target.value.split(':').map(Number);
                                if (Number.isFinite(h) && Number.isFinite(m)) {
                                  updateSession({ endHour: h, endMinute: m });
                                }
                              }}
                              className="h-8 px-2 rounded-lg bg-white dark:bg-[#131722] border border-[#e5e7eb] dark:border-[#323646] text-xs"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Interval Selector — Symmetrical 2×4 (8 options) + Custom Interval Controls */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-bold text-[#131722] dark:text-[#e5e5e5]">
                      Muncul / Perbarui Setiap
                    </label>
                    <span className="text-[10.5px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c]">
                      {formatScheduleIntervalLabel(draftSettings)}
                    </span>
                  </div>
                  {/* Featured AI Market-Driven Auto Option */}
                  <button
                    type="button"
                    onClick={() =>
                      setDraftSettings((prev) => ({
                        ...prev,
                        interval: 'ai_auto',
                        autoUpdateEnabled: true,
                      }))
                    }
                    className={`w-full h-11 px-3.5 rounded-xl border flex items-center justify-center gap-2 text-[11.5px] font-bold cursor-pointer transition-colors ${
                      draftSettings.interval === 'ai_auto'
                        ? 'bg-[#fff7ed] dark:bg-[#2a2018] border-[#ea580c] text-[#ea580c] dark:text-[#fb923c]'
                        : 'bg-[#f8f9fb] dark:bg-[#1e222d] border-[#e5e7eb] dark:border-[#2e3446] text-[#374151] dark:text-[#d1d5db]'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Otomatis (Analisis AI)</span>
                  </button>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {FEED_INTERVAL_OPTIONS.map((opt) => {
                      const active = draftSettings.interval === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setDraftSettings((prev) => ({
                              ...prev,
                              interval: opt.value as FeedScheduleInterval,
                              autoUpdateEnabled:
                                opt.value === 'manual' ? false : true,
                            }))
                          }
                          className={`h-10 px-2.5 rounded-xl border text-[11px] font-bold cursor-pointer transition-colors whitespace-nowrap truncate ${
                            active
                              ? 'bg-[#fff7ed] dark:bg-[#2a2018] border-[#ea580c] text-[#ea580c] dark:text-[#fb923c]'
                              : 'bg-[#f8f9fb] dark:bg-[#1e222d] border-[#e5e7eb] dark:border-[#2e3446] text-[#374151] dark:text-[#d1d5db]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* AI Auto Explanation Box */}
                  {draftSettings.interval === 'ai_auto' && (
                    <div className="rounded-xl bg-[#f8f9fb] dark:bg-[#1e222d] border border-[#ea580c]/35 p-3 space-y-1.5">
                      <p className="text-[11px] leading-relaxed text-[#374151] dark:text-[#d1d5db]">
                        AI memantau kondisi market live pada sesi yang dicentang (volatilitas, breakout, pergerakan terhadap ATR, pergantian sesi, serta level entry/SL/TP sebelumnya) dan hanya memunculkan mapping baru saat ada momentum penting.
                      </p>
                      {draftSettings.lastAiDecisionReason && (
                        <p className="text-[10.5px] font-medium text-[#ea580c] dark:text-[#fb923c] leading-snug">
                          Evaluasi terakhir
                          {draftSettings.lastAiCheckAt
                            ? ` (${formatFullDateTimeWib(draftSettings.lastAiCheckAt)})`
                            : ''}
                          : {draftSettings.lastAiDecisionReason}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Custom Interval Input Row (e.g., 5 menit, 15 menit, 2 jam) */}
                  {draftSettings.interval === 'custom' && (
                    <div className="rounded-xl bg-[#f8f9fb] dark:bg-[#1e222d] border border-[#ea580c]/35 p-3 space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="number"
                          min={1}
                          max={draftSettings.customIntervalUnit === 'hours' ? 24 : 1440}
                          inputMode="numeric"
                          value={draftSettings.customIntervalValue}
                          onChange={(e) => {
                            const raw = Math.floor(Number(e.target.value));
                            setDraftSettings((prev) => ({
                              ...prev,
                              customIntervalValue: Number.isFinite(raw) ? raw : 1,
                              autoUpdateEnabled: true,
                            }));
                          }}
                          onBlur={() =>
                            setDraftSettings((prev) => ({
                              ...prev,
                              customIntervalValue: clampCustomIntervalValue(
                                prev.customIntervalValue,
                                prev.customIntervalUnit
                              ),
                            }))
                          }
                          aria-label="Nilai interval kustom"
                          className="h-10 px-3 rounded-xl bg-[#ffffff] dark:bg-[#131722] border border-[#e5e7eb] dark:border-[#323646] text-xs font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] outline-none focus:border-[#ea580c]"
                        />
                        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#eef0f3] dark:bg-[#131722]">
                          {(['minutes', 'hours'] as FeedCustomIntervalUnit[]).map((u) => {
                            const active = draftSettings.customIntervalUnit === u;
                            return (
                              <button
                                key={u}
                                type="button"
                                onClick={() =>
                                  setDraftSettings((prev) => ({
                                    ...prev,
                                    customIntervalUnit: u,
                                    customIntervalValue: clampCustomIntervalValue(
                                      prev.customIntervalValue,
                                      u
                                    ),
                                    autoUpdateEnabled: true,
                                  }))
                                }
                                className={`h-8 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                                  active
                                    ? 'bg-[#ffffff] dark:bg-[#1e222d] text-[#ea580c] shadow-sm'
                                    : 'text-[#737373] dark:text-[#9ca3af]'
                                }`}
                              >
                                {u === 'minutes' ? 'Menit' : 'Jam'}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        {CUSTOM_INTERVAL_PRESETS.map((preset) => {
                          const isSelected =
                            draftSettings.customIntervalValue === preset.value &&
                            draftSettings.customIntervalUnit === preset.unit;
                          return (
                            <button
                              key={preset.label}
                              type="button"
                              onClick={() =>
                                setDraftSettings((prev) => ({
                                  ...prev,
                                  customIntervalValue: preset.value,
                                  customIntervalUnit: preset.unit,
                                  autoUpdateEnabled: true,
                                }))
                              }
                              className={`h-8 rounded-lg border text-[11px] font-mono-num font-bold cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[#ea580c] border-[#ea580c] text-white'
                                  : 'bg-[#ffffff] dark:bg-[#131722] border-[#e5e7eb] dark:border-[#323646] text-[#374151] dark:text-[#d1d5db]'
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[10.5px] text-[#737373] dark:text-[#9ca3af]">
                        Otomatis memperbarui mapping setiap {clampCustomIntervalValue(draftSettings.customIntervalValue, draftSettings.customIntervalUnit)}{' '}
                        {draftSettings.customIntervalUnit === 'hours' ? 'jam' : 'menit'} pada sesi yang dicentang.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Transparent Floating 2-Column Action Bar */}
              <footer
                className="pointer-events-none absolute bottom-0 inset-x-0 z-20 px-4 fintech-floating-footer"
                style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom, 14px))' }}
              >
                <div className="pointer-events-auto grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => handleSaveSettings(false)}
                    className="h-12 rounded-full fintech-capsule hover:border-[#ea580c]/50 text-xs font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer active:scale-[0.98] transition-all"
                  >
                    Simpan
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSaveSettings(true)}
                    className="h-12 rounded-full bg-[#ea580c] hover:bg-[#c2410c] border border-[#ea580c] text-white text-xs font-bold cursor-pointer active:scale-[0.98] transition-colors"
                  >
                    Simpan &amp; Jalankan
                  </button>
                </div>
              </footer>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Full Analysis Detail Page */}
      <AnimatePresence>
        {selectedItem && (
          <FeedMappingDetailPage
            item={selectedItem}
            isDarkTheme={isDarkTheme}
            isRefreshing={refreshingId === selectedItem.id}
            onBack={() => setSelectedItem(null)}
            onRefreshItem={(it) => void handleRefreshItem(it)}
            onAddToChart={(it) => {
              setSelectedItem(null);
              onAddToChart(it);
            }}
          />
        )}
      </AnimatePresence>

      {/* Robot-Style Full Pair Picker Modal */}
      <InstrumentPickerModal
        isOpen={isPairPickerOpen}
        mode="single"
        title="PILIH PAIR / INSTRUMEN"
        subtitle="FEED MAPPING AI"
        zIndexClassName="z-[160]"
        symbols={symbolOptions}
        selectedIds={[selectedDraftSymbol.id]}
        onSelectSingle={(sym) => {
          setDraftSettings((prev) => ({ ...prev, symbolCode: sym.code }));
          setIsPairPickerOpen(false);
        }}
        onClose={() => setIsPairPickerOpen(false)}
      />
    </div>
  );
};
