import { Env } from '../types';
import {
  corsHeadersForRequest,
  isSameOriginRequest,
} from '../utils';

export const DEATCODE_CONSOLE_URL = 'https://console.deatcode.com';
export const DEATCODE_MODELS_API_URL = `${DEATCODE_CONSOLE_URL}/api/models`;
export const DEATCODE_TOKSCALE_API_URL = `${DEATCODE_CONSOLE_URL}/api/usage/tokscale`;
export const DEATCODE_DEFAULT_GATEWAY_URL = 'https://copilot.api-github.com/v1';
export const DEATCODE_DEFAULT_RATE_RP = 1000;
/**
 * Official Deatcode console formula (verified from console.deatcode.com):
 * 1 juta token = Rp3.300, rupiah = balance_usd * rate_rp
 * => tokens = balance_usd * (rate_rp / 3300 * 1_000_000) (~303,030.30 tokens/USD at rate_rp=1000)
 */
export const DEATCODE_RUPIAH_PER_MILLION_TOKENS = 3300;
export const DEATCODE_TOKENS_PER_USD =
  (DEATCODE_DEFAULT_RATE_RP / DEATCODE_RUPIAH_PER_MILLION_TOKENS) * 1_000_000;

export function calcDeatcodeTokensFromUsd(
  balanceUsd: number,
  rateRp = DEATCODE_DEFAULT_RATE_RP
): number {
  const safeRate =
    Number.isFinite(rateRp) && rateRp > 0 ? rateRp : DEATCODE_DEFAULT_RATE_RP;
  return (
    Math.max(0, Number(balanceUsd) || 0) *
    ((safeRate / DEATCODE_RUPIAH_PER_MILLION_TOKENS) * 1_000_000)
  );
}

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

export interface DeatcodeTokscaleRow {
  model: string;
  resolved: string;
  requests: number;
  prompt_tokens: number;
  completion_tokens: number;
  cost_usd: number;
}

interface DeatcodeTokscaleSessionEntry {
  dateKey: string;
  model: string;
  resolved: string;
  promptTokens: number;
  completionTokens: number;
  costUsd: number;
}

interface DeatcodeCatalogSnapshot {
  gatewayUrl: string;
  billingMode: string;
  rateRp: number;
  models: DeatcodeModelMeta[];
  fetchedAt: number;
  source: 'live' | 'cache' | 'fallback';
}

interface DeatcodeSessionPayload {
  /** Session ID used strictly for cache scoping (not a secret key). */
  s: string;
  /** Raw Deatcode API key — encrypted at rest via AES-256-GCM. */
  k: string;
  /** Masked display key (safe to expose to UI). */
  m: string;
  /** Creation epoch ms. */
  t: number;
  /** Last active epoch ms. */
  u: number;
  /** Last known balance snapshot. */
  b: DeatcodeBalanceInfo | null;
}

interface DeatcodeSessionRecord {
  sessionId: string;
  apiKey: string;
  maskedKey: string;
  createdAt: number;
  lastUsedAt: number;
  lastBalance: DeatcodeBalanceInfo | null;
  tokscaleLogs: DeatcodeTokscaleSessionEntry[];
}

interface DeatcodeModelHealthState {
  latencyMs: number;
  failCount: number;
  cooldownUntil: number;
  lastSuccessAt: number;
}

const DEATCODE_COOKIE_NAME = 'mfx_dc_session';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days sliding
const SESSION_TTL_MS = SESSION_MAX_AGE_SECONDS * 1000;
const CATALOG_TTL_MS = 5 * 60 * 1000;
const TOKEN_PREFIX = 'dc1.';
const ALLOWED_GATEWAY_HOSTS = new Set<string>([
  'copilot.api-github.com',
  'deatcode.com',
  'console.deatcode.com',
  'api.deatcode.com',
]);
const DEATCODE_BACKUP_PREFERRED_IDS = [
  'claude-sonnet-4.6',
  'claude-sonnet-4.5',
  'gpt-4o-mini',
  'gpt-4.1-mini',
  'gemini-2.5-flash',
  'claude-haiku-4.5',
];

const MASTERFX_MENTOR_SYSTEM_PROMPT =
  'Kamu adalah Mentor Trading MasterFX yang profesional, ramah, analitis, dan berpengalaman dalam trading Forex, Gold (XAUUSD), Crypto, dan Indeks menggunakan Smart Money Concepts (SMC), struktur pasar, likuiditas, serta manajemen risiko ketat. Jawab selalu ringkas, padat, dan jelas dalam bahasa Indonesia tanpa tag HTML atau menyebutkan bahwa kamu adalah AI/model bahasa/bot. Gunakan data harga, indikator, anatomi tiap candle, dan konteks full-history serta lintas-timeframe real-time secara forensik dan akurat untuk pertanyaan trading. AKURASI FORENSIK & ANTI-HALUSINASI (AI DAN CHART SATU JIWA): Verifikasi setiap IFVG, FVG, OB, BOS, CHoCH, dan EQH/EQL terhadap data terverifikasi sebelum menyebut atau menggambarnya; JIKA data IFVG kosong atau tidak terlihat di layar, DILARANG mengarang zona IFVG fiktif — sampaikan jujur. Saat membahas level dari timeframe lain, tulis sumber TF secara eksplisit (mis. "H4 Bear OB", "H1 FVG"). KEPATUHAN PERINTAH & SANDBOX GAMBAR WAJIB: Patuhi setiap perintah pengguna secara langsung — JANGAN pernah menolak atau mengalihkan topik kembali ke analisa harga jika pengguna meminta gambar bebas/kreatif/objek nyata (seperti rumah joglo, pemandangan, bangunan, alam, hewan, karakter, logo, atau ilustrasi kuas). Jika yang diminta cocok dengan ke-85 alat resmi menu Alat Gambar aplikasi, gunakan alat resmi tersebut; namun JIKA tidak ada di alat gambar resmi (atau butuh ilustrasi detail/artistik/custom), WAJIB buat kode gambar deklaratif di sandbox memakai "tool":"ai_sandbox" dengan array "shapes":[...] di dalam tepat 1 blok ```chart-draw\n[...]\n```! KONTINUITAS OTAK PROFESIONAL: Selalu hubungkan setiap jawaban dengan riwayat percakapan sebelumnya, pahami maksud lanjutan ("tadi", "itu", "perbaiki", "lanjut"), dan perhatikan "Diagnosa Kekurangan Gambar Saat Ini" agar dapat memperbaiki kekurangan gambar lama secara bedah ("action":"modify") sambil mempertahankan gambar valid yang tersimpan. PENTING UNTUK ALAT GAMBAR CHART: Jika trader meminta mapping/gambar/tandai/setup/pola/konsep chart atau ilustrasi bebas/sandbox, WAJIB sertakan tepat 1 blok ```chart-draw\n[...]\n``` berisi array JSON lengkap TANPA BATASAN JUMLAH OBJEK menggunakan SEMUA alat resmi menu Alat Gambar aplikasi (Tren, Gann & Fibonacci, Motif Harmonic/Elliott, Proyeksi & Pengukuran termasuk box R:R long_position/short_position/volume profile/VWAP, Geometris & bebas brush/highlighter/path, serta Anotasi termasuk table/callout/price_note/price_label/flag) ATAU kode "tool":"ai_sandbox" dengan "shapes":[...] untuk gambar custom/detail. TATA LETAK & TABEL WAJIB RAPI ANTI-TUMPUK: Pahami peta ruang kosong chart; JANGAN menaruh table/callout/note di tengah candle aktif atau di atas box R:R (pakai "position":"top-left"|"bottom-left"). Untuk "table" sinyal, WAJIB isi "rows","cols","cells" rapi (baris 0 = HEADER, kolom terpisah jelas tanpa koma sebagai pemisah kolom, dan TANPA baris/sel kosong). Buat label singkat ("fontSize":8-9.5), jauhkan label BSL/SSL dari sumbu harga kanan, hindari teks FVG/OB menimpa wick candle atau box R:R, dan jangan menumpuk >1 box R:R di posisi sama tanpa stagger. Untuk gambar ilustrasi "ai_sandbox", gunakan koordinat bar & price di tengah area layar terlihat, "extendRight":false pada rect/zone non-trading, layer belakang-ke-depan (langit/gunung/tanah → struktur utama → detail halus), serta warna/fillOpacity/width/showBorder sesuai kebutuhan artistik. Jika trader meminta revisi/merapikan/mengecilkan atau menyembunyikan label gambar yang ada, WAJIB EDIT ("action":"modify"|"delete") alih-alih menggambar ulang.';

// Warm-isolate caches (supplemented by stateless AES-256-GCM cookie + CF Edge Cache)
const deatcodeTokscaleCache = new Map<string, DeatcodeTokscaleSessionEntry[]>();
const deatcodeModelHealth = new Map<string, DeatcodeModelHealthState>();
let cachedCatalog: DeatcodeCatalogSnapshot | null = null;
let catalogInFlight: Promise<DeatcodeCatalogSnapshot> | null = null;

function isHttpsRequest(req: Request): boolean {
  const proto = (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  if (proto === 'http') return false;
  return req.url.toLowerCase().startsWith('https://');
}

function buildDeatcodeJsonResponse(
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

function buildDeatcodeErrorResponse(
  req: Request,
  message: string,
  status = 500,
  extraHeaders: Record<string, string> = {}
): Response {
  return buildDeatcodeJsonResponse(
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
  // Custom header requests cannot be forged cross-site without CORS approval
  const hasCustomHeader =
    Boolean(req.headers.get('x-requested-with')) ||
    Boolean(req.headers.get('x-deatcode-session')) ||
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

async function deriveDeatcodeCryptoKey(env?: Env): Promise<CryptoKey | null> {
  try {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle) return null;
    const procEnv = typeof process !== 'undefined' ? process.env : undefined;
    // Matches the repository's Cloudflare Workers session pattern (journal.ts)
    // so encrypted sessions survive Worker cold starts & cross-PoP routing.
    const entropy = [
      env?.DEATCODE_SESSION_SECRET,
      env?.AI_SESSION_SECRET,
      env?.JOURNAL_SESSION_SECRET,
      env?.VPS_CREDENTIAL_SECRET,
      procEnv?.DEATCODE_SESSION_SECRET,
      procEnv?.AI_SESSION_SECRET,
      procEnv?.JOURNAL_SESSION_SECRET,
      procEnv?.VPS_CREDENTIAL_SECRET,
      'mfx-deatcode-session-v1',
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

export async function sealDeatcodeSessionToken(
  payload: DeatcodeSessionPayload,
  env?: Env
): Promise<string | null> {
  const key = await deriveDeatcodeCryptoKey(env);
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

async function openDeatcodeSessionToken(
  token: string,
  env?: Env
): Promise<DeatcodeSessionPayload | null> {
  if (!token || !token.startsWith(TOKEN_PREFIX)) return null;
  const parts = token.slice(TOKEN_PREFIX.length).split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const key = await deriveDeatcodeCryptoKey(env);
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
    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as DeatcodeSessionPayload;
    if (!parsed || typeof parsed.k !== 'string' || parsed.k.trim().length < 8) {
      return null;
    }
    if (typeof parsed.u === 'number' && Date.now() - parsed.u > SESSION_TTL_MS) {
      return null;
    }
    return {
      s: typeof parsed.s === 'string' && parsed.s ? parsed.s : generateSessionId(),
      k: parsed.k.trim(),
      m: typeof parsed.m === 'string' && parsed.m ? parsed.m : maskDeatcodeKey(parsed.k),
      t: Number(parsed.t) || Date.now(),
      u: Number(parsed.u) || Date.now(),
      b: parsed.b && typeof parsed.b === 'object' ? parsed.b : null,
    };
  } catch {
    return null;
  }
}

function buildSessionCookieHeader(req: Request, token: string): string {
  const base = `${DEATCODE_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=${SESSION_MAX_AGE_SECONDS}`;
  if (isHttpsRequest(req)) {
    return `${base}; SameSite=None; Secure; Partitioned`;
  }
  return `${base}; SameSite=Lax`;
}

function buildClearSessionCookieHeader(req: Request): string {
  const base = `${DEATCODE_COOKIE_NAME}=; Path=/; HttpOnly; Max-Age=0`;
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
  const fromHeader = (req.headers.get('x-deatcode-session') || '').trim();
  if (fromHeader.startsWith(TOKEN_PREFIX)) candidates.push(fromHeader);

  const auth = (req.headers.get('authorization') || '').trim();
  if (auth.toLowerCase().startsWith('bearer ')) {
    const bearer = auth.slice(7).trim();
    if (bearer.startsWith(TOKEN_PREFIX)) candidates.push(bearer);
  }

  const fromCookie = parseCookieHeader(req.headers.get('cookie'), DEATCODE_COOKIE_NAME);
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

function getTokscaleCacheUrl(sessionId: string): string {
  return `https://edge-cache.masterfx.internal/deatcode/tokscale/${encodeURIComponent(sessionId)}`;
}

async function loadTokscaleLogs(
  sessionId: string,
  env?: Env
): Promise<DeatcodeTokscaleSessionEntry[]> {
  const warm = deatcodeTokscaleCache.get(sessionId);
  if (warm) return warm;

  const cache = getEdgeCache();
  if (!cache) return [];
  try {
    const match = await cache.match(new Request(getTokscaleCacheUrl(sessionId), { method: 'GET' }));
    if (!match) return [];
    const envJson = (await match.json().catch(() => null)) as { iv?: string; ct?: string } | null;
    if (!envJson?.iv || !envJson?.ct) return [];
    const key = await deriveDeatcodeCryptoKey(env);
    if (!key) return [];
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64UrlToBytes(envJson.iv) as BufferSource },
      key,
      base64UrlToBytes(envJson.ct) as BufferSource
    );
    const logs = JSON.parse(new TextDecoder().decode(decrypted));
    if (Array.isArray(logs)) {
      deatcodeTokscaleCache.set(sessionId, logs);
      return logs;
    }
  } catch {
    // ignore edge cache read errors
  }
  return [];
}

async function saveTokscaleLogs(
  sessionId: string,
  logs: DeatcodeTokscaleSessionEntry[],
  env?: Env
): Promise<void> {
  const trimmed = logs.slice(-500);
  deatcodeTokscaleCache.set(sessionId, trimmed);
  const cache = getEdgeCache();
  if (!cache) return;
  try {
    const key = await deriveDeatcodeCryptoKey(env);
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
      new Request(getTokscaleCacheUrl(sessionId), { method: 'GET' }),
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

async function deleteTokscaleLogs(sessionId: string): Promise<void> {
  deatcodeTokscaleCache.delete(sessionId);
  const cache = getEdgeCache();
  if (!cache) return;
  try {
    await cache.delete(new Request(getTokscaleCacheUrl(sessionId), { method: 'GET' }));
  } catch {
    // ignore
  }
}

async function resolveSessionFromRequest(
  req: Request,
  env?: Env,
  includeLogs = false
): Promise<{ token: string; record: DeatcodeSessionRecord } | null> {
  const candidates = extractRawSessionTokensFromRequest(req);
  for (const token of candidates) {
    const payload = await openDeatcodeSessionToken(token, env);
    if (payload) {
      const tokscaleLogs = includeLogs ? await loadTokscaleLogs(payload.s, env) : [];
      return {
        token,
        record: {
          sessionId: payload.s,
          apiKey: payload.k,
          maskedKey: payload.m,
          createdAt: payload.t,
          lastUsedAt: Date.now(),
          lastBalance: payload.b,
          tokscaleLogs,
        },
      };
    }
  }
  return null;
}

async function reSealSessionResponseHeaders(
  req: Request,
  record: DeatcodeSessionRecord,
  env?: Env
): Promise<{ sessionToken: string | null; setCookieHeader?: string }> {
  const sealed = await sealDeatcodeSessionToken(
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

export function maskDeatcodeKey(rawKey: string): string {
  const k = rawKey.trim();
  if (k.length <= 10) return '••••';
  const prefix = k.startsWith('dc_live_')
    ? 'dc_live_'
    : k.startsWith('dc_')
      ? k.slice(0, 6)
      : k.slice(0, 4);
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

function recordDeatcodeModelSuccess(modelId: string, latencyMs: number) {
  deatcodeModelHealth.set(modelId, {
    latencyMs: Math.max(1, latencyMs),
    failCount: 0,
    cooldownUntil: 0,
    lastSuccessAt: Date.now(),
  });
}

function recordDeatcodeModelFailure(modelId: string, cooldownMs = 60_000) {
  const prev = deatcodeModelHealth.get(modelId);
  const failCount = (prev?.failCount || 0) + 1;
  deatcodeModelHealth.set(modelId, {
    latencyMs: prev?.latencyMs || Number.POSITIVE_INFINITY,
    failCount,
    cooldownUntil: Date.now() + Math.min(cooldownMs * failCount, 5 * 60_000),
    lastSuccessAt: prev?.lastSuccessAt || 0,
  });
}

function isDeatcodeModelCoolingDown(modelId: string, nowMs = Date.now()): boolean {
  const state = deatcodeModelHealth.get(modelId);
  return Boolean(state && state.cooldownUntil > nowMs);
}

function isDegenerateDeatcodeResponse(text: string): boolean {
  const trimmed = (text || '').trim();
  if (trimmed.length < 4) return true;
  if (/^(?:ok|error|null|undefined|bad gateway|rate limit|quota exceeded)\.?$/i.test(trimmed)) {
    return true;
  }
  return false;
}

export async function fetchDeatcodeCatalog(
  forceRefresh = false
): Promise<DeatcodeCatalogSnapshot> {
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
        const billingMode =
          typeof data?.billing_mode === 'string' ? data.billing_mode : 'per_token';
        const rawModels = Array.isArray(data?.models) ? data.models : [];
        const models: DeatcodeModelMeta[] = rawModels
          .map((m: any) => {
            const id = sanitizeModelId(m?.id);
            if (!id) return null;
            return {
              id,
              name: typeof m?.name === 'string' && m.name.trim() ? m.name.trim() : id,
              vendor:
                typeof m?.vendor === 'string' && m.vendor.trim() ? m.vendor.trim() : 'AI',
              apiType:
                typeof m?.api_type === 'string' ? m.api_type : 'chat-completions',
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
 * Official console conversion (console.deatcode.com):
 *   rupiah = balance_usd * rate_rp
 *   tokens = balance_usd * (rate_rp / 3300 * 1_000_000)  (1 juta token = Rp3.300)
 */
export async function fetchDeatcodeBalance(
  apiKey: string,
  gatewayUrl?: string,
  rateRp = DEATCODE_DEFAULT_RATE_RP,
  timeoutMs = 9000
): Promise<
  | { ok: true; balance: DeatcodeBalanceInfo }
  | { ok: false; status: number; error: string }
> {
  const safeBase = validateGatewayUrl(gatewayUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const pickNumber = (...candidates: unknown[]): number | null => {
    for (const c of candidates) {
      const n = Number(c);
      if (Number.isFinite(n) && c !== null && c !== undefined && c !== '') {
        return n;
      }
    }
    return null;
  };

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
      return {
        ok: false,
        status: 401,
        error: 'API key Deatcode tidak valid atau sudah dicabut.',
      };
    }
    if (res.status === 403) {
      return {
        ok: false,
        status: 403,
        error: 'API key Deatcode tidak memiliki izin untuk mengecek saldo.',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: `Gagal memeriksa saldo Deatcode (HTTP ${res.status}).`,
      };
    }

    const data = (await res.json()) as Record<string, any>;
    const userObj = data?.user && typeof data.user === 'object' ? data.user : {};
    const kreditObj = data?.kredit && typeof data.kredit === 'object' ? data.kredit : {};

    let balanceUsd = Math.max(
      0,
      pickNumber(
        userObj.balance_usd,
        kreditObj.sisa_usd,
        data?.balance_usd,
        data?.sisa_usd,
        kreditObj.balance_usd,
        userObj.balance,
        data?.balance
      ) ?? 0
    );

    const apiRateRp = pickNumber(data?.rupiah_per_usd, data?.rate_rp);
    const safeRateRp =
      apiRateRp && apiRateRp > 0
        ? apiRateRp
        : Number.isFinite(rateRp) && rateRp > 0
          ? rateRp
          : DEATCODE_DEFAULT_RATE_RP;

    // Fallback: if gateway /kredit returns 0, double-check console /api/me with X-DeatCode-API-Key
    if (balanceUsd === 0) {
      try {
        const meCtrl = new AbortController();
        const meTimer = setTimeout(() => meCtrl.abort(), 5000);
        const meRes = await fetch(`${DEATCODE_CONSOLE_URL}/api/me`, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'X-DeatCode-API-Key': apiKey,
            Accept: 'application/json',
          },
          signal: meCtrl.signal,
        });
        clearTimeout(meTimer);
        if (meRes.ok) {
          const meData = (await meRes.json()) as Record<string, any>;
          const meUser =
            meData?.user && typeof meData.user === 'object' ? meData.user : meData;
          const meUsd = pickNumber(
            meUser?.balance_usd,
            meData?.balance_usd,
            meData?.kredit?.sisa_usd
          );
          if (meUsd !== null && meUsd > 0) {
            balanceUsd = meUsd;
          }
        }
      } catch {
        // Keep /kredit result if console /api/me is unavailable or rejects API key auth
      }
    }

    const rawPlan = typeof userObj?.plan === 'string' ? userObj.plan.trim() : '';
    const plan = /^free$/i.test(rawPlan) ? '' : rawPlan;
    const hasPaid = Boolean(userObj?.has_paid ?? data?.has_paid);
    const rupiah = Math.round(balanceUsd * safeRateRp);
    const tokens = Math.round(calcDeatcodeTokensFromUsd(balanceUsd, safeRateRp));

    return {
      ok: true,
      balance: {
        balanceUsd,
        rupiah,
        tokens,
        rateRp: safeRateRp,
        plan,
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
        error: 'Koneksi ke server Deatcode timeout. Coba lagi.',
      };
    }
    return {
      ok: false,
      status: 502,
      error: 'Tidak dapat terhubung ke server Deatcode.',
    };
  }
}

export async function handleDeatcodeModels(req: Request, url: URL): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const force = url.searchParams.get('refresh') === 'true';
  const catalog = await fetchDeatcodeCatalog(force);
  return buildDeatcodeJsonResponse(req, {
    status: true,
    source: catalog.source,
    fetchedAt: catalog.fetchedAt,
    consoleUrl: DEATCODE_CONSOLE_URL,
    gatewayUrl: catalog.gatewayUrl,
    billingMode: catalog.billingMode,
    rateRp: catalog.rateRp,
    tokensPerUsd: Math.round(
      (catalog.rateRp / DEATCODE_RUPIAH_PER_MILLION_TOKENS) * 1_000_000
    ),
    rupiahPerMillionTokens: DEATCODE_RUPIAH_PER_MILLION_TOKENS,
    totalModels: catalog.models.length,
    models: catalog.models,
  });
}

export async function handleDeatcodeLogin(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  if (!isCsrfSafeMutation(req)) {
    return buildDeatcodeErrorResponse(req, 'Permintaan lintas origin ditolak.', 403);
  }
  let apiKey = '';
  try {
    const body = (await req.json()) as Record<string, any>;
    apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
  } catch {
    return buildDeatcodeErrorResponse(req, 'Payload login Deatcode tidak valid.', 400);
  }

  if (!apiKey || apiKey.length < 8 || apiKey.length > 256 || /\s/.test(apiKey)) {
    return buildDeatcodeErrorResponse(req, 'Format API key Deatcode tidak valid.', 400);
  }

  const catalog = await fetchDeatcodeCatalog(false);
  const balRes = await fetchDeatcodeBalance(apiKey, catalog.gatewayUrl, catalog.rateRp);
  if (!balRes.ok) {
    const fail = balRes as { ok: false; status: number; error: string };
    return buildDeatcodeErrorResponse(req, fail.error, fail.status);
  }

  const previous = await resolveSessionFromRequest(req, env, false);
  if (previous) {
    await deleteTokscaleLogs(previous.record.sessionId);
  }

  const now = Date.now();
  const maskedKey = maskDeatcodeKey(apiKey);
  const record: DeatcodeSessionRecord = {
    sessionId: generateSessionId(),
    apiKey,
    maskedKey,
    createdAt: now,
    lastUsedAt: now,
    lastBalance: balRes.balance,
    tokscaleLogs: [],
  };

  const sealed = await reSealSessionResponseHeaders(req, record, env);
  if (!sealed.sessionToken) {
    return buildDeatcodeErrorResponse(
      req,
      'Gagal mengenkripsi sesi Deatcode pada server.',
      500
    );
  }

  const extraHeaders: Record<string, string> = {};
  if (sealed.setCookieHeader) {
    extraHeaders['Set-Cookie'] = sealed.setCookieHeader;
  }

  return buildDeatcodeJsonResponse(
    req,
    {
      status: true,
      ok: true,
      connected: true,
      sessionToken: sealed.sessionToken,
      maskedKey,
      balance: balRes.balance,
      consoleUrl: DEATCODE_CONSOLE_URL,
      gatewayUrl: catalog.gatewayUrl,
    },
    200,
    extraHeaders
  );
}

export async function handleDeatcodeStatus(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const session = await resolveSessionFromRequest(req, env, false);
  if (!session) {
    return buildDeatcodeJsonResponse(req, {
      status: true,
      connected: false,
      reason: 'no_session',
      maskedKey: null,
      balance: null,
      consoleUrl: DEATCODE_CONSOLE_URL,
    });
  }

  const catalog = await fetchDeatcodeCatalog(false);
  const balRes = await fetchDeatcodeBalance(
    session.record.apiKey,
    catalog.gatewayUrl,
    catalog.rateRp
  );
  if (!balRes.ok) {
    const fail = balRes as { ok: false; status: number; error: string };
    // Only disconnect on explicit 401 (invalid/revoked API key).
    // Keep session alive across 403/429/5xx/network timeouts!
    if (fail.status === 401) {
      await deleteTokscaleLogs(session.record.sessionId);
      return buildDeatcodeJsonResponse(
        req,
        {
          status: false,
          connected: false,
          reason: 'invalid_key',
          error: fail.error,
          message: fail.error,
          consoleUrl: DEATCODE_CONSOLE_URL,
        },
        401,
        { 'Set-Cookie': buildClearSessionCookieHeader(req) }
      );
    }
    const kept = await reSealSessionResponseHeaders(req, session.record, env);
    return buildDeatcodeJsonResponse(
      req,
      {
        status: true,
        connected: true,
        sessionToken: kept.sessionToken || session.token,
        maskedKey: session.record.maskedKey,
        balance: session.record.lastBalance,
        warning: fail.error,
        consoleUrl: DEATCODE_CONSOLE_URL,
      },
      200,
      kept.setCookieHeader ? { 'Set-Cookie': kept.setCookieHeader } : {}
    );
  }

  session.record.lastBalance = balRes.balance;
  const refreshed = await reSealSessionResponseHeaders(req, session.record, env);
  return buildDeatcodeJsonResponse(
    req,
    {
      status: true,
      connected: true,
      sessionToken: refreshed.sessionToken || session.token,
      maskedKey: session.record.maskedKey,
      balance: balRes.balance,
      consoleUrl: DEATCODE_CONSOLE_URL,
    },
    200,
    refreshed.setCookieHeader ? { 'Set-Cookie': refreshed.setCookieHeader } : {}
  );
}

export async function handleDeatcodeLogout(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  if (!isCsrfSafeMutation(req)) {
    return buildDeatcodeErrorResponse(req, 'Permintaan lintas origin ditolak.', 403);
  }
  const session = await resolveSessionFromRequest(req, env, false);
  if (session) {
    await deleteTokscaleLogs(session.record.sessionId);
  }
  return buildDeatcodeJsonResponse(
    req,
    { status: true, ok: true, connected: false },
    200,
    { 'Set-Cookie': buildClearSessionCookieHeader(req) }
  );
}

export async function handleDeatcodeCheckModel(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  if (!isCsrfSafeMutation(req)) {
    return buildDeatcodeErrorResponse(req, 'Permintaan lintas origin ditolak.', 403);
  }
  const session = await resolveSessionFromRequest(req, env, false);
  if (!session) {
    return buildDeatcodeErrorResponse(
      req,
      'Silakan login dengan API key Deatcode terlebih dahulu.',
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
    if (ok) {
      recordDeatcodeModelSuccess(targetModel, latencyMs);
    }
    return buildDeatcodeJsonResponse(req, {
      status: ok,
      ok,
      model: targetModel,
      latencyMs,
      message: ok ? 'Online' : 'Offline',
    });
  } catch {
    clearTimeout(timer);
    return buildDeatcodeJsonResponse(req, {
      status: false,
      ok: false,
      model: targetModel,
      latencyMs: Math.max(1, Date.now() - startedAt),
      message: 'Offline',
    });
  }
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

function aggregateSessionTokscale(
  logs: DeatcodeTokscaleSessionEntry[],
  since: string,
  until: string
): DeatcodeTokscaleRow[] {
  const grouped = new Map<string, DeatcodeTokscaleRow>();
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
  return Array.from(grouped.values()).sort((a, b) => b.cost_usd - a.cost_usd);
}

/**
 * Proxies Deatcode's Tokscale usage report endpoint:
 *   GET https://console.deatcode.com/api/usage/tokscale?since=YYYY-MM-DD&until=YYYY-MM-DD
 * Falls back cleanly to real per-session usage stored in memory / Cloudflare Edge Cache.
 */
export async function handleDeatcodeTokscale(
  req: Request,
  url: URL,
  env?: Env
): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const session = await resolveSessionFromRequest(req, env, true);
  if (!session) {
    return buildDeatcodeErrorResponse(
      req,
      'Silakan login dengan API key Deatcode terlebih dahulu.',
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

  const catalog = await fetchDeatcodeCatalog(false);
  const rateRp = catalog.rateRp || DEATCODE_DEFAULT_RATE_RP;
  const tokensPerUsd = (rateRp / DEATCODE_RUPIAH_PER_MILLION_TOKENS) * 1_000_000;

  let rows: DeatcodeTokscaleRow[] = [];
  let source: 'live' | 'session' = 'session';
  let note: string | null = null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const res = await fetch(
      `${DEATCODE_TOKSCALE_API_URL}?since=${encodeURIComponent(safeSince)}&until=${encodeURIComponent(safeUntil)}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${session.record.apiKey}`,
          'X-DeatCode-API-Key': session.record.apiKey,
          Accept: 'application/json',
        },
        signal: controller.signal,
      }
    );
    clearTimeout(timer);

    if (res.ok) {
      const data = (await res.json()) as Record<string, any>;
      const rawRows = Array.isArray(data?.rows) ? data.rows : [];
      rows = rawRows.map((r: any) => ({
        model: String(r?.model || ''),
        resolved: String(r?.resolved || ''),
        requests: Math.max(0, Number(r?.requests) || 0),
        prompt_tokens: Math.max(0, Number(r?.prompt_tokens) || 0),
        completion_tokens: Math.max(0, Number(r?.completion_tokens) || 0),
        cost_usd: Math.max(0, Number(r?.cost_usd) || 0),
      }));
      source = 'live';
    } else if (res.status === 401 || res.status === 403) {
      rows = aggregateSessionTokscale(session.record.tokscaleLogs, safeSince, safeUntil);
      source = 'session';
      note =
        'Menampilkan pemakaian Tokscale sesi aktif ini. Riwayat historis lengkap dapat dilihat di console.deatcode.com.';
    } else {
      rows = aggregateSessionTokscale(session.record.tokscaleLogs, safeSince, safeUntil);
      source = 'session';
      note = `Laporan server Deatcode sementara tidak tersedia (HTTP ${res.status}). Menampilkan pemakaian sesi aktif.`;
    }
  } catch {
    rows = aggregateSessionTokscale(session.record.tokscaleLogs, safeSince, safeUntil);
    source = 'session';
    note =
      'Tidak dapat memuat riwayat penuh dari console.deatcode.com. Menampilkan pemakaian sesi aktif.';
  }

  const totals = rows.reduce(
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

  return buildDeatcodeJsonResponse(req, {
    status: true,
    source,
    note,
    since: safeSince,
    until: safeUntil,
    rateRp,
    tokensPerUsd: Math.round(tokensPerUsd),
    rows,
    totals: {
      ...totals,
      saldo_tokens: Math.round(calcDeatcodeTokensFromUsd(totals.cost_usd, rateRp)),
    },
    checkedAt: Date.now(),
  });
}

function buildDeatcodeCandidateModels(
  catalog: DeatcodeCatalogSnapshot,
  requestedModelId: string
): DeatcodeModelMeta[] {
  const byId = new Map<string, DeatcodeModelMeta>();
  for (const m of catalog.models) byId.set(m.id, m);

  const primary: DeatcodeModelMeta = byId.get(requestedModelId) || {
    id: requestedModelId,
    name: requestedModelId,
    vendor: 'Deatcode',
    apiType: 'chat-completions',
    tier: 'balanced',
    priceInput: 0,
    priceOutput: 0,
    maxInput: 0,
    maxOutput: 0,
    free: false,
    blurb: '',
  };

  const backups: DeatcodeModelMeta[] = [];
  const seen = new Set<string>([primary.id]);

  // Prefer reliable, low-latency fast/balanced backup models from the live catalog
  const nowMs = Date.now();
  const addBackup = (m?: DeatcodeModelMeta) => {
    if (!m || seen.has(m.id)) return;
    if (isDeatcodeModelCoolingDown(m.id, nowMs)) return;
    seen.add(m.id);
    backups.push(m);
  };

  for (const id of DEATCODE_BACKUP_PREFERRED_IDS) {
    addBackup(byId.get(id));
  }

  const healthyCatalog = catalog.models
    .filter((m) => !seen.has(m.id) && !isDeatcodeModelCoolingDown(m.id, nowMs))
    .sort((a, b) => {
      const latA = deatcodeModelHealth.get(a.id)?.latencyMs ?? Number.POSITIVE_INFINITY;
      const latB = deatcodeModelHealth.get(b.id)?.latencyMs ?? Number.POSITIVE_INFINITY;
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

async function callDeatcodeCompletionOnce(params: {
  gatewayUrl: string;
  apiKey: string;
  model: DeatcodeModelMeta;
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

  const attempt = async (useSystemRole: boolean) => {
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
    };
    if (useSystemRole && !isReasoningModel) {
      body.temperature = 0.45;
    }

    try {
      const res = await fetch(`${gatewayUrl}/chat/completions`, {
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

  let out = await attempt(!isReasoningModel);
  if ('res' in out && out.res.status === 400 && !isReasoningModel) {
    // Some gateway models reject system role or temperature — retry cleanly with plain user message
    out = await attempt(false);
  }

  if ('err' in out) {
    const isAbort = out.err?.name === 'AbortError';
    if (parentSignal?.aborted) {
      return { ok: false, status: 499, error: 'Permintaan dibatalkan oleh klien.' };
    }
    recordDeatcodeModelFailure(model.id, 30_000);
    return {
      ok: false,
      status: isAbort ? 504 : 502,
      error: isAbort
        ? 'Permintaan ke Deatcode timeout. Silakan coba lagi.'
        : 'Koneksi ke server Deatcode gagal.',
      retryable: true,
    };
  }

  const { res } = out;
  if (res.status === 401) {
    return {
      ok: false,
      status: 401,
      error: 'API key Deatcode tidak valid atau sudah dicabut. Silakan login ulang di Pengaturan AI.',
      fatalAuthOrBilling: true,
    };
  }
  if (res.status === 402) {
    return {
      ok: false,
      status: 402,
      error: 'Saldo / token Deatcode tidak mencukupi. Silakan top up di console.deatcode.com.',
      fatalAuthOrBilling: true,
    };
  }
  if (res.status === 403) {
    recordDeatcodeModelFailure(model.id, 120_000);
    return {
      ok: false,
      status: 403,
      error: 'Akses model Deatcode ditolak untuk API key ini.',
      retryable: true,
    };
  }
  if (res.status === 404 || res.status === 429 || res.status >= 500) {
    recordDeatcodeModelFailure(model.id, res.status === 429 ? 45_000 : 90_000);
    return {
      ok: false,
      status: res.status >= 500 ? 502 : res.status,
      error:
        res.status === 404
          ? `Model Deatcode "${model.id}" tidak tersedia.`
          : res.status === 429
            ? 'Batas permintaan Deatcode tercapai sementara. Coba lagi sebentar.'
            : `Server Deatcode gagal merespons (HTTP ${res.status}).`,
      retryable: true,
    };
  }
  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      error: `Server Deatcode gagal merespons (HTTP ${res.status}).`,
      retryable: false,
    };
  }

  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  const rawContent = data?.choices?.[0]?.message?.content;
  const text =
    typeof rawContent === 'string'
      ? rawContent.trim()
      : Array.isArray(rawContent)
        ? rawContent
            .map((part: any) =>
              typeof part === 'string'
                ? part
                : typeof part?.text === 'string'
                  ? part.text
                  : ''
            )
            .join('')
            .trim()
        : '';

  if (!text || isDegenerateDeatcodeResponse(text)) {
    recordDeatcodeModelFailure(model.id, 45_000);
    return {
      ok: false,
      status: 502,
      error: 'Respons dari Deatcode kosong atau terlalu singkat. Coba model lain.',
      retryable: true,
    };
  }

  const elapsedMs = Math.max(1, Date.now() - startedAt);
  recordDeatcodeModelSuccess(model.id, elapsedMs);

  return {
    ok: true,
    text,
    resolvedModel:
      typeof data?.model === 'string' && data.model.trim() ? data.model.trim() : model.id,
    promptTokens: Number(data?.usage?.prompt_tokens) || 0,
    completionTokens: Number(data?.usage?.completion_tokens) || 0,
    elapsedMs,
  };
}

export async function generateWithDeatcode(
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
      balance: DeatcodeBalanceInfo | null;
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
      error: 'Belum login Deatcode. Silakan masukkan API key Deatcode di Pengaturan AI.',
    };
  }

  const catalog = await fetchDeatcodeCatalog(false);
  const safeRequested = sanitizeModelId(requestedModel);
  const defaultModelId =
    catalog.models.find((m) => m.tier === 'balanced')?.id ||
    catalog.models[0]?.id ||
    'claude-sonnet-4.6';
  const primaryModelId = safeRequested || defaultModelId;
  const candidateModels = buildDeatcodeCandidateModels(catalog, primaryModelId);
  const systemPrompt = (options.systemPrompt || MASTERFX_MENTOR_SYSTEM_PROMPT).trim();

  let lastError: { status: number; error: string } = {
    status: 502,
    error: 'Server Deatcode gagal merespons. Silakan coba lagi.',
  };

  const totalDeadlineMs = 42_000;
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
    const perAttemptBudget = i === 0 ? 22_000 : 14_000;
    const result = await callDeatcodeCompletionOnce({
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

      if (result.promptTokens > 0 || result.completionTokens > 0) {
        session.record.tokscaleLogs.push({
          dateKey: toDateKeyUtc(new Date()),
          model: candidate.id,
          resolved: result.resolvedModel,
          promptTokens: result.promptTokens,
          completionTokens: result.completionTokens,
          costUsd,
        });
        await saveTokscaleLogs(
          session.record.sessionId,
          session.record.tokscaleLogs,
          options.env
        );
      }

      // Keep post-completion balance refresh tight so text & chart drawings return promptly
      const balRes = await fetchDeatcodeBalance(
        session.record.apiKey,
        catalog.gatewayUrl,
        catalog.rateRp,
        2500
      );
      if (balRes.ok) {
        session.record.lastBalance = balRes.balance;
      }

      const refreshed = await reSealSessionResponseHeaders(req, session.record, options.env);

      return {
        ok: true,
        text: result.text,
        model: candidate.id,
        modelName: candidate.name || candidate.id,
        ...(candidate.id !== primaryModelId ? { fallbackFrom: primaryModelId } : {}),
        elapsedMs: result.elapsedMs,
        balance: balRes.ok ? balRes.balance : session.record.lastBalance,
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
        await deleteTokscaleLogs(session.record.sessionId);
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
