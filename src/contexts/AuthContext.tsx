import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { authApi, getAuthMemoryToken, setAuthMemoryToken } from '../services/authService';
import {
  hydrateUserStateForLogin,
  stopAndFlushUserStateOnLogout,
} from '../services/userStateSync';
import {
  isRunningInHostBridgeIframe,
  notifyChildAuthLogoutToHost,
  subscribeBridgeAuthLogout,
  subscribeBridgeAuthToken,
} from '../services/serverBridgeService';
import {
  DEFAULT_APP_SETTINGS,
  isAdminRole,
  type AuthUser,
  type PublicAppConfig,
} from '../types/auth';

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  isStateReady: boolean;
  needsAdminSetup: boolean;
  allowRegistration: boolean;
  dbEngine: 'postgres';
  dbConnected: boolean;
  dbError: string | null;
  isAdmin: boolean;
  appConfig: PublicAppConfig;
  refreshAuth: () => Promise<void>;
  refreshAppConfig: () => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<AuthUser | null>>;
  logout: () => Promise<void>;
}

const DEFAULT_PUBLIC_CONFIG: PublicAppConfig = {
  brand: DEFAULT_APP_SETTINGS.brand,
  maintenance: DEFAULT_APP_SETTINGS.maintenance,
  menus: DEFAULT_APP_SETTINGS.menus,
  allowRegistration: true,
  allowGuestChartAccess: false,
  announcements: [],
  needsAdminSetup: false,
};

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const userRef = useRef<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hydratedUserId, setHydratedUserId] = useState<string | null>(null);
  const hydratingUserIdRef = useRef<string | null>(null);
  const lastVisibilityCheckMsRef = useRef<number>(0);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [allowRegistration, setAllowRegistration] = useState(true);
  const [dbEngine, setDbEngine] = useState<'postgres'>('postgres');
  const [dbConnected, setDbConnected] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [appConfig, setAppConfig] = useState<PublicAppConfig>(DEFAULT_PUBLIC_CONFIG);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const ensureUserStateHydrated = useCallback(async (targetUser: AuthUser | null) => {
    if (!targetUser?.id) {
      hydratingUserIdRef.current = null;
      setHydratedUserId(null);
      return;
    }
    if (hydratingUserIdRef.current === targetUser.id) return;
    hydratingUserIdRef.current = targetUser.id;
    try {
      await hydrateUserStateForLogin(targetUser.id);
    } catch {
      // non-fatal, still allow app to open
    } finally {
      if (hydratingUserIdRef.current === targetUser.id) {
        setHydratedUserId(targetUser.id);
      }
    }
  }, []);

  const refreshAppConfig = useCallback(async () => {
    try {
      const cfg = await authApi.getPublicConfig();
      setAppConfig(cfg);
      setAllowRegistration(cfg.allowRegistration);
      setNeedsAdminSetup(cfg.needsAdminSetup);
    } catch {
      // keep existing config on transient network error
    }
  }, []);

  const refreshAuth = useCallback(async (opts?: { retryOnFailure?: boolean; confirmBeforeLogout?: boolean }) => {
    const attempt = async () => {
      const status = await authApi.getStatus();
      setDbEngine(status.dbEngine);
      setDbConnected(true);
      setDbError(null);

      // Never kick the user out or flip auth options on a transient backend/DB blip
      if (status.sessionCheckError) {
        if (!opts?.retryOnFailure) {
          setTimeout(() => {
            void refreshAuth({ retryOnFailure: true, confirmBeforeLogout: true });
          }, 1500);
        }
        return;
      }

      setNeedsAdminSetup(status.needsAdminSetup);
      setAllowRegistration(status.allowRegistration);

      if (status.user) {
        await ensureUserStateHydrated(status.user);
        setUser(status.user);
        return;
      }

      // When a user is already logged in, double-check once before clearing session
      // to avoid false logouts from cold starts, isolate switches, or brief DB blips.
      if (opts?.confirmBeforeLogout && userRef.current) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        const confirmStatus = await authApi.getStatus();
        if (confirmStatus.sessionCheckError) {
          return;
        }
        if (confirmStatus.user) {
          await ensureUserStateHydrated(confirmStatus.user);
          setUser(confirmStatus.user);
          return;
        }
      }

      hydratingUserIdRef.current = null;
      setHydratedUserId(null);
      setUser(null);
    };
    try {
      await attempt();
    } catch {
      if (opts?.retryOnFailure) {
        await new Promise((resolve) => setTimeout(resolve, 350));
        try {
          await attempt();
        } catch {
          // keep existing user state on transient network/5xx error
        }
      }
    } finally {
      setIsLoading(false);
    }
  }, [ensureUserStateHydrated]);

  useEffect(() => {
    void refreshAuth({ retryOnFailure: true });
    void refreshAppConfig();
  }, [refreshAuth, refreshAppConfig]);

  // Warm in-memory bridge token on the host origin so server switches hand off the session immediately
  useEffect(() => {
    if (!user?.id || isRunningInHostBridgeIframe()) return;
    if (getAuthMemoryToken()) return;
    void authApi.getBridgeToken().catch(() => {});
  }, [user?.id]);

  // React to auth session handed off from the trusted parent host or a sibling server iframe
  useEffect(() => {
    const unsubToken = subscribeBridgeAuthToken((token) => {
      if (!token || token.length < 20) return;
      setAuthMemoryToken(token);
      void (async () => {
        try {
          const exchanged = await authApi.exchangeBridgeToken(token);
          if (exchanged.user) {
            await ensureUserStateHydrated(exchanged.user);
            setUser(exchanged.user);
            setIsLoading(false);
            return;
          }
        } catch {
          // Fall back to regular status check using in-memory Bearer token
        }
        await refreshAuth({ retryOnFailure: true });
      })();
    });

    const unsubLogout = subscribeBridgeAuthLogout(() => {
      void (async () => {
        await stopAndFlushUserStateOnLogout();
        try {
          await authApi.logout();
        } catch {
          // ignore network error during relayed logout
        }
        setAuthMemoryToken(null);
        hydratingUserIdRef.current = null;
        setHydratedUserId(null);
        userRef.current = null;
        setUser(null);
      })();
    });

    return () => {
      unsubToken();
      unsubLogout();
    };
  }, [ensureUserStateHydrated, refreshAuth]);

  // Also hydrate immediately if setUser(res.user) is called directly by login/register form
  useEffect(() => {
    if (user?.id && hydratedUserId !== user.id) {
      void ensureUserStateHydrated(user);
    } else if (!user?.id && hydratedUserId !== null) {
      hydratingUserIdRef.current = null;
      setHydratedUserId(null);
    }
  }, [user, hydratedUserId, ensureUserStateHydrated]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const MIN_VISIBILITY_CHECK_MS = 30_000;
    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastVisibilityCheckMsRef.current < MIN_VISIBILITY_CHECK_MS) return;
      lastVisibilityCheckMsRef.current = now;
      void refreshAuth({ retryOnFailure: true, confirmBeforeLogout: true });
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [refreshAuth]);

  const logout = useCallback(async () => {
    await stopAndFlushUserStateOnLogout();
    await authApi.logout();
    notifyChildAuthLogoutToHost();
    hydratingUserIdRef.current = null;
    setHydratedUserId(null);
    userRef.current = null;
    setUser(null);
    await refreshAuth();
  }, [refreshAuth]);

  const value: AuthContextValue = {
    user,
    isLoading,
    isStateReady: Boolean(user && hydratedUserId === user.id),
    needsAdminSetup,
    allowRegistration,
    dbEngine,
    dbConnected,
    dbError,
    isAdmin: Boolean(user && isAdminRole(user.role)),
    appConfig,
    refreshAuth,
    refreshAppConfig,
    setUser,
    logout,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
