import React, { useState, useEffect } from 'react';
import {
  ExternalLink,
  Share2,
  Edit3,
  ToggleLeft,
  ToggleRight,
  Check,
  X,
  Plus,
  Trash2,
  RefreshCw,
  Save,
  AlertCircle,
  Sparkles,
} from 'lucide-react';
import { SocialLinkItem, SocialPlatform } from '../types/social';
import { socialLinksService } from '../services/socialLinksService';
import { SocialBrandIcon } from './SocialBrandIcon';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import { SkeletonBox, SkeletonCircle, SkeletonLine } from './SkeletonLoader';

interface SocialLinksSectionProps {
  isAdmin?: boolean;
}

const PLATFORM_OPTIONS: { value: SocialPlatform; label: string }[] = [
  { value: 'telegram', label: 'Telegram' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'tiktok', label: 'TikTok' },
  { value: 'youtube', label: 'YouTube' },
  { value: 'twitter', label: 'X (Twitter)' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'discord', label: 'Discord' },
  { value: 'website', label: 'Website' },
  { value: 'other', label: 'Lainnya' },
];

export const SocialLinksSection: React.FC<SocialLinksSectionProps> = ({
  isAdmin = false,
}) => {
  const [links, setLinks] = useState<SocialLinkItem[]>(() =>
    isAdmin ? socialLinksService.getLinks() : socialLinksService.getActiveLinks()
  );
  const [isLoadingLinks, setIsLoadingLinks] = useState<boolean>(() => {
    const cached = isAdmin ? socialLinksService.getLinks() : socialLinksService.getActiveLinks();
    return cached.length === 0;
  });
  
  // Quick Edit State
  const [quickEditItem, setQuickEditItem] = useState<SocialLinkItem | null>(null);
  const [editUrlInput, setEditUrlInput] = useState('');
  const [editTitleInput, setEditTitleInput] = useState('');
  const [editDescInput, setEditDescInput] = useState('');
  const [editBadgeInput, setEditBadgeInput] = useState('');
  const [editPlatformInput, setEditPlatformInput] = useState<SocialPlatform>('telegram');

  // Add New Link State (for Admin)
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [newPlatform, setNewPlatform] = useState<SocialPlatform>('telegram');
  const [newTitle, setNewTitle] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newBadge, setNewBadge] = useState('RESMI');
  const [newIsEnabled, setNewIsEnabled] = useState(true);

  // Deletion Confirmation
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);

  // Process & Toast
  const [isProcessing, setIsProcessing] = useState(false);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [errorToast, setErrorToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    socialLinksService
      .fetchSocialLinks()
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoadingLinks(false);
      });
    const unsub = socialLinksService.subscribe((updated) => {
      setLinks(isAdmin ? updated : updated.filter((l) => Boolean(l.isEnabled)));
      setIsLoadingLinks(false);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [isAdmin]);

  const showSuccess = (msg: string) => {
    setSuccessToast(msg);
    setTimeout(() => setSuccessToast(null), 3000);
  };

  const showError = (msg: string) => {
    setErrorToast(msg);
    setTimeout(() => setErrorToast(null), 3500);
  };

  const handleToggle = async (link: SocialLinkItem, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      setIsProcessing(true);
      await socialLinksService.toggleSocialLink(link.id, !link.isEnabled);
      showSuccess(`Status "${link.title}" diubah menjadi ${!link.isEnabled ? 'Aktif' : 'Nonaktif'}.`);
    } catch (err: any) {
      showError(err.message || 'Gagal mengubah status');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleOpenQuickEdit = (link: SocialLinkItem, e: React.MouseEvent) => {
    e.stopPropagation();
    setQuickEditItem(link);
    setEditUrlInput(link.url);
    setEditTitleInput(link.title);
    setEditDescInput(link.description || '');
    setEditBadgeInput(link.badge || '');
    setEditPlatformInput(link.platform);
  };

  const handleSaveQuickEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickEditItem) return;

    if (!editUrlInput.trim() || !editTitleInput.trim()) {
      showError('URL dan Judul wajib diisi');
      return;
    }

    try {
      setIsProcessing(true);
      await socialLinksService.updateSocialLink(quickEditItem.id, {
        url: editUrlInput.trim(),
        title: editTitleInput.trim(),
        description: editDescInput.trim(),
        badge: editBadgeInput.trim() ? editBadgeInput.trim().toUpperCase() : undefined,
        platform: editPlatformInput,
      });
      showSuccess(`Link "${editTitleInput}" berhasil disimpan!`);
      setQuickEditItem(null);
    } catch (err: any) {
      showError(err.message || 'Gagal menyimpan perubahan');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCreateNew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newUrl.trim()) {
      showError('Judul dan URL wajib diisi');
      return;
    }

    try {
      setIsProcessing(true);
      await socialLinksService.createSocialLink({
        platform: newPlatform,
        title: newTitle.trim(),
        url: newUrl.trim(),
        description: newDesc.trim(),
        badge: newBadge.trim() ? newBadge.trim().toUpperCase() : undefined,
        isEnabled: newIsEnabled,
        order: links.length + 1,
      });
      showSuccess('Media sosial baru berhasil ditambahkan!');
      setIsAddingNew(false);
      setNewTitle('');
      setNewUrl('');
      setNewDesc('');
      setNewBadge('RESMI');
    } catch (err: any) {
      showError(err.message || 'Gagal menambahkan media sosial');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      setIsProcessing(true);
      await socialLinksService.deleteSocialLink(id);
      showSuccess('Media sosial berhasil dihapus.');
      setDeleteConfirmId(null);
    } catch (err: any) {
      showError(err.message || 'Gagal menghapus');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleResetDefaults = async () => {
    if (!confirm('Kembalikan seluruh daftar media sosial ke konfigurasi awal MasterFX?')) {
      return;
    }
    try {
      setIsProcessing(true);
      await socialLinksService.resetToDefaults();
      showSuccess('Media sosial berhasil dikembalikan ke default.');
    } catch (err: any) {
      showError(err.message || 'Gagal mereset ke default');
    } finally {
      setIsProcessing(false);
    }
  };

  // Regular members only see enabled links. Admins see all links to manage them.
  const displayLinks = isAdmin ? links : links.filter((l) => l.isEnabled);

  return (
    <div className="space-y-2.5 font-['Plus_Jakarta_Sans',sans-serif] text-left">
      {/* Toast Alert */}
      {successToast && (
        <div className="p-2.5 rounded-xl fintech-chip border-l-4 border-l-[#059669] text-[#065f46] dark:text-[#34d399] text-xs flex items-center gap-2">
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{successToast}</span>
        </div>
      )}

      {errorToast && (
        <div className="p-2.5 rounded-xl fintech-chip border-l-4 border-l-[#dc2626] text-[#991b1b] dark:text-[#f87171] text-xs flex items-center gap-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{errorToast}</span>
        </div>
      )}

      {/* Section Header */}
      <div className="p-3 fintech-card rounded-2xl flex items-center justify-between">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 mb-0.5">
            <Share2 className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
            <span className="text-[10px] font-sans font-bold tracking-[0.1em] text-[#ea580c] dark:text-[#fb923c] uppercase">
              KOMUNITAS & MEDIA SOSIAL
            </span>
          </div>
          <h3 className="text-xs sm:text-sm font-bold text-[#131722] dark:text-[#e5e5e5] tracking-tight">
            Media Sosial Resmi MasterFX
          </h3>
        </div>

        {/* Admin Header Action Buttons */}
        {isAdmin && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsAddingNew((prev) => !prev)}
              className={`h-7 px-2.5 ${BTN_PRIMARY_FINTECH} rounded-lg text-[10px] font-sans font-bold uppercase flex items-center gap-1 cursor-pointer transition-all active:scale-95`}
              title="Tambah link media sosial baru"
            >
              <Plus className="w-3 h-3" />
              <span>{isAddingNew ? 'Batal' : 'Tambah'}</span>
            </button>
            <button
              type="button"
              onClick={handleResetDefaults}
              disabled={isProcessing}
              className={`h-7 px-2 fintech-pill-inactive hover:text-[#131722] dark:hover:text-[#e5e5e5] rounded-lg text-[10px] font-sans font-bold flex items-center gap-1 cursor-pointer transition-colors disabled:opacity-75 ${isProcessing ? 'mfx-btn-skeleton !opacity-95' : ''}`}
              title="Reset ke pengaturan default"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {/* Admin Quick Instructions Banner */}
      {isAdmin && (
        <div className="px-3 py-1.5 rounded-xl fintech-subcard text-[10px] font-sans text-[#525252] dark:text-[#e5e5e5] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 truncate">
            <span className="w-2 h-2 rounded-full bg-[#ea580c] shrink-0" />
            <span className="font-bold">MODE ADMIN:</span>
            <span className="truncate">Aktifkan/Nonaktifkan tombol atau klik Ganti Link</span>
          </div>
          <span className="text-[9px] text-[#ea580c] dark:text-[#fb923c] font-bold shrink-0">
            {links.filter((l) => l.isEnabled).length} AKTIF / {links.length} TOTAL
          </span>
        </div>
      )}

      {/* Admin Add New Link Form */}
      {isAdmin && isAddingNew && (
        <form
          onSubmit={handleCreateNew}
          className="p-3.5 fintech-card rounded-2xl space-y-2.5 text-xs"
        >
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#131722] dark:text-[#e5e5e5] font-sans uppercase flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
              <span>Tambah Media Sosial Baru</span>
            </span>
            <button
              type="button"
              onClick={() => setIsAddingNew(false)}
              className="text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[9.5px] font-sans font-bold text-[#737373] dark:text-[#8a8a8a] uppercase mb-0.5">
                Platform
              </label>
              <select
                value={newPlatform}
                onChange={(e) => setNewPlatform(e.target.value as SocialPlatform)}
                className="w-full h-8 px-2 bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-lg text-xs text-[#131722] dark:text-[#e5e5e5] font-sans outline-none focus:border-[#ea580c]"
              >
                {PLATFORM_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[9.5px] font-sans font-bold text-[#737373] dark:text-[#8a8a8a] uppercase mb-0.5">
                Badge Tag
              </label>
              <input
                type="text"
                value={newBadge}
                onChange={(e) => setNewBadge(e.target.value)}
                placeholder="RESMI, VIP, KONTEN"
                className="w-full h-8 px-2 bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-lg text-xs text-[#131722] dark:text-[#e5e5e5] font-sans uppercase outline-none focus:border-[#ea580c]"
              />
            </div>
          </div>

          <div>
            <label className="block text-[9.5px] font-sans font-bold text-[#737373] dark:text-[#8a8a8a] uppercase mb-0.5">
              Judul Kanal / Akun
            </label>
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Contoh: Telegram Channel VIP MasterFX"
              className="w-full h-8 px-2 bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-lg text-xs text-[#131722] dark:text-[#e5e5e5] outline-none focus:border-[#ea580c]"
            />
          </div>

          <div>
            <label className="block text-[9.5px] font-sans font-bold text-[#737373] dark:text-[#8a8a8a] uppercase mb-0.5">
              URL Link (Contoh: https://t.me/...)
            </label>
            <input
              type="url"
              required
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              placeholder="https://..."
              className="w-full h-8 px-2 bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-lg text-xs text-[#131722] dark:text-[#e5e5e5] font-sans outline-none focus:border-[#ea580c]"
            />
          </div>

          <div>
            <label className="block text-[9.5px] font-sans font-bold text-[#737373] dark:text-[#8a8a8a] uppercase mb-0.5">
              Keterangan Singkat
            </label>
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Contoh: Analisis Harian, Diskusi & Signal Real-Time"
              className="w-full h-8 px-2 bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-lg text-xs text-[#131722] dark:text-[#e5e5e5] outline-none focus:border-[#ea580c]"
            />
          </div>

          <div className="flex items-center justify-between pt-1">
            <label className="flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={newIsEnabled}
                onChange={(e) => setNewIsEnabled(e.target.checked)}
                className="accent-[#ea580c] w-3.5 h-3.5 cursor-pointer"
              />
              <span className="text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5]">
                Langsung Aktifkan
              </span>
            </label>

            <button
              type="submit"
              disabled={isProcessing}
              className={`h-7 px-3 ${BTN_PRIMARY_FINTECH} rounded-lg font-sans font-bold uppercase text-[10.5px] flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap disabled:opacity-75 ${isProcessing ? 'mfx-btn-skeleton !opacity-95' : ''}`}
            >
              <Check className="w-3 h-3" />
              <span>{isProcessing ? 'Menyimpan...' : 'Simpan Link'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Social Links List */}
      <div className="space-y-1.5">
        {isLoadingLinks && displayLinks.length === 0 ? (
          <div aria-busy="true" aria-label="Memuat daftar media sosial" className="space-y-1.5">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="p-2.5 sm:p-3 rounded-xl fintech-card flex items-center justify-between gap-2.5">
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <SkeletonCircle className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg" />
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <SkeletonLine className="h-3.5 w-36" />
                    <SkeletonLine className="h-2.5 w-48" />
                  </div>
                </div>
                <SkeletonBox className="h-7 w-16 rounded-lg shrink-0" accent />
              </div>
            ))}
          </div>
        ) : displayLinks.length === 0 ? (
          <div className="p-4 bg-[#ffffff] dark:bg-[#1e222d] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-xl text-center text-xs text-[#737373] dark:text-[#8a8a8a] font-sans">
            Tidak ada media sosial yang aktif saat ini.
          </div>
        ) : (
          displayLinks.map((link) => {
            return (
              <div
                key={link.id}
                className={`p-2.5 sm:p-3 rounded-xl fintech-card transition-all ${
                  link.isEnabled
                    ? 'hover:border-[#ea580c]/50'
                    : 'opacity-65'
                }`}
              >
                <div className="flex items-center justify-between gap-2.5">
                  {/* Left: Platform Icon & Info */}
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-8 h-8 sm:w-9 sm:h-9 fintech-subcard rounded-lg flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] shrink-0">
                      <SocialBrandIcon platform={link.platform} size="md" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-xs text-[#131722] dark:text-[#e5e5e5] leading-tight break-words">
                          {link.title}
                        </span>
                        {link.badge && (
                          <span className="px-1.5 py-0.2 rounded-md text-[8px] font-sans font-bold fintech-badge uppercase shrink-0">
                            {link.badge}
                          </span>
                        )}
                        {isAdmin && !link.isEnabled && (
                          <span className="px-1.5 py-0.2 rounded-md text-[8px] font-sans font-bold bg-[#f0f0f0] dark:bg-[#2a2e39] text-[#737373] dark:text-[#8a8a8a] border border-[#e5e5e5] dark:border-[#2a2e39] uppercase shrink-0">
                            NONAKTIF
                          </span>
                        )}
                      </div>

                      {link.description && (
                        <p className="text-[10.5px] text-[#737373] dark:text-[#8a8a8a] truncate mt-0.5">
                          {link.description}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Right: Actions */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* Admin Toggle Switch (Aktif / Nonaktif) */}
                    {isAdmin && (
                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={(e) => handleToggle(link, e)}
                        title={link.isEnabled ? 'Klik untuk Menonaktifkan' : 'Klik untuk Mengaktifkan'}
                        className={`h-7 px-2 border rounded-lg flex items-center gap-1 text-[9.5px] font-sans font-bold transition-all cursor-pointer active:scale-95 disabled:opacity-75 ${
                          link.isEnabled
                            ? 'fintech-pill-inactive text-[#059669] dark:text-[#34d399]'
                            : 'fintech-pill-inactive'
                        } ${isProcessing ? 'mfx-btn-skeleton !opacity-95' : ''}`}
                      >
                        {link.isEnabled ? (
                          <>
                            <ToggleRight className="w-3.5 h-3.5 text-[#059669] dark:text-[#34d399]" />
                            <span>Aktif</span>
                          </>
                        ) : (
                          <>
                            <ToggleLeft className="w-3.5 h-3.5 text-[#737373] dark:text-[#8a8a8a]" />
                            <span>Mati</span>
                          </>
                        )}
                      </button>
                    )}

                    {/* Admin Ganti Link Button */}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={(e) => handleOpenQuickEdit(link, e)}
                        title="Ganti Link URL, Judul & Platform"
                        className="h-7 px-2 fintech-pill-inactive hover:border-[#ea580c] rounded-lg hover:text-[#ea580c] dark:hover:text-[#fb923c] text-[9.5px] font-sans font-bold flex items-center gap-1 transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                        <span className="hidden sm:inline">Ganti Link</span>
                      </button>
                    )}

                    {/* Admin Delete Button */}
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteConfirmId(link.id);
                        }}
                        title="Hapus media sosial"
                        className="w-7 h-7 flex items-center justify-center fintech-pill-inactive rounded-lg hover:text-[#dc2626] dark:hover:text-[#f87171] transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}

                    {/* Visit / Open External Link Button */}
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`h-7 px-2.5 ${BTN_PRIMARY_FINTECH} rounded-lg text-[10px] font-sans font-bold uppercase flex items-center gap-1 transition-all cursor-pointer active:scale-95 shrink-0`}
                      title={`Buka ${link.title}`}
                    >
                      <span>Buka</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>

                {/* Inline Delete Confirmation */}
                {isAdmin && deleteConfirmId === link.id && (
                  <div className="mt-2 p-2 rounded-lg fintech-badge-red flex items-center justify-between text-xs">
                    <span className="font-bold text-[10.5px]">
                      Hapus link "{link.title}"?
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(null)}
                        className="h-6 px-2.5 rounded-md bg-[#ffffff] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] text-[#737373] dark:text-[#8a8a8a] font-sans text-[10px] cursor-pointer"
                      >
                        Batal
                      </button>
                      <button
                        type="button"
                        disabled={isProcessing}
                        onClick={(e) => handleDelete(link.id, e)}
                        className={`h-6 px-2.5 rounded-md bg-[#dc2626] hover:bg-[#b91c1c] text-[#ffffff] font-sans font-bold text-[10px] cursor-pointer disabled:opacity-75 inline-flex items-center justify-center gap-1 ${isProcessing ? 'mfx-btn-skeleton !opacity-95' : ''}`}
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Quick Edit Modal (Ganti Link) */}
      {quickEditItem && (
        <div className="p-3.5 fintech-card border-2 border-[#ea580c] rounded-2xl space-y-2.5 text-xs mt-2">
          <div className="flex items-center justify-between border-b border-[#e5e5e5] dark:border-[#2a2e39] pb-1.5">
            <span className="font-bold font-sans text-[#131722] dark:text-[#e5e5e5] uppercase flex items-center gap-1.5">
              <Edit3 className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
              <span>Ganti Link: {quickEditItem.title}</span>
            </span>
            <button
              type="button"
              onClick={() => setQuickEditItem(null)}
              className="text-[#737373] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSaveQuickEdit} className="space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[9.5px] font-sans font-bold text-[#737373] dark:text-[#8a8a8a] uppercase mb-0.5">
                  Platform
                </label>
                <select
                  value={editPlatformInput}
                  onChange={(e) => setEditPlatformInput(e.target.value as SocialPlatform)}
                  className="w-full h-8 px-2 bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-lg text-xs text-[#131722] dark:text-[#e5e5e5] font-sans outline-none focus:border-[#ea580c]"
                >
                  {PLATFORM_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[9.5px] font-sans font-bold text-[#737373] dark:text-[#8a8a8a] uppercase mb-0.5">
                  Badge Tag
                </label>
                <input
                  type="text"
                  value={editBadgeInput}
                  onChange={(e) => setEditBadgeInput(e.target.value)}
                  placeholder="RESMI, VIP, dsb"
                  className="w-full h-8 px-2 bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-lg text-xs text-[#131722] dark:text-[#e5e5e5] font-sans uppercase outline-none focus:border-[#ea580c]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[9.5px] font-sans font-bold text-[#737373] dark:text-[#8a8a8a] uppercase mb-0.5">
                URL / Link Tujuan Baru (Ganti Link)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="url"
                  required
                  value={editUrlInput}
                  onChange={(e) => setEditUrlInput(e.target.value)}
                  placeholder="https://..."
                  className="flex-1 h-8 px-2 bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-lg text-xs text-[#131722] dark:text-[#e5e5e5] font-sans outline-none focus:border-[#ea580c]"
                />
                <a
                  href={editUrlInput}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="h-8 px-2.5 bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-lg text-[#131722] dark:text-[#e5e5e5] flex items-center justify-center text-[10px] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] shrink-0 transition-colors"
                  title="Tes link di tab baru"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
                </a>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="block text-[9.5px] font-sans font-bold text-[#737373] dark:text-[#8a8a8a] uppercase mb-0.5">
                  Nama / Judul Kanal
                </label>
                <input
                  type="text"
                  required
                  value={editTitleInput}
                  onChange={(e) => setEditTitleInput(e.target.value)}
                  className="w-full h-8 px-2 bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-lg text-xs text-[#131722] dark:text-[#e5e5e5] outline-none focus:border-[#ea580c]"
                />
              </div>

              <div>
                <label className="block text-[9.5px] font-sans font-bold text-[#737373] dark:text-[#8a8a8a] uppercase mb-0.5">
                  Keterangan Singkat
                </label>
                <input
                  type="text"
                  value={editDescInput}
                  onChange={(e) => setEditDescInput(e.target.value)}
                  className="w-full h-8 px-2 bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] rounded-lg text-xs text-[#131722] dark:text-[#e5e5e5] outline-none focus:border-[#ea580c]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => setQuickEditItem(null)}
                className="h-7 px-3 bg-[#f0f0f0] dark:bg-[#2a2e39] border border-[#e5e5e5] dark:border-[#2a2e39] text-[#737373] dark:text-[#8a8a8a] hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] rounded-lg font-sans font-bold text-[10.5px] cursor-pointer transition-colors"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isProcessing}
                className={`h-7 px-3 ${BTN_PRIMARY_FINTECH} rounded-lg font-sans font-bold uppercase text-[10.5px] flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap disabled:opacity-75 ${isProcessing ? 'mfx-btn-skeleton !opacity-95' : ''}`}
              >
                <Check className="w-3 h-3" />
                <span>{isProcessing ? 'Menyimpan...' : 'Simpan Link'}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
