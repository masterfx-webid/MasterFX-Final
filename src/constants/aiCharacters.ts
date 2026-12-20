/**
 * Client-only catalog of selectable anime AI mentor characters.
 * Do NOT import this file from server.ts or backend routes.
 */
import rinaPortrait from '../assets/images/anime_rina_mentor_1797789470857.jpg';
import soraPortrait from '../assets/images/anime_sora_mentor_1797789471609.jpg';
import yukiPortrait from '../assets/images/anime_yuki_mentor_1797789469850.jpg';
import kenjiPortrait from '../assets/images/anime_kenji_mentor_1797789470658.jpg';
import mikaPortrait from '../assets/images/anime_mika_mentor_1797789471480.jpg';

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
}

export const DEFAULT_AI_CHARACTER_ID = 'hana';

export const AI_ANIME_CHARACTERS: AiAnimeCharacter[] = [
  {
    id: 'hana',
    name: 'Hana',
    role: 'Analis Utama',
    gender: 'female',
    description: 'Mentor trading serba bisa dengan animasi bibir dan kedipan natural.',
    avatarSrc: '/assets/anime/anime_assistant_avatar.png',
    hasVisemes: true,
    recommendedVoiceId: 'tts-id',
    accentLabel: 'Lip-Sync Aktif',
  },
  {
    id: 'rina',
    name: 'Rina',
    role: 'Analis Emas & FX',
    gender: 'female',
    description: 'Rambut perak rapi, gaya tenang dan fokus pada setup presisi tinggi.',
    avatarSrc: rinaPortrait,
    hasVisemes: false,
    recommendedVoiceId: 'amy',
    accentLabel: 'Tenang',
  },
  {
    id: 'sora',
    name: 'Sora',
    role: 'Strategis SMC',
    gender: 'male',
    description: 'Mentor pria analitis untuk struktur pasar, order block, dan likuiditas.',
    avatarSrc: soraPortrait,
    hasVisemes: false,
    recommendedVoiceId: 'noah',
    accentLabel: 'Tegas',
  },
  {
    id: 'yuki',
    name: 'Yuki',
    role: 'Analis Kuantitatif',
    gender: 'female',
    description: 'Pendekatan berbasis data, probabilitas, dan manajemen risiko disiplin.',
    avatarSrc: yukiPortrait,
    hasVisemes: false,
    recommendedVoiceId: 'emma',
    accentLabel: 'Cerdas',
  },
  {
    id: 'kenji',
    name: 'Kenji',
    role: 'Mentor Makro Senior',
    gender: 'male',
    description: 'Strategis senior berwibawa untuk tren besar dan berita ekonomi global.',
    avatarSrc: kenjiPortrait,
    hasVisemes: false,
    recommendedVoiceId: 'david',
    accentLabel: 'Senior',
  },
  {
    id: 'mika',
    name: 'Mika',
    role: 'Pelatih Scalping',
    gender: 'female',
    description: 'Energik, ramah, dan cepat merangkum momentum timeframe kecil.',
    avatarSrc: mikaPortrait,
    hasVisemes: false,
    recommendedVoiceId: 'lily',
    accentLabel: 'Energik',
  },
];

export function resolveAiCharacter(characterId?: string | null): AiAnimeCharacter {
  const clean = typeof characterId === 'string' ? characterId.trim().toLowerCase() : '';
  return (
    AI_ANIME_CHARACTERS.find((c) => c.id === clean) ||
    AI_ANIME_CHARACTERS[0]
  );
}
