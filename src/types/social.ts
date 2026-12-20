export type SocialPlatform =
  | 'telegram'
  | 'whatsapp'
  | 'instagram'
  | 'tiktok'
  | 'youtube'
  | 'twitter'
  | 'facebook'
  | 'discord'
  | 'website'
  | 'threads'
  | 'other';

export interface SocialLinkItem {
  id: string;
  platform: SocialPlatform;
  title: string;
  description: string;
  url: string;
  isEnabled: boolean;
  order: number;
  badge?: string;
  customIcon?: string;
  updatedAt?: string;
}

export const DEFAULT_SOCIAL_LINKS: SocialLinkItem[] = [
  {
    id: 'soc_telegram',
    platform: 'telegram',
    title: 'Telegram Official MasterFX',
    description: 'Kanal Analisis Real-Time, Signal SMC & Edukasi Harian',
    url: 'https://t.me/masterfx_official',
    isEnabled: true,
    order: 1,
    badge: 'RESMI',
  },
  {
    id: 'soc_whatsapp',
    platform: 'whatsapp',
    title: 'WhatsApp Official Care',
    description: 'Layanan Customer Care & Konsultasi Akun VIP 24/7',
    url: 'https://wa.me/6281234567890',
    isEnabled: true,
    order: 2,
    badge: '24/7 CS',
  },
  {
    id: 'soc_instagram',
    platform: 'instagram',
    title: 'Instagram @masterfx.official',
    description: 'Infografis Pasar Finansial & Highlight Analisis Mingguan',
    url: 'https://instagram.com/masterfx.official',
    isEnabled: true,
    order: 3,
    badge: 'UPDATE',
  },
  {
    id: 'soc_tiktok',
    platform: 'tiktok',
    title: 'TikTok Edukasi @masterfx_id',
    description: 'Video Pendek Scalping Setup, Mindset & Bedah Chart',
    url: 'https://tiktok.com/@masterfx_id',
    isEnabled: true,
    order: 4,
    badge: 'KONTEN',
  },
  {
    id: 'soc_youtube',
    platform: 'youtube',
    title: 'YouTube Channel MasterFX',
    description: 'Live Market Outlook, Webinar SMC & Tutorial Lengkap',
    url: 'https://youtube.com/@masterfx_id',
    isEnabled: true,
    order: 5,
    badge: 'LIVE STREAM',
  },
  {
    id: 'soc_twitter',
    platform: 'twitter',
    title: 'X (Twitter) @MasterFX_ID',
    description: 'Flash Breaking News Makroekonomi & Sentimen Pasar',
    url: 'https://x.com/MasterFX_ID',
    isEnabled: true,
    order: 6,
    badge: 'FLASH NEWS',
  },
  {
    id: 'soc_discord',
    platform: 'discord',
    title: 'Discord VIP Community',
    description: 'Ruang Kolaborasi Trader Komunitas & Voice Room',
    url: 'https://discord.gg/masterfx',
    isEnabled: false,
    order: 7,
    badge: 'COMMUNITY',
  },
];
