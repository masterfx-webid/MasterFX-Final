import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Globe,
  Home,
  ImagePlus,
  KeyRound,
  Loader2,
  LogOut,
  Moon,
  Server,
  ShieldCheck,
  Sun,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { authApi } from '../services/authService';
import {
  compressAvatarImageFile,
  compressBannerImageFile,
  PROFILE_BANNER_PRESETS,
} from '../services/communityChatService';
import {
  getCurrentBridgeServerId,
  getPreloadingIframeServer,
  MASTERFX_SERVERS,
  MasterFxServerItem,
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

const ROLE_LABELS: Record<string, string> = {
  admin: 'Admin',
  user: 'User',
};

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
  const { user, setUser, logout } = useAuth();

  const [prefs, setPrefs] = useState<UserPreferences>(loadUserPreferences);
  const [viewMode, setViewMode] = useState<'overview' | 'edit'>('overview');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHydrated = () => {
      setPrefs(loadUserPreferences());
    };
    window.addEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
    return () => window.removeEventListener(USER_STATE_HYDRATED_EVENT, onHydrated);
  }, []);

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [processingAvatar, setProcessingAvatar] = useState(false);
  const [processingBanner, setProcessingBanner] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: 'success' | 'error' } | null>(null);

  // Edit Profile fields
  const [profileName, setProfileName] = useState('');
  const [profileBio, setProfileBio] = useState('');
  const [profileAvatar, setProfileAvatar] = useState<string | null>(null);
  const [profileBanner, setProfileBanner] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);
  const bannerInputRef = useRef<HTMLInputElement | null>(null);

  // Password Change fields (inside dedicated Edit Profile page)
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // Server Switcher state
  const [activeServerId, setActiveServerId] = useState<string | null>(() =>
    getCurrentBridgeServerId()
  );
  const [preloadServer, setPreloadServer] = useState<MasterFxServerItem | null>(() =>
    getPreloadingIframeServer()
  );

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

  const showToast = (msg: string, tone: 'success' | 'error' = 'success') => {
    setToast({ msg, tone });
    setTimeout(() => setToast((cur) => (cur?.msg === msg ? null : cur)), 3600);
  };

  useEffect(() => {
    if (user) {
      setProfileName(user.fullName || '');
      setProfileBio(user.bio || '');
      setProfileAvatar(user.avatarUrl || null);
      setProfileBanner(user.bannerUrl || null);
    }
  }, [user]);

  const openEditPage = () => {
    if (!user) return;
    setProfileName(user.fullName || '');
    setProfileBio(user.bio || '');
    setProfileAvatar(user.avatarUrl || null);
    setProfileBanner(user.bannerUrl || null);
    setCurrentPassword('');
    setNewPassword('');
    setViewMode('edit');
  };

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
    showToast(prefs.language === 'en' ? 'Preference saved.' : 'Preferensi disimpan.');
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
        prefs.language === 'en'
          ? 'Photo ready. Tap Save Changes.'
          : 'Foto profil siap. Tekan Simpan Perubahan.'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal memproses foto profil.', 'error');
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
        prefs.language === 'en'
          ? 'Background ready. Tap Save Changes.'
          : 'Background profil siap. Tekan Simpan Perubahan.'
      );
    } catch (err: any) {
      showToast(err?.message || 'Gagal memproses background profil.', 'error');
    } finally {
      setProcessingBanner(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await authApi.updateProfile({
        fullName: profileName.trim(),
        bio: profileBio.trim() || null,
        avatarUrl: profileAvatar,
        bannerUrl: profileBanner,
      });
      setUser(res.user);
      showToast(prefs.language === 'en' ? 'Profile updated.' : 'Profil berhasil diperbarui.');
    } catch (err: any) {
      showToast(err?.message || 'Gagal memperbarui profil.', 'error');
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
      showToast(prefs.language === 'en' ? 'Password updated.' : 'Password berhasil diperbarui.');
    } catch (err: any) {
      showToast(err?.message || 'Gagal mengubah password.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const isEn = prefs.language === 'en';
  const inputCls =
    'w-full h-10 px-3.5 rounded-xl text-sm bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:border-[#ea580c] dark:focus:border-[#fb923c] transition-colors outline-none';
  const labelCls = 'block text-[11px] font-semibold text-neutral-600 dark:text-neutral-400 mb-1';

  const isEditPage = viewMode === 'edit' && Boolean(user);

  return (
    <div className="w-full h-full flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] overflow-hidden font-['Plus_Jakarta_Sans',sans-serif] relative select-text">
      {/* Symmetrical Floating Split-Capsule Header */}
      <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-6 pt-2.5 fintech-floating-header select-none">
        <div className="pointer-events-none max-w-2xl mx-auto w-full flex items-center justify-between gap-2.5">
          <div className="pointer-events-auto relative h-[48px] pl-1.5 pr-4 py-1 rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 overflow-hidden">
            <button
              type="button"
              onClick={isEditPage ? () => setViewMode('overview') : onBack}
              aria-label={isEditPage ? (isEn ? 'Back to Profile' : 'Kembali ke Profil') : 'Kembali ke Chart'}
              className="w-[36px] h-[36px] rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer shrink-0 active:scale-95 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0 text-left overflow-hidden">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                {isEditPage
                  ? isEn
                    ? 'ACCOUNT SETTINGS'
                    : 'PENGATURAN AKUN'
                  : user
                    ? ROLE_LABELS[user.role] || user.role
                    : isEn
                      ? 'ACCOUNT'
                      : 'AKUN SAYA'}
              </span>
              <h1 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase leading-tight truncate">
                {isEditPage ? (isEn ? 'Edit Profile' : 'Edit Profil') : isEn ? 'Profile' : 'Profil'}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              id="btn_profile_toggle_theme"
              onClick={onToggleAppTheme}
              aria-label={
                appTheme === 'dark'
                  ? isEn
                    ? 'Switch to Light Mode'
                    : 'Ganti ke Mode Terang'
                  : isEn
                    ? 'Switch to Dark Mode'
                    : 'Ganti ke Mode Gelap'
              }
              title={
                appTheme === 'dark'
                  ? isEn
                    ? 'Switch to Light Mode'
                    : 'Mode Terang'
                  : isEn
                    ? 'Switch to Dark Mode'
                    : 'Mode Gelap'
              }
              className="pointer-events-auto h-[48px] w-[48px] rounded-full fintech-capsule inline-flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] cursor-pointer shrink-0 active:scale-95 transition-colors"
            >
              {appTheme === 'dark' ? (
                <Sun className="w-[18px] h-[18px] shrink-0" />
              ) : (
                <Moon className="w-[18px] h-[18px] shrink-0" />
              )}
            </button>

            {user && !isEditPage && (
              <button
                type="button"
                onClick={() => void logout()}
                aria-label={isEn ? 'Sign Out' : 'Keluar'}
                className="pointer-events-auto h-[48px] w-[48px] sm:w-auto sm:px-4 rounded-full fintech-capsule inline-flex items-center justify-center gap-1.5 text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5] hover:text-red-600 dark:hover:text-red-400 cursor-pointer shrink-0 whitespace-nowrap active:scale-95 transition-colors"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">{isEn ? 'Sign Out' : 'Keluar'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 pt-[calc(68px+max(10px,env(safe-area-inset-top,10px)))] pb-28">
        <div className="max-w-2xl mx-auto space-y-3">
          {/* Inline Toast Feedback */}
          {toast && (
            <div
              className={`px-4 py-2.5 rounded-2xl border text-xs font-medium flex items-center gap-2 ${
                toast.tone === 'success'
                  ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
                  : 'border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
              }`}
            >
              {toast.tone === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{toast.msg}</span>
            </div>
          )}

          {isEditPage && user ? (
            /* DEDICATED EDIT PROFILE PAGE */
            <>
              <form onSubmit={handleSaveProfile} className="space-y-3">
                {/* Unified Profile Banner & Avatar Card */}
                <section className="fintech-card rounded-2xl overflow-hidden">
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleAvatarFileChange(e)}
                  />
                  <input
                    ref={bannerInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleBannerFileChange(e)}
                  />

                  {/* Live Banner Preview */}
                  <ProfileBanner bannerUrl={profileBanner} className="h-28 sm:h-32 w-full">
                    <div className="absolute top-2.5 right-2.5 z-10 flex items-center gap-1.5">
                      {profileBanner && (
                        <button
                          type="button"
                          onClick={() => setProfileBanner(null)}
                          aria-label={isEn ? 'Reset background' : 'Reset background'}
                          className="h-8 w-8 rounded-full bg-black/45 hover:bg-black/65 text-white backdrop-blur-sm flex items-center justify-center cursor-pointer active:scale-95 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        id="btn_profile_upload_banner"
                        disabled={processingBanner}
                        onClick={() => bannerInputRef.current?.click()}
                        className="h-8 px-3 rounded-full bg-black/45 hover:bg-black/65 text-white backdrop-blur-sm text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-colors disabled:opacity-60 whitespace-nowrap"
                      >
                        {processingBanner ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ImagePlus className="w-3.5 h-3.5" />
                        )}
                        <span>{isEn ? 'Change Cover' : 'Ganti Latar'}</span>
                      </button>
                    </div>
                  </ProfileBanner>

                  <div className="px-4 sm:px-5 pb-4 sm:pb-5 space-y-4">
                    {/* Overlapping Avatar + Upload Controls */}
                    <div className="-mt-10 flex items-end justify-between gap-3 relative z-10">
                      <div className="relative shrink-0">
                        <UserAvatar
                          src={profileAvatar}
                          name={profileName || user.fullName || user.username}
                          seed={user.id}
                          size="xl"
                          ring
                        />
                        <button
                          type="button"
                          onClick={() => avatarInputRef.current?.click()}
                          disabled={processingAvatar}
                          aria-label={isEn ? 'Upload photo' : 'Unggah foto profil'}
                          className="absolute -bottom-0.5 -right-0.5 w-8 h-8 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white border-2 border-white dark:border-[#131722] flex items-center justify-center shadow cursor-pointer active:scale-95 transition-colors disabled:opacity-60"
                        >
                          {processingAvatar ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Camera className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>

                      <div className="flex items-center gap-2 pb-1 flex-wrap justify-end">
                        <button
                          type="button"
                          id="btn_profile_upload_avatar"
                          disabled={processingAvatar}
                          onClick={() => avatarInputRef.current?.click()}
                          className="h-8 px-3.5 rounded-full fintech-pill-primary text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 whitespace-nowrap"
                        >
                          <Camera className="w-3 h-3 shrink-0" />
                          <span>{isEn ? 'Photo' : 'Foto'}</span>
                        </button>
                        {profileAvatar && (
                          <button
                            type="button"
                            onClick={() => setProfileAvatar(null)}
                            className="h-8 px-3 rounded-full fintech-pill-inactive text-[11px] font-bold inline-flex items-center gap-1 hover:text-red-600 dark:hover:text-red-400 cursor-pointer whitespace-nowrap"
                          >
                            <Trash2 className="w-3 h-3 shrink-0" />
                            <span>{isEn ? 'Remove' : 'Hapus'}</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* MasterFX Preset Background Selector */}
                    <div className="space-y-2 pt-1 border-t border-neutral-200/70 dark:border-[#2a2e39]">
                      <div className="flex items-center justify-between gap-2 pt-2">
                        <span className="text-[10.5px] font-black uppercase tracking-wider text-neutral-600 dark:text-neutral-300">
                          {isEn ? 'Background Theme' : 'Tema Background Profil'}
                        </span>
                        <span className="text-[10px] text-neutral-400 dark:text-neutral-500">
                          {isEn ? 'Or upload custom image' : 'Atau unggah foto sendiri'}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                        {PROFILE_BANNER_PRESETS.map((preset) => {
                          const isSelected =
                            profileBanner === preset.id ||
                            (!profileBanner && preset.id === 'preset:mfx-orange');
                          return (
                            <button
                              key={preset.id}
                              type="button"
                              onClick={() => setProfileBanner(preset.id)}
                              className={`group relative h-11 rounded-xl overflow-hidden cursor-pointer transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] ${
                                isSelected
                                  ? 'ring-2 ring-[#ea580c] ring-offset-2 ring-offset-white dark:ring-offset-[#131722]'
                                  : 'border border-neutral-200 dark:border-[#2a2e39] hover:border-[#ea580c]/60'
                              }`}
                              style={{ background: preset.background }}
                              aria-label={preset.label}
                              title={preset.label}
                            >
                              {preset.overlay && (
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none absolute inset-0"
                                  style={
                                    preset.id === 'preset:carbon-grid'
                                      ? { backgroundImage: preset.overlay, backgroundSize: '14px 14px' }
                                      : { background: preset.overlay }
                                  }
                                />
                              )}
                              <span className="relative z-10 text-[9px] font-bold text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)] px-1 truncate block">
                                {preset.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>

                      <p className="text-[10.5px] text-neutral-500 dark:text-neutral-400 leading-snug">
                        {isEn
                          ? 'PNG, JPG, or WebP. Covers are cropped wide (960×360) and synced to your chat profile.'
                          : 'Format PNG, JPG, atau WebP. Latar dipotong lebar (960×360) dan otomatis tampil di profil chat.'}
                      </p>
                    </div>
                  </div>
                </section>

                {/* Profile Info Card */}
                <section className="fintech-card rounded-2xl p-4 sm:p-5 space-y-3.5">
                  <div className="flex items-center gap-2">
                    <UserIcon className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                    <h2 className="text-xs font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-200">
                      {isEn ? 'Profile Information' : 'Informasi Profil'}
                    </h2>
                  </div>

                  <div>
                    <label htmlFor="pv_name" className={labelCls}>
                      {isEn ? 'Full Name' : 'Nama Lengkap'}
                    </label>
                    <input
                      id="pv_name"
                      type="text"
                      required
                      minLength={2}
                      maxLength={120}
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      className={inputCls}
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="pv_bio" className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-400">
                        Bio Trader
                      </label>
                      <span className="text-[10px] font-mono-num text-neutral-400 dark:text-neutral-500">
                        {profileBio.length}/500
                      </span>
                    </div>
                    <textarea
                      id="pv_bio"
                      rows={3}
                      maxLength={500}
                      value={profileBio}
                      onChange={(e) => setProfileBio(e.target.value)}
                      placeholder={
                        isEn
                          ? 'Share your trading style, favorite pairs, or experience...'
                          : 'Ceritakan gaya trading, pair favorit, atau pengalaman Anda...'
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl text-sm bg-neutral-50 dark:bg-[#1e222d] border border-neutral-200 dark:border-[#2a2e39] text-[#131722] dark:text-[#e5e5e5] placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:border-[#ea580c] dark:focus:border-[#fb923c] resize-none outline-none"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setViewMode('overview')}
                      className="h-10 px-4 rounded-full fintech-pill-inactive text-xs font-bold cursor-pointer whitespace-nowrap"
                    >
                      {isEn ? 'Cancel' : 'Batal'}
                    </button>
                    <button
                      type="submit"
                      id="btn_profile_save_changes"
                      disabled={savingProfile || processingAvatar || processingBanner}
                      className="h-10 px-5 rounded-full fintech-pill-primary text-xs font-black disabled:opacity-60 cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
                    >
                      {savingProfile && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {savingProfile
                          ? isEn
                            ? 'Saving...'
                            : 'Menyimpan...'
                          : isEn
                            ? 'Save Changes'
                            : 'Simpan Perubahan'}
                      </span>
                    </button>
                  </div>
                </section>
              </form>

              {/* Security & Password Card (inside Edit Profile Page) */}
              <section className="fintech-card rounded-2xl p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                  <h2 className="text-xs font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-200">
                    {isEn ? 'Security & Password' : 'Keamanan & Password'}
                  </h2>
                </div>
                <form onSubmit={handleChangePassword} className="space-y-3">
                  <div>
                    <label htmlFor="pv_current_pw" className={labelCls}>
                      {isEn ? 'Current Password' : 'Password Saat Ini'}
                    </label>
                    <input
                      id="pv_current_pw"
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder={isEn ? 'Enter current password' : 'Masukkan password saat ini'}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="pv_new_pw" className={labelCls}>
                      {isEn ? 'New Password (min. 8 characters)' : 'Password Baru (min. 8 karakter)'}
                    </label>
                    <input
                      id="pv_new_pw"
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder={isEn ? 'Enter new password' : 'Masukkan password baru'}
                      className={inputCls}
                    />
                  </div>
                  <div className="flex justify-end pt-1">
                    <button
                      type="submit"
                      id="btn_profile_update_password"
                      disabled={savingPassword}
                      className="h-10 px-5 rounded-full fintech-pill-inactive text-xs font-bold disabled:opacity-60 cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
                    >
                      {savingPassword && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>
                        {savingPassword
                          ? isEn
                            ? 'Updating...'
                            : 'Memperbarui...'
                          : isEn
                            ? 'Update Password'
                            : 'Perbarui Password'}
                      </span>
                    </button>
                  </div>
                </form>
              </section>
            </>
          ) : (
            /* OVERVIEW PROFILE PAGE */
            <>
              {user && (
                <section className="fintech-card rounded-2xl overflow-hidden">
                  {/* Profile Cover Background */}
                  <ProfileBanner bannerUrl={user.bannerUrl} className="h-28 sm:h-32 w-full">
                    <button
                      type="button"
                      onClick={openEditPage}
                      aria-label={isEn ? 'Edit background' : 'Ubah background profil'}
                      className="absolute top-2.5 right-2.5 z-10 h-8 px-3 rounded-full bg-black/40 hover:bg-black/60 text-white backdrop-blur-sm text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer active:scale-95 transition-colors whitespace-nowrap"
                    >
                      <ImagePlus className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Cover' : 'Latar'}</span>
                    </button>
                  </ProfileBanner>

                  <div className="px-4 sm:px-5 pb-4 sm:pb-5 space-y-3.5">
                    {/* Overlapping Avatar + Edit CTA */}
                    <div className="-mt-10 flex items-end justify-between gap-3 relative z-10">
                      <UserAvatar
                        src={user.avatarUrl}
                        name={user.fullName || user.username}
                        seed={user.id}
                        size="xl"
                        ring
                      />
                      <button
                        type="button"
                        id="btn_profile_open_edit"
                        onClick={openEditPage}
                        className="h-9 px-4 mb-0.5 rounded-full fintech-pill-inactive text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Edit
                      </button>
                    </div>

                    <div className="min-w-0">
                      <h2 className="text-[17px] sm:text-xl font-black tracking-tight truncate">
                        {user.fullName}
                      </h2>
                      <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                        @{user.username} · {user.email}
                      </p>
                      <p className="text-[11px] font-bold text-[#ea580c] dark:text-[#fb923c] mt-1 truncate">
                        {ROLE_LABELS[user.role] || user.role}
                      </p>
                    </div>

                    {user.bio && (
                      <p className="text-xs text-neutral-600 dark:text-neutral-300 leading-relaxed pt-3 border-t border-neutral-200/70 dark:border-[#2a2e39] whitespace-pre-wrap break-words">
                        {user.bio}
                      </p>
                    )}

                    {isAdminRole(user.role) && (
                      <button
                        type="button"
                        id="btn_profile_open_admin_console"
                        onClick={() => onNavigate('admin')}
                        className="w-full h-11 px-4 rounded-full fintech-pill-primary text-xs sm:text-[13px] font-black tracking-wide flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <span className="inline-flex items-center gap-2 whitespace-nowrap">
                          <ShieldCheck className="w-4 h-4 shrink-0" />
                          <span>{isEn ? 'Open Admin Console' : 'Buka Panel Admin'}</span>
                        </span>
                        <ChevronRight className="w-4 h-4 shrink-0" />
                      </button>
                    )}
                  </div>
                </section>
              )}

              {/* SERVER SWITCHER */}
              {(() => {
                const activeLabel =
                  MASTERFX_SERVERS.find((s) => s.id === activeServerId)?.label ||
                  (isEn ? 'Home (Primary)' : 'Utama (Home)');

                return (
                  <section className="fintech-card rounded-2xl p-4 sm:p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Server className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                        <h3 className="text-xs font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-200 truncate">
                          Server
                        </h3>
                      </div>
                      <span className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 shrink-0">
                        {activeLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-3 place-items-center py-1">
                      {MASTERFX_SERVERS.map((srv) => {
                        const isActive = activeServerId === srv.id;
                        const isPreparing = !isActive && preloadServer?.id === srv.id;
                        const serverNumber =
                          srv.label.match(/\d+/)?.[0] || srv.id.replace(/\D+/g, '') || srv.label;

                        return (
                          <button
                            key={srv.id}
                            type="button"
                            aria-label={srv.label}
                            aria-pressed={isActive}
                            title={srv.label}
                            onClick={() => {
                              if (isActive) {
                                window.location.reload();
                                return;
                              }
                              requestSwitchServer(srv);
                            }}
                            className={`w-14 h-14 sm:w-16 sm:h-16 aspect-square rounded-full border transition-colors cursor-pointer flex items-center justify-center active:scale-95 ${
                              isActive
                                ? 'border-[#ea580c] bg-[#ea580c] text-white'
                                : isPreparing
                                  ? 'border-[#ea580c] bg-[#ea580c]/10 text-[#ea580c] dark:text-[#fb923c]'
                                  : 'border-neutral-200 dark:border-[#2a2e39] bg-neutral-50/70 dark:bg-[#1e222d]/60 text-neutral-700 dark:text-neutral-200 hover:border-[#ea580c]/60 hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                            }`}
                          >
                            {isPreparing ? (
                              <Loader2 className="w-5 h-5 animate-spin shrink-0" />
                            ) : (
                              <span className="text-lg font-bold font-mono-num leading-none">
                                {serverNumber}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="pt-1">
                      <button
                        type="button"
                        onClick={() => requestSwitchServer(null)}
                        disabled={!activeServerId}
                        className={`w-full h-10 px-4 rounded-full text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                          !activeServerId
                            ? 'border border-[#ea580c]/40 bg-[#ea580c]/10 text-[#ea580c] dark:text-[#fb923c] cursor-default'
                            : 'fintech-pill-inactive cursor-pointer'
                        }`}
                      >
                        <Home className="w-3.5 h-3.5 shrink-0" />
                        <span>{isEn ? 'Primary Server (Home)' : 'Server Utama (Home)'}</span>
                      </button>
                    </div>
                  </section>
                );
              })()}

              {/* LANGUAGE */}
              <section className="fintech-card rounded-2xl p-4 sm:p-5 space-y-3.5">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                  <h3 className="text-xs font-black uppercase tracking-wider text-neutral-700 dark:text-neutral-200">
                    {isEn ? 'Language' : 'Bahasa'}
                  </h3>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{isEn ? 'Language' : 'Bahasa Aplikasi'}</div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                      {isEn ? 'Preferred display language' : 'Bahasa menu & profil'}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-full bg-neutral-100 dark:bg-[#1e222d] border border-neutral-200/70 dark:border-[#2a2e39] shrink-0">
                    {(['id', 'en'] as const).map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => updatePref('language', lang)}
                        className={`h-7 px-3 rounded-full text-[11px] font-bold cursor-pointer whitespace-nowrap transition-colors ${
                          prefs.language === lang
                            ? 'bg-white dark:bg-[#131722] text-[#ea580c] dark:text-[#fb923c] shadow-sm'
                            : 'text-neutral-500 dark:text-neutral-400'
                        }`}
                      >
                        {lang === 'id' ? 'ID' : 'EN'}
                      </button>
                    ))}
                  </div>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
