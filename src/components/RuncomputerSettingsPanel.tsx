import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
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
  AiConfigState,
  calculateRuncomputerModelCost,
  formatIdrSmart,
  formatRuncomputerTokens,
  formatUsdSmart,
  RUNCOMPUTER_DASHBOARD_URL,
  RUNCOMPUTER_DEFAULT_MODEL,
  RUNCOMPUTER_DEFAULT_RATE_RP,
  RuncomputerModelMeta,
  RuncomputerUsageReport,
} from '../services/aiConfigService';
import { AiBrandIcon, RuncomputerBrandIcon } from './AiBrandIcon';

interface RuncomputerSettingsPanelProps {
  aiState: AiConfigState;
  isOpen: boolean;
  onError: (msg: string | null) => void;
  onSuccess: (msg: string | null) => void;
}

const DEFAULT_INPUT_SHARE_PCT = 80;
const DEFAULT_CACHE_SHARE_PCT = 50;

const CHART_REQ = { promptTokens: 2_500, outputTokens: 1_200 };
const CHAT_REQ = { promptTokens: 200, outputTokens: 300 };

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

function formatContextLimit(num: number): string {
  if (!num || num <= 0) return '';
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(num % 1_000_000 === 0 ? 0 : 1)}M ctx`;
  if (num >= 1_000) return `${Math.round(num / 1_000)}K ctx`;
  return `${num} ctx`;
}

export const RuncomputerSettingsPanel: React.FC<RuncomputerSettingsPanelProps> = ({
  aiState,
  isOpen,
  onError,
  onSuccess,
}) => {
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [isRefreshingBalance, setIsRefreshingBalance] = useState(false);
  const [isSyncingCatalog, setIsSyncingCatalog] = useState(false);
  const [loadingPriceId, setLoadingPriceId] = useState<string | null>(null);

  // Catalog filter & sort
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<string>('ALL');
  const [sortBy, setSortBy] = useState<'cheapest' | 'discount' | 'name'>('cheapest');

  // Usage report
  const defaultRange = useMemo(() => getDefaultUsageRange(), []);
  const [usageSince, setUsageSince] = useState(defaultRange.since);
  const [usageUntil, setUsageUntil] = useState(defaultRange.until);
  const [usageReport, setUsageReport] = useState<RuncomputerUsageReport | null>(null);
  const [usageLoading, setUsageLoading] = useState(false);
  const [usageError, setUsageError] = useState<string | null>(null);

  const effectiveRateRp =
    aiState.runcomputerBalance?.rateRp && aiState.runcomputerBalance.rateRp >= 1000
      ? aiState.runcomputerBalance.rateRp
      : aiState.runcomputerRateRp && aiState.runcomputerRateRp >= 1000
        ? aiState.runcomputerRateRp
        : RUNCOMPUTER_DEFAULT_RATE_RP;

  const models = useMemo(
    () => aiState.runcomputerModels || [],
    [aiState.runcomputerModels]
  );

  const activeModelObj: RuncomputerModelMeta | undefined = useMemo(
    () =>
      models.find((m) => m.id === (aiState.runcomputerModel || RUNCOMPUTER_DEFAULT_MODEL)) ||
      models.find((m) => m.billingType === 'token' && (m.priceInput > 0 || m.priceOutput > 0)) ||
      models.find((m) => m.billingType === 'token') ||
      models[0],
    [models, aiState.runcomputerModel]
  );

  const balance = aiState.runcomputerBalance;
  const activeBalanceUsd = balance ? Math.max(0, Number(balance.balanceUsd) || 0) : 0;

  const loadUsageReport = useCallback(async (since: string, until: string) => {
    if (!aiConfigService.getState().runcomputerConnected) return;
    setUsageLoading(true);
    setUsageError(null);
    try {
      const res = await aiConfigService.fetchRuncomputerUsage(since, until);
      if (!res.ok || !res.report) {
        setUsageError(res.error || 'Gagal memuat riwayat pemakaian RunComputer.');
        return;
      }
      setUsageReport(res.report);
    } finally {
      setUsageLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !aiState.runcomputerConnected) return;
    void loadUsageReport(usageSince, usageUntil);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, aiState.runcomputerConnected]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    onError(null);
    onSuccess(null);
    const key = apiKeyInput.trim();
    if (!key) {
      onError('Masukkan API key RunComputer (contoh: rc_live_... atau rc-...) terlebih dahulu.');
      return;
    }
    setIsLoggingIn(true);
    try {
      const res = await aiConfigService.loginRuncomputer(key);
      if (!res.ok) {
        onError(res.error || 'Login RunComputer gagal.');
        return;
      }
      setApiKeyInput('');
      setShowKey(false);
      const balInfo = res.balance
        ? ` Saldo ${formatUsdSmart(res.balance.balanceUsd)} (${formatIdrSmart(res.balance.balanceIdr)}).`
        : '';
      onSuccess(`Berhasil masuk ke RunComputer AI.${balInfo}`);
      void loadUsageReport(usageSince, usageUntil);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleRefreshBalance = async () => {
    onError(null);
    onSuccess(null);
    setIsRefreshingBalance(true);
    try {
      const res = await aiConfigService.refreshRuncomputerBalance();
      void loadUsageReport(usageSince, usageUntil);
      if (!res.ok) {
        onError(res.error || 'Gagal memperbarui saldo RunComputer.');
        return;
      }
      if (res.balance) {
        onSuccess(
          `Saldo RunComputer diperbarui: ${formatUsdSmart(res.balance.balanceUsd)} (${formatIdrSmart(res.balance.balanceIdr)}).`
        );
      }
    } finally {
      setIsRefreshingBalance(false);
    }
  };

  const handleSyncCatalog = async () => {
    onError(null);
    onSuccess(null);
    setIsSyncingCatalog(true);
    try {
      const updated = await aiConfigService.fetchRuncomputerModels(true);
      if (aiConfigService.getState().runcomputerConnected) {
        await aiConfigService.refreshRuncomputerBalance();
        void loadUsageReport(usageSince, usageUntil);
      }
      onSuccess(`Katalog RunComputer disinkronkan: ${updated.length} model tersedia.`);
    } finally {
      setIsSyncingCatalog(false);
    }
  };

  const handleLogout = async () => {
    onError(null);
    onSuccess(null);
    setUsageReport(null);
    setUsageError(null);
    await aiConfigService.logoutRuncomputer();
    onSuccess('Berhasil keluar dari RunComputer AI. Kembali ke MasterFX AI.');
  };

  const handleSelectModel = (model: RuncomputerModelMeta) => {
    aiConfigService.setRuncomputerModel(model.id);
    onError(null);
    onSuccess(`Model RunComputer aktif: ${model.name}.`);
    if (!model.priceVerified && model.billingType === 'token') {
      setLoadingPriceId(model.id);
      void aiConfigService.fetchRuncomputerModelPrice(model.id).finally(() => {
        setLoadingPriceId((prev) => (prev === model.id ? null : prev));
      });
    }
  };

  const handleUsagePreset = (days: number) => {
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - (days - 1));
    const nextSince = toLocalDateInput(start);
    const nextUntil = toLocalDateInput(end);
    setUsageSince(nextSince);
    setUsageUntil(nextUntil);
    void loadUsageReport(nextSince, nextUntil);
  };

  // Automatic balance-based estimate for currently active model
  const activeEstimatedTokensRemaining = useMemo(() => {
    if (!activeModelObj || activeModelObj.billingType !== 'token' || activeBalanceUsd <= 0) {
      return null;
    }
    const blended = calculateRuncomputerModelCost({
      priceInput: activeModelObj.priceInput,
      priceCacheRead: activeModelObj.priceCacheRead,
      priceOutput: activeModelObj.priceOutput,
      totalTokens: 1_000_000,
      inputSharePct: DEFAULT_INPUT_SHARE_PCT,
      cacheSharePct: DEFAULT_CACHE_SHARE_PCT,
      rateRp: effectiveRateRp,
    });
    if (blended.blendedPer1MUsd <= 0) return null;
    return (activeBalanceUsd / blended.blendedPer1MUsd) * 1_000_000;
  }, [activeModelObj, activeBalanceUsd, effectiveRateRp]);

  const chartAnalysisCostForBalance = useMemo(() => {
    if (!activeModelObj || activeModelObj.billingType !== 'token') return null;
    const total = CHART_REQ.promptTokens + CHART_REQ.outputTokens;
    const one = calculateRuncomputerModelCost({
      priceInput: activeModelObj.priceInput,
      priceCacheRead: activeModelObj.priceCacheRead,
      priceOutput: activeModelObj.priceOutput,
      totalTokens: total,
      inputSharePct: (CHART_REQ.promptTokens / total) * 100,
      cacheSharePct: DEFAULT_CACHE_SHARE_PCT,
      rateRp: effectiveRateRp,
    });
    const remainingReqs =
      one.totalCostUsd > 0 && activeBalanceUsd > 0
        ? Math.floor(activeBalanceUsd / one.totalCostUsd)
        : null;
    return { one, remainingReqs };
  }, [activeModelObj, activeBalanceUsd, effectiveRateRp]);

  // Filter & sort catalog
  const filterMeta = useMemo(() => {
    const vendors = new Map<string, number>();
    let tokenCount = 0;
    let discountCount = 0;
    let mediaCount = 0;
    for (const m of models) {
      if (m.billingType === 'token') tokenCount++;
      else mediaCount++;
      if (m.discountPct && m.discountPct > 0) discountCount++;
      const v = (m.vendor || 'Other').trim();
      vendors.set(v, (vendors.get(v) || 0) + 1);
    }
    const baseTabs = [
      { id: 'ALL', label: `Semua (${models.length})`, brand: 'all' },
      { id: 'billing:token', label: `Chat (${tokenCount})`, brand: 'chat' },
      ...(discountCount > 0
        ? [{ id: 'discount', label: `Diskon (${discountCount})`, brand: 'discount' }]
        : []),
      ...(mediaCount > 0
        ? [{ id: 'billing:media', label: `Media (${mediaCount})`, brand: 'media' }]
        : []),
    ];
    const vendorTabs = Array.from(vendors.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 15)
      .map(([vendor, count]) => ({
        id: `vendor:${vendor}`,
        label: `${vendor} (${count})`,
        brand: vendor,
      }));
    return { baseTabs, vendorTabs };
  }, [models]);

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = models.filter((m) => {
      if (filter === 'billing:token' && m.billingType !== 'token') return false;
      if (filter === 'billing:media' && m.billingType === 'token') return false;
      if (filter === 'discount' && !(m.discountPct && m.discountPct > 0)) return false;
      if (filter.startsWith('vendor:') && (m.vendor || 'Other').trim() !== filter.slice(7)) {
        return false;
      }
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        (m.vendor || '').toLowerCase().includes(q) ||
        (m.blurb || '').toLowerCase().includes(q)
      );
    });

    const getSortCost = (m: RuncomputerModelMeta) => {
      if (m.billingType !== 'token') return 999999;
      if (m.priceInput <= 0 && m.priceOutput <= 0 && !m.free) return 888888;
      return calculateRuncomputerModelCost({
        priceInput: m.priceInput,
        priceCacheRead: m.priceCacheRead,
        priceOutput: m.priceOutput,
        totalTokens: 1_000_000,
        inputSharePct: DEFAULT_INPUT_SHARE_PCT,
        cacheSharePct: DEFAULT_CACHE_SHARE_PCT,
        rateRp: effectiveRateRp,
      }).totalCostUsd;
    };

    return [...list].sort((a, b) => {
      if (sortBy === 'discount') {
        const dDiff = (b.discountPct || 0) - (a.discountPct || 0);
        if (dDiff !== 0) return dDiff;
      }
      if (sortBy === 'name') {
        return a.name.localeCompare(b.name);
      }
      const cA = getSortCost(a);
      const cB = getSortCost(b);
      if (cA !== cB) return cA - cB;
      return a.name.localeCompare(b.name);
    });
  }, [models, filter, search, sortBy, effectiveRateRp]);

  const syncTimeLabel = useMemo(() => {
    if (!aiState.runcomputerCatalogFetchedAt) return null;
    try {
      return new Date(aiState.runcomputerCatalogFetchedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return null;
    }
  }, [aiState.runcomputerCatalogFetchedAt]);

  return (
    <div className="flex flex-col gap-3.5">
      {/* 1. Login OR Connected Account + Complete Token/Balance Card (aligned with Deatcode AI) */}
      {!aiState.runcomputerConnected ? (
        <section id="section_runcomputer_login" className="fintech-card rounded-2xl p-4 sm:p-5">
          <div className="flex items-start gap-3 mb-4">
            <div className="w-10 h-10 rounded-xl bg-[#fff7ed] dark:bg-[#2a2018] border border-[#ea580c]/25 flex items-center justify-center shrink-0">
              <RuncomputerBrandIcon className="w-6 h-6" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-[15px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight">
                Hubungkan Akun RunComputer AI
              </h2>
              <p className="text-xs text-[#737373] dark:text-[#8a8a8a] mt-1 leading-relaxed">
                Masukkan API key{' '}
                <span className="font-mono-num font-semibold text-[#131722] dark:text-[#e5e5e5]">
                  rc_live_...
                </span>{' '}
                untuk mengakses seluruh model, melihat sisa saldo & estimasi token, serta menghitung biaya otomatis setiap model.
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleLogin(e)} className="space-y-3">
            <div className="relative">
              <input
                id="runcomputer_api_key_input"
                type={showKey ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="rc_live_xxxxxxxxxxxxxxxx"
                className="w-full h-11 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] pl-3.5 pr-11 rounded-xl text-[13px] font-mono-num text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                aria-label={showKey ? 'Sembunyikan API key' : 'Tampilkan API key'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#737373] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer"
              >
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="submit"
                id="btn_runcomputer_login"
                disabled={isLoggingIn}
                className="flex-1 min-w-0 h-11 px-4 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-[#ffffff] text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap transition-all active:scale-[0.98] cursor-pointer disabled:opacity-65"
              >
                {isLoggingIn ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <KeyRound className="w-4 h-4 shrink-0" />
                )}
                <span>{isLoggingIn ? 'Memverifikasi...' : 'Masuk & Cek Saldo'}</span>
              </button>

              <a
                id="link_runcomputer_dashboard"
                href={RUNCOMPUTER_DASHBOARD_URL}
                target="_blank"
                rel="noopener noreferrer"
                title="Buka runcomputer.id/dashboard"
                aria-label="Buka runcomputer.id/dashboard"
                className="h-11 px-3.5 sm:px-4 rounded-xl border border-[#ea580c]/30 bg-[#fff7ed] dark:bg-[#2a2018] hover:border-[#ea580c]/60 text-[#ea580c] dark:text-[#fb923c] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-all active:scale-[0.98]"
              >
                <RuncomputerBrandIcon className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">runcomputer.id</span>
                <span className="sm:hidden">Dashboard</span>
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
        <section id="section_runcomputer_account" className="fintech-card rounded-2xl p-4 sm:p-5 flex flex-col gap-4">
          {/* Header Row (aligned with Deatcode AI) */}
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-[#fff7ed] dark:bg-[#2a2018] border border-[#ea580c]/25 flex items-center justify-center shrink-0">
                <RuncomputerBrandIcon className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <span className="text-[11px] font-semibold text-[#2f6b43] dark:text-[#6ec089] block leading-none mb-1">
                  Terhubung · {balance?.plan || 'Pay-As-You-Go'}
                </span>
                <h2 className="text-lg sm:text-xl font-extrabold font-mono-num tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight whitespace-nowrap">
                  {balance ? formatUsdSmart(balance.balanceUsd) : '$0'}
                  {balance && balance.balanceIdr > 0 ? (
                    <span className="text-xs sm:text-sm font-bold text-[#ea580c] dark:text-[#fb923c] ml-1.5">
                      {formatIdrSmart(balance.balanceIdr)}
                    </span>
                  ) : null}
                </h2>
                <span className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] block truncate mt-0.5">
                  {aiState.runcomputerMaskedKey || 'rc_live_••••'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                id="btn_runcomputer_refresh_balance"
                disabled={isRefreshingBalance}
                onClick={() => void handleRefreshBalance()}
                title="Cek Saldo RunComputer"
                aria-label="Cek Saldo RunComputer"
                className="h-9 px-2.5 sm:px-3 rounded-xl fintech-pill-inactive text-xs font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/50 flex items-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] ${isRefreshingBalance ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline whitespace-nowrap">Cek Saldo</span>
              </button>
              <button
                type="button"
                id="btn_runcomputer_logout"
                onClick={() => void handleLogout()}
                title="Keluar dari RunComputer"
                aria-label="Keluar dari RunComputer"
                className="h-9 px-2.5 sm:px-3 rounded-xl fintech-pill-inactive text-xs font-bold text-[#dc2626] dark:text-[#f87171] hover:border-[#dc2626]/40 flex items-center gap-1.5 cursor-pointer active:scale-95"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline whitespace-nowrap">Keluar</span>
              </button>
            </div>
          </div>

          {/* Complete Balance & Token Metrics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl p-3 bg-[#f8f8f8] dark:bg-[#2a2e39]/70 border border-[#e5e5e5] dark:border-[#363a45]">
              <span className="text-[10.5px] font-semibold text-[#737373] dark:text-[#a3a3a3] block">
                Saldo Utama
              </span>
              <span className="text-sm sm:text-base font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] block mt-0.5">
                {balance ? formatUsdSmart(balance.mainBalanceUsd) : '$0'}
              </span>
              <span className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#a3a3a3] block">
                {balance ? formatIdrSmart(balance.mainBalanceUsd * effectiveRateRp) : 'Rp0'}
              </span>
            </div>

            <div className="rounded-xl p-3 bg-[#f8f8f8] dark:bg-[#2a2e39]/70 border border-[#e5e5e5] dark:border-[#363a45]">
              <span className="text-[10.5px] font-semibold text-[#737373] dark:text-[#a3a3a3] block">
                Saldo Bonus
              </span>
              <span className="text-sm sm:text-base font-extrabold font-mono-num text-[#059669] dark:text-[#34d399] block mt-0.5">
                {balance ? formatUsdSmart(balance.bonusUsd) : '$0'}
              </span>
              <span className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#a3a3a3] block">
                {balance ? formatIdrSmart(balance.bonusUsd * effectiveRateRp) : 'Rp0'}
              </span>
            </div>

            <div className="rounded-xl p-3 bg-[#f8f8f8] dark:bg-[#2a2e39]/70 border border-[#e5e5e5] dark:border-[#363a45]">
              <span className="text-[10.5px] font-semibold text-[#737373] dark:text-[#a3a3a3] block">
                Est. Sisa Token
              </span>
              <span className="text-sm sm:text-base font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] block mt-0.5">
                {activeEstimatedTokensRemaining !== null
                  ? formatRuncomputerTokens(activeEstimatedTokensRemaining)
                  : '-'}
              </span>
              <span className="text-[10.5px] text-[#737373] dark:text-[#a3a3a3] block truncate">
                {activeModelObj?.name || 'Model aktif'}
              </span>
            </div>

            <div className="rounded-xl p-3 bg-[#f8f8f8] dark:bg-[#2a2e39]/70 border border-[#e5e5e5] dark:border-[#363a45]">
              <span className="text-[10.5px] font-semibold text-[#737373] dark:text-[#a3a3a3] block">
                Est. Analisa Chart
              </span>
              <span className="text-sm sm:text-base font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] block mt-0.5">
                {chartAnalysisCostForBalance && chartAnalysisCostForBalance.remainingReqs !== null
                  ? `${chartAnalysisCostForBalance.remainingReqs.toLocaleString('id-ID')}x`
                  : '-'}
              </span>
              <span className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#a3a3a3] block truncate">
                {chartAnalysisCostForBalance && chartAnalysisCostForBalance.one.totalCostIdr > 0
                  ? `${formatIdrSmart(chartAnalysisCostForBalance.one.totalCostIdr)} / req`
                  : '2.5K in · 1.2K out'}
              </span>
            </div>
          </div>

          {/* Optional extra API fields (Budget Cap, Total Spent, Expiry) & Dashboard link */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#f0f0f0] dark:border-[#2a2e39] text-[11px] text-[#525252] dark:text-[#a3a3a3]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              {balance?.budgetLimitUsd !== null && balance?.budgetLimitUsd !== undefined && (
                <span className="font-mono-num">
                  Budget Key: <strong className="text-[#131722] dark:text-[#e5e5e5]">{formatUsdSmart(balance.budgetRemainingUsd ?? 0)}</strong> / {formatUsdSmart(balance.budgetLimitUsd)}
                </span>
              )}
              {balance?.totalSpentUsd !== null && balance?.totalSpentUsd !== undefined && (
                <span className="font-mono-num">
                  Terpakai: <strong className="text-[#131722] dark:text-[#e5e5e5]">{formatUsdSmart(balance.totalSpentUsd)}</strong>
                </span>
              )}
              {balance?.totalTokensUsed !== null && balance?.totalTokensUsed !== undefined && (
                <span className="font-mono-num">
                  Token Terpakai: <strong className="text-[#131722] dark:text-[#e5e5e5]">{formatRuncomputerTokens(balance.totalTokensUsed)}</strong>
                </span>
              )}
              {balance?.totalRequests !== null && balance?.totalRequests !== undefined && (
                <span className="font-mono-num">
                  Total Req: <strong className="text-[#131722] dark:text-[#e5e5e5]">{balance.totalRequests.toLocaleString('id-ID')}</strong>
                </span>
              )}
              <span>
                Masa berlaku:{' '}
                <strong className="text-[#131722] dark:text-[#e5e5e5]">
                  {balance?.expiresAt || 'Tidak kedaluwarsa'}
                </strong>
              </span>
            </div>

            <a
              href={RUNCOMPUTER_DASHBOARD_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-bold text-[#ea580c] dark:text-[#fb923c] flex items-center gap-1 hover:underline shrink-0"
            >
              <span>Top Up / Dashboard</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </section>
      )}

      {/* 2. Riwayat Pemakaian Sesi (when connected) */}
      {aiState.runcomputerConnected && (
        <section className="fintech-card rounded-2xl p-4 sm:p-5 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
              <h3 className="text-sm font-extrabold text-[#131722] dark:text-[#e5e5e5]">
                Riwayat Pemakaian Sesi
              </h3>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleUsagePreset(7)}
                className="h-7 px-2.5 rounded-lg fintech-pill-inactive text-[10.5px] font-bold text-[#404040] dark:text-[#a3a3a3] cursor-pointer"
              >
                7H
              </button>
              <button
                type="button"
                onClick={() => handleUsagePreset(30)}
                className="h-7 px-2.5 rounded-lg fintech-pill-inactive text-[10.5px] font-bold text-[#404040] dark:text-[#a3a3a3] cursor-pointer"
              >
                30H
              </button>
              <button
                type="button"
                disabled={usageLoading}
                onClick={() => void loadUsageReport(usageSince, usageUntil)}
                className="h-7 px-2.5 rounded-lg fintech-pill-inactive text-[10.5px] font-bold text-[#131722] dark:text-[#e5e5e5] flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 text-[#ea580c] ${usageLoading ? 'animate-spin' : ''}`} />
                <span>Muat</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="date"
              max={defaultRange.maxDate}
              value={usageSince}
              onChange={(e) => setUsageSince(e.target.value)}
              className="h-8 px-2.5 rounded-lg fintech-input font-mono-num text-[11px] text-[#131722] dark:text-[#e5e5e5]"
            />
            <span className="text-[#737373]">s/d</span>
            <input
              type="date"
              max={defaultRange.maxDate}
              value={usageUntil}
              onChange={(e) => setUsageUntil(e.target.value)}
              className="h-8 px-2.5 rounded-lg fintech-input font-mono-num text-[11px] text-[#131722] dark:text-[#e5e5e5]"
            />
          </div>

          {usageError && (
            <p className="text-xs font-semibold text-[#dc2626] dark:text-[#f87171]">{usageError}</p>
          )}

          {usageReport && (
            <>
              <div className="grid grid-cols-3 gap-2 text-[11px]">
                <div className="rounded-xl p-2.5 bg-[#f8f8f8] dark:bg-[#2a2e39]/70 border border-[#e5e5e5] dark:border-[#363a45]">
                  <span className="text-[#737373] dark:text-[#a3a3a3] block">Request</span>
                  <span className="font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] text-sm">
                    {usageReport.totals.requests.toLocaleString('id-ID')}
                  </span>
                </div>
                <div className="rounded-xl p-2.5 bg-[#f8f8f8] dark:bg-[#2a2e39]/70 border border-[#e5e5e5] dark:border-[#363a45]">
                  <span className="text-[#737373] dark:text-[#a3a3a3] block">Total Token</span>
                  <span className="font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] text-sm">
                    {formatRuncomputerTokens(usageReport.totals.total_tokens)}
                  </span>
                </div>
                <div className="rounded-xl p-2.5 bg-[#f8f8f8] dark:bg-[#2a2e39]/70 border border-[#e5e5e5] dark:border-[#363a45]">
                  <span className="text-[#737373] dark:text-[#a3a3a3] block">Biaya</span>
                  <span className="font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] text-sm block">
                    {formatIdrSmart(usageReport.totals.cost_idr)}
                  </span>
                </div>
              </div>

              {usageReport.rows.length > 0 ? (
                <div className="overflow-x-auto no-scrollbar">
                  <table className="w-full text-[11px] min-w-[420px]">
                    <thead>
                      <tr className="text-[#737373] dark:text-[#a3a3a3] text-left">
                        <th className="py-1 font-semibold">Model</th>
                        <th className="py-1 font-semibold text-right">Req</th>
                        <th className="py-1 font-semibold text-right">In / Cache / Out</th>
                        <th className="py-1 font-semibold text-right">Biaya</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e5e5e5]/70 dark:divide-[#363a45]/70">
                      {usageReport.rows.map((r) => (
                        <tr key={r.model} className="text-[#131722] dark:text-[#e5e5e5]">
                          <td className="py-1.5 font-mono-num font-semibold">{r.model}</td>
                          <td className="py-1.5 text-right font-mono-num">{r.requests}</td>
                          <td className="py-1.5 text-right font-mono-num text-[#737373] dark:text-[#a3a3a3]">
                            {formatRuncomputerTokens(r.prompt_tokens)} / {formatRuncomputerTokens(r.cached_tokens)} / {formatRuncomputerTokens(r.completion_tokens)}
                          </td>
                          <td className="py-1.5 text-right font-mono-num font-bold">
                            {formatUsdSmart(r.cost_usd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-[#737373] dark:text-[#a3a3a3]">
                  {usageReport.note || 'Belum ada pemakaian RunComputer tercatat pada rentang tanggal ini.'}
                </p>
              )}
            </>
          )}
        </section>
      )}

      {/* 3. Katalog & Pemilih Model — tampil HANYA setelah masuk (seperti Deatcode AI) */}
      {aiState.runcomputerConnected && (
      <section id="section_runcomputer_models" className="fintech-card rounded-2xl p-4 sm:p-5 flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
          <div className="min-w-0">
            <h3 className="text-[15px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight">
              Pilih Model RunComputer AI
            </h3>
            <p className="text-xs text-[#737373] dark:text-[#8a8a8a] mt-0.5 truncate">
              {models.length} model tersedia
              <span aria-hidden="true"> · </span>
              {aiState.runcomputerCatalogSource === 'live'
                ? 'Katalog langsung API'
                : aiState.runcomputerCatalogSource === 'cache'
                  ? 'Cache katalog'
                  : 'Katalog dasar resmi'}
              {syncTimeLabel ? ` (${syncTimeLabel})` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={isSyncingCatalog}
            onClick={() => void handleSyncCatalog()}
            title="Muat ulang katalog RunComputer"
            className="h-9 px-3 rounded-xl fintech-pill-inactive text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5] inline-flex items-center gap-1.5 shrink-0 cursor-pointer active:scale-95 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] ${isSyncingCatalog ? 'animate-spin' : ''}`} />
            <span>Muat</span>
          </button>
        </div>

        {/* Search + Symmetrical Sort Row */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_168px] gap-2">
          <div className="relative min-w-0">
            <Search className="w-4 h-4 text-[#737373] dark:text-[#8a8a8a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari model atau vendor RunComputer..."
              className="w-full h-10 pl-9 pr-9 rounded-xl fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] text-[13px] text-[#131722] dark:text-[#e5e5e5] placeholder:text-[#8a8a8a] outline-none select-text"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Hapus pencarian"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#737373] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <select
            aria-label="Urutkan model"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as 'cheapest' | 'discount' | 'name')}
            className="w-full h-10 px-3 rounded-xl fintech-input text-xs font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer outline-none"
          >
            <option value="cheapest">Urutkan: Termurah</option>
            <option value="discount">Urutkan: Diskon Terbesar</option>
            <option value="name">Urutkan: Nama A-Z</option>
          </select>
        </div>

        {/* Group 1: Filter & Kategori (Symmetrical Grid with Brand Icons) */}
        <div className="space-y-2">
          <span className="block text-[11px] font-semibold text-[#737373] dark:text-[#8a8a8a]">
            Filter &amp; Kategori
          </span>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {filterMeta.baseTabs.map((tab) => {
              const active = filter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`h-9 px-2.5 rounded-xl text-[11px] font-bold whitespace-nowrap border inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer ${
                    active
                      ? 'bg-[#ea580c] border-[#ea580c] text-[#ffffff]'
                      : 'bg-[#f5f5f5] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] text-[#404040] dark:text-[#e5e5e5] hover:border-[#ea580c]/45'
                  }`}
                >
                  <AiBrandIcon brand={tab.brand} className="w-3.5 h-3.5 shrink-0" inverted={active} />
                  <span className="font-mono-num truncate">{tab.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Group 2: Penyedia Model (Symmetrical Grid with Brand Icons) */}
        {filterMeta.vendorTabs.length > 0 && (
          <div className="space-y-2 pt-3 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
            <span className="block text-[11px] font-semibold text-[#737373] dark:text-[#8a8a8a]">
              Penyedia Model
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
              {filterMeta.vendorTabs.map((tab) => {
                const active = filter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`h-9 px-2.5 rounded-xl text-[11px] font-bold whitespace-nowrap border inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.97] cursor-pointer min-w-0 ${
                      active
                        ? 'bg-[#ea580c] border-[#ea580c] text-[#ffffff]'
                        : 'bg-[#f5f5f5] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] text-[#404040] dark:text-[#e5e5e5] hover:border-[#ea580c]/45'
                    }`}
                  >
                    <AiBrandIcon brand={tab.brand} className="w-3.5 h-3.5 shrink-0" inverted={active} />
                    <span className="font-mono-num truncate">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Model Cards Grid */}
        {filteredModels.length === 0 ? (
          <div className="rounded-xl p-6 text-center bg-[#f8f8f8] dark:bg-[#2a2e39]/50 border border-[#e5e5e5] dark:border-[#363a45] text-xs text-[#737373] dark:text-[#a3a3a3]">
            Tidak ada model yang cocok dengan pencarian Anda.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {filteredModels.map((m) => {
              const isSelected = activeModelObj?.id === m.id;
              const isToken = m.billingType === 'token';
              const hasTokenPrice = isToken && (m.priceInput > 0 || m.priceOutput > 0);
              const chartTotal = CHART_REQ.promptTokens + CHART_REQ.outputTokens;
              const chatTotal = CHAT_REQ.promptTokens + CHAT_REQ.outputTokens;

              const blendedCalc = hasTokenPrice
                ? calculateRuncomputerModelCost({
                    priceInput: m.priceInput,
                    priceCacheRead: m.priceCacheRead,
                    priceOutput: m.priceOutput,
                    totalTokens: 1_000_000,
                    inputSharePct: DEFAULT_INPUT_SHARE_PCT,
                    cacheSharePct: DEFAULT_CACHE_SHARE_PCT,
                    rateRp: effectiveRateRp,
                  })
                : null;
              const chartReqCost = hasTokenPrice
                ? calculateRuncomputerModelCost({
                    priceInput: m.priceInput,
                    priceCacheRead: m.priceCacheRead,
                    priceOutput: m.priceOutput,
                    totalTokens: chartTotal,
                    inputSharePct: (CHART_REQ.promptTokens / chartTotal) * 100,
                    cacheSharePct: DEFAULT_CACHE_SHARE_PCT,
                    rateRp: effectiveRateRp,
                  })
                : null;
              const chatReqCost = hasTokenPrice
                ? calculateRuncomputerModelCost({
                    priceInput: m.priceInput,
                    priceCacheRead: m.priceCacheRead,
                    priceOutput: m.priceOutput,
                    totalTokens: chatTotal,
                    inputSharePct: (CHAT_REQ.promptTokens / chatTotal) * 100,
                    cacheSharePct: DEFAULT_CACHE_SHARE_PCT,
                    rateRp: effectiveRateRp,
                  })
                : null;

              const remChartReqs =
                chartReqCost && chartReqCost.totalCostUsd > 0 && activeBalanceUsd > 0
                  ? Math.floor(activeBalanceUsd / chartReqCost.totalCostUsd)
                  : null;
              const remChatReqs =
                chatReqCost && chatReqCost.totalCostUsd > 0 && activeBalanceUsd > 0
                  ? Math.floor(activeBalanceUsd / chatReqCost.totalCostUsd)
                  : null;
              const remTokens =
                blendedCalc && blendedCalc.blendedPer1MUsd > 0 && activeBalanceUsd > 0
                  ? (activeBalanceUsd / blendedCalc.blendedPer1MUsd) * 1_000_000
                  : null;

              const mediaUnitUsd = !isToken && m.pricePerUnitUsd ? m.pricePerUnitUsd : 0;
              const mediaUnitIdr = mediaUnitUsd > 0 ? mediaUnitUsd * effectiveRateRp : 0;
              const remMediaUnits =
                mediaUnitUsd > 0 && activeBalanceUsd > 0
                  ? Math.floor(activeBalanceUsd / mediaUnitUsd)
                  : null;
              const ctxLabel = formatContextLimit(m.maxInput);

              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSelectModel(m)}
                  className={`w-full rounded-2xl border p-3.5 text-left transition-all active:scale-[0.988] cursor-pointer flex flex-col gap-2.5 ${
                    isSelected
                      ? 'bg-[#ffffff] dark:bg-[#1e222d] border-[#ea580c]'
                      : 'bg-[#ffffff] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] hover:border-[#d4d4d4] dark:hover:border-[#404040]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2 w-full">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-9 h-9 rounded-xl bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] flex items-center justify-center shrink-0">
                        <AiBrandIcon brand={`${m.id} ${m.name} ${m.vendor}`} className="w-4.5 h-4.5" />
                      </span>
                      <div className="min-w-0">
                        <span className="text-[13px] font-bold text-[#131722] dark:text-[#e5e5e5] leading-snug block break-words">
                          {m.name}
                        </span>
                        <span className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] block break-all">
                          {m.id}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {loadingPriceId === m.id && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-[#ea580c]" />
                      )}
                      {isSelected ? (
                        <span className="w-5 h-5 rounded-full bg-[#ea580c] text-[#ffffff] flex items-center justify-center">
                          <Check className="w-3 h-3" />
                        </span>
                      ) : (
                        <span className="w-5 h-5 rounded-full border border-[#e5e5e5] dark:border-[#404040]" />
                      )}
                    </div>
                  </div>

                  {/* Per-Model Balance Calculation Box (x req, biaya/req, est. token) */}
                  {isToken && hasTokenPrice && chartReqCost && chatReqCost ? (
                    <div className="rounded-xl p-2.5 bg-[#f8f8f8] dark:bg-[#2a2e39]/60 border border-[#ededed] dark:border-[#363a45] flex flex-col gap-2 text-[10.5px]">
                      <div className="grid grid-cols-2 gap-2">
                        <div className="flex flex-col gap-0.5 min-w-0">
                          <span className="text-[#737373] dark:text-[#a3a3a3] font-medium">
                            Analisa Chart
                          </span>
                          <span className="font-mono-num font-extrabold text-[12px] text-[#059669] dark:text-[#34d399] leading-tight">
                            {remChartReqs !== null
                              ? `${remChartReqs.toLocaleString('id-ID')}x req`
                              : formatIdrSmart(chartReqCost.totalCostIdr)}
                          </span>
                          <span className="font-mono-num text-[#525252] dark:text-[#d4d4d4] leading-tight">
                            {remChartReqs !== null
                              ? `${formatIdrSmart(chartReqCost.totalCostIdr)} / req`
                              : `${formatUsdSmart(chartReqCost.totalCostUsd)} / req`}
                          </span>
                        </div>

                        <div className="flex flex-col gap-0.5 min-w-0 pl-2 border-l border-[#e5e5e5] dark:border-[#363a45]">
                          <span className="text-[#737373] dark:text-[#a3a3a3] font-medium">
                            Chat Singkat
                          </span>
                          <span className="font-mono-num font-extrabold text-[12px] text-[#ea580c] dark:text-[#fb923c] leading-tight">
                            {remChatReqs !== null
                              ? `${remChatReqs.toLocaleString('id-ID')}x req`
                              : formatIdrSmart(chatReqCost.totalCostIdr)}
                          </span>
                          <span className="font-mono-num text-[#525252] dark:text-[#d4d4d4] leading-tight">
                            {remChatReqs !== null
                              ? `${formatIdrSmart(chatReqCost.totalCostIdr)} / req`
                              : `${formatUsdSmart(chatReqCost.totalCostUsd)} / req`}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[#e5e5e5]/70 dark:border-[#363a45] text-[10px]">
                        <span className="font-mono-num text-[#737373] dark:text-[#a3a3a3] truncate">
                          /1M: {formatUsdSmart(m.priceInput)} · {formatUsdSmart(m.priceOutput)}
                        </span>
                        {remTokens !== null ? (
                          <span className="font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap shrink-0">
                            ~{formatRuncomputerTokens(remTokens)} tok
                          </span>
                        ) : (
                          <span className="font-mono-num text-[#737373] dark:text-[#a3a3a3] whitespace-nowrap shrink-0">
                            Cache {formatUsdSmart(m.priceCacheRead)}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : isToken ? (
                    <div className="rounded-xl p-2.5 bg-[#f8f8f8] dark:bg-[#2a2e39]/60 border border-[#ededed] dark:border-[#363a45] text-[10.5px] text-[#737373] dark:text-[#a3a3a3]">
                      {m.id === 'runcomputer/auto'
                        ? 'Router otomatis · biaya & kuota mengikuti model yang dipilih server.'
                        : 'Harga belum termuat — pilih model untuk mengecek tarif.'}
                    </div>
                  ) : (
                    <div className="rounded-xl p-2.5 bg-[#f8f8f8] dark:bg-[#2a2e39]/60 border border-[#ededed] dark:border-[#363a45] flex items-center justify-between gap-2 text-[10.5px] font-mono-num">
                      <span className="text-[#525252] dark:text-[#a3a3a3]">
                        {m.billingType === 'video'
                          ? 'Rp700–Rp2.800 / detik'
                          : `${formatIdrSmart(mediaUnitIdr)} (${formatUsdSmart(mediaUnitUsd)}) / gbr`}
                      </span>
                      {m.billingType !== 'video' && remMediaUnits !== null && (
                        <span className="font-extrabold text-[#059669] dark:text-[#34d399]">
                          ~{remMediaUnits.toLocaleString('id-ID')}x gbr
                        </span>
                      )}
                    </div>
                  )}

                  {m.blurb && (
                    <p className="text-[11.5px] text-[#525252] dark:text-[#8a8a8a] leading-relaxed line-clamp-2">
                      {m.blurb}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-2 border-t border-[#f0f0f0] dark:border-[#2a2e39] w-full text-[10.5px] text-[#737373] dark:text-[#8a8a8a]">
                    <div className="flex flex-wrap items-center gap-x-1.5">
                      <span className="font-semibold text-[#c2541a] dark:text-[#fb923c]">{m.vendor || 'RunComputer'}</span>
                      {m.tier && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize">{m.tier}</span>
                        </>
                      )}
                      {ctxLabel && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num">{ctxLabel}</span>
                        </>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      {m.discountPct && m.discountPct > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-[#059669]/12 text-[#059669] dark:text-[#34d399] font-bold">
                          Hemat {m.discountPct}%
                        </span>
                      )}
                      <span className="font-semibold">
                        {m.priceVerified ? 'Live' : 'Estimasi'}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
      )}
    </div>
  );
};
