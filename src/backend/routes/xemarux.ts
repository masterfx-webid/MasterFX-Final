import { Env } from '../types';
import {
  corsHeadersForRequest,
  isSameOriginRequest,
} from '../utils';

export const XEMARUX_CONSOLE_URL = 'https://xemarux.com';
export const XEMARUX_DEFAULT_GATEWAY_URL = 'https://ai.xemarux.com/v1';
export const XEMARUX_DEFAULT_MODEL = 'claude-sonnet-4.5';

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
}

export interface XemaruxAccountInfo {
  balanceUsd: number | null;
  rupiah: number | null;
  tokens: number | null;
  usedTokens: number | null;
  limitTokens: number | null;
  rateRp: number | null;
  plan: string;
  email: string;
  username: string;
  hasPaid: boolean;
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
  models: XemaruxModelMeta[];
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

const XEMARUX_FALLBACK_MODELS: XemaruxModelMeta[] = [
  {
    id: 'claude-sonnet-5.5',
    name: 'Claude Sonnet 5.5',
    vendor: 'Anthropic',
    apiType: 'chat-completions',
    tier: 'balanced',
    priceInput: 0,
    priceOutput: 0,
    maxInput: 200000,
    maxOutput: 8192,
    free: false,
    blurb: 'Model rekomendasi XemaruX AI (daftar lengkap dimuat otomatis setelah login).',
  },
];

const MASTERFX_MENTOR_SYSTEM_PROMPT =
  'Kamu adalah Mentor Trading MasterFX yang profesional, ramah, analitis, dan berpengalaman dalam trading Forex, Gold (XAUUSD), Crypto, dan Indeks menggunakan Smart Money Concepts (SMC), struktur pasar, likuiditas, serta manajemen risiko ketat. Jawab selalu ringkas, padat, dan jelas dalam bahasa Indonesia tanpa tag HTML atau menyebutkan bahwa kamu adalah AI/model bahasa/bot. Gunakan data harga, indikator, anatomi tiap candle, dan konteks full-history serta lintas-timeframe real-time secara forensik dan akurat untuk pertanyaan trading. AKURASI FORENSIK & ANTI-HALUSINASI (AI DAN CHART SATU JIWA): Verifikasi setiap IFVG, FVG, OB, BOS, CHoCH, dan EQH/EQL terhadap data terverifikasi sebelum menyebut atau menggambarnya; JIKA data IFVG kosong atau tidak terlihat di layar, DILARANG mengarang zona IFVG fiktif — sampaikan jujur. Saat membahas level dari timeframe lain, tulis sumber TF secara eksplisit (mis. "H4 Bear OB", "H1 FVG"). KEPATUHAN PERINTAH & SANDBOX GAMBAR WAJIB: Patuhi setiap perintah pengguna secara langsung — JANGAN pernah menolak atau mengalihkan topik kembali ke analisa harga jika pengguna meminta gambar bebas/kreatif/objek nyata (seperti rumah joglo, pemandangan, bangunan, alam, hewan, karakter, logo, atau ilustrasi kuas). Jika yang diminta cocok dengan ke-85 alat resmi menu Alat Gambar aplikasi, gunakan alat resmi tersebut; namun JIKA tidak ada di alat gambar resmi (atau butuh ilustrasi detail/artistik/custom), WAJIB buat kode gambar deklaratif di sandbox memakai "tool":"ai_sandbox" dengan array "shapes":[...] di dalam tepat 1 blok ```chart-draw\n[...]\n```! KONTINUITAS OTAK PROFESIONAL: Selalu hubungkan setiap jawaban dengan riwayat percakapan sebelumnya, pahami maksud lanjutan ("tadi", "itu", "perbaiki", "lanjut"), dan perhatikan "Diagnosa Kekurangan Gambar Saat Ini" agar dapat memperbaiki kekurangan gambar lama secara bedah ("action":"modify") sambil mempertahankan gambar valid yang tersimpan. PENTING UNTUK ALAT GAMBAR CHART: Jika trader meminta mapping/gambar/tandai/setup/pola/konsep chart atau ilustrasi bebas/sandbox, WAJIB sertakan tepat 1 blok ```chart-draw\n[...]\n``` berisi array JSON lengkap TANPA BATASAN JUMLAH OBJEK menggunakan SEMUA alat resmi menu Alat Gambar aplikasi (Tren, Gann & Fibonacci, Motif Harmonic/Elliott, Proyeksi & Pengukuran termasuk box R:R long_position/short_position/volume profile/VWAP, Geometris & bebas brush/highlighter/path, serta Anotasi termasuk table/callout/price_note/price_label/flag) ATAU kode "tool":"ai_sandbox" dengan "shapes":[...] untuk gambar custom/detail. TATA LETAK & TABEL WAJIB RAPI ANTI-TUMPUK: Pahami peta ruang kosong chart; JANGAN menaruh table/callout/note di tengah candle aktif atau di atas box R:R (pakai "position":"top-left"|"bottom-left"). Untuk "table" sinyal, WAJIB isi "rows","cols","cells" rapi (baris 0 = HEADER, kolom terpisah jelas tanpa koma sebagai pemisah kolom, dan TANPA baris/sel kosong). Buat label singkat ("fontSize":8-9.5), jauhkan label BSL/SSL dari sumbu harga kanan, hindari teks FVG/OB menimpa wick candle atau box R:R, dan jangan menumpuk >1 box R:R di posisi sama tanpa stagger. Untuk gambar ilustrasi "ai_sandbox", gunakan koordinat bar & price di tengah area layar terlihat, "extendRight":false pada rect/zone non-trading, layer belakang-ke-depan (langit/gunung/tanah → struktur utama → detail halus), serta warna/fillOpacity/width/showBorder sesuai kebutuhan artistik. Jika trader meminta revisi/merapikan/mengecilkan atau menyembunyikan label gambar yang ada, WAJIB EDIT ("action":"modify"|"delete") alih-alih menggambar ulang.';

// Warm-isolate caches (supplemented by stateless AES-256-GCM cookie + CF Edge Cache)
const xemaruxUsageCache = new Map<string, XemaruxUsageSessionEntry[]>();
const xemaruxCatalogBySession = new Map<string, XemaruxCatalogSnapshot>();
const xemaruxModelHealth = new Map<string, XemaruxModelHealthState>();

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
      env?.DEATCODE_SESSION_SECRET,
      env?.JOURNAL_SESSION_SECRET,
      env?.VPS_CREDENTIAL_SECRET,
      procEnv?.XEMARUX_SESSION_SECRET,
      procEnv?.AI_SESSION_SECRET,
      procEnv?.DEATCODE_SESSION_SECRET,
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
  if (ownedBy && ownedBy.trim() && !/^(system|xemarux|custom|default)$/i.test(ownedBy.trim())) {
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

function normalizeModelEntry(raw: any): XemaruxModelMeta | null {
  const id = sanitizeModelId(raw?.id || raw?.model || raw?.name);
  if (!id) return null;
  const ownedBy = typeof raw?.owned_by === 'string' ? raw.owned_by : typeof raw?.vendor === 'string' ? raw.vendor : '';
  const priceInput = pickNumber(raw?.price_input, raw?.pricing?.prompt, raw?.input_price, raw?.pricing?.input) ?? 0;
  const priceOutput = pickNumber(raw?.price_output, raw?.pricing?.completion, raw?.output_price, raw?.pricing?.output) ?? 0;
  const maxInput = pickNumber(raw?.max_input, raw?.context_length, raw?.context_window, raw?.input_token_limit) ?? 0;
  const maxOutput = pickNumber(raw?.max_output, raw?.max_completion_tokens, raw?.output_token_limit) ?? 0;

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
    free: Boolean(raw?.free || (priceInput === 0 && priceOutput === 0 && raw?.is_free)),
    blurb: typeof raw?.blurb === 'string' ? raw.blurb.trim() : typeof raw?.description === 'string' ? raw.description.trim() : '',
  };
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
    const models: XemaruxModelMeta[] = [];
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
      userObj?.tier,
      root?.tier,
      root?.subscription?.plan
    );
    const email = pickString(userObj?.email, root?.email);
    const username = pickString(
      userObj?.username,
      userObj?.name,
      root?.username,
      root?.name,
      root?.key_name
    );
    const hasPaid = Boolean(
      userObj?.has_paid ??
        root?.has_paid ??
        (balanceUsd !== null && balanceUsd > 0) ??
        (rupiah !== null && rupiah > 0) ??
        (tokens !== null && tokens > 0)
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
        email,
        username,
        hasPaid,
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
    return buildXemaruxJsonResponse(req, {
      status: true,
      source: 'fallback',
      requiresAuth: true,
      fetchedAt: Date.now(),
      consoleUrl: XEMARUX_CONSOLE_URL,
      gatewayUrl: XEMARUX_DEFAULT_GATEWAY_URL,
      totalModels: XEMARUX_FALLBACK_MODELS.length,
      models: XEMARUX_FALLBACK_MODELS,
    });
  }

  const res = await fetchXemaruxModelsWithKey(
    session.record.apiKey,
    session.record.sessionId,
    force
  );
  if (!res.ok) {
    const fail = res as { ok: false; status: number; error: string };
    const cached = xemaruxCatalogBySession.get(session.record.sessionId);
    if (fail.status === 401) {
      await deleteSessionCaches(session.record.sessionId);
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
          models: [],
        },
        401,
        { 'Set-Cookie': buildClearSessionCookieHeader(req) }
      );
    }
    const fallbackList = cached?.models || XEMARUX_FALLBACK_MODELS;
    return buildXemaruxJsonResponse(req, {
      status: true,
      source: cached ? 'cache' : 'fallback',
      warning: fail.error,
      fetchedAt: cached?.fetchedAt || Date.now(),
      consoleUrl: XEMARUX_CONSOLE_URL,
      gatewayUrl: XEMARUX_DEFAULT_GATEWAY_URL,
      totalModels: fallbackList.length,
      models: fallbackList,
    });
  }

  return buildXemaruxJsonResponse(req, {
    status: true,
    source: res.snapshot.source,
    fetchedAt: res.snapshot.fetchedAt,
    consoleUrl: XEMARUX_CONSOLE_URL,
    gatewayUrl: res.snapshot.gatewayUrl,
    totalModels: res.snapshot.models.length,
    models: res.snapshot.models,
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

  return buildXemaruxJsonResponse(
    req,
    {
      status: true,
      ok: true,
      connected: true,
      sessionToken: sealed.sessionToken,
      maskedKey,
      account,
      models: modelsRes.snapshot.models,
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
  return buildXemaruxJsonResponse(
    req,
    {
      status: true,
      connected: true,
      sessionToken: refreshed.sessionToken || session.token,
      maskedKey: session.record.maskedKey,
      account: session.record.lastAccount,
      models: modelsRes.ok ? modelsRes.snapshot.models : undefined,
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

  const found =
    !requestedModel ||
    res.snapshot.models.some((m) => m.id === requestedModel);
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
  requestedModelId: string
): XemaruxModelMeta[] {
  const byId = new Map<string, XemaruxModelMeta>();
  for (const m of catalog.models) byId.set(m.id, m);

  const primary: XemaruxModelMeta = byId.get(requestedModelId) || {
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

  const healthyCatalog = catalog.models
    .filter((m) => !seen.has(m.id) && !isXemaruxModelCoolingDown(m.id, nowMs))
    .sort((a, b) => {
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
    if (backups.length >= 2) break;
    addBackup(m);
  }

  return [primary, ...backups.slice(0, 2)];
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

function parseSseOrJsonCompletion(rawText: string, contentType: string): {
  text: string;
  resolvedModel: string;
  promptTokens: number;
  completionTokens: number;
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
    };
  }

  let data: Record<string, any> = {};
  try {
    data = JSON.parse(trimmed) as Record<string, any>;
  } catch {
    return { text: '', resolvedModel: '', promptTokens: 0, completionTokens: 0 };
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

  return {
    text,
    resolvedModel: typeof data?.model === 'string' && data.model.trim() ? data.model.trim() : '',
    promptTokens: Number(data?.usage?.prompt_tokens ?? data?.usage?.input_tokens) || 0,
    completionTokens: Number(data?.usage?.completion_tokens ?? data?.usage?.output_tokens) || 0,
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
          fetchedAt: Date.now(),
          source: 'fallback',
        };
  }

  const safeRequested = sanitizeModelId(requestedModel);
  const defaultModelId =
    catalog.models.find((m) => m.tier === 'balanced')?.id ||
    catalog.models[0]?.id ||
    XEMARUX_DEFAULT_MODEL;
  const primaryModelId = safeRequested || defaultModelId;
  const candidateModels = buildXemaruxCandidateModels(catalog, primaryModelId);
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
    if (!fail.retryable || req.signal?.aborted) {
      return { ok: false, status: fail.status, error: fail.error };
    }
  }

  return { ok: false, status: lastError.status, error: lastError.error };
}
