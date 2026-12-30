import React from 'react';
import { Check, Loader2, Send, WifiOff } from 'lucide-react';

export type VpsFieldSyncState = 'synced' | 'unsynced' | 'sending' | 'offline';

export interface VpsSettingSyncIndicatorProps {
  state: VpsFieldSyncState;
  onSend?: () => void;
  compact?: boolean;
  label?: string;
  className?: string;
}

export const VpsSettingSyncIndicator: React.FC<VpsSettingSyncIndicatorProps> = ({
  state,
  onSend,
  compact = false,
  label,
  className = '',
}) => {
  if (state === 'offline') return null;

  if (state === 'sending') {
    return (
      <span
        role="status"
        aria-label={label ? `Mengirim ${label} ke VPS` : 'Mengirim ke VPS'}
        title="Mengirim ke VPS..."
        className={`inline-flex items-center justify-center shrink-0 rounded-full border border-[#ea580c]/30 bg-[#ea580c]/10 text-[#c2410c] dark:border-[#fb923c]/35 dark:bg-[#fb923c]/15 dark:text-[#fb923c] ${
          compact ? 'w-[18px] h-[18px]' : 'h-[19px] px-1.5 gap-1 text-[9.5px] font-mono-num font-bold'
        } ${className}`}
      >
        <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0" />
        {!compact && <span className="leading-none">Kirim...</span>}
      </span>
    );
  }

  if (state === 'synced') {
    return (
      <span
        aria-label={label ? `${label} terkirim ke VPS` : 'Terkirim ke VPS'}
        title="Terkirim ke VPS"
        className={`inline-flex items-center justify-center shrink-0 rounded-full bg-[#059669]/12 text-[#059669] dark:bg-[#34d399]/18 dark:text-[#34d399] ${
          compact ? 'w-[16px] h-[16px]' : 'w-[18px] h-[18px]'
        } ${className}`}
      >
        <Check className={`${compact ? 'w-2.5 h-2.5' : 'w-3 h-3'} stroke-[2.75]`} />
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onSend?.();
      }}
      aria-label={label ? `Kirim ${label} ke VPS` : 'Kirim ke VPS'}
      title="Belum terkirim ke VPS — ketuk untuk mengirim"
      className={`inline-flex items-center justify-center shrink-0 rounded-full border border-[#ea580c]/40 bg-[#ea580c]/10 hover:bg-[#ea580c] text-[#c2410c] hover:text-white dark:border-[#fb923c]/40 dark:bg-[#fb923c]/15 dark:text-[#fb923c] dark:hover:bg-[#ea580c] dark:hover:text-white cursor-pointer transition-colors active:scale-95 ${
        compact
          ? 'w-[18px] h-[18px]'
          : 'h-[19px] px-1.5 gap-0.5 text-[9.5px] font-mono-num font-bold leading-none whitespace-nowrap'
      } ${className}`}
    >
      <Send className="w-2.5 h-2.5 shrink-0" />
      {!compact && <span>Kirim</span>}
    </button>
  );
};

export interface VpsStrategySyncSummaryBarProps {
  isVpsConnected: boolean;
  isVpsReachable: boolean;
  isSending: boolean;
  unsyncedCount: number;
  totalCount: number;
  error?: string | null;
  onSendAll: () => void;
  onOpenVpsSettings?: () => void;
}

export const VpsStrategySyncSummaryBar: React.FC<VpsStrategySyncSummaryBarProps> = ({
  isVpsConnected,
  isVpsReachable,
  isSending,
  unsyncedCount,
  totalCount,
  error,
  onSendAll,
  onOpenVpsSettings,
}) => {
  if (!isVpsConnected) {
    return (
      <div className="fintech-subcard rounded-xl px-3 py-2.5 flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-6 h-6 rounded-full bg-[#737373]/12 text-[#737373] dark:text-[#8a8a8a] flex items-center justify-center shrink-0">
            <WifiOff className="w-3.5 h-3.5" />
          </span>
          <span className="text-[10.5px] font-sans font-medium text-[#525252] dark:text-[#b2b5be] leading-snug">
            Hubungkan VPS agar pengaturan dikirim &amp; dieksekusi 24/7.
          </span>
        </div>
        {onOpenVpsSettings && (
          <button
            type="button"
            onClick={onOpenVpsSettings}
            className="h-7 px-2.5 rounded-lg border border-[#ea580c]/35 bg-[#ea580c]/10 hover:bg-[#ea580c] text-[#c2410c] hover:text-white dark:text-[#fb923c] text-[10px] font-mono-num font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            Hubungkan
          </button>
        )}
      </div>
    );
  }

  if (isSending) {
    return (
      <div className="rounded-xl border border-[#ea580c]/25 bg-[#ea580c]/8 dark:bg-[#fb923c]/10 px-3 py-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#ea580c] dark:text-[#fb923c] shrink-0" />
          <span className="text-[11px] font-sans font-semibold text-[#c2410c] dark:text-[#fb923c] truncate">
            Mengirim pengaturan ke VPS...
          </span>
        </div>
        <span className="text-[10px] font-mono-num font-bold text-[#c2410c] dark:text-[#fb923c] tabular-nums shrink-0">
          {Math.max(0, totalCount - unsyncedCount)}/{totalCount}
        </span>
      </div>
    );
  }

  if (unsyncedCount === 0 && isVpsReachable) {
    return (
      <div className="rounded-xl border border-[#059669]/25 bg-[#059669]/8 dark:bg-[#34d399]/10 px-3 py-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-5 h-5 rounded-full bg-[#059669]/15 dark:bg-[#34d399]/20 text-[#059669] dark:text-[#34d399] flex items-center justify-center shrink-0">
            <Check className="w-3 h-3 stroke-[2.75]" />
          </span>
          <span className="text-[11px] font-sans font-semibold text-[#047857] dark:text-[#34d399] truncate">
            Semua pengaturan terkirim ke VPS
          </span>
        </div>
        <span className="text-[10px] font-mono-num font-bold text-[#047857] dark:text-[#34d399] tabular-nums shrink-0">
          {totalCount}/{totalCount}
        </span>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#ea580c]/30 bg-[#ea580c]/8 dark:bg-[#fb923c]/10 px-3 py-2 flex items-center justify-between gap-2.5">
      <div className="flex flex-col min-w-0">
        <span className="text-[11px] font-sans font-bold text-[#c2410c] dark:text-[#fb923c] leading-snug">
          {!isVpsReachable
            ? 'Menunggu konfirmasi VPS'
            : `${unsyncedCount} pengaturan belum terkirim`}
        </span>
        {error ? (
          <span className="text-[10px] font-sans text-[#e11d48] dark:text-[#fb7185] leading-snug truncate">
            {error}
          </span>
        ) : (
          <span className="text-[10px] font-sans text-[#737373] dark:text-[#8a8a8a] leading-snug">
            Ketuk Kirim Semua untuk sinkronisasi instan ke VPS.
          </span>
        )}
      </div>
      <button
        type="button"
        id="btn_send_all_strategy_vps"
        onClick={onSendAll}
        className="h-8 px-3 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-white flex items-center gap-1.5 text-[10.5px] font-mono-num font-bold whitespace-nowrap shrink-0 cursor-pointer transition-colors active:scale-95"
      >
        <Send className="w-3 h-3 shrink-0" />
        <span>Kirim Semua</span>
      </button>
    </div>
  );
};
