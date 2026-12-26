import { getAuthMemoryToken } from './authService';
import { isRunningInHostBridgeIframe } from './serverBridgeService';
import type {
  CreateVpsOrderInput,
  UpdateVpsShopAdminConfigInput,
  VpsAlertsConfig,
  VpsAlertsUpdateInput,
  VpsDomainAddInput,
  VpsDomainAddResponse,
  VpsDomainListResponse,
  VpsEventItem,
  VpsPanelLoginResponse,
  VpsPowerAction,
  VpsPrivateNetworkResponse,
  VpsReinstallInput,
  VpsResourceRange,
  VpsResourcesResponse,
  VpsShopAdminConfig,
  VpsShopCatalogResponse,
  VpsShopOrder,
  VpsSmtpInfoResponse,
  VpsSmtpRequestInput,
} from '../types/vpsShop';

interface ApiEnvelope<T> {
  status: 'success' | 'error';
  code?: string;
  message?: string;
  data?: T;
}

async function vpsShopRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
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

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
    cache: 'no-store',
  });

  let payload: ApiEnvelope<T> | null = null;
  try {
    payload = (await res.json()) as ApiEnvelope<T>;
  } catch {
    payload = null;
  }

  if (!res.ok || !payload || payload.status === 'error') {
    const err = new Error(payload?.message || `Permintaan gagal (${res.status}).`) as Error & {
      code?: string;
      status?: number;
    };
    if (payload?.code) err.code = payload.code;
    err.status = res.status;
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

export interface ParsedNatPortRange {
  /** True when VPS has shared NAT ports rather than dedicated IPv4 */
  isSharedNat: boolean;
  /** Inclusive range start/end when TokenKoding returns [start, end] */
  rangeStart: number | null;
  rangeEnd: number | null;
  /** Total valid non-SSH ports available */
  totalCount: number;
  /** Expanded usable ports (capped for UI chips, excludes sshPort) */
  usablePorts: number[];
  /** Human-readable range label (e.g., "21721–21739") */
  label: string;
}

/**
 * TokenKoding returns `ports` as a 2-element inclusive range `[start, end]`
 * when `shared_ports` is true (e.g. `[21721, 21739]` => 19 forwarded ports).
 */
export function parseNatPortRange(
  rawPorts?: number[] | null,
  sshPort?: number | null,
  sharedPorts?: boolean | null
): ParsedNatPortRange {
  const ssh = Number.isInteger(Number(sshPort)) ? Number(sshPort) : 22;
  const nums = Array.isArray(rawPorts)
    ? rawPorts.map((n) => Math.round(Number(n))).filter((n) => Number.isInteger(n) && n >= 1024 && n <= 65535)
    : [];

  if (sharedPorts === false) {
    return {
      isSharedNat: false,
      rangeStart: null,
      rangeEnd: null,
      totalCount: 0,
      usablePorts: [],
      label: 'Semua port terbuka (IPv4 Dedicated)',
    };
  }

  if (nums.length === 2 && nums[0] < nums[1] && nums[1] - nums[0] <= 500) {
    const start = nums[0];
    const end = nums[1];
    const expanded: number[] = [];
    for (let p = start; p <= end; p++) {
      if (p !== ssh) expanded.push(p);
    }
    return {
      isSharedNat: true,
      rangeStart: start,
      rangeEnd: end,
      totalCount: expanded.length,
      usablePorts: expanded,
      label: `${start}–${end}`,
    };
  }

  const deduped = Array.from(new Set(nums.filter((p) => p !== ssh))).sort((a, b) => a - b);
  return {
    isSharedNat: deduped.length > 0,
    rangeStart: deduped.length > 0 ? deduped[0] : null,
    rangeEnd: deduped.length > 0 ? deduped[deduped.length - 1] : null,
    totalCount: deduped.length,
    usablePorts: deduped,
    label:
      deduped.length === 0
        ? '—'
        : deduped.length === 1
          ? String(deduped[0])
          : `${deduped[0]}–${deduped[deduped.length - 1]}`,
  };
}

export function isPortInNatRange(port: number, range: ParsedNatPortRange, sshPort: number): boolean {
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === sshPort) return false;
  if (!range.isSharedNat || range.usablePorts.length === 0) return true;
  if (range.rangeStart !== null && range.rangeEnd !== null && range.usablePorts.length === range.rangeEnd - range.rangeStart + 1 - (sshPort >= range.rangeStart && sshPort <= range.rangeEnd ? 1 : 0)) {
    return port >= range.rangeStart && port <= range.rangeEnd;
  }
  return range.usablePorts.includes(port);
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
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
    });
  },

  provisionOrder(orderId: string, password?: string): Promise<{ order: VpsShopOrder }> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/provision`, {
      method: 'POST',
      body: password ? JSON.stringify({ password }) : undefined,
    });
  },

  refreshVps(orderId: string): Promise<{ order: VpsShopOrder }> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/refresh-vps`, {
      method: 'POST',
    });
  },

  createConsoleTicket(
    orderId: string
  ): Promise<{ ok: boolean; mode: string; wsPath: string; expiresInSec: number }> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/console-ticket`, {
      method: 'POST',
    });
  },

  bindAgentToken(
    orderId: string,
    input: { agentToken: string; agentPort: number }
  ): Promise<{
    profile: {
      host: string;
      agentPort: number;
      agentToken: string;
      sshPort: number;
      username: string;
      expiresAtMs?: number | null;
      billingCycleDays?: number | null;
    };
    reachableExternally: boolean;
  }> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/bind-agent-token`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  powerAction(orderId: string, action: VpsPowerAction): Promise<{ order: VpsShopOrder; action: VpsPowerAction }> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/power`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
  },

  renameVps(orderId: string, name: string): Promise<{ order: VpsShopOrder }> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/rename`, {
      method: 'PATCH',
      body: JSON.stringify({ name }),
    });
  },

  resetPassword(orderId: string, password: string): Promise<{ ok: boolean; message: string }> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/password`, {
      method: 'POST',
      body: JSON.stringify({ password }),
    });
  },

  reinstallVps(orderId: string, input: VpsReinstallInput): Promise<{ order: VpsShopOrder }> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/reinstall`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  getPanelLogin(orderId: string): Promise<VpsPanelLoginResponse> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/panel-login`);
  },

  getResources(orderId: string, range: VpsResourceRange = '24h'): Promise<VpsResourcesResponse> {
    return vpsShopRequest(
      `/api/vps-shop/orders/${encodeURIComponent(orderId)}/resources?range=${encodeURIComponent(range)}`
    );
  },

  getEvents(orderId: string): Promise<{ events: VpsEventItem[] }> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/events`);
  },

  getAlerts(orderId: string): Promise<VpsAlertsConfig> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/alerts`);
  },

  updateAlerts(orderId: string, input: VpsAlertsUpdateInput): Promise<VpsAlertsConfig> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/alerts`, {
      method: 'PUT',
      body: JSON.stringify(input),
    });
  },

  getDomains(orderId: string): Promise<VpsDomainListResponse> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/domains`);
  },

  addDomain(orderId: string, input: VpsDomainAddInput): Promise<VpsDomainAddResponse> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/domains`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateDomainPort(orderId: string, domain: string, port: number): Promise<VpsDomainListResponse> {
    return vpsShopRequest(
      `/api/vps-shop/orders/${encodeURIComponent(orderId)}/domains/${encodeURIComponent(domain)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ port }),
      }
    );
  },

  deleteDomain(orderId: string, domain: string): Promise<VpsDomainListResponse> {
    return vpsShopRequest(
      `/api/vps-shop/orders/${encodeURIComponent(orderId)}/domains/${encodeURIComponent(domain)}`,
      {
        method: 'DELETE',
      }
    );
  },

  enableSubdomain(orderId: string): Promise<VpsDomainListResponse> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/subdomain`, {
      method: 'POST',
    });
  },

  updateSubdomainPort(orderId: string, port: number): Promise<VpsDomainListResponse> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/subdomain`, {
      method: 'PATCH',
      body: JSON.stringify({ port }),
    });
  },

  disableSubdomain(orderId: string): Promise<VpsDomainListResponse> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/subdomain`, {
      method: 'DELETE',
    });
  },

  getPrivateNetwork(orderId: string): Promise<VpsPrivateNetworkResponse> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/private-network`);
  },

  updatePrivateNetwork(orderId: string, enabled: boolean): Promise<VpsPrivateNetworkResponse> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/private-network`, {
      method: 'PUT',
      body: JSON.stringify({ enabled }),
    });
  },

  getSmtp(orderId: string): Promise<VpsSmtpInfoResponse> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/smtp`);
  },

  requestSmtp(orderId: string, input: VpsSmtpRequestInput): Promise<VpsSmtpInfoResponse> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/smtp`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  cancelSmtp(orderId: string): Promise<VpsSmtpInfoResponse> {
    return vpsShopRequest(`/api/vps-shop/orders/${encodeURIComponent(orderId)}/smtp`, {
      method: 'DELETE',
    });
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
    return vpsShopRequest(`/api/admin/vps-shop/orders/${encodeURIComponent(orderId)}/sync`, {
      method: 'POST',
    });
  },

  provisionOrder(orderId: string, password?: string): Promise<{ order: VpsShopOrder }> {
    return vpsShopRequest(`/api/admin/vps-shop/orders/${encodeURIComponent(orderId)}/provision`, {
      method: 'POST',
      body: password ? JSON.stringify({ password }) : undefined,
    });
  },
};
