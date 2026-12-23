import React, { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Globe,
  Home,
  KeyRound,
  Loader2,
  LogOut,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  Server,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { authApi } from '../services/authService';
import {
  getCurrentBridgeServerId,
  getPreloadingIframeServer,
  MASTERFX_SERVERS,
  MasterFxServerItem,
  requestSwitchServer,
  subscribeActiveIframeServer,
  subscribePreloadingIframeServer,
} from '../services/serverBridgeService';
import {
  fetchServerStatuses,
  SERVER_STATUS_UPDATED_EVENT,
  type ServerStatusItem,
  type ServerStatusResponse,
} from '../services/cloudflareAnalyticsService';
import { isAdminRole } from '../types/auth';
import type { ChartSettings, NavigationTab } from '../types';

export interface UserPreferences {
  language: 'id' | 'en';
  timezone: string;
  priceFormat: 'standard' | 'compact' | 'pipettes';
  orderConfirmation: boolean;
  soundAlerts: boolean;
  pushSignals: boolean;
  uiDensity: 'comfortable' | 'compact';
}

const PREFS_STORAGE_KEY = 'masterfx_user_preferences';

const DEFAULT_PREFS: UserPreferences = {
  language: 'id',
  timezone: 'Asia/Jakarta',
  priceFormat: 'standard',
  orderConfirmation: true,
  soundAlerts: true,
  pushSignals: true,
  uiDensity: 'comfortable',
};

function loadUserPreferences(): UserPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_PREFS, ...(parsed && typeof parsed === 'object' ? parsed : {}) };
  } catch {
    return DEFAULT_PREFS;
  }
}

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  user: 'User',
};

const TIMEZONE_OPTIONS = [
  { value: 'Asia/Jakarta', label: 'WIB · Jakarta (UTC+7)' },
  { value: 'Asia/Makassar', label: 'WITA · Makassar (UTC+8)' },
  { value: 'Asia/Jayapura', label: 'WIT · Jayapura (UTC+9)' },
  { value: 'UTC', label: 'UTC (London Winter)' },
  { value: 'Europe/London', label: 'London (GMT/BST)' },
  { value: 'America/New_York', label: 'New York (EST/EDT)' },
];

const THEME_OPTIONS: Array<{
  value: 'light' | 'dark' | 'black';
  label: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { value: 'light', label: 'Terang', desc: 'Klasik bersih', icon: Sun },
  { value: 'dark', label: 'Gelap', desc: 'Standar trading', icon: Moon },
  { value: 'black', label: 'Hitam OLED', desc: 'Kontras penuh', icon: Monitor },
];

interface ProfileViewProps {
  onBack: () => void;
  onNavigate: (tab: NavigationTab) => void;
  chartSettings: ChartSettings;
  onUpdateChartSettings: (patch: Partial<ChartSettings>) => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  onBack,
  onNavigate,
  chartSettings,
  onUpdateChartSettings,
}) => {
  const { user, setUser, logout } = useAuth();

  const [prefs, setPrefs] = useState<UserPreferences>(loadUserPreferences);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);

  // Signed-in Profile Edit
  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileCountry, setProfileCountry] = useState('');
  const [profileBio, setProfileBio] = useState('');
  const [editingAccount, setEditingAccount] = useState(false);

  // Password Change
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Server Switcher state (replaces the old floating right-edge blinking button)
  const [activeServerId, setActiveServerId] = useState<string | null>(() =>
    getCurrentBridgeServerId()
  );
  const [preloadServer, setPreloadServer] = useState<MasterFxServerItem | null>(() =>
    getPreloadingIframeServer()
  );
  const [serverStatusMap, setServerStatusMap] = useState<Record<string, ServerStatusItem>>({});
  const [lastServerSyncAt, setLastServerSyncAt] = useState<string | null>(null);
  const [isCheckingServers, setIsCheckingServers] = useState(false);

  useEffect(() => {
    const unsubActive = subscribeActiveIframeServer(() => {
      setActiveServerId(getCurrentBridgeServerId());
    });
    const unsubPreload = subscribePreloadingIframeServer(setPreloadServer);
    return () => {
      unsubActive();
      unsubPreload();
    };
  }, []);

  const refreshServerStatuses = async (forceRefresh = false) => {
    if (forceRefresh) setIsCheckingServers(true);
    try {
      const res = await fetchServerStatuses(forceRefresh);
      if (Array.isArray(res?.servers)) {
        const nextMap: Record<string, ServerStatusItem> = {};
        for (const item of res.servers) {
          nextMap[item.serverId] = item;
        }
        setServerStatusMap(nextMap);
        setLastServerSyncAt(res.lastDbSyncAt || res.updatedAt || new Date().toISOString());
      }
    } catch {
      // Keep last known status on transient fetch errors
    } finally {
      if (forceRefresh) setIsCheckingServers(false);
    }
  };

  useEffect(() => {
    void refreshServerStatuses(false);

    const intervalId = window.setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void refreshServerStatuses(false);
      }
    }, 10_000);

    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void refreshServerStatuses(false);
      }
    };

    const handleStatusUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<ServerStatusResponse>)?.detail;
      if (detail && Array.isArray(detail.servers)) {
        const nextMap: Record<string, ServerStatusItem> = {};
        for (const item of detail.servers) {
          nextMap[item.serverId] = item;
        }
        setServerStatusMap(nextMap);
        setLastServerSyncAt(detail.lastDbSyncAt || detail.updatedAt || new Date().toISOString());
      }
    };

    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener(SERVER_STATUS_UPDATED_EVENT, handleStatusUpdated);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener(SERVER_STATUS_UPDATED_EVENT, handleStatusUpdated);
    };
  }, []);

  const showToast = (msg: string, tone: 'success' | 'error' = 'success') => {
    setToast({ msg, tone });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 3600);
  };

  useEffect(() => {
    if (user) {
      setProfileName(user.fullName || '');
      setProfilePhone(user.phone || '');
      setProfileCountry(user.country || '');
      setProfileBio(user.bio || '');
    }
  }, [user]);

  const updatePref = <K extends keyof UserPreferences>(key: K, value: UserPreferences[K]) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: value };
      try {
        window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
    showToast(prefs.language === 'en' ? 'Preference saved.' : 'Preferensi disimpan.');
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await authApi.updateProfile({
        fullName: profileName.trim(),
        phone: profilePhone.trim() || null,
        country: profileCountry.trim() || null,
        bio: profileBio.trim() || null,
      });
      setUser(res.user);
      setEditingAccount(false);
      showToast('Profil berhasil diperbarui.');
    } catch (err: any) {
      showToast(err?.message || 'Gagal memperbarui profil.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await authApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      showToast('Password berhasil diperbarui.');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengubah password.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const isEn = prefs.language === 'en';
  const inputCls =
    'w-full h-10 px-3.5 rounded-xl text-sm bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:border-[#ea580c] dark:focus:border-[#fb923c] transition-colors outline-none';
  const labelCls = 'block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1';

  const initials = (user?.fullName || user?.username || 'M')
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');

  return (
    <div className="w-full h-full flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] overflow-hidden font-['Plus_Jakarta_Sans',sans-serif] relative select-text">
      {/* Symmetrical Floating Split-Capsule Header */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-2xl mx-auto w-full flex items-center justify-between gap-2.5">
          <div className="pointer-events-auto relative h-[48px] pl-1.5 pr-4 py-1 rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 overflow-hidden">
            <button
              type="button"
              onClick={onBack}
              aria-label="Kembali ke Chart"
              className="w-[36px] h-[36px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0 text-left overflow-hidden">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                {user ? ROLE_LABELS[user.role] || user.role : isEn ? 'ACCOUNT' : 'AKUN SAYA'}
              </span>
              <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase leading-tight truncate">
                {isEn ? 'Profile' : 'Profil'}
              </h1>
            </div>
          </div>

          {user && (
            <button
              type="button"
              onClick={() => void logout()}
              aria-label={isEn ? 'Sign Out' : 'Keluar'}
              className="pointer-events-auto h-[48px] w-[48px] sm:w-auto sm:px-4 rounded-full fintech-capsule inline-flex items-center justify-center gap-1.5 text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5] hover:text-red-600 dark:hover:text-red-400 cursor-pointer shrink-0 whitespace-nowrap active:scale-95 transition-colors"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">{isEn ? 'Sign Out' : 'Keluar'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 pt-[calc(68px+max(10px,env(safe-area-inset-top,10px)))] pb-28">
        <div className="max-w-2xl mx-auto space-y-3">
          {/* Inline Toast Feedback */}
          {toast && (
            <div
              className={`px-4 py-2.5 rounded-2xl border text-xs font-medium flex items-center gap-2 ${
                toast.tone === 'success'
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                  : 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
              }`}
            >
              {toast.tone === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{toast.msg}</span>
            </div>
          )}

          {/* SECTION 1: PROFILE HERO (Signed In) OR CLEAN LOGIN/REGISTER (Guest) */}
          {user ? (
            <section className="fintech-card rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-gradient-to-br from-[#ea580c] to-[#f97316] text-white flex items-center justify-center text-base sm:text-lg font-black shrink-0 select-none">
                    {initials || <User className="w-5 h-5" />}
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-[15px] sm:text-lg font-black tracking-tight truncate">
                      {user.fullName}
                    </h2>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                      @{user.username} · {user.email}
                    </p>
                    <p className="text-[11px] font-bold text-[#ea580c] dark:text-[#fb923c] mt-0.5 truncate">
                      {ROLE_LABELS[user.role] || user.role}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingAccount((v) => !v)}
                  className="h-9 px-3.5 rounded-full fintech-pill-inactive text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {editingAccount ? (isEn ? 'Cancel' : 'Batal') : isEn ? 'Edit' : 'Edit'}
                </button>
              </div>

              {user.bio && !editingAccount && (
                <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed pt-3 border-t border-neutral-200/70 dark:border-[#2a2e39]">
                  {user.bio}
                </p>
              )}

              {isAdminRole(user.role) && (
                <button
                  type="button"
                  id="btn_profile_open_admin_console"
                  onClick={() => onNavigate('admin')}
                  className="w-full h-11 px-4 rounded-full fintech-pill-primary text-xs sm:text-[13px] font-black tracking-wide flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 whitespace-nowrap">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>{isEn ? 'Open Admin Console' : 'Buka Panel Admin'}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 shrink-0" />
                </button>
              )}

              {/* Inline Edit Profile Form */}
              {editingAccount && (
                <form
                  onSubmit={handleSaveProfile}
                  className="pt-4 border-t border-neutral-200/70 dark:border-[#2a2e39] space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="pv_name" className={labelCls}>
                        {isEn ? 'Full Name' : 'Nama Lengkap'}
                      </label>
                      <input
                        id="pv_name"
                        type="text"
                        required
                        value={profileName}
                        onChange={(e) => setProfileName(e.target.value)}
                        className={inputCls}
                      />
                    </div>
                    <div>
                      <label htmlFor="pv_phone" className={labelCls}>
                        Telepon / WhatsApp
                      </label>
                      <input
                        id="pv_phone"
                        type="text"
                        value={profilePhone}
                        onChange={(e) => setProfilePhone(e.target.value)}
                        placeholder="+62..."
                        className={inputCls}
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="pv_country" className={labelCls}>
                      {isEn ? 'Country' : 'Negara'}
                    </label>
                    <input
                      id="pv_country"
                      type="text"
                      value={profileCountry}
                      onChange={(e) => setProfileCountry(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="pv_bio" className={labelCls}>
                      Bio Trader
                    </label>
                    <textarea
                      id="pv_bio"
                      rows={2}
                      value={profileBio}
                      onChange={(e) => setProfileBio(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] focus:border-[#ea580c] resize-none outline-none"
                    />
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={busy}
                      className="h-9 px-5 rounded-full fintech-pill-primary text-xs font-black disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      {busy ? 'Menyimpan...' : isEn ? 'Save Profile' : 'Simpan Profil'}
                    </button>
                  </div>
                </form>
              )}
            </section>
          ) : null}

          {/* SECTION 2: APPEARANCE & THEME */}
          <section className="fintech-card rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Palette className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
              <h3 className="text-xs font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-200">
                {isEn ? 'Appearance & Theme' : 'Tampilan & Tema'}
              </h3>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {THEME_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = chartSettings.theme === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onUpdateChartSettings({ theme: opt.value })}
                    className={`p-3 rounded-2xl border text-left transition-colors cursor-pointer flex flex-col justify-between gap-2 min-w-0 ${
                      active
                        ? 'border-[#ea580c] bg-[#ea580c]/10 text-[#131722] dark:text-white'
                        : 'border-neutral-200 dark:border-[#2a2e39] bg-neutral-50/70 dark:bg-[#1e222d]/60 text-neutral-600 dark:text-neutral-400 hover:border-neutral-300 dark:hover:border-neutral-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#ea580c] dark:text-[#fb923c]' : ''}`} />
                      {active && <Check className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[11px] sm:text-xs font-bold leading-tight truncate">
                        {opt.label}
                      </div>
                      <div className="text-[10px] opacity-75 leading-tight mt-0.5 hidden sm:block truncate">
                        {opt.desc}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* SECTION 2B: SERVER SWITCHER */}
          {(() => {
            const currentId = activeServerId || 'home';
            const currentStatus = serverStatusMap[currentId];
            const isCurrentDown = Boolean(
              currentStatus && (currentStatus.isDown || currentStatus.status === 'down' || currentStatus.creditExhausted)
            );
            const homeStatus = serverStatusMap.home;
            const isHomeDown = Boolean(
              homeStatus && (homeStatus.isDown || homeStatus.status === 'down' || homeStatus.creditExhausted)
            );
            const activeLabel =
              MASTERFX_SERVERS.find((s) => s.id === activeServerId)?.label ||
              (isEn ? 'Home (Primary)' : 'Utama (Home)');

            return (
              <section className="fintech-card rounded-2xl p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Server className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-200 truncate">
                      Server
                    </h3>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1.5 text-[11px] font-semibold shrink-0 ${
                      isCurrentDown
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-neutral-600 dark:text-neutral-300'
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        isCurrentDown
                          ? 'bg-red-500'
                          : currentStatus?.status === 'online'
                            ? 'bg-emerald-500'
                            : 'bg-neutral-400'
                      }`}
                      aria-hidden="true"
                    />
                    <span>{isCurrentDown ? `${activeLabel} · Down` : activeLabel}</span>
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {MASTERFX_SERVERS.map((srv) => {
                    const isActive = activeServerId === srv.id;
                    const isPreparing = !isActive && preloadServer?.id === srv.id;
                    const st = serverStatusMap[srv.id];
                    const isDown = Boolean(
                      st && (st.isDown || st.status === 'down' || st.creditExhausted)
                    );
                    const isOnline = !isDown && st?.status === 'online';

                    return (
                      <button
                        key={srv.id}
                        type="button"
                        aria-pressed={isActive}
                        onClick={() => {
                          if (isActive) {
                            window.location.reload();
                            return;
                          }
                          requestSwitchServer(srv);
                        }}
                        className={`p-3 rounded-2xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 min-w-0 ${
                          isActive
                            ? isDown
                              ? 'border-red-500/80 bg-red-500/10 text-[#131722] dark:text-white'
                              : 'border-[#ea580c] bg-[#ea580c]/10 text-[#131722] dark:text-white'
                            : isDown
                              ? 'border-red-500/40 bg-red-500/5 text-neutral-700 dark:text-neutral-300 hover:border-red-500/70'
                              : isPreparing
                                ? 'border-[#ea580c]/60 bg-[#ea580c]/5 text-[#ea580c] dark:text-[#fb923c]'
                                : 'border-neutral-200 dark:border-[#2a2e39] bg-neutral-50/70 dark:bg-[#1e222d]/60 text-neutral-700 dark:text-neutral-300 hover:border-neutral-300 dark:hover:border-neutral-600'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold leading-tight truncate">{srv.label}</div>
                          <div
                            className={`text-[10px] font-semibold mt-0.5 flex items-center gap-1 truncate ${
                              isDown
                                ? 'text-red-600 dark:text-red-400'
                                : isOnline
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'opacity-65'
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                isDown
                                  ? 'bg-red-500'
                                  : isOnline
                                    ? 'bg-emerald-500'
                                    : 'bg-neutral-400'
                              }`}
                              aria-hidden="true"
                            />
                            <span className="truncate">
                              {isDown ? 'Down' : isOnline ? 'Online' : isEn ? 'Checking...' : 'Memeriksa...'}
                            </span>
                          </div>
                        </div>
                        {isActive ? (
                          <Check
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isDown
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-[#ea580c] dark:text-[#fb923c]'
                            }`}
                          />
                        ) : isPreparing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : null}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => requestSwitchServer(null)}
                    disabled={!activeServerId}
                    className={`flex-1 h-9 px-3.5 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                      !activeServerId
                        ? isHomeDown
                          ? 'border border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400 cursor-default'
                          : 'border border-[#ea580c]/40 bg-[#ea580c]/10 text-[#ea580c] dark:text-[#fb923c] cursor-default'
                        : isHomeDown
                          ? 'border border-red-500/40 bg-red-500/5 text-red-600 dark:text-red-400 hover:bg-red-500/10 cursor-pointer'
                          : 'fintech-pill-inactive cursor-pointer'
                    }`}
                  >
                    <Home className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isHomeDown
                        ? isEn
                          ? 'Primary Server · Down'
                          : 'Server Utama · Down'
                        : isEn
                          ? 'Primary Server (Home)'
                          : 'Server Utama (Home)'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void refreshServerStatuses(true)}
                    disabled={isCheckingServers}
                    aria-label={isEn ? 'Check server status' : 'Cek status server'}
                    title={isEn ? 'Check server status' : 'Cek status server'}
                    className="h-9 w-9 rounded-full fintech-pill-inactive inline-flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-colors disabled:opacity-60 disabled:cursor-wait"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 shrink-0 ${isCheckingServers ? 'animate-spin' : ''}`}
                    />
                  </button>
                </div>

                {lastServerSyncAt && (
                  <p className="text-[10px] font-mono-num text-neutral-400 dark:text-neutral-500 text-right">
                    {isEn ? 'Database sync · ' : 'Sinkron database · '}
                    {new Date(lastServerSyncAt).toLocaleTimeString(isEn ? 'en-US' : 'id-ID', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </p>
                )}
              </section>
            );
          })()}

          {/* SECTION 3: LANGUAGE & REGION */}
          <section className="fintech-card rounded-2xl p-4 sm:p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
              <h3 className="text-xs font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-200">
                {isEn ? 'Language & Region' : 'Bahasa & Wilayah'}
              </h3>
            </div>
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-neutral-200/70 dark:border-[#2a2e39]">
                <div className="min-w-0">
                  <div className="text-xs font-bold">{isEn ? 'Language' : 'Bahasa Aplikasi'}</div>
                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                    {isEn ? 'Preferred display language' : 'Bahasa menu & profil'}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-neutral-100 dark:bg-[#1e222d] border border-neutral-200/70 dark:border-[#2a2e39] shrink-0">
                  {(['id', 'en'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => updatePref('language', lang)}
                      className={`h-7 px-3 rounded-full text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                        prefs.language === lang
                          ? 'bg-white dark:bg-[#131722] text-[#ea580c] dark:text-[#fb923c] shadow-sm'
                          : 'text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      {lang === 'id' ? 'ID' : 'EN'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="pv_timezone" className={labelCls}>
                    {isEn ? 'Timezone' : 'Zona Waktu'}
                  </label>
                  <select
                    id="pv_timezone"
                    value={prefs.timezone}
                    onChange={(e) => updatePref('timezone', e.target.value)}
                    className={inputCls}
                  >
                    {TIMEZONE_OPTIONS.map((tz) => (
                      <option key={tz.value} value={tz.value}>
                        {tz.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="pv_price_format" className={labelCls}>
                    {isEn ? 'Price Format' : 'Format Harga'}
                  </label>
                  <select
                    id="pv_price_format"
                    value={prefs.priceFormat}
                    onChange={(e) =>
                      updatePref('priceFormat', e.target.value as UserPreferences['priceFormat'])
                    }
                    className={inputCls}
                  >
                    <option value="standard">Standar Broker (1.23456)</option>
                    <option value="pipettes">Presisi Penuh / Pipettes</option>
                    <option value="compact">Ringkas (Compact)</option>
                  </select>
                </div>
              </div>
            </div>
          </section>

          {/* SECTION 4: TRADING & NOTIFICATION PREFERENCES */}
          <section className="fintech-card rounded-2xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-neutral-200/70 dark:border-[#2a2e39] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
              <h3 className="text-xs font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-200">
                {isEn ? 'Preferences & Alerts' : 'Preferensi & Notifikasi'}
              </h3>
            </div>
            <div className="divide-y divide-neutral-200/70 dark:divide-[#2a2e39]">
              {[
                {
                  key: 'orderConfirmation' as const,
                  title: isEn ? 'Order Confirmation' : 'Konfirmasi Order Cepat',
                  desc: isEn ? 'Confirm before instant execution' : 'Dialog konfirmasi sebelum order dieksekusi',
                },
                {
                  key: 'soundAlerts' as const,
                  title: isEn ? 'Sound Effects' : 'Suara Notifikasi',
                  desc: isEn ? 'Play sound on alerts & signals' : 'Putar suara saat sinyal atau alert aktif',
                },
                {
                  key: 'pushSignals' as const,
                  title: isEn ? 'Push Signal Alerts' : 'Notifikasi Push Sinyal',
                  desc: isEn ? 'Receive market updates' : 'Pemberitahuan sinyal & berita penting',
                },
              ].map((item) => {
                const enabled = prefs[item.key];
                return (
                  <div
                    key={item.key}
                    className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold">{item.title}</div>
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        {item.desc}
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={enabled}
                      onClick={() => updatePref(item.key, !enabled)}
                      className={`w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 cursor-pointer flex items-center ${
                        enabled ? 'bg-[#ea580c] justify-end' : 'bg-neutral-300 dark:bg-[#2a2e39] justify-start'
                      }`}
                    >
                      <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
                    </button>
                  </div>
                );
              })}

              <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-bold">
                    {isEn ? 'Interface Density' : 'Kepadatan Tampilan'}
                  </div>
                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    {isEn ? 'Spacing for mobile or desktop' : 'Jarak elemen layar HP & desktop'}
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-neutral-100 dark:bg-[#1e222d] border border-neutral-200/70 dark:border-[#2a2e39] shrink-0">
                  {(['comfortable', 'compact'] as const).map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => updatePref('uiDensity', d)}
                      className={`h-7 px-3 rounded-full text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                        prefs.uiDensity === d
                          ? 'bg-white dark:bg-[#131722] text-[#ea580c] dark:text-[#fb923c] shadow-sm'
                          : 'text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      {d === 'comfortable' ? 'Nyaman' : 'Padat'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* SECTION 5: PASSWORD CHANGE (Signed In Only) */}
          {user && (
            <section className="fintech-card rounded-2xl p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                <h3 className="text-xs font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-200">
                  {isEn ? 'Security & Password' : 'Keamanan & Password'}
                </h3>
              </div>
              <form onSubmit={handleChangePassword} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder={isEn ? 'Current password' : 'Password saat ini'}
                    className={inputCls}
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder={isEn ? 'New password (min. 8)' : 'Password baru (min. 8)'}
                    className={inputCls}
                  />
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busy}
                    className="h-9 px-5 rounded-full fintech-pill-inactive text-xs font-bold disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {isEn ? 'Update Password' : 'Perbarui Password'}
                  </button>
                </div>
              </form>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
