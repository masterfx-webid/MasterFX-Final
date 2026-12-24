import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  Camera,
  Loader2,
  MessageSquare,
  ShieldCheck,
  TrendingUp,
  X,
} from 'lucide-react';
import { UserAvatar } from './UserAvatar';
import { TradeSetupTicket } from './TradeSetupTicket';
import {
  fetchPublicUserPosts,
  fetchPublicUserProfile,
  type UserProfilePostItem,
} from '../services/communityChatService';
import type { PublicUserProfile } from '../types/auth';

export interface TraderDossierTarget {
  userId: string;
  displayName: string;
  avatarUrl?: string | null;
  isAdmin?: boolean;
}

interface TraderDossierSheetProps {
  target: TraderDossierTarget | null;
  currentUserId?: string;
  isAuthenticated: boolean;
  onClose: () => void;
  onStartDm: (peer: PublicUserProfile) => void;
  onLightboxImage?: (src: string, caption?: string) => void;
}

function formatDateCompact(isoOrMs?: string | number | null): string {
  if (!isoOrMs) return '';
  const d = new Date(isoOrMs);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(d);
  } catch {
    return '';
  }
}

export const TraderDossierSheet: React.FC<TraderDossierSheetProps> = ({
  target,
  currentUserId,
  isAuthenticated,
  onClose,
  onStartDm,
  onLightboxImage,
}) => {
  const [profile, setProfile] = useState<PublicUserProfile | null>(null);
  const [setups, setSetups] = useState<UserProfilePostItem[]>([]);
  const [media, setMedia] = useState<UserProfilePostItem[]>([]);
  const [counts, setCounts] = useState({ posts: 0, setups: 0, replies: 0, media: 0, total: 0 });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'setups' | 'charts'>('setups');

  useEffect(() => {
    if (!target) {
      setProfile(null);
      setSetups([]);
      setMedia([]);
      setError(null);
      setActiveTab('setups');
      return;
    }

    if (!isAuthenticated) {
      setProfile(null);
      setError('Masuk ke akun MasterFX untuk melihat profil trader.');
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setActiveTab('setups');

    void Promise.all([
      fetchPublicUserProfile(target.userId),
      fetchPublicUserPosts(target.userId),
    ]).then(([profRes, postsRes]) => {
      if (cancelled) return;
      if (profRes.profile) {
        setProfile(profRes.profile);
      } else if (profRes.error) {
        setError(profRes.error);
      }
      setSetups(postsRes.setups || postsRes.posts.filter((p) => Boolean(p.signal)));
      setMedia(postsRes.media || []);
      setCounts(postsRes.counts);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [target, isAuthenticated]);

  const isSelf = Boolean(target && currentUserId && target.userId === currentUserId);
  const displayName = profile?.fullName || target?.displayName || 'Trader';
  const displayAvatar = profile?.avatarUrl || target?.avatarUrl;
  const isVerifiedAdmin = Boolean(profile?.isVerified || target?.isAdmin);
  const joinedStr = formatDateCompact(profile?.createdAt);

  const handleOpenDm = () => {
    if (!target || isSelf) return;
    const peer: PublicUserProfile = profile || {
      id: target.userId,
      username: displayName.toLowerCase().replace(/\s+/g, '') || 'trader',
      fullName: displayName,
      role: isVerifiedAdmin ? 'admin' : 'user',
      avatarUrl: displayAvatar || null,
      bio: null,
      createdAt: new Date().toISOString(),
      isVerified: isVerifiedAdmin,
      messageCount: counts.total,
    };
    onStartDm(peer);
    onClose();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {target && (
        <div className="fixed inset-0 z-[120] flex flex-col justify-end sm:items-center sm:justify-center p-0 sm:p-4 select-none">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#131722]/60 backdrop-blur-[2px] cursor-pointer"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`Kartu Trader ${displayName}`}
            initial={{ y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: 40, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full sm:max-w-lg max-h-[86dvh] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#131722] border-t sm:border border-neutral-200 dark:border-[#2a2e39] flex flex-col overflow-hidden"
          >
            {/* Mobile Drag Handle */}
            <div className="sm:hidden pt-2.5 pb-1 flex justify-center shrink-0">
              <div className="w-10 h-1 rounded-full bg-neutral-300 dark:bg-neutral-700" />
            </div>

            {/* Header */}
            <div className="px-5 pt-3 pb-4 border-b border-neutral-100 dark:border-[#222735] shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="shrink-0 rounded-2xl overflow-hidden bg-neutral-100 dark:bg-[#1e222d]">
                    <UserAvatar
                      src={displayAvatar}
                      name={displayName}
                      seed={target.userId}
                      size="lg"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <h3 className="text-[17px] font-bold text-[#131722] dark:text-white truncate leading-tight">
                        {displayName}
                      </h3>
                      {isVerifiedAdmin && (
                        <ShieldCheck
                          className="w-4 h-4 text-[#ea580c] shrink-0"
                          aria-label="Administrator MasterFX"
                        />
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-neutral-500 dark:text-neutral-400">
                      <span className={isVerifiedAdmin ? 'text-[#ea580c] font-semibold' : 'font-medium'}>
                        {isVerifiedAdmin ? 'Admin Desk' : 'Trader Member'}
                      </span>
                      {joinedStr && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>Sejak {joinedStr}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Tutup"
                  className="min-w-[40px] min-h-[40px] rounded-xl flex items-center justify-center text-neutral-500 hover:text-[#131722] dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-[#1e222d] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4.5 h-4.5" />
                </button>
              </div>

              {profile?.bio && (
                <p className="mt-3 text-[13.5px] leading-relaxed text-neutral-700 dark:text-neutral-300">
                  {profile.bio}
                </p>
              )}

              {/* Unboxed Quantitative Contribution Strip */}
              <div className="mt-4 grid grid-cols-3 divide-x divide-neutral-200 dark:divide-[#2a2e39] bg-neutral-50 dark:bg-[#1e222d] rounded-xl py-2.5 text-center">
                <div className="px-2">
                  <div className="text-[16px] font-bold font-mono-num tabular-nums text-[#131722] dark:text-white">
                    {counts.setups}
                  </div>
                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Setup Sinyal
                  </div>
                </div>
                <div className="px-2">
                  <div className="text-[16px] font-bold font-mono-num tabular-nums text-[#131722] dark:text-white">
                    {counts.total || profile?.messageCount || 0}
                  </div>
                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Kontribusi
                  </div>
                </div>
                <div className="px-2">
                  <div className="text-[16px] font-bold font-mono-num tabular-nums text-[#131722] dark:text-white">
                    {counts.media}
                  </div>
                  <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    Chart
                  </div>
                </div>
              </div>

              {/* Single Primary Action: Private Desk DM */}
              {!isSelf && isAuthenticated && (
                <button
                  type="button"
                  onClick={handleOpenDm}
                  className="mt-3.5 w-full min-h-[44px] px-4 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-white text-[13.5px] font-semibold flex items-center justify-center gap-2 transition-colors active:scale-[0.99] cursor-pointer"
                >
                  <MessageSquare className="w-4 h-4" />
                  <span>Kirim Pesan Pribadi</span>
                </button>
              )}
            </div>

            {/* Underline Segmented Tabs */}
            <div className="px-5 flex items-center gap-6 border-b border-neutral-100 dark:border-[#222735] shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('setups')}
                className={`relative py-3 text-[13px] font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === 'setups'
                    ? 'text-[#131722] dark:text-white'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-[#131722] dark:hover:text-white'
                }`}
              >
                <TrendingUp className="w-3.5 h-3.5" />
                <span>Setup Sinyal</span>
                {activeTab === 'setups' && (
                  <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#ea580c] rounded-full" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('charts')}
                className={`relative py-3 text-[13px] font-semibold whitespace-nowrap shrink-0 flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === 'charts'
                    ? 'text-[#131722] dark:text-white'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-[#131722] dark:hover:text-white'
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Arsip Chart</span>
                {activeTab === 'charts' && (
                  <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#ea580c] rounded-full" />
                )}
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 pb-[max(20px,env(safe-area-inset-bottom,0px))]">
              {loading ? (
                <div className="py-12 flex items-center justify-center gap-2 text-[13px] text-neutral-500 dark:text-neutral-400">
                  <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
                  <span>Memuat riwayat trader...</span>
                </div>
              ) : error ? (
                <p className="py-10 text-center text-[13px] text-neutral-500 dark:text-neutral-400">
                  {error}
                </p>
              ) : activeTab === 'setups' ? (
                setups.length === 0 ? (
                  <p className="py-10 text-center text-[13px] text-neutral-500 dark:text-neutral-400">
                    Belum ada setup sinyal yang dibagikan.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {setups.map((item) => (
                      <div key={item.id} className="space-y-1.5">
                        {item.signal && (
                          <TradeSetupTicket
                            signal={item.signal}
                            signalState={item.signalState}
                            compact
                          />
                        )}
                        <div className="flex items-center justify-between gap-2 px-1 text-[11.5px] text-neutral-500 dark:text-neutral-400">
                          <span className="truncate">{item.text || 'Analisis setup pasar'}</span>
                          <span className="font-mono-num shrink-0">
                            {formatDateCompact(item.createdAt)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : media.length === 0 ? (
                <p className="py-10 text-center text-[13px] text-neutral-500 dark:text-neutral-400">
                  Belum ada tangkapan layar chart yang dibagikan.
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  {media.map((item) =>
                    item.imageDataUrl ? (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onLightboxImage?.(item.imageDataUrl!, item.text || undefined)}
                        className="relative aspect-[4/3] rounded-xl overflow-hidden bg-neutral-100 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] cursor-pointer group"
                      >
                        <img
                          src={item.imageDataUrl}
                          alt={item.text || 'Tangkapan chart'}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                        />
                        {item.signal?.symbolCode && (
                          <div className="absolute bottom-0 inset-x-0 px-2.5 py-1.5 bg-gradient-to-t from-black/75 to-transparent text-left text-[11px] font-mono-num font-semibold text-white">
                            {item.signal.symbolCode}
                          </div>
                        )}
                      </button>
                    ) : null
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
