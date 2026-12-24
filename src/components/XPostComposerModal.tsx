import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BadgeCheck,
  Globe,
  ImagePlus,
  Loader2,
  Megaphone,
  Smile,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { UserAvatar } from './UserAvatar';
import {
  compressChatImageFile,
  type ChatSignalPayload,
  type QuotedPostRef,
} from '../services/communityChatService';
import { buildSocialHandle, formatXShortTime } from '../utils/socialText';

export interface XComposerReplyTarget {
  id: string;
  threadRootId?: string;
  sender: string;
  senderId?: string;
  senderAvatarUrl?: string;
  senderIsAdmin?: boolean;
  text: string;
  createdAt?: string;
}

export interface XComposerSignalBuilderProps {
  enabled: boolean;
  onToggle: () => void;
  content: React.ReactNode;
  isValid: boolean;
}

export interface XPostComposerModalProps {
  isOpen: boolean;
  mode: 'post' | 'reply' | 'quote';
  audienceLabel?: string;
  isAnnouncement?: boolean;
  currentUser: {
    id: string;
    name: string;
    username?: string;
    avatarUrl?: string | null;
    isAdmin?: boolean;
  };
  replyTo?: XComposerReplyTarget | null;
  quotedPost?: QuotedPostRef | null;
  maxChars?: number;
  allowImage?: boolean;
  signalBuilder?: XComposerSignalBuilderProps;
  initialText?: string;
  isSubmitting?: boolean;
  onClose: () => void;
  onSubmit: (payload: {
    text: string;
    imageDataUrl?: string;
    includeSignal?: boolean;
  }) => Promise<boolean> | boolean;
}

const QUICK_EMOJIS = ['🚀', '🔥', '📈', '📉', '✅', '❌', '💎', '⚡', '🎯', '👀', '💰', '🤝'];

export const XPostComposerModal: React.FC<XPostComposerModalProps> = ({
  isOpen,
  mode,
  audienceLabel,
  isAnnouncement = false,
  currentUser,
  replyTo,
  quotedPost,
  maxChars = 500,
  allowImage = true,
  signalBuilder,
  initialText = '',
  isSubmitting = false,
  onClose,
  onSubmit,
}) => {
  const [text, setText] = useState(initialText);
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [isProcessingImage, setIsProcessingImage] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [internalSubmitting, setInternalSubmitting] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setText(initialText);
    setPendingImage(null);
    setShowEmojiPicker(false);
    setLocalError(null);
    const t = setTimeout(() => {
      textareaRef.current?.focus();
    }, 60);
    return () => clearTimeout(t);
  }, [isOpen, initialText, mode, replyTo?.id, quotedPost?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting && !internalSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSubmitting, internalSubmitting, onClose]);

  const busy = isSubmitting || internalSubmitting;
  const charCount = text.length;
  const remaining = maxChars - charCount;
  const progress = Math.min(1, charCount / maxChars);
  const ringRadius = 9.5;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - progress);
  const signalActive = Boolean(signalBuilder?.enabled);

  const canSubmit = useMemo(() => {
    if (busy || isProcessingImage) return false;
    if (charCount > maxChars) return false;
    if (signalActive) {
      return Boolean(signalBuilder?.isValid);
    }
    return Boolean(text.trim() || pendingImage || quotedPost);
  }, [busy, isProcessingImage, charCount, maxChars, signalActive, signalBuilder?.isValid, text, pendingImage, quotedPost]);

  const handleImageSelect = async (file?: File | null) => {
    if (!file) return;
    setLocalError(null);
    setIsProcessingImage(true);
    try {
      const compressed = await compressChatImageFile(file);
      setPendingImage(compressed);
    } catch (err: any) {
      setLocalError(err?.message || 'Gagal memproses gambar.');
    } finally {
      setIsProcessingImage(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!allowImage) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          e.preventDefault();
          void handleImageSelect(file);
          break;
        }
      }
    }
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!canSubmit) return;
    setLocalError(null);
    setInternalSubmitting(true);
    try {
      const ok = await onSubmit({
        text: text.trim(),
        imageDataUrl: pendingImage || undefined,
        includeSignal: signalActive,
      });
      if (ok !== false) {
        onClose();
      }
    } catch (err: any) {
      setLocalError(err?.message || 'Gagal mengirim postingan.');
    } finally {
      setInternalSubmitting(false);
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  const submitLabel =
    mode === 'reply' ? 'Balas' : mode === 'quote' ? 'Kutip' : isAnnouncement ? 'Terbitkan' : 'Posting';

  const placeholder =
    mode === 'reply'
      ? 'Kirim balasan Anda'
      : mode === 'quote'
        ? 'Tambahkan komentar...'
        : signalActive
          ? 'Catatan analisis untuk sinyal ini (opsional)...'
          : isAnnouncement
            ? 'Tulis pengumuman resmi MasterFX...'
            : 'Apa yang sedang terjadi di pasar?';

  const renderQuotedSignalBadge = (signal?: ChatSignalPayload) => {
    if (!signal) return null;
    const isBuy = signal.side === 'BUY';
    return (
      <div
        className={`mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-mono-num font-bold border ${
          isBuy
            ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
            : 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30'
        }`}
      >
        {isBuy ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
        <span>{signal.side}</span>
        <span>{signal.symbolCode}</span>
        <span className="opacity-75">@ {signal.entry.toFixed(signal.decimals)}</span>
      </div>
    );
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[120] bg-black/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 select-none"
      onClick={() => !busy && onClose()}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[600px] max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#131722] border border-neutral-200 dark:border-[#2a2e39] shadow-2xl overflow-hidden"
      >
        {/* X.com Composer Top Bar */}
        <div className="shrink-0 h-14 px-4 flex items-center justify-between gap-2 border-b border-neutral-100 dark:border-[#222631]">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="text-[14.5px] font-semibold text-neutral-700 dark:text-neutral-200 hover:text-[#131722] dark:hover:text-white cursor-pointer px-1 py-1 rounded-full transition-colors disabled:opacity-50"
          >
            Batal
          </button>

          <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#ea580c] dark:text-[#fb923c]">
            {isAnnouncement ? (
              <Megaphone className="w-3.5 h-3.5" />
            ) : (
              <Globe className="w-3.5 h-3.5" />
            )}
            <span className="truncate max-w-[180px]">
              {mode === 'reply' && replyTo
                ? `Membalas @${buildSocialHandle(replyTo.sender)}`
                : audienceLabel || (isAnnouncement ? 'Pengumuman Resmi' : 'Semua Orang')}
            </span>
          </span>

          <button
            type="submit"
            disabled={!canSubmit}
            className="h-9 px-4.5 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-[13.5px] font-bold disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer active:scale-95 transition-all inline-flex items-center gap-1.5"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{submitLabel}</span>
          </button>
        </div>

        {/* Scrollable Composer Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-3">
          {/* Parent Post Thread Context when Replying */}
          {mode === 'reply' && replyTo && (
            <div className="flex gap-3">
              <div className="flex flex-col items-center shrink-0">
                <UserAvatar
                  src={replyTo.senderAvatarUrl}
                  name={replyTo.sender}
                  seed={replyTo.senderId || replyTo.sender}
                  size="md"
                />
                <div className="w-[2px] flex-1 min-h-[24px] mt-1.5 rounded-full bg-neutral-200 dark:bg-[#2e3342]" />
              </div>
              <div className="flex-1 min-w-0 pb-2">
                <div className="flex items-center gap-1 flex-wrap text-[13.5px]">
                  <span className="font-bold text-[#131722] dark:text-white truncate">
                    {replyTo.sender}
                  </span>
                  {replyTo.senderIsAdmin && (
                    <BadgeCheck className="w-3.5 h-3.5 text-[#1d9bf0] fill-[#1d9bf0]/15 shrink-0" />
                  )}
                  <span className="text-neutral-500 dark:text-neutral-400">
                    @{buildSocialHandle(replyTo.sender)}
                  </span>
                  {replyTo.createdAt && (
                    <>
                      <span className="text-neutral-400">·</span>
                      <span className="text-neutral-500 dark:text-neutral-400 text-[12.5px]">
                        {formatXShortTime(Date.parse(replyTo.createdAt))}
                      </span>
                    </>
                  )}
                </div>
                <p className="mt-0.5 text-[14px] text-[#131722]/90 dark:text-[#e5e5e5]/90 leading-relaxed whitespace-pre-wrap break-words line-clamp-5">
                  {replyTo.text}
                </p>
                <p className="mt-2 text-[12.5px] text-neutral-500 dark:text-neutral-400">
                  Membalas{' '}
                  <span className="text-[#ea580c] dark:text-[#fb923c] font-semibold">
                    @{buildSocialHandle(replyTo.sender)}
                  </span>
                </p>
              </div>
            </div>
          )}

          {/* Author Avatar + Textarea */}
          <div className="flex gap-3">
            <div className="shrink-0 pt-0.5">
              <UserAvatar
                src={currentUser.avatarUrl}
                name={currentUser.name}
                seed={currentUser.id}
                size="md"
              />
            </div>
            <div className="flex-1 min-w-0">
              <textarea
                ref={textareaRef}
                rows={mode === 'reply' ? 3 : 4}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && canSubmit) {
                    e.preventDefault();
                    void handleSubmit();
                  }
                }}
                placeholder={placeholder}
                className="w-full min-h-[96px] bg-transparent border-0 text-[17px] leading-[1.45] text-[#131722] dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-500 focus:outline-none resize-none"
              />

              {/* Attached Image Preview */}
              {(isProcessingImage || pendingImage) && (
                <div className="relative mt-2 rounded-2xl overflow-hidden border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50 dark:bg-[#1e222d]">
                  {isProcessingImage ? (
                    <div className="h-36 flex items-center justify-center gap-2 text-xs text-neutral-500">
                      <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
                      <span>Mengoptimalkan gambar...</span>
                    </div>
                  ) : (
                    pendingImage && (
                      <>
                        <img
                          src={pendingImage}
                          alt="Pratinjau lampiran"
                          className="w-full max-h-72 object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => setPendingImage(null)}
                          aria-label="Hapus gambar"
                          className="absolute top-2.5 right-2.5 w-8 h-8 rounded-full bg-black/70 hover:bg-black/85 text-white flex items-center justify-center cursor-pointer transition-colors"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </>
                    )
                  )}
                </div>
              )}

              {/* Embedded Quoted Post Preview */}
              {mode === 'quote' && quotedPost && (
                <div className="mt-2.5 rounded-2xl border border-neutral-200 dark:border-[#2e3342] p-3 bg-neutral-50/60 dark:bg-[#181c26]">
                  <div className="flex items-center gap-1.5 min-w-0 text-[13px]">
                    <UserAvatar
                      src={quotedPost.senderAvatarUrl}
                      name={quotedPost.sender}
                      seed={quotedPost.senderId || quotedPost.sender}
                      size="xs"
                    />
                    <span className="font-bold text-[#131722] dark:text-white truncate">
                      {quotedPost.sender}
                    </span>
                    {quotedPost.senderIsAdmin && (
                      <BadgeCheck className="w-3.5 h-3.5 text-[#1d9bf0] fill-[#1d9bf0]/15 shrink-0" />
                    )}
                    <span className="text-neutral-500 dark:text-neutral-400 truncate">
                      @{quotedPost.senderHandle || buildSocialHandle(quotedPost.sender)}
                    </span>
                    <span className="text-neutral-400">·</span>
                    <span className="text-neutral-500 dark:text-neutral-400 text-[12px] shrink-0">
                      {formatXShortTime(Date.parse(quotedPost.createdAt))}
                    </span>
                  </div>
                  {quotedPost.text && (
                    <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#131722]/90 dark:text-[#e5e5e5]/90 whitespace-pre-wrap break-words line-clamp-4">
                      {quotedPost.text}
                    </p>
                  )}
                  {renderQuotedSignalBadge(quotedPost.signal)}
                  {quotedPost.imageDataUrl && (
                    <img
                      src={quotedPost.imageDataUrl}
                      alt="Lampiran kutipan"
                      className="mt-2 w-full max-h-40 object-cover rounded-xl border border-neutral-200 dark:border-[#2a2e39]"
                    />
                  )}
                </div>
              )}

              {/* Signal Trading Card Builder Attachment */}
              {signalBuilder?.enabled && (
                <div className="mt-3 rounded-2xl border border-orange-200/80 dark:border-orange-500/30 bg-orange-50/40 dark:bg-[#1a1f2e] p-3">
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-mono-num font-black uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c]">
                      <TrendingUp className="w-3.5 h-3.5" />
                      Kartu Sinyal Trading
                    </span>
                    <button
                      type="button"
                      onClick={signalBuilder.onToggle}
                      className="w-6 h-6 rounded-full hover:bg-neutral-200/70 dark:hover:bg-[#2a2e39] flex items-center justify-center text-neutral-500 cursor-pointer"
                      aria-label="Hapus lampiran sinyal"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {signalBuilder.content}
                </div>
              )}

              {localError && (
                <div className="mt-2 px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-xs font-medium text-rose-700 dark:text-rose-300">
                  {localError}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Emoji Quick Tray */}
        {showEmojiPicker && (
          <div className="shrink-0 px-4 py-2 border-t border-neutral-100 dark:border-[#222631] bg-neutral-50/70 dark:bg-[#181c26] flex items-center gap-1 overflow-x-auto no-scrollbar">
            {QUICK_EMOJIS.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => {
                  setText((prev) => `${prev}${em}`);
                  textareaRef.current?.focus();
                }}
                className="w-9 h-9 rounded-full hover:bg-neutral-200/70 dark:hover:bg-[#2a2e39] text-lg flex items-center justify-center shrink-0 cursor-pointer transition-transform active:scale-90"
              >
                {em}
              </button>
            ))}
          </div>
        )}

        {/* X.com Bottom Composer Toolbar */}
        <div className="shrink-0 px-3 py-2.5 border-t border-neutral-100 dark:border-[#222631] flex items-center justify-between gap-2 pb-[max(10px,env(safe-area-inset-bottom,10px))]">
          <div className="flex items-center gap-0.5">
            {allowImage && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    void handleImageSelect(file);
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isProcessingImage || busy}
                  onClick={() => fileInputRef.current?.click()}
                  title="Lampirkan gambar"
                  aria-label="Lampirkan gambar"
                  className="w-9 h-9 rounded-full flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] hover:bg-orange-50 dark:hover:bg-orange-500/10 cursor-pointer transition-colors disabled:opacity-40"
                >
                  <ImagePlus className="w-[19px] h-[19px]" />
                </button>
              </>
            )}

            {signalBuilder && (
              <button
                type="button"
                onClick={signalBuilder.onToggle}
                title="Lampirkan sinyal trading"
                aria-label="Lampirkan sinyal trading"
                className={`h-9 px-2.5 rounded-full flex items-center gap-1.5 text-[12px] font-bold cursor-pointer transition-colors ${
                  signalBuilder.enabled
                    ? 'bg-[#ea580c]/15 text-[#ea580c] dark:text-[#fb923c]'
                    : 'text-[#ea580c] dark:text-[#fb923c] hover:bg-orange-50 dark:hover:bg-orange-500/10'
                }`}
              >
                <TrendingUp className="w-[18px] h-[18px]" />
                <span className="hidden sm:inline">Sinyal</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowEmojiPicker((v) => !v)}
              title="Sisipkan emoji"
              aria-label="Sisipkan emoji"
              className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                showEmojiPicker
                  ? 'bg-orange-50 dark:bg-orange-500/15 text-[#ea580c] dark:text-[#fb923c]'
                  : 'text-[#ea580c] dark:text-[#fb923c] hover:bg-orange-50 dark:hover:bg-orange-500/10'
              }`}
            >
              <Smile className="w-[19px] h-[19px]" />
            </button>
          </div>

          {/* Character Counter Ring */}
          <div className="flex items-center gap-2.5 pr-1">
            {charCount > 0 && (
              <div className="flex items-center gap-1.5">
                {remaining <= 40 && (
                  <span
                    className={`text-[11.5px] font-mono-num font-bold ${
                      remaining < 0
                        ? 'text-rose-600'
                        : remaining <= 20
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-neutral-500'
                    }`}
                  >
                    {remaining}
                  </span>
                )}
                <svg className="w-6 h-6 -rotate-90" viewBox="0 0 24 24" aria-hidden="true">
                  <circle
                    cx="12"
                    cy="12"
                    r={ringRadius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    className="text-neutral-200 dark:text-[#2a2e39]"
                  />
                  <circle
                    cx="12"
                    cy="12"
                    r={ringRadius}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringDashOffset}
                    strokeLinecap="round"
                    className={
                      remaining < 0
                        ? 'text-rose-600'
                        : remaining <= 20
                          ? 'text-amber-500'
                          : 'text-[#ea580c] dark:text-[#fb923c]'
                    }
                  />
                </svg>
              </div>
            )}
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
};
