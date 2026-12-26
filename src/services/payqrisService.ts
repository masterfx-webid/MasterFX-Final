/**
 * MasterFX PayQRIS Service (Dynamic QRIS Payment Gateway)
 * - Membuat invoice QRIS dinamis langsung dari backend /api/payqris/invoices.
 * - Memantau status pembayaran real-time via /api/payqris/status (polling aman tanpa API key di klien).
 * - Membatalkan invoice PENDING via /api/payqris/invoices/:id/cancel.
 * - Memuat ringkasan saldo dan mutasi donasi mingguan via /api/payqris/summary.
 */

import { getAuthMemoryToken } from './authService';
import { isRunningInHostBridgeIframe } from './serverBridgeService';

export const MIN_DONATION_IDR = 100;
export const MAX_DONATION_IDR = 1_000_000;

export const DONATION_AMOUNT_PRESETS = [
  5_000,
  10_000,
  25_000,
  50_000,
  100_000,
  250_000,
];

export type PayqrisInvoiceStatus =
  | 'PENDING'
  | 'PAID'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'FAILED';

export interface PayqrisInvoice {
  invoiceId: string;
  referenceId: string;
  merchantReferenceId: string | null;
  supporterName: string;
  supporterUsername?: string | null;
  supportMessage: string | null;
  amountIdr: number;
  uniqueCode: number;
  payAmountIdr: number;
  status: PayqrisInvoiceStatus;
  qrisImageUrl: string | null;
  qrProxyUrl: string | null;
  qrisString: string | null;
  createdAt: string;
  expiredAt: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  failureReason: string | null;
}

export interface PayqrisSupportItem {
  orderId: string;
  referenceId: string;
  supporterName: string;
  supporterUsername?: string | null;
  supportMessage: string | null;
  amountIdr: number;
  payAmountIdr: number;
  netAmountIdr: number | null;
  paymentMethod: string;
  updatedAt: string;
}

export interface PayqrisSummaryResponse {
  ok: true;
  provider: 'payqris';
  configured: boolean;
  webhookConfigured: boolean;
  configuredOrigin?: string | null;
  platformOrigin?: string | null;
  period: {
    weekKey: string;
    startIso: string;
    endIso: string;
    label: string;
    timezone: 'Asia/Jakarta';
  };
  totalAmountIdr: number;
  totalNetAmountIdr: number | null;
  transactionCount: number;
  supporterCount: number;
  recentSupports: PayqrisSupportItem[];
  cache: {
    hit: boolean;
    stale: boolean;
    ttlSeconds: number;
    lastSyncedAt: string | null;
    lastWebhookAt: string | null;
    source: 'api+webhook' | 'api' | 'webhook' | 'cache' | 'empty';
  };
  syncWarning: string | null;
}

export function isSafePayqrisQrUrl(url?: string | null): boolean {
  if (!url) return false;
  if (url.startsWith('/api/payqris/qr/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === 'payqris.id';
  } catch {
    return false;
  }
}

const PAYQRIS_RETRY_DELAYS_MS = [160, 380];

function isRetryablePayqrisStatus(status: number): boolean {
  return status === 502 || status === 503 || status === 504;
}

async function fetchPayqrisWithRetry(
  url: string,
  init: RequestInit,
  signal?: AbortSignal
): Promise<{ res: Response; data: any }> {
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= PAYQRIS_RETRY_DELAYS_MS.length; attempt += 1) {
    if (signal?.aborted) {
      throw signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError');
    }
    try {
      const res = await fetch(url, { ...init, signal });
      const data = await res.json().catch(() => null);
      if (isRetryablePayqrisStatus(res.status) && attempt < PAYQRIS_RETRY_DELAYS_MS.length) {
        await new Promise((resolve) => setTimeout(resolve, PAYQRIS_RETRY_DELAYS_MS[attempt]));
        continue;
      }
      return { res, data };
    } catch (err: any) {
      if (err?.name === 'AbortError' || signal?.aborted) throw err;
      lastErr = err;
      if (attempt < PAYQRIS_RETRY_DELAYS_MS.length) {
        await new Promise((resolve) => setTimeout(resolve, PAYQRIS_RETRY_DELAYS_MS[attempt]));
        continue;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Permintaan belum dapat diproses.');
}

export async function fetchPayqrisSummary(
  forceRefresh = false,
  signal?: AbortSignal
): Promise<PayqrisSummaryResponse> {
  const endpoint = forceRefresh
    ? `/api/payqris/summary?period=weekly&refresh=1&_t=${Date.now()}`
    : '/api/payqris/summary?period=weekly';

  const { res, data } = await fetchPayqrisWithRetry(
    endpoint,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    },
    signal
  );

  if (!res.ok || !data || data.ok !== true) {
    throw new Error(data?.error || 'Gagal memuat ringkasan donasi.');
  }
  return data as PayqrisSummaryResponse;
}

export async function createPayqrisInvoice(payload: {
  amount: number;
  supporterName?: string;
  supportMessage?: string;
}): Promise<PayqrisInvoice> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-Requested-With': 'MasterFX',
  };
  if (isRunningInHostBridgeIframe()) {
    headers['X-MFX-Bridge'] = '1';
  }
  const token = getAuthMemoryToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch('/api/payqris/invoices', {
    method: 'POST',
    headers,
    credentials: 'include',
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data || data.ok !== true || !data.invoice) {
    throw new Error(data?.error || 'Gagal membuat invoice pembayaran QRIS.');
  }
  return data.invoice as PayqrisInvoice;
}

export async function fetchPayqrisInvoiceStatus(
  params: { invoiceId?: string; referenceId?: string },
  signal?: AbortSignal
): Promise<PayqrisInvoice> {
  const qs = new URLSearchParams();
  if (params.invoiceId) qs.set('invoiceId', params.invoiceId);
  if (params.referenceId) qs.set('referenceId', params.referenceId);

  const { res, data } = await fetchPayqrisWithRetry(
    `/api/payqris/status?${qs.toString()}`,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    },
    signal
  );

  if (!res.ok || !data || data.ok !== true || !data.invoice) {
    throw new Error(data?.error || 'Gagal memeriksa status invoice QRIS.');
  }
  return data.invoice as PayqrisInvoice;
}

export async function cancelPayqrisInvoice(invoiceId: string): Promise<PayqrisInvoice | null> {
  const { res, data } = await fetchPayqrisWithRetry(
    `/api/payqris/invoices/${encodeURIComponent(invoiceId)}/cancel`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
    }
  );

  if (!res.ok || !data || data.ok !== true) {
    throw new Error(data?.error || 'Gagal membatalkan invoice QRIS.');
  }
  return (data.invoice as PayqrisInvoice) || null;
}

export async function updatePayqrisSupportAttribution(
  invoiceId: string,
  payload: {
    supporterName?: string;
    supporterUsername?: string;
    supportMessage?: string;
  }
): Promise<PayqrisSupportItem> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-Requested-With': 'MasterFX',
  };
  if (isRunningInHostBridgeIframe()) {
    headers['X-MFX-Bridge'] = '1';
  }
  const token = getAuthMemoryToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const { res, data } = await fetchPayqrisWithRetry(
    `/api/admin/payqris/supports/${encodeURIComponent(invoiceId)}`,
    {
      method: 'PATCH',
      headers,
      credentials: 'include',
      body: JSON.stringify(payload),
    }
  );

  if (!res.ok || !data || data.ok !== true || !data.support) {
    throw new Error(data?.error || 'Gagal memperbarui data pendonasi.');
  }
  return data.support as PayqrisSupportItem;
}
