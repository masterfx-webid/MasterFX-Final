import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { authApi } from '../services/authService';
import {
  DEFAULT_APP_SETTINGS,
  isAdminRole,
  type AuthUser,
  type PublicAppConfig,
} from '../types/auth';

interface AuthContextValue {
  user: AuthUser | null;
  isLoading: boolean;
  needsAdminSetup: boolean;
  allowRegistration: boolean;
  dbEngine: 'mysql' | 'local-fallback';
  dbConnected: boolean;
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
  const [isLoading, setIsLoading] = useState(true);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [allowRegistration, setAllowRegistration] = useState(true);
  const [dbEngine, setDbEngine] = useState<'mysql' | 'local-fallback'>('local-fallback');
  const [dbConnected, setDbConnected] = useState(false);
  const [appConfig, setAppConfig] = useState<PublicAppConfig>(DEFAULT_PUBLIC_CONFIG);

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

  const refreshAuth = useCallback(async (opts?: { retryOnFailure?: boolean }) => {
    const attempt = async () => {
      const status = await authApi.getStatus();
      setNeedsAdminSetup(status.needsAdminSetup);
      setAllowRegistration(status.allowRegistration);
      setDbEngine(status.dbEngine);
      setDbConnected(status.dbConnected);
      setUser(status.user);
    };
    try {
      await attempt();
    } catch {
      if (opts?.retryOnFailure) {
        await new Promise((resolve) => setTimeout(resolve, 600));
        try {
          await attempt();
        } catch {
          // keep existing user state on transient network/5xx error
        }
      }
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuth({ retryOnFailure: true });
    void refreshAppConfig();
  }, [refreshAuth, refreshAppConfig]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshAuth();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [refreshAuth]);

  const logout = useCallback(async () => {
    await authApi.logout();
    setUser(null);
    await refreshAuth();
  }, [refreshAuth]);

  const value: AuthContextValue = {
    user,
    isLoading,
    needsAdminSetup,
    allowRegistration,
    dbEngine,
    dbConnected,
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
