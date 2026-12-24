import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BadgeCheck,
  Check,
  ChevronRight,
  Globe,
  Home,
  KeyRound,
  Loader2,
  LogOut,
  Menu,
  Moon,
  Server,
  ShieldCheck,
  Sun,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { authApi } from '../services/authService';
import {
  getCurrentBridgeServerId,
  getPreloadingIframeServer,
  MASTERFX_SERVERS,
  type MasterFxServerItem,
  requestSwitchServer,
  subscribeActiveIframeServer,
  subscribePreloadingIframeServer,
} from '../services/serverBridgeService';
import { isAdminRole } from '../types/auth';
import type { NavigationTab } from '../types';
import { USER_STATE_HYDRATED_EVENT } from '../services/userStateSync';
import { UserAvatar } from './UserAvatar';

export const USER_PREFS_STORAGE_KEY = 'masterfx_user_preferences';
export const USER_PREFS_UPDATED_EVENT = 'masterfx:user-prefs-updated';

export interface GlobalUserPreferences {
  language: 'id' | 'en';
}

export function loadGlobalUserPreferences(): GlobalUserPreferences {
  if (typeof window === 'undefined') return { language: 'id' };
  try {
    const raw = window.localStorage.getItem(USER_PREFS_STORAGE_KEY);
    if (!raw) return { language: 'id' };
    const parsed = JSON.parse(raw);
    return {
      language: parsed?.language === 'en' ? 'en' : 'id',
    };
  } catch {
    return { language: 'id' };
  }
}

interface GlobalNavMenuContextValue {
  isOpen: boolean;
  openMenu: () => void;
  closeMenu: () => void;
}

const GlobalNavMenuContext = createContext<GlobalNavMenuContextValue>({
  isOpen: false,
  openMenu: () => {},
  closeMenu: () => {},
});

export function useGlobalNavMenu(): GlobalNavMenuContextValue {
  return useContext(GlobalNavMenuContext);
}

interface GlobalMenuButtonProps {
  /**
   * - `inner`: 38x38 icon button placed inside an existing `fintech-capsule` right group
   * - `capsule`: standalone circular `fintech-capsule` button (default 50px)
   * - `capsule-48`: standalone 48px circular `fintech-capsule` button (Admin/Donation headers)
   * - `compact`: 28x28 circular `fintech-capsule` button for dense ChartHeaderOverlay
   */
  variant?: 'inner' | 'capsule' | 'capsule-48' | 'compact';
  id?: string;
  className?: string;
}

export const GlobalMenuButton: React.FC<GlobalMenuButtonProps> = ({
  variant = 'capsule',
  id,
  className = '',
}) => {
  const { isOpen, openMenu } = useGlobalNavMenu();

  if (variant === 'compact') {
    return (
      <button
        id={id}
        type="button"
        onClick={openMenu}
        aria-label="Buka menu navigasi"
        aria-expanded={isOpen}
        title="Menu"
        className={`pointer-events-auto relative w-[28px] h-[28px] rounded-full fintech-capsule hover:border-[#ea580c] flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] transition-colors cursor-pointer active:scale-95 shrink-0 ${className}`}
      >
        <Menu className="w-3.5 h-3.5" />
      </button>
    );
  }

  if (variant === 'inner') {
    return (
      <button
        id={id}
        type="button"
        onClick={openMenu}
        aria-label="Buka menu navigasi"
        aria-expanded={isOpen}
        title="Menu"
        className={`w-[38px] h-[38px] rounded-full flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] transition-colors cursor-pointer active:scale-95 shrink-0 ${className}`}
      >
        <Menu className="w-[18px] h-[18px]" />
      </button>
    );
  }

  const sizeClass = variant === 'capsule-48' ? 'w-[48px] h-[48px]' : 'w-[50px] h-[50px]';
  return (
    <button
      id={id}
      type="button"
      onClick={openMenu}
      aria-label="Buka menu navigasi"
      aria-expanded={isOpen}
      title="Menu"
      className={`pointer-events-auto relative ${sizeClass} rounded-full fintech-capsule flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] transition-colors cursor-pointer active:scale-95 shrink-0 ${className}`}
    >
      <Menu className="w-[18px] h-[18px]" />
    </button>
  );
};

interface GlobalNavMenuProviderProps {
  onNavigate: (tab: NavigationTab) => void;
  appTheme: 'light' | 'dark';
  onToggleAppTheme: () => void;
  children: React.ReactNode;
}

export const GlobalNavMenuProvider: React.FC<GlobalNavMenuProviderProps> = ({
  onNavigate,
  appTheme,
  onToggleAppTheme,
  children,
}) => {
  const { user, logout } = useAuth();
  const [isOpen, setIsOpen] = useState(false);
  const [showPasswordCard, setShowPasswordCard] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);
  const [prefs, setPrefs] = useState<GlobalUserPreferences>(() => loadGlobalUserPreferences());
  const [activeServerId, setActiveServerId] = useState<string | null>(() =>
    getCurrentBridgeServerId()
  );
  const [preloadServer, setPreloadServer] = useState<MasterFxServerItem | null>(() =>
    getPreloadingIframeServer()
  );

  const isEnUi = prefs.language === 'en';
  const isAdmin = Boolean(user && isAdminRole(user.role));
  const displayName = user?.fullName?.trim() || user?.username || 'MasterFX';
  const usernameHandle = user?.username || 'trader';
  const activeServerLabel =
    MASTERFX_SERVERS.find((s) => s.id === activeServerId)?.label ||
    (isEnUi ? 'Primary' : 'Utama');

  const showToast = useCallback((msg: string, tone: 'success' | 'error' = 'success') => {
    setToast({ msg, tone });
    window.setTimeout(() => {
      setToast((prev) => (prev?.msg === msg ? null : prev));
    }, 3200);
  }, []);

  const openMenu = useCallback(() => setIsOpen(true), []);
  const closeMenu = useCallback(() => setIsOpen(false), []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncPrefs = () => setPrefs(loadGlobalUserPreferences());
    window.addEventListener(USER_STATE_HYDRATED_EVENT, syncPrefs);
    window.addEventListener(USER_PREFS_UPDATED_EVENT, syncPrefs);
    return () => {
      window.removeEventListener(USER_STATE_HYDRATED_EVENT, syncPrefs);
      window.removeEventListener(USER_PREFS_UPDATED_EVENT, syncPrefs);
    };
  }, []);

  useEffect(() => {
    const unsubActive = subscribeActiveIframeServer((srv) => {
      setActiveServerId(srv?.id ?? null);
    });
    const unsubPreload = subscribePreloadingIframeServer((srv) => {
      setPreloadServer(srv);
    });
    return () => {
      unsubActive();
      unsubPreload();
    };
  }, []);

  useEffect(() => {
    if (!isOpen && !showPasswordCard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showPasswordCard) setShowPasswordCard(false);
        else setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, showPasswordCard]);

  const updateLanguage = (lang: 'id' | 'en') => {
    const next: GlobalUserPreferences = { ...prefs, language: lang };
    setPrefs(next);
    try {
      window.localStorage.setItem(USER_PREFS_STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent(USER_PREFS_UPDATED_EVENT, { detail: next }));
    } catch {
      // ignore quota errors
    }
    showToast(lang === 'en' ? 'Preference saved.' : 'Preferensi disimpan.');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPassword(true);
    try {
      await authApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setShowPasswordCard(false);
      showToast(isEnUi ? 'Password updated.' : 'Password berhasil diperbarui.');
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : isEnUi
            ? 'Failed to update password.'
            : 'Gagal mengubah password.';
      showToast(message, 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const inputCls =
    'w-full h-11 px-3.5 rounded-xl text-[14px] bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:border-[#ea580c] dark:focus:border-[#fb923c] transition-colors outline-none';
  const labelCls =
    'block text-[12px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1.5';

  return (
    <GlobalNavMenuContext.Provider value={{ isOpen, openMenu, closeMenu }}>
      {children}

      {/* Shared Sliding Bottom Sheet Navigation Menu */}
      <AnimatePresence>
        {isOpen && (
          <div
            id="global_nav_modal_wrapper"
            className="fixed inset-0 z-[100] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
          >
            <motion.div
              id="global_nav_backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setIsOpen(false)}
              className="fixed inset-0 bg-[#131722]/65 cursor-pointer"
            />

            <motion.nav
              id="global_nav_container"
              role="dialog"
              aria-modal="true"
              aria-label={isEnUi ? 'Navigation menu' : 'Menu navigasi'}
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-xl md:max-w-2xl mx-auto fintech-sheet border-t border-x sm:border-b flex flex-col rounded-t-[20px] sm:rounded-[20px] sm:mb-4 max-h-[86dvh] overflow-hidden z-10"
            >
              {/* Floating Split-Capsule Header */}
              <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
                <div className="pointer-events-auto relative h-[46px] pl-1.5 pr-4 rounded-full fintech-capsule flex items-center gap-2.5 min-w-0">
                  {user ? (
                    <UserAvatar
                      src={user.avatarUrl}
                      name={displayName}
                      seed={user.id}
                      size="sm"
                    />
                  ) : (
                    <div className="w-[34px] h-[34px] rounded-full fintech-pill-inactive flex items-center justify-center shrink-0">
                      <UserIcon className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1 min-w-0">
                      <span className="text-[13.5px] font-bold text-[#131722] dark:text-[#e5e5e5] tracking-tight truncate leading-tight">
                        {user ? displayName : isEnUi ? 'MasterFX Account' : 'Akun MasterFX'}
                      </span>
                      {isAdmin && (
                        <BadgeCheck className="w-3.5 h-3.5 text-[#1d9bf0] shrink-0 fill-[#1d9bf0]/15" />
                      )}
                    </div>
                    <span className="text-[10.5px] text-neutral-500 dark:text-neutral-400 truncate block leading-none mt-0.5">
                      {user ? `@${usernameHandle}` : isEnUi ? 'Not signed in' : 'Belum masuk'}
                    </span>
                  </div>
                </div>

                <button
                  id="btn_close_global_nav"
                  type="button"
                  onClick={() => setIsOpen(false)}
                  aria-label={isEnUi ? 'Close menu' : 'Tutup menu'}
                  title={isEnUi ? 'Close menu' : 'Tutup menu'}
                  className="pointer-events-auto relative w-[46px] h-[46px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#131722] dark:text-[#e5e5e5] hover:text-white hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </header>

              {/* Drawer Body */}
              <div className="px-4 pt-[66px] pb-6 sm:pb-7 space-y-3.5 overflow-y-auto relative z-10">
                {/* Admin Panel Entry (Admins Only) */}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onNavigate('admin');
                    }}
                    className="w-full px-3.5 py-3 rounded-2xl fintech-subcard hover:border-neutral-300 dark:hover:border-[#363c4d] flex items-center gap-3 text-left transition-all cursor-pointer active:scale-[0.99]"
                  >
                    <div className="w-9 h-9 rounded-xl bg-[#ea580c] text-white flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13.5px] font-extrabold text-[#131722] dark:text-white truncate">
                          {isEnUi ? 'Admin Console' : 'Panel Admin'}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-neutral-200/75 dark:bg-white/[0.08] text-[#ea580c] dark:text-[#fb923c] text-[9.5px] font-bold uppercase tracking-wider shrink-0">
                          Admin
                        </span>
                      </div>
                      <p className="text-[11.5px] text-neutral-500 dark:text-neutral-400 truncate">
                        {isEnUi ? 'Manage users, signals & system' : 'Kelola pengguna, sinyal & sistem'}
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                  </button>
                )}

                {/* Inline Server Switcher (1, 2, 3, 4 + Home) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between px-0.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                      <Server className="w-3.5 h-3.5 text-[#ea580c]" />
                      {isEnUi ? 'Select Server' : 'Pilih Server'}
                    </span>
                    <span className="text-[11.5px] font-bold text-[#ea580c] dark:text-[#fb923c]">
                      {activeServerLabel}
                    </span>
                  </div>

                  <div className="grid grid-cols-4 gap-2">
                    {MASTERFX_SERVERS.map((srv) => {
                      const isActive = activeServerId === srv.id;
                      const isPreloading = preloadServer?.id === srv.id;
                      const shortLabel = srv.label.replace(/^Server\s*/i, '') || srv.label;
                      return (
                        <button
                          key={srv.id}
                          id={`btn_nav_server_${shortLabel}`}
                          type="button"
                          onClick={() => {
                            requestSwitchServer(srv);
                            setIsOpen(false);
                          }}
                          style={{ borderWidth: '1px', borderStyle: 'solid' }}
                          className={`group relative h-12 rounded-xl flex items-center justify-center text-[15px] font-black font-mono-num transition-all cursor-pointer active:scale-95 ${
                            isActive
                              ? 'fintech-pill-active text-white'
                              : isPreloading
                                ? 'bg-neutral-100/90 dark:bg-white/[0.06] border-[#ea580c] text-[#ea580c]'
                                : 'fintech-subcard text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/40'
                          }`}
                        >
                          {isActive && (
                            <span className="absolute top-1 right-1 text-white/90 pointer-events-none">
                              <Check className="w-2.5 h-2.5 stroke-[2.5]" />
                            </span>
                          )}
                          <span>{shortLabel}</span>
                        </button>
                      );
                    })}
                  </div>

                  <button
                    id="btn_nav_server_home"
                    type="button"
                    onClick={() => {
                      requestSwitchServer(null);
                      setIsOpen(false);
                    }}
                    disabled={!activeServerId}
                    className={`w-full h-10 rounded-xl text-[12.5px] font-semibold flex items-center justify-center gap-2 transition-colors border ${
                      !activeServerId
                        ? 'fintech-subcard text-neutral-400 cursor-default opacity-75'
                        : 'fintech-subcard text-[#131722] dark:text-white hover:border-[#ea580c]/50 cursor-pointer active:scale-[0.99]'
                    }`}
                  >
                    <Home className="w-3.5 h-3.5 text-[#ea580c]" />
                    <span>{isEnUi ? 'Primary Server (Home)' : 'Server Utama (Home)'}</span>
                  </button>
                </div>

                {/* Inline Preferences & Security */}
                <div className="fintech-subcard rounded-2xl overflow-hidden divide-y divide-neutral-100 dark:divide-[#252a37]">
                  {/* Language Toggle */}
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Globe className="w-4 h-4 text-[#ea580c] shrink-0" />
                      <span className="text-[13.5px] font-bold text-[#131722] dark:text-white">
                        {isEnUi ? 'Language' : 'Bahasa'}
                      </span>
                    </div>
                    <div className="p-0.5 rounded-full bg-neutral-100 dark:bg-[#222735] flex items-center shrink-0">
                      {(['id', 'en'] as const).map((lang) => (
                        <button
                          key={lang}
                          type="button"
                          onClick={() => updateLanguage(lang)}
                          className={`px-3 h-7 rounded-full text-[11.5px] font-bold uppercase transition-all cursor-pointer ${
                            prefs.language === lang
                              ? 'bg-[#ea580c] text-white shadow-sm'
                              : 'text-neutral-500 dark:text-neutral-400 hover:text-[#131722] dark:hover:text-white'
                          }`}
                        >
                          {lang}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Theme Toggle */}
                  <button
                    type="button"
                    onClick={onToggleAppTheme}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-neutral-50 dark:hover:bg-[#1f2433] transition-colors cursor-pointer text-left"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {appTheme === 'dark' ? (
                        <Moon className="w-4 h-4 text-[#ea580c] shrink-0" />
                      ) : (
                        <Sun className="w-4 h-4 text-[#ea580c] shrink-0" />
                      )}
                      <span className="text-[13.5px] font-bold text-[#131722] dark:text-white">
                        {isEnUi ? 'Appearance' : 'Tampilan'}
                      </span>
                    </div>
                    <span className="px-3 h-7 rounded-full bg-neutral-100 dark:bg-[#222735] text-[11.5px] font-bold text-[#131722] dark:text-neutral-200 flex items-center shrink-0">
                      {appTheme === 'dark'
                        ? isEnUi
                          ? 'Dark'
                          : 'Gelap'
                        : isEnUi
                          ? 'Light'
                          : 'Terang'}
                    </span>
                  </button>

                  {/* Security & Password */}
                  {user && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsOpen(false);
                        setCurrentPassword('');
                        setNewPassword('');
                        setShowPasswordCard(true);
                      }}
                      className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-neutral-50 dark:hover:bg-[#1f2433] transition-colors cursor-pointer text-left"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <KeyRound className="w-4 h-4 text-[#ea580c] shrink-0" />
                        <span className="text-[13.5px] font-bold text-[#131722] dark:text-white">
                          {isEnUi ? 'Security & Password' : 'Keamanan & Password'}
                        </span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                    </button>
                  )}
                </div>

                {/* Bottom Action (Logout or Sign In) */}
                {user ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      void logout();
                    }}
                    className="w-full h-11 rounded-2xl bg-rose-50 dark:bg-rose-950/35 hover:bg-rose-100 dark:hover:bg-rose-950/55 border border-rose-200/70 dark:border-rose-900/40 text-rose-600 dark:text-rose-400 text-[13.5px] font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.99]"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{isEnUi ? 'Log out' : 'Keluar'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onNavigate('account');
                    }}
                    className="w-full h-11 rounded-2xl bg-[#ea580c] hover:bg-[#c2410c] text-white text-[13.5px] font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer active:scale-[0.99]"
                  >
                    <UserIcon className="w-4 h-4" />
                    <span>{isEnUi ? 'Sign In / Register' : 'Masuk / Daftar'}</span>
                  </button>
                )}
              </div>
            </motion.nav>
          </div>
        )}
      </AnimatePresence>

      {/* Dedicated Security & Password Bottom Sheet */}
      <AnimatePresence>
        {showPasswordCard && user && (
          <div
            id="global_password_modal_wrapper"
            className="fixed inset-0 z-[105] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setShowPasswordCard(false)}
              className="fixed inset-0 bg-[#131722]/65 cursor-pointer"
            />
            <motion.form
              onSubmit={handleChangePassword}
              onClick={(e) => e.stopPropagation()}
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
              className="relative w-full max-w-xl md:max-w-2xl mx-auto fintech-sheet border-t border-x sm:border-b flex flex-col rounded-t-[20px] sm:rounded-[20px] sm:mb-4 overflow-hidden z-10"
            >
              <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
                <div className="pointer-events-auto relative h-[46px] pl-3 pr-4 rounded-full fintech-capsule flex items-center gap-2 min-w-0">
                  <KeyRound className="w-[17px] h-[17px] text-[#ea580c] shrink-0" />
                  <h2 className="text-[14px] font-semibold text-[#131722] dark:text-[#e5e5e5] tracking-tight truncate">
                    {isEnUi ? 'Security & Password' : 'Keamanan & Password'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPasswordCard(false)}
                  aria-label={isEnUi ? 'Close' : 'Tutup'}
                  className="pointer-events-auto relative w-[46px] h-[46px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#131722] dark:text-[#e5e5e5] hover:text-white hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </header>

              <div className="px-4 pt-[68px] pb-6 sm:pb-7 space-y-3.5 relative z-10">
                <div>
                  <label className={labelCls}>
                    {isEnUi ? 'Current Password' : 'Password Saat Ini'}
                  </label>
                  <input
                    type="password"
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    required
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>
                    {isEnUi ? 'New Password' : 'Password Baru'}
                  </label>
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    required
                    minLength={6}
                    className={inputCls}
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingPassword}
                  className="w-full h-11 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-[13.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60 transition-colors"
                >
                  {savingPassword && <Loader2 className="w-4 h-4 animate-spin" />}
                  {isEnUi ? 'Update Password' : 'Perbarui Password'}
                </button>
              </div>
            </motion.form>
          </div>
        )}
      </AnimatePresence>

      {/* Lightweight Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            className={`fixed bottom-20 left-1/2 -translate-x-1/2 z-[120] px-4 py-2 rounded-full text-xs font-bold shadow-lg whitespace-nowrap pointer-events-none ${
              toast.tone === 'error'
                ? 'bg-rose-600 text-white'
                : 'bg-[#131722] dark:bg-white text-white dark:text-[#131722]'
            }`}
          >
            {toast.msg}
          </motion.div>
        )}
      </AnimatePresence>
    </GlobalNavMenuContext.Provider>
  );
};
