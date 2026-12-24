import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  ExternalLink,
  KeyRound,
  Loader2,
  Play,
  QrCode,
  RefreshCw,
  Save,
  Server,
  ShoppingBag,
  Sliders,
  Trash2,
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

type AdminSubTab = 'api' | 'pricing' | 'orders';

const ALL_PERIODS = [1, 3, 6, 9, 12];

function orderStatusMeta(status: VpsOrderStatus): { label: string; cls: string } {
  switch (status) {
    case 'RUNNING':
      return { label: 'Aktif', cls: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' };
    case 'PREPARING':
    case 'PROVISIONING':
      return { label: status === 'PROVISIONING' ? 'Membuat VM' : 'Menyiapkan', cls: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/30' };
    case 'PAID':
      return { label: 'Lunas', cls: 'bg-[#ea580c]/12 text-[#c2410c] dark:text-[#fb923c] border-[#ea580c]/30' };
    case 'AWAITING_PAYMENT':
      return { label: 'Menunggu Bayar', cls: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30' };
    case 'PROVISION_FAILED':
      return { label: 'Gagal Buat VPS', cls: 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/30' };
    case 'CANCELLED':
      return { label: 'Dibatalkan', cls: 'bg-neutral-500/12 text-neutral-600 dark:text-neutral-300 border-neutral-400/30' };
    case 'EXPIRED':
      return { label: 'Kedaluwarsa', cls: 'bg-neutral-500/12 text-neutral-600 dark:text-neutral-300 border-neutral-400/30' };
    default:
      return { label: 'Gagal', cls: 'bg-red-500/12 text-red-700 dark:text-red-300 border-red-500/30' };
  }
}

export const AdminVpsShopSection: React.FC<AdminVpsShopSectionProps> = ({ onNotify }) => {
  const [subTab, setSubTab] = useState<AdminSubTab>('api');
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

  // Secret inputs (never prefilled with actual secrets)
  const [tkKeyInput, setTkKeyInput] = useState('');
  const [pqKeyInput, setPqKeyInput] = useState('');
  const [pqWebhookInput, setPqWebhookInput] = useState('');
  const [showTkKey, setShowTkKey] = useState(false);
  const [showPqKey, setShowPqKey] = useState(false);
  const [showPqWebhook, setShowPqWebhook] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);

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
      onNotify(err?.message || 'Gagal memuat pengaturan VPS Shop.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  const handleSave = async (clearFlags?: {
    clearTokenkodingApiKey?: boolean;
    clearPayqrisApiKey?: boolean;
    clearPayqrisWebhookSecret?: boolean;
  }) => {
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
        ...(tkKeyInput.trim() ? { tokenkodingApiKey: tkKeyInput.trim() } : {}),
        ...(pqKeyInput.trim() ? { payqrisApiKey: pqKeyInput.trim() } : {}),
        ...(pqWebhookInput.trim() ? { payqrisWebhookSecret: pqWebhookInput.trim() } : {}),
        ...(clearFlags || {}),
      });
      setConfig(res.config);
      setTkKeyInput('');
      setPqKeyInput('');
      setPqWebhookInput('');
      onNotify('Pengaturan Beli VPS & QRIS berhasil disimpan.', 'success');
      // Refresh catalog preview so calculated prices reflect latest markup/overrides
      const catRes = await vpsShopApi.getCatalog({ includeAll: true }).catch(() => null);
      if (catRes) setPlans(catRes.plans);
    } catch (err: any) {
      onNotify(err?.message || 'Gagal menyimpan pengaturan VPS Shop.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestTk = async () => {
    setTestingTk(true);
    try {
      const res = await adminVpsShopApi.testTokenKoding(tkKeyInput.trim() || undefined);
      onNotify(res.message, 'success');
    } catch (err: any) {
      onNotify(err?.message || 'Tes koneksi TokenKoding gagal.', 'error');
    } finally {
      setTestingTk(false);
    }
  };

  const handleTestPq = async () => {
    setTestingPq(true);
    try {
      const res = await adminVpsShopApi.testPayqris(pqKeyInput.trim() || undefined);
      onNotify(res.message, 'success');
    } catch (err: any) {
      onNotify(err?.message || 'Tes koneksi PayQRIS gagal.', 'error');
    } finally {
      setTestingPq(false);
    }
  };

  const updatePlanOverride = (planKey: string, patch: Partial<VpsShopPlanOverride>) => {
    if (!config) return;
    const prev: VpsShopPlanOverride = config.planOverrides[planKey] || { enabled: true };
    setConfig({
      ...config,
      planOverrides: {
        ...config.planOverrides,
        [planKey]: {
          ...prev,
          ...patch,
        },
      },
    });
  };

  const handleTogglePeriod = (p: number) => {
    if (!config) return;
    const exists = config.allowedPeriods.includes(p);
    let next = exists
      ? config.allowedPeriods.filter((x) => x !== p)
      : [...config.allowedPeriods, p].sort((a, b) => a - b);
    if (next.length === 0) next = [1];
    setConfig({ ...config, allowedPeriods: next });
  };

  const handleOrderAction = async (orderId: string, action: 'sync' | 'provision') => {
    setBusyOrderId(orderId);
    try {
      const res =
        action === 'sync'
          ? await adminVpsShopApi.syncOrder(orderId)
          : await adminVpsShopApi.provisionOrder(orderId);
      setOrders((prev) => prev.map((o) => (o.id === orderId ? res.order : o)));
      onNotify(
        action === 'sync' ? 'Status pesanan diperbarui.' : 'Proses pembuatan VPS dijalankan.',
        'success'
      );
    } catch (err: any) {
      onNotify(err?.message || 'Aksi pesanan gagal.', 'error');
    } finally {
      setBusyOrderId(null);
    }
  };

  const inputCls =
    'h-9 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50/80 dark:bg-[#1e222d]/80 text-xs text-[#131722] dark:text-[#e5e5e5] outline-none focus:border-[#ea580c]';

  if (loading && !config) {
    return (
      <div className="rounded-2xl fintech-card p-10 text-center text-xs text-neutral-500 flex items-center justify-center gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
        <span>Memuat pengaturan Beli VPS &amp; QRIS...</span>
      </div>
    );
  }

  if (!config) return null;

  const previewSellPrice = (plan: VpsCatalogPlan) => {
    const ov = config.planOverrides[plan.key];
    if (ov?.customPriceIdr && ov.customPriceIdr >= 100) return Math.round(ov.customPriceIdr);
    const raw = plan.basePriceIdr * (1 + (config.markupPercent || 0) / 100) + (config.markupFlatIdr || 0);
    return Math.max(100, Math.ceil(raw / 100) * 100);
  };

  return (
    <div className="space-y-4">
      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 rounded-full border border-neutral-200 dark:border-[#2a2e39] bg-neutral-100/80 dark:bg-[#1e222d]">
          {(
            [
              { key: 'api', label: 'API & QRIS', icon: KeyRound },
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
                className={`h-8 px-3.5 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#ea580c] text-white'
                    : 'text-neutral-600 dark:text-neutral-300 hover:text-[#131722] dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAll(true)}
            className="h-9 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer hover:border-[#ea580c]"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Sync Katalog</span>
          </button>
          {subTab !== 'orders' && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="h-9 px-4 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>Simpan Pengaturan</span>
            </button>
          )}
        </div>
      </div>

      {/* STATUS STRIP */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-xl fintech-card p-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShoppingBag className="w-4 h-4 text-[#ea580c] shrink-0" />
            <div className="min-w-0">
              <div className="text-[10.5px] text-neutral-500">Status Toko VPS</div>
              <div className="text-xs font-bold truncate">{config.enabled ? 'Aktif untuk User' : 'Nonaktif'}</div>
            </div>
          </div>
          <span className={`w-2.5 h-2.5 rounded-full ${config.enabled ? 'bg-emerald-500' : 'bg-neutral-400'}`} />
        </div>
        <div className="rounded-xl fintech-card p-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <Server className="w-4 h-4 text-[#ea580c] shrink-0" />
            <div className="min-w-0">
              <div className="text-[10.5px] text-neutral-500">TokenKoding API</div>
              <div className="text-xs font-bold truncate">
                {config.hasTokenkodingApiKey ? `Terhubung (${config.tokenkodingSource})` : 'Belum diatur'}
              </div>
            </div>
          </div>
          <span className={`w-2.5 h-2.5 rounded-full ${config.hasTokenkodingApiKey ? 'bg-emerald-500' : 'bg-amber-500'}`} />
        </div>
        <div className="rounded-xl fintech-card p-3.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <QrCode className="w-4 h-4 text-[#ea580c] shrink-0" />
            <div className="min-w-0">
              <div className="text-[10.5px] text-neutral-500">PayQRIS Gateway</div>
              <div className="text-xs font-bold truncate">
                {config.hasPayqrisApiKey ? `Siap (${config.payqrisSource})` : 'Belum diatur'}
              </div>
            </div>
          </div>
          <span className={`w-2.5 h-2.5 rounded-full ${config.hasPayqrisApiKey ? 'bg-emerald-500' : 'bg-amber-500'}`} />
        </div>
      </div>

      {/* TAB 1: API & QRIS */}
      {subTab === 'api' && (
        <div className="space-y-4">
          <div className="rounded-2xl fintech-card p-4 sm:p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold">Pengaturan Umum Toko VPS</h3>
                <p className="text-[11px] text-neutral-500">
                  Kontrol visibilitas menu Beli VPS, pemrosesan otomatis, dan teks tampilan.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.enabled}
                  onChange={(e) => setConfig({ ...config, enabled: e.target.checked })}
                  className="accent-[#ea580c] w-4 h-4"
                />
                <span>Aktif</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-neutral-500 mb-1">Judul Halaman</label>
                <input
                  type="text"
                  value={config.title}
                  onChange={(e) => setConfig({ ...config, title: e.target.value })}
                  className={`${inputCls} w-full`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-neutral-500 mb-1">Subjudul</label>
                <input
                  type="text"
                  value={config.subtitle}
                  onChange={(e) => setConfig({ ...config, subtitle: e.target.value })}
                  className={`${inputCls} w-full`}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] text-neutral-500 mb-1">Catatan Layanan</label>
                <input
                  type="text"
                  value={config.supportNote}
                  onChange={(e) => setConfig({ ...config, supportNote: e.target.value })}
                  className={`${inputCls} w-full`}
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.autoProvision}
                  onChange={(e) => setConfig({ ...config, autoProvision: e.target.checked })}
                  className="accent-[#ea580c]"
                />
                <span>Auto-buat VPS saat QRIS Lunas</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.allowCustomTemplate}
                  onChange={(e) => setConfig({ ...config, allowCustomTemplate: e.target.checked })}
                  className="accent-[#ea580c]"
                />
                <span>Izinkan Template Aplikasi Otomatis</span>
              </label>
            </div>
          </div>

          {/* TokenKoding API Key */}
          <div className="rounded-2xl fintech-card p-4 sm:p-5 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Server className="w-4 h-4 text-[#ea580c]" />
                  <span>TokenKoding VPS API</span>
                </h3>
                <p className="text-[11px] text-neutral-500 mt-0.5">
                  Wajib REST API Key dengan scope <span className="font-mono font-semibold">infra:manage</span>. Disimpan terenkripsi di server.
                </p>
              </div>
              <a
                href="https://tokenkoding.id/docs/vps"
                target="_blank"
                rel="noopener noreferrer"
                className="text-[11px] font-semibold text-[#ea580c] inline-flex items-center gap-1 shrink-0"
              >
                <span>Docs</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>

            {config.hasTokenkodingApiKey && (
              <div className="text-[11px] px-3 py-2 rounded-lg border border-emerald-500/25 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
                <span className="font-mono truncate">
                  Tersimpan ({config.tokenkodingSource}): {config.tokenkodingApiKeyMasked}
                </span>
                {config.tokenkodingSource === 'admin' && (
                  <button
                    type="button"
                    onClick={() => void handleSave({ clearTokenkodingApiKey: true })}
                    className="text-red-600 dark:text-red-400 inline-flex items-center gap-1 cursor-pointer shrink-0 font-semibold"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Hapus</span>
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <input
                  type={showTkKey ? 'text' : 'password'}
                  value={tkKeyInput}
                  onChange={(e) => setTkKeyInput(e.target.value)}
                  placeholder={config.hasTokenkodingApiKey ? 'Masukkan key baru untuk mengganti...' : 'ak_xxxxxxxxxxxxxxxx'}
                  className={`${inputCls} w-full pr-9 font-mono`}
                />
                <button
                  type="button"
                  onClick={() => setShowTkKey((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 cursor-pointer"
                >
                  {showTkKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <button
                type="button"
                disabled={testingTk}
                onClick={() => void handleTestTk()}
                className="h-9 px-3.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#ea580c] shrink-0"
              >
                {testingTk ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>Tes Koneksi</span>
              </button>
            </div>
          </div>

          {/* PayQRIS API Key & Webhook Secret */}
          <div className="rounded-2xl fintech-card p-4 sm:p-5 space-y-3">
            <div>
              <h3 className="text-sm font-bold flex items-center gap-2">
                <QrCode className="w-4 h-4 text-[#ea580c]" />
                <span>PayQRIS Payment Gateway</span>
              </h3>
              <p className="text-[11px] text-neutral-500 mt-0.5">
                Digunakan untuk membuat invoice QRIS dinamis dan memverifikasi pembayaran otomatis.
              </p>
            </div>

            {config.hasPayqrisApiKey && (
              <div className="text-[11px] px-3 py-2 rounded-lg border border-emerald-500/25 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
                <span className="font-mono truncate">
                  API Key ({config.payqrisSource}): {config.payqrisApiKeyMasked}
                </span>
                {config.payqrisSource === 'admin' && (
                  <button
                    type="button"
                    onClick={() => void handleSave({ clearPayqrisApiKey: true })}
                    className="text-red-600 dark:text-red-400 inline-flex items-center gap-1 cursor-pointer shrink-0 font-semibold"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Hapus</span>
                  </button>
                )}
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <input
                  type={showPqKey ? 'text' : 'password'}
                  value={pqKeyInput}
                  onChange={(e) => setPqKeyInput(e.target.value)}
                  placeholder={config.hasPayqrisApiKey ? 'Masukkan PayQRIS API Key baru...' : 'PayQRIS API Key'}
                  className={`${inputCls} w-full pr-9 font-mono`}
                />
                <button
                  type="button"
                  onClick={() => setShowPqKey((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 cursor-pointer"
                >
                  {showPqKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <button
                type="button"
                disabled={testingPq}
                onClick={() => void handleTestPq()}
                className="h-9 px-3.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:border-[#ea580c] shrink-0"
              >
                {testingPq ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
                <span>Tes QRIS</span>
              </button>
            </div>

            <div className="pt-1 space-y-2">
              <label className="block text-[11px] text-neutral-500">
                Webhook Secret PayQRIS (opsional, untuk verifikasi instan HMAC-SHA256)
              </label>
              {config.hasPayqrisWebhookSecret && (
                <div className="text-[11px] px-3 py-2 rounded-lg border border-emerald-500/25 bg-emerald-500/8 text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
                  <span className="font-mono truncate">
                    Secret ({config.payqrisWebhookSource}): {config.payqrisWebhookSecretMasked}
                  </span>
                  {config.payqrisWebhookSource === 'admin' && (
                    <button
                      type="button"
                      onClick={() => void handleSave({ clearPayqrisWebhookSecret: true })}
                      className="text-red-600 dark:text-red-400 inline-flex items-center gap-1 cursor-pointer shrink-0 font-semibold"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              )}
              <div className="relative">
                <input
                  type={showPqWebhook ? 'text' : 'password'}
                  value={pqWebhookInput}
                  onChange={(e) => setPqWebhookInput(e.target.value)}
                  placeholder={config.hasPayqrisWebhookSecret ? 'Masukkan webhook secret baru...' : 'whsec_...'}
                  className={`${inputCls} w-full pr-9 font-mono`}
                />
                <button
                  type="button"
                  onClick={() => setShowPqWebhook((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 cursor-pointer"
                >
                  {showPqWebhook ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-neutral-500 pt-1">
                <span className="font-mono truncate">Webhook URL: {config.webhookUrlHint}</span>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(config.webhookUrlHint).catch(() => {});
                    setCopiedWebhook(true);
                    setTimeout(() => setCopiedWebhook(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 text-[#ea580c] font-semibold cursor-pointer shrink-0"
                >
                  {copiedWebhook ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedWebhook ? 'Disalin' : 'Salin'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: PRICING & PLANS */}
      {subTab === 'pricing' && (
        <div className="space-y-4">
          <div className="rounded-2xl fintech-card p-4 sm:p-5 space-y-4">
            <h3 className="text-sm font-bold">Margin Keuntungan &amp; Durasi</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div>
                <label className="block text-[11px] text-neutral-500 mb-1">Markup Persen (%)</label>
                <input
                  type="number"
                  min={0}
                  max={500}
                  value={config.markupPercent}
                  onChange={(e) => setConfig({ ...config, markupPercent: Math.max(0, Number(e.target.value) || 0) })}
                  className={`${inputCls} w-full font-mono tabular-nums`}
                />
              </div>
              <div>
                <label className="block text-[11px] text-neutral-500 mb-1">Markup Flat (Rp / bln)</label>
                <input
                  type="number"
                  min={0}
                  step={500}
                  value={config.markupFlatIdr}
                  onChange={(e) => setConfig({ ...config, markupFlatIdr: Math.max(0, Number(e.target.value) || 0) })}
                  className={`${inputCls} w-full font-mono tabular-nums`}
                />
              </div>
              <div>
                <label htmlFor="admin_vps_default_loc" className="block text-[11px] text-neutral-500 mb-1">
                  Lokasi Default
                </label>
                <ProfessionalSelect
                  id="admin_vps_default_loc"
                  value={config.defaultLocation}
                  options={[
                    { value: '', label: 'Otomatis (Provider)', badge: 'Auto' },
                    ...locations.map((l) => ({ value: l.key, label: l.name, badge: l.key.toUpperCase() })),
                  ]}
                  onChange={(val) => setConfig({ ...config, defaultLocation: val })}
                  align="full"
                  searchable={locations.length > 6}
                  searchPlaceholder="Cari lokasi..."
                  buttonClassName="h-9 !rounded-lg !px-3 !font-sans"
                />
              </div>
              <div>
                <label htmlFor="admin_vps_default_os" className="block text-[11px] text-neutral-500 mb-1">
                  OS Default
                </label>
                <ProfessionalSelect
                  id="admin_vps_default_os"
                  value={config.defaultOs}
                  options={osList.map((o) => ({ value: o.key, label: o.label }))}
                  onChange={(val) => setConfig({ ...config, defaultOs: val })}
                  align="full"
                  searchable={osList.length > 6}
                  searchPlaceholder="Cari OS..."
                  buttonClassName="h-9 !rounded-lg !px-3 !font-sans"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-neutral-500 mb-2">Durasi Langganan yang Diizinkan</label>
              <div className="flex flex-wrap gap-2">
                {ALL_PERIODS.map((p) => {
                  const active = config.allowedPeriods.includes(p);
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => handleTogglePeriod(p)}
                      className={`h-8 px-3 rounded-full text-xs font-bold border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#ea580c] border-[#ea580c] text-white'
                          : 'border-neutral-200 dark:border-[#2a2e39] text-neutral-600 dark:text-neutral-300'
                      }`}
                    >
                      {p} Bulan
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="rounded-2xl fintech-card overflow-x-auto">
            <div className="px-5 py-3 border-b border-neutral-200 dark:border-[#2a2e39] flex items-center justify-between">
              <h3 className="text-sm font-bold">Daftar Paket TokenKoding ({plans.length})</h3>
              <span className="text-[11px] text-neutral-500">Harga jual dihitung otomatis atau override manual</span>
            </div>
            <table className="w-full text-left border-collapse text-xs min-w-[780px]">
              <thead className="bg-neutral-50/80 dark:bg-[#1e222d]/60 border-b border-neutral-200 dark:border-[#2a2e39] text-neutral-500">
                <tr>
                  <th className="py-2.5 px-4">Tampil</th>
                  <th className="py-2.5 px-3">Paket</th>
                  <th className="py-2.5 px-3">Modal</th>
                  <th className="py-2.5 px-3">Harga Jual</th>
                  <th className="py-2.5 px-3">Override (Rp)</th>
                  <th className="py-2.5 px-3">Badge</th>
                  <th className="py-2.5 px-4 text-center">Populer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-[#2a2e39]">
                {plans.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-neutral-500">
                      Katalog belum termuat. Klik &ldquo;Sync Katalog&rdquo;.
                    </td>
                  </tr>
                ) : (
                  plans.map((p) => {
                    const ov = config.planOverrides[p.key] || { enabled: true };
                    const sell = previewSellPrice(p);
                    return (
                      <tr key={p.key} className="h-12">
                        <td className="px-4">
                          <input
                            type="checkbox"
                            checked={ov.enabled !== false}
                            onChange={(e) => updatePlanOverride(p.key, { enabled: e.target.checked })}
                            className="accent-[#ea580c] w-4 h-4 cursor-pointer"
                          />
                        </td>
                        <td className="px-3">
                          <div className="font-bold flex items-center gap-1.5">
                            <span>{p.key}</span>
                            {!p.available && (
                              <span className="text-[9.5px] px-1.5 py-0.5 rounded bg-red-500/12 text-red-600 dark:text-red-300 font-bold">
                                HABIS
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-neutral-500 font-mono">
                            {p.vcpu} vCPU · {formatRamLabel(p.ramMb)} · {p.diskGb} GB
                          </div>
                        </td>
                        <td className="px-3 font-mono tabular-nums text-neutral-500">
                          {formatIdr(p.basePriceIdr)}
                        </td>
                        <td className="px-3 font-mono tabular-nums font-bold text-[#ea580c]">
                          {formatIdr(sell)}
                        </td>
                        <td className="px-3">
                          <input
                            type="number"
                            min={0}
                            step={100}
                            placeholder="Otomatis"
                            value={ov.customPriceIdr ?? ''}
                            onChange={(e) =>
                              updatePlanOverride(p.key, {
                                customPriceIdr: e.target.value === '' ? null : Number(e.target.value),
                              })
                            }
                            className={`${inputCls} w-28 font-mono tabular-nums h-8`}
                          />
                        </td>
                        <td className="px-3">
                          <input
                            type="text"
                            maxLength={24}
                            placeholder="mis. Hemat"
                            value={ov.badge ?? ''}
                            onChange={(e) => updatePlanOverride(p.key, { badge: e.target.value || null })}
                            className={`${inputCls} w-24 h-8`}
                          />
                        </td>
                        <td className="px-4 text-center">
                          <input
                            type="checkbox"
                            checked={Boolean(ov.recommended)}
                            onChange={(e) => updatePlanOverride(p.key, { recommended: e.target.checked })}
                            className="accent-[#ea580c] w-4 h-4 cursor-pointer"
                          />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: ORDERS */}
      {subTab === 'orders' && (
        <div className="rounded-2xl fintech-card overflow-x-auto">
          <div className="px-5 py-3 border-b border-neutral-200 dark:border-[#2a2e39] flex items-center justify-between">
            <h3 className="text-sm font-bold">Riwayat Pesanan VPS</h3>
            <button
              type="button"
              onClick={() => void loadAll(false)}
              className="text-[11px] font-semibold text-[#ea580c] inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Segarkan</span>
            </button>
          </div>
          <table className="w-full text-left border-collapse text-xs min-w-[820px]">
            <thead className="bg-neutral-50/80 dark:bg-[#1e222d]/60 border-b border-neutral-200 dark:border-[#2a2e39] text-neutral-500">
              <tr>
                <th className="py-2.5 px-4">Order</th>
                <th className="py-2.5 px-3">Pembeli</th>
                <th className="py-2.5 px-3">Spesifikasi</th>
                <th className="py-2.5 px-3">Total</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">IP / VPS</th>
                <th className="py-2.5 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-[#2a2e39]">
              {orders.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-neutral-500">
                    Belum ada pesanan VPS masuk.
                  </td>
                </tr>
              ) : (
                orders.map((o) => {
                  const meta = orderStatusMeta(o.status);
                  const busy = busyOrderId === o.id;
                  return (
                    <tr key={o.id} className="h-14">
                      <td className="px-4">
                        <div className="font-mono font-bold text-[11px]">{o.vpsName}</div>
                        <div className="text-[10px] font-mono text-neutral-500">{o.id}</div>
                      </td>
                      <td className="px-3">
                        <div className="font-semibold truncate max-w-[150px]">{o.userName}</div>
                        <div className="text-[10.5px] text-neutral-500 truncate max-w-[150px]">{o.userEmail}</div>
                      </td>
                      <td className="px-3">
                        <div className="font-semibold">{o.planKey} · {o.periods} bln</div>
                        <div className="text-[10.5px] text-neutral-500">{o.osKey}</div>
                      </td>
                      <td className="px-3 font-mono tabular-nums font-bold">
                        {formatIdr(o.payAmountIdr)}
                      </td>
                      <td className="px-3">
                        <span className={`inline-flex px-2 py-0.5 rounded-full text-[10.5px] font-bold border ${meta.cls}`}>
                          {meta.label}
                        </span>
                        {o.provisionError && (
                          <div className="text-[10px] text-red-500 mt-0.5 max-w-[180px] truncate" title={o.provisionError}>
                            {o.provisionError}
                          </div>
                        )}
                      </td>
                      <td className="px-3 font-mono text-[11px] text-neutral-600 dark:text-neutral-300">
                        {o.vps?.publicIp ? `${o.vps.publicIp}${o.vps.sshPort ? `:${o.vps.sshPort}` : ''}` : '—'}
                      </td>
                      <td className="px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleOrderAction(o.id, 'sync')}
                            className="h-7 px-2.5 rounded-md border border-neutral-200 dark:border-[#2a2e39] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer hover:border-[#ea580c] disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} />
                            <span>Cek</span>
                          </button>
                          {(o.status === 'PAID' || o.status === 'PROVISION_FAILED') && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleOrderAction(o.id, 'provision')}
                              className="h-7 px-2.5 rounded-md bg-[#ea580c] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                            >
                              <Play className="w-3 h-3" />
                              <span>Buat VPS</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
