import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { appMemoryStore } from '../services/appMemoryStore';
import { flushCriticalUserState, USER_STATE_HYDRATED_EVENT } from '../services/userStateSync';
import {
  Activity,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Database,
  Download,
  LayoutDashboard,
  Megaphone,
  Menu,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Search,
  Server,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { adminApi } from '../services/authService';
import {
  fetchPayqrisSummary,
  updatePayqrisSupportAttribution,
  type PayqrisSummaryResponse,
  type PayqrisSupportItem,
} from '../services/payqrisService';
import { adminVpsShopApi, formatIdr } from '../services/vpsShopService';
import {
  USER_ROLES,
  isAdminRole,
  isFullAdminRole,
  type AdminOverviewStats,
  type AdminSessionRow,
  type AnnouncementLevel,
  type AppAnnouncement,
  type AppMenuToggleConfig,
  type AppPlatformSettings,
  type AuditLogEntry,
  type UserRole,
} from '../types/auth';
import type { VpsOrderStatus, VpsShopOrder } from '../types/vpsShop';
import { ProfessionalSelect } from './ProfessionalSelect';
import {
  RevenueCompositionDonut,
  RevenueTrendChart,
  buildDailySeriesDates,
  toJakartaDateKey,
  type DailyRevenuePoint,
} from './admin/AdminCharts';
import { AdminUsersSection } from './admin/AdminUsersSection';
import { AdminDatabaseSection } from './admin/AdminDatabaseSection';
import { AdminVpsShopSection } from './admin/AdminVpsShopSection';

type AdminSectionKey =
  | 'overview'
  | 'users'
  | 'vps_shop'
  | 'menus'
  | 'announcements'
  | 'security'
  | 'audit'
  | 'database';

type AuditCategory = 'all' | 'auth' | 'user' | 'vps' | 'settings';
type MenuFilter = 'all' | 'active' | 'inactive';

interface AdminDashboardViewProps {
  onBack: () => void;
}

const NAV_GROUPS: Array<{
  group: string;
  items: Array<{
    key: AdminSectionKey;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}> = [
  {
    group: 'Utama',
    items: [
      { key: 'overview', label: 'Ringkasan', icon: LayoutDashboard },
      { key: 'users', label: 'Kelola User', icon: Users },
      { key: 'vps_shop', label: 'Beli VPS & QRIS', icon: ShoppingBag },
    ],
  },
  {
    group: 'Platform',
    items: [
      { key: 'menus', label: 'Menu & Fitur', icon: Sliders },
      { key: 'announcements', label: 'Pengumuman', icon: Megaphone },
    ],
  },
  {
    group: 'Sistem & Log',
    items: [
      { key: 'security', label: 'Sesi & Keamanan', icon: Shield },
      { key: 'audit', label: 'Audit Log', icon: Activity },
      { key: 'database', label: 'Database SQL', icon: Database },
    ],
  },
];

const NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

const MENU_CONTROL_META: Array<{ key: keyof AppMenuToggleConfig; label: string; desc: string }> = [
  { key: 'chart', label: 'Chart Trading Interaktif', desc: 'Tampilan grafik candlestick utama & indikator SMC.' },
  { key: 'signals', label: 'Robot & Auto Signal', desc: 'Pemindai sinyal otomatis BUY/SELL multi-timeframe.' },
  { key: 'news', label: 'Berita Pasar', desc: 'Feed berita finansial global & terjemahan.' },
  { key: 'calendar', label: 'Kalender Ekonomi', desc: 'Jadwal rilis berita ekonomi berdampak tinggi.' },
  { key: 'tv', label: 'Live TV Finansial', desc: 'Streaming Bloomberg, CNBC, dan channel pasar.' },
  { key: 'journal', label: 'Jurnal Trading', desc: 'Pencatatan dan evaluasi performa MT4/MT5.' },
  { key: 'messages', label: 'Chat', desc: 'Ruang diskusi, pesan pribadi, dan sinyal antar trader.' },
  { key: 'account', label: 'Akun Trading & Simulasi', desc: 'Panel order MetaTrader dan backtest simulasi.' },
  { key: 'donation', label: 'Halaman Donasi', desc: 'Tombol dan halaman dukungan komunitas.' },
  { key: 'aiAssistant', label: 'AI Market Assistant', desc: 'Asisten analisis market berbasis AI.' },
  { key: 'backtest', label: 'Mode Replay & Backtest', desc: 'Simulasi bar replay historis pada chart.' },
  { key: 'metatrader', label: 'Koneksi MetaTrader', desc: 'Integrasi akun broker MT4 & MT5.' },
  { key: 'vpsAutotrade', label: 'Cloud VPS Auto-Trade', desc: 'Mesin otomatis 24/7 di server cloud.' },
  { key: 'pwaInstall', label: 'Tombol Pasang APK/PWA', desc: 'Ajakan instalasi aplikasi di header.' },
];

const PAID_VPS_STATUSES = new Set<VpsOrderStatus>([
  'PAID',
  'PROVISIONING',
  'PREPARING',
  'RUNNING',
  'PROVISION_FAILED',
]);

const PROCESSING_VPS_STATUSES = new Set<VpsOrderStatus>(['PAID', 'PROVISIONING', 'PREPARING']);
const CLOSED_VPS_STATUSES = new Set<VpsOrderStatus>([
  'PROVISION_FAILED',
  'CANCELLED',
  'EXPIRED',
  'FAILED',
]);

function formatUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}h ${h}j`;
  if (h > 0) return `${h}j ${m}m`;
  return `${m}m ${sec % 60}d`;
}

function formatShortDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function vpsStatusLabel(status: VpsOrderStatus): { label: string; cls: string } {
  switch (status) {
    case 'RUNNING':
      return { label: 'Aktif', cls: 'text-emerald-700 dark:text-emerald-400' };
    case 'PAID':
      return { label: 'Lunas', cls: 'text-[#c2410c] dark:text-[#fb923c]' };
    case 'PROVISIONING':
      return { label: 'Membuat VPS', cls: 'text-sky-700 dark:text-sky-400' };
    case 'PREPARING':
      return { label: 'Menyiapkan', cls: 'text-sky-700 dark:text-sky-400' };
    case 'AWAITING_PAYMENT':
      return { label: 'Menunggu Bayar', cls: 'text-amber-700 dark:text-amber-400' };
    case 'PROVISION_FAILED':
      return { label: 'Gagal Buat', cls: 'text-red-700 dark:text-red-400' };
    case 'CANCELLED':
      return { label: 'Batal', cls: 'text-neutral-500 dark:text-neutral-400' };
    case 'EXPIRED':
      return { label: 'Kedaluwarsa', cls: 'text-neutral-500 dark:text-neutral-400' };
    default:
      return { label: 'Gagal', cls: 'text-red-700 dark:text-red-400' };
  }
}

function classifyAuditAction(action: string): Exclude<AuditCategory, 'all'> {
  const a = action.toLowerCase();
  if (a.startsWith('auth.') || a.includes('login') || a.includes('register') || a.includes('session')) {
    return 'auth';
  }
  if (a.includes('vps') || a.includes('payqris') || a.includes('order')) {
    return 'vps';
  }
  if (a.startsWith('user.') || a.includes('users.')) {
    return 'user';
  }
  return 'settings';
}

function auditCategoryMeta(cat: Exclude<AuditCategory, 'all'>): { label: string; cls: string } {
  switch (cat) {
    case 'auth':
      return { label: 'Auth', cls: 'text-sky-700 dark:text-sky-400' };
    case 'user':
      return { label: 'User', cls: 'text-emerald-700 dark:text-emerald-400' };
    case 'vps':
      return { label: 'VPS & QRIS', cls: 'text-[#c2410c] dark:text-[#fb923c]' };
    default:
      return { label: 'Pengaturan', cls: 'text-neutral-600 dark:text-neutral-300' };
  }
}

function announcementLevelMeta(level: AnnouncementLevel): { label: string; dotCls: string } {
  switch (level) {
    case 'critical':
      return { label: 'Kritis', dotCls: 'bg-red-500' };
    case 'warning':
      return { label: 'Peringatan', dotCls: 'bg-amber-500' };
    case 'promo':
      return { label: 'Promo', dotCls: 'bg-[#ea580c]' };
    default:
      return { label: 'Info', dotCls: 'bg-sky-500' };
  }
}

const SwitchToggle: React.FC<{
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}> = ({ checked, disabled = false, onChange, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer disabled:opacity-50 ${
      checked
        ? 'bg-[#ea580c] border-[#ea580c]'
        : 'bg-neutral-200 dark:bg-[#2a2e39] border-neutral-300 dark:border-[#363a45]'
    }`}
  >
    <span
      className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
        checked ? 'translate-x-[22px]' : 'translate-x-[3px]'
      }`}
    />
  </button>
);

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({ onBack }) => {
  const { user, logout, refreshAppConfig } = useAuth();
  const [section, setSection] = useState<AdminSectionKey>(() => {
    const saved = appMemoryStore.getItem('masterfx_admin_section_v1');
    return saved ? (saved as AdminSectionKey) : 'overview';
  });

  useEffect(() => {
    try {
      if (appMemoryStore.getItem('masterfx_admin_section_v1') !== section) {
        appMemoryStore.setItem('masterfx_admin_section_v1', section);
        flushCriticalUserState();
      }
    } catch {
      // ignore
    }
  }, [section]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHydrated = () => {
      const saved = appMemoryStore.getItem('masterfx_admin_section_v1');
      if (saved) setSection(saved as AdminSectionKey);
      const savedDays = Number(appMemoryStore.getItem('masterfx_admin_revenue_days_v1'));
      if (savedDays === 7 || savedDays === 14 || savedDays === 30) {
        setRevenueDays(savedDays);
      }
    };
    window.addEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
    return () => window.removeEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
  }, []);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const mobileTabRefs = useRef<Partial<Record<AdminSectionKey, HTMLButtonElement | null>>>({});

  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);
  const notify = useCallback((msg: string, tone: 'success' | 'error' = 'success') => {
    setToast({ msg, tone });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 3800);
  }, []);

  const [overview, setOverview] = useState<AdminOverviewStats | null>(null);
  const [payqrisSummary, setPayqrisSummary] = useState<PayqrisSummaryResponse | null>(null);
  const [vpsOrders, setVpsOrders] = useState<VpsShopOrder[]>([]);
  const [revenueDays, setRevenueDays] = useState<7 | 14 | 30>(() => {
    const saved = Number(appMemoryStore.getItem('masterfx_admin_revenue_days_v1'));
    return saved === 7 || saved === 14 || saved === 30 ? saved : 7;
  });

  useEffect(() => {
    try {
      if (appMemoryStore.getItem('masterfx_admin_revenue_days_v1') !== String(revenueDays)) {
        appMemoryStore.setItem('masterfx_admin_revenue_days_v1', String(revenueDays));
        flushCriticalUserState();
      }
    } catch {
      // ignore
    }
  }, [revenueDays]);

  const [settings, setSettings] = useState<AppPlatformSettings | null>(null);
  const [announcements, setAnnouncements] = useState<AppAnnouncement[]>([]);
  const [sessions, setSessions] = useState<AdminSessionRow[]>([]);
  const [sessionSearch, setSessionSearch] = useState('');
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditCategory, setAuditCategory] = useState<AuditCategory>('all');
  const [menuSearch, setMenuSearch] = useState('');
  const [menuFilter, setMenuFilter] = useState<MenuFilter>('all');

  const [loading, setLoading] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // New announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annLevel, setAnnLevel] = useState<AnnouncementLevel>('info');
  const [annRole, setAnnRole] = useState<'all' | UserRole>('all');

  // Edit PayQRIS donor attribution modal
  const [editingSupport, setEditingSupport] = useState<PayqrisSupportItem | null>(null);
  const [editSupporterName, setEditSupporterName] = useState('');
  const [editSupporterUsername, setEditSupporterUsername] = useState('');
  const [editSupportMessage, setEditSupportMessage] = useState('');
  const [savingSupport, setSavingSupport] = useState(false);

  const isAllowed = Boolean(user && isAdminRole(user.role));
  const isFullAdmin = Boolean(user && isFullAdminRole(user.role));

  const openEditSupportModal = (item: PayqrisSupportItem) => {
    setEditingSupport(item);
    setEditSupporterName(
      item.supporterName && item.supporterName !== 'Pendukung MasterFX' ? item.supporterName : ''
    );
    setEditSupporterUsername(item.supporterUsername || '');
    setEditSupportMessage(item.supportMessage || '');
  };

  const handleSaveSupportEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSupport) return;
    setSavingSupport(true);
    try {
      const updated = await updatePayqrisSupportAttribution(editingSupport.orderId, {
        supporterName: editSupporterName.trim(),
        supporterUsername: editSupporterUsername.trim().replace(/^@+/, ''),
        supportMessage: editSupportMessage.trim(),
      });
      setPayqrisSummary((prev) => {
        if (!prev) return prev;
        const nextSupports = prev.recentSupports.map((row) =>
          row.orderId === updated.orderId ? updated : row
        );
        const supporterKeys = new Set<string>();
        for (const row of nextSupports) {
          supporterKeys.add(
            row.supporterUsername
              ? `un:${row.supporterUsername.trim().toLowerCase()}`
              : (row.supporterName || '').trim().toLowerCase() || row.orderId
          );
        }
        return {
          ...prev,
          recentSupports: nextSupports,
          supporterCount: supporterKeys.size,
        };
      });
      setEditingSupport(null);
      notify('Data pendonasi berhasil diperbarui.');
    } catch (err: any) {
      notify(err?.message || 'Gagal memperbarui data pendonasi.', 'error');
    } finally {
      setSavingSupport(false);
    }
  };

  useEffect(() => {
    const el = mobileTabRefs.current[section];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [section]);

  const loadSectionData = useCallback(
    async (forceRefresh = false) => {
      if (!isAllowed) return;
      setLoading(true);
      try {
        if (section === 'overview') {
          const [overviewData, pqRes, ordRes] = await Promise.all([
            adminApi.getOverview(),
            fetchPayqrisSummary(forceRefresh).catch(() => null),
            adminVpsShopApi.listOrders().catch(() => ({ orders: [] as VpsShopOrder[] })),
          ]);
          setOverview(overviewData);
          setPayqrisSummary(pqRes);
          setVpsOrders(ordRes.orders || []);
        } else if (section === 'menus' || section === 'security') {
          const [setRes, sesRes] = await Promise.all([
            adminApi.getSettings(),
            section === 'security' ? adminApi.listSessions() : Promise.resolve({ sessions: [] }),
          ]);
          setSettings(setRes.settings);
          if (section === 'security') setSessions(sesRes.sessions);
        } else if (section === 'announcements') {
          const res = await adminApi.listAnnouncements();
          setAnnouncements(res.announcements);
        } else if (section === 'audit') {
          const res = await adminApi.listAuditLogs({ search: auditSearch.trim(), limit: 200 });
          setAuditLogs(res.logs);
        }
      } catch (err: any) {
        notify(err?.message || 'Gagal memuat data panel admin.', 'error');
      } finally {
        setLoading(false);
      }
    },
    [isAllowed, section, auditSearch, notify]
  );

  useEffect(() => {
    void loadSectionData(false);
  }, [loadSectionData]);

  // Derived real financial metrics for Overview
  const financeMetrics = useMemo(() => {
    const donationGross = Math.max(0, Number(payqrisSummary?.totalAmountIdr || 0));
    const donationNet =
      payqrisSummary?.totalNetAmountIdr !== null && payqrisSummary?.totalNetAmountIdr !== undefined
        ? Math.max(0, Number(payqrisSummary.totalNetAmountIdr))
        : null;
    const donationCount = Math.max(0, Number(payqrisSummary?.transactionCount || 0));
    const supporterCount = Math.max(0, Number(payqrisSummary?.supporterCount || 0));

    let vpsGross = 0;
    let vpsProfit = 0;
    let vpsPaidCount = 0;
    let vpsActiveCount = 0;
    let vpsProcessingCount = 0;
    let vpsPendingCount = 0;
    let vpsPendingAmount = 0;
    let vpsClosedCount = 0;

    for (const order of vpsOrders) {
      if (PAID_VPS_STATUSES.has(order.status)) {
        const paid = Math.max(0, Number(order.payAmountIdr || order.totalAmountIdr || 0));
        const cost = Math.max(0, Number(order.baseMonthlyIdr || 0) * Math.max(1, Number(order.periods || 1)));
        vpsGross += paid;
        vpsProfit += Math.max(0, Number(order.totalAmountIdr || paid) - cost);
        vpsPaidCount += 1;
      }
      if (order.status === 'RUNNING') vpsActiveCount += 1;
      else if (PROCESSING_VPS_STATUSES.has(order.status)) vpsProcessingCount += 1;
      else if (order.status === 'AWAITING_PAYMENT') {
        vpsPendingCount += 1;
        vpsPendingAmount += Math.max(0, Number(order.payAmountIdr || order.totalAmountIdr || 0));
      } else if (CLOSED_VPS_STATUSES.has(order.status)) {
        vpsClosedCount += 1;
      }
    }

    const totalCombinedGross = donationGross + vpsGross;
    const totalPaidCount = donationCount + vpsPaidCount;

    return {
      donationGross,
      donationNet,
      donationCount,
      supporterCount,
      vpsGross,
      vpsProfit,
      vpsPaidCount,
      vpsActiveCount,
      vpsProcessingCount,
      vpsPendingCount,
      vpsPendingAmount,
      vpsClosedCount,
      vpsTotalCount: vpsOrders.length,
      totalCombinedGross,
      totalPaidCount,
    };
  }, [payqrisSummary, vpsOrders]);

  const dailyRevenueSeries = useMemo<DailyRevenuePoint[]>(() => {
    const slots = buildDailySeriesDates(revenueDays);
    const map = new Map<string, DailyRevenuePoint>();
    for (const s of slots) {
      map.set(s.dateKey, {
        dateKey: s.dateKey,
        label: s.label,
        shortLabel: s.shortLabel,
        donationIdr: 0,
        vpsIdr: 0,
        donationCount: 0,
        vpsCount: 0,
      });
    }

    for (const sup of payqrisSummary?.recentSupports || []) {
      const dk = toJakartaDateKey(sup.updatedAt);
      const bucket = dk ? map.get(dk) : undefined;
      if (bucket) {
        bucket.donationIdr += Math.max(0, Number(sup.payAmountIdr || sup.amountIdr || 0));
        bucket.donationCount += 1;
      }
    }

    for (const ord of vpsOrders) {
      if (!PAID_VPS_STATUSES.has(ord.status)) continue;
      const dk = toJakartaDateKey(ord.paidAt || ord.createdAt);
      const bucket = dk ? map.get(dk) : undefined;
      if (bucket) {
        bucket.vpsIdr += Math.max(0, Number(ord.payAmountIdr || ord.totalAmountIdr || 0));
        bucket.vpsCount += 1;
      }
    }

    return Array.from(map.values());
  }, [revenueDays, payqrisSummary, vpsOrders]);

  const filteredMenuMeta = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return MENU_CONTROL_META.filter((item) => {
      const enabled = settings ? settings.menus[item.key] : true;
      if (menuFilter === 'active' && !enabled) return false;
      if (menuFilter === 'inactive' && enabled) return false;
      if (!q) return true;
      return item.label.toLowerCase().includes(q) || item.desc.toLowerCase().includes(q);
    });
  }, [menuSearch, menuFilter, settings]);

  const menuCounts = useMemo(() => {
    const total = MENU_CONTROL_META.length;
    const active = settings
      ? MENU_CONTROL_META.filter((m) => settings.menus[m.key]).length
      : total;
    return { total, active, inactive: total - active };
  }, [settings]);

  const announcementStats = useMemo(() => {
    const total = announcements.length;
    const active = announcements.filter((a) => a.isActive).length;
    const critical = announcements.filter((a) => a.level === 'critical' && a.isActive).length;
    return { total, active, inactive: total - active, critical };
  }, [announcements]);

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter(
      (s) =>
        s.username.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q) ||
        (s.ipAddress || '').toLowerCase().includes(q) ||
        s.tokenPrefix.toLowerCase().includes(q)
    );
  }, [sessions, sessionSearch]);

  const auditStats = useMemo(() => {
    let auth = 0;
    let userCount = 0;
    let vps = 0;
    let settingsCount = 0;
    for (const log of auditLogs) {
      const cat = classifyAuditAction(log.action);
      if (cat === 'auth') auth += 1;
      else if (cat === 'user') userCount += 1;
      else if (cat === 'vps') vps += 1;
      else settingsCount += 1;
    }
    return { total: auditLogs.length, auth, user: userCount, vps, settings: settingsCount };
  }, [auditLogs]);

  const filteredAuditLogs = useMemo(() => {
    if (auditCategory === 'all') return auditLogs;
    return auditLogs.filter((l) => classifyAuditAction(l.action) === auditCategory);
  }, [auditLogs, auditCategory]);

  const handleExportAuditCsv = () => {
    const header = ['Waktu', 'Kategori', 'Aksi', 'Pelaku', 'Target', 'IP'];
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = filteredAuditLogs.map((l) => [
      esc(l.createdAt),
      esc(auditCategoryMeta(classifyAuditAction(l.action)).label),
      esc(l.action),
      esc(l.actorEmail || 'system'),
      esc(l.targetType ? `${l.targetType}:${l.targetId || ''}` : ''),
      esc(l.ipAddress || ''),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `masterfx-audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveSettings = async () => {
    if (!settings) return;
    setSavingSettings(true);
    try {
      const res = await adminApi.updateSettings(settings);
      setSettings(res.settings);
      await refreshAppConfig();
      notify('Pengaturan aplikasi berhasil disimpan & diterapkan live.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal menyimpan pengaturan.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleCreateAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminApi.createAnnouncement({
        title: annTitle.trim(),
        body: annBody.trim(),
        level: annLevel,
        targetRole: annRole,
        isActive: true,
      });
      setAnnTitle('');
      setAnnBody('');
      const res = await adminApi.listAnnouncements();
      setAnnouncements(res.announcements);
      await refreshAppConfig();
      notify('Pengumuman berhasil diterbitkan.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal membuat pengumuman.', 'error');
    }
  };

  const handleToggleAnnouncement = async (ann: AppAnnouncement) => {
    try {
      await adminApi.updateAnnouncement(ann.id, { isActive: !ann.isActive });
      const res = await adminApi.listAnnouncements();
      setAnnouncements(res.announcements);
      await refreshAppConfig();
    } catch (err: any) {
      notify(err?.message || 'Gagal memperbarui pengumuman.', 'error');
    }
  };

  const handleDeleteAnnouncement = async (id: string) => {
    try {
      await adminApi.deleteAnnouncement(id);
      const res = await adminApi.listAnnouncements();
      setAnnouncements(res.announcements);
      await refreshAppConfig();
      notify('Pengumuman dihapus.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal menghapus pengumuman.', 'error');
    }
  };

  const handleRevokeSession = async (prefix: string) => {
    try {
      await adminApi.revokeSession(prefix);
      const res = await adminApi.listSessions();
      setSessions(res.sessions);
      notify('Sesi login berhasil diputus.', 'success');
    } catch (err: any) {
      notify(err?.message || 'Gagal memutus sesi.', 'error');
    }
  };

  if (!user || !isAllowed) {
    return (
      <div className="w-full h-full bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] flex items-center justify-center p-6 font-['Plus_Jakarta_Sans',sans-serif]">
        <div className="w-full max-w-md rounded-2xl fintech-card p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-neutral-100 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6 text-[#ea580c] dark:text-[#fb923c]" />
          </div>
          <h1 className="text-lg font-black tracking-tight">Akses Panel Admin Terbatas</h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
            {user
              ? `Akun Anda (@${user.username}) memiliki peran "${user.role}" yang tidak memiliki izin membuka konsol administrator.`
              : 'Silakan masuk menggunakan akun yang memiliki hak akses administrator untuk mengelola platform MasterFX.'}
          </p>
          <div className="flex items-center justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={onBack}
              className="h-10 px-5 rounded-full fintech-pill-inactive text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              Kembali ke Chart
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="h-10 px-5 rounded-full fintech-pill-primary text-xs font-black cursor-pointer whitespace-nowrap"
            >
              {user ? 'Ganti Akun' : 'Masuk'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const activeNavMeta = NAV_ITEMS.find((n) => n.key === section) || NAV_ITEMS[0];
  const inputCls =
    'h-9 px-3 rounded-lg text-xs bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] focus:border-[#ea580c] transition-colors outline-none';

  const sidebarContent = (
    <div className="flex flex-col h-full font-['Plus_Jakarta_Sans',sans-serif]">
      <div className="h-[68px] px-4 border-b border-neutral-200/80 dark:border-[#2a2e39] flex items-center justify-between shrink-0">
        <div className="min-w-0">
          <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5">
            KENDALI PLATFORM
          </span>
          <span className="text-sm font-black tracking-tight uppercase block leading-tight">
            MasterFX Admin
          </span>
        </div>
        <button
          type="button"
          onClick={() => setMobileNavOpen(false)}
          aria-label="Tutup menu admin"
          className="lg:hidden w-8 h-8 rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
      <nav className="flex-1 overflow-y-auto p-3 space-y-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.group} className="space-y-1">
            <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-neutral-400 dark:text-neutral-500">
              {group.group}
            </div>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = section === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    setSection(item.key);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full h-9 px-3 rounded-lg flex items-center gap-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#ea580c] text-white'
                      : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-[#1e222d] hover:text-neutral-900 dark:hover:text-neutral-100'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="p-3 border-t border-neutral-200/80 dark:border-[#2a2e39] space-y-2.5 shrink-0">
        <div className="px-2 text-xs">
          <div className="font-bold truncate">{user.fullName}</div>
          <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
            {user.role.replace('_', ' ')} · {user.email}
          </div>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="w-full h-9 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Terminal
        </button>
      </div>
    </div>
  );

  const periodRangeLabel = payqrisSummary?.period?.label || 'Minggu ini';
  const vpsDenom = Math.max(1, financeMetrics.vpsTotalCount);
  const vpsStatusRows = [
    { key: 'active', label: 'Aktif', count: financeMetrics.vpsActiveCount, barCls: 'bg-emerald-500' },
    { key: 'processing', label: 'Diproses', count: financeMetrics.vpsProcessingCount, barCls: 'bg-sky-500' },
    { key: 'pending', label: 'Menunggu Bayar', count: financeMetrics.vpsPendingCount, barCls: 'bg-amber-500' },
    { key: 'closed', label: 'Gagal / Batal', count: financeMetrics.vpsClosedCount, barCls: 'bg-neutral-400 dark:bg-neutral-600' },
  ];

  return (
    <div className="w-full h-full flex bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] overflow-hidden select-text font-['Plus_Jakarta_Sans',sans-serif] relative">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-[248px] shrink-0 flex-col border-r border-neutral-200/80 dark:border-[#2a2e39] bg-white/95 dark:bg-[#131722]">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-[10060] lg:hidden flex">
          <div onClick={() => setMobileNavOpen(false)} className="fixed inset-0 bg-[#131722]/60" />
          <aside className="relative z-10 w-[264px] max-w-[85vw] h-full fintech-sheet border-r border-neutral-200 dark:border-[#2a2e39]">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
        {/* Floating Split-Capsule Header matching MasterFX signature design */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none max-w-6xl mx-auto w-full flex items-center justify-between gap-2">
            {/* Left Floating Capsule */}
            <div className="pointer-events-auto relative h-[48px] pl-1.5 pr-4 py-1 rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 overflow-hidden">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Buka menu admin"
                className="lg:hidden w-[36px] h-[36px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
              >
                <Menu className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onBack}
                aria-label="Kembali ke Chart"
                className="hidden lg:flex w-[36px] h-[36px] rounded-full fintech-pill-inactive items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <div className="min-w-0 text-left overflow-hidden">
                <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                  PANEL ADMIN
                </span>
                <h1 className="text-[13px] sm:text-sm font-black tracking-tight uppercase leading-tight truncate">
                  {activeNavMeta.label}
                </h1>
              </div>
            </div>

            {/* Right Floating Action Pills */}
            <div className="pointer-events-auto flex items-center gap-2 shrink-0">
              {(section === 'menus' || section === 'security') && isFullAdmin && settings && (
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => void handleSaveSettings()}
                  aria-label="Simpan pengaturan"
                  className="h-[48px] w-[48px] sm:w-auto sm:px-4 rounded-full fintech-pill-primary text-[11px] font-black uppercase tracking-wider inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap active:scale-95 transition-transform"
                >
                  <Save className="w-4 h-4 shrink-0" />
                  <span className="hidden sm:inline">{savingSettings ? 'Menyimpan...' : 'Simpan'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadSectionData(true)}
                aria-label="Segarkan data"
                className="h-[48px] w-[48px] sm:w-auto sm:px-4 rounded-full fintech-capsule text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap active:scale-95 transition-transform"
              >
                <RefreshCw className={`w-4 h-4 shrink-0 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Segarkan</span>
              </button>
            </div>
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 pt-[calc(68px+max(10px,env(safe-area-inset-top,10px)))] pb-24">
          <div className="max-w-6xl mx-auto space-y-4">
            {/* Mobile Horizontal Tab Switcher */}
            <div className="lg:hidden relative -mx-3 px-3">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 pr-6">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = section === item.key;
                  return (
                    <button
                      key={item.key}
                      ref={(el) => {
                        mobileTabRefs.current[item.key] = el;
                      }}
                      type="button"
                      onClick={() => setSection(item.key)}
                      className={`h-8 px-3 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer border transition-colors ${
                        active
                          ? 'bg-[#ea580c] border-[#ea580c] text-white'
                          : 'bg-white dark:bg-[#1e222d] border-neutral-200 dark:border-[#2a2e39] text-neutral-600 dark:text-neutral-300'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
              <div className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-[#ffffff] dark:from-[#131722] to-transparent" />
            </div>

            {toast && (
              <div
                className={`px-4 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
                  toast.tone === 'success'
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                    : 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                }`}
              >
                <span className="flex items-center gap-2">
                  {toast.tone === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                  {toast.msg}
                </span>
                <button type="button" onClick={() => setToast(null)} className="cursor-pointer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* =========================== OVERVIEW =========================== */}
            {section === 'overview' && (
              <div className="space-y-4">
                {/* Row 1: Primary Financial & Growth KPIs */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
                  <div className="fintech-card rounded-xl p-4 flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      <span className="truncate">Total Pendapatan QRIS</span>
                      <Wallet className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                    </div>
                    <div className="mt-2 text-base sm:text-xl font-black tracking-tight font-mono-num tabular-nums truncate">
                      {formatIdr(financeMetrics.totalCombinedGross)}
                    </div>
                    <div className="mt-1 text-[10.5px] sm:text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums truncate">
                      {financeMetrics.totalPaidCount} lunas · Donasi + VPS
                    </div>
                  </div>

                  <div className="fintech-card rounded-xl p-4 flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      <span className="truncate">PayQRIS Donasi</span>
                      <QrCode className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                    </div>
                    <div className="mt-2 text-base sm:text-xl font-black tracking-tight font-mono-num tabular-nums text-[#c2410c] dark:text-[#fb923c] truncate">
                      {formatIdr(financeMetrics.donationGross)}
                    </div>
                    <div className="mt-1 text-[10.5px] sm:text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums truncate">
                      {financeMetrics.donationCount} trx · {financeMetrics.supporterCount} donatur
                    </div>
                  </div>

                  <div className="fintech-card rounded-xl p-4 flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      <span className="truncate">Penjualan VPS QRIS</span>
                      <Server className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    </div>
                    <div className="mt-2 text-base sm:text-xl font-black tracking-tight font-mono-num tabular-nums text-emerald-700 dark:text-emerald-400 truncate">
                      {formatIdr(financeMetrics.vpsGross)}
                    </div>
                    <div className="mt-1 text-[10.5px] sm:text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums truncate">
                      Profit {formatIdr(financeMetrics.vpsProfit)} · {financeMetrics.vpsActiveCount} aktif
                    </div>
                  </div>

                  <div className="fintech-card rounded-xl p-4 flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      <span className="truncate">Total User</span>
                      <Users className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                    </div>
                    <div className="mt-2 text-base sm:text-xl font-black tracking-tight font-mono-num tabular-nums">
                      {overview?.totalUsers ?? 0}
                    </div>
                    <div className="mt-1 text-[10.5px] sm:text-[11px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums truncate">
                      {overview?.activeUsers ?? 0} aktif · +{overview?.newUsers7d ?? 0} dalam 7 hari
                    </div>
                  </div>
                </div>

                {/* Row 2: Secondary Operational KPIs (Symmetrical 2x2 / 4-col) */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
                  <div className="fintech-card rounded-xl px-4 py-3.5 flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      <span className="truncate">Sesi Aktif</span>
                      <Shield className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    </div>
                    <div className="mt-1.5 text-lg font-black tracking-tight font-mono-num tabular-nums">
                      {overview?.activeSessions ?? 0}
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-neutral-500 dark:text-neutral-400 truncate">
                      {overview?.suspendedUsers ?? 0} tangguh · {overview?.bannedUsers ?? 0} blokir
                    </div>
                  </div>

                  <div className="fintech-card rounded-xl px-4 py-3.5 flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      <span className="truncate">Menunggu Bayar</span>
                      <Clock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    </div>
                    <div className="mt-1.5 text-lg font-black tracking-tight font-mono-num tabular-nums">
                      {financeMetrics.vpsPendingCount}
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums truncate">
                      Potensi {formatIdr(financeMetrics.vpsPendingAmount)}
                    </div>
                  </div>

                  <div className="fintech-card rounded-xl px-4 py-3.5 flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      <span className="truncate">Pengumuman Aktif</span>
                      <Megaphone className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    </div>
                    <div className="mt-1.5 text-lg font-black tracking-tight font-mono-num tabular-nums">
                      {overview?.activeAnnouncements ?? 0}
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums truncate">
                      {overview?.auditLogsCount ?? 0} catatan audit log
                    </div>
                  </div>

                  <div className="fintech-card rounded-xl px-4 py-3.5 flex flex-col justify-between min-w-0">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      <span className="truncate">Database</span>
                      <Database className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
                    </div>
                    <div className="mt-1.5 text-lg font-black tracking-tight font-mono-num tabular-nums truncate">
                      {overview?.database.connected ? (overview.database.engine === 'postgres' ? 'PostgreSQL' : 'MySQL') : 'Fallback'}
                    </div>
                    <div className="mt-0.5 text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums truncate">
                      {formatUptime(overview?.serverUptimeSec ?? 0)} · {overview?.memoryRssMb ?? 0} MB
                    </div>
                  </div>
                </div>

                {/* Row 3: Revenue Trend Chart + Composition Donut */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                  <div className="lg:col-span-8 fintech-card rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h2 className="text-sm font-bold text-[#131722] dark:text-white">
                          Tren Pendapatan Harian QRIS
                        </h2>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                          Gabungan donasi PayQRIS ({periodRangeLabel}) dan pesanan VPS lunas berdasarkan tanggal WIB.
                        </p>
                      </div>
                      <div className="inline-flex items-center p-0.5 rounded-lg bg-neutral-100 dark:bg-[#1e222d] border border-neutral-200/80 dark:border-[#2a2e39] shrink-0">
                        {([7, 14, 30] as const).map((d) => {
                          const active = revenueDays === d;
                          return (
                            <button
                              key={d}
                              type="button"
                              onClick={() => setRevenueDays(d)}
                              className={`h-7 px-2.5 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                                active
                                  ? 'bg-white dark:bg-[#131722] text-[#131722] dark:text-white border border-neutral-200/80 dark:border-[#2a2e39]'
                                  : 'text-neutral-500 dark:text-neutral-400 hover:text-[#131722] dark:hover:text-white border border-transparent'
                              }`}
                            >
                              {d}H
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <RevenueTrendChart data={dailyRevenueSeries} days={revenueDays} />

                    {payqrisSummary?.syncWarning && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-400 pt-2 border-t border-neutral-200/80 dark:border-[#2a2e39]">
                        Catatan sinkronisasi PayQRIS: {payqrisSummary.syncWarning}
                      </div>
                    )}
                  </div>

                  <div className="lg:col-span-4 fintech-card rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
                    <div>
                      <h2 className="text-sm font-bold text-[#131722] dark:text-white">
                        Komposisi Pendapatan
                      </h2>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                        {financeMetrics.donationNet !== null
                          ? `Net Donasi PayQRIS: ${formatIdr(financeMetrics.donationNet)}`
                          : `Periode Donasi: ${periodRangeLabel}`}
                      </p>
                    </div>

                    <RevenueCompositionDonut
                      totalLabel="Total QRIS"
                      segments={[
                        {
                          key: 'donation',
                          label: 'Donasi PayQRIS',
                          value: financeMetrics.donationGross,
                          count: financeMetrics.donationCount,
                          color: '#ea580c',
                        },
                        {
                          key: 'vps',
                          label: 'Penjualan VPS',
                          value: financeMetrics.vpsGross,
                          count: financeMetrics.vpsPaidCount,
                          color: '#10b981',
                        },
                      ]}
                    />

                    <div className="pt-2.5 border-t border-neutral-200/80 dark:border-[#2a2e39] flex items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400">
                      <span>
                        Gateway:{' '}
                        <span
                          className={
                            payqrisSummary?.configured
                              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                              : 'text-amber-700 dark:text-amber-400 font-semibold'
                          }
                        >
                          {payqrisSummary?.configured ? 'Terhubung' : 'Belum aktif'}
                        </span>
                      </span>
                      <span className="font-mono-num tabular-nums">
                        Webhook: {payqrisSummary?.webhookConfigured ? 'Aktif' : 'Polling'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Row 4: Symmetrical 2-Col Breakdown (Role User + Status VPS) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                  <div className="fintech-card rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-[#131722] dark:text-white">
                          Distribusi Role User
                        </h3>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                          Komposisi {overview?.totalUsers ?? 0} akun terdaftar.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSection('users')}
                        className="text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <span>Kelola user</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-3">
                      {USER_ROLES.map((role) => {
                        const count = overview?.roleBreakdown[role] ?? 0;
                        const pct =
                          overview && overview.totalUsers > 0
                            ? Math.round((count / overview.totalUsers) * 100)
                            : 0;
                        return (
                          <div key={role} className="space-y-1.5">
                            <div className="flex justify-between text-xs">
                              <span className="capitalize font-medium text-neutral-700 dark:text-neutral-200">
                                {role.replace('_', ' ')}
                              </span>
                              <span className="font-mono-num tabular-nums font-semibold">
                                {count} <span className="text-neutral-400 font-normal">({pct}%)</span>
                              </span>
                            </div>
                            <div className="h-2 rounded-full bg-neutral-100 dark:bg-[#1e222d] overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  role === 'admin' ? 'bg-sky-500' : 'bg-[#ea580c]'
                                }`}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-3 gap-2 pt-3 border-t border-neutral-200/80 dark:border-[#2a2e39] text-xs">
                      <div>
                        <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">Aktif</div>
                        <div className="font-mono-num tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                          {overview?.activeUsers ?? 0}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">Tangguh</div>
                        <div className="font-mono-num tabular-nums font-bold text-amber-700 dark:text-amber-400">
                          {overview?.suspendedUsers ?? 0}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">Blokir</div>
                        <div className="font-mono-num tabular-nums font-bold text-red-700 dark:text-red-400">
                          {overview?.bannedUsers ?? 0}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="fintech-card rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-[#131722] dark:text-white">
                          Status Pesanan VPS
                        </h3>
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                          Ringkasan {financeMetrics.vpsTotalCount} pesanan VPS QRIS.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSection('vps_shop')}
                        className="text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <span>Kelola VPS</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {vpsStatusRows.map((row) => {
                        const pct =
                          financeMetrics.vpsTotalCount > 0
                            ? Math.round((row.count / vpsDenom) * 100)
                            : 0;
                        return (
                          <div key={row.key} className="space-y-1">
                            <div className="flex justify-between text-xs">
                              <span className="font-medium text-neutral-700 dark:text-neutral-200">
                                {row.label}
                              </span>
                              <span className="font-mono-num tabular-nums font-semibold">
                                {row.count} <span className="text-neutral-400 font-normal">({pct}%)</span>
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-neutral-100 dark:bg-[#1e222d] overflow-hidden">
                              <div className={`h-full rounded-full ${row.barCls}`} style={{ width: `${pct}%` }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Row 5: Symmetrical 2-Col Recent Financial Transactions (Logs separated to Audit Log tab!) */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                  <div className="fintech-card rounded-xl overflow-hidden flex flex-col">
                    <div className="px-4 sm:px-5 py-3 border-b border-neutral-200/80 dark:border-[#2a2e39] flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#131722] dark:text-white">
                        Transaksi PayQRIS Terbaru
                      </h3>
                      <span className="text-[11px] font-mono-num tabular-nums text-neutral-500 dark:text-neutral-400">
                        {periodRangeLabel}
                      </span>
                    </div>
                    <div className="divide-y divide-neutral-200/70 dark:divide-[#2a2e39] flex-1 text-xs">
                      {(payqrisSummary?.recentSupports || []).length === 0 ? (
                        <div className="px-5 py-10 text-center text-neutral-500 dark:text-neutral-400">
                          Belum ada donasi PayQRIS lunas pada periode ini.
                        </div>
                      ) : (
                        (payqrisSummary?.recentSupports || []).slice(0, 5).map((item) => (
                          <div
                            key={item.orderId || item.referenceId}
                            className="px-4 sm:px-5 py-3 flex items-start justify-between gap-3 hover:bg-neutral-50/70 dark:hover:bg-[#1e222d]/35 transition-colors"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="font-semibold text-[#131722] dark:text-neutral-100 truncate">
                                {item.supporterName || 'Pendukung MasterFX'}
                                {item.supporterUsername && (
                                  <span className="font-mono-num font-medium text-[#ea580c] dark:text-[#fb923c]">
                                    {' '}· @{item.supporterUsername}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums truncate">
                                {item.paymentMethod || 'QRIS'} · {formatShortDateTime(item.updatedAt)}
                              </div>
                              {item.supportMessage && (
                                <div className="text-[11px] text-neutral-600 dark:text-neutral-300 truncate">
                                  “{item.supportMessage}”
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <div className="font-mono-num tabular-nums font-bold text-[#c2410c] dark:text-[#fb923c] whitespace-nowrap">
                                {formatIdr(item.payAmountIdr || item.amountIdr)}
                              </div>
                              {isFullAdmin && (
                                <button
                                  type="button"
                                  onClick={() => openEditSupportModal(item)}
                                  title="Ubah nama, username, dan pesan pendonasi"
                                  aria-label="Ubah data pendonasi"
                                  className="w-7 h-7 rounded-lg flex items-center justify-center text-neutral-500 hover:text-[#ea580c] dark:text-neutral-400 dark:hover:text-[#fb923c] hover:bg-neutral-100 dark:hover:bg-[#1e222d] transition-colors cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  <div className="fintech-card rounded-xl overflow-hidden flex flex-col">
                    <div className="px-4 sm:px-5 py-3 border-b border-neutral-200/80 dark:border-[#2a2e39] flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-[#131722] dark:text-white">
                        Pesanan VPS Terbaru
                      </h3>
                      <button
                        type="button"
                        onClick={() => setSection('vps_shop')}
                        className="text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <span>Lihat semua</span>
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="divide-y divide-neutral-200/70 dark:divide-[#2a2e39] flex-1 text-xs">
                      {vpsOrders.length === 0 ? (
                        <div className="px-5 py-10 text-center text-neutral-500 dark:text-neutral-400">
                          Belum ada pesanan VPS masuk.
                        </div>
                      ) : (
                        vpsOrders.slice(0, 5).map((ord) => {
                          const st = vpsStatusLabel(ord.status);
                          return (
                            <div
                              key={ord.id}
                              className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 hover:bg-neutral-50/70 dark:hover:bg-[#1e222d]/35 transition-colors"
                            >
                              <div className="min-w-0">
                                <div className="font-semibold text-[#131722] dark:text-neutral-100 truncate">
                                  {ord.userName || ord.userEmail}{' '}
                                  <span className="text-neutral-400 font-normal">· {ord.planKey.toUpperCase()}</span>
                                </div>
                                <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400 font-mono-num tabular-nums truncate">
                                  <span className={`font-semibold ${st.cls}`}>{st.label}</span> ·{' '}
                                  {formatShortDateTime(ord.createdAt)}
                                </div>
                              </div>
                              <div className="font-mono-num tabular-nums font-bold text-[#131722] dark:text-white whitespace-nowrap shrink-0">
                                {formatIdr(ord.payAmountIdr)}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>

                {/* Compact footer link to separated Audit Log */}
                <div className="fintech-card rounded-xl px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-neutral-600 dark:text-neutral-300">
                    <Activity className="w-4 h-4 text-[#ea580c] shrink-0" />
                    <span>
                      Log sistem & keamanan dipisahkan ke halaman khusus agar ringkasan tetap bersih.
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('audit')}
                    className="font-semibold text-[#ea580c] dark:text-[#fb923c] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <span>Buka Audit Log</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {/* =========================== USERS =========================== */}
            {section === 'users' && (
              <AdminUsersSection currentUser={user} overview={overview} onNotify={notify} />
            )}

            {/* =========================== MENUS & MAINTENANCE =========================== */}
            {section === 'menus' && settings && (
              <div className="space-y-4">
                {/* Summary KPI Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Total Modul
                    </div>
                    <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums">
                      {menuCounts.total}
                    </div>
                  </div>
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Modul Aktif
                    </div>
                    <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums text-emerald-700 dark:text-emerald-400">
                      {menuCounts.active}
                    </div>
                  </div>
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Modul Nonaktif
                    </div>
                    <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums text-neutral-500 dark:text-neutral-400">
                      {menuCounts.inactive}
                    </div>
                  </div>
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Mode Maintenance
                    </div>
                    <div
                      className={`mt-1.5 text-xl font-black ${
                        settings.maintenance.enabled
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {settings.maintenance.enabled ? 'Aktif' : 'Normal'}
                    </div>
                  </div>
                </div>

                {/* Maintenance Card */}
                <div className="rounded-xl fintech-card p-4 sm:p-5 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-bold">Mode Maintenance Global</h3>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                        Saat aktif, pengguna biasa melihat halaman pemeliharaan sementara admin tetap dapat masuk.
                      </p>
                    </div>
                    <SwitchToggle
                      checked={settings.maintenance.enabled}
                      disabled={!isFullAdmin}
                      ariaLabel="Aktifkan mode maintenance global"
                      onChange={(next) =>
                        setSettings({
                          ...settings,
                          maintenance: { ...settings.maintenance, enabled: next },
                        })
                      }
                    />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                        Judul Maintenance
                      </label>
                      <input
                        type="text"
                        value={settings.maintenance.title}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            maintenance: { ...settings.maintenance, title: e.target.value },
                          })
                        }
                        className={`${inputCls} w-full`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                        Pesan untuk Pengguna
                      </label>
                      <input
                        type="text"
                        value={settings.maintenance.message}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            maintenance: { ...settings.maintenance, message: e.target.value },
                          })
                        }
                        className={`${inputCls} w-full`}
                      />
                    </div>
                  </div>
                </div>

                {/* Search & Filter Toolbar */}
                <div className="fintech-card rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={menuSearch}
                      onChange={(e) => setMenuSearch(e.target.value)}
                      placeholder="Cari menu atau modul..."
                      className={`${inputCls} w-full pl-9`}
                    />
                  </div>
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { key: 'all', label: 'Semua' },
                        { key: 'active', label: 'Aktif' },
                        { key: 'inactive', label: 'Nonaktif' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setMenuFilter(f.key)}
                        className={`h-8 px-3 rounded-lg text-[11px] font-semibold border cursor-pointer whitespace-nowrap transition-colors ${
                          menuFilter === f.key
                            ? 'bg-[#ea580c] border-[#ea580c] text-white'
                            : 'border-neutral-200 dark:border-[#2a2e39] text-neutral-600 dark:text-neutral-400 hover:text-[#131722] dark:hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Symmetrical 2-Col Module Toggle Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-stretch">
                  {filteredMenuMeta.length === 0 ? (
                    <div className="md:col-span-2 fintech-card rounded-xl p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                      Tidak ada modul yang sesuai dengan filter.
                    </div>
                  ) : (
                    filteredMenuMeta.map((item) => {
                      const enabled = settings.menus[item.key];
                      return (
                        <div
                          key={item.key}
                          className="fintech-card rounded-xl p-4 flex items-center justify-between gap-4"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-[#131722] dark:text-white truncate">
                              {item.label}
                            </div>
                            <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 leading-snug">
                              {item.desc}
                            </div>
                          </div>
                          <SwitchToggle
                            checked={enabled}
                            disabled={!isFullAdmin}
                            ariaLabel={`Toggle ${item.label}`}
                            onChange={(next) =>
                              setSettings({
                                ...settings,
                                menus: { ...settings.menus, [item.key]: next },
                              })
                            }
                          />
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* =========================== ANNOUNCEMENTS =========================== */}
            {section === 'announcements' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Total Pengumuman
                    </div>
                    <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums">
                      {announcementStats.total}
                    </div>
                  </div>
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Aktif Ditampilkan
                    </div>
                    <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums text-emerald-700 dark:text-emerald-400">
                      {announcementStats.active}
                    </div>
                  </div>
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Nonaktif / Arsip
                    </div>
                    <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums text-neutral-500 dark:text-neutral-400">
                      {announcementStats.inactive}
                    </div>
                  </div>
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Prioritas Kritis
                    </div>
                    <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums text-red-700 dark:text-red-400">
                      {announcementStats.critical}
                    </div>
                  </div>
                </div>

                {isFullAdmin && (
                  <form
                    onSubmit={handleCreateAnnouncement}
                    className="rounded-xl fintech-card p-4 sm:p-5 space-y-3"
                  >
                    <div>
                      <h3 className="text-sm font-bold">Terbitkan Pengumuman Global</h3>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                        Banner pengumuman tampil sesuai prioritas dan target peran pengguna.
                      </p>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <input
                        type="text"
                        required
                        value={annTitle}
                        onChange={(e) => setAnnTitle(e.target.value)}
                        placeholder="Judul pengumuman"
                        className={`${inputCls} w-full`}
                      />
                      <ProfessionalSelect
                        value={annLevel}
                        onChange={(v) => setAnnLevel(v as AnnouncementLevel)}
                        options={[
                          { value: 'info', label: 'Level: Info' },
                          { value: 'warning', label: 'Level: Peringatan' },
                          { value: 'critical', label: 'Level: Penting / Kritis' },
                          { value: 'promo', label: 'Level: Promo' },
                        ]}
                      />
                      <ProfessionalSelect
                        value={annRole}
                        onChange={(v) => setAnnRole(v as 'all' | UserRole)}
                        options={[
                          { value: 'all', label: 'Target: Semua Pengguna' },
                          ...USER_ROLES.map((r) => ({ value: r, label: `Target: ${r}` })),
                        ]}
                      />
                    </div>
                    <textarea
                      required
                      rows={2}
                      value={annBody}
                      onChange={(e) => setAnnBody(e.target.value)}
                      placeholder="Isi pesan pengumuman yang akan tampil di banner atas aplikasi..."
                      className="w-full px-3 py-2 rounded-lg text-xs bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] focus:border-[#ea580c] outline-none resize-none"
                    />
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        className="h-9 px-4 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Terbitkan Pengumuman
                      </button>
                    </div>
                  </form>
                )}

                <div className="rounded-xl fintech-card divide-y divide-neutral-200/80 dark:divide-[#2a2e39] overflow-hidden">
                  {announcements.length === 0 ? (
                    <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                      Belum ada pengumuman yang dibuat.
                    </div>
                  ) : (
                    announcements.map((a) => {
                      const meta = announcementLevelMeta(a.level);
                      return (
                        <div
                          key={a.id}
                          className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0 max-w-2xl">
                            <div className="flex items-center gap-2">
                              <span className={`w-2 h-2 rounded-full shrink-0 ${meta.dotCls}`} />
                              <span className="text-xs font-bold text-[#131722] dark:text-white">
                                {a.title}
                              </span>
                            </div>
                            <div className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed">
                              {a.body}
                            </div>
                            <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                              {meta.label} · Target: {a.targetRole} ·{' '}
                              <span
                                className={
                                  a.isActive
                                    ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                                    : 'text-neutral-400'
                                }
                              >
                                {a.isActive ? 'Aktif' : 'Nonaktif'}
                              </span>
                            </div>
                          </div>
                          {isFullAdmin && (
                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleToggleAnnouncement(a)}
                                className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c] text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap"
                              >
                                {a.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteAnnouncement(a.id)}
                                aria-label="Hapus pengumuman"
                                className="h-8 w-8 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 inline-flex items-center justify-center cursor-pointer transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}

            {/* =========================== SECURITY & ACTIVE SESSIONS =========================== */}
            {section === 'security' && settings && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Sesi Login Aktif
                    </div>
                    <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums">
                      {sessions.length}
                    </div>
                  </div>
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Durasi Sesi
                    </div>
                    <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums">
                      {settings.authPolicy.sessionTtlHours} jam
                    </div>
                  </div>
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Maks. Percobaan
                    </div>
                    <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums">
                      {settings.authPolicy.maxLoginAttempts}x
                    </div>
                  </div>
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Registrasi Publik
                    </div>
                    <div
                      className={`mt-1.5 text-xl font-black ${
                        settings.authPolicy.allowRegistration
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {settings.authPolicy.allowRegistration ? 'Terbuka' : 'Ditutup'}
                    </div>
                  </div>
                </div>

                <div className="rounded-xl fintech-card p-4 sm:p-5 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-bold">Kebijakan Registrasi & Autentikasi</h3>
                      <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                        Atur batas keamanan login dan masa aktif sesi perangkat pengguna.
                      </p>
                    </div>
                    <SwitchToggle
                      checked={settings.authPolicy.allowRegistration}
                      disabled={!isFullAdmin}
                      ariaLabel="Izinkan pendaftaran publik"
                      onChange={(next) =>
                        setSettings({
                          ...settings,
                          authPolicy: { ...settings.authPolicy, allowRegistration: next },
                        })
                      }
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div>
                      <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                        Durasi Sesi (Jam)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={720}
                        value={settings.authPolicy.sessionTtlHours}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            authPolicy: { ...settings.authPolicy, sessionTtlHours: Number(e.target.value) || 24 },
                          })
                        }
                        className={`${inputCls} w-full font-mono-num tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                        Maks. Percobaan Login
                      </label>
                      <input
                        type="number"
                        min={3}
                        max={30}
                        value={settings.authPolicy.maxLoginAttempts}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            authPolicy: { ...settings.authPolicy, maxLoginAttempts: Number(e.target.value) || 8 },
                          })
                        }
                        className={`${inputCls} w-full font-mono-num tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 mb-1">
                        Durasi Kunci (Menit)
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={120}
                        value={settings.authPolicy.lockoutMinutes}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            authPolicy: { ...settings.authPolicy, lockoutMinutes: Number(e.target.value) || 15 },
                          })
                        }
                        className={`${inputCls} w-full font-mono-num tabular-nums`}
                      />
                    </div>
                  </div>
                </div>

                <div className="rounded-xl fintech-card overflow-hidden">
                  <div className="px-4 py-3 border-b border-neutral-200/80 dark:border-[#2a2e39] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <h3 className="text-sm font-bold">Sesi Login Aktif</h3>
                    <div className="relative w-full sm:w-64">
                      <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={sessionSearch}
                        onChange={(e) => setSessionSearch(e.target.value)}
                        placeholder="Cari username, email, IP..."
                        className={`${inputCls} w-full pl-9 h-8`}
                      />
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs min-w-[680px]">
                      <thead className="bg-neutral-50 dark:bg-[#1e222d]/60 border-b border-neutral-200/80 dark:border-[#2a2e39] text-[10.5px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                        <tr>
                          <th className="py-2.5 px-4 font-semibold">User</th>
                          <th className="py-2.5 px-3 font-semibold">Token Prefix</th>
                          <th className="py-2.5 px-3 font-semibold">IP Address</th>
                          <th className="py-2.5 px-3 font-semibold">Kedaluwarsa</th>
                          <th className="py-2.5 px-4 font-semibold text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200/70 dark:divide-[#2a2e39]">
                        {filteredSessions.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-10 text-center text-neutral-500 dark:text-neutral-400">
                              Tidak ada sesi aktif yang cocok.
                            </td>
                          </tr>
                        ) : (
                          filteredSessions.map((s) => (
                            <tr
                              key={s.tokenPrefix}
                              className="h-10 hover:bg-neutral-50/70 dark:hover:bg-[#1e222d]/35 transition-colors"
                            >
                              <td className="px-4">
                                <span className="font-semibold">@{s.username}</span>{' '}
                                <span className="text-neutral-400">· {s.role}</span>
                              </td>
                              <td className="px-3 font-mono-num">{s.tokenPrefix}...</td>
                              <td className="px-3 font-mono-num">{s.ipAddress || '—'}</td>
                              <td className="px-3 font-mono-num tabular-nums text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                                {formatShortDateTime(s.expiresAt)}
                              </td>
                              <td className="px-4 text-right">
                                {isFullAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => void handleRevokeSession(s.tokenPrefix)}
                                    className="h-7 px-2.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 font-semibold cursor-pointer transition-colors"
                                  >
                                    Putus
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* =========================== AUDIT LOGS =========================== */}
            {section === 'audit' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 items-stretch">
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Total Log
                    </div>
                    <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums">
                      {auditStats.total}
                    </div>
                  </div>
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      Autentikasi
                    </div>
                    <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums text-sky-700 dark:text-sky-400">
                      {auditStats.auth}
                    </div>
                  </div>
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      VPS & QRIS
                    </div>
                    <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums text-[#c2410c] dark:text-[#fb923c]">
                      {auditStats.vps}
                    </div>
                  </div>
                  <div className="fintech-card rounded-xl p-4">
                    <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                      User & Pengaturan
                    </div>
                    <div className="mt-1.5 text-xl font-black font-mono-num tabular-nums text-emerald-700 dark:text-emerald-400">
                      {auditStats.user + auditStats.settings}
                    </div>
                  </div>
                </div>

                <div className="fintech-card rounded-xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={auditSearch}
                      onChange={(e) => setAuditSearch(e.target.value)}
                      placeholder="Filter email, aksi, atau ID target..."
                      className={`${inputCls} w-full pl-9`}
                    />
                  </div>
                  <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {(
                      [
                        { key: 'all', label: 'Semua' },
                        { key: 'auth', label: 'Auth' },
                        { key: 'vps', label: 'VPS & QRIS' },
                        { key: 'user', label: 'User' },
                        { key: 'settings', label: 'Pengaturan' },
                      ] as const
                    ).map((c) => (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() => setAuditCategory(c.key)}
                        className={`h-8 px-3 rounded-lg text-[11px] font-semibold border cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                          auditCategory === c.key
                            ? 'bg-[#ea580c] border-[#ea580c] text-white'
                            : 'border-neutral-200 dark:border-[#2a2e39] text-neutral-600 dark:text-neutral-400 hover:text-[#131722] dark:hover:text-white'
                        }`}
                      >
                        {c.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={filteredAuditLogs.length === 0}
                      onClick={handleExportAuditCsv}
                      className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 transition-colors"
                    >
                      <Download className="w-3.5 h-3.5" />
                      CSV
                    </button>
                  </div>
                </div>

                <div className="rounded-xl fintech-card overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs min-w-[760px]">
                      <thead className="bg-neutral-50 dark:bg-[#1e222d]/60 border-b border-neutral-200/80 dark:border-[#2a2e39] text-[10.5px] uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                        <tr>
                          <th className="py-2.5 px-4 font-semibold">Waktu</th>
                          <th className="py-2.5 px-3 font-semibold">Kategori</th>
                          <th className="py-2.5 px-3 font-semibold">Aksi</th>
                          <th className="py-2.5 px-3 font-semibold">Pelaku</th>
                          <th className="py-2.5 px-3 font-semibold">Target</th>
                          <th className="py-2.5 px-4 font-semibold text-right">IP</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-200/70 dark:divide-[#2a2e39]">
                        {filteredAuditLogs.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-10 text-center text-neutral-500 dark:text-neutral-400">
                              Belum ada catatan audit log yang sesuai.
                            </td>
                          </tr>
                        ) : (
                          filteredAuditLogs.map((l) => {
                            const cat = auditCategoryMeta(classifyAuditAction(l.action));
                            return (
                              <tr
                                key={l.id}
                                className="h-10 hover:bg-neutral-50/70 dark:hover:bg-[#1e222d]/35 transition-colors"
                              >
                                <td className="px-4 font-mono-num tabular-nums whitespace-nowrap text-neutral-500 dark:text-neutral-400">
                                  {formatShortDateTime(l.createdAt)}
                                </td>
                                <td className={`px-3 font-semibold whitespace-nowrap ${cat.cls}`}>
                                  {cat.label}
                                </td>
                                <td className="px-3 font-mono-num font-semibold text-[#131722] dark:text-neutral-100">
                                  {l.action}
                                </td>
                                <td className="px-3 truncate max-w-[200px]">
                                  {l.actorEmail || 'system'}
                                </td>
                                <td className="px-3 font-mono-num text-neutral-500 dark:text-neutral-400 truncate max-w-[180px]">
                                  {l.targetType ? `${l.targetType}:${l.targetId || ''}` : '—'}
                                </td>
                                <td className="px-4 text-right font-mono-num text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                                  {l.ipAddress || '—'}
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* =========================== VPS SHOP & QRIS =========================== */}
            {section === 'vps_shop' && <AdminVpsShopSection onNotify={notify} />}

            {/* =========================== DATABASE VPSMURAH =========================== */}
            {section === 'database' && <AdminDatabaseSection onNotify={notify} />}
          </div>
        </main>
      </div>

      {/* Edit PayQRIS Donor Attribution Modal */}
      {editingSupport && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-edit-support-title"
          onClick={() => {
            if (!savingSupport) setEditingSupport(null);
          }}
        >
          <form
            onSubmit={handleSaveSupportEdit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-[#181b24] border border-neutral-200 dark:border-[#2a2e39] shadow-xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3
                  id="modal-edit-support-title"
                  className="text-sm font-bold text-[#131722] dark:text-white"
                >
                  Edit Data Pendonasi
                </h3>
                <p className="text-[11px] font-mono-num text-neutral-500 dark:text-neutral-400 mt-0.5 truncate">
                  {formatIdr(editingSupport.payAmountIdr || editingSupport.amountIdr)} ·{' '}
                  {formatShortDateTime(editingSupport.updatedAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingSupport(null)}
                disabled={savingSupport}
                aria-label="Tutup"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-neutral-500 hover:bg-neutral-100 dark:hover:bg-[#2a2e39] cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1">
                  Nama Pendonasi
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={editSupporterName}
                  onChange={(e) => setEditSupporterName(e.target.value)}
                  placeholder="Contoh: Fikri Maulana"
                  className="w-full h-10 px-3 rounded-xl text-sm bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-neutral-100 outline-none focus:border-[#ea580c] dark:focus:border-[#fb923c]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1">
                  Username Akun (Opsional)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-mono-num text-neutral-400">
                    @
                  </span>
                  <input
                    type="text"
                    maxLength={40}
                    value={editSupporterUsername}
                    onChange={(e) => setEditSupporterUsername(e.target.value.replace(/^@+/, ''))}
                    placeholder="username"
                    className="w-full h-10 pl-7 pr-3 rounded-xl text-sm font-mono-num bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-neutral-100 outline-none focus:border-[#ea580c] dark:focus:border-[#fb923c]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1">
                  Pesan Dukungan (Opsional)
                </label>
                <textarea
                  rows={3}
                  maxLength={250}
                  value={editSupportMessage}
                  onChange={(e) => setEditSupportMessage(e.target.value)}
                  placeholder="Tulis pesan dukungan yang dikirim pendonasi"
                  className="w-full px-3 py-2.5 rounded-xl text-sm bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-neutral-100 outline-none focus:border-[#ea580c] dark:focus:border-[#fb923c] resize-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingSupport(null)}
                disabled={savingSupport}
                className="h-9 px-3.5 rounded-xl text-xs font-semibold text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-[#2a2e39] hover:bg-neutral-50 dark:hover:bg-[#1e222d] cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingSupport}
                className="h-9 px-4 rounded-xl text-xs font-bold text-white bg-[#ea580c] hover:bg-[#c2410c] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                {savingSupport ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
