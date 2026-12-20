import { corsHeaders, errorResponse } from '../utils';
import { Env } from '../types';
import {
  normalizeForSpeech,
  splitTextIntoSafeChunks,
  VoiceLanguage,
} from '../../utils/voiceTextNormalizer';
import { resolveTtsVoice, TtsVoiceOption } from '../../constants/ttsVoices';

/**
 * In-memory audio cache for high-frequency spoken sentences
 * Key: `${voiceId}:${cleanText}` -> { buffer: ArrayBuffer; contentType: string; timestamp: number }
 */
interface CachedAudio {
  buffer: ArrayBuffer;
  contentType: string;
  timestamp: number;
}
const audioCache = new Map<string, CachedAudio>();
const MAX_CACHE_ITEMS = 300;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

const UPSTREAM_VOICE_HOST = 'https://prexzyapis.com';

export function normalizeLanguageCode(_raw?: string): VoiceLanguage {
  return 'id';
}

function isAllowedAudioUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'tmpfiles.org' ||
      host.endsWith('.tmpfiles.org') ||
      host === 'prexzyapis.com' ||
      host.endsWith('.prexzyapis.com')
    );
  } catch {
    return false;
  }
}

async function fetchAudioChunkForVoice(
  chunkText: string,
  voice: TtsVoiceOption,
  pitch?: number,
  speed?: number
): Promise<{ buffer: ArrayBuffer; contentType: string } | null> {
  const maxAttempts = 2;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 14000);

      const params = new URLSearchParams({ text: chunkText });
      if (voice.format === 'json-wav') {
        if (typeof pitch === 'number' && Number.isFinite(pitch)) {
          params.set('pitch', String(Math.round(Math.min(200, Math.max(50, pitch)))));
        }
        if (typeof speed === 'number' && Number.isFinite(speed)) {
          params.set('speed', String(Math.round(Math.min(300, Math.max(50, speed)))));
        }
      }

      const targetUrl = `${UPSTREAM_VOICE_HOST}${voice.endpoint}?${params.toString()}`;
      const resp = await fetch(targetUrl, {
        method: 'GET',
        headers: {
          Accept: 'audio/mpeg,audio/wav,application/json,audio/*;q=0.9,*/*;q=0.8',
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (resp.status === 429 || resp.status === 403 || resp.status === 503) {
        continue;
      }

      if (!resp.ok) {
        continue;
      }

      const contentType = (resp.headers.get('content-type') || '').toLowerCase();

      // Studio & effect voices respond with JSON containing a temporary WAV audio_url
      if (contentType.includes('application/json')) {
        const json = (await resp.json().catch(() => null)) as { audio_url?: string } | null;
        const audioUrl = json?.audio_url;
        if (audioUrl && isAllowedAudioUrl(audioUrl)) {
          const wavCtrl = new AbortController();
          const wavTimer = setTimeout(() => wavCtrl.abort(), 14000);
          const wavResp = await fetch(audioUrl, {
            method: 'GET',
            headers: {
              Accept: 'audio/wav,audio/mpeg,audio/*;q=0.9,*/*;q=0.8',
              'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
            },
            signal: wavCtrl.signal,
          });
          clearTimeout(wavTimer);

          if (wavResp.ok) {
            const wavBuf = await wavResp.arrayBuffer();
            if (wavBuf && wavBuf.byteLength > 400) {
              const wavType = (wavResp.headers.get('content-type') || 'audio/wav').toLowerCase();
              return {
                buffer: wavBuf,
                contentType: wavType.includes('audio') ? wavType : 'audio/wav',
              };
            }
          }
        }
        continue;
      }

      // Direct MPEG/audio stream
      if (
        contentType.includes('audio') ||
        contentType.includes('mpeg') ||
        contentType.includes('octet-stream')
      ) {
        const buf = await resp.arrayBuffer();
        if (buf && buf.byteLength > 400) {
          return {
            buffer: buf,
            contentType: contentType.includes('wav') ? 'audio/wav' : 'audio/mpeg',
          };
        }
      }
    } catch {
      // Retry next attempt silently
    }
  }

  return null;
}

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
 * Supports all 135 validated MasterFX Voice characters seamlessly.
 */
export async function handleTts(req: Request, url: URL, _env?: Env): Promise<Response> {
  try {
    let text = url.searchParams.get('text') || '';
    let voiceParam = url.searchParams.get('voice') || '';
    let pitchParam: number | undefined;
    let speedParam: number | undefined;

    const qPitch = url.searchParams.get('pitch');
    const qSpeed = url.searchParams.get('speed');
    if (qPitch && Number.isFinite(Number(qPitch))) pitchParam = Number(qPitch);
    if (qSpeed && Number.isFinite(Number(qSpeed))) speedParam = Number(qSpeed);

    if (req.method === 'POST') {
      try {
        const body = await req.json();
        text = body.text || text;
        voiceParam = body.voice || voiceParam;
        if (typeof body.pitch === 'number' && Number.isFinite(body.pitch)) pitchParam = body.pitch;
        if (typeof body.speed === 'number' && Number.isFinite(body.speed)) speedParam = body.speed;
      } catch {
        // fallback to query params
      }
    }

    if (!text || text.trim().length === 0) {
      return errorResponse('Parameter text diperlukan', 400);
    }

    const voice = resolveTtsVoice(voiceParam);
    const normalizedText = normalizeForSpeech(text, 'id');
    if (!normalizedText) {
      return errorResponse('Teks kosong setelah normalisasi', 400);
    }

    const cacheKey = `${voice.id}:${normalizedText.toLowerCase().slice(0, 320)}`;
    const cached = audioCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return new Response(cached.buffer, {
        status: 200,
        headers: {
          ...corsHeaders(),
          'Content-Type': cached.contentType,
          'Cache-Control': 'public, max-age=86400, immutable',
          'Content-Length': cached.buffer.byteLength.toString(),
          'X-TTS-Source': 'masterfx-voice-cache',
          'X-TTS-Voice': voice.id,
          'X-TTS-Lang': 'id',
        },
      });
    }

    let finalBuffer: ArrayBuffer | null = null;
    let finalContentType = voice.format === 'json-wav' ? 'audio/wav' : 'audio/mpeg';

    // Keep chunk size safe for upstream GET length limits
    const maxSingleLen = voice.format === 'json-wav' ? 220 : 165;
    if (normalizedText.length <= maxSingleLen) {
      const res = await fetchAudioChunkForVoice(normalizedText, voice, pitchParam, speedParam);
      if (res) {
        finalBuffer = res.buffer;
        finalContentType = res.contentType;
      }
    } else {
      const textChunks = splitTextIntoSafeChunks(normalizedText, 150, 'id');
      if (textChunks.length === 0) {
        return errorResponse('Teks tidak valid untuk disintesis', 400);
      }

      const audioBuffers: ArrayBuffer[] = [];
      for (const chunk of textChunks) {
        const res = await fetchAudioChunkForVoice(chunk, voice, pitchParam, speedParam);
        if (res) {
          audioBuffers.push(res.buffer);
          finalContentType = res.contentType;
        }
        // For WAV buffers we avoid raw binary concatenation since headers collide
        if (voice.format === 'json-wav' && audioBuffers.length === 1) {
          break;
        }
      }

      if (audioBuffers.length > 0) {
        finalBuffer =
          voice.format === 'json-wav' ? audioBuffers[0] : concatenateMpegBuffers(audioBuffers);
      }
    }

    if (!finalBuffer || finalBuffer.byteLength < 400) {
      return errorResponse(`Gagal menghasilkan audio untuk suara ${voice.name}`, 502);
    }

    if (audioCache.size >= MAX_CACHE_ITEMS) {
      const oldestKey = audioCache.keys().next().value;
      if (oldestKey) audioCache.delete(oldestKey);
    }
    audioCache.set(cacheKey, {
      buffer: finalBuffer,
      contentType: finalContentType,
      timestamp: Date.now(),
    });

    return new Response(finalBuffer, {
      status: 200,
      headers: {
        ...corsHeaders(),
        'Content-Type': finalContentType,
        'Cache-Control': 'public, max-age=86400, immutable',
        'Content-Length': finalBuffer.byteLength.toString(),
        'X-TTS-Source': 'masterfx-voice',
        'X-TTS-Voice': voice.id,
        'X-TTS-Lang': 'id',
      },
    });
  } catch (error: any) {
    return errorResponse(`Layanan suara error: ${error?.message || 'Gagal'}`, 500);
  }
}


