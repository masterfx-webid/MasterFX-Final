import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { VoiceState } from '../services/voiceRecognitionService';
import { resolveAiCharacter } from '../constants/aiCharacters';

export interface AnimeSingleAssistantVisualizerProps {
  voiceState: VoiceState;
  audioLevel?: number; // 0 to 1
  currentAiSentence?: string;
  characterId?: string;
  onClick?: () => void;
  className?: string;
}

// Pre-generated pixel-perfect visemes matching anime_assistant_avatar.png (Hana)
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
  characterId,
  onClick,
  className = '',
}) => {
  const character = useMemo(() => resolveAiCharacter(characterId), [characterId]);

  // Viseme state: 0 = closed (resting smile), 1 = parted, 2 = open, 3 = wide
  const [visemeFrame, setVisemeFrame] = useState<0 | 1 | 2 | 3>(0);
  const [isBlinking, setIsBlinking] = useState<boolean>(false);

  const animFrameRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(performance.now());
  const blinkTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Preload viseme images into browser cache only when Hana (viseme character) is active
  useEffect(() => {
    if (!character.hasVisemes) return;
    Object.values(VISEME_ASSETS).forEach((src) => {
      const img = new Image();
      img.src = src;
    });
  }, [character.hasVisemes]);

  // Natural spontaneous eye blinking routine (every 3.2 to 5.5 seconds) for Hana
  useEffect(() => {
    if (!character.hasVisemes) {
      setIsBlinking(false);
      return;
    }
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
  }, [character.hasVisemes]);

  // Authentic Japanese anime syllabic lip-sync loop
  useEffect(() => {
    if (!character.hasVisemes) {
      setVisemeFrame(0);
      return;
    }
    let running = true;

    const animate = (time: number) => {
      if (!running) return;

      const elapsed = (time - startTimeRef.current) / 1000;

      if (voiceState === 'speaking') {
        const osc1 = Math.sin(elapsed * 26) * 0.5 + 0.5;
        const osc2 = Math.sin(elapsed * 12.5) * 0.5 + 0.5;
        const osc3 = Math.cos(elapsed * 38) * 0.5 + 0.5;
        const cadence = osc1 * 0.55 + osc2 * 0.3 + osc3 * 0.15;
        const volumeWeight = audioLevel > 0.02 ? Math.min(1, Math.max(0.35, audioLevel * 2.3)) : 0.82;
        const mouthIntensity = cadence * volumeWeight;

        if (mouthIntensity < 0.22) {
          setVisemeFrame(0);
        } else if (mouthIntensity < 0.52) {
          setVisemeFrame(1);
        } else if (mouthIntensity < 0.82) {
          setVisemeFrame(2);
        } else {
          setVisemeFrame(3);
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
  }, [character.hasVisemes, voiceState, audioLevel, currentAiSentence]);

  const speakingScale =
    voiceState === 'speaking'
      ? 1 + Math.min(0.035, Math.max(0.012, audioLevel * 0.04))
      : 1;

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
      aria-label={`Mentor Trading MasterFX ${character.name}`}
      className={`relative flex flex-col items-center justify-center select-none cursor-pointer outline-none transition-transform active:scale-[0.985] ${className}`}
    >
      {/* Main Single Half-Body Front-Facing Anime Assistant */}
      <div className="relative z-10 aspect-square w-44 h-44 sm:w-52 sm:h-52 flex items-center justify-center pointer-events-none select-none">
        {/* Soft voice-reactive aura ring for non-viseme portraits while speaking or listening */}
        {!character.hasVisemes && (voiceState === 'speaking' || voiceState === 'listening') && (
          <motion.div
            animate={{
              scale: voiceState === 'speaking' ? [1, 1.07 + Math.min(0.08, audioLevel * 0.1), 1] : [1, 1.04, 1],
              opacity: voiceState === 'speaking' ? [0.42, 0.7, 0.42] : [0.22, 0.42, 0.22],
            }}
            transition={{
              duration: voiceState === 'speaking' ? 0.9 : 1.8,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
            className={`absolute inset-3 rounded-full pointer-events-none ${
              voiceState === 'speaking'
                ? 'bg-[#ea580c]/15 dark:bg-[#fb923c]/20 ring-2 ring-[#ea580c]/30 dark:ring-[#fb923c]/35'
                : 'bg-[#ea580c]/10 dark:bg-[#fb923c]/12 ring-1 ring-[#ea580c]/20 dark:ring-[#fb923c]/25'
            }`}
          />
        )}

        {character.hasVisemes ? (
          /* Default Hana Character with exact pixel-aligned visemes & blinking */
          <img
            key={character.id}
            src={character.avatarSrc}
            alt={`Mentor Trading MasterFX ${character.name}`}
            className="w-full h-full object-contain object-bottom pointer-events-none select-none"
            draggable={false}
            referrerPolicy="no-referrer"
          />
        ) : (
          /* Selectable Anime Mentor Portraits (seamless multiply blend on light, crisp framed fade on dark) */
          <motion.div
            key={character.id}
            initial={{ opacity: 0.4, scale: 0.96 }}
            animate={{
              opacity: 1,
              scale: speakingScale,
              y: voiceState === 'speaking' ? [0, -2, 0] : 0,
            }}
            transition={{
              opacity: { duration: 0.22 },
              scale: { duration: 0.16, ease: 'easeOut' },
              y: voiceState === 'speaking'
                ? { duration: 1.4, repeat: Infinity, ease: 'easeInOut' }
                : { duration: 0.2 },
            }}
            className="relative w-full h-full flex items-end justify-center overflow-hidden rounded-full dark:rounded-3xl dark:bg-[#f6f2e9]/95 dark:ring-1 dark:ring-[#e3dac9]/40"
          >
            <img
              src={character.avatarSrc}
              alt={`Mentor Trading MasterFX ${character.name}`}
              className="w-full h-full object-contain object-bottom mix-blend-multiply pointer-events-none select-none"
              draggable={false}
              referrerPolicy="no-referrer"
            />
          </motion.div>
        )}

        {/* Dynamic Lip-Sync Mouth Overlay (100% Seamless Native Anime Visemes for Hana) */}
        {character.hasVisemes && voiceState === 'speaking' && (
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

        {/* Natural Eyelid Blink Overlay (Hana only) */}
        {character.hasVisemes && isBlinking && (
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

