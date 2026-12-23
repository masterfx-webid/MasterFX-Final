import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ChevronLeft,
  HandHeart,
  Copy,
  Check,
  Share2,
  RefreshCw,
  Eye,
  EyeOff,
  Loader2,
  CheckCircle2,
  QrCode,
  ShieldCheck,
  Clock,
  Download,
  XCircle,
  AlertCircle,
} from 'lucide-react';
import {
  cancelPayqrisInvoice,
  createPayqrisInvoice,
  DONATION_AMOUNT_PRESETS,
  fetchPayqrisInvoiceStatus,
  fetchPayqrisSummary,
  isSafePayqrisQrUrl,
  MAX_DONATION_IDR,
  MIN_DONATION_IDR,
  type PayqrisInvoice,
  type PayqrisSummaryResponse,
} from '../services/payqrisService';
import { useAuth } from '../contexts/AuthContext';
import {
  BTN_INACTIVE_FINTECH,
  BTN_PRIMARY_FINTECH,
} from '../utils/buttonStyles';
import {
  DonationMetricsSkeleton,
  SkeletonLine,
} from './SkeletonLoader';
import { resolveAppOrigin, setConfiguredAppOrigin } from '../utils/seo';

export interface DonationViewProps {
  onBack: () => void;
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const POLL_INTERVAL_MS = 5_000;
const INDONESIAN_SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function getWibWeekMeta(ms = Date.now()): {
  weekKey: string;
  startMs: number;
  endMs: number;
  label: string;
} {
  const wib = new Date(ms + WIB_OFFSET_MS);
  const dayOfWeek = wib.getUTCDay();
  const daysSinceMonday = (dayOfWeek + 6) % 7;

  const mondayWibUtcMs = Date.UTC(
    wib.getUTCFullYear(),
    wib.getUTCMonth(),
    wib.getUTCDate() - daysSinceMonday,
    0,
    0,
    0,
    0
  );
  const sundayWibUtcMs = mondayWibUtcMs + 6 * DAY_MS;
  const nextMondayWibUtcMs = mondayWibUtcMs + 7 * DAY_MS;

  const mondayDate = new Date(mondayWibUtcMs);
  const sundayDate = new Date(sundayWibUtcMs);

  const mYear = mondayDate.getUTCFullYear();
  const mMonth = mondayDate.getUTCMonth();
  const mDay = mondayDate.getUTCDate();
  const sYear = sundayDate.getUTCFullYear();
  const sMonth = sundayDate.getUTCMonth();
  const sDay = sundayDate.getUTCDate();

  const weekKey = `${mYear}-${String(mMonth + 1).padStart(2, '0')}-${String(mDay).padStart(2, '0')}`;
  const mMonLabel = INDONESIAN_SHORT_MONTHS[mMonth] || '';
  const sMonLabel = INDONESIAN_SHORT_MONTHS[sMonth] || '';

  let label: string;
  if (mYear === sYear && mMonth === sMonth) {
    label = `${mDay} – ${sDay} ${sMonLabel} ${sYear}`;
  } else if (mYear === sYear) {
    label = `${mDay} ${mMonLabel} – ${sDay} ${sMonLabel} ${sYear}`;
  } else {
    label = `${mDay} ${mMonLabel} ${mYear} – ${sDay} ${sMonLabel} ${sYear}`;
  }

  return {
    weekKey,
    startMs: mondayWibUtcMs - WIB_OFFSET_MS,
    endMs: nextMondayWibUtcMs - WIB_OFFSET_MS,
    label,
  };
}

function formatNumericIdr(amount: number): string {
  return Math.max(0, Math.round(amount)).toLocaleString('id-ID');
}

function formatWibDateTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '';
  const wib = new Date(ms + WIB_OFFSET_MS);
  const day = wib.getUTCDate();
  const mon = INDONESIAN_SHORT_MONTHS[wib.getUTCMonth()] || '';
  const hh = String(wib.getUTCHours()).padStart(2, '0');
  const mm = String(wib.getUTCMinutes()).padStart(2, '0');
  return `${day} ${mon} · ${hh}:${mm} WIB`;
}

function formatCountdown(remainingMs: number): string {
  const clamped = Math.max(0, Math.floor(remainingMs / 1000));
  const mm = String(Math.floor(clamped / 60)).padStart(2, '0');
  const ss = String(clamped % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fallback below
  }

  if (typeof document === 'undefined' || !document.body) return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand('copy');
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

const ALLOCATION_ITEMS = [
  {
    num: '01',
    title: 'Hosting Server 24/7',
    description: 'Menjaga server VPS, jalur data harga real-time, dan notifikasi latar belakang tetap aktif.',
  },
  {
    num: '02',
    title: 'Biaya Operasional',
    description: 'Menutup kebutuhan bandwidth, sinkronisasi berita & kalender ekonomi, serta stabilitas sistem.',
  },
  {
    num: '03',
    title: 'Pengembangan Fitur',
    description: 'Mendukung pembaruan charting SMC, pemindai sinyal, jurnal MetaTrader, dan perbaikan berkala.',
  },
];

export const DonationView: React.FC<DonationViewProps> = React.memo(({ onBack }) => {
  const { user } = useAuth();
  const gatewayCardRef = useRef<HTMLElement | null>(null);

  const [copiedUrl, setCopiedUrl] = useState(false);
  const [sharedStatus, setSharedStatus] = useState<'idle' | 'copied' | 'shared'>('idle');
  const [hideBalance, setHideBalance] = useState(false);
  const [summary, setSummary] = useState<PayqrisSummaryResponse | null>(null);
  const [isLoadingSummary, setIsLoadingSummary] = useState<boolean>(true);
  const [isRefreshingSummary, setIsRefreshingSummary] = useState<boolean>(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

  // PayQRIS dynamic QRIS form & invoice state
  const [amountInput, setAmountInput] = useState<string>('25000');
  const [supporterName, setSupporterName] = useState<string>(() => user?.fullName || user?.username || '');
  const [supportMessage, setSupportMessage] = useState<string>('');
  const [creatingInvoice, setCreatingInvoice] = useState<boolean>(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [activeInvoice, setActiveInvoice] = useState<PayqrisInvoice | null>(null);
  const [qrImgSrc, setQrImgSrc] = useState<string | null>(null);
  const [qrImgFailed, setQrImgFailed] = useState<boolean>(false);
  const [checkingStatus, setCheckingStatus] = useState<boolean>(false);
  const [cancellingInvoice, setCancellingInvoice] = useState<boolean>(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState<boolean>(false);
  const [copiedPayAmount, setCopiedPayAmount] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    if (!supporterName && (user?.fullName || user?.username)) {
      setSupporterName(user.fullName || user.username);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.fullName, user?.username]);

  const fallbackWeek = useMemo(() => getWibWeekMeta(), []);
  const hasMatchingWeekPeriod = Boolean(
    summary?.period?.weekKey && summary.period.weekKey === fallbackWeek.weekKey
  );
  const activePeriodLabel =
    hasMatchingWeekPeriod && summary?.period?.label
      ? summary.period.label
      : fallbackWeek.label;

  const currentWeekSupports = useMemo(() => {
    if (!summary?.recentSupports) return [];
    return summary.recentSupports.filter((item) => {
      const ms = Date.parse(item.updatedAt);
      if (!Number.isFinite(ms)) return false;
      return getWibWeekMeta(ms).weekKey === fallbackWeek.weekKey;
    });
  }, [summary, fallbackWeek.weekKey]);

  const weeklyMetrics = useMemo(() => {
    if (hasMatchingWeekPeriod && summary) {
      return {
        totalAmountIdr: summary.totalAmountIdr,
        supporterCount: summary.supporterCount,
        transactionCount: summary.transactionCount,
      };
    }
    const supporterKeys = new Set<string>();
    let totalAmountIdr = 0;
    for (const item of currentWeekSupports) {
      totalAmountIdr += item.amountIdr;
      supporterKeys.add((item.supporterName || '').trim().toLowerCase() || item.orderId);
    }
    return {
      totalAmountIdr,
      supporterCount: supporterKeys.size,
      transactionCount: currentWeekSupports.length,
    };
  }, [hasMatchingWeekPeriod, summary, currentWeekSupports]);

  const loadSummary = useCallback(async (forceRefresh = false, signal?: AbortSignal) => {
    if (forceRefresh) {
      setIsRefreshingSummary(true);
    } else {
      setIsLoadingSummary(true);
    }
    setSummaryError(null);

    try {
      const data = await fetchPayqrisSummary(forceRefresh, signal);
      if (!signal?.aborted) {
        setConfiguredAppOrigin(data.configuredOrigin, data.platformOrigin);
        setSummary(data);
      }
      return data;
    } catch (err: any) {
      if (!signal?.aborted) {
        setSummaryError(err?.message || 'Data ringkasan belum dapat dimuat.');
      }
      return null;
    } finally {
      if (!signal?.aborted) {
        setIsLoadingSummary(false);
        setIsRefreshingSummary(false);
      }
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadSummary(false, controller.signal);
    return () => {
      controller.abort();
    };
  }, [loadSummary]);

  // Select safe QR image URL (prefer same-origin proxy for seamless rendering & download)
  useEffect(() => {
    if (!activeInvoice) {
      setQrImgSrc(null);
      setQrImgFailed(false);
      return;
    }
    setQrImgFailed(false);
    if (activeInvoice.qrProxyUrl && isSafePayqrisQrUrl(activeInvoice.qrProxyUrl)) {
      setQrImgSrc(activeInvoice.qrProxyUrl);
    } else if (activeInvoice.qrisImageUrl && isSafePayqrisQrUrl(activeInvoice.qrisImageUrl)) {
      setQrImgSrc(activeInvoice.qrisImageUrl);
    } else {
      setQrImgSrc(null);
    }
  }, [activeInvoice?.invoiceId, activeInvoice?.qrProxyUrl, activeInvoice?.qrisImageUrl]);

  // Countdown timer while invoice is PENDING
  useEffect(() => {
    if (!activeInvoice || activeInvoice.status !== 'PENDING') return;
    const tick = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(tick);
  }, [activeInvoice?.invoiceId, activeInvoice?.status]);

  // Automatic status polling while invoice is PENDING
  useEffect(() => {
    if (!activeInvoice || activeInvoice.status !== 'PENDING') return;

    let cancelled = false;
    const controller = new AbortController();

    const poll = async () => {
      try {
        const latest = await fetchPayqrisInvoiceStatus(
          {
            invoiceId: activeInvoice.invoiceId,
            referenceId: activeInvoice.referenceId,
          },
          controller.signal
        );
        if (cancelled) return;
        setActiveInvoice((prev) => {
          if (!prev || prev.invoiceId !== latest.invoiceId) return latest;
          if (prev.status === latest.status && prev.paidAt === latest.paidAt) return prev;
          return latest;
        });
        if (latest.status === 'PAID') {
          void loadSummary(true);
        }
      } catch {
        // Silent retry on next poll tick
      }
    };

    const timer = window.setInterval(() => {
      void poll();
    }, POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      controller.abort();
      window.clearInterval(timer);
    };
  }, [activeInvoice?.invoiceId, activeInvoice?.referenceId, activeInvoice?.status, loadSummary]);

  const parsedAmount = useMemo(() => {
    const digits = amountInput.replace(/[^\d]/g, '');
    if (!digits) return 0;
    const num = Number(digits);
    return Number.isFinite(num) ? Math.round(num) : 0;
  }, [amountInput]);

  const remainingMs = useMemo(() => {
    if (!activeInvoice?.expiredAt) return null;
    const expiresMs = Date.parse(activeInvoice.expiredAt);
    if (!Number.isFinite(expiresMs)) return null;
    return expiresMs - nowMs;
  }, [activeInvoice?.expiredAt, nowMs]);

  const effectiveStatus = useMemo(() => {
    if (!activeInvoice) return null;
    if (activeInvoice.status === 'PENDING' && remainingMs !== null && remainingMs <= 0) {
      return 'EXPIRED';
    }
    return activeInvoice.status;
  }, [activeInvoice, remainingMs]);

  const triggerHaptic = () => {
    try {
      if (typeof window !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(8);
      }
    } catch {
      // ignore
    }
  };

  const appOrigin = useMemo(
    () => resolveAppOrigin(summary?.configuredOrigin, summary?.platformOrigin),
    [summary?.configuredOrigin, summary?.platformOrigin]
  );
  const donationShareUrl = `${appOrigin}/donasi`;

  const scrollToGateway = () => {
    triggerHaptic();
    gatewayCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleAmountChange = (raw: string) => {
    const digits = raw.replace(/[^\d]/g, '').slice(0, 7);
    setAmountInput(digits);
    setCheckoutError(null);
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    triggerHaptic();
    setCheckoutError(null);

    if (
      !Number.isInteger(parsedAmount) ||
      parsedAmount < MIN_DONATION_IDR ||
      parsedAmount > MAX_DONATION_IDR
    ) {
      setCheckoutError(
        `Masukkan nominal antara Rp ${formatNumericIdr(MIN_DONATION_IDR)} sampai Rp ${formatNumericIdr(MAX_DONATION_IDR)}.`
      );
      return;
    }

    setCreatingInvoice(true);
    try {
      const invoice = await createPayqrisInvoice({
        amount: parsedAmount,
        supporterName: supporterName.trim() || undefined,
        supportMessage: supportMessage.trim() || undefined,
      });
      setActiveInvoice(invoice);
      setConfirmCancelOpen(false);
      setNowMs(Date.now());
    } catch (err: any) {
      setCheckoutError(err?.message || 'Gagal membuat QRIS pembayaran.');
    } finally {
      setCreatingInvoice(false);
    }
  };

  const handleCheckStatusNow = async () => {
    if (!activeInvoice) return;
    triggerHaptic();
    setCheckingStatus(true);
    setCheckoutError(null);
    try {
      const latest = await fetchPayqrisInvoiceStatus({
        invoiceId: activeInvoice.invoiceId,
        referenceId: activeInvoice.referenceId,
      });
      setActiveInvoice(latest);
      if (latest.status === 'PAID') {
        void loadSummary(true);
      }
    } catch (err: any) {
      setCheckoutError(err?.message || 'Gagal memeriksa status pembayaran.');
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleCancelInvoice = async () => {
    if (!activeInvoice) return;
    triggerHaptic();
    setCancellingInvoice(true);
    setCheckoutError(null);
    try {
      const cancelled = await cancelPayqrisInvoice(activeInvoice.invoiceId);
      setConfirmCancelOpen(false);
      if (cancelled) {
        setActiveInvoice(cancelled);
      } else {
        setActiveInvoice((prev) => (prev ? { ...prev, status: 'CANCELLED' } : prev));
      }
    } catch (err: any) {
      setCheckoutError(err?.message || 'Gagal membatalkan transaksi.');
    } finally {
      setCancellingInvoice(false);
    }
  };

  const handleResetInvoice = () => {
    triggerHaptic();
    setActiveInvoice(null);
    setCheckoutError(null);
    setConfirmCancelOpen(false);
    setCopiedPayAmount(false);
  };

  const handleCopyPayAmount = async () => {
    if (!activeInvoice) return;
    triggerHaptic();
    const ok = await copyTextToClipboard(String(activeInvoice.payAmountIdr));
    if (ok) {
      setCopiedPayAmount(true);
      window.setTimeout(() => setCopiedPayAmount(false), 2000);
    }
  };

  const handleQrImageError = () => {
    if (
      activeInvoice?.qrisImageUrl &&
      qrImgSrc !== activeInvoice.qrisImageUrl &&
      isSafePayqrisQrUrl(activeInvoice.qrisImageUrl)
    ) {
      setQrImgSrc(activeInvoice.qrisImageUrl);
      return;
    }
    setQrImgFailed(true);
  };

  const handleCopyLink = async () => {
    triggerHaptic();
    const copied = await copyTextToClipboard(donationShareUrl);
    if (copied) {
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2200);
    }
  };

  const handleSharePage = async () => {
    triggerHaptic();
    const shareTitle = 'Dukung Keberlanjutan MasterFX';
    const shareText =
      'MasterFX dibuat oleh komunitas untuk komunitas dan beroperasi berkat donasi sukarela untuk hosting server, operasional, serta pengembangan.';
    const shareUrl = donationShareUrl;

    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
        setSharedStatus('shared');
        window.setTimeout(() => setSharedStatus('idle'), 2200);
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') {
          return;
        }
      }
    }

    const copied = await copyTextToClipboard(`${shareText} ${shareUrl}`);
    if (copied) {
      setSharedStatus('copied');
      window.setTimeout(() => setSharedStatus('idle'), 2200);
    }
  };

  const inputCls =
    'w-full h-11 px-3.5 rounded-xl text-sm bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:border-[#ea580c] dark:focus:border-[#fb923c] transition-colors outline-none';
  const labelCls = 'block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1.5';

  return (
    <div
      id="donation_full_view"
      translate="no"
      className="w-full h-full flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] overflow-hidden font-['Plus_Jakarta_Sans',sans-serif] notranslate relative"
    >
      {/* Floating Split-Capsule Header */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-3xl lg:max-w-5xl mx-auto w-full flex items-center justify-between gap-2">
          <div className="pointer-events-auto relative h-[48px] pl-1.5 pr-4 py-1 rounded-full fintech-capsule flex items-center gap-2.5 min-w-0">
            <button
              id="btn_donation_back_to_chart"
              type="button"
              onClick={() => {
                triggerHaptic();
                onBack();
              }}
              aria-label="Kembali ke Chart"
              title="Kembali ke Chart"
              className="w-[36px] h-[36px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
            >
              <ChevronLeft className="w-4 h-4 text-[#131722] dark:text-[#e5e5e5]" />
            </button>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5">
                KOMUNITAS
              </span>
              <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#131722] dark:text-[#e5e5e5] tracking-tight uppercase leading-tight whitespace-nowrap">
                DONASI
              </h1>
            </div>
          </div>

          <div className="pointer-events-auto shrink-0">
            <button
              id="btn_donation_header_cta"
              type="button"
              onClick={scrollToGateway}
              className={`h-[48px] rounded-full px-4 flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all whitespace-nowrap ${BTN_PRIMARY_FINTECH}`}
            >
              <HandHeart className="w-4 h-4 shrink-0" />
              <span className="text-xs font-extrabold uppercase tracking-wider">
                Donasi
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Scrollable Main Content */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] pb-24">
        <div className="max-w-3xl mx-auto w-full space-y-4">
          {/* 1. BANK BALANCE STYLE HERO CARD */}
          <section
            aria-labelledby="donation-balance-heading"
            className="fintech-card rounded-2xl p-4 sm:p-6 space-y-5"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p
                  id="donation-balance-heading"
                  className="text-[10px] sm:text-[11px] font-mono-num font-bold uppercase tracking-[0.12em] text-[#ea580c] dark:text-[#fb923c] leading-tight truncate"
                >
                  Saldo Donasi Minggu Ini
                </p>
                <p className="text-xs font-semibold text-[#525252] dark:text-[#a3a3a3] mt-0.5 truncate">
                  {activePeriodLabel} · WIB
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  id="btn_donation_toggle_balance"
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    setHideBalance((prev) => !prev);
                  }}
                  aria-label={hideBalance ? 'Tampilkan Nominal Saldo' : 'Sembunyikan Nominal Saldo'}
                  title={hideBalance ? 'Tampilkan Nominal Saldo' : 'Sembunyikan Nominal Saldo'}
                  className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer active:scale-95 transition-all ${BTN_INACTIVE_FINTECH}`}
                >
                  {hideBalance ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
                <button
                  id="btn_donation_refresh_summary"
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    void loadSummary(true);
                  }}
                  disabled={isRefreshingSummary}
                  aria-label="Segarkan Saldo Donasi"
                  title="Segarkan Saldo Donasi"
                  className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer active:scale-95 transition-all ${BTN_INACTIVE_FINTECH} ${isRefreshingSummary ? 'mfx-btn-skeleton opacity-90' : ''} disabled:cursor-wait`}
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {isLoadingSummary && !summary ? (
              <DonationMetricsSkeleton />
            ) : summaryError && !summary ? (
              <div className="w-full flex items-center justify-between gap-3 py-4 border-y border-[#e5e5e5] dark:border-[#2a2e39] text-xs text-[#737373] dark:text-[#8a8a8a]">
                <span>{summaryError}</span>
                <button
                  type="button"
                  onClick={() => void loadSummary(true)}
                  className="font-bold text-[#ea580c] dark:text-[#fb923c] hover:underline shrink-0 cursor-pointer"
                >
                  Coba Lagi
                </button>
              </div>
            ) : (
              <>
                <div className="py-1 flex flex-col items-center text-center">
                  <div className="inline-flex items-baseline justify-center gap-2 max-w-full">
                    <span className="text-lg sm:text-2xl font-extrabold font-mono-num text-[#737373] dark:text-[#8a8a8a] shrink-0">
                      Rp
                    </span>
                    <span
                      id="donation_weekly_balance_amount"
                      className="text-[42px] min-[390px]:text-[48px] sm:text-[56px] font-black font-mono-num tabular-nums tracking-tight leading-none text-[#131722] dark:text-[#e5e5e5] truncate"
                    >
                      {hideBalance ? '••••••' : formatNumericIdr(weeklyMetrics.totalAmountIdr)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-2 divide-x divide-[#e5e5e5] dark:divide-[#2a2e39] border-y border-[#e5e5e5] dark:border-[#2a2e39] py-3">
                  <div className="px-2 text-center min-w-0">
                    <span className="block text-[10px] font-mono-num uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                      Pendukung
                    </span>
                    <span className="block text-base sm:text-lg font-black font-mono-num tabular-nums text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                      {summary ? `${weeklyMetrics.supporterCount} orang` : '0 orang'}
                    </span>
                  </div>
                  <div className="px-2 text-center min-w-0">
                    <span className="block text-[10px] font-mono-num uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                      Transaksi
                    </span>
                    <span className="block text-base sm:text-lg font-black font-mono-num tabular-nums text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                      {summary ? `${weeklyMetrics.transactionCount} kali` : '0 kali'}
                    </span>
                  </div>
                </div>
              </>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                id="btn_donation_copy_link"
                type="button"
                onClick={handleCopyLink}
                className={`min-h-[44px] rounded-xl px-3 flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer active:scale-[0.98] transition-all ${BTN_INACTIVE_FINTECH}`}
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#059669] dark:text-[#34d399] shrink-0" />
                    <span>Tautan Tersalin</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0" />
                    <span>Salin Tautan</span>
                  </>
                )}
              </button>

              <button
                id="btn_donation_share"
                type="button"
                onClick={handleSharePage}
                className={`min-h-[44px] rounded-xl px-3 flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer active:scale-[0.98] transition-all ${BTN_INACTIVE_FINTECH}`}
              >
                {sharedStatus !== 'idle' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#059669] dark:text-[#34d399] shrink-0" />
                    <span>{sharedStatus === 'shared' ? 'Dibagikan' : 'Pesan Tersalin'}</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Bagikan</span>
                  </>
                )}
              </button>
            </div>
          </section>

          {/* 2. PAYQRIS IN-APP DYNAMIC QRIS PAYMENT GATEWAY CARD */}
          <section
            ref={gatewayCardRef}
            id="donation_gateway_card"
            aria-labelledby="donation-gateway-heading"
            className="fintech-card rounded-2xl p-4 sm:p-6 space-y-5 scroll-mt-20"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
              <div className="flex items-center gap-2 min-w-0">
                <QrCode className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                <div className="min-w-0">
                  <h2
                    id="donation-gateway-heading"
                    className="text-xs font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-200 truncate"
                  >
                    Pembayaran QRIS Otomatis
                  </h2>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                    Scan langsung dari semua e-wallet & m-banking · PayQRIS
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 shrink-0">
                <ShieldCheck className="w-3.5 h-3.5 text-[#059669] dark:text-[#34d399]" />
                <span>Otomatis</span>
              </span>
            </div>

            {summary && !summary.configured && !activeInvoice && (
              <div
                role="status"
                className="px-3.5 py-3 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-xs leading-relaxed text-amber-800 dark:text-amber-200 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Gateway QRIS belum aktif. Tambahkan <strong className="font-mono-num">PAYQRIS_API_KEY</strong> dan{' '}
                  <strong className="font-mono-num">PAYQRIS_WEBHOOK_SECRET</strong> pada pengaturan environment server untuk mengaktifkan pembuatan QR otomatis.
                </span>
              </div>
            )}

            {!activeInvoice ? (
              <form onSubmit={handleCreateInvoice} className="space-y-4">
                {/* Nominal Input + Preset Chips */}
                <div className="rounded-2xl border border-[#e5e5e5] dark:border-[#2a2e39] bg-neutral-50/70 dark:bg-[#1e222d]/60 p-4 space-y-3.5">
                  <div>
                    <label
                      htmlFor="donation_amount_input"
                      className="block text-[10px] font-mono-num font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 text-center mb-2"
                    >
                      Nominal Donasi (Rp)
                    </label>
                    <div className="relative max-w-xs mx-auto">
                      <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-bold font-mono-num text-neutral-500 dark:text-neutral-400 pointer-events-none">
                        Rp
                      </span>
                      <input
                        id="donation_amount_input"
                        type="text"
                        inputMode="numeric"
                        value={parsedAmount > 0 ? formatNumericIdr(parsedAmount) : ''}
                        onChange={(e) => handleAmountChange(e.target.value)}
                        placeholder="25.000"
                        className="w-full h-13 pl-11 pr-4 rounded-xl border border-[#e5e5e5] dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-2xl sm:text-3xl font-black font-mono-num tabular-nums text-center text-[#131722] dark:text-white outline-none focus:border-[#ea580c] dark:focus:border-[#fb923c] transition-colors"
                      />
                    </div>
                    <p className="text-[10.5px] text-center text-neutral-500 dark:text-neutral-400 mt-1.5 font-mono-num">
                      Min Rp {formatNumericIdr(MIN_DONATION_IDR)} · Maks Rp {formatNumericIdr(MAX_DONATION_IDR)}
                    </p>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
                    {DONATION_AMOUNT_PRESETS.map((preset) => {
                      const selected = parsedAmount === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            triggerHaptic();
                            setAmountInput(String(preset));
                            setCheckoutError(null);
                          }}
                          className={`h-9 rounded-lg border text-[11px] font-bold font-mono-num transition-colors cursor-pointer whitespace-nowrap ${
                            selected
                              ? 'border-[#ea580c] bg-[#ea580c]/10 text-[#ea580c] dark:text-[#fb923c]'
                              : 'border-[#e5e5e5] dark:border-[#2a2e39] bg-white dark:bg-[#131722] text-neutral-600 dark:text-neutral-300 hover:border-neutral-400 dark:hover:border-neutral-500'
                          }`}
                        >
                          {preset >= 1000 ? `${preset / 1000}rb` : preset}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Supporter Name & Message */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="donation_supporter_name" className={labelCls}>
                      Nama Pendukung (Opsional)
                    </label>
                    <input
                      id="donation_supporter_name"
                      type="text"
                      maxLength={60}
                      value={supporterName}
                      onChange={(e) => setSupporterName(e.target.value)}
                      placeholder="Nama Anda atau Hamba Allah"
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="donation_support_message" className={labelCls}>
                      Pesan Dukungan (Opsional)
                    </label>
                    <input
                      id="donation_support_message"
                      type="text"
                      maxLength={250}
                      value={supportMessage}
                      onChange={(e) => setSupportMessage(e.target.value)}
                      placeholder="Semangat terus MasterFX!"
                      className={inputCls}
                    />
                  </div>
                </div>

                {checkoutError && (
                  <div
                    role="alert"
                    className="px-3.5 py-2.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs font-medium text-red-700 dark:text-red-300"
                  >
                    {checkoutError}
                  </div>
                )}

                <button
                  id="btn_donation_create_qris"
                  type="submit"
                  disabled={creatingInvoice || parsedAmount < MIN_DONATION_IDR || parsedAmount > MAX_DONATION_IDR}
                  className={`w-full min-h-[48px] rounded-xl px-4 py-3 flex items-center justify-center gap-2 text-xs sm:text-[13px] font-extrabold uppercase tracking-wider whitespace-nowrap cursor-pointer active:scale-[0.99] transition-all disabled:opacity-50 disabled:cursor-not-allowed ${BTN_PRIMARY_FINTECH}`}
                >
                  {creatingInvoice ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                      <span>Membuat Kode QRIS...</span>
                    </>
                  ) : (
                    <>
                      <QrCode className="w-4 h-4 shrink-0" />
                      <span>
                        Buat QRIS · Rp {formatNumericIdr(parsedAmount)}
                      </span>
                    </>
                  )}
                </button>

                <p className="text-[11px] leading-relaxed text-[#737373] dark:text-[#8a8a8a] text-center">
                  Kode QRIS dinamis tampil langsung di halaman ini tanpa keluar aplikasi. Sistem menambahkan kode unik otomatis agar pembayaran langsung terverifikasi.
                </p>
              </form>
            ) : effectiveStatus === 'PAID' ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/80 dark:bg-emerald-950/30 p-5 text-center space-y-2">
                  <CheckCircle2 className="w-11 h-11 text-[#059669] dark:text-[#34d399] mx-auto" />
                  <h3 className="text-base font-black text-[#131722] dark:text-white">
                    Pembayaran Berhasil Diterima
                  </h3>
                  <p className="text-xs text-neutral-600 dark:text-neutral-300">
                    Terima kasih, <span className="font-bold">{activeInvoice.supporterName}</span>! Dukungan Anda telah tercatat otomatis.
                  </p>
                </div>

                <div className="rounded-2xl border border-[#e5e5e5] dark:border-[#2a2e39] divide-y divide-[#e5e5e5] dark:divide-[#2a2e39] text-xs">
                  <div className="px-4 py-3 flex items-center justify-between gap-2">
                    <span className="text-neutral-500 dark:text-neutral-400">Nominal Donasi</span>
                    <span className="font-black font-mono-num text-[#131722] dark:text-white">
                      Rp {formatNumericIdr(activeInvoice.amountIdr)}
                    </span>
                  </div>
                  <div className="px-4 py-3 flex items-center justify-between gap-2">
                    <span className="text-neutral-500 dark:text-neutral-400">Total Dibayar (QRIS)</span>
                    <span className="font-bold font-mono-num text-[#059669] dark:text-[#34d399]">
                      Rp {formatNumericIdr(activeInvoice.payAmountIdr)}
                    </span>
                  </div>
                  <div className="px-4 py-3 flex items-center justify-between gap-2">
                    <span className="text-neutral-500 dark:text-neutral-400">Referensi</span>
                    <span className="font-mono-num font-semibold text-[#131722] dark:text-white truncate max-w-[60%]">
                      {activeInvoice.referenceId || activeInvoice.invoiceId}
                    </span>
                  </div>
                  {activeInvoice.paidAt && (
                    <div className="px-4 py-3 flex items-center justify-between gap-2">
                      <span className="text-neutral-500 dark:text-neutral-400">Waktu Lunas</span>
                      <span className="font-mono-num font-semibold text-[#131722] dark:text-white">
                        {formatWibDateTime(activeInvoice.paidAt)}
                      </span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleResetInvoice}
                  className={`w-full min-h-[46px] rounded-xl px-4 flex items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-wider cursor-pointer active:scale-[0.99] transition-all ${BTN_PRIMARY_FINTECH}`}
                >
                  <HandHeart className="w-4 h-4 shrink-0" />
                  <span>Donasi Lagi</span>
                </button>
              </div>
            ) : effectiveStatus === 'EXPIRED' || effectiveStatus === 'CANCELLED' || effectiveStatus === 'FAILED' ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50/70 dark:bg-[#1e222d]/60 p-5 text-center space-y-2">
                  <XCircle className="w-10 h-10 text-neutral-400 dark:text-neutral-500 mx-auto" />
                  <h3 className="text-sm font-black text-[#131722] dark:text-white">
                    {effectiveStatus === 'EXPIRED'
                      ? 'Waktu Pembayaran Berakhir'
                      : effectiveStatus === 'CANCELLED'
                        ? 'Invoice Dibatalkan'
                        : 'Pembayaran Gagal Diproses'}
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400">
                    {effectiveStatus === 'EXPIRED'
                      ? 'Batas waktu 15 menit telah lewat. Buat kode QRIS baru untuk melanjutkan donasi.'
                      : effectiveStatus === 'CANCELLED'
                        ? 'Transaksi QRIS ini sudah dibatalkan.'
                        : activeInvoice.failureReason || 'Terjadi kendala saat memproses transaksi ini.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={handleResetInvoice}
                  className={`w-full min-h-[46px] rounded-xl px-4 flex items-center justify-center gap-2 text-xs font-extrabold uppercase tracking-wider cursor-pointer active:scale-[0.99] transition-all ${BTN_PRIMARY_FINTECH}`}
                >
                  <QrCode className="w-4 h-4 shrink-0" />
                  <span>Buat QRIS Baru</span>
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                {/* Countdown & Status Strip */}
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-[#ea580c]/30 bg-[#ea580c]/5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-[#ea580c] animate-pulse shrink-0" />
                    <span className="text-xs font-bold text-[#131722] dark:text-white truncate">
                      Menunggu Pembayaran
                    </span>
                  </div>
                  {remainingMs !== null && (
                    <span className="inline-flex items-center gap-1 text-xs font-black font-mono-num tabular-nums text-[#ea580c] dark:text-[#fb923c] shrink-0">
                      <Clock className="w-3.5 h-3.5" />
                      <span>{formatCountdown(remainingMs)}</span>
                    </span>
                  )}
                </div>

                {/* In-App Dynamic QRIS Image */}
                <div className="flex flex-col items-center gap-3">
                  <div className="p-4 rounded-2xl bg-white border border-neutral-200 shadow-sm w-full max-w-[272px] flex flex-col items-center gap-2">
                    <span className="text-[10px] font-black font-mono-num uppercase tracking-[0.18em] text-[#131722]">
                      QRIS · MasterFX
                    </span>
                    <div className="w-[224px] h-[224px] flex items-center justify-center bg-white rounded-xl overflow-hidden">
                      {qrImgSrc && !qrImgFailed ? (
                        <img
                          id="donation_qris_image"
                          src={qrImgSrc}
                          alt={`Kode QRIS pembayaran Rp ${formatNumericIdr(activeInvoice.payAmountIdr)}`}
                          onError={handleQrImageError}
                          className="w-full h-full object-contain"
                        />
                      ) : (
                        <div className="flex flex-col items-center justify-center gap-2 text-center px-3 text-neutral-500">
                          <QrCode className="w-10 h-10 opacity-40" />
                          <span className="text-[11px] leading-snug">
                            Gambar QRIS belum dapat dimuat. Tekan Cek Status atau buat ulang invoice.
                          </span>
                        </div>
                      )}
                    </div>
                    <span className="text-[10px] font-mono-num text-neutral-500">
                      {activeInvoice.referenceId || activeInvoice.invoiceId}
                    </span>
                  </div>

                  {/* Exact Amount with Unique Code */}
                  <div className="w-full rounded-2xl border border-[#e5e5e5] dark:border-[#2a2e39] bg-neutral-50/70 dark:bg-[#1e222d]/60 p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="block text-[10px] font-mono-num uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                          Total Bayar (Termasuk Kode Unik)
                        </span>
                        <span className="block text-2xl font-black font-mono-num tabular-nums text-[#ea580c] dark:text-[#fb923c] leading-tight mt-0.5">
                          Rp {formatNumericIdr(activeInvoice.payAmountIdr)}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyPayAmount()}
                        className={`h-9 px-3 rounded-lg flex items-center gap-1.5 text-[11px] font-bold cursor-pointer shrink-0 active:scale-95 transition-all ${BTN_INACTIVE_FINTECH}`}
                      >
                        {copiedPayAmount ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#059669] dark:text-[#34d399]" />
                            <span>Tersalin</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Salin</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pt-2 border-t border-[#e5e5e5] dark:border-[#2a2e39] text-[11px] text-neutral-500 dark:text-neutral-400">
                      <span>
                        Nominal: <strong className="font-mono-num text-[#131722] dark:text-neutral-200">Rp {formatNumericIdr(activeInvoice.amountIdr)}</strong>
                      </span>
                      <span>
                        Kode Unik: <strong className="font-mono-num text-[#131722] dark:text-neutral-200">+{activeInvoice.uniqueCode}</strong>
                      </span>
                    </div>
                  </div>
                </div>

                {checkoutError && (
                  <div
                    role="alert"
                    className="px-3.5 py-2.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs font-medium text-red-700 dark:text-red-300"
                  >
                    {checkoutError}
                  </div>
                )}

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <button
                    id="btn_donation_check_status"
                    type="button"
                    disabled={checkingStatus}
                    onClick={() => void handleCheckStatusNow()}
                    className={`min-h-[44px] rounded-xl px-3 flex items-center justify-center gap-1.5 text-xs font-bold cursor-pointer active:scale-[0.98] transition-all disabled:opacity-60 ${BTN_PRIMARY_FINTECH}`}
                  >
                    <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${checkingStatus ? 'animate-spin' : ''}`} />
                    <span>{checkingStatus ? 'Memeriksa...' : 'Cek Status'}</span>
                  </button>

                  {activeInvoice.qrProxyUrl && (
                    <a
                      href={activeInvoice.qrProxyUrl}
                      download={`QRIS-MasterFX-${activeInvoice.referenceId || activeInvoice.invoiceId}.png`}
                      className={`min-h-[44px] rounded-xl px-3 flex items-center justify-center gap-1.5 text-xs font-bold active:scale-[0.98] transition-all ${BTN_INACTIVE_FINTECH}`}
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>Unduh QR</span>
                    </a>
                  )}

                  {!confirmCancelOpen ? (
                    <button
                      type="button"
                      onClick={() => setConfirmCancelOpen(true)}
                      className={`min-h-[44px] rounded-xl px-3 flex items-center justify-center text-xs font-bold cursor-pointer active:scale-[0.98] transition-all col-span-2 sm:col-span-1 ${BTN_INACTIVE_FINTECH}`}
                    >
                      Batalkan
                    </button>
                  ) : (
                    <div className="col-span-2 sm:col-span-1 flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={cancellingInvoice}
                        onClick={() => void handleCancelInvoice()}
                        className="flex-1 min-h-[44px] rounded-xl px-2 bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60"
                      >
                        {cancellingInvoice ? 'Proses...' : 'Ya, Batal'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmCancelOpen(false)}
                        className={`min-h-[44px] rounded-xl px-2.5 text-[11px] font-bold cursor-pointer ${BTN_INACTIVE_FINTECH}`}
                      >
                        Tidak
                      </button>
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-center text-[#737373] dark:text-[#8a8a8a]">
                  Halaman otomatis mengecek status setiap 5 detik. Scan QRIS memakai nominal persis{' '}
                  <strong className="font-mono-num text-[#131722] dark:text-neutral-200">
                    Rp {formatNumericIdr(activeInvoice.payAmountIdr)}
                  </strong>
                  .
                </p>
              </div>
            )}
          </section>

          {/* 3. MUTASI DONASI MINGGU INI */}
          <section
            aria-labelledby="donation-mutations-heading"
            className="fintech-card rounded-2xl p-4 sm:p-6 space-y-3"
          >
            <div className="flex items-baseline justify-between gap-2">
              <h2
                id="donation-mutations-heading"
                className="text-[10px] font-mono-num font-bold uppercase tracking-[0.12em] text-[#737373] dark:text-[#8a8a8a]"
              >
                Mutasi Donasi Minggu Ini
              </h2>
              <span className="text-[11px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c]">
                {activePeriodLabel}
              </span>
            </div>

            {isLoadingSummary && !summary ? (
              <div aria-busy="true" aria-label="Memuat mutasi donasi" className="space-y-2.5 py-1 border-t border-[#e5e5e5] dark:border-[#2a2e39] pt-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="fintech-subcard rounded-xl p-3 flex items-center justify-between gap-3">
                    <div className="space-y-1.5 min-w-0 flex-1">
                      <SkeletonLine className="h-3.5 w-32" />
                      <SkeletonLine className="h-2.5 w-24" />
                    </div>
                    <SkeletonLine className="h-4 w-20 shrink-0" accent />
                  </div>
                ))}
              </div>
            ) : currentWeekSupports.length === 0 ? (
              <p className="text-xs sm:text-[13px] text-[#737373] dark:text-[#8a8a8a] py-3 border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                Belum ada donasi yang masuk pada minggu {activePeriodLabel}. Jadilah pendukung pertama
                minggu ini.
              </p>
            ) : (
              <div className="divide-y divide-[#e5e5e5] dark:divide-[#2a2e39] border-t border-[#e5e5e5] dark:border-[#2a2e39]">
                {currentWeekSupports.map((item) => {
                  const formattedTime = formatWibDateTime(item.updatedAt);
                  return (
                    <div key={item.orderId} className="py-3 last:pb-0 space-y-1">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-[13.5px] sm:text-sm font-bold text-[#131722] dark:text-[#e5e5e5] truncate">
                            {item.supporterName}
                          </p>
                          <p className="text-[11px] font-mono-num text-[#737373] dark:text-[#8a8a8a] mt-0.5">
                            {formattedTime}
                            {item.paymentMethod ? ` · ${item.paymentMethod}` : ''}
                          </p>
                        </div>
                        <span className="text-sm sm:text-[15px] font-black font-mono-num tabular-nums text-[#059669] dark:text-[#34d399] shrink-0">
                          {hideBalance ? '+Rp ••••' : `+Rp ${formatNumericIdr(item.amountIdr)}`}
                        </span>
                      </div>
                      {item.supportMessage && (
                        <p className="text-xs leading-relaxed text-[#525252] dark:text-[#a3a3a3] pt-0.5">
                          “{item.supportMessage}”
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* 4. COMMUNITY STATEMENT & OPERATIONAL ALLOCATION */}
          <section
            aria-labelledby="donation-hero-heading"
            className="fintech-card rounded-2xl p-4 sm:p-6 space-y-4"
          >
            <div className="space-y-2">
              <p className="text-[10px] font-mono-num font-bold uppercase tracking-[0.12em] text-[#ea580c] dark:text-[#fb923c]">
                Oleh Komunitas · Untuk Komunitas
              </p>
              <h2
                id="donation-hero-heading"
                className="text-base sm:text-lg font-black tracking-tight text-[#131722] dark:text-[#e5e5e5]"
              >
                Dibiayai Komunitas untuk Menjaga Layanan Tetap Hidup
              </h2>
              <p className="text-xs sm:text-[13px] leading-relaxed text-[#404040] dark:text-[#e5e5e5]">
                Aplikasi ini dibuat oleh komunitas untuk komunitas dan seluruhnya dibiayai oleh donasi
                sukarela guna menutup kebutuhan{' '}
                <span className="font-semibold text-[#131722] dark:text-[#e5e5e5]">
                  hosting server, biaya operasional, dan pengembangan fitur
                </span>
                . Apabila dukungan donasi terhenti sehingga biaya infrastruktur tidak lagi terpenuhi,
                aplikasi ini tidak dapat terus beroperasi dan akan berhenti.
              </p>
            </div>

            <div className="divide-y divide-[#e5e5e5] dark:divide-[#2a2e39] border-t border-[#e5e5e5] dark:border-[#2a2e39]">
              {ALLOCATION_ITEMS.map((item) => (
                <div key={item.num} className="py-2.5 last:pb-0 flex items-start gap-3">
                  <span className="font-mono-num text-xs font-extrabold text-[#ea580c] dark:text-[#fb923c] pt-0.5 shrink-0">
                    {item.num}
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-[13px] font-bold text-[#131722] dark:text-[#e5e5e5] leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs text-[#525252] dark:text-[#8a8a8a] leading-relaxed mt-0.5">
                      {item.description}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
});

DonationView.displayName = 'DonationView';
