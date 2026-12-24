import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  BadgeCheck,
  Bookmark,
  Calendar,
  Camera,
  CheckCircle2,
  ChevronRight,
  Feather,
  Globe,
  Home,
  ImagePlus,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Server,
  Settings,
  ShieldCheck,
  Sun,
  Trash2,
  TrendingDown,
  TrendingUp,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { authApi } from '../services/authService';
import {
  compressAvatarImageFile,
  compressBannerImageFile,
  DEFAULT_PUBLIC_CHANNEL_ID,
  fetchFollowGraph,
  fetchPublicUserPosts,
  persistCommunityDelete,
  persistCommunityMessage,
  PROFILE_BANNER_PRESETS,
  toggleFollowUser,
  toggleSocialEngagement,
  type QuotedPostRef,
  type UserProfilePostItem,
} from '../services/communityChatService';
import { buildSocialHandle } from '../utils/socialText';
import {
  getCurrentBridgeServerId,
  getPreloadingIframeServer,
  MASTERFX_SERVERS,
  type MasterFxServerItem,
  requestSwitchServer,
  subscribeActiveIframeServer,
  subscribePreloadingIframeServer,
} from '../services/serverBridgeService';
import { isAdminRole, type PublicUserProfile } from '../types/auth';
import type { NavigationTab } from '../types';
import { USER_STATE_HYDRATED_EVENT } from '../services/userStateSync';
import { UserAvatar } from './UserAvatar';
import { ProfileBanner } from './ProfileBanner';
import { XPostCard } from './XPostCard';
import { XPostComposerModal } from './XPostComposerModal';
import { FloatingScrollButtons } from './FloatingScrollButtons';
import { UserProfileModal, type UserProfileModalTarget } from './UserProfileModal';

export interface UserPreferences {
  language: 'id' | 'en';
}

interface ExtraProfileMeta {
  location: string;
  website: string;
}

type ProfileTabId = 'posts' | 'replies' | 'media' | 'likes' | 'bookmarks';
type FollowModalTab = 'following' | 'followers';

const PREFS_STORAGE_KEY = 'masterfx_user_preferences';
const DEFAULT_PREFS: UserPreferences = {
  language: 'id',
};

function loadUserPreferences(): UserPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw);
    return {
      language: parsed?.language === 'en' ? 'en' : 'id',
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function loadExtraMeta(userId?: string | null): ExtraProfileMeta {
  if (typeof window === 'undefined' || !userId) return { location: '', website: '' };
  try {
    const raw = window.localStorage.getItem(`masterfx_profile_meta_${userId}`);
    if (!raw) return { location: '', website: '' };
    const parsed = JSON.parse(raw);
    return {
      location: typeof parsed?.location === 'string' ? parsed.location : '',
      website: typeof parsed?.website === 'string' ? parsed.website : '',
    };
  } catch {
    return { location: '', website: '' };
  }
}

function saveExtraMeta(userId: string, meta: ExtraProfileMeta): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(`masterfx_profile_meta_${userId}`, JSON.stringify(meta));
  } catch {
    // ignore storage quota errors
  }
}

function formatJoinedDate(isoDate: string | null | undefined, isEn: boolean): string {
  if (!isoDate) return isEn ? 'Recently' : 'Baru bergabung';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isEn ? 'Recently' : 'Baru bergabung';
  try {
    return new Intl.DateTimeFormat(isEn ? 'en-US' : 'id-ID', {
      month: 'long',
      year: 'numeric',
    }).format(d);
  } catch {
    return d.getFullYear().toString();
  }
}

function formatShortPostDate(timestampMs: number, isEn: boolean): string {
  const now = Date.now();
  const diffSec = Math.max(0, Math.floor((now - timestampMs) / 1000));
  if (diffSec < 60) return isEn ? 'now' : 'baru';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}${isEn ? 'h' : 'j'}`;
  const d = new Date(timestampMs);
  try {
    const sameYear = d.getFullYear() === new Date().getFullYear();
    return new Intl.DateTimeFormat(isEn ? 'en-US' : 'id-ID', {
      day: 'numeric',
      month: 'short',
      ...(sameYear ? {} : { year: 'numeric' }),
    }).format(d);
  } catch {
    return '';
  }
}

function formatWebsiteHref(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function formatWebsiteLabel(raw: string): string {
  return raw.trim().replace(/^https?:\/\/(www\.)?/i, '').replace(/\/+$/, '');
}

function renderMiniSignalCard(signal: NonNullable<UserProfilePostItem['signal']>) {
  const isBuy = signal.side === 'BUY';
  return (
    <div className="rounded-2xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50/80 dark:bg-[#1e222d]/80 px-3.5 py-2.5">
      <div className="flex items-center justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
              isBuy
                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                : 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
            }`}
          >
            {isBuy ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
            {signal.side}
          </span>
          <span className="text-[13.5px] font-bold text-[#131722] dark:text-white truncate">
            {signal.symbolCode}
          </span>
        </div>
        <span className="text-[11px] font-mono-num text-neutral-500 dark:text-neutral-400">
          SL {signal.slPips}p · TP {signal.tpPips}p
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2 text-[12px] font-mono-num">
        <div>
          <span className="text-[10px] uppercase tracking-wider text-neutral-400 block">
            Entry
          </span>
          <span className="font-semibold text-[#131722] dark:text-neutral-100">
            {signal.entry.toFixed(signal.decimals)}
          </span>
        </div>
        <div>
          <span className="text-[10px] uppercase tracking-wider text-rose-500/90 block">
            SL
          </span>
          <span className="font-semibold text-rose-600 dark:text-rose-400">
            {signal.sl.toFixed(signal.decimals)}
          </span>
        </div>
        <div>
          <span className="text-[10px] uppercase tracking-wider text-emerald-600/90 block">
            TP
          </span>
          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
            {signal.tp.toFixed(signal.decimals)}
          </span>
        </div>
      </div>
    </div>
  );
}

interface ProfileViewProps {
  onBack: () => void;
  onNavigate: (tab: NavigationTab) => void;
  appTheme: 'light' | 'dark';
  onToggleAppTheme: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  onBack: _onBack,
  onNavigate,
  appTheme,
  onToggleAppTheme,
}) => {
  const { user, setUser, logout, isLoading } = useAuth();
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadUserPreferences());
  const [viewMode, setViewMode] = useState<'overview' | 'edit'>('overview');
  const [activeTab, setActiveTab] = useState<ProfileTabId>('posts');
  const [showNavMenu, setShowNavMenu] = useState(false);
  const [showSettingsSheet, setShowSettingsSheet] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{
    src: string;
    caption?: string;
    date?: string;
  } | null>(null);
  const [composerModal, setComposerModal] = useState<{
    mode: 'post' | 'reply' | 'quote';
    replyToItem?: UserProfilePostItem;
    quotedPost?: QuotedPostRef;
  } | null>(null);
  const [profileModalTarget, setProfileModalTarget] = useState<UserProfileModalTarget | null>(null);

  // Follow graph modal state
  const [followModalTab, setFollowModalTab] = useState<FollowModalTab | null>(null);
  const [followGraphLoading, setFollowGraphLoading] = useState(false);
  const [followersList, setFollowersList] = useState<PublicUserProfile[]>([]);
  const [followingList, setFollowingList] = useState<PublicUserProfile[]>([]);
  const [myFollowingIds, setMyFollowingIds] = useState<string[]>([]);

  // Real server feed data
  const [feedPosts, setFeedPosts] = useState<UserProfilePostItem[]>([]);
  const [feedReplies, setFeedReplies] = useState<UserProfilePostItem[]>([]);
  const [feedMedia, setFeedMedia] = useState<UserProfilePostItem[]>([]);
  const [feedLikes, setFeedLikes] = useState<UserProfilePostItem[]>([]);
  const [feedBookmarks, setFeedBookmarks] = useState<UserProfilePostItem[]>([]);
  const [pinnedPostId, setPinnedPostId] = useState<string | null>(null);
  const [followersCount, setFollowersCount] = useState(0);
  const [followingCount, setFollowingCount] = useState(0);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);

  // Extra local profile metadata (location / website)
  const [extraMeta, setExtraMeta] = useState<ExtraProfileMeta>({ location: '', website: '' });
  const [editLocation, setEditLocation] = useState('');
  const [editWebsite, setEditWebsite] = useState('');

  // Edit profile form state
  const [profileName, setProfileName] = useState(user?.fullName || '');
  const [profileBio, setProfileBio] = useState(user?.bio || '');
  const [profileAvatar, setProfileAvatar] = useState<string | null>(user?.avatarUrl || null);
  const [profileBanner, setProfileBanner] = useState<string | null>(user?.bannerUrl || null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [processingAvatar, setProcessingAvatar] = useState(false);
  const [processingBanner, setProcessingBanner] = useState(false);
  const [showPasswordCard, setShowPasswordCard] = useState(false);

  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);

  const mainScrollRef = useRef<HTMLElement | null>(null);
  const avatarFileInputRef = useRef<HTMLInputElement | null>(null);
  const bannerFileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeServerId, setActiveServerId] = useState<string | null>(() =>
    getCurrentBridgeServerId()
  );
  const [preloadServer, setPreloadServer] = useState<MasterFxServerItem | null>(() =>
    getPreloadingIframeServer()
  );

  const isEnUi = prefs.language === 'en';
  const isAdmin = Boolean(user && isAdminRole(user.role));

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHydrated = () => setPrefs(loadUserPreferences());
    window.addEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
    return () => window.removeEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
  }, []);

  useEffect(() => {
    if (!showNavMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowNavMenu(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showNavMenu]);

  useEffect(() => {
    const unsubActive = subscribeActiveIframeServer(() => {
      setActiveServerId(getCurrentBridgeServerId());
    });
    const unsubPreload = subscribePreloadingIframeServer(setPreloadServer);
    return () => {
      unsubActive();
      unsubPreload();
    };
  }, []);

  useEffect(() => {
    if (user) {
      setProfileName(user.fullName || '');
      setProfileBio(user.bio || '');
      setProfileAvatar(user.avatarUrl || null);
      setProfileBanner(user.bannerUrl || null);
      const meta = loadExtraMeta(user.id);
      setExtraMeta(meta);
      setEditLocation(meta.location);
      setEditWebsite(meta.website);
    } else {
      setFeedPosts([]);
      setFeedReplies([]);
      setFeedMedia([]);
      setFeedLikes([]);
      setFeedBookmarks([]);
      setPinnedPostId(null);
      setFollowersCount(0);
      setFollowingCount(0);
      setFollowersList([]);
      setFollowingList([]);
      setMyFollowingIds([]);
    }
  }, [user]);

  const loadUserFeed = useCallback(async (userId: string) => {
    setFeedLoading(true);
    setFeedError(null);
    const res = await fetchPublicUserPosts(userId);
    if (res.error) setFeedError(res.error);
    setFeedPosts(res.posts);
    setFeedReplies(res.replies);
    setFeedMedia(res.media);
    setFeedLikes(res.likes);
    setFeedBookmarks(res.bookmarks);
    setPinnedPostId(res.pinnedPostId);
    setFollowersCount(res.followersCount);
    setFollowingCount(res.followingCount);
    setFeedLoading(false);
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    void loadUserFeed(user.id);
  }, [user?.id, loadUserFeed]);

  const showToast = useCallback((msg: string, tone: 'success' | 'error' = 'success') => {
    setToast({ msg, tone });
    window.setTimeout(() => {
      setToast((cur) => (cur?.msg === msg ? null : cur));
    }, 3400);
  }, []);

  const openFollowGraph = useCallback(
    async (tab: FollowModalTab) => {
      if (!user?.id) return;
      setFollowModalTab(tab);
      setFollowGraphLoading(true);
      const res = await fetchFollowGraph(user.id);
      if (res.ok) {
        setFollowersList(res.followers);
        setFollowingList(res.following);
        setFollowersCount(res.followersCount);
        setFollowingCount(res.followingCount);
        setMyFollowingIds(res.following.map((p) => p.id));
      } else if (res.error) {
        showToast(res.error, 'error');
      }
      setFollowGraphLoading(false);
    },
    [user?.id, showToast]
  );

  const handleToggleFollowInList = useCallback(
    async (targetId: string) => {
      if (!user?.id || targetId === user.id) return;
      const wasFollowing = myFollowingIds.includes(targetId);
      setMyFollowingIds((prev) =>
        wasFollowing ? prev.filter((id) => id !== targetId) : [targetId, ...prev]
      );
      setFollowingCount((c) => Math.max(0, c + (wasFollowing ? -1 : 1)));

      const res = await toggleFollowUser(targetId);
      if (!res.ok) {
        setMyFollowingIds((prev) =>
          wasFollowing ? [targetId, ...prev] : prev.filter((id) => id !== targetId)
        );
        setFollowingCount((c) => Math.max(0, c + (wasFollowing ? 1 : -1)));
        showToast(res.error || (isEnUi ? 'Failed to update follow.' : 'Gagal memperbarui status ikuti.'), 'error');
        return;
      }
      void openFollowGraph(followModalTab || 'following');
    },
    [user?.id, myFollowingIds, showToast, isEnUi, openFollowGraph, followModalTab]
  );

  const updatePref = <K extends keyof UserPreferences>(key: K, value: UserPreferences[K]) => {
    setPrefs((prev) => {
      const next = { ...prev, [key]: value };
      try {
        window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
    showToast(value === 'en' ? 'Preference saved.' : 'Preferensi disimpan.');
  };

  const openEditPage = (options?: { openSecurity?: boolean }) => {
    if (!user) return;
    setProfileName(user.fullName || '');
    setProfileBio(user.bio || '');
    setProfileAvatar(user.avatarUrl || null);
    setProfileBanner(user.bannerUrl || null);
    setEditLocation(extraMeta.location);
    setEditWebsite(extraMeta.website);
    setSaveError(null);
    setCurrentPassword('');
    setNewPassword('');
    setShowPasswordCard(Boolean(options?.openSecurity));
    setViewMode('edit');
  };

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingAvatar(true);
    try {
      const compressed = await compressAvatarImageFile(file);
      setProfileAvatar(compressed);
      showToast(isEnUi ? 'Photo ready. Tap Save.' : 'Foto siap. Tekan Simpan.');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Gagal memproses foto profil.', 'error');
    } finally {
      setProcessingAvatar(false);
    }
  };

  const handleBannerFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setProcessingBanner(true);
    try {
      const compressed = await compressBannerImageFile(file);
      setProfileBanner(compressed);
      showToast(isEnUi ? 'Background ready. Tap Save.' : 'Latar profil siap. Tekan Simpan.');
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Gagal memproses background profil.', 'error');
    } finally {
      setProcessingBanner(false);
    }
  };

  const handleSaveProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user) return;
    setSavingProfile(true);
    setSaveError(null);
    try {
      const res = await authApi.updateProfile({
        fullName: profileName.trim(),
        bio: profileBio.trim() || null,
        avatarUrl: profileAvatar,
        bannerUrl: profileBanner,
      });
      setUser(res.user);
      const nextMeta: ExtraProfileMeta = {
        location: editLocation.trim(),
        website: editWebsite.trim(),
      };
      setExtraMeta(nextMeta);
      saveExtraMeta(user.id, nextMeta);
      showToast(isEnUi ? 'Profile updated.' : 'Profil berhasil diperbarui.');
      setViewMode('overview');
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : isEnUi
            ? 'Failed to update profile.'
            : 'Gagal memperbarui profil.';
      setSaveError(message);
      showToast(message, 'error');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPassword(true);
    try {
      await authApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setShowPasswordCard(false);
      showToast(isEnUi ? 'Password updated.' : 'Password berhasil diperbarui.');
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : isEnUi
            ? 'Failed to update password.'
            : 'Gagal mengubah password.';
      showToast(message, 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleEngagePost = useCallback(
    async (kind: 'like' | 'repost' | 'bookmark', item: UserProfilePostItem) => {
      if (!user) return;
      const res = await toggleSocialEngagement(item.id, item.room, kind, 'user');
      if (!res.ok || !res.engagement) {
        showToast(res.error || (isEnUi ? 'Failed to update.' : 'Gagal memperbarui interaksi.'), 'error');
        return;
      }
      const nextEng = res.engagement;
      const patch = (list: UserProfilePostItem[]) =>
        list.map((p) => (p.id === item.id ? { ...p, engagement: nextEng } : p));
      setFeedPosts(patch);
      setFeedReplies(patch);
      setFeedMedia(patch);
      setFeedLikes((prev) => {
        if (kind === 'like') {
          if (res.active) {
            return prev.some((p) => p.id === item.id)
              ? patch(prev)
              : [{ ...item, engagement: nextEng }, ...prev];
          }
          return prev.filter((p) => p.id !== item.id);
        }
        return patch(prev);
      });
      setFeedBookmarks((prev) => {
        if (kind === 'bookmark') {
          if (res.active) {
            showToast(isEnUi ? 'Saved to bookmarks.' : 'Disimpan ke marka.');
            return prev.some((p) => p.id === item.id)
              ? patch(prev)
              : [{ ...item, engagement: nextEng }, ...prev];
          }
          showToast(isEnUi ? 'Removed from bookmarks.' : 'Dihapus dari marka.');
          return prev.filter((p) => p.id !== item.id);
        }
        return patch(prev);
      });
    },
    [user, showToast, isEnUi]
  );

  const handlePinPost = useCallback(
    async (item: UserProfilePostItem) => {
      if (!user) return;
      const res = await toggleSocialEngagement(item.id, item.room, 'pin', 'user');
      if (!res.ok) {
        showToast(res.error || (isEnUi ? 'Failed to pin post.' : 'Gagal menyematkan postingan.'), 'error');
        return;
      }
      setPinnedPostId(res.pinned ? item.id : null);
      showToast(
        res.pinned
          ? isEnUi
            ? 'Pinned to profile.'
            : 'Disematkan di profil.'
          : isEnUi
            ? 'Unpinned from profile.'
            : 'Sematan dilepas.'
      );
    },
    [user, showToast, isEnUi]
  );

  const handleCopyPostText = useCallback(
    async (text: string) => {
      if (!text.trim()) return;
      try {
        await navigator.clipboard.writeText(text);
        showToast(isEnUi ? 'Text copied.' : 'Teks berhasil disalin.');
      } catch {
        showToast(isEnUi ? 'Unable to copy text.' : 'Tidak dapat menyalin teks.', 'error');
      }
    },
    [showToast, isEnUi]
  );

  const handleSharePost = useCallback(
    async (item: UserProfilePostItem) => {
      const url = `${window.location.origin}/?tab=messages&post=${encodeURIComponent(item.id)}`;
      try {
        if (navigator.share) {
          await navigator.share({
            title: `${item.sender} di MasterFX`,
            text: item.text.slice(0, 160),
            url,
          });
          return;
        }
      } catch {
        // fallback clipboard
      }
      try {
        await navigator.clipboard.writeText(url);
        showToast(isEnUi ? 'Link copied.' : 'Tautan postingan disalin.');
      } catch {
        showToast(isEnUi ? 'Unable to copy link.' : 'Tidak dapat menyalin tautan.', 'error');
      }
    },
    [showToast, isEnUi]
  );

  const toQuotedRef = useCallback(
    (item: UserProfilePostItem): QuotedPostRef => ({
      id: item.id,
      room: item.room || DEFAULT_PUBLIC_CHANNEL_ID,
      senderId: item.senderId,
      sender: item.sender,
      senderHandle: buildSocialHandle(item.sender),
      senderAvatarUrl: item.senderId === user?.id ? user?.avatarUrl || undefined : undefined,
      ...(item.isAdmin ? { senderIsAdmin: true } : {}),
      text: item.text,
      ...(item.imageDataUrl ? { imageDataUrl: item.imageDataUrl } : {}),
      createdAt: new Date(item.createdAt).toISOString(),
      ...(item.signal ? { signal: item.signal } : {}),
    }),
    [user?.id, user?.avatarUrl]
  );

  const handleComposerSubmit = useCallback(
    async (payload: { text: string; imageDataUrl?: string }): Promise<boolean> => {
      if (!user || !composerModal) return false;
      const room =
        composerModal.replyToItem?.room ||
        composerModal.quotedPost?.room ||
        DEFAULT_PUBLIC_CHANNEL_ID;
      const clientMsgId = `prof_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const wire: Record<string, unknown> = {
        id: clientMsgId,
        clientMsgId,
        sender: user.fullName || user.username || 'Trader',
        senderId: user.id,
        avatarUrl: user.avatarUrl || undefined,
        isAdmin: isAdminRole(user.role),
        text: payload.text,
        createdAt: new Date().toISOString(),
      };
      if (payload.imageDataUrl) wire.imageDataUrl = payload.imageDataUrl;
      if (composerModal.mode === 'reply' && composerModal.replyToItem) {
        wire.replyTo = {
          id: composerModal.replyToItem.id,
          sender: composerModal.replyToItem.sender,
          senderIsAdmin: composerModal.replyToItem.isAdmin,
          text: (composerModal.replyToItem.text || '').slice(0, 140),
        };
      }
      if (composerModal.mode === 'quote' && composerModal.quotedPost) {
        wire.quotedPost = composerModal.quotedPost;
      }

      const res = await persistCommunityMessage(room, wire);
      if (res?.error) {
        showToast(res.error, 'error');
        return false;
      }
      showToast(
        composerModal.mode === 'reply'
          ? isEnUi
            ? 'Reply sent.'
            : 'Balasan terkirim.'
          : composerModal.mode === 'quote'
            ? isEnUi
              ? 'Quote posted.'
              : 'Kutipan diposting.'
            : isEnUi
              ? 'Post published.'
              : 'Postingan diterbitkan.'
      );
      void loadUserFeed(user.id);
      return true;
    },
    [user, composerModal, showToast, isEnUi, loadUserFeed]
  );

  const handleDeleteProfilePost = useCallback(
    async (item: UserProfilePostItem) => {
      if (!user) return;
      const res = await persistCommunityDelete(item.room || DEFAULT_PUBLIC_CHANNEL_ID, [
        `id:${item.id}`,
        item.id,
      ]);
      if (!res.ok) {
        showToast(
          res.error || (isEnUi ? 'Failed to delete post.' : 'Gagal menghapus postingan.'),
          'error'
        );
        return;
      }
      const rm = (list: UserProfilePostItem[]) => list.filter((p) => p.id !== item.id);
      setFeedPosts(rm);
      setFeedReplies(rm);
      setFeedMedia(rm);
      setFeedLikes(rm);
      setFeedBookmarks(rm);
      if (pinnedPostId === item.id) setPinnedPostId(null);
      showToast(isEnUi ? 'Post deleted.' : 'Postingan dihapus.');
    },
    [user, pinnedPostId, showToast, isEnUi]
  );

  const orderedPosts = useMemo(() => {
    if (!pinnedPostId) return feedPosts;
    const pinned = feedPosts.find((p) => p.id === pinnedPostId);
    if (!pinned) return feedPosts;
    return [pinned, ...feedPosts.filter((p) => p.id !== pinnedPostId)];
  }, [feedPosts, pinnedPostId]);

  const activeServerLabel =
    MASTERFX_SERVERS.find((s) => s.id === activeServerId)?.label ||
    (isEnUi ? 'Primary' : 'Utama');

  const inputCls =
    'w-full h-11 px-3.5 rounded-xl text-[14px] bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:border-[#ea580c] dark:focus:border-[#fb923c] transition-colors outline-none';
  const labelCls =
    'block text-[12px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1.5';

  const renderPostItem = (item: UserProfilePostItem, tabContext: ProfileTabId) => {
    const isMine = Boolean(user && item.senderId === user.id);
    const isPinned = tabContext === 'posts' && Boolean(pinnedPostId && item.id === pinnedPostId);
    const repostedByLabel =
      tabContext === 'posts' && item.repostedByUser
        ? isEnUi
          ? 'You reposted'
          : 'Anda memposting ulang'
        : null;

    return (
      <XPostCard
        key={`${tabContext}_${item.id}`}
        id={item.id}
        room={item.room || DEFAULT_PUBLIC_CHANNEL_ID}
        senderId={item.senderId}
        senderName={isMine ? user?.fullName || item.sender : item.sender}
        senderAvatarUrl={isMine ? user?.avatarUrl || undefined : undefined}
        senderIsAdmin={isMine ? isAdmin || item.isAdmin : item.isAdmin}
        createdAt={item.createdAt}
        text={item.text}
        imageDataUrl={item.imageDataUrl}
        signalNode={item.signal ? renderMiniSignalCard(item.signal) : undefined}
        quotedPost={item.quotedPost}
        replyToSender={item.replyTo?.sender}
        replyCount={item.replyCount}
        engagement={item.engagement}
        isPinned={isPinned}
        repostedByLabel={repostedByLabel}
        isMine={isMine}
        canDelete={isMine || isAdmin}
        canPin={isMine}
        onOpenThread={() => onNavigate('messages')}
        onOpenProfile={() => {
          if (!isMine && item.senderId) {
            setProfileModalTarget({
              userId: item.senderId,
              displayName: item.sender,
              isAdmin: item.isAdmin,
            });
          }
        }}
        onImageClick={(src) =>
          setLightboxImage({
            src,
            caption: item.text || undefined,
            date: formatShortPostDate(item.createdAt, isEnUi),
          })
        }
        onReply={() => setComposerModal({ mode: 'reply', replyToItem: item })}
        onToggleRepost={() => void handleEngagePost('repost', item)}
        onQuote={() => setComposerModal({ mode: 'quote', quotedPost: toQuotedRef(item) })}
        onToggleLike={() => void handleEngagePost('like', item)}
        onToggleBookmark={() => void handleEngagePost('bookmark', item)}
        onTogglePin={isMine ? () => void handlePinPost(item) : undefined}
        onShare={() => void handleSharePost(item)}
        onCopyText={() => void handleCopyPostText(item.text)}
        onCopyLink={() => void handleSharePost(item)}
        onDelete={isMine || isAdmin ? () => void handleDeleteProfilePost(item) : undefined}
      />
    );
  };

  const renderEmptyState = (title: string, subtitle: string, showCta = false) => (
    <div className="px-6 py-14 text-center max-w-sm mx-auto">
      <p className="text-[16px] font-bold text-[#131722] dark:text-white">{title}</p>
      <p className="text-[13.5px] text-neutral-500 dark:text-neutral-400 mt-1.5 leading-relaxed">
        {subtitle}
      </p>
      {showCta && (
        <button
          type="button"
          onClick={() => onNavigate('messages')}
          className="mt-4 h-9 px-5 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-[13px] font-semibold transition-colors cursor-pointer"
        >
          {isEnUi ? 'Go to Community' : 'Buka Komunitas'}
        </button>
      )}
    </div>
  );

  // EDIT PROFILE MODE (MasterFX Floating Split-Capsule Header)
  if (viewMode === 'edit' && user) {
    const activeBannerVal = profileBanner || PROFILE_BANNER_PRESETS[0].id;
    return (
      <div className="w-full h-full flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] overflow-hidden font-['Plus_Jakarta_Sans',sans-serif] relative select-text">
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
          <div className="pointer-events-none max-w-3xl mx-auto w-full flex items-center justify-between gap-2">
            <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setViewMode('overview')}
                aria-label={isEnUi ? 'Close' : 'Tutup'}
                className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-transform"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="min-w-0">
                <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5">
                  {isEnUi ? 'PROFILE' : 'PROFIL'}
                </span>
                <h1 className="text-[13px] sm:text-sm font-black tracking-tight uppercase leading-tight truncate">
                  {isEnUi ? 'Edit Profile' : 'Edit Profil'}
                </h1>
              </div>
            </div>

            <div className="pointer-events-auto relative h-[50px] shrink-0 rounded-full fintech-capsule p-[5px] flex items-center">
              <button
                type="button"
                onClick={() => void handleSaveProfile()}
                disabled={savingProfile || processingAvatar || processingBanner}
                className="h-[38px] px-5 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white disabled:opacity-50 text-[12.5px] font-black uppercase tracking-wide flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
              >
                {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isEnUi ? 'Save' : 'Simpan'}
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto pt-[calc(64px+max(8px,env(safe-area-inset-top,8px)))] pb-28">
          <div className="max-w-2xl mx-auto w-full">
            {saveError && (
              <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-[13px] font-medium">
                {saveError}
              </div>
            )}

            <div className="relative">
              <ProfileBanner bannerUrl={profileBanner} className="w-full h-36 sm:h-44">
                <div className="absolute inset-0 bg-black/25 flex items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => bannerFileInputRef.current?.click()}
                    disabled={processingBanner}
                    title={isEnUi ? 'Change background' : 'Ganti latar belakang'}
                    className="w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {processingBanner ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <ImagePlus className="w-4 h-4" />
                    )}
                  </button>
                  {profileBanner && (
                    <button
                      type="button"
                      onClick={() => setProfileBanner(null)}
                      title={isEnUi ? 'Remove background' : 'Hapus latar belakang'}
                      className="w-10 h-10 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </ProfileBanner>

              <input
                ref={bannerFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleBannerFileChange}
                className="hidden"
              />
              <input
                ref={avatarFileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleAvatarFileChange}
                className="hidden"
              />

              <div className="px-4 flex items-end justify-between -mt-11 sm:-mt-12 relative z-10">
                <div className="relative inline-block">
                  <div className="rounded-full ring-4 ring-white dark:ring-[#131722] bg-white dark:bg-[#1e222d] overflow-hidden">
                    <UserAvatar
                      src={profileAvatar}
                      name={profileName || user.fullName || user.username}
                      seed={user.id}
                      size="xl"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => avatarFileInputRef.current?.click()}
                    disabled={processingAvatar}
                    aria-label={isEnUi ? 'Change photo' : 'Ganti foto profil'}
                    className="absolute inset-0 rounded-full bg-black/35 hover:bg-black/50 text-white flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60"
                  >
                    {processingAvatar ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Camera className="w-5 h-5" />
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-2 pb-1">
                  <button
                    type="button"
                    onClick={() => avatarFileInputRef.current?.click()}
                    disabled={processingAvatar}
                    className="h-8 px-3.5 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-[12.5px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    {isEnUi ? 'Photo' : 'Foto'}
                  </button>
                  {profileAvatar && (
                    <button
                      type="button"
                      onClick={() => setProfileAvatar(null)}
                      className="h-8 px-3 rounded-full border border-neutral-300 dark:border-[#363c4d] text-[12.5px] font-semibold text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-[#1e222d] flex items-center gap-1 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {isEnUi ? 'Remove' : 'Hapus'}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="px-4 pt-5 pb-2">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                  {isEnUi ? 'Profile Background Theme' : 'Tema Background Profil'}
                </span>
                <span className="text-[11px] text-neutral-400">
                  {isEnUi ? 'Or upload photo above' : 'Atau unggah foto di atas'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {PROFILE_BANNER_PRESETS.map((preset) => {
                  const selected = activeBannerVal === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setProfileBanner(preset.id)}
                      className={`relative h-11 rounded-xl overflow-hidden text-[11px] font-bold text-white flex items-center justify-center transition-all cursor-pointer ${
                        selected
                          ? 'ring-2 ring-[#ea580c] ring-offset-2 ring-offset-white dark:ring-offset-[#131722]'
                          : 'opacity-85 hover:opacity-100'
                      }`}
                      style={{ background: preset.background }}
                    >
                      {preset.overlay && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-0 pointer-events-none"
                          style={
                            preset.id === 'preset:carbon-grid'
                              ? { backgroundImage: preset.overlay, backgroundSize: '18px 18px' }
                              : { background: preset.overlay }
                          }
                        />
                      )}
                      <span className="relative z-10 drop-shadow-sm">{preset.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <form onSubmit={handleSaveProfile} className="px-4 pt-4 space-y-4">
              <div>
                <label className={labelCls}>{isEnUi ? 'Full Name' : 'Nama Lengkap'}</label>
                <input
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  maxLength={60}
                  required
                  placeholder={isEnUi ? 'Your display name' : 'Nama tampilan Anda'}
                  className={inputCls}
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-[12px] font-semibold text-neutral-600 dark:text-neutral-400">
                    Bio
                  </label>
                  <span className="text-[11px] font-mono-num text-neutral-400">
                    {profileBio.length}/500
                  </span>
                </div>
                <textarea
                  value={profileBio}
                  onChange={(e) => setProfileBio(e.target.value)}
                  maxLength={500}
                  rows={3}
                  placeholder={
                    isEnUi
                      ? 'Share your trading style, favorite pairs, or experience.'
                      : 'Ceritakan gaya trading, pair favorit, atau pengalaman Anda.'
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl text-[14px] bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:border-[#ea580c] dark:focus:border-[#fb923c] transition-colors outline-none resize-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={labelCls}>{isEnUi ? 'Location' : 'Lokasi'}</label>
                  <input
                    type="text"
                    value={editLocation}
                    onChange={(e) => setEditLocation(e.target.value)}
                    maxLength={60}
                    placeholder={isEnUi ? 'e.g. Jakarta, Indonesia' : 'Contoh: Jakarta, Indonesia'}
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>{isEnUi ? 'Website' : 'Situs Web'}</label>
                  <input
                    type="text"
                    value={editWebsite}
                    onChange={(e) => setEditWebsite(e.target.value)}
                    maxLength={120}
                    placeholder="masterfx.web.id"
                    className={inputCls}
                  />
                </div>
              </div>

              <div className="pt-1 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setViewMode('overview')}
                  className="flex-1 h-10 rounded-full border border-neutral-300 dark:border-[#363c4d] text-[13.5px] font-semibold text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#1e222d] transition-colors cursor-pointer"
                >
                  {isEnUi ? 'Cancel' : 'Batal'}
                </button>
                <button
                  type="submit"
                  disabled={savingProfile || processingAvatar || processingBanner}
                  className="flex-1 h-10 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-[13.5px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
                  {isEnUi ? 'Save Changes' : 'Simpan Perubahan'}
                </button>
              </div>
            </form>

            <div className="mx-4 mt-6 rounded-2xl border border-neutral-200 dark:border-[#2a2e39] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowPasswordCard((v) => !v)}
                className="w-full px-4 py-3.5 flex items-center justify-between text-left hover:bg-neutral-50 dark:hover:bg-[#1e222d] transition-colors cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <KeyRound className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                  <span className="text-[13.5px] font-bold">
                    {isEnUi ? 'Security & Password' : 'Keamanan & Password'}
                  </span>
                </div>
                <ChevronRight
                  className={`w-4 h-4 text-neutral-400 transition-transform ${
                    showPasswordCard ? 'rotate-90' : ''
                  }`}
                />
              </button>
              {showPasswordCard && (
                <form
                  onSubmit={handleChangePassword}
                  className="px-4 pb-4 pt-1 border-t border-neutral-100 dark:border-[#222631] space-y-3"
                >
                  <div>
                    <label className={labelCls}>
                      {isEnUi ? 'Current Password' : 'Password Saat Ini'}
                    </label>
                    <input
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      required
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>
                      {isEnUi ? 'New Password' : 'Password Baru'}
                    </label>
                    <input
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      minLength={6}
                      className={inputCls}
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={savingPassword}
                    className="w-full h-10 rounded-full bg-[#131722] dark:bg-white text-white dark:text-[#131722] text-[13.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {savingPassword && <Loader2 className="w-4 h-4 animate-spin" />}
                    {isEnUi ? 'Update Password' : 'Perbarui Password'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </main>

        {toast && (
          <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full text-[13px] font-semibold shadow-lg flex items-center gap-2 bg-[#131722] dark:bg-white text-white dark:text-[#131722] whitespace-nowrap">
            {toast.tone === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600" />
            ) : (
              <X className="w-4 h-4 text-rose-400 dark:text-rose-600" />
            )}
            <span>{toast.msg}</span>
          </div>
        )}
      </div>
    );
  }

  // OVERVIEW MODE (MasterFX Floating Split-Capsule Header + Detached Navigation Menu)
  const displayName = user?.fullName || user?.username || 'MasterFX Trader';
  const usernameHandle = user?.username || 'trader';
  const activeFeedList =
    activeTab === 'posts'
      ? orderedPosts
      : activeTab === 'replies'
        ? feedReplies
        : activeTab === 'likes'
          ? feedLikes
          : activeTab === 'bookmarks'
            ? feedBookmarks
            : [];

  return (
    <div className="w-full h-full flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] overflow-hidden font-['Plus_Jakarta_Sans',sans-serif] relative select-text">
      {/* MasterFX Signature Floating Split-Capsule Header */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-3xl mx-auto w-full flex items-center justify-between gap-2">
          {/* Left Capsule: Menu Title Only (No Back Arrow, No Account Name) */}
          <div className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0">
            <div className="w-[38px] h-[38px] rounded-full fintech-pill-inactive flex items-center justify-center shrink-0">
              <UserIcon className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
            </div>
            <div className="min-w-0">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5">
                MASTERFX
              </span>
              <h1 className="text-[13.5px] sm:text-sm font-black uppercase tracking-tight leading-tight truncate text-[#131722] dark:text-white">
                {isEnUi ? 'PROFILE' : 'PROFIL'}
              </h1>
            </div>
          </div>

          {/* Right Capsule: Single Hamburger Navigation Trigger */}
          <div className="pointer-events-auto relative h-[50px] shrink-0 rounded-full fintech-capsule p-[5px] flex items-center">
            <button
              id="btn_profile_hamburger_menu"
              type="button"
              onClick={() => setShowNavMenu(true)}
              aria-label={isEnUi ? 'Open navigation menu' : 'Buka menu navigasi'}
              aria-expanded={showNavMenu}
              title={isEnUi ? 'Menu' : 'Menu'}
              className="w-[38px] h-[38px] rounded-full flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] transition-colors cursor-pointer active:scale-95"
            >
              <Menu className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
      </header>

      {/* Scrollable Profile Feed */}
      <main
        ref={mainScrollRef}
        className="flex-1 overflow-y-auto pt-[calc(64px+max(8px,env(safe-area-inset-top,8px)))] pb-28"
      >
        <div className="max-w-2xl mx-auto w-full min-h-full">
          {isLoading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-2 text-neutral-400">
              <Loader2 className="w-6 h-6 animate-spin text-[#ea580c]" />
              <span className="text-[13px]">
                {isEnUi ? 'Loading profile...' : 'Memuat profil...'}
              </span>
            </div>
          ) : !user ? (
            <div className="px-6 py-16 text-center max-w-sm mx-auto">
              <div className="w-16 h-16 rounded-full bg-orange-50 dark:bg-orange-500/10 border border-orange-200/70 dark:border-orange-500/30 flex items-center justify-center mx-auto mb-4">
                <UserIcon className="w-7 h-7 text-[#ea580c] dark:text-[#fb923c]" />
              </div>
              <h2 className="text-[19px] font-extrabold text-[#131722] dark:text-white">
                {isEnUi ? 'Sign in to MasterFX' : 'Masuk ke Akun MasterFX'}
              </h2>
              <p className="text-[13.5px] text-neutral-500 dark:text-neutral-400 mt-1.5 leading-relaxed">
                {isEnUi
                  ? 'Manage your profile, posts, replies, media, bookmarks, and server preferences.'
                  : 'Kelola profil, postingan, balasan, media, marka, dan preferensi server Anda.'}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('account')}
                className="mt-5 h-10 px-6 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-[14px] font-bold transition-colors cursor-pointer"
              >
                {isEnUi ? 'Sign In / Register' : 'Masuk / Daftar'}
              </button>
            </div>
          ) : (
            <>
              {/* Cover Banner */}
              <ProfileBanner bannerUrl={user.bannerUrl} className="w-full h-32 sm:h-40" />

              {/* Overlapping Avatar & Edit Profile Button */}
              <div className="px-4 flex items-end justify-between -mt-10 sm:-mt-12 relative z-10">
                <button
                  type="button"
                  onClick={() => {
                    if (user.avatarUrl) {
                      setLightboxImage({ src: user.avatarUrl, caption: displayName });
                    } else {
                      openEditPage();
                    }
                  }}
                  aria-label={isEnUi ? 'View avatar' : 'Lihat foto profil'}
                  className="rounded-full ring-4 ring-white dark:ring-[#131722] bg-white dark:bg-[#1e222d] overflow-hidden cursor-pointer shadow-sm"
                >
                  <UserAvatar
                    src={user.avatarUrl}
                    name={displayName}
                    seed={user.id}
                    size="xl"
                    className="sm:!w-24 sm:!h-24"
                  />
                </button>

                <button
                  type="button"
                  onClick={() => openEditPage()}
                  className="h-9 px-4.5 mb-0.5 rounded-full border border-neutral-300 dark:border-[#3b4152] bg-white dark:bg-[#131722] hover:bg-neutral-50 dark:hover:bg-[#1e222d] text-[13.5px] font-bold text-[#131722] dark:text-white transition-colors cursor-pointer"
                >
                  {isEnUi ? 'Edit profile' : 'Edit profil'}
                </button>
              </div>

              {/* Identity, Bio, Meta & X.com Follow Counts */}
              <div className="px-4 pt-3 pb-3.5">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <h2 className="text-[20px] font-extrabold leading-tight tracking-tight text-[#131722] dark:text-white">
                    {displayName}
                  </h2>
                  {isAdmin && (
                    <BadgeCheck className="w-[18px] h-[18px] text-[#1d9bf0] shrink-0 fill-[#1d9bf0]/15" />
                  )}
                  {isAdmin && (
                    <span className="ml-0.5 px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-500/15 text-[#ea580c] dark:text-[#fb923c] text-[10.5px] font-bold uppercase tracking-wider">
                      Admin
                    </span>
                  )}
                </div>
                <p className="text-[14px] text-neutral-500 dark:text-neutral-400 leading-snug">
                  @{usernameHandle}
                </p>

                {user.bio ? (
                  <p className="mt-2.5 text-[14.5px] leading-[1.45] text-[#131722] dark:text-[#e5e5e5] whitespace-pre-wrap break-words">
                    {user.bio}
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => openEditPage()}
                    className="mt-2 text-[13.5px] text-neutral-400 dark:text-neutral-500 hover:text-[#ea580c] dark:hover:text-[#fb923c] transition-colors cursor-pointer"
                  >
                    {isEnUi
                      ? '+ Add a short bio about yourself'
                      : '+ Tambahkan bio singkat tentang Anda'}
                  </button>
                )}

                <div className="mt-2.5 flex items-center flex-wrap gap-x-3.5 gap-y-1 text-[13px] text-neutral-500 dark:text-neutral-400">
                  {extraMeta.location && (
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 shrink-0" />
                      {extraMeta.location}
                    </span>
                  )}
                  {extraMeta.website && (
                    <a
                      href={formatWebsiteHref(extraMeta.website)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#ea580c] dark:text-[#fb923c] hover:underline"
                    >
                      <Link2 className="w-3.5 h-3.5 shrink-0" />
                      {formatWebsiteLabel(extraMeta.website)}
                    </a>
                  )}
                  <span className="inline-flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 shrink-0" />
                    {isEnUi ? 'Joined ' : 'Bergabung '}
                    {formatJoinedDate(user.createdAt, isEnUi)}
                  </span>
                </div>

                {/* Clickable X.com Follow Counts */}
                <div className="mt-2.5 flex items-center flex-wrap gap-x-4 gap-y-1 text-[14px]">
                  <button
                    type="button"
                    onClick={() => void openFollowGraph('following')}
                    className="hover:underline cursor-pointer"
                  >
                    <strong className="font-extrabold font-mono-num text-[#131722] dark:text-white">
                      {followingCount.toLocaleString('id-ID')}
                    </strong>{' '}
                    <span className="text-neutral-500 dark:text-neutral-400">
                      {isEnUi ? 'Following' : 'Mengikuti'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void openFollowGraph('followers')}
                    className="hover:underline cursor-pointer"
                  >
                    <strong className="font-extrabold font-mono-num text-[#131722] dark:text-white">
                      {followersCount.toLocaleString('id-ID')}
                    </strong>{' '}
                    <span className="text-neutral-500 dark:text-neutral-400">
                      {isEnUi ? 'Followers' : 'Pengikut'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Sticky 5-Tab Bar (Evenly Spaced Without Clipping) */}
              <div className="sticky top-0 z-20 bg-white/95 dark:bg-[#131722]/95 backdrop-blur-md border-b border-neutral-200/80 dark:border-[#222631] flex items-center justify-between px-1 overflow-x-auto no-scrollbar select-none">
                {(
                  [
                    { id: 'posts', label: isEnUi ? 'Posts' : 'Postingan' },
                    { id: 'replies', label: isEnUi ? 'Replies' : 'Balasan' },
                    { id: 'media', label: 'Media' },
                    { id: 'likes', label: isEnUi ? 'Likes' : 'Suka' },
                    { id: 'bookmarks', label: isEnUi ? 'Bookmarks' : 'Marka' },
                  ] as Array<{ id: ProfileTabId; label: string }>
                ).map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative flex-auto h-11 px-1.5 sm:px-2.5 flex items-center justify-center text-[12px] sm:text-[13.5px] whitespace-nowrap transition-colors cursor-pointer hover:bg-neutral-50 dark:hover:bg-[#1a1e29] ${
                        isActive
                          ? 'font-extrabold text-[#131722] dark:text-white'
                          : 'font-medium text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      <span>{tab.label}</span>
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-0 left-1/2 -translate-x-1/2 w-10 h-[3px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Tab Content */}
              {feedLoading && feedPosts.length === 0 && feedReplies.length === 0 ? (
                <div className="py-14 flex flex-col items-center gap-2 text-neutral-400">
                  <Loader2 className="w-5 h-5 animate-spin text-[#ea580c]" />
                  <span className="text-[13px]">
                    {isEnUi ? 'Loading activity...' : 'Memuat aktivitas...'}
                  </span>
                </div>
              ) : feedError ? (
                <div className="px-6 py-10 text-center">
                  <p className="text-[13.5px] text-rose-600 dark:text-rose-400 font-medium">
                    {feedError}
                  </p>
                  <button
                    type="button"
                    onClick={() => void loadUserFeed(user.id)}
                    className="mt-3 h-8 px-4 rounded-full border border-neutral-300 dark:border-[#363c4d] text-[12.5px] font-semibold hover:bg-neutral-50 dark:hover:bg-[#1e222d] cursor-pointer"
                  >
                    {isEnUi ? 'Retry' : 'Coba Lagi'}
                  </button>
                </div>
              ) : activeTab === 'media' ? (
                feedMedia.length === 0 ? (
                  renderEmptyState(
                    isEnUi ? 'No media yet' : 'Belum ada media',
                    isEnUi
                      ? 'Charts, screenshots, and images you share in community posts will appear here.'
                      : 'Gambar, tangkapan chart, atau foto yang Anda bagikan di komunitas akan muncul di sini.',
                    true
                  )
                ) : (
                  <div className="p-1.5 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {feedMedia.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          item.imageDataUrl &&
                          setLightboxImage({
                            src: item.imageDataUrl,
                            caption: item.text || undefined,
                            date: formatShortPostDate(item.createdAt, isEnUi),
                          })
                        }
                        className="relative aspect-square overflow-hidden rounded-lg bg-neutral-100 dark:bg-[#1e222d] cursor-pointer group"
                      >
                        <img
                          src={item.imageDataUrl}
                          alt={item.text ? item.text.slice(0, 40) : 'Media'}
                          loading="lazy"
                          className="w-full h-full object-cover block group-hover:scale-105 transition-transform duration-200"
                        />
                        {item.text && (
                          <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/70 to-transparent opacity-0 group-hover:opacity-100 transition-opacity">
                            <p className="text-[11px] text-white line-clamp-2 text-left">
                              {item.text}
                            </p>
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                )
              ) : activeFeedList.length === 0 ? (
                activeTab === 'posts'
                  ? renderEmptyState(
                      isEnUi ? 'No posts yet' : 'Belum ada postingan',
                      isEnUi
                        ? 'Your public posts, reposts, and trading signals will appear here.'
                        : 'Postingan publik, posting ulang, dan sinyal trading Anda akan tampil di sini.',
                      true
                    )
                  : activeTab === 'replies'
                    ? renderEmptyState(
                        isEnUi ? 'No replies yet' : 'Belum ada balasan',
                        isEnUi
                          ? 'Replies you send to other traders will be listed here.'
                          : 'Balasan yang Anda kirim kepada trader lain akan ditampilkan di sini.',
                        true
                      )
                    : activeTab === 'likes'
                      ? renderEmptyState(
                          isEnUi ? 'No liked posts yet' : 'Belum ada postingan disukai',
                          isEnUi
                            ? 'Tap the heart icon on any post to collect your favorites here.'
                            : 'Ketuk ikon hati pada postingan untuk menyimpannya di tab Suka.'
                        )
                      : renderEmptyState(
                          isEnUi ? 'No bookmarks yet' : 'Belum ada marka tersimpan',
                          isEnUi
                            ? 'Save posts privately with the bookmark icon. Only you can see this tab.'
                            : 'Simpan postingan secara pribadi dengan ikon marka. Hanya Anda yang melihat tab ini.'
                        )
              ) : (
                <div>{activeFeedList.map((item) => renderPostItem(item, activeTab))}</div>
              )}
            </>
          )}
        </div>
      </main>

      {/* Symmetrical Floating Stack: Scroll Buttons Perfectly Centered Above Compose FAB */}
      <div className="pointer-events-none fixed right-4 sm:right-6 bottom-[calc(76px+env(safe-area-inset-bottom,0px))] z-30 flex flex-col items-center gap-2.5">
        <FloatingScrollButtons containerRef={mainScrollRef} idPrefix="profile" embedded />
        {user && (
          <button
            id="btn_profile_compose_fab"
            type="button"
            onClick={() => setComposerModal({ mode: 'post' })}
            aria-label={isEnUi ? 'New post' : 'Buat postingan baru'}
            title={isEnUi ? 'New post' : 'Buat postingan'}
            className="pointer-events-auto w-13 h-13 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white shadow-lg flex items-center justify-center active:scale-95 transition-all cursor-pointer"
          >
            <Feather className="w-[22px] h-[22px]" />
          </button>
        )}
      </div>

      {/* Detached Floating Hamburger Navigation Menu (Centered with Margins on All Sides) */}
      <AnimatePresence>
        {showNavMenu && (
          <motion.div
            key="profile_nav_backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={() => setShowNavMenu(false)}
            className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[3px] flex items-center justify-center p-5 sm:p-8"
          >
            <motion.nav
              key="profile_nav_card"
              role="dialog"
              aria-modal="true"
              aria-label={isEnUi ? 'Account navigation menu' : 'Menu navigasi akun'}
              initial={{ opacity: 0, scale: 0.86 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[360px] max-h-[calc(100dvh-48px)] overflow-y-auto rounded-3xl bg-white dark:bg-[#161a24] border border-neutral-200/90 dark:border-[#2a2e39] shadow-[0_24px_64px_rgba(0,0,0,0.28)]"
            >
              {/* Top Identity Header */}
              <div className="p-5 pb-4 border-b border-neutral-100 dark:border-[#222631]">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {user ? (
                      <UserAvatar
                        src={user.avatarUrl}
                        name={displayName}
                        seed={user.id}
                        size="lg"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-orange-50 dark:bg-orange-500/15 border border-orange-200/70 dark:border-orange-500/30 flex items-center justify-center shrink-0">
                        <UserIcon className="w-5 h-5 text-[#ea580c] dark:text-[#fb923c]" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1 min-w-0">
                        <p className="text-[15.5px] font-extrabold text-[#131722] dark:text-white truncate">
                          {user ? displayName : isEnUi ? 'MasterFX Account' : 'Akun MasterFX'}
                        </p>
                        {isAdmin && (
                          <BadgeCheck className="w-4 h-4 text-[#1d9bf0] shrink-0 fill-[#1d9bf0]/15" />
                        )}
                      </div>
                      <p className="text-[12.5px] text-neutral-500 dark:text-neutral-400 truncate">
                        {user ? `@${usernameHandle}` : isEnUi ? 'Not signed in' : 'Belum masuk'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowNavMenu(false)}
                    aria-label={isEnUi ? 'Close menu' : 'Tutup menu'}
                    className="w-8 h-8 rounded-full bg-neutral-100 dark:bg-[#222735] hover:bg-neutral-200 dark:hover:bg-[#2d3344] text-neutral-600 dark:text-neutral-300 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {user && (
                  <div className="mt-3.5 flex items-center gap-4 text-[13px]">
                    <button
                      type="button"
                      onClick={() => {
                        setShowNavMenu(false);
                        void openFollowGraph('following');
                      }}
                      className="hover:underline cursor-pointer"
                    >
                      <strong className="font-extrabold font-mono-num text-[#131722] dark:text-white">
                        {followingCount.toLocaleString('id-ID')}
                      </strong>{' '}
                      <span className="text-neutral-500 dark:text-neutral-400">
                        {isEnUi ? 'Following' : 'Mengikuti'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowNavMenu(false);
                        void openFollowGraph('followers');
                      }}
                      className="hover:underline cursor-pointer"
                    >
                      <strong className="font-extrabold font-mono-num text-[#131722] dark:text-white">
                        {followersCount.toLocaleString('id-ID')}
                      </strong>{' '}
                      <span className="text-neutral-500 dark:text-neutral-400">
                        {isEnUi ? 'Followers' : 'Pengikut'}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* Navigation Items */}
              <div className="p-2.5 space-y-1">
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNavMenu(false);
                      onNavigate('admin');
                    }}
                    className="w-full px-3.5 py-3 rounded-2xl bg-gradient-to-r from-[#ea580c]/10 via-[#ea580c]/5 to-transparent dark:from-[#fb923c]/15 dark:via-[#fb923c]/5 border border-[#ea580c]/20 dark:border-[#fb923c]/25 hover:border-[#ea580c]/45 flex items-center gap-3 text-left transition-all cursor-pointer mb-1.5"
                  >
                    <div className="w-9 h-9 rounded-xl bg-[#ea580c] text-white flex items-center justify-center shrink-0 shadow-sm">
                      <ShieldCheck className="w-4.5 h-4.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[13.5px] font-extrabold text-[#131722] dark:text-white truncate">
                          {isEnUi ? 'Admin Console' : 'Panel Admin'}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[#ea580c]/15 text-[#ea580c] dark:text-[#fb923c] text-[9.5px] font-bold uppercase tracking-wider shrink-0">
                          Admin
                        </span>
                      </div>
                      <p className="text-[11.5px] text-neutral-500 dark:text-neutral-400 truncate">
                        {isEnUi ? 'Manage users, signals & system' : 'Kelola pengguna, sinyal & sistem'}
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                  </button>
                )}

                {user && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNavMenu(false);
                      openEditPage();
                    }}
                    className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-neutral-100/90 dark:hover:bg-[#1f2433] flex items-center gap-3 text-left transition-colors cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-xl bg-neutral-100 dark:bg-[#222735] text-[#131722] dark:text-neutral-200 flex items-center justify-center shrink-0">
                      <UserIcon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="text-[13.5px] font-bold text-[#131722] dark:text-white block">
                        {isEnUi ? 'Edit Profile' : 'Edit Profil'}
                      </span>
                      <span className="text-[11.5px] text-neutral-500 dark:text-neutral-400 block truncate">
                        {isEnUi ? 'Photo, banner, bio & links' : 'Foto, latar, bio & tautan'}
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                  </button>
                )}

                {user && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNavMenu(false);
                      setActiveTab('bookmarks');
                    }}
                    className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-neutral-100/90 dark:hover:bg-[#1f2433] flex items-center gap-3 text-left transition-colors cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-xl bg-neutral-100 dark:bg-[#222735] text-[#131722] dark:text-neutral-200 flex items-center justify-center shrink-0">
                      <Bookmark className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="text-[13.5px] font-bold text-[#131722] dark:text-white block">
                        {isEnUi ? 'Bookmarks' : 'Marka Tersimpan'}
                      </span>
                      <span className="text-[11.5px] text-neutral-500 dark:text-neutral-400 block truncate">
                        {isEnUi
                          ? `${feedBookmarks.length} saved posts`
                          : `${feedBookmarks.length} postingan tersimpan`}
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setShowNavMenu(false);
                    setShowSettingsSheet(true);
                  }}
                  className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-neutral-100/90 dark:hover:bg-[#1f2433] flex items-center gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-xl bg-neutral-100 dark:bg-[#222735] text-[#131722] dark:text-neutral-200 flex items-center justify-center shrink-0">
                    <Settings className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="text-[13.5px] font-bold text-[#131722] dark:text-white block">
                      {isEnUi ? 'Server & Language' : 'Server & Bahasa'}
                    </span>
                    <span className="text-[11.5px] text-neutral-500 dark:text-neutral-400 block truncate">
                      {activeServerLabel} · {prefs.language.toUpperCase()}
                    </span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={onToggleAppTheme}
                  className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-neutral-100/90 dark:hover:bg-[#1f2433] flex items-center gap-3 text-left transition-colors cursor-pointer"
                >
                  <div className="w-9 h-9 rounded-xl bg-neutral-100 dark:bg-[#222735] text-[#131722] dark:text-neutral-200 flex items-center justify-center shrink-0">
                    {appTheme === 'dark' ? (
                      <Sun className="w-4 h-4 text-amber-400" />
                    ) : (
                      <Moon className="w-4 h-4 text-indigo-500" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <span className="text-[13.5px] font-bold text-[#131722] dark:text-white block">
                      {isEnUi ? 'Appearance' : 'Tampilan'}
                    </span>
                    <span className="text-[11.5px] text-neutral-500 dark:text-neutral-400 block truncate">
                      {appTheme === 'dark'
                        ? isEnUi
                          ? 'Dark mode'
                          : 'Mode gelap'
                        : isEnUi
                          ? 'Light mode'
                          : 'Mode terang'}
                    </span>
                  </div>
                  <span className="px-2.5 py-1 rounded-full bg-neutral-100 dark:bg-[#222735] text-[11px] font-bold text-[#131722] dark:text-neutral-200 shrink-0">
                    {appTheme === 'dark' ? (isEnUi ? 'Dark' : 'Gelap') : isEnUi ? 'Light' : 'Terang'}
                  </span>
                </button>

                {user && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNavMenu(false);
                      openEditPage({ openSecurity: true });
                    }}
                    className="w-full px-3.5 py-2.5 rounded-2xl hover:bg-neutral-100/90 dark:hover:bg-[#1f2433] flex items-center gap-3 text-left transition-colors cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-xl bg-neutral-100 dark:bg-[#222735] text-[#131722] dark:text-neutral-200 flex items-center justify-center shrink-0">
                      <KeyRound className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <span className="text-[13.5px] font-bold text-[#131722] dark:text-white block">
                        {isEnUi ? 'Security & Password' : 'Keamanan & Password'}
                      </span>
                      <span className="text-[11.5px] text-neutral-500 dark:text-neutral-400 block truncate">
                        {isEnUi ? 'Update account password' : 'Ubah kata sandi akun'}
                      </span>
                    </div>
                    <ChevronRight className="w-4 h-4 text-neutral-400 shrink-0" />
                  </button>
                )}
              </div>

              {/* Bottom Action (Logout or Sign In) */}
              <div className="p-2.5 pt-1.5 border-t border-neutral-100 dark:border-[#222631]">
                {user ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNavMenu(false);
                      void logout();
                    }}
                    className="w-full px-3.5 py-2.5 rounded-2xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/35 flex items-center gap-3 text-left transition-colors cursor-pointer"
                  >
                    <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/40 flex items-center justify-center shrink-0">
                      <LogOut className="w-4 h-4" />
                    </div>
                    <span className="text-[13.5px] font-bold flex-1">
                      {isEnUi ? 'Log out' : 'Keluar'}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setShowNavMenu(false);
                      onNavigate('account');
                    }}
                    className="w-full h-11 rounded-2xl bg-[#ea580c] hover:bg-[#c2410c] text-white text-[13.5px] font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <UserIcon className="w-4 h-4" />
                    {isEnUi ? 'Sign In / Register' : 'Masuk / Daftar'}
                  </button>
                )}
              </div>
            </motion.nav>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Shared X.com Composer Modal */}
      {user && (
        <XPostComposerModal
          isOpen={Boolean(composerModal)}
          mode={composerModal?.mode || 'post'}
          currentUser={{
            id: user.id,
            name: displayName,
            username: user.username,
            avatarUrl: user.avatarUrl,
            isAdmin,
          }}
          replyTo={
            composerModal?.replyToItem
              ? {
                  id: composerModal.replyToItem.id,
                  sender: composerModal.replyToItem.sender,
                  senderId: composerModal.replyToItem.senderId,
                  senderAvatarUrl:
                    composerModal.replyToItem.senderId === user.id
                      ? user.avatarUrl || undefined
                      : undefined,
                  senderIsAdmin: composerModal.replyToItem.isAdmin,
                  text: composerModal.replyToItem.text,
                  createdAt: new Date(composerModal.replyToItem.createdAt).toISOString(),
                }
              : null
          }
          quotedPost={composerModal?.quotedPost || null}
          onClose={() => setComposerModal(null)}
          onSubmit={handleComposerSubmit}
        />
      )}

      {/* Followers / Following Modal */}
      {followModalTab && user && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setFollowModalTab(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md max-h-[82vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] shadow-2xl overflow-hidden"
          >
            <div className="shrink-0 px-4 h-14 border-b border-neutral-100 dark:border-[#222631] flex items-center justify-between">
              <div className="flex items-center gap-2 min-w-0">
                <Users className="w-4 h-4 text-[#ea580c]" />
                <h2 className="text-[15px] font-extrabold truncate">{displayName}</h2>
              </div>
              <button
                type="button"
                onClick={() => setFollowModalTab(null)}
                aria-label="Tutup"
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-[#1e222d] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="shrink-0 grid grid-cols-2 border-b border-neutral-100 dark:border-[#222631]">
              {(
                [
                  { id: 'following', label: isEnUi ? 'Following' : 'Mengikuti', count: followingCount },
                  { id: 'followers', label: isEnUi ? 'Followers' : 'Pengikut', count: followersCount },
                ] as Array<{ id: FollowModalTab; label: string; count: number }>
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFollowModalTab(t.id)}
                  className={`relative h-11 text-[13.5px] cursor-pointer ${
                    followModalTab === t.id
                      ? 'font-extrabold text-[#131722] dark:text-white'
                      : 'font-medium text-neutral-500'
                  }`}
                >
                  {t.label}{' '}
                  <span className="font-mono-num text-[12px] opacity-70">{t.count}</span>
                  {followModalTab === t.id && (
                    <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-14 h-[3px] rounded-full bg-[#ea580c]" />
                  )}
                </button>
              ))}
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto">
              {followGraphLoading ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-neutral-500">
                  <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
                  <span>{isEnUi ? 'Loading...' : 'Memuat daftar...'}</span>
                </div>
              ) : (
                (() => {
                  const list = followModalTab === 'following' ? followingList : followersList;
                  if (list.length === 0) {
                    return (
                      <div className="py-12 px-6 text-center text-[13px] text-neutral-500">
                        {followModalTab === 'following'
                          ? isEnUi
                            ? 'Not following anyone yet.'
                            : 'Belum mengikuti siapa pun.'
                          : isEnUi
                            ? 'No followers yet.'
                            : 'Belum ada pengikut.'}
                      </div>
                    );
                  }
                  return list.map((p) => {
                    const isSelf = p.id === user.id;
                    const isF = myFollowingIds.includes(p.id);
                    return (
                      <div
                        key={p.id}
                        className="px-4 py-3 border-b border-neutral-100 dark:border-[#222631] flex items-center gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setFollowModalTab(null);
                            setProfileModalTarget({
                              userId: p.id,
                              displayName: p.fullName,
                              avatarUrl: p.avatarUrl,
                              isAdmin: p.isVerified,
                            });
                          }}
                          className="flex items-center gap-3 flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <UserAvatar src={p.avatarUrl} name={p.fullName} seed={p.id} size="md" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1 min-w-0">
                              <span className="text-[14px] font-bold text-[#131722] dark:text-white truncate">
                                {p.fullName}
                              </span>
                              {p.isVerified && (
                                <BadgeCheck className="w-3.5 h-3.5 text-[#1d9bf0] shrink-0 fill-[#1d9bf0]/15" />
                              )}
                            </div>
                            <span className="block text-[12.5px] text-neutral-500 truncate">
                              @{p.username}
                            </span>
                          </div>
                        </button>
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => void handleToggleFollowInList(p.id)}
                            className={`h-8 px-3.5 rounded-full text-[12px] font-bold cursor-pointer shrink-0 transition-colors ${
                              isF
                                ? 'border border-neutral-300 dark:border-[#3b4152] text-[#131722] dark:text-white hover:border-rose-300 hover:text-rose-600'
                                : 'bg-[#131722] dark:bg-white text-white dark:text-[#131722]'
                            }`}
                          >
                            {isF ? (isEnUi ? 'Following' : 'Mengikuti') : isEnUi ? 'Follow' : 'Ikuti'}
                          </button>
                        )}
                      </div>
                    );
                  });
                })()
              )}
            </div>
          </div>
        </div>
      )}

      {/* Settings Modal Sheet (Server Switcher + Language + Theme) */}
      {showSettingsSheet && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowSettingsSheet(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#181c26] border border-neutral-200 dark:border-[#2a2e39] shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-neutral-100 dark:border-[#252a37] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Settings className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c]" />
                <h2 className="text-[15px] font-bold">
                  {isEnUi ? 'Server & Preferences' : 'Server & Preferensi'}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowSettingsSheet(false)}
                aria-label={isEnUi ? 'Close' : 'Tutup'}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-[#252a37] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5">
              <div>
                <div className="flex items-center justify-between mb-3">
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                    <Server className="w-3.5 h-3.5 text-[#ea580c]" />
                    Server
                  </span>
                  <span className="text-[12px] font-semibold text-[#ea580c] dark:text-[#fb923c]">
                    {activeServerLabel}
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2.5">
                  {MASTERFX_SERVERS.map((srv) => {
                    const isActive = activeServerId === srv.id;
                    const isPreloading = preloadServer?.id === srv.id;
                    return (
                      <button
                        key={srv.id}
                        type="button"
                        onClick={() => {
                          requestSwitchServer(srv);
                          setShowSettingsSheet(false);
                        }}
                        className={`h-12 rounded-2xl text-[15px] font-bold transition-all cursor-pointer flex items-center justify-center ${
                          isActive
                            ? 'bg-[#ea580c] text-white shadow-sm'
                            : isPreloading
                              ? 'bg-orange-50 dark:bg-orange-500/15 border border-[#ea580c] text-[#ea580c]'
                              : 'bg-neutral-50 dark:bg-[#222735] border border-neutral-200 dark:border-[#2e3445] text-[#131722] dark:text-white hover:border-[#ea580c]/50'
                        }`}
                      >
                        {srv.label.replace(/^Server\s*/i, '') || srv.label}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    requestSwitchServer(null);
                    setShowSettingsSheet(false);
                  }}
                  disabled={!activeServerId}
                  className={`mt-2.5 w-full h-10 rounded-xl text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors border ${
                    !activeServerId
                      ? 'bg-neutral-50 dark:bg-[#222735] border-neutral-200 dark:border-[#2e3445] text-neutral-400 cursor-default'
                      : 'bg-white dark:bg-[#1e222d] border-neutral-300 dark:border-[#363c4d] text-[#131722] dark:text-white hover:border-[#ea580c] cursor-pointer'
                  }`}
                >
                  <Home className="w-4 h-4" />
                  {isEnUi ? 'Primary Server (Home)' : 'Server Utama (Home)'}
                </button>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-neutral-100 dark:border-[#252a37]">
                <div className="flex items-center gap-2.5">
                  <Globe className="w-4 h-4 text-[#ea580c]" />
                  <div>
                    <p className="text-[13.5px] font-bold">{isEnUi ? 'Language' : 'Bahasa'}</p>
                    <p className="text-[11.5px] text-neutral-500 dark:text-neutral-400">
                      {isEnUi ? 'Preferred display language' : 'Bahasa tampilan aplikasi'}
                    </p>
                  </div>
                </div>
                <div className="p-1 rounded-full bg-neutral-100 dark:bg-[#222735] flex items-center">
                  {(['id', 'en'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => updatePref('language', lang)}
                      className={`px-3.5 h-7 rounded-full text-[12px] font-bold uppercase transition-all cursor-pointer ${
                        prefs.language === lang
                          ? 'bg-white dark:bg-[#131722] text-[#131722] dark:text-white shadow-sm'
                          : 'text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      {lang}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-neutral-100 dark:border-[#252a37]">
                <div className="flex items-center gap-2.5">
                  {appTheme === 'dark' ? (
                    <Moon className="w-4 h-4 text-[#ea580c]" />
                  ) : (
                    <Sun className="w-4 h-4 text-[#ea580c]" />
                  )}
                  <div>
                    <p className="text-[13.5px] font-bold">{isEnUi ? 'Appearance' : 'Tampilan'}</p>
                    <p className="text-[11.5px] text-neutral-500 dark:text-neutral-400">
                      {appTheme === 'dark'
                        ? isEnUi
                          ? 'Dark mode active'
                          : 'Mode gelap aktif'
                        : isEnUi
                          ? 'Light mode active'
                          : 'Mode terang aktif'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onToggleAppTheme}
                  className="h-8 px-4 rounded-full border border-neutral-300 dark:border-[#363c4d] text-[12.5px] font-semibold hover:bg-neutral-50 dark:hover:bg-[#222735] cursor-pointer"
                >
                  {appTheme === 'dark'
                    ? isEnUi
                      ? 'Switch Light'
                      : 'Ke Terang'
                    : isEnUi
                      ? 'Switch Dark'
                      : 'Ke Gelap'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Image Lightbox */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 bg-black/92 backdrop-blur-sm flex flex-col items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxImage(null)}
            aria-label={isEnUi ? 'Close preview' : 'Tutup pratinjau'}
            className="absolute top-4 right-4 w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={lightboxImage.src}
            alt={lightboxImage.caption || 'Preview'}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[82vh] rounded-xl object-contain shadow-2xl"
          />
          {(lightboxImage.caption || lightboxImage.date) && (
            <div onClick={(e) => e.stopPropagation()} className="mt-3 max-w-lg text-center px-3">
              {lightboxImage.caption && (
                <p className="text-[13.5px] text-white/95 line-clamp-3">
                  {lightboxImage.caption}
                </p>
              )}
              {lightboxImage.date && (
                <p className="text-[11.5px] text-white/60 mt-1">{lightboxImage.date}</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Other User Profile Modal */}
      <UserProfileModal
        target={profileModalTarget}
        currentUserId={user?.id || ''}
        isAuthenticated={Boolean(user)}
        onClose={() => setProfileModalTarget(null)}
        onSendMessage={() => {
          setProfileModalTarget(null);
          onNavigate('messages');
        }}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-24 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full text-[13px] font-semibold shadow-lg flex items-center gap-2 bg-[#131722] dark:bg-white text-white dark:text-[#131722] whitespace-nowrap">
          {toast.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600" />
          ) : (
            <X className="w-4 h-4 text-rose-400 dark:text-rose-600" />
          )}
          <span>{toast.msg}</span>
        </div>
      )}
    </div>
  );
};
