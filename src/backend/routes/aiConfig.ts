import { Env } from '../types';

export type AiEngineType = 'masterfx' | 'deatcode';

export const DEATCODE_CONSOLE_BASE = 'https://console.deatcode.com';
export const DEATCODE_DEFAULT_GATEWAY = 'https://copilot.api-github.com/v1';
export const DEATCODE_DEFAULT_MODEL = 'gemini-4-hydrogen';
export const MASTERFX_DEFAULT_MODEL = 'gemini';
export const VALID_MASTERFX_MODELS = new Set([
  'gemini',
  'chatpro',
  'powerbrain',
  'aiw3',
  'concise',
  'openindex',
  'ark',
  'ai-seek',
]);

export function normalizeMasterfxModelId(raw?: string | null): string {
  const key = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!key) return MASTERFX_DEFAULT_MODEL;
  if (key === 'jemini' || key === 'jemini-ai' || key === 'gemini-flash') return 'gemini';
  if (key === 'chatbotai' || key === 'chatbot-ai' || key === 'ai-chatpro') return 'chatpro';
  if (key === 'aiw3-chat') return 'aiw3';
  if (key === 'concise-ai') return 'concise';
  if (key === 'openindex-ai') return 'openindex';
  if (key === 'powerbrain-ai') return 'powerbrain';
  if (key === 'ark-ai') return 'ark';
  if (key === 'aiseek') return 'ai-seek';
  return VALID_MASTERFX_MODELS.has(key) ? key : MASTERFX_DEFAULT_MODEL;
}

export interface MasterfxEndpointMeta {
  id: string;
  name: string;
  baseUrl: string;
  supportsGet: boolean;
}

export const MASTERFX_ENDPOINT_CATALOG: MasterfxEndpointMeta[] = [
  { id: 'gemini', name: 'Google Gemini', baseUrl: 'https://prexzyapis.com/ai/gemini', supportsGet: false },
  { id: 'chatpro', name: 'Swift AI Chat', baseUrl: 'https://prexzyapis.com/ai/chatpro', supportsGet: true },
  { id: 'powerbrain', name: 'PowerBrain AI', baseUrl: 'https://prexzyapis.com/ai/powerbrain', supportsGet: true },
  { id: 'aiw3', name: 'AIW3 Chat', baseUrl: 'https://prexzyapis.com/ai/aiw3', supportsGet: true },
  { id: 'concise', name: 'Concise AI', baseUrl: 'https://prexzyapis.com/ai/concise', supportsGet: false },
  { id: 'openindex', name: 'OpenIndex AI', baseUrl: 'https://prexzyapis.com/ai/openindex', supportsGet: true },
  { id: 'ark', name: 'Ark AI', baseUrl: 'https://prexzyapis.com/ai/ark', supportsGet: true },
  { id: 'ai-seek', name: 'AI Seek', baseUrl: 'https://prexzyapis.com/ai/ai-seek', supportsGet: true },
];

export const AI_MODEL_READY_MESSAGE = 'Siap Menemani';
export const AI_MODEL_UNREACHABLE_MESSAGE = 'AI Tidak Bisa Di Hubungi';

export const MASTERFX_INVALID_RESPONSE_REGEX =
  /rate\s*limit|too\s*many\s*requests|quota\s*exceeded|ip\s*limit|ip\s*blocked|bad\s*gateway|502\s*bad\s*gateway|daily\s*usage\s*limit|tidak\s*dapat\s*memberikan\s*analisis\s*pasar\s*keuangan|belum\s*memiliki\s*data\s*harga\s*real-time|tidak\s*memiliki\s*data\s*harga\s*real-time|tidak\s*memberikan\s*sinyal\s*entry\s*otomatis|\bAIW3claw\b/i;

const masterfxCooldownUntil = new Map<string, number>();
const masterfxLastLatencyMs = new Map<string, number>();
const MASTERFX_COOLDOWN_MS = 45 * 1000;

export function recordMasterfxEndpointSuccess(id: string, latencyMs: number) {
  masterfxCooldownUntil.delete(id);
  if (Number.isFinite(latencyMs) && latencyMs > 0) {
    const prev = masterfxLastLatencyMs.get(id);
    // Exponential moving average keeps fastest healthy models first
    masterfxLastLatencyMs.set(id, prev ? Math.round(prev * 0.4 + latencyMs * 0.6) : Math.round(latencyMs));
  }
}

export function recordMasterfxEndpointFailure(id: string, cooldownMs = MASTERFX_COOLDOWN_MS) {
  masterfxCooldownUntil.set(id, Date.now() + cooldownMs);
}

export function isMasterfxEndpointCoolingDown(id: string, nowMs = Date.now()): boolean {
  return (masterfxCooldownUntil.get(id) || 0) > nowMs;
}

export function getMasterfxEndpointLatency(id: string): number {
  return masterfxLastLatencyMs.get(id) ?? Number.POSITIVE_INFINITY;
}

export const DEATCODE_TOKENS_PER_UNIT = (1000 / 3300) * 1_000_000;
const AI_SESSION_COOKIE_NAME = 'mfx_ai_session';

export interface DeatcodeModelInfo {
  id: string;
  name: string;
  vendor: string;
  api_type?: string;
  tier: string;
  max_input?: number;
  max_output?: number;
  price_input?: number;
  price_output?: number;
  price_cache_read?: number;
  multiplier?: number;
  free?: boolean;
}

export interface AiLocalModelUsage {
  model: string;
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface AiLocalUsageStats {
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  lastUsedAt?: number;
  byModel?: AiLocalModelUsage[];
}

export interface DeatcodeKreditInfo {
  balanceUsd: number;
  balanceIdr: number;
  remainingTokens: number;
  rupiahPerUsd: number;
  hasPaid: boolean;
  plan: string;
  fetchedAt: number;
}

export interface DecryptedAiSession {
  v: 1;
  activeEngine: AiEngineType;
  selectedModel: string;
  masterfxModel?: string;
  apiKey?: string;
  consoleToken?: string;
  email?: string;
  userName?: string;
  gatewayUrl?: string;
  connectedAt: number;
  lowBalanceWarning?: boolean;
  kredit?: DeatcodeKreditInfo;
  localUsage: AiLocalUsageStats;
}

export interface PublicAiSessionView {
  authenticated: boolean;
  hasSession: boolean;
  activeEngine: AiEngineType;
  selectedModel: string;
  masterfxModel: string;
  hasApiKey: boolean;
  maskedApiKey: string | null;
  hasConsoleAuth: boolean;
  user: {
    name: string | null;
    email: string | null;
  };
  gatewayUrl: string;
  connectedAt: number | null;
  lowBalanceWarning: boolean;
  kredit: DeatcodeKreditInfo | null;
  localUsage: AiLocalUsageStats;
}

const FALLBACK_DEATCODE_MODELS: DeatcodeModelInfo[] = [
  { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', vendor: 'Google', tier: 'fast', max_input: 1048576, max_output: 16000 },
  { id: 'gemini-4-neon', name: 'Gemini 4 Neon', vendor: 'Google', tier: 'flagship', max_input: 1048576, max_output: 16000 },
  { id: 'gemini-3.5-flash', name: 'Gemini 3.5 Flash', vendor: 'Google', tier: 'fast', max_input: 1048576, max_output: 16000 },
  { id: 'claude-sonnet-5', name: 'Claude Sonnet 5', vendor: 'Anthropic', tier: 'balanced', max_input: 1048576, max_output: 16000 },
  { id: 'claude-opus-5', name: 'Claude Opus 5', vendor: 'Anthropic', tier: 'flagship', max_input: 1048576, max_output: 16000 },
  { id: 'claude-haiku-5.5', name: 'Claude Haiku 5.5', vendor: 'Anthropic', tier: 'fast', max_input: 1048576, max_output: 16000 },
  { id: 'gpt-5.4', name: 'GPT-5.4', vendor: 'OpenAI', tier: 'flagship', max_input: 1048576, max_output: 16000 },
  { id: 'gpt-5.4-mini', name: 'GPT-5.4 mini', vendor: 'OpenAI', tier: 'fast', max_input: 1048576, max_output: 16000 },
  { id: 'deepseek-pro', name: 'DeepSeek Pro', vendor: 'DeepSeek', tier: 'balanced', max_input: 1048576, max_output: 16000 },
  { id: 'deepseek-flash', name: 'DeepSeek Flash', vendor: 'DeepSeek', tier: 'fast', max_input: 1048576, max_output: 16000 },
  { id: 'grok-4.7', name: 'Grok 4.7', vendor: 'xAI', tier: 'flagship', max_input: 1048576, max_output: 16000 },
];

interface CachedModelsCatalog {
  fetchedAt: number;
  gatewayUrl: string;
  rateRp: number;
  models: DeatcodeModelInfo[];
}

let cachedModelsCatalog: CachedModelsCatalog | null = null;
const MODELS_CACHE_TTL_MS = 5 * 60 * 1000;

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(b64Url: string): Uint8Array {
  const padded = b64Url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64Url.length + 3) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

async function deriveAesGcmKey(env?: Env): Promise<CryptoKey> {
  const procEnv = typeof process !== 'undefined' ? process.env : undefined;
  const rawSecret = [
    env?.AI_SESSION_SECRET,
    env?.JOURNAL_SESSION_SECRET,
    env?.VPS_CREDENTIAL_SECRET,
    procEnv?.AI_SESSION_SECRET,
    procEnv?.JOURNAL_SESSION_SECRET,
    procEnv?.VPS_CREDENTIAL_SECRET,
  ].find((v): v is string => typeof v === 'string' && v.trim().length > 0);

  // Use deterministic project-scoped fallback key when secret env is unset so sessions & Tokscale never vanish across server restarts or Cloudflare Worker isolates
  const secretMaterial = rawSecret
    ? rawSecret.trim()
    : 'mfx-ai-persistent-aes-key-v1-salt-9824f1';
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`mfx-ai-aes256gcm-v1|${secretMaterial}`)
  );
  return globalThis.crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function sealAiSession(session: DecryptedAiSession, env?: Env): Promise<string> {
  const key = await deriveAesGcmKey(env);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify(session));
  const cipher = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return `v1.${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(cipher))}`;
}

export async function unsealAiSession(token: string, env?: Env): Promise<DecryptedAiSession | null> {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  try {
    const iv = base64UrlToBytes(parts[1]);
    const ct = base64UrlToBytes(parts[2]);
    if (iv.byteLength !== 12 || ct.byteLength < 16) return null;
    const key = await deriveAesGcmKey(env);
    const plainBuf = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      key,
      ct as BufferSource
    );
    const parsed = JSON.parse(new TextDecoder().decode(plainBuf));
    if (!parsed || parsed.v !== 1) return null;
    return {
      v: 1,
      activeEngine: parsed.activeEngine === 'deatcode' ? 'deatcode' : 'masterfx',
      selectedModel: typeof parsed.selectedModel === 'string' && parsed.selectedModel.trim()
        ? parsed.selectedModel.trim()
        : DEATCODE_DEFAULT_MODEL,
      masterfxModel: normalizeMasterfxModelId(parsed.masterfxModel),
      apiKey: typeof parsed.apiKey === 'string' && parsed.apiKey.trim() ? parsed.apiKey.trim() : undefined,
      consoleToken:
        typeof parsed.consoleToken === 'string' && parsed.consoleToken.trim()
          ? parsed.consoleToken.trim()
          : undefined,
      email: typeof parsed.email === 'string' ? parsed.email.trim() : undefined,
      userName: typeof parsed.userName === 'string' ? parsed.userName.trim() : undefined,
      gatewayUrl:
        typeof parsed.gatewayUrl === 'string' && parsed.gatewayUrl.trim()
          ? parsed.gatewayUrl.trim()
          : DEATCODE_DEFAULT_GATEWAY,
      connectedAt: Number(parsed.connectedAt) || Date.now(),
      lowBalanceWarning: Boolean(parsed.lowBalanceWarning),
      ...(parsed.kredit && typeof parsed.kredit === 'object'
        ? {
            kredit: {
              balanceUsd: Number(parsed.kredit.balanceUsd) || 0,
              balanceIdr: Number(parsed.kredit.balanceIdr) || 0,
              remainingTokens: Number(parsed.kredit.remainingTokens) || 0,
              rupiahPerUsd: Number(parsed.kredit.rupiahPerUsd) || 1000,
              hasPaid: Boolean(parsed.kredit.hasPaid),
              plan: String(parsed.kredit.plan || ''),
              fetchedAt: Number(parsed.kredit.fetchedAt) || Date.now(),
            },
          }
        : {}),
      localUsage: {
        requests: Number(parsed.localUsage?.requests) || 0,
        promptTokens: Number(parsed.localUsage?.promptTokens) || 0,
        completionTokens: Number(parsed.localUsage?.completionTokens) || 0,
        totalTokens: Number(parsed.localUsage?.totalTokens) || 0,
        ...(parsed.localUsage?.lastUsedAt ? { lastUsedAt: Number(parsed.localUsage.lastUsedAt) } : {}),
        ...(Array.isArray(parsed.localUsage?.byModel)
          ? {
              byModel: parsed.localUsage.byModel.slice(0, 25).map((m: any) => ({
                model: String(m?.model || 'unknown'),
                requests: Number(m?.requests) || 0,
                promptTokens: Number(m?.promptTokens) || 0,
                completionTokens: Number(m?.completionTokens) || 0,
                totalTokens: Number(m?.totalTokens) || 0,
              })),
            }
          : {}),
      },
    };
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (name) out[name] = val;
  }
  return out;
}

export function maskApiKey(key?: string): string | null {
  if (!key) return null;
  const trimmed = key.trim();
  if (trimmed.length <= 8) return '••••••••';
  const prefix = trimmed.slice(0, 4);
  const suffix = trimmed.slice(-4);
  return `${prefix}······${suffix}`;
}

export function toPublicAiSessionView(session: DecryptedAiSession | null): PublicAiSessionView {
  if (!session) {
    return {
      authenticated: false,
      hasSession: false,
      activeEngine: 'masterfx',
      selectedModel: DEATCODE_DEFAULT_MODEL,
      masterfxModel: MASTERFX_DEFAULT_MODEL,
      hasApiKey: false,
      maskedApiKey: null,
      hasConsoleAuth: false,
      user: { name: null, email: null },
      gatewayUrl: DEATCODE_DEFAULT_GATEWAY,
      connectedAt: null,
      lowBalanceWarning: false,
      kredit: null,
      localUsage: { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    };
  }
  const hasApiKey = Boolean(session.apiKey);
  const hasConsoleAuth = Boolean(session.consoleToken);
  return {
    authenticated: hasApiKey || hasConsoleAuth,
    hasSession: true,
    activeEngine: session.activeEngine === 'deatcode' && hasApiKey ? 'deatcode' : 'masterfx',
    selectedModel: session.selectedModel || DEATCODE_DEFAULT_MODEL,
    masterfxModel: normalizeMasterfxModelId(session.masterfxModel),
    hasApiKey,
    maskedApiKey: maskApiKey(session.apiKey),
    hasConsoleAuth,
    user: {
      name: session.userName || null,
      email: session.email || null,
    },
    gatewayUrl: session.gatewayUrl || DEATCODE_DEFAULT_GATEWAY,
    connectedAt: session.connectedAt || null,
    lowBalanceWarning: Boolean(session.lowBalanceWarning),
    kredit: session.kredit || null,
    localUsage: session.localUsage || { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 },
  };
}

export async function resolveAiSessionFromRequest(
  req: Request,
  env?: Env
): Promise<DecryptedAiSession | null> {
  const cookies = parseCookies(req.headers.get('cookie'));
  const cookieToken = cookies[AI_SESSION_COOKIE_NAME];
  if (cookieToken) {
    const decoded = await unsealAiSession(decodeURIComponent(cookieToken), env);
    if (decoded) return decoded;
  }
  const headerToken = req.headers.get('x-ai-session');
  if (headerToken) {
    const decoded = await unsealAiSession(headerToken.trim(), env);
    if (decoded) return decoded;
  }
  return null;
}

function isHttpsRequest(req: Request, url: URL): boolean {
  const xfProto = (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  return xfProto === 'https' || url.protocol === 'https:';
}

export function buildAiSessionCookieHeader(
  sealedToken: string,
  req: Request,
  url: URL,
  maxAgeSeconds = 2592000
): string {
  const secure = isHttpsRequest(req, url);
  const attrs = [
    `${AI_SESSION_COOKIE_NAME}=${encodeURIComponent(sealedToken)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  return attrs.join('; ');
}

export function buildClearAiSessionCookieHeader(req: Request, url: URL): string {
  const secure = isHttpsRequest(req, url);
  const attrs = [`${AI_SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (secure) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  return attrs.join('; ');
}

function getExpectedHostname(req: Request, url: URL): string {
  const forwarded = req.headers.get('x-forwarded-host') || req.headers.get('host') || url.host || '';
  return forwarded.split(',')[0].trim().split(':')[0].toLowerCase();
}

function isSameOriginMutationAllowed(req: Request, url: URL): boolean {
  const origin = req.headers.get('origin');
  const xRequestedWith = req.headers.get('x-requested-with');
  if (xRequestedWith === 'MasterFX') {
    if (!origin) return true;
  }
  if (!origin) return true;
  try {
    const originHost = new URL(origin).hostname.toLowerCase();
    const expectedHost = getExpectedHostname(req, url);
    if (!expectedHost) return true;
    if (originHost === expectedHost) return true;
    const isLocal =
      (originHost === 'localhost' || originHost === '127.0.0.1') &&
      (expectedHost === 'localhost' || expectedHost === '127.0.0.1' || expectedHost === '0.0.0.0');
    return isLocal;
  } catch {
    return false;
  }
}

export function buildAuthenticatedHeaders(
  req: Request,
  url: URL,
  contentType = 'application/json; charset=utf-8',
  extraHeaders: Record<string, string> = {}
): Headers {
  const headers = new Headers();
  headers.set('Content-Type', contentType);
  headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
  headers.set('Vary', 'Origin');

  const origin = req.headers.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).hostname.toLowerCase();
      const expectedHost = getExpectedHostname(req, url);
      const isLocal =
        (originHost === 'localhost' || originHost === '127.0.0.1') &&
        (expectedHost === 'localhost' || expectedHost === '127.0.0.1' || expectedHost === '0.0.0.0');
      if (originHost === expectedHost || isLocal) {
        headers.set('Access-Control-Allow-Origin', origin);
        headers.set('Access-Control-Allow-Credentials', 'true');
        headers.set(
          'Access-Control-Allow-Headers',
          'Content-Type, X-Requested-With, X-AI-Session, X-AI-Engine-Preference, X-MasterFX-Model, Accept'
        );
        headers.set('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      }
    } catch {
      // ignore invalid origin
    }
  }

  for (const [k, v] of Object.entries(extraHeaders)) {
    headers.set(k, v);
  }
  return headers;
}

export function authJsonResponse(
  req: Request,
  url: URL,
  data: any,
  status = 200,
  setCookie?: string
): Response {
  const headers = buildAuthenticatedHeaders(req, url);
  if (setCookie) {
    headers.append('Set-Cookie', setCookie);
  }
  return new Response(JSON.stringify(data), { status, headers });
}

export function authErrorResponse(req: Request, url: URL, message: string, status = 400): Response {
  return authJsonResponse(req, url, { status: 'error', message }, status);
}

export function handleAiOptionsPreflight(req: Request, url: URL): Response {
  const headers = buildAuthenticatedHeaders(req, url);
  return new Response(null, { status: 204, headers });
}

export async function fetchDeatcodeModelsCatalog(forceRefresh = false): Promise<CachedModelsCatalog> {
  if (!forceRefresh && cachedModelsCatalog && Date.now() - cachedModelsCatalog.fetchedAt < MODELS_CACHE_TTL_MS) {
    return cachedModelsCatalog;
  }
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${DEATCODE_CONSOLE_BASE}/api/models`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'MasterFX-Gateway/1.0',
      },
      signal: controller.signal,
    });
    clearTimeout(t);
    if (res.ok) {
      const json: any = await res.json();
      const modelsRaw = Array.isArray(json?.models) ? json.models : [];
      const models: DeatcodeModelInfo[] = modelsRaw
        .filter((m: any) => m && typeof m.id === 'string' && m.id !== 'gambar')
        .map((m: any) => ({
          id: String(m.id),
          name: String(m.name || m.id),
          vendor: String(m.vendor || 'AI'),
          api_type: String(m.api_type || 'chat-completions'),
          tier: String(m.tier || 'balanced'),
          max_input: Number(m.max_input) || undefined,
          max_output: Number(m.max_output) || undefined,
          price_input: typeof m.price_input === 'number' ? m.price_input : undefined,
          price_output: typeof m.price_output === 'number' ? m.price_output : undefined,
          price_cache_read: typeof m.price_cache_read === 'number' ? m.price_cache_read : undefined,
          multiplier: typeof m.multiplier === 'number' ? m.multiplier : undefined,
          free: Boolean(m.free),
        }));
      if (models.length > 0) {
        cachedModelsCatalog = {
          fetchedAt: Date.now(),
          gatewayUrl:
            typeof json?.gateway_url === 'string' && json.gateway_url.startsWith('https://')
              ? json.gateway_url.replace(/\/+$/, '')
              : DEATCODE_DEFAULT_GATEWAY,
          rateRp: Number(json?.rate_rp) || 1000,
          models,
        };
        return cachedModelsCatalog;
      }
    }
  } catch {
    // use fallback catalog
  }
  return (
    cachedModelsCatalog || {
      fetchedAt: Date.now(),
      gatewayUrl: DEATCODE_DEFAULT_GATEWAY,
      rateRp: 1000,
      models: FALLBACK_DEATCODE_MODELS,
    }
  );
}

export async function fetchDeatcodeKredit(
  apiKey: string,
  gatewayUrl = DEATCODE_DEFAULT_GATEWAY,
  rateRpFallback = 1000,
  timeoutMs = 8000
): Promise<{
  ok: boolean;
  status: number;
  kredit?: DeatcodeKreditInfo;
  error?: string;
}> {
  const endpoint = `${gatewayUrl.replace(/\/+$/, '')}/kredit`;
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      signal: controller.signal,
    });
    clearTimeout(t);

    const bodyText = await res.text().catch(() => '');
    let parsed: any = null;
    try {
      parsed = JSON.parse(bodyText);
    } catch {
      parsed = null;
    }

    if (res.ok && parsed && (parsed.user || parsed.kredit)) {
      const balanceUsd = Number(parsed?.kredit?.sisa_usd ?? parsed?.user?.balance_usd ?? 0);
      const rupiahPerUsd = Number(parsed?.rupiah_per_usd) || rateRpFallback || 1000;
      const balanceIdr = Math.max(0, Math.round(balanceUsd * rupiahPerUsd));
      const remainingTokens = Math.max(0, Math.round(balanceUsd * DEATCODE_TOKENS_PER_UNIT));
      return {
        ok: true,
        status: 200,
        kredit: {
          balanceUsd,
          balanceIdr,
          remainingTokens,
          rupiahPerUsd,
          hasPaid: Boolean(parsed?.user?.has_paid),
          plan: String(parsed?.user?.plan || ''),
          fetchedAt: Date.now(),
        },
      };
    }

    const code = String(parsed?.error?.code || '').toLowerCase();
    const msg = String(parsed?.error?.message || '');
    if (res.status === 401 || code.includes('invalid_api_key') || code.includes('unauthorized')) {
      return {
        ok: false,
        status: 401,
        error: msg || 'API Key tidak valid atau sudah dicabut di Console DeatCode.',
      };
    }

    return {
      ok: false,
      status: res.status || 502,
      error: msg || `Gagal mengambil sisa saldo token (HTTP ${res.status}).`,
    };
  } catch (err: any) {
    return {
      ok: false,
      status: 502,
      error: err?.message || 'Gagal menghubungi endpoint /v1/kredit DeatCode.',
    };
  }
}

async function verifyDeatcodeApiKey(
  apiKey: string,
  gatewayUrl: string,
  modelId: string
): Promise<{ valid: boolean; lowBalance: boolean; kredit?: DeatcodeKreditInfo; error?: string }> {
  // Primary: official documented GET /v1/kredit endpoint (validates key + returns exact live balance without spending tokens)
  const kreditCheck = await fetchDeatcodeKredit(apiKey, gatewayUrl);
  if (kreditCheck.ok && kreditCheck.kredit) {
    return {
      valid: true,
      lowBalance: kreditCheck.kredit.balanceUsd <= 0,
      kredit: kreditCheck.kredit,
    };
  }
  if (kreditCheck.status === 401) {
    return {
      valid: false,
      lowBalance: false,
      error: kreditCheck.error || 'API Key tidak valid atau sudah dicabut di Console DeatCode.',
    };
  }

  // Secondary fallback: chat completions probe
  const endpoint = `${gatewayUrl.replace(/\/+$/, '')}/chat/completions`;
  const candidates = Array.from(
    new Set([modelId || DEATCODE_DEFAULT_MODEL, DEATCODE_DEFAULT_MODEL, 'claude-sonnet-5'])
  );

  for (let i = 0; i < candidates.length; i++) {
    const candidateModel = candidates[i];
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 14000);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: candidateModel,
          messages: [{ role: 'user', content: 'ok' }],
          max_tokens: 16,
        }),
        signal: controller.signal,
      });
      clearTimeout(t);

      if (res.ok) {
        return { valid: true, lowBalance: false };
      }

      const bodyText = await res.text().catch(() => '');
      let parsed: any = null;
      try {
        parsed = JSON.parse(bodyText);
      } catch {
        parsed = null;
      }
      const code = String(parsed?.error?.code || '').toLowerCase();
      const msg = String(parsed?.error?.message || '');

      if (res.status === 401 || code.includes('invalid_api_key') || code.includes('unauthorized')) {
        return {
          valid: false,
          lowBalance: false,
          error: msg || 'API Key tidak valid atau sudah dicabut di Console DeatCode.',
        };
      }

      if (
        res.status === 402 ||
        code.includes('insufficient') ||
        code.includes('balance') ||
        code.includes('quota') ||
        /saldo|kredit|balance|insufficient/i.test(msg)
      ) {
        return { valid: true, lowBalance: true };
      }

      // If HTTP 400 (e.g. model-specific parameter rejection), try next fallback model before failing
      if (res.status === 400 && i < candidates.length - 1) {
        continue;
      }

      if (res.status >= 400 && res.status < 500) {
        return {
          valid: false,
          lowBalance: false,
          error: msg || `API Key ditolak oleh Gateway DeatCode (HTTP ${res.status}).`,
        };
      }

      return {
        valid: false,
        lowBalance: false,
        error: msg || `Gateway DeatCode sementara sibuk (HTTP ${res.status}).`,
      };
    } catch (err: any) {
      if (i < candidates.length - 1) continue;
      return {
        valid: false,
        lowBalance: false,
        error: err?.message || 'Gagal menghubungi Gateway DeatCode.',
      };
    }
  }

  return { valid: false, lowBalance: false, error: 'Gagal memverifikasi API Key Gateway DeatCode.' };
}

async function loginDeatcodeConsole(
  email: string,
  password: string
): Promise<{
  ok: boolean;
  token?: string;
  user?: { name?: string; email?: string; balance_usd?: number };
  usage?: any;
  error?: string;
}> {
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${DEATCODE_CONSOLE_BASE}/api/auth/login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ email: email.trim(), password }),
      signal: controller.signal,
    });
    clearTimeout(t);
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data?.token) {
      return {
        ok: false,
        error: data?.error?.message || 'Email atau password Console DeatCode salah.',
      };
    }
    return {
      ok: true,
      token: String(data.token),
      user: data.user || {},
      usage: data.usage || null,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Gagal terhubung ke Console DeatCode.',
    };
  }
}

async function fetchDeatcodeConsoleEndpoint(path: string, consoleToken: string): Promise<{ ok: boolean; status: number; data: any }> {
  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(`${DEATCODE_CONSOLE_BASE}${path}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${consoleToken}`,
      },
      signal: controller.signal,
    });
    clearTimeout(t);
    const data = await res.json().catch(() => null);
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 502, data: null };
  }
}

export async function handleAiModels(req: Request, url: URL): Promise<Response> {
  if (req.method === 'OPTIONS') return handleAiOptionsPreflight(req, url);
  const force = url.searchParams.get('refresh') === 'true';
  const catalog = await fetchDeatcodeModelsCatalog(force);
  return authJsonResponse(req, url, {
    status: true,
    gateway_url: catalog.gatewayUrl,
    rate_rp: catalog.rateRp,
    models: catalog.models,
  });
}

export async function handleAiSession(req: Request, url: URL, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return handleAiOptionsPreflight(req, url);
  const session = await resolveAiSessionFromRequest(req, env);
  return authJsonResponse(req, url, {
    status: true,
    ...toPublicAiSessionView(session),
  });
}

export async function handleAiConnect(req: Request, url: URL, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return handleAiOptionsPreflight(req, url);
  if (!isSameOriginMutationAllowed(req, url)) {
    return authErrorResponse(req, url, 'Permintaan lintas origin ditolak.', 403);
  }

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return authErrorResponse(req, url, 'Body JSON tidak valid.', 400);
  }

  const existing = await resolveAiSessionFromRequest(req, env);
  const catalog = await fetchDeatcodeModelsCatalog(false);

  // Mode A: 1-tap reconnect via server-sealed token
  if (typeof body.sealedToken === 'string' && body.sealedToken.trim()) {
    const restored = await unsealAiSession(body.sealedToken.trim(), env);
    if (!restored || (!restored.apiKey && !restored.consoleToken)) {
      return authErrorResponse(req, url, 'Kredensial tersimpan sudah tidak valid atau kedaluwarsa.', 401);
    }

    if (restored.apiKey) {
      const check = await verifyDeatcodeApiKey(
        restored.apiKey,
        restored.gatewayUrl || catalog.gatewayUrl,
        restored.selectedModel || DEATCODE_DEFAULT_MODEL
      );
      if (!check.valid) {
        return authErrorResponse(req, url, check.error || 'API Key tersimpan sudah dicabut.', 401);
      }
      restored.lowBalanceWarning = check.lowBalance;
      if (check.kredit) {
        restored.kredit = check.kredit;
      }
    }

    const activeEngine: AiEngineType = restored.apiKey ? 'deatcode' : 'masterfx';
    const nextSession: DecryptedAiSession = {
      ...restored,
      activeEngine,
      gatewayUrl: catalog.gatewayUrl,
    };
    const sealed = await sealAiSession(nextSession, env);
    return authJsonResponse(
      req,
      url,
      {
        status: true,
        ...toPublicAiSessionView(nextSession),
        sessionToken: sealed,
        sealedProfile: sealed,
      },
      200,
      buildAiSessionCookieHeader(sealed, req, url)
    );
  }

  const rawApiKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  const rawEmail = typeof body.email === 'string' ? body.email.trim() : '';
  const rawPassword = typeof body.password === 'string' ? body.password : '';
  const requestedModel =
    typeof body.selectedModel === 'string' && body.selectedModel.trim()
      ? body.selectedModel.trim()
      : existing?.selectedModel || DEATCODE_DEFAULT_MODEL;

  if (!rawApiKey && (!rawEmail || !rawPassword)) {
    return authErrorResponse(
      req,
      url,
      'Masukkan API Key Gateway DeatCode (dc_live_...) yang valid.',
      400
    );
  }

  let nextApiKey = existing?.apiKey;
  let nextConsoleToken = existing?.consoleToken;
  let nextEmail = existing?.email;
  let nextUserName = existing?.userName;
  let lowBalanceWarning = Boolean(existing?.lowBalanceWarning);
  let nextKredit = existing?.kredit;

  if (rawApiKey) {
    if (rawApiKey.length < 12 || /\s/.test(rawApiKey)) {
      return authErrorResponse(req, url, 'Format API Key tidak valid. Pastikan tidak ada spasi.', 400);
    }
    const check = await verifyDeatcodeApiKey(rawApiKey, catalog.gatewayUrl, requestedModel);
    if (!check.valid) {
      return authErrorResponse(req, url, check.error || 'API Key tidak valid.', 401);
    }
    nextApiKey = rawApiKey;
    lowBalanceWarning = check.lowBalance;
    if (check.kredit) {
      nextKredit = check.kredit;
    }
  }

  if (rawEmail && rawPassword) {
    const loginRes = await loginDeatcodeConsole(rawEmail, rawPassword);
    if (!loginRes.ok || !loginRes.token) {
      return authErrorResponse(req, url, loginRes.error || 'Login Console DeatCode gagal.', 401);
    }
    nextConsoleToken = loginRes.token;
    nextEmail = loginRes.user?.email || rawEmail;
    nextUserName = loginRes.user?.name || rawEmail.split('@')[0];
  }

  const nextSession: DecryptedAiSession = {
    v: 1,
    activeEngine: nextApiKey ? 'deatcode' : existing?.activeEngine || 'masterfx',
    selectedModel: requestedModel,
    masterfxModel: normalizeMasterfxModelId(existing?.masterfxModel),
    apiKey: nextApiKey,
    consoleToken: nextConsoleToken,
    email: nextEmail,
    userName: nextUserName,
    gatewayUrl: catalog.gatewayUrl,
    connectedAt: Date.now(),
    lowBalanceWarning,
    ...(nextKredit ? { kredit: nextKredit } : {}),
    localUsage: existing?.localUsage || { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 },
  };

  const sealed = await sealAiSession(nextSession, env);
  return authJsonResponse(
    req,
    url,
    {
      status: true,
      ...toPublicAiSessionView(nextSession),
      sessionToken: sealed,
      sealedProfile: sealed,
    },
    200,
    buildAiSessionCookieHeader(sealed, req, url)
  );
}

export async function handleAiProvisionKey(req: Request, url: URL, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return handleAiOptionsPreflight(req, url);
  if (!isSameOriginMutationAllowed(req, url)) {
    return authErrorResponse(req, url, 'Permintaan lintas origin ditolak.', 403);
  }

  const existing = await resolveAiSessionFromRequest(req, env);
  if (!existing?.consoleToken) {
    return authErrorResponse(req, url, 'Silakan login dengan akun Console DeatCode terlebih dahulu.', 401);
  }

  try {
    const controller = new AbortController();
    const t = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${DEATCODE_CONSOLE_BASE}/api/keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${existing.consoleToken}`,
      },
      body: JSON.stringify({
        name: 'MasterFX AI Engine',
        daily_limit_usd: 0,
        monthly_limit_usd: 0,
        expires_in_days: 0,
      }),
      signal: controller.signal,
    });
    clearTimeout(t);
    const data: any = await res.json().catch(() => ({}));
    const newApiKey = typeof data?.api_key === 'string' ? data.api_key.trim() : '';
    if (!res.ok || !newApiKey) {
      return authErrorResponse(
        req,
        url,
        data?.error?.message || 'Gagal membuat API Key baru di Console DeatCode.',
        res.status >= 400 ? res.status : 502
      );
    }

    const nextSession: DecryptedAiSession = {
      ...existing,
      apiKey: newApiKey,
      activeEngine: 'deatcode',
    };
    const sealed = await sealAiSession(nextSession, env);
    return authJsonResponse(
      req,
      url,
      {
        status: true,
        ...toPublicAiSessionView(nextSession),
        sessionToken: sealed,
        sealedProfile: sealed,
      },
      200,
      buildAiSessionCookieHeader(sealed, req, url)
    );
  } catch (err: any) {
    return authErrorResponse(req, url, err?.message || 'Gagal membuat API Key DeatCode.', 502);
  }
}

function formatUtcDateYmd(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function isValidYmd(s: string | null): s is string {
  return Boolean(s && /^\d{4}-\d{2}-\d{2}$/.test(s));
}

function normalizeTokscaleRows(rawRows: any[]): Array<{
  model: string;
  resolved: string | null;
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
}> {
  return (Array.isArray(rawRows) ? rawRows : []).map((row: any) => {
    const promptTokens = Number(row?.prompt_tokens ?? row?.promptTokens) || 0;
    const completionTokens = Number(row?.completion_tokens ?? row?.completionTokens) || 0;
    return {
      model: String(row?.model || 'unknown'),
      resolved: row?.resolved ? String(row.resolved) : null,
      requests: Number(row?.requests) || 0,
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      costUsd: Number(row?.cost_usd ?? row?.costUsd) || 0,
    };
  });
}

export async function handleAiDashboard(req: Request, url: URL, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return handleAiOptionsPreflight(req, url);
  const session = await resolveAiSessionFromRequest(req, env);
  if (!session || (!session.apiKey && !session.consoleToken)) {
    return authErrorResponse(req, url, 'Belum ada sesi DeatCode yang terhubung.', 401);
  }

  const catalog = await fetchDeatcodeModelsCatalog(false);
  const gatewayUrl = (catalog.gatewayUrl || DEATCODE_DEFAULT_GATEWAY).replace(/\/+$/, '');
  const gatewayBaseUrl = gatewayUrl.replace(/\/v1\/?$/, '');

  // Always refresh live remaining credit via GET /v1/kredit whenever API Key is present
  let workingSession = session;
  let sealedCookie: string | undefined;
  let sealedTokenOut: string | undefined;
  if (session.apiKey) {
    const kreditRes = await fetchDeatcodeKredit(session.apiKey, gatewayUrl, catalog.rateRp);
    if (kreditRes.ok && kreditRes.kredit) {
      workingSession = {
        ...session,
        kredit: kreditRes.kredit,
        lowBalanceWarning: kreditRes.kredit.balanceUsd <= 0,
      };
      sealedTokenOut = await sealAiSession(workingSession, env);
      sealedCookie = buildAiSessionCookieHeader(sealedTokenOut, req, url);
    }
  }

  const baseView = toPublicAiSessionView(workingSession);

  if (!workingSession.consoleToken) {
    return authJsonResponse(
      req,
      url,
      {
        status: true,
        ...baseView,
        ...(sealedTokenOut ? { sessionToken: sealedTokenOut, sealedProfile: sealedTokenOut } : {}),
        consoleLinked: false,
        consoleExpired: false,
        rateRp: catalog.rateRp,
        modelsCount: catalog.models.length,
        gatewayBaseUrl,
        gatewayUrl,
        dashboard: null,
      },
      200,
      sealedCookie
    );
  }

  const now = new Date();
  const untilYmd = formatUtcDateYmd(now);
  const sinceDate = new Date(now.getTime() - 29 * 86400_000);
  const sinceYmd = formatUtcDateYmd(sinceDate);

  const [dashRes, meRes, keysRes, topupsRes, usageRes, tokscaleRes] = await Promise.all([
    fetchDeatcodeConsoleEndpoint('/api/dashboard', session.consoleToken),
    fetchDeatcodeConsoleEndpoint('/api/me', session.consoleToken),
    fetchDeatcodeConsoleEndpoint('/api/keys', session.consoleToken),
    fetchDeatcodeConsoleEndpoint('/api/topups', session.consoleToken),
    fetchDeatcodeConsoleEndpoint('/api/usage?days=365&limit=1000', session.consoleToken),
    fetchDeatcodeConsoleEndpoint(`/api/usage/tokscale?since=${sinceYmd}&until=${untilYmd}`, session.consoleToken),
  ]);

  if (dashRes.status === 401 || meRes.status === 401) {
    return authJsonResponse(req, url, {
      status: true,
      ...baseView,
      consoleLinked: false,
      consoleExpired: true,
      rateRp: catalog.rateRp,
      modelsCount: catalog.models.length,
      gatewayBaseUrl,
      gatewayUrl,
      dashboard: null,
    });
  }

  const dashData = dashRes.data || {};
  const meData = meRes.data || {};
  const keysList = Array.isArray(keysRes.data?.keys) ? keysRes.data.keys : [];
  const rawTopups = Array.isArray(topupsRes.data?.topups) ? topupsRes.data.topups : [];
  const rawUsage = Array.isArray(usageRes.data?.usage) ? usageRes.data.usage : [];
  const rawTokscale = Array.isArray(tokscaleRes.data?.rows) ? tokscaleRes.data.rows : [];

  const balanceUsd = Number(dashData?.user?.balance_usd ?? meData?.user?.balance_usd ?? 0);
  const spentUsd = Number(meData?.usage?.spent_usd ?? dashData?.usage?.spent_usd ?? 0);
  const promptTokens = Number(dashData?.usage?.prompt_tokens ?? meData?.usage?.prompt_tokens ?? 0);
  const completionTokens = Number(dashData?.usage?.completion_tokens ?? meData?.usage?.completion_tokens ?? 0);
  const remainingTokens = Math.max(0, Math.round(balanceUsd * DEATCODE_TOKENS_PER_UNIT));
  const spentTokens = Math.max(0, Math.round(spentUsd * DEATCODE_TOKENS_PER_UNIT));
  const balanceIdr = Math.max(0, Math.round(balanceUsd * catalog.rateRp));

  const safeKeys = keysList.map((k: any) => ({
    id: k.id,
    name: String(k.name || 'API Key'),
    keyPrefix: String(k.key_prefix || 'sk-live-'),
    revoked: Boolean(k.revoked),
    dailyLimitUsd: Number(k.daily_limit_usd) || 0,
    monthlyLimitUsd: Number(k.monthly_limit_usd) || 0,
    createdAt: k.created_at || null,
  }));

  const topups = rawTopups.slice(0, 150).map((t: any) => ({
    id: t.id,
    refId: String(t.ref_id || t.id || ''),
    amountUsd: Number(t.amount_usd) || 0,
    bonusUsd: Number(t.bonus_usd) || 0,
    status: String(t.status || 'pending'),
    createdAt: t.created_at || null,
  }));

  const usageLogs = rawUsage.slice(0, 400).map((u: any) => {
    const pTok = Number(u.prompt_tokens) || 0;
    const cTok = Number(u.completion_tokens) || 0;
    return {
      id: u.id,
      model: String(u.model || 'unknown'),
      promptTokens: pTok,
      completionTokens: cTok,
      totalTokens: pTok + cTok,
      costUsd: Number(u.cost_usd) || 0,
      createdAt: u.created_at || null,
    };
  });

  // Build 30-day usage breakdown matching DeatCode console (/transactions)
  const dayCostMap = new Map<string, { costUsd: number; textTokens: number; requests: number }>();
  for (const u of rawUsage) {
    if (!u?.created_at) continue;
    const dayKey = new Date(u.created_at).toISOString().slice(0, 10);
    const cur = dayCostMap.get(dayKey) || { costUsd: 0, textTokens: 0, requests: 0 };
    cur.costUsd += Number(u.cost_usd) || 0;
    cur.textTokens += (Number(u.prompt_tokens) || 0) + (Number(u.completion_tokens) || 0);
    cur.requests += 1;
    dayCostMap.set(dayKey, cur);
  }

  const dailySeries: Array<{ dateKey: string; costUsd: number; textTokens: number; requests: number }> = [];
  for (let i = 29; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400_000);
    const key = d.toISOString().slice(0, 10);
    const stats = dayCostMap.get(key) || { costUsd: 0, textTokens: 0, requests: 0 };
    dailySeries.push({
      dateKey: key,
      costUsd: stats.costUsd,
      textTokens: stats.textTokens,
      requests: stats.requests,
    });
  }

  const totalCreditUsd = topups
    .filter((t) => t.status === 'paid')
    .reduce((acc, t) => acc + t.amountUsd + t.bonusUsd, 0);
  const totalUsageUsd = rawUsage.reduce((acc: number, u: any) => acc + (Number(u?.cost_usd) || 0), 0);
  const thirtyDayCostUsd = dailySeries.reduce((acc, d) => acc + d.costUsd, 0);
  const thirtyDayTextTokens = dailySeries.reduce((acc, d) => acc + d.textTokens, 0);

  return authJsonResponse(req, url, {
    status: true,
    ...baseView,
    consoleLinked: true,
    consoleExpired: false,
    rateRp: catalog.rateRp,
    modelsCount: catalog.models.length,
    gatewayBaseUrl,
    gatewayUrl,
    dashboard: {
      user: {
        name: dashData?.user?.name || meData?.user?.name || session.userName || null,
        email: dashData?.user?.email || meData?.user?.email || session.email || null,
      },
      balanceUsd,
      balanceIdr,
      remainingTokens,
      spentUsd,
      spentTokens,
      promptTokens,
      completionTokens,
      totalProcessedTokens: promptTokens + completionTokens,
      hasPaid: Boolean(meData?.has_paid),
      keys: safeKeys,
      topups,
      usageLogs,
      usageSummary: {
        totalCreditUsd,
        totalUsageUsd,
        totalActivities: topups.length + rawUsage.length,
        thirtyDayCostUsd,
        thirtyDayTextTokens,
        dailySeries,
      },
      tokscale: {
        since: sinceYmd,
        until: untilYmd,
        rows: normalizeTokscaleRows(rawTokscale),
      },
      gatewayBaseUrl,
      gatewayUrl,
      fetchedAt: Date.now(),
    },
  });
}

export async function handleAiTokscale(req: Request, url: URL, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return handleAiOptionsPreflight(req, url);
  const session = await resolveAiSessionFromRequest(req, env);
  if (!session?.consoleToken) {
    return authErrorResponse(req, url, 'Sinkronkan akun Console DeatCode untuk memuat perhitungan Tokscale.', 401);
  }

  const now = new Date();
  const defaultUntil = formatUtcDateYmd(now);
  const defaultSince = formatUtcDateYmd(new Date(now.getTime() - 29 * 86400_000));

  const sinceParam = url.searchParams.get('since');
  const untilParam = url.searchParams.get('until');
  const since = isValidYmd(sinceParam) ? sinceParam : defaultSince;
  const until = isValidYmd(untilParam) ? untilParam : defaultUntil;

  const res = await fetchDeatcodeConsoleEndpoint(
    `/api/usage/tokscale?since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}`,
    session.consoleToken
  );

  if (res.status === 401) {
    return authErrorResponse(req, url, 'Sesi Console DeatCode berakhir. Silakan login ulang.', 401);
  }
  if (!res.ok) {
    return authErrorResponse(
      req,
      url,
      res.data?.error?.message || 'Gagal memuat riwayat perhitungan Tokscale.',
      res.status >= 400 ? res.status : 502
    );
  }

  return authJsonResponse(req, url, {
    status: true,
    since,
    until,
    rows: normalizeTokscaleRows(res.data?.rows || []),
  });
}

export async function handleAiPreferences(req: Request, url: URL, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return handleAiOptionsPreflight(req, url);
  if (!isSameOriginMutationAllowed(req, url)) {
    return authErrorResponse(req, url, 'Permintaan lintas origin ditolak.', 403);
  }

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return authErrorResponse(req, url, 'Body JSON tidak valid.', 400);
  }

  const existing = await resolveAiSessionFromRequest(req, env);
  const requestedEngine: AiEngineType = body.activeEngine === 'deatcode' ? 'deatcode' : 'masterfx';
  const requestedModel =
    typeof body.selectedModel === 'string' && body.selectedModel.trim()
      ? body.selectedModel.trim()
      : existing?.selectedModel || DEATCODE_DEFAULT_MODEL;
  const headerMasterfxModel = req.headers.get('x-masterfx-model');
  const requestedMasterfxModel = normalizeMasterfxModelId(
    typeof body.masterfxModel === 'string' && body.masterfxModel.trim()
      ? body.masterfxModel
      : headerMasterfxModel || existing?.masterfxModel
  );

  if (requestedEngine === 'deatcode' && !existing?.apiKey) {
    return authErrorResponse(
      req,
      url,
      'Hubungkan API Key DeatCode (dc_live_...) terlebih dahulu sebelum mengaktifkan DeatCode AI.',
      400
    );
  }

  if (!existing) {
    const anonSession: DecryptedAiSession = {
      v: 1,
      activeEngine: 'masterfx',
      selectedModel: requestedModel,
      masterfxModel: requestedMasterfxModel,
      connectedAt: Date.now(),
      localUsage: { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 },
    };
    const sealed = await sealAiSession(anonSession, env);
    return authJsonResponse(
      req,
      url,
      {
        status: true,
        ...toPublicAiSessionView(anonSession),
        sessionToken: sealed,
        sealedProfile: sealed,
      },
      200,
      buildAiSessionCookieHeader(sealed, req, url)
    );
  }

  const nextSession: DecryptedAiSession = {
    ...existing,
    activeEngine: requestedEngine,
    selectedModel: requestedModel,
    masterfxModel: requestedMasterfxModel,
  };
  const sealed = await sealAiSession(nextSession, env);
  return authJsonResponse(
    req,
    url,
    {
      status: true,
      ...toPublicAiSessionView(nextSession),
      sessionToken: sealed,
      sealedProfile: sealed,
    },
    200,
    buildAiSessionCookieHeader(sealed, req, url)
  );
}

export async function handleAiTestConnection(req: Request, url: URL, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return handleAiOptionsPreflight(req, url);
  if (!isSameOriginMutationAllowed(req, url)) {
    return authErrorResponse(req, url, 'Permintaan lintas origin ditolak.', 403);
  }

  const existing = await resolveAiSessionFromRequest(req, env);
  if (!existing?.apiKey) {
    return authErrorResponse(
      req,
      url,
      'Pasang API Key DeatCode (dc_live_...) terlebih dahulu untuk menguji koneksi gateway.',
      400
    );
  }

  const catalog = await fetchDeatcodeModelsCatalog(false);
  const startedAt = Date.now();
  const check = await verifyDeatcodeApiKey(
    existing.apiKey,
    existing.gatewayUrl || catalog.gatewayUrl,
    existing.selectedModel || DEATCODE_DEFAULT_MODEL
  );
  const latencyMs = Math.max(1, Date.now() - startedAt);

  const nextSession: DecryptedAiSession = {
    ...existing,
    lowBalanceWarning: check.lowBalance,
    ...(check.kredit ? { kredit: check.kredit } : {}),
  };
  const sealed = await sealAiSession(nextSession, env);

  return authJsonResponse(
    req,
    url,
    {
      status: check.valid,
      ok: check.valid,
      lowBalance: check.lowBalance,
      latencyMs,
      model: nextSession.selectedModel,
      message: check.valid
        ? check.lowBalance
          ? `Gateway merespons (${latencyMs} ms), namun saldo kredit menipis/habis.`
          : `Koneksi Gateway DeatCode OK (${latencyMs} ms) · Model ${nextSession.selectedModel}`
        : check.error || 'Uji koneksi ke Gateway DeatCode gagal.',
      ...toPublicAiSessionView(nextSession),
      sessionToken: sealed,
      sealedProfile: sealed,
    },
    check.valid ? 200 : 400,
    buildAiSessionCookieHeader(sealed, req, url)
  );
}

export async function handleAiDisconnect(req: Request, url: URL, _env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return handleAiOptionsPreflight(req, url);
  if (!isSameOriginMutationAllowed(req, url)) {
    return authErrorResponse(req, url, 'Permintaan lintas origin ditolak.', 403);
  }

  return authJsonResponse(
    req,
    url,
    {
      status: true,
      ...toPublicAiSessionView(null),
    },
    200,
    buildClearAiSessionCookieHeader(req, url)
  );
}

export async function handleAiCheckModel(req: Request, url: URL, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return handleAiOptionsPreflight(req, url);
  if (!isSameOriginMutationAllowed(req, url)) {
    return authErrorResponse(req, url, 'Permintaan lintas origin ditolak.', 403);
  }

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const engine: AiEngineType = body?.engine === 'deatcode' ? 'deatcode' : 'masterfx';
  const requestedModel = typeof body?.model === 'string' ? body.model.trim() : '';

  if (engine === 'deatcode') {
    const existing = await resolveAiSessionFromRequest(req, env);
    if (!existing?.apiKey) {
      return authJsonResponse(
        req,
        url,
        {
          status: false,
          ok: false,
          engine: 'deatcode',
          model: requestedModel || DEATCODE_DEFAULT_MODEL,
          latencyMs: 0,
          message: AI_MODEL_UNREACHABLE_MESSAGE,
          error: 'API Key DeatCode belum terhubung.',
        },
        200
      );
    }

    const targetModel = requestedModel || existing.selectedModel || DEATCODE_DEFAULT_MODEL;
    const gateway = (existing.gatewayUrl || DEATCODE_DEFAULT_GATEWAY).replace(/\/+$/, '');
    const startedAt = Date.now();
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 7500);
    const abortHandler = () => controller.abort();
    req.signal?.addEventListener('abort', abortHandler, { once: true });

    try {
      const resp = await fetch(`${gateway}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${existing.apiKey}`,
        },
        body: JSON.stringify({
          model: targetModel,
          messages: [{ role: 'user', content: 'ok' }],
          max_tokens: 8,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      req.signal?.removeEventListener('abort', abortHandler);
      const latencyMs = Math.max(1, Date.now() - startedAt);

      if (!resp.ok) {
        return authJsonResponse(
          req,
          url,
          {
            status: false,
            ok: false,
            engine: 'deatcode',
            model: targetModel,
            latencyMs,
            message: AI_MODEL_UNREACHABLE_MESSAGE,
          },
          200
        );
      }

      const rawText = await resp.text().catch(() => '');
      let parsed: any = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }
      const content = parsed?.choices?.[0]?.message?.content || parsed?.choices?.[0]?.text || '';
      const isOk = Boolean(parsed?.choices?.length) && (typeof content === 'string' && content.trim().length > 0);
      return authJsonResponse(
        req,
        url,
        {
          status: isOk,
          ok: isOk,
          engine: 'deatcode',
          model: targetModel,
          latencyMs,
          message: isOk ? AI_MODEL_READY_MESSAGE : AI_MODEL_UNREACHABLE_MESSAGE,
        },
        200
      );
    } catch {
      clearTimeout(timeoutId);
      req.signal?.removeEventListener('abort', abortHandler);
      const latencyMs = Math.max(1, Date.now() - startedAt);
      return authJsonResponse(
        req,
        url,
        {
          status: false,
          ok: false,
          engine: 'deatcode',
          model: targetModel,
          latencyMs,
          message: AI_MODEL_UNREACHABLE_MESSAGE,
        },
        200
      );
    }
  }

  // MasterFX direct single-model probe (no fallback, verifies exact tapped model)
  const targetId = normalizeMasterfxModelId(requestedModel || MASTERFX_DEFAULT_MODEL);
  const ep = MASTERFX_ENDPOINT_CATALOG.find((c) => c.id === targetId) || MASTERFX_ENDPOINT_CATALOG[0];
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 6500);
  const abortHandler = () => controller.abort();
  req.signal?.addEventListener('abort', abortHandler, { once: true });

  try {
    const resp = await fetch(ep.baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({ prompt: 'Balas singkat: ok' }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    req.signal?.removeEventListener('abort', abortHandler);
    const latencyMs = Math.max(1, Date.now() - startedAt);

    if (!resp.ok) {
      recordMasterfxEndpointFailure(ep.id, resp.status >= 500 ? 60 * 1000 : 30 * 1000);
      return authJsonResponse(
        req,
        url,
        {
          status: false,
          ok: false,
          engine: 'masterfx',
          model: ep.id,
          modelName: ep.name,
          latencyMs,
          message: AI_MODEL_UNREACHABLE_MESSAGE,
        },
        200
      );
    }

    const rawBody = await resp.text().catch(() => '');
    let validText = '';
    if (rawBody && !MASTERFX_INVALID_RESPONSE_REGEX.test(rawBody)) {
      try {
        const data = JSON.parse(rawBody);
        if (data?.status === false) {
          recordMasterfxEndpointFailure(ep.id, 45 * 1000);
          return authJsonResponse(
            req,
            url,
            {
              status: false,
              ok: false,
              engine: 'masterfx',
              model: ep.id,
              modelName: ep.name,
              latencyMs,
              message: AI_MODEL_UNREACHABLE_MESSAGE,
            },
            200
          );
        }
        const extracted =
          data?.response ||
          data?.result ||
          data?.reply ||
          data?.answer ||
          (Array.isArray(data?.chunks) ? data.chunks.join('') : '') ||
          (typeof data?.data === 'string' ? data.data : '');
        if (typeof extracted === 'string') {
          validText = extracted.trim();
        }
      } catch {
        if (rawBody.trim().length > 0 && !rawBody.includes('<html') && !rawBody.includes('<!DOCTYPE')) {
          validText = rawBody.trim();
        }
      }
    }

    const isOk =
      validText.length > 0 &&
      !MASTERFX_INVALID_RESPONSE_REGEX.test(validText) &&
      !validText.includes('<html') &&
      !validText.includes('<!DOCTYPE');

    if (isOk) {
      recordMasterfxEndpointSuccess(ep.id, latencyMs);
    } else {
      recordMasterfxEndpointFailure(ep.id, 45 * 1000);
    }

    return authJsonResponse(
      req,
      url,
      {
        status: isOk,
        ok: isOk,
        engine: 'masterfx',
        model: ep.id,
        modelName: ep.name,
        latencyMs,
        message: isOk ? AI_MODEL_READY_MESSAGE : AI_MODEL_UNREACHABLE_MESSAGE,
      },
      200
    );
  } catch {
    clearTimeout(timeoutId);
    req.signal?.removeEventListener('abort', abortHandler);
    const latencyMs = Math.max(1, Date.now() - startedAt);
    recordMasterfxEndpointFailure(ep.id, 60 * 1000);
    return authJsonResponse(
      req,
      url,
      {
        status: false,
        ok: false,
        engine: 'masterfx',
        model: ep.id,
        modelName: ep.name,
        latencyMs,
        message: AI_MODEL_UNREACHABLE_MESSAGE,
      },
      200
    );
  }
}

export async function executeDeatcodeCompletion(params: {
  session: DecryptedAiSession;
  prompt: string;
  systemPrompt?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}): Promise<{
  ok: boolean;
  status: number;
  text?: string;
  model: string;
  usage?: { prompt_tokens: number; completion_tokens: number; total_tokens: number };
  error?: string;
}> {
  const { session, prompt, systemPrompt, timeoutMs = 25000, signal } = params;
  if (!session.apiKey) {
    return {
      ok: false,
      status: 401,
      model: session.selectedModel || DEATCODE_DEFAULT_MODEL,
      error: 'API Key DeatCode belum terhubung.',
    };
  }

  const gateway = (session.gatewayUrl || DEATCODE_DEFAULT_GATEWAY).replace(/\/+$/, '');
  const endpoint = `${gateway}/chat/completions`;
  const model = session.selectedModel || DEATCODE_DEFAULT_MODEL;

  const messages: Array<{ role: 'system' | 'user'; content: string }> = [];
  if (systemPrompt && systemPrompt.trim()) {
    messages.push({ role: 'system', content: systemPrompt.trim() });
  }
  messages.push({ role: 'user', content: prompt });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const abortHandler = () => controller.abort();
  signal?.addEventListener('abort', abortHandler, { once: true });

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${session.apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.45,
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', abortHandler);

    const rawText = await resp.text();
    let parsed: any = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }

    if (!resp.ok) {
      const errMsg = parsed?.error?.message || `DeatCode Gateway error (HTTP ${resp.status}).`;
      return {
        ok: false,
        status: resp.status,
        model,
        error: errMsg,
      };
    }

    const content =
      parsed?.choices?.[0]?.message?.content ||
      parsed?.choices?.[0]?.text ||
      '';

    if (!content || typeof content !== 'string' || !content.trim()) {
      return {
        ok: false,
        status: 502,
        model,
        error: 'Respon kosong dari model DeatCode AI.',
      };
    }

    const usage = {
      prompt_tokens: Number(parsed?.usage?.prompt_tokens) || 0,
      completion_tokens: Number(parsed?.usage?.completion_tokens) || 0,
      total_tokens:
        Number(parsed?.usage?.total_tokens) ||
        (Number(parsed?.usage?.prompt_tokens) || 0) + (Number(parsed?.usage?.completion_tokens) || 0),
    };

    return {
      ok: true,
      status: 200,
      text: content,
      model: String(parsed?.model || model),
      usage,
    };
  } catch (err: any) {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', abortHandler);
    return {
      ok: false,
      status: 502,
      model,
      error: err?.name === 'AbortError' ? 'Permintaan ke DeatCode AI timeout.' : err?.message || 'Koneksi ke DeatCode gagal.',
    };
  }
}
