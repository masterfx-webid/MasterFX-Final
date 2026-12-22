import React, { useEffect, useRef, useState } from 'react';
import { VoiceState } from '../services/voiceRecognitionService';
import { speechService } from '../services/speechService';

export interface AnimeSingleAssistantVisualizerProps {
  voiceState: VoiceState;
  audioLevel?: number; // 0 to 1
  currentAiSentence?: string;
  onClick?: () => void;
  className?: string;
  avatarSizeClassName?: string;
}

// Pre-generated pixel-perfect visemes matching anime_assistant_avatar.png exactly
const VISEME_ASSETS = {
  closed: '/assets/anime/mouth_viseme_closed.png',
  parted: '/assets/anime/mouth_viseme_parted.png',
  open: '/assets/anime/mouth_viseme_open.png',
  wide: '/assets/anime/mouth_viseme_wide.png',
} as const;

export const AnimeSingleAssistantVisualizer: React.FC<AnimeSingleAssistantVisualizerProps> = React.memo(({
  voiceState,
  audioLevel = 0,
  currentAiSentence = '',
  onClick,
  className = '',
  avatarSizeClassName = 'w-44 h-44 sm:w-52 sm:h-52',
}) => {
  // Viseme state: 0 = closed (resting smile), 1 = parted, 2 = open, 3 = wide
  const [visemeFrame, setVisemeFrame] = useState<0 | 1 | 2 | 3>(0);
  const [isBlinking, setIsBlinking] = useState<boolean>(false);

  const animFrameRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(performance.now());
  const blinkTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Preload viseme images into browser cache immediately for zero-latency lip sync
  useEffect(() => {
    Object.values(VISEME_ASSETS).forEach((src) => {
      const img = new Image();
      img.src = src;
    });
  }, []);

  // Natural spontaneous eye blinking routine (every 3.2 to 5.5 seconds)
  useEffect(() => {
    let active = true;

    const triggerNextBlink = () => {
      const delay = 3200 + Math.random() * 2300;
      blinkTimerRef.current = setTimeout(() => {
        if (!active) return;
        setIsBlinking(true);
        setTimeout(() => {
          if (!active) return;
          setIsBlinking(false);
          triggerNextBlink();
        }, 130);
      }, delay);
    };

    triggerNextBlink();

    return () => {
      active = false;
      if (blinkTimerRef.current) clearTimeout(blinkTimerRef.current);
    };
  }, []);

  // Strict real-audio lip-sync loop: mouth ONLY opens while TTS audio is genuinely playing
  useEffect(() => {
    let running = true;

    const animate = (time: number) => {
      if (!running) return;

      const elapsed = (time - startTimeRef.current) / 1000;
      const isRealAudioPlaying = speechService.isAudioPlaying();

      if (isRealAudioPlaying) {
        const outputLevel = speechService.getOutputAudioLevel();

        if (outputLevel === 0) {
          // Real silence / pause between words inside audio -> close mouth immediately
          setVisemeFrame(0);
        } else {
          // Multi-frequency subtle syllabic articulation scaled directly by actual audio energy
          const osc1 = Math.sin(elapsed * 26) * 0.5 + 0.5;
          const osc2 = Math.sin(elapsed * 12.5) * 0.5 + 0.5;
          const osc3 = Math.cos(elapsed * 38) * 0.5 + 0.5;
          const cadence = osc1 * 0.55 + osc2 * 0.3 + osc3 * 0.15;

          const effectiveLevel =
            outputLevel > 0
              ? outputLevel
              : 0.55 + cadence * 0.45; // used only when audio is confirmed playing without Web Audio analyser

          const mouthIntensity =
            outputLevel > 0
              ? effectiveLevel * (0.62 + cadence * 0.55)
              : cadence * 0.82;

          if (mouthIntensity < 0.14) {
            setVisemeFrame(0); // closed
          } else if (mouthIntensity < 0.4) {
            setVisemeFrame(1); // parted
          } else if (mouthIntensity < 0.72) {
            setVisemeFrame(2); // open
          } else {
            setVisemeFrame(3); // wide
          }
        }
      } else {
        setVisemeFrame(0);
      }

      animFrameRef.current = requestAnimationFrame(animate);
    };

    animFrameRef.current = requestAnimationFrame(animate);

    return () => {
      running = false;
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [voiceState]);

  return (
    <div
      onClick={onClick}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onClick?.();
        }
      }}
      title="Ketuk karakter anime untuk interaksi suara langsung"
      aria-label="Mentor Trading MasterFX Interaktif"
      className={`relative flex flex-col items-center justify-center select-none cursor-pointer outline-none transition-transform active:scale-[0.985] ${className}`}
    >
      {/* Main Single Half-Body Front-Facing Anime Assistant (Transparent Background - Seamless with App) */}
      <div
        className={`relative z-10 aspect-square ${avatarSizeClassName} flex items-center justify-center pointer-events-none select-none`}
      >
        {/* Base Anime Character Image (Clean Anime Only - No charts/graphs) */}
        <img
          src="/assets/anime/anime_assistant_avatar_mfx_bright.png"
          alt="Mentor Trading MasterFX Avatar"
          className="w-full h-full object-contain object-bottom pointer-events-none select-none"
          draggable={false}
          referrerPolicy="no-referrer"
        />

        {/* Dynamic Lip-Sync Mouth Overlay (rendered strictly while real TTS audio is audible) */}
        {visemeFrame > 0 && (
          <div
            className="absolute pointer-events-none select-none"
            style={{
              left: '43.9453%',
              top: '41.9922%',
              width: '12.1094%',
              height: '6.8359%',
            }}
          >
            {/* Viseme 1: Parted (Soft syllables) */}
            <img
              src={VISEME_ASSETS.parted}
              alt=""
              className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none"
              style={{ opacity: visemeFrame === 1 ? 1 : 0 }}
              draggable={false}
            />

            {/* Viseme 2: Open (Speaking vowels) */}
            <img
              src={VISEME_ASSETS.open}
              alt=""
              className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none"
              style={{ opacity: visemeFrame === 2 ? 1 : 0 }}
              draggable={false}
            />

            {/* Viseme 3: Wide (Peak vowels) */}
            <img
              src={VISEME_ASSETS.wide}
              alt=""
              className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none"
              style={{ opacity: visemeFrame === 3 ? 1 : 0 }}
              draggable={false}
            />
          </div>
        )}

        {/* Natural Eyelid Blink Overlay */}
        {isBlinking && (
          <>
            {/* Left Eye Blink */}
            <div
              className="absolute pointer-events-none"
              style={{
                left: '37.8%',
                top: '31.2%',
                width: '8.4%',
                height: '4.8%',
              }}
            >
              <svg viewBox="0 0 50 25" className="w-full h-full">
                <ellipse cx="25" cy="12" rx="24" ry="12" fill="#fae5da" />
                <path
                  d="M 4 14 Q 25 18 46 13"
                  stroke="#2c1a14"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  fill="none"
                />
              </svg>
            </div>

            {/* Right Eye Blink */}
            <div
              className="absolute pointer-events-none"
              style={{
                left: '52.6%',
                top: '31.2%',
                width: '8.4%',
                height: '4.8%',
              }}
            >
              <svg viewBox="0 0 50 25" className="w-full h-full">
                <ellipse cx="25" cy="12" rx="24" ry="12" fill="#fae5da" />
                <path
                  d="M 4 13 Q 25 18 46 14"
                  stroke="#2c1a14"
                  strokeWidth="3.2"
                  strokeLinecap="round"
                  fill="none"
                />
              </svg>
            </div>
          </>
        )}

        {/* Clean Anime Character View - no floating badges/graphics */}
      </div>
    </div>
  );
});

AnimeSingleAssistantVisualizer.displayName = 'AnimeSingleAssistantVisualizer';

