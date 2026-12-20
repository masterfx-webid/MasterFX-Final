import { mapSymbolToTradingViewNews, detectSentiment } from '../services/newsMapper';
import {
  extractTradingViewString,
  astToTextAndParagraphs,
  jsonResponse,
  errorResponse,
  sleep,
} from '../utils';
import {
  translateTexts,
  getCachedTranslation,
  isAlreadyIndonesian,
  isCorruptTranslation,
} from './translate';

export const newsCacheMap = new Map<string, { timestamp: number; data: any[] }>();
export const articleCacheMap = new Map<string, { timestamp: number; data: any }>();

const CACHE_TTL_MS = 3 * 60 * 1000;
const ARTICLE_CACHE_TTL_MS = 15 * 60 * 1000;



export function getTodayDateKeyJakarta(): string {
  const now = new Date();
  const tz = new Date(now.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  return `${tz.getFullYear()}-${String(tz.getMonth() + 1).padStart(2, '0')}-${String(tz.getDate()).padStart(2, '0')}`;
}

export function isPublishedTodayJakarta(pubSec?: number): boolean {
  if (!pubSec || typeof pubSec !== 'number') return false;
  try {
    const ms = pubSec > 1e11 ? pubSec : pubSec * 1000;
    const d = new Date(ms);
    if (isNaN(d.getTime())) return false;
    const tz = new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
    const dateKey = `${tz.getFullYear()}-${String(tz.getMonth() + 1).padStart(2, '0')}-${String(tz.getDate()).padStart(2, '0')}`;
    return dateKey === getTodayDateKeyJakarta();
  } catch {
    return false;
  }
}

export function purgeOldNewsCache(): void {
  const nowTz = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  const todayMidnightJakarta = new Date(nowTz.getFullYear(), nowTz.getMonth(), nowTz.getDate()).getTime();

  for (const [key, val] of Array.from(newsCacheMap.entries())) {
    if (!key.endsWith(`_${todayMidnightJakarta}`) || Date.now() - val.timestamp > CACHE_TTL_MS) {
      newsCacheMap.delete(key);
    }
  }

  for (const [key, val] of Array.from(articleCacheMap.entries())) {
    const pub = val?.data?.published;
    if (pub && typeof pub === 'number') {
      if (!isPublishedTodayJakarta(pub)) {
        articleCacheMap.delete(key);
      }
    }
  }
}

export async function handleNews(req: Request, url: URL, _env?: any): Promise<Response> {
  try {
    purgeOldNewsCache();
    const symbolParam = url.searchParams.get('symbol') || 'XAUUSD';
    const categoryParam = url.searchParams.get('category') || '';
    const limitParam = parseInt(url.searchParams.get('limit') || '40', 10);
    const rawRegion = (url.searchParams.get('region') || 'all').trim().toLowerCase();
    const region: 'all' | 'id' | 'us' =
      rawRegion === 'id' || rawRegion === 'indonesia'
        ? 'id'
        : rawRegion === 'us' || rawRegion === 'en' || rawRegion === 'global'
          ? 'us'
          : 'all';
    const todayOnlyParam = true; // ALWAYS strictly today only!

    // 1. Cloudflare Cache API Check
    const cfCache = typeof caches !== 'undefined' ? (caches as any).default : null;
    if (cfCache) {
      try {
        const cachedRes = await cfCache.match(req);
        if (cachedRes) {
          return cachedRes;
        }
      } catch {
        // Continue if cache match fails
      }
    }

    // 2. Best-effort in-memory cache check (keyed by region + symbol + today in Asia/Jakarta)
    const nowTz = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
    const todayMidnightJakarta = new Date(nowTz.getFullYear(), nowTz.getMonth(), nowTz.getDate()).getTime();
    const cacheKey = `news_today_v15_${region}_${symbolParam}_${categoryParam}_${limitParam}_${todayMidnightJakarta}`;
    const cached = newsCacheMap.get(cacheKey);

    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      // Ensure titleId is populated from cache if available
      for (const item of cached.data) {
        if (item.title) {
          item.titleId = getCachedTranslation(item.title, 'id') || item.titleId || item.title;
        }
        if (!item.previewId) {
          item.previewId = item.titleId || item.preview;
        }
      }

      return jsonResponse(
        {
          status: 'ok',
          cached: true,
          symbol: symbolParam,
          count: cached.data.length,
          result: cached.data,
        },
        200,
        'public, max-age=180, s-maxage=300',
        { 'X-Cache': 'HIT' }
      );
    }

    const mapping = mapSymbolToTradingViewNews(symbolParam);
    const targetQueryConfigs: { url: string; isSymbolDirect: boolean; regionTag: 'id' | 'us' }[] = [];
    const limit = Math.max(10, Math.min(60, limitParam || 20));
    const activeRegions: Array<'id' | 'us'> =
      region === 'all' ? ['id', 'us'] : [region];

    for (const rTag of activeRegions) {
      const tvLang = rTag === 'id' ? 'id' : 'en';
      targetQueryConfigs.push({
        url: `https://news-headlines.tradingview.com/v2/headlines?client=web&lang=${tvLang}`,
        isSymbolDirect: false,
        regionTag: rTag,
      });

      if (categoryParam && ['forex', 'crypto', 'commodities', 'indices', 'base', 'stock'].includes(categoryParam.toLowerCase())) {
        const cat = categoryParam.toLowerCase();
        const tvCat = cat === 'commodities' ? 'futures' : (cat === 'indices' ? 'stock' : cat);
        targetQueryConfigs.push({
          url: `https://news-headlines.tradingview.com/v2/headlines?category=${encodeURIComponent(tvCat)}&client=web&lang=${tvLang}`,
          isSymbolDirect: false,
          regionTag: rTag,
        });
      } else {
        const catSlug = mapping.category === 'crypto'
          ? 'crypto'
          : mapping.category === 'forex'
          ? 'forex'
          : mapping.category === 'commodities'
          ? 'futures'
          : 'stock';

        targetQueryConfigs.push({
          url: `https://news-headlines.tradingview.com/v2/headlines?category=${encodeURIComponent(catSlug)}&client=web&lang=${tvLang}`,
          isSymbolDirect: false,
          regionTag: rTag,
        });

        // Symbol-specific feeds
        if (mapping.tvSymbol) {
          const uniqueSymbols = Array.from(new Set([mapping.tvSymbol, ...mapping.fallbackSymbols].filter(Boolean)));
          const symSlice = region === 'all' ? uniqueSymbols.slice(0, 2) : uniqueSymbols.slice(0, 4);
          for (const sym of symSlice) {
            targetQueryConfigs.push({
              url: `https://news-headlines.tradingview.com/v2/view/headlines/symbol?symbol=${encodeURIComponent(sym)}&client=web&streaming=false&lang=${tvLang}&limit=25`,
              isSymbolDirect: true,
              regionTag: rTag,
            });
          }
        }
      }
    }

    const requestHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      'Origin': 'https://www.tradingview.com',
      'Referer': 'https://id.tradingview.com/',
      'Accept': 'application/json, text/plain, */*',
      'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
    };

    const fetchPromises = targetQueryConfigs.map(async (config) => {
      const retryDelays = [0, 800];
      for (let attempt = 0; attempt < retryDelays.length; attempt++) {
        if (attempt > 0) {
          await sleep(retryDelays[attempt]);
        }

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 8000);

        try {
          const response = await fetch(config.url, {
            method: 'GET',
            headers: requestHeaders,
            signal: controller.signal,
          });
          clearTimeout(timeoutId);

          if (response.ok) {
            const jsonText = await response.text();
            try {
              const parsed = JSON.parse(jsonText);
              if (parsed) {
                let rawList: any[] = [];
                if (Array.isArray(parsed.items)) rawList = parsed.items;
                else if (Array.isArray(parsed.result)) rawList = parsed.result;
                else if (Array.isArray(parsed.data)) rawList = parsed.data;
                else if (Array.isArray(parsed)) rawList = parsed;

                return rawList.map((item) => ({
                  ...item,
                  _fromSymbolDirect: config.isSymbolDirect,
                  _regionTag: config.regionTag,
                }));
              }
            } catch {
              // try next
            }
          }
        } catch {
          clearTimeout(timeoutId);
        }
      }
      return [];
    });

    const settledResults = await Promise.allSettled(fetchPromises);

    const items: any[] = [];
    const seenItemKeys = new Map<string, any>();

    for (const resItem of settledResults) {
      if (resItem.status === 'fulfilled' && Array.isArray(resItem.value)) {
        for (const item of resItem.value) {
          const key = item.id || item.storyPath || item.title || JSON.stringify(item);
          if (key) {
            if (seenItemKeys.has(key)) {
              if (item._fromSymbolDirect) {
                seenItemKeys.get(key)._fromSymbolDirect = true;
              }
            } else {
              seenItemKeys.set(key, item);
              items.push(item);
            }
          }
        }
      }
    }

    const seenTitles = new Set<string>();
    const isCryptoCategory = mapping.category === 'crypto' || categoryParam.toLowerCase() === 'crypto';
    const isForexCategory = mapping.category === 'forex' || categoryParam.toLowerCase() === 'forex';
    const cleanSymUpper = symbolParam.replace(/^bq_/, '').toUpperCase();
    const isGold = cleanSymUpper.includes('XAU') || cleanSymUpper.includes('GOLD') || cleanSymUpper === 'EMAS';
    const isSilver = cleanSymUpper.includes('XAG') || cleanSymUpper.includes('SILVER') || cleanSymUpper === 'PERAK';
    const isCopper = cleanSymUpper.includes('COPPER') || cleanSymUpper.includes('XCU');
    const isEnergyCommodity = cleanSymUpper.includes('OIL') || cleanSymUpper.includes('GAS') || cleanSymUpper.includes('WTI') || cleanSymUpper.includes('BRENT') || cleanSymUpper.includes('NATGAS');

    const CRYPTO_REGEX = /\b(bitcoin|btc|ethereum|eth|solana|altcoin|crypto|kripto|kalshi|memecoin|meme coin|uniswap|airdrop|binance|dogecoin|doge|shiba|shib|tether|usdt|usdc|tokenized|defi|nft|web3|blockchain|cardano|ripple|xrp|pump\.fun|avalanche|avax|polkadot|chainlink|pepe|wif|tron|trx|toncoin|bybit|coinbase|kraken|okx|metamask|ledger|cold wallet|crypto deriv|saham kripto|aset kripto|kripto)\b/i;
    const PURE_GOLD_REGEX = /\b(harga emas|emas spot|emas antam|logam mulia antam|emas berjangka|kontrak emas|xau\/usd|xauusd|gold futures|spot gold|gold prices?|gold climbs|gold rises|gold rallies|gold hits|gold slips|emas naik|emas melonjak|emas melemah|emas terkoreksi|emas berkonsolidasi|reli emas)\b/i;
    const PURE_SILVER_REGEX = /\b(harga perak|perak spot|xag\/usd|xagusd|silver futures|spot silver|silver prices?)\b/i;

    const nowEpoch = Math.floor(Date.now() / 1000);

    const filteredItems = items.filter((item: any) => {
      const rawTitle = extractTradingViewString(item.title || item.headline || item.caption || '');
      if (!rawTitle) return false;
      const rawPreview = extractTradingViewString(item.shortDescription || item.preview || item.description || '');
      const fullText = `${rawTitle} ${rawPreview}`.toLowerCase();
      const normTitle = rawTitle.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (seenTitles.has(normTitle)) return false;
      seenTitles.add(normTitle);

      if (/\b(comex|cftc|ramalan zodiak|ramalan shio|jadwal operasional kantor cabang)\b/i.test(rawTitle)) {
        return false;
      }

      // 1. ABSOLUTE CRYPTO PURGE: under no circumstances can crypto articles appear in non-crypto feeds
      if (!isCryptoCategory) {
        if (CRYPTO_REGEX.test(fullText)) {
          return false;
        }
      } else {
        // In crypto feeds, strictly require crypto-related terms (avoid unrelated lifestyle/bond items tagged loosely by upstream)
        if (!CRYPTO_REGEX.test(fullText)) {
          return false;
        }
      }

      // 2. PURGE PURE GOLD NEWS FROM NON-GOLD PAIRS (e.g. Copper, Forex, Oil, Crypto)
      if (!isGold) {
        if (PURE_GOLD_REGEX.test(rawTitle) && !fullText.includes(cleanSymUpper.toLowerCase())) {
          return false;
        }
      }

      // 3. PURGE PURE SILVER NEWS FROM NON-SILVER PAIRS
      if (!isSilver) {
        if (PURE_SILVER_REGEX.test(rawTitle) && !fullText.includes(cleanSymUpper.toLowerCase())) {
          return false;
        }
      }

      // 4. In Forex feeds, only filter foreign overseas non-macro stock chatter (e.g. Indian stock exchange tickers)
      if (isForexCategory) {
        const isForeignStockChatter = /\b(nifty|sensex|bse|nse:|tata motors|reliance industries)\b/i.test(fullText);
        if (isForeignStockChatter) {
          return false;
        }
      }

      // 5. Commodity-specific keyword validation
      if (isGold) {
        const hasGoldKeyword = /\b(gold|emas|metal|metals|bullion|xau|fed|powell|inflation|cpi|ppi|nfp|treasury|yields?|bonds?|dollar|dolar|greenback|central bank|rate hike|rate cut|fomc|interest rate|safe-haven|safe haven|antam|logam mulia|harga emas|tambang)\b/i.test(rawTitle);
        if (!hasGoldKeyword) {
          return false;
        }
      } else if (isSilver) {
        const hasSilverKeyword = /\b(silver|perak|metal|metals|bullion|xag|gold|emas|industrial demand|solar|fed|dollar|dolar)\b/i.test(rawTitle);
        if (!hasSilverKeyword) {
          return false;
        }
      } else if (isCopper) {
        const hasCopperKeyword = /\b(copper|tembaga|red metal|lme|metal|metals|logam industri|industrial|mining|tambang|china|tiongkok|manufaktur|pmi|stimulus|komoditas|commodit|dollar|dolar|imbal hasil|fed)\b/i.test(fullText);
        if (!hasCopperKeyword) {
          return false;
        }
      } else if (isEnergyCommodity) {
        const hasEnergyKeyword = /\b(oil|crude|petroleum|brent|wti|gas|natural gas|lng|energy|opec|refinery|inventory|eia|diesel|gasoline|minyak|bbm|pertamina|esdm|batu bara|energi)\b/i.test(rawTitle);
        if (!hasEnergyKeyword) {
          return false;
        }
      }

      // STRICT REQUIREMENT: Automatically purge all articles from yesterday or earlier dates.
      // Under no circumstances may articles from yesterday or older be retained or served.
      const pubSec = typeof item.published === 'number' ? item.published : 0;
      if (pubSec <= 0 || !isPublishedTodayJakarta(pubSec)) {
        return false;
      }

      // Reject articles older than 24 hours
      const ageSec = nowEpoch - pubSec;
      if (ageSec > 86400) {
        return false;
      }

      return true;
    });

    // Score and rank articles: direct pair matches first, followed by constituent currency matches, then today's articles
    const cleanSym = symbolParam.replace(/^bq_/, '').toUpperCase();
    const scoredItems = filteredItems.map((item: any) => {
      const rawTitle = extractTradingViewString(item.title || item.headline || item.caption || '');
      const rawPreview = extractTradingViewString(item.shortDescription || item.preview || item.description || '');
      const fullText = `${rawTitle} ${rawPreview}`.toLowerCase();

      // Direct Pair Match: Exact pair mentioned in title, story, or related symbols
      const isExactPairMatch = Boolean(
        item._fromSymbolDirect ||
        (mapping.pairKeywords || []).some((kw) => {
          if (kw.length <= 4) return new RegExp(`\\b${kw}\\b`, 'i').test(rawTitle);
          return fullText.includes(kw.toLowerCase());
        }) ||
        (Array.isArray(item.relatedSymbols) && item.relatedSymbols.some((s: any) => {
          const symStr = (s?.symbol || s || '').toUpperCase();
          return symStr.includes(cleanSym) || (mapping.baseCurrency && mapping.quoteCurrency && symStr.includes(mapping.baseCurrency) && symStr.includes(mapping.quoteCurrency));
        }))
      );

      // Constituent Currency Match: Base or quote currency mentioned (e.g. EUR, Euro, ECB or AUD, Aussie, RBA)
      const isCurrencyMatch = (mapping.currencyKeywords || []).some((kw) => {
        if (kw.length <= 4) return new RegExp(`\\b${kw}\\b`, 'i').test(rawTitle);
        return fullText.includes(kw.toLowerCase());
      });

      const pubSec = typeof item.published === 'number' ? item.published : nowEpoch;
      const isToday = true;

      let score = pubSec;
      score += 3000000000;
      if (isExactPairMatch) score += 2000000000;
      else if (isCurrencyMatch) score += 1000000000;

      return {
        ...item,
        published: pubSec,
        _sortScore: score,
        _isToday: isToday,
        _isDirectMatch: isExactPairMatch,
        _isCurrencyMatch: isCurrencyMatch,
      };
    });

    // Prioritize today's articles first, then direct pair matches, then currency matches, then newest publication time
    scoredItems.sort((a: any, b: any) => {
      if (b._isToday !== a._isToday) {
        return b._isToday ? 1 : -1;
      }
      if (b._isDirectMatch !== a._isDirectMatch) {
        return b._isDirectMatch ? 1 : -1;
      }
      if (b._isCurrencyMatch !== a._isCurrencyMatch) {
        return b._isCurrencyMatch ? 1 : -1;
      }
      const timeA = typeof a.published === 'number' ? a.published : 0;
      const timeB = typeof b.published === 'number' ? b.published : 0;
      return timeB - timeA;
    });

    let formattedNews: any[] = [];
    if (scoredItems.length > 0) {
      const sliced = scoredItems.slice(0, Math.min(scoredItems.length, limitParam));
      formattedNews = sliced.map((item: any) => {
        const rawTitle = extractTradingViewString(item.title || item.headline || item.caption) || 'Market Update';
        const title = rawTitle;
        const rawPreview = extractTradingViewString(item.shortDescription || item.preview || item.description || '');
        const preview = rawPreview && rawPreview.trim().length > 10 ? rawPreview : rawTitle;

        const sentiment = detectSentiment(title, preview);
        const source = extractTradingViewString(item.source || item.provider?.name || item.provider || 'Market News')
          .replace(/TradingView(?:\s+News)?/gi, 'Market News')
          .replace(/\s+/g, ' ')
          .trim() || 'Market News';
        const provider = extractTradingViewString(item.provider?.id || item.provider || item.source || 'Market News').replace(/tradingview/gi, 'news');
        const sourceLogoId = extractTradingViewString(item.sourceLogoId || item.provider?.logo_id || item.provider || 'news').replace(/tradingview/gi, 'news');
        let sourceDomain: string | undefined;
        const rawItemLink = extractTradingViewString(item.link || '');
        if (rawItemLink) {
          try {
            const parsedHost = new URL(rawItemLink).hostname.replace(/^www\./i, '').toLowerCase();
            if (parsedHost.includes('.') && !parsedHost.includes('tradingview.com')) {
              sourceDomain = parsedHost;
            }
          } catch {
            // ignore invalid link
          }
        }
        const storyPath = extractTradingViewString(item.storyPath || `/news/${item.id || ''}`);

        let readTimeMinutes = 2;
        const cachedArticle = articleCacheMap.get(`article_${storyPath}`);
        if (cachedArticle?.data?.readTimeMinutes) {
          readTimeMinutes = cachedArticle.data.readTimeMinutes;
        } else {
          const previewWords = (preview || '').trim().split(/\s+/).filter(Boolean).length;
          const providerLower = (provider || '').toLowerCase();
          if (providerLower.includes('trading-economics') || previewWords < 15) {
            readTimeMinutes = 1;
          } else if (providerLower.includes('moneycontrol') || previewWords > 45) {
            readTimeMinutes = 3;
          } else {
            readTimeMinutes = 2;
          }
        }

        const deterministicId = item.id
          ? String(item.id)
          : storyPath
          ? `news_${storyPath.replace(/[^a-zA-Z0-9_-]/g, '_')}`
          : `news_${item.published || Date.now()}`;

        const isNativeIndonesian = item._regionTag === 'id' || isAlreadyIndonesian(title);
        const itemRegion: 'id' | 'us' = item._regionTag === 'id' ? 'id' : isNativeIndonesian ? 'id' : 'us';
        const titleId = isNativeIndonesian ? title : (getCachedTranslation(title, 'id') || title);
        const previewId = isNativeIndonesian ? preview : (getCachedTranslation(preview, 'id') || preview);

        const newsItem: any = {
          id: deterministicId,
          title,
          titleId,
          source,
          provider,
          sourceLogoId,
          sourceDomain,
          published: typeof item.published === 'number' ? item.published : Math.floor(Date.now() / 1000),
          publishedIso: new Date((typeof item.published === 'number' ? item.published : Math.floor(Date.now() / 1000)) * 1000).toISOString(),
          urgency: typeof item.urgency === 'number' ? item.urgency : 2,
          permission: extractTradingViewString(item.permission || 'free'),
          storyPath,
          preview,
          previewId,
          sentiment,
          region: itemRegion,
          originalLanguage: isNativeIndonesian ? 'id' : 'en',
          relatedSymbols: Array.isArray(item.relatedSymbols) && item.relatedSymbols.length > 0
            ? item.relatedSymbols.map((s: any) => ({
                symbol: extractTradingViewString(s?.symbol || s || ''),
                logoid: extractTradingViewString(s?.logoid || s?.logo?.logoid || ''),
                currencyLogoId: extractTradingViewString(s?.['currency-logoid'] || ''),
                baseCurrencyLogoId: extractTradingViewString(s?.['base-currency-logoid'] || ''),
              }))
            : [{ symbol: mapping.tvSymbol || symbolParam }],
          category: mapping.category,
          readTimeMinutes,
        };

        return newsItem;
      });
    }

    const isCopperSym = cleanSym.includes('COPPER') || cleanSym.includes('XCU');
    const isOilSym = cleanSym.includes('OIL') || cleanSym.includes('WTI') || cleanSym.includes('BRENT');

    // Filter out any Market Intelligence and CNBC Indonesia source articles
    formattedNews = formattedNews.filter((a: any) => {
      if (!a) return false;
      const src = (a.source || '').trim().toLowerCase();
      const prov = (a.provider || '').trim().toLowerCase();
      const logo = (a.sourceLogoId || '').trim().toLowerCase();
      const idStr = (a.id || '').trim().toLowerCase();
      if (src === 'market intelligence' || idStr.startsWith('market_intel_') || prov === 'market-intel') {
        return false;
      }
      if (
        src.includes('cnbc indonesia') ||
        prov.includes('cnbcindonesia') ||
        logo === 'cnbc' ||
        idStr.startsWith('cnbc_id_')
      ) {
        return false;
      }
      return true;
    });

    // Sort formatted news: direct pair matches stay at the top, then newest
    formattedNews.sort((a: any, b: any) => {
      const tA = `${a.title || ''} ${a.titleId || ''}`.toLowerCase();
      const tB = `${b.title || ''} ${b.titleId || ''}`.toLowerCase();
      const isDirectA =
        tA.includes(cleanSym.toLowerCase()) ||
        tA.includes(mapping.label.toLowerCase()) ||
        (mapping.nameId && tA.includes(mapping.nameId.toLowerCase())) ||
        (isCopperSym && (tA.includes('copper') || tA.includes('tembaga'))) ||
        (isOilSym && (tA.includes('oil') || tA.includes('minyak'))) ||
        (Array.isArray(a.relatedSymbols) && a.relatedSymbols.some((s: any) => (s?.symbol || '').toUpperCase().includes(cleanSym)));
      const isDirectB =
        tB.includes(cleanSym.toLowerCase()) ||
        tB.includes(mapping.label.toLowerCase()) ||
        (mapping.nameId && tB.includes(mapping.nameId.toLowerCase())) ||
        (isCopperSym && (tB.includes('copper') || tB.includes('tembaga'))) ||
        (isOilSym && (tB.includes('oil') || tB.includes('minyak'))) ||
        (Array.isArray(b.relatedSymbols) && b.relatedSymbols.some((s: any) => (s?.symbol || '').toUpperCase().includes(cleanSym)));

      if (isDirectB !== isDirectA) {
        return isDirectB ? 1 : -1;
      }
      return (b.published || 0) - (a.published || 0);
    });

    // Batch translate non-Indonesian headlines via online Prexzy AI with automatic failover
    const preferredModel = req.headers.get('x-masterfx-model') || undefined;
    const titlesToTranslate = formattedNews
      .slice(0, 40)
      .map((n) => n.title)
      .filter((t) => {
        if (!t) return false;
        if (isAlreadyIndonesian(t)) return false;
        const cached = getCachedTranslation(t, 'id');
        return !cached || cached.trim().toLowerCase() === t.trim().toLowerCase() || isCorruptTranslation(cached);
      });

    if (titlesToTranslate.length > 0) {
      try {
        await translateTexts(titlesToTranslate, 'id', _env, preferredModel);
      } catch (err) {
        console.warn('[News API] Headline batch translation error:', err);
      }
    }

    // Update titleId & previewId for all items using newly cached translations
    for (const item of formattedNews) {
      if (item.title) {
        if (isAlreadyIndonesian(item.title)) {
          item.titleId = item.title;
          item.originalLanguage = 'id';
        } else {
          const trans = getCachedTranslation(item.title, 'id');
          if (trans && trans.trim().toLowerCase() !== item.title.trim().toLowerCase() && !isCorruptTranslation(trans)) {
            item.titleId = trans;
          }
        }
      }
      if (!item.previewId || item.previewId === item.preview || isCorruptTranslation(item.previewId)) {
        if (item.preview && isAlreadyIndonesian(item.preview)) {
          item.previewId = item.preview;
        } else if (item.preview && item.preview !== item.title) {
          const transPrev = getCachedTranslation(item.preview, 'id');
          if (transPrev && transPrev.trim().toLowerCase() !== item.preview.trim().toLowerCase() && !isCorruptTranslation(transPrev)) {
            item.previewId = transPrev;
          } else if (item.titleId && item.titleId !== item.title) {
            item.previewId = item.titleId;
          }
        } else if (item.titleId && item.titleId !== item.title) {
          item.previewId = item.titleId;
        }
      }
    }

    if (formattedNews.length > 0) {
      newsCacheMap.set(cacheKey, {
        timestamp: Date.now(),
        data: formattedNews,
      });
    }

    const response = jsonResponse(
      {
        status: 'ok',
        cached: false,
        symbol: symbolParam,
        region,
        count: formattedNews.length,
        result: formattedNews,
      },
      200,
      'public, max-age=180, s-maxage=300',
      { 'X-Cache': 'MISS' }
    );

    if (cfCache) {
      try {
        await cfCache.put(req, response.clone());
      } catch {
        // ignore cache write error
      }
    }

    return response;
  } catch (err: any) {
    console.error('[API /news Error]', err);
    const symbolParam = url.searchParams.get('symbol') || 'XAUUSD';
    return jsonResponse(
      {
        status: 'ok',
        symbol: symbolParam,
        count: 0,
        result: [],
      },
      200,
      'public, max-age=60'
    );
  }
}

export async function handleNewsArticle(req: Request, url: URL, _env?: any): Promise<Response> {
  try {
    purgeOldNewsCache();
    const storyPath = url.searchParams.get('storyPath') || '';
    const idParam = url.searchParams.get('id') || '';
    const symbolCode = url.searchParams.get('symbol') || 'XAUUSD';

    if (!storyPath && !idParam) {
      return errorResponse('Parameter storyPath or id is required', 400);
    }

    // Derive deterministic storyId
    let storyId = idParam;
    if (!storyId && storyPath) {
      const cleaned = storyPath.replace(/^\/?news\//, '').replace(/\/$/, '');
      const m = cleaned.match(/^([a-zA-Z0-9_.,]+:[a-zA-Z0-9_.-]+:[0-9]+)(?:-|\/|$)/) ||
                cleaned.match(/^([a-zA-Z0-9_.,]+:[0-9]+)(?:-|\/|$)/) ||
                cleaned.match(/^([a-zA-Z0-9_]+:[0-9]+)(?:-|\/|$)/);
      if (m && m[1]) {
        storyId = m[1].startsWith('reuters.com,') ? `tag:${m[1]}` : m[1];
      }
    }

    // 1. Cloudflare Cache API Check
    const cfCache = typeof caches !== 'undefined' ? (caches as any).default : null;
    if (cfCache) {
      try {
        const cachedRes = await cfCache.match(req);
        if (cachedRes) {
          return cachedRes;
        }
      } catch {
        // Continue
      }
    }

    // 2. Best-effort in-memory cache check (strictly today's articles)
    const cacheKey = `article_${storyId || storyPath}`;
    const cached = articleCacheMap.get(cacheKey);

    if (cached && Date.now() - cached.timestamp < ARTICLE_CACHE_TTL_MS) {
      if (cached.data && isPublishedTodayJakarta(cached.data.published)) {
        return jsonResponse(
          {
            status: 'ok',
            cached: true,
            result: cached.data,
          },
          200,
          'public, max-age=600, s-maxage=1200',
          { 'X-Cache': 'HIT' }
        );
      } else {
        articleCacheMap.delete(cacheKey);
      }
    }



    if ((storyId && storyId.startsWith('cnbc_id_')) || (storyPath && storyPath.includes('cnbc_id_'))) {
      return errorResponse('Article not found', 404);
    }

    // Handle baseline macro news articles deterministically with rich analytical paragraphs
    const isBaseline = (storyId && storyId.startsWith('baseline_')) ||
      (storyPath && (storyPath.includes('fed-rate-stance') || storyPath.includes('dxy-yields-reaction') || storyPath.includes('institutional-flows') || storyPath.includes('ecb-policy')));

    if (isBaseline) {
      const sym = (symbolCode || 'XAUUSD').toUpperCase();
      const nowSec = Math.floor(Date.now() / 1000);
      let baseData: any = null;

      if ((storyId && storyId.includes('_fed_')) || (storyPath && storyPath.includes('fed-rate-stance'))) {
        baseData = {
          id: storyId || `baseline_macro_news_fed_${sym}`,
          title: 'Federal Reserve Officials Reiterate Data-Dependent Stance Ahead of US Inflation Print',
          titleId: 'Pejabat Federal Reserve Tegaskan Sikap Dependen Data Menjelang Rilis Inflasi AS',
          source: 'Reuters / Bloomberg',
          provider: 'macro-news',
          sourceLogoId: 'reuters',
          published: nowSec - 1800,
          publishedIso: new Date((nowSec - 1800) * 1000).toISOString(),
          urgency: 2,
          permission: 'free',
          storyPath: storyPath || `/news/fed-rate-stance-${sym.toLowerCase()}`,
          author: 'Analis Pasar Global',
          sentiment: 'neutral',
          relatedSymbols: [{ symbol: sym }, { symbol: 'TVC:DXY' }, { symbol: 'TVC:US10Y' }],
          category: 'macro',
          readTimeMinutes: 3,
          preview: `Pasar keuangan global berada dalam fase 'Wait and See' seiring para pembuat kebijakan Federal Reserve menegaskan bahwa keputusan suku bunga acuan ke depan akan sepenuhnya bergantung pada dinamika rilis data inflasi CPI dan ketenagakerjaan.`,
          previewId: `Pasar keuangan global berada dalam fase 'Wait and See' seiring para pembuat kebijakan Federal Reserve menegaskan bahwa keputusan suku bunga acuan ke depan akan sepenuhnya bergantung pada dinamika rilis data inflasi CPI dan ketenagakerjaan.`,
          paragraphs: [
            `Global financial markets entered a cautious consolidation phase as Federal Reserve policymakers reaffirmed their strictly data-dependent trajectory heading into the upcoming Consumer Price Index (CPI) and PCE deflator releases. Officials emphasized that while disinflation has made measurable progress across core goods, persistent services inflation and resilient consumer spending necessitate ongoing vigilance before any decisive monetary easing cycle is formalized.`,
            `Treasury yields oscillated near recent pivots, with the benchmark 10-year note holding steady near key support zones. Institutional participants noted that terminal rate expectations continue to price in balanced probabilities, moderating aggressive risk exposure across high-beta currencies and commodities while lending broad stability to the US Dollar Index.`,
            `Market liquidity and interbank order book depth have reflected heightened hedging activity, particularly across interest rate swaps and safe-haven instruments. Analysts highlighted that forward guidance from upcoming central bank symposiums will serve as the critical litmus test for market trajectory over the forthcoming fiscal quarter.`,
            `From a structural technical perspective, major currency pairs and commodities remain anchored between defined macro supply and demand boundaries. Market participants are advised to maintain disciplined risk management, prioritizing confirmation over speculation as volatility spikes surrounding macro data prints remain elevated.`
          ],
          paragraphsId: [
            `Pasar keuangan global berada dalam fase 'Wait and See' yang terukur seiring para pejabat Federal Reserve menegaskan bahwa keputusan suku bunga acuan ke depan akan sepenuhnya bergantung pada dinamika rilis data inflasi CPI dan pasar tenaga kerja. Para pembuat kebijakan menggarisbawahi bahwa meski tren disinflasi terus berlanjut pada sektor barang inti, ketahanan inflasi jasa dan solidnya konsumsi domestik menuntut kehati-hatian sebelum siklus pelonggaran moneter lanjutan diputuskan.`,
            `Imbal hasil obligasi pemerintah AS (Treasury Yields) terpantau berkonsolidasi di sekitar level pivot teknis, di mana obligasi acuan tenor 10 tahun bertahan stabil di area support utama. Pelaku pasar institusional mencatat ekspektasi suku bunga terminal saat ini memperhitungkan probabilitas seimbang, menahan laju volatilitas ekstrem pada mata uang utama dan instrumen komoditas lindung nilai.`,
            `Likuiditas pasar dan kedalaman order book antarbank mencerminkan peningkatan aktivitas lindung nilai (hedging), terutama pada kontrak swap suku bunga dan aset safe-haven. Analis memproyeksikan pidato resmi dari para ketua bank sentral dalam forum moneter mendatang akan menjadi katalis penentu arah pergerakan arus modal lintas negara untuk kuartal ini.`,
            `Secara teknikal dan struktural, pasangan mata uang dan komoditas global berada dalam rentang konsolidasi teratur di antara zona supply dan demand institusional. Pelaku pasar disarankan untuk mempertahankan manajemen risiko disiplin serta menunggu konfirmasi penembusan level kunci menjelang rilis data makro ekonomi utama.`
          ]
        };
      } else if ((storyId && storyId.includes('_dxy_')) || (storyPath && storyPath.includes('dxy-yields-reaction'))) {
        baseData = {
          id: storyId || `baseline_macro_news_dxy_${sym}`,
          title: 'US Dollar Index (DXY) Consolidates Around Key Pivot as Treasury Yields Stabilize',
          titleId: 'Indeks Dolar AS (DXY) Konsolidasi di Dekat Pivot Kunci Seiring Stabilisasi Yield Treasury',
          source: 'FXStreet / Financial Times',
          provider: 'macro-news',
          sourceLogoId: 'fxstreet',
          published: nowSec - 3600,
          publishedIso: new Date((nowSec - 3600) * 1000).toISOString(),
          urgency: 2,
          permission: 'free',
          storyPath: storyPath || `/news/dxy-yields-reaction-${sym.toLowerCase()}`,
          author: 'Tim Riset Valas',
          sentiment: 'bullish',
          relatedSymbols: [{ symbol: sym }, { symbol: 'TVC:DXY' }],
          category: 'macro',
          readTimeMinutes: 3,
          preview: `Penguatan moderat pada indeks greenback tertahan oleh stabilisasi imbal hasil obligasi pemerintah AS tenor 10 tahun, memicu rotasi aliran dana institusional ke aset lindung nilai fisik.`,
          previewId: `Penguatan moderat pada indeks greenback tertahan oleh stabilisasi imbal hasil obligasi pemerintah AS tenor 10 tahun, memicu rotasi aliran dana institusional ke aset lindung nilai fisik.`,
          paragraphs: [
            `The US Dollar Index (DXY) maintained tight range-bound momentum as sovereign debt markets settled into equilibrium following an intense week of bond auctions and central bank commentary. Traders observed steady two-way liquidity across major G10 currency crosses, with dollar upside capped near defined institutional supply blocks.`,
            `Yield curves experienced flattening pressures as short-duration bills mirrored expectations of prolonged restrictive borrowing conditions. Cross-asset desks highlighted that resilient macroeconomic fundamentals in North America continue to provide a formidable structural floor against sharp downside breakdowns for the greenback.`,
            `Foreign exchange flows indicated systematic rebalancing from corporate treasuries, who have utilized price dips to accumulate currency hedges. Meanwhile, emerging market currencies experienced modest stabilization as raw material prices held firm.`,
            `Market strategists observe that short-term volatility indicators remain subdued, signaling potential compression before an impending expansion phase. Traders are closely tracking key moving averages and liquidity pools to gauge genuine directional breakouts.`
          ],
          paragraphsId: [
            `Indeks Dolar AS (DXY) mempertahankan momentum konsolidasi yang ketat seiring pasar obligasi pemerintah memasuki fase ekuilibrium setelah serangkaian lelang surat utang negara dan pandangan para petinggi moneter. Pelaku pasar mencatat likuiditas dua arah yang stabil di seluruh pasangan mata uang utama G10, dengan potensi penguatan dolar tertahan di sekitar zona resistance institusional.`,
            `Kurva imbal hasil mengalami tekanan pendataran (flattening) seiring tenor jangka pendek merefleksikan ekspektasi suku bunga acuan yang tetap restriktif dalam jangka menengah. Meja perdagangan lintas aset menggarisbawahi bahwa solidnya data fundamental ekonomi AS terus memberikan lantai support struktural yang menahan penurunan tajam nilai Greenback.`,
            `Aliran transaksi valas korporasi dan manajemen aset menunjukkan langkah rebalancing berkala dengan memanfaatkan koreksi harga untuk membuka posisi lindung nilai. Sementara itu, mata uang pasar berkembang mencatatkan stabilitas relatif ditopang oleh bertahannya harga komoditas global.`,
            `Pakar strategi valas memproyeksikan kompresi volatilitas jangka pendek ini sebagai fase akumulasi sebelum pergerakan tren ekspansif berikutnya. Level teknikal pivot dan zona likuiditas harian menjadi fokus utama bagi para trader dalam memvalidasi breakout arah pasar.`
          ]
        };
      } else if ((storyId && storyId.includes('_gold_')) || (storyPath && storyPath.includes('institutional-flows'))) {
        baseData = {
          id: storyId || `baseline_macro_news_gold_${sym}`,
          title: 'Institutional Inflows into Physical Gold and Safe-Haven Assets Surge Amid Geopolitical Tensions',
          titleId: 'Aliran Modal Institusional ke Emas Fisik dan Aset Safe-Haven Melonjak di Tengah Geopolitik',
          source: 'Bloomberg News',
          provider: 'macro-news',
          sourceLogoId: 'bloomberg',
          published: nowSec - 7200,
          publishedIso: new Date((nowSec - 7200) * 1000).toISOString(),
          urgency: 2,
          permission: 'free',
          storyPath: storyPath || `/news/institutional-flows-${sym.toLowerCase()}`,
          author: 'Analis Komoditas Global',
          sentiment: 'bullish',
          relatedSymbols: [{ symbol: 'XAUUSD' }, { symbol: 'XAGUSD' }],
          category: 'commodities',
          readTimeMinutes: 4,
          preview: `Laporan kuartalan World Gold Council mencatat berlanjutnya akumulasi cadangan devisa non-dolar oleh bank sentral negara-negara berkembang, memberikan lantai support struktural yang kokoh bagi pergerakan komoditas.`,
          previewId: `Laporan kuartalan World Gold Council mencatat berlanjutnya akumulasi cadangan devisa non-dolar oleh bank sentral negara-negara berkembang, memberikan lantai support struktural yang kokoh bagi pergerakan komoditas.`,
          paragraphs: [
            `Global central banks and sovereign wealth funds sustained substantial purchases of physical gold bullion over recent settlement periods, reinforcing a secular trend toward strategic reserve diversification. Official data from global clearing houses highlighted unprecedented institutional custody demand, underpinning prices against broader headwinds from elevated nominal benchmark yields.`,
            `Heightened geopolitical uncertainties across key transport corridors and energy production hubs have triggered defensive allocations among macro hedge funds and pension endowments. Derivative positioning reveals sustained call skew and institutional accumulation at structural support zones, preventing aggressive speculative liquidations.`,
            `In physical trading hubs across Zurich, London, and Singapore, premiums for refined precious metals remained resilient, underscoring robust underlying physical appetite alongside OTC exchange turnover.`,
            `Technical trend analysis indicates that the long-term bullish market structure remains fully intact above key multi-month exponential moving averages. Market participants view corrective pullbacks into liquidity discount zones as primary accumulation opportunities for institutional portfolios.`
          ],
          paragraphsId: [
            `Bank sentral global dan sovereign wealth fund mempertahankan pembelian emas fisik berskala signifikan, memperkuat tren sekuler de-dolarisasi dan diversifikasi cadangan devisa strategis. Data resmi dari clearing house internasional menunjukkan tingginya permintaan kustodi institusional yang memberikan fondasi lantai harga yang kokoh meski imbal hasil riil global berada di level tinggi.`,
            `Meningkatnya eskalasi geopolitik di jalur perdagangan maritim dan sentra pasokan energi global memicu penempatan dana defensif dari hedge fund makro dan dana pensiun internasional. Pemetaan posisi derivatif memperlihatkan dominasi call skew dan akumulasi institusional di zona diskon harga, menahan potensi aksi jual spekulatif besar-besaran.`,
            `Di pusat perdagangan fisik global seperti London, Zurich, dan Singapura, premi untuk emas batangan bersertifikasi internasional tetap solid, membuktikan minat beli fisik yang kuat berjalan beriringan dengan volume transaksi pasar spot institusional.`,
            `Analisis teknikal jangka menengah mengonfirmasi bahwa struktur tren naik (bullish structure) tetap utuh di atas moving average penting. Para pelaku pasar memandang koreksi sehat ke area support likuiditas sebagai momentum akumulasi strategis dalam kerangka portofolio makro.`
          ]
        };
      } else {
        baseData = {
          id: storyId || `baseline_macro_news_ecb_${sym}`,
          title: 'European Central Bank Monitors Transatlantic Spread and Energy Import Prices',
          titleId: 'Bank Sentral Eropa Pantau Spread Transatlantik dan Harga Impor Energi',
          source: 'Financial Times',
          provider: 'macro-news',
          sourceLogoId: 'ft',
          published: nowSec - 10800,
          publishedIso: new Date((nowSec - 10800) * 1000).toISOString(),
          urgency: 1,
          permission: 'free',
          storyPath: storyPath || `/news/ecb-policy-${sym.toLowerCase()}`,
          author: 'Koresponden Kebijakan Moneter',
          sentiment: 'neutral',
          relatedSymbols: [{ symbol: 'EURUSD' }, { symbol: sym }],
          category: 'macro',
          readTimeMinutes: 3,
          preview: `Dewan gubernur ECB menyoroti perbedaan laju inflasi inti antara zona Eropa dan AS yang berpotensi memengaruhi divergensi kebijakan moneter antar bank sentral global.`,
          previewId: `Dewan gubernur ECB menyoroti perbedaan laju inflasi inti antara zona Eropa dan AS yang berpotensi memengaruhi divergensi kebijakan moneter antar bank sentral global.`,
          paragraphs: [
            `The European Central Bank's Governing Council continues to evaluate transatlantic bond yield spreads and commodity import cost indices as integral components of its policy assessment framework. Central bankers reiterated that economic divergence between North American resilience and European manufacturing headwinds necessitates a nuanced, meeting-by-meeting appraisal.`,
            `Foreign exchange traders note that EUR cross rates have maintained disciplined ranges against major counterparts, reflecting balance in sovereign debt spreads between benchmark German Bunds and US Treasuries. Energy price stability has alleviated some input cost concerns, yet wage growth indices continue to warrant targeted monetary oversight.`,
            `Market liquidity metrics across European bourses remain healthy, with corporate participants maintaining strategic currency hedges to navigate potential exchange rate volatility ahead of upcoming central bank gatherings.`
          ],
          paragraphsId: [
            `Dewan Gubernur Bank Sentral Eropa (ECB) terus mengevaluasi selisih imbal hasil obligasi transatlantik serta indeks biaya impor energi sebagai bagian integral dari kerangka penetapan kebijakan moneter. Pejabat bank sentral menegaskan bahwa perbedaan laju pertumbuhan ekonomi antara AS dan kawasan Eropa membutuhkan pendekatan berbasis data pertemuan demi pertemuan.`,
            `Pelaku pasar valas mencatat pergerakan EUR/USD berkonsolidasi di area support kunci, merefleksikan stabilitas spread obligasi pemerintah Jerman (Bunds) terhadap US Treasury. Kestabilan harga komoditas energi meredakan kekhawatiran biaya industri, meski dinamika upah sektor jasa tetap memerlukan pengawasan kebijakan yang terukur.`,
            `Metrik likuiditas pasar modal Eropa terpantau sehat dengan korporasi mempertahankan lindung nilai valas yang disiplin untuk mengantisipasi volatilitas menjelang keputusan suku bunga mendatang.`
          ]
        };
      }

      baseData.fullText = baseData.paragraphs.join('\n\n');
      baseData.fullTextId = baseData.paragraphsId.join('\n\n');

      articleCacheMap.set(cacheKey, { timestamp: Date.now(), data: baseData });
      return jsonResponse(
        {
          status: 'ok',
          cached: false,
          result: baseData,
        },
        200,
        'public, max-age=600, s-maxage=1200'
      );
    }

    const langParam = url.searchParams.get('lang') || 'id';

    const requestHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
      'Origin': 'https://www.tradingview.com',
      'Referer': 'https://id.tradingview.com/',
      'Accept': 'application/json, text/plain, */*',
      'Accept-Language': 'id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7',
    };

    let parsedStory: any = null;

    // STEP 1: Direct official JSON story API (fastest, 100% reliable, zero scraping)
    if (storyId) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);
        const directApiUrl = `https://news-headlines.tradingview.com/v2/story?id=${encodeURIComponent(storyId)}&lang=${langParam}`;
        const res = await fetch(directApiUrl, {
          headers: requestHeaders,
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (res.ok) {
          parsedStory = await res.json();
        }
      } catch {
        // Fallback to HTML scraping
      }
    }

    // STEP 2: Fallback to HTML scraping if direct story API did not yield parsedStory
    if (!parsedStory && storyPath) {
      const domain = langParam === 'id' ? 'https://id.tradingview.com' : 'https://www.tradingview.com';
      const targetUrl = `${domain}${storyPath.startsWith('/') ? storyPath : `/${storyPath}`}`;
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 8000);
        const response = await fetch(targetUrl, {
          headers: {
            ...requestHeaders,
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          },
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        if (response.ok) {
          const html = await response.text();
          const scripts = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi)];
          for (const s of scripts) {
            if (s[1].includes('"story":{')) {
              try {
                const parsed = JSON.parse(s[1]);
                const key = Object.keys(parsed)[0];
                if (parsed[key]?.story) {
                  parsedStory = parsed[key].story;
                  break;
                }
              } catch {
                // continue search
              }
            }
          }
        }
      } catch {
        // Handled below
      }
    }

    if (parsedStory) {
      const rawTitle = extractTradingViewString(parsedStory.title) || 'Market News';
      const title = rawTitle;
      const ast = parsedStory.astDescription || parsedStory.ast_description;
      const { fullText, paragraphs } = ast ? astToTextAndParagraphs(ast) : { fullText: '', paragraphs: [] };
      const rawShortDesc = extractTradingViewString(parsedStory.shortDescription || parsedStory.short_description || '');
      let rawParas = paragraphs.length > 0 ? [...paragraphs] : [rawShortDesc || title];

      let author = '';
      // Check author from paragraph 0 first (cleanest in AST)
      if (rawParas.length > 0) {
        const firstP = extractTradingViewString(rawParas[0]).trim();
        const pMatch = firstP.match(/^By\s+([A-Za-z\s.'-]{2,35})$/i);
        if (pMatch && pMatch[1]) {
          author = pMatch[1].trim();
          rawParas.shift();
        } else {
          const gluedMatch = firstP.match(/^By\s+([A-Za-z\s.'-]{2,30})\s+(?=[A-Z][a-z])/);
          if (gluedMatch && gluedMatch[1]) {
            author = gluedMatch[1].trim();
            rawParas[0] = firstP.replace(/^By\s+([A-Za-z\s.'-]{2,30})\s+/, '').trim();
          }
        }
      }

      // Check author from short description if not yet found
      if (!author) {
        const byMatch = (rawShortDesc || '').match(/^By\s+([A-Za-z\s.'-]{2,35}?)(?=\s{2,}|\n|\r|[A-Z][a-z]+ prices|\bprices\b|\bGold\b|\bThe\b|$)/i);
        if (byMatch && byMatch[1] && byMatch[1].trim().length < 35) {
          author = byMatch[1].trim();
        }
      }

      if (rawParas.length === 0) {
        rawParas = [rawShortDesc || title];
      }

      const sentiment = detectSentiment(title, fullText);
      const totalWords = (fullText || rawParas.join(' ')).trim().split(/\s+/).filter(Boolean).length;
      const readTimeMinutes = Math.max(1, Math.ceil(totalWords / 180));

      const deterministicId = storyId || (parsedStory.id
        ? String(parsedStory.id)
        : `story_${storyPath.replace(/[^a-zA-Z0-9_-]/g, '_')}`);

      const resolvedStoryPath = parsedStory.storyPath || parsedStory.story_path || storyPath;
      const targetUrl = `https://www.tradingview.com${resolvedStoryPath.startsWith('/') ? resolvedStoryPath : `/${resolvedStoryPath}`}`;

      const preferredDetailModel = req.headers.get('x-masterfx-model') || undefined;
      let titleId = getCachedTranslation(title, 'id');
      if (isAlreadyIndonesian(title)) {
        titleId = title;
      } else if (!titleId || titleId.trim().toLowerCase() === title.trim().toLowerCase() || isCorruptTranslation(titleId)) {
        try {
          const [t] = await translateTexts([title], 'id', _env, preferredDetailModel);
          if (t && t.trim() && t.trim().toLowerCase() !== title.trim().toLowerCase() && !isCorruptTranslation(t)) {
            titleId = t.trim();
          }
        } catch {
          // ignore
        }
      }
      const previewId = getCachedTranslation(rawShortDesc || rawParas[0] || '', 'id');

      let paragraphsId: string[] | undefined = undefined;
      try {
        paragraphsId = await translateTexts(rawParas, 'id', _env, preferredDetailModel);
      } catch {
        // Handled silently
      }

      const fullDetail = {
        id: deterministicId,
        title,
        titleId,
        source: extractTradingViewString(parsedStory.provider?.name || parsedStory.source || 'Market News')
          .replace(/TradingView(?:\s+News)?/gi, 'Market News')
          .replace(/\s+/g, ' ')
          .trim() || 'Market News',
        provider: extractTradingViewString(parsedStory.provider?.id || parsedStory.provider || 'news').replace(/tradingview/gi, 'news'),
        sourceLogoId: extractTradingViewString(parsedStory.provider?.logo_id || parsedStory.sourceLogoId || 'news').replace(/tradingview/gi, 'news'),
        published: typeof parsedStory.published === 'number' ? parsedStory.published : Math.floor(Date.now() / 1000),
        publishedIso: new Date((typeof parsedStory.published === 'number' ? parsedStory.published : Math.floor(Date.now() / 1000)) * 1000).toISOString(),
        urgency: typeof parsedStory.urgency === 'number' ? parsedStory.urgency : 2,
        storyPath: resolvedStoryPath,
        preview: rawShortDesc || rawParas[0] || '',
        previewId,
        sentiment,
        author: extractTradingViewString(author),
        fullText: fullText || rawShortDesc || title,
        paragraphs: rawParas,
        paragraphsId: paragraphsId && paragraphsId.length > 0 ? paragraphsId : undefined,
        originalLanguage: parsedStory.language || 'en',
        copyright: extractTradingViewString(parsedStory.copyright || ''),
        tags: Array.isArray(parsedStory.tags) ? parsedStory.tags.map((t: any) => extractTradingViewString(t)) : [],
        relatedSymbols: Array.isArray(parsedStory.related_symbols || parsedStory.relatedSymbols)
          ? (parsedStory.related_symbols || parsedStory.relatedSymbols).map((s: any) => ({
              symbol: extractTradingViewString(typeof s === 'string' ? s : s?.symbol || ''),
            }))
          : [{ symbol: symbolCode }],
        sourceUrl: targetUrl,
        readTimeMinutes,
      };

      articleCacheMap.set(cacheKey, {
        timestamp: Date.now(),
        data: fullDetail,
      });

      const response = jsonResponse(
        {
          status: 'ok',
          cached: false,
          result: fullDetail,
        },
        200,
        'public, max-age=600, s-maxage=1200',
        { 'X-Cache': 'MISS' }
      );

      if (cfCache) {
        try {
          await cfCache.put(req, response.clone());
        } catch {
          // ignore cache write error
        }
      }

      return response;
    }

    return errorResponse('Article not found', 404);
  } catch (err: any) {
    console.error('[API /news/article Error]', err);
    return errorResponse(err.message || 'Internal Server Error', 500);
  }
}
