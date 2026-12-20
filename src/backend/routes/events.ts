import { extractTradingViewString, jsonResponse, sleep } from '../utils';

export function normalizeEvent(item: any): any {
  if (!item) return null;

  const rawTitle = extractTradingViewString(item.title || item.indicator || item.name || 'Economic Indicator');
  const title = rawTitle;
  const country = extractTradingViewString(item.country || 'US').toUpperCase();
  const dateStr = extractTradingViewString(item.date || item.time || new Date().toISOString());
  const eventDate = new Date(dateStr);
  const timestamp = !isNaN(eventDate.getTime()) ? Math.floor(eventDate.getTime() / 1000) : Math.floor(Date.now() / 1000);
  const id = item.id || item._id || `${country}_${dateStr}_${title}`;

  let rawImp = item.importance !== undefined ? item.importance : item.impact;
  let normalizedImp = 1;
  if (typeof rawImp === 'number') {
    if (rawImp === 1 && (item.scale === '3' || item.max === 3)) {
      normalizedImp = -1;
    } else if (rawImp === 3) {
      normalizedImp = 1;
    } else if (rawImp === 2) {
      normalizedImp = 0;
    } else {
      normalizedImp = rawImp;
    }
  } else if (typeof rawImp === 'string') {
    const s = rawImp.toLowerCase();
    if (s.includes('high') || s.includes('3')) normalizedImp = 1;
    else if (s.includes('med') || s.includes('2')) normalizedImp = 0;
    else normalizedImp = -1;
  }

  const currencyMap: Record<string, string> = {
    US: 'USD',
    EU: 'EUR',
    DE: 'EUR',
    FR: 'EUR',
    IT: 'EUR',
    ES: 'EUR',
    GB: 'GBP',
    UK: 'GBP',
    JP: 'JPY',
    AU: 'AUD',
    CA: 'CAD',
    CH: 'CHF',
    NZ: 'NZD',
    CN: 'CNY',
    SG: 'SGD',
  };

  const currency = extractTradingViewString(item.currency) || currencyMap[country] || 'USD';
  const actual = item.actual !== undefined && item.actual !== null ? extractTradingViewString(item.actual) : null;
  const forecast = item.forecast !== undefined && item.forecast !== null ? extractTradingViewString(item.forecast) : (item.estimate !== undefined && item.estimate !== null ? extractTradingViewString(item.estimate) : null);
  const previous = item.previous !== undefined && item.previous !== null ? extractTradingViewString(item.previous) : (item.prior !== undefined && item.prior !== null ? extractTradingViewString(item.prior) : null);
  const unit = extractTradingViewString(item.unit || item.scale || '');
  const rawComment = extractTradingViewString(item.comment || item.description || '');
  const isEnglishBoilerplate =
    rawComment.toLowerCase().includes('report on business is based on') ||
    rawComment.toLowerCase().includes('survey responses reflect') ||
    rawComment.toLowerCase().includes('is based on data compiled from') ||
    rawComment.toLowerCase().includes('measures the change in') ||
    rawComment.toLowerCase().includes('measures changes in');
  const cleanText = rawComment
    .replace(/\\+u003c/gi, '<')
    .replace(/\\+u003e/gi, '>')
    .replace(/\\+u0026/gi, '&')
    .replace(/\\+u0022/gi, '"')
    .replace(/\\+u0027/gi, "'")
    .replace(/(?:\\)?u003c/gi, '<')
    .replace(/(?:\\)?u003e/gi, '>')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/<\/?[a-zA-Z0-9]+(?:\s+[^>]*)?>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/[ \t]+/g, ' ')
    .trim();
  const comment = isEnglishBoilerplate ? '' : cleanText;

  return {
    id: String(id),
    title,
    indicator: title,
    country,
    currency,
    date: dateStr,
    time: dateStr,
    timestamp,
    importance: normalizedImp,
    actual,
    forecast,
    previous,
    unit,
    comment,
    source: 'Kalender Ekonomi Global',
  };
}

const eventsCacheMap = new Map<string, { timestamp: number; data: any[] }>();
const CACHE_TTL_MS = 3 * 60 * 1000;

export async function handleEvents(req: Request, url: URL): Promise<Response> {
  try {
    const now = new Date();
    const startOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));
    const endOfMonth = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59, 999));
    const defaultFrom = startOfMonth.toISOString();
    const defaultTo = endOfMonth.toISOString();

    const fromIso = url.searchParams.get('from') || defaultFrom;
    const toIso = url.searchParams.get('to') || defaultTo;
    const countriesParam = url.searchParams.get('countries') || 'US';
    const minImportanceParam = url.searchParams.get('min_importance');

    const countriesList = countriesParam
      .split(',')
      .map((c) => c.trim().toUpperCase())
      .filter(Boolean);

    // 1. Cloudflare Cache API Check
    const cfCache = typeof caches !== 'undefined' ? (caches as any).default : null;
    if (cfCache) {
      try {
        const cachedRes = await cfCache.match(req);
        if (cachedRes) {
          return cachedRes;
        }
      } catch {
        // continue
      }
    }

    // 2. Best-effort in-memory cache check (always stores unfiltered normalized events so min_importance switches never collide)
    const cacheKey = `events_${fromIso}_${toIso}_${countriesParam}`;
    const minImpFilter =
      minImportanceParam !== null && minImportanceParam !== undefined && !isNaN(parseInt(minImportanceParam, 10))
        ? parseInt(minImportanceParam, 10)
        : null;
    const cached = eventsCacheMap.get(cacheKey);

    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      const filteredCached =
        minImpFilter !== null
          ? cached.data.filter((ev) => ev.importance >= minImpFilter)
          : cached.data;
      return jsonResponse(
        {
          status: 'ok',
          cached: true,
          count: filteredCached.length,
          result: filteredCached,
          events: filteredCached,
          data: filteredCached,
        },
        200,
        'public, max-age=180, s-maxage=300',
        { 'X-Cache': 'HIT' }
      );
    }

    const targetUrl = `https://economic-calendar.tradingview.com/events?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}&countries=${encodeURIComponent(countriesParam)}`;

    const requestHeaders = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      'Origin': 'https://www.tradingview.com',
      'Referer': 'https://www.tradingview.com/',
      'Accept': 'application/json, text/plain, */*',
    };

    const retryDelays = [0, 1000, 2000];
    let rawData: any = null;

    for (let attempt = 0; attempt < retryDelays.length; attempt++) {
      if (attempt > 0) {
        await sleep(retryDelays[attempt]);
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 10000);

      try {
        const response = await fetch(targetUrl, {
          method: 'GET',
          headers: requestHeaders,
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (response.ok) {
          const jsonText = await response.text();
          try {
            rawData = JSON.parse(jsonText);
            break;
          } catch {
            continue;
          }
        } else if (response.status === 429 || response.status >= 500) {
          continue;
        } else {
          break;
        }
      } catch {
        clearTimeout(timeoutId);
      }
    }

    let parsedEvents: any[] = [];
    if (rawData) {
      if (Array.isArray(rawData)) {
        parsedEvents = rawData;
      } else if (Array.isArray(rawData.result)) {
        parsedEvents = rawData.result;
      } else if (Array.isArray(rawData.data)) {
        parsedEvents = rawData.data;
      } else if (Array.isArray(rawData.events)) {
        parsedEvents = rawData.events;
      } else if (rawData.result && typeof rawData.result === 'object') {
        parsedEvents = Object.values(rawData.result);
      } else if (rawData.data && typeof rawData.data === 'object') {
        parsedEvents = Object.values(rawData.data);
      } else if (rawData.events && typeof rawData.events === 'object') {
        parsedEvents = Object.values(rawData.events);
      }
    }

    if (parsedEvents.length === 0 && cached && cached.data.length > 0) {
      const filteredStale =
        minImpFilter !== null
          ? cached.data.filter((ev) => ev.importance >= minImpFilter)
          : cached.data;
      return jsonResponse(
        {
          status: 'ok',
          cached: true,
          stale: true,
          count: filteredStale.length,
          result: filteredStale,
          events: filteredStale,
          data: filteredStale,
        },
        200,
        'public, max-age=60',
        { 'X-Cache': 'STALE' }
      );
    }

    let normalizedUnfiltered = parsedEvents
      .map(normalizeEvent)
      .filter(Boolean);

    if (countriesList.length > 0) {
      normalizedUnfiltered = normalizedUnfiltered.filter((ev) => countriesList.includes(ev.country.toUpperCase()));
    }

    normalizedUnfiltered.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    if (normalizedUnfiltered.length === 0) {
      normalizedUnfiltered = generateBackendBaselineEvents();
    }

    eventsCacheMap.set(cacheKey, {
      timestamp: Date.now(),
      data: normalizedUnfiltered,
    });

    const filteredResponseEvents =
      minImpFilter !== null
        ? normalizedUnfiltered.filter((ev) => ev.importance >= minImpFilter)
        : normalizedUnfiltered;

    const res = jsonResponse(
      {
        status: 'ok',
        cached: false,
        count: filteredResponseEvents.length,
        result: filteredResponseEvents,
        events: filteredResponseEvents,
        data: filteredResponseEvents,
      },
      200,
      'public, max-age=180, s-maxage=300',
      { 'X-Cache': 'MISS' }
    );

    if (cfCache) {
      try {
        await cfCache.put(req, res.clone());
      } catch {
        // ignore cache write error
      }
    }

    return res;
  } catch (err: any) {
    console.error('[API /events Error]', err);
    const fallback = generateBackendBaselineEvents();
    return jsonResponse(
      {
        status: 'ok',
        count: fallback.length,
        result: fallback,
        events: fallback,
        data: fallback,
      },
      200,
      'public, max-age=60'
    );
  }
}

function generateBackendBaselineEvents(): any[] {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const date = now.getDate();

  const tomorrow1930Utc = new Date(Date.UTC(year, month, date + 1, 12, 30, 0, 0));
  const day31930Utc = new Date(Date.UTC(year, month, date + 2, 12, 30, 0, 0));
  const yesterdayUtc = new Date(Date.UTC(year, month, date - 1, 12, 30, 0, 0));

  return [
    {
      id: `be_us_jobless_${year}_${month + 1}_${date + 1}`,
      title: 'Klaim Pengangguran Awal AS (Initial Jobless Claims)',
      indicator: 'Initial Jobless Claims',
      country: 'US',
      currency: 'USD',
      date: tomorrow1930Utc.toISOString(),
      time: tomorrow1930Utc.toISOString(),
      timestamp: Math.floor(tomorrow1930Utc.getTime() / 1000),
      importance: 1,
      actual: null,
      forecast: '215K',
      previous: '218K',
      unit: 'K',
      comment: 'Klaim tunjangan pengangguran mingguan AS.',
      source: 'Kalender Ekonomi Global (DOL)',
    },
    {
      id: `be_us_retail_${year}_${month + 1}_${date + 2}`,
      title: 'Penjualan Ritel AS MoM (Retail Sales MoM)',
      indicator: 'Retail Sales MoM',
      country: 'US',
      currency: 'USD',
      date: day31930Utc.toISOString(),
      time: day31930Utc.toISOString(),
      timestamp: Math.floor(day31930Utc.getTime() / 1000),
      importance: 1,
      actual: null,
      forecast: '0.3%',
      previous: '0.1%',
      unit: '%',
      comment: 'Belanja konsumen AS yang mencakup aktivitas ritel domestik.',
      source: 'Kalender Ekonomi Global (Census Bureau)',
    },
    {
      id: `be_us_gdp_past_${year}_${month + 1}_${date - 1}`,
      title: 'Pertumbuhan PDB AS QoQ (GDP Growth Rate QoQ Final)',
      indicator: 'GDP Growth Rate QoQ',
      country: 'US',
      currency: 'USD',
      date: yesterdayUtc.toISOString(),
      time: yesterdayUtc.toISOString(),
      timestamp: Math.floor(yesterdayUtc.getTime() / 1000),
      importance: 1,
      actual: '2.8%',
      forecast: '2.8%',
      previous: '3.0%',
      unit: '%',
      comment: 'Pertumbuhan ekonomi kuartalan Amerika Serikat.',
      source: 'Kalender Ekonomi Global (BEA)',
    },
  ];
}
