import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Edit3,
  ExternalLink,
  Eye,
  EyeOff,
  Gauge,
  Globe,
  HardDrive,
  KeyRound,
  Loader2,
  Mail,
  Network,
  Plus,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  Server,
  ShieldAlert,
  Terminal,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import {
  formatIdr,
  formatRamLabel,
  isPortInNatRange,
  parseNatPortRange,
  vpsShopApi,
} from '../services/vpsShopService';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import type {
  VpsAlertsConfig,
  VpsAlertsUpdateInput,
  VpsDomainListResponse,
  VpsEventItem,
  VpsPanelLoginResponse,
  VpsPowerAction,
  VpsPrivateNetworkResponse,
  VpsResourceRange,
  VpsResourcesResponse,
  VpsShopCatalogResponse,
  VpsShopOrder,
  VpsSmtpInfoResponse,
} from '../types/vpsShop';

export interface VpsOrderManagePanelProps {
  order: VpsShopOrder;
  catalog: VpsShopCatalogResponse | null;
  selectedAgentPort: number | null;
  onSelectAgentPort: (port: number) => void;
  connectingAutoTrade: boolean;
  connectError: string | null;
  refreshingVps: boolean;
  onRefreshVps: () => void;
  onOrderUpdated: (order: VpsShopOrder) => void;
  onConnectAutoTrade: (effectiveAgentPort: number, forceManual?: boolean) => void;
  onBack: () => void;
}

type ManageTab = 'overview' | 'usage' | 'access' | 'network' | 'activity';

const VPS_NAME_RE = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;
const DOMAIN_NAME_RE =
  /^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

function isSafeExternalHttpUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function resolveSshCommand(vps: NonNullable<VpsShopOrder['vps']>): string {
  if (vps.sshCommand && vps.sshCommand.trim()) return vps.sshCommand.trim();
  if (!vps.publicIp) return '';
  const user = (vps.loginUser || 'root').trim() || 'root';
  const port = Number(vps.sshPort || 22);
  return port !== 22 ? `ssh -p ${port} ${user}@${vps.publicIp}` : `ssh ${user}@${vps.publicIp}`;
}

function vpsStatusMeta(status?: string | null): {
  label: string;
  dotCls: string;
  pillCls: string;
} {
  const s = String(status || '').toLowerCase();
  if (s === 'running') {
    return {
      label: 'Menyala',
      dotCls: 'bg-emerald-500',
      pillCls:
        'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    };
  }
  if (s === 'stopped') {
    return {
      label: 'Mati',
      dotCls: 'bg-neutral-400',
      pillCls:
        'bg-neutral-500/12 text-neutral-600 dark:text-neutral-300 border-neutral-400/30',
    };
  }
  if (s === 'paused') {
    return {
      label: 'Dijeda',
      dotCls: 'bg-amber-500',
      pillCls:
        'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30',
    };
  }
  if (s === 'error') {
    return {
      label: 'Error',
      dotCls: 'bg-red-500',
      pillCls: 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/30',
    };
  }
  return {
    label: s === 'creating' ? 'Membuat' : 'Menyiapkan',
    dotCls: 'bg-sky-500 animate-pulse',
    pillCls: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/30',
  };
}

function formatDateId(iso?: string | null, withTime = false): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

function formatBps(bps?: number | null): string {
  if (bps === null || bps === undefined || !Number.isFinite(bps)) return '0 bps';
  const abs = Math.max(0, bps);
  if (abs >= 1_000_000_000) return `${(abs / 1_000_000_000).toFixed(2)} Gbps`;
  if (abs >= 1_000_000) return `${(abs / 1_000_000).toFixed(2)} Mbps`;
  if (abs >= 1_000) return `${(abs / 1_000).toFixed(1)} Kbps`;
  return `${Math.round(abs)} bps`;
}

function formatBytes(bytes?: number | null): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
  const abs = Math.max(0, bytes);
  if (abs >= 1024 ** 3) return `${(abs / 1024 ** 3).toFixed(2)} GB`;
  if (abs >= 1024 ** 2) return `${(abs / 1024 ** 2).toFixed(1)} MB`;
  if (abs >= 1024) return `${(abs / 1024).toFixed(1)} KB`;
  return `${Math.round(abs)} B`;
}

function friendlyEventLabel(type: string): string {
  const map: Record<string, string> = {
    created: 'VPS dibuat',
    ready: 'VPS siap digunakan',
    start: 'VPS dinyalakan',
    started: 'VPS dinyalakan',
    stop: 'VPS dimatikan',
    stopped: 'VPS dimatikan',
    poweroff: 'VPS dimatikan paksa',
    reboot: 'VPS di-restart',
    rebooted: 'VPS di-restart',
    renamed: 'Nama VPS diubah',
    password_reset: 'Password root diganti',
    reinstall: 'OS di-install ulang',
    reinstalled: 'OS selesai di-install ulang',
    domain_added: 'Domain ditambahkan',
    domain_removed: 'Domain dihapus',
    subdomain_enabled: 'Subdomain sementara diaktifkan',
    subdomain_disabled: 'Subdomain sementara dinonaktifkan',
    private_network_enabled: 'Jaringan privat diaktifkan',
    private_network_disabled: 'Jaringan privat dinonaktifkan',
    ipv4_added: 'IPv4 ditambahkan',
    paused: 'VPS dijeda',
    resumed: 'VPS dilanjutkan',
    renewed: 'Masa aktif diperpanjang',
  };
  return map[type] || type.replace(/_/g, ' ');
}

function friendlyActorLabel(actor: string): string {
  if (actor === 'owner') return 'Pemilik';
  if (actor === 'system') return 'Sistem';
  if (actor === 'staff') return 'Admin Provider';
  if (actor.startsWith('agent:')) return `Agen`;
  return actor;
}

const MiniAreaChart: React.FC<{
  title: string;
  unit?: string;
  values: Array<number | null>;
  strokeColor: string;
  fillColor: string;
  maxValue?: number;
  formatter?: (n: number) => string;
  latestValue?: number | null;
}> = ({
  title,
  unit = '%',
  values,
  strokeColor,
  fillColor,
  maxValue,
  formatter,
  latestValue,
}) => {
  const cleanPoints = values.map((v, i) => ({
    i,
    v: v !== null && v !== undefined && Number.isFinite(v) ? v : null,
  }));
  const numericVals = cleanPoints.map((p) => p.v).filter((v): v is number => v !== null);
  const peak = numericVals.length > 0 ? Math.max(...numericVals) : 0;
  const computedMax = maxValue ?? (peak > 0 ? peak * 1.15 : 10);
  const lastVal =
    latestValue !== undefined
      ? latestValue
      : numericVals.length > 0
        ? numericVals[numericVals.length - 1]
        : null;

  const w = 320;
  const h = 84;
  const padY = 6;
  const count = Math.max(1, cleanPoints.length - 1);

  const segments: string[][] = [];
  let current: string[] = [];
  let firstX: number | null = null;
  let lastX = 0;

  cleanPoints.forEach(({ i, v }) => {
    if (v === null) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      return;
    }
    const x = (i / count) * w;
    const ratio = computedMax > 0 ? Math.min(1, Math.max(0, v / computedMax)) : 0;
    const y = h - padY - ratio * (h - padY * 2);
    if (firstX === null) firstX = x;
    lastX = x;
    current.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  });
  if (current.length > 0) segments.push(current);

  const formatDisplay = (n: number | null) => {
    if (n === null || !Number.isFinite(n)) return '—';
    return formatter ? formatter(n) : `${n.toFixed(1)}${unit}`;
  };

  return (
    <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="font-bold text-[#131722] dark:text-[#e5e5e5]">{title}</span>
        <span className="font-mono font-bold text-[#131722] dark:text-white">
          {formatDisplay(lastVal)}
        </span>
      </div>
      {numericVals.length === 0 ? (
        <div className="h-[72px] flex items-center justify-center text-[10.5px] text-neutral-400">
          Belum ada data metrik
        </div>
      ) : (
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-[76px] overflow-visible" preserveAspectRatio="none">
          <line x1="0" y1={h - padY} x2={w} y2={h - padY} stroke="currentColor" className="text-neutral-200 dark:text-neutral-700" strokeWidth="1" />
          <line x1="0" y1={h / 2} x2={w} y2={h / 2} stroke="currentColor" className="text-neutral-200/70 dark:text-neutral-700/60" strokeDasharray="3 3" strokeWidth="1" />
          {segments.map((pts, idx) => {
            const firstPt = pts[0].split(',')[0];
            const lastPt = pts[pts.length - 1].split(',')[0];
            const areaD = `M ${firstPt},${h - padY} L ${pts.join(' L ')} L ${lastPt},${h - padY} Z`;
            const lineD = `M ${pts.join(' L ')}`;
            return (
              <g key={idx}>
                <path d={areaD} fill={fillColor} />
                <path d={lineD} fill="none" stroke={strokeColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </g>
            );
          })}
          {firstX !== null && segments.length === 0 && (
            <circle cx={lastX} cy={h - padY} r="2" fill={strokeColor} />
          )}
        </svg>
      )}
      <div className="flex items-center justify-between text-[10px] text-neutral-500 font-mono">
        <span>Puncak: {formatDisplay(numericVals.length > 0 ? peak : null)}</span>
        <span>Skala maks: {formatter ? formatter(computedMax) : `${Math.round(computedMax)}${unit}`}</span>
      </div>
    </div>
  );
};

export const VpsOrderManagePanel: React.FC<VpsOrderManagePanelProps> = ({
  order,
  catalog,
  selectedAgentPort,
  onSelectAgentPort,
  connectingAutoTrade,
  connectError,
  refreshingVps,
  onRefreshVps,
  onOrderUpdated,
  onConnectAutoTrade,
  onBack,
}) => {
  const vps = order.vps!;
  const [activeTab, setActiveTab] = useState<ManageTab>('overview');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);

  // Power & rename state
  const [powerBusy, setPowerBusy] = useState<VpsPowerAction | null>(null);
  const [confirmPoweroff, setConfirmPoweroff] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(order.vpsName);
  const [renaming, setRenaming] = useState(false);

  // Custom NAT port input
  const [customPortInput, setCustomPortInput] = useState('');
  const [customPortError, setCustomPortError] = useState<string | null>(null);

  // Alerts state
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [alertsData, setAlertsData] = useState<VpsAlertsConfig | null>(null);
  const [alertsLoading, setAlertsLoading] = useState(false);
  const [alertsSaving, setAlertsSaving] = useState(false);

  // Resources state
  const [resourceRange, setResourceRange] = useState<VpsResourceRange>('24h');
  const [resources, setResources] = useState<VpsResourcesResponse | null>(null);
  const [resourcesLoading, setResourcesLoading] = useState(false);
  const [resourcesError, setResourcesError] = useState<string | null>(null);

  // Access tab state
  const [newPassword, setNewPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);
  const [panelLogin, setPanelLogin] = useState<VpsPanelLoginResponse | null>(null);
  const [panelLoginLoading, setPanelLoginLoading] = useState(false);
  const [panelLoginErr, setPanelLoginErr] = useState<string | null>(null);

  const [reinstallOs, setReinstallOs] = useState(order.osKey);
  const [reinstallTemplate, setReinstallTemplate] = useState('');
  const [reinstallTemplateAgreed, setReinstallTemplateAgreed] = useState(false);
  const [reinstallPassword, setReinstallPassword] = useState('');
  const [showReinstallPw, setShowReinstallPw] = useState(false);
  const [reinstallSshKey, setReinstallSshKey] = useState('');
  const [reinstallConfirmWipe, setReinstallConfirmWipe] = useState(false);
  const [reinstallModalOpen, setReinstallModalOpen] = useState(false);
  const [reinstalling, setReinstalling] = useState(false);
  const [reinstallErr, setReinstallErr] = useState<string | null>(null);

  // Network tab state
  const [domains, setDomains] = useState<VpsDomainListResponse | null>(null);
  const [domainsLoading, setDomainsLoading] = useState(false);
  const [domainsErr, setDomainsErr] = useState<string | null>(null);
  const [newDomain, setNewDomain] = useState('');
  const [newDomainPort, setNewDomainPort] = useState('80');
  const [newDomainTujuan, setNewDomainTujuan] = useState<'situs' | 'panel'>('situs');
  const [newDomainWaitDns, setNewDomainWaitDns] = useState(true);
  const [domainBusy, setDomainBusy] = useState(false);
  const [editingDomainPorts, setEditingDomainPorts] = useState<Record<string, string>>({});
  const [subdomainPortInput, setSubdomainPortInput] = useState('80');
  const [confirmDeleteDomain, setConfirmDeleteDomain] = useState<string | null>(null);
  const [confirmDisableSubdomain, setConfirmDisableSubdomain] = useState(false);

  const [privNet, setPrivNet] = useState<VpsPrivateNetworkResponse | null>(null);
  const [privNetLoading, setPrivNetLoading] = useState(false);
  const [privNetBusy, setPrivNetBusy] = useState(false);

  const [smtp, setSmtp] = useState<VpsSmtpInfoResponse | null>(null);
  const [smtpLoading, setSmtpLoading] = useState(false);
  const [smtpDomain, setSmtpDomain] = useState('');
  const [smtpKind, setSmtpKind] = useState<'transaksional' | 'newsletter' | 'server_email'>('transaksional');
  const [smtpVolume, setSmtpVolume] = useState('100');
  const [smtpNote, setSmtpNote] = useState('');
  const [smtpAgree, setSmtpAgree] = useState(false);
  const [smtpBusy, setSmtpBusy] = useState(false);
  const [smtpErr, setSmtpErr] = useState<string | null>(null);

  // Activity tab state
  const [events, setEvents] = useState<VpsEventItem[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventsErr, setEventsErr] = useState<string | null>(null);

  useEffect(() => {
    setDraftName(order.vpsName);
  }, [order.vpsName]);

  useEffect(() => {
    setReinstallOs(order.osKey);
  }, [order.osKey]);

  const sshPort = Number(vps.sshPort || 22);
  const sshCmd = resolveSshCommand(vps);
  const statusMeta = vpsStatusMeta(vps.vpsStatus);
  const isRunning = String(vps.vpsStatus).toLowerCase() === 'running';
  const isStopped = String(vps.vpsStatus).toLowerCase() === 'stopped';
  const safePanelUrl = isSafeExternalHttpUrl(vps.panelUrl) ? vps.panelUrl! : null;

  const natRange = useMemo(
    () => parseNatPortRange(vps.ports, sshPort, vps.sharedPorts),
    [vps.ports, sshPort, vps.sharedPorts]
  );

  const effectiveAgentPort =
    selectedAgentPort && isPortInNatRange(selectedAgentPort, natRange, sshPort)
      ? selectedAgentPort
      : natRange.usablePorts[0] || 3847;

  const osLabel = useMemo(() => {
    const found = catalog?.osList.find((o) => o.key === order.osKey);
    return found?.label || order.osKey;
  }, [catalog, order.osKey]);

  const locationLabel = useMemo(() => {
    const key = vps.location || order.locationKey || '';
    if (!key) return null;
    const match = catalog?.locations.find((l) => l.key === key);
    return match ? `${match.name}${match.city ? ` (${match.city})` : ''}` : key.toUpperCase();
  }, [catalog, vps.location, order.locationKey]);

  const compatibleReinstallTemplates = useMemo(() => {
    if (!catalog) return [];
    return catalog.templates.filter(
      (t) =>
        order.ramMb >= t.minRamMb &&
        order.diskGb >= t.minDiskGb &&
        (t.os.length === 0 || !reinstallOs || t.os.includes(reinstallOs))
    );
  }, [catalog, order.ramMb, order.diskGb, reinstallOs]);

  const daysRemaining = useMemo(() => {
    if (!vps.currentPeriodEnd) return null;
    const diff = Date.parse(vps.currentPeriodEnd) - Date.now();
    if (!Number.isFinite(diff)) return null;
    return Math.max(0, Math.ceil(diff / 86_400_000));
  }, [vps.currentPeriodEnd]);

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    if (type === 'success') {
      setBannerSuccess(msg);
      setBannerError(null);
      setTimeout(() => setBannerSuccess((c) => (c === msg ? null : c)), 3500);
    } else {
      setBannerError(msg);
      setBannerSuccess(null);
    }
  };

  const copyText = (text: string, key: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1800);
  };

  // Lazy loaders
  const loadAlerts = useCallback(async () => {
    setAlertsLoading(true);
    try {
      const data = await vpsShopApi.getAlerts(order.id);
      setAlertsData(data);
    } catch (err: any) {
      showToast(err?.message || 'Gagal memuat pengaturan peringatan.', 'error');
    } finally {
      setAlertsLoading(false);
    }
  }, [order.id]);

  const loadResources = useCallback(
    async (range: VpsResourceRange) => {
      setResourcesLoading(true);
      setResourcesError(null);
      try {
        const data = await vpsShopApi.getResources(order.id, range);
        setResources(data);
      } catch (err: any) {
        setResourcesError(err?.message || 'Gagal memuat metrik pemakaian VPS.');
      } finally {
        setResourcesLoading(false);
      }
    },
    [order.id]
  );

  const loadNetworkData = useCallback(async () => {
    setDomainsLoading(true);
    setDomainsErr(null);
    setPrivNetLoading(true);
    setSmtpLoading(true);
    const [domRes, pnRes, smtpRes] = await Promise.allSettled([
      vpsShopApi.getDomains(order.id),
      vpsShopApi.getPrivateNetwork(order.id),
      vpsShopApi.getSmtp(order.id),
    ]);
    if (domRes.status === 'fulfilled') {
      setDomains(domRes.value);
      setSubdomainPortInput(String(domRes.value.subdomain_port || 80));
    } else {
      setDomainsErr(domRes.reason?.message || 'Gagal memuat domain VPS.');
    }
    setDomainsLoading(false);
    if (pnRes.status === 'fulfilled') setPrivNet(pnRes.value);
    setPrivNetLoading(false);
    if (smtpRes.status === 'fulfilled') setSmtp(smtpRes.value);
    setSmtpLoading(false);
  }, [order.id]);

  const loadEvents = useCallback(async () => {
    setEventsLoading(true);
    setEventsErr(null);
    try {
      const res = await vpsShopApi.getEvents(order.id);
      setEvents(Array.isArray(res.events) ? res.events : []);
    } catch (err: any) {
      setEventsErr(err?.message || 'Gagal memuat riwayat aktivitas.');
    } finally {
      setEventsLoading(false);
    }
  }, [order.id]);

  useEffect(() => {
    if (activeTab === 'usage') void loadResources(resourceRange);
    if (activeTab === 'network') void loadNetworkData();
    if (activeTab === 'activity') void loadEvents();
  }, [activeTab, resourceRange, loadResources, loadNetworkData, loadEvents]);

  // Handlers
  const handlePower = async (action: VpsPowerAction) => {
    setPowerBusy(action);
    setConfirmPoweroff(false);
    setBannerError(null);
    try {
      const res = await vpsShopApi.powerAction(order.id, action);
      onOrderUpdated(res.order);
      const labelMap: Record<VpsPowerAction, string> = {
        start: 'Perintah nyalakan VPS dikirim.',
        stop: 'Perintah matikan VPS dikirim.',
        reboot: 'VPS sedang di-restart.',
        poweroff: 'Perintah matikan paksa dikirim.',
      };
      showToast(labelMap[action], 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menjalankan aksi daya VPS.', 'error');
    } finally {
      setPowerBusy(null);
    }
  };

  const handleRename = async () => {
    const clean = draftName.trim().toLowerCase();
    if (!VPS_NAME_RE.test(clean)) {
      showToast('Nama VPS harus 3–32 karakter (huruf kecil, angka, tanda hubung -).', 'error');
      return;
    }
    setRenaming(true);
    try {
      const res = await vpsShopApi.renameVps(order.id, clean);
      onOrderUpdated(res.order);
      setEditingName(false);
      showToast('Nama VPS berhasil diperbarui.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengubah nama VPS.', 'error');
    } finally {
      setRenaming(false);
    }
  };

  const handleApplyCustomPort = () => {
    const parsed = Math.round(Number(customPortInput));
    if (!Number.isInteger(parsed) || parsed < 1024 || parsed > 65535) {
      setCustomPortError('Port harus antara 1024–65535.');
      return;
    }
    if (parsed === sshPort) {
      setCustomPortError(`Tidak boleh sama dengan Port SSH (${sshPort}).`);
      return;
    }
    if (natRange.isSharedNat && !isPortInNatRange(parsed, natRange, sshPort)) {
      setCustomPortError(`Port harus di dalam rentang NAT ${natRange.label}.`);
      return;
    }
    setCustomPortError(null);
    onSelectAgentPort(parsed);
    copyText(String(parsed), `custom_port`);
  };

  const handleSaveAlerts = async () => {
    if (!alertsData) return;
    setAlertsSaving(true);
    try {
      const payload: VpsAlertsUpdateInput = {
        enabled: alertsData.enabled,
        on_down: alertsData.on_down,
        on_disk: alertsData.on_disk,
        on_cpu: alertsData.on_cpu,
        on_ram: alertsData.on_ram,
        via_email: alertsData.via_email,
        via_telegram: alertsData.via_telegram,
      };
      const updated = await vpsShopApi.updateAlerts(order.id, payload);
      setAlertsData(updated);
      showToast('Pengaturan peringatan server disimpan.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Gagal menyimpan pengaturan peringatan.', 'error');
    } finally {
      setAlertsSaving(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    setPwErr(null);
    if (newPassword.length < 8 || newPassword.length > 128) {
      setPwErr('Password root Linux harus 8–128 karakter.');
      return;
    }
    setPwSaving(true);
    try {
      const res = await vpsShopApi.resetPassword(order.id, newPassword);
      setNewPassword('');
      setPwMsg(res.message || 'Password root berhasil diperbarui.');
      onOrderUpdated({ ...order, hasSavedPassword: false });
    } catch (err: any) {
      setPwErr(err?.message || 'Gagal mengganti password root.');
    } finally {
      setPwSaving(false);
    }
  };

  const handleLoadPanelLogin = async () => {
    setPanelLoginLoading(true);
    setPanelLoginErr(null);
    try {
      const data = await vpsShopApi.getPanelLogin(order.id);
      setPanelLogin(data);
    } catch (err: any) {
      setPanelLoginErr(err?.message || 'Info login panel belum tersedia.');
    } finally {
      setPanelLoginLoading(false);
    }
  };

  const handleConfirmReinstall = async () => {
    setReinstallErr(null);
    if (!reinstallConfirmWipe) {
      setReinstallErr('Centang konfirmasi penghapusan seluruh data disk.');
      return;
    }
    if (!reinstallPassword && !reinstallSshKey.trim()) {
      setReinstallErr('Isi password root baru atau SSH public key.');
      return;
    }
    if (reinstallPassword && (reinstallPassword.length < 8 || reinstallPassword.length > 128)) {
      setReinstallErr('Password root harus 8–128 karakter.');
      return;
    }
    setReinstalling(true);
    try {
      const res = await vpsShopApi.reinstallVps(order.id, {
        os: reinstallOs,
        ...(reinstallPassword ? { password: reinstallPassword } : {}),
        ...(reinstallSshKey.trim() ? { sshKey: reinstallSshKey.trim() } : {}),
        ...(reinstallTemplate ? { template: reinstallTemplate, templateAgreed: reinstallTemplateAgreed } : {}),
        confirmWipe: true,
      });
      setReinstallPassword('');
      setReinstallSshKey('');
      setReinstallConfirmWipe(false);
      setReinstallModalOpen(false);
      onOrderUpdated(res.order);
      showToast('Install ulang OS dimulai. Tunggu beberapa menit hingga siap.', 'success');
      setActiveTab('overview');
    } catch (err: any) {
      setReinstallErr(err?.message || 'Gagal menjalankan install ulang OS.');
    } finally {
      setReinstalling(false);
    }
  };

  const handleAddDomain = async (e: React.FormEvent) => {
    e.preventDefault();
    const d = newDomain.trim().toLowerCase();
    if (!DOMAIN_NAME_RE.test(d)) {
      setDomainsErr('Format domain tidak valid (contoh: app.domainku.com).');
      return;
    }
    const p = Math.round(Number(newDomainPort));
    if (!Number.isInteger(p) || p < 80 || p > 65535) {
      setDomainsErr('Port target domain harus antara 80–65535.');
      return;
    }
    setDomainBusy(true);
    setDomainsErr(null);
    try {
      const res = await vpsShopApi.addDomain(order.id, {
        domain: d,
        port: p,
        tujuan: newDomainTujuan,
        tunggu_dns: newDomainWaitDns,
      });
      setDomains(res);
      setNewDomain('');
      showToast(
        res.hasil?.message ||
          (res.hasil?.status === 'menunggu'
            ? `Domain ${d} masuk antrean menunggu DNS/TXT.`
            : `Domain ${d} berhasil ditambahkan.`),
        'success'
      );
    } catch (err: any) {
      setDomainsErr(err?.message || 'Gagal menambahkan domain.');
    } finally {
      setDomainBusy(false);
    }
  };

  const handleUpdateDomainPort = async (domain: string) => {
    const raw = editingDomainPorts[domain];
    const p = Math.round(Number(raw));
    if (!Number.isInteger(p) || p < 80 || p > 65535) {
      setDomainsErr('Port harus antara 80–65535.');
      return;
    }
    setDomainBusy(true);
    setDomainsErr(null);
    try {
      const res = await vpsShopApi.updateDomainPort(order.id, domain, p);
      setDomains(res);
      showToast(`Port ${domain} diubah ke ${p}.`, 'success');
    } catch (err: any) {
      setDomainsErr(err?.message || 'Gagal mengubah port domain.');
    } finally {
      setDomainBusy(false);
    }
  };

  const handleDeleteDomain = async (domain: string) => {
    setDomainBusy(true);
    setConfirmDeleteDomain(null);
    setDomainsErr(null);
    try {
      const res = await vpsShopApi.deleteDomain(order.id, domain);
      setDomains(res);
      showToast(`Domain ${domain} dihapus.`, 'success');
    } catch (err: any) {
      setDomainsErr(err?.message || 'Gagal menghapus domain.');
    } finally {
      setDomainBusy(false);
    }
  };

  const handleToggleSubdomain = async (enable: boolean) => {
    setDomainBusy(true);
    setConfirmDisableSubdomain(false);
    setDomainsErr(null);
    try {
      const res = enable
        ? await vpsShopApi.enableSubdomain(order.id)
        : await vpsShopApi.disableSubdomain(order.id);
      setDomains(res);
      if (res.subdomain_port) setSubdomainPortInput(String(res.subdomain_port));
      showToast(
        enable ? 'Subdomain sementara diaktifkan.' : 'Subdomain sementara dinonaktifkan.',
        'success'
      );
    } catch (err: any) {
      setDomainsErr(err?.message || 'Gagal memperbarui subdomain sementara.');
    } finally {
      setDomainBusy(false);
    }
  };

  const handleUpdateSubdomainPort = async () => {
    const p = Math.round(Number(subdomainPortInput));
    if (!Number.isInteger(p) || p < 80 || p > 65535) {
      setDomainsErr('Port subdomain harus antara 80–65535.');
      return;
    }
    setDomainBusy(true);
    setDomainsErr(null);
    try {
      const res = await vpsShopApi.updateSubdomainPort(order.id, p);
      setDomains(res);
      showToast(`Port subdomain diubah ke ${p}.`, 'success');
    } catch (err: any) {
      setDomainsErr(err?.message || 'Gagal mengubah port subdomain.');
    } finally {
      setDomainBusy(false);
    }
  };

  const handleTogglePrivateNetwork = async () => {
    if (!privNet) return;
    setPrivNetBusy(true);
    try {
      const res = await vpsShopApi.updatePrivateNetwork(order.id, !privNet.enabled);
      setPrivNet(res);
      onOrderUpdated({
        ...order,
        vps: {
          ...vps,
          privateNetwork: res.enabled,
          privateIp: res.private_ip,
        },
      });
      showToast(
        res.enabled ? 'Jaringan privat diaktifkan.' : 'Jaringan privat dinonaktifkan.',
        'success'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal memperbarui jaringan privat.', 'error');
    } finally {
      setPrivNetBusy(false);
    }
  };

  const handleSubmitSmtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSmtpErr(null);
    const d = smtpDomain.trim().toLowerCase();
    if (!DOMAIN_NAME_RE.test(d)) {
      setSmtpErr('Format domain pengirim tidak valid.');
      return;
    }
    const vol = Math.round(Number(smtpVolume));
    if (!Number.isInteger(vol) || vol < 1 || vol > 1_000_000) {
      setSmtpErr('Volume per hari harus 1–1.000.000 email.');
      return;
    }
    if (!smtpAgree) {
      setSmtpErr('Centang persetujuan aturan anti-spam.');
      return;
    }
    setSmtpBusy(true);
    try {
      const res = await vpsShopApi.requestSmtp(order.id, {
        sender_domain: d,
        mail_kind: smtpKind,
        volume_per_day: vol,
        ...(smtpNote.trim() ? { note: smtpNote.trim() } : {}),
        agree: true,
      });
      setSmtp(res);
      showToast('Pengajuan pembukaan port 25 / SMTP dikirim.', 'success');
    } catch (err: any) {
      setSmtpErr(err?.message || 'Gagal mengajukan SMTP.');
    } finally {
      setSmtpBusy(false);
    }
  };

  const handleCancelSmtp = async () => {
    setSmtpBusy(true);
    setSmtpErr(null);
    try {
      const res = await vpsShopApi.cancelSmtp(order.id);
      setSmtp(res);
      showToast('Pengajuan SMTP dibatalkan.', 'success');
    } catch (err: any) {
      setSmtpErr(err?.message || 'Gagal membatalkan pengajuan SMTP.');
    } finally {
      setSmtpBusy(false);
    }
  };

  const inputCls =
    'w-full h-9 px-3 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-xs text-[#131722] dark:text-[#e5e5e5] outline-none focus:border-[#ea580c]';

  const tabs: Array<{ id: ManageTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Ringkasan', icon: <Server className="w-3.5 h-3.5" /> },
    { id: 'usage', label: 'Pemakaian', icon: <Gauge className="w-3.5 h-3.5" /> },
    { id: 'access', label: 'Akses', icon: <KeyRound className="w-3.5 h-3.5" /> },
    { id: 'network', label: 'Jaringan', icon: <Globe className="w-3.5 h-3.5" /> },
    { id: 'activity', label: 'Aktivitas', icon: <Activity className="w-3.5 h-3.5" /> },
  ];

  const activeAlertsCount = alertsData?.active?.length || 0;

  return (
    <div className="space-y-3.5">
      {/* Main Management Card */}
      <div className="fintech-card rounded-2xl p-4 sm:p-5 space-y-4">
        {/* Back & Eyebrow */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="text-xs font-semibold text-neutral-500 hover:text-[#ea580c] inline-flex items-center gap-1 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Pesanan Saya</span>
          </button>
          <span className="text-[10px] font-mono uppercase tracking-wider text-neutral-500">
            Order #{order.id.slice(-8)}
          </span>
        </div>

        {/* Title & Inline Rename */}
        <div className="space-y-2.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-neutral-500">
            VPS · {osLabel}
          </div>

          {editingName ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={draftName}
                onChange={(e) =>
                  setDraftName(
                    e.target.value
                      .toLowerCase()
                      .replace(/[^a-z0-9-]/g, '')
                      .slice(0, 32)
                  )
                }
                placeholder="nama-vps-baru"
                disabled={renaming}
                className={`${inputCls} font-mono font-bold`}
              />
              <button
                type="button"
                disabled={renaming}
                onClick={() => void handleRename()}
                className={`h-9 px-3 rounded-xl ${BTN_PRIMARY_FINTECH} text-xs font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer`}
              >
                {renaming ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>Simpan</span>
              </button>
              <button
                type="button"
                disabled={renaming}
                onClick={() => {
                  setEditingName(false);
                  setDraftName(order.vpsName);
                }}
                aria-label="Batal ubah nama"
                className="h-9 w-9 rounded-xl border border-neutral-200 dark:border-[#2a2e39] inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <h2 className="text-xl sm:text-2xl font-black tracking-tight text-[#131722] dark:text-white truncate">
                {order.vpsName}
              </h2>
              <button
                type="button"
                onClick={() => setEditingName(true)}
                title="Ubah nama VPS"
                aria-label="Ubah nama VPS"
                className="h-7 w-7 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-neutral-500 hover:text-[#ea580c] hover:border-[#ea580c] inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* SSH Command Bar matching TokenKoding screenshot */}
          {sshCmd && (
            <div className="rounded-xl p-2 pl-3 bg-neutral-100/90 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Terminal className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                <code className="text-[11px] sm:text-xs font-mono text-[#131722] dark:text-[#e5e5e5] truncate">
                  {sshCmd}
                </code>
              </div>
              <button
                type="button"
                onClick={() => copyText(sshCmd, 'ssh_top')}
                className="h-7 px-2.5 rounded-lg bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] text-[11px] font-bold text-[#131722] dark:text-neutral-200 hover:border-[#ea580c] inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {copiedKey === 'ssh_top' ? (
                  <Check className="w-3 h-3 text-emerald-500" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedKey === 'ssh_top' ? 'Disalin' : 'Salin'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Status Pill & Action Bar matching TokenKoding screenshot */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`h-8 px-3 rounded-full text-xs font-bold border inline-flex items-center gap-1.5 ${statusMeta.pillCls}`}
          >
            <span className={`w-2 h-2 rounded-full ${statusMeta.dotCls}`} />
            <span>{statusMeta.label}</span>
          </span>

          {isStopped ? (
            <button
              type="button"
              disabled={powerBusy !== null}
              onClick={() => void handlePower('start')}
              className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {powerBusy === 'start' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Power className="w-3.5 h-3.5" />
              )}
              <span>Nyalakan</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={powerBusy !== null || !isRunning}
                onClick={() => void handlePower('reboot')}
                className="h-8 px-3 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#1e222d] hover:border-[#ea580c] text-xs font-semibold text-[#131722] dark:text-[#e5e5e5] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {powerBusy === 'reboot' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>Restart</span>
              </button>

              <button
                type="button"
                disabled={powerBusy !== null || !isRunning}
                onClick={() => void handlePower('stop')}
                className="h-8 px-3 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#1e222d] hover:border-red-400 text-xs font-semibold text-[#131722] dark:text-[#e5e5e5] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {powerBusy === 'stop' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Power className="w-3.5 h-3.5" />
                )}
                <span>Matikan</span>
              </button>
            </>
          )}

          <button
            type="button"
            disabled={refreshingVps || powerBusy !== null}
            onClick={onRefreshVps}
            className="h-8 px-3 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#1e222d] hover:border-[#ea580c] text-xs font-semibold text-[#131722] dark:text-[#e5e5e5] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshingVps ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>

          {isRunning && (
            <button
              type="button"
              disabled={powerBusy !== null}
              onClick={() => setConfirmPoweroff(true)}
              className="h-8 px-2.5 rounded-xl border border-red-200 dark:border-red-500/30 text-[11px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/10 inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Zap className="w-3 h-3" />
              <span>Matikan Paksa</span>
            </button>
          )}
        </div>

        {/* Inline Confirm Poweroff */}
        {confirmPoweroff && (
          <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
            <div className="flex items-start gap-2 text-red-700 dark:text-red-300">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Mematikan paksa memutus daya seketika dan dapat merusak data yang belum tersimpan. Lanjutkan?
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setConfirmPoweroff(false)}
                className="h-8 px-3 rounded-lg border border-neutral-300 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={powerBusy !== null}
                onClick={() => void handlePower('poweroff')}
                className="h-8 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
              >
                Ya, Matikan Paksa
              </button>
            </div>
          </div>
        )}

        {/* Notifications */}
        {bannerError && (
          <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-300 flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{bannerError}</span>
            </div>
            <button type="button" onClick={() => setBannerError(null)} className="cursor-pointer shrink-0">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        {bannerSuccess && (
          <div className="rounded-xl p-3 bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{bannerSuccess}</span>
          </div>
        )}
        {vps.lastError && (
          <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="break-words">{vps.lastError}</span>
          </div>
        )}

        {/* 4 Summary Cards matching TokenKoding screenshot */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39]">
            <div className="text-[10.5px] text-neutral-500">Status</div>
            <div className="text-sm font-black text-[#131722] dark:text-white mt-0.5">
              {statusMeta.label}
            </div>
            <div className="text-[10px] text-neutral-500 mt-0.5 truncate">
              {vps.readyAt ? `siap ${formatDateId(vps.readyAt)}` : vps.setupStatus || '—'}
            </div>
          </div>

          <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39]">
            <div className="text-[10.5px] text-neutral-500">Paket</div>
            <div className="text-sm font-black font-mono text-[#131722] dark:text-white mt-0.5 truncate">
              {formatIdr(order.unitMonthlyIdr)}/bln
            </div>
            <div className="text-[10px] text-neutral-500 mt-0.5 leading-snug">
              {order.vcpu} vCPU · {formatRamLabel(order.ramMb)} · {vps.totalDiskGb || order.diskGb} GB
            </div>
          </div>

          <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39]">
            <div className="text-[10.5px] text-neutral-500">Sistem operasi</div>
            <div className="text-sm font-black text-[#131722] dark:text-white mt-0.5 truncate">
              {osLabel}
            </div>
            <div className="text-[10px] text-neutral-500 mt-0.5 truncate">
              akses root penuh
            </div>
          </div>

          <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39]">
            <div className="text-[10.5px] text-neutral-500">Aktif hingga</div>
            <div className="text-sm font-black font-mono text-[#131722] dark:text-white mt-0.5 truncate">
              {formatDateId(vps.currentPeriodEnd)}
            </div>
            <div className="text-[10px] text-neutral-500 mt-0.5 truncate">
              {daysRemaining !== null ? `${daysRemaining} hari tersisa` : `${order.periods} bulan`}
            </div>
          </div>
        </div>

        {/* Navigation Tabs matching TokenKoding screenshot */}
        <div className="border-b border-neutral-200 dark:border-[#2a2e39] -mx-4 px-4 sm:-mx-5 sm:px-5 overflow-x-auto no-scrollbar">
          <div className="flex items-center gap-1 min-w-max">
            {tabs.map((t) => {
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id)}
                  className={`h-9 px-3 text-xs font-bold inline-flex items-center gap-1.5 border-b-2 transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'border-[#ea580c] text-[#ea580c]'
                      : 'border-transparent text-neutral-500 hover:text-[#131722] dark:hover:text-neutral-200'
                  }`}
                >
                  {t.icon}
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* ==================== TAB: RINGKASAN ==================== */}
        {activeTab === 'overview' && (
          <div className="space-y-3.5">
            {/* Quick action buttons matching screenshot */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={connectingAutoTrade || !isRunning}
                onClick={() => onConnectAutoTrade(effectiveAgentPort)}
                className="h-11 px-3 rounded-xl border-2 border-[#ea580c]/70 bg-[#ea580c]/6 hover:bg-[#ea580c]/12 text-[#131722] dark:text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {connectingAutoTrade ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
                ) : (
                  <Terminal className="w-4 h-4 text-[#ea580c]" />
                )}
                <span className="truncate">Auto-Trade Bot</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !alertsOpen;
                  setAlertsOpen(next);
                  if (next && !alertsData) void loadAlerts();
                }}
                className={`h-11 px-3 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  alertsOpen
                    ? 'border-[#ea580c] bg-[#ea580c]/10 text-[#ea580c]'
                    : 'border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#1e222d] text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]'
                }`}
              >
                <Bell className="w-4 h-4" />
                <span>Peringatan</span>
                {activeAlertsCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-mono leading-none">
                    {activeAlertsCount}
                  </span>
                )}
              </button>
            </div>

            {/* Inline Alerts Card */}
            {alertsOpen && (
              <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#131722] dark:text-white inline-flex items-center gap-1.5">
                    <Bell className="w-3.5 h-3.5 text-[#ea580c]" />
                    <span>Pengaturan Peringatan Server</span>
                  </div>
                  <button
                    type="button"
                    disabled={alertsLoading}
                    onClick={() => void loadAlerts()}
                    className="text-[10.5px] font-semibold text-neutral-500 hover:text-[#ea580c] cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${alertsLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>

                {alertsLoading && !alertsData ? (
                  <div className="py-3 text-center text-xs text-neutral-500 inline-flex items-center justify-center gap-1.5 w-full">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Memuat pengaturan peringatan...</span>
                  </div>
                ) : alertsData ? (
                  <div className="space-y-3">
                    {alertsData.active && alertsData.active.length > 0 && (
                      <div className="rounded-lg p-2.5 bg-red-500/10 border border-red-500/30 text-[11px] text-red-700 dark:text-red-300 space-y-1">
                        <div className="font-bold">Peringatan Aktif Saat Ini:</div>
                        {alertsData.active.map((a, idx) => (
                          <div key={idx}>
                            • {a.kind.toUpperCase()} sejak {formatDateId(a.since, true)}
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {(
                        [
                          ['enabled', 'Aktifkan Peringatan'],
                          ['on_down', 'Server Down / Mati'],
                          ['on_disk', 'Disk Hampir Penuh'],
                          ['on_cpu', 'CPU Tinggi'],
                          ['on_ram', 'RAM Tinggi'],
                          ['via_email', 'Notifikasi Email'],
                          ['via_telegram', 'Notifikasi Telegram'],
                        ] as const
                      ).map(([field, label]) => (
                        <label
                          key={field}
                          className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] cursor-pointer"
                        >
                          <span className="text-[11px] font-semibold text-[#131722] dark:text-[#e5e5e5]">
                            {label}
                          </span>
                          <input
                            type="checkbox"
                            checked={Boolean(alertsData[field])}
                            onChange={(e) =>
                              setAlertsData((prev) =>
                                prev ? { ...prev, [field]: e.target.checked } : prev
                              )
                            }
                            className="accent-[#ea580c] w-4 h-4"
                          />
                        </label>
                      ))}
                    </div>

                    <button
                      type="button"
                      disabled={alertsSaving}
                      onClick={() => void handleSaveAlerts()}
                      className={`w-full h-9 rounded-full ${BTN_PRIMARY_FINTECH} text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60`}
                    >
                      {alertsSaving ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      <span>Simpan Peringatan</span>
                    </button>
                  </div>
                ) : null}
              </div>
            )}

            {/* Connection Details Grid */}
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <button
                type="button"
                disabled={!vps.publicIp}
                onClick={() => copyText(vps.publicIp || '', 'ip')}
                className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c]/60 text-left cursor-pointer disabled:cursor-default"
              >
                <div className="flex items-center justify-between text-[10px] text-neutral-500">
                  <span>IP Publik</span>
                  {vps.publicIp &&
                    (copiedKey === 'ip' ? (
                      <Check className="w-3 h-3 text-emerald-500" />
                    ) : (
                      <Copy className="w-3 h-3 opacity-60" />
                    ))}
                </div>
                <div className="font-mono font-bold truncate mt-0.5 text-[#131722] dark:text-[#e5e5e5]">
                  {vps.publicIp || '—'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => copyText(vps.loginUser || 'root', 'user')}
                className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c]/60 text-left cursor-pointer"
              >
                <div className="flex items-center justify-between text-[10px] text-neutral-500">
                  <span>User Login</span>
                  {copiedKey === 'user' ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <Copy className="w-3 h-3 opacity-60" />
                  )}
                </div>
                <div className="font-mono font-bold truncate mt-0.5 text-[#131722] dark:text-[#e5e5e5]">
                  {vps.loginUser || 'root'}
                </div>
              </button>

              <button
                type="button"
                disabled={!vps.sshPort}
                onClick={() => copyText(String(vps.sshPort || ''), 'sshPort')}
                className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c]/60 text-left cursor-pointer disabled:cursor-default"
              >
                <div className="flex items-center justify-between text-[10px] text-neutral-500">
                  <span>Port SSH</span>
                  {vps.sshPort ? (
                    copiedKey === 'sshPort' ? (
                      <Check className="w-3 h-3 text-emerald-500" />
                    ) : (
                      <Copy className="w-3 h-3 opacity-60" />
                    )
                  ) : null}
                </div>
                <div className="font-mono font-bold truncate mt-0.5 text-[#131722] dark:text-[#e5e5e5]">
                  {vps.sshPort || '—'}
                </div>
              </button>

              <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39]">
                <div className="text-[10px] text-neutral-500">Lokasi Server</div>
                <div className="font-semibold truncate mt-0.5 text-[#131722] dark:text-[#e5e5e5]">
                  {locationLabel || vps.region || '—'}
                </div>
              </div>
            </div>

            {/* NAT Port Range Card (FIXED [start, end] range expansion) */}
            {natRange.isSharedNat && natRange.usablePorts.length > 0 ? (
              <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5]">
                      Port NAT Terbuka ({natRange.label})
                    </div>
                    <div className="text-[10px] text-neutral-500">
                      {natRange.totalCount} port TCP &amp; UDP tersedia · Aktif: <span className="font-mono font-bold">{effectiveAgentPort}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {natRange.usablePorts.slice(0, 8).map((p) => {
                    const isPicked = effectiveAgentPort === p;
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          onSelectAgentPort(p);
                          copyText(String(p), `port_${p}`);
                        }}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-mono font-bold border inline-flex items-center gap-1 cursor-pointer transition-colors ${
                          isPicked
                            ? 'bg-[#ea580c] border-[#ea580c] text-white'
                            : 'bg-white dark:bg-[#131722] border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/60'
                        }`}
                      >
                        <span>{p}</span>
                        {copiedKey === `port_${p}` && <Check className="w-3 h-3" />}
                      </button>
                    );
                  })}
                </div>

                {natRange.usablePorts.length > 8 && (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={natRange.rangeStart || 1024}
                      max={natRange.rangeEnd || 65535}
                      value={customPortInput}
                      onChange={(e) => {
                        setCustomPortInput(e.target.value);
                        setCustomPortError(null);
                      }}
                      placeholder={`Port lain (${natRange.label})`}
                      className={`${inputCls} font-mono h-8 text-[11px]`}
                    />
                    <button
                      type="button"
                      onClick={handleApplyCustomPort}
                      className="h-8 px-3 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] hover:border-[#ea580c] text-[11px] font-bold shrink-0 cursor-pointer"
                    >
                      Pilih
                    </button>
                  </div>
                )}
                {customPortError && (
                  <div className="text-[10.5px] text-red-600 dark:text-red-400">{customPortError}</div>
                )}
              </div>
            ) : vps.sharedPorts === false ? (
              <div className="rounded-xl p-3 bg-emerald-500/8 border border-emerald-500/25 text-[11px] text-emerald-800 dark:text-emerald-300">
                IPv4 Dedicated aktif — seluruh port 1024–65535 terbuka langsung (default agen: <span className="font-mono font-bold">{effectiveAgentPort}</span>).
              </div>
            ) : null}

            {/* IPv6 & Private IP */}
            {(vps.publicIpv6 || vps.privateIp) && (
              <div className="space-y-2">
                {vps.publicIpv6 && (
                  <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] text-neutral-500">IPv6</div>
                      <code className="text-[10.5px] font-mono font-semibold text-[#131722] dark:text-[#e5e5e5] block truncate">
                        {vps.publicIpv6}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(vps.sshCommandIpv6 || vps.publicIpv6 || '', 'ipv6')}
                      className="text-[10.5px] font-bold text-[#ea580c] shrink-0 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'ipv6' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'ipv6' ? 'Disalin' : vps.sshCommandIpv6 ? 'Salin SSH' : 'Salin'}</span>
                    </button>
                  </div>
                )}
                {vps.privateIp && (
                  <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] text-neutral-500">IP Jaringan Privat</div>
                      <code className="text-[10.5px] font-mono font-semibold text-[#131722] dark:text-[#e5e5e5]">
                        {vps.privateIp}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(vps.privateIp || '', 'priv_ip')}
                      className="text-[10.5px] font-bold text-[#ea580c] shrink-0 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'priv_ip' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'priv_ip' ? 'Disalin' : 'Salin'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {safePanelUrl && (
              <a
                href={safePanelUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full h-9 rounded-full border border-neutral-200 dark:border-[#2a2e39] text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:border-[#ea580c]"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Buka Panel Aplikasi</span>
              </a>
            )}

            {connectError && (
              <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="break-words">{connectError}</span>
              </div>
            )}

            {isRunning && (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={connectingAutoTrade}
                  onClick={() => onConnectAutoTrade(effectiveAgentPort)}
                  className={`w-full h-10 rounded-full ${BTN_PRIMARY_FINTECH} text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60`}
                >
                  {connectingAutoTrade ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Server className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {connectingAutoTrade
                      ? 'Menghubungkan ke Auto-Trade...'
                      : 'Hubungkan ke Auto-Trade Bot'}
                  </span>
                </button>
                {order.hasSavedPassword && (
                  <button
                    type="button"
                    disabled={connectingAutoTrade}
                    onClick={() => onConnectAutoTrade(effectiveAgentPort, true)}
                    className="w-full h-9 rounded-full border border-neutral-200 dark:border-[#2a2e39] text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 hover:border-[#ea580c] cursor-pointer disabled:opacity-50"
                  >
                    Atur Manual di Pengaturan VPS
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB: PEMAKAIAN ==================== */}
        {activeTab === 'usage' && (
          <div className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="inline-flex rounded-xl p-1 bg-neutral-100 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] gap-0.5">
                {(
                  [
                    ['1h', '1 Jam'],
                    ['24h', '24 Jam'],
                    ['7d', '7 Hari'],
                    ['30d', '30 Hari'],
                  ] as const
                ).map(([r, label]) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setResourceRange(r)}
                    className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                      resourceRange === r
                        ? 'bg-[#ea580c] text-white'
                        : 'text-neutral-600 dark:text-neutral-300 hover:text-[#ea580c]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                disabled={resourcesLoading}
                onClick={() => void loadResources(resourceRange)}
                className="h-8 px-2.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${resourcesLoading ? 'animate-spin' : ''}`} />
                <span>Muat Ulang</span>
              </button>
            </div>

            {resourcesError && (
              <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300">
                {resourcesError}
              </div>
            )}

            {resourcesLoading && !resources ? (
              <div className="py-10 text-center text-xs text-neutral-500 inline-flex items-center justify-center gap-2 w-full">
                <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
                <span>Memuat metrik pemakaian server...</span>
              </div>
            ) : resources ? (
              <div className="space-y-3">
                {/* Summary totals if available */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                  <div className="rounded-xl p-2.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39]">
                    <div className="text-[10px] text-neutral-500 inline-flex items-center gap-1">
                      <Cpu className="w-3 h-3" /> CPU
                    </div>
                    <div className="font-mono font-black text-sm mt-0.5">
                      {typeof resources.latest?.cpu === 'number'
                        ? `${resources.latest.cpu.toFixed(1)}%`
                        : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl p-2.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39]">
                    <div className="text-[10px] text-neutral-500">RAM</div>
                    <div className="font-mono font-black text-sm mt-0.5">
                      {typeof resources.latest?.ram === 'number'
                        ? `${resources.latest.ram.toFixed(1)}%`
                        : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl p-2.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39]">
                    <div className="text-[10px] text-neutral-500 inline-flex items-center gap-1">
                      <HardDrive className="w-3 h-3" /> Disk
                    </div>
                    <div className="font-mono font-black text-sm mt-0.5">
                      {typeof resources.latest?.disk === 'number'
                        ? `${resources.latest.disk.toFixed(1)}%`
                        : '—'}
                    </div>
                  </div>
                  <div className="rounded-xl p-2.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39]">
                    <div className="text-[10px] text-neutral-500">Trafik Total</div>
                    <div className="font-mono font-bold text-[11px] mt-1 truncate">
                      {resources.totals?.rx_bytes !== undefined
                        ? `↓ ${formatBytes(Number(resources.totals.rx_bytes))}`
                        : '—'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <MiniAreaChart
                    title="Penggunaan CPU"
                    values={resources.cpu_avg || []}
                    strokeColor="#ea580c"
                    fillColor="rgba(234,88,12,0.14)"
                    maxValue={100}
                  />
                  <MiniAreaChart
                    title="Penggunaan RAM"
                    values={resources.ram_avg || []}
                    strokeColor="#0ea5e9"
                    fillColor="rgba(14,165,233,0.14)"
                    maxValue={100}
                  />
                  <MiniAreaChart
                    title="Penggunaan Disk"
                    values={resources.disk || []}
                    strokeColor="#8b5cf6"
                    fillColor="rgba(139,92,246,0.14)"
                    maxValue={100}
                  />
                  <MiniAreaChart
                    title="Jaringan Masuk (RX)"
                    values={resources.net_rx_bps || []}
                    strokeColor="#10b981"
                    fillColor="rgba(16,185,129,0.14)"
                    formatter={formatBps}
                  />
                  <MiniAreaChart
                    title="Jaringan Keluar (TX)"
                    values={resources.net_tx_bps || []}
                    strokeColor="#f59e0b"
                    fillColor="rgba(245,158,11,0.14)"
                    formatter={formatBps}
                  />
                </div>
              </div>
            ) : null}
          </div>
        )}

        {/* ==================== TAB: AKSES ==================== */}
        {activeTab === 'access' && (
          <div className="space-y-4">
            {/* Reset Root Password */}
            <form
              onSubmit={(e) => void handleResetPassword(e)}
              className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2.5"
            >
              <div className="text-xs font-bold text-[#131722] dark:text-white inline-flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-[#ea580c]" />
                <span>Ganti Password Root</span>
              </div>
              <p className="text-[11px] text-neutral-500">
                Password baru langsung dikirim ke server dan tidak disimpan di browser atau database pesanan.
              </p>
              <div className="relative">
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => {
                    setNewPassword(e.target.value);
                    setPwErr(null);
                    setPwMsg(null);
                  }}
                  placeholder="Minimal 8 karakter"
                  autoComplete="new-password"
                  className={`${inputCls} pr-10 font-mono`}
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  aria-label="Tampilkan password"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 cursor-pointer"
                >
                  {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {pwErr && <div className="text-[11px] text-red-600 dark:text-red-400">{pwErr}</div>}
              {pwMsg && <div className="text-[11px] text-emerald-600 dark:text-emerald-400">{pwMsg}</div>}
              <button
                type="submit"
                disabled={pwSaving}
                className={`h-9 px-4 rounded-full ${BTN_PRIMARY_FINTECH} text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60`}
              >
                {pwSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>Perbarui Password Root</span>
              </button>
            </form>

            {/* Panel Template Login Info */}
            {(vps.template || safePanelUrl) && (
              <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#131722] dark:text-white">
                    Info Login Panel Template {vps.template ? `(${vps.template})` : ''}
                  </div>
                  <button
                    type="button"
                    disabled={panelLoginLoading}
                    onClick={() => void handleLoadPanelLogin()}
                    className="h-7 px-2.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                  >
                    {panelLoginLoading && <Loader2 className="w-3 h-3 animate-spin" />}
                    <span>{panelLogin ? 'Muat Ulang' : 'Lihat Kredensial'}</span>
                  </button>
                </div>
                {panelLoginErr && (
                  <div className="text-[11px] text-amber-700 dark:text-amber-300">{panelLoginErr}</div>
                )}
                {panelLogin && (
                  <div className="space-y-1.5">
                    {panelLogin.file && (
                      <div className="text-[10px] font-mono text-neutral-500">File: {panelLogin.file}</div>
                    )}
                    <pre className="p-2.5 rounded-lg bg-neutral-900 text-neutral-100 text-[10.5px] font-mono overflow-x-auto whitespace-pre-wrap break-all">
                      {panelLogin.text || 'Tidak ada isi.'}
                    </pre>
                    <button
                      type="button"
                      onClick={() => copyText(panelLogin.text, 'panel_login')}
                      className="text-[11px] font-bold text-[#ea580c] inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'panel_login' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'panel_login' ? 'Disalin' : 'Salin Kredensial'}</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Reinstall OS (Destructive) */}
            <div className="rounded-xl p-3.5 bg-red-500/6 border border-red-500/25 space-y-3">
              <div className="flex items-start gap-2 text-red-700 dark:text-red-300">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-bold">Install Ulang Sistem Operasi</div>
                  <p className="text-[11px] opacity-90 mt-0.5">
                    Seluruh data, file, dan worker Auto-Trade di dalam disk VPS akan dihapus permanen.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10.5px] font-semibold text-neutral-600 dark:text-neutral-300">
                    Sistem Operasi Baru
                  </label>
                  <select
                    value={reinstallOs}
                    onChange={(e) => {
                      setReinstallOs(e.target.value);
                      setReinstallTemplate('');
                    }}
                    className={inputCls}
                  >
                    {catalog?.osList && catalog.osList.length > 0 ? (
                      catalog.osList.map((o) => (
                        <option key={o.key} value={o.key}>
                          {o.label}
                        </option>
                      ))
                    ) : (
                      <option value={order.osKey}>{order.osKey}</option>
                    )}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[10.5px] font-semibold text-neutral-600 dark:text-neutral-300">
                    Template Aplikasi (Opsional)
                  </label>
                  <select
                    value={reinstallTemplate}
                    onChange={(e) => {
                      setReinstallTemplate(e.target.value);
                      setReinstallTemplateAgreed(false);
                    }}
                    className={inputCls}
                  >
                    <option value="">Tanpa template (OS bersih)</option>
                    {compatibleReinstallTemplates.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10.5px] font-semibold text-neutral-600 dark:text-neutral-300">
                  Password Root Baru (min. 8 karakter)
                </label>
                <div className="relative">
                  <input
                    type={showReinstallPw ? 'text' : 'password'}
                    value={reinstallPassword}
                    onChange={(e) => setReinstallPassword(e.target.value)}
                    placeholder="Password root baru"
                    autoComplete="new-password"
                    className={`${inputCls} pr-10 font-mono`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowReinstallPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 cursor-pointer"
                  >
                    {showReinstallPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10.5px] font-semibold text-neutral-600 dark:text-neutral-300">
                  SSH Public Key (Opsional)
                </label>
                <textarea
                  value={reinstallSshKey}
                  onChange={(e) => setReinstallSshKey(e.target.value)}
                  placeholder="ssh-ed25519 AAAA..."
                  rows={2}
                  className="w-full p-2.5 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-[11px] font-mono outline-none focus:border-[#ea580c]"
                />
              </div>

              {reinstallTemplate && (
                <label className="flex items-start gap-2 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reinstallTemplateAgreed}
                    onChange={(e) => setReinstallTemplateAgreed(e.target.checked)}
                    className="accent-[#ea580c] mt-0.5"
                  />
                  <span>Saya menyetujui ketentuan lisensi template yang dipilih.</span>
                </label>
              )}

              <label className="flex items-start gap-2 text-[11px] text-red-700 dark:text-red-300 font-semibold cursor-pointer">
                <input
                  type="checkbox"
                  checked={reinstallConfirmWipe}
                  onChange={(e) => setReinstallConfirmWipe(e.target.checked)}
                  className="accent-red-600 mt-0.5"
                />
                <span>Saya paham seluruh isi disk VPS akan dihapus permanen.</span>
              </label>

              {reinstallErr && (
                <div className="text-[11px] text-red-600 dark:text-red-400 font-medium">{reinstallErr}</div>
              )}

              {reinstallModalOpen ? (
                <div className="rounded-xl p-3 bg-white dark:bg-[#131722] border border-red-400/50 space-y-2.5">
                  <div className="text-xs font-bold text-red-700 dark:text-red-300">
                    Konfirmasi terakhir: Install ulang {order.vpsName} ke {reinstallOs}?
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={reinstalling}
                      onClick={() => setReinstallModalOpen(false)}
                      className="h-8 px-3 rounded-lg border border-neutral-300 dark:border-[#2a2e39] text-xs font-semibold cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      disabled={reinstalling}
                      onClick={() => void handleConfirmReinstall()}
                      className="h-8 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      {reinstalling && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>Ya, Install Ulang</span>
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setReinstallErr(null);
                    if (!reinstallConfirmWipe) {
                      setReinstallErr('Centang konfirmasi penghapusan seluruh data disk terlebih dahulu.');
                      return;
                    }
                    if (!reinstallPassword && !reinstallSshKey.trim()) {
                      setReinstallErr('Isi password root baru atau SSH public key.');
                      return;
                    }
                    setReinstallModalOpen(true);
                  }}
                  className="h-9 px-4 rounded-full border border-red-400 text-red-600 dark:text-red-400 hover:bg-red-500/10 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Install Ulang OS</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* ==================== TAB: JARINGAN ==================== */}
        {activeTab === 'network' && (
          <div className="space-y-4">
            {/* NAT Range Info */}
            <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-1">
              <div className="text-xs font-bold text-[#131722] dark:text-white inline-flex items-center gap-1.5">
                <Network className="w-3.5 h-3.5 text-[#ea580c]" />
                <span>Port Forwarding / NAT</span>
              </div>
              <div className="text-[11px] text-neutral-600 dark:text-neutral-300 font-mono">
                {natRange.isSharedNat
                  ? `Rentang: ${natRange.label} (${natRange.totalCount} port TCP & UDP)`
                  : vps.sharedPorts === false
                    ? 'IPv4 Dedicated · Semua port terbuka'
                    : '—'}
              </div>
              <div className="text-[10.5px] text-neutral-500">
                Port SSH: <span className="font-mono font-bold">{sshPort}</span> · Worker Auto-Trade:{' '}
                <span className="font-mono font-bold">{effectiveAgentPort}</span>
              </div>
            </div>

            {domainsErr && (
              <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300">
                {domainsErr}
              </div>
            )}

            {/* Temp Subdomain */}
            <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#131722] dark:text-white">
                  Subdomain Sementara
                </div>
                {domainsLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#ea580c]" />}
              </div>

              {domains?.subdomain ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39]">
                    <code className="text-[11px] font-mono font-bold text-[#ea580c] truncate">
                      {domains.subdomain}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyText(`https://${domains.subdomain}`, 'subdom')}
                      className="text-[10.5px] font-bold text-[#131722] dark:text-neutral-200 shrink-0 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'subdom' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'subdom' ? 'Disalin' : 'Salin'}</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={80}
                      max={65535}
                      value={subdomainPortInput}
                      onChange={(e) => setSubdomainPortInput(e.target.value)}
                      className={`${inputCls} w-28 font-mono h-8`}
                    />
                    <button
                      type="button"
                      disabled={domainBusy}
                      onClick={() => void handleUpdateSubdomainPort()}
                      className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-[11px] font-bold cursor-pointer hover:border-[#ea580c]"
                    >
                      Ubah Port
                    </button>
                    {confirmDisableSubdomain ? (
                      <button
                        type="button"
                        disabled={domainBusy}
                        onClick={() => void handleToggleSubdomain(false)}
                        className="h-8 px-2.5 rounded-lg bg-red-600 text-white text-[11px] font-bold cursor-pointer"
                      >
                        Konfirmasi
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={domainBusy}
                        onClick={() => setConfirmDisableSubdomain(true)}
                        className="h-8 px-2.5 rounded-lg border border-red-300 dark:border-red-500/40 text-red-600 dark:text-red-400 text-[11px] font-bold cursor-pointer ml-auto"
                      >
                        Matikan
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={domainBusy || domainsLoading}
                  onClick={() => void handleToggleSubdomain(true)}
                  className="h-9 px-3.5 rounded-full border border-[#ea580c] text-[#ea580c] hover:bg-[#ea580c]/10 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Aktifkan Subdomain Sementara</span>
                </button>
              )}
            </div>

            {/* Custom Domains */}
            <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-3">
              <div className="text-xs font-bold text-[#131722] dark:text-white inline-flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[#ea580c]" />
                <span>Domain Sendiri (HTTPS Otomatis)</span>
              </div>

              {(domains?.public_ip || domains?.txt_value) && (
                <div className="rounded-lg p-2.5 bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] text-[10.5px] space-y-1.5">
                  {domains.public_ip && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-neutral-500">A Record:</span>
                      <button
                        type="button"
                        onClick={() => copyText(domains.public_ip || '', 'a_rec')}
                        className="font-mono font-bold text-[#131722] dark:text-white inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span>{domains.public_ip}</span>
                        {copiedKey === 'a_rec' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3 opacity-60" />}
                      </button>
                    </div>
                  )}
                  {domains.txt_name && domains.txt_value && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-neutral-500 truncate">TXT {domains.txt_name}:</span>
                      <button
                        type="button"
                        onClick={() => copyText(domains.txt_value || '', 'txt_rec')}
                        className="font-mono font-bold text-[#131722] dark:text-white inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        <span className="max-w-[140px] truncate">{domains.txt_value}</span>
                        {copiedKey === 'txt_rec' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3 opacity-60" />}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Active domains */}
              {domains?.domains && domains.domains.length > 0 && (
                <div className="space-y-2">
                  {domains.domains.map((dom) => (
                    <div
                      key={dom.domain}
                      className="rounded-lg p-2.5 bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-bold text-[#131722] dark:text-white truncate">
                          {dom.domain}
                        </span>
                        <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400 shrink-0">
                          :{dom.port}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={80}
                          max={65535}
                          value={editingDomainPorts[dom.domain] ?? String(dom.port)}
                          onChange={(e) =>
                            setEditingDomainPorts((prev) => ({
                              ...prev,
                              [dom.domain]: e.target.value,
                            }))
                          }
                          className={`${inputCls} w-24 h-7 font-mono text-[11px]`}
                        />
                        <button
                          type="button"
                          disabled={domainBusy}
                          onClick={() => void handleUpdateDomainPort(dom.domain)}
                          className="h-7 px-2.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-[10.5px] font-bold cursor-pointer hover:border-[#ea580c]"
                        >
                          Simpan
                        </button>
                        {confirmDeleteDomain === dom.domain ? (
                          <button
                            type="button"
                            disabled={domainBusy}
                            onClick={() => void handleDeleteDomain(dom.domain)}
                            className="h-7 px-2.5 rounded-lg bg-red-600 text-white text-[10.5px] font-bold ml-auto cursor-pointer"
                          >
                            Hapus?
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={domainBusy}
                            onClick={() => setConfirmDeleteDomain(dom.domain)}
                            aria-label={`Hapus ${dom.domain}`}
                            className="h-7 w-7 rounded-lg border border-red-200 dark:border-red-500/30 text-red-500 ml-auto inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Pending domains */}
              {domains?.menunggu && domains.menunggu.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10.5px] font-bold text-amber-600 dark:text-amber-400">
                    Menunggu Verifikasi DNS/TXT
                  </div>
                  {domains.menunggu.map((m) => (
                    <div
                      key={m.domain}
                      className="rounded-lg p-2.5 bg-amber-500/8 border border-amber-500/25 flex items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-bold truncate">{m.domain}</div>
                        <div className="text-[10px] text-neutral-500">
                          {m.status} · port {m.port}
                          {m.pesan ? ` · ${m.pesan}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={domainBusy}
                        onClick={() => void handleDeleteDomain(m.domain)}
                        className="text-red-500 shrink-0 cursor-pointer"
                        aria-label={`Batalkan ${m.domain}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Add domain form */}
              <form onSubmit={(e) => void handleAddDomain(e)} className="space-y-2 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={newDomain}
                    onChange={(e) => setNewDomain(e.target.value.toLowerCase())}
                    placeholder="app.domainku.com"
                    className={`${inputCls} sm:col-span-2 font-mono`}
                  />
                  <input
                    type="number"
                    min={80}
                    max={65535}
                    value={newDomainPort}
                    onChange={(e) => setNewDomainPort(e.target.value)}
                    placeholder="Port (80)"
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex items-center gap-3">
                    <select
                      value={newDomainTujuan}
                      onChange={(e) => setNewDomainTujuan(e.target.value === 'panel' ? 'panel' : 'situs')}
                      className="h-7 px-2 rounded-lg border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-[11px]"
                    >
                      <option value="situs">Tujuan: Situs</option>
                      <option value="panel">Tujuan: Panel</option>
                    </select>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newDomainWaitDns}
                        onChange={(e) => setNewDomainWaitDns(e.target.checked)}
                        className="accent-[#ea580c]"
                      />
                      <span>Tunggu DNS</span>
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={domainBusy}
                    className={`h-8 px-3.5 rounded-full ${BTN_PRIMARY_FINTECH} text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60`}
                  >
                    {domainBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Plus className="w-3 h-3" />}
                    <span>Tambah Domain</span>
                  </button>
                </div>
              </form>
            </div>

            {/* Private Network */}
            <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-[#131722] dark:text-white">
                    Jaringan Privat
                  </div>
                  <div className="text-[10.5px] text-neutral-500">
                    {privNet?.enabled
                      ? `Aktif · IP Privat: ${privNet.private_ip || 'menyiapkan...'}`
                      : 'Nonaktif'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={privNetBusy || privNetLoading || !privNet}
                  onClick={() => void handleTogglePrivateNetwork()}
                  className={`h-8 px-3 rounded-full text-[11px] font-bold border cursor-pointer disabled:opacity-50 ${
                    privNet?.enabled
                      ? 'border-neutral-300 dark:border-[#2a2e39] text-neutral-700 dark:text-neutral-200'
                      : 'bg-[#ea580c] border-[#ea580c] text-white'
                  }`}
                >
                  {privNetBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : privNet?.enabled ? (
                    'Matikan'
                  ) : (
                    'Aktifkan'
                  )}
                </button>
              </div>

              {/* Peers only returned by backend for admin role */}
              {privNet?.peers && privNet.peers.length > 0 && (
                <div className="space-y-1 pt-1 border-t border-neutral-200/70 dark:border-[#2a2e39]">
                  <div className="text-[10px] font-bold uppercase text-neutral-500">
                    Peers Jaringan (Khusus Admin)
                  </div>
                  {privNet.peers.map((peer) => (
                    <div
                      key={peer.id}
                      className="text-[10.5px] font-mono flex items-center justify-between gap-2"
                    >
                      <span className="truncate">{peer.name}</span>
                      <span className="text-neutral-500 shrink-0">
                        {peer.private_ip || '—'} · {peer.connected ? 'terhubung' : 'offline'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* SMTP Port 25 */}
            <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#131722] dark:text-white inline-flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-[#ea580c]" />
                  <span>Port 25 / SMTP Keluar</span>
                </div>
                {smtpLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#ea580c]" />
                ) : smtp ? (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold border uppercase ${
                      smtp.status === 'terbuka'
                        ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                        : smtp.status === 'menunggu'
                          ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30'
                          : 'bg-neutral-500/12 text-neutral-600 dark:text-neutral-300 border-neutral-400/30'
                    }`}
                  >
                    {smtp.status}
                  </span>
                ) : null}
              </div>

              {smtp?.reason && (
                <div className="text-[11px] text-neutral-500">{smtp.reason}</div>
              )}

              {smtp?.request && smtp.request.status === 'pending' && (
                <div className="rounded-lg p-2.5 bg-amber-500/8 border border-amber-500/25 space-y-1.5 text-[11px]">
                  <div>
                    Pengajuan menunggu review: <span className="font-mono font-bold">{smtp.request.sender_domain}</span> ({smtp.request.mail_kind}, {smtp.request.volume_per_day}/hari)
                  </div>
                  <button
                    type="button"
                    disabled={smtpBusy}
                    onClick={() => void handleCancelSmtp()}
                    className="h-7 px-3 rounded-lg border border-red-300 dark:border-red-500/40 text-red-600 dark:text-red-400 text-[10.5px] font-bold cursor-pointer"
                  >
                    Batalkan Pengajuan
                  </button>
                </div>
              )}

              {smtp?.eligible && smtp.status === 'tertutup' && (
                <form onSubmit={(e) => void handleSubmitSmtp(e)} className="space-y-2">
                  <input
                    type="text"
                    value={smtpDomain}
                    onChange={(e) => setSmtpDomain(e.target.value.toLowerCase())}
                    placeholder="Domain pengirim (contoh: domainku.com)"
                    className={`${inputCls} font-mono`}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={smtpKind}
                      onChange={(e) =>
                        setSmtpKind(e.target.value as 'transaksional' | 'newsletter' | 'server_email')
                      }
                      className={inputCls}
                    >
                      <option value="transaksional">Transaksional</option>
                      <option value="newsletter">Newsletter</option>
                      <option value="server_email">Server Email</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={1000000}
                      value={smtpVolume}
                      onChange={(e) => setSmtpVolume(e.target.value)}
                      placeholder="Email/hari"
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                  <textarea
                    value={smtpNote}
                    onChange={(e) => setSmtpNote(e.target.value)}
                    placeholder="Catatan penggunaan (opsional)"
                    rows={2}
                    className="w-full p-2.5 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-[11px] outline-none focus:border-[#ea580c]"
                  />
                  <label className="flex items-start gap-2 text-[10.5px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={smtpAgree}
                      onChange={(e) => setSmtpAgree(e.target.checked)}
                      className="accent-[#ea580c] mt-0.5"
                    />
                    <span>
                      {smtp.agreement || 'Saya menyetujui aturan anti-spam dan penggunaan SMTP yang sah.'}
                    </span>
                  </label>
                  {smtpErr && <div className="text-[11px] text-red-600 dark:text-red-400">{smtpErr}</div>}
                  <button
                    type="submit"
                    disabled={smtpBusy}
                    className={`h-9 px-4 rounded-full ${BTN_PRIMARY_FINTECH} text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60`}
                  >
                    {smtpBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Ajukan Pembukaan SMTP</span>
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {/* ==================== TAB: AKTIVITAS ==================== */}
        {activeTab === 'activity' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#131722] dark:text-white">
                Riwayat Aktivitas VPS
              </div>
              <button
                type="button"
                disabled={eventsLoading}
                onClick={() => void loadEvents()}
                className="h-7 px-2.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className={`w-3 h-3 ${eventsLoading ? 'animate-spin' : ''}`} />
                <span>Segarkan</span>
              </button>
            </div>

            {eventsErr && (
              <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300">
                {eventsErr}
              </div>
            )}

            {eventsLoading && events.length === 0 ? (
              <div className="py-8 text-center text-xs text-neutral-500 inline-flex items-center justify-center gap-2 w-full">
                <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
                <span>Memuat aktivitas...</span>
              </div>
            ) : events.length === 0 ? (
              <div className="py-8 text-center text-xs text-neutral-500">
                Belum ada riwayat aktivitas tercatat.
              </div>
            ) : (
              <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                {events.map((ev, idx) => (
                  <div
                    key={`${ev.at}_${ev.type}_${idx}`}
                    className="rounded-xl p-2.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#131722] dark:text-[#e5e5e5] truncate">
                        {friendlyEventLabel(ev.type)}
                      </div>
                      <div className="text-[10px] text-neutral-500">
                        oleh {friendlyActorLabel(ev.actor)}
                      </div>
                    </div>
                    <span className="text-[10px] font-mono text-neutral-500 shrink-0">
                      {formatDateId(ev.at, true)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
