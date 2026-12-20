import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  BarChart3,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronUp,
  Clock,
  Coins,
  Copy,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LayoutGrid,
  Power,
  RefreshCw,
  Search,
  Server,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import {
  aiConfigService,
  AiConfigState,
  AiEngineType,
  DEATCODE_DASHBOARD_URL,
  estimateModelUsdPerRequest,
  formatDeatcodeModelName,
  formatDeatcodeUsdAsTokens,
  formatIdrCurrency,
  MASTERFX_DEFAULT_MODEL,
  MASTERFX_PREXZY_MODELS,
  SavedAiProfile,
} from '../services/aiConfigService';
import { MasterFxBrandLogo } from './MasterFxBrandLogo';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

interface AiSettingsPageProps {
  isOpen: boolean;
  onClose: () => void;
}

function toUtcYmd(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function daysAgoYmd(daysMinusOne: number): { since: string; until: string } {
  const now = new Date();
  const since = new Date(now.getTime() - daysMinusOne * 86400_000);
  return { since: toUtcYmd(since), until: toUtcYmd(now) };
}

function formatUsdId(usd: number): string {
  return `$${(Number(usd) || 0).toFixed(4).replace('.', ',')} USD`;
}

export const AiSettingsPage: React.FC<AiSettingsPageProps> = ({ isOpen, onClose }) => {
  const [aiState, setAiState] = useState<AiConfigState>(() => aiConfigService.getState());
  const [selectedViewEngine, setSelectedViewEngine] = useState<AiEngineType>(() =>
    aiConfigService.getState().activeEngine === 'deatcode' ? 'deatcode' : 'masterfx'
  );

  const [apiKeyInput, setApiKeyInput] = useState<string>('');
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const [showConnectionSettingsDrawer, setShowConnectionSettingsDrawer] = useState<boolean>(false);

  const [showDeatcodeModelPicker, setShowDeatcodeModelPicker] = useState<boolean>(false);
  const [modelSearch, setModelSearch] = useState<string>('');
  const [selectedVendorFilter, setSelectedVendorFilter] = useState<string>('ALL');

  const initialRange = useMemo(() => daysAgoYmd(29), []);
  const [tokscaleSince, setTokscaleSince] = useState<string>(initialRange.since);
  const [tokscaleUntil, setTokscaleUntil] = useState<string>(initialRange.until);
  const [activePresetDays, setActivePresetDays] = useState<number | null>(30);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isRefreshingDashboard, setIsRefreshingDashboard] = useState<boolean>(false);
  const [isTestingConnection, setIsTestingConnection] = useState<boolean>(false);
  const [isSyncingCatalog, setIsSyncingCatalog] = useState<boolean>(false);
  const [isSwitchingEngine, setIsSwitchingEngine] = useState<boolean>(false);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    const unsub = aiConfigService.subscribe(() => {
      setAiState({ ...aiConfigService.getState() });
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    const current = aiConfigService.getState();
    setSelectedViewEngine(current.activeEngine === 'deatcode' ? 'deatcode' : 'masterfx');
    void aiConfigService.refreshSession().then((st) => {
      setSelectedViewEngine(st.activeEngine === 'deatcode' ? 'deatcode' : 'masterfx');
      if (st.hasApiKey) {
        setIsRefreshingDashboard(true);
        void aiConfigService.fetchDashboard().finally(() => setIsRefreshingDashboard(false));
      }
    });
    if (current.models.length === 0) {
      void aiConfigService.fetchModels();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, onClose]);

  const vendors = useMemo(() => {
    const set = new Set<string>();
    for (const m of aiState.models) {
      if (m.vendor) set.add(m.vendor);
    }
    return ['ALL', ...Array.from(set)];
  }, [aiState.models]);

  const filteredDeatcodeModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    return aiState.models.filter((m) => {
      if (selectedVendorFilter !== 'ALL' && m.vendor !== selectedVendorFilter) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.vendor.toLowerCase().includes(q)
      );
    });
  }, [aiState.models, modelSearch, selectedVendorFilter]);

  const activeDeatcodeModelObj = useMemo(
    () => aiState.models.find((m) => m.id === aiState.selectedModel) || null,
    [aiState.models, aiState.selectedModel]
  );

  const activeMasterfxModelObj = useMemo(
    () =>
      MASTERFX_PREXZY_MODELS.find(
        (m) => m.id === (aiState.masterfxModel || MASTERFX_DEFAULT_MODEL)
      ) || MASTERFX_PREXZY_MODELS[0],
    [aiState.masterfxModel]
  );

  const activeDeatcodeEstUsdPerReq = useMemo(
    () => estimateModelUsdPerRequest(activeDeatcodeModelObj),
    [activeDeatcodeModelObj]
  );

  const tokscaleReport = useMemo(
    () => aiConfigService.getTokscaleReport(tokscaleSince, tokscaleUntil),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tokscaleSince, tokscaleUntil, aiState.tokscaleLedger, aiState.localUsage, aiState.models, aiState.maskedApiKey]
  );

  const savedApiKeyProfiles = useMemo(
    () => aiState.savedProfiles.filter((p) => Boolean(p.maskedApiKey)),
    [aiState.savedProfiles]
  );

  const handleCopyText = useCallback(async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(id);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === id ? null : prev));
      }, 1800);
    } catch {
      // clipboard fallback ignored cleanly
    }
  }, []);

  const handleFrontPageEngineSwitch = async (engine: AiEngineType) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setSelectedViewEngine(engine);

    if (engine === 'masterfx') {
      setIsSwitchingEngine(true);
      const res = await aiConfigService.setEngineAndModel('masterfx', undefined, aiState.masterfxModel);
      setIsSwitchingEngine(false);
      if (!res.ok) {
        setErrorMsg(res.error || 'Gagal mengganti ke AI MasterFX.');
        return;
      }
      setSuccessMsg(`Seluruh AI aplikasi aktif menggunakan AI MasterFX (${activeMasterfxModelObj.name}).`);
      return;
    }

    if (aiState.hasApiKey) {
      setIsSwitchingEngine(true);
      const res = await aiConfigService.setEngineAndModel('deatcode', aiState.selectedModel);
      setIsSwitchingEngine(false);
      if (!res.ok) {
        setErrorMsg(res.error || 'Gagal mengaktifkan DeatCode AI.');
        return;
      }
      void aiConfigService.fetchDashboard();
      setSuccessMsg(`Seluruh AI aplikasi aktif menggunakan DeatCode AI (${formatDeatcodeModelName(aiState.selectedModel)}).`);
    }
  };

  const handleSelectMasterfxModel = async (modelId: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsSwitchingEngine(true);
    const res = await aiConfigService.setEngineAndModel('masterfx', undefined, modelId);
    setIsSwitchingEngine(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Gagal memilih model AI MasterFX.');
      return;
    }
    const chosen = MASTERFX_PREXZY_MODELS.find((m) => m.id === modelId);
    setSuccessMsg(`Model AI MasterFX beralih ke ${chosen?.name || modelId}.`);
  };

  const handleSelectDeatcodeModel = async (modelId: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsSwitchingEngine(true);
    const res = await aiConfigService.setEngineAndModel('deatcode', modelId);
    setIsSwitchingEngine(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Gagal memilih model DeatCode AI.');
      return;
    }
    setShowDeatcodeModelPicker(false);
    setSuccessMsg(`Model DeatCode AI aktif diubah ke ${formatDeatcodeModelName(modelId)}.`);
  };

  const handleConnectApiKeySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleaned = apiKeyInput.trim();
    if (!cleaned) {
      setErrorMsg('Masukkan API Key Gateway DeatCode (dc_live_...) terlebih dahulu.');
      return;
    }
    setIsSubmitting(true);
    const res = await aiConfigService.connectWithApiKey(cleaned, aiState.selectedModel);
    setIsSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'API Key DeatCode tidak valid atau gagal diverifikasi.');
      return;
    }
    setApiKeyInput('');
    setShowConnectionSettingsDrawer(false);
    setSelectedViewEngine('deatcode');
    setSuccessMsg('API Key DeatCode terhubung. Sisa saldo token & Tokscale dimuat.');
    void aiConfigService.fetchModels();
  };

  const handleQuickReconnect = async (profile: SavedAiProfile) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsSubmitting(true);
    const res = await aiConfigService.reconnectSaved(profile);
    setIsSubmitting(false);
    if (!res.ok) {
      setErrorMsg(res.error || 'Gagal menghubungkan ulang API Key tersimpan.');
      return;
    }
    setSelectedViewEngine('deatcode');
    setSuccessMsg(`Terhubung kembali dengan ${profile.maskedApiKey || profile.label}.`);
    void aiConfigService.fetchModels();
  };

  const handleRefreshDashboard = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsRefreshingDashboard(true);
    const [dashRes] = await Promise.all([
      aiConfigService.fetchDashboard(),
      aiConfigService.fetchModels(true),
    ]);
    setIsRefreshingDashboard(false);
    if (!dashRes.ok && dashRes.error) {
      setErrorMsg(dashRes.error);
      return;
    }
    setSuccessMsg('Sisa saldo token dan katalog model DeatCode berhasil disegarkan.');
  };

  const handleTestConnection = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setIsTestingConnection(true);
    const res = await aiConfigService.testConnection();
    setIsTestingConnection(false);
    if (res.latencyMs) {
      setLastLatencyMs(res.latencyMs);
    }
    if (!res.ok) {
      setErrorMsg(res.error || 'Uji koneksi Gateway DeatCode gagal.');
      return;
    }
    setSuccessMsg(res.message || 'Koneksi Gateway DeatCode aktif dan siap digunakan.');
  };

  const handleSyncCatalog = async () => {
    setErrorMsg(null);
    setIsSyncingCatalog(true);
    const list = await aiConfigService.fetchModels(true);
    setIsSyncingCatalog(false);
    setSuccessMsg(`Katalog model DeatCode diperbarui (${list.length} model · live).`);
  };

  const handleDisconnect = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setLastLatencyMs(null);
    setShowConnectionSettingsDrawer(false);
    await aiConfigService.disconnect();
    setSelectedViewEngine('masterfx');
    setSuccessMsg('API Key DeatCode diputuskan. Seluruh AI kembali menggunakan AI MasterFX.');
  };

  const applyTokscalePreset = (days: number) => {
    const range = daysAgoYmd(days - 1);
    setTokscaleSince(range.since);
    setTokscaleUntil(range.until);
    setActivePresetDays(days);
  };

  const gatewayUrl = (aiState.gatewayUrl || 'https://copilot.api-github.com/v1').replace(/\/+$/, '');
  const gatewayBaseUrl = gatewayUrl.replace(/\/v1\/?$/, '');

  const dash = aiState.dashboard;
  const kredit = aiState.kredit;
  const liveBalanceUsd = kredit ? kredit.balanceUsd : dash ? dash.balanceUsd : null;
  const liveBalanceIdr = kredit ? kredit.balanceIdr : dash ? dash.balanceIdr : null;
  const liveHasPaid = kredit ? kredit.hasPaid : dash ? dash.hasPaid : false;

  const processedTokensCount = aiState.localUsage.totalTokens;
  const requestCount = aiState.localUsage.requests;
  const promptTokCount = aiState.localUsage.promptTokens;
  const completionTokCount = aiState.localUsage.completionTokens;
  const tokscaleTotalUsd = tokscaleReport.totals.costUsd;

  const renderSavedApiKeysSection = () => (
    <section className="fintech-card rounded-2xl p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <Clock className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
          <h2 className="text-[11px] font-mono-num font-black uppercase tracking-wider text-[#121110] dark:text-[#f5f2eb] truncate">
            RIWAYAT API KEY TERSIMPAN
          </h2>
        </div>
        <span className="text-[10.5px] font-mono-num text-[#716d66] dark:text-[#a69e91] shrink-0">
          1-tap masuk
        </span>
      </div>

      {savedApiKeyProfiles.length === 0 ? (
        <div className="fintech-subcard rounded-xl p-3.5 text-xs text-[#544d42] dark:text-[#a69e91] leading-relaxed">
          Belum ada riwayat API Key tersimpan. API Key DeatCode yang berhasil diverifikasi otomatis
          tersimpan terenkripsi di sini untuk koneksi cepat 1-tap.
        </div>
      ) : (
        <div className="space-y-2">
          {savedApiKeyProfiles.map((prof) => {
            const isCurrent =
              aiState.hasApiKey && Boolean(prof.maskedApiKey) && prof.maskedApiKey === aiState.maskedApiKey;
            return (
              <div
                key={prof.id}
                className={`fintech-subcard rounded-xl p-3 flex items-center justify-between gap-2.5 ${
                  isCurrent ? 'border-[#ea580c]/55' : ''
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#f4e7e0]/80 dark:bg-[#2a1d17] border border-[#f2c9b3]/60 dark:border-[#4b2d1f] flex items-center justify-center shrink-0">
                    <KeyRound className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-mono-num font-extrabold text-[#121110] dark:text-[#f5f2eb] truncate">
                      {prof.maskedApiKey || prof.label}
                    </p>
                    <p className="text-[10.5px] font-mono-num text-[#716d66] dark:text-[#a69e91] truncate">
                      DeatCode Gateway{prof.selectedModel ? ` · ${prof.selectedModel}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {isCurrent ? (
                    <span className="px-2.5 py-1 rounded-lg bg-[#e9efe2] dark:bg-[#1a241e] border border-[#c6d5be] dark:border-[#2a3b30] text-[10px] font-mono-num font-bold uppercase text-[#059669] dark:text-[#34d399]">
                      Aktif
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={isSubmitting}
                      onClick={() => void handleQuickReconnect(prof)}
                      className="px-2.5 py-1.5 rounded-lg fintech-pill-inactive hover:text-[#ea580c] dark:hover:text-[#fb923c] text-[10.5px] font-mono-num font-bold uppercase cursor-pointer transition-colors active:scale-95"
                    >
                      Pakai
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => aiConfigService.removeSavedProfile(prof.id)}
                    title="Hapus riwayat"
                    aria-label="Hapus riwayat"
                    className="w-7 h-7 rounded-lg fintech-pill-inactive hover:text-[#dc2626] flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );

  const renderSecuritySection = () => (
    <section className="fintech-card rounded-2xl p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-[#e9efe2] dark:bg-[#1a241e] border border-[#c6d5be] dark:border-[#2a3b30] flex items-center justify-center shrink-0 mt-0.5">
          <ShieldCheck className="w-4 h-4 text-[#059669] dark:text-[#34d399]" />
        </div>
        <div className="min-w-0">
          <h2 className="text-[13px] font-extrabold text-[#121110] dark:text-[#f5f2eb] mb-1">
            Keamanan Koneksi &amp; Privasi API Key
          </h2>
          <p className="text-xs text-[#544d42] dark:text-[#a69e91] leading-relaxed">
            Koneksi Gateway DeatCode hanya memakai API Key terenkripsi AES-256-GCM melalui cookie
            HttpOnly, mengambil sisa saldo token live dari endpoint resmi{' '}
            <span className="font-mono-num">/v1/kredit</span>, serta tersinkronisasi aman di
            seluruh sesi perangkat.
          </p>
        </div>
      </div>
    </section>
  );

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
      {/* Subtle Institutional Micro-Grid */}
      <div className="absolute inset-0 pointer-events-none opacity-25 dark:opacity-10 editorial-ledger-lines z-0" />

      {/* Symmetrical Floating Split-Capsule Header (both sides 50px tall) */}
      <header className="relative z-30 shrink-0 px-3 sm:px-5 pt-2.5 pb-1 select-none">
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
              <span className="text-[9px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5 truncate">
                {selectedViewEngine === 'deatcode' ? 'DEATCODE AI' : 'MASTERFX AI ENGINE'}
              </span>
              <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase text-[#121110] dark:text-[#f5f2eb] leading-tight truncate">
                PENGATURAN AI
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

        {/* Underline Tabs Bar: Pengaturan | Website DeatCode */}
        <div
          role="tablist"
          aria-label="Navigasi Pengaturan AI"
          className="max-w-3xl lg:max-w-4xl mx-auto mt-2 flex items-center border-b border-[#ded6c5] dark:border-[#302b26]"
        >
          <button
            type="button"
            id="tab_ai_settings_main"
            role="tab"
            aria-selected={true}
            className="relative flex-1 py-2.5 px-2 text-xs font-bold whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center gap-1.5 text-[#ea580c] dark:text-[#fb923c]"
          >
            <Settings className="w-3.5 h-3.5 shrink-0 text-current" />
            <span className="font-sans font-bold">Pengaturan</span>
            <span className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
          </button>

          <a
            id="tab_ai_portal_console_dashboard"
            href={DEATCODE_DASHBOARD_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="relative flex-1 py-2.5 px-2 text-xs font-bold whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center gap-1.5 text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb]"
            title="Buka Dashboard Website DeatCode"
          >
            <LayoutGrid className="w-3.5 h-3.5 shrink-0 text-current" />
            <span className="font-sans font-bold">Website DeatCode</span>
            <ExternalLink className="w-3 h-3 shrink-0 opacity-75" />
          </a>
        </div>
      </header>

      {/* Scrollable Body */}
      <div className="relative z-10 flex-1 min-h-0 overflow-y-auto no-scrollbar px-3 sm:px-5 pt-3.5 pb-12">
        <div className="max-w-3xl lg:max-w-4xl mx-auto flex flex-col gap-3.5">
          {/* Status Alerts */}
          {errorMsg && (
            <div className="rounded-xl p-3 bg-[#f4e7e0] dark:bg-[#261b18] border border-[#dfc3b8] dark:border-[#3e2924] flex items-start gap-2.5 text-xs text-[#dc2626] dark:text-[#f87171]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1 leading-relaxed font-semibold">{errorMsg}</span>
              <button
                type="button"
                onClick={() => setErrorMsg(null)}
                className="p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {successMsg && (
            <div className="rounded-xl p-3 bg-[#e9efe2] dark:bg-[#1a241e] border border-[#c6d5be] dark:border-[#2a3b30] flex items-start gap-2.5 text-xs text-[#059669] dark:text-[#34d399]">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="flex-1 leading-relaxed font-semibold">{successMsg}</span>
              <button
                type="button"
                onClick={() => setSuccessMsg(null)}
                className="p-0.5 opacity-75 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* ================= FRONT-PAGE ENGINE SWITCHER (ALWAYS ON FRONT PAGE) ================= */}
          <section id="section_front_engine_switcher" className="fintech-card rounded-2xl p-3 sm:p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c] flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5" />
                ENGINE AI AKTIF GLOBAL
              </span>
              <span className="text-[10px] font-mono-num font-bold text-[#059669] dark:text-[#34d399]">
                {aiState.activeEngine === 'deatcode' ? 'Menggunakan DeatCode AI' : 'Menggunakan AI MasterFX'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                id="btn_select_engine_masterfx"
                disabled={isSwitchingEngine}
                onClick={() => void handleFrontPageEngineSwitch('masterfx')}
                className={`h-10 px-3 rounded-xl border text-xs font-mono-num font-black uppercase flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  selectedViewEngine === 'masterfx'
                    ? 'bg-[#ea580c] border-[#ea580c] text-[#faf7ef] shadow-sm'
                    : 'fintech-subcard text-[#544d42] dark:text-[#a69e91] hover:border-[#ea580c]/45'
                }`}
              >
                <MasterFxBrandLogo
                  size="xs"
                  rounded="sm"
                  className="w-[18px] h-[18px] shrink-0"
                />
                <span>AI MasterFX</span>
              </button>

              <button
                type="button"
                id="btn_select_engine_deatcode"
                disabled={isSwitchingEngine}
                onClick={() => void handleFrontPageEngineSwitch('deatcode')}
                className={`h-10 px-3 rounded-xl border text-xs font-mono-num font-black uppercase flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  selectedViewEngine === 'deatcode'
                    ? 'bg-[#ea580c] border-[#ea580c] text-[#faf7ef] shadow-sm'
                    : 'fintech-subcard text-[#544d42] dark:text-[#a69e91] hover:border-[#ea580c]/45'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                <span>DeatCode AI</span>
              </button>
            </div>
          </section>

          {selectedViewEngine === 'masterfx' ? (
            /* ================= DASHBOARD A: AI MASTERFX ================= */
            <>
              <section id="section_masterfx_dashboard" className="fintech-card rounded-2xl p-4 sm:p-5 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <MasterFxBrandLogo
                      size="md"
                      rounded="lg"
                      className="w-9 h-9 shrink-0"
                    />
                    <div className="min-w-0">
                      <span className="text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5">
                        MASTERFX AI ENGINE
                      </span>
                      <p className="text-xs sm:text-[13px] font-extrabold text-[#121110] dark:text-[#f5f2eb] truncate">
                        {activeMasterfxModelObj.name}
                      </p>
                    </div>
                  </div>

                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#e9efe2] dark:bg-[#1a241e] border border-[#c6d5be] dark:border-[#2a3b30] text-[9.5px] font-mono-num font-black uppercase text-[#059669] dark:text-[#34d399] shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#059669] dark:bg-[#34d399]" />
                    GRATIS · TANPA API KEY
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <div className="fintech-subcard rounded-xl p-3">
                    <span className="text-[9.5px] font-mono-num font-bold uppercase text-[#716d66] dark:text-[#a69e91] block">
                      MODEL AKTIF
                    </span>
                    <span className="text-xs font-extrabold text-[#121110] dark:text-[#f5f2eb] block truncate mt-0.5">
                      {activeMasterfxModelObj.name}
                    </span>
                    <span className="text-[10px] font-mono-num text-[#716d66] dark:text-[#a69e91] block truncate">
                      {activeMasterfxModelObj.id}
                    </span>
                  </div>

                  <div className="fintech-subcard rounded-xl p-3">
                    <span className="text-[9.5px] font-mono-num font-bold uppercase text-[#716d66] dark:text-[#a69e91] block">
                      KARAKTERISTIK
                    </span>
                    <span className="text-xs font-extrabold text-[#ea580c] dark:text-[#fb923c] block truncate mt-0.5">
                      {activeMasterfxModelObj.tier}
                    </span>
                    <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] block truncate">
                      {activeMasterfxModelObj.provider}
                    </span>
                  </div>

                  <div className="fintech-subcard rounded-xl p-3 col-span-2 sm:col-span-1">
                    <span className="text-[9.5px] font-mono-num font-bold uppercase text-[#716d66] dark:text-[#a69e91] block">
                      PERMINTAAN SESI
                    </span>
                    <span className="text-xs font-mono-num font-black text-[#121110] dark:text-[#f5f2eb] block truncate mt-0.5">
                      {aiState.masterfxUsage.requests.toLocaleString('id-ID')} req
                    </span>
                    <span className="text-[10px] text-[#059669] dark:text-[#34d399] block truncate">
                      Tanpa potongan token
                    </span>
                  </div>
                </div>
              </section>

              <section id="section_masterfx_models" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#e5ded1] dark:border-[#302b26]">
                  <div>
                    <span className="text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5">
                      MASTERFX AI · MODEL TERVERIFIKASI
                    </span>
                    <h2 className="text-[13.5px] sm:text-sm font-black uppercase tracking-tight text-[#121110] dark:text-[#f5f2eb]">
                      PILIH MODEL AI MASTERFX ({MASTERFX_PREXZY_MODELS.length} model)
                    </h2>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-[#efe9dc] dark:bg-[#221f1b] text-[10px] font-mono-num font-bold text-[#544d42] dark:text-[#a69e91]">
                    MULTI-MODEL · GRATIS
                  </span>
                </div>

                <div className="space-y-2">
                  {MASTERFX_PREXZY_MODELS.map((m) => {
                    const isSelected = activeMasterfxModelObj.id === m.id;
                    const count = aiState.masterfxUsage.byModel[m.id] || 0;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        disabled={isSwitchingEngine}
                        onClick={() => void handleSelectMasterfxModel(m.id)}
                        className={`w-full p-3 rounded-xl border text-left flex items-start justify-between gap-3 transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#f4e7e0]/75 dark:bg-[#2a1d17]/75 border-[#ea580c]/65'
                            : 'fintech-subcard hover:border-[#ea580c]/40'
                        }`}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-xs sm:text-[13px] font-extrabold text-[#121110] dark:text-[#f5f2eb]">
                              {m.name}
                            </span>
                            <span className="text-[9.5px] font-mono-num uppercase px-1.5 py-0.5 rounded bg-[#efe9dc] dark:bg-[#221f1b] text-[#544d42] dark:text-[#a69e91]">
                              {m.tier}
                            </span>
                            <span className="text-[10px] font-mono-num font-semibold text-[#ea580c] dark:text-[#fb923c]">
                              {m.provider}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#544d42] dark:text-[#a69e91] leading-relaxed">
                            {m.description}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0 pt-0.5">
                          {count > 0 && (
                            <span className="text-[10px] font-mono-num text-[#716d66] dark:text-[#a69e91]">
                              {count}×
                            </span>
                          )}
                          {isSelected ? (
                            <CheckCircle2 className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                          ) : (
                            <span className="w-4 h-4 rounded-full border border-[#c8bfae] dark:border-[#413b33]" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <div className="w-9 h-9 rounded-xl bg-[#e9efe2] dark:bg-[#1a241e] border border-[#c6d5be] dark:border-[#2a3b30] flex items-center justify-center shrink-0 mt-0.5">
                    <ShieldCheck className="w-4 h-4 text-[#059669] dark:text-[#34d399]" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-[13px] font-extrabold text-[#121110] dark:text-[#f5f2eb] mb-1">
                      Arsitektur &amp; Keandalan MasterFX AI
                    </h2>
                    <p className="text-xs text-[#544d42] dark:text-[#a69e91] leading-relaxed">
                      Seluruh model AI MasterFX berjalan melalui gateway terpadu MasterFX untuk
                      Mentor Trading, Analisa Kalender Ekonomi, dan Jadwal Live TV—dengan pengalihan
                      otomatis berlatensi rendah apabila jalur model utama sedang padat.
                    </p>
                  </div>
                </div>
              </section>
            </>
          ) : !aiState.hasApiKey ? (
            /* ================= DASHBOARD B1: DEATCODE AI LOGIN (API KEY ONLY) ================= */
            <>
              <section id="section_deatcode_login" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex items-center justify-between gap-3 pb-3.5 mb-3.5 border-b border-[#e5ded1] dark:border-[#302b26]">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#f4e7e0]/80 dark:bg-[#2a1d17] border border-[#f2c9b3]/65 dark:border-[#4b2d1f] flex items-center justify-center shrink-0">
                      <KeyRound className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[9.5px] font-mono-num font-bold tracking-wider uppercase text-[#ea580c] dark:text-[#fb923c] block leading-none mb-1">
                        DEATCODE AI GATEWAY
                      </span>
                      <h2 className="text-[14px] sm:text-[15px] font-black text-[#121110] dark:text-[#f5f2eb] leading-tight">
                        Masukkan API Key DeatCode
                      </h2>
                    </div>
                  </div>
                </div>

                <form onSubmit={handleConnectApiKeySubmit} className="space-y-3.5">
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <label
                        htmlFor="input_deatcode_api_key"
                        className="text-[11px] font-mono-num font-black uppercase tracking-wider text-[#121110] dark:text-[#f5f2eb]"
                      >
                        API KEY GATEWAY DEATCODE
                      </label>
                      <span className="text-[10.5px] font-medium text-[#716d66] dark:text-[#a69e91]">
                        Ambil Key di tab Website DeatCode
                      </span>
                    </div>

                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-[#716d66] dark:text-[#a69e91] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="input_deatcode_api_key"
                        type={showApiKey ? 'text' : 'password'}
                        value={apiKeyInput}
                        onChange={(e) => setApiKeyInput(e.target.value)}
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="Contoh: dc_live_xxxxxxxx..."
                        className="w-full fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] pl-10 pr-10 py-3 rounded-xl text-xs sm:text-sm font-mono-num text-[#121110] dark:text-[#f5f2eb] placeholder-[#a69e91] outline-none select-text"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey((v) => !v)}
                        aria-label={showApiKey ? 'Sembunyikan API Key' : 'Lihat API Key'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb] cursor-pointer"
                      >
                        {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>

                    <p className="text-[11px] text-[#716d66] dark:text-[#a69e91] mt-2 leading-relaxed">
                      Cukup tempel API Key <span className="font-mono-num font-bold">dc_live_...</span>. Sisa saldo token
                      (USD &amp; Rp), katalog model, dan Perhitungan by Tokscale otomatis tampil
                      langsung.
                    </p>
                  </div>

                  <button
                    type="submit"
                    id="btn_connect_ai_engine"
                    disabled={isSubmitting}
                    className={`w-full h-11 rounded-xl font-mono-num font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-[0.99] disabled:opacity-60 ${BTN_PRIMARY_FINTECH}`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{isSubmitting ? 'MEMVERIFIKASI API KEY...' : 'HUBUNGKAN API KEY'}</span>
                  </button>
                </form>
              </section>

              {renderSavedApiKeysSection()}
              {renderSecuritySection()}
            </>
          ) : (
            /* ================= DASHBOARD B2: EXACT DEATCODE DASHBOARD MATCH + TOKSCALE ================= */
            <>
              {/* 1. KONEKSI DEATCODE AI + SISA SALDO TOKEN HERO CARD (Matches Reference Screenshot) */}
              <section id="section_deatcode_connection" className="fintech-card rounded-2xl p-4 sm:p-5 space-y-3.5">
                {/* Connection Header Row */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-[#f4e7e0]/80 dark:bg-[#2a1d17] border border-[#f2c9b3]/65 dark:border-[#4b2d1f] flex items-center justify-center shrink-0">
                      <KeyRound className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c] block leading-none mb-1">
                        KONEKSI DEATCODE AI
                      </span>
                      <p className="text-xs sm:text-sm font-mono-num font-black text-[#121110] dark:text-[#f5f2eb] truncate">
                        {aiState.maskedApiKey || 'dc_l······'}
                      </p>
                    </div>
                  </div>

                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#e9efe2] dark:bg-[#1a241e] border border-[#c6d5be] dark:border-[#2a3b30] text-[10px] font-mono-num font-black uppercase text-[#059669] dark:text-[#34d399] shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#059669] dark:bg-[#34d399]" />
                    TERHUBUNG
                  </span>
                </div>

                {/* Inner SISA SALDO TOKEN Subcard (GET /v1/kredit live) */}
                <div className="fintech-subcard rounded-2xl p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10.5px] font-mono-num font-bold uppercase tracking-wider text-[#544d42] dark:text-[#a69e91] flex items-center gap-1.5">
                      <Coins className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
                      SISA SALDO TOKEN
                    </span>

                    <span
                      className={`px-2.5 py-0.5 rounded-lg text-[10px] font-mono-num font-bold uppercase border ${
                        aiState.lowBalanceWarning || (liveBalanceUsd !== null && liveBalanceUsd <= 0)
                          ? 'bg-[#fef3c7] dark:bg-[#2b2210] border-[#f59e0b]/45 text-[#92400e] dark:text-[#fbbf24]'
                          : 'bg-[#f4e7e0] dark:bg-[#2a1d17] border-[#f2c9b3] dark:border-[#4b2d1f] text-[#ea580c] dark:text-[#fb923c]'
                      }`}
                    >
                      {liveHasPaid ? 'AKTIF · TOP UP' : 'AKTIF · FREE'}
                    </span>
                  </div>

                  {liveBalanceUsd !== null ? (
                    <>
                      <p className="text-[26px] sm:text-[30px] font-mono-num font-black text-[#121110] dark:text-[#f5f2eb] tracking-tight leading-tight">
                        {formatDeatcodeUsdAsTokens(liveBalanceUsd)}
                      </p>
                      <p className="text-xs sm:text-[13px] font-mono-num font-bold flex flex-wrap items-center gap-2">
                        <span className="text-[#059669] dark:text-[#34d399]">
                          {formatIdrCurrency(liveBalanceIdr ?? liveBalanceUsd * aiState.rateRp)}
                        </span>
                        <span className="text-[#716d66] dark:text-[#a69e91]">·</span>
                        <span className="text-[#544d42] dark:text-[#d6cfc4]">
                          {formatUsdId(liveBalanceUsd)}
                        </span>
                      </p>
                    </>
                  ) : (
                    <div className="py-1 space-y-1">
                      <p className="text-lg font-mono-num font-black text-[#716d66] dark:text-[#a69e91]">
                        {isRefreshingDashboard ? 'Memuat sisa token...' : 'Saldo belum dimuat'}
                      </p>
                      <p className="text-[11px] text-[#716d66] dark:text-[#a69e91]">
                        Tekan Segarkan untuk mengambil sisa saldo live dari /v1/kredit.
                      </p>
                    </div>
                  )}
                </div>

                {/* Low-Balance Warning */}
                {(aiState.lowBalanceWarning || (liveBalanceUsd !== null && liveBalanceUsd <= 0)) && (
                  <div className="rounded-xl p-2.5 bg-[#fef3c7] dark:bg-[#2b2210] border border-[#f59e0b]/40 text-[#92400e] dark:text-[#fbbf24] text-[11px] flex items-center justify-between gap-2">
                    <span>
                      Sisa saldo token DeatCode menipis atau habis. Top up melalui tab Website
                      DeatCode agar layanan tetap aktif.
                    </span>
                  </div>
                )}

                {/* Exact 3 Action Buttons Row: Segarkan | Uji Koneksi | Pengaturan */}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    id="btn_refresh_ai_dashboard"
                    onClick={() => void handleRefreshDashboard()}
                    disabled={isRefreshingDashboard}
                    className="h-10 px-2.5 rounded-xl fintech-pill-inactive text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${isRefreshingDashboard ? 'animate-spin' : ''}`} />
                    <span className="truncate">Segarkan</span>
                  </button>

                  <button
                    type="button"
                    id="btn_test_ai_connection"
                    onClick={() => void handleTestConnection()}
                    disabled={isTestingConnection}
                    className="h-10 px-2.5 rounded-xl fintech-pill-inactive text-[#059669] dark:text-[#34d399] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 transition-colors"
                  >
                    <Wifi className={`w-3.5 h-3.5 shrink-0 ${isTestingConnection ? 'animate-pulse' : ''}`} />
                    <span className="truncate">
                      {isTestingConnection
                        ? 'Menguji...'
                        : lastLatencyMs
                        ? `OK (${lastLatencyMs}ms)`
                        : 'Uji Koneksi'}
                    </span>
                  </button>

                  <button
                    type="button"
                    id="btn_toggle_connection_settings"
                    onClick={() => setShowConnectionSettingsDrawer((v) => !v)}
                    className={`h-10 px-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-all ${BTN_PRIMARY_FINTECH}`}
                  >
                    <Settings className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Pengaturan</span>
                  </button>
                </div>

                {/* Collapsible Connection Settings Drawer: Ganti API Key, Top Up, Putuskan */}
                {showConnectionSettingsDrawer && (
                  <div className="pt-3 border-t border-[#e5ded1] dark:border-[#302b26] space-y-2.5">
                    <form onSubmit={handleConnectApiKeySubmit} className="flex flex-col sm:flex-row gap-2">
                      <div className="relative flex-1">
                        <input
                          type={showApiKey ? 'text' : 'password'}
                          value={apiKeyInput}
                          onChange={(e) => setApiKeyInput(e.target.value)}
                          placeholder="Tempel API Key baru: dc_live_xxxxxxxx..."
                          className="w-full fintech-input pl-3 pr-9 py-2 rounded-xl text-xs font-mono-num text-[#121110] dark:text-[#f5f2eb] placeholder-[#a69e91] outline-none select-text"
                        />
                        <button
                          type="button"
                          onClick={() => setShowApiKey((v) => !v)}
                          aria-label={showApiKey ? 'Sembunyikan API Key' : 'Lihat API Key'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#716d66] dark:text-[#a69e91] cursor-pointer"
                        >
                          {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className={`h-9 px-4 rounded-xl font-mono-num font-bold text-[11px] uppercase cursor-pointer shrink-0 ${BTN_PRIMARY_FINTECH}`}
                      >
                        {isSubmitting ? 'MENYIMPAN...' : 'GANTI API KEY'}
                      </button>
                    </form>

                    <button
                      type="button"
                      id="btn_disconnect_ai_engine"
                      onClick={() => void handleDisconnect()}
                      className="w-full h-9 px-3 rounded-xl bg-[#f4e7e0] dark:bg-[#261b18] border border-[#dfc3b8] dark:border-[#3e2924] text-[#dc2626] dark:text-[#f87171] text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <Power className="w-3.5 h-3.5" />
                      <span>Putuskan Koneksi DeatCode</span>
                    </button>
                  </div>
                )}
              </section>

              {/* 2. PEMAKAIAN TOKEN Card (Full-width clean card matching screenshot) */}
              <section id="section_token_usage" className="fintech-card rounded-2xl p-4 sm:p-5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-mono-num font-bold uppercase tracking-wider text-[#544d42] dark:text-[#a69e91] flex items-center gap-1.5">
                    <BarChart3 className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
                    PEMAKAIAN TOKEN
                  </span>
                  <span className="text-xs font-mono-num font-bold text-[#544d42] dark:text-[#a69e91]">
                    {requestCount.toLocaleString('id-ID')} req
                  </span>
                </div>

                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <span className="text-2xl sm:text-[26px] font-mono-num font-black text-[#121110] dark:text-[#f5f2eb] tracking-tight leading-none">
                    {processedTokensCount.toLocaleString('id-ID')}
                  </span>
                  <span className="text-xs sm:text-[13px] font-mono-num text-[#544d42] dark:text-[#a69e91]">
                    teks token
                  </span>
                </div>

                <p className="text-[11.5px] font-mono-num text-[#544d42] dark:text-[#a69e91]">
                  Est. kuota:{' '}
                  <strong className="text-[#121110] dark:text-[#f5f2eb]">
                    ~{formatDeatcodeUsdAsTokens(tokscaleTotalUsd)}
                  </strong>{' '}
                  · In {promptTokCount.toLocaleString('id-ID')} · Out{' '}
                  {completionTokCount.toLocaleString('id-ID')}
                </p>
              </section>

              {/* 3. MODEL & TARIF AKTIF Card (Matches screenshot) */}
              <section id="section_active_model_tariff" className="fintech-card rounded-2xl p-4 sm:p-5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-mono-num font-bold uppercase tracking-wider text-[#544d42] dark:text-[#a69e91] flex items-center gap-1.5">
                    <Cpu className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
                    MODEL &amp; TARIF AKTIF
                  </span>
                  <span className="text-xs font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c]">
                    Temp 0.45
                  </span>
                </div>

                <p className="text-lg sm:text-xl font-mono-num font-black text-[#121110] dark:text-[#f5f2eb] truncate">
                  {activeDeatcodeModelObj?.id || aiState.selectedModel}
                </p>

                <p className="text-xs font-mono-num flex flex-wrap items-center gap-1.5">
                  <span className="font-bold text-[#ea580c] dark:text-[#fb923c]">
                    {activeDeatcodeModelObj?.free
                      ? 'GRATIS / FREE'
                      : `~${formatDeatcodeUsdAsTokens(activeDeatcodeEstUsdPerReq)} / req`}
                  </span>
                  <span className="text-[#716d66] dark:text-[#a69e91]">·</span>
                  <span className="text-[#544d42] dark:text-[#a69e91]">
                    Maks out {(activeDeatcodeModelObj?.max_output || 16000).toLocaleString('id-ID')}
                  </span>
                </p>
              </section>

              {/* 4. PILIH MODEL AI DEATCODE Card (Matches screenshot) */}
              <section className="fintech-card rounded-2xl p-4 sm:p-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-mono-num font-black uppercase tracking-wider text-[#121110] dark:text-[#f5f2eb] flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
                    PILIH MODEL AI DEATCODE ({aiState.models.length} model · live)
                  </span>
                  <button
                    type="button"
                    id="btn_toggle_model_picker"
                    onClick={() => setShowDeatcodeModelPicker((v) => !v)}
                    aria-label={showDeatcodeModelPicker ? 'Tutup daftar model' : 'Buka daftar model'}
                    className="h-7 px-2 rounded-lg fintech-pill-inactive text-[10px] font-mono-num font-bold flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <span>{showDeatcodeModelPicker ? 'Tutup' : 'Pilih'}</span>
                    {showDeatcodeModelPicker ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSyncCatalog()}
                    disabled={isSyncingCatalog}
                    className="text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] hover:underline flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCatalog ? 'animate-spin' : ''}`} />
                    <span>Sinkron Katalog</span>
                  </button>

                  <span className="text-[11px] font-medium text-[#716d66] dark:text-[#a69e91]">
                    Katalog resmi gateway
                  </span>
                </div>

                {!showDeatcodeModelPicker ? (
                  <button
                    type="button"
                    onClick={() => setShowDeatcodeModelPicker(true)}
                    className="w-full fintech-subcard hover:border-[#ea580c]/55 rounded-xl p-3 flex items-center justify-between gap-2 text-left cursor-pointer transition-colors"
                  >
                    <span className="text-xs sm:text-[13px] font-mono-num font-black text-[#121110] dark:text-[#f5f2eb] truncate">
                      {activeDeatcodeModelObj?.id || aiState.selectedModel}
                    </span>
                    <span className="text-[11px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] shrink-0">
                      {activeDeatcodeModelObj?.free
                        ? 'FREE'
                        : `~${formatDeatcodeUsdAsTokens(activeDeatcodeEstUsdPerReq)} / req`}
                    </span>
                  </button>
                ) : (
                  <div className="pt-1">
                    <div className="relative mb-2">
                      <Search className="w-3.5 h-3.5 text-[#716d66] dark:text-[#a69e91] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={modelSearch}
                        onChange={(e) => setModelSearch(e.target.value)}
                        placeholder="Cari model AI (Gemini, Claude, GPT, DeepSeek, Grok)..."
                        className="w-full fintech-input pl-8 pr-3 py-2 rounded-xl text-xs text-[#121110] dark:text-[#f5f2eb] placeholder-[#a69e91] outline-none select-text"
                      />
                    </div>

                    {vendors.length > 1 && (
                      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-2">
                        {vendors.map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => setSelectedVendorFilter(v)}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-mono-num font-bold whitespace-nowrap border cursor-pointer transition-colors ${
                              selectedVendorFilter === v
                                ? 'bg-[#ea580c] border-[#ea580c] text-[#faf7ef]'
                                : 'fintech-pill-inactive text-[#544d42] dark:text-[#a69e91]'
                            }`}
                          >
                            {v === 'ALL' ? `Semua (${aiState.models.length})` : v}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="max-h-60 overflow-y-auto space-y-1.5 pr-0.5">
                      {filteredDeatcodeModels.map((m) => {
                        const isSelected = m.id === aiState.selectedModel;
                        const estUsd = estimateModelUsdPerRequest(m);
                        return (
                          <button
                            key={m.id}
                            type="button"
                            disabled={isSwitchingEngine}
                            onClick={() => void handleSelectDeatcodeModel(m.id)}
                            className={`w-full p-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#f4e7e0]/70 dark:bg-[#2a1d17]/70 border-[#ea580c]/60'
                                : 'fintech-subcard hover:border-[#ea580c]/40'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-xs font-mono-num font-black text-[#121110] dark:text-[#f5f2eb] truncate">
                                  {m.id}
                                </span>
                                <span className="text-[9.5px] font-mono-num uppercase px-1.5 py-0.5 rounded bg-[#efe9dc] dark:bg-[#221f1b] text-[#544d42] dark:text-[#a69e91]">
                                  {m.vendor}
                                </span>
                              </div>
                              <p className="text-[10px] text-[#716d66] dark:text-[#a69e91] truncate">
                                {m.name} · Tier {m.tier}
                              </p>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="text-[10px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c]">
                                {m.free ? 'FREE' : `~${formatDeatcodeUsdAsTokens(estUsd)} / req`}
                              </span>
                              {isSelected && (
                                <Check className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>

              {/* 5. PERHITUNGAN BY TOKSCALE (PERSISTENT & SINKRON) */}
              <section id="section_tokscale" className="fintech-card rounded-2xl p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-3 border-b border-[#e5ded1] dark:border-[#302b26]">
                  <div className="flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                    <div>
                      <span className="text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c] block leading-none mb-0.5">
                        RINCIAN PEMAKAIAN MODEL
                      </span>
                      <h2 className="text-[13.5px] sm:text-sm font-black uppercase tracking-tight text-[#121110] dark:text-[#f5f2eb]">
                        PERHITUNGAN BY TOKSCALE
                      </h2>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-[#e9efe2] dark:bg-[#1a241e] border border-[#c6d5be] dark:border-[#2a3b30] text-[10px] font-mono-num font-bold text-[#059669] dark:text-[#34d399]">
                    Tokscale · Sinkron
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2.5 mb-3.5">
                  <div className="flex flex-wrap items-end gap-2">
                    <div>
                      <label
                        htmlFor="tokscale_since"
                        className="block text-[9.5px] font-mono-num font-bold uppercase text-[#716d66] dark:text-[#a69e91] mb-1"
                      >
                        Dari
                      </label>
                      <input
                        id="tokscale_since"
                        type="date"
                        value={tokscaleSince}
                        onChange={(e) => {
                          setTokscaleSince(e.target.value);
                          setActivePresetDays(null);
                        }}
                        className="h-8 px-2.5 rounded-lg fintech-input text-[11px] font-mono-num text-[#121110] dark:text-[#f5f2eb] outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="tokscale_until"
                        className="block text-[9.5px] font-mono-num font-bold uppercase text-[#716d66] dark:text-[#a69e91] mb-1"
                      >
                        Sampai
                      </label>
                      <input
                        id="tokscale_until"
                        type="date"
                        value={tokscaleUntil}
                        onChange={(e) => {
                          setTokscaleUntil(e.target.value);
                          setActivePresetDays(null);
                        }}
                        className="h-8 px-2.5 rounded-lg fintech-input text-[11px] font-mono-num text-[#121110] dark:text-[#f5f2eb] outline-none"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {[7, 30, 90].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => applyTokscalePreset(d)}
                        className={`h-7 px-2.5 rounded-lg text-[10px] font-mono-num font-bold border cursor-pointer transition-colors ${
                          activePresetDays === d
                            ? 'bg-[#ea580c] border-[#ea580c] text-[#faf7ef]'
                            : 'fintech-pill-inactive text-[#544d42] dark:text-[#a69e91]'
                        }`}
                      >
                        {d} hari
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-[#e5ded1] dark:border-[#302b26]">
                  <table className="w-full min-w-[540px] text-left border-collapse">
                    <thead>
                      <tr className="bg-[#efe9dc]/80 dark:bg-[#1b1916] border-b border-[#e5ded1] dark:border-[#302b26] text-[9.5px] font-mono-num font-black uppercase tracking-wider text-[#716d66] dark:text-[#a69e91]">
                        <th className="py-2.5 px-3">Model</th>
                        <th className="py-2.5 px-2.5">Resolved</th>
                        <th className="py-2.5 px-2.5 text-right">Input</th>
                        <th className="py-2.5 px-2.5 text-right">Output</th>
                        <th className="py-2.5 px-2.5 text-right">Total</th>
                        <th className="py-2.5 px-3 text-right">Estimasi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e5ded1]/70 dark:divide-[#302b26]/70 text-[11px]">
                      {tokscaleReport.rows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={6}
                            className="py-6 px-3 text-center text-xs text-[#716d66] dark:text-[#a69e91]"
                          >
                            Belum ada pemakaian DeatCode pada rentang {tokscaleSince} s/d{' '}
                            {tokscaleUntil}. Setiap pertanyaan AI DeatCode otomatis tercatat dan
                            tersimpan permanen di sini.
                          </td>
                        </tr>
                      ) : (
                        tokscaleReport.rows.map((row) => (
                          <tr
                            key={`${row.model}-${row.resolved || ''}`}
                            className="hover:bg-[#f6f2e9]/70 dark:hover:bg-[#1a1815] transition-colors"
                          >
                            <td className="py-2.5 px-3">
                              <span className="font-extrabold text-[#121110] dark:text-[#f5f2eb] block">
                                {formatDeatcodeModelName(row.model) || row.model}
                              </span>
                              <span className="text-[9.5px] font-mono-num text-[#716d66] dark:text-[#a69e91]">
                                {row.model} · {row.requests.toLocaleString('id-ID')}×
                              </span>
                            </td>
                            <td className="py-2.5 px-2.5 font-mono-num text-[10px] text-[#544d42] dark:text-[#a69e91]">
                              {row.resolved || row.model}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono-num text-[#121110] dark:text-[#f5f2eb]">
                              {row.promptTokens.toLocaleString('id-ID')}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono-num text-[#121110] dark:text-[#f5f2eb]">
                              {row.completionTokens.toLocaleString('id-ID')}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb]">
                              {row.totalTokens.toLocaleString('id-ID')}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono-num font-black text-[#ea580c] dark:text-[#fb923c] whitespace-nowrap">
                              {formatDeatcodeUsdAsTokens(row.costUsd)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {tokscaleReport.rows.length > 0 && (
                      <tfoot>
                        <tr className="bg-[#efe9dc]/60 dark:bg-[#1b1916] border-t border-[#ded6c5] dark:border-[#302b26] text-[11px] font-mono-num font-black text-[#121110] dark:text-[#f5f2eb]">
                          <td className="py-2.5 px-3" colSpan={2}>
                            Total ({tokscaleReport.rows.length} model ·{' '}
                            {tokscaleReport.totals.requests.toLocaleString('id-ID')}×)
                          </td>
                          <td className="py-2.5 px-2.5 text-right">
                            {tokscaleReport.totals.promptTokens.toLocaleString('id-ID')}
                          </td>
                          <td className="py-2.5 px-2.5 text-right">
                            {tokscaleReport.totals.completionTokens.toLocaleString('id-ID')}
                          </td>
                          <td className="py-2.5 px-2.5 text-right">
                            {tokscaleReport.totals.totalTokens.toLocaleString('id-ID')}
                          </td>
                          <td className="py-2.5 px-3 text-right text-[#ea580c] dark:text-[#fb923c] whitespace-nowrap">
                            {formatDeatcodeUsdAsTokens(tokscaleReport.totals.costUsd)}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>

                <p className="text-[10px] text-[#716d66] dark:text-[#a69e91] mt-2 leading-relaxed">
                  Perhitungan by Tokscale disinkronkan dengan tarif live{' '}
                  <span className="font-mono-num">/api/models</span> DeatCode untuk rentang{' '}
                  <span className="font-mono-num">
                    {tokscaleSince} → {tokscaleUntil}
                  </span>{' '}
                  (Total estimasi: ${tokscaleTotalUsd.toFixed(4)} USD).
                </p>
              </section>

              {/* 6. API GATEWAY */}
              <section className="fintech-card rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#e5ded1] dark:border-[#302b26]">
                  <div className="flex items-center gap-2">
                    <Server className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                    <h2 className="text-[12px] font-mono-num font-black uppercase tracking-wider text-[#121110] dark:text-[#f5f2eb]">
                      API GATEWAY DEATCODE
                    </h2>
                  </div>
                  <span className="text-[10px] font-mono-num text-[#716d66] dark:text-[#a69e91]">
                    OpenAI-compatible
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="fintech-subcard rounded-xl p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[9px] font-mono-num font-bold uppercase tracking-wider text-[#716d66] dark:text-[#a69e91] block">
                        GATEWAY BASE URL
                      </span>
                      <p className="text-[11px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] truncate">
                        {gatewayBaseUrl}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyText('gw-base', gatewayBaseUrl)}
                      className="h-7 px-2.5 rounded-lg fintech-pill-inactive text-[10px] font-mono-num font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {copiedKey === 'gw-base' ? (
                        <>
                          <Check className="w-3 h-3 text-[#059669]" />
                          <span>Tersalin</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="fintech-subcard rounded-xl p-3 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[9px] font-mono-num font-bold uppercase tracking-wider text-[#716d66] dark:text-[#a69e91] block">
                        OPENAI-COMPATIBLE ENDPOINT
                      </span>
                      <p className="text-[11px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] truncate">
                        {gatewayUrl}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopyText('gw-v1', gatewayUrl)}
                      className="h-7 px-2.5 rounded-lg fintech-pill-inactive text-[10px] font-mono-num font-bold flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {copiedKey === 'gw-v1' ? (
                        <>
                          <Check className="w-3 h-3 text-[#059669]" />
                          <span>Tersalin</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </section>

              {renderSavedApiKeysSection()}
              {renderSecuritySection()}
            </>
          )}
        </div>
      </div>
    </motion.div>
  );
};
