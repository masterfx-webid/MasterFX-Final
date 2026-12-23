/**
 * Trakteer Payment Gateway & Live Summary Client
 *
 * - Tanpa popup embed/modal (#trbtn-overlay-0).
 * - Membuat tautan checkout resmi Trakteer via backend /api/trakteer/checkout.
 * - Memverifikasi dan memuat ringkasan donasi real-time dari /api/trakteer/summary
 *   (terhubung dengan Trakteer Public API & Webhook resmi).
 */

export const TRAKTEER_UNIT_PRICE_IDR = 5000;
export const TRAKTEER_UNIT_NAME = 'Donasi';
export const TRAKTEER_CREATOR_HANDLE = 'master_fx';

export type TrakteerPaymentMethodId =
  | 'qris'
  | 'gopay'
  | 'ovo'
  | 'dana'
  | 'shopeepay'
  | 'linkaja'
  | 'va';

export interface TrakteerPaymentMethodOption {
  id: TrakteerPaymentMethodId;
  label: string;
  desc: string;
}

export const TRAKTEER_PAYMENT_METHODS: TrakteerPaymentMethodOption[] = [
  { id: 'qris', label: 'QRIS', desc: 'Scan semua e-wallet & bank' },
  { id: 'gopay', label: 'GoPay', desc: 'Instan dari aplikasi Gojek' },
  { id: 'ovo', label: 'OVO', desc: 'Saldo OVO' },
  { id: 'dana', label: 'DANA', desc: 'Saldo DANA' },
  { id: 'shopeepay', label: 'ShopeePay', desc: 'Saldo ShopeePay' },
  { id: 'linkaja', label: 'LinkAja', desc: 'Saldo LinkAja' },
  { id: 'va', label: 'Transfer Bank', desc: 'Virtual Account' },
];

export interface TrakteerSupportItem {
  orderId: string;
  supporterName: string;
  supportMessage: string | null;
  quantity: number;
  amountIdr: number;
  netAmountIdr: number | null;
  unitName: string;
  paymentMethod: string | null;
  isGuest: boolean;
  updatedAt: string;
  updatedAtDiffLabel: string | null;
}

export interface TrakteerSummaryResponse {
  ok: true;
  configured: boolean;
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
  currentBalanceIdr: number | null;
  recentSupports: TrakteerSupportItem[];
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

export interface TrakteerCheckoutRequest {
  quantity: number;
  supporterName?: string;
  supportMessage?: string;
  paymentMethod: TrakteerPaymentMethodId;
}

export interface TrakteerCheckoutResponse {
  ok: true;
  creatorHandle: string;
  unitName: string;
  unitPriceIdr: number;
  quantity: number;
  amountIdr: number;
  paymentMethod: TrakteerPaymentMethodId;
  supporterName: string | null;
  supportMessage: string | null;
  checkoutUrl: string;
  verification: {
    apiConfigured: boolean;
    webhookConfigured: boolean;
    mode: 'redirect_and_verify';
  };
  createdAt: string;
}

export function isValidTrakteerCheckoutUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname === 'trakteer.id' &&
      parsed.pathname.startsWith(`/${TRAKTEER_CREATOR_HANDLE}`)
    );
  } catch {
    return false;
  }
}

/**
 * Membuat sesi pembayaran donasi tervalidasi melalui backend /api/trakteer/checkout
 */
export async function createTrakteerCheckout(
  input: TrakteerCheckoutRequest
): Promise<TrakteerCheckoutResponse> {
  const res = await fetch('/api/trakteer/checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify(input),
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload || !payload.ok || !isValidTrakteerCheckoutUrl(String(payload.checkoutUrl || ''))) {
    throw new Error(payload?.error || payload?.message || `Gagal menyiapkan pembayaran (HTTP ${res.status})`);
  }

  return payload as TrakteerCheckoutResponse;
}

/**
 * Mengambil ringkasan transaksi dan dukungan komunitas dari /api/trakteer/summary
 */
export async function fetchTrakteerSummary(
  forceRefresh = false,
  signal?: AbortSignal
): Promise<TrakteerSummaryResponse> {
  const endpoint = forceRefresh
    ? `/api/trakteer/summary?period=weekly&refresh=1&_t=${Date.now()}`
    : '/api/trakteer/summary?period=weekly';
  const res = await fetch(endpoint, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
    },
    cache: 'no-store',
    signal,
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload || !payload.ok) {
    throw new Error(payload?.error || payload?.message || `Gagal memuat data donasi (HTTP ${res.status})`);
  }

  return payload as TrakteerSummaryResponse;
}
