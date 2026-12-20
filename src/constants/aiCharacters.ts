/**
 * Unified catalog of anime AI mentor characters, transparent portrait rigs,
 * voice-matched personality/motion profiles, and deterministic 135-voice mapping.
 *
 * Client-only — do NOT import this file from server.ts or backend routes.
 */
import { ALL_TTS_VOICES, resolveTtsVoice, TtsVoiceOption } from './ttsVoices';

export type VoiceMotionProfileId =
  | 'balanced'
  | 'calm'
  | 'authoritative'
  | 'analytical'
  | 'energetic'
  | 'whisper'
  | 'synthetic';

export interface VoiceMotionConfig {
  id: VoiceMotionProfileId;
  label: string;
  summary: string;
  /** Blink interval range in ms */
  blinkMinMs: number;
  blinkMaxMs: number;
  /** Probability of a natural double-blink (0..1) */
  doubleBlinkChance: number;
  /** Iris movement radius inside eye clip in % of character container */
  gazeRangeX: number;
  gazeRangeY: number;
  /** How frequently eyes glance while speaking (seconds) */
  saccadeIntervalSec: number;
  /** Breathing speed multiplier */
  breathSpeed: number;
  /** Breathing vertical amplitude (px) */
  breathAmpPx: number;
  /** Speaking vertical bounce amplitude (px) */
  speakBouncePx: number;
  /** Speaking head/body tilt range (deg) */
  speakTiltDeg: number;
  /** How strongly vocal energy modulates scale/nod */
  energyScaleGain: number;
  /** Mouth opening multiplier */
  mouthGain: number;
  /** Whether movement feels quantized/robotic */
  quantized?: boolean;
}

export const VOICE_MOTION_PROFILES: Record<VoiceMotionProfileId, VoiceMotionConfig> = {
  balanced: {
    id: 'balanced',
    label: 'Natural & Seimbang',
    summary: 'Tatapan hangat, kedipan natural, anggukan halus mengikuti intonasi suara.',
    blinkMinMs: 2800,
    blinkMaxMs: 4800,
    doubleBlinkChance: 0.16,
    gazeRangeX: 0.36,
    gazeRangeY: 0.15,
    saccadeIntervalSec: 1.9,
    breathSpeed: 1.0,
    breathAmpPx: 2.2,
    speakBouncePx: 3.4,
    speakTiltDeg: 1.9,
    energyScaleGain: 0.032,
    mouthGain: 1.0,
  },
  calm: {
    id: 'calm',
    label: 'Tenang & Anggun',
    summary: 'Kedipan lembut perlahan, bola mata tenang, ayunan tubuh halus.',
    blinkMinMs: 3800,
    blinkMaxMs: 6000,
    doubleBlinkChance: 0.08,
    gazeRangeX: 0.28,
    gazeRangeY: 0.12,
    saccadeIntervalSec: 2.8,
    breathSpeed: 0.72,
    breathAmpPx: 2.8,
    speakBouncePx: 2.1,
    speakTiltDeg: 1.6,
    energyScaleGain: 0.022,
    mouthGain: 0.88,
  },
  authoritative: {
    id: 'authoritative',
    label: 'Tegas & Berwibawa',
    summary: 'Postur mantap, kontak mata fokus stabil, anggukan terukur saat penekanan.',
    blinkMinMs: 3600,
    blinkMaxMs: 5600,
    doubleBlinkChance: 0.05,
    gazeRangeX: 0.22,
    gazeRangeY: 0.09,
    saccadeIntervalSec: 3.0,
    breathSpeed: 0.78,
    breathAmpPx: 1.7,
    speakBouncePx: 2.6,
    speakTiltDeg: 1.1,
    energyScaleGain: 0.028,
    mouthGain: 0.92,
  },
  analytical: {
    id: 'analytical',
    label: 'Analitis & Presisi',
    summary: 'Bola mata memindai seperti membaca chart, anggukan ritmis saat menjelaskan.',
    blinkMinMs: 2600,
    blinkMaxMs: 4400,
    doubleBlinkChance: 0.14,
    gazeRangeX: 0.4,
    gazeRangeY: 0.12,
    saccadeIntervalSec: 1.5,
    breathSpeed: 0.95,
    breathAmpPx: 1.9,
    speakBouncePx: 2.8,
    speakTiltDeg: 1.5,
    energyScaleGain: 0.027,
    mouthGain: 0.95,
  },
  energetic: {
    id: 'energetic',
    label: 'Energik & Ekspresif',
    summary: 'Kedipan lincah, mata ekspresif aktif, gerak tubuh dinamis sesuai tempo.',
    blinkMinMs: 2000,
    blinkMaxMs: 3600,
    doubleBlinkChance: 0.26,
    gazeRangeX: 0.44,
    gazeRangeY: 0.18,
    saccadeIntervalSec: 1.25,
    breathSpeed: 1.32,
    breathAmpPx: 3.0,
    speakBouncePx: 4.9,
    speakTiltDeg: 2.8,
    energyScaleGain: 0.045,
    mouthGain: 1.12,
  },
  whisper: {
    id: 'whisper',
    label: 'Bisikan & Lembut',
    summary: 'Postur condong dekat, kedipan lambat halus, gerak mulut lembut minimal.',
    blinkMinMs: 4200,
    blinkMaxMs: 6500,
    doubleBlinkChance: 0.06,
    gazeRangeX: 0.22,
    gazeRangeY: 0.11,
    saccadeIntervalSec: 3.1,
    breathSpeed: 0.65,
    breathAmpPx: 2.4,
    speakBouncePx: 1.3,
    speakTiltDeg: 1.8,
    energyScaleGain: 0.018,
    mouthGain: 0.62,
  },
  synthetic: {
    id: 'synthetic',
    label: 'Presisi Sintetik',
    summary: 'Pergerakan mata terfokus tajam & miring kepala ritmis presisi tinggi.',
    blinkMinMs: 3100,
    blinkMaxMs: 3500,
    doubleBlinkChance: 0.0,
    gazeRangeX: 0.34,
    gazeRangeY: 0.1,
    saccadeIntervalSec: 1.35,
    breathSpeed: 0.6,
    breathAmpPx: 1.0,
    speakBouncePx: 2.4,
    speakTiltDeg: 2.0,
    energyScaleGain: 0.025,
    mouthGain: 0.96,
    quantized: true,
  },
};

export interface EyeSocketRig {
  /** Center X in % of 1024x1024 portrait */
  cx: number;
  /** Center Y in % of 1024x1024 portrait */
  cy: number;
  /** Visible eye aperture width (%) for clipping iris & sclera */
  rx: number;
  /** Visible eye aperture height (%) for clipping iris & sclera */
  ry: number;
  /** Extracted real anime iris sprite URL */
  irisSrc: string;
  /** Extracted iris sprite square dimension (%) */
  irisSize: number;
  /** Blink overlay top/left/width/height (%) */
  blinkTop: number;
  blinkLeft: number;
  blinkWidth: number;
  blinkHeight: number;
}

export interface CharacterFaceRig {
  skinHex: string;
  lidSkinHex: string;
  scleraHex: string;
  lashHex: string;
  lipHex: string;
  innerMouthHex: string;
  tongueHex: string;
  hasTeethHint: boolean;
  isMaleMouth: boolean;
  leftEye: EyeSocketRig;
  rightEye: EyeSocketRig;
  /** Mouth overlay bounding box (%) — used for SVG lip-sync on non-viseme characters */
  mouth: {
    left: number;
    top: number;
    width: number;
    height: number;
  };
  /** Head pivot transform-origin Y (%) for natural head-nod/tilt */
  bodyPivotY: string;
}

export interface AiAnimeCharacter {
  id: string;
  name: string;
  role: string;
  gender: 'female' | 'male';
  description: string;
  avatarSrc: string;
  hasVisemes: boolean;
  recommendedVoiceId: string;
  accentLabel: string;
  defaultMotion: VoiceMotionProfileId;
  faceRig: CharacterFaceRig;
}

export const DEFAULT_AI_CHARACTER_ID = 'hana';

export const AI_ANIME_CHARACTERS: AiAnimeCharacter[] = [
  {
    id: 'hana',
    name: 'Hana',
    role: 'Analis Utama',
    gender: 'female',
    description: 'Mentor trading serba bisa dengan artikulasi hangat dan ekspresi natural.',
    avatarSrc: '/assets/anime/anime_hana_transparent.png',
    hasVisemes: true,
    recommendedVoiceId: 'tts-id',
    accentLabel: 'Natural',
    defaultMotion: 'balanced',
    faceRig: {
      skinHex: '#f9ddc5',
      lidSkinHex: '#fae5da',
      scleraHex: '#fcf9f4',
      lashHex: '#341c14',
      lipHex: '#d98878',
      innerMouthHex: '#8d3b37',
      tongueHex: '#e2817e',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 43.09,
        cy: 33.82,
        rx: 2.85,
        ry: 1.52,
        irisSrc: '/assets/anime/eyes/hana_left_iris.png',
        irisSize: 3.55,
        blinkLeft: 38.6,
        blinkTop: 30.9,
        blinkWidth: 8.6,
        blinkHeight: 4.9,
      },
      rightEye: {
        cx: 57.08,
        cy: 33.82,
        rx: 2.85,
        ry: 1.52,
        irisSrc: '/assets/anime/eyes/hana_right_iris.png',
        irisSize: 3.55,
        blinkLeft: 52.8,
        blinkTop: 30.9,
        blinkWidth: 8.6,
        blinkHeight: 4.9,
      },
      mouth: {
        left: 43.9453,
        top: 41.9922,
        width: 12.1094,
        height: 6.8359,
      },
      bodyPivotY: '82%',
    },
  },
  {
    id: 'rina',
    name: 'Rina',
    role: 'Analis Emas & FX',
    gender: 'female',
    description: 'Rambut perak rapi, gaya tenang dan fokus pada setup presisi tinggi.',
    avatarSrc: '/assets/anime/anime_rina_transparent.png',
    hasVisemes: false,
    recommendedVoiceId: 'amy',
    accentLabel: 'Tenang',
    defaultMotion: 'calm',
    faceRig: {
      skinHex: '#fce0ca',
      lidSkinHex: '#fde1cb',
      scleraHex: '#fcf8f0',
      lashHex: '#33150c',
      lipHex: '#df917f',
      innerMouthHex: '#8d3f3a',
      tongueHex: '#e88d88',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 43.64,
        cy: 30.58,
        rx: 2.58,
        ry: 1.38,
        irisSrc: '/assets/anime/eyes/rina_left_iris.png',
        irisSize: 3.3,
        blinkLeft: 39.4,
        blinkTop: 27.9,
        blinkWidth: 8.0,
        blinkHeight: 4.4,
      },
      rightEye: {
        cx: 56.33,
        cy: 30.58,
        rx: 2.58,
        ry: 1.38,
        irisSrc: '/assets/anime/eyes/rina_right_iris.png',
        irisSize: 3.3,
        blinkLeft: 52.6,
        blinkTop: 27.9,
        blinkWidth: 8.0,
        blinkHeight: 4.4,
      },
      mouth: {
        left: 43.8,
        top: 38.4,
        width: 12.4,
        height: 4.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'sora',
    name: 'Sora',
    role: 'Strategis SMC',
    gender: 'male',
    description: 'Mentor pria analitis untuk struktur pasar, order block, dan likuiditas.',
    avatarSrc: '/assets/anime/anime_sora_transparent.png',
    hasVisemes: false,
    recommendedVoiceId: 'noah',
    accentLabel: 'Tegas',
    defaultMotion: 'analytical',
    faceRig: {
      skinHex: '#fbd6b9',
      lidSkinHex: '#f6d0b2',
      scleraHex: '#fcfaf4',
      lashHex: '#1f1316',
      lipHex: '#c7836c',
      innerMouthHex: '#6f322f',
      tongueHex: '#b8625c',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 44.78,
        cy: 28.54,
        rx: 2.22,
        ry: 0.85,
        irisSrc: '/assets/anime/eyes/sora_left_iris.png',
        irisSize: 2.08,
        blinkLeft: 41.4,
        blinkTop: 26.8,
        blinkWidth: 6.4,
        blinkHeight: 2.9,
      },
      rightEye: {
        cx: 55.66,
        cy: 28.54,
        rx: 2.22,
        ry: 0.85,
        irisSrc: '/assets/anime/eyes/sora_right_iris.png',
        irisSize: 2.08,
        blinkLeft: 52.3,
        blinkTop: 26.8,
        blinkWidth: 6.4,
        blinkHeight: 2.9,
      },
      mouth: {
        left: 43.8,
        top: 37.65,
        width: 12.6,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'yuki',
    name: 'Yuki',
    role: 'Analis Kuantitatif',
    gender: 'female',
    description: 'Pendekatan berbasis data, probabilitas, dan manajemen risiko disiplin.',
    avatarSrc: '/assets/anime/anime_yuki_transparent.png',
    hasVisemes: false,
    recommendedVoiceId: 'emma',
    accentLabel: 'Cerdas',
    defaultMotion: 'analytical',
    faceRig: {
      skinHex: '#fce5d3',
      lidSkinHex: '#f8e6d8',
      scleraHex: '#fcf9f3',
      lashHex: '#3e2b1d',
      lipHex: '#d98c80',
      innerMouthHex: '#8d3b38',
      tongueHex: '#e38885',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 43.2,
        cy: 36.12,
        rx: 2.55,
        ry: 1.48,
        irisSrc: '/assets/anime/eyes/yuki_left_iris.png',
        irisSize: 3.52,
        blinkLeft: 39.4,
        blinkTop: 33.8,
        blinkWidth: 7.4,
        blinkHeight: 4.3,
      },
      rightEye: {
        cx: 56.85,
        cy: 36.12,
        rx: 2.55,
        ry: 1.48,
        irisSrc: '/assets/anime/eyes/yuki_right_iris.png',
        irisSize: 3.52,
        blinkLeft: 53.2,
        blinkTop: 33.8,
        blinkWidth: 7.4,
        blinkHeight: 4.3,
      },
      mouth: {
        left: 44.0,
        top: 44.9,
        width: 12.2,
        height: 4.0,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'kenji',
    name: 'Kenji',
    role: 'Mentor Makro Senior',
    gender: 'male',
    description: 'Strategis senior berwibawa untuk tren besar dan berita ekonomi global.',
    avatarSrc: '/assets/anime/anime_kenji_transparent.png',
    hasVisemes: false,
    recommendedVoiceId: 'david',
    accentLabel: 'Senior',
    defaultMotion: 'authoritative',
    faceRig: {
      skinHex: '#f9dbc3',
      lidSkinHex: '#e9ccba',
      scleraHex: '#fbf9f6',
      lashHex: '#2a1a14',
      lipHex: '#bc8572',
      innerMouthHex: '#632e2c',
      tongueHex: '#ac5e59',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 45.78,
        cy: 23.22,
        rx: 1.62,
        ry: 0.56,
        irisSrc: '/assets/anime/eyes/kenji_left_iris.png',
        irisSize: 1.52,
        blinkLeft: 43.2,
        blinkTop: 21.8,
        blinkWidth: 4.8,
        blinkHeight: 2.15,
      },
      rightEye: {
        cx: 54.48,
        cy: 23.22,
        rx: 1.62,
        ry: 0.56,
        irisSrc: '/assets/anime/eyes/kenji_right_iris.png',
        irisSize: 1.52,
        blinkLeft: 52.0,
        blinkTop: 21.8,
        blinkWidth: 4.8,
        blinkHeight: 2.15,
      },
      mouth: {
        left: 45.4,
        top: 30.0,
        width: 9.4,
        height: 3.3,
      },
      bodyPivotY: '88%',
    },
  },
  {
    id: 'mika',
    name: 'Mika',
    role: 'Pelatih Scalping',
    gender: 'female',
    description: 'Energik, ramah, dan cepat merangkum momentum timeframe kecil.',
    avatarSrc: '/assets/anime/anime_mika_transparent.png',
    hasVisemes: false,
    recommendedVoiceId: 'lily',
    accentLabel: 'Energik',
    defaultMotion: 'energetic',
    faceRig: {
      skinHex: '#ffe5ce',
      lidSkinHex: '#ffebd8',
      scleraHex: '#fefbf5',
      lashHex: '#4e2210',
      lipHex: '#df8572',
      innerMouthHex: '#973c37',
      tongueHex: '#ee8d86',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 44.38,
        cy: 27.28,
        rx: 2.48,
        ry: 1.48,
        irisSrc: '/assets/anime/eyes/mika_left_iris.png',
        irisSize: 3.38,
        blinkLeft: 40.7,
        blinkTop: 24.7,
        blinkWidth: 7.2,
        blinkHeight: 4.6,
      },
      rightEye: {
        cx: 55.88,
        cy: 27.28,
        rx: 2.48,
        ry: 1.48,
        irisSrc: '/assets/anime/eyes/mika_right_iris.png',
        irisSize: 3.38,
        blinkLeft: 52.3,
        blinkTop: 24.7,
        blinkWidth: 7.2,
        blinkHeight: 4.6,
      },
      mouth: {
        left: 44.0,
        top: 34.0,
        width: 11.4,
        height: 3.7,
      },
      bodyPivotY: '88%',
    },
  },
];

const CHARACTER_BY_ID = new Map(AI_ANIME_CHARACTERS.map((c) => [c.id, c]));

export function resolveAiCharacter(characterId?: string | null): AiAnimeCharacter {
  const clean = typeof characterId === 'string' ? characterId.trim().toLowerCase() : '';
  return CHARACTER_BY_ID.get(clean) || AI_ANIME_CHARACTERS[0];
}

// Explicit voice-to-character & motion assignments for curated personality alignment
const EXPLICIT_VOICE_MAP: Record<string, { charId: string; motion: VoiceMotionProfileId }> = {
  // Primary Language Voices
  'tts-id': { charId: 'hana', motion: 'balanced' },
  'tts-en': { charId: 'hana', motion: 'balanced' },
  'tts-ja': { charId: 'rina', motion: 'calm' },
  'tts-ko': { charId: 'rina', motion: 'calm' },
  'tts-zhcn': { charId: 'yuki', motion: 'analytical' },
  'tts-zhtw': { charId: 'rina', motion: 'calm' },
  'tts-th': { charId: 'mika', motion: 'calm' },
  'tts-vi': { charId: 'mika', motion: 'energetic' },
  'tts-hi': { charId: 'mika', motion: 'energetic' },
  'tts-ar': { charId: 'kenji', motion: 'authoritative' },
  'tts-he': { charId: 'kenji', motion: 'authoritative' },
  'tts-tr': { charId: 'mika', motion: 'balanced' },
  'tts-ru': { charId: 'yuki', motion: 'authoritative' },
  'tts-uk': { charId: 'hana', motion: 'balanced' },
  'tts-de': { charId: 'yuki', motion: 'analytical' },
  'tts-fr': { charId: 'rina', motion: 'calm' },
  'tts-es': { charId: 'mika', motion: 'energetic' },
  'tts-it': { charId: 'hana', motion: 'energetic' },
  'tts-pt': { charId: 'mika', motion: 'energetic' },
  'tts-nl': { charId: 'yuki', motion: 'balanced' },
  'tts-pl': { charId: 'yuki', motion: 'analytical' },
  'tts-cs': { charId: 'yuki', motion: 'analytical' },
  'tts-da': { charId: 'rina', motion: 'calm' },
  'tts-fi': { charId: 'yuki', motion: 'calm' },
  'tts-el': { charId: 'hana', motion: 'balanced' },
  'tts-hu': { charId: 'hana', motion: 'balanced' },
  'tts-no': { charId: 'rina', motion: 'calm' },
  'tts-ro': { charId: 'mika', motion: 'balanced' },
  'tts-sv': { charId: 'yuki', motion: 'analytical' },

  // Key Global Female
  amy: { charId: 'rina', motion: 'calm' },
  emma: { charId: 'yuki', motion: 'analytical' },
  sophia: { charId: 'rina', motion: 'authoritative' },
  sophie: { charId: 'rina', motion: 'calm' },
  olivia: { charId: 'mika', motion: 'energetic' },
  lily: { charId: 'mika', motion: 'energetic' },
  mia: { charId: 'mika', motion: 'energetic' },
  grace: { charId: 'rina', motion: 'calm' },
  hannah: { charId: 'hana', motion: 'balanced' },
  isabella: { charId: 'hana', motion: 'balanced' },
  jennifer: { charId: 'hana', motion: 'balanced' },
  beatrice: { charId: 'yuki', motion: 'analytical' },
  camila: { charId: 'mika', motion: 'energetic' },
  casey: { charId: 'mika', motion: 'energetic' },
  ella: { charId: 'mika', motion: 'balanced' },
  evie: { charId: 'rina', motion: 'calm' },
  freya: { charId: 'mika', motion: 'energetic' },
  isla: { charId: 'rina', motion: 'calm' },
  ivy: { charId: 'mika', motion: 'energetic' },
  julie: { charId: 'yuki', motion: 'balanced' },
  katrina: { charId: 'yuki', motion: 'analytical' },
  layla: { charId: 'mika', motion: 'energetic' },
  phoebe: { charId: 'mika', motion: 'energetic' },
  sally: { charId: 'yuki', motion: 'balanced' },
  xena: { charId: 'mika', motion: 'authoritative' },

  // Key Global Male
  noah: { charId: 'sora', motion: 'analytical' },
  ethan: { charId: 'sora', motion: 'energetic' },
  leo: { charId: 'sora', motion: 'energetic' },
  dylan: { charId: 'sora', motion: 'balanced' },
  david: { charId: 'kenji', motion: 'authoritative' },
  james: { charId: 'kenji', motion: 'authoritative' },
  victor: { charId: 'kenji', motion: 'authoritative' },
  william: { charId: 'kenji', motion: 'authoritative' },
  henry: { charId: 'kenji', motion: 'calm' },
  arthur: { charId: 'kenji', motion: 'authoritative' },
  marcus: { charId: 'kenji', motion: 'authoritative' },
  michael: { charId: 'kenji', motion: 'analytical' },
  thomas: { charId: 'kenji', motion: 'authoritative' },
  john: { charId: 'kenji', motion: 'authoritative' },
  paul: { charId: 'kenji', motion: 'balanced' },
  owen: { charId: 'sora', motion: 'calm' },
  charlie: { charId: 'sora', motion: 'energetic' },
  eric: { charId: 'sora', motion: 'analytical' },
  freddie: { charId: 'sora', motion: 'energetic' },
  jackson: { charId: 'sora', motion: 'energetic' },
  jacob: { charId: 'sora', motion: 'balanced' },
  joey: { charId: 'sora', motion: 'energetic' },
  justin: { charId: 'sora', motion: 'energetic' },
  kevin: { charId: 'sora', motion: 'analytical' },
  matthew: { charId: 'sora', motion: 'balanced' },
  max: { charId: 'sora', motion: 'energetic' },
  quincy: { charId: 'sora', motion: 'analytical' },
  sam: { charId: 'kenji', motion: 'calm' },
  scott: { charId: 'sora', motion: 'authoritative' },
  theo: { charId: 'sora', motion: 'calm' },

  // Studio & Special Effects
  'tts-adult-female--1-american-english-truvoice': { charId: 'yuki', motion: 'authoritative' },
  'tts-adult-female--2-american-english-truvoice': { charId: 'rina', motion: 'calm' },
  'tts-adult-male--1-american-english-truvoice': { charId: 'kenji', motion: 'authoritative' },
  'tts-adult-male--2-american-english-truvoice': { charId: 'sora', motion: 'balanced' },
  'tts-adult-male--3-american-english-truvoice': { charId: 'kenji', motion: 'authoritative' },
  'tts-adult-male--4-american-english-truvoice': { charId: 'sora', motion: 'calm' },
  'tts-adult-male--5-american-english-truvoice': { charId: 'sora', motion: 'energetic' },
  'tts-adult-male--6-american-english-truvoice': { charId: 'kenji', motion: 'authoritative' },
  'tts-adult-male--7-american-english-truvoice': { charId: 'kenji', motion: 'analytical' },
  'tts-adult-male--8-american-english-truvoice': { charId: 'sora', motion: 'energetic' },
  'tts-female-whisper': { charId: 'rina', motion: 'whisper' },
  'tts-male-whisper': { charId: 'sora', motion: 'whisper' },
  'tts-mary': { charId: 'hana', motion: 'balanced' },
  'tts-mary-for-telephone': { charId: 'yuki', motion: 'analytical' },
  'tts-mary-in-hall': { charId: 'rina', motion: 'calm' },
  'tts-mary-in-space': { charId: 'rina', motion: 'whisper' },
  'tts-mary-in-stadium': { charId: 'mika', motion: 'energetic' },
  'tts-mike': { charId: 'sora', motion: 'balanced' },
  'tts-mike-for-telephone': { charId: 'sora', motion: 'analytical' },
  'tts-mike-in-hall': { charId: 'kenji', motion: 'calm' },
  'tts-mike-in-space': { charId: 'kenji', motion: 'whisper' },
  'tts-mike-in-stadium': { charId: 'sora', motion: 'energetic' },
  'tts-robosoft-one': { charId: 'yuki', motion: 'synthetic' },
  'tts-robosoft-two': { charId: 'sora', motion: 'synthetic' },
  'tts-robosoft-three': { charId: 'yuki', motion: 'synthetic' },
  'tts-robosoft-four': { charId: 'sora', motion: 'synthetic' },
  'tts-robosoft-five': { charId: 'yuki', motion: 'synthetic' },
  'tts-robosoft-six': { charId: 'kenji', motion: 'synthetic' },
  'tts-sam': { charId: 'kenji', motion: 'authoritative' },
};

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const ASIA_FEMALE_ORDER = ['rina', 'yuki', 'mika', 'hana'] as const;
const ASIA_MALE_ORDER = ['sora', 'kenji'] as const;
const FEMALE_MOTIONS: VoiceMotionProfileId[] = ['calm', 'analytical', 'energetic', 'balanced'];
const MALE_MOTIONS: VoiceMotionProfileId[] = ['analytical', 'authoritative', 'calm', 'energetic'];

export interface VoiceCharacterBundle {
  voice: TtsVoiceOption;
  character: AiAnimeCharacter;
  motion: VoiceMotionConfig;
}

/**
 * Resolves the unified Character + Motion Profile paired with any of the 135 voices.
 * Every voice maps deterministically to a distinct matching mentor persona.
 */
export function resolveVoiceCharacterBundle(voiceId?: string | null): VoiceCharacterBundle {
  const voice = resolveTtsVoice(voiceId);
  const explicit = EXPLICIT_VOICE_MAP[voice.id];
  if (explicit) {
    const character = resolveAiCharacter(explicit.charId);
    return {
      voice,
      character,
      motion: VOICE_MOTION_PROFILES[explicit.motion],
    };
  }

  const h = stableHash(voice.id);
  if (voice.gender === 'male') {
    const charId = ASIA_MALE_ORDER[h % ASIA_MALE_ORDER.length];
    const character = resolveAiCharacter(charId);
    const motionId =
      charId === 'kenji'
        ? (h % 2 === 0 ? 'authoritative' : 'calm')
        : MALE_MOTIONS[h % MALE_MOTIONS.length];
    return { voice, character, motion: VOICE_MOTION_PROFILES[motionId] };
  }

  if (voice.gender === 'neutral') {
    const charId = h % 2 === 0 ? 'yuki' : 'sora';
    return {
      voice,
      character: resolveAiCharacter(charId),
      motion: VOICE_MOTION_PROFILES.synthetic,
    };
  }

  const charId = ASIA_FEMALE_ORDER[h % ASIA_FEMALE_ORDER.length];
  const character = resolveAiCharacter(charId);
  const motionId =
    charId === 'rina'
      ? 'calm'
      : charId === 'yuki'
      ? 'analytical'
      : charId === 'mika'
      ? 'energetic'
      : FEMALE_MOTIONS[h % FEMALE_MOTIONS.length];
  return { voice, character, motion: VOICE_MOTION_PROFILES[motionId] };
}

export function resolveCharacterForVoice(voiceId?: string | null): AiAnimeCharacter {
  return resolveVoiceCharacterBundle(voiceId).character;
}

export function resolveMotionForVoice(voiceId?: string | null): VoiceMotionConfig {
  return resolveVoiceCharacterBundle(voiceId).motion;
}

export function getVoiceCountByCharacter(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const c of AI_ANIME_CHARACTERS) counts[c.id] = 0;
  for (const v of ALL_TTS_VOICES) {
    const char = resolveCharacterForVoice(v.id);
    counts[char.id] = (counts[char.id] || 0) + 1;
  }
  return counts;
}
