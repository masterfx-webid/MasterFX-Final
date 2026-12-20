import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  Eye,
  EyeOff,
  Layers,
  Maximize,
  Minimize,
} from 'lucide-react';
import { MagnetMode } from '../utils/drawingToolsEngine';
import {
  getDrawingToolLabel,
  renderDrawingToolIcon,
} from './DrawingToolsBottomModal';
import { BTN_ACTIVE_FINTECH } from '../utils/buttonStyles';

interface DrawingModeToolbarProps {
  activeToolId: string;
  magnetMode: MagnetMode;
  onSetMagnetMode: (mode: MagnetMode) => void;
  stayInDrawingMode: boolean;
  onToggleStayInDrawingMode: () => void;
  hideIndicators: boolean;
  onToggleHideIndicators: () => void;
  hidePositionsAndOrders: boolean;
  onToggleHidePositionsAndOrders: () => void;
  onOpenToolPicker: () => void;
  onOpenObjectTree: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  isDarkTheme?: boolean;
}

type ActivePopover = 'magnet' | 'visibility' | null;

const WeakMagnetIcon: React.FC<{ className?: string }> = ({ className = 'w-[20px] h-[20px]' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M5.5 11.5V8a6.5 6.5 0 0 1 13 0v3.5" />
    <path d="M5.5 11.5v6a1.5 1.5 0 0 0 1.5 1.5h2a1.5 1.5 0 0 0 1.5-1.5v-6" />
    <path d="M13.5 11.5v6A1.5 1.5 0 0 0 15 19h2a1.5 1.5 0 0 0 1.5-1.5v-6" />
    <line x1="5.5" y1="14.5" x2="10.5" y2="14.5" />
    <line x1="13.5" y1="14.5" x2="18.5" y2="14.5" />
  </svg>
);

const StrongMagnetIcon: React.FC<{ className?: string }> = ({ className = 'w-[20px] h-[20px]' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M5.5 10.5V7.5a6.5 6.5 0 0 1 13 0v3" />
    <path d="M5.5 10.5v4.5A1.5 1.5 0 0 0 7 16.5h2a1.5 1.5 0 0 0 1.5-1.5v-4.5" />
    <path d="M13.5 10.5v4.5A1.5 1.5 0 0 0 15 16.5h2a1.5 1.5 0 0 0 1.5-1.5v-4.5" />
    <line x1="5.5" y1="13" x2="10.5" y2="13" />
    <line x1="13.5" y1="13" x2="18.5" y2="13" />
    <polyline points="8.2,18.5 7,20.5 8.8,20.5 7.6,22.5" />
    <polyline points="15.8,18.5 14.6,20.5 16.4,20.5 15.2,22.5" />
  </svg>
);

const StayInDrawingIcon: React.FC<{ className?: string }> = ({ className = 'w-[20px] h-[20px]' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M14.2 4.3a1.8 1.8 0 0 1 2.5 2.5L7.6 15.9 4 17l1.1-3.6L14.2 4.3Z" />
    <line x1="12.5" y1="6.1" x2="15" y2="8.6" />
    <rect x="14.5" y="15" width="6.5" height="5.2" rx="0.6" />
    <path d="M16 15v-1.6a1.75 1.75 0 0 1 3.5 0V15" />
  </svg>
);

const HideIndicatorsIcon: React.FC<{ className?: string }> = ({ className = 'w-[20px] h-[20px]' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M2 10.5s3.6-5.5 9-5.5c2.2 0 4.1.7 5.7 1.7" />
    <path d="M20 10.5s-1.2 1.8-3.1 3.2" />
    <path d="M4.5 14.2C6.4 15.4 8.6 16 11 16c.8 0 1.6-.1 2.4-.2" />
    <circle cx="11" cy="10.5" r="2.1" />
    <line x1="3" y1="18" x2="19" y2="3.5" />
    <path d="M16.5 21v-4.2a1.4 1.4 0 0 1 1.4-1.4h.8" />
    <line x1="15.5" y1="18" x2="18.2" y2="18" />
    <line x1="19.5" y1="17.2" x2="22.2" y2="21" />
    <line x1="22.2" y1="17.2" x2="19.5" y2="21" />
  </svg>
);

const HidePositionsIcon: React.FC<{ className?: string }> = ({ className = 'w-[20px] h-[20px]' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M2 10.5s3.6-5.5 9-5.5c2.2 0 4.1.7 5.7 1.7" />
    <path d="M20 10.5s-1.2 1.8-3.1 3.2" />
    <path d="M4.5 14.2C6.4 15.4 8.6 16 11 16c.8 0 1.6-.1 2.4-.2" />
    <circle cx="11" cy="10.5" r="2.1" />
    <line x1="3" y1="18" x2="19" y2="3.5" />
    <polyline points="14.5,20.5 17,18 19.2,19.8 22,16.8" />
  </svg>
);

export const DrawingModeToolbar: React.FC<DrawingModeToolbarProps> = ({
  activeToolId,
  magnetMode,
  onSetMagnetMode,
  stayInDrawingMode,
  onToggleStayInDrawingMode,
  hideIndicators,
  onToggleHideIndicators,
  hidePositionsAndOrders,
  onToggleHidePositionsAndOrders,
  onOpenToolPicker,
  onOpenObjectTree,
  isFullscreen,
  onToggleFullscreen,
  isDarkTheme = false,
}) => {
  const [openPopover, setOpenPopover] = useState<ActivePopover>(null);
  const toolbarRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openPopover) return;
    const handlePointerDownOutside = (e: PointerEvent) => {
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenPopover(null);
      }
    };
    document.addEventListener('pointerdown', handlePointerDownOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDownOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openPopover]);

  const triggerHaptic = () => {
    try {
      if (typeof window !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(8);
      }
    } catch {}
  };

  const activeToolLabel = getDrawingToolLabel(activeToolId);
  const anyVisibilityHidden = hideIndicators || hidePositionsAndOrders;

  return (
    <div
      className="w-full px-2.5 sm:px-4 pt-1 shrink-0 z-40 bg-transparent pointer-events-none select-none font-['Plus_Jakarta_Sans',sans-serif]"
      style={{
        paddingBottom: 'max(10px, calc(env(safe-area-inset-bottom, 0px) + 6px))',
      }}
    >
      <div
        ref={toolbarRef}
        id="drawing_mode_bottom_toolbar"
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-auto relative w-full max-w-[540px] sm:max-w-xl lg:max-w-2xl mx-auto h-[54px] rounded-[22px] fintech-capsule px-2.5 sm:px-4 flex items-center"
      >
        {/* Subtle institutional micro-grid matching BottomBar */}
        <div className="absolute inset-0 rounded-[22px] overflow-hidden pointer-events-none opacity-25 dark:opacity-15 editorial-halftone z-0" />

      {/* Upward Floating Popovers */}
      <AnimatePresence>
        {openPopover === 'magnet' && (
          <motion.div
            id="drawing_toolbar_magnet_popover"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.14 }}
            className="absolute bottom-[calc(100%+8px)] left-1/2 -translate-x-1/2 w-[calc(100%-20px)] max-w-[320px] fintech-popover rounded-xl overflow-hidden z-50"
          >
            <div className="px-3 py-1.5 border-b border-[#ded6c5] dark:border-[#f5f2eb]/10 flex items-center justify-between">
              <span className="text-[9.5px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase">
                SNAP MAGNET
              </span>
              <span className="text-[10px] font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91]">
                {magnetMode === 'strong' ? 'KUAT' : magnetMode === 'weak' ? 'LEMAH' : 'MATI'}
              </span>
            </div>

            <button
              type="button"
              id="btn_magnet_weak"
              onClick={() => {
                triggerHaptic();
                onSetMagnetMode(magnetMode === 'weak' ? 'off' : 'weak');
                setOpenPopover(null);
              }}
              className={`w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer border-b border-[#ded6c5] dark:border-[#302b26] ${
                magnetMode === 'weak'
                  ? BTN_ACTIVE_FINTECH
                  : 'text-[#121110] dark:text-[#f5f2eb] hover:bg-[#ede7db] dark:hover:bg-[#201d1a]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs sm:text-[13px] font-bold tracking-tight">
                  Magnet Lemah
                </span>
                {magnetMode === 'weak' && (
                  <Check className="w-3.5 h-3.5 text-[#faf7ef] shrink-0" strokeWidth={1} />
                )}
              </div>
              <WeakMagnetIcon className="w-[19px] h-[19px] shrink-0" />
            </button>

            <button
              type="button"
              id="btn_magnet_strong"
              onClick={() => {
                triggerHaptic();
                onSetMagnetMode(magnetMode === 'strong' ? 'off' : 'strong');
                setOpenPopover(null);
              }}
              className={`w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                magnetMode === 'strong'
                  ? BTN_ACTIVE_FINTECH
                  : 'text-[#121110] dark:text-[#f5f2eb] hover:bg-[#ede7db] dark:hover:bg-[#201d1a]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs sm:text-[13px] font-bold tracking-tight">
                  Magnet Kuat
                </span>
                {magnetMode === 'strong' && (
                  <Check className="w-3.5 h-3.5 text-[#faf7ef] shrink-0" strokeWidth={1} />
                )}
              </div>
              <StrongMagnetIcon className="w-[19px] h-[19px] shrink-0" />
            </button>
          </motion.div>
        )}

        {openPopover === 'visibility' && (
          <motion.div
            id="drawing_toolbar_visibility_popover"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.14 }}
            className="absolute bottom-[calc(100%+8px)] left-1/2 -translate-x-1/2 w-[calc(100%-20px)] max-w-[320px] fintech-popover rounded-xl overflow-hidden z-50"
          >
            <div className="px-3 py-1.5 border-b border-[#ded6c5] dark:border-[#f5f2eb]/10 flex items-center justify-between">
              <span className="text-[9.5px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase">
                TAMPILAN CHART
              </span>
              <span className="text-[10px] font-mono-num font-semibold text-[#716d66] dark:text-[#a69e91]">
                VISIBILITAS
              </span>
            </div>

            <button
              type="button"
              id="btn_visibility_indicators"
              onClick={() => {
                triggerHaptic();
                onToggleHideIndicators();
                setOpenPopover(null);
              }}
              className={`w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer border-b border-[#ded6c5] dark:border-[#302b26] ${
                hideIndicators
                  ? BTN_ACTIVE_FINTECH
                  : 'text-[#121110] dark:text-[#f5f2eb] hover:bg-[#ede7db] dark:hover:bg-[#201d1a]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs sm:text-[13px] font-bold tracking-tight">
                  {hideIndicators ? 'Tampilkan indikator' : 'Sembunyikan indikator'}
                </span>
                {hideIndicators && (
                  <Check className="w-3.5 h-3.5 text-[#faf7ef] shrink-0" strokeWidth={1} />
                )}
              </div>
              <HideIndicatorsIcon className="w-[19px] h-[19px] shrink-0" />
            </button>

            <button
              type="button"
              id="btn_visibility_positions"
              onClick={() => {
                triggerHaptic();
                onToggleHidePositionsAndOrders();
                setOpenPopover(null);
              }}
              className={`w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left transition-colors cursor-pointer ${
                hidePositionsAndOrders
                  ? BTN_ACTIVE_FINTECH
                  : 'text-[#121110] dark:text-[#f5f2eb] hover:bg-[#ede7db] dark:hover:bg-[#201d1a]'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-xs sm:text-[13px] font-bold tracking-tight">
                  {hidePositionsAndOrders
                    ? 'Tampilkan posisi & order'
                    : 'Sembunyikan posisi & order'}
                </span>
                {hidePositionsAndOrders && (
                  <Check className="w-3.5 h-3.5 text-[#faf7ef] shrink-0" strokeWidth={1} />
                )}
              </div>
              <HidePositionsIcon className="w-[19px] h-[19px] shrink-0" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Symmetrical Balanced 3-Group Toolbar Layout */}
      <div className="relative z-10 w-full max-w-xl mx-auto flex items-center justify-between gap-1.5">
        {/* Left Group: Active Tool Picker + Divider */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            id="btn_drawing_toolbar_active_tool"
            onClick={() => {
              triggerHaptic();
              setOpenPopover(null);
              onOpenToolPicker();
            }}
            title={`Alat Aktif: ${activeToolLabel} (Ketuk untuk ganti)`}
            aria-label={`Alat Aktif: ${activeToolLabel}`}
            style={
              {
                '--tool-bg': isDarkTheme ? '#201d1a' : '#f4efe4',
              } as React.CSSProperties
            }
            className="h-[38px] min-w-[42px] px-2.5 rounded-xl fintech-pill-inactive flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-colors"
          >
            {renderDrawingToolIcon(activeToolId)}
            <span className="hidden sm:inline text-[11px] font-bold tracking-tight whitespace-nowrap max-w-[110px] truncate">
              {activeToolLabel}
            </span>
          </button>

          <div className="h-5 w-px bg-[#ded6c5] dark:bg-[#302b26] shrink-0" />
        </div>

        {/* Center Group: Evenly Spaced Drawing Assistance Toggles */}
        <div className="flex-1 flex items-center justify-evenly min-w-0">
          {/* Magnet Mode */}
          <button
            type="button"
            id="btn_drawing_toolbar_magnet"
            onClick={() => {
              triggerHaptic();
              setOpenPopover((prev) => (prev === 'magnet' ? null : 'magnet'));
            }}
            title={
              magnetMode === 'strong'
                ? 'Magnet Kuat Aktif'
                : magnetMode === 'weak'
                ? 'Magnet Lemah Aktif'
                : 'Mode Magnet (Mati)'
            }
            aria-label="Mode Magnet"
            aria-expanded={openPopover === 'magnet'}
            aria-pressed={magnetMode !== 'off'}
            className={`relative h-[38px] w-[42px] rounded-xl border flex items-center justify-center cursor-pointer transition-colors active:scale-95 shrink-0 ${
              openPopover === 'magnet' || magnetMode !== 'off'
                ? BTN_ACTIVE_FINTECH
                : 'border-transparent text-[#121110] dark:text-[#f5f2eb] hover:bg-[#ede7db] dark:hover:bg-[#201d1a]'
            }`}
          >
            {magnetMode === 'strong' ? (
              <StrongMagnetIcon className="w-[19px] h-[19px]" />
            ) : (
              <WeakMagnetIcon className="w-[19px] h-[19px]" />
            )}
            {magnetMode !== 'off' && (
              <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[#faf7ef]" />
            )}
          </button>

          {/* Stay in Drawing Mode */}
          <button
            type="button"
            id="btn_drawing_toolbar_stay_in_mode"
            onClick={() => {
              triggerHaptic();
              setOpenPopover(null);
              onToggleStayInDrawingMode();
            }}
            title={
              stayInDrawingMode
                ? 'Tetap dalam Mode Menggambar: Aktif'
                : 'Tetap dalam Mode Menggambar: Nonaktif'
            }
            aria-label="Tetap dalam Mode Menggambar"
            aria-pressed={stayInDrawingMode}
            className={`h-[38px] w-[42px] rounded-xl border flex items-center justify-center cursor-pointer transition-colors active:scale-95 shrink-0 ${
              stayInDrawingMode
                ? BTN_ACTIVE_FINTECH
                : 'border-transparent text-[#121110] dark:text-[#f5f2eb] hover:bg-[#ede7db] dark:hover:bg-[#201d1a]'
            }`}
          >
            <StayInDrawingIcon className="w-[19px] h-[19px]" />
          </button>

          {/* Hide Indicators / Positions Eye */}
          <button
            type="button"
            id="btn_drawing_toolbar_visibility"
            onClick={() => {
              triggerHaptic();
              setOpenPopover((prev) => (prev === 'visibility' ? null : 'visibility'));
            }}
            title="Opsi Sembunyikan Indikator & Posisi"
            aria-label="Opsi Sembunyikan"
            aria-expanded={openPopover === 'visibility'}
            aria-pressed={anyVisibilityHidden}
            className={`relative h-[38px] w-[42px] rounded-xl border flex items-center justify-center cursor-pointer transition-colors active:scale-95 shrink-0 ${
              openPopover === 'visibility' || anyVisibilityHidden
                ? BTN_ACTIVE_FINTECH
                : 'border-transparent text-[#121110] dark:text-[#f5f2eb] hover:bg-[#ede7db] dark:hover:bg-[#201d1a]'
            }`}
          >
            {anyVisibilityHidden ? (
              <EyeOff className="w-[19px] h-[19px] stroke-[1]" />
            ) : (
              <Eye className="w-[19px] h-[19px] stroke-[1]" />
            )}
            {anyVisibilityHidden && (
              <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[#faf7ef]" />
            )}
          </button>
        </div>

        {/* Right Group: Divider + Object Tree + Fullscreen */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <div className="h-5 w-px bg-[#ded6c5] dark:bg-[#302b26] mr-1 shrink-0" />

          {/* Object Tree / Layers */}
          <button
            type="button"
            id="btn_drawing_toolbar_layers"
            onClick={() => {
              triggerHaptic();
              setOpenPopover(null);
              onOpenObjectTree();
            }}
            title="Pohon Objek (Lapisan)"
            aria-label="Pohon Objek"
            className="h-[38px] w-[42px] rounded-xl flex items-center justify-center text-[#121110] dark:text-[#f5f2eb] hover:bg-[#ede7db] dark:hover:bg-[#201d1a] cursor-pointer transition-colors active:scale-95"
          >
            <Layers className="w-[19px] h-[19px] stroke-[1]" />
          </button>

          {/* Fullscreen */}
          <button
            type="button"
            id="btn_drawing_toolbar_fullscreen"
            onClick={() => {
              triggerHaptic();
              setOpenPopover(null);
              onToggleFullscreen();
            }}
            title={isFullscreen ? 'Keluar Fullscreen' : 'Fullscreen Chart'}
            aria-label="Fullscreen Chart"
            aria-pressed={isFullscreen}
            className={`h-[38px] w-[42px] rounded-xl border flex items-center justify-center cursor-pointer transition-colors active:scale-95 ${
              isFullscreen
                ? BTN_ACTIVE_FINTECH
                : 'border-transparent text-[#121110] dark:text-[#f5f2eb] hover:bg-[#ede7db] dark:hover:bg-[#201d1a]'
            }`}
          >
            {isFullscreen ? (
              <Minimize className="w-[19px] h-[19px] stroke-[1]" />
            ) : (
              <Maximize className="w-[19px] h-[19px] stroke-[1]" />
            )}
          </button>
        </div>
      </div>
      </div>
    </div>
  );
};
