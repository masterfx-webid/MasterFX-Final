import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, CloudOff, Loader2, RotateCcw, X } from 'lucide-react';
import {
  DbSyncStatus,
  getDbSyncStatus,
  subscribeDbSyncStatus,
} from '../services/appMemoryStore';
import {
  flushDirtyUserState,
  resetUnreadableUserStateAndResync,
} from '../services/userStateSync';

/**
 * Lightweight, non-intrusive status badge for automatic MySQL persistence.
 * Positioned neatly above the mobile bottom nav so it never covers the top header or tabs.
 */
export const DbSyncStatusToast: React.FC = () => {
  const [status, setStatus] = useState<DbSyncStatus>(() => getDbSyncStatus());
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);

  useEffect(() => {
    return subscribeDbSyncStatus((next) => {
      setStatus(next);
      if (next.phase === 'idle' || next.phase === 'saved') {
        setDismissedKey(null);
      }
    });
  }, []);

  if (status.phase === 'idle' || status.phase === 'hydrating') {
    return null;
  }

  const dismissToken = `${status.phase}:${status.lastError || ''}`;
  if (
    (status.phase === 'error' || status.phase === 'offline') &&
    dismissedKey === dismissToken
  ) {
    return null;
  }

  const isSaving = status.phase === 'saving';
  const isSaved = status.phase === 'saved';
  const isOffline = status.phase === 'offline';
  const isError = status.phase === 'error';
  const isDecryptBlocked = Boolean(isError && status.decryptBlocked);

  const handleReset = async () => {
    if (isResetting) return;
    setIsResetting(true);
    try {
      await resetUnreadableUserStateAndResync();
    } finally {
      setIsResetting(false);
    }
  };

  if (isSaving || isSaved) {
    return (
      <div
        role="status"
        aria-live="polite"
        className={`fixed bottom-[calc(78px+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 z-[9990] pointer-events-none flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold shadow-sm border backdrop-blur-md whitespace-nowrap ${
          isSaved
            ? 'bg-emerald-50/95 dark:bg-emerald-950/90 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
            : 'bg-white/95 dark:bg-[#1e222d]/95 text-[#131722] dark:text-[#e5e5e5] border-neutral-200 dark:border-[#2a2e39]'
        }`}
      >
        {isSaving && <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-[#ea580c]" />}
        {isSaved && <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />}
        <span>{isSaving ? 'Menyimpan...' : 'Tersimpan'}</span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-[calc(78px+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 z-[9990] pointer-events-auto w-[calc(100vw-24px)] max-w-[380px] rounded-xl px-3 py-2.5 shadow-md border backdrop-blur-md ${
        isError
          ? 'bg-red-50/95 dark:bg-red-950/95 text-red-800 dark:text-red-200 border-red-200 dark:border-red-800/70'
          : 'bg-amber-50/95 dark:bg-amber-950/95 text-amber-900 dark:text-amber-200 border-amber-200 dark:border-amber-800/70'
      }`}
    >
      <div className="flex items-start gap-2">
        {isOffline ? (
          <CloudOff className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        ) : (
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
        )}
        <div className="flex-1 min-w-0 text-[11px] leading-snug">
          <div className="font-semibold">
            {isOffline
              ? `Koneksi terputus (${status.pendingCount} perubahan tertunda)`
              : isDecryptBlocked
                ? 'Data akun lama tidak terbaca'
                : status.lastError || 'Gagal menyimpan ke database'}
          </div>
          {isDecryptBlocked && (
            <div className="mt-0.5 opacity-85">
              Kunci enkripsi sebelumnya berubah. Reset sinkronisasi agar penyimpanan permanen aktif kembali.
            </div>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {isDecryptBlocked ? (
              <button
                type="button"
                disabled={isResetting}
                onClick={() => void handleReset()}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#ea580c] hover:bg-[#c2410c] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-60"
              >
                {isResetting ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <RotateCcw className="w-3 h-3" />
                )}
                <span>{isResetting ? 'Mereset...' : 'Reset & Aktifkan'}</span>
              </button>
            ) : (
              status.pendingCount > 0 && (
                <button
                  type="button"
                  onClick={() => void flushDirtyUserState()}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 text-[11px] font-semibold cursor-pointer"
                >
                  Coba lagi
                </button>
              )
            )}
          </div>
        </div>
        <button
          type="button"
          aria-label="Tutup pemberitahuan"
          onClick={() => setDismissedKey(dismissToken)}
          className="p-0.5 rounded-md opacity-70 hover:opacity-100 cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
