import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { VoiceState } from '../services/voiceRecognitionService';
import { speechService, VoiceTelemetry } from '../services/speechService';
import {
  resolveAiCharacter,
  resolveVoiceCharacterBundle,
  CharacterFaceRig,
  EyeSocketRig,
} from '../constants/aiCharacters';
import { AnimeCharacterPortrait } from './AnimeCharacterPortrait';

export interface AnimeSingleAssistantVisualizerProps {
  voiceState: VoiceState;
  audioLevel?: number; // 0 to 1 (mic level while listening, optional external level)
  currentAiSentence?: string;
  characterId?: string;
  /** Optional voiceId — when provided, strictly drives the unified character + motion profile */
  voiceId?: string;
  /** Sizing preset for modal stage, settings hero preview, or grid card */
  size?: 'default' | 'compact' | 'card' | 'modal';
  onClick?: () => void;
  className?: string;
}

// Pre-generated pixel-perfect visemes matching Hana's portrait
const VISEME_ASSETS = {
  closed: '/assets/anime/mouth_viseme_closed.png',
  parted: '/assets/anime/mouth_viseme_parted.png',
  open: '/assets/anime/mouth_viseme_open.png',
  wide: '/assets/anime/mouth_viseme_wide.png',
} as const;

interface LiveRigState {
  viseme: 0 | 1 | 2 | 3;
  mouthOpenness: number; // 0..1 continuous for smooth SVG lip-sync
  blinkProgress: number; // 0 = open, 1 = fully closed
  bodyX: number; // px
  bodyY: number; // px
  bodyRotate: number; // deg
  bodyScale: number;
  auraIntensity: number; // 0..1
}

const INITIAL_RIG: LiveRigState = {
  viseme: 0,
  mouthOpenness: 0,
  blinkProgress: 0,
  bodyX: 0,
  bodyY: 0,
  bodyRotate: 0,
  bodyScale: 1,
  auraIntensity: 0,
};

const EyelidBlinkLayer: React.FC<{
  eye: EyeSocketRig;
  lidSkinHex: string;
  lashHex: string;
  blinkProgress: number;
  side: 'left' | 'right';
}> = React.memo(({ eye, lidSkinHex, lashHex, blinkProgress, side }) => {
  if (blinkProgress < 0.05) return null;
  const clamped = Math.max(0, Math.min(1, blinkProgress));
  const curveLift = side === 'left' ? 1.0 : -1.0;

  return (
    <div
      className="absolute pointer-events-none select-none overflow-hidden"
      style={{
        left: `${eye.blinkLeft}%`,
        top: `${eye.blinkTop}%`,
        width: `${eye.blinkWidth}%`,
        height: `${eye.blinkHeight}%`,
        opacity: Math.min(1, clamped * 2.2),
      }}
    >
      <svg viewBox="0 0 60 32" className="w-full h-full" preserveAspectRatio="none">
        <defs>
          <radialGradient id={`lid_${side}_${eye.cx}`} cx="50%" cy="50%" r="52%">
            <stop offset="76%" stopColor={lidSkinHex} stopOpacity="1" />
            <stop offset="100%" stopColor={lidSkinHex} stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="30" cy="16" rx="30" ry="16" fill={`url(#lid_${side}_${eye.cx})`} />
        <path
          d={`M 6 ${16 + curveLift + (1 - clamped) * 1.5} Q 30 ${16 + clamped * 6.2} 54 ${16 - curveLift + (1 - clamped) * 1.5}`}
          stroke={lashHex}
          strokeWidth="3.2"
          strokeLinecap="round"
          fill="none"
          opacity={0.68 + clamped * 0.3}
        />
      </svg>
    </div>
  );
});

EyelidBlinkLayer.displayName = 'EyelidBlinkLayer';

const RobotEyeBlinkLayer: React.FC<{
  eye: EyeSocketRig;
  visorHex: string;
  ledHex: string;
  baseFilter?: string;
  blinkProgress: number;
  side: 'left' | 'right';
}> = React.memo(({ eye, visorHex, ledHex, baseFilter, blinkProgress, side }) => {
  if (blinkProgress < 0.05) return null;
  const clamped = Math.max(0, Math.min(1, blinkProgress));

  return (
    <div
      className="absolute pointer-events-none select-none overflow-hidden"
      style={{
        left: `${eye.blinkLeft}%`,
        top: `${eye.blinkTop}%`,
        width: `${eye.blinkWidth}%`,
        height: `${eye.blinkHeight}%`,
        opacity: Math.min(1, clamped * 2.1),
        filter: baseFilter || undefined,
      }}
    >
      <svg viewBox="0 0 60 44" className="w-full h-full" preserveAspectRatio="none">
        <defs>
          <radialGradient id={`r_visor_${side}_${eye.cx}`} cx="50%" cy="50%" r="52%">
            <stop offset="72%" stopColor={visorHex} stopOpacity="1" />
            <stop offset="100%" stopColor={visorHex} stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="30" cy="22" rx="30" ry="22" fill={`url(#r_visor_${side}_${eye.cx})`} />
        {/* Crisp glowing horizontal digital LED optic slit during blink */}
        <line
          x1="10"
          y1="22"
          x2="50"
          y2="22"
          stroke={ledHex}
          strokeWidth={Math.max(2.2, 4.8 * (1 - clamped * 0.52))}
          strokeLinecap="round"
          opacity={0.78 + clamped * 0.22}
        />
        <line
          x1="14"
          y1="22"
          x2="46"
          y2="22"
          stroke="#ffffff"
          strokeWidth={Math.max(1.0, 2.0 * (1 - clamped * 0.5))}
          strokeLinecap="round"
          opacity={0.62}
        />
      </svg>
    </div>
  );
});

RobotEyeBlinkLayer.displayName = 'RobotEyeBlinkLayer';

const RobotLedMouth: React.FC<{
  rig: CharacterFaceRig;
  ledHex: string;
  mouthStyle: 'waveform' | 'equalizer';
  baseFilter?: string;
  openness: number;
  viseme: 0 | 1 | 2 | 3;
  charId: string;
}> = React.memo(({ rig, ledHex, mouthStyle, baseFilter, openness, viseme, charId }) => {
  const { mouth, innerMouthHex } = rig;
  const active = Math.max(0.18, Math.min(1, openness));
  const phase = (viseme + 1) * 1.15;

  const bars =
    mouthStyle === 'equalizer'
      ? [0.34, 0.58, 0.8, 0.96, 1.0, 0.96, 0.8, 0.58, 0.34]
      : [0.22, 0.45, 0.78, 1.0, 0.78, 0.45, 0.22];

  const barCount = bars.length;
  const totalW = 72;
  const gap = mouthStyle === 'equalizer' ? 2.4 : 4.2;
  const barW = (totalW - gap * (barCount - 1)) / barCount;
  const startX = (100 - totalW) / 2;

  return (
    <div
      className="absolute pointer-events-none select-none"
      style={{
        left: `${mouth.left}%`,
        top: `${mouth.top}%`,
        width: `${mouth.width}%`,
        height: `${mouth.height}%`,
        filter: baseFilter || undefined,
      }}
    >
      <svg viewBox="0 0 100 36" className="w-full h-full overflow-visible" preserveAspectRatio="none">
        <defs>
          <radialGradient id={`r_mouth_bg_${charId}`} cx="50%" cy="50%" r="54%">
            <stop offset="76%" stopColor={innerMouthHex} stopOpacity="0.98" />
            <stop offset="100%" stopColor={innerMouthHex} stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Seamless dark visor mask over static mouth */}
        <rect x="0" y="0" width="100" height="36" rx="14" fill={`url(#r_mouth_bg_${charId})`} />

        {/* Subtle baseline LED core */}
        <line
          x1="12"
          y1="18"
          x2="88"
          y2="18"
          stroke={ledHex}
          strokeWidth={mouthStyle === 'waveform' ? 1.8 : 1.1}
          strokeLinecap="round"
          opacity={0.42}
        />

        {/* Animated glowing digital LED bars synced to real TTS voice energy */}
        {bars.map((env, i) => {
          const wave = 0.72 + Math.sin(openness * 14 + phase + i * 1.1) * 0.28;
          const h = Math.max(4, Math.min(28, 26 * env * active * wave));
          const x = startX + i * (barW + gap);
          const y = (36 - h) / 2;
          return (
            <g key={i}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={h}
                rx={mouthStyle === 'equalizer' ? 1.2 : barW / 2}
                fill={ledHex}
                opacity={0.85 + active * 0.15}
              />
              <rect
                x={x + barW * 0.22}
                y={y + h * 0.18}
                width={barW * 0.56}
                height={Math.max(1.5, h * 0.64)}
                rx={mouthStyle === 'equalizer' ? 0.8 : barW / 4}
                fill="#ffffff"
                opacity={0.55}
              />
            </g>
          );
        })}
      </svg>
    </div>
  );
});

RobotLedMouth.displayName = 'RobotLedMouth';

const ProceduralAnimeMouth: React.FC<{
  rig: CharacterFaceRig;
  openness: number;
  viseme: 0 | 1 | 2 | 3;
  charId: string;
}> = React.memo(({ rig, openness, viseme, charId }) => {
  // Keep resting hand-drawn smile completely untouched during micro-pauses
  if (openness < 0.14 && viseme === 0) return null;

  const { mouth, skinHex, lipHex, innerMouthHex, tongueHex, hasTeethHint, isMaleMouth } = rig;
  const openH = Math.max(0.12, Math.min(1, (openness - 0.08) / 0.92));
  const halfW = isMaleMouth
    ? 28.0 + (viseme === 3 ? 3.5 : viseme === 2 ? 1.5 : -1.0)
    : 27.0 + (viseme === 3 ? 4.0 : viseme === 2 ? 1.8 : -1.2);
  const topY = 17.5 - openH * 2.2;
  const cornerLift = isMaleMouth ? 2.0 : 3.0;
  const dipY = topY + (isMaleMouth ? 11.5 : 14) * openH + 2.4;
  const fadeOpacity = Math.max(0, Math.min(1, (openness - 0.1) * 3.8));
  const mouthPath = `M ${40 - halfW} ${topY - cornerLift} Q 40 ${topY + 1.8} ${40 + halfW} ${topY - cornerLift} Q ${40 + halfW * 0.62} ${dipY} 40 ${dipY} Q ${40 - halfW * 0.62} ${dipY} ${40 - halfW} ${topY - cornerLift} Z`;

  return (
    <div
      className="absolute pointer-events-none select-none"
      style={{
        left: `${mouth.left}%`,
        top: `${mouth.top}%`,
        width: `${mouth.width}%`,
        height: `${mouth.height}%`,
        opacity: fadeOpacity,
      }}
    >
      <svg viewBox="0 0 80 40" className="w-full h-full overflow-visible" preserveAspectRatio="none">
        <defs>
          <radialGradient id={`skin_mask_${charId}`} cx="50%" cy="48%" r="50%">
            <stop offset="78%" stopColor={skinHex} stopOpacity="1" />
            <stop offset="100%" stopColor={skinHex} stopOpacity="0" />
          </radialGradient>
          <clipPath id={`mouth_clip_${charId}`}>
            <path d={mouthPath} />
          </clipPath>
        </defs>

        {/* Full-width feathered chin-matched mask preventing any resting smile corner bleed */}
        <ellipse cx="40" cy="19.5" rx="44" ry="19.5" fill={`url(#skin_mask_${charId})`} />

        {/* Soft smiling inner mouth cavity */}
        <path d={mouthPath} fill={innerMouthHex} />

        {/* Curved upper teeth & warm tongue inside clip */}
        <g clipPath={`url(#mouth_clip_${charId})`}>
          {hasTeethHint && openH > 0.2 && (
            <path
              d={`M ${40 - halfW * 0.85} ${topY - cornerLift} Q 40 ${topY + 2.4} ${40 + halfW * 0.85} ${topY - cornerLift} L ${40 + halfW * 0.72} ${topY + openH * 3.8} Q 40 ${topY + openH * 4.8} ${40 - halfW * 0.72} ${topY + openH * 3.8} Z`}
              fill="#fffaf6"
              opacity={0.94}
            />
          )}
          <ellipse
            cx="40"
            cy={dipY - 1.2}
            rx={halfW * 0.68}
            ry={Math.max(2.6, (dipY - topY) * 0.42)}
            fill={tongueHex}
          />
        </g>

        {/* Soft warm-brown curved anime upper lip (never a harsh flat black slit) */}
        <path
          d={`M ${40 - halfW - 1} ${topY - cornerLift - 0.3} Q 40 ${topY + 1.8} ${40 + halfW + 1} ${topY - cornerLift - 0.3}`}
          stroke={isMaleMouth ? '#6e3f35' : '#8e4c41'}
          strokeWidth={isMaleMouth ? '1.9' : '1.6'}
          strokeLinecap="round"
          fill="none"
          opacity={0.85}
        />

        {/* Delicate lower-lip gloss highlight */}
        <path
          d={`M ${40 - halfW * 0.46} ${dipY + 2.8} Q 40 ${dipY + 4.4} ${40 + halfW * 0.46} ${dipY + 2.8}`}
          stroke={lipHex}
          strokeWidth={isMaleMouth ? '1.4' : '2.0'}
          strokeLinecap="round"
          fill="none"
          opacity={0.45}
        />
      </svg>
    </div>
  );
});

ProceduralAnimeMouth.displayName = 'ProceduralAnimeMouth';

export const AnimeSingleAssistantVisualizer: React.FC<AnimeSingleAssistantVisualizerProps> =
  React.memo(
    ({
      voiceState,
      audioLevel = 0,
      currentAiSentence = '',
      characterId,
      voiceId,
      size = 'default',
      onClick,
      className = '',
    }) => {
      // Unify character & motion profile strictly from voiceId when provided
      const bundle = useMemo(() => {
        if (voiceId) return resolveVoiceCharacterBundle(voiceId);
        const fallbackVoiceId = speechService.getVoiceId();
        const fromVoice = resolveVoiceCharacterBundle(fallbackVoiceId);
        if (characterId && characterId !== fromVoice.character.id) {
          const explicitChar = resolveAiCharacter(characterId);
          return resolveVoiceCharacterBundle(explicitChar.recommendedVoiceId);
        }
        return fromVoice;
      }, [voiceId, characterId]);

      const { character, motion: voiceMotion } = bundle;
      const [rig, setRig] = useState<LiveRigState>(INITIAL_RIG);

      const animFrameRef = useRef<number | null>(null);
      const startTimeRef = useRef<number>(performance.now());
      const telemetryRef = useRef<VoiceTelemetry>(speechService.getTelemetry());
      const audioLevelRef = useRef<number>(audioLevel);
      const voiceStateRef = useRef<VoiceState>(voiceState);

      // Blink state refs for smooth open->close->open curve
      const nextBlinkAtRef = useRef<number>(performance.now() + 2600);
      const blinkStartAtRef = useRef<number | null>(null);
      const pendingDoubleBlinkRef = useRef<boolean>(false);

      const currentBodyRef = useRef<{ x: number; y: number; rot: number; scale: number }>({
        x: 0,
        y: 0,
        rot: 0,
        scale: 1,
      });
      const currentMouthRef = useRef<number>(0);

      useEffect(() => {
        audioLevelRef.current = audioLevel;
      }, [audioLevel]);

      useEffect(() => {
        voiceStateRef.current = voiceState;
        // Quick attentive blink when switching states
        if (voiceState === 'listening' || voiceState === 'speaking') {
          if (blinkStartAtRef.current === null && Math.random() < 0.45) {
            blinkStartAtRef.current = performance.now();
          }
        }
      }, [voiceState]);

      // Subscribe to real-time Web Audio TTS telemetry
      useEffect(() => {
        return speechService.onTelemetry((t) => {
          telemetryRef.current = t;
        });
      }, []);

      // Preload character portrait, masks & visemes cleanly
      useEffect(() => {
        const urls: string[] = [character.avatarSrc];
        if (character.palette?.hairHex) urls.push(character.hairMaskSrc);
        if (character.palette?.outfitHex) urls.push(character.outfitMaskSrc);
        if (character.hasVisemes) {
          urls.push(
            VISEME_ASSETS.parted,
            VISEME_ASSETS.open,
            VISEME_ASSETS.wide
          );
        }
        urls.forEach((src) => {
          const img = new Image();
          img.src = src;
        });
      }, [character]);

      // Unified 60fps animation loop: blinking, lip-sync, breathing & body expression
      useEffect(() => {
        let running = true;
        // Seed initial blink timing per voice motion profile
        nextBlinkAtRef.current =
          performance.now() +
          voiceMotion.blinkMinMs +
          Math.random() * Math.max(200, voiceMotion.blinkMaxMs - voiceMotion.blinkMinMs);

        const animate = (now: number) => {
          if (!running) return;
          const t = (now - startTimeRef.current) / 1000;
          const state = voiceStateRef.current;
          const tele = telemetryRef.current;
          const micLvl = audioLevelRef.current;

          // --- 1. Vocal Energy & Cadence (prefers real Web Audio FFT when playing TTS blob) ---
          let effectiveLevel = 0;
          let bass = 0;
          let pitchTilt = 0;
          let cadenceWave = 0;

          if (state === 'speaking') {
            if (tele.isRealAudio) {
              effectiveLevel = Math.min(1, tele.level * 1.95 * voiceMotion.mouthGain);
              bass = tele.bass;
              pitchTilt = tele.pitchTilt;
              cadenceWave = Math.min(1, effectiveLevel * 0.85 + Math.abs(Math.sin(t * 14)) * 0.15);
            } else {
              // Expressive syllabic synthesis fallback (e.g. browser SpeechSynthesis)
              const o1 = Math.sin(t * (voiceMotion.quantized ? 18 : 23)) * 0.5 + 0.5;
              const o2 = Math.sin(t * 10.5) * 0.5 + 0.5;
              const o3 = Math.cos(t * 34) * 0.5 + 0.5;
              const env = o1 * 0.55 + o2 * 0.3 + o3 * 0.15;
              const weight = micLvl > 0.02 ? Math.min(1, Math.max(0.4, micLvl * 2.2)) : 0.78;
              effectiveLevel = Math.min(1, env * weight * voiceMotion.mouthGain);
              bass = o2 * 0.65;
              pitchTilt = Math.sin(t * 2.6) * 0.55;
              cadenceWave = effectiveLevel;
            }
          } else if (state === 'listening') {
            effectiveLevel = Math.min(1, micLvl * 1.6);
            bass = effectiveLevel * 0.5;
          }

          // --- 2. Natural Eyelid Blinking adapted to voice motion profile ---
          let blinkProgress = 0;
          const blinkDur = voiceMotion.quantized
            ? 110
            : voiceMotion.id === 'calm' || voiceMotion.id === 'whisper'
            ? 190
            : 145;
          if (blinkStartAtRef.current !== null) {
            const elapsedBlink = now - blinkStartAtRef.current;
            if (elapsedBlink >= blinkDur) {
              blinkStartAtRef.current = null;
              blinkProgress = 0;
              if (pendingDoubleBlinkRef.current) {
                pendingDoubleBlinkRef.current = false;
                nextBlinkAtRef.current = now + 110;
              } else {
                const span = Math.max(200, voiceMotion.blinkMaxMs - voiceMotion.blinkMinMs);
                nextBlinkAtRef.current = now + voiceMotion.blinkMinMs + Math.random() * span;
              }
            } else {
              const p = elapsedBlink / blinkDur;
              // Crisp closing, softer opening
              blinkProgress = p < 0.45 ? p / 0.45 : (1 - p) / 0.55;
              blinkProgress = blinkProgress * blinkProgress * (3 - 2 * blinkProgress);
            }
          } else if (now >= nextBlinkAtRef.current) {
            blinkStartAtRef.current = now;
            pendingDoubleBlinkRef.current =
              voiceMotion.doubleBlinkChance > 0 && Math.random() < voiceMotion.doubleBlinkChance;
          }

          // --- 3. Lip-Sync Openness & Viseme Frame ---
          const targetMouth = state === 'speaking' ? Math.max(0.08, effectiveLevel) : 0;
          currentMouthRef.current +=
            (targetMouth - currentMouthRef.current) * (state === 'speaking' ? 0.48 : 0.3);
          const mouthOpenness = currentMouthRef.current;

          let viseme: 0 | 1 | 2 | 3 = 0;
          if (state === 'speaking') {
            if (mouthOpenness < 0.16) viseme = 0;
            else if (mouthOpenness < 0.42) viseme = 1;
            else if (mouthOpenness < 0.72) viseme = 2;
            else viseme = 3;
          }

          // --- 4. Character- & Voice-Reactive Body & Head Motion ---
          const breathWave = Math.sin(t * 1.9 * voiceMotion.breathSpeed);
          let targetX =
            Math.sin(t * 0.72 * voiceMotion.breathSpeed) *
            (voiceMotion.id === 'authoritative' ? 0.8 : 1.5);
          let targetY = breathWave * voiceMotion.breathAmpPx;
          let targetRot =
            Math.sin(t * 0.65 * voiceMotion.breathSpeed) * (voiceMotion.speakTiltDeg * 0.28);
          let targetScale = 1 + breathWave * 0.004;

          if (state === 'speaking') {
            const beat = Math.sin(
              t * (voiceMotion.id === 'energetic' ? 7.8 : voiceMotion.id === 'calm' ? 3.2 : 5.1)
            );
            const rawNod = voiceMotion.quantized ? Math.round(beat) * 0.6 : beat * 0.55 + bass * 0.85;
            targetY += -Math.abs(rawNod) * voiceMotion.speakBouncePx * (0.4 + cadenceWave * 0.6);
            targetX +=
              Math.sin(t * (voiceMotion.id === 'energetic' ? 2.6 : 1.35)) *
              (voiceMotion.id === 'authoritative' ? 1.0 : 2.6) *
              (0.5 + effectiveLevel * 0.5);
            const tiltWave = voiceMotion.quantized
              ? Math.round(Math.sin(t * 2.2)) * voiceMotion.speakTiltDeg * 0.65
              : Math.sin(t * 1.45) * voiceMotion.speakTiltDeg * (0.45 + Math.abs(pitchTilt) * 0.65);
            targetRot = tiltWave;
            targetScale =
              1 +
              (voiceMotion.id === 'whisper' ? 0.025 : 0.008) +
              Math.min(0.055, effectiveLevel * voiceMotion.energyScaleGain);
          } else if (state === 'listening') {
            // Attentive lean-in toward the user
            targetY = breathWave * voiceMotion.breathAmpPx * 0.7 - 2.5 - micLvl * 2.2;
            targetRot = 1.1 + Math.sin(t * 1.1) * 0.5;
            targetScale = 1.022 + Math.min(0.025, micLvl * 0.03);
          } else if (state === 'thinking') {
            // Subtle contemplative tilt
            targetRot = (voiceMotion.id === 'analytical' ? -1.8 : 1.5) + Math.sin(t * 0.9) * 0.5;
            targetY = breathWave * voiceMotion.breathAmpPx * 0.85 - 1.0;
          }

          const bodyLerp = voiceMotion.quantized ? 0.28 : 0.14;
          currentBodyRef.current.x += (targetX - currentBodyRef.current.x) * bodyLerp;
          currentBodyRef.current.y += (targetY - currentBodyRef.current.y) * bodyLerp;
          currentBodyRef.current.rot += (targetRot - currentBodyRef.current.rot) * bodyLerp;
          currentBodyRef.current.scale += (targetScale - currentBodyRef.current.scale) * bodyLerp;

          const auraIntensity =
            state === 'speaking'
              ? Math.min(1, 0.35 + effectiveLevel * 0.65)
              : state === 'listening'
              ? Math.min(0.75, 0.2 + micLvl * 0.55)
              : state === 'thinking'
              ? 0.22
              : 0;

          setRig({
            viseme,
            mouthOpenness,
            blinkProgress,
            bodyX: currentBodyRef.current.x,
            bodyY: currentBodyRef.current.y,
            bodyRotate: currentBodyRef.current.rot,
            bodyScale: currentBodyRef.current.scale,
            auraIntensity,
          });

          animFrameRef.current = requestAnimationFrame(animate);
        };

        animFrameRef.current = requestAnimationFrame(animate);

        return () => {
          running = false;
          if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
        };
      }, [character.id, voiceMotion, currentAiSentence]);

      const sizeClass =
        size === 'card'
          ? 'w-full h-full max-w-full max-h-full'
          : size === 'compact'
          ? 'w-24 h-24 sm:w-28 sm:h-28'
          : size === 'modal'
          ? 'w-40 h-40 sm:w-48 sm:h-48 max-w-full max-h-full'
          : 'w-48 h-48 sm:w-56 sm:h-56';

      const auraHex = character.themeKind === 'robot'
        ? character.palette?.accentHex || '#06b6d4'
        : character.themeKind === 'whisper'
        ? character.palette?.accentHex || '#8b5cf6'
        : '#ea580c';

      return (
        <div
          onClick={onClick}
          role={onClick ? 'button' : undefined}
          tabIndex={onClick ? 0 : undefined}
          onKeyDown={
            onClick
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onClick();
                  }
                }
              : undefined
          }
          title={onClick ? 'Ketuk karakter anime untuk interaksi suara langsung' : undefined}
          aria-label={`Mentor Trading MasterFX ${character.name} (${voiceMotion.label})`}
          className={`relative flex flex-col items-center justify-center select-none outline-none transition-transform ${
            onClick ? 'cursor-pointer active:scale-[0.985]' : ''
          } ${className}`}
        >
          {/* Floating Transparent Anime Character Stage — ZERO background box in any theme */}
          <div
            className={`relative z-10 aspect-square ${sizeClass} flex items-end justify-center pointer-events-none select-none overflow-hidden`}
          >
            {/* Subtle soft radial vocal aura behind transparent bust (no border, no box) */}
            {rig.auraIntensity > 0.02 && (
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none rounded-full transition-opacity duration-150"
                style={{
                  background: `radial-gradient(circle at 50% 44%, ${auraHex}38 0%, ${auraHex}14 42%, ${auraHex}00 72%)`,
                  opacity: rig.auraIntensity,
                  transform: `scale(${0.9 + rig.auraIntensity * 0.14})`,
                }}
              />
            )}

            {/* Animated Body & Head Rig Container (transparent!) */}
            <motion.div
              key={character.id}
              initial={{ opacity: 0.25, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.24, ease: 'easeOut' }}
              className="relative w-full h-full flex items-end justify-center pointer-events-none select-none"
              style={{
                transformOrigin: `50% ${character.faceRig.bodyPivotY}`,
                transform: `translate3d(${rig.bodyX.toFixed(2)}px, ${rig.bodyY.toFixed(
                  2
                )}px, 0) rotate(${rig.bodyRotate.toFixed(2)}deg) scale(${rig.bodyScale.toFixed(4)})`,
                willChange: 'transform',
              }}
            >
              {/* Pure Transparent Cutout Portrait with Skin-Safe Unique Palette */}
              <AnimeCharacterPortrait
                character={character}
                alt={`Mentor Trading MasterFX ${character.name}`}
                className="w-full h-full"
              >
              {/* Smooth Blink-Only Eyes (Digital LED Slit for real robots, Skin Eyelid for humans) */}
              {character.isRobot ? (
                <>
                  <RobotEyeBlinkLayer
                    eye={character.faceRig.leftEye}
                    visorHex={character.faceRig.lidSkinHex}
                    ledHex={character.robotLedHex || '#40fcf8'}
                    baseFilter={character.palette?.baseFilter}
                    blinkProgress={rig.blinkProgress}
                    side="left"
                  />
                  <RobotEyeBlinkLayer
                    eye={character.faceRig.rightEye}
                    visorHex={character.faceRig.lidSkinHex}
                    ledHex={character.robotLedHex || '#40fcf8'}
                    baseFilter={character.palette?.baseFilter}
                    blinkProgress={rig.blinkProgress}
                    side="right"
                  />
                </>
              ) : (
                <>
                  <EyelidBlinkLayer
                    eye={character.faceRig.leftEye}
                    lidSkinHex={character.faceRig.lidSkinHex}
                    lashHex={character.faceRig.lashHex}
                    blinkProgress={rig.blinkProgress}
                    side="left"
                  />
                  <EyelidBlinkLayer
                    eye={character.faceRig.rightEye}
                    lidSkinHex={character.faceRig.lidSkinHex}
                    lashHex={character.faceRig.lashHex}
                    blinkProgress={rig.blinkProgress}
                    side="right"
                  />
                </>
              )}

              {/* Dynamic Lip-Sync Mouth Overlay (LED Equalizer/Waveform for robots, Viseme/Anime Mouth for humans) */}
              {character.isRobot ? (
                voiceState === 'speaking' && (
                  <RobotLedMouth
                    rig={character.faceRig}
                    ledHex={character.robotLedHex || '#40fcf8'}
                    mouthStyle={character.robotMouthStyle || 'waveform'}
                    baseFilter={character.palette?.baseFilter}
                    openness={rig.mouthOpenness}
                    viseme={rig.viseme}
                    charId={character.id}
                  />
                )
              ) : character.hasVisemes ? (
                voiceState === 'speaking' && (
                  <div
                    className="absolute pointer-events-none select-none"
                    style={{
                      left: `${character.faceRig.mouth.left}%`,
                      top: `${character.faceRig.mouth.top}%`,
                      width: `${character.faceRig.mouth.width}%`,
                      height: `${character.faceRig.mouth.height}%`,
                    }}
                  >
                    <img
                      src={VISEME_ASSETS.parted}
                      alt=""
                      className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none"
                      style={{ opacity: rig.viseme === 1 ? 1 : 0 }}
                      draggable={false}
                    />
                    <img
                      src={VISEME_ASSETS.open}
                      alt=""
                      className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none"
                      style={{ opacity: rig.viseme === 2 ? 1 : 0 }}
                      draggable={false}
                    />
                    <img
                      src={VISEME_ASSETS.wide}
                      alt=""
                      className="absolute inset-0 w-full h-full object-contain pointer-events-none select-none"
                      style={{ opacity: rig.viseme === 3 ? 1 : 0 }}
                      draggable={false}
                    />
                  </div>
                )
              ) : (
                voiceState === 'speaking' && (
                  <ProceduralAnimeMouth
                    rig={character.faceRig}
                    openness={rig.mouthOpenness}
                    viseme={rig.viseme}
                    charId={character.id}
                  />
                )
              )}
              </AnimeCharacterPortrait>
            </motion.div>
          </div>
        </div>
      );
    }
  );

AnimeSingleAssistantVisualizer.displayName = 'AnimeSingleAssistantVisualizer';
