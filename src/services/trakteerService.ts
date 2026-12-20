/**
 * Trakteer Donation Overlay Integration & Live Summary Client
 *
 * - Membuka langsung popup JS resmi Trakteer (#trbtn-overlay-0) tanpa box kustom.
 * - Mengambil ringkasan donasi & daftar pendukung real-time dari backend /api/trakteer/summary.
 */

const TRAKTEER_MODAL_URL = 'https://trakteer.id/v1/master_fx/tip/embed/modal';
const TRAKTEER_OVERLAY_ID = 'trbtn-overlay-0';
export const TRAKTEER_MODAL_CLOSED_EVENT = 'masterfx:trakteer-modal-closed';

let isListenerRegistered = false;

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

function notifyModalClosed(): void {
  try {
    window.dispatchEvent(new CustomEvent(TRAKTEER_MODAL_CLOSED_EVENT));
  } catch {
    // ignore
  }
}

/**
 * Membuka langsung popup JS resmi Trakteer tanpa box belakang kustom
 */
export function triggerTrakteerDonation(): void {
  if (typeof window === 'undefined') return;

  // 1. Cek jika tombol resmi .trbtn ada di DOM, picu langsung
  const trbtn = document.querySelector('.trbtn') as HTMLElement;
  if (trbtn) {
    try {
      trbtn.click();
      return;
    } catch {}
  }

  // 2. Buat atau tampilkan elemen overlay resmi Trakteer (#trbtn-overlay-0)
  let overlay = document.getElementById(TRAKTEER_OVERLAY_ID);

  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = TRAKTEER_OVERLAY_ID;
    overlay.style.cssText = 'display:none;position:fixed;top:0;left:0;width:100%;height:100%;z-index:9999999;border:0;margin:0;padding:0;background:transparent;';

    const currentRef = encodeURIComponent(window.location.href);
    const iframe = document.createElement('iframe');
    iframe.src = `${TRAKTEER_MODAL_URL}?embedId=0&ref=${currentRef}`;
    iframe.setAttribute('allowtransparency', 'true');
    iframe.setAttribute('allow', 'payment');
    iframe.setAttribute('title', 'Trakteer Tip Modal');
    iframe.style.cssText = 'width:100%;height:100%;border:0;display:block;background:transparent;';

    iframe.onload = () => {
      try {
        iframe.contentWindow?.postMessage({ type: 'embed.openModal' }, '*');
      } catch {}
    };

    overlay.appendChild(iframe);
    document.body.appendChild(overlay);

    // Daftarkan listener pesan resmi Trakteer (tombol X di dalam modal)
    if (!isListenerRegistered) {
      window.addEventListener('message', (event: MessageEvent) => {
        if (
          event.data &&
          (event.data.type === 'embed.modalClosed' ||
            event.data.type === 'trbtn.close' ||
            event.data.type === 'trakteer.close')
        ) {
          const el = document.getElementById(TRAKTEER_OVERLAY_ID);
          if (el) {
            setTimeout(() => {
              el.style.display = 'none';
              notifyModalClosed();
            }, 200);
          }
        }
      });

      // Shortcut ESC keyboard
      window.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          const el = document.getElementById(TRAKTEER_OVERLAY_ID);
          if (el && el.style.display !== 'none') {
            el.style.display = 'none';
            notifyModalClosed();
          }
        }
      });

      isListenerRegistered = true;
    }
  }

  // Tampilkan popup langsung dan kirim sinyal openModal
  overlay.style.display = 'block';
  const iframe = overlay.querySelector('iframe');
  if (iframe?.contentWindow) {
    try {
      iframe.contentWindow.postMessage({ type: 'embed.openModal' }, '*');
    } catch {}
  }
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

/**
 * Alias kompatibilitas
 */
export const openTrakteerDonationModal = triggerTrakteerDonation;
