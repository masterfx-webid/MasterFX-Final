import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Check,
  Cpu,
  Download,
  HardDrive,
  Loader2,
  Play,
  RefreshCw,
  RotateCw,
  Server,
  ShieldCheck,
  Square,
  Zap,
} from 'lucide-react';
import {
  evaluateModelCompatibility,
  type VpsLlmModelSpec,
  type VpsLlmServiceState,
} from '../types/vpsLlm';
import {
  vpsLlmService,
  type VpsLlmServiceSnapshot,
} from '../services/vpsLlmService';
import { EXPECTED_VPS_WORKER_BUILD_VERSION } from '../types';

interface VpsLocalLlmPanelProps {
  onSuccessMessage?: (msg: string | null) => void;
  onErrorMessage?: (msg: string | null) => void;
  onOpenVpsSettings?: () => void;
}

function fmtGbFromMb(mb: number | null | undefined): string {
  if (mb === null || mb === undefined || !Number.isFinite(mb)) return '-';
  if (mb < 1024) return `${Math.round(mb)} MB`;
  return `${(mb / 1024).toFixed(1)} GB`;
}

function getServiceStateMeta(state: VpsLlmServiceState): {
  label: string;
  dotClass: string;
  textClass: string;
} {
  switch (state) {
    case 'running':
      return {
        label: 'Running 24/7',
        dotClass: 'bg-[#059669]',
        textClass: 'text-[#059669] dark:text-[#6ec089]',
      };
    case 'starting':
      return {
        label: 'Memuat Model',
        dotClass: 'bg-[#d97706] animate-pulse',
        textClass: 'text-[#d97706] dark:text-[#fbbf24]',
      };
    case 'installing':
      return {
        label: 'Menginstal',
        dotClass: 'bg-[#ea580c] animate-pulse',
        textClass: 'text-[#ea580c] dark:text-[#fb923c]',
      };
    case 'stopped':
      return {
        label: 'Berhenti',
        dotClass: 'bg-[#737373]',
        textClass: 'text-[#525252] dark:text-[#a3a3a3]',
      };
    case 'error':
      return {
        label: 'Error',
        dotClass: 'bg-[#dc2626]',
        textClass: 'text-[#b04b36] dark:text-[#f29d89]',
      };
    default:
      return {
        label: 'Belum Terpasang',
        dotClass: 'bg-[#a3a3a3]',
        textClass: 'text-[#525252] dark:text-[#a3a3a3]',
      };
  }
}

export const VpsLocalLlmPanel: React.FC<VpsLocalLlmPanelProps> = ({
  onSuccessMessage,
  onErrorMessage,
  onOpenVpsSettings,
}) => {
  const [snap, setSnap] = useState<VpsLlmServiceSnapshot>(() =>
    vpsLlmService.getSnapshot()
  );
  const [selectedInstallId, setSelectedInstallId] = useState<string>('');

  useEffect(() => {
    const unsub = vpsLlmService.subscribe(setSnap);
    const stopPoll = vpsLlmService.startPolling();
    return () => {
      unsub();
      stopPoll();
    };
  }, []);

  const st = snap.status;
  const hw = st?.hardware;
  const recommendedId = hw?.recommendedModelId || 'qwen2.5-0.5b-instruct-q4_k_m';

  useEffect(() => {
    if (!selectedInstallId && st?.hardware?.recommendedModelId) {
      setSelectedInstallId(st.activeModelId || st.hardware.recommendedModelId);
    }
  }, [selectedInstallId, st?.activeModelId, st?.hardware?.recommendedModelId]);

  const effectiveTargetModelId = selectedInstallId || st?.activeModelId || recommendedId;

  const handleInstall = async (modelId?: string) => {
    onErrorMessage?.(null);
    onSuccessMessage?.(null);
    const target = modelId || effectiveTargetModelId;
    const res = await vpsLlmService.install(target);
    if (!res.ok) {
      onErrorMessage?.(res.error || 'Gagal memulai instalasi LLM lokal.');
      return;
    }
    onSuccessMessage?.('Instalasi llama.cpp dan model GGUF dimulai di VPS.');
  };

  const handleStart = async () => {
    onErrorMessage?.(null);
    onSuccessMessage?.(null);
    const res = await vpsLlmService.start();
    if (!res.ok) {
      onErrorMessage?.(res.error || 'Gagal menjalankan LLM lokal.');
      return;
    }
    onSuccessMessage?.('Layanan LLM lokal aktif di VPS (systemd 24/7).');
  };

  const handleStop = async () => {
    onErrorMessage?.(null);
    onSuccessMessage?.(null);
    const res = await vpsLlmService.stop();
    if (!res.ok) {
      onErrorMessage?.(res.error || 'Gagal menghentikan LLM lokal.');
      return;
    }
    onSuccessMessage?.('Layanan LLM lokal dihentikan. RAM dilepas untuk robot trading.');
  };

  const handleRestart = async () => {
    onErrorMessage?.(null);
    onSuccessMessage?.(null);
    const res = await vpsLlmService.restart();
    if (!res.ok) {
      onErrorMessage?.(res.error || 'Gagal me-restart LLM lokal.');
      return;
    }
    onSuccessMessage?.('Layanan LLM lokal berhasil di-restart.');
  };

  const handleSelectModel = async (model: VpsLlmModelSpec) => {
    onErrorMessage?.(null);
    onSuccessMessage?.(null);
    setSelectedInstallId(model.id);

    const alreadyInstalled = Boolean(st?.installedModelIds?.includes(model.id));
    if (st?.activeModelId === model.id && alreadyInstalled) {
      return;
    }

    const res = await vpsLlmService.selectModel(model.id, true);
    if (!res.ok) {
      onErrorMessage?.(res.error || 'Gagal memilih model GGUF.');
      return;
    }
    onSuccessMessage?.(
      alreadyInstalled
        ? `Model aktif diganti ke ${model.name}.`
        : `Mengunduh & memasang ${model.name} otomatis di VPS...`
    );
  };

  // Empty state: no VPS connected yet
  if (!snap.vpsConnected) {
    return (
      <section className="fintech-card rounded-2xl p-5 flex flex-col items-center text-center gap-3">
        <span className="w-12 h-12 rounded-2xl bg-[#f5f5f5] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] flex items-center justify-center">
          <Server className="w-5 h-5 text-[#ea580c] dark:text-[#fb923c]" />
        </span>
        <div className="space-y-1 max-w-md">
          <h2 className="text-[15px] font-bold text-[#131722] dark:text-[#e5e5e5]">
            Belum Ada VPS Linux Terhubung
          </h2>
          <p className="text-xs text-[#525252] dark:text-[#a3a3a3] leading-relaxed">
            LLM Lokal MasterFX otomatis menggunakan VPS Linux pribadi yang sudah Anda hubungkan.
            Setiap akun hanya dapat mengakses VPS miliknya sendiri.
          </p>
        </div>
        {onOpenVpsSettings && (
          <button
            type="button"
            id="btn_open_vps_from_llm"
            onClick={onOpenVpsSettings}
            className="h-10 px-5 rounded-xl bg-[#ea580c] text-[#ffffff] text-xs font-bold flex items-center gap-2 transition-all active:scale-[0.98] cursor-pointer"
          >
            <Server className="w-3.5 h-3.5" />
            <span>Hubungkan VPS Sekarang</span>
          </button>
        )}
      </section>
    );
  }

  const stateMeta = getServiceStateMeta(st?.serviceState || 'not_installed');
  const ramPct =
    hw && hw.ramTotalMb > 0 ? Math.min(100, Math.round((hw.ramUsedMb / hw.ramTotalMb) * 100)) : 0;
  const cpuPct = hw ? Math.min(100, Math.round(hw.cpuUsagePct)) : 0;
  const diskUsedMb =
    hw && hw.diskTotalMb !== null && hw.diskFreeMb !== null
      ? Math.max(0, hw.diskTotalMb - hw.diskFreeMb)
      : null;
  const diskPct =
    hw && hw.diskTotalMb && diskUsedMb !== null
      ? Math.min(100, Math.round((diskUsedMb / hw.diskTotalMb) * 100))
      : 0;
  const isBusyInstalling =
    st?.serviceState === 'installing' || st?.installJob?.status === 'running';
  const isRunning = st?.serviceState === 'running';
  const isEngineReady = Boolean(st?.engineInstalled && (st?.installedModelIds?.length || 0) > 0);
  const activeTimeLabel = snap.lastUpdatedAtMs
    ? new Date(snap.lastUpdatedAtMs).toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '-';

  return (
    <div className="flex flex-col gap-3.5">
      {/* Active Model & VPS Status Card — mirrors MasterFX AI active model card */}
      <section className="fintech-card rounded-2xl p-4 sm:p-5 flex flex-col gap-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <span className="w-11 h-11 rounded-2xl bg-[#f5f5f5] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] flex items-center justify-center shrink-0">
              <Server className="w-5 h-5 text-[#ea580c] dark:text-[#fb923c]" />
            </span>
            <div className="min-w-0">
              <span className="text-[11px] font-bold text-[#ea580c] dark:text-[#fb923c] block">
                LLM Lokal VPS · llama.cpp
              </span>
              <h2 className="text-[16px] sm:text-lg font-extrabold text-[#131722] dark:text-[#ffffff] leading-snug break-words">
                {st?.activeModelName || 'Belum Ada Model Aktif'}
              </h2>
              <div className="text-[11px] text-[#525252] dark:text-[#a3a3a3] font-mono-num mt-0.5 break-all">
                {snap.vpsLabel && snap.vpsHost && !snap.vpsLabel.includes(snap.vpsHost)
                  ? `${snap.vpsLabel} (${snap.vpsHost})`
                  : snap.vpsLabel || snap.vpsHost}
              </div>
            </div>
          </div>

          <div className="flex flex-col items-end gap-1 shrink-0">
            <div className={`flex items-center gap-1.5 text-xs font-bold ${stateMeta.textClass}`}>
              <span className={`w-2 h-2 rounded-full ${stateMeta.dotClass}`} />
              <span>{stateMeta.label}</span>
            </div>
            <button
              type="button"
              onClick={() => void vpsLlmService.refreshStatus()}
              disabled={snap.isLoading}
              className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] hover:text-[#ea580c] flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className={`w-3 h-3 ${snap.isLoading ? 'animate-spin' : ''}`} />
              <span>{activeTimeLabel}</span>
            </button>
          </div>
        </div>

        {/* Local security & 24/7 summary line */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-2.5 border-t border-[#f0f0f0] dark:border-[#2a2e39] text-[11px] text-[#525252] dark:text-[#a3a3a3]">
          <span className="inline-flex items-center gap-1 font-semibold text-[#131722] dark:text-[#e5e5e5]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#059669] dark:text-[#6ec089]" />
            <span>Port AI Privat (127.0.0.1:{st?.bindPort || 8089})</span>
          </span>
          <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
          <span className="inline-flex items-center gap-1">
            <Zap className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
            <span>
              {st?.autoRestart247 ? 'systemd 24/7 Aktif' : 'systemd Siap 24/7'}
            </span>
          </span>
          {st?.apiKeyConfigured && (
            <>
              <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
              <span>Token Internal Aktif</span>
            </>
          )}
          {st?.engineVersion && (
            <>
              <span aria-hidden="true" className="text-[#d4d4d4] dark:text-[#404040]">·</span>
              <span className="font-mono-num">{st.engineVersion}</span>
            </>
          )}
        </div>

        {/* Worker upgrade alert if remote VPS worker is outdated */}
        {(snap.needsWorkerUpdate ||
          (st?.workerBuildVersion && st.workerBuildVersion < EXPECTED_VPS_WORKER_BUILD_VERSION) ||
          snap.error) && (
          <div className="rounded-xl px-3.5 py-3 bg-[#f5f5f5] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] flex items-start gap-2.5 text-xs text-[#b04b36] dark:text-[#f29d89]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex-1 space-y-2">
              <p className="font-semibold leading-relaxed">
                {snap.error ||
                  `Worker VPS versi v${st?.workerBuildVersion} perlu diperbarui ke v${EXPECTED_VPS_WORKER_BUILD_VERSION} agar perbaikan instalasi llama.cpp aktif.`}
              </p>
              {(snap.needsWorkerUpdate ||
                (st?.workerBuildVersion && st.workerBuildVersion < EXPECTED_VPS_WORKER_BUILD_VERSION)) &&
                onOpenVpsSettings && (
                  <button
                    type="button"
                    onClick={onOpenVpsSettings}
                    className="h-8 px-3 rounded-lg bg-[#ea580c] text-[#ffffff] text-[11px] font-bold cursor-pointer"
                  >
                    Perbarui Worker di Kelola VPS
                  </button>
                )}
            </div>
          </div>
        )}

        {/* Unsupported OS / Mode notice */}
        {st && !st.supported && st.unsupportedReason && (
          <div className="rounded-xl px-3.5 py-2.5 bg-[#f5f5f5] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#363a45] text-xs text-[#525252] dark:text-[#a3a3a3]">
            {st.unsupportedReason}
          </div>
        )}

        {/* Action Controls: Install, Start, Stop, Restart */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          <button
            type="button"
            id="btn_vps_llm_install"
            disabled={snap.isActing || isBusyInstalling || Boolean(st && !st.supported)}
            onClick={() => void handleInstall()}
            className="h-10 px-3 rounded-xl bg-[#ea580c] disabled:opacity-50 text-[#ffffff] text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer"
          >
            {isBusyInstalling || snap.activeAction === 'install' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>{isEngineReady ? 'Reinstall' : 'Install'}</span>
          </button>

          <button
            type="button"
            id="btn_vps_llm_start"
            disabled={snap.isActing || isBusyInstalling || !isEngineReady || isRunning}
            onClick={() => void handleStart()}
            className="h-10 px-3 rounded-xl border border-[#e5e5e5] dark:border-[#363a45] bg-[#ffffff] dark:bg-[#2a2e39] disabled:opacity-45 text-[#131722] dark:text-[#e5e5e5] text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer hover:border-[#059669]"
          >
            {snap.activeAction === 'start' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#059669]" />
            ) : (
              <Play className="w-3.5 h-3.5 text-[#059669]" />
            )}
            <span>Start</span>
          </button>

          <button
            type="button"
            id="btn_vps_llm_stop"
            disabled={snap.isActing || !isEngineReady || st?.serviceState === 'stopped'}
            onClick={() => void handleStop()}
            className="h-10 px-3 rounded-xl border border-[#e5e5e5] dark:border-[#363a45] bg-[#ffffff] dark:bg-[#2a2e39] disabled:opacity-45 text-[#131722] dark:text-[#e5e5e5] text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer hover:border-[#dc2626]"
          >
            {snap.activeAction === 'stop' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#dc2626]" />
            ) : (
              <Square className="w-3.5 h-3.5 text-[#dc2626]" />
            )}
            <span>Stop</span>
          </button>

          <button
            type="button"
            id="btn_vps_llm_restart"
            disabled={snap.isActing || isBusyInstalling || !isEngineReady}
            onClick={() => void handleRestart()}
            className="h-10 px-3 rounded-xl border border-[#e5e5e5] dark:border-[#363a45] bg-[#ffffff] dark:bg-[#2a2e39] disabled:opacity-45 text-[#131722] dark:text-[#e5e5e5] text-xs font-bold flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer hover:border-[#ea580c]"
          >
            {snap.activeAction === 'restart' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#ea580c]" />
            ) : (
              <RotateCw className="w-3.5 h-3.5 text-[#ea580c]" />
            )}
            <span>Restart</span>
          </button>
        </div>

        {/* Realtime Install Progress Bar */}
        {st?.installJob && (st.installJob.status === 'running' || st.installJob.status === 'failed') && (
          <div className="rounded-xl p-3 bg-[#f7f7f7] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] space-y-2">
            <div className="flex items-start justify-between gap-2 text-xs">
              <span className="font-bold text-[#131722] dark:text-[#e5e5e5] leading-relaxed break-words">
                {st.installJob.message}
              </span>
              <span className="font-mono-num font-bold text-[#ea580c] shrink-0 pt-0.5">
                {st.installJob.progressPct}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#e5e5e5] dark:bg-[#2a2e39] overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  st.installJob.status === 'failed' ? 'bg-[#dc2626]' : 'bg-[#ea580c]'
                }`}
                style={{ width: `${Math.max(4, Math.min(100, st.installJob.progressPct))}%` }}
              />
            </div>
          </div>
        )}

        {/* Service runtime / journalctl error banner when not running */}
        {st?.lastError &&
          st.serviceState !== 'running' &&
          st.serviceState !== 'installing' &&
          st.installJob?.status !== 'running' &&
          !(st.installJob?.status === 'failed' && st.installJob.message === st.lastError) && (
            <div className="rounded-xl px-3.5 py-2.5 bg-[#fef2f2] dark:bg-[#2d1a1a] border border-[#fecaca] dark:border-[#7f1d1d] flex items-start gap-2 text-xs text-[#b91c1c] dark:text-[#fca5a5]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="leading-relaxed break-words">{st.lastError}</p>
            </div>
          )}
      </section>

      {/* Realtime VPS Hardware & Capacity Card */}
      {hw && (
        <section className="fintech-card rounded-2xl p-4 sm:p-5 space-y-3.5">
          <div className="flex items-start justify-between gap-2.5">
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-[#131722] dark:text-[#e5e5e5] leading-snug">
                Kapasitas & Penggunaan VPS
              </h3>
              <p className="text-[11px] text-[#737373] dark:text-[#8a8a8a] font-mono-num mt-0.5 leading-snug">
                <span>{hw.osName}</span>
                <span aria-hidden="true"> · </span>
                <span className="whitespace-nowrap">{hw.arch}</span>
                <span aria-hidden="true"> · </span>
                <span className="whitespace-nowrap">{hw.cpuCores} Core CPU</span>
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-[#f5f5f5] dark:bg-[#2a2e39] text-[10.5px] font-bold text-[#131722] dark:text-[#e5e5e5] font-mono-num whitespace-nowrap shrink-0">
              Batas AI {fmtGbFromMb(Math.max(640, st?.memoryMaxMb ?? hw.llmBudgetMb))}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* RAM */}
            <div className="rounded-xl p-3 bg-[#f9f9f9] dark:bg-[#1e222d] border border-[#ebebeb] dark:border-[#2a2e39] space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1 font-bold text-[#131722] dark:text-[#e5e5e5]">
                  <Activity className="w-3.5 h-3.5 text-[#ea580c]" />
                  RAM
                </span>
                <span className="font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5]">
                  {ramPct}%
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[#e5e5e5] dark:bg-[#2a2e39] overflow-hidden">
                <div
                  className={`h-full rounded-full ${ramPct > 85 ? 'bg-[#dc2626]' : 'bg-[#ea580c]'}`}
                  style={{ width: `${ramPct}%` }}
                />
              </div>
              <div className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                {fmtGbFromMb(hw.ramUsedMb)} / {fmtGbFromMb(hw.ramTotalMb)}
              </div>
            </div>

            {/* CPU */}
            <div className="rounded-xl p-3 bg-[#f9f9f9] dark:bg-[#1e222d] border border-[#ebebeb] dark:border-[#2a2e39] space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1 font-bold text-[#131722] dark:text-[#e5e5e5]">
                  <Cpu className="w-3.5 h-3.5 text-[#ea580c]" />
                  CPU
                </span>
                <span className="font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5]">
                  {cpuPct}%
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[#e5e5e5] dark:bg-[#2a2e39] overflow-hidden">
                <div
                  className={`h-full rounded-full ${cpuPct > 85 ? 'bg-[#dc2626]' : 'bg-[#059669]'}`}
                  style={{ width: `${cpuPct}%` }}
                />
              </div>
              <div className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                {hw.cpuCores} core · AI {st?.threads || hw.recommendedThreads} thread
              </div>
            </div>

            {/* Disk */}
            <div className="rounded-xl p-3 bg-[#f9f9f9] dark:bg-[#1e222d] border border-[#ebebeb] dark:border-[#2a2e39] space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="inline-flex items-center gap-1 font-bold text-[#131722] dark:text-[#e5e5e5]">
                  <HardDrive className="w-3.5 h-3.5 text-[#ea580c]" />
                  Disk
                </span>
                <span className="font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5]">
                  {diskPct}%
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-[#e5e5e5] dark:bg-[#2a2e39] overflow-hidden">
                <div
                  className={`h-full rounded-full ${diskPct > 90 ? 'bg-[#dc2626]' : 'bg-[#525252] dark:bg-[#a3a3a3]'}`}
                  style={{ width: `${diskPct}%` }}
                />
              </div>
              <div className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                Sisa {fmtGbFromMb(hw.diskFreeMb)} / {fmtGbFromMb(hw.diskTotalMb)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#525252] dark:text-[#a3a3a3] pt-1">
            <span>
              Cadangan khusus robot trading:{' '}
              <strong className="font-mono-num text-[#131722] dark:text-[#e5e5e5]">
                {fmtGbFromMb(hw.reservedForRobotMb)}
              </strong>{' '}
              (prioritas CPU/RAM lebih tinggi)
            </span>
            {hw.swapTotalMb > 0 && (
              <span className="font-mono-num">Swap: {fmtGbFromMb(hw.swapTotalMb)}</span>
            )}
          </div>
          {hw.swapRecommended && (
            <div className="rounded-xl px-3 py-2 bg-[#fff7ed] dark:bg-[#2a2018] border border-[#fed7aa] dark:border-[#7c2d12] text-[11px] text-[#9a3412] dark:text-[#fdba74]">
              RAM VPS tergolong kecil. Gunakan model 0.5B–1B dan pertimbangkan menambah swap 1–2 GB agar robot trading tetap sangat responsif.
            </div>
          )}
        </section>
      )}

      {/* Select Model GGUF Catalog */}
      <section className="fintech-card rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[15px] font-bold text-[#131722] dark:text-[#e5e5e5]">
              Pilih Model GGUF Lokal
            </h3>
            <p className="text-[11.5px] text-[#737373] dark:text-[#8a8a8a] mt-0.5">
              {hw
                ? `Rekomendasi otomatis sesuai VPS: ${
                    snap.models.find((m) => m.id === recommendedId)?.name || recommendedId
                  }`
                : 'Klik model untuk memilih & mengunduh otomatis ke VPS'}
            </p>
          </div>
        </div>

        <div className="space-y-2.5">
          {snap.models.map((model) => {
            const installed = Boolean(st?.installedModelIds?.includes(model.id));
            const isActive = st?.activeModelId === model.id && installed;
            const isSelected = effectiveTargetModelId === model.id;
            const compat = hw
              ? evaluateModelCompatibility(model, hw)
              : { status: 'compatible' as const, reason: '' };
            const tooLarge = compat.status === 'too_large' && !installed;

            const badgeLabel = isActive
              ? 'Aktif'
              : installed
                ? 'Terpasang'
                : compat.status === 'recommended'
                  ? 'Rekomendasi'
                  : compat.status === 'tight'
                    ? 'RAM Ketat'
                    : compat.status === 'too_large'
                      ? 'Terlalu Besar'
                      : 'Sesuai';

            const badgeClass = isActive
              ? 'bg-[#ea580c] text-[#ffffff]'
              : installed
                ? 'bg-[#ecfdf5] dark:bg-[#132920] text-[#059669] dark:text-[#6ec089]'
                : compat.status === 'recommended'
                  ? 'bg-[#fff7ed] dark:bg-[#2a2018] text-[#ea580c] dark:text-[#fb923c]'
                  : compat.status === 'too_large'
                    ? 'bg-[#fef2f2] dark:bg-[#2d1a1a] text-[#dc2626] dark:text-[#f87171]'
                    : 'bg-[#f5f5f5] dark:bg-[#2a2e39] text-[#525252] dark:text-[#a3a3a3]';

            return (
              <button
                key={model.id}
                type="button"
                disabled={snap.isActing || isBusyInstalling || tooLarge}
                onClick={() => void handleSelectModel(model)}
                className={`w-full rounded-2xl border p-3.5 text-left transition-all active:scale-[0.988] flex flex-col gap-2 cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                  isActive || isSelected
                    ? 'bg-[#ffffff] dark:bg-[#1e222d] border-[#ea580c]'
                    : 'bg-[#ffffff] dark:bg-[#1e222d] border-[#e5e5e5] dark:border-[#2a2e39] hover:border-[#d4d4d4] dark:hover:border-[#404040]'
                }`}
              >
                <div className="flex items-start justify-between gap-2.5 w-full">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[13.5px] font-bold text-[#131722] dark:text-[#e5e5e5]">
                        {model.name}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${badgeClass}`}
                      >
                        {badgeLabel}
                      </span>
                    </div>
                    <div className="text-[10.5px] font-mono-num text-[#737373] dark:text-[#8a8a8a] mt-0.5">
                      {model.vendor} · {model.parameters} · {model.quantization} · ~{fmtGbFromMb(model.sizeMb)} · RAM {fmtGbFromMb(model.ramRequiredMb)}
                    </div>
                  </div>
                  {isActive ? (
                    <span className="w-5 h-5 rounded-full bg-[#ea580c] text-[#ffffff] flex items-center justify-center shrink-0">
                      <Check className="w-3 h-3" />
                    </span>
                  ) : (
                    <span className="w-5 h-5 rounded-full border border-[#e5e5e5] dark:border-[#404040] shrink-0" />
                  )}
                </div>

                <p className="text-xs text-[#525252] dark:text-[#a3a3a3] leading-relaxed">
                  {model.description}
                </p>
                {tooLarge && compat.reason && (
                  <p className="text-[11px] font-semibold text-[#b04b36] dark:text-[#f29d89]">
                    {compat.reason}
                  </p>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {/* Compact Recent Logs */}
      {st?.recentLogs && st.recentLogs.length > 0 && (
        <section className="fintech-card rounded-2xl p-4 space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
            Log Aktivitas LLM VPS
          </h3>
          <div className="max-h-36 overflow-y-auto no-scrollbar rounded-xl bg-[#f5f5f5] dark:bg-[#141720] p-2.5 font-mono-num text-[10.5px] text-[#404040] dark:text-[#a3a3a3] space-y-1">
            {st.recentLogs.slice(-10).map((line, i) => (
              <div key={i} className="leading-snug break-words">
                {line}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
