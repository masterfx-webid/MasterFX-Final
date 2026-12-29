import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Moon,
  Share2,
  Smartphone,
  Square,
  Sun,
  X,
} from 'lucide-react';
import { AutoSignalItem } from '../types';
import { BTN_PRIMARY_FINTECH, BTN_TAB_ACTIVE_FINTECH } from '../utils/buttonStyles';
import {
  canvasToPngBlob,
  copyCanvasToClipboard,
  downloadCanvasAsPng,
} from '../utils/chartCapture';
import masterfxRobotTransparent from '../assets/images/masterfx_robot_mascot_transparent.png';
import {
  computeRobotPerformanceMetrics,
  getRobotPerformanceFilename,
  loadMasterFxLogoImage,
  loadMasterFxMascotImage,
  PerformanceCardFormat,
  PerformanceCardPeriod,
  PerformanceCardTheme,
  PerformanceOrderMeta,
  renderRobotPerformanceCardCanvas,
} from '../utils/robotPerformanceCard';
import { SkeletonBox } from './SkeletonLoader';

export interface RobotPerformanceShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  signals: AutoSignalItem[];
  metaBySignalId: Map<string, PerformanceOrderMeta>;
  primarySymbol: string;
  activeStrategyTags: string[];
  timeframeText: string;
  lotText: string;
  platformLabel?: string | null;
  currency?: string;
  accountBalance?: number | null;
  accountEquity?: number | null;
  isVpsActive?: boolean;
}

function getInitialCardTheme(): PerformanceCardTheme {
  return 'obsidian';
}

export const RobotPerformanceShareModal: React.FC<RobotPerformanceShareModalProps> = ({
  isOpen,
  onClose,
  signals,
  metaBySignalId,
  primarySymbol,
  activeStrategyTags,
  timeframeText,
  lotText,
  platformLabel = null,
  currency = 'USD',
  accountBalance = null,
  accountEquity = null,
  isVpsActive = false,
}) => {
  const [format, setFormat] = useState<PerformanceCardFormat>('story');
  const [theme, setTheme] = useState<PerformanceCardTheme>(getInitialCardTheme);
  const [period, setPeriod] = useState<PerformanceCardPeriod>('today');
  const [hideMonetary, setHideMonetary] = useState<boolean>(false);

  const [currentCanvas, setCurrentCanvas] = useState<HTMLCanvasElement | null>(null);
  const [preparedBlob, setPreparedBlob] = useState<Blob | null>(null);
  const [preparedBlobUrl, setPreparedBlobUrl] = useState<string | null>(null);
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [renderFailed, setRenderFailed] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [isCopying, setIsCopying] = useState<boolean>(false);
  const [downloaded, setDownloaded] = useState<boolean>(false);
  const [sharedOk, setSharedOk] = useState<boolean>(false);
  const [logoImg, setLogoImg] = useState<HTMLImageElement | null>(null);
  const [mascotImg, setMascotImg] = useState<HTMLImageElement | null>(null);
  const [fontsReady, setFontsReady] = useState<boolean>(false);

  const wasOpenRef = useRef<boolean>(false);

  const hasAnyMoney = useMemo(() => {
    for (const sig of signals) {
      const m = metaBySignalId.get(sig.id);
      if (typeof m?.netProfit === 'number' && Number.isFinite(m.netProfit)) {
        return true;
      }
    }
    return false;
  }, [signals, metaBySignalId]);

  const previewSummary = useMemo(
    () =>
      computeRobotPerformanceMetrics(
        signals,
        metaBySignalId,
        period,
        accountBalance,
        hideMonetary || !hasAnyMoney
      ),
    [signals, metaBySignalId, period, accountBalance, hideMonetary, hasAnyMoney]
  );

  // Sync default card theme once when opening
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setTheme(getInitialCardTheme());
      setCopied(false);
      setDownloaded(false);
      setSharedOk(false);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  // Preload brand logo & web fonts once while open
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    void loadMasterFxLogoImage().then((img) => {
      if (active) setLogoImg(img);
    });
    void loadMasterFxMascotImage(masterfxRobotTransparent).then((img) => {
      if (active) setMascotImg(img);
    });

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      const timer = setTimeout(() => {
        if (active) setFontsReady(true);
      }, 350);
      void document.fonts.ready.then(() => {
        clearTimeout(timer);
        if (active) setFontsReady(true);
      });
    } else {
      setFontsReady(true);
    }

    return () => {
      active = false;
    };
  }, [isOpen]);

  // Render high-DPI canvas whenever card configuration or data changes
  useEffect(() => {
    if (!isOpen) {
      setCurrentCanvas(null);
      setIsRendering(false);
      setRenderFailed(false);
      return;
    }

    let cancelled = false;
    setIsRendering(true);
    setRenderFailed(false);
    setCopied(false);
    setDownloaded(false);
    setSharedOk(false);

    const rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      try {
        const canvas = renderRobotPerformanceCardCanvas(
          {
            signals,
            metaBySignalId,
            period,
            format,
            theme,
            hideMonetary: hideMonetary || !hasAnyMoney,
            primarySymbol,
            activeStrategyTags,
            timeframeText,
            lotText,
            platformLabel,
            currency,
            accountBalance,
            accountEquity,
            isVpsActive,
          },
          logoImg,
          mascotImg
        );
        if (cancelled) return;
        setCurrentCanvas(canvas);
        setRenderFailed(false);
      } catch (err) {
        console.error('Error generating robot performance card:', err);
        if (cancelled) return;
        setCurrentCanvas(null);
        setRenderFailed(true);
      } finally {
        if (!cancelled) {
          setIsRendering(false);
        }
      }
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [
    isOpen,
    signals,
    metaBySignalId,
    period,
    format,
    theme,
    hideMonetary,
    hasAnyMoney,
    primarySymbol,
    activeStrategyTags,
    timeframeText,
    lotText,
    platformLabel,
    currency,
    accountBalance,
    accountEquity,
    isVpsActive,
    logoImg,
    mascotImg,
    fontsReady,
  ]);

  // Pre-encode PNG Blob & ObjectURL in background for instant download/share
  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;

    setPreparedBlob(null);
    setPreparedBlobUrl(null);

    if (!currentCanvas) return;

    void canvasToPngBlob(currentCanvas).then((blob) => {
      if (cancelled || !blob) return;
      createdUrl = URL.createObjectURL(blob);
      setPreparedBlob(blob);
      setPreparedBlobUrl(createdUrl);
    });

    return () => {
      cancelled = true;
      if (createdUrl) {
        try {
          URL.revokeObjectURL(createdUrl);
        } catch {
          // ignore
        }
      }
    };
  }, [currentCanvas]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const filename = getRobotPerformanceFilename(primarySymbol, period, format);

  const canNativeShareFiles = (() => {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') return false;
    if (!preparedBlob) return false;
    try {
      const f = new File([preparedBlob], filename, { type: 'image/png' });
      return !navigator.canShare || navigator.canShare({ files: [f] });
    } catch {
      return false;
    }
  })();

  const handleCopy = async () => {
    if (!currentCanvas || isCopying) return;
    setIsCopying(true);
    try {
      const ok = await copyCanvasToClipboard(currentCanvas, preparedBlob);
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 2400);
      } else {
        const dlOk = downloadCanvasAsPng(currentCanvas, filename, preparedBlobUrl);
        if (dlOk) {
          setDownloaded(true);
          setTimeout(() => setDownloaded(false), 2400);
        }
      }
    } finally {
      setIsCopying(false);
    }
  };

  const handleNativeShare = async () => {
    if (!preparedBlob || typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      if (currentCanvas) {
        const ok = downloadCanvasAsPng(currentCanvas, filename, preparedBlobUrl);
        if (ok) {
          setDownloaded(true);
          setTimeout(() => setDownloaded(false), 2400);
        }
      }
      return;
    }

    try {
      const file = new File([preparedBlob], filename, { type: 'image/png' });
      await navigator.share({
        files: [file],
        title: `Performa Robot MasterFX — ${primarySymbol}`,
        text: `AI Robot Trading Performance (${previewSummary.periodLabel}) · ${previewSummary.totalTrades} transaksi · Win rate ${previewSummary.winRate}%`,
      });
      setSharedOk(true);
      setTimeout(() => setSharedOk(false), 2400);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      if (currentCanvas) {
        const ok = downloadCanvasAsPng(currentCanvas, filename, preparedBlobUrl);
        if (ok) {
          setDownloaded(true);
          setTimeout(() => setDownloaded(false), 2400);
        }
      }
    }
  };

  const handleDownloadClick = (e: React.MouseEvent<HTMLAnchorElement | HTMLButtonElement>) => {
    if (!currentCanvas) {
      e.preventDefault();
      return;
    }
    if (preparedBlobUrl && e.currentTarget.tagName === 'A') {
      const supportsAnchorDownload = 'download' in HTMLAnchorElement.prototype;
      if (!supportsAnchorDownload && canNativeShareFiles) {
        e.preventDefault();
        void handleNativeShare();
        return;
      }
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2400);
      return;
    }
    e.preventDefault();
    const ok = downloadCanvasAsPng(currentCanvas, filename, preparedBlobUrl);
    if (ok) {
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2400);
    }
  };

  return (
    <div
      id="robot_performance_share_modal_wrapper"
      className="fixed inset-0 z-[100] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
    >
      {/* Dimmed Backdrop */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        className="fixed inset-0 bg-[#131722]/65 cursor-pointer"
      />

      {/* Slide-Up Bottom Sheet */}
      <motion.div
        id="robot_performance_share_sheet"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 32, stiffness: 360, mass: 0.9 }}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-xl mx-auto h-[84dvh] sm:h-[82dvh] max-h-[92dvh] flex flex-col fintech-sheet text-[#131722] dark:text-[#e5e5e5] rounded-t-2xl sm:rounded-2xl sm:mb-4 overflow-hidden"
      >
        {/* Floating Split Capsule Header */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
          <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
            <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
              <Share2 className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                Share Performa
              </span>
              <h2 className="text-[13px] sm:text-sm font-black text-[#131722] dark:text-[#e5e5e5] tracking-tight uppercase truncate leading-tight">
                AI Performance Card
              </h2>
            </div>
          </div>

          <button
            type="button"
            id="btn_robot_share_close"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            aria-label="Tutup"
            className="pointer-events-auto w-[50px] h-[50px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#737373] dark:text-[#8a8a8a] hover:text-[#ffffff] hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Scrollable Body */}
        <div className="relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 sm:px-4 pt-[68px] pb-[84px] flex flex-col items-center gap-3">
          {/* Card Preview Stage */}
          <div className="w-full flex-1 min-h-[260px] flex items-center justify-center">
            {isRendering && !preparedBlobUrl ? (
              <div className="w-full max-w-[300px] flex flex-col items-center gap-2">
                <SkeletonBox
                  className={
                    format === 'story'
                      ? 'w-[220px] h-[390px] rounded-2xl'
                      : 'w-[280px] h-[350px] rounded-2xl'
                  }
                />
              </div>
            ) : renderFailed ? (
              <div className="text-center py-10 text-xs font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
                Gagal membuat gambar kartu performa.
              </div>
            ) : preparedBlobUrl ? (
              <div className="relative max-w-full flex items-center justify-center group">
                <img
                  src={preparedBlobUrl}
                  alt={`Kartu Performa Robot MasterFX ${primarySymbol}`}
                  className={`w-auto max-w-full object-contain rounded-xl border border-[#e5e5e5] dark:border-white/10 block select-auto ${
                    format === 'story'
                      ? 'max-h-[50dvh] sm:max-h-[52dvh]'
                      : 'max-h-[46dvh] sm:max-h-[48dvh]'
                  }`}
                />
                <a
                  href={preparedBlobUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="Buka Gambar Resolusi Penuh"
                  className="absolute top-2 right-2 p-2 rounded-lg fintech-capsule text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            ) : (
              <SkeletonBox
                className={
                  format === 'story'
                    ? 'w-[220px] h-[390px] rounded-2xl'
                    : 'w-[280px] h-[350px] rounded-2xl'
                }
              />
            )}
          </div>

          {/* Compact Customization Toolbar */}
          <div className="w-full flex flex-col gap-2 pt-1 shrink-0">
            {/* Row 1: Period Segmented Control */}
            <div className="w-full grid grid-cols-3 gap-1 p-1 rounded-xl fintech-subcard">
              {(
                [
                  { id: 'today', label: 'Hari Ini' },
                  { id: 'week', label: '7 Hari' },
                  { id: 'all', label: 'Semua' },
                ] as Array<{ id: PerformanceCardPeriod; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriod(opt.id)}
                  className={`h-8 rounded-lg text-[11px] font-mono-num font-bold whitespace-nowrap transition-colors cursor-pointer ${
                    period === opt.id
                      ? BTN_TAB_ACTIVE_FINTECH
                      : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {/* Row 2: Format + Theme + Privacy */}
            <div className="flex items-center gap-2">
              <div className="flex-1 grid grid-cols-2 gap-1 p-1 rounded-xl fintech-subcard">
                <button
                  type="button"
                  onClick={() => setFormat('story')}
                  className={`h-8 px-2 rounded-lg text-[11px] font-mono-num font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                    format === 'story'
                      ? BTN_TAB_ACTIVE_FINTECH
                      : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                  }`}
                >
                  <Smartphone className="w-3.5 h-3.5 shrink-0" />
                  <span>9:16</span>
                </button>
                <button
                  type="button"
                  onClick={() => setFormat('feed')}
                  className={`h-8 px-2 rounded-lg text-[11px] font-mono-num font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                    format === 'feed'
                      ? BTN_TAB_ACTIVE_FINTECH
                      : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                  }`}
                >
                  <Square className="w-3.5 h-3.5 shrink-0" />
                  <span>4:5</span>
                </button>
              </div>

              <div className="flex-1 grid grid-cols-2 gap-1 p-1 rounded-xl fintech-subcard">
                <button
                  type="button"
                  onClick={() => setTheme('light')}
                  className={`h-8 px-2 rounded-lg text-[11px] font-mono-num font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                    theme === 'light'
                      ? BTN_TAB_ACTIVE_FINTECH
                      : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5 shrink-0" />
                  <span>Light</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('obsidian')}
                  className={`h-8 px-2 rounded-lg text-[11px] font-mono-num font-bold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                    theme === 'obsidian'
                      ? BTN_TAB_ACTIVE_FINTECH
                      : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5 shrink-0" />
                  <span>Dark</span>
                </button>
              </div>

              <button
                type="button"
                disabled={!hasAnyMoney}
                onClick={() => setHideMonetary((prev) => !prev)}
                title={hideMonetary ? 'Tampilkan nominal uang' : 'Sembunyikan nominal uang (tampilkan pips)'}
                aria-label={hideMonetary ? 'Tampilkan nominal uang' : 'Sembunyikan nominal uang'}
                className={`h-10 w-10 rounded-xl fintech-subcard flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-40 ${
                  hideMonetary ? 'text-[#ea580c] dark:text-[#fb923c]' : 'text-[#525252] dark:text-[#d4d4d4]'
                }`}
              >
                {hideMonetary || !hasAnyMoney ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Floating Split Capsule Footer */}
        <div
          className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-4 pt-2 fintech-floating-footer flex items-center justify-between gap-2 select-none"
          style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
        >
          <button
            type="button"
            id="btn_robot_share_copy"
            onClick={() => void handleCopy()}
            disabled={!currentCanvas || isCopying}
            className="pointer-events-auto relative h-[48px] sm:h-[50px] px-4 rounded-full flex items-center justify-center gap-2 text-xs font-mono-num font-bold uppercase tracking-wider fintech-capsule hover:bg-[#e6e6e6] dark:hover:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] transition-all cursor-pointer active:scale-95 disabled:opacity-50 shrink-0"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-[#059669]" />
                <span className="text-[#059669]">Tersalin</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 text-[#737373] dark:text-[#8a8a8a]" />
                <span>Salin</span>
              </>
            )}
          </button>

          {canNativeShareFiles && (
            <button
              type="button"
              id="btn_robot_share_native"
              onClick={() => void handleNativeShare()}
              disabled={!preparedBlob}
              className="pointer-events-auto relative flex-1 h-[48px] sm:h-[50px] px-4 rounded-full flex items-center justify-center gap-2 text-xs font-mono-num font-bold uppercase tracking-wider fintech-capsule hover:bg-[#e6e6e6] dark:hover:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] transition-all cursor-pointer active:scale-95 disabled:opacity-50"
            >
              {sharedOk ? (
                <>
                  <Check className="w-4 h-4 text-[#059669]" />
                  <span className="text-[#059669]">Terkirim</span>
                </>
              ) : (
                <>
                  <Share2 className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                  <span>Bagikan</span>
                </>
              )}
            </button>
          )}

          {currentCanvas && preparedBlobUrl ? (
            <a
              id="btn_robot_share_download"
              href={preparedBlobUrl}
              download={filename}
              rel="noopener"
              onClick={handleDownloadClick}
              className={`pointer-events-auto relative flex-1 h-[48px] sm:h-[50px] px-4 rounded-full flex items-center justify-center gap-2 text-xs font-mono-num font-black uppercase tracking-wider ${BTN_PRIMARY_FINTECH} transition-all cursor-pointer active:scale-95 no-underline`}
            >
              {downloaded ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Tersimpan</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>Unduh PNG</span>
                </>
              )}
            </a>
          ) : (
            <button
              type="button"
              id="btn_robot_share_download_btn"
              onClick={handleDownloadClick}
              disabled={!currentCanvas}
              className={`pointer-events-auto relative flex-1 h-[48px] sm:h-[50px] px-4 rounded-full flex items-center justify-center gap-2 text-xs font-mono-num font-black uppercase tracking-wider ${BTN_PRIMARY_FINTECH} transition-all cursor-pointer active:scale-95 disabled:opacity-50`}
            >
              {downloaded ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Tersimpan</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>Unduh PNG</span>
                </>
              )}
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
};
