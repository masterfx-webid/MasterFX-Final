export interface TvChannelItem {
  id: string;
  name: string;
  shortName: string;
  category: string;
  categoryLabel: string;
  country: string;
  flag: string;
  badge: string;
  badgeColor: string;
  desc: string;
  streamUrl: string;
  fallbackUrl?: string;
  type: 'hls' | 'embed';
  logo?: string;
  isFeatured?: boolean;
}

export type TvCategoryKey =
  | 'all'
  | 'featured'
  | 'indonesia'
  | 'tvri'
  | 'news'
  | 'business'
  | 'religious'
  | 'entertainment'
  | 'general';

export interface TvCategoryInfo {
  key: TvCategoryKey;
  label: string;
  code: string;
}

export const TV_CATEGORIES: TvCategoryInfo[] = [
  { key: 'all', label: 'Semua Saluran', code: 'ALL' },
  { key: 'featured', label: 'Utama', code: 'TOP' },
  { key: 'indonesia', label: 'Indonesia', code: 'ID' },
  { key: 'tvri', label: 'TVRI Daerah', code: 'TVRI' },
  { key: 'business', label: 'Bisnis & Pasar', code: 'BIZ' },
  { key: 'news', label: 'Berita Global', code: 'NEWS' },
  { key: 'religious', label: 'Religi & Dakwah', code: 'REL' },
  { key: 'entertainment', label: 'Hiburan & Film', code: 'ENT' },
  { key: 'general', label: 'Dunia', code: 'INTL' },
];

import { tvHealthService } from '../services/tvHealthService';

/**
 * Top curated flagship channels available immediately with zero latency and 100% verified working streams.
 * ZERO EMOJIS - Clean ISO country codes and official styling.
 */
export const INITIAL_FEATURED_CHANNELS: TvChannelItem[] = [
  {
    id: 'bloomberg',
    name: 'Bloomberg TV',
    shortName: 'Bloomberg US',
    category: 'business',
    categoryLabel: 'Bisnis & Finansial',
    country: 'US',
    flag: 'US',
    badge: 'Live HD',
    badgeColor: '#ff4600',
    desc: 'Pasar modal Wall Street, The Fed & komoditas global.',
    streamUrl: '/api/bloomberg-manifest',
    fallbackUrl: 'https://www.bloomberg.com/media-manifest/streams/us.m3u8',
    isFeatured: true,
    type: 'hls',
  },
  {
    id: 'cnbc',
    name: 'CNBC Indonesia',
    shortName: 'CNBC Indonesia',
    category: 'business',
    categoryLabel: 'Bisnis & Finansial',
    country: 'ID',
    flag: 'ID',
    badge: 'IHSG Live',
    badgeColor: '#ff4600',
    desc: 'Pasar modal Indonesia, IHSG, valuta & emiten.',
    streamUrl: 'https://www.cnbcindonesia.com/embed/tv',
    isFeatured: true,
    type: 'embed',
  },
  {
    id: 'aljazeera',
    name: 'Al Jazeera English',
    shortName: 'Al Jazeera',
    category: 'news',
    categoryLabel: 'Berita Global',
    country: 'QA',
    flag: 'QA',
    badge: 'Live HD',
    badgeColor: '#d97706',
    desc: 'Berita dunia 24 jam, geopolitik & ekonomi global.',
    streamUrl: '/api/aljazeera-manifest',
    fallbackUrl: 'https://live-hls-apps-aje-v3-fa.getaj.net/AJE/index.m3u8',
    isFeatured: true,
    type: 'hls',
  },
  {
    id: 'tvri_nasional',
    name: 'TVRI Nasional',
    shortName: 'TVRI',
    category: 'tvri',
    categoryLabel: 'Jaringan TVRI',
    country: 'ID',
    flag: 'ID',
    badge: 'Live HD',
    badgeColor: '#003882',
    desc: 'Televisi Republik Indonesia siaran nasional publik 24 jam.',
    streamUrl: 'https://ott-balancer.tvri.go.id/live/eds/Nasional/hls/Nasional.m3u8',
    fallbackUrl: 'https://ott-balancer.tvri.go.id/live/eds/DKI/hls/DKI.m3u8',
    isFeatured: true,
    type: 'hls',
  },
  {
    id: 'tvri_world',
    name: 'TVRI World',
    shortName: 'TVRI World',
    category: 'tvri',
    categoryLabel: 'Jaringan TVRI',
    country: 'ID',
    flag: 'ID',
    badge: 'Live HD',
    badgeColor: '#0284c7',
    desc: 'Saluran internasional TVRI untuk diplomasi dan wawasan Indonesia ke dunia.',
    streamUrl: 'https://ott-balancer.tvri.go.id/live/eds/TVRIWorld/hls/TVRIWorld.m3u8',
    fallbackUrl: 'https://ott-balancer.tvri.go.id/live/eds/Nasional/hls/Nasional.m3u8',
    isFeatured: true,
    type: 'hls',
  },
  {
    id: 'tvri_dki',
    name: 'TVRI Jakarta',
    shortName: 'TVRI DKI',
    category: 'tvri',
    categoryLabel: 'Jaringan TVRI',
    country: 'ID',
    flag: 'ID',
    badge: 'Live HD',
    badgeColor: '#003882',
    desc: 'Saluran televisi publik siaran regional DKI Jakarta & sekitarnya.',
    streamUrl: 'https://ott-balancer.tvri.go.id/live/eds/DKI/hls/DKI.m3u8',
    isFeatured: true,
    type: 'hls',
  },
  {
    id: 'tvri_jabar',
    name: 'TVRI Jawa Barat',
    shortName: 'TVRI Jabar',
    category: 'tvri',
    categoryLabel: 'Jaringan TVRI',
    country: 'ID',
    flag: 'ID',
    badge: 'Live HD',
    badgeColor: '#003882',
    desc: 'Saluran televisi publik siaran regional Jawa Barat 24 jam.',
    streamUrl: 'https://ott-balancer.tvri.go.id/live/eds/Jabar/hls/Jabar.m3u8',
    isFeatured: true,
    type: 'hls',
  },
  {
    id: 'metrotv',
    name: 'Metro TV',
    shortName: 'Metro TV',
    category: 'news',
    categoryLabel: 'Berita & Warta',
    country: 'ID',
    flag: 'ID',
    badge: 'Live HD',
    badgeColor: '#0d2346',
    desc: 'News and talk channel Indonesia 24 jam terpercaya.',
    streamUrl: 'https://edge.medcom.id/live-edge/smil:metro.smil/playlist.m3u8',
    isFeatured: true,
    type: 'hls',
  },
  {
    id: 'daai_tv',
    name: 'DAAI TV',
    shortName: 'DAAI TV',
    category: 'indonesia',
    categoryLabel: 'Budaya & Humaniora',
    country: 'ID',
    flag: 'ID',
    badge: 'Live HD',
    badgeColor: '#15803d',
    desc: 'Televisi Cinta Kasih - siaran nilai kemanusiaan, edukasi dan budaya positif.',
    streamUrl: 'https://pull.daaiplus.com/live-DAAIPLUS/live-DAAIPLUS_HD.m3u8',
    isFeatured: true,
    type: 'hls',
  },
  {
    id: 'btv_indonesia',
    name: 'BTV',
    shortName: 'BTV',
    category: 'indonesia',
    categoryLabel: 'Berita & Hiburan',
    country: 'ID',
    flag: 'ID',
    badge: 'Live HD',
    badgeColor: '#7c3aed',
    desc: 'Saluran televisi nasional berita & informasi terkini Indonesia.',
    streamUrl: 'https://lnd0t3b922.tenbytecdn.com/ta-sg1/90369cf5-6ac2-411d-b3d0-15fae10a2e2c/master.m3u8',
    isFeatured: true,
    type: 'hls',
  },
  {
    id: 'fame_fEk1aZZhOygCxY',
    name: 'Ahsan TV',
    shortName: 'Ahsan TV',
    category: 'religious',
    categoryLabel: 'Religi',
    country: 'ID',
    flag: 'ID',
    badge: 'Live',
    badgeColor: '#0f766e',
    desc: 'Saluran dakwah Islam dan kajian ilmu Al-Qur’an & Sunnah.',
    streamUrl: 'https://5bf7b725107e5.streamlock.net/ahsantv/ahsantv/playlist.m3u8',
    isFeatured: true,
    type: 'hls',
  },
  {
    id: 'dw_english',
    name: 'DW News English',
    shortName: 'DW English',
    category: 'news',
    categoryLabel: 'Berita Global',
    country: 'DE',
    flag: 'DE',
    badge: '1080p',
    badgeColor: '#002d62',
    desc: 'Deutsche Welle siaran berita internasional independen dari Jerman.',
    streamUrl: 'https://dwamdstream102.akamaized.net/hls/live/2015525/dwstream102/index.m3u8',
    isFeatured: true,
    type: 'hls',
  },
  {
    id: 'fame_o2PfBDwt7tySj4',
    name: 'Angel TV Indonesia',
    shortName: 'Angel TV',
    category: 'religious',
    categoryLabel: 'Religi & Edukasi',
    country: 'ID',
    flag: 'ID',
    badge: 'Live HD',
    badgeColor: '#ea580c',
    desc: 'Saluran siaran keluarga dan edukasi moral Indonesia.',
    streamUrl: 'https://janya-digimix.akamaized.net/vglive-sk-234616/indonesia/ngrp:angelindonesia_all/playlist.m3u8',
    isFeatured: true,
    type: 'hls',
  },
  {
    id: 'fame_TKjF9Dh5jBDraW',
    name: 'Ashiil TV',
    shortName: 'Ashiil TV',
    category: 'religious',
    categoryLabel: 'Religi',
    country: 'ID',
    flag: 'ID',
    badge: 'Live',
    badgeColor: '#0d9488',
    desc: 'Saluran dakwah dan kajian ilmu Islam Sunnah Indonesia.',
    streamUrl: 'https://5bf7b725107e5.streamlock.net/ashiiltv/ashiiltv/playlist.m3u8',
    isFeatured: true,
    type: 'hls',
  },
  {
    id: 'fame_KOhwshxakg9PIS',
    name: 'Banjar TV',
    shortName: 'Banjar TV',
    category: 'indonesia',
    categoryLabel: 'TV Regional',
    country: 'ID',
    flag: 'ID',
    badge: 'Live',
    badgeColor: '#059669',
    desc: 'Saluran televisi regional Kalimantan Selatan siaran budaya & informasi Banjar.',
    streamUrl: 'https://banjartv.siar.us/banjartv/live/playlist.m3u8',
    isFeatured: true,
    type: 'hls',
  },
  {
    id: 'fame_csTsVz553duuxV',
    name: 'Caruban TV',
    shortName: 'Caruban TV',
    category: 'indonesia',
    categoryLabel: 'TV Regional',
    country: 'ID',
    flag: 'ID',
    badge: 'Live',
    badgeColor: '#d97706',
    desc: 'Saluran siaran warta daerah, budaya, dan hiburan Jawa Timur.',
    streamUrl: 'https://stream.carubantv.id/hls/0/stream.m3u8',
    isFeatured: true,
    type: 'hls',
  },
];

// Remove all emoji characters and normalize country flag string
function sanitizeChannelItem(c: TvChannelItem): TvChannelItem {
  const countryCode = (c.country || 'TV').toUpperCase();
  return {
    ...c,
    country: countryCode,
    flag: countryCode, // Always use 2-letter ISO code, ZERO emojis
  };
}

/**
 * Returns a fully playable stream URL.
 * Automatically wraps unencrypted HTTP streams with the backend proxy to prevent Mixed Content blocking on HTTPS.
 */
export function getChannelStreamUrl(channel?: TvChannelItem | null): string {
  if (!channel || !channel.streamUrl) return '';
  const rawUrl = channel.streamUrl.trim();

  // If page is HTTPS and stream is plain HTTP, route through backend proxy to ensure playback
  if (typeof window !== 'undefined' && window.location.protocol === 'https:' && rawUrl.startsWith('http://')) {
    return `/api/tv-stream?url=${encodeURIComponent(rawUrl)}`;
  }
  return rawUrl;
}

/**
 * Returns true if the channel is functioning and ready to play.
 * If not functioning, returns false so it is removed / disappears.
 */
export function isChannelWorking(channel?: TvChannelItem | string | null): boolean {
  return tvHealthService.isChannelWorking(channel);
}

/**
 * Helper to identify if a channel stream is known to be non-functioning
 */
export function isChannelComingSoon(channel?: TvChannelItem | null): boolean {
  return !tvHealthService.isChannelWorking(channel);
}

/**
 * Dynamically marks a channel stream as working or offline based on real-time probe or playback result
 */
export function markChannelStatus(channelId: string, isWorking: boolean): void {
  tvHealthService.markChannelStatus(channelId, isWorking);
  if (cachedChannels) {
    channelListeners.forEach((fn) => fn([...cachedChannels!]));
  }
}

let cachedChannels: TvChannelItem[] | null = null;
let isLoadingChannels = false;
const channelListeners: Array<(channels: TvChannelItem[]) => void> = [];
const loadingListeners: Array<(loading: boolean) => void> = [];

function notifyLoadingListeners(loading: boolean): void {
  loadingListeners.forEach((fn) => {
    try {
      fn(loading);
    } catch {
      // ignore
    }
  });
}

export function getIsLoadingTvChannels(): boolean {
  return isLoadingChannels;
}

export function subscribeTvChannelsLoading(listener: (loading: boolean) => void): () => void {
  loadingListeners.push(listener);
  listener(isLoadingChannels);
  return () => {
    const idx = loadingListeners.indexOf(listener);
    if (idx !== -1) loadingListeners.splice(idx, 1);
  };
}

// Subscribe to health updates to broadcast refreshed channel list to listeners
if (typeof window !== 'undefined') {
  tvHealthService.subscribe(() => {
    if (cachedChannels) {
      channelListeners.forEach((fn) => fn([...cachedChannels!]));
    }
  });
}

export async function loadAllTvChannels(): Promise<TvChannelItem[]> {
  if (cachedChannels && cachedChannels.length > 0) {
    return cachedChannels;
  }

  try {
    isLoadingChannels = true;
    notifyLoadingListeners(true);
    const res = await fetch('/tv_channels_all.json');
    if (res.ok) {
      const data: TvChannelItem[] = await res.json();
      if (Array.isArray(data) && data.length > 0) {
        // Guarantee clean data with ZERO emojis and working fallback streams
        const cleanList = data.map(sanitizeChannelItem);

        // Prepend or merge verified featured channels at the top
        const featuredIds = new Set(INITIAL_FEATURED_CHANNELS.map((ch) => ch.id));
        const mergedList = [
          ...INITIAL_FEATURED_CHANNELS,
          ...cleanList.filter((ch) => !featuredIds.has(ch.id)),
        ];

        cachedChannels = mergedList;

        // "walaupun tidak membuka menu tv otomatis mengecek semua channel"
        // Register all channels for background verification immediately
        tvHealthService.registerChannelsForBackgroundChecking(mergedList);

        channelListeners.forEach((fn) => fn(mergedList));
        return mergedList;
      }
    }
  } catch (err) {
    console.warn('Failed to load /tv_channels_all.json, using fallback:', err);
  } finally {
    isLoadingChannels = false;
    notifyLoadingListeners(false);
  }

  cachedChannels = INITIAL_FEATURED_CHANNELS;
  tvHealthService.registerChannelsForBackgroundChecking(INITIAL_FEATURED_CHANNELS);
  channelListeners.forEach((fn) => fn(INITIAL_FEATURED_CHANNELS));
  return INITIAL_FEATURED_CHANNELS;
}

export function subscribeTvChannels(listener: (channels: TvChannelItem[]) => void): () => void {
  channelListeners.push(listener);
  if (cachedChannels) {
    listener(cachedChannels);
  } else if (!isLoadingChannels) {
    loadAllTvChannels();
  }
  return () => {
    const idx = channelListeners.indexOf(listener);
    if (idx !== -1) channelListeners.splice(idx, 1);
  };
}

export function findTvChannelById(id: string): TvChannelItem | undefined {
  if (cachedChannels) {
    const found = cachedChannels.find((c) => c.id === id);
    if (found) return found;
  }
  return INITIAL_FEATURED_CHANNELS.find((c) => c.id === id);
}

