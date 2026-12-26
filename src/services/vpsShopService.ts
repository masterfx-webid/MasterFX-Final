import { getAuthMemoryToken } from './authService';
import { isRunningInHostBridgeIframe } from './serverBridgeService';
import type {
  CreateVpsOrderInput,
  UpdateVpsShopAdminConfigInput,
  VpsShopAdminConfig,
  VpsShopCatalogResponse,
  VpsShopOrder,
} from '../types/vpsShop';

interface ApiEnvelope<T> {
  status: 'success' | 'error';
  code?: string;
  message?: string;
  data?: T;
}

const VPS_SHOP_RETRY_DELAYS_MS = [160, 380];

async function vpsShopRequest<T>(
  path: string,
  init: RequestInit = {},
  options?: { retryable?: boolean }
): Promise<T> {
  const headers = new Headers(init.headers || {});
  headers.set('X-Requested-With', 'MasterFX');
  if (isRunningInHostBridgeIframe()) {
    headers.set('X-MFX-Bridge', '1');
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getAuthMemoryToken();
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const method = (init.method || 'GET').toUpperCase();
  const canRetry =
    typeof options?.retryable === 'boolean'
      ? options.retryable
      : method === 'GET' || method === 'HEAD' || method === 'PUT' || method === 'DELETE';
  const maxAttempts = canRetry ? VPS_SHOP_RETRY_DELAYS_MS.length + 1 : 1;

  let res: Response | null = null;
  let payload: ApiEnvelope<T> | null = null;
  let lastFetchError: unknown = null;

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      res = await fetch(path, {
        ...init,
        headers,
        credentials: 'include',
        cache: 'no-store',
      });
      lastFetchError = null;
    } catch (err) {
      lastFetchError = err;
      if (canRetry && attempt + 1 < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, VPS_SHOP_RETRY_DELAYS_MS[attempt]));
        continue;
      }
      throw err;
    }

    try {
      payload = (await res.json()) as ApiEnvelope<T>;
    } catch {
      payload = null;
    }

    if (
      canRetry &&
      (res.status === 502 || res.status === 503 || res.status === 504) &&
      attempt + 1 < maxAttempts
    ) {
      await new Promise((resolve) => setTimeout(resolve, VPS_SHOP_RETRY_DELAYS_MS[attempt]));
      continue;
    }
    break;
  }

  if (lastFetchError) {
    throw lastFetchError;
  }

  if (!res || !res.ok || !payload || payload.status === 'error') {
    const statusCode = res?.status ?? 0;
    const err = new Error(payload?.message || `Permintaan gagal (${statusCode}).`) as Error & {
      code?: string;
      status?: number;
    };
    if (payload?.code) err.code = payload.code;
    err.status = statusCode;
    throw err;
  }

  return (payload.data as T) ?? ({} as T);
}

export function formatIdr(amount: number): string {
  return `Rp ${Math.max(0, Math.round(amount)).toLocaleString('id-ID')}`;
}

export function formatRamLabel(ramMb: number): string {
  if (ramMb >= 1024) {
    const gb = ramMb / 1024;
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} GB`;
  }
  return `${ramMb} MB`;
}

export function isSafeQrImageUrl(url?: string | null): boolean {
  if (!url) return false;
  if (url.startsWith('/api/payqris/qr/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === 'payqris.id';
  } catch {
    return false;
  }
}

export const vpsShopApi = {
  getCatalog(options?: { refresh?: boolean; includeAll?: boolean }): Promise<VpsShopCatalogResponse> {
    const qs = new URLSearchParams();
    if (options?.refresh) qs.set('refresh', '1');
    if (options?.includeAll) qs.set('includeAll', '1');
    const q = qs.toString();
    return vpsShopRequest<VpsShopCatalogResponse>(`/api/vps-shop/catalog${q ? `?${q}` : ''}`);
  },

  suggestName(): Promise<{
    baseName: string;
    suggestedName: string;
    isBaseTaken: boolean;
    suggestions: string[];
  }> {
    return vpsShopRequest('/api/vps-shop/suggest-name');
  },

  listMyOrders(): Promise<{ orders: VpsShopOrder[] }> {
    return vpsShopRequest('/api/vps-shop/orders');
  },

  createOrder(input: CreateVpsOrderInput): Promise<{ order: VpsShopOrder }> {
    return vpsShopRequest('/api/vps-shop/orders', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getOrder(orderId: string): Promise<{ order: VpsShopOrder }> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}`);
  },

  cancelOrder(orderId: string): Promise<{ order: VpsShopOrder }> {
    return vpsShopRequest(
      `/api/vps-shop/orders/${encodeURIComponent(orderId)}/cancel`,
      { method: 'POST' },
      { retryable: true }
    );
  },

  provisionOrder(orderId: string, password?: string): Promise<{ order: VpsShopOrder }> {
    return vpsShopRequest(
      `/api/vps-shop/orders/${encodeURIComponent(orderId)}/provision`,
      {
        method: 'POST',
        body: password ? JSON.stringify({ password }) : undefined,
      },
      { retryable: false }
    );
  },

  refreshVps(orderId: string): Promise<{ order: VpsShopOrder }> {
    return vpsShopRequest(
      `/api/vps-shop/orders/${encodeURIComponent(orderId)}/refresh-vps`,
      { method: 'POST' },
      { retryable: true }
    );
  },
};

export const adminVpsShopApi = {
  getConfig(): Promise<{ config: VpsShopAdminConfig }> {
    return vpsShopRequest('/api/admin/vps-shop/config');
  },

  updateConfig(input: UpdateVpsShopAdminConfigInput): Promise<{ config: VpsShopAdminConfig }> {
    return vpsShopRequest('/api/admin/vps-shop/config', {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  testTokenKoding(): Promise<{ ok: boolean; activeVpsCount: number; message: string }> {
    return vpsShopRequest('/api/admin/vps-shop/test-tokenkoding', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  testPayqris(): Promise<{ ok: boolean; message: string }> {
    return vpsShopRequest('/api/admin/vps-shop/test-payqris', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  listOrders(): Promise<{ orders: VpsShopOrder[] }> {
    return vpsShopRequest('/api/admin/vps-shop/orders');
  },

  syncOrder(orderId: string): Promise<{ order: VpsShopOrder }> {
    return vpsShopRequest(
      `/api/admin/vps-shop/orders/${encodeURIComponent(orderId)}/sync`,
      { method: 'POST' },
      { retryable: true }
    );
  },

  provisionOrder(orderId: string, password?: string): Promise<{ order: VpsShopOrder }> {
    return vpsShopRequest(
      `/api/admin/vps-shop/orders/${encodeURIComponent(orderId)}/provision`,
      {
        method: 'POST',
        body: password ? JSON.stringify({ password }) : undefined,
      },
      { retryable: false }
    );
  },
};
