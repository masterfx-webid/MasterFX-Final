import React, { useEffect, useRef, useState } from 'react';
import {
  PROFILE_BANNER_PRESETS,
  sanitizeClientBannerUrl,
} from '../services/communityChatService';

interface ProfileBannerProps {
  bannerUrl?: string | null;
  className?: string;
  safeTopPadding?: boolean;
  children?: React.ReactNode;
}

const DEFAULT_PRESET = PROFILE_BANNER_PRESETS[0];

export const ProfileBanner: React.FC<ProfileBannerProps> = ({
  bannerUrl,
  className = '',
  safeTopPadding = false,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [imgFailed, setImgFailed] = useState(false);
  const [useContain, setUseContain] = useState(false);
  const safeBanner = sanitizeClientBannerUrl(bannerUrl);

  useEffect(() => {
    setImgFailed(false);
    setUseContain(false);
  }, [safeBanner]);

  const isPreset = Boolean(safeBanner && safeBanner.startsWith('preset:'));
  const preset = isPreset
    ? PROFILE_BANNER_PRESETS.find((p) => p.id === safeBanner) || DEFAULT_PRESET
    : DEFAULT_PRESET;
  const isImage = Boolean(safeBanner && !isPreset && !imgFailed);

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const container = containerRef.current;
    if (!img.naturalWidth || !img.naturalHeight) return;
    const natRatio = img.naturalWidth / img.naturalHeight;
    const boxRatio =
      container && container.clientWidth && container.clientHeight
        ? container.clientWidth / container.clientHeight
        : 2.0;
    // Switch to contain when cover would crop >15% of horizontal artwork (e.g. wide brand banners)
    setUseContain(natRatio > boxRatio * 1.15);
  };

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden select-none bg-neutral-200/70 dark:bg-[#1a1e29] ${className}`}
      style={!isImage ? { background: preset.background } : undefined}
    >
      {isImage ? (
        <>
          {useContain ? (
            <>
              <img
                src={safeBanner!}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-80 block"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-white/15 dark:bg-black/25"
              />
              <img
                src={safeBanner!}
                alt="Background profil"
                loading="lazy"
                referrerPolicy="no-referrer"
                onLoad={handleImageLoad}
                onError={() => setImgFailed(true)}
                className={`relative z-[1] w-full h-full object-contain object-center block ${
                  safeTopPadding ? 'pt-14 pb-2 px-3' : 'p-2'
                }`}
              />
            </>
          ) : (
            <img
              src={safeBanner!}
              alt="Background profil"
              loading="lazy"
              referrerPolicy="no-referrer"
              onLoad={handleImageLoad}
              onError={() => setImgFailed(true)}
              className="absolute inset-0 w-full h-full object-cover object-center block"
            />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-[2] bg-gradient-to-b from-black/15 via-transparent to-black/20"
          />
        </>
      ) : preset.overlay ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={
            preset.id === 'preset:carbon-grid'
              ? { backgroundImage: preset.overlay, backgroundSize: '24px 24px' }
              : { background: preset.overlay }
          }
        />
      ) : null}

      {children}
    </div>
  );
};
