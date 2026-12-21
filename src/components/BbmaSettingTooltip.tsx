import React from 'react';
import { HelpCircle, X } from 'lucide-react';
import {
  AutoSignalBbmaConfig,
  AutoSignalBotExecutionRules,
  AutoSignalSlTpConfig,
} from '../types';

export type BbmaHelpId =
  | 'pair_risk'
  | 'sl_tp'
  | 'breakeven'
  | 'be_trigger'
  | 'be_lock'
  | 'lot_autotrade'
  | 'lot_size'
  | 'auto_sl'
  | 'auto_close_end'
  | 'auto_close_opp'
  | 'guard_overview'
  | 'filter_news'
  | 'filter_hmr'
  | 'filter_spread'
  | 'filter_sideways'
  | 'tf_overview'
  | 'tf_analisa'
  | 'tf_entry'
  | 'bbma_overview'
  | 'bb_period'
  | 'bb_deviation'
  | 'ma_fast'
  | 'ma_slow'
  | 'ema_trend'
  | 'setup_extreme'
  | 'setup_mhv'
  | 'setup_csak'
  | 'setup_momentum'
  | 'setup_reentry'
  | 'setup_zero_loss';

export interface BbmaTooltipContext {
  symbolCode: string;
  strategyTitle: string;
  slTp: AutoSignalSlTpConfig;
  botRules: AutoSignalBotExecutionRules;
  bbma: AutoSignalBbmaConfig;
  strategyTfCount: number;
  signalTfCount: number;
  liveSpreadPips: number | null;
  activeMaxSpreadPips: number;
  isLiveSpreadWide: boolean;
  activeGuardsCount: number;
}

interface BbmaTooltipTriggerProps {
  id: BbmaHelpId;
  label: string;
  activeHelpId: BbmaHelpId | null;
  onToggle: (id: BbmaHelpId) => void;
  className?: string;
}

export const BbmaTooltipTrigger: React.FC<BbmaTooltipTriggerProps> = ({
  id,
  label,
  activeHelpId,
  onToggle,
  className = '',
}) => {
  const isOpen = activeHelpId === id;
  return (
    <button
      type="button"
      aria-label={`Penjelasan ${label}`}
      aria-expanded={isOpen}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onToggle(id);
      }}
      className={`inline-flex items-center justify-center w-[18px] h-[18px] rounded-full border transition-all cursor-pointer shrink-0 align-middle active:scale-90 ${
        isOpen
          ? 'bg-[#ea580c] border-[#ea580c] text-[#faf7ef] shadow-xs'
          : 'bg-[#f4eee2] dark:bg-[#231f1b] border-[#d8cfbe] dark:border-[#39332c] text-[#716d66] dark:text-[#a69e91] hover:border-[#ea580c] hover:text-[#ea580c]'
      } ${className}`}
    >
      <HelpCircle className="w-3 h-3" strokeWidth={2.25} />
    </button>
  );
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function getBbmaHelpMeta(
  id: BbmaHelpId,
  ctx: BbmaTooltipContext
): { title: string; summary: string; metric: string; badge?: string } {
  const { slTp, botRules, bbma } = ctx;
  const activeTps = [
    slTp.tp1Enabled ? 'TP1' : null,
    slTp.tp2Enabled ? 'TP2' : null,
    slTp.tp3Enabled ? 'TP3' : null,
  ].filter(Boolean) as string[];
  const beMode = slTp.beTriggerMode || 'auto';
  const bePct = slTp.beTriggerPct ?? 20;
  const bePips = slTp.beTriggerPips && slTp.beTriggerPips > 0 ? slTp.beTriggerPips : 25;
  const beOffset = slTp.beOffsetPips ?? 0;
  const activeSetupsCount = [
    bbma.bbmaShowExtreme,
    bbma.bbmaShowMhv,
    bbma.bbmaShowCsak,
    bbma.bbmaShowMomentum,
    bbma.bbmaShowReentry,
  ].filter(Boolean).length;

  switch (id) {
    case 'pair_risk':
      return {
        title: 'Pair & Target Risiko',
        badge: ctx.symbolCode,
        summary: `Menentukan instrumen trading (${ctx.symbolCode}), batas rugi (SL), target profit bertahap (TP1–TP3), serta pengaman Break Even untuk strategi ${ctx.strategyTitle}.`,
        metric: `SL ${slTp.slEnabled ? (slTp.slPips ? `${slTp.slPips}p` : 'Auto') : 'OFF'} · Target aktif: ${activeTps.length > 0 ? activeTps.join(', ') : 'Tidak ada'}`,
      };
    case 'sl_tp':
      return {
        title: 'SL & TP (Pips)',
        badge: activeTps.length > 0 ? `${activeTps.length} Target` : 'Manual',
        summary:
          'SL membatasi kerugian maksimal per transaksi, sedangkan TP1–TP3 mengamankan profit bertahap (rasio 1:1 sampai 1:3). Kosongkan kolom angka agar sistem menghitung jarak otomatis dari volatilitas.',
        metric: `SL: ${slTp.slEnabled ? (slTp.slPips ? `${slTp.slPips}p` : 'Auto') : 'OFF'} · TP1: ${slTp.tp1Enabled ? (slTp.tp1Pips ? `${slTp.tp1Pips}p` : 'Auto') : 'OFF'} · TP2: ${slTp.tp2Enabled ? (slTp.tp2Pips ? `${slTp.tp2Pips}p` : 'Auto') : 'OFF'} · TP3: ${slTp.tp3Enabled ? (slTp.tp3Pips ? `${slTp.tp3Pips}p` : 'Auto') : 'OFF'}`,
      };
    case 'breakeven':
      return {
        title: 'Break Even (BE)',
        badge: slTp.beEnabled !== false ? 'Aktif' : 'Nonaktif',
        summary:
          slTp.beEnabled !== false
            ? 'Setelah posisi mencapai profit pemicu, SL otomatis digeser ke titik entry atau sedikit di zona profit sehingga transaksi tidak berbalik merugi.'
            : 'Break Even dimatikan. SL tetap di level awal sampai posisi ditutup oleh TP, SL, atau penutupan manual.',
        metric:
          slTp.beEnabled !== false
            ? beMode === 'auto'
              ? `Mode Auto · Kunci ${beOffset > 0 ? `+${beOffset}p` : 'Entry (0p)'}`
              : beMode === 'tp_pct'
                ? `Pemicu ${bePct}% target · Kunci ${beOffset > 0 ? `+${beOffset}p` : 'Entry (0p)'}`
                : `Pemicu +${bePips}p · Kunci ${beOffset > 0 ? `+${beOffset}p` : 'Entry (0p)'}`
            : 'Aktifkan untuk mengamankan modal otomatis',
      };
    case 'be_trigger':
      return {
        title: 'Pemicu Break Even',
        badge: beMode === 'auto' ? 'Auto' : beMode === 'tp_pct' ? `${bePct}%` : `+${bePips}p`,
        summary:
          beMode === 'auto'
            ? 'Robot menentukan titik aktivasi BE otomatis (50% jarak TP jika hanya 1 TP aktif, atau saat TP1 tersentuh jika ada beberapa TP).'
            : beMode === 'tp_pct'
              ? `BE aktif saat profit berjalan mencapai ${bePct}% dari jarak entry ke TP pertama.`
              : `BE aktif begitu harga bergerak menguntungkan sejauh +${bePips} pips dari entry.`,
        metric:
          beMode === 'auto'
            ? activeTps.length === 1
              ? `Otomatis aktif di 50% ${activeTps[0]}`
              : activeTps.length >= 2
                ? `Otomatis aktif saat ${activeTps[0]} tercapai`
                : 'Otomatis aktif di rasio 1:1'
            : beMode === 'tp_pct'
              ? `Aktif di ${bePct}% perjalanan menuju TP1`
              : `Aktif saat floating +${bePips} pips`,
      };
    case 'be_lock':
      return {
        title: 'Kunci Profit Break Even',
        badge: beOffset > 0 ? `+${beOffset}p` : 'Entry',
        summary:
          beOffset > 0
            ? `SL ditempatkan +${beOffset} pips di atas/bawah harga entry agar biaya spread dan komisi tertutup dengan aman.`
            : 'SL digeser tepat ke harga entry (impas sebelum biaya spread/komisi broker).',
        metric: beOffset > 0 ? `SL terkunci di Entry +${beOffset} pips` : 'SL terkunci tepat di Entry (0 pips)',
      };
    case 'lot_autotrade':
      return {
        title: 'Lot & Aturan Auto-Trade',
        badge: `${botRules.lotSize.toFixed(2)} Lot`,
        summary:
          'Mengatur volume transaksi setiap kali robot membuka posisi dan perilaku otomatis saat posisi mencapai target atau berbalik sinyal.',
        metric: `Lot ${botRules.lotSize.toFixed(2)} · Auto-SL ${botRules.slEnabled ? 'ON' : 'OFF'} · Close Selesai ${botRules.autoCloseOnSignalEnd ? 'ON' : 'OFF'}`,
      };
    case 'lot_size':
      return {
        title: 'Ukuran Lot',
        badge: `${botRules.lotSize.toFixed(2)} Lot`,
        summary:
          'Volume kontrak untuk setiap order baru yang dieksekusi robot di MetaTrader. Semakin besar lot, semakin besar potensi profit sekaligus risiko per pip.',
        metric: `Volume eksekusi: ${botRules.lotSize.toFixed(2)} lot per sinyal`,
      };
    case 'auto_sl':
      return {
        title: 'Auto Stop Loss (SL)',
        badge: botRules.slEnabled ? 'Aktif' : 'Nonaktif',
        summary:
          botRules.slEnabled
            ? 'Setiap order yang dibuka robot langsung dilengkapi Stop Loss di server broker untuk melindungi akun saat koneksi terputus atau lonjakan harga.'
            : 'Order dibuka tanpa SL awal di broker. Risiko hanya dikendalikan oleh penutupan manual atau sinyal berlawanan.',
        metric: botRules.slEnabled ? 'SL otomatis terpasang pada setiap order' : 'Peringatan: Order dibuka tanpa SL awal',
      };
    case 'auto_close_end':
      return {
        title: 'Auto Close saat Selesai',
        badge: botRules.autoCloseOnSignalEnd ? 'Aktif' : 'Nonaktif',
        summary:
          botRules.autoCloseOnSignalEnd
            ? 'Saat sinyal telah menyentuh target akhir atau dinyatakan selesai, sisa posisi yang masih terbuka otomatis ditutup agar profit tidak tergerus balik.'
            : 'Sisa posisi tetap dibiarkan berjalan sampai menyentuh SL/TP atau ditutup manual.',
        metric: botRules.autoCloseOnSignalEnd ? 'Tutup otomatis saat siklus sinyal selesai' : 'Biarkan posisi selesai di SL/TP',
      };
    case 'auto_close_opp':
      return {
        title: 'Close Posisi Berlawanan',
        badge: botRules.autoCloseOnOppositeSignal ? 'Aktif' : 'Nonaktif',
        summary:
          botRules.autoCloseOnOppositeSignal
            ? 'Jika muncul sinyal baru berlawanan arah (misal posisi Buy sedang aktif lalu muncul Sell valid), posisi lama langsung ditutup sebelum mengikuti arah baru.'
            : 'Posisi lama tidak otomatis ditutup meski muncul sinyal berlawanan arah.',
        metric: botRules.autoCloseOnOppositeSignal ? 'Sinyal balik → tutup posisi lama otomatis' : 'Posisi lama tetap dipertahankan',
      };
    case 'guard_overview':
      return {
        title: 'Filter Proteksi',
        badge: `${ctx.activeGuardsCount}/4 Aktif`,
        summary:
          'Empat lapisan pengaman institusi yang menahan sinyal dan entry robot saat rilis berita besar, kenaikan margin broker (HMR), spread lebar, atau pasar sideways.',
        metric:
          ctx.activeGuardsCount > 0
            ? `${ctx.activeGuardsCount} dari 4 filter proteksi aktif`
            : 'Semua filter mati — entry tanpa penyaringan kondisi pasar',
      };
    case 'filter_news':
      return {
        title: 'Filter News Ekonomi',
        badge: botRules.newsFilterEnabled ? (botRules.newsImpactScope === 'high' ? 'High' : 'Med+High') : 'OFF',
        summary:
          botRules.newsFilterEnabled
            ? `Menahan sinyal baru dan auto-close posisi bot pada rentang -${botRules.newsBeforeMinutes} menit hingga +${botRules.newsAfterMinutes} menit sekitar berita ekonomi penting.`
            : 'Filter berita dimatikan. Robot tetap entry meskipun ada rilis data berdampak besar.',
        metric: botRules.newsFilterEnabled
          ? `${botRules.newsImpactScope === 'high' ? 'High Only' : 'Med & High'} · -${botRules.newsBeforeMinutes}m / +${botRules.newsAfterMinutes}m`
          : 'Jadwal berita tidak diblokir',
      };
    case 'filter_hmr':
      return {
        title: 'Filter HMR Broker',
        badge: botRules.hmrFilterEnabled
          ? botRules.hmrGuardMode === 'active_only'
            ? 'Aktif'
            : 'Aktif & -15m'
          : 'OFF',
        summary:
          botRules.hmrFilterEnabled
            ? 'Menghindari pembukaan posisi ketika broker memberlakukan High Margin Requirement sehingga margin akun tetap longgar.'
            : 'Robot tidak memeriksa jadwal kenaikan syarat margin broker.',
        metric: botRules.hmrFilterEnabled
          ? botRules.hmrGuardMode === 'active_only'
            ? 'Blokir selama periode HMR aktif'
            : 'Blokir mulai 15 menit sebelum HMR hingga selesai'
          : 'Status HMR diabaikan',
      };
    case 'filter_spread':
      return {
        title: 'Filter Spread',
        badge: ctx.isLiveSpreadWide ? 'Spread Lebar' : botRules.spreadFilterEnabled ? 'Aman' : 'OFF',
        summary:
          botRules.spreadFilterEnabled
            ? `Menahan entry robot apabila selisih harga Bid/Ask broker melewati batas ${ctx.activeMaxSpreadPips.toFixed(1)} pips.`
            : 'Robot tetap entry meski spread sedang melebar tajam.',
        metric:
          ctx.liveSpreadPips !== null
            ? `Spread live ${ctx.liveSpreadPips.toFixed(1)}p vs batas ${ctx.activeMaxSpreadPips.toFixed(1)}p`
            : `Batas maksimal ${ctx.activeMaxSpreadPips.toFixed(1)}p`,
      };
    case 'filter_sideways':
      return {
        title: 'Filter Sideways',
        badge: botRules.sidewaysFilterEnabled
          ? botRules.sidewaysSensitivity === 'strict'
            ? 'Ketat'
            : botRules.sidewaysSensitivity === 'relaxed'
              ? 'Longgar'
              : 'Seimbang'
          : 'OFF',
        summary:
          botRules.sidewaysFilterEnabled
            ? 'Mendeteksi pasar datar/choppy tanpa arah tren (berdasarkan ADX, Choppiness, dan Efficiency Ratio) agar sinyal palsu tersaring.'
            : 'Robot tetap mengambil sinyal meski kondisi pasar sedang konsolidasi datar.',
        metric: botRules.sidewaysFilterEnabled
          ? `Sensitivitas ${botRules.sidewaysSensitivity === 'strict' ? 'Ketat' : botRules.sidewaysSensitivity === 'relaxed' ? 'Longgar' : 'Seimbang'}`
          : 'Filter kondisi pasar datar nonaktif',
      };
    case 'tf_overview':
      return {
        title: 'Timeframe Analisa & Entry',
        summary:
          'Memisahkan timeframe pembacaan arah tren besar (TF Analisa) dengan timeframe eksekusi sinyal presisi (TF Entry) agar entry tetap searah arus utama.',
        metric: `TF Analisa: ${ctx.strategyTfCount > 0 ? `${ctx.strategyTfCount} TF` : 'Semua TF'} · TF Entry: ${ctx.signalTfCount > 0 ? `${ctx.signalTfCount} TF` : 'Semua TF'}`,
      };
    case 'tf_analisa':
      return {
        title: 'TF Analisa (Arah Tren)',
        badge: ctx.strategyTfCount > 0 ? `${ctx.strategyTfCount} TF` : 'Semua',
        summary:
          'Timeframe acuan untuk menentukan arah tren utama dan area setup valid sebelum mengizinkan sinyal pada timeframe yang lebih kecil.',
        metric:
          ctx.strategyTfCount > 0
            ? `${ctx.strategyTfCount} timeframe acuan dipilih`
            : 'Semua timeframe analisa aktif',
      };
    case 'tf_entry':
      return {
        title: `TF Entry (${ctx.symbolCode})`,
        badge: ctx.signalTfCount > 0 ? `${ctx.signalTfCount} TF` : 'Semua',
        summary:
          'Timeframe tempat robot memindai setup BBMA (Extreme, MHV, CSAK, Momentum, Reentry) dan memicu eksekusi order secara langsung.',
        metric:
          ctx.signalTfCount > 0
            ? `${ctx.signalTfCount} timeframe entry dipindai aktif`
            : 'Semua timeframe entry dipindai',
      };
    case 'bbma_overview':
      return {
        title: 'Parameter BBMA Oma Ally',
        badge: `${activeSetupsCount}/5 Setup`,
        summary:
          'Menggabungkan Bollinger Bands sebagai batas volatilitas/momentum, LWMA 5/10 sebagai zona entry, dan EMA 50 sebagai kompas arah tren besar.',
        metric: `BB(${bbma.bbmaBbPeriod}, ${bbma.bbmaBbDeviation}) · MA ${bbma.bbmaMaFastPeriod}/${bbma.bbmaMaSlowPeriod} · EMA ${bbma.bbmaEmaTrendPeriod}`,
      };
    case 'bb_period':
      return {
        title: 'BB Period',
        badge: `${bbma.bbmaBbPeriod}`,
        summary:
          'Jumlah candle yang dipakai untuk menghitung garis tengah (Mid BB) serta pita atas/bawah Bollinger Bands. Angka kecil lebih responsif; angka besar lebih halus dan stabil.',
        metric: `Mid BB dihitung dari ${bbma.bbmaBbPeriod} candle terakhir`,
      };
    case 'bb_deviation':
      return {
        title: 'BB Deviation',
        badge: `${bbma.bbmaBbDeviation}`,
        summary:
          'Pengali lebar pita atas (Top BB) dan pita bawah (Low BB). Deviasi besar memperlebar batas sehingga hanya lonjakan kuat yang menembus BB.',
        metric: `Lebar pita ±${bbma.bbmaBbDeviation} standar deviasi`,
      };
    case 'ma_fast':
      return {
        title: `LWMA Cepat (${bbma.bbmaMaFastPeriod})`,
        badge: `MA ${bbma.bbmaMaFastPeriod}`,
        summary:
          'Moving Average cepat (High/Low) untuk mendeteksi Extreme saat garis keluar menembus Top/Low BB serta menjadi batas awal area entry.',
        metric: `Periode cepat ${bbma.bbmaMaFastPeriod} vs lambat ${bbma.bbmaMaSlowPeriod}`,
      };
    case 'ma_slow':
      return {
        title: `LWMA Lambat (${bbma.bbmaMaSlowPeriod})`,
        badge: `MA ${bbma.bbmaMaSlowPeriod}`,
        summary:
          'Moving Average lambat (High/Low) yang bersama LWMA cepat membentuk pita zona Reentry ketika harga melakukan koreksi wajar mengikuti tren.',
        metric: `Rentang zona Reentry: MA ${bbma.bbmaMaFastPeriod} – MA ${bbma.bbmaMaSlowPeriod}`,
      };
    case 'ema_trend':
      return {
        title: `EMA Trend (${bbma.bbmaEmaTrendPeriod})`,
        badge: `EMA ${bbma.bbmaEmaTrendPeriod}`,
        summary:
          'Garis penentu arah tren besar (filter Zero Loss). Harga di atas EMA menandakan dominasi bullish (prioritas Buy); di bawah EMA menandakan bearish (prioritas Sell).',
        metric: `Filter arah tren utama: EMA ${bbma.bbmaEmaTrendPeriod} (${bbma.bbmaZeroLossOnly ? 'Aktif' : 'Opsional'})`,
      };
    case 'setup_extreme':
      return {
        title: 'Extreme (EXT)',
        badge: bbma.bbmaShowExtreme ? 'Aktif' : 'OFF',
        summary: `Terjadi ketika garis MA ${bbma.bbmaMaFastPeriod} keluar menembus pita Top/Low BB(${bbma.bbmaBbPeriod}). Ini adalah sinyal dini bahwa dorongan tren mulai jenuh dan rawan berbalik.`,
        metric: bbma.bbmaShowExtreme ? 'Memindai sinyal Extreme Buy & Sell' : 'Setup Extreme tidak dipindai',
      };
    case 'setup_mhv':
      return {
        title: 'MHV (Market Hilang Volume)',
        badge: bbma.bbmaShowMhv ? 'Aktif' : 'OFF',
        summary:
          'Setelah Extreme, harga gagal menutup di luar pita BB (kehilangan tenaga). MHV menandakan momentum tren habis dan mempersiapkan pembalikan arah.',
        metric: bbma.bbmaShowMhv ? 'Memindai setup MHV pembalikan arah' : 'Setup MHV tidak dipindai',
      };
    case 'setup_csak':
      return {
        title: 'CSK & CSAK',
        badge: bbma.bbmaShowCsak ? 'Aktif' : 'OFF',
        summary: `Candle Arah Kukuh: candle yang berhasil menutup menembus MA ${bbma.bbmaMaFastPeriod}/${bbma.bbmaMaSlowPeriod} (dan Mid BB untuk CSAK), mengonfirmasi perubahan arah harga.`,
        metric: bbma.bbmaShowCsak ? 'Memindai konfirmasi arah CSK & CSAK' : 'Setup CSK/CSAK tidak dipindai',
      };
    case 'setup_momentum':
      return {
        title: 'Momentum (CSM)',
        badge: bbma.bbmaShowMomentum ? 'Aktif' : 'OFF',
        summary: `Candle ditutup utuh di luar pita Top/Low BB(${bbma.bbmaBbPeriod}), menandakan dorongan tren masih sangat kuat dan berpotensi berlanjut setelah koreksi.`,
        metric: bbma.bbmaShowMomentum ? 'Memindai dorongan kuat CSM' : 'Setup Momentum tidak dipindai',
      };
    case 'setup_reentry':
      return {
        title: 'Reentry (RE)',
        badge: bbma.bbmaShowReentry ? 'Aktif' : 'OFF',
        summary: `Setup favorit BBMA: setelah CSM atau CSAK, harga terkoreksi masuk kembali ke area MA ${bbma.bbmaMaFastPeriod}/${bbma.bbmaMaSlowPeriod} lalu memantul melanjutkan arah tren utama.`,
        metric: bbma.bbmaShowReentry
          ? `Memindai pullback di zona MA ${bbma.bbmaMaFastPeriod}–${bbma.bbmaMaSlowPeriod}`
          : 'Setup Reentry tidak dipindai',
      };
    case 'setup_zero_loss':
      return {
        title: 'Filter Zero Loss',
        badge: bbma.bbmaZeroLossOnly ? 'Aktif' : 'OFF',
        summary: bbma.bbmaZeroLossOnly
          ? `Ketat searah tren: hanya mengambil setup BUY di atas EMA ${bbma.bbmaEmaTrendPeriod} dan setup SELL di bawah EMA ${bbma.bbmaEmaTrendPeriod}.`
          : `Robot boleh mengambil setup pembalikan arah (counter-trend) walaupun berlawanan dengan EMA ${bbma.bbmaEmaTrendPeriod}.`,
        metric: bbma.bbmaZeroLossOnly
          ? `Wajib searah EMA ${bbma.bbmaEmaTrendPeriod}`
          : 'Searah maupun lawan tren diperbolehkan',
      };
  }
}

const BbmaHelpIllustration: React.FC<{
  id: BbmaHelpId;
  ctx: BbmaTooltipContext;
}> = ({ id, ctx }) => {
  const { slTp, botRules, bbma } = ctx;
  const gridBg = 'fill-[#efe9dc]/75 dark:fill-[#1f1b17]';
  const axisLine = 'stroke-[#d2c8b6] dark:stroke-[#3a332b]';
  const inkText = 'fill-[#544d42] dark:fill-[#cfc7b8]';
  const mutedText = 'fill-[#7c7467] dark:fill-[#9c9488]';

  if (id === 'pair_risk' || id === 'sl_tp') {
    const slOn = slTp.slEnabled;
    const tp1On = slTp.tp1Enabled;
    const tp2On = slTp.tp2Enabled;
    const tp3On = slTp.tp3Enabled;
    const entryY = 62;
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        {/* SL Zone */}
        <rect x="18" y={entryY} width="244" height="22" rx="4" fill="#e11d48" fillOpacity={slOn ? 0.14 : 0.04} />
        <line x1="18" y1="82" x2="262" y2="82" stroke={slOn ? '#e11d48' : '#a69e91'} strokeWidth="1.8" strokeDasharray={slOn ? '' : '3 3'} />
        <text x="256" y="79" textAnchor="end" fontSize="7.5" fontWeight="800" fill={slOn ? '#e11d48' : '#8e8679'}>
          {slOn ? `SL ${slTp.slPips ? `-${slTp.slPips}p` : 'AUTO'}` : 'SL OFF'}
        </text>
        {/* Entry line */}
        <line x1="18" y1={entryY} x2="262" y2={entryY} stroke="#121110" className="dark:stroke-[#f5f2eb]" strokeWidth="1.4" strokeDasharray="3 2" />
        <text x="22" y={entryY + 11} fontSize="7" fontWeight="800" className={inkText}>
          ENTRY · {ctx.symbolCode}
        </text>
        {/* TP1, TP2, TP3 */}
        {[
          { label: 'TP1', y: 46, on: tp1On, pips: slTp.tp1Pips },
          { label: 'TP2', y: 31, on: tp2On, pips: slTp.tp2Pips },
          { label: 'TP3', y: 16, on: tp3On, pips: slTp.tp3Pips },
        ].map((tp, idx) => (
          <g key={tp.label} opacity={tp.on ? 1 : 0.28}>
            <line x1="18" y1={tp.y} x2="262" y2={tp.y} stroke="#059669" strokeWidth={tp.on ? 1.6 : 1} strokeDasharray="4 3" />
            <text x="256" y={tp.y - 3} textAnchor="end" fontSize="7.2" fontWeight="800" fill="#059669">
              {tp.label} {tp.on ? (tp.pips ? `+${tp.pips}p` : 'AUTO') : 'OFF'}
            </text>
            {tp.on && (
              <circle cx={96 + idx * 46} cy={tp.y} r="3" fill="#059669">
                <animate attributeName="r" values="2.5;4.5;2.5" dur="2s" begin={`${idx * 0.35}s`} repeatCount="indefinite" />
              </circle>
            )}
          </g>
        ))}
        {/* Animated price path */}
        <path d={`M 26 ${entryY} Q 68 54 96 46 T 142 31 T 188 16`} fill="none" stroke="#ea580c" strokeWidth="2.1" />
      </svg>
    );
  }

  if (id === 'breakeven' || id === 'be_trigger' || id === 'be_lock') {
    const beOn = slTp.beEnabled !== false;
    const mode = slTp.beTriggerMode || 'auto';
    const pct = clamp(slTp.beTriggerPct ?? 20, 5, 95);
    const offset = slTp.beOffsetPips ?? 0;
    const trigY = mode === 'tp_pct' ? clamp(58 - pct * 0.4, 16, 54) : mode === 'pips' ? 32 : 38;
    const lockY = offset > 0 ? clamp(58 - Math.min(offset * 0.3, 14), trigY + 6, 54) : 58;
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <line x1="18" y1="58" x2="262" y2="58" className={axisLine} strokeWidth="1.2" strokeDasharray="3 2" />
        <text x="20" y="69" fontSize="7" fontWeight="700" className={mutedText}>
          ENTRY
        </text>
        <line x1="18" y1={trigY} x2="262" y2={trigY} stroke="#ea580c" strokeWidth="1.3" strokeDasharray="4 3" />
        <text x="260" y={trigY - 4} textAnchor="end" fontSize="7.5" fontWeight="800" fill="#ea580c">
          {mode === 'auto' ? 'PEMICU AUTO' : mode === 'tp_pct' ? `PEMICU ${pct}%` : `PEMICU +${slTp.beTriggerPips || 25}p`}
        </text>
        <path d={`M 22 58 Q 76 52 120 ${trigY} T 212 ${Math.max(14, trigY - 8)} L 254 ${Math.max(14, trigY - 4)}`} fill="none" stroke="#121110" className="dark:stroke-[#f5f2eb]" strokeWidth="2.1" />
        <line x1="22" y1="80" x2="120" y2="80" stroke="#e11d48" strokeWidth="2" />
        <line x1="120" y1="80" x2="120" y2={lockY} stroke="#059669" strokeWidth="1.6" strokeDasharray="2 2" opacity={beOn ? 1 : 0.25} />
        <line x1="120" y1={lockY} x2="258" y2={lockY} stroke="#059669" strokeWidth="2.4" opacity={beOn ? 1 : 0.25}>
          {beOn && <animate attributeName="opacity" values="0.4;1;1" dur="2.4s" repeatCount="indefinite" />}
        </line>
        <circle cx="120" cy={trigY} r="3.8" fill="#ea580c">
          <animate attributeName="r" values="3;5.5;3" dur="1.8s" repeatCount="indefinite" />
        </circle>
        <text x="260" y={lockY + 11} textAnchor="end" fontSize="7.5" fontWeight="800" fill="#059669">
          {offset > 0 ? `KUNCI +${offset}p` : 'KUNCI 0p (BE)'}
        </text>
      </svg>
    );
  }

  if (id === 'lot_autotrade' || id === 'lot_size') {
    const h = clamp(18 + Math.log10(botRules.lotSize * 100 + 1) * 20, 18, 52);
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <text x="16" y="18" fontSize="8" fontWeight="800" className={inkText}>
          VOLUME PER ORDER ROBOT
        </text>
        <text x="264" y="18" textAnchor="end" fontSize="9" fontWeight="800" fill="#ea580c">
          {botRules.lotSize.toFixed(2)} LOT
        </text>
        {[0, 1, 2].map((i) => (
          <rect key={i} x={56 + i * 62} y={76 - h} width="44" height={h} rx="6" fill={i === 1 ? '#ea580c' : '#059669'} fillOpacity={i === 1 ? 0.95 : 0.6}>
            <animate attributeName="height" values={`${h * 0.68};${h};${h * 0.85};${h}`} dur="2.4s" begin={`${i * 0.25}s`} repeatCount="indefinite" />
            <animate attributeName="y" values={`${76 - h * 0.68};${76 - h};${76 - h * 0.85};${76 - h}`} dur="2.4s" begin={`${i * 0.25}s`} repeatCount="indefinite" />
          </rect>
        ))}
        <line x1="20" y1="77" x2="260" y2="77" className={axisLine} strokeWidth="1" />
      </svg>
    );
  }

  if (id === 'auto_sl') {
    const on = botRules.slEnabled;
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <line x1="20" y1="32" x2="260" y2="32" stroke="#121110" className="dark:stroke-[#f5f2eb]" strokeWidth="1.4" strokeDasharray="3 2" />
        <text x="22" y="25" fontSize="7.5" fontWeight="800" className={inkText}>
          ENTRY ORDER
        </text>
        {on ? (
          <>
            <rect x="20" y="32" width="240" height="36" fill="#e11d48" fillOpacity="0.14" />
            <line x1="20" y1="68" x2="260" y2="68" stroke="#e11d48" strokeWidth="2.2" />
            <path d="M 28 32 Q 90 22 140 48 T 206 66" fill="none" stroke="#ea580c" strokeWidth="2.2" />
            <circle cx="206" cy="66" r="4" fill="#e11d48">
              <animate attributeName="r" values="3;6;3" dur="1.8s" repeatCount="indefinite" />
            </circle>
            <text x="256" y="82" textAnchor="end" fontSize="8" fontWeight="800" fill="#e11d48">
              AUTO SL TERPASANG
            </text>
          </>
        ) : (
          <text x="140" y="64" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#b45309">
            AUTO SL NONAKTIF — TANPA BATAS RUGI
          </text>
        )}
      </svg>
    );
  }

  if (id === 'auto_close_end' || id === 'auto_close_opp') {
    const on = id === 'auto_close_end' ? botRules.autoCloseOnSignalEnd : botRules.autoCloseOnOppositeSignal;
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <rect x="22" y="28" width="90" height="32" rx="7" fill="#059669" />
        <text x="67" y="47" textAnchor="middle" fontSize="8" fontWeight="800" fill="#fff">
          {id === 'auto_close_end' ? 'POSISI AKTIF' : 'BUY AKTIF'}
        </text>
        <line x1="116" y1="44" x2="162" y2="44" stroke="#ea580c" strokeWidth="2" strokeDasharray="4 3">
          <animate attributeName="stroke-dashoffset" from="16" to="0" dur="1.3s" repeatCount="indefinite" />
        </line>
        <rect x="166" y="28" width="92" height="32" rx="7" fill={on ? '#e11d48' : '#8e8679'} fillOpacity={on ? 0.9 : 0.45} />
        <text x="212" y="47" textAnchor="middle" fontSize="7.8" fontWeight="800" fill="#fff">
          {on ? (id === 'auto_close_end' ? 'AUTO CLOSE' : 'CLOSE & BALIK') : 'DIBIARKAN'}
        </text>
        <text x="140" y="79" textAnchor="middle" fontSize="7.5" fontWeight="700" className={mutedText}>
          {id === 'auto_close_end'
            ? on ? 'Ditutup otomatis saat sinyal selesai' : 'Menunggu SL/TP atau close manual'
            : on ? 'Order lama ditutup saat muncul sinyal lawan' : 'Posisi lama tidak ditutup otomatis'}
        </text>
      </svg>
    );
  }

  if (id === 'guard_overview') {
    const guards = [
      { label: 'NEWS', on: botRules.newsFilterEnabled },
      { label: 'HMR', on: botRules.hmrFilterEnabled },
      { label: 'SPREAD', on: botRules.spreadFilterEnabled },
      { label: 'SIDEWAYS', on: botRules.sidewaysFilterEnabled },
    ];
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        {guards.map((g, i) => {
          const x = 16 + i * 64;
          return (
            <g key={g.label}>
              <rect x={x} y="24" width="56" height="44" rx="8" fill={g.on ? '#059669' : '#d8cfbe'} fillOpacity={g.on ? 0.9 : 0.45}>
                {g.on && <animate attributeName="fill-opacity" values="0.72;1;0.72" dur="2.2s" begin={`${i * 0.25}s`} repeatCount="indefinite" />}
              </rect>
              <text x={x + 28} y="44" textAnchor="middle" fontSize="7.5" fontWeight="800" fill={g.on ? '#fff' : '#716d66'}>
                {g.label}
              </text>
              <text x={x + 28} y="58" textAnchor="middle" fontSize="7" fontWeight="700" fill={g.on ? '#d1fae5' : '#716d66'}>
                {g.on ? 'AKTIF' : 'OFF'}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }

  if (id === 'filter_news') {
    const winW = clamp(44 + (botRules.newsBeforeMinutes + botRules.newsAfterMinutes) * 0.85, 52, 180);
    const leftX = 140 - winW / 2;
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <rect x={leftX} y="16" width={winW} height="62" rx="6" fill="#d97706" fillOpacity={botRules.newsFilterEnabled ? 0.18 : 0.06} stroke="#d97706" strokeDasharray="3 2" />
        <line x1="18" y1="60" x2="262" y2="60" className={axisLine} strokeWidth="1.2" />
        <path d="M 118 60 L 132 54 L 140 20 L 148 72 L 158 58 L 166 60" fill="none" stroke="#e11d48" strokeWidth="2.4">
          <animate attributeName="opacity" values="0.5;1;0.5" dur="1.6s" repeatCount="indefinite" />
        </path>
        <text x={leftX + 4} y="27" fontSize="7" fontWeight="800" fill="#b45309">
          -{botRules.newsBeforeMinutes}m
        </text>
        <text x={leftX + winW - 4} y="27" textAnchor="end" fontSize="7" fontWeight="800" fill="#b45309">
          +{botRules.newsAfterMinutes}m
        </text>
        <text x="140" y="88" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#b45309">
          {botRules.newsFilterEnabled ? 'JEDA ENTRY & AUTO-CLOSE SAAT BERITA' : 'FILTER BERITA NONAKTIF'}
        </text>
      </svg>
    );
  }

  if (id === 'filter_hmr') {
    const imminent = botRules.hmrGuardMode === 'active_and_imminent';
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <rect x="24" y="48" width="94" height="24" rx="4" fill="#059669" fillOpacity="0.75" />
        {imminent && (
          <rect x="118" y="34" width="46" height="38" rx="4" fill="#d97706" fillOpacity="0.82">
            <animate attributeName="fill-opacity" values="0.55;0.95;0.55" dur="1.6s" repeatCount="indefinite" />
          </rect>
        )}
        <rect x={imminent ? 164 : 118} y="18" width={imminent ? 92 : 138} height="54" rx="4" fill="#e11d48" fillOpacity="0.85">
          <animate attributeName="fill-opacity" values="0.6;0.95;0.6" dur="1.6s" repeatCount="indefinite" />
        </rect>
        <text x="71" y="63" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#fff">
          NORMAL
        </text>
        {imminent && (
          <text x="141" y="56" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#fff">
            -15m
          </text>
        )}
        <text x={imminent ? 210 : 187} y="49" textAnchor="middle" fontSize="8" fontWeight="800" fill="#fff">
          HMR BLOKIR
        </text>
        <text x="140" y="86" textAnchor="middle" fontSize="7.5" fontWeight="700" className={mutedText}>
          Hindari entry saat syarat margin broker naik
        </text>
      </svg>
    );
  }

  if (id === 'filter_spread') {
    const ratio = ctx.liveSpreadPips !== null ? clamp(ctx.liveSpreadPips / Math.max(0.5, ctx.activeMaxSpreadPips), 0.15, 1.25) : 0.65;
    const barW = clamp(ratio * 150, 26, 200);
    const wide = ctx.isLiveSpreadWide;
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <text x="24" y="24" fontSize="8" fontWeight="800" className={inkText}>
          BID ↔ ASK SPREAD
        </text>
        <rect x="24" y="34" width="224" height="22" rx="6" fill="#d8cfbe" fillOpacity="0.45" />
        <rect x="24" y="34" width={barW} height="22" rx="6" fill={wide ? '#e11d48' : '#059669'}>
          <animate attributeName="width" values={`${barW * 0.85};${barW};${barW * 0.92};${barW}`} dur="2.1s" repeatCount="indefinite" />
        </rect>
        <line x1="174" y1="26" x2="174" y2="66" stroke="#ea580c" strokeWidth="2.2" strokeDasharray="3 2" />
        <text x="174" y="78" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#ea580c">
          Batas {ctx.activeMaxSpreadPips.toFixed(1)}p
        </text>
        <text x="24" y="78" fontSize="7.5" fontWeight="700" fill={wide ? '#e11d48' : '#059669'}>
          {ctx.liveSpreadPips !== null ? `Live ${ctx.liveSpreadPips.toFixed(1)}p (${wide ? 'DITAHAN' : 'AMAN'})` : 'Siaga cek spread'}
        </text>
      </svg>
    );
  }

  if (id === 'filter_sideways') {
    const bandHalf = botRules.sidewaysSensitivity === 'strict' ? 18 : botRules.sidewaysSensitivity === 'relaxed' ? 8 : 13;
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <rect x="16" y={50 - bandHalf} width="124" height={bandHalf * 2} rx="4" fill="#e11d48" fillOpacity="0.14" stroke="#e11d48" strokeDasharray="3 2" />
        <path d="M 20 50 L 34 44 L 48 56 L 62 43 L 76 57 L 90 46 L 104 54 L 118 44 L 136 52" fill="none" stroke="#e11d48" strokeWidth="2">
          <animate attributeName="opacity" values="0.5;1;0.5" dur="1.8s" repeatCount="indefinite" />
        </path>
        <text x="78" y="20" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#e11d48">
          SIDEWAYS (BLOKIR)
        </text>
        <path d="M 148 64 L 176 56 L 200 46 L 228 32 L 260 20" fill="none" stroke="#059669" strokeWidth="2.6" />
        <circle cx="260" cy="20" r="3.8" fill="#059669">
          <animate attributeName="r" values="3;5.5;3" dur="1.6s" repeatCount="indefinite" />
        </circle>
        <text x="206" y="84" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#059669">
          TREND (BOLEH)
        </text>
      </svg>
    );
  }

  if (id === 'tf_overview' || id === 'tf_analisa' || id === 'tf_entry') {
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <rect x="20" y="22" width="102" height="50" rx="8" fill={id === 'tf_entry' ? '#8e8679' : '#059669'} fillOpacity={id === 'tf_entry' ? 0.35 : 0.88} />
        <text x="71" y="42" textAnchor="middle" fontSize="8" fontWeight="800" fill="#fff">
          TF ANALISA
        </text>
        <text x="71" y="57" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#d1fae5">
          {ctx.strategyTfCount > 0 ? `${ctx.strategyTfCount} TF` : 'SEMUA'}
        </text>
        <line x1="126" y1="47" x2="154" y2="47" stroke="#ea580c" strokeWidth="2" strokeDasharray="3 2">
          <animate attributeName="stroke-dashoffset" from="12" to="0" dur="1.1s" repeatCount="indefinite" />
        </line>
        <rect x="158" y="22" width="102" height="50" rx="8" fill={id === 'tf_analisa' ? '#8e8679' : '#ea580c'} fillOpacity={id === 'tf_analisa' ? 0.35 : 0.9} />
        <text x="209" y="42" textAnchor="middle" fontSize="8" fontWeight="800" fill="#fff">
          TF ENTRY
        </text>
        <text x="209" y="57" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#ffedd5">
          {ctx.signalTfCount > 0 ? `${ctx.signalTfCount} TF` : 'SEMUA'}
        </text>
        <text x="140" y="86" textAnchor="middle" fontSize="7.3" fontWeight="700" className={mutedText}>
          Arah besar dari TF Analisa → eksekusi presisi di TF Entry
        </text>
      </svg>
    );
  }

  // BBMA Indicator & Setup illustrations (dynamically respond to bbmaBbPeriod, bbmaBbDeviation, maFast, maSlow, emaTrend)
  const bandSpread = clamp(12 + bbma.bbmaBbDeviation * 9, 16, 36);
  const topY = 48 - bandSpread;
  const botY = 48 + bandSpread;

  if (id === 'bbma_overview' || id === 'bb_period' || id === 'bb_deviation') {
    const smoothW = clamp(bbma.bbmaBbPeriod * 0.4, 8, 32);
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        {/* BB Envelope */}
        <path
          d={`M 16 ${topY} Q ${90 + smoothW * 0.4} ${topY - 6} 165 ${topY + 4} T 264 ${topY - 2}`}
          fill="none"
          stroke="#64748b"
          strokeWidth="1.6"
        />
        <path
          d={`M 16 ${botY} Q ${90 + smoothW * 0.4} ${botY - 6} 165 ${botY + 4} T 264 ${botY - 2}`}
          fill="none"
          stroke="#64748b"
          strokeWidth="1.6"
        />
        {/* Mid BB */}
        <path
          d={`M 16 48 Q ${90 + smoothW * 0.4} 42 165 52 T 264 46`}
          fill="none"
          stroke="#ea580c"
          strokeWidth="1.6"
          strokeDasharray="4 3"
        />
        {/* Animated price wave inside BB */}
        <path d="M 16 58 Q 62 28 112 46 T 206 32 T 264 44" fill="none" stroke="#059669" strokeWidth="2.1">
          <animate attributeName="opacity" values="0.65;1;0.65" dur="2.2s" repeatCount="indefinite" />
        </path>
        <text x="16" y="14" fontSize="7.5" fontWeight="800" className={inkText}>
          BB ({bbma.bbmaBbPeriod}, {bbma.bbmaBbDeviation}) · MA {bbma.bbmaMaFastPeriod}/{bbma.bbmaMaSlowPeriod}
        </text>
        <text x="264" y="90" textAnchor="end" fontSize="7.3" fontWeight="700" fill="#ea580c">
          Deviasi ±{bbma.bbmaBbDeviation} · Period {bbma.bbmaBbPeriod}
        </text>
      </svg>
    );
  }

  if (id === 'ma_fast' || id === 'ma_slow') {
    const fastBold = id === 'ma_fast';
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <path d="M 20 70 Q 90 54 150 38 T 260 22" fill="none" stroke="#059669" strokeWidth={fastBold ? 2.6 : 1.4} opacity={fastBold ? 1 : 0.55}>
          <animate attributeName="opacity" values={fastBold ? '0.6;1;0.6' : '0.45;0.65;0.45'} dur="2s" repeatCount="indefinite" />
        </path>
        <path d="M 20 76 Q 96 64 156 50 T 260 36" fill="none" stroke="#ea580c" strokeWidth={!fastBold ? 2.6 : 1.4} opacity={!fastBold ? 1 : 0.55}>
          <animate attributeName="opacity" values={!fastBold ? '0.6;1;0.6' : '0.45;0.65;0.45'} dur="2s" repeatCount="indefinite" />
        </path>
        <text x="16" y="18" fontSize="8" fontWeight="800" fill="#059669">
          LWMA {bbma.bbmaMaFastPeriod} (Cepat)
        </text>
        <text x="264" y="18" textAnchor="end" fontSize="8" fontWeight="800" fill="#ea580c">
          LWMA {bbma.bbmaMaSlowPeriod} (Lambat)
        </text>
        <text x="140" y="86" textAnchor="middle" fontSize="7.3" fontWeight="700" className={mutedText}>
          Zona pita MA {bbma.bbmaMaFastPeriod}–{bbma.bbmaMaSlowPeriod} menjadi area Reentry
        </text>
      </svg>
    );
  }

  if (id === 'ema_trend' || id === 'setup_zero_loss') {
    const strict = bbma.bbmaZeroLossOnly;
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <line x1="18" y1="54" x2="262" y2="38" stroke="#d97706" strokeWidth="2.4" />
        <text x="260" y="34" textAnchor="end" fontSize="7.8" fontWeight="800" fill="#b45309">
          EMA {bbma.bbmaEmaTrendPeriod}
        </text>
        {/* Valid Buy above EMA */}
        <circle cx="102" cy="30" r="5" fill="#059669">
          <animate attributeName="r" values="4;7;4" dur="1.8s" repeatCount="indefinite" />
        </circle>
        <text x="102" y="19" textAnchor="middle" fontSize="7.2" fontWeight="800" fill="#059669">
          BUY VALID
        </text>
        {/* Counter-trend Sell below/above EMA */}
        <circle cx="186" cy="70" r="5" fill={strict ? '#e11d48' : '#059669'} fillOpacity={strict ? 0.35 : 0.9} />
        <text x="186" y="85" textAnchor="middle" fontSize="7.2" fontWeight="800" fill={strict ? '#e11d48' : '#059669'}>
          {strict ? 'LAWAN ARAH (SKIP)' : 'LAWAN ARAH (BOLEH)'}
        </text>
      </svg>
    );
  }

  if (id === 'setup_extreme') {
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <line x1="18" y1="30" x2="262" y2="30" stroke="#64748b" strokeWidth="1.5" strokeDasharray="4 3" />
        <text x="22" y="25" fontSize="7" fontWeight="700" className={mutedText}>
          TOP BB ({bbma.bbmaBbPeriod})
        </text>
        {/* MA5 poking above Top BB */}
        <path d="M 24 68 Q 92 48 138 14 Q 170 8 206 38 L 254 58" fill="none" stroke="#e11d48" strokeWidth="2.3" />
        <circle cx="148" cy="14" r="5" fill="#e11d48">
          <animate attributeName="r" values="3.5;7;3.5" dur="1.6s" repeatCount="indefinite" />
        </circle>
        <text x="148" y="84" textAnchor="middle" fontSize="7.6" fontWeight="800" fill="#e11d48">
          MA {bbma.bbmaMaFastPeriod} KELUAR BB → TANDA AWAL JENUH
        </text>
      </svg>
    );
  }

  if (id === 'setup_mhv') {
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <line x1="18" y1="26" x2="262" y2="26" stroke="#64748b" strokeWidth="1.5" strokeDasharray="4 3" />
        <path d="M 22 66 L 78 18 L 116 42 L 160 32 L 210 56 L 256 72" fill="none" stroke="#e11d48" strokeWidth="2.2" />
        <circle cx="78" cy="18" r="3.5" fill="#ea580c" />
        <circle cx="160" cy="32" r="5" fill="#e11d48">
          <animate attributeName="r" values="3.5;6.5;3.5" dur="1.7s" repeatCount="indefinite" />
        </circle>
        <text x="78" y="13" textAnchor="middle" fontSize="7" fontWeight="800" fill="#ea580c">
          EXT
        </text>
        <text x="160" y="21" textAnchor="middle" fontSize="7.2" fontWeight="800" fill="#e11d48">
          MHV (GAGAL TEMBUS)
        </text>
      </svg>
    );
  }

  if (id === 'setup_csak') {
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <line x1="18" y1="48" x2="262" y2="48" stroke="#ea580c" strokeWidth="1.6" strokeDasharray="4 3" />
        <text x="258" y="43" textAnchor="end" fontSize="7" fontWeight="700" fill="#ea580c">
          MA {bbma.bbmaMaFastPeriod}/{bbma.bbmaMaSlowPeriod} &amp; MID BB
        </text>
        {/* Strong breakout candle crossing line */}
        <rect x="112" y="24" width="18" height="46" rx="3" fill="#059669">
          <animate attributeName="y" values="36;22;22" dur="2.1s" repeatCount="indefinite" />
          <animate attributeName="height" values="32;48;48" dur="2.1s" repeatCount="indefinite" />
        </rect>
        <line x1="121" y1="16" x2="121" y2="76" stroke="#059669" strokeWidth="2" />
        <text x="140" y="86" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#059669">
          CANDLE TUTUP MENEMBUS MA &amp; MID BB
        </text>
      </svg>
    );
  }

  if (id === 'setup_momentum') {
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <line x1="18" y1="40" x2="262" y2="40" stroke="#64748b" strokeWidth="1.5" strokeDasharray="4 3" />
        <text x="22" y="52" fontSize="7" fontWeight="700" className={mutedText}>
          TOP BB
        </text>
        <rect x="122" y="14" width="20" height="36" rx="3" fill="#059669">
          <animate attributeName="opacity" values="0.65;1;0.65" dur="1.7s" repeatCount="indefinite" />
        </rect>
        <line x1="132" y1="10" x2="132" y2="56" stroke="#059669" strokeWidth="2" />
        <text x="140" y="82" textAnchor="middle" fontSize="7.6" fontWeight="800" fill="#059669">
          CLOSE DI LUAR BB → TREN SANGAT KUAT
        </text>
      </svg>
    );
  }

  // setup_reentry
  return (
    <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
      <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
      {/* MA 5/10 zone */}
      <rect x="18" y="44" width="244" height="16" rx="4" fill="#ea580c" fillOpacity="0.16" />
      <text x="256" y="55" textAnchor="end" fontSize="7" fontWeight="800" fill="#ea580c">
        ZONA MA {bbma.bbmaMaFastPeriod}–{bbma.bbmaMaSlowPeriod}
      </text>
      <path d="M 24 74 L 74 28 L 128 52 L 194 22 L 254 12" fill="none" stroke="#059669" strokeWidth="2.4" />
      <circle cx="128" cy="52" r="5" fill="#ea580c">
        <animate attributeName="r" values="3.5;7;3.5" dur="1.6s" repeatCount="indefinite" />
      </circle>
      <text x="128" y="76" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#059669">
        PULLBACK &amp; PANTUL DI ZONA REENTRY
      </text>
    </svg>
  );
};

interface BbmaTooltipPanelProps {
  id: BbmaHelpId;
  activeHelpId: BbmaHelpId | null;
  ctx: BbmaTooltipContext;
  onClose: () => void;
  className?: string;
}

export const BbmaTooltipPanel: React.FC<BbmaTooltipPanelProps> = ({
  id,
  activeHelpId,
  ctx,
  onClose,
  className = '',
}) => {
  if (activeHelpId !== id) return null;
  const meta = getBbmaHelpMeta(id, ctx);

  return (
    <div
      role="region"
      aria-label={`Panduan ${meta.title}`}
      className={`rounded-xl border border-[#ea580c]/30 bg-[#faf7ef] dark:bg-[#191613] p-2.5 flex flex-col gap-2 shadow-xs ${className}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center flex-wrap gap-1.5 min-w-0">
          <span className="text-[11px] font-sans font-extrabold text-[#18140f] dark:text-[#f5f2eb] leading-snug">
            {meta.title}
          </span>
          {meta.badge && (
            <span className="px-1.5 py-0.5 rounded bg-[#ea580c]/12 text-[#c2410c] dark:text-[#fdba74] text-[9px] font-mono-num font-bold whitespace-nowrap">
              {meta.badge}
            </span>
          )}
        </div>
        <button
          type="button"
          aria-label="Tutup panduan"
          onClick={onClose}
          className="w-5 h-5 rounded-full hover:bg-black/8 dark:hover:bg-white/10 flex items-center justify-center text-[#716d66] dark:text-[#a69e91] shrink-0 cursor-pointer"
        >
          <X className="w-3 h-3" />
        </button>
      </div>

      <BbmaHelpIllustration id={id} ctx={ctx} />

      <p className="text-[10.5px] font-sans text-[#544d42] dark:text-[#d0c8ba] leading-relaxed">
        {meta.summary}
      </p>

      <div className="rounded-lg bg-[#f2ece0] dark:bg-[#231f1b] px-2.5 py-1.5 text-[10px] font-mono-num font-bold text-[#c2410c] dark:text-[#fdba74] leading-snug">
        {meta.metric}
      </div>
    </div>
  );
};
