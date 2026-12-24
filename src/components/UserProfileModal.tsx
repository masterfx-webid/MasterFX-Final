import React, { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  Calendar,
  Loader2,
  MessageCircle,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
  User as UserIcon,
  X,
} from 'lucide-react';
import { UserAvatar } from './UserAvatar';
import { ProfileBanner } from './ProfileBanner';
import { XPostCard } from './XPostCard';
import {
  fetchPublicUserPosts,
  fetchPublicUserProfile,
  toggleFollowUser,
  toggleSocialEngagement,
  type UserProfilePostItem,
} from '../services/communityChatService';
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

type ModalTabId = 'posts' | 'replies' | 'media';

function formatJoinedDate(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  try {
    return d.toLocaleDateString('id-ID', {
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return d.toISOString().slice(0, 10);
  }
}

const profileCache = new Map<string, PublicUserProfile>();

function renderMiniSignal(signal: NonNullable<UserProfilePostItem['signal']>) {
  const isBuy = signal.side === 'BUY';
  return (
    <div className="rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50/80 dark:bg-[#1e222d]/80 px-3 py-2">
      <div className="flex items-center justify-between gap-2 mb-1">
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-bold ${
              isBuy
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                : 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
            }`}
          >
            {isBuy ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
            {signal.side}
          </span>
          <span className="text-[12.5px] font-bold text-[#131722] dark:text-white">
            {signal.symbolCode}
          </span>
        </div>
        <span className="text-[10.5px] font-mono-num text-neutral-500">
          SL {signal.slPips}p · TP {signal.tpPips}p
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1.5 text-[11px] font-mono-num">
        <div>
          <span className="text-[9.5px] uppercase text-neutral-400 block">Entry</span>
          <span className="font-semibold text-[#131722] dark:text-neutral-100">
            {signal.entry.toFixed(signal.decimals)}
          </span>
        </div>
        <div>
          <span className="text-[9.5px] uppercase text-rose-500 block">SL</span>
          <span className="font-semibold text-rose-600 dark:text-rose-400">
            {signal.sl.toFixed(signal.decimals)}
          </span>
        </div>
        <div>
          <span className="text-[9.5px] uppercase text-emerald-600 block">TP</span>
          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
            {signal.tp.toFixed(signal.decimals)}
          </span>
        </div>
      </div>
    </div>
  );
}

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
  const [activeTab, setActiveTab] = useState<ModalTabId>('posts');

  const [posts, setPosts] = useState<UserProfilePostItem[]>([]);
  const [replies, setReplies] = useState<UserProfilePostItem[]>([]);
  const [media, setMedia] = useState<UserProfilePostItem[]>([]);
  const [postsLoading, setPostsLoading] = useState(false);
  const [pinnedPostId, setPinnedPostId] = useState<string | null>(null);

  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);

  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (lightboxSrc) setLightboxSrc(null);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [target, lightboxSrc, onClose]);

  useEffect(() => {
    if (!target) {
      setProfile(null);
      setError(null);
      setLoading(false);
      setPosts([]);
      setReplies([]);
      setMedia([]);
      setActiveTab('posts');
      setLightboxSrc(null);
      return;
    }

    if (!isAuthenticated) {
      setProfile(null);
      setError('Silakan masuk ke akun MasterFX untuk melihat profil lengkap trader.');
      setLoading(false);
      return;
    }

    let cancelled = false;
    const cached = profileCache.get(target.userId) || null;
    setProfile(cached);
    setFollowersCount(cached?.followersCount || 0);
    setFollowingCount(cached?.followingCount || 0);
    setIsFollowing(Boolean(cached?.isFollowing));
    setError(null);
    setLoading(!cached);
    setPostsLoading(true);
    setActiveTab('posts');

    void fetchPublicUserProfile(target.userId).then((res) => {
      if (cancelled) return;
      if (res.profile) {
        profileCache.set(target.userId, res.profile);
        setProfile(res.profile);
        setFollowersCount(res.profile.followersCount || 0);
        setFollowingCount(res.profile.followingCount || 0);
        setIsFollowing(Boolean(res.profile.isFollowing));
        setError(null);
      } else if (!cached) {
        setError(res.error || 'Profil pengguna tidak ditemukan.');
      }
      setLoading(false);
    });

    void fetchPublicUserPosts(target.userId).then((res) => {
      if (cancelled) return;
      setPosts(res.posts);
      setReplies(res.replies);
      setMedia(res.media);
      setPinnedPostId(res.pinnedPostId);
      setFollowersCount(res.followersCount);
      setFollowingCount(res.followingCount);
      setIsFollowing(res.isFollowing);
      setPostsLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [target, isAuthenticated]);

  const handleToggleFollow = useCallback(async () => {
    if (!target || !isAuthenticated || followBusy) return;
    if (currentUserId && target.userId === currentUserId) return;
    setFollowBusy(true);
    const prevFollowing = isFollowing;
    const prevCount = followersCount;
    setIsFollowing(!prevFollowing);
    setFollowersCount(Math.max(0, prevCount + (prevFollowing ? -1 : 1)));

    const res = await toggleFollowUser(target.userId);
    setFollowBusy(false);
    if (!res.ok) {
      setIsFollowing(prevFollowing);
      setFollowersCount(prevCount);
      return;
    }
    const nextFollowing = Boolean(res.following);
    const nextCount = typeof res.followersCount === 'number' ? res.followersCount : prevCount;
    setIsFollowing(nextFollowing);
    setFollowersCount(nextCount);
    setProfile((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, isFollowing: nextFollowing, followersCount: nextCount };
      profileCache.set(target.userId, updated);
      return updated;
    });
  }, [target, isAuthenticated, followBusy, currentUserId, isFollowing, followersCount]);

  const handleEngagePost = useCallback(
    async (kind: 'like' | 'repost' | 'bookmark', item: UserProfilePostItem) => {
      if (!isAuthenticated) return;
      const res = await toggleSocialEngagement(item.id, item.room, kind, 'user');
      if (!res.ok || !res.engagement) return;
      const apply = (list: UserProfilePostItem[]) =>
        list.map((p) => (p.id === item.id ? { ...p, engagement: res.engagement } : p));
      setPosts(apply);
      setReplies(apply);
      setMedia(apply);
    },
    [isAuthenticated]
  );

  if (!target) return null;

  const isSelf = Boolean(currentUserId && target.userId === currentUserId);
  const displayName = profile?.fullName || target.displayName || 'Trader';
  const displayHandle = profile?.username || displayName.toLowerCase().replace(/[^a-z0-9_]+/g, '') || 'trader';
  const displayAvatar = profile?.avatarUrl ?? target.avatarUrl ?? null;
  const displayBanner = profile?.bannerUrl ?? null;
  const isVerified = profile?.isVerified ?? Boolean(target.isAdmin);
  const roleLabel = profile?.role === 'admin' || target.isAdmin ? 'Admin MasterFX' : 'Trader';

  const activeList = activeTab === 'posts' ? posts : activeTab === 'replies' ? replies : [];

  return (
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/55 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Profil ${displayName}`}
      onClick={onClose}
    >
      <div
        className="relative w-full sm:max-w-[520px] rounded-t-3xl sm:rounded-3xl bg-[#ffffff] dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] shadow-2xl overflow-hidden font-['Plus_Jakarta_Sans',sans-serif] h-[min(82dvh,680px)] max-h-[90dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Pinned Floating Close Pill */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup profil"
          className="absolute top-3 right-3 z-20 w-9 h-9 rounded-full bg-black/35 hover:bg-black/55 backdrop-blur-sm text-white flex items-center justify-center cursor-pointer active:scale-95 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Scrollable Body */}
        <div className="overflow-y-auto overscroll-contain flex-1">
          {/* Cover Banner */}
          <ProfileBanner bannerUrl={displayBanner} className="relative z-0 w-full aspect-[3/1] min-h-[120px] max-h-[180px] shrink-0">
            <div className="sm:hidden absolute top-2 left-1/2 -translate-x-1/2 w-10 h-1 rounded-full bg-white/45" />
          </ProfileBanner>

          {/* Identity + Actions Row */}
          <div className="relative z-10 px-4 pb-3">
            <div className="-mt-10 flex items-end justify-between gap-2 mb-2.5">
              <div className="rounded-full ring-4 ring-white dark:ring-[#131722] bg-white dark:bg-[#1e222d] overflow-hidden">
                <UserAvatar
                  src={displayAvatar}
                  name={displayName}
                  seed={target.userId}
                  size="xl"
                />
              </div>

              {!isSelf && isAuthenticated && (
                <div className="flex items-center gap-2 pb-1">
                  {profile && (
                    <button
                      type="button"
                      id="btn_profile_modal_send_message"
                      onClick={() => onSendMessage(profile)}
                      aria-label="Kirim pesan pribadi"
                      title="Kirim pesan pribadi"
                      className="w-9 h-9 rounded-full border border-neutral-300 dark:border-[#3b4152] bg-white dark:bg-[#131722] hover:bg-neutral-50 dark:hover:bg-[#1e222d] text-[#131722] dark:text-white flex items-center justify-center cursor-pointer active:scale-95 transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    id="btn_profile_modal_follow"
                    onClick={() => void handleToggleFollow()}
                    disabled={followBusy}
                    className={`h-9 px-4.5 rounded-full text-[13px] font-bold cursor-pointer active:scale-95 transition-all disabled:opacity-60 ${
                      isFollowing
                        ? 'border border-neutral-300 dark:border-[#3b4152] bg-white dark:bg-[#131722] text-[#131722] dark:text-white hover:border-rose-300 hover:text-rose-600'
                        : 'bg-[#131722] dark:bg-white text-white dark:text-[#131722] hover:opacity-90'
                    }`}
                  >
                    {isFollowing ? 'Mengikuti' : 'Ikuti'}
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <h2 className="text-[19px] font-black tracking-tight text-[#131722] dark:text-white truncate">
                {displayName}
              </h2>
              {isVerified && (
                <BadgeCheck className="w-[17px] h-[17px] text-[#1d9bf0] fill-[#1d9bf0]/15 shrink-0" />
              )}
              {(profile?.role === 'admin' || target.isAdmin) && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-neutral-100/90 dark:bg-white/[0.08] text-[#ea580c] dark:text-[#fb923c] text-[10px] font-bold uppercase tracking-wider">
                  <ShieldCheck className="w-3 h-3" />
                  Admin
                </span>
              )}
            </div>
            <p className="text-[13px] font-medium text-neutral-500 dark:text-neutral-400">
              @{displayHandle} · {roleLabel}
            </p>

            {loading ? (
              <div className="py-5 flex items-center gap-2 text-xs text-neutral-500">
                <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
                <span>Memuat profil...</span>
              </div>
            ) : error ? (
              <div className="mt-3 px-3.5 py-2.5 rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            ) : profile ? (
              <>
                {profile.bio ? (
                  <p className="mt-2.5 text-[14px] leading-relaxed text-[#131722] dark:text-[#e5e5e5] whitespace-pre-wrap break-words">
                    {profile.bio}
                  </p>
                ) : (
                  <p className="mt-2 text-[13px] text-neutral-400 italic">
                    Belum ada bio trader.
                  </p>
                )}

                <div className="mt-2 flex items-center flex-wrap gap-x-3.5 gap-y-1 text-[12.5px] text-neutral-500 dark:text-neutral-400">
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5" />
                    Bergabung {formatJoinedDate(profile.joinedAt)}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <UserIcon className="w-3.5 h-3.5" />
                    {profile.messageCount.toLocaleString('id-ID')} aktivitas
                  </span>
                </div>

                {/* X.com Follow Counts */}
                <div className="mt-2.5 flex items-center gap-4 text-[13.5px]">
                  <span>
                    <strong className="font-mono-num font-bold text-[#131722] dark:text-white">
                      {followingCount.toLocaleString('id-ID')}
                    </strong>{' '}
                    <span className="text-neutral-500 dark:text-neutral-400">Mengikuti</span>
                  </span>
                  <span>
                    <strong className="font-mono-num font-bold text-[#131722] dark:text-white">
                      {followersCount.toLocaleString('id-ID')}
                    </strong>{' '}
                    <span className="text-neutral-500 dark:text-neutral-400">Pengikut</span>
                  </span>
                </div>
              </>
            ) : null}
          </div>

          {/* X.com Profile Tabs */}
          {isAuthenticated && !error && (
            <>
              <div className="sticky top-0 z-10 bg-white/95 dark:bg-[#131722]/95 backdrop-blur-md border-b border-neutral-200/80 dark:border-[#222631] grid grid-cols-3 select-none">
                {(
                  [
                    { id: 'posts', label: 'Postingan', count: posts.length },
                    { id: 'replies', label: 'Balasan', count: replies.length },
                    { id: 'media', label: 'Media', count: media.length },
                  ] as Array<{ id: ModalTabId; label: string; count: number }>
                ).map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative h-11 px-2 flex items-center justify-center gap-1.5 text-[13.5px] transition-colors cursor-pointer hover:bg-neutral-50 dark:hover:bg-[#1a1e29] ${
                        active
                          ? 'font-extrabold text-[#131722] dark:text-white'
                          : 'font-medium text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {tab.count > 0 && (
                        <span className="text-[11px] font-mono-num opacity-70">{tab.count}</span>
                      )}
                      {active && (
                        <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-14 h-[3px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]" />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="min-h-[180px] pb-6">
                {postsLoading && posts.length === 0 && replies.length === 0 ? (
                  <div className="py-10 flex items-center justify-center gap-2 text-xs text-neutral-500">
                    <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
                    <span>Memuat postingan...</span>
                  </div>
                ) : activeTab === 'media' ? (
                  media.length === 0 ? (
                    <div className="py-12 text-center text-[13px] text-neutral-500">
                      Belum ada media yang dibagikan.
                    </div>
                  ) : (
                    <div className="p-2 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {media.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => item.imageDataUrl && setLightboxSrc(item.imageDataUrl)}
                          className="aspect-square rounded-xl overflow-hidden bg-neutral-100 dark:bg-[#1e222d] cursor-pointer"
                        >
                          <img
                            src={item.imageDataUrl}
                            alt={item.text ? item.text.slice(0, 40) : 'Media'}
                            loading="lazy"
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )
                ) : activeList.length === 0 ? (
                  <div className="py-12 text-center text-[13px] text-neutral-500">
                    {activeTab === 'posts' ? 'Belum ada postingan.' : 'Belum ada balasan.'}
                  </div>
                ) : (
                  activeList.map((item) => (
                    <XPostCard
                      key={`${activeTab}_${item.id}`}
                      id={item.id}
                      room={item.room}
                      senderId={item.senderId}
                      senderName={item.sender}
                      senderAvatarUrl={item.senderId === target.userId ? displayAvatar || undefined : undefined}
                      senderIsAdmin={item.isAdmin}
                      createdAt={item.createdAt}
                      text={item.text}
                      imageDataUrl={item.imageDataUrl}
                      signalNode={item.signal ? renderMiniSignal(item.signal) : undefined}
                      quotedPost={item.quotedPost}
                      replyToSender={item.replyTo?.sender}
                      replyCount={item.replyCount}
                      engagement={item.engagement}
                      isPinned={Boolean(pinnedPostId && item.id === pinnedPostId)}
                      repostedByLabel={item.repostedByUser ? `${displayName} memposting ulang` : null}
                      isMine={Boolean(currentUserId && item.senderId === currentUserId)}
                      isFollowingAuthor={isFollowing}
                      onImageClick={(src) => setLightboxSrc(src)}
                      onToggleLike={() => void handleEngagePost('like', item)}
                      onToggleRepost={() => void handleEngagePost('repost', item)}
                      onToggleBookmark={() => void handleEngagePost('bookmark', item)}
                      onCopyText={() => {
                        if (item.text) void navigator.clipboard?.writeText(item.text);
                      }}
                    />
                  ))
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Inline Lightbox */}
      {lightboxSrc && (
        <div
          className="fixed inset-0 z-[130] bg-black/92 flex items-center justify-center p-4"
          onClick={(e) => {
            e.stopPropagation();
            setLightboxSrc(null);
          }}
        >
          <button
            type="button"
            onClick={() => setLightboxSrc(null)}
            aria-label="Tutup pratinjau"
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxSrc}
            alt="Pratinjau media"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[85vh] rounded-xl object-contain"
          />
        </div>
      )}
    </div>
  );
};
