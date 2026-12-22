import React, { useEffect, useRef, useState } from 'react';
import { VoiceState } from '../services/voiceRecognitionService';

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

  // Authentic Japanese anime syllabic lip-sync loop
  // Rhythms oscillate naturally like human speech (vowels open, consonants part, pauses close)
  useEffect(() => {
    let running = true;

    const animate = (time: number) => {
      if (!running) return;

      const elapsed = (time - startTimeRef.current) / 1000;

      if (voiceState === 'speaking') {
        // Multi-frequency natural speech harmonic cadence (~4.3 Hz primary syllabic pace)
        const osc1 = Math.sin(elapsed * 26) * 0.5 + 0.5; // primary syllable wave
        const osc2 = Math.sin(elapsed * 12.5) * 0.5 + 0.5; // phrasing cadence
        const osc3 = Math.cos(elapsed * 38) * 0.5 + 0.5; // articulation variation

        const cadence = osc1 * 0.55 + osc2 * 0.3 + osc3 * 0.15; // range 0 to 1

        // Modulate with speech volume if available, or maintain dynamic natural speech envelope
        const volumeWeight = audioLevel > 0.02 ? Math.min(1, Math.max(0.35, audioLevel * 2.3)) : 0.82;
        const mouthIntensity = cadence * volumeWeight;

        if (mouthIntensity < 0.22) {
          setVisemeFrame(0); // closed (natural micro-pause)
        } else if (mouthIntensity < 0.52) {
          setVisemeFrame(1); // parted (soft consonants / light syllables)
        } else if (mouthIntensity < 0.82) {
          setVisemeFrame(2); // open (normal expressive vowels)
        } else {
          setVisemeFrame(3); // wide (volume peak / wide vowels)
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
  }, [voiceState, audioLevel, currentAiSentence]);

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

        {/* Dynamic Lip-Sync Mouth Overlay (100% Seamless Native Anime Visemes) */}
        {voiceState === 'speaking' && (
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

