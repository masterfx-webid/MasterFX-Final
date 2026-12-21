/**
 * Unified catalog of anime AI mentor characters, transparent portrait rigs,
 * skin-safe hair/outfit/iris visual palettes, voice-matched personality/motion profiles,
 * and unique 1-to-1 character assignments for all 135 TTS voices.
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

export type BaseCharacterId =
  | 'hana'
  | 'rina'
  | 'sora'
  | 'yuki'
  | 'kenji'
  | 'mika'
  | 'amina'
  | 'ananya'
  | 'minjun'
  | 'marco'
  | 'chloe'
  | 'mei'
  | 'linh'
  | 'greta'
  | 'camille'
  | 'marek'
  | 'noa'
  | 'selin'
  | 'anya'
  | 'olena'
  | 'sofia'
  | 'bianca'
  | 'lotte'
  | 'tereza'
  | 'astrid'
  | 'aino'
  | 'eleni'
  | 'klara'
  | 'ingrid'
  | 'ilinca'
  | 'maja'
  | 'claire'
  | 'raymond'
  | 'damien'
  | 'adrian'
  | 'roman'
  | 'julian'
  | 'caleb'
  | 'grant'
  | 'nolan'
  | 'gavin'
  | 'vesper'
  | 'shade'
  | 'mary'
  | 'celine'
  | 'tessa'
  | 'aurora'
  | 'veronica'
  | 'mike'
  | 'darius'
  | 'cyrus'
  | 'orion'
  | 'robo_sleek'
  | 'robo_titan';

export type CharacterThemeKind =
  | 'country'
  | 'robot'
  | 'broadcast'
  | 'whisper'
  | 'asia'
  | 'global';

export type CharacterPinStyle =
  | 'flag_h'
  | 'flag_v'
  | 'flag_circle'
  | 'robot'
  | 'comms'
  | 'space'
  | 'stadium'
  | 'hall'
  | 'whisper'
  | 'retro'
  | 'asia'
  | 'none';

export interface CharacterVisualPalette {
  id: string;
  label: string;
  hairHex?: string;
  hairBlend?: 'color' | 'multiply' | 'soft-light' | 'hard-light';
  hairOpacity?: number;
  outfitHex?: string;
  outfitBlend?: 'color' | 'multiply' | 'soft-light' | 'hard-light';
  outfitOpacity?: number;
  irisFilter?: string;
  /** Subtle overall tone filter (e.g., sleek hue-shifted LED tint for robots, vintage tone for retro) */
  baseFilter?: string;
  /** Soft blush/makeup accent hex for cheeks */
  makeupBlushHex?: string;
  /** Primary & secondary cultural/robot accent colors for lapel pin, LED aura */
  accentHex?: string;
  secondaryHex?: string;
  tertiaryHex?: string;
  pinStyle?: CharacterPinStyle;
  swatchHex: string;
}

export interface AiAnimeCharacter {
  id: string;
  baseId: BaseCharacterId;
  name: string;
  role: string;
  gender: 'female' | 'male' | 'robot';
  /** True when the portrait artwork is a genuine futuristic android/mecha robot (uses LED blink & equalizer mouth) */
  isRobot?: boolean;
  /** Native base LED color matching the un-filtered robot portrait artwork */
  robotLedHex?: string;
  /** Digital LED mouth animation style for robot characters */
  robotMouthStyle?: 'waveform' | 'equalizer';
  /** Short origin / culture / theme label */
  originLabel: string;
  themeKind: CharacterThemeKind;
  description: string;
  avatarSrc: string;
  hairMaskSrc: string;
  outfitMaskSrc: string;
  hasVisemes: boolean;
  recommendedVoiceId: string;
  accentLabel: string;
  defaultMotion: VoiceMotionProfileId;
  palette?: CharacterVisualPalette;
  faceRig: CharacterFaceRig;
}

export const DEFAULT_AI_CHARACTER_ID = 'hana';

export const AI_ANIME_CHARACTERS: AiAnimeCharacter[] = [
  {
    id: 'hana',
    baseId: 'hana',
    name: 'Hana',
    role: 'Analis Utama',
    gender: 'female',
    originLabel: 'Indonesia',
    themeKind: 'country',
    description: 'Mentor trading serba bisa dengan artikulasi hangat dan ekspresi natural.',
    avatarSrc: '/assets/anime/anime_hana_transparent.png',
    hairMaskSrc: '/assets/anime/masks/hana_hair_mask.png',
    outfitMaskSrc: '/assets/anime/masks/hana_outfit_mask.png',
    hasVisemes: true,
    recommendedVoiceId: 'tts-id',
    accentLabel: 'Natural',
    defaultMotion: 'balanced',
    faceRig: {
      skinHex: '#fbdfc7',
      lidSkinHex: '#f8ddc6',
      scleraHex: '#fcf9f4',
      lashHex: '#341c14',
      lipHex: '#d98878',
      innerMouthHex: '#8d3b37',
      tongueHex: '#e2817e',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 43.09,
        cy: 33.62,
        rx: 3.05,
        ry: 1.85,
        irisSrc: '/assets/anime/eyes/hana_left_iris.png',
        irisSize: 3.7,
        blinkLeft: 38.6,
        blinkTop: 30.8,
        blinkWidth: 8.8,
        blinkHeight: 5.2,
      },
      rightEye: {
        cx: 57.08,
        cy: 33.62,
        rx: 3.05,
        ry: 1.85,
        irisSrc: '/assets/anime/eyes/hana_right_iris.png',
        irisSize: 3.7,
        blinkLeft: 52.8,
        blinkTop: 30.8,
        blinkWidth: 8.8,
        blinkHeight: 5.2,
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
    baseId: 'rina',
    name: 'Rina',
    role: 'Analis Emas & FX',
    gender: 'female',
    originLabel: 'Jepang',
    themeKind: 'country',
    description: 'Rambut perak rapi, gaya tenang dan fokus pada setup presisi tinggi.',
    avatarSrc: '/assets/anime/anime_rina_transparent.png',
    hairMaskSrc: '/assets/anime/masks/rina_hair_mask.png',
    outfitMaskSrc: '/assets/anime/masks/rina_outfit_mask.png',
    hasVisemes: false,
    recommendedVoiceId: 'tts-ja',
    accentLabel: 'Tenang',
    defaultMotion: 'calm',
    faceRig: {
      skinHex: '#fbdcc5',
      lidSkinHex: '#fde0cb',
      scleraHex: '#fcf8f0',
      lashHex: '#3c2017',
      lipHex: '#df917f',
      innerMouthHex: '#92423d',
      tongueHex: '#ea918b',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 43.42,
        cy: 30.38,
        rx: 2.95,
        ry: 1.62,
        irisSrc: '/assets/anime/eyes/rina_left_iris.png',
        irisSize: 3.52,
        blinkLeft: 39.2,
        blinkTop: 27.9,
        blinkWidth: 8.4,
        blinkHeight: 4.8,
      },
      rightEye: {
        cx: 56.55,
        cy: 30.38,
        rx: 2.95,
        ry: 1.62,
        irisSrc: '/assets/anime/eyes/rina_right_iris.png',
        irisSize: 3.52,
        blinkLeft: 52.4,
        blinkTop: 27.9,
        blinkWidth: 8.4,
        blinkHeight: 4.8,
      },
      mouth: {
        left: 44.1,
        top: 38.45,
        width: 11.2,
        height: 3.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'sora',
    baseId: 'sora',
    name: 'Sora',
    role: 'Strategis SMC',
    gender: 'male',
    originLabel: 'Global',
    themeKind: 'global',
    description: 'Mentor pria analitis untuk struktur pasar, order block, dan likuiditas.',
    avatarSrc: '/assets/anime/anime_sora_transparent.png',
    hairMaskSrc: '/assets/anime/masks/sora_hair_mask.png',
    outfitMaskSrc: '/assets/anime/masks/sora_outfit_mask.png',
    hasVisemes: false,
    recommendedVoiceId: 'noah',
    accentLabel: 'Tegas',
    defaultMotion: 'analytical',
    faceRig: {
      skinHex: '#fad5b7',
      lidSkinHex: '#f6d1b3',
      scleraHex: '#fcfaf4',
      lashHex: '#251718',
      lipHex: '#c7836c',
      innerMouthHex: '#733532',
      tongueHex: '#bd6760',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 45.02,
        cy: 28.45,
        rx: 2.65,
        ry: 1.05,
        irisSrc: '/assets/anime/eyes/sora_left_iris.png',
        irisSize: 2.15,
        blinkLeft: 41.3,
        blinkTop: 26.8,
        blinkWidth: 6.9,
        blinkHeight: 3.2,
      },
      rightEye: {
        cx: 55.4,
        cy: 28.45,
        rx: 2.65,
        ry: 1.05,
        irisSrc: '/assets/anime/eyes/sora_right_iris.png',
        irisSize: 2.15,
        blinkLeft: 52.1,
        blinkTop: 26.8,
        blinkWidth: 6.9,
        blinkHeight: 3.2,
      },
      mouth: {
        left: 44.8,
        top: 37.85,
        width: 11.0,
        height: 2.95,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'yuki',
    baseId: 'yuki',
    name: 'Yuki',
    role: 'Analis Kuantitatif',
    gender: 'female',
    originLabel: 'Mandarin',
    themeKind: 'country',
    description: 'Pendekatan berbasis data, probabilitas, dan manajemen risiko disiplin.',
    avatarSrc: '/assets/anime/anime_yuki_transparent.png',
    hairMaskSrc: '/assets/anime/masks/yuki_hair_mask.png',
    outfitMaskSrc: '/assets/anime/masks/yuki_outfit_mask.png',
    hasVisemes: false,
    recommendedVoiceId: 'tts-zhcn',
    accentLabel: 'Cerdas',
    defaultMotion: 'analytical',
    faceRig: {
      skinHex: '#fce5d3',
      lidSkinHex: '#f8e2d0',
      scleraHex: '#fcf9f3',
      lashHex: '#3e2b1d',
      lipHex: '#d98c80',
      innerMouthHex: '#92403c',
      tongueHex: '#e68c88',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 43.2,
        cy: 35.65,
        rx: 3.1,
        ry: 2.1,
        irisSrc: '/assets/anime/eyes/yuki_left_iris.png',
        irisSize: 3.9,
        blinkLeft: 39.2,
        blinkTop: 33.4,
        blinkWidth: 7.9,
        blinkHeight: 4.8,
      },
      rightEye: {
        cx: 56.85,
        cy: 35.65,
        rx: 3.1,
        ry: 2.1,
        irisSrc: '/assets/anime/eyes/yuki_right_iris.png',
        irisSize: 3.9,
        blinkLeft: 53.0,
        blinkTop: 33.4,
        blinkWidth: 7.9,
        blinkHeight: 4.8,
      },
      mouth: {
        left: 44.7,
        top: 44.85,
        width: 11.2,
        height: 3.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'kenji',
    baseId: 'kenji',
    name: 'Kenji',
    role: 'Mentor Makro Senior',
    gender: 'male',
    originLabel: 'Global',
    themeKind: 'global',
    description: 'Strategis senior berwibawa untuk tren besar dan berita ekonomi global.',
    avatarSrc: '/assets/anime/anime_kenji_transparent.png',
    hairMaskSrc: '/assets/anime/masks/kenji_hair_mask.png',
    outfitMaskSrc: '/assets/anime/masks/kenji_outfit_mask.png',
    hasVisemes: false,
    recommendedVoiceId: 'david',
    accentLabel: 'Senior',
    defaultMotion: 'authoritative',
    faceRig: {
      skinHex: '#f4d3ba',
      lidSkinHex: '#f5d7bf',
      scleraHex: '#fbf9f6',
      lashHex: '#2a1a14',
      lipHex: '#bc8572',
      innerMouthHex: '#6a3230',
      tongueHex: '#b2645e',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 46.1,
        cy: 23.15,
        rx: 1.98,
        ry: 0.78,
        irisSrc: '/assets/anime/eyes/kenji_left_iris.png',
        irisSize: 1.76,
        blinkLeft: 43.3,
        blinkTop: 21.8,
        blinkWidth: 5.1,
        blinkHeight: 2.35,
      },
      rightEye: {
        cx: 54.15,
        cy: 23.15,
        rx: 1.98,
        ry: 0.78,
        irisSrc: '/assets/anime/eyes/kenji_right_iris.png',
        irisSize: 1.76,
        blinkLeft: 51.7,
        blinkTop: 21.8,
        blinkWidth: 5.1,
        blinkHeight: 2.35,
      },
      mouth: {
        left: 45.4,
        top: 30.15,
        width: 9.0,
        height: 2.75,
      },
      bodyPivotY: '88%',
    },
  },
  {
    id: 'mika',
    baseId: 'mika',
    name: 'Mika',
    role: 'Pelatih Scalping',
    gender: 'female',
    originLabel: 'Thailand',
    themeKind: 'country',
    description: 'Energik, ramah, dan cepat merangkum momentum timeframe kecil.',
    avatarSrc: '/assets/anime/anime_mika_transparent.png',
    hairMaskSrc: '/assets/anime/masks/mika_hair_mask.png',
    outfitMaskSrc: '/assets/anime/masks/mika_outfit_mask.png',
    hasVisemes: false,
    recommendedVoiceId: 'tts-th',
    accentLabel: 'Energik',
    defaultMotion: 'energetic',
    faceRig: {
      skinHex: '#fee4ce',
      lidSkinHex: '#fee4cd',
      scleraHex: '#fefbf5',
      lashHex: '#4e2210',
      lipHex: '#df8572',
      innerMouthHex: '#9c403a',
      tongueHex: '#ee918a',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 44.15,
        cy: 26.85,
        rx: 2.95,
        ry: 1.95,
        irisSrc: '/assets/anime/eyes/mika_left_iris.png',
        irisSize: 3.55,
        blinkLeft: 40.5,
        blinkTop: 24.4,
        blinkWidth: 7.5,
        blinkHeight: 4.9,
      },
      rightEye: {
        cx: 56.1,
        cy: 26.85,
        rx: 2.95,
        ry: 1.95,
        irisSrc: '/assets/anime/eyes/mika_right_iris.png',
        irisSize: 3.55,
        blinkLeft: 52.3,
        blinkTop: 24.4,
        blinkWidth: 7.5,
        blinkHeight: 4.9,
      },
      mouth: {
        left: 45.3,
        top: 34.4,
        width: 10.3,
        height: 3.0,
      },
      bodyPivotY: '88%',
    },
  },
  {
    id: 'amina',
    baseId: 'amina',
    name: 'Amina',
    role: 'Strategis SMC AR',
    gender: 'female',
    originLabel: 'Arab',
    themeKind: 'country',
    description: 'Berhijab sutra zamrud elegan dengan blazer krem dan gaya analisis berwibawa.',
    avatarSrc: '/assets/anime/anime_amina_transparent.png',
    hairMaskSrc: '/assets/anime/masks/amina_hair_mask.png',
    outfitMaskSrc: '/assets/anime/masks/amina_outfit_mask.png',
    hasVisemes: false,
    recommendedVoiceId: 'tts-ar',
    accentLabel: 'Elegan',
    defaultMotion: 'authoritative',
    faceRig: {
      skinHex: '#e3b084',
      lidSkinHex: '#e1ab80',
      scleraHex: '#fcf8f2',
      lashHex: '#2f1a14',
      lipHex: '#c16e5e',
      innerMouthHex: '#7d3430',
      tongueHex: '#cf746e',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 43.0,
        cy: 37.2,
        rx: 3.1,
        ry: 1.7,
        irisSrc: '',
        irisSize: 3.4,
        blinkLeft: 38.0,
        blinkTop: 35.0,
        blinkWidth: 9.8,
        blinkHeight: 4.8,
      },
      rightEye: {
        cx: 57.2,
        cy: 37.2,
        rx: 3.1,
        ry: 1.7,
        irisSrc: '',
        irisSize: 3.4,
        blinkLeft: 52.4,
        blinkTop: 35.0,
        blinkWidth: 9.8,
        blinkHeight: 4.8,
      },
      mouth: {
        left: 44.2,
        top: 48.0,
        width: 12.2,
        height: 4.0,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'ananya',
    baseId: 'ananya',
    name: 'Ananya',
    role: 'Strategis Volatilitas HI',
    gender: 'female',
    originLabel: 'India',
    themeKind: 'country',
    description: 'Penampilan khas Asia Selatan dengan bindi emas, anting jhumka, dan blazer safron.',
    avatarSrc: '/assets/anime/anime_ananya_transparent.png',
    hairMaskSrc: '/assets/anime/masks/ananya_hair_mask.png',
    outfitMaskSrc: '/assets/anime/masks/ananya_outfit_mask.png',
    hasVisemes: false,
    recommendedVoiceId: 'tts-hi',
    accentLabel: 'Ekspresif',
    defaultMotion: 'energetic',
    faceRig: {
      skinHex: '#d3926d',
      lidSkinHex: '#d1926e',
      scleraHex: '#fcf8f2',
      lashHex: '#2d1610',
      lipHex: '#c66f5a',
      innerMouthHex: '#762e29',
      tongueHex: '#cf6f68',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.3,
        cy: 33.8,
        rx: 3.2,
        ry: 1.8,
        irisSrc: '',
        irisSize: 3.5,
        blinkLeft: 36.8,
        blinkTop: 31.3,
        blinkWidth: 10.6,
        blinkHeight: 5.0,
      },
      rightEye: {
        cx: 57.5,
        cy: 33.8,
        rx: 3.2,
        ry: 1.8,
        irisSrc: '',
        irisSize: 3.5,
        blinkLeft: 52.2,
        blinkTop: 31.3,
        blinkWidth: 10.6,
        blinkHeight: 5.0,
      },
      mouth: {
        left: 44.2,
        top: 45.2,
        width: 12.2,
        height: 4.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'minjun',
    baseId: 'minjun',
    name: 'Minjun',
    role: 'Analis Sinyal KR',
    gender: 'male',
    originLabel: 'Korea Selatan',
    themeKind: 'country',
    description: 'Gaya modern Seoul dengan kacamata bulat tipis, rompi rajut, dan blazer navy.',
    avatarSrc: '/assets/anime/anime_minjun_transparent.png',
    hairMaskSrc: '/assets/anime/masks/minjun_hair_mask.png',
    outfitMaskSrc: '/assets/anime/masks/minjun_outfit_mask.png',
    hasVisemes: false,
    recommendedVoiceId: 'tts-ko',
    accentLabel: 'Presisi',
    defaultMotion: 'balanced',
    faceRig: {
      skinHex: '#f8dcc6',
      lidSkinHex: '#f7ddc6',
      scleraHex: '#fcf9f5',
      lashHex: '#2a1d19',
      lipHex: '#c48d7e',
      innerMouthHex: '#733834',
      tongueHex: '#bf6c65',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 42.8,
        cy: 36.6,
        rx: 2.8,
        ry: 1.35,
        irisSrc: '',
        irisSize: 2.6,
        blinkLeft: 38.6,
        blinkTop: 34.4,
        blinkWidth: 8.6,
        blinkHeight: 4.4,
      },
      rightEye: {
        cx: 57.0,
        cy: 36.6,
        rx: 2.8,
        ry: 1.35,
        irisSrc: '',
        irisSize: 2.6,
        blinkLeft: 52.8,
        blinkTop: 34.4,
        blinkWidth: 8.6,
        blinkHeight: 4.4,
      },
      mouth: {
        left: 44.2,
        top: 47.0,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'marco',
    baseId: 'marco',
    name: 'Marco',
    role: 'Mentor Elegan IT',
    gender: 'male',
    originLabel: 'Italia',
    themeKind: 'country',
    description: 'Mentor matang Eropa berjanggut rapi dengan jas tweed zaitun dan saputangan merah.',
    avatarSrc: '/assets/anime/anime_marco_transparent.png',
    hairMaskSrc: '/assets/anime/masks/marco_hair_mask.png',
    outfitMaskSrc: '/assets/anime/masks/marco_outfit_mask.png',
    hasVisemes: false,
    recommendedVoiceId: 'tts-it',
    accentLabel: 'Klasik',
    defaultMotion: 'authoritative',
    faceRig: {
      skinHex: '#d29262',
      lidSkinHex: '#d19165',
      scleraHex: '#fcf8f2',
      lashHex: '#2a1c15',
      lipHex: '#a96847',
      innerMouthHex: '#632a24',
      tongueHex: '#a85a50',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 43.1,
        cy: 34.4,
        rx: 2.7,
        ry: 1.2,
        irisSrc: '',
        irisSize: 2.4,
        blinkLeft: 39.2,
        blinkTop: 32.5,
        blinkWidth: 8.0,
        blinkHeight: 3.8,
      },
      rightEye: {
        cx: 56.8,
        cy: 34.4,
        rx: 2.7,
        ry: 1.2,
        irisSrc: '',
        irisSize: 2.4,
        blinkLeft: 52.8,
        blinkTop: 32.5,
        blinkWidth: 8.0,
        blinkHeight: 3.8,
      },
      mouth: {
        left: 44.0,
        top: 44.8,
        width: 12.4,
        height: 3.6,
      },
      bodyPivotY: '86%',
    },
  },
  {
    id: 'chloe',
    baseId: 'chloe',
    name: 'Chloe',
    role: 'Analis Global EN',
    gender: 'female',
    originLabel: 'Inggris / Global',
    themeKind: 'country',
    description: 'Sanggul rendah pirang madu elegan dengan blazer royal navy, pita burgundy, dan anting mutiara.',
    avatarSrc: '/assets/anime/anime_chloe_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-en',
    accentLabel: 'Analitis',
    defaultMotion: 'analytical',
    faceRig: {
      skinHex: '#f9d2b9',
      lidSkinHex: '#f5ccb2',
      scleraHex: '#fcf9f5',
      lashHex: '#3a2a20',
      lipHex: '#c07368',
      innerMouthHex: '#7e3632',
      tongueHex: '#d47972',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 41.8,
        cy: 37.8,
        rx: 2.95,
        ry: 1.55,
        irisSrc: '',
        irisSize: 3.1,
        blinkLeft: 37.4,
        blinkTop: 35.6,
        blinkWidth: 8.8,
        blinkHeight: 4.5,
      },
      rightEye: {
        cx: 58.2,
        cy: 37.8,
        rx: 2.95,
        ry: 1.55,
        irisSrc: '',
        irisSize: 3.1,
        blinkLeft: 53.8,
        blinkTop: 35.6,
        blinkWidth: 8.8,
        blinkHeight: 4.5,
      },
      mouth: {
        left: 44.0,
        top: 49.4,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'mei',
    baseId: 'mei',
    name: 'Mei',
    role: 'Mentor Swing TW',
    gender: 'female',
    originLabel: 'Taiwan',
    themeKind: 'country',
    description: 'Rambut sebahu cokelat espresso berponi lembut dengan blazer giok dan kemeja kerah mandarin.',
    avatarSrc: '/assets/anime/anime_mei_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-zhtw',
    accentLabel: 'Tenang',
    defaultMotion: 'calm',
    faceRig: {
      skinHex: '#fbd0b1',
      lidSkinHex: '#f7cfb1',
      scleraHex: '#fcf9f5',
      lashHex: '#33221a',
      lipHex: '#d4836f',
      innerMouthHex: '#893c36',
      tongueHex: '#dc8078',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.0,
        cy: 38.0,
        rx: 2.95,
        ry: 1.55,
        irisSrc: '',
        irisSize: 3.1,
        blinkLeft: 37.6,
        blinkTop: 35.8,
        blinkWidth: 8.8,
        blinkHeight: 4.5,
      },
      rightEye: {
        cx: 58.0,
        cy: 38.0,
        rx: 2.95,
        ry: 1.55,
        irisSrc: '',
        irisSize: 3.1,
        blinkLeft: 53.6,
        blinkTop: 35.8,
        blinkWidth: 8.8,
        blinkHeight: 4.5,
      },
      mouth: {
        left: 44.0,
        top: 49.8,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'linh',
    baseId: 'linh',
    name: 'Linh',
    role: 'Analis Intraday VI',
    gender: 'female',
    originLabel: 'Vietnam',
    themeKind: 'country',
    description: 'Rambut hitam berkilau half-up dengan blazer merah tua beraksen kerah tinggi modern dan list emas.',
    avatarSrc: '/assets/anime/anime_linh_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-vi',
    accentLabel: 'Natural',
    defaultMotion: 'balanced',
    faceRig: {
      skinHex: '#f0be91',
      lidSkinHex: '#ecb98e',
      scleraHex: '#fcf8f2',
      lashHex: '#221814',
      lipHex: '#c06c5d',
      innerMouthHex: '#7d312c',
      tongueHex: '#cf7068',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.0,
        cy: 37.5,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 37.6,
        blinkTop: 35.3,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      rightEye: {
        cx: 58.0,
        cy: 37.5,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 53.6,
        blinkTop: 35.3,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      mouth: {
        left: 44.0,
        top: 50.2,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'greta',
    baseId: 'greta',
    name: 'Greta',
    role: 'Analis Presisi DE',
    gender: 'female',
    originLabel: 'Jerman',
    themeKind: 'country',
    description: 'Potongan bob abu-pirang tajam dengan mata biru baja, blazer charcoal, dan turtleneck hitam.',
    avatarSrc: '/assets/anime/anime_greta_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-de',
    accentLabel: 'Presisi',
    defaultMotion: 'analytical',
    faceRig: {
      skinHex: '#f4d4c5',
      lidSkinHex: '#efcdbd',
      scleraHex: '#fbf9f7',
      lashHex: '#2f2926',
      lipHex: '#c8948f',
      innerMouthHex: '#7f3e3b',
      tongueHex: '#cf7d79',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.0,
        cy: 38.6,
        rx: 2.95,
        ry: 1.45,
        irisSrc: '',
        irisSize: 2.9,
        blinkLeft: 37.6,
        blinkTop: 36.5,
        blinkWidth: 8.8,
        blinkHeight: 4.3,
      },
      rightEye: {
        cx: 58.0,
        cy: 38.6,
        rx: 2.95,
        ry: 1.45,
        irisSrc: '',
        irisSize: 2.9,
        blinkLeft: 53.6,
        blinkTop: 36.5,
        blinkWidth: 8.8,
        blinkHeight: 4.3,
      },
      mouth: {
        left: 44.0,
        top: 51.4,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'camille',
    baseId: 'camille',
    name: 'Camille',
    role: 'Mentor Elegan FR',
    gender: 'female',
    originLabel: 'Prancis',
    themeKind: 'country',
    description: 'Bob bergelombang chestnut khas Paris dengan blazer navy dan syal sutra foulard merah-krem.',
    avatarSrc: '/assets/anime/anime_camille_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-fr',
    accentLabel: 'Elegan',
    defaultMotion: 'calm',
    faceRig: {
      skinHex: '#f9cab1',
      lidSkinHex: '#f4c3a9',
      scleraHex: '#fcf9f5',
      lashHex: '#352019',
      lipHex: '#c56f69',
      innerMouthHex: '#7d3431',
      tongueHex: '#cf746e',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.0,
        cy: 36.2,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 37.6,
        blinkTop: 34.0,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      rightEye: {
        cx: 58.0,
        cy: 36.2,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 53.6,
        blinkTop: 34.0,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      mouth: {
        left: 44.0,
        top: 48.0,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'marek',
    baseId: 'marek',
    name: 'Marek',
    role: 'Analis Teknis PL',
    gender: 'male',
    originLabel: 'Polandia',
    themeKind: 'country',
    description: 'Analis pria Eropa Tengah berahang tegas dengan blazer oxblood, rompi charcoal, dan kemeja abu.',
    avatarSrc: '/assets/anime/anime_marek_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-pl',
    accentLabel: 'Tegas',
    defaultMotion: 'analytical',
    faceRig: {
      skinHex: '#edc4a9',
      lidSkinHex: '#e6bba0',
      scleraHex: '#fbf9f6',
      lashHex: '#2f241d',
      lipHex: '#d4a990',
      innerMouthHex: '#733834',
      tongueHex: '#bf6c65',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 43.2,
        cy: 36.9,
        rx: 2.7,
        ry: 1.25,
        irisSrc: '',
        irisSize: 2.5,
        blinkLeft: 39.2,
        blinkTop: 35.0,
        blinkWidth: 8.0,
        blinkHeight: 3.8,
      },
      rightEye: {
        cx: 56.8,
        cy: 36.9,
        rx: 2.7,
        ry: 1.25,
        irisSrc: '',
        irisSize: 2.5,
        blinkLeft: 52.8,
        blinkTop: 35.0,
        blinkWidth: 8.0,
        blinkHeight: 3.8,
      },
      mouth: {
        left: 44.2,
        top: 49.2,
        width: 11.6,
        height: 3.2,
      },
      bodyPivotY: '86%',
    },
  },
  {
    id: 'noa',
    baseId: 'noa',
    name: 'Noa',
    role: 'Mentor Makro HE',
    gender: 'female',
    originLabel: 'Mediterania Timur',
    themeKind: 'country',
    description: 'Rambut bergelombang espresso tebal disisir rapi dengan blazer biru safir dan kalung perak.',
    avatarSrc: '/assets/anime/anime_noa_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-he',
    accentLabel: 'Tenang',
    defaultMotion: 'calm',
    faceRig: {
      skinHex: '#e7b28b',
      lidSkinHex: '#e1aa83',
      scleraHex: '#fcf9f4',
      lashHex: '#2a1d17',
      lipHex: '#be7260',
      innerMouthHex: '#7d3430',
      tongueHex: '#cf746e',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.4,
        cy: 37.6,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 38.0,
        blinkTop: 35.4,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      rightEye: {
        cx: 57.6,
        cy: 37.6,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 53.2,
        blinkTop: 35.4,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      mouth: {
        left: 44.0,
        top: 49.4,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'selin',
    baseId: 'selin',
    name: 'Selin',
    role: 'Analis Momentum TR',
    gender: 'female',
    originLabel: 'Turki',
    themeKind: 'country',
    description: 'Kuncir kuda rapi rambut mahoni gelap, mata amber hangat, blazer teal-petrol dengan aksen burgundy.',
    avatarSrc: '/assets/anime/anime_selin_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-tr',
    accentLabel: 'Natural',
    defaultMotion: 'balanced',
    faceRig: {
      skinHex: '#ecb88c',
      lidSkinHex: '#e6b084',
      scleraHex: '#fcf9f4',
      lashHex: '#2f1f18',
      lipHex: '#c97960',
      innerMouthHex: '#843832',
      tongueHex: '#d47c74',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.8,
        cy: 37.8,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 38.4,
        blinkTop: 35.6,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      rightEye: {
        cx: 57.2,
        cy: 37.8,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 52.8,
        blinkTop: 35.6,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      mouth: {
        left: 44.0,
        top: 48.2,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'anya',
    baseId: 'anya',
    name: 'Anya',
    role: 'Analis Struktur RU',
    gender: 'female',
    originLabel: 'Rusia',
    themeKind: 'country',
    description: 'Rambut panjang lurus pirang platinum dengan mata biru es, blazer burgundy, dan atasan high-neck ivory.',
    avatarSrc: '/assets/anime/anime_anya_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-ru',
    accentLabel: 'Tegas',
    defaultMotion: 'authoritative',
    faceRig: {
      skinHex: '#f7dace',
      lidSkinHex: '#f1d2c5',
      scleraHex: '#fcfaf8',
      lashHex: '#332c29',
      lipHex: '#d49a96',
      innerMouthHex: '#86403d',
      tongueHex: '#d4807c',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.0,
        cy: 37.8,
        rx: 2.95,
        ry: 1.45,
        irisSrc: '',
        irisSize: 2.9,
        blinkLeft: 37.6,
        blinkTop: 35.7,
        blinkWidth: 8.8,
        blinkHeight: 4.3,
      },
      rightEye: {
        cx: 58.0,
        cy: 37.8,
        rx: 2.95,
        ry: 1.45,
        irisSrc: '',
        irisSize: 2.9,
        blinkLeft: 53.6,
        blinkTop: 35.7,
        blinkWidth: 8.8,
        blinkHeight: 4.3,
      },
      mouth: {
        left: 44.0,
        top: 51.2,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'olena',
    baseId: 'olena',
    name: 'Olena',
    role: 'Analis Risiko UK',
    gender: 'female',
    originLabel: 'Ukraina',
    themeKind: 'country',
    description: 'Kepang mahkota pirang gandum dengan mata hijau zamrud, blazer biru kobalt, dan kemeja bordir emas halus.',
    avatarSrc: '/assets/anime/anime_olena_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-uk',
    accentLabel: 'Natural',
    defaultMotion: 'balanced',
    faceRig: {
      skinHex: '#f7c7ab',
      lidSkinHex: '#f2bfa2',
      scleraHex: '#fcf9f5',
      lashHex: '#3c2a1e',
      lipHex: '#d38677',
      innerMouthHex: '#883b36',
      tongueHex: '#dc8079',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.0,
        cy: 40.2,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 37.6,
        blinkTop: 38.0,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      rightEye: {
        cx: 58.0,
        cy: 40.2,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 53.6,
        blinkTop: 38.0,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      mouth: {
        left: 44.0,
        top: 52.0,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'sofia',
    baseId: 'sofia',
    name: 'Sofia',
    role: 'Pelatih Dinamis ES',
    gender: 'female',
    originLabel: 'Spanyol',
    themeKind: 'country',
    description: 'Rambut bergelombang espresso gelap, anting hoop emas, senyum hangat, dan blazer merah terakota.',
    avatarSrc: '/assets/anime/anime_sofia_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-es',
    accentLabel: 'Energik',
    defaultMotion: 'energetic',
    faceRig: {
      skinHex: '#eeab7d',
      lidSkinHex: '#e8a375',
      scleraHex: '#fcf9f4',
      lashHex: '#2b1b14',
      lipHex: '#c6735d',
      innerMouthHex: '#7e332d',
      tongueHex: '#cf746b',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.0,
        cy: 37.9,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 37.6,
        blinkTop: 35.7,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      rightEye: {
        cx: 58.0,
        cy: 37.9,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 53.6,
        blinkTop: 35.7,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      mouth: {
        left: 44.0,
        top: 50.2,
        width: 12.0,
        height: 3.6,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'bianca',
    baseId: 'bianca',
    name: 'Bianca',
    role: 'Analis Tren PT',
    gender: 'female',
    originLabel: 'Portugis',
    themeKind: 'country',
    description: 'Rambut keriting lembut cokelat kastanye, kulit zaitun keemasan, anting tetes emas, dan blazer hijau zamrud.',
    avatarSrc: '/assets/anime/anime_bianca_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-pt',
    accentLabel: 'Energik',
    defaultMotion: 'energetic',
    faceRig: {
      skinHex: '#e09464',
      lidSkinHex: '#d98c5d',
      scleraHex: '#fcf8f2',
      lashHex: '#281812',
      lipHex: '#bb6652',
      innerMouthHex: '#732c27',
      tongueHex: '#c96c64',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.0,
        cy: 37.2,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 37.6,
        blinkTop: 35.0,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      rightEye: {
        cx: 58.0,
        cy: 37.2,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 53.6,
        blinkTop: 35.0,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      mouth: {
        left: 44.0,
        top: 49.2,
        width: 12.0,
        height: 3.6,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'lotte',
    baseId: 'lotte',
    name: 'Lotte',
    role: 'Analis Netral NL',
    gender: 'female',
    originLabel: 'Belanda',
    themeKind: 'country',
    description: 'Rambut merah tembaga sanggul rendah, freckles halus, mata biru langit, dan blazer navy beraksen tombol oranye.',
    avatarSrc: '/assets/anime/anime_lotte_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-nl',
    accentLabel: 'Natural',
    defaultMotion: 'balanced',
    faceRig: {
      skinHex: '#f5cab0',
      lidSkinHex: '#efc2a7',
      scleraHex: '#fcf9f5',
      lashHex: '#3d251b',
      lipHex: '#c97b6a',
      innerMouthHex: '#823832',
      tongueHex: '#d47c74',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 41.2,
        cy: 40.4,
        rx: 2.95,
        ry: 1.45,
        irisSrc: '',
        irisSize: 2.9,
        blinkLeft: 36.8,
        blinkTop: 38.3,
        blinkWidth: 8.8,
        blinkHeight: 4.3,
      },
      rightEye: {
        cx: 58.8,
        cy: 40.4,
        rx: 2.95,
        ry: 1.45,
        irisSrc: '',
        irisSize: 2.9,
        blinkLeft: 54.4,
        blinkTop: 38.3,
        blinkWidth: 8.8,
        blinkHeight: 4.3,
      },
      mouth: {
        left: 44.0,
        top: 54.6,
        width: 12.0,
        height: 3.6,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'tereza',
    baseId: 'tereza',
    name: 'Tereza',
    role: 'Analis Data CS',
    gender: 'female',
    originLabel: 'Ceko',
    themeKind: 'country',
    description: 'Kacamata tortoiseshell ramping, rambut cokelat kastanye lurus, dan blazer ungu plum-indigo.',
    avatarSrc: '/assets/anime/anime_tereza_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-cs',
    accentLabel: 'Analitis',
    defaultMotion: 'analytical',
    faceRig: {
      skinHex: '#f5d8c5',
      lidSkinHex: '#efd0bc',
      scleraHex: '#fcf9f6',
      lashHex: '#2f221c',
      lipHex: '#c9867b',
      innerMouthHex: '#803a35',
      tongueHex: '#cf7c76',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.6,
        cy: 38.4,
        rx: 2.85,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 38.4,
        blinkTop: 36.4,
        blinkWidth: 8.4,
        blinkHeight: 4.2,
      },
      rightEye: {
        cx: 57.4,
        cy: 38.4,
        rx: 2.85,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.2,
        blinkTop: 36.4,
        blinkWidth: 8.4,
        blinkHeight: 4.2,
      },
      mouth: {
        left: 44.0,
        top: 50.4,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'astrid',
    baseId: 'astrid',
    name: 'Astrid',
    role: 'Mentor Tenang DA',
    gender: 'female',
    originLabel: 'Denmark',
    themeKind: 'country',
    description: 'Potongan pixie-bob pirang pasir khas Skandinavia, mata hijau-abu lembut, dan blazer wol camel-taupe.',
    avatarSrc: '/assets/anime/anime_astrid_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-da',
    accentLabel: 'Tenang',
    defaultMotion: 'calm',
    faceRig: {
      skinHex: '#f5d2bf',
      lidSkinHex: '#efcab6',
      scleraHex: '#fcf9f6',
      lashHex: '#332822',
      lipHex: '#c88a81',
      innerMouthHex: '#823d39',
      tongueHex: '#d27e79',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.2,
        cy: 38.6,
        rx: 2.9,
        ry: 1.45,
        irisSrc: '',
        irisSize: 2.9,
        blinkLeft: 37.8,
        blinkTop: 36.5,
        blinkWidth: 8.8,
        blinkHeight: 4.3,
      },
      rightEye: {
        cx: 57.8,
        cy: 38.6,
        rx: 2.9,
        ry: 1.45,
        irisSrc: '',
        irisSize: 2.9,
        blinkLeft: 53.4,
        blinkTop: 36.5,
        blinkWidth: 8.8,
        blinkHeight: 4.3,
      },
      mouth: {
        left: 44.0,
        top: 52.0,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'aino',
    baseId: 'aino',
    name: 'Aino',
    role: 'Analis Minimal FI',
    gender: 'female',
    originLabel: 'Finlandia',
    themeKind: 'country',
    description: 'Rambut lurus abu-cokelat belah tengah sebahu, mata biru pucat Nordic, dan blazer slate-blue dengan mock-neck abu.',
    avatarSrc: '/assets/anime/anime_aino_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-fi',
    accentLabel: 'Tenang',
    defaultMotion: 'calm',
    faceRig: {
      skinHex: '#f7e3d8',
      lidSkinHex: '#f2dbd0',
      scleraHex: '#fcfaf8',
      lashHex: '#352e2a',
      lipHex: '#d59d98',
      innerMouthHex: '#87423f',
      tongueHex: '#d4827e',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.0,
        cy: 37.8,
        rx: 2.9,
        ry: 1.45,
        irisSrc: '',
        irisSize: 2.9,
        blinkLeft: 37.6,
        blinkTop: 35.7,
        blinkWidth: 8.8,
        blinkHeight: 4.3,
      },
      rightEye: {
        cx: 58.0,
        cy: 37.8,
        rx: 2.9,
        ry: 1.45,
        irisSrc: '',
        irisSize: 2.9,
        blinkLeft: 53.6,
        blinkTop: 35.7,
        blinkWidth: 8.8,
        blinkHeight: 4.3,
      },
      mouth: {
        left: 44.0,
        top: 51.4,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'eleni',
    baseId: 'eleni',
    name: 'Eleni',
    role: 'Analis Siklus EL',
    gender: 'female',
    originLabel: 'Yunani',
    themeKind: 'country',
    description: 'Sanggul gelombang rendah cokelat tua elegan, anting emas tempa, dan blazer royal navy Aegean.',
    avatarSrc: '/assets/anime/anime_eleni_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-el',
    accentLabel: 'Natural',
    defaultMotion: 'balanced',
    faceRig: {
      skinHex: '#eaaf84',
      lidSkinHex: '#e3a77b',
      scleraHex: '#fcf8f2',
      lashHex: '#281b15',
      lipHex: '#ba6554',
      innerMouthHex: '#762e29',
      tongueHex: '#c96f66',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 41.4,
        cy: 36.8,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 37.0,
        blinkTop: 34.6,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      rightEye: {
        cx: 58.6,
        cy: 36.8,
        rx: 2.95,
        ry: 1.5,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 54.2,
        blinkTop: 34.6,
        blinkWidth: 8.8,
        blinkHeight: 4.4,
      },
      mouth: {
        left: 44.0,
        top: 50.8,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'klara',
    baseId: 'klara',
    name: 'Klara',
    role: 'Mentor Adaptif HU',
    gender: 'female',
    originLabel: 'Hungaria',
    themeKind: 'country',
    description: 'Bob mengilap auburn-mahoni belah samping, anting enamel burgundy, dan blazer zaitun hutan.',
    avatarSrc: '/assets/anime/anime_klara_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-hu',
    accentLabel: 'Natural',
    defaultMotion: 'balanced',
    faceRig: {
      skinHex: '#f9c7a9',
      lidSkinHex: '#f3bfa0',
      scleraHex: '#fcf9f5',
      lashHex: '#331d17',
      lipHex: '#d27c6f',
      innerMouthHex: '#843832',
      tongueHex: '#d97b74',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.4,
        cy: 41.8,
        rx: 2.9,
        ry: 1.45,
        irisSrc: '',
        irisSize: 2.9,
        blinkLeft: 38.0,
        blinkTop: 39.7,
        blinkWidth: 8.8,
        blinkHeight: 4.3,
      },
      rightEye: {
        cx: 57.6,
        cy: 41.8,
        rx: 2.9,
        ry: 1.45,
        irisSrc: '',
        irisSize: 2.9,
        blinkLeft: 53.2,
        blinkTop: 39.7,
        blinkWidth: 8.8,
        blinkHeight: 4.3,
      },
      mouth: {
        left: 44.0,
        top: 53.6,
        width: 12.0,
        height: 3.4,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'ingrid',
    baseId: 'ingrid',
    name: 'Ingrid',
    role: 'Analis Nordic NO',
    gender: 'female',
    originLabel: 'Norwegia',
    themeKind: 'country',
    description: 'Rambut pirang madu-abu diikat ekor kuda rendah, sweter mock-neck putih gading, dan blazer wol fjord navy.',
    avatarSrc: '/assets/anime/anime_ingrid_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-no',
    accentLabel: 'Tenang',
    defaultMotion: 'calm',
    faceRig: {
      skinHex: '#f2d1c4',
      lidSkinHex: '#d8b9ac',
      scleraHex: '#fcf9f5',
      lashHex: '#2e2521',
      lipHex: '#cf928c',
      innerMouthHex: '#7c3833',
      tongueHex: '#d67d75',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 41.0,
        cy: 35.6,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 36.7,
        blinkTop: 33.6,
        blinkWidth: 8.6,
        blinkHeight: 4.1,
      },
      rightEye: {
        cx: 58.8,
        cy: 35.6,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 54.5,
        blinkTop: 33.6,
        blinkWidth: 8.6,
        blinkHeight: 4.1,
      },
      mouth: {
        left: 44.6,
        top: 51.3,
        width: 10.8,
        height: 3.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'ilinca',
    baseId: 'ilinca',
    name: 'Ilinca',
    role: 'Analis Aktif RO',
    gender: 'female',
    originLabel: 'Rumania',
    themeKind: 'country',
    description: 'Rambut cokelat tua bergelombang belah samping, anting tetes emas, dan blazer royal cobalt.',
    avatarSrc: '/assets/anime/anime_ilinca_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-ro',
    accentLabel: 'Natural',
    defaultMotion: 'balanced',
    faceRig: {
      skinHex: '#f6c49e',
      lidSkinHex: '#e2ac87',
      scleraHex: '#fcf9f5',
      lashHex: '#2a1811',
      lipHex: '#c96f62',
      innerMouthHex: '#7a2f2a',
      tongueHex: '#d9736b',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.3,
        cy: 41.2,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 38.0,
        blinkTop: 39.2,
        blinkWidth: 8.6,
        blinkHeight: 4.1,
      },
      rightEye: {
        cx: 57.7,
        cy: 41.2,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.4,
        blinkTop: 39.2,
        blinkWidth: 8.6,
        blinkHeight: 4.1,
      },
      mouth: {
        left: 44.0,
        top: 52.6,
        width: 12.0,
        height: 3.6,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'maja',
    baseId: 'maja',
    name: 'Maja',
    role: 'Analis Kuantitatif SV',
    gender: 'female',
    originLabel: 'Swedia',
    themeKind: 'country',
    description: 'Potongan sebahu pirang pucat rapi, blus sutra krem mentega, dan blazer wol biru tengah malam.',
    avatarSrc: '/assets/anime/anime_maja_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-sv',
    accentLabel: 'Analitis',
    defaultMotion: 'analytical',
    faceRig: {
      skinHex: '#f8d5c5',
      lidSkinHex: '#e3bcb0',
      scleraHex: '#fcf9f5',
      lashHex: '#3d3530',
      lipHex: '#d79790',
      innerMouthHex: '#813834',
      tongueHex: '#db7e78',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 41.9,
        cy: 40.6,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 37.6,
        blinkTop: 38.6,
        blinkWidth: 8.6,
        blinkHeight: 4.1,
      },
      rightEye: {
        cx: 58.0,
        cy: 40.6,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.7,
        blinkTop: 38.6,
        blinkWidth: 8.6,
        blinkHeight: 4.1,
      },
      mouth: {
        left: 44.6,
        top: 52.6,
        width: 10.8,
        height: 3.2,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'claire',
    baseId: 'claire',
    name: 'Claire',
    role: 'Penyiar Studio #1',
    gender: 'female',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    description: 'Bob rapi espresso sebahu, anting hoop emas tipis, blus sutra gading, dan blazer terakota hangat.',
    avatarSrc: '/assets/anime/anime_claire_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-adult-female--1-american-english-truvoice',
    accentLabel: 'Tegas',
    defaultMotion: 'authoritative',
    faceRig: {
      skinHex: '#6d3f2c',
      lidSkinHex: '#583223',
      scleraHex: '#fcf9f5',
      lashHex: '#1a100c',
      lipHex: '#964a42',
      innerMouthHex: '#4e1f1c',
      tongueHex: '#9e4b45',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.9,
        cy: 39.8,
        rx: 2.7,
        ry: 1.35,
        irisSrc: '',
        irisSize: 2.7,
        blinkLeft: 38.7,
        blinkTop: 37.8,
        blinkWidth: 8.4,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 57.1,
        cy: 39.8,
        rx: 2.7,
        ry: 1.35,
        irisSrc: '',
        irisSize: 2.7,
        blinkLeft: 52.9,
        blinkTop: 37.8,
        blinkWidth: 8.4,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 44.2,
        top: 49.7,
        width: 11.6,
        height: 3.5,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'raymond',
    baseId: 'raymond',
    name: 'Raymond',
    role: 'Anchor Rendah #2',
    gender: 'male',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    description: 'Potongan fade pendek dan janggut rapi salt-and-pepper dengan setelan charcoal-navy dan dasi emas amber.',
    avatarSrc: '/assets/anime/anime_raymond_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-adult-female--2-american-english-truvoice',
    accentLabel: 'Tenang',
    defaultMotion: 'calm',
    faceRig: {
      skinHex: '#694233',
      lidSkinHex: '#563528',
      scleraHex: '#fcf9f5',
      lashHex: '#18120f',
      lipHex: '#7e5345',
      innerMouthHex: '#3e201b',
      tongueHex: '#8d4d44',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 42.3,
        cy: 39.8,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 38.0,
        blinkTop: 37.8,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 57.7,
        cy: 39.8,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.4,
        blinkTop: 37.8,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 44.2,
        top: 53.0,
        width: 11.6,
        height: 3.2,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'damien',
    baseId: 'damien',
    name: 'Damien',
    role: 'Anchor Studio #1',
    gender: 'male',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    description: 'Rambut hitam pekat belah samping rapi dengan setelan slate tengah malam dan dasi merah-oranye terbakar.',
    avatarSrc: '/assets/anime/anime_damien_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-adult-male--1-american-english-truvoice',
    accentLabel: 'Tegas',
    defaultMotion: 'authoritative',
    faceRig: {
      skinHex: '#da9a64',
      lidSkinHex: '#c28655',
      scleraHex: '#fcf9f5',
      lashHex: '#1a1310',
      lipHex: '#b97d56',
      innerMouthHex: '#683028',
      tongueHex: '#b86155',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 41.9,
        cy: 39.7,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 37.6,
        blinkTop: 37.7,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.1,
        cy: 39.7,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.8,
        blinkTop: 37.7,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 44.0,
        top: 53.7,
        width: 12.0,
        height: 3.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'adrian',
    baseId: 'adrian',
    name: 'Adrian',
    role: 'Anchor Studio #2',
    gender: 'male',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    description: 'Rambut gelombang copper-auburn disisir rapi ke belakang, setelan biru slate, dan dasi cerulean.',
    avatarSrc: '/assets/anime/anime_adrian_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-adult-male--2-american-english-truvoice',
    accentLabel: 'Natural',
    defaultMotion: 'balanced',
    faceRig: {
      skinHex: '#f5c7a7',
      lidSkinHex: '#d8ad8e',
      scleraHex: '#fcf9f5',
      lashHex: '#3e2315',
      lipHex: '#c88d73',
      innerMouthHex: '#71342a',
      tongueHex: '#bf685d',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 41.6,
        cy: 37.9,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 37.3,
        blinkTop: 35.9,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.2,
        cy: 37.9,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.9,
        blinkTop: 35.9,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 43.8,
        top: 53.0,
        width: 12.4,
        height: 3.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'roman',
    baseId: 'roman',
    name: 'Roman',
    role: 'Anchor Studio #3',
    gender: 'male',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    description: 'Rambut espresso medium disisir ke belakang, janggut pendek rapi, setelan obsidian-charcoal, dan dasi merah burgundy.',
    avatarSrc: '/assets/anime/anime_roman_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-adult-male--3-american-english-truvoice',
    accentLabel: 'Tegas',
    defaultMotion: 'authoritative',
    faceRig: {
      skinHex: '#ddba98',
      lidSkinHex: '#c0a284',
      scleraHex: '#fcf9f5',
      lashHex: '#231b17',
      lipHex: '#b88b72',
      innerMouthHex: '#5e2e27',
      tongueHex: '#ad5e53',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 42.1,
        cy: 36.2,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 37.8,
        blinkTop: 34.2,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 57.7,
        cy: 36.2,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.4,
        blinkTop: 34.2,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 44.0,
        top: 50.1,
        width: 12.0,
        height: 3.0,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'julian',
    baseId: 'julian',
    name: 'Julian',
    role: 'Anchor Studio #4',
    gender: 'male',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    description: 'Kacamata half-rim tortoiseshell tipis, janggut rapi, kemeja kerah terbuka, dan blazer wol hijau zamrud tua.',
    avatarSrc: '/assets/anime/anime_julian_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-adult-male--4-american-english-truvoice',
    accentLabel: 'Tenang',
    defaultMotion: 'calm',
    faceRig: {
      skinHex: '#dd9c58',
      lidSkinHex: '#c1884c',
      scleraHex: '#fcf9f5',
      lashHex: '#18120e',
      lipHex: '#b2714a',
      innerMouthHex: '#572820',
      tongueHex: '#a8594c',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 41.6,
        cy: 39.2,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 37.3,
        blinkTop: 37.2,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.2,
        cy: 39.2,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.9,
        blinkTop: 37.2,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 44.0,
        top: 54.0,
        width: 12.0,
        height: 3.2,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'caleb',
    baseId: 'caleb',
    name: 'Caleb',
    role: 'Anchor Studio #5',
    gender: 'male',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    description: 'Rambut keriting pendek alami, senyum hangat energik, setelan camel-taupe, dan dasi garis navy-emas.',
    avatarSrc: '/assets/anime/anime_caleb_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-adult-male--5-american-english-truvoice',
    accentLabel: 'Energik',
    defaultMotion: 'energetic',
    faceRig: {
      skinHex: '#db905d',
      lidSkinHex: '#be7e51',
      scleraHex: '#fcf9f5',
      lashHex: '#1c120d',
      lipHex: '#a9674c',
      innerMouthHex: '#52221c',
      tongueHex: '#a65148',
      hasTeethHint: true,
      isMaleMouth: true,
      leftEye: {
        cx: 41.2,
        cy: 38.4,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 36.9,
        blinkTop: 36.4,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.6,
        cy: 38.4,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 54.3,
        blinkTop: 36.4,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 43.2,
        top: 51.8,
        width: 13.6,
        height: 3.6,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'grant',
    baseId: 'grant',
    name: 'Grant',
    role: 'Anchor Studio #6',
    gender: 'male',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    description: 'Rambut perak tebal berwibawa, mata biru es tajam, setelan charcoal-plum, dan dasi sutra royal-violet.',
    avatarSrc: '/assets/anime/anime_grant_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-adult-male--6-american-english-truvoice',
    accentLabel: 'Tegas',
    defaultMotion: 'authoritative',
    faceRig: {
      skinHex: '#f1c6ac',
      lidSkinHex: '#d2ac95',
      scleraHex: '#fcf9f5',
      lashHex: '#3f3d3b',
      lipHex: '#c59a85',
      innerMouthHex: '#6c342e',
      tongueHex: '#b96960',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 41.6,
        cy: 36.0,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 37.3,
        blinkTop: 34.0,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.2,
        cy: 36.0,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.9,
        blinkTop: 34.0,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 43.8,
        top: 51.2,
        width: 12.4,
        height: 3.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'nolan',
    baseId: 'nolan',
    name: 'Nolan',
    role: 'Anchor Berita #7',
    gender: 'male',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    description: 'Potongan quiff espresso pendek, kacamata persegi tipis gunmetal, setelan petrol-teal, dan dasi charcoal-teal.',
    avatarSrc: '/assets/anime/anime_nolan_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-adult-male--7-american-english-truvoice',
    accentLabel: 'Analitis',
    defaultMotion: 'analytical',
    faceRig: {
      skinHex: '#e0b38a',
      lidSkinHex: '#c39c78',
      scleraHex: '#fcf9f5',
      lashHex: '#201814',
      lipHex: '#c48d6e',
      innerMouthHex: '#632e26',
      tongueHex: '#b36155',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 41.6,
        cy: 37.4,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 37.3,
        blinkTop: 35.4,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.2,
        cy: 37.4,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.9,
        blinkTop: 35.4,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 44.0,
        top: 51.4,
        width: 12.0,
        height: 3.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'gavin',
    baseId: 'gavin',
    name: 'Gavin',
    role: 'Anchor Studio #8',
    gender: 'male',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    description: 'Rambut sandy-brown bertekstur, mata biru safir cerah, setelan charcoal-slate, dan dasi oranye terbakar.',
    avatarSrc: '/assets/anime/anime_gavin_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-adult-male--8-american-english-truvoice',
    accentLabel: 'Energik',
    defaultMotion: 'energetic',
    faceRig: {
      skinHex: '#dca258',
      lidSkinHex: '#bf8d4c',
      scleraHex: '#fcf9f5',
      lashHex: '#3c2919',
      lipHex: '#b47451',
      innerMouthHex: '#632e26',
      tongueHex: '#b36155',
      hasTeethHint: true,
      isMaleMouth: true,
      leftEye: {
        cx: 41.2,
        cy: 35.4,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 36.9,
        blinkTop: 33.4,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.6,
        cy: 35.4,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 54.3,
        blinkTop: 33.4,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 43.2,
        top: 49.5,
        width: 13.6,
        height: 3.5,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'vesper',
    baseId: 'vesper',
    name: 'Vesper',
    role: 'Vokal Bisikan Halus',
    gender: 'female',
    originLabel: 'Bisikan',
    themeKind: 'whisper',
    description: 'Rambut sebahu ungu-plum lembut, mata abu amethyst tenang, blus lavender mist, dan blazer kasmir twilight-plum.',
    avatarSrc: '/assets/anime/anime_vesper_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-female-whisper',
    accentLabel: 'Bisikan',
    defaultMotion: 'whisper',
    faceRig: {
      skinHex: '#f8dbcc',
      lidSkinHex: '#d7bfb1',
      scleraHex: '#fcf9f5',
      lashHex: '#2f2433',
      lipHex: '#dba09b',
      innerMouthHex: '#7d3a3a',
      tongueHex: '#d48182',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 41.6,
        cy: 35.8,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 37.3,
        blinkTop: 33.8,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.2,
        cy: 35.8,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.9,
        blinkTop: 33.8,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 44.5,
        top: 49.6,
        width: 11.0,
        height: 3.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'shade',
    baseId: 'shade',
    name: 'Shade',
    role: 'Vokal Bisikan Dalam',
    gender: 'male',
    originLabel: 'Bisikan',
    themeKind: 'whisper',
    description: 'Rambut gelombang indigo-hitam rapi, rajut mock-neck arang tipis, dan blazer wol biru tengah malam.',
    avatarSrc: '/assets/anime/anime_shade_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-male-whisper',
    accentLabel: 'Bisikan',
    defaultMotion: 'whisper',
    faceRig: {
      skinHex: '#dfb891',
      lidSkinHex: '#c2a07e',
      scleraHex: '#fcf9f5',
      lashHex: '#1b1d28',
      lipHex: '#b2816b',
      innerMouthHex: '#5a2d28',
      tongueHex: '#a75f57',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 41.2,
        cy: 38.8,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 36.9,
        blinkTop: 36.8,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.6,
        cy: 38.8,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 54.3,
        blinkTop: 36.8,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 44.0,
        top: 53.9,
        width: 12.0,
        height: 3.0,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'mary',
    baseId: 'mary',
    name: 'Mary',
    role: 'Mentor Klasik',
    gender: 'female',
    originLabel: 'Klasik',
    themeKind: 'broadcast',
    description: 'Rambut sebahu cokelat chestnut-karamel klasik, anting mutiara kecil, blus gading, dan blazer wol cognac hangat.',
    avatarSrc: '/assets/anime/anime_mary_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-mary',
    accentLabel: 'Natural',
    defaultMotion: 'balanced',
    faceRig: {
      skinHex: '#f8caac',
      lidSkinHex: '#d8b095',
      scleraHex: '#fcf9f5',
      lashHex: '#3f2c1f',
      lipHex: '#d18a7b',
      innerMouthHex: '#7a352f',
      tongueHex: '#cf7970',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 42.0,
        cy: 38.0,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 37.7,
        blinkTop: 36.0,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 57.8,
        cy: 38.0,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.5,
        blinkTop: 36.0,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 44.0,
        top: 50.4,
        width: 12.0,
        height: 3.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'celine',
    baseId: 'celine',
    name: 'Celine',
    role: 'Operator Telepon',
    gender: 'female',
    originLabel: 'Telepon',
    themeKind: 'broadcast',
    description: 'Kuncir kuda tinggi dark-espresso rapi, syal sutra hijau-emas di kerah, dan blazer terstruktur hijau pinus.',
    avatarSrc: '/assets/anime/anime_celine_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-mary-for-telephone',
    accentLabel: 'Analitis',
    defaultMotion: 'analytical',
    faceRig: {
      skinHex: '#f5bba0',
      lidSkinHex: '#d5a28b',
      scleraHex: '#fcf9f5',
      lashHex: '#281d18',
      lipHex: '#d2897e',
      innerMouthHex: '#7b3530',
      tongueHex: '#d17b72',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 41.8,
        cy: 41.2,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 37.5,
        blinkTop: 39.2,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.0,
        cy: 41.2,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.7,
        blinkTop: 39.2,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 44.4,
        top: 54.8,
        width: 11.2,
        height: 3.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'tessa',
    baseId: 'tessa',
    name: 'Tessa',
    role: 'Presenter Aula',
    gender: 'female',
    originLabel: 'Aula',
    themeKind: 'broadcast',
    description: 'Rambut gelombang dark-mahogany berkilau, anting tetes emas tipis, blus krem, dan blazer saffron-ochre hangat.',
    avatarSrc: '/assets/anime/anime_tessa_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-mary-in-hall',
    accentLabel: 'Tenang',
    defaultMotion: 'calm',
    faceRig: {
      skinHex: '#e9995a',
      lidSkinHex: '#cb854e',
      scleraHex: '#fcf9f5',
      lashHex: '#2d1a14',
      lipHex: '#c67355',
      innerMouthHex: '#6c2d25',
      tongueHex: '#be6758',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 41.8,
        cy: 37.6,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 37.5,
        blinkTop: 35.6,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.0,
        cy: 37.6,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.7,
        blinkTop: 35.6,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 44.0,
        top: 50.0,
        width: 12.0,
        height: 3.2,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'aurora',
    baseId: 'aurora',
    name: 'Aurora',
    role: 'Vokal Ruang Luas',
    gender: 'female',
    originLabel: 'Antariksa',
    themeKind: 'whisper',
    description: 'Bob sebahu perak-biru es berkilau, mata biru arktik, atasan mock-neck putih es, dan blazer cosmic-indigo.',
    avatarSrc: '/assets/anime/anime_aurora_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-mary-in-space',
    accentLabel: 'Bisikan',
    defaultMotion: 'whisper',
    faceRig: {
      skinHex: '#f1e0d9',
      lidSkinHex: '#d2c3bd',
      scleraHex: '#fcf9f5',
      lashHex: '#313745',
      lipHex: '#d19ea0',
      innerMouthHex: '#7d3a3a',
      tongueHex: '#d48283',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 41.2,
        cy: 37.8,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 36.9,
        blinkTop: 35.8,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.6,
        cy: 37.8,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 54.3,
        blinkTop: 35.8,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 44.3,
        top: 51.4,
        width: 11.4,
        height: 3.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'veronica',
    baseId: 'veronica',
    name: 'Veronica',
    role: 'Announcer Stadion',
    gender: 'female',
    originLabel: 'Stadion',
    themeKind: 'broadcast',
    description: 'Rambut gelombang hitam legam berlapis, anting hoop emas tipis, dan blazer siaran merah crimson tegas.',
    avatarSrc: '/assets/anime/anime_veronica_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-mary-in-stadium',
    accentLabel: 'Energik',
    defaultMotion: 'energetic',
    faceRig: {
      skinHex: '#dd9564',
      lidSkinHex: '#c08257',
      scleraHex: '#fcf9f5',
      lashHex: '#1f1613',
      lipHex: '#b96452',
      innerMouthHex: '#682b24',
      tongueHex: '#b85f54',
      hasTeethHint: true,
      isMaleMouth: false,
      leftEye: {
        cx: 41.8,
        cy: 37.8,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 37.5,
        blinkTop: 35.8,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.0,
        cy: 37.8,
        rx: 2.8,
        ry: 1.4,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.7,
        blinkTop: 35.8,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 43.4,
        top: 51.5,
        width: 13.2,
        height: 3.5,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'mike',
    baseId: 'mike',
    name: 'Mike',
    role: 'Mentor Klasik',
    gender: 'male',
    originLabel: 'Klasik',
    themeKind: 'broadcast',
    description: 'Rambut cokelat beruban halus disisir samping, jas wol tweed cokelat hangat, dan dasi amber-ochre klasik.',
    avatarSrc: '/assets/anime/anime_mike_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-mike',
    accentLabel: 'Natural',
    defaultMotion: 'balanced',
    faceRig: {
      skinHex: '#f9bfa8',
      lidSkinHex: '#d9a692',
      scleraHex: '#fcf9f5',
      lashHex: '#3d2c21',
      lipHex: '#cf937e',
      innerMouthHex: '#6e342d',
      tongueHex: '#bb675e',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 41.6,
        cy: 36.2,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 37.3,
        blinkTop: 34.2,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.2,
        cy: 36.2,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.9,
        blinkTop: 34.2,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 43.8,
        top: 51.2,
        width: 12.4,
        height: 3.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'darius',
    baseId: 'darius',
    name: 'Darius',
    role: 'Operator Telepon',
    gender: 'male',
    originLabel: 'Telepon',
    themeKind: 'broadcast',
    description: 'Potongan buzz-cut rapi, kacamata persegi tipis perak, jas charcoal-obsidian, dan dasi rajut hijau zamrud.',
    avatarSrc: '/assets/anime/anime_darius_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-mike-for-telephone',
    accentLabel: 'Analitis',
    defaultMotion: 'analytical',
    faceRig: {
      skinHex: '#7e503c',
      lidSkinHex: '#6e4634',
      scleraHex: '#fcf9f5',
      lashHex: '#1a110d',
      lipHex: '#815242',
      innerMouthHex: '#43201b',
      tongueHex: '#945047',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 40.8,
        cy: 39.2,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 36.5,
        blinkTop: 37.2,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 59.0,
        cy: 39.2,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 54.7,
        blinkTop: 37.2,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 43.2,
        top: 54.8,
        width: 13.6,
        height: 3.3,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'cyrus',
    baseId: 'cyrus',
    name: 'Cyrus',
    role: 'Presenter Aula',
    gender: 'male',
    originLabel: 'Aula',
    themeKind: 'broadcast',
    description: 'Rambut espresso beruban rapi di pelipis, janggut pendek terawat, blazer slate-navy, dan dasi champagne-gold.',
    avatarSrc: '/assets/anime/anime_cyrus_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-mike-in-hall',
    accentLabel: 'Tenang',
    defaultMotion: 'calm',
    faceRig: {
      skinHex: '#d9a178',
      lidSkinHex: '#bd8c68',
      scleraHex: '#fcf9f5',
      lashHex: '#251a14',
      lipHex: '#aa7059',
      innerMouthHex: '#592922',
      tongueHex: '#aa5b50',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 41.6,
        cy: 39.0,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 37.3,
        blinkTop: 37.0,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.2,
        cy: 39.0,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 53.9,
        blinkTop: 37.0,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 44.0,
        top: 53.8,
        width: 12.0,
        height: 3.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'orion',
    baseId: 'orion',
    name: 'Orion',
    role: 'Vokal Ruang Luas',
    gender: 'male',
    originLabel: 'Antariksa',
    themeKind: 'whisper',
    description: 'Rambut midnight-blue hitam disisir rapi, mata biru cerah, jaket kerah mandarin astral-navy, dan kaus ice-silver.',
    avatarSrc: '/assets/anime/anime_orion_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-mike-in-space',
    accentLabel: 'Bisikan',
    defaultMotion: 'whisper',
    faceRig: {
      skinHex: '#f2dacd',
      lidSkinHex: '#d2beb2',
      scleraHex: '#fcf9f5',
      lashHex: '#212735',
      lipHex: '#c89b92',
      innerMouthHex: '#6c3430',
      tongueHex: '#bd6c65',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 41.2,
        cy: 35.8,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 36.9,
        blinkTop: 33.8,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      rightEye: {
        cx: 58.6,
        cy: 35.8,
        rx: 2.8,
        ry: 1.3,
        irisSrc: '',
        irisSize: 2.8,
        blinkLeft: 54.3,
        blinkTop: 33.8,
        blinkWidth: 8.6,
        blinkHeight: 4.0,
      },
      mouth: {
        left: 44.0,
        top: 51.4,
        width: 12.0,
        height: 3.1,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'robo_sleek',
    baseId: 'robo_sleek',
    name: 'Aegis',
    role: 'Unit Android Futuristik',
    gender: 'robot',
    isRobot: true,
    robotLedHex: '#40fcf8',
    robotMouthStyle: 'waveform',
    originLabel: 'Android AI',
    themeKind: 'robot',
    description: 'Android keramik putih-titanium asli dengan mata optik LED & gelombang suara digital.',
    avatarSrc: '/assets/anime/anime_robo_sleek_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-robosoft-one',
    accentLabel: 'Sintetik',
    defaultMotion: 'synthetic',
    faceRig: {
      skinHex: '#2c4152',
      lidSkinHex: '#2c4152',
      scleraHex: '#273a4a',
      lashHex: '#40fcf8',
      lipHex: '#40fcf8',
      innerMouthHex: '#263848',
      tongueHex: '#40fcf8',
      hasTeethHint: false,
      isMaleMouth: false,
      leftEye: {
        cx: 42.3,
        cy: 34.2,
        rx: 3.1,
        ry: 2.6,
        irisSrc: '',
        irisSize: 3.2,
        blinkLeft: 39.2,
        blinkTop: 31.2,
        blinkWidth: 6.2,
        blinkHeight: 6.0,
      },
      rightEye: {
        cx: 57.5,
        cy: 34.2,
        rx: 3.1,
        ry: 2.6,
        irisSrc: '',
        irisSize: 3.2,
        blinkLeft: 54.4,
        blinkTop: 31.2,
        blinkWidth: 6.2,
        blinkHeight: 6.0,
      },
      mouth: {
        left: 44.5,
        top: 41.2,
        width: 11.2,
        height: 4.0,
      },
      bodyPivotY: '84%',
    },
  },
  {
    id: 'robo_titan',
    baseId: 'robo_titan',
    name: 'Kairo',
    role: 'Unit Mecha Eksekutif',
    gender: 'robot',
    isRobot: true,
    robotLedHex: '#f5b041',
    robotMouthStyle: 'equalizer',
    originLabel: 'Mecha AI',
    themeKind: 'robot',
    description: 'Robot mecha baja gunmetal berat dengan optik LED visor & equalizer suara digital.',
    avatarSrc: '/assets/anime/anime_robo_titan_transparent.png',
    hairMaskSrc: '',
    outfitMaskSrc: '',
    hasVisemes: false,
    recommendedVoiceId: 'tts-robosoft-four',
    accentLabel: 'Mecha',
    defaultMotion: 'synthetic',
    faceRig: {
      skinHex: '#1b242b',
      lidSkinHex: '#1b242b',
      scleraHex: '#1b242b',
      lashHex: '#f5b041',
      lipHex: '#f5b041',
      innerMouthHex: '#282f34',
      tongueHex: '#f5b041',
      hasTeethHint: false,
      isMaleMouth: true,
      leftEye: {
        cx: 43.9,
        cy: 32.3,
        rx: 3.6,
        ry: 2.0,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 40.2,
        blinkTop: 30.2,
        blinkWidth: 7.4,
        blinkHeight: 4.2,
      },
      rightEye: {
        cx: 56.5,
        cy: 32.3,
        rx: 3.6,
        ry: 2.0,
        irisSrc: '',
        irisSize: 3.0,
        blinkLeft: 52.8,
        blinkTop: 30.2,
        blinkWidth: 7.4,
        blinkHeight: 4.2,
      },
      mouth: {
        left: 43.8,
        top: 39.6,
        width: 12.8,
        height: 4.6,
      },
      bodyPivotY: '86%',
    },
  },
];

const BASE_CHARACTER_MAP = new Map<BaseCharacterId, AiAnimeCharacter>(
  AI_ANIME_CHARACTERS.map((c) => [c.baseId, c])
);

const SIGNATURE_VOICE_FOR_BASE = new Set<string>([
  'tts-id',
  'tts-en',
  'tts-ja',
  'tts-zhcn',
  'tts-zhtw',
  'tts-th',
  'tts-vi',
  'tts-ar',
  'tts-he',
  'tts-tr',
  'tts-ru',
  'tts-uk',
  'tts-hi',
  'tts-ko',
  'tts-de',
  'tts-fr',
  'tts-es',
  'tts-it',
  'tts-pt',
  'tts-nl',
  'tts-pl',
  'tts-cs',
  'tts-da',
  'tts-fi',
  'tts-el',
  'tts-hu',
  'tts-no',
  'tts-ro',
  'tts-sv',
  'tts-adult-female--1-american-english-truvoice',
  'tts-adult-female--2-american-english-truvoice',
  'tts-adult-male--1-american-english-truvoice',
  'tts-adult-male--2-american-english-truvoice',
  'tts-adult-male--3-american-english-truvoice',
  'tts-adult-male--4-american-english-truvoice',
  'tts-adult-male--5-american-english-truvoice',
  'tts-adult-male--6-american-english-truvoice',
  'tts-adult-male--7-american-english-truvoice',
  'tts-adult-male--8-american-english-truvoice',
  'tts-female-whisper',
  'tts-male-whisper',
  'tts-mary',
  'tts-mary-for-telephone',
  'tts-mary-in-hall',
  'tts-mary-in-space',
  'tts-mary-in-stadium',
  'tts-mike',
  'tts-mike-for-telephone',
  'tts-mike-in-hall',
  'tts-mike-in-space',
  'noah',
  'david',
]);

// Curated anime-grade hair shades (blended cleanly via hair_mask without touching skin!)
interface HairSwatch {
  label: string;
  hex: string;
  blend?: 'color' | 'multiply' | 'soft-light' | 'hard-light';
  opacity?: number;
}

const FEMALE_HAIR_SWATCHES: HairSwatch[] = [
  { label: 'Safir Malam', hex: '#3458b8', blend: 'color', opacity: 0.92 },
  { label: 'Sakura Rose', hex: '#e0609a', blend: 'color', opacity: 0.94 },
  { label: 'Zamrud Jade', hex: '#1e9980', blend: 'color', opacity: 0.92 },
  { label: 'Ungu Amethyst', hex: '#814cc9', blend: 'color', opacity: 0.92 },
  { label: 'Emas Madu', hex: '#e09a28', blend: 'color', opacity: 0.9 },
  { label: 'Merah Crimson', hex: '#c8324c', blend: 'color', opacity: 0.92 },
  { label: 'Biru Es', hex: '#38a0dc', blend: 'color', opacity: 0.92 },
  { label: 'Tembaga Senja', hex: '#d85c28', blend: 'color', opacity: 0.9 },
  { label: 'Indigo Royal', hex: '#4650c4', blend: 'color', opacity: 0.94 },
  { label: 'Lavender', hex: '#a46ce0', blend: 'color', opacity: 0.92 },
  { label: 'Mint Turquoise', hex: '#2ab39d', blend: 'color', opacity: 0.9 },
  { label: 'Koral Hangat', hex: '#e35e58', blend: 'color', opacity: 0.92 },
  { label: 'Cokelat Espresso', hex: '#683f2c', blend: 'multiply', opacity: 0.62 },
  { label: 'Teal Samudra', hex: '#1b7f9e', blend: 'color', opacity: 0.92 },
  { label: 'Plum Anggun', hex: '#a23a7e', blend: 'color', opacity: 0.92 },
  { label: 'Perunggu Emas', hex: '#c67d2e', blend: 'color', opacity: 0.9 },
  { label: 'Slate Perak', hex: '#5f769c', blend: 'color', opacity: 0.9 },
  { label: 'Magenta Velvet', hex: '#cc3d86', blend: 'color', opacity: 0.92 },
  { label: 'Hijau Matcha', hex: '#649e46', blend: 'color', opacity: 0.88 },
  { label: 'Peach Blossom', hex: '#e88266', blend: 'color', opacity: 0.92 },
  { label: 'Biru Langit', hex: '#4f8fe0', blend: 'color', opacity: 0.92 },
  { label: 'Berry Wine', hex: '#963058', blend: 'color', opacity: 0.92 },
];

const MALE_HAIR_SWATCHES: HairSwatch[] = [
  { label: 'Biru Baja', hex: '#2c58a8', blend: 'soft-light', opacity: 0.9 },
  { label: 'Espresso Hangat', hex: '#965230', blend: 'soft-light', opacity: 0.92 },
  { label: 'Slate Perak', hex: '#8c9eb8', blend: 'soft-light', opacity: 0.88 },
  { label: 'Zamrud Tua', hex: '#247e6a', blend: 'soft-light', opacity: 0.9 },
  { label: 'Mahoni', hex: '#a6363e', blend: 'soft-light', opacity: 0.9 },
  { label: 'Indigo Gelap', hex: '#4d48b0', blend: 'soft-light', opacity: 0.92 },
  { label: 'Perunggu', hex: '#b07234', blend: 'soft-light', opacity: 0.88 },
  { label: 'Teal Malam', hex: '#22728e', blend: 'soft-light', opacity: 0.9 },
  { label: 'Plum Gelap', hex: '#823f82', blend: 'soft-light', opacity: 0.9 },
  { label: 'Olive Kalem', hex: '#54783e', blend: 'soft-light', opacity: 0.88 },
  { label: 'Kobalt Terang', hex: '#3474cc', blend: 'soft-light', opacity: 0.9 },
  { label: 'Cendana Emas', hex: '#a47a44', blend: 'soft-light', opacity: 0.88 },
  { label: 'Crimson Gelap', hex: '#992c46', blend: 'soft-light', opacity: 0.9 },
  { label: 'Biru Es', hex: '#4296c2', blend: 'soft-light', opacity: 0.88 },
  { label: 'Violet Tua', hex: '#6346a8', blend: 'soft-light', opacity: 0.9 },
  { label: 'Arang Teal', hex: '#36686e', blend: 'soft-light', opacity: 0.88 },
];

interface OutfitSwatch {
  hex: string;
  blend?: 'color' | 'multiply' | 'soft-light' | 'hard-light';
  opacity?: number;
}

const OUTFIT_SWATCHES: OutfitSwatch[] = [
  { hex: '#1d4f9e', blend: 'hard-light', opacity: 0.7 }, // Royal Navy
  { hex: '#146e5a', blend: 'hard-light', opacity: 0.72 }, // Institutional Emerald
  { hex: '#a1223e', blend: 'hard-light', opacity: 0.72 }, // Imperial Crimson
  { hex: '#5c2d96', blend: 'hard-light', opacity: 0.7 }, // Royal Amethyst
  { hex: '#12708f', blend: 'hard-light', opacity: 0.72 }, // Deep Ocean Teal
  { hex: '#b5561b', blend: 'hard-light', opacity: 0.68 }, // Terracotta Cognac
  { hex: '#364d94', blend: 'hard-light', opacity: 0.72 }, // Diplomatic Indigo
  { hex: '#406b2d', blend: 'hard-light', opacity: 0.68 }, // Olive Forest
  { hex: '#9c2d68', blend: 'hard-light', opacity: 0.7 }, // Wine Berry
  { hex: '#285e73', blend: 'hard-light', opacity: 0.72 }, // Slate Petrol
  { hex: '#804828', blend: 'hard-light', opacity: 0.68 }, // Mocha Espresso
  { hex: '#46388c', blend: 'hard-light', opacity: 0.72 }, // Midnight Violet
  { hex: '#8c6218', blend: 'hard-light', opacity: 0.68 }, // Imperial Gold-Bronze
  { hex: '#226685', blend: 'hard-light', opacity: 0.7 }, // Nordic Blue
  { hex: '#7a2c50', blend: 'hard-light', opacity: 0.7 }, // Velvet Burgundy
  { hex: '#2d7564', blend: 'hard-light', opacity: 0.7 }, // Hanbok Jade
  { hex: '#9e3c2c', blend: 'hard-light', opacity: 0.7 }, // Vermilion Silk
  { hex: '#4b5c6e', blend: 'hard-light', opacity: 0.66 }, // Steel Graphite
];

const FEMALE_BLUSH_SWATCHES: string[] = [
  '#f4a6a6',
  '#f5b09a',
  '#eba0b8',
  '#f2a38a',
  '#e89bb0',
  '#f6b8a8',
];

const IRIS_FILTERS: string[] = [
  'none',
  'hue-rotate(185deg) saturate(1.25)',
  'hue-rotate(115deg) saturate(1.18)',
  'hue-rotate(245deg) saturate(1.22)',
  'hue-rotate(325deg) saturate(1.15)',
  'hue-rotate(160deg) saturate(1.2)',
  'hue-rotate(35deg) saturate(1.2)',
  'hue-rotate(285deg) saturate(1.12)',
  'hue-rotate(205deg) saturate(1.1)',
  'saturate(0.45) brightness(1.06)',
];

// Unique persona assignment for every Language & Studio voice with cultural/country/robotic themes!
interface VoicePersonaMeta {
  name: string;
  baseId: BaseCharacterId;
  role: string;
  originLabel: string;
  themeKind: CharacterThemeKind;
  motion: VoiceMotionProfileId;
  hairHex?: string;
  hairLabel?: string;
  outfitHex?: string;
  accentHex?: string;
  secondaryHex?: string;
  tertiaryHex?: string;
  pinStyle?: CharacterPinStyle;
  baseFilter?: string;
  makeupBlushHex?: string;
  genderOverride?: 'female' | 'male' | 'robot';
}

const LANGUAGE_PERSONAS: Record<string, VoicePersonaMeta> = {
  'tts-id': {
    name: 'Hana',
    baseId: 'hana',
    role: 'Analis Utama ID',
    originLabel: 'Indonesia',
    themeKind: 'country',
    motion: 'balanced',
    accentHex: '#dc2626',
    secondaryHex: '#f8fafc',
    pinStyle: 'flag_h',
    makeupBlushHex: '#f5b09a',
  },
  'tts-en': {
    // Native British portrait with honey-blonde low chignon, pearl earrings & royal-navy blazer
    name: 'Chloe',
    baseId: 'chloe',
    role: 'Analis Global EN',
    originLabel: 'Inggris / Global',
    themeKind: 'country',
    motion: 'analytical',
    accentHex: '#1d4ed8',
    secondaryHex: '#f8fafc',
    tertiaryHex: '#dc2626',
    pinStyle: 'flag_h',
  },
  'tts-ja': {
    name: 'Rina',
    baseId: 'rina',
    role: 'Analis Emas JP',
    originLabel: 'Jepang',
    themeKind: 'country',
    motion: 'calm',
    accentHex: '#f8fafc',
    secondaryHex: '#dc2626',
    pinStyle: 'flag_circle',
    makeupBlushHex: '#eba0b8',
  },
  'tts-ko': {
    // Acoustically verified MALE (p50: 130 Hz) — native Korean portrait with glasses & knit vest
    name: 'Minjun',
    baseId: 'minjun',
    role: 'Analis Sinyal KR',
    originLabel: 'Korea Selatan',
    themeKind: 'country',
    motion: 'balanced',
    accentHex: '#f8fafc',
    secondaryHex: '#dc2626',
    tertiaryHex: '#2563eb',
    pinStyle: 'flag_circle',
  },
  'tts-zhcn': {
    name: 'Yuki',
    baseId: 'yuki',
    role: 'Analis Kuantitatif ZH',
    originLabel: 'Tiongkok',
    themeKind: 'country',
    motion: 'analytical',
    accentHex: '#dc2626',
    secondaryHex: '#facc15',
    pinStyle: 'flag_h',
    makeupBlushHex: '#f5b09a',
  },
  'tts-zhtw': {
    // Native Taiwanese portrait with espresso shoulder-length hair, jade earring & muted jade blazer
    name: 'Mei',
    baseId: 'mei',
    role: 'Mentor Swing TW',
    originLabel: 'Taiwan',
    themeKind: 'country',
    motion: 'calm',
    accentHex: '#1e40af',
    secondaryHex: '#dc2626',
    tertiaryHex: '#f8fafc',
    pinStyle: 'flag_h',
  },
  'tts-th': {
    name: 'Mika',
    baseId: 'mika',
    role: 'Pelatih Scalping TH',
    originLabel: 'Thailand',
    themeKind: 'country',
    motion: 'energetic',
    accentHex: '#dc2626',
    secondaryHex: '#f8fafc',
    tertiaryHex: '#1d4ed8',
    pinStyle: 'flag_h',
    makeupBlushHex: '#f5b09a',
  },
  'tts-vi': {
    // Native Vietnamese portrait with half-up jet-black hair & modern crimson ao dai blazer
    name: 'Linh',
    baseId: 'linh',
    role: 'Analis Intraday VI',
    originLabel: 'Vietnam',
    themeKind: 'country',
    motion: 'balanced',
    accentHex: '#dc2626',
    secondaryHex: '#facc15',
    pinStyle: 'flag_h',
  },
  'tts-hi': {
    // Native South Asian portrait with bindi, jhumka earrings & saffron blazer
    name: 'Ananya',
    baseId: 'ananya',
    role: 'Strategis Volatilitas HI',
    originLabel: 'India',
    themeKind: 'country',
    motion: 'energetic',
    accentHex: '#f97316',
    secondaryHex: '#f8fafc',
    tertiaryHex: '#15803d',
    pinStyle: 'flag_h',
  },
  'tts-ar': {
    // Acoustically verified FEMALE (p50: 219 Hz) — native emerald hijab & cream blazer portrait
    name: 'Amina',
    baseId: 'amina',
    role: 'Strategis SMC AR',
    originLabel: 'Arab',
    themeKind: 'country',
    motion: 'authoritative',
    accentHex: '#15803d',
    secondaryHex: '#f8fafc',
    tertiaryHex: '#eab308',
    pinStyle: 'flag_h',
  },
  'tts-he': {
    // Acoustically verified FEMALE (p50: 213 Hz) — native Eastern Mediterranean portrait in sapphire blazer
    name: 'Noa',
    baseId: 'noa',
    role: 'Mentor Makro HE',
    originLabel: 'Mediterania Timur',
    themeKind: 'country',
    motion: 'calm',
    accentHex: '#2563eb',
    secondaryHex: '#f8fafc',
    pinStyle: 'flag_h',
  },
  'tts-tr': {
    // Native Turkish portrait with sleek mahogany ponytail & deep teal-petrol blazer
    name: 'Selin',
    baseId: 'selin',
    role: 'Analis Momentum TR',
    originLabel: 'Turki',
    themeKind: 'country',
    motion: 'balanced',
    accentHex: '#dc2626',
    secondaryHex: '#f8fafc',
    pinStyle: 'flag_circle',
  },
  'tts-ru': {
    // Native Russian portrait with long platinum-silver-blonde hair & wine-burgundy blazer
    name: 'Anya',
    baseId: 'anya',
    role: 'Analis Struktur RU',
    originLabel: 'Rusia',
    themeKind: 'country',
    motion: 'authoritative',
    accentHex: '#f8fafc',
    secondaryHex: '#2563eb',
    tertiaryHex: '#dc2626',
    pinStyle: 'flag_h',
  },
  'tts-uk': {
    // Native Ukrainian portrait with golden-wheat crown braid & royal cobalt blazer
    name: 'Olena',
    baseId: 'olena',
    role: 'Analis Risiko UK',
    originLabel: 'Ukraina',
    themeKind: 'country',
    motion: 'balanced',
    accentHex: '#2563eb',
    secondaryHex: '#facc15',
    pinStyle: 'flag_h',
  },
  'tts-de': {
    // Native German portrait with sleek ash-blonde bob, charcoal blazer & black turtleneck
    name: 'Greta',
    baseId: 'greta',
    role: 'Analis Presisi DE',
    originLabel: 'Jerman',
    themeKind: 'country',
    motion: 'analytical',
    accentHex: '#18181b',
    secondaryHex: '#dc2626',
    tertiaryHex: '#eab308',
    pinStyle: 'flag_h',
  },
  'tts-fr': {
    // Native French portrait with wavy chestnut-auburn bob & Parisian silk foulard
    name: 'Camille',
    baseId: 'camille',
    role: 'Mentor Elegan FR',
    originLabel: 'Prancis',
    themeKind: 'country',
    motion: 'calm',
    accentHex: '#1d4ed8',
    secondaryHex: '#f8fafc',
    tertiaryHex: '#dc2626',
    pinStyle: 'flag_v',
  },
  'tts-es': {
    // Native Spanish portrait with dark wavy hair, gold hoops & crimson-terracotta blazer
    name: 'Sofia',
    baseId: 'sofia',
    role: 'Pelatih Dinamis ES',
    originLabel: 'Spanyol',
    themeKind: 'country',
    motion: 'energetic',
    accentHex: '#dc2626',
    secondaryHex: '#eab308',
    pinStyle: 'flag_h',
  },
  'tts-it': {
    // Acoustically verified MALE (p50: 122 Hz) — native bearded European portrait in olive tweed
    name: 'Marco',
    baseId: 'marco',
    role: 'Mentor Elegan IT',
    originLabel: 'Italia',
    themeKind: 'country',
    motion: 'authoritative',
    accentHex: '#15803d',
    secondaryHex: '#f8fafc',
    tertiaryHex: '#dc2626',
    pinStyle: 'flag_v',
  },
  'tts-pt': {
    // Native Portuguese/Lusophone portrait with voluminous dark curls & deep emerald blazer
    name: 'Bianca',
    baseId: 'bianca',
    role: 'Analis Tren PT',
    originLabel: 'Portugis',
    themeKind: 'country',
    motion: 'energetic',
    accentHex: '#15803d',
    secondaryHex: '#dc2626',
    tertiaryHex: '#eab308',
    pinStyle: 'flag_v',
  },
  'tts-nl': {
    // Native Dutch portrait with copper-ginger low bun, freckles & navy-slate blazer
    name: 'Lotte',
    baseId: 'lotte',
    role: 'Analis Netral NL',
    originLabel: 'Belanda',
    themeKind: 'country',
    motion: 'balanced',
    accentHex: '#dc2626',
    secondaryHex: '#f8fafc',
    tertiaryHex: '#1d4ed8',
    pinStyle: 'flag_h',
  },
  'tts-pl': {
    // Acoustically verified MALE (p50: 124 Hz) — native Polish portrait in oxblood blazer & waistcoat
    name: 'Marek',
    baseId: 'marek',
    role: 'Analis Teknis PL',
    originLabel: 'Polandia',
    themeKind: 'country',
    motion: 'analytical',
    accentHex: '#f8fafc',
    secondaryHex: '#dc2626',
    pinStyle: 'flag_h',
  },
  'tts-cs': {
    // Native Czech portrait with thin tortoiseshell glasses & deep plum-indigo blazer
    name: 'Tereza',
    baseId: 'tereza',
    role: 'Analis Data CS',
    originLabel: 'Ceko',
    themeKind: 'country',
    motion: 'analytical',
    accentHex: '#f8fafc',
    secondaryHex: '#dc2626',
    tertiaryHex: '#1d4ed8',
    pinStyle: 'flag_v',
  },
  'tts-da': {
    // Native Danish portrait with Scandinavian sandy-blonde pixie-bob & camel-taupe blazer
    name: 'Astrid',
    baseId: 'astrid',
    role: 'Mentor Tenang DA',
    originLabel: 'Denmark',
    themeKind: 'country',
    motion: 'calm',
    accentHex: '#dc2626',
    secondaryHex: '#f8fafc',
    pinStyle: 'flag_v',
  },
  'tts-fi': {
    // Native Finnish portrait with straight ash-brown hair & slate-blue Nordic blazer
    name: 'Aino',
    baseId: 'aino',
    role: 'Analis Minimal FI',
    originLabel: 'Finlandia',
    themeKind: 'country',
    motion: 'calm',
    accentHex: '#f8fafc',
    secondaryHex: '#1d4ed8',
    pinStyle: 'flag_v',
  },
  'tts-el': {
    // Native Greek portrait with dark twisted updo, hammered-gold studs & Aegean navy blazer
    name: 'Eleni',
    baseId: 'eleni',
    role: 'Analis Siklus EL',
    originLabel: 'Yunani',
    themeKind: 'country',
    motion: 'balanced',
    accentHex: '#2563eb',
    secondaryHex: '#f8fafc',
    pinStyle: 'flag_h',
  },
  'tts-hu': {
    // Native Hungarian portrait with auburn-mahogany bob & deep forest-moss olive blazer
    name: 'Klara',
    baseId: 'klara',
    role: 'Mentor Adaptif HU',
    originLabel: 'Hungaria',
    themeKind: 'country',
    motion: 'balanced',
    accentHex: '#dc2626',
    secondaryHex: '#f8fafc',
    tertiaryHex: '#15803d',
    pinStyle: 'flag_h',
  },
  'tts-no': {
    // Native Norwegian portrait with honey-ash blonde low ponytail & fjord-navy wool blazer
    name: 'Ingrid',
    baseId: 'ingrid',
    role: 'Analis Nordic NO',
    originLabel: 'Norwegia',
    themeKind: 'country',
    motion: 'calm',
    accentHex: '#dc2626',
    secondaryHex: '#1e3a8a',
    tertiaryHex: '#f8fafc',
    pinStyle: 'flag_v',
  },
  'tts-ro': {
    // Native Romanian portrait with deep chocolate-brown side-swept waves & royal-cobalt blazer
    name: 'Ilinca',
    baseId: 'ilinca',
    role: 'Analis Aktif RO',
    originLabel: 'Rumania',
    themeKind: 'country',
    motion: 'balanced',
    accentHex: '#1d4ed8',
    secondaryHex: '#facc15',
    tertiaryHex: '#dc2626',
    pinStyle: 'flag_v',
  },
  'tts-sv': {
    // Native Swedish portrait with sleek pale golden-blonde collarbone cut & midnight-blue blazer
    name: 'Maja',
    baseId: 'maja',
    role: 'Analis Kuantitatif SV',
    originLabel: 'Swedia',
    themeKind: 'country',
    motion: 'analytical',
    accentHex: '#2563eb',
    secondaryHex: '#facc15',
    pinStyle: 'flag_v',
  },
};

const STUDIO_PERSONAS: Record<string, VoicePersonaMeta> = {
  'tts-adult-female--1-american-english-truvoice': {
    // Native Studio AS female anchor portrait with espresso chin-length bob & burnt-terracotta blazer
    name: 'Claire',
    baseId: 'claire',
    role: 'Penyiar Studio #1',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    motion: 'authoritative',
    pinStyle: 'hall',
    accentHex: '#ea580c',
  },
  'tts-adult-female--2-american-english-truvoice': {
    // Native Studio AS senior male anchor portrait (acoustically verified LOW/MALE range, p50: 144 Hz)
    name: 'Raymond',
    baseId: 'raymond',
    role: 'Anchor Rendah #2',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    motion: 'calm',
    pinStyle: 'hall',
    accentHex: '#f59e0b',
  },
  'tts-adult-male--1-american-english-truvoice': {
    // Native Studio AS male anchor portrait with jet-black taper & burnt-orange tie
    name: 'Damien',
    baseId: 'damien',
    role: 'Anchor Studio #1',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    motion: 'authoritative',
    pinStyle: 'hall',
    accentHex: '#ea580c',
  },
  'tts-adult-male--2-american-english-truvoice': {
    // Native Studio AS male anchor portrait with copper-auburn waves & slate-blue suit
    name: 'Adrian',
    baseId: 'adrian',
    role: 'Anchor Studio #2',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    motion: 'balanced',
    pinStyle: 'hall',
    accentHex: '#0284c7',
  },
  'tts-adult-male--3-american-english-truvoice': {
    // Native Studio AS male chief anchor portrait with dark espresso swept hair & crimson tie
    name: 'Roman',
    baseId: 'roman',
    role: 'Anchor Studio #3',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    motion: 'authoritative',
    pinStyle: 'hall',
    accentHex: '#dc2626',
  },
  'tts-adult-male--4-american-english-truvoice': {
    // Native Studio AS South-Asian quant anchor portrait with tortoiseshell glasses & emerald blazer
    name: 'Julian',
    baseId: 'julian',
    role: 'Anchor Studio #4',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    motion: 'calm',
    pinStyle: 'hall',
    accentHex: '#10b981',
  },
  'tts-adult-male--5-american-english-truvoice': {
    // Native Studio AS male host portrait with curly coiled hair & camel-taupe suit
    name: 'Caleb',
    baseId: 'caleb',
    role: 'Anchor Studio #5',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    motion: 'energetic',
    pinStyle: 'hall',
    accentHex: '#eab308',
  },
  'tts-adult-male--6-american-english-truvoice': {
    // Native Studio AS senior silver-haired executive commentator portrait with royal-violet tie
    name: 'Grant',
    baseId: 'grant',
    role: 'Anchor Studio #6',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    motion: 'authoritative',
    pinStyle: 'hall',
    accentHex: '#8b5cf6',
  },
  'tts-adult-male--7-american-english-truvoice': {
    // Native Studio AS Vietnamese-American news anchor portrait with thin gunmetal glasses & petrol-teal suit
    name: 'Nolan',
    baseId: 'nolan',
    role: 'Anchor Berita #7',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    motion: 'analytical',
    pinStyle: 'hall',
    accentHex: '#06b6d4',
  },
  'tts-adult-male--8-american-english-truvoice': {
    // Native Studio AS Australian host portrait with sandy-honey crop & burnt-tangerine tie
    name: 'Gavin',
    baseId: 'gavin',
    role: 'Anchor Studio #8',
    originLabel: 'Studio AS',
    themeKind: 'broadcast',
    motion: 'energetic',
    pinStyle: 'hall',
    accentHex: '#f97316',
  },
  'tts-female-whisper': {
    // Native whisper-host Eurasian portrait with muted plum-violet hair & twilight-plum blazer
    name: 'Vesper',
    baseId: 'vesper',
    role: 'Vokal Bisikan Halus',
    originLabel: 'Bisikan',
    themeKind: 'whisper',
    motion: 'whisper',
    pinStyle: 'whisper',
    accentHex: '#a855f7',
  },
  'tts-male-whisper': {
    // Native whisper-host Persian-American portrait with indigo-black hair & charcoal mock-neck
    name: 'Shade',
    baseId: 'shade',
    role: 'Vokal Bisikan Dalam',
    originLabel: 'Bisikan',
    themeKind: 'whisper',
    motion: 'whisper',
    pinStyle: 'whisper',
    accentHex: '#6366f1',
  },
  'tts-mary': {
    // Native classic mentor portrait with chestnut-caramel inward waves & cognac-brown blazer
    name: 'Mary',
    baseId: 'mary',
    role: 'Mentor Klasik',
    originLabel: 'Klasik',
    themeKind: 'broadcast',
    motion: 'balanced',
    pinStyle: 'hall',
    accentHex: '#d97706',
  },
  'tts-mary-for-telephone': {
    // Native executive comms operator portrait with sleek dark ponytail & pine-emerald blazer
    name: 'Celine',
    baseId: 'celine',
    role: 'Operator Telepon',
    originLabel: 'Telepon',
    themeKind: 'broadcast',
    motion: 'analytical',
    pinStyle: 'comms',
    accentHex: '#10b981',
  },
  'tts-mary-in-hall': {
    // Native auditorium presenter portrait with dark-mahogany waves & saffron-ochre blazer
    name: 'Tessa',
    baseId: 'tessa',
    role: 'Presenter Aula',
    originLabel: 'Aula',
    themeKind: 'broadcast',
    motion: 'calm',
    pinStyle: 'hall',
    accentHex: '#f59e0b',
  },
  'tts-mary-in-space': {
    // Native orbital space-audio portrait with pale silver-ice cerulean bob & cosmic-indigo blazer
    name: 'Aurora',
    baseId: 'aurora',
    role: 'Vokal Ruang Luas',
    originLabel: 'Antariksa',
    themeKind: 'whisper',
    motion: 'whisper',
    pinStyle: 'space',
    accentHex: '#38bdf8',
  },
  'tts-mary-in-stadium': {
    // Native Colombian-American stadium announcer portrait with glossy black waves & crimson blazer
    name: 'Veronica',
    baseId: 'veronica',
    role: 'Announcer Stadion',
    originLabel: 'Stadion',
    themeKind: 'broadcast',
    motion: 'energetic',
    pinStyle: 'stadium',
    accentHex: '#ef4444',
  },
  'tts-mike': {
    // Native classic mentor portrait with brown-grey temples, tweed suit & amber-ochre tie
    name: 'Mike',
    baseId: 'mike',
    role: 'Mentor Klasik',
    originLabel: 'Klasik',
    themeKind: 'broadcast',
    motion: 'balanced',
    pinStyle: 'hall',
    accentHex: '#d97706',
  },
  'tts-mike-for-telephone': {
    // Native Nigerian-British comms specialist portrait with silver wire glasses & emerald knit tie
    name: 'Darius',
    baseId: 'darius',
    role: 'Operator Telepon',
    originLabel: 'Telepon',
    themeKind: 'broadcast',
    motion: 'analytical',
    pinStyle: 'comms',
    accentHex: '#10b981',
  },
  'tts-mike-in-hall': {
    // Native Lebanese-American auditorium host portrait with salt-and-pepper beard & champagne-gold tie
    name: 'Cyrus',
    baseId: 'cyrus',
    role: 'Presenter Aula',
    originLabel: 'Aula',
    themeKind: 'broadcast',
    motion: 'calm',
    pinStyle: 'hall',
    accentHex: '#f59e0b',
  },
  'tts-mike-in-space': {
    // Native Nordic space-telemetry narrator portrait with astral-navy mandarin jacket
    name: 'Orion',
    baseId: 'orion',
    role: 'Vokal Ruang Luas',
    originLabel: 'Antariksa',
    themeKind: 'whisper',
    motion: 'whisper',
    pinStyle: 'space',
    accentHex: '#38bdf8',
  },
  'tts-mike-in-stadium': {
    name: 'Axel',
    baseId: 'sora',
    role: 'Announcer Stadion',
    originLabel: 'Stadion',
    themeKind: 'broadcast',
    motion: 'energetic',
    pinStyle: 'stadium',
    accentHex: '#ef4444',
  },
  'tts-robosoft-one': {
    // Real sleek ceramic android robot — original Cyber Cyan LED scheme
    name: 'Aegis',
    baseId: 'robo_sleek',
    role: 'Unit Android Mk-1',
    originLabel: 'Robot Mk-1',
    themeKind: 'robot',
    genderOverride: 'robot',
    motion: 'synthetic',
    accentHex: '#22d3ee',
    secondaryHex: '#a5f3fc',
    pinStyle: 'robot',
  },
  'tts-robosoft-two': {
    // Real heavy mecha robot — Electric Blue LED scheme
    name: 'Vega',
    baseId: 'robo_titan',
    role: 'Unit Mecha Mk-2',
    originLabel: 'Robot Mk-2',
    themeKind: 'robot',
    genderOverride: 'robot',
    motion: 'synthetic',
    accentHex: '#38bdf8',
    secondaryHex: '#bae6fd',
    pinStyle: 'robot',
    baseFilter: 'hue-rotate(155deg) saturate(1.15)',
  },
  'tts-robosoft-three': {
    // Real sleek ceramic android robot — Matrix Emerald LED scheme
    name: 'Lyra',
    baseId: 'robo_sleek',
    role: 'Unit Android Mk-3',
    originLabel: 'Robot Mk-3',
    themeKind: 'robot',
    genderOverride: 'robot',
    motion: 'synthetic',
    accentHex: '#34d399',
    secondaryHex: '#a7f3d0',
    pinStyle: 'robot',
    baseFilter: 'hue-rotate(-40deg) saturate(1.15)',
  },
  'tts-robosoft-four': {
    // Acoustically verified DEEP ROBOT (p50: 108 Hz) — original Amber-Gold Mecha Titan
    name: 'Kairo',
    baseId: 'robo_titan',
    role: 'Unit Mecha Mk-4',
    originLabel: 'Robot Mk-4',
    themeKind: 'robot',
    genderOverride: 'robot',
    motion: 'synthetic',
    accentHex: '#fbbf24',
    secondaryHex: '#fde68a',
    pinStyle: 'robot',
  },
  'tts-robosoft-five': {
    // Real sleek ceramic android robot — Violet/Magenta LED scheme
    name: 'Nova',
    baseId: 'robo_sleek',
    role: 'Unit Android Mk-5',
    originLabel: 'Robot Mk-5',
    themeKind: 'robot',
    genderOverride: 'robot',
    motion: 'synthetic',
    accentHex: '#e879f9',
    secondaryHex: '#f5d0fe',
    pinStyle: 'robot',
    baseFilter: 'hue-rotate(115deg) saturate(1.2)',
  },
  'tts-robosoft-six': {
    // Acoustically verified DEEP ROBOT (p50: 101 Hz) — Crimson/Ruby Mecha Titan
    name: 'Cipher',
    baseId: 'robo_titan',
    role: 'Unit Mecha Mk-6',
    originLabel: 'Robot Mk-6',
    themeKind: 'robot',
    genderOverride: 'robot',
    motion: 'synthetic',
    accentHex: '#fb7185',
    secondaryHex: '#fecdd3',
    pinStyle: 'robot',
    baseFilter: 'hue-rotate(-36deg) saturate(1.25)',
  },
  'tts-sam': {
    name: 'Samson',
    baseId: 'marco',
    role: 'Narator Retro Klasik',
    originLabel: 'Retro 80s',
    themeKind: 'broadcast',
    motion: 'authoritative',
    hairHex: '#6e4429',
    hairLabel: 'Cokelat Retro',
    outfitHex: '#6e4b2b',
    pinStyle: 'retro',
    accentHex: '#d97706',
    baseFilter: 'sepia(0.32) contrast(1.06)',
  },
};

const ROLE_BY_MOTION: Record<VoiceMotionProfileId, string> = {
  balanced: 'Mentor Trading Seimbang',
  calm: 'Analis Swing Tenang',
  authoritative: 'Strategis Makro Tegas',
  analytical: 'Analis Kuantitatif & SMC',
  energetic: 'Pelatih Scalping Energik',
  whisper: 'Mentor Fokus Lembut',
  synthetic: 'AI Sintetik Presisi',
};

function stableHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

const FEMALE_BASE_CYCLE: BaseCharacterId[] = ['hana', 'rina', 'yuki', 'mika', 'amina', 'ananya'];
const MALE_BASE_CYCLE: BaseCharacterId[] = ['sora', 'kenji', 'minjun', 'marco'];
const FEMALE_MOTIONS: VoiceMotionProfileId[] = ['balanced', 'calm', 'analytical', 'energetic'];
const MALE_MOTIONS: VoiceMotionProfileId[] = ['analytical', 'authoritative', 'calm', 'energetic'];

export interface VoiceCharacterBundle {
  voice: TtsVoiceOption;
  character: AiAnimeCharacter;
  motion: VoiceMotionConfig;
}

function buildMotionForVoice(
  voice: TtsVoiceOption,
  motionId: VoiceMotionProfileId,
  index: number
): VoiceMotionConfig {
  const base = VOICE_MOTION_PROFILES[motionId];
  if (SIGNATURE_VOICE_FOR_BASE.has(voice.id)) return base;

  const h = stableHash(`${voice.id}:motion:${index}`);
  const jitter = (span: number) => (((h % 1000) / 1000) * 2 - 1) * span;
  const h2 = stableHash(`${voice.id}:tilt`);
  const jitter2 = (((h2 % 1000) / 1000) * 2 - 1);

  return {
    ...base,
    blinkMinMs: Math.round(Math.max(1700, base.blinkMinMs + jitter(380))),
    blinkMaxMs: Math.round(Math.max(2900, base.blinkMaxMs + jitter(520))),
    gazeRangeX: Number(Math.max(0.18, Math.min(0.46, base.gazeRangeX + jitter(0.05))).toFixed(2)),
    gazeRangeY: Number(Math.max(0.08, Math.min(0.2, base.gazeRangeY + jitter(0.02))).toFixed(2)),
    breathSpeed: Number(Math.max(0.55, Math.min(1.45, base.breathSpeed + jitter(0.12))).toFixed(2)),
    speakBouncePx: Number(Math.max(1.1, base.speakBouncePx + jitter2 * 0.45).toFixed(2)),
    speakTiltDeg: Number(Math.max(0.9, base.speakTiltDeg + jitter2 * 0.35).toFixed(2)),
  };
}

// Build a guaranteed-unique 1-to-1 character bundle for EVERY single voice in ALL_TTS_VOICES (135 voices)
const BUNDLE_BY_VOICE_ID = new Map<string, VoiceCharacterBundle>();
const CHARACTER_BY_ID = new Map<string, AiAnimeCharacter>(
  AI_ANIME_CHARACTERS.map((c) => [c.id, c])
);

(function buildUniqueVoiceCharacterCatalog() {
  const usedSignatures = new Set<string>();
  const usedNames = new Set<string>();
  let prevBaseId: BaseCharacterId | null = null;
  let prevHairHex = '';
  let prevOutfitHex = '';
  let fBaseCursor = 0;
  let mBaseCursor = 0;

  ALL_TTS_VOICES.forEach((voice, idx) => {
    const langMeta = LANGUAGE_PERSONAS[voice.id];
    const studioMeta = STUDIO_PERSONAS[voice.id];
    const explicit = langMeta || studioMeta;

    let baseId: BaseCharacterId;
    let motionId: VoiceMotionProfileId;
    let charName: string;
    let role: string;
    let originLabel: string;
    let themeKind: CharacterThemeKind;
    let charGender: 'female' | 'male' | 'robot';

    if (explicit) {
      baseId = explicit.baseId;
      motionId = explicit.motion;
      charName = explicit.name;
      role = explicit.role;
      originLabel = explicit.originLabel;
      themeKind = explicit.themeKind;
      charGender =
        explicit.genderOverride || (BASE_CHARACTER_MAP.get(baseId)?.gender === 'male' ? 'male' : 'female');
    } else if (voice.id === 'david') {
      baseId = 'kenji';
      motionId = 'authoritative';
      charName = voice.name;
      role = 'Mentor Makro Senior';
      originLabel = 'Global';
      themeKind = 'global';
      charGender = 'male';
    } else if (voice.id === 'noah') {
      baseId = 'sora';
      motionId = 'analytical';
      charName = voice.name;
      role = 'Strategis SMC';
      originLabel = 'Global';
      themeKind = 'global';
      charGender = 'male';
    } else if (voice.gender === 'male') {
      baseId = MALE_BASE_CYCLE[mBaseCursor % MALE_BASE_CYCLE.length];
      if (baseId === prevBaseId) {
        mBaseCursor++;
        baseId = MALE_BASE_CYCLE[mBaseCursor % MALE_BASE_CYCLE.length];
      }
      mBaseCursor++;
      motionId = MALE_MOTIONS[(idx + stableHash(voice.id)) % MALE_MOTIONS.length];
      charName = voice.name;
      originLabel = voice.category === 'asia' ? 'Asia Timur' : 'Global';
      themeKind = voice.category === 'asia' ? 'asia' : 'global';
      role = `${voice.category === 'asia' ? 'Mentor Asia' : 'Mentor Global'} · ${ROLE_BY_MOTION[motionId]}`;
      charGender = 'male';
    } else {
      // Strictly female base silhouette matching female audio
      baseId = FEMALE_BASE_CYCLE[fBaseCursor % FEMALE_BASE_CYCLE.length];
      if (baseId === prevBaseId) {
        fBaseCursor++;
        baseId = FEMALE_BASE_CYCLE[fBaseCursor % FEMALE_BASE_CYCLE.length];
      }
      fBaseCursor++;
      motionId = FEMALE_MOTIONS[(idx + stableHash(voice.id)) % FEMALE_MOTIONS.length];
      charName = voice.name;
      originLabel = voice.category === 'asia' ? 'Asia Timur' : 'Global';
      themeKind = voice.category === 'asia' ? 'asia' : 'global';
      role = `${voice.category === 'asia' ? 'Mentor Asia' : 'Mentor Global'} · ${ROLE_BY_MOTION[motionId]}`;
      charGender = 'female';
    }

    // Guarantee strictly unique character name across all 135 voices
    if (usedNames.has(charName.toLowerCase())) {
      charName = `${charName} ${voice.tag || idx + 1}`;
    }
    usedNames.add(charName.toLowerCase());

    const baseChar = BASE_CHARACTER_MAP.get(baseId) || AI_ANIME_CHARACTERS[0];
    const isRobotBase = Boolean(baseChar.isRobot);
    const isSignature = SIGNATURE_VOICE_FOR_BASE.has(voice.id);
    const seed = stableHash(`${voice.id}:${idx}`);

    let palette: CharacterVisualPalette | undefined;
    if (isRobotBase) {
      // Real robots NEVER receive human hair/outfit mask overlays — only clean LED hue-shifts!
      const robotSig = `${baseId}|${explicit?.baseFilter || 'original'}|robot`;
      usedSignatures.add(robotSig);
      prevHairHex = `robot-${voice.id}`;
      prevOutfitHex = `robot-${voice.id}`;
      palette = {
        id: `pal-${voice.id}`,
        label: explicit?.originLabel || 'Android AI',
        baseFilter: explicit?.baseFilter,
        accentHex: explicit?.accentHex || baseChar.robotLedHex || '#22d3ee',
        secondaryHex: explicit?.secondaryHex || '#a5f3fc',
        pinStyle: 'robot',
        swatchHex: explicit?.accentHex || baseChar.robotLedHex || '#22d3ee',
      };
    } else if (!isSignature) {
      const hairPool = baseChar.gender === 'male' ? MALE_HAIR_SWATCHES : FEMALE_HAIR_SWATCHES;
      const explicitHair = explicit?.hairHex;
      const explicitOutfit = explicit?.outfitHex;

      let chosenHairHex = explicitHair || '';
      let chosenHairLabel = explicit?.hairLabel || '';
      let chosenHairBlend: 'color' | 'multiply' | 'soft-light' | 'hard-light' =
        baseChar.gender === 'male' ? 'soft-light' : 'color';
      let chosenHairOpacity = baseChar.gender === 'male' ? 0.9 : 0.92;
      let chosenOutfitHex = explicitOutfit || '';
      let chosenOutfitBlend: 'color' | 'multiply' | 'soft-light' | 'hard-light' = 'hard-light';
      let chosenOutfitOpacity = 0.7;

      const iIdx = (Math.floor(seed / 13) + idx * 3) % IRIS_FILTERS.length;

      if (chosenHairHex && chosenOutfitHex) {
        const sig = `${baseId}|${chosenHairHex}|${chosenOutfitHex}`;
        if (!usedSignatures.has(sig)) {
          usedSignatures.add(sig);
        } else {
          chosenHairHex = '';
          chosenOutfitHex = '';
        }
      }

      if (!chosenHairHex || !chosenOutfitHex) {
        let hIdx = seed % hairPool.length;
        let oIdx = (Math.floor(seed / 7) + idx * 5) % OUTFIT_SWATCHES.length;
        for (let attempt = 0; attempt < hairPool.length * OUTFIT_SWATCHES.length; attempt++) {
          const candHair = hairPool[hIdx];
          const candOutfit = OUTFIT_SWATCHES[oIdx];
          const testHair = explicitHair || candHair.hex;
          const testOutfit = explicitOutfit || candOutfit.hex;
          const sig = `${baseId}|${testHair}|${testOutfit}`;
          if (
            !usedSignatures.has(sig) &&
            testHair !== prevHairHex &&
            testOutfit !== prevOutfitHex
          ) {
            usedSignatures.add(sig);
            chosenHairHex = testHair;
            chosenHairLabel = explicitHair ? explicit?.hairLabel || candHair.label : candHair.label;
            chosenHairBlend = explicitHair ? chosenHairBlend : candHair.blend || 'color';
            chosenHairOpacity = explicitHair ? chosenHairOpacity : candHair.opacity ?? 0.92;
            chosenOutfitHex = testOutfit;
            chosenOutfitBlend = explicitOutfit ? chosenOutfitBlend : candOutfit.blend || 'hard-light';
            chosenOutfitOpacity = explicitOutfit ? chosenOutfitOpacity : candOutfit.opacity ?? 0.7;
            break;
          }
          hIdx = (hIdx + 1) % hairPool.length;
          if (attempt % hairPool.length === hairPool.length - 1) {
            oIdx = (oIdx + 1) % OUTFIT_SWATCHES.length;
          }
        }
      }

      if (!chosenHairHex) {
        const fallbackHair = hairPool[seed % hairPool.length];
        chosenHairHex = fallbackHair.hex;
        chosenHairLabel = fallbackHair.label;
        chosenHairBlend = fallbackHair.blend || chosenHairBlend;
        chosenHairOpacity = fallbackHair.opacity ?? chosenHairOpacity;
      }
      if (!chosenOutfitHex) {
        const fallbackOutfit = OUTFIT_SWATCHES[(seed + idx) % OUTFIT_SWATCHES.length];
        chosenOutfitHex = fallbackOutfit.hex;
        chosenOutfitBlend = fallbackOutfit.blend || chosenOutfitBlend;
        chosenOutfitOpacity = fallbackOutfit.opacity ?? chosenOutfitOpacity;
      }

      prevHairHex = chosenHairHex;
      prevOutfitHex = chosenOutfitHex;

      const defaultPinStyle: CharacterPinStyle =
        voice.category === 'asia' ? 'asia' : 'none';
      const defaultBlush =
        charGender === 'female'
          ? explicit?.makeupBlushHex || FEMALE_BLUSH_SWATCHES[seed % FEMALE_BLUSH_SWATCHES.length]
          : undefined;

      palette = {
        id: `pal-${voice.id}`,
        label: chosenHairLabel,
        hairHex: chosenHairHex,
        hairBlend: chosenHairBlend,
        hairOpacity: chosenHairOpacity,
        outfitHex: chosenOutfitHex,
        outfitBlend: chosenOutfitBlend,
        outfitOpacity: chosenOutfitOpacity,
        irisFilter: IRIS_FILTERS[iIdx] === 'none' ? undefined : IRIS_FILTERS[iIdx],
        baseFilter: explicit?.baseFilter,
        makeupBlushHex: defaultBlush,
        accentHex: explicit?.accentHex || chosenOutfitHex,
        secondaryHex: explicit?.secondaryHex,
        tertiaryHex: explicit?.tertiaryHex,
        pinStyle: explicit?.pinStyle ?? defaultPinStyle,
        swatchHex: chosenHairHex,
      };
    } else {
      usedSignatures.add(`${baseId}|original|original`);
      prevHairHex = `original-${baseId}`;
      prevOutfitHex = `original-${baseId}`;
      // Signature portraits stay 100% pure original artwork with only authentic country lapel pin
      if (explicit?.pinStyle || explicit?.makeupBlushHex) {
        palette = {
          id: `pal-${voice.id}`,
          label: 'Original',
          makeupBlushHex: charGender === 'female' ? explicit.makeupBlushHex : undefined,
          accentHex: explicit.accentHex,
          secondaryHex: explicit.secondaryHex,
          tertiaryHex: explicit.tertiaryHex,
          pinStyle: explicit.pinStyle,
          swatchHex: explicit.accentHex || '#ea580c',
        };
      }
    }

    prevBaseId = baseId;

    const charId = isSignature ? baseChar.id : `voice-${voice.id}`;
    const uniqueCharacter: AiAnimeCharacter = {
      ...baseChar,
      id: charId,
      name: charName,
      role,
      gender: charGender,
      originLabel,
      themeKind,
      recommendedVoiceId: voice.id,
      defaultMotion: motionId,
      palette,
    };

    const motion = buildMotionForVoice(voice, motionId, idx);
    BUNDLE_BY_VOICE_ID.set(voice.id, { voice, character: uniqueCharacter, motion });
    CHARACTER_BY_ID.set(charId, uniqueCharacter);
  });
})();

export function resolveAiCharacter(characterId?: string | null): AiAnimeCharacter {
  const clean = typeof characterId === 'string' ? characterId.trim().toLowerCase() : '';
  return CHARACTER_BY_ID.get(clean) || AI_ANIME_CHARACTERS[0];
}

/**
 * Resolves the unique 1-to-1 Character + Motion Profile paired with any of the 135 voices.
 * Every single voice owns a distinct name, role, hair/outfit/iris visual palette, and motion tuning.
 */
export function resolveVoiceCharacterBundle(voiceId?: string | null): VoiceCharacterBundle {
  const voice = resolveTtsVoice(voiceId);
  const prebuilt = BUNDLE_BY_VOICE_ID.get(voice.id);
  if (prebuilt) return prebuilt;

  const fallback = AI_ANIME_CHARACTERS[0];
  return {
    voice,
    character: fallback,
    motion: VOICE_MOTION_PROFILES[fallback.defaultMotion],
  };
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
    counts[char.baseId] = (counts[char.baseId] || 0) + 1;
  }
  return counts;
}

export function getVoiceCountByMotionProfile(): Record<VoiceMotionProfileId, number> {
  const counts: Record<VoiceMotionProfileId, number> = {
    balanced: 0,
    calm: 0,
    authoritative: 0,
    analytical: 0,
    energetic: 0,
    whisper: 0,
    synthetic: 0,
  };
  for (const v of ALL_TTS_VOICES) {
    const m = resolveMotionForVoice(v.id);
    counts[m.id] = (counts[m.id] || 0) + 1;
  }
  return counts;
}
