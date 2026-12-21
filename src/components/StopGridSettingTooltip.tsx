import React from 'react';
import { HelpCircle, X } from 'lucide-react';
import { StopGridBotStrategyConfig } from '../types';

export type StopGridHelpId =
  | 'pair_direction'
  | 'grid_profile'
  | 'lot_size'
  | 'layer_count'
  | 'start_offset'
  | 'layer_step'
  | 'initial_sl'
  | 'take_profit'
  | 'live_ladder'
  | 'mt_execution'
  | 'breakeven'
  | 'be_trigger'
  | 'be_lock'
  | 'trailing'
  | 'trail_start'
  | 'trail_distance'
  | 'trail_step'
  | 'oco_cancel'
  | 'auto_restart'
  | 'cooldown'
  | 'guard_overview'
  | 'filter_news'
  | 'filter_hmr'
  | 'filter_spread'
  | 'filter_sideways';

export interface StopGridTooltipContext {
  symbolCode: string;
  liveSpreadPips: number | null;
  activeMaxSpreadPips: number;
  isLiveSpreadWide: boolean;
  openCount: number;
  pendingCount: number;
  canExecute: boolean;
  isMtConnected: boolean;
  activeGuardsCount: number;
}

interface TooltipTriggerProps {
  id: StopGridHelpId;
  label: string;
  activeHelpId: StopGridHelpId | null;
  onToggle: (id: StopGridHelpId) => void;
  className?: string;
}

export const StopGridTooltipTrigger: React.FC<TooltipTriggerProps> = ({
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

function getHelpMeta(
  id: StopGridHelpId,
  config: StopGridBotStrategyConfig,
  ctx: StopGridTooltipContext
): { title: string; summary: string; metric: string; badge?: string } {
  const sideCount = config.directionMode === 'straddle' ? 2 : 1;
  const totalOrders = config.layerCount * sideCount;
  const totalLot = config.lotSize * totalOrders;
  const maxOffset = config.startOffsetPips + Math.max(0, config.layerCount - 1) * config.layerStepPips;
  const firstLock = config.trailingStartPips - config.trailingDistancePips;
  const sideSl = config.initialSlPips > 0 ? config.layerCount * config.initialSlPips : 0;
  const rr =
    config.initialSlPips > 0 && config.takeProfitPips > 0
      ? `1:${(config.takeProfitPips / config.initialSlPips).toFixed(1)}`
      : config.takeProfitPips === 0
        ? 'Ikut Trailing'
        : 'Manual';
  const dirLabel =
    config.directionMode === 'straddle'
      ? 'Dua Arah (Buy & Sell Stop)'
      : config.directionMode === 'buy_only'
        ? 'Buy Stop saja'
        : 'Sell Stop saja';

  switch (id) {
    case 'pair_direction':
      return {
        title: 'Pair & Arah Grid',
        badge: config.directionMode === 'straddle' ? 'Straddle' : config.directionMode === 'buy_only' ? 'Long' : 'Short',
        summary:
          config.directionMode === 'straddle'
            ? `Robot memasang pending order di atas (Buy Stop) dan di bawah (Sell Stop) harga ${ctx.symbolCode} untuk menangkap breakout ke arah mana pun.`
            : config.directionMode === 'buy_only'
              ? `Robot hanya memasang tumpukan Buy Stop di atas harga ${ctx.symbolCode} saat menunggu breakout naik.`
              : `Robot hanya memasang tumpukan Sell Stop di bawah harga ${ctx.symbolCode} saat menunggu breakout turun.`,
        metric: `${dirLabel} · ${totalOrders} order (${totalLot.toFixed(2)} lot total)`,
      };
    case 'grid_profile':
      return {
        title: 'Preset & Parameter Grid',
        summary:
          'Preset Scalping, Intraday, dan Swing otomatis menyesuaikan jarak layer, SL, TP, breakeven, dan trailing agar proporsional. Anda tetap bisa mengubah tiap angka sesuai kebutuhan.',
        metric: `Rentang ${config.startOffsetPips}–${maxOffset}p · SL/sisi ${sideSl > 0 ? `${sideSl}p` : 'OFF'} · R:R ${rr}`,
      };
    case 'lot_size':
      return {
        title: 'Lot per Layer',
        summary:
          'Ukuran volume untuk setiap satu pending order stop. Jika banyak layer terisi bersamaan, total eksposur adalah lot dikali jumlah order aktif.',
        metric: `${config.lotSize.toFixed(2)} lot × ${totalOrders} order = ${totalLot.toFixed(2)} lot maksimal`,
      };
    case 'layer_count':
      return {
        title: 'Jumlah Layer',
        summary:
          config.directionMode === 'straddle'
            ? `Banyaknya tumpukan order per sisi. Karena mode Dua Arah aktif, total order yang dipasang adalah 2× nilai ini.`
            : `Banyaknya tumpukan stop order berurutan pada satu sisi (${dirLabel}).`,
        metric: `${config.layerCount} layer/sisi · Total ${totalOrders} order terpasang`,
      };
    case 'start_offset':
      return {
        title: 'Jarak Awal (Pips)',
        summary:
          'Jarak dari harga pasar saat ini menuju pending order pertama (#1). Semakin besar jaraknya, semakin kuat breakout yang dibutuhkan sebelum order tersentuh.',
        metric: `Layer #1 berjarak ${config.startOffsetPips}p · Layer #${config.layerCount} di ${maxOffset}p`,
      };
    case 'layer_step':
      return {
        title: 'Jarak Layer (Pips)',
        summary:
          'Spasi tetap antar pending order berurutan (#1 ke #2, #2 ke #3, dst.). Spasi rapat cepat menumpuk posisi saat momentum kecil; spasi lebar lebih aman terhadap noise.',
        metric: `Spasi ${config.layerStepPips}p · Total rentang ${config.startOffsetPips}p → ${maxOffset}p`,
      };
    case 'initial_sl':
      return {
        title: 'Initial SL (Pips)',
        summary:
          config.initialSlPips > 0
            ? 'Stop Loss awal untuk melindungi setiap layer sebelum breakeven atau trailing aktif. Jika semua layer terisi lalu berbalik, risiko sisi maksimal adalah jumlah layer × SL.'
            : 'Saat ini SL awal dinonaktifkan (0). Posisi tidak memiliki batas rugi awal sampai trailing/breakeven mengunci harga atau ditutup manual.',
        metric:
          config.initialSlPips > 0
            ? `${config.initialSlPips}p per order · Risiko maks 1 sisi ${sideSl}p`
            : 'Peringatan: Initial SL nonaktif (0p)',
      };
    case 'take_profit':
      return {
        title: 'Take Profit (Pips)',
        summary:
          config.takeProfitPips > 0
            ? 'Target penutupan profit otomatis per order. Harga yang menyentuh garis TP akan langsung menutup posisi dan mengamankan keuntungan.'
            : 'Take Profit diset 0 (terbuka). Posisi dibiarkan berlari mengikuti tren sampai tertutup oleh Trailing Stop, Breakeven, atau penutupan manual.',
        metric:
          config.takeProfitPips > 0
            ? `TP +${config.takeProfitPips}p per order · Rasio R:R ${rr}`
            : config.trailingEnabled
              ? 'TP terbuka · Exit mengandalkan Trailing Stop'
              : 'TP terbuka · Aktifkan Trailing agar profit terkunci',
      };
    case 'live_ladder':
      return {
        title: 'Simulasi Harga Live',
        summary:
          'Pratinjau level harga pemicu Buy Stop dan Sell Stop yang dihitung dari Bid/Ask saat ini. Angka aktual di MetaTrader dapat bergeser tipis mengikuti tick harga.',
        metric: `Spread live ${ctx.liveSpreadPips !== null ? `${ctx.liveSpreadPips.toFixed(1)}p` : '-'} · ${config.lotSize.toFixed(2)} lot/layer`,
      };
    case 'mt_execution':
      return {
        title: 'Eksekusi MetaTrader',
        summary:
          'Kontrol langsung ke akun MT4/MT5 yang terhubung. Pasang Grid mengirim pending order baru, Batal Pending menghapus order belum terisi, dan Tutup Posisi menutup posisi terbuka.',
        metric: ctx.canExecute
          ? `Siap eksekusi · ${ctx.openCount} open · ${ctx.pendingCount} pending`
          : ctx.isMtConnected
            ? 'Akun Investor (Read-Only) · Tidak dapat kirim order'
            : 'MetaTrader offline · Hubungkan di Pengaturan Bot',
      };
    case 'breakeven':
      return {
        title: 'Breakeven Otomatis',
        badge: config.breakevenEnabled ? 'Aktif' : 'Nonaktif',
        summary:
          config.breakevenEnabled
            ? `Saat profit menyentuh +${config.breakevenTriggerPips}p, SL otomatis digeser ke +${config.breakevenLockPips}p dari harga entry sehingga posisi tidak lagi merugi.`
            : 'Breakeven nonaktif. SL akan tetap berada di Initial SL sampai trailing stop aktif atau posisi menyentuh SL/TP.',
        metric: config.breakevenEnabled
          ? `Trigger +${config.breakevenTriggerPips}p → Kunci SL di +${config.breakevenLockPips}p`
          : 'Aktifkan untuk mengunci modal otomatis',
      };
    case 'be_trigger':
      return {
        title: 'Trigger Breakeven',
        summary:
          'Jarak profit minimum yang harus dicapai harga agar robot mulai menggeser SL ke titik aman. Pastikan nilainya lebih besar dari Kunci Profit agar tidak langsung tersentuh koreksi kecil.',
        metric: `Aktif saat floating +${config.breakevenTriggerPips}p (selisih aman ${Math.max(0, config.breakevenTriggerPips - config.breakevenLockPips)}p)`,
      };
    case 'be_lock':
      return {
        title: 'Kunci Profit Breakeven',
        summary:
          config.breakevenLockPips > 0
            ? `Saat breakeven terpicu, SL diletakkan +${config.breakevenLockPips}p di zona untung untuk menutup spread/komisi broker.`
            : 'Saat diset 0p, SL digeser tepat ke harga entry (impas sebelum komisi/swap broker).',
        metric:
          config.breakevenLockPips > 0
            ? `SL terkunci di Entry +${config.breakevenLockPips}p`
            : 'SL terkunci tepat di Entry (0p)',
      };
    case 'trailing':
      return {
        title: 'Trailing Stop Satu Arah',
        badge: config.trailingEnabled ? 'Aktif' : 'Nonaktif',
        summary:
          config.trailingEnabled
            ? 'SL mengejar puncak harga baru tetapi tidak pernah mundur saat harga koreksi. Profit yang sudah terkunci tetap aman ketika tren berbalik.'
            : 'Trailing Stop nonaktif. Posisi hanya ditutup oleh Initial SL, Breakeven, atau Take Profit.',
        metric: config.trailingEnabled
          ? `Mulai +${config.trailingStartPips}p · Jarak ${config.trailingDistancePips}p · Kunci awal ${firstLock >= 0 ? `+${firstLock}p` : `${firstLock}p`}`
          : 'Aktifkan agar profit ikut naik bersama tren',
      };
    case 'trail_start':
      return {
        title: 'Mulai Trailing (Pips)',
        summary:
          'Profit minimum sebelum SL mulai bergerak mengikuti harga. Begitu profit mencapai titik ini, SL langsung ditempatkan sejauh Jarak Trailing di belakang harga puncak.',
        metric: `Aktif di +${config.trailingStartPips}p · Posisi SL awal ${firstLock >= 0 ? `+${firstLock}p` : `${firstLock}p`}`,
      };
    case 'trail_distance':
      return {
        title: 'Jarak Trailing (Pips)',
        summary:
          'Ruang napas antara harga puncak dengan garis Trailing Stop. Jarak sempit mengunci profit lebih cepat namun mudah terkena pullback; jarak lebar tahan guncangan lebih lama.',
        metric: `SL menjaga jarak ${config.trailingDistancePips}p di belakang puncak harga`,
      };
    case 'trail_step':
      return {
        title: 'Step Geser (Pips)',
        summary:
          'Kenaikan minimum yang dibutuhkan agar robot mengirim modifikasi SL baru ke MetaTrader. Step yang pas mencegah spam modifikasi ke server broker.',
        metric: `SL bergerak bertahap tiap harga maju +${config.trailingStepPips}p`,
      };
    case 'oco_cancel':
      return {
        title: 'OCO Batal Sisi Lawan',
        badge: config.cancelOppositeOnFill ? 'Aktif' : 'Nonaktif',
        summary:
          config.cancelOppositeOnFill
            ? 'Pada mode Dua Arah, begitu Buy Stop tersentuh maka seluruh pending Sell Stop otomatis dibatalkan (dan sebaliknya) untuk menghindari posisi terkunci dua arah.'
            : 'Sisi lawan tetap terpasang walau satu arah sudah terisi, sehingga berpotensi membuka Buy & Sell bersamaan jika harga berbalik tajam.',
        metric: config.cancelOppositeOnFill
          ? 'Satu sisi terisi → pending lawan dibatalkan'
          : 'Kedua sisi tetap aktif sampai eksekusi/batal manual',
      };
    case 'auto_restart':
      return {
        title: 'Auto-Pasang Ulang',
        badge: config.autoRestartAfterClose ? 'Siklus Ulang' : 'Sekali Jalan',
        summary:
          config.autoRestartAfterClose
            ? `Setelah semua posisi & pending order dari siklus sebelumnya selesai, robot menunggu jeda ${config.cooldownSeconds} detik lalu memasang grid baru otomatis.`
            : 'Robot berhenti setelah satu siklus grid selesai dan tidak memasang pending order baru secara otomatis.',
        metric: config.autoRestartAfterClose
          ? `Ulang otomatis dengan jeda ${config.cooldownSeconds} detik`
          : 'Satu siklus lalu berhenti (standby)',
      };
    case 'cooldown':
      return {
        title: 'Cooldown Siklus (Detik)',
        summary:
          'Waktu tunggu aman sebelum memasang siklus grid berikutnya. Mencegah robot langsung memasang order tepat saat volatilitas pasca-close masih liar.',
        metric: `Jeda ${config.cooldownSeconds} detik antar siklus baru`,
      };
    case 'guard_overview':
      return {
        title: 'Filter Proteksi',
        badge: `${ctx.activeGuardsCount}/4 Aktif`,
        summary:
          'Lapisan pengaman yang menahan pemasangan grid baru saat berita besar, kenaikan margin broker (HMR), spread melebar, atau pasar bergerak sideways tanpa arah.',
        metric:
          ctx.activeGuardsCount > 0
            ? `${ctx.activeGuardsCount} dari 4 proteksi aktif menjaga robot`
            : 'Semua proteksi nonaktif — robot deploy tanpa filter',
      };
    case 'filter_news':
      return {
        title: 'Filter News Ekonomi',
        badge: config.newsFilterEnabled ? (config.newsImpactScope === 'high' ? 'High' : 'Med+High') : 'OFF',
        summary:
          config.newsFilterEnabled
            ? `Jeda pemasangan grid baru dan batalkan pending order belum terisi selama jendela -${config.newsBeforeMinutes} menit hingga +${config.newsAfterMinutes} menit di sekitar berita berdampak.`
            : 'Filter berita mati. Robot tetap memasang dan mempertahankan pending order meski ada rilis NFP, CPI, atau suku bunga.',
        metric: config.newsFilterEnabled
          ? `Cakupan ${config.newsImpactScope === 'high' ? 'High Only' : 'Med & High'} · Jendela -${config.newsBeforeMinutes}m / +${config.newsAfterMinutes}m`
          : 'Tidak memblokir jadwal berita',
      };
    case 'filter_hmr':
      return {
        title: 'Filter HMR Broker',
        badge: config.hmrFilterEnabled
          ? config.hmrGuardMode === 'active_only'
            ? 'Aktif'
            : 'Aktif & -15m'
          : 'OFF',
        summary:
          config.hmrFilterEnabled
            ? 'Menahan deploy grid ketika broker menaikkan syarat margin (High Margin Requirement), agar akun tidak cepat terkena margin call akibat tumpukan layer.'
            : 'Robot tidak memeriksa status High Margin Requirement sebelum memasang tumpukan pending order.',
        metric: config.hmrFilterEnabled
          ? config.hmrGuardMode === 'active_only'
            ? 'Blokir saat periode HMR aktif'
            : 'Blokir sejak 15 menit sebelum HMR hingga selesai'
          : 'HMR diabaikan',
      };
    case 'filter_spread':
      return {
        title: 'Filter Spread Live',
        badge: ctx.isLiveSpreadWide ? 'Spread Lebar' : config.spreadFilterEnabled ? 'Aman' : 'OFF',
        summary:
          config.spreadFilterEnabled
            ? `Jika selisih Bid/Ask broker melewati ${ctx.activeMaxSpreadPips.toFixed(1)} pips, robot menahan deploy agar order tidak terkena slippage atau biaya tinggi.`
            : 'Robot tetap memasang order meski spread broker sedang melebar tajam.',
        metric:
          ctx.liveSpreadPips !== null
            ? `Spread live ${ctx.liveSpreadPips.toFixed(1)}p vs batas ${ctx.activeMaxSpreadPips.toFixed(1)}p`
            : `Batas maksimal ${ctx.activeMaxSpreadPips.toFixed(1)}p`,
      };
    case 'filter_sideways':
      return {
        title: 'Filter Sideways / Choppy',
        badge: config.sidewaysFilterEnabled
          ? config.sidewaysSensitivity === 'strict'
            ? 'Ketat'
            : config.sidewaysSensitivity === 'relaxed'
              ? 'Longgar'
              : 'Seimbang'
          : 'OFF',
        summary:
          config.sidewaysFilterEnabled
            ? 'Mendeteksi kondisi pasar datar tanpa momentum tren sehingga robot tidak terjebak bolak-balik menyentuh stop order (whipsaw).'
            : 'Filter sideways mati. Grid tetap dipasang baik saat trending maupun saat konsolidasi sempit.',
        metric: config.sidewaysFilterEnabled
          ? `Sensitivitas ${config.sidewaysSensitivity === 'strict' ? 'Ketat' : config.sidewaysSensitivity === 'relaxed' ? 'Longgar' : 'Seimbang'}`
          : 'Kondisi pasar datar tidak difilter',
      };
  }
}

const HelpIllustration: React.FC<{
  id: StopGridHelpId;
  config: StopGridBotStrategyConfig;
  ctx: StopGridTooltipContext;
}> = ({ id, config, ctx }) => {
  const showBuy = config.directionMode === 'buy_only' || config.directionMode === 'straddle';
  const showSell = config.directionMode === 'sell_only' || config.directionMode === 'straddle';
  const sideCount = config.directionMode === 'straddle' ? 2 : 1;

  // Reusable palette aligned with MasterFX warm editorial light/dark theme
  const gridBg = 'fill-[#efe9dc]/75 dark:fill-[#1f1b17]';
  const axisLine = 'stroke-[#d2c8b6] dark:stroke-[#3a332b]';
  const inkText = 'fill-[#544d42] dark:fill-[#cfc7b8]';
  const mutedText = 'fill-[#7c7467] dark:fill-[#9c9488]';

  if (id === 'pair_direction' || id === 'live_ladder') {
    const visibleLayers = Math.min(config.layerCount, 5);
    const midY = 48;
    const startGap = clamp(8 + config.startOffsetPips * 0.25, 8, 16);
    const stepGap = clamp(5 + config.layerStepPips * 0.25, 5, 8);
    const buyIndices = Array.from({ length: visibleLayers }, (_, i) => i);
    const sellIndices = Array.from({ length: visibleLayers }, (_, i) => i);

    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        {/* Center live price */}
        <line x1="14" y1={midY} x2="266" y2={midY} stroke="#ea580c" strokeWidth="1.5" strokeDasharray="4 3" />
        <rect x="14" y={midY - 8} width="54" height="16" rx="4" fill="#ea580c" />
        <text x="41" y={midY + 3} textAnchor="middle" fontSize="8" fontWeight="700" fill="#fff">
          LIVE
        </text>
        <circle cx="150" cy={midY} r="3.5" fill="#ea580c">
          <animate attributeName="cy" values={`${midY};${midY - 5};${midY + 5};${midY}`} dur="3.6s" repeatCount="indefinite" />
        </circle>

        {/* Buy Stop layers above */}
        {showBuy &&
          buyIndices.map((idx) => {
            const y = clamp(midY - startGap - idx * stepGap, 9, midY - 6);
            return (
              <g key={`b_${idx}`} opacity="0.9">
                <line x1="78" y1={y} x2="258" y2={y} stroke="#059669" strokeWidth="1.4" strokeDasharray="3 2">
                  <animate attributeName="opacity" values="0.35;1;0.35" dur="2.2s" begin={`${idx * 0.2}s`} repeatCount="indefinite" />
                </line>
                <circle cx={96 + idx * 14} cy={y} r="2.6" fill="#059669" />
              </g>
            );
          })}
        {showBuy && (
          <text x="260" y="15" textAnchor="end" fontSize="7.5" fontWeight="800" fill="#059669">
            BUY STOP ×{config.layerCount}
          </text>
        )}

        {/* Sell Stop layers below */}
        {showSell &&
          sellIndices.map((idx) => {
            const y = clamp(midY + startGap + idx * stepGap, midY + 6, 87);
            return (
              <g key={`s_${idx}`} opacity="0.9">
                <line x1="78" y1={y} x2="258" y2={y} stroke="#e11d48" strokeWidth="1.4" strokeDasharray="3 2">
                  <animate attributeName="opacity" values="0.35;1;0.35" dur="2.2s" begin={`${idx * 0.2}s`} repeatCount="indefinite" />
                </line>
                <circle cx={96 + idx * 14} cy={y} r="2.6" fill="#e11d48" />
              </g>
            );
          })}
        {showSell && (
          <text x="260" y="88" textAnchor="end" fontSize="7.5" fontWeight="800" fill="#e11d48">
            SELL STOP ×{config.layerCount}
          </text>
        )}
      </svg>
    );
  }

  if (id === 'grid_profile') {
    const offW = clamp(config.startOffsetPips * 1.4, 10, 44);
    const stepW = clamp(config.layerStepPips * 1.8, 8, 36);
    const slW = config.initialSlPips > 0 ? clamp(config.initialSlPips * 1.2, 12, 54) : 0;
    const tpW = config.takeProfitPips > 0 ? clamp(config.takeProfitPips * 0.35, 18, 92) : 92;
    const entryX = 112;
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <line x1="16" y1="54" x2="264" y2="54" className={axisLine} strokeWidth="1" />
        {/* SL bar */}
        {slW > 0 ? (
          <rect x={entryX - slW} y="38" width={slW} height="12" rx="3" fill="#e11d48" fillOpacity="0.82">
            <animate attributeName="fill-opacity" values="0.65;0.95;0.65" dur="2.4s" repeatCount="indefinite" />
          </rect>
        ) : (
          <rect x="52" y="38" width="52" height="12" rx="3" fill="none" stroke="#d97706" strokeDasharray="3 2" />
        )}
        {/* TP bar */}
        <rect x={entryX} y="38" width={tpW} height="12" rx="3" fill="#059669" fillOpacity="0.82">
          <animate attributeName="width" values={`${tpW * 0.85};${tpW};${tpW * 0.85}`} dur="2.8s" repeatCount="indefinite" />
        </rect>
        {/* Entry marker */}
        <line x1={entryX} y1="24" x2={entryX} y2="66" stroke="#121110" className="dark:stroke-[#f5f2eb]" strokeWidth="1.5" />
        {/* Offset & step mini markers below */}
        <rect x="24" y="68" width={offW} height="8" rx="2" fill="#ea580c" />
        <rect x={28 + offW} y="68" width={stepW} height="8" rx="2" fill="#ea580c" fillOpacity="0.65" />
        <rect x={32 + offW + stepW} y="68" width={stepW} height="8" rx="2" fill="#ea580c" fillOpacity="0.4" />
        <text x="16" y="20" fontSize="8" fontWeight="700" className={inkText}>
          PROPORSI SL / TP
        </text>
        <text x={entryX - slW / 2} y="33" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#e11d48">
          {config.initialSlPips > 0 ? `-${config.initialSlPips}p` : 'SL OFF'}
        </text>
        <text x={entryX + tpW / 2} y="33" textAnchor="middle" fontSize="7.5" fontWeight="700" fill="#059669">
          {config.takeProfitPips > 0 ? `+${config.takeProfitPips}p` : 'TRAIL'}
        </text>
        <text x="24" y="88" fontSize="7.5" fontWeight="700" className={mutedText}>
          Offset {config.startOffsetPips}p · Step {config.layerStepPips}p · {config.layerCount}L
        </text>
      </svg>
    );
  }

  if (id === 'lot_size') {
    const blockCount = clamp(config.layerCount * sideCount, 1, 10);
    const barHeight = clamp(12 + Math.log10(config.lotSize * 100 + 1) * 18, 14, 52);
    const barW = clamp((210 - (blockCount - 1) * 5) / blockCount, 12, 34);
    const totalW = blockCount * barW + (blockCount - 1) * 5;
    const startX = (280 - totalW) / 2;

    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <text x="16" y="18" fontSize="8" fontWeight="700" className={inkText}>
          EKSPOSUR {blockCount} ORDER × {config.lotSize.toFixed(2)} LOT
        </text>
        <text x="264" y="18" textAnchor="end" fontSize="8.5" fontWeight="800" fill="#ea580c">
          {(config.lotSize * blockCount).toFixed(2)} LOT
        </text>
        {Array.from({ length: blockCount }, (_, i) => (
          <rect
            key={i}
            x={startX + i * (barW + 5)}
            y={76 - barHeight}
            width={barW}
            height={barHeight}
            rx="4"
            fill={config.directionMode === 'sell_only' ? '#e11d48' : i % 2 === 1 && config.directionMode === 'straddle' ? '#e11d48' : '#059669'}
          >
            <animate
              attributeName="height"
              values={`${barHeight * 0.55};${barHeight};${barHeight * 0.85};${barHeight}`}
              dur="2.4s"
              begin={`${i * 0.14}s`}
              repeatCount="indefinite"
            />
            <animate
              attributeName="y"
              values={`${76 - barHeight * 0.55};${76 - barHeight};${76 - barHeight * 0.85};${76 - barHeight}`}
              dur="2.4s"
              begin={`${i * 0.14}s`}
              repeatCount="indefinite"
            />
          </rect>
        ))}
        <line x1="20" y1="77" x2="260" y2="77" className={axisLine} strokeWidth="1" />
      </svg>
    );
  }

  if (id === 'layer_count') {
    const count = clamp(config.layerCount, 1, 10);
    const barGap = 4;
    const stepH = clamp(54 / count, 4, 14);
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <text x="16" y="18" fontSize="8" fontWeight="700" className={inkText}>
          TUMPUKAN ORDER ({count} LAYER{sideCount === 2 ? ' × 2 SISI' : ''})
        </text>
        <text x="264" y="18" textAnchor="end" fontSize="8.5" fontWeight="800" fill="#ea580c">
          {count * sideCount} ORDER
        </text>
        {Array.from({ length: count }, (_, i) => {
          const w = 44 + (i + 1) * (150 / count);
          const y = 76 - i * (stepH + barGap * 0.3);
          return (
            <g key={i}>
              <rect x="28" y={y - stepH * 0.72} width={w} height={Math.max(3, stepH * 0.68)} rx="2" fill="#ea580c" fillOpacity={0.35 + (i / count) * 0.6}>
                <animate attributeName="opacity" values="0.3;1;0.3" dur="2.6s" begin={`${i * 0.16}s`} repeatCount="indefinite" />
              </rect>
              {count <= 6 && (
                <text x={32 + w} y={y} fontSize="7" fontWeight="700" className={mutedText}>
                  #{i + 1}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    );
  }

  if (id === 'start_offset') {
    const gapPx = clamp(24 + config.startOffsetPips * 1.15, 24, 150);
    const liveX = 54;
    const firstX = liveX + gapPx;
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <line x1={liveX} y1="18" x2={liveX} y2="78" stroke="#ea580c" strokeWidth="2" />
        <text x={liveX} y="14" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#ea580c">
          HARGA LIVE
        </text>
        {/* Animated moving distance pulse */}
        <line x1={liveX} y1="48" x2={firstX} y2="48" stroke="#ea580c" strokeWidth="1.8" strokeDasharray="4 3" />
        <circle cx={liveX} cy="48" r="3.5" fill="#ea580c">
          <animate attributeName="cx" values={`${liveX};${firstX};${liveX}`} dur="2.5s" repeatCount="indefinite" />
        </circle>
        {/* Layer #1 & #2 */}
        <rect x={firstX} y="30" width="16" height="36" rx="4" fill="#059669" />
        <text x={firstX + 8} y="25" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#059669">
          #1
        </text>
        {firstX + 42 < 266 && (
          <rect x={firstX + 26} y="34" width="12" height="28" rx="3" fill="#059669" fillOpacity="0.45" />
        )}
        <rect x={(liveX + firstX) / 2 - 22} y="58" width="44" height="16" rx="4" fill="#121110" className="dark:fill-[#f5f2eb]" />
        <text x={(liveX + firstX) / 2} y="69" textAnchor="middle" fontSize="8" fontWeight="800" fill="#faf7ef" className="dark:fill-[#121110]">
          +{config.startOffsetPips}p
        </text>
      </svg>
    );
  }

  if (id === 'layer_step') {
    const stepPx = clamp(24 + config.layerStepPips * 1.4, 24, 62);
    const x1 = 44;
    const x2 = x1 + stepPx;
    const x3 = x2 + stepPx;
    const x4 = x3 + stepPx;
    const positions = [x1, x2, x3, x4].filter((x) => x <= 252);
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <line x1="20" y1="54" x2="260" y2="54" className={axisLine} strokeWidth="1.2" />
        {positions.map((x, idx) => (
          <g key={idx}>
            <rect x={x - 7} y="30" width="14" height="36" rx="3.5" fill="#059669" fillOpacity={0.5 + idx * 0.16}>
              <animate attributeName="y" values="34;26;34" dur="2.1s" begin={`${idx * 0.25}s`} repeatCount="indefinite" />
            </rect>
            <text x={x} y="22" textAnchor="middle" fontSize="7.5" fontWeight="800" className={inkText}>
              #{idx + 1}
            </text>
            {idx < positions.length - 1 && (
              <>
                <line x1={x + 8} y1="74" x2={positions[idx + 1] - 8} y2="74" stroke="#ea580c" strokeWidth="1.6" />
                <text x={(x + positions[idx + 1]) / 2} y="85" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#ea580c">
                  {config.layerStepPips}p
                </text>
              </>
            )}
          </g>
        ))}
      </svg>
    );
  }

  if (id === 'initial_sl') {
    const active = config.initialSlPips > 0;
    const slDrop = clamp(16 + config.initialSlPips * 0.35, 16, 40);
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <line x1="20" y1="30" x2="260" y2="30" stroke="#121110" className="dark:stroke-[#f5f2eb]" strokeWidth="1.4" strokeDasharray="3 2" />
        <text x="22" y="24" fontSize="7.5" fontWeight="800" className={inkText}>
          ENTRY
        </text>
        {active ? (
          <>
            <rect x="20" y="30" width="240" height={slDrop} fill="#e11d48" fillOpacity="0.14" />
            <line x1="20" y1={30 + slDrop} x2="260" y2={30 + slDrop} stroke="#e11d48" strokeWidth="2" />
            <text x="258" y={27 + slDrop} textAnchor="end" fontSize="8" fontWeight="800" fill="#e11d48">
              SL -{config.initialSlPips}p
            </text>
            <path d={`M 30 30 Q 85 18 125 36 T 190 ${28 + slDrop}`} fill="none" stroke="#ea580c" strokeWidth="2.2" />
            <circle cx="190" cy={28 + slDrop} r="4" fill="#e11d48">
              <animate attributeName="r" values="3;6;3" dur="1.8s" repeatCount="indefinite" />
            </circle>
            <text x="22" y="88" fontSize="7.5" fontWeight="700" className={mutedText}>
              Maks risiko 1 sisi: {config.layerCount} × {config.initialSlPips}p = {config.layerCount * config.initialSlPips}p
            </text>
          </>
        ) : (
          <>
            <rect x="24" y="42" width="232" height="32" rx="6" fill="#d97706" fillOpacity="0.15" stroke="#d97706" strokeDasharray="4 3" />
            <text x="140" y="61" textAnchor="middle" fontSize="9.5" fontWeight="800" fill="#b45309">
              INITIAL SL NONAKTIF (0p)
            </text>
          </>
        )}
      </svg>
    );
  }

  if (id === 'take_profit') {
    const active = config.takeProfitPips > 0;
    const tpRise = clamp(24 + config.takeProfitPips * 0.14, 24, 48);
    const entryY = 72;
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <line x1="20" y1={entryY} x2="260" y2={entryY} stroke="#121110" className="dark:stroke-[#f5f2eb]" strokeWidth="1.4" strokeDasharray="3 2" />
        <text x="22" y="84" fontSize="7.5" fontWeight="800" className={inkText}>
          ENTRY
        </text>
        {active ? (
          <>
            <rect x="20" y={entryY - tpRise} width="240" height={tpRise} fill="#059669" fillOpacity="0.14" />
            <line x1="20" y1={entryY - tpRise} x2="260" y2={entryY - tpRise} stroke="#059669" strokeWidth="2" />
            <text x="258" y={entryY - tpRise - 5} textAnchor="end" fontSize="8" fontWeight="800" fill="#059669">
              TP +{config.takeProfitPips}p
            </text>
            <path d={`M 26 ${entryY} Q 90 ${entryY - tpRise * 0.35} 145 ${entryY - tpRise * 0.72} T 215 ${entryY - tpRise}`} fill="none" stroke="#059669" strokeWidth="2.4" />
            <circle cx="215" cy={entryY - tpRise} r="4.2" fill="#059669">
              <animate attributeName="r" values="3.5;6.5;3.5" dur="1.8s" repeatCount="indefinite" />
            </circle>
          </>
        ) : (
          <>
            <path d="M 24 72 Q 80 56 125 46 T 205 26 T 256 14" fill="none" stroke="#059669" strokeWidth="2.4" strokeDasharray="5 3">
              <animate attributeName="stroke-dashoffset" from="16" to="0" dur="1.2s" repeatCount="indefinite" />
            </path>
            <text x="256" y="42" textAnchor="end" fontSize="8.5" fontWeight="800" fill="#059669">
              TP TERBUKA → IKUT TRAILING
            </text>
          </>
        )}
      </svg>
    );
  }

  if (id === 'mt_execution') {
    const color = ctx.canExecute ? '#059669' : ctx.isMtConnected ? '#d97706' : '#716d66';
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <rect x="18" y="30" width="66" height="36" rx="8" fill="#ea580c" />
        <text x="51" y="46" textAnchor="middle" fontSize="8" fontWeight="800" fill="#fff">
          ROBOT
        </text>
        <text x="51" y="57" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#ffedd5">
          VPS / APP
        </text>

        <line x1="88" y1="48" x2="188" y2="48" stroke={color} strokeWidth="2" strokeDasharray="4 3" />
        {ctx.canExecute && (
          <circle cx="94" cy="48" r="4" fill={color}>
            <animate attributeName="cx" values="92;186" dur="1.6s" repeatCount="indefinite" />
          </circle>
        )}

        <rect x="192" y="30" width="70" height="36" rx="8" fill={color} />
        <text x="227" y="46" textAnchor="middle" fontSize="8" fontWeight="800" fill="#fff">
          MT4 / MT5
        </text>
        <text x="227" y="57" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="#f5f5f4">
          {ctx.canExecute ? `${ctx.openCount}O / ${ctx.pendingCount}P` : ctx.isMtConnected ? 'READ-ONLY' : 'OFFLINE'}
        </text>
      </svg>
    );
  }

  if (id === 'breakeven' || id === 'be_trigger' || id === 'be_lock') {
    const entryY = 58;
    const trigY = clamp(entryY - 12 - config.breakevenTriggerPips * 0.25, 16, 44);
    const lockY = config.breakevenLockPips > 0 ? clamp(entryY - 4 - config.breakevenLockPips * 0.22, trigY + 6, entryY - 4) : entryY;

    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        {/* Entry line */}
        <line x1="18" y1={entryY} x2="262" y2={entryY} className={axisLine} strokeWidth="1.2" strokeDasharray="3 2" />
        <text x="20" y={entryY + 11} fontSize="7" fontWeight="700" className={mutedText}>
          ENTRY
        </text>
        {/* Trigger line */}
        <line x1="18" y1={trigY} x2="262" y2={trigY} stroke="#ea580c" strokeWidth="1.3" strokeDasharray="4 3" />
        <text x="260" y={trigY - 4} textAnchor="end" fontSize="7.5" fontWeight="800" fill="#ea580c">
          TRIGGER +{config.breakevenTriggerPips}p
        </text>
        {/* Price climbing */}
        <path d={`M 22 ${entryY} Q 80 ${entryY - 6} 122 ${trigY} T 212 ${trigY - 6} L 254 ${trigY - 2}`} fill="none" stroke="#121110" className="dark:stroke-[#f5f2eb]" strokeWidth="2.2" />
        {/* SL snapping from bottom to locked profit */}
        <line x1="122" y1={lockY} x2="258" y2={lockY} stroke="#059669" strokeWidth="2.4" opacity={config.breakevenEnabled ? 1 : 0.35}>
          <animate attributeName="opacity" values="0.35;1;1" dur="2.5s" repeatCount="indefinite" />
        </line>
        <line x1="22" y1="80" x2="122" y2="80" stroke="#e11d48" strokeWidth="2" />
        <line x1="122" y1="80" x2="122" y2={lockY} stroke="#059669" strokeWidth="1.6" strokeDasharray="2 2" />
        <circle cx="122" cy={trigY} r="4" fill="#ea580c">
          <animate attributeName="r" values="3;6;3" dur="1.8s" repeatCount="indefinite" />
        </circle>
        <text x="260" y={lockY + 11} textAnchor="end" fontSize="7.5" fontWeight="800" fill="#059669">
          {config.breakevenLockPips > 0 ? `KUNCI +${config.breakevenLockPips}p` : 'KUNCI 0p (BE)'}
        </text>
      </svg>
    );
  }

  if (id === 'trailing' || id === 'trail_start' || id === 'trail_distance' || id === 'trail_step') {
    const firstLock = config.trailingStartPips - config.trailingDistancePips;
    const distPx = clamp(10 + config.trailingDistancePips * 0.25, 10, 26);
    const stepShift = clamp(4 + config.trailingStepPips * 0.6, 4, 14);
    const s1 = clamp(56 - stepShift * 0.4, 38, 60);
    const s2 = clamp(s1 - stepShift * 0.7, 28, 52);
    const s3 = clamp(s2 - stepShift * 0.7, 20, 44);

    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <line x1="18" y1="74" x2="262" y2="74" className={axisLine} strokeWidth="1" strokeDasharray="3 2" />
        {/* Price wave: climbs, pulls back, climbs higher */}
        <path
          d={`M 20 72 L 66 48 L 106 38 L 138 46 L 176 26 L 210 34 L 254 16`}
          fill="none"
          stroke="#121110"
          className="dark:stroke-[#f5f2eb]"
          strokeWidth="2.2"
        />
        {/* One-way ratchet SL staircase */}
        <path
          d={`M 20 84 L 78 84 L 78 ${s1} L 138 ${s1} L 138 ${s2} L 194 ${s2} L 194 ${s3} L 254 ${s3}`}
          fill="none"
          stroke="#059669"
          strokeWidth="2.4"
          strokeLinejoin="round"
        >
          <animate attributeName="opacity" values="0.5;1;1" dur="2.6s" repeatCount="indefinite" />
        </path>
        {/* Distance bracket near peak */}
        <line x1="176" y1="26" x2="176" y2={Math.min(72, 26 + distPx)} stroke="#ea580c" strokeWidth="1.5" strokeDasharray="2 2" />
        <circle cx="176" cy="26" r="3.5" fill="#ea580c">
          <animate attributeName="r" values="2.5;5;2.5" dur="1.8s" repeatCount="indefinite" />
        </circle>
        <text x="16" y="18" fontSize="7.5" fontWeight="800" fill="#059669">
          SL HANYA NAIK · STEP {config.trailingStepPips}p
        </text>
        <text x="262" y="88" textAnchor="end" fontSize="7.5" fontWeight="700" fill={firstLock >= 0 ? '#059669' : '#d97706'}>
          Start +{config.trailingStartPips}p · Jarak {config.trailingDistancePips}p ({firstLock >= 0 ? `+${firstLock}p` : `${firstLock}p`})
        </text>
      </svg>
    );
  }

  if (id === 'oco_cancel') {
    const cancelOn = config.cancelOppositeOnFill;
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <line x1="20" y1="48" x2="260" y2="48" className={axisLine} strokeWidth="1" strokeDasharray="3 2" />
        {/* Buy side filled */}
        <rect x="24" y="18" width="96" height="20" rx="5" fill="#059669" />
        <text x="72" y="31" textAnchor="middle" fontSize="8" fontWeight="800" fill="#fff">
          BUY STOP TERISI
        </text>
        <circle cx="134" cy="28" r="4" fill="#059669">
          <animate attributeName="r" values="3;6;3" dur="1.6s" repeatCount="indefinite" />
        </circle>
        {/* Opposite sell side */}
        <rect x="24" y="58" width="96" height="20" rx="5" fill="#e11d48" fillOpacity={cancelOn ? '0.28' : '0.9'}>
          {cancelOn && <animate attributeName="fill-opacity" values="0.85;0.22;0.22" dur="2.4s" repeatCount="indefinite" />}
        </rect>
        <text x="72" y="71" textAnchor="middle" fontSize="8" fontWeight="800" fill={cancelOn ? '#be123c' : '#fff'}>
          {cancelOn ? 'SELL DIBATALKAN' : 'SELL TETAP AKTIF'}
        </text>
        {cancelOn && (
          <path d="M 134 32 Q 160 48 124 68" fill="none" stroke="#ea580c" strokeWidth="1.8" strokeDasharray="3 2" />
        )}
        <text x="260" y="69" textAnchor="end" fontSize="7.5" fontWeight="800" fill={cancelOn ? '#059669' : '#d97706'}>
          {cancelOn ? 'OCO AKTIF' : 'OCO MATI'}
        </text>
      </svg>
    );
  }

  if (id === 'auto_restart') {
    const on = config.autoRestartAfterClose;
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        {on ? (
          <>
            {[
              { x: 24, label: 'DEPLOY' },
              { x: 96, label: 'FILL' },
              { x: 162, label: 'CLOSE' },
              { x: 224, label: `${config.cooldownSeconds}s` },
            ].map((node, idx) => (
              <g key={node.label}>
                <rect x={node.x} y="30" width="46" height="24" rx="6" fill={idx === 3 ? '#ea580c' : '#059669'} fillOpacity={0.85} />
                <text x={node.x + 23} y="45" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#fff">
                  {node.label}
                </text>
              </g>
            ))}
            <path d="M 247 56 Q 247 76 140 76 Q 47 76 47 56" fill="none" stroke="#ea580c" strokeWidth="1.8" strokeDasharray="4 3">
              <animate attributeName="stroke-dashoffset" from="16" to="0" dur="1.4s" repeatCount="indefinite" />
            </path>
            <text x="140" y="88" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#ea580c">
              ULANG OTOMATIS SETELAH TUTUP
            </text>
          </>
        ) : (
          <>
            <rect x="30" y="34" width="66" height="26" rx="6" fill="#059669" />
            <text x="63" y="50" textAnchor="middle" fontSize="8" fontWeight="800" fill="#fff">
              1 SIKLUS
            </text>
            <line x1="100" y1="47" x2="176" y2="47" stroke="#716d66" strokeWidth="2" strokeDasharray="4 3" />
            <rect x="180" y="34" width="70" height="26" rx="6" fill="#716d66" />
            <text x="215" y="50" textAnchor="middle" fontSize="8" fontWeight="800" fill="#fff">
              BERHENTI
            </text>
          </>
        )}
      </svg>
    );
  }

  if (id === 'cooldown') {
    const dur = clamp(config.cooldownSeconds / 15, 2, 7);
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <circle cx="84" cy="48" r="28" fill="none" stroke="#d8cfbe" className="dark:stroke-[#3a332b]" strokeWidth="6" />
        <circle
          cx="84"
          cy="48"
          r="28"
          fill="none"
          stroke="#ea580c"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray="176"
          transform="rotate(-90 84 48)"
        >
          <animate attributeName="stroke-dashoffset" values="176;0" dur={`${dur}s`} repeatCount="indefinite" />
        </circle>
        <text x="84" y="52" textAnchor="middle" fontSize="11" fontWeight="800" fill="#ea580c">
          {config.cooldownSeconds}s
        </text>
        <text x="136" y="42" fontSize="9" fontWeight="800" className={inkText}>
          JEDA AMAN ANTAR SIKLUS
        </text>
        <text x="136" y="58" fontSize="7.5" fontWeight="600" className={mutedText}>
          Grid baru menunggu {config.cooldownSeconds} detik
        </text>
      </svg>
    );
  }

  if (id === 'guard_overview') {
    const guards = [
      { label: 'NEWS', on: config.newsFilterEnabled },
      { label: 'HMR', on: config.hmrFilterEnabled },
      { label: 'SPREAD', on: config.spreadFilterEnabled },
      { label: 'SIDEWAYS', on: config.sidewaysFilterEnabled },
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
    const winW = clamp(44 + (config.newsBeforeMinutes + config.newsAfterMinutes) * 0.85, 52, 180);
    const leftX = 140 - winW / 2;
    return (
      <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
        <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
        <rect x={leftX} y="16" width={winW} height="62" rx="6" fill="#d97706" fillOpacity={config.newsFilterEnabled ? 0.18 : 0.06} stroke="#d97706" strokeDasharray="3 2" />
        <line x1="18" y1="60" x2="262" y2="60" className={axisLine} strokeWidth="1.2" />
        {/* News spike */}
        <path d="M 118 60 L 132 54 L 140 20 L 148 72 L 158 58 L 166 60" fill="none" stroke="#e11d48" strokeWidth="2.4">
          <animate attributeName="opacity" values="0.5;1;0.5" dur="1.6s" repeatCount="indefinite" />
        </path>
        <text x={leftX + 4} y="27" fontSize="7" fontWeight="800" fill="#b45309">
          -{config.newsBeforeMinutes}m
        </text>
        <text x={leftX + winW - 4} y="27" textAnchor="end" fontSize="7" fontWeight="800" fill="#b45309">
          +{config.newsAfterMinutes}m
        </text>
        <text x="140" y="88" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#b45309">
          {config.newsFilterEnabled ? 'JEDA & BATAL PENDING SAAT RILIS BERITA' : 'FILTER BERITA NONAKTIF'}
        </text>
      </svg>
    );
  }

  if (id === 'filter_hmr') {
    const imminent = config.hmrGuardMode === 'active_and_imminent';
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
          Syarat margin naik drastis · Deploy ditahan sementara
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
        {/* Max threshold marker */}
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

  // filter_sideways
  const bandHalf = config.sidewaysSensitivity === 'strict' ? 18 : config.sidewaysSensitivity === 'relaxed' ? 8 : 13;
  return (
    <svg viewBox="0 0 280 96" className="w-full h-[88px] block" aria-hidden="true">
      <rect x="0" y="0" width="280" height="96" rx="10" className={gridBg} />
      {/* Sideways choppy band */}
      <rect x="16" y={50 - bandHalf} width="124" height={bandHalf * 2} rx="4" fill="#e11d48" fillOpacity="0.14" stroke="#e11d48" strokeDasharray="3 2" />
      <path d="M 20 50 L 34 44 L 48 56 L 62 43 L 76 57 L 90 46 L 104 54 L 118 44 L 136 52" fill="none" stroke="#e11d48" strokeWidth="2">
        <animate attributeName="opacity" values="0.5;1;0.5" dur="1.8s" repeatCount="indefinite" />
      </path>
      <text x="78" y="20" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#e11d48">
        SIDEWAYS (BLOKIR)
      </text>

      {/* Clean trend breakout */}
      <path d="M 148 64 L 176 56 L 200 46 L 228 32 L 260 20" fill="none" stroke="#059669" strokeWidth="2.6">
        <animate attributeName="stroke-dashoffset" from="12" to="0" dur="1.4s" repeatCount="indefinite" />
      </path>
      <circle cx="260" cy="20" r="3.8" fill="#059669">
        <animate attributeName="r" values="3;5.5;3" dur="1.6s" repeatCount="indefinite" />
      </circle>
      <text x="206" y="84" textAnchor="middle" fontSize="7.5" fontWeight="800" fill="#059669">
        TREND (BOLEH)
      </text>
    </svg>
  );
};

interface TooltipPanelProps {
  id: StopGridHelpId;
  activeHelpId: StopGridHelpId | null;
  config: StopGridBotStrategyConfig;
  ctx: StopGridTooltipContext;
  onClose: () => void;
  className?: string;
}

export const StopGridTooltipPanel: React.FC<TooltipPanelProps> = ({
  id,
  activeHelpId,
  config,
  ctx,
  onClose,
  className = '',
}) => {
  if (activeHelpId !== id) return null;
  const meta = getHelpMeta(id, config, ctx);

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

      <HelpIllustration id={id} config={config} ctx={ctx} />

      <p className="text-[10.5px] font-sans text-[#544d42] dark:text-[#d0c8ba] leading-relaxed">
        {meta.summary}
      </p>

      <div className="rounded-lg bg-[#f2ece0] dark:bg-[#231f1b] px-2.5 py-1.5 text-[10px] font-mono-num font-bold text-[#c2410c] dark:text-[#fdba74] leading-snug">
        {meta.metric}
      </div>
    </div>
  );
};
