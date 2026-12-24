import React, { useEffect, useState } from 'react';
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
  children,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const safeBanner = sanitizeClientBannerUrl(bannerUrl);

  useEffect(() => {
    setImgFailed(false);
  }, [safeBanner]);

  const isPreset = Boolean(safeBanner && safeBanner.startsWith('preset:'));
  const preset = isPreset
    ? PROFILE_BANNER_PRESETS.find((p) => p.id === safeBanner) || DEFAULT_PRESET
    : DEFAULT_PRESET;
  const isImage = Boolean(safeBanner && !isPreset && !imgFailed);

  return (
    <div
      className={`relative w-full overflow-hidden select-none bg-[#cfd9de] dark:bg-[#1a1e29] ${className}`}
      style={!isImage ? { background: preset.background } : undefined}
    >
      {isImage ? (
        <>
          <img
            src={safeBanner!}
            alt="Background profil"
            loading="eager"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-center block"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/15"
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
