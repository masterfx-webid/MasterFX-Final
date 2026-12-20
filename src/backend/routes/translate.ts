import { jsonResponse, errorResponse } from '../utils';
import { Env } from '../types';
import {
  cleanFinancialText,
  isAlreadyIndonesian,
} from '../../services/newsTranslator';

export {
  cleanFinancialText,
  isAlreadyIndonesian,
};

// High-capacity in-memory LRU cache for translations
const translationCache = new Map<string, string>();
const MAX_CACHE_SIZE = 15000;

function getCacheKey(text: string, targetLang: string): string {
  return `${targetLang}:${text.trim()}`;
}

export function decodeHtmlEntities(str: string): string {
  if (!str) return '';
  return str
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(dec))
    .replace(/&([a-z]+);/gi, (match) => {
      const map: Record<string, string> = {
        apos: "'",
        nbsp: ' ',
        copy: '©',
        reg: '®',
        trade: '™',
      };
      return map[match.slice(1, -1)] || match;
    });
}

export function isCorruptTranslation(translated?: string): boolean {
  if (!translated || !translated.trim()) return true;
  // Detect leftover regex replacement patterns or unrendered placeholders
  const corruptPatterns = [
    /\b(__ENT_\d+__|___ENT_\d+___)\b/i,
    /\b(Hubungan yang dimainkan|Level untuk ditonton)\b/i,
    /\b(one-week high on softer|a one-week high pada hari)\b/i,
  ];
  return corruptPatterns.some((p) => p.test(translated));
}

/**
 * Clean up spacing, currency formats, and market terminology
 */
export function cleanAndFormatTranslation(text: string): string {
  return decodeHtmlEntities(cleanFinancialText(text));
}

export function getCachedTranslation(text: string, targetLang: string = 'id'): string | undefined {
  if (!text) return undefined;
  const cached = translationCache.get(getCacheKey(text, targetLang));
  if (cached && isCorruptTranslation(cached)) {
    translationCache.delete(getCacheKey(text, targetLang));
    return undefined;
  }
  return cached;
}

export function setCachedTranslation(text: string, targetLang: string, translated: string) {
  if (!text || !translated) return;
  const cleaned = cleanAndFormatTranslation(translated);
  if (isCorruptTranslation(cleaned)) {
    return;
  }
  if (translationCache.size >= MAX_CACHE_SIZE) {
    const firstKey = translationCache.keys().next().value;
    if (firstKey) translationCache.delete(firstKey);
  }
  translationCache.set(getCacheKey(text, targetLang), cleaned);
}


/**
 * Primary Google Translate Engine (Non-AI, Google GTX API)
 * High speed, high reliability, zero token cost, authentic translation
 */
async function translateSingleGoogleGtx(text: string, targetLang: string): Promise<string | null> {
  const trimmed = text.trim();
  if (!trimmed) return trimmed;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4500);

    const res = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=${targetLang}&dt=t`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)',
      },
      body: new URLSearchParams({ q: trimmed }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      const data: any = await res.json();
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const full = data[0]
          .map((item: any) => (Array.isArray(item) && typeof item[0] === 'string' ? item[0] : ''))
          .join('');
        if (full.trim()) {
          return decodeHtmlEntities(full.trim());
        }
      }
    }
  } catch {
    // Try fallback
  }

  // Backup Google client
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    const dictRes = await fetch(
      `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=auto&tl=${targetLang}&q=${encodeURIComponent(trimmed)}`,
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)',
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timeoutId);

    if (dictRes.ok) {
      const data: any = await dictRes.json();
      if (Array.isArray(data)) {
        const val = typeof data[0] === 'string' ? data[0] : (Array.isArray(data[0]) ? data[0][0] : '');
        if (val && typeof val === 'string' && val.trim()) {
          return decodeHtmlEntities(val.trim());
        }
      }
    }
  } catch {
    // ignore
  }

  return null;
}

/**
 * Translate multiple texts using Google Translation engine (Non-AI, standard Google Translate):
 * 1. Checks in-memory cache and authentic Indonesian detection
 * 2. Attempts official Google Translation API v2 (https://translation.googleapis.com/language/translate/v2)
 * 3. Falls back seamlessly to Google GTX/dict translation endpoints
 */
export async function translateTexts(
  texts: string[],
  targetLang: 'id' | 'en' = 'id',
  env?: Env
): Promise<string[]> {
  if (!texts || texts.length === 0) return [];

  const results: string[] = new Array(texts.length);
  const missingIndices: number[] = [];
  const missingTexts: string[] = [];

  // 1. Check cache and authentic Indonesian text first
  for (let i = 0; i < texts.length; i++) {
    const raw = texts[i] || '';
    if (!raw.trim()) {
      results[i] = raw;
      continue;
    }

    // If text is already authentic Indonesian, keep it
    if (targetLang === 'id' && isAlreadyIndonesian(raw)) {
      results[i] = cleanAndFormatTranslation(raw);
      continue;
    }

    const cached = getCachedTranslation(raw, targetLang);
    if (cached && !isCorruptTranslation(cached)) {
      results[i] = cached;
    } else {
      missingIndices.push(i);
      missingTexts.push(raw);
    }
  }

  if (missingTexts.length === 0) {
    return results;
  }


  // 3. Translate missing texts using Google Translate engine (Non-AI, Google GTX/Web)
  // Process with concurrency of 6 for rapid throughput
  const CONCURRENCY = 6;
  const stillMissingIndices: number[] = [];
  const stillMissingTexts: string[] = [];

  for (let m = 0; m < missingTexts.length; m++) {
    const origIdx = missingIndices[m];
    if (!results[origIdx]) {
      stillMissingIndices.push(origIdx);
      stillMissingTexts.push(missingTexts[m]);
    }
  }

  for (let b = 0; b < stillMissingTexts.length; b += CONCURRENCY) {
    const chunkTexts = stillMissingTexts.slice(b, b + CONCURRENCY);
    const chunkIndices = stillMissingIndices.slice(b, b + CONCURRENCY);

    const promises = chunkTexts.map(async (txt, idxInChunk) => {
      const trans = await translateSingleGoogleGtx(txt, targetLang);
      const targetIdx = chunkIndices[idxInChunk];
      if (trans && trans.trim()) {
        const cleaned = cleanAndFormatTranslation(trans);
        results[targetIdx] = cleaned;
        setCachedTranslation(txt, targetLang, cleaned);
      }
    });

    await Promise.allSettled(promises);
  }

  // 4. For any item that couldn't be translated over the network, keep the original text
  for (let m = 0; m < missingTexts.length; m++) {
    const origIdx = missingIndices[m];
    if (!results[origIdx]) {
      results[origIdx] = missingTexts[m];
    }
  }

  return results;
}

/**
 * Handle POST /api/translate
 * Translates texts to Indonesian using Google Translate (non-AI)
 */
export async function handleTranslate(req: Request, _url: URL, env?: Env): Promise<Response> {
  if (req.method !== 'POST') {
    return errorResponse('Method Not Allowed', 405);
  }

  try {
    const body = await req.json();
    const texts: string[] = Array.isArray(body?.texts)
      ? body.texts
      : typeof body?.text === 'string'
      ? [body.text]
      : [];
    const targetLang: 'id' | 'en' = body?.targetLang === 'en' ? 'en' : 'id';

    if (texts.length === 0) {
      return jsonResponse({ translations: [] });
    }

    // Process up to 50 items per request
    const limitedTexts = texts.slice(0, 50);
    const translations = await translateTexts(limitedTexts, targetLang, env);

    return jsonResponse({
      targetLang,
      translations,
      engine: 'google-translate',
    });
  } catch (err: any) {
    console.error('[Translate Route Error]', err);
    return errorResponse(err.message || 'Failed to translate', 500);
  }
}
