import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Bookmark,
  Copy,
  Heart,
  Link2,
  MessageCircle,
  MoreHorizontal,
  Pin,
  Quote,
  Repeat2,
  Send,
  Share,
  Trash2,
  TrendingDown,
  TrendingUp,
  UserMinus,
  UserPlus,
} from 'lucide-react';
import { UserAvatar } from './UserAvatar';
import type {
  ChatSignalPayload,
  PostEngagementSummary,
  QuotedPostRef,
} from '../services/communityChatService';
import { buildSocialHandle, formatXShortTime } from '../utils/socialText';

export interface XPostCardProps {
  id: string;
  room: string;
  senderId: string;
  senderName: string;
  senderAvatarUrl?: string;
  senderIsAdmin?: boolean;
  createdAt: string | number;
  text: string;
  imageDataUrl?: string;
  signalNode?: React.ReactNode;
  quotedPost?: QuotedPostRef;
  replyToSender?: string;
  replyCount?: number;
  engagement?: PostEngagementSummary;
  repostedByLabel?: string | null;
  isPinned?: boolean;
  isMine?: boolean;
  canDelete?: boolean;
  canPin?: boolean;
  isFollowingAuthor?: boolean;
  pending?: boolean;
  sendFailed?: boolean;
  showThreadLineAbove?: boolean;
  showThreadLineBelow?: boolean;
  isFocused?: boolean;
  onOpenThread?: () => void;
  onOpenProfile?: () => void;
  onOpenQuotedPost?: (quoted: QuotedPostRef) => void;
  onImageClick?: (src: string) => void;
  onReply?: () => void;
  onToggleRepost?: () => void;
  onQuote?: () => void;
  onToggleLike?: () => void;
  onToggleBookmark?: () => void;
  onToggleFollow?: () => void;
  onTogglePin?: () => void;
  onSendDm?: () => void;
  onShare?: () => void;
  onCopyText?: () => void;
  onCopyLink?: () => void;
  onDelete?: () => void;
  onTagClick?: (tag: string) => void;
}

const TOKEN_RE = /(@[a-zA-Z0-9_]{2,32}|#[a-zA-Z0-9_]{2,40}|https?:\/\/[^\s]+)/g;

function renderInteractiveText(
  text: string,
  onTagClick?: (tag: string) => void
): React.ReactNode {
  if (!text) return null;
  const parts = text.split(TOKEN_RE);
  return parts.map((part, idx) => {
    if (!part) return null;
    if (part.startsWith('@') || part.startsWith('#')) {
      return (
        <button
          key={idx}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTagClick?.(part);
          }}
          className="text-[#ea580c] dark:text-[#fb923c] font-medium hover:underline cursor-pointer inline"
        >
          {part}
        </button>
      );
    }
    if (/^https?:\/\//i.test(part)) {
      return (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className="text-[#1d9bf0] hover:underline break-all"
        >
          {part.replace(/^https?:\/\/(www\.)?/i, '').slice(0, 44)}
          {part.replace(/^https?:\/\/(www\.)?/i, '').length > 44 ? '…' : ''}
        </a>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function renderCompactCount(count: number): string {
  if (!count || count <= 0) return '';
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(count);
}

function QuotedSignalMini({ signal }: { signal?: ChatSignalPayload }) {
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
}

export const XPostCard: React.FC<XPostCardProps> = React.memo(({
  id,
  senderId,
  senderName,
  senderAvatarUrl,
  senderIsAdmin,
  createdAt,
  text,
  imageDataUrl,
  signalNode,
  quotedPost,
  replyToSender,
  replyCount = 0,
  engagement,
  repostedByLabel,
  isPinned,
  isMine,
  canDelete,
  canPin,
  isFollowingAuthor,
  pending,
  sendFailed,
  showThreadLineAbove,
  showThreadLineBelow,
  isFocused = false,
  onOpenThread,
  onOpenProfile,
  onOpenQuotedPost,
  onImageClick,
  onReply,
  onToggleRepost,
  onQuote,
  onToggleLike,
  onToggleBookmark,
  onToggleFollow,
  onTogglePin,
  onSendDm,
  onShare,
  onCopyText,
  onCopyLink,
  onDelete,
  onTagClick,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [repostMenuOpen, setRepostMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const repostMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen && !repostMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (menuOpen && menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setConfirmDelete(false);
      }
      if (
        repostMenuOpen &&
        repostMenuRef.current &&
        !repostMenuRef.current.contains(e.target as Node)
      ) {
        setRepostMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [menuOpen, repostMenuOpen]);

  const handle = buildSocialHandle(senderName);
  const timestampMs =
    typeof createdAt === 'number' ? createdAt : Date.parse(String(createdAt || '')) || Date.now();
  const shortTime = pending ? 'Mengirim…' : sendFailed ? 'Gagal' : formatXShortTime(timestampMs);
  const fullTimeLabel = (() => {
    try {
      const d = new Date(timestampMs);
      const t = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
      const date = d.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
      return `${t} · ${date}`;
    } catch {
      return shortTime;
    }
  })();

  const likesCount = engagement?.likes || 0;
  const repostsCount = (engagement?.reposts || 0) + (engagement?.quotes || 0);
  const bookmarksCount = engagement?.bookmarks || 0;
  const liked = Boolean(engagement?.likedByMe);
  const reposted = Boolean(engagement?.repostedByMe);
  const bookmarked = Boolean(engagement?.bookmarkedByMe);

  const renderAttribution = () => {
    if (isPinned) {
      return (
        <div className="flex items-center gap-2 mb-1 pl-7 text-[12px] font-bold text-neutral-500 dark:text-neutral-400">
          <Pin className="w-3.5 h-3.5 shrink-0" />
          <span>Disematkan</span>
        </div>
      );
    }
    if (repostedByLabel) {
      return (
        <div className="flex items-center gap-2 mb-1 pl-7 text-[12px] font-bold text-neutral-500 dark:text-neutral-400">
          <Repeat2 className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="truncate">{repostedByLabel}</span>
        </div>
      );
    }
    return null;
  };

  if (isFocused) {
    return (
      <article
        id={`x_post_focus_${id}`}
        className="px-4 pt-3 pb-1 border-b border-neutral-200/80 dark:border-[#222631] bg-white dark:bg-[#131722]"
      >
        {renderAttribution()}

        {/* Author Row */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onOpenProfile}
            className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer group"
          >
            <UserAvatar
              src={senderAvatarUrl}
              name={senderName}
              seed={senderId}
              size="md"
              className="border border-neutral-200/70 dark:border-[#2a2e39]"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1 min-w-0">
                <span className="text-[15.5px] font-extrabold text-[#131722] dark:text-white truncate group-hover:underline">
                  {senderName}
                </span>
                {senderIsAdmin && (
                  <BadgeCheck className="w-[16px] h-[16px] text-[#1d9bf0] fill-[#1d9bf0]/15 shrink-0" />
                )}
              </div>
              <span className="block text-[13px] text-neutral-500 dark:text-neutral-400 truncate">
                @{handle}
              </span>
            </div>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {!isMine && onToggleFollow && (
              <button
                type="button"
                onClick={onToggleFollow}
                className={`h-8 px-3.5 rounded-full text-[12.5px] font-bold cursor-pointer transition-colors ${
                  isFollowingAuthor
                    ? 'border border-neutral-300 dark:border-[#3b4152] text-[#131722] dark:text-white hover:border-rose-300 hover:text-rose-600'
                    : 'bg-[#131722] dark:bg-white text-white dark:text-[#131722] hover:opacity-90'
                }`}
              >
                {isFollowingAuthor ? 'Mengikuti' : 'Ikuti'}
              </button>
            )}
            <div ref={menuRef} className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-label="Opsi postingan"
                className="w-8 h-8 rounded-full flex items-center justify-center text-neutral-500 hover:text-[#ea580c] hover:bg-neutral-100 dark:hover:bg-white/[0.06] cursor-pointer"
              >
                <MoreHorizontal className="w-[18px] h-[18px]" />
              </button>
              {menuOpen && (
                <div className="absolute right-0 top-9 z-40 w-52 rounded-2xl bg-white dark:bg-[#1b1f2b] border border-neutral-200 dark:border-[#2e3342] shadow-xl py-1.5 overflow-hidden">
                  {canPin && onTogglePin && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onTogglePin();
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#252a38] flex items-center gap-2.5 cursor-pointer"
                    >
                      <Pin className="w-4 h-4" />
                      <span>{isPinned ? 'Lepas sematan' : 'Sematkan'}</span>
                    </button>
                  )}
                  {!isMine && onSendDm && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onSendDm();
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#252a38] flex items-center gap-2.5 cursor-pointer"
                    >
                      <Send className="w-4 h-4" />
                      <span>Kirim pesan pribadi</span>
                    </button>
                  )}
                  {onCopyText && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onCopyText();
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#252a38] flex items-center gap-2.5 cursor-pointer"
                    >
                      <Copy className="w-4 h-4" />
                      <span>Salin teks</span>
                    </button>
                  )}
                  {onCopyLink && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onCopyLink();
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#252a38] flex items-center gap-2.5 cursor-pointer"
                    >
                      <Link2 className="w-4 h-4" />
                      <span>Salin tautan</span>
                    </button>
                  )}
                  {canDelete && onDelete && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!confirmDelete) {
                          setConfirmDelete(true);
                          return;
                        }
                        setMenuOpen(false);
                        setConfirmDelete(false);
                        onDelete();
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>{confirmDelete ? 'Ketuk lagi untuk hapus' : 'Hapus postingan'}</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Replying to */}
        {replyToSender && (
          <p className="mt-2 text-[13px] text-neutral-500 dark:text-neutral-400">
            Membalas{' '}
            <span className="text-[#ea580c] dark:text-[#fb923c] font-semibold">
              @{buildSocialHandle(replyToSender)}
            </span>
          </p>
        )}

        {/* Large Focused Body */}
        {text && (
          <div className="mt-3 text-[17px] leading-[1.5] text-[#131722] dark:text-white whitespace-pre-wrap break-words select-text">
            {renderInteractiveText(text, onTagClick)}
          </div>
        )}

        {/* Signal Card */}
        {signalNode && <div className="mt-3">{signalNode}</div>}

        {/* Media Image */}
        {imageDataUrl && (
          <img
            src={imageDataUrl}
            alt="Lampiran postingan"
            onClick={() => onImageClick?.(imageDataUrl)}
            className="mt-3 w-full max-h-[420px] object-cover rounded-2xl border border-neutral-200 dark:border-[#2a2e39] cursor-pointer"
          />
        )}

        {/* Quoted Post */}
        {quotedPost && (
          <div
            role="button"
            tabIndex={0}
            onClick={() => onOpenQuotedPost?.(quotedPost)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') onOpenQuotedPost?.(quotedPost);
            }}
            className="mt-3 rounded-2xl border border-neutral-200 dark:border-[#2e3342] p-3 hover:bg-neutral-50/70 dark:hover:bg-[#1a1e29] cursor-pointer transition-colors"
          >
            <div className="flex items-center gap-1.5 text-[13px] min-w-0">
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
              <p className="mt-1.5 text-[14px] text-[#131722]/90 dark:text-[#e5e5e5]/90 leading-relaxed whitespace-pre-wrap break-words">
                {quotedPost.text}
              </p>
            )}
            <QuotedSignalMini signal={quotedPost.signal} />
            {quotedPost.imageDataUrl && (
              <img
                src={quotedPost.imageDataUrl}
                alt="Lampiran kutipan"
                className="mt-2 w-full max-h-56 object-cover rounded-xl border border-neutral-200 dark:border-[#2a2e39]"
              />
            )}
          </div>
        )}

        {/* Exact Timestamp Row */}
        <div className="mt-3 pb-3 border-b border-neutral-100 dark:border-[#222631] text-[13.5px] text-neutral-500 dark:text-neutral-400">
          <span>{fullTimeLabel}</span>
          <span className="mx-1.5">·</span>
          <span className="font-semibold text-[#131722] dark:text-white">MasterFX</span>
        </div>

        {/* Live Engagement Stats Row */}
        {(repostsCount > 0 || likesCount > 0 || bookmarksCount > 0 || replyCount > 0) && (
          <div className="py-2.5 border-b border-neutral-100 dark:border-[#222631] flex items-center flex-wrap gap-x-4 gap-y-1 text-[13.5px]">
            {replyCount > 0 && (
              <span>
                <strong className="font-mono-num text-[#131722] dark:text-white">
                  {replyCount.toLocaleString('id-ID')}
                </strong>{' '}
                <span className="text-neutral-500 dark:text-neutral-400">Balasan</span>
              </span>
            )}
            {(engagement?.reposts || 0) > 0 && (
              <span>
                <strong className="font-mono-num text-[#131722] dark:text-white">
                  {(engagement?.reposts || 0).toLocaleString('id-ID')}
                </strong>{' '}
                <span className="text-neutral-500 dark:text-neutral-400">Posting ulang</span>
              </span>
            )}
            {(engagement?.quotes || 0) > 0 && (
              <span>
                <strong className="font-mono-num text-[#131722] dark:text-white">
                  {(engagement?.quotes || 0).toLocaleString('id-ID')}
                </strong>{' '}
                <span className="text-neutral-500 dark:text-neutral-400">Kutipan</span>
              </span>
            )}
            {likesCount > 0 && (
              <span>
                <strong className="font-mono-num text-[#131722] dark:text-white">
                  {likesCount.toLocaleString('id-ID')}
                </strong>{' '}
                <span className="text-neutral-500 dark:text-neutral-400">Suka</span>
              </span>
            )}
            {bookmarksCount > 0 && (
              <span>
                <strong className="font-mono-num text-[#131722] dark:text-white">
                  {bookmarksCount.toLocaleString('id-ID')}
                </strong>{' '}
                <span className="text-neutral-500 dark:text-neutral-400">Marka</span>
              </span>
            )}
          </div>
        )}

        {/* Full Action Bar */}
        <div className="h-12 flex items-center justify-around">
          <button
            type="button"
            onClick={onReply}
            aria-label="Balas"
            className="w-10 h-10 rounded-full flex items-center justify-center text-neutral-500 hover:text-[#1d9bf0] hover:bg-[#1d9bf0]/10 cursor-pointer transition-colors"
          >
            <MessageCircle className="w-[19px] h-[19px]" />
          </button>

          <div ref={repostMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setRepostMenuOpen((v) => !v)}
              aria-label="Posting ulang atau kutip"
              className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                reposted
                  ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                  : 'text-neutral-500 hover:text-emerald-600 hover:bg-emerald-500/10'
              }`}
            >
              <Repeat2 className="w-[20px] h-[20px]" />
            </button>
            {repostMenuOpen && (
              <div className="absolute left-1/2 -translate-x-1/2 bottom-11 z-40 w-52 rounded-2xl bg-white dark:bg-[#1b1f2b] border border-neutral-200 dark:border-[#2e3342] shadow-xl py-1.5 overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    setRepostMenuOpen(false);
                    onToggleRepost?.();
                  }}
                  className={`w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold flex items-center gap-2.5 hover:bg-neutral-50 dark:hover:bg-[#252a38] cursor-pointer ${
                    reposted ? 'text-emerald-600 dark:text-emerald-400' : 'text-[#131722] dark:text-[#e5e5e5]'
                  }`}
                >
                  <Repeat2 className="w-4 h-4" />
                  <span>{reposted ? 'Batalkan posting ulang' : 'Posting ulang'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRepostMenuOpen(false);
                    onQuote?.();
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold text-[#131722] dark:text-[#e5e5e5] flex items-center gap-2.5 hover:bg-neutral-50 dark:hover:bg-[#252a38] cursor-pointer"
                >
                  <Quote className="w-4 h-4" />
                  <span>Kutip</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleLike}
            aria-label="Suka"
            className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-all active:scale-125 ${
              liked
                ? 'text-rose-600 dark:text-rose-400 bg-rose-500/10'
                : 'text-neutral-500 hover:text-rose-600 hover:bg-rose-500/10'
            }`}
          >
            <Heart className={`w-[19px] h-[19px] ${liked ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onToggleBookmark}
            aria-label="Marka"
            className={`w-10 h-10 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
              bookmarked
                ? 'text-[#ea580c] dark:text-[#fb923c] bg-neutral-100/90 dark:bg-white/[0.08]'
                : 'text-neutral-500 hover:text-[#ea580c] hover:bg-neutral-100 dark:hover:bg-white/[0.06]'
            }`}
          >
            <Bookmark className={`w-[19px] h-[19px] ${bookmarked ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onShare || onCopyLink}
            aria-label="Bagikan"
            className="w-10 h-10 rounded-full flex items-center justify-center text-neutral-500 hover:text-[#1d9bf0] hover:bg-[#1d9bf0]/10 cursor-pointer transition-colors"
          >
            <Share className="w-[19px] h-[19px]" />
          </button>
        </div>
      </article>
    );
  }

  return (
    <article
      id={`x_post_${id}`}
      onClick={() => onOpenThread?.()}
      className={`px-4 py-3 ${
        showThreadLineBelow ? '' : 'border-b border-neutral-100 dark:border-[#222631]'
      } hover:bg-neutral-50/70 dark:hover:bg-[#181c26]/65 transition-colors select-text ${
        onOpenThread ? 'cursor-pointer' : ''
      } ${pending ? 'opacity-65' : ''}`}
    >
      {renderAttribution()}

      <div className="flex gap-3 min-w-0">
        {/* Avatar + Optional Thread Connector Lines */}
        <div className="flex flex-col items-center shrink-0">
          {showThreadLineAbove && (
            <div className="w-[2px] h-2 -mt-2 mb-1 rounded-full bg-neutral-200 dark:bg-[#2e3342]" />
          )}
          <div onClick={(e) => e.stopPropagation()}>
            <UserAvatar
              src={senderAvatarUrl}
              name={senderName}
              seed={senderId}
              size="md"
              onClick={onOpenProfile}
              title={`Lihat profil ${senderName}`}
              className="border border-neutral-200/70 dark:border-[#2a2e39]"
            />
          </div>
          {showThreadLineBelow && (
            <div className="w-[2px] flex-1 min-h-[20px] mt-1.5 rounded-full bg-neutral-200 dark:bg-[#2e3342]" />
          )}
        </div>

        {/* Content Column */}
        <div className="flex-1 min-w-0">
          {/* Header Row */}
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenProfile?.();
              }}
              className="min-w-0 flex items-center flex-wrap gap-x-1 text-left leading-tight cursor-pointer group"
            >
              <span className="text-[14.5px] font-extrabold text-[#131722] dark:text-white group-hover:underline truncate max-w-[160px] sm:max-w-[230px]">
                {senderName}
              </span>
              {senderIsAdmin && (
                <BadgeCheck className="w-[15px] h-[15px] text-[#1d9bf0] fill-[#1d9bf0]/15 shrink-0" />
              )}
              <span className="text-[13.5px] text-neutral-500 dark:text-neutral-400 truncate max-w-[115px] sm:max-w-[160px]">
                @{handle}
              </span>
              <span className="text-neutral-400 text-[13px]">·</span>
              <span className="text-[13px] text-neutral-500 dark:text-neutral-400 whitespace-nowrap">
                {shortTime}
              </span>
            </button>

            {!pending && (
              <div
                ref={menuRef}
                onClick={(e) => e.stopPropagation()}
                className="relative shrink-0"
              >
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen((v) => !v);
                    setConfirmDelete(false);
                  }}
                  aria-label="Opsi postingan"
                  className="w-7 h-7 -mr-1.5 -mt-1 rounded-full flex items-center justify-center text-neutral-400 hover:text-[#ea580c] hover:bg-neutral-100 dark:hover:bg-white/[0.06] cursor-pointer transition-colors"
                >
                  <MoreHorizontal className="w-4 h-4" />
                </button>
                {menuOpen && (
                  <div className="absolute right-0 top-7 z-40 w-52 rounded-2xl bg-white dark:bg-[#1b1f2b] border border-neutral-200 dark:border-[#2e3342] shadow-xl py-1.5 overflow-hidden">
                    {!isMine && onToggleFollow && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onToggleFollow();
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#252a38] flex items-center gap-2.5 cursor-pointer"
                      >
                        {isFollowingAuthor ? (
                          <UserMinus className="w-4 h-4" />
                        ) : (
                          <UserPlus className="w-4 h-4" />
                        )}
                        <span className="truncate">
                          {isFollowingAuthor ? `Berhenti ikuti @${handle}` : `Ikuti @${handle}`}
                        </span>
                      </button>
                    )}
                    {!isMine && onSendDm && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onSendDm();
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#252a38] flex items-center gap-2.5 cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        <span>Kirim pesan pribadi</span>
                      </button>
                    )}
                    {canPin && onTogglePin && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onTogglePin();
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#252a38] flex items-center gap-2.5 cursor-pointer"
                      >
                        <Pin className="w-4 h-4" />
                        <span>{isPinned ? 'Lepas sematan' : 'Sematkan'}</span>
                      </button>
                    )}
                    {onCopyText && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onCopyText();
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#252a38] flex items-center gap-2.5 cursor-pointer"
                      >
                        <Copy className="w-4 h-4" />
                        <span>Salin teks</span>
                      </button>
                    )}
                    {onCopyLink && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onCopyLink();
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold text-[#131722] dark:text-[#e5e5e5] hover:bg-neutral-50 dark:hover:bg-[#252a38] flex items-center gap-2.5 cursor-pointer"
                      >
                        <Link2 className="w-4 h-4" />
                        <span>Salin tautan</span>
                      </button>
                    )}
                    {canDelete && onDelete && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!confirmDelete) {
                            setConfirmDelete(true);
                            return;
                          }
                          setMenuOpen(false);
                          setConfirmDelete(false);
                          onDelete();
                        }}
                        className="w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>{confirmDelete ? 'Ketuk lagi untuk hapus' : 'Hapus'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Replying-to subtitle */}
          {replyToSender && (
            <p className="mt-0.5 text-[12.5px] text-neutral-500 dark:text-neutral-400">
              Membalas{' '}
              <span className="text-[#ea580c] dark:text-[#fb923c] font-medium">
                @{buildSocialHandle(replyToSender)}
              </span>
            </p>
          )}

          {/* Post Text */}
          {text && (
            <p className="mt-1 text-[14.5px] leading-[1.45] text-[#131722] dark:text-[#e5e5e5] whitespace-pre-wrap break-words">
              {renderInteractiveText(text, onTagClick)}
            </p>
          )}

          {/* Live Signal Card */}
          {signalNode && (
            <div onClick={(e) => e.stopPropagation()} className="mt-2.5">
              {signalNode}
            </div>
          )}

          {/* Attached Image */}
          {imageDataUrl && (
            <img
              src={imageDataUrl}
              alt="Lampiran postingan"
              onClick={(e) => {
                e.stopPropagation();
                onImageClick?.(imageDataUrl);
              }}
              className="mt-2.5 w-full max-h-80 object-cover rounded-2xl border border-neutral-200 dark:border-[#2a2e39] cursor-pointer hover:opacity-95 transition-opacity"
            />
          )}

          {/* Embedded Quoted Post */}
          {quotedPost && (
            <div
              onClick={(e) => {
                e.stopPropagation();
                onOpenQuotedPost?.(quotedPost);
              }}
              className="mt-2.5 rounded-2xl border border-neutral-200 dark:border-[#2e3342] p-3 hover:bg-neutral-100/70 dark:hover:bg-[#1e222d] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-1.5 text-[12.5px] min-w-0">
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
                <span className="text-neutral-500 dark:text-neutral-400 shrink-0">
                  {formatXShortTime(Date.parse(quotedPost.createdAt))}
                </span>
              </div>
              {quotedPost.text && (
                <p className="mt-1 text-[13.5px] leading-relaxed text-[#131722]/90 dark:text-[#e5e5e5]/90 whitespace-pre-wrap break-words line-clamp-4">
                  {quotedPost.text}
                </p>
              )}
              <QuotedSignalMini signal={quotedPost.signal} />
              {quotedPost.imageDataUrl && (
                <img
                  src={quotedPost.imageDataUrl}
                  alt="Lampiran kutipan"
                  className="mt-2 w-full max-h-40 object-cover rounded-xl border border-neutral-200 dark:border-[#2a2e39]"
                />
              )}
            </div>
          )}

          {/* X.com 5-Icon Engagement Action Bar */}
          <div
            onClick={(e) => e.stopPropagation()}
            className="mt-2 -ml-2 flex items-center justify-between max-w-md"
          >
            {/* Reply */}
            <button
              type="button"
              onClick={onReply || onOpenThread}
              aria-label="Balas"
              className="group inline-flex items-center gap-1 h-8 px-2 rounded-full text-neutral-500 dark:text-neutral-400 hover:text-[#1d9bf0] hover:bg-[#1d9bf0]/10 cursor-pointer transition-colors"
            >
              <MessageCircle className="w-[16.5px] h-[16.5px]" />
              {replyCount > 0 && (
                <span className="text-[12px] font-mono-num">{renderCompactCount(replyCount)}</span>
              )}
            </button>

            {/* Repost / Quote Menu */}
            <div ref={repostMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setRepostMenuOpen((v) => !v)}
                aria-label="Posting ulang atau kutip"
                className={`group inline-flex items-center gap-1 h-8 px-2 rounded-full cursor-pointer transition-colors ${
                  reposted
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-neutral-500 dark:text-neutral-400 hover:text-emerald-600 hover:bg-emerald-500/10'
                }`}
              >
                <Repeat2 className="w-[17.5px] h-[17.5px]" />
                {repostsCount > 0 && (
                  <span className="text-[12px] font-mono-num">{renderCompactCount(repostsCount)}</span>
                )}
              </button>
              {repostMenuOpen && (
                <div className="absolute left-0 bottom-9 z-40 w-52 rounded-2xl bg-white dark:bg-[#1b1f2b] border border-neutral-200 dark:border-[#2e3342] shadow-xl py-1.5 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setRepostMenuOpen(false);
                      onToggleRepost?.();
                    }}
                    className={`w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold flex items-center gap-2.5 hover:bg-neutral-50 dark:hover:bg-[#252a38] cursor-pointer ${
                      reposted
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-[#131722] dark:text-[#e5e5e5]'
                    }`}
                  >
                    <Repeat2 className="w-4 h-4" />
                    <span>{reposted ? 'Batalkan posting ulang' : 'Posting ulang'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRepostMenuOpen(false);
                      onQuote?.();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-[13.5px] font-semibold text-[#131722] dark:text-[#e5e5e5] flex items-center gap-2.5 hover:bg-neutral-50 dark:hover:bg-[#252a38] cursor-pointer"
                  >
                    <Quote className="w-4 h-4" />
                    <span>Kutip</span>
                  </button>
                </div>
              )}
            </div>

            {/* Like */}
            <button
              type="button"
              onClick={onToggleLike}
              aria-label="Suka"
              className={`group inline-flex items-center gap-1 h-8 px-2 rounded-full cursor-pointer transition-all active:scale-125 ${
                liked
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-neutral-500 dark:text-neutral-400 hover:text-rose-600 hover:bg-rose-500/10'
              }`}
            >
              <Heart className={`w-[16.5px] h-[16.5px] ${liked ? 'fill-current' : ''}`} />
              {likesCount > 0 && (
                <span className="text-[12px] font-mono-num">{renderCompactCount(likesCount)}</span>
              )}
            </button>

            {/* Bookmark */}
            <button
              type="button"
              onClick={onToggleBookmark}
              aria-label="Marka"
              className={`inline-flex items-center gap-1 h-8 px-2 rounded-full cursor-pointer transition-colors ${
                bookmarked
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'text-neutral-500 dark:text-neutral-400 hover:text-[#ea580c] hover:bg-neutral-100 dark:hover:bg-white/[0.06]'
              }`}
            >
              <Bookmark className={`w-[16px] h-[16px] ${bookmarked ? 'fill-current' : ''}`} />
            </button>

            {/* Share */}
            <button
              type="button"
              onClick={onShare || onCopyLink}
              aria-label="Bagikan"
              className="inline-flex items-center h-8 px-2 rounded-full text-neutral-500 dark:text-neutral-400 hover:text-[#1d9bf0] hover:bg-[#1d9bf0]/10 cursor-pointer transition-colors"
            >
              <Share className="w-[16px] h-[16px]" />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
});

XPostCard.displayName = 'XPostCard';
