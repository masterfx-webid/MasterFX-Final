import React, { useEffect, useState } from 'react';
import {
  Calendar,
  Loader2,
  MessageCircle,
  MessageSquare,
  ShieldCheck,
  User as UserIcon,
  X,
} from 'lucide-react';
import { UserAvatar } from './UserAvatar';
import { ProfileBanner } from './ProfileBanner';
import { fetchPublicUserProfile } from '../services/communityChatService';
import type { PublicUserProfile } from '../types/auth';

export interface UserProfileModalTarget {
  userId: string;
  displayName?: string;
  avatarUrl?: string | null;
  isAdmin?: boolean;
}

interface UserProfileModalProps {
  target: UserProfileModalTarget | null;
  currentUserId: string;
  isAuthenticated: boolean;
  onClose: () => void;
  onSendMessage: (peer: PublicUserProfile) => void;
}

function formatJoinedDate(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  try {
    return d.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

const profileCache = new Map<string, PublicUserProfile>();

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  target,
  currentUserId,
  isAuthenticated,
  onClose,
  onSendMessage,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<PublicUserProfile | null>(null);

  useEffect(() => {
    if (!target) {
      setProfile(null);
      setError(null);
      setLoading(false);
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);

    if (!isAuthenticated) {
      setProfile(null);
      setError('Silakan masuk ke akun MasterFX untuk melihat profil lengkap trader.');
      setLoading(false);
      return () => window.removeEventListener('keydown', onKeyDown);
    }

    let cancelled = false;
    const cached = profileCache.get(target.userId) || null;
    setProfile(cached);
    setError(null);
    setLoading(!cached);

    void fetchPublicUserProfile(target.userId).then((res) => {
      if (cancelled) return;
      if (res.profile) {
        profileCache.set(target.userId, res.profile);
        setProfile(res.profile);
        setError(null);
      } else if (!cached) {
        setError(res.error || 'Profil pengguna tidak ditemukan.');
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [target, isAuthenticated, onClose]);

  if (!target) return null;

  const isSelf = Boolean(currentUserId && target.userId === currentUserId);
  const displayName = profile?.fullName || target.displayName || 'Trader';
  const displayAvatar = profile?.avatarUrl ?? target.avatarUrl ?? null;
  const displayBanner = profile?.bannerUrl ?? null;
  const isVerified = profile?.isVerified ?? Boolean(target.isAdmin);
  const roleLabel = profile?.role === 'admin' || target.isAdmin ? 'Admin MasterFX' : 'Trader';

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Profil ${displayName}`}
      onClick={onClose}
    >
      <div
        className="relative w-full sm:max-w-[420px] rounded-t-3xl sm:rounded-3xl bg-[#ffffff] dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] shadow-2xl overflow-hidden font-['Plus_Jakarta_Sans',sans-serif] max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Pinned Close Button */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup profil"
          className="absolute top-3 right-3 z-20 w-9 h-9 rounded-full bg-black/25 hover:bg-black/40 text-white flex items-center justify-center cursor-pointer active:scale-95 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Single Scrollable Container so overlapping avatar (-mt-10) is never clipped */}
        <div className="overflow-y-auto overscroll-contain flex-1">
          {/* Top Profile Background Banner */}
          <ProfileBanner bannerUrl={displayBanner} className="relative z-0 h-28 shrink-0">
            <div className="sm:hidden absolute top-2 left-1/2 -translate-x-1/2 w-10 h-1 rounded-full bg-white/45" />
          </ProfileBanner>

          {/* Profile Content */}
          <div className="relative z-10 px-5 pb-6">
            {/* Avatar + Role Badge */}
            <div className="-mt-10 flex items-end justify-between gap-3 mb-3">
              <UserAvatar
                src={displayAvatar}
                name={displayName}
                seed={target.userId}
                size="xl"
                ring
              />
              <span
                className={`mb-0.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10.5px] font-bold border ${
                  profile?.role === 'admin' || target.isAdmin
                    ? 'border-[#ea580c]/30 bg-[#ea580c]/10 text-[#ea580c] dark:text-[#fb923c]'
                    : 'border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#1e222d] text-neutral-600 dark:text-neutral-300'
                }`}
              >
                {profile?.role === 'admin' || target.isAdmin ? (
                  <ShieldCheck className="w-3 h-3 shrink-0" />
                ) : (
                  <UserIcon className="w-3 h-3 shrink-0" />
                )}
                <span>{roleLabel}</span>
              </span>
            </div>

          <div className="mb-4">
            <div className="flex items-center gap-1.5 min-w-0">
              <h2 className="text-lg font-black tracking-tight text-[#131722] dark:text-[#e5e5e5] truncate">
                {displayName}
              </h2>
              {isVerified && (
                <svg
                  viewBox="0 0 22 22"
                  aria-label="Terverifikasi"
                  className="w-[18px] h-[18px] shrink-0"
                >
                  <path
                    fill="#1D9BF0"
                    d="M20.396 11c-.018-.646-.215-1.275-.57-1.816-.354-.54-.852-.972-1.438-1.246.223-.607.27-1.264.14-1.897-.131-.634-.437-1.218-.882-1.687-.47-.445-1.053-.75-1.687-.882-.633-.13-1.29-.083-1.897.14-.273-.587-.704-1.086-1.245-1.44S11.647 1.62 11 1.604c-.646.017-1.273.213-1.813.568s-.969.854-1.24 1.44c-.608-.223-1.267-.272-1.902-.14-.635.13-1.22.436-1.69.882-.445.47-.749 1.055-.878 1.688-.13.633-.08 1.29.144 1.896-.587.274-1.087.705-1.443 1.245-.356.54-.555 1.17-.574 1.817.02.647.218 1.276.574 1.817.356.54.856.972 1.443 1.245-.224.606-.274 1.263-.144 1.896.13.634.433 1.218.877 1.688.47.443 1.054.747 1.687.878.633.132 1.29.084 1.897-.136.274.586.705 1.084 1.246 1.439.54.354 1.17.551 1.816.569.647-.016 1.276-.213 1.817-.567s.972-.854 1.245-1.44c.604.239 1.266.296 1.903.164.636-.132 1.22-.447 1.68-.907.46-.46.776-1.044.908-1.681s.075-1.299-.165-1.903c.586-.274 1.084-.705 1.439-1.246.354-.54.551-1.17.569-1.816z"
                  />
                  <path
                    fill="#ffffff"
                    d="M9.662 14.85l-3.429-3.428 1.293-1.302 2.072 2.072 4.4-4.794 1.347 1.246z"
                  />
                </svg>
              )}
            </div>
            <p className="text-xs font-medium text-neutral-500 dark:text-neutral-400">
              {profile ? `@${profile.username}` : isSelf ? 'Profil Anda' : 'Anggota Chat'}
            </p>
          </div>

          {loading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-xs text-neutral-500 dark:text-neutral-400">
              <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
              <span>Memuat profil lengkap...</span>
            </div>
          ) : error ? (
            <div className="mb-4 px-3.5 py-2.5 rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          ) : profile ? (
            <div className="space-y-3 mb-5">
              {/* Bio Card */}
              <div className="rounded-2xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50/70 dark:bg-[#1e222d]/60 p-3.5">
                <span className="block text-[10px] font-black uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
                  Bio Trader
                </span>
                <p
                  className={`text-xs leading-relaxed whitespace-pre-wrap break-words ${
                    profile.bio
                      ? 'text-[#131722] dark:text-[#e5e5e5]'
                      : 'text-neutral-400 dark:text-neutral-500 italic'
                  }`}
                >
                  {profile.bio || 'Belum ada bio trader yang ditambahkan.'}
                </p>
              </div>

              {/* Stats Grid */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50/70 dark:bg-[#1e222d]/60 p-3">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
                    <Calendar className="w-3 h-3 text-[#ea580c] dark:text-[#fb923c]" />
                    <span>Bergabung</span>
                  </div>
                  <div className="text-xs font-bold text-[#131722] dark:text-[#e5e5e5] truncate">
                    {formatJoinedDate(profile.joinedAt)}
                  </div>
                </div>
                <div className="rounded-2xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50/70 dark:bg-[#1e222d]/60 p-3">
                  <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
                    <MessageSquare className="w-3 h-3 text-[#ea580c] dark:text-[#fb923c]" />
                    <span>Total Pesan</span>
                  </div>
                  <div className="text-xs font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5]">
                    {profile.messageCount.toLocaleString('id-ID')} pesan
                  </div>
                </div>
              </div>
            </div>
          ) : null}

          {/* Actions */}
          <div className="flex items-center gap-2.5 pt-1">
            {!isSelf && profile ? (
              <button
                type="button"
                id="btn_profile_modal_send_message"
                onClick={() => onSendMessage(profile)}
                className="flex-1 h-11 px-5 rounded-full fintech-pill-primary text-xs font-black tracking-wide inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-transform"
              >
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>Kirim Pesan</span>
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className={`${!isSelf && profile ? 'px-5' : 'flex-1'} h-11 rounded-full fintech-pill-inactive text-xs font-bold cursor-pointer`}
            >
              Tutup
            </button>
          </div>
          </div>
        </div>
      </div>
    </div>
  );
};
