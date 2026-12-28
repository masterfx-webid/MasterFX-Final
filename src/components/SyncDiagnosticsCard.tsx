import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Lock,
  RefreshCw,
  Server,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {
  AutoSignalIndicatorKey,
  ProtectionExecutionHistoryEntry,
  UnifiedReconciliationSnapshot,
  VpsConnectionDiagnostics,
  VpsConnectionTierState,
  VpsSubsystemStatuses,
} from '../types';
import { vpsAutoTradeService } from '../services/vpsAutoTradeService';

const STRATEGY_SHORT_NAMES: Record<AutoSignalIndicatorKey, string> = {
  bbma: 'BBMA',
  grid: 'Grid',
};

function formatSyncTime(ms: number | null | undefined): string {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return 'Belum sync';
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function getExecutorBadgeInfo(reconciliation: UnifiedReconciliationSnapshot): {
  label: string;
  toneClass: string;
} {
  const activeExecutor = reconciliation.authority?.activeExecutor ?? reconciliation.diagnostics.activeExecutor;
  const subState = reconciliation.authority?.executorSubState;
  const connState = reconciliation.diagnostics.connectionState;
  const reconciled =
    reconciliation.authority?.reconciledAfterReconnect ??
    reconciliation.diagnostics.reconciledAfterReconnect;
  const failoverActive = Boolean(reconciliation.authority?.failoverActive);
  if (activeExecutor === 'vps') {
    if (subState === 'reconciling' || !reconciled) {
      return {
        label: 'Rekonsiliasi MT5 Berjalan...',
        toneClass: 'border-[#ea580c]/35 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]',
      };
    }
    return {
      label: 'Eksekutor: VPS 24/7 (Browser Read-Only)',
      toneClass: 'fintech-badge-green',
    };
  }
  if (activeExecutor === 'paused_disconnected') {
    if (subState === 'reconnecting' || connState === 'RECONNECTING' || connState === 'CONNECTING') {
      return {
        label: 'Menyambung Ulang (VPS Tetap Aktif)',
        toneClass: 'border-[#ea580c]/35 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]',
      };
    }
    return {
      label: 'Eksekusi Dijeda (VPS Terputus)',
      toneClass: 'fintech-badge-red',
    };
  }
  if (failoverActive) {
    return {
      label: 'Failover Manual: Browser',
      toneClass: 'border-[#ea580c]/35 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]',
    };
  }
  return {
    label: 'Eksekutor: Browser',
    toneClass: 'fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]',
  };
}

function getTierStateToneClass(state: VpsConnectionTierState): string {
  if (state === 'CONNECTED') return 'text-[#059669] dark:text-[#34d399]';
  if (state === 'DEGRADED' || state === 'RECONNECTING' || state === 'CONNECTING') {
    return 'text-[#c2410c] dark:text-[#fb923c]';
  }
  return 'text-[#dc2626] dark:text-[#f87171]';
}

export interface UnifiedPositionCategoriesBarProps {
  reconciliation: UnifiedReconciliationSnapshot;
  compact?: boolean;
  onSyncNow?: () => void;
  isSyncing?: boolean;
  className?: string;
}

export const UnifiedPositionCategoriesBar: React.FC<UnifiedPositionCategoriesBarProps> = ({
  reconciliation,
  compact = false,
  onSyncNow,
  isSyncing = false,
  className = '',
}) => {
  const [busyFailover, setBusyFailover] = useState(false);
  const { categories, perStrategyCounts, diagnostics } = reconciliation;
  const authority = reconciliation.authority ?? {
    activeExecutor: diagnostics.activeExecutor,
    vpsConfigured: diagnostics.vpsConnected,
    vpsConnected: diagnostics.vpsConnected,
    browserReadOnly: diagnostics.activeExecutor === 'vps',
    failoverActive: false,
    reconciledAfterReconnect: diagnostics.reconciledAfterReconnect,
    lockKey: '',
    lockOwnerId: diagnostics.lockOwner,
    fencingToken: 0,
    heartbeatAtMs: diagnostics.lockHeartbeatAtMs,
    expiresAtMs: null,
    reason: '',
  };

  const strategyEntries = (
    Object.entries(perStrategyCounts || {}) as Array<
      [AutoSignalIndicatorKey, { total: number; buy: number; sell: number; lots: number } | undefined]
    >
  )
    .filter(([, entry]) => Boolean(entry && typeof entry.total === 'number' && entry.total > 0))
    .map(([key, entry]) => ({
      key,
      label: STRATEGY_SHORT_NAMES[key] || String(key).toUpperCase(),
      count: entry?.total || 0,
    }));

  const executorBadge = getExecutorBadgeInfo(reconciliation);
  const canRequestFailover =
    authority.activeExecutor === 'paused_disconnected' &&
    authority.vpsConfigured &&
    !authority.vpsConnected;

  const handleToggleFailover = async () => {
    if (busyFailover) return;
    setBusyFailover(true);
    try {
      if (authority.failoverActive) {
        await vpsAutoTradeService.releaseManualBrowserFailover();
      } else {
        await vpsAutoTradeService.requestManualBrowserFailover();
      }
    } finally {
      setBusyFailover(false);
    }
  };

  const handleManualSync = async () => {
    if (onSyncNow) {
      onSyncNow();
      return;
    }
    await vpsAutoTradeService.triggerUnifiedReconciliationNow();
  };

  return (
    <div
      className={`fintech-card rounded-2xl ${compact ? 'p-3' : 'p-3.5 sm:p-4'} flex flex-col gap-2.5 ${className}`}
      aria-label="Rekonsiliasi Posisi MT5 Terpadu"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 min-w-0">
          <ShieldCheck className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
          <span className="text-[10px] font-mono-num font-bold uppercase tracking-[0.1em] text-[#737373] dark:text-[#8a8a8a] truncate">
            SINKRONISASI POSISI MT5
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`px-2 py-0.5 rounded-md border text-[9px] font-mono-num font-bold uppercase leading-tight ${executorBadge.toneClass}`}
          >
            {executorBadge.label}
          </span>
          <button
            type="button"
            onClick={() => void handleManualSync()}
            disabled={isSyncing}
            title="Sinkronkan & Rekonsiliasi Posisi Sekarang"
            aria-label="Rekonsiliasi Posisi"
            className="w-6 h-6 rounded-md fintech-pill-inactive flex items-center justify-center text-[#525252] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3 h-3 ${isSyncing ? 'animate-spin text-[#ea580c]' : ''}`} />
          </button>
        </div>
      </div>

      {/* 3 Mutual-Exclusive Position Categories */}
      <div className="grid grid-cols-3 gap-2">
        <div className="fintech-subcard rounded-xl px-2.5 py-2 min-w-0">
          <span className="text-[9px] font-mono-num uppercase text-[#737373] dark:text-[#8a8a8a] block truncate">
            Total MT5
          </span>
          <span className="text-[14px] sm:text-[15px] font-mono-num font-black tabular-nums text-[#131722] dark:text-[#e5e5e5] block mt-0.5">
            {categories.brokerTotalCount}
          </span>
          <span className="text-[9px] font-mono-num text-[#737373] dark:text-[#8a8a8a] block truncate">
            {reconciliation.accountId && reconciliation.accountId !== 'default'
              ? `#${reconciliation.accountId}`
              : 'Broker Live'}
          </span>
        </div>

        <div className="fintech-subcard rounded-xl px-2.5 py-2 min-w-0 border-[#ea580c]/25">
          <span className="text-[9px] font-mono-num uppercase text-[#ea580c] dark:text-[#fb923c] font-bold block truncate">
            Robot MasterFX
          </span>
          <span className="text-[14px] sm:text-[15px] font-mono-num font-black tabular-nums text-[#059669] dark:text-[#34d399] block mt-0.5">
            {categories.robotCount}
          </span>
          <span className="text-[9px] font-mono-num text-[#737373] dark:text-[#8a8a8a] block truncate">
            {strategyEntries.length > 0
              ? strategyEntries.map((e) => `${e.label} ${e.count}`).join(' · ')
              : 'Sub-bagian strategi'}
          </span>
        </div>

        <div className="fintech-subcard rounded-xl px-2.5 py-2 min-w-0">
          <span className="text-[9px] font-mono-num uppercase text-[#737373] dark:text-[#8a8a8a] block truncate">
            Manual / Lainnya
          </span>
          <span className="text-[14px] sm:text-[15px] font-mono-num font-black tabular-nums text-[#525252] dark:text-[#e5e5e5] block mt-0.5">
            {categories.manualCount}
          </span>
          <span className="text-[9px] font-mono-num text-[#737373] dark:text-[#8a8a8a] block truncate">
            {categories.unidentifiedCount > 0
              ? `${categories.unidentifiedCount} blm dikenal`
              : 'Non-robot'}
          </span>
        </div>
      </div>

      {/* Disconnected VPS Warning + Explicit Failover Control */}
      {(canRequestFailover || authority.failoverActive || diagnostics.discrepancyReasons.length > 0) && (
        <div className="space-y-1.5">
          {canRequestFailover && (
            <div className="rounded-xl px-3 py-2 border border-[#dc2626]/30 bg-[#dc2626]/8 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-[10px] font-sans text-[#be123c] dark:text-[#fda4af] leading-snug min-w-0">
                <strong className="block">VPS terputus — eksekutor browser tidak diaktifkan otomatis.</strong>
                <span>Gunakan failover manual hanya jika darurat untuk mencegah duplikasi order.</span>
              </div>
              <button
                type="button"
                disabled={busyFailover}
                onClick={() => void handleToggleFailover()}
                className="px-2.5 py-1.5 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-[#ffffff] text-[10px] font-mono-num font-bold uppercase whitespace-nowrap cursor-pointer shrink-0 disabled:opacity-60"
              >
                {busyFailover ? 'Mengunci...' : 'Failover Browser'}
              </button>
            </div>
          )}

          {authority.failoverActive && (
            <div className="rounded-xl px-3 py-2 border border-[#ea580c]/30 bg-[#ea580c]/8 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="text-[10px] font-sans text-[#c2410c] dark:text-[#fb923c] leading-snug min-w-0">
                <strong>Failover Manual Aktif</strong> · Lock browser aktif sementara. Saat VPS tersambung kembali, rekonsiliasi otomatis dijalankan sebelum proteksi berlanjut.
              </div>
              <button
                type="button"
                disabled={busyFailover}
                onClick={() => void handleToggleFailover()}
                className="px-2.5 py-1.5 rounded-lg fintech-pill-inactive text-[10px] font-mono-num font-bold uppercase whitespace-nowrap cursor-pointer shrink-0"
              >
                Lepas Failover
              </button>
            </div>
          )}

          {diagnostics.discrepancyReasons.length > 0 && (
            <div className="rounded-lg px-2.5 py-1.5 border border-[#f59e0b]/30 bg-[#f59e0b]/8 text-[10px] font-mono-num text-[#b45309] dark:text-[#fbbf24] flex items-start gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span className="leading-snug break-words">
                {diagnostics.discrepancyReasons[0]}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export interface SyncDiagnosticsPanelProps {
  reconciliation: UnifiedReconciliationSnapshot;
  protectionHistory?: ProtectionExecutionHistoryEntry[];
  quoteStreamStatus?: string;
  vpsWsConnected?: boolean;
  subsystems?: VpsSubsystemStatuses;
  connectionDiagnostics?: VpsConnectionDiagnostics | null;
  defaultExpanded?: boolean;
  onSyncNow?: () => void;
}

export const SyncDiagnosticsPanel: React.FC<SyncDiagnosticsPanelProps> = ({
  reconciliation,
  protectionHistory = [],
  quoteStreamStatus,
  vpsWsConnected,
  subsystems,
  connectionDiagnostics,
  defaultExpanded = false,
  onSyncNow,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [syncing, setSyncing] = useState(false);
  const { diagnostics } = reconciliation;
  const activeExecutor = reconciliation.authority?.activeExecutor ?? diagnostics.activeExecutor;
  const reconciledAfterReconnect =
    reconciliation.authority?.reconciledAfterReconnect ?? diagnostics.reconciledAfterReconnect;
  const connDiag = connectionDiagnostics ?? diagnostics.connectionDiagnostics ?? null;
  const subsys = subsystems ?? diagnostics.subsystems ?? connDiag?.subsystems ?? null;
  const wsTierState: VpsConnectionTierState =
    connDiag?.state ??
    diagnostics.connectionState ??
    (typeof vpsWsConnected === 'boolean'
      ? vpsWsConnected
        ? 'CONNECTED'
        : 'DISCONNECTED'
      : diagnostics.wsConnected
        ? 'CONNECTED'
        : 'DISCONNECTED');
  const wsConnectedFlag = wsTierState === 'CONNECTED' || wsTierState === 'DEGRADED';
  const vpsServerAlive = subsys?.vpsServerAlive ?? diagnostics.vpsConnected;
  const vpsAgentActive = subsys?.vpsAgentActive ?? diagnostics.vpsConnected;
  const mtConnectedFlag = subsys?.mtConnected ?? diagnostics.mtConnected;
  const robotActiveFlag = subsys?.robotActive ?? (activeExecutor === 'vps');

  const handleTriggerSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      if (onSyncNow) {
        onSyncNow();
      } else {
        await vpsAutoTradeService.triggerUnifiedReconciliationNow();
      }
    } finally {
      setSyncing(false);
    }
  };

  return (
    <section
      aria-label="Diagnostik Sinkronisasi MasterFX"
      className="fintech-card rounded-2xl p-4 flex flex-col gap-3"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
        >
          <Activity className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
          <div className="min-w-0">
            <span className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#737373] dark:text-[#8a8a8a] block">
              DIAGNOSTIK SINKRONISASI
            </span>
            <span className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] block truncate">
              Sync {formatSyncTime(diagnostics.lastSyncAtMs)} · MT5 {diagnostics.brokerTotalCount} · Robot {diagnostics.robotCount} · Manual {diagnostics.manualCount}
            </span>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleTriggerSync()}
            disabled={syncing}
            className="h-7 px-2.5 rounded-lg fintech-pill-inactive text-[10px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] flex items-center gap-1 cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3 h-3 ${syncing ? 'animate-spin text-[#ea580c]' : ''}`} />
            <span>Rekonsiliasi</span>
          </button>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-label={expanded ? 'Tutup diagnostik' : 'Buka diagnostik'}
            className="w-7 h-7 rounded-lg fintech-pill-inactive flex items-center justify-center text-[#525252] dark:text-[#e5e5e5] cursor-pointer"
          >
            {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="space-y-3 pt-1 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[10px] font-mono-num">
            <div className="fintech-subcard rounded-xl p-2.5">
              <span className="text-[#737373] dark:text-[#8a8a8a] uppercase block text-[9px]">
                Posisi Broker
              </span>
              <span className="font-black text-[13px] text-[#131722] dark:text-[#e5e5e5] tabular-nums">
                {diagnostics.brokerTotalCount}
              </span>
            </div>

            <div className="fintech-subcard rounded-xl p-2.5">
              <span className="text-[#737373] dark:text-[#8a8a8a] uppercase block text-[9px]">
                Posisi Robot
              </span>
              <span className="font-black text-[13px] text-[#059669] dark:text-[#34d399] tabular-nums">
                {diagnostics.robotCount}
              </span>
            </div>

            <div className="fintech-subcard rounded-xl p-2.5">
              <span className="text-[#737373] dark:text-[#8a8a8a] uppercase block text-[9px]">
                Posisi Manual
              </span>
              <span className="font-black text-[13px] text-[#525252] dark:text-[#e5e5e5] tabular-nums">
                {diagnostics.manualCount}
              </span>
            </div>

            <div className="fintech-subcard rounded-xl p-2.5">
              <span className="text-[#737373] dark:text-[#8a8a8a] uppercase block text-[9px]">
                Blm Teridentifikasi
              </span>
              <span
                className={`font-black text-[13px] tabular-nums ${
                  diagnostics.unidentifiedCount > 0
                    ? 'text-[#c2410c] dark:text-[#fb923c]'
                    : 'text-[#131722] dark:text-[#e5e5e5]'
                }`}
              >
                {diagnostics.unidentifiedCount}
              </span>
            </div>

            <div className="fintech-subcard rounded-xl p-2.5">
              <span className="text-[#737373] dark:text-[#8a8a8a] uppercase block text-[9px]">
                Duplikat Terdeteksi
              </span>
              <span
                className={`font-black text-[13px] tabular-nums ${
                  diagnostics.duplicateCount > 0
                    ? 'text-[#dc2626] dark:text-[#f87171]'
                    : 'text-[#059669] dark:text-[#34d399]'
                }`}
              >
                {diagnostics.duplicateCount}
              </span>
            </div>

            <div className="fintech-subcard rounded-xl p-2.5">
              <span className="text-[#737373] dark:text-[#8a8a8a] uppercase block text-[9px]">
                Sinkron Terakhir
              </span>
              <span className="font-bold text-[12px] text-[#131722] dark:text-[#e5e5e5] tabular-nums">
                {formatSyncTime(diagnostics.lastSyncAtMs)}
              </span>
            </div>

            <div className="fintech-subcard rounded-xl p-2.5">
              <span className="text-[#737373] dark:text-[#8a8a8a] uppercase text-[9px] flex items-center gap-1">
                <Server className="w-3 h-3" />
                VPS Server
              </span>
              <span
                className={`font-bold block mt-0.5 uppercase ${
                  vpsServerAlive
                    ? 'text-[#059669] dark:text-[#34d399]'
                    : 'text-[#dc2626] dark:text-[#f87171]'
                }`}
              >
                {vpsServerAlive ? 'Hidup' : 'Terputus'}
              </span>
            </div>

            <div className="fintech-subcard rounded-xl p-2.5">
              <span className="text-[#737373] dark:text-[#8a8a8a] uppercase text-[9px] block">
                VPS Agent
              </span>
              <span
                className={`font-bold block mt-0.5 uppercase ${
                  vpsAgentActive
                    ? 'text-[#059669] dark:text-[#34d399]'
                    : 'text-[#dc2626] dark:text-[#f87171]'
                }`}
              >
                {vpsAgentActive ? 'Aktif' : 'Nonaktif'}
              </span>
            </div>

            <div className="fintech-subcard rounded-xl p-2.5">
              <span className="text-[#737373] dark:text-[#8a8a8a] uppercase text-[9px] flex items-center gap-1">
                {wsConnectedFlag ? (
                  <Wifi className="w-3 h-3 text-[#059669]" />
                ) : (
                  <WifiOff className="w-3 h-3 text-[#c2410c]" />
                )}
                WebSocket
              </span>
              <span className={`font-bold block mt-0.5 uppercase ${getTierStateToneClass(wsTierState)}`}>
                {wsTierState}
                {quoteStreamStatus ? ` · Q:${quoteStreamStatus}` : ''}
              </span>
            </div>

            <div className="fintech-subcard rounded-xl p-2.5">
              <span className="text-[#737373] dark:text-[#8a8a8a] uppercase text-[9px] block">
                Koneksi MT5
              </span>
              <span
                className={`font-bold block mt-0.5 uppercase ${
                  mtConnectedFlag
                    ? 'text-[#059669] dark:text-[#34d399]'
                    : connDiag?.mtConnectionStatus === 'reconnecting'
                      ? 'text-[#c2410c] dark:text-[#fb923c]'
                      : 'text-[#dc2626] dark:text-[#f87171]'
                }`}
              >
                {mtConnectedFlag
                  ? 'Terhubung'
                  : connDiag?.mtConnectionStatus === 'reconnecting'
                    ? 'Reconnecting'
                    : 'Terputus'}
              </span>
            </div>

            <div className="fintech-subcard rounded-xl p-2.5">
              <span className="text-[#737373] dark:text-[#8a8a8a] uppercase text-[9px] block">
                Robot Auto-Trade
              </span>
              <span
                className={`font-bold block mt-0.5 uppercase ${
                  robotActiveFlag
                    ? 'text-[#059669] dark:text-[#34d399]'
                    : 'text-[#737373] dark:text-[#8a8a8a]'
                }`}
              >
                {robotActiveFlag ? 'Aktif 24/7' : 'Nonaktif'}
              </span>
            </div>

            <div className="fintech-subcard rounded-xl p-2.5">
              <span className="text-[#737373] dark:text-[#8a8a8a] uppercase text-[9px] flex items-center gap-1">
                <Lock className="w-3 h-3" />
                Eksekutor Aktif
              </span>
              <span className="font-bold text-[#131722] dark:text-[#e5e5e5] block mt-0.5 uppercase">
                {activeExecutor}
                {reconciledAfterReconnect ? ' · Sync OK' : ' · Rekonsiliasi'}
              </span>
            </div>
          </div>

          {connDiag && (
            <div className="space-y-2 pt-1 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
              <span className="text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                Telemetri Koneksi &amp; Heartbeat (20 dtk)
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[10px] font-mono-num">
                <div className="fintech-subcard rounded-xl p-2">
                  <span className="text-[#737373] dark:text-[#8a8a8a] uppercase block text-[9px]">
                    Heartbeat / Pong
                  </span>
                  <span className="font-bold text-[#131722] dark:text-[#e5e5e5] tabular-nums">
                    {formatSyncTime(connDiag.lastPongAtMs || connDiag.lastHeartbeatAtMs)}
                  </span>
                  {connDiag.consecutiveMissedHeartbeats > 0 && (
                    <span className="text-[9px] text-[#c2410c] dark:text-[#fb923c] block">
                      Miss {connDiag.consecutiveMissedHeartbeats}/3
                    </span>
                  )}
                </div>

                <div className="fintech-subcard rounded-xl p-2">
                  <span className="text-[#737373] dark:text-[#8a8a8a] uppercase block text-[9px]">
                    Latency &amp; Reconnect
                  </span>
                  <span className="font-bold text-[#131722] dark:text-[#e5e5e5] tabular-nums">
                    {connDiag.latencyMs !== null ? `${connDiag.latencyMs} ms` : '-'} · {connDiag.reconnectCount}x
                  </span>
                </div>

                <div className="fintech-subcard rounded-xl p-2">
                  <span className="text-[#737373] dark:text-[#8a8a8a] uppercase block text-[9px]">
                    HTTP &amp; Close Code
                  </span>
                  <span className="font-bold text-[#131722] dark:text-[#e5e5e5] tabular-nums">
                    {connDiag.httpStatus !== null ? `HTTP ${connDiag.httpStatus}` : 'HTTP -'}
                    {connDiag.wsCloseCode !== null ? ` · WS ${connDiag.wsCloseCode}` : ''}
                  </span>
                </div>
              </div>

              {connDiag.disconnectReason && (
                <div className="rounded-lg px-2.5 py-1.5 border border-[#e5e5e5] dark:border-[#2a2e39] text-[10px] font-mono-num text-[#525252] dark:text-[#e5e5e5]">
                  Alasan terakhir: <span className="font-bold">{connDiag.disconnectReason}</span>
                </div>
              )}

              {connDiag.logs.length > 0 && (
                <div className="space-y-1">
                  {connDiag.logs.slice(0, 6).map((entry, idx) => (
                    <div
                      key={`${entry.ts}_${idx}`}
                      className="fintech-subcard rounded-lg px-2.5 py-1.5 flex items-start justify-between gap-2 text-[9.5px] font-mono-num"
                    >
                      <span
                        className={`leading-snug break-words min-w-0 flex-1 ${
                          entry.level === 'error'
                            ? 'text-[#dc2626] dark:text-[#f87171]'
                            : entry.level === 'warn'
                              ? 'text-[#c2410c] dark:text-[#fb923c]'
                              : 'text-[#525252] dark:text-[#e5e5e5]'
                        }`}
                      >
                        [{entry.state}] {entry.message}
                      </span>
                      <span className="text-[#737373] dark:text-[#8a8a8a] shrink-0 tabular-nums">
                        {formatSyncTime(entry.ts)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {diagnostics.discrepancyReasons.length > 0 ? (
            <div className="rounded-xl p-2.5 border border-[#f59e0b]/30 bg-[#f59e0b]/8 space-y-1 text-[10px] font-mono-num text-[#b45309] dark:text-[#fbbf24]">
              <span className="font-bold uppercase text-[9.5px] block">
                Catatan Selisih / Peringatan
              </span>
              {diagnostics.discrepancyReasons.map((reason, idx) => (
                <div key={idx} className="leading-snug break-words">
                  • {reason}
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xl p-2.5 border border-[#059669]/25 bg-[#059669]/8 text-[10px] font-mono-num text-[#059669] dark:text-[#34d399] flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>Seluruh data posisi MT5, Robot, Filter Proteksi, dan VPS konsisten.</span>
            </div>
          )}

          {protectionHistory.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-[#f0f0f0] dark:border-[#2a2e39]">
              <span className="text-[9.5px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a] block">
                Riwayat Eksekusi Proteksi ({protectionHistory.length})
              </span>
              {protectionHistory.slice(0, 6).map((item) => (
                <div
                  key={item.idempotencyKey}
                  className="fintech-subcard rounded-xl px-2.5 py-2 flex items-start justify-between gap-2 text-[10px] font-mono-num"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-[#131722] dark:text-[#e5e5e5] uppercase">
                      {item.protectionType.replace(/_/g, ' ')}
                      {item.strategyKey ? ` · ${item.strategyKey}` : ''}
                    </div>
                    <div className="text-[#737373] dark:text-[#8a8a8a] leading-snug break-words mt-0.5">
                      {item.note ||
                        `${item.verifiedClosedTickets.length}/${item.ticketList.length} tiket ditutup${
                          typeof item.totalPips === 'number'
                            ? ` (${item.totalPips.toFixed(1)}p)`
                            : ''
                        }`}
                    </div>
                  </div>
                  <span
                    className={`px-1.5 py-0.5 rounded border text-[8.5px] font-bold uppercase shrink-0 ${
                      item.status === 'verified_closed'
                        ? 'fintech-badge-green'
                        : item.status === 'failed'
                          ? 'fintech-badge-red'
                          : 'border-[#ea580c]/30 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]'
                    }`}
                  >
                    {item.status === 'verified_closed'
                      ? 'Terverifikasi'
                      : item.status === 'partial'
                        ? 'Sebagian'
                        : item.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
