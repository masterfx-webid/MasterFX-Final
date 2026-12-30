import { jsonResponse, errorResponse, corsHeadersForRequest } from '../utils';
import { Env } from '../types';
import {
  fetchMasterfxPrexzyCatalog,
  extractPrexzyResponseText,
  isDegenerateAiResponse,
  MASTERFX_DEFAULT_MODEL,
  MasterfxEndpointMeta,
  normalizeMasterfxModelId,
  recordMasterfxEndpointSuccess,
  recordMasterfxEndpointFailure,
  isMasterfxEndpointCoolingDown,
  getMasterfxEndpointLatency,
} from './aiConfig';
import { generateWithDeatcode } from './deatcode';
import { generateWithXemarux } from './xemarux';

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

  // Strip leaked reasoning/thinking blocks before parsing or cleaning
  text = text.replace(/<(?:think|thinking|reasoning)>[\s\S]*?<\/(?:think|thinking|reasoning)>/gi, '');

  // Strip leaked chain-of-thought prefix separated by --- if present
  if (/^(?:The user is requesting|We need to|Let's analyze|Thinking:)/i.test(text.trim()) && text.includes('\n---\n')) {
    text = text.split('\n---\n').slice(1).join('\n').trim();
  }

  // Temporarily preserve hidden chart-draw / mfx-draw / XML / JSON drawing command blocks verbatim
  // so the frontend extracts & renders both native drawing tools and ai_sandbox diagrams cleanly
  const preservedDrawBlocks: string[] = [];
  const stashDrawBlock = (inner: string) => {
    const idx = preservedDrawBlocks.length;
    preservedDrawBlocks.push(`\`\`\`chart-draw\n${String(inner || '').trim()}\n\`\`\``);
    return `\n__MFX_CHART_DRAW_BLOCK_${idx}__\n`;
  };

  text = text.replace(
    /```(?:chart[-_ ]?draw|mfx[-_ ]?draw)\s*([\s\S]*?)```/gi,
    (_full, inner: string) => stashDrawBlock(inner)
  );
  text = text.replace(
    /<(?:chart[-_ ]?draw|mfx[-_ ]?draw)\b[^>]*>([\s\S]*?)<\/(?:chart[-_ ]?draw|mfx[-_ ]?draw)>/gi,
    (_full, inner: string) => stashDrawBlock(inner)
  );
  text = text.replace(/```(?:json)?\s*([\s\S]*?)```/gi, (full, inner: string) => {
    const candidate = String(inner || '').trim();
    if (!candidate || (candidate[0] !== '[' && candidate[0] !== '{')) return full;
    if (!/"(?:tool|toolId|action|shapes|drawings|commands)"\s*:/.test(candidate)) return full;
    try {
      const parsed = JSON.parse(candidate);
      const isValidDrawPayload =
        Array.isArray(parsed) ||
        (parsed &&
          typeof parsed === 'object' &&
          (Array.isArray(parsed.drawings) ||
            Array.isArray(parsed.commands) ||
            parsed.tool ||
            parsed.toolId ||
            parsed.action ||
            Array.isArray(parsed.shapes)));
      if (isValidDrawPayload) {
        return stashDrawBlock(candidate);
      }
    } catch {
      // Leave invalid JSON to normal cleaning
    }
    return full;
  });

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

  // Restore preserved chart-draw blocks verbatim AFTER punctuation/whitespace cleanup
  if (preservedDrawBlocks.length > 0) {
    text = text.replace(/__MFX_CHART_DRAW_BLOCK_(\d+)__/g, (_m, iStr: string) => {
      const idx = Number(iStr);
      return preservedDrawBlocks[idx] || '';
    });
  }

  return text.trim();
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

  const baselineFastOrder = ['chatpro', 'ark', 'powerbrain', 'ai-seek', 'openindex', 'gemini', 'aiw3', 'concise'];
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
        recordMasterfxEndpointFailure(ep.id, 60 * 1000);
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
          if (res && !isDegenerateAiResponse(res.text)) {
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
    let requestedAiProviderParam = '';
    let requestedDeatcodeModelParam = '';
    let requestedXemaruxModelParam = '';

    if (req.method === 'POST') {
      try {
        const body = await req.json();
        prompt = body.prompt || '';
        symbol = body.symbol || '';
        analysisType = body.analysisType || '';
        userMessage = (body.userMessage || body.message || body.query || '').trim();
        requestedMasterfxModelParam =
          typeof body.masterfxModel === 'string' ? body.masterfxModel.trim() : '';
        requestedAiProviderParam =
          typeof body.aiProvider === 'string' ? body.aiProvider.trim().toLowerCase() : '';
        requestedDeatcodeModelParam =
          typeof body.deatcodeModel === 'string' ? body.deatcodeModel.trim() : '';
        requestedXemaruxModelParam =
          typeof body.xemaruxModel === 'string' ? body.xemaruxModel.trim() : '';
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

    const activeProvider = (
      requestedAiProviderParam ||
      req.headers.get('x-masterfx-ai-provider') ||
      'masterfx'
    )
      .trim()
      .toLowerCase();

    if (activeProvider === 'deatcode') {
      const dcModel =
        requestedDeatcodeModelParam || (req.headers.get('x-deatcode-model') || '').trim();
      const dcRes = await generateWithDeatcode(req, prompt.trim(), dcModel, { env });
      if (!dcRes.ok) {
        const fail = dcRes as { ok: false; status: number; error: string; setCookieHeader?: string };
        const errHeaders: Record<string, string> = fail.setCookieHeader
          ? { 'Set-Cookie': fail.setCookieHeader }
          : {};
        return new Response(
          JSON.stringify({ status: 'error', message: fail.error }),
          {
            status: fail.status,
            headers: {
              ...corsHeadersForRequest(req, 'application/json; charset=utf-8', errHeaders),
              'Cache-Control': 'no-cache, no-store, must-revalidate',
            },
          }
        );
      }
      const cleanedDc = cleanAiResponseText(dcRes.text) || dcRes.text.trim();
      if (isDegenerateAiResponse(cleanedDc)) {
        return errorResponse('Respons Deatcode AI terlalu singkat. Silakan coba lagi.', 502);
      }
      const okHeaders: Record<string, string> = dcRes.setCookieHeader
        ? { 'Set-Cookie': dcRes.setCookieHeader }
        : {};
      return new Response(
        JSON.stringify({
          status: true,
          engine: 'deatcode',
          provider: 'deatcode',
          service: `Mentor Trading MasterFX (${dcRes.modelName})`,
          model: dcRes.model,
          modelName: dcRes.modelName,
          ...(dcRes.fallbackFrom ? { fallbackFrom: dcRes.fallbackFrom } : {}),
          latencyMs: dcRes.elapsedMs,
          response: cleanedDc,
          deatcodeBalance: dcRes.balance,
          ...(dcRes.sessionToken ? { deatcodeSessionToken: dcRes.sessionToken } : {}),
          usage: {
            promptTokens: dcRes.promptTokens,
            completionTokens: dcRes.completionTokens,
          },
          symbol,
          analysisType,
          timestamp: new Date().toISOString(),
        }),
        {
          status: 200,
          headers: {
            ...corsHeadersForRequest(req, 'application/json; charset=utf-8', okHeaders),
            'Cache-Control': 'no-cache, no-store, must-revalidate',
          },
        }
      );
    }

    if (activeProvider === 'xemarux') {
      const xrxModel =
        requestedXemaruxModelParam || (req.headers.get('x-xemarux-model') || '').trim();
      const xrxRes = await generateWithXemarux(req, prompt.trim(), xrxModel, { env });
      if (!xrxRes.ok) {
        const fail = xrxRes as { ok: false; status: number; error: string; setCookieHeader?: string };
        const errHeaders: Record<string, string> = fail.setCookieHeader
          ? { 'Set-Cookie': fail.setCookieHeader }
          : {};
        return new Response(
          JSON.stringify({ status: 'error', message: fail.error }),
          {
            status: fail.status,
            headers: {
              ...corsHeadersForRequest(req, 'application/json; charset=utf-8', errHeaders),
              'Cache-Control': 'no-cache, no-store, must-revalidate',
            },
          }
        );
      }
      const cleanedXrx = cleanAiResponseText(xrxRes.text) || xrxRes.text.trim();
      if (isDegenerateAiResponse(cleanedXrx)) {
        return errorResponse('Respons XemaruX AI terlalu singkat. Silakan coba lagi.', 502);
      }
      const okHeaders: Record<string, string> = xrxRes.setCookieHeader
        ? { 'Set-Cookie': xrxRes.setCookieHeader }
        : {};
      return new Response(
        JSON.stringify({
          status: true,
          engine: 'xemarux',
          provider: 'xemarux',
          service: `Mentor Trading MasterFX (${xrxRes.modelName})`,
          model: xrxRes.model,
          modelName: xrxRes.modelName,
          ...(xrxRes.fallbackFrom ? { fallbackFrom: xrxRes.fallbackFrom } : {}),
          latencyMs: xrxRes.elapsedMs,
          response: cleanedXrx,
          xemaruxAccount: xrxRes.account,
          ...(xrxRes.sessionToken ? { xemaruxSessionToken: xrxRes.sessionToken } : {}),
          usage: {
            promptTokens: xrxRes.promptTokens,
            completionTokens: xrxRes.completionTokens,
          },
          symbol,
          analysisType,
          timestamp: new Date().toISOString(),
        }),
        {
          status: 200,
          headers: {
            ...corsHeadersForRequest(req, 'application/json; charset=utf-8', okHeaders),
            'Cache-Control': 'no-cache, no-store, must-revalidate',
          },
        }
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
    const cacheKey = `masterfx:${selectedMasterfxModel}:${symbol || 'GLOBAL'}:${queryKey}:${hashString(trimmedPrompt)}`;

    // Check cache
    const cached = aiResponseCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      const cleanedCached = cleanAiResponseText(cached.response);
      if (!isDegenerateAiResponse(cleanedCached)) {
        return jsonResponse(
          {
            status: true,
            engine: 'masterfx',
            provider: 'masterfx',
            service: `Mentor Trading MasterFX (${cached.modelName})`,
            model: cached.model,
            modelName: cached.modelName,
            response: cleanedCached,
            symbol,
            analysisType,
            cached: true,
            timestamp: new Date(cached.timestamp).toISOString(),
          },
          200,
          'no-cache, no-store, must-revalidate'
        );
      }
      aiResponseCache.delete(cacheKey);
    }

    // Check if client already aborted
    if (req.signal?.aborted) {
      return errorResponse('Permintaan dibatalkan oleh klien', 499);
    }

    const winner = await generateWithPrexzyOnline(trimmedPrompt, {
      preferredModel: selectedMasterfxModel,
      signal: req.signal,
      maxTotalMs: 11500,
      waveTimeoutMs: 8000,
    });

    if (req.signal?.aborted) {
      return errorResponse('Permintaan dibatalkan oleh klien', 499);
    }

    const cleanedWinner = winner ? cleanAiResponseText(winner.text) : '';
    if (winner && !isDegenerateAiResponse(cleanedWinner)) {
      aiResponseCache.set(cacheKey, {
        response: cleanedWinner,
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
          latencyMs: winner.elapsedMs,
          response: cleanedWinner,
          symbol,
          analysisType,
          timestamp: new Date().toISOString(),
        },
        200,
        'no-cache, no-store, must-revalidate'
      );
    }

    if (winner) {
      recordMasterfxEndpointFailure(winner.model, 60 * 1000);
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
