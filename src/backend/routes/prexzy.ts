import { jsonResponse, errorResponse } from '../utils';
import { Env } from '../types';
import {
  resolveAiSessionFromRequest,
  executeDeatcodeCompletion,
  fetchDeatcodeModelsCatalog,
  fetchDeatcodeKredit,
  sealAiSession,
  buildAiSessionCookieHeader,
  buildAuthenticatedHeaders,
  AiEngineType,
  MASTERFX_DEFAULT_MODEL,
  normalizeMasterfxModelId,
} from './aiConfig';

/**
 * In-memory cache for recent AI responses to prevent duplicate calls and timeouts
 */
interface AiCacheEntry {
  response: string;
  model: string;
  modelName: string;
  engine: AiEngineType;
  provider: string;
  timestamp: number;
}
const aiResponseCache = new Map<string, AiCacheEntry>();
const CACHE_TTL_MS = 20 * 1000; // 20 seconds short debounce
const endpointCooldownUntil = new Map<string, number>();
const ENDPOINT_COOLDOWN_MS = 45 * 1000;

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

export async function handlePrexzyAi(req: Request, url: URL, env?: Env): Promise<Response> {
  try {
    let prompt = '';
    let symbol = '';
    let analysisType = '';
    let userMessage = '';
    let requestedEngineParam = '';
    let requestedModelParam = '';
    let requestedMasterfxModelParam = '';

    if (req.method === 'POST') {
      try {
        const body = await req.json();
        prompt = body.prompt || '';
        symbol = body.symbol || '';
        analysisType = body.analysisType || '';
        userMessage = (body.userMessage || body.message || body.query || '').trim();
        requestedEngineParam = typeof body.engine === 'string' ? body.engine.trim() : '';
        requestedModelParam = typeof body.model === 'string' ? body.model.trim() : '';
        requestedMasterfxModelParam =
          typeof body.masterfxModel === 'string' ? body.masterfxModel.trim() : '';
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

    const aiSession = await resolveAiSessionFromRequest(req, env);
    const engineHeader = (req.headers.get('x-ai-engine-preference') || requestedEngineParam || '').trim().toLowerCase();
    const selectedMasterfxModel = normalizeMasterfxModelId(
      requestedMasterfxModelParam ||
        req.headers.get('x-masterfx-model') ||
        aiSession?.masterfxModel ||
        MASTERFX_DEFAULT_MODEL
    );

    const useDeatcode = Boolean(
      aiSession?.apiKey &&
      (engineHeader === 'deatcode' || (engineHeader !== 'masterfx' && aiSession.activeEngine === 'deatcode'))
    );
    const activeEngine: AiEngineType = useDeatcode ? 'deatcode' : 'masterfx';
    const activeModel =
      useDeatcode && requestedModelParam
        ? requestedModelParam
        : useDeatcode
        ? aiSession?.selectedModel || 'gemini-4-hydrogen'
        : selectedMasterfxModel;

    const trimmedPrompt = prompt.trim();
    const queryKey = userMessage
      ? `msg_${userMessage.toLowerCase().replace(/\s+/g, '_').slice(0, 60)}`
      : 'prompt';
    const cacheKey = `${activeEngine}:${activeModel}:${symbol || 'GLOBAL'}:${queryKey}:${hashString(trimmedPrompt)}`;

    // Check cache
    const cached = aiResponseCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
      return jsonResponse(
        {
          status: true,
          engine: cached.engine,
          provider: cached.provider,
          service:
            cached.engine === 'deatcode'
              ? `DeatCode AI (${cached.model})`
              : `Mentor Trading MasterFX (${cached.modelName})`,
          model: cached.model,
          modelName: cached.modelName,
          localUsage: aiSession?.localUsage,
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

    // =========================================================================
    // ENGINE A: DeatCode AI Gateway (https://console.deatcode.com)
    // =========================================================================
    if (useDeatcode && aiSession) {
      const sessionForCall = requestedModelParam
        ? { ...aiSession, selectedModel: requestedModelParam }
        : aiSession;

      const dcResult = await executeDeatcodeCompletion({
        session: sessionForCall,
        prompt: trimmedPrompt,
        timeoutMs: 25000,
        signal: req.signal,
      });

      if (!dcResult.ok || !dcResult.text) {
        const errHeaders = buildAuthenticatedHeaders(req, url);
        return new Response(
          JSON.stringify({
            status: 'error',
            engine: 'deatcode',
            message: dcResult.error || 'Gagal mendapatkan respon dari DeatCode AI Gateway.',
          }),
          { status: dcResult.status || 502, headers: errHeaders }
        );
      }

      aiResponseCache.set(cacheKey, {
        response: dcResult.text,
        model: dcResult.model,
        modelName: dcResult.model,
        engine: 'deatcode',
        provider: 'deatcode',
        timestamp: Date.now(),
      });

      const existingByModel = Array.isArray(aiSession.localUsage?.byModel)
        ? [...aiSession.localUsage.byModel]
        : [];
      const mIdx = existingByModel.findIndex((m) => m.model === dcResult.model);
      const addPrompt = dcResult.usage?.prompt_tokens || 0;
      const addComp = dcResult.usage?.completion_tokens || 0;
      const addTotal = dcResult.usage?.total_tokens || addPrompt + addComp;
      if (mIdx >= 0) {
        existingByModel[mIdx] = {
          model: dcResult.model,
          requests: existingByModel[mIdx].requests + 1,
          promptTokens: existingByModel[mIdx].promptTokens + addPrompt,
          completionTokens: existingByModel[mIdx].completionTokens + addComp,
          totalTokens: existingByModel[mIdx].totalTokens + addTotal,
        };
      } else {
        existingByModel.unshift({
          model: dcResult.model,
          requests: 1,
          promptTokens: addPrompt,
          completionTokens: addComp,
          totalTokens: addTotal,
        });
      }

      // Calculate exact DeatCode USD cost from live /api/models pricing + refresh live /v1/kredit
      const [catalog, kreditRes] = await Promise.all([
        fetchDeatcodeModelsCatalog(false),
        aiSession.apiKey
          ? fetchDeatcodeKredit(aiSession.apiKey, aiSession.gatewayUrl).catch(() => null)
          : Promise.resolve(null),
      ]);
      const modelMeta =
        catalog.models.find((m) => m.id === sessionForCall.selectedModel) ||
        catalog.models.find((m) => m.id === dcResult.model);
      const costUsd = modelMeta?.free
        ? 0
        : ((Number(modelMeta?.price_input) || 0.34) * addPrompt +
            (Number(modelMeta?.price_output) || 46.08) * addComp) /
          1_000_000;

      const updatedKredit = kreditRes && kreditRes.ok && kreditRes.kredit ? kreditRes.kredit : aiSession.kredit;

      const updatedUsage = {
        requests: (aiSession.localUsage?.requests || 0) + 1,
        promptTokens: (aiSession.localUsage?.promptTokens || 0) + addPrompt,
        completionTokens: (aiSession.localUsage?.completionTokens || 0) + addComp,
        totalTokens: (aiSession.localUsage?.totalTokens || 0) + addTotal,
        lastUsedAt: Date.now(),
        byModel: existingByModel.slice(0, 20),
      };
      const updatedSession = {
        ...aiSession,
        selectedModel: sessionForCall.selectedModel,
        ...(updatedKredit
          ? { kredit: updatedKredit, lowBalanceWarning: updatedKredit.balanceUsd <= 0 }
          : {}),
        localUsage: updatedUsage,
      };
      const nextSealed = await sealAiSession(updatedSession, env);
      const authHeaders = buildAuthenticatedHeaders(req, url);
      authHeaders.append('Set-Cookie', buildAiSessionCookieHeader(nextSealed, req, url));

      return new Response(
        JSON.stringify({
          status: true,
          engine: 'deatcode',
          provider: 'deatcode',
          service: `DeatCode AI (${dcResult.model})`,
          model: sessionForCall.selectedModel,
          resolvedModel: dcResult.model,
          costUsd,
          usage: dcResult.usage,
          kredit: updatedKredit || null,
          localUsage: updatedUsage,
          sessionToken: nextSealed,
          response: cleanAiResponseText(dcResult.text),
          symbol,
          analysisType,
          timestamp: new Date().toISOString(),
        }),
        { status: 200, headers: authHeaders }
      );
    }

    // =========================================================================
    // ENGINE B: MasterFX Default AI (Verified multi-model pool, Workers-ready)
    // =========================================================================
    interface MasterfxCatalogEntry {
      id: string;
      name: string;
      baseUrl: string;
      supportsGet: boolean;
    }

    const masterfxCatalog: MasterfxCatalogEntry[] = [
      {
        id: 'gemini',
        name: 'Google Gemini',
        baseUrl: 'https://prexzyapis.com/ai/gemini',
        supportsGet: false,
      },
      {
        id: 'chatpro',
        name: 'Swift AI Chat',
        baseUrl: 'https://prexzyapis.com/ai/chatpro',
        supportsGet: true,
      },
      {
        id: 'powerbrain',
        name: 'PowerBrain AI',
        baseUrl: 'https://prexzyapis.com/ai/powerbrain',
        supportsGet: true,
      },
      {
        id: 'aiw3',
        name: 'AIW3 Chat',
        baseUrl: 'https://prexzyapis.com/ai/aiw3',
        supportsGet: true,
      },
      {
        id: 'concise',
        name: 'Concise AI',
        baseUrl: 'https://prexzyapis.com/ai/concise',
        supportsGet: false,
      },
      {
        id: 'openindex',
        name: 'OpenIndex AI',
        baseUrl: 'https://prexzyapis.com/ai/openindex',
        supportsGet: true,
      },
      {
        id: 'ark',
        name: 'Ark AI',
        baseUrl: 'https://prexzyapis.com/ai/ark',
        supportsGet: true,
      },
      {
        id: 'ai-seek',
        name: 'AI Seek',
        baseUrl: 'https://prexzyapis.com/ai/ai-seek',
        supportsGet: true,
      },
    ];

    const preferredEp =
      masterfxCatalog.find((c) => c.id === selectedMasterfxModel) || masterfxCatalog[0];
    const backupOrder = ['chatpro', 'powerbrain', 'ark', 'openindex', 'concise', 'ai-seek', 'gemini', 'aiw3'];
    const orderedBackups = backupOrder
      .filter((id) => id !== preferredEp.id)
      .map((id) => masterfxCatalog.find((c) => c.id === id))
      .filter((c): c is MasterfxCatalogEntry => Boolean(c));

    interface MasterfxAttempt {
      ep: MasterfxCatalogEntry;
      method: 'POST' | 'GET';
      timeoutMs: number;
    }

    const nowMs = Date.now();
    const isPreferredCoolingDown = (endpointCooldownUntil.get(preferredEp.id) || 0) > nowMs;

    const attempts: MasterfxAttempt[] = [];
    if (!isPreferredCoolingDown) {
      attempts.push({
        ep: preferredEp,
        method: 'POST',
        timeoutMs: preferredEp.id === 'gemini' ? 9000 : 10000,
      });
      if (preferredEp.supportsGet) {
        attempts.push({
          ep: preferredEp,
          method: 'GET',
          timeoutMs: 8000,
        });
      }
    }
    for (const backup of orderedBackups) {
      if ((endpointCooldownUntil.get(backup.id) || 0) > nowMs) continue;
      attempts.push({
        ep: backup,
        method: 'POST',
        timeoutMs: 8500,
      });
    }
    // Always keep preferredEp as final last-resort retry even if cooling down
    if (isPreferredCoolingDown) {
      attempts.push({
        ep: preferredEp,
        method: 'POST',
        timeoutMs: 8000,
      });
    }

    const invalidResponseRegex =
      /rate\s*limit|too\s*many\s*requests|quota\s*exceeded|ip\s*limit|ip\s*blocked|bad\s*gateway|502\s*bad\s*gateway|daily\s*usage\s*limit|tidak\s*dapat\s*memberikan\s*analisis\s*pasar\s*keuangan|belum\s*memiliki\s*data\s*harga\s*real-time|tidak\s*memiliki\s*data\s*harga\s*real-time|tidak\s*memberikan\s*sinyal\s*entry\s*otomatis|\bAIW3claw\b/i;
    const requestStartedAt = Date.now();
    const TOTAL_BUDGET_MS = 24000;

    for (const attempt of attempts) {
      if (req.signal?.aborted) {
        return errorResponse('Permintaan dibatalkan oleh klien', 499);
      }

      const remainingBudget = TOTAL_BUDGET_MS - (Date.now() - requestStartedAt);
      if (remainingBudget < 2000) {
        break;
      }

      const effectiveTimeout = Math.min(attempt.timeoutMs, remainingBudget);
      let successText: string | null = null;

      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), effectiveTimeout);

        const abortHandler = () => controller.abort();
        req.signal?.addEventListener('abort', abortHandler, { once: true });

        const fittedPrompt = fitPromptForEndpoint(trimmedPrompt, attempt.ep.id, attempt.method);
        const targetUrl =
          attempt.method === 'GET'
            ? `${attempt.ep.baseUrl}?prompt=${encodeURIComponent(fittedPrompt)}`
            : attempt.ep.baseUrl;

        const resp = await fetch(targetUrl, {
          method: attempt.method,
          headers:
            attempt.method === 'POST'
              ? {
                  'Content-Type': 'application/json',
                  Accept: 'application/json',
                }
              : {
                  Accept: 'application/json',
                },
          body: attempt.method === 'POST' ? JSON.stringify({ prompt: fittedPrompt }) : undefined,
          signal: controller.signal,
        });

        clearTimeout(timeoutId);
        req.signal?.removeEventListener('abort', abortHandler);

        if (resp.status >= 500) {
          endpointCooldownUntil.set(attempt.ep.id, Date.now() + ENDPOINT_COOLDOWN_MS);
        }

        if (resp.ok) {
          const rawBody = await resp.text();
          if (!invalidResponseRegex.test(rawBody)) {
            try {
              const data = JSON.parse(rawBody);
              if (data?.status === false) {
                if (Number(data?.statusCode) >= 500) {
                  endpointCooldownUntil.set(attempt.ep.id, Date.now() + ENDPOINT_COOLDOWN_MS);
                }
                continue;
              }
              let text =
                data?.response ||
                data?.result ||
                data?.reply ||
                data?.answer ||
                (Array.isArray(data?.chunks) ? data.chunks.join('') : '') ||
                (typeof data?.data === 'string' ? data.data : '');
              if (attempt.ep.id === 'aiw3' && typeof text === 'string' && text.includes('\n---\n')) {
                text = text.split('\n---\n').slice(1).join('\n').trim();
              }
              if (
                text &&
                typeof text === 'string' &&
                text.trim().length > 0 &&
                !invalidResponseRegex.test(text) &&
                !text.includes('<html') &&
                !text.includes('<!DOCTYPE')
              ) {
                endpointCooldownUntil.delete(attempt.ep.id);
                successText = text;
              }
            } catch {
              if (
                rawBody &&
                rawBody.trim().length > 10 &&
                !rawBody.includes('<html') &&
                !rawBody.includes('<!DOCTYPE')
              ) {
                successText = rawBody;
              }
            }
          }
        }
      } catch {
        if (req.signal?.aborted) {
          return errorResponse('Permintaan dibatalkan oleh klien', 499);
        }
      }

      if (successText && typeof successText === 'string' && successText.trim().length > 0) {
        aiResponseCache.set(cacheKey, {
          response: successText,
          model: attempt.ep.id,
          modelName: attempt.ep.name,
          engine: 'masterfx',
          provider: 'masterfx',
          timestamp: Date.now(),
        });

        return jsonResponse(
          {
            status: true,
            engine: 'masterfx',
            provider: 'masterfx',
            service: `Mentor Trading MasterFX (${attempt.ep.name})`,
            model: attempt.ep.id,
            modelName: attempt.ep.name,
            response: cleanAiResponseText(successText),
            symbol,
            analysisType,
            timestamp: new Date().toISOString(),
          },
          200,
          'no-cache, no-store, must-revalidate'
        );
      }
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
