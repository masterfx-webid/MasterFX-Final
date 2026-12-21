import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  aiConfigService,
  AI_MODEL_READY_MESSAGE,
  AI_MODEL_UNREACHABLE_MESSAGE,
  AiConfigState,
  MASTERFX_DEFAULT_MODEL,
  MASTERFX_PREXZY_MODELS,
} from '../services/aiConfigService';
import { AiBrandIcon } from './AiBrandIcon';

interface AiSettingsPageProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AiSettingsPage: React.FC<AiSettingsPageProps> = ({ isOpen, onClose }) => {
  const [aiState, setAiState] = useState<AiConfigState>(() => aiConfigService.getState());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isAutoSyncingModels, setIsAutoSyncingModels] = useState<boolean>(false);
  const [masterfxSearch, setMasterfxSearch] = useState<string>('');
  const [masterfxCategoryFilter, setMasterfxCategoryFilter] = useState<string>('ALL');
  const activeClickSeqRef = useRef<number>(0);

  const modelHealth = aiState.modelHealth || {};
  const masterfxModels = useMemo(
    () =>
      aiState.masterfxModels && aiState.masterfxModels.length > 0
        ? aiState.masterfxModels
        : MASTERFX_PREXZY_MODELS,
    [aiState.masterfxModels]
  );
  const masterfxMeta = aiState.masterfxCatalogMeta;

  useEffect(() => {
    const unsub = aiConfigService.subscribe(() => {
      setAiState({ ...aiConfigService.getState() });
    });
    return unsub;
  }, []);

  // Automatically sync catalog & check models whenever opened (and refresh periodically)
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const runAutoSync = async (force: boolean) => {
      if (cancelled) return;
      setIsAutoSyncingModels(true);
      try {
        const syncRes = await aiConfigService.fetchMasterfxModels(force);
        if (cancelled) return;
        if (syncRes.fallbackFromRemovedModel) {
          setErrorMsg(
            `Model "${syncRes.fallbackFromRemovedModel}" tidak lagi tersedia. Dialihkan otomatis ke model aktif.`
          );
        }
        await aiConfigService.checkAllMasterfxModels(force);
      } finally {
        if (!cancelled) {
          setIsAutoSyncingModels(false);
        }
      }
    };

    void runAutoSync(false);
    const intervalId = window.setInterval(() => {
      void runAutoSync(true);
    }, 5 * 60_000);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  const activeMasterfxModelObj = useMemo(
    () =>
      masterfxModels.find(
        (m) => m.id === (aiState.masterfxModel || MASTERFX_DEFAULT_MODEL)
      ) || masterfxModels[0],
    [masterfxModels, aiState.masterfxModel]
  );

  const getMasterfxVendorName = useCallback((m: (typeof masterfxModels)[number]): string | null => {
    if (m.featured || m.category === 'featured') {
      return m.id === 'gemini' ? 'Google' : null;
    }
    const clean = (m.provider || '').replace(/^(MasterFX|Prexzy)\s*·\s*/i, '').trim();
    if (!clean) return 'AI Chat';
    return clean;
  }, []);

  const masterfxFilterGroups = useMemo(() => {
    const VENDOR_PRIORITY = [
      'Google',
      'OpenAI',
      'Anthropic',
      'DeepSeek',
      'Meta',
      'xAI',
      'Mistral',
      'Qwen',
      'NVIDIA',
      'Zhipu GLM',
      'MiniMax',
      'OpenBMB',
      'Xiaomi',
      'StepFun',
      'Laguna',
    ];
    let featuredCount = 0;
    let readyCount = 0;
    let newCount = 0;
    const vendorCounts = new Map<string, number>();

    for (const m of masterfxModels) {
      if (m.featured || m.category === 'featured') featuredCount++;
      if (modelHealth[`masterfx:${m.id}`]?.status === 'ok') readyCount++;
      if (m.isNew) newCount++;
      const vendor = getMasterfxVendorName(m);
      if (vendor) {
        vendorCounts.set(vendor, (vendorCounts.get(vendor) || 0) + 1);
      }
    }

    const sortedVendors = Array.from(vendorCounts.entries())
      .filter(([v]) => v !== 'AI Chat' && v !== 'AI Pro' && v !== 'LLM')
      .sort(([a], [b]) => {
        const ia = VENDOR_PRIORITY.indexOf(a);
        const ib = VENDOR_PRIORITY.indexOf(b);
        if (ia >= 0 && ib >= 0) return ia - ib;
        if (ia >= 0) return -1;
        if (ib >= 0) return 1;
        return a.localeCompare(b);
      });

    const statusTabs: Array<{ id: string; label: string; brand: string }> = [
      { id: 'ALL', label: `Semua (${masterfxModels.length})`, brand: 'all' },
    ];
    if (featuredCount > 0) {
      statusTabs.push({ id: '__featured__', label: `Utama (${featuredCount})`, brand: 'featured' });
    }
    if (readyCount > 0) {
      statusTabs.push({ id: '__ready__', label: `Online (${readyCount})`, brand: 'ready' });
    }
    if (newCount > 0) {
      statusTabs.push({ id: '__new__', label: `Baru (${newCount})`, brand: 'new' });
    }

    const providerTabs: Array<{ id: string; label: string; brand: string }> = [];
    for (const [vendor, count] of sortedVendors) {
      providerTabs.push({ id: `vendor:${vendor}`, label: `${vendor} (${count})`, brand: vendor });
    }
    const otherProCount = (vendorCounts.get('AI Pro') || 0) + (vendorCounts.get('LLM') || 0);
    if (otherProCount > 0) {
      providerTabs.push({ id: 'vendor:AI Pro', label: `Lainnya (${otherProCount})`, brand: 'featured' });
    }
    const aiChatCount = vendorCounts.get('AI Chat') || 0;
    if (aiChatCount > 0) {
      providerTabs.push({ id: 'vendor:AI Chat', label: `AI Chat (${aiChatCount})`, brand: 'chat' });
    }

    return {
      statusTabs,
      providerTabs,
      allTabs: [...statusTabs, ...providerTabs],
    };
  }, [masterfxModels, modelHealth, getMasterfxVendorName]);

  useEffect(() => {
    if (masterfxCategoryFilter === 'ALL') return;
    if (!masterfxFilterGroups.allTabs.some((t) => t.id === masterfxCategoryFilter)) {
      setMasterfxCategoryFilter('ALL');
    }
  }, [masterfxCategoryFilter, masterfxFilterGroups]);

  const filteredMasterfxModels = useMemo(() => {
    const q = masterfxSearch.trim().toLowerCase();
    return masterfxModels.filter((m) => {
      if (masterfxCategoryFilter === '__featured__' && !(m.featured || m.category === 'featured')) {
        return false;
      }
      if (masterfxCategoryFilter === '__ready__' && modelHealth[`masterfx:${m.id}`]?.status !== 'ok') {
        return false;
      }
      if (masterfxCategoryFilter === '__new__' && !m.isNew) {
        return false;
      }
      if (masterfxCategoryFilter.startsWith('vendor:')) {
        const targetVendor = masterfxCategoryFilter.slice('vendor:'.length);
        const mVendor = getMasterfxVendorName(m);
        if (targetVendor === 'AI Pro') {
          if (mVendor !== 'AI Pro' && mVendor !== 'LLM') return false;
        } else if (mVendor !== targetVendor) {
          return false;
        }
      }
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q) ||
        m.tier.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q)
      );
    });
  }, [masterfxModels, masterfxSearch, masterfxCategoryFilter, modelHealth, getMasterfxVendorName]);

  const masterfxSyncTimeLabel = useMemo(() => {
    if (!masterfxMeta?.fetchedAt) return null;
    try {
      return new Date(masterfxMeta.fetchedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return null;
    }
  }, [masterfxMeta?.fetchedAt]);

  const handleSelectMasterfxModel = async (modelId: string) => {
    const seq = ++activeClickSeqRef.current;
    setErrorMsg(null);
    setSuccessMsg(null);

    try {
      const checkRes = await aiConfigService.checkModelHealth(modelId);
      if (seq !== activeClickSeqRef.current) return;

      if (checkRes.ok) {
        setSuccessMsg(AI_MODEL_READY_MESSAGE);
        aiConfigService.setMasterfxModel(modelId);
      } else {
        setErrorMsg(AI_MODEL_UNREACHABLE_MESSAGE);
      }
    } catch (err: any) {
      if (err?.name === 'AbortError' || seq !== activeClickSeqRef.current) return;
      setErrorMsg(AI_MODEL_UNREACHABLE_MESSAGE);
    }
  };

  const handleManualSyncMasterfxModels = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsAutoSyncingModels(true);
    try {
      const syncRes = await aiConfigService.fetchMasterfxModels(true);
      const total = syncRes.models.length;
      const addedCount = syncRes.meta.addedIds.length;
      const removedCount = syncRes.meta.removedIds.length;
      const parts: string[] = [`Daftar model disinkronkan: ${total} model AI chat`];
      if (addedCount > 0) parts.push(`+${addedCount} model baru`);
      if (removedCount > 0) parts.push(`-${removedCount} model dihapus`);
      if (syncRes.fallbackFromRemovedModel) {
        parts.push(`"${syncRes.fallbackFromRemovedModel}" hilang, dialihkan otomatis`);
      }
      setSuccessMsg(
        parts.length > 1 ? `${parts[0]} (${parts.slice(1).join(' · ')}).` : `${parts[0]}.`
      );
      await aiConfigService.checkAllMasterfxModels(true);
    } finally {
      setIsAutoSyncingModels(false);
    }
  };

  const onlineModelCount = useMemo(() => {
    let count = 0;
    for (const m of masterfxModels) {
      if (modelHealth[`masterfx:${m.id}`]?.status === 'ok') count++;
    }
    return count;
  }, [masterfxModels, modelHealth]);

  const cleanActiveProvider = useMemo(() => {
    return (activeMasterfxModelObj?.provider || 'MasterFX')
      .replace(/^Prexzy\s*·/i, 'MasterFX ·')
      .replace(/^MasterFX\s*·\s*LLM$/i, 'MasterFX · AI Pro');
  }, [activeMasterfxModelObj?.provider]);

  const showActiveTier = Boolean(
    activeMasterfxModelObj?.tier && !/^llm$/i.test(activeMasterfxModelObj.tier.trim())
  );

  const renderConnectionStatus = (
    entry?: { status: 'checking' | 'ok' | 'error'; latencyMs?: number },
    size: 'sm' | 'md' = 'sm'
  ) => {
    const textSize = size === 'md' ? 'text-xs' : 'text-[11px]';
    if (entry?.status === 'checking') {
      return (
        <span className={`inline-flex items-center gap-1.5 ${textSize} font-semibold text-[#9a6318] dark:text-[#e6b365] whitespace-nowrap shrink-0`}>
          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          <span>Mengecek...</span>
        </span>
      );
    }
    if (entry?.status === 'ok') {
      return (
        <span className={`inline-flex items-center gap-1.5 ${textSize} font-semibold text-[#2f6b43] dark:text-[#6ec089] whitespace-nowrap shrink-0`}>
          <span className="w-1.5 h-1.5 rounded-full bg-[#3f8f5a] dark:bg-[#6ec089] shrink-0" />
          <span>{AI_MODEL_READY_MESSAGE}</span>
          {entry.latencyMs ? (
            <span className="font-mono-num text-[10.5px] opacity-75">
              · {(entry.latencyMs / 1000).toFixed(1)}d
            </span>
          ) : null}
        </span>
      );
    }
    if (entry?.status === 'error') {
      return (
        <span className={`inline-flex items-center gap-1.5 ${textSize} font-semibold text-[#b04b36] dark:text-[#eb8c76] whitespace-nowrap shrink-0`}>
          <span className="w-1.5 h-1.5 rounded-full bg-[#c25b44] dark:bg-[#eb8c76] shrink-0" />
          <span>{AI_MODEL_UNREACHABLE_MESSAGE}</span>
        </span>
      );
    }
    return (
      <span className={`inline-flex items-center gap-1.5 ${textSize} font-medium text-[#7c7468] dark:text-[#9c9488] whitespace-nowrap shrink-0`}>
        <span className="w-1.5 h-1.5 rounded-full bg-[#9a9082] dark:bg-[#6e675d] shrink-0" />
        <span>{AI_MODEL_UNREACHABLE_MESSAGE}</span>
      </span>
    );
  };

  return (
    <motion.div
      id="ai_settings_fullpage"
      translate="no"
      initial={{ x: '100%', opacity: 0.96 }}
      animate={{ x: '0%', opacity: 1 }}
      exit={{ x: '100%', opacity: 0.96 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="fixed inset-0 z-[90] flex flex-col bg-[#f6f2e9] dark:bg-[#0f0e0d] text-[#121110] dark:text-[#f5f2eb] font-['Plus_Jakarta_Sans',sans-serif] overflow-hidden select-none will-change-transform notranslate"
    >
      {/* Subtle Editorial Grid */}
      <div className="absolute inset-0 pointer-events-none opacity-25 dark:opacity-10 editorial-ledger-lines z-0" />

      {/* Symmetrical Floating Split-Capsule Header */}
      <header className="relative z-30 shrink-0 px-3 sm:px-5 pt-2.5 pb-2 select-none">
        <div className="max-w-3xl lg:max-w-4xl mx-auto flex items-center justify-between gap-2.5">
          <div className="relative rounded-full fintech-capsule h-[50px] pl-1.5 pr-4 py-[5px] flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              id="btn_back_from_ai_settings"
              aria-label="Kembali"
              title="Kembali"
              onClick={onClose}
              className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
            >
              <ChevronLeft className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
            </button>
            <div className="min-w-0 text-left">
              <span className="text-[10px] font-semibold text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                MasterFX AI
              </span>
              <h1 className="text-sm font-extrabold font-sans tracking-tight text-[#121110] dark:text-[#f5f2eb] leading-tight truncate">
                Pengaturan AI
              </h1>
            </div>
          </div>

          <button
            type="button"
            id="btn_close_ai_settings"
            onClick={onClose}
            aria-label="Tutup"
            title="Tutup"
            className="relative w-[50px] h-[50px] shrink-0 rounded-full fintech-capsule hover:bg-[#ea580c] hover:border-[#ea580c] flex items-center justify-center text-[#121110] dark:text-[#f5f2eb] hover:text-[#faf7ef] transition-colors cursor-pointer active:scale-95"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Scrollable Body */}
      <div className="relative z-10 flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 sm:px-5 pt-2 pb-12">
        <div className="max-w-3xl lg:max-w-4xl mx-auto flex flex-col gap-4">
          {/* Status Alerts */}
          {errorMsg && (
            <div className="rounded-xl px-3.5 py-3 bg-[#f4e7e0] dark:bg-[#261b18] border border-[#dfc3b8] dark:border-[#3e2924] flex items-start gap-2.5 text-xs text-[#b04b36] dark:text-[#f29d89]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1 leading-relaxed font-semibold">{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                aria-label="Tutup pesan"
                className="p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {successMsg && (
            <div className="rounded-xl px-3.5 py-3 bg-[#e9efe2] dark:bg-[#1a241e] border border-[#c6d5be] dark:border-[#2a3b30] flex items-start gap-2.5 text-xs text-[#2f6b43] dark:text-[#6ec089]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1 leading-relaxed font-semibold">{successMsg}</span>
              <button
                type="button"
                onClick={() => setSuccessMsg(null)}
                aria-label="Tutup pesan"
                className="p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Active Model Summary Card — single clean surface, no nested sub-cards */}
          <section id="section_masterfx_dashboard" className="fintech-card rounded-2xl p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-[#f4ece4] dark:bg-[#241b16] border border-[#e3d3c3] dark:border-[#3d2d22] flex items-center justify-center shrink-0">
                  <AiBrandIcon
                    brand={`${activeMasterfxModelObj.id} ${activeMasterfxModelObj.name} ${activeMasterfxModelObj.provider}`}
                    className="w-6 h-6"
                  />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold text-[#ea580c] dark:text-[#fb923c] block leading-none mb-1">
                    Model Aktif
                  </span>
                  <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[#121110] dark:text-[#f5f2eb] leading-snug truncate">
                    {activeMasterfxModelObj.name}
                  </h2>
                </div>
              </div>

              <div className="pt-0.5 shrink-0">
                {renderConnectionStatus(modelHealth[`masterfx:${activeMasterfxModelObj.id}`], 'md')}
              </div>
            </div>

            <div className="mt-3.5 pt-3.5 border-t border-[#e5ded1] dark:border-[#302b26] space-y-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#5c5448] dark:text-[#a69e91]">
                <span className="font-semibold text-[#121110] dark:text-[#e7e2d8]">{cleanActiveProvider}</span>
                {showActiveTier && (
                  <>
                    <span aria-hidden="true" className="text-[#c0b6a5] dark:text-[#4e473e]">·</span>
                    <span>{activeMasterfxModelObj.tier}</span>
                  </>
                )}
                <span aria-hidden="true" className="text-[#c0b6a5] dark:text-[#4e473e]">·</span>
                <span className="font-mono-num">
                  {onlineModelCount} dari {masterfxModels.length} model online
                </span>
              </div>

              {activeMasterfxModelObj.description && (
                <p className="text-xs sm:text-[13px] text-[#5c5448] dark:text-[#a69e91] leading-relaxed">
                  {activeMasterfxModelObj.description}
                </p>
              )}
            </div>
          </section>

          {/* Model Catalog & Picker */}
          <section id="section_masterfx_models" className="fintech-card rounded-2xl p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 border-b border-[#e5ded1] dark:border-[#302b26]">
              <div className="min-w-0">
                <h2 className="text-[15px] font-extrabold tracking-tight text-[#121110] dark:text-[#f5f2eb] leading-tight truncate">
                  Pilih Model AI
                </h2>
                <p className="text-xs text-[#7c7468] dark:text-[#a69e91] mt-0.5 truncate">
                  {masterfxModels.length} model tersedia
                  <span aria-hidden="true"> · </span>
                  {masterfxMeta?.source === 'fallback'
                    ? 'Katalog cadangan lokal'
                    : masterfxSyncTimeLabel
                      ? `Sinkron ${masterfxSyncTimeLabel}`
                      : 'Sinkron otomatis'}
                </p>
              </div>
              <button
                type="button"
                id="btn_sync_masterfx_models"
                disabled={isAutoSyncingModels}
                onClick={() => void handleManualSyncMasterfxModels()}
                className="h-9 px-3.5 rounded-lg fintech-pill-inactive hover:border-[#ea580c]/50 text-xs font-semibold text-[#3f3931] dark:text-[#e7e2d8] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-70"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] ${isAutoSyncingModels ? 'animate-spin' : ''}`} />
                <span>{isAutoSyncingModels ? 'Mengecek' : 'Sinkron'}</span>
              </button>
            </div>

            {/* Live Catalog Change Notice (Added / Removed models) */}
            {((masterfxMeta?.addedIds?.length || 0) > 0 || (masterfxMeta?.removedIds?.length || 0) > 0) && (
              <div className="mb-4 rounded-xl px-3.5 py-2.5 bg-[#f4ede0] dark:bg-[#231e17] border border-[#e2d4bc] dark:border-[#3d3324] flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6d4f20] dark:text-[#e6b365]">
                <span className="font-bold text-[#ea580c] dark:text-[#fb923c]">
                  Pembaruan Katalog:
                </span>
                {masterfxMeta.addedIds.length > 0 && (
                  <span className="font-semibold">
                    +{masterfxMeta.addedIds.length} model baru
                  </span>
                )}
                {masterfxMeta.removedIds.length > 0 && (
                  <span className="font-semibold text-[#b04b36] dark:text-[#eb8c76]">
                    -{masterfxMeta.removedIds.length} model dihapus
                    {masterfxMeta.removedNames.length > 0 && masterfxMeta.removedNames.length <= 3
                      ? ` (${masterfxMeta.removedNames.join(', ')})`
                      : ''}
                  </span>
                )}
              </div>
            )}

            {/* Search & Two Separated Wrapped Filter Groups */}
            <div className="space-y-3.5 mb-4">
              <div className="relative">
                <Search className="w-4 h-4 text-[#7c7468] dark:text-[#a69e91] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  id="input_search_masterfx_models"
                  value={masterfxSearch}
                  onChange={(e) => setMasterfxSearch(e.target.value)}
                  placeholder="Cari nama atau penyedia model AI..."
                  className="w-full h-10 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] pl-9 pr-9 rounded-xl text-[13px] text-[#121110] dark:text-[#f5f2eb] placeholder-[#9b9284] outline-none select-text"
                />
                {masterfxSearch && (
                  <button
                    type="button"
                    onClick={() => setMasterfxSearch('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#7c7468] hover:text-[#121110] dark:hover:text-[#f5f2eb] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Group 1: Filter & Status */}
              <div className="space-y-2">
                <span className="block text-[11px] font-semibold text-[#7c7468] dark:text-[#9c9488]">
                  Filter &amp; Status
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {masterfxFilterGroups.statusTabs.map((tab) => {
                    const active = masterfxCategoryFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setMasterfxCategoryFilter(tab.id)}
                        className={`h-8 px-3 rounded-lg text-[11.5px] font-semibold whitespace-nowrap border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#ea580c] border-[#ea580c] text-[#faf7ef]'
                            : 'bg-[#f2ece0] dark:bg-[#1e1b17] border-[#e3dac9] dark:border-[#2f2a24] text-[#4c453b] dark:text-[#c7bfb2] hover:border-[#ea580c]/45'
                        }`}
                      >
                        <AiBrandIcon brand={tab.brand} className="w-3.5 h-3.5" inverted={active} />
                        <span className="font-mono-num">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Group 2: Penyedia Model AI */}
              <div className="space-y-2 pt-3 border-t border-[#ebe3d5] dark:border-[#2a2520]">
                <span className="block text-[11px] font-semibold text-[#7c7468] dark:text-[#9c9488]">
                  Penyedia Model AI
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {masterfxFilterGroups.providerTabs.map((tab) => {
                    const active = masterfxCategoryFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setMasterfxCategoryFilter(tab.id)}
                        className={`h-8 px-3 rounded-lg text-[11.5px] font-semibold whitespace-nowrap border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#ea580c] border-[#ea580c] text-[#faf7ef]'
                            : 'bg-[#f2ece0] dark:bg-[#1e1b17] border-[#e3dac9] dark:border-[#2f2a24] text-[#4c453b] dark:text-[#c7bfb2] hover:border-[#ea580c]/45'
                        }`}
                      >
                        <AiBrandIcon brand={tab.brand} className="w-3.5 h-3.5" inverted={active} />
                        <span className="font-mono-num">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {filteredMasterfxModels.length === 0 ? (
              <div className="py-8 px-4 text-center space-y-3 border-t border-[#ebe3d5] dark:border-[#2a2520]">
                <p className="text-xs font-medium text-[#5c5448] dark:text-[#a69e91]">
                  Tidak ada model AI yang cocok dengan pencarian atau filter ini.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setMasterfxSearch('');
                    setMasterfxCategoryFilter('ALL');
                  }}
                  className="h-9 px-4 rounded-lg fintech-pill-inactive text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c]/50 cursor-pointer"
                >
                  Tampilkan Semua ({masterfxModels.length})
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredMasterfxModels.map((m) => {
                  const isSelected = activeMasterfxModelObj.id === m.id;
                  const checkState = modelHealth[`masterfx:${m.id}`];
                  const cleanProvider = (m.provider || '')
                    .replace(/^Prexzy\s*·/i, 'MasterFX ·')
                    .replace(/^MasterFX\s*·\s*LLM$/i, 'MasterFX · AI Pro');
                  const showTier = Boolean(m.tier && !/^llm$/i.test(m.tier.trim()));
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => void handleSelectMasterfxModel(m.id)}
                      className={`w-full rounded-xl border p-3.5 text-left transition-colors cursor-pointer flex flex-col gap-2.5 ${
                        isSelected
                          ? 'bg-[#f4ece4] dark:bg-[#241b16] border-[#d96930]/65'
                          : 'bg-[#faf7f0] dark:bg-[#191714] border-[#e5ded1] dark:border-[#2e2923] hover:border-[#d9b89c] dark:hover:border-[#4b382c]'
                      }`}
                    >
                      {/* Row 1: Brand Symbol, Model Name & Selection Indicator */}
                      <div className="flex items-center justify-between gap-2.5 w-full">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-8 h-8 rounded-lg bg-[#efe9dc] dark:bg-[#24201b] border border-[#e3dac9] dark:border-[#342f28] flex items-center justify-center shrink-0">
                            <AiBrandIcon brand={`${m.id} ${m.name} ${cleanProvider}`} className="w-4 h-4" />
                          </span>
                          <span className="text-[13.5px] font-bold text-[#121110] dark:text-[#f5f2eb] truncate">
                            {m.name}
                          </span>
                        </div>
                        {isSelected ? (
                          <span className="w-5 h-5 rounded-full bg-[#ea580c] text-[#faf7ef] flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3" />
                          </span>
                        ) : (
                          <span className="w-5 h-5 rounded-full border border-[#cfc6b6] dark:border-[#463f36] bg-[#faf7f0] dark:bg-transparent shrink-0" />
                        )}
                      </div>

                      {/* Row 2: Description */}
                      <p className="text-xs text-[#5c5448] dark:text-[#a69e91] leading-relaxed line-clamp-2">
                        {m.description}
                      </p>

                      {/* Row 3: Unboxed Metadata & Inline Live Status */}
                      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#e8e0d2] dark:border-[#2a2520] w-full">
                        <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-[#7c7468] dark:text-[#9c9488] truncate">
                          <span className="font-semibold text-[#c2541a] dark:text-[#fb923c] truncate">
                            {cleanProvider}
                          </span>
                          {showTier && (
                            <>
                              <span aria-hidden="true" className="text-[#c0b6a5] dark:text-[#4e473e]">·</span>
                              <span className="truncate">{m.tier}</span>
                            </>
                          )}
                          {m.isNew && (
                            <>
                              <span aria-hidden="true" className="text-[#c0b6a5] dark:text-[#4e473e]">·</span>
                              <span className="font-semibold text-[#ea580c] dark:text-[#fb923c] shrink-0">Baru</span>
                            </>
                          )}
                        </div>
                        {renderConnectionStatus(checkState, 'sm')}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="fintech-card rounded-2xl p-4 sm:p-5">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#e9efe2] dark:bg-[#1a241e] border border-[#c6d5be] dark:border-[#2a3b30] flex items-center justify-center shrink-0 mt-0.5">
                <ShieldCheck className="w-4 h-4 text-[#2f6b43] dark:text-[#6ec089]" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[13.5px] font-bold text-[#121110] dark:text-[#f5f2eb] mb-1">
                  Pengalihan Otomatis
                </h2>
                <p className="text-xs text-[#5c5448] dark:text-[#a69e91] leading-relaxed">
                  Jika model yang sedang dipilih sedang offline, MasterFX AI otomatis beralih ke
                  model lain yang tersedia agar analisa pasar dan tanya jawab tetap berjalan lancar.
                </p>
              </div>
            </div>
          </section>
        </div>
      </div>
    </motion.div>
  );
};
