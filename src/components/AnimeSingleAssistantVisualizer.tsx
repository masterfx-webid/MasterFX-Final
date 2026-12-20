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

export interface AnimeSingleAssistantVisualizerProps {
  voiceState: VoiceState;
  audioLevel?: number; // 0 to 1 (mic level while listening, optional external level)
  currentAiSentence?: string;
  characterId?: string;
  /** Optional voiceId — when provided, strictly drives the unified character + motion profile */
  voiceId?: string;
  /** Compact size option for settings hero preview */
  size?: 'default' | 'compact';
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
  gazeX: number; // % of container width
  gazeY: number; // % of container height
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
  gazeX: 0,
  gazeY: 0,
  bodyX: 0,
  bodyY: 0,
  bodyRotate: 0,
  bodyScale: 1,
  auraIntensity: 0,
};

const EyeIrisLayer: React.FC<{
  eye: EyeSocketRig;
  scleraHex: string;
  gazeX: number;
  gazeY: number;
  pupilScale: number;
}> = React.memo(({ eye, scleraHex, gazeX, gazeY, pupilScale }) => {
  // Aperture container sits directly over the real eye opening and softly clips the moving iris
  const left = eye.cx - eye.rx;
  const top = eye.cy - eye.ry;
  const width = eye.rx * 2;
  const height = eye.ry * 2;
  const irisW = (eye.irisSize / width) * 100;
  const irisH = (eye.irisSize / height) * 100;
  const tx = (gazeX / width) * 100;
  const ty = (gazeY / height) * 100;

  return (
    <div
      className="absolute pointer-events-none select-none overflow-hidden"
      style={{
        left: `${left}%`,
        top: `${top}%`,
        width: `${width}%`,
        height: `${height}%`,
        borderRadius: '50% / 48%',
        // Soft inner edge so it blends seamlessly with the anime eye lashes & sclera
        WebkitMaskImage:
          'radial-gradient(ellipse 96% 90% at 50% 52%, #000 68%, rgba(0,0,0,0.45) 88%, transparent 100%)',
        maskImage:
          'radial-gradient(ellipse 96% 90% at 50% 52%, #000 68%, rgba(0,0,0,0.45) 88%, transparent 100%)',
      }}
    >
      {/* Clean sclera backing behind the sliding iris so gaze shifts never show a double-iris ghost */}
      <div
        className="absolute inset-0"
        style={{
          background: `linear-gradient(180deg, rgba(60,38,28,0.14) 0%, ${scleraHex} 24%, ${scleraHex} 100%)`,
          opacity: Math.min(1, Math.max(0.0, (Math.abs(gazeX) + Math.abs(gazeY)) * 12)),
        }}
      />
      {/* Actual cropped anime iris/pupil artwork shifting smoothly */}
      <img
        src={eye.irisSrc}
        alt=""
        draggable={false}
        className="absolute pointer-events-none select-none"
        style={{
          width: `${irisW}%`,
          height: `${irisH}%`,
          left: `${50 - irisW / 2}%`,
          top: `${50 - irisH / 2}%`,
          transform: `translate3d(${tx}%, ${ty}%, 0) scale(${pupilScale})`,
          willChange: 'transform',
        }}
      />
    </div>
  );
});

EyeIrisLayer.displayName = 'EyeIrisLayer';

const EyelidBlinkLayer: React.FC<{
  eye: EyeSocketRig;
  lidSkinHex: string;
  lashHex: string;
  blinkProgress: number;
  side: 'left' | 'right';
}> = React.memo(({ eye, lidSkinHex, lashHex, blinkProgress, side }) => {
  if (blinkProgress < 0.04) return null;
  const clamped = Math.max(0, Math.min(1, blinkProgress));
  const curveLift = side === 'left' ? 1 : -1;

  return (
    <div
      className="absolute pointer-events-none select-none overflow-hidden"
      style={{
        left: `${eye.blinkLeft}%`,
        top: `${eye.blinkTop}%`,
        width: `${eye.blinkWidth}%`,
        height: `${eye.blinkHeight}%`,
        transformOrigin: 'top center',
        transform: `scaleY(${0.18 + clamped * 0.86})`,
        opacity: Math.min(1, clamped * 1.45),
      }}
    >
      <svg viewBox="0 0 60 32" className="w-full h-full" preserveAspectRatio="none">
        <defs>
          <radialGradient id={`lid_${side}_${eye.cx}`} cx="50%" cy="48%" r="54%">
            <stop offset="60%" stopColor={lidSkinHex} stopOpacity="1" />
            <stop offset="100%" stopColor={lidSkinHex} stopOpacity="0.92" />
          </radialGradient>
        </defs>
        <ellipse
          cx="30"
          cy="14"
          rx="29"
          ry="15"
          fill={`url(#lid_${side}_${eye.cx})`}
        />
        <path
          d={`M 4 ${18 + curveLift} Q 30 ${22 + clamped * 4} 56 ${18 - curveLift}`}
          stroke={lashHex}
          strokeWidth="3.8"
          strokeLinecap="round"
          fill="none"
        />
      </svg>
    </div>
  );
});

EyelidBlinkLayer.displayName = 'EyelidBlinkLayer';

const ProceduralAnimeMouth: React.FC<{
  rig: CharacterFaceRig;
  openness: number;
  viseme: 0 | 1 | 2 | 3;
  charId: string;
}> = React.memo(({ rig, openness, viseme, charId }) => {
  if (openness < 0.06 && viseme === 0) return null;

  const { mouth, skinHex, lipHex, innerMouthHex, tongueHex, hasTeethHint, isMaleMouth } = rig;
  const openH = Math.max(0.08, Math.min(1, openness));
  const rx = isMaleMouth
    ? 17 + (viseme === 3 ? 5 : viseme === 2 ? 2 : -1)
    : 14 + (viseme === 3 ? 6 : viseme === 2 ? 2.5 : -2);
  const ry = (isMaleMouth ? 13 : 17) * openH + 1.5;
  const fadeOpacity = Math.min(1, openH * 2.4);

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
          <radialGradient id={`skin_mask_${charId}`} cx="50%" cy="50%" r="50%">
            <stop offset="56%" stopColor={skinHex} stopOpacity="1" />
            <stop offset="84%" stopColor={skinHex} stopOpacity="0.92" />
            <stop offset="100%" stopColor={skinHex} stopOpacity="0" />
          </radialGradient>
          <clipPath id={`mouth_clip_${charId}`}>
            <path
              d={`M ${40 - rx} ${20 - ry * 0.25} Q 40 ${20 - ry * 0.72} ${40 + rx} ${20 - ry * 0.25} Q 40 ${20 + ry * 1.45} ${40 - rx} ${20 - ry * 0.25} Z`}
            />
          </clipPath>
        </defs>

        {/* Soft skin mask that dissolves the static resting mouth line naturally */}
        <ellipse cx="40" cy="20" rx="39" ry="19" fill={`url(#skin_mask_${charId})`} />

        {/* Inner mouth cavity */}
        <path
          d={`M ${40 - rx} ${20 - ry * 0.25} Q 40 ${20 - ry * 0.72} ${40 + rx} ${20 - ry * 0.25} Q 40 ${20 + ry * 1.45} ${40 - rx} ${20 - ry * 0.25} Z`}
          fill={innerMouthHex}
        />

        {/* Tongue & subtle upper teeth inside clip */}
        <g clipPath={`url(#mouth_clip_${charId})`}>
          {hasTeethHint && openH > 0.26 && (
            <rect
              x={40 - rx * 0.85}
              y={20 - ry * 0.72}
              width={rx * 1.7}
              height={ry * 0.48}
              rx={2}
              fill="#fffaf6"
              opacity={0.94}
            />
          )}
          <ellipse
            cx="40"
            cy={20 + ry * 0.78}
            rx={rx * 0.74}
            ry={ry * 0.62}
            fill={tongueHex}
          />
        </g>

        {/* Crisp anime upper lip line */}
        <path
          d={`M ${40 - rx - 1.2} ${20 - ry * 0.22} Q 40 ${20 - ry * 0.76} ${40 + rx + 1.2} ${20 - ry * 0.22}`}
          stroke={rig.lashHex}
          strokeWidth={isMaleMouth ? '2.1' : '1.9'}
          strokeLinecap="round"
          fill="none"
          opacity={0.85}
        />

        {/* Soft lower lip tint */}
        {!isMaleMouth && (
          <path
            d={`M ${40 - rx * 0.6} ${20 + ry * 0.88} Q 40 ${20 + ry * 1.28} ${40 + rx * 0.6} ${20 + ry * 0.88}`}
            stroke={lipHex}
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
            opacity={0.55}
          />
        )}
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

      // Smooth eye gaze target refs (for natural saccades + tracking)
      const nextSaccadeAtRef = useRef<number>(performance.now() + 1400);
      const gazeTargetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
      const currentGazeRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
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

      // Preload character visemes + eye iris sprites cleanly
      useEffect(() => {
        const urls: string[] = [
          character.avatarSrc,
          character.faceRig.leftEye.irisSrc,
          character.faceRig.rightEye.irisSrc,
        ];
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

      // Unified 60fps animation loop: eye gaze, blinking, lip-sync, breathing & body expression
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

          // --- 3. Voice- & Personality-Aware Pupil/Eye Gaze Saccades ---
          if (now >= nextSaccadeAtRef.current) {
            const baseInterval = voiceMotion.saccadeIntervalSec * 1000;
            const jitter = state === 'speaking' ? 0.65 : state === 'thinking' ? 0.8 : 1.1;
            nextSaccadeAtRef.current = now + baseInterval * (0.6 + Math.random() * 0.85) * jitter;

            if (state === 'thinking') {
              // Analytical characters scan horizontally; others glance thoughtfully upward/side
              if (voiceMotion.id === 'analytical') {
                gazeTargetRef.current = {
                  x:
                    (Math.random() > 0.5 ? 1 : -1) *
                    voiceMotion.gazeRangeX *
                    (0.65 + Math.random() * 0.35),
                  y: (Math.random() - 0.5) * voiceMotion.gazeRangeY * 0.55,
                };
              } else {
                gazeTargetRef.current = {
                  x: (Math.random() - 0.3) * voiceMotion.gazeRangeX * 0.85,
                  y: -voiceMotion.gazeRangeY * (0.6 + Math.random() * 0.35),
                };
              }
            } else if (state === 'listening') {
              // Focused warm eye contact with subtle micro-tracking
              gazeTargetRef.current = {
                x: (Math.random() - 0.5) * voiceMotion.gazeRangeX * 0.35,
                y: (Math.random() - 0.5) * voiceMotion.gazeRangeY * 0.28,
              };
            } else if (state === 'speaking') {
              // Expressive alternating direct contact & subtle emphasis glance
              const lookDirect = Math.random() < (voiceMotion.id === 'authoritative' ? 0.65 : 0.48);
              if (lookDirect) {
                gazeTargetRef.current = {
                  x: (Math.random() - 0.5) * voiceMotion.gazeRangeX * 0.22,
                  y: (Math.random() - 0.5) * voiceMotion.gazeRangeY * 0.2,
                };
              } else {
                gazeTargetRef.current = {
                  x: (Math.random() - 0.5) * 2 * voiceMotion.gazeRangeX * 0.82,
                  y: (Math.random() - 0.45) * 2 * voiceMotion.gazeRangeY * 0.65,
                };
              }
            } else {
              // Idle calm drift
              gazeTargetRef.current = {
                x: (Math.random() - 0.5) * voiceMotion.gazeRangeX * 0.65,
                y: (Math.random() - 0.5) * voiceMotion.gazeRangeY * 0.45,
              };
            }
          }

          // Quantized snappy eye motion for synthetic RoboSoft voices, smooth easing for organic voices
          const gazeLerp = voiceMotion.quantized ? 0.45 : state === 'speaking' ? 0.16 : 0.085;
          const microY =
            state === 'speaking' && !voiceMotion.quantized
              ? -pitchTilt * voiceMotion.gazeRangeY * 0.28
              : 0;
          currentGazeRef.current.x +=
            (gazeTargetRef.current.x - currentGazeRef.current.x) * gazeLerp;
          currentGazeRef.current.y +=
            (gazeTargetRef.current.y + microY - currentGazeRef.current.y) * gazeLerp;

          // --- 4. Lip-Sync Openness & Viseme Frame ---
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

          // --- 5. Character- & Voice-Reactive Body & Head Motion ---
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
            gazeX: currentGazeRef.current.x,
            gazeY: currentGazeRef.current.y,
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
        size === 'compact'
          ? 'w-20 h-20 sm:w-24 sm:h-24'
          : 'w-48 h-48 sm:w-56 sm:h-56';

      const pupilScale = voiceState === 'listening' ? 1.05 : voiceState === 'thinking' ? 0.96 : 1.0;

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
            className={`relative z-10 aspect-square ${sizeClass} flex items-end justify-center pointer-events-none select-none overflow-visible`}
          >
            {/* Subtle soft radial vocal aura behind transparent bust (no border, no box) */}
            {rig.auraIntensity > 0.02 && (
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none rounded-full transition-opacity duration-150"
                style={{
                  background:
                    'radial-gradient(circle at 50% 44%, rgba(234,88,12,0.22) 0%, rgba(234,88,12,0.08) 42%, rgba(234,88,12,0) 72%)',
                  opacity: rig.auraIntensity,
                  transform: `scale(${0.92 + rig.auraIntensity * 0.2})`,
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
              {/* Pure Transparent Cutout Portrait — works identically on light, dark & black themes */}
              <img
                src={character.avatarSrc}
                alt={`Mentor Trading MasterFX ${character.name}`}
                className="w-full h-full object-contain object-bottom pointer-events-none select-none"
                draggable={false}
                referrerPolicy="no-referrer"
              />

              {/* Live Eye / Pupil Gaze Movement (ALL 6 Characters using real cropped iris sprites!) */}
              <EyeIrisLayer
                eye={character.faceRig.leftEye}
                scleraHex={character.faceRig.scleraHex}
                gazeX={rig.gazeX}
                gazeY={rig.gazeY}
                pupilScale={pupilScale}
              />
              <EyeIrisLayer
                eye={character.faceRig.rightEye}
                scleraHex={character.faceRig.scleraHex}
                gazeX={rig.gazeX}
                gazeY={rig.gazeY}
                pupilScale={pupilScale}
              />

              {/* Smooth Skin-Matched Eyelid Blinking (ALL 6 Characters) */}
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

              {/* Dynamic Lip-Sync Mouth Overlay (ALL 6 Characters!) */}
              {character.hasVisemes ? (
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
            </motion.div>
          </div>
        </div>
      );
    }
  );

AnimeSingleAssistantVisualizer.displayName = 'AnimeSingleAssistantVisualizer';
