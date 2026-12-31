/**
 * MasterFX Comprehensive SEO & Structured Metadata Engine
 * Implements Google & Bing Search best practices, OpenGraph, Twitter Cards,
 * Canonical URL resolution, and Schema.org JSON-LD generation.
 */

export interface SEOConfig {
  title: string;
  description: string;
  canonicalPath?: string;
  ogType?: 'website' | 'article';
  ogImage?: string;
  keywords?: string[];
  author?: string;
  publishedTime?: string;
  modifiedTime?: string;
  section?: string;
  jsonLd?: Record<string, any> | Array<Record<string, any>>;
}

export const PRODUCTION_ORIGIN = 'https://masterfx.web.id';

let runtimeConfiguredOrigin: string | null = null;
let runtimePlatformOrigin: string | null = null;

export function normalizeAppOrigin(raw?: string | null): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'null' || trimmed === 'undefined') return null;

  const hasProtocol = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//.test(trimmed);
  const candidate = hasProtocol
    ? trimmed
    : /^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?(?:\/|$)/i.test(trimmed)
      ? `http://${trimmed}`
      : `https://${trimmed}`;

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    const hostname = parsed.hostname.toLowerCase();
    if (!hostname) return null;
    if (hostname === 'masterfx.web.id' || hostname === 'www.masterfx.web.id') {
      return PRODUCTION_ORIGIN;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function isLocalOrigin(origin: string): boolean {
  try {
    const hostname = new URL(origin).hostname.toLowerCase();
    return (
      hostname === 'localhost' ||
      hostname === '127.0.0.1' ||
      hostname === '0.0.0.0' ||
      hostname === '::1' ||
      hostname === '[::1]' ||
      hostname.endsWith('.local')
    );
  } catch {
    return false;
  }
}

function isAiStudioDevOrigin(origin: string): boolean {
  try {
    const hostname = new URL(origin).hostname.toLowerCase();
    return hostname.startsWith('ais-dev-') && hostname.endsWith('.run.app');
  } catch {
    return false;
  }
}

export function setConfiguredAppOrigin(
  configuredOrigin?: string | null,
  platformOrigin?: string | null
): void {
  const normConfigured = normalizeAppOrigin(configuredOrigin);
  const normPlatform = normalizeAppOrigin(platformOrigin);
  if (normConfigured) runtimeConfiguredOrigin = normConfigured;
  if (normPlatform) runtimePlatformOrigin = normPlatform;
}

export function resolveAppOrigin(
  configuredOrigin?: string | null,
  platformOrigin?: string | null
): string {
  const browserOrigin =
    typeof window !== 'undefined' && window.location
      ? normalizeAppOrigin(window.location.origin)
      : null;

  const viteOrigin = (() => {
    try {
      const env = (import.meta as any)?.env;
      return (
        normalizeAppOrigin(env?.VITE_APP_URL) ||
        normalizeAppOrigin(env?.VITE_PUBLIC_URL) ||
        normalizeAppOrigin(env?.VITE_SITE_URL) ||
        normalizeAppOrigin(env?.VITE_APP_DOMAIN)
      );
    } catch {
      return null;
    }
  })();

  const explicitOrigin =
    normalizeAppOrigin(configuredOrigin) ||
    viteOrigin ||
    runtimeConfiguredOrigin;

  const fallbackPlatformOrigin =
    normalizeAppOrigin(platformOrigin) || runtimePlatformOrigin;

  if (explicitOrigin && !isLocalOrigin(explicitOrigin)) {
    if (
      browserOrigin &&
      !isLocalOrigin(browserOrigin) &&
      isAiStudioDevOrigin(explicitOrigin) &&
      !isAiStudioDevOrigin(browserOrigin)
    ) {
      return browserOrigin;
    }
    return explicitOrigin;
  }

  if (browserOrigin && !isLocalOrigin(browserOrigin)) {
    return browserOrigin;
  }

  if (fallbackPlatformOrigin && !isLocalOrigin(fallbackPlatformOrigin)) {
    return fallbackPlatformOrigin;
  }

  return browserOrigin || explicitOrigin || fallbackPlatformOrigin || PRODUCTION_ORIGIN;
}

export const getBaseOrigin = (): string => {
  return resolveAppOrigin();
};

const DEFAULT_BANNER_PATH = '/assets/images/bull_bear_editorial_1791635381605.webp';

export const TAB_SEO_CONFIGS: Record<string, SEOConfig> = {
  chart: {
    title: 'MasterFX – Charting SMC & Analisis Finansial',
    description:
      'Charting pasar finansial real-time dengan Smart Money Concepts (SMC), Order Block, dan likuiditas institusi.',
    canonicalPath: '/chart',
    keywords: [
      'masterfx',
      'smart money concepts',
      'smc trading',
      'charting interaktif',
      'order block detector',
      'market structure',
      'xauusd live chart',
      'analisis teknikal',
    ],
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'MasterFX Trading & Market Intelligence',
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'All',
      url: `${PRODUCTION_ORIGIN}/chart`,
      description:
        'Platform analisis pasar finansial real-time dengan Smart Money Concepts (SMC) dan kuotasi multi-aset.',
      offers: {
        '@type': 'Offer',
        price: '0',
        priceCurrency: 'IDR',
      },
      browserRequirements: 'Requires JavaScript. HTML5 and Canvas compatible browser.',
    },
  },
  news: {
    title: 'Berita Pasar Global – MasterFX',
    description:
      'Kabar berita pasar forex, komoditas, indeks saham, dan makroekonomi terkini.',
    canonicalPath: '/news',
    keywords: [
      'berita forex hari ini',
      'berita emas dunia',
      'analisis pasar finansial',
      'sentimen pasar global',
      'berita ekonomi terkini',
      'masterfx market news',
    ],
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'Berita Pasar Global – MasterFX',
      url: `${PRODUCTION_ORIGIN}/news`,
      description:
        'Agregasi berita dan sentimen pasar finansial global terkurasi.',
    },
  },
  calendar: {
    title: 'Kalender Ekonomi Global – MasterFX',
    description:
      'Jadwal rilis indikator ekonomi, suku bunga bank sentral, dan inflasi dunia secara real-time.',
    canonicalPath: '/calendar',
    keywords: [
      'kalender ekonomi forex',
      'jadwal rilis nfp',
      'inflasi cpi as',
      'keputusan suku bunga the fed',
      'kalender makroekonomi',
      'masterfx calendar',
    ],
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: 'Kalender Ekonomi Global – MasterFX',
      url: `${PRODUCTION_ORIGIN}/calendar`,
      description:
        'Jadwal rilis data ekonomi berdampak tinggi (High-Impact) global secara real-time.',
    },
  },
  tv: {
    title: 'Live TV Finansial – MasterFX',
    description:
      'Streaming langsung saluran berita pasar modal, bisnis, dan ekonomi global.',
    canonicalPath: '/live-tv',
    keywords: [
      'live tv berita bisnis',
      'streaming cnbc indonesia',
      'kompas tv live',
      'berita ekonomi nasional',
    ],
  },
  journal: {
    title: 'MasterFX Jurnal Trading – MetaTrader MT4 & MT5',
    description:
      'Jurnal trading profesional, buku besar otomatis, kalender profit loss bulanan, dan evaluasi kinerja akun MetaTrader.',
    canonicalPath: '/journal',
    keywords: [
      'masterfx jurnal trading',
      'trading journal mt4',
      'trading journal mt5',
      'kalender profit loss trading',
      'evaluasi trading harian',
      'analisis performa forex',
      'buku jurnal metatrader',
    ],
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'MasterFX Jurnal Trading',
      url: `${PRODUCTION_ORIGIN}/journal`,
      description:
        'Pencatatan jurnal trading real-time, sinkronisasi otomatis MT4 dan MT5, kalender performa, dan evaluasi rasio trading.',
    },
  },
  mapping: {
    title: 'AI Auto-Mapping Chart Live – MasterFX',
    description:
      'Auto-mapping chart live berbasis AI dengan pilihan model, perintah khusus (Supply & Demand, SMC, Liquidity, S&R), jadwal sesi Asia/London/New York, dan interval fleksibel.',
    canonicalPath: '/mapping',
    keywords: [
      'auto mapping trading ai',
      'supply demand otomatis',
      'smc auto mapping xauusd',
      'ai chart mapping masterfx',
      'sesi asia london new york mapping',
    ],
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'MasterFX AI Auto-Mapping',
      url: `${PRODUCTION_ORIGIN}/mapping`,
      description:
        'Pemetaan otomatis chart live berbasis AI dengan kontrol perintah ketat, pemilihan model AI, serta jadwal sesi Asia, London, dan New York.',
    },
  },
  signals: {
    title: 'Robot Trading & Auto Signal Multi-Timeframe – MasterFX',
    description:
      'Robot trading & pemindai sinyal otomatis BUY/SELL non-repaint multi-timeframe dengan konfirmasi BBMA Oma Ally dan Stochastic.',
    canonicalPath: '/signals',
    keywords: [
      'robot trading forex',
      'auto signal forex',
      'signal history masterfx',
      'smart money concepts signal',
      'order block fvg signal',
      'xauusd auto signal',
      'non repaint trading signal',
    ],
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'MasterFX Robot Trading & Auto Signal',
      url: `${PRODUCTION_ORIGIN}/signals`,
      description:
        'Robot trading dan scanner sinyal otomatis independen multi-timeframe dengan histori sinyal real-data dan pelacakan TP1/TP2/TP3 serta SL berbasis OHLC.',
    },
  },
  messages: {
    title: 'Community & Sinyal Trader – MasterFX',
    description:
      'Ruang obrolan real-time dan feed sinyal trading antar trader untuk berbagi setup entry, stop loss, take profit, dan analisis market.',
    canonicalPath: '/messages',
    keywords: [
      'community trader masterfx',
      'post signal forex emas',
      'chat trading real-time',
      'komunitas trader forex emas',
      'diskusi market xauusd',
    ],
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'MasterFX Community & Sinyal Trader',
      url: `${PRODUCTION_ORIGIN}/messages`,
      description:
        'Menu Community real-time untuk saling berbalas pesan, berdiskusi, dan membagikan sinyal trading secara langsung.',
    },
  },
  account: {
    title: 'Akun Trading & Simulasi – MasterFX',
    description:
      'Kelola akun MetaTrader MT4/MT5 dan simulasi trading, saldo, ekuitas, margin bebas, serta eksekusi order secara langsung.',
    canonicalPath: '/akun',
    keywords: [
      'akun trading masterfx',
      'akun metatrader mt4 mt5',
      'simulasi trading backtest',
      'saldo ekuitas margin trading',
      'manajemen order trading',
    ],
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: 'MasterFX Akun Trading & Simulasi',
      url: `${PRODUCTION_ORIGIN}/akun`,
      description:
        'Menu Akun untuk mengelola akun MetaTrader MT4/MT5 dan simulasi trading, deposit, penarikan, posisi terbuka, dan statistik performa.',
    },
  },
  donation: {
    title: 'Donasi Komunitas & Keberlangsungan Platform – MasterFX',
    description:
      'MasterFX dibangun oleh komunitas untuk komunitas dan beroperasi berkat donasi sukarela untuk biaya hosting server, operasional, serta pengembangan berkelanjutan.',
    canonicalPath: '/donasi',
    keywords: [
      'donasi masterfx',
      'dukungan komunitas masterfx',
      'trakteer masterfx',
      'hosting server masterfx',
      'aplikasi trading komunitas',
    ],
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'WebPage',
      name: 'Donasi Komunitas MasterFX',
      url: `${PRODUCTION_ORIGIN}/donasi`,
      description:
        'Halaman dukungan donasi komunitas untuk pembiayaan hosting server, operasional platform, dan pengembangan berkelanjutan MasterFX.',
    },
  },
};

/**
 * Updates DOM title, meta tags, OpenGraph, Twitter cards, canonical links, and JSON-LD
 */
export function updateDocumentSEO(config: SEOConfig): void {
  if (typeof document === 'undefined') return;

  try {
    // 1. Document Title
    if (config.title) {
      document.title = config.title;
    }

    const origin = getBaseOrigin();
    const fullCanonicalUrl = config.canonicalPath
      ? `${origin}${config.canonicalPath.startsWith('/') ? config.canonicalPath : `/${config.canonicalPath}`}`
      : `${origin}${window.location.pathname}`;

    // 2. Canonical Link
    let canonicalTag = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (!canonicalTag) {
      canonicalTag = document.createElement('link');
      canonicalTag.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalTag);
    }
    canonicalTag.setAttribute('href', fullCanonicalUrl);

    // 3. Meta Helper
    const setMeta = (nameAttr: 'name' | 'property', key: string, content: string) => {
      let el = document.querySelector(`meta[${nameAttr}="${key}"]`) as HTMLMetaElement | null;
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(nameAttr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    // 4. Standard Metadata
    if (config.description) {
      setMeta('name', 'description', config.description);
    }

    setMeta('name', 'robots', 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
    setMeta('name', 'author', config.author || 'MasterFX Market Intelligence Team');

    if (config.keywords && config.keywords.length > 0) {
      setMeta('name', 'keywords', config.keywords.join(', '));
    }

    // 5. OpenGraph Tags
    setMeta('property', 'og:title', config.title);
    setMeta('property', 'og:description', config.description);
    setMeta('property', 'og:url', fullCanonicalUrl);
    setMeta('property', 'og:type', config.ogType || 'website');
    setMeta('property', 'og:site_name', 'MasterFX');
    setMeta('property', 'og:locale', 'id_ID');

    const ogImage = config.ogImage || `${origin}${DEFAULT_BANNER_PATH}`;
    setMeta('property', 'og:image', ogImage);
    setMeta('property', 'og:image:type', ogImage.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
    setMeta('property', 'og:image:width', '1280');
    setMeta('property', 'og:image:height', '720');
    setMeta('property', 'og:image:alt', config.title);

    if (config.publishedTime) {
      setMeta('property', 'article:published_time', config.publishedTime);
    }
    if (config.modifiedTime) {
      setMeta('property', 'article:modified_time', config.modifiedTime);
    }
    if (config.section) {
      setMeta('property', 'article:section', config.section);
    }

    // 6. Twitter Card Tags
    setMeta('name', 'twitter:card', 'summary_large_image');
    setMeta('name', 'twitter:title', config.title);
    setMeta('name', 'twitter:description', config.description);
    setMeta('name', 'twitter:image', ogImage);
    setMeta('name', 'twitter:image:alt', config.title);

    // 7. Dynamic JSON-LD Structured Data
    if (config.jsonLd) {
      const scriptId = 'masterfx-dynamic-jsonld';
      let jsonLdScript = document.getElementById(scriptId) as HTMLScriptElement | null;
      if (!jsonLdScript) {
        jsonLdScript = document.createElement('script');
        jsonLdScript.id = scriptId;
        jsonLdScript.type = 'application/ld+json';
        document.head.appendChild(jsonLdScript);
      }
      const rawJsonLd = JSON.stringify(config.jsonLd);
      jsonLdScript.textContent =
        origin !== PRODUCTION_ORIGIN
          ? rawJsonLd.split(PRODUCTION_ORIGIN).join(origin)
          : rawJsonLd;
    }
  } catch (err) {
    console.warn('[SEO] Failed to update document metadata:', err);
  }
}
