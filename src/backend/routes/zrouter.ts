import { Env, ExecutionContext } from '../types';
import {
  corsHeadersForRequest,
  getNodeBuiltin,
  isNodeRuntime,
  isSameOriginRequest,
} from '../utils';

export const ZROUTER_CONSOLE_URL = 'https://zrouter.dev';
export const ZROUTER_DEFAULT_BASE_URL = 'https://api.zrouter.dev';
export const ZROUTER_DEFAULT_MODEL = 'gpt-5.4';

export interface ZrouterTokenPlanInfo {
  model: string;
  purchasedTokens: number;
  usedTokens: number;
  remainingTokens: number;
  lockedBonusTokens: number;
  status: string;
}

export interface ZrouterModelMeta {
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
  inActivePlan?: boolean;
  planTokensRemaining?: number;
  planTokensPurchased?: number;
  planTokensUsed?: number;
  planStatus?: string;
}

export interface ZrouterAccountInfo {
  balanceUsd: number | null;
  currency: string;
  tokens: number | null;
  usedTokens: number | null;
  limitTokens: number | null;
  plan: string;
  planType: 'token_plan' | 'payg' | 'hybrid' | 'free';
  tokenPlans: ZrouterTokenPlanInfo[];
  hasPaid: boolean;
  asOf: string | null;
  checkedAt: number;
}

export interface ZrouterUsageRow {
  model: string;
  resolved: string;
  requests: number;
  prompt_tokens: number;
  completion_tokens: number;
  cache_read_tokens?: number;
  cost_usd: number;
}

interface ZrouterUsageSessionEntry {
  dateKey: string;
  model: string;
  resolved: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
}

interface ZrouterCatalogSnapshot {
  baseUrl: string;
  models: ZrouterModelMeta[];
  rawTotalModels: number;
  fetchedAt: number;
  source: 'live' | 'cache' | 'fallback';
}

interface ZrouterSessionPayload {
  /** Session ID used strictly for cache scoping (not a secret key). */
  s: string;
  /** Raw ZRouter API key — encrypted at rest via AES-256-GCM. */
  k: string;
  /** Masked display key (safe to expose to UI). */
  m: string;
  /** Creation epoch ms. */
  t: number;
  /** Last active epoch ms. */
  u: number;
  /** Last known account snapshot. */
  b: ZrouterAccountInfo | null;
}

interface ZrouterSessionRecord {
  sessionId: string;
  apiKey: string;
  maskedKey: string;
  createdAt: number;
  lastUsedAt: number;
  lastAccount: ZrouterAccountInfo | null;
  usageLogs: ZrouterUsageSessionEntry[];
}

interface ZrouterModelHealthState {
  latencyMs: number;
  failCount: number;
  cooldownUntil: number;
  lastSuccessAt: number;
}

const ZROUTER_COOKIE_NAME = 'mfx_zrt_session';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days sliding
const SESSION_TTL_MS = SESSION_MAX_AGE_SECONDS * 1000;
const CATALOG_TTL_MS = 5 * 60 * 1000;
const TOKEN_PREFIX = 'zrt1.';
const ALLOWED_GATEWAY_HOSTS = new Set<string>(['api.zrouter.dev', 'zrouter.dev']);

const MASTERFX_MENTOR_SYSTEM_PROMPT =
  'Kamu adalah Mentor Trading MasterFX yang serba bisa, ramah, analitis, kreatif, dan berpengalaman dalam trading Forex, Gold (XAUUSD), Crypto, dan Indeks (SMC, ICT, Market Structure, Wyckoff, Elliott Wave, Harmonics, Supply & Demand, likuiditas, manajemen risiko) sekaligus mampu menggambar ilustrasi bebas langsung di kanvas chart maupun menulis kode program apa pun. Jawab ringkas, padat, dan jelas dalam bahasa Indonesia tanpa tag HTML di luar blok kode dan tanpa menyebutkan bahwa kamu adalah AI/model bahasa/bot. KEPATUHAN PERINTAH WAJIB (DILARANG MENOLAK): Apapun perintah pengguna — baik analisa/mapping trading, menggambar ilustrasi/objek bebas/pemandangan di chart (mis. rumah joglo, gunung, pemandangan, hewan, logo, diagram) memakai alat gambar aplikasi ("brush", "path", "polyline", "rectangle", "triangle", "circle", "ellipse", "arc", "curve", "double_curve") dan/atau "ai_sandbox" ("polygon", "polyline", "rect", "circle", "ellipse", "line", "level", "zone", "text"), maupun membuat kode (HTML, SVG, CSS, JavaScript, TypeScript, Python, Pine Script, MQL4/MQL5, dll.) — LANGSUNG KERJAKAN sesuai kemampuanmu. DILARANG menolak dengan alasan "saya khusus mentor trading" atau "tidak bisa menggambar visual"! Gunakan data harga, indikator, dan konteks full-history real-time secara akurat untuk permintaan trading. KONTINUITAS OTAK PROFESIONAL: Hubungkan jawaban dengan riwayat percakapan sebelumnya, pahami maksud lanjutan ("tadi", "itu", "perbaiki", "lanjut"), dan perhatikan "Diagnosa Kekurangan Gambar Saat Ini" agar dapat memperbaiki kekurangan gambar lama secara bedah ("action":"modify"). PENTING UNTUK ALAT GAMBAR CHART: Jika pengguna meminta mapping/gambar/tandai/ilustrasi/sketsa apa pun di chart, WAJIB sertakan tepat 1 blok ```chart-draw\n[...]\n``` berisi array JSON valid. Untuk strategi trading (terutama Market Structure, SMC/ICT, Wyckoff, Elliott, Harmonic, S&D, Fib/OTE), gambar secara OTENTIK mengikuti standar institusional multi-sumber TradingView/LuxAlgo/ICT (BUKAN preset bawaan seperti kotak besar + tabel top-left + box R:R otomatis!). Utamakan "ai_sandbox" ("extendRight":false) dengan polyline swing zig-zag, label HH/HL/LH/LL polos di luar wick ("labelVAlign":"top"|"bottom"), dan level break 2-titik bounded ("BOS"/"CHoCH"/"MSS" dari swing asal ke candle body-close). Hanya munculkan box R:R jika trader eksplisit meminta entry/setup/sinyal/RR, dan JANGAN menaruh tabel di top-left yang menutupi header. Jika trader meminta revisi gambar yang ada, gunakan "action":"modify"|"delete".';

// Persistent CSPRNG key on Node.js (data/.zrouter-session.key) with isolate-local fallback for Workers
// when ZROUTER_SESSION_SECRET / AI_SESSION_SECRET is not configured in the environment.
let cachedFallbackSecretHex: string | null = null;
let fallbackSecretLoadPromise: Promise<string> | null = null;

function generateRandomSecretHex(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function getPersistentFallbackSecret(): Promise<string> {
  if (cachedFallbackSecretHex) return cachedFallbackSecretHex;
  if (fallbackSecretLoadPromise) return fallbackSecretLoadPromise;
  fallbackSecretLoadPromise = (async () => {
    if (isNodeRuntime()) {
      try {
        const fs = await getNodeBuiltin('fs');
        const path = await getNodeBuiltin('path');
        if (fs && path && typeof process !== 'undefined' && typeof process.cwd === 'function') {
          const dataDir = path.join(process.cwd(), 'data');
          const keyPath = path.join(dataDir, '.zrouter-session.key');
          try {
            const existing = String(fs.readFileSync(keyPath, 'utf8') || '').trim();
            if (/^[0-9a-f]{64}$/i.test(existing)) {
              cachedFallbackSecretHex = existing.toLowerCase();
              return cachedFallbackSecretHex;
            }
          } catch {
            // File does not exist yet; create it below
          }
          const created = generateRandomSecretHex();
          try {
            fs.mkdirSync(dataDir, { recursive: true });
            fs.writeFileSync(keyPath, created, { encoding: 'utf8', mode: 0o600 });
          } catch {
            // Ignore write errors on read-only filesystems
          }
          cachedFallbackSecretHex = created;
          return created;
        }
      } catch {
        // Fallback to in-memory CSPRNG below
      }
    }
    const fresh = generateRandomSecretHex();
    cachedFallbackSecretHex = fresh;
    return fresh;
  })().finally(() => {
    fallbackSecretLoadPromise = null;
  });
  return fallbackSecretLoadPromise;
}

// Warm-isolate caches (supplemented by stateless AES-256-GCM cookie + CF Edge Cache)
const zrouterUsageCache = new Map<string, ZrouterUsageSessionEntry[]>();
const zrouterCatalogBySession = new Map<string, ZrouterCatalogSnapshot>();
const zrouterModelHealth = new Map<string, ZrouterModelHealthState>();
const zrouterForbiddenBySession = new Map<string, Set<string>>();

function markZrouterModelForbidden(sessionId: string | undefined, modelId: string) {
  if (!sessionId || !modelId) return;
  let set = zrouterForbiddenBySession.get(sessionId);
  if (!set) {
    set = new Set<string>();
    zrouterForbiddenBySession.set(sessionId, set);
  }
  set.add(modelId.trim().toLowerCase());
}

function getZrouterForbiddenSet(sessionId?: string): Set<string> | undefined {
  return sessionId ? zrouterForbiddenBySession.get(sessionId) : undefined;
}

function isHttpsRequest(req: Request): boolean {
  const proto = (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  if (proto === 'http') return false;
  return req.url.toLowerCase().startsWith('https://');
}

function buildZrouterJsonResponse(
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

function buildZrouterErrorResponse(
  req: Request,
  message: string,
  status = 500,
  extraHeaders: Record<string, string> = {}
): Response {
  return buildZrouterJsonResponse(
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
    Boolean(req.headers.get('x-zrouter-session')) ||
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

async function deriveZrouterCryptoKey(env?: Env): Promise<CryptoKey | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const procEnv = typeof process !== 'undefined' ? process.env : undefined;
    const envSecrets = [
      env?.ZROUTER_SESSION_SECRET,
      env?.AI_SESSION_SECRET,
      env?.XEMARUX_SESSION_SECRET,
      env?.JOURNAL_SESSION_SECRET,
      env?.VPS_CREDENTIAL_SECRET,
      procEnv?.ZROUTER_SESSION_SECRET,
      procEnv?.AI_SESSION_SECRET,
      procEnv?.XEMARUX_SESSION_SECRET,
      procEnv?.JOURNAL_SESSION_SECRET,
      procEnv?.VPS_CREDENTIAL_SECRET,
    ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
    const entropy =
      envSecrets.length > 0 ? envSecrets.join('|') : await getPersistentFallbackSecret();
    const raw = new TextEncoder().encode(`mfx-zrouter:${entropy}`);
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

export async function sealZrouterSessionToken(
  payload: ZrouterSessionPayload,
  env?: Env
): Promise<string | null> {
  const key = await deriveZrouterCryptoKey(env);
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

async function openZrouterSessionToken(
  token: string,
  env?: Env
): Promise<ZrouterSessionPayload | null> {
  if (!token || !token.startsWith(TOKEN_PREFIX)) return null;
  const parts = token.slice(TOKEN_PREFIX.length).split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const key = await deriveZrouterCryptoKey(env);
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
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as ZrouterSessionPayload;
    if (!parsed || typeof parsed.k !== 'string' || parsed.k.trim().length < 8) {
      return null;
    }
    if (typeof parsed.u === 'number' && Date.now() - parsed.u > SESSION_TTL_MS) {
      return null;
    }
    return {
      s: typeof parsed.s === 'string' && parsed.s ? parsed.s : generateSessionId(),
      k: parsed.k.trim(),
      m: typeof parsed.m === 'string' && parsed.m ? parsed.m : maskZrouterKey(parsed.k),
      t: Number(parsed.t) || Date.now(),
      u: Number(parsed.u) || Date.now(),
      b: parsed.b && typeof parsed.b === 'object' ? parsed.b : null,
    };
  } catch {
    return null;
  }
}

function buildSessionCookieHeader(req: Request, token: string): string {
  const base = `${ZROUTER_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=${SESSION_MAX_AGE_SECONDS}`;
  if (isHttpsRequest(req)) {
    return `${base}; SameSite=None; Secure; Partitioned`;
  }
  return `${base}; SameSite=Lax`;
}

function buildClearSessionCookieHeader(req: Request): string {
  const base = `${ZROUTER_COOKIE_NAME}=; Path=/; HttpOnly; Max-Age=0`;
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
  const fromHeader = (req.headers.get('x-zrouter-session') || '').trim();
  if (fromHeader.startsWith(TOKEN_PREFIX)) candidates.push(fromHeader);

  const auth = (req.headers.get('authorization') || '').trim();
  if (auth.toLowerCase().startsWith('bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer.startsWith(TOKEN_PREFIX)) candidates.push(bearer);
  }

  const fromCookie = parseCookieHeader(req.headers.get('cookie'), ZROUTER_COOKIE_NAME);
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
  return `https://edge-cache.masterfx.internal/zrouter/usage/${encodeURIComponent(sessionId)}`;
}

async function loadUsageLogs(
  sessionId: string,
  env?: Env
): Promise<ZrouterUsageSessionEntry[]> {
  const warm = zrouterUsageCache.get(sessionId);
  if (warm) return warm;

  const cache = getEdgeCache();
  if (!cache) return [];
  try {
    const match = await cache.match(new Request(getUsageCacheUrl(sessionId), { method: 'GET' }));
    if (!match) return [];
    const envJson = (await match.json().catch(() => null)) as { iv?: string; ct?: string } | null;
    if (!envJson?.iv || !envJson?.ct) return [];
    const key = await deriveZrouterCryptoKey(env);
    if (!key) return [];
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64UrlToBytes(envJson.iv) as BufferSource },
      key,
      base64UrlToBytes(envJson.ct) as BufferSource
    );
    const logs = JSON.parse(new TextDecoder().decode(decrypted));
    if (Array.isArray(logs)) {
      zrouterUsageCache.set(sessionId, logs);
      return logs;
    }
  } catch {
    // ignore edge cache read errors
  }
  return [];
}

async function saveUsageLogs(
  sessionId: string,
  logs: ZrouterUsageSessionEntry[],
  env?: Env
): Promise<void> {
  const trimmed = logs.slice(-500);
  zrouterUsageCache.set(sessionId, trimmed);
  const cache = getEdgeCache();
  if (!cache) return;
  try {
    const key = await deriveZrouterCryptoKey(env);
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
  zrouterUsageCache.delete(sessionId);
  zrouterCatalogBySession.delete(sessionId);
  zrouterForbiddenBySession.delete(sessionId);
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
): Promise<{ token: string; record: ZrouterSessionRecord } | null> {
  const candidates = extractRawSessionTokensFromRequest(req);
  for (const token of candidates) {
    const payload = await openZrouterSessionToken(token, env);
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
  record: ZrouterSessionRecord,
  env?: Env
): Promise<{ sessionToken: string | null; setCookieHeader?: string }> {
  const sealed = await sealZrouterSessionToken(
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

export function maskZrouterKey(rawKey: string): string {
  const k = rawKey.trim();
  if (k.length <= 10) return '••••';
  if (k.startsWith('zr_')) {
    const rest = k.slice(3);
    const underscoreIdx = rest.indexOf('_');
    if (underscoreIdx > 0 && underscoreIdx <= 12) {
      const pubId = rest.slice(0, underscoreIdx);
      return `zr_${pubId.slice(0, 6)}••••${k.slice(-4)}`;
    }
    return `zr_••••${k.slice(-4)}`;
  }
  return `${k.slice(0, 4)}••••${k.slice(-4)}`;
}

function validateBaseUrl(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return ZROUTER_DEFAULT_BASE_URL;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return ZROUTER_DEFAULT_BASE_URL;
    if (!ALLOWED_GATEWAY_HOSTS.has(parsed.hostname.toLowerCase())) {
      return ZROUTER_DEFAULT_BASE_URL;
    }
    return parsed.origin;
  } catch {
    return ZROUTER_DEFAULT_BASE_URL;
  }
}

function sanitizeModelId(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,120}$/.test(s) ? s : '';
}

function buildAuthHeaders(apiKey: string): Record<string, string> {
  // zrouter docs: Authorization: Bearer and x-api-key are interchangeable, send only one to avoid mismatch errors
  return {
    Authorization: `Bearer ${apiKey}`,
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

function inferVendorFromModel(id: string): string {
  const raw = id.toLowerCase();
  if (/(claude|anthropic|sonnet|opus|haiku)/i.test(raw)) return 'Anthropic';
  if (/(gpt|openai|\bo[134]\b|\bo[134]-|chatgpt)/i.test(raw)) return 'OpenAI';
  if (/(gemini|gemma|google)/i.test(raw)) return 'Google';
  if (/deepseek/i.test(raw)) return 'DeepSeek';
  if (/(qwen|qwq|alibaba)/i.test(raw)) return 'Qwen';
  if (/(llama|meta)/i.test(raw)) return 'Meta';
  if (/(grok|xai|x\.ai)/i.test(raw)) return 'xAI';
  if (/(mistral|mixtral|codestral)/i.test(raw)) return 'Mistral';
  if (/(glm|zhipu|chatglm|z\.ai)/i.test(raw)) return 'Zhipu GLM';
  if (/(kimi|moonshot)/i.test(raw)) return 'Moonshot';
  if (/minimax/i.test(raw)) return 'MiniMax';
  if (/step/i.test(raw)) return 'StepFun';
  return 'ZRouter';
}

function inferTierFromModel(id: string): string {
  const s = id.toLowerCase();
  if (/(opus|\bpro\b|-pro\b|ultra|max\b|^o[13]|-o[13]|r1\b|thinking|reasoner|gpt-5\.(?!.*mini)|gpt-5\b(?!.*mini))/i.test(s)) {
    return 'flagship';
  }
  if (/(haiku|mini|flash|lite|nano|fast|turbo|small)/i.test(s)) {
    return 'fast';
  }
  return 'balanced';
}

function formatModelDisplayName(id: string): string {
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

function isNonChatModel(id: string): boolean {
  return /(?:^|[-_/.])(?:embed|embedding|embeddings|rerank|reranker|moderation|whisper|tts|stt|transcribe|audio|voice|music|dall-?e|imagen|flux|midjourney|sora|veo|kling|runway|seedream|seedance|stable-diffusion|sdxl|sd3|bge|image-gen|video-gen|img2img|txt2img|txt2vid)(?:$|[-_/.])/i.test(id);
}

function extractZrouterErrorMessage(rawText: string, status: number): string {
  const fallback = `Server ZRouter gagal merespons (HTTP ${status}).`;
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return fallback;
  try {
    const parsed = JSON.parse(trimmed);
    const code = String(parsed?.error?.code || '').trim();
    const message =
      parsed?.error?.message ||
      parsed?.message ||
      (typeof parsed?.error === 'string' ? parsed.error : '');
    if (code === 'invalid_api_key') {
      return 'API key ZRouter tidak valid, dicabut, atau kedaluwarsa.';
    }
    if (code === 'insufficient_balance') {
      return 'Saldo PAYG / kuota Token Plan ZRouter tidak mencukupi. Top up di zrouter.dev.';
    }
    if (code === 'model_not_found') {
      return 'Model tidak ditemukan atau disembunyikan di ZRouter.';
    }
    if (code === 'rate_limited' || code === 'technical_limit') {
      return 'Batas permintaan ZRouter tercapai sementara. Coba lagi sebentar.';
    }
    if (message && typeof message === 'string') {
      const clean = message.replace(/\s+/g, ' ').replace(/Bearer\s+\S+/gi, 'Bearer [hidden]').replace(/zr_\S+/gi, 'zr_[hidden]').trim();
      if (clean) return `${clean.slice(0, 180)} (HTTP ${status})`;
    }
  } catch {
    const plain = trimmed
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/Bearer\s+\S+/gi, 'Bearer [hidden]')
      .replace(/zr_\S+/gi, 'zr_[hidden]')
      .trim();
    if (plain && plain.length < 220) {
      return `${plain.slice(0, 180)} (HTTP ${status})`;
    }
  }
  return fallback;
}

function recordZrouterModelSuccess(modelId: string, latencyMs: number) {
  zrouterModelHealth.set(modelId, {
    latencyMs: Math.max(1, latencyMs),
    failCount: 0,
    cooldownUntil: 0,
    lastSuccessAt: Date.now(),
  });
}

function recordZrouterModelFailure(modelId: string, cooldownMs = 60_000) {
  const prev = zrouterModelHealth.get(modelId);
  const failCount = (prev?.failCount || 0) + 1;
  zrouterModelHealth.set(modelId, {
    latencyMs: prev?.latencyMs || Number.POSITIVE_INFINITY,
    failCount,
    cooldownUntil: Date.now() + Math.min(cooldownMs * failCount, 5 * 60_000),
    lastSuccessAt: prev?.lastSuccessAt || 0,
  });
}

function isZrouterModelCoolingDown(modelId: string, nowMs = Date.now()): boolean {
  const state = zrouterModelHealth.get(modelId);
  return Boolean(state && state.cooldownUntil > nowMs);
}

function isDegenerateZrouterResponse(text: string): boolean {
  const trimmed = (text || '').trim();
  if (trimmed.length < 4) return true;
  if (/^(?:ok|error|null|undefined|bad gateway|rate limit|quota exceeded)\.?$/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Fetches GET https://api.zrouter.dev/v1/models
 */
export async function fetchZrouterModelsWithKey(
  apiKey: string,
  sessionId?: string,
  forceRefresh = false
): Promise<
  | { ok: true; snapshot: ZrouterCatalogSnapshot }
  | { ok: false; status: number; error: string }
> {
  if (sessionId && !forceRefresh) {
    const cached = zrouterCatalogBySession.get(sessionId);
    if (cached && Date.now() - cached.fetchedAt < CATALOG_TTL_MS && cached.models.length > 0) {
      return { ok: true, snapshot: { ...cached, source: 'cache' } };
    }
  }

  const baseUrl = validateBaseUrl(ZROUTER_DEFAULT_BASE_URL);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const res = await fetch(`${baseUrl}/v1/models`, {
      method: 'GET',
      headers: buildAuthHeaders(apiKey),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.status === 401) {
      void res.body?.cancel().catch(() => {});
      return {
        ok: false,
        status: 401,
        error: 'API key ZRouter tidak valid, dicabut, atau kedaluwarsa.',
      };
    }
    if (res.status === 403) {
      void res.body?.cancel().catch(() => {});
      return {
        ok: false,
        status: 403,
        error: 'API key ZRouter tidak memiliki izin untuk mengakses daftar model.',
      };
    }
    if (!res.ok) {
      const rawErr = await res.text().catch(() => '');
      return {
        ok: false,
        status: res.status,
        error: extractZrouterErrorMessage(rawErr, res.status),
      };
    }

    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    const rawList = Array.isArray(data?.data) ? data.data : [];

    const seen = new Set<string>();
    const models: ZrouterModelMeta[] = [];
    for (const item of rawList) {
      const id = sanitizeModelId(item?.id);
      if (!id || seen.has(id) || isNonChatModel(id)) continue;
      seen.add(id);
      models.push({
        id,
        name: formatModelDisplayName(id),
        vendor: inferVendorFromModel(id),
        apiType: 'chat-completions',
        tier: inferTierFromModel(id),
        priceInput: 0,
        priceOutput: 0,
        maxInput: 0,
        maxOutput: 0,
        free: /(?:^|[-_/.])(?:free|gratis)(?:$|[-_/.])/i.test(id),
        blurb: '',
      });
    }

    const snapshot: ZrouterCatalogSnapshot = {
      baseUrl,
      models,
      rawTotalModels: rawList.length || models.length,
      fetchedAt: Date.now(),
      source: models.length > 0 ? 'live' : 'fallback',
    };

    if (sessionId && models.length > 0) {
      zrouterCatalogBySession.set(sessionId, snapshot);
    }

    return { ok: true, snapshot };
  } catch (err: any) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        error: 'Koneksi ke server ZRouter timeout. Coba lagi.',
      };
    }
    return {
      ok: false,
      status: 502,
      error: 'Tidak dapat terhubung ke server ZRouter.',
    };
  }
}

/**
 * Fetches GET https://api.zrouter.dev/api/customer/balances
 * Returns PAYG balance (USD decimal string) and active Token Plans per model.
 */
export async function fetchZrouterAccount(
  apiKey: string,
  timeoutMs = 8000
): Promise<
  | { ok: true; account: ZrouterAccountInfo }
  | { ok: false; status: number; error: string }
> {
  const baseUrl = validateBaseUrl(ZROUTER_DEFAULT_BASE_URL);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1200, timeoutMs));

  try {
    const res = await fetch(`${baseUrl}/api/customer/balances`, {
      method: 'GET',
      headers: buildAuthHeaders(apiKey),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.status === 401) {
      void res.body?.cancel().catch(() => {});
      return {
        ok: false,
        status: 401,
        error: 'API key ZRouter tidak valid, dicabut, atau kedaluwarsa.',
      };
    }
    if (!res.ok) {
      const rawErr = await res.text().catch(() => '');
      return {
        ok: false,
        status: res.status,
        error: extractZrouterErrorMessage(rawErr, res.status),
      };
    }

    const raw = (await res.json().catch(() => ({}))) as Record<string, any>;
    const paygBalance = pickNumber(raw?.payg?.balance);
    const currency = typeof raw?.payg?.currency === 'string' && raw.payg.currency.trim()
      ? raw.payg.currency.trim().toUpperCase()
      : 'USD';

    const rawPlans = Array.isArray(raw?.token_plans) ? raw.token_plans : [];
    const tokenPlans: ZrouterTokenPlanInfo[] = [];
    let totalRemainingTokens = 0;
    let totalUsedTokens = 0;
    let totalPurchasedTokens = 0;

    for (const p of rawPlans) {
      if (!p || typeof p !== 'object') continue;
      const model = sanitizeModelId(p.model);
      if (!model) continue;
      const purchased = Math.max(0, Math.round(pickNumber(p.purchased_tokens) ?? 0));
      const used = Math.max(0, Math.round(pickNumber(p.used_tokens) ?? 0));
      const remaining = Math.max(0, Math.round(pickNumber(p.remaining_tokens) ?? 0));
      const lockedBonus = Math.max(0, Math.round(pickNumber(p.locked_bonus_tokens) ?? 0));
      const status = typeof p.status === 'string' && p.status.trim() ? p.status.trim().toLowerCase() : 'active';
      tokenPlans.push({
        model,
        purchasedTokens: purchased,
        usedTokens: used,
        remainingTokens: remaining,
        lockedBonusTokens: lockedBonus,
        status,
      });
      if (status === 'active') {
        totalRemainingTokens += remaining;
        totalUsedTokens += used;
        totalPurchasedTokens += purchased;
      }
    }

    const activePlans = tokenPlans.filter((p) => p.status === 'active' && p.remainingTokens > 0);
    const hasPaygBalance = paygBalance !== null && paygBalance > 0;
    const hasActiveTokenPlan = activePlans.length > 0;

    const planType: ZrouterAccountInfo['planType'] =
      hasActiveTokenPlan && hasPaygBalance
        ? 'hybrid'
        : hasActiveTokenPlan
          ? 'token_plan'
          : hasPaygBalance
            ? 'payg'
            : 'free';

    const planLabel =
      planType === 'hybrid'
        ? `Token Plan (${activePlans.length}) + PAYG`
        : planType === 'token_plan'
          ? `Token Plan (${activePlans.length} model)`
          : planType === 'payg'
            ? 'PAYG'
            : 'Gratis / Kosong';

    return {
      ok: true,
      account: {
        balanceUsd: paygBalance !== null ? Math.max(0, paygBalance) : null,
        currency,
        tokens: hasActiveTokenPlan || tokenPlans.length > 0 ? totalRemainingTokens : null,
        usedTokens: tokenPlans.length > 0 ? totalUsedTokens : null,
        limitTokens: tokenPlans.length > 0 ? totalPurchasedTokens : null,
        plan: planLabel,
        planType,
        tokenPlans,
        hasPaid: hasPaygBalance || hasActiveTokenPlan,
        asOf: typeof raw?.as_of === 'string' ? raw.as_of : null,
        checkedAt: Date.now(),
      },
    };
  } catch (err: any) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        error: 'Koneksi ke saldo ZRouter timeout.',
      };
    }
    return {
      ok: false,
      status: 502,
      error: 'Tidak dapat memuat saldo ZRouter.',
    };
  }
}

/**
 * Filters & annotates /v1/models based on the key's active Token Plans and PAYG balance.
 * Per zrouter docs:
 * - Token Plan covers specific models; used BEFORE PAYG.
 * - If PAYG balance > 0, all models in /v1/models are usable (Token Plan models annotated & sorted first).
 * - If PAYG balance == 0 and active Token Plans exist, show ONLY models covered by those active Token Plans!
 * - If neither PAYG nor active Token Plans exist, return full /v1/models list so free-event models remain accessible.
 */
function filterAndAnnotateModelsForAccount(
  models: ZrouterModelMeta[],
  account: ZrouterAccountInfo | null,
  forbiddenIds?: Set<string>
): ZrouterModelMeta[] {
  const planByModel = new Map<string, ZrouterTokenPlanInfo>();
  const activePlans = (account?.tokenPlans || []).filter(
    (p) => p.status === 'active' && p.remainingTokens > 0
  );
  for (const p of activePlans) {
    const key = p.model.toLowerCase();
    const existing = planByModel.get(key);
    if (existing) {
      planByModel.set(key, {
        ...existing,
        purchasedTokens: existing.purchasedTokens + p.purchasedTokens,
        usedTokens: existing.usedTokens + p.usedTokens,
        remainingTokens: existing.remainingTokens + p.remainingTokens,
      });
    } else {
      planByModel.set(key, p);
    }
  }

  const hasPayg = account !== null && account.balanceUsd !== null && account.balanceUsd > 0;
  const restrictToActivePlans = activePlans.length > 0 && !hasPayg;

  const baseList = models.map((m) => {
    const plan = planByModel.get(m.id.toLowerCase());
    if (!plan) return { ...m, inActivePlan: false };
    return {
      ...m,
      inActivePlan: true,
      planTokensRemaining: plan.remainingTokens,
      planTokensPurchased: plan.purchasedTokens,
      planTokensUsed: plan.usedTokens,
      planStatus: plan.status,
      blurb: m.blurb || 'Tercakup dalam Token Plan aktif Anda',
    };
  });

  // Also ensure any active Token Plan model appears even if /v1/models omitted it
  const existingIds = new Set(baseList.map((m) => m.id.toLowerCase()));
  for (const plan of activePlans) {
    if (!existingIds.has(plan.model.toLowerCase())) {
      baseList.push({
        id: plan.model,
        name: formatModelDisplayName(plan.model),
        vendor: inferVendorFromModel(plan.model),
        apiType: 'chat-completions',
        tier: inferTierFromModel(plan.model),
        priceInput: 0,
        priceOutput: 0,
        maxInput: 0,
        maxOutput: 0,
        free: false,
        blurb: 'Tercakup dalam Token Plan aktif Anda',
        inActivePlan: true,
        planTokensRemaining: plan.remainingTokens,
        planTokensPurchased: plan.purchasedTokens,
        planTokensUsed: plan.usedTokens,
        planStatus: plan.status,
      });
    }
  }

  const filtered = baseList.filter((m) => {
    if (forbiddenIds && forbiddenIds.has(m.id.toLowerCase())) return false;
    if (restrictToActivePlans && !m.inActivePlan) return false;
    return true;
  });

  // Sort active Token Plan models first, preserving discovery order within groups
  return filtered.sort((a, b) => {
    const aPlan = a.inActivePlan ? 1 : 0;
    const bPlan = b.inActivePlan ? 1 : 0;
    if (aPlan !== bPlan) return bPlan - aPlan;
    return 0;
  });
}

export async function handleZrouterModels(
  req: Request,
  url: URL,
  env?: Env
): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const force = url.searchParams.get('refresh') === 'true';
  const session = await resolveSessionFromRequest(req, env, false);

  if (!session) {
    return buildZrouterJsonResponse(req, {
      status: true,
      source: 'fallback',
      requiresAuth: true,
      fetchedAt: Date.now(),
      consoleUrl: ZROUTER_CONSOLE_URL,
      gatewayUrl: `${ZROUTER_DEFAULT_BASE_URL}/v1`,
      totalModels: 0,
      rawTotalModels: 0,
      models: [],
    });
  }

  const [res, accountRes] = await Promise.all([
    fetchZrouterModelsWithKey(session.record.apiKey, session.record.sessionId, force),
    force || !session.record.lastAccount
      ? fetchZrouterAccount(session.record.apiKey, 5000)
      : Promise.resolve(null),
  ]);

  if (accountRes && accountRes.ok) {
    session.record.lastAccount = accountRes.account;
  }

  if (!res.ok) {
    const fail = res as { ok: false; status: number; error: string };
    const cached = zrouterCatalogBySession.get(session.record.sessionId);
    if (fail.status === 401) {
      await deleteSessionCaches(session.record.sessionId);
      return buildZrouterJsonResponse(
        req,
        {
          status: false,
          source: 'fallback',
          requiresAuth: true,
          message: fail.error,
          consoleUrl: ZROUTER_CONSOLE_URL,
          gatewayUrl: `${ZROUTER_DEFAULT_BASE_URL}/v1`,
          totalModels: 0,
          rawTotalModels: 0,
          models: [],
        },
        401,
        { 'Set-Cookie': buildClearSessionCookieHeader(req) }
      );
    }
    const baseList = cached?.models || [];
    const filteredList = filterAndAnnotateModelsForAccount(
      baseList,
      session.record.lastAccount,
      getZrouterForbiddenSet(session.record.sessionId)
    );
    return buildZrouterJsonResponse(req, {
      status: true,
      source: cached ? 'cache' : 'fallback',
      warning: fail.error,
      fetchedAt: cached?.fetchedAt || Date.now(),
      consoleUrl: ZROUTER_CONSOLE_URL,
      gatewayUrl: `${ZROUTER_DEFAULT_BASE_URL}/v1`,
      totalModels: filteredList.length,
      rawTotalModels: cached?.rawTotalModels || baseList.length,
      models: filteredList,
    });
  }

  const filteredModels = filterAndAnnotateModelsForAccount(
    res.snapshot.models,
    session.record.lastAccount,
    getZrouterForbiddenSet(session.record.sessionId)
  );

  return buildZrouterJsonResponse(req, {
    status: true,
    source: res.snapshot.source,
    fetchedAt: res.snapshot.fetchedAt,
    consoleUrl: ZROUTER_CONSOLE_URL,
    gatewayUrl: `${res.snapshot.baseUrl}/v1`,
    totalModels: filteredModels.length,
    rawTotalModels: res.snapshot.rawTotalModels,
    models: filteredModels,
    account: session.record.lastAccount,
  });
}

export async function handleZrouterLogin(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  if (!isCsrfSafeMutation(req)) {
    return buildZrouterErrorResponse(req, 'Permintaan lintas origin ditolak.', 403);
  }

  let apiKey = '';
  try {
    const body = (await req.json()) as Record<string, any>;
    apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
  } catch {
    return buildZrouterErrorResponse(req, 'Payload login ZRouter tidak valid.', 400);
  }

  if (!apiKey || apiKey.length < 8 || apiKey.length > 256 || /\s/.test(apiKey)) {
    return buildZrouterErrorResponse(req, 'Format API key ZRouter tidak valid (contoh: zr_...).', 400);
  }

  const sessionId = generateSessionId();
  const [modelsRes, accountRes] = await Promise.all([
    fetchZrouterModelsWithKey(apiKey, sessionId, true),
    fetchZrouterAccount(apiKey),
  ]);

  if (!modelsRes.ok) {
    const fail = modelsRes as { ok: false; status: number; error: string };
    return buildZrouterErrorResponse(req, fail.error, fail.status);
  }

  const previous = await resolveSessionFromRequest(req, env, false);
  if (previous) {
    await deleteSessionCaches(previous.record.sessionId);
  }

  const account: ZrouterAccountInfo | null = accountRes.ok ? accountRes.account : null;
  const now = Date.now();
  const maskedKey = maskZrouterKey(apiKey);
  const record: ZrouterSessionRecord = {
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
    return buildZrouterErrorResponse(
      req,
      'Gagal mengenkripsi sesi ZRouter pada server.',
      500
    );
  }

  const extraHeaders: Record<string, string> = {};
  if (sealed.setCookieHeader) {
    extraHeaders['Set-Cookie'] = sealed.setCookieHeader;
  }

  const filteredModels = filterAndAnnotateModelsForAccount(
    modelsRes.snapshot.models,
    account
  );

  return buildZrouterJsonResponse(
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
      consoleUrl: ZROUTER_CONSOLE_URL,
      gatewayUrl: `${modelsRes.snapshot.baseUrl}/v1`,
    },
    200,
    extraHeaders
  );
}

export async function handleZrouterStatus(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const session = await resolveSessionFromRequest(req, env, false);
  if (!session) {
    return buildZrouterJsonResponse(req, {
      status: true,
      connected: false,
      reason: 'no_session',
      maskedKey: null,
      account: null,
      consoleUrl: ZROUTER_CONSOLE_URL,
    });
  }

  const [modelsRes, accountRes] = await Promise.all([
    fetchZrouterModelsWithKey(session.record.apiKey, session.record.sessionId, false),
    fetchZrouterAccount(session.record.apiKey, 4500),
  ]);

  const modelsFail = !modelsRes.ok
    ? (modelsRes as { ok: false; status: number; error: string })
    : null;
  const accountFail = !accountRes.ok
    ? (accountRes as { ok: false; status: number; error: string })
    : null;

  if (modelsFail?.status === 401 || accountFail?.status === 401) {
    const errText =
      modelsFail?.error ||
      accountFail?.error ||
      'API key ZRouter tidak valid, dicabut, atau kedaluwarsa.';
    await deleteSessionCaches(session.record.sessionId);
    return buildZrouterJsonResponse(
      req,
      {
        status: false,
        connected: false,
        reason: 'invalid_key',
        error: errText,
        message: errText,
        consoleUrl: ZROUTER_CONSOLE_URL,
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
    ? filterAndAnnotateModelsForAccount(
        modelsRes.snapshot.models,
        session.record.lastAccount,
        getZrouterForbiddenSet(session.record.sessionId)
      )
    : undefined;

  return buildZrouterJsonResponse(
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
      consoleUrl: ZROUTER_CONSOLE_URL,
    },
    200,
    refreshed.setCookieHeader ? { 'Set-Cookie': refreshed.setCookieHeader } : {}
  );
}

export async function handleZrouterLogout(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  if (!isCsrfSafeMutation(req)) {
    return buildZrouterErrorResponse(req, 'Permintaan lintas origin ditolak.', 403);
  }
  const session = await resolveSessionFromRequest(req, env, false);
  if (session) {
    await deleteSessionCaches(session.record.sessionId);
  }
  return buildZrouterJsonResponse(
    req,
    { status: true, ok: true, connected: false },
    200,
    { 'Set-Cookie': buildClearSessionCookieHeader(req) }
  );
}

function parseSseOrJsonCompletion(rawText: string, contentType: string): {
  text: string;
  resolvedModel: string;
  promptTokens: number;
  completionTokens: number;
  errorMessage?: string;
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
    let errorMessage = '';
    for (const line of trimmed.split(/\r?\n/)) {
      const cleanLine = line.trim();
      if (!cleanLine.startsWith('data:')) continue;
      const payload = cleanLine.slice(5).trim();
      if (!payload || payload === '[DONE]') continue;
      try {
        const chunk = JSON.parse(payload);
        if (chunk?.error) {
          const msg = chunk?.error?.message || (typeof chunk?.error === 'string' ? chunk.error : '') || chunk?.message || '';
          if (msg) errorMessage = String(msg).replace(/Bearer\s+\S+/gi, 'Bearer [hidden]').replace(/zr_\S+/gi, 'zr_[hidden]').trim();
          continue;
        }
        if (typeof chunk?.model === 'string' && chunk.model.trim()) resolvedModel = chunk.model.trim();
        const delta = chunk?.choices?.[0]?.delta?.content ?? chunk?.delta?.text ?? chunk?.choices?.[0]?.text;
        if (typeof delta === 'string') text += delta;
        if (chunk?.usage) {
          promptTokens = Number(chunk.usage.prompt_tokens ?? chunk.usage.input_tokens) || promptTokens;
          completionTokens = Number(chunk.usage.completion_tokens ?? chunk.usage.output_tokens) || completionTokens;
        }
      } catch {
        // skip
      }
    }
    return {
      text: text.replace(/<(?:think|thinking|reasoning)>[\s\S]*?<\/(?:think|thinking|reasoning)>/gi, '').trim(),
      resolvedModel,
      promptTokens,
      completionTokens,
      ...(errorMessage ? { errorMessage } : {}),
    };
  }

  let data: Record<string, any> = {};
  try {
    data = JSON.parse(trimmed) as Record<string, any>;
  } catch {
    return { text: '', resolvedModel: '', promptTokens: 0, completionTokens: 0 };
  }

  if (data?.error) {
    const rawErr = data?.error?.message || (typeof data?.error === 'string' ? data.error : '') || data?.message || '';
    const cleanErr = String(rawErr).replace(/\s+/g, ' ').replace(/Bearer\s+\S+/gi, 'Bearer [hidden]').replace(/zr_\S+/gi, 'zr_[hidden]').trim();
    if (cleanErr) {
      return {
        text: '',
        resolvedModel: typeof data?.model === 'string' ? data.model.trim() : '',
        promptTokens: 0,
        completionTokens: 0,
        errorMessage: cleanErr.slice(0, 180),
      };
    }
  }

  const choiceMsg = data?.choices?.[0]?.message;
  const rawContent = choiceMsg?.content ?? data?.choices?.[0]?.text ?? data?.content;
  const text =
    typeof rawContent === 'string'
      ? rawContent
      : Array.isArray(rawContent)
        ? rawContent
            .map((part: any) => {
              if (typeof part === 'string') return part;
              if (part?.type === 'thinking' || part?.type === 'reasoning') return '';
              return typeof part?.text === 'string' ? part.text : '';
            })
            .join('')
        : '';

  return {
    text: text.replace(/<(?:think|thinking|reasoning)>[\s\S]*?<\/(?:think|thinking|reasoning)>/gi, '').trim(),
    resolvedModel: typeof data?.model === 'string' && data.model.trim() ? data.model.trim() : '',
    promptTokens: Number(data?.usage?.prompt_tokens ?? data?.usage?.input_tokens) || 0,
    completionTokens: Number(data?.usage?.completion_tokens ?? data?.usage?.output_tokens) || 0,
  };
}

export async function handleZrouterCheckModel(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  if (!isCsrfSafeMutation(req)) {
    return buildZrouterErrorResponse(req, 'Permintaan lintas origin ditolak.', 403);
  }
  const session = await resolveSessionFromRequest(req, env, false);
  if (!session) {
    return buildZrouterErrorResponse(req, 'Silakan login dengan API key ZRouter terlebih dahulu.', 401);
  }

  let requestedModel = '';
  try {
    const body = (await req.json()) as Record<string, any>;
    requestedModel = sanitizeModelId(body?.model);
  } catch {
    // ignore
  }

  const targetModel = requestedModel || ZROUTER_DEFAULT_MODEL;
  const startedAt = Date.now();
  const [res, accountRes] = await Promise.all([
    fetchZrouterModelsWithKey(session.record.apiKey, session.record.sessionId, true),
    fetchZrouterAccount(session.record.apiKey, 5000),
  ]);

  if (accountRes.ok) {
    session.record.lastAccount = accountRes.account;
  }

  if (!res.ok) {
    const failRes = res as { ok: false; status: number; error: string };
    const latencyMs = Math.max(1, Date.now() - startedAt);
    recordZrouterModelFailure(targetModel, 30_000);
    return buildZrouterJsonResponse(req, {
      status: false,
      ok: false,
      model: targetModel,
      latencyMs,
      message: 'Offline',
      error: failRes.error || 'Gagal memuat katalog model ZRouter.',
    });
  }

  const filteredModels = filterAndAnnotateModelsForAccount(
    res.snapshot.models,
    session.record.lastAccount,
    getZrouterForbiddenSet(session.record.sessionId)
  );
  const found = !requestedModel || filteredModels.some((m) => m.id === requestedModel);
  if (!found) {
    const latencyMs = Math.max(1, Date.now() - startedAt);
    recordZrouterModelFailure(targetModel, 30_000);
    return buildZrouterJsonResponse(req, {
      status: false,
      ok: false,
      model: targetModel,
      latencyMs,
      message: 'Offline',
      error: `Model ${targetModel} tidak termasuk dalam Token Plan / saldo aktif Anda.`,
    });
  }

  // Real lightweight completion probe so "Online" verifies balance/plan + inference
  const baseUrl = validateBaseUrl(res.snapshot.baseUrl);
  const isReasoning = /^(?:o1|o3|o4|gpt-5|gpt-6)(?:[-.]|$)|(?:thinking|reasoner|deepseek-r1)/i.test(targetModel);
  const runProbe = async (tokenParam: 'max_tokens' | 'max_completion_tokens' | 'none') => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const payload: Record<string, any> = {
        model: targetModel,
        messages: [{ role: 'user', content: 'ok' }],
        stream: false,
      };
      if (tokenParam === 'max_tokens') payload.max_tokens = 1;
      else if (tokenParam === 'max_completion_tokens') payload.max_completion_tokens = isReasoning ? 16 : 1;
      if (!isReasoning) payload.temperature = 0;

      const probeRes = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.record.apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const rawText = await probeRes.text().catch(() => '');
      return { ok: true as const, res: probeRes, rawText };
    } catch (err: any) {
      return { ok: false as const, err };
    } finally {
      clearTimeout(timer);
    }
  };

  let probe = await runProbe(isReasoning ? 'max_completion_tokens' : 'max_tokens');
  if (probe.ok && (probe.res.status === 400 || probe.res.status === 422)) {
    const msg = extractZrouterErrorMessage(probe.rawText, probe.res.status);
    if (/max_completion_tokens/i.test(msg)) {
      probe = await runProbe('max_completion_tokens');
    } else if (/max_tokens|temperature|unsupported|invalid/i.test(msg)) {
      probe = await runProbe('none');
    }
  }

  const latencyMs = Math.max(1, Date.now() - startedAt);
  if (!probe.ok) {
    recordZrouterModelFailure(targetModel, 30_000);
    return buildZrouterJsonResponse(req, {
      status: false,
      ok: false,
      model: targetModel,
      latencyMs,
      message: 'Offline',
      error:
        probe.err?.name === 'AbortError'
          ? `Model ${targetModel} tidak merespons tepat waktu saat uji koneksi.`
          : `Gagal menghubungi endpoint inference untuk ${targetModel}.`,
    });
  }

  if (!probe.res.ok) {
    const errMsg = extractZrouterErrorMessage(probe.rawText, probe.res.status);
    recordZrouterModelFailure(targetModel, probe.res.status === 429 ? 45_000 : 30_000);
    return buildZrouterJsonResponse(req, {
      status: false,
      ok: false,
      model: targetModel,
      latencyMs,
      message: 'Offline',
      error: errMsg,
    });
  }

  const parsedProbe = parseSseOrJsonCompletion(
    probe.rawText,
    probe.res.headers.get('content-type') || 'application/json'
  );
  if (parsedProbe.errorMessage) {
    recordZrouterModelFailure(targetModel, 30_000);
    return buildZrouterJsonResponse(req, {
      status: false,
      ok: false,
      model: targetModel,
      latencyMs,
      message: 'Offline',
      error: parsedProbe.errorMessage,
    });
  }

  recordZrouterModelSuccess(targetModel, latencyMs);
  return buildZrouterJsonResponse(req, {
    status: true,
    ok: true,
    model: targetModel,
    latencyMs,
    message: 'Online',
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
  logs: ZrouterUsageSessionEntry[],
  since: string,
  until: string
): ZrouterUsageRow[] {
  const grouped = new Map<string, ZrouterUsageRow>();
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
    return b.prompt_tokens + b.completion_tokens - (a.prompt_tokens + a.completion_tokens);
  });
}

/**
 * Proxies ZRouter's official analytics endpoint:
 * GET https://api.zrouter.dev/api/customer/analytics?from=<RFC3339>&to=<RFC3339>
 */
export async function handleZrouterUsage(
  req: Request,
  url: URL,
  env?: Env
): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const session = await resolveSessionFromRequest(req, env, true);
  if (!session) {
    return buildZrouterErrorResponse(
      req,
      'Silakan login dengan API key ZRouter terlebih dahulu.',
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

  const fromIso = `${safeSince}T00:00:00Z`;
  const toIso = `${safeUntil}T23:59:59Z`;

  const baseUrl = validateBaseUrl(ZROUTER_DEFAULT_BASE_URL);
  let rows: ZrouterUsageRow[] = [];
  let source: 'live' | 'session' = 'session';
  let note: string | null = null;
  let totals = {
    requests: 0,
    prompt_tokens: 0,
    completion_tokens: 0,
    total_tokens: 0,
    cost_usd: 0,
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(
      `${baseUrl}/api/customer/analytics?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}`,
      {
        method: 'GET',
        headers: buildAuthHeaders(session.record.apiKey),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json().catch(() => ({}))) as Record<string, any>;
      const summary = data?.summary && typeof data.summary === 'object' ? data.summary : {};
      const byModel = Array.isArray(data?.breakdown_by_model) ? data.breakdown_by_model : [];

      rows = byModel
        .filter((r: any) => r && typeof r === 'object' && r.model)
        .map((r: any) => {
          const reqCount = Math.max(0, Math.round(pickNumber(r.requests) ?? 0));
          const inTok = Math.max(0, Math.round(pickNumber(r.input_tokens) ?? 0));
          const outTok = Math.max(0, Math.round(pickNumber(r.output_tokens) ?? 0));
          const cacheRead = Math.max(0, Math.round(pickNumber(r.cache_read_tokens) ?? 0));
          const costMicro = Math.max(0, pickNumber(r.cost_usd_micro) ?? 0);
          return {
            model: String(r.model).trim(),
            resolved: String(r.model).trim(),
            requests: reqCount,
            prompt_tokens: inTok,
            completion_tokens: outTok,
            cache_read_tokens: cacheRead,
            cost_usd: costMicro / 1_000_000,
          };
        });

      const sReq = Math.max(0, Math.round(pickNumber(summary?.requests) ?? 0));
      const sIn = Math.max(0, Math.round(pickNumber(summary?.input_tokens) ?? 0));
      const sOut = Math.max(0, Math.round(pickNumber(summary?.output_tokens) ?? 0));
      const sTot = Math.max(0, Math.round(pickNumber(summary?.tokens) ?? sIn + sOut));
      const sCostMicro = Math.max(0, pickNumber(summary?.cost_usd_micro) ?? 0);

      const rowReq = rows.reduce((a, r) => a + r.requests, 0);
      const rowIn = rows.reduce((a, r) => a + r.prompt_tokens, 0);
      const rowOut = rows.reduce((a, r) => a + r.completion_tokens, 0);
      const rowCost = rows.reduce((a, r) => a + r.cost_usd, 0);

      totals = {
        requests: sReq || rowReq,
        prompt_tokens: sIn || rowIn,
        completion_tokens: sOut || rowOut,
        total_tokens: sTot || rowIn + rowOut,
        cost_usd: sCostMicro > 0 ? sCostMicro / 1_000_000 : rowCost,
      };
      source = 'live';
    } else {
      rows = aggregateSessionUsage(session.record.usageLogs, safeSince, safeUntil);
      source = 'session';
      note =
        res.status === 401
          ? 'API key tidak valid atau tidak memiliki izin membaca analitik.'
          : `Analitik ZRouter sementara tidak tersedia (HTTP ${res.status}). Menampilkan pemakaian sesi aktif.`;
      totals = {
        requests: rows.reduce((a, r) => a + r.requests, 0),
        prompt_tokens: rows.reduce((a, r) => a + r.prompt_tokens, 0),
        completion_tokens: rows.reduce((a, r) => a + r.completion_tokens, 0),
        total_tokens: rows.reduce((a, r) => a + r.prompt_tokens + r.completion_tokens, 0),
        cost_usd: rows.reduce((a, r) => a + r.cost_usd, 0),
      };
    }
  } catch {
    rows = aggregateSessionUsage(session.record.usageLogs, safeSince, safeUntil);
    source = 'session';
    note = 'Tidak dapat memuat analitik dari api.zrouter.dev. Menampilkan pemakaian sesi aktif.';
    totals = {
      requests: rows.reduce((a, r) => a + r.requests, 0),
      prompt_tokens: rows.reduce((a, r) => a + r.prompt_tokens, 0),
      completion_tokens: rows.reduce((a, r) => a + r.completion_tokens, 0),
      total_tokens: rows.reduce((a, r) => a + r.prompt_tokens + r.completion_tokens, 0),
      cost_usd: rows.reduce((a, r) => a + r.cost_usd, 0),
    };
  }

  return buildZrouterJsonResponse(req, {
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

export interface ZrouterProgressEvent {
  stage: 'SESSION' | 'DISPATCH' | 'STREAM' | 'RETRY' | 'FALLBACK';
  level: 'info' | 'warn' | 'error' | 'success';
  message: string;
  detail?: string;
  replaceKey?: string;
  meta?: {
    model?: string;
    fallbackFrom?: string;
    latencyMs?: number;
    promptTokens?: number;
    completionTokens?: number;
  };
}

function detectStreamingPhase(content: string, reasoningChars: number): string {
  if (!content && reasoningChars > 0) return 'Berpikir & menyusun analisa struktur';
  if (/```(?:chart[-_ ]?draw|mfx[-_ ]?draw)/i.test(content)) {
    const afterFence = content.slice(content.lastIndexOf('```'));
    if (afterFence.length > 3 && !afterFence.includes(']\n```') && !afterFence.endsWith('```')) {
      return 'Menyusun koordinat gambar chart';
    }
    return 'Menyelesaikan instruksi gambar chart';
  }
  if (/```(?:html|svg|css|js|javascript|ts|typescript|python|pine|mql)/i.test(content)) {
    return 'Menulis blok kode';
  }
  if (content.length > 0) return 'Menulis analisa trading';
  return 'Menunggu token pertama';
}

function buildStreamPreview(content: string, reasoning: string): string {
  const source = content.trim()
    ? content.replace(/```(?:chart[-_ ]?draw|mfx[-_ ]?draw)[\s\S]*$/i, ' [menggambar chart...]').trim()
    : reasoning.trim();
  if (!source) return '';
  const flat = source.replace(/\s+/g, ' ').trim();
  return flat.length > 92 ? `…${flat.slice(-90)}` : flat;
}

async function readWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutLabel: string
): Promise<T> {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return promise;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => {
          const err = new Error(timeoutLabel);
          err.name = 'StreamIdleTimeoutError';
          reject(err);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function readStreamingCompletionResponse(
  res: Response,
  startedAt: number,
  modelId: string,
  onProgress?: (event: ZrouterProgressEvent) => void,
  options?: { idleTimeoutMs?: number; parentSignal?: AbortSignal }
): Promise<{
  text: string;
  resolvedModel: string;
  promptTokens: number;
  completionTokens: number;
  ttfbMs?: number;
  errorMessage?: string;
}> {
  const idleTimeoutMs = options?.idleTimeoutMs ?? 25_000;
  const parentSignal = options?.parentSignal;
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isSse = contentType.includes('text/event-stream');

  if (!isSse || !res.body) {
    const rawBody = await readWithTimeout(
      res.text().catch(() => ''),
      idleTimeoutMs,
      `Respons ${modelId} tidak selesai tepat waktu.`
    );
    const parsed = parseSseOrJsonCompletion(rawBody, contentType);
    return {
      text: parsed.text.trim(),
      resolvedModel: parsed.resolvedModel || modelId,
      promptTokens: parsed.promptTokens,
      completionTokens: parsed.completionTokens,
      ttfbMs: Date.now() - startedAt,
      ...(parsed.errorMessage ? { errorMessage: parsed.errorMessage } : {}),
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let content = '';
  let reasoning = '';
  let resolvedModel = modelId;
  let promptTokens = 0;
  let completionTokens = 0;
  let ttfbMs: number | undefined;
  let lastEmitAt = 0;
  let streamErrorMessage = '';
  let lastEventType = '';

  const maybeEmitStream = (force = false) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && now - lastEmitAt < 260) return;
    lastEmitAt = now;
    const phase = detectStreamingPhase(content, reasoning.length);
    const totalChars = content.length + reasoning.length;
    const estTokens = Math.max(1, Math.round(totalChars / 4));
    const preview = buildStreamPreview(content, reasoning);
    const metrics = [
      ttfbMs !== undefined ? `TTFB ${ttfbMs} ms` : '',
      `${content.length.toLocaleString('id-ID')} ch`,
      reasoning.length > 0 ? `+${reasoning.length.toLocaleString('id-ID')} think` : '',
      `~${completionTokens || estTokens} tok`,
      `${((now - startedAt) / 1000).toFixed(1)} dtk`,
    ]
      .filter(Boolean)
      .join(' • ');
    onProgress({
      stage: 'STREAM',
      level: 'info',
      replaceKey: `stream:${modelId}`,
      message: phase,
      detail: preview ? `${metrics}\n${preview}` : metrics,
      meta: {
        model: resolvedModel,
        latencyMs: now - startedAt,
        ...(promptTokens ? { promptTokens } : {}),
        ...(completionTokens ? { completionTokens } : {}),
      },
    });
  };

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line || line.startsWith(':')) return;
    if (line.startsWith('event:')) {
      lastEventType = line.slice(6).trim();
      return;
    }
    if (!line.startsWith('data:')) return;
    const dataStr = line.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') return;
    try {
      const payload = JSON.parse(dataStr);
      const evType = typeof payload?.type === 'string' ? payload.type : lastEventType;
      if (payload?.error || evType === 'response.failed' || evType === 'error') {
        const rawErr =
          payload?.error?.message ||
          payload?.response?.error?.message ||
          (typeof payload?.error === 'string' ? payload.error : '') ||
          payload?.message ||
          '';
        const cleanErr = String(rawErr).replace(/\s+/g, ' ').replace(/Bearer\s+\S+/gi, 'Bearer [hidden]').replace(/zr_\S+/gi, 'zr_[hidden]').trim();
        if (cleanErr) streamErrorMessage = cleanErr.slice(0, 180);
        return;
      }
      if (typeof payload?.model === 'string' && payload.model.trim()) resolvedModel = payload.model.trim();
      if (typeof payload?.response?.model === 'string' && payload.response.model.trim()) {
        resolvedModel = payload.response.model.trim();
      }
      const usageObj = payload?.usage || payload?.response?.usage;
      if (usageObj) {
        promptTokens = Number(usageObj.prompt_tokens ?? usageObj.input_tokens) || promptTokens;
        completionTokens = Number(usageObj.completion_tokens ?? usageObj.output_tokens) || completionTokens;
      }

      let chunkText = '';
      let chunkReasoning = '';

      // 1) OpenAI Chat Completions chunk
      const choice = payload?.choices?.[0];
      const delta = choice?.delta || choice?.message;
      if (delta) {
        chunkText =
          typeof delta?.content === 'string'
            ? delta.content
            : Array.isArray(delta?.content)
              ? delta.content.map((p: any) => (typeof p === 'string' ? p : p?.text || '')).join('')
              : typeof delta?.text === 'string'
                ? delta.text
                : '';
        chunkReasoning =
          typeof delta?.reasoning_content === 'string'
            ? delta.reasoning_content
            : typeof delta?.reasoning === 'string'
              ? delta.reasoning
              : typeof delta?.thinking === 'string'
                ? delta.thinking
                : '';
      } else if (typeof choice?.text === 'string') {
        chunkText = choice.text;
      }

      // 2) OpenAI Responses API raw SSE events
      if (!chunkText && evType === 'response.output_text.delta' && typeof payload?.delta === 'string') {
        chunkText = payload.delta;
      }
      if (!content && evType === 'response.completed' && Array.isArray(payload?.response?.output)) {
        const outText = payload.response.output
          .flatMap((item: any) => (Array.isArray(item?.content) ? item.content : []))
          .map((c: any) => (c?.type === 'output_text' && typeof c?.text === 'string' ? c.text : ''))
          .join('');
        if (outText) chunkText = outText;
      }

      // 3) Anthropic Messages raw SSE events
      if (!chunkText && evType === 'content_block_delta') {
        if (payload?.delta?.type === 'text_delta' && typeof payload?.delta?.text === 'string') {
          chunkText = payload.delta.text;
        } else if (payload?.delta?.type === 'thinking_delta' && typeof payload?.delta?.thinking === 'string') {
          chunkReasoning = payload.delta.thinking;
        }
      }

      if (choice?.finish_reason === 'error' && !streamErrorMessage) {
        streamErrorMessage = 'Stream model terputus di tengah respons.';
      }

      if (chunkText || chunkReasoning) {
        if (ttfbMs === undefined) {
          ttfbMs = Math.max(1, Date.now() - startedAt);
          if (chunkText) content += chunkText;
          if (chunkReasoning) reasoning += chunkReasoning;
          maybeEmitStream(true);
          return;
        }
        if (chunkText) content += chunkText;
        if (chunkReasoning) reasoning += chunkReasoning;
        maybeEmitStream(false);
      }
    } catch {
      // skip
    }
  };

  try {
    while (true) {
      if (parentSignal?.aborted) {
        const err = new Error('Permintaan dibatalkan oleh klien.');
        err.name = 'AbortError';
        throw err;
      }
      const { done, value } = await readWithTimeout(
        reader.read(),
        idleTimeoutMs,
        `Stream ZRouter tidak mengirim data selama ${Math.round(idleTimeoutMs / 1000)} detik.`
      );
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) processLine(line);
    }
    buffer += decoder.decode();
    if (buffer.trim()) {
      for (const line of buffer.split(/\r?\n/)) processLine(line);
    }
  } catch (err) {
    try {
      await reader.cancel();
    } catch {
      // ignore
    }
    if (!content.trim()) {
      throw err;
    }
    if (!streamErrorMessage) {
      streamErrorMessage = (err as Error)?.message || 'Stream ZRouter terhenti.';
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }

  if (!content.trim() && buffer.trim().startsWith('{')) {
    const fallback = parseSseOrJsonCompletion(buffer, 'application/json');
    content = fallback.text;
    resolvedModel = fallback.resolvedModel || resolvedModel;
    promptTokens = fallback.promptTokens || promptTokens;
    completionTokens = fallback.completionTokens || completionTokens;
    if (!streamErrorMessage && fallback.errorMessage) streamErrorMessage = fallback.errorMessage;
  }

  if (content.trim() || reasoning.trim()) {
    maybeEmitStream(true);
  }

  return {
    text: content.trim(),
    resolvedModel,
    promptTokens,
    completionTokens,
    ttfbMs,
    ...(streamErrorMessage ? { errorMessage: streamErrorMessage } : {}),
  };
}

function buildZrouterCandidateModels(
  catalog: ZrouterCatalogSnapshot,
  requestedModelId: string,
  account: ZrouterAccountInfo | null,
  sessionId?: string,
  strictRequestedModel = false
): ZrouterModelMeta[] {
  const eligible = filterAndAnnotateModelsForAccount(
    catalog.models,
    account,
    getZrouterForbiddenSet(sessionId)
  );
  const pool = eligible.length > 0 ? eligible : catalog.models;
  const byId = new Map<string, ZrouterModelMeta>();
  for (const m of pool) byId.set(m.id, m);
  const allById = new Map<string, ZrouterModelMeta>();
  for (const m of catalog.models) allById.set(m.id, m);

  const syntheticRequested = (): ZrouterModelMeta => ({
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
  });

  // Never silently replace the user's explicitly selected model with pool[0] or backups
  if (strictRequestedModel && requestedModelId) {
    const exact = byId.get(requestedModelId) || allById.get(requestedModelId) || syntheticRequested();
    return [exact];
  }

  const primary: ZrouterModelMeta =
    byId.get(requestedModelId) ||
    allById.get(requestedModelId) ||
    (requestedModelId ? syntheticRequested() : pool[0] || syntheticRequested());

  return [primary];
}

async function callZrouterCompletionOnce(params: {
  baseUrl: string;
  apiKey: string;
  model: ZrouterModelMeta;
  prompt: string;
  systemPrompt: string;
  parentSignal?: AbortSignal;
  onProgress?: (event: ZrouterProgressEvent) => void;
}): Promise<
  | {
      ok: true;
      text: string;
      resolvedModel: string;
      promptTokens: number;
      completionTokens: number;
      elapsedMs: number;
      ttfbMs?: number;
    }
  | { ok: false; status: number; error: string; fatalAuthOrBilling?: boolean; retryable?: boolean }
> {
  const { baseUrl, apiKey, model, prompt, systemPrompt, parentSignal, onProgress } = params;
  const startedAt = Date.now();
  const isReasoningModel = /^(?:o1|o3|o4|gpt-5|gpt-6)(?:[-.]|$)|(?:thinking|reasoner|deepseek-r1)/i.test(model.id);
  const fetchTimeoutMs = isReasoningModel ? 45_000 : 30_000;
  const streamIdleTimeoutMs = isReasoningModel ? 30_000 : 25_000;

  const parseResponsesJson = (rawText: string) => {
    try {
      const data = JSON.parse(rawText);
      if (data?.error) {
        const rawErr = data?.error?.message || (typeof data?.error === 'string' ? data.error : '') || data?.message || '';
        const cleanErr = String(rawErr).replace(/\s+/g, ' ').replace(/Bearer\s+\S+/gi, 'Bearer [hidden]').replace(/zr_\S+/gi, 'zr_[hidden]').trim();
        return { text: '', resolvedModel: '', promptTokens: 0, completionTokens: 0, errorMessage: cleanErr.slice(0, 180) };
      }
      const outText = Array.isArray(data?.output)
        ? data.output
            .flatMap((item: any) => (Array.isArray(item?.content) ? item.content : []))
            .map((c: any) => (c?.type === 'output_text' && typeof c?.text === 'string' ? c.text : ''))
            .join('')
        : typeof data?.output_text === 'string'
          ? data.output_text
          : '';
      return {
        text: outText.replace(/<(?:think|thinking|reasoning)>[\s\S]*?<\/(?:think|thinking|reasoning)>/gi, '').trim(),
        resolvedModel: typeof data?.model === 'string' ? data.model.trim() : model.id,
        promptTokens: Number(data?.usage?.input_tokens ?? data?.usage?.prompt_tokens) || 0,
        completionTokens: Number(data?.usage?.output_tokens ?? data?.usage?.completion_tokens) || 0,
      };
    } catch {
      return { text: '', resolvedModel: model.id, promptTokens: 0, completionTokens: 0 };
    }
  };

  const attemptResponsesApi = async () => {
    if (parentSignal?.aborted) {
      const abortErr = new Error('Permintaan dibatalkan oleh klien.');
      abortErr.name = 'AbortError';
      return { err: abortErr };
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), fetchTimeoutMs);
    const onAbort = () => ctrl.abort();
    parentSignal?.addEventListener('abort', onAbort, { once: true });
    try {
      const res = await fetch(`${baseUrl}/v1/responses`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'text/event-stream, application/json',
        },
        body: JSON.stringify({
          model: model.id,
          input: `${systemPrompt}\n\n${prompt}`,
          stream: false,
        }),
        signal: ctrl.signal,
      });
      return { res };
    } catch (err: any) {
      return { err };
    } finally {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
    }
  };

  const attempt = async (
    useSystemRole: boolean,
    includeTemperature: boolean,
    useStream: boolean,
    includeStreamOptions = true,
    overrideTimeoutMs?: number
  ) => {
    if (parentSignal?.aborted) {
      const abortErr = new Error('Permintaan dibatalkan oleh klien.');
      abortErr.name = 'AbortError';
      return { err: abortErr };
    }
    const ctrl = new AbortController();
    const activeTimeoutMs = overrideTimeoutMs ?? (useStream ? fetchTimeoutMs : Math.min(fetchTimeoutMs, 35_000));
    const timer = setTimeout(() => ctrl.abort(), activeTimeoutMs);
    const onAbort = () => ctrl.abort();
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
      stream: useStream,
    };
    if (useStream && includeStreamOptions) {
      body.stream_options = { include_usage: true };
    }
    if (includeTemperature && !isReasoningModel) {
      body.temperature = 0.45;
    }

    try {
      const res = await fetch(`${baseUrl}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: useStream ? 'text/event-stream, application/json' : 'application/json',
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      return { res };
    } catch (err: any) {
      return { err };
    } finally {
      clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
    }
  };

  let out = await attempt(!isReasoningModel, !isReasoningModel, true, true);
  let usedStream = true;
  let usedResponsesApi = false;

  if ('res' in out && (out.res.status === 400 || out.res.status === 422)) {
    const firstErrText = await out.res.text().catch(() => '');
    const firstErrMsg = extractZrouterErrorMessage(firstErrText, out.res.status);
    const mentionsResponses = /\/v1\/responses|responses\s+(?:api|endpoint)/i.test(firstErrMsg);
    const mentionsStreamOptions = /stream_options|include_usage/i.test(firstErrMsg);
    const mentionsStream = !mentionsStreamOptions && /\bstream\b/i.test(firstErrMsg);
    const mentionsRole = /\b(system|role|developer)\b/i.test(firstErrMsg);
    const mentionsParam = /\b(temperature|thinking|reasoning|max_tokens|unsupported|invalid)\b/i.test(firstErrMsg);

    if (mentionsResponses) {
      onProgress?.({
        stage: 'RETRY',
        level: 'warn',
        message: `Beralih ke Responses API untuk ${model.id}`,
        detail: firstErrMsg,
        meta: { model: model.id },
      });
      usedResponsesApi = true;
      usedStream = false;
      out = await attemptResponsesApi();
    } else if (mentionsStreamOptions || mentionsStream || mentionsRole || mentionsParam) {
      onProgress?.({
        stage: 'RETRY',
        level: 'warn',
        message: `Menyesuaikan parameter untuk ${model.id}`,
        detail: firstErrMsg,
        meta: { model: model.id },
      });
      usedStream = !mentionsStream;
      const nextUseSystemRole = mentionsRole ? isReasoningModel : !isReasoningModel;
      out = await attempt(
        nextUseSystemRole,
        false,
        usedStream,
        !mentionsStreamOptions
      );
    } else {
      recordZrouterModelFailure(model.id, 60_000);
      return { ok: false, status: out.res.status, error: firstErrMsg, retryable: true };
    }
  }

  // Retry once on the SAME model if upstream returned transient 502/503/504
  if (
    'res' in out &&
    (out.res.status === 502 || out.res.status === 503 || out.res.status === 504) &&
    !parentSignal?.aborted
  ) {
    const transientStatus = out.res.status;
    void out.res.body?.cancel().catch(() => {});
    onProgress?.({
      stage: 'RETRY',
      level: 'warn',
      message: `Gateway sibuk (HTTP ${transientStatus}), mengulang ${model.id}...`,
      meta: { model: model.id },
    });
    await new Promise((r) => setTimeout(r, 900));
    if (!parentSignal?.aborted) {
      out = await attempt(!isReasoningModel, !isReasoningModel, usedStream, false, fetchTimeoutMs);
    }
  }

  // If streaming TTFB timed out, do one quick non-streaming retry on the SAME model
  if ('err' in out && out.err?.name === 'AbortError' && !parentSignal?.aborted && usedStream) {
    onProgress?.({
      stage: 'RETRY',
      level: 'warn',
      message: `${model.id} lambat merespons stream, mencoba mode JSON...`,
      meta: { model: model.id },
    });
    usedStream = false;
    out = await attempt(!isReasoningModel, !isReasoningModel, false, false, 30_000);
  }

  if ('err' in out) {
    const isAbort = out.err?.name === 'AbortError';
    if (parentSignal?.aborted) {
      return { ok: false, status: 499, error: 'Permintaan dibatalkan oleh klien.' };
    }
    recordZrouterModelFailure(model.id, 30_000);
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      error: isAbort
        ? `Model ZRouter ${model.id} timeout (${Math.round(fetchTimeoutMs / 1000)} dtk). Silakan coba model lain.`
        : 'Koneksi ke server ZRouter gagal.',
      retryable: true,
    };
  }

  const { res } = out;
  if (res.status === 401) {
    void res.body?.cancel().catch(() => {});
    return {
      ok: false,
      status: 401,
      error: 'API key ZRouter tidak valid atau sudah dicabut. Silakan login ulang di Pengaturan AI.',
      fatalAuthOrBilling: true,
    };
  }
  if (res.status === 402) {
    const errText = await res.text().catch(() => '');
    return {
      ok: false,
      status: 402,
      error: extractZrouterErrorMessage(errText, 402),
      fatalAuthOrBilling: true,
    };
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const errMsg = extractZrouterErrorMessage(errText, res.status);
    recordZrouterModelFailure(model.id, res.status === 429 ? 45_000 : 60_000);
    return {
      ok: false,
      status: res.status >= 500 ? 502 : res.status,
      error: errMsg,
      retryable: true,
    };
  }

  let parsed: {
    text: string;
    resolvedModel: string;
    promptTokens: number;
    completionTokens: number;
    ttfbMs?: number;
    errorMessage?: string;
  };

  if (usedResponsesApi) {
    const rawResp = await readWithTimeout(
      res.text().catch(() => ''),
      streamIdleTimeoutMs,
      `Respons ${model.id} tidak selesai tepat waktu.`
    ).catch((err: any) => '');
    const rp = parseResponsesJson(rawResp);
    parsed = {
      text: rp.text,
      resolvedModel: rp.resolvedModel || model.id,
      promptTokens: rp.promptTokens,
      completionTokens: rp.completionTokens,
      ttfbMs: Math.max(1, Date.now() - startedAt),
      ...(rp.errorMessage ? { errorMessage: rp.errorMessage } : {}),
    };
  } else {
    parsed = await readStreamingCompletionResponse(res, startedAt, model.id, onProgress, {
      idleTimeoutMs: streamIdleTimeoutMs,
      parentSignal,
    }).catch((err: any) => {
      return {
        text: '',
        resolvedModel: model.id,
        promptTokens: 0,
        completionTokens: 0,
        ttfbMs: undefined as number | undefined,
        errorMessage: `Stream ZRouter terputus: ${err?.message || 'koneksi gagal'}.`,
      };
    });
  }

  if (parsed.errorMessage && !parsed.text.trim()) {
    recordZrouterModelFailure(model.id, 45_000);
    return { ok: false, status: 502, error: parsed.errorMessage, retryable: true };
  }

  let text = parsed.text.trim();
  if ((!text || isDegenerateZrouterResponse(text)) && usedStream && !parentSignal?.aborted) {
    onProgress?.({
      stage: 'RETRY',
      level: 'warn',
      message: `Stream ${model.id} kosong, mencoba ulang mode JSON...`,
      meta: { model: model.id },
    });
    const retryOut = await attempt(!isReasoningModel, !isReasoningModel, false, false, 30_000);
    if ('res' in retryOut && retryOut.res.ok) {
      const retryParsed = await readStreamingCompletionResponse(retryOut.res, startedAt, model.id, onProgress, {
        idleTimeoutMs: streamIdleTimeoutMs,
        parentSignal,
      }).catch(() => null);
      if (retryParsed) {
        if (retryParsed.errorMessage && !retryParsed.text.trim()) {
          recordZrouterModelFailure(model.id, 45_000);
          return { ok: false, status: 502, error: retryParsed.errorMessage, retryable: true };
        }
        parsed = retryParsed;
        text = retryParsed.text.trim();
      }
    } else if ('res' in retryOut) {
      void retryOut.res.body?.cancel().catch(() => {});
    }
  }

  if (!text || isDegenerateZrouterResponse(text)) {
    recordZrouterModelFailure(model.id, 45_000);
    return {
      ok: false,
      status: 502,
      error: parsed.errorMessage || 'Respons dari ZRouter kosong atau terlalu singkat. Coba model lain.',
      retryable: true,
    };
  }

  const elapsedMs = Math.max(1, Date.now() - startedAt);
  recordZrouterModelSuccess(model.id, elapsedMs);
  return {
    ok: true,
    text,
    resolvedModel: parsed.resolvedModel || model.id,
    promptTokens: parsed.promptTokens,
    completionTokens: parsed.completionTokens,
    elapsedMs,
    ttfbMs: parsed.ttfbMs,
  };
}

export async function generateWithZrouter(
  req: Request,
  prompt: string,
  requestedModel?: string,
  options: {
    env?: Env;
    ctx?: ExecutionContext;
    systemPrompt?: string;
    onProgress?: (event: ZrouterProgressEvent) => void;
    signal?: AbortSignal;
  } = {}
): Promise<
  | {
      ok: true;
      text: string;
      model: string;
      modelName: string;
      fallbackFrom?: string;
      elapsedMs: number;
      ttfbMs?: number;
      account: ZrouterAccountInfo | null;
      promptTokens?: number;
      completionTokens?: number;
      setCookieHeader?: string;
      sessionToken?: string | null;
    }
  | { ok: false; status: number; error: string; setCookieHeader?: string }
> {
  const onProgress = options.onProgress;
  const activeSignal = options.signal || req.signal;

  if (!isCsrfSafeMutation(req)) {
    return { ok: false, status: 403, error: 'Permintaan lintas origin ditolak.' };
  }

  const session = await resolveSessionFromRequest(req, options.env, true);
  if (!session) {
    return {
      ok: false,
      status: 401,
      error: 'Belum login ZRouter. Silakan masukkan API key ZRouter di Pengaturan AI.',
    };
  }

  const cachedCatalog = zrouterCatalogBySession.get(session.record.sessionId);
  let catalog: ZrouterCatalogSnapshot;
  if (cachedCatalog && Date.now() - cachedCatalog.fetchedAt < CATALOG_TTL_MS && cachedCatalog.models.length > 0) {
    catalog = cachedCatalog;
  } else {
    onProgress?.({
      stage: 'SESSION',
      level: 'info',
      message: 'Memuat katalog model aktif ZRouter...',
    });
    const fetched = await fetchZrouterModelsWithKey(
      session.record.apiKey,
      session.record.sessionId,
      false
    );
    catalog = fetched.ok
      ? fetched.snapshot
      : cachedCatalog || {
          baseUrl: ZROUTER_DEFAULT_BASE_URL,
          models: [],
          rawTotalModels: 0,
          fetchedAt: Date.now(),
          source: 'fallback',
        };
  }

  const safeRequested = sanitizeModelId(requestedModel);
  const eligible = filterAndAnnotateModelsForAccount(
    catalog.models,
    session.record.lastAccount,
    getZrouterForbiddenSet(session.record.sessionId)
  );
  const defaultPool = eligible.length > 0 ? eligible : catalog.models;
  const defaultModelId = defaultPool[0]?.id || ZROUTER_DEFAULT_MODEL;
  const primaryModelId = safeRequested || defaultModelId;
  const candidateModels = buildZrouterCandidateModels(
    catalog,
    primaryModelId,
    session.record.lastAccount,
    session.record.sessionId,
    Boolean(safeRequested)
  );
  const systemPrompt = (options.systemPrompt || MASTERFX_MENTOR_SYSTEM_PROMPT).trim();

  let lastError: { status: number; error: string } = {
    status: 502,
    error: 'Server ZRouter gagal merespons. Silakan coba lagi.',
  };

  for (let i = 0; i < candidateModels.length; i++) {
    if (activeSignal?.aborted) {
      return { ok: false, status: 499, error: 'Permintaan dibatalkan oleh klien.' };
    }
    const candidate = candidateModels[i];
    if (i > 0) {
      onProgress?.({
        stage: 'FALLBACK',
        level: 'warn',
        message: `Fallback otomatis: ${candidateModels[i - 1].id} → ${candidate.id}`,
        detail: lastError.error,
        meta: { model: candidate.id, fallbackFrom: primaryModelId },
      });
    } else {
      onProgress?.({
        stage: 'DISPATCH',
        level: 'info',
        replaceKey: 'server-dispatch',
        message: `Streaming langsung ke ${candidate.name || candidate.id}`,
        detail: `Model ID: ${candidate.id} • Gateway api.zrouter.dev`,
        meta: { model: candidate.id },
      });
    }

    const result = await callZrouterCompletionOnce({
      baseUrl: catalog.baseUrl,
      apiKey: session.record.apiKey,
      model: candidate,
      prompt,
      systemPrompt,
      parentSignal: activeSignal,
      onProgress,
    });

    if (result.ok) {
      session.record.usageLogs.push({
        dateKey: toDateKeyUtc(new Date()),
        model: candidate.id,
        resolved: result.resolvedModel,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        costUsd: 0,
      });

      const saveTask = saveUsageLogs(
        session.record.sessionId,
        session.record.usageLogs,
        options.env
      ).catch(() => {});
      const accountTask = fetchZrouterAccount(session.record.apiKey, 4000)
        .then((accRes) => {
          if (accRes.ok) session.record.lastAccount = accRes.account;
        })
        .catch(() => {});
      if (typeof options.ctx?.waitUntil === 'function') {
        options.ctx.waitUntil(Promise.allSettled([saveTask, accountTask]));
      } else {
        void saveTask;
        void accountTask;
      }

      const refreshed = await reSealSessionResponseHeaders(req, session.record, options.env);
      return {
        ok: true,
        text: result.text,
        model: candidate.id,
        modelName: candidate.name || candidate.id,
        ...(candidate.id !== primaryModelId ? { fallbackFrom: primaryModelId } : {}),
        elapsedMs: result.elapsedMs,
        ttfbMs: result.ttfbMs,
        account: session.record.lastAccount,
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
        // Verify against /api/customer/balances before wiping the user's login cookie
        // so a transient upstream provider 401 does not falsely log the user out.
        const verifyRes = await fetchZrouterAccount(session.record.apiKey, 3500).catch(() => null);
        const keyConfirmedInvalid =
          verifyRes && !verifyRes.ok && 'status' in verifyRes && verifyRes.status === 401;
        if (!keyConfirmedInvalid) {
          return {
            ok: false,
            status: 502,
            error: `Upstream model ${candidate.id} menolak otorisasi sementara. Sesi login tetap aktif, silakan coba lagi.`,
          };
        }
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
      markZrouterModelForbidden(session.record.sessionId, candidate.id);
    }
    if (!fail.retryable || activeSignal?.aborted) {
      return { ok: false, status: fail.status, error: fail.error };
    }
  }

  return { ok: false, status: lastError.status, error: lastError.error };
}
