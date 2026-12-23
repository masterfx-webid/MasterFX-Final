import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  Coins,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  LogOut,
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
  DEATCODE_CONSOLE_URL,
  DEATCODE_DEFAULT_MODEL,
  DeatcodeModelMeta,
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
  const [deatcodeKeyInput, setDeatcodeKeyInput] = useState<string>('');
  const [showDeatcodeKey, setShowDeatcodeKey] = useState<boolean>(false);
  const [isDeatcodeLoggingIn, setIsDeatcodeLoggingIn] = useState<boolean>(false);
  const [isRefreshingBalance, setIsRefreshingBalance] = useState<boolean>(false);
  const [deatcodeSearch, setDeatcodeSearch] = useState<string>('');
  const [deatcodeFilter, setDeatcodeFilter] = useState<string>('ALL');
  const activeClickSeqRef = useRef<number>(0);

  const activeProvider = aiState.provider === 'deatcode' ? 'deatcode' : 'masterfx';
  const modelHealth = aiState.modelHealth || {};
  const masterfxModels = useMemo(
    () =>
      aiState.masterfxModels && aiState.masterfxModels.length > 0
        ? aiState.masterfxModels
        : MASTERFX_PREXZY_MODELS,
    [aiState.masterfxModels]
  );
  const masterfxMeta = aiState.masterfxCatalogMeta;
  const deatcodeModels = useMemo(
    () => aiState.deatcodeModels || [],
    [aiState.deatcodeModels]
  );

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
    void aiConfigService.fetchDeatcodeModels(false);
    if (aiConfigService.getState().deatcodeConnected) {
      void aiConfigService.refreshDeatcodeBalance();
    }
    const intervalId = window.setInterval(() => {
      void runAutoSync(true);
      void aiConfigService.fetchDeatcodeModels(false);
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

  const handleManualSyncDeatcode = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsAutoSyncingModels(true);
    try {
      const models = await aiConfigService.fetchDeatcodeModels(true);
      let balanceSuffix = '';
      if (aiConfigService.getState().deatcodeConnected) {
        const balRes = await aiConfigService.refreshDeatcodeBalance();
        if (balRes.ok && balRes.balance) {
          balanceSuffix = ` · Sisa ${Math.round(balRes.balance.tokens).toLocaleString('id-ID')} token`;
        } else if (!balRes.ok && balRes.error) {
          setErrorMsg(balRes.error);
          return;
        }
      }
      setSuccessMsg(`Katalog Deatcode disinkronkan: ${models.length} model tersedia${balanceSuffix}.`);
    } finally {
      setIsAutoSyncingModels(false);
    }
  };

  const handleDeatcodeLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const key = deatcodeKeyInput.trim();
    if (!key) {
      setErrorMsg('Masukkan API key Deatcode (contoh: dc_live_...) terlebih dahulu.');
      return;
    }
    setIsDeatcodeLoggingIn(true);
    try {
      const res = await aiConfigService.loginDeatcode(key);
      if (!res.ok) {
        setErrorMsg(res.error || 'Login Deatcode gagal.');
        return;
      }
      setDeatcodeKeyInput('');
      setShowDeatcodeKey(false);
      const tokenStr = res.balance
        ? ` Sisa ${Math.round(res.balance.tokens).toLocaleString('id-ID')} token.`
        : '';
      setSuccessMsg(`Berhasil masuk ke Deatcode AI.${tokenStr}`);
    } finally {
      setIsDeatcodeLoggingIn(false);
    }
  };

  const handleRefreshDeatcodeBalance = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsRefreshingBalance(true);
    try {
      const res = await aiConfigService.refreshDeatcodeBalance();
      if (!res.ok) {
        setErrorMsg(res.error || 'Gagal menyegarkan sisa token Deatcode.');
        return;
      }
      if (res.balance) {
        setSuccessMsg(
          `Saldo diperbarui: ${Math.round(res.balance.tokens).toLocaleString('id-ID')} token ($${res.balance.balanceUsd.toFixed(2)}).`
        );
      }
    } finally {
      setIsRefreshingBalance(false);
    }
  };

  const handleLogoutDeatcode = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    await aiConfigService.logoutDeatcode();
    setSuccessMsg('Berhasil keluar dari Deatcode AI. Kembali ke MasterFX AI.');
  };

  const activeDeatcodeModelObj: DeatcodeModelMeta | undefined = useMemo(
    () =>
      deatcodeModels.find((m) => m.id === (aiState.deatcodeModel || DEATCODE_DEFAULT_MODEL)) ||
      deatcodeModels[0],
    [deatcodeModels, aiState.deatcodeModel]
  );

  const deatcodeFilterTabs = useMemo(() => {
    const vendors = new Map<string, number>();
    let flagshipCount = 0;
    let balancedCount = 0;
    for (const m of deatcodeModels) {
      const t = String(m.tier || '').toLowerCase();
      if (t === 'flagship') flagshipCount++;
      if (t === 'balanced') balancedCount++;
      const v = (m.vendor || 'Other').trim();
      vendors.set(v, (vendors.get(v) || 0) + 1);
    }
    const tabs: Array<{ id: string; label: string }> = [
      { id: 'ALL', label: `Semua (${deatcodeModels.length})` },
    ];
    if (flagshipCount > 0) tabs.push({ id: 'tier:flagship', label: `Flagship (${flagshipCount})` });
    if (balancedCount > 0) tabs.push({ id: 'tier:balanced', label: `Balanced (${balancedCount})` });
    Array.from(vendors.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([vendor, count]) => {
        tabs.push({ id: `vendor:${vendor}`, label: `${vendor} (${count})` });
      });
    return tabs;
  }, [deatcodeModels]);

  const filteredDeatcodeModels = useMemo(() => {
    const q = deatcodeSearch.trim().toLowerCase();
    return deatcodeModels.filter((m) => {
      if (deatcodeFilter === 'tier:flagship' && String(m.tier || '').toLowerCase() !== 'flagship') {
        return false;
      }
      if (deatcodeFilter === 'tier:balanced' && String(m.tier || '').toLowerCase() !== 'balanced') {
        return false;
      }
      if (deatcodeFilter.startsWith('vendor:')) {
        const target = deatcodeFilter.slice('vendor:'.length);
        if ((m.vendor || 'Other').trim() !== target) return false;
      }
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        (m.vendor || '').toLowerCase().includes(q) ||
        (m.blurb || '').toLowerCase().includes(q)
      );
    });
  }, [deatcodeModels, deatcodeSearch, deatcodeFilter]);

  const formatContextLimit = (num: number): string => {
    if (!num || num <= 0) return '';
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(num % 1_000_000 === 0 ? 0 : 1)}M ctx`;
    if (num >= 1_000) return `${Math.round(num / 1_000)}K ctx`;
    return `${num} ctx`;
  };

  const deatcodeSyncTimeLabel = useMemo(() => {
    if (!aiState.deatcodeCatalogFetchedAt) return null;
    try {
      return new Date(aiState.deatcodeCatalogFetchedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return null;
    }
  }, [aiState.deatcodeCatalogFetchedAt]);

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
      <span className={`inline-flex items-center gap-1.5 ${textSize} font-medium text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap shrink-0`}>
        <span className="w-1.5 h-1.5 rounded-full bg-[#8a8a8a] dark:bg-[#737373] shrink-0" />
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
      className="fixed inset-0 z-[90] flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] font-['Plus_Jakarta_Sans',sans-serif] overflow-hidden select-none will-change-transform notranslate"
    >
      {/* Subtle Editorial Grid */}

      {/* Floating Split-Capsule Header */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-3xl lg:max-w-4xl mx-auto w-full flex items-center justify-between gap-2.5">
          <div className="pointer-events-auto relative rounded-full fintech-capsule h-[50px] pl-1.5 pr-4 py-[5px] flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              id="btn_back_from_ai_settings"
              aria-label="Kembali"
              title="Kembali"
              onClick={onClose}
              className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-all"
            >
              <ChevronLeft className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
            </button>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                MASTERFX AI
              </span>
              <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight text-[#131722] dark:text-[#e5e5e5] uppercase leading-tight truncate">
                PENGATURAN AI
              </h1>
            </div>
          </div>

          <button
            type="button"
            id="btn_sync_masterfx_models"
            disabled={isAutoSyncingModels}
            onClick={() =>
              void (activeProvider === 'deatcode'
                ? handleManualSyncDeatcode()
                : handleManualSyncMasterfxModels())
            }
            aria-label={isAutoSyncingModels ? 'Mengecek model AI' : 'Sinkron model AI'}
            title={isAutoSyncingModels ? 'Mengecek model AI' : 'Sinkron model AI'}
            className="pointer-events-auto relative h-[50px] px-4 rounded-full fintech-capsule hover:border-[#ea580c]/50 flex items-center gap-2 text-xs font-bold text-[#131722] dark:text-[#e5e5e5] transition-all cursor-pointer active:scale-95 shrink-0 disabled:opacity-70"
          >
            <RefreshCw className={`w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0 ${isAutoSyncingModels ? 'animate-spin' : ''}`} />
            <span className="whitespace-nowrap">{isAutoSyncingModels ? 'Mengecek' : 'Sinkron'}</span>
          </button>
        </div>
      </header>

      {/* Scrollable Body */}
      <div className="relative z-10 flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 sm:px-6 pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] pb-12">
        <div className="max-w-3xl lg:max-w-4xl mx-auto flex flex-col gap-4">
          {/* Top Provider Switcher — strictly 2 tabs */}
          <nav
            aria-label="Pilih penyedia AI"
            className="fintech-card rounded-2xl p-1.5 grid grid-cols-2 gap-1.5"
          >
            <button
              type="button"
              id="tab_ai_provider_masterfx"
              onClick={() => {
                setErrorMsg(null);
                setSuccessMsg(null);
                aiConfigService.setProvider('masterfx');
              }}
              className={`h-9 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all active:scale-[0.98] cursor-pointer ${
                activeProvider === 'masterfx'
                  ? 'bg-[#ea580c] text-[#ffffff]'
                  : 'text-[#404040] dark:text-[#a3a3a3] hover:bg-[#f5f5f5] dark:hover:bg-[#2a2e39]'
              }`}
            >
              <span>MasterFX AI</span>
            </button>

            <button
              type="button"
              id="tab_ai_provider_deatcode"
              onClick={() => {
                setErrorMsg(null);
                setSuccessMsg(null);
                aiConfigService.setProvider('deatcode');
                void aiConfigService.fetchDeatcodeModels(false);
                if (aiConfigService.getState().deatcodeConnected) {
                  void aiConfigService.refreshDeatcodeBalance();
                }
              }}
              className={`h-9 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-all active:scale-[0.98] cursor-pointer ${
                activeProvider === 'deatcode'
                  ? 'bg-[#ea580c] text-[#ffffff]'
                  : 'text-[#404040] dark:text-[#a3a3a3] hover:bg-[#f5f5f5] dark:hover:bg-[#2a2e39]'
              }`}
            >
              {aiState.deatcodeConnected && (
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    activeProvider === 'deatcode'
                      ? 'bg-[#ffffff]'
                      : 'bg-[#3f8f5a] dark:bg-[#6ec089]'
                  }`}
                />
              )}
              <span>Deatcode AI</span>
            </button>
          </nav>

          {/* Single standalone link to console.deatcode.com (separated from provider tabs) */}
          <a
            id="link_deatcode_console"
            href={DEATCODE_CONSOLE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="fintech-card rounded-2xl px-4 py-2.5 flex items-center justify-between gap-2 text-xs font-bold text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c]/50 transition-all active:scale-[0.99]"
          >
            <span className="truncate">console.deatcode.com</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          </a>

          {/* Status Alerts */}
          {errorMsg && (
            <div className="rounded-xl px-3.5 py-3 bg-[#f5f5f5] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] flex items-start gap-2.5 text-xs text-[#b04b36] dark:text-[#f29d89]">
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

          {activeProvider === 'masterfx' ? (
          <>
          {/* Active Model Summary Card — single clean surface, no nested sub-cards */}
          <section id="section_masterfx_dashboard" className="fintech-card rounded-2xl p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-xl bg-[#f5f5f5] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] flex items-center justify-center shrink-0">
                  <AiBrandIcon
                    brand={`${activeMasterfxModelObj.id} ${activeMasterfxModelObj.name} ${activeMasterfxModelObj.provider}`}
                    className="w-6 h-6"
                  />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold text-[#ea580c] dark:text-[#fb923c] block leading-none mb-1">
                    Model Aktif
                  </span>
                  <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-snug truncate">
                    {activeMasterfxModelObj.name}
                  </h2>
                </div>
              </div>

              <div className="pt-0.5 shrink-0">
                {renderConnectionStatus(modelHealth[`masterfx:${activeMasterfxModelObj.id}`], 'md')}
              </div>
            </div>

            <div className="mt-3.5 pt-3.5 border-t border-[#e5e5e5] dark:border-[#2a2e39] space-y-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#404040] dark:text-[#8a8a8a]">
                <span className="font-semibold text-[#131722] dark:text-[#e5e5e5]">{cleanActiveProvider}</span>
                {showActiveTier && (
                  <>
                    <span aria-hidden="true" className="text-[#e5e5e5] dark:text-[#404040]">·</span>
                    <span>{activeMasterfxModelObj.tier}</span>
                  </>
                )}
                <span aria-hidden="true" className="text-[#e5e5e5] dark:text-[#404040]">·</span>
                <span className="font-mono-num">
                  {onlineModelCount} dari {masterfxModels.length} model online
                </span>
              </div>

              {activeMasterfxModelObj.description && (
                <p className="text-xs sm:text-[13px] text-[#404040] dark:text-[#8a8a8a] leading-relaxed">
                  {activeMasterfxModelObj.description}
                </p>
              )}
            </div>
          </section>

          {/* Model Catalog & Picker */}
          <section id="section_masterfx_models" className="fintech-card rounded-2xl p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
              <div className="min-w-0">
                <h2 className="text-[15px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
                  Pilih Model AI
                </h2>
                <p className="text-xs text-[#737373] dark:text-[#8a8a8a] mt-0.5 truncate">
                  {masterfxModels.length} model tersedia
                  <span aria-hidden="true"> · </span>
                  {masterfxMeta?.source === 'fallback'
                    ? 'Katalog cadangan lokal'
                    : masterfxSyncTimeLabel
                      ? `Sinkron ${masterfxSyncTimeLabel}`
                      : 'Sinkron otomatis'}
                </p>
              </div>
            </div>

            {/* Live Catalog Change Notice (Added / Removed models) */}
            {((masterfxMeta?.addedIds?.length || 0) > 0 || (masterfxMeta?.removedIds?.length || 0) > 0) && (
              <div className="mb-4 rounded-xl px-3.5 py-2.5 bg-[#f5f5f5] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6d4f20] dark:text-[#e6b365]">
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
                <Search className="w-4 h-4 text-[#737373] dark:text-[#8a8a8a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  id="input_search_masterfx_models"
                  value={masterfxSearch}
                  onChange={(e) => setMasterfxSearch(e.target.value)}
                  placeholder="Cari nama atau penyedia model AI..."
                  className="w-full h-10 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] pl-9 pr-9 rounded-xl text-[13px] text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
                />
                {masterfxSearch && (
                  <button
                    type="button"
                    onClick={() => setMasterfxSearch('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#737373] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Group 1: Filter & Status */}
              <div className="space-y-2">
                <span className="block text-[11px] font-semibold text-[#737373] dark:text-[#8a8a8a]">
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
                        className={`h-8 px-3 rounded-full text-[11.5px] font-bold whitespace-nowrap border inline-flex items-center gap-1.5 transition-all active:scale-[0.96] cursor-pointer ${
                          active
                            ? 'bg-[#ea580c] border-[#ea580c] text-[#ffffff]'
                            : 'bg-[#f5f5f5] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] text-[#404040] dark:text-[#e5e5e5] hover:border-[#ea580c]/45'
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
              <div className="space-y-2 pt-3 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                <span className="block text-[11px] font-semibold text-[#737373] dark:text-[#8a8a8a]">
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
                        className={`h-8 px-3 rounded-full text-[11.5px] font-bold whitespace-nowrap border inline-flex items-center gap-1.5 transition-all active:scale-[0.96] cursor-pointer ${
                          active
                            ? 'bg-[#ea580c] border-[#ea580c] text-[#ffffff]'
                            : 'bg-[#f5f5f5] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] text-[#404040] dark:text-[#e5e5e5] hover:border-[#ea580c]/45'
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
              <div className="py-8 px-4 text-center space-y-3 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                <p className="text-xs font-medium text-[#404040] dark:text-[#8a8a8a]">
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
                      className={`w-full rounded-2xl border p-3.5 text-left transition-all active:scale-[0.988] cursor-pointer flex flex-col gap-2.5 ${
                        isSelected
                          ? 'bg-[#ffffff] dark:bg-[#1e222d] border-[#ea580c]'
                          : 'bg-[#ffffff] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] hover:border-[#d4d4d4] dark:hover:border-[#404040]'
                      }`}
                    >
                      {/* Row 1: Brand Symbol, Model Name & Selection Indicator */}
                      <div className="flex items-center justify-between gap-2.5 w-full">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-8 h-8 rounded-lg bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] flex items-center justify-center shrink-0">
                            <AiBrandIcon brand={`${m.id} ${m.name} ${cleanProvider}`} className="w-4 h-4" />
                          </span>
                          <span className="text-[13.5px] font-bold text-[#131722] dark:text-[#e5e5e5] truncate">
                            {m.name}
                          </span>
                        </div>
                        {isSelected ? (
                          <span className="w-5 h-5 rounded-full bg-[#ea580c] text-[#ffffff] flex items-center justify-center shrink-0">
                            <Check className="w-3 h-3" />
                          </span>
                        ) : (
                          <span className="w-5 h-5 rounded-full border border-[#e5e5e5] dark:border-[#404040] bg-[#ffffff] dark:bg-transparent shrink-0" />
                        )}
                      </div>

                      {/* Row 2: Description */}
                      <p className="text-xs text-[#404040] dark:text-[#8a8a8a] leading-relaxed line-clamp-2">
                        {m.description}
                      </p>

                      {/* Row 3: Unboxed Metadata & Inline Live Status */}
                      <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#f0f0f0] dark:border-[#2a2e39] w-full">
                        <div className="flex items-center gap-1.5 min-w-0 text-[11px] text-[#737373] dark:text-[#8a8a8a] truncate">
                          <span className="font-semibold text-[#c2541a] dark:text-[#fb923c] truncate">
                            {cleanProvider}
                          </span>
                          {showTier && (
                            <>
                              <span aria-hidden="true" className="text-[#e5e5e5] dark:text-[#404040]">·</span>
                              <span className="truncate">{m.tier}</span>
                            </>
                          )}
                          {m.isNew && (
                            <>
                              <span aria-hidden="true" className="text-[#e5e5e5] dark:text-[#404040]">·</span>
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
                <h2 className="text-[13.5px] font-bold text-[#131722] dark:text-[#e5e5e5] mb-1">
                  Pengalihan Otomatis
                </h2>
                <p className="text-xs text-[#404040] dark:text-[#8a8a8a] leading-relaxed">
                  Jika model yang sedang dipilih sedang offline, MasterFX AI otomatis beralih ke
                  model lain yang tersedia agar analisa pasar dan tanya jawab tetap berjalan lancar.
                </p>
              </div>
            </div>
          </section>
          </>
          ) : (
          <>
            {/* Deatcode Login / Account & Token Balance Card */}
            {!aiState.deatcodeConnected ? (
              <section id="section_deatcode_login" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-start gap-3 mb-4">
                  <div className="w-10 h-10 rounded-xl bg-[#fff7ed] dark:bg-[#2a2018] border border-[#ea580c]/25 flex items-center justify-center shrink-0">
                    <KeyRound className="w-5 h-5 text-[#ea580c] dark:text-[#fb923c]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-[15px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight">
                      Login dengan API Key Deatcode
                    </h2>
                    <p className="text-xs text-[#737373] dark:text-[#8a8a8a] mt-1 leading-relaxed">
                      Masukkan key <span className="font-mono-num font-semibold text-[#131722] dark:text-[#e5e5e5]">dc_live_...</span> dari console.deatcode.com untuk mengaktifkan model Deatcode dan memantau sisa token.
                    </p>
                  </div>
                </div>

                <form onSubmit={(e) => void handleDeatcodeLogin(e)} className="space-y-3">
                  <div className="relative">
                    <input
                      id="input_deatcode_api_key"
                      type={showDeatcodeKey ? 'text' : 'password'}
                      value={deatcodeKeyInput}
                      onChange={(e) => setDeatcodeKeyInput(e.target.value)}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="dc_live_xxxxxxxxxxxxxxxx"
                      className="w-full h-11 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] pl-3.5 pr-11 rounded-xl text-[13px] font-mono-num text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
                    />
                    <button
                      type="button"
                      onClick={() => setShowDeatcodeKey((prev) => !prev)}
                      aria-label={showDeatcodeKey ? 'Sembunyikan API key' : 'Tampilkan API key'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#737373] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer"
                    >
                      {showDeatcodeKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      id="btn_deatcode_login"
                      disabled={isDeatcodeLoggingIn}
                      className="h-10 px-5 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-[#ffffff] text-xs font-bold flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer disabled:opacity-65"
                    >
                      {isDeatcodeLoggingIn ? (
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      ) : (
                        <KeyRound className="w-4 h-4 shrink-0" />
                      )}
                      <span>{isDeatcodeLoggingIn ? 'Memverifikasi...' : 'Masuk & Cek Token'}</span>
                    </button>
                  </div>

                  <p className="text-[11px] text-[#737373] dark:text-[#8a8a8a] leading-relaxed">
                    Demi keamanan, API key hanya disimpan sementara di memori server untuk sesi aktif ini dan tidak disimpan di browser Anda.
                  </p>
                </form>
              </section>
            ) : (
              <section id="section_deatcode_account" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-[#fff7ed] dark:bg-[#2a2018] border border-[#ea580c]/25 flex items-center justify-center shrink-0">
                      <Coins className="w-5 h-5 text-[#ea580c] dark:text-[#fb923c]" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 mb-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#3f8f5a] dark:bg-[#6ec089] shrink-0" />
                        <span className="text-[11px] font-semibold text-[#2f6b43] dark:text-[#6ec089]">
                          Terhubung
                        </span>
                        {aiState.deatcodeBalance?.plan && (
                          <>
                            <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                            <span className="text-[11px] font-semibold text-[#ea580c] dark:text-[#fb923c] uppercase">
                              {aiState.deatcodeBalance.plan}
                            </span>
                          </>
                        )}
                      </div>
                      <h2 className="text-lg sm:text-xl font-extrabold font-mono-num tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-none">
                        {aiState.deatcodeBalance
                          ? `${Math.round(aiState.deatcodeBalance.tokens).toLocaleString('id-ID')} Token`
                          : 'Memuat token...'}
                      </h2>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      id="btn_refresh_deatcode_balance"
                      disabled={isRefreshingBalance}
                      onClick={() => void handleRefreshDeatcodeBalance()}
                      className="h-9 px-3 rounded-xl fintech-pill-inactive text-xs font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/50 flex items-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] ${isRefreshingBalance ? 'animate-spin' : ''}`} />
                      <span className="hidden sm:inline">Cek Saldo</span>
                    </button>
                    <button
                      type="button"
                      id="btn_deatcode_logout"
                      onClick={() => void handleLogoutDeatcode()}
                      className="h-9 px-3 rounded-xl border border-[#e5e5e5] dark:border-[#363a45] bg-[#f5f5f5] dark:bg-[#2a2e39] hover:border-[#b04b36]/50 text-xs font-bold text-[#b04b36] dark:text-[#f29d89] flex items-center gap-1.5 cursor-pointer active:scale-95"
                    >
                      <LogOut className="w-3.5 h-3.5 shrink-0" />
                      <span>Keluar</span>
                    </button>
                  </div>
                </div>

                <div className="mt-3.5 pt-3.5 border-t border-[#e5e5e5] dark:border-[#2a2e39] flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#404040] dark:text-[#8a8a8a]">
                  <span className="font-mono-num">
                    Key: <strong className="text-[#131722] dark:text-[#e5e5e5]">{aiState.deatcodeMaskedKey || 'dc_live_••••'}</strong>
                  </span>
                  {aiState.deatcodeBalance && (
                    <>
                      <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                      <span className="font-mono-num">
                        Saldo: <strong className="text-[#131722] dark:text-[#e5e5e5]">${aiState.deatcodeBalance.balanceUsd.toFixed(2)}</strong>
                      </span>
                      <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                      <span className="font-mono-num">
                        Estimasi: <strong className="text-[#131722] dark:text-[#e5e5e5]">Rp {Math.round(aiState.deatcodeBalance.rupiah).toLocaleString('id-ID')}</strong>
                      </span>
                    </>
                  )}
                  {activeDeatcodeModelObj && (
                    <>
                      <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                      <span>
                        Model aktif: <strong className="text-[#ea580c] dark:text-[#fb923c]">{activeDeatcodeModelObj.name}</strong>
                      </span>
                    </>
                  )}
                </div>
              </section>
            )}

            {/* Deatcode Model Catalog & Picker */}
            <section id="section_deatcode_models" className="fintech-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                <div className="min-w-0">
                  <h2 className="text-[15px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
                    Pilih Model Deatcode AI
                  </h2>
                  <p className="text-xs text-[#737373] dark:text-[#8a8a8a] mt-0.5 truncate">
                    {deatcodeModels.length} model tersedia
                    <span aria-hidden="true"> · </span>
                    {deatcodeSyncTimeLabel ? `Sinkron ${deatcodeSyncTimeLabel}` : 'Katalog console.deatcode.com'}
                  </p>
                </div>
              </div>

              <div className="space-y-3.5 mb-4">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#737373] dark:text-[#8a8a8a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    id="input_search_deatcode_models"
                    value={deatcodeSearch}
                    onChange={(e) => setDeatcodeSearch(e.target.value)}
                    placeholder="Cari model atau vendor Deatcode..."
                    className="w-full h-10 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] pl-9 pr-9 rounded-xl text-[13px] text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
                  />
                  {deatcodeSearch && (
                    <button
                      type="button"
                      onClick={() => setDeatcodeSearch('')}
                      aria-label="Hapus pencarian"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#737373] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {deatcodeFilterTabs.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {deatcodeFilterTabs.map((tab) => {
                      const active = deatcodeFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setDeatcodeFilter(tab.id)}
                          className={`h-8 px-3 rounded-full text-[11.5px] font-bold whitespace-nowrap border inline-flex items-center gap-1.5 transition-all active:scale-[0.96] cursor-pointer font-mono-num ${
                            active
                              ? 'bg-[#ea580c] border-[#ea580c] text-[#ffffff]'
                              : 'bg-[#f5f5f5] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] text-[#404040] dark:text-[#e5e5e5] hover:border-[#ea580c]/45'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {deatcodeModels.length === 0 ? (
                <div className="py-8 px-4 text-center space-y-3 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                  <p className="text-xs font-medium text-[#404040] dark:text-[#8a8a8a]">
                    Belum ada daftar model Deatcode. Tekan Sinkron untuk memuat katalog terbaru.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleManualSyncDeatcode()}
                    className="h-9 px-4 rounded-lg fintech-pill-inactive text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c]/50 cursor-pointer"
                  >
                    Muat Katalog Deatcode
                  </button>
                </div>
              ) : filteredDeatcodeModels.length === 0 ? (
                <div className="py-8 px-4 text-center space-y-3 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                  <p className="text-xs font-medium text-[#404040] dark:text-[#8a8a8a]">
                    Tidak ada model Deatcode yang cocok dengan pencarian ini.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setDeatcodeSearch('');
                      setDeatcodeFilter('ALL');
                    }}
                    className="h-9 px-4 rounded-lg fintech-pill-inactive text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c]/50 cursor-pointer"
                  >
                    Tampilkan Semua ({deatcodeModels.length})
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredDeatcodeModels.map((m) => {
                    const isSelected = (aiState.deatcodeModel || DEATCODE_DEFAULT_MODEL) === m.id;
                    const ctxLabel = formatContextLimit(m.maxInput);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          aiConfigService.setDeatcodeModel(m.id);
                          setSuccessMsg(`Model Deatcode aktif: ${m.name}.`);
                          setErrorMsg(null);
                        }}
                        className={`w-full rounded-2xl border p-3.5 text-left transition-all active:scale-[0.988] cursor-pointer flex flex-col gap-2.5 ${
                          isSelected
                            ? 'bg-[#ffffff] dark:bg-[#1e222d] border-[#ea580c]'
                            : 'bg-[#ffffff] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] hover:border-[#d4d4d4] dark:hover:border-[#404040]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2.5 w-full">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-8 h-8 rounded-lg bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] flex items-center justify-center shrink-0">
                              <AiBrandIcon brand={`${m.id} ${m.name} ${m.vendor}`} className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <span className="text-[13.5px] font-bold text-[#131722] dark:text-[#e5e5e5] truncate block">
                                {m.name}
                              </span>
                              <span className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] truncate block">
                                {m.id}
                              </span>
                            </div>
                          </div>
                          {isSelected ? (
                            <span className="w-5 h-5 rounded-full bg-[#ea580c] text-[#ffffff] flex items-center justify-center shrink-0">
                              <Check className="w-3 h-3" />
                            </span>
                          ) : (
                            <span className="w-5 h-5 rounded-full border border-[#e5e5e5] dark:border-[#404040] bg-[#ffffff] dark:bg-transparent shrink-0" />
                          )}
                        </div>

                        {m.blurb && (
                          <p className="text-xs text-[#404040] dark:text-[#8a8a8a] leading-relaxed line-clamp-2">
                            {m.blurb}
                          </p>
                        )}

                        <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-[#f0f0f0] dark:border-[#2a2e39] w-full text-[11px] text-[#737373] dark:text-[#8a8a8a]">
                          <div className="flex items-center gap-1.5 min-w-0 truncate">
                            <span className="font-semibold text-[#c2541a] dark:text-[#fb923c] truncate">
                              {m.vendor || 'Deatcode'}
                            </span>
                            {m.tier && (
                              <>
                                <span aria-hidden="true" className="text-[#e5e5e5] dark:text-[#404040]">·</span>
                                <span className="capitalize truncate">{m.tier}</span>
                              </>
                            )}
                            {ctxLabel && (
                              <>
                                <span aria-hidden="true" className="text-[#e5e5e5] dark:text-[#404040]">·</span>
                                <span className="font-mono-num shrink-0">{ctxLabel}</span>
                              </>
                            )}
                          </div>
                          <span className="font-mono-num font-semibold text-[#131722] dark:text-[#e5e5e5] shrink-0">
                            {m.free
                              ? 'Gratis'
                              : `$${m.priceInput} / $${m.priceOutput}`}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </>
          )}
        </div>
      </div>
    </motion.div>
  );
};
