import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Moon,
  Share2,
  SlidersHorizontal,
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
import masterfxRobotFlying from '../assets/images/mfx_robot_flying_full_transparent.png';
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
  initialPeriod?: PerformanceCardPeriod;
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
  initialPeriod = 'today',
}) => {
  const [format, setFormat] = useState<PerformanceCardFormat>('story');
  const [theme, setTheme] = useState<PerformanceCardTheme>(getInitialCardTheme);
  const [period, setPeriod] = useState<PerformanceCardPeriod>(initialPeriod);
  const [hideMonetary, setHideMonetary] = useState<boolean>(false);
  const [showOptionsMenu, setShowOptionsMenu] = useState<boolean>(false);

  const [displayBlobUrl, setDisplayBlobUrl] = useState<string | null>(null);
  const [preparedBlob, setPreparedBlob] = useState<Blob | null>(null);
  const [currentCanvas, setCurrentCanvas] = useState<HTMLCanvasElement | null>(null);
  const [isUpdating, setIsUpdating] = useState<boolean>(false);
  const [renderFailed, setRenderFailed] = useState<boolean>(false);
  const [copied, setCopied] = useState<boolean>(false);
  const [isCopying, setIsCopying] = useState<boolean>(false);
  const [downloaded, setDownloaded] = useState<boolean>(false);
  const [sharedOk, setSharedOk] = useState<boolean>(false);
  const [assetsReady, setAssetsReady] = useState<boolean>(false);

  const wasOpenRef = useRef<boolean>(false);
  const logoImgRef = useRef<HTMLImageElement | null>(null);
  const mascotImgRef = useRef<HTMLImageElement | null>(null);
  const activeObjectUrlRef = useRef<string | null>(null);
  const optionsMenuRef = useRef<HTMLDivElement | null>(null);
  const optionsButtonRef = useRef<HTMLButtonElement | null>(null);
  const renderSeqRef = useRef<number>(0);

  // Keep fresh data refs so re-renders from live ticks never churn the canvas effect
  const latestDataRef = useRef({
    signals,
    metaBySignalId,
    primarySymbol,
    activeStrategyTags,
    timeframeText,
    lotText,
    platformLabel,
    currency,
    accountBalance,
    accountEquity,
    isVpsActive,
  });
  latestDataRef.current = {
    signals,
    metaBySignalId,
    primarySymbol,
    activeStrategyTags,
    timeframeText,
    lotText,
    platformLabel,
    currency,
    accountBalance,
    accountEquity,
    isVpsActive,
  };

  const strategyTagsKey = activeStrategyTags.join('|');

  const hasAnyMoney = useMemo(() => {
    for (const sig of signals) {
      const m = metaBySignalId.get(sig.id);
      if (typeof m?.netProfit === 'number' && Number.isFinite(m.netProfit)) {
        return true;
      }
    }
    return false;
  }, [signals, metaBySignalId]);

  // Primitive data fingerprint so live ticks with identical numbers NEVER cause a flash/re-encode
  const dataFingerprint = useMemo(() => {
    let closedCount = 0;
    let pipsSum = 0;
    let moneySum = 0;
    let lastTs = 0;
    for (const sig of signals) {
      if (sig.isClosed) closedCount += 1;
      if (Number.isFinite(sig.resultPips)) pipsSum += sig.resultPips;
      const m = metaBySignalId.get(sig.id);
      if (typeof m?.netProfit === 'number' && Number.isFinite(m.netProfit)) {
        moneySum += m.netProfit;
      }
      const ts = sig.closedAtSec ?? sig.createdAtSec ?? 0;
      if (ts > lastTs) lastTs = ts;
    }
    const balKey =
      typeof accountBalance === 'number' && Number.isFinite(accountBalance)
        ? accountBalance.toFixed(2)
        : 'none';
    return [
      signals.length,
      closedCount,
      pipsSum.toFixed(1),
      moneySum.toFixed(2),
      lastTs,
      balKey,
      currency,
      primarySymbol,
      strategyTagsKey,
      timeframeText,
      lotText,
      platformLabel || '',
      isVpsActive ? '1' : '0',
    ].join('::');
  }, [
    signals,
    metaBySignalId,
    accountBalance,
    currency,
    primarySymbol,
    strategyTagsKey,
    timeframeText,
    lotText,
    platformLabel,
    isVpsActive,
  ]);

  // Reset transient feedback once when opening
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      setTheme(getInitialCardTheme());
      setPeriod(initialPeriod);
      setShowOptionsMenu(false);
      setCopied(false);
      setDownloaded(false);
      setSharedOk(false);
      setRenderFailed(false);
    }
    if (!isOpen && wasOpenRef.current) {
      setShowOptionsMenu(false);
    }
    wasOpenRef.current = isOpen;
  }, [isOpen, initialPeriod]);

  // Preload brand logo, robot mascot & web fonts ONCE per modal open
  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    const loadAll = async () => {
      const fontPromise =
        typeof document !== 'undefined' && document.fonts?.ready
          ? Promise.race([
              document.fonts.ready.catch(() => undefined),
              new Promise<void>((resolve) => setTimeout(resolve, 350)),
            ])
          : Promise.resolve();

      const [logo, mascot] = await Promise.all([
        loadMasterFxLogoImage(),
        loadMasterFxMascotImage(masterfxRobotFlying),
        fontPromise,
      ]);
      if (!active) return;
      logoImgRef.current = logo;
      mascotImgRef.current = mascot;
      setAssetsReady(true);
    };

    void loadAll();
    return () => {
      active = false;
    };
  }, [isOpen]);

  // Render card & atomically swap preview URL (ZERO blanking / ZERO flicker!)
  useEffect(() => {
    if (!isOpen) return;

    const mySeq = ++renderSeqRef.current;
    let cancelled = false;
    setIsUpdating(true);
    setRenderFailed(false);

    const rafId = requestAnimationFrame(() => {
      if (cancelled || mySeq !== renderSeqRef.current) return;
      try {
        const d = latestDataRef.current;
        const canvas = renderRobotPerformanceCardCanvas(
          {
            signals: d.signals,
            metaBySignalId: d.metaBySignalId,
            period,
            format,
            theme,
            hideMonetary: hideMonetary || !hasAnyMoney,
            primarySymbol: d.primarySymbol,
            activeStrategyTags: d.activeStrategyTags,
            timeframeText: d.timeframeText,
            lotText: d.lotText,
            platformLabel: d.platformLabel,
            currency: d.currency,
            accountBalance: d.accountBalance,
            accountEquity: d.accountEquity,
            isVpsActive: d.isVpsActive,
          },
          logoImgRef.current,
          mascotImgRef.current
        );

        void canvasToPngBlob(canvas).then((blob) => {
          if (cancelled || mySeq !== renderSeqRef.current) return;
          if (!blob) {
            setIsUpdating(false);
            if (!activeObjectUrlRef.current) setRenderFailed(true);
            return;
          }

          const nextUrl = URL.createObjectURL(blob);
          const prevUrl = activeObjectUrlRef.current;
          activeObjectUrlRef.current = nextUrl;

          setCurrentCanvas(canvas);
          setPreparedBlob(blob);
          setDisplayBlobUrl(nextUrl);
          setIsUpdating(false);
          setRenderFailed(false);

          if (prevUrl && prevUrl !== nextUrl) {
            setTimeout(() => {
              try {
                URL.revokeObjectURL(prevUrl);
              } catch {
                // ignore
              }
            }, 300);
          }
        });
      } catch (err) {
        console.error('Error generating robot performance card:', err);
        if (cancelled || mySeq !== renderSeqRef.current) return;
        setIsUpdating(false);
        if (!activeObjectUrlRef.current) setRenderFailed(true);
      }
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
    };
  }, [isOpen, period, format, theme, hideMonetary, hasAnyMoney, dataFingerprint, assetsReady]);

  // Revoke final object URL only on unmount
  useEffect(() => {
    return () => {
      if (activeObjectUrlRef.current) {
        try {
          URL.revokeObjectURL(activeObjectUrlRef.current);
        } catch {
          // ignore
        }
        activeObjectUrlRef.current = null;
      }
    };
  }, []);

  // Close dropdown on outside click
  useEffect(() => {
    if (!showOptionsMenu) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (
        optionsMenuRef.current?.contains(target) ||
        optionsButtonRef.current?.contains(target)
      ) {
        return;
      }
      setShowOptionsMenu(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [showOptionsMenu]);

  // Close on Escape
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showOptionsMenu) {
          setShowOptionsMenu(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, showOptionsMenu, onClose]);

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
        setTimeout(() => setCopied(false), 2200);
      } else {
        const dlOk = downloadCanvasAsPng(currentCanvas, filename, displayBlobUrl);
        if (dlOk) {
          setDownloaded(true);
          setTimeout(() => setDownloaded(false), 2200);
        }
      }
    } finally {
      setIsCopying(false);
    }
  };

  const handleNativeShare = async () => {
    if (!preparedBlob || typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
      if (currentCanvas) {
        const ok = downloadCanvasAsPng(currentCanvas, filename, displayBlobUrl);
        if (ok) {
          setDownloaded(true);
          setTimeout(() => setDownloaded(false), 2200);
        }
      }
      return;
    }

    const summary = computeRobotPerformanceMetrics(
      signals,
      metaBySignalId,
      period,
      accountBalance,
      hideMonetary || !hasAnyMoney
    );

    try {
      const file = new File([preparedBlob], filename, { type: 'image/png' });
      await navigator.share({
        files: [file],
        title: `Performa Robot MasterFX — ${primarySymbol}`,
        text: `AI Robot Trading Performance (${summary.periodLabel}) · ${summary.totalTrades} transaksi · Win rate ${summary.winRate}%`,
      });
      setSharedOk(true);
      setTimeout(() => setSharedOk(false), 2200);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      if (currentCanvas) {
        const ok = downloadCanvasAsPng(currentCanvas, filename, displayBlobUrl);
        if (ok) {
          setDownloaded(true);
          setTimeout(() => setDownloaded(false), 2200);
        }
      }
    }
  };

  const handleDownloadClick = (e: React.MouseEvent<HTMLAnchorElement | HTMLButtonElement>) => {
    if (!currentCanvas) {
      e.preventDefault();
      return;
    }
    if (displayBlobUrl && e.currentTarget.tagName === 'A') {
      const supportsAnchorDownload = 'download' in HTMLAnchorElement.prototype;
      if (!supportsAnchorDownload && canNativeShareFiles) {
        e.preventDefault();
        void handleNativeShare();
        return;
      }
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2200);
      return;
    }
    e.preventDefault();
    const ok = downloadCanvasAsPng(currentCanvas, filename, displayBlobUrl);
    if (ok) {
      setDownloaded(true);
      setTimeout(() => setDownloaded(false), 2200);
    }
  };

  const periodLabelShort =
    period === 'today' ? 'Hari Ini' : period === 'week' ? '7 Hari' : 'Semua';
  const formatLabelShort = format === 'story' ? '9:16' : '4:5';
  const themeLabelShort = theme === 'obsidian' ? 'Dark' : 'Light';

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
        {/* Floating Split Capsule Header with Customize Dropdown */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-40 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
          <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
            <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
              <Share2 className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                {periodLabelShort} · {formatLabelShort} · {themeLabelShort}
              </span>
              <h2 className="text-[13px] sm:text-sm font-black text-[#131722] dark:text-[#e5e5e5] tracking-tight uppercase truncate leading-tight">
                AI Performance Card
              </h2>
            </div>
          </div>

          <div className="pointer-events-auto relative flex items-center gap-1.5 shrink-0">
            {/* Customize Dropdown Trigger */}
            <button
              ref={optionsButtonRef}
              type="button"
              id="btn_robot_share_options"
              aria-expanded={showOptionsMenu}
              aria-haspopup="true"
              aria-label="Atur Tampilan Kartu"
              title="Ubah periode, ukuran, tema, dan privasi saldo"
              onClick={(e) => {
                e.stopPropagation();
                setShowOptionsMenu((prev) => !prev);
              }}
              className={`w-[50px] h-[50px] rounded-full flex items-center justify-center fintech-capsule transition-colors cursor-pointer active:scale-95 shrink-0 ${
                showOptionsMenu
                  ? 'border-[#ea580c] bg-[#ea580c] text-[#ffffff]'
                  : 'text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
              }`}
            >
              <SlidersHorizontal className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              id="btn_robot_share_close"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
              aria-label="Tutup"
              className="w-[50px] h-[50px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#737373] dark:text-[#8a8a8a] hover:text-[#ffffff] hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
            >
              <X className="w-4 h-4" />
            </button>

            {/* Dropdown Panel Anchored Below Header */}
            <AnimatePresence>
              {showOptionsMenu && (
                <motion.div
                  ref={optionsMenuRef}
                  id="robot_share_options_dropdown"
                  initial={{ opacity: 0, y: -8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.97 }}
                  transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                  className="absolute top-[58px] right-0 w-[268px] p-3.5 rounded-2xl fintech-sheet border border-[#e5e5e5] dark:border-white/12 shadow-[0_14px_34px_rgba(19,23,34,0.18)] flex flex-col gap-3 z-50"
                >
                  {/* Periode */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[10.5px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                      Periode Laporan
                    </span>
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-xl fintech-subcard">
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
                          className={`h-8 rounded-lg text-[10.5px] font-mono-num font-bold whitespace-nowrap transition-colors cursor-pointer ${
                            period === opt.id
                              ? BTN_TAB_ACTIVE_FINTECH
                              : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Ukuran */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[10.5px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                      Ukuran Gambar
                    </span>
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-xl fintech-subcard">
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
                        <span>Story 9:16</span>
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
                        <span>Feed 4:5</span>
                      </button>
                    </div>
                  </div>

                  {/* Tema Warna */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[10.5px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                      Tema Kartu
                    </span>
                    <div className="grid grid-cols-2 gap-1 p-1 rounded-xl fintech-subcard">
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
                    </div>
                  </div>

                  {/* Privasi Nominal */}
                  <button
                    type="button"
                    disabled={!hasAnyMoney}
                    onClick={() => setHideMonetary((prev) => !prev)}
                    className="h-9 px-3 rounded-xl fintech-subcard flex items-center justify-between text-[11px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/50 transition-colors cursor-pointer disabled:opacity-45"
                  >
                    <span>Saldo &amp; Nominal</span>
                    <span className="inline-flex items-center gap-1.5 text-[#737373] dark:text-[#8a8a8a]">
                      {hideMonetary || !hasAnyMoney ? (
                        <>
                          <EyeOff className="w-3.5 h-3.5 text-[#ea580c]" />
                          <span className="text-[#ea580c]">Sembunyi</span>
                        </>
                      ) : (
                        <>
                          <Eye className="w-3.5 h-3.5 text-[#089981]" />
                          <span className="text-[#089981]">Tampil</span>
                        </>
                      )}
                    </span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </header>

        {/* Clean Centered Card Preview Stage (No clutter below image!) */}
        <div
          className="relative z-10 flex-1 min-h-0 px-4 pt-[72px] pb-[78px] flex items-center justify-center overflow-hidden"
          onClick={() => {
            if (showOptionsMenu) setShowOptionsMenu(false);
          }}
        >
          {displayBlobUrl ? (
            <div className="relative h-full w-full flex items-center justify-center group">
              <img
                src={displayBlobUrl}
                alt={`Kartu Performa Robot MasterFX ${primarySymbol}`}
                className={`max-h-full max-w-full w-auto h-auto object-contain rounded-2xl border border-[#e5e5e5] dark:border-white/12 shadow-[0_10px_30px_rgba(19,23,34,0.12)] block select-auto transition-opacity duration-150 ${
                  isUpdating ? 'opacity-95' : 'opacity-100'
                }`}
              />
              <a
                href={displayBlobUrl}
                target="_blank"
                rel="noopener noreferrer"
                title="Buka Gambar Resolusi Penuh"
                className="absolute top-2 right-2 p-2 rounded-lg fintech-capsule text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          ) : renderFailed ? (
            <div className="text-center py-10 text-xs font-mono-num font-semibold text-[#737373] dark:text-[#8a8a8a]">
              Gagal membuat gambar kartu performa.
            </div>
          ) : (
            <SkeletonBox
              className={
                format === 'story'
                  ? 'h-[88%] max-h-[460px] aspect-[9/16] rounded-2xl'
                  : 'h-[80%] max-h-[400px] aspect-[4/5] rounded-2xl'
              }
            />
          )}
        </div>

        {/* Floating Split Capsule Footer — Strictly Single-Line & Symmetrical */}
        <div
          className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-4 pt-2 fintech-floating-footer flex items-center justify-between gap-2 select-none"
          style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
        >
          <button
            type="button"
            id="btn_robot_share_copy"
            onClick={() => void handleCopy()}
            disabled={!currentCanvas || isCopying}
            title="Salin gambar ke clipboard"
            aria-label="Salin Gambar"
            className="pointer-events-auto relative h-[48px] px-4 rounded-full flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-bold uppercase tracking-wider fintech-capsule hover:bg-[#e6e6e6] dark:hover:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] transition-colors cursor-pointer active:scale-95 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                <span className="text-[#059669]">Tersalin</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5 text-[#737373] dark:text-[#8a8a8a] shrink-0" />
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
              className="pointer-events-auto relative flex-1 h-[48px] px-3 rounded-full flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-bold uppercase tracking-wider fintech-capsule hover:bg-[#e6e6e6] dark:hover:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] transition-colors cursor-pointer active:scale-95 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {sharedOk ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#059669] shrink-0" />
                  <span className="text-[#059669]">Terkirim</span>
                </>
              ) : (
                <>
                  <Share2 className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                  <span>Bagikan</span>
                </>
              )}
            </button>
          )}

          {currentCanvas && displayBlobUrl ? (
            <a
              id="btn_robot_share_download"
              href={displayBlobUrl}
              download={filename}
              rel="noopener"
              onClick={handleDownloadClick}
              className={`pointer-events-auto relative flex-1 h-[48px] px-3.5 rounded-full flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-black uppercase tracking-wider ${BTN_PRIMARY_FINTECH} transition-colors cursor-pointer active:scale-95 no-underline whitespace-nowrap shrink-0`}
            >
              {downloaded ? (
                <>
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>Tersimpan</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Unduh<span className="hidden sm:inline"> PNG</span>
                  </span>
                </>
              )}
            </a>
          ) : (
            <button
              type="button"
              id="btn_robot_share_download_btn"
              onClick={handleDownloadClick}
              disabled={!currentCanvas}
              className={`pointer-events-auto relative flex-1 h-[48px] px-3.5 rounded-full flex items-center justify-center gap-1.5 text-[11px] font-mono-num font-black uppercase tracking-wider ${BTN_PRIMARY_FINTECH} transition-colors cursor-pointer active:scale-95 disabled:opacity-50 whitespace-nowrap shrink-0`}
            >
              {downloaded ? (
                <>
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>Tersimpan</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Unduh<span className="hidden sm:inline"> PNG</span>
                  </span>
                </>
              )}
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
};
