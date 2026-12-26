import { appMemoryStore } from '../services/appMemoryStore';
import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence, MotionConfig, useReducedMotion } from 'motion/react';
import {
  ChevronRight,
  ChevronLeft,
  ArrowRight,
  Zap,
  TrendingUp,
  TrendingDown,
  Shield,
  Layers,
  Cpu,
  Globe,
  CheckCircle2,
  Check,
  Activity,
} from 'lucide-react';
import { MasterFxBrandLogo } from './MasterFxBrandLogo';
import { marketPriceService, MarketTicker } from '../services/marketPriceService';
import { formatPrice } from '../utils/formatters';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

interface OnboardingLandingPageProps {
  isOpen: boolean;
  onComplete: () => void;
  onSkip?: () => void;
  authMode?: boolean;
  allowRegistration?: boolean;
  onOpenLogin?: () => void;
  onOpenRegister?: () => void;
}

const EDITORIAL_IMAGES = {
  welcome: '/assets/images/onboarding_welcome_1792044523962.webp',
  features: '/assets/images/onboarding_features_1792044524004.webp',
  advantages: '/assets/images/onboarding_advantages_1792044523982.webp',
  launch: '/assets/images/onboarding_launch_1792044525107.webp',
};

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

const FEATURE_ITEMS = [
  {
    title: 'Smart Money Concepts, MTF & Bar Replay',
    shortLabel: 'Grafik SMC & Replay Cut Mode',
    meta: 'M1–W1 · OB · FVG · Replay',
    desc: 'Menampilkan Fair Value Gap (FVG), Order Block, Likuiditas, dan BOS/MSS di berbagai timeframe (M1–W1), lengkap dengan alat gambar dan Bar Replay (Cut Mode) untuk latihan data historis.',
    icon: TrendingUp,
  },
  {
    title: 'Bot Sinyal Otomatis & Auto-Trade VPS 24/7',
    shortLabel: 'Bot Pemindai & Eksekusi VPS',
    meta: 'Auto Signal · SSH · Token Agen',
    desc: 'Bot pemindai sinyal otomatis dengan pengaturan SL/TP dan filter pair, terhubung ke worker VPS 24/7 (via SSH atau Token Agen) agar eksekusi tetap berjalan meski HP offline.',
    icon: Zap,
  },
  {
    title: 'Koneksi MetaTrader (MT4/MT5) & Backtest',
    shortLabel: 'Live MT4/MT5 & Simulator Order',
    meta: '1-Tap Akun · USD · CENT · IDR',
    desc: 'Hubungkan akun MetaTrader 4/5 dengan daftar akun tersimpan 1-tap dan tombol order langsung di grafik, atau berlatih lewat Simulator Backtest dengan geser garis Entry, SL, dan TP.',
    icon: Activity,
  },
  {
    title: 'Berita Pasar, Kalender Ekonomi & Live TV',
    shortLabel: 'Rilis Makro, News & Live TV',
    meta: 'NFP · CPI · Penanda Chart',
    desc: 'Pantau berita pasar finansial terbaru, jadwal rilis data ekonomi penting (NFP, CPI, suku bunga) yang tertanda di grafik, serta tayangan Live TV ekonomi.',
    icon: Globe,
  },
  {
    title: 'Jurnal Trading, Chat & Asisten Analisis',
    shortLabel: 'Statistik Jurnal, Chat & AI',
    meta: 'Win Rate · Chat · Tanya AI',
    desc: 'Catat histori transaksi & statistik win rate di Jurnal Trading, berdiskusi di Chat Trader, dan manfaatkan Asisten Analisis MasterFX untuk membaca skenario grafik.',
    icon: Cpu,
  },
];

function useCountUp(target: number, active: boolean, durationMs = 750): number {
  const [value, setValue] = useState(0);
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    if (!active) {
      setValue(0);
      return;
    }
    if (prefersReduced) {
      setValue(target);
      return;
    }
    let rafId = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(target * eased));
      if (t < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, active, durationMs, prefersReduced]);

  return value;
}

export const OnboardingLandingPage: React.FC<OnboardingLandingPageProps> = ({
  isOpen,
  onComplete,
  onSkip,
  authMode = false,
  allowRegistration = true,
  onOpenLogin,
  onOpenRegister,
}) => {
  const [currentStep, setCurrentStep] = useState<number>(0);
  const [direction, setDirection] = useState<number>(1);
  const [selectedFeatureTab, setSelectedFeatureTab] = useState<number>(0);
  const [checklistState, setChecklistState] = useState<{ [key: string]: boolean }>({
    engine: true,
    feed: true,
    smc: true,
    backtest: true,
    calendar: true,
    ai: true,
  });

  const prefersReduced = useReducedMotion();
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  // Dynamic real-time market prices for landing page ticker
  const [xauTicker, setXauTicker] = useState<MarketTicker | undefined>(() =>
    marketPriceService.getTicker('bq_XAUUSD')
  );
  const [eurTicker, setEurTicker] = useState<MarketTicker | undefined>(() =>
    marketPriceService.getTicker('bq_EURUSD')
  );

  useEffect(() => {
    if (!isOpen) return;
    const unsubscribe = marketPriceService.subscribe((tickers) => {
      if (tickers['bq_XAUUSD']) {
        setXauTicker(tickers['bq_XAUUSD']);
      }
      if (tickers['bq_EURUSD']) {
        setEurTicker(tickers['bq_EURUSD']);
      }
    });
    return unsubscribe;
  }, [isOpen]);

  // Reset scroll to top when switching steps
  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
    }
  }, [currentStep, prefersReduced]);

  const triggerHaptic = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(12);
      }
    } catch {
      // ignore
    }
  }, []);

  const totalSteps = 4;

  const handleFinish = useCallback(() => {
    triggerHaptic();
    try {
      appMemoryStore.setItem('masterfx_pwa_onboarding_completed', 'true');
      appMemoryStore.setItem('masterfx_pwa_launched_once', 'true');
    } catch {
      // ignore
    }
    onComplete();
  }, [onComplete, triggerHaptic]);

  const handleSkipTour = useCallback(() => {
    triggerHaptic();
    try {
      appMemoryStore.setItem('masterfx_pwa_onboarding_completed', 'true');
      appMemoryStore.setItem('masterfx_pwa_launched_once', 'true');
    } catch {
      // ignore
    }
    if (onSkip) {
      onSkip();
    } else {
      onComplete();
    }
  }, [onComplete, onSkip, triggerHaptic]);

  const handleNext = useCallback(() => {
    triggerHaptic();
    if (currentStep < totalSteps - 1) {
      setDirection(1);
      setCurrentStep((prev) => prev + 1);
    } else {
      handleFinish();
    }
  }, [currentStep, handleFinish, triggerHaptic]);

  const handlePrev = useCallback(() => {
    triggerHaptic();
    if (currentStep > 0) {
      setDirection(-1);
      setCurrentStep((prev) => prev - 1);
    }
  }, [currentStep, triggerHaptic]);

  const handleGoToStep = useCallback(
    (index: number) => {
      if (index === currentStep) return;
      triggerHaptic();
      setDirection(index > currentStep ? 1 : -1);
      setCurrentStep(index);
    },
    [currentStep, triggerHaptic]
  );

  // Keyboard navigation
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') {
        if (currentStep < totalSteps - 1) {
          handleNext();
        }
      } else if (e.key === 'ArrowLeft') {
        if (currentStep > 0) {
          handlePrev();
        }
      } else if (e.key === 'Escape') {
        if (authMode && onOpenLogin) {
          onOpenLogin();
        } else {
          handleSkipTour();
        }
      } else if (e.key === 'Enter' && currentStep === totalSteps - 1) {
        handleFinish();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, currentStep, handleNext, handlePrev, handleSkipTour, handleFinish, authMode, onOpenLogin]);

  const countAssets = useCountUp(100, isOpen && currentStep === 2, 700);
  const countHours = useCountUp(24, isOpen && currentStep === 2, 650);

  if (!isOpen) return null;

  const slideVariants = {
    enter: (dir: number) => ({
      x: prefersReduced ? 0 : dir > 0 ? 36 : -36,
      opacity: 0,
    }),
    center: {
      x: 0,
      opacity: 1,
      transition: {
        x: { duration: 0.36, ease: EASE_OUT_EXPO },
        opacity: { duration: 0.28, ease: 'easeOut' },
        staggerChildren: prefersReduced ? 0 : 0.055,
        delayChildren: prefersReduced ? 0 : 0.04,
      },
    },
    exit: (dir: number) => ({
      x: prefersReduced ? 0 : dir > 0 ? -28 : 28,
      opacity: 0,
      transition: {
        x: { duration: 0.22, ease: [0.4, 0, 1, 1] },
        opacity: { duration: 0.18 },
      },
    }),
  };

  const revealItem = {
    enter: {
      opacity: 0,
      y: prefersReduced ? 0 : 14,
      filter: prefersReduced ? 'none' : 'blur(3px)',
    },
    center: {
      opacity: 1,
      y: 0,
      filter: 'blur(0px)',
      transition: {
        duration: 0.42,
        ease: EASE_OUT_EXPO,
      },
    },
    exit: {
      opacity: 0,
      y: prefersReduced ? 0 : -6,
      transition: { duration: 0.16 },
    },
  };

  const mediaRevealItem = {
    enter: {
      opacity: 0,
      scale: prefersReduced ? 1 : 0.965,
      y: prefersReduced ? 0 : 12,
    },
    center: {
      opacity: 1,
      scale: 1,
      y: 0,
      transition: {
        duration: 0.48,
        ease: EASE_OUT_EXPO,
      },
    },
    exit: {
      opacity: 0,
      scale: prefersReduced ? 1 : 0.98,
      transition: { duration: 0.18 },
    },
  };

  const stepsMeta = [
    { id: 0, label: 'Pengenalan', shortLabel: '01. Pengenalan' },
    { id: 1, label: 'Fitur Utama', shortLabel: '02. Fitur' },
    { id: 2, label: 'Keunggulan', shortLabel: '03. Keunggulan' },
    { id: 3, label: 'Mulai', shortLabel: '04. Mulai' },
  ];

  // Real-time market prices for accurate ticker rendering
  const xauPrice = xauTicker?.price ?? 4078.19;
  const xauChange = xauTicker?.change24h ?? -1.61;
  const xauIsUp = xauChange >= 0;

  const eurPrice = eurTicker?.price ?? 1.12021;
  const eurChange = eurTicker?.change24h ?? -0.10;
  const eurIsUp = eurChange >= 0;

  const activeFeature = FEATURE_ITEMS[selectedFeatureTab] || FEATURE_ITEMS[0];
  const checkedCount = Object.values(checklistState).filter(Boolean).length;

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    const t = e.touches[0];
    if (!t) return;
    touchStartRef.current = { x: t.clientX, y: t.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    if (!t) return;
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0 && currentStep < totalSteps - 1) {
        handleNext();
      } else if (dx > 0 && currentStep > 0) {
        handlePrev();
      }
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <div
        translate="no"
        className="fixed inset-0 z-[9999] bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] flex flex-col overflow-hidden font-['Plus_Jakarta_Sans',sans-serif] selection:bg-[#ea580c] selection:text-[#ffffff]"
      >
        {/* Background Ledger Lines Texture */}

        {/* Subtle GPU-Composited Ambient Editorial Glows */}
        <motion.div
          aria-hidden="true"
          animate={
            prefersReduced
              ? undefined
              : {
                  x: [0, -18, 8, 0],
                  y: [0, 14, -10, 0],
                  scale: [1, 1.06, 0.98, 1],
                }
          }
          transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute -top-32 -right-32 w-80 h-80 rounded-full bg-[#ea580c]/10 blur-3xl pointer-events-none will-change-transform"
        />
        <motion.div
          aria-hidden="true"
          animate={
            prefersReduced
              ? undefined
              : {
                  x: [0, 16, -8, 0],
                  y: [0, -12, 10, 0],
                  scale: [1, 0.96, 1.04, 1],
                }
          }
          transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }}
          className="absolute -bottom-32 -left-32 w-80 h-80 rounded-full bg-[#131722]/6 dark:bg-[#ea580c]/6 blur-3xl pointer-events-none will-change-transform"
        />

        {/* Floating Split-Capsule Top Header Bar */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none max-w-5xl mx-auto flex items-center justify-between gap-2 sm:gap-4">
            {/* Left Floating Capsule: Clean Single Brand Lockup */}
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
              className="pointer-events-auto relative h-[46px] sm:h-[48px] pl-1.5 pr-3.5 py-1 rounded-full fintech-capsule flex items-center gap-2.5 min-w-0"
            >
              <MasterFxBrandLogo
                size="md"
                rounded="full"
                className="w-[34px] h-[34px] sm:w-[36px] sm:h-[36px] shrink-0"
              />
              <span className="font-sans font-extrabold text-[13px] sm:text-sm tracking-tight text-[#131722] dark:text-[#e5e5e5] uppercase whitespace-nowrap shrink-0">
                MasterFX
              </span>
            </motion.div>

            {/* Center Floating Capsule: Animated Step Progression Tabs (Tablet & Desktop) */}
            <motion.nav
              aria-label="Tahapan Pengenalan"
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.38, delay: 0.05, ease: EASE_OUT_EXPO }}
              className="pointer-events-auto relative hidden md:flex items-center gap-1 h-[48px] p-1 rounded-full fintech-capsule"
            >
              {stepsMeta.map((s, idx) => {
                const isActive = idx === currentStep;
                const isCompleted = idx < currentStep;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => handleGoToStep(idx)}
                    className={`relative flex items-center gap-1.5 h-[38px] px-3.5 text-[11.5px] font-bold rounded-full transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'text-[#ffffff]'
                        : isCompleted
                        ? 'text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                        : 'text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="onboarding-top-active-pill"
                        transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                        className="absolute inset-0 rounded-full bg-[#ea580c]"
                      />
                    )}
                    <span className="relative z-10">{s.shortLabel}</span>
                    {isCompleted && (
                      <Check className="relative z-10 w-3 h-3 text-[#ea580c] dark:text-[#fb923c]" />
                    )}
                  </button>
                );
              })}
            </motion.nav>

            {/* Right Floating Capsule: Auth or Skip Button */}
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, delay: 0.08, ease: EASE_OUT_EXPO }}
              className="pointer-events-auto relative h-[46px] sm:h-[48px] p-1 rounded-full fintech-capsule flex items-center gap-1 shrink-0"
            >
              {authMode ? (
                <>
                  {allowRegistration && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic();
                        (onOpenRegister || onComplete)();
                      }}
                      className="hidden sm:inline-flex h-[36px] sm:h-[38px] px-3.5 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-[#525252] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] rounded-full hover:bg-[#f0f0f0]/70 dark:hover:bg-[#2a2e39] transition-colors items-center cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
                      title="Daftar Akun Baru"
                    >
                      <span>Daftar</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic();
                      (onOpenLogin || onComplete)();
                    }}
                    className={`group h-[36px] sm:h-[38px] px-4 text-[11px] sm:text-xs font-black uppercase tracking-wider rounded-full transition-colors flex items-center gap-1 cursor-pointer active:scale-95 whitespace-nowrap shrink-0 ${BTN_PRIMARY_FINTECH}`}
                    title="Masuk ke Akun MasterFX"
                  >
                    <span>Masuk</span>
                    <ChevronRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleSkipTour}
                  className="group h-[36px] sm:h-[38px] px-3.5 text-[11px] sm:text-xs font-bold uppercase tracking-wider text-[#525252] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] rounded-full hover:bg-[#f0f0f0]/70 dark:hover:bg-[#2a2e39] transition-colors flex items-center gap-0.5 cursor-pointer active:scale-95 whitespace-nowrap shrink-0"
                  title="Lewati Pengenalan"
                >
                  <span>Lewati</span>
                  <ChevronRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
                </button>
              )}
            </motion.div>
          </div>
        </header>

        {/* Main Slide Content Area */}
        <main
          ref={mainScrollRef}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          className="relative z-10 flex-1 overflow-y-auto overflow-x-hidden px-3.5 sm:px-6 scroll-smooth overscroll-contain"
        >
          <div className="w-full max-w-5xl mx-auto min-h-full pt-[calc(58px+max(10px,env(safe-area-inset-top,10px)))] sm:pt-[calc(68px+max(10px,env(safe-area-inset-top,10px)))] pb-[96px] sm:pb-[98px] flex flex-col justify-start lg:justify-center">
            <AnimatePresence mode="wait" custom={direction}>
              {/* STEP 1: WELCOME */}
              {currentStep === 0 && (
                <motion.div
                  key="step-welcome"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-8 items-center w-full"
                >
                  {/* Visual Collage Column */}
                  <motion.div
                    variants={mediaRevealItem}
                    className="lg:col-span-6 flex flex-col items-center"
                  >
                    <div className="relative w-full max-w-sm sm:max-w-md h-40 sm:h-52 md:h-60 lg:h-72 rounded-2xl overflow-hidden fintech-card group">
                      <motion.img
                        src={EDITORIAL_IMAGES.welcome}
                        alt="Ilustrasi MasterFX Riset Finansial Smart Money Concepts"
                        width="600"
                        height="400"
                        loading="eager"
                        decoding="async"
                        fetchPriority="high"
                        referrerPolicy="no-referrer"
                        animate={
                          prefersReduced
                            ? undefined
                            : { scale: [1, 1.04, 1] }
                        }
                        transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut' }}
                        className="w-full h-full object-cover will-change-transform"
                      />

                    </div>

                    {/* Live Mini Ticker Tape */}
                    <motion.div
                      variants={revealItem}
                      className="w-full max-w-sm sm:max-w-md mt-2.5 flex items-center justify-between gap-2 px-3 py-2 rounded-xl fintech-card text-[10.5px] sm:text-[11px] font-mono-num"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-[#131722] dark:text-[#e5e5e5] shrink-0">
                          XAU/USD
                        </span>
                        <motion.span
                          key={`xau-${xauPrice}`}
                          initial={prefersReduced ? false : { opacity: 0.65, y: -2 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.22 }}
                          className={`font-bold tabular-nums transition-colors duration-200 ${
                            xauIsUp
                              ? 'text-[#059669] dark:text-[#34d399]'
                              : 'text-[#dc2626] dark:text-[#f87171]'
                          }`}
                        >
                          {formatPrice(xauPrice, 2)}
                        </motion.span>
                        <span
                          className={`inline-flex items-center gap-0.5 text-[9.5px] font-semibold tabular-nums shrink-0 ${
                            xauIsUp
                              ? 'text-[#059669] dark:text-[#34d399]'
                              : 'text-[#dc2626] dark:text-[#f87171]'
                          }`}
                        >
                          {xauIsUp ? '+' : ''}
                          {xauChange.toFixed(2)}%
                          {xauIsUp ? (
                            <TrendingUp className="w-2.5 h-2.5 shrink-0" />
                          ) : (
                            <TrendingDown className="w-2.5 h-2.5 shrink-0" />
                          )}
                        </span>
                      </div>

                      <span aria-hidden="true" className="text-[#e5e5e5] dark:text-[#363a45] shrink-0">
                        ·
                      </span>

                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-bold text-[#131722] dark:text-[#e5e5e5] shrink-0">
                          EUR/USD
                        </span>
                        <motion.span
                          key={`eur-${eurPrice}`}
                          initial={prefersReduced ? false : { opacity: 0.65, y: -2 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.22 }}
                          className={`font-bold tabular-nums transition-colors duration-200 ${
                            eurIsUp
                              ? 'text-[#059669] dark:text-[#34d399]'
                              : 'text-[#dc2626] dark:text-[#f87171]'
                          }`}
                        >
                          {formatPrice(eurPrice, 4)}
                        </motion.span>
                        <span
                          className={`inline-flex items-center gap-0.5 text-[9.5px] font-semibold tabular-nums shrink-0 ${
                            eurIsUp
                              ? 'text-[#059669] dark:text-[#34d399]'
                              : 'text-[#dc2626] dark:text-[#f87171]'
                          }`}
                        >
                          {eurIsUp ? '+' : ''}
                          {eurChange.toFixed(2)}%
                          {eurIsUp ? (
                            <TrendingUp className="w-2.5 h-2.5 shrink-0" />
                          ) : (
                            <TrendingDown className="w-2.5 h-2.5 shrink-0" />
                          )}
                        </span>
                      </div>
                    </motion.div>
                  </motion.div>

                  {/* Professional Market Intelligence Narrative Column */}
                  <div className="lg:col-span-6 flex flex-col justify-center space-y-3 sm:space-y-4">
                    <motion.h1
                      variants={revealItem}
                      className="font-sans font-extrabold text-[26px] sm:text-3xl lg:text-4xl leading-[1.12] tracking-tight text-[#131722] dark:text-[#e5e5e5] text-balance"
                    >
                      Baca Arah Pasar &amp; Pergerakan Harga Lebih Jelas.
                    </motion.h1>

                    <motion.p
                      variants={revealItem}
                      className="text-xs sm:text-sm text-[#525252] dark:text-[#e5e5e5] leading-relaxed font-sans"
                    >
                      Selamat datang di MasterFX. Nikmati grafik Smart Money Concepts otomatis, Bot Sinyal &amp; Auto-Trade VPS 24/7, koneksi langsung MetaTrader (MT4/MT5), simulator backtest &amp; bar replay, jurnal trading, berita &amp; kalender ekonomi, Live TV, chat trader, hingga asisten analisis dalam satu tempat.
                    </motion.p>

                    {/* Highlights Grid */}
                    <motion.div
                      variants={revealItem}
                      className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5"
                    >
                      <motion.div
                        whileHover={prefersReduced ? undefined : { y: -2 }}
                        whileTap={prefersReduced ? undefined : { scale: 0.99 }}
                        transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                        className="p-3 fintech-card rounded-2xl transition-colors hover:border-[#d4d4d4] dark:hover:border-[#404040]"
                      >
                        <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-[#131722] dark:text-[#e5e5e5] font-sans mb-1">
                          <TrendingUp className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                          <span>SMC &amp; Sinyal Otomatis</span>
                        </div>
                        <p className="text-[11px] text-[#525252] dark:text-[#8a8a8a] leading-snug">
                          Menandai Order Block, FVG, BOS, dan MSS secara otomatis serta memindai sinyal entry lengkap dengan target SL dan TP.
                        </p>
                      </motion.div>

                      <motion.div
                        whileHover={prefersReduced ? undefined : { y: -2 }}
                        whileTap={prefersReduced ? undefined : { scale: 0.99 }}
                        transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                        className="p-3 fintech-card rounded-2xl transition-colors hover:border-[#d4d4d4] dark:hover:border-[#404040]"
                      >
                        <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-[#131722] dark:text-[#e5e5e5] font-sans mb-1">
                          <Zap className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
                          <span>Bot Auto-Trade VPS &amp; MT4/MT5</span>
                        </div>
                        <p className="text-[11px] text-[#525252] dark:text-[#8a8a8a] leading-snug">
                          Hubungkan akun MetaTrader dan jalankan Bot Auto-Trade di VPS 24/7 agar eksekusi tetap berjalan meski HP tidak aktif.
                        </p>
                      </motion.div>
                    </motion.div>
                  </div>
                </motion.div>
              )}

              {/* STEP 2: PENGENALAN FITUR */}
              {currentStep === 1 && (
                <motion.div
                  key="step-features"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-8 items-center w-full"
                >
                  {/* Feature Selector List */}
                  <div className="lg:col-span-6 flex flex-col space-y-2.5">
                    <motion.div
                      variants={revealItem}
                      className="flex items-center gap-2 text-[11px] font-mono-num font-bold text-[#ea580c]"
                    >
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                      <span>02 · Fitur Utama</span>
                    </motion.div>

                    <motion.h2
                      variants={revealItem}
                      className="font-sans font-extrabold text-xl sm:text-2xl lg:text-3xl leading-snug text-[#131722] dark:text-[#e5e5e5] text-balance"
                    >
                      Semua Alat Analisis Penting dalam Satu Tampilan.
                    </motion.h2>

                    <motion.p
                      variants={revealItem}
                      className="text-xs sm:text-sm text-[#525252] dark:text-[#e5e5e5] leading-relaxed font-sans"
                    >
                      Semua perangkat trading lengkap dalam satu tampilan: indikator SMC &amp; Bar Replay, Bot Sinyal &amp; Auto-Trade VPS 24/7, koneksi MetaTrader (MT4/MT5), simulator backtest, jurnal trading, kalender ekonomi &amp; Live TV, chat trader, serta asisten analisis.
                    </motion.p>

                    {/* 5 Interactive Feature Items */}
                    <motion.div variants={revealItem} className="space-y-1.5 pt-0.5">
                      {FEATURE_ITEMS.map((feature, idx) => {
                        const isSel = selectedFeatureTab === idx;
                        const IconComp = feature.icon;
                        return (
                          <motion.button
                            key={feature.title}
                            type="button"
                            whileTap={prefersReduced ? undefined : { scale: 0.99 }}
                            onClick={() => {
                              triggerHaptic();
                              setSelectedFeatureTab(idx);
                            }}
                            className={`relative w-full text-left p-2.5 sm:p-3 rounded-2xl border transition-colors cursor-pointer overflow-hidden ${
                              isSel
                                ? 'border-[#ea580c] text-[#ffffff]'
                                : 'fintech-card hover:border-[#d4d4d4] dark:hover:border-[#404040]'
                            }`}
                          >
                            {isSel && (
                              <motion.span
                                layoutId="onboarding-feature-active-bg"
                                transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                                className="absolute inset-0 bg-[#ea580c] rounded-2xl"
                              />
                            )}

                            <div className="relative z-10 flex items-start justify-between gap-2">
                              <div className="flex items-start gap-2 min-w-0 flex-1">
                                <IconComp
                                  className={`w-3.5 h-3.5 shrink-0 mt-0.5 transition-colors ${
                                    isSel
                                      ? 'text-[#ffffff]'
                                      : 'text-[#525252] dark:text-[#8a8a8a]'
                                  }`}
                                />
                                <span
                                  className={`font-bold text-xs sm:text-sm tracking-tight font-sans leading-snug ${
                                    isSel
                                      ? 'text-[#ffffff]'
                                      : 'text-[#131722] dark:text-[#e5e5e5]'
                                  }`}
                                >
                                  {feature.title}
                                </span>
                              </div>
                              <span
                                className={`text-[10px] font-mono-num shrink-0 mt-0.5 font-bold tabular-nums ${
                                  isSel
                                    ? 'text-[#ffffff]/90'
                                    : 'text-[#737373] dark:text-[#8a8a8a]'
                                }`}
                              >
                                0{idx + 1}
                              </span>
                            </div>

                            <p
                              className={`relative z-10 text-[10.5px] sm:text-[11px] leading-relaxed mt-1 ${
                                isSel
                                  ? 'text-[#ffffff]/92'
                                  : 'text-[#525252] dark:text-[#8a8a8a]'
                              }`}
                            >
                              {feature.desc}
                            </p>
                          </motion.button>
                        );
                      })}
                    </motion.div>
                  </div>

                  {/* Interactive Visual Collage Column */}
                  <motion.div
                    variants={mediaRevealItem}
                    className="lg:col-span-6 flex flex-col items-center"
                  >
                    <div className="relative w-full max-w-sm sm:max-w-md h-44 sm:h-56 md:h-64 lg:h-72 rounded-2xl overflow-hidden fintech-card group">
                      <motion.img
                        src={EDITORIAL_IMAGES.features}
                        alt="Fitur Analisis Alur Order dan Indikator Smart Money Concepts MasterFX"
                        width="600"
                        height="400"
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        animate={
                          prefersReduced
                            ? undefined
                            : { scale: [1, 1.04, 1] }
                        }
                        transition={{ duration: 18, repeat: Infinity, ease: 'easeInOut' }}
                        className="w-full h-full object-cover will-change-transform"
                      />

                      {/* Measured contrast scrim for bottom active feature caption */}
                      <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#131722]/85 via-[#131722]/45 to-transparent pointer-events-none" />

                      <AnimatePresence mode="wait">
                        <motion.div
                          key={`feature-spotlight-${selectedFeatureTab}`}
                          initial={prefersReduced ? false : { opacity: 0, y: 8 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={prefersReduced ? undefined : { opacity: 0, y: -6 }}
                          transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
                          className="absolute bottom-3 left-3.5 right-3.5 flex items-end justify-between gap-2 text-[#ffffff]"
                        >
                          <div className="min-w-0">
                            <p className="text-[10px] font-mono-num text-[#fb923c] font-bold truncate">
                              0{selectedFeatureTab + 1} · {activeFeature.meta}
                            </p>
                            <p className="text-xs sm:text-sm font-sans font-bold text-[#ffffff] truncate mt-0.5">
                              {activeFeature.shortLabel}
                            </p>
                          </div>
                        </motion.div>
                      </AnimatePresence>
                    </div>
                  </motion.div>
                </motion.div>
              )}

              {/* STEP 3: KEUNGGULAN */}
              {currentStep === 2 && (
                <motion.div
                  key="step-advantages"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-8 items-center w-full"
                >
                  {/* Visual Collage Column */}
                  <motion.div
                    variants={mediaRevealItem}
                    className="lg:col-span-6 flex flex-col items-center order-2 lg:order-1"
                  >
                    <div className="relative w-full max-w-sm sm:max-w-md h-40 sm:h-52 md:h-60 lg:h-72 rounded-2xl overflow-hidden fintech-card group">
                      <motion.img
                        src={EDITORIAL_IMAGES.advantages}
                        alt="Keunggulan Riset Pasar Institusional dan Pemetaan Likuiditas MasterFX"
                        width="600"
                        height="400"
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        animate={
                          prefersReduced
                            ? undefined
                            : { scale: [1, 1.04, 1] }
                        }
                        transition={{ duration: 17, repeat: Infinity, ease: 'easeInOut' }}
                        className="w-full h-full object-cover will-change-transform"
                      />

                    </div>

                    {/* 4 Quantitative Proof Metrics with Count-Up */}
                    <motion.div
                      variants={revealItem}
                      className="w-full max-w-sm sm:max-w-md grid grid-cols-4 gap-2 mt-2.5 text-center"
                    >
                      <div className="p-2 fintech-card rounded-xl">
                        <p className="text-[13px] sm:text-[15px] font-bold font-mono-num tabular-nums text-[#131722] dark:text-[#e5e5e5]">
                          {countAssets}+
                        </p>
                        <p className="text-[9px] text-[#737373] dark:text-[#8a8a8a] font-mono-num">
                          Pasangan Aset
                        </p>
                      </div>
                      <div className="p-2 fintech-card rounded-xl">
                        <p className="text-[13px] sm:text-[15px] font-bold font-mono-num tabular-nums text-[#ea580c] dark:text-[#fb923c]">
                          M1–W1
                        </p>
                        <p className="text-[9px] text-[#737373] dark:text-[#8a8a8a] font-mono-num">
                          Timeframe
                        </p>
                      </div>
                      <div className="p-2 fintech-card rounded-xl">
                        <p className="text-[13px] sm:text-[15px] font-bold font-mono-num tabular-nums text-[#131722] dark:text-[#e5e5e5]">
                          0
                        </p>
                        <p className="text-[9px] text-[#737373] dark:text-[#8a8a8a] font-mono-num">
                          Pop-Up Iklan
                        </p>
                      </div>
                      <div className="p-2 fintech-card rounded-xl">
                        <p className="text-[13px] sm:text-[15px] font-bold font-mono-num tabular-nums text-[#131722] dark:text-[#e5e5e5]">
                          {countHours} Jam
                        </p>
                        <p className="text-[9px] text-[#737373] dark:text-[#8a8a8a] font-mono-num">
                          Siap Dipakai
                        </p>
                      </div>
                    </motion.div>
                  </motion.div>

                  {/* Keunggulan Detail Column */}
                  <div className="lg:col-span-6 flex flex-col justify-center space-y-2.5 order-1 lg:order-2">
                    <motion.div
                      variants={revealItem}
                      className="flex items-center gap-2 text-[11px] font-mono-num font-bold text-[#ea580c]"
                    >
                      <Shield className="w-3.5 h-3.5 shrink-0" />
                      <span>03 · Kenapa Pakai MasterFX</span>
                    </motion.div>

                    <motion.h2
                      variants={revealItem}
                      className="font-sans font-extrabold text-xl sm:text-2xl lg:text-3xl leading-snug text-[#131722] dark:text-[#e5e5e5] text-balance"
                    >
                      Tampilan Bersih, Ringan, dan Nyaman Dipakai.
                    </motion.h2>

                    <motion.p
                      variants={revealItem}
                      className="text-xs sm:text-sm text-[#525252] dark:text-[#e5e5e5] leading-relaxed font-sans"
                    >
                      Saat menganalisis grafik hingga menjalankan bot otomatis, tampilan yang rapi bikin Anda lebih fokus. MasterFX dibuat ringan, bebas iklan yang mengganggu, dan siap menghubungkan analisis grafik ke akun MetaTrader maupun server VPS 24/7.
                    </motion.p>

                    <motion.div variants={revealItem} className="space-y-2 pt-0.5">
                      {[
                        {
                          num: '1',
                          highlight: false,
                          title: 'Tampilan Rapi & Bebas Iklan',
                          desc: 'Desain yang bersih dan nyaman di mata, tanpa iklan yang muncul tiba-tiba saat Anda membaca grafik, mengatur sinyal bot, atau memantau posisi MetaTrader.',
                        },
                        {
                          num: '2',
                          highlight: true,
                          title: 'Analisis Presisi & Bot Auto-Trade 24/7',
                          desc: 'Zona Order Block, FVG, dan likuiditas tergambar jelas di chart, terhubung dengan Bot Sinyal serta Auto-Trade VPS 24/7 yang mengeksekusi order sesuai SL/TP Anda.',
                        },
                        {
                          num: '3',
                          highlight: false,
                          title: 'Ekosistem Lengkap di HP & Laptop',
                          desc: 'Buka di browser atau pasang sebagai aplikasi. Sudah mencakup koneksi MT4/MT5, simulator backtest, bar replay, jurnal trading, kalender ekonomi, Live TV, chat trader, dan asisten AI.',
                        },
                      ].map((adv) => (
                        <motion.div
                          key={adv.num}
                          whileHover={prefersReduced ? undefined : { y: -2 }}
                          transition={{ duration: 0.16, ease: EASE_OUT_EXPO }}
                          className="flex items-start gap-2.5 p-2.5 sm:p-3 fintech-card rounded-2xl transition-colors hover:border-[#d4d4d4] dark:hover:border-[#404040]"
                        >
                          <div
                            className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 text-[10px] font-mono-num font-bold ${
                              adv.highlight
                                ? 'bg-[#ea580c] text-[#ffffff]'
                                : 'fintech-badge text-[#131722] dark:text-[#e5e5e5]'
                            }`}
                          >
                            {adv.num}
                          </div>
                          <div>
                            <h4 className="font-bold text-xs sm:text-sm text-[#131722] dark:text-[#e5e5e5] font-sans">
                              {adv.title}
                            </h4>
                            <p className="text-[10.5px] sm:text-[11px] text-[#525252] dark:text-[#8a8a8a] leading-relaxed mt-0.5">
                              {adv.desc}
                            </p>
                          </div>
                        </motion.div>
                      ))}
                    </motion.div>
                  </div>
                </motion.div>
              )}

              {/* STEP 4: HALAMAN TERAKHIR */}
              {currentStep === 3 && (
                <motion.div
                  key="step-launch"
                  custom={direction}
                  variants={slideVariants}
                  initial="enter"
                  animate="center"
                  exit="exit"
                  className="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-8 items-center w-full"
                >
                  {/* Visual Collage Column */}
                  <motion.div
                    variants={mediaRevealItem}
                    className="lg:col-span-6 flex flex-col items-center"
                  >
                    <div className="relative w-full max-w-sm sm:max-w-md h-40 sm:h-52 md:h-60 lg:h-72 rounded-2xl overflow-hidden fintech-card group">
                      <motion.img
                        src={EDITORIAL_IMAGES.launch}
                        alt="Peluncuran Platform Analisis Finansial dan Charting MasterFX"
                        width="600"
                        height="400"
                        loading="lazy"
                        decoding="async"
                        referrerPolicy="no-referrer"
                        animate={
                          prefersReduced
                            ? undefined
                            : { scale: [1, 1.04, 1] }
                        }
                        transition={{ duration: 16, repeat: Infinity, ease: 'easeInOut' }}
                        className="w-full h-full object-cover will-change-transform"
                      />

                    </div>

                    <motion.div
                      variants={revealItem}
                      className="mt-2.5 flex items-center gap-1.5 text-[11px] font-medium text-[#525252] dark:text-[#e5e5e5]"
                    >
                      <Shield className="w-3.5 h-3.5 text-[#059669] dark:text-[#34d399]" />
                      <span>Data pasar terhubung dan siap dipantau</span>
                    </motion.div>
                  </motion.div>

                  {/* Final Readiness & Checklist Column */}
                  <div className="lg:col-span-6 flex flex-col justify-center space-y-2.5 sm:space-y-3">
                    <motion.div
                      variants={revealItem}
                      className="flex items-center gap-2 text-[11px] font-mono-num font-bold text-[#059669] dark:text-[#34d399]"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>04 · Siap Digunakan</span>
                    </motion.div>

                    <motion.h2
                      variants={revealItem}
                      className="font-sans font-extrabold text-xl sm:text-2xl lg:text-3xl leading-snug text-[#131722] dark:text-[#e5e5e5] text-balance"
                    >
                      Semua Sudah Siap, Yuk Mulai Baca Grafik Sekarang.
                    </motion.h2>

                    <motion.p
                      variants={revealItem}
                      className="text-xs sm:text-sm text-[#525252] dark:text-[#e5e5e5] leading-relaxed font-sans"
                    >
                      Semua modul sudah aktif dan siap digunakan—mulai dari grafik SMC &amp; Bar Replay, Bot Sinyal &amp; Auto-Trade VPS 24/7, koneksi MetaTrader (MT4/MT5), simulator backtest, jurnal trading, berita &amp; Live TV, chat trader, hingga asisten analisis.
                    </motion.p>

                    {/* Interactive Checklist */}
                    <motion.div
                      variants={revealItem}
                      className="space-y-2 fintech-card p-3 sm:p-3.5 rounded-2xl"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <p className="text-[10px] font-mono-num text-[#737373] dark:text-[#8a8a8a] font-bold">
                          Kelengkapan Workspace Anda
                        </p>
                        <span className="text-[10px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] tabular-nums">
                          {checkedCount} / 6 Siap
                        </span>
                      </div>

                      {[
                        { key: 'engine', label: 'Grafik SMC multi-timeframe, alat gambar & Bar Replay (Cut Mode) siap' },
                        { key: 'feed', label: 'Bot pemindai sinyal & Auto-Trade VPS 24/7 siap disinkronkan' },
                        { key: 'smc', label: 'Koneksi MetaTrader (MT4/MT5) & daftar akun tersimpan 1-tap aktif' },
                        { key: 'backtest', label: 'Simulator Backtest (USD/CENT/IDR) & Jurnal Trading lengkap win rate' },
                        { key: 'calendar', label: 'Berita pasar, Kalender Ekonomi harian & Live TV siap dipantau' },
                        { key: 'ai', label: 'Ruang Chat trader & Asisten Analisis MasterFX siap digunakan' },
                      ].map((item) => {
                        const checked = Boolean(checklistState[item.key]);
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => {
                              triggerHaptic();
                              setChecklistState((prev) => ({
                                ...prev,
                                [item.key]: !prev[item.key],
                              }));
                            }}
                            className="w-full text-left flex items-start sm:items-center gap-2 text-[11px] sm:text-xs text-[#131722] dark:text-[#e5e5e5] cursor-pointer selection:bg-transparent py-0.5"
                          >
                            <motion.div
                              animate={checked ? { scale: [0.85, 1.08, 1] } : { scale: 1 }}
                              transition={{ duration: 0.2 }}
                              className={`w-4 h-4 rounded-md border flex items-center justify-center shrink-0 mt-0.5 sm:mt-0 transition-colors ${
                                checked
                                  ? 'bg-[#ea580c]/12 border-[#ea580c] text-[#ea580c]'
                                  : 'bg-transparent border-[#d4d4d4] dark:border-[#363a45] text-transparent'
                              }`}
                            >
                              <Check className="w-3 h-3 stroke-[1]" />
                            </motion.div>
                            <span
                              className={`font-medium flex-1 leading-snug transition-opacity ${
                                checked ? 'opacity-100' : 'opacity-60'
                              }`}
                            >
                              {item.label}
                            </span>
                          </button>
                        );
                      })}
                    </motion.div>

                    {/* Launch Instruction Notice with Disclaimer */}
                    <motion.div variants={revealItem} className="space-y-1">
                      <p className="text-[11px] sm:text-xs text-[#525252] dark:text-[#e5e5e5] font-medium leading-relaxed font-sans">
                        {authMode ? (
                          <>
                            Klik tombol{' '}
                            <strong className="text-[#ea580c] font-bold">
                              {allowRegistration ? 'Masuk / Daftar' : 'Masuk'}
                            </strong>{' '}
                            di bawah untuk membuka halaman login akun Anda.
                          </>
                        ) : (
                          <>
                            Klik tombol <strong className="text-[#ea580c] font-bold">Mulai</strong> di bawah untuk langsung masuk ke grafik utama.
                          </>
                        )}
                      </p>
                      <p className="text-[10px] text-[#737373] dark:text-[#8a8a8a] font-sans leading-tight italic">
                        *Catatan: MasterFX adalah alat bantu visual dan latihan analisis, bukan broker atau layanan pengelola dana.
                      </p>
                    </motion.div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </main>

        {/* Floating Split-Capsule Bottom Navigation Controller */}
        <footer
          className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-6 pt-2 fintech-floating-footer select-none"
          style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
        >
          <div className="pointer-events-none max-w-5xl mx-auto w-full flex items-center justify-between gap-2">
            {/* Left Floating Capsule: Back Button (if > 0) + Step Dots & Counter */}
            <div className="pointer-events-auto relative h-[48px] p-1 rounded-full fintech-capsule flex items-center gap-1.5 min-w-0">
              <AnimatePresence initial={false}>
                {currentStep > 0 && (
                  <motion.div
                    initial={prefersReduced ? false : { opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={prefersReduced ? undefined : { opacity: 0, x: -10 }}
                    transition={{ duration: 0.18, ease: EASE_OUT_EXPO }}
                    className="flex items-center gap-1.5 shrink-0"
                  >
                    <button
                      type="button"
                      onClick={handlePrev}
                      className="h-[38px] flex items-center gap-1 px-3 sm:px-3.5 bg-[#ffffff] dark:bg-[#2a2e39] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-full text-xs sm:text-sm font-semibold transition-all cursor-pointer active:scale-95 shrink-0 whitespace-nowrap"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                      <span>Kembali</span>
                    </button>
                    <div className="w-px h-5 bg-[#e5e5e5] dark:bg-[#2a2e39] shrink-0" />
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="flex flex-col items-center justify-center gap-1 px-3 shrink-0">
                <div className="flex items-center gap-1.5">
                  {stepsMeta.map((s, idx) => {
                    const isActive = idx === currentStep;
                    const isCompleted = idx < currentStep;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => handleGoToStep(idx)}
                        className="relative h-2 flex items-center justify-center cursor-pointer"
                        style={{ width: isActive ? 22 : 8 }}
                        title={`Buka ${s.label}`}
                        aria-label={`Buka ${s.label}`}
                      >
                        {isActive ? (
                          <motion.span
                            layoutId="onboarding-bottom-dot-active"
                            transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                            className="block w-full h-1.5 rounded-full bg-[#ea580c]"
                          />
                        ) : (
                          <span
                            className={`block w-1.5 h-1.5 rounded-full transition-colors ${
                              isCompleted
                                ? 'bg-[#131722] dark:bg-[#d4d4d4]'
                                : 'bg-[#d4d4d4] dark:bg-[#404040] hover:bg-[#8a8a8a]'
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
                <span className="text-[9.5px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] tabular-nums tracking-wider leading-none whitespace-nowrap">
                  {currentStep + 1} / {totalSteps}
                </span>
              </div>
            </div>

            {/* Right Floating Action: Next / Start Button */}
            {currentStep === totalSteps - 1 ? (
              <motion.button
                type="button"
                onClick={handleFinish}
                whileHover={prefersReduced ? undefined : { scale: 1.02 }}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                className={`pointer-events-auto relative h-[48px] flex items-center gap-1.5 px-6 rounded-full transition-colors cursor-pointer overflow-hidden group shrink-0 whitespace-nowrap ${BTN_PRIMARY_FINTECH}`}
              >
                <span className="relative z-10 flex items-center gap-1.5 font-sans font-black uppercase tracking-wider text-xs sm:text-sm leading-none antialiased whitespace-nowrap">
                  {authMode ? (allowRegistration ? 'Masuk / Daftar' : 'Masuk') : 'Mulai'}
                  <ArrowRight className="w-3.5 h-3.5 stroke-[1] group-hover:translate-x-0.5 transition-transform shrink-0" />
                </span>
              </motion.button>
            ) : (
              <motion.button
                type="button"
                onClick={handleNext}
                whileHover={prefersReduced ? undefined : { scale: 1.02 }}
                whileTap={prefersReduced ? undefined : { scale: 0.96 }}
                className={`pointer-events-auto group relative h-[48px] flex items-center gap-1 px-6 rounded-full text-xs sm:text-sm font-bold transition-colors cursor-pointer shrink-0 whitespace-nowrap ${BTN_PRIMARY_FINTECH}`}
              >
                <span>Lanjut</span>
                <ChevronRight className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
              </motion.button>
            )}
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
};
