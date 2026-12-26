import React, { useEffect, useState } from 'react';
import { Megaphone, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { appMemoryStore } from '../services/appMemoryStore';
import { flushCriticalUserState, USER_STATE_HYDRATED_EVENT } from '../services/userStateSync';

const STORAGE_DISMISSED_ANN_KEY = 'masterfx_dismissed_announcements_v1';

function loadDismissedAnnouncements(): Record<string, boolean> {
  try {
    const raw = appMemoryStore.getItem(STORAGE_DISMISSED_ANN_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, boolean>;
    }
  } catch {
    // ignore
  }
  return {};
}

interface PlatformOverlaysProps {
  onOpenAdmin: () => void;
  hideOnAdmin?: boolean;
}

export const PlatformOverlays: React.FC<PlatformOverlaysProps> = ({ onOpenAdmin, hideOnAdmin }) => {
  const { appConfig, user, isAdmin, logout } = useAuth();
  const [dismissedIds, setDismissedIds] = useState<Record<string, boolean>>(() =>
    loadDismissedAnnouncements()
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHydrated = () => setDismissedIds(loadDismissedAnnouncements());
    window.addEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
    return () => window.removeEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
  }, []);

  // Full maintenance overlay for non-admin visitors
  if (appConfig.maintenance.enabled && !(appConfig.maintenance.allowAdminBypass && isAdmin) && !hideOnAdmin) {
    return (
      <div className="fixed inset-0 z-[10200] bg-white dark:bg-[#0d1017] text-neutral-900 dark:text-neutral-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#131722] p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 flex items-center justify-center mx-auto">
            <ShieldCheck className="w-6 h-6 text-amber-600 dark:text-amber-400" />
          </div>
          <h1 className="text-lg font-bold">{appConfig.maintenance.title || 'Pemeliharaan Sistem'}</h1>
          <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
            {appConfig.maintenance.message}
          </p>
          <div className="pt-2 flex justify-center gap-2">
            <button
              type="button"
              onClick={() => void logout()}
              className="h-9 px-5 rounded-full fintech-pill-inactive text-xs font-bold cursor-pointer whitespace-nowrap"
            >
              {user ? 'Ganti Akun' : 'Masuk'}
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={onOpenAdmin}
                className="h-9 px-5 rounded-full fintech-pill-primary text-xs font-bold cursor-pointer whitespace-nowrap"
              >
                Buka Panel Admin
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (hideOnAdmin || !appConfig.brand.announcementTickerEnabled) return null;

  const activeAnn = (appConfig.announcements || []).find((a) => {
    if (!a.isActive || dismissedIds[a.id]) return false;
    if (a.targetRole === 'all') return true;
    return user?.role === a.targetRole;
  });

  if (!activeAnn) return null;

  const toneCls =
    activeAnn.level === 'critical'
      ? 'bg-red-600 text-white border-red-700'
      : activeAnn.level === 'warning'
        ? 'bg-amber-500 text-neutral-950 border-amber-600'
        : activeAnn.level === 'promo'
          ? 'bg-[#ea580c] text-white border-[#c2410c]'
          : 'bg-[#131722] text-white border-[#2a2e39]';

  return (
    <div
      className={`fixed top-0 inset-x-0 z-[9500] border-b px-3 py-1.5 flex items-center justify-between gap-3 text-xs ${toneCls}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Megaphone className="w-3.5 h-3.5 shrink-0" />
        <span className="font-semibold shrink-0">{activeAnn.title}:</span>
        <span className="truncate opacity-95">{activeAnn.body}</span>
      </div>
      <button
        type="button"
        onClick={() => {
          setDismissedIds((prev) => {
            const next = { ...prev, [activeAnn.id]: true };
            try {
              appMemoryStore.setItem(STORAGE_DISMISSED_ANN_KEY, JSON.stringify(next));
              flushCriticalUserState();
            } catch {
              // ignore
            }
            return next;
          });
        }}
        aria-label="Tutup pengumuman"
        className="w-6 h-6 rounded flex items-center justify-center hover:bg-black/15 cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
