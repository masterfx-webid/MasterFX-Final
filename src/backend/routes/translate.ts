import { jsonResponse, errorResponse } from '../utils';
import { Env } from '../types';
import {
  cleanFinancialText,
  isAlreadyIndonesian,
} from '../../services/newsTranslator';
import { generateWithPrexzyOnline, cleanPrexzyPlainText } from './prexzy';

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
  const corruptPatterns = [
    /\b(__ENT_\d+__|___ENT_\d+___)\b/i,
    /\b(Hubungan yang dimainkan|Level untuk ditonton)\b/i,
    /\b(one-week high on softer|a one-week high pada hari)\b/i,
    /^(maaf|sorry|saya tidak dapat|i cannot|as an ai|sebagai ai)\b/i,
  ];
  return corruptPatterns.some((p) => p.test(translated.trim()));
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

function parseJsonArrayFromAiOutput(raw: string, expectedCount: number): string[] | null {
  const cleaned = cleanPrexzyPlainText(raw)
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // Attempt 1: direct JSON array extraction
  const startIdx = cleaned.indexOf('[');
  const endIdx = cleaned.lastIndexOf(']');
  if (startIdx !== -1 && endIdx > startIdx) {
    const candidate = cleaned.slice(startIdx, endIdx + 1);
    try {
      const parsed = JSON.parse(candidate);
      if (Array.isArray(parsed) && parsed.length === expectedCount) {
        const strs = parsed.map((item) => (typeof item === 'string' ? item.trim() : String(item ?? '').trim()));
        if (strs.every((s) => s.length > 0 && !isCorruptTranslation(s))) {
          return strs;
        }
      }
    } catch {
      // Try numbered-line fallback below
    }
  }

  // Attempt 2: numbered format like "[1] ..." or "1. ..."
  const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const numbered = new Map<number, string>();
  for (const line of lines) {
    const match = line.match(/^(?:\[?(\d{1,2})\]?[.):-]\s+)(.+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      const val = match[2].replace(/^["']|["']$/g, '').trim();
      if (num >= 1 && num <= expectedCount && val) {
        numbered.set(num, val);
      }
    }
  }
  if (numbered.size === expectedCount) {
    const out: string[] = [];
    for (let i = 1; i <= expectedCount; i++) {
      const val = numbered.get(i);
      if (!val || isCorruptTranslation(val)) return null;
      out.push(val);
    }
    return out;
  }

  // Attempt 3: single item plain output
  if (expectedCount === 1 && cleaned.length > 0 && !isCorruptTranslation(cleaned)) {
    const unwrapped = cleaned.replace(/^["“]|["”]$/g, '').trim();
    if (unwrapped.length > 0) return [unwrapped];
  }

  return null;
}

interface AiBatchResult {
  items: string[] | null;
  model?: string;
  modelName?: string;
}

async function translateBatchWithPrexzyAi(
  chunk: string[],
  targetLang: 'id' | 'en',
  preferredModel?: string
): Promise<AiBatchResult> {
  if (chunk.length === 0) return { items: [] };

  const targetName = targetLang === 'id' ? 'Bahasa Indonesia' : 'English';
  const prompt =
    chunk.length === 1
      ? `Terjemahkan teks berita keuangan berikut ke ${targetName} yang natural, akurat, dan profesional. Pertahankan ticker, angka, mata uang, nama tokoh, dan institusi. Balas HANYA dengan hasil terjemahan tanpa penjelasan, tanpa tanda kutip pembungkus, dan tanpa catatan tambahan.\n\n${chunk[0]}`
      : [
          `Terjemahkan semua ${chunk.length} teks berita keuangan di bawah ini ke ${targetName} yang natural, akurat, dan profesional.`,
          `Pertahankan ticker (mis. BTC, ETH, XAUUSD, ETF), angka, mata uang, nama tokoh, dan institusi.`,
          `Jangan menambahkan penjelasan, pembuka, atau catatan apa pun.`,
          `Balas HANYA dengan array JSON berisi tepat ${chunk.length} string terjemahan sesuai urutan:`,
          JSON.stringify(chunk),
        ].join('\n');

  const aiRes = await generateWithPrexzyOnline(prompt, {
    preferredModel,
    maxTotalMs: 11000,
    waveTimeoutMs: 8500,
    preferFastBatch: true,
  });

  if (!aiRes || !aiRes.text) {
    return { items: null };
  }

  const parsed = parseJsonArrayFromAiOutput(aiRes.text, chunk.length);
  if (parsed) {
    return {
      items: parsed.map((t) => cleanAndFormatTranslation(t)),
      model: aiRes.model,
      modelName: aiRes.modelName,
    };
  }

  // Fallback retry: try numbered prompt with another fast call if batch JSON was malformed
  if (chunk.length > 1) {
    const numberedInput = chunk.map((txt, idx) => `${idx + 1}. ${txt.replace(/\s+/g, ' ').trim()}`).join('\n');
    const retryPrompt = [
      `Terjemahkan setiap baris berita keuangan berikut ke ${targetName} yang natural dan profesional.`,
      `Pertahankan nomor baris (1. sampai ${chunk.length}.), ticker, angka, mata uang, dan nama institusi.`,
      `Balas HANYA daftar bernomor tanpa penjelasan tambahan:`,
      numberedInput,
    ].join('\n');

    const retryRes = await generateWithPrexzyOnline(retryPrompt, {
      preferredModel: aiRes.model,
      maxTotalMs: 9500,
      waveTimeoutMs: 7500,
      preferFastBatch: true,
    });

    if (retryRes && retryRes.text) {
      const retryParsed = parseJsonArrayFromAiOutput(retryRes.text, chunk.length);
      if (retryParsed) {
        return {
          items: retryParsed.map((t) => cleanAndFormatTranslation(t)),
          model: retryRes.model,
          modelName: retryRes.modelName,
        };
      }
    }
  }

  return { items: null, model: aiRes.model, modelName: aiRes.modelName };
}

/**
 * Last-resort Google Translate GTX backup (only used if every online AI model fails)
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
    // ignore
  }

  return null;
}

export interface TranslateBatchMeta {
  translations: string[];
  engine: 'masterfx-ai' | 'google-translate' | 'cache';
  model?: string;
  modelName?: string;
}

/**
 * Translate multiple texts to Indonesian using online Prexzy AI models with automatic failover:
 * 1. Checks in-memory cache and authentic Indonesian detection
 * 2. Batches missing texts through live online Prexzy AI models (auto-switches if preferred is offline)
 * 3. Uses Google Translate GTX only as a last-resort safety net if all AI models fail
 */
export async function translateTextsWithMeta(
  texts: string[],
  targetLang: 'id' | 'en' = 'id',
  _env?: Env,
  preferredModel?: string
): Promise<TranslateBatchMeta> {
  if (!texts || texts.length === 0) {
    return { translations: [], engine: 'cache' };
  }

  const results: string[] = new Array(texts.length);
  const missingIndices: number[] = [];
  const missingTexts: string[] = [];

  for (let i = 0; i < texts.length; i++) {
    const raw = texts[i] || '';
    if (!raw.trim()) {
      results[i] = raw;
      continue;
    }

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
    return { translations: results, engine: 'cache' };
  }

  // Group missing items into smart character-bounded batches for online Prexzy AI
  const batches: Array<{ indices: number[]; texts: string[] }> = [];
  let curIndices: number[] = [];
  let curTexts: string[] = [];
  let curChars = 0;
  const MAX_ITEMS_PER_BATCH = 8;
  const MAX_CHARS_PER_BATCH = 2600;

  for (let m = 0; m < missingTexts.length; m++) {
    const t = missingTexts[m];
    const len = t.length;
    if (
      curTexts.length > 0 &&
      (curTexts.length >= MAX_ITEMS_PER_BATCH || curChars + len > MAX_CHARS_PER_BATCH)
    ) {
      batches.push({ indices: curIndices, texts: curTexts });
      curIndices = [];
      curTexts = [];
      curChars = 0;
    }
    curIndices.push(missingIndices[m]);
    curTexts.push(t);
    curChars += len;
  }
  if (curTexts.length > 0) {
    batches.push({ indices: curIndices, texts: curTexts });
  }

  let usedAiModel: string | undefined;
  let usedAiModelName: string | undefined;
  let usedAi = false;
  let usedBackup = false;

  // Run up to 2 AI batches concurrently for fast throughput without overloading endpoints
  const BATCH_CONCURRENCY = 2;
  for (let b = 0; b < batches.length; b += BATCH_CONCURRENCY) {
    const slice = batches.slice(b, b + BATCH_CONCURRENCY);
    await Promise.allSettled(
      slice.map(async (batch) => {
        const aiOut = await translateBatchWithPrexzyAi(batch.texts, targetLang, preferredModel);
        if (aiOut.items && aiOut.items.length === batch.texts.length) {
          usedAi = true;
          usedAiModel = aiOut.model || usedAiModel;
          usedAiModelName = aiOut.modelName || usedAiModelName;
          for (let j = 0; j < batch.texts.length; j++) {
            const cleaned = cleanAndFormatTranslation(aiOut.items[j]);
            results[batch.indices[j]] = cleaned;
            setCachedTranslation(batch.texts[j], targetLang, cleaned);
          }
          return;
        }

        // Last-resort Google GTX fallback for items in this failed batch so nothing stays stuck in English
        const fallbackPromises = batch.texts.map(async (txt, idxInBatch) => {
          const trans = await translateSingleGoogleGtx(txt, targetLang);
          const targetIdx = batch.indices[idxInBatch];
          if (trans && trans.trim()) {
            usedBackup = true;
            const cleaned = cleanAndFormatTranslation(trans);
            results[targetIdx] = cleaned;
            setCachedTranslation(txt, targetLang, cleaned);
          }
        });
        await Promise.allSettled(fallbackPromises);
      })
    );
  }

  for (let m = 0; m < missingTexts.length; m++) {
    const origIdx = missingIndices[m];
    if (!results[origIdx]) {
      results[origIdx] = missingTexts[m];
    }
  }

  return {
    translations: results,
    engine: usedAi ? 'masterfx-ai' : usedBackup ? 'google-translate' : 'cache',
    model: usedAiModel,
    modelName: usedAiModelName,
  };
}

export async function translateTexts(
  texts: string[],
  targetLang: 'id' | 'en' = 'id',
  env?: Env,
  preferredModel?: string
): Promise<string[]> {
  const res = await translateTextsWithMeta(texts, targetLang, env, preferredModel);
  return res.translations;
}

/**
 * Handle POST /api/translate
 * Translates texts to Indonesian using online Prexzy AI models with automatic failover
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
    const preferredModel =
      (typeof body?.masterfxModel === 'string' ? body.masterfxModel.trim() : '') ||
      req.headers.get('x-masterfx-model') ||
      undefined;

    if (texts.length === 0) {
      return jsonResponse({ translations: [], engine: 'cache' });
    }

    const limitedTexts = texts.slice(0, 50);
    const meta = await translateTextsWithMeta(limitedTexts, targetLang, env, preferredModel);

    return jsonResponse({
      targetLang,
      translations: meta.translations,
      engine: meta.engine,
      model: meta.model,
      modelName: meta.modelName,
    });
  } catch (err: any) {
    console.error('[Translate Route Error]', err);
    return errorResponse(err.message || 'Failed to translate', 500);
  }
}
