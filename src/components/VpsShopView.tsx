import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  Loader2,
  QrCode,
  RefreshCw,
  Server,
  ShieldCheck,
  ShoppingBag,
  Terminal,
  XCircle,
} from 'lucide-react';
import {
  formatIdr,
  formatRamLabel,
  isSafeQrImageUrl,
  vpsShopApi,
} from '../services/vpsShopService';
import { useAuth } from '../contexts/AuthContext';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import {
  VpsBottomSheet,
  VpsOptionBottomSheet,
  type BottomSheetOption,
} from './VpsBottomSheet';
import { vpsAutoTradeService } from '../services/vpsAutoTradeService';
import type {
  VpsCatalogPlan,
  VpsOrderStatus,
  VpsShopCatalogResponse,
  VpsShopConnectPrefill,
  VpsShopOrder,
} from '../types/vpsShop';

interface VpsShopViewProps {
  onOpenVpsSettings?: (prefill?: VpsShopConnectPrefill) => void;
}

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

function buildConnectPrefillFromOrder(
  order: VpsShopOrder,
  preferredAgentPort?: number | null
): VpsShopConnectPrefill | null {
  const host = order.vps?.publicIp?.trim() || '';
  if (!host) return null;
  const sshPort = Number(order.vps?.sshPort || 22);
  const username = (order.vps?.loginUser || 'root').trim() || 'root';
  const ports = Array.isArray(order.vps?.ports)
    ? order.vps.ports.filter((p) => Number.isInteger(p) && p >= 1024 && p <= 65535 && p !== sshPort)
    : [];
  const validPreferred =
    preferredAgentPort &&
    Number.isInteger(preferredAgentPort) &&
    preferredAgentPort >= 1024 &&
    preferredAgentPort <= 65535 &&
    preferredAgentPort !== sshPort
      ? preferredAgentPort
      : null;
  const agentPort = validPreferred || ports[0] || 3847;
  const rawPeriodEndMs = order.vps?.currentPeriodEnd ? Date.parse(order.vps.currentPeriodEnd) : NaN;
  const expiresAtMs =
    Number.isFinite(rawPeriodEndMs) && rawPeriodEndMs > Date.now() ? Math.round(rawPeriodEndMs) : null;
  const billingCycleDays = expiresAtMs
    ? Math.max(1, Math.min(3650, Math.ceil((expiresAtMs - Date.now()) / 86_400_000)))
    : Math.max(1, Math.round(Number(order.periods || 1) * 30));

  return {
    orderId: order.id,
    vpsName: order.vpsName,
    host,
    sshPort,
    username,
    agentPort,
    ports,
    expiresAtMs,
    billingCycleDays,
    hasSavedPassword: Boolean(order.hasSavedPassword),
  };
}

type ShopTab = 'catalog' | 'orders';

const VPS_NAME_RE = /^[a-z0-9][a-z0-9-]{1,30}[a-z0-9]$/;
const DEFAULT_VPS_NAME = 'mfx-vps-1';
const INACTIVE_STATUSES = new Set<VpsOrderStatus>(['CANCELLED', 'EXPIRED', 'FAILED']);

function sanitizeVpsNameInput(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .slice(0, 32);
}

function formatCountdown(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const mm = String(Math.floor(clamped / 60)).padStart(2, '0');
  const ss = String(clamped % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function orderStatusMeta(status: VpsOrderStatus): { label: string; cls: string } {
  switch (status) {
    case 'RUNNING':
      return {
        label: 'VPS Aktif',
        cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      };
    case 'PREPARING':
    case 'PROVISIONING':
      return {
        label: status === 'PROVISIONING' ? 'Membuat VPS...' : 'Menyiapkan OS...',
        cls: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/30',
      };
    case 'PAID':
      return {
        label: 'Lunas · Menunggu Proses',
        cls: 'bg-[#ea580c]/12 text-[#c2410c] dark:text-[#fb923c] border-[#ea580c]/30',
      };
    case 'AWAITING_PAYMENT':
      return {
        label: 'Menunggu Bayar QRIS',
        cls: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30',
      };
    case 'PROVISION_FAILED':
      return {
        label: 'Gagal Membuat VPS',
        cls: 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/30',
      };
    case 'CANCELLED':
      return {
        label: 'Dibatalkan',
        cls: 'bg-neutral-500/12 text-neutral-600 dark:text-neutral-300 border-neutral-400/30',
      };
    case 'EXPIRED':
      return {
        label: 'Kedaluwarsa',
        cls: 'bg-neutral-500/12 text-neutral-600 dark:text-neutral-300 border-neutral-400/30',
      };
    default:
      return {
        label: 'Gagal',
        cls: 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/30',
      };
  }
}

export const VpsShopView: React.FC<VpsShopViewProps> = ({ onOpenVpsSettings }) => {
  const { user } = useAuth();
  const [shopTab, setShopTab] = useState<ShopTab>('catalog');
  const [catalog, setCatalog] = useState<VpsShopCatalogResponse | null>(null);
  const [orders, setOrders] = useState<VpsShopOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Selected checkout plan
  const [selectedPlan, setSelectedPlan] = useState<VpsCatalogPlan | null>(null);
  const [vpsName, setVpsName] = useState(DEFAULT_VPS_NAME);
  const [osKey, setOsKey] = useState('');
  const [locationKey, setLocationKey] = useState('');
  const [templateKey, setTemplateKey] = useState('');
  const [templateAgreed, setTemplateAgreed] = useState(false);
  const [periods, setPeriods] = useState(1);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Active order detail (QRIS payment / provisioning tracker)
  const [activeOrder, setActiveOrder] = useState<VpsShopOrder | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [retryPassword, setRetryPassword] = useState('');
  const [showRetryPassword, setShowRetryPassword] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);
  const [forcePasswordRecovery, setForcePasswordRecovery] = useState(false);
  const [connectingAutoTrade, setConnectingAutoTrade] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [orderActionError, setOrderActionError] = useState<string | null>(null);
  const [refreshingVps, setRefreshingVps] = useState(false);
  const [selectedAgentPort, setSelectedAgentPort] = useState<number | null>(null);
  const [activePicker, setActivePicker] = useState<'os' | 'location' | 'template' | null>(null);

  const periodsRef = React.useRef(periods);
  periodsRef.current = periods;
  const userId = user?.id ?? null;
  const lastUserIdRef = React.useRef<string | null>(userId);

  const loadOrders = useCallback(async () => {
    if (!userId) {
      setOrders([]);
      setOrdersError(null);
      setOrdersLoading(false);
      return;
    }
    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const ordRes = await vpsShopApi.listMyOrders();
      setOrders(Array.isArray(ordRes.orders) ? ordRes.orders : []);
    } catch (err: any) {
      // Keep previously loaded orders on transient errors instead of wiping to []
      setOrdersError(err?.message || 'Gagal memuat pesanan VPS dari database.');
    } finally {
      setOrdersLoading(false);
    }
  }, [userId]);

  const loadData = useCallback(async (refresh = false) => {
    setLoading(true);
    setError(null);
    const [catResult] = await Promise.allSettled([
      vpsShopApi.getCatalog({ refresh }),
      loadOrders(),
    ]);
    if (catResult.status === 'fulfilled') {
      const cat = catResult.value;
      setCatalog(cat);
      if (cat.config.allowedPeriods.length > 0 && !cat.config.allowedPeriods.includes(periodsRef.current)) {
        setPeriods(cat.config.allowedPeriods[0]);
      }
    } else {
      setError(catResult.reason?.message || 'Gagal memuat katalog VPS.');
    }
    setLoading(false);
  }, [loadOrders]);

  useEffect(() => {
    if (lastUserIdRef.current !== userId) {
      lastUserIdRef.current = userId;
      setOrders([]);
      setActiveOrder(null);
    }
    void loadData(false);
  }, [userId, loadData]);

  // Refresh orders when user switches to Pesanan Saya or returns to this tab/device
  useEffect(() => {
    if (shopTab === 'orders' && userId) {
      void loadOrders();
    }
  }, [shopTab, userId, loadOrders]);

  useEffect(() => {
    if (!userId) return;
    const onFocus = () => {
      void loadOrders();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [userId, loadOrders]);

  const activeOrderNames = useMemo(
    () =>
      new Set(
        orders
          .filter((o) => !INACTIVE_STATUSES.has(o.status))
          .map((o) => o.vpsName.toLowerCase())
      ),
    [orders]
  );
  const isVpsNameUsed = vpsName.trim().length > 0 && activeOrderNames.has(vpsName.trim().toLowerCase());

  useEffect(() => {
    setRetryPassword('');
    setShowRetryPassword(false);
    setRetryError(null);
    setOrderActionError(null);
    setConnectError(null);
    setForcePasswordRecovery(false);
    if (activeOrder?.vps) {
      const sshPort = Number(activeOrder.vps.sshPort || 22);
      const natPorts = Array.isArray(activeOrder.vps.ports)
        ? activeOrder.vps.ports.filter(
            (p) => Number.isInteger(p) && p >= 1024 && p <= 65535 && p !== sshPort
          )
        : [];
      setSelectedAgentPort(natPorts[0] || 3847);
    } else {
      setSelectedAgentPort(null);
    }
  }, [activeOrder?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Countdown tick for active QRIS payment
  useEffect(() => {
    if (!activeOrder || activeOrder.status !== 'AWAITING_PAYMENT') return;
    const t = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(t);
  }, [activeOrder]);

  // Poll active order status automatically while awaiting payment or provisioning
  useEffect(() => {
    if (
      !activeOrder ||
      !['AWAITING_PAYMENT', 'PAID', 'PROVISIONING', 'PREPARING'].includes(activeOrder.status)
    ) {
      return;
    }
    const interval = setInterval(() => {
      vpsShopApi
        .getOrder(activeOrder.id)
        .then((res) => {
          setActiveOrder(res.order);
          setOrders((prev) => {
            const exists = prev.some((o) => o.id === res.order.id);
            return exists
              ? prev.map((o) => (o.id === res.order.id ? res.order : o))
              : [res.order, ...prev];
          });
        })
        .catch(() => {});
    }, 5000);
    return () => clearInterval(interval);
  }, [activeOrder?.id, activeOrder?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  const plans = catalog?.plans || [];
  const linuxOsList = catalog?.osList || [];

  const compatibleTemplates = useMemo(() => {
    if (!catalog || !selectedPlan) return [];
    return catalog.templates.filter(
      (t) =>
        selectedPlan.ramMb >= t.minRamMb &&
        selectedPlan.diskGb >= t.minDiskGb &&
        (t.os.length === 0 || !osKey || t.os.includes(osKey))
    );
  }, [catalog, selectedPlan, osKey]);

  const selectedTemplateObj = useMemo(
    () => compatibleTemplates.find((t) => t.key === templateKey) || null,
    [compatibleTemplates, templateKey]
  );

  const osOptions = useMemo<BottomSheetOption[]>(
    () =>
      linuxOsList.map((o) => ({
        value: o.key,
        label: o.label,
      })),
    [linuxOsList]
  );

  const locationOptions = useMemo<BottomSheetOption[]>(() => {
    const avail = catalog ? catalog.locations.filter((l) => l.available) : [];
    return [
      { value: '', label: 'Otomatis', description: 'Tercepat' },
      ...avail.map((l) => ({
        value: l.key,
        label: l.name,
        description: l.city,
        badge: l.key.toUpperCase(),
      })),
    ];
  }, [catalog]);

  const templateOptions = useMemo<BottomSheetOption[]>(
    () => [
      { value: '', label: 'OS Bersih', description: 'Tanpa template' },
      ...compatibleTemplates.map((t) => ({
        value: t.key,
        label: t.label,
      })),
    ],
    [compatibleTemplates]
  );

  const selectedOsLabel = useMemo(
    () => osOptions.find((o) => o.value === osKey)?.label || osKey || 'Pilih OS',
    [osOptions, osKey]
  );

  const selectedLocationLabel = useMemo(() => {
    const match = locationOptions.find((l) => l.value === locationKey);
    if (!match) return 'Otomatis (Tercepat)';
    return match.value === '' ? 'Otomatis (Tercepat)' : `${match.label}${match.description ? ` (${match.description})` : ''}`;
  }, [locationOptions, locationKey]);

  const selectedTemplateLabel = useMemo(() => {
    const match = templateOptions.find((t) => t.value === templateKey);
    return match?.value ? match.label : 'Tanpa template (OS bersih)';
  }, [templateOptions, templateKey]);

  const handleSelectPlan = (plan: VpsCatalogPlan) => {
    if (!plan.available || plan.outOfStock) return;
    setSelectedPlan(plan);
    setFormError(null);
    setTemplateKey('');
    setTemplateAgreed(false);
    setVpsName((prev) => prev.trim() || DEFAULT_VPS_NAME);
    if (userId) {
      void vpsShopApi
        .suggestName()
        .then((res) => {
          if (res?.suggestedName && VPS_NAME_RE.test(res.suggestedName)) {
            setVpsName((prev) =>
              !prev.trim() || prev.trim() === DEFAULT_VPS_NAME || activeOrderNames.has(prev.trim().toLowerCase())
                ? res.suggestedName
                : prev
            );
          }
        })
        .catch(() => {});
    }
    if (catalog) {
      const preferred = catalog.osList.find((o) => o.key === catalog.config.defaultOs);
      setOsKey(preferred?.key || catalog.osList[0]?.key || '');
      const availLocs = catalog.locations.filter((l) => l.available);
      const prefLoc = availLocs.find((l) => l.key === catalog.config.defaultLocation);
      setLocationKey(prefLoc?.key || '');
      if (!catalog.config.allowedPeriods.includes(periods)) {
        setPeriods(catalog.config.allowedPeriods[0] || 1);
      }
    }
    setActivePicker(null);
  };

  const copyText = (text: string, key: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1800);
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan || !catalog) return;
    setFormError(null);

    if (!user) {
      setFormError('Silakan masuk ke akun MasterFX terlebih dahulu untuk memesan VPS.');
      return;
    }
    const cleanName = vpsName.trim().toLowerCase();
    if (!VPS_NAME_RE.test(cleanName)) {
      setFormError('Nama VPS harus 3–32 karakter (huruf kecil, angka, tanda hubung -).');
      return;
    }
    if (password.length < 8) {
      setFormError('Password Linux minimal 8 karakter.');
      return;
    }
    if (selectedTemplateObj?.requiresAgreementLabel && !templateAgreed) {
      setFormError('Centang persetujuan lisensi template terlebih dahulu.');
      return;
    }

    setCreating(true);
    try {
      const res = await vpsShopApi.createOrder({
        name: cleanName,
        plan: selectedPlan.key,
        os: osKey,
        password,
        periods,
        ...(locationKey ? { location: locationKey } : {}),
        ...(templateKey ? { template: templateKey, templateAgreed } : {}),
      });
      setActiveOrder(res.order);
      setOrders((prev) => [res.order, ...prev]);
      setPassword('');
      setSelectedPlan(null);
      void vpsShopApi.getCatalog().then(setCatalog).catch(() => {});
    } catch (err: any) {
      const msg = err?.message || 'Gagal membuat pesanan VPS.';
      setFormError(msg);
      if (/habis/i.test(msg)) {
        void vpsShopApi
          .getCatalog({ refresh: true })
          .then((fresh) => {
            setCatalog(fresh);
            const updated = fresh.plans.find((p) => p.key === selectedPlan.key);
            if (updated) setSelectedPlan(updated);
          })
          .catch(() => {});
      }
    } finally {
      setCreating(false);
    }
  };

  const handleCheckActiveOrder = async () => {
    if (!activeOrder) return;
    setBusyAction(true);
    setOrderActionError(null);
    try {
      const res = await vpsShopApi.getOrder(activeOrder.id);
      setActiveOrder(res.order);
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
    } catch (err: any) {
      setOrderActionError(err?.message || 'Gagal memeriksa status pesanan VPS.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleRefreshActiveVps = async () => {
    if (!activeOrder) return;
    setRefreshingVps(true);
    setOrderActionError(null);
    try {
      const res = await vpsShopApi.refreshVps(activeOrder.id);
      setActiveOrder(res.order);
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
      if (res.order.vps) {
        const sshPort = Number(res.order.vps.sshPort || 22);
        const natPorts = Array.isArray(res.order.vps.ports)
          ? res.order.vps.ports.filter(
              (p) => Number.isInteger(p) && p >= 1024 && p <= 65535 && p !== sshPort
            )
          : [];
        setSelectedAgentPort((prev) =>
          prev && prev !== sshPort && (natPorts.length === 0 || natPorts.includes(prev))
            ? prev
            : natPorts[0] || 3847
        );
      }
    } catch (err: any) {
      setOrderActionError(err?.message || 'Gagal menyegarkan detail server VPS.');
    } finally {
      setRefreshingVps(false);
    }
  };

  const handleCancelActiveOrder = async () => {
    if (!activeOrder) return;
    setBusyAction(true);
    setOrderActionError(null);
    try {
      const res = await vpsShopApi.cancelOrder(activeOrder.id);
      setActiveOrder(res.order);
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
      void vpsShopApi.getCatalog().then(setCatalog).catch(() => {});
    } catch (err: any) {
      setOrderActionError(err?.message || 'Gagal membatalkan pesanan VPS.');
    } finally {
      setBusyAction(false);
    }
  };

  const activeNeedsPasswordRecovery = Boolean(
    activeOrder &&
      !activeOrder.vps?.vpsId &&
      (forcePasswordRecovery ||
        activeOrder.needsPasswordReset ||
        /didekripsi|diisi ulang/i.test(activeOrder.provisionError || ''))
  );

  const handleRetryProvision = async () => {
    if (!activeOrder) return;
    setRetryError(null);
    const trimmedPassword = retryPassword;
    if (activeNeedsPasswordRecovery) {
      if (trimmedPassword.length < 8) {
        setRetryError('Masukkan password root baru minimal 8 karakter.');
        return;
      }
      if (trimmedPassword.length > 128) {
        setRetryError('Password VPS maksimal 128 karakter.');
        return;
      }
    }
    setBusyAction(true);
    try {
      const res = await vpsShopApi.provisionOrder(
        activeOrder.id,
        activeNeedsPasswordRecovery ? trimmedPassword : undefined
      );
      setActiveOrder(res.order);
      setOrders((prev) => prev.map((o) => (o.id === res.order.id ? res.order : o)));
      if (activeNeedsPasswordRecovery) {
        setRetryPassword('');
        setForcePasswordRecovery(false);
      }
    } catch (err: any) {
      if (err?.code === 'PASSWORD_REQUIRED') {
        setForcePasswordRecovery(true);
      }
      setRetryError(err?.message || 'Gagal memproses pembuatan VPS. Silakan coba lagi.');
    } finally {
      setBusyAction(false);
    }
  };

  const pendingOrActiveCount = orders.filter((o) =>
    ['AWAITING_PAYMENT', 'PAID', 'PROVISIONING', 'PREPARING'].includes(o.status)
  ).length;

  const inputCls =
    'w-full h-10 px-3 rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50/70 dark:bg-[#1e222d]/80 text-xs text-[#131722] dark:text-[#e5e5e5] outline-none focus:border-[#ea580c]';

  // Active Order Detail (QRIS Payment & Provisioning Tracker)
  if (activeOrder) {
    const meta = orderStatusMeta(activeOrder.status);
    const qrSrc =
      (activeOrder.qrProxyUrl && isSafeQrImageUrl(activeOrder.qrProxyUrl)
        ? activeOrder.qrProxyUrl
        : null) ||
      (activeOrder.qrisImageUrl && isSafeQrImageUrl(activeOrder.qrisImageUrl)
        ? activeOrder.qrisImageUrl
        : null);
    const expMs = activeOrder.paymentExpiredAt ? Date.parse(activeOrder.paymentExpiredAt) : 0;
    const remainingMs = expMs > 0 ? Math.max(0, expMs - nowMs) : 0;

    return (
      <div className="space-y-3.5">
        <div className="fintech-card rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[10px] font-mono-num uppercase tracking-wider text-neutral-500">
                Order #{activeOrder.id.slice(-8)}
              </div>
              <h3 className="text-sm font-black text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                {activeOrder.vpsName} · {activeOrder.planDisplayName}
              </h3>
              <div className="text-[11px] text-neutral-500 mt-0.5">
                {activeOrder.osKey} · {activeOrder.periods} bulan
              </div>
            </div>
            <span className={`px-2.5 py-1 rounded-full text-[10.5px] font-bold border shrink-0 ${meta.cls}`}>
              {meta.label}
            </span>
          </div>

          {/* AWAITING PAYMENT: QRIS SCREEN */}
          {activeOrder.status === 'AWAITING_PAYMENT' && (
            <div className="space-y-4 pt-2 border-t border-neutral-200/70 dark:border-[#2a2e39]">
              <div className="text-center space-y-1">
                <div className="text-xs font-bold text-[#131722] dark:text-white inline-flex items-center gap-1.5">
                  <QrCode className="w-4 h-4 text-[#ea580c]" />
                  <span>Scan QRIS untuk Membayar</span>
                </div>
                {expMs > 0 && (
                  <div className="text-[11px] font-mono-num text-amber-600 dark:text-amber-400 inline-flex items-center gap-1 justify-center">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Berlaku {formatCountdown(remainingMs)}</span>
                  </div>
                )}
              </div>

              {qrSrc ? (
                <div className="flex flex-col items-center gap-2.5">
                  <div className="p-3 rounded-2xl bg-white border border-neutral-200 inline-block">
                    <img
                      src={qrSrc}
                      alt="QRIS Pembayaran VPS"
                      className="w-56 h-56 sm:w-64 sm:h-64 object-contain"
                    />
                  </div>
                  <a
                    href={qrSrc}
                    download={`qris-${activeOrder.vpsName}.png`}
                    className="text-[11px] font-semibold text-[#ea580c] inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Simpan Gambar QRIS</span>
                  </a>
                </div>
              ) : (
                <div className="rounded-xl p-4 bg-neutral-100 dark:bg-[#1e222d] text-center text-xs text-neutral-500">
                  Gambar QRIS sedang disiapkan. Gunakan tombol Cek Pembayaran di bawah.
                </div>
              )}

              <div className="rounded-xl p-3.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10.5px] text-neutral-500">Total Bayar Tepat (termasuk kode unik)</div>
                  <div className="text-lg font-black font-mono-num text-[#ea580c]">
                    {formatIdr(activeOrder.payAmountIdr)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(String(activeOrder.payAmountIdr), 'amount')}
                  className="h-9 px-3 rounded-full border border-neutral-200 dark:border-[#2a2e39] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer hover:border-[#ea580c]"
                >
                  {copiedKey === 'amount' ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'amount' ? 'Disalin' : 'Salin'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleCheckActiveOrder()}
                  className={`h-10 rounded-full ${BTN_PRIMARY_FINTECH} text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60`}
                >
                  {busyAction ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  <span>Cek Pembayaran</span>
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void handleCancelActiveOrder()}
                  className="h-10 rounded-full border border-red-300 dark:border-red-500/40 text-red-600 dark:text-red-400 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Batalkan</span>
                </button>
              </div>
            </div>
          )}

          {/* PROVISIONING / PREPARING */}
          {(activeOrder.status === 'PAID' ||
            activeOrder.status === 'PROVISIONING' ||
            activeOrder.status === 'PREPARING') && (
            <div className="rounded-xl p-4 bg-sky-500/8 border border-sky-500/25 space-y-2 text-center">
              <Loader2 className="w-7 h-7 animate-spin text-sky-600 dark:text-sky-400 mx-auto" />
              <div className="text-xs font-bold text-[#131722] dark:text-white">
                {activeOrder.status === 'PAID'
                  ? 'Pembayaran Diterima · Memulai Pembuatan VPS'
                  : activeOrder.status === 'PROVISIONING'
                    ? 'Sedang Membuat Mesin VPS...'
                    : 'VPS Menyala · Menyiapkan SSH/RDP...'}
              </div>
              <p className="text-[11px] text-neutral-500">
                Status diperbarui otomatis setiap 5 detik. Anda juga bisa menutup halaman ini dan mengecek kembali di tab Pesanan Saya.
              </p>
            </div>
          )}

          {/* PROVISION FAILED */}
          {activeOrder.status === 'PROVISION_FAILED' && (
            <div className="rounded-xl p-4 bg-red-500/8 border border-red-500/25 space-y-3">
              <div className="flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">Pembuatan VPS belum berhasil</div>
                  <div className="text-[11px] mt-0.5">
                    {activeNeedsPasswordRecovery
                      ? 'Pembayaran Anda sudah aman dan lunas — tidak perlu membayar lagi. Masukkan password root baru di bawah untuk langsung membuat VPS.'
                      : activeOrder.provisionError || 'Terjadi kendala saat membuat VPS di provider.'}
                  </div>
                </div>
              </div>

              {activeNeedsPasswordRecovery && (
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-[#131722] dark:text-[#e5e5e5]">
                    Password Root Baru (min. 8 karakter)
                  </label>
                  <div className="relative">
                    <input
                      type={showRetryPassword ? 'text' : 'password'}
                      value={retryPassword}
                      onChange={(e) => {
                        setRetryPassword(e.target.value);
                        if (retryError) setRetryError(null);
                      }}
                      placeholder="Masukkan password root VPS"
                      autoComplete="new-password"
                      disabled={busyAction}
                      className={`${inputCls} pr-10 font-mono bg-white dark:bg-[#131722]`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowRetryPassword((v) => !v)}
                      aria-label={showRetryPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                    >
                      {showRetryPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              )}

              {retryError && (
                <div className="text-[11px] font-medium text-red-700 dark:text-red-300">
                  {retryError}
                </div>
              )}

              <button
                type="button"
                disabled={busyAction}
                onClick={() => void handleRetryProvision()}
                className={`w-full h-9 rounded-full ${BTN_PRIMARY_FINTECH} text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60`}
              >
                {busyAction ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                <span>{activeNeedsPasswordRecovery ? 'Buat VPS Sekarang' : 'Coba Buat VPS Ulang'}</span>
              </button>
            </div>
          )}

          {orderActionError && (
            <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="break-words">{orderActionError}</span>
            </div>
          )}

          {/* RUNNING: CONNECTION DETAILS */}
          {activeOrder.vps && (() => {
            const vps = activeOrder.vps;
            const sshPort = Number(vps.sshPort || 22);
            const sshCmd = resolveSshCommand(vps);
            const natAgentPorts = Array.isArray(vps.ports)
              ? vps.ports.filter(
                  (p) => Number.isInteger(p) && p >= 1024 && p <= 65535 && p !== sshPort
                )
              : [];
            const effectiveAgentPort =
              selectedAgentPort &&
              Number.isInteger(selectedAgentPort) &&
              selectedAgentPort >= 1024 &&
              selectedAgentPort <= 65535 &&
              selectedAgentPort !== sshPort
                ? selectedAgentPort
                : natAgentPorts[0] || 3847;
            const locationLabel = (() => {
              const key = vps.location || activeOrder.locationKey || '';
              if (!key) return null;
              const match = catalog?.locations.find((l) => l.key === key);
              return match ? `${match.name}${match.city ? ` (${match.city})` : ''}` : key.toUpperCase();
            })();
            const safePanelUrl = isSafeExternalHttpUrl(vps.panelUrl) ? vps.panelUrl! : null;

            return (
              <div className="space-y-3 pt-2 border-t border-neutral-200/70 dark:border-[#2a2e39]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 min-w-0">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span className="truncate">Detail Koneksi Server VPS</span>
                  </div>
                  <button
                    type="button"
                    disabled={refreshingVps || connectingAutoTrade}
                    onClick={() => void handleRefreshActiveVps()}
                    className="h-7 px-2.5 rounded-full border border-neutral-200 dark:border-[#2a2e39] text-[10.5px] font-bold text-neutral-700 dark:text-neutral-200 hover:border-[#ea580c] inline-flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3 h-3 ${refreshingVps ? 'animate-spin' : ''}`} />
                    <span>{refreshingVps ? 'Cek...' : 'Segarkan'}</span>
                  </button>
                </div>

                {vps.lastError && (
                  <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="break-words">{vps.lastError}</span>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <button
                    type="button"
                    disabled={!vps.publicIp}
                    onClick={() => copyText(vps.publicIp || '', 'ip')}
                    className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c]/60 text-left transition-colors cursor-pointer disabled:cursor-default"
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] text-neutral-500">
                      <span>IP Publik</span>
                      {vps.publicIp && (
                        copiedKey === 'ip' ? (
                          <Check className="w-3 h-3 text-emerald-500 shrink-0" />
                        ) : (
                          <Copy className="w-3 h-3 opacity-60 shrink-0" />
                        )
                      )}
                    </div>
                    <div className="font-mono font-bold truncate mt-0.5 text-[#131722] dark:text-[#e5e5e5]">
                      {vps.publicIp || '—'}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => copyText(vps.loginUser || 'root', 'user')}
                    className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c]/60 text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] text-neutral-500">
                      <span>User Login</span>
                      {copiedKey === 'user' ? (
                        <Check className="w-3 h-3 text-emerald-500 shrink-0" />
                      ) : (
                        <Copy className="w-3 h-3 opacity-60 shrink-0" />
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
                    className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c]/60 text-left transition-colors cursor-pointer disabled:cursor-default"
                  >
                    <div className="flex items-center justify-between gap-1 text-[10px] text-neutral-500">
                      <span>Port SSH</span>
                      {vps.sshPort ? (
                        copiedKey === 'sshPort' ? (
                          <Check className="w-3 h-3 text-emerald-500 shrink-0" />
                        ) : (
                          <Copy className="w-3 h-3 opacity-60 shrink-0" />
                        )
                      ) : null}
                    </div>
                    <div className="font-mono font-bold truncate mt-0.5 text-[#131722] dark:text-[#e5e5e5]">
                      {vps.sshPort || '—'}
                    </div>
                  </button>

                  <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39]">
                    <div className="text-[10px] text-neutral-500">Aktif Hingga</div>
                    <div className="font-mono font-bold truncate mt-0.5 text-[#131722] dark:text-[#e5e5e5]">
                      {vps.currentPeriodEnd
                        ? new Date(vps.currentPeriodEnd).toLocaleDateString('id-ID')
                        : '—'}
                    </div>
                  </div>
                </div>

                {(locationLabel || vps.vpsStatus || vps.setupStatus) && (
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    {locationLabel && (
                      <div className="rounded-xl p-2.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39]">
                        <div className="text-[10px] text-neutral-500">Lokasi Server</div>
                        <div className="font-semibold truncate mt-0.5 text-[#131722] dark:text-[#e5e5e5]">
                          {locationLabel}
                        </div>
                      </div>
                    )}
                    {(vps.vpsStatus || vps.setupStatus) && (
                      <div className={`rounded-xl p-2.5 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] ${!locationLabel ? 'col-span-2' : ''}`}>
                        <div className="text-[10px] text-neutral-500">Status Mesin</div>
                        <div className="font-mono font-bold truncate mt-0.5 text-[#131722] dark:text-[#e5e5e5] uppercase text-[11px]">
                          {vps.vpsStatus || '—'}
                          {vps.setupStatus ? ` · ${vps.setupStatus}` : ''}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {natAgentPorts.length > 0 && (
                  <div className="rounded-xl p-3 bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200 dark:border-[#2a2e39] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-bold text-[#131722] dark:text-[#e5e5e5]">
                        Port Terbuka (Pilih Port Agen Worker)
                      </span>
                      <span className="text-[10px] font-mono text-neutral-500">
                        Aktif: {effectiveAgentPort}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {natAgentPorts.map((p) => {
                        const isPicked = effectiveAgentPort === p;
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => {
                              setSelectedAgentPort(p);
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
                    <p className="text-[10px] text-neutral-500 leading-snug">
                      VPS ini memakai port NAT. Gunakan port terbuka di atas agar Auto-Trade Bot bisa diakses langsung dari luar tanpa terblokir firewall.
                    </p>
                  </div>
                )}

                {sshCmd && (
                  <div className="rounded-xl p-3 bg-neutral-900 text-neutral-100 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Terminal className="w-3.5 h-3.5 text-[#fb923c] shrink-0" />
                      <code className="text-[11px] font-mono truncate">{sshCmd}</code>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyText(sshCmd, 'cmd')}
                      className="text-[11px] font-bold text-[#fb923c] shrink-0 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === 'cmd' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'cmd' ? 'Disalin' : 'Salin'}</span>
                    </button>
                  </div>
                )}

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

                {onOpenVpsSettings && activeOrder.status === 'RUNNING' && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={connectingAutoTrade}
                      onClick={() => {
                        const prefill = buildConnectPrefillFromOrder(activeOrder, effectiveAgentPort);
                        if (!prefill) {
                          setConnectError('IP publik VPS belum tersedia. Coba segarkan status server.');
                          return;
                        }
                        setConnectError(null);
                        if (activeOrder.hasSavedPassword) {
                          setConnectingAutoTrade(true);
                          void vpsAutoTradeService
                            .connectFromShopOrder({
                              orderId: activeOrder.id,
                              agentPort: prefill.agentPort,
                              expiresAtMs: prefill.expiresAtMs,
                              billingCycleDays: prefill.billingCycleDays,
                            })
                            .then((res) => {
                              if (res.success) {
                                setActiveOrder((cur) =>
                                  cur && cur.id === activeOrder.id
                                    ? { ...cur, hasSavedPassword: false }
                                    : cur
                                );
                                setOrders((prev) =>
                                  prev.map((o) =>
                                    o.id === activeOrder.id ? { ...o, hasSavedPassword: false } : o
                                  )
                                );
                                onOpenVpsSettings(undefined);
                              } else if (res.code === 'PASSWORD_REQUIRED') {
                                onOpenVpsSettings({ ...prefill, hasSavedPassword: false });
                              } else {
                                setConnectError(res.error || 'Gagal menghubungkan ke Auto-Trade Bot.');
                              }
                            })
                            .finally(() => {
                              setConnectingAutoTrade(false);
                            });
                          return;
                        }
                        onOpenVpsSettings(prefill);
                      }}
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

                    {activeOrder.hasSavedPassword && (
                      <button
                        type="button"
                        disabled={connectingAutoTrade}
                        onClick={() => {
                          const prefill = buildConnectPrefillFromOrder(activeOrder, effectiveAgentPort);
                          if (!prefill) {
                            setConnectError('IP publik VPS belum tersedia. Coba segarkan status server.');
                            return;
                          }
                          setConnectError(null);
                          onOpenVpsSettings(prefill);
                        }}
                        className="w-full h-9 rounded-full border border-neutral-200 dark:border-[#2a2e39] text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 hover:border-[#ea580c] cursor-pointer disabled:opacity-50"
                      >
                        Atur Manual di Pengaturan VPS
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          <button
            type="button"
            onClick={() => {
              setConnectError(null);
              setOrderActionError(null);
              setActiveOrder(null);
              setShopTab('orders');
            }}
            className="w-full h-9 rounded-full border border-neutral-200 dark:border-[#2a2e39] text-xs font-semibold cursor-pointer hover:border-[#ea580c]"
          >
            Kembali ke Daftar Pesanan
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* Intro & Sub-tab Switcher */}
      <div className="fintech-card rounded-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-sm font-black text-[#131722] dark:text-white flex items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-[#ea580c] shrink-0" />
              <span className="truncate">{catalog?.config.title || 'Beli Cloud VPS 24/7'}</span>
            </h2>
            <p className="text-[11px] text-neutral-500 mt-0.5 leading-snug">
              {catalog?.config.subtitle || 'Pembayaran QRIS instan & aktivasi server otomatis.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadData(true)}
            aria-label="Segarkan Katalog"
            className="w-9 h-9 rounded-full border border-neutral-200 dark:border-[#2a2e39] flex items-center justify-center cursor-pointer hover:border-[#ea580c] transition-colors shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-full bg-neutral-100 dark:bg-[#1e222d] border border-neutral-200/70 dark:border-[#2a2e39]">
          <button
            type="button"
            onClick={() => setShopTab('catalog')}
            className={`h-8 rounded-full text-xs font-bold cursor-pointer transition-colors ${
              shopTab === 'catalog'
                ? 'bg-[#ea580c] text-white'
                : 'text-neutral-600 dark:text-neutral-300'
            }`}
          >
            Pilih Paket
          </button>
          <button
            type="button"
            onClick={() => setShopTab('orders')}
            className={`h-8 rounded-full text-xs font-bold cursor-pointer transition-colors inline-flex items-center justify-center gap-1.5 ${
              shopTab === 'orders'
                ? 'bg-[#ea580c] text-white'
                : 'text-neutral-600 dark:text-neutral-300'
            }`}
          >
            <span>Pesanan Saya</span>
            {pendingOrActiveCount > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-mono-num ${
                  shopTab === 'orders'
                    ? 'bg-white text-[#ea580c]'
                    : 'bg-[#ea580c] text-white'
                }`}
              >
                {pendingOrActiveCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {loading && !catalog && (
        <div className="fintech-card rounded-2xl p-8 flex items-center justify-center gap-2 text-xs text-neutral-500">
          <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
          <span>Memuat katalog VPS terbaru...</span>
        </div>
      )}

      {error && (
        <div className="rounded-2xl p-4 border border-red-500/30 bg-red-500/8 text-xs text-red-600 dark:text-red-300 flex items-start justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadData(true)}
            className="h-7 px-3 rounded-lg border border-red-500/35 text-[11px] font-bold shrink-0 whitespace-nowrap cursor-pointer hover:bg-red-500/10"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {shopTab === 'catalog' && !loading && !catalog && !error && (
        <div className="fintech-card rounded-2xl p-6 text-center space-y-2.5">
          <Server className="w-6 h-6 text-neutral-400 mx-auto" />
          <div className="text-xs font-bold text-[#131722] dark:text-white">Katalog VPS Belum Termuat</div>
          <button
            type="button"
            onClick={() => void loadData(true)}
            className="h-9 px-4 rounded-full bg-[#ea580c] text-white text-xs font-bold cursor-pointer hover:bg-[#c2410c]"
          >
            Muat Ulang Katalog
          </button>
        </div>
      )}

      {/* CATALOG TAB */}
      {shopTab === 'catalog' && catalog && (
        <>
          {(!catalog.config.enabled || !catalog.config.qrisReady || !catalog.config.tokenkodingReady) && (
            <div className="rounded-2xl p-3.5 border border-amber-500/30 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                {!catalog.config.enabled
                  ? 'Layanan pembelian VPS sedang dinonaktifkan sementara oleh Admin.'
                  : !catalog.config.tokenkodingReady
                    ? 'Layanan penyedia VPS sedang disiapkan. Silakan hubungi Admin.'
                    : 'Pembayaran QRIS belum aktif. Silakan hubungi Admin.'}
              </span>
            </div>
          )}

          {catalog.warning && (
            <div className="rounded-xl px-3.5 py-2 border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#1e222d]/60 text-[11px] text-neutral-500">
              {catalog.warning}
            </div>
          )}

          {/* Plans Grid (Linux Only) */}
          {plans.length === 0 ? (
            <div className="fintech-card rounded-2xl p-6 text-center space-y-2.5">
              <Server className="w-6 h-6 text-neutral-400 mx-auto" />
              <div className="text-xs font-bold text-[#131722] dark:text-white">
                Belum Ada Paket VPS Tersedia
              </div>
              <p className="text-[11px] text-neutral-500">
                Daftar paket sedang kosong atau belum aktif. Coba muat ulang beberapa saat lagi.
              </p>
              <button
                type="button"
                onClick={() => void loadData(true)}
                className="h-9 px-4 rounded-full border border-neutral-200 dark:border-[#2a2e39] text-xs font-bold text-[#131722] dark:text-white hover:border-[#ea580c] cursor-pointer"
              >
                Muat Ulang
              </button>
            </div>
          ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-stretch">
            {plans.map((plan) => {
              const isSelected = selectedPlan?.key === plan.key;
              const isOutOfStock = plan.outOfStock || !plan.available;
              return (
                <button
                  key={plan.key}
                  type="button"
                  disabled={isOutOfStock}
                  onClick={() => handleSelectPlan(plan)}
                  className={`fintech-card rounded-2xl p-4 h-full flex flex-col text-left transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed gap-3 ${
                    isSelected ? '!border-[#ea580c] ring-1 ring-[#ea580c]' : isOutOfStock ? '' : 'hover:border-[#ea580c]/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-black text-[#131722] dark:text-white">
                          {plan.key.toUpperCase()}
                        </span>
                        {(plan.badge || plan.recommended) && (
                          <span className="text-[9.5px] px-1.5 py-0.5 rounded-md bg-[#ea580c]/12 text-[#c2410c] dark:text-[#fb923c] font-bold">
                            {plan.badge || 'Populer'}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-neutral-500 mt-0.5 truncate">{plan.displayName}</div>
                    </div>
                    {isOutOfStock ? (
                      <span className="text-[10px] font-bold text-red-600 dark:text-red-400 shrink-0">
                        Stok Habis
                      </span>
                    ) : plan.stockRemaining !== null ? (
                      <span
                        className={`text-[10px] font-bold font-mono-num tabular-nums shrink-0 ${
                          plan.stockRemaining <= 3
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        Sisa {plan.stockRemaining}
                      </span>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 p-2 rounded-xl bg-neutral-50 dark:bg-[#1e222d]/70 border border-neutral-200/70 dark:border-[#2a2e39] text-[10.5px] text-neutral-600 dark:text-neutral-300 font-mono-num">
                    <span className="flex items-center justify-center gap-1 truncate">
                      <Cpu className="w-3 h-3 text-[#ea580c] shrink-0" />
                      <span className="truncate">{plan.vcpu} vCPU</span>
                    </span>
                    <span className="flex items-center justify-center gap-1 truncate border-x border-neutral-200/70 dark:border-[#2a2e39] px-1">
                      <Server className="w-3 h-3 text-[#ea580c] shrink-0" />
                      <span className="truncate">{formatRamLabel(plan.ramMb)}</span>
                    </span>
                    <span className="flex items-center justify-center gap-1 truncate">
                      <HardDrive className="w-3 h-3 text-[#ea580c] shrink-0" />
                      <span className="truncate">{plan.diskGb} GB</span>
                    </span>
                  </div>

                  <div className="mt-auto pt-2.5 border-t border-neutral-200/70 dark:border-[#2a2e39] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-sm font-black font-mono-num text-[#ea580c]">
                        {formatIdr(plan.sellPriceIdr)}
                      </span>
                      <span className="text-[10.5px] text-neutral-500"> / {catalog.periodDays} hari</span>
                    </div>
                    <span className="text-[10.5px] font-bold text-[#131722] dark:text-white inline-flex items-center gap-1 shrink-0">
                      <QrCode className="w-3 h-3 text-[#ea580c]" />
                      {plan.ipv4Included ? 'IPv4' : `${catalog.portsPerVps} Port`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
          )}

          {/* CHECKOUT BOTTOM SHEET (matching TimeframeModal) */}
          <VpsBottomSheet
            id="vps_checkout_bottom_sheet"
            open={Boolean(selectedPlan)}
            closeOnEscape={activePicker === null}
            onClose={() => {
              setActivePicker(null);
              setSelectedPlan(null);
            }}
            title={
              selectedPlan
                ? `${selectedPlan.key.toUpperCase()} · Pesan VPS`
                : 'Konfigurasi VPS'
            }
            icon={<Server className="w-[17px] h-[17px]" />}
            footer={
              selectedPlan ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10.5px] text-neutral-500">
                        Total ({periods} × {formatIdr(selectedPlan.sellPriceIdr)})
                      </div>
                      <div className="text-base font-black font-mono-num text-[#ea580c] leading-tight">
                        {formatIdr(selectedPlan.sellPriceIdr * periods)}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      {selectedPlan.stockRemaining !== null && (
                        <div
                          className={`text-[10.5px] font-bold font-mono-num tabular-nums ${
                            selectedPlan.outOfStock || selectedPlan.stockRemaining <= 0
                              ? 'text-red-600 dark:text-red-400'
                              : selectedPlan.stockRemaining <= 3
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {selectedPlan.outOfStock || selectedPlan.stockRemaining <= 0
                            ? 'Stok Habis'
                            : `Sisa ${selectedPlan.stockRemaining} unit`}
                        </div>
                      )}
                      <div className="text-[10.5px] text-neutral-500 inline-flex items-center gap-1 justify-end">
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                        <span>QRIS Otomatis</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    form="vps_checkout_form"
                    disabled={
                      creating ||
                      !catalog.config.enabled ||
                      !catalog.config.qrisReady ||
                      !catalog.config.tokenkodingReady ||
                      selectedPlan.outOfStock ||
                      !selectedPlan.available
                    }
                    className={`w-full h-11 rounded-full ${BTN_PRIMARY_FINTECH} text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed`}
                  >
                    {creating ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <QrCode className="w-4 h-4" />
                    )}
                    <span>
                      {selectedPlan.outOfStock || !selectedPlan.available
                        ? 'Stok Habis'
                        : creating
                          ? 'Membuat Invoice QRIS...'
                          : 'Bayar Sekarang dengan QRIS'}
                    </span>
                  </button>
                </div>
              ) : null
            }
          >
            {selectedPlan && (
              <form
                id="vps_checkout_form"
                onSubmit={(e) => void handleCreateOrder(e)}
                className="space-y-4"
              >
                {/* Plan Spec Strip */}
                <div className="grid grid-cols-3 gap-1.5 p-2.5 rounded-xl bg-neutral-50 dark:bg-[#1e222d]/80 border border-neutral-200/80 dark:border-[#2a2e39] text-[11px] font-mono-num text-neutral-700 dark:text-neutral-200">
                  <span className="flex items-center justify-center gap-1 truncate">
                    <Cpu className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                    <span>{selectedPlan.vcpu} vCPU</span>
                  </span>
                  <span className="flex items-center justify-center gap-1 truncate border-x border-neutral-200/80 dark:border-[#2a2e39] px-1">
                    <Server className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                    <span>{formatRamLabel(selectedPlan.ramMb)}</span>
                  </span>
                  <span className="flex items-center justify-center gap-1 truncate">
                    <HardDrive className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                    <span>{selectedPlan.diskGb} GB</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="vps_name_input"
                      className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1.5"
                    >
                      Nama VPS
                    </label>
                    <input
                      id="vps_name_input"
                      type="text"
                      required
                      maxLength={32}
                      value={vpsName}
                      onChange={(e) => setVpsName(sanitizeVpsNameInput(e.target.value))}
                      placeholder="mis. vps-trading-1"
                      autoComplete="off"
                      spellCheck={false}
                      className={`${inputCls} font-mono font-semibold`}
                    />
                    {isVpsNameUsed ? (
                      <div className="mt-1 text-[10.5px] text-amber-600 dark:text-amber-400">
                        Nama ini sudah digunakan di pesanan aktif Anda. Silakan ganti dengan nama lain.
                      </div>
                    ) : (
                      <div className="mt-1 text-[10.5px] text-neutral-500">
                        3–32 karakter: huruf kecil, angka, tanda hubung (-).
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1.5">
                      Sistem Operasi
                    </label>
                    <button
                      type="button"
                      id="btn_pick_vps_os"
                      onClick={() => setActivePicker('os')}
                      className={`${inputCls} flex items-center justify-between gap-2 text-left cursor-pointer hover:border-[#ea580c]`}
                    >
                      <span className="truncate font-semibold">{selectedOsLabel}</span>
                      <ChevronDown className="w-4 h-4 text-neutral-400 shrink-0" />
                    </button>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1.5">
                      Password Root (min. 8 karakter)
                    </label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Buat password kuat..."
                        className={`${inputCls} pr-9 font-mono`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1.5">
                      Lokasi Server
                    </label>
                    <button
                      type="button"
                      id="btn_pick_vps_location"
                      onClick={() => setActivePicker('location')}
                      className={`${inputCls} flex items-center justify-between gap-2 text-left cursor-pointer hover:border-[#ea580c]`}
                    >
                      <span className="truncate font-semibold">{selectedLocationLabel}</span>
                      <ChevronDown className="w-4 h-4 text-neutral-400 shrink-0" />
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1.5">
                    Durasi Langganan
                  </label>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                    {catalog.config.allowedPeriods.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setPeriods(p)}
                        className={`h-9 px-2 rounded-xl text-xs font-bold border cursor-pointer transition-colors flex items-center justify-center whitespace-nowrap ${
                          periods === p
                            ? 'bg-[#ea580c] border-[#ea580c] text-white'
                            : 'border-neutral-200 dark:border-[#2a2e39] text-neutral-600 dark:text-neutral-300 hover:border-[#ea580c]/50'
                        }`}
                      >
                        {p} Bulan
                      </button>
                    ))}
                  </div>
                </div>

                {catalog.config.allowCustomTemplate &&
                  compatibleTemplates.length > 0 && (
                    <div>
                      <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1.5">
                        Template Aplikasi (Opsional)
                      </label>
                      <button
                        type="button"
                        id="btn_pick_vps_template"
                        onClick={() => setActivePicker('template')}
                        className={`${inputCls} flex items-center justify-between gap-2 text-left cursor-pointer hover:border-[#ea580c]`}
                      >
                        <span className="truncate font-semibold">{selectedTemplateLabel}</span>
                        <ChevronDown className="w-4 h-4 text-neutral-400 shrink-0" />
                      </button>
                      {selectedTemplateObj?.requiresAgreementLabel && (
                        <label className="mt-2 inline-flex items-center gap-2 text-[11px] text-neutral-600 dark:text-neutral-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={templateAgreed}
                            onChange={(e) => setTemplateAgreed(e.target.checked)}
                            className="accent-[#ea580c]"
                          />
                          <span>{selectedTemplateObj.requiresAgreementLabel}</span>
                        </label>
                      )}
                    </div>
                  )}

                {formError && (
                  <div className="rounded-xl p-3 bg-red-500/10 border border-red-500/30 text-xs text-red-600 dark:text-red-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{formError}</span>
                  </div>
                )}
              </form>
            )}
          </VpsBottomSheet>

          {/* NESTED OPTION PICKER BOTTOM SHEETS (matching TimeframeModal) */}
          <VpsOptionBottomSheet
            id="vps_os_bottom_sheet"
            open={Boolean(selectedPlan) && activePicker === 'os'}
            onClose={() => setActivePicker(null)}
            title="Pilih Sistem Operasi"
            icon={<Server className="w-[17px] h-[17px]" />}
            value={osKey}
            options={osOptions}
            onSelect={(val) => {
              setOsKey(val);
              setTemplateKey('');
            }}
            columnsClassName="grid-cols-2 sm:grid-cols-3"
          />

          <VpsOptionBottomSheet
            id="vps_location_bottom_sheet"
            open={Boolean(selectedPlan) && activePicker === 'location'}
            onClose={() => setActivePicker(null)}
            title="Pilih Lokasi Server"
            icon={<Globe className="w-[17px] h-[17px]" />}
            value={locationKey}
            options={locationOptions}
            onSelect={setLocationKey}
            columnsClassName="grid-cols-2 sm:grid-cols-3"
          />

          <VpsOptionBottomSheet
            id="vps_template_bottom_sheet"
            open={Boolean(selectedPlan) && activePicker === 'template'}
            onClose={() => setActivePicker(null)}
            title="Pilih Template Aplikasi"
            icon={<Terminal className="w-[17px] h-[17px]" />}
            value={templateKey}
            options={templateOptions}
            onSelect={(val) => {
              setTemplateKey(val);
              setTemplateAgreed(false);
            }}
            columnsClassName="grid-cols-2 sm:grid-cols-3"
          />
        </>
      )}

      {/* MY ORDERS TAB */}
      {shopTab === 'orders' && (
        <div className="space-y-3">
          {ordersError && user && (
            <div className="rounded-2xl p-3.5 border border-amber-500/30 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-300 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{ordersError}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadOrders()}
                className="h-7 px-3 rounded-lg border border-amber-500/35 text-[11px] font-bold shrink-0 whitespace-nowrap cursor-pointer"
              >
                Coba Lagi
              </button>
            </div>
          )}

          {!user ? (
            <div className="fintech-card rounded-2xl p-6 text-center text-xs text-neutral-500">
              Silakan masuk ke akun MasterFX untuk melihat riwayat pesanan VPS Anda.
            </div>
          ) : ordersLoading && orders.length === 0 ? (
            <div className="fintech-card rounded-2xl p-6 flex items-center justify-center gap-2 text-xs text-neutral-500">
              <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
              <span>Memuat pesanan akun dari database...</span>
            </div>
          ) : orders.length === 0 ? (
            <div className="fintech-card rounded-2xl p-6 text-center space-y-2">
              <Globe className="w-7 h-7 text-neutral-400 mx-auto" />
              <div className="text-xs font-bold text-[#131722] dark:text-white">Belum Ada Pesanan VPS</div>
              <p className="text-[11px] text-neutral-500">Pilih paket di tab Pilih Paket untuk mulai membeli VPS dengan QRIS.</p>
            </div>
          ) : (
            orders.map((o) => {
              const meta = orderStatusMeta(o.status);
              return (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setActiveOrder(o)}
                  className="fintech-card rounded-2xl p-4 w-full text-left flex items-center justify-between gap-3 cursor-pointer hover:border-[#ea580c]/60 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-black font-mono text-[#131722] dark:text-white truncate">
                        {o.vpsName}
                      </span>
                      <span className={`px-2 py-0.5 rounded-full text-[9.5px] font-bold border shrink-0 ${meta.cls}`}>
                        {meta.label}
                      </span>
                    </div>
                    <div className="text-[11px] text-neutral-500 mt-0.5 truncate">
                      {o.planDisplayName} · {o.osKey} · {o.periods} bln
                    </div>
                    {o.vps?.publicIp && (
                      <div className="text-[10.5px] font-mono text-emerald-600 dark:text-emerald-400 mt-0.5">
                        {o.vps.publicIp}{o.vps.sshPort ? `:${o.vps.sshPort}` : ''}
                      </div>
                    )}
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-xs font-black font-mono-num text-[#ea580c]">
                      {formatIdr(o.payAmountIdr)}
                    </div>
                    <div className="text-[10px] text-neutral-500 mt-0.5">
                      {new Date(o.createdAt).toLocaleDateString('id-ID')}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
