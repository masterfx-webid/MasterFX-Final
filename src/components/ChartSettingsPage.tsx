import React, { useState, useEffect, useRef } from 'react';
import { motion } from 'motion/react';
import {
  ChartSettings,
  SymbolInfo,
  DEFAULT_CHART_SETTINGS,
} from '../types';
import {
  X,
  Check,
  RotateCcw,
  Settings,
  ChevronDown,
  Upload,
  Trash2,
} from 'lucide-react';
import { BTN_ACTIVE_FINTECH, BTN_TAB_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH, BTN_BADGE_FINTECH } from '../utils/buttonStyles';

export type ChartSettingsTabKey = 'simbol' | 'status_garis' | 'kanvas';

interface ChartSettingsPageProps {
  settings: ChartSettings;
  onSaveSettings?: (newSettings: ChartSettings) => void;
  onUpdateSettings?: (newSettings: Partial<ChartSettings>) => void;
  onResetSettings?: () => void;
  onClose: () => void;
  isOpen?: boolean;
  currentSymbol: SymbolInfo;
  granularity?: number;
  onCaptureChart?: () => void;
  initialTab?: ChartSettingsTabKey;
}

type TabKey = ChartSettingsTabKey;

// Refined color palette for chart customization - Institutional & Classic
const COLOR_PALETTE = [
  '#089981', // Institutional Emerald Green (Bull)
  '#f23645', // Institutional Crimson Red (Bear)
  '#10b981', // Vivid Mint Green
  '#ef4444', // Vivid Coral Red
  '#121110', // Obsidian Ink
  '#ea580c', // Signal Orange
  '#ede7db', // Soft Warm Stone
  '#ded6c5', // Warm Hairline Border
  '#716d66', // Muted Warm Gray
  '#544d42', // Secondary Warm Umber
  '#f6f2e9', // Warm Parchment Canvas
  '#f97316', // Warm Amber Orange
  '#fb923c', // Soft Signal Orange
  '#9a3412', // Deep Burnt Orange
  '#d97706', // Killzone Amber
  '#faf7ef', // Warm Ivory Surface
];

const TIMEZONES = [
  { value: 'Asia/Jakarta', label: '(UTC+7) Jakarta / WIB' },
  { value: 'Asia/Makassar', label: '(UTC+8) Makassar / WITA' },
  { value: 'Asia/Jayapura', label: '(UTC+9) Jayapura / WIT' },
  { value: 'UTC', label: '(UTC+0) UTC (Universal Time)' },
  { value: 'America/New_York', label: '(UTC-4) New York (EDT)' },
  { value: 'Europe/London', label: '(UTC+1) London (BST)' },
  { value: 'Asia/Singapore', label: '(UTC+8) Singapura / SGT' },
  { value: 'Asia/Tokyo', label: '(UTC+9) Tokyo (JST)' },
];

const PRECISION_OPTIONS = [
  { value: -1, label: 'Bawaan Simbol' },
  { value: 0, label: '0 Desimal (1)' },
  { value: 1, label: '1 Desimal (0.1)' },
  { value: 2, label: '2 Desimal (0.01)' },
  { value: 3, label: '3 Desimal (0.001)' },
  { value: 4, label: '4 Desimal (0.0001)' },
  { value: 5, label: '5 Desimal (0.00001)' },
];

export interface InstitutionalTheme {
  id: string;
  name: string;
  badge: string;
  theme: 'light' | 'dark' | 'black' | 'cream' | 'sand';
  backgroundColor: string;
  gridColor: string;
  gridStyle?: 'dashed' | 'solid' | 'dotted';
  bullishBodyColor: string;
  bearishBodyColor: string;
  bullishBorderColor: string;
  bearishBorderColor: string;
  bullishWickColor: string;
  bearishWickColor: string;
  lastPriceLineColor: string;
}

export const INSTITUTIONAL_THEMES: InstitutionalTheme[] = [
  {
    id: 'dark_neon',
    name: 'Dark Pro Desk',
    badge: 'Mode Gelap Institusi',
    theme: 'dark',
    backgroundColor: '#0f0e0d',
    gridColor: '#26221e',
    gridStyle: 'dashed',
    bullishBodyColor: '#00e676',
    bearishBodyColor: '#ff1744',
    bullishBorderColor: '#00e676',
    bearishBorderColor: '#ff1744',
    bullishWickColor: '#00e676',
    bearishWickColor: '#ff1744',
    lastPriceLineColor: '#00e676',
  },
  {
    id: 'classic',
    name: 'Warm Light Pro',
    badge: 'Tema Standar MasterFX',
    theme: 'light',
    backgroundColor: '#f6f2e9',
    gridColor: '#e5ded1',
    gridStyle: 'dashed',
    bullishBodyColor: '#089981',
    bearishBodyColor: '#f23645',
    bullishBorderColor: '#089981',
    bearishBorderColor: '#f23645',
    bullishWickColor: '#089981',
    bearishWickColor: '#f23645',
    lastPriceLineColor: '#089981',
  },
  {
    id: 'monochrome',
    name: 'Monokrom Bersih',
    badge: 'Institusi Hitam-Warm Light',
    theme: 'light',
    backgroundColor: '#f6f2e9',
    gridColor: '#e5ded1',
    gridStyle: 'dashed',
    bullishBodyColor: '#faf7ef',
    bearishBodyColor: '#121110',
    bullishBorderColor: '#121110',
    bearishBorderColor: '#121110',
    bullishWickColor: '#121110',
    bearishWickColor: '#121110',
    lastPriceLineColor: '#121110',
  },
  {
    id: 'cream',
    name: 'Ivory Parchment',
    badge: 'Warm Light Ramah Mata',
    theme: 'cream',
    backgroundColor: '#f6f2e9',
    gridColor: '#e5ded1',
    gridStyle: 'dashed',
    bullishBodyColor: '#059669',
    bearishBodyColor: '#dc2626',
    bullishBorderColor: '#059669',
    bearishBorderColor: '#dc2626',
    bullishWickColor: '#059669',
    bearishWickColor: '#dc2626',
    lastPriceLineColor: '#059669',
  },
  {
    id: 'sand',
    name: 'Warm Sand',
    badge: 'Pasir Institusi Kontras',
    theme: 'sand',
    backgroundColor: '#f4efe4',
    gridColor: '#ded6c5',
    gridStyle: 'dashed',
    bullishBodyColor: '#0f766e',
    bearishBodyColor: '#be123c',
    bullishBorderColor: '#0f766e',
    bearishBorderColor: '#be123c',
    bullishWickColor: '#0f766e',
    bearishWickColor: '#be123c',
    lastPriceLineColor: '#0f766e',
  },
];

export const ChartSettingsPage: React.FC<ChartSettingsPageProps> = ({
  settings,
  onSaveSettings,
  onUpdateSettings,
  onResetSettings,
  onClose,
  isOpen = true,
  currentSymbol,
  onCaptureChart,
  initialTab,
}) => {
  const [draftSettings, setDraftSettings] = useState<ChartSettings>(() => ({ ...settings }));
  const draftSettingsRef = useRef<ChartSettings>(draftSettings);
  draftSettingsRef.current = draftSettings;
  const [activeTab, setActiveTab] = useState<TabKey>(initialTab || 'simbol');
  const [isPrecisionMenuOpen, setIsPrecisionMenuOpen] = useState<boolean>(false);
  const [isTimezoneMenuOpen, setIsTimezoneMenuOpen] = useState<boolean>(false);
  const bgImageInputRef = useRef<HTMLInputElement | null>(null);
  const [bgUploadError, setBgUploadError] = useState<string | null>(null);
  const [isUploadingBg, setIsUploadingBg] = useState<boolean>(false);

  const [activeColorPicker, setActiveColorPicker] = useState<{
    key: keyof ChartSettings;
    color: string;
    label: string;
    anchorRect?: DOMRect;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      const synced = { ...settings };
      draftSettingsRef.current = synced;
      setDraftSettings(synced);
    }
  }, [isOpen, settings]);

  useEffect(() => {
    if (isOpen && initialTab) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const handleUpdate = <K extends keyof ChartSettings>(key: K, value: ChartSettings[K]) => {
    const nextSettings = { ...draftSettingsRef.current, [key]: value };
    draftSettingsRef.current = nextSettings;
    setDraftSettings(nextSettings);
    if (typeof onUpdateSettings === 'function') {
      onUpdateSettings({ [key]: value });
    } else if (typeof onSaveSettings === 'function') {
      onSaveSettings(nextSettings);
    }
  };

  const handleBatchUpdate = (updates: Partial<ChartSettings>) => {
    const nextSettings = { ...draftSettingsRef.current, ...updates };
    draftSettingsRef.current = nextSettings;
    setDraftSettings(nextSettings);
    if (typeof onUpdateSettings === 'function') {
      onUpdateSettings(updates);
    } else if (typeof onSaveSettings === 'function') {
      onSaveSettings(nextSettings);
    }
  };

  const handleApplyAndClose = () => {
    const current = draftSettingsRef.current;
    if (typeof onSaveSettings === 'function') {
      onSaveSettings(current);
    } else if (typeof onUpdateSettings === 'function') {
      onUpdateSettings(current);
    }
    onClose();
  };

  const handleResetToDefault = () => {
    const resetCopy = { ...DEFAULT_CHART_SETTINGS };
    draftSettingsRef.current = resetCopy;
    setDraftSettings(resetCopy);
    setBgUploadError(null);
    if (typeof onResetSettings === 'function') {
      onResetSettings();
    } else if (typeof onUpdateSettings === 'function') {
      onUpdateSettings(DEFAULT_CHART_SETTINGS);
    } else if (typeof onSaveSettings === 'function') {
      onSaveSettings(DEFAULT_CHART_SETTINGS);
    }
  };

  const handleUploadBgImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/') && !/\.(png|jpe?g|webp|gif|svg|bmp|avif)$/i.test(file.name)) {
      setBgUploadError('Format file harus berupa gambar (JPG, PNG, WebP, GIF, SVG).');
      return;
    }

    if (file.size > 15 * 1024 * 1024) {
      setBgUploadError('Ukuran file maksimal 15 MB.');
      return;
    }

    setBgUploadError(null);
    setIsUploadingBg(true);

    const reader = new FileReader();
    reader.onerror = () => {
      setIsUploadingBg(false);
      setBgUploadError('Gagal membaca file gambar. Coba pilih file lain.');
    };
    reader.onload = () => {
      const rawResult = typeof reader.result === 'string' ? reader.result : '';
      if (!rawResult) {
        setIsUploadingBg(false);
        setBgUploadError('File gambar kosong atau tidak valid.');
        return;
      }

      // Small SVG files can be stored directly without raster loss
      if (file.type === 'image/svg+xml' && rawResult.length <= 450_000) {
        const nextOpacity =
          typeof draftSettingsRef.current.bullBearOpacity === 'number' &&
          draftSettingsRef.current.bullBearOpacity > 6
            ? draftSettingsRef.current.bullBearOpacity
            : 25;
        handleBatchUpdate({
          showBullBearBg: true,
          customBgImage: rawResult,
          customBgImageName: file.name,
          bullBearOpacity: nextOpacity,
        });
        setIsUploadingBg(false);
        return;
      }

      const img = new Image();
      img.onerror = () => {
        setIsUploadingBg(false);
        setBgUploadError('Gambar tidak dapat diproses oleh browser.');
      };
      img.onload = () => {
        try {
          const MAX_BYTES_CHARS = 480_000;
          let maxDim = 1400;
          let finalDataUrl = rawResult;

          const needsProcessing =
            rawResult.length > MAX_BYTES_CHARS || img.width > maxDim || img.height > maxDim;

          if (needsProcessing) {
            const canvas = document.createElement('canvas');
            const ctx = canvas.getContext('2d');
            if (ctx) {
              const renderScaled = (dimLimit: number, mime: string, quality: number) => {
                const scale = Math.min(1, dimLimit / Math.max(img.width || 1, img.height || 1));
                canvas.width = Math.max(1, Math.round((img.width || 1) * scale));
                canvas.height = Math.max(1, Math.round((img.height || 1) * scale));
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
                return canvas.toDataURL(mime, quality);
              };

              // Prefer WebP (preserves alpha & compresses well), step down quality/size if needed
              let candidate = renderScaled(maxDim, 'image/webp', 0.86);
              if (!candidate.startsWith('data:image/webp')) {
                // Browser without WebP canvas encoder fallback
                candidate = renderScaled(960, 'image/jpeg', 0.84);
              }
              const attempts: Array<[number, number]> = [
                [1400, 0.72],
                [1200, 0.65],
                [960, 0.58],
                [760, 0.5],
              ];
              for (const [dim, q] of attempts) {
                if (candidate.length <= MAX_BYTES_CHARS) break;
                const mime = candidate.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';
                candidate = renderScaled(dim, mime, q);
              }
              finalDataUrl = candidate;
            }
          }

          if (finalDataUrl.length > 1_800_000) {
            setIsUploadingBg(false);
            setBgUploadError('Ukuran gambar masih terlalu besar setelah kompresi. Gunakan gambar lain.');
            return;
          }

          const nextOpacity =
            typeof draftSettingsRef.current.bullBearOpacity === 'number' &&
            draftSettingsRef.current.bullBearOpacity > 6
              ? draftSettingsRef.current.bullBearOpacity
              : 25;

          handleBatchUpdate({
            showBullBearBg: true,
            customBgImage: finalDataUrl,
            customBgImageName: file.name,
            bullBearOpacity: nextOpacity,
          });
          setIsUploadingBg(false);
        } catch {
          setIsUploadingBg(false);
          setBgUploadError('Terjadi kesalahan saat mengoptimalkan gambar.');
        }
      };
      img.src = rawResult;
    };
    reader.readAsDataURL(file);
  };

  const getActiveThemeId = (): string => {
    if (
      draftSettings.theme === 'dark' ||
      draftSettings.theme === 'black' ||
      draftSettings.backgroundColor === '#0f0e0d' ||
      draftSettings.backgroundColor === '#0b0f17' ||
      draftSettings.backgroundColor === '#0e1117' ||
      draftSettings.backgroundColor === '#000000'
    ) {
      return 'dark_neon';
    }
    if (
      (draftSettings.bullishBodyColor === '#faf7ef' ||
        draftSettings.bullishBodyColor === '#f6f2e9') &&
      (draftSettings.bearishBodyColor === '#121110' || draftSettings.bearishBodyColor === '#0f172a' || draftSettings.bearishBodyColor === '#1a1918')
    ) {
      return 'monochrome';
    }
    if (draftSettings.theme === 'cream' || draftSettings.backgroundColor === '#faf7ef' || draftSettings.backgroundColor === '#f4f0e6') return 'cream';
    if (draftSettings.theme === 'sand' || draftSettings.backgroundColor === '#f4efe4' || draftSettings.backgroundColor === '#eee9dc') return 'sand';
    if (draftSettings.theme === 'light' || draftSettings.backgroundColor === '#f6f2e9' || draftSettings.backgroundColor === '#f3f5f8' || draftSettings.backgroundColor === '#f8f8f6') return 'classic';
    return '';
  };

  const handleApplyInstitutionalTheme = (preset: InstitutionalTheme) => {
    handleBatchUpdate({
      theme: preset.theme,
      backgroundColor: preset.backgroundColor,
      gridColor: preset.gridColor,
      gridStyle: preset.gridStyle || 'dashed',
      bullishBodyColor: preset.bullishBodyColor,
      bearishBodyColor: preset.bearishBodyColor,
      bullishBorderColor: preset.bullishBorderColor,
      bearishBorderColor: preset.bearishBorderColor,
      bullishWickColor: preset.bullishWickColor,
      bearishWickColor: preset.bearishWickColor,
      lastPriceLineColor: preset.lastPriceLineColor,
    });
  };

  return (
    <div
      id="modal_chart_settings_wrapper"
      className="fixed inset-0 z-[115] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
    >
      {/* Backdrop Dimmer Overlay */}
      <motion.div
        id="chart_settings_backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
        className="fixed inset-0 bg-[#121110]/65 cursor-pointer"
      />

      {/* Sliding Bottom Sheet Drawer */}
      <motion.div
        id="modal_chart_settings"
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
        className="relative w-full max-w-xl md:max-w-2xl mx-auto fintech-sheet border-t border-x border-b-0 sm:border-b flex flex-col rounded-t-2xl sm:rounded-2xl sm:mb-4 overflow-hidden z-10 max-h-[85vh] sm:max-h-[82vh]"
        onClick={(e) => {
          e.stopPropagation();
          setIsPrecisionMenuOpen(false);
          setIsTimezoneMenuOpen(false);
        }}
      >
        <div className="absolute inset-0 pointer-events-none opacity-25 dark:opacity-5 editorial-ledger-lines z-0" />

        {/* Floating Split Capsule Header */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
          <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
            <div className="w-[34px] h-[34px] text-[#ea580c] dark:text-[#fb923c] flex items-center justify-center shrink-0">
              <Settings className="w-[18px] h-[18px]" />
            </div>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                TAMPILAN CHART
              </span>
              <h3 className="text-[13px] sm:text-sm font-black font-sans text-[#121110] dark:text-[#f5f2eb] tracking-tight uppercase truncate leading-tight">
                PENGATURAN CHART
              </h3>
            </div>
          </div>

          <button
            onClick={onClose}
            title="Tutup"
            className="pointer-events-auto relative w-[50px] h-[50px] rounded-full fintech-capsule hover:bg-[#ea580c] hover:border-[#ea580c] flex items-center justify-center text-[#121110] dark:text-[#f5f2eb] hover:text-[#faf7ef] transition-colors cursor-pointer active:scale-95 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Menu-Akun Style Underline Tab Navigation */}
        <div className="relative z-20 shrink-0 px-3.5 sm:px-4.5 pt-[64px] select-none">
          <div className="flex items-center border-b border-[#ded6c5] dark:border-[#302b26]">
            {[
              { id: 'simbol' as TabKey, label: 'Simbol' },
              { id: 'status_garis' as TabKey, label: 'Garis & Skala' },
              { id: 'kanvas' as TabKey, label: 'Kanvas & Grid' },
            ].map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(tab.id);
                    setIsPrecisionMenuOpen(false);
                    setIsTimezoneMenuOpen(false);
                  }}
                  className={`relative flex-1 py-2.5 px-2 text-xs font-bold whitespace-nowrap cursor-pointer transition-colors flex items-center justify-center ${
                    isActive
                      ? 'text-[#ea580c] dark:text-[#fb923c]'
                      : 'text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {isActive && (
                    <span className="absolute bottom-0 inset-x-2 h-[2px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scrollable Content Area */}
        <div className="flex-1 px-3.5 sm:px-4.5 pt-3.5 pb-[78px] overflow-y-auto overscroll-contain space-y-3 font-mono-num text-xs relative z-10">
          {/* TAB 1: SIMBOL */}
          {activeTab === 'simbol' && (
            <div className="space-y-3 font-sans">
              {/* Candlestick Styling Box */}
              <div className="p-3.5 rounded-2xl fintech-card space-y-3">
                <div className="flex items-center justify-between border-b border-[#121110]/10 dark:border-[#f5f2eb]/10 pb-1.5">
                  <span className="text-[10.5px] font-bold text-[#716d66] dark:text-[#a69e91] uppercase tracking-wider">
                    Pewarnaan Lilin (Candle Colors)
                  </span>
                  <span className="text-[9.5px] text-[#716d66] dark:text-[#a69e91] font-mono-num">
                    Bullish / Bearish
                  </span>
                </div>

                {/* Show Main Series */}
                <label className="flex items-center justify-between py-1 cursor-pointer group">
                  <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb] group-hover:text-[#ea580c] transition-colors">
                    Tampilkan seri harga / lilin utama
                  </span>
                  <input
                    type="checkbox"
                    checked={draftSettings.showMainSeries !== false}
                    onChange={(e) => handleUpdate('showMainSeries', e.target.checked)}
                    className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                  />
                </label>

                <div className="h-[1px] bg-[#121110]/10 dark:bg-[#f5f2eb]/10 w-full" />

                {/* Color bar by prev close */}
                <label className="flex items-center justify-between py-1 cursor-pointer group">
                  <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb] group-hover:text-[#ea580c] transition-colors">
                    Warnai bar berdasarkan penutupan sebelumnya
                  </span>
                  <input
                    type="checkbox"
                    checked={draftSettings.colorBarByPrevClose}
                    onChange={(e) => handleUpdate('colorBarByPrevClose', e.target.checked)}
                    className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                  />
                </label>

                <div className="h-[1px] bg-[#121110]/10 dark:bg-[#f5f2eb]/10 w-full" />

                {/* Body Colors */}
                <div className="flex items-center justify-between py-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftSettings.showBody}
                      onChange={(e) => handleUpdate('showBody', e.target.checked)}
                      className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">
                      Badan Lilin (Body)
                    </span>
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setActiveColorPicker({
                          key: 'bullishBodyColor',
                          color: draftSettings.bullishBodyColor,
                          label: 'Warna Badan Naik (Bullish)',
                        })
                      }
                      title="Warna Naik"
                      className="w-7 h-7 rounded-md border border-[#ded6c5] dark:border-[#302b26] cursor-pointer hover:border-[#ea580c] transition-colors"
                      style={{ backgroundColor: draftSettings.bullishBodyColor }}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setActiveColorPicker({
                          key: 'bearishBodyColor',
                          color: draftSettings.bearishBodyColor,
                          label: 'Warna Badan Turun (Bearish)',
                        })
                      }
                      title="Warna Turun"
                      className="w-7 h-7 rounded-md border border-[#ded6c5] dark:border-[#302b26] cursor-pointer hover:border-[#ea580c] transition-colors"
                      style={{ backgroundColor: draftSettings.bearishBodyColor }}
                    />
                  </div>
                </div>

                {/* Border Colors */}
                <div className="flex items-center justify-between py-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftSettings.showBorders}
                      onChange={(e) => handleUpdate('showBorders', e.target.checked)}
                      className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">
                      Garis Tepi (Borders)
                    </span>
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setActiveColorPicker({
                          key: 'bullishBorderColor',
                          color: draftSettings.bullishBorderColor,
                          label: 'Garis Tepi Naik (Bullish)',
                        })
                      }
                      title="Garis Tepi Naik"
                      className="w-7 h-7 rounded-md border border-[#ded6c5] dark:border-[#302b26] cursor-pointer hover:border-[#ea580c] transition-colors"
                      style={{ backgroundColor: draftSettings.bullishBorderColor }}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setActiveColorPicker({
                          key: 'bearishBorderColor',
                          color: draftSettings.bearishBorderColor,
                          label: 'Garis Tepi Turun (Bearish)',
                        })
                      }
                      title="Garis Tepi Turun"
                      className="w-7 h-7 rounded-md border border-[#ded6c5] dark:border-[#302b26] cursor-pointer hover:border-[#ea580c] transition-colors"
                      style={{ backgroundColor: draftSettings.bearishBorderColor }}
                    />
                  </div>
                </div>

                {/* Wick Colors */}
                <div className="flex items-center justify-between py-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftSettings.showWicks}
                      onChange={(e) => handleUpdate('showWicks', e.target.checked)}
                      className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">
                      Sumbu / Ekor (Wicks)
                    </span>
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setActiveColorPicker({
                          key: 'bullishWickColor',
                          color: draftSettings.bullishWickColor,
                          label: 'Sumbu Naik (Bullish)',
                        })
                      }
                      title="Sumbu Naik"
                      className="w-7 h-7 rounded-md border border-[#ded6c5] dark:border-[#302b26] cursor-pointer hover:border-[#ea580c] transition-colors"
                      style={{ backgroundColor: draftSettings.bullishWickColor }}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setActiveColorPicker({
                          key: 'bearishWickColor',
                          color: draftSettings.bearishWickColor,
                          label: 'Sumbu Turun (Bearish)',
                        })
                      }
                      title="Sumbu Turun"
                      className="w-7 h-7 rounded-md border border-[#ded6c5] dark:border-[#302b26] cursor-pointer hover:border-[#ea580c] transition-colors"
                      style={{ backgroundColor: draftSettings.bearishWickColor }}
                    />
                  </div>
                </div>
              </div>

              {/* Data Precision & Timezone Box */}
              <div className="p-3.5 rounded-2xl fintech-card space-y-3">
                <div className="border-b border-[#121110]/10 dark:border-[#f5f2eb]/10 pb-1.5">
                  <span className="text-[10.5px] font-bold text-[#716d66] dark:text-[#a69e91] uppercase tracking-wider">
                    Modifikasi Data & Presisi
                  </span>
                </div>

                {/* Custom Precision Selector Button & Dropdown */}
                <div className="flex items-center justify-between py-1 relative">
                  <div>
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb] block">Presisi Desimal</span>
                    <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] font-sans">Jumlah angka desimal di sumbu harga</span>
                  </div>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsPrecisionMenuOpen(!isPrecisionMenuOpen);
                        setIsTimezoneMenuOpen(false);
                      }}
                      className="h-8 px-3 rounded-lg fintech-pill-inactive text-xs font-bold text-[#121110] dark:text-[#f5f2eb] cursor-pointer flex items-center gap-2 font-mono-num transition-colors"
                    >
                      <span>
                        {PRECISION_OPTIONS.find((p) => p.value === draftSettings.precision)?.label || 'Bawaan Simbol'}
                      </span>
                      <ChevronDown className={`w-3.5 h-3.5 text-[#716d66] dark:text-[#a69e91] transition-transform ${isPrecisionMenuOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {/* Professional Dropdown Menu for Precision */}
                    {isPrecisionMenuOpen && (
                      <div
                        className="absolute right-0 bottom-full mb-1 z-30 w-52 rounded-xl fintech-popover py-1 animate-in fade-in zoom-in-95 overflow-hidden"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="px-2.5 py-1 text-[9.5px] font-bold text-[#716d66] dark:text-[#a69e91] uppercase border-b border-[#ded6c5] dark:border-[#302b26]">
                          Pilih Presisi Angka
                        </div>
                        {PRECISION_OPTIONS.map((opt) => {
                          const isSelected = draftSettings.precision === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => {
                                handleUpdate('precision', opt.value);
                                setIsPrecisionMenuOpen(false);
                              }}
                              className={`w-full px-3 py-1.5 text-xs text-left flex items-center justify-between font-mono-num cursor-pointer transition-colors bg-transparent ${
                                isSelected
                                  ? `${BTN_TAB_ACTIVE_FINTECH} font-bold`
                                  : 'text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                              }`}
                            >
                              <span>{opt.label}</span>
                              {isSelected && <Check className="w-3.5 h-3.5" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Custom Timezone Selector Button & Dropdown */}
                <div className="flex items-center justify-between py-1 relative border-t border-[#121110]/10 dark:border-[#f5f2eb]/10 pt-2.5">
                  <div>
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb] block">Zona Waktu Sesi</span>
                    <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] font-sans">Penyesuaian jam pembukaan candle</span>
                  </div>
                  <div className="relative">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsTimezoneMenuOpen(!isTimezoneMenuOpen);
                        setIsPrecisionMenuOpen(false);
                      }}
                      className="h-8 px-3 rounded-lg fintech-pill-inactive text-xs font-bold text-[#121110] dark:text-[#f5f2eb] cursor-pointer flex items-center gap-2 font-mono-num transition-colors max-w-[190px]"
                    >
                      <span className="truncate">
                        {TIMEZONES.find((t) => t.value === draftSettings.timezone)?.label.split(' ')[0] || '(UTC+7)'} {TIMEZONES.find((t) => t.value === draftSettings.timezone)?.label.split(' ')[1] || 'Jakarta'}
                      </span>
                      <ChevronDown className={`w-3.5 h-3.5 text-[#716d66] dark:text-[#a69e91] shrink-0 transition-transform ${isTimezoneMenuOpen ? 'rotate-180' : ''}`} />
                    </button>

                    {/* Professional Dropdown Menu for Timezone */}
                    {isTimezoneMenuOpen && (
                      <div
                        className="absolute right-0 bottom-full mb-1 z-30 w-64 max-h-56 overflow-y-auto rounded-xl fintech-popover py-1 animate-in fade-in zoom-in-95 font-sans"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="px-2.5 py-1 text-[9.5px] font-bold text-[#716d66] dark:text-[#a69e91] uppercase border-b border-[#ded6c5] dark:border-[#302b26]">
                          Pilih Zona Waktu
                        </div>
                        {TIMEZONES.map((tz) => {
                          const isSelected = draftSettings.timezone === tz.value;
                          return (
                            <button
                              key={tz.value}
                              type="button"
                              onClick={() => {
                                handleUpdate('timezone', tz.value);
                                setIsTimezoneMenuOpen(false);
                              }}
                              className={`w-full px-3 py-2 text-xs text-left flex items-center justify-between cursor-pointer transition-colors bg-transparent ${
                                isSelected
                                  ? `${BTN_TAB_ACTIVE_FINTECH} font-bold`
                                  : 'text-[#121110] dark:text-[#f5f2eb] hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                              }`}
                            >
                              <span className="truncate">{tz.label}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 shrink-0 ml-1" />}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

              </div>
            </div>
          )}

          {/* TAB 2: STATUS GARIS & SKALA */}
          {activeTab === 'status_garis' && (
            <div className="space-y-3 font-sans">
              <div className="p-3.5 rounded-2xl fintech-card space-y-3">
                <div className="border-b border-[#121110]/10 dark:border-[#f5f2eb]/10 pb-1.5">
                  <span className="text-[10.5px] font-bold text-[#716d66] dark:text-[#a69e91] uppercase tracking-wider">
                    Garis Harga & Indikator Visual
                  </span>
                </div>

                {/* Live Price Line */}
                <div className="flex items-center justify-between py-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftSettings.showLastPriceLine}
                      onChange={(e) => handleUpdate('showLastPriceLine', e.target.checked)}
                      className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">
                      Garis Harga Terakhir (Live Price)
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveColorPicker({
                        key: 'lastPriceLineColor',
                        color: draftSettings.lastPriceLineColor,
                        label: 'Warna Garis Harga Terakhir',
                      })
                    }
                    className="w-7 h-7 rounded-md border border-[#ded6c5] dark:border-[#302b26] cursor-pointer hover:border-[#ea580c] transition-colors"
                    style={{ backgroundColor: draftSettings.lastPriceLineColor }}
                  />
                </div>

                {/* Broker Spread (Ask) Line */}
                <div className="flex items-center justify-between py-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftSettings.showSpreadLine ?? true}
                      onChange={(e) => handleUpdate('showSpreadLine', e.target.checked)}
                      className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">
                      Garis Spread Broker (Ask)
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveColorPicker({
                        key: 'spreadLineColor',
                        color: draftSettings.spreadLineColor || '#ea580c',
                        label: 'Warna Garis Spread Broker',
                      })
                    }
                    className="w-7 h-7 rounded-md border border-[#ded6c5] dark:border-[#302b26] cursor-pointer hover:border-[#ea580c] transition-colors"
                    style={{ backgroundColor: draftSettings.spreadLineColor || '#ea580c' }}
                  />
                </div>

                {/* Prev Close Line */}
                <div className="flex items-center justify-between py-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftSettings.showPrevCloseLine}
                      onChange={(e) => handleUpdate('showPrevCloseLine', e.target.checked)}
                      className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">
                      Garis Penutupan Hari Sebelumnya
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveColorPicker({
                        key: 'prevCloseLineColor',
                        color: draftSettings.prevCloseLineColor,
                        label: 'Warna Garis Penutupan Sebelumnya',
                      })
                    }
                    className="w-7 h-7 rounded-md border border-[#ded6c5] dark:border-[#302b26] cursor-pointer hover:border-[#ea580c] transition-colors"
                    style={{ backgroundColor: draftSettings.prevCloseLineColor }}
                  />
                </div>

                {/* High/Low Line */}
                <div className="flex items-center justify-between py-1">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftSettings.showHighLowLine}
                      onChange={(e) => handleUpdate('showHighLowLine', e.target.checked)}
                      className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                    />
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">
                      Garis Tertinggi & Terendah Sesi
                    </span>
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveColorPicker({
                        key: 'highLowLineColor',
                        color: draftSettings.highLowLineColor,
                        label: 'Warna Garis High / Low Sesi',
                      })
                    }
                    className="w-7 h-7 rounded-md border border-[#ded6c5] dark:border-[#302b26] cursor-pointer hover:border-[#ea580c] transition-colors"
                    style={{ backgroundColor: draftSettings.highLowLineColor }}
                  />
                </div>

                <div className="h-[1px] bg-[#121110]/10 dark:bg-[#f5f2eb]/10 w-full" />

                {/* Order Line Style */}
                <div className="flex items-center justify-between gap-2 pt-0.5">
                  <div>
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb] block">
                      Gaya Garis Order (Entry / SL / TP)
                    </span>
                    <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] font-sans">
                      Pilih tampilan garis order aktif &amp; pending di chart
                    </span>
                  </div>
                  <div className="flex items-center gap-1 font-mono-num text-[10.5px] shrink-0">
                    {(['solid', 'dashed', 'dotted'] as const).map((style) => {
                      const activeStyle = draftSettings.orderLineStyle || 'solid';
                      return (
                        <button
                          key={style}
                          type="button"
                          onClick={() => handleUpdate('orderLineStyle', style)}
                          className={`h-7 px-2.5 rounded-lg font-bold uppercase border cursor-pointer transition-all ${
                            activeStyle === style
                              ? BTN_ACTIVE_FINTECH
                              : 'fintech-pill-inactive'
                          }`}
                        >
                          {style === 'solid' ? 'Solid' : style === 'dashed' ? 'Dashed' : 'Dotted'}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Countdown & Header Info */}
              <div className="p-3.5 rounded-2xl fintech-card space-y-2.5">
                <div className="border-b border-[#121110]/10 dark:border-[#f5f2eb]/10 pb-1.5">
                  <span className="text-[10.5px] font-bold text-[#716d66] dark:text-[#a69e91] uppercase tracking-wider">
                    Informasi Skala & Waktu
                  </span>
                </div>

                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">
                    Hitung Mundur Penutupan Bar (Timer)
                  </span>
                  <input
                    type="checkbox"
                    checked={draftSettings.showCountdown}
                    onChange={(e) => handleUpdate('showCountdown', e.target.checked)}
                    className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">
                    Tampilkan Bar Harga Header
                  </span>
                  <input
                    type="checkbox"
                    checked={draftSettings.showOHLCHeader}
                    onChange={(e) => handleUpdate('showOHLCHeader', e.target.checked)}
                    className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">
                    Skala Harga Logaritmik (Log Scale)
                  </span>
                  <input
                    type="checkbox"
                    checked={draftSettings.logScale}
                    onChange={(e) => handleUpdate('logScale', e.target.checked)}
                    className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                  />
                </label>
              </div>

              {/* Economic Events on Chart Settings */}
              <div className="p-3.5 rounded-2xl fintech-card space-y-3">
                <div className="border-b border-[#121110]/10 dark:border-[#f5f2eb]/10 pb-1.5 flex items-center justify-between">
                  <span className="text-[10.5px] font-bold text-[#716d66] dark:text-[#a69e91] uppercase tracking-wider">
                    Event Ekonomi di Chart (Economic Events)
                  </span>
                  <span className="text-[9px] font-mono-num font-semibold uppercase fintech-badge rounded-md px-1.5 py-0.5">
                    Kalender
                  </span>
                </div>

                <label className="flex items-center justify-between py-1 cursor-pointer">
                  <div>
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb] block">
                      Tampilkan Penanda Event di Chart
                    </span>
                    <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] font-sans">
                      Ikon bendera &amp; jumlah rilis ekonomi di sumbu waktu bawah
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={draftSettings.showEconomicEvents !== false}
                    onChange={(e) => handleUpdate('showEconomicEvents', e.target.checked)}
                    className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer shrink-0"
                  />
                </label>

                {draftSettings.showEconomicEvents !== false && (
                  <>
                    <div className="h-[1px] bg-[#121110]/10 dark:bg-[#f5f2eb]/10 w-full" />

                    <div className="flex items-center justify-between py-1">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draftSettings.showEconomicEventLines !== false}
                          onChange={(e) => handleUpdate('showEconomicEventLines', e.target.checked)}
                          className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                        />
                        <div>
                          <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb] block">
                            Garis Vertikal Event ke Atas
                          </span>
                          <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] font-sans">
                            Garis tegak lurus dari penanda event hingga atas chart
                          </span>
                        </div>
                      </label>
                      <button
                        type="button"
                        disabled={draftSettings.showEconomicEventLines === false}
                        onClick={() =>
                          setActiveColorPicker({
                            key: 'economicEventLineColor',
                            color: draftSettings.economicEventLineColor || '#ea580c',
                            label: 'Warna Garis Vertikal Event Ekonomi',
                          })
                        }
                        title="Warna Garis Vertikal Event"
                        className="w-7 h-7 rounded-md border border-[#ded6c5] dark:border-[#302b26] cursor-pointer hover:border-[#ea580c] transition-colors disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                        style={{ backgroundColor: draftSettings.economicEventLineColor || '#ea580c' }}
                      />
                    </div>

                    {draftSettings.showEconomicEventLines !== false && (
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">
                          Gaya Garis Vertikal
                        </span>
                        <div className="flex items-center gap-1 font-mono-num text-[10.5px]">
                          {(['dotted', 'dashed', 'solid'] as const).map((style) => {
                            const activeStyle = draftSettings.economicEventLineStyle || 'dotted';
                            return (
                              <button
                                key={style}
                                type="button"
                                onClick={() => handleUpdate('economicEventLineStyle', style)}
                                className={`h-7 px-2.5 rounded-lg font-bold uppercase border cursor-pointer transition-all ${
                                  activeStyle === style
                                    ? BTN_ACTIVE_FINTECH
                                    : 'fintech-pill-inactive'
                                }`}
                              >
                                {style === 'dotted' ? 'Dotted' : style === 'dashed' ? 'Dashed' : 'Solid'}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* TAB 4: KANVAS & GRID */}
          {activeTab === 'kanvas' && (
            <div className="space-y-3 font-sans">
              {/* Institutional Themes Grid */}
              <div className="p-3.5 rounded-2xl fintech-card space-y-3">
                <div className="border-b border-[#121110]/10 dark:border-[#f5f2eb]/10 pb-1.5 flex items-center justify-between">
                  <span className="text-[10.5px] font-bold text-[#716d66] dark:text-[#a69e91] uppercase tracking-wider">
                    Pilihan Tema Chart Institusi
                  </span>
                  <span className="text-[9px] font-mono-num font-semibold uppercase fintech-badge rounded-md px-1.5 py-0.5">
                    Preset Lengkap
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {INSTITUTIONAL_THEMES.map((preset) => {
                    const isSelected = getActiveThemeId() === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleApplyInstitutionalTheme(preset)}
                        className={`p-2.5 rounded-xl border text-left cursor-pointer transition-all relative fintech-subcard ${
                          isSelected
                            ? 'text-[#ea580c] dark:text-[#fb923c]'
                            : 'hover:border-[#ea580c]/45'
                        }`}
                      >
                        {/* Mini Visual Preview: Background + Grid + Bull Candle + Bear Candle + Price Indicator */}
                        <div
                          className="w-full h-8 mb-2 rounded-lg border flex items-center justify-between px-2.5 relative overflow-hidden"
                          style={{
                            backgroundColor: preset.backgroundColor,
                            borderColor: preset.gridColor,
                          }}
                        >
                          {/* Mini Grid Line */}
                          <div
                            className="absolute inset-0 opacity-30 pointer-events-none"
                            style={{
                              backgroundImage: `linear-gradient(to right, ${preset.gridColor} 1px, transparent 1px), linear-gradient(to bottom, ${preset.gridColor} 1px, transparent 1px)`,
                              backgroundSize: '8px 8px',
                            }}
                          />

                          {/* Mini Bull Candle */}
                          <div className="flex flex-col items-center relative z-10">
                            <div className="w-[1.5px] h-1" style={{ backgroundColor: preset.bullishWickColor }} />
                            <div
                              className="w-2.5 h-3.5 rounded-[2px] border"
                              style={{
                                backgroundColor: preset.bullishBodyColor,
                                borderColor: preset.bullishBorderColor,
                              }}
                            />
                            <div className="w-[1.5px] h-1" style={{ backgroundColor: preset.bullishWickColor }} />
                          </div>

                          {/* Mini Bear Candle */}
                          <div className="flex flex-col items-center relative z-10">
                            <div className="w-[1.5px] h-1" style={{ backgroundColor: preset.bearishWickColor }} />
                            <div
                              className="w-2.5 h-3.5 rounded-[2px] border"
                              style={{
                                backgroundColor: preset.bearishBodyColor,
                                borderColor: preset.bearishBorderColor,
                              }}
                            />
                            <div className="w-[1.5px] h-1" style={{ backgroundColor: preset.bearishWickColor }} />
                          </div>

                          {/* Mini Price Indicator */}
                          <div
                            className="w-2 h-1 rounded-full relative z-10"
                            style={{ backgroundColor: preset.lastPriceLineColor }}
                          />

                          {/* Active Check Badge on top right */}
                          {isSelected && (
                            <div className={`absolute top-1 right-1 w-3.5 h-3.5 rounded-full ${BTN_BADGE_FINTECH} flex items-center justify-center z-20`}>
                              <Check className="w-2.5 h-2.5" />
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-1">
                          <span className={`text-[11px] font-bold block truncate ${isSelected ? 'text-[#c2410c] dark:text-[#fdba74]' : 'text-[#121110] dark:text-[#f5f2eb]'}`}>
                            {preset.name}
                          </span>
                        </div>
                        <span className="text-[9.5px] text-[#716d66] dark:text-[#a69e91] block truncate">
                          {preset.badge}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Manual Canvas Background Customization */}
                <div className="flex items-center justify-between p-2.5 rounded-xl fintech-subcard mt-2">
                  <div>
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb] block">
                      Warna Latar Kanvas Mandiri
                    </span>
                    <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] font-sans">
                      Sesuaikan warna dasar kanvas secara spesifik
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setActiveColorPicker({
                        key: 'backgroundColor',
                        color: draftSettings.backgroundColor || '#f6f2e9',
                        label: 'Warna Latar Belakang Kanvas',
                      })
                    }
                    className="h-7 px-2.5 rounded-lg fintech-pill-inactive flex items-center gap-2 cursor-pointer transition-colors"
                  >
                    <div
                      className="w-3.5 h-3.5 rounded-[4px] border border-[#121110]/20 dark:border-[#f5f2eb]/20"
                      style={{ backgroundColor: draftSettings.backgroundColor }}
                    />
                    <span className="text-[11px] font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb]">
                      {draftSettings.backgroundColor}
                    </span>
                  </button>
                </div>
              </div>

              {/* Bull & Bear / Custom Background Artwork Configuration */}
              <div className="p-3.5 rounded-2xl fintech-card space-y-3">
                <div className="border-b border-[#121110]/10 dark:border-[#f5f2eb]/10 pb-1.5 flex items-center justify-between">
                  <span className="text-[10.5px] font-bold text-[#716d66] dark:text-[#a69e91] uppercase tracking-wider">
                    Gambar Latar Belakang Chart
                  </span>
                  <span className="text-[9px] font-mono-num font-semibold uppercase fintech-badge rounded-md px-1.5 py-0.5">
                    {draftSettings.customBgImage ? 'Kustom' : 'Ilustrasi'}
                  </span>
                </div>

                <label className="flex items-center justify-between p-2.5 rounded-xl fintech-subcard cursor-pointer">
                  <div>
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb] block">
                      Tampilkan Gambar Latar Belakang
                    </span>
                    <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] font-sans">
                      Simetris di tengah area candle (skala harga kanan tidak dihitung)
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={draftSettings.showBullBearBg !== false}
                    onChange={(e) => handleUpdate('showBullBearBg', e.target.checked)}
                    className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer shrink-0"
                  />
                </label>

                {draftSettings.showBullBearBg !== false && (
                  <>
                    {/* Hidden File Input for Custom Background Image */}
                    <input
                      ref={bgImageInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadBgImage}
                      className="hidden"
                    />

                    {/* Upload & Preview Box */}
                    <div className="p-2.5 rounded-xl fintech-subcard space-y-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="w-14 h-10 rounded-lg fintech-subcard overflow-hidden shrink-0 flex items-center justify-center">
                          <img
                            src={draftSettings.customBgImage || '/bull_bear_chart_bg.webp'}
                            alt="Preview Latar Belakang"
                            className={`w-full h-full ${
                              draftSettings.customBgImage && draftSettings.customBgFit === 'contain'
                                ? 'object-contain'
                                : 'object-cover'
                            }`}
                          />
                        </div>
                        <div className="min-w-0 flex-1">
                          <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb] block truncate">
                            {draftSettings.customBgImage
                              ? draftSettings.customBgImageName || 'Gambar Kustom Terpasang'
                              : 'Banteng & Beruang (Bawaan)'}
                          </span>
                          <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] font-sans block truncate">
                            {draftSettings.customBgImage
                              ? 'Aktif di latar belakang kanvas chart'
                              : 'Unggah gambar/foto Anda sendiri (PNG, JPG, WebP)'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isUploadingBg}
                          onClick={() => bgImageInputRef.current?.click()}
                          className={`flex-1 h-8 px-3 rounded-lg ${BTN_PRIMARY_FINTECH} text-xs font-bold font-sans cursor-pointer transition-colors flex items-center justify-center gap-1.5 disabled:opacity-60`}
                        >
                          <Upload className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {isUploadingBg
                              ? 'Memproses...'
                              : draftSettings.customBgImage
                              ? 'Ganti Gambar'
                              : 'Upload Gambar'}
                          </span>
                        </button>

                        {draftSettings.customBgImage && (
                          <button
                            type="button"
                            onClick={() => {
                              setBgUploadError(null);
                              handleBatchUpdate({
                                customBgImage: '',
                                customBgImageName: '',
                                customBgFit: 'cover',
                                bullBearOpacity: 4,
                              });
                            }}
                            title="Hapus gambar kustom & kembali ke gambar bawaan"
                            className="h-8 px-2.5 rounded-lg fintech-pill-inactive text-[#716d66] dark:text-[#a69e91] hover:text-[#dc2626] dark:hover:text-[#f87171] text-xs font-bold font-sans cursor-pointer transition-colors flex items-center justify-center gap-1 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Bawaan</span>
                          </button>
                        )}
                      </div>

                      {bgUploadError && (
                        <p className="text-[10.5px] font-sans font-semibold text-[#dc2626]">
                          {bgUploadError}
                        </p>
                      )}

                      {draftSettings.customBgImage && (
                        <div className="flex items-center justify-between pt-2 border-t border-[#121110]/10 dark:border-[#f5f2eb]/10">
                          <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">
                            Mode Ukuran Gambar
                          </span>
                          <div className="flex items-center gap-1 font-mono-num text-[10.5px]">
                            {(['cover', 'contain'] as const).map((fit) => {
                              const activeFit = draftSettings.customBgFit || 'cover';
                              return (
                                <button
                                  key={fit}
                                  type="button"
                                  onClick={() => handleUpdate('customBgFit', fit)}
                                  className={`h-7 px-2.5 rounded-lg font-bold uppercase border cursor-pointer transition-all ${
                                    activeFit === fit
                                      ? BTN_ACTIVE_FINTECH
                                      : 'fintech-pill-inactive'
                                  }`}
                                >
                                  {fit === 'cover' ? 'Penuh' : 'Utuh'}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="p-2.5 rounded-xl fintech-subcard space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">Opasitas Gambar</span>
                        <span className="text-xs font-mono-num font-bold text-[#ea580c]">
                          {draftSettings.bullBearOpacity ?? 4}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1}
                        max={100}
                        step={1}
                        value={draftSettings.bullBearOpacity ?? 4}
                        onChange={(e) => handleUpdate('bullBearOpacity', parseInt(e.target.value, 10))}
                        className="w-full accent-[#ea580c] cursor-pointer"
                      />
                      <div className="flex justify-between text-[9px] text-[#716d66] dark:text-[#a69e91] font-mono-num">
                        <span>Sangat Pudar (1%)</span>
                        <span>Halus (15%)</span>
                        <span>Sedang (40%)</span>
                        <span>Penuh (100%)</span>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Grid Lines Configuration */}
              <div className="p-3.5 rounded-2xl fintech-card space-y-3">
                <div className="border-b border-[#121110]/10 dark:border-[#f5f2eb]/10 pb-1.5">
                  <span className="text-[10.5px] font-bold text-[#716d66] dark:text-[#a69e91] uppercase tracking-wider">
                    Garis Kisi (Grid Lines)
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between p-2.5 rounded-xl fintech-subcard cursor-pointer">
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">Grid Horisontal</span>
                    <input
                      type="checkbox"
                      checked={draftSettings.showGridHorz}
                      onChange={(e) => handleUpdate('showGridHorz', e.target.checked)}
                      className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                    />
                  </label>

                  <label className="flex items-center justify-between p-2.5 rounded-xl fintech-subcard cursor-pointer">
                    <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">Grid Vertikal</span>
                    <input
                      type="checkbox"
                      checked={draftSettings.showGridVert}
                      onChange={(e) => handleUpdate('showGridVert', e.target.checked)}
                      className="w-4 h-4 rounded accent-[#ea580c] border-[#ded6c5] dark:border-[#302b26] cursor-pointer"
                    />
                  </label>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs font-semibold text-[#121110] dark:text-[#f5f2eb]">Gaya Garis Kisi</span>
                  <div className="flex items-center gap-1 font-mono-num text-[10.5px]">
                    {(['dashed', 'solid', 'dotted'] as const).map((style) => (
                      <button
                        key={style}
                        type="button"
                        onClick={() => handleUpdate('gridStyle', style)}
                        className={`h-7 px-2.5 rounded-lg font-bold uppercase border cursor-pointer transition-all ${
                          draftSettings.gridStyle === style
                            ? BTN_ACTIVE_FINTECH
                            : 'fintech-pill-inactive'
                        }`}
                      >
                        {style === 'dashed' ? 'Dashed' : style === 'solid' ? 'Solid' : 'Dotted'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Floating Split-Capsule Footer Actions */}
        <footer
          className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-2.5 sm:px-4 pt-2 fintech-floating-footer select-none"
          style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
        >
          <div className="pointer-events-none w-full flex items-center justify-between gap-1.5 sm:gap-2">
            {/* Left Floating Reset Standar */}
            <button
              type="button"
              id="btn_settings_reset_default"
              onClick={handleResetToDefault}
              className="pointer-events-auto relative h-[48px] sm:h-[50px] px-3.5 sm:px-4 rounded-full fintech-capsule text-[#716d66] dark:text-[#a69e91] hover:text-[#dc2626] dark:hover:text-[#f87171] text-[11px] sm:text-xs font-bold font-sans cursor-pointer transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap active:scale-95 shrink-0"
              title="Kembalikan semua pengaturan chart ke standar bawaan pabrik"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#ea580c] shrink-0" />
              <span>Reset Standar</span>
            </button>

            {/* Right Floating Capsule: Batal & Simpan & Terapkan */}
            <div className="pointer-events-auto relative h-[48px] sm:h-[50px] p-1 sm:p-[5px] rounded-full fintech-capsule flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="h-[38px] px-2.5 sm:px-4 rounded-full fintech-pill-inactive text-[#121110] dark:text-[#f5f2eb] text-[11px] sm:text-xs font-bold font-sans cursor-pointer transition-colors flex items-center justify-center whitespace-nowrap active:scale-95"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleApplyAndClose}
                className={`h-[38px] px-3 sm:px-5 rounded-full ${BTN_PRIMARY_FINTECH} text-[11px] sm:text-xs font-bold font-sans cursor-pointer transition-colors flex items-center justify-center whitespace-nowrap active:scale-95`}
              >
                Simpan &amp; Terapkan
              </button>
            </div>
          </div>
        </footer>
      </motion.div>

      {/* Embedded Color Picker Modal */}
      {activeColorPicker && (
        <div
          className="fixed inset-0 z-[110] bg-[#121110]/60 flex items-center justify-center p-4 font-['Plus_Jakarta_Sans',sans-serif]"
          onClick={() => setActiveColorPicker(null)}
        >
          <div
            className="rounded-2xl fintech-popover p-4 w-full max-w-xs space-y-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[#ded6c5] dark:border-[#302b26] pb-2">
              <span className="text-xs font-bold text-[#121110] dark:text-[#f5f2eb] uppercase">
                {activeColorPicker.label}
              </span>
              <button
                type="button"
                onClick={() => setActiveColorPicker(null)}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] cursor-pointer transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Grid Swatches */}
            <div className="grid grid-cols-4 gap-2">
              {COLOR_PALETTE.map((hex) => {
                const isSelected = activeColorPicker.color.toLowerCase() === hex.toLowerCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => {
                      handleUpdate(activeColorPicker.key, hex as any);
                      setActiveColorPicker(null);
                    }}
                    className="w-full h-8 rounded-md border border-[#ded6c5] dark:border-[#302b26] flex items-center justify-center cursor-pointer transition-transform hover:scale-105"
                    style={{ backgroundColor: hex }}
                  >
                    {isSelected && (
                      <Check
                        className={`w-3.5 h-3.5 ${
                          ['#faf7ef', '#f6f2e9', '#ede7db', '#ded6c5', '#10b981'].includes(hex.toLowerCase())
                            ? 'text-[#121110]'
                            : 'text-[#faf7ef]'
                        }`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Custom HEX Code Field */}
            <div className="flex items-center gap-1.5 pt-2 border-t border-[#ded6c5] dark:border-[#302b26]">
              <span className="text-[11px] font-mono-num font-bold text-[#716d66] dark:text-[#a69e91]">HEX:</span>
              <input
                type="text"
                value={activeColorPicker.color}
                onChange={(e) => {
                  const val = e.target.value;
                  setActiveColorPicker((prev) => (prev ? { ...prev, color: val } : null));
                  handleUpdate(activeColorPicker.key, val as any);
                }}
                className="flex-1 h-8 px-2.5 rounded-lg fintech-input text-xs font-mono-num font-bold text-[#121110] dark:text-[#f5f2eb] focus:outline-none focus:border-[#ea580c]"
              />
              <button
                type="button"
                onClick={() => setActiveColorPicker(null)}
                className={`h-8 px-3 rounded-lg ${BTN_PRIMARY_FINTECH} text-xs font-bold cursor-pointer transition-colors`}
              >
                Pilih
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
