import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  ReceiptText,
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
  computeZrouterSwapQuote,
  formatZrouterTokens,
  getSwitchablePlanTokens,
  isZrouterModelLocked,
  ZROUTER_BILLING_URL,
  ZROUTER_CONSOLE_URL,
  ZROUTER_DEFAULT_MODEL,
  ZROUTER_WORKSPACE_URL,
  ZrouterCatalogEntry,
  ZrouterModelMeta,
  ZrouterTokenPlanInfo,
  ZrouterTransactionItem,
  ZrouterUsageReport,
} from '../services/aiConfigService';
import { AiBrandIcon, ZrouterBrandIcon } from './AiBrandIcon';
import { ProfessionalSelect, SelectOption } from './ProfessionalSelect';

function toLocalDateInput(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getDefaultUsageRange(): { since: string; until: string; maxDate: string } {
  const today = new Date();
  const start = new Date(today);
  start.setDate(start.getDate() - 29);
  const maxDate = toLocalDateInput(today);
  return { since: toLocalDateInput(start), until: maxDate, maxDate };
}

interface AiSettingsPageProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AiSettingsPage: React.FC<AiSettingsPageProps> = ({ isOpen, onClose }) => {
  const [aiState, setAiState] = useState<AiConfigState>(() => aiConfigService.getState());
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isAutoSyncingModels, setIsAutoSyncingModels] = useState<boolean>(false);
  const defaultRange = useMemo(() => getDefaultUsageRange(), []);
  const [zrouterKeyInput, setZrouterKeyInput] = useState<string>('');
  const [showZrouterKey, setShowZrouterKey] = useState<boolean>(false);
  const [isZrouterLoggingIn, setIsZrouterLoggingIn] = useState<boolean>(false);
  const [isRefreshingZrouter, setIsRefreshingZrouter] = useState<boolean>(false);
  const [zrouterSearch, setZrouterSearch] = useState<string>('');
  const [zrouterFilter, setZrouterFilter] = useState<string>('ALL');
  const [zrouterSince, setZrouterSince] = useState<string>(defaultRange.since);
  const [zrouterUntil, setZrouterUntil] = useState<string>(defaultRange.until);
  const [zrouterUsageReport, setZrouterUsageReport] = useState<ZrouterUsageReport | null>(null);
  const [zrouterUsageLoading, setZrouterUsageLoading] = useState<boolean>(false);
  const [zrouterUsageError, setZrouterUsageError] = useState<string | null>(null);
  const [usageTab, setUsageTab] = useState<'usage' | 'transactions'>('usage');
  const [zrouterTxItems, setZrouterTxItems] = useState<ZrouterTransactionItem[]>([]);
  const [zrouterTxLoading, setZrouterTxLoading] = useState<boolean>(false);
  const [zrouterTxError, setZrouterTxError] = useState<string | null>(null);
  const [zrouterTxLoaded, setZrouterTxLoaded] = useState<boolean>(false);
  const [isExportingUsage, setIsExportingUsage] = useState<boolean>(false);
  const [showExhaustedPlans, setShowExhaustedPlans] = useState<boolean>(false);
  const [swapPlan, setSwapPlan] = useState<ZrouterTokenPlanInfo | null>(null);
  const [swapTargetModel, setSwapTargetModel] = useState<string>('');
  const [swapAmountInput, setSwapAmountInput] = useState<string>('');
  const [catalogModels, setCatalogModels] = useState<ZrouterCatalogEntry[]>([]);
  const [catalogLoading, setCatalogLoading] = useState<boolean>(false);
  const [modelHealth, setModelHealth] = useState<
    Record<string, { status: 'checking' | 'ok' | 'error'; latencyMs?: number }>
  >({});

  const zrouterModels = useMemo(
    () => aiState.zrouterModels || [],
    [aiState.zrouterModels]
  );

  useEffect(() => {
    const unsub = aiConfigService.subscribe(() => {
      setAiState({ ...aiConfigService.getState() });
    });
    return unsub;
  }, []);

  // Automatically sync zrouter.dev session/catalog whenever opened
  useEffect(() => {
    if (!isOpen) return;

    void aiConfigService.restoreZrouterSession();
    const intervalId = window.setInterval(() => {
      if (aiConfigService.getState().zrouterConnected) {
        void aiConfigService.fetchZrouterModels(false);
      }
    }, 5 * 60_000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isOpen]);

  const loadZrouterUsageReport = useCallback(async (since: string, until: string) => {
    if (!aiConfigService.getState().zrouterConnected) return;
    setZrouterUsageLoading(true);
    setZrouterUsageError(null);
    try {
      const res = await aiConfigService.fetchZrouterUsage(since, until);
      if (!res.ok || !res.report) {
        setZrouterUsageError(res.error || 'Gagal memuat data pemakaian zrouter.dev.');
        return;
      }
      setZrouterUsageReport(res.report);
    } finally {
      setZrouterUsageLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !aiState.zrouterConnected) return;
    void loadZrouterUsageReport(zrouterSince, zrouterUntil);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, aiState.zrouterConnected]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (swapPlan) {
          setSwapPlan(null);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose, swapPlan]);

  const loadZrouterTransactions = useCallback(async () => {
    if (!aiConfigService.getState().zrouterConnected) return;
    setZrouterTxLoading(true);
    setZrouterTxError(null);
    try {
      const res = await aiConfigService.fetchZrouterTransactions(25);
      if (!res.ok) {
        setZrouterTxError(res.error || 'Gagal memuat riwayat transaksi zrouter.dev.');
        return;
      }
      setZrouterTxItems(res.items);
      setZrouterTxLoaded(true);
    } finally {
      setZrouterTxLoading(false);
    }
  }, []);

  const handleOpenSwapModal = async (plan: ZrouterTokenPlanInfo) => {
    setSwapPlan(plan);
    setSwapAmountInput('');
    setCatalogLoading(true);
    try {
      const res = await aiConfigService.fetchZrouterCatalog(false);
      if (res.ok && res.models.length > 0) {
        setCatalogModels(res.models);
        const candidates = res.models.filter(
          (c) => c.supportsTokenPlan && !c.freeEvent && c.id.toLowerCase() !== plan.model.toLowerCase()
        );
        if (candidates.length > 0) {
          setSwapTargetModel((prev) =>
            prev && candidates.some((c) => c.id === prev) ? prev : candidates[0].id
          );
        }
      }
    } finally {
      setCatalogLoading(false);
    }
  };

  const handleExportUsageCsv = async () => {
    setIsExportingUsage(true);
    setErrorMsg(null);
    try {
      const res = await aiConfigService.exportZrouterData({
        kind: usageTab === 'transactions' ? 'transactions' : 'usage',
        format: 'csv',
        since: zrouterSince,
        until: zrouterUntil,
      });
      if (!res.ok) {
        setErrorMsg(res.error || 'Gagal mengekspor data zrouter.dev.');
      } else {
        setSuccessMsg('File CSV berhasil diunduh dari zrouter.dev.');
      }
    } finally {
      setIsExportingUsage(false);
    }
  };

  const handleManualSyncZrouter = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsAutoSyncingModels(true);
    try {
      const models = await aiConfigService.fetchZrouterModels(true);
      if (aiConfigService.getState().zrouterConnected) {
        const stRes = await aiConfigService.refreshZrouterStatus();
        void loadZrouterUsageReport(zrouterSince, zrouterUntil);
        if (!stRes.ok && stRes.error) {
          setErrorMsg(stRes.error);
          return;
        }
      }
      setSuccessMsg(`Katalog zrouter.dev disinkronkan: ${models.length} model aktif tersedia.`);
    } finally {
      setIsAutoSyncingModels(false);
    }
  };

  const handleZrouterLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const key = zrouterKeyInput.trim();
    if (!key) {
      setErrorMsg('Masukkan API key zrouter.dev (contoh: zr_...) terlebih dahulu.');
      return;
    }
    setIsZrouterLoggingIn(true);
    try {
      const res = await aiConfigService.loginZrouter(key);
      if (!res.ok) {
        setErrorMsg(res.error || 'Login zrouter.dev gagal.');
        return;
      }
      setZrouterKeyInput('');
      setShowZrouterKey(false);
      const countText =
        res.models && res.models.length > 0 ? ` ${res.models.length} model aktif tersedia.` : '';
      setSuccessMsg(`Berhasil masuk ke zrouter.dev.${countText}`);
    } finally {
      setIsZrouterLoggingIn(false);
    }
  };

  const handleRefreshZrouterStatus = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsRefreshingZrouter(true);
    try {
      const res = await aiConfigService.refreshZrouterStatus();
      void loadZrouterUsageReport(zrouterSince, zrouterUntil);
      if (!res.ok) {
        setErrorMsg(res.error || 'Gagal menyegarkan status akun zrouter.dev.');
        return;
      }
      const acc = res.account;
      const detail =
        acc?.tokens !== null && acc?.tokens !== undefined && acc.tokens > 0
          ? `${formatZrouterTokens(acc.tokens)} token`
          : acc?.balanceUsd !== null && acc?.balanceUsd !== undefined
            ? `$${acc.balanceUsd.toFixed(2)}`
            : 'Akun aktif';
      setSuccessMsg(`Status zrouter.dev diperbarui: ${detail}.`);
    } finally {
      setIsRefreshingZrouter(false);
    }
  };

  const handleApplyZrouterUsagePreset = (days: number) => {
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - (days - 1));
    const nextSince = toLocalDateInput(start);
    const nextUntil = toLocalDateInput(end);
    setZrouterSince(nextSince);
    setZrouterUntil(nextUntil);
    void loadZrouterUsageReport(nextSince, nextUntil);
  };

  const handleSelectZrouterModel = async (model: ZrouterModelMeta) => {
    if (isZrouterModelLocked(model)) {
      return;
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    const setRes = aiConfigService.setZrouterModel(model.id);
    if (!setRes.ok) {
      setErrorMsg(setRes.error || `Model ${model.name} terkunci untuk akun Anda.`);
      return;
    }
    const key = `zrouter:${model.id}`;
    setModelHealth((prev) => ({ ...prev, [key]: { status: 'checking' } }));
    const check = await aiConfigService.checkZrouterModelHealth(model.id);
    setModelHealth((prev) => ({
      ...prev,
      [key]: { status: check.ok ? 'ok' : 'error', latencyMs: check.latencyMs },
    }));
    if (check.ok) {
      setSuccessMsg(`Model zrouter.dev aktif: ${model.name} (${AI_MODEL_READY_MESSAGE}).`);
    } else {
      setErrorMsg(`Model ${model.name} tidak tersedia atau terkunci untuk akun Anda.`);
    }
  };

  const handleLogoutZrouter = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setZrouterUsageReport(null);
    setZrouterUsageError(null);
    setZrouterTxItems([]);
    setZrouterTxLoaded(false);
    setSwapPlan(null);
    await aiConfigService.logoutZrouter();
    setSuccessMsg('Berhasil keluar dari zrouter.dev.');
  };

  const formatContextLimit = (num: number): string => {
    if (!num || num <= 0) return '';
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(num % 1_000_000 === 0 ? 0 : 1)}M ctx`;
    if (num >= 1_000) return `${Math.round(num / 1_000)}K ctx`;
    return `${num} ctx`;
  };

  const activeZrouterModelObj: ZrouterModelMeta | undefined = useMemo(
    () =>
      zrouterModels.find((m) => m.id === (aiState.zrouterModel || ZROUTER_DEFAULT_MODEL)) ||
      zrouterModels[0],
    [zrouterModels, aiState.zrouterModel]
  );

  const unlockedModelsCount = useMemo(
    () => zrouterModels.filter((m) => !isZrouterModelLocked(m)).length,
    [zrouterModels]
  );

  const lockedModelsCount = useMemo(
    () => zrouterModels.filter((m) => isZrouterModelLocked(m)).length,
    [zrouterModels]
  );

  const zrouterFilterGroups = useMemo(() => {
    const vendors = new Map<string, number>();
    let flagshipCount = 0;
    let balancedCount = 0;
    let fastCount = 0;
    for (const m of zrouterModels) {
      const t = String(m.tier || '').toLowerCase();
      if (t === 'flagship') flagshipCount++;
      if (t === 'balanced') balancedCount++;
      if (t === 'fast') fastCount++;
      const v = (m.vendor || 'ZRouter').trim();
      vendors.set(v, (vendors.get(v) || 0) + 1);
    }
    const tierTabs: Array<{ id: string; label: string; brand: string }> = [
      { id: 'ALL', label: `Semua (${zrouterModels.length})`, brand: 'all' },
    ];
    if (unlockedModelsCount > 0 && lockedModelsCount > 0) {
      tierTabs.push({ id: 'unlocked', label: `Aktif (${unlockedModelsCount})`, brand: 'all' });
    }
    if (flagshipCount > 0) {
      tierTabs.push({ id: 'tier:flagship', label: `Flagship (${flagshipCount})`, brand: 'flagship' });
    }
    if (balancedCount > 0) {
      tierTabs.push({ id: 'tier:balanced', label: `Balanced (${balancedCount})`, brand: 'balanced' });
    }
    if (fastCount > 0) {
      tierTabs.push({ id: 'tier:fast', label: `Fast (${fastCount})`, brand: 'fast' });
    }
    const vendorTabs: Array<{ id: string; label: string; brand: string }> = [];
    Array.from(vendors.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([vendor, count]) => {
        vendorTabs.push({ id: `vendor:${vendor}`, label: `${vendor} (${count})`, brand: vendor });
      });
    return { tierTabs, vendorTabs };
  }, [zrouterModels, unlockedModelsCount, lockedModelsCount]);

  const filteredZrouterModels = useMemo(() => {
    const q = zrouterSearch.trim().toLowerCase();
    return zrouterModels.filter((m) => {
      if (zrouterFilter === 'unlocked' && isZrouterModelLocked(m)) {
        return false;
      }
      if (zrouterFilter === 'tier:flagship' && String(m.tier || '').toLowerCase() !== 'flagship') {
        return false;
      }
      if (zrouterFilter === 'tier:balanced' && String(m.tier || '').toLowerCase() !== 'balanced') {
        return false;
      }
      if (zrouterFilter === 'tier:fast' && String(m.tier || '').toLowerCase() !== 'fast') {
        return false;
      }
      if (zrouterFilter.startsWith('vendor:')) {
        const target = zrouterFilter.slice('vendor:'.length);
        if ((m.vendor || 'ZRouter').trim() !== target) return false;
      }
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        (m.vendor || '').toLowerCase().includes(q) ||
        (m.blurb || '').toLowerCase().includes(q)
      );
    });
  }, [zrouterModels, zrouterSearch, zrouterFilter]);

  const zrouterSyncTimeLabel = useMemo(() => {
    if (!aiState.zrouterCatalogFetchedAt) return null;
    try {
      return new Date(aiState.zrouterCatalogFetchedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return null;
    }
  }, [aiState.zrouterCatalogFetchedAt]);

  const zrouterPrimaryHeadline = useMemo(() => {
    const acc = aiState.zrouterAccount;
    if (!acc) return 'Akun Terhubung';
    if (typeof acc.tokens === 'number' && Number.isFinite(acc.tokens) && acc.tokens > 0) {
      return `${formatZrouterTokens(acc.tokens)} token`;
    }
    if (typeof acc.balanceUsd === 'number' && Number.isFinite(acc.balanceUsd)) {
      return `$${acc.balanceUsd.toFixed(2)}`;
    }
    if (acc.plan) return acc.plan;
    return 'Akun Terhubung';
  }, [aiState.zrouterAccount]);

  const activeTokenPlans = useMemo(() => {
    const plans = aiState.zrouterAccount?.tokenPlans;
    if (!Array.isArray(plans)) return [];
    return plans.filter((p) => p.status === 'active' && p.remainingTokens > 0);
  }, [aiState.zrouterAccount]);

  const exhaustedTokenPlans = useMemo(() => {
    const plans = aiState.zrouterAccount?.tokenPlans;
    if (!Array.isArray(plans)) return [];
    return plans.filter((p) => p.status !== 'active' || p.remainingTokens <= 0);
  }, [aiState.zrouterAccount]);

  const activeTokenPlansCount = activeTokenPlans.length;

  const swapTargetOptions = useMemo(() => {
    if (!swapPlan) return [];
    return catalogModels
      .filter(
        (c) =>
          c.supportsTokenPlan &&
          !c.freeEvent &&
          c.id.toLowerCase() !== swapPlan.model.toLowerCase()
      )
      .sort((a, b) => (a.displayName || a.id).localeCompare(b.displayName || b.id));
  }, [catalogModels, swapPlan]);

  const swapSelectOptions = useMemo<SelectOption[]>(
    () =>
      swapTargetOptions.map((opt) => ({
        label: opt.displayName || opt.id,
        value: opt.id,
      })),
    [swapTargetOptions]
  );

  const swapQuote = useMemo(() => {
    if (!swapPlan) return null;
    const maxSwitchable = getSwitchablePlanTokens(swapPlan);
    const fromCat = catalogModels.find(
      (c) => c.id.toLowerCase() === swapPlan.model.toLowerCase()
    );
    const fromModelMeta = zrouterModels.find(
      (m) => m.id.toLowerCase() === swapPlan.model.toLowerCase()
    );
    const toCat = catalogModels.find((c) => c.id === swapTargetModel);
    const parsedAmount = Number(String(swapAmountInput || '').replace(/[^\d]/g, '')) || 0;
    return computeZrouterSwapQuote({
      fromBaseTokensPerUsd: fromCat?.baseTokensPerUsd || fromModelMeta?.baseTokensPerUsd || 0,
      toBaseTokensPerUsd: toCat?.baseTokensPerUsd || 0,
      tokensToSwap: parsedAmount,
      maxSwitchableTokens: maxSwitchable,
    });
  }, [swapPlan, swapTargetModel, swapAmountInput, catalogModels, zrouterModels]);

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

  const planBadgeLabel = useMemo(() => {
    const acc = aiState.zrouterAccount;
    if (!acc) return null;
    if (acc.planType === 'hybrid') return 'Token Plan + PAYG';
    if (acc.planType === 'token') return `Token Plan (${activeTokenPlansCount || 1})`;
    if (acc.planType === 'payg') return 'Pay-As-You-Go';
    if (acc.plan) return acc.plan;
    return null;
  }, [aiState.zrouterAccount, activeTokenPlansCount]);

  const rawTotal = aiState.zrouterRawTotalModels || zrouterModels.length;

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
      {/* Floating Split-Capsule Header — matches other menus & full-page views */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-3xl lg:max-w-4xl mx-auto w-full flex items-center justify-between gap-2.5">
          {/* Left Capsule */}
          <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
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
              <span className="text-[9.5px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5">
                ZROUTER AI
              </span>
              <h1 className="text-[13.5px] sm:text-[15px] font-black font-sans tracking-tight text-[#131722] dark:text-[#e5e5e5] uppercase leading-tight whitespace-nowrap">
                PENGATURAN AI
              </h1>
            </div>
          </div>

          {/* Right Capsule */}
          <button
            type="button"
            id="btn_sync_ai_models"
            disabled={isAutoSyncingModels}
            onClick={() => void handleManualSyncZrouter()}
            aria-label={isAutoSyncingModels ? 'Mengecek model AI' : 'Sinkron model AI'}
            title={isAutoSyncingModels ? 'Mengecek model AI' : 'Sinkron model AI'}
            className="pointer-events-auto relative h-[50px] px-4 rounded-full fintech-capsule hover:border-[#ea580c]/50 flex items-center gap-1.5 text-xs font-bold text-[#131722] dark:text-[#e5e5e5] transition-all cursor-pointer active:scale-95 shrink-0 disabled:opacity-70"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0 ${isAutoSyncingModels ? 'animate-spin' : ''}`} />
            <span className="whitespace-nowrap">{isAutoSyncingModels ? 'Mengecek' : 'Sinkron'}</span>
          </button>
        </div>
      </header>

      {/* Scrollable Body — glides cleanly beneath floating header capsules */}
      <div className="relative z-10 flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 sm:px-6 pt-[calc(max(10px,env(safe-area-inset-top,10px))+62px)] pb-12">
        <div className="max-w-3xl lg:max-w-4xl mx-auto flex flex-col gap-3.5">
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

          {/* zrouter.dev Login / Account & Balance Card */}
          {!aiState.zrouterConnected ? (
            <section id="section_zrouter_login" className="fintech-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-start gap-3 mb-4">
                <ZrouterBrandIcon className="w-10 h-10 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight">
                    Hubungkan Akun{' '}
                    <span className="whitespace-nowrap">zrouter.dev</span>
                  </h2>
                  <p className="text-xs text-[#737373] dark:text-[#8a8a8a] mt-1 leading-relaxed">
                    Masukkan API key{' '}
                    <span className="font-mono-num font-semibold text-[#131722] dark:text-[#e5e5e5]">zr_...</span>{' '}
                    untuk mengakses model{' '}
                    <span className="whitespace-nowrap">zrouter.dev</span>{' '}
                    (kode, mapping chart, dan analisa) serta memantau pemakaian secara real-time.
                  </p>
                </div>
              </div>

              <form onSubmit={(e) => void handleZrouterLogin(e)} autoComplete="off" className="space-y-3">
                <div className="relative">
                  <input
                    id="input_zrouter_api_key"
                    name="zrouter_api_key"
                    type={showZrouterKey ? 'text' : 'password'}
                    value={zrouterKeyInput}
                    onChange={(e) => setZrouterKeyInput(e.target.value)}
                    autoComplete="new-password"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    data-lpignore="true"
                    data-1p-ignore="true"
                    data-form-type="other"
                    placeholder="zr_xxxxxxxx_xxxxxxxxxxxxxxxx"
                    className="w-full h-11 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] pl-3.5 pr-11 rounded-xl text-[13px] font-mono-num text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
                  />
                  <button
                    type="button"
                    onClick={() => setShowZrouterKey((prev) => !prev)}
                    aria-label={showZrouterKey ? 'Sembunyikan API key' : 'Tampilkan API key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#737373] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer"
                  >
                    {showZrouterKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    id="btn_zrouter_login"
                    disabled={isZrouterLoggingIn}
                    className="flex-1 min-w-0 h-11 px-4 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-[#ffffff] text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap transition-all active:scale-[0.98] cursor-pointer disabled:opacity-65"
                  >
                    {isZrouterLoggingIn ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <KeyRound className="w-4 h-4 shrink-0" />
                    )}
                    <span>{isZrouterLoggingIn ? 'Memverifikasi...' : 'Masuk & Cek Akun'}</span>
                  </button>

                  <a
                    id="link_zrouter_console"
                    href={ZROUTER_CONSOLE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Buka zrouter.dev"
                    aria-label="Buka zrouter.dev"
                    className="h-11 px-3.5 sm:px-4 rounded-xl border border-[#ea580c]/30 bg-[#fff7ed] dark:bg-[#2a2018] hover:border-[#ea580c]/60 text-[#ea580c] dark:text-[#fb923c] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-all active:scale-[0.98]"
                  >
                    <ZrouterBrandIcon className="w-4 h-4 shrink-0" />
                    <span>zrouter.dev</span>
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                </div>

                <div className="pt-2 border-t border-[#f0f0f0] dark:border-[#2a2e39] flex items-start gap-2 text-[11px] text-[#737373] dark:text-[#8a8a8a] leading-relaxed">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#2f6b43] dark:text-[#6ec089] shrink-0 mt-0.5" />
                  <span>
                    Keamanan terenkripsi AES-256 dengan sesi server HttpOnly. API key Anda tidak pernah disimpan di penyimpanan browser.
                  </span>
                </div>
              </form>
            </section>
          ) : (
            <>
              <section id="section_zrouter_account" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                    <ZrouterBrandIcon className="w-10 h-10 sm:w-11 sm:h-11 shrink-0 rounded-xl" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#3f8f5a] dark:bg-[#6ec089] shrink-0" />
                        <span className="text-[11px] font-semibold text-[#2f6b43] dark:text-[#6ec089] whitespace-nowrap">
                          Terhubung
                        </span>
                      </div>
                      <h2
                        title={zrouterPrimaryHeadline}
                        className="text-[15px] sm:text-xl font-extrabold font-mono-num tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight whitespace-nowrap"
                      >
                        {zrouterPrimaryHeadline}
                      </h2>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      id="btn_refresh_zrouter_status"
                      disabled={isRefreshingZrouter}
                      onClick={() => void handleRefreshZrouterStatus()}
                      title="Cek Status zrouter.dev"
                      aria-label="Cek Status zrouter.dev"
                      className="h-9 px-2.5 sm:px-3 rounded-xl fintech-pill-inactive text-xs font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/50 flex items-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] ${isRefreshingZrouter ? 'animate-spin' : ''}`} />
                      <span className="hidden sm:inline whitespace-nowrap">Refresh</span>
                    </button>
                    <button
                      type="button"
                      id="btn_zrouter_logout"
                      onClick={() => void handleLogoutZrouter()}
                      className="h-9 px-2.5 sm:px-3 rounded-xl border border-[#e5e5e5] dark:border-[#363a45] bg-[#f5f5f5] dark:bg-[#2a2e39] hover:border-[#b04b36]/50 text-xs font-bold text-[#b04b36] dark:text-[#f29d89] flex items-center gap-1 sm:gap-1.5 cursor-pointer active:scale-95"
                    >
                      <LogOut className="w-3.5 h-3.5 shrink-0" />
                      <span className="whitespace-nowrap">Keluar</span>
                    </button>
                  </div>
                </div>

                {/* Symmetrical 2x2 Account Detail Grid */}
                <div className="mt-4 pt-3.5 border-t border-[#e5e5e5] dark:border-[#2a2e39] grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2.5 min-w-0">
                    <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a] mb-0.5">
                      API Key
                    </span>
                    <span className="block text-xs font-bold font-mono-num text-[#131722] dark:text-[#e5e5e5] break-all">
                      {aiState.zrouterMaskedKey || 'zr_••••'}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2.5 min-w-0">
                    <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a] mb-0.5">
                      Saldo PAYG
                    </span>
                    <span className="block text-xs font-bold font-mono-num text-[#131722] dark:text-[#e5e5e5] truncate">
                      {aiState.zrouterAccount?.balanceUsd !== null && aiState.zrouterAccount?.balanceUsd !== undefined
                        ? `$${aiState.zrouterAccount.balanceUsd.toFixed(2)} ${aiState.zrouterAccount.currency || 'USD'}`
                        : 'Aktif'}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2.5 min-w-0">
                    <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a] mb-0.5">
                      Token Plan Aktif
                    </span>
                    <span className="block text-xs font-bold font-mono-num text-[#131722] dark:text-[#e5e5e5] truncate">
                      {activeTokenPlansCount > 0
                        ? `${activeTokenPlansCount} paket · ${formatZrouterTokens(aiState.zrouterAccount?.tokens || 0)}`
                        : aiState.zrouterAccount?.plan || 'Pay-As-You-Go'}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2.5 min-w-0">
                    <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a] mb-0.5">
                      Model Aktif
                    </span>
                    <span className="block text-xs font-bold text-[#ea580c] dark:text-[#fb923c] leading-snug truncate">
                      {activeZrouterModelObj?.name || aiState.zrouterModel}
                    </span>
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-[#f0f0f0] dark:border-[#2a2e39] flex items-center justify-between gap-2">
                  <p className="text-[11px] text-[#737373] dark:text-[#8a8a8a] leading-relaxed whitespace-nowrap">
                    Gateway api.zrouter.dev{planBadgeLabel ? ` · ${planBadgeLabel}` : ''}
                  </p>
                  <a
                    id="link_zrouter_console_account"
                    href={ZROUTER_WORKSPACE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#ea580c] dark:text-[#fb923c] hover:underline whitespace-nowrap shrink-0"
                  >
                    <ZrouterBrandIcon className="w-4 h-4 shrink-0" />
                    <span>zrouter.dev</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                </div>
              </section>

              {/* Token Plan Breakdown & Tukar Model Card */}
              {(activeTokenPlans.length > 0 || exhaustedTokenPlans.length > 0) && (
                <section id="section_zrouter_token_plans" className="fintech-card rounded-2xl p-4 sm:p-5">
                  <div className="flex items-center justify-between gap-2 pb-3 mb-3.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    <div>
                      <h2 className="text-[14px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight">
                        Token Plan
                      </h2>
                      <p className="text-[11px] text-[#737373] dark:text-[#8a8a8a] mt-0.5">
                        {activeTokenPlans.length} aktif
                        {exhaustedTokenPlans.length > 0 ? ` · ${exhaustedTokenPlans.length} habis` : ''}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4">
                    {activeTokenPlans.map((plan) => {
                      const switchable = getSwitchablePlanTokens(plan);
                      const lockedBonus = Math.max(0, plan.lockedBonusTokens || 0);
                      const total = Math.max(1, plan.remainingTokens);
                      const origPct = Math.max(0, Math.min(100, (switchable / total) * 100));
                      const bonusPct = Math.max(0, Math.min(100 - origPct, (lockedBonus / total) * 100));
                      return (
                        <div key={plan.model} className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[13.5px] font-bold font-mono-num text-[#131722] dark:text-[#e5e5e5] truncate">
                              {plan.model}
                            </span>
                            <span className="text-xs font-mono-num text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                              sisa {formatZrouterTokens(plan.remainingTokens)}
                            </span>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <a
                              href={ZROUTER_WORKSPACE_URL}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="h-10 px-3 rounded-xl bg-[#f5f5f5] dark:bg-[#252936] border border-[#e5e5e5] dark:border-[#323646] hover:border-[#ea580c]/50 text-xs font-bold text-[#131722] dark:text-[#e5e5e5] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all active:scale-[0.98]"
                            >
                              <span>Beli lagi</span>
                              <ExternalLink className="w-3.5 h-3.5 text-[#737373] shrink-0" />
                            </a>
                            <button
                              type="button"
                              id={`btn_swap_plan_${plan.model.replace(/[^a-zA-Z0-9]/g, '_')}`}
                              disabled={switchable <= 0}
                              onClick={() => void handleOpenSwapModal(plan)}
                              className="h-10 px-3 rounded-xl bg-[#fff7ed] dark:bg-[#2a2018] border border-[#ea580c]/35 hover:border-[#ea580c]/70 text-xs font-bold text-[#ea580c] dark:text-[#fb923c] inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all active:scale-[0.98] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                              <span>Tukar model</span>
                            </button>
                          </div>

                          {lockedBonus > 0 && (
                            <>
                              <div className="w-full h-2 rounded-full overflow-hidden bg-[#ededed] dark:bg-[#2a2e39] flex">
                                <div
                                  className="h-full bg-[#3b6fd8] dark:bg-[#5c8df0] transition-all"
                                  style={{ width: `${origPct}%` }}
                                />
                                <div
                                  className="h-full transition-all"
                                  style={{
                                    width: `${bonusPct}%`,
                                    backgroundImage:
                                      'repeating-linear-gradient(135deg, #3b6fd8 0px, #3b6fd8 4px, #dbe7ff 4px, #dbe7ff 8px)',
                                  }}
                                />
                              </div>
                              <div className="grid grid-cols-2 gap-2.5 items-stretch">
                                <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2.5 flex flex-col justify-between h-full min-w-0">
                                  <div>
                                    <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a]">
                                      Token asli
                                    </span>
                                    <span className="block text-[15px] font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] mt-0.5 leading-tight">
                                      {formatZrouterTokens(switchable)}
                                    </span>
                                  </div>
                                  <span className="block text-[10px] text-[#737373] dark:text-[#8a8a8a] mt-1 leading-snug">
                                    Dipakai dulu · bisa ditukar
                                  </span>
                                </div>
                                <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2.5 flex flex-col justify-between h-full min-w-0">
                                  <div>
                                    <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a]">
                                      Bonus event
                                    </span>
                                    <span className="block text-[15px] font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] mt-0.5 leading-tight">
                                      {formatZrouterTokens(lockedBonus)}
                                    </span>
                                  </div>
                                  <span className="block text-[10px] text-[#737373] dark:text-[#8a8a8a] mt-1 leading-snug">
                                    Dipakai akhir · tidak ditukar
                                  </span>
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}

                    {exhaustedTokenPlans.length > 0 && (
                      <div className="pt-2.5 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                        <button
                          type="button"
                          onClick={() => setShowExhaustedPlans((prev) => !prev)}
                          className="w-full flex items-center justify-between text-xs font-semibold text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer py-1"
                        >
                          <span>Habis ({exhaustedTokenPlans.length})</span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 transition-transform ${showExhaustedPlans ? 'rotate-180' : ''}`}
                          />
                        </button>
                        {showExhaustedPlans && (
                          <div className="mt-2 space-y-1.5">
                            {exhaustedTokenPlans.map((p) => (
                              <div
                                key={`${p.model}-${p.purchasedTokens}`}
                                className="flex items-center justify-between text-[11px] font-mono-num text-[#737373] dark:text-[#8a8a8a] px-2.5 py-1.5 rounded-lg bg-[#f8f8f8] dark:bg-[#252936]"
                              >
                                <span className="truncate">{p.model}</span>
                                <span className="whitespace-nowrap">Habis</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </section>
              )}

              {/* Statistik Pemakaian zrouter.dev */}
              <section id="section_zrouter_usage" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2.5 pb-3 mb-3.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#fff7ed] dark:bg-[#2a2018] border border-[#ea580c]/25 flex items-center justify-center shrink-0">
                      <Activity className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-[13px] sm:text-[14px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] uppercase leading-tight truncate">
                        Statistik Pemakaian
                      </h2>
                      <p className="text-[11px] text-[#737373] dark:text-[#8a8a8a] leading-tight mt-0.5 truncate">
                        {zrouterUsageReport?.source === 'live'
                          ? 'Sinkron dari api.zrouter.dev'
                          : 'Statistik pemakaian sesi aktif'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      id="btn_export_zrouter_csv"
                      disabled={isExportingUsage}
                      onClick={() => void handleExportUsageCsv()}
                      title="Ekspor CSV"
                      aria-label="Ekspor CSV"
                      className="w-9 sm:w-auto h-9 sm:px-3 rounded-xl fintech-pill-inactive text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/50 flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shrink-0 disabled:opacity-60"
                    >
                      {isExportingUsage ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#ea580c]" />
                      ) : (
                        <Download className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
                      )}
                      <span className="whitespace-nowrap hidden sm:inline">CSV</span>
                    </button>
                    <button
                      type="button"
                      id="btn_refresh_zrouter_usage"
                      disabled={usageTab === 'transactions' ? zrouterTxLoading : zrouterUsageLoading}
                      onClick={() => {
                        if (usageTab === 'transactions') {
                          void loadZrouterTransactions();
                        } else {
                          void loadZrouterUsageReport(zrouterSince, zrouterUntil);
                        }
                      }}
                      className="h-9 px-3 rounded-xl fintech-pill-inactive text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/50 flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 shrink-0 disabled:opacity-60"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0 ${
                          (usageTab === 'transactions' ? zrouterTxLoading : zrouterUsageLoading) ? 'animate-spin' : ''
                        }`}
                      />
                      <span className="whitespace-nowrap">
                        {(usageTab === 'transactions' ? zrouterTxLoading : zrouterUsageLoading) ? 'Memuat' : 'Muat'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Switch between Usage and Transactions */}
                <div className="grid grid-cols-2 gap-1 mb-3.5 p-1 rounded-xl bg-[#f5f5f5] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39]">
                  <button
                    type="button"
                    onClick={() => setUsageTab('usage')}
                    className={`h-9 rounded-lg text-[11.5px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      usageTab === 'usage'
                        ? 'bg-[#ffffff] dark:bg-[#2a2e39] text-[#ea580c] dark:text-[#fb923c] border border-[#e5e5e5]/80 dark:border-[#363a45]'
                        : 'text-[#737373] dark:text-[#8a8a8a] border border-transparent'
                    }`}
                  >
                    <Activity className="w-3.5 h-3.5 shrink-0" />
                    <span>Pemakaian</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setUsageTab('transactions');
                      if (!zrouterTxLoaded && !zrouterTxLoading) {
                        void loadZrouterTransactions();
                      }
                    }}
                    className={`h-9 rounded-lg text-[11.5px] font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      usageTab === 'transactions'
                        ? 'bg-[#ffffff] dark:bg-[#2a2e39] text-[#ea580c] dark:text-[#fb923c] border border-[#e5e5e5]/80 dark:border-[#363a45]'
                        : 'text-[#737373] dark:text-[#8a8a8a] border border-transparent'
                    }`}
                  >
                    <ReceiptText className="w-3.5 h-3.5 shrink-0" />
                    <span>Transaksi</span>
                  </button>
                </div>

                {usageTab === 'transactions' ? (
                  zrouterTxError ? (
                    <div className="rounded-xl px-3 py-2.5 bg-[#f5f5f5] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] text-xs font-semibold text-[#b04b36] dark:text-[#f29d89]">
                      {zrouterTxError}
                    </div>
                  ) : zrouterTxLoading && zrouterTxItems.length === 0 ? (
                    <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#737373] dark:text-[#8a8a8a]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
                      <span>Memuat riwayat transaksi...</span>
                    </div>
                  ) : zrouterTxItems.length === 0 ? (
                    <div className="py-5 px-3 text-center rounded-xl border border-dashed border-[#e5e5e5] dark:border-[#363a45]">
                      <p className="text-xs font-medium text-[#737373] dark:text-[#8a8a8a]">
                        Belum ada transaksi yang tercatat di akun zrouter.dev.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {zrouterTxItems.slice(0, 15).map((tx, idx) => {
                        const orderLabel = String(tx.model || tx.kind || tx.type || tx.order_id || 'Transaksi');
                        const totalIdr = Number(tx.total_idr ?? tx.amount_idr) || 0;
                        const usdVal = Number(tx.usd_value_micro) ? Number(tx.usd_value_micro) / 1_000_000 : 0;
                        const statusStr = String(tx.status || 'selesai').toLowerCase();
                        const dateStr = tx.created_at
                          ? new Date(String(tx.created_at)).toLocaleDateString('id-ID', {
                              day: '2-digit',
                              month: 'short',
                              year: 'numeric',
                            })
                          : '';
                        return (
                          <div
                            key={String(tx.id || tx.order_id || idx)}
                            className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2.5 flex items-center justify-between gap-2.5"
                          >
                            <div className="min-w-0">
                              <span className="block text-xs font-bold text-[#131722] dark:text-[#e5e5e5] truncate">
                                {orderLabel}
                              </span>
                              <span className="block text-[10.5px] text-[#737373] dark:text-[#8a8a8a] capitalize">
                                {dateStr ? `${dateStr} · ` : ''}{statusStr}
                              </span>
                            </div>
                            <span className="text-xs font-extrabold font-mono-num text-[#ea580c] dark:text-[#fb923c] whitespace-nowrap">
                              {totalIdr > 0
                                ? `Rp${totalIdr.toLocaleString('id-ID')}`
                                : usdVal > 0
                                  ? `$${usdVal.toFixed(2)}`
                                  : '—'}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : (
                  <>
                {/* Date Filters & Quick Presets */}
                <div className="space-y-2.5 mb-3.5">
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block min-w-0">
                      <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a] mb-1">
                        Dari
                      </span>
                      <input
                        type="date"
                        value={zrouterSince}
                        max={zrouterUntil}
                        onChange={(e) => setZrouterSince(e.target.value)}
                        className="w-full min-w-0 h-9 px-2.5 rounded-xl fintech-input text-xs font-mono-num text-[#131722] dark:text-[#e5e5e5] outline-none"
                      />
                    </label>
                    <label className="block min-w-0">
                      <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a] mb-1">
                        Sampai
                      </span>
                      <input
                        type="date"
                        value={zrouterUntil}
                        min={zrouterSince}
                        max={defaultRange.maxDate}
                        onChange={(e) => setZrouterUntil(e.target.value)}
                        className="w-full min-w-0 h-9 px-2.5 rounded-xl fintech-input text-xs font-mono-num text-[#131722] dark:text-[#e5e5e5] outline-none"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-4 gap-2">
                    <button
                      type="button"
                      disabled={zrouterUsageLoading}
                      onClick={() => void loadZrouterUsageReport(zrouterSince, zrouterUntil)}
                      className="h-9 px-2 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-[#ffffff] text-[11px] font-bold cursor-pointer active:scale-[0.97] disabled:opacity-60 whitespace-nowrap flex items-center justify-center"
                    >
                      {zrouterUsageLoading ? 'Memuat...' : 'Tampilkan'}
                    </button>
                    {[7, 30, 90].map((days) => (
                      <button
                        key={days}
                        type="button"
                        disabled={zrouterUsageLoading}
                        onClick={() => handleApplyZrouterUsagePreset(days)}
                        className="h-9 px-2 rounded-xl bg-[#f5f5f5] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] hover:border-[#ea580c]/50 text-[11px] font-bold text-[#404040] dark:text-[#e5e5e5] cursor-pointer active:scale-[0.97] disabled:opacity-60 whitespace-nowrap flex items-center justify-center"
                      >
                        {days} hari
                      </button>
                    ))}
                  </div>
                </div>

                {/* Summary Totals */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-3.5">
                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2">
                    <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#8a8a8a]">Request</span>
                    <span className="block text-xs font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                      {(zrouterUsageReport?.totals.requests || 0).toLocaleString('id-ID')}×
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2">
                    <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#8a8a8a]">Input</span>
                    <span className="block text-xs font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                      {(zrouterUsageReport?.totals.prompt_tokens || 0).toLocaleString('id-ID')}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2">
                    <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#8a8a8a]">Output</span>
                    <span className="block text-xs font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                      {(zrouterUsageReport?.totals.completion_tokens || 0).toLocaleString('id-ID')}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2">
                    <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#8a8a8a]">Total Token</span>
                    <span className="block text-xs font-extrabold font-mono-num text-[#ea580c] dark:text-[#fb923c] mt-0.5">
                      {(zrouterUsageReport?.totals.total_tokens || 0).toLocaleString('id-ID')}
                    </span>
                  </div>
                </div>

                {zrouterUsageError ? (
                  <div className="rounded-xl px-3 py-2.5 bg-[#f5f5f5] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] text-xs font-semibold text-[#b04b36] dark:text-[#f29d89]">
                    {zrouterUsageError}
                  </div>
                ) : zrouterUsageLoading && !zrouterUsageReport ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#737373] dark:text-[#8a8a8a]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
                    <span>Memuat data pemakaian...</span>
                  </div>
                ) : !zrouterUsageReport || zrouterUsageReport.rows.length === 0 ? (
                  <div className="py-5 px-3 text-center rounded-xl border border-dashed border-[#e5e5e5] dark:border-[#363a45]">
                    <p className="text-xs font-medium text-[#737373] dark:text-[#8a8a8a]">
                      Tidak ada pemakaian pada rentang tanggal ini.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[#e5e5e5] dark:border-[#2a2e39]">
                    <table className="w-full text-[11px] border-collapse">
                      <thead>
                        <tr className="bg-[#f8f8f8] dark:bg-[#252936] text-[#737373] dark:text-[#8a8a8a] border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                          <th className="text-left font-bold px-2.5 py-2 whitespace-nowrap">Model</th>
                          <th className="text-right font-bold px-2.5 py-2 whitespace-nowrap">Req</th>
                          <th className="text-right font-bold px-2.5 py-2 whitespace-nowrap">Input</th>
                          <th className="text-right font-bold px-2.5 py-2 whitespace-nowrap">Output</th>
                          <th className="text-right font-bold px-2.5 py-2 whitespace-nowrap">Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#f0f0f0] dark:divide-[#2a2e39]">
                        {zrouterUsageReport.rows.map((row, idx) => (
                          <tr key={`${row.model}-${idx}`} className="text-[#131722] dark:text-[#e5e5e5]">
                            <td className="px-2.5 py-2 font-semibold whitespace-nowrap">
                              {row.model}
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono-num whitespace-nowrap">
                              {Number(row.requests || 0).toLocaleString('id-ID')}×
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono-num whitespace-nowrap">
                              {Number(row.prompt_tokens || 0).toLocaleString('id-ID')}
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono-num whitespace-nowrap">
                              {Number(row.completion_tokens || 0).toLocaleString('id-ID')}
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono-num font-semibold text-[#ea580c] dark:text-[#fb923c] whitespace-nowrap">
                              {(Number(row.prompt_tokens || 0) + Number(row.completion_tokens || 0)).toLocaleString('id-ID')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {zrouterUsageReport?.note && (
                  <p className="mt-2.5 text-[10.5px] text-[#737373] dark:text-[#8a8a8a] leading-relaxed">
                    {zrouterUsageReport.note}
                  </p>
                )}
                  </>
                )}
              </section>

              {/* zrouter.dev Model Catalog & Picker */}
              <section id="section_zrouter_models" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                  <div className="min-w-0">
                    <h2 className="text-[15px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight">
                      Pilih Model zrouter.dev
                    </h2>
                    <p className="text-xs text-[#737373] dark:text-[#8a8a8a] mt-0.5">
                      {unlockedModelsCount} model tersedia
                      {lockedModelsCount > 0 ? ` · ${lockedModelsCount} terkunci` : rawTotal > zrouterModels.length ? ` (dari ${rawTotal})` : ''}
                      <span aria-hidden="true"> · </span>
                      {zrouterSyncTimeLabel ? `Sinkron ${zrouterSyncTimeLabel}` : 'Katalog api.zrouter.dev'}
                    </p>
                  </div>
                </div>

                <div className="space-y-3.5 mb-4">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#737373] dark:text-[#8a8a8a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      id="input_search_zrouter_models"
                      value={zrouterSearch}
                      onChange={(e) => setZrouterSearch(e.target.value)}
                      placeholder="Cari model atau vendor zrouter.dev..."
                      className="w-full h-10 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] pl-9 pr-9 rounded-xl text-[13px] text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
                    />
                    {zrouterSearch && (
                      <button
                        type="button"
                        onClick={() => setZrouterSearch('')}
                        aria-label="Hapus pencarian"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#737373] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {zrouterFilterGroups.tierTabs.length > 1 && (
                    <div className="space-y-2">
                      <span className="block text-[11px] font-semibold text-[#737373] dark:text-[#8a8a8a]">
                        Filter &amp; Tier
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {zrouterFilterGroups.tierTabs.map((tab) => {
                          const active = zrouterFilter === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setZrouterFilter(tab.id)}
                              className={`h-9 px-2.5 rounded-xl text-[11px] font-bold whitespace-nowrap border inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer ${
                                active
                                  ? 'bg-[#ea580c] border-[#ea580c] text-[#ffffff]'
                                  : 'bg-[#f5f5f5] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] text-[#404040] dark:text-[#e5e5e5] hover:border-[#ea580c]/45'
                              }`}
                            >
                              <AiBrandIcon brand={tab.brand} className="w-3.5 h-3.5 shrink-0" inverted={active} />
                              <span className="font-mono-num">{tab.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {zrouterFilterGroups.vendorTabs.length > 1 && (
                    <div className="space-y-2 pt-3 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                      <span className="block text-[11px] font-semibold text-[#737373] dark:text-[#8a8a8a]">
                        Penyedia Model
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                        {zrouterFilterGroups.vendorTabs.map((tab) => {
                          const active = zrouterFilter === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setZrouterFilter(tab.id)}
                              className={`h-9 px-2.5 rounded-xl text-[11px] font-bold whitespace-nowrap border inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer ${
                                active
                                  ? 'bg-[#ea580c] border-[#ea580c] text-[#ffffff]'
                                  : 'bg-[#f5f5f5] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] text-[#404040] dark:text-[#e5e5e5] hover:border-[#ea580c]/45'
                              }`}
                            >
                              <AiBrandIcon brand={tab.brand} className="w-3.5 h-3.5 shrink-0" inverted={active} />
                              <span className="font-mono-num">{tab.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {zrouterModels.length === 0 ? (
                  <div className="py-8 px-4 text-center space-y-3 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                    <p className="text-xs font-medium text-[#404040] dark:text-[#8a8a8a]">
                      Belum ada model aktif yang dimuat. Tekan Sinkron untuk memuat ulang katalog dari api.zrouter.dev.
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleManualSyncZrouter()}
                      className="h-9 px-4 rounded-lg fintech-pill-inactive text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c]/50 cursor-pointer"
                    >
                      Muat Katalog zrouter.dev
                    </button>
                  </div>
                ) : filteredZrouterModels.length === 0 ? (
                  <div className="py-8 px-4 text-center space-y-3 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                    <p className="text-xs font-medium text-[#404040] dark:text-[#8a8a8a]">
                      Tidak ada model zrouter.dev yang cocok dengan pencarian ini.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setZrouterSearch('');
                        setZrouterFilter('ALL');
                      }}
                      className="h-9 px-4 rounded-lg fintech-pill-inactive text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c]/50 cursor-pointer"
                    >
                      Tampilkan Semua ({zrouterModels.length})
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredZrouterModels.map((m) => {
                      const isLocked = isZrouterModelLocked(m);
                      const isSelected = !isLocked && (aiState.zrouterModel || ZROUTER_DEFAULT_MODEL) === m.id;
                      const ctxLabel = formatContextLimit(m.maxInput);
                      const checkState = modelHealth[`zrouter:${m.id}`];
                      return (
                        <button
                          key={m.id}
                          type="button"
                          disabled={isLocked}
                          aria-disabled={isLocked}
                          onClick={() => {
                            if (isLocked) return;
                            void handleSelectZrouterModel(m);
                          }}
                          className={`w-full rounded-2xl border p-3.5 text-left transition-all flex flex-col gap-2.5 ${
                            isLocked
                              ? 'bg-[#f8f8f8] dark:bg-[#191d28] border-[#e5e5e5] dark:border-[#262a36] opacity-60 cursor-not-allowed'
                              : isSelected
                                ? 'bg-[#ffffff] dark:bg-[#1e222d] border-[#ea580c] active:scale-[0.988] cursor-pointer'
                                : m.hasTokenPlan
                                  ? 'bg-[#ffffff] dark:bg-[#1e222d] border-[#2f6b43]/40 hover:border-[#2f6b43]/70 active:scale-[0.988] cursor-pointer'
                                  : 'bg-[#ffffff] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] hover:border-[#d4d4d4] dark:hover:border-[#404040] active:scale-[0.988] cursor-pointer'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2.5 w-full">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className={`w-9 h-9 rounded-xl bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] flex items-center justify-center shrink-0 ${isLocked ? 'grayscale' : ''}`}>
                                <AiBrandIcon brand={`${m.id} ${m.name} ${m.vendor}`} className="w-4.5 h-4.5" />
                              </span>
                              <div className="min-w-0">
                                <span className={`text-[13.5px] font-bold leading-snug block break-words ${isLocked ? 'text-[#737373] dark:text-[#8a8a8a]' : 'text-[#131722] dark:text-[#e5e5e5]'}`}>
                                  {m.name}
                                </span>
                                <span className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] leading-snug block break-all">
                                  {m.id}
                                </span>
                              </div>
                            </div>
                            {isLocked ? (
                              <span className="w-7 h-7 rounded-full bg-[#ededed] dark:bg-[#2a2e39] border border-[#dedede] dark:border-[#363a45] text-[#737373] dark:text-[#8a8a8a] flex items-center justify-center shrink-0" title={m.lockReason || 'Terkunci'}>
                                <Lock className="w-3.5 h-3.5" />
                              </span>
                            ) : isSelected ? (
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

                          <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1.5 pt-2.5 border-t border-[#f0f0f0] dark:border-[#2a2e39] w-full text-[11px] text-[#737373] dark:text-[#8a8a8a]">
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <span className={`font-semibold whitespace-nowrap ${isLocked ? 'text-[#737373] dark:text-[#8a8a8a]' : 'text-[#c2541a] dark:text-[#fb923c]'}`}>
                                {m.vendor || 'ZRouter'}
                              </span>
                              {m.tier && (
                                <>
                                  <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                                  <span className="capitalize whitespace-nowrap">{m.tier}</span>
                                </>
                              )}
                              {typeof m.rank === 'number' && m.rank > 0 && (
                                <>
                                  <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                                  <span className="font-mono-num whitespace-nowrap">#{m.rank}</span>
                                </>
                              )}
                              {ctxLabel && (
                                <>
                                  <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                                  <span className="font-mono-num whitespace-nowrap">{ctxLabel}</span>
                                </>
                              )}
                              {!isLocked && m.hasTokenPlan && typeof m.remainingTokens === 'number' && m.remainingTokens > 0 && (
                                <>
                                  <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                                  <span className="font-semibold font-mono-num text-[#2f6b43] dark:text-[#6ec089] whitespace-nowrap">
                                    Token Plan: {formatZrouterTokens(m.remainingTokens)}
                                  </span>
                                </>
                              )}
                              {!isLocked && m.free && !m.hasTokenPlan && (
                                <>
                                  <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                                  <span className="font-semibold text-[#2f6b43] dark:text-[#6ec089] whitespace-nowrap">Gratis</span>
                                </>
                              )}
                              {isLocked && (
                                <>
                                  <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                                  <span className="font-semibold text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                                    {m.lockReason || 'Terkunci'}
                                  </span>
                                </>
                              )}
                            </div>
                            {isLocked ? (
                              m.priceInput > 0 || m.priceOutput > 0 ? (
                                <span className="font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                                  ${m.priceInput} / ${m.priceOutput}
                                </span>
                              ) : null
                            ) : checkState ? (
                              renderConnectionStatus(checkState, 'sm')
                            ) : m.priceInput > 0 || m.priceOutput > 0 ? (
                              <span className="font-mono-num font-semibold text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap">
                                ${m.priceInput} / ${m.priceOutput}
                              </span>
                            ) : null}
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

      {/* Tukar Model (Token Plan Swap Simulator) Sliding Bottom Sheet — matches TimeframeModal */}
      <AnimatePresence>
        {swapPlan && (
          <div
            id="swap_model_modal_wrapper"
            className="fixed inset-0 z-[110] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
          >
            {/* Backdrop Overlay */}
            <motion.div
              id="swap_model_modal_backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setSwapPlan(null)}
              className="fixed inset-0 bg-[#131722]/65 cursor-pointer"
            />

            {/* Sliding Bottom Sheet Drawer */}
            <motion.div
              id="swap_model_modal_container"
              role="dialog"
              aria-modal="true"
              aria-labelledby="swap_modal_title"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-xl mx-auto max-h-[88dvh] fintech-sheet border-t border-x sm:border-b flex flex-col rounded-t-[20px] sm:rounded-[20px] sm:mb-4 overflow-hidden z-10"
            >
              {/* Floating Split-Capsule Sheet Header */}
              <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
                <div className="pointer-events-auto relative h-[46px] pl-3 pr-4 rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
                  <ArrowLeftRight className="w-[16px] h-[16px] text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                  <div className="min-w-0">
                    <h3
                      id="swap_modal_title"
                      className="text-[13.5px] font-bold text-[#131722] dark:text-[#e5e5e5] tracking-tight truncate leading-tight"
                    >
                      Tukar Model
                    </h3>
                    <span className="block text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] truncate leading-none mt-0.5">
                      Dari {swapPlan.model}
                    </span>
                  </div>
                </div>

                <button
                  id="btn_close_swap_modal"
                  type="button"
                  aria-label="Tutup modal tukar model"
                  title="Tutup"
                  onClick={() => setSwapPlan(null)}
                  className="pointer-events-auto relative w-[46px] h-[46px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#131722] dark:text-[#e5e5e5] hover:text-white hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </header>

              {/* Scrollable Sheet Body */}
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain no-scrollbar px-4 pt-[66px] pb-4 space-y-3.5 relative z-10">
                {/* Symmetrical 2-Column Token Summary */}
                <div className="grid grid-cols-2 gap-2.5 items-stretch">
                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2.5 flex flex-col justify-between h-full min-w-0">
                    <div>
                      <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a]">
                        Bisa ditukar
                      </span>
                      <span className="block text-[15px] font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] mt-0.5 leading-tight">
                        {formatZrouterTokens(getSwitchablePlanTokens(swapPlan))}
                      </span>
                    </div>
                    <span className="block text-[10px] text-[#737373] dark:text-[#8a8a8a] mt-1 leading-snug">
                      Token asli · fleksibel
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2.5 flex flex-col justify-between h-full min-w-0">
                    <div>
                      <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a]">
                        Bonus event
                      </span>
                      <span className="block text-[15px] font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] mt-0.5 leading-tight">
                        {formatZrouterTokens(swapPlan.lockedBonusTokens || 0)}
                      </span>
                    </div>
                    <span className="block text-[10px] text-[#737373] dark:text-[#8a8a8a] mt-1 leading-snug">
                      Tetap di model ini
                    </span>
                  </div>
                </div>

                {/* Target Model Picker */}
                <div className="space-y-1.5">
                  <label
                    htmlFor="select_swap_target_model"
                    className="block text-xs font-bold text-[#131722] dark:text-[#e5e5e5]"
                  >
                    Ke model
                  </label>
                  {catalogLoading && swapTargetOptions.length === 0 ? (
                    <div className="h-11 rounded-xl border border-[#e5e5e5] dark:border-[#323646] bg-[#f8f8f8] dark:bg-[#252936] flex items-center justify-center gap-2 text-xs text-[#737373]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#ea580c]" />
                      <span>Memuat katalog harga zrouter.dev...</span>
                    </div>
                  ) : (
                    <ProfessionalSelect
                      id="select_swap_target_model"
                      value={swapTargetModel}
                      options={swapSelectOptions}
                      onChange={setSwapTargetModel}
                      align="full"
                      searchable={swapSelectOptions.length > 6}
                      searchPlaceholder="Cari model..."
                      buttonClassName="h-11 !px-3.5 !rounded-xl !text-[13px] !font-sans"
                    />
                  )}
                </div>

                {/* Swap Amount Input & Presets */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="input_swap_token_amount"
                      className="text-xs font-bold text-[#131722] dark:text-[#e5e5e5]"
                    >
                      Jumlah token
                    </label>
                    <span className="text-[11px] font-mono-num text-[#737373] dark:text-[#8a8a8a] whitespace-nowrap">
                      Tersedia {formatZrouterTokens(getSwitchablePlanTokens(swapPlan))}
                    </span>
                  </div>
                  <input
                    id="input_swap_token_amount"
                    type="text"
                    inputMode="numeric"
                    value={swapAmountInput}
                    onChange={(e) => setSwapAmountInput(e.target.value.replace(/[^\d]/g, ''))}
                    placeholder={`Maks. ${getSwitchablePlanTokens(swapPlan).toLocaleString('id-ID')}`}
                    className="w-full h-11 px-3.5 rounded-xl fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] text-sm font-mono-num text-[#131722] dark:text-[#e5e5e5] outline-none select-text"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: '25%', pct: 0.25 },
                      { label: '50%', pct: 0.5 },
                      { label: 'Semua', pct: 1 },
                    ].map((btn) => {
                      const maxVal = getSwitchablePlanTokens(swapPlan);
                      const targetStr = String(Math.floor(maxVal * btn.pct));
                      const isPresetActive = maxVal > 0 && swapAmountInput === targetStr;
                      return (
                        <button
                          key={btn.label}
                          type="button"
                          onClick={() => setSwapAmountInput(targetStr)}
                          className={`h-9 rounded-xl border text-xs font-bold cursor-pointer active:scale-[0.97] transition-all ${
                            isPresetActive
                              ? 'bg-[#ea580c] border-[#ea580c] text-[#ffffff]'
                              : 'bg-[#f5f5f5] dark:bg-[#252936] border-[#e5e5e5] dark:border-[#323646] hover:border-[#ea580c]/50 text-[#131722] dark:text-[#e5e5e5]'
                          }`}
                        >
                          {btn.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Estimated Output */}
                <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3.5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="block text-[11px] font-semibold text-[#737373] dark:text-[#8a8a8a]">
                      Kamu dapat (estimasi)
                    </span>
                    <span className="block text-base font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] mt-0.5 leading-tight">
                      {swapQuote && swapQuote.estimatedTargetTokens > 0
                        ? `${formatZrouterTokens(swapQuote.estimatedTargetTokens)} token`
                        : '—'}
                    </span>
                    {swapQuote?.error && (
                      <span className="block text-[11px] font-semibold text-[#b04b36] dark:text-[#f29d89] mt-1">
                        {swapQuote.error}
                      </span>
                    )}
                  </div>
                  {swapQuote && swapQuote.valueUsd > 0 && (
                    <span className="shrink-0 px-2.5 py-1 rounded-lg bg-[#ffffff] dark:bg-[#1a1e29] border border-[#e5e5e5] dark:border-[#323646] text-[11px] font-bold font-mono-num text-[#ea580c] dark:text-[#fb923c] whitespace-nowrap">
                      ≈ ${swapQuote.valueUsd.toFixed(2)}
                    </span>
                  )}
                </div>

                {/* Read-only API Notice */}
                <div className="rounded-xl px-3 py-2.5 bg-[#fff7ed] dark:bg-[#2a2018] border border-[#ea580c]/25 text-[11px] text-[#7c3710] dark:text-[#fdba74] leading-relaxed">
                  Sesuai dokumentasi resmi zrouter.dev, API key <span className="font-mono-num font-semibold">zr_...</span> hanya memiliki akses baca untuk saldo &amp; riwayat. Konfirmasi eksekusi tukar model dilakukan langsung di halaman Billing zrouter.dev.
                </div>
              </div>

              {/* Sticky Symmetrical Bottom Action Bar */}
              <div
                className="shrink-0 px-4 pt-2.5 border-t border-[#f0f0f0] dark:border-[#2a2e39] bg-[#ffffff] dark:bg-[#131722] grid grid-cols-2 gap-2.5 relative z-20"
                style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom, 14px))' }}
              >
                <button
                  type="button"
                  onClick={() => setSwapPlan(null)}
                  className="h-11 rounded-xl bg-[#f5f5f5] dark:bg-[#252936] border border-[#e5e5e5] dark:border-[#323646] hover:border-[#d4d4d4] dark:hover:border-[#404040] text-xs font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer active:scale-[0.98] transition-all"
                >
                  Tutup
                </button>
                <a
                  href={ZROUTER_BILLING_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-11 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-[#ffffff] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-all active:scale-[0.98]"
                >
                  <span>Lanjut</span>
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                </a>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};
