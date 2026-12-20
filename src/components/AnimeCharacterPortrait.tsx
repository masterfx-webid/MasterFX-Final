import React from 'react';
import { AiAnimeCharacter } from '../constants/aiCharacters';

export interface AnimeCharacterPortraitProps {
  character: AiAnimeCharacter;
  alt?: string;
  className?: string;
  imgClassName?: string;
  loading?: 'eager' | 'lazy';
  /** Optional overlays rendered inside the isolated character rig (eyes, blinks, lip-sync mouth) */
  children?: React.ReactNode;
}

const MASK_BASE_STYLE: React.CSSProperties = {
  WebkitMaskSize: 'contain',
  maskSize: 'contain',
  WebkitMaskRepeat: 'no-repeat',
  maskRepeat: 'no-repeat',
  WebkitMaskPosition: 'center bottom',
  maskPosition: 'center bottom',
};

/**
 * Renders crisp, tasteful regional lapel pins, cybernetic robot HUD accents,
 * and broadcast/whisper badges without ever obstructing eyes, blinks, or mouth.
 */
const CharacterThemeAccent: React.FC<{ character: AiAnimeCharacter }> = React.memo(
  ({ character }) => {
    const palette = character.palette;
    const pinStyle = palette?.pinStyle;
    if (!pinStyle || pinStyle === 'none' || character.isRobot) return null;

    const c1 = palette?.accentHex || '#ea580c';
    const c2 = palette?.secondaryHex || '#f8fafc';
    const c3 = palette?.tertiaryHex;

    // Robot / Android futuristic forehead neural arc + shoulder core emblem (eyes stay 100% clear)
    if (pinStyle === 'robot') {
      const eyeTop = Math.min(character.faceRig.leftEye.cy, character.faceRig.rightEye.cy);
      const visorTop = Math.max(4, eyeTop - 9.5);
      return (
        <>
          {/* Subtle holographic neural headband arc above eyes */}
          <svg
            aria-hidden="true"
            viewBox="0 0 100 22"
            className="absolute pointer-events-none select-none left-[31%] w-[38%]"
            style={{ top: `${visorTop}%`, height: '9%' }}
          >
            <path
              d="M 10 17 Q 50 4 90 17"
              stroke={c1}
              strokeWidth="2.2"
              strokeLinecap="round"
              fill="none"
              opacity="0.82"
            />
            <circle cx="50" cy="8.5" r="3.4" fill={c2} stroke={c1} strokeWidth="1.4" />
            <circle cx="20" cy="14" r="1.8" fill={c2} opacity="0.9" />
            <circle cx="80" cy="14" r="1.8" fill={c2} opacity="0.9" />
          </svg>
          {/* Glowing Android core pin on jacket lapel */}
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="absolute pointer-events-none select-none"
            style={{ right: '25%', bottom: '20%', width: '10%', height: '10%' }}
          >
            <polygon
              points="12,2 21,7 21,17 12,22 3,17 3,7"
              fill="#0f172a"
              fillOpacity="0.86"
              stroke={c1}
              strokeWidth="2"
            />
            <circle cx="12" cy="12" r="4.2" fill={c2} />
            <circle cx="12" cy="12" r="2" fill={c1} />
          </svg>
        </>
      );
    }

    // Space / Antariksa subtle cosmic sparkles
    if (pinStyle === 'space') {
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          className="absolute inset-0 w-full h-full pointer-events-none select-none"
        >
          <path d="M 16 26 L 18 20 L 20 26 L 26 28 L 20 30 L 18 36 L 16 30 L 10 28 Z" fill={c1} opacity="0.82" />
          <circle cx="84" cy="24" r="2.2" fill="#e0f2fe" opacity="0.9" />
          <circle cx="78" cy="36" r="1.4" fill={c1} opacity="0.8" />
          <circle cx="22" cy="48" r="1.5" fill="#bae6fd" opacity="0.75" />
          <ellipse cx="69" cy="76" rx="5.5" ry="5.5" fill="#0f172a" fillOpacity="0.75" stroke={c1} strokeWidth="1.2" />
          <ellipse cx="69" cy="76" rx="8" ry="2.2" fill="none" stroke="#bae6fd" strokeWidth="1" transform="rotate(-20 69 76)" />
        </svg>
      );
    }

    // Whisper soft dream glow dot on lapel
    if (pinStyle === 'whisper') {
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="absolute pointer-events-none select-none"
          style={{ right: '26%', bottom: '20%', width: '8.5%', height: '8.5%' }}
        >
          <circle cx="12" cy="12" r="9" fill="#1e1b4b" fillOpacity="0.75" stroke={c1} strokeWidth="1.8" />
          <path
            d="M 14.5 7.5 A 5 5 0 1 0 14.5 16.5 A 4 4 0 1 1 14.5 7.5 Z"
            fill="#f5f3ff"
          />
        </svg>
      );
    }

    // Broadcast / Comms / Stadium / Retro tiny lapel emblem
    if (pinStyle === 'comms' || pinStyle === 'stadium' || pinStyle === 'hall' || pinStyle === 'retro') {
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="absolute pointer-events-none select-none"
          style={{ right: '26%', bottom: '20%', width: '8.5%', height: '8.5%' }}
        >
          <circle cx="12" cy="12" r="9.5" fill="#18181b" fillOpacity="0.78" stroke="#f8fafc" strokeOpacity="0.65" strokeWidth="1.4" />
          <circle cx="12" cy="12" r="4.5" fill={c1} />
          {pinStyle === 'stadium' && (
            <circle cx="12" cy="12" r="7" fill="none" stroke={c1} strokeWidth="1" opacity="0.75" />
          )}
        </svg>
      );
    }

    // Regional Asia jade/gold emblem pin
    if (pinStyle === 'asia') {
      return (
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          className="absolute pointer-events-none select-none"
          style={{ right: '26%', bottom: '20%', width: '8.5%', height: '8.5%' }}
        >
          <circle cx="12" cy="12" r="9" fill={c1} stroke="#f8fafc" strokeWidth="1.8" />
          <path d="M 12 6 L 16 12 L 12 18 L 8 12 Z" fill="#fef3c7" opacity="0.92" />
        </svg>
      );
    }

    // Authentic Country Flag Lapel Pin (horizontal stripes, vertical stripes, or circle motif)
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 28 20"
        className="absolute pointer-events-none select-none drop-shadow-sm"
        style={{ right: '24%', bottom: '20%', width: '11.5%', height: '8.5%' }}
      >
        <defs>
          <clipPath id={`pin_clip_${character.id}`}>
            <rect x="1.5" y="1.5" width="25" height="17" rx="3.5" />
          </clipPath>
        </defs>
        <g clipPath={`url(#pin_clip_${character.id})`}>
          {pinStyle === 'flag_v' ? (
            c3 ? (
              <>
                <rect x="1.5" y="1.5" width="8.4" height="17" fill={c1} />
                <rect x="9.9" y="1.5" width="8.4" height="17" fill={c2} />
                <rect x="18.3" y="1.5" width="8.4" height="17" fill={c3} />
              </>
            ) : (
              <>
                <rect x="1.5" y="1.5" width="12.5" height="17" fill={c1} />
                <rect x="14" y="1.5" width="12.5" height="17" fill={c2} />
              </>
            )
          ) : pinStyle === 'flag_circle' ? (
            <>
              <rect x="1.5" y="1.5" width="25" height="17" fill={c1} />
              <circle cx="14" cy="10" r="4.8" fill={c2} />
              {c3 && <path d="M 9.2 10 A 4.8 4.8 0 0 1 18.8 10 Z" fill={c3} />}
            </>
          ) : c3 ? (
            <>
              <rect x="1.5" y="1.5" width="25" height="5.7" fill={c1} />
              <rect x="1.5" y="7.2" width="25" height="5.7" fill={c2} />
              <rect x="1.5" y="12.9" width="25" height="5.7" fill={c3} />
            </>
          ) : (
            <>
              <rect x="1.5" y="1.5" width="25" height="8.5" fill={c1} />
              <rect x="1.5" y="10" width="25" height="8.5" fill={c2} />
            </>
          )}
        </g>
        <rect
          x="1.5"
          y="1.5"
          width="25"
          height="17"
          rx="3.5"
          fill="none"
          stroke="rgba(18,17,16,0.35)"
          strokeWidth="1.4"
        />
      </svg>
    );
  }
);

CharacterThemeAccent.displayName = 'CharacterThemeAccent';

/**
 * Renders a transparent anime character portrait with optional skin-safe
 * hair & outfit mask recoloring, delicate cheek blush makeup, and authentic
 * cultural/country/robotic theme accents isolated strictly inside the silhouette.
 * Works identically on light, dark, and pure black themes with zero background box.
 */
export const AnimeCharacterPortrait: React.FC<AnimeCharacterPortraitProps> = React.memo(
  ({
    character,
    alt,
    className = 'w-full h-full',
    imgClassName = 'w-full h-full object-contain object-bottom pointer-events-none select-none',
    loading = 'eager',
    children,
  }) => {
    const palette = character.palette;
    const isRobot = Boolean(character.isRobot);
    const hasHairTint = !isRobot && Boolean(palette?.hairHex && character.hairMaskSrc);
    const hasOutfitTint = !isRobot && Boolean(palette?.outfitHex && character.outfitMaskSrc);
    const blushHex = !isRobot && character.gender === 'female' ? palette?.makeupBlushHex : undefined;
    const leftEye = character.faceRig.leftEye;
    const rightEye = character.faceRig.rightEye;

    return (
      <div
        className={`relative flex items-end justify-center pointer-events-none select-none ${className}`}
        style={{ isolation: 'isolate' }}
      >
        <img
          src={character.avatarSrc}
          alt={alt ?? `Mentor Trading MasterFX ${character.name}`}
          draggable={false}
          loading={loading}
          referrerPolicy="no-referrer"
          className={imgClassName}
          style={palette?.baseFilter ? { filter: palette.baseFilter } : undefined}
        />

        {hasHairTint && (
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none select-none"
            style={{
              ...MASK_BASE_STYLE,
              backgroundColor: palette!.hairHex,
              mixBlendMode: palette!.hairBlend || 'color',
              opacity: palette!.hairOpacity ?? 0.9,
              WebkitMaskImage: `url(${character.hairMaskSrc})`,
              maskImage: `url(${character.hairMaskSrc})`,
            }}
          />
        )}

        {hasOutfitTint && (
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none select-none"
            style={{
              ...MASK_BASE_STYLE,
              backgroundColor: palette!.outfitHex,
              mixBlendMode: palette!.outfitBlend || 'hard-light',
              opacity: palette!.outfitOpacity ?? 0.7,
              WebkitMaskImage: `url(${character.outfitMaskSrc})`,
              maskImage: `url(${character.outfitMaskSrc})`,
            }}
          />
        )}

        {/* Delicate symmetrical cheek blush makeup tint for female personas */}
        {blushHex && (
          <>
            <div
              aria-hidden="true"
              className="absolute pointer-events-none select-none rounded-full"
              style={{
                left: `${leftEye.cx - 3.6}%`,
                top: `${leftEye.cy + 3.4}%`,
                width: '6.2%',
                height: '3.2%',
                background: `radial-gradient(ellipse at center, ${blushHex} 0%, transparent 72%)`,
                opacity: 0.42,
                mixBlendMode: 'multiply',
              }}
            />
            <div
              aria-hidden="true"
              className="absolute pointer-events-none select-none rounded-full"
              style={{
                left: `${rightEye.cx - 2.6}%`,
                top: `${rightEye.cy + 3.4}%`,
                width: '6.2%',
                height: '3.2%',
                background: `radial-gradient(ellipse at center, ${blushHex} 0%, transparent 72%)`,
                opacity: 0.42,
                mixBlendMode: 'multiply',
              }}
            />
          </>
        )}

        {/* Authentic cultural lapel pin / robot cybernetic HUD / broadcast emblem */}
        <CharacterThemeAccent character={character} />

        {children}
      </div>
    );
  }
);

AnimeCharacterPortrait.displayName = 'AnimeCharacterPortrait';
