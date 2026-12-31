import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BarChart2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Layers,
  Loader2,
  Play,
  RotateCcw,
  Settings,
  SkipForward,
  Square,
  Trash2,
} from 'lucide-react';
import { SymbolInfo, TradingSessionKey } from '../types';
import {
  AUTO_MAPPING_PRESETS,
  AutoMappingConfig,
  AutoMappingProviderChoice,
  AutoMappingRuntimeState,
  aiAutoMappingService,
  formatSessionLabel,
  formatSessionShortLabel,
} from '../services/aiAutoMappingService';
import {
  aiConfigService,
  AiConfigState,
  DEATCODE_DEFAULT_MODEL,
  XEMARUX_DEFAULT_MODEL,
} from '../services/aiConfigService';
import { TRADING_SESSION_META } from '../services/institutionalRobotGuard';
import { PairIcon } from './PairIcon';
import { formatPrice } from '../utils/formatters';

export interface MappingViewProps {
  isActive: boolean;
  currentSymbol: SymbolInfo;
  livePrice: number | null;
  granularity: number;
  existingAiDrawingCount: number;
  onRunNow: () => void;
  onCancelRun: () => void;
  onClearAiMappings: () => void;
  onNavigateToChart: () => void;
  onOpenAiSettings: () => void;
  onOpenPairPicker: () => void;
}

type MappingSubTab = 'overview' | 'history';

const INTERVAL_PRESETS = [5, 10, 15, 30, 60, 120];

const TIMEFRAME_OPTIONS: ReadonlyArray<{ label: string; value: number | null }> = [
  { label: 'Ikuti Chart', value: null },
  { label: 'M1', value: 60 },
  { label: 'M5', value: 300 },
  { label: 'M15', value: 900 },
  { label: 'M30', value: 1800 },
  { label: 'H1', value: 3600 },
  { label: 'H4', value: 14400 },
  { label: 'D1', value: 86400 },
];

const SESSION_DESCRIPTIONS: Record<TradingSessionKey, string> = {
  asia: 'Rentang & likuiditas awal Asia',
  london: 'Breakout sesi Eropa & volatilitas naik',
  new_york: 'Overlap London–NY & volatilitas puncak',
};

function formatShortTf(granularity: number): string {
  if (granularity >= 604800) return '1W';
  if (granularity >= 86400) return '1D';
  if (granularity >= 3600) return `${Math.round(granularity / 3600)}H`;
  if (granularity >= 60) return `M${Math.round(granularity / 60)}`;
  return `${granularity}s`;
}

function formatCountdown(nextRunAt: number | null, nowMs: number): string {
  if (!nextRunAt) return '--:--';
  const diffSec = Math.max(0, Math.floor((nextRunAt - nowMs) / 1000));
  if (diffSec >= 3600) {
    const h = Math.floor(diffSec / 3600);
    const m = Math.floor((diffSec % 3600) / 60);
    return `${h}j ${String(m).padStart(2, '0')}m`;
  }
  const m = Math.floor(diffSec / 60);
  const s = diffSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatTimestampWib(ts: number | null): string {
  if (!ts) return 'Belum pernah';
  try {
    return (
      new Date(ts).toLocaleTimeString('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
      }) + ' WIB'
    );
  } catch {
    return '-';
  }
}

const SwitchToggle: React.FC<{
  checked: boolean;
  onChange: () => void;
  ariaLabel?: string;
}> = ({ checked, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    onClick={onChange}
    className={`relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-full transition-colors cursor-pointer ${
      checked ? 'bg-[#ea580c]' : 'bg-[#cbd5e1] dark:bg-[#334155]'
    }`}
  >
    <span
      className={`inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform ${
        checked ? 'translate-x-[20px]' : 'translate-x-[2px]'
      }`}
    />
  </button>
);

export const MappingView: React.FC<MappingViewProps> = ({
  isActive,
  currentSymbol,
  livePrice,
  granularity,
  existingAiDrawingCount,
  onRunNow,
  onCancelRun,
  onClearAiMappings,
  onNavigateToChart,
  onOpenAiSettings,
  onOpenPairPicker,
}) => {
  const [subTab, setSubTab] = useState<MappingSubTab>('overview');
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [config, setConfig] = useState<AutoMappingConfig>(() => aiAutoMappingService.getConfig());
  const [runtime, setRuntime] = useState<AutoMappingRuntimeState>(() =>
    aiAutoMappingService.getState()
  );
  const [aiState, setAiState] = useState<AiConfigState>(() => aiConfigService.getState());
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [expandedSessionNotes, setExpandedSessionNotes] = useState<Record<TradingSessionKey, boolean>>({
    asia: false,
    london: false,
    new_york: false,
  });

  useEffect(() => {
    const unsubMap = aiAutoMappingService.subscribe(() => {
      setConfig({ ...aiAutoMappingService.getConfig() });
      setRuntime({ ...aiAutoMappingService.getState() });
    });
    const unsubAi = aiConfigService.subscribe(() => {
      setAiState({ ...aiConfigService.getState() });
    });
    return () => {
      unsubMap();
      unsubAi();
    };
  }, []);

  useEffect(() => {
    if (!isActive && !isSettingsOpen) return;
    if (aiState.deatcodeModels.length === 0) void aiConfigService.fetchDeatcodeModels(false);
    if (aiState.xemaruxModels.length === 0) void aiConfigService.fetchXemaruxModels(false);
  }, [isActive, isSettingsOpen, aiState.deatcodeModels.length, aiState.xemaruxModels.length]);

  useEffect(() => {
    if (!isActive) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isActive]);

  const effectiveProvider = useMemo(() => {
    if (config.provider === 'deatcode') return 'deatcode';
    if (config.provider === 'xemarux') return 'xemarux';
    return aiState.provider === 'xemarux' ? 'xemarux' : 'deatcode';
  }, [config.provider, aiState.provider]);

  const isSelectedProviderConnected =
    effectiveProvider === 'deatcode' ? aiState.deatcodeConnected : aiState.xemaruxConnected;
  const hasAnyAiConnected = Boolean(aiState.deatcodeConnected || aiState.xemaruxConnected);

  const availableModels = useMemo(() => {
    if (effectiveProvider === 'deatcode') {
      const list = aiState.deatcodeModels || [];
      if (list.length > 0) return list.map((m) => ({ id: m.id, name: m.name || m.id, tier: m.tier }));
      return [
        {
          id: aiState.deatcodeModel || DEATCODE_DEFAULT_MODEL,
          name: aiState.deatcodeModel || DEATCODE_DEFAULT_MODEL,
          tier: '',
        },
      ];
    }
    const list = aiState.xemaruxModels || [];
    if (list.length > 0) return list.map((m) => ({ id: m.id, name: m.name || m.id, tier: m.tier }));
    return [
      {
        id: aiState.xemaruxModel || XEMARUX_DEFAULT_MODEL,
        name: aiState.xemaruxModel || XEMARUX_DEFAULT_MODEL,
        tier: '',
      },
    ];
  }, [
    effectiveProvider,
    aiState.deatcodeModels,
    aiState.deatcodeModel,
    aiState.xemaruxModels,
    aiState.xemaruxModel,
  ]);

  const activeModelDisplay = useMemo(() => {
    if (config.model) {
      return availableModels.find((m) => m.id === config.model)?.name || config.model;
    }
    const fallbackId =
      effectiveProvider === 'deatcode'
        ? aiState.deatcodeModel || DEATCODE_DEFAULT_MODEL
        : aiState.xemaruxModel || XEMARUX_DEFAULT_MODEL;
    return availableModels.find((m) => m.id === fallbackId)?.name || fallbackId;
  }, [config.model, availableModels, effectiveProvider, aiState.deatcodeModel, aiState.xemaruxModel]);

  const activePresetLabel = useMemo(() => {
    const match = AUTO_MAPPING_PRESETS.find(
      (p) => p.prompt.trim() === config.commandPrompt.trim()
    );
    return match ? match.label : 'Perintah Kustom';
  }, [config.commandPrompt]);

  const activeSessionBadgeText =
    runtime.activeSessions.length > 0
      ? runtime.activeSessions.map((k) => formatSessionShortLabel(k)).join(' + ')
      : 'Off';

  const targetTfLabel = config.targetGranularity
    ? formatShortTf(config.targetGranularity)
    : formatShortTf(granularity);

  const handleToggleAuto = () => {
    aiAutoMappingService.updateConfig({ enabled: !config.enabled });
  };

  const handleProviderChange = (provider: AutoMappingProviderChoice) => {
    aiAutoMappingService.updateConfig({ provider, model: '' });
  };

  const providerLabel = effectiveProvider === 'deatcode' ? 'Deatcode' : 'XemaruX';

  return (
    <div className="relative w-full h-full flex flex-col bg-[#f5f6f8] dark:bg-[#0d1017] text-[#131722] dark:text-[#e5e5e5] overflow-hidden">
      {/* Crisp Minimal Header */}
      <header className="shrink-0 bg-white dark:bg-[#131722] border-b border-[#e5e7eb] dark:border-[#222736]">
        <div className="max-w-3xl mx-auto px-3.5 sm:px-4 pt-3 pb-2.5 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#ea580c]/10 text-[#ea580c] dark:text-[#fb923c] flex items-center justify-center shrink-0">
              <Layers className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h1 className="text-[15px] font-bold tracking-tight leading-none truncate">
                  AI Mapping
                </h1>
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-[2px] rounded-full text-[9px] font-bold uppercase tracking-wider shrink-0 ${
                    runtime.activeSessions.length > 0
                      ? 'bg-[#089981]/12 text-[#089981] dark:text-[#34d399]'
                      : 'bg-[#94a3b8]/15 text-[#64748b] dark:text-[#94a3b8]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      runtime.activeSessions.length > 0 ? 'bg-[#089981]' : 'bg-[#94a3b8]'
                    }`}
                  />
                  {activeSessionBadgeText}
                </span>
              </div>

              <button
                type="button"
                onClick={onOpenPairPicker}
                className="mt-1 flex items-center gap-1.5 text-[11px] text-[#64748b] dark:text-[#94a3b8] hover:text-[#ea580c] transition-colors cursor-pointer min-w-0"
              >
                <span className="inline-flex items-center justify-center w-4 h-4 shrink-0">
                  <PairIcon symbol={currentSymbol} customSize={15} variant="single" />
                </span>
                <span className="font-bold text-[#131722] dark:text-[#e5e5e5] leading-none">
                  {currentSymbol.code}
                </span>
                <span className="opacity-40 leading-none">•</span>
                <span className="font-mono-num font-semibold leading-none">{targetTfLabel}</span>
                {livePrice !== null && (
                  <>
                    <span className="opacity-40 leading-none">•</span>
                    <span className="font-mono-num leading-none truncate">
                      {formatPrice(livePrice, currentSymbol.decimals)}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsSettingsOpen(true)}
              title="Pengaturan Auto-Mapping"
              aria-label="Pengaturan Auto-Mapping"
              className="w-8 h-8 rounded-full border border-[#e5e7eb] dark:border-[#2a2e39] bg-white dark:bg-[#1a1f2e] flex items-center justify-center text-[#475569] dark:text-[#cbd5e1] hover:text-[#ea580c] hover:border-[#ea580c]/40 cursor-pointer transition-colors"
            >
              <Settings className="w-4 h-4" />
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={config.enabled}
              onClick={handleToggleAuto}
              className={`h-8 px-2.5 rounded-full text-[10px] font-bold tracking-wide flex items-center gap-1.5 cursor-pointer transition-colors border shrink-0 ${
                config.enabled
                  ? 'bg-[#ea580c] text-white border-[#ea580c]'
                  : 'bg-white dark:bg-[#1a1f2e] text-[#64748b] dark:text-[#94a3b8] border-[#e5e7eb] dark:border-[#2a2e39]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  config.enabled ? 'bg-white animate-pulse' : 'bg-[#94a3b8]'
                }`}
              />
              <span>{config.enabled ? 'AUTO ON' : 'AUTO OFF'}</span>
            </button>
          </div>
        </div>

        {/* Clean Flat 3-Column Metrics Strip */}
        <div className="border-t border-[#eef0f3] dark:border-[#1e2433]">
          <div className="max-w-3xl mx-auto grid grid-cols-3 divide-x divide-[#eef0f3] dark:divide-[#1e2433]">
            <div className="px-3 py-2">
              <div className="text-[9.5px] font-medium text-[#64748b] dark:text-[#94a3b8]">
                Jam WIB
              </div>
              <div className="mt-0.5 text-[14px] font-mono-num font-bold leading-tight">
                {runtime.currentWibTime}
              </div>
              <div className="text-[9.5px] text-[#64748b] dark:text-[#94a3b8] truncate">
                {runtime.effectiveIntervalMinutes
                  ? `Tiap ${runtime.effectiveIntervalMinutes} mnt`
                  : 'Sesi nonaktif'}
              </div>
            </div>

            <div className="px-3 py-2">
              <div className="text-[9.5px] font-medium text-[#64748b] dark:text-[#94a3b8]">
                Berikutnya
              </div>
              <div className="mt-0.5 text-[14px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] leading-tight">
                {runtime.isRunning
                  ? 'Proses'
                  : config.enabled && runtime.nextRunAt
                    ? formatCountdown(runtime.nextRunAt, nowMs)
                    : '--:--'}
              </div>
              <div className="text-[9.5px] text-[#64748b] dark:text-[#94a3b8] truncate">
                {formatTimestampWib(runtime.lastRunAt)}
              </div>
            </div>

            <div className="px-3 py-2">
              <div className="text-[9.5px] font-medium text-[#64748b] dark:text-[#94a3b8]">
                Hari Ini
              </div>
              <div className="mt-0.5 text-[14px] font-mono-num font-bold leading-tight">
                {runtime.runsToday}
                <span className="text-[11px] font-medium text-[#94a3b8]">
                  /{config.maxRunsPerDay === 0 ? '∞' : config.maxRunsPerDay}
                </span>
              </div>
              <div className="text-[9.5px] text-[#64748b] dark:text-[#94a3b8] truncate">
                {existingAiDrawingCount} objek live
              </div>
            </div>
          </div>
        </div>

        {/* Clean Underline Tab Bar */}
        <div className="border-t border-[#eef0f3] dark:border-[#1e2433] bg-white dark:bg-[#131722]">
          <div className="max-w-3xl mx-auto grid grid-cols-2">
            {(
              [
                { id: 'overview', label: 'Ringkasan Mapping' },
                {
                  id: 'history',
                  label: `Riwayat${runtime.history.length > 0 ? ` (${runtime.history.length})` : ''}`,
                },
              ] as const
            ).map((tab) => {
              const active = subTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubTab(tab.id)}
                  className={`relative py-2.5 text-[12px] font-bold transition-colors cursor-pointer ${
                    active
                      ? 'text-[#ea580c] dark:text-[#fb923c]'
                      : 'text-[#64748b] dark:text-[#94a3b8] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                  }`}
                >
                  {tab.label}
                  {active && (
                    <span className="absolute bottom-0 left-6 right-6 h-[2px] rounded-full bg-[#ea580c]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      {/* Scrollable Full-List Content */}
      <div className="flex-1 overflow-y-auto overscroll-contain pb-[88px]">
        <div className="max-w-3xl mx-auto">
          {/* Primary Action Bar */}
          <div className="px-3.5 sm:px-4 py-3 flex items-center gap-2">
            {runtime.isRunning ? (
              <button
                type="button"
                onClick={onCancelRun}
                className="flex-1 h-10 rounded-xl bg-[#f23645] text-white text-[12.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.99]"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Hentikan Mapping</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onRunNow}
                disabled={!hasAnyAiConnected}
                className="flex-1 h-10 rounded-xl bg-[#ea580c] hover:bg-[#dc4e09] text-white text-[12.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Mapping Sekarang</span>
              </button>
            )}

            <button
              type="button"
              onClick={onNavigateToChart}
              className="h-10 px-3.5 rounded-xl border border-[#e2e8f0] dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-[12px] font-bold flex items-center gap-1.5 cursor-pointer hover:border-[#ea580c]/50 transition-colors"
            >
              <BarChart2 className="w-3.5 h-3.5 text-[#ea580c]" />
              <span>Chart</span>
            </button>

            <button
              type="button"
              onClick={onClearAiMappings}
              disabled={existingAiDrawingCount === 0}
              title="Hapus semua mapping AI dari chart"
              aria-label="Hapus semua mapping AI dari chart"
              className="h-10 w-10 rounded-xl border border-[#e2e8f0] dark:border-[#2a2e39] bg-white dark:bg-[#131722] flex items-center justify-center text-[#64748b] dark:text-[#94a3b8] hover:text-[#f23645] hover:border-[#f23645]/40 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          {/* Connection Warning Strip (flat edge-to-edge) */}
          {!hasAnyAiConnected && (
            <div className="mb-3 px-3.5 sm:px-4 py-2.5 bg-[#fff7ed] dark:bg-[#2a1a10] border-y border-[#fed7aa] dark:border-[#7c2d12]/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-[#ea580c] shrink-0" />
                <span className="text-[11.5px] font-medium text-[#9a3412] dark:text-[#fdba74] leading-snug">
                  Hubungkan Deatcode atau XemaruX agar auto-mapping dapat berjalan.
                </span>
              </div>
              <button
                type="button"
                onClick={onOpenAiSettings}
                className="shrink-0 px-3 py-1.5 rounded-lg bg-[#ea580c] text-white text-[11px] font-bold cursor-pointer"
              >
                Hubungkan
              </button>
            </div>
          )}

          {/* Live Status Message Strip */}
          {(runtime.lastError || runtime.lastStatusMessage) && (
            <div
              className={`mb-3 px-3.5 sm:px-4 py-2 border-y flex items-start gap-2 text-[11.5px] ${
                runtime.lastError
                  ? 'bg-[#fef2f2] dark:bg-[#2b1416] border-[#fecaca] dark:border-[#7f1d1d]/60 text-[#b91c1c] dark:text-[#fca5a5]'
                  : 'bg-[#f0fdf9] dark:bg-[#0f2420] border-[#bbf7d0] dark:border-[#14532d]/60 text-[#0f766e] dark:text-[#6ee7b7]'
              }`}
            >
              {runtime.lastError ? (
                <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              ) : runtime.isRunning ? (
                <Loader2 className="w-3.5 h-3.5 shrink-0 mt-0.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              )}
              <span className="leading-snug min-w-0 break-words">
                {runtime.lastError || runtime.lastStatusMessage}
              </span>
            </div>
          )}

          {subTab === 'overview' && (
            <div className="space-y-4">
              {/* SECTION 1: KONFIGURASI AKTIF (Full-List Flat Rows) */}
              <section>
                <div className="px-3.5 sm:px-4 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#64748b] dark:text-[#94a3b8]">
                  Konfigurasi Aktif
                </div>
                <div className="bg-white dark:bg-[#131722] border-y border-[#e5e7eb] dark:border-[#222736] divide-y divide-[#eef0f3] dark:divide-[#1e2433]">
                  <button
                    type="button"
                    onClick={() => setIsSettingsOpen(true)}
                    className="w-full px-3.5 sm:px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#f8fafc] dark:hover:bg-[#181d2b] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold">AI & Model</div>
                      <div className="text-[11px] text-[#64748b] dark:text-[#94a3b8] truncate mt-0.5">
                        {providerLabel} · {activeModelDisplay}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-bold ${
                          isSelectedProviderConnected
                            ? 'text-[#089981] dark:text-[#34d399]'
                            : 'text-[#f23645]'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            isSelectedProviderConnected ? 'bg-[#089981]' : 'bg-[#f23645]'
                          }`}
                        />
                        {isSelectedProviderConnected ? 'Aktif' : 'Terputus'}
                      </span>
                      <ChevronRight className="w-4 h-4 text-[#94a3b8]" />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsSettingsOpen(true)}
                    className="w-full px-3.5 sm:px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#f8fafc] dark:hover:bg-[#181d2b] transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[12.5px] font-semibold">Perintah Mapping</span>
                        <span className="text-[9.5px] font-bold uppercase text-[#ea580c] dark:text-[#fb923c]">
                          {config.strictOnlyCommand ? 'Ketat' : 'Fleksibel'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#64748b] dark:text-[#94a3b8] truncate mt-0.5">
                        {activePresetLabel} — {config.commandPrompt}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#94a3b8] shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsSettingsOpen(true)}
                    className="w-full px-3.5 sm:px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#f8fafc] dark:hover:bg-[#181d2b] transition-colors cursor-pointer"
                  >
                    <span className="text-[12.5px] font-semibold">Target Timeframe</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11.5px] font-mono-num font-semibold text-[#64748b] dark:text-[#94a3b8]">
                        {config.targetGranularity
                          ? formatShortTf(config.targetGranularity)
                          : `Ikuti Chart (${formatShortTf(granularity)})`}
                      </span>
                      <ChevronRight className="w-4 h-4 text-[#94a3b8]" />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsSettingsOpen(true)}
                    className="w-full px-3.5 sm:px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#f8fafc] dark:hover:bg-[#181d2b] transition-colors cursor-pointer"
                  >
                    <span className="text-[12.5px] font-semibold">Mode Pembaruan</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[11.5px] font-semibold text-[#64748b] dark:text-[#94a3b8]">
                        {config.applyMode === 'replace_ai' ? 'Ganti Mapping Lama' : 'Tambahkan'}
                      </span>
                      <ChevronRight className="w-4 h-4 text-[#94a3b8]" />
                    </div>
                  </button>
                </div>
              </section>

              {/* SECTION 2: JADWAL SESI (WIB) - Quick Full-List Toggles */}
              <section>
                <div className="px-3.5 sm:px-4 pb-1.5 flex items-center justify-between">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#64748b] dark:text-[#94a3b8]">
                    Jadwal Sesi Otomatis (WIB)
                  </span>
                  <button
                    type="button"
                    onClick={() => setIsSettingsOpen(true)}
                    className="text-[10.5px] font-bold text-[#ea580c] dark:text-[#fb923c] cursor-pointer"
                  >
                    Atur Jam & Jarak
                  </button>
                </div>
                <div className="bg-white dark:bg-[#131722] border-y border-[#e5e7eb] dark:border-[#222736] divide-y divide-[#eef0f3] dark:divide-[#1e2433]">
                  {TRADING_SESSION_META.map((meta) => {
                    const sc = config.sessions[meta.key];
                    const isLive = runtime.activeSessions.includes(meta.key);
                    return (
                      <div
                        key={meta.key}
                        className="px-3.5 sm:px-4 py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[12.5px] font-semibold">
                              Sesi {meta.label}
                            </span>
                            {isLive && (
                              <span className="px-1.5 py-[1px] rounded bg-[#089981]/12 text-[#089981] dark:text-[#34d399] text-[9px] font-bold uppercase">
                                Aktif
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono-num text-[#64748b] dark:text-[#94a3b8] mt-0.5">
                            {sc.start} – {sc.end} · tiap {sc.intervalMinutes} menit
                            {sc.customCommand.trim() ? ' · perintah khusus' : ''}
                          </div>
                        </div>
                        <SwitchToggle
                          checked={sc.enabled}
                          ariaLabel={`Aktifkan sesi ${meta.label}`}
                          onChange={() =>
                            aiAutoMappingService.updateSession(meta.key, {
                              enabled: !sc.enabled,
                            })
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* SECTION 3: PENGATURAN LENGKAP & API */}
              <section>
                <div className="px-3.5 sm:px-4 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#64748b] dark:text-[#94a3b8]">
                  Lainnya
                </div>
                <div className="bg-white dark:bg-[#131722] border-y border-[#e5e7eb] dark:border-[#222736] divide-y divide-[#eef0f3] dark:divide-[#1e2433]">
                  <button
                    type="button"
                    onClick={() => setIsSettingsOpen(true)}
                    className="w-full px-3.5 sm:px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#f8fafc] dark:hover:bg-[#181d2b] transition-colors cursor-pointer"
                  >
                    <div>
                      <div className="text-[12.5px] font-semibold">
                        Pengaturan Mapping Lengkap
                      </div>
                      <div className="text-[10.5px] text-[#64748b] dark:text-[#94a3b8]">
                        AI, preset perintah, jam sesi, filter news & kuota harian
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#94a3b8] shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={onOpenAiSettings}
                    className="w-full px-3.5 sm:px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#f8fafc] dark:hover:bg-[#181d2b] transition-colors cursor-pointer"
                  >
                    <div>
                      <div className="text-[12.5px] font-semibold">
                        Kelola API Key & Saldo AI
                      </div>
                      <div className="text-[10.5px] text-[#64748b] dark:text-[#94a3b8]">
                        Login, ganti key, & cek kuota Deatcode / XemaruX
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#94a3b8] shrink-0" />
                  </button>
                </div>
              </section>
            </div>
          )}

          {subTab === 'history' && (
            <section>
              <div className="px-3.5 sm:px-4 pb-1.5 flex items-center justify-between">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#64748b] dark:text-[#94a3b8]">
                  Riwayat Eksekusi Mapping
                </span>
                {runtime.history.length > 0 && (
                  <button
                    type="button"
                    onClick={() => aiAutoMappingService.clearHistory()}
                    className="text-[10.5px] font-semibold text-[#64748b] hover:text-[#f23645] cursor-pointer"
                  >
                    Hapus Semua
                  </button>
                )}
              </div>

              <div className="bg-white dark:bg-[#131722] border-y border-[#e5e7eb] dark:border-[#222736] divide-y divide-[#eef0f3] dark:divide-[#1e2433]">
                {runtime.history.length === 0 ? (
                  <div className="px-4 py-12 text-center space-y-1.5">
                    <Layers className="w-7 h-7 mx-auto text-[#94a3b8]/50" />
                    <div className="text-[12.5px] font-semibold text-[#64748b] dark:text-[#94a3b8]">
                      Belum ada riwayat mapping
                    </div>
                    <p className="text-[11px] text-[#94a3b8] max-w-xs mx-auto">
                      Tekan Mapping Sekarang atau aktifkan AUTO ON untuk mulai memetakan chart live.
                    </p>
                  </div>
                ) : (
                  runtime.history.map((item) => {
                    const isSuccess = item.status === 'success';
                    const isSkipped = item.status === 'skipped';
                    return (
                      <div key={item.id} className="px-3.5 sm:px-4 py-3 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {isSuccess ? (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#089981] shrink-0" />
                            ) : isSkipped ? (
                              <SkipForward className="w-3.5 h-3.5 text-[#f59e0b] shrink-0" />
                            ) : (
                              <AlertCircle className="w-3.5 h-3.5 text-[#f23645] shrink-0" />
                            )}
                            <span className="text-[12px] font-bold truncate">
                              {item.symbolCode} • {formatShortTf(item.granularity)}
                            </span>
                            <span className="text-[10px] font-mono-num text-[#64748b] dark:text-[#94a3b8] shrink-0">
                              {item.wibTime}
                            </span>
                          </div>
                          <span className="text-[9px] font-bold uppercase text-[#ea580c] dark:text-[#fb923c] shrink-0">
                            {item.trigger === 'manual'
                              ? 'Manual'
                              : item.trigger === 'session_start'
                                ? 'Buka Sesi'
                                : 'Jadwal'}
                          </span>
                        </div>

                        <p className="text-[11.5px] text-[#475569] dark:text-[#cbd5e1] leading-snug">
                          {item.message}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] font-mono-num text-[#64748b] dark:text-[#94a3b8]">
                          <span>
                            {item.sessions.length > 0
                              ? item.sessions.map((s) => formatSessionLabel(s)).join('+')
                              : 'Manual'}
                          </span>
                          <span>•</span>
                          <span>{item.model || item.provider}</span>
                          {item.latencyMs > 0 && (
                            <>
                              <span>•</span>
                              <span>{(item.latencyMs / 1000).toFixed(1)} dtk</span>
                            </>
                          )}
                          {isSuccess && (
                            <>
                              <span>•</span>
                              <span className="text-[#089981] dark:text-[#34d399] font-bold">
                                {item.drawnCount} objek
                              </span>
                            </>
                          )}
                        </div>

                        {item.drawnLabels.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {item.drawnLabels.slice(0, 6).map((lbl, idx) => (
                              <span
                                key={`${item.id}_lbl_${idx}`}
                                className="px-1.5 py-[2px] rounded bg-[#f1f5f9] dark:bg-[#1e2433] text-[9.5px] font-medium text-[#334155] dark:text-[#cbd5e1]"
                              >
                                {lbl}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Subtle bottom fade so scrolled content never clashes behind floating nav capsule */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-[72px] bg-gradient-to-t from-[#f5f6f8] via-[#f5f6f8]/90 to-transparent dark:from-[#0d1017] dark:via-[#0d1017]/90"
      />

      {/* FULL-SCREEN PROFESSIONAL FULL-LIST SETTINGS PAGE */}
      {isSettingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Pengaturan Mapping"
          className="fixed inset-0 z-[75] flex flex-col bg-[#f5f6f8] dark:bg-[#0d1017] text-[#131722] dark:text-[#e5e5e5]"
        >
          {/* Sticky Settings Top Header */}
          <header className="shrink-0 bg-white dark:bg-[#131722] border-b border-[#e5e7eb] dark:border-[#222736]">
            <div className="max-w-3xl mx-auto h-12 px-2 sm:px-3 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setIsSettingsOpen(false)}
                className="inline-flex items-center gap-1 px-2 h-9 rounded-lg text-[13px] font-semibold hover:bg-[#f1f5f9] dark:hover:bg-[#1e2433] cursor-pointer"
              >
                <ChevronLeft className="w-5 h-5" />
                <span>Mapping</span>
              </button>
              <h2 className="text-[14px] font-bold tracking-tight truncate">
                Pengaturan Mapping
              </h2>
              <button
                type="button"
                onClick={() => aiAutoMappingService.resetConfig()}
                title="Reset ke pengaturan default"
                className="inline-flex items-center gap-1 px-2.5 h-8 rounded-lg text-[11px] font-semibold text-[#64748b] dark:text-[#94a3b8] hover:text-[#ea580c] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            </div>
          </header>

          {/* Full-List Edge-to-Edge Settings Groups */}
          <div className="flex-1 overflow-y-auto overscroll-contain pb-12 pt-4 space-y-5">
            <div className="max-w-3xl mx-auto space-y-5">
              {/* GROUP 1: AI & MODEL */}
              <section>
                <div className="px-4 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#64748b] dark:text-[#94a3b8]">
                  AI & Model
                </div>
                <div className="bg-white dark:bg-[#131722] border-y border-[#e5e7eb] dark:border-[#222736] divide-y divide-[#eef0f3] dark:divide-[#1e2433]">
                  {/* Provider row */}
                  <div className="px-4 py-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold">Provider AI</span>
                      <span
                        className={`text-[10px] font-bold ${
                          isSelectedProviderConnected
                            ? 'text-[#089981] dark:text-[#34d399]'
                            : 'text-[#f23645]'
                        }`}
                      >
                        {providerLabel} · {isSelectedProviderConnected ? 'Terhubung' : 'Terputus'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'default', label: 'Default' },
                          { id: 'deatcode', label: 'Deatcode' },
                          { id: 'xemarux', label: 'XemaruX' },
                        ] as const
                      ).map((opt) => {
                        const active = config.provider === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => handleProviderChange(opt.id)}
                            className={`h-8 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#ea580c] border-[#ea580c] text-white'
                                : 'bg-[#f8fafc] dark:bg-[#1a1f2e] border-[#e2e8f0] dark:border-[#2a2e39] text-[#475569] dark:text-[#cbd5e1]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Model row */}
                  <div className="px-4 py-3 flex items-center justify-between gap-3">
                    <label
                      htmlFor="mapping_settings_model_select"
                      className="text-[12.5px] font-semibold shrink-0"
                    >
                      Model AI
                    </label>
                    <select
                      id="mapping_settings_model_select"
                      value={config.model}
                      onChange={(e) =>
                        aiAutoMappingService.updateConfig({ model: e.target.value })
                      }
                      className="max-w-[65%] h-8 px-2.5 rounded-lg border border-[#e2e8f0] dark:border-[#2a2e39] bg-[#f8fafc] dark:bg-[#1a1f2e] text-[11.5px] font-medium focus:outline-none focus:border-[#ea580c]"
                    >
                      <option value="">
                        Ikuti aktif (
                        {effectiveProvider === 'deatcode'
                          ? aiState.deatcodeModel
                          : aiState.xemaruxModel}
                        )
                      </option>
                      {availableModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name} {m.tier ? `(${m.tier})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* API Key management row */}
                  <button
                    type="button"
                    onClick={() => {
                      setIsSettingsOpen(false);
                      onOpenAiSettings();
                    }}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[#f8fafc] dark:hover:bg-[#181d2b] transition-colors cursor-pointer"
                  >
                    <span className="text-[12.5px] font-semibold">Kelola API Key & Saldo</span>
                    <ChevronRight className="w-4 h-4 text-[#94a3b8]" />
                  </button>
                </div>
              </section>

              {/* GROUP 2: PERINTAH & TIMEFRAME */}
              <section>
                <div className="px-4 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#64748b] dark:text-[#94a3b8]">
                  Perintah & Timeframe
                </div>
                <div className="bg-white dark:bg-[#131722] border-y border-[#e5e7eb] dark:border-[#222736] divide-y divide-[#eef0f3] dark:divide-[#1e2433]">
                  {/* Preset row */}
                  <div className="px-4 py-3 space-y-2">
                    <div className="text-[12.5px] font-semibold">Preset Strategi</div>
                    <div className="flex flex-wrap gap-1.5">
                      {AUTO_MAPPING_PRESETS.map((preset) => {
                        const isMatch = config.commandPrompt.trim() === preset.prompt.trim();
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() =>
                              aiAutoMappingService.updateConfig({ commandPrompt: preset.prompt })
                            }
                            className={`h-7 px-2.5 rounded-lg border text-[10.5px] font-bold cursor-pointer transition-colors ${
                              isMatch
                                ? 'bg-[#ea580c] border-[#ea580c] text-white'
                                : 'bg-[#f8fafc] dark:bg-[#1a1f2e] border-[#e2e8f0] dark:border-[#2a2e39] text-[#475569] dark:text-[#cbd5e1]'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Command textarea row */}
                  <div className="px-4 py-3 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[12.5px] font-semibold">Perintah Utama</span>
                      <span className="text-[10px] font-mono-num text-[#94a3b8]">
                        {config.commandPrompt.length}/1200
                      </span>
                    </div>
                    <textarea
                      value={config.commandPrompt}
                      onChange={(e) =>
                        aiAutoMappingService.updateConfig({ commandPrompt: e.target.value })
                      }
                      rows={4}
                      placeholder="Contoh: Tandai hanya zona Supply & Demand fresh tanpa menambahkan indikator lain..."
                      className="w-full p-2.5 rounded-lg border border-[#e2e8f0] dark:border-[#2a2e39] bg-[#f8fafc] dark:bg-[#1a1f2e] text-[12px] leading-relaxed resize-none focus:outline-none focus:border-[#ea580c]"
                    />
                  </div>

                  {/* Strict mode toggle */}
                  <div className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold">Mode Ketat</div>
                      <div className="text-[10.5px] text-[#64748b] dark:text-[#94a3b8]">
                        Hanya gambar tepat sesuai perintah (tanpa alat tambahan)
                      </div>
                    </div>
                    <SwitchToggle
                      checked={config.strictOnlyCommand}
                      ariaLabel="Aktifkan mode ketat"
                      onChange={() =>
                        aiAutoMappingService.updateConfig({
                          strictOnlyCommand: !config.strictOnlyCommand,
                        })
                      }
                    />
                  </div>

                  {/* Target Timeframe */}
                  <div className="px-4 py-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[12.5px] font-semibold">Target Timeframe</span>
                      <span className="text-[11px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c]">
                        {config.targetGranularity
                          ? formatShortTf(config.targetGranularity)
                          : `Ikuti Chart (${formatShortTf(granularity)})`}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {TIMEFRAME_OPTIONS.map((tf) => {
                        const active = config.targetGranularity === tf.value;
                        return (
                          <button
                            key={tf.label}
                            type="button"
                            onClick={() =>
                              aiAutoMappingService.updateConfig({ targetGranularity: tf.value })
                            }
                            className={`h-7 px-2.5 rounded-lg border text-[10.5px] font-bold cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#ea580c] border-[#ea580c] text-white'
                                : 'bg-[#f8fafc] dark:bg-[#1a1f2e] border-[#e2e8f0] dark:border-[#2a2e39] text-[#475569] dark:text-[#cbd5e1]'
                            }`}
                          >
                            {tf.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </section>

              {/* GROUP 3: SESI & JARAK WAKTU (WIB) */}
              <section>
                <div className="px-4 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#64748b] dark:text-[#94a3b8]">
                  Sesi & Jarak Waktu Mapping (WIB)
                </div>
                <div className="bg-white dark:bg-[#131722] border-y border-[#e5e7eb] dark:border-[#222736] divide-y divide-[#eef0f3] dark:divide-[#1e2433]">
                  {TRADING_SESSION_META.map((meta) => {
                    const sc = config.sessions[meta.key];
                    const isLive = runtime.activeSessions.includes(meta.key);
                    const noteExpanded =
                      expandedSessionNotes[meta.key] || Boolean(sc.customCommand.trim());

                    return (
                      <div key={meta.key} className="px-4 py-3.5 space-y-3">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[13px] font-bold">Sesi {meta.label}</span>
                              {isLive && (
                                <span className="px-1.5 py-[1px] rounded bg-[#089981]/12 text-[#089981] dark:text-[#34d399] text-[9px] font-bold uppercase">
                                  Aktif
                                </span>
                              )}
                            </div>
                            <p className="text-[10.5px] text-[#64748b] dark:text-[#94a3b8] mt-0.5">
                              {SESSION_DESCRIPTIONS[meta.key]}
                            </p>
                          </div>
                          <SwitchToggle
                            checked={sc.enabled}
                            ariaLabel={`Aktifkan sesi ${meta.label}`}
                            onChange={() =>
                              aiAutoMappingService.updateSession(meta.key, {
                                enabled: !sc.enabled,
                              })
                            }
                          />
                        </div>

                        <div className={sc.enabled ? 'space-y-2.5' : 'space-y-2.5 opacity-50'}>
                          <div className="grid grid-cols-2 gap-2.5">
                            <label className="space-y-1">
                              <span className="block text-[10px] font-semibold text-[#64748b] dark:text-[#94a3b8]">
                                Mulai (WIB)
                              </span>
                              <input
                                type="time"
                                value={sc.start}
                                onChange={(e) =>
                                  aiAutoMappingService.updateSession(meta.key, {
                                    start: e.target.value,
                                  })
                                }
                                className="w-full h-9 px-2.5 rounded-lg border border-[#e2e8f0] dark:border-[#2a2e39] bg-[#f8fafc] dark:bg-[#1a1f2e] text-[12px] font-mono-num font-bold focus:outline-none focus:border-[#ea580c]"
                              />
                            </label>
                            <label className="space-y-1">
                              <span className="block text-[10px] font-semibold text-[#64748b] dark:text-[#94a3b8]">
                                Selesai (WIB)
                              </span>
                              <input
                                type="time"
                                value={sc.end}
                                onChange={(e) =>
                                  aiAutoMappingService.updateSession(meta.key, {
                                    end: e.target.value,
                                  })
                                }
                                className="w-full h-9 px-2.5 rounded-lg border border-[#e2e8f0] dark:border-[#2a2e39] bg-[#f8fafc] dark:bg-[#1a1f2e] text-[12px] font-mono-num font-bold focus:outline-none focus:border-[#ea580c]"
                              />
                            </label>
                          </div>

                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[10.5px] font-semibold text-[#64748b] dark:text-[#94a3b8]">
                                Jarak Waktu Mapping
                              </span>
                              <span className="text-[11px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c]">
                                Setiap {sc.intervalMinutes} menit
                              </span>
                            </div>
                            <div className="grid grid-cols-6 gap-1">
                              {INTERVAL_PRESETS.map((mins) => {
                                const active = sc.intervalMinutes === mins;
                                return (
                                  <button
                                    key={mins}
                                    type="button"
                                    onClick={() =>
                                      aiAutoMappingService.updateSession(meta.key, {
                                        intervalMinutes: mins,
                                      })
                                    }
                                    className={`h-7 rounded-lg border text-[10.5px] font-mono-num font-bold cursor-pointer transition-colors ${
                                      active
                                        ? 'bg-[#ea580c] border-[#ea580c] text-white'
                                        : 'bg-[#f8fafc] dark:bg-[#1a1f2e] border-[#e2e8f0] dark:border-[#2a2e39] text-[#475569] dark:text-[#cbd5e1]'
                                    }`}
                                  >
                                    {mins}m
                                  </button>
                                );
                              })}
                            </div>
                            <div className="flex items-center gap-2.5 pt-0.5">
                              <input
                                type="range"
                                min={1}
                                max={240}
                                step={1}
                                value={sc.intervalMinutes}
                                onChange={(e) =>
                                  aiAutoMappingService.updateSession(meta.key, {
                                    intervalMinutes: Number(e.target.value),
                                  })
                                }
                                className="flex-1 accent-[#ea580c]"
                              />
                              <input
                                type="number"
                                min={1}
                                max={240}
                                value={sc.intervalMinutes}
                                onChange={(e) =>
                                  aiAutoMappingService.updateSession(meta.key, {
                                    intervalMinutes: Number(e.target.value) || 15,
                                  })
                                }
                                className="w-14 h-8 px-1.5 rounded-lg border border-[#e2e8f0] dark:border-[#2a2e39] bg-[#f8fafc] dark:bg-[#1a1f2e] text-center text-[11.5px] font-mono-num font-bold"
                              />
                            </div>
                          </div>

                          <div>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedSessionNotes((prev) => ({
                                  ...prev,
                                  [meta.key]: !noteExpanded,
                                }))
                              }
                              className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#64748b] dark:text-[#94a3b8] hover:text-[#ea580c] cursor-pointer"
                            >
                              {noteExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                              <span>Perintah khusus sesi {meta.label} (opsional)</span>
                            </button>
                            {noteExpanded && (
                              <textarea
                                value={sc.customCommand}
                                onChange={(e) =>
                                  aiAutoMappingService.updateSession(meta.key, {
                                    customCommand: e.target.value,
                                  })
                                }
                                rows={2}
                                placeholder={`Kosongkan untuk memakai perintah utama di sesi ${meta.label}...`}
                                className="mt-1.5 w-full p-2.5 rounded-lg border border-[#e2e8f0] dark:border-[#2a2e39] bg-[#f8fafc] dark:bg-[#1a1f2e] text-[11.5px] leading-snug resize-none focus:outline-none focus:border-[#ea580c]"
                              />
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* GROUP 4: EKSEKUSI & PROTEKSI */}
              <section>
                <div className="px-4 pb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#64748b] dark:text-[#94a3b8]">
                  Eksekusi & Proteksi
                </div>
                <div className="bg-white dark:bg-[#131722] border-y border-[#e5e7eb] dark:border-[#222736] divide-y divide-[#eef0f3] dark:divide-[#1e2433]">
                  <div className="px-4 py-3 space-y-2">
                    <span className="block text-[12.5px] font-semibold">
                      Mode Pembaruan di Chart
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          aiAutoMappingService.updateConfig({ applyMode: 'replace_ai' })
                        }
                        className={`h-8 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                          config.applyMode === 'replace_ai'
                            ? 'bg-[#ea580c] border-[#ea580c] text-white'
                            : 'bg-[#f8fafc] dark:bg-[#1a1f2e] border-[#e2e8f0] dark:border-[#2a2e39] text-[#475569] dark:text-[#cbd5e1]'
                        }`}
                      >
                        Ganti Mapping Lama
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          aiAutoMappingService.updateConfig({ applyMode: 'append' })
                        }
                        className={`h-8 rounded-lg border text-[11px] font-bold cursor-pointer transition-colors ${
                          config.applyMode === 'append'
                            ? 'bg-[#ea580c] border-[#ea580c] text-white'
                            : 'bg-[#f8fafc] dark:bg-[#1a1f2e] border-[#e2e8f0] dark:border-[#2a2e39] text-[#475569] dark:text-[#cbd5e1]'
                        }`}
                      >
                        Tambahkan ke Chart
                      </button>
                    </div>
                  </div>

                  {(
                    [
                      {
                        key: 'runOnSessionStart',
                        label: 'Mapping Saat Sesi Mulai',
                        desc: 'Otomatis mapping ulang begitu sesi dibuka',
                      },
                      {
                        key: 'runOnlyOnActiveCandleMove',
                        label: 'Lewati Saat Market Datar / Tutup',
                        desc: 'Hemat token AI ketika harga tidak bergerak',
                      },
                      {
                        key: 'animateOnChart',
                        label: 'Animasi Menggambar Live',
                        desc: 'Tampilkan garis & zona tergambar halus di chart',
                      },
                      {
                        key: 'autoOpenChartOnRun',
                        label: 'Pindah ke Chart Otomatis',
                        desc: 'Nonaktifkan agar berjalan senyap di latar belakang',
                      },
                      {
                        key: 'avoidHighImpactNews',
                        label: 'Jeda Saat News High-Impact',
                        desc: 'Tunda auto-mapping di sekitar berita besar',
                      },
                    ] as const
                  ).map((item) => (
                    <div
                      key={item.key}
                      className="px-4 py-3 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-semibold">{item.label}</div>
                        <div className="text-[10.5px] text-[#64748b] dark:text-[#94a3b8]">
                          {item.desc}
                        </div>
                      </div>
                      <SwitchToggle
                        checked={config[item.key]}
                        ariaLabel={item.label}
                        onChange={() =>
                          aiAutoMappingService.updateConfig({ [item.key]: !config[item.key] })
                        }
                      />
                    </div>
                  ))}

                  {config.avoidHighImpactNews && (
                    <div className="px-4 py-3 flex items-center justify-between gap-3">
                      <span className="text-[12.5px] font-semibold">
                        Buffer Jeda News (± menit)
                      </span>
                      <input
                        type="number"
                        min={5}
                        max={120}
                        value={config.newsBufferMinutes}
                        onChange={(e) =>
                          aiAutoMappingService.updateConfig({
                            newsBufferMinutes: Number(e.target.value) || 15,
                          })
                        }
                        className="w-16 h-8 px-2 rounded-lg border border-[#e2e8f0] dark:border-[#2a2e39] bg-[#f8fafc] dark:bg-[#1a1f2e] text-center text-[12px] font-mono-num font-bold"
                      />
                    </div>
                  )}

                  <div className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold">Batas Maksimal / Hari</div>
                      <div className="text-[10.5px] text-[#64748b] dark:text-[#94a3b8]">
                        Isi 0 untuk tanpa batas (hemat kuota token)
                      </div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      max={200}
                      value={config.maxRunsPerDay}
                      onChange={(e) =>
                        aiAutoMappingService.updateConfig({
                          maxRunsPerDay: Math.max(0, Number(e.target.value) || 0),
                        })
                      }
                      className="w-16 h-8 px-2 rounded-lg border border-[#e2e8f0] dark:border-[#2a2e39] bg-[#f8fafc] dark:bg-[#1a1f2e] text-center text-[12px] font-mono-num font-bold"
                    />
                  </div>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
