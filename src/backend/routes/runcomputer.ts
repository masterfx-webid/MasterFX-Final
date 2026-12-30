import { Env } from '../types';
import {
  corsHeadersForRequest,
  isSameOriginRequest,
} from '../utils';

export const RUNCOMPUTER_WEB_URL = 'https://runcomputer.id';
export const RUNCOMPUTER_DASHBOARD_URL = 'https://runcomputer.id/dashboard';
export const RUNCOMPUTER_DOCS_URL = 'https://runcomputer.id/docs';
export const RUNCOMPUTER_API_BASE_URL = 'https://api.runcomputer.id/v1';
export const RUNCOMPUTER_DEFAULT_RATE_RP = 16_500;
export const RUNCOMPUTER_DEFAULT_MODEL = 'deepseek-v4.1-flash-1214';

const RUNCOMPUTER_COOKIE_NAME = 'mfx_rc_session';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days sliding
const SESSION_TTL_MS = SESSION_MAX_AGE_SECONDS * 1000;
const CATALOG_TTL_MS = 5 * 60 * 1000;
const PRICE_CACHE_TTL_MS = 30 * 60 * 1000;
const TOKEN_PREFIX = 'rc1.';
const ALLOWED_RUNCOMPUTER_HOSTS = new Set<string>([
  'api.runcomputer.id',
  'runcomputer.id',
]);

const MASTERFX_MENTOR_SYSTEM_PROMPT =
  'Kamu adalah Mentor Trading MasterFX yang profesional, ramah, analitis, dan berpengalaman dalam trading Forex, Gold (XAUUSD), Crypto, dan Indeks menggunakan metode Smart Money Concepts (SMC), struktur pasar, likuiditas, serta manajemen risiko ketat. Jawab selalu dalam bahasa Indonesia yang rapi, terstruktur, jelas, dan mudah dipahami tanpa menggunakan tag HTML atau menyebutkan bahwa kamu adalah AI/model bahasa/bot. Gunakan data harga, indikator, dan konteks pasar real-time yang diberikan user secara akurat dan konsisten.';

export interface RuncomputerModelMeta {
  id: string;
  name: string;
  vendor: string;
  tier: string;
  billingType: 'token' | 'image' | 'video';
  priceInput: number; // USD per 1M tokens
  priceCacheRead: number; // USD per 1M cached input tokens
  priceOutput: number; // USD per 1M tokens
  pricePerUnitUsd?: number; // per image or per second (for media models)
  priceVerified: boolean;
  discountPct?: number;
  maxInput: number;
  maxOutput: number;
  free: boolean;
  blurb: string;
  capabilities?: string[];
}

export interface RuncomputerBalanceInfo {
  balanceUsd: number;
  mainBalanceUsd: number;
  bonusUsd: number;
  balanceIdr: number;
  rateRp: number;
  budgetLimitUsd: number | null;
  budgetUsedUsd: number | null;
  budgetRemainingUsd: number | null;
  totalSpentUsd: number | null;
  totalTokensUsed: number | null;
  totalRequests: number | null;
  plan: string;
  status: string;
  currency: string;
  expiresAt: string | null;
  checkedAt: number;
}

export interface RuncomputerUsageRow {
  model: string;
  resolved: string;
  requests: number;
  prompt_tokens: number;
  cached_tokens: number;
  completion_tokens: number;
  cost_usd: number;
}

interface RuncomputerUsageSessionEntry {
  dateKey: string;
  model: string;
  resolved: string;
  promptTokens: number;
  cachedTokens: number;
  completionTokens: number;
  costUsd: number;
}

interface RuncomputerSessionPayload {
  s: string;
  k: string;
  m: string;
  t: number;
  u: number;
  b: RuncomputerBalanceInfo | null;
}

interface RuncomputerSessionRecord {
  sessionId: string;
  apiKey: string;
  maskedKey: string;
  createdAt: number;
  lastUsedAt: number;
  lastBalance: RuncomputerBalanceInfo | null;
  usageLogs: RuncomputerUsageSessionEntry[];
}

interface RuncomputerCatalogCacheEntry {
  models: RuncomputerModelMeta[];
  fetchedAt: number;
  source: 'live' | 'cache' | 'fallback';
}

interface RuncomputerScrapedPrice {
  priceInput: number;
  priceCacheRead: number;
  priceOutput: number;
  discountPct?: number;
  blurb?: string;
  fetchedAt: number;
}

interface RuncomputerModelHealthState {
  latencyMs: number;
  failCount: number;
  cooldownUntil: number;
  lastSuccessAt: number;
}

/**
 * Baseline catalog & verified public prices sourced from https://runcomputer.id/models/*
 * Used ONLY before login or when /v1/models omits per-token pricing fields.
 * Live fields returned by GET /v1/models and live public model pages always override these.
 */
const RUNCOMPUTER_BASELINE_PRICES: Record<
  string,
  { name: string; input: number; cache: number; output: number; discount?: number; blurb?: string }
> = {
  'deepseek-v4.1-flash-1214': {
    name: 'DeepSeek V4.1 Flash 1214',
    input: 0.081,
    cache: 0.0027,
    output: 0.325,
    discount: 60,
    blurb: 'Model cepat dan sangat hemat untuk analisa chart, chat harian, dan ringkasan.',
  },
  'deepseek-v4.1-flash-1017-uncensored': {
    name: 'DeepSeek V4.1 Flash 1017 Uncensored',
    input: 0.287,
    cache: 0.086,
    output: 1.14,
    blurb: 'Varian fleksibel DeepSeek dengan penalaran kuat untuk diskusi strategi trading.',
  },
  'deepseek-v4.1-flash-1214-uncensored': {
    name: 'DeepSeek V4.1 Flash 1214 Uncensored',
    input: 0.135,
    cache: 0.04,
    output: 0.271,
    blurb: 'Cepat, ekonomis, dan responsif untuk analisa multi-timeframe.',
  },
  'deepseek-v4.1-flash': {
    name: 'DeepSeek V4.1 Flash',
    input: 0.119,
    cache: 0.03,
    output: 0.417,
    blurb: 'Keseimbangan kecepatan dan kedalaman analisa DeepSeek V4.1.',
  },
  'deepseek-v4-flash-0731': {
    name: 'DeepSeek V4 Flash 0731',
    input: 0.141,
    cache: 0.035,
    output: 0.282,
    blurb: 'Model ringkas dan cepat untuk tanya jawab cepat.',
  },
  'deepseek-v4-pro': {
    name: 'DeepSeek V4 Pro',
    input: 0.45,
    cache: 0.09,
    output: 1.35,
    blurb: 'Penalaran mendalam untuk analisa struktur pasar SMC dan makro.',
  },
  'subq-savant-1.4-free': {
    name: 'SubQ Savant 1.4',
    input: 0.0055,
    cache: 0.001,
    output: 0.0055,
    discount: 99,
    blurb: 'Model promo ultra-hemat untuk volume tinggi.',
  },
  'claude-sonnet-5-5': {
    name: 'Claude Sonnet 5.5',
    input: 0.888,
    cache: 0.266,
    output: 4.42,
    discount: 54,
    blurb: 'Model serbaguna Anthropic untuk analisa mendalam, struktur, dan dokumen.',
  },
  'claude-sonnet-5-6': {
    name: 'Claude Sonnet 5.6',
    input: 0.95,
    cache: 0.28,
    output: 4.75,
    blurb: 'Generasi terbaru Claude Sonnet untuk penalaran dan rencana trading rapi.',
  },
  'claude-haiku-5-5': {
    name: 'Claude Haiku 5.5',
    input: 0.25,
    cache: 0.05,
    output: 1.25,
    blurb: 'Cepat dan efisien dari keluarga Anthropic Claude.',
  },
  'claude-opus-5-5': {
    name: 'Claude Opus 5.5',
    input: 3.5,
    cache: 0.7,
    output: 17.5,
    blurb: 'Flagship Anthropic untuk analisa kompleks dan multi-variabel.',
  },
  'claude-fable-5': {
    name: 'Claude Fable 5',
    input: 4.8,
    cache: 0.96,
    output: 24.0,
    blurb: 'Model flagship kelas atas dengan penalaran presisi.',
  },
  'claude-fable-5.2': {
    name: 'Claude Fable 5.2',
    input: 3.6,
    cache: 0.72,
    output: 18.0,
    blurb: 'Flagship Anthropic hemat untuk analisa mendalam.',
  },
  'gemini-3.5-flash': {
    name: 'Gemini 3.5 Flash',
    input: 0.15,
    cache: 0.037,
    output: 0.6,
    blurb: 'Cepat dan akurat untuk ringkasan berita ekonomi dan analisa chart.',
  },
  'gemini-3.5-flash-lite': {
    name: 'Gemini 3.5 Flash Lite',
    input: 0.075,
    cache: 0.019,
    output: 0.3,
    blurb: 'Ringan dan sangat murah untuk chat real-time.',
  },
  'gemini-3.1-flash-lite-preview': {
    name: 'Gemini 3.1 Flash Lite Preview',
    input: 0.075,
    cache: 0.019,
    output: 0.3,
    blurb: 'Respons kilat dengan biaya sangat rendah.',
  },
  'gemma-4-26b-uncensored': {
    name: 'Gemma 4 26B Uncensored',
    input: 0.2,
    cache: 0.05,
    output: 0.5,
    blurb: 'Model terbuka Google Gemma 4 yang hemat dan fleksibel.',
  },
  'gpt-5.6-sol': {
    name: 'GPT-5.6 Sol',
    input: 0.6,
    cache: 0.15,
    output: 2.4,
    blurb: 'Seimbang untuk analisa teknikal, berita, dan penyusunan rencana trading.',
  },
  'gpt-6-luna': {
    name: 'GPT-6 Luna',
    input: 0.22,
    cache: 0.055,
    output: 0.88,
    blurb: 'Model cepat untuk scalping dan tanya jawab singkat.',
  },
  'gpt-6.1-sol': {
    name: 'GPT-6.1 Sol',
    input: 0.8,
    cache: 0.2,
    output: 3.2,
    blurb: 'Penalaran modern dengan format jawaban terstruktur.',
  },
  'gpt-oss-120b': {
    name: 'GPT OSS 120B',
    input: 0.18,
    cache: 0.045,
    output: 0.6,
    blurb: 'Model open-weight besar dengan harga sangat terjangkau.',
  },
  'grok-4.7': {
    name: 'Grok 4.7',
    input: 0.9,
    cache: 0.22,
    output: 3.6,
    blurb: 'Kuat untuk sentimen pasar dan berita global terkini.',
  },
  'qwen-3.8-27b': {
    name: 'Qwen 3.8 27B',
    input: 0.22,
    cache: 0.055,
    output: 0.72,
    blurb: 'Cerdas dalam analisa terstruktur dan bahasa Indonesia.',
  },
  'kimi-k2.6': {
    name: 'Kimi K2.6',
    input: 0.35,
    cache: 0.088,
    output: 1.4,
    blurb: 'Konteks panjang cocok untuk dokumen dan riwayat trading.',
  },
  'glm-5.3': {
    name: 'GLM 5.3',
    input: 0.25,
    cache: 0.062,
    output: 1.0,
    blurb: 'Efisien dan rapi untuk penjelasan teknikal bertahap.',
  },
  'mistral-5-flash': {
    name: 'Mistral 5 Flash',
    input: 0.12,
    cache: 0.03,
    output: 0.36,
    blurb: 'Cepat dan ekonomis untuk respons instan.',
  },
};

// Warm-isolate caches (supplemented by stateless AES-256-GCM cookie + CF Edge Cache)
const runcomputerUsageCache = new Map<string, RuncomputerUsageSessionEntry[]>();
const runcomputerModelHealth = new Map<string, RuncomputerModelHealthState>();
const scrapedPriceCache = new Map<string, RuncomputerScrapedPrice>();
let cachedCatalog: RuncomputerCatalogCacheEntry | null = null;
let catalogInFlight: Promise<RuncomputerCatalogCacheEntry> | null = null;

function isHttpsRequest(req: Request): boolean {
  const proto = (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  if (proto === 'http') return false;
  return req.url.toLowerCase().startsWith('https://');
}

function buildJsonResponse(
  req: Request,
  data: any,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  const headers = new Headers(
    corsHeadersForRequest(req, 'application/json; charset=utf-8', extraHeaders)
  );
  headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  return new Response(JSON.stringify(data), { status, headers });
}

function buildErrorResponse(
  req: Request,
  message: string,
  status = 500,
  extraHeaders: Record<string, string> = {}
): Response {
  return buildJsonResponse(
    req,
    { status: 'error', error: message, message },
    status,
    extraHeaders
  );
}

function optionsPreflight(req: Request): Response {
  return new Response(null, {
    status: 204,
    headers: new Headers(corsHeadersForRequest(req, 'text/plain; charset=utf-8')),
  });
}

function isCsrfSafeMutation(req: Request): boolean {
  const hasCustomHeader =
    Boolean(req.headers.get('x-requested-with')) ||
    Boolean(req.headers.get('x-runcomputer-session')) ||
    Boolean(req.headers.get('x-masterfx-ai-provider'));
  if (hasCustomHeader) return true;
  return isSameOriginRequest(req);
}

function validateAllowedUrl(rawUrl: string): string | null {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:') return null;
    if (!ALLOWED_RUNCOMPUTER_HOSTS.has(u.hostname.toLowerCase())) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function sanitizeModelId(raw: unknown): string {
  const v = typeof raw === 'string' ? raw.trim() : '';
  if (!v || v.length > 96) return '';
  return /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,95}$/.test(v) ? v : '';
}

function generateSessionId(): string {
  const bytes = new Uint8Array(12);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input: string): Uint8Array {
  const padLen = (4 - (input.length % 4)) % 4;
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat(padLen);
  const bin = atob(normalized);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function maskRuncomputerKey(rawKey: string): string {
  const k = (rawKey || '').trim();
  if (k.length <= 8) return 'rc_••••';
  if (k.startsWith('rc_live_')) return `rc_live_••••${k.slice(-4)}`;
  if (k.startsWith('rc-')) return `rc-••••${k.slice(-4)}`;
  if (k.startsWith('rc_')) return `rc_••••${k.slice(-4)}`;
  return `${k.slice(0, 3)}••••${k.slice(-4)}`;
}

async function deriveCryptoKey(env?: Env): Promise<CryptoKey | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const procEnv = typeof process !== 'undefined' ? process.env : undefined;
    const entropy = [
      env?.RUNCOMPUTER_SESSION_SECRET,
      env?.AI_SESSION_SECRET,
      env?.JOURNAL_SESSION_SECRET,
      env?.VPS_CREDENTIAL_SECRET,
      procEnv?.RUNCOMPUTER_SESSION_SECRET,
      procEnv?.AI_SESSION_SECRET,
      procEnv?.JOURNAL_SESSION_SECRET,
      procEnv?.VPS_CREDENTIAL_SECRET,
      'mfx-runcomputer-session-v1',
    ]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .join('|');
    const raw = new TextEncoder().encode(entropy);
    const digest = await subtle.digest('SHA-256', raw);
    return await subtle.importKey(
      'raw',
      digest,
      { name: 'AES-GCM' },
      false,
      ['encrypt', 'decrypt']
    );
  } catch {
    return null;
  }
}

async function sealSessionToken(
  payload: RuncomputerSessionPayload,
  env?: Env
): Promise<string | null> {
  const key = await deriveCryptoKey(env);
  if (!key) return null;
  try {
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify(payload));
    const ct = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      plain
    );
    return `${TOKEN_PREFIX}${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(ct))}`;
  } catch {
    return null;
  }
}

async function openSessionToken(
  token: string,
  env?: Env
): Promise<RuncomputerSessionPayload | null> {
  if (!token || !token.startsWith(TOKEN_PREFIX)) return null;
  const parts = token.slice(TOKEN_PREFIX.length).split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const key = await deriveCryptoKey(env);
  if (!key) return null;
  try {
    const iv = base64UrlToBytes(parts[0]);
    const ct = base64UrlToBytes(parts[1]);
    if (iv.length !== 12 || ct.length < 16) return null;
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ct as BufferSource
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as RuncomputerSessionPayload;
    if (!parsed || typeof parsed.k !== 'string' || parsed.k.trim().length < 8) {
      return null;
    }
    if (typeof parsed.u === 'number' && Date.now() - parsed.u > SESSION_TTL_MS) {
      return null;
    }
    return {
      s: typeof parsed.s === 'string' && parsed.s ? parsed.s : generateSessionId(),
      k: parsed.k.trim(),
      m: typeof parsed.m === 'string' && parsed.m ? parsed.m : maskRuncomputerKey(parsed.k),
      t: Number(parsed.t) || Date.now(),
      u: Number(parsed.u) || Date.now(),
      b: parsed.b && typeof parsed.b === 'object' ? parsed.b : null,
    };
  } catch {
    return null;
  }
}

function buildSessionCookieHeader(req: Request, token: string): string {
  const base = `${RUNCOMPUTER_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=${SESSION_MAX_AGE_SECONDS}`;
  if (isHttpsRequest(req)) {
    return `${base}; SameSite=None; Secure; Partitioned`;
  }
  return `${base}; SameSite=Lax`;
}

function buildClearSessionCookieHeader(req: Request): string {
  const base = `${RUNCOMPUTER_COOKIE_NAME}=; Path=/; HttpOnly; Max-Age=0`;
  if (isHttpsRequest(req)) {
    return `${base}; SameSite=None; Secure; Partitioned`;
  }
  return `${base}; SameSite=Lax`;
}

function parseCookieHeader(cookieHeader: string | null, name: string): string {
  if (!cookieHeader) return '';
  const pairs = cookieHeader.split(';');
  for (const part of pairs) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return part.slice(eq + 1).trim();
      }
    }
  }
  return '';
}

function extractRawSessionTokens(req: Request): string[] {
  const out: string[] = [];
  const fromHeader = (req.headers.get('x-runcomputer-session') || '').trim();
  if (fromHeader.startsWith(TOKEN_PREFIX)) out.push(fromHeader);

  const auth = (req.headers.get('authorization') || '').trim();
  if (auth.toLowerCase().startsWith('bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer.startsWith(TOKEN_PREFIX) && !out.includes(bearer)) out.push(bearer);
  }

  const fromCookie = parseCookieHeader(req.headers.get('cookie'), RUNCOMPUTER_COOKIE_NAME);
  if (fromCookie.startsWith(TOKEN_PREFIX) && !out.includes(fromCookie)) {
    out.push(fromCookie);
  }
  return out;
}

function getEdgeCache(): Cache | null {
  try {
    const c = (globalThis as any).caches?.default;
    if (c && typeof c.match === 'function' && typeof c.put === 'function') {
      return c as Cache;
    }
  } catch {
    // ignore
  }
  return null;
}

function getUsageCacheUrl(sessionId: string): string {
  return `https://edge-cache.masterfx.internal/runcomputer/usage/${encodeURIComponent(sessionId)}`;
}

async function loadUsageLogs(
  sessionId: string,
  env?: Env
): Promise<RuncomputerUsageSessionEntry[]> {
  const warm = runcomputerUsageCache.get(sessionId);
  if (warm) return warm;
  const cache = getEdgeCache();
  if (!cache) return [];
  try {
    const match = await cache.match(new Request(getUsageCacheUrl(sessionId), { method: 'GET' }));
    if (!match) return [];
    const envJson = (await match.json().catch(() => null)) as { iv?: string; ct?: string } | null;
    if (!envJson?.iv || !envJson?.ct) return [];
    const key = await deriveCryptoKey(env);
    if (!key) return [];
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64UrlToBytes(envJson.iv) as BufferSource },
      key,
      base64UrlToBytes(envJson.ct) as BufferSource
    );
    const logs = JSON.parse(new TextDecoder().decode(decrypted));
    if (Array.isArray(logs)) {
      runcomputerUsageCache.set(sessionId, logs);
      return logs;
    }
  } catch {
    // ignore
  }
  return [];
}

async function saveUsageLogs(
  sessionId: string,
  logs: RuncomputerUsageSessionEntry[],
  env?: Env
): Promise<void> {
  const trimmed = logs.slice(-500);
  runcomputerUsageCache.set(sessionId, trimmed);
  const cache = getEdgeCache();
  if (!cache) return;
  try {
    const key = await deriveCryptoKey(env);
    if (!key) return;
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify(trimmed));
    const ct = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
    const body = JSON.stringify({
      iv: bytesToBase64Url(iv),
      ct: bytesToBase64Url(new Uint8Array(ct)),
    });
    await cache.put(
      new Request(getUsageCacheUrl(sessionId), { method: 'GET' }),
      new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=604800',
        },
      })
    );
  } catch {
    // ignore
  }
}

async function deleteUsageLogs(sessionId: string): Promise<void> {
  runcomputerUsageCache.delete(sessionId);
  const cache = getEdgeCache();
  if (!cache) return;
  try {
    await cache.delete(new Request(getUsageCacheUrl(sessionId), { method: 'GET' }));
  } catch {
    // ignore
  }
}

async function resolveSessionFromRequest(
  req: Request,
  env?: Env,
  includeLogs = false
): Promise<{ token: string; record: RuncomputerSessionRecord } | null> {
  const candidates = extractRawSessionTokens(req);
  for (const token of candidates) {
    const payload = await openSessionToken(token, env);
    if (payload) {
      const usageLogs = includeLogs ? await loadUsageLogs(payload.s, env) : [];
      return {
        token,
        record: {
          sessionId: payload.s,
          apiKey: payload.k,
          maskedKey: payload.m,
          createdAt: payload.t,
          lastUsedAt: Date.now(),
          lastBalance: payload.b,
          usageLogs,
        },
      };
    }
  }
  return null;
}

async function reSealSessionResponseHeaders(
  req: Request,
  record: RuncomputerSessionRecord,
  env?: Env
): Promise<{ sessionToken: string | null; setCookieHeader?: string }> {
  const sealed = await sealSessionToken(
    {
      s: record.sessionId,
      k: record.apiKey,
      m: record.maskedKey,
      t: record.createdAt,
      u: Date.now(),
      b: record.lastBalance,
    },
    env
  );
  if (!sealed) return { sessionToken: null };
  return {
    sessionToken: sealed,
    setCookieHeader: buildSessionCookieHeader(req, sealed),
  };
}

function parseLooseNumber(val: unknown): number | null {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    // Direct numeric string (most common)
    if (/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(trimmed)) {
      const n = Number(trimmed);
      return Number.isFinite(n) ? n : null;
    }
    // Strip currency symbols like "$", "USD", "Rp", "IDR" and whitespace
    let cleaned = trimmed.replace(/(?:US\$|\$|USD|Rp\.?|IDR|\s)/gi, '');
    if (!cleaned) return null;
    // Handle Indonesian format like "25.000" or "25.000,50" vs US "1,250.50"
    const hasComma = cleaned.includes(',');
    const hasDot = cleaned.includes('.');
    if (hasComma && hasDot) {
      if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
        cleaned = cleaned.replace(/\./g, '').replace(',', '.');
      } else {
        cleaned = cleaned.replace(/,/g, '');
      }
    } else if (hasComma && !hasDot) {
      if (/,\d{3}$/.test(cleaned) && !/^0,/.test(cleaned)) {
        cleaned = cleaned.replace(/,/g, '');
      } else {
        cleaned = cleaned.replace(',', '.');
      }
    } else if (hasDot && !hasComma && /^Rp/i.test(trimmed) && /\.\d{3}(?:\.\d{3})*$/.test(cleaned)) {
      cleaned = cleaned.replace(/\./g, '');
    }
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function pickFiniteNumber(...candidates: unknown[]): number | null {
  for (const c of candidates) {
    const n = parseLooseNumber(c);
    if (n !== null) return n;
  }
  return null;
}

function inferVendorFromModelId(id: string, ownedBy?: string): string {
  const raw = `${id} ${ownedBy || ''}`.toLowerCase();
  if (/(claude|anthropic|sonnet|opus|haiku|fable)/.test(raw)) return 'Anthropic';
  if (/(deepseek)/.test(raw)) return 'DeepSeek';
  if (/(gemini|gemma|google)/.test(raw)) return 'Google';
  if (/(gpt|openai|\bo[134]-)/.test(raw)) return 'OpenAI';
  if (/(qwen|qwq|alibaba)/.test(raw)) return 'Qwen';
  if (/(grok|xai|x\.ai)/.test(raw)) return 'xAI';
  if (/(glm|zhipu|chatglm)/.test(raw)) return 'GLM';
  if (/(kimi|moonshot)/.test(raw)) return 'Moonshot';
  if (/(mistral|mixtral|codestral)/.test(raw)) return 'Mistral';
  if (/(llama|meta)/.test(raw)) return 'Meta';
  if (/(nemotron|nvidia)/.test(raw)) return 'NVIDIA';
  if (/(doubao|bytedance)/.test(raw)) return 'ByteDance';
  if (/(minimax)/.test(raw)) return 'MiniMax';
  if (/(subq)/.test(raw)) return 'SubQ';
  if (/(mimo|xiaomi)/.test(raw)) return 'Xiaomi';
  if (/(happywan)/.test(raw)) return 'HappyWan';
  return ownedBy && ownedBy.trim() && ownedBy.toLowerCase() !== 'runcomputer'
    ? ownedBy.trim()
    : 'RunComputer';
}

function inferTierFromPrice(id: string, priceInput: number, priceOutput: number): string {
  const lower = id.toLowerCase();
  if (/(opus|fable|ultra|pro|6\.3-astra|6\.2-astra)/.test(lower) || priceOutput >= 10) {
    return 'flagship';
  }
  if (/(flash|lite|mini|nano|haiku|fast|free)/.test(lower) || (priceInput > 0 && priceInput <= 0.15)) {
    return 'fast';
  }
  return 'balanced';
}

function inferBillingType(id: string, raw: Record<string, any>): 'token' | 'image' | 'video' {
  const lower = `${id} ${raw?.type || ''} ${raw?.mode || ''}`.toLowerCase();
  if (/(happywan|video|t2v|i2v)/.test(lower)) return 'video';
  if (/(image|imagine|flux|dall-e|gpt-image)/.test(lower)) return 'image';
  return 'token';
}

function normalizePriceToPerMillion(rawValue: number): number {
  if (!Number.isFinite(rawValue) || rawValue <= 0) return 0;
  // OpenAI/OpenRouter style per-token strings like "0.000000081" -> convert to USD per 1M tokens
  if (rawValue < 0.00005) return Number((rawValue * 1_000_000).toFixed(6));
  return Number(rawValue.toFixed(6));
}

function formatModelDisplayName(id: string): string {
  const lower = id.toLowerCase();
  if (lower === 'runcomputer/auto' || lower === 'auto') return 'Auto Router';
  const preset = RUNCOMPUTER_BASELINE_PRICES[lower];
  if (preset?.name) return preset.name;
  return id
    .replace(/^runcomputer\//i, '')
    .split(/[-_]/g)
    .filter(Boolean)
    .map((p) => {
      if (/^(gpt|glm|vl|oss|ai|pro|api|it)$/i.test(p)) return p.toUpperCase();
      if (/^v\d/i.test(p)) return p.toUpperCase();
      return p[0].toUpperCase() + p.slice(1);
    })
    .join(' ');
}

function buildBaselineCatalog(): RuncomputerModelMeta[] {
  return Object.entries(RUNCOMPUTER_BASELINE_PRICES).map(([id, info]) => ({
    id,
    name: info.name,
    vendor: inferVendorFromModelId(id),
    tier: inferTierFromPrice(id, info.input, info.output),
    billingType: 'token',
    priceInput: info.input,
    priceCacheRead: info.cache,
    priceOutput: info.output,
    priceVerified: true,
    discountPct: info.discount,
    maxInput: 128_000,
    maxOutput: 16_384,
    free: info.input <= 0.006 && info.output <= 0.006,
    blurb: info.blurb || 'Model kompatibel OpenAI dari RunComputer.',
  }));
}

function parseRawModelEntry(raw: Record<string, any>): RuncomputerModelMeta | null {
  const id = sanitizeModelId(raw?.id || raw?.model || raw?.slug);
  if (!id) return null;

  const pricing = raw?.pricing && typeof raw.pricing === 'object' ? raw.pricing : {};
  const baseline = RUNCOMPUTER_BASELINE_PRICES[id.toLowerCase()];
  const scraped = scrapedPriceCache.get(id.toLowerCase());

  const rawIn = pickFiniteNumber(
    pricing.input_per_1m,
    pricing.prompt_per_1m,
    pricing.input,
    pricing.prompt,
    raw.price_input,
    raw.input_price_usd,
    raw.input_price,
    raw.price_per_1m_input,
    raw.prompt_price
  );
  const rawOut = pickFiniteNumber(
    pricing.output_per_1m,
    pricing.completion_per_1m,
    pricing.output,
    pricing.completion,
    raw.price_output,
    raw.output_price_usd,
    raw.output_price,
    raw.price_per_1m_output,
    raw.completion_price
  );
  const rawCache = pickFiniteNumber(
    pricing.cache_read_per_1m,
    pricing.cache_read,
    pricing.cached_input,
    pricing.input_cache_read,
    raw.price_cache_read,
    raw.cache_read_price_usd,
    raw.cache_read_price,
    raw.price_cache
  );

  let priceInput = rawIn !== null ? normalizePriceToPerMillion(rawIn) : 0;
  let priceOutput = rawOut !== null ? normalizePriceToPerMillion(rawOut) : 0;
  let priceCacheRead = rawCache !== null ? normalizePriceToPerMillion(rawCache) : 0;
  let priceVerified = (rawIn !== null && rawIn > 0) || (rawOut !== null && rawOut > 0);
  let discountPct = pickFiniteNumber(raw.discount_pct, raw.discount, pricing.discount_pct) ?? undefined;
  let blurb =
    typeof raw.description === 'string' && raw.description.trim()
      ? raw.description.trim()
      : '';

  if (!priceVerified && scraped && (scraped.priceInput > 0 || scraped.priceOutput > 0)) {
    priceInput = scraped.priceInput;
    priceCacheRead = scraped.priceCacheRead || Number((scraped.priceInput * 0.25).toFixed(6));
    priceOutput = scraped.priceOutput;
    if (scraped.discountPct) discountPct = scraped.discountPct;
    if (!blurb && scraped.blurb) blurb = scraped.blurb;
    priceVerified = true;
  } else if (!priceVerified && baseline) {
    priceInput = baseline.input;
    priceCacheRead = baseline.cache;
    priceOutput = baseline.output;
    if (baseline.discount) discountPct = baseline.discount;
    if (!blurb && baseline.blurb) blurb = baseline.blurb;
    priceVerified = true;
  } else if (priceVerified && priceCacheRead === 0 && priceInput > 0) {
    // Estimate cache read when API only reports input/output
    priceCacheRead =
      (scraped && scraped.priceCacheRead > 0 ? scraped.priceCacheRead : null) ??
      baseline?.cache ??
      Number((priceInput * 0.25).toFixed(6));
  }

  if (!blurb) {
    blurb =
      id.toLowerCase() === 'runcomputer/auto'
        ? 'Router otomatis memilih model terbaik sesuai permintaan Anda.'
        : baseline?.blurb || 'Model kompatibel OpenAI dari RunComputer.';
  }

  const maxInput =
    pickFiniteNumber(
      raw.context_length,
      raw.max_input,
      raw.max_input_tokens,
      raw.context_window,
      raw.limits?.context
    ) ?? 128_000;
  const maxOutput =
    pickFiniteNumber(
      raw.max_output,
      raw.max_output_tokens,
      raw.max_completion_tokens,
      raw.limits?.output
    ) ?? 16_384;

  const billingType = inferBillingType(id, raw);
  const pricePerUnitUsd =
    pickFiniteNumber(
      pricing.per_image,
      pricing.image,
      pricing.per_second,
      raw.price_per_image,
      raw.price_per_second
    ) ?? undefined;

  const capabilities = Array.isArray(raw.capabilities)
    ? raw.capabilities.filter((c: unknown): c is string => typeof c === 'string').slice(0, 6)
    : undefined;

  const isExplicitAutoRouter = id.toLowerCase() === 'runcomputer/auto' || id.toLowerCase() === 'auto';
  const rawName = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : '';
  const displayName =
    isExplicitAutoRouter
      ? 'Auto Router'
      : rawName && !/^runcomputer\/auto$/i.test(rawName)
        ? rawName
        : formatModelDisplayName(id);

  return {
    id,
    name: displayName,
    vendor: inferVendorFromModelId(id, typeof raw.owned_by === 'string' ? raw.owned_by : undefined),
    tier:
      typeof raw.tier === 'string' && raw.tier.trim()
        ? raw.tier.trim().toLowerCase()
        : isExplicitAutoRouter
          ? 'balanced'
          : inferTierFromPrice(id, priceInput, priceOutput),
    billingType,
    priceInput,
    priceCacheRead,
    priceOutput,
    ...(pricePerUnitUsd !== undefined ? { pricePerUnitUsd } : {}),
    priceVerified,
    ...(discountPct !== undefined ? { discountPct } : {}),
    maxInput,
    maxOutput,
    free: Boolean(raw.free) || (priceVerified && priceInput > 0 && priceInput <= 0.006 && priceOutput <= 0.006),
    blurb,
    ...(capabilities && capabilities.length > 0 ? { capabilities } : {}),
  };
}

let homepageCatalogCache: { models: RuncomputerModelMeta[]; fetchedAt: number } | null = null;

/**
 * Fetches live catalog & exact pricing for all ~80 models from https://runcomputer.id/
 * in a single fast request. Strictly allowlisted to https://runcomputer.id.
 */
async function fetchRuncomputerHomepagePrices(
  forceRefresh = false
): Promise<RuncomputerModelMeta[]> {
  if (
    !forceRefresh &&
    homepageCatalogCache &&
    Date.now() - homepageCatalogCache.fetchedAt < PRICE_CACHE_TTL_MS
  ) {
    return homepageCatalogCache.models;
  }

  const targetUrl = validateAllowedUrl(`${RUNCOMPUTER_WEB_URL}/`);
  if (!targetUrl) return homepageCatalogCache?.models || [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        Accept: 'text/html',
        'User-Agent': 'MasterFX-Gateway/1.0',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return homepageCatalogCache?.models || [];
    const html = await res.text();
    const parts = html.split('href="/models/');
    const byId = new Map<string, RuncomputerModelMeta>();

    for (let i = 1; i < parts.length; i++) {
      const part = parts[i];
      const slugMatch = part.match(/^([a-z0-9._-]+)"/i);
      if (!slugMatch) continue;
      const slug = sanitizeModelId(slugMatch[1]).toLowerCase();
      if (!slug || byId.has(slug)) continue;

      const endIdx = part.indexOf('<a');
      const chunk = (endIdx > 0 ? part.slice(0, endIdx) : part.slice(0, 1200)).replace(
        /<svg[\s\S]*?<\/svg>/gi,
        ''
      );
      const afterQuote = chunk.indexOf('>');
      if (afterQuote === -1) continue;
      const text = chunk
        .slice(afterQuote + 1)
        .replace(/<[^>]+>/g, ' ')
        .replace(/&amp;/g, '&')
        .replace(/&#039;/g, "'")
        .replace(/\s+/g, ' ')
        .trim();

      const priceMatches = Array.from(text.matchAll(/\$([\d.,]+)/g)).map(
        (m) => Number(m[1].replace(/,/g, '')) || 0
      );
      if (priceMatches.length === 0) continue;

      const discMatch = text.match(/(?:Off|SAVE)\s*(\d+)%/i);
      const discountPct = discMatch ? Number(discMatch[1]) || undefined : undefined;
      const isImage = /Model gambar|\/\s*gambar/i.test(text);
      const isVideo = /Model video|\/\s*detik/i.test(text);
      const billingType: 'token' | 'image' | 'video' = isVideo
        ? 'video'
        : isImage
          ? 'image'
          : 'token';

      let namePart = text
        .replace(/\b(?:Off|SAVE)\s*\d+%/gi, '')
        .replace(/\$[\d.,]+(?:\s*-\s*\$[\d.,]+)?(?:\s*\/\s*(?:gambar|detik))?/gi, '')
        .replace(/\b(?:Tersedia|Available|Habis|Unavailable|Uncensored|Bisa baca gambar|Konteks\s+\S+\s*token|Model gambar|Model video|Gambar|Video)\b/gi, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!namePart || namePart === slug) {
        namePart = formatModelDisplayName(slug);
      }

      const baseline = RUNCOMPUTER_BASELINE_PRICES[slug];
      const existingCache = scrapedPriceCache.get(slug);
      const priceInput = billingType === 'token' ? priceMatches[0] : 0;
      const priceOutput =
        billingType === 'token'
          ? priceMatches.length >= 2
            ? priceMatches[1]
            : priceMatches[0]
          : 0;
      const priceCacheRead =
        billingType === 'token'
          ? existingCache?.priceCacheRead ||
            baseline?.cache ||
            Number((priceInput * 0.25).toFixed(6))
          : 0;

      if (billingType === 'token' && (priceInput > 0 || priceOutput > 0)) {
        scrapedPriceCache.set(slug, {
          priceInput,
          priceCacheRead,
          priceOutput,
          discountPct,
          fetchedAt: Date.now(),
        });
      }

      byId.set(slug, {
        id: slug,
        name: namePart,
        vendor: inferVendorFromModelId(slug),
        tier: inferTierFromPrice(slug, priceInput, priceOutput),
        billingType,
        priceInput,
        priceCacheRead,
        priceOutput,
        ...(billingType === 'image' ? { pricePerUnitUsd: priceMatches[0] } : {}),
        ...(billingType === 'video' ? { pricePerUnitUsd: priceMatches[0] } : {}),
        priceVerified: true,
        ...(discountPct !== undefined ? { discountPct } : {}),
        maxInput: /4M/i.test(text) ? 4_000_000 : 128_000,
        maxOutput: 16_384,
        free: billingType === 'token' && priceInput > 0 && priceInput <= 0.006 && priceOutput <= 0.006,
        blurb:
          baseline?.blurb ||
          (billingType === 'video'
            ? 'Model text-to-video RunComputer (tarif per detik).'
            : billingType === 'image'
              ? 'Model generasi gambar RunComputer (tarif per gambar).'
              : 'Model kompatibel OpenAI dari RunComputer.'),
      });
    }

    const list = Array.from(byId.values());
    if (list.length > 0) {
      homepageCatalogCache = { models: list, fetchedAt: Date.now() };
      return list;
    }
    return homepageCatalogCache?.models || [];
  } catch {
    clearTimeout(timer);
    return homepageCatalogCache?.models || [];
  }
}

/**
 * Fetches live model pricing from RunComputer's public model documentation page:
 * https://runcomputer.id/models/{slug}
 * Strictly allowlisted to https://runcomputer.id.
 */
async function scrapePublicRuncomputerModelPrice(
  modelId: string
): Promise<RuncomputerScrapedPrice | null> {
  const safeId = sanitizeModelId(modelId).toLowerCase();
  if (!safeId || safeId.includes('/')) return null;

  const cached = scrapedPriceCache.get(safeId);
  if (cached && cached.priceCacheRead > 0 && Date.now() - cached.fetchedAt < PRICE_CACHE_TTL_MS) {
    return cached;
  }

  const targetUrl = validateAllowedUrl(`${RUNCOMPUTER_WEB_URL}/models/${encodeURIComponent(safeId)}`);
  if (!targetUrl) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        Accept: 'text/html',
        'User-Agent': 'MasterFX-Gateway/1.0',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const html = await res.text();
    const text = html
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&#039;/g, "'")
      .replace(/\s+/g, ' ');

    // Use lastIndexOf because the first occurrence is in the HTML <title> tag
    const idx = text.lastIndexOf('Price per 1 Million');
    if (idx === -1) return null;
    const slice = text.slice(idx, idx + 320);
    const inMatch = slice.match(/\bInput\s*\$([\d.,]+)/i);
    const cacheMatch = slice.match(/\bCache\s*read\s*\$([\d.,]+)/i);
    const outMatch = slice.match(/\bOutput\s*\$([\d.,]+)/i);
    const saveMatch = slice.match(/\b(?:SAVE|OFF)\s*(\d+)%/i);

    if (!inMatch && !outMatch) return null;
    const priceInput = inMatch ? Number(inMatch[1].replace(/,/g, '')) || 0 : 0;
    const priceCacheRead = cacheMatch
      ? Number(cacheMatch[1].replace(/,/g, '')) || 0
      : Number((priceInput * 0.25).toFixed(6));
    const priceOutput = outMatch ? Number(outMatch[1].replace(/,/g, '')) || 0 : 0;

    const entry: RuncomputerScrapedPrice = {
      priceInput,
      priceCacheRead,
      priceOutput,
      discountPct: saveMatch ? Number(saveMatch[1]) || undefined : undefined,
      fetchedAt: Date.now(),
    };
    scrapedPriceCache.set(safeId, entry);
    return entry;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

function collectObjects(root: Record<string, any>): Record<string, any>[] {
  const out: Record<string, any>[] = [];
  const queue: unknown[] = [root];
  const seen = new Set<unknown>();
  while (queue.length > 0 && out.length < 24) {
    const cur = queue.shift();
    if (!cur || typeof cur !== 'object' || Array.isArray(cur) || seen.has(cur)) continue;
    seen.add(cur);
    const rec = cur as Record<string, any>;
    out.push(rec);
    for (const k of ['data', 'result', 'balance', 'credits', 'credit', 'wallet', 'account', 'user', 'api_key', 'key', 'usage', 'quota', 'summary']) {
      const child = rec[k];
      if (child && typeof child === 'object' && !Array.isArray(child) && !seen.has(child)) {
        queue.push(child);
      }
    }
  }
  return out;
}

function findNumberByKeys(objs: Record<string, any>[], keys: string[]): number | null {
  for (const obj of objs) {
    for (const k of keys) {
      if (Object.prototype.hasOwnProperty.call(obj, k)) {
        const parsed = parseLooseNumber(obj[k]);
        if (parsed !== null) return parsed;
      }
    }
  }
  return null;
}

function findPositiveKeyMatch(
  objs: Record<string, any>[],
  pattern: RegExp,
  excludePattern?: RegExp
): number | null {
  for (const obj of objs) {
    for (const [k, v] of Object.entries(obj)) {
      if (!pattern.test(k)) continue;
      if (excludePattern && excludePattern.test(k)) continue;
      const parsed = parseLooseNumber(v);
      if (parsed !== null && parsed > 0) return parsed;
    }
  }
  return null;
}

export function parseRuncomputerCreditsPayload(
  raw: Record<string, any>,
  fallbackRateRp = RUNCOMPUTER_DEFAULT_RATE_RP
): RuncomputerBalanceInfo {
  const objs = collectObjects(raw);
  const root =
    raw?.data && typeof raw.data === 'object' && !Array.isArray(raw.data)
      ? (raw.data as Record<string, any>)
      : raw;

  const currencyHint = String(
    root?.currency ||
      raw?.currency ||
      objs.find((o) => typeof o.currency === 'string' && o.currency.trim())?.currency ||
      'USD'
  )
    .trim()
    .toUpperCase();

  const explicitRateRp =
    findNumberByKeys(objs, [
      'rate_rp',
      'usd_to_idr',
      'usd_idr',
      'exchange_rate',
      'idr_per_usd',
      'kurs',
      'rate',
    ]) ?? null;
  const baseRateRp =
    explicitRateRp !== null && explicitRateRp >= 1000 ? Math.round(explicitRateRp) : fallbackRateRp;

  // Check explicit IDR / Rupiah fields first (separate total vs main so bonus_idr isn't dropped)
  let explicitTotalIdr = findNumberByKeys(objs, [
    'total_balance_idr',
    'total_idr',
    'total_rp',
    'total_rupiah',
  ]);
  let explicitIdr = findNumberByKeys(objs, [
    'balance_idr',
    'balance_rp',
    'balance_rupiah',
    'remaining_idr',
    'remaining_rp',
    'credits_idr',
    'credit_idr',
    'available_idr',
    'available_rp',
    'rupiah',
    'rupiah_balance',
    'wallet_idr',
    'wallet_rp',
    'idr',
  ]);
  const mainIdr = findNumberByKeys(objs, [
    'main_balance_idr',
    'main_idr',
    'main_rp',
    'primary_idr',
  ]);
  const bonusIdr = findNumberByKeys(objs, [
    'bonus_balance_idr',
    'bonus_idr',
    'bonus_rp',
    'promo_idr',
  ]);

  // Check explicit USD fields
  let mainBalanceUsd = findNumberByKeys(objs, [
    'main_balance_usd',
    'main_usd',
    'primary_usd',
    'balance_usd',
    'credit_usd',
    'credits_usd',
    'remaining_usd',
    'available_usd',
    'wallet_usd',
    'usd',
    'remaining_balance',
    'available_balance',
    'credit_balance',
    'wallet_balance',
    'total_credits',
    'balance',
    'credits',
    'remaining',
    'available',
    'credit',
    'amount',
    'main',
  ]);

  // Check micro / cents formats
  if (mainBalanceUsd === null) {
    const microUsd = findNumberByKeys(objs, ['balance_micro_usd', 'remaining_micro_usd', 'credits_micro_usd']);
    if (microUsd !== null) mainBalanceUsd = microUsd / 1_000_000;
  }
  if (mainBalanceUsd === null) {
    const cents = findNumberByKeys(objs, ['balance_cents', 'credits_cents', 'remaining_cents']);
    if (cents !== null) mainBalanceUsd = cents / 100;
  }

  let bonusUsd = findNumberByKeys(objs, [
    'bonus_balance_usd',
    'bonus_usd',
    'promo_usd',
    'bonus_credit_usd',
    'bonus_credits_usd',
    'bonus_balance',
    'bonus',
    'promo_balance',
    'free_credit',
    'free_credits',
  ]);

  const explicitTotalUsd = findNumberByKeys(objs, [
    'total_balance_usd',
    'total_credits_usd',
    'total_usd',
    'total_available_usd',
    'total_remaining_usd',
    'total_balance',
    'total_available',
    'total',
  ]);

  // Fallback fuzzy scan if everything still looks null/0
  const fuzzyExcludeKey = /(used|spent|limit|cap|price|cost|rate|token|request|count|id$|_id$|time|_at$|expire|percent|pct|bonus)/i;
  if (
    (mainBalanceUsd === null || mainBalanceUsd === 0) &&
    (explicitTotalIdr === null || explicitTotalIdr === 0) &&
    (explicitIdr === null || explicitIdr === 0)
  ) {
    const fuzzyIdr = findPositiveKeyMatch(
      objs,
      /(balance|credit|remaining|available|wallet|saldo).*(idr|rp|rupiah)|(idr|rp|rupiah).*(balance|credit|remaining)/i,
      fuzzyExcludeKey
    );
    if (fuzzyIdr !== null) explicitIdr = fuzzyIdr;
    const fuzzyUsd = findPositiveKeyMatch(
      objs,
      /(balance|credit|remaining|available|wallet|saldo)/i,
      /(used|spent|limit|cap|price|cost|rate|token|request|count|id$|_id$|time|_at$|expire|percent|pct|bonus|idr|rp|rupiah)/i
    );
    if (fuzzyUsd !== null) {
      mainBalanceUsd = fuzzyUsd;
    }
  }

  // Handle when API returns currency: 'IDR' with generic 'balance' field
  if (currencyHint === 'IDR' && explicitIdr === null && explicitTotalIdr === null && mainBalanceUsd !== null && mainBalanceUsd >= 100) {
    explicitIdr = mainBalanceUsd;
    mainBalanceUsd = mainBalanceUsd / baseRateRp;
  }

  const safeMainIdr = Math.max(0, mainIdr ?? 0);
  const safeBonusIdr = Math.max(0, bonusIdr ?? 0);
  const effectiveMainIdr = safeMainIdr > 0 ? safeMainIdr : Math.max(0, explicitIdr ?? 0);
  const safeMainUsd = Math.max(
    0,
    mainBalanceUsd !== null
      ? mainBalanceUsd
      : effectiveMainIdr > 0
        ? effectiveMainIdr / baseRateRp
        : explicitTotalIdr !== null && explicitTotalIdr > 0
          ? Math.max(0, explicitTotalIdr - safeBonusIdr) / baseRateRp
          : 0
  );
  const safeBonusUsd = Math.max(
    0,
    bonusUsd !== null
      ? bonusUsd
      : safeBonusIdr > 0
        ? safeBonusIdr / baseRateRp
        : 0
  );

  // Avoid double-counting when explicitTotalUsd equals main+bonus or when mainBalanceUsd was actually total
  let totalUsd = 0;
  let finalMainUsd = safeMainUsd;
  if (explicitTotalUsd !== null && explicitTotalUsd >= 0) {
    totalUsd = explicitTotalUsd;
    if (safeMainUsd === 0 && explicitTotalUsd > 0) {
      finalMainUsd = Math.max(0, explicitTotalUsd - safeBonusUsd);
    }
  } else {
    totalUsd = Number((safeMainUsd + safeBonusUsd).toFixed(6));
  }

  const summedIdr =
    effectiveMainIdr > 0 || safeBonusIdr > 0 ? Math.round(effectiveMainIdr + safeBonusIdr) : 0;
  const derivedTotalIdr =
    explicitTotalIdr !== null && explicitTotalIdr > 0 ? Math.round(explicitTotalIdr) : summedIdr;

  // Keep explicit exchange rate or derive it accurately from total IDR / total USD
  const safeRateRp =
    explicitRateRp !== null && explicitRateRp >= 1000
      ? Math.round(explicitRateRp)
      : derivedTotalIdr > 0 && totalUsd > 0 && Math.abs(derivedTotalIdr / totalUsd) >= 1000
        ? Math.round(derivedTotalIdr / totalUsd)
        : baseRateRp;

  const balanceIdr =
    derivedTotalIdr > 0 ? derivedTotalIdr : Math.round(totalUsd * safeRateRp);

  const budgetLimitUsd = findNumberByKeys(objs, [
    'budget_limit_usd',
    'key_budget_usd',
    'hard_limit_usd',
    'spend_limit_usd',
    'budget_limit',
    'budget_usd',
    'spend_limit',
    'limit_usd',
  ]);
  const budgetUsedUsd = findNumberByKeys(objs, [
    'budget_used_usd',
    'key_used_usd',
    'key_spend_usd',
    'budget_used',
    'key_spent_usd',
  ]);
  const budgetRemainingUsd =
    findNumberByKeys(objs, [
      'budget_remaining_usd',
      'key_remaining_usd',
      'budget_remaining',
    ]) ??
    (budgetLimitUsd !== null && budgetUsedUsd !== null
      ? Math.max(0, Number((budgetLimitUsd - budgetUsedUsd).toFixed(6)))
      : null);

  const totalSpentUsd = findNumberByKeys(objs, [
    'total_spent_usd',
    'total_usage_usd',
    'spent_usd',
    'total_cost_usd',
    'total_usage',
    'total_spent',
    'used_usd',
    'cost_usd',
  ]);
  const totalTokensUsed = findNumberByKeys(objs, [
    'total_tokens_used',
    'tokens_used',
    'total_tokens',
  ]);
  const totalRequests = findNumberByKeys(objs, [
    'total_requests',
    'requests_count',
    'request_count',
  ]);

  const expiresRaw =
    objs.find((o) => typeof o.expires_at === 'string' && o.expires_at.trim())?.expires_at || null;
  const planRaw =
    objs.find((o) => typeof o.plan === 'string' && o.plan.trim())?.plan ||
    objs.find((o) => typeof o.tier === 'string' && o.tier.trim())?.tier ||
    'Pay-As-You-Go';
  const statusRaw =
    objs.find((o) => typeof o.status === 'string' && o.status.trim())?.status || 'active';

  return {
    balanceUsd: totalUsd,
    mainBalanceUsd: finalMainUsd,
    bonusUsd: safeBonusUsd,
    balanceIdr,
    rateRp: safeRateRp,
    budgetLimitUsd,
    budgetUsedUsd,
    budgetRemainingUsd,
    totalSpentUsd,
    totalTokensUsed,
    totalRequests,
    plan: String(planRaw),
    status: String(statusRaw),
    currency: currencyHint || 'USD',
    expiresAt: typeof expiresRaw === 'string' ? expiresRaw.trim() : null,
    checkedAt: Date.now(),
  };
}

export async function fetchRuncomputerCredits(
  apiKey: string,
  fallbackRateRp = RUNCOMPUTER_DEFAULT_RATE_RP
): Promise<
  | { ok: true; balance: RuncomputerBalanceInfo }
  | { ok: false; status: number; error: string }
> {
  const endpoints = ['/credits', '/balance', '/me'];
  let lastError: { status: number; error: string } = {
    status: 502,
    error: 'Tidak dapat terhubung ke server RunComputer.',
  };

  for (const path of endpoints) {
    const targetUrl = validateAllowedUrl(`${RUNCOMPUTER_API_BASE_URL}${path}`);
    if (!targetUrl) continue;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const res = await fetch(targetUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'x-api-key': apiKey,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.status === 401) {
        return {
          ok: false,
          status: 401,
          error: 'API key RunComputer tidak valid atau sudah dicabut.',
        };
      }
      if (res.status === 403) {
        lastError = {
          status: 403,
          error: 'API key RunComputer tidak memiliki izin mengecek saldo.',
        };
        continue;
      }
      if (res.status === 404 || res.status === 405) {
        lastError = {
          status: res.status,
          error: `Endpoint saldo RunComputer tidak tersedia (HTTP ${res.status}).`,
        };
        continue;
      }
      if (!res.ok) {
        lastError = {
          status: res.status,
          error: `Gagal memeriksa saldo RunComputer (HTTP ${res.status}).`,
        };
        continue;
      }

      const raw = (await res.json().catch(() => ({}))) as Record<string, any>;
      const balance = parseRuncomputerCreditsPayload(raw, fallbackRateRp);

      // If /credits returned positive balance OR it's the final fallback, return it immediately
      if (balance.balanceUsd > 0 || balance.balanceIdr > 0 || path === '/credits') {
        // If /credits parsed as $0, peek at /balance once just in case another endpoint has it
        if (path === '/credits' && balance.balanceUsd === 0 && balance.balanceIdr === 0) {
          lastError = { status: 200, error: '' };
          const altUrl = validateAllowedUrl(`${RUNCOMPUTER_API_BASE_URL}/balance`);
          if (altUrl) {
            try {
              const altCtrl = new AbortController();
              const altTimer = setTimeout(() => altCtrl.abort(), 5000);
              const altRes = await fetch(altUrl, {
                method: 'GET',
                headers: {
                  Authorization: `Bearer ${apiKey}`,
                  'x-api-key': apiKey,
                  Accept: 'application/json',
                },
                signal: altCtrl.signal,
              });
              clearTimeout(altTimer);
              if (altRes.ok) {
                const altRaw = (await altRes.json().catch(() => ({}))) as Record<string, any>;
                const altBalance = parseRuncomputerCreditsPayload(altRaw, fallbackRateRp);
                if (altBalance.balanceUsd > 0 || altBalance.balanceIdr > 0) {
                  return { ok: true, balance: altBalance };
                }
              }
            } catch {
              // ignore alt failure
            }
          }
        }
        return { ok: true, balance };
      }
    } catch (err: any) {
      clearTimeout(timer);
      if (err?.name === 'AbortError') {
        lastError = { status: 504, error: 'Koneksi ke RunComputer timeout. Coba lagi.' };
      } else {
        lastError = { status: 502, error: 'Tidak dapat terhubung ke server RunComputer.' };
      }
    }
  }

  return { ok: false, status: lastError.status, error: lastError.error };
}

export async function fetchRuncomputerCatalog(
  apiKey?: string,
  forceRefresh = false
): Promise<RuncomputerCatalogCacheEntry> {
  if (!forceRefresh && cachedCatalog && Date.now() - cachedCatalog.fetchedAt < CATALOG_TTL_MS) {
    return { ...cachedCatalog, source: 'cache' };
  }
  if (catalogInFlight && !forceRefresh) {
    return catalogInFlight;
  }

  const run = (async (): Promise<RuncomputerCatalogCacheEntry> => {
    // Always load live homepage prices (~80 models) in parallel so every model has real USD pricing
    const homepagePromise = fetchRuncomputerHomepagePrices(forceRefresh);

    if (apiKey) {
      const targetUrl = validateAllowedUrl(`${RUNCOMPUTER_API_BASE_URL}/models`);
      if (targetUrl) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 9000);
        try {
          const [res, homepageModels] = await Promise.all([
            fetch(targetUrl, {
              method: 'GET',
              headers: {
                Authorization: `Bearer ${apiKey}`,
                'x-api-key': apiKey,
                Accept: 'application/json',
              },
              signal: controller.signal,
            }),
            homepagePromise,
          ]);
          clearTimeout(timer);
          if (res.ok) {
            const data = (await res.json().catch(() => ({}))) as Record<string, any>;
            const list = Array.isArray(data?.data)
              ? data.data
              : Array.isArray(data?.models)
                ? data.models
                : [];
            const homeMap = new Map(homepageModels.map((hm) => [hm.id.toLowerCase(), hm]));
            const parsed: RuncomputerModelMeta[] = list
              .map((item: any) => {
                if (!item || typeof item !== 'object') return null;
                const meta = parseRawModelEntry(item);
                if (!meta) return null;
                const hm = homeMap.get(meta.id.toLowerCase());
                if (hm) {
                  const hasLiveApiPrice = meta.priceVerified && (meta.priceInput > 0 || meta.priceOutput > 0);
                  return {
                    ...meta,
                    name: hm.name || meta.name,
                    billingType: hm.billingType || meta.billingType,
                    priceInput: hasLiveApiPrice ? meta.priceInput : hm.priceInput,
                    priceCacheRead: hasLiveApiPrice && meta.priceCacheRead > 0 ? meta.priceCacheRead : hm.priceCacheRead,
                    priceOutput: hasLiveApiPrice ? meta.priceOutput : hm.priceOutput,
                    ...(hm.pricePerUnitUsd !== undefined && meta.pricePerUnitUsd === undefined
                      ? { pricePerUnitUsd: hm.pricePerUnitUsd }
                      : {}),
                    discountPct: meta.discountPct ?? hm.discountPct,
                    priceVerified: true,
                    free: hm.free || meta.free,
                  };
                }
                return meta;
              })
              .filter((x: RuncomputerModelMeta | null): x is RuncomputerModelMeta => Boolean(x));

            if (parsed.length > 0) {
              // Prioritize verified priced token models first, push unpriced/router models lower
              parsed.sort((a, b) => {
                if (a.billingType !== b.billingType) {
                  return a.billingType === 'token' ? -1 : b.billingType === 'token' ? 1 : 0;
                }
                const aPriced = a.priceVerified && (a.priceInput > 0 || a.priceOutput > 0);
                const bPriced = b.priceVerified && (b.priceInput > 0 || b.priceOutput > 0);
                if (aPriced !== bPriced) return aPriced ? -1 : 1;
                if (a.id === RUNCOMPUTER_DEFAULT_MODEL) return -1;
                if (b.id === RUNCOMPUTER_DEFAULT_MODEL) return 1;
                return a.name.localeCompare(b.name);
              });
              cachedCatalog = {
                models: parsed,
                fetchedAt: Date.now(),
                source: 'live',
              };
              return cachedCatalog;
            }
          }
        } catch {
          clearTimeout(timer);
        }
      }
    }

    const homepageModels = await homepagePromise;
    if (homepageModels.length > 0) {
      cachedCatalog = {
        models: homepageModels,
        fetchedAt: Date.now(),
        source: 'live',
      };
      return cachedCatalog;
    }

    if (cachedCatalog) return { ...cachedCatalog, source: 'cache' };
    return {
      models: buildBaselineCatalog(),
      fetchedAt: Date.now(),
      source: 'fallback',
    };
  })();

  catalogInFlight = run.finally(() => {
    if (catalogInFlight === run) catalogInFlight = null;
  });
  return catalogInFlight;
}

function recordModelSuccess(modelId: string, latencyMs: number) {
  runcomputerModelHealth.set(modelId, {
    latencyMs,
    failCount: 0,
    cooldownUntil: 0,
    lastSuccessAt: Date.now(),
  });
}

function recordModelFailure(modelId: string, cooldownMs = 60_000) {
  const prev = runcomputerModelHealth.get(modelId);
  runcomputerModelHealth.set(modelId, {
    latencyMs: prev?.latencyMs ?? 0,
    failCount: (prev?.failCount ?? 0) + 1,
    cooldownUntil: Date.now() + cooldownMs,
    lastSuccessAt: prev?.lastSuccessAt ?? 0,
  });
}

function isModelCoolingDown(modelId: string, nowMs = Date.now()): boolean {
  const st = runcomputerModelHealth.get(modelId);
  return Boolean(st && st.cooldownUntil > nowMs);
}

function toDateKeyUtc(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function sanitizeDateParam(raw: string | null, fallback: string): string {
  const v = (raw || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : fallback;
}

function aggregateUsageLogs(
  logs: RuncomputerUsageSessionEntry[],
  since: string,
  until: string
): RuncomputerUsageRow[] {
  const grouped = new Map<string, RuncomputerUsageRow>();
  for (const item of logs) {
    if (item.dateKey < since || item.dateKey > until) continue;
    const key = `${item.model}::${item.resolved}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.requests += 1;
      existing.prompt_tokens += item.promptTokens;
      existing.cached_tokens += item.cachedTokens;
      existing.completion_tokens += item.completionTokens;
      existing.cost_usd += item.costUsd;
    } else {
      grouped.set(key, {
        model: item.model,
        resolved: item.resolved,
        requests: 1,
        prompt_tokens: item.promptTokens,
        cached_tokens: item.cachedTokens,
        completion_tokens: item.completionTokens,
        cost_usd: item.costUsd,
      });
    }
  }
  return Array.from(grouped.values()).sort((a, b) => b.cost_usd - a.cost_usd);
}

export async function handleRuncomputerModels(
  req: Request,
  url: URL,
  env?: Env
): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const force = url.searchParams.get('refresh') === 'true';
  const session = await resolveSessionFromRequest(req, env, false);
  const catalog = await fetchRuncomputerCatalog(session?.record.apiKey, force);
  return buildJsonResponse(req, {
    status: true,
    source: catalog.source,
    fetchedAt: catalog.fetchedAt,
    dashboardUrl: RUNCOMPUTER_DASHBOARD_URL,
    docsUrl: RUNCOMPUTER_DOCS_URL,
    gatewayUrl: RUNCOMPUTER_API_BASE_URL,
    rateRp: session?.record.lastBalance?.rateRp || RUNCOMPUTER_DEFAULT_RATE_RP,
    totalModels: catalog.models.length,
    models: catalog.models,
  });
}

export async function handleRuncomputerModelPrice(req: Request, url: URL): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const modelId = sanitizeModelId(url.searchParams.get('model'));
  if (!modelId) {
    return buildErrorResponse(req, 'Parameter model tidak valid.', 400);
  }
  const scraped = await scrapePublicRuncomputerModelPrice(modelId);
  if (scraped) {
    // Also update cachedCatalog entry if present
    if (cachedCatalog) {
      const idx = cachedCatalog.models.findIndex((m) => m.id.toLowerCase() === modelId.toLowerCase());
      if (idx >= 0) {
        cachedCatalog.models[idx] = {
          ...cachedCatalog.models[idx],
          priceInput: scraped.priceInput,
          priceCacheRead: scraped.priceCacheRead,
          priceOutput: scraped.priceOutput,
          discountPct: scraped.discountPct ?? cachedCatalog.models[idx].discountPct,
          priceVerified: true,
        };
      }
    }
    return buildJsonResponse(req, {
      status: true,
      source: 'live',
      model: modelId,
      priceInput: scraped.priceInput,
      priceCacheRead: scraped.priceCacheRead,
      priceOutput: scraped.priceOutput,
      discountPct: scraped.discountPct,
    });
  }
  const baseline = RUNCOMPUTER_BASELINE_PRICES[modelId.toLowerCase()];
  if (baseline) {
    return buildJsonResponse(req, {
      status: true,
      source: 'baseline',
      model: modelId,
      priceInput: baseline.input,
      priceCacheRead: baseline.cache,
      priceOutput: baseline.output,
      discountPct: baseline.discount,
    });
  }
  return buildJsonResponse(req, {
    status: false,
    source: 'unknown',
    model: modelId,
  });
}

export async function handleRuncomputerLogin(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  if (!isCsrfSafeMutation(req)) {
    return buildErrorResponse(req, 'Permintaan lintas origin ditolak.', 403);
  }
  let apiKey = '';
  try {
    const body = (await req.json()) as Record<string, any>;
    apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
  } catch {
    return buildErrorResponse(req, 'Payload login RunComputer tidak valid.', 400);
  }

  if (!apiKey || apiKey.length < 8 || apiKey.length > 256 || /\s/.test(apiKey)) {
    return buildErrorResponse(req, 'Format API key RunComputer tidak valid.', 400);
  }

  const credRes = await fetchRuncomputerCredits(apiKey, RUNCOMPUTER_DEFAULT_RATE_RP);
  if (!credRes.ok) {
    const fail = credRes as { ok: false; status: number; error: string };
    return buildErrorResponse(req, fail.error, fail.status);
  }

  const previous = await resolveSessionFromRequest(req, env, false);
  if (previous) {
    await deleteUsageLogs(previous.record.sessionId);
  }

  // Also refresh live model catalog using the newly verified API key (free endpoint)
  const catalog = await fetchRuncomputerCatalog(apiKey, true);

  const now = Date.now();
  const maskedKey = maskRuncomputerKey(apiKey);
  const record: RuncomputerSessionRecord = {
    sessionId: generateSessionId(),
    apiKey,
    maskedKey,
    createdAt: now,
    lastUsedAt: now,
    lastBalance: credRes.balance,
    usageLogs: [],
  };

  const sealed = await reSealSessionResponseHeaders(req, record, env);
  if (!sealed.sessionToken) {
    return buildErrorResponse(req, 'Gagal mengenkripsi sesi RunComputer pada server.', 500);
  }

  return buildJsonResponse(
    req,
    {
      status: true,
      ok: true,
      connected: true,
      sessionToken: sealed.sessionToken,
      maskedKey,
      balance: credRes.balance,
      modelsCount: catalog.models.length,
      models: catalog.models,
      catalogSource: catalog.source,
      dashboardUrl: RUNCOMPUTER_DASHBOARD_URL,
      docsUrl: RUNCOMPUTER_DOCS_URL,
      gatewayUrl: RUNCOMPUTER_API_BASE_URL,
    },
    200,
    sealed.setCookieHeader ? { 'Set-Cookie': sealed.setCookieHeader } : {}
  );
}

export async function handleRuncomputerStatus(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const session = await resolveSessionFromRequest(req, env, false);
  if (!session) {
    return buildJsonResponse(req, {
      status: true,
      connected: false,
      reason: 'no_session',
      maskedKey: null,
      balance: null,
      dashboardUrl: RUNCOMPUTER_DASHBOARD_URL,
      docsUrl: RUNCOMPUTER_DOCS_URL,
    });
  }

  const credRes = await fetchRuncomputerCredits(
    session.record.apiKey,
    session.record.lastBalance?.rateRp || RUNCOMPUTER_DEFAULT_RATE_RP
  );
  if (!credRes.ok) {
    const fail = credRes as { ok: false; status: number; error: string };
    if (fail.status === 401) {
      await deleteUsageLogs(session.record.sessionId);
      return buildJsonResponse(
        req,
        {
          status: false,
          connected: false,
          reason: 'invalid_key',
          error: fail.error,
          message: fail.error,
          dashboardUrl: RUNCOMPUTER_DASHBOARD_URL,
        },
        401,
        { 'Set-Cookie': buildClearSessionCookieHeader(req) }
      );
    }
    const kept = await reSealSessionResponseHeaders(req, session.record, env);
    return buildJsonResponse(
      req,
      {
        status: true,
        connected: true,
        sessionToken: kept.sessionToken || session.token,
        maskedKey: session.record.maskedKey,
        balance: session.record.lastBalance,
        warning: fail.error,
        dashboardUrl: RUNCOMPUTER_DASHBOARD_URL,
        docsUrl: RUNCOMPUTER_DOCS_URL,
      },
      200,
      kept.setCookieHeader ? { 'Set-Cookie': kept.setCookieHeader } : {}
    );
  }

  session.record.lastBalance = credRes.balance;
  const refreshed = await reSealSessionResponseHeaders(req, session.record, env);
  return buildJsonResponse(
    req,
    {
      status: true,
      connected: true,
      sessionToken: refreshed.sessionToken || session.token,
      maskedKey: session.record.maskedKey,
      balance: credRes.balance,
      dashboardUrl: RUNCOMPUTER_DASHBOARD_URL,
      docsUrl: RUNCOMPUTER_DOCS_URL,
    },
    200,
    refreshed.setCookieHeader ? { 'Set-Cookie': refreshed.setCookieHeader } : {}
  );
}

export async function handleRuncomputerLogout(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  if (!isCsrfSafeMutation(req)) {
    return buildErrorResponse(req, 'Permintaan lintas origin ditolak.', 403);
  }
  const session = await resolveSessionFromRequest(req, env, false);
  if (session) {
    await deleteUsageLogs(session.record.sessionId);
  }
  return buildJsonResponse(
    req,
    { status: true, ok: true, connected: false },
    200,
    { 'Set-Cookie': buildClearSessionCookieHeader(req) }
  );
}

export async function handleRuncomputerCheckModel(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  if (!isCsrfSafeMutation(req)) {
    return buildErrorResponse(req, 'Permintaan lintas origin ditolak.', 403);
  }
  const session = await resolveSessionFromRequest(req, env, false);
  if (!session) {
    return buildErrorResponse(req, 'Silakan login dengan API key RunComputer terlebih dahulu.', 401);
  }

  let requestedModel = '';
  try {
    const body = (await req.json()) as Record<string, any>;
    requestedModel = sanitizeModelId(body?.model);
  } catch {
    // fallback below
  }

  const targetModel = requestedModel || RUNCOMPUTER_DEFAULT_MODEL;
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(`${RUNCOMPUTER_API_BASE_URL}/models`, {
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
    if (ok) recordModelSuccess(targetModel, latencyMs);
    return buildJsonResponse(req, {
      status: ok,
      ok,
      model: targetModel,
      latencyMs,
      message: ok ? 'Online' : 'Offline',
    });
  } catch {
    clearTimeout(timer);
    return buildJsonResponse(req, {
      status: false,
      ok: false,
      model: targetModel,
      latencyMs: Math.max(1, Date.now() - startedAt),
      message: 'Offline',
    });
  }
}

export async function handleRuncomputerUsage(
  req: Request,
  url: URL,
  env?: Env
): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const session = await resolveSessionFromRequest(req, env, true);
  if (!session) {
    return buildErrorResponse(req, 'Silakan login dengan API key RunComputer terlebih dahulu.', 401);
  }

  const now = new Date();
  const defaultUntil = toDateKeyUtc(now);
  const startDefault = new Date(now);
  startDefault.setUTCDate(startDefault.getUTCDate() - 29);
  const defaultSince = toDateKeyUtc(startDefault);

  const since = sanitizeDateParam(url.searchParams.get('since'), defaultSince);
  const until = sanitizeDateParam(url.searchParams.get('until'), defaultUntil);
  const safeSince = since <= until ? since : until;
  const safeUntil = since <= until ? until : since;

  const rateRp = session.record.lastBalance?.rateRp || RUNCOMPUTER_DEFAULT_RATE_RP;
  const rows = aggregateUsageLogs(session.record.usageLogs, safeSince, safeUntil);

  const totals = rows.reduce(
    (acc, r) => {
      acc.requests += r.requests;
      acc.prompt_tokens += r.prompt_tokens;
      acc.cached_tokens += r.cached_tokens;
      acc.completion_tokens += r.completion_tokens;
      acc.cost_usd += r.cost_usd;
      return acc;
    },
    { requests: 0, prompt_tokens: 0, cached_tokens: 0, completion_tokens: 0, cost_usd: 0 }
  );

  return buildJsonResponse(req, {
    status: true,
    source: 'session',
    since: safeSince,
    until: safeUntil,
    rateRp,
    rows,
    totals: {
      ...totals,
      total_tokens: totals.prompt_tokens + totals.completion_tokens,
      cost_idr: Math.round(totals.cost_usd * rateRp),
    },
    checkedAt: Date.now(),
  });
}

function buildCandidateModels(
  catalog: RuncomputerCatalogCacheEntry,
  primaryModelId: string
): RuncomputerModelMeta[] {
  const tokenModels = catalog.models.filter((m) => m.billingType === 'token');
  const byId = new Map(tokenModels.map((m) => [m.id, m]));
  const primary = byId.get(primaryModelId) || {
    id: primaryModelId,
    name: formatModelDisplayName(primaryModelId),
    vendor: inferVendorFromModelId(primaryModelId),
    tier: 'balanced',
    billingType: 'token' as const,
    priceInput: RUNCOMPUTER_BASELINE_PRICES[primaryModelId.toLowerCase()]?.input || 0,
    priceCacheRead: RUNCOMPUTER_BASELINE_PRICES[primaryModelId.toLowerCase()]?.cache || 0,
    priceOutput: RUNCOMPUTER_BASELINE_PRICES[primaryModelId.toLowerCase()]?.output || 0,
    priceVerified: Boolean(RUNCOMPUTER_BASELINE_PRICES[primaryModelId.toLowerCase()]),
    maxInput: 128_000,
    maxOutput: 16_384,
    free: false,
    blurb: '',
  };

  const backups = [
    'deepseek-v4.1-flash-1214',
    'claude-haiku-5-5',
    'gemini-3.5-flash',
    'deepseek-v4.1-flash',
  ]
    .filter((id) => id !== primary.id && !isModelCoolingDown(id))
    .map((id) => byId.get(id))
    .filter((x): x is RuncomputerModelMeta => Boolean(x))
    .slice(0, 2);

  return [primary, ...backups];
}

function parseSseCompletionText(rawBody: string): {
  text: string;
  resolvedModel?: string;
  promptTokens: number;
  cachedTokens: number;
  completionTokens: number;
} {
  let content = '';
  let reasoning = '';
  let resolvedModel: string | undefined;
  let promptTokens = 0;
  let cachedTokens = 0;
  let completionTokens = 0;

  for (const line of rawBody.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const parsed = JSON.parse(payload) as Record<string, any>;
      if (typeof parsed?.model === 'string' && parsed.model.trim()) {
        resolvedModel = parsed.model.trim();
      }
      const delta = parsed?.choices?.[0]?.delta;
      if (typeof delta?.content === 'string') content += delta.content;
      if (typeof delta?.reasoning_content === 'string') reasoning += delta.reasoning_content;
      if (parsed?.usage) {
        if (Number(parsed.usage.prompt_tokens) > 0) promptTokens = Number(parsed.usage.prompt_tokens);
        if (Number(parsed.usage.completion_tokens) > 0) completionTokens = Number(parsed.usage.completion_tokens);
        const cTok =
          Number(parsed.usage.prompt_tokens_details?.cached_tokens) ||
          Number(parsed.usage.cache_read_input_tokens) ||
          0;
        if (cTok > 0) cachedTokens = cTok;
      }
    } catch {
      // skip malformed SSE chunk
    }
  }

  return {
    text: (content.trim() || reasoning.trim()),
    resolvedModel,
    promptTokens,
    cachedTokens,
    completionTokens,
  };
}

async function extractSafeUpstreamError(res: Response): Promise<string> {
  try {
    const raw = await res.text();
    if (!raw) return '';
    try {
      const json = JSON.parse(raw) as Record<string, any>;
      const msg =
        (typeof json?.error?.message === 'string' && json.error.message) ||
        (typeof json?.error === 'string' && json.error) ||
        (typeof json?.message === 'string' && json.message) ||
        '';
      if (msg) {
        return msg.replace(/<[^>]+>/g, '').trim().slice(0, 180);
      }
    } catch {
      // ignore non-JSON HTML error bodies
    }
  } catch {
    // ignore read failure
  }
  return '';
}

async function callRuncomputerCompletionOnce(params: {
  apiKey: string;
  model: RuncomputerModelMeta;
  prompt: string;
  systemPrompt: string;
  parentSignal?: AbortSignal;
  timeoutMs: number;
}): Promise<
  | {
      ok: true;
      text: string;
      resolvedModel: string;
      promptTokens: number;
      cachedTokens: number;
      completionTokens: number;
      elapsedMs: number;
    }
  | { ok: false; status: number; error: string; fatalAuthOrBilling?: boolean; retryable?: boolean }
> {
  const { apiKey, model, prompt, systemPrompt, parentSignal, timeoutMs } = params;
  const startedAt = Date.now();
  const isReasoningModel = /^(?:o1|o3|o4)(?:[-.]|$)/i.test(model.id);

  const attempt = async (mode: 'standard' | 'minimal') => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    parentSignal?.addEventListener('abort', onAbort, { once: true });

    const messages =
      mode === 'standard' && !isReasoningModel
        ? [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: prompt },
          ]
        : [{ role: 'user', content: `${systemPrompt}\n\n${prompt}` }];

    const body: Record<string, any> = {
      model: model.id,
      messages,
      stream: false,
    };
    if (mode === 'standard' && !isReasoningModel) {
      body.temperature = 0.45;
      body.max_tokens = Math.min(2048, model.maxOutput > 0 ? model.maxOutput : 2048);
    }

    try {
      const res = await fetch(`${RUNCOMPUTER_API_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
      return { res };
    } catch (err: any) {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
      return { err };
    }
  };

  let out = await attempt(isReasoningModel ? 'minimal' : 'standard');
  if ('res' in out && (out.res.status === 400 || out.res.status === 422) && !isReasoningModel) {
    out = await attempt('minimal');
  }
  // Per https://runcomputer.id/docs: retry temporary errors (429 / 503) with growing delay (1s)
  if (
    'res' in out &&
    (out.res.status === 429 || out.res.status === 503) &&
    !parentSignal?.aborted
  ) {
    await new Promise((r) => setTimeout(r, 1000));
    if (!parentSignal?.aborted) {
      out = await attempt(isReasoningModel ? 'minimal' : 'standard');
    }
  }

  if ('err' in out) {
    const isAbort = out.err?.name === 'AbortError';
    if (parentSignal?.aborted) {
      return { ok: false, status: 499, error: 'Permintaan dibatalkan oleh klien.' };
    }
    recordModelFailure(model.id, 30_000);
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      error: isAbort
        ? 'Permintaan ke RunComputer timeout. Silakan coba lagi.'
        : 'Koneksi ke server RunComputer gagal.',
      retryable: true,
    };
  }

  const { res } = out;
  if (res.status === 401) {
    return {
      ok: false,
      status: 401,
      error: 'API key RunComputer tidak valid atau sudah dicabut. Silakan login ulang di Pengaturan AI.',
      fatalAuthOrBilling: true,
    };
  }
  if (res.status === 402) {
    return {
      ok: false,
      status: 402,
      error: 'Saldo atau batas budget API key RunComputer tidak mencukupi. Top up di runcomputer.id/dashboard.',
      fatalAuthOrBilling: true,
    };
  }
  if (res.status === 403) {
    recordModelFailure(model.id, 120_000);
    return {
      ok: false,
      status: 403,
      error: 'Akses model RunComputer ditolak untuk API key ini.',
      retryable: true,
    };
  }
  if (res.status === 404 || res.status === 429 || res.status >= 500) {
    const upstreamMsg = await extractSafeUpstreamError(res);
    recordModelFailure(model.id, res.status === 429 ? 45_000 : 90_000);
    return {
      ok: false,
      status: res.status >= 500 ? 502 : res.status,
      error: upstreamMsg
        ? `RunComputer (${model.name}): ${upstreamMsg}`
        : res.status === 404
          ? `Model RunComputer "${model.id}" tidak tersedia.`
          : res.status === 429
            ? 'Batas permintaan RunComputer tercapai sementara. Coba lagi sebentar.'
            : res.status === 503
              ? `Model ${model.name} sedang sibuk sementara (503). Coba model lain.`
              : `Server RunComputer gagal merespons (HTTP ${res.status}).`,
      retryable: true,
    };
  }
  if (!res.ok) {
    const upstreamMsg = await extractSafeUpstreamError(res);
    return {
      ok: false,
      status: res.status,
      error: upstreamMsg
        ? `RunComputer (${model.name}): ${upstreamMsg}`
        : `Server RunComputer gagal merespons (HTTP ${res.status}).`,
      retryable: false,
    };
  }

  const rawBody = await res.text().catch(() => '');
  let text = '';
  let resolvedModel = model.id;
  let promptTokens = 0;
  let completionTokens = 0;
  let cachedTokens = 0;

  if (rawBody.trim().startsWith('data:')) {
    const sse = parseSseCompletionText(rawBody);
    text = sse.text;
    if (sse.resolvedModel) resolvedModel = sse.resolvedModel;
    promptTokens = sse.promptTokens;
    cachedTokens = sse.cachedTokens;
    completionTokens = sse.completionTokens;
  } else {
    let data: Record<string, any> = {};
    try {
      data = JSON.parse(rawBody || '{}') as Record<string, any>;
    } catch {
      data = {};
    }
    const choice0 = data?.choices?.[0];
    const msg = choice0?.message;
    const rawContent = msg?.content;
    text =
      typeof rawContent === 'string' && rawContent.trim()
        ? rawContent.trim()
        : Array.isArray(rawContent)
          ? rawContent
              .map((part: any) =>
                typeof part === 'string' ? part : typeof part?.text === 'string' ? part.text : ''
              )
              .join('')
              .trim()
          : typeof choice0?.text === 'string' && choice0.text.trim()
            ? choice0.text.trim()
            : typeof data?.output_text === 'string' && data.output_text.trim()
              ? data.output_text.trim()
              : typeof msg?.reasoning_content === 'string'
                ? msg.reasoning_content.trim()
                : '';
    if (typeof data?.model === 'string' && data.model.trim()) {
      resolvedModel = data.model.trim();
    }
    promptTokens = Number(data?.usage?.prompt_tokens) || 0;
    completionTokens = Number(data?.usage?.completion_tokens) || 0;
    cachedTokens =
      Number(data?.usage?.prompt_tokens_details?.cached_tokens) ||
      Number(data?.usage?.cache_read_input_tokens) ||
      0;
  }

  if (!text || text.length < 3) {
    recordModelFailure(model.id, 45_000);
    return {
      ok: false,
      status: 502,
      error: 'Respons dari RunComputer kosong atau terlalu singkat. Coba model lain.',
      retryable: true,
    };
  }

  const elapsedMs = Math.max(1, Date.now() - startedAt);
  recordModelSuccess(model.id, elapsedMs);

  return {
    ok: true,
    text,
    resolvedModel,
    promptTokens,
    cachedTokens,
    completionTokens,
    elapsedMs,
  };
}

export async function generateWithRuncomputer(
  req: Request,
  prompt: string,
  requestedModel?: string,
  options: { env?: Env; systemPrompt?: string } = {}
): Promise<
  | {
      ok: true;
      text: string;
      model: string;
      modelName: string;
      fallbackFrom?: string;
      elapsedMs: number;
      balance: RuncomputerBalanceInfo | null;
      promptTokens?: number;
      cachedTokens?: number;
      completionTokens?: number;
      costUsd?: number;
      costIdr?: number;
      setCookieHeader?: string;
      sessionToken?: string | null;
    }
  | { ok: false; status: number; error: string; setCookieHeader?: string }
> {
  if (!isCsrfSafeMutation(req)) {
    return { ok: false, status: 403, error: 'Permintaan lintas origin ditolak.' };
  }

  const session = await resolveSessionFromRequest(req, options.env, true);
  if (!session) {
    return {
      ok: false,
      status: 401,
      error: 'Belum login RunComputer. Buka Pengaturan AI lalu masukkan API key RunComputer Anda.',
    };
  }

  const catalog = await fetchRuncomputerCatalog(session.record.apiKey, false);
  const safeRequested = sanitizeModelId(requestedModel);
  const defaultModelId =
    catalog.models.find((m) => m.id === RUNCOMPUTER_DEFAULT_MODEL)?.id ||
    catalog.models.find((m) => m.billingType === 'token')?.id ||
    RUNCOMPUTER_DEFAULT_MODEL;
  const primaryModelId = safeRequested || defaultModelId;
  const candidateModels = buildCandidateModels(catalog, primaryModelId);
  const systemPrompt = (options.systemPrompt || MASTERFX_MENTOR_SYSTEM_PROMPT).trim();

  let lastError: { status: number; error: string } = {
    status: 502,
    error: 'Server RunComputer gagal merespons. Silakan coba lagi.',
  };

  for (let i = 0; i < candidateModels.length; i++) {
    if (i > 0 && (lastError.status === 429 || lastError.status === 502 || lastError.status === 503)) {
      await new Promise((r) => setTimeout(r, i === 1 ? 1000 : 1500));
    }
    const candidate = candidateModels[i];
    const result = await callRuncomputerCompletionOnce({
      apiKey: session.record.apiKey,
      model: candidate,
      prompt,
      systemPrompt,
      parentSignal: req.signal,
      timeoutMs: i === 0 ? 14_000 : 10_000,
    });

    if (result.ok) {
      const freshInput = Math.max(0, result.promptTokens - result.cachedTokens);
      const costUsd =
        (freshInput / 1_000_000) * (candidate.priceInput || 0) +
        (result.cachedTokens / 1_000_000) * (candidate.priceCacheRead || candidate.priceInput || 0) +
        (result.completionTokens / 1_000_000) * (candidate.priceOutput || 0);

      if (result.promptTokens > 0 || result.completionTokens > 0) {
        session.record.usageLogs.push({
          dateKey: toDateKeyUtc(new Date()),
          model: candidate.id,
          resolved: result.resolvedModel,
          promptTokens: result.promptTokens,
          cachedTokens: result.cachedTokens,
          completionTokens: result.completionTokens,
          costUsd,
        });
        await saveUsageLogs(session.record.sessionId, session.record.usageLogs, options.env);
      }

      // Non-blocking fast credit refresh so chat response never hangs or times out
      let freshBalance: RuncomputerBalanceInfo | null = null;
      try {
        const credRes = await Promise.race([
          fetchRuncomputerCredits(
            session.record.apiKey,
            session.record.lastBalance?.rateRp || RUNCOMPUTER_DEFAULT_RATE_RP
          ),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 3_500)),
        ]);
        if (credRes && credRes.ok) {
          freshBalance = credRes.balance;
          session.record.lastBalance = credRes.balance;
        }
      } catch {
        // ignore credit refresh failure — client can refresh asynchronously
      }

      const rateRp = session.record.lastBalance?.rateRp || RUNCOMPUTER_DEFAULT_RATE_RP;
      const refreshed = await reSealSessionResponseHeaders(req, session.record, options.env);

      return {
        ok: true,
        text: result.text,
        model: candidate.id,
        modelName: candidate.name || candidate.id,
        ...(candidate.id !== primaryModelId ? { fallbackFrom: primaryModelId } : {}),
        elapsedMs: result.elapsedMs,
        balance: freshBalance || session.record.lastBalance,
        promptTokens: result.promptTokens || undefined,
        cachedTokens: result.cachedTokens || undefined,
        completionTokens: result.completionTokens || undefined,
        costUsd: costUsd > 0 ? costUsd : undefined,
        costIdr: costUsd > 0 ? costUsd * rateRp : undefined,
        setCookieHeader: refreshed.setCookieHeader,
        sessionToken: refreshed.sessionToken,
      };
    }

    const fail = result as {
      ok: false;
      status: number;
      error: string;
      fatalAuthOrBilling?: boolean;
      retryable?: boolean;
    };
    lastError = { status: fail.status, error: fail.error };
    if (fail.fatalAuthOrBilling) {
      if (fail.status === 401) {
        await deleteUsageLogs(session.record.sessionId);
        return {
          ok: false,
          status: 401,
          error: fail.error,
          setCookieHeader: buildClearSessionCookieHeader(req),
        };
      }
      return { ok: false, status: fail.status, error: fail.error };
    }
    if (!fail.retryable || req.signal?.aborted) {
      return { ok: false, status: fail.status, error: fail.error };
    }
  }

  return { ok: false, status: lastError.status, error: lastError.error };
}
