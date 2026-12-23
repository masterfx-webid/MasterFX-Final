import { jsonResponse, errorResponse, getCorsHeaders } from '../utils';

export const DEATCODE_CONSOLE_URL = 'https://console.deatcode.com';
export const DEATCODE_MODELS_API_URL = `${DEATCODE_CONSOLE_URL}/api/models`;
export const DEATCODE_DEFAULT_GATEWAY_URL = 'https://copilot.api-github.com/v1';
export const DEATCODE_DEFAULT_RATE_RP = 1000;
export const DEATCODE_TOKENS_PER_USD = 10000;

export interface DeatcodeModelMeta {
  id: string;
  name: string;
  vendor: string;
  apiType: string;
  tier: string;
  priceInput: number;
  priceOutput: number;
  maxInput: number;
  maxOutput: number;
  free: boolean;
  blurb: string;
}

export interface DeatcodeBalanceInfo {
  balanceUsd: number;
  rupiah: number;
  tokens: number;
  rateRp: number;
  plan: string;
  hasPaid: boolean;
  checkedAt: number;
}

interface DeatcodeCatalogSnapshot {
  gatewayUrl: string;
  billingMode: string;
  rateRp: number;
  models: DeatcodeModelMeta[];
  fetchedAt: number;
  source: 'live' | 'cache' | 'fallback';
}

interface DeatcodeSessionRecord {
  apiKey: string;
  maskedKey: string;
  createdAt: number;
  lastUsedAt: number;
  lastBalance: DeatcodeBalanceInfo | null;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const CATALOG_TTL_MS = 5 * 60 * 1000;
const ALLOWED_GATEWAY_HOSTS = new Set<string>(['copilot.api-github.com', 'deatcode.com', 'console.deatcode.com', 'api.deatcode.com']);

const deatcodeSessions = new Map<string, DeatcodeSessionRecord>();
let cachedCatalog: DeatcodeCatalogSnapshot | null = null;
let catalogInFlight: Promise<DeatcodeCatalogSnapshot> | null = null;

function optionsPreflight(): Response {
  return new Response(null, {
    status: 204,
    headers: getCorsHeaders('text/plain; charset=utf-8'),
  });
}

function generateOpaqueSessionToken(): string {
  const bytes = new Uint8Array(24);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function pruneExpiredSessions() {
  const now = Date.now();
  for (const [sid, rec] of deatcodeSessions.entries()) {
    if (now - rec.lastUsedAt > SESSION_TTL_MS) {
      deatcodeSessions.delete(sid);
    }
  }
}

export function maskDeatcodeKey(rawKey: string): string {
  const k = rawKey.trim();
  if (k.length <= 10) return '••••';
  const prefix = k.startsWith('dc_live_') ? 'dc_live_' : k.startsWith('dc_') ? k.slice(0, 6) : k.slice(0, 4);
  const suffix = k.slice(-4);
  return `${prefix}••••${suffix}`;
}

function validateGatewayUrl(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return DEATCODE_DEFAULT_GATEWAY_URL;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return DEATCODE_DEFAULT_GATEWAY_URL;
    const host = parsed.hostname.toLowerCase();
    const isAllowed = ALLOWED_GATEWAY_HOSTS.has(host) || host.endsWith('.deatcode.com');
    if (!isAllowed) return DEATCODE_DEFAULT_GATEWAY_URL;
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath || '/v1'}`;
  } catch {
    return DEATCODE_DEFAULT_GATEWAY_URL;
  }
}

function sanitizeModelId(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,120}$/.test(s) ? s : '';
}

function extractSessionTokenFromRequest(req: Request): string {
  const fromHeader = (req.headers.get('x-deatcode-session') || '').trim();
  if (/^[a-f0-9]{32,96}$/i.test(fromHeader)) return fromHeader;
  const auth = (req.headers.get('authorization') || '').trim();
  if (auth.toLowerCase().startsWith('bearer ')) {
    const candidate = auth.slice(7).trim();
    if (/^[a-f0-9]{32,96}$/i.test(candidate)) return candidate;
  }
  return '';
}

function getSessionRecord(req: Request): { token: string; record: DeatcodeSessionRecord } | null {
  pruneExpiredSessions();
  const token = extractSessionTokenFromRequest(req);
  if (!token) return null;
  const record = deatcodeSessions.get(token);
  if (!record) return null;
  record.lastUsedAt = Date.now();
  return { token, record };
}

export async function fetchDeatcodeCatalog(forceRefresh = false): Promise<DeatcodeCatalogSnapshot> {
  if (!forceRefresh && cachedCatalog && Date.now() - cachedCatalog.fetchedAt < CATALOG_TTL_MS) {
    return { ...cachedCatalog, source: 'cache' };
  }
  if (catalogInFlight && !forceRefresh) {
    return catalogInFlight;
  }

  const run = (async (): Promise<DeatcodeCatalogSnapshot> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 9000);
      const res = await fetch(DEATCODE_MODELS_API_URL, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'User-Agent': 'MasterFX-Gateway/1.0',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = (await res.json()) as Record<string, any>;
        const gatewayUrl = validateGatewayUrl(data?.gateway_url);
        const rateRp =
          Number.isFinite(Number(data?.rate_rp)) && Number(data.rate_rp) > 0
            ? Number(data.rate_rp)
            : DEATCODE_DEFAULT_RATE_RP;
        const billingMode = typeof data?.billing_mode === 'string' ? data.billing_mode : 'per_token';
        const rawModels = Array.isArray(data?.models) ? data.models : [];
        const models: DeatcodeModelMeta[] = rawModels
          .map((m: any) => {
            const id = sanitizeModelId(m?.id);
            if (!id) return null;
            return {
              id,
              name: typeof m?.name === 'string' && m.name.trim() ? m.name.trim() : id,
              vendor: typeof m?.vendor === 'string' && m.vendor.trim() ? m.vendor.trim() : 'AI',
              apiType: typeof m?.api_type === 'string' ? m.api_type : 'chat-completions',
              tier: typeof m?.tier === 'string' ? m.tier : 'balanced',
              priceInput: Number(m?.price_input) || 0,
              priceOutput: Number(m?.price_output) || 0,
              maxInput: Number(m?.max_input) || 0,
              maxOutput: Number(m?.max_output) || 0,
              free: Boolean(m?.free),
              blurb: typeof m?.blurb === 'string' ? m.blurb.trim() : '',
            } as DeatcodeModelMeta;
          })
          .filter((x): x is DeatcodeModelMeta => Boolean(x));

        if (models.length > 0) {
          cachedCatalog = {
            gatewayUrl,
            billingMode,
            rateRp,
            models,
            fetchedAt: Date.now(),
            source: 'live',
          };
          return cachedCatalog;
        }
      }
    } catch {
      // Fallback to cache or empty safe descriptor below
    }

    if (cachedCatalog) {
      return { ...cachedCatalog, source: 'cache' };
    }

    return {
      gatewayUrl: DEATCODE_DEFAULT_GATEWAY_URL,
      billingMode: 'per_token',
      rateRp: DEATCODE_DEFAULT_RATE_RP,
      models: [],
      fetchedAt: Date.now(),
      source: 'fallback',
    };
  })();

  catalogInFlight = run.finally(() => {
    if (catalogInFlight === run) catalogInFlight = null;
  });
  return catalogInFlight;
}

/**
 * Queries Deatcode's documented balance endpoint: GET {gatewayUrl}/kredit
 * Official conversion: rupiah = balance_usd * rate_rp, tokens = balance_usd * 10,000
 */
export async function fetchDeatcodeBalance(
  apiKey: string,
  gatewayUrl?: string,
  rateRp = DEATCODE_DEFAULT_RATE_RP
): Promise<{ ok: true; balance: DeatcodeBalanceInfo } | { ok: false; status: number; error: string }> {
  const safeBase = validateGatewayUrl(gatewayUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const res = await fetch(`${safeBase}/kredit`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.status === 401) {
      return { ok: false, status: 401, error: 'API key Deatcode tidak valid atau sudah dicabut.' };
    }
    if (res.status === 403) {
      return { ok: false, status: 403, error: 'API key Deatcode tidak memiliki izin untuk mengecek saldo.' };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: `Gagal memeriksa saldo Deatcode (HTTP ${res.status}).`,
      };
    }

    const data = (await res.json()) as Record<string, any>;
    const userObj = data?.user && typeof data.user === 'object' ? data.user : data;
    const balanceUsd = Math.max(0, Number(userObj?.balance_usd ?? data?.balance_usd ?? 0) || 0);
    const plan = typeof userObj?.plan === 'string' ? userObj.plan.trim() : '';
    const hasPaid = Boolean(userObj?.has_paid);
    const safeRateRp = Number.isFinite(rateRp) && rateRp > 0 ? rateRp : DEATCODE_DEFAULT_RATE_RP;

    return {
      ok: true,
      balance: {
        balanceUsd,
        rupiah: Math.round(balanceUsd * safeRateRp),
        tokens: Math.round(balanceUsd * DEATCODE_TOKENS_PER_USD),
        rateRp: safeRateRp,
        plan,
        hasPaid,
        checkedAt: Date.now(),
      },
    };
  } catch (err: any) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') {
      return { ok: false, status: 504, error: 'Koneksi ke server Deatcode timeout. Coba lagi.' };
    }
    return { ok: false, status: 502, error: 'Tidak dapat terhubung ke server Deatcode.' };
  }
}

export async function handleDeatcodeModels(req: Request, url: URL): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight();
  const force = url.searchParams.get('refresh') === 'true';
  const catalog = await fetchDeatcodeCatalog(force);
  return jsonResponse(
    {
      status: true,
      source: catalog.source,
      fetchedAt: catalog.fetchedAt,
      consoleUrl: DEATCODE_CONSOLE_URL,
      gatewayUrl: catalog.gatewayUrl,
      billingMode: catalog.billingMode,
      rateRp: catalog.rateRp,
      tokensPerUsd: DEATCODE_TOKENS_PER_USD,
      totalModels: catalog.models.length,
      models: catalog.models,
    },
    200,
    'no-cache, no-store, must-revalidate'
  );
}

export async function handleDeatcodeLogin(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight();
  let apiKey = '';
  try {
    const body = (await req.json()) as Record<string, any>;
    apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
  } catch {
    return errorResponse('Payload login Deatcode tidak valid.', 400);
  }

  if (!apiKey || apiKey.length < 8 || apiKey.length > 256 || /\s/.test(apiKey)) {
    return errorResponse('Format API key Deatcode tidak valid.', 400);
  }

  const catalog = await fetchDeatcodeCatalog(false);
  const balRes = await fetchDeatcodeBalance(apiKey, catalog.gatewayUrl, catalog.rateRp);
  if (!balRes.ok) {
    const fail = balRes as { ok: false; status: number; error: string };
    return errorResponse(fail.error, fail.status);
  }

  const previous = getSessionRecord(req);
  if (previous) {
    deatcodeSessions.delete(previous.token);
  }

  const sessionToken = generateOpaqueSessionToken();
  const maskedKey = maskDeatcodeKey(apiKey);
  deatcodeSessions.set(sessionToken, {
    apiKey,
    maskedKey,
    createdAt: Date.now(),
    lastUsedAt: Date.now(),
    lastBalance: balRes.balance,
  });

  return jsonResponse(
    {
      status: true,
      ok: true,
      connected: true,
      sessionToken,
      maskedKey,
      balance: balRes.balance,
      consoleUrl: DEATCODE_CONSOLE_URL,
      gatewayUrl: catalog.gatewayUrl,
    },
    200,
    'no-cache, no-store, must-revalidate'
  );
}

export async function handleDeatcodeStatus(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight();
  const session = getSessionRecord(req);
  if (!session) {
    return jsonResponse(
      {
        status: true,
        connected: false,
        maskedKey: null,
        balance: null,
        consoleUrl: DEATCODE_CONSOLE_URL,
      },
      200,
      'no-cache, no-store, must-revalidate'
    );
  }

  const catalog = await fetchDeatcodeCatalog(false);
  const balRes = await fetchDeatcodeBalance(session.record.apiKey, catalog.gatewayUrl, catalog.rateRp);
  if (!balRes.ok) {
    const fail = balRes as { ok: false; status: number; error: string };
    if (fail.status === 401 || fail.status === 403) {
      deatcodeSessions.delete(session.token);
      return errorResponse(fail.error, fail.status);
    }
    return jsonResponse(
      {
        status: true,
        connected: true,
        maskedKey: session.record.maskedKey,
        balance: session.record.lastBalance,
        warning: fail.error,
        consoleUrl: DEATCODE_CONSOLE_URL,
      },
      200,
      'no-cache, no-store, must-revalidate'
    );
  }

  session.record.lastBalance = balRes.balance;
  return jsonResponse(
    {
      status: true,
      connected: true,
      maskedKey: session.record.maskedKey,
      balance: balRes.balance,
      consoleUrl: DEATCODE_CONSOLE_URL,
    },
    200,
    'no-cache, no-store, must-revalidate'
  );
}

export async function handleDeatcodeLogout(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight();
  const session = getSessionRecord(req);
  if (session) {
    deatcodeSessions.delete(session.token);
  }
  return jsonResponse(
    { status: true, ok: true, connected: false },
    200,
    'no-cache, no-store, must-revalidate'
  );
}

export async function handleDeatcodeCheckModel(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight();
  const session = getSessionRecord(req);
  if (!session) {
    return errorResponse('Silakan login dengan API key Deatcode terlebih dahulu.', 401);
  }

  let requestedModel = '';
  try {
    const body = (await req.json()) as Record<string, any>;
    requestedModel = sanitizeModelId(body?.model);
  } catch {
    // fallback below
  }

  const catalog = await fetchDeatcodeCatalog(false);
  const targetModel = requestedModel || catalog.models[0]?.id || 'claude-sonnet-4.6';
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const res = await fetch(`${catalog.gatewayUrl}/models`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${session.record.apiKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const ok = res.ok;
    if (res.status === 401) {
      deatcodeSessions.delete(session.token);
    }
    return jsonResponse(
      {
        status: ok,
        ok,
        model: targetModel,
        latencyMs,
        message: ok ? 'Online' : 'Offline',
      },
      200,
      'no-cache, no-store, must-revalidate'
    );
  } catch {
    clearTimeout(timer);
    return jsonResponse(
      {
        status: false,
        ok: false,
        model: targetModel,
        latencyMs: Math.max(1, Date.now() - startedAt),
        message: 'Offline',
      },
      200,
      'no-cache, no-store, must-revalidate'
    );
  }
}

export async function generateWithDeatcode(
  req: Request,
  prompt: string,
  requestedModel?: string
): Promise<
  | {
      ok: true;
      text: string;
      model: string;
      modelName: string;
      elapsedMs: number;
      balance: DeatcodeBalanceInfo | null;
      promptTokens?: number;
      completionTokens?: number;
    }
  | { ok: false; status: number; error: string }
> {
  const session = getSessionRecord(req);
  if (!session) {
    return {
      ok: false,
      status: 401,
      error: 'Belum login Deatcode. Silakan masukkan API key Deatcode di Pengaturan AI.',
    };
  }

  const catalog = await fetchDeatcodeCatalog(false);
  const safeRequested = sanitizeModelId(requestedModel);
  const matchedModel =
    (safeRequested ? catalog.models.find((m) => m.id === safeRequested) : undefined) ||
    catalog.models.find((m) => m.tier === 'balanced') ||
    catalog.models[0];
  const targetModelId = safeRequested || matchedModel?.id || 'claude-sonnet-4.6';
  const targetModelName = matchedModel?.name || targetModelId;

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  const onAbort = () => controller.abort();
  req.signal?.addEventListener('abort', onAbort, { once: true });

  try {
    const res = await fetch(`${catalog.gatewayUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${session.record.apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        model: targetModelId,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    req.signal?.removeEventListener('abort', onAbort);

    if (res.status === 401) {
      deatcodeSessions.delete(session.token);
      return {
        ok: false,
        status: 401,
        error: 'API key Deatcode tidak valid atau sudah dicabut. Silakan login ulang di Pengaturan AI.',
      };
    }
    if (res.status === 402) {
      return {
        ok: false,
        status: 402,
        error: 'Saldo / token Deatcode tidak mencukupi. Silakan top up di console.deatcode.com.',
      };
    }
    if (res.status === 403) {
      return {
        ok: false,
        status: 403,
        error: 'Akses model Deatcode ditolak untuk API key ini.',
      };
    }
    if (res.status === 404) {
      return {
        ok: false,
        status: 404,
        error: `Model Deatcode "${targetModelId}" tidak ditemukan.`,
      };
    }
    if (res.status === 429) {
      return {
        ok: false,
        status: 429,
        error: 'Batas permintaan Deatcode tercapai sementara. Coba lagi sebentar.',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status >= 500 ? 502 : res.status,
        error: `Server Deatcode gagal merespons (HTTP ${res.status}).`,
      };
    }

    const data = (await res.json()) as Record<string, any>;
    const rawContent = data?.choices?.[0]?.message?.content;
    const text =
      typeof rawContent === 'string'
        ? rawContent.trim()
        : Array.isArray(rawContent)
          ? rawContent
              .map((part: any) => (typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : ''))
              .join('')
              .trim()
          : '';

    if (!text) {
      return {
        ok: false,
        status: 502,
        error: 'Respons dari Deatcode kosong. Coba model lain.',
      };
    }

    const elapsedMs = Math.max(1, Date.now() - startedAt);
    const balRes = await fetchDeatcodeBalance(session.record.apiKey, catalog.gatewayUrl, catalog.rateRp);
    if (balRes.ok) {
      session.record.lastBalance = balRes.balance;
    }

    return {
      ok: true,
      text,
      model: targetModelId,
      modelName: targetModelName,
      elapsedMs,
      balance: balRes.ok ? balRes.balance : session.record.lastBalance,
      promptTokens: Number(data?.usage?.prompt_tokens) || undefined,
      completionTokens: Number(data?.usage?.completion_tokens) || undefined,
    };
  } catch (err: any) {
    clearTimeout(timer);
    req.signal?.removeEventListener('abort', onAbort);
    if (err?.name === 'AbortError') {
      return { ok: false, status: 504, error: 'Permintaan ke Deatcode timeout. Silakan coba lagi.' };
    }
    return { ok: false, status: 502, error: 'Koneksi ke server Deatcode gagal.' };
  }
}
