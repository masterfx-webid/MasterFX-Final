import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, CloudOff, Loader2 } from 'lucide-react';
import {
  DbSyncStatus,
  getDbSyncStatus,
  subscribeDbSyncStatus,
} from '../services/appMemoryStore';
import { flushDirtyUserState } from '../services/userStateSync';

/**
 * Lightweight, non-intrusive status badge for automatic MySQL persistence.
 * Renders nothing when idle so the existing MasterFX UI stays completely untouched.
 */
export const DbSyncStatusToast: React.FC = () => {
  const [status, setStatus] = useState<DbSyncStatus>(() => getDbSyncStatus());

  useEffect(() => {
    return subscribeDbSyncStatus(setStatus);
  }, []);

  if (
    status.phase === 'idle' ||
    status.phase === 'hydrating'
  ) {
    return null;
  }

  const isSaving = status.phase === 'saving';
  const isSaved = status.phase === 'saved';
  const isOffline = status.phase === 'offline';
  const isError = status.phase === 'error';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed top-3 left-1/2 -translate-x-1/2 z-[9999] pointer-events-auto flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-semibold shadow-sm border backdrop-blur-sm transition-opacity ${
        isError
          ? 'bg-red-50/95 dark:bg-red-950/90 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800/60'
          : isOffline
            ? 'bg-amber-50/95 dark:bg-amber-950/90 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/60'
            : isSaved
              ? 'bg-emerald-50/95 dark:bg-emerald-950/90 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60'
              : 'bg-white/95 dark:bg-[#1e222d]/95 text-[#131722] dark:text-[#e5e5e5] border-neutral-200 dark:border-[#2a2e39]'
      }`}
    >
      {isSaving && <Loader2 className="w-3.5 h-3.5 animate-spin text-[#ea580c]" />}
      {isSaved && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />}
      {isOffline && <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />}
      {isError && <AlertCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400" />}
      <span>
        {isSaving
          ? 'Menyimpan ke database...'
          : isSaved
            ? 'Tersimpan di database'
            : isOffline
              ? `Offline (${status.pendingCount} tertunda)`
              : status.lastError || 'Gagal menyimpan'}
      </span>
      {(isError || isOffline) && status.pendingCount > 0 && (
        <button
          type="button"
          onClick={() => void flushDirtyUserState()}
          className="ml-1 underline font-bold cursor-pointer"
        >
          Coba lagi
        </button>
      )}
    </div>
  );
};
