import React, { useState, useMemo, useEffect } from 'react';
import { Newspaper } from 'lucide-react';

export interface NewsSourceLogoProps {
  source?: string;
  sourceLogoId?: string;
  sourceDomain?: string;
  sourceUrl?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  variant?: 'inline' | 'watermark';
  corner?: 'br' | 'tr' | 'bl' | 'tl';
  onAccent?: boolean;
  className?: string;
}

const KNOWN_SOURCE_DOMAINS: Record<string, string> = {
  // Global Crypto & Web3
  '99bitcoins': '99bitcoins.com',
  'ambcrypto': 'ambcrypto.com',
  'beincrypto': 'beincrypto.com',
  'binance': 'binance.com',
  'binance_news': 'binance.com',
  'binance news': 'binance.com',
  'bitcoin': 'news.bitcoin.com',
  'bitcoin.com': 'news.bitcoin.com',
  'bitcoinist': 'bitcoinist.com',
  'bloomingbit': 'en.bloomingbit.io',
  'coindar': 'coindar.org',
  'coindesk': 'coindesk.com',
  'coingape': 'coingape.com',
  'coinmarketcal': 'coinmarketcal.com',
  'coinpedia': 'coinpedia.org',
  'cointelegraph': 'cointelegraph.com',
  'cointelegraph-en': 'cointelegraph.com',
  'crypto briefing': 'cryptobriefing.com',
  'crypto-briefing': 'cryptobriefing.com',
  'cryptobriefing': 'cryptobriefing.com',
  'cryptonews': 'cryptonews.com',
  'cryptopotato': 'cryptopotato.com',
  'cryptoslate': 'cryptoslate.com',
  'dailyhodl': 'dailyhodl.com',
  'the daily hodl': 'dailyhodl.com',
  'decrypt': 'decrypt.co',
  'newsbtc': 'newsbtc.com',
  'the block': 'theblock.co',
  'the-block': 'theblock.co',
  'theblock': 'theblock.co',
  'u.today': 'u.today',
  'u-today': 'u.today',
  'utoday': 'u.today',
  'zycrypto': 'zycrypto.com',

  // Global Macro, Forex, Commodities & Equities
  'aastocks': 'aastocks.com',
  'aastocks_hk': 'aastocks.com',
  'action forex': 'actionforex.com',
  'babypips': 'babypips.com',
  'barchart': 'barchart.com',
  'barrons': 'barrons.com',
  "barron's": 'barrons.com',
  'benzinga': 'benzinga.com',
  'bloomberg': 'bloomberg.com',
  'bloomberg news': 'bloomberg.com',
  'bne intellinews': 'intellinews.com',
  'bne_intellinews': 'intellinews.com',
  'business line': 'thehindubusinessline.com',
  'business_line_india': 'thehindubusinessline.com',
  'businesswire': 'businesswire.com',
  'business-wire': 'businesswire.com',
  'businessworld': 'businessworld.in',
  'businessworld_india': 'businessworld.in',
  'capital.com': 'capital.com',
  'cme group': 'cmegroup.com',
  'cme_group': 'cmegroup.com',
  'cnbc': 'cnbc.com',
  'cnbc tv18': 'cnbctv18.com',
  'cnbctv': 'cnbctv18.com',
  'dailyfx': 'dailyfx.com',
  'dow jones': 'dowjones.com',
  'dow-jones': 'dowjones.com',
  'dow jones newswires': 'dowjones.com',
  'dpa-afx': 'dpa-afx.de',
  'dpa_afx': 'dpa-afx.de',
  'finance magnates': 'financemagnates.com',
  'financemagnates': 'financemagnates.com',
  'financial times': 'ft.com',
  'ft': 'ft.com',
  'forexcrunch': 'forexcrunch.com',
  'forexlive': 'investinglive.com',
  'fxempire': 'fxempire.com',
  'fxstreet': 'fxstreet.com',
  'globenewswire': 'globenewswire.com',
  'rdp-gnw': 'globenewswire.com',
  'gurufocus': 'gurufocus.com',
  'investing': 'investing.com',
  'investing.com': 'investing.com',
  'investinglive': 'investinglive.com',
  'invezz': 'invezz.com',
  'kitco': 'kitco.com',
  'mace news': 'macenews.com',
  'macenews': 'macenews.com',
  'marketbeat': 'marketbeat.com',
  'marketwatch': 'marketwatch.com',
  'mitrade': 'mitrade.com',
  'moneycontrol': 'moneycontrol.com',
  'motley fool': 'fool.com',
  'oanda': 'oanda.com',
  'pepperstone': 'pepperstone.com',
  'pr newswire': 'prnewswire.com',
  'pr_newswire': 'prnewswire.com',
  'reuters': 'reuters.com',
  'seeking alpha': 'seekingalpha.com',
  'seekingalpha': 'seekingalpha.com',
  'stocktwits': 'stocktwits.com',
  'tipranks': 'tipranks.com',
  'trading economics': 'tradingeconomics.com',
  'trading-economics': 'tradingeconomics.com',
  'wall street journal': 'wsj.com',
  'wsj': 'wsj.com',
  'yahoo finance': 'finance.yahoo.com',
  'zacks': 'zacks.com',
  'zerohedge': 'zerohedge.com',

  // Indonesian Financial Media
  'antara': 'antaranews.com',
  'bisnis': 'bisnis.com',
  'bisnis indonesia': 'bisnis.com',
  'detik': 'detik.com',
  'detikfinance': 'detik.com',
  'idx': 'idxchannel.com',
  'idx channel': 'idxchannel.com',
  'idn financials': 'idnfinancials.com',
  'idnfinancials': 'idnfinancials.com',
  'katadata': 'katadata.co.id',
  'kompas': 'kompas.com',
  'kontan': 'kontan.co.id',
  'liputan6': 'liputan6.com',
  'seputarforex': 'seputarforex.org',
  'tempo': 'tempo.co',
};

const INTERNAL_SOURCES = new Set([
  'market news',
  'warta pasar',
  'masterfx news',
  'masterfx',
  'market intel',
  'market intelligence',
]);

const MONOGRAM_PALETTE = [
  'bg-[#ea580c] text-[#ffffff]',
  'bg-[#0f766e] text-[#ffffff]',
  'bg-[#1d4ed8] text-[#ffffff]',
  'bg-[#7c3aed] text-[#ffffff]',
  'bg-[#b45309] text-[#ffffff]',
  'bg-[#be123c] text-[#ffffff]',
  'bg-[#334155] text-[#ffffff]',
  'bg-[#15803d] text-[#ffffff]',
];

function extractDomain(raw?: string): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const host = new URL(withProtocol).hostname.replace(/^www\./i, '').toLowerCase();
    if (host.includes('.') && !host.includes('tradingview.com')) {
      return host;
    }
  } catch {
    // ignore malformed URL
  }
  return '';
}

function resolveSourceDomain(
  source?: string,
  sourceLogoId?: string,
  sourceDomain?: string,
  sourceUrl?: string
): string {
  const fromExplicitDomain = extractDomain(sourceDomain);
  if (fromExplicitDomain) return fromExplicitDomain;

  const logoKey = (sourceLogoId || '').trim().toLowerCase();
  if (logoKey && KNOWN_SOURCE_DOMAINS[logoKey]) {
    return KNOWN_SOURCE_DOMAINS[logoKey];
  }

  const nameKey = (source || '').trim().toLowerCase();
  if (nameKey) {
    if (KNOWN_SOURCE_DOMAINS[nameKey]) {
      return KNOWN_SOURCE_DOMAINS[nameKey];
    }
    if (nameKey.includes('/')) {
      const firstPart = nameKey.split('/')[0].trim();
      if (KNOWN_SOURCE_DOMAINS[firstPart]) {
        return KNOWN_SOURCE_DOMAINS[firstPart];
      }
    }
    for (const [k, dom] of Object.entries(KNOWN_SOURCE_DOMAINS)) {
      if (k.length >= 4 && (nameKey.startsWith(k) || logoKey.startsWith(k))) {
        return dom;
      }
    }
  }

  const fromUrl = extractDomain(sourceUrl);
  if (fromUrl) return fromUrl;

  return '';
}

function getInitials(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9.\s]/g, ' ')
    .trim();
  if (!cleaned) return 'N';
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  const single = words[0].replace(/\./g, '');
  return single.slice(0, 2).toUpperCase();
}

function getMonogramTone(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  return MONOGRAM_PALETTE[Math.abs(hash) % MONOGRAM_PALETTE.length];
}

const SIZE_CLASSES = {
  xs: { box: 'w-4 h-4 rounded-[5px]', icon: 'w-3 h-3', text: 'text-[7.5px]' },
  sm: { box: 'w-5 h-5 rounded-[6px]', icon: 'w-3.5 h-3.5', text: 'text-[8.5px]' },
  md: { box: 'w-11 h-11 rounded-xl', icon: 'w-8 h-8', text: 'text-[18px]' },
  lg: { box: 'w-[76px] h-[76px] rounded-2xl', icon: 'w-14 h-14', text: 'text-[30px]' },
  xl: { box: 'w-28 h-28 sm:w-32 sm:h-32 rounded-3xl', icon: 'w-24 h-24', text: 'text-[44px]' },
} as const;

const CORNER_MASKS: Record<'br' | 'tr' | 'bl' | 'tl', string> = {
  br: 'radial-gradient(circle at 100% 100%, rgba(0,0,0,1) 36%, rgba(0,0,0,0.45) 68%, rgba(0,0,0,0) 100%)',
  tr: 'radial-gradient(circle at 100% 0%, rgba(0,0,0,1) 36%, rgba(0,0,0,0.45) 68%, rgba(0,0,0,0) 100%)',
  bl: 'radial-gradient(circle at 0% 100%, rgba(0,0,0,1) 36%, rgba(0,0,0,0.45) 68%, rgba(0,0,0,0) 100%)',
  tl: 'radial-gradient(circle at 0% 0%, rgba(0,0,0,1) 36%, rgba(0,0,0,0.45) 68%, rgba(0,0,0,0) 100%)',
};

export const NewsSourceLogo: React.FC<NewsSourceLogoProps> = React.memo(({
  source = '',
  sourceLogoId,
  sourceDomain,
  sourceUrl,
  size = 'sm',
  variant = 'inline',
  corner = 'br',
  onAccent = false,
  className = '',
}) => {
  const normalizedName = source.trim().toLowerCase();
  const isInternal = INTERNAL_SOURCES.has(normalizedName);

  const domain = useMemo(
    () => (isInternal ? '' : resolveSourceDomain(source, sourceLogoId, sourceDomain, sourceUrl)),
    [isInternal, source, sourceLogoId, sourceDomain, sourceUrl]
  );

  // 0 = Google S2 favicon, 1 = DuckDuckGo icon fallback, 2 = Monogram watermark/badge
  const [fallbackStage, setFallbackStage] = useState<0 | 1 | 2>(0);

  useEffect(() => {
    setFallbackStage(0);
  }, [domain]);

  const sz = SIZE_CLASSES[size];

  if (variant === 'watermark') {
    const maskGradient = CORNER_MASKS[corner];
    const wrapperStyle: React.CSSProperties = {
      WebkitMaskImage: maskGradient,
      maskImage: maskGradient,
    };

    const blendTone = onAccent
      ? 'opacity-[0.22] grayscale brightness-0 invert'
      : 'opacity-[0.18] group-hover:opacity-[0.28] dark:opacity-[0.16] dark:group-hover:opacity-[0.24] mix-blend-multiply dark:mix-blend-normal grayscale-[22%] contrast-[1.06]';

    if (isInternal || (!domain && !source.trim())) {
      return (
        <span
          aria-hidden="true"
          style={wrapperStyle}
          className={`${sz.box} pointer-events-none select-none inline-flex items-center justify-center transition-opacity duration-300 ${
            onAccent
              ? 'text-[#ffffff] opacity-[0.2]'
              : 'text-[#ea580c] dark:text-[#fb923c] opacity-[0.16] group-hover:opacity-[0.24]'
          } ${className}`}
        >
          <Newspaper className={`${sz.icon} stroke-[1.6]`} />
        </span>
      );
    }

    if (domain && fallbackStage < 2) {
      const iconPx = size === 'xl' || size === 'lg' ? 128 : 96;
      const src =
        fallbackStage === 0
          ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=${iconPx}`
          : `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`;

      return (
        <span
          aria-hidden="true"
          style={wrapperStyle}
          className={`${sz.box} pointer-events-none select-none inline-flex items-center justify-center overflow-hidden transition-opacity duration-300 ${blendTone} ${className}`}
        >
          <img
            src={src}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setFallbackStage((prev) => (prev === 0 ? 1 : 2))}
            className="w-full h-full object-contain"
          />
        </span>
      );
    }

    return (
      <span
        aria-hidden="true"
        style={wrapperStyle}
        className={`${sz.box} ${sz.text} pointer-events-none select-none inline-flex items-center justify-center font-mono-num font-black leading-none tracking-tighter transition-opacity duration-300 ${
          onAccent
            ? 'text-[#ffffff] opacity-[0.22]'
            : 'text-[#7c6f5b] dark:text-[#868993] opacity-[0.18] group-hover:opacity-[0.26]'
        } ${className}`}
      >
        {getInitials(source)}
      </span>
    );
  }

  // Seamless inline mode (no harsh boxy white card frame)
  if (isInternal || (!domain && !source.trim())) {
    return (
      <span
        aria-hidden="true"
        className={`${sz.box} inline-flex items-center justify-center shrink-0 text-[#ea580c] dark:text-[#fb923c] ${className}`}
      >
        <Newspaper className={sz.icon} />
      </span>
    );
  }

  if (domain && fallbackStage < 2) {
    const src =
      fallbackStage === 0
        ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`
        : `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`;

    return (
      <span
        aria-hidden="true"
        className={`${sz.box} inline-flex items-center justify-center shrink-0 overflow-hidden ${className}`}
      >
        <img
          src={src}
          alt=""
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFallbackStage((prev) => (prev === 0 ? 1 : 2))}
          className="w-full h-full object-contain mix-blend-multiply dark:mix-blend-normal"
        />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={`${sz.box} ${getMonogramTone(source)} ${sz.text} inline-flex items-center justify-center shrink-0 font-mono-num font-bold leading-none tracking-tighter ${className}`}
    >
      {getInitials(source)}
    </span>
  );
});

NewsSourceLogo.displayName = 'NewsSourceLogo';
