import React, { useEffect, useRef, useState } from 'react';
import femaleRobotImg from '../assets/images/mfx_female_robot_transparent.webp';
import mfxLogoWhiteImg from '../assets/images/mfx_logo_white.webp';
import { robotVoiceService } from '../services/robotVoiceService';

export interface FemaleRobotButtonProps {
  active: boolean;
  isVpsActive?: boolean;
  needsConnect?: boolean;
  onClick: () => void;
  ariaLabel: string;
  id?: string;
}

/**
 * Interactive MasterFX Female Robot (Gynoid) control button.
 * Uses a lightweight transparent WebP portrait (~24 KB) with pixel-aligned
 * natural blinking eyelids, real-time audio-synced speaking mouth, and
 * glowing circular chest core (green when ON, red when OFF) matching live
 * auto-trade / VPS state.
 */
export const FemaleRobotButton: React.FC<FemaleRobotButtonProps> = React.memo(
  ({ active, isVpsActive = false, needsConnect = false, onClick, ariaLabel, id }) => {
    const [isBlinking, setIsBlinking] = useState(false);
    const [isSpeaking, setIsSpeaking] = useState(() => robotVoiceService.isSpeaking());
    const [viseme, setViseme] = useState<0 | 1 | 2 | 3>(0);

    const blinkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const openTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const rafRef = useRef<number>(0);

    useEffect(() => {
      return robotVoiceService.subscribe((next) => {
        setIsSpeaking(next);
        if (!next) setViseme(0);
      });
    }, []);

    // Natural spontaneous eye blink every 2.8s - 5.4s
    useEffect(() => {
      let alive = true;
      const scheduleBlink = () => {
        const delay = 2800 + Math.random() * 2600;
        blinkTimerRef.current = setTimeout(() => {
          if (!alive) return;
          setIsBlinking(true);
          openTimerRef.current = setTimeout(() => {
            if (!alive) return;
            setIsBlinking(false);
            scheduleBlink();
          }, 125);
        }, delay);
      };
      scheduleBlink();
      return () => {
        alive = false;
        if (blinkTimerRef.current) clearTimeout(blinkTimerRef.current);
        if (openTimerRef.current) clearTimeout(openTimerRef.current);
      };
    }, []);

    // Real-time lip-sync loop runs strictly while TTS audio is playing (0% idle CPU)
    useEffect(() => {
      if (!isSpeaking) {
        setViseme(0);
        return;
      }

      let alive = true;
      const start = performance.now();

      const tick = (now: number) => {
        if (!alive) return;
        if (robotVoiceService.isAudioPlayingNow()) {
          const level = robotVoiceService.getAudioLevel();
          const t = (now - start) / 1000;
          const cadence =
            (Math.sin(t * 23) * 0.5 + 0.5) * 0.62 +
            (Math.cos(t * 13.5) * 0.5 + 0.5) * 0.38;
          const energy = level > 0.03 ? level * (0.68 + cadence * 0.55) : cadence * 0.72;

          if (energy < 0.16) setViseme(0);
          else if (energy < 0.42) setViseme(1);
          else if (energy < 0.7) setViseme(2);
          else setViseme(3);
        } else {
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

    const isCoreOn = active || isVpsActive;
    const waveColor = isCoreOn ? '#10b981' : needsConnect ? '#fb923c' : '#ef4444';

    return (
      <button
        type="button"
        role="switch"
        id={id}
        aria-checked={active}
        aria-label={ariaLabel}
        onClick={onClick}
        className="group relative w-[156px] h-[160px] sm:w-[172px] sm:h-[176px] flex items-center justify-center bg-transparent border-0 p-0 cursor-pointer outline-none select-none active:scale-95 transition-transform duration-150"
      >
        {/* Crisp Side Audio Waves strictly while speaking */}
        {isSpeaking && (
          <svg
            aria-hidden="true"
            viewBox="0 0 180 180"
            className="pointer-events-none absolute inset-0 z-20 w-full h-full"
          >
            <g stroke={waveColor} strokeWidth="2.8" strokeLinecap="round" fill="none">
              <path d="M 32 62 Q 25 73 32 84" opacity="0.9" />
              <path d="M 24 55 Q 14 73 24 91" opacity="0.52" />
              <path d="M 148 62 Q 155 73 148 84" opacity="0.9" />
              <path d="M 156 55 Q 166 73 156 91" opacity="0.52" />
            </g>
          </svg>
        )}

        {/* Portrait Frame holding image + glowing chest core + eyelid & mouth overlays */}
        <div
          className={`relative z-10 w-[148px] h-[148px] sm:w-[164px] sm:h-[164px] transition-transform duration-200 ${
            isSpeaking ? 'scale-[1.03]' : 'group-hover:scale-[1.02]'
          }`}
        >
          <img
            src={femaleRobotImg}
            alt="Robot MasterFX"
            draggable={false}
            className="w-full h-full object-contain pointer-events-none select-none"
          />

          {/* Large Glowing Recessed Chest Core with MasterFX Symbol: Green = ON, Red = OFF */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full flex items-center justify-center p-[2.6px] sm:p-[3px]"
            style={{
              top: '88.8%',
              width: '23%',
              height: '23%',
              background: 'linear-gradient(180deg, #1e293b 0%, #334155 48%, #0f172a 100%)',
              boxShadow: isCoreOn
                ? '0 0 12px rgba(16, 185, 129, 0.58), inset 0 2px 4px rgba(0, 0, 0, 0.85), 0 1px 0 rgba(255, 255, 255, 0.85)'
                : '0 0 12px rgba(239, 68, 68, 0.54), inset 0 2px 4px rgba(0, 0, 0, 0.85), 0 1px 0 rgba(255, 255, 255, 0.85)',
            }}
          >
            <span
              className="relative w-full h-full rounded-full transition-[background,box-shadow] duration-200 flex items-center justify-center overflow-hidden"
              style={{
                background: isCoreOn
                  ? 'radial-gradient(circle at 50% 42%, #10b981 0%, #059669 58%, #064e3b 100%)'
                  : 'radial-gradient(circle at 50% 42%, #ef4444 0%, #dc2626 58%, #7f1d1d 100%)',
                boxShadow: isCoreOn
                  ? '0 0 14px rgba(16, 185, 129, 0.88), inset 0 1px 3px rgba(167, 243, 208, 0.65), inset 0 -2px 5px rgba(6, 78, 59, 0.85)'
                  : '0 0 14px rgba(239, 68, 68, 0.85), inset 0 1px 3px rgba(254, 202, 202, 0.62), inset 0 -2px 5px rgba(127, 29, 29, 0.85)',
              }}
            >
              <img
                src={mfxLogoWhiteImg}
                alt=""
                draggable={false}
                className="w-[78%] h-auto object-contain select-none pointer-events-none"
                style={{
                  filter: isCoreOn
                    ? 'drop-shadow(0 1px 1.5px rgba(6, 78, 59, 0.65))'
                    : 'brightness(0) invert(1) drop-shadow(0 1px 1.5px rgba(127, 29, 29, 0.6))',
                }}
              />
            </span>
          </span>

          {/* Pixel-aligned Natural Blinking Eyelids */}
          {isBlinking && (
            <>
              {/* Left Eye Blink */}
              <svg
                aria-hidden="true"
                viewBox="0 0 48 24"
                className="pointer-events-none absolute"
                style={{
                  left: '34.4%',
                  top: '37.8%',
                  width: '11.6%',
                  height: '5.8%',
                }}
              >
                <ellipse cx="24" cy="12" rx="22" ry="11" fill="#dbe3ec" />
                <path
                  d="M 3 13 Q 24 19 45 11"
                  stroke="#1f2937"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  fill="none"
                />
              </svg>

              {/* Right Eye Blink */}
              <svg
                aria-hidden="true"
                viewBox="0 0 48 24"
                className="pointer-events-none absolute"
                style={{
                  left: '54.0%',
                  top: '37.8%',
                  width: '11.6%',
                  height: '5.8%',
                }}
              >
                <ellipse cx="24" cy="12" rx="22" ry="11" fill="#dbe3ec" />
                <path
                  d="M 3 11 Q 24 19 45 13"
                  stroke="#1f2937"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  fill="none"
                />
              </svg>
            </>
          )}

          {/* Pixel-aligned Speaking Mouth Overlay (strictly active during real TTS audio) */}
          {viseme > 0 && (
            <svg
              aria-hidden="true"
              viewBox="0 0 48 24"
              className="pointer-events-none absolute"
              style={{
                left: '44.0%',
                top: '52.8%',
                width: '12.0%',
                height: '5.2%',
              }}
            >
              {viseme === 1 && (
                <ellipse cx="24" cy="12" rx="13" ry="4.5" fill="#1e293b" stroke="#94a3b8" strokeWidth="1.2" />
              )}
              {viseme === 2 && (
                <>
                  <ellipse cx="24" cy="12" rx="15" ry="7.2" fill="#0f172a" stroke="#64748b" strokeWidth="1.4" />
                  <ellipse cx="24" cy="13.5" rx="9" ry="3.2" fill="#34d399" opacity="0.65" />
                </>
              )}
              {viseme === 3 && (
                <>
                  <ellipse cx="24" cy="12" rx="17" ry="9.5" fill="#0f172a" stroke="#64748b" strokeWidth="1.5" />
                  <rect x="14" y="9" width="20" height="3.2" rx="1.6" fill="#e2e8f0" opacity="0.9" />
                  <ellipse cx="24" cy="15.5" rx="10" ry="3.4" fill="#34d399" opacity="0.72" />
                </>
              )}
            </svg>
          )}
        </div>
      </button>
    );
  }
);

FemaleRobotButton.displayName = 'FemaleRobotButton';
