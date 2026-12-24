import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bookmark,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Copy,
  Globe,
  Heart,
  Home,
  ImagePlus,
  KeyRound,
  Link2,
  Loader2,
  LogOut,
  MapPin,
  MessageCircle,
  Moon,
  MoreHorizontal,
  Plus,
  Repeat2,
  Send,
  Server,
  Settings,
  Share,
  ShieldCheck,
  Sun,
  Trash2,
  TrendingDown,
  TrendingUp,
  User as UserIcon,
  X,
  Calendar,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { authApi } from '../services/authService';
import {
  compressAvatarImageFile,
  compressBannerImageFile,
  compressChatImageFile,
  DEFAULT_PUBLIC_CHANNEL_ID,
  fetchPublicUserPosts,
  persistCommunityDelete,
  persistCommunityMessage,
  PROFILE_BANNER_PRESETS,
  type UserProfilePostItem,
} from '../services/communityChatService';
import {
  buildSocialHandle,
  formatXShortTime,
  loadSocialIdList,
  renderSocialText,
  saveSocialIdList,
} from '../utils/socialText';
import {
  getCurrentBridgeServerId,
  getPreloadingIframeServer,
  MASTERFX_SERVERS,
  type MasterFxServerItem,
  requestSwitchServer,
  subscribeActiveIframeServer,
  subscribePreloadingIframeServer,
} from '../services/serverBridgeService';
import { isAdminRole } from '../types/auth';
import type { NavigationTab } from '../types';
import { USER_STATE_HYDRATED_EVENT } from '../services/userStateSync';
import { UserAvatar } from './UserAvatar';
import { ProfileBanner } from './ProfileBanner';

export interface UserPreferences {
  language: 'id' | 'en';
}

interface ExtraProfileMeta {
  location: string;
  website: string;
}

type ProfileTabId = 'posts' | 'replies' | 'media' | 'likes';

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

function loadStringSet(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v) => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function saveStringSet(key: string, items: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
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
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}${isEn ? 'm' : 'm'}`;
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

function buildHandleFromName(name: string): string {
  const clean = String(name || 'trader')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '');
  return clean || 'trader';
}

interface ProfileViewProps {
  onBack: () => void;
  onNavigate: (tab: NavigationTab) => void;
  appTheme: 'light' | 'dark';
  onToggleAppTheme: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  onBack,
  onNavigate,
  appTheme,
  onToggleAppTheme,
}) => {
  const { user, setUser, logout, isLoading } = useAuth();
  const [prefs, setPrefs] = useState<UserPreferences>(() => loadUserPreferences());
  const [viewMode, setViewMode] = useState<'overview' | 'edit'>('overview');
  const [activeTab, setActiveTab] = useState<ProfileTabId>('posts');
  const [showSettingsSheet, setShowSettingsSheet] = useState(false);
  const [openMenuPostId, setOpenMenuPostId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<{
    src: string;
    caption?: string;
    date?: string;
  } | null>(null);
  const [composerModal, setComposerModal] = useState<{
    mode: 'post' | 'reply';
    replyToItem?: UserProfilePostItem;
  } | null>(null);
  const [composerText, setComposerText] = useState('');
  const [composerImage, setComposerImage] = useState<string | null>(null);
  const [composerSubmitting, setComposerSubmitting] = useState(false);
  const [composerProcessingImg, setComposerProcessingImg] = useState(false);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);
  const composerFileInputRef = useRef<HTMLInputElement | null>(null);

  // Feed data from backend
  const [feedPosts, setFeedPosts] = useState<UserProfilePostItem[]>([]);
  const [feedReplies, setFeedReplies] = useState<UserProfilePostItem[]>([]);
  const [feedMedia, setFeedMedia] = useState<UserProfilePostItem[]>([]);
  const [feedLoading, setFeedLoading] = useState(false);
  const [feedError, setFeedError] = useState<string | null>(null);

  // Local engagement state (Likes / Bookmarks / Reposts)
  const [likedIds, setLikedIds] = useState<string[]>([]);
  const [bookmarkedIds, setBookmarkedIds] = useState<string[]>([]);
  const [repostedIds, setRepostedIds] = useState<string[]>([]);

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
    const onHydrated = () => {
      setPrefs(loadUserPreferences());
    };
    window.addEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
    return () => window.removeEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
  }, []);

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
      setLikedIds(loadSocialIdList(`masterfx_profile_likes_${user.id}`));
      setBookmarkedIds(loadSocialIdList(`masterfx_profile_bookmarks_${user.id}`));
      setRepostedIds(loadSocialIdList(`masterfx_profile_reposts_${user.id}`));
    } else {
      setFeedPosts([]);
      setFeedReplies([]);
      setFeedMedia([]);
      setLikedIds([]);
      setBookmarkedIds([]);
      setRepostedIds([]);
    }
  }, [user]);

  const loadUserFeed = useCallback(async (userId: string) => {
    setFeedLoading(true);
    setFeedError(null);
    const res = await fetchPublicUserPosts(userId);
    if (res.error) {
      setFeedError(res.error);
    }
    setFeedPosts(res.posts);
    setFeedReplies(res.replies);
    setFeedMedia(res.media);
    setFeedLoading(false);
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    void loadUserFeed(user.id);
  }, [user?.id, loadUserFeed]);

  // Close post dropdown menu when clicking outside
  useEffect(() => {
    if (!openMenuPostId) return;
    const onDocClick = () => setOpenMenuPostId(null);
    window.addEventListener('click', onDocClick);
    return () => window.removeEventListener('click', onDocClick);
  }, [openMenuPostId]);

  const showToast = useCallback((msg: string, tone: 'success' | 'error' = 'success') => {
    setToast({ msg, tone });
    window.setTimeout(() => {
      setToast((cur) => (cur?.msg === msg ? null : cur));
    }, 3600);
  }, []);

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

  const openEditPage = () => {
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
    setShowPasswordCard(false);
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
      showToast(
        isEnUi ? 'Photo ready. Tap Save.' : 'Foto siap. Tekan Simpan.'
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Gagal memproses foto profil.';
      showToast(message, 'error');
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
      showToast(
        isEnUi ? 'Background ready. Tap Save.' : 'Latar profil siap. Tekan Simpan.'
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Gagal memproses background profil.';
      showToast(message, 'error');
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

  const toggleEngagement = (
    kind: 'like' | 'bookmark' | 'repost',
    postId: string
  ) => {
    if (!user) return;
    if (kind === 'like') {
      setLikedIds((prev) => {
        const next = prev.includes(postId)
          ? prev.filter((id) => id !== postId)
          : [postId, ...prev];
        saveSocialIdList(`masterfx_profile_likes_${user.id}`, next);
        return next;
      });
    } else if (kind === 'bookmark') {
      setBookmarkedIds((prev) => {
        const exists = prev.includes(postId);
        const next = exists ? prev.filter((id) => id !== postId) : [postId, ...prev];
        saveSocialIdList(`masterfx_profile_bookmarks_${user.id}`, next);
        showToast(
          exists
            ? isEnUi
              ? 'Removed from bookmarks.'
              : 'Dihapus dari marka.'
            : isEnUi
            ? 'Saved to bookmarks.'
            : 'Disimpan ke marka.'
        );
        return next;
      });
    } else {
      setRepostedIds((prev) => {
        const next = prev.includes(postId)
          ? prev.filter((id) => id !== postId)
          : [postId, ...prev];
        saveSocialIdList(`masterfx_profile_reposts_${user.id}`, next);
        return next;
      });
    }
  };

  const handleCopyPostText = async (text: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast(isEnUi ? 'Text copied.' : 'Teks berhasil disalin.');
    } catch {
      showToast(isEnUi ? 'Unable to copy text.' : 'Tidak dapat menyalin teks.', 'error');
    }
  };

  const openPostComposer = (mode: 'post' | 'reply', replyToItem?: UserProfilePostItem) => {
    setComposerText('');
    setComposerImage(null);
    setComposerModal({ mode, replyToItem });
  };

  const handleComposerImageChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setComposerProcessingImg(true);
    try {
      const compressed = await compressChatImageFile(file);
      setComposerImage(compressed);
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Gagal memproses gambar.', 'error');
    } finally {
      setComposerProcessingImg(false);
    }
  };

  const handleSubmitComposer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !composerModal) return;
    const text = composerText.trim();
    if (!text && !composerImage) return;
    setComposerSubmitting(true);
    try {
      const room = composerModal.replyToItem?.room || DEFAULT_PUBLIC_CHANNEL_ID;
      const clientMsgId = `prof_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const payload: Record<string, unknown> = {
        clientMsgId,
        sender: user.fullName || user.username || 'Trader',
        senderId: user.id,
        avatarUrl: user.avatarUrl || undefined,
        isAdmin: isAdminRole(user.role),
        text,
        createdAt: Date.now(),
      };
      if (composerImage) payload.imageDataUrl = composerImage;
      if (composerModal.mode === 'reply' && composerModal.replyToItem) {
        payload.replyTo = {
          id: composerModal.replyToItem.id,
          sender: composerModal.replyToItem.sender,
          senderIsAdmin: composerModal.replyToItem.isAdmin,
          text: (composerModal.replyToItem.text || '').slice(0, 140),
        };
      }
      const res = await persistCommunityMessage(room, payload);
      if (res?.error) {
        showToast(res.error, 'error');
        return;
      }
      setComposerModal(null);
      setComposerText('');
      setComposerImage(null);
      showToast(
        composerModal.mode === 'reply'
          ? isEnUi
            ? 'Reply sent.'
            : 'Balasan terkirim.'
          : isEnUi
            ? 'Post published.'
            : 'Postingan diterbitkan.'
      );
      void loadUserFeed(user.id);
    } catch {
      showToast(isEnUi ? 'Failed to send.' : 'Gagal mengirim postingan.', 'error');
    } finally {
      setComposerSubmitting(false);
    }
  };

  const handleDeleteProfilePost = async (item: UserProfilePostItem) => {
    if (!user) return;
    setDeletingPostId(item.id);
    try {
      const res = await persistCommunityDelete(item.room || DEFAULT_PUBLIC_CHANNEL_ID, [item.id]);
      if (!res.ok) {
        showToast(res.error || (isEnUi ? 'Failed to delete post.' : 'Gagal menghapus postingan.'), 'error');
        return;
      }
      setFeedPosts((prev) => prev.filter((p) => p.id !== item.id));
      setFeedReplies((prev) => prev.filter((p) => p.id !== item.id));
      setFeedMedia((prev) => prev.filter((p) => p.id !== item.id));
      showToast(isEnUi ? 'Post deleted.' : 'Postingan dihapus.');
    } finally {
      setDeletingPostId(null);
    }
  };

  const allFeedItemsMap = useMemo(() => {
    const map = new Map<string, UserProfilePostItem>();
    for (const item of [...feedPosts, ...feedReplies, ...feedMedia]) {
      if (!map.has(item.id)) map.set(item.id, item);
    }
    return map;
  }, [feedPosts, feedReplies, feedMedia]);

  const likedItems = useMemo(() => {
    return likedIds
      .map((id) => allFeedItemsMap.get(id))
      .filter((item): item is UserProfilePostItem => Boolean(item));
  }, [likedIds, allFeedItemsMap]);

  const activeServerLabel =
    MASTERFX_SERVERS.find((s) => s.id === activeServerId)?.label ||
    (isEnUi ? 'Primary' : 'Utama');

  const inputCls =
    'w-full h-11 px-3.5 rounded-xl text-[14px] bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:border-[#ea580c] dark:focus:border-[#fb923c] transition-colors outline-none';
  const labelCls =
    'block text-[12px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1.5';

  const renderPostItem = (item: UserProfilePostItem) => {
    const isLiked = likedIds.includes(item.id);
    const isBookmarked = bookmarkedIds.includes(item.id);
    const isReposted = repostedIds.includes(item.id);
    const displayName = user?.fullName || item.sender || 'Trader';
    const handle = user?.username || buildHandleFromName(item.sender);
    const verified = isAdmin || item.isAdmin;
    const isMenuOpen = openMenuPostId === item.id;

    return (
      <article
        key={item.id}
        className="px-4 py-3 border-b border-neutral-100 dark:border-[#222631] hover:bg-neutral-50/70 dark:hover:bg-[#1a1e29]/60 transition-colors"
      >
        <div className="flex gap-3">
          {/* Left Avatar */}
          <div className="shrink-0 pt-0.5">
            <UserAvatar
              src={user?.avatarUrl}
              name={displayName}
              seed={user?.id || item.senderId}
              size="md"
              className="bg-white dark:bg-[#1e222d] border border-neutral-200/80 dark:border-[#2a2e39]"
            />
          </div>

          {/* Right Content */}
          <div className="flex-1 min-w-0">
            {/* Header Row */}
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex items-center flex-wrap gap-x-1 leading-tight">
                <span className="text-[14.5px] font-bold text-[#131722] dark:text-white truncate max-w-[160px] sm:max-w-[240px]">
                  {displayName}
                </span>
                {verified && (
                  <BadgeCheck
                    className="w-[15px] h-[15px] text-[#1d9bf0] shrink-0 fill-[#1d9bf0]/15"
                    aria-label="Verified"
                  />
                )}
                <span className="text-[13.5px] text-neutral-500 dark:text-neutral-400 truncate max-w-[120px] sm:max-w-[160px]">
                  @{handle}
                </span>
                <span className="text-[13.5px] text-neutral-400 dark:text-neutral-500">·</span>
                <span className="text-[13px] text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                  {formatXShortTime(item.createdAt, isEnUi) || formatShortPostDate(item.createdAt, isEnUi)}
                </span>
              </div>

              {/* Three-dot Menu */}
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenMenuPostId(isMenuOpen ? null : item.id);
                  }}
                  aria-label={isEnUi ? 'More actions' : 'Opsi lainnya'}
                  className="w-7 h-7 -mr-1.5 -mt-1 rounded-full flex items-center justify-center text-neutral-400 hover:text-[#ea580c] hover:bg-orange-50 dark:hover:bg-orange-500/10 transition-colors cursor-pointer"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
                {isMenuOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-0 top-7 z-20 w-44 rounded-xl bg-white dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2e3342] shadow-lg py-1 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuPostId(null);
                        onNavigate('messages');
                      }}
                      className="w-full px-3.5 py-2 text-left text-[13px] font-medium text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#2a2e39] flex items-center gap-2.5 cursor-pointer"
                    >
                      <MessageCircle className="w-4 h-4 text-[#ea580c]" />
                      {isEnUi ? 'Open in Chat' : 'Buka di Chat'}
                    </button>
                    {item.text && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenMenuPostId(null);
                          void handleCopyPostText(item.text);
                        }}
                        className="w-full px-3.5 py-2 text-left text-[13px] font-medium text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#2a2e39] flex items-center gap-2.5 cursor-pointer"
                      >
                        <Copy className="w-4 h-4 text-neutral-500" />
                        {isEnUi ? 'Copy Text' : 'Salin Teks'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={deletingPostId === item.id}
                      onClick={() => {
                        setOpenMenuPostId(null);
                        void handleDeleteProfilePost(item);
                      }}
                      className="w-full px-3.5 py-2 text-left text-[13px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2.5 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                      {isEnUi ? 'Delete Post' : 'Hapus Postingan'}
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Reply target indicator */}
            {item.replyTo && (
              <p className="text-[13px] text-neutral-500 dark:text-neutral-400 mt-0.5 leading-snug">
                {isEnUi ? 'Replying to ' : 'Membalas '}
                <span className="text-[#ea580c] dark:text-[#fb923c] font-medium">
                  @{buildSocialHandle(item.replyTo.sender)}
                </span>
              </p>
            )}

            {/* Text body */}
            {item.text && (
              <p className="text-[14.5px] leading-[1.45] text-[#131722] dark:text-[#e5e5e5] whitespace-pre-wrap break-words mt-1">
                {renderSocialText(item.text)}
              </p>
            )}

            {/* Signal Attachment Card */}
            {item.signal && (
              <div className="mt-2.5 rounded-2xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50/80 dark:bg-[#1e222d]/80 px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold ${
                        item.signal.side === 'BUY'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          : 'bg-rose-500/15 text-rose-700 dark:text-rose-400'
                      }`}
                    >
                      {item.signal.side === 'BUY' ? (
                        <TrendingUp className="w-3 h-3" />
                      ) : (
                        <TrendingDown className="w-3 h-3" />
                      )}
                      {item.signal.side}
                    </span>
                    <span className="text-[13.5px] font-bold text-[#131722] dark:text-white truncate">
                      {item.signal.symbolCode}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono-num text-neutral-500 dark:text-neutral-400">
                    SL {item.signal.slPips}p · TP {item.signal.tpPips}p
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-[12px] font-mono-num">
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-neutral-400 block">
                      Entry
                    </span>
                    <span className="font-semibold text-[#131722] dark:text-neutral-100">
                      {item.signal.entry.toFixed(item.signal.decimals)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-rose-500/90 block">
                      SL
                    </span>
                    <span className="font-semibold text-rose-600 dark:text-rose-400">
                      {item.signal.sl.toFixed(item.signal.decimals)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] uppercase tracking-wider text-emerald-600/90 block">
                      TP
                    </span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      {item.signal.tp.toFixed(item.signal.decimals)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Image Preview */}
            {item.imageDataUrl && (
              <button
                type="button"
                onClick={() =>
                  setLightboxImage({
                    src: item.imageDataUrl!,
                    caption: item.text || undefined,
                    date: formatShortPostDate(item.createdAt, isEnUi),
                  })
                }
                className="mt-2.5 block w-full overflow-hidden rounded-2xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-100 dark:bg-[#1e222d] cursor-pointer group"
              >
                <img
                  src={item.imageDataUrl}
                  alt={item.text ? item.text.slice(0, 60) : 'Media'}
                  loading="lazy"
                  className="w-full max-h-[340px] object-cover block group-hover:scale-[1.01] transition-transform duration-200"
                />
              </button>
            )}

            {/* X.com Action Bar */}
            <div className="mt-2.5 flex items-center justify-between max-w-[360px] text-neutral-500 dark:text-neutral-400 select-none">
              <button
                type="button"
                onClick={() => openPostComposer('reply', item)}
                title={isEnUi ? 'Reply' : 'Balas'}
                className="flex items-center gap-1.5 -ml-1.5 px-1.5 py-1 rounded-full hover:text-[#1d9bf0] hover:bg-[#1d9bf0]/10 transition-colors cursor-pointer"
              >
                <MessageCircle className="w-[16.5px] h-[16.5px]" strokeWidth={1.75} />
                {item.replyCount > 0 && (
                  <span className="text-[12px] font-mono-num">{item.replyCount}</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => toggleEngagement('repost', item.id)}
                title={isEnUi ? 'Repost' : 'Posting ulang'}
                className={`flex items-center gap-1.5 px-1.5 py-1 rounded-full transition-colors cursor-pointer ${
                  isReposted
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'hover:text-emerald-600 hover:bg-emerald-500/10'
                }`}
              >
                <Repeat2 className="w-[17px] h-[17px]" strokeWidth={1.75} />
                {isReposted && <span className="text-[12px] font-mono-num">1</span>}
              </button>

              <button
                type="button"
                onClick={() => toggleEngagement('like', item.id)}
                title={isEnUi ? 'Like' : 'Suka'}
                className={`flex items-center gap-1.5 px-1.5 py-1 rounded-full transition-colors cursor-pointer ${
                  isLiked
                    ? 'text-rose-500'
                    : 'hover:text-rose-500 hover:bg-rose-500/10'
                }`}
              >
                <Heart
                  className={`w-[16.5px] h-[16.5px] ${isLiked ? 'fill-rose-500' : ''}`}
                  strokeWidth={1.75}
                />
                {isLiked && <span className="text-[12px] font-mono-num">1</span>}
              </button>

              <button
                type="button"
                onClick={() => toggleEngagement('bookmark', item.id)}
                title={isEnUi ? 'Bookmark' : 'Simpan marka'}
                className={`flex items-center gap-1.5 px-1.5 py-1 rounded-full transition-colors cursor-pointer ${
                  isBookmarked
                    ? 'text-[#ea580c] dark:text-[#fb923c]'
                    : 'hover:text-[#ea580c] hover:bg-orange-500/10'
                }`}
              >
                <Bookmark
                  className={`w-[16.5px] h-[16.5px] ${
                    isBookmarked ? 'fill-[#ea580c] dark:fill-[#fb923c]' : ''
                  }`}
                  strokeWidth={1.75}
                />
              </button>

              <button
                type="button"
                onClick={() =>
                  void handleCopyPostText(
                    item.text ||
                      (item.signal
                        ? `${item.signal.side} ${item.signal.symbolCode} @ ${item.signal.entry.toFixed(item.signal.decimals)}`
                        : `${displayName} (@${handle})`)
                  )
                }
                title={isEnUi ? 'Share' : 'Bagikan'}
                className="flex items-center gap-1.5 -mr-1.5 px-1.5 py-1 rounded-full hover:text-[#ea580c] hover:bg-orange-500/10 transition-colors cursor-pointer"
              >
                <Share className="w-[16px] h-[16px]" strokeWidth={1.75} />
              </button>
            </div>
          </div>
        </div>
      </article>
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
          {isEnUi ? 'Go to Community Chat' : 'Buka Chat Komunitas'}
        </button>
      )}
    </div>
  );

  // EDIT PROFILE MODE
  if (viewMode === 'edit' && user) {
    const activeBannerVal = profileBanner || PROFILE_BANNER_PRESETS[0].id;
    return (
      <div className="w-full h-full flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] overflow-hidden font-['Plus_Jakarta_Sans',sans-serif] relative select-text">
        {/* Sticky Edit Header */}
        <header className="sticky top-0 z-30 h-14 px-3 sm:px-5 bg-white/90 dark:bg-[#131722]/90 backdrop-blur-md border-b border-neutral-100 dark:border-[#222631] flex items-center justify-between gap-3 select-none">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setViewMode('overview')}
              aria-label={isEnUi ? 'Close' : 'Tutup'}
              className="w-9 h-9 rounded-full flex items-center justify-center text-[#131722] dark:text-white hover:bg-neutral-100 dark:hover:bg-[#1e222d] transition-colors cursor-pointer shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
            <h1 className="text-[17px] font-bold tracking-tight truncate">
              {isEnUi ? 'Edit profile' : 'Edit profil'}
            </h1>
          </div>
          <button
            type="button"
            onClick={() => void handleSaveProfile()}
            disabled={savingProfile || processingAvatar || processingBanner}
            className="h-8.5 px-5 rounded-full bg-[#131722] dark:bg-white text-white dark:text-[#131722] hover:opacity-90 disabled:opacity-50 text-[13.5px] font-bold flex items-center gap-1.5 transition-opacity cursor-pointer shrink-0"
          >
            {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {isEnUi ? 'Save' : 'Simpan'}
          </button>
        </header>

        {/* Scrollable Edit Body */}
        <main className="flex-1 overflow-y-auto pb-28">
          <div className="max-w-2xl mx-auto w-full">
            {saveError && (
              <div className="mx-4 mt-3 px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/35 border border-rose-200 dark:border-rose-900/50 text-rose-700 dark:text-rose-300 text-[13px] font-medium">
                {saveError}
              </div>
            )}

            {/* Live Banner Preview */}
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

              {/* Overlapping Avatar Preview */}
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

            {/* Banner Presets */}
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

            {/* Profile Form */}
            <form onSubmit={handleSaveProfile} className="px-4 pt-4 space-y-4">
              <div>
                <label className={labelCls}>
                  {isEnUi ? 'Full Name' : 'Nama Lengkap'}
                </label>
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
                    {isEnUi ? 'Bio' : 'Bio'}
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

            {/* Security & Password Section */}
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

        {/* Toast */}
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

  // OVERVIEW MODE (X.com EXACT STYLE)
  const displayName = user?.fullName || user?.username || 'MasterFX Trader';
  const usernameHandle = user?.username || 'trader';
  const totalPostsCount = feedPosts.length + feedReplies.length;
  const activeFeedList =
    activeTab === 'posts'
      ? feedPosts
      : activeTab === 'replies'
      ? feedReplies
      : activeTab === 'likes'
      ? likedItems
      : [];

  return (
    <div className="w-full h-full flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] overflow-hidden font-['Plus_Jakarta_Sans',sans-serif] relative select-text">
      {/* Sticky X.com-style Top Header */}
      <header className="sticky top-0 z-30 h-14 px-2.5 sm:px-4 bg-white/90 dark:bg-[#131722]/90 backdrop-blur-md border-b border-neutral-100 dark:border-[#222631] flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onBack}
            aria-label={isEnUi ? 'Back to Chart' : 'Kembali ke Chart'}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#131722] dark:text-white hover:bg-neutral-100 dark:hover:bg-[#1e222d] active:scale-95 transition-colors cursor-pointer shrink-0"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1 min-w-0">
              <h1 className="text-[16px] font-extrabold leading-tight tracking-tight truncate">
                {user ? displayName : isEnUi ? 'Profile' : 'Profil'}
              </h1>
              {isAdmin && (
                <BadgeCheck className="w-4 h-4 text-[#1d9bf0] shrink-0 fill-[#1d9bf0]/15" />
              )}
            </div>
            <p className="text-[11.5px] text-neutral-500 dark:text-neutral-400 leading-tight truncate">
              {user
                ? `@${usernameHandle} · ${totalPostsCount} ${isEnUi ? 'posts' : 'postingan'}`
                : isEnUi
                ? 'MasterFX Account'
                : 'Akun MasterFX'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleAppTheme}
            aria-label={isEnUi ? 'Toggle theme' : 'Ganti tema'}
            title={appTheme === 'dark' ? (isEnUi ? 'Light mode' : 'Mode terang') : isEnUi ? 'Dark mode' : 'Mode gelap'}
            className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-[#1e222d] transition-colors cursor-pointer"
          >
            {appTheme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
          </button>
          <button
            type="button"
            onClick={() => setShowSettingsSheet(true)}
            aria-label={isEnUi ? 'Server & Language Settings' : 'Pengaturan Server & Bahasa'}
            title={isEnUi ? 'Server & Language' : 'Server & Bahasa'}
            className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-[#1e222d] transition-colors cursor-pointer"
          >
            <Settings className="w-[18px] h-[18px]" />
          </button>
          {user && (
            <button
              type="button"
              onClick={() => void logout()}
              aria-label={isEnUi ? 'Log out' : 'Keluar'}
              title={isEnUi ? 'Log out' : 'Keluar'}
              className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-700 dark:text-neutral-300 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
            >
              <LogOut className="w-[17px] h-[17px]" />
            </button>
          )}
        </div>
      </header>

      {/* Scrollable Profile Feed */}
      <main className="flex-1 overflow-y-auto pb-28">
        <div className="max-w-2xl mx-auto w-full min-h-full">
          {isLoading ? (
            <div className="py-20 flex flex-col items-center justify-center gap-2 text-neutral-400">
              <Loader2 className="w-6 h-6 animate-spin text-[#ea580c]" />
              <span className="text-[13px]">{isEnUi ? 'Loading profile...' : 'Memuat profil...'}</span>
            </div>
          ) : !user ? (
            /* Logged-out clean MasterFX prompt */
            <div className="px-6 py-16 text-center max-w-sm mx-auto">
              <div className="w-16 h-16 rounded-full bg-orange-50 dark:bg-orange-500/10 border border-orange-200/70 dark:border-orange-500/30 flex items-center justify-center mx-auto mb-4">
                <UserIcon className="w-7 h-7 text-[#ea580c] dark:text-[#fb923c]" />
              </div>
              <h2 className="text-[19px] font-extrabold text-[#131722] dark:text-white">
                {isEnUi ? 'Sign in to MasterFX' : 'Masuk ke Akun MasterFX'}
              </h2>
              <p className="text-[13.5px] text-neutral-500 dark:text-neutral-400 mt-1.5 leading-relaxed">
                {isEnUi
                  ? 'Manage your profile, banner, posts, replies, media, and server preferences.'
                  : 'Kelola profil, latar belakang, postingan, balasan, media, dan preferensi server Anda.'}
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
              {/* Full-bleed Cover Banner */}
              <ProfileBanner bannerUrl={user.bannerUrl} className="w-full h-32 sm:h-40">
                <button
                  type="button"
                  onClick={openEditPage}
                  className="absolute bottom-2.5 right-3 h-7 px-3 rounded-full bg-black/55 hover:bg-black/75 backdrop-blur-sm text-white text-[11.5px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <ImagePlus className="w-3.5 h-3.5" />
                  {isEnUi ? 'Banner' : 'Latar'}
                </button>
              </ProfileBanner>

              {/* Overlapping Avatar & Edit Profil Button */}
              <div className="px-4 flex items-end justify-between -mt-10 sm:-mt-12 relative z-10">
                <button
                  type="button"
                  onClick={() => {
                    if (user.avatarUrl) {
                      setLightboxImage({
                        src: user.avatarUrl,
                        caption: displayName,
                      });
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
                  onClick={openEditPage}
                  className="h-9 px-4.5 mb-0.5 rounded-full border border-neutral-300 dark:border-[#3b4152] bg-white dark:bg-[#131722] hover:bg-neutral-50 dark:hover:bg-[#1e222d] text-[13.5px] font-bold text-[#131722] dark:text-white transition-colors cursor-pointer"
                >
                  {isEnUi ? 'Edit profile' : 'Edit profil'}
                </button>
              </div>

              {/* Identity, Bio, Meta & Inline Stats */}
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
                    onClick={openEditPage}
                    className="mt-2 text-[13.5px] text-neutral-400 dark:text-neutral-500 hover:text-[#ea580c] dark:hover:text-[#fb923c] transition-colors cursor-pointer"
                  >
                    {isEnUi ? '+ Add a short bio about yourself' : '+ Tambahkan bio singkat tentang Anda'}
                  </button>
                )}

                {/* Metadata row */}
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

                {/* Clickable X.com Inline Stats */}
                <div className="mt-2.5 flex items-center flex-wrap gap-x-4 gap-y-1 text-[13.5px]">
                  <button
                    type="button"
                    onClick={() => setActiveTab('posts')}
                    className="hover:underline cursor-pointer"
                  >
                    <span className="font-bold font-mono-num text-[#131722] dark:text-white">
                      {feedPosts.length}
                    </span>{' '}
                    <span className="text-neutral-500 dark:text-neutral-400">
                      {isEnUi ? 'Posts' : 'Postingan'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('replies')}
                    className="hover:underline cursor-pointer"
                  >
                    <span className="font-bold font-mono-num text-[#131722] dark:text-white">
                      {feedReplies.length}
                    </span>{' '}
                    <span className="text-neutral-500 dark:text-neutral-400">
                      {isEnUi ? 'Replies' : 'Balasan'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('media')}
                    className="hover:underline cursor-pointer"
                  >
                    <span className="font-bold font-mono-num text-[#131722] dark:text-white">
                      {feedMedia.length}
                    </span>{' '}
                    <span className="text-neutral-500 dark:text-neutral-400">Media</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('likes')}
                    className="hover:underline cursor-pointer"
                  >
                    <span className="font-bold font-mono-num text-[#131722] dark:text-white">
                      {likedItems.length}
                    </span>{' '}
                    <span className="text-neutral-500 dark:text-neutral-400">
                      {isEnUi ? 'Likes' : 'Suka'}
                    </span>
                  </button>
                </div>

                {/* Compact Admin Console Action */}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => onNavigate('admin')}
                    className="mt-3.5 w-full h-10 px-4 rounded-xl bg-[#ea580c] hover:bg-[#c2410c] text-white text-[13.5px] font-bold flex items-center justify-between transition-colors cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4" />
                      {isEnUi ? 'Open Admin Console' : 'Buka Panel Admin'}
                    </span>
                    <ChevronRight className="w-4 h-4 opacity-90" />
                  </button>
                )}
              </div>

              {/* Sticky 4-Tab Bar (X.com Exact Rhythm) */}
              <div className="sticky top-0 z-20 bg-white/95 dark:bg-[#131722]/95 backdrop-blur-md border-b border-neutral-200/80 dark:border-[#222631] grid grid-cols-4 select-none">
                {(
                  [
                    { id: 'posts', label: isEnUi ? 'Posts' : 'Postingan' },
                    { id: 'replies', label: isEnUi ? 'Replies' : 'Balasan' },
                    { id: 'media', label: 'Media' },
                    { id: 'likes', label: isEnUi ? 'Likes' : 'Suka' },
                  ] as Array<{ id: ProfileTabId; label: string }>
                ).map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative h-12 px-1 flex items-center justify-center text-[13.5px] sm:text-[14px] transition-colors cursor-pointer hover:bg-neutral-50 dark:hover:bg-[#1a1e29] ${
                        isActive
                          ? 'font-bold text-[#131722] dark:text-white'
                          : 'font-medium text-neutral-500 dark:text-neutral-400'
                      }`}
                    >
                      <span className="truncate">{tab.label}</span>
                      {isActive && (
                        <span
                          aria-hidden="true"
                          className="absolute bottom-0 left-1/2 -translate-x-1/2 w-14 h-[3px] rounded-full bg-[#ea580c] dark:bg-[#fb923c]"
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
              ) : feedError && activeTab !== 'likes' ? (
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
                      ? 'Charts, screenshots, and images you share in community chat will appear here.'
                      : 'Gambar, tangkapan chart, atau foto yang Anda kirim di chat komunitas akan muncul di sini.',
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
                        ? 'Your public posts and trading signals from MasterFX community will appear here.'
                        : 'Postingan publik dan sinyal trading Anda di komunitas MasterFX akan tampil di sini.',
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
                  : renderEmptyState(
                      isEnUi ? 'No liked posts yet' : 'Belum ada postingan disukai',
                      isEnUi
                        ? 'Tap the heart icon on any post or reply to collect your favorites here.'
                        : 'Ketuk ikon hati pada postingan atau balasan untuk menyimpannya di tab Suka.'
                    )
              ) : (
                <div>{activeFeedList.map((item) => renderPostItem(item))}</div>
              )}
            </>
          )}
        </div>
      </main>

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
              {/* Server Switcher */}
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

              {/* Language */}
              <div className="flex items-center justify-between pt-3 border-t border-neutral-100 dark:border-[#252a37]">
                <div className="flex items-center gap-2.5">
                  <Globe className="w-4 h-4 text-[#ea580c]" />
                  <div>
                    <p className="text-[13.5px] font-bold">
                      {isEnUi ? 'Language' : 'Bahasa'}
                    </p>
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

              {/* Appearance */}
              <div className="flex items-center justify-between pt-3 border-t border-neutral-100 dark:border-[#252a37]">
                <div className="flex items-center gap-2.5">
                  {appTheme === 'dark' ? (
                    <Moon className="w-4 h-4 text-[#ea580c]" />
                  ) : (
                    <Sun className="w-4 h-4 text-[#ea580c]" />
                  )}
                  <div>
                    <p className="text-[13.5px] font-bold">
                      {isEnUi ? 'Appearance' : 'Tampilan'}
                    </p>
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
            <div
              onClick={(e) => e.stopPropagation()}
              className="mt-3 max-w-lg text-center px-3"
            >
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

      {/* Floating X.com Compose Post FAB */}
      {user && (
        <button
          type="button"
          onClick={() => openPostComposer('post')}
          aria-label={isEnUi ? 'New post' : 'Buat postingan baru'}
          title={isEnUi ? 'New post' : 'Buat postingan'}
          className="fixed right-4 bottom-24 z-30 w-13 h-13 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white shadow-lg flex items-center justify-center active:scale-95 transition-all cursor-pointer"
        >
          <Plus className="w-6 h-6" strokeWidth={2.5} />
        </button>
      )}

      {/* X.com Compose / Reply Sheet */}
      {composerModal && user && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => !composerSubmitting && setComposerModal(null)}
        >
          <form
            onSubmit={handleSubmitComposer}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#181c26] border border-neutral-200 dark:border-[#2a2e39] shadow-2xl overflow-hidden"
          >
            <div className="px-4 h-14 border-b border-neutral-100 dark:border-[#252a37] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setComposerModal(null)}
                disabled={composerSubmitting}
                className="text-[14px] font-medium text-neutral-600 dark:text-neutral-300 hover:text-[#131722] dark:hover:text-white cursor-pointer"
              >
                {isEnUi ? 'Cancel' : 'Batal'}
              </button>
              <button
                type="submit"
                disabled={
                  composerSubmitting ||
                  composerProcessingImg ||
                  (!composerText.trim() && !composerImage)
                }
                className="h-8.5 px-5 rounded-full bg-[#ea580c] hover:bg-[#c2410c] disabled:opacity-45 text-white text-[13.5px] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                {composerSubmitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                {composerModal.mode === 'reply'
                  ? isEnUi
                    ? 'Reply'
                    : 'Balas'
                  : isEnUi
                    ? 'Post'
                    : 'Posting'}
              </button>
            </div>

            <div className="p-4 max-h-[68vh] overflow-y-auto">
              {/* Parent Post Context on Reply (with X.com vertical connecting line) */}
              {composerModal.mode === 'reply' && composerModal.replyToItem && (
                <div className="flex gap-3 pb-3">
                  <div className="flex flex-col items-center shrink-0">
                    <UserAvatar
                      src={user.avatarUrl}
                      name={composerModal.replyToItem.sender}
                      seed={composerModal.replyToItem.senderId}
                      size="md"
                      className="bg-white dark:bg-[#1e222d] border border-neutral-200/80 dark:border-[#2a2e39]"
                    />
                    <span className="w-[2px] flex-1 bg-neutral-200 dark:bg-[#2a2e39] mt-1.5 min-h-[20px]" />
                  </div>
                  <div className="min-w-0 flex-1 pb-1">
                    <div className="flex items-center gap-1 flex-wrap text-[13.5px]">
                      <span className="font-bold text-[#131722] dark:text-white">
                        {composerModal.replyToItem.sender}
                      </span>
                      <span className="text-neutral-500 dark:text-neutral-400">
                        @{buildSocialHandle(composerModal.replyToItem.sender)}
                      </span>
                    </div>
                    {composerModal.replyToItem.text && (
                      <p className="text-[14px] text-neutral-700 dark:text-neutral-300 mt-0.5 whitespace-pre-wrap break-words line-clamp-4">
                        {composerModal.replyToItem.text}
                      </p>
                    )}
                    <p className="text-[12.5px] text-neutral-500 mt-1.5">
                      {isEnUi ? 'Replying to ' : 'Membalas '}
                      <span className="text-[#ea580c] dark:text-[#fb923c] font-medium">
                        @{buildSocialHandle(composerModal.replyToItem.sender)}
                      </span>
                    </p>
                  </div>
                </div>
              )}

              {/* Active Composer Row */}
              <div className="flex gap-3">
                <div className="shrink-0">
                  <UserAvatar
                    src={user.avatarUrl}
                    name={displayName}
                    seed={user.id}
                    size="md"
                    className="bg-white dark:bg-[#1e222d] border border-neutral-200/80 dark:border-[#2a2e39]"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <textarea
                    autoFocus
                    rows={4}
                    maxLength={2000}
                    value={composerText}
                    onChange={(e) => setComposerText(e.target.value)}
                    placeholder={
                      composerModal.mode === 'reply'
                        ? isEnUi
                          ? 'Post your reply'
                          : 'Posting balasan Anda'
                        : isEnUi
                          ? "What's happening in the market?"
                          : 'Apa yang sedang terjadi di pasar?'
                    }
                    className="w-full bg-transparent border-0 outline-none resize-none text-[16px] leading-relaxed text-[#131722] dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-500"
                  />
                  {composerImage && (
                    <div className="relative mt-2 rounded-2xl overflow-hidden border border-neutral-200 dark:border-[#2a2e39]">
                      <img
                        src={composerImage}
                        alt="Lampiran"
                        className="w-full max-h-56 object-cover block"
                      />
                      <button
                        type="button"
                        onClick={() => setComposerImage(null)}
                        className="absolute top-2 right-2 w-7 h-7 rounded-full bg-black/65 text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="px-4 py-2.5 border-t border-neutral-100 dark:border-[#252a37] flex items-center justify-between">
              <div className="flex items-center gap-1">
                <input
                  ref={composerFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleComposerImageChange}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => composerFileInputRef.current?.click()}
                  disabled={composerProcessingImg}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-[#ea580c] hover:bg-orange-50 dark:hover:bg-orange-500/10 cursor-pointer disabled:opacity-50"
                  title={isEnUi ? 'Attach image' : 'Lampirkan gambar'}
                >
                  {composerProcessingImg ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ImagePlus className="w-[19px] h-[19px]" />
                  )}
                </button>
              </div>
              <span className="text-[11.5px] font-mono-num text-neutral-400">
                {composerText.length}/2000
              </span>
            </div>
          </form>
        </div>
      )}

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
