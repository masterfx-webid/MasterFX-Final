import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, Eye, EyeOff, Lock } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { authApi } from '../services/authService';
import {
  fetchServerStatuses,
  isServerItemDown,
  pickBestOnlineServer,
  SERVER_STATUS_UPDATED_EVENT,
  type ServerStatusItem,
  type ServerStatusResponse,
} from '../services/cloudflareAnalyticsService';
import {
  getActiveIframeServer,
  getCurrentHostServerId,
  isRunningInHostBridgeIframe,
  MASTERFX_SERVERS,
  type MasterFxServerItem,
  requestSwitchServer,
  setActiveIframeServer,
} from '../services/serverBridgeService';
import { OnboardingLandingPage } from './OnboardingLandingPage';
import { ServerIframeOverlay } from './ServerIframeOverlay';

type AuthGateTab = 'login' | 'register';

function applyStoredThemeToDocument() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  try {
    const raw =
      window.localStorage.getItem('masterfx_settings') ||
      window.localStorage.getItem('masterfx_chart_settings');
    const parsed = raw ? JSON.parse(raw) : null;
    const theme = parsed?.theme || 'light';
    const root = document.documentElement;
    if (theme === 'dark' || theme === 'black') {
      root.classList.add('dark');
      root.classList.remove('light');
      root.setAttribute('data-theme', theme === 'black' ? 'black' : 'dark');
      root.style.colorScheme = 'dark';
      document.body.style.backgroundColor = theme === 'black' ? '#000000' : '#131722';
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

  const [view, setView] = useState<'landing' | 'auth'>('landing');
  const [tab, setTab] = useState<AuthGateTab>('login');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const prevUserIdRef = useRef<string | null>(null);

  // Login form
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register form
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState('Indonesia');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  // Live DB-backed server health state (used to auto-select an online server on login/register)
  const [serverStatuses, setServerStatuses] = useState<ServerStatusItem[]>([]);
  const [autoBridgeServer, setAutoBridgeServer] = useState<MasterFxServerItem | null>(null);

  useEffect(() => {
    applyStoredThemeToDocument();
  }, []);

  useEffect(() => {
    if (user || view !== 'auth') return;
    let active = true;
    fetchServerStatuses(false)
      .then((res) => {
        if (active && Array.isArray(res?.servers)) {
          setServerStatuses(res.servers);
        }
      })
      .catch(() => {});

    const onUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<ServerStatusResponse>)?.detail;
      if (active && detail && Array.isArray(detail.servers)) {
        setServerStatuses(detail.servers);
      }
    };
    window.addEventListener(SERVER_STATUS_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(SERVER_STATUS_UPDATED_EVENT, onUpdated);
    };
  }, [user, view]);

  const computeServerDecision = useCallback((statuses: ServerStatusItem[]) => {
    if (!Array.isArray(statuses) || statuses.length === 0) {
      return {
        mode: 'unknown' as const,
        label: null as string | null,
        targetItem: null as MasterFxServerItem | null,
        shouldClearIframe: false,
      };
    }

    const hostId = getCurrentHostServerId();
    const savedIframe = isRunningInHostBridgeIframe() ? null : getActiveIframeServer();
    const savedStatus = savedIframe
      ? statuses.find((s) => s.serverId === savedIframe.id)
      : undefined;
    const hostStatus = hostId ? statuses.find((s) => s.serverId === hostId) : undefined;

    // 1. Saved iframe server is down -> auto-switch to healthiest online server
    if (savedIframe && isServerItemDown(savedStatus)) {
      const best = pickBestOnlineServer(statuses, [savedIframe.id]);
      if (!best) {
        return { mode: 'all-down' as const, label: 'Semua server sedang down', targetItem: null, shouldClearIframe: false };
      }
      if (best.serverId === 'home' || (hostId && best.serverId === hostId)) {
        return {
          mode: 'auto-switch' as const,
          label: `Otomatis pakai ${best.label}`,
          targetItem: null,
          shouldClearIframe: true,
        };
      }
      const mapped = MASTERFX_SERVERS.find((s) => s.id === best.serverId) || null;
      if (mapped) {
        return {
          mode: 'auto-switch' as const,
          label: `Otomatis pakai ${mapped.label}`,
          targetItem: mapped,
          shouldClearIframe: false,
        };
      }
      return { mode: 'auto-switch' as const, label: `Otomatis pakai ${best.label}`, targetItem: null, shouldClearIframe: true };
    }

    // 2. Saved iframe server is online -> keep it
    if (savedIframe && savedStatus?.status === 'online') {
      return { mode: 'online' as const, label: `${savedIframe.label} · Online`, targetItem: null, shouldClearIframe: false };
    }

    // 3. Running on a production MasterFX host that is down -> auto-switch to healthiest online server
    if (hostId && isServerItemDown(hostStatus)) {
      const best = pickBestOnlineServer(statuses, [hostId]);
      if (!best) {
        return { mode: 'all-down' as const, label: 'Semua server sedang down', targetItem: null, shouldClearIframe: false };
      }
      const mapped = MASTERFX_SERVERS.find((s) => s.id === best.serverId) || null;
      return {
        mode: 'auto-switch' as const,
        label: `Otomatis pakai ${best.label}`,
        targetItem: mapped,
        shouldClearIframe: false,
      };
    }

    // 4. Running on a healthy production host
    if (hostId && hostStatus?.status === 'online') {
      return { mode: 'online' as const, label: `${hostStatus.label} · Online`, targetItem: null, shouldClearIframe: false };
    }

    // 5. Dev/preview host: show best available online server without forcing cross-origin switch
    const best = pickBestOnlineServer(statuses, [], { allowHome: true });
    if (best) {
      return { mode: 'online' as const, label: `Server aktif: ${best.label} · Online`, targetItem: null, shouldClearIframe: false };
    }
    const anyDown = statuses.some((s) => isServerItemDown(s));
    if (anyDown) {
      return { mode: 'all-down' as const, label: 'Semua server sedang down', targetItem: null, shouldClearIframe: false };
    }
    return { mode: 'unknown' as const, label: null, targetItem: null, shouldClearIframe: false };
  }, []);

  const serverDecision = useMemo(
    () => computeServerDecision(serverStatuses),
    [computeServerDecision, serverStatuses]
  );

  const ensureOnlineServerAfterAuth = useCallback(async () => {
    let statuses = serverStatuses;
    if (statuses.length === 0) {
      try {
        const controller = new AbortController();
        const timer = window.setTimeout(() => controller.abort(), 2500);
        const res = await fetchServerStatuses(false, controller.signal);
        window.clearTimeout(timer);
        if (Array.isArray(res?.servers)) {
          statuses = res.servers;
          setServerStatuses(res.servers);
        }
      } catch {
        return;
      }
    }

    const decision = computeServerDecision(statuses);
    if (decision.mode !== 'auto-switch') return;

    if (decision.shouldClearIframe) {
      setActiveIframeServer(null);
      return;
    }
    if (decision.targetItem) {
      requestSwitchServer(decision.targetItem);
    }
  }, [computeServerDecision, serverStatuses]);

  const trySwitchOnAuthFailure = useCallback(
    async (err: unknown): Promise<boolean> => {
      const msg = String((err as any)?.message || '').toLowerCase();
      const isServerUnavailable =
        msg.includes('429') ||
        msg.includes('502') ||
        msg.includes('503') ||
        msg.includes('504') ||
        msg.includes('rate limit') ||
        msg.includes('kredit habis') ||
        msg.includes('failed to fetch') ||
        msg.includes('networkerror');
      if (!isServerUnavailable) return false;

      const hostId = getCurrentHostServerId();
      if (!hostId && isRunningInHostBridgeIframe()) return false;

      let statuses = serverStatuses;
      if (statuses.length === 0) {
        try {
          const res = await fetchServerStatuses(false);
          if (Array.isArray(res?.servers)) statuses = res.servers;
        } catch {
          // ignore, fall back to Server 1..4 below
        }
      }

      const best = pickBestOnlineServer(statuses, hostId ? [hostId] : [], { allowHome: false });
      const fallbackItem =
        (best && MASTERFX_SERVERS.find((s) => s.id === best.serverId)) ||
        MASTERFX_SERVERS.find((s) => s.id !== hostId) ||
        MASTERFX_SERVERS[0];

      if (!fallbackItem) return false;
      setErrorMsg(`Server saat ini sedang down. Mengalihkan ke ${fallbackItem.label}...`);
      if (isRunningInHostBridgeIframe()) {
        requestSwitchServer(fallbackItem);
      } else {
        setAutoBridgeServer(fallbackItem);
        setActiveIframeServer(fallbackItem);
      }
      return true;
    },
    [serverStatuses]
  );

  useEffect(() => {
    if (!allowRegistration && tab === 'register') {
      setTab('login');
    }
  }, [allowRegistration, tab]);

  useEffect(() => {
    const currentId = user?.id || null;
    if (prevUserIdRef.current && !currentId) {
      setView('landing');
      setTab('login');
      setErrorMsg(null);
    }
    prevUserIdRef.current = currentId;
  }, [user]);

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
            {user ? 'Memulihkan pengaturan akun...' : 'Memeriksa sesi akun...'}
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

  if (view === 'landing') {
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
      await ensureOnlineServerAfterAuth();
      setUser(res.user);
      await Promise.all([refreshAuth(), refreshAppConfig()]);
    } catch (err: any) {
      const switched = await trySwitchOnAuthFailure(err);
      if (!switched) {
        setErrorMsg(err?.message || 'Gagal masuk. Periksa email/username dan password Anda.');
      }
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
        phone: phone.trim() || undefined,
        country: country.trim() || undefined,
      });
      setPassword('');
      setConfirmPassword('');
      await ensureOnlineServerAfterAuth();
      setUser(res.user);
      await Promise.all([refreshAuth(), refreshAppConfig()]);
    } catch (err: any) {
      const switched = await trySwitchOnAuthFailure(err);
      if (!switched) {
        setErrorMsg(err?.message || 'Gagal mendaftar akun. Silakan coba lagi.');
      }
    } finally {
      setBusy(false);
    }
  };

  const inputCls =
    'w-full h-11 px-3.5 rounded-xl text-sm bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:border-[#ea580c] dark:focus:border-[#fb923c] transition-colors outline-none';
  const labelCls = 'block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1.5';

  return (
    <div className="w-full h-full min-h-screen bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] font-['Plus_Jakarta_Sans',sans-serif] relative overflow-y-auto flex flex-col">
      <div className="fixed inset-0 pointer-events-none opacity-40 editorial-halftone z-0" />
      <div className="fixed inset-0 pointer-events-none opacity-15 editorial-ledger-lines z-0" />

      <div
        className="fixed top-0 left-0 z-20 px-3 sm:px-6"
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

      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 pt-16 pb-8 sm:px-6">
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

            {serverDecision.label && (
              <div
                className={`px-3 py-2 rounded-2xl border text-[11px] font-semibold flex items-center gap-2 ${
                  serverDecision.mode === 'all-down'
                    ? 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                    : 'border-emerald-200/80 dark:border-emerald-900/50 bg-emerald-50/80 dark:bg-emerald-950/25 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    serverDecision.mode === 'all-down' ? 'bg-red-500' : 'bg-emerald-500'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{serverDecision.label}</span>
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
                <button
                  type="submit"
                  disabled={busy}
                  className="w-full h-11 rounded-full fintech-pill-primary text-sm font-black tracking-wide transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {busy ? 'Memproses...' : 'Masuk Sekarang'}
                </button>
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
                    <label htmlFor="gate_reg_phone" className={labelCls}>
                      WhatsApp (Opsional)
                    </label>
                    <input
                      id="gate_reg_phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+62..."
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="gate_reg_country" className={labelCls}>
                      Negara
                    </label>
                    <input
                      id="gate_reg_country"
                      type="text"
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      placeholder="Indonesia"
                      className={inputCls}
                    />
                  </div>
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
      {autoBridgeServer && !isRunningInHostBridgeIframe() && (
        <ServerIframeOverlay activeServer={autoBridgeServer} preloadServer={null} />
      )}
    </div>
  );
};
