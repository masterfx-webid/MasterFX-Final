import type { Env } from '../types';
import { corsHeadersForRequest } from '../utils';
import {
  getAuthenticatedUserDetailed,
  isTrustedMutationRequest,
} from '../services/authService';
import {
  DEFAULT_AGENT_PORT,
  validatePublicTargetHost,
  vpsAgentHttpRequest,
  vpsAgentStreamRequest,
} from './vps';
import {
  getVpsLlmModelById,
  VPS_LLM_MODEL_CATALOG,
  type VpsLlmChatMessage,
} from '../../types/vpsLlm';

interface ResolvedVpsTarget {
  ok: true;
  host: string;
  port: number;
  agentToken: string;
}

interface ResolvedVpsError {
  ok: false;
  status: number;
  error: string;
}

function makeCorsJson(req: Request, payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: new Headers(
      corsHeadersForRequest(req, 'application/json; charset=utf-8', {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      })
    ),
  });
}

function extractVpsLlmErrorMessage(parsed: any, fallback: string): string {
  const candidate = parsed?.error;
  let raw = '';
  if (typeof candidate === 'string') {
    raw = candidate.trim();
  } else if (candidate && typeof candidate === 'object') {
    if (typeof candidate.message === 'string') raw = candidate.message.trim();
    else if (typeof candidate.detail === 'string') raw = candidate.detail.trim();
    else if (typeof candidate.type === 'string') raw = candidate.type.trim();
  }
  if (!raw && typeof parsed?.message === 'string') raw = parsed.message.trim();
  if (!raw && typeof parsed?.detail === 'string') raw = parsed.detail.trim();

  if (
    candidate?.type === 'exceed_context_size_error' ||
    /exceeds the available context size/i.test(raw)
  ) {
    return 'Pertanyaan terlalu panjang untuk kapasitas konteks LLM lokal VPS saat ini. Kirim pertanyaan yang lebih singkat.';
  }
  return raw || fallback;
}

async function requireAuthAndMutationCheck(
  req: Request,
  env: Env | undefined,
  isMutation: boolean
): Promise<{ ok: true; userId: string } | { ok: false; response: Response }> {
  const { auth, transientError } = await getAuthenticatedUserDetailed(req, env);
  if (transientError) {
    return {
      ok: false,
      response: makeCorsJson(
        req,
        {
          ok: false,
          success: false,
          error: 'Layanan autentikasi sedang sibuk. Silakan coba lagi sebentar.',
        },
        503
      ),
    };
  }
  if (!auth?.user?.id) {
    return {
      ok: false,
      response: makeCorsJson(
        req,
        {
          ok: false,
          success: false,
          error: 'Silakan login ke akun MasterFX Anda untuk mengakses LLM Lokal VPS pribadi.',
        },
        401
      ),
    };
  }
  if (isMutation && !isTrustedMutationRequest(req, auth.source)) {
    return {
      ok: false,
      response: makeCorsJson(
        req,
        {
          ok: false,
          success: false,
          error: 'Permintaan tidak diizinkan (origin tidak tepercaya).',
        },
        403
      ),
    };
  }
  return { ok: true, userId: auth.user.id };
}

async function resolveUserVpsTarget(
  req: Request,
  bodyObj: Record<string, any> | null
): Promise<ResolvedVpsTarget | ResolvedVpsError> {
  const profileObj =
    bodyObj?.vpsProfile && typeof bodyObj.vpsProfile === 'object' ? bodyObj.vpsProfile : null;

  const rawHost = String(
    bodyObj?.host ?? profileObj?.host ?? req.headers.get('x-vps-host') ?? ''
  ).trim();
  const rawPort =
    bodyObj?.agentPort ??
    profileObj?.agentPort ??
    req.headers.get('x-vps-port') ??
    DEFAULT_AGENT_PORT;
  const rawToken = String(
    bodyObj?.agentToken ?? profileObj?.agentToken ?? req.headers.get('x-vps-token') ?? ''
  ).trim();

  if (!rawHost) {
    return {
      ok: false,
      status: 400,
      error: 'Belum ada VPS Linux aktif yang terhubung. Hubungkan VPS terlebih dahulu di menu Kelola Server VPS.',
    };
  }

  const hostCheck = await validatePublicTargetHost(rawHost);
  if (!hostCheck.ok) {
    return {
      ok: false,
      status: 400,
      error: hostCheck.error || 'Alamat VPS tidak valid.',
    };
  }

  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    return {
      ok: false,
      status: 400,
      error: 'Port Agen VPS tidak valid.',
    };
  }

  if (!rawToken || rawToken.length < 16) {
    return {
      ok: false,
      status: 400,
      error: 'Token Agen VPS tidak valid atau belum tersedia.',
    };
  }

  return {
    ok: true,
    host: hostCheck.host,
    port,
    agentToken: rawToken,
  };
}

function buildWorkerUpgradeResponse(req: Request): Response {
  return makeCorsJson(
    req,
    {
      ok: false,
      success: false,
      needsWorkerUpdate: true,
      error:
        'Worker VPS Anda masih versi lama dan belum mendukung LLM Lokal (llama.cpp). Buka menu Kelola Server VPS lalu hubungkan ulang VPS via SSH untuk memperbarui worker otomatis.',
    },
    426
  );
}

async function readJsonBodySafe(req: Request): Promise<Record<string, any>> {
  try {
    const raw = await req.text();
    if (!raw.trim()) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function proxyLlmControl(params: {
  req: Request;
  env?: Env;
  targetPath: string;
  method: 'GET' | 'POST';
  isMutation: boolean;
  timeoutMs?: number;
  sanitizePayload?: (body: Record<string, any>, userId: string) => { ok: true; payload: Record<string, any> } | { ok: false; status: number; error: string };
}): Promise<Response> {
  const authCheck = await requireAuthAndMutationCheck(params.req, params.env, params.isMutation);
  if (!authCheck.ok) return (authCheck as { ok: false; response: Response }).response;
  const userId = authCheck.userId;

  const bodyObj = params.method === 'POST' ? await readJsonBodySafe(params.req) : null;
  const target = await resolveUserVpsTarget(params.req, bodyObj);
  if (!target.ok) {
    const fail = target as ResolvedVpsError;
    return makeCorsJson(params.req, { ok: false, success: false, error: fail.error }, fail.status);
  }

  let forwardBody: string | undefined;
  if (params.method === 'POST') {
    const baseBody = bodyObj || {};
    if (params.sanitizePayload) {
      const checked = params.sanitizePayload(baseBody, userId);
      if (!checked.ok) {
        const fail = checked as { ok: false; status: number; error: string };
        return makeCorsJson(params.req, { ok: false, success: false, error: fail.error }, fail.status);
      }
      forwardBody = JSON.stringify(checked.payload);
    } else {
      forwardBody = JSON.stringify({ userId });
    }
  }

  const forwardPath = `${params.targetPath}?userId=${encodeURIComponent(userId)}`;

  try {
    const res = await vpsAgentHttpRequest({
      host: target.host,
      port: target.port,
      path: forwardPath,
      method: params.method,
      agentToken: target.agentToken,
      body: forwardBody,
      timeoutMs: params.timeoutMs ?? 20_000,
    });

    if (res.status === 404) {
      return buildWorkerUpgradeResponse(params.req);
    }

    let parsed: any = null;
    try {
      parsed = JSON.parse(res.text);
    } catch {
      parsed = null;
    }

    if (!res.ok) {
      return makeCorsJson(
        params.req,
        {
          ok: false,
          success: false,
          error: extractVpsLlmErrorMessage(
            parsed,
            res.status === 401
              ? 'Token Agen VPS tidak cocok.'
              : res.status === 403
                ? 'Akses ke layanan LLM VPS ditolak.'
                : `VPS merespons status ${res.status}.`
          ),
        },
        res.status
      );
    }

    return makeCorsJson(params.req, parsed ?? { ok: true }, res.status || 200);
  } catch (err: any) {
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    return makeCorsJson(
      params.req,
      {
        ok: false,
        success: false,
        error: isTimeout
          ? 'Koneksi ke agen VPS timeout. Pastikan VPS aktif dan online.'
          : 'Tidak dapat menghubungi agen VPS Anda. Pastikan layanan VPS berjalan.',
      },
      isTimeout ? 504 : 502
    );
  }
}

export async function handleVpsLlmModels(req: Request, _env?: Env): Promise<Response> {
  return makeCorsJson(req, {
    ok: true,
    models: VPS_LLM_MODEL_CATALOG,
  });
}

export async function handleVpsLlmStatus(req: Request, env?: Env): Promise<Response> {
  return proxyLlmControl({
    req,
    env,
    targetPath: '/api/vps/llm/status',
    method: 'GET',
    isMutation: false,
    timeoutMs: 12_000,
  });
}

export async function handleVpsLlmInstall(req: Request, env?: Env): Promise<Response> {
  return proxyLlmControl({
    req,
    env,
    targetPath: '/api/vps/llm/install',
    method: 'POST',
    isMutation: true,
    timeoutMs: 20_000,
    sanitizePayload: (body, userId) => {
      const requestedModel = typeof body.modelId === 'string' ? body.modelId.trim() : '';
      if (requestedModel && !getVpsLlmModelById(requestedModel)) {
        return {
          ok: false,
          status: 400,
          error: 'ID model GGUF tidak valid atau tidak tersedia di katalog resmi.',
        };
      }
      return {
        ok: true,
        payload: {
          userId,
          ...(requestedModel ? { modelId: requestedModel } : {}),
          autoStart: body.autoStart !== false,
        },
      };
    },
  });
}

export async function handleVpsLlmStart(req: Request, env?: Env): Promise<Response> {
  return proxyLlmControl({
    req,
    env,
    targetPath: '/api/vps/llm/start',
    method: 'POST',
    isMutation: true,
    timeoutMs: 90_000,
  });
}

export async function handleVpsLlmStop(req: Request, env?: Env): Promise<Response> {
  return proxyLlmControl({
    req,
    env,
    targetPath: '/api/vps/llm/stop',
    method: 'POST',
    isMutation: true,
    timeoutMs: 25_000,
  });
}

export async function handleVpsLlmRestart(req: Request, env?: Env): Promise<Response> {
  return proxyLlmControl({
    req,
    env,
    targetPath: '/api/vps/llm/restart',
    method: 'POST',
    isMutation: true,
    timeoutMs: 90_000,
  });
}

export async function handleVpsLlmSelectModel(req: Request, env?: Env): Promise<Response> {
  return proxyLlmControl({
    req,
    env,
    targetPath: '/api/vps/llm/select-model',
    method: 'POST',
    isMutation: true,
    timeoutMs: 90_000,
    sanitizePayload: (body, userId) => {
      const modelId = typeof body.modelId === 'string' ? body.modelId.trim() : '';
      if (!modelId || !getVpsLlmModelById(modelId)) {
        return {
          ok: false,
          status: 400,
          error: 'Model tidak valid atau tidak ada di katalog resmi.',
        };
      }
      return {
        ok: true,
        payload: {
          userId,
          modelId,
          autoInstall: body.autoInstall !== false,
          autoRestart: body.autoRestart !== false,
        },
      };
    },
  });
}

/**
 * Shared authenticated OpenAI-compatible chat/streaming helper.
 * Used both by POST /api/vps/llm/chat and by /api/prexzy/ask when aiProvider === 'vps'.
 */
export async function executeVpsLlmChat(params: {
  req: Request;
  env?: Env;
  bodyObj?: Record<string, any> | null;
  messages?: VpsLlmChatMessage[];
  prompt?: string;
  stream?: boolean;
  temperature?: number;
  maxTokens?: number;
}): Promise<Response> {
  const authCheck = await requireAuthAndMutationCheck(params.req, params.env, true);
  if (!authCheck.ok) return (authCheck as { ok: false; response: Response }).response;
  const userId = authCheck.userId;

  const body = params.bodyObj ?? (await readJsonBodySafe(params.req));
  const target = await resolveUserVpsTarget(params.req, body);
  if (!target.ok) {
    const fail = target as ResolvedVpsError;
    return makeCorsJson(params.req, { ok: false, success: false, error: fail.error }, fail.status);
  }

  const stream =
    params.stream !== undefined
      ? Boolean(params.stream)
      : Boolean(body.stream) || (params.req.headers.get('accept') || '').includes('text/event-stream');

  const rawMessages: VpsLlmChatMessage[] =
    Array.isArray(params.messages) && params.messages.length > 0
      ? params.messages
      : Array.isArray(body.messages) && body.messages.length > 0
        ? body.messages
        : [];

  const sanitizedMessages: VpsLlmChatMessage[] = rawMessages
    .filter(
      (m) =>
        m &&
        (m.role === 'system' || m.role === 'user' || m.role === 'assistant') &&
        typeof m.content === 'string' &&
        m.content.trim().length > 0
    )
    .slice(-16)
    .map((m) => ({
      role: m.role,
      content: m.content.slice(0, 12_000),
    }));

  const promptText = String(params.prompt ?? body.prompt ?? '').trim();
  if (sanitizedMessages.length === 0 && promptText) {
    sanitizedMessages.push({
      role: 'user',
      content: promptText.slice(0, 12_000),
    });
  }

  if (sanitizedMessages.length === 0) {
    return makeCorsJson(
      params.req,
      { ok: false, success: false, error: 'Parameter messages atau prompt wajib diisi.' },
      400
    );
  }

  const temperature =
    typeof params.temperature === 'number'
      ? params.temperature
      : typeof body.temperature === 'number' && Number.isFinite(body.temperature)
        ? Math.max(0, Math.min(1.5, body.temperature))
        : 0.5;
  const maxTokens =
    typeof params.maxTokens === 'number'
      ? params.maxTokens
      : typeof body.max_tokens === 'number' && Number.isFinite(body.max_tokens)
        ? Math.max(64, Math.min(2048, Math.round(body.max_tokens)))
        : 768;

  const forwardPath = `/api/vps/llm/chat/completions?userId=${encodeURIComponent(userId)}`;

  try {
    const upstream = await vpsAgentStreamRequest({
      host: target.host,
      port: target.port,
      path: forwardPath,
      method: 'POST',
      agentToken: target.agentToken,
      accept: stream ? 'text/event-stream' : 'application/json',
      stream,
      timeoutMs: 120_000,
      body: JSON.stringify({
        userId,
        messages: sanitizedMessages,
        stream,
        temperature,
        max_tokens: maxTokens,
      }),
      signal: params.req.signal,
    });

    if (upstream.status === 404) {
      return buildWorkerUpgradeResponse(params.req);
    }

    if (!upstream.ok) {
      const errText = upstream.text || '';
      let parsed: any = null;
      try {
        parsed = JSON.parse(errText);
      } catch {
        parsed = null;
      }
      return makeCorsJson(
        params.req,
        {
          ok: false,
          success: false,
          error: extractVpsLlmErrorMessage(
            parsed,
            upstream.status === 401
              ? 'Token Agen VPS tidak cocok.'
              : upstream.status === 403
                ? 'Akses ke LLM Lokal VPS ditolak. Pastikan akun MasterFX sesuai dengan pemilik VPS.'
                : upstream.status === 503
                  ? 'LLM Lokal di VPS sedang tidak aktif. Buka Pengaturan AI > LLM VPS lalu klik Start.'
                  : `Gagal memanggil LLM VPS (HTTP ${upstream.status}).`
          ),
        },
        upstream.status
      );
    }

    if (stream && upstream.body) {
      return new Response(upstream.body, {
        status: 200,
        headers: new Headers(
          corsHeadersForRequest(params.req, 'text/event-stream; charset=utf-8', {
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
            'X-Accel-Buffering': 'no',
          })
        ),
      });
    }

    const rawJson = upstream.text || '';
    let parsed: any = null;
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      parsed = null;
    }

    const textContent =
      parsed?.choices?.[0]?.message?.content ||
      parsed?.response ||
      '';

    return makeCorsJson(params.req, {
      status: true,
      ok: true,
      engine: 'vps',
      provider: 'vps',
      model: parsed?.model || 'local-llm',
      service: `Mentor Trading MasterFX (LLM VPS · ${parsed?.model || 'lokal'})`,
      response: String(textContent || '').trim(),
      choices: parsed?.choices,
      usage: parsed?.usage,
      timestamp: new Date().toISOString(),
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return makeCorsJson(params.req, { ok: false, error: 'Permintaan dibatalkan.' }, 499);
    }
    if (err?.name === 'TimeoutError') {
      return makeCorsJson(
        params.req,
        {
          ok: false,
          success: false,
          error: 'Waktu inferensi LLM lokal di VPS habis (timeout). Coba pertanyaan yang lebih singkat.',
        },
        504
      );
    }
    return makeCorsJson(
      params.req,
      {
        ok: false,
        success: false,
        error: 'Gagal terhubung ke agen VPS untuk inferensi LLM lokal.',
      },
      502
    );
  }
}

export async function handleVpsLlmChat(req: Request, env?: Env): Promise<Response> {
  return executeVpsLlmChat({ req, env });
}
