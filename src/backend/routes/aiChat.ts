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

export async function handleAiChat(req: Request, url: URL, env?: Env): Promise<Response> {
  try {
    let prompt = '';
    let symbol = '';
    let analysisType = '';
    let requestedXemaruxModelParam = '';
    let wantStream = (req.headers.get('accept') || '').toLowerCase().includes('text/event-stream');

    if (req.method === 'POST') {
      try {
        const body = await req.json();
        prompt = typeof body?.prompt === 'string' ? body.prompt : '';
        symbol = typeof body?.symbol === 'string' ? body.symbol : '';
        analysisType = typeof body?.analysisType === 'string' ? body.analysisType : '';
        requestedXemaruxModelParam =
          typeof body?.xemaruxModel === 'string' ? body.xemaruxModel.trim() : '';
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

    // End-to-end SSE streaming mode: sends initial bytes immediately (<50ms) and keepalive pings
    // so reverse proxies never drop long-running generations with HTTP 503.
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

      const xrxModel = (
        requestedXemaruxModelParam ||
        req.headers.get('x-xemarux-model') ||
        ''
      ).trim();
      const trimmedPrompt = prompt.trim();
      const encoder = new TextEncoder();

      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          let closed = false;
          const sendRaw = (raw: string) => {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode(raw));
            } catch {
              closed = true;
            }
          };
          const sendEvent = (obj: Record<string, unknown>) => {
            sendRaw(`data: ${JSON.stringify(obj)}\n\n`);
          };
          const closeStream = () => {
            if (closed) return;
            closed = true;
            try {
              controller.close();
            } catch {
              // already closed
            }
          };

          // Flush immediate byte so Cloud Run / Cloudflare proxy never times out waiting for TTFB
          sendEvent({ type: 'start', provider: 'xemarux', model: xrxModel || undefined });

          // Keepalive comment every 5s while waiting on upstream model thinking/first token
          const pingTimer = setInterval(() => {
            sendRaw(': ping\n\n');
          }, 5000);

          try {
            const aiRes = await streamWithXemarux(req, trimmedPrompt, xrxModel, {
              env,
              onMeta: (info) => {
                sendEvent({
                  type: 'model',
                  model: info.model,
                  modelName: info.modelName,
                  ...(info.fallbackFrom ? { fallbackFrom: info.fallbackFrom } : {}),
                });
              },
              onReasoningDelta: (delta) => {
                if (delta) sendEvent({ type: 'reasoning', delta });
              },
              onTextDelta: (delta) => {
                if (delta) sendEvent({ type: 'delta', delta });
              },
            });

            if (!aiRes.ok) {
              const fail = aiRes as { ok: false; status: number; error: string };
              sendEvent({
                type: 'error',
                provider: 'xemarux',
                status: fail.status,
                message: fail.error,
              });
              return;
            }

            const cleaned = cleanAiResponseText(aiRes.text) || aiRes.text.trim();
            if (isDegenerateAiResponse(cleaned)) {
              sendEvent({
                type: 'error',
                provider: 'xemarux',
                status: 502,
                message: 'Respons XemaruX AI terlalu singkat. Silakan coba lagi.',
              });
              return;
            }

            sendEvent({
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
            sendEvent({
              type: 'error',
              provider: 'xemarux',
              status: 500,
              message: `Error komunikasi AI: ${err?.message || 'Koneksi gagal'}`,
            });
          } finally {
            clearInterval(pingTimer);
            closeStream();
          }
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
