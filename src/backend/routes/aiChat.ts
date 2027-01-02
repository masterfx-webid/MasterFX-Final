import { errorResponse, corsHeadersForRequest } from '../utils';
import { Env } from '../types';
import { generateWithZrouter } from './zrouter';
import {
  fetchLiveStrategyReferences,
  shouldRunLiveStrategyResearch,
  type LiveStrategyResearchResult,
} from '../services/liveStrategyScraper';
import {
  runAgenticAiChat,
  type AgentMemoryEntry,
  type AgentMode,
} from '../services/aiAgentOrchestrator';

export const AI_MODEL_READY_MESSAGE = 'Online';
export const AI_MODEL_UNREACHABLE_MESSAGE = 'Offline';

export type ActiveAiProvider = 'zrouter';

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
  if (/^\s*<(?:think|thinking|reasoning)>/i.test(text) && text.includes('\n---\n')) {
    text = text.split('\n---\n').slice(1).join('\n').trim();
  }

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

  // Strip real HTML tags only (never wipe text between numeric comparisons like "< 3570 ... > 3580")
  text = text.replace(/<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^<>]*)?\/?>/g, '');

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

function hasZrouterSessionHint(req: Request): boolean {
  const cookie = req.headers.get('cookie') || '';
  const header = (req.headers.get('x-zrouter-session') || '').trim();
  return Boolean(header) || /\bmfx_zr_session=/.test(cookie);
}

export type ActiveAiSuccess = {
  ok: true;
  provider: ActiveAiProvider;
  text: string;
  model: string;
  modelName: string;
  elapsedMs: number;
  ttfbMs?: number;
  fallbackFrom?: string;
  promptTokens?: number;
  completionTokens?: number;
  sessionToken?: string;
  setCookieHeader?: string;
  zrouterAccount?: unknown;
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
    zrouterModel?: string;
    allowProviderFallback?: boolean;
    onProgress?: (event: import('./zrouter').ZrouterProgressEvent) => void;
    signal?: AbortSignal;
  } = {}
): Promise<ActiveAiResult> {
  const trimmedPrompt = (prompt || '').trim();
  if (!trimmedPrompt) {
    return {
      ok: false,
      provider: 'zrouter',
      status: 400,
      error: 'Parameter prompt diperlukan.',
    };
  }

  if (!hasZrouterSessionHint(req)) {
    return {
      ok: false,
      provider: 'zrouter',
      status: 401,
      error: 'Belum login zrouter.dev. Buka Pengaturan AI lalu masukkan API key zr_... Anda.',
    };
  }

  const zrModel =
    (options.zrouterModel || req.headers.get('x-zrouter-model') || '').trim();
  const zrRes = await generateWithZrouter(req, trimmedPrompt, zrModel, {
    env: options.env,
    onProgress: options.onProgress,
    signal: options.signal,
  });
  if (zrRes.ok) {
    return {
      ok: true,
      provider: 'zrouter',
      text: zrRes.text,
      model: zrRes.model,
      modelName: zrRes.modelName,
      elapsedMs: zrRes.elapsedMs,
      ttfbMs: zrRes.ttfbMs,
      fallbackFrom: zrRes.fallbackFrom,
      promptTokens: zrRes.promptTokens,
      completionTokens: zrRes.completionTokens,
      sessionToken: zrRes.sessionToken,
      setCookieHeader: zrRes.setCookieHeader,
      zrouterAccount: zrRes.account,
    };
  }

  const fail = zrRes as { ok: false; status: number; error: string; setCookieHeader?: string };
  return {
    ok: false,
    provider: 'zrouter',
    status: fail.status,
    error: (fail.error || '').trim() || 'Gagal mendapatkan respons dari zrouter.dev.',
    setCookieHeader: fail.setCookieHeader,
  };
}

const sseEncoder = new TextEncoder();

function formatSseFrame(event: string, data: unknown): Uint8Array {
  return sseEncoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function formatSseHeartbeat(): Uint8Array {
  return sseEncoder.encode(`: ping\n\n`);
}

async function fetchLiveStrategyReferencesBounded(
  researchTarget: string,
  symbol: string | undefined,
  onProgress?: (prog: { phase: string; message: string; detail?: string }) => void,
  maxWaitMs = 7500
): Promise<LiveStrategyResearchResult | null> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const task = fetchLiveStrategyReferences(researchTarget, symbol, onProgress).catch(() => null);
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), maxWaitMs);
    });
    return await Promise.race([task, timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function buildLiveResearchMeta(liveResearch: LiveStrategyResearchResult | null) {
  if (!liveResearch || liveResearch.sources.length === 0) return undefined;
  return {
    query: liveResearch.query,
    domains: liveResearch.domains,
    elapsedMs: liveResearch.elapsedMs,
    fromCache: liveResearch.fromCache,
    sources: liveResearch.sources.map((s) => ({
      source: s.source,
      domain: s.domain,
      title: s.title,
      url: s.url,
      publishedAt: s.publishedAt,
      scrapedFullPage: s.scrapedFullPage,
    })),
  };
}

export async function handleAiChat(req: Request, url: URL, env?: Env): Promise<Response> {
  try {
    let prompt = '';
    let userMessage = '';
    let symbol = '';
    let analysisType = '';
    let requestedZrouterModelParam = '';
    let agentMode: AgentMode = 'off';
    let memoryContext = '';
    let memories: AgentMemoryEntry[] = [];
    let wantStream = (req.headers.get('accept') || '').toLowerCase().includes('text/event-stream');

    if (req.method === 'POST') {
      try {
        const body = await req.json();
        prompt = typeof body?.prompt === 'string' ? body.prompt : '';
        userMessage = typeof body?.userMessage === 'string' ? body.userMessage.trim() : '';
        symbol = typeof body?.symbol === 'string' ? body.symbol : '';
        analysisType = typeof body?.analysisType === 'string' ? body.analysisType : '';
        requestedZrouterModelParam =
          typeof body?.zrouterModel === 'string' ? body.zrouterModel.trim() : '';
        if (body?.agentMode === 'auto' || body?.agentMode === 'deep' || body?.agentMode === 'off') {
          agentMode = body.agentMode;
        }
        if (typeof body?.memoryContext === 'string') {
          memoryContext = body.memoryContext.slice(0, 2000);
        }
        if (Array.isArray(body?.memories)) {
          memories = body.memories.slice(0, 12);
        }
        if (body?.stream === true) wantStream = true;
      } catch {
        // Fallback to query params
      }
    }

    if (!prompt) {
      prompt = url.searchParams.get('prompt') || '';
      userMessage = url.searchParams.get('userMessage') || userMessage;
      symbol = url.searchParams.get('symbol') || symbol;
      analysisType = url.searchParams.get('analysisType') || analysisType;
    }

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
      return errorResponse('Parameter prompt diperlukan', 400);
    }

    const researchTarget = userMessage || prompt.slice(0, 400);

    // Real-time SSE mode: streams live web scraping, model dispatch, tokens, retries & fallbacks
    if (wantStream) {
      const abortCtrl = new AbortController();
      const onReqAbort = () => abortCtrl.abort();
      if (req.signal?.aborted) {
        abortCtrl.abort();
      } else {
        req.signal?.addEventListener('abort', onReqAbort, { once: true });
      }

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          let closed = false;
          let heartbeatTimer: ReturnType<typeof setInterval> | null = null;

          const sendRaw = (chunk: Uint8Array) => {
            if (closed) return;
            try {
              controller.enqueue(chunk);
            } catch {
              closed = true;
              if (heartbeatTimer) {
                clearInterval(heartbeatTimer);
                heartbeatTimer = null;
              }
            }
          };

          const sendEvent = (eventName: string, data: unknown) => {
            sendRaw(formatSseFrame(eventName, data));
          };

          const closeStream = () => {
            if (closed) return;
            closed = true;
            if (heartbeatTimer) {
              clearInterval(heartbeatTimer);
              heartbeatTimer = null;
            }
            req.signal?.removeEventListener('abort', onReqAbort);
            try {
              controller.close();
            } catch {
              // ignore
            }
          };

          // Keep reverse proxies (nginx / Cloud Run) from dropping idle SSE streams during web scan or reasoning TTFB
          heartbeatTimer = setInterval(() => {
            if (closed || abortCtrl.signal.aborted) {
              if (heartbeatTimer) {
                clearInterval(heartbeatTimer);
                heartbeatTimer = null;
              }
              return;
            }
            sendRaw(formatSseHeartbeat());
          }, 3000);

          (async () => {
            try {
              if (agentMode === 'auto' || agentMode === 'deep') {
                const agentRes = await runAgenticAiChat(req, {
                  prompt: prompt.trim(),
                  userMessage: researchTarget,
                  symbol: symbol || undefined,
                  agentMode,
                  requestedModel: requestedZrouterModelParam,
                  memoryContext,
                  memories,
                  env,
                  signal: abortCtrl.signal,
                  onProgress: (ev) => sendEvent('trace', ev),
                });

                if (!agentRes.ok) {
                  const err = agentRes as { ok: false; status: number; error: string };
                  sendEvent('error', {
                    status: 'error',
                    httpStatus: err.status,
                    provider: 'zrouter',
                    message: (err.error || '').trim() || 'Gagal mendapatkan respons dari zrouter.dev.',
                  });
                  closeStream();
                  return;
                }

                const cleanedAgent = cleanAiResponseText(agentRes.text) || agentRes.text.trim();
                if (isDegenerateAiResponse(cleanedAgent)) {
                  sendEvent('error', {
                    status: 'error',
                    httpStatus: 502,
                    provider: 'zrouter',
                    message: 'Respons zrouter.dev terlalu singkat. Silakan coba lagi.',
                  });
                  closeStream();
                  return;
                }

                const agentResearchMeta =
                  agentRes.sources.length > 0
                    ? {
                        query: agentRes.researchQuery || researchTarget.slice(0, 80),
                        domains: Array.from(new Set(agentRes.sources.map((s) => s.domain))),
                        elapsedMs: agentRes.researchElapsedMs,
                        fromCache: false,
                        sources: agentRes.sources.map((s) => ({
                          source: s.source,
                          domain: s.domain,
                          title: s.title,
                          url: s.url,
                          publishedAt: s.publishedAt,
                          scrapedFullPage: s.scrapedFullPage,
                        })),
                      }
                    : undefined;

                sendEvent('final', {
                  status: true,
                  engine: 'zrouter',
                  provider: 'zrouter',
                  service: `Mentor Trading MasterFX (${agentRes.modelName})`,
                  model: agentRes.model,
                  modelName: agentRes.modelName,
                  ...(agentRes.fallbackFrom ? { fallbackFrom: agentRes.fallbackFrom } : {}),
                  latencyMs: agentRes.elapsedMs,
                  ...(agentRes.ttfbMs !== undefined ? { ttfbMs: agentRes.ttfbMs } : {}),
                  response: cleanedAgent,
                  usage: {
                    promptTokens: agentRes.promptTokens,
                    completionTokens: agentRes.completionTokens,
                  },
                  symbol,
                  analysisType,
                  timestamp: new Date().toISOString(),
                  zrouterAccount: agentRes.account,
                  agentMeta: agentRes.agentMeta,
                  ...(agentResearchMeta ? { liveResearch: agentResearchMeta } : {}),
                  ...(agentRes.sessionToken ? { zrouterSessionToken: agentRes.sessionToken } : {}),
                });
                closeStream();
                return;
              }

              let liveResearch: LiveStrategyResearchResult | null = null;
              if (shouldRunLiveStrategyResearch(researchTarget)) {
                sendEvent('trace', {
                  stage: 'WEB',
                  level: 'info',
                  replaceKey: 'live-web-research',
                  message: 'Mencari sumber web baru secara live...',
                  detail: 'Menelusuri hasil pencarian web & membaca halaman sumber secara langsung',
                });
                liveResearch = await fetchLiveStrategyReferencesBounded(
                  researchTarget,
                  symbol || undefined,
                  (prog) => {
                    if (prog.phase === 'done' || closed) return;
                    sendEvent('trace', {
                      stage: 'WEB',
                      level: 'info',
                      replaceKey: 'live-web-research',
                      message: prog.message,
                      detail: prog.detail,
                    });
                  },
                  7500
                );
                if (liveResearch && liveResearch.sources.length > 0) {
                  const domainsText = liveResearch.domains.join(', ');
                  const fullCount = liveResearch.sources.filter((s) => s.scrapedFullPage).length;
                  const topTitles = liveResearch.sources
                    .slice(0, 3)
                    .map((s) => `[${s.domain}] ${s.title}`)
                    .join(' • ');
                  sendEvent('trace', {
                    stage: 'WEB',
                    level: 'success',
                    replaceKey: 'live-web-research',
                    message: `Referensi web baru siap: ${liveResearch.sources.length} sumber (${domainsText})`,
                    detail: [
                      fullCount > 0 ? `${fullCount} halaman dibaca penuh` : 'pencarian live',
                      `${liveResearch.elapsedMs} ms`,
                      topTitles,
                    ]
                      .filter(Boolean)
                      .join(' • '),
                  });
                } else {
                  sendEvent('trace', {
                    stage: 'WEB',
                    level: 'warn',
                    replaceKey: 'live-web-research',
                    message: 'Tidak ada referensi web baru yang cocok ditemukan',
                    detail: 'Lanjut memakai data candle live & kontrak visual chart.',
                  });
                }
              }

              if (abortCtrl.signal.aborted) {
                sendEvent('error', {
                  status: 'error',
                  httpStatus: 499,
                  provider: 'zrouter',
                  message: 'Permintaan dibatalkan sebelum diproses oleh ZRouter.',
                });
                closeStream();
                return;
              }

              const effectivePrompt =
                liveResearch && liveResearch.promptBlock
                  ? `${prompt.trim()}\n\n${liveResearch.promptBlock}`
                  : prompt.trim();

              const aiRes = await generateWithActiveAi(req, effectivePrompt, {
                env,
                preferredProvider: 'zrouter',
                zrouterModel: requestedZrouterModelParam,
                signal: abortCtrl.signal,
                onProgress: (ev) => sendEvent('trace', ev),
              });

              if (!aiRes.ok) {
                const fail = aiRes as ActiveAiFailure;
                sendEvent('error', {
                  status: 'error',
                  httpStatus: fail.status,
                  provider: fail.provider,
                  message: (fail.error || '').trim() || 'Gagal mendapatkan respons dari zrouter.dev.',
                });
                closeStream();
                return;
              }

              const cleaned = cleanAiResponseText(aiRes.text) || aiRes.text.trim();
              if (isDegenerateAiResponse(cleaned)) {
                sendEvent('error', {
                  status: 'error',
                  httpStatus: 502,
                  provider: 'zrouter',
                  message: 'Respons zrouter.dev terlalu singkat. Silakan coba lagi.',
                });
                closeStream();
                return;
              }

              const liveResearchMeta = buildLiveResearchMeta(liveResearch);
              sendEvent('final', {
                status: true,
                engine: 'zrouter',
                provider: 'zrouter',
                service: `Mentor Trading MasterFX (${aiRes.modelName})`,
                model: aiRes.model,
                modelName: aiRes.modelName,
                ...(aiRes.fallbackFrom ? { fallbackFrom: aiRes.fallbackFrom } : {}),
                latencyMs: aiRes.elapsedMs,
                ...(aiRes.ttfbMs !== undefined ? { ttfbMs: aiRes.ttfbMs } : {}),
                response: cleaned,
                usage: {
                  promptTokens: aiRes.promptTokens,
                  completionTokens: aiRes.completionTokens,
                },
                symbol,
                analysisType,
                timestamp: new Date().toISOString(),
                zrouterAccount: aiRes.zrouterAccount,
                ...(liveResearchMeta ? { liveResearch: liveResearchMeta } : {}),
                ...(aiRes.sessionToken ? { zrouterSessionToken: aiRes.sessionToken } : {}),
              });
              closeStream();
            } catch (err: any) {
              console.error('[AI Chat SSE Error]', err?.message || err);
              sendEvent('error', {
                status: 'error',
                httpStatus: 500,
                provider: 'zrouter',
                message: `Error komunikasi AI: ${err?.message || 'Koneksi gagal'}`,
              });
              closeStream();
            }
          })();
        },
        cancel() {
          abortCtrl.abort();
          req.signal?.removeEventListener('abort', onReqAbort);
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          ...corsHeadersForRequest(req, 'text/event-stream; charset=utf-8'),
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no',
        },
      });
    }

    // Standard JSON mode (backward compatible)
    if (agentMode === 'auto' || agentMode === 'deep') {
      const agentRes = await runAgenticAiChat(req, {
        prompt: prompt.trim(),
        userMessage: researchTarget,
        symbol: symbol || undefined,
        agentMode,
        requestedModel: requestedZrouterModelParam,
        memoryContext,
        memories,
        env,
      });

      if (!agentRes.ok) {
        const fail = agentRes as { ok: false; status: number; error: string; setCookieHeader?: string };
        const errHeaders: Record<string, string> = fail.setCookieHeader
          ? { 'Set-Cookie': fail.setCookieHeader }
          : {};
        return new Response(
          JSON.stringify({ status: 'error', provider: 'zrouter', message: fail.error }),
          {
            status: fail.status,
            headers: {
              ...corsHeadersForRequest(req, 'application/json; charset=utf-8', errHeaders),
              'Cache-Control': 'no-cache, no-store, must-revalidate',
            },
          }
        );
      }

      const cleanedAgent = cleanAiResponseText(agentRes.text) || agentRes.text.trim();
      if (isDegenerateAiResponse(cleanedAgent)) {
        return errorResponse('Respons zrouter.dev terlalu singkat. Silakan coba lagi.', 502);
      }

      const okHeaders: Record<string, string> = agentRes.setCookieHeader
        ? { 'Set-Cookie': agentRes.setCookieHeader }
        : {};
      const agentResearchMeta =
        agentRes.sources.length > 0
          ? {
              query: agentRes.researchQuery || researchTarget.slice(0, 80),
              domains: Array.from(new Set(agentRes.sources.map((s) => s.domain))),
              elapsedMs: agentRes.researchElapsedMs,
              fromCache: false,
              sources: agentRes.sources.map((s) => ({
                source: s.source,
                domain: s.domain,
                title: s.title,
                url: s.url,
                publishedAt: s.publishedAt,
                scrapedFullPage: s.scrapedFullPage,
              })),
            }
          : undefined;

      return new Response(
        JSON.stringify({
          status: true,
          engine: 'zrouter',
          provider: 'zrouter',
          service: `Mentor Trading MasterFX (${agentRes.modelName})`,
          model: agentRes.model,
          modelName: agentRes.modelName,
          ...(agentRes.fallbackFrom ? { fallbackFrom: agentRes.fallbackFrom } : {}),
          latencyMs: agentRes.elapsedMs,
          ...(agentRes.ttfbMs !== undefined ? { ttfbMs: agentRes.ttfbMs } : {}),
          response: cleanedAgent,
          usage: {
            promptTokens: agentRes.promptTokens,
            completionTokens: agentRes.completionTokens,
          },
          symbol,
          analysisType,
          timestamp: new Date().toISOString(),
          zrouterAccount: agentRes.account,
          agentMeta: agentRes.agentMeta,
          ...(agentResearchMeta ? { liveResearch: agentResearchMeta } : {}),
          ...(agentRes.sessionToken ? { zrouterSessionToken: agentRes.sessionToken } : {}),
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

    let liveResearch: LiveStrategyResearchResult | null = null;
    if (shouldRunLiveStrategyResearch(researchTarget)) {
      liveResearch = await fetchLiveStrategyReferencesBounded(
        researchTarget,
        symbol || undefined,
        undefined,
        7500
      );
    }

    const effectivePrompt =
      liveResearch && liveResearch.promptBlock
        ? `${prompt.trim()}\n\n${liveResearch.promptBlock}`
        : prompt.trim();

    const aiRes = await generateWithActiveAi(req, effectivePrompt, {
      env,
      preferredProvider: 'zrouter',
      zrouterModel: requestedZrouterModelParam,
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
      return errorResponse('Respons zrouter.dev terlalu singkat. Silakan coba lagi.', 502);
    }

    const okHeaders: Record<string, string> = aiRes.setCookieHeader
      ? { 'Set-Cookie': aiRes.setCookieHeader }
      : {};
    const liveResearchMeta = buildLiveResearchMeta(liveResearch);

    const payload: Record<string, unknown> = {
      status: true,
      engine: 'zrouter',
      provider: 'zrouter',
      service: `Mentor Trading MasterFX (${aiRes.modelName})`,
      model: aiRes.model,
      modelName: aiRes.modelName,
      ...(aiRes.fallbackFrom ? { fallbackFrom: aiRes.fallbackFrom } : {}),
      latencyMs: aiRes.elapsedMs,
      ...(aiRes.ttfbMs !== undefined ? { ttfbMs: aiRes.ttfbMs } : {}),
      response: cleaned,
      usage: {
        promptTokens: aiRes.promptTokens,
        completionTokens: aiRes.completionTokens,
      },
      symbol,
      analysisType,
      timestamp: new Date().toISOString(),
      zrouterAccount: aiRes.zrouterAccount,
      ...(liveResearchMeta ? { liveResearch: liveResearchMeta } : {}),
      ...(aiRes.sessionToken ? { zrouterSessionToken: aiRes.sessionToken } : {}),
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
