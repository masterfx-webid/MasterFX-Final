import { errorResponse, corsHeadersForRequest } from '../utils';
import { Env } from '../types';
import { generateWithXemarux, streamWithXemarux } from './xemarux';

export const AI_MODEL_READY_MESSAGE = 'Online';
export const AI_MODEL_UNREACHABLE_MESSAGE = 'Offline';

export type ActiveAiProvider = 'xemarux';

export function isDegenerateAiResponse(raw: string): boolean {
  const text = (raw || '').trim();
  if (!text) return true;
  if (/^(?:null|undefined|nan|true|false|error|failed|none|n\/a|\[\]|\{\})$/i.test(text)) {
    return true;
  }
  const letters = text.match(/\p{L}/gu) || [];
  if (letters.length === 0) return true;
  if (text.length < 8) return true;
  if (letters.length < 5) return true;
  return false;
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

  // Preserve non-chart-draw code fences (HTML, SVG, JS, Python, Pine, MQL, etc.) verbatim
  const preservedCodeBlocks: string[] = [];
  text = text.replace(/```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g, (full, lang: string, body: string) => {
    const idx = preservedCodeBlocks.length;
    preservedCodeBlocks.push(`\`\`\`${lang || ''}\n${body}\`\`\``);
    return `\n__MFX_CODE_BLOCK_${idx}__\n`;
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

  // Remove stray markdown code fence markers if any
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

  // Restore preserved code blocks verbatim
  if (preservedCodeBlocks.length > 0) {
    text = text.replace(/__MFX_CODE_BLOCK_(\d+)__/g, (_m, iStr: string) => {
      const idx = Number(iStr);
      return preservedCodeBlocks[idx] || '';
    });
  }

  // Restore preserved chart-draw blocks verbatim AFTER punctuation/whitespace cleanup
  if (preservedDrawBlocks.length > 0) {
    text = text.replace(/__MFX_CHART_DRAW_BLOCK_(\d+)__/g, (_m, iStr: string) => {
      const idx = Number(iStr);
      return preservedDrawBlocks[idx] || '';
    });
  }

  return text.trim();
}

export function cleanPlainText(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw.replace(/<(?:think|thinking|reasoning)>[\s\S]*?<\/(?:think|thinking|reasoning)>/gi, '');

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

function hasXemaruxSessionHint(req: Request): boolean {
  const cookie = req.headers.get('cookie') || '';
  const header = (req.headers.get('x-xemarux-session') || '').trim();
  return Boolean(header) || /\bmfx_xrx_session=/.test(cookie);
}

export type ActiveAiSuccess = {
  ok: true;
  provider: ActiveAiProvider;
  text: string;
  model: string;
  modelName: string;
  elapsedMs: number;
  fallbackFrom?: string;
  promptTokens?: number;
  completionTokens?: number;
  sessionToken?: string;
  setCookieHeader?: string;
  xemaruxAccount?: unknown;
};

export type ActiveAiFailure = {
  ok: false;
  provider: ActiveAiProvider;
  status: number;
  error: string;
  setCookieHeader?: string;
};

export type ActiveAiResult = ActiveAiSuccess | ActiveAiFailure;

export async function generateWithActiveAi(
  req: Request,
  prompt: string,
  options: {
    env?: Env;
    preferredProvider?: string;
    xemaruxModel?: string;
    allowProviderFallback?: boolean;
  } = {}
): Promise<ActiveAiResult> {
  const trimmedPrompt = (prompt || '').trim();
  if (!trimmedPrompt) {
    return {
      ok: false,
      provider: 'xemarux',
      status: 400,
      error: 'Parameter prompt diperlukan.',
    };
  }

  if (!hasXemaruxSessionHint(req)) {
    return {
      ok: false,
      provider: 'xemarux',
      status: 401,
      error: 'Belum login XemaruX. Buka Pengaturan AI lalu masukkan API key Anda.',
    };
  }

  const xrxModel =
    (options.xemaruxModel || req.headers.get('x-xemarux-model') || '').trim();
  const xrxRes = await generateWithXemarux(req, trimmedPrompt, xrxModel, { env: options.env });
  if (xrxRes.ok) {
    return {
      ok: true,
      provider: 'xemarux',
      text: xrxRes.text,
      model: xrxRes.model,
      modelName: xrxRes.modelName,
      elapsedMs: xrxRes.elapsedMs,
      fallbackFrom: xrxRes.fallbackFrom,
      promptTokens: xrxRes.promptTokens,
      completionTokens: xrxRes.completionTokens,
      sessionToken: xrxRes.sessionToken,
      setCookieHeader: xrxRes.setCookieHeader,
      xemaruxAccount: xrxRes.account,
    };
  }

  const fail = xrxRes as { ok: false; status: number; error: string; setCookieHeader?: string };
  return {
    ok: false,
    provider: 'xemarux',
    status: fail.status,
    error: fail.error,
    setCookieHeader: fail.setCookieHeader,
  };
}

interface AiStreamJobEvent {
  seq: number;
  data: Record<string, unknown>;
}

interface AiStreamJob {
  id: string;
  ownerKey: string;
  events: AiStreamJobEvent[];
  nextSeq: number;
  done: boolean;
  createdAt: number;
  finishedAt?: number;
  abortController: AbortController;
  subscribers: Set<() => void>;
}

const AI_STREAM_JOB_MAX_COUNT = 40;
const AI_STREAM_JOB_TTL_MS = 3 * 60_000;
const AI_STREAM_JOB_MAX_AGE_MS = 10 * 60_000;
const AI_STREAM_JOB_MAX_EVENTS = 8000;
const AI_STREAM_LEG_MS = 22_000;
const AI_STREAM_PING_MS = 4_000;

const aiStreamJobs = new Map<string, AiStreamJob>();

function extractRawSessionHint(req: Request): string {
  const header = (req.headers.get('x-xemarux-session') || '').trim();
  if (header) return `h:${header}`;
  const cookie = req.headers.get('cookie') || '';
  const m = cookie.match(/\bmfx_xrx_session=([^;\s]+)/);
  if (m && m[1]) return `c:${m[1]}`;
  return '';
}

async function computeSessionOwnerKey(req: Request): Promise<string> {
  const raw = extractRawSessionHint(req);
  if (!raw) return '';
  try {
    const data = new TextEncoder().encode(raw);
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    const bytes = new Uint8Array(hashBuf);
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      out += bytes[i].toString(16).padStart(2, '0');
    }
    return out;
  } catch {
    // Fallback deterministic non-crypto hash only if subtle is unavailable
    let h1 = 2166136261;
    let h2 = 2246822507;
    for (let i = 0; i < raw.length; i++) {
      const c = raw.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619);
      h2 = Math.imul(h2 ^ c, 3266489909);
    }
    return `${(h1 >>> 0).toString(16)}${(h2 >>> 0).toString(16)}`;
  }
}

function createJobId(): string {
  try {
    if (typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().replace(/-/g, '');
    }
  } catch {
    // fallback below
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

function pruneAiStreamJobs(): void {
  const now = Date.now();
  for (const [id, job] of aiStreamJobs.entries()) {
    const expiredDone = job.done && job.finishedAt && now - job.finishedAt > AI_STREAM_JOB_TTL_MS;
    const expiredAge = now - job.createdAt > AI_STREAM_JOB_MAX_AGE_MS;
    if (expiredDone || expiredAge) {
      if (!job.done) {
        try {
          job.abortController.abort();
        } catch {}
      }
      aiStreamJobs.delete(id);
    }
  }
  if (aiStreamJobs.size >= AI_STREAM_JOB_MAX_COUNT) {
    const sorted = Array.from(aiStreamJobs.values()).sort((a, b) => a.createdAt - b.createdAt);
    while (aiStreamJobs.size >= AI_STREAM_JOB_MAX_COUNT && sorted.length > 0) {
      const oldest = sorted.shift()!;
      if (!oldest.done) {
        try {
          oldest.abortController.abort();
        } catch {}
      }
      aiStreamJobs.delete(oldest.id);
    }
  }
}

function pushJobEvent(job: AiStreamJob, payload: Record<string, unknown>): void {
  if (job.events.length >= AI_STREAM_JOB_MAX_EVENTS && payload.type !== 'done' && payload.type !== 'error') {
    return;
  }
  const seq = job.nextSeq++;
  job.events.push({ seq, data: { ...payload, seq } });
  for (const notify of Array.from(job.subscribers)) {
    try {
      notify();
    } catch {
      // ignore subscriber error
    }
  }
}

function finalizeJob(job: AiStreamJob): void {
  if (job.done) return;
  job.done = true;
  job.finishedAt = Date.now();
  for (const notify of Array.from(job.subscribers)) {
    try {
      notify();
    } catch {
      // ignore
    }
  }
}

function buildDetachedHeaderRequest(req: Request): Request {
  const headers = new Headers();
  req.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower === 'content-length' || lower === 'transfer-encoding' || lower === 'content-type') {
      return;
    }
    headers.set(key, value);
  });
  return new Request(req.url, {
    method: 'POST',
    headers,
  });
}

function createJobSseResponse(req: Request, job: AiStreamJob, afterSeq: number): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      let cursor = Math.max(0, afterSeq);
      let pingTimer: ReturnType<typeof setInterval> | null = null;
      let rotateTimer: ReturnType<typeof setTimeout> | null = null;

      const sendRaw = (raw: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(raw));
        } catch {
          cleanup();
        }
      };

      const sendEvent = (obj: Record<string, unknown>) => {
        sendRaw(`data: ${JSON.stringify(obj)}\n\n`);
      };

      const flushPending = () => {
        if (closed) return;
        for (let i = 0; i < job.events.length; i++) {
          const ev = job.events[i];
          if (ev.seq > cursor) {
            cursor = ev.seq;
            sendEvent(ev.data);
          }
        }
        if (job.done) {
          cleanup();
        }
      };

      const onNotify = () => {
        flushPending();
      };

      const onReqAbort = () => {
        cleanup();
      };

      const cleanup = () => {
        if (closed) return;
        closed = true;
        job.subscribers.delete(onNotify);
        if (pingTimer) {
          clearInterval(pingTimer);
          pingTimer = null;
        }
        if (rotateTimer) {
          clearTimeout(rotateTimer);
          rotateTimer = null;
        }
        req.signal?.removeEventListener('abort', onReqAbort);
        try {
          controller.close();
        } catch {
          // already closed
        }
      };

      job.subscribers.add(onNotify);
      req.signal?.addEventListener('abort', onReqAbort, { once: true });

      // Flush initial pending events immediately (<10ms) so proxies never drop TTFB
      flushPending();
      if (closed) return;

      // Ensure at least one immediate byte even when resuming while waiting on upstream
      sendEvent({ type: 'ping', jobId: job.id, lastSeq: cursor });

      pingTimer = setInterval(() => {
        sendEvent({ type: 'ping', jobId: job.id, lastSeq: cursor });
      }, AI_STREAM_PING_MS);

      // Cleanly rotate SSE leg before reverse-proxy HTTP timeouts cut the socket abruptly
      rotateTimer = setTimeout(() => {
        flushPending();
        if (!closed && !job.done) {
          sendEvent({ type: 'continue', jobId: job.id, lastSeq: cursor });
          cleanup();
        }
      }, AI_STREAM_LEG_MS);
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      ...corsHeadersForRequest(req, 'text/event-stream; charset=utf-8'),
      'Cache-Control': 'no-cache, no-store, no-transform',
      'X-Accel-Buffering': 'no',
      Connection: 'keep-alive',
    },
  });
}

export async function handleAiChatStreamResume(req: Request, url: URL): Promise<Response> {
  if (!hasXemaruxSessionHint(req)) {
    return errorResponse('Sesi XemaruX tidak ditemukan.', 401);
  }
  const jobId = (url.searchParams.get('jobId') || '').trim();
  const afterRaw = Number(url.searchParams.get('after') || '0');
  const afterSeq = Number.isFinite(afterRaw) && afterRaw >= 0 ? Math.floor(afterRaw) : 0;
  if (!jobId) {
    return errorResponse('Parameter jobId diperlukan.', 400);
  }
  pruneAiStreamJobs();
  const job = aiStreamJobs.get(jobId);
  if (!job) {
    return errorResponse('Sesi streaming AI tidak ditemukan atau sudah berakhir.', 404);
  }
  const ownerKey = await computeSessionOwnerKey(req);
  if (!ownerKey || ownerKey !== job.ownerKey) {
    return errorResponse('Akses ke sesi streaming AI ditolak.', 403);
  }
  return createJobSseResponse(req, job, afterSeq);
}

export async function handleAiChatCancel(req: Request): Promise<Response> {
  if (!hasXemaruxSessionHint(req)) {
    return errorResponse('Sesi XemaruX tidak ditemukan.', 401);
  }
  let jobId = '';
  try {
    const body = (await req.json()) as { jobId?: unknown };
    jobId = typeof body?.jobId === 'string' ? body.jobId.trim() : '';
  } catch {
    // ignore invalid json
  }
  if (!jobId) {
    return errorResponse('Parameter jobId diperlukan.', 400);
  }
  const job = aiStreamJobs.get(jobId);
  if (!job) {
    return new Response(JSON.stringify({ ok: true, cancelled: false }), {
      status: 200,
      headers: corsHeadersForRequest(req, 'application/json; charset=utf-8'),
    });
  }
  const ownerKey = await computeSessionOwnerKey(req);
  if (!ownerKey || ownerKey !== job.ownerKey) {
    return errorResponse('Akses ditolak.', 403);
  }
  if (!job.done) {
    try {
      job.abortController.abort();
    } catch {}
    pushJobEvent(job, {
      type: 'error',
      provider: 'xemarux',
      status: 499,
      message: 'Permintaan dibatalkan.',
    });
    finalizeJob(job);
  }
  return new Response(JSON.stringify({ ok: true, cancelled: true }), {
    status: 200,
    headers: corsHeadersForRequest(req, 'application/json; charset=utf-8'),
  });
}

export async function handleAiChat(req: Request, url: URL, env?: Env): Promise<Response> {
  try {
    let prompt = '';
    let symbol = '';
    let analysisType = '';
    let requestedXemaruxModelParam = '';
    let taskComplexity: 'simple' | 'moderate' | 'complex' | undefined;
    let wantStream = (req.headers.get('accept') || '').toLowerCase().includes('text/event-stream');

    if (req.method === 'POST') {
      try {
        const body = await req.json();
        prompt = typeof body?.prompt === 'string' ? body.prompt : '';
        symbol = typeof body?.symbol === 'string' ? body.symbol : '';
        analysisType = typeof body?.analysisType === 'string' ? body.analysisType : '';
        requestedXemaruxModelParam =
          typeof body?.xemaruxModel === 'string' ? body.xemaruxModel.trim() : '';
        if (
          body?.taskComplexity === 'simple' ||
          body?.taskComplexity === 'moderate' ||
          body?.taskComplexity === 'complex'
        ) {
          taskComplexity = body.taskComplexity;
        }
        if (body?.stream === true) wantStream = true;
      } catch {
        // Fallback to query params
      }
    }

    if (!prompt) {
      prompt = url.searchParams.get('prompt') || '';
      symbol = url.searchParams.get('symbol') || symbol;
      analysisType = url.searchParams.get('analysisType') || analysisType;
      if (url.searchParams.get('stream') === '1' || url.searchParams.get('stream') === 'true') {
        wantStream = true;
      }
    }

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
      return errorResponse('Parameter prompt diperlukan', 400);
    }

    // Detached resumable SSE streaming mode: sends initial bytes immediately (<50ms),
    // rotates cleanly before reverse-proxy timeouts, and survives transient disconnects.
    if (wantStream) {
      if (!hasXemaruxSessionHint(req)) {
        return new Response(
          JSON.stringify({
            status: 'error',
            provider: 'xemarux',
            message: 'Belum login XemaruX. Buka Pengaturan AI lalu masukkan API key Anda.',
          }),
          {
            status: 401,
            headers: {
              ...corsHeadersForRequest(req, 'application/json; charset=utf-8'),
              'Cache-Control': 'no-cache, no-store, must-revalidate',
            },
          }
        );
      }

      const ownerKey = await computeSessionOwnerKey(req);
      if (!ownerKey) {
        return errorResponse('Sesi XemaruX tidak valid.', 401);
      }

      pruneAiStreamJobs();
      const xrxModel = (
        requestedXemaruxModelParam ||
        req.headers.get('x-xemarux-model') ||
        ''
      ).trim();
      const trimmedPrompt = prompt.trim();
      const detachedReq = buildDetachedHeaderRequest(req);

      const job: AiStreamJob = {
        id: createJobId(),
        ownerKey,
        events: [],
        nextSeq: 1,
        done: false,
        createdAt: Date.now(),
        abortController: new AbortController(),
        subscribers: new Set(),
      };
      aiStreamJobs.set(job.id, job);

      pushJobEvent(job, {
        type: 'start',
        jobId: job.id,
        provider: 'xemarux',
        model: xrxModel || undefined,
      });

      // Run upstream AI generation detached from the initial HTTP socket
      void (async () => {
        try {
          const aiRes = await streamWithXemarux(detachedReq, trimmedPrompt, xrxModel, {
            env,
            signal: job.abortController.signal,
            taskComplexity,
            onMeta: (info) => {
              pushJobEvent(job, {
                type: 'model',
                model: info.model,
                modelName: info.modelName,
                ...(info.fallbackFrom ? { fallbackFrom: info.fallbackFrom } : {}),
              });
            },
            onReasoningDelta: (delta) => {
              if (delta) pushJobEvent(job, { type: 'reasoning', delta });
            },
            onTextDelta: (delta) => {
              if (delta) pushJobEvent(job, { type: 'delta', delta });
            },
          });

          if (job.done) return;
          if (!aiRes.ok) {
            const fail = aiRes as { ok: false; status: number; error: string };
            pushJobEvent(job, {
              type: 'error',
              provider: 'xemarux',
              status: fail.status,
              message: fail.error,
            });
            return;
          }

          const cleaned = cleanAiResponseText(aiRes.text) || aiRes.text.trim();
          if (isDegenerateAiResponse(cleaned)) {
            pushJobEvent(job, {
              type: 'error',
              provider: 'xemarux',
              status: 502,
              message: 'Respons XemaruX AI terlalu singkat. Silakan coba lagi.',
            });
            return;
          }

          pushJobEvent(job, {
            type: 'done',
            status: true,
            engine: 'xemarux',
            provider: 'xemarux',
            service: `Mentor Trading MasterFX (${aiRes.modelName})`,
            model: aiRes.model,
            modelName: aiRes.modelName,
            ...(aiRes.fallbackFrom ? { fallbackFrom: aiRes.fallbackFrom } : {}),
            latencyMs: aiRes.elapsedMs,
            response: cleaned,
            usage: {
              promptTokens: aiRes.promptTokens,
              completionTokens: aiRes.completionTokens,
            },
            symbol,
            analysisType,
            timestamp: new Date().toISOString(),
            xemaruxAccount: aiRes.account,
            ...(aiRes.sessionToken ? { xemaruxSessionToken: aiRes.sessionToken } : {}),
          });
        } catch (err: any) {
          if (!job.done) {
            pushJobEvent(job, {
              type: 'error',
              provider: 'xemarux',
              status: 500,
              message: `Error komunikasi AI: ${err?.message || 'Koneksi gagal'}`,
            });
          }
        } finally {
          finalizeJob(job);
        }
      })();

      return createJobSseResponse(req, job, 0);
    }

    const aiRes = await generateWithActiveAi(req, prompt.trim(), {
      env,
      preferredProvider: 'xemarux',
      xemaruxModel: requestedXemaruxModelParam,
    });

    if (!aiRes.ok) {
      const fail = aiRes as ActiveAiFailure;
      const errHeaders: Record<string, string> = fail.setCookieHeader
        ? { 'Set-Cookie': fail.setCookieHeader }
        : {};
      return new Response(
        JSON.stringify({ status: 'error', provider: fail.provider, message: fail.error }),
        {
          status: fail.status,
          headers: {
            ...corsHeadersForRequest(req, 'application/json; charset=utf-8', errHeaders),
            'Cache-Control': 'no-cache, no-store, must-revalidate',
          },
        }
      );
    }

    const cleaned = cleanAiResponseText(aiRes.text) || aiRes.text.trim();
    if (isDegenerateAiResponse(cleaned)) {
      return errorResponse('Respons XemaruX AI terlalu singkat. Silakan coba lagi.', 502);
    }

    const okHeaders: Record<string, string> = aiRes.setCookieHeader
      ? { 'Set-Cookie': aiRes.setCookieHeader }
      : {};

    const payload: Record<string, unknown> = {
      status: true,
      engine: 'xemarux',
      provider: 'xemarux',
      service: `Mentor Trading MasterFX (${aiRes.modelName})`,
      model: aiRes.model,
      modelName: aiRes.modelName,
      ...(aiRes.fallbackFrom ? { fallbackFrom: aiRes.fallbackFrom } : {}),
      latencyMs: aiRes.elapsedMs,
      response: cleaned,
      usage: {
        promptTokens: aiRes.promptTokens,
        completionTokens: aiRes.completionTokens,
      },
      symbol,
      analysisType,
      timestamp: new Date().toISOString(),
      xemaruxAccount: aiRes.xemaruxAccount,
      ...(aiRes.sessionToken ? { xemaruxSessionToken: aiRes.sessionToken } : {}),
    };

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        ...corsHeadersForRequest(req, 'application/json; charset=utf-8', okHeaders),
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
    });
  } catch (error: any) {
    return errorResponse(
      `Error komunikasi AI: ${error?.message || 'Koneksi gagal'}`,
      500
    );
  }
}
