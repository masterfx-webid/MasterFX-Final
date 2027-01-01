import { errorResponse, corsHeadersForRequest } from '../utils';
import { Env, ExecutionContext } from '../types';
import { generateWithXemarux } from './xemarux';
import { generateWithZrouter, type ZrouterProgressEvent } from './zrouter';
import {
  fetchLiveStrategyReferences,
  shouldRunLiveStrategyResearch,
  type LiveStrategyResearchResult,
} from '../services/liveStrategyScraper';

export const AI_MODEL_READY_MESSAGE = 'Online';
export const AI_MODEL_UNREACHABLE_MESSAGE = 'Offline';

export type ActiveAiProvider = 'xemarux' | 'zrouter';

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

function hasZrouterSessionHint(req: Request): boolean {
  const cookie = req.headers.get('cookie') || '';
  const header = (req.headers.get('x-zrouter-session') || '').trim();
  return Boolean(header) || /\bmfx_zrt_session=/.test(cookie);
}

function resolveRequestedProvider(req: Request, preferredProvider?: string): ActiveAiProvider {
  const raw = String(preferredProvider || req.headers.get('x-masterfx-ai-provider') || '')
    .trim()
    .toLowerCase();
  if (raw === 'zrouter') return 'zrouter';
  if (raw === 'xemarux') return 'xemarux';
  if (hasZrouterSessionHint(req) && !hasXemaruxSessionHint(req)) return 'zrouter';
  return 'xemarux';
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
  xemaruxAccount?: unknown;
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
    ctx?: ExecutionContext;
    preferredProvider?: string;
    xemaruxModel?: string;
    zrouterModel?: string;
    allowProviderFallback?: boolean;
    onProgress?: (event: import('./xemarux').XemaruxProgressEvent | ZrouterProgressEvent) => void;
    signal?: AbortSignal;
  } = {}
): Promise<ActiveAiResult> {
  const targetProvider = resolveRequestedProvider(req, options.preferredProvider);
  const trimmedPrompt = (prompt || '').trim();
  if (!trimmedPrompt) {
    return {
      ok: false,
      provider: targetProvider,
      status: 400,
      error: 'Parameter prompt diperlukan.',
    };
  }

  if (targetProvider === 'zrouter') {
    if (!hasZrouterSessionHint(req)) {
      return {
        ok: false,
        provider: 'zrouter',
        status: 401,
        error: 'Belum login ZRouter. Buka Pengaturan AI lalu masukkan API key ZRouter Anda.',
      };
    }

    const zrtModel =
      (options.zrouterModel || req.headers.get('x-zrouter-model') || '').trim();
    const zrtRes = await generateWithZrouter(req, trimmedPrompt, zrtModel, {
      env: options.env,
      ctx: options.ctx,
      onProgress: options.onProgress,
      signal: options.signal,
    });
    if (zrtRes.ok) {
      return {
        ok: true,
        provider: 'zrouter',
        text: zrtRes.text,
        model: zrtRes.model,
        modelName: zrtRes.modelName,
        elapsedMs: zrtRes.elapsedMs,
        ttfbMs: zrtRes.ttfbMs,
        fallbackFrom: zrtRes.fallbackFrom,
        promptTokens: zrtRes.promptTokens,
        completionTokens: zrtRes.completionTokens,
        sessionToken: zrtRes.sessionToken || undefined,
        setCookieHeader: zrtRes.setCookieHeader,
        zrouterAccount: zrtRes.account,
      };
    }
    const fail = zrtRes as { ok: false; status: number; error: string; setCookieHeader?: string };
    return {
      ok: false,
      provider: 'zrouter',
      status: fail.status,
      error: fail.error,
      setCookieHeader: fail.setCookieHeader,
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
  const xrxRes = await generateWithXemarux(req, trimmedPrompt, xrxModel, {
    env: options.env,
    ctx: options.ctx,
    onProgress: options.onProgress,
    signal: options.signal,
  });
  if (xrxRes.ok) {
    return {
      ok: true,
      provider: 'xemarux',
      text: xrxRes.text,
      model: xrxRes.model,
      modelName: xrxRes.modelName,
      elapsedMs: xrxRes.elapsedMs,
      ttfbMs: xrxRes.ttfbMs,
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

const sseEncoder = new TextEncoder();

function formatSseFrame(event: string, data: unknown): Uint8Array {
  let serialized = '{}';
  try {
    serialized = JSON.stringify(data);
  } catch {
    serialized = JSON.stringify({
      status: 'error',
      message: 'Gagal menyusun data respons streaming.',
    });
  }
  return sseEncoder.encode(`event: ${event}\ndata: ${serialized}\n\n`);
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

export async function handleAiChat(
  req: Request,
  url: URL,
  env?: Env,
  ctx?: ExecutionContext
): Promise<Response> {
  try {
    let prompt = '';
    let userMessage = '';
    let symbol = '';
    let analysisType = '';
    let requestedXemaruxModelParam = '';
    let requestedZrouterModelParam = '';
    let requestedProviderParam = '';
    let skipLiveResearch = false;
    let wantStream = (req.headers.get('accept') || '').toLowerCase().includes('text/event-stream');

    if (req.method === 'POST') {
      try {
        const body = await req.json();
        prompt = typeof body?.prompt === 'string' ? body.prompt : '';
        userMessage = typeof body?.userMessage === 'string' ? body.userMessage.trim() : '';
        symbol = typeof body?.symbol === 'string' ? body.symbol : '';
        analysisType = typeof body?.analysisType === 'string' ? body.analysisType : '';
        requestedProviderParam =
          typeof body?.aiProvider === 'string' ? body.aiProvider.trim() : '';
        requestedXemaruxModelParam =
          typeof body?.xemaruxModel === 'string' ? body.xemaruxModel.trim() : '';
        requestedZrouterModelParam =
          typeof body?.zrouterModel === 'string' ? body.zrouterModel.trim() : '';
        if (body?.skipLiveResearch === true) skipLiveResearch = true;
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
      requestedProviderParam = url.searchParams.get('aiProvider') || requestedProviderParam;
      requestedXemaruxModelParam = url.searchParams.get('xemaruxModel') || requestedXemaruxModelParam;
      requestedZrouterModelParam = url.searchParams.get('zrouterModel') || requestedZrouterModelParam;
    }

    const activeProvider = resolveRequestedProvider(req, requestedProviderParam);
    const activeProviderLabel = activeProvider === 'zrouter' ? 'ZRouter' : 'XemaruX';

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
      return errorResponse('Parameter prompt diperlukan', 400);
    }

    const researchTarget = userMessage || prompt.slice(0, 400);

    // Real-time SSE mode: streams live web scraping, model dispatch, tokens, retries & fallbacks
    if (wantStream) {
      const abortCtrl = new AbortController();
      const onReqAbort = () => abortCtrl.abort();
      req.signal?.addEventListener('abort', onReqAbort, { once: true });
      let keepAliveTimer: ReturnType<typeof setInterval> | null = null;
      let safetyTimer: ReturnType<typeof setTimeout> | null = null;
      const clearKeepAlive = () => {
        if (keepAliveTimer) {
          clearInterval(keepAliveTimer);
          keepAliveTimer = null;
        }
      };
      const clearSafetyTimer = () => {
        if (safetyTimer) {
          clearTimeout(safetyTimer);
          safetyTimer = null;
        }
      };

      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          let closed = false;
          let terminalSent = false;
          const sendEvent = (eventName: string, data: unknown) => {
            if (closed) return;
            try {
              controller.enqueue(formatSseFrame(eventName, data));
              if (eventName === 'final' || eventName === 'error') {
                terminalSent = true;
              }
            } catch {
              closed = true;
              clearKeepAlive();
              clearSafetyTimer();
            }
          };
          const closeStream = () => {
            if (closed) return;
            closed = true;
            clearKeepAlive();
            clearSafetyTimer();
            req.signal?.removeEventListener('abort', onReqAbort);
            try {
              controller.close();
            } catch {
              // ignore
            }
          };

          keepAliveTimer = setInterval(() => {
            if (closed) {
              clearKeepAlive();
              return;
            }
            try {
              controller.enqueue(sseEncoder.encode(': ping\n\n'));
            } catch {
              closed = true;
              clearKeepAlive();
              clearSafetyTimer();
            }
          }, 2_500);

          safetyTimer = setTimeout(() => {
            if (closed || terminalSent) return;
            sendEvent('error', {
              status: 'error',
              httpStatus: 504,
              provider: activeProvider,
              message: `Permintaan ke ${activeProviderLabel} melebihi batas waktu (105 dtk). Silakan coba lagi atau ganti model.`,
            });
            abortCtrl.abort();
            closeStream();
          }, 105_000);

          (async () => {
            try {
              // Flush immediate comment + trace frame so edge proxies & mobile networks keep SSE open
              try {
                controller.enqueue(sseEncoder.encode(': connected\n\n'));
              } catch {
                // ignore
              }
              sendEvent('trace', {
                stage: 'DISPATCH',
                level: 'info',
                replaceKey: 'server-dispatch',
                message: `Menghubungi gateway ${activeProviderLabel}...`,
                detail: 'Menyiapkan koneksi streaming real-time',
              });

              let liveResearch: LiveStrategyResearchResult | null = null;
              if (!skipLiveResearch && shouldRunLiveStrategyResearch(researchTarget)) {
                sendEvent('trace', {
                  stage: 'WEB',
                  level: 'info',
                  replaceKey: 'live-web-research',
                  message: 'Mencari sumber web baru secara live...',
                  detail: 'Memindai halaman publik, ide chart, blog independen & repositori strategi',
                });
                try {
                  liveResearch = await fetchLiveStrategyReferences(
                    researchTarget,
                    symbol || undefined,
                    (prog) => {
                      if (prog.phase === 'done') return;
                      try {
                        sendEvent('trace', {
                          stage: 'WEB',
                          level: 'info',
                          replaceKey: 'live-web-research',
                          message: prog.message,
                          detail: prog.detail,
                        });
                      } catch {
                        // never break live search on trace emit failure
                      }
                    }
                  );
                } catch {
                  liveResearch = null;
                }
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
                clearSafetyTimer();
                closeStream();
                return;
              }

              const effectivePrompt =
                liveResearch && liveResearch.promptBlock
                  ? `${prompt.trim()}\n\n${liveResearch.promptBlock}`
                  : prompt.trim();

              const aiRes = await generateWithActiveAi(req, effectivePrompt, {
                env,
                ctx,
                preferredProvider: activeProvider,
                xemaruxModel: requestedXemaruxModelParam,
                zrouterModel: requestedZrouterModelParam,
                signal: abortCtrl.signal,
                onProgress: (ev) => {
                  try {
                    sendEvent('trace', ev);
                  } catch {
                    // never break completion on trace emit failure
                  }
                },
              });
              clearSafetyTimer();

              if (!aiRes.ok) {
                const fail = aiRes as ActiveAiFailure;
                sendEvent('error', {
                  status: 'error',
                  httpStatus: fail.status,
                  provider: fail.provider,
                  message: fail.error,
                });
                closeStream();
                return;
              }

              const resLabel = aiRes.provider === 'zrouter' ? 'ZRouter' : 'XemaruX';
              const cleaned = cleanAiResponseText(aiRes.text) || aiRes.text.trim();
              if (isDegenerateAiResponse(cleaned)) {
                sendEvent('error', {
                  status: 'error',
                  httpStatus: 502,
                  provider: aiRes.provider,
                  message: `Respons ${resLabel} AI terlalu singkat. Silakan coba lagi.`,
                });
                closeStream();
                return;
              }

              const liveResearchMeta = buildLiveResearchMeta(liveResearch);
              sendEvent('final', {
                status: true,
                engine: aiRes.provider,
                provider: aiRes.provider,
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
                ...(aiRes.provider === 'zrouter'
                  ? {
                      zrouterAccount: aiRes.zrouterAccount,
                      ...(aiRes.sessionToken ? { zrouterSessionToken: aiRes.sessionToken } : {}),
                    }
                  : {
                      xemaruxAccount: aiRes.xemaruxAccount,
                      ...(aiRes.sessionToken ? { xemaruxSessionToken: aiRes.sessionToken } : {}),
                    }),
                ...(liveResearchMeta ? { liveResearch: liveResearchMeta } : {}),
              });
              closeStream();
            } catch (err: any) {
              clearSafetyTimer();
              sendEvent('error', {
                status: 'error',
                httpStatus: 500,
                provider: activeProvider,
                message: `Error komunikasi AI: ${err?.message || 'Koneksi gagal'}`,
              });
              closeStream();
            } finally {
              clearSafetyTimer();
              if (!closed && !terminalSent && !abortCtrl.signal.aborted) {
                sendEvent('error', {
                  status: 'error',
                  httpStatus: 502,
                  provider: activeProvider,
                  message: `Koneksi streaming selesai tanpa respons akhir dari ${activeProviderLabel}.`,
                });
              }
              closeStream();
            }
          })();
        },
        cancel() {
          clearKeepAlive();
          clearSafetyTimer();
          abortCtrl.abort();
          req.signal?.removeEventListener('abort', onReqAbort);
        },
      });

      return new Response(stream, {
        status: 200,
        headers: {
          ...corsHeadersForRequest(req, 'text/event-stream; charset=utf-8'),
          'Cache-Control': 'no-cache, no-transform',
          'Content-Encoding': 'identity',
          'X-Accel-Buffering': 'no',
        },
      });
    }

    // Standard JSON mode (backward compatible)
    let liveResearch: LiveStrategyResearchResult | null = null;
    if (!skipLiveResearch && shouldRunLiveStrategyResearch(researchTarget)) {
      try {
        liveResearch = await fetchLiveStrategyReferences(researchTarget, symbol || undefined);
      } catch {
        liveResearch = null;
      }
    }

    const effectivePrompt =
      liveResearch && liveResearch.promptBlock
        ? `${prompt.trim()}\n\n${liveResearch.promptBlock}`
        : prompt.trim();

    const aiRes = await generateWithActiveAi(req, effectivePrompt, {
      env,
      ctx,
      preferredProvider: activeProvider,
      xemaruxModel: requestedXemaruxModelParam,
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

    const resLabel = aiRes.provider === 'zrouter' ? 'ZRouter' : 'XemaruX';
    const cleaned = cleanAiResponseText(aiRes.text) || aiRes.text.trim();
    if (isDegenerateAiResponse(cleaned)) {
      return errorResponse(`Respons ${resLabel} AI terlalu singkat. Silakan coba lagi.`, 502);
    }

    const okHeaders: Record<string, string> = aiRes.setCookieHeader
      ? { 'Set-Cookie': aiRes.setCookieHeader }
      : {};
    const liveResearchMeta = buildLiveResearchMeta(liveResearch);

    const payload: Record<string, unknown> = {
      status: true,
      engine: aiRes.provider,
      provider: aiRes.provider,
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
      ...(aiRes.provider === 'zrouter'
        ? {
            zrouterAccount: aiRes.zrouterAccount,
            ...(aiRes.sessionToken ? { zrouterSessionToken: aiRes.sessionToken } : {}),
          }
        : {
            xemaruxAccount: aiRes.xemaruxAccount,
            ...(aiRes.sessionToken ? { xemaruxSessionToken: aiRes.sessionToken } : {}),
          }),
      ...(liveResearchMeta ? { liveResearch: liveResearchMeta } : {}),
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
