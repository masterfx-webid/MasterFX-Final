import type {
  AdminOverviewStats,
  AdminSessionRow,
  AppAnnouncement,
  AppPlatformSettings,
  AuditLogEntry,
  AuthUser,
  DatabaseStatusInfo,
  PublicAppConfig,
  UserRole,
  UserStatus,
} from '../types/auth';

import {
  getBridgeAuthTokenInMemory,
  isRunningInHostBridgeIframe,
  notifyChildAuthLoginToHost,
  setBridgeAuthTokenInMemory,
} from './serverBridgeService';

// Session token is kept strictly in memory (never written to localStorage/sessionStorage).
let memoryBearerToken: string | null = null;

export function setAuthMemoryToken(token: string | null): void {
  memoryBearerToken = token && token.length > 0 ? token : null;
  setBridgeAuthTokenInMemory(memoryBearerToken);
}

export function getAuthMemoryToken(): string | null {
  if (!memoryBearerToken) {
    const bridged = getBridgeAuthTokenInMemory();
    if (bridged && bridged.length >= 20) {
      memoryBearerToken = bridged;
    }
  }
  return memoryBearerToken;
}

interface ApiEnvelope<T> {
  status: 'success' | 'error';
  message?: string;
  data?: T;
}

interface ApiRequestOptions extends RequestInit {
  timeoutMs?: number;
  allowRetry?: boolean;
}

async function apiRequest<T>(path: string, init: ApiRequestOptions = {}): Promise<T> {
  const { timeoutMs, allowRetry, ...fetchInit } = init;
  const headers = new Headers(fetchInit.headers || {});
  headers.set('X-Requested-With', 'MasterFX');
  if (isRunningInHostBridgeIframe()) {
    headers.set('X-MFX-Bridge', '1');
  }
  if (fetchInit.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const activeToken = getAuthMemoryToken();
  if (activeToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${activeToken}`);
  }

  const method = (fetchInit.method || 'GET').toUpperCase();
  const maxAttempts = allowRetry === false ? 1 : method === 'GET' ? 3 : 2;
  const effectiveTimeoutMs = timeoutMs ?? (method === 'GET' ? 12_000 : 15_000);

  let res: Response | null = null;
  let payload: ApiEnvelope<T> | null = null;
  let lastFetchError: unknown = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(() => controller.abort(), effectiveTimeoutMs)
      : null;
    let timedOut = false;

    try {
      res = await fetch(path, {
        ...fetchInit,
        headers,
        credentials: 'include',
        cache: 'no-store',
        signal: fetchInit.signal ?? controller?.signal,
      });
      lastFetchError = null;
    } catch (err: any) {
      if (err?.name === 'AbortError' && !fetchInit.signal?.aborted) {
        timedOut = true;
        lastFetchError = new Error(
          'Koneksi ke server melebihi batas waktu. Periksa jaringan Anda lalu coba lagi.'
        );
      } else {
        lastFetchError = err;
      }
      if (!timedOut && method === 'GET' && attempt + 1 < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 150 + attempt * 200));
        continue;
      }
      throw lastFetchError;
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }

    try {
      payload = (await res.json()) as ApiEnvelope<T>;
    } catch {
      payload = null;
    }

    if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt + 1 < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, 150 + attempt * 200));
      continue;
    }
    break;
  }

  if (lastFetchError) {
    throw lastFetchError;
  }

  if (!res || !res.ok || !payload || payload.status === 'error') {
    const statusCode = res?.status ?? 0;
    const defaultMsg =
      statusCode === 503
        ? 'Permintaan belum dapat diproses. Silakan coba lagi.'
        : `Permintaan gagal (${statusCode}).`;
    throw new Error(payload?.message || defaultMsg);
  }

  return (payload.data as T) ?? ({} as T);
}

export const authApi = {
  async getPublicConfig(): Promise<PublicAppConfig> {
    return apiRequest<PublicAppConfig>('/api/app-config');
  },

  async getStatus(): Promise<{
    needsAdminSetup: boolean;
    allowRegistration: boolean;
    dbEngine: 'mysql';
    dbError?: string | null;
    dbConnected: boolean;
    authenticated: boolean;
    sessionCheckError?: boolean;
    user: AuthUser | null;
  }> {
    return apiRequest('/api/auth/status');
  },

  async bootstrapAdmin(input: {
    fullName: string;
    username: string;
    email: string;
    password: string;
  }): Promise<{ user: AuthUser; token: string; expiresAt: string }> {
    const data = await apiRequest<{ user: AuthUser; token: string; expiresAt: string }>(
      '/api/auth/bootstrap-admin',
      { method: 'POST', body: JSON.stringify(input), timeoutMs: 18_000, allowRetry: false }
    );
    if (data.token) setAuthMemoryToken(data.token);
    return data;
  },

  async register(input: {
    fullName: string;
    username: string;
    email: string;
    password: string;
  }): Promise<{ user: AuthUser; token: string; expiresAt: string }> {
    const data = await apiRequest<{ user: AuthUser; token: string; expiresAt: string }>(
      '/api/auth/register',
      { method: 'POST', body: JSON.stringify(input), timeoutMs: 18_000, allowRetry: false }
    );
    if (data.token) {
      setAuthMemoryToken(data.token);
      notifyChildAuthLoginToHost(data.token);
    }
    return data;
  },

  async login(input: {
    identifier: string;
    password: string;
  }): Promise<{ user: AuthUser; token: string; expiresAt: string }> {
    const data = await apiRequest<{ user: AuthUser; token: string; expiresAt: string }>(
      '/api/auth/login',
      { method: 'POST', body: JSON.stringify(input), timeoutMs: 15_000, allowRetry: true }
    );
    if (data.token) {
      setAuthMemoryToken(data.token);
      notifyChildAuthLoginToHost(data.token);
    }
    return data;
  },

  async getBridgeToken(): Promise<{ user: AuthUser; token: string; expiresAt: string }> {
    const data = await apiRequest<{ user: AuthUser; token: string; expiresAt: string }>(
      '/api/auth/bridge-token',
      { method: 'POST' }
    );
    if (data.token) {
      setAuthMemoryToken(data.token);
    }
    return data;
  },

  async exchangeBridgeToken(
    token: string
  ): Promise<{ user: AuthUser; token: string; expiresAt: string }> {
    const data = await apiRequest<{ user: AuthUser; token: string; expiresAt: string }>(
      '/api/auth/bridge-exchange',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );
    if (data.token) {
      setAuthMemoryToken(data.token);
    }
    return data;
  },

  async logout(): Promise<void> {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      setAuthMemoryToken(null);
    }
  },

  async updateProfile(patch: {
    fullName?: string;
    bio?: string | null;
    avatarUrl?: string | null;
  }): Promise<{ user: AuthUser }> {
    return apiRequest('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  async changePassword(input: {
    currentPassword: string;
    newPassword: string;
  }): Promise<{ ok: boolean }> {
    return apiRequest('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
};

export const adminApi = {
  getOverview(): Promise<AdminOverviewStats> {
    return apiRequest<AdminOverviewStats>('/api/admin/overview');
  },

  listUsers(params: {
    search?: string;
    role?: string;
    status?: string;
    page?: number;
    pageSize?: number;
  }): Promise<{ users: AuthUser[]; total: number; page: number; pageSize: number }> {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.role) qs.set('role', params.role);
    if (params.status) qs.set('status', params.status);
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    return apiRequest(`/api/admin/users?${qs.toString()}`);
  },

  createUser(input: {
    fullName: string;
    username: string;
    email: string;
    password: string;
    role: UserRole;
    status: UserStatus;
    bio?: string;
    emailVerified?: boolean;
  }): Promise<{ user: AuthUser }> {
    return apiRequest('/api/admin/users', { method: 'POST', body: JSON.stringify(input) });
  },

  updateUser(
    id: string,
    patch: Partial<{
      fullName: string;
      username: string;
      email: string;
      password: string;
      role: UserRole;
      status: UserStatus;
      bio: string | null;
      emailVerified: boolean;
    }>
  ): Promise<{ user: AuthUser }> {
    return apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteUser(id: string): Promise<{ deleted: boolean }> {
    return apiRequest(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  revokeUserSessions(id: string): Promise<{ revokedCount: number }> {
    return apiRequest(`/api/admin/users/${encodeURIComponent(id)}/revoke-sessions`, {
      method: 'POST',
    });
  },

  listSessions(): Promise<{ sessions: AdminSessionRow[] }> {
    return apiRequest('/api/admin/sessions');
  },

  revokeSession(tokenPrefix: string): Promise<{ revoked: boolean }> {
    return apiRequest('/api/admin/sessions/revoke', {
      method: 'POST',
      body: JSON.stringify({ tokenPrefix }),
    });
  },

  getSettings(): Promise<{ settings: AppPlatformSettings }> {
    return apiRequest('/api/admin/settings');
  },

  updateSettings(settings: AppPlatformSettings): Promise<{ settings: AppPlatformSettings }> {
    return apiRequest('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({ settings }),
    });
  },

  listAnnouncements(): Promise<{ announcements: AppAnnouncement[] }> {
    return apiRequest('/api/admin/announcements');
  },

  createAnnouncement(input: {
    title: string;
    body: string;
    level: AppAnnouncement['level'];
    targetRole: AppAnnouncement['targetRole'];
    isActive: boolean;
  }): Promise<{ announcement: AppAnnouncement }> {
    return apiRequest('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateAnnouncement(
    id: string,
    patch: Partial<Pick<AppAnnouncement, 'title' | 'body' | 'level' | 'targetRole' | 'isActive'>>
  ): Promise<{ announcement: AppAnnouncement }> {
    return apiRequest(`/api/admin/announcements/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteAnnouncement(id: string): Promise<{ deleted: boolean }> {
    return apiRequest(`/api/admin/announcements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  listAuditLogs(params: { search?: string; action?: string; limit?: number } = {}): Promise<{
    logs: AuditLogEntry[];
  }> {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.action) qs.set('action', params.action);
    if (params.limit) qs.set('limit', String(params.limit));
    return apiRequest(`/api/admin/audit-logs?${qs.toString()}`);
  },

  getDatabaseStatus(): Promise<{ database: DatabaseStatusInfo }> {
    return apiRequest('/api/admin/database/status');
  },

  testDatabase(): Promise<{ database: DatabaseStatusInfo }> {
    return apiRequest('/api/admin/database/test', { method: 'POST' });
  },

  syncDatabaseSchema(): Promise<{ database: DatabaseStatusInfo }> {
    return apiRequest('/api/admin/database/sync', { method: 'POST' });
  },

  getDatabaseSchemaSql(): Promise<{ sql: string }> {
    return apiRequest('/api/admin/database/schema-sql');
  },
};
