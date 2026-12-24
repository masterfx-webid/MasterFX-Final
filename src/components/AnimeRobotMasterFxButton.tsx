import React, { useEffect, useRef, useState } from 'react';
import { robotVoiceService } from '../services/robotVoiceService';

export interface AnimeRobotMasterFxButtonProps {
  active: boolean;
  isVpsActive?: boolean;
  needsConnect?: boolean;
  onClick: () => void;
  ariaLabel: string;
  id?: string;
}

/**
 * Interactive cel-shaded Anime Humanoid Robot character wearing a MasterFX uniform.
 * Features natural spontaneous blinking eyes, real-time audio-synced moving mouth,
 * crisp MFX chest emblem, and zero heavy image/WebGL overhead.
 */
export const AnimeRobotMasterFxButton: React.FC<AnimeRobotMasterFxButtonProps> = React.memo(
  ({ active, isVpsActive = false, needsConnect = false, onClick, ariaLabel, id }) => {
    const [isBlinking, setIsBlinking] = useState(false);
    const [isSpeaking, setIsSpeaking] = useState(() => robotVoiceService.isSpeaking());
    // Mouth viseme: 0 = closed smile, 1 = parted, 2 = open, 3 = wide
    const [viseme, setViseme] = useState<0 | 1 | 2 | 3>(0);

    const blinkTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const openTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const rafRef = useRef<number>(0);

    // Subscribe to robotVoiceService speaking status
    useEffect(() => {
      return robotVoiceService.subscribe((next) => {
        setIsSpeaking(next);
        if (!next) setViseme(0);
      });
    }, []);

    // Natural spontaneous eye blinking (every 2.8s - 5.2s)
    useEffect(() => {
      let alive = true;
      const scheduleBlink = () => {
        const delay = 2800 + Math.random() * 2400;
        blinkTimeoutRef.current = setTimeout(() => {
          if (!alive) return;
          setIsBlinking(true);
          openTimeoutRef.current = setTimeout(() => {
            if (!alive) return;
            setIsBlinking(false);
            scheduleBlink();
          }, 125);
        }, delay);
      };
      scheduleBlink();
      return () => {
        alive = false;
        if (blinkTimeoutRef.current) clearTimeout(blinkTimeoutRef.current);
        if (openTimeoutRef.current) clearTimeout(openTimeoutRef.current);
      };
    }, []);

    // Ultra-lightweight lip-sync loop — ONLY runs while audio is actively speaking (0% idle CPU!)
    useEffect(() => {
      if (!isSpeaking) {
        setViseme(0);
        return;
      }

      let alive = true;
      const start = performance.now();

      const tick = (now: number) => {
        if (!alive) return;
        const playingNow = robotVoiceService.isAudioPlayingNow();
        if (playingNow) {
          const level = robotVoiceService.getAudioLevel();
          const t = (now - start) / 1000;
          const cadence = (Math.sin(t * 24) * 0.5 + 0.5) * 0.6 + (Math.cos(t * 14) * 0.5 + 0.5) * 0.4;
          const energy = level > 0.03 ? level * (0.68 + cadence * 0.55) : cadence * 0.72;

          if (energy < 0.16) setViseme(0);
          else if (energy < 0.42) setViseme(1);
          else if (energy < 0.7) setViseme(2);
          else setViseme(3);
        } else {
          // Subtle waiting lip cadence during quick TTS fetch handshake
          setViseme(0);
        }
        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
      return () => {
        alive = false;
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
      };
    }, [isSpeaking]);

    const accentColor = active
      ? '#10b981'
      : needsConnect
        ? '#f97316'
        : '#64748b';
    const accentGlow = active
      ? '#34d399'
      : needsConnect
        ? '#fb923c'
        : '#94a3b8';
    const coreStroke = active ? '#059669' : needsConnect ? '#ea580c' : '#475569';

    return (
      <button
        type="button"
        role="switch"
        id={id}
        aria-checked={active}
        aria-label={ariaLabel}
        onClick={onClick}
        className="group relative w-[144px] h-[156px] sm:w-[156px] sm:h-[168px] flex items-center justify-center bg-transparent border-0 p-0 cursor-pointer outline-none select-none active:scale-95 transition-transform duration-150"
      >
        {/* Subtle circular aura ring behind torso (pure CSS, zero blur filter) */}
        <span
          aria-hidden="true"
          className={`absolute top-[13px] sm:top-[12px] left-1/2 -translate-x-1/2 w-[112px] h-[112px] sm:w-[120px] sm:h-[120px] rounded-full border-2 transition-colors duration-300 ${
            active
              ? 'border-[#10b981]/50 bg-[#10b981]/8'
              : needsConnect
                ? 'border-[#ea580c]/40 bg-[#ea580c]/8'
                : 'border-[#cbd5e1]/60 dark:border-[#334155]/80 bg-[#f8fafc]/80 dark:bg-[#1e293b]/50'
          }`}
        />

        {/* Subtle spinning orbital indicator ring when bot/VPS is active */}
        {(active || isVpsActive) && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-[6px] sm:top-[5px] left-1/2 -translate-x-1/2 w-[126px] h-[126px] sm:w-[134px] sm:h-[134px]"
          >
            <span
              className="mfx-orbital-ring-spinner"
              style={{
                animationDuration: isSpeaking ? '1.35s' : '2.6s',
              }}
            >
              <span
                className="mfx-orbital-ring-arc"
                style={{
                  background:
                    'conic-gradient(from 0deg, transparent 0deg, rgba(16,185,129,0.18) 120deg, rgba(16,185,129,0.72) 225deg, #34d399 245deg, transparent 250deg)',
                }}
              />
            </span>
          </span>
        )}

        {/* Cel-Shaded Anime Humanoid Robot Character in MasterFX Uniform */}
        <svg
          viewBox="0 0 180 198"
          className={`relative z-10 w-full h-full overflow-visible transition-transform duration-200 ${
            isSpeaking ? 'scale-[1.03]' : 'group-hover:scale-[1.02]'
          }`}
          role="img"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="mfxArmorWhite" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="68%" stopColor="#f1f5f9" />
              <stop offset="100%" stopColor="#dbe4f0" />
            </linearGradient>
            <linearGradient id="mfxJacketBody" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="100%" stopColor="#e2e8f0" />
            </linearGradient>
            <linearGradient id="mfxVisorBg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0f172a" />
              <stop offset="100%" stopColor="#1e293b" />
            </linearGradient>
          </defs>

          {/* Speaking Sound Waves next to headphones (strictly while talking) */}
          {isSpeaking && (
            <g stroke={accentGlow} strokeWidth="3.2" strokeLinecap="round" fill="none">
              <path d="M 28 74 Q 21 84 28 94" opacity="0.9" />
              <path d="M 20 67 Q 10 84 20 101" opacity="0.55" />
              <path d="M 152 74 Q 159 84 152 94" opacity="0.9" />
              <path d="M 160 67 Q 170 84 160 101" opacity="0.55" />
            </g>
          )}

          {/* Subtle Shoulder Arms + MasterFX Jacket Sleeves */}
          <g stroke="#1e293b" strokeWidth="3.2" strokeLinejoin="round">
            {/* Left sleeve */}
            <path
              d="M 46 135 C 32 140 24 158 22 184 L 48 186 L 52 152 Z"
              fill="url(#mfxJacketBody)"
            />
            <path d="M 38 140 C 31 151 28 164 27 183" stroke="#ea580c" strokeWidth="4.2" fill="none" strokeLinecap="round" />

            {/* Right sleeve */}
            <path
              d="M 134 135 C 148 140 156 158 158 184 L 132 186 L 128 152 Z"
              fill="url(#mfxJacketBody)"
            />
            <path d="M 142 140 C 149 151 152 164 153 183" stroke="#ea580c" strokeWidth="4.2" fill="none" strokeLinecap="round" />

            {/* Mechanical Shoulder Joints */}
            <circle cx="48" cy="140" r="8" fill="#334155" />
            <circle cx="132" cy="140" r="8" fill="#334155" />

            {/* Main Torso — MasterFX High-Collar Tech Jacket */}
            <path
              d="M 52 132 L 128 132 L 134 188 Q 90 194 46 188 Z"
              fill="url(#mfxJacketBody)"
            />

            {/* Jacket Orange Vertical Trim Stripes */}
            <path d="M 57 134 L 53 188" stroke="#ea580c" strokeWidth="3.6" strokeLinecap="round" />
            <path d="M 123 134 L 127 188" stroke="#ea580c" strokeWidth="3.6" strokeLinecap="round" />

            {/* Center Dark Armored Zipper Panel */}
            <path d="M 79 133 L 101 133 L 103 189 L 77 189 Z" fill="#1e293b" stroke="none" />
            <line x1="90" y1="133" x2="90" y2="189" stroke="#ea580c" strokeWidth="2.4" />

            {/* High Anime Orange Tech Collar */}
            <path
              d="M 64 123 L 116 123 L 122 142 Q 90 148 58 142 Z"
              fill="#ea580c"
            />
            <path d="M 72 124 L 108 124 L 104 140 Q 90 143 76 140 Z" fill="#1e293b" stroke="none" />

            {/* Glowing Mini Core Crystal on Collar */}
            <polygon
              points="90,130 96,136 90,142 84,136"
              fill={accentGlow}
              stroke={coreStroke}
              strokeWidth="1.8"
            />
          </g>

          {/* Crisp MASTERFX "MFX" Emblem on Chest Jacket */}
          <g transform="translate(90, 166)" textAnchor="middle">
            <rect
              x="-29"
              y="-12"
              width="58"
              height="24"
              rx="6"
              fill="#ffffff"
              stroke="#1e293b"
              strokeWidth="2.2"
            />
            <text
              x="-7"
              y="5.5"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontWeight="900"
              fontSize="16"
              fill="#0f172a"
              letterSpacing="-0.5"
            >
              M
            </text>
            <text
              x="12"
              y="5.5"
              fontFamily="system-ui, -apple-system, sans-serif"
              fontWeight="900"
              fontSize="16"
              fill="#ea580c"
              letterSpacing="-0.5"
            >
              FX
            </text>
          </g>

          {/* Cyber Neck */}
          <g stroke="#1e293b" strokeWidth="3">
            <rect x="77" y="109" width="26" height="19" rx="5" fill="#334155" />
            <line x1="79" y1="117" x2="101" y2="117" stroke={accentColor} strokeWidth="2.5" />
          </g>

          {/* Top Antenna Crest (cute anime mecha silhouette!) */}
          <g stroke="#1e293b" strokeWidth="2.8" strokeLinejoin="round">
            <path d="M 90 28 L 90 16" strokeWidth="3.5" strokeLinecap="round" />
            <circle cx="90" cy="12" r="6" fill={accentGlow} />
            <circle cx="88" cy="10" r="1.8" fill="#ffffff" stroke="none" />
          </g>

          {/* Side Cyber Earphones / Audio Pods */}
          <g stroke="#1e293b" strokeWidth="3.2" strokeLinejoin="round">
            {/* Left pod */}
            <rect x="33" y="65" width="16" height="36" rx="8" fill="url(#mfxArmorWhite)" />
            <rect x="36" y="72" width="5" height="22" rx="2.5" fill={accentColor} stroke="none" />
            {/* Right pod */}
            <rect x="131" y="65" width="16" height="36" rx="8" fill="url(#mfxArmorWhite)" />
            <rect x="139" y="72" width="5" height="22" rx="2.5" fill={accentColor} stroke="none" />
          </g>

          {/* Anime Humanoid Robot Helmet / Head */}
          <g stroke="#1e293b" strokeWidth="3.4" strokeLinejoin="round">
            <path
              d="M 46 66 C 46 39 64 26 90 26 C 116 26 134 39 134 66 L 134 86 C 134 106 116 118 90 118 C 64 118 46 106 46 86 Z"
              fill="url(#mfxArmorWhite)"
            />
            {/* Sleek Helmet Forehead Orange Chevron */}
            <path
              d="M 74 36 L 90 44 L 106 36 L 102 31 L 90 37 L 78 31 Z"
              fill="#ea580c"
              strokeWidth="2"
            />
            {/* Glossy Anime Helmet Specular Highlight */}
            <path
              d="M 59 49 C 65 39 76 34 84 33"
              stroke="#ffffff"
              strokeWidth="4.2"
              strokeLinecap="round"
              fill="none"
              opacity="0.92"
            />
            {/* Dark Curved Anime Face Visor Screen */}
            <rect
              x="54"
              y="52"
              width="72"
              height="55"
              rx="22"
              fill="url(#mfxVisorBg)"
              stroke="#1e293b"
              strokeWidth="3"
            />
            {/* Visor subtle top glass glint */}
            <path
              d="M 67 60 Q 90 54 113 60"
              stroke="#94a3b8"
              strokeWidth="2"
              strokeLinecap="round"
              fill="none"
              opacity="0.35"
            />
          </g>

          {/* Expressive Anime Robot Eyes (BLINKING!) */}
          <g>
            {isBlinking ? (
              <g stroke={accentGlow} strokeWidth="4" strokeLinecap="round" fill="none">
                {/* Cute Happy Blinking Eyelid Arcs */}
                <path d="M 65 76 Q 74 82 83 76" />
                <path d="M 97 76 Q 106 82 115 76" />
              </g>
            ) : (
              <>
                {/* Left Anime Robot Eye */}
                <g transform="translate(74, 75)">
                  <path d="M -9 -11 Q 0 -15 9 -11" stroke={accentGlow} strokeWidth="2.4" strokeLinecap="round" fill="none" opacity="0.85" />
                  <ellipse cx="0" cy="0" rx="8.5" ry="10.2" fill={accentColor} />
                  <ellipse cx="0" cy="2" rx="6.2" ry="7.4" fill={accentGlow} />
                  <circle cx="-2.8" cy="-3.6" r="2.9" fill="#ffffff" />
                  <circle cx="3.2" cy="3.8" r="1.4" fill="#ffffff" opacity="0.85" />
                </g>

                {/* Right Anime Robot Eye */}
                <g transform="translate(106, 75)">
                  <path d="M -9 -11 Q 0 -15 9 -11" stroke={accentGlow} strokeWidth="2.4" strokeLinecap="round" fill="none" opacity="0.85" />
                  <ellipse cx="0" cy="0" rx="8.5" ry="10.2" fill={accentColor} />
                  <ellipse cx="0" cy="2" rx="6.2" ry="7.4" fill={accentGlow} />
                  <circle cx="-2.8" cy="-3.6" r="2.9" fill="#ffffff" />
                  <circle cx="3.2" cy="3.8" r="1.4" fill="#ffffff" opacity="0.85" />
                </g>
              </>
            )}

            {/* Cute Anime Cheek Glow */}
            <ellipse cx="64" cy="88" rx="4.2" ry="2.2" fill="#fb923c" opacity="0.45" />
            <ellipse cx="116" cy="88" rx="4.2" ry="2.2" fill="#fb923c" opacity="0.45" />
          </g>

          {/* Real-Time Lip-Sync Animated Mouth (Strictly synced to TTS audio!) */}
          <g transform="translate(90, 94)">
            {viseme === 0 && (
              <path
                d="M -9 -1 Q 0 5.5 9 -1"
                stroke={accentGlow}
                strokeWidth="3.2"
                strokeLinecap="round"
                fill="none"
              />
            )}
            {viseme === 1 && (
              <rect
                x="-8.5"
                y="-2.8"
                width="17"
                height="5.6"
                rx="2.8"
                fill={accentGlow}
              />
            )}
            {viseme === 2 && (
              <g>
                <rect x="-10" y="-4.5" width="20" height="9.2" rx="4.6" fill="#064e3b" stroke={accentGlow} strokeWidth="2.2" />
                <rect x="-5.5" y="-1.8" width="2.6" height="3.6" rx="1.3" fill={accentGlow} />
                <rect x="-1.3" y="-2.5" width="2.6" height="5" rx="1.3" fill="#ffffff" />
                <rect x="2.9" y="-1.8" width="2.6" height="3.6" rx="1.3" fill={accentGlow} />
              </g>
            )}
            {viseme === 3 && (
              <g>
                <rect x="-12" y="-5.5" width="24" height="11.5" rx="5.5" fill="#064e3b" stroke={accentGlow} strokeWidth="2.2" />
                <rect x="-7.5" y="-2.6" width="2.8" height="5.2" rx="1.4" fill={accentGlow} />
                <rect x="-3" y="-3.6" width="2.8" height="7.2" rx="1.4" fill="#ffffff" />
                <rect x="1.5" y="-3" width="2.8" height="6" rx="1.4" fill="#ffffff" />
                <rect x="6" y="-2.2" width="2.8" height="4.4" rx="1.4" fill={accentGlow} />
              </g>
            )}
          </g>
        </svg>
      </button>
    );
  }
);

AnimeRobotMasterFxButton.displayName = 'AnimeRobotMasterFxButton';
