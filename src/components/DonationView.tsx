import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ChevronLeft,
  HandHeart,
  Copy,
  Check,
  Share2,
  ArrowUpRight,
  RefreshCw,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  triggerTrakteerDonation,
  fetchTrakteerSummary,
  TrakteerSummaryResponse,
  TRAKTEER_MODAL_CLOSED_EVENT,
} from '../services/trakteerService';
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
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [sharedStatus, setSharedStatus] = useState<'idle' | 'copied' | 'shared'>('idle');
  const [hideBalance, setHideBalance] = useState(false);
  const [summary, setSummary] = useState<TrakteerSummaryResponse | null>(null);
  const [isLoadingSummary, setIsLoadingSummary] = useState<boolean>(true);
  const [isRefreshingSummary, setIsRefreshingSummary] = useState<boolean>(false);
  const [summaryError, setSummaryError] = useState<string | null>(null);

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
      const data = await fetchTrakteerSummary(forceRefresh, signal);
      if (!signal?.aborted) {
        setConfiguredAppOrigin(data.configuredOrigin, data.platformOrigin);
        setSummary(data);
      }
    } catch (err: any) {
      if (!signal?.aborted) {
        setSummaryError(err?.message || 'Data ringkasan belum dapat dimuat.');
      }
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

    const handleModalClosed = () => {
      void loadSummary(true);
    };

    window.addEventListener(TRAKTEER_MODAL_CLOSED_EVENT, handleModalClosed);
    return () => {
      controller.abort();
      window.removeEventListener(TRAKTEER_MODAL_CLOSED_EVENT, handleModalClosed);
    };
  }, [loadSummary]);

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

  const handleOpenTrakteer = () => {
    triggerHaptic();
    triggerTrakteerDonation();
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
        // fallback to clipboard
      }
    }

    const copied = await copyTextToClipboard(`${shareText} ${shareUrl}`);
    if (copied) {
      setSharedStatus('copied');
      window.setTimeout(() => setSharedStatus('idle'), 2200);
    }
  };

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
              onClick={handleOpenTrakteer}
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

      {/* Scrollable Main Content — horizontal padding matches header px-3 sm:px-6 */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 pt-[calc(60px+max(10px,env(safe-area-inset-top,10px)))] pb-24">
        <div className="max-w-3xl mx-auto w-full space-y-4">
          {/* 1. BANK BALANCE STYLE HERO CARD + TOP DONATION CTA */}
          <section
            aria-labelledby="donation-balance-heading"
            className="fintech-card rounded-2xl p-4 sm:p-6 space-y-5"
          >
            {/* Card Header: Account Label & Uniform 32px Controls */}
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
                {/* Huge Bank-Balance Typography */}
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

                {/* Symmetrical 2-Column Bank Account Sub-Metrics */}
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

            {/* Primary CTA Right at the Top Card — Single Balanced Line */}
            <div className="space-y-2.5">
              <button
                id="btn_donation_open_trakteer"
                type="button"
                onClick={handleOpenTrakteer}
                className={`w-full min-h-[48px] rounded-xl px-4 py-3 flex items-center justify-center gap-2 text-xs sm:text-[13px] font-extrabold uppercase tracking-wider whitespace-nowrap cursor-pointer active:scale-[0.99] transition-all ${BTN_PRIMARY_FINTECH}`}
              >
                <HandHeart className="w-4 h-4 shrink-0" />
                <span>Donasi via Trakteer</span>
                <ArrowUpRight className="w-4 h-4 shrink-0" />
              </button>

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

              <p className="text-[11px] leading-relaxed text-[#737373] dark:text-[#8a8a8a] text-center">
                QRIS · GoPay · OVO · DANA · ShopeePay · Transfer Bank
              </p>
            </div>
          </section>

          {/* 2. MUTASI DONASI MINGGU INI ONLY */}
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

          {/* 3. COMMUNITY STATEMENT & OPERATIONAL ALLOCATION */}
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
