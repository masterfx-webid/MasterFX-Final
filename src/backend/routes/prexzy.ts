import { jsonResponse, errorResponse } from '../utils';
import { Env } from '../types';
import {
  fetchMasterfxPrexzyCatalog,
  extractPrexzyResponseText,
  MASTERFX_DEFAULT_MODEL,
  MasterfxEndpointMeta,
  normalizeMasterfxModelId,
  recordMasterfxEndpointSuccess,
  recordMasterfxEndpointFailure,
  isMasterfxEndpointCoolingDown,
  getMasterfxEndpointLatency,
} from './aiConfig';

const PREXZY_HEALTH_API_URL = 'https://health.prexzyapis.com/api/health';
const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);
const MAX_IMAGE_BYTES = 4.5 * 1024 * 1024;
const PREXZY_EOL_VISION_IDS = new Set(['mistral-large-4-1t-a52b']);
const PREXZY_VISION_PREFERRED_ORDER = [
  'askgpt5',
  'nemotron-3-nano-omni-30b-a3b-reasoning',
  'nemotron-3-5-super-vl-120b-a12b',
  'deepseek-v4-1-flash',
  'gemma-4-31b',
  'qwen3-8-27b',
  'minicpm-v-4-7-1b',
  'mimo-v2-6-flash',
  'minicpm-v-4-7-35b-a3b',
  'minimax-m3-1-flash',
  'nemotron-3-5-bolt-e4b',
  'step-5-preview',
];

interface PrexzyLiveHealthEntry {
  state: 'up' | 'down' | 'busy' | string;
  uptime24h: number;
  avgMs: number;
}

let cachedPrexzyHealth: { fetchedAt: number; byPath: Map<string, PrexzyLiveHealthEntry> } | null = null;
const PREXZY_HEALTH_TTL_MS = 2 * 60 * 1000;

async function getPrexzyLiveHealthMap(): Promise<Map<string, PrexzyLiveHealthEntry>> {
  if (cachedPrexzyHealth && Date.now() - cachedPrexzyHealth.fetchedAt < PREXZY_HEALTH_TTL_MS) {
    return cachedPrexzyHealth.byPath;
  }
  const byPath = new Map<string, PrexzyLiveHealthEntry>();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const res = await fetch(PREXZY_HEALTH_API_URL, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const json: any = await res.json();
      const categories = Array.isArray(json?.categories) ? json.categories : [];
      const aiCat = categories.find((c: any) => /artificial intelligence|^ai$/i.test(c?.name || c?.category || ''));
      const endpoints = Array.isArray(aiCat?.endpoints)
        ? aiCat.endpoints
        : Array.isArray(aiCat?.items)
          ? aiCat.items
          : [];
      for (const ep of endpoints) {
        if (!ep?.path) continue;
        byPath.set(String(ep.path).toLowerCase(), {
          state: String(ep.state || 'unknown').toLowerCase(),
          uptime24h: typeof ep.uptime24h === 'number' ? ep.uptime24h : 0,
          avgMs: typeof ep.avgMs === 'number' && ep.avgMs > 0 ? ep.avgMs : 60000,
        });
      }
      cachedPrexzyHealth = { fetchedAt: Date.now(), byPath };
    }
  } catch {
    // Keep previous snapshot or empty map if health API is temporarily unreachable
    if (cachedPrexzyHealth) return cachedPrexzyHealth.byPath;
  }
  return byPath;
}

interface ParsedImageAttachment {
  mimeType: string;
  base64Data: string;
  dataUrl: string;
  name: string;
}

function parseImageDataUrl(rawUrl: unknown, rawName?: unknown): ParsedImageAttachment | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  const match = trimmed.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) return null;

  let mimeType = match[1].toLowerCase();
  if (mimeType === 'image/jpg') mimeType = 'image/jpeg';
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) return null;

  const base64Data = match[2].replace(/\s+/g, '');
  if (!base64Data) return null;

  const approxBytes = Math.floor((base64Data.length * 3) / 4);
  if (approxBytes <= 0 || approxBytes > MAX_IMAGE_BYTES) return null;

  const name =
    typeof rawName === 'string' && rawName.trim()
      ? rawName.trim().slice(0, 120)
      : 'gambar-lampiran.jpg';

  return {
    mimeType,
    base64Data,
    dataUrl: `data:${mimeType};base64,${base64Data}`,
    name,
  };
}

async function generateWithPrexzyVision(
  rawPrompt: string,
  image: ParsedImageAttachment,
  options: {
    preferredModel?: string;
    signal?: AbortSignal;
    maxTotalMs?: number;
    waveTimeoutMs?: number;
  } = {}
): Promise<PrexzyOnlineResult | null> {
  if (options.signal?.aborted) return null;

  const [catalogSnapshot, liveHealthMap] = await Promise.all([
    fetchMasterfxPrexzyCatalog(false),
    getPrexzyLiveHealthMap(),
  ]);
  const visionCatalog = catalogSnapshot.models.filter(
    (m) => m.supportsVision && m.imageParamName && !PREXZY_EOL_VISION_IDS.has(m.id)
  );
  if (visionCatalog.length === 0) return null;

  const preferredId = normalizeMasterfxModelId(options.preferredModel || '');
  const staticRank = (id: string) => {
    const idx = PREXZY_VISION_PREFERRED_ORDER.indexOf(id);
    return idx === -1 ? 99 : idx;
  };
  const compareVisionCandidates = (a: MasterfxEndpointMeta, b: MasterfxEndpointMeta) => {
    const hA = liveHealthMap.get(a.endpoint.toLowerCase());
    const hB = liveHealthMap.get(b.endpoint.toLowerCase());
    const upA = hA?.state === 'up' ? 1 : 0;
    const upB = hB?.state === 'up' ? 1 : 0;
    if (upA !== upB) return upB - upA;
    // Prefer user's selected vision model if both share the same live health state
    if (a.id === preferredId && b.id !== preferredId) return -1;
    if (b.id === preferredId && a.id !== preferredId) return 1;
    // Prefer askgpt5 among UP models (reliable image + media data URL handling)
    if (upA === 1 && upB === 1) {
      if (a.id === 'askgpt5' && b.id !== 'askgpt5') return -1;
      if (b.id === 'askgpt5' && a.id !== 'askgpt5') return 1;
    }
    const uA = hA?.uptime24h ?? 0;
    const uB = hB?.uptime24h ?? 0;
    if (Math.abs(uA - uB) > 5) return uB - uA;
    return staticRank(a.id) - staticRank(b.id);
  };

  const nowMs = Date.now();
  const sortedAll = [...visionCatalog].sort(compareVisionCandidates);
  const notCooling = sortedAll.filter((m) => !isMasterfxEndpointCoolingDown(m.id, nowMs));
  const candidates = notCooling.length > 0 ? notCooling : sortedAll;

  const callVisionEndpoint = async (
    ep: MasterfxEndpointMeta,
    timeoutMs: number,
    raceSignal: AbortSignal
  ): Promise<{ ep: MasterfxEndpointMeta; text: string; elapsedMs: number } | null> => {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const onRaceAbort = () => controller.abort();
    raceSignal.addEventListener('abort', onRaceAbort, { once: true });

    const textParam = ep.paramName || 'text';
    const imageParam = ep.imageParamName || 'image';

    try {
      const fittedPrompt = fitPromptForEndpoint(rawPrompt, ep.id, 'POST');
      const resp = await fetch(ep.baseUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          [textParam]: fittedPrompt,
          [imageParam]: image.dataUrl,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      raceSignal.removeEventListener('abort', onRaceAbort);

      if (!resp.ok) {
        if (resp.status >= 500 || resp.status === 429) {
          recordMasterfxEndpointFailure(ep.id, 45 * 1000);
        }
        return null;
      }

      const rawBody = await resp.text();
      const text = extractPrexzyResponseText(rawBody, ep.id);
      if (!text) {
        if (/"status"\s*:\s*false/.test(rawBody)) {
          recordMasterfxEndpointFailure(ep.id, 30 * 1000);
        }
        return null;
      }

      const elapsedMs = Math.max(1, Date.now() - startedAt);
      recordMasterfxEndpointSuccess(ep.id, elapsedMs);
      return { ep, text, elapsedMs };
    } catch {
      clearTimeout(timeoutId);
      raceSignal.removeEventListener('abort', onRaceAbort);
      if (!raceSignal.aborted) {
        recordMasterfxEndpointFailure(ep.id, 30 * 1000);
      }
      return null;
    }
  };

  const waveTimeoutMs = options.waveTimeoutMs ?? 50000;
  const maxTotalMs = options.maxTotalMs ?? 60000;

  const winner = await new Promise<{ ep: MasterfxEndpointMeta; text: string; elapsedMs: number } | null>((resolve) => {
    const raceController = new AbortController();
    let settled = false;
    let startedCount = 0;
    let completedCount = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];

    const cleanup = () => {
      for (const t of timers) clearTimeout(t);
      timers.length = 0;
      options.signal?.removeEventListener('abort', onClientAbort);
    };

    const finish = (result: { ep: MasterfxEndpointMeta; text: string; elapsedMs: number } | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      raceController.abort();
      resolve(result);
    };

    const onClientAbort = () => finish(null);
    options.signal?.addEventListener('abort', onClientAbort, { once: true });

    const launchBatch = (entries: MasterfxEndpointMeta[]) => {
      if (settled || entries.length === 0) return;
      for (const ep of entries) {
        startedCount += 1;
        void callVisionEndpoint(ep, waveTimeoutMs, raceController.signal).then((res) => {
          completedCount += 1;
          if (settled) return;
          if (res && res.text.trim().length > 0) {
            finish(res);
            return;
          }
          if (completedCount === startedCount) {
            if (startedCount < candidates.length) {
              launchBatch(candidates.slice(startedCount, startedCount + 2));
            } else {
              finish(null);
            }
          }
        });
      }
    };

    // Start the top 2 healthiest vision models (e.g., askgpt5 + nemotron-3-nano-omni) right away
    launchBatch(candidates.slice(0, Math.min(2, candidates.length)));
    if (candidates.length > 2) {
      timers.push(
        setTimeout(() => {
          if (!settled && startedCount < candidates.length) {
            launchBatch(candidates.slice(startedCount, startedCount + 2));
          }
        }, 12000)
      );
    }
    timers.push(
      setTimeout(() => {
        finish(null);
      }, maxTotalMs)
    );
  });

  if (!winner || !winner.text.trim()) return null;
  return {
    text: winner.text,
    model: winner.ep.id,
    modelName: winner.ep.name,
    elapsedMs: winner.elapsedMs,
  };
}

/**
 * In-memory cache for recent AI responses to prevent duplicate calls and timeouts
 */
interface AiCacheEntry {
  response: string;
  model: string;
  modelName: string;
  timestamp: number;
}
const aiResponseCache = new Map<string, AiCacheEntry>();
const CACHE_TTL_MS = 20 * 1000; // 20 seconds short debounce

function fitPromptForEndpoint(rawPrompt: string, epId: string, method: 'POST' | 'GET'): string {
  const maxLen =
    method === 'GET'
      ? 1750
      : epId === 'chatpro'
        ? 7600
        : epId === 'gemini'
          ? 24000
          : 11200;
  if (rawPrompt.length <= maxLen) return rawPrompt;
  return `${rawPrompt.slice(0, maxLen - 4).trimEnd()}...`;
}

function hashString(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
}

export function cleanAiResponseText(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw;

  // Strip leaked chain-of-thought prefix separated by --- if present
  if (/^(?:The user is requesting|We need to|Let's analyze|Thinking:)/i.test(text.trim()) && text.includes('\n---\n')) {
    text = text.split('\n---\n').slice(1).join('\n').trim();
  }

  // Decode Unicode escapes like \u003c, \u003e, etc. (with or without multiple backslashes)
  text = text
    .replace(/\\+u003c/gi, '<')
    .replace(/\\+u003e/gi, '>')
    .replace(/\\+u0026/gi, '&')
    .replace(/\\+u0022/gi, '"')
    .replace(/\\+u0027/gi, "'")
    .replace(/\\+u00a0/gi, ' ')
    .replace(/(?:\\)?u003c/gi, '<')
    .replace(/(?:\\)?u003e/gi, '>');

  // Decode HTML entities
  text = text
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');

  // Strip HTML tags like <i>, </i>, <b>, <span>, etc.
  text = text.replace(/<\/?[a-zA-Z0-9]+(?:\s+[^>]*)?>/gi, '');
  text = text.replace(/<[^>]*>/g, '');

  // Remove markdown code fence blocks if any
  text = text.replace(/```[a-zA-Z]*\n?/g, '').replace(/```/g, '');
  // Remove markdown heading hashes (### Title -> Title)
  text = text.replace(/^#{1,6}\s*/gm, '');
  text = text.replace(/(^|\n)#{1,6}\s*/g, '$1');
  text = text.replace(/#{1,6}/g, '');
  // Standardize bullet points
  text = text.replace(/^\s*[\*\-\+]\s+/gm, '• ');
  // Clean excessive asterisks into clean bold
  text = text.replace(/\*{3,}([^*]+?)\*{3,}/g, '**$1**');
  // Strip horizontal divider lines
  text = text.replace(/^[-=_]{3,}\s*$/gm, '');
  // Remove backticks
  text = text.replace(/`([^`]+)`/g, '$1').replace(/`/g, '');
  // Clean AI self-referential terms to enforce Mentor Trading persona
  text = text
    .replace(/\b(?:saya\s+(?:adalah\s+)?(?:sebuah\s+)?(?:model\s+)?(?:AI|kecerdasan buatan|bot|asisten virtual))\b/gi, 'saya adalah Mentor Trading MasterFX')
    .replace(/\b(?:sebagai\s+(?:sebuah\s+)?(?:model\s+)?(?:AI|kecerdasan buatan|bot|asisten virtual))\b/gi, 'sebagai Mentor Trading MasterFX')
    .replace(/\bMasterFX AI\b/gi, 'Mentor Trading MasterFX')
    .replace(/\bAI MasterFX\b/gi, 'Mentor Trading MasterFX');
  // Clean punctuation spacing (e.g. "word , " -> "word, ")
  text = text.replace(/\s+([.,;:!?])/g, '$1');
  text = text
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text;
}

export function cleanPrexzyPlainText(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw;

  if (/^(?:The user is requesting|We need to|Let's analyze|Thinking:)/i.test(text.trim()) && text.includes('\n---\n')) {
    text = text.split('\n---\n').slice(1).join('\n').trim();
  }

  text = text
    .replace(/\\+u003c/gi, '<')
    .replace(/\\+u003e/gi, '>')
    .replace(/\\+u0026/gi, '&')
    .replace(/\\+u0022/gi, '"')
    .replace(/\\+u0027/gi, "'")
    .replace(/\\+u00a0/gi, ' ')
    .replace(/(?:\\)?u003c/gi, '<')
    .replace(/(?:\\)?u003e/gi, '>')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');

  return text.trim();
}

export interface PrexzyOnlineResult {
  text: string;
  model: string;
  modelName: string;
  elapsedMs: number;
}

export async function generateWithPrexzyOnline(
  rawPrompt: string,
  options: {
    preferredModel?: string;
    signal?: AbortSignal;
    maxTotalMs?: number;
    waveTimeoutMs?: number;
    preferFastBatch?: boolean;
  } = {}
): Promise<PrexzyOnlineResult | null> {
  const trimmedPrompt = (rawPrompt || '').trim();
  if (!trimmedPrompt) return null;
  if (options.signal?.aborted) return null;

  const selectedMasterfxModel = normalizeMasterfxModelId(
    options.preferredModel || MASTERFX_DEFAULT_MODEL
  );

  const masterfxSnapshot = await fetchMasterfxPrexzyCatalog(false);
  const masterfxCatalog = masterfxSnapshot.models;
  if (!masterfxCatalog || masterfxCatalog.length === 0) return null;

  const preferredEp =
    masterfxCatalog.find((c) => c.id === selectedMasterfxModel) ||
    masterfxCatalog.find((c) => c.id === MASTERFX_DEFAULT_MODEL) ||
    masterfxCatalog[0];

  const baselineFastOrder = ['chatpro', 'ark', 'concise', 'powerbrain', 'gemini', 'openindex', 'ai-seek', 'aiw3'];
  const baselineRank = (id: string) => {
    const idx = baselineFastOrder.indexOf(id);
    return idx === -1 ? 99 : idx;
  };

  const nowMs = Date.now();
  const isPreferredCoolingDown = isMasterfxEndpointCoolingDown(preferredEp.id, nowMs);

  const sortByHealthAndLatency = (a: MasterfxEndpointMeta, b: MasterfxEndpointMeta) => {
    const latA = getMasterfxEndpointLatency(a.id);
    const latB = getMasterfxEndpointLatency(b.id);
    const finiteA = Number.isFinite(latA);
    const finiteB = Number.isFinite(latB);
    if (finiteA && finiteB && Math.abs(latA - latB) > 250) {
      return latA - latB;
    }
    if (finiteA !== finiteB) {
      return finiteA ? -1 : 1;
    }
    const rankDiff = baselineRank(a.id) - baselineRank(b.id);
    if (rankDiff !== 0) return rankDiff;
    if (a.category !== b.category) {
      return a.category === 'llm' ? -1 : 1;
    }
    return a.name.localeCompare(b.name);
  };

  // Primary backup pool: featured/fast models not currently cooling down
  const featuredBackups = masterfxCatalog
    .filter(
      (c) =>
        c.id !== preferredEp.id &&
        (c.featured || baselineFastOrder.includes(c.id)) &&
        !isMasterfxEndpointCoolingDown(c.id, nowMs)
    )
    .sort(sortByHealthAndLatency);

  // Extended backup pool: any other healthy/online catalog model if featured models are offline
  const featuredBackupIds = new Set(featuredBackups.map((c) => c.id));
  const extendedBackups = masterfxCatalog
    .filter(
      (c) =>
        c.id !== preferredEp.id &&
        !featuredBackupIds.has(c.id) &&
        !isMasterfxEndpointCoolingDown(c.id, nowMs)
    )
    .sort(sortByHealthAndLatency)
    .slice(0, 14);

  const healthyBackups = [...featuredBackups, ...extendedBackups];

  const callSingleEndpoint = async (
    ep: MasterfxEndpointMeta,
    method: 'POST' | 'GET',
    timeoutMs: number,
    raceSignal: AbortSignal
  ): Promise<{ ep: MasterfxEndpointMeta; text: string; elapsedMs: number } | null> => {
    const startedAt = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    const onRaceAbort = () => controller.abort();
    raceSignal.addEventListener('abort', onRaceAbort, { once: true });

    const paramName = ep.paramName || 'prompt';

    try {
      const fittedPrompt = fitPromptForEndpoint(trimmedPrompt, ep.id, method);
      const targetUrl =
        method === 'GET'
          ? `${ep.baseUrl}?${encodeURIComponent(paramName)}=${encodeURIComponent(fittedPrompt)}`
          : ep.baseUrl;

      const resp = await fetch(targetUrl, {
        method,
        headers:
          method === 'POST'
            ? { 'Content-Type': 'application/json', Accept: 'application/json' }
            : { Accept: 'application/json' },
        body: method === 'POST' ? JSON.stringify({ [paramName]: fittedPrompt }) : undefined,
        signal: controller.signal,
      });

      clearTimeout(timeoutId);
      raceSignal.removeEventListener('abort', onRaceAbort);

      if (!resp.ok && ep.supportsGet && (resp.status === 400 || resp.status === 404 || resp.status === 405)) {
        if (method === 'POST') {
          return callSingleEndpoint(ep, 'GET', Math.max(2500, timeoutMs - (Date.now() - startedAt)), raceSignal);
        }
      }

      if (!resp.ok) {
        if (resp.status >= 500) {
          recordMasterfxEndpointFailure(ep.id);
        }
        return null;
      }

      const rawBody = await resp.text();
      const text = extractPrexzyResponseText(rawBody, ep.id);
      if (!text) {
        if (/"status"\s*:\s*false/.test(rawBody)) {
          recordMasterfxEndpointFailure(ep.id);
        }
        return null;
      }

      const elapsedMs = Math.max(1, Date.now() - startedAt);
      recordMasterfxEndpointSuccess(ep.id, elapsedMs);
      return { ep, text, elapsedMs };
    } catch {
      clearTimeout(timeoutId);
      raceSignal.removeEventListener('abort', onRaceAbort);
      if (!raceSignal.aborted) {
        recordMasterfxEndpointFailure(ep.id, 30 * 1000);
      }
      return null;
    }
  };

  // For batch translation, skip GET-only endpoints if prompt is long so JSON never truncates
  const rawOrder: MasterfxEndpointMeta[] = isPreferredCoolingDown
    ? [...healthyBackups, preferredEp]
    : [preferredEp, ...healthyBackups];
  const raceOrder = options.preferFastBatch && trimmedPrompt.length > 1200
    ? [
        ...rawOrder.filter((ep) => (ep.paramName || 'prompt') === 'prompt'),
        ...rawOrder.filter((ep) => (ep.paramName || 'prompt') !== 'prompt'),
      ]
    : rawOrder;

  const waveTimeoutMs = options.waveTimeoutMs ?? 8000;
  const maxTotalMs = options.maxTotalMs ?? 11500;

  const winner = await new Promise<{ ep: MasterfxEndpointMeta; text: string; elapsedMs: number } | null>((resolve) => {
    const raceController = new AbortController();
    let settled = false;
    let startedCount = 0;
    let completedCount = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];

    const cleanup = () => {
      for (const t of timers) clearTimeout(t);
      timers.length = 0;
      options.signal?.removeEventListener('abort', onClientAbort);
    };

    const finish = (result: { ep: MasterfxEndpointMeta; text: string; elapsedMs: number } | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      raceController.abort();
      resolve(result);
    };

    const onClientAbort = () => finish(null);
    options.signal?.addEventListener('abort', onClientAbort, { once: true });

    const launchBatch = (entries: MasterfxEndpointMeta[], timeoutMs: number) => {
      if (settled || entries.length === 0) return;
      for (const ep of entries) {
        startedCount += 1;
        const preferredMethod: 'POST' | 'GET' = (ep.paramName || 'prompt') === 'prompt' ? 'POST' : 'GET';
        void callSingleEndpoint(ep, preferredMethod, timeoutMs, raceController.signal).then((res) => {
          completedCount += 1;
          if (settled) return;
          if (res && res.text.trim().length > 0) {
            finish(res);
            return;
          }
          if (completedCount === startedCount) {
            if (startedCount < raceOrder.length) {
              launchBatch(raceOrder.slice(startedCount, startedCount + 3), Math.min(waveTimeoutMs, 6500));
            } else {
              finish(null);
            }
          }
        });
      }
    };

    const firstWaveCount = isPreferredCoolingDown || options.preferFastBatch
      ? Math.min(3, raceOrder.length)
      : 1;
    launchBatch(raceOrder.slice(0, firstWaveCount), waveTimeoutMs);

    if (!isPreferredCoolingDown && !options.preferFastBatch && raceOrder.length > 1) {
      timers.push(
        setTimeout(() => {
          if (!settled && startedCount < Math.min(4, raceOrder.length)) {
            launchBatch(raceOrder.slice(startedCount, Math.min(4, raceOrder.length)), Math.min(waveTimeoutMs, 7500));
          }
        }, 750)
      );
    }

    if (raceOrder.length > 4) {
      timers.push(
        setTimeout(() => {
          if (!settled && startedCount < raceOrder.length) {
            launchBatch(raceOrder.slice(startedCount, startedCount + 6), Math.min(waveTimeoutMs, 6500));
          }
        }, options.preferFastBatch ? 2200 : 2800)
      );
    }

    timers.push(
      setTimeout(() => {
        finish(null);
      }, maxTotalMs)
    );
  });

  if (!winner || !winner.text.trim()) return null;
  return {
    text: winner.text,
    model: winner.ep.id,
    modelName: winner.ep.name,
    elapsedMs: winner.elapsedMs,
  };
}

export async function handlePrexzyAi(req: Request, url: URL, env?: Env): Promise<Response> {
  try {
    let prompt = '';
    let symbol = '';
    let analysisType = '';
    let userMessage = '';
    let requestedMasterfxModelParam = '';
    let rawImageDataUrl: unknown = undefined;
    let rawImageName: unknown = undefined;

    if (req.method === 'POST') {
      try {
        const body = await req.json();
        prompt = body.prompt || '';
        symbol = body.symbol || '';
        analysisType = body.analysisType || '';
        userMessage = (body.userMessage || body.message || body.query || '').trim();
        requestedMasterfxModelParam =
          typeof body.masterfxModel === 'string' ? body.masterfxModel.trim() : '';
        rawImageDataUrl = body.imageDataUrl ?? body.image;
        rawImageName = body.imageName;
      } catch {
        // Fallback to query params
      }
    }

    if (!prompt) {
      prompt = url.searchParams.get('prompt') || '';
      symbol = url.searchParams.get('symbol') || symbol;
      analysisType = url.searchParams.get('analysisType') || analysisType;
      userMessage = (url.searchParams.get('userMessage') || userMessage).trim();
    }

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
      return errorResponse('Parameter prompt diperlukan', 400);
    }

    const hasRawImage = typeof rawImageDataUrl === 'string' && rawImageDataUrl.trim().length > 0;
    const parsedImage = hasRawImage ? parseImageDataUrl(rawImageDataUrl, rawImageName) : null;
    if (hasRawImage && !parsedImage) {
      return errorResponse(
        'Format gambar tidak valid atau melebihi batas ukuran (maks. 4.5 MB; gunakan JPG, PNG, WebP, atau GIF).',
        400
      );
    }

    const selectedMasterfxModel = normalizeMasterfxModelId(
      requestedMasterfxModelParam ||
        req.headers.get('x-masterfx-model') ||
        MASTERFX_DEFAULT_MODEL
    );

    const trimmedPrompt = prompt.trim();
    const queryKey = userMessage
      ? `msg_${userMessage.toLowerCase().replace(/\s+/g, '_').slice(0, 60)}`
      : 'prompt';
    const imageHashPart = parsedImage
      ? `:img_${hashString(parsedImage.base64Data.slice(0, 2000) + parsedImage.base64Data.length + parsedImage.base64Data.slice(-2000))}`
      : '';
    const cacheKey = `masterfx:${selectedMasterfxModel}:${symbol || 'GLOBAL'}:${queryKey}:${hashString(trimmedPrompt)}${imageHashPart}`;

    // Check cache
    const cached = aiResponseCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return jsonResponse(
        {
          status: true,
          engine: 'masterfx',
          provider: 'masterfx',
          service: `Mentor Trading MasterFX (${cached.modelName})`,
          model: cached.model,
          modelName: cached.modelName,
          vision: Boolean(parsedImage),
          response: cleanAiResponseText(cached.response),
          symbol,
          analysisType,
          cached: true,
          timestamp: new Date(cached.timestamp).toISOString(),
        },
        200,
        'no-cache, no-store, must-revalidate'
      );
    }

    // Check if client already aborted
    if (req.signal?.aborted) {
      return errorResponse('Permintaan dibatalkan oleh klien', 499);
    }

    let winner: PrexzyOnlineResult | null = null;

    if (parsedImage) {
      winner = await generateWithPrexzyVision(trimmedPrompt, parsedImage, {
        preferredModel: selectedMasterfxModel,
        signal: req.signal,
        maxTotalMs: 60000,
        waveTimeoutMs: 50000,
      });

      if (req.signal?.aborted) {
        return errorResponse('Permintaan dibatalkan oleh klien', 499);
      }

      if (!winner || !winner.text.trim()) {
        return errorResponse(
          'Model pembacaan gambar Prexzy sedang sibuk atau belum dapat memproses foto ini saat ini. Silakan coba kirim ulang beberapa saat lagi.',
          503
        );
      }
    } else {
      winner = await generateWithPrexzyOnline(trimmedPrompt, {
        preferredModel: selectedMasterfxModel,
        signal: req.signal,
        maxTotalMs: 11500,
        waveTimeoutMs: 8000,
      });
    }

    if (req.signal?.aborted) {
      return errorResponse('Permintaan dibatalkan oleh klien', 499);
    }

    if (winner && winner.text.trim().length > 0) {
      aiResponseCache.set(cacheKey, {
        response: winner.text,
        model: winner.model,
        modelName: winner.modelName,
        timestamp: Date.now(),
      });

      return jsonResponse(
        {
          status: true,
          engine: 'masterfx',
          provider: 'masterfx',
          service: `Mentor Trading MasterFX (${winner.modelName})`,
          model: winner.model,
          modelName: winner.modelName,
          vision: Boolean(parsedImage),
          latencyMs: winner.elapsedMs,
          response: cleanAiResponseText(winner.text),
          symbol,
          analysisType,
          timestamp: new Date().toISOString(),
        },
        200,
        'no-cache, no-store, must-revalidate'
      );
    }

    // Server response fallback
    return errorResponse(
      'Server MasterFX AI sedang memproses permintaan. Silakan coba beberapa saat lagi.',
      503
    );
  } catch (error: any) {
    return errorResponse(
      `Error komunikasi AI: ${error?.message || 'Koneksi gagal'}`,
      500
    );
  }
}
