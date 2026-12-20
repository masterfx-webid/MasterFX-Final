import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import {
  X,
  Download,
  Copy,
  Check,
  ExternalLink,
  Camera,
  Smartphone,
  Monitor,
} from 'lucide-react';
import { BTN_TAB_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import { SymbolInfo } from '../types';
import {
  ChartCaptureOptions,
  canvasToPngBlob,
  downloadCanvasAsPng,
  copyCanvasToClipboard,
  getFormattedSnapshotFilename,
} from '../utils/chartCapture';
import { SkeletonBox } from './SkeletonLoader';

export interface ChartSnapshotModalProps {
  isOpen: boolean;
  onClose: () => void;
  onGenerateCanvas: (options: ChartCaptureOptions) => HTMLCanvasElement | null;
  currentSymbol: SymbolInfo;
  granularity?: number;
  livePrice?: number | null;
  openPrice?: number | null;
  theme?: 'dark' | 'light' | 'black' | 'cream' | 'sand' | 'warm_light' | string;
}

type SnapshotPreset = 'mobile' | 'desktop';

function getViewportPreset(): SnapshotPreset {
  if (typeof window !== 'undefined' && window.innerWidth < 768) {
    return 'mobile';
  }
  return 'desktop';
}

export const ChartSnapshotModal: React.FC<ChartSnapshotModalProps> = ({
  isOpen,
  onClose,
  onGenerateCanvas,
  currentSymbol,
  granularity = 900,
  livePrice = null,
  openPrice = null,
  theme = 'light',
}) => {
  const [preset, setPreset] = useState<SnapshotPreset>(getViewportPreset);
  const [currentCanvas, setCurrentCanvas] = useState<HTMLCanvasElement | null>(null);
  const [preparedBlob, setPreparedBlob] = useState<Blob | null>(null);
  const [preparedBlobUrl, setPreparedBlobUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [isCopying, setIsCopying] = useState<boolean>(false);
  const [downloaded, setDownloaded] = useState<boolean>(false);
  const [isCapturing, setIsCapturing] = useState<boolean>(false);
  const [captureFailed, setCaptureFailed] = useState<boolean>(false);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const wasOpenRef = useRef<boolean>(false);

  const latestPropsRef = useRef({
    onGenerateCanvas,
    currentSymbol,
    granularity,
    livePrice,
    openPrice,
    theme,
  });
  latestPropsRef.current = {
    onGenerateCanvas,
    currentSymbol,
    granularity,
    livePrice,
    openPrice,
    theme,
  };

  // Always default to the current device screen aspect when opening
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setPreset(getViewportPreset());
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  const handleSelectPreset = (nextPreset: SnapshotPreset) => {
    setPreset(nextPreset);
  };

  // Capture when modal opens or user switches size preset (never re-triggers on livePrice ticks)
  useEffect(() => {
    if (!isOpen) {
      setCurrentCanvas(null);
      setIsCapturing(false);
      setCaptureFailed(false);
      return;
    }

    let cancelled = false;
    setCopied(false);
    setDownloaded(false);
    setIsCapturing(true);
    setCaptureFailed(false);

    const rafId = requestAnimationFrame(() => {
      if (cancelled) return;
      try {
        const p = latestPropsRef.current;
        const canvas = p.onGenerateCanvas({
          includeHeader: true,
          includeSmc: true,
          includeWatermark: true,
          symbolInfo: p.currentSymbol,
          granularity: p.granularity,
          livePrice: p.livePrice,
          openPrice: p.openPrice,
          theme: p.theme,
          preset,
        });

        if (cancelled) return;
        setCurrentCanvas(canvas || null);
        setCaptureFailed(!canvas);
      } catch (err) {
        console.error('Error generating chart snapshot:', err);
        if (cancelled) return;
        setCurrentCanvas(null);
        setCaptureFailed(true);
      } finally {
        if (!cancelled) {
          setIsCapturing(false);
        }
      }
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [isOpen, preset]);

  // Pre-encode PNG Blob & ObjectURL in background right after capture so tapping "Unduh PNG" is 100% synchronous
  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;

    setPreparedBlob(null);
    setPreparedBlobUrl(null);

    if (!currentCanvas) {
      return;
    }

    canvasToPngBlob(currentCanvas).then((blob) => {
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

  // Blit canvas directly onto lightweight preview canvas in < 2ms (zero PNG compression delay)
  useEffect(() => {
    if (preparedBlobUrl) return;
    const previewEl = previewCanvasRef.current;
    if (!previewEl || !currentCanvas) return;

    const maxPreviewDim = 1440;
    const scaleDown = Math.min(1, maxPreviewDim / Math.max(currentCanvas.width, currentCanvas.height));
    const previewW = Math.round(currentCanvas.width * scaleDown);
    const previewH = Math.round(currentCanvas.height * scaleDown);
    previewEl.width = previewW;
    previewEl.height = previewH;

    const ctx = previewEl.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(currentCanvas, 0, 0, previewW, previewH);
    }
  }, [currentCanvas, preparedBlobUrl]);

  const snapshotFilename = getFormattedSnapshotFilename(currentSymbol.code, granularity);

  // Handle synchronous fallback download when native <a> blob URL isn't ready yet
  const handleDownloadClick = (e: React.MouseEvent<HTMLAnchorElement | HTMLButtonElement>) => {
    if (!currentCanvas) {
      e.preventDefault();
      return;
    }
    if (preparedBlobUrl && e.currentTarget.tagName === 'A') {
      const supportsAnchorDownload = 'download' in HTMLAnchorElement.prototype;
      if (!supportsAnchorDownload && preparedBlob && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        e.preventDefault();
        try {
          const file = new File([preparedBlob], snapshotFilename, { type: 'image/png' });
          if (!navigator.canShare || navigator.canShare({ files: [file] })) {
            navigator.share({ files: [file], title: snapshotFilename }).catch(() => {});
          }
        } catch {
          // ignore
        }
      }
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2500);
      return;
    }

    e.preventDefault();
    const ok = downloadCanvasAsPng(currentCanvas, snapshotFilename, preparedBlobUrl);
    if (ok) {
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2500);
    }
  };

  // Handle Copy to Clipboard action (synchronous user gesture preserved)
  const handleCopy = async () => {
    if (!currentCanvas || isCopying) return;
    setIsCopying(true);
    try {
      const success = await copyCanvasToClipboard(currentCanvas, preparedBlob);
      if (success) {
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } else {
        const ok = downloadCanvasAsPng(currentCanvas, snapshotFilename, preparedBlobUrl);
        if (ok) {
          setDownloaded(true);
          setTimeout(() => setDownloaded(false), 2500);
        }
      }
    } finally {
      setIsCopying(false);
    }
  };

  // Keyboard shortcut listener (Escape to close)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      id="chart_snapshot_bottom_modal_wrapper"
      className="fixed inset-0 z-[100] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
    >
      {/* Dimmed Backdrop */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            onClose();
          }
        }}
        className="fixed inset-0 bg-[#121110]/65 cursor-pointer"
      />

      {/* Slide-Up Bottom Sheet */}
      <motion.div
        id="chart_snapshot_sheet_card"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-xl mx-auto h-[66dvh] sm:h-[68dvh] max-h-[88dvh] flex flex-col fintech-sheet text-[#121110] dark:text-[#f5f2eb] rounded-t-2xl sm:rounded-2xl sm:mb-4 overflow-hidden"
      >
        <div className="absolute inset-0 pointer-events-none opacity-20 dark:opacity-5 editorial-ledger-lines z-0" />

        {/* Floating Split Capsule Header */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
          <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
            <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
              <Camera className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                TANGKAP LAYAR
              </span>
              <h2 className="text-[13px] sm:text-sm font-black text-[#121110] dark:text-[#f5f2eb] tracking-tight uppercase truncate leading-tight">
                UNDUH GAMBAR CHART
              </h2>
            </div>
          </div>

          <div
            className="pointer-events-auto relative flex items-center gap-1.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            onTouchStart={(e) => e.stopPropagation()}
          >
            <div className="h-[50px] p-[5px] rounded-full fintech-capsule flex items-center shrink-0">
              <div className="inline-flex items-center rounded-full overflow-hidden fintech-subcard">
                <button
                  type="button"
                  id="btn_snapshot_preset_mobile"
                  aria-pressed={preset === 'mobile'}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSelectPreset('mobile');
                  }}
                  className={`w-[38px] h-[38px] flex items-center justify-center transition-colors cursor-pointer bg-transparent ${
                    preset === 'mobile'
                      ? BTN_TAB_ACTIVE_FINTECH
                      : 'text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb]'
                  }`}
                  title="Sesuai Layar HP"
                  aria-label="Sesuai Layar HP"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  id="btn_snapshot_preset_desktop"
                  aria-pressed={preset === 'desktop'}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSelectPreset('desktop');
                  }}
                  className={`w-[38px] h-[38px] flex items-center justify-center border-l border-[#ded6c5] dark:border-[#302b26] transition-colors cursor-pointer bg-transparent ${
                    preset === 'desktop'
                      ? BTN_TAB_ACTIVE_FINTECH
                      : 'text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb]'
                  }`}
                  title="Sesuai Layar Laptop / Desktop"
                  aria-label="Sesuai Layar Laptop / Desktop"
                >
                  <Monitor className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <button
              type="button"
              id="btn_snapshot_close"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              aria-label="Tutup"
              className="w-[50px] h-[50px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#716d66] dark:text-[#a69e91] hover:text-[#faf7ef] hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Sheet Body: Instant Preview with Stable Stage Height */}
        <div className="relative z-10 flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 sm:px-4 pt-[70px] pb-[84px] flex items-center justify-center">
          {isCapturing ? (
            <div aria-busy="true" aria-label="Menangkap gambar chart" className="w-full max-w-[340px] flex flex-col items-center gap-2.5 py-2">
              <SkeletonBox className="w-full h-56 sm:h-64 rounded-xl" />
            </div>
          ) : currentCanvas ? (
            <div className="relative max-w-full max-h-full flex items-center justify-center group">
              {preparedBlobUrl ? (
                <img
                  src={preparedBlobUrl}
                  alt="Chart Snapshot Preview"
                  className="max-h-[44dvh] sm:max-h-[48dvh] w-auto max-w-full object-contain rounded-xl border border-[#ded6c5] dark:border-[#f5f2eb]/15 bg-[#faf7ef] block select-auto"
                />
              ) : (
                <canvas
                  ref={previewCanvasRef}
                  aria-label="Chart Snapshot Preview"
                  className="max-h-[44dvh] sm:max-h-[48dvh] w-auto max-w-full object-contain rounded-xl border border-[#ded6c5] dark:border-[#f5f2eb]/15 bg-[#faf7ef] block"
                />
              )}

              {preparedBlobUrl && (
                <div className="absolute top-2 right-2 flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-opacity">
                  <a
                    href={preparedBlobUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Buka Gambar Resolusi Penuh di Tab Baru"
                    className="p-1.5 rounded-lg fintech-capsule text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c] transition-colors cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}
            </div>
          ) : !captureFailed ? (
            <div aria-busy="true" aria-label="Menangkap gambar chart" className="w-full max-w-[340px] flex flex-col items-center gap-2.5 py-2">
              <SkeletonBox className="w-full h-56 sm:h-64 rounded-xl" />
            </div>
          ) : (
            <span className="text-xs font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91] py-10">
              Chart belum tersedia untuk ditangkap.
            </span>
          )}
        </div>

        {/* Floating Split Capsule Footer: Action Buttons */}
        <div
          className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-4 pt-2 fintech-floating-footer flex items-center justify-between gap-2.5 select-none"
          style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
        >
          <button
            type="button"
            onClick={handleCopy}
            disabled={!currentCanvas || isCopying}
            className={`pointer-events-auto relative flex-1 h-[48px] sm:h-[50px] px-4 rounded-full flex items-center justify-center gap-2 text-xs font-mono-num font-bold uppercase tracking-wider fintech-capsule hover:bg-[#eae3d5] dark:hover:bg-[#2a2621] text-[#121110] dark:text-[#f5f2eb] transition-all cursor-pointer active:scale-95 disabled:opacity-50 ${isCopying || (isCapturing && !captureFailed) ? 'mfx-btn-skeleton !opacity-95' : ''}`}
          >
            {copied ? (
              <>
                <Check className="w-4 h-4 text-[#059669]" />
                <span className="text-[#059669]">Tersalin!</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 text-[#716d66] dark:text-[#a69e91]" />
                <span>Salin Gambar</span>
              </>
            )}
          </button>

          {currentCanvas && preparedBlobUrl ? (
            <a
              href={preparedBlobUrl}
              download={snapshotFilename}
              rel="noopener"
              onClick={handleDownloadClick}
              className={`pointer-events-auto relative flex-1 h-[48px] sm:h-[50px] px-4 rounded-full flex items-center justify-center gap-2 text-xs font-mono-num font-black uppercase tracking-wider ${BTN_PRIMARY_FINTECH} transition-all cursor-pointer active:scale-95 no-underline`}
            >
              {downloaded ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Tersimpan!</span>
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
              onClick={handleDownloadClick}
              disabled={!currentCanvas}
              className={`pointer-events-auto relative flex-1 h-[48px] sm:h-[50px] px-4 rounded-full flex items-center justify-center gap-2 text-xs font-mono-num font-black uppercase tracking-wider ${BTN_PRIMARY_FINTECH} transition-all cursor-pointer active:scale-95 disabled:opacity-50 ${(currentCanvas && !preparedBlobUrl) || (isCapturing && !captureFailed) ? 'mfx-btn-skeleton !opacity-95' : ''}`}
            >
              {downloaded ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>Tersimpan!</span>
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
