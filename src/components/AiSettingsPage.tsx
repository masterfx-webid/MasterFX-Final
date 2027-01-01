import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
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
  formatXemaruxTokens,
  XEMARUX_CONSOLE_URL,
  XEMARUX_DEFAULT_MODEL,
  XemaruxModelMeta,
  XemaruxUsageReport,
  ZROUTER_CONSOLE_URL,
  ZROUTER_DEFAULT_MODEL,
  ZrouterModelMeta,
  ZrouterUsageReport,
} from '../services/aiConfigService';
import { AiBrandIcon, XemaruxBrandIcon, ZrouterBrandIcon } from './AiBrandIcon';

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
  const [xemaruxKeyInput, setXemaruxKeyInput] = useState<string>('');
  const [showXemaruxKey, setShowXemaruxKey] = useState<boolean>(false);
  const [isXemaruxLoggingIn, setIsXemaruxLoggingIn] = useState<boolean>(false);
  const [isRefreshingXemarux, setIsRefreshingXemarux] = useState<boolean>(false);
  const [xemaruxSearch, setXemaruxSearch] = useState<string>('');
  const [xemaruxFilter, setXemaruxFilter] = useState<string>('ALL');
  const [xemaruxSince, setXemaruxSince] = useState<string>(defaultRange.since);
  const [xemaruxUntil, setXemaruxUntil] = useState<string>(defaultRange.until);
  const [xemaruxUsageReport, setXemaruxUsageReport] = useState<XemaruxUsageReport | null>(null);
  const [xemaruxUsageLoading, setXemaruxUsageLoading] = useState<boolean>(false);
  const [xemaruxUsageError, setXemaruxUsageError] = useState<string | null>(null);
  const [modelHealth, setModelHealth] = useState<
    Record<string, { status: 'checking' | 'ok' | 'error'; latencyMs?: number }>
  >({});

  // ZRouter state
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

  const isZrouter = aiState.provider === 'zrouter';

  const xemaruxModels = useMemo(
    () => aiState.xemaruxModels || [],
    [aiState.xemaruxModels]
  );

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

  // Automatically sync sessions/catalog whenever opened
  useEffect(() => {
    if (!isOpen) return;

    void aiConfigService.restoreXemaruxSession();
    void aiConfigService.restoreZrouterSession();
    const intervalId = window.setInterval(() => {
      const st = aiConfigService.getState();
      if (st.xemaruxConnected) {
        void aiConfigService.fetchXemaruxModels(false);
      }
      if (st.zrouterConnected) {
        void aiConfigService.fetchZrouterModels(false);
      }
    }, 5 * 60_000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [isOpen]);

  const loadXemaruxUsageReport = useCallback(async (since: string, until: string) => {
    if (!aiConfigService.getState().xemaruxConnected) return;
    setXemaruxUsageLoading(true);
    setXemaruxUsageError(null);
    try {
      const res = await aiConfigService.fetchXemaruxUsage(since, until);
      if (!res.ok || !res.report) {
        setXemaruxUsageError(res.error || 'Gagal memuat data pemakaian XemaruX.');
        return;
      }
      setXemaruxUsageReport(res.report);
    } finally {
      setXemaruxUsageLoading(false);
    }
  }, []);

  const loadZrouterUsageReport = useCallback(async (since: string, until: string) => {
    if (!aiConfigService.getState().zrouterConnected) return;
    setZrouterUsageLoading(true);
    setZrouterUsageError(null);
    try {
      const res = await aiConfigService.fetchZrouterUsage(since, until);
      if (!res.ok || !res.report) {
        setZrouterUsageError(res.error || 'Gagal memuat data pemakaian ZRouter.');
        return;
      }
      setZrouterUsageReport(res.report);
    } finally {
      setZrouterUsageLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen || !aiState.xemaruxConnected) return;
    void loadXemaruxUsageReport(xemaruxSince, xemaruxUntil);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, aiState.xemaruxConnected]);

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
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  const handleManualSyncXemarux = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsAutoSyncingModels(true);
    try {
      const models = await aiConfigService.fetchXemaruxModels(true);
      if (aiConfigService.getState().xemaruxConnected) {
        const stRes = await aiConfigService.refreshXemaruxStatus();
        void loadXemaruxUsageReport(xemaruxSince, xemaruxUntil);
        if (!stRes.ok && stRes.error) {
          setErrorMsg(stRes.error);
          return;
        }
      }
      setSuccessMsg(`Katalog XemaruX disinkronkan: ${models.length} model aktif tersedia.`);
    } finally {
      setIsAutoSyncingModels(false);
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
      setSuccessMsg(`Katalog ZRouter disinkronkan: ${models.length} model sesuai plan tersedia.`);
    } finally {
      setIsAutoSyncingModels(false);
    }
  };

  const handleXemaruxLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const key = xemaruxKeyInput.trim();
    if (!key) {
      setErrorMsg('Masukkan API key XemaruX (contoh: sk-xrx-... atau sk-...) terlebih dahulu.');
      return;
    }
    setIsXemaruxLoggingIn(true);
    try {
      const res = await aiConfigService.loginXemarux(key);
      if (!res.ok) {
        setErrorMsg(res.error || 'Login XemaruX gagal.');
        return;
      }
      setXemaruxKeyInput('');
      setShowXemaruxKey(false);
      const countText =
        res.models && res.models.length > 0 ? ` ${res.models.length} model aktif sesuai paket.` : '';
      setSuccessMsg(`Berhasil masuk ke XemaruX AI.${countText}`);
      void loadXemaruxUsageReport(xemaruxSince, xemaruxUntil);
    } finally {
      setIsXemaruxLoggingIn(false);
    }
  };

  const handleRefreshXemaruxStatus = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsRefreshingXemarux(true);
    try {
      const res = await aiConfigService.refreshXemaruxStatus();
      void loadXemaruxUsageReport(xemaruxSince, xemaruxUntil);
      if (!res.ok) {
        setErrorMsg(res.error || 'Gagal menyegarkan status akun XemaruX.');
        return;
      }
      const acc = res.account;
      const detail =
        acc?.tokens !== null && acc?.tokens !== undefined
          ? `${formatXemaruxTokens(acc.tokens)} token`
          : acc?.balanceUsd !== null && acc?.balanceUsd !== undefined
            ? `$${acc.balanceUsd.toFixed(2)}`
            : acc?.rupiah !== null && acc?.rupiah !== undefined
              ? `Rp ${Math.round(acc.rupiah).toLocaleString('id-ID')}`
              : 'Akun aktif';
      setSuccessMsg(`Status XemaruX diperbarui: ${detail}.`);
    } finally {
      setIsRefreshingXemarux(false);
    }
  };

  const handleApplyXemaruxUsagePreset = (days: number) => {
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - (days - 1));
    const nextSince = toLocalDateInput(start);
    const nextUntil = toLocalDateInput(end);
    setXemaruxSince(nextSince);
    setXemaruxUntil(nextUntil);
    void loadXemaruxUsageReport(nextSince, nextUntil);
  };

  const handleSelectXemaruxModel = async (model: XemaruxModelMeta) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    aiConfigService.setXemaruxModel(model.id);
    const key = `xemarux:${model.id}`;
    setModelHealth((prev) => ({ ...prev, [key]: { status: 'checking' } }));
    const check = await aiConfigService.checkXemaruxModelHealth(model.id);
    setModelHealth((prev) => ({
      ...prev,
      [key]: { status: check.ok ? 'ok' : 'error', latencyMs: check.latencyMs },
    }));
    if (check.ok) {
      setSuccessMsg(`Model XemaruX aktif: ${model.name} (${AI_MODEL_READY_MESSAGE}).`);
    } else {
      setErrorMsg(check.error || `Model ${model.name} tidak tersedia untuk paket/API key Anda.`);
    }
  };

  const handleLogoutXemarux = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setXemaruxUsageReport(null);
    setXemaruxUsageError(null);
    await aiConfigService.logoutXemarux();
    setSuccessMsg('Berhasil keluar dari XemaruX AI.');
  };

  // ZRouter handlers
  const handleZrouterLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const key = zrouterKeyInput.trim();
    if (!key) {
      setErrorMsg('Masukkan API key ZRouter (contoh: zr_...) terlebih dahulu.');
      return;
    }
    setIsZrouterLoggingIn(true);
    try {
      const res = await aiConfigService.loginZrouter(key);
      if (!res.ok) {
        setErrorMsg(res.error || 'Login ZRouter gagal.');
        return;
      }
      setZrouterKeyInput('');
      setShowZrouterKey(false);
      const countText =
        res.models && res.models.length > 0
          ? ` ${res.models.length} model sesuai plan tersedia.`
          : '';
      setSuccessMsg(`Berhasil masuk ke ZRouter AI.${countText}`);
      void loadZrouterUsageReport(zrouterSince, zrouterUntil);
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
        setErrorMsg(res.error || 'Gagal menyegarkan status akun ZRouter.');
        return;
      }
      const acc = res.account;
      const detail =
        acc?.balanceUsd !== null && acc?.balanceUsd !== undefined && acc.balanceUsd > 0
          ? `$${acc.balanceUsd.toFixed(4)} (${acc.plan})`
          : acc?.tokens !== null && acc?.tokens !== undefined
            ? `${formatXemaruxTokens(acc.tokens)} token`
            : acc?.plan || 'Akun aktif';
      setSuccessMsg(`Status ZRouter diperbarui: ${detail}.`);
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
    setErrorMsg(null);
    setSuccessMsg(null);
    aiConfigService.setZrouterModel(model.id);
    const key = `zrouter:${model.id}`;
    setModelHealth((prev) => ({ ...prev, [key]: { status: 'checking' } }));
    const check = await aiConfigService.checkZrouterModelHealth(model.id);
    setModelHealth((prev) => ({
      ...prev,
      [key]: { status: check.ok ? 'ok' : 'error', latencyMs: check.latencyMs },
    }));
    if (check.ok) {
      setSuccessMsg(`Model ZRouter aktif: ${model.name} (${AI_MODEL_READY_MESSAGE}).`);
    } else {
      setErrorMsg(check.error || `Model ${model.name} tidak tersedia atau kuota tidak cukup.`);
    }
  };

  const handleLogoutZrouter = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setZrouterUsageReport(null);
    setZrouterUsageError(null);
    await aiConfigService.logoutZrouter();
    setSuccessMsg('Berhasil keluar dari ZRouter AI.');
  };

  const formatContextLimit = (num: number): string => {
    if (!num || num <= 0) return '';
    if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(num % 1_000_000 === 0 ? 0 : 1)}M ctx`;
    if (num >= 1_000) return `${Math.round(num / 1_000)}K ctx`;
    return `${num} ctx`;
  };

  const activeXemaruxModelObj: XemaruxModelMeta | undefined = useMemo(
    () =>
      xemaruxModels.find((m) => m.id === (aiState.xemaruxModel || XEMARUX_DEFAULT_MODEL)) ||
      xemaruxModels[0],
    [xemaruxModels, aiState.xemaruxModel]
  );

  const xemaruxFilterGroups = useMemo(() => {
    const vendors = new Map<string, number>();
    let flagshipCount = 0;
    let balancedCount = 0;
    let fastCount = 0;
    for (const m of xemaruxModels) {
      const t = String(m.tier || '').toLowerCase();
      if (t === 'flagship') flagshipCount++;
      if (t === 'balanced') balancedCount++;
      if (t === 'fast') fastCount++;
      const v = (m.vendor || 'XemaruX').trim();
      vendors.set(v, (vendors.get(v) || 0) + 1);
    }
    const tierTabs: Array<{ id: string; label: string; brand: string }> = [
      { id: 'ALL', label: `Semua (${xemaruxModels.length})`, brand: 'all' },
    ];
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
  }, [xemaruxModels]);

  const filteredXemaruxModels = useMemo(() => {
    const q = xemaruxSearch.trim().toLowerCase();
    return xemaruxModels.filter((m) => {
      if (xemaruxFilter === 'tier:flagship' && String(m.tier || '').toLowerCase() !== 'flagship') {
        return false;
      }
      if (xemaruxFilter === 'tier:balanced' && String(m.tier || '').toLowerCase() !== 'balanced') {
        return false;
      }
      if (xemaruxFilter === 'tier:fast' && String(m.tier || '').toLowerCase() !== 'fast') {
        return false;
      }
      if (xemaruxFilter.startsWith('vendor:')) {
        const target = xemaruxFilter.slice('vendor:'.length);
        if ((m.vendor || 'XemaruX').trim() !== target) return false;
      }
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        (m.vendor || '').toLowerCase().includes(q) ||
        (m.blurb || '').toLowerCase().includes(q)
      );
    });
  }, [xemaruxModels, xemaruxSearch, xemaruxFilter]);

  const xemaruxSyncTimeLabel = useMemo(() => {
    if (!aiState.xemaruxCatalogFetchedAt) return null;
    try {
      return new Date(aiState.xemaruxCatalogFetchedAt).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return null;
    }
  }, [aiState.xemaruxCatalogFetchedAt]);

  const xemaruxPrimaryHeadline = useMemo(() => {
    const acc = aiState.xemaruxAccount;
    if (!acc) return 'Akun Terhubung';
    if (typeof acc.tokens === 'number' && Number.isFinite(acc.tokens)) {
      return `${formatXemaruxTokens(acc.tokens)} token`;
    }
    if (typeof acc.balanceUsd === 'number' && Number.isFinite(acc.balanceUsd)) {
      return `$${acc.balanceUsd.toFixed(2)}`;
    }
    if (typeof acc.rupiah === 'number' && Number.isFinite(acc.rupiah)) {
      return `Rp ${Math.round(acc.rupiah).toLocaleString('id-ID')}`;
    }
    if (acc.plan) return acc.plan;
    if (acc.username) return acc.username;
    return 'Akun Terhubung';
  }, [aiState.xemaruxAccount]);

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
              · {entry.latencyMs < 1000 ? `${Math.round(entry.latencyMs)} ms` : `${(entry.latencyMs / 1000).toFixed(1)}d`}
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
    const acc = aiState.xemaruxAccount;
    if (!acc) return null;
    if (acc.planType === 'unlimited') return 'Unlimited';
    if (acc.plan) return acc.plan;
    if (acc.planType === 'token' || acc.hasPaid) return 'Pay-As-You-Go';
    if (acc.planType === 'free') return 'Gratis';
    return null;
  }, [aiState.xemaruxAccount]);

  const rawTotal = aiState.xemaruxRawTotalModels || xemaruxModels.length;

  // ZRouter derived values
  const activeZrouterModelObj: ZrouterModelMeta | undefined = useMemo(
    () =>
      zrouterModels.find((m) => m.id === (aiState.zrouterModel || ZROUTER_DEFAULT_MODEL)) ||
      zrouterModels[0],
    [zrouterModels, aiState.zrouterModel]
  );

  const zrouterFilterGroups = useMemo(() => {
    const vendors = new Map<string, number>();
    let planCount = 0;
    let flagshipCount = 0;
    let balancedCount = 0;
    let fastCount = 0;
    for (const m of zrouterModels) {
      if (m.inActivePlan) planCount++;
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
    if (planCount > 0) {
      tierTabs.push({ id: 'plan:active', label: `Token Plan (${planCount})`, brand: 'featured' });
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
  }, [zrouterModels]);

  const filteredZrouterModels = useMemo(() => {
    const q = zrouterSearch.trim().toLowerCase();
    return zrouterModels.filter((m) => {
      if (zrouterFilter === 'plan:active' && !m.inActivePlan) return false;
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
    if (typeof acc.balanceUsd === 'number' && Number.isFinite(acc.balanceUsd) && acc.balanceUsd > 0) {
      return `$${acc.balanceUsd.toFixed(acc.balanceUsd < 1 ? 4 : 2)} ${acc.currency || 'USD'}`;
    }
    if (typeof acc.tokens === 'number' && Number.isFinite(acc.tokens)) {
      return `${formatXemaruxTokens(acc.tokens)} token`;
    }
    if (typeof acc.balanceUsd === 'number' && Number.isFinite(acc.balanceUsd)) {
      return `$${acc.balanceUsd.toFixed(2)} ${acc.currency || 'USD'}`;
    }
    return acc.plan || 'Akun Terhubung';
  }, [aiState.zrouterAccount]);

  const zrouterRawTotal = aiState.zrouterRawTotalModels || zrouterModels.length;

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
      {/* Solid non-overlapping Header Bar — scrolled content never bleeds behind capsules */}
      <header className="relative z-30 shrink-0 px-3 sm:px-6 pt-[max(10px,env(safe-area-inset-top,10px))] pb-2.5 bg-[#ffffff] dark:bg-[#131722] border-b border-[#f0f0f0] dark:border-[#2a2e39]/70 select-none">
        <div className="max-w-3xl lg:max-w-4xl mx-auto w-full flex items-center justify-between gap-2.5">
          {/* Left Capsule */}
          <div className="relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left">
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
                {isZrouter ? 'ZROUTER AI' : 'XEMARUX AI'}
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
            onClick={() => void (isZrouter ? handleManualSyncZrouter() : handleManualSyncXemarux())}
            aria-label={isAutoSyncingModels ? 'Mengecek model AI' : 'Sinkron model AI'}
            title={isAutoSyncingModels ? 'Mengecek model AI' : 'Sinkron model AI'}
            className="relative h-[50px] px-4 rounded-full fintech-capsule hover:border-[#ea580c]/50 flex items-center gap-1.5 text-xs font-bold text-[#131722] dark:text-[#e5e5e5] transition-all cursor-pointer active:scale-95 shrink-0 disabled:opacity-70"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0 ${isAutoSyncingModels ? 'animate-spin' : ''}`} />
            <span className="whitespace-nowrap">{isAutoSyncingModels ? 'Mengecek' : 'Sinkron'}</span>
          </button>
        </div>
      </header>

      {/* Scrollable Body — cleanly below header */}
      <div className="relative z-10 flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 sm:px-6 pt-4 pb-12">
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

          {/* Provider Switcher */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              id="btn_switch_provider_xemarux"
              onClick={() => {
                setErrorMsg(null);
                setSuccessMsg(null);
                aiConfigService.setProvider('xemarux');
              }}
              className={`h-12 px-3 rounded-2xl border flex items-center justify-between gap-2 transition-all active:scale-[0.98] cursor-pointer ${
                !isZrouter
                  ? 'bg-[#fff7ed] dark:bg-[#2a2018] border-[#ea580c] text-[#131722] dark:text-[#e5e5e5]'
                  : 'fintech-card border-[#e5e5e5] dark:border-[#2a2e39] text-[#525252] dark:text-[#8a8a8a] hover:border-[#ea580c]/45'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <XemaruxBrandIcon className="w-6 h-6 shrink-0 rounded-lg" />
                <span className="text-xs font-extrabold tracking-tight truncate">XemaruX AI</span>
              </span>
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  aiState.xemaruxConnected ? 'bg-[#3f8f5a] dark:bg-[#6ec089]' : 'bg-[#d4d4d4] dark:bg-[#404040]'
                }`}
              />
            </button>

            <button
              type="button"
              id="btn_switch_provider_zrouter"
              onClick={() => {
                setErrorMsg(null);
                setSuccessMsg(null);
                aiConfigService.setProvider('zrouter');
              }}
              className={`h-12 px-3 rounded-2xl border flex items-center justify-between gap-2 transition-all active:scale-[0.98] cursor-pointer ${
                isZrouter
                  ? 'bg-[#fff7ed] dark:bg-[#2a2018] border-[#ea580c] text-[#131722] dark:text-[#e5e5e5]'
                  : 'fintech-card border-[#e5e5e5] dark:border-[#2a2e39] text-[#525252] dark:text-[#8a8a8a] hover:border-[#ea580c]/45'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <ZrouterBrandIcon className="w-6 h-6 shrink-0 rounded-lg" />
                <span className="text-xs font-extrabold tracking-tight truncate">ZRouter AI</span>
              </span>
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  aiState.zrouterConnected ? 'bg-[#3f8f5a] dark:bg-[#6ec089]' : 'bg-[#d4d4d4] dark:bg-[#404040]'
                }`}
              />
            </button>
          </div>

          {!isZrouter ? (
          /* XemaruX Login / Account & Balance Card */
          !aiState.xemaruxConnected ? (
            <section id="section_xemarux_login" className="fintech-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-start gap-3 mb-4">
                <XemaruxBrandIcon className="w-10 h-10 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight">
                    Hubungkan Akun XemaruX AI
                  </h2>
                  <p className="text-xs text-[#737373] dark:text-[#8a8a8a] mt-1 leading-relaxed">
                    Masukkan API key <span className="font-mono-num font-semibold text-[#131722] dark:text-[#e5e5e5]">sk-...</span> untuk mengakses model yang tersedia pada paket XemaruX Anda dan memantau pemakaian secara real-time.
                  </p>
                </div>
              </div>

              <form onSubmit={(e) => void handleXemaruxLogin(e)} className="space-y-3">
                <div className="relative">
                  <input
                    id="input_xemarux_api_key"
                    type={showXemaruxKey ? 'text' : 'password'}
                    value={xemaruxKeyInput}
                    onChange={(e) => setXemaruxKeyInput(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="sk-xrx-... / sk-xxxxxxxxxxxxxxxx"
                    className="w-full h-11 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] pl-3.5 pr-11 rounded-xl text-[13px] font-mono-num text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
                  />
                  <button
                    type="button"
                    onClick={() => setShowXemaruxKey((prev) => !prev)}
                    aria-label={showXemaruxKey ? 'Sembunyikan API key' : 'Tampilkan API key'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#737373] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer"
                  >
                    {showXemaruxKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    id="btn_xemarux_login"
                    disabled={isXemaruxLoggingIn}
                    className="flex-1 min-w-0 h-11 px-4 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-[#ffffff] text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap transition-all active:scale-[0.98] cursor-pointer disabled:opacity-65"
                  >
                    {isXemaruxLoggingIn ? (
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    ) : (
                      <KeyRound className="w-4 h-4 shrink-0" />
                    )}
                    <span>{isXemaruxLoggingIn ? 'Memverifikasi...' : 'Masuk & Cek Akun'}</span>
                  </button>

                  <a
                    id="link_xemarux_console"
                    href={XEMARUX_CONSOLE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Buka xemarux.com"
                    aria-label="Buka xemarux.com"
                    className="h-11 px-3.5 sm:px-4 rounded-xl border border-[#ea580c]/30 bg-[#fff7ed] dark:bg-[#2a2018] hover:border-[#ea580c]/60 text-[#ea580c] dark:text-[#fb923c] text-xs font-bold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-all active:scale-[0.98]"
                  >
                    <XemaruxBrandIcon className="w-4 h-4 shrink-0" />
                    <span>xemarux.com</span>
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
              <section id="section_xemarux_account" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                    <XemaruxBrandIcon className="w-10 h-10 sm:w-11 sm:h-11 shrink-0 rounded-xl" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 mb-0.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#3f8f5a] dark:bg-[#6ec089] shrink-0" />
                        <span className="text-[11px] font-semibold text-[#2f6b43] dark:text-[#6ec089] whitespace-nowrap">
                          Terhubung
                        </span>
                      </div>
                      <h2
                        title={xemaruxPrimaryHeadline}
                        className="text-[15px] sm:text-xl font-extrabold font-mono-num tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight whitespace-nowrap"
                      >
                        {xemaruxPrimaryHeadline}
                      </h2>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      id="btn_refresh_xemarux_status"
                      disabled={isRefreshingXemarux}
                      onClick={() => void handleRefreshXemaruxStatus()}
                      title="Cek Status XemaruX"
                      aria-label="Cek Status XemaruX"
                      className="h-9 px-2.5 sm:px-3 rounded-xl fintech-pill-inactive text-xs font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/50 flex items-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-60"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] ${isRefreshingXemarux ? 'animate-spin' : ''}`} />
                      <span className="hidden sm:inline whitespace-nowrap">Refresh</span>
                    </button>
                    <button
                      type="button"
                      id="btn_xemarux_logout"
                      onClick={() => void handleLogoutXemarux()}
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
                      {aiState.xemaruxMaskedKey || 'sk-xrx-••••'}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2.5 min-w-0">
                    <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a] mb-0.5">
                      Saldo / Kuota
                    </span>
                    <span className="block text-xs font-bold font-mono-num text-[#131722] dark:text-[#e5e5e5] truncate">
                      {aiState.xemaruxAccount?.balanceUsd !== null && aiState.xemaruxAccount?.balanceUsd !== undefined
                        ? `$${aiState.xemaruxAccount.balanceUsd.toFixed(2)}`
                        : aiState.xemaruxAccount?.tokens !== null && aiState.xemaruxAccount?.tokens !== undefined
                          ? `${formatXemaruxTokens(aiState.xemaruxAccount.tokens)} token`
                          : aiState.xemaruxAccount?.rupiah !== null && aiState.xemaruxAccount?.rupiah !== undefined
                            ? `Rp ${Math.round(aiState.xemaruxAccount.rupiah).toLocaleString('id-ID')}`
                            : 'Aktif'}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2.5 min-w-0">
                    <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a] mb-0.5">
                      {aiState.xemaruxAccount?.rupiah !== null && aiState.xemaruxAccount?.rupiah !== undefined
                        ? 'Estimasi Rupiah'
                        : 'Akun / Paket'}
                    </span>
                    <span className="block text-xs font-bold font-mono-num text-[#131722] dark:text-[#e5e5e5] truncate">
                      {aiState.xemaruxAccount?.rupiah !== null && aiState.xemaruxAccount?.rupiah !== undefined
                        ? `Rp ${Math.round(aiState.xemaruxAccount.rupiah).toLocaleString('id-ID')}`
                        : aiState.xemaruxAccount?.username ||
                          aiState.xemaruxAccount?.plan ||
                          aiState.xemaruxAccount?.email ||
                          'XemaruX AI'}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2.5 min-w-0">
                    <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a] mb-0.5">
                      Model Aktif
                    </span>
                    <span className="block text-xs font-bold text-[#ea580c] dark:text-[#fb923c] leading-snug truncate">
                      {activeXemaruxModelObj?.name || aiState.xemaruxModel}
                    </span>
                  </div>
                </div>
                <div className="mt-3 pt-2.5 border-t border-[#f0f0f0] dark:border-[#2a2e39] flex items-center justify-between gap-2">
                  <p className="text-[11px] text-[#737373] dark:text-[#8a8a8a] leading-relaxed whitespace-nowrap">
                    Gateway ai.xemarux.com{planBadgeLabel ? ` · ${planBadgeLabel}` : ''}
                  </p>
                  <a
                    id="link_xemarux_console_account"
                    href={XEMARUX_CONSOLE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-[11px] font-bold text-[#ea580c] dark:text-[#fb923c] hover:underline whitespace-nowrap shrink-0"
                  >
                    <XemaruxBrandIcon className="w-4 h-4 shrink-0" />
                    <span>xemarux.com</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                </div>
              </section>

              {/* Statistik Pemakaian XemaruX */}
              <section id="section_xemarux_usage" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2.5 pb-3 mb-3.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[#fff7ed] dark:bg-[#2a2018] border border-[#ea580c]/25 flex items-center justify-center shrink-0">
                      <Activity className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-[13px] sm:text-[14px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] uppercase leading-tight">
                        Statistik Pemakaian
                      </h2>
                      <p className="text-[11px] text-[#737373] dark:text-[#8a8a8a] leading-tight mt-0.5 truncate">
                        {xemaruxUsageReport?.source === 'live'
                          ? 'Sinkron dari ai.xemarux.com'
                          : 'Statistik pemakaian sesi aktif'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    id="btn_refresh_xemarux_usage"
                    disabled={xemaruxUsageLoading}
                    onClick={() => void loadXemaruxUsageReport(xemaruxSince, xemaruxUntil)}
                    className="h-8 px-2.5 rounded-lg fintech-pill-inactive text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/50 flex items-center gap-1 cursor-pointer active:scale-95 shrink-0 disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3 h-3 text-[#ea580c] dark:text-[#fb923c] ${xemaruxUsageLoading ? 'animate-spin' : ''}`} />
                    <span className="whitespace-nowrap">{xemaruxUsageLoading ? 'Memuat' : 'Muat'}</span>
                  </button>
                </div>

                {/* Date Filters & Quick Presets */}
                <div className="space-y-2.5 mb-3.5">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a] mb-1">
                        Dari
                      </span>
                      <input
                        type="date"
                        value={xemaruxSince}
                        max={xemaruxUntil}
                        onChange={(e) => setXemaruxSince(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-xl fintech-input text-xs font-mono-num text-[#131722] dark:text-[#e5e5e5] outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a] mb-1">
                        Sampai
                      </span>
                      <input
                        type="date"
                        value={xemaruxUntil}
                        min={xemaruxSince}
                        max={defaultRange.maxDate}
                        onChange={(e) => setXemaruxUntil(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-xl fintech-input text-xs font-mono-num text-[#131722] dark:text-[#e5e5e5] outline-none"
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-4 gap-2">
                    <button
                      type="button"
                      disabled={xemaruxUsageLoading}
                      onClick={() => void loadXemaruxUsageReport(xemaruxSince, xemaruxUntil)}
                      className="h-9 px-2 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-[#ffffff] text-[11px] font-bold cursor-pointer active:scale-[0.97] disabled:opacity-60 whitespace-nowrap flex items-center justify-center"
                    >
                      {xemaruxUsageLoading ? 'Memuat...' : 'Tampilkan'}
                    </button>
                    {[7, 30, 90].map((days) => (
                      <button
                        key={days}
                        type="button"
                        disabled={xemaruxUsageLoading}
                        onClick={() => handleApplyXemaruxUsagePreset(days)}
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
                      {(xemaruxUsageReport?.totals.requests || 0).toLocaleString('id-ID')}×
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2">
                    <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#8a8a8a]">Input</span>
                    <span className="block text-xs font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                      {(xemaruxUsageReport?.totals.prompt_tokens || 0).toLocaleString('id-ID')}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2">
                    <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#8a8a8a]">Output</span>
                    <span className="block text-xs font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                      {(xemaruxUsageReport?.totals.completion_tokens || 0).toLocaleString('id-ID')}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2">
                    <span className="block text-[10px] font-semibold text-[#737373] dark:text-[#8a8a8a]">Total Token</span>
                    <span className="block text-xs font-extrabold font-mono-num text-[#ea580c] dark:text-[#fb923c] mt-0.5">
                      {(xemaruxUsageReport?.totals.total_tokens || 0).toLocaleString('id-ID')}
                    </span>
                  </div>
                </div>

                {xemaruxUsageError ? (
                  <div className="rounded-xl px-3 py-2.5 bg-[#f5f5f5] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] text-xs font-semibold text-[#b04b36] dark:text-[#f29d89]">
                    {xemaruxUsageError}
                  </div>
                ) : xemaruxUsageLoading && !xemaruxUsageReport ? (
                  <div className="py-6 flex items-center justify-center gap-2 text-xs text-[#737373] dark:text-[#8a8a8a]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
                    <span>Memuat data pemakaian...</span>
                  </div>
                ) : !xemaruxUsageReport || xemaruxUsageReport.rows.length === 0 ? (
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
                        {xemaruxUsageReport.rows.map((row, idx) => (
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

                {xemaruxUsageReport?.note && (
                  <p className="mt-2.5 text-[10.5px] text-[#737373] dark:text-[#8a8a8a] leading-relaxed">
                    {xemaruxUsageReport.note}
                  </p>
                )}
              </section>

              {/* XemaruX Model Catalog & Picker — filtered to active & plan-eligible usable models */}
              <section id="section_xemarux_models" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                  <div className="min-w-0">
                    <h2 className="text-[15px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight">
                      Pilih Model XemaruX AI
                    </h2>
                    <p className="text-xs text-[#737373] dark:text-[#8a8a8a] mt-0.5">
                      {xemaruxModels.length} model aktif sesuai paket
                      {rawTotal > xemaruxModels.length ? ` (dari ${rawTotal})` : ''}
                      <span aria-hidden="true"> · </span>
                      {xemaruxSyncTimeLabel ? `Sinkron ${xemaruxSyncTimeLabel}` : 'Katalog ai.xemarux.com'}
                    </p>
                  </div>
                </div>

                <div className="space-y-3.5 mb-4">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[#737373] dark:text-[#8a8a8a] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      id="input_search_xemarux_models"
                      value={xemaruxSearch}
                      onChange={(e) => setXemaruxSearch(e.target.value)}
                      placeholder="Cari model atau vendor XemaruX..."
                      className="w-full h-10 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] pl-9 pr-9 rounded-xl text-[13px] text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
                    />
                    {xemaruxSearch && (
                      <button
                        type="button"
                        onClick={() => setXemaruxSearch('')}
                        aria-label="Hapus pencarian"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#737373] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {xemaruxFilterGroups.tierTabs.length > 1 && (
                    <div className="space-y-2">
                      <span className="block text-[11px] font-semibold text-[#737373] dark:text-[#8a8a8a]">
                        Filter &amp; Tier
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        {xemaruxFilterGroups.tierTabs.map((tab) => {
                          const active = xemaruxFilter === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setXemaruxFilter(tab.id)}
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

                  {xemaruxFilterGroups.vendorTabs.length > 1 && (
                    <div className="space-y-2 pt-3 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                      <span className="block text-[11px] font-semibold text-[#737373] dark:text-[#8a8a8a]">
                        Penyedia Model
                      </span>
                      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
                        {xemaruxFilterGroups.vendorTabs.map((tab) => {
                          const active = xemaruxFilter === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setXemaruxFilter(tab.id)}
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

                {xemaruxModels.length === 0 ? (
                  <div className="py-8 px-4 text-center space-y-3 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                    <p className="text-xs font-medium text-[#404040] dark:text-[#8a8a8a]">
                      Belum ada model aktif yang cocok dengan paket Anda. Tekan Sinkron untuk memuat ulang katalog.
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleManualSyncXemarux()}
                      className="h-9 px-4 rounded-lg fintech-pill-inactive text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c]/50 cursor-pointer"
                    >
                      Muat Katalog XemaruX
                    </button>
                  </div>
                ) : filteredXemaruxModels.length === 0 ? (
                  <div className="py-8 px-4 text-center space-y-3 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                    <p className="text-xs font-medium text-[#404040] dark:text-[#8a8a8a]">
                      Tidak ada model XemaruX yang cocok dengan pencarian ini.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setXemaruxSearch('');
                        setXemaruxFilter('ALL');
                      }}
                      className="h-9 px-4 rounded-lg fintech-pill-inactive text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c]/50 cursor-pointer"
                    >
                      Tampilkan Semua ({xemaruxModels.length})
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredXemaruxModels.map((m) => {
                      const isSelected = (aiState.xemaruxModel || XEMARUX_DEFAULT_MODEL) === m.id;
                      const ctxLabel = formatContextLimit(m.maxInput);
                      const checkState = modelHealth[`xemarux:${m.id}`];
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => void handleSelectXemaruxModel(m)}
                          className={`w-full rounded-2xl border p-3.5 text-left transition-all active:scale-[0.988] cursor-pointer flex flex-col gap-2.5 ${
                            isSelected
                              ? 'bg-[#ffffff] dark:bg-[#1e222d] border-[#ea580c]'
                              : 'bg-[#ffffff] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] hover:border-[#d4d4d4] dark:hover:border-[#404040]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2.5 w-full">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="w-9 h-9 rounded-xl bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] flex items-center justify-center shrink-0">
                                <AiBrandIcon brand={`${m.id} ${m.name} ${m.vendor}`} className="w-4.5 h-4.5" />
                              </span>
                              <div className="min-w-0">
                                <span className="text-[13.5px] font-bold text-[#131722] dark:text-[#e5e5e5] leading-snug block break-words">
                                  {m.name}
                                </span>
                                <span className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] leading-snug block break-all">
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

                          <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1.5 pt-2.5 border-t border-[#f0f0f0] dark:border-[#2a2e39] w-full text-[11px] text-[#737373] dark:text-[#8a8a8a]">
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <span className="font-semibold text-[#c2541a] dark:text-[#fb923c] whitespace-nowrap">
                                {m.vendor || 'XemaruX'}
                              </span>
                              {m.tier && (
                                <>
                                  <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                                  <span className="capitalize whitespace-nowrap">{m.tier}</span>
                                </>
                              )}
                              {ctxLabel && (
                                <>
                                  <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                                  <span className="font-mono-num whitespace-nowrap">{ctxLabel}</span>
                                </>
                              )}
                              {m.free && (
                                <>
                                  <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                                  <span className="font-semibold text-[#2f6b43] dark:text-[#6ec089] whitespace-nowrap">Gratis</span>
                                </>
                              )}
                            </div>
                            {checkState ? (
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
          )
          ) : !aiState.zrouterConnected ? (
            <section id="section_zrouter_login" className="fintech-card rounded-2xl p-4 sm:p-5">
              <div className="flex items-start gap-3 mb-4">
                <ZrouterBrandIcon className="w-10 h-10 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-[15px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight">
                    Hubungkan Akun ZRouter AI
                  </h2>
                  <p className="text-xs text-[#737373] dark:text-[#8a8a8a] mt-1 leading-relaxed">
                    Masukkan API key <span className="font-mono-num font-semibold text-[#131722] dark:text-[#e5e5e5]">zr_...</span> untuk menampilkan saldo PAYG, Token Plan aktif, statistik pemakaian, dan model AI sesuai paket Anda.
                  </p>
                </div>
              </div>

              <form onSubmit={(e) => void handleZrouterLogin(e)} className="space-y-3">
                <div className="relative">
                  <input
                    id="input_zrouter_api_key"
                    type={showZrouterKey ? 'text' : 'password'}
                    value={zrouterKeyInput}
                    onChange={(e) => setZrouterKeyInput(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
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
              {/* ZRouter Account & Balance Card */}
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
                      title="Cek Status ZRouter"
                      aria-label="Cek Status ZRouter"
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
                        ? `$${aiState.zrouterAccount.balanceUsd.toFixed(aiState.zrouterAccount.balanceUsd > 0 && aiState.zrouterAccount.balanceUsd < 1 ? 4 : 2)}`
                        : '$0.00'}
                    </span>
                  </div>

                  <div className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2.5 min-w-0">
                    <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a] mb-0.5">
                      Paket / Kuota
                    </span>
                    <span className="block text-xs font-bold font-mono-num text-[#131722] dark:text-[#e5e5e5] truncate">
                      {aiState.zrouterAccount?.tokens !== null && aiState.zrouterAccount?.tokens !== undefined
                        ? `${formatXemaruxTokens(aiState.zrouterAccount.tokens)} token`
                        : aiState.zrouterAccount?.plan || 'PAYG'}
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
                  <p className="text-[11px] text-[#737373] dark:text-[#8a8a8a] leading-relaxed truncate">
                    Gateway api.zrouter.dev{aiState.zrouterAccount?.plan ? ` · ${aiState.zrouterAccount.plan}` : ''}
                  </p>
                  <a
                    id="link_zrouter_console_account"
                    href={ZROUTER_CONSOLE_URL}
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

              {/* Active Token Plans Card */}
              {aiState.zrouterAccount && aiState.zrouterAccount.tokenPlans.length > 0 && (
                <section id="section_zrouter_token_plans" className="fintech-card rounded-2xl p-4 sm:p-5">
                  <div className="pb-3 mb-3 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                    <h2 className="text-[13px] sm:text-[14px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] uppercase leading-tight">
                      Token Plan Aktif
                    </h2>
                    <p className="text-[11px] text-[#737373] dark:text-[#8a8a8a] mt-0.5">
                      Kuota Token Plan dipakai lebih dulu sebelum saldo PAYG.
                    </p>
                  </div>
                  <div className="space-y-2.5">
                    {aiState.zrouterAccount.tokenPlans.map((tp, idx) => {
                      const pct =
                        tp.purchasedTokens > 0
                          ? Math.min(100, Math.max(0, (tp.remainingTokens / tp.purchasedTokens) * 100))
                          : 0;
                      const isActive = tp.status === 'active' && tp.remainingTokens > 0;
                      return (
                        <div
                          key={`${tp.model}-${idx}`}
                          className="rounded-xl bg-[#f8f8f8] dark:bg-[#252936] border border-[#ebebeb] dark:border-[#323646] px-3 py-2.5"
                        >
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="text-xs font-bold font-mono-num text-[#131722] dark:text-[#e5e5e5] truncate">
                              {tp.model}
                            </span>
                            <span
                              className={`text-[10.5px] font-bold whitespace-nowrap shrink-0 ${
                                isActive
                                  ? 'text-[#2f6b43] dark:text-[#6ec089]'
                                  : 'text-[#737373] dark:text-[#8a8a8a]'
                              }`}
                            >
                              {isActive ? 'Aktif' : tp.status}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[#e5e5e5] dark:bg-[#323646] overflow-hidden mb-1.5">
                            <div
                              className="h-full rounded-full bg-[#ea580c] transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                            <span>Sisa: <strong className="text-[#131722] dark:text-[#e5e5e5]">{formatXemaruxTokens(tp.remainingTokens)}</strong></span>
                            <span>Total: {formatXemaruxTokens(tp.purchasedTokens)}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}

              {/* Statistik Pemakaian ZRouter */}
              <section id="section_zrouter_usage" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2.5 pb-3 mb-3.5 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-[#fff7ed] dark:bg-[#2a2018] border border-[#ea580c]/25 flex items-center justify-center shrink-0">
                      <Activity className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-[13px] sm:text-[14px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] uppercase leading-tight">
                        Statistik Pemakaian
                      </h2>
                      <p className="text-[11px] text-[#737373] dark:text-[#8a8a8a] leading-tight mt-0.5 truncate">
                        {zrouterUsageReport?.source === 'live'
                          ? 'Sinkron dari api.zrouter.dev'
                          : 'Statistik pemakaian sesi aktif'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    id="btn_refresh_zrouter_usage"
                    disabled={zrouterUsageLoading}
                    onClick={() => void loadZrouterUsageReport(zrouterSince, zrouterUntil)}
                    className="h-8 px-2.5 rounded-lg fintech-pill-inactive text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/50 flex items-center gap-1 cursor-pointer active:scale-95 shrink-0 disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3 h-3 text-[#ea580c] dark:text-[#fb923c] ${zrouterUsageLoading ? 'animate-spin' : ''}`} />
                    <span className="whitespace-nowrap">{zrouterUsageLoading ? 'Memuat' : 'Muat'}</span>
                  </button>
                </div>

                {/* Date Filters & Quick Presets */}
                <div className="space-y-2.5 mb-3.5">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a] mb-1">
                        Dari
                      </span>
                      <input
                        type="date"
                        value={zrouterSince}
                        max={zrouterUntil}
                        onChange={(e) => setZrouterSince(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-xl fintech-input text-xs font-mono-num text-[#131722] dark:text-[#e5e5e5] outline-none"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[10.5px] font-semibold text-[#737373] dark:text-[#8a8a8a] mb-1">
                        Sampai
                      </span>
                      <input
                        type="date"
                        value={zrouterUntil}
                        min={zrouterSince}
                        max={defaultRange.maxDate}
                        onChange={(e) => setZrouterUntil(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-xl fintech-input text-xs font-mono-num text-[#131722] dark:text-[#e5e5e5] outline-none"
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

                {zrouterUsageReport && zrouterUsageReport.totals.cost_usd > 0 && (
                  <p className="mb-3 text-[11px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                    Total biaya periode ini: <strong className="text-[#131722] dark:text-[#e5e5e5]">${zrouterUsageReport.totals.cost_usd.toFixed(6)}</strong> USD
                  </p>
                )}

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
              </section>

              {/* ZRouter Model Catalog & Picker */}
              <section id="section_zrouter_models" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3 pb-3.5 mb-4 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                  <div className="min-w-0">
                    <h2 className="text-[15px] font-extrabold tracking-tight text-[#131722] dark:text-[#e5e5e5] leading-tight">
                      Pilih Model ZRouter AI
                    </h2>
                    <p className="text-xs text-[#737373] dark:text-[#8a8a8a] mt-0.5">
                      {zrouterModels.length} model sesuai plan di API key
                      {zrouterRawTotal > zrouterModels.length ? ` (dari ${zrouterRawTotal})` : ''}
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
                      placeholder="Cari model atau vendor ZRouter..."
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
                      Belum ada model aktif yang cocok dengan plan pada key Anda. Tekan Sinkron untuk memuat ulang katalog.
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleManualSyncZrouter()}
                      className="h-9 px-4 rounded-lg fintech-pill-inactive text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] hover:border-[#ea580c]/50 cursor-pointer"
                    >
                      Muat Katalog ZRouter
                    </button>
                  </div>
                ) : filteredZrouterModels.length === 0 ? (
                  <div className="py-8 px-4 text-center space-y-3 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
                    <p className="text-xs font-medium text-[#404040] dark:text-[#8a8a8a]">
                      Tidak ada model ZRouter yang cocok dengan pencarian ini.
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
                      const isSelected = (aiState.zrouterModel || ZROUTER_DEFAULT_MODEL) === m.id;
                      const checkState = modelHealth[`zrouter:${m.id}`];
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => void handleSelectZrouterModel(m)}
                          className={`w-full rounded-2xl border p-3.5 text-left transition-all active:scale-[0.988] cursor-pointer flex flex-col gap-2.5 ${
                            isSelected
                              ? 'bg-[#ffffff] dark:bg-[#1e222d] border-[#ea580c]'
                              : 'bg-[#ffffff] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] hover:border-[#d4d4d4] dark:hover:border-[#404040]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2.5 w-full">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="w-9 h-9 rounded-xl bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] flex items-center justify-center shrink-0">
                                <AiBrandIcon brand={`${m.id} ${m.name} ${m.vendor}`} className="w-4.5 h-4.5" />
                              </span>
                              <div className="min-w-0">
                                <span className="text-[13.5px] font-bold text-[#131722] dark:text-[#e5e5e5] leading-snug block break-words">
                                  {m.name}
                                </span>
                                <span className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] leading-snug block break-all">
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

                          <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1.5 pt-2.5 border-t border-[#f0f0f0] dark:border-[#2a2e39] w-full text-[11px] text-[#737373] dark:text-[#8a8a8a]">
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                              <span className="font-semibold text-[#c2541a] dark:text-[#fb923c] whitespace-nowrap">
                                {m.vendor || 'ZRouter'}
                              </span>
                              {m.tier && (
                                <>
                                  <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                                  <span className="capitalize whitespace-nowrap">{m.tier}</span>
                                </>
                              )}
                              {m.inActivePlan && (
                                <>
                                  <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                                  <span className="font-semibold text-[#2f6b43] dark:text-[#6ec089] whitespace-nowrap">
                                    Token Plan{m.planTokensRemaining !== undefined ? ` (${formatXemaruxTokens(m.planTokensRemaining)})` : ''}
                                  </span>
                                </>
                              )}
                              {m.free && (
                                <>
                                  <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
                                  <span className="font-semibold text-[#2f6b43] dark:text-[#6ec089] whitespace-nowrap">Gratis</span>
                                </>
                              )}
                            </div>
                            {checkState ? renderConnectionStatus(checkState, 'sm') : null}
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
