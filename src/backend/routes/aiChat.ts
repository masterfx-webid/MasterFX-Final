import { errorResponse, corsHeadersForRequest } from '../utils';
import { Env } from '../types';
import { generateWithDeatcode } from './deatcode';
import { generateWithXemarux } from './xemarux';

export const AI_MODEL_READY_MESSAGE = 'Online';
export const AI_MODEL_UNREACHABLE_MESSAGE = 'Offline';

export type ActiveAiProvider = 'deatcode' | 'xemarux';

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

function hasSessionHint(req: Request, provider: ActiveAiProvider): boolean {
  const cookie = req.headers.get('cookie') || '';
  if (provider === 'deatcode') {
    const header = (req.headers.get('x-deatcode-session') || '').trim();
    return Boolean(header) || /\bmfx_dc_session=/.test(cookie);
  }
  const header = (req.headers.get('x-xemarux-session') || '').trim();
  return Boolean(header) || /\bmfx_xrx_session=/.test(cookie);
}

function resolvePreferredProvider(
  req: Request,
  explicit?: string
): ActiveAiProvider[] {
  const raw = (explicit || req.headers.get('x-masterfx-ai-provider') || '')
    .trim()
    .toLowerCase();
  if (raw === 'xemarux') return ['xemarux', 'deatcode'];
  if (raw === 'deatcode') return ['deatcode', 'xemarux'];
  // If no explicit provider header, prioritize whichever session cookie/header exists
  const hasXrx = hasSessionHint(req, 'xemarux');
  const hasDc = hasSessionHint(req, 'deatcode');
  if (hasXrx && !hasDc) return ['xemarux', 'deatcode'];
  return ['deatcode', 'xemarux'];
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
  deatcodeBalance?: unknown;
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
    deatcodeModel?: string;
    xemaruxModel?: string;
    allowProviderFallback?: boolean;
  } = {}
): Promise<ActiveAiResult> {
  const trimmedPrompt = (prompt || '').trim();
  if (!trimmedPrompt) {
    return {
      ok: false,
      provider: 'deatcode',
      status: 400,
      error: 'Parameter prompt diperlukan.',
    };
  }

  const order = resolvePreferredProvider(req, options.preferredProvider);
  const allowFallback = options.allowProviderFallback !== false;
  const candidates = allowFallback ? order : [order[0]];

  // Fast exit without any upstream call if neither provider has a session cookie or header
  const withHints = candidates.filter((p) => hasSessionHint(req, p));
  if (withHints.length === 0) {
    const primary = order[0];
    return {
      ok: false,
      provider: primary,
      status: 401,
      error: `Belum login ${primary === 'xemarux' ? 'XemaruX' : 'Deatcode'}. Buka Pengaturan AI lalu masukkan API key Anda.`,
    };
  }

  let lastFailure: ActiveAiFailure | null = null;

  for (const provider of withHints) {
    if (provider === 'deatcode') {
      const dcModel =
        (options.deatcodeModel || req.headers.get('x-deatcode-model') || '').trim();
      const dcRes = await generateWithDeatcode(req, trimmedPrompt, dcModel, { env: options.env });
      if (dcRes.ok) {
        return {
          ok: true,
          provider: 'deatcode',
          text: dcRes.text,
          model: dcRes.model,
          modelName: dcRes.modelName,
          elapsedMs: dcRes.elapsedMs,
          fallbackFrom: dcRes.fallbackFrom,
          promptTokens: dcRes.promptTokens,
          completionTokens: dcRes.completionTokens,
          sessionToken: dcRes.sessionToken,
          setCookieHeader: dcRes.setCookieHeader,
          deatcodeBalance: dcRes.balance,
        };
      }
      const fail = dcRes as { ok: false; status: number; error: string; setCookieHeader?: string };
      lastFailure = {
        ok: false,
        provider: 'deatcode',
        status: fail.status,
        error: fail.error,
        setCookieHeader: fail.setCookieHeader,
      };
      // Only fall back to another connected provider on auth/quota/unavailable errors
      if (!allowFallback || (fail.status !== 401 && fail.status !== 402 && fail.status < 500)) {
        break;
      }
    } else {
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
      lastFailure = {
        ok: false,
        provider: 'xemarux',
        status: fail.status,
        error: fail.error,
        setCookieHeader: fail.setCookieHeader,
      };
      if (!allowFallback || (fail.status !== 401 && fail.status !== 402 && fail.status < 500)) {
        break;
      }
    }
  }

  return (
    lastFailure || {
      ok: false,
      provider: order[0],
      status: 401,
      error: 'Belum ada AI yang terhubung. Silakan login di Pengaturan AI.',
    }
  );
}

export async function handleAiChat(req: Request, url: URL, env?: Env): Promise<Response> {
  try {
    let prompt = '';
    let symbol = '';
    let analysisType = '';
    let requestedAiProviderParam = '';
    let requestedDeatcodeModelParam = '';
    let requestedXemaruxModelParam = '';

    if (req.method === 'POST') {
      try {
        const body = await req.json();
        prompt = typeof body?.prompt === 'string' ? body.prompt : '';
        symbol = typeof body?.symbol === 'string' ? body.symbol : '';
        analysisType = typeof body?.analysisType === 'string' ? body.analysisType : '';
        requestedAiProviderParam =
          typeof body?.aiProvider === 'string' ? body.aiProvider.trim().toLowerCase() : '';
        requestedDeatcodeModelParam =
          typeof body?.deatcodeModel === 'string' ? body.deatcodeModel.trim() : '';
        requestedXemaruxModelParam =
          typeof body?.xemaruxModel === 'string' ? body.xemaruxModel.trim() : '';
      } catch {
        // Fallback to query params
      }
    }

    if (!prompt) {
      prompt = url.searchParams.get('prompt') || '';
      symbol = url.searchParams.get('symbol') || symbol;
      analysisType = url.searchParams.get('analysisType') || analysisType;
    }

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
      return errorResponse('Parameter prompt diperlukan', 400);
    }

    const explicitProvider =
      requestedAiProviderParam ||
      (req.headers.get('x-masterfx-ai-provider') || '').trim().toLowerCase();

    const aiRes = await generateWithActiveAi(req, prompt.trim(), {
      env,
      preferredProvider:
        explicitProvider === 'deatcode' || explicitProvider === 'xemarux'
          ? explicitProvider
          : undefined,
      deatcodeModel: requestedDeatcodeModelParam,
      xemaruxModel: requestedXemaruxModelParam,
      // Honor explicit chat provider selection strictly when user asks directly; allow fallback for auxiliary menus
      allowProviderFallback:
        analysisType === 'mindmap' || analysisType === 'macro_catalyst' || !explicitProvider,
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
      const label = aiRes.provider === 'xemarux' ? 'XemaruX' : 'Deatcode';
      return errorResponse(`Respons ${label} AI terlalu singkat. Silakan coba lagi.`, 502);
    }

    const okHeaders: Record<string, string> = aiRes.setCookieHeader
      ? { 'Set-Cookie': aiRes.setCookieHeader }
      : {};

    const payload: Record<string, unknown> = {
      status: true,
      engine: aiRes.provider,
      provider: aiRes.provider,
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
    };

    if (aiRes.provider === 'deatcode') {
      payload.deatcodeBalance = aiRes.deatcodeBalance;
      if (aiRes.sessionToken) payload.deatcodeSessionToken = aiRes.sessionToken;
    } else {
      payload.xemaruxAccount = aiRes.xemaruxAccount;
      if (aiRes.sessionToken) payload.xemaruxSessionToken = aiRes.sessionToken;
    }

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
