import React, { useEffect } from 'react';
import { motion } from 'motion/react';
import { Download, X, Share2, PlusSquare, CheckCircle2, ShieldCheck, RefreshCw } from 'lucide-react';
import { MasterFxBrandLogo } from './MasterFxBrandLogo';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

interface PwaInstallModalProps {
  isOpen: boolean;
  isInstallable: boolean;
  isIOS: boolean;
  onInstall: () => Promise<boolean>;
  onClose: () => void;
  hasUpdate?: boolean;
  onUpdate?: () => void;
}

export const PwaInstallModal: React.FC<PwaInstallModalProps> = ({
  isOpen,
  isInstallable,
  isIOS,
  onInstall,
  onClose,
  hasUpdate = false,
  onUpdate,
}) => {
  const [showAndroidGuide, setShowAndroidGuide] = React.useState(false);
  const [isInstalling, setIsInstalling] = React.useState(false);
  const [isUpdating, setIsUpdating] = React.useState(false);

  // ESC key handler to close modal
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
      id="apk_modal_wrapper"
      className="fixed inset-0 z-[110] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
    >
      {/* Backdrop Overlay */}
      <motion.div
        id="apk_modal_backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
        className="fixed inset-0 bg-[#121110]/65 cursor-pointer"
      />

      {/* Sliding Bottom Sheet Drawer - Institutional ICT/SMC Terminal */}
      <motion.div
        id="apk_modal_container"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
        className="relative w-full max-w-lg mx-auto fintech-sheet flex flex-col rounded-t-2xl sm:rounded-2xl sm:mb-4 overflow-hidden z-10 max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Subtle Institutional Micro-Grid */}
        <div className="absolute inset-0 pointer-events-none opacity-20 editorial-ledger-lines z-0" />

        {/* Floating Split-Capsule Header Bar */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 fintech-floating-header text-left select-none">
          <div className="pointer-events-none flex items-center justify-between gap-2">
            <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
              <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
                {hasUpdate ? <RefreshCw className="w-[18px] h-[18px]" /> : <Download className="w-[18px] h-[18px]" />}
              </div>
              <div className="min-w-0 text-left">
                <span className="text-[9px] font-mono-num font-bold tracking-[0.16em] text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                  {hasUpdate ? 'APK // PEMBARUAN RESMI' : 'APK // INSTALASI RESMI'}
                </span>
                <h1 className="text-[13px] sm:text-sm font-black font-sans text-[#121110] dark:text-[#f5f2eb] tracking-tight uppercase truncate leading-tight">
                  {hasUpdate ? 'UPDATE MASTERFX APK' : 'DOWNLOAD MASTERFX APK'}
                </h1>
              </div>
            </div>

            {/* Right Floating Close Button */}
            <button
              id="btn_close_apk_modal"
              type="button"
              onClick={onClose}
              className="pointer-events-auto relative w-[50px] h-[50px] flex items-center justify-center fintech-capsule hover:bg-[#ea580c] dark:hover:bg-[#ea580c] text-[#716d66] dark:text-[#a69e91] hover:text-[#faf7ef] dark:hover:text-[#faf7ef] hover:border-[#ea580c] dark:hover:border-[#ea580c] rounded-full transition-colors cursor-pointer active:scale-95 shrink-0"
              title="Tutup Modal"
              aria-label="Tutup Modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Clean, Focused Body */}
        <div className="overflow-y-auto no-scrollbar relative z-10 px-4 sm:px-5 pt-[70px] pb-[82px] space-y-4">
          {/* Hero Identity & Description */}
          <div className="rounded-2xl fintech-card p-4 sm:p-5 flex flex-col sm:flex-row items-center sm:items-start text-center sm:text-left gap-4">
            <div className="relative shrink-0">
              <MasterFxBrandLogo size="xl" rounded="md" />
              <div className="absolute -bottom-1.5 -right-1.5 bg-[#ea580c] text-[#faf7ef] p-0.5 rounded-full border border-[#faf7ef]/60">
                <ShieldCheck className="w-3.5 h-3.5" />
              </div>
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-center sm:justify-start mb-1.5">
                <span className="px-2 py-0.5 rounded-md text-[8.5px] fintech-badge font-mono-num font-bold uppercase tracking-wider">
                  {hasUpdate ? 'PEMBARUAN APLIKASI' : 'APLIKASI APK RESMI'}
                </span>
              </div>

              <h2 className="text-base sm:text-lg font-bold font-sans text-[#121110] dark:text-[#f5f2eb] tracking-tight mb-1.5">
                MasterFX Financial Terminal
              </h2>

              <p className="text-xs sm:text-[13px] text-[#544d42] dark:text-[#d6cfc4] leading-relaxed">
                {hasUpdate
                  ? 'Pembaruan sistem MasterFX telah siap. Perbarui ke rilis terkini untuk performa live feed kuotasi terbaik, akurasi SMC mutakhir, serta peningkatan stabilitas analitik.'
                  : 'Pasang aplikasi APK resmi MasterFX untuk akses instan tanpa batas, analisis teknikal berkecepatan tinggi, dan charting real-time layar penuh bebas gangguan browser di smartphone Anda.'}
              </p>
            </div>
          </div>

          {/* iOS Safari Guide */}
          {isIOS && !isInstallable && (
            <div className="rounded-2xl fintech-bubble-mine p-3.5 text-left space-y-2">
              <div className="flex items-center gap-1.5 text-[#ea580c] dark:text-[#fb923c]">
                <Share2 className="w-3.5 h-3.5" />
                <span className="text-[11px] font-mono-num font-bold uppercase tracking-wider">
                  Cara Pasang di iPhone / iPad (Safari):
                </span>
              </div>
              <ol className="text-[11.5px] text-[#121110] dark:text-[#f5f2eb] space-y-1.5 list-decimal list-inside pl-1 font-medium">
                <li>
                  Tekan tombol{' '}
                  <span className="font-bold inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md fintech-badge text-[#121110] dark:text-[#f5f2eb]">
                    <Share2 className="w-3 h-3 text-[#ea580c] dark:text-[#fb923c]" /> Share
                  </span>{' '}
                  di toolbar bawah Safari.
                </li>
                <li>
                  Pilih opsi{' '}
                  <span className="font-bold inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md fintech-badge text-[#121110] dark:text-[#f5f2eb]">
                    <PlusSquare className="w-3 h-3 text-[#ea580c] dark:text-[#fb923c]" /> Tambahkan ke Layar Utama
                  </span>.
                </li>
                <li>
                  Tekan <span className="font-bold text-[#ea580c] dark:text-[#fb923c]">Tambah</span> di kanan atas untuk memasang icon APK.
                </li>
              </ol>
            </div>
          )}

          {/* Android Chrome Guide */}
          {!isIOS && (!isInstallable || showAndroidGuide) && (
            <div className="rounded-2xl fintech-bubble-mine p-3.5 text-left space-y-2">
              <div className="flex items-center gap-1.5 text-[#ea580c] dark:text-[#fb923c]">
                <Download className="w-3.5 h-3.5" />
                <span className="text-[11px] font-mono-num font-bold uppercase tracking-wider">
                  Cara Pasang di Android (Chrome / Browser):
                </span>
              </div>
              <ol className="text-[11.5px] text-[#121110] dark:text-[#f5f2eb] space-y-1.5 list-decimal list-inside pl-1 font-medium">
                <li>
                  Ketuk ikon menu titik tiga (<span className="font-bold font-mono-num text-[#ea580c] dark:text-[#fb923c]">⋮</span>) di pojok kanan atas browser Chrome Anda.
                </li>
                <li>
                  Pilih opsi{' '}
                  <span className="font-bold inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md fintech-badge text-[#121110] dark:text-[#f5f2eb]">
                    Instal aplikasi
                  </span>{' '}
                  atau{' '}
                  <span className="font-bold inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md fintech-badge text-[#121110] dark:text-[#f5f2eb]">
                    Tambahkan ke Layar Utama
                  </span>.
                </li>
                <li>
                  Ketuk tombol <span className="font-bold text-[#ea580c] dark:text-[#fb923c]">Instal</span> pada jendela konfirmasi untuk memasang aplikasi.
                </li>
              </ol>
            </div>
          )}
        </div>

        {/* Floating Split-Capsule Footer Actions */}
        <footer
          className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-4 pt-2 fintech-floating-footer select-none"
          style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
        >
          <div className="pointer-events-none flex items-center justify-between gap-2">
            {/* Left Floating Dismiss Action */}
            <button
              id="btn_dismiss_apk_modal"
              type="button"
              onClick={onClose}
              className="pointer-events-auto relative h-[48px] sm:h-[50px] px-5 fintech-capsule hover:bg-[#eae3d5] dark:hover:bg-[#2a2621] hover:border-[#cbc1ae] dark:hover:border-[#423b34] text-[#544d42] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb] font-semibold text-[11px] sm:text-xs tracking-wider uppercase transition-colors cursor-pointer rounded-full active:scale-[0.98] font-mono-num whitespace-nowrap shrink-0"
            >
              NANTI SAJA
            </button>

            {/* Right Floating Primary Install / Update Action */}
            {hasUpdate ? (
              <button
                id="btn_confirm_update_apk"
                type="button"
                disabled={isUpdating}
                onClick={async () => {
                  if (isUpdating) return;
                  setIsUpdating(true);
                  try {
                    if (onUpdate) {
                      await Promise.resolve(onUpdate());
                    }
                  } finally {
                    setIsUpdating(false);
                  }
                }}
                className={`pointer-events-auto relative h-[48px] sm:h-[50px] px-5 sm:px-6 ${BTN_PRIMARY_FINTECH} active:scale-[0.98] disabled:opacity-80 font-bold text-[11px] sm:text-xs tracking-wider uppercase flex items-center justify-center gap-1.5 transition-all cursor-pointer rounded-full font-mono-num whitespace-nowrap shrink-0 ${isUpdating ? 'mfx-btn-skeleton !opacity-95' : ''}`}
              >
                <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                <span>{isUpdating ? 'MEMPERBARUI...' : 'PERBARUI APK'}</span>
              </button>
            ) : isInstallable ? (
              <button
                id="btn_confirm_download_apk"
                type="button"
                disabled={isInstalling}
                onClick={async () => {
                  if (isInstalling) return;
                  setIsInstalling(true);
                  try {
                    const res = await onInstall();
                    if (res) {
                      onClose();
                    } else {
                      setShowAndroidGuide(true);
                    }
                  } finally {
                    setIsInstalling(false);
                  }
                }}
                className={`pointer-events-auto relative h-[48px] sm:h-[50px] px-5 sm:px-6 ${BTN_PRIMARY_FINTECH} active:scale-[0.98] disabled:opacity-80 font-bold text-[11px] sm:text-xs tracking-wider uppercase flex items-center justify-center gap-1.5 transition-all cursor-pointer rounded-full font-mono-num whitespace-nowrap shrink-0 ${isInstalling ? 'mfx-btn-skeleton !opacity-95' : ''}`}
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>{isInstalling ? 'MEMASANG...' : 'PASANG APK'}</span>
              </button>
            ) : isIOS || showAndroidGuide ? (
              <button
                type="button"
                onClick={onClose}
                className={`pointer-events-auto relative h-[48px] sm:h-[50px] px-5 sm:px-6 ${BTN_PRIMARY_FINTECH} active:scale-[0.98] font-bold text-[11px] sm:text-xs tracking-wider uppercase flex items-center justify-center gap-1.5 transition-all cursor-pointer rounded-full font-mono-num whitespace-nowrap shrink-0`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span>SAYA MENGERTI</span>
              </button>
            ) : (
              <button
                id="btn_confirm_download_apk_fallback"
                type="button"
                disabled={isInstalling}
                onClick={async () => {
                  if (isInstalling) return;
                  setIsInstalling(true);
                  try {
                    const res = await onInstall();
                    if (res) {
                      onClose();
                    } else {
                      setShowAndroidGuide(true);
                    }
                  } finally {
                    setIsInstalling(false);
                  }
                }}
                className={`pointer-events-auto relative h-[48px] sm:h-[50px] px-5 sm:px-6 ${BTN_PRIMARY_FINTECH} active:scale-[0.98] disabled:opacity-80 font-bold text-[11px] sm:text-xs tracking-wider uppercase flex items-center justify-center gap-1.5 transition-all cursor-pointer rounded-full font-mono-num whitespace-nowrap shrink-0 ${isInstalling ? 'mfx-btn-skeleton !opacity-95' : ''}`}
              >
                <Download className="w-3.5 h-3.5 shrink-0" />
                <span>{isInstalling ? 'MEMASANG...' : 'PASANG APK'}</span>
              </button>
            )}
          </div>
        </footer>
      </motion.div>
    </div>
  );
};
