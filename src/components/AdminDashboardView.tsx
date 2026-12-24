import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  Database,
  LayoutDashboard,
  Megaphone,
  Menu,
  Plus,
  RefreshCw,
  Save,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Sliders,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { adminApi } from '../services/authService';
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

interface AdminDashboardViewProps {
  onBack: () => void;
}

const NAV_ITEMS: Array<{
  key: AdminSectionKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'overview', label: 'Ringkasan', icon: LayoutDashboard },
  { key: 'users', label: 'Kelola User', icon: Users },
  { key: 'vps_shop', label: 'Beli VPS & QRIS', icon: ShoppingBag },
  { key: 'menus', label: 'Menu & Fitur', icon: Sliders },
  { key: 'announcements', label: 'Pengumuman', icon: Megaphone },
  { key: 'security', label: 'Sesi & Keamanan', icon: Shield },
  { key: 'audit', label: 'Audit Log', icon: Activity },
  { key: 'database', label: 'Database MySQL', icon: Database },
];

const MENU_CONTROL_META: Array<{ key: keyof AppMenuToggleConfig; label: string; desc: string }> = [
  { key: 'chart', label: 'Chart Trading Interaktif', desc: 'Tampilan grafik candlestick utama & indikator SMC.' },
  { key: 'signals', label: 'Robot & Auto Signal', desc: 'Pemindai sinyal otomatis BUY/SELL multi-timeframe.' },
  { key: 'news', label: 'Berita Pasar', desc: 'Feed berita finansial global & terjemahan.' },
  { key: 'calendar', label: 'Kalender Ekonomi', desc: 'Jadwal rilis berita ekonomi berdampak tinggi.' },
  { key: 'tv', label: 'Live TV Finansial', desc: 'Streaming Bloomberg, CNBC, dan channel pasar.' },
  { key: 'journal', label: 'Jurnal Trading', desc: 'Pencatatan dan evaluasi performa MT4/MT5.' },
  { key: 'messages', label: 'Community Chat', desc: 'Ruang diskusi dan sinyal antar trader.' },
  { key: 'account', label: 'Akun Trading & Simulasi', desc: 'Panel order MetaTrader dan backtest simulasi.' },
  { key: 'donation', label: 'Halaman Donasi', desc: 'Tombol dan halaman dukungan komunitas.' },
  { key: 'aiAssistant', label: 'AI Market Assistant', desc: 'Asisten analisis market berbasis AI.' },
  { key: 'backtest', label: 'Mode Replay & Backtest', desc: 'Simulasi bar replay historis pada chart.' },
  { key: 'metatrader', label: 'Koneksi MetaTrader', desc: 'Integrasi akun broker MT4 & MT5.' },
  { key: 'vpsAutotrade', label: 'Cloud VPS Auto-Trade', desc: 'Mesin otomatis 24/7 di server cloud.' },
  { key: 'pwaInstall', label: 'Tombol Pasang APK/PWA', desc: 'Ajakan instalasi aplikasi di header.' },
];

function formatUptime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return `${h}j ${m}m`;
  return `${m}m ${sec % 60}d`;
}

export const AdminDashboardView: React.FC<AdminDashboardViewProps> = ({ onBack }) => {
  const { user, logout, refreshAppConfig } = useAuth();
  const [section, setSection] = useState<AdminSectionKey>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);
  const notify = useCallback((msg: string, tone: 'success' | 'error' = 'success') => {
    setToast({ msg, tone });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 3800);
  }, []);

  const [overview, setOverview] = useState<AdminOverviewStats | null>(null);
  const [settings, setSettings] = useState<AppPlatformSettings | null>(null);
  const [announcements, setAnnouncements] = useState<AppAnnouncement[]>([]);
  const [sessions, setSessions] = useState<AdminSessionRow[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditSearch, setAuditSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // New announcement form
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annLevel, setAnnLevel] = useState<AnnouncementLevel>('info');
  const [annRole, setAnnRole] = useState<'all' | UserRole>('all');

  const isAllowed = Boolean(user && isAdminRole(user.role));
  const isFullAdmin = Boolean(user && isFullAdminRole(user.role));

  const loadSectionData = useCallback(async () => {
    if (!isAllowed) return;
    setLoading(true);
    try {
      if (section === 'overview') {
        const data = await adminApi.getOverview();
        setOverview(data);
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
        const res = await adminApi.listAuditLogs({ search: auditSearch.trim(), limit: 120 });
        setAuditLogs(res.logs);
      }
    } catch (err: any) {
      notify(err?.message || 'Gagal memuat data panel admin.', 'error');
    } finally {
      setLoading(false);
    }
  }, [isAllowed, section, auditSearch, notify]);

  useEffect(() => {
    void loadSectionData();
  }, [loadSectionData]);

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
        <div className="w-full max-w-md rounded-3xl fintech-card p-8 text-center space-y-4">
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
    'h-9 px-3.5 rounded-xl text-xs bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] focus:border-[#ea580c] transition-colors outline-none';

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
      <nav className="flex-1 overflow-y-auto p-3 space-y-1">
        {NAV_ITEMS.map((item) => {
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
              className={`w-full h-10 px-3.5 rounded-full flex items-center gap-2.5 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'fintech-pill-primary'
                  : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-[#1e222d] hover:text-neutral-900 dark:hover:text-neutral-100'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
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
          className="w-full h-9 px-3 rounded-full fintech-pill-inactive text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Kembali ke Terminal
        </button>
      </div>
    </div>
  );

  return (
    <div className="w-full h-full flex bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] overflow-hidden select-text font-['Plus_Jakarta_Sans',sans-serif] relative">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex w-[252px] shrink-0 flex-col border-r border-neutral-200/80 dark:border-[#2a2e39] bg-white/95 dark:bg-[#131722]">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-[10060] lg:hidden flex">
          <div
            onClick={() => setMobileNavOpen(false)}
            className="fixed inset-0 bg-[#131722]/60"
          />
          <aside className="relative z-10 w-[268px] max-w-[85vw] h-full fintech-sheet border-r border-neutral-200 dark:border-[#2a2e39]">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
        {/* Floating Split-Capsule Header matching MasterFX signature design */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none max-w-6xl mx-auto w-full flex items-center justify-between gap-2">
            {/* Left Floating Capsule: Back/Menu + Section Title */}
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
                onClick={() => void loadSectionData()}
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
        <main className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 pt-[calc(68px+max(10px,env(safe-area-inset-top,10px)))] pb-28">
          <div className="max-w-6xl mx-auto space-y-4 sm:space-y-5">
            {/* Mobile Horizontal Floating Section Switcher Pills */}
            <div className="lg:hidden -mx-3 px-3 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = section === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setSection(item.key)}
                    className={`h-9 px-3.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer transition-colors ${
                      active ? 'fintech-pill-primary' : 'fintech-pill-inactive'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>

            {toast && (
              <div
                className={`px-4 py-2.5 rounded-2xl border text-xs font-medium flex items-center justify-between gap-3 ${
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

            {/* OVERVIEW */}
            {section === 'overview' && (
              <div className="space-y-4 sm:space-y-5">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                  {[
                    { label: 'Total User', value: overview?.totalUsers ?? 0, sub: `+${overview?.newUsers7d ?? 0} dalam 7 hari` },
                    { label: 'User Aktif', value: overview?.activeUsers ?? 0, sub: `${overview?.suspendedUsers ?? 0} tangguh · ${overview?.bannedUsers ?? 0} blokir` },
                    { label: 'Sesi Aktif', value: overview?.activeSessions ?? 0, sub: `${overview?.activeAnnouncements ?? 0} pengumuman aktif` },
                    { label: 'Database', value: overview?.database.connected ? 'MySQL 8.0' : 'Fallback', sub: `${formatUptime(overview?.serverUptimeSec ?? 0)} · ${overview?.memoryRssMb ?? 0} MB` },
                  ].map((kpi) => (
                    <div
                      key={kpi.label}
                      className="rounded-2xl fintech-card p-3.5 sm:p-4 min-w-0"
                    >
                      <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                        {kpi.label}
                      </div>
                      <div className="text-lg sm:text-2xl font-black tracking-tight mt-1 font-mono-num tabular-nums whitespace-nowrap">
                        {kpi.value}
                      </div>
                      <div className="text-[10px] sm:text-[11px] text-neutral-500 dark:text-neutral-400 mt-1 truncate">
                        {kpi.sub}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="rounded-2xl fintech-card p-5 space-y-3">
                    <h3 className="text-sm font-bold">Distribusi Role User</h3>
                    {USER_ROLES.map((role) => {
                      const count = overview?.roleBreakdown[role] ?? 0;
                      const pct = overview && overview.totalUsers > 0 ? Math.round((count / overview.totalUsers) * 100) : 0;
                      return (
                        <div key={role} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="capitalize">{role.replace('_', ' ')}</span>
                            <span className="font-mono-num tabular-nums font-semibold">{count} ({pct}%)</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-neutral-100 dark:bg-[#1e222d] overflow-hidden">
                            <div className="h-full bg-[#ea580c] rounded-full" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="rounded-2xl fintech-card overflow-hidden flex flex-col">
                    <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-[#2a2e39] flex items-center justify-between">
                      <h3 className="text-sm font-bold">Aktivitas Terbaru</h3>
                      <button
                        type="button"
                        onClick={() => setSection('audit')}
                        className="text-xs font-semibold text-[#ea580c] dark:text-[#fb923c] hover:underline cursor-pointer whitespace-nowrap"
                      >
                        Lihat semua
                      </button>
                    </div>
                    <div className="divide-y divide-neutral-200 dark:divide-[#2a2e39] text-xs flex-1">
                      {(overview?.recentLogs || []).length === 0 ? (
                        <div className="p-6 text-center text-neutral-500 dark:text-neutral-400">
                          Belum ada aktivitas tercatat.
                        </div>
                      ) : (
                        (overview?.recentLogs || []).slice(0, 6).map((log) => (
                          <div key={log.id} className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0 truncate">
                              <span className="font-mono font-semibold">{log.action}</span>
                              <span className="text-neutral-500 dark:text-neutral-400">
                                {' '}· {log.actorEmail || 'system'}
                              </span>
                            </div>
                            <span className="font-mono-num tabular-nums text-[11px] text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                              {new Date(log.createdAt).toLocaleString('id-ID')}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* USERS */}
            {section === 'users' && (
              <AdminUsersSection currentUser={user} onNotify={notify} />
            )}

            {/* MENUS & MAINTENANCE */}
            {section === 'menus' && settings && (
              <div className="space-y-6">
                <div className="rounded-2xl fintech-card p-5 space-y-4">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <h3 className="text-sm font-bold">Mode Maintenance Global</h3>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                        Saat aktif, pengguna biasa melihat halaman pemeliharaan sementara admin tetap dapat masuk.
                      </p>
                    </div>
                    <label className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={settings.maintenance.enabled}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            maintenance: { ...settings.maintenance, enabled: e.target.checked },
                          })
                        }
                        className="w-4 h-4 accent-[#ea580c]"
                      />
                      {settings.maintenance.enabled ? 'Aktif' : 'Nonaktif'}
                    </label>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium mb-1">Judul Maintenance</label>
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
                      <label className="block text-xs font-medium mb-1">Pesan untuk Pengguna</label>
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

                <div className="rounded-2xl fintech-card overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-neutral-200 dark:border-[#2a2e39]">
                    <h3 className="text-sm font-bold">Kendali Seluruh Menu & Modul Aplikasi</h3>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                      Perubahan langsung menyembunyikan atau menampilkan menu pada navigasi utama seluruh pengguna setelah disimpan.
                    </p>
                  </div>
                  <div className="divide-y divide-neutral-200 dark:divide-[#2a2e39]">
                    {MENU_CONTROL_META.map((item) => {
                      const enabled = settings.menus[item.key];
                      return (
                        <div key={item.key} className="px-5 py-3 flex items-center justify-between gap-4">
                          <div>
                            <div className="text-xs font-semibold">{item.label}</div>
                            <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                              {item.desc}
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={!isFullAdmin}
                            onClick={() =>
                              setSettings({
                                ...settings,
                                menus: { ...settings.menus, [item.key]: !enabled },
                              })
                            }
                            className={`h-8 px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                              enabled
                                ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                                : 'border-neutral-200 dark:border-[#2a2e39] bg-neutral-100 dark:bg-[#1e222d] text-neutral-500'
                            }`}
                          >
                            {enabled ? 'Aktif' : 'Nonaktif'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* ANNOUNCEMENTS */}
            {section === 'announcements' && (
              <div className="space-y-6">
                {isFullAdmin && (
                  <form
                    onSubmit={handleCreateAnnouncement}
                    className="rounded-2xl fintech-card p-5 space-y-3"
                  >
                    <h3 className="text-sm font-bold">Terbitkan Pengumuman Global</h3>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      <input
                        type="text"
                        required
                        value={annTitle}
                        onChange={(e) => setAnnTitle(e.target.value)}
                        placeholder="Judul pengumuman"
                        className={`${inputCls} md:col-span-1`}
                      />
                      <select
                        value={annLevel}
                        onChange={(e) => setAnnLevel(e.target.value as AnnouncementLevel)}
                        className={inputCls}
                      >
                        <option value="info">Info</option>
                        <option value="warning">Peringatan</option>
                        <option value="critical">Penting / Kritis</option>
                        <option value="promo">Promo</option>
                      </select>
                      <select
                        value={annRole}
                        onChange={(e) => setAnnRole(e.target.value as 'all' | UserRole)}
                        className={inputCls}
                      >
                        <option value="all">Semua Pengguna</option>
                        {USER_ROLES.map((r) => (
                          <option key={r} value={r}>
                            Role: {r}
                          </option>
                        ))}
                      </select>
                    </div>
                    <textarea
                      required
                      rows={2}
                      value={annBody}
                      onChange={(e) => setAnnBody(e.target.value)}
                      placeholder="Isi pesan pengumuman yang akan tampil di banner atas aplikasi..."
                      className="w-full px-3 py-2 rounded-lg text-xs bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] focus:border-[#ea580c] resize-none"
                    />
                    <button
                      type="submit"
                      className="h-9 px-4 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Terbitkan Pengumuman
                    </button>
                  </form>
                )}

                <div className="rounded-2xl fintech-card divide-y divide-neutral-200 dark:divide-[#2a2e39]">
                  {announcements.length === 0 ? (
                    <div className="p-8 text-center text-xs text-neutral-500 dark:text-neutral-400">
                      Belum ada pengumuman yang dibuat.
                    </div>
                  ) : (
                    announcements.map((a) => (
                      <div key={a.id} className="p-4 flex flex-wrap items-start justify-between gap-4">
                        <div className="space-y-1 max-w-2xl">
                          <div className="text-xs font-bold">{a.title}</div>
                          <div className="text-xs text-neutral-600 dark:text-neutral-400">{a.body}</div>
                          <div className="text-[11px] text-neutral-400 capitalize">
                            {a.level} · Target: {a.targetRole} · {a.isActive ? 'Aktif' : 'Nonaktif'}
                          </div>
                        </div>
                        {isFullAdmin && (
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => void handleToggleAnnouncement(a)}
                              className="h-8 px-3 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-xs font-medium cursor-pointer"
                            >
                              {a.isActive ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteAnnouncement(a.id)}
                              className="h-8 px-2.5 rounded-lg border border-neutral-200 dark:border-[#2a2e39] text-red-600 dark:text-red-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* SECURITY & ACTIVE SESSIONS */}
            {section === 'security' && settings && (
              <div className="space-y-6">
                <div className="rounded-2xl fintech-card p-5 space-y-4">
                  <h3 className="text-sm font-bold">Kebijakan Registrasi & Autentikasi</h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={settings.authPolicy.allowRegistration}
                        onChange={(e) =>
                          setSettings({
                            ...settings,
                            authPolicy: { ...settings.authPolicy, allowRegistration: e.target.checked },
                          })
                        }
                        className="w-4 h-4 accent-[#ea580c]"
                      />
                      Izinkan Pendaftaran Publik
                    </label>
                    <div>
                      <label className="block text-[11px] text-neutral-500 mb-1">Durasi Sesi (Jam)</label>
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
                        className={`${inputCls} w-full font-mono tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-neutral-500 mb-1">Maks. Percobaan Login</label>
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
                        className={`${inputCls} w-full font-mono tabular-nums`}
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-neutral-500 mb-1">Durasi Kunci (Menit)</label>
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
                        className={`${inputCls} w-full font-mono tabular-nums`}
                      />
                    </div>
                  </div>
                </div>

                <div className="rounded-2xl fintech-card overflow-x-auto">
                  <div className="px-5 py-3 border-b border-neutral-200 dark:border-[#2a2e39]">
                    <h3 className="text-sm font-bold">Sesi Login Aktif</h3>
                  </div>
                  <table className="w-full text-left border-collapse text-xs min-w-[680px]">
                    <thead className="bg-neutral-50/80 dark:bg-[#1e222d]/60 border-b border-neutral-200 dark:border-[#2a2e39] text-neutral-500">
                      <tr>
                        <th className="py-2 px-4">User</th>
                        <th className="py-2 px-3">Token Prefix</th>
                        <th className="py-2 px-3">IP Address</th>
                        <th className="py-2 px-3">Kedaluwarsa</th>
                        <th className="py-2 px-4 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-[#2a2e39]">
                      {sessions.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-neutral-500">
                            Tidak ada sesi aktif.
                          </td>
                        </tr>
                      ) : (
                        sessions.map((s) => (
                          <tr key={s.tokenPrefix} className="h-10">
                            <td className="px-4">
                              @{s.username} <span className="text-neutral-400">· {s.role}</span>
                            </td>
                            <td className="px-3 font-mono">{s.tokenPrefix}...</td>
                            <td className="px-3 font-mono">{s.ipAddress || '—'}</td>
                            <td className="px-3 font-mono tabular-nums text-neutral-500">
                              {new Date(s.expiresAt).toLocaleString('id-ID')}
                            </td>
                            <td className="px-4 text-right">
                              {isFullAdmin && (
                                <button
                                  type="button"
                                  onClick={() => void handleRevokeSession(s.tokenPrefix)}
                                  className="h-7 px-2.5 rounded-md border border-neutral-200 dark:border-[#2a2e39] text-red-600 dark:text-red-400 cursor-pointer"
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
            )}

            {/* AUDIT LOGS */}
            {section === 'audit' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={auditSearch}
                    onChange={(e) => setAuditSearch(e.target.value)}
                    placeholder="Filter email, aksi, atau ID target..."
                    className={`${inputCls} w-full max-w-sm`}
                  />
                </div>
                <div className="rounded-2xl fintech-card overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs min-w-[700px]">
                    <thead className="bg-neutral-50/80 dark:bg-[#1e222d]/60 border-b border-neutral-200 dark:border-[#2a2e39] text-neutral-500">
                      <tr>
                        <th className="py-2 px-4">Waktu</th>
                        <th className="py-2 px-3">Aksi</th>
                        <th className="py-2 px-3">Pelaku</th>
                        <th className="py-2 px-3">Target</th>
                        <th className="py-2 px-4">IP</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-200 dark:divide-[#2a2e39]">
                      {auditLogs.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-10 text-center text-neutral-500">
                            Belum ada catatan audit log.
                          </td>
                        </tr>
                      ) : (
                        auditLogs.map((l) => (
                          <tr key={l.id} className="h-10">
                            <td className="px-4 font-mono tabular-nums whitespace-nowrap text-neutral-500">
                              {new Date(l.createdAt).toLocaleString('id-ID')}
                            </td>
                            <td className="px-3 font-mono font-semibold">{l.action}</td>
                            <td className="px-3">{l.actorEmail || 'system'}</td>
                            <td className="px-3 font-mono text-neutral-500">
                              {l.targetType ? `${l.targetType}:${l.targetId || ''}` : '—'}
                            </td>
                            <td className="px-4 font-mono text-neutral-500">{l.ipAddress || '—'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* VPS SHOP & QRIS */}
            {section === 'vps_shop' && <AdminVpsShopSection onNotify={notify} />}

            {/* DATABASE MANTAHOST */}
            {section === 'database' && <AdminDatabaseSection onNotify={notify} />}
          </div>
        </main>
      </div>
    </div>
  );
};
