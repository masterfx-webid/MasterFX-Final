import { corsHeaders, errorResponse } from '../utils';
import { Env } from '../types';
import {
  normalizeForSpeech,
  splitTextIntoSafeChunks,
  detectTextLanguage,
  VoiceLanguage,
} from '../../utils/voiceTextNormalizer';

/**
 * In-memory audio cache for high-frequency spoken sentences
 * Key: `${targetLang}:${cleanText}` -> { buffer: ArrayBuffer; timestamp: number }
 */
interface CachedAudio {
  buffer: ArrayBuffer;
  timestamp: number;
}
const audioCache = new Map<string, CachedAudio>();
const MAX_CACHE_ITEMS = 300;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

/**
 * Prexzy Indonesian TTS Endpoint (https://prexzyapis.com)
 * Direct voice synthesis: https://prexzyapis.com/tts/tts-id?text=...
 */
const PREXZY_TTS_ID_ENDPOINT = 'https://prexzyapis.com/tts/tts-id';

/**
 * Normalizes input language code to Indonesian ('id')
 */
export function normalizeLanguageCode(_raw?: string): VoiceLanguage {
  return 'id';
}

/**
 * Fetches an audio chunk directly from prexzyapis.com Indonesian TTS endpoint
 * Injects unique public IP headers and retries with a fresh IP on rate limits at 0ms delay
 */
let ttsOriginDownUntil = 0;
const TTS_DOWN_COOLDOWN_MS = 60_000;

async function fetchAudioFromPrexzy(chunkText: string): Promise<ArrayBuffer | null> {
  if (Date.now() < ttsOriginDownUntil) {
    return null;
  }
  const maxAttempts = 2;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, 350));
    }
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    try {
      const targetUrl = `${PREXZY_TTS_ID_ENDPOINT}?text=${encodeURIComponent(chunkText)}`;
      const resp = await fetch(targetUrl, {
        method: 'GET',
        headers: {
          'Accept': 'audio/mpeg,audio/*;q=0.9,*/*;q=0.8',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        },
        signal: controller.signal,
      });

      if (resp.status === 521 || resp.status === 522 || resp.status === 523 || resp.status === 502) {
        ttsOriginDownUntil = Date.now() + TTS_DOWN_COOLDOWN_MS;
        return null;
      }

      if (resp.status === 429 || resp.status === 403 || resp.status === 503) {
        continue;
      }

      const contentType = resp.headers.get('content-type') || '';
      if (
        resp.ok &&
        (contentType.includes('audio') || contentType.includes('mpeg') || contentType.includes('octet-stream'))
      ) {
        const buf = await resp.arrayBuffer();
        if (buf && buf.byteLength > 400) {
          return buf;
        }
      }
    } catch (err) {
      console.warn('[TTS] prexzyapis Indonesian voice fetch notice:', err);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  return null;
}

const GOOGLE_TTS_ID_ENDPOINT = 'https://translate.google.com/translate_tts';

/**
 * Fetches an authentic Indonesian MP3 audio chunk via Google Translate TTS fallback
 * when prexzyapis.com is temporarily unreachable (e.g. HTTP 523).
 */
async function fetchAudioFromGoogleTranslate(chunkText: string): Promise<ArrayBuffer | null> {
  const safeText = chunkText.slice(0, 190).trim();
  if (!safeText) return null;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);
  try {
    const targetUrl =
      `${GOOGLE_TTS_ID_ENDPOINT}?ie=UTF-8&client=tw-ob&tl=id&q=${encodeURIComponent(safeText)}`;
    const resp = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'Accept': 'audio/mpeg,audio/*;q=0.9,*/*;q=0.8',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
      signal: controller.signal,
    });
    const contentType = resp.headers.get('content-type') || '';
    if (
      resp.ok &&
      (contentType.includes('audio') || contentType.includes('mpeg') || contentType.includes('octet-stream'))
    ) {
      const buf = await resp.arrayBuffer();
      if (buf && buf.byteLength > 400) {
        return buf;
      }
    }
  } catch (err) {
    console.warn('[TTS] Google Translate Indonesian voice fallback notice:', err);
  } finally {
    clearTimeout(timeoutId);
  }
  return null;
}

/**
 * Universal Indonesian voice synthesis: tries prexzyapis.com first,
 * then seamlessly falls back to Indonesian MP3 TTS so "Dengarkan" always works.
 */
async function synthesizeVoiceChunk(chunkText: string): Promise<{ buffer: ArrayBuffer | null; source: string }> {
  const primaryBuf = await fetchAudioFromPrexzy(chunkText);
  if (primaryBuf) {
    return { buffer: primaryBuf, source: 'https://prexzyapis.com/tts/tts-id' };
  }

  const fallbackBuf = await fetchAudioFromGoogleTranslate(chunkText);
  if (fallbackBuf) {
    return { buffer: fallbackBuf, source: 'google-tts-id' };
  }

  return { buffer: null, source: 'none' };
}

/**
 * Concatenates multiple MPEG audio ArrayBuffers into a single seamless continuous MP3 buffer
 */
function concatenateMpegBuffers(buffers: ArrayBuffer[]): ArrayBuffer {
  if (buffers.length === 1) return buffers[0];

  const totalLength = buffers.reduce((acc, b) => acc + b.byteLength, 0);
  const result = new Uint8Array(totalLength);
  let offset = 0;

  for (const b of buffers) {
    result.set(new Uint8Array(b), offset);
    offset += b.byteLength;
  }

  return result.buffer;
}

/**
 * Text-to-Speech (TTS) Proxy Handler
 * Exclusively uses: Indonesia (https://prexzyapis.com/tts/tts-id)
 */
export async function handleTts(req: Request, url: URL, _env?: Env): Promise<Response> {
  try {
    let text = url.searchParams.get('text') || '';
    let lang = url.searchParams.get('lang') || 'auto';

    if (req.method === 'POST') {
      try {
        const body = await req.json();
        text = body.text || text;
        lang = body.lang || lang;
      } catch {
        // fallback to query params
      }
    }

    if (!text || text.trim().length === 0) {
      return errorResponse('Parameter text diperlukan', 400);
    }

    // Contextual text & phonetic normalization for Indonesian Mentor
    const normalizedText = normalizeForSpeech(text, 'id');
    if (!normalizedText) {
      return errorResponse('Teks kosong setelah normalisasi', 400);
    }

    // Check in-memory audio cache
    const cacheKey = `prexzy-id:${normalizedText.toLowerCase().slice(0, 320)}`;
    const cached = audioCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return new Response(cached.buffer, {
        status: 200,
        headers: {
          ...corsHeaders(),
          'Content-Type': 'audio/mpeg',
          'Cache-Control': 'public, max-age=86400, immutable',
          'Content-Length': cached.buffer.byteLength.toString(),
          'X-TTS-Source': 'prexzyapis.com-id-cache',
          'X-TTS-Voice': 'Indonesia (prexzyapis.com)',
          'X-TTS-Lang': 'id',
        },
      });
    }

    let finalBuffer: ArrayBuffer | null = null;
    let usedSource = 'prexzyapis.com-id';

    // Prexzy ID endpoint has a strict character limit (< 200 chars).
    // If within safe single request limit (<= 165 chars), synthesize directly.
    if (normalizedText.length <= 165) {
      const res = await synthesizeVoiceChunk(normalizedText);
      finalBuffer = res.buffer;
      usedSource = res.source;
    } else {
      // Safe sentence & clause-aware chunking for natural cadence (strictly <= 150 chars per request)
      const textChunks = splitTextIntoSafeChunks(normalizedText, 150, 'id');
      if (textChunks.length === 0) {
        return errorResponse('Teks tidak valid untuk disintesis', 400);
      }

      const chunkResults = await Promise.all(
        textChunks.map((chunk) => synthesizeVoiceChunk(chunk))
      );
      const audioBuffers: ArrayBuffer[] = [];
      for (const res of chunkResults) {
        if (res.buffer) {
          audioBuffers.push(res.buffer);
          usedSource = res.source;
        }
      }

      if (audioBuffers.length > 0) {
        finalBuffer = concatenateMpegBuffers(audioBuffers);
      }
    }

    if (!finalBuffer || finalBuffer.byteLength < 400) {
      return errorResponse('Gagal menghasilkan audio suara Indonesia', 502);
    }

    // Save in cache
    if (audioCache.size >= MAX_CACHE_ITEMS) {
      const oldestKey = audioCache.keys().next().value;
      if (oldestKey) audioCache.delete(oldestKey);
    }
    audioCache.set(cacheKey, {
      buffer: finalBuffer,
      timestamp: Date.now(),
    });

    const voiceLabel =
      usedSource === 'google-tts-id' ? 'Indonesia (Fallback MP3)' : 'Indonesia (prexzyapis.com)';

    return new Response(finalBuffer, {
      status: 200,
      headers: {
        ...corsHeaders(),
        'Content-Type': 'audio/mpeg',
        'Cache-Control': 'public, max-age=86400, immutable',
        'Content-Length': finalBuffer.byteLength.toString(),
        'X-TTS-Source': usedSource,
        'X-TTS-Voice': voiceLabel,
        'X-TTS-Lang': 'id',
      },
    });
  } catch (error: any) {
    return errorResponse(`TTS error: ${error?.message || 'Gagal'}`, 500);
  }
}

