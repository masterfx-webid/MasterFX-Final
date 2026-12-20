import React, { useEffect } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  TrendingUp,
  Newspaper,
  Calendar,
  Tv,
} from 'lucide-react';
import { MasterFxBrandLogo } from './MasterFxBrandLogo';
import { updateDocumentSEO } from '../utils/seo';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

interface NotFoundPageProps {
  onNavigate: (tab: 'chart' | 'news' | 'calendar' | 'tv') => void;
}

export const NotFoundPage: React.FC<NotFoundPageProps> = ({ onNavigate }) => {
  useEffect(() => {
    updateDocumentSEO({
      title: '404 – Halaman Tidak Ditemukan | MasterFX',
      description:
        'Halaman yang Anda tuju tidak ditemukan atau telah dipindahkan. Kembali ke beranda atau telusuri fitur analisis finansial MasterFX.',
      keywords: ['404', 'halaman tidak ditemukan', 'masterfx'],
    });

    // Explicitly set noindex for 404 errors while mounted
    const robotsTag = document.querySelector('meta[name="robots"]');
    if (robotsTag) {
      robotsTag.setAttribute('content', 'noindex, follow');
    }

    return () => {
      const tag = document.querySelector('meta[name="robots"]');
      if (tag) {
        tag.setAttribute('content', 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
      }
    };
  }, []);

  return (
    <div
      id="masterfx_404_view"
      className="w-full h-full flex flex-col bg-[#f6f2e9] dark:bg-[#0f0e0d] text-[#121110] dark:text-[#f5f2eb] overflow-y-auto font-['Plus_Jakarta_Sans',sans-serif] relative p-4 sm:p-8 pb-24 sm:pb-24"
    >
      {/* Subtle Institutional Micro-Grid */}
      <div className="absolute inset-0 pointer-events-none opacity-25 dark:opacity-10 editorial-ledger-lines z-0" />

      <div className="relative z-10 max-w-xl mx-auto my-auto text-center py-10">
        {/* Brand Header */}
        <div className="flex justify-center mb-6">
          <MasterFxBrandLogo variant="horizontal" size="md" rounded="md" />
        </div>

        {/* 404 Badge */}
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full fintech-badge text-[#121110] dark:text-[#f5f2eb] text-xs font-mono-num font-bold uppercase tracking-widest mb-4">
          <AlertTriangle className="w-3.5 h-3.5 text-[#f97316]" />
          <span>STATUS CODE: 404 // NOT FOUND</span>
        </div>

        {/* Main Heading */}
        <h1 className="font-sans font-black text-3xl sm:text-4xl text-[#121110] dark:text-[#f5f2eb] tracking-tight mb-3">
          Halaman Tidak Ditemukan
        </h1>

        <p className="text-sm sm:text-base text-[#544d42] dark:text-[#a69e91] leading-relaxed mb-8 max-w-md mx-auto">
          Tautan yang Anda tuju mungkin salah ketik, telah diperbarui, atau sudah dipindahkan ke rute analitik yang baru.
        </p>

        {/* Suggested Helpful Quick Links */}
        <div className="rounded-2xl fintech-card p-4 mb-6 text-left">
          <div className="text-[10px] font-mono-num font-bold text-[#ea580c] dark:text-[#fb923c] uppercase tracking-wider mb-3">
            NAVIGASI REKOMENDASI // AKSES TERMINAL
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono-num font-bold">
            <button
              type="button"
              onClick={() => onNavigate('chart')}
              className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#f4efe4] dark:bg-[#201d1a] hover:bg-[#ea580c] dark:hover:bg-[#ea580c] hover:text-[#faf7ef] border border-[#ded6c5] dark:border-[#302b26] transition-all cursor-pointer text-left group"
            >
              <TrendingUp className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] group-hover:text-[#faf7ef] shrink-0" />
              <div className="min-w-0">
                <span className="block truncate">Chart Interaktif SMC</span>
                <span className="text-[9px] font-normal opacity-70 block">/chart</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('news')}
              className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#f4efe4] dark:bg-[#201d1a] hover:bg-[#ea580c] dark:hover:bg-[#ea580c] hover:text-[#faf7ef] border border-[#ded6c5] dark:border-[#302b26] transition-all cursor-pointer text-left group"
            >
              <Newspaper className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] group-hover:text-[#faf7ef] shrink-0" />
              <div className="min-w-0">
                <span className="block truncate">Warta Pasar Global</span>
                <span className="text-[9px] font-normal opacity-70 block">/news</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('calendar')}
              className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#f4efe4] dark:bg-[#201d1a] hover:bg-[#ea580c] dark:hover:bg-[#ea580c] hover:text-[#faf7ef] border border-[#ded6c5] dark:border-[#302b26] transition-all cursor-pointer text-left group"
            >
              <Calendar className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] group-hover:text-[#faf7ef] shrink-0" />
              <div className="min-w-0">
                <span className="block truncate">Kalender Makroekonomi</span>
                <span className="text-[9px] font-normal opacity-70 block">/calendar</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('tv')}
              className="flex items-center gap-2.5 p-2.5 rounded-xl bg-[#f4efe4] dark:bg-[#201d1a] hover:bg-[#ea580c] dark:hover:bg-[#ea580c] hover:text-[#faf7ef] border border-[#ded6c5] dark:border-[#302b26] transition-all cursor-pointer text-left group"
            >
              <Tv className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] group-hover:text-[#faf7ef] shrink-0" />
              <div className="min-w-0">
                <span className="block truncate">Live TV Finansial</span>
                <span className="text-[9px] font-normal opacity-70 block">/live-tv</span>
              </div>
            </button>
          </div>
        </div>

        {/* Back to Home CTA Button */}
        <button
          type="button"
          onClick={() => onNavigate('chart')}
          className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl ${BTN_PRIMARY_FINTECH} font-mono-num font-bold text-xs uppercase transition-all active:scale-95 cursor-pointer`}
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Kembali ke Halaman Utama</span>
        </button>
      </div>
    </div>
  );
};
