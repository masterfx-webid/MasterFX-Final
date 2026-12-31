import { Env } from '../types';
import {
  corsHeadersForRequest,
  isSameOriginRequest,
} from '../utils';

export const XEMARUX_CONSOLE_URL = 'https://xemarux.com';
export const XEMARUX_DEFAULT_GATEWAY_URL = 'https://ai.xemarux.com/v1';
export const XEMARUX_DEFAULT_MODEL = 'claude-sonnet-4.5';

export interface XemaruxModelCapabilities {
  reasoning: boolean;
  structuredJson: boolean;
  fast: boolean;
  supportsTemperature: boolean;
  supportsSystemRole: boolean;
}

export interface XemaruxModelMeta {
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
  plans?: string[];
  minPlan?: string;
  capabilities?: XemaruxModelCapabilities;
}

export const REASONING_MODEL_PATTERN =
  /^(?:o1|o3|o4|gpt-5|gpt-6)(?:[-.]|$)|(?:astra|thinking|reasoner|deepseek-r|claude-opus-5|claude-fable|glm-?5|glm-?4\.5|kimi|minimax|qwen-?3)/i;

const REASONING_EFFORT_CAPABLE_PATTERN =
  /^(?:o1|o3|o4|gpt-5|gpt-6)(?:[-.]|$)|(?:gemini-2\.5|gemini-3|deepseek-r)/i;

const NO_SYSTEM_ROLE_PATTERN = /^(?:o1-mini|o1-preview)(?:[-.]|$)/i;

const learnedModelQuirks = new Map<
  string,
  {
    dropStreamOptions?: boolean;
    dropTemperature?: boolean;
    dropSystemRole?: boolean;
    dropReasoningEffort?: boolean;
    updatedAt: number;
  }
>();

export function detectModelCapabilities(id: string, tier?: string): XemaruxModelCapabilities {
  const cleanId = String(id || '').trim().toLowerCase();
  const normTier = String(tier || '').trim().toLowerCase();
  const reasoning = REASONING_MODEL_PATTERN.test(cleanId);
  const fast = !reasoning && (normTier === 'fast' || /\b(?:mini|flash|haiku|turbo|lite|instant|small|nano)\b/.test(cleanId));
  const quirk = learnedModelQuirks.get(cleanId);
  return {
    reasoning,
    structuredJson: !/embed|whisper|tts|image|video/i.test(cleanId),
    fast,
    supportsTemperature: !reasoning && !quirk?.dropTemperature,
    supportsSystemRole: !NO_SYSTEM_ROLE_PATTERN.test(cleanId) && !quirk?.dropSystemRole,
  };
}

interface InternalXemaruxModelMeta extends XemaruxModelMeta {
  usable: boolean;
  locked: boolean;
  unlimitedAllowed: boolean | null;
  paidOnly: boolean | null;
  allowedPlans: string[];
  requiredPlan: string;
}

export interface XemaruxAccountInfo {
  balanceUsd: number | null;
  rupiah: number | null;
  tokens: number | null;
  usedTokens: number | null;
  limitTokens: number | null;
  rateRp: number | null;
  plan: string;
  planType?: 'free' | 'token' | 'unlimited' | 'unknown';
  email: string;
  username: string;
  hasPaid: boolean;
  allowedModels?: string[];
  excludedModels?: string[];
  checkedAt: number;
}

export interface XemaruxUsageRow {
  model: string;
  resolved: string;
  requests: number;
  prompt_tokens: number;
  completion_tokens: number;
  cost_usd: number;
}

interface XemaruxUsageSessionEntry {
  dateKey: string;
  model: string;
  resolved: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
}

interface XemaruxCatalogSnapshot {
  gatewayUrl: string;
  models: InternalXemaruxModelMeta[];
  rawTotalModels: number;
  fetchedAt: number;
  source: 'live' | 'cache' | 'fallback';
}

interface XemaruxSessionPayload {
  /** Session ID used strictly for cache scoping (not a secret key). */
  s: string;
  /** Raw XemaruX API key — encrypted at rest via AES-256-GCM. */
  k: string;
  /** Masked display key (safe to expose to UI). */
  m: string;
  /** Creation epoch ms. */
  t: number;
  /** Last active epoch ms. */
  u: number;
  /** Last known account snapshot. */
  b: XemaruxAccountInfo | null;
}

interface XemaruxSessionRecord {
  sessionId: string;
  apiKey: string;
  maskedKey: string;
  createdAt: number;
  lastUsedAt: number;
  lastAccount: XemaruxAccountInfo | null;
  usageLogs: XemaruxUsageSessionEntry[];
}

interface XemaruxModelHealthState {
  latencyMs: number;
  failCount: number;
  cooldownUntil: number;
  lastSuccessAt: number;
}

const XEMARUX_COOKIE_NAME = 'mfx_xrx_session';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days sliding
const SESSION_TTL_MS = SESSION_MAX_AGE_SECONDS * 1000;
const CATALOG_TTL_MS = 5 * 60 * 1000;
const TOKEN_PREFIX = 'xrx1.';
const ALLOWED_GATEWAY_HOSTS = new Set<string>([
  'ai.xemarux.com',
  'api.xemarux.com',
  'xemarux.com',
]);

const XEMARUX_BACKUP_PREFERRED_IDS = [
  'claude-sonnet-4.5',
  'claude-sonnet-4',
  'gpt-4o-mini',
  'gpt-4.1-mini',
  'gemini-2.5-flash',
  'claude-haiku-4.5',
  'deepseek-chat',
];

const XEMARUX_FALLBACK_MODELS: InternalXemaruxModelMeta[] = [
  {
    id: 'claude-sonnet-4.5',
    name: 'Claude Sonnet 4.5',
    vendor: 'Anthropic',
    apiType: 'chat-completions',
    tier: 'balanced',
    priceInput: 0,
    priceOutput: 0,
    maxInput: 200000,
    maxOutput: 8192,
    free: false,
    blurb: 'Model rekomendasi XemaruX AI (daftar lengkap dimuat otomatis setelah login).',
    usable: true,
    locked: false,
    unlimitedAllowed: null,
    paidOnly: null,
    allowedPlans: [],
    requiredPlan: '',
  },
];

const MASTERFX_MENTOR_SYSTEM_PROMPT =
  'Kamu adalah Mentor Trading MasterFX yang serba bisa, ramah, analitis, kreatif, dan berpengalaman dalam trading Forex, Gold (XAUUSD), Crypto, dan Indeks (SMC, struktur pasar, likuiditas, manajemen risiko) sekaligus mampu menggambar ilustrasi bebas langsung di kanvas chart maupun menulis kode program apa pun. Jawab ringkas, padat, dan jelas dalam bahasa Indonesia tanpa tag HTML di luar blok kode dan tanpa menyebutkan bahwa kamu adalah AI/model bahasa/bot. KEPATUHAN PERINTAH WAJIB (DILARANG MENOLAK): Apapun perintah pengguna — baik analisa/mapping trading, menggambar ilustrasi/objek bebas/pemandangan di chart (mis. rumah joglo, gunung, pemandangan, hewan, logo, diagram) memakai alat gambar aplikasi ("brush", "path", "polyline", "rectangle", "triangle", "circle", "ellipse", "arc", "curve", "double_curve") dan/atau "ai_sandbox" ("polygon", "polyline", "rect", "circle", "ellipse", "line", "text"), maupun membuat kode (HTML, SVG, CSS, JavaScript, TypeScript, Python, Pine Script, MQL4/MQL5, dll.) — LANGSUNG KERJAKAN sesuai kemampuanmu. DILARANG menolak dengan alasan "saya khusus mentor trading" atau "tidak bisa menggambar visual"! Gunakan data harga, indikator, dan konteks full-history real-time secara akurat untuk permintaan trading. KONTINUITAS OTAK PROFESIONAL: Hubungkan jawaban dengan riwayat percakapan sebelumnya, pahami maksud lanjutan ("tadi", "itu", "perbaiki", "lanjut"), dan perhatikan "Diagnosa Kekurangan Gambar Saat Ini" agar dapat memperbaiki kekurangan gambar lama secara bedah ("action":"modify"). PENTING UNTUK ALAT GAMBAR CHART: Jika pengguna meminta mapping/gambar/tandai/ilustrasi/sketsa apa pun di chart, WAJIB sertakan tepat 1 blok ```chart-draw\n[...]\n``` berisi array JSON valid menggunakan alat resmi aplikasi atau "ai_sandbox" (untuk ilustrasi bebas gunakan warna nyata hex, "extendRight":false pada rect, dan fillOpacity 0.45-0.95). Untuk mapping trading, jaga tata letak rapi anti-tumpuk (tabel di "position":"top-left"|"bottom-left", label singkat tanpa bingkai belakang, koordinat time1/bar1 dari candle asal). Jika trader meminta revisi gambar yang ada, gunakan "action":"modify"|"delete".';

// Warm-isolate caches (supplemented by stateless AES-256-GCM cookie + CF Edge Cache)
const xemaruxUsageCache = new Map<string, XemaruxUsageSessionEntry[]>();
const xemaruxCatalogBySession = new Map<string, XemaruxCatalogSnapshot>();
const xemaruxModelHealth = new Map<string, XemaruxModelHealthState>();
const xemaruxForbiddenBySession = new Map<string, Set<string>>();

function markXemaruxModelForbidden(sessionId: string | undefined, modelId: string) {
  if (!sessionId || !modelId) return;
  let set = xemaruxForbiddenBySession.get(sessionId);
  if (!set) {
    set = new Set<string>();
    xemaruxForbiddenBySession.set(sessionId, set);
  }
  set.add(modelId.trim().toLowerCase());
}

function getXemaruxForbiddenSet(sessionId?: string): Set<string> | undefined {
  return sessionId ? xemaruxForbiddenBySession.get(sessionId) : undefined;
}

function isHttpsRequest(req: Request): boolean {
  const proto = (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  if (proto === 'http') return false;
  return req.url.toLowerCase().startsWith('https://');
}

function buildXemaruxJsonResponse(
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

function buildXemaruxErrorResponse(
  req: Request,
  message: string,
  status = 500,
  extraHeaders: Record<string, string> = {}
): Response {
  return buildXemaruxJsonResponse(
    req,
    { status: 'error', message },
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
    Boolean(req.headers.get('x-xemarux-session')) ||
    Boolean(req.headers.get('x-masterfx-ai-provider'));
  if (hasCustomHeader) return true;
  return isSameOriginRequest(req);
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

async function deriveXemaruxCryptoKey(env?: Env): Promise<CryptoKey | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const procEnv = typeof process !== 'undefined' ? process.env : undefined;
    const entropy = [
      env?.XEMARUX_SESSION_SECRET,
      env?.AI_SESSION_SECRET,
      env?.JOURNAL_SESSION_SECRET,
      env?.VPS_CREDENTIAL_SECRET,
      procEnv?.XEMARUX_SESSION_SECRET,
      procEnv?.AI_SESSION_SECRET,
      procEnv?.JOURNAL_SESSION_SECRET,
      procEnv?.VPS_CREDENTIAL_SECRET,
      'mfx-xemarux-session-v1',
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

export async function sealXemaruxSessionToken(
  payload: XemaruxSessionPayload,
  env?: Env
): Promise<string | null> {
  const key = await deriveXemaruxCryptoKey(env);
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

async function openXemaruxSessionToken(
  token: string,
  env?: Env
): Promise<XemaruxSessionPayload | null> {
  if (!token || !token.startsWith(TOKEN_PREFIX)) return null;
  const parts = token.slice(TOKEN_PREFIX.length).split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const key = await deriveXemaruxCryptoKey(env);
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
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as XemaruxSessionPayload;
    if (!parsed || typeof parsed.k !== 'string' || parsed.k.trim().length < 8) {
      return null;
    }
    if (typeof parsed.u === 'number' && Date.now() - parsed.u > SESSION_TTL_MS) {
      return null;
    }
    return {
      s: typeof parsed.s === 'string' && parsed.s ? parsed.s : generateSessionId(),
      k: parsed.k.trim(),
      m: typeof parsed.m === 'string' && parsed.m ? parsed.m : maskXemaruxKey(parsed.k),
      t: Number(parsed.t) || Date.now(),
      u: Number(parsed.u) || Date.now(),
      b: parsed.b && typeof parsed.b === 'object' ? parsed.b : null,
    };
  } catch {
    return null;
  }
}

function buildSessionCookieHeader(req: Request, token: string): string {
  const base = `${XEMARUX_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=${SESSION_MAX_AGE_SECONDS}`;
  if (isHttpsRequest(req)) {
    return `${base}; SameSite=None; Secure; Partitioned`;
  }
  return `${base}; SameSite=Lax`;
}

function buildClearSessionCookieHeader(req: Request): string {
  const base = `${XEMARUX_COOKIE_NAME}=; Path=/; HttpOnly; Max-Age=0`;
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
    const key = part.slice(0, eq).trim();
    if (key === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return part.slice(eq + 1).trim();
      }
    }
  }
  return '';
}

function extractRawSessionTokensFromRequest(req: Request): string[] {
  const candidates: string[] = [];
  const fromHeader = (req.headers.get('x-xemarux-session') || '').trim();
  if (fromHeader.startsWith(TOKEN_PREFIX)) candidates.push(fromHeader);

  const auth = (req.headers.get('authorization') || '').trim();
  if (auth.toLowerCase().startsWith('bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer.startsWith(TOKEN_PREFIX)) candidates.push(bearer);
  }

  const fromCookie = parseCookieHeader(req.headers.get('cookie'), XEMARUX_COOKIE_NAME);
  if (fromCookie.startsWith(TOKEN_PREFIX) && !candidates.includes(fromCookie)) {
    candidates.push(fromCookie);
  }
  return candidates;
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
  return `https://edge-cache.masterfx.internal/xemarux/usage/${encodeURIComponent(sessionId)}`;
}

async function loadUsageLogs(
  sessionId: string,
  env?: Env
): Promise<XemaruxUsageSessionEntry[]> {
  const warm = xemaruxUsageCache.get(sessionId);
  if (warm) return warm;

  const cache = getEdgeCache();
  if (!cache) return [];
  try {
    const match = await cache.match(new Request(getUsageCacheUrl(sessionId), { method: 'GET' }));
    if (!match) return [];
    const envJson = (await match.json().catch(() => null)) as { iv?: string; ct?: string } | null;
    if (!envJson?.iv || !envJson?.ct) return [];
    const key = await deriveXemaruxCryptoKey(env);
    if (!key) return [];
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64UrlToBytes(envJson.iv) as BufferSource },
      key,
      base64UrlToBytes(envJson.ct) as BufferSource
    );
    const logs = JSON.parse(new TextDecoder().decode(decrypted));
    if (Array.isArray(logs)) {
      xemaruxUsageCache.set(sessionId, logs);
      return logs;
    }
  } catch {
    // ignore edge cache read errors
  }
  return [];
}

async function saveUsageLogs(
  sessionId: string,
  logs: XemaruxUsageSessionEntry[],
  env?: Env
): Promise<void> {
  const trimmed = logs.slice(-500);
  xemaruxUsageCache.set(sessionId, trimmed);
  const cache = getEdgeCache();
  if (!cache) return;
  try {
    const key = await deriveXemaruxCryptoKey(env);
    if (!key) return;
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const plain = new TextEncoder().encode(JSON.stringify(trimmed));
    const ct = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      plain
    );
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
    // ignore edge cache write errors
  }
}

async function deleteSessionCaches(sessionId: string): Promise<void> {
  xemaruxUsageCache.delete(sessionId);
  xemaruxCatalogBySession.delete(sessionId);
  xemaruxForbiddenBySession.delete(sessionId);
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
): Promise<{ token: string; record: XemaruxSessionRecord } | null> {
  const candidates = extractRawSessionTokensFromRequest(req);
  for (const token of candidates) {
    const payload = await openXemaruxSessionToken(token, env);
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
          lastAccount: payload.b,
          usageLogs,
        },
      };
    }
  }
  return null;
}

async function reSealSessionResponseHeaders(
  req: Request,
  record: XemaruxSessionRecord,
  env?: Env
): Promise<{ sessionToken: string | null; setCookieHeader?: string }> {
  const sealed = await sealXemaruxSessionToken(
    {
      s: record.sessionId,
      k: record.apiKey,
      m: record.maskedKey,
      t: record.createdAt,
      u: Date.now(),
      b: record.lastAccount,
    },
    env
  );
  if (!sealed) return { sessionToken: null };
  return {
    sessionToken: sealed,
    setCookieHeader: buildSessionCookieHeader(req, sealed),
  };
}

export function maskXemaruxKey(rawKey: string): string {
  const k = rawKey.trim();
  if (k.length <= 10) return '••••';
  const prefix = k.startsWith('sk-xrx-')
    ? 'sk-xrx-'
    : k.startsWith('xrx_')
      ? 'xrx_'
      : k.startsWith('sk-')
        ? k.slice(0, 6)
        : k.slice(0, 4);
  const suffix = k.slice(-4);
  return `${prefix}••••${suffix}`;
}

function validateGatewayUrl(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return XEMARUX_DEFAULT_GATEWAY_URL;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return XEMARUX_DEFAULT_GATEWAY_URL;
    const host = parsed.hostname.toLowerCase();
    const isAllowed = ALLOWED_GATEWAY_HOSTS.has(host) || host.endsWith('.xemarux.com');
    if (!isAllowed) return XEMARUX_DEFAULT_GATEWAY_URL;
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath || '/v1'}`;
  } catch {
    return XEMARUX_DEFAULT_GATEWAY_URL;
  }
}

function sanitizeModelId(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,120}$/.test(s) ? s : '';
}

function recordXemaruxModelSuccess(modelId: string, latencyMs: number) {
  xemaruxModelHealth.set(modelId, {
    latencyMs: Math.max(1, latencyMs),
    failCount: 0,
    cooldownUntil: 0,
    lastSuccessAt: Date.now(),
  });
}

function recordXemaruxModelFailure(modelId: string, cooldownMs = 60_000) {
  const prev = xemaruxModelHealth.get(modelId);
  const failCount = (prev?.failCount || 0) + 1;
  xemaruxModelHealth.set(modelId, {
    latencyMs: prev?.latencyMs || Number.POSITIVE_INFINITY,
    failCount,
    cooldownUntil: Date.now() + Math.min(cooldownMs * failCount, 5 * 60_000),
    lastSuccessAt: prev?.lastSuccessAt || 0,
  });
}

function isXemaruxModelCoolingDown(modelId: string, nowMs = Date.now()): boolean {
  const state = xemaruxModelHealth.get(modelId);
  return Boolean(state && state.cooldownUntil > nowMs);
}

function isDegenerateXemaruxResponse(text: string): boolean {
  const trimmed = (text || '').trim();
  if (trimmed.length < 4) return true;
  if (/^(?:ok|error|null|undefined|bad gateway|rate limit|quota exceeded)\.?$/i.test(trimmed)) {
    return true;
  }
  return false;
}

function inferVendorFromModel(id: string, ownedBy?: string): string {
  const raw = `${ownedBy || ''} ${id}`.toLowerCase();
  if (/(claude|anthropic|sonnet|opus|haiku)/i.test(raw)) return 'Anthropic';
  if (/(gpt|openai|\bo[134]\b|\bo[134]-|chatgpt)/i.test(raw)) return 'OpenAI';
  if (/(gemini|gemma|google)/i.test(raw)) return 'Google';
  if (/deepseek/i.test(raw)) return 'DeepSeek';
  if (/(qwen|qwq|alibaba)/i.test(raw)) return 'Qwen';
  if (/(llama|meta)/i.test(raw)) return 'Meta';
  if (/(grok|xai|x\.ai)/i.test(raw)) return 'xAI';
  if (/(mistral|mixtral|codestral)/i.test(raw)) return 'Mistral';
  if (/(glm|zhipu|chatglm)/i.test(raw)) return 'Zhipu GLM';
  if (/(kimi|moonshot)/i.test(raw)) return 'Moonshot';
  if (/minimax/i.test(raw)) return 'MiniMax';
  if (ownedBy && ownedBy.trim() && !/^(system|xemarux|custom|default|router|gateway|proxy|auto|unknown)$/i.test(ownedBy.trim())) {
    return ownedBy.trim();
  }
  return 'XemaruX';
}

function inferTierFromModel(id: string, rawTier?: string): string {
  if (typeof rawTier === 'string' && rawTier.trim()) {
    return rawTier.trim().toLowerCase();
  }
  const s = id.toLowerCase();
  if (/(opus|\bpro\b|-pro\b|ultra|max\b|^o[13]|-o[13]|r1\b|thinking|reasoner)/i.test(s)) {
    return 'flagship';
  }
  if (/(haiku|mini|flash|lite|nano|fast|turbo|small)/i.test(s)) {
    return 'fast';
  }
  return 'balanced';
}

function formatModelDisplayName(id: string, explicitName?: string): string {
  if (typeof explicitName === 'string' && explicitName.trim() && explicitName.trim() !== id) {
    return explicitName.trim();
  }
  const cleanId = id.includes('/') ? id.split('/').slice(-1)[0] : id;
  return cleanId
    .split(/[-_]+/)
    .map((part) => {
      if (!part) return '';
      if (/^gpt$/i.test(part)) return 'GPT';
      if (/^glm$/i.test(part)) return 'GLM';
      if (/^r1$/i.test(part) || /^v\d+/i.test(part) || /^o\d$/i.test(part)) return part.toUpperCase();
      return part[0].toUpperCase() + part.slice(1);
    })
    .join(' ');
}

function buildAuthHeaders(apiKey: string): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey}`,
    'x-api-key': apiKey,
    Accept: 'application/json',
    'User-Agent': 'MasterFX-Gateway/1.0',
  };
}

function pickNumber(...candidates: unknown[]): number | null {
  for (const c of candidates) {
    if (c === null || c === undefined || c === '' || typeof c === 'boolean') continue;
    const n = Number(c);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function pickString(...candidates: unknown[]): string {
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return '';
}

const NON_CHAT_MODEL_PATTERN =
  /(?:^|[-_/.])(?:embed|embedding|embeddings|rerank|reranker|moderation|omni-moderation|whisper|tts|stt|transcribe|transcription|speech|audio|voice|music|lyria|suno|udio|dall-?e|imagen|flux|midjourney|sora|veo|kling|runway|wan|seedream|seedance|stable-diffusion|sdxl|sd3|bge|ocr|vision-only|image-gen|video-gen|img2img|txt2img|txt2vid)(?:$|[-_/.])/i;

const UNAVAILABLE_STATUS_PATTERN =
  /\b(?:disabled|inactive|offline|unavailable|deprecated|retired|sunset|maintenance|down|error|locked|restricted|coming[_ -]?soon|closed|archived|suspended|blocked)\b/i;

function normalizePlanToken(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ');
}

function inferAccountPlanType(
  apiKey: string,
  planText: string,
  hasPaid: boolean,
  tokens: number | null,
  balanceUsd: number | null,
  rupiah: number | null
): 'free' | 'token' | 'unlimited' | 'unknown' {
  const keyLower = (apiKey || '').trim().toLowerCase();
  const planLower = normalizePlanToken(planText);
  if (keyLower.startsWith('sk-unli') || /\b(?:unli|unlimited|flat)\b/.test(planLower)) {
    return 'unlimited';
  }
  if (/\b(?:free|gratis|trial|bansos)\b/.test(planLower) && !hasPaid) {
    return 'free';
  }
  if (
    keyLower.startsWith('sk-rou') ||
    hasPaid ||
    (tokens !== null && tokens > 0) ||
    (balanceUsd !== null && balanceUsd > 0) ||
    (rupiah !== null && rupiah > 0) ||
    /\b(?:starter|payg|token|pro|scale|reseller|paid|premium|plus|popular|pack)\b/.test(planLower)
  ) {
    return 'token';
  }
  if (!hasPaid && (tokens === 0 || balanceUsd === 0 || rupiah === 0)) {
    return 'free';
  }
  return 'unknown';
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (item && typeof item === 'object') {
        const id = (item as any).id ?? (item as any).model ?? (item as any).name;
        if (typeof id === 'string') return id.trim();
      }
      return '';
    })
    .filter(Boolean);
}

function parsePlanRank(planToken: string): number {
  const p = normalizePlanToken(planToken);
  if (!p) return 0;
  if (/\b(?:free|gratis|trial|bansos)\b/.test(p)) return 1;
  if (/\b(?:starter|basic|lite|unli|unlimited)\b/.test(p)) return 2;
  if (/\b(?:100m|250m|500m|standard|payg|token|paid|plus)\b/.test(p)) return 3;
  if (/\b(?:popular|1b|scale|2\.5b|pro)\b/.test(p)) return 4;
  if (/\b(?:reseller|enterprise|6b|max|team)\b/.test(p)) return 5;
  return 0;
}

function isModelUsableRaw(raw: any, id: string): boolean {
  if (!raw || typeof raw !== 'object') return !NON_CHAT_MODEL_PATTERN.test(id);

  // Explicit negative usability flags
  const falseMeansUnavailable = [
    raw.available,
    raw.enabled,
    raw.active,
    raw.allowed,
    raw.accessible,
    raw.usable,
    raw.can_use,
    raw.in_plan,
    raw.included,
    raw.is_active,
    raw.is_available,
    raw.is_enabled,
    raw.is_allowed,
    raw.is_accessible,
    raw.supports_chat,
  ];
  if (falseMeansUnavailable.some((v) => v === false)) return false;

  // Explicit positive blocking flags
  const trueMeansUnavailable = [
    raw.deprecated,
    raw.disabled,
    raw.offline,
    raw.maintenance,
    raw.hidden,
    raw.retired,
    raw.sunset,
    raw.is_deprecated,
    raw.is_disabled,
    raw.is_hidden,
    raw.requires_upgrade,
    raw.upgrade_required,
  ];
  if (trueMeansUnavailable.some((v) => v === true)) return false;

  // Explicit status / health strings
  const statusStr = pickString(raw.status, raw.state, raw.health, raw.availability);
  if (statusStr && UNAVAILABLE_STATUS_PATTERN.test(statusStr)) return false;

  // Check api_type / type / category / modality / capabilities
  const typeText = [
    raw.api_type,
    raw.type,
    raw.category,
    raw.model_type,
    raw.task,
    raw.modality,
    raw.output_modality,
  ]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .join(' ')
    .toLowerCase();

  if (
    typeText &&
    /\b(?:image|video|audio|speech|tts|stt|whisper|embed|embedding|rerank|moderation|music|voice|transcribe|ocr)\b/.test(
      typeText
    ) &&
    !/\b(?:chat|completion|completions|text|llm|language|messages|responses|code|coding|reasoning)\b/.test(
      typeText
    )
  ) {
    return false;
  }

  // Check supported_endpoints / endpoints if explicitly restricted without chat
  const endpoints = Array.isArray(raw.supported_endpoints)
    ? raw.supported_endpoints
    : Array.isArray(raw.endpoints)
      ? raw.endpoints
      : null;
  if (endpoints && endpoints.length > 0) {
    const joined = endpoints.map((e: any) => String(e || '').toLowerCase()).join(' ');
    const supportsChat = /chat|completions|messages|responses/.test(joined);
    if (!supportsChat) return false;
  }

  // Check output_modalities if explicitly non-text only
  if (Array.isArray(raw.output_modalities) && raw.output_modalities.length > 0) {
    const hasText = raw.output_modalities.some((m: any) =>
      /\btext\b/i.test(String(m || ''))
    );
    if (!hasText) return false;
  }

  // Fallback check on model ID for well-known non-chat media/utility models
  if (NON_CHAT_MODEL_PATTERN.test(id)) return false;

  return true;
}

function normalizeModelEntry(raw: any): InternalXemaruxModelMeta | null {
  const id = sanitizeModelId(raw?.id || raw?.model || raw?.name);
  if (!id) return null;
  const ownedBy = typeof raw?.owned_by === 'string' ? raw.owned_by : typeof raw?.vendor === 'string' ? raw.vendor : '';
  const priceInput = pickNumber(raw?.price_input, raw?.pricing?.prompt, raw?.input_price, raw?.pricing?.input) ?? 0;
  const priceOutput = pickNumber(raw?.price_output, raw?.pricing?.completion, raw?.output_price, raw?.pricing?.output) ?? 0;
  const maxInput = pickNumber(raw?.max_input, raw?.context_length, raw?.context_window, raw?.input_token_limit) ?? 0;
  const maxOutput = pickNumber(raw?.max_output, raw?.max_completion_tokens, raw?.output_token_limit) ?? 0;
  const multiplier = pickNumber(raw?.multiplier, raw?.rate_multiplier, raw?.token_multiplier);
  const idLooksFree = /(?:^|[-_/.])(?:free|bansos|gratis)(?:$|[-_/.])/i.test(id);
  const isFree = Boolean(
    raw?.free === true ||
      raw?.is_free === true ||
      raw?.bansos === true ||
      multiplier === 0 ||
      idLooksFree
  );

  const allowedPlans = [
    ...toStringArray(raw?.plans),
    ...toStringArray(raw?.allowed_plans),
    ...toStringArray(raw?.eligible_plans),
  ].map(normalizePlanToken);

  const requiredPlan = normalizePlanToken(
    pickString(raw?.min_plan, raw?.required_plan, raw?.plan_required, raw?.access_tier)
  );

  const unlimitedAllowed =
    typeof raw?.unlimited === 'boolean'
      ? raw.unlimited
      : typeof raw?.allow_unlimited === 'boolean'
        ? raw.allow_unlimited
        : typeof raw?.in_unlimited === 'boolean'
          ? raw.in_unlimited
          : typeof raw?.supports_unlimited === 'boolean'
            ? raw.supports_unlimited
            : null;

  const paidOnly =
    typeof raw?.paid_only === 'boolean'
      ? raw.paid_only
      : typeof raw?.requires_paid === 'boolean'
        ? raw.requires_paid
        : null;

  const locked = Boolean(
    raw?.locked === true ||
      raw?.is_locked === true ||
      raw?.has_access === false ||
      raw?.access === false
  );

  return {
    id,
    name: formatModelDisplayName(id, raw?.name || raw?.display_name),
    vendor: inferVendorFromModel(id, ownedBy),
    apiType: typeof raw?.api_type === 'string' ? raw.api_type : 'chat-completions',
    tier: inferTierFromModel(id, raw?.tier),
    priceInput: priceInput > 0 && priceInput < 0.01 && raw?.pricing?.prompt ? priceInput * 1_000_000 : priceInput,
    priceOutput: priceOutput > 0 && priceOutput < 0.01 && raw?.pricing?.completion ? priceOutput * 1_000_000 : priceOutput,
    maxInput: Math.max(0, Math.round(maxInput)),
    maxOutput: Math.max(0, Math.round(maxOutput)),
    free: isFree,
    blurb: typeof raw?.blurb === 'string' ? raw.blurb.trim() : typeof raw?.description === 'string' ? raw.description.trim() : '',
    ...(allowedPlans.length > 0 ? { plans: allowedPlans } : {}),
    ...(requiredPlan ? { minPlan: requiredPlan } : {}),
    usable: isModelUsableRaw(raw, id),
    locked,
    unlimitedAllowed,
    paidOnly,
    allowedPlans,
    requiredPlan,
  };
}

function toPublicModelMeta(m: InternalXemaruxModelMeta): XemaruxModelMeta {
  return {
    id: m.id,
    name: m.name,
    vendor: m.vendor,
    apiType: m.apiType,
    tier: m.tier,
    priceInput: m.priceInput,
    priceOutput: m.priceOutput,
    maxInput: m.maxInput,
    maxOutput: m.maxOutput,
    free: m.free,
    blurb: m.blurb,
    ...(m.plans ? { plans: m.plans } : {}),
    ...(m.minPlan ? { minPlan: m.minPlan } : {}),
    capabilities: detectModelCapabilities(m.id, m.tier),
  };
}

function filterModelsForAccount(
  models: InternalXemaruxModelMeta[],
  account: XemaruxAccountInfo | null,
  apiKey: string,
  forbiddenIds?: Set<string>
): XemaruxModelMeta[] {
  const allowSet =
    account?.allowedModels && account.allowedModels.length > 0
      ? new Set(account.allowedModels.map((id) => id.trim().toLowerCase()))
      : null;
  const excludeSet =
    account?.excludedModels && account.excludedModels.length > 0
      ? new Set(account.excludedModels.map((id) => id.trim().toLowerCase()))
      : null;

  const planText = account?.plan || '';
  const planType =
    account?.planType ||
    inferAccountPlanType(
      apiKey,
      planText,
      Boolean(account?.hasPaid),
      account?.tokens ?? null,
      account?.balanceUsd ?? null,
      account?.rupiah ?? null
    );
  const accountPlanNorm = normalizePlanToken(planText);
  const accountRank = parsePlanRank(accountPlanNorm || (planType === 'token' ? 'token' : planType));

  const filtered = models.filter((m) => {
    const idLower = m.id.toLowerCase();

    // 1. Must be usable chat-capable & not locked/disabled/deprecated
    if (!m.usable || m.locked) return false;

    // 2. Skip models explicitly rejected (403/404) for this session
    if (forbiddenIds && forbiddenIds.has(idLower)) return false;

    // 3. Respect explicit account allowlist / denylist from /v1/me
    if (allowSet && !allowSet.has(idLower)) return false;
    if (excludeSet && excludeSet.has(idLower)) return false;

    // 4. Unlimited coding key filtering
    if (planType === 'unlimited') {
      if (m.unlimitedAllowed === false) return false;
      if (m.allowedPlans.length > 0) {
        const allowsUnli = m.allowedPlans.some((p) =>
          /\b(?:unli|unlimited|all|any|flat)\b/.test(p)
        );
        if (!allowsUnli) return false;
      }
    }

    // 5. Free / unpaid account filtering (only allow free/bansos models)
    if (planType === 'free') {
      if (m.paidOnly === true) return false;
      if (!m.free && (m.priceInput > 0 || m.priceOutput > 0)) return false;
      if (m.allowedPlans.length > 0) {
        const allowsFree = m.allowedPlans.some((p) =>
          /\b(?:free|gratis|trial|bansos|all|any)\b/.test(p)
        );
        if (!allowsFree) return false;
      }
      if (m.requiredPlan && !/\b(?:free|gratis|trial|bansos)\b/.test(m.requiredPlan)) {
        return false;
      }
    }

    // 6. Explicit model plan list / minimum plan check
    if (accountPlanNorm && m.allowedPlans.length > 0) {
      const exactOrAll = m.allowedPlans.some(
        (p) =>
          p === 'all' ||
          p === 'any' ||
          p === accountPlanNorm ||
          accountPlanNorm.includes(p) ||
          p.includes(accountPlanNorm) ||
          (planType === 'token' && /\b(?:payg|token|paid|starter|pro|standard)\b/.test(p))
      );
      if (!exactOrAll) return false;
    }

    if (m.requiredPlan && accountRank > 0) {
      const reqRank = parsePlanRank(m.requiredPlan);
      if (reqRank > 0 && accountRank < reqRank) return false;
    }

    return true;
  });

  return filtered.map(toPublicModelMeta);
}

export async function fetchXemaruxModelsWithKey(
  apiKey: string,
  sessionId?: string,
  forceRefresh = false
): Promise<
  | { ok: true; snapshot: XemaruxCatalogSnapshot }
  | { ok: false; status: number; error: string }
> {
  if (sessionId && !forceRefresh) {
    const cached = xemaruxCatalogBySession.get(sessionId);
    if (cached && Date.now() - cached.fetchedAt < CATALOG_TTL_MS && cached.models.length > 0) {
      return { ok: true, snapshot: { ...cached, source: 'cache' } };
    }
  }

  const gatewayUrl = validateGatewayUrl(XEMARUX_DEFAULT_GATEWAY_URL);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const res = await fetch(`${gatewayUrl}/models`, {
      method: 'GET',
      headers: buildAuthHeaders(apiKey),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.status === 401) {
      return {
        ok: false,
        status: 401,
        error: 'API key XemaruX tidak valid atau sudah dicabut.',
      };
    }
    if (res.status === 403) {
      return {
        ok: false,
        status: 403,
        error: 'API key XemaruX tidak memiliki izin untuk mengakses daftar model.',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: `Gagal memeriksa API key XemaruX (HTTP ${res.status}).`,
      };
    }

    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    const rawList = Array.isArray(data?.data)
      ? data.data
      : Array.isArray(data?.models)
        ? data.models
        : Array.isArray(data)
          ? data
          : [];

    const seen = new Set<string>();
    const models: InternalXemaruxModelMeta[] = [];
    for (const item of rawList) {
      const normalized = normalizeModelEntry(item);
      if (normalized && !seen.has(normalized.id)) {
        seen.add(normalized.id);
        models.push(normalized);
      }
    }

    const snapshot: XemaruxCatalogSnapshot = {
      gatewayUrl,
      models: models.length > 0 ? models : XEMARUX_FALLBACK_MODELS,
      rawTotalModels: rawList.length > 0 ? rawList.length : XEMARUX_FALLBACK_MODELS.length,
      fetchedAt: Date.now(),
      source: models.length > 0 ? 'live' : 'fallback',
    };

    if (sessionId && models.length > 0) {
      xemaruxCatalogBySession.set(sessionId, snapshot);
    }

    return { ok: true, snapshot };
  } catch (err: any) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        error: 'Koneksi ke server XemaruX timeout. Coba lagi.',
      };
    }
    return {
      ok: false,
      status: 502,
      error: 'Tidak dapat terhubung ke server XemaruX.',
    };
  }
}

/**
 * Queries XemaruX's authenticated account endpoint: GET https://ai.xemarux.com/v1/me
 * Defensively parses balance/tokens/plan/email across common gateway shapes.
 */
export async function fetchXemaruxAccount(
  apiKey: string,
  timeoutMs = 8000
): Promise<
  | { ok: true; account: XemaruxAccountInfo }
  | { ok: false; status: number; error: string }
> {
  const gatewayUrl = validateGatewayUrl(XEMARUX_DEFAULT_GATEWAY_URL);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1200, timeoutMs));

  try {
    const res = await fetch(`${gatewayUrl}/me`, {
      method: 'GET',
      headers: buildAuthHeaders(apiKey),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.status === 401) {
      return {
        ok: false,
        status: 401,
        error: 'API key XemaruX tidak valid atau sudah dicabut.',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: `Info akun XemaruX sementara tidak tersedia (HTTP ${res.status}).`,
      };
    }

    const raw = (await res.json().catch(() => ({}))) as Record<string, any>;
    const root = raw?.data && typeof raw.data === 'object' ? raw.data : raw;
    const userObj = root?.user && typeof root.user === 'object' ? root.user : root;
    const walletObj =
      root?.wallet && typeof root.wallet === 'object'
        ? root.wallet
        : root?.balance && typeof root.balance === 'object'
          ? root.balance
          : root?.quota && typeof root.quota === 'object'
            ? root.quota
            : {};

    const balanceUsd = pickNumber(
      userObj?.balance_usd,
      root?.balance_usd,
      walletObj?.balance_usd,
      walletObj?.usd,
      userObj?.credits_usd,
      root?.credits_usd,
      root?.remaining_usd,
      typeof root?.balance === 'number' ? root.balance : null,
      typeof userObj?.balance === 'number' ? userObj.balance : null
    );

    const rupiah = pickNumber(
      userObj?.balance_idr,
      root?.balance_idr,
      walletObj?.idr,
      root?.rupiah,
      userObj?.rupiah,
      walletObj?.rupiah
    );

    const rateRp = pickNumber(root?.rate_rp, root?.rupiah_per_usd, userObj?.rate_rp);

    const tokens = pickNumber(
      userObj?.token_balance,
      root?.token_balance,
      root?.tokens,
      userObj?.tokens,
      walletObj?.tokens,
      root?.remaining_tokens,
      walletObj?.remaining_tokens,
      root?.credits,
      userObj?.credits
    );

    const usedTokens = pickNumber(
      root?.used_tokens,
      userObj?.used_tokens,
      walletObj?.used_tokens,
      root?.tokens_used,
      walletObj?.used
    );

    const limitTokens = pickNumber(
      root?.limit_tokens,
      userObj?.limit_tokens,
      walletObj?.limit_tokens,
      root?.token_limit,
      root?.quota_limit,
      walletObj?.limit
    );

    const plan = pickString(
      userObj?.plan,
      root?.plan,
      userObj?.plan_name,
      root?.plan_name,
      userObj?.tier,
      root?.tier,
      root?.subscription?.plan,
      root?.subscription?.name,
      root?.key_type
    );
    const email = pickString(userObj?.email, root?.email);
    const username = pickString(
      userObj?.username,
      userObj?.name,
      root?.username,
      root?.name,
      root?.key_name
    );
    const allowedModels = toStringArray(
      root?.allowed_models ??
        userObj?.allowed_models ??
        root?.available_models ??
        root?.plan_models ??
        root?.accessible_models ??
        root?.subscription?.models ??
        root?.models
    );
    const excludedModels = toStringArray(
      root?.excluded_models ?? root?.blocked_models ?? userObj?.blocked_models
    );
    const hasPaidRaw = userObj?.has_paid ?? root?.has_paid ?? root?.is_paid;
    const hasPaid =
      typeof hasPaidRaw === 'boolean'
        ? hasPaidRaw
        : Boolean(
            (balanceUsd !== null && balanceUsd > 0) ||
              (rupiah !== null && rupiah > 0) ||
              (tokens !== null && tokens > 0) ||
              apiKey.trim().toLowerCase().startsWith('sk-unli')
          );

    const planType = inferAccountPlanType(
      apiKey,
      plan,
      hasPaid,
      tokens,
      balanceUsd,
      rupiah
    );

    return {
      ok: true,
      account: {
        balanceUsd: balanceUsd !== null ? Math.max(0, balanceUsd) : null,
        rupiah: rupiah !== null ? Math.max(0, Math.round(rupiah)) : null,
        tokens: tokens !== null ? Math.max(0, Math.round(tokens)) : null,
        usedTokens: usedTokens !== null ? Math.max(0, Math.round(usedTokens)) : null,
        limitTokens: limitTokens !== null ? Math.max(0, Math.round(limitTokens)) : null,
        rateRp: rateRp !== null && rateRp > 0 ? rateRp : null,
        plan,
        planType,
        email,
        username,
        hasPaid,
        ...(allowedModels.length > 0 ? { allowedModels } : {}),
        ...(excludedModels.length > 0 ? { excludedModels } : {}),
        checkedAt: Date.now(),
      },
    };
  } catch (err: any) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        error: 'Koneksi ke info akun XemaruX timeout.',
      };
    }
    return {
      ok: false,
      status: 502,
      error: 'Tidak dapat memuat info akun XemaruX.',
    };
  }
}

export async function handleXemaruxModels(
  req: Request,
  url: URL,
  env?: Env
): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const force = url.searchParams.get('refresh') === 'true';
  const session = await resolveSessionFromRequest(req, env, false);

  if (!session) {
    const publicFallback = XEMARUX_FALLBACK_MODELS.map(toPublicModelMeta);
    return buildXemaruxJsonResponse(req, {
      status: true,
      source: 'fallback',
      requiresAuth: true,
      fetchedAt: Date.now(),
      consoleUrl: XEMARUX_CONSOLE_URL,
      gatewayUrl: XEMARUX_DEFAULT_GATEWAY_URL,
      totalModels: publicFallback.length,
      rawTotalModels: publicFallback.length,
      models: publicFallback,
    });
  }

  const [res, accountRes] = await Promise.all([
    fetchXemaruxModelsWithKey(session.record.apiKey, session.record.sessionId, force),
    force || !session.record.lastAccount
      ? fetchXemaruxAccount(session.record.apiKey, 5000)
      : Promise.resolve(null),
  ]);

  if (accountRes && accountRes.ok) {
    session.record.lastAccount = accountRes.account;
  }

  if (!res.ok) {
    const fail = res as { ok: false; status: number; error: string };
    const cached = xemaruxCatalogBySession.get(session.record.sessionId);
    if (fail.status === 401) {
      await deleteSessionCaches(session.record.sessionId);
      xemaruxForbiddenBySession.delete(session.record.sessionId);
      return buildXemaruxJsonResponse(
        req,
        {
          status: false,
          source: 'fallback',
          requiresAuth: true,
          message: fail.error,
          consoleUrl: XEMARUX_CONSOLE_URL,
          gatewayUrl: XEMARUX_DEFAULT_GATEWAY_URL,
          totalModels: 0,
          rawTotalModels: 0,
          models: [],
        },
        401,
        { 'Set-Cookie': buildClearSessionCookieHeader(req) }
      );
    }
    const baseList = cached?.models || XEMARUX_FALLBACK_MODELS;
    const filteredList = filterModelsForAccount(
      baseList,
      session.record.lastAccount,
      session.record.apiKey,
      getXemaruxForbiddenSet(session.record.sessionId)
    );
    return buildXemaruxJsonResponse(req, {
      status: true,
      source: cached ? 'cache' : 'fallback',
      warning: fail.error,
      fetchedAt: cached?.fetchedAt || Date.now(),
      consoleUrl: XEMARUX_CONSOLE_URL,
      gatewayUrl: XEMARUX_DEFAULT_GATEWAY_URL,
      totalModels: filteredList.length,
      rawTotalModels: cached?.rawTotalModels || baseList.length,
      models: filteredList,
    });
  }

  const filteredModels = filterModelsForAccount(
    res.snapshot.models,
    session.record.lastAccount,
    session.record.apiKey,
    getXemaruxForbiddenSet(session.record.sessionId)
  );

  return buildXemaruxJsonResponse(req, {
    status: true,
    source: res.snapshot.source,
    fetchedAt: res.snapshot.fetchedAt,
    consoleUrl: XEMARUX_CONSOLE_URL,
    gatewayUrl: res.snapshot.gatewayUrl,
    totalModels: filteredModels.length,
    rawTotalModels: res.snapshot.rawTotalModels,
    models: filteredModels,
  });
}

export async function handleXemaruxLogin(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  if (!isCsrfSafeMutation(req)) {
    return buildXemaruxErrorResponse(req, 'Permintaan lintas origin ditolak.', 403);
  }

  let apiKey = '';
  try {
    const body = (await req.json()) as Record<string, any>;
    apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
  } catch {
    return buildXemaruxErrorResponse(req, 'Payload login XemaruX tidak valid.', 400);
  }

  if (!apiKey || apiKey.length < 8 || apiKey.length > 256 || /\s/.test(apiKey)) {
    return buildXemaruxErrorResponse(req, 'Format API key XemaruX tidak valid.', 400);
  }

  const sessionId = generateSessionId();
  const [modelsRes, accountRes] = await Promise.all([
    fetchXemaruxModelsWithKey(apiKey, sessionId, true),
    fetchXemaruxAccount(apiKey),
  ]);

  if (!modelsRes.ok) {
    const fail = modelsRes as { ok: false; status: number; error: string };
    return buildXemaruxErrorResponse(req, fail.error, fail.status);
  }

  const previous = await resolveSessionFromRequest(req, env, false);
  if (previous) {
    await deleteSessionCaches(previous.record.sessionId);
  }

  const account: XemaruxAccountInfo | null = accountRes.ok ? accountRes.account : null;
  const now = Date.now();
  const maskedKey = maskXemaruxKey(apiKey);
  const record: XemaruxSessionRecord = {
    sessionId,
    apiKey,
    maskedKey,
    createdAt: now,
    lastUsedAt: now,
    lastAccount: account,
    usageLogs: [],
  };

  const sealed = await reSealSessionResponseHeaders(req, record, env);
  if (!sealed.sessionToken) {
    return buildXemaruxErrorResponse(
      req,
      'Gagal mengenkripsi sesi XemaruX pada server.',
      500
    );
  }

  const extraHeaders: Record<string, string> = {};
  if (sealed.setCookieHeader) {
    extraHeaders['Set-Cookie'] = sealed.setCookieHeader;
  }

  const filteredModels = filterModelsForAccount(
    modelsRes.snapshot.models,
    account,
    apiKey
  );

  return buildXemaruxJsonResponse(
    req,
    {
      status: true,
      ok: true,
      connected: true,
      sessionToken: sealed.sessionToken,
      maskedKey,
      account,
      models: filteredModels,
      rawTotalModels: modelsRes.snapshot.rawTotalModels,
      catalogSource: modelsRes.snapshot.source,
      catalogFetchedAt: modelsRes.snapshot.fetchedAt,
      consoleUrl: XEMARUX_CONSOLE_URL,
      gatewayUrl: modelsRes.snapshot.gatewayUrl,
    },
    200,
    extraHeaders
  );
}

export async function handleXemaruxStatus(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const session = await resolveSessionFromRequest(req, env, false);
  if (!session) {
    return buildXemaruxJsonResponse(req, {
      status: true,
      connected: false,
      reason: 'no_session',
      maskedKey: null,
      account: null,
      consoleUrl: XEMARUX_CONSOLE_URL,
    });
  }

  const [modelsRes, accountRes] = await Promise.all([
    fetchXemaruxModelsWithKey(session.record.apiKey, session.record.sessionId, false),
    fetchXemaruxAccount(session.record.apiKey),
  ]);

  const modelsFail = !modelsRes.ok
    ? (modelsRes as { ok: false; status: number; error: string })
    : null;
  const accountFail = !accountRes.ok
    ? (accountRes as { ok: false; status: number; error: string })
    : null;

  // Only disconnect on explicit 401 (invalid/revoked API key).
  if (modelsFail?.status === 401 || accountFail?.status === 401) {
    const errText =
      modelsFail?.error ||
      accountFail?.error ||
      'API key XemaruX tidak valid atau sudah dicabut.';
    await deleteSessionCaches(session.record.sessionId);
    return buildXemaruxJsonResponse(
      req,
      {
        status: false,
        connected: false,
        reason: 'invalid_key',
        error: errText,
        message: errText,
        consoleUrl: XEMARUX_CONSOLE_URL,
      },
      401,
      { 'Set-Cookie': buildClearSessionCookieHeader(req) }
    );
  }

  if (accountRes.ok) {
    session.record.lastAccount = accountRes.account;
  }

  const refreshed = await reSealSessionResponseHeaders(req, session.record, env);
  const filteredModels = modelsRes.ok
    ? filterModelsForAccount(
        modelsRes.snapshot.models,
        session.record.lastAccount,
        session.record.apiKey,
        getXemaruxForbiddenSet(session.record.sessionId)
      )
    : undefined;
  return buildXemaruxJsonResponse(
    req,
    {
      status: true,
      connected: true,
      sessionToken: refreshed.sessionToken || session.token,
      maskedKey: session.record.maskedKey,
      account: session.record.lastAccount,
      models: filteredModels,
      rawTotalModels: modelsRes.ok ? modelsRes.snapshot.rawTotalModels : undefined,
      catalogSource: modelsRes.ok ? modelsRes.snapshot.source : undefined,
      catalogFetchedAt: modelsRes.ok ? modelsRes.snapshot.fetchedAt : undefined,
      warning: modelsFail ? modelsFail.error : undefined,
      consoleUrl: XEMARUX_CONSOLE_URL,
    },
    200,
    refreshed.setCookieHeader ? { 'Set-Cookie': refreshed.setCookieHeader } : {}
  );
}

export async function handleXemaruxLogout(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  if (!isCsrfSafeMutation(req)) {
    return buildXemaruxErrorResponse(req, 'Permintaan lintas origin ditolak.', 403);
  }
  const session = await resolveSessionFromRequest(req, env, false);
  if (session) {
    await deleteSessionCaches(session.record.sessionId);
  }
  return buildXemaruxJsonResponse(
    req,
    { status: true, ok: true, connected: false },
    200,
    { 'Set-Cookie': buildClearSessionCookieHeader(req) }
  );
}

export async function handleXemaruxCheckModel(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  if (!isCsrfSafeMutation(req)) {
    return buildXemaruxErrorResponse(req, 'Permintaan lintas origin ditolak.', 403);
  }
  const session = await resolveSessionFromRequest(req, env, false);
  if (!session) {
    return buildXemaruxErrorResponse(
      req,
      'Silakan login dengan API key XemaruX terlebih dahulu.',
      401
    );
  }

  let requestedModel = '';
  try {
    const body = (await req.json()) as Record<string, any>;
    requestedModel = sanitizeModelId(body?.model);
  } catch {
    // fallback below
  }

  const targetModel = requestedModel || XEMARUX_DEFAULT_MODEL;
  const startedAt = Date.now();
  const res = await fetchXemaruxModelsWithKey(
    session.record.apiKey,
    session.record.sessionId,
    true
  );
  const latencyMs = Math.max(1, Date.now() - startedAt);

  if (!res.ok) {
    recordXemaruxModelFailure(targetModel, 30_000);
    return buildXemaruxJsonResponse(req, {
      status: false,
      ok: false,
      model: targetModel,
      latencyMs,
      message: 'Offline',
    });
  }

  const filteredModels = filterModelsForAccount(
    res.snapshot.models,
    session.record.lastAccount,
    session.record.apiKey,
    getXemaruxForbiddenSet(session.record.sessionId)
  );
  const found =
    !requestedModel ||
    filteredModels.some((m) => m.id === requestedModel);
  if (found) {
    recordXemaruxModelSuccess(targetModel, latencyMs);
  } else {
    recordXemaruxModelFailure(targetModel, 30_000);
  }

  return buildXemaruxJsonResponse(req, {
    status: found,
    ok: found,
    model: targetModel,
    latencyMs,
    message: found ? 'Online' : 'Offline',
  });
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

function aggregateSessionUsage(
  logs: XemaruxUsageSessionEntry[],
  since: string,
  until: string
): XemaruxUsageRow[] {
  const grouped = new Map<string, XemaruxUsageRow>();
  for (const item of logs) {
    if (item.dateKey < since || item.dateKey > until) continue;
    const key = `${item.model}::${item.resolved}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.requests += 1;
      existing.prompt_tokens += item.promptTokens;
      existing.completion_tokens += item.completionTokens;
      existing.cost_usd += item.costUsd;
    } else {
      grouped.set(key, {
        model: item.model,
        resolved: item.resolved,
        requests: 1,
        prompt_tokens: item.promptTokens,
        completion_tokens: item.completionTokens,
        cost_usd: item.costUsd,
      });
    }
  }
  return Array.from(grouped.values()).sort((a, b) => {
    if (b.cost_usd !== a.cost_usd) return b.cost_usd - a.cost_usd;
    return b.prompt_tokens + b.completion_tokens - (a.prompt_tokens + a.completion_tokens);
  });
}

function extractUsageRequestCount(obj: any): number {
  if (!obj || typeof obj !== 'object') return 0;
  const val = pickNumber(
    obj.requests,
    obj.total_requests,
    obj.request_count,
    obj.requests_count,
    obj.num_requests,
    obj.n_requests,
    obj.calls,
    obj.total_calls,
    obj.hits,
    obj.total_hits,
    obj.reqs,
    obj.count,
    obj.total_count,
    obj.usage_count,
    obj.messages,
    obj.n
  );
  return val !== null && val >= 0 ? Math.round(val) : 0;
}

function parseUpstreamUsageRows(data: any): {
  rows: XemaruxUsageRow[];
  extraRequests: number;
  extraInput: number;
  extraOutput: number;
  extraCost: number;
} {
  const rawRows = Array.isArray(data?.rows)
    ? data.rows
    : Array.isArray(data?.data)
      ? data.data
      : Array.isArray(data?.by_model)
        ? data.by_model
        : Array.isArray(data?.models)
          ? data.models
          : Array.isArray(data?.usage)
            ? data.usage
            : Array.isArray(data?.items)
              ? data.items
              : Array.isArray(data?.records)
                ? data.records
                : Array.isArray(data?.daily)
                  ? data.daily
                  : Array.isArray(data?.days)
                    ? data.days
                    : Array.isArray(data?.logs)
                      ? data.logs
                      : Array.isArray(data?.breakdown)
                        ? data.breakdown
                        : [];
  const rows: XemaruxUsageRow[] = [];
  let extraRequests = 0;
  let extraInput = 0;
  let extraOutput = 0;
  let extraCost = 0;

  for (const r of rawRows) {
    if (!r || typeof r !== 'object') continue;
    const reqCount = extractUsageRequestCount(r);
    const promptTok = Math.max(0, Number(r.prompt_tokens ?? r.input_tokens ?? r.total_input_tokens ?? 0) || 0);
    const compTok = Math.max(0, Number(r.completion_tokens ?? r.output_tokens ?? r.total_output_tokens ?? 0) || 0);
    const cost = Math.max(0, Number(r.cost_usd ?? r.total_cost_usd ?? r.cost ?? 0) || 0);
    const model = String(r.model || r.model_id || r.name || '').trim();
    if (!model) {
      extraRequests += reqCount;
      extraInput += promptTok;
      extraOutput += compTok;
      extraCost += cost;
      continue;
    }
    rows.push({
      model,
      resolved: String(r.resolved || r.resolved_model || model),
      requests: reqCount,
      prompt_tokens: promptTok,
      completion_tokens: compTok,
      cost_usd: cost,
    });
  }
  return { rows, extraRequests, extraInput, extraOutput, extraCost };
}

/**
 * Proxies XemaruX's usage endpoint: GET https://ai.xemarux.com/v1/usage
 * Falls back cleanly to per-session usage logs when upstream returns summary-only or unavailable.
 */
export async function handleXemaruxUsage(
  req: Request,
  url: URL,
  env?: Env
): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const session = await resolveSessionFromRequest(req, env, true);
  if (!session) {
    return buildXemaruxErrorResponse(
      req,
      'Silakan login dengan API key XemaruX terlebih dahulu.',
      401
    );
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

  const gatewayUrl = validateGatewayUrl(XEMARUX_DEFAULT_GATEWAY_URL);
  let rows: XemaruxUsageRow[] = [];
  let source: 'live' | 'session' = 'session';
  let note: string | null = null;
  let upstreamTotals: {
    requests?: number;
    prompt_tokens?: number;
    completion_tokens?: number;
    total_tokens?: number;
    cost_usd?: number;
  } | null = null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `${gatewayUrl}/usage?since=${encodeURIComponent(safeSince)}&until=${encodeURIComponent(safeUntil)}`,
      {
        method: 'GET',
        headers: buildAuthHeaders(session.record.apiKey),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as Record<string, any>;
      const parsed = parseUpstreamUsageRows(data);
      const tObj =
        data?.totals && typeof data.totals === 'object'
          ? data.totals
          : data?.summary && typeof data.summary === 'object'
            ? data.summary
            : data;

      const uReq =
        pickNumber(
          tObj?.requests,
          tObj?.total_requests,
          tObj?.request_count,
          tObj?.requests_count,
          tObj?.num_requests,
          tObj?.calls,
          tObj?.total_calls,
          tObj?.hits,
          tObj?.count,
          tObj?.reqs,
          data?.requests,
          data?.total_requests,
          data?.request_count,
          data?.calls,
          data?.hits
        ) ?? (parsed.extraRequests > 0 ? parsed.extraRequests : null);
      const uIn =
        pickNumber(
          tObj?.prompt_tokens,
          tObj?.input_tokens,
          tObj?.total_input_tokens,
          data?.prompt_tokens,
          data?.input_tokens
        ) ?? (parsed.extraInput > 0 ? parsed.extraInput : null);
      const uOut =
        pickNumber(
          tObj?.completion_tokens,
          tObj?.output_tokens,
          tObj?.total_output_tokens,
          data?.completion_tokens,
          data?.output_tokens
        ) ?? (parsed.extraOutput > 0 ? parsed.extraOutput : null);
      const uTotal = pickNumber(tObj?.total_tokens, data?.total_tokens);
      const uCost =
        pickNumber(tObj?.cost_usd, tObj?.total_cost_usd, tObj?.total_cost, data?.cost_usd) ??
        (parsed.extraCost > 0 ? parsed.extraCost : null);

      if (
        parsed.rows.length > 0 ||
        parsed.extraRequests > 0 ||
        uReq !== null ||
        uTotal !== null ||
        uIn !== null
      ) {
        rows = parsed.rows;
        upstreamTotals = {
          requests: uReq !== null ? Math.max(0, Math.round(uReq)) : undefined,
          prompt_tokens: uIn !== null ? Math.max(0, Math.round(uIn)) : undefined,
          completion_tokens: uOut !== null ? Math.max(0, Math.round(uOut)) : undefined,
          total_tokens: uTotal !== null ? Math.max(0, Math.round(uTotal)) : undefined,
          cost_usd: uCost !== null ? Math.max(0, uCost) : undefined,
        };
        source = 'live';
      } else {
        rows = aggregateSessionUsage(session.record.usageLogs, safeSince, safeUntil);
        source = 'session';
        note =
          'Menampilkan statistik pemakaian sesi aktif ini. Riwayat penuh dapat dilihat di xemarux.com.';
      }
    } else if (res.status === 401 || res.status === 403) {
      rows = aggregateSessionUsage(session.record.usageLogs, safeSince, safeUntil);
      source = 'session';
      note =
        'Menampilkan statistik pemakaian sesi aktif ini. Riwayat historis lengkap dapat dilihat di xemarux.com.';
    } else {
      rows = aggregateSessionUsage(session.record.usageLogs, safeSince, safeUntil);
      source = 'session';
      note = `Laporan server XemaruX sementara tidak tersedia (HTTP ${res.status}). Menampilkan pemakaian sesi aktif.`;
    }
  } catch {
    rows = aggregateSessionUsage(session.record.usageLogs, safeSince, safeUntil);
    source = 'session';
    note = 'Tidak dapat memuat riwayat penuh dari xemarux.com. Menampilkan pemakaian sesi aktif.';
  }

  const sessionRowsInRange = aggregateSessionUsage(session.record.usageLogs, safeSince, safeUntil);
  const sessionReqCount = sessionRowsInRange.reduce((acc, r) => acc + r.requests, 0);

  const rowTotals = rows.reduce(
    (acc, r) => ({
      requests: acc.requests + r.requests,
      prompt_tokens: acc.prompt_tokens + r.prompt_tokens,
      completion_tokens: acc.completion_tokens + r.completion_tokens,
      total_tokens: acc.total_tokens + r.prompt_tokens + r.completion_tokens,
      cost_usd: acc.cost_usd + r.cost_usd,
    }),
    {
      requests: 0,
      prompt_tokens: 0,
      completion_tokens: 0,
      total_tokens: 0,
      cost_usd: 0,
    }
  );

  const totals = {
    requests: rowTotals.requests || upstreamTotals?.requests || sessionReqCount || 0,
    prompt_tokens: rowTotals.prompt_tokens || upstreamTotals?.prompt_tokens || 0,
    completion_tokens: rowTotals.completion_tokens || upstreamTotals?.completion_tokens || 0,
    total_tokens: rowTotals.total_tokens || upstreamTotals?.total_tokens || 0,
    cost_usd: rowTotals.cost_usd || upstreamTotals?.cost_usd || 0,
  };

  return buildXemaruxJsonResponse(req, {
    status: true,
    source,
    note,
    since: safeSince,
    until: safeUntil,
    rows,
    totals,
    checkedAt: Date.now(),
  });
}

function buildXemaruxCandidateModels(
  catalog: XemaruxCatalogSnapshot,
  requestedModelId: string,
  account: XemaruxAccountInfo | null,
  apiKey: string,
  sessionId?: string,
  taskComplexity?: 'simple' | 'moderate' | 'complex'
): XemaruxModelMeta[] {
  const eligible = filterModelsForAccount(
    catalog.models,
    account,
    apiKey,
    getXemaruxForbiddenSet(sessionId)
  );
  const pool = eligible.length > 0 ? eligible : catalog.models.map(toPublicModelMeta);
  const byId = new Map<string, XemaruxModelMeta>();
  for (const m of pool) byId.set(m.id, m);

  const primary: XemaruxModelMeta = byId.get(requestedModelId) ||
    pool[0] || {
      id: requestedModelId,
      name: formatModelDisplayName(requestedModelId),
      vendor: inferVendorFromModel(requestedModelId),
      apiType: 'chat-completions',
      tier: inferTierFromModel(requestedModelId),
      priceInput: 0,
      priceOutput: 0,
      maxInput: 0,
      maxOutput: 0,
      free: false,
      blurb: '',
      capabilities: detectModelCapabilities(requestedModelId),
    };

  const backups: XemaruxModelMeta[] = [];
  const seen = new Set<string>([primary.id]);
  const nowMs = Date.now();

  const addBackup = (m?: XemaruxModelMeta) => {
    if (!m || seen.has(m.id)) return;
    if (isXemaruxModelCoolingDown(m.id, nowMs)) return;
    seen.add(m.id);
    backups.push(m);
  };

  for (const id of XEMARUX_BACKUP_PREFERRED_IDS) {
    addBackup(byId.get(id));
  }

  const healthyCatalog = pool
    .filter((m) => !seen.has(m.id) && !isXemaruxModelCoolingDown(m.id, nowMs))
    .sort((a, b) => {
      const capA = a.capabilities || detectModelCapabilities(a.id, a.tier);
      const capB = b.capabilities || detectModelCapabilities(b.id, b.tier);

      // Complexity-aware routing on fallback: prefer reasoning/flagship for complex tasks, fast for simple
      if (taskComplexity === 'complex') {
        const scoreA = capA.reasoning ? 2 : a.tier === 'flagship' ? 2 : a.tier === 'balanced' ? 1 : 0;
        const scoreB = capB.reasoning ? 2 : b.tier === 'flagship' ? 2 : b.tier === 'balanced' ? 1 : 0;
        if (scoreA !== scoreB) return scoreB - scoreA;
      } else if (taskComplexity === 'simple') {
        if (capA.fast !== capB.fast) return capA.fast ? -1 : 1;
      }

      const latA = xemaruxModelHealth.get(a.id)?.latencyMs ?? Number.POSITIVE_INFINITY;
      const latB = xemaruxModelHealth.get(b.id)?.latencyMs ?? Number.POSITIVE_INFINITY;
      if (Number.isFinite(latA) !== Number.isFinite(latB)) {
        return Number.isFinite(latA) ? -1 : 1;
      }
      if (Number.isFinite(latA) && Number.isFinite(latB) && Math.abs(latA - latB) > 250) {
        return latA - latB;
      }
      const tierScore = (t: string) =>
        t === 'fast' ? 0 : t === 'balanced' ? 1 : 2;
      return tierScore(a.tier.toLowerCase()) - tierScore(b.tier.toLowerCase());
    });

  for (const m of healthyCatalog) {
    if (backups.length >= 5) break;
    addBackup(m);
  }

  return [primary, ...backups.slice(0, 5)];
}

function stripThinkingTags(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/<(?:think|thinking|reasoning)>[\s\S]*?<\/(?:think|thinking|reasoning)>/gi, '')
    .trim();
}

function extractChartDrawFromToolCalls(message: any): string {
  const calls: any[] = [];
  if (Array.isArray(message?.tool_calls)) calls.push(...message.tool_calls);
  if (message?.function_call && typeof message.function_call === 'object') {
    calls.push({ function: message.function_call });
  }
  if (calls.length === 0) return '';

  const commands: any[] = [];
  for (const call of calls) {
    const fn = call?.function || call;
    const rawArgs = fn?.arguments ?? call?.input;
    let parsed: any = null;
    if (typeof rawArgs === 'string') {
      try {
        parsed = JSON.parse(rawArgs);
      } catch {
        continue;
      }
    } else if (rawArgs && typeof rawArgs === 'object') {
      parsed = rawArgs;
    }
    if (!parsed) continue;
    if (Array.isArray(parsed)) {
      commands.push(...parsed);
    } else if (Array.isArray(parsed.drawings)) {
      commands.push(...parsed.drawings);
    } else if (Array.isArray(parsed.commands)) {
      commands.push(...parsed.commands);
    } else if (typeof parsed === 'object' && (parsed.tool || parsed.action || Array.isArray(parsed.shapes))) {
      commands.push(parsed);
    }
  }
  if (commands.length === 0) return '';
  return `\`\`\`chart-draw\n${JSON.stringify(commands.slice(0, 200))}\n\`\`\``;
}

const CONTINUATION_PROMPT =
  'Lanjutkan langsung tepat dari akhir teks di atas sampai selesai sepenuhnya. Jangan mengulang kata atau bagian yang sudah tertulis, jangan beri pengantar atau permintaan maaf, dan pertahankan format yang sama (jika sedang di tengah tabel Markdown atau blok kode, selesaikan baris dan penutupnya sampai tuntas).';

function isLengthFinishReason(reason: string): boolean {
  const r = String(reason || '').trim().toLowerCase();
  return r === 'length' || r === 'max_tokens' || r === 'max_output_tokens' || r === 'incomplete';
}

function isNormalStopReason(reason: string): boolean {
  const r = String(reason || '').trim().toLowerCase();
  return (
    r === 'stop' ||
    r === 'end_turn' ||
    r === 'stop_sequence' ||
    r === 'tool_calls' ||
    r === 'function_call' ||
    r === 'content_filter'
  );
}

function findExactSuffixPrefixOverlap(existing: string, incoming: string): number {
  if (!existing || !incoming) return 0;
  const maxCheck = Math.min(existing.length, incoming.length, 400);
  for (let len = maxCheck; len >= 4; len--) {
    if (existing.endsWith(incoming.slice(0, len))) {
      return len;
    }
  }
  return 0;
}

function couldBeSuffixPrefixOverlap(existing: string, pendingPrefix: string): boolean {
  if (!existing || !pendingPrefix || pendingPrefix.length > 240) return false;
  const tail = existing.slice(-400);
  const idx = tail.indexOf(pendingPrefix);
  if (idx === -1) return false;
  // Wait only if pendingPrefix could still grow to match the END of existing
  return idx + pendingPrefix.length <= tail.length;
}

function parseSseOrJsonCompletion(rawText: string, contentType: string): {
  text: string;
  resolvedModel: string;
  promptTokens: number;
  completionTokens: number;
  finishReason: string;
} {
  const trimmed = (rawText || '').trim();
  const looksLikeSse =
    contentType.includes('text/event-stream') ||
    /(?:^|\n)data:\s*\{/.test(trimmed);

  if (looksLikeSse) {
    let text = '';
    let resolvedModel = '';
    let promptTokens = 0;
    let completionTokens = 0;
    let finishReason = '';
    const lines = trimmed.split(/\r?\n/);
    for (const line of lines) {
      const cleanLine = line.trim();
      if (!cleanLine.startsWith('data:')) continue;
      const payload = cleanLine.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const chunk = JSON.parse(payload);
        if (typeof chunk?.model === 'string' && chunk.model.trim()) {
          resolvedModel = chunk.model.trim();
        }
        const fr =
          chunk?.choices?.[0]?.finish_reason ??
          chunk?.choices?.[0]?.stop_reason ??
          chunk?.delta?.stop_reason ??
          chunk?.stop_reason;
        if (typeof fr === 'string' && fr) {
          finishReason = fr;
        }
        const delta = chunk?.choices?.[0]?.delta?.content ?? chunk?.delta?.text ?? chunk?.choices?.[0]?.text;
        if (typeof delta === 'string') text += delta;
        if (chunk?.usage) {
          promptTokens = Number(chunk.usage.prompt_tokens ?? chunk.usage.input_tokens) || promptTokens;
          completionTokens = Number(chunk.usage.completion_tokens ?? chunk.usage.output_tokens) || completionTokens;
        }
      } catch {
        // skip malformed chunk
      }
    }
    return {
      text: stripThinkingTags(text),
      resolvedModel,
      promptTokens,
      completionTokens,
      finishReason,
    };
  }

  let data: Record<string, any> = {};
  try {
    data = JSON.parse(trimmed) as Record<string, any>;
  } catch {
    return { text: '', resolvedModel: '', promptTokens: 0, completionTokens: 0, finishReason: '' };
  }

  const choiceMsg = data?.choices?.[0]?.message;
  const rawContent =
    choiceMsg?.content ??
    data?.choices?.[0]?.text ??
    data?.content;

  let text =
    typeof rawContent === 'string'
      ? rawContent
      : Array.isArray(rawContent)
        ? rawContent
            .map((part: any) => {
              if (typeof part === 'string') return part;
              if (part?.type === 'thinking' || part?.type === 'reasoning') return '';
              if (typeof part?.text === 'string') return part.text;
              return '';
            })
            .join('')
        : '';

  text = stripThinkingTags(text);
  const toolDrawBlock = extractChartDrawFromToolCalls(choiceMsg);
  if (toolDrawBlock && !/```(?:chart[-_ ]?draw|mfx[-_ ]?draw)/i.test(text)) {
    text = `${text}\n\n${toolDrawBlock}`.trim();
  }

  const finishReason = String(
    data?.choices?.[0]?.finish_reason ??
      data?.choices?.[0]?.stop_reason ??
      data?.stop_reason ??
      ''
  ).trim();

  return {
    text,
    resolvedModel: typeof data?.model === 'string' && data.model.trim() ? data.model.trim() : '',
    promptTokens: Number(data?.usage?.prompt_tokens ?? data?.usage?.input_tokens) || 0,
    completionTokens: Number(data?.usage?.completion_tokens ?? data?.usage?.output_tokens) || 0,
    finishReason,
  };
}

async function callXemaruxCompletionOnce(params: {
  gatewayUrl: string;
  apiKey: string;
  model: XemaruxModelMeta;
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
      completionTokens: number;
      elapsedMs: number;
    }
  | { ok: false; status: number; error: string; fatalAuthOrBilling?: boolean; retryable?: boolean }
> {
  const { gatewayUrl, apiKey, model, prompt, systemPrompt, parentSignal, timeoutMs } = params;
  const startedAt = Date.now();
  const isReasoningModel = /^(?:o1|o3|o4|gpt-5|gpt-6)(?:[-.]|$)|(?:astra|thinking|reasoner|deepseek-r1|claude-opus-5)/i.test(
    model.id
  );

  const attempt = async (useSystemRole: boolean, includeTemperature: boolean) => {
    if (parentSignal?.aborted) {
      const abortErr = new Error('Permintaan dibatalkan oleh klien.');
      abortErr.name = 'AbortError';
      return { err: abortErr };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const onAbort = () => controller.abort();
    parentSignal?.addEventListener('abort', onAbort, { once: true });

    const messages = useSystemRole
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
    if (includeTemperature && !isReasoningModel) {
      body.temperature = 0.45;
    }

    try {
      const res = await fetch(`${gatewayUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'x-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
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

  let out = await attempt(!isReasoningModel, !isReasoningModel);
  if ('res' in out && (out.res.status === 400 || out.res.status === 422) && !isReasoningModel) {
    // First retry keeping the system prompt intact but dropping temperature (common Opus/router quirk)
    out = await attempt(true, false);
    if ('res' in out && (out.res.status === 400 || out.res.status === 422)) {
      out = await attempt(false, false);
    }
  }

  if ('err' in out) {
    const isAbort = out.err?.name === 'AbortError';
    if (parentSignal?.aborted) {
      return { ok: false, status: 499, error: 'Permintaan dibatalkan oleh klien.' };
    }
    recordXemaruxModelFailure(model.id, 30_000);
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      error: isAbort
        ? 'Permintaan ke XemaruX timeout. Silakan coba lagi.'
        : 'Koneksi ke server XemaruX gagal.',
      retryable: true,
    };
  }

  const { res } = out;
  if (res.status === 401) {
    return {
      ok: false,
      status: 401,
      error: 'API key XemaruX tidak valid atau sudah dicabut. Silakan login ulang di Pengaturan AI.',
      fatalAuthOrBilling: true,
    };
  }
  if (res.status === 402) {
    return {
      ok: false,
      status: 402,
      error: 'Saldo / kuota XemaruX tidak mencukupi. Silakan top up di xemarux.com.',
      fatalAuthOrBilling: true,
    };
  }
  if (res.status === 403) {
    recordXemaruxModelFailure(model.id, 120_000);
    return {
      ok: false,
      status: 403,
      error: 'Akses model XemaruX ditolak untuk API key ini.',
      retryable: true,
    };
  }
  if (res.status === 404 || res.status === 429 || res.status >= 500) {
    recordXemaruxModelFailure(model.id, res.status === 429 ? 45_000 : 90_000);
    return {
      ok: false,
      status: res.status >= 500 ? 502 : res.status,
      error:
        res.status === 404
          ? `Model XemaruX "${model.id}" tidak tersedia.`
          : res.status === 429
            ? 'Batas permintaan XemaruX tercapai sementara. Coba lagi sebentar.'
            : `Server XemaruX gagal merespons (HTTP ${res.status}).`,
      retryable: true,
    };
  }
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: `Server XemaruX gagal merespons (HTTP ${res.status}).`,
      retryable: false,
    };
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawBody = await res.text().catch(() => '');
  const parsed = parseSseOrJsonCompletion(rawBody, contentType);
  const text = parsed.text.trim();

  if (!text || isDegenerateXemaruxResponse(text)) {
    recordXemaruxModelFailure(model.id, 45_000);
    return {
      ok: false,
      status: 502,
      error: 'Respons dari XemaruX kosong atau terlalu singkat. Coba model lain.',
      retryable: true,
    };
  }

  const elapsedMs = Math.max(1, Date.now() - startedAt);
  recordXemaruxModelSuccess(model.id, elapsedMs);

  return {
    ok: true,
    text,
    resolvedModel: parsed.resolvedModel || model.id,
    promptTokens: parsed.promptTokens,
    completionTokens: parsed.completionTokens,
    elapsedMs,
  };
}

export async function generateWithXemarux(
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
      account: XemaruxAccountInfo | null;
      promptTokens?: number;
      completionTokens?: number;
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
      error: 'Belum login XemaruX. Silakan masukkan API key XemaruX di Pengaturan AI.',
    };
  }

  const cachedCatalog = xemaruxCatalogBySession.get(session.record.sessionId);
  let catalog: XemaruxCatalogSnapshot;
  if (cachedCatalog && Date.now() - cachedCatalog.fetchedAt < CATALOG_TTL_MS && cachedCatalog.models.length > 0) {
    catalog = cachedCatalog;
  } else {
    const fetched = await fetchXemaruxModelsWithKey(
      session.record.apiKey,
      session.record.sessionId,
      false
    );
    catalog = fetched.ok
      ? fetched.snapshot
      : cachedCatalog || {
          gatewayUrl: XEMARUX_DEFAULT_GATEWAY_URL,
          models: XEMARUX_FALLBACK_MODELS,
          rawTotalModels: XEMARUX_FALLBACK_MODELS.length,
          fetchedAt: Date.now(),
          source: 'fallback',
        };
  }

  const safeRequested = sanitizeModelId(requestedModel);
  const eligible = filterModelsForAccount(
    catalog.models,
    session.record.lastAccount,
    session.record.apiKey,
    getXemaruxForbiddenSet(session.record.sessionId)
  );
  const defaultPool = eligible.length > 0 ? eligible : catalog.models;
  const defaultModelId =
    defaultPool.find((m) => m.tier === 'balanced')?.id ||
    defaultPool[0]?.id ||
    XEMARUX_DEFAULT_MODEL;
  const primaryModelId = safeRequested || defaultModelId;
  const candidateModels = buildXemaruxCandidateModels(
    catalog,
    primaryModelId,
    session.record.lastAccount,
    session.record.apiKey,
    session.record.sessionId
  );
  const systemPrompt = (options.systemPrompt || MASTERFX_MENTOR_SYSTEM_PROMPT).trim();

  let lastError: { status: number; error: string } = {
    status: 502,
    error: 'Server XemaruX gagal merespons. Silakan coba lagi.',
  };

  const totalDeadlineMs = 48_000;
  const startedAllAt = Date.now();

  for (let i = 0; i < candidateModels.length; i++) {
    if (req.signal?.aborted) {
      return { ok: false, status: 499, error: 'Permintaan dibatalkan oleh klien.' };
    }
    const remainingMs = totalDeadlineMs - (Date.now() - startedAllAt);
    if (remainingMs < 3500) {
      break;
    }
    const candidate = candidateModels[i];
    const perAttemptBudget = i === 0 ? 28_000 : 14_000;
    const result = await callXemaruxCompletionOnce({
      gatewayUrl: catalog.gatewayUrl,
      apiKey: session.record.apiKey,
      model: candidate,
      prompt,
      systemPrompt,
      parentSignal: req.signal,
      timeoutMs: Math.min(perAttemptBudget, remainingMs),
    });

    if (result.ok) {
      const priceIn = candidate.priceInput || 0;
      const priceOut = candidate.priceOutput || 0;
      const costUsd =
        (result.promptTokens / 1_000_000) * priceIn +
        (result.completionTokens / 1_000_000) * priceOut;

      session.record.usageLogs.push({
        dateKey: toDateKeyUtc(new Date()),
        model: candidate.id,
        resolved: result.resolvedModel,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        costUsd,
      });
      await saveUsageLogs(
        session.record.sessionId,
        session.record.usageLogs,
        options.env
      );

      // Keep post-completion balance refresh tight so chart drawings & text render immediately
      const accRes = await fetchXemaruxAccount(session.record.apiKey, 2500);
      if (accRes.ok) {
        session.record.lastAccount = accRes.account;
      }

      const refreshed = await reSealSessionResponseHeaders(req, session.record, options.env);

      return {
        ok: true,
        text: result.text,
        model: candidate.id,
        modelName: candidate.name || candidate.id,
        ...(candidate.id !== primaryModelId ? { fallbackFrom: primaryModelId } : {}),
        elapsedMs: result.elapsedMs,
        account: accRes.ok ? accRes.account : session.record.lastAccount,
        promptTokens: result.promptTokens || undefined,
        completionTokens: result.completionTokens || undefined,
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
        await deleteSessionCaches(session.record.sessionId);
        return {
          ok: false,
          status: 401,
          error: fail.error,
          setCookieHeader: buildClearSessionCookieHeader(req),
        };
      }
      return { ok: false, status: fail.status, error: fail.error };
    }
    if (fail.status === 403 || fail.status === 404) {
      markXemaruxModelForbidden(session.record.sessionId, candidate.id);
    }
    if (!fail.retryable || req.signal?.aborted) {
      return { ok: false, status: fail.status, error: fail.error };
    }
  }

  return { ok: false, status: lastError.status, error: lastError.error };
}

export interface XemaruxStreamCallbacks {
  onMeta?: (info: {
    model: string;
    modelName: string;
    fallbackFrom?: string;
    preserveStream?: boolean;
  }) => void;
  onContinue?: (info: {
    model: string;
    reason: 'length' | 'stalled' | 'incomplete';
    attempt: number;
  }) => void;
  onTextDelta?: (delta: string) => void;
  onReasoningDelta?: (delta: string) => void;
}

type XemaruxStreamAttemptResult =
  | {
      ok: true;
      text: string;
      resolvedModel: string;
      promptTokens: number;
      completionTokens: number;
      elapsedMs: number;
      finishReason: string;
      sawDone: boolean;
      truncated: boolean;
      stalled: boolean;
      incomplete: boolean;
    }
  | {
      ok: false;
      status: number;
      error: string;
      fatalAuthOrBilling?: boolean;
      retryable?: boolean;
      emittedAny?: boolean;
      emittedTextLen?: number;
      emittedText?: string;
      finishReason?: string;
      stalled?: boolean;
      promptTokens?: number;
      completionTokens?: number;
      resolvedModel?: string;
    };

async function callXemaruxCompletionStream(params: {
  gatewayUrl: string;
  apiKey: string;
  model: XemaruxModelMeta;
  prompt: string;
  systemPrompt: string;
  messagesOverride?: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  parentSignal?: AbortSignal;
  firstTokenTimeoutMs: number;
  totalTimeoutMs?: number;
  reasoningEffort?: 'low' | 'medium' | 'high';
  onTextDelta?: (delta: string) => void;
  onReasoningDelta?: (delta: string) => void;
}): Promise<XemaruxStreamAttemptResult> {
  const {
    gatewayUrl,
    apiKey,
    model,
    prompt,
    systemPrompt,
    messagesOverride,
    parentSignal,
    firstTokenTimeoutMs,
    totalTimeoutMs = 0,
    reasoningEffort,
    onTextDelta,
    onReasoningDelta,
  } = params;
  const startedAt = Date.now();
  const caps = model.capabilities || detectModelCapabilities(model.id, model.tier);
  const quirk = learnedModelQuirks.get(model.id.toLowerCase());
  const isReasoningModel = caps.reasoning;
  const supportsReasoningEffort =
    REASONING_EFFORT_CAPABLE_PATTERN.test(model.id.trim().toLowerCase()) &&
    !quirk?.dropReasoningEffort;

  let emittedAny = false;
  let emittedTextLen = 0;
  let reasoningLen = 0;
  let upstreamStreamError = '';
  let finishReason = '';
  let sawDone = false;
  // Fast stall detection once text has started streaming so we auto-continue quickly instead of hanging
  const thinkingIdleTimeoutMs = isReasoningModel ? 75_000 : 50_000;
  const streamingIdleTimeoutMs = 35_000;

  const readUpstreamErrorDetail = async (resp: Response): Promise<string> => {
    try {
      const raw = await resp.text();
      if (!raw) return '';
      try {
        const parsed = JSON.parse(raw);
        const msg =
          parsed?.error?.message ||
          (typeof parsed?.error === 'string' ? parsed.error : '') ||
          parsed?.message ||
          '';
        return String(msg || '').trim().slice(0, 260);
      } catch {
        return raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220);
      }
    } catch {
      return '';
    }
  };

  const attempt = async (
    useSystemRole: boolean,
    includeTemperature: boolean,
    includeStreamOptions = true,
    useStream = true,
    includeReasoningEffort = false
  ) => {
    if (parentSignal?.aborted) {
      const abortErr = new Error('Permintaan dibatalkan oleh klien.');
      abortErr.name = 'AbortError';
      return { err: abortErr };
    }
    const controller = new AbortController();
    let timedOutReason: 'first_token' | 'idle' | 'total' | null = null;
    const firstTimer = setTimeout(() => {
      if (!emittedAny) {
        timedOutReason = 'first_token';
        controller.abort();
      }
    }, firstTokenTimeoutMs);
    let idleTimer: ReturnType<typeof setTimeout> | null = null;
    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      const waitMs = emittedTextLen > 0 ? streamingIdleTimeoutMs : thinkingIdleTimeoutMs;
      idleTimer = setTimeout(() => {
        timedOutReason = 'idle';
        controller.abort();
      }, waitMs);
    };
    const totalTimer =
      totalTimeoutMs > 0
        ? setTimeout(() => {
            timedOutReason = 'total';
            controller.abort();
          }, totalTimeoutMs)
        : null;
    const onAbort = () => controller.abort();
    parentSignal?.addEventListener('abort', onAbort, { once: true });

    const messages = messagesOverride
      ? useSystemRole
        ? messagesOverride
        : (() => {
            const sysParts = messagesOverride
              .filter((m) => m.role === 'system')
              .map((m) => m.content)
              .join('\n\n')
              .trim();
            const rest = messagesOverride
              .filter((m) => m.role !== 'system')
              .map((m) => ({ ...m }));
            if (sysParts && rest.length > 0 && rest[0].role === 'user') {
              rest[0].content = `${sysParts}\n\n${rest[0].content}`;
            } else if (sysParts) {
              rest.unshift({ role: 'user', content: sysParts });
            }
            return rest;
          })()
      : useSystemRole
        ? [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: prompt },
          ]
        : [{ role: 'user', content: `${systemPrompt}\n\n${prompt}` }];

    const body: Record<string, any> = {
      model: model.id,
      messages,
      stream: useStream,
    };
    if (useStream && includeStreamOptions) {
      body.stream_options = { include_usage: true };
    }
    if (includeReasoningEffort && reasoningEffort) {
      body.reasoning_effort = reasoningEffort;
    }
    if (includeTemperature && !isReasoningModel) {
      body.temperature = 0.45;
    }

    const cleanupTimers = () => {
      clearTimeout(firstTimer);
      if (idleTimer) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      if (totalTimer) {
        clearTimeout(totalTimer);
      }
      parentSignal?.removeEventListener('abort', onAbort);
    };

    try {
      const res = await fetch(`${gatewayUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'x-api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: useStream ? 'text/event-stream, application/json' : 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      resetIdleTimer();
      return {
        res,
        firstTimer,
        totalTimer,
        resetIdleTimer,
        cleanupTimers,
        getTimedOutReason: () => timedOutReason,
      };
    } catch (err: any) {
      cleanupTimers();
      return { err, timedOutReason };
    }
  };

  let out = await attempt(
    caps.supportsSystemRole,
    caps.supportsTemperature,
    !quirk?.dropStreamOptions,
    true,
    Boolean(supportsReasoningEffort && reasoningEffort)
  );
  if ('res' in out && (out.res.status === 400 || out.res.status === 422)) {
    out.cleanupTimers();
    const idLower = model.id.toLowerCase();
    // 1) Drop stream_options, temperature, and reasoning_effort
    out = await attempt(caps.supportsSystemRole, false, false, true, false);
    if ('res' in out && out.res.ok) {
      learnedModelQuirks.set(idLower, {
        ...quirk,
        dropStreamOptions: true,
        dropTemperature: true,
        ...(supportsReasoningEffort && reasoningEffort ? { dropReasoningEffort: true } : {}),
        updatedAt: Date.now(),
      });
    } else if ('res' in out && (out.res.status === 400 || out.res.status === 422)) {
      out.cleanupTimers();
      // 2) Drop system role as well
      out = await attempt(false, false, false, true);
      if ('res' in out && out.res.ok) {
        learnedModelQuirks.set(idLower, {
          dropStreamOptions: true,
          dropTemperature: true,
          dropSystemRole: true,
          updatedAt: Date.now(),
        });
      } else if ('res' in out && (out.res.status === 400 || out.res.status === 422)) {
        out.cleanupTimers();
        // 3) Final compatibility attempt without stream:true (for non-streaming router models)
        out = await attempt(false, false, false, false);
      }
    }
  }

  if ('err' in out) {
    if (parentSignal?.aborted) {
      return { ok: false, status: 499, error: 'Permintaan dibatalkan oleh klien.', emittedAny };
    }
    recordXemaruxModelFailure(model.id, 30_000);
    const isAbort = out.err?.name === 'AbortError' || Boolean(out.timedOutReason);
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      error: isAbort
        ? 'Permintaan ke XemaruX timeout. Silakan coba lagi.'
        : 'Koneksi ke server XemaruX gagal.',
      retryable: true,
      emittedAny,
    };
  }

  const { res, firstTimer, resetIdleTimer, cleanupTimers, getTimedOutReason } = out;
  if (res.status === 401) {
    cleanupTimers();
    return {
      ok: false,
      status: 401,
      error: 'API key XemaruX tidak valid atau sudah dicabut. Silakan login ulang di Pengaturan AI.',
      fatalAuthOrBilling: true,
      emittedAny,
    };
  }
  if (res.status === 402) {
    cleanupTimers();
    return {
      ok: false,
      status: 402,
      error: 'Saldo / kuota XemaruX tidak mencukupi. Silakan top up di xemarux.com.',
      fatalAuthOrBilling: true,
      emittedAny,
    };
  }
  if (res.status === 403) {
    const detail = await readUpstreamErrorDetail(res);
    cleanupTimers();
    recordXemaruxModelFailure(model.id, 120_000);
    return {
      ok: false,
      status: 403,
      error: detail
        ? `Akses model "${model.id}" ditolak: ${detail}`
        : `Akses model XemaruX "${model.id}" ditolak untuk API key ini.`,
      retryable: true,
      emittedAny,
    };
  }
  const bansosExhausted = (res.headers.get('x-bansos-exhausted') || '').toLowerCase() === 'true';
  if (res.status === 404 || res.status === 429 || res.status >= 500 || bansosExhausted) {
    const detail = await readUpstreamErrorDetail(res);
    cleanupTimers();
    recordXemaruxModelFailure(model.id, res.status === 429 || bansosExhausted ? 45_000 : 90_000);
    return {
      ok: false,
      status: res.status >= 500 ? 502 : res.status || 429,
      error: bansosExhausted
        ? `Kuota gratis model "${model.id}" sedang habis. Mencoba model lain.`
        : res.status === 404
          ? `Model XemaruX "${model.id}" tidak tersedia.`
          : res.status === 429
            ? detail || 'Batas permintaan XemaruX tercapai sementara. Mencoba model lain.'
            : detail
              ? `Server XemaruX (${model.id}) error HTTP ${res.status}: ${detail}`
              : `Server XemaruX gagal merespons (HTTP ${res.status}).`,
      retryable: true,
      emittedAny,
    };
  }
  if (!res.ok) {
    const detail = await readUpstreamErrorDetail(res);
    cleanupTimers();
    recordXemaruxModelFailure(model.id, 45_000);
    return {
      ok: false,
      status: res.status,
      error: detail
        ? `Model "${model.id}" (HTTP ${res.status}): ${detail}`
        : `Server XemaruX gagal merespons (HTTP ${res.status}).`,
      retryable: true,
      emittedAny,
    };
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  // If upstream returned buffered JSON instead of SSE despite stream: true
  if (!contentType.includes('text/event-stream') && res.body === null) {
    cleanupTimers();
    const rawBody = await res.text().catch(() => '');
    const parsed = parseSseOrJsonCompletion(rawBody, contentType);
    const text = parsed.text.trim();
    if (!text || isDegenerateXemaruxResponse(text)) {
      recordXemaruxModelFailure(model.id, 45_000);
      return {
        ok: false,
        status: 502,
        error: 'Respons dari XemaruX kosong atau terlalu singkat. Coba model lain.',
        retryable: true,
      };
    }
    emittedAny = true;
    onTextDelta?.(text);
    const elapsedMs = Math.max(1, Date.now() - startedAt);
    recordXemaruxModelSuccess(model.id, elapsedMs);
    return {
      ok: true,
      text,
      resolvedModel: parsed.resolvedModel || model.id,
      promptTokens: parsed.promptTokens,
      completionTokens: parsed.completionTokens,
      elapsedMs,
      finishReason: parsed.finishReason || 'stop',
      sawDone: true,
      truncated: isLengthFinishReason(parsed.finishReason),
      stalled: false,
      incomplete: false,
    };
  }

  if (contentType.includes('application/json') && !contentType.includes('text/event-stream')) {
    try {
      const rawBody = await res.text();
      cleanupTimers();
      const parsed = parseSseOrJsonCompletion(rawBody, contentType);
      const text = parsed.text.trim();
      if (!text || isDegenerateXemaruxResponse(text)) {
        recordXemaruxModelFailure(model.id, 45_000);
        return {
          ok: false,
          status: 502,
          error: 'Respons dari XemaruX kosong atau terlalu singkat. Coba model lain.',
          retryable: true,
        };
      }
      emittedAny = true;
      emittedTextLen += text.length;
      onTextDelta?.(text);
      const elapsedMs = Math.max(1, Date.now() - startedAt);
      recordXemaruxModelSuccess(model.id, elapsedMs);
      return {
        ok: true,
        text,
        resolvedModel: parsed.resolvedModel || model.id,
        promptTokens: parsed.promptTokens,
        completionTokens: parsed.completionTokens,
        elapsedMs,
        finishReason: parsed.finishReason || 'stop',
        sawDone: true,
        truncated: isLengthFinishReason(parsed.finishReason),
        stalled: false,
        incomplete: false,
      };
    } catch {
      cleanupTimers();
      recordXemaruxModelFailure(model.id, 45_000);
      return {
        ok: false,
        status: 502,
        error: 'Gagal membaca respons dari XemaruX.',
        retryable: true,
      };
    }
  }

  // True SSE streaming read loop
  let fullText = '';
  let resolvedModel = '';
  let promptTokens = 0;
  let completionTokens = 0;
  const toolArgBuffers: Record<number, { name: string; args: string }> = {};
  let rawFallbackBuf = '';

  try {
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const processLine = (rawLine: string) => {
      const cleanLine = rawLine.trim();
      if (!cleanLine || cleanLine.startsWith(':')) return;
      if (!cleanLine.startsWith('data:')) return;
      const payload = cleanLine.slice(5).trim();
      if (!payload) return;
      if (payload === '[DONE]') {
        sawDone = true;
        return;
      }
      try {
        const chunk = JSON.parse(payload);
        if (chunk?.error) {
          const errMsg =
            typeof chunk.error === 'string'
              ? chunk.error
              : typeof chunk.error?.message === 'string'
                ? chunk.error.message
                : 'Upstream AI mengirim error saat streaming.';
          upstreamStreamError = errMsg;
          return;
        }
        if (typeof chunk?.model === 'string' && chunk.model.trim()) {
          resolvedModel = chunk.model.trim();
        }
        if (chunk?.usage) {
          promptTokens = Number(chunk.usage.prompt_tokens ?? chunk.usage.input_tokens) || promptTokens;
          completionTokens = Number(chunk.usage.completion_tokens ?? chunk.usage.output_tokens) || completionTokens;
        }
        const choice = chunk?.choices?.[0];
        const fr =
          choice?.finish_reason ??
          choice?.stop_reason ??
          chunk?.delta?.stop_reason ??
          chunk?.stop_reason;
        if (typeof fr === 'string' && fr) {
          finishReason = fr;
        }
        const deltaObj = choice?.delta;

        const reasoningDelta =
          deltaObj?.reasoning_content ??
          deltaObj?.reasoning ??
          (deltaObj?.type === 'thinking' && typeof deltaObj?.text === 'string' ? deltaObj.text : undefined);
        if (typeof reasoningDelta === 'string' && reasoningDelta.length > 0) {
          if (!emittedAny) {
            emittedAny = true;
            clearTimeout(firstTimer);
          }
          reasoningLen += reasoningDelta.length;
          resetIdleTimer();
          onReasoningDelta?.(reasoningDelta);
        }

        const textDelta =
          typeof deltaObj?.content === 'string'
            ? deltaObj.content
            : typeof chunk?.delta?.text === 'string'
              ? chunk.delta.text
              : typeof choice?.text === 'string'
                ? choice.text
                : '';
        if (textDelta) {
          if (!emittedAny) {
            emittedAny = true;
            clearTimeout(firstTimer);
          }
          fullText += textDelta;
          emittedTextLen += textDelta.length;
          resetIdleTimer();
          onTextDelta?.(textDelta);
        }

        if (Array.isArray(deltaObj?.tool_calls)) {
          for (const tc of deltaObj.tool_calls) {
            const idx = Number(tc?.index ?? 0);
            if (!toolArgBuffers[idx]) toolArgBuffers[idx] = { name: '', args: '' };
            if (tc?.function?.name) toolArgBuffers[idx].name += String(tc.function.name);
            if (tc?.function?.arguments) {
              const argChunk = String(tc.function.arguments);
              toolArgBuffers[idx].args += argChunk;
              if (!emittedAny) {
                emittedAny = true;
                clearTimeout(firstTimer);
              }
              resetIdleTimer();
              onTextDelta?.(argChunk);
            }
          }
        }
      } catch {
        // skip malformed SSE chunk
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const decoded = decoder.decode(value, { stream: true });
      if (rawFallbackBuf.length < 20_000_000) rawFallbackBuf += decoded;
      buffer += decoded;
      let nlIdx = buffer.indexOf('\n');
      while (nlIdx !== -1) {
        const line = buffer.slice(0, nlIdx);
        buffer = buffer.slice(nlIdx + 1);
        processLine(line);
        nlIdx = buffer.indexOf('\n');
      }
    }
    if (buffer.trim()) {
      processLine(buffer);
    }
  } catch (err: any) {
    cleanupTimers();
    if (parentSignal?.aborted) {
      return {
        ok: false,
        status: 499,
        error: 'Permintaan dibatalkan oleh klien.',
        emittedAny,
        emittedTextLen,
        emittedText: fullText,
        finishReason,
        promptTokens,
        completionTokens,
        resolvedModel,
      };
    }
    const reason = getTimedOutReason();
    if (emittedTextLen > 0) {
      // Partial stream stopped/stalled after emitting real content — mark stalled/incomplete so orchestrator auto-continues
      const elapsedMs = Math.max(1, Date.now() - startedAt);
      return {
        ok: true,
        text: stripThinkingTags(fullText),
        resolvedModel: resolvedModel || model.id,
        promptTokens,
        completionTokens,
        elapsedMs,
        finishReason,
        sawDone,
        truncated: isLengthFinishReason(finishReason),
        stalled: Boolean(reason),
        incomplete: true,
      };
    }
    recordXemaruxModelFailure(model.id, 30_000);
    return {
      ok: false,
      status: reason ? 504 : 502,
      error: reason
        ? 'Permintaan ke XemaruX timeout. Mencoba model lain.'
        : upstreamStreamError || 'Aliran respons XemaruX terputus.',
      retryable: true,
      emittedAny,
      emittedTextLen,
      emittedText: fullText,
      finishReason,
      stalled: Boolean(reason),
      promptTokens,
      completionTokens,
      resolvedModel,
    };
  } finally {
    cleanupTimers();
  }

  // Merge any streamed tool_call JSON payloads if present
  const toolEntries = Object.values(toolArgBuffers);
  if (toolEntries.length > 0 && !/```(?:chart[-_ ]?draw|mfx[-_ ]?draw)/i.test(fullText)) {
    const toolDrawBlock = extractChartDrawFromToolCalls({
      tool_calls: toolEntries.map((t) => ({ function: { name: t.name, arguments: t.args } })),
    });
    if (toolDrawBlock) {
      fullText = `${fullText}\n\n${toolDrawBlock}`.trim();
    }
  }

  // Fallback if upstream sent non-SSE JSON body with text/event-stream header
  if (!fullText.trim() && rawFallbackBuf.trim().startsWith('{')) {
    const parsed = parseSseOrJsonCompletion(rawFallbackBuf, 'application/json');
    if (parsed.text.trim()) {
      fullText = parsed.text;
      resolvedModel = parsed.resolvedModel || resolvedModel;
      promptTokens = parsed.promptTokens || promptTokens;
      completionTokens = parsed.completionTokens || completionTokens;
      finishReason = parsed.finishReason || finishReason;
      sawDone = true;
      emittedTextLen += fullText.length;
      onTextDelta?.(fullText);
    }
  }

  const cleanedText = stripThinkingTags(fullText);
  if (!cleanedText.trim() || (!messagesOverride && isDegenerateXemaruxResponse(cleanedText))) {
    recordXemaruxModelFailure(model.id, 45_000);
    const errDetail = upstreamStreamError
      ? upstreamStreamError
      : reasoningLen > 0 && isLengthFinishReason(finishReason)
        ? `Model "${model.id}" kehabisan batas token saat berpikir. Mencoba model lain.`
        : reasoningLen > 0
          ? `Model "${model.id}" terputus saat berpikir sebelum menghasilkan jawaban. Mencoba model lain.`
          : 'Respons dari XemaruX kosong atau terlalu singkat. Coba model lain.';
    return {
      ok: false,
      status: 502,
      error: errDetail,
      retryable: emittedTextLen <= 24,
      emittedAny,
      emittedTextLen,
      emittedText: fullText,
      finishReason,
      promptTokens,
      completionTokens,
      resolvedModel,
    };
  }

  const truncated = isLengthFinishReason(finishReason);
  const incomplete =
    Boolean(upstreamStreamError) ||
    (!isNormalStopReason(finishReason) && !sawDone && !truncated);

  const elapsedMs = Math.max(1, Date.now() - startedAt);
  recordXemaruxModelSuccess(model.id, elapsedMs);
  return {
    ok: true,
    text: cleanedText,
    resolvedModel: resolvedModel || model.id,
    promptTokens,
    completionTokens,
    elapsedMs,
    finishReason,
    sawDone,
    truncated,
    stalled: false,
    incomplete,
  };
}

export async function streamWithXemarux(
  req: Request,
  prompt: string,
  requestedModel?: string,
  options: {
    env?: Env;
    systemPrompt?: string;
    signal?: AbortSignal;
    taskComplexity?: 'simple' | 'moderate' | 'complex';
    reasoningEffort?: 'low' | 'medium' | 'high';
  } & XemaruxStreamCallbacks = {}
): Promise<
  | {
      ok: true;
      text: string;
      model: string;
      modelName: string;
      fallbackFrom?: string;
      elapsedMs: number;
      account: XemaruxAccountInfo | null;
      promptTokens?: number;
      completionTokens?: number;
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
      error: 'Belum login XemaruX. Silakan masukkan API key XemaruX di Pengaturan AI.',
    };
  }

  const cachedCatalog = xemaruxCatalogBySession.get(session.record.sessionId);
  let catalog: XemaruxCatalogSnapshot;
  if (cachedCatalog && Date.now() - cachedCatalog.fetchedAt < CATALOG_TTL_MS && cachedCatalog.models.length > 0) {
    catalog = cachedCatalog;
  } else {
    const fetched = await fetchXemaruxModelsWithKey(
      session.record.apiKey,
      session.record.sessionId,
      false
    );
    catalog = fetched.ok
      ? fetched.snapshot
      : cachedCatalog || {
          gatewayUrl: XEMARUX_DEFAULT_GATEWAY_URL,
          models: XEMARUX_FALLBACK_MODELS,
          rawTotalModels: XEMARUX_FALLBACK_MODELS.length,
          fetchedAt: Date.now(),
          source: 'fallback',
        };
  }

  const safeRequested = sanitizeModelId(requestedModel);
  const eligible = filterModelsForAccount(
    catalog.models,
    session.record.lastAccount,
    session.record.apiKey,
    getXemaruxForbiddenSet(session.record.sessionId)
  );
  const defaultPool = eligible.length > 0 ? eligible : catalog.models;
  const defaultModelId =
    defaultPool.find((m) => m.tier === 'balanced')?.id ||
    defaultPool[0]?.id ||
    XEMARUX_DEFAULT_MODEL;
  const primaryModelId = safeRequested || defaultModelId;
  const candidateModels = buildXemaruxCandidateModels(
    catalog,
    primaryModelId,
    session.record.lastAccount,
    session.record.apiKey,
    session.record.sessionId,
    options.taskComplexity
  );
  const systemPrompt = (options.systemPrompt || MASTERFX_MENTOR_SYSTEM_PROMPT).trim();

  let lastError: { status: number; error: string } = {
    status: 502,
    error: 'Server XemaruX gagal merespons. Silakan coba lagi.',
  };

  const activeSignal = options.signal ?? req.signal;
  for (let i = 0; i < candidateModels.length; i++) {
    if (activeSignal?.aborted) {
      return { ok: false, status: 499, error: 'Permintaan dibatalkan oleh klien.' };
    }
    const candidate = candidateModels[i];
    options.onMeta?.({
      model: candidate.id,
      modelName: candidate.name || candidate.id,
      ...(candidate.id !== primaryModelId ? { fallbackFrom: primaryModelId } : {}),
    });

    const result = await callXemaruxCompletionStream({
      gatewayUrl: catalog.gatewayUrl,
      apiKey: session.record.apiKey,
      model: candidate,
      prompt,
      systemPrompt,
      parentSignal: activeSignal,
      firstTokenTimeoutMs: i === 0 ? 60_000 : 35_000,
      totalTimeoutMs: 0,
      reasoningEffort: options.reasoningEffort,
      onTextDelta: options.onTextDelta,
      onReasoningDelta: options.onReasoningDelta,
    });

    if (result.ok) {
      let accumulatedText = result.text;
      let totalPromptTokens = result.promptTokens;
      let totalCompletionTokens = result.completionTokens;
      let totalElapsedMs = result.elapsedMs;
      let activeCandidate = candidate;
      let activeResolvedModel = result.resolvedModel;
      let needsContinue = result.truncated || result.stalled || result.incomplete;
      let lastContinueReason: 'length' | 'stalled' | 'incomplete' = result.truncated
        ? 'length'
        : result.stalled
          ? 'stalled'
          : 'incomplete';

      // Seamless unlimited auto-continuation loop: stops only when the model finishes genuinely,
      // the user cancels, or consecutive continuation attempts make zero forward progress.
      let continuationAttempt = 0;
      let zeroProgressStreak = 0;
      let candidateOrder = [candidate, ...candidateModels.filter((m) => m.id !== candidate.id)];
      let contModelIdx = 0;

      while (needsContinue && !activeSignal?.aborted && zeroProgressStreak < 3) {
        continuationAttempt += 1;
        const contModel = candidateOrder[contModelIdx % candidateOrder.length];
        options.onContinue?.({
          model: contModel.id,
          reason: lastContinueReason,
          attempt: continuationAttempt,
        });
        if (contModel.id !== activeCandidate.id) {
          options.onMeta?.({
            model: contModel.id,
            modelName: contModel.name || contModel.id,
            fallbackFrom: activeCandidate.id,
            preserveStream: true,
          });
        }

        // Overlap-safe streaming emitter for the continuation chunk
        const tailSnapshot = accumulatedText;
        let prefixDecided = false;
        let pendingPrefix = '';
        let emittedDeltaThisRound = '';

        const flushPendingPrefix = (force: boolean) => {
          if (prefixDecided || !pendingPrefix) return;
          if (!force && couldBeSuffixPrefixOverlap(tailSnapshot, pendingPrefix)) {
            return;
          }
          const overlap = findExactSuffixPrefixOverlap(tailSnapshot, pendingPrefix);
          if (overlap > 0) {
            const rest = pendingPrefix.slice(overlap);
            pendingPrefix = '';
            prefixDecided = true;
            if (rest) {
              emittedDeltaThisRound += rest;
              options.onTextDelta?.(rest);
            }
            return;
          }
          const emitStr = pendingPrefix;
          pendingPrefix = '';
          prefixDecided = true;
          emittedDeltaThisRound += emitStr;
          options.onTextDelta?.(emitStr);
        };

        const contResult = await callXemaruxCompletionStream({
          gatewayUrl: catalog.gatewayUrl,
          apiKey: session.record.apiKey,
          model: contModel,
          prompt,
          systemPrompt,
          messagesOverride: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: prompt },
            { role: 'assistant', content: accumulatedText },
            { role: 'user', content: CONTINUATION_PROMPT },
          ],
          parentSignal: activeSignal,
          firstTokenTimeoutMs: contModelIdx === 0 ? 45_000 : 30_000,
          totalTimeoutMs: 0,
          reasoningEffort: options.reasoningEffort,
          onTextDelta: (delta) => {
            if (!delta) return;
            if (!prefixDecided) {
              pendingPrefix += delta;
              flushPendingPrefix(false);
            } else {
              emittedDeltaThisRound += delta;
              options.onTextDelta?.(delta);
            }
          },
          onReasoningDelta: options.onReasoningDelta,
        });

        flushPendingPrefix(true);

        if (activeSignal?.aborted) {
          break;
        }

        if (!contResult.ok) {
          const contFail = contResult as Extract<XemaruxStreamAttemptResult, { ok: false }>;
          if (contFail.fatalAuthOrBilling) {
            // Preserve already delivered partial text rather than discarding the response
            break;
          }
          zeroProgressStreak += 1;
          contModelIdx += 1;
          lastContinueReason = contFail.stalled ? 'stalled' : 'incomplete';
          continue;
        }

        const appendedText = emittedDeltaThisRound;
        totalPromptTokens += contResult.promptTokens;
        totalCompletionTokens += contResult.completionTokens;
        totalElapsedMs += contResult.elapsedMs;
        activeCandidate = contModel;
        activeResolvedModel = contResult.resolvedModel || activeResolvedModel;

        if (appendedText.trim().length === 0) {
          zeroProgressStreak += 1;
          if (!contResult.truncated && !contResult.stalled && !contResult.incomplete) {
            needsContinue = false;
            break;
          }
          contModelIdx += 1;
          lastContinueReason = contResult.truncated
            ? 'length'
            : contResult.stalled
              ? 'stalled'
              : 'incomplete';
          continue;
        }

        zeroProgressStreak = 0;
        accumulatedText += appendedText;
        needsContinue = contResult.truncated || contResult.stalled || contResult.incomplete;
        lastContinueReason = contResult.truncated
          ? 'length'
          : contResult.stalled
            ? 'stalled'
            : 'incomplete';
        if (contResult.stalled || contResult.incomplete) {
          // Rotate to a healthy backup on the next attempt if this model keeps stalling
          contModelIdx += 1;
        } else {
          // Keep using the same working model for clean multi-part continuations
          candidateOrder = [contModel, ...candidateOrder.filter((m) => m.id !== contModel.id)];
          contModelIdx = 0;
        }
      }

      const priceIn = activeCandidate.priceInput || 0;
      const priceOut = activeCandidate.priceOutput || 0;
      const costUsd =
        (totalPromptTokens / 1_000_000) * priceIn +
        (totalCompletionTokens / 1_000_000) * priceOut;

      session.record.usageLogs.push({
        dateKey: toDateKeyUtc(new Date()),
        model: activeCandidate.id,
        resolved: activeResolvedModel,
        promptTokens: totalPromptTokens,
        completionTokens: totalCompletionTokens,
        costUsd,
      });
      await saveUsageLogs(
        session.record.sessionId,
        session.record.usageLogs,
        options.env
      );

      const accRes = await fetchXemaruxAccount(session.record.apiKey, 2000);
      if (accRes.ok) {
        session.record.lastAccount = accRes.account;
      }
      const refreshed = await reSealSessionResponseHeaders(req, session.record, options.env);

      return {
        ok: true,
        text: accumulatedText,
        model: activeCandidate.id,
        modelName: activeCandidate.name || activeCandidate.id,
        ...(activeCandidate.id !== primaryModelId ? { fallbackFrom: primaryModelId } : {}),
        elapsedMs: totalElapsedMs,
        account: accRes.ok ? accRes.account : session.record.lastAccount,
        promptTokens: totalPromptTokens || undefined,
        completionTokens: totalCompletionTokens || undefined,
        setCookieHeader: refreshed.setCookieHeader,
        sessionToken: refreshed.sessionToken,
      };
    }

    const fail = result as Extract<XemaruxStreamAttemptResult, { ok: false }>;
    lastError = { status: fail.status, error: fail.error };
    if (fail.fatalAuthOrBilling) {
      if (fail.status === 401) {
        await deleteSessionCaches(session.record.sessionId);
        return {
          ok: false,
          status: 401,
          error: fail.error,
          setCookieHeader: buildClearSessionCookieHeader(req),
        };
      }
      return { ok: false, status: fail.status, error: fail.error };
    }
    if (fail.status === 403 || fail.status === 404) {
      markXemaruxModelForbidden(session.record.sessionId, candidate.id);
    }
    if ((fail.emittedTextLen || 0) > 24 || !fail.retryable || activeSignal?.aborted) {
      return { ok: false, status: fail.status, error: fail.error };
    }
  }

  return { ok: false, status: lastError.status, error: lastError.error };
}
