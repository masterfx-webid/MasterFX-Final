import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Package,
  Play,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Server,
  ShoppingBag,
  Sliders,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { adminVpsShopApi, formatIdr, formatRamLabel, vpsShopApi } from '../../services/vpsShopService';
import { ProfessionalSelect } from '../ProfessionalSelect';
import type {
  VpsCatalogPlan,
  VpsOrderStatus,
  VpsShopAdminConfig,
  VpsShopOrder,
  VpsShopPlanOverride,
} from '../../types/vpsShop';

interface AdminVpsShopSectionProps {
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

type AdminSubTab = 'dashboard' | 'pricing' | 'orders';
type OrderFilter = 'all' | 'active' | 'processing' | 'pending' | 'failed';

const ALL_PERIODS = [1, 3, 6, 9, 12];

const PAID_STATUSES = new Set<VpsOrderStatus>([
  'PAID',
  'PROVISIONING',
  'PREPARING',
  'RUNNING',
  'PROVISION_FAILED',
]);

const PROCESSING_STATUSES = new Set<VpsOrderStatus>(['PAID', 'PROVISIONING', 'PREPARING']);
const FAILED_OR_CLOSED_STATUSES = new Set<VpsOrderStatus>([
  'PROVISION_FAILED',
  'CANCELLED',
  'EXPIRED',
  'FAILED',
]);

function orderStatusMeta(status: VpsOrderStatus): { label: string; textCls: string; dotCls: string } {
  switch (status) {
    case 'RUNNING':
      return {
        label: 'Aktif',
        textCls: 'text-emerald-700 dark:text-emerald-400',
        dotCls: 'bg-emerald-500',
      };
    case 'PROVISIONING':
      return {
        label: 'Membuat VPS',
        textCls: 'text-sky-700 dark:text-sky-400',
        dotCls: 'bg-sky-500',
      };
    case 'PREPARING':
      return {
        label: 'Menyiapkan',
        textCls: 'text-sky-700 dark:text-sky-400',
        dotCls: 'bg-sky-500',
      };
    case 'PAID':
      return {
        label: 'Lunas',
        textCls: 'text-[#c2410c] dark:text-[#fb923c]',
        dotCls: 'bg-[#ea580c]',
      };
    case 'AWAITING_PAYMENT':
      return {
        label: 'Menunggu Bayar',
        textCls: 'text-amber-700 dark:text-amber-400',
        dotCls: 'bg-amber-500',
      };
    case 'PROVISION_FAILED':
      return {
        label: 'Gagal Buat VPS',
        textCls: 'text-red-700 dark:text-red-400',
        dotCls: 'bg-red-500',
      };
    case 'CANCELLED':
      return {
        label: 'Dibatalkan',
        textCls: 'text-neutral-600 dark:text-neutral-400',
        dotCls: 'bg-neutral-400',
      };
    case 'EXPIRED':
      return {
        label: 'Kedaluwarsa',
        textCls: 'text-neutral-600 dark:text-neutral-400',
        dotCls: 'bg-neutral-400',
      };
    default:
      return {
        label: 'Gagal',
        textCls: 'text-red-700 dark:text-red-400',
        dotCls: 'bg-red-500',
      };
  }
}

function calcOrderProfit(order: VpsShopOrder): number {
  const cost = Math.max(0, Number(order.baseMonthlyIdr || 0) * Math.max(1, Number(order.periods || 1)));
  const revenue = Math.max(0, Number(order.totalAmountIdr || 0));
  return Math.max(0, revenue - cost);
}

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function calcPreviewPrice(basePriceIdr: number, cfg: VpsShopAdminConfig, override?: VpsShopPlanOverride): number {
  if (override?.customPriceIdr && override.customPriceIdr > 0) {
    return Math.round(override.customPriceIdr);
  }
  const pct = Number.isFinite(cfg.markupPercent) ? Math.max(0, cfg.markupPercent) : 0;
  const flat = Number.isFinite(cfg.markupFlatIdr) ? Math.max(0, cfg.markupFlatIdr) : 0;
  return Math.max(0, Math.round(basePriceIdr * (1 + pct / 100) + flat));
}

export const AdminVpsShopSection: React.FC<AdminVpsShopSectionProps> = ({ onNotify }) => {
  const [subTab, setSubTab] = useState<AdminSubTab>('dashboard');
  const [config, setConfig] = useState<VpsShopAdminConfig | null>(null);
  const [plans, setPlans] = useState<VpsCatalogPlan[]>([]);
  const [locations, setLocations] = useState<Array<{ key: string; name: string }>>([]);
  const [osList, setOsList] = useState<Array<{ key: string; label: string }>>([]);
  const [orders, setOrders] = useState<VpsShopOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testingTk, setTestingTk] = useState(false);
  const [testingPq, setTestingPq] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [passwordModalOrder, setPasswordModalOrder] = useState<VpsShopOrder | null>(null);
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderFilter, setOrderFilter] = useState<OrderFilter>('all');

  const loadAll = useCallback(async (refreshCatalog = false) => {
    setLoading(true);
    try {
      const [cfgRes, catRes, ordRes] = await Promise.all([
        adminVpsShopApi.getConfig(),
        vpsShopApi.getCatalog({ includeAll: true, refresh: refreshCatalog }).catch(() => null),
        adminVpsShopApi.listOrders(),
      ]);
      setConfig(cfgRes.config);
      if (catRes) {
        setPlans(catRes.plans);
        setLocations(catRes.locations.map((l) => ({ key: l.key, name: l.name })));
        setOsList(catRes.osList.map((o) => ({ key: o.key, label: o.label })));
      }
      setOrders(ordRes.orders);
    } catch (err: any) {
      onNotify(err?.message || 'Gagal memuat dashboard penjualan VPS.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const metrics = useMemo(() => {
    let grossRevenue = 0;
    let totalProfit = 0;
    let paidCount = 0;
    let activeCount = 0;
    let processingCount = 0;
    let pendingCount = 0;
    let pendingAmount = 0;
    let failedCount = 0;
    const planStats = new Map<string, { planKey: string; label: string; count: number; revenue: number }>();

    for (const order of orders) {
      if (PAID_STATUSES.has(order.status)) {
        const paid = Number(order.payAmountIdr || order.totalAmountIdr || 0);
        grossRevenue += paid;
        totalProfit += calcOrderProfit(order);
        paidCount += 1;

        const key = order.planKey.toLowerCase();
        const current = planStats.get(key) || {
          planKey: order.planKey.toUpperCase(),
          label: order.planDisplayName || order.planKey.toUpperCase(),
          count: 0,
          revenue: 0,
        };
        current.count += 1;
        current.revenue += paid;
        planStats.set(key, current);
      }

      if (order.status === 'RUNNING') activeCount += 1;
      else if (PROCESSING_STATUSES.has(order.status)) processingCount += 1;
      else if (order.status === 'AWAITING_PAYMENT') {
        pendingCount += 1;
        pendingAmount += Number(order.payAmountIdr || order.totalAmountIdr || 0);
      } else if (FAILED_OR_CLOSED_STATUSES.has(order.status)) {
        failedCount += 1;
      }
    }

    const totalOrders = orders.length;
    const marginPercent = grossRevenue > 0 ? Math.round((totalProfit / grossRevenue) * 100) : 0;
    const avgOrderValue = paidCount > 0 ? Math.round(grossRevenue / paidCount) : 0;
    const conversionRate = totalOrders > 0 ? Math.round((paidCount / totalOrders) * 100) : 0;
    const topPlans = Array.from(planStats.values())
      .sort((a, b) => b.revenue - a.revenue || b.count - a.count)
      .slice(0, 5);

    return {
      totalOrders,
      paidCount,
      grossRevenue,
      totalProfit,
      marginPercent,
      avgOrderValue,
      conversionRate,
      activeCount,
      processingCount,
      pendingCount,
      pendingAmount,
      failedCount,
      topPlans,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = orderSearch.trim().toLowerCase();
    return orders.filter((order) => {
      if (orderFilter === 'active' && order.status !== 'RUNNING') return false;
      if (orderFilter === 'processing' && !PROCESSING_STATUSES.has(order.status)) return false;
      if (orderFilter === 'pending' && order.status !== 'AWAITING_PAYMENT') return false;
      if (orderFilter === 'failed' && !FAILED_OR_CLOSED_STATUSES.has(order.status)) return false;

      if (!q) return true;
      return (
        order.id.toLowerCase().includes(q) ||
        order.vpsName.toLowerCase().includes(q) ||
        order.planKey.toLowerCase().includes(q) ||
        order.planDisplayName.toLowerCase().includes(q) ||
        order.userEmail.toLowerCase().includes(q) ||
        order.userName.toLowerCase().includes(q)
      );
    });
  }, [orders, orderFilter, orderSearch]);

  const recentOrders = useMemo(() => orders.slice(0, 5), [orders]);

  const activeCatalogCount = useMemo(() => {
    if (!config) return 0;
    return plans.filter((p) => {
      const ov = config.planOverrides[p.key];
      return ov ? ov.enabled : p.enabled;
    }).length;
  }, [plans, config]);

  const outOfStockCount = useMemo(() => {
    if (!config) return 0;
    return plans.filter((p) => {
      const ov = config.planOverrides[p.key];
      const enabled = ov ? ov.enabled !== false : p.enabled;
      if (!enabled) return false;
      const limit =
        ov && 'stockLimit' in ov
          ? typeof ov.stockLimit === 'number' && Number.isFinite(ov.stockLimit)
            ? ov.stockLimit
            : null
          : p.stockLimit;
      if (limit !== null) {
        return limit - (p.stockUsed || 0) <= 0;
      }
      return p.outOfStock;
    }).length;
  }, [plans, config]);

  const updateLocalConfig = <K extends keyof VpsShopAdminConfig>(key: K, value: VpsShopAdminConfig[K]) => {
    setConfig((prev) => (prev ? { ...prev, [key]: value } : prev));
  };

  const updatePlanOverride = (planKey: string, patch: Partial<VpsShopPlanOverride>) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const existing = prev.planOverrides[planKey] || { enabled: true };
      return {
        ...prev,
        planOverrides: {
          ...prev.planOverrides,
          [planKey]: { ...existing, ...patch },
        },
      };
    });
  };

  const togglePeriod = (period: number) => {
    if (!config) return;
    const exists = config.allowedPeriods.includes(period);
    const next = exists
      ? config.allowedPeriods.filter((p) => p !== period)
      : [...config.allowedPeriods, period].sort((a, b) => a - b);
    if (next.length === 0) {
      onNotify('Minimal harus ada 1 pilihan durasi langganan.', 'error');
      return;
    }
    updateLocalConfig('allowedPeriods', next);
  };

  const handleSave = async () => {
    if (!config) return;
    setSaving(true);
    try {
      const res = await adminVpsShopApi.updateConfig({
        enabled: config.enabled,
        title: config.title,
        subtitle: config.subtitle,
        supportNote: config.supportNote,
        markupPercent: config.markupPercent,
        markupFlatIdr: config.markupFlatIdr,
        allowedPeriods: config.allowedPeriods,
        autoProvision: config.autoProvision,
        allowCustomTemplate: config.allowCustomTemplate,
        defaultLocation: config.defaultLocation,
        defaultOs: config.defaultOs,
        defaultTemplate: config.defaultTemplate,
        planOverrides: config.planOverrides,
      });
      setConfig(res.config);
      onNotify('Pengaturan penjualan VPS berhasil disimpan.', 'success');
      void vpsShopApi
        .getCatalog({ includeAll: true, refresh: true })
        .then((cat) => setPlans(cat.plans))
        .catch(() => {});
    } catch (err: any) {
      onNotify(err?.message || 'Gagal menyimpan pengaturan VPS.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestTokenKoding = async () => {
    setTestingTk(true);
    try {
      const res = await adminVpsShopApi.testTokenKoding();
      onNotify(res.message, 'success');
    } catch (err: any) {
      onNotify(err?.message || 'Koneksi penyedia VPS gagal.', 'error');
    } finally {
      setTestingTk(false);
    }
  };

  const handleTestPayqris = async () => {
    setTestingPq(true);
    try {
      const res = await adminVpsShopApi.testPayqris();
      onNotify(res.message, 'success');
    } catch (err: any) {
      onNotify(err?.message || 'Koneksi gateway QRIS gagal.', 'error');
    } finally {
      setTestingPq(false);
    }
  };

  const handleSyncOrder = async (orderId: string) => {
    setBusyOrderId(orderId);
    try {
      const res = await adminVpsShopApi.syncOrder(orderId);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      onNotify(`Status pesanan diperbarui: ${orderStatusMeta(res.order.status).label}`, 'success');
    } catch (err: any) {
      onNotify(err?.message || 'Gagal sinkronisasi status pesanan.', 'error');
    } finally {
      setBusyOrderId(null);
    }
  };

  const orderNeedsPasswordRecovery = (order: VpsShopOrder): boolean =>
    !order.vps?.vpsId &&
    (Boolean(order.needsPasswordReset) ||
      /didekripsi|diisi ulang/i.test(order.provisionError || ''));

  const openPasswordRecoveryModal = (order: VpsShopOrder, initialError?: string | null) => {
    setPasswordModalOrder(order);
    setRecoveryPassword('');
    setShowRecoveryPassword(false);
    setRecoveryError(initialError || null);
  };

  const handleProvisionOrder = async (order: VpsShopOrder, overridePassword?: string) => {
    if (!overridePassword && orderNeedsPasswordRecovery(order)) {
      openPasswordRecoveryModal(order);
      return;
    }
    if (overridePassword !== undefined) {
      if (overridePassword.length < 8) {
        setRecoveryError('Password root minimal 8 karakter.');
        return;
      }
      if (overridePassword.length > 128) {
        setRecoveryError('Password root maksimal 128 karakter.');
        return;
      }
    }
    setBusyOrderId(order.id);
    setRecoveryError(null);
    try {
      const res = await adminVpsShopApi.provisionOrder(order.id, overridePassword);
      setOrders((prev) => prev.map((o) => (o.id === order.id ? res.order : o)));
      if (passwordModalOrder?.id === order.id) {
        setPasswordModalOrder(null);
        setRecoveryPassword('');
      }
      if (res.order.status === 'PROVISION_FAILED') {
        onNotify(res.order.provisionError || 'Pembuatan VPS belum berhasil.', 'error');
      } else {
        onNotify('Proses pembuatan VPS telah dimulai.', 'success');
      }
    } catch (err: any) {
      if (err?.code === 'PASSWORD_REQUIRED') {
        openPasswordRecoveryModal(order, err?.message || null);
      } else if (passwordModalOrder?.id === order.id) {
        setRecoveryError(err?.message || 'Gagal memulai pembuatan VPS.');
      } else {
        onNotify(err?.message || 'Gagal memulai pembuatan VPS.', 'error');
      }
    } finally {
      setBusyOrderId(null);
    }
  };

  const copyWebhookUrl = () => {
    if (!config?.webhookUrlHint) return;
    navigator.clipboard?.writeText(config.webhookUrlHint).catch(() => {});
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 1800);
  };

  const inputCls =
    'w-full h-9 px-3 rounded-lg text-xs bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] focus:border-[#ea580c] outline-none transition-colors';

  if (loading && !config) {
    return (
      <div className="fintech-card rounded-2xl p-10 flex items-center justify-center gap-2.5 text-xs text-neutral-500 dark:text-neutral-400">
        <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
        <span>Memuat ringkasan penjualan VPS...</span>
      </div>
    );
  }

  if (!config) {
    return (
      <div className="fintech-card rounded-2xl p-8 flex flex-col items-center justify-center gap-3 text-center">
        <AlertCircle className="w-6 h-6 text-red-500" />
        <div className="text-xs font-semibold text-neutral-700 dark:text-neutral-200">
          Data dashboard penjualan VPS belum dapat dimuat.
        </div>
        <button
          type="button"
          onClick={() => void loadAll(false)}
          className="h-9 px-4 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-xs font-semibold text-[#131722] dark:text-white hover:border-[#ea580c] cursor-pointer transition-colors"
        >
          Coba Lagi
        </button>
      </div>
    );
  }

  const totalBarDenom = Math.max(1, metrics.totalOrders);
  const distributionSegments = [
    { key: 'active', label: 'Aktif', count: metrics.activeCount, barCls: 'bg-emerald-500' },
    { key: 'processing', label: 'Diproses', count: metrics.processingCount, barCls: 'bg-sky-500' },
    { key: 'pending', label: 'Menunggu', count: metrics.pendingCount, barCls: 'bg-amber-500' },
    { key: 'failed', label: 'Gagal / Batal', count: metrics.failedCount, barCls: 'bg-neutral-400 dark:bg-neutral-600' },
  ];

  const allServicesReady = config.hasTokenkodingApiKey && config.hasPayqrisApiKey;

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 rounded-xl bg-neutral-100 dark:bg-[#1e222d] border border-neutral-200/80 dark:border-[#2a2e39] self-start">
          {(
            [
              { key: 'dashboard', label: 'Ringkasan', icon: Activity },
              { key: 'pricing', label: 'Harga & Paket', icon: Sliders },
              { key: 'orders', label: `Pesanan (${orders.length})`, icon: ShoppingBag },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = subTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setSubTab(t.key)}
                className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-white dark:bg-[#131722] text-[#131722] dark:text-white border border-neutral-200/90 dark:border-[#2a2e39]'
                    : 'text-neutral-600 dark:text-neutral-400 hover:text-[#131722] dark:hover:text-white border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => updateLocalConfig('enabled', !config.enabled)}
            className={`h-9 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              config.enabled
                ? 'border-emerald-500/35 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/5'
                : 'border-neutral-300 dark:border-[#2a2e39] text-neutral-600 dark:text-neutral-400 hover:border-neutral-400'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                config.enabled ? 'bg-emerald-500' : 'bg-neutral-400'
              }`}
            />
            <span>{config.enabled ? 'Toko Aktif' : 'Toko Nonaktif'}</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadAll(true)}
            aria-label="Segarkan data penjualan"
            className="h-9 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-xs font-semibold text-neutral-700 dark:text-neutral-300 hover:border-[#ea580c] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Segarkan</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="h-9 px-3.5 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors disabled:opacity-60"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : <Save className="w-3.5 h-3.5 shrink-0" />}
            <span>{saving ? 'Menyimpan...' : 'Simpan'}</span>
          </button>
        </div>
      </div>

      {/* =========================== DASHBOARD TAB =========================== */}
      {subTab === 'dashboard' && (
        <div className="space-y-4">
          {/* KPI Summary Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="fintech-card rounded-xl p-4">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                <span>Total Pendapatan</span>
                <Wallet className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
              </div>
              <div className="mt-2 text-lg sm:text-xl font-extrabold font-mono-num tabular-nums tracking-tight text-[#131722] dark:text-white truncate">
                {formatIdr(metrics.grossRevenue)}
              </div>
              <div className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums truncate">
                {metrics.paidCount} lunas · rata-rata {formatIdr(metrics.avgOrderValue)}
              </div>
            </div>

            <div className="fintech-card rounded-xl p-4">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                <span>Estimasi Profit</span>
                <TrendingUp className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              </div>
              <div className="mt-2 text-lg sm:text-xl font-extrabold font-mono-num tabular-nums tracking-tight text-emerald-700 dark:text-emerald-400 truncate">
                {formatIdr(metrics.totalProfit)}
              </div>
              <div className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums truncate">
                Margin bersih {metrics.marginPercent}% · konversi {metrics.conversionRate}%
              </div>
            </div>

            <div className="fintech-card rounded-xl p-4">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                <span>VPS Aktif</span>
                <Server className="w-3.5 h-3.5 text-sky-500 shrink-0" />
              </div>
              <div className="mt-2 text-lg sm:text-xl font-extrabold font-mono-num tabular-nums tracking-tight text-[#131722] dark:text-white">
                {metrics.activeCount}
              </div>
              <div className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums truncate">
                {metrics.processingCount} diproses · {activeCatalogCount} paket tampil
              </div>
            </div>

            <div className="fintech-card rounded-xl p-4">
              <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                <span>Menunggu Bayar</span>
                <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              </div>
              <div className="mt-2 text-lg sm:text-xl font-extrabold font-mono-num tabular-nums tracking-tight text-[#131722] dark:text-white">
                {metrics.pendingCount}
              </div>
              <div className="mt-1 text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums truncate">
                Potensi {formatIdr(metrics.pendingAmount)}
              </div>
            </div>
          </div>

          {/* Analytics Row: Status Distribution & Top Plans */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 fintech-card rounded-xl p-4 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#131722] dark:text-white">Distribusi Status Pesanan</h3>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                    Ringkasan seluruh {metrics.totalOrders} pesanan VPS yang tercatat.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSubTab('orders')}
                  className="text-xs font-semibold text-[#ea580c] hover:text-[#c2410c] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Lihat semua</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>

              {metrics.totalOrders > 0 ? (
                <div className="space-y-3">
                  <div className="h-2.5 w-full rounded-full bg-neutral-100 dark:bg-[#1e222d] overflow-hidden flex">
                    {distributionSegments.map((seg) =>
                      seg.count > 0 ? (
                        <div
                          key={seg.key}
                          className={`${seg.barCls} h-full transition-all`}
                          style={{ width: `${(seg.count / totalBarDenom) * 100}%` }}
                          title={`${seg.label}: ${seg.count}`}
                        />
                      ) : null
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                    {distributionSegments.map((seg) => {
                      const pct = Math.round((seg.count / totalBarDenom) * 100);
                      return (
                        <div key={seg.key} className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                            <span className={`w-2 h-2 rounded-full shrink-0 ${seg.barCls}`} />
                            <span className="truncate">{seg.label}</span>
                          </div>
                          <div className="mt-1 text-sm font-bold font-mono-num tabular-nums text-[#131722] dark:text-white">
                            {seg.count}{' '}
                            <span className="text-[11px] font-medium text-neutral-400">({pct}%)</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
                  Belum ada pesanan VPS masuk. Distribusi penjualan akan tampil otomatis setelah transaksi pertama.
                </div>
              )}
            </div>

            <div className="lg:col-span-5 fintech-card rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-[#131722] dark:text-white flex items-center gap-1.5">
                  <Package className="w-4 h-4 text-[#ea580c]" />
                  Paket Terlaris
                </h3>
                <button
                  type="button"
                  onClick={() => setSubTab('pricing')}
                  className="text-xs font-semibold text-[#ea580c] hover:text-[#c2410c] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Atur harga
                </button>
              </div>

              {metrics.topPlans.length > 0 ? (
                <div className="divide-y divide-neutral-200/80 dark:divide-[#2a2e39]">
                  {metrics.topPlans.map((item) => {
                    const share =
                      metrics.grossRevenue > 0
                        ? Math.round((item.revenue / metrics.grossRevenue) * 100)
                        : 0;
                    return (
                      <div key={item.planKey} className="py-2.5 first:pt-1 last:pb-0 space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0 truncate">
                            <span className="font-bold text-[#131722] dark:text-white">{item.planKey}</span>
                            <span className="text-neutral-400 mx-1.5">·</span>
                            <span className="text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums">
                              {item.count} terjual
                            </span>
                          </div>
                          <span className="font-mono-num tabular-nums font-semibold text-[#131722] dark:text-white shrink-0">
                            {formatIdr(item.revenue)}
                          </span>
                        </div>
                        <div className="h-1.5 w-full rounded-full bg-neutral-100 dark:bg-[#1e222d] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[#ea580c]"
                            style={{ width: `${Math.max(4, share)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="py-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
                  Belum ada data penjualan paket.
                </div>
              )}
            </div>
          </div>

          {/* Recent Transactions */}
          <div className="fintech-card rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-neutral-200/80 dark:border-[#2a2e39] flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#131722] dark:text-white">Transaksi Terbaru</h3>
              {orders.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSubTab('orders')}
                  className="text-xs font-semibold text-[#ea580c] hover:text-[#c2410c] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Kelola pesanan</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {recentOrders.length === 0 ? (
              <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                Belum ada transaksi VPS.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left min-w-[640px]">
                  <thead className="bg-neutral-50 dark:bg-[#1e222d]/60 border-b border-neutral-200/80 dark:border-[#2a2e39] text-[10.5px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Pelanggan</th>
                      <th className="py-2.5 px-3 font-semibold">Paket & Hostname</th>
                      <th className="py-2.5 px-3 font-semibold">Status</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Total Bayar</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Waktu</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200/70 dark:divide-[#2a2e39]">
                    {recentOrders.map((order) => {
                      const meta = orderStatusMeta(order.status);
                      return (
                        <tr key={order.id} className="hover:bg-neutral-50/70 dark:hover:bg-[#1e222d]/35 transition-colors">
                          <td className="py-2.5 px-4">
                            <div className="font-semibold text-[#131722] dark:text-white truncate max-w-[180px]">
                              {order.userName || 'User'}
                            </div>
                            <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate max-w-[180px]">
                              {order.userEmail}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-semibold text-[#131722] dark:text-white">
                              {order.planKey.toUpperCase()}
                              <span className="text-neutral-400 mx-1.5">·</span>
                              <span className="font-normal text-neutral-500 dark:text-neutral-400">
                                {order.periods} bln
                              </span>
                            </div>
                            <div className="text-[11px] font-mono text-neutral-500 dark:text-neutral-400 truncate max-w-[180px]">
                              {order.vpsName}
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <span className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap ${meta.textCls}`}>
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotCls}`} />
                              {meta.label}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-num tabular-nums font-semibold text-[#131722] dark:text-white whitespace-nowrap">
                            {formatIdr(order.payAmountIdr)}
                          </td>
                          <td className="py-2.5 px-4 text-right text-[11px] text-neutral-500 dark:text-neutral-400 whitespace-nowrap font-mono-num tabular-nums">
                            {formatShortDate(order.createdAt)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Store Settings + Service Health (NO API Keys) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 fintech-card rounded-xl p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-[#131722] dark:text-white">Pengaturan Toko</h3>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                    Atur tampilan katalog dan alur pemesanan otomatis VPS.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                    Judul Halaman
                  </label>
                  <input
                    type="text"
                    value={config.title}
                    onChange={(e) => updateLocalConfig('title', e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                    Catatan Bantuan
                  </label>
                  <input
                    type="text"
                    value={config.supportNote}
                    onChange={(e) => updateLocalConfig('supportNote', e.target.value)}
                    className={inputCls}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                    Deskripsi Singkat
                  </label>
                  <input
                    type="text"
                    value={config.subtitle}
                    onChange={(e) => updateLocalConfig('subtitle', e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.autoProvision}
                    onChange={(e) => updateLocalConfig('autoProvision', e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-[#ea580c] shrink-0"
                  />
                  <span>
                    <span className="font-semibold text-[#131722] dark:text-white block">
                      Auto-buat VPS saat Lunas
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Server dibuat otomatis setelah QRIS terverifikasi.
                    </span>
                  </span>
                </label>

                <label className="flex items-start gap-2.5 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.allowCustomTemplate}
                    onChange={(e) => updateLocalConfig('allowCustomTemplate', e.target.checked)}
                    className="w-4 h-4 mt-0.5 accent-[#ea580c] shrink-0"
                  />
                  <span>
                    <span className="font-semibold text-[#131722] dark:text-white block">
                      Template Aplikasi Otomatis
                    </span>
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                      Izinkan pembeli memilih preset aplikasi saat checkout.
                    </span>
                  </span>
                </label>
              </div>

              <div className="pt-3 border-t border-neutral-200/80 dark:border-[#2a2e39] space-y-1.5">
                <div className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
                  URL Webhook Pembayaran QRIS
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={config.webhookUrlHint}
                    className={`${inputCls} font-mono text-[11px]`}
                  />
                  <button
                    type="button"
                    onClick={copyWebhookUrl}
                    aria-label="Salin URL webhook"
                    className="h-9 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-xs font-semibold text-neutral-700 dark:text-neutral-300 hover:border-[#ea580c] inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer transition-colors"
                  >
                    {copiedWebhook ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedWebhook ? 'Disalin' : 'Salin'}</span>
                  </button>
                </div>
              </div>
            </div>

            <div className="lg:col-span-5 fintech-card rounded-xl p-4 flex flex-col justify-between gap-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-bold text-[#131722] dark:text-white">Status Layanan</h3>
                  <span
                    className={`text-[11px] font-semibold inline-flex items-center gap-1.5 ${
                      allServicesReady
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        allServicesReady ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                    {allServicesReady ? 'Siap Berjualan' : 'Perlu Konfigurasi'}
                  </span>
                </div>

                <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                  Kredensial layanan dikelola secara aman di server dan tidak ditampilkan pada panel admin.
                </p>

                <div className="divide-y divide-neutral-200/80 dark:divide-[#2a2e39]">
                  <div className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Server className="w-4 h-4 text-[#ea580c] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#131722] dark:text-white truncate">
                          Penyedia VPS (TokenKoding)
                        </div>
                        <div
                          className={`text-[11px] font-medium ${
                            config.hasTokenkodingApiKey
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {config.hasTokenkodingApiKey ? 'Terhubung di server' : 'Belum tersedia di server'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={testingTk || !config.hasTokenkodingApiKey}
                      onClick={() => void handleTestTokenKoding()}
                      className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-[11px] font-semibold text-[#131722] dark:text-white hover:border-[#ea580c] inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      {testingTk ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#ea580c]" />
                      )}
                      <span>Tes</span>
                    </button>
                  </div>

                  <div className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <QrCode className="w-4 h-4 text-[#ea580c] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#131722] dark:text-white truncate">
                          Pembayaran QRIS (PayQRIS)
                        </div>
                        <div
                          className={`text-[11px] font-medium ${
                            config.hasPayqrisApiKey
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {config.hasPayqrisApiKey ? 'Terhubung di server' : 'Belum tersedia di server'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={testingPq || !config.hasPayqrisApiKey}
                      onClick={() => void handleTestPayqris()}
                      className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-[11px] font-semibold text-[#131722] dark:text-white hover:border-[#ea580c] inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer disabled:opacity-50 transition-colors"
                    >
                      {testingPq ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#ea580c]" />
                      )}
                      <span>Tes</span>
                    </button>
                  </div>

                  <div className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Activity className="w-4 h-4 text-[#ea580c] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#131722] dark:text-white truncate">
                          Verifikasi Webhook QRIS
                        </div>
                        <div
                          className={`text-[11px] font-medium ${
                            config.hasPayqrisWebhookSecret
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-neutral-500 dark:text-neutral-400'
                          }`}
                        >
                          {config.hasPayqrisWebhookSecret
                            ? 'Aktif (verifikasi otomatis)'
                            : 'Opsional (cek via polling)'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {config.updatedAt && (
                <div className="pt-2 border-t border-neutral-200/80 dark:border-[#2a2e39] text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums">
                  Terakhir diperbarui: {formatShortDate(config.updatedAt)}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =========================== PRICING TAB =========================== */}
      {subTab === 'pricing' && (
        <div className="space-y-4">
          <div className="fintech-card rounded-xl p-4 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#131722] dark:text-white">Aturan Margin & Default Checkout</h3>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                Margin global berlaku otomatis ke semua paket kecuali diberi harga khusus di tabel bawah.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Markup Persen (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  step="1"
                  value={config.markupPercent}
                  onChange={(e) => updateLocalConfig('markupPercent', Number(e.target.value) || 0)}
                  className={`${inputCls} font-mono-num tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Markup Flat (Rp / bln)
                </label>
                <input
                  type="number"
                  min={0}
                  step="1000"
                  value={config.markupFlatIdr}
                  onChange={(e) => updateLocalConfig('markupFlatIdr', Number(e.target.value) || 0)}
                  className={`${inputCls} font-mono-num tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  Lokasi Default
                </label>
                <ProfessionalSelect
                  value={config.defaultLocation}
                  onChange={(v) => updateLocalConfig('defaultLocation', v)}
                  options={[
                    { value: '', label: 'Otomatis (Tercepat)' },
                    ...locations.map((l) => ({ value: l.key, label: `${l.name} (${l.key})` })),
                  ]}
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                  OS Linux Default
                </label>
                <ProfessionalSelect
                  value={config.defaultOs}
                  onChange={(v) => updateLocalConfig('defaultOs', v)}
                  options={[
                    { value: '', label: 'Otomatis (Linux pertama)' },
                    ...osList.map((o) => ({ value: o.key, label: o.label })),
                  ]}
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1.5">
                Durasi Langganan yang Diizinkan
              </label>
              <div className="flex flex-wrap gap-1.5">
                {ALL_PERIODS.map((p) => {
                  const active = config.allowedPeriods.includes(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => togglePeriod(p)}
                      className={`h-8 px-3 rounded-lg text-xs font-semibold border cursor-pointer whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[#ea580c] border-[#ea580c] text-white'
                          : 'border-neutral-200 dark:border-[#2a2e39] text-neutral-600 dark:text-neutral-300 hover:border-[#ea580c]/60'
                      }`}
                    >
                      {p} bln
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="fintech-card rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-neutral-200/80 dark:border-[#2a2e39] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <h3 className="text-sm font-bold text-[#131722] dark:text-white truncate">
                  Daftar Paket Linux
                </h3>
                <span className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums shrink-0">
                  {activeCatalogCount}/{plans.length} aktif
                  {outOfStockCount > 0 && (
                    <span className="text-red-600 dark:text-red-400 font-semibold">
                      {' '}· {outOfStockCount} habis
                    </span>
                  )}
                </span>
              </div>
              <span className="hidden sm:inline text-[11px] text-neutral-500 dark:text-neutral-400 shrink-0">
                Kosongkan stok = tanpa batas · 0 = habis
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left min-w-[890px]">
                <thead className="bg-neutral-50 dark:bg-[#1e222d]/60 border-b border-neutral-200/80 dark:border-[#2a2e39] text-[10.5px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Paket</th>
                    <th className="py-2.5 px-2.5 font-semibold text-right">Modal / bln</th>
                    <th className="py-2.5 px-2.5 font-semibold text-right">Harga Jual</th>
                    <th className="py-2.5 px-2.5 font-semibold text-right">Margin / bln</th>
                    <th className="py-2.5 px-2.5 font-semibold">Stok</th>
                    <th className="py-2.5 px-2.5 font-semibold">Override (Rp)</th>
                    <th className="py-2.5 px-2.5 font-semibold">Label</th>
                    <th className="py-2.5 px-2.5 font-semibold text-center">Populer</th>
                    <th className="py-2.5 px-4 font-semibold text-center">Tampil</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-200/70 dark:divide-[#2a2e39]">
                  {plans.map((p) => {
                    const ov = config.planOverrides[p.key] || { enabled: true };
                    const sell = calcPreviewPrice(p.basePriceIdr, config, ov);
                    const margin = sell - p.basePriceIdr;
                    const draftLimit =
                      'stockLimit' in ov
                        ? typeof ov.stockLimit === 'number' && Number.isFinite(ov.stockLimit)
                          ? ov.stockLimit
                          : null
                        : p.stockLimit;
                    const used = p.stockUsed || 0;
                    const remaining = draftLimit === null ? null : Math.max(0, draftLimit - used);
                    const isSoldOut = remaining !== null && remaining <= 0;
                    return (
                      <tr key={p.key} className="hover:bg-neutral-50/70 dark:hover:bg-[#1e222d]/30 transition-colors">
                        <td className="py-2.5 px-4">
                          <div className="font-bold text-[#131722] dark:text-white">{p.key.toUpperCase()}</div>
                          <div className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums">
                            {p.vcpu} vCPU · {formatRamLabel(p.ramMb)} · {p.diskGb} GB
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono-num tabular-nums text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                          {formatIdr(p.basePriceIdr)}
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono-num tabular-nums font-bold text-[#131722] dark:text-white whitespace-nowrap">
                          {formatIdr(sell)}
                        </td>
                        <td
                          className={`py-2.5 px-2.5 text-right font-mono-num tabular-nums font-semibold whitespace-nowrap ${
                            margin > 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : margin < 0
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-neutral-400'
                          }`}
                        >
                          {margin >= 0 ? `+${formatIdr(margin)}` : `-${formatIdr(Math.abs(margin))}`}
                        </td>
                        <td className="py-2.5 px-2.5 w-[118px]">
                          <input
                            type="number"
                            min={0}
                            max={100000}
                            step="1"
                            placeholder="∞"
                            aria-label={`Batas stok paket ${p.key}`}
                            value={draftLimit ?? ''}
                            onChange={(e) => {
                              const raw = e.target.value.trim();
                              if (raw === '') {
                                updatePlanOverride(p.key, { stockLimit: null });
                                return;
                              }
                              const parsed = Math.floor(Number(raw));
                              if (!Number.isFinite(parsed) || parsed < 0) return;
                              updatePlanOverride(p.key, { stockLimit: Math.min(100000, parsed) });
                            }}
                            className={`w-full h-8 px-2.5 rounded-lg text-[11px] font-mono-num tabular-nums bg-neutral-50 dark:bg-[#1e222d] border outline-none ${
                              isSoldOut
                                ? 'border-red-500/60 text-red-600 dark:text-red-400 focus:border-red-500'
                                : 'border-neutral-200 dark:border-[#2a2e39] focus:border-[#ea580c]'
                            }`}
                          />
                          <div
                            className={`mt-1 text-[10px] font-mono-num tabular-nums whitespace-nowrap ${
                              isSoldOut
                                ? 'text-red-600 dark:text-red-400 font-semibold'
                                : remaining !== null && remaining <= 3
                                  ? 'text-amber-600 dark:text-amber-400 font-semibold'
                                  : 'text-neutral-500 dark:text-neutral-400'
                            }`}
                          >
                            {draftLimit === null
                              ? used > 0
                                ? `Terpakai ${used} · ∞`
                                : 'Tanpa batas'
                              : isSoldOut
                                ? `Habis (${used}/${draftLimit})`
                                : `Sisa ${remaining} (${used}/${draftLimit})`}
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 w-[132px]">
                          <input
                            type="number"
                            min={0}
                            step="1000"
                            placeholder="Otomatis"
                            value={ov.customPriceIdr ?? ''}
                            onChange={(e) => {
                              const val = e.target.value.trim();
                              updatePlanOverride(p.key, {
                                customPriceIdr: val ? Math.max(0, Math.round(Number(val))) : null,
                              });
                            }}
                            className="w-full h-8 px-2.5 rounded-lg text-[11px] font-mono-num tabular-nums bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] focus:border-[#ea580c] outline-none"
                          />
                        </td>
                        <td className="py-2.5 px-2.5 w-[112px]">
                          <input
                            type="text"
                            maxLength={20}
                            placeholder="Opsional"
                            value={ov.badge ?? ''}
                            onChange={(e) => updatePlanOverride(p.key, { badge: e.target.value || null })}
                            className="w-full h-8 px-2.5 rounded-lg text-[11px] bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] focus:border-[#ea580c] outline-none"
                          />
                        </td>
                        <td className="py-2.5 px-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={Boolean(ov.recommended)}
                            onChange={(e) => updatePlanOverride(p.key, { recommended: e.target.checked })}
                            className="w-4 h-4 accent-[#ea580c] cursor-pointer"
                            aria-label={`Tandai ${p.key} populer`}
                          />
                        </td>
                        <td className="py-2.5 px-4 text-center">
                          <input
                            type="checkbox"
                            checked={ov.enabled !== false}
                            onChange={(e) => updatePlanOverride(p.key, { enabled: e.target.checked })}
                            className="w-4 h-4 accent-[#ea580c] cursor-pointer"
                            aria-label={`Tampilkan paket ${p.key}`}
                          />
                        </td>
                      </tr>
                    );
                  })}
                  {plans.length === 0 && (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                        Katalog paket belum tersedia. Pastikan layanan penyedia VPS sudah terhubung.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================== ORDERS TAB =========================== */}
      {subTab === 'orders' && (
        <div className="space-y-3">
          <div className="fintech-card rounded-xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={orderSearch}
                onChange={(e) => setOrderSearch(e.target.value)}
                placeholder="Cari ID, email, hostname, atau paket..."
                className="w-full h-9 pl-9 pr-3 rounded-lg text-xs bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] focus:border-[#ea580c] outline-none"
              />
            </div>

            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {(
                [
                  { key: 'all', label: 'Semua' },
                  { key: 'active', label: 'Aktif' },
                  { key: 'processing', label: 'Diproses' },
                  { key: 'pending', label: 'Menunggu' },
                  { key: 'failed', label: 'Gagal/Batal' },
                ] as const
              ).map((f) => {
                const active = orderFilter === f.key;
                return (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setOrderFilter(f.key)}
                    className={`h-8 px-3 rounded-lg text-[11px] font-semibold border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-[#ea580c] border-[#ea580c] text-white'
                        : 'border-neutral-200 dark:border-[#2a2e39] text-neutral-600 dark:text-neutral-400 hover:text-[#131722] dark:hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="fintech-card rounded-xl overflow-hidden">
            {filteredOrders.length === 0 ? (
              <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                {orders.length === 0
                  ? 'Belum ada pesanan VPS yang masuk.'
                  : 'Tidak ada pesanan yang sesuai dengan pencarian atau filter.'}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left min-w-[820px]">
                  <thead className="bg-neutral-50 dark:bg-[#1e222d]/60 border-b border-neutral-200/80 dark:border-[#2a2e39] text-[10.5px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">Order</th>
                      <th className="py-2.5 px-2.5 font-semibold">Pelanggan</th>
                      <th className="py-2.5 px-2.5 font-semibold">Paket & VPS</th>
                      <th className="py-2.5 px-2.5 font-semibold">Status</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">Total Bayar</th>
                      <th className="py-2.5 px-2.5 font-semibold text-right">Profit</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-200/70 dark:divide-[#2a2e39]">
                    {filteredOrders.map((order) => {
                      const meta = orderStatusMeta(order.status);
                      const isBusy = busyOrderId === order.id;
                      const isPaid = PAID_STATUSES.has(order.status);
                      const profit = isPaid ? calcOrderProfit(order) : 0;
                      return (
                        <tr key={order.id} className="hover:bg-neutral-50/70 dark:hover:bg-[#1e222d]/30 transition-colors">
                          <td className="py-2.5 px-4">
                            <div className="font-mono font-semibold text-[#131722] dark:text-white text-[11px]">
                              {order.id.slice(-8).toUpperCase()}
                            </div>
                            <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums whitespace-nowrap">
                              {formatShortDate(order.createdAt)}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5">
                            <div className="font-semibold text-[#131722] dark:text-white truncate max-w-[160px]">
                              {order.userName || 'User'}
                            </div>
                            <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400 truncate max-w-[160px]">
                              {order.userEmail}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5">
                            <div className="font-semibold text-[#131722] dark:text-white">
                              {order.planKey.toUpperCase()}
                              <span className="text-neutral-400 mx-1.5">·</span>
                              <span className="font-normal text-neutral-500 dark:text-neutral-400">
                                {order.periods} bln
                              </span>
                            </div>
                            <div className="text-[10.5px] font-mono text-neutral-500 dark:text-neutral-400 truncate max-w-[180px]">
                              {order.vpsName}
                              {order.vps?.publicIp ? ` · ${order.vps.publicIp}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5">
                            <span className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap ${meta.textCls}`}>
                              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotCls}`} />
                              {meta.label}
                            </span>
                            {order.provisionError && (
                              <div
                                className="text-[10px] text-red-600 dark:text-red-400 truncate max-w-[150px] mt-0.5"
                                title={order.provisionError}
                              >
                                {order.provisionError}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono-num tabular-nums font-semibold text-[#131722] dark:text-white whitespace-nowrap">
                            {formatIdr(order.payAmountIdr)}
                          </td>
                          <td
                            className={`py-2.5 px-2.5 text-right font-mono-num tabular-nums font-semibold whitespace-nowrap ${
                              isPaid ? 'text-emerald-700 dark:text-emerald-400' : 'text-neutral-400'
                            }`}
                          >
                            {isPaid ? formatIdr(profit) : '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleSyncOrder(order.id)}
                                className="h-7 px-2.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-[10.5px] font-semibold text-neutral-700 dark:text-neutral-300 hover:border-[#ea580c] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50 transition-colors"
                              >
                                <RefreshCw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                                <span>Cek</span>
                              </button>
                              {(order.status === 'PAID' || order.status === 'PROVISION_FAILED') && (
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleProvisionOrder(order)}
                                  className="h-7 px-2.5 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-white text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-50 transition-colors"
                                >
                                  {orderNeedsPasswordRecovery(order) ? (
                                    <KeyRound className="w-3 h-3" />
                                  ) : (
                                    <Play className="w-3 h-3" />
                                  )}
                                  <span>{orderNeedsPasswordRecovery(order) ? 'Isi Password' : 'Buat VPS'}</span>
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {passwordModalOrder && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => {
            if (busyOrderId === passwordModalOrder.id) return;
            setPasswordModalOrder(null);
            setRecoveryPassword('');
            setRecoveryError(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#131722] p-5 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-[#131722] dark:text-white flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#ea580c]" />
                  <span>Atur Ulang Password Root VPS</span>
                </div>
                <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-1">
                  Order <span className="font-mono font-semibold">#{passwordModalOrder.id.slice(-8).toUpperCase()}</span> · {passwordModalOrder.vpsName} ({passwordModalOrder.planKey})
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup"
                disabled={busyOrderId === passwordModalOrder.id}
                onClick={() => {
                  setPasswordModalOrder(null);
                  setRecoveryPassword('');
                  setRecoveryError(null);
                }}
                className="text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl p-3 bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-200">
              Pesanan ini sudah lunas. Masukkan password root baru (min. 8 karakter) untuk menyimpan ulang kredensial terenkripsi dan langsung membuat VPS tanpa membayar lagi.
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold text-[#131722] dark:text-[#e5e5e5]">
                Password Root Baru
              </label>
              <div className="relative">
                <input
                  type={showRecoveryPassword ? 'text' : 'password'}
                  value={recoveryPassword}
                  onChange={(e) => {
                    setRecoveryPassword(e.target.value);
                    if (recoveryError) setRecoveryError(null);
                  }}
                  placeholder="Minimal 8 karakter"
                  autoComplete="new-password"
                  disabled={busyOrderId === passwordModalOrder.id}
                  className={`${inputCls} pr-10 font-mono`}
                />
                <button
                  type="button"
                  onClick={() => setShowRecoveryPassword((v) => !v)}
                  aria-label={showRecoveryPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                >
                  {showRecoveryPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {recoveryError && (
                <p className="text-[11px] font-medium text-rose-600 dark:text-rose-400">{recoveryError}</p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={busyOrderId === passwordModalOrder.id}
                onClick={() => {
                  setPasswordModalOrder(null);
                  setRecoveryPassword('');
                  setRecoveryError(null);
                }}
                className="h-9 px-3.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-xs font-semibold text-neutral-700 dark:text-neutral-300 cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busyOrderId === passwordModalOrder.id}
                onClick={() => void handleProvisionOrder(passwordModalOrder, recoveryPassword)}
                className="h-9 px-4 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {busyOrderId === passwordModalOrder.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Play className="w-3.5 h-3.5" />
                )}
                <span>Buat VPS Sekarang</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
