import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ImagePlus,
  Loader2,
  MessageCircle,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { UserAvatar } from './UserAvatar';
import type { TraderDossierTarget } from './TraderDossierSheet';
import {
  buildDmRoomId,
  fetchCommunityRoomState,
  fetchDmThreads,
  persistCommunityDelete,
  persistCommunityMessage,
  type ChatMessageItem,
} from '../services/communityChatService';
import type { DmThreadSummary, PublicUserProfile } from '../types/auth';

interface DirectMessagePanelProps {
  currentUserId: string;
  currentUserName: string;
  currentUserAvatar?: string | null;
  currentUserIsAdmin?: boolean;
  isAuthenticated: boolean;
  activePeer: PublicUserProfile | null;
  onSelectPeer: (peer: PublicUserProfile | null) => void;
  onViewProfile: (target: TraderDossierTarget) => void;
  onLightboxImage: (src: string) => void;
  refreshSignal?: number;
  hideHeader?: boolean;
}

function formatDmTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    const now = new Date();
    const sameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (sameDay) {
      return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  } catch {
    return '';
  }
}

async function compressChatImageFile(file: File): Promise<string> {
  const allowed = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
  if (!allowed.includes((file.type || '').toLowerCase())) {
    throw new Error('Format gambar harus PNG, JPG, atau WebP.');
  }
  if (file.size > 6 * 1024 * 1024) {
    throw new Error('Ukuran gambar terlalu besar (maks. 6 MB).');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Gagal membaca gambar.'));
    reader.onerror = () => reject(new Error('Gagal membaca gambar.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('File gambar tidak valid.'));
    el.src = dataUrl;
  });

  const maxSide = 760;
  const scale = Math.min(1, maxSide / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
  const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
  const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Browser tidak mendukung kompresi gambar.');
  ctx.drawImage(img, 0, 0, w, h);

  let out = canvas.toDataURL('image/webp', 0.78);
  if (!out.startsWith('data:image/webp;base64,')) {
    out = canvas.toDataURL('image/jpeg', 0.78);
  }
  if (out.length > 175_000) {
    out = canvas.toDataURL('image/jpeg', 0.6);
  }
  if (out.length > 175_000) {
    throw new Error('Gambar masih terlalu besar setelah kompresi.');
  }
  return out;
}



export const DirectMessagePanel: React.FC<DirectMessagePanelProps> = ({
  currentUserId,
  currentUserName,
  currentUserAvatar,
  currentUserIsAdmin,
  isAuthenticated,
  activePeer,
  onSelectPeer,
  onViewProfile,
  onLightboxImage,
  refreshSignal = 0,
  hideHeader = false,
}) => {
  const [threads, setThreads] = useState<DmThreadSummary[]>([]);
  const [threadsLoading, setThreadsLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [msgsLoading, setMsgsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [pendingImage, setPendingImage] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const roomId =
    activePeer && currentUserId ? buildDmRoomId(currentUserId, activePeer.id) : null;

  const loadThreads = useCallback(async () => {
    if (!isAuthenticated) {
      setThreads([]);
      return;
    }
    setThreadsLoading(true);
    setError(null);
    const res = await fetchDmThreads();
    if (res.error) setError(res.error);
    setThreads(res.threads);
    setThreadsLoading(false);
  }, [isAuthenticated]);

  const loadRoomMessages = useCallback(
    async (silent = false) => {
      if (!roomId || !isAuthenticated) {
        setMessages([]);
        return;
      }
      if (!silent) setMsgsLoading(true);
      if (!silent) setError(null);
      const res = await fetchCommunityRoomState(roomId);
      if (res) {
        setMessages(res.messages);
      } else if (!silent) {
        setError('Gagal memuat percakapan pribadi.');
      }
      if (!silent) setMsgsLoading(false);
    },
    [roomId, isAuthenticated]
  );

  useEffect(() => {
    if (!activePeer) {
      void loadThreads();
    }
  }, [activePeer, loadThreads, refreshSignal]);

  useEffect(() => {
    if (!activePeer || !roomId) return;
    void loadRoomMessages(false);
    const timer = window.setInterval(() => {
      void loadRoomMessages(true);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [activePeer, roomId, loadRoomMessages, refreshSignal]);

  useEffect(() => {
    if (activePeer && messages.length > 0) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [activePeer, messages.length]);

  const handlePickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const compressed = await compressChatImageFile(file);
      setPendingImage(compressed);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Gagal memproses gambar.');
    }
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!roomId || !activePeer || !isAuthenticated || sending) return;
    const text = draft.trim();
    if (!text && !pendingImage) return;

    const clientMsgId = `dm_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const nowIso = new Date().toISOString();
    const optimistic: ChatMessageItem = {
      id: clientMsgId,
      room: roomId,
      createdAt: nowIso,
      sender: currentUserName,
      senderId: currentUserId,
      avatarUrl: currentUserAvatar || undefined,
      isAdmin: currentUserIsAdmin || undefined,
      text,
      imageDataUrl: pendingImage || undefined,
      clientMsgId,
      pending: true,
    };

    setMessages((prev) => [...prev, optimistic]);
    setDraft('');
    const sentImage = pendingImage;
    setPendingImage(null);
    setSending(true);
    setError(null);

    const res = await persistCommunityMessage(roomId, {
      id: clientMsgId,
      clientMsgId,
      text,
      ...(sentImage ? { imageDataUrl: sentImage } : {}),
      createdAt: nowIso,
    });

    setSending(false);

    if (res?.message) {
      setMessages((prev) =>
        prev.map((m) => (m.clientMsgId === clientMsgId ? res.message! : m))
      );
    } else {
      setError(res?.error || 'Pesan pribadi gagal terkirim.');
      setMessages((prev) =>
        prev.map((m) =>
          m.clientMsgId === clientMsgId ? { ...m, pending: false, sendFailed: true } : m
        )
      );
    }
  };

  const handleDeleteMsg = async (msg: ChatMessageItem) => {
    if (!roomId) return;
    const keys: string[] = [];
    if (msg.clientMsgId) keys.push(`cid:${msg.clientMsgId}`);
    if (msg.id) keys.push(`id:${String(msg.id)}`);
    setConfirmDeleteKey(null);
    setMessages((prev) => prev.filter((m) => m.id !== msg.id && m.clientMsgId !== msg.clientMsgId));
    if (msg.sendFailed) return;
    const res = await persistCommunityDelete(roomId, keys);
    if (!res.ok) {
      void loadRoomMessages(true);
    }
  };

  if (!isAuthenticated) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
        <div className="w-12 h-12 rounded-2xl bg-[#ea580c]/10 text-[#ea580c] dark:text-[#fb923c] flex items-center justify-center mb-3">
          <MessageCircle className="w-6 h-6" />
        </div>
        <h3 className="text-sm font-black text-[#131722] dark:text-[#e5e5e5] mb-1">
          Masuk untuk Pesan Pribadi
        </h3>
        <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-xs leading-relaxed">
          Pesan pribadi bersifat tertutup hanya untuk Anda dan trader tujuan. Silakan masuk terlebih dahulu.
        </p>
      </div>
    );
  }

  // Inbox view (thread list)
  if (!activePeer) {
    return (
      <div className="flex-1 min-h-0 flex flex-col max-w-2xl w-full mx-auto px-3 sm:px-4 pt-3 pb-28 overflow-y-auto">
        {error && (
          <div className="mb-3 px-3.5 py-2 rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {threadsLoading && threads.length === 0 ? (
          <div className="flex-1 flex items-center justify-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 py-16">
            <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
            <span>Memuat percakapan pribadi...</span>
          </div>
        ) : threads.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-16 px-4">
            <div className="w-12 h-12 rounded-2xl bg-[#ea580c]/10 text-[#ea580c] dark:text-[#fb923c] flex items-center justify-center mb-3">
              <MessageCircle className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-black text-[#131722] dark:text-[#e5e5e5] mb-1">
              Belum Ada Pesan Pribadi
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 max-w-xs leading-relaxed">
              Ketuk nama atau avatar trader di ruang Floor untuk melihat kartu trader dan memulai pesan pribadi.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {threads.map((thread) => (
              <button
                key={thread.roomId}
                type="button"
                onClick={() => onSelectPeer(thread.peer)}
                className="w-full fintech-card rounded-2xl p-3 sm:p-3.5 flex items-center gap-3 text-left cursor-pointer hover:border-[#ea580c]/40 active:scale-[0.99] transition-all"
              >
                <UserAvatar
                  src={thread.peer.avatarUrl}
                  name={thread.peer.fullName}
                  seed={thread.peer.id}
                  size="md"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 min-w-0">
                      <span className="text-[13px] font-black text-[#131722] dark:text-[#e5e5e5] truncate">
                        {thread.peer.fullName}
                      </span>
                      {thread.peer.isVerified && (
                        <ShieldCheck className="w-3.5 h-3.5 text-[#ea580c] shrink-0" aria-label="Admin Desk" />
                      )}
                    </span>
                    <span className="text-[10px] font-mono-num text-neutral-400 dark:text-neutral-500 shrink-0">
                      {formatDmTime(thread.lastMessageAt)}
                    </span>
                  </div>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate mt-0.5">
                    {thread.lastMessageSenderId === currentUserId ? 'Anda: ' : ''}
                    {thread.lastMessageText || 'Pesan baru'}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Active 1-on-1 DM Conversation View
  return (
    <div className="flex-1 min-h-0 flex flex-col max-w-2xl w-full mx-auto pt-1">
      {/* Peer Sub-Header Bar (hidden when parent renders floating header) */}
      {!hideHeader && (
        <div className="px-3 sm:px-6 pb-2 shrink-0">
          <div className="fintech-card rounded-2xl px-3 py-2 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => onSelectPeer(null)}
                aria-label="Kembali ke daftar pesan"
                className="w-8 h-8 rounded-full fintech-pill-inactive flex items-center justify-center shrink-0 cursor-pointer active:scale-95"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <UserAvatar
                src={activePeer.avatarUrl}
                name={activePeer.fullName}
                seed={activePeer.id}
                size="sm"
                onClick={() =>
                  onViewProfile({
                    userId: activePeer.id,
                    displayName: activePeer.fullName,
                    avatarUrl: activePeer.avatarUrl,
                    isAdmin: activePeer.isVerified,
                  })
                }
              />
              <button
                type="button"
                onClick={() =>
                  onViewProfile({
                    userId: activePeer.id,
                    displayName: activePeer.fullName,
                    avatarUrl: activePeer.avatarUrl,
                    isAdmin: activePeer.isVerified,
                  })
                }
                className="min-w-0 text-left cursor-pointer hover:opacity-80"
              >
                <div className="inline-flex items-center gap-1 max-w-full">
                  <span className="text-[13px] font-black text-[#131722] dark:text-[#e5e5e5] truncate">
                    {activePeer.fullName}
                  </span>
                  {activePeer.isVerified && (
                    <ShieldCheck className="w-3.5 h-3.5 text-[#ea580c] shrink-0" aria-label="Admin Desk" />
                  )}
                </div>
                <span className="block text-[11px] text-neutral-500 dark:text-neutral-400 truncate leading-tight">
                  {activePeer.isVerified ? 'Admin Desk' : 'Trader Member'} · Pesan Pribadi
                </span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => void loadRoomMessages(false)}
              aria-label="Segarkan percakapan"
              className="w-8 h-8 rounded-full fintech-pill-inactive flex items-center justify-center shrink-0 cursor-pointer active:scale-95"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${msgsLoading ? 'animate-spin text-[#ea580c]' : ''}`} />
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="px-3 sm:px-6 pb-2 shrink-0">
          <div className="px-3.5 py-2 rounded-2xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Messages Feed */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-4 py-2.5 space-y-2.5">
        {msgsLoading && messages.length === 0 ? (
          <div className="flex items-center justify-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 py-14">
            <Loader2 className="w-4 h-4 animate-spin text-[#ea580c]" />
            <span>Memuat pesan...</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="text-center py-14 px-4">
            <p className="text-xs font-semibold text-neutral-500 dark:text-neutral-400">
              Mulai percakapan pribadi dengan <span className="font-black text-[#131722] dark:text-[#e5e5e5]">{activePeer.fullName}</span>.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.senderId === currentUserId;
            const msgKey = msg.clientMsgId || String(msg.id);
            const avatarSrc = isMine ? currentUserAvatar || msg.avatarUrl : activePeer.avatarUrl || msg.avatarUrl;
            const senderDisplay = isMine ? currentUserName : activePeer.fullName;

            return (
              <div
                key={msgKey}
                className={`flex items-end gap-2 ${isMine ? 'justify-end' : 'justify-start'}`}
              >
                {!isMine && (
                  <UserAvatar
                    src={avatarSrc}
                    name={senderDisplay}
                    seed={msg.senderId}
                    size="sm"
                    onClick={() =>
                      onViewProfile({
                        userId: activePeer.id,
                        displayName: activePeer.fullName,
                        avatarUrl: avatarSrc,
                        isAdmin: activePeer.isVerified,
                      })
                    }
                  />
                )}
                <div
                  className={`min-w-[100px] max-w-[82%] sm:max-w-[70%] px-3.5 py-2.5 transition-colors ${
                    isMine
                      ? 'bg-neutral-400/20 dark:bg-white/[0.11] backdrop-blur-md border border-neutral-400/30 dark:border-white/[0.16] text-[#131722] dark:text-[#f1f3f5] rounded-2xl rounded-tr-[5px] shadow-[0_1px_2px_rgba(0,0,0,0.04)]'
                      : 'bg-white dark:bg-[#1c212e] border border-neutral-200/80 dark:border-[#2a3142] text-[#131722] dark:text-[#eceef2] rounded-2xl rounded-tl-[5px] shadow-[0_1px_3px_rgba(15,23,42,0.06)]'
                  } ${msg.pending ? 'opacity-70' : ''}`}
                >
                  {msg.imageDataUrl && (
                    <button
                      type="button"
                      onClick={() => onLightboxImage(msg.imageDataUrl!)}
                      className="block w-full mb-1.5 rounded-xl overflow-hidden border border-black/10 dark:border-white/10 cursor-zoom-in"
                    >
                      <img
                        src={msg.imageDataUrl}
                        alt="Lampiran pesan pribadi"
                        loading="lazy"
                        className="max-h-56 w-full object-contain bg-black/5 dark:bg-black/25 block"
                      />
                    </button>
                  )}
                  {msg.text && (
                    <p className="text-[13.5px] leading-relaxed whitespace-pre-wrap break-words select-text">
                      {msg.text}
                    </p>
                  )}
                  <div className="mt-1 flex items-center justify-end gap-2.5 text-[10.5px] font-mono-num text-neutral-500 dark:text-neutral-400">
                    {isMine &&
                      !msg.pending &&
                      (confirmDeleteKey === msgKey ? (
                        <span className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void handleDeleteMsg(msg)}
                            className="px-1.5 py-0.5 rounded bg-[#f23645] text-white text-[9.5px] font-bold uppercase cursor-pointer"
                          >
                            Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(null)}
                            className="text-[9.5px] font-bold uppercase cursor-pointer"
                          >
                            Batal
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteKey(msgKey)}
                          aria-label="Hapus pesan"
                          className="opacity-70 hover:opacity-100 hover:text-[#f23645] cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      ))}
                    <span>
                      {msg.pending
                        ? 'Mengirim...'
                        : msg.sendFailed
                          ? 'Gagal'
                          : formatDmTime(msg.createdAt)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={scrollEndRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSend}
        className="shrink-0 px-3 sm:px-6 pt-2 pb-[calc(84px+env(safe-area-inset-bottom,0px))]"
      >
        {pendingImage && (
          <div className="mb-2 inline-flex items-center gap-2 p-1.5 rounded-2xl fintech-card">
            <img
              src={pendingImage}
              alt="Pratinjau lampiran"
              className="w-12 h-12 rounded-xl object-cover"
            />
            <button
              type="button"
              onClick={() => setPendingImage(null)}
              aria-label="Hapus lampiran"
              className="w-7 h-7 rounded-full fintech-pill-inactive flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => void handlePickImage(e)}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Lampirkan gambar"
            className="w-[46px] h-[46px] rounded-full fintech-capsule flex items-center justify-center text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] shrink-0 cursor-pointer active:scale-95"
          >
            <ImagePlus className="w-[18px] h-[18px]" />
          </button>
          <div className="flex-1 h-[46px] rounded-full fintech-capsule px-2 pl-4 flex items-center gap-2 min-w-0">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Tulis pesan untuk ${activePeer.fullName}...`}
              maxLength={2000}
              className="flex-1 min-w-0 bg-transparent text-sm text-[#131722] dark:text-[#e5e5e5] placeholder:text-neutral-400 dark:placeholder:text-neutral-500 outline-none"
            />
            <button
              type="submit"
              disabled={sending || (!draft.trim() && !pendingImage)}
              aria-label="Kirim pesan pribadi"
              className="w-[34px] h-[34px] rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 active:scale-95 transition-colors"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
