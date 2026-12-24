import React, { useEffect, useState } from 'react';
import { sanitizeClientAvatarUrl } from '../services/communityChatService';

const AVATAR_GRADIENTS = [
  'from-[#ea580c] to-[#f97316]',
  'from-[#0f766e] to-[#14b8a6]',
  'from-[#2563eb] to-[#3b82f6]',
  'from-[#7c3aed] to-[#a78bfa]',
  'from-[#be123c] to-[#f43f5e]',
  'from-[#b45309] to-[#f59e0b]',
];

function pickGradient(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_GRADIENTS[Math.abs(hash) % AVATAR_GRADIENTS.length];
}

function extractInitials(name: string): string {
  const parts = String(name || 'M')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'M';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

export type UserAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const SIZE_CLASSES: Record<UserAvatarSize, { box: string; text: string }> = {
  xs: { box: 'w-6 h-6', text: 'text-[9px]' },
  sm: { box: 'w-8 h-8', text: 'text-[10.5px]' },
  md: { box: 'w-10 h-10', text: 'text-xs' },
  lg: { box: 'w-14 h-14', text: 'text-base' },
  xl: { box: 'w-20 h-20', text: 'text-2xl' },
};

interface UserAvatarProps {
  src?: string | null;
  name: string;
  seed?: string;
  size?: UserAvatarSize;
  ring?: boolean;
  onClick?: () => void;
  title?: string;
  className?: string;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  name,
  seed,
  size = 'sm',
  ring = false,
  onClick,
  title,
  className = '',
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const safeSrc = sanitizeClientAvatarUrl(src);

  useEffect(() => {
    setImgFailed(false);
  }, [safeSrc]);

  const sz = SIZE_CLASSES[size];
  const gradient = pickGradient(seed || name || 'MasterFX');
  const initials = extractInitials(name);
  const showImage = Boolean(safeSrc && !imgFailed);

  const inner = (
    <span
      className={`${sz.box} rounded-full overflow-hidden shrink-0 inline-flex items-center justify-center select-none ${
        ring
          ? 'ring-2 ring-white dark:ring-[#131722] shadow-sm'
          : 'border border-neutral-200/80 dark:border-[#2a2e39]'
      } ${showImage ? 'bg-neutral-100 dark:bg-[#1e222d]' : `bg-gradient-to-br ${gradient} text-white`} ${className}`}
    >
      {showImage ? (
        <img
          src={safeSrc!}
          alt={name}
          loading="lazy"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover block"
        />
      ) : (
        <span className={`${sz.text} font-black tracking-tight leading-none`}>{initials}</span>
      )}
    </span>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={title || `Lihat profil ${name}`}
        aria-label={title || `Lihat profil ${name}`}
        className="shrink-0 rounded-full cursor-pointer active:scale-95 transition-transform focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c]"
      >
        {inner}
      </button>
    );
  }

  return inner;
};
