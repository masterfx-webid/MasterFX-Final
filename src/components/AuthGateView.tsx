import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUp, ChevronDown, ChevronLeft, Eye, EyeOff, Home, Lock, Server } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { authApi } from '../services/authService';
import {
  detectHostStandalonePwa,
  getActiveIframeServer,
  getCurrentBridgeServerId,
  getCurrentHostServerId,
  getHostCapabilities,
  getPreloadingIframeServer,
  isRunningInHostBridgeIframe,
  MASTERFX_SERVERS,
  type MasterFxServerItem,
  requestSwitchServer,
  subscribeActiveIframeServer,
  subscribeHostCapabilities,
  subscribePreloadingIframeServer,
} from '../services/serverBridgeService';
import { checkIsAppInstalled } from '../hooks/usePWAInstall';
import { OnboardingLandingPage } from './OnboardingLandingPage';
import { ServerIframeOverlay } from './ServerIframeOverlay';

type AuthGateTab = 'login' | 'register';

function applyStoredThemeToDocument() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  try {
    const savedAppTheme = window.localStorage.getItem('masterfx_app_theme');
    let isDark = false;
    if (savedAppTheme === 'dark' || savedAppTheme === 'light') {
      isDark = savedAppTheme === 'dark';
    } else {
      const raw =
        window.localStorage.getItem('masterfx_settings') ||
        window.localStorage.getItem('masterfx_chart_settings');
      const parsed = raw ? JSON.parse(raw) : null;
      isDark = parsed?.theme === 'dark';
    }
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      root.classList.remove('light');
      root.setAttribute('data-theme', 'dark');
      root.style.colorScheme = 'dark';
      document.body.style.backgroundColor = '#131722';
      document.body.style.color = '#e5e5e5';
    } else {
      root.classList.add('light');
      root.classList.remove('dark');
      root.setAttribute('data-theme', 'light');
      root.style.colorScheme = 'light';
      document.body.style.backgroundColor = '#ffffff';
      document.body.style.color = '#131722';
    }
  } catch {
    // ignore storage errors
  }
}

export const AuthGate: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    isLoading,
    isStateReady,
    allowRegistration,
    refreshAuth,
    refreshAppConfig,
    setUser,
  } = useAuth();

  const [isPwaApp, setIsPwaApp] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (isRunningInHostBridgeIframe()) {
      const caps = getHostCapabilities();
      if (caps) return Boolean(caps.isStandalonePwa);
    }
    return detectHostStandalonePwa() || checkIsAppInstalled();
  });
  const [view, setView] = useState<'landing' | 'auth'>(() => {
    if (typeof window === 'undefined') return 'landing';
    const inPwa = isRunningInHostBridgeIframe()
      ? Boolean(getHostCapabilities()?.isStandalonePwa) || detectHostStandalonePwa()
      : detectHostStandalonePwa() || checkIsAppInstalled();
    return inPwa ? 'auth' : 'landing';
  });
  const [tab, setTab] = useState<AuthGateTab>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const prevUserIdRef = useRef<string | null>(null);

  // Server switcher dropdown state & live iframe host subscriptions
  const [isServerMenuOpen, setIsServerMenuOpen] = useState(false);
  const serverMenuRef = useRef<HTMLDivElement | null>(null);
  const [activeIframeServer, setActiveIframeServerState] = useState<MasterFxServerItem | null>(
    () => getActiveIframeServer()
  );
  const [preloadingIframeServer, setPreloadingIframeServerState] =
    useState<MasterFxServerItem | null>(() => getPreloadingIframeServer());

  // Login form
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register form
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  useEffect(() => {
    applyStoredThemeToDocument();
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncPwaMode = (standalone: boolean) => {
      setIsPwaApp(standalone);
      if (standalone) {
        setView('auth');
      }
    };

    const unsubHostCaps = isRunningInHostBridgeIframe()
      ? subscribeHostCapabilities((caps) => {
          if (caps) syncPwaMode(Boolean(caps.isStandalonePwa));
        })
      : null;

    let mq: MediaQueryList | null = null;
    const onMqChange = (e: MediaQueryListEvent | MediaQueryList) => {
      if (e.matches) syncPwaMode(true);
    };
    try {
      mq = window.matchMedia('(display-mode: standalone)');
      if (mq.matches) syncPwaMode(true);
      if (typeof mq.addEventListener === 'function') {
        mq.addEventListener('change', onMqChange as EventListener);
      }
    } catch {
      // ignore
    }

    return () => {
      unsubHostCaps?.();
      try {
        if (mq && typeof mq.removeEventListener === 'function') {
          mq.removeEventListener('change', onMqChange as EventListener);
        }
      } catch {
        // ignore
      }
    };
  }, []);

  useEffect(() => {
    if (!allowRegistration && tab === 'register') {
      setTab('login');
    }
  }, [allowRegistration, tab]);

  useEffect(() => {
    const currentId = user?.id || null;
    if (prevUserIdRef.current && !currentId) {
      setView(isPwaApp ? 'auth' : 'landing');
      setTab('login');
      setErrorMsg(null);
      setIsServerMenuOpen(false);
    }
    prevUserIdRef.current = currentId;
  }, [user, isPwaApp]);

  useEffect(() => {
    const unsubActive = subscribeActiveIframeServer(setActiveIframeServerState);
    const unsubPreload = subscribePreloadingIframeServer(setPreloadingIframeServerState);
    return () => {
      unsubActive();
      unsubPreload();
    };
  }, []);

  useEffect(() => {
    if (!isServerMenuOpen) return;
    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      if (serverMenuRef.current && !serverMenuRef.current.contains(e.target as Node)) {
        setIsServerMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsServerMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isServerMenuOpen]);

  if (isLoading || (user && !isStateReady)) {
    return (
      <div className="w-full h-full min-h-screen bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] flex flex-col items-center justify-center p-6 font-['Plus_Jakarta_Sans',sans-serif] relative overflow-hidden">
        <div className="absolute inset-0 pointer-events-none opacity-40 editorial-halftone z-0" />
        <div className="relative z-10 flex flex-col items-center gap-4">
          <img
            src="/assets/images/mfx_logo_transparent.png"
            alt="MasterFX"
            className="w-12 h-12 object-contain"
          />
          <div className="w-6 h-6 rounded-full border-2 border-[#ea580c]/30 border-t-[#ea580c] animate-spin" />
          <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400 tracking-wide">
            {user ? 'Memuat pengaturan akun...' : 'Memuat sesi akun...'}
          </p>
        </div>
      </div>
    );
  }

  if (user) {
    return <React.Fragment key={user.id}>{children}</React.Fragment>;
  }

  const openAuthView = (targetTab: AuthGateTab) => {
    setErrorMsg(null);
    setTab(targetTab === 'register' && !allowRegistration ? 'login' : targetTab);
    setView('auth');
  };

  if (!isPwaApp && view === 'landing') {
    return (
      <OnboardingLandingPage
        isOpen
        authMode
        allowRegistration={allowRegistration}
        onComplete={() => openAuthView('login')}
        onSkip={() => openAuthView('login')}
        onOpenLogin={() => openAuthView('login')}
        onOpenRegister={() => openAuthView('register')}
      />
    );
  }

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setBusy(true);
    try {
      const res = await authApi.login({
        identifier: identifier.trim(),
        password: loginPassword,
      });
      setLoginPassword('');
      setUser(res.user);
      await Promise.all([refreshAuth(), refreshAppConfig()]);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal masuk. Periksa email/username dan password Anda.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (password !== confirmPassword) {
      setErrorMsg('Konfirmasi password tidak cocok.');
      return;
    }
    setBusy(true);
    try {
      const res = await authApi.register({
        fullName: fullName.trim(),
        username: username.trim(),
        email: email.trim(),
        password,
      });
      setPassword('');
      setConfirmPassword('');
      setUser(res.user);
      await Promise.all([refreshAuth(), refreshAppConfig()]);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal mendaftar akun. Silakan coba lagi.');
    } finally {
      setBusy(false);
    }
  };

  const currentServerId =
    getCurrentBridgeServerId() ?? activeIframeServer?.id ?? getCurrentHostServerId();
  const isHomeServerActive = !currentServerId || currentServerId === 'home';

  const handleSelectServer = (srv: MasterFxServerItem | null) => {
    setIsServerMenuOpen(false);
    setErrorMsg(null);
    requestSwitchServer(srv);
  };

  const inputCls =
    'w-full h-11 px-3.5 rounded-xl text-sm bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:border-[#ea580c] dark:focus:border-[#fb923c] transition-colors outline-none';
  const labelCls = 'block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1.5';

  return (
    <div className="w-full h-full min-h-screen bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] font-['Plus_Jakarta_Sans',sans-serif] relative overflow-y-auto flex flex-col">
      <div className="fixed inset-0 pointer-events-none opacity-40 editorial-halftone z-0" />
      <div className="fixed inset-0 pointer-events-none opacity-15 editorial-ledger-lines z-0" />

      {!isPwaApp && (
        <div
          className="sticky top-0 z-20 shrink-0 w-full px-3 sm:px-6 pb-2 bg-[#ffffff]/90 dark:bg-[#131722]/90 backdrop-blur-md"
          style={{ paddingTop: 'max(12px, env(safe-area-inset-top, 12px))' }}
        >
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setView('landing');
            }}
            className="h-10 px-3.5 rounded-full fintech-capsule text-xs font-bold text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Kembali</span>
          </button>
        </div>
      )}

      <div
        className={`relative z-10 flex-1 flex flex-col items-center justify-center px-4 pb-8 sm:px-6 ${isPwaApp ? 'pt-8' : 'pt-2'}`}
        style={isPwaApp ? { paddingTop: 'max(32px, env(safe-area-inset-top, 32px))' } : undefined}
      >
        <div className="w-full max-w-[440px] space-y-5">
          {/* Brand Heading */}
          <div className="flex flex-col items-center text-center gap-2.5">
            <div className="w-14 h-14 rounded-2xl fintech-card flex items-center justify-center p-2">
              <img
                src="/assets/images/mfx_logo_transparent.png"
                alt="MasterFX"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight">
                {tab === 'register' ? 'Daftar Akun MasterFX' : 'Masuk ke MasterFX'}
              </h1>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                {tab === 'register'
                  ? 'Buat akun untuk mengakses terminal chart, sinyal & komunitas.'
                  : 'Masuk dengan akun Anda untuk membuka aplikasi MasterFX.'}
              </p>
            </div>
          </div>

          {/* Auth Card */}
          <div className="fintech-card rounded-3xl p-5 sm:p-6 space-y-4">
            {allowRegistration && (
              <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-neutral-100 dark:bg-[#1e222d] border border-neutral-200/70 dark:border-[#2a2e39]">
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setErrorMsg(null);
                  }}
                  className={`h-9 rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    tab === 'login'
                      ? 'bg-white dark:bg-[#131722] text-[#131722] dark:text-white shadow-sm'
                      : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                  }`}
                >
                  Masuk
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('register');
                    setErrorMsg(null);
                  }}
                  className={`h-9 rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                    tab === 'register'
                      ? 'bg-white dark:bg-[#131722] text-[#131722] dark:text-white shadow-sm'
                      : 'text-neutral-500 dark:text-neutral-400 hover:text-neutral-800 dark:hover:text-neutral-200'
                  }`}
                >
                  Daftar
                </button>
              </div>
            )}

            {errorMsg && (
              <div
                role="alert"
                className="px-3.5 py-2.5 rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs font-medium text-red-700 dark:text-red-300"
              >
                {errorMsg}
              </div>
            )}

            {tab === 'login' ? (
              <form onSubmit={handleLogin} className="space-y-3.5">
                <div>
                  <label htmlFor="gate_login_identifier" className={labelCls}>
                    Email atau Username
                  </label>
                  <input
                    id="gate_login_identifier"
                    type="text"
                    autoComplete="username"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="nama@email.com atau username"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="gate_login_password" className={labelCls}>
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="gate_login_password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Masukkan password Anda"
                      className={`${inputCls} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((p) => !p)}
                      aria-label={showPassword ? 'Sembunyikan password' : 'Tampilkan password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div className="flex items-center gap-2 pt-0.5">
                  <button
                    type="submit"
                    disabled={busy}
                    className="flex-1 min-w-0 h-11 px-4 rounded-full fintech-pill-primary text-[13px] sm:text-sm font-black tracking-wide transition-colors disabled:opacity-60 cursor-pointer whitespace-nowrap"
                  >
                    {busy ? 'Memproses...' : 'Masuk Sekarang'}
                  </button>

                  <div ref={serverMenuRef} className="relative shrink-0">
                    <button
                      type="button"
                      id="btn_auth_switch_server"
                      aria-haspopup="menu"
                      aria-expanded={isServerMenuOpen}
                      onClick={() => setIsServerMenuOpen((prev) => !prev)}
                      className={`h-11 px-3 sm:px-3.5 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors active:scale-95 ${
                        isServerMenuOpen
                          ? 'border-[#ea580c] bg-neutral-100/90 dark:bg-white/[0.08] text-[#ea580c] dark:text-[#fb923c]'
                          : 'border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#1e222d] text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/60 hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                      }`}
                    >
                      <Server className="w-3.5 h-3.5 shrink-0" />
                      <span>Ganti Server</span>
                      <ChevronDown
                        className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
                          isServerMenuOpen ? 'rotate-180' : ''
                        }`}
                      />
                    </button>

                    {isServerMenuOpen && (
                      <div
                        role="menu"
                        aria-label="Pilih Server MasterFX"
                        className="absolute right-0 top-full mt-2 z-30 w-60 max-w-[calc(100vw-48px)] rounded-2xl border border-neutral-200 dark:border-[#2a2e39] bg-white dark:bg-[#1c202a] shadow-xl p-3 space-y-3"
                      >
                        <div className="grid grid-cols-4 gap-2.5 place-items-center">
                          {MASTERFX_SERVERS.map((srv) => {
                            const isActive = currentServerId === srv.id;
                            const serverNumber =
                              srv.label.match(/\d+/)?.[0] ||
                              srv.id.replace(/\D+/g, '') ||
                              srv.label;

                            return (
                              <button
                                key={srv.id}
                                type="button"
                                role="menuitemradio"
                                aria-label={srv.label}
                                aria-checked={isActive}
                                title={srv.label}
                                onClick={() => handleSelectServer(srv)}
                                className={`w-11 h-11 aspect-square rounded-full border flex items-center justify-center transition-colors cursor-pointer active:scale-95 ${
                                  isActive
                                    ? 'border-[#ea580c] bg-[#ea580c] text-white'
                                    : 'border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#131722]/60 text-neutral-700 dark:text-neutral-200 hover:border-[#ea580c] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                                }`}
                              >
                                <span className="text-base font-bold font-mono-num leading-none">
                                  {serverNumber}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          role="menuitemradio"
                          aria-checked={isHomeServerActive}
                          onClick={() => handleSelectServer(null)}
                          className={`w-full h-9 rounded-full border text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                            isHomeServerActive
                              ? 'border-[#ea580c]/40 bg-neutral-100/90 dark:bg-white/[0.08] text-[#ea580c] dark:text-[#fb923c]'
                              : 'border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#131722]/60 text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                          }`}
                        >
                          <Home className="w-3.5 h-3.5 shrink-0" />
                          <span>Home</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Compact animated pointer hint under Ganti Server */}
                <AnimatePresence>
                  {!isServerMenuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -2 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -2 }}
                      transition={{ duration: 0.18 }}
                      className="flex justify-end -mt-1 pr-1"
                    >
                      <button
                        type="button"
                        onClick={() => setIsServerMenuOpen(true)}
                        className="group inline-flex flex-col items-center gap-0.5 text-neutral-500 dark:text-neutral-400 hover:text-[#ea580c] dark:hover:text-[#fb923c] transition-colors cursor-pointer"
                      >
                        <motion.span
                          animate={{ y: [0, -3.5, 0] }}
                          transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                          aria-hidden="true"
                          className="text-[#ea580c] dark:text-[#fb923c] leading-none"
                        >
                          <ArrowUp className="w-3 h-3 stroke-[2.5]" />
                        </motion.span>
                        <span className="text-[10px] font-medium tracking-tight leading-none whitespace-nowrap">
                          Susah login? Ganti server
                        </span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </form>
            ) : (
              <form onSubmit={handleRegister} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="gate_reg_name" className={labelCls}>
                      Nama Lengkap
                    </label>
                    <input
                      id="gate_reg_name"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Nama Anda"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="gate_reg_username" className={labelCls}>
                      Username
                    </label>
                    <input
                      id="gate_reg_username"
                      type="text"
                      required
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="contoh_trader"
                      className={inputCls}
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="gate_reg_email" className={labelCls}>
                    Email
                  </label>
                  <input
                    id="gate_reg_email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@domain.com"
                    className={inputCls}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="gate_reg_password" className={labelCls}>
                      Password
                    </label>
                    <input
                      id="gate_reg_password"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      minLength={8}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min. 8 karakter"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="gate_reg_confirm" className={labelCls}>
                      Konfirmasi Password
                    </label>
                    <input
                      id="gate_reg_confirm"
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      minLength={8}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Ulangi password"
                      className={inputCls}
                    />
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={showPassword}
                    onChange={(e) => setShowPassword(e.target.checked)}
                    className="rounded border-neutral-300 dark:border-[#2a2e39] accent-[#ea580c]"
                  />
                  Tampilkan password
                </label>

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-11 rounded-full fintech-pill-primary text-sm font-black tracking-wide transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {busy ? 'Menyimpan...' : 'Daftar Akun Baru'}
                </button>
              </form>
            )}
          </div>

          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 text-center flex items-center justify-center gap-1.5">
            <Lock className="w-3 h-3 shrink-0" />
            <span>Akses aplikasi dilindungi autentikasi akun MasterFX</span>
          </p>
        </div>
      </div>

      {!isRunningInHostBridgeIframe() && (
        <ServerIframeOverlay
          activeServer={activeIframeServer}
          preloadServer={preloadingIframeServer}
        />
      )}
    </div>
  );
};
