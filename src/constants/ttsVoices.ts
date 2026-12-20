/**
 * Complete MasterFX Voice Character Catalog (135 voices).
 * Shared safely between browser client and backend TTS proxy.
 */

export type TtsVoiceCategory = 'bahasa' | 'global' | 'asia' | 'studio';
export type TtsVoiceFormat = 'mp3' | 'json-wav';
export type TtsVoiceGender = 'female' | 'male' | 'neutral';

export interface TtsVoiceOption {
  id: string;
  name: string;
  endpoint: string;
  category: TtsVoiceCategory;
  gender: TtsVoiceGender;
  format: TtsVoiceFormat;
  description: string;
  tag: string;
}

export const DEFAULT_TTS_VOICE_ID = 'tts-id';

const GLOBAL_FEMALE_NAMES = new Set([
  'amy', 'beatrice', 'camila', 'casey', 'ella', 'emma', 'evie', 'freya',
  'hannah', 'isabella', 'isla', 'ivy', 'jennifer', 'julie', 'katrina',
  'layla', 'lily', 'mia', 'olivia', 'phoebe', 'sally', 'sophia', 'sophie', 'xena',
]);

const GLOBAL_DESCRIPTIONS: Record<string, string> = {
  amy: 'Vokal wanita jernih, hangat, dan seimbang untuk analisa harian.',
  emma: 'Artikulasi rapi dan tenang, cocok untuk strategi teknikal.',
  sophia: 'Nada profesional dan elegan layaknya penyiar finansial.',
  olivia: 'Intonasi ramah dan ekspresif untuk panduan pemula.',
  lily: 'Suara ringan dan energik untuk update scalping cepat.',
  mia: 'Vokal muda, halus, dan nyaman didengarkan lama.',
  grace: 'Suara bariton tenang, stabil, dan penuh keyakinan.',
  hannah: 'Nada natural dan komunikatif untuk tanya jawab pasar.',
  noah: 'Vokal pria tegas, modern, dan tenang untuk ulasan tren.',
  david: 'Suara bariton matang, cocok untuk mentor makro senior.',
  ethan: 'Artikulasi cepat dan presisi untuk ringkasan sinyal.',
  james: 'Nada wibawa klasik ala analis institusional.',
  leo: 'Vokal dinamis, akrab, dan mudah dipahami.',
  michael: 'Intonasi stabil dan jelas untuk evaluasi risiko.',
  henry: 'Gaya penyampaian tenang, rapi, dan terstruktur.',
  victor: 'Suara dalam dan tegas untuk sinyal eksekusi.',
};

const GLOBAL_IDS = [
  'amy', 'arthur', 'beatrice', 'camila', 'casey', 'charlie', 'david', 'dylan',
  'ella', 'emma', 'eric', 'ethan', 'evie', 'freddie', 'freya', 'grace',
  'hannah', 'henry', 'isabella', 'isla', 'ivy', 'jackson', 'jacob', 'james',
  'jennifer', 'joey', 'john', 'julie', 'justin', 'katrina', 'kevin', 'layla',
  'leo', 'lily', 'marcus', 'matthew', 'max', 'mia', 'michael', 'noah',
  'olivia', 'owen', 'paul', 'phoebe', 'quincy', 'sally', 'sam', 'scott',
  'sophia', 'sophie', 'theo', 'thomas', 'victor', 'william', 'xena',
];

const ASIA_MALE_NAMES = new Set([
  'xianran', 'xiaofeng', 'xiaohao', 'xiaojie', 'xiaolei',
  'xiaotao', 'xiaowei', 'xiaoxiang', 'xiaoze', 'xiaozhe', 'xiaozheng',
]);

const ASIA_IDS = [
  'xianran', 'xiaofei', 'xiaofeng', 'xiaohao', 'xiaohua', 'xiaojie',
  'xiaolei', 'xiaolu', 'xiaoming', 'xiaoqing', 'xiaotao', 'xiaowei',
  'xiaoxiang', 'xiaoxuan', 'xiaoxue', 'xiaoyan', 'xiaoyi', 'xiaoying',
  'xiaoyuan', 'xiaoze', 'xiaozhe', 'xiaozheng',
];

function titleCase(id: string): string {
  return id.charAt(0).toUpperCase() + id.slice(1);
}

const LANGUAGE_VOICES: TtsVoiceOption[] = [
  { id: 'tts-id', name: 'Indonesia (Default)', endpoint: '/tts/tts-id', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'ID', description: 'Suara utama Bahasa Indonesia yang jernih dan paling natural untuk mentor.' },
  { id: 'tts-en', name: 'English', endpoint: '/tts/tts-en', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'EN', description: 'Pengucapan bahasa Inggris standar internasional yang jelas.' },
  { id: 'tts-ja', name: 'Jepang', endpoint: '/tts/tts-ja', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'JA', description: 'Aksen Jepang lembut dengan artikulasi silabis rapi.' },
  { id: 'tts-ko', name: 'Korea', endpoint: '/tts/tts-ko', category: 'bahasa', gender: 'male', format: 'mp3', tag: 'KO', description: 'Vokal pria Korea halus, ritmis, dan jelas.' },
  { id: 'tts-zhcn', name: 'Mandarin (Daratan)', endpoint: '/tts/tts-zhcn', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'ZH', description: 'Pelafalan Mandarin standar Beijing.' },
  { id: 'tts-zhtw', name: 'Mandarin (Taiwan)', endpoint: '/tts/tts-zhtw', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'TW', description: 'Pelafalan Mandarin dialek Taiwan yang lembut.' },
  { id: 'tts-th', name: 'Thailand', endpoint: '/tts/tts-th', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'TH', description: 'Aksen Thailand natural dengan intonasi halus.' },
  { id: 'tts-vi', name: 'Vietnam', endpoint: '/tts/tts-vi', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'VI', description: 'Aksen Vietnam jernih dan ringan.' },
  { id: 'tts-hi', name: 'Hindi', endpoint: '/tts/tts-hi', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'HI', description: 'Aksen Hindi ekspresif dan jelas.' },
  { id: 'tts-ar', name: 'Arab', endpoint: '/tts/tts-ar', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'AR', description: 'Vokal wanita Arab standar modern yang jernih.' },
  { id: 'tts-he', name: 'Ibrani', endpoint: '/tts/tts-he', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'HE', description: 'Vokal wanita Ibrani standar yang jelas.' },
  { id: 'tts-tr', name: 'Turki', endpoint: '/tts/tts-tr', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'TR', description: 'Aksen Turki bersih dan stabil.' },
  { id: 'tts-ru', name: 'Rusia', endpoint: '/tts/tts-ru', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'RU', description: 'Aksen Rusia tegas dan jelas.' },
  { id: 'tts-uk', name: 'Ukraina', endpoint: '/tts/tts-uk', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'UK', description: 'Aksen Ukraina natural.' },
  { id: 'tts-de', name: 'Jerman', endpoint: '/tts/tts-de', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'DE', description: 'Aksen Jerman presisi dan lugas.' },
  { id: 'tts-fr', name: 'Prancis', endpoint: '/tts/tts-fr', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'FR', description: 'Aksen Prancis halus dan elegan.' },
  { id: 'tts-es', name: 'Spanyol', endpoint: '/tts/tts-es', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'ES', description: 'Aksen Spanyol hangat dan dinamis.' },
  { id: 'tts-it', name: 'Italia', endpoint: '/tts/tts-it', category: 'bahasa', gender: 'male', format: 'mp3', tag: 'IT', description: 'Vokal pria Italia melodis dan ekspresif.' },
  { id: 'tts-pt', name: 'Portugis', endpoint: '/tts/tts-pt', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'PT', description: 'Aksen Portugis santai dan ramah.' },
  { id: 'tts-nl', name: 'Belanda', endpoint: '/tts/tts-nl', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'NL', description: 'Aksen Belanda jernih dan netral.' },
  { id: 'tts-pl', name: 'Polandia', endpoint: '/tts/tts-pl', category: 'bahasa', gender: 'male', format: 'mp3', tag: 'PL', description: 'Vokal pria Polandia tegas dan standar.' },
  { id: 'tts-cs', name: 'Ceko', endpoint: '/tts/tts-cs', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'CS', description: 'Aksen Ceko jelas dan teratur.' },
  { id: 'tts-da', name: 'Denmark', endpoint: '/tts/tts-da', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'DA', description: 'Aksen Denmark tenang dan bersih.' },
  { id: 'tts-fi', name: 'Finlandia', endpoint: '/tts/tts-fi', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'FI', description: 'Aksen Finlandia datar dan rapi.' },
  { id: 'tts-el', name: 'Yunani', endpoint: '/tts/tts-el', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'EL', description: 'Aksen Yunani standar.' },
  { id: 'tts-hu', name: 'Hungaria', endpoint: '/tts/tts-hu', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'HU', description: 'Aksen Hungaria standar.' },
  { id: 'tts-no', name: 'Norwegia', endpoint: '/tts/tts-no', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'NO', description: 'Aksen Norwegia halus dan nyaman.' },
  { id: 'tts-ro', name: 'Rumania', endpoint: '/tts/tts-ro', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'RO', description: 'Aksen Rumania natural.' },
  { id: 'tts-sv', name: 'Swedia', endpoint: '/tts/tts-sv', category: 'bahasa', gender: 'female', format: 'mp3', tag: 'SV', description: 'Aksen Swedia jernih dan modern.' },
];

const GLOBAL_VOICES: TtsVoiceOption[] = GLOBAL_IDS.map((id) => {
  const isFemale = GLOBAL_FEMALE_NAMES.has(id);
  const label = titleCase(id);
  return {
    id,
    name: label,
    endpoint: `/tts/${id}`,
    category: 'global',
    gender: isFemale ? 'female' : 'male',
    format: 'mp3',
    tag: isFemale ? 'Wanita' : 'Pria',
    description:
      GLOBAL_DESCRIPTIONS[id] ||
      (isFemale
        ? `Karakter suara wanita ${label} dengan intonasi jernih dan profesional.`
        : `Karakter suara pria ${label} dengan artikulasi tegas dan stabil.`),
  };
});

const ASIA_VOICES: TtsVoiceOption[] = ASIA_IDS.map((id) => {
  const isMale = ASIA_MALE_NAMES.has(id);
  const label = titleCase(id);
  return {
    id,
    name: label,
    endpoint: `/tts/${id}`,
    category: 'asia',
    gender: isMale ? 'male' : 'female',
    format: 'mp3',
    tag: isMale ? 'Pria' : 'Wanita',
    description: isMale
      ? `Karakter vokal Asia pria ${label} yang tenang dan rapi.`
      : `Karakter vokal Asia wanita ${label} yang lembut dan jernih.`,
  };
});

const STUDIO_VOICES: TtsVoiceOption[] = [
  { id: 'tts-adult-female--1-american-english-truvoice', name: 'Studio Wanita #1', endpoint: '/tts/tts-adult-female--1-american-english-truvoice', category: 'studio', gender: 'female', format: 'json-wav', tag: 'Studio', description: 'Vokal wanita dewasa klasik jernih dengan karakter siaran.' },
  { id: 'tts-adult-female--2-american-english-truvoice', name: 'Studio Rendah #2', endpoint: '/tts/tts-adult-female--2-american-english-truvoice', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Studio', description: 'Vokal dewasa bernada rendah, tenang, dan berkarakter.' },
  { id: 'tts-adult-male--1-american-english-truvoice', name: 'Studio Pria #1', endpoint: '/tts/tts-adult-male--1-american-english-truvoice', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Studio', description: 'Vokal pria dewasa klasik yang dalam dan tegas.' },
  { id: 'tts-adult-male--2-american-english-truvoice', name: 'Studio Pria #2', endpoint: '/tts/tts-adult-male--2-american-english-truvoice', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Studio', description: 'Vokal pria dewasa bernada menengah seimbang.' },
  { id: 'tts-adult-male--3-american-english-truvoice', name: 'Studio Pria #3', endpoint: '/tts/tts-adult-male--3-american-english-truvoice', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Studio', description: 'Vokal pria dewasa lebih berat dan berwibawa.' },
  { id: 'tts-adult-male--4-american-english-truvoice', name: 'Studio Pria #4', endpoint: '/tts/tts-adult-male--4-american-english-truvoice', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Studio', description: 'Vokal pria dewasa santai dengan artikulasi ringan.' },
  { id: 'tts-adult-male--5-american-english-truvoice', name: 'Studio Pria #5', endpoint: '/tts/tts-adult-male--5-american-english-truvoice', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Studio', description: 'Vokal pria dewasa cepat dan tajam.' },
  { id: 'tts-adult-male--6-american-english-truvoice', name: 'Studio Pria #6', endpoint: '/tts/tts-adult-male--6-american-english-truvoice', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Studio', description: 'Vokal pria dewasa resonan dan kuat.' },
  { id: 'tts-adult-male--7-american-english-truvoice', name: 'Studio Pria #7', endpoint: '/tts/tts-adult-male--7-american-english-truvoice', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Studio', description: 'Vokal pria dewasa bergaya penyiar berita.' },
  { id: 'tts-adult-male--8-american-english-truvoice', name: 'Studio Pria #8', endpoint: '/tts/tts-adult-male--8-american-english-truvoice', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Studio', description: 'Vokal pria dewasa ringan dan komunikatif.' },
  { id: 'tts-female-whisper', name: 'Bisikan Wanita', endpoint: '/tts/tts-female-whisper', category: 'studio', gender: 'female', format: 'json-wav', tag: 'Efek', description: 'Efek suara wanita berbisik pelan.' },
  { id: 'tts-male-whisper', name: 'Bisikan Pria', endpoint: '/tts/tts-male-whisper', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Efek', description: 'Efek suara pria berbisik pelan.' },
  { id: 'tts-mary', name: 'Mary (Klasik)', endpoint: '/tts/tts-mary', category: 'studio', gender: 'female', format: 'json-wav', tag: 'Klasik', description: 'Karakter suara wanita klasik standar.' },
  { id: 'tts-mary-for-telephone', name: 'Mary (Telepon)', endpoint: '/tts/tts-mary-for-telephone', category: 'studio', gender: 'female', format: 'json-wav', tag: 'Efek', description: 'Karakter Mary dengan filter komunikasi telepon.' },
  { id: 'tts-mary-in-hall', name: 'Mary (Aula)', endpoint: '/tts/tts-mary-in-hall', category: 'studio', gender: 'female', format: 'json-wav', tag: 'Efek', description: 'Karakter Mary dengan gema ruang aula.' },
  { id: 'tts-mary-in-space', name: 'Mary (Ruang)', endpoint: '/tts/tts-mary-in-space', category: 'studio', gender: 'female', format: 'json-wav', tag: 'Efek', description: 'Karakter Mary dengan nuansa akustik luas.' },
  { id: 'tts-mary-in-stadium', name: 'Mary (Stadion)', endpoint: '/tts/tts-mary-in-stadium', category: 'studio', gender: 'female', format: 'json-wav', tag: 'Efek', description: 'Karakter Mary dengan efek pengeras suara stadion.' },
  { id: 'tts-mike', name: 'Mike (Klasik)', endpoint: '/tts/tts-mike', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Klasik', description: 'Karakter suara pria klasik standar.' },
  { id: 'tts-mike-for-telephone', name: 'Mike (Telepon)', endpoint: '/tts/tts-mike-for-telephone', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Efek', description: 'Karakter Mike dengan filter komunikasi telepon.' },
  { id: 'tts-mike-in-hall', name: 'Mike (Aula)', endpoint: '/tts/tts-mike-in-hall', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Efek', description: 'Karakter Mike dengan gema ruang aula.' },
  { id: 'tts-mike-in-space', name: 'Mike (Ruang)', endpoint: '/tts/tts-mike-in-space', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Efek', description: 'Karakter Mike dengan nuansa akustik luas.' },
  { id: 'tts-mike-in-stadium', name: 'Mike (Stadion)', endpoint: '/tts/tts-mike-in-stadium', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Efek', description: 'Karakter Mike dengan efek pengeras suara stadion.' },
  { id: 'tts-robosoft-one', name: 'RoboSoft 1', endpoint: '/tts/tts-robosoft-one', category: 'studio', gender: 'neutral', format: 'json-wav', tag: 'Robot', description: 'Unit AI sintetik futuristik seri 1 bernada jernih.' },
  { id: 'tts-robosoft-two', name: 'RoboSoft 2', endpoint: '/tts/tts-robosoft-two', category: 'studio', gender: 'neutral', format: 'json-wav', tag: 'Robot', description: 'Unit AI sintetik futuristik seri 2 responsif.' },
  { id: 'tts-robosoft-three', name: 'RoboSoft 3', endpoint: '/tts/tts-robosoft-three', category: 'studio', gender: 'neutral', format: 'json-wav', tag: 'Robot', description: 'Unit AI sintetik futuristik seri 3 halus.' },
  { id: 'tts-robosoft-four', name: 'RoboSoft 4', endpoint: '/tts/tts-robosoft-four', category: 'studio', gender: 'neutral', format: 'json-wav', tag: 'Robot', description: 'Unit robot berat seri 4 dengan resonansi rendah.' },
  { id: 'tts-robosoft-five', name: 'RoboSoft 5', endpoint: '/tts/tts-robosoft-five', category: 'studio', gender: 'neutral', format: 'json-wav', tag: 'Robot', description: 'Unit AI sintetik futuristik seri 5 lincah.' },
  { id: 'tts-robosoft-six', name: 'RoboSoft 6', endpoint: '/tts/tts-robosoft-six', category: 'studio', gender: 'neutral', format: 'json-wav', tag: 'Robot', description: 'Unit robot bariton seri 6 bergaya mekanik dalam.' },
  { id: 'tts-sam', name: 'Sam (Klasik)', endpoint: '/tts/tts-sam', category: 'studio', gender: 'male', format: 'json-wav', tag: 'Klasik', description: 'Suara narator klasik retro yang ikonik.' },
];

export const ALL_TTS_VOICES: TtsVoiceOption[] = [
  ...LANGUAGE_VOICES,
  ...GLOBAL_VOICES,
  ...ASIA_VOICES,
  ...STUDIO_VOICES,
];

export const TTS_VOICE_MAP: Map<string, TtsVoiceOption> = new Map(
  ALL_TTS_VOICES.map((v) => [v.id, v])
);

export const TTS_VOICE_CATEGORIES: Array<{ id: 'ALL' | TtsVoiceCategory; label: string }> = [
  { id: 'ALL', label: 'Semua' },
  { id: 'bahasa', label: 'Bahasa' },
  { id: 'global', label: 'Global' },
  { id: 'asia', label: 'Asia' },
  { id: 'studio', label: 'Studio & Efek' },
];

export function resolveTtsVoice(voiceId?: string | null): TtsVoiceOption {
  const clean = typeof voiceId === 'string' ? voiceId.trim().toLowerCase() : '';
  if (clean && TTS_VOICE_MAP.has(clean)) {
    return TTS_VOICE_MAP.get(clean)!;
  }
  return TTS_VOICE_MAP.get(DEFAULT_TTS_VOICE_ID)!;
}
