import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Cpu,
  Database,
  Eye,
  EyeOff,
  Gauge,
  Globe,
  HardDrive,
  KeyRound,
  Power,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  Trash2,
  Wifi,
  X,
} from 'lucide-react';
import {
  EXPECTED_VPS_WORKER_BUILD_VERSION,
  SavedVpsProfile,
  VpsConnectionProfile,
  VpsWorkerStatus,
} from '../types';
import { MetaTraderIcon } from './MetaTraderIcon';
import { journalService } from '../services/journalService';
import { vpsAutoTradeService, VpsServiceSnapshot } from '../services/vpsAutoTradeService';
import { vpsShopApi } from '../services/vpsShopService';
import { vpsStreamService, VpsStreamMode } from '../services/vpsStreamService';
import { BTN_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import { VpsTerminalPanel } from './VpsTerminalPanel';
import { VpsRackFaceplate } from './VpsRackFaceplate';
import { SkeletonBox, SkeletonLine, VpsStatusGridSkeleton, VpsTelemetrySkeleton } from './SkeletonLoader';

import type { VpsShopConnectPrefill } from '../types/vpsShop';

interface VpsSettingsPageProps {
  connectPrefill?: VpsShopConnectPrefill | null;
  onClearConnectPrefill?: () => void;
  onOpenMetaTraderConnect?: () => void;
}

type VpsTabMode = 'ssh' | 'token';

function formatUptime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return 'Baru aktif';
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}h ${h}j`;
  if (h > 0) return `${h}j ${m}m`;
  if (m > 0) return `${m}m`;
  return `${sec} dtk`;
}

function formatTimeAgo(ms: number | null | undefined, emptyLabel = 'Belum ada'): string {
  if (!ms || !Number.isFinite(ms)) return emptyLabel;
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 15) return 'Baru saja';
  if (diffSec < 60) return `${diffSec} dtk lalu`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min} mnt lalu`;
  const hr = Math.floor(min / 60);
  return `${hr} jam lalu`;
}

function formatConnectionLabel(
  status?: 'connected' | 'disconnected' | 'reconnecting',
  backoffSec?: number | null
): { text: string; tone: 'green' | 'amber' | 'red' } {
  if (status === 'connected') return { text: 'Connected', tone: 'green' };
  if (status === 'reconnecting') {
    return {
      text: backoffSec && backoffSec > 0 ? `Reconnecting (${backoffSec}s)` : 'Reconnecting',
      tone: 'amber',
    };
  }
  return { text: 'Disconnected', tone: 'red' };
}

function toneClass(tone: 'green' | 'amber' | 'red' | 'muted'): string {
  if (tone === 'green') return 'text-[#059669] dark:text-[#34d399]';
  if (tone === 'amber') return 'text-[#c2410c] dark:text-[#fb923c]';
  if (tone === 'red') return 'text-[#dc2626] dark:text-[#f87171]';
  return 'text-[#737373] dark:text-[#8a8a8a]';
}

function formatLogTime(ms: number): string {
  const date = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const day = String(date.getDate()).padStart(2, '0');
  const mon = months[date.getMonth()] || 'Jan';
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${day} ${mon} ${hh}:${mm}`;
}

function formatExpiryDateFull(ms: number): string {
  const date = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const day = String(date.getDate()).padStart(2, '0');
  const mon = months[date.getMonth()] || 'Jan';
  const year = date.getFullYear();
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${day} ${mon} ${year} · ${hh}:${mm}`;
}

function toDateInputValue(ms: number): string {
  const date = new Date(ms);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateInputToExpiryMs(dateStr: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const target = new Date(year, month, day, 23, 59, 0, 0);
  const ms = target.getTime();
  return Number.isFinite(ms) ? ms : null;
}

function formatRemainingVpsTime(
  expiresAtMs: number | null | undefined,
  nowMs: number
): {
  label: string;
  sublabel: string;
  tone: 'unset' | 'ok' | 'warn' | 'expired';
  badge: string;
} {
  if (!expiresAtMs || !Number.isFinite(expiresAtMs) || expiresAtMs <= 0) {
    return {
      label: 'Belum diatur',
      sublabel: 'Atur masa sewa untuk pantau sisa waktu VPS',
      tone: 'unset',
      badge: 'Opsional',
    };
  }

  const diffMs = expiresAtMs - nowMs;
  const expDateStr = formatExpiryDateFull(expiresAtMs);

  if (diffMs <= 0) {
    return {
      label: 'Masa Aktif Habis',
      sublabel: `Berakhir ${expDateStr}`,
      tone: 'expired',
      badge: 'Kedaluwarsa',
    };
  }

  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  let label = '';
  if (days >= 1) {
    label = `${days} Hari ${hours} Jam ${mins} Mnt`;
  } else if (hours >= 1) {
    label = `${hours} Jam ${mins} Mnt ${secs} Dtk`;
  } else if (mins >= 1) {
    label = `${mins} Mnt ${secs} Dtk`;
  } else {
    label = `${secs} Dtk`;
  }

  const tone: 'ok' | 'warn' | 'expired' =
    diffMs <= 24 * 3600_000 ? 'expired' : diffMs <= 3 * 24 * 3600_000 ? 'warn' : 'ok';
  const badge =
    diffMs <= 24 * 3600_000
      ? '< 24 Jam'
      : diffMs <= 3 * 24 * 3600_000
        ? 'Segera Habis'
        : 'Aktif';

  return {
    label,
    sublabel: `Berakhir ${expDateStr}`,
    tone,
    badge,
  };
}

function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return '-';
  }
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb >= 100 ? Math.round(kb) : kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  if (gb < 1024) return `${gb >= 100 ? Math.round(gb) : gb.toFixed(2)} GB`;
  const tb = gb / 1024;
  return `${tb.toFixed(2)} TB`;
}

function formatShortDate(ms: number): string {
  const date = new Date(ms);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const day = String(date.getDate()).padStart(2, '0');
  const mon = months[date.getMonth()] || 'Jan';
  const year = date.getFullYear();
  return `${day} ${mon} ${year}`;
}

interface EffectiveVpsSchedule {
  targetExpiresAtMs: number | null;
  source: 'manual' | 'auto' | 'unset';
  cycleDays: number;
  anchorMs: number | null;
  anchorLabel: string;
  remainingPct: number | null;
}

function resolveEffectiveVpsSchedule(
  profile: VpsConnectionProfile | null | undefined,
  status: VpsWorkerStatus | null | undefined,
  nowMs: number
): EffectiveVpsSchedule {
  const cycleRaw = profile?.billingCycleDays ?? status?.billingCycleDays ?? 30;
  const cycleDays =
    typeof cycleRaw === 'number' && Number.isFinite(cycleRaw) && cycleRaw >= 1
      ? Math.min(3650, Math.round(cycleRaw))
      : 30;
  const cycleMs = cycleDays * 86400_000;

  const manualRaw = profile?.expiresAtMs ?? status?.expiresAtMs ?? null;
  const manualExpiresAtMs =
    typeof manualRaw === 'number' && Number.isFinite(manualRaw) && manualRaw > 0
      ? Math.round(manualRaw)
      : null;

  const osInstalled =
    status?.systemTelemetry?.osInstalledAtMs ?? profile?.osInstalledAtMs ?? null;
  const workerFirstStarted =
    status?.workerFirstStartedAtMs ??
    status?.systemTelemetry?.workerFirstStartedAtMs ??
    profile?.workerFirstStartedAtMs ??
    null;
  const provisionedAt =
    typeof profile?.provisionedAtMs === 'number' && profile.provisionedAtMs > 0
      ? profile.provisionedAtMs
      : null;

  let anchorMs: number | null = null;
  let anchorLabel = '';
  if (osInstalled && Number.isFinite(osInstalled) && osInstalled > 0) {
    anchorMs = osInstalled;
    anchorLabel = 'OS VPS';
  } else if (workerFirstStarted && Number.isFinite(workerFirstStarted) && workerFirstStarted > 0) {
    anchorMs = workerFirstStarted;
    anchorLabel = 'Agen VPS';
  } else if (provisionedAt && Number.isFinite(provisionedAt) && provisionedAt > 0) {
    anchorMs = provisionedAt;
    anchorLabel = 'Awal Koneksi';
  }

  if (manualExpiresAtMs) {
    const remainingMs = Math.max(0, manualExpiresAtMs - nowMs);
    const remainingPct = Math.max(0, Math.min(100, Math.round((remainingMs / cycleMs) * 1000) / 10));
    return {
      targetExpiresAtMs: manualExpiresAtMs,
      source: 'manual',
      cycleDays,
      anchorMs,
      anchorLabel,
      remainingPct,
    };
  }

  if (anchorMs) {
    const periodsPassed = Math.max(0, Math.floor((nowMs - anchorMs) / cycleMs));
    const cycleStartMs = anchorMs + periodsPassed * cycleMs;
    const targetExpiresAtMs = cycleStartMs + cycleMs;
    const remainingMs = Math.max(0, targetExpiresAtMs - nowMs);
    const remainingPct = Math.max(0, Math.min(100, Math.round((remainingMs / cycleMs) * 1000) / 10));
    return {
      targetExpiresAtMs,
      source: 'auto',
      cycleDays,
      anchorMs,
      anchorLabel,
      remainingPct,
    };
  }

  return {
    targetExpiresAtMs: null,
    source: 'unset',
    cycleDays,
    anchorMs: null,
    anchorLabel: '',
    remainingPct: null,
  };
}

function sanitizeEngineDetail(detail?: string | null): string {
  if (!detail) return 'Analisis terpusat di server VPS';
  return detail
    .replace(/\bBiQuote\s*WS\b/gi, 'Feed Harga Live')
    .replace(/\bBiQuote\b/gi, 'Feed Live')
    .replace(/\bTradingView\b/gi, 'Market Feed');
}

export const VpsSettingsPage: React.FC<VpsSettingsPageProps> = ({
  connectPrefill,
  onClearConnectPrefill,
  onOpenMetaTraderConnect,
}) => {
  const [vpsSnap, setVpsSnap] = useState<VpsServiceSnapshot>(() => vpsAutoTradeService.getSnapshot());
  const [tab, setTab] = useState<VpsTabMode>('ssh');
  const [showTerminal, setShowTerminal] = useState<boolean>(false);
  const sshPasswordInputRef = React.useRef<HTMLInputElement | null>(null);
  const tokenInputRef = React.useRef<HTMLInputElement | null>(null);

  // SSH fields (password is NEVER persisted)
  const [host, setHost] = useState(
    () => connectPrefill?.host || vpsAutoTradeService.getSnapshot().profile?.host || ''
  );
  const [sshPort, setSshPort] = useState(() =>
    String(connectPrefill?.sshPort || vpsAutoTradeService.getSnapshot().profile?.sshPort || 22)
  );
  const [username, setUsername] = useState(
    () => connectPrefill?.username || vpsAutoTradeService.getSnapshot().profile?.username || 'root'
  );
  const [sshPassword, setSshPassword] = useState('');
  const [showSshPassword, setShowSshPassword] = useState(false);
  const [agentPort, setAgentPort] = useState(() =>
    String(connectPrefill?.agentPort || vpsAutoTradeService.getSnapshot().profile?.agentPort || 3847)
  );

  // Agent Token fields
  const [tokenInput, setTokenInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [dismissedVpsError, setDismissedVpsError] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [copiedSsh, setCopiedSsh] = useState(false);
  const [copiedManualCmd, setCopiedManualCmd] = useState(false);
  const [resetRootPassword, setResetRootPassword] = useState('');
  const [showResetRootPassword, setShowResetRootPassword] = useState(false);
  const [isResettingRootPw, setIsResettingRootPw] = useState(false);
  const [showConnectionEditor, setShowConnectionEditor] = useState(() => Boolean(connectPrefill));

  // Saved VPS inline SSH reconnect state (when external agent port is blocked by firewall/NAT)
  const [reconnectingSavedId, setReconnectingSavedId] = useState<string | null>(null);
  const [inlineSshSavedId, setInlineSshSavedId] = useState<string | null>(null);
  const [inlineSshPassword, setInlineSshPassword] = useState('');
  const [inlineSshAgentPort, setInlineSshAgentPort] = useState('3847');
  const [showInlineSshPassword, setShowInlineSshPassword] = useState(false);
  const [inlineSshError, setInlineSshError] = useState<string | null>(null);

  // VPS Remaining Time / Expiry state
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showExpiryEditor, setShowExpiryEditor] = useState(false);
  const [expiryDaysInput, setExpiryDaysInput] = useState('30');
  const [expiryDateInput, setExpiryDateInput] = useState(() =>
    toDateInputValue(Date.now() + 30 * 86400_000)
  );
  const [selectedCycleDays, setSelectedCycleDays] = useState<number>(30);
  const [setupExpiryDays, setSetupExpiryDays] = useState('');


  // MetaTrader readiness state
  const [mtState, setMtState] = useState(() => ({
    session: journalService.getSession(),
    summary: journalService.getLatestSummary(),
    savedCreds: journalService.getSavedCredentials(),
  }));

  // Live VPS WebSocket Stream state (only used when Remote VPS is connected)
  const [streamState, setStreamState] = useState<{
    connected: boolean;
    mode: VpsStreamMode;
  }>(() => ({
    connected: vpsStreamService.isConnected(),
    mode: vpsStreamService.getMode(),
  }));

  useEffect(() => {
    const unsubVps = vpsAutoTradeService.subscribe((next) => {
      setVpsSnap(next);
      if (!next.error) {
        setDismissedVpsError(null);
      }
      if (!next.profile) {
        setShowTerminal(false);
      }
    });
    const unsubStream = vpsStreamService.onConnectionChange((connected, mode) => {
      setStreamState({ connected, mode });
    });
    const prof = vpsAutoTradeService.getSnapshot().profile;
    if (prof && !connectPrefill) {
      setHost(prof.host);
      setSshPort(String(prof.sshPort || 22));
      setUsername(prof.username || 'root');
      setAgentPort(String(prof.agentPort || 3847));
    }
    void vpsAutoTradeService.refreshStatus(true);
    const unsubMt = journalService.subscribeState(() => {
      setMtState({
        session: journalService.getSession(),
        summary: journalService.getLatestSummary(),
        savedCreds: journalService.getSavedCredentials(),
      });
    });
    return () => {
      unsubVps();
      unsubStream();
      unsubMt();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!connectPrefill) return;
    setTab('ssh');
    setShowConnectionEditor(true);
    setHost(connectPrefill.host);
    setSshPort(String(connectPrefill.sshPort || 22));
    setUsername(connectPrefill.username || 'root');
    setAgentPort(String(connectPrefill.agentPort || 3847));
    setSshPassword('');
    if (connectPrefill.billingCycleDays && connectPrefill.billingCycleDays > 0) {
      setSetupExpiryDays(String(connectPrefill.billingCycleDays));
    }
    setFormError(null);
    if (!connectPrefill.hasSavedPassword) {
      const t = window.setTimeout(() => {
        sshPasswordInputRef.current?.focus();
      }, 120);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [connectPrefill]);

  const effectiveSchedule = resolveEffectiveVpsSchedule(vpsSnap.profile, vpsSnap.status, nowMs);
  const effectiveExpiresAtMs = effectiveSchedule.targetExpiresAtMs;

  useEffect(() => {
    const remainingMs = effectiveExpiresAtMs ? effectiveExpiresAtMs - Date.now() : null;
    const intervalMs =
      remainingMs !== null && remainingMs > 0 && remainingMs < 86_400_000 ? 1000 : 15_000;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, intervalMs);
    return () => {
      window.clearInterval(id);
    };
  }, [effectiveExpiresAtMs]);

  const isBusy = vpsSnap.isProvisioning;
  const isConnected = Boolean(vpsSnap.profile);
  const isMtConnected = Boolean(mtState.session);
  const isMtInvestor = Boolean(
    mtState.session && (mtState.summary?.isInvestor ?? mtState.session.isInvestor) === true
  );
  const hasMtMasterPassword = Boolean(mtState.savedCreds?.password);
  const isMtReadyForVps = isMtConnected && !isMtInvestor && hasMtMasterPassword;

  const parseSetupSchedule = (): { expiresAtMs?: number; billingCycleDays?: number } => {
    const trimmed = setupExpiryDays.trim();
    if (!trimmed) return {};
    const days = Number(trimmed);
    if (!Number.isFinite(days) || days <= 0) return {};
    const roundedDays = Math.min(3650, Math.max(1, Math.round(days)));
    return {
      expiresAtMs: Date.now() + roundedDays * 86400_000,
      billingCycleDays: roundedDays,
    };
  };

  const cleanFormHost = host.trim();
  const parsedFormSshPort = parseInt(sshPort, 10) || 22;
  const cleanFormUser = username.trim() || 'root';
  const usesShopOrderConnect = Boolean(
    connectPrefill?.orderId &&
      cleanFormHost === connectPrefill.host &&
      parsedFormSshPort === (connectPrefill.sshPort || 22) &&
      cleanFormUser === (connectPrefill.username || 'root')
  );
  const canSkipPasswordForOrder = Boolean(
    tab === 'ssh' && usesShopOrderConnect && connectPrefill?.hasSavedPassword
  );

  const openEditorForActiveProfile = (presetAgentPort?: number) => {
    const prof = vpsSnap.profile;
    if (!prof) return;
    setTab('ssh');
    setHost(prof.host);
    setSshPort(String(prof.sshPort || 22));
    setUsername(prof.username || 'root');
    setAgentPort(String(presetAgentPort ?? prof.agentPort ?? 3847));
    setSshPassword('');
    setFormError(null);
    setShowConnectionEditor(true);
    window.setTimeout(() => {
      sshPasswordInputRef.current?.focus();
    }, 120);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setDismissedVpsError(null);

    const cleanHost = host.trim();
    const parsedAgentPort = parseInt(agentPort, 10) || 3847;
    if (!cleanHost) {
      setFormError('Masukkan IP Publik atau hostname VPS Anda.');
      return;
    }
    const isDomainHost =
      Boolean(cleanHost) &&
      !/^\d{1,3}(\.\d{1,3}){3}$/.test(cleanHost) &&
      !cleanHost.includes(':');
    const isValidAgentPort =
      (parsedAgentPort >= 1024 && parsedAgentPort <= 65535) ||
      (tab === 'token' && isDomainHost && parsedAgentPort === 443);
    if (!isValidAgentPort) {
      setFormError('Port Agen VPS harus antara 1024 sampai 65535 (atau 443 untuk koneksi HTTPS).');
      return;
    }

    const setupSchedule = parseSetupSchedule();

    if (tab === 'ssh') {
      const parsedSshPort = parseInt(sshPort, 10) || 22;
      const cleanUser = username.trim() || 'root';
      if (parsedSshPort < 1 || parsedSshPort > 65535) {
        setFormError('Port SSH harus antara 1 sampai 65535.');
        return;
      }
      if (parsedAgentPort === parsedSshPort) {
        setFormError(
          `Port Agen (${parsedAgentPort}) tidak boleh sama dengan Port SSH (${parsedSshPort}). Gunakan port terbuka lain.`
        );
        return;
      }
      if (!sshPassword && !canSkipPasswordForOrder) {
        setFormError('Masukkan Password SSH VPS Anda.');
        return;
      }
      const res = usesShopOrderConnect && connectPrefill?.orderId
        ? await vpsAutoTradeService.connectFromShopOrder({
            orderId: connectPrefill.orderId,
            agentPort: parsedAgentPort,
            ...(sshPassword ? { password: sshPassword } : {}),
            expiresAtMs: setupSchedule.expiresAtMs ?? connectPrefill.expiresAtMs,
            billingCycleDays: setupSchedule.billingCycleDays ?? connectPrefill.billingCycleDays,
          })
        : await vpsAutoTradeService.provisionWithSsh({
            host: cleanHost,
            sshPort: parsedSshPort,
            fallbackHost: connectPrefill?.publicIpv6 || null,
            fallbackPort: 22,
            username: cleanUser,
            password: sshPassword,
            agentPort: parsedAgentPort,
            expiresAtMs: setupSchedule.expiresAtMs,
            billingCycleDays: setupSchedule.billingCycleDays,
          });
      setSshPassword('');
      if (!res.success) {
        setFormError(res.error || 'Gagal memasang agen Auto-Trade di VPS.');
      } else {
        setSetupExpiryDays('');
        setShowConnectionEditor(false);
        onClearConnectPrefill?.();
      }
      return;
    }

    if (!tokenInput.trim()) {
      setFormError('Masukkan Token Agen VPS untuk menyambungkan ulang.');
      return;
    }
    const res = await vpsAutoTradeService.connectWithToken({
      host: cleanHost,
      agentPort: parsedAgentPort,
      agentToken: tokenInput.trim(),
      expiresAtMs: setupSchedule.expiresAtMs,
      billingCycleDays: setupSchedule.billingCycleDays,
    });
    if (!res.success) {
      setFormError(res.error || 'Gagal terhubung ke agen VPS.');
    } else {
      setSetupExpiryDays('');
      setShowConnectionEditor(false);
      onClearConnectPrefill?.();
    }
  };

  const handleResetPasswordAndConnect = async () => {
    const orderId = connectPrefill?.orderId;
    if (!orderId) return;
    const nextPw = resetRootPassword;
    if (nextPw.length < 8) {
      setFormError('Password root baru minimal 8 karakter.');
      return;
    }
    const parsedAgentPort = Math.max(
      1024,
      Math.min(65535, parseInt(agentPort, 10) || connectPrefill.agentPort || 3847)
    );
    const setupSchedule = parseSetupSchedule();
    setIsResettingRootPw(true);
    setFormError(null);
    if (vpsSnap.error) {
      setDismissedVpsError(vpsSnap.error);
    }
    vpsAutoTradeService.clearError();
    try {
      await vpsShopApi.resetPassword(orderId, nextPw);
      setResetRootPassword('');
      const res = await vpsAutoTradeService.connectFromShopOrder({
        orderId,
        agentPort: parsedAgentPort,
        password: nextPw,
        expiresAtMs: setupSchedule.expiresAtMs ?? connectPrefill.expiresAtMs,
        billingCycleDays: setupSchedule.billingCycleDays ?? connectPrefill.billingCycleDays,
      });
      if (!res.success) {
        setFormError(res.error || 'Gagal menghubungkan VPS setelah reset password.');
      } else {
        setSshPassword('');
        setSetupExpiryDays('');
        setShowConnectionEditor(false);
        onClearConnectPrefill?.();
      }
    } catch (err: any) {
      setFormError(err?.message || 'Gagal mengganti password root VPS.');
    } finally {
      setIsResettingRootPw(false);
    }
  };

  const handleToggleExpiryEditor = () => {
    if (!showExpiryEditor) {
      const baseMs =
        effectiveSchedule.targetExpiresAtMs && effectiveSchedule.targetExpiresAtMs > Date.now()
          ? effectiveSchedule.targetExpiresAtMs
          : Date.now() + effectiveSchedule.cycleDays * 86400_000;
      const daysLeft = Math.max(1, Math.ceil((baseMs - Date.now()) / 86400_000));
      setExpiryDaysInput(String(daysLeft));
      setExpiryDateInput(toDateInputValue(baseMs));
      setSelectedCycleDays(effectiveSchedule.cycleDays);
    }
    setShowExpiryEditor((prev) => !prev);
  };

  const handleSelectPresetDays = (days: number) => {
    setSelectedCycleDays(days);
    setExpiryDaysInput(String(days));
    setExpiryDateInput(toDateInputValue(Date.now() + days * 86400_000));
  };

  const handleExtendDays = (addDays: number) => {
    const currentTarget = effectiveSchedule.targetExpiresAtMs;
    const baseMs =
      currentTarget && currentTarget > Date.now() ? currentTarget : Date.now();
    const nextMs = baseMs + addDays * 86400_000;
    const totalDays = Math.max(1, Math.ceil((nextMs - Date.now()) / 86400_000));
    setExpiryDaysInput(String(totalDays));
    setExpiryDateInput(toDateInputValue(nextMs));
  };

  const handleExpiryDaysChange = (val: string) => {
    setExpiryDaysInput(val);
    const num = Number(val);
    if (Number.isFinite(num) && num > 0) {
      setExpiryDateInput(toDateInputValue(Date.now() + num * 86400_000));
    }
  };

  const handleExpiryDateChange = (val: string) => {
    setExpiryDateInput(val);
    const parsed = parseDateInputToExpiryMs(val);
    if (parsed && parsed > Date.now()) {
      const days = Math.max(1, Math.ceil((parsed - Date.now()) / 86400_000));
      setExpiryDaysInput(String(days));
    }
  };

  const handleSaveExpiry = async () => {
    const parsedFromDate = parseDateInputToExpiryMs(expiryDateInput);
    const numDays = Number(expiryDaysInput);
    let targetMs: number | null = null;
    if (Number.isFinite(numDays) && numDays > 0) {
      const expectedDateStr = toDateInputValue(Date.now() + numDays * 86400_000);
      if (parsedFromDate && expiryDateInput !== expectedDateStr) {
        targetMs = parsedFromDate;
      } else {
        targetMs = Date.now() + Math.round(numDays * 86400_000);
      }
    } else if (parsedFromDate) {
      targetMs = parsedFromDate;
    }
    if (!targetMs) return;
    await vpsAutoTradeService.setVpsSchedule({
      expiresAtMs: targetMs,
      billingCycleDays: selectedCycleDays,
    });
    setNowMs(Date.now());
    setShowExpiryEditor(false);
  };

  const handleResetToVpsAnchor = async () => {
    await vpsAutoTradeService.setVpsSchedule({
      expiresAtMs: null,
      billingCycleDays: selectedCycleDays,
    });
    setNowMs(Date.now());
    setShowExpiryEditor(false);
  };


  const handleCopyToken = async () => {
    if (!vpsSnap.profile?.agentToken) return;
    try {
      await navigator.clipboard.writeText(vpsSnap.profile.agentToken);
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopySshCommand = async () => {
    const prof = vpsSnap.profile;
    if (!prof?.host) return;
    const cmd =
      Number(prof.sshPort || 22) !== 22
        ? `ssh -p ${prof.sshPort} ${prof.username || 'root'}@${prof.host}`
        : `ssh ${prof.username || 'root'}@${prof.host}`;
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedSsh(true);
      setTimeout(() => setCopiedSsh(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleQuickReconnectSaved = async (saved: SavedVpsProfile) => {
    setFormError(null);
    setInlineSshError(null);
    setDismissedVpsError(null);
    setReconnectingSavedId(saved.id);
    setHost(saved.host);
    setSshPort(String(saved.sshPort || 22));
    setUsername(saved.username || 'root');
    setAgentPort(String(saved.agentPort || 3847));
    setSshPassword('');
    try {
      const res = await vpsAutoTradeService.reconnectSavedProfile(saved);
      if (res.success) {
        setInlineSshSavedId(null);
        setInlineSshPassword('');
        setInlineSshError(null);
        return;
      }
      if (res.unreachableExternally) {
        vpsAutoTradeService.clearError();
        setFormError(null);
        setTab('ssh');
        setInlineSshSavedId(saved.id);
        setInlineSshAgentPort(String(saved.agentPort || 3847));
        setInlineSshPassword('');
        setShowInlineSshPassword(false);
        setInlineSshError(null);
        return;
      }
      setFormError(res.error || 'Gagal terhubung kembali ke server VPS.');
    } finally {
      setReconnectingSavedId(null);
    }
  };

  const handleSubmitInlineSshReconnect = async (
    saved: SavedVpsProfile,
    e: React.FormEvent
  ) => {
    e.preventDefault();
    setInlineSshError(null);
    setFormError(null);
    setDismissedVpsError(null);
    vpsAutoTradeService.clearError();

    if (!inlineSshPassword) {
      setInlineSshError('Masukkan Password SSH VPS Anda.');
      return;
    }
    const parsedAgentPort = parseInt(inlineSshAgentPort, 10) || saved.agentPort || 3847;
    if (parsedAgentPort < 1024 || parsedAgentPort > 65535) {
      setInlineSshError('Port Agen VPS harus antara 1024 sampai 65535.');
      return;
    }

    const res = await vpsAutoTradeService.reconnectSavedProfileWithSsh(
      saved,
      inlineSshPassword,
      parsedAgentPort
    );
    setInlineSshPassword('');
    if (res.success) {
      setInlineSshSavedId(null);
      setInlineSshError(null);
      setFormError(null);
    } else {
      setInlineSshError(res.error || 'Gagal menyambungkan ulang via SSH.');
    }
  };

  const handleRemoveSavedVps = (saved: SavedVpsProfile) => {
    if (inlineSshSavedId === saved.id) {
      setInlineSshSavedId(null);
      setInlineSshPassword('');
      setInlineSshError(null);
    }
    vpsAutoTradeService.removeSavedProfile(saved.id);
  };

  const activeVpsError =
    vpsSnap.error && vpsSnap.error !== dismissedVpsError ? vpsSnap.error : null;
  const displayError = formError || activeVpsError;

  const renderSavedVpsCard = () => {
    if (vpsSnap.savedProfiles.length === 0) return null;

    return (
      <section
        aria-label="VPS Tersimpan"
        className="fintech-card rounded-2xl p-4 flex flex-col gap-3"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
            <span className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#737373] dark:text-[#8a8a8a]">
              VPS TERSIMPAN ({vpsSnap.savedProfiles.length})
            </span>
          </div>
          <span className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
            1-tap sambungkan
          </span>
        </div>

        <div className="space-y-2">
          {vpsSnap.savedProfiles.map((saved) => {
            const isCurrent = Boolean(
              vpsSnap.profile &&
                vpsSnap.profile.host === saved.host &&
                vpsSnap.profile.agentPort === saved.agentPort
            );
            const savedSchedule = resolveEffectiveVpsSchedule(
              saved,
              isCurrent ? vpsSnap.status : null,
              nowMs
            );
            const remaining = savedSchedule.targetExpiresAtMs
              ? formatRemainingVpsTime(savedSchedule.targetExpiresAtMs, nowMs)
              : null;
            const hostSummary =
              saved.hostInfo?.isp || saved.hostInfo?.org || saved.hostInfo?.country || null;

            return (
              <div
                key={saved.id}
                className="p-3 fintech-subcard rounded-xl flex flex-col gap-2.5"
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-black font-mono-num uppercase fintech-badge shrink-0">
                        VPS
                      </span>
                      <span className="text-[13px] font-black font-mono-num text-[#131722] dark:text-[#e5e5e5] truncate">
                        {saved.host}
                      </span>
                    </div>
                    {isCurrent && (
                      <span className="px-2 py-0.5 rounded-lg border fintech-badge-green text-[9.5px] font-mono-num font-bold uppercase shrink-0 whitespace-nowrap">
                        Aktif
                      </span>
                    )}
                  </div>

                  {(saved.lastMtAccountNumber || remaining) && (
                    <div className="flex items-baseline justify-between gap-x-3 gap-y-0.5 flex-wrap text-[11px] font-bold font-mono-num tabular-nums">
                      {saved.lastMtAccountNumber ? (
                        <span className="text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap">
                          MT #{saved.lastMtAccountNumber}
                        </span>
                      ) : (
                        <span />
                      )}
                      {remaining && (
                        <span
                          className={
                            remaining.tone === 'expired'
                              ? 'text-[#be123c] dark:text-[#fda4af] whitespace-nowrap'
                              : remaining.tone === 'warn'
                                ? 'text-[#ea580c] dark:text-[#fb923c] whitespace-nowrap'
                                : 'text-[#059669] dark:text-[#34d399] whitespace-nowrap'
                          }
                        >
                          {savedSchedule.source === 'auto' ? 'Est. ' : ''}Sisa {remaining.label}
                        </span>
                      )}
                    </div>
                  )}

                  <p className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] leading-snug break-words">
                    {saved.username}@{saved.host} · Agen {saved.agentPort} · SSH {saved.sshPort}
                    {hostSummary ? ` · ${hostSummary}` : ''}
                    {saved.reachableExternally === false && !isCurrent && (
                      <span className="text-[#c2410c] dark:text-[#fb923c] font-bold">
                        {' '}
                        · Via SSH
                      </span>
                    )}
                  </p>
                </div>

                {isCurrent ? (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleRemoveSavedVps(saved)}
                    className="w-full h-8 px-3 rounded-lg fintech-pill-inactive text-[10.5px] font-mono-num font-bold text-[#737373] hover:text-[#dc2626] dark:text-[#8a8a8a] dark:hover:text-[#f87171] flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Hapus dari Daftar Tersimpan</span>
                  </button>
                ) : inlineSshSavedId === saved.id ? (
                  <form
                    onSubmit={(e) => void handleSubmitInlineSshReconnect(saved, e)}
                    className="pt-2.5 border-t border-[#e5e5e5] dark:border-[#2a2e39] space-y-2.5"
                  >
                    <div className="p-2.5 rounded-xl bg-[#ea580c]/10 border border-[#ea580c]/30 text-[10.5px] text-[#525252] dark:text-[#e5e5e5] leading-snug">
                      <span className="font-bold text-[#c2410c] dark:text-[#fb923c] block mb-0.5">
                        Port Agen {saved.agentPort} tertutup firewall / NAT provider
                      </span>
                      Masukkan Password SSH untuk menyambungkan ulang{' '}
                      <span className="font-mono-num font-bold">
                        {saved.username}@{saved.host}:{saved.sshPort}
                      </span>
                      , atau ubah Port Agen ke port NAT yang terbuka agar selanjutnya bisa 1-tap.
                    </div>

                    {inlineSshError && (
                      <div className="p-2 rounded-lg fintech-badge-red text-[10.5px] text-[#dc2626] dark:text-[#f87171] font-medium break-words">
                        {inlineSshError}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div className="sm:col-span-2">
                        <label className="block text-[9.5px] font-mono-num font-bold uppercase text-[#737373] dark:text-[#8a8a8a] mb-1">
                          Password SSH ({saved.username})
                        </label>
                        <div className="relative">
                          <input
                            type={showInlineSshPassword ? 'text' : 'password'}
                            required
                            autoFocus
                            value={inlineSshPassword}
                            onChange={(e) => setInlineSshPassword(e.target.value)}
                            placeholder={`Password SSH port ${saved.sshPort}`}
                            className="w-full h-9 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-3 pr-9 rounded-lg text-xs text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
                          />
                          <button
                            type="button"
                            onClick={() => setShowInlineSshPassword((prev) => !prev)}
                            className="absolute right-2.5 top-2 text-[#737373] hover:text-[#131722] dark:text-[#8a8a8a] dark:hover:text-[#e5e5e5] cursor-pointer p-0.5"
                            aria-label={
                              showInlineSshPassword ? 'Sembunyikan password' : 'Tampilkan password'
                            }
                          >
                            {showInlineSshPassword ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[9.5px] font-mono-num font-bold uppercase text-[#737373] dark:text-[#8a8a8a] mb-1">
                          Port Agen
                        </label>
                        <input
                          type="number"
                          min={1024}
                          max={65535}
                          required
                          value={inlineSshAgentPort}
                          onChange={(e) => setInlineSshAgentPort(e.target.value)}
                          placeholder="3847"
                          className="w-full h-9 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-2.5 rounded-lg text-xs font-mono-num text-[#131722] dark:text-[#e5e5e5] outline-none select-text"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="submit"
                        disabled={isBusy || !inlineSshPassword}
                        className={`col-span-2 h-8 px-3 ${BTN_PRIMARY_FINTECH} text-[10.5px] font-mono-num font-extrabold uppercase tracking-wide rounded-lg transition-all cursor-pointer disabled:opacity-60 flex items-center justify-center gap-1.5 whitespace-nowrap ${isBusy ? 'mfx-btn-skeleton opacity-90' : ''}`}
                      >
                        <Terminal className="w-3.5 h-3.5 shrink-0" />
                        <span>{isBusy ? 'Menyambungkan SSH...' : 'Sambungkan via SSH'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setInlineSshSavedId(null);
                          setInlineSshPassword('');
                          setInlineSshError(null);
                        }}
                        className="h-8 px-3 rounded-lg fintech-pill-inactive text-[10.5px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] flex items-center justify-center cursor-pointer disabled:opacity-50"
                      >
                        Batal
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleQuickReconnectSaved(saved)}
                      className={`h-8 px-3 ${BTN_PRIMARY_FINTECH} text-[10.5px] font-mono-num font-extrabold uppercase tracking-wide rounded-lg transition-all cursor-pointer disabled:opacity-60 flex items-center justify-center whitespace-nowrap ${reconnectingSavedId === saved.id ? 'mfx-btn-skeleton opacity-90' : ''}`}
                    >
                      {reconnectingSavedId === saved.id ? 'Menghubungkan...' : 'Hubungkan'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleRemoveSavedVps(saved)}
                      className="h-8 px-3 rounded-lg fintech-pill-inactive text-[10.5px] font-mono-num font-bold text-[#737373] hover:text-[#dc2626] dark:text-[#8a8a8a] dark:hover:text-[#f87171] flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Hapus</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  const renderConnectionFormCard = () => (
    <form id="vps_connect_form" onSubmit={handleSubmit} className="space-y-3.5">
      {connectPrefill && (
        <div className="rounded-xl p-3 bg-emerald-500/8 border border-emerald-500/30 flex items-start justify-between gap-2 text-xs text-emerald-800 dark:text-emerald-300">
          <div className="flex items-start gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            <div className="min-w-0">
              <div className="font-bold truncate">
                Detail VPS {connectPrefill.vpsName || connectPrefill.host} sudah terisi otomatis
              </div>
              <div className="text-[11px] opacity-90 mt-0.5">
                IP <span className="font-mono font-semibold">{connectPrefill.host}</span> · Port SSH{' '}
                <span className="font-mono font-semibold">{connectPrefill.sshPort}</span>.{' '}
                {canSkipPasswordForOrder
                  ? 'Password SSH sudah tersimpan aman satu kali dari pesanan — biarkan kosong untuk langsung memasang, atau isi ulang untuk mengganti.'
                  : 'Masukkan Password SSH untuk langsung memasang & menghubungkan.'}
              </div>
            </div>
          </div>
          {onClearConnectPrefill && (
            <button
              type="button"
              onClick={onClearConnectPrefill}
              aria-label="Tutup info prefill VPS"
              className="p-0.5 rounded hover:bg-emerald-500/15 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Connection Mode Switch */}
      <div className="grid grid-cols-2 gap-2 p-1 rounded-xl fintech-subcard">
        <button
          type="button"
          onClick={() => {
            setTab('ssh');
            setFormError(null);
          }}
          className={`h-9 rounded-lg flex items-center justify-center gap-1.5 text-xs font-mono-num font-bold transition-all cursor-pointer whitespace-nowrap ${
            tab === 'ssh'
              ? BTN_ACTIVE_FINTECH
              : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
          }`}
        >
          <Terminal className="w-3.5 h-3.5 shrink-0" />
          <span>Pasang via SSH</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setTab('token');
            setFormError(null);
          }}
          className={`h-9 rounded-lg flex items-center justify-center gap-1.5 text-xs font-mono-num font-bold transition-all cursor-pointer whitespace-nowrap ${
            tab === 'token'
              ? BTN_ACTIVE_FINTECH
              : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5 shrink-0" />
          <span>Token Agen</span>
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="sm:col-span-2">
          <label className="block text-[11px] font-mono-num font-black uppercase text-[#525252] dark:text-[#e5e5e5] mb-1.5 tracking-wider">
            IP Publik / Host VPS
          </label>
          <input
            type="text"
            required
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="Contoh: 191.222.39.237"
            className="w-full fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-3.5 py-2.5 rounded-xl text-xs sm:text-sm text-[#131722] dark:text-[#e5e5e5] font-mono-num placeholder-[#8a8a8a] outline-none select-text"
          />
        </div>

        <div>
          <label className="block text-[11px] font-mono-num font-black uppercase text-[#525252] dark:text-[#e5e5e5] mb-1.5 tracking-wider">
            {tab === 'ssh' ? 'Port SSH' : 'Port Agen'}
          </label>
          <input
            type="number"
            min={tab === 'ssh' ? 1 : 1024}
            max={65535}
            required
            value={tab === 'ssh' ? sshPort : agentPort}
            onChange={(e) =>
              tab === 'ssh' ? setSshPort(e.target.value) : setAgentPort(e.target.value)
            }
            placeholder={tab === 'ssh' ? '22 / 20288' : '3847'}
            className="w-full fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-3.5 py-2.5 rounded-xl text-xs sm:text-sm text-[#131722] dark:text-[#e5e5e5] font-mono-num placeholder-[#8a8a8a] outline-none select-text"
          />
        </div>
      </div>

      {tab === 'ssh' ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-mono-num font-black uppercase text-[#525252] dark:text-[#e5e5e5] mb-1.5 tracking-wider">
                Username SSH
              </label>
              <input
                type="text"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="root"
                className="w-full fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-3.5 py-2.5 rounded-xl text-xs sm:text-sm text-[#131722] dark:text-[#e5e5e5] font-mono-num placeholder-[#8a8a8a] outline-none select-text"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono-num font-black uppercase text-[#525252] dark:text-[#e5e5e5] mb-1.5 tracking-wider">
                Password SSH
              </label>
              <div className="relative">
                <input
                  ref={sshPasswordInputRef}
                  type={showSshPassword ? 'text' : 'password'}
                  required={!canSkipPasswordForOrder}
                  value={sshPassword}
                  onChange={(e) => setSshPassword(e.target.value)}
                  placeholder={
                    canSkipPasswordForOrder
                      ? 'Opsional (pakai password pesanan)'
                      : 'Password VPS Anda'
                  }
                  className="w-full fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-3.5 py-2.5 pr-10 rounded-xl text-xs sm:text-sm text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
                />
                <button
                  type="button"
                  onClick={() => setShowSshPassword(!showSshPassword)}
                  className="absolute right-3 top-2.5 text-[#737373] hover:text-[#131722] dark:text-[#8a8a8a] dark:hover:text-[#e5e5e5] cursor-pointer p-0.5"
                  aria-label={showSshPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                >
                  {showSshPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-mono-num font-black uppercase text-[#525252] dark:text-[#e5e5e5] mb-1.5 tracking-wider">
              Port Agen VPS (Default 3847)
            </label>
            <input
              type="number"
              min={1024}
              max={65535}
              value={agentPort}
              onChange={(e) => setAgentPort(e.target.value)}
              placeholder="3847"
              className="w-full fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-3.5 py-2 rounded-xl text-xs font-mono-num text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
            />
            {connectPrefill?.ports && connectPrefill.ports.length > 0 && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span className="text-[10.5px] text-neutral-500">Port terbuka VPS:</span>
                {connectPrefill.ports.slice(0, 6).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setAgentPort(String(p))}
                    className={`h-6 px-2 rounded-md text-[10.5px] font-mono-num font-bold border cursor-pointer transition-colors ${
                      agentPort === String(p)
                        ? 'bg-[#ea580c] border-[#ea580c] text-white'
                        : 'border-neutral-200 dark:border-[#2a2e39] text-neutral-600 dark:text-neutral-300 hover:border-[#ea580c]/60'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        <div>
          <label className="block text-[11px] font-mono-num font-black uppercase text-[#525252] dark:text-[#e5e5e5] mb-1.5 tracking-wider">
            Token Agen VPS
          </label>
          <input
            ref={tokenInputRef}
            type="text"
            required
            value={tokenInput}
            onChange={(e) => setTokenInput(e.target.value)}
            placeholder="Tempel Token Agen dari VPS yang sudah terpasang"
            className="w-full fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-3.5 py-2.5 rounded-xl text-xs font-mono-num text-[#131722] dark:text-[#e5e5e5] placeholder-[#8a8a8a] outline-none select-text"
          />
        </div>
      )}

      {/* Optional VPS Remaining Rental Days */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <label className="block text-[11px] font-mono-num font-black uppercase text-[#525252] dark:text-[#e5e5e5] tracking-wider">
            Sisa Masa Aktif VPS (Opsional)
          </label>
          <span className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
            {setupExpiryDays && Number(setupExpiryDays) > 0
              ? `${setupExpiryDays} hari`
              : 'Belum diisi'}
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1.5">
          {[7, 30, 90, 365].map((days) => {
            const active = setupExpiryDays === String(days);
            return (
              <button
                key={days}
                type="button"
                onClick={() =>
                  setSetupExpiryDays((prev) => (prev === String(days) ? '' : String(days)))
                }
                className={`h-8 rounded-lg text-[10.5px] font-mono-num font-bold cursor-pointer transition-all ${
                  active
                    ? BTN_ACTIVE_FINTECH
                    : 'fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]'
                }`}
              >
                {days === 365 ? '1 Thn' : `${days} Hr`}
              </button>
            );
          })}
          <input
            type="number"
            min={1}
            max={3650}
            value={setupExpiryDays}
            onChange={(e) => setSetupExpiryDays(e.target.value)}
            placeholder="Hari"
            className="h-8 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-2 rounded-lg text-[11px] text-center text-[#131722] dark:text-[#e5e5e5] font-mono-num placeholder-[#8a8a8a] outline-none select-text"
          />
        </div>
      </div>

      {/* Security Note */}
      <div className="p-3.5 fintech-subcard rounded-xl text-[11px] text-[#525252] dark:text-[#8a8a8a] flex items-start gap-2.5">
        <ShieldCheck className="w-4 h-4 text-[#059669] shrink-0 mt-0.5" />
        <div>
          <span className="font-bold text-[#131722] dark:text-[#e5e5e5] block mb-0.5">
            Keamanan &amp; Auto-Trade Tanpa Internet HP
          </span>
          <p className="leading-relaxed text-[#737373] dark:text-[#8a8a8a]">
            Password SSH hanya dipakai satu kali untuk memasang layanan{' '}
            <strong>systemd</strong> (<code>masterfx-autotrade</code>) di Ubuntu/Linux VPS Anda dan{' '}
            <strong>tidak pernah disimpan di browser</strong>.
          </p>
        </div>
      </div>

      <button
        type="submit"
        disabled={
          isBusy ||
          !host.trim() ||
          (tab === 'ssh' ? !sshPassword && !canSkipPasswordForOrder : !tokenInput.trim())
        }
        className={`w-full h-11 px-4 rounded-xl ${BTN_PRIMARY_FINTECH} active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed font-mono-num font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-all whitespace-nowrap ${isBusy ? 'mfx-btn-skeleton !opacity-95' : ''}`}
      >
        <CheckCircle2 className="w-4 h-4 shrink-0" />
        <span>
          {isBusy
            ? tab === 'ssh'
              ? 'Memasang Layanan 24/7 di VPS...'
              : 'Menghubungkan Agen VPS...'
            : tab === 'ssh'
              ? isConnected && !connectPrefill
                ? 'Perbarui & Pasang Ulang VPS'
                : 'Hubungkan & Pasang Auto-Trade 24/7'
              : 'Hubungkan dengan Token'}
        </span>
      </button>
    </form>
  );

  return (
    <div className="flex flex-col gap-3.5">
      {displayError && (() => {
        const isShopAuthError = Boolean(
          connectPrefill?.orderId &&
            /password vps ditolak|username atau password vps ditolak/i.test(displayError)
        );
        const showManualInstall =
          !isShopAuthError &&
          /tidak dapat dijangkau|server MasterFX|proxy request failed|melebihi batas waktu/i.test(
            displayError
          );
        const safePortNum = Math.max(
          1024,
          Math.min(65535, parseInt(agentPort, 10) || vpsSnap.profile?.agentPort || 3847)
        );
        const installOrigin =
          typeof window !== 'undefined' && window.location?.origin
            ? window.location.origin
            : '';
        const manualCmd = `curl -fsSL "${installOrigin}/api/vps/install.sh?port=${safePortNum}" | sudo bash`;

        return (
          <div className="p-3.5 fintech-badge-red rounded-2xl flex flex-col gap-2.5 text-xs">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-[#dc2626] dark:text-[#f87171] shrink-0 mt-0.5" />
              <div className="flex-1 min-w-0">
                <p className="font-bold text-[#dc2626] dark:text-[#f87171]">Status Koneksi VPS</p>
                <p className="mt-0.5 text-[#525252] dark:text-[#e5e5e5] break-words">
                  {displayError}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  if (vpsSnap.error) {
                    setDismissedVpsError(vpsSnap.error);
                  }
                  vpsAutoTradeService.clearError();
                }}
                className="relative z-10 text-[#dc2626] dark:text-[#f87171] hover:underline active:scale-95 text-[11px] font-bold cursor-pointer px-2.5 py-1 -mr-1 -mt-0.5 rounded-lg shrink-0"
              >
                Tutup
              </button>
            </div>

            {isShopAuthError && (
              <div className="p-3 rounded-xl bg-white/90 dark:bg-[#131722] border border-[#ea580c]/30 space-y-2 text-[11px]">
                <div className="font-bold text-[#131722] dark:text-[#e5e5e5]">
                  Perbaiki Otomatis: Reset Password Root &amp; Hubungkan
                </div>
                <p className="text-[#525252] dark:text-[#a3a3a3] leading-snug">
                  Password VPS tidak cocok saat login otomatis via Serial Console. Atur password
                  root baru di sini — MasterFX akan otomatis mengganti password dan memasang agen
                  tanpa terminal manual.
                </p>
                <div className="relative">
                  <input
                    type={showResetRootPassword ? 'text' : 'password'}
                    value={resetRootPassword}
                    onChange={(e) => setResetRootPassword(e.target.value)}
                    placeholder="Password root baru (min. 8 karakter)"
                    autoComplete="new-password"
                    className="w-full h-9 pl-3 pr-9 rounded-lg border border-neutral-300 dark:border-[#2a2e39] bg-white dark:bg-[#1e222d] text-[#131722] dark:text-[#e5e5e5] text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setShowResetRootPassword((prev) => !prev)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[#737373] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer"
                    aria-label={
                      showResetRootPassword ? 'Sembunyikan password baru' : 'Tampilkan password baru'
                    }
                  >
                    {showResetRootPassword ? (
                      <EyeOff className="w-3.5 h-3.5" />
                    ) : (
                      <Eye className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
                <button
                  type="button"
                  disabled={isResettingRootPw || isBusy || resetRootPassword.length < 8}
                  onClick={() => void handleResetPasswordAndConnect()}
                  className={`h-8 px-3 rounded-lg ${BTN_PRIMARY_FINTECH} disabled:opacity-60 disabled:cursor-not-allowed text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer`}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>
                    {isResettingRootPw
                      ? 'Mereset & Menghubungkan...'
                      : 'Reset Password & Hubungkan Otomatis'}
                  </span>
                </button>
              </div>
            )}
            {showManualInstall && (
              <div className="p-3 rounded-xl bg-white/90 dark:bg-[#131722] border border-[#ea580c]/30 space-y-2 text-[11px]">
                <div className="font-bold text-[#131722] dark:text-[#e5e5e5]">
                  Alternatif Cepat: Pasang Manual di Terminal/Console VPS (Port{' '}
                  <span className="font-mono-num text-[#ea580c]">{safePortNum}</span>)
                </div>
                <p className="text-[#525252] dark:text-[#a3a3a3] leading-snug">
                  Jalankan 1 perintah ini di Terminal SSH / Console VPS Anda. Setelah selesai, salin{' '}
                  <span className="font-mono-num font-bold">TOKEN_AGEN</span> yang muncul lalu
                  tempel di tab <strong>Token Agen</strong>.
                </p>
                <div className="p-2 rounded-lg bg-neutral-900 text-neutral-100 font-mono text-[10px] break-all max-h-24 overflow-y-auto select-text">
                  {manualCmd}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(manualCmd).catch(() => {});
                      setCopiedManualCmd(true);
                      window.setTimeout(() => setCopiedManualCmd(false), 2000);
                    }}
                    className={`h-8 px-3 rounded-lg ${BTN_PRIMARY_FINTECH} text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer`}
                  >
                    {copiedManualCmd ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Perintah Disalin!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Salin Perintah 1 Baris</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('token');
                      setShowConnectionEditor(true);
                      setFormError(null);
                      if (vpsSnap.error) {
                        setDismissedVpsError(vpsSnap.error);
                      }
                      vpsAutoTradeService.clearError();
                      window.setTimeout(() => {
                        const formEl = document.getElementById('vps_connect_form');
                        formEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        tokenInputRef.current?.focus({ preventScroll: true });
                      }, 80);
                    }}
                    className="h-8 px-3 rounded-lg border border-neutral-300 dark:border-[#2a2e39] bg-white dark:bg-[#1e222d] text-[#131722] dark:text-[#e5e5e5] text-[11px] font-bold hover:border-[#ea580c] active:scale-95 cursor-pointer relative z-10 touch-manipulation"
                  >
                    Pakai Token Agen →
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* MetaTrader Readiness Check */}
      {!isMtReadyForVps && (
        <div className="p-3.5 fintech-card rounded-2xl border border-[#ea580c]/30 flex items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <MetaTraderIcon className="w-[18px] h-[18px] text-[#ea580c] dark:text-[#fb923c] shrink-0 mt-0.5" />
            <div className="min-w-0 text-xs">
              <p className="font-bold text-[#131722] dark:text-[#e5e5e5]">
                {!isMtConnected
                  ? 'Akun MetaTrader Belum Terhubung'
                  : isMtInvestor
                    ? 'Akun MT Memakai Password Investor'
                    : 'Kredensial Trading MT Perlu Disinkronkan'}
              </p>
              <p className="text-[11px] text-[#525252] dark:text-[#e5e5e5] mt-0.5 leading-snug">
                Hubungkan akun MT4/MT5 dengan Trading Password agar VPS dapat langsung mengirim order dan memasang SL/TP otomatis.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onOpenMetaTraderConnect?.()}
            className={`h-8 px-3 rounded-xl ${BTN_PRIMARY_FINTECH} text-[11px] font-mono-num font-bold shrink-0 cursor-pointer whitespace-nowrap`}
          >
            Hubungkan MT
          </button>
        </div>
      )}

      {isConnected && vpsSnap.profile ? (
        <>
          {(showConnectionEditor || Boolean(connectPrefill)) && (
            <section
              aria-label="Konfigurasi atau Ganti Server VPS"
              className="fintech-card rounded-2xl p-4 flex flex-col gap-3 border border-[#ea580c]/40"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#ea580c] dark:text-[#fb923c]">
                  {connectPrefill ? 'HUBUNGKAN VPS BARU' : 'PERBARUI / GANTI KONEKSI VPS'}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowConnectionEditor(false);
                    setSshPassword('');
                    setFormError(null);
                    onClearConnectPrefill?.();
                  }}
                  className="h-7 px-2.5 rounded-lg fintech-pill-inactive text-[10.5px] font-mono-num font-bold text-[#525252] dark:text-[#e5e5e5] inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  <span>Tutup</span>
                </button>
              </div>
              {renderConnectionFormCard()}
            </section>
          )}

          {/* Panel Hardware Rack-Mount VPS MasterFX (Pure JS & CSS) */}
          <VpsRackFaceplate
            host={vpsSnap.profile.host}
            hostname={vpsSnap.status?.systemTelemetry?.hostname ?? null}
            osName={vpsSnap.status?.systemTelemetry?.osName ?? null}
            vpsRunning={Boolean(
              vpsSnap.reachableExternally &&
                (vpsSnap.status?.vpsProcessRunning ?? vpsSnap.status?.ok ?? false)
            )}
            reachableExternally={Boolean(vpsSnap.reachableExternally)}
            autoTradeEnabled={Boolean(vpsSnap.status?.autoTradeEnabled)}
            brokerStatus={vpsSnap.status?.brokerConnectionStatus ?? 'disconnected'}
            mtStatus={vpsSnap.status?.mtSessionStatus ?? 'disconnected'}
            mtPlatform={vpsSnap.status?.mtPlatform}
            mtAccountNumber={vpsSnap.status?.mtAccountNumber}
            marketFeedStatus={vpsSnap.status?.marketFeedStatus ?? 'offline'}
            hasExecutionError={Boolean(vpsSnap.status?.lastExecutionError)}
            cpuCores={vpsSnap.status?.systemTelemetry?.cpuCores ?? null}
            cpuUsagePct={vpsSnap.status?.systemTelemetry?.cpuUsagePct ?? null}
            ramTotalBytes={vpsSnap.status?.systemTelemetry?.ramTotalBytes ?? null}
            ramUsedBytes={vpsSnap.status?.systemTelemetry?.ramUsedBytes ?? null}
            processRssBytes={vpsSnap.status?.systemTelemetry?.processRssBytes ?? null}
            diskTotalBytes={vpsSnap.status?.systemTelemetry?.diskTotalBytes ?? null}
            diskUsedBytes={vpsSnap.status?.systemTelemetry?.diskUsedBytes ?? null}
            uptimeLabel={formatUptime(vpsSnap.status?.uptimeSec ?? 0)}
            lastTickLabel={formatTimeAgo(vpsSnap.status?.lastTickAtMs, '-')}
            syncConfirmed={Boolean(vpsSnap.syncConfirmed)}
            onPowerClick={() => void vpsAutoTradeService.refreshStatus(true)}
          />

          {/* Card 1: Status & Kontrol Server VPS Aktif */}
          <section
            aria-label="Kelola Server VPS Aktif"
            className="fintech-card rounded-2xl p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <div
                  className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                    vpsSnap.reachableExternally && vpsSnap.status?.ok
                      ? 'bg-[#089981]/12 border-[#089981]/35 text-[#059669] dark:text-[#34d399]'
                      : 'bg-[#ea580c]/10 border-[#ea580c]/30 text-[#ea580c] dark:text-[#fb923c]'
                  }`}
                >
                  <Server className="w-4.5 h-4.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[12.5px] font-mono-num font-extrabold text-[#131722] dark:text-[#e5e5e5] leading-tight truncate">
                    {vpsSnap.profile.label}
                  </div>
                  <div className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] mt-0.5 leading-snug truncate">
                    Agen {vpsSnap.profile.agentPort} · SSH {vpsSnap.profile.sshPort}
                  </div>
                </div>
              </div>

              <div className="shrink-0">
                {vpsSnap.isLoadingStatus && !vpsSnap.status ? (
                  <SkeletonBox className="h-5 w-20 rounded-lg" />
                ) : (
                  <span
                    className={`px-2 py-0.5 rounded-lg border text-[9.5px] font-mono-num font-bold uppercase whitespace-nowrap ${
                      vpsSnap.reachableExternally && vpsSnap.status?.vpsProcessRunning
                        ? 'fintech-badge-green'
                        : 'fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]'
                    }`}
                  >
                    {vpsSnap.reachableExternally && vpsSnap.status?.vpsProcessRunning
                      ? 'Running'
                      : vpsSnap.status?.ok
                        ? 'Terhubung'
                        : 'Stopped'}
                  </span>
                )}
              </div>
            </div>

            {vpsSnap.isLoadingStatus && !vpsSnap.status && (
              <VpsStatusGridSkeleton />
            )}

            {!vpsSnap.reachableExternally && !vpsSnap.isLoadingStatus && (
              <div className="p-2.5 rounded-xl bg-[#ea580c]/10 border border-[#ea580c]/30 text-[11px] text-[#525252] dark:text-[#e5e5e5] space-y-2">
                <div className="space-y-1">
                  <p className="font-bold text-[#c2410c] dark:text-[#fb923c]">
                    Port {vpsSnap.profile.agentPort} TCP belum terbuka di firewall provider VPS
                  </p>
                  <p className="leading-snug">
                    Service sudah aktif di dalam VPS, namun agar aplikasi bisa memantau log &amp; sinkronisasi dari jarak jauh, buka port{' '}
                    <span className="font-mono-num font-bold">{vpsSnap.profile.agentPort}/tcp</span>{' '}
                    di panel Firewall VPS atau pindah ke port NAT yang terbuka via SSH.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => openEditorForActiveProfile()}
                  className="h-8 px-3 rounded-lg border border-[#ea580c]/40 bg-white/70 dark:bg-[#131722]/70 text-[10.5px] font-mono-num font-bold text-[#c2410c] dark:text-[#fb923c] inline-flex items-center gap-1.5 cursor-pointer hover:bg-[#ea580c]/15"
                >
                  <Terminal className="w-3.5 h-3.5" />
                  <span>Ubah Port Agen / Sambung Ulang SSH</span>
                </button>
              </div>
            )}

            {vpsSnap.status && (() => {
              const st = vpsSnap.status;
              const vpsRunning = Boolean(vpsSnap.reachableExternally && (st.vpsProcessRunning ?? st.ok));
              const brokerStatus = formatConnectionLabel(st.brokerConnectionStatus, st.reconnectBackoffSec);
              const mtStatus = formatConnectionLabel(st.mtSessionStatus, st.reconnectBackoffSec);
              const mtLabel = st.mtPlatform === 'mt4' ? 'MT4 Session' : 'MT5 Session';
              const feedState =
                st.marketFeedStatus === 'live'
                  ? { text: 'Live', tone: 'green' as const }
                  : st.marketFeedStatus === 'stale'
                    ? { text: 'Stale', tone: 'amber' as const }
                    : { text: 'Offline', tone: 'red' as const };
              const scannerRunning = st.signalScannerStatus !== 'stopped' && vpsRunning;
              const autoTradeOn = Boolean(st.autoTradeEnabled);

              return (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[10.5px] font-mono-num">
                    <div className="fintech-subcard rounded-xl p-2.5 h-full flex flex-col justify-between gap-0.5">
                      <span className="text-[#737373] dark:text-[#8a8a8a] text-[9.5px] uppercase truncate">
                        Auto Trade
                      </span>
                      <span className={`font-bold truncate ${toneClass(autoTradeOn ? 'green' : 'muted')}`}>
                        {autoTradeOn ? 'Enabled' : 'Disabled'}
                      </span>
                    </div>
                    <div className="fintech-subcard rounded-xl p-2.5 h-full flex flex-col justify-between gap-0.5">
                      <span className="text-[#737373] dark:text-[#8a8a8a] text-[9.5px] uppercase truncate">
                        Broker
                      </span>
                      <span className={`font-bold truncate ${toneClass(brokerStatus.tone)}`}>
                        {brokerStatus.text}
                      </span>
                    </div>
                    <div className="fintech-subcard rounded-xl p-2.5 h-full flex flex-col justify-between gap-0.5">
                      <span className="text-[#737373] dark:text-[#8a8a8a] text-[9.5px] uppercase truncate">
                        {mtLabel}
                      </span>
                      <span className={`font-bold truncate ${toneClass(mtStatus.tone)}`}>
                        {mtStatus.text}
                      </span>
                    </div>
                    <div className="fintech-subcard rounded-xl p-2.5 h-full flex flex-col justify-between gap-0.5">
                      <span className="text-[#737373] dark:text-[#8a8a8a] text-[9.5px] uppercase truncate">
                        Market Feed
                      </span>
                      <span className={`font-bold truncate ${toneClass(feedState.tone)}`}>
                        {feedState.text}
                      </span>
                    </div>
                    <div className="fintech-subcard rounded-xl p-2.5 h-full flex flex-col justify-between gap-0.5">
                      <span className="text-[#737373] dark:text-[#8a8a8a] text-[9.5px] uppercase truncate">
                        Signal Scanner
                      </span>
                      <span className={`font-bold truncate ${toneClass(scannerRunning ? 'green' : 'red')}`}>
                        {scannerRunning ? 'Running' : 'Stopped'} · {st.activeSignalCount} aktif
                      </span>
                    </div>
                    <div className="fintech-subcard rounded-xl p-2.5 h-full flex flex-col justify-between gap-0.5">
                      <span className="text-[#737373] dark:text-[#8a8a8a] text-[9.5px] uppercase truncate">
                        Sinkronisasi
                      </span>
                      <span
                        className={`font-bold truncate ${toneClass(
                          vpsSnap.isSyncing
                            ? 'amber'
                            : vpsSnap.syncConfirmed
                              ? 'green'
                              : 'amber'
                        )}`}
                      >
                        {vpsSnap.isSyncing
                          ? 'Menyinkron...'
                          : vpsSnap.syncConfirmed
                            ? 'Terkonfirmasi'
                            : 'Belum'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-[10.5px] font-mono-num">
                    <div className="fintech-subcard rounded-xl px-2.5 py-2 flex items-center justify-between gap-2">
                      <span className="text-[#737373] dark:text-[#8a8a8a] text-[9.5px] uppercase truncate">
                        Signal Terakhir
                      </span>
                      <span className="font-bold text-[#131722] dark:text-[#e5e5e5] tabular-nums whitespace-nowrap shrink-0">
                        {formatTimeAgo(st.lastSignalAtMs ?? st.lastScanAtMs, '—')}
                      </span>
                    </div>
                    <div className="fintech-subcard rounded-xl px-2.5 py-2 flex items-center justify-between gap-2">
                      <span className="text-[#737373] dark:text-[#8a8a8a] text-[9.5px] uppercase truncate">
                        Order Terakhir
                      </span>
                      <span className="font-bold text-[#131722] dark:text-[#e5e5e5] tabular-nums whitespace-nowrap shrink-0">
                        {formatTimeAgo(st.lastOrderAtMs, '—')}
                      </span>
                    </div>
                  </div>

                  {st.lastExecutionError && (
                    <div className="p-2.5 rounded-xl fintech-badge-red text-[10.5px] font-mono-num flex items-start gap-2">
                      <AlertCircle className="w-3.5 h-3.5 text-[#dc2626] dark:text-[#f87171] shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <span className="font-bold text-[#dc2626] dark:text-[#f87171] uppercase text-[9.5px] block">
                          Last Execution Error
                        </span>
                        <span className="text-[#525252] dark:text-[#e5e5e5] break-words">
                          {st.lastExecutionError}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Sisa Waktu VPS Countdown (Auto dari Data VPS + Editor Manual) */}
            {(() => {
              const expiryInfo = formatRemainingVpsTime(effectiveSchedule.targetExpiresAtMs, nowMs);
              const badgeLabel =
                effectiveSchedule.source === 'auto'
                  ? `Auto · ${effectiveSchedule.anchorLabel}`
                  : expiryInfo.badge;
              const badgeStyle =
                expiryInfo.tone === 'ok'
                  ? 'fintech-badge-green'
                  : expiryInfo.tone === 'warn'
                    ? 'border-[#ea580c]/35 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]'
                    : expiryInfo.tone === 'expired'
                      ? 'fintech-badge-red text-[#dc2626] dark:text-[#f87171]'
                      : 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a]';
              const valueColor =
                expiryInfo.tone === 'ok'
                  ? 'text-[#059669] dark:text-[#34d399]'
                  : expiryInfo.tone === 'warn'
                    ? 'text-[#c2410c] dark:text-[#fb923c]'
                    : expiryInfo.tone === 'expired'
                      ? 'text-[#dc2626] dark:text-[#f87171]'
                      : 'text-[#131722] dark:text-[#e5e5e5]';
              const progressColor =
                expiryInfo.tone === 'expired'
                  ? 'bg-[#dc2626] dark:bg-[#f87171]'
                  : expiryInfo.tone === 'warn'
                    ? 'bg-[#ea580c] dark:bg-[#fb923c]'
                    : 'bg-[#059669] dark:bg-[#34d399]';
              const sublabelText =
                effectiveSchedule.source === 'auto' && effectiveSchedule.anchorMs
                  ? `Siklus ${effectiveSchedule.cycleDays} Hr dari ${effectiveSchedule.anchorLabel} (${formatShortDate(effectiveSchedule.anchorMs)}) · ${expiryInfo.sublabel}`
                  : effectiveSchedule.source === 'manual'
                    ? `${expiryInfo.sublabel} · Siklus ${effectiveSchedule.cycleDays} Hr`
                    : expiryInfo.sublabel;

              return (
                <div className="fintech-subcard rounded-xl p-2.5 flex flex-col gap-2.5 text-[10.5px] font-mono-num">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Clock className="w-3 h-3 text-[#737373] dark:text-[#8a8a8a] shrink-0" />
                        <span className="text-[9.5px] uppercase text-[#737373] dark:text-[#8a8a8a]">
                          Sisa Waktu VPS
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded-md border text-[9px] font-bold uppercase leading-none ${badgeStyle}`}
                        >
                          {badgeLabel}
                        </span>
                      </div>
                      <div className={`text-[12.5px] font-extrabold tabular-nums mt-0.5 ${valueColor}`}>
                        {expiryInfo.label}
                      </div>
                      <div className="text-[10px] text-[#737373] dark:text-[#8a8a8a] mt-0.5 leading-snug">
                        {sublabelText}
                      </div>
                      {effectiveSchedule.remainingPct !== null && (
                        <div className="mt-2 flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-[#e5e5e5] dark:bg-[#2a2e39] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${progressColor}`}
                              style={{ width: `${Math.max(2, Math.min(100, effectiveSchedule.remainingPct))}%` }}
                            />
                          </div>
                          <span className="text-[9.5px] font-bold tabular-nums text-[#737373] dark:text-[#8a8a8a] shrink-0">
                            {effectiveSchedule.remainingPct}%
                          </span>
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      id="btn_vps_expiry_toggle"
                      onClick={handleToggleExpiryEditor}
                      className="h-8 px-2.5 rounded-lg fintech-pill-inactive flex items-center gap-1.5 text-[10.5px] font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      {showExpiryEditor ? (
                        <>
                          <X className="w-3.5 h-3.5" />
                          <span>Tutup</span>
                        </>
                      ) : (
                        <>
                          <Calendar className="w-3.5 h-3.5" />
                          <span>{vpsSnap.profile.expiresAtMs ? 'Ubah' : 'Sesuaikan'}</span>
                        </>
                      )}
                    </button>
                  </div>

                  {showExpiryEditor && (
                    <div className="pt-2.5 border-t border-[#e5e5e5] dark:border-[#2a2e39] space-y-2.5">
                      <div>
                        <span className="block text-[9.5px] uppercase text-[#737373] dark:text-[#8a8a8a] mb-1.5">
                          Siklus / Preset Masa Aktif
                        </span>
                        <div className="grid grid-cols-4 gap-1.5">
                          {[
                            { label: '7 Hari', days: 7 },
                            { label: '30 Hari', days: 30 },
                            { label: '90 Hari', days: 90 },
                            { label: '1 Tahun', days: 365 },
                          ].map((preset) => (
                            <button
                              key={preset.days}
                              type="button"
                              onClick={() => handleSelectPresetDays(preset.days)}
                              className={`h-8 rounded-lg text-[10px] font-bold cursor-pointer transition-all ${
                                selectedCycleDays === preset.days && expiryDaysInput === String(preset.days)
                                  ? BTN_ACTIVE_FINTECH
                                  : selectedCycleDays === preset.days
                                    ? 'border border-[#ea580c]/40 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]'
                                    : 'fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5]'
                              }`}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[9.5px] uppercase text-[#737373] dark:text-[#8a8a8a] mb-1">
                            Sisa Hari
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={3650}
                            value={expiryDaysInput}
                            onChange={(e) => handleExpiryDaysChange(e.target.value)}
                            placeholder="30"
                            className="w-full h-9 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-2.5 rounded-lg text-xs text-[#131722] dark:text-[#e5e5e5] font-mono-num outline-none select-text"
                          />
                        </div>
                        <div>
                          <label className="block text-[9.5px] uppercase text-[#737373] dark:text-[#8a8a8a] mb-1">
                            Tanggal Berakhir
                          </label>
                          <input
                            type="date"
                            value={expiryDateInput}
                            onChange={(e) => handleExpiryDateChange(e.target.value)}
                            className="w-full h-9 fintech-input focus:border-[#ea580c] dark:focus:border-[#fb923c] px-2.5 rounded-lg text-xs text-[#131722] dark:text-[#e5e5e5] font-mono-num outline-none select-text"
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-2 flex-wrap">
                        {effectiveSchedule.targetExpiresAtMs && (
                          <button
                            type="button"
                            onClick={() => handleExtendDays(30)}
                            className="h-8 px-2.5 rounded-lg fintech-pill-inactive text-[10.5px] font-bold text-[#ea580c] dark:text-[#fb923c] cursor-pointer whitespace-nowrap"
                          >
                            +30 Hr
                          </button>
                        )}
                        {vpsSnap.profile.expiresAtMs && effectiveSchedule.anchorMs && (
                          <button
                            type="button"
                            onClick={() => void handleResetToVpsAnchor()}
                            className="h-8 px-2.5 rounded-lg fintech-pill-inactive text-[10.5px] font-bold text-[#059669] dark:text-[#34d399] cursor-pointer whitespace-nowrap"
                          >
                            Auto Data VPS
                          </button>
                        )}
                        <button
                          type="button"
                          id="btn_vps_expiry_save"
                          onClick={() => void handleSaveExpiry()}
                          className={`flex-1 h-8 px-3 rounded-lg ${BTN_PRIMARY_FINTECH} text-[10.5px] font-bold uppercase tracking-wider cursor-pointer whitespace-nowrap`}
                        >
                          Simpan Masa Aktif
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* SSH Command Copy Row */}
            <div className="rounded-xl p-2.5 bg-neutral-900 text-neutral-100 flex items-center justify-between gap-2 text-[10.5px] font-mono-num">
              <div className="flex items-center gap-2 min-w-0">
                <Terminal className="w-3.5 h-3.5 text-[#fb923c] shrink-0" />
                <code className="truncate">
                  {Number(vpsSnap.profile.sshPort || 22) !== 22
                    ? `ssh -p ${vpsSnap.profile.sshPort} ${vpsSnap.profile.username || 'root'}@${vpsSnap.profile.host}`
                    : `ssh ${vpsSnap.profile.username || 'root'}@${vpsSnap.profile.host}`}
                </code>
              </div>
              <button
                type="button"
                onClick={() => void handleCopySshCommand()}
                className="text-[10.5px] font-bold text-[#fb923c] shrink-0 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                {copiedSsh ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedSsh ? 'Disalin' : 'Salin SSH'}</span>
              </button>
            </div>

            {/* Agent Token Copy Row */}
            <div className="fintech-subcard rounded-xl p-2.5 flex items-center justify-between gap-2 text-[10.5px] font-mono-num">
              <div className="min-w-0">
                <span className="text-[9.5px] uppercase text-[#737373] dark:text-[#8a8a8a] block">
                  Token Agen VPS (Untuk Perangkat Lain)
                </span>
                <span className="font-bold text-[#131722] dark:text-[#e5e5e5] truncate block">
                  {vpsSnap.profile.agentToken.slice(0, 10)}••••••••
                  {vpsSnap.profile.agentToken.slice(-8)}
                </span>
              </div>
              <button
                type="button"
                onClick={handleCopyToken}
                className="h-8 px-2.5 rounded-lg fintech-pill-inactive flex items-center gap-1.5 text-[10.5px] font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer shrink-0 whitespace-nowrap"
              >
                {copiedToken ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#059669]" />
                    <span>Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Salin Token</span>
                  </>
                )}
              </button>
            </div>

            {/* Management Action Buttons */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                disabled={vpsSnap.isSyncing}
                onClick={() => void vpsAutoTradeService.syncToVps({ force: true })}
                className={`h-9 px-3 rounded-xl fintech-pill-inactive flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer whitespace-nowrap ${vpsSnap.isSyncing ? 'mfx-btn-skeleton opacity-90' : ''}`}
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>{vpsSnap.isSyncing ? 'Sinkron...' : 'Sinkronkan'}</span>
              </button>

              <button
                type="button"
                id="btn_vps_open_terminal"
                disabled={!vpsSnap.reachableExternally || !vpsSnap.status?.ok}
                onClick={() => setShowTerminal(true)}
                className="h-9 px-3 rounded-xl border border-[#089981]/40 bg-[#089981]/12 hover:bg-[#089981]/18 flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-bold text-[#059669] dark:text-[#34d399] cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <Terminal className="w-3.5 h-3.5 shrink-0" />
                <span>Terminal</span>
              </button>

              <button
                type="button"
                onClick={() => openEditorForActiveProfile()}
                className="h-9 px-3 rounded-xl fintech-pill-inactive flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer whitespace-nowrap"
              >
                <Server className="w-3.5 h-3.5 shrink-0 text-[#ea580c] dark:text-[#fb923c]" />
                <span>Atur SSH</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowTerminal(false);
                  void vpsAutoTradeService.disconnectProfile(true);
                }}
                className="h-9 px-3 rounded-xl border border-[#e11d48]/40 bg-[#e11d48]/10 hover:bg-[#e11d48]/16 flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-bold text-[#be123c] dark:text-[#fda4af] cursor-pointer whitespace-nowrap"
              >
                <Power className="w-3.5 h-3.5 shrink-0" />
                <span>Jeda &amp; Putus</span>
              </button>
            </div>
          </section>

          {showTerminal && vpsSnap.profile && (
            <VpsTerminalPanel
              host={vpsSnap.profile.host}
              username={vpsSnap.profile.username}
              agentPort={vpsSnap.profile.agentPort}
              onClose={() => setShowTerminal(false)}
            />
          )}

          {/* Sisa Kapasitas & Data VPS Terhubung */}
          {(() => {
            const st = vpsSnap.status;
            const telemetry = st?.systemTelemetry ?? null;
            const hostInfo = st?.hostInfo ?? vpsSnap.profile.hostInfo ?? null;
            const latencyMs = st?.latencyMs ?? hostInfo?.latencyMs ?? null;
            const workerVer = st?.workerBuildVersion ?? null;
            const cacheStats = st?.cacheStats ?? null;
            const feedSymbols = st?.persistentFeedSymbols ?? [];

            const meterTextColor = (freePct: number | null | undefined) => {
              if (freePct === null || freePct === undefined) return 'text-[#059669] dark:text-[#34d399]';
              if (freePct < 15) return 'text-[#dc2626] dark:text-[#f87171]';
              if (freePct < 30) return 'text-[#c2410c] dark:text-[#fb923c]';
              return 'text-[#059669] dark:text-[#34d399]';
            };

            const locationText = [hostInfo?.city, hostInfo?.region, hostInfo?.countryCode || hostInfo?.country]
              .filter(Boolean)
              .join(', ');
            const providerText =
              hostInfo?.isp && hostInfo?.org && hostInfo.isp !== hostInfo.org
                ? `${hostInfo.isp} (${hostInfo.org})`
                : hostInfo?.isp || hostInfo?.org || null;

            return (
              <section
                aria-label="Sisa Kapasitas dan Data VPS Terhubung"
                className="fintech-card rounded-2xl p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div className="w-9 h-9 rounded-xl border border-[#089981]/35 bg-[#089981]/12 text-[#059669] dark:text-[#34d399] flex items-center justify-center shrink-0">
                      <HardDrive className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[12px] font-mono-num font-extrabold text-[#131722] dark:text-[#e5e5e5] leading-tight">
                        Infrastruktur &amp; Host VPS
                      </div>
                      <div className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] mt-0.5 truncate">
                        {hostInfo?.ip || vpsSnap.profile.host}
                        {providerText ? ` · ${providerText}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {latencyMs !== null && (
                      <span
                        className={`px-2 py-0.5 rounded-lg border text-[9.5px] font-mono-num font-bold tabular-nums ${
                          latencyMs <= 180
                            ? 'fintech-badge-green'
                            : latencyMs <= 450
                              ? 'border-[#ea580c]/35 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]'
                              : 'fintech-badge-red text-[#dc2626] dark:text-[#f87171]'
                        }`}
                      >
                        {latencyMs} ms
                      </span>
                    )}
                    {workerVer !== null && (
                      workerVer < EXPECTED_VPS_WORKER_BUILD_VERSION ? (
                        <button
                          type="button"
                          onClick={() => openEditorForActiveProfile()}
                          className="px-2 py-0.5 rounded-lg border border-[#ea580c]/35 bg-[#ea580c]/10 hover:bg-[#ea580c]/20 text-[#c2410c] dark:text-[#fb923c] text-[9.5px] font-mono-num font-bold cursor-pointer whitespace-nowrap"
                        >
                          v{workerVer} → Perbarui v{EXPECTED_VPS_WORKER_BUILD_VERSION}
                        </button>
                      ) : (
                        <span className="px-2 py-0.5 rounded-lg border fintech-pill-inactive text-[#525252] dark:text-[#e5e5e5] text-[9.5px] font-mono-num font-bold">
                          v{workerVer}
                        </span>
                      )
                    )}
                  </div>
                </div>

                {/* Compact complementary headroom strip (no duplicate CPU/RAM/Disk bars) */}
                {telemetry ? (
                  <div className="fintech-subcard rounded-xl grid grid-cols-3 divide-x divide-[#e5e5e5] dark:divide-[#2a2e39] text-[10.5px] font-mono-num">
                    <div className="p-2.5 flex flex-col gap-0.5 min-w-0">
                      <span className="text-[9px] uppercase text-[#737373] dark:text-[#8a8a8a] truncate">
                        Sisa RAM
                      </span>
                      <span className={`text-[12px] font-black tabular-nums truncate ${meterTextColor(telemetry.ramFreePct)}`}>
                        {formatBytes(telemetry.ramFreeBytes)}
                      </span>
                      <span className="text-[9px] text-[#737373] dark:text-[#8a8a8a] tabular-nums truncate">
                        App {formatBytes(telemetry.processRssBytes)}
                      </span>
                    </div>
                    <div className="p-2.5 flex flex-col gap-0.5 min-w-0">
                      <span className="text-[9px] uppercase text-[#737373] dark:text-[#8a8a8a] truncate">
                        Sisa Disk
                      </span>
                      <span className={`text-[12px] font-black tabular-nums truncate ${meterTextColor(telemetry.diskFreePct)}`}>
                        {telemetry.diskFreeBytes !== null ? formatBytes(telemetry.diskFreeBytes) : '—'}
                      </span>
                      <span className="text-[9px] text-[#737373] dark:text-[#8a8a8a] tabular-nums truncate">
                        DB {formatBytes(telemetry.dbFileSizeBytes)}
                      </span>
                    </div>
                    <div className="p-2.5 flex flex-col gap-0.5 min-w-0">
                      <span className="text-[9px] uppercase text-[#737373] dark:text-[#8a8a8a] truncate">
                        Load Avg
                      </span>
                      <span className={`text-[12px] font-black tabular-nums truncate ${meterTextColor(telemetry.cpuRemainingPct)}`}>
                        {telemetry.loadAvg1m.toFixed(2)} / {telemetry.loadAvg5m.toFixed(2)}
                      </span>
                      <span className="text-[9px] text-[#737373] dark:text-[#8a8a8a] tabular-nums truncate">
                        {telemetry.cpuRemainingPct}% bebas
                      </span>
                    </div>
                  </div>
                ) : vpsSnap.isLoadingStatus ? (
                  <VpsTelemetrySkeleton />
                ) : null}

                {/* Connected VPS Network, OS, Cache & Account Metadata Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[10.5px] font-mono-num">
                  <div className="fintech-subcard rounded-xl p-2.5">
                    <span className="text-[#737373] dark:text-[#8a8a8a] flex items-center gap-1 text-[9.5px] uppercase">
                      <Globe className="w-3 h-3 shrink-0" />
                      Provider / ISP
                    </span>
                    {providerText || hostInfo?.reverseDns ? (
                      <span className="font-bold text-[#131722] dark:text-[#e5e5e5] block mt-0.5 break-words">
                        {providerText || hostInfo?.reverseDns}
                      </span>
                    ) : vpsSnap.isLoadingStatus ? (
                      <SkeletonLine className="h-3.5 w-28 mt-1" />
                    ) : (
                      <span className="font-bold text-[#131722] dark:text-[#e5e5e5] block mt-0.5 break-words">
                        {hostInfo?.ip || vpsSnap.profile.host}
                      </span>
                    )}
                    {hostInfo?.asn && (
                      <span className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a] block">
                        {hostInfo.asn}
                      </span>
                    )}
                  </div>

                  <div className="fintech-subcard rounded-xl p-2.5">
                    <span className="text-[#737373] dark:text-[#8a8a8a] block text-[9.5px] uppercase">
                      Lokasi &amp; Zona Server
                    </span>
                    {!locationText && !hostInfo && vpsSnap.isLoadingStatus ? (
                      <SkeletonLine className="h-3.5 w-28 mt-1" />
                    ) : (
                      <span className="font-bold text-[#131722] dark:text-[#e5e5e5] block mt-0.5 break-words">
                        {locationText || hostInfo?.reverseDns || hostInfo?.ip || vpsSnap.profile.host}
                      </span>
                    )}
                    {hostInfo?.timezone && (
                      <span className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a] block">
                        {hostInfo.timezone}
                      </span>
                    )}
                  </div>

                  <div className="fintech-subcard rounded-xl p-2.5">
                    <span className="text-[#737373] dark:text-[#8a8a8a] flex items-center gap-1 text-[9.5px] uppercase">
                      <Database className="w-3 h-3 shrink-0" />
                      Database &amp; Cache
                    </span>
                    {!cacheStats && vpsSnap.isLoadingStatus ? (
                      <>
                        <SkeletonLine className="h-3.5 w-24 mt-1" />
                        <SkeletonLine className="h-2.5 w-16 mt-1" />
                      </>
                    ) : (
                      <>
                        <span className="font-bold text-[#131722] dark:text-[#e5e5e5] block mt-0.5 tabular-nums">
                          {cacheStats
                            ? `${cacheStats.cachedSeriesCount} pair · ${cacheStats.totalCachedBars.toLocaleString('id-ID')} bar`
                            : 'Aktif'}
                        </span>
                        <span className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a] block">
                          {cacheStats?.dbEngine === 'sqlite' ? 'SQLite WAL' : 'JSON WAL'}
                          {telemetry ? ` · ${formatBytes(telemetry.dbFileSizeBytes)}` : ''}
                        </span>
                      </>
                    )}
                  </div>

                  {telemetry && (
                    <>
                      <div className="fintech-subcard rounded-xl p-2.5">
                        <span className="text-[#737373] dark:text-[#8a8a8a] flex items-center gap-1 text-[9.5px] uppercase">
                          <Gauge className="w-3 h-3 shrink-0" />
                          Uptime OS Server
                        </span>
                        <span className="font-bold text-[#131722] dark:text-[#e5e5e5] block mt-0.5 tabular-nums">
                          {formatUptime(telemetry.osUptimeSec)}
                        </span>
                        <span className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a] block">
                          Node {telemetry.nodeVersion} · {telemetry.arch}
                        </span>
                      </div>

                      <div className="fintech-subcard rounded-xl p-2.5">
                        <span className="text-[#737373] dark:text-[#8a8a8a] block text-[9.5px] uppercase">
                          Awal Server / Layanan
                        </span>
                        <span className="font-bold text-[#131722] dark:text-[#e5e5e5] block mt-0.5 tabular-nums">
                          {telemetry.osInstalledAtMs
                            ? formatShortDate(telemetry.osInstalledAtMs)
                            : telemetry.workerFirstStartedAtMs
                              ? formatShortDate(telemetry.workerFirstStartedAtMs)
                              : formatShortDate(vpsSnap.profile.provisionedAtMs)}
                        </span>
                        <span className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a] block">
                          {telemetry.virtualization || telemetry.hostname}
                        </span>
                      </div>
                    </>
                  )}

                  <div className="fintech-subcard rounded-xl p-2.5">
                    <span className="text-[#737373] dark:text-[#8a8a8a] block text-[9.5px] uppercase">
                      Feed &amp; Klien Aktif
                    </span>
                    {feedSymbols.length === 0 && !cacheStats && vpsSnap.isLoadingStatus ? (
                      <>
                        <SkeletonLine className="h-3.5 w-20 mt-1" />
                        <SkeletonLine className="h-2.5 w-24 mt-1" />
                      </>
                    ) : (
                      <>
                        <span className="font-bold text-[#131722] dark:text-[#e5e5e5] block mt-0.5 tabular-nums">
                          {feedSymbols.length > 0 ? `${feedSymbols.length} pair dipantau` : 'Siaga'}
                        </span>
                        <span className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a] block truncate">
                          {feedSymbols.length > 0
                            ? feedSymbols.slice(0, 3).join(', ')
                            : `${cacheStats?.connectedClients ?? 0} sesi WS aktif`}
                        </span>
                      </>
                    )}
                  </div>

                  {(st?.mtBalance !== undefined || hostInfo?.reverseDns) && (
                    <div className="fintech-subcard rounded-xl p-2.5 col-span-2 sm:col-span-3">
                      <span className="text-[#737373] dark:text-[#8a8a8a] block text-[9.5px] uppercase">
                        {st?.mtBalance !== undefined ? 'Ekuiti Broker di VPS & Reverse DNS' : 'Reverse DNS / Host'}
                      </span>
                      <span className="font-bold text-[#131722] dark:text-[#e5e5e5] block mt-0.5 tabular-nums break-words">
                        {st?.mtBalance !== undefined
                          ? `Saldo ${st.mtBalance.toLocaleString('id-ID', { maximumFractionDigits: 2 })} ${st.mtCurrency || 'USD'} · Ekuiti ${(st.mtEquity ?? st.mtBalance).toLocaleString('id-ID', { maximumFractionDigits: 2 })} ${st.mtCurrency || 'USD'} · ${st.mtOpenTradesCount} posisi`
                          : ''}
                        {st?.mtBalance !== undefined && hostInfo?.reverseDns ? ' · ' : ''}
                        {hostInfo?.reverseDns ? `PTR ${hostInfo.reverseDns}` : ''}
                      </span>
                    </div>
                  )}
                </div>
              </section>
            );
          })()}

          {/* Engine VPS 24/7 (Hanya tampil saat VPS benar-benar tersambung) */}
          {(() => {
            const health = vpsSnap.status?.engineHealth;
            const isRemoteReachable = Boolean(vpsSnap.reachableExternally && vpsSnap.status?.ok);
            const isRemoteStreamActive = Boolean(
              isRemoteReachable && streamState.connected && streamState.mode === 'remote-vps'
            );
            const engines = [
              {
                key: 'marketData',
                label: 'Market Data Engine',
                data: health?.marketData,
              },
              {
                key: 'indicatorEngine',
                label: 'Indicator Engine (SMC/ICT)',
                data: health?.indicatorEngine,
              },
              {
                key: 'signalEngine',
                label: 'Signal Engine 24/7',
                data: health?.signalEngine,
              },
              {
                key: 'autoTradeEngine',
                label: 'Auto-Trade Engine',
                data: health?.autoTradeEngine,
              },
            ];

            const badgeClassForStatus = (st?: string) => {
              if (!isRemoteReachable) return 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a]';
              if (st === 'running') return 'fintech-badge-green';
              if (st === 'degraded') return 'border-[#ea580c]/35 bg-[#ea580c]/10 text-[#c2410c] dark:text-[#fb923c]';
              if (st === 'stopped') return 'fintech-badge-red text-[#dc2626] dark:text-[#f87171]';
              return 'fintech-pill-inactive text-[#737373] dark:text-[#8a8a8a]';
            };

            const labelForStatus = (st?: string) => {
              if (!isRemoteReachable) return 'Siaga';
              if (st === 'running') return 'Aktif';
              if (st === 'degraded') return 'Fallback';
              if (st === 'stopped') return 'Berhenti';
              return 'Siaga';
            };

            return (
              <section
                aria-label="Arsitektur Mesin VPS 24/7"
                className="fintech-card rounded-2xl p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${
                        isRemoteReachable
                          ? 'bg-[#089981]/12 border-[#089981]/35 text-[#059669] dark:text-[#34d399]'
                          : 'bg-[#ea580c]/10 border-[#ea580c]/30 text-[#ea580c] dark:text-[#fb923c]'
                      }`}
                    >
                      <Cpu className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[12px] font-mono-num font-extrabold text-[#131722] dark:text-[#e5e5e5] leading-tight">
                        Engine VPS 24/7
                      </div>
                      <div className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] mt-0.5 flex items-center gap-1.5 flex-wrap">
                        <span className="inline-flex items-center gap-1">
                          <Wifi className="w-3 h-3" />
                          {isRemoteStreamActive
                            ? 'Remote VPS Tersambung'
                            : isRemoteReachable
                              ? 'Agen VPS Aktif'
                              : 'Menunggu Koneksi VPS'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      void vpsAutoTradeService.refreshStatus(false);
                      if (!isRemoteStreamActive) vpsStreamService.reconnect();
                    }}
                    disabled={vpsSnap.isLoadingStatus}
                    className={`h-8 px-2.5 rounded-lg fintech-pill-inactive flex items-center gap-1.5 text-[10.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] cursor-pointer shrink-0 whitespace-nowrap ${vpsSnap.isLoadingStatus ? 'mfx-btn-skeleton opacity-90' : ''}`}
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Segarkan</span>
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {vpsSnap.isLoadingStatus && !health ? (
                    engines.map((eng) => (
                      <div
                        key={eng.key}
                        className="fintech-subcard rounded-xl px-3 py-2 flex items-center justify-between gap-2"
                      >
                        <div className="space-y-1.5 min-w-0 flex-1">
                          <SkeletonLine className="h-3 w-32" />
                          <SkeletonLine className="h-2.5 w-40" />
                        </div>
                        <SkeletonBox className="h-5 w-12 rounded-md shrink-0" />
                      </div>
                    ))
                  ) : (
                    engines.map((eng) => (
                      <div
                        key={eng.key}
                        className="fintech-subcard rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[10.5px] font-mono-num"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Activity className="w-3 h-3 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                            <span className="font-bold text-[#131722] dark:text-[#e5e5e5] truncate">
                              {eng.label}
                            </span>
                          </div>
                          <p className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a] truncate mt-0.5">
                            {sanitizeEngineDetail(eng.data?.detail)}
                          </p>
                        </div>
                        <span
                          className={`px-1.5 py-0.5 rounded-md border text-[9px] font-bold uppercase shrink-0 ${badgeClassForStatus(
                            eng.data?.status
                          )}`}
                        >
                          {labelForStatus(eng.data?.status)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            );
          })()}

          {/* Saved VPS 1-Tap Reconnect */}
          {renderSavedVpsCard()}

          {/* Card 2: Log Aktivitas VPS */}
          <section
            aria-label="Log Aktivitas VPS"
            className="fintech-card rounded-2xl p-4 flex flex-col gap-3"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#737373] dark:text-[#8a8a8a]">
                LOG AKTIVITAS VPS 24/7
              </span>
              <button
                type="button"
                disabled={vpsSnap.isLoadingStatus}
                onClick={() => void vpsAutoTradeService.refreshStatus(true)}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] hover:underline cursor-pointer whitespace-nowrap ${vpsSnap.isLoadingStatus ? 'mfx-btn-skeleton opacity-90' : ''}`}
              >
                <RefreshCw className="w-3 h-3" />
                <span>Segarkan</span>
              </button>
            </div>

            {vpsSnap.status?.logs && vpsSnap.status.logs.length > 0 ? (() => {
              const collapsedLogs: Array<{ ts: number; level: string; message: string; count: number }> = [];
              for (const entry of vpsSnap.status.logs) {
                const msg = String(entry.message || '').trim();
                const lvl = String(entry.level || 'info');
                const prev = collapsedLogs[collapsedLogs.length - 1];
                if (prev && prev.level === lvl && prev.message === msg) {
                  prev.count += 1;
                } else {
                  collapsedLogs.push({ ts: entry.ts, level: lvl, message: msg, count: 1 });
                }
                if (collapsedLogs.length >= 25) break;
              }
              return (
                <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-0.5">
                  {collapsedLogs.map((log, idx) => (
                    <div
                      key={`${log.ts}_${idx}`}
                      className="fintech-subcard rounded-xl px-3 py-2 flex items-center justify-between gap-2.5 text-[10.5px] font-mono-num"
                    >
                      <span
                        className={`leading-snug break-words min-w-0 flex-1 ${
                          log.level === 'error'
                            ? 'text-[#e11d48] dark:text-[#fb7185]'
                            : 'text-[#131722] dark:text-[#e5e5e5]'
                        }`}
                      >
                        {log.message}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {log.count > 1 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#ea580c]/12 text-[#c2410c] dark:text-[#fb923c] text-[9px] font-bold tabular-nums leading-none">
                            ×{log.count}
                          </span>
                        )}
                        <span className="text-[9.5px] text-[#737373] dark:text-[#8a8a8a] tabular-nums whitespace-nowrap">
                          {formatLogTime(log.ts)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              );
            })() : vpsSnap.isLoadingStatus ? (
              <div aria-busy="true" aria-label="Memuat log aktivitas VPS" className="space-y-1.5">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="fintech-subcard rounded-xl px-3 py-2.5 flex items-center justify-between gap-3">
                    <SkeletonLine className="h-3 w-3/4" />
                    <SkeletonLine className="h-2.5 w-14 shrink-0" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="fintech-subcard rounded-xl p-3.5 text-center text-[11px] font-mono-num text-[#737373] dark:text-[#8a8a8a]">
                Belum ada catatan log aktivitas dari VPS.
              </div>
            )}
          </section>
        </>
      ) : (
        <>
          {/* Saved VPS 1-Tap Reconnect when disconnected */}
          {renderSavedVpsCard()}

          {/* Not Connected Yet: Full Page Setup Form */}
          <section
            aria-label="Hubungkan Server VPS Baru"
            className="fintech-card rounded-2xl p-4 flex flex-col gap-3"
          >
            <div className="text-[10.5px] font-mono-num font-bold tracking-[0.12em] uppercase text-[#737373] dark:text-[#8a8a8a]">
              HUBUNGKAN SERVER VPS 24/7
            </div>
            {renderConnectionFormCard()}
          </section>
        </>
      )}
    </div>
  );
};
