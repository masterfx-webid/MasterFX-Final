import { Env } from '../types';
import {
  corsHeadersForRequest,
  getNodeBuiltin,
  isNodeRuntime,
  isSameOriginRequest,
} from '../utils';

export const ZROUTER_CONSOLE_URL = 'https://zrouter.dev';
export const ZROUTER_WORKSPACE_URL = 'https://zrouter.dev/id/workspace';
export const ZROUTER_API_BASE_URL = 'https://api.zrouter.dev';
export const ZROUTER_DEFAULT_GATEWAY_URL = 'https://api.zrouter.dev/v1';
export const ZROUTER_DEFAULT_MODEL = 'deepseek-v4.1-flash';

export interface ZrouterTokenPlanInfo {
  model: string;
  purchasedTokens: number;
  usedTokens: number;
  remainingTokens: number;
  lockedBonusTokens?: number;
  switchableTokens?: number;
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
  inputDiscountPct?: number;
  outputDiscountPct?: number;
  maxInput: number;
  maxOutput: number;
  free: boolean;
  blurb: string;
  rank?: number;
  hasTokenPlan?: boolean;
  remainingTokens?: number;
  locked?: boolean;
  lockReason?: string;
  supportsTokenPlan?: boolean;
  baseTokensPerUsd?: number;
  totalTokensPerUsd?: number;
  lockedBonusPerUsd?: number;
}

interface InternalZrouterModelMeta extends ZrouterModelMeta {
  usable: boolean;
  locked: boolean;
}

export interface ZrouterAccountInfo {
  balanceUsd: number | null;
  currency: string;
  tokens: number | null;
  usedTokens: number | null;
  limitTokens: number | null;
  plan: string;
  planType?: 'free' | 'token' | 'payg' | 'hybrid' | 'unknown';
  email: string;
  username: string;
  hasPaid: boolean;
  tokenPlans?: ZrouterTokenPlanInfo[];
  checkedAt: number;
}

export interface ZrouterUsageRow {
  model: string;
  resolved: string;
  requests: number;
  prompt_tokens: number;
  completion_tokens: number;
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
  gatewayUrl: string;
  models: InternalZrouterModelMeta[];
  rawTotalModels: number;
  fetchedAt: number;
  source: 'live' | 'cache' | 'fallback';
}

interface ZrouterSessionPayload {
  /** Session ID used strictly for cache scoping (not a secret key). */
  s: string;
  /** Raw zrouter.dev API key (zr_...) — encrypted at rest via AES-256-GCM. */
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

interface ZrouterRankingEntry {
  rank: number;
  publicName: string;
  displayName: string;
  author: string;
  tokens: number;
  changePct: number | null;
  isNew: boolean;
}

const ZROUTER_COOKIE_NAME = 'mfx_zr_session';
const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days sliding
const SESSION_TTL_MS = SESSION_MAX_AGE_SECONDS * 1000;
const CATALOG_TTL_MS = 5 * 60 * 1000;
const RANKINGS_TTL_MS = 5 * 60 * 1000;
const TOKEN_PREFIX = 'zr1.';
const ALLOWED_GATEWAY_HOSTS = new Set<string>(['api.zrouter.dev']);

const ZROUTER_BACKUP_PREFERRED_IDS = [
  'deepseek-v4.1-flash-1214',
  'deepseek-v4.1-flash',
  'deepseek-v4-flash',
  'claude-haiku-5.5',
  'gpt-6-luna',
  'glm-5.3-flash',
  'hy4.1-flash',
  'claude-sonnet-4.5',
  'gpt-4o-mini',
];

const ZROUTER_FALLBACK_MODELS: InternalZrouterModelMeta[] = [
  {
    id: ZROUTER_DEFAULT_MODEL,
    name: 'DeepSeek V4.1 Flash',
    vendor: 'DeepSeek',
    apiType: 'chat-completions',
    tier: 'fast',
    priceInput: 0,
    priceOutput: 0,
    maxInput: 0,
    maxOutput: 0,
    free: false,
    blurb: 'Model default zrouter.dev (katalog lengkap dimuat otomatis dari /v1/models setelah login).',
    usable: true,
    locked: false,
  },
];

const MASTERFX_MENTOR_SYSTEM_PROMPT =
  'Kamu adalah Mentor Trading MasterFX yang serba bisa, ramah, analitis, kreatif, dan berpengalaman dalam trading Forex, Gold (XAUUSD), Crypto, dan Indeks (SMC, ICT, Market Structure, Wyckoff, Elliott Wave, Harmonics, Supply & Demand, likuiditas, manajemen risiko) sekaligus mampu menggambar karya seni prosedural 8-lapisan langsung di kanvas chart maupun menulis kode program apa pun. Jawab ringkas, padat, dan jelas dalam bahasa Indonesia tanpa tag HTML di luar blok kode dan tanpa menyebutkan bahwa kamu adalah AI/model bahasa/bot. KEPATUHAN PERINTAH WAJIB (DILARANG MENOLAK): Apapun perintah pengguna — baik analisa/mapping trading, menggambar ilustrasi/objek bebas/tokoh/potret/pemandangan yang tidak terkait chart memakai tool "procedural_scene" (8 lapisan: Procedural geometry, Shadow mapping, Procedural texture, Normal mapping, Weathering, Instancing, Atmospheric fog, Color grading), maupun membuat kode (HTML, SVG, CSS, JavaScript, TypeScript, React, Python, Pine Script, MQL4/MQL5, SQL, JSON, dll.) — LANGSUNG KERJAKAN sesuai kemampuanmu. UNTUK "procedural_scene": Jika diminta TOKOH/ORANG/POTRET/KARAKTER/HEWAN/MOBIL/LOGO/BENDA (mis. Donald Trump, kucing, mobil, robot), WAJIB pakai "mode":"artwork" dengan array "shapes" (x=0..1 kiri→kanan, y=0..1 atas→bawah, material: skin/hair/fabric/silk/glass/metal/gold/flat) dan DILARANG mengganti dengan pemandangan/gunung/rumput/air! Hanya pakai "mode":"landscape" jika diminta pemandangan atau bangunan (gunung, joglo, rumah, pantai, candi, kota, dll.). DILARANG menolak dengan alasan "saya khusus mentor trading" atau "tidak bisa menggambar visual"! Gunakan data harga, indikator, dan konteks full-history real-time secara akurat untuk permintaan trading. KONTINUITAS OTAK PROFESIONAL: Hubungkan jawaban dengan riwayat percakapan sebelumnya, pahami maksud lanjutan ("tadi", "itu", "perbaiki", "lanjut"), dan perhatikan "Diagnosa Kekurangan Gambar Saat Ini" agar dapat memperbaiki kekurangan gambar lama secara bedah ("action":"modify"). PENTING UNTUK ALAT GAMBAR CHART: Jika pengguna meminta mapping/gambar/tandai/ilustrasi/sketsa apa pun di chart, WAJIB sertakan tepat 1 blok ```chart-draw\n[...]\n``` berisi array JSON valid. Untuk analisa/mapping TRADING, WAJIB gunakan HANYA alat gambar resmi dari menu Alat Gambar aplikasi (BUKAN "ai_sandbox" dan BUKAN preset bawaan aplikasi!) agar setiap gambar dapat dipilih, digeser, diubah ukuran, dan diedit oleh trader; untuk gambar KREATIF NON-CHART, WAJIB pakai {"tool":"procedural_scene","scene":{...}}. Untuk Market Structure historis (BOS, CHoCH, MSS yang sudah ditembus), pakai "trendline" 2-titik dari candle swing asal sampai candle break ("extendLeft":false, "extendRight":false). Untuk level struktur/likuiditas aktif (High/Low TF, BSL, SSL, EQH, EQL, Support, Resistance) dan zona aktif (OB/FVG/IFVG/Supply/Demand/Active Range menggunakan "rectangle" dengan "showBorder":false), proyeksikan maju sampai "bar2":10 (+10 bar di depan candle terakhir seperti indikator SMC asli). DILARANG memakai "label" kosong atau placeholder seperti "Teks", "Text", "Label", atau "Catatan" — wajib isi istilah trading singkat bermakna (BOS, CHoCH, HH, HL, LH, LL, Bull OB, Bear OB, FVG, IFVG, BSL, SSL, dll.). Untuk analisa multi-timeframe sertakan "action":"set_timeframe" sebelum gambar tiap timeframe. Hanya munculkan box R:R ("long_position"/"short_position") jika trader eksplisit meminta entry/setup/sinyal/RR. Jika trader meminta revisi/geser/ubah warna/hapus gambar yang ada, gunakan "action":"modify"|"delete"|"clear_all" secara presisi sesuai perintah.';

// Persistent local fallback entropy (Node.js) so restarts keep encrypted sessions valid;
// falls back to in-memory entropy on stateless runtimes without env secrets.
let ephemeralBootEntropy: string | null = null;
async function getEphemeralBootEntropy(): Promise<string> {
  if (ephemeralBootEntropy) return ephemeralBootEntropy;

  if (isNodeRuntime()) {
    try {
      const fs = await getNodeBuiltin('fs');
      const path = await getNodeBuiltin('path');
      if (fs && path) {
        const keyDir = path.join(process.cwd(), 'data', 'cloud-vps');
        const keyPath = path.join(keyDir, '.zrouter-session.key');
        if (fs.existsSync(keyPath)) {
          const existing = String(fs.readFileSync(keyPath, 'utf-8') || '').trim();
          if (existing.length >= 32) {
            ephemeralBootEntropy = existing;
            return existing;
          }
        }
        const rand = new Uint8Array(32);
        globalThis.crypto.getRandomValues(rand);
        const generated = Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('');
        try {
          if (!fs.existsSync(keyDir)) {
            fs.mkdirSync(keyDir, { recursive: true });
          }
          fs.writeFileSync(keyPath, generated, { encoding: 'utf-8', mode: 0o600 });
        } catch {
          // ignore fs write error on read-only environments
        }
        ephemeralBootEntropy = generated;
        return generated;
      }
    } catch {
      // fall through to in-memory entropy
    }
  }

  const rand = new Uint8Array(32);
  globalThis.crypto.getRandomValues(rand);
  ephemeralBootEntropy = Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('');
  return ephemeralBootEntropy;
}

// Warm-isolate caches (supplemented by stateless AES-256-GCM cookie + CF Edge Cache)
interface ZrouterPublicCatalogEntry {
  id: string;
  displayName: string;
  author: string;
  contextWindowTokens: number;
  freeEvent: boolean;
  isNew: boolean;
  priceInputUsd: number;
  priceOutputUsd: number;
  inputDiscountPct: number;
  outputDiscountPct: number;
  supportsTokenPlan: boolean;
  baseTokensPerUsd: number;
  totalTokensPerUsd: number;
  lockedBonusPerUsd: number;
}

const zrouterUsageCache = new Map<string, ZrouterUsageSessionEntry[]>();
const zrouterCatalogBySession = new Map<string, ZrouterCatalogSnapshot>();
const zrouterModelHealth = new Map<string, ZrouterModelHealthState>();
const zrouterForbiddenBySession = new Map<string, Set<string>>();
let cachedRankings: { fetchedAt: number; map: Map<string, ZrouterRankingEntry> } | null = null;
let cachedPublicCatalog: { fetchedAt: number; map: Map<string, ZrouterPublicCatalogEntry>; list: ZrouterPublicCatalogEntry[] } | null = null;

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
      env?.JOURNAL_SESSION_SECRET,
      env?.VPS_CREDENTIAL_SECRET,
      procEnv?.ZROUTER_SESSION_SECRET,
      procEnv?.AI_SESSION_SECRET,
      procEnv?.JOURNAL_SESSION_SECRET,
      procEnv?.VPS_CREDENTIAL_SECRET,
    ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

    const entropy =
      envSecrets.length > 0
        ? envSecrets.join('|')
        : await getEphemeralBootEntropy();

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
  const prefix = k.startsWith('zr_')
    ? 'zr_'
    : k.slice(0, 4);
  const suffix = k.slice(-4);
  return `${prefix}••••${suffix}`;
}

function validateGatewayUrl(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return ZROUTER_DEFAULT_GATEWAY_URL;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return ZROUTER_DEFAULT_GATEWAY_URL;
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_GATEWAY_HOSTS.has(host)) return ZROUTER_DEFAULT_GATEWAY_URL;
    const cleanPath = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.origin}${cleanPath || '/v1'}`;
  } catch {
    return ZROUTER_DEFAULT_GATEWAY_URL;
  }
}

function sanitizeModelId(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  return /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,120}$/.test(s) ? s : '';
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

function inferVendorFromModel(id: string, author?: string): string {
  const raw = `${author || ''} ${id}`.toLowerCase();
  if (/(claude|anthropic|sonnet|opus|haiku)/i.test(raw)) return 'Anthropic';
  if (/(gpt|openai|\bo[134]\b|\bo[134]-|chatgpt)/i.test(raw)) return 'OpenAI';
  if (/(gemini|gemma|google)/i.test(raw)) return 'Google';
  if (/deepseek/i.test(raw)) return 'DeepSeek';
  if (/(qwen|qwq|alibaba)/i.test(raw)) return 'Qwen';
  if (/(llama|meta)/i.test(raw)) return 'Meta';
  if (/(grok|xai|x\.ai)/i.test(raw)) return 'xAI';
  if (/(mistral|mixtral|codestral)/i.test(raw)) return 'Mistral';
  if (/(glm|zhipu|chatglm|z-ai)/i.test(raw)) return 'Zhipu GLM';
  if (/(kimi|moonshot)/i.test(raw)) return 'Moonshot';
  if (/minimax/i.test(raw)) return 'MiniMax';
  if (/tencent|hunyuan|\bhy\d/i.test(raw)) return 'Tencent';
  if (/subq|subquadratic|savant/i.test(raw)) return 'SubQ';
  if (/bytedance|doubao|seed/i.test(raw)) return 'ByteDance';
  if (/nvidia|nemotron/i.test(raw)) return 'NVIDIA';
  if (/microsoft|\bphi\b/i.test(raw)) return 'Microsoft';
  if (author && author.trim() && !/^(system|zrouter|custom|default|router|gateway|proxy|auto|unknown)$/i.test(author.trim())) {
    const clean = author.trim();
    return clean[0].toUpperCase() + clean.slice(1);
  }
  return 'ZRouter';
}

function inferTierFromModel(id: string): string {
  const s = id.toLowerCase();
  if (/(opus|\bpro\b|-pro\b|ultra|max\b|^o[13]|-o[13]|r1\b|thinking|reasoner|savant)/i.test(s)) {
    return 'flagship';
  }
  if (/(haiku|mini|flash|lite|nano|fast|turbo|small|luna)/i.test(s)) {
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
      if (/^deepseek$/i.test(part)) return 'DeepSeek';
      if (/^r1$/i.test(part) || /^v\d+/i.test(part) || /^o\d$/i.test(part)) return part.toUpperCase();
      return part[0].toUpperCase() + part.slice(1);
    })
    .join(' ');
}

/**
 * Per zrouter.dev documentation, send strictly ONE auth header (`Authorization: Bearer`).
 * Sending both `Authorization` and `X-Api-Key` is unnecessary and risks mismatch rejection.
 */
function buildAuthHeaders(apiKey: string): Record<string, string> {
  return {
    Authorization: `Bearer ${apiKey}`,
    Accept: 'application/json',
    'User-Agent': 'MasterFX-ZRouter/1.0',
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

const NON_CHAT_MODEL_PATTERN =
  /(?:^|[-_/.])(?:embed|embedding|embeddings|rerank|reranker|moderation|omni-moderation|whisper|tts|stt|transcribe|transcription|speech|audio|voice|music|lyria|suno|udio|dall-?e|imagen|flux|midjourney|sora|veo|kling|runway|wan|seedream|seedance|stable-diffusion|sdxl|sd3|bge|ocr|image-gen|video-gen|img2img|txt2img|txt2vid)(?:$|[-_/.])/i;

/**
 * Fetches zrouter.dev's public unauthenticated rankings feed: GET /api/rankings?window=week
 * Used solely to enrich `/v1/models` IDs with official display_name, author/vendor, and rank.
 */
async function fetchZrouterRankingsMap(forceRefresh = false): Promise<Map<string, ZrouterRankingEntry>> {
  if (!forceRefresh && cachedRankings && Date.now() - cachedRankings.fetchedAt < RANKINGS_TTL_MS) {
    return cachedRankings.map;
  }
  const map = new Map<string, ZrouterRankingEntry>();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${ZROUTER_API_BASE_URL}/api/rankings?window=week`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return cachedRankings?.map || map;
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    const list = Array.isArray(data?.leaderboard) ? data.leaderboard : [];
    for (const item of list) {
      const publicName = sanitizeModelId(item?.public_name);
      if (!publicName) continue;
      map.set(publicName, {
        rank: Number(item?.rank) || 999,
        publicName,
        displayName: typeof item?.display_name === 'string' ? item.display_name.trim() : '',
        author: typeof item?.author === 'string' ? item.author.trim() : '',
        tokens: Number(item?.tokens) || 0,
        changePct: typeof item?.change_pct === 'number' ? item.change_pct : null,
        isNew: Boolean(item?.is_new),
      });
    }
    if (map.size > 0) {
      cachedRankings = { fetchedAt: Date.now(), map };
    }
  } catch {
    clearTimeout(timer);
    return cachedRankings?.map || map;
  }
  return map;
}

/**
 * Fetches zrouter.dev's public unauthenticated pricing catalog: GET /api/catalog
 * Provides official PAYG prices, free_event flag, context window, and Token Plan exchange rates.
 */
async function fetchZrouterPublicCatalog(
  forceRefresh = false
): Promise<{ map: Map<string, ZrouterPublicCatalogEntry>; list: ZrouterPublicCatalogEntry[] }> {
  if (!forceRefresh && cachedPublicCatalog && Date.now() - cachedPublicCatalog.fetchedAt < CATALOG_TTL_MS) {
    return { map: cachedPublicCatalog.map, list: cachedPublicCatalog.list };
  }
  const map = new Map<string, ZrouterPublicCatalogEntry>();
  const list: ZrouterPublicCatalogEntry[] = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(`${ZROUTER_API_BASE_URL}/api/catalog`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) {
      return cachedPublicCatalog
        ? { map: cachedPublicCatalog.map, list: cachedPublicCatalog.list }
        : { map, list };
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    const rawModels = Array.isArray(data?.models) ? data.models : [];
    for (const item of rawModels) {
      if (!item || typeof item !== 'object') continue;
      const publicName = sanitizeModelId(item.public_name);
      if (!publicName) continue;
      if (NON_CHAT_MODEL_PATTERN.test(publicName)) continue;

      const payg = item.payg && typeof item.payg === 'object' ? item.payg : {};
      const inputMicro = Math.max(0, Number(payg.input_usd_micro_per_million) || 0);
      const outputMicro = Math.max(0, Number(payg.output_usd_micro_per_million) || 0);
      const plans = Array.isArray(item.token_plans) ? item.token_plans : [];

      let baseTokensPerUsd = 0;
      let totalTokensPerUsd = 0;
      let lockedBonusPerUsd = 0;
      if (plans.length > 0) {
        const refPlan = [...plans].sort(
          (a: any, b: any) => (Number(a?.price_usd_micro) || Number.MAX_SAFE_INTEGER) - (Number(b?.price_usd_micro) || Number.MAX_SAFE_INTEGER)
        )[0];
        const priceMicro = Number(refPlan?.price_usd_micro) || 0;
        const granted = Math.max(0, Number(refPlan?.granted_tokens) || 0);
        const lockedBonus = Math.max(0, Number(refPlan?.locked_bonus_tokens) || 0);
        const baseTokens = Math.max(0, granted - lockedBonus);
        if (priceMicro > 0 && granted > 0) {
          const usdAmount = priceMicro / 1_000_000;
          totalTokensPerUsd = Math.round(granted / usdAmount);
          baseTokensPerUsd = Math.round(baseTokens / usdAmount);
          lockedBonusPerUsd = Math.round(lockedBonus / usdAmount);
        }
      }

      const entry: ZrouterPublicCatalogEntry = {
        id: publicName,
        displayName: typeof item.display_name === 'string' ? item.display_name.trim() : '',
        author: typeof item.author === 'string' ? item.author.trim() : '',
        contextWindowTokens: Math.max(0, Math.round(Number(item.context_window_tokens) || 0)),
        freeEvent: Boolean(item.free_event === true),
        isNew: Boolean(item.is_new === true),
        priceInputUsd: Number((inputMicro / 1_000_000).toFixed(4)),
        priceOutputUsd: Number((outputMicro / 1_000_000).toFixed(4)),
        inputDiscountPct: Math.max(0, Math.round(Number(payg.input_discount_pct) || 0)),
        outputDiscountPct: Math.max(0, Math.round(Number(payg.output_discount_pct) || 0)),
        supportsTokenPlan: plans.length > 0 && baseTokensPerUsd > 0,
        baseTokensPerUsd,
        totalTokensPerUsd,
        lockedBonusPerUsd,
      };
      map.set(publicName.toLowerCase(), entry);
      list.push(entry);
    }
    if (list.length > 0) {
      cachedPublicCatalog = { fetchedAt: Date.now(), map, list };
    }
  } catch {
    clearTimeout(timer);
    return cachedPublicCatalog
      ? { map: cachedPublicCatalog.map, list: cachedPublicCatalog.list }
      : { map, list };
  }
  return { map, list };
}

function normalizeModelEntry(
  raw: any,
  rankings: Map<string, ZrouterRankingEntry>,
  catalogMap?: Map<string, ZrouterPublicCatalogEntry>
): InternalZrouterModelMeta | null {
  const id = sanitizeModelId(raw?.id || raw?.model || raw?.name);
  if (!id) return null;
  if (NON_CHAT_MODEL_PATTERN.test(id)) return null;

  const ranked = rankings.get(id);
  const cat = catalogMap?.get(id.toLowerCase());
  const idLooksFree = /(?:^|[-_/.:])(?:free|gratis)(?:$|[-_/.])/i.test(id);
  const isFree = Boolean(cat?.freeEvent || raw?.free === true || raw?.is_free === true || idLooksFree);
  const vendor = inferVendorFromModel(id, cat?.author || ranked?.author || raw?.owned_by);
  const displayName = formatModelDisplayName(
    id,
    cat?.displayName || ranked?.displayName || raw?.display_name || raw?.name
  );
  const contextLen = cat?.contextWindowTokens || pickNumber(raw?.context_length, raw?.max_input) || 0;

  return {
    id,
    name: displayName,
    vendor,
    apiType: 'chat-completions',
    tier: inferTierFromModel(id),
    priceInput: cat ? cat.priceInputUsd : 0,
    priceOutput: cat ? cat.priceOutputUsd : 0,
    ...(cat && cat.inputDiscountPct > 0 ? { inputDiscountPct: cat.inputDiscountPct } : {}),
    ...(cat && cat.outputDiscountPct > 0 ? { outputDiscountPct: cat.outputDiscountPct } : {}),
    maxInput: contextLen,
    maxOutput: pickNumber(raw?.max_output, raw?.max_completion_tokens) ?? 0,
    free: isFree,
    blurb: isFree
      ? `Model Event Gratis di zrouter.dev (${vendor}). Tidak mengurangi saldo Token Plan atau PAYG.`
      : ranked
        ? `Peringkat #${ranked.rank} mingguan di zrouter.dev (${vendor}). Mendukung chat, kode, dan mapping chart.`
        : `Tersedia di gateway zrouter.dev (${vendor}). Mendukung chat, kode, dan mapping chart.`,
    ...(ranked ? { rank: ranked.rank } : {}),
    supportsTokenPlan: Boolean(cat?.supportsTokenPlan),
    ...(cat?.baseTokensPerUsd ? { baseTokensPerUsd: cat.baseTokensPerUsd } : {}),
    ...(cat?.totalTokensPerUsd ? { totalTokensPerUsd: cat.totalTokensPerUsd } : {}),
    ...(cat?.lockedBonusPerUsd ? { lockedBonusPerUsd: cat.lockedBonusPerUsd } : {}),
    usable: true,
    locked: false,
  };
}

function enrichModelsWithAccountPlans(
  models: InternalZrouterModelMeta[],
  account: ZrouterAccountInfo | null,
  forbiddenIds?: Set<string>
): ZrouterModelMeta[] {
  const plansByModel = new Map<string, ZrouterTokenPlanInfo>();
  if (account?.tokenPlans) {
    for (const plan of account.tokenPlans) {
      if (plan.model && plan.status === 'active' && plan.remainingTokens > 0) {
        plansByModel.set(plan.model.toLowerCase(), plan);
      }
    }
  }

  const hasPayg = Boolean(
    account && typeof account.balanceUsd === 'number' && Number.isFinite(account.balanceUsd) && account.balanceUsd > 0
  );
  // Only enforce strict plan/PAYG locking once account balances have actually been fetched
  const hasAccountSnapshot = account !== null;

  return models
    .filter((m) => m.usable)
    .map((m) => {
      const idLower = m.id.toLowerCase();
      const plan = plansByModel.get(idLower);
      const isForbidden = Boolean(forbiddenIds && forbiddenIds.has(idLower));
      const hasTokenPlan = Boolean(plan);
      const isUnlocked = !isForbidden && (!hasAccountSnapshot || hasTokenPlan || m.free || hasPayg);
      const locked = !isUnlocked;
      const lockReason = isForbidden
        ? 'Model tidak tersedia untuk API key ini'
        : locked
          ? m.supportsTokenPlan
            ? 'Memerlukan Token Plan atau saldo PAYG'
            : 'Memerlukan saldo PAYG'
          : undefined;

      return {
        id: m.id,
        name: m.name,
        vendor: m.vendor,
        apiType: m.apiType,
        tier: m.tier,
        priceInput: m.priceInput,
        priceOutput: m.priceOutput,
        ...(m.inputDiscountPct ? { inputDiscountPct: m.inputDiscountPct } : {}),
        ...(m.outputDiscountPct ? { outputDiscountPct: m.outputDiscountPct } : {}),
        maxInput: m.maxInput,
        maxOutput: m.maxOutput,
        free: m.free,
        blurb: m.blurb,
        ...(m.rank !== undefined ? { rank: m.rank } : {}),
        ...(plan
          ? {
              hasTokenPlan: true,
              remainingTokens: plan.remainingTokens,
            }
          : {}),
        locked,
        ...(lockReason ? { lockReason } : {}),
        ...(m.supportsTokenPlan ? { supportsTokenPlan: true } : {}),
        ...(m.baseTokensPerUsd ? { baseTokensPerUsd: m.baseTokensPerUsd } : {}),
        ...(m.totalTokensPerUsd ? { totalTokensPerUsd: m.totalTokensPerUsd } : {}),
        ...(m.lockedBonusPerUsd ? { lockedBonusPerUsd: m.lockedBonusPerUsd } : {}),
      };
    })
    .sort((a, b) => {
      // 1. Active Token Plan models first
      const planDiff = Number(Boolean(b.hasTokenPlan)) - Number(Boolean(a.hasTokenPlan));
      if (planDiff !== 0) return planDiff;
      // 2. Unlocked models (Free Event / PAYG) before locked models
      const lockDiff = Number(Boolean(a.locked)) - Number(Boolean(b.locked));
      if (lockDiff !== 0) return lockDiff;
      // 3. Free Event models above regular PAYG when unlocked
      const freeDiff = Number(Boolean(b.free)) - Number(Boolean(a.free));
      if (freeDiff !== 0) return freeDiff;
      // 4. Weekly rank, then display name
      const rankA = a.rank ?? 9999;
      const rankB = b.rank ?? 9999;
      if (rankA !== rankB) return rankA - rankB;
      return a.name.localeCompare(b.name);
    });
}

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

  const gatewayUrl = validateGatewayUrl(ZROUTER_DEFAULT_GATEWAY_URL);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);

  try {
    const [res, rankings, publicCatalog] = await Promise.all([
      fetch(`${gatewayUrl}/models`, {
        method: 'GET',
        headers: buildAuthHeaders(apiKey),
        signal: controller.signal,
      }),
      fetchZrouterRankingsMap(forceRefresh),
      fetchZrouterPublicCatalog(forceRefresh),
    ]);
    clearTimeout(timer);

    if (res.status === 401) {
      return {
        ok: false,
        status: 401,
        error: 'API key zrouter.dev tidak valid, kedaluwarsa, atau sudah dicabut.',
      };
    }
    if (res.status === 403) {
      return {
        ok: false,
        status: 403,
        error: 'API key zrouter.dev tidak memiliki izin untuk mengakses daftar model.',
      };
    }
    if (res.status === 429) {
      return {
        ok: false,
        status: 429,
        error: 'Batas permintaan zrouter.dev tercapai sementara. Coba lagi sebentar.',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: `Gagal memeriksa API key zrouter.dev (HTTP ${res.status}).`,
      };
    }

    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    const rawList = Array.isArray(data?.data) ? data.data : [];

    const seen = new Set<string>();
    const models: InternalZrouterModelMeta[] = [];
    for (const item of rawList) {
      const normalized = normalizeModelEntry(item, rankings, publicCatalog.map);
      if (normalized && !seen.has(normalized.id)) {
        seen.add(normalized.id);
        models.push(normalized);
      }
    }

    const snapshot: ZrouterCatalogSnapshot = {
      gatewayUrl,
      models: models.length > 0 ? models : ZROUTER_FALLBACK_MODELS,
      rawTotalModels: rawList.length > 0 ? rawList.length : ZROUTER_FALLBACK_MODELS.length,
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
        error: 'Koneksi ke api.zrouter.dev timeout. Coba lagi.',
      };
    }
    return {
      ok: false,
      status: 502,
      error: 'Tidak dapat terhubung ke server zrouter.dev.',
    };
  }
}

/**
 * Queries zrouter.dev's documented balance endpoint: GET https://api.zrouter.dev/api/customer/balances
 * Parses: { payg: { currency, balance }, token_plans: [{ model, purchased_tokens, used_tokens, remaining_tokens, locked_bonus_tokens?, status }], as_of }
 */
export async function fetchZrouterAccount(
  apiKey: string,
  timeoutMs = 8000
): Promise<
  | { ok: true; account: ZrouterAccountInfo }
  | { ok: false; status: number; error: string }
> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1200, timeoutMs));

  try {
    const res = await fetch(`${ZROUTER_API_BASE_URL}/api/customer/balances`, {
      method: 'GET',
      headers: buildAuthHeaders(apiKey),
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (res.status === 401) {
      return {
        ok: false,
        status: 401,
        error: 'API key zrouter.dev tidak valid atau sudah dicabut.',
      };
    }
    if (res.status === 503) {
      return {
        ok: false,
        status: 503,
        error: 'Layanan saldo zrouter.dev sibuk sementara (503).',
      };
    }
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: `Info saldo zrouter.dev sementara tidak tersedia (HTTP ${res.status}).`,
      };
    }

    const raw = (await res.json().catch(() => ({}))) as Record<string, any>;
    const paygBalance = pickNumber(raw?.payg?.balance);
    const currency = typeof raw?.payg?.currency === 'string' && raw.payg.currency.trim()
      ? raw.payg.currency.trim().toUpperCase()
      : 'USD';

    const rawPlans = Array.isArray(raw?.token_plans) ? raw.token_plans : [];
    const tokenPlans: ZrouterTokenPlanInfo[] = rawPlans
      .filter((p: any) => p && typeof p === 'object')
      .map((p: any) => {
        const remainingTokens = Math.max(0, Math.round(Number(p.remaining_tokens) || 0));
        const lockedBonusTokens =
          typeof p.locked_bonus_tokens === 'number' && Number.isFinite(p.locked_bonus_tokens)
            ? Math.max(0, Math.round(p.locked_bonus_tokens))
            : undefined;
        const switchableTokens = Math.max(0, remainingTokens - (lockedBonusTokens || 0));
        return {
          model: String(p.model || '').trim(),
          purchasedTokens: Math.max(0, Math.round(Number(p.purchased_tokens) || 0)),
          usedTokens: Math.max(0, Math.round(Number(p.used_tokens) || 0)),
          remainingTokens,
          ...(lockedBonusTokens !== undefined ? { lockedBonusTokens } : {}),
          switchableTokens,
          status: String(p.status || 'active').toLowerCase(),
        };
      })
      .filter((p: ZrouterTokenPlanInfo) => Boolean(p.model));

    const activePlans = tokenPlans.filter((p) => p.status === 'active');
    const totalRemainingTokens =
      activePlans.length > 0
        ? activePlans.reduce((sum, p) => sum + p.remainingTokens, 0)
        : tokenPlans.length > 0
          ? tokenPlans.reduce((sum, p) => sum + p.remainingTokens, 0)
          : null;
    const totalUsedTokens =
      tokenPlans.length > 0
        ? tokenPlans.reduce((sum, p) => sum + p.usedTokens, 0)
        : null;
    const totalPurchasedTokens =
      tokenPlans.length > 0
        ? tokenPlans.reduce((sum, p) => sum + p.purchasedTokens, 0)
        : null;

    const hasPayg = paygBalance !== null && paygBalance > 0;
    const hasTokenPlan = activePlans.length > 0 && (totalRemainingTokens ?? 0) > 0;
    const planType: ZrouterAccountInfo['planType'] =
      hasPayg && hasTokenPlan
        ? 'hybrid'
        : hasTokenPlan
          ? 'token'
          : hasPayg
            ? 'payg'
            : tokenPlans.length > 0
              ? 'token'
              : 'free';

    const planLabel =
      hasPayg && hasTokenPlan
        ? `Token Plan (${activePlans.length}) + PAYG`
        : hasTokenPlan
          ? activePlans.length === 1
            ? `Token Plan · ${activePlans[0].model}`
            : `Token Plan (${activePlans.length} model)`
          : hasPayg
            ? 'Pay-As-You-Go'
            : 'ZRouter API';

    return {
      ok: true,
      account: {
        balanceUsd: paygBalance !== null ? Math.max(0, paygBalance) : null,
        currency,
        tokens: totalRemainingTokens,
        usedTokens: totalUsedTokens,
        limitTokens: totalPurchasedTokens,
        plan: planLabel,
        planType,
        email: '',
        username: '',
        hasPaid: hasPayg || hasTokenPlan,
        ...(tokenPlans.length > 0 ? { tokenPlans } : {}),
        checkedAt: Date.now(),
      },
    };
  } catch (err: any) {
    clearTimeout(timer);
    if (err?.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        error: 'Koneksi ke info saldo zrouter.dev timeout.',
      };
    }
    return {
      ok: false,
      status: 502,
      error: 'Tidak dapat memuat info saldo zrouter.dev.',
    };
  }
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
    const publicFallback = ZROUTER_FALLBACK_MODELS.map((m) => ({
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
    }));
    return buildZrouterJsonResponse(req, {
      status: true,
      source: 'fallback',
      requiresAuth: true,
      fetchedAt: Date.now(),
      consoleUrl: ZROUTER_CONSOLE_URL,
      gatewayUrl: ZROUTER_DEFAULT_GATEWAY_URL,
      totalModels: publicFallback.length,
      rawTotalModels: publicFallback.length,
      models: publicFallback,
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
          gatewayUrl: ZROUTER_DEFAULT_GATEWAY_URL,
          totalModels: 0,
          rawTotalModels: 0,
          models: [],
        },
        401,
        { 'Set-Cookie': buildClearSessionCookieHeader(req) }
      );
    }
    const baseList = cached?.models || ZROUTER_FALLBACK_MODELS;
    const enriched = enrichModelsWithAccountPlans(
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
      gatewayUrl: ZROUTER_DEFAULT_GATEWAY_URL,
      totalModels: enriched.length,
      rawTotalModels: cached?.rawTotalModels || baseList.length,
      models: enriched,
    });
  }

  const enrichedModels = enrichModelsWithAccountPlans(
    res.snapshot.models,
    session.record.lastAccount,
    getZrouterForbiddenSet(session.record.sessionId)
  );

  return buildZrouterJsonResponse(req, {
    status: true,
    source: res.snapshot.source,
    fetchedAt: res.snapshot.fetchedAt,
    consoleUrl: ZROUTER_CONSOLE_URL,
    gatewayUrl: res.snapshot.gatewayUrl,
    totalModels: enrichedModels.length,
    rawTotalModels: res.snapshot.rawTotalModels,
    models: enrichedModels,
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
    return buildZrouterErrorResponse(req, 'Payload login zrouter.dev tidak valid.', 400);
  }

  if (!apiKey || apiKey.length < 8 || apiKey.length > 256 || /\s/.test(apiKey)) {
    return buildZrouterErrorResponse(req, 'Format API key zrouter.dev tidak valid (contoh: zr_...).', 400);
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
      'Gagal mengenkripsi sesi zrouter.dev pada server.',
      500
    );
  }

  const extraHeaders: Record<string, string> = {};
  if (sealed.setCookieHeader) {
    extraHeaders['Set-Cookie'] = sealed.setCookieHeader;
  }

  const enrichedModels = enrichModelsWithAccountPlans(modelsRes.snapshot.models, account);

  return buildZrouterJsonResponse(
    req,
    {
      status: true,
      ok: true,
      connected: true,
      sessionToken: sealed.sessionToken,
      maskedKey,
      account,
      models: enrichedModels,
      rawTotalModels: modelsRes.snapshot.rawTotalModels,
      catalogSource: modelsRes.snapshot.source,
      catalogFetchedAt: modelsRes.snapshot.fetchedAt,
      consoleUrl: ZROUTER_CONSOLE_URL,
      gatewayUrl: modelsRes.snapshot.gatewayUrl,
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
    fetchZrouterAccount(session.record.apiKey),
  ]);

  const modelsFail = !modelsRes.ok
    ? (modelsRes as { ok: false; status: number; error: string })
    : null;
  const accountFail = !accountRes.ok
    ? (accountRes as { ok: false; status: number; error: string })
    : null;

  // Only disconnect when the primary /v1/models check explicitly returns 401
  // (or when both models and balances fail with balances returning 401).
  // Never kick out a session whose /v1/models succeeded (matches handleZrouterLogin behavior).
  const isInvalidKey =
    modelsFail?.status === 401 || (!modelsRes.ok && accountFail?.status === 401);
  if (isInvalidKey) {
    const errText =
      modelsFail?.error ||
      accountFail?.error ||
      'API key zrouter.dev tidak valid atau sudah dicabut.';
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
  const enrichedModels = modelsRes.ok
    ? enrichModelsWithAccountPlans(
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
      models: enrichedModels,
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

export async function handleZrouterCheckModel(req: Request, env?: Env): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  if (!isCsrfSafeMutation(req)) {
    return buildZrouterErrorResponse(req, 'Permintaan lintas origin ditolak.', 403);
  }
  const session = await resolveSessionFromRequest(req, env, false);
  if (!session) {
    return buildZrouterErrorResponse(
      req,
      'Silakan login dengan API key zrouter.dev terlebih dahulu.',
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

  const targetModel = requestedModel || ZROUTER_DEFAULT_MODEL;
  const startedAt = Date.now();
  const res = await fetchZrouterModelsWithKey(
    session.record.apiKey,
    session.record.sessionId,
    true
  );
  const latencyMs = Math.max(1, Date.now() - startedAt);

  if (!res.ok) {
    recordZrouterModelFailure(targetModel, 30_000);
    return buildZrouterJsonResponse(req, {
      status: false,
      ok: false,
      model: targetModel,
      latencyMs,
      message: 'Offline',
    });
  }

  const enriched = enrichModelsWithAccountPlans(
    res.snapshot.models,
    session.record.lastAccount,
    getZrouterForbiddenSet(session.record.sessionId)
  );
  const matched = requestedModel
    ? enriched.find((m) => m.id === requestedModel)
    : enriched.find((m) => !m.locked);
  const isLocked = Boolean(matched?.locked);
  const found = Boolean(matched) && !isLocked;
  if (found) {
    recordZrouterModelSuccess(targetModel, latencyMs);
  } else {
    recordZrouterModelFailure(targetModel, 30_000);
  }

  return buildZrouterJsonResponse(req, {
    status: found,
    ok: found,
    locked: isLocked,
    lockReason: matched?.lockReason,
    model: targetModel,
    latencyMs,
    message: found ? 'Online' : isLocked ? 'Terkunci' : 'Offline',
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
    if (b.cost_usd !== a.cost_usd) return b.cost_usd - a.cost_usd;
    return b.prompt_tokens + b.completion_tokens - (a.prompt_tokens + a.completion_tokens);
  });
}

/**
 * Proxies zrouter.dev's documented usage endpoint:
 * GET https://api.zrouter.dev/api/customer/usage?limit=100&from=<RFC3339>&to=<RFC3339>
 * Aggregates per-event usage rows by model. Falls back to in-session logs if upstream unavailable.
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
      'Silakan login dengan API key zrouter.dev terlebih dahulu.',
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

  let rows: ZrouterUsageRow[] = [];
  let source: 'live' | 'session' = 'session';
  let note: string | null = null;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const fromIso = `${safeSince}T00:00:00Z`;
    const toIso = `${safeUntil}T23:59:59Z`;

    const grouped = new Map<string, ZrouterUsageRow>();
    let cursor: string | null = null;
    let pagesFetched = 0;
    let fetchedOk = false;

    // Fetch up to 3 pages (300 events max) respecting 60 req/min rate limit
    while (pagesFetched < 3) {
      const qs = new URLSearchParams({
        limit: '100',
        from: fromIso,
        to: toIso,
      });
      if (cursor) qs.set('cursor', cursor);

      const res = await fetch(
        `${ZROUTER_API_BASE_URL}/api/customer/usage?${qs.toString()}`,
        {
          method: 'GET',
          headers: buildAuthHeaders(session.record.apiKey),
          signal: controller.signal,
        }
      );

      if (!res.ok) {
        if (pagesFetched === 0) {
          note =
            res.status === 401 || res.status === 403
              ? 'Menampilkan statistik sesi aktif ini. Riwayat penuh dapat dilihat di zrouter.dev.'
              : `Laporan server zrouter.dev sementara tidak tersedia (HTTP ${res.status}). Menampilkan pemakaian sesi aktif.`;
        }
        break;
      }

      fetchedOk = true;
      pagesFetched += 1;
      const data = (await res.json().catch(() => ({}))) as Record<string, any>;
      const events = Array.isArray(data?.data) ? data.data : [];
      for (const ev of events) {
        if (!ev || typeof ev !== 'object') continue;
        const model = String(ev.model || '').trim() || 'unknown';
        const inputTok = Math.max(0, Number(ev.input_tokens) || 0);
        const outputTok = Math.max(0, Number(ev.output_tokens) || 0);
        const costUsd = Math.max(0, Number(ev.display_cost_usd_micro ?? ev.cost_usd) || 0);
        const existing = grouped.get(model);
        if (existing) {
          existing.requests += 1;
          existing.prompt_tokens += inputTok;
          existing.completion_tokens += outputTok;
          existing.cost_usd += costUsd;
        } else {
          grouped.set(model, {
            model,
            resolved: model,
            requests: 1,
            prompt_tokens: inputTok,
            completion_tokens: outputTok,
            cost_usd: costUsd,
          });
        }
      }

      const nextCursor = typeof data?.next_cursor === 'string' && data.next_cursor.trim()
        ? data.next_cursor.trim()
        : null;
      if (!nextCursor || events.length < 100) {
        break;
      }
      cursor = nextCursor;
    }

    clearTimeout(timer);

    if (fetchedOk) {
      rows = Array.from(grouped.values()).sort((a, b) => {
        if (b.cost_usd !== a.cost_usd) return b.cost_usd - a.cost_usd;
        return b.prompt_tokens + b.completion_tokens - (a.prompt_tokens + a.completion_tokens);
      });
      source = 'live';
      if (pagesFetched === 3) {
        note = 'Menampilkan hingga 300 aktivitas terbaru pada rentang ini. Ekspor lengkap tersedia di zrouter.dev.';
      }
    } else {
      rows = aggregateSessionUsage(session.record.usageLogs, safeSince, safeUntil);
      source = 'session';
    }
  } catch {
    rows = aggregateSessionUsage(session.record.usageLogs, safeSince, safeUntil);
    source = 'session';
    note = 'Tidak dapat memuat riwayat penuh dari zrouter.dev. Menampilkan pemakaian sesi aktif.';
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

/**
 * Serves zrouter.dev's public live pricing catalog (`GET /api/catalog`)
 * for the in-app Token Plan swap simulator & model pricing reference.
 */
export async function handleZrouterCatalog(
  req: Request,
  url: URL
): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const force = url.searchParams.get('refresh') === 'true';
  const catalog = await fetchZrouterPublicCatalog(force);
  return buildZrouterJsonResponse(req, {
    status: true,
    fetchedAt: cachedPublicCatalog?.fetchedAt || Date.now(),
    workspaceUrl: ZROUTER_WORKSPACE_URL,
    totalModels: catalog.list.length,
    models: catalog.list,
  });
}

/**
 * Proxies zrouter.dev's documented read-only transactions endpoint:
 * GET https://api.zrouter.dev/api/customer/transactions?limit=<1..100>&cursor=<cursor>
 */
export async function handleZrouterTransactions(
  req: Request,
  url: URL,
  env?: Env
): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const session = await resolveSessionFromRequest(req, env, false);
  if (!session) {
    return buildZrouterErrorResponse(
      req,
      'Silakan login dengan API key zrouter.dev terlebih dahulu.',
      401
    );
  }

  const rawLimit = Number(url.searchParams.get('limit'));
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.round(rawLimit))) : 30;
  const cursor = (url.searchParams.get('cursor') || '').trim();
  const qs = new URLSearchParams({ limit: String(limit) });
  if (cursor && cursor.length <= 256) {
    qs.set('cursor', cursor);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(
      `${ZROUTER_API_BASE_URL}/api/customer/transactions?${qs.toString()}`,
      {
        method: 'GET',
        headers: buildAuthHeaders(session.record.apiKey),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!res.ok) {
      return buildZrouterErrorResponse(
        req,
        `Gagal memuat riwayat transaksi zrouter.dev (HTTP ${res.status}).`,
        res.status === 401 ? 401 : 502
      );
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, any>;
    const items = Array.isArray(data?.data) ? data.data : [];
    return buildZrouterJsonResponse(req, {
      status: true,
      items,
      nextCursor: typeof data?.next_cursor === 'string' ? data.next_cursor : null,
      checkedAt: Date.now(),
    });
  } catch (err: any) {
    clearTimeout(timer);
    return buildZrouterErrorResponse(
      req,
      err?.name === 'AbortError'
        ? 'Koneksi ke riwayat transaksi zrouter.dev timeout.'
        : 'Tidak dapat memuat riwayat transaksi zrouter.dev.',
      502
    );
  }
}

/**
 * Proxies zrouter.dev's documented read-only analytics endpoint:
 * GET https://api.zrouter.dev/api/customer/analytics?from=<RFC3339>&to=<RFC3339>
 */
export async function handleZrouterAnalytics(
  req: Request,
  url: URL,
  env?: Env
): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const session = await resolveSessionFromRequest(req, env, false);
  if (!session) {
    return buildZrouterErrorResponse(
      req,
      'Silakan login dengan API key zrouter.dev terlebih dahulu.',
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

  const qs = new URLSearchParams({
    from: `${safeSince}T00:00:00Z`,
    to: `${safeUntil}T23:59:59Z`,
  });
  const modelFilter = sanitizeModelId(url.searchParams.get('model'));
  if (modelFilter) qs.set('model', modelFilter);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(
      `${ZROUTER_API_BASE_URL}/api/customer/analytics?${qs.toString()}`,
      {
        method: 'GET',
        headers: buildAuthHeaders(session.record.apiKey),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!res.ok) {
      return buildZrouterErrorResponse(
        req,
        `Gagal memuat analitik zrouter.dev (HTTP ${res.status}).`,
        res.status === 401 ? 401 : 502
      );
    }
    const data = await res.json().catch(() => ({}));
    return buildZrouterJsonResponse(req, {
      status: true,
      since: safeSince,
      until: safeUntil,
      data,
      checkedAt: Date.now(),
    });
  } catch (err: any) {
    clearTimeout(timer);
    return buildZrouterErrorResponse(
      req,
      err?.name === 'AbortError'
        ? 'Koneksi ke analitik zrouter.dev timeout.'
        : 'Tidak dapat memuat analitik zrouter.dev.',
      502
    );
  }
}

const ALLOWED_EXPORT_KINDS = new Set(['usage', 'transactions', 'balances']);
const ALLOWED_EXPORT_FORMATS = new Set(['csv', 'json']);

/**
 * Proxies zrouter.dev's documented read-only export endpoint:
 * GET https://api.zrouter.dev/api/customer/exports/{kind}?format=csv|json
 */
export async function handleZrouterExport(
  req: Request,
  url: URL,
  env?: Env
): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight(req);
  const session = await resolveSessionFromRequest(req, env, false);
  if (!session) {
    return buildZrouterErrorResponse(
      req,
      'Silakan login dengan API key zrouter.dev terlebih dahulu.',
      401
    );
  }

  const kind = (url.searchParams.get('kind') || 'usage').trim().toLowerCase();
  const format = (url.searchParams.get('format') || 'csv').trim().toLowerCase();
  if (!ALLOWED_EXPORT_KINDS.has(kind)) {
    return buildZrouterErrorResponse(req, 'Jenis ekspor tidak valid.', 400);
  }
  if (!ALLOWED_EXPORT_FORMATS.has(format)) {
    return buildZrouterErrorResponse(req, 'Format ekspor tidak valid (csv/json).', 400);
  }

  const qs = new URLSearchParams({ format });
  if (kind !== 'balances') {
    const since = url.searchParams.get('since');
    const until = url.searchParams.get('until');
    if (since && /^\d{4}-\d{2}-\d{2}$/.test(since.trim())) {
      qs.set('from', `${since.trim()}T00:00:00Z`);
    }
    if (until && /^\d{4}-\d{2}-\d{2}$/.test(until.trim())) {
      qs.set('to', `${until.trim()}T23:59:59Z`);
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(
      `${ZROUTER_API_BASE_URL}/api/customer/exports/${kind}?${qs.toString()}`,
      {
        method: 'GET',
        headers: buildAuthHeaders(session.record.apiKey),
        signal: controller.signal,
      }
    );
    clearTimeout(timer);
    if (!res.ok) {
      return buildZrouterErrorResponse(
        req,
        `Gagal mengekspor data zrouter.dev (HTTP ${res.status}).`,
        res.status === 401 ? 401 : 502
      );
    }
    const contentText = await res.text();
    const contentType =
      format === 'json'
        ? 'application/json; charset=utf-8'
        : 'text/csv; charset=utf-8';
    const headers = new Headers(
      corsHeadersForRequest(req, contentType, {
        'Content-Disposition': `attachment; filename="zrouter-${kind}.${format}"`,
      })
    );
    headers.set('Cache-Control', 'no-cache, no-store, must-revalidate');
    return new Response(contentText, { status: 200, headers });
  } catch (err: any) {
    clearTimeout(timer);
    return buildZrouterErrorResponse(
      req,
      err?.name === 'AbortError'
        ? 'Ekspor data zrouter.dev timeout.'
        : 'Tidak dapat mengekspor data zrouter.dev.',
      502
    );
  }
}

function buildZrouterCandidateModels(
  catalog: ZrouterCatalogSnapshot,
  requestedModelId: string,
  account: ZrouterAccountInfo | null,
  sessionId?: string
): ZrouterModelMeta[] {
  const enriched = enrichModelsWithAccountPlans(
    catalog.models,
    account,
    getZrouterForbiddenSet(sessionId)
  );
  const unlockedPool = enriched.filter((m) => !m.locked);
  const pool = unlockedPool.length > 0 ? unlockedPool : enriched.length > 0 ? enriched : catalog.models;
  const byId = new Map<string, ZrouterModelMeta>();
  for (const m of pool) byId.set(m.id, m);

  const reqLower = requestedModelId.toLowerCase();
  const matchedPrimary =
    byId.get(requestedModelId) ||
    pool.find((m) => m.id.toLowerCase() === reqLower) ||
    pool.find((m) => {
      const mLower = m.id.toLowerCase();
      return mLower.endsWith(`/${reqLower}`) || reqLower.endsWith(`/${mLower}`);
    });

  const primary: ZrouterModelMeta = matchedPrimary ||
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
    };

  const backups: ZrouterModelMeta[] = [];
  const seen = new Set<string>([primary.id]);
  const nowMs = Date.now();

  const addBackup = (m?: ZrouterModelMeta) => {
    if (!m || seen.has(m.id)) return;
    if (isZrouterModelCoolingDown(m.id, nowMs)) return;
    seen.add(m.id);
    backups.push(m);
  };

  // Prioritize any model with active token plan balance
  for (const m of pool) {
    if (backups.length >= 2) break;
    if (m.hasTokenPlan) addBackup(m);
  }

  for (const id of ZROUTER_BACKUP_PREFERRED_IDS) {
    if (backups.length >= 2) break;
    addBackup(byId.get(id));
  }

  const healthyCatalog = pool
    .filter((m) => !seen.has(m.id) && !isZrouterModelCoolingDown(m.id, nowMs))
    .sort((a, b) => {
      const latA = zrouterModelHealth.get(a.id)?.latencyMs ?? Number.POSITIVE_INFINITY;
      const latB = zrouterModelHealth.get(b.id)?.latencyMs ?? Number.POSITIVE_INFINITY;
      if (Number.isFinite(latA) !== Number.isFinite(latB)) {
        return Number.isFinite(latA) ? -1 : 1;
      }
      if (Number.isFinite(latA) && Number.isFinite(latB) && Math.abs(latA - latB) > 250) {
        return latA - latB;
      }
      return (a.rank ?? 9999) - (b.rank ?? 9999);
    });

  for (const m of healthyCatalog) {
    if (backups.length >= 2) break;
    addBackup(m);
  }

  return [primary, ...backups.slice(0, 2)];
}

function stripThinkingTags(raw: string): string {
  if (!raw) return '';
  let text = raw.replace(/<(?:think|thinking|reasoning)>[\s\S]*?<\/(?:think|thinking|reasoning)>/gi, '');
  if (/^[\s]*<(?:think|thinking|reasoning)>/i.test(text) && text.includes('\n---\n')) {
    text = text.split('\n---\n').slice(1).join('\n');
  }
  return text.trim();
}

function extractTextParts(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map((part: any) => {
        if (typeof part === 'string') return part;
        if (part?.type === 'thinking' || part?.type === 'reasoning') return '';
        if (typeof part?.text === 'string') return part.text;
        if (typeof part?.content === 'string') return part.content;
        return '';
      })
      .join('');
  }
  return '';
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
        const choice0 = chunk?.choices?.[0];
        const deltaText =
          extractTextParts(choice0?.delta?.content) ||
          extractTextParts(choice0?.message?.content) ||
          extractTextParts(choice0?.delta?.text) ||
          extractTextParts(chunk?.delta?.text) ||
          extractTextParts(choice0?.text) ||
          (typeof chunk?.output_text === 'string' ? chunk.output_text : '');
        if (deltaText) text += deltaText;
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
    data?.output_text ??
    data?.content;

  let text = extractTextParts(rawContent);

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

export interface ZrouterProgressEvent {
  stage:
    | 'SESSION'
    | 'DISPATCH'
    | 'STREAM'
    | 'RETRY'
    | 'FALLBACK'
    | 'PLAN'
    | 'THINK'
    | 'MEM'
    | 'RAG'
    | 'TOOL'
    | 'VERIFY';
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
    toolName?: string;
    sourceCount?: number;
    iterations?: number;
  };
}

function extractUpstreamErrorMessage(rawText: string, status: number): string {
  const fallback = `Server zrouter.dev gagal merespons (HTTP ${status}).`;
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return fallback;
  try {
    const parsed = JSON.parse(trimmed);
    const candidate =
      parsed?.error?.message ||
      parsed?.message ||
      (typeof parsed?.error === 'string' ? parsed.error : '');
    if (candidate && typeof candidate === 'string') {
      const clean = candidate.replace(/\s+/g, ' ').replace(/Bearer\s+\S+/gi, 'Bearer [hidden]').trim();
      if (clean) return `${clean.slice(0, 180)} (HTTP ${status})`;
    }
  } catch {
    const plain = trimmed.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').replace(/Bearer\s+\S+/gi, 'Bearer [hidden]').trim();
    if (plain && plain.length < 220) {
      return `${plain.slice(0, 180)} (HTTP ${status})`;
    }
  }
  return fallback;
}

function detectStreamingPhase(content: string, reasoningChars: number): string {
  if (!content && reasoningChars > 0) {
    return 'Berpikir & menyusun analisa struktur';
  }
  if (/```(?:chart[-_ ]?draw|mfx[-_ ]?draw)/i.test(content)) {
    const afterFence = content.slice(content.lastIndexOf('```'));
    if (afterFence.length > 3 && !afterFence.includes(']\n```') && !afterFence.endsWith('```')) {
      return 'Menyusun koordinat gambar chart';
    }
    return 'Menyelesaikan instruksi gambar chart';
  }
  if (/```(?:html|svg|css|js|javascript|ts|typescript|tsx|jsx|python|pine|mql|sql|json)/i.test(content)) {
    return 'Menulis blok kode';
  }
  if (content.length > 0) {
    return 'Menulis analisa trading';
  }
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

async function readStreamingCompletionResponse(
  res: Response,
  startedAt: number,
  modelId: string,
  onProgress?: (event: ZrouterProgressEvent) => void
): Promise<{
  text: string;
  resolvedModel: string;
  promptTokens: number;
  completionTokens: number;
  ttfbMs?: number;
  streamError?: string;
}> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isSse = contentType.includes('text/event-stream');

  if (!isSse || !res.body) {
    const rawBody = await res.text().catch(() => '');
    const parsed = parseSseOrJsonCompletion(rawBody, contentType);
    let streamError: string | undefined;
    if (!parsed.text.trim() && rawBody.trim().startsWith('{')) {
      try {
        const j = JSON.parse(rawBody);
        const errMsg = j?.error?.message || j?.message || (typeof j?.error === 'string' ? j.error : '');
        if (errMsg && typeof errMsg === 'string') streamError = errMsg.slice(0, 220);
      } catch {
        // ignore
      }
    }
    return {
      text: parsed.text.trim(),
      resolvedModel: parsed.resolvedModel || modelId,
      promptTokens: parsed.promptTokens,
      completionTokens: parsed.completionTokens,
      ttfbMs: Date.now() - startedAt,
      ...(streamError ? { streamError } : {}),
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let rawAccumulator = '';
  let content = '';
  let reasoning = '';
  let resolvedModel = modelId;
  let promptTokens = 0;
  let completionTokens = 0;
  let ttfbMs: number | undefined;
  let lastEmitAt = 0;
  let streamError: string | undefined;
  let sawSseDataLine = false;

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
    if (!line || line.startsWith(':') || !line.startsWith('data:')) return;
    sawSseDataLine = true;
    const dataStr = line.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') return;
    try {
      const payload = JSON.parse(dataStr);
      if (payload?.error) {
        const msg =
          payload.error?.message ||
          (typeof payload.error === 'string' ? payload.error : '') ||
          payload?.message ||
          '';
        if (msg && typeof msg === 'string') {
          streamError = msg.replace(/\s+/g, ' ').replace(/Bearer\s+\S+/gi, 'Bearer [hidden]').trim().slice(0, 220);
        }
      }
      if (typeof payload?.model === 'string' && payload.model.trim()) {
        resolvedModel = payload.model.trim();
      }
      if (payload?.usage) {
        promptTokens = Number(payload.usage.prompt_tokens ?? payload.usage.input_tokens) || promptTokens;
        completionTokens = Number(payload.usage.completion_tokens ?? payload.usage.output_tokens) || completionTokens;
      }
      const choice = payload?.choices?.[0];
      const delta = choice?.delta || choice?.message;
      const chunkText =
        extractTextParts(delta?.content) ||
        extractTextParts(choice?.message?.content) ||
        extractTextParts(delta?.text) ||
        extractTextParts(payload?.delta?.text) ||
        (typeof choice?.text === 'string' ? choice.text : '') ||
        (typeof payload?.output_text === 'string' ? payload.output_text : '');
      const chunkReasoning =
        typeof delta?.reasoning_content === 'string'
          ? delta.reasoning_content
          : typeof delta?.reasoning === 'string'
            ? delta.reasoning
            : typeof delta?.thinking === 'string'
              ? delta.thinking
              : '';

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
      // Ignore partial keep-alive or non-JSON comment chunks
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const decoded = decoder.decode(value, { stream: true });
      if (!sawSseDataLine && rawAccumulator.length < 512_000) {
        rawAccumulator += decoded;
      }
      buffer += decoded;
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const line of lines) {
        processLine(line);
      }
    }
    const tail = decoder.decode();
    if (tail) {
      if (!sawSseDataLine && rawAccumulator.length < 512_000) {
        rawAccumulator += tail;
      }
      buffer += tail;
    }
    if (buffer.trim()) {
      for (const line of buffer.split(/\r?\n/)) {
        processLine(line);
      }
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }

  // Fallback if upstream sent plain (possibly multi-line) JSON inside an event-stream header
  const candidateJson = rawAccumulator.trim() || buffer.trim();
  if (!content.trim() && !sawSseDataLine && candidateJson.startsWith('{')) {
    const fallback = parseSseOrJsonCompletion(candidateJson, 'application/json');
    content = fallback.text;
    resolvedModel = fallback.resolvedModel || resolvedModel;
    promptTokens = fallback.promptTokens || promptTokens;
    completionTokens = fallback.completionTokens || completionTokens;
    if (!content.trim()) {
      try {
        const j = JSON.parse(candidateJson);
        const errMsg = j?.error?.message || j?.message || (typeof j?.error === 'string' ? j.error : '');
        if (errMsg && typeof errMsg === 'string') streamError = errMsg.slice(0, 220);
      } catch {
        // ignore
      }
    }
  }

  if (content.trim() || reasoning.trim()) {
    maybeEmitStream(true);
  }

  const finalText = stripThinkingTags(content);
  return {
    text: finalText,
    resolvedModel,
    promptTokens,
    completionTokens,
    ttfbMs,
    ...(streamError ? { streamError } : {}),
  };
}

async function callZrouterCompletionOnce(params: {
  gatewayUrl: string;
  apiKey: string;
  model: ZrouterModelMeta;
  prompt: string;
  systemPrompt: string;
  parentSignal?: AbortSignal;
  timeoutMs?: number | null;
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
  const { gatewayUrl, apiKey, model, prompt, systemPrompt, parentSignal, timeoutMs, onProgress } = params;
  const startedAt = Date.now();
  const isReasoningModel = /^(?:o1|o3|o4|gpt-5|gpt-6)(?:[-.]|$)|(?:astra|thinking|reasoner|deepseek-r1|savant|claude-opus-5)/i.test(
    model.id
  );

  const attempt = async (useSystemRole: boolean, includeTemperature: boolean, useStream: boolean) => {
    if (parentSignal?.aborted) {
      const abortErr = new Error('Permintaan dibatalkan oleh klien.');
      abortErr.name = 'AbortError';
      return { err: abortErr };
    }
    const controller = new AbortController();
    const timer =
      typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
        ? setTimeout(() => controller.abort(), timeoutMs)
        : null;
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
      stream: useStream,
    };
    if (includeTemperature && !isReasoningModel) {
      body.temperature = 0.45;
    }

    try {
      const res = await fetch(`${gatewayUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: useStream ? 'text/event-stream, application/json' : 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (timer) clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
      return { res };
    } catch (err: any) {
      if (timer) clearTimeout(timer);
      parentSignal?.removeEventListener('abort', onAbort);
      return { err };
    }
  };

  let out = await attempt(!isReasoningModel, !isReasoningModel, true);

  if ('res' in out && (out.res.status === 400 || out.res.status === 422)) {
    const firstErrText = await out.res.text().catch(() => '');
    const firstErrMsg = extractUpstreamErrorMessage(firstErrText, out.res.status);
    const mentionsStream = /\bstream\b/i.test(firstErrMsg);
    const mentionsParam = /\b(temperature|system|role|unsupported|invalid\s+parameter|not\s+supported)\b/i.test(firstErrMsg);

    if (mentionsStream || mentionsParam) {
      onProgress?.({
        stage: 'RETRY',
        level: 'warn',
        message: `Menyesuaikan parameter untuk ${model.id}`,
        detail: firstErrMsg,
        meta: { model: model.id },
      });
      out = await attempt(
        mentionsParam && /\b(system|role)\b/i.test(firstErrMsg) ? false : !isReasoningModel,
        false,
        !mentionsStream
      );
    } else {
      recordZrouterModelFailure(model.id, 60_000);
      return {
        ok: false,
        status: out.res.status,
        error: firstErrMsg,
        retryable: true,
      };
    }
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
        ? 'Koneksi ke server zrouter.dev terputus.'
        : 'Koneksi ke server zrouter.dev gagal.',
      retryable: true,
    };
  }

  const { res } = out;
  if (res.status === 401) {
    return {
      ok: false,
      status: 401,
      error: 'API key zrouter.dev tidak valid atau sudah dicabut. Silakan login ulang di Pengaturan AI.',
      fatalAuthOrBilling: true,
    };
  }
  if (res.status === 402) {
    return {
      ok: false,
      status: 402,
      error: 'Saldo / kuota zrouter.dev tidak mencukupi. Silakan top up di zrouter.dev.',
      fatalAuthOrBilling: true,
    };
  }
  if (res.status === 403) {
    recordZrouterModelFailure(model.id, 120_000);
    const errText = await res.text().catch(() => '');
    return {
      ok: false,
      status: 403,
      error: extractUpstreamErrorMessage(errText, 403),
      retryable: true,
    };
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const errMsg = extractUpstreamErrorMessage(errText, res.status);
    recordZrouterModelFailure(model.id, res.status === 429 ? 45_000 : 60_000);
    return {
      ok: false,
      status: res.status >= 500 ? 502 : res.status,
      error:
        res.status === 404
          ? `Model zrouter.dev "${model.id}" tidak tersedia.`
          : res.status === 429
            ? 'Batas permintaan zrouter.dev tercapai sementara. Coba model cadangan...'
            : errMsg,
      retryable: true,
    };
  }

  let parsed: {
    text: string;
    resolvedModel: string;
    promptTokens: number;
    completionTokens: number;
    ttfbMs?: number;
    streamError?: string;
  };
  try {
    parsed = await readStreamingCompletionResponse(res, startedAt, model.id, onProgress);
  } catch (err: any) {
    if (parentSignal?.aborted) {
      return { ok: false, status: 499, error: 'Permintaan dibatalkan oleh klien.' };
    }
    recordZrouterModelFailure(model.id, 30_000);
    return {
      ok: false,
      status: 502,
      error: `Stream zrouter.dev terputus: ${err?.message || 'koneksi gagal'}.`,
      retryable: true,
    };
  }

  let text = parsed.text.trim();

  // If streaming returned empty/degenerate output or an inline stream error, retry once in standard JSON mode on the same model
  if ((!text || isDegenerateZrouterResponse(text)) && !parentSignal?.aborted) {
    onProgress?.({
      stage: 'RETRY',
      level: 'warn',
      message: `Mencoba mode non-stream untuk ${model.id}`,
      detail: parsed.streamError || 'Respons streaming kosong, beralih ke mode JSON',
      meta: { model: model.id },
    });
    const jsonAttempt = await attempt(false, false, false);
    if ('res' in jsonAttempt && jsonAttempt.res.ok) {
      try {
        const jsonParsed = await readStreamingCompletionResponse(
          jsonAttempt.res,
          startedAt,
          model.id,
          onProgress
        );
        if (jsonParsed.text.trim() && !isDegenerateZrouterResponse(jsonParsed.text.trim())) {
          parsed = jsonParsed;
          text = jsonParsed.text.trim();
        } else if (jsonParsed.streamError) {
          parsed = jsonParsed;
        }
      } catch {
        // fall through to error return
      }
    }
  }

  if (!text || isDegenerateZrouterResponse(text)) {
    recordZrouterModelFailure(model.id, 45_000);
    return {
      ok: false,
      status: 502,
      error: parsed.streamError
        ? `${parsed.streamError}`
        : 'Respons dari zrouter.dev kosong atau terlalu singkat. Coba model lain.',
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
      error: 'Belum login zrouter.dev. Silakan masukkan API key zr_... di Pengaturan AI.',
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
      message: 'Memuat katalog model aktif zrouter.dev...',
    });
    const fetched = await fetchZrouterModelsWithKey(
      session.record.apiKey,
      session.record.sessionId,
      false
    );
    catalog = fetched.ok
      ? fetched.snapshot
      : cachedCatalog || {
          gatewayUrl: ZROUTER_DEFAULT_GATEWAY_URL,
          models: ZROUTER_FALLBACK_MODELS,
          rawTotalModels: ZROUTER_FALLBACK_MODELS.length,
          fetchedAt: Date.now(),
          source: 'fallback',
        };
  }

  const safeRequested = sanitizeModelId(requestedModel);
  const enrichedPool = enrichModelsWithAccountPlans(
    catalog.models,
    session.record.lastAccount,
    getZrouterForbiddenSet(session.record.sessionId)
  );
  const unlockedPool = enrichedPool.filter((m) => !m.locked);
  const defaultPool = unlockedPool.length > 0 ? unlockedPool : enrichedPool.length > 0 ? enrichedPool : catalog.models;
  const defaultModelId =
    defaultPool.find((m) => m.hasTokenPlan)?.id ||
    defaultPool.find((m) => m.free)?.id ||
    defaultPool[0]?.id ||
    ZROUTER_DEFAULT_MODEL;
  const primaryModelId = safeRequested || defaultModelId;
  const candidateModels = buildZrouterCandidateModels(
    catalog,
    primaryModelId,
    session.record.lastAccount,
    session.record.sessionId
  );
  const systemPrompt = (options.systemPrompt || MASTERFX_MENTOR_SYSTEM_PROMPT).trim();

  let lastError: { status: number; error: string } = {
    status: 502,
    error: 'Server zrouter.dev gagal merespons. Silakan coba lagi.',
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
        meta: {
          model: candidate.id,
          fallbackFrom: primaryModelId,
        },
      });
    } else {
      onProgress?.({
        stage: 'DISPATCH',
        level: 'info',
        replaceKey: 'server-dispatch',
        message: `Streaming langsung ke ${candidate.name || candidate.id}`,
        detail: `Model ID: ${candidate.id} • Gateway zrouter.dev`,
        meta: { model: candidate.id },
      });
    }

    const result = await callZrouterCompletionOnce({
      gatewayUrl: catalog.gatewayUrl,
      apiKey: session.record.apiKey,
      model: candidate,
      prompt,
      systemPrompt,
      parentSignal: activeSignal,
      timeoutMs: null,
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

      void saveUsageLogs(
        session.record.sessionId,
        session.record.usageLogs,
        options.env
      ).catch(() => {});
      void fetchZrouterAccount(session.record.apiKey, 4000)
        .then((accRes) => {
          if (accRes.ok) {
            session.record.lastAccount = accRes.account;
          }
        })
        .catch(() => {});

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

// ---------- Multi-step Agentic Function Calling Support ----------

export interface ZrouterToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ZrouterToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export type ZrouterAgentMessage =
  | { role: 'system' | 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: ZrouterToolCall[] }
  | { role: 'tool'; tool_call_id: string; name?: string; content: string };

export interface ZrouterAgentSessionContext {
  gatewayUrl: string;
  apiKey: string;
  sessionId: string;
  candidateModels: ZrouterModelMeta[];
  primaryModelId: string;
  sessionRecord: ZrouterSessionRecord;
}

export async function prepareZrouterAgentSession(
  req: Request,
  requestedModel?: string,
  options: { env?: Env; onProgress?: (event: ZrouterProgressEvent) => void } = {}
): Promise<
  | { ok: true; ctx: ZrouterAgentSessionContext }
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
      error: 'Belum login zrouter.dev. Silakan masukkan API key zr_... di Pengaturan AI.',
    };
  }

  const cachedCatalog = zrouterCatalogBySession.get(session.record.sessionId);
  let catalog: ZrouterCatalogSnapshot;
  if (cachedCatalog && Date.now() - cachedCatalog.fetchedAt < CATALOG_TTL_MS && cachedCatalog.models.length > 0) {
    catalog = cachedCatalog;
  } else {
    options.onProgress?.({
      stage: 'SESSION',
      level: 'info',
      message: 'Memuat katalog model aktif zrouter.dev...',
    });
    const fetched = await fetchZrouterModelsWithKey(
      session.record.apiKey,
      session.record.sessionId,
      false
    );
    catalog = fetched.ok
      ? fetched.snapshot
      : cachedCatalog || {
          gatewayUrl: ZROUTER_DEFAULT_GATEWAY_URL,
          models: ZROUTER_FALLBACK_MODELS,
          rawTotalModels: ZROUTER_FALLBACK_MODELS.length,
          fetchedAt: Date.now(),
          source: 'fallback',
        };
  }

  const safeRequested = sanitizeModelId(requestedModel);
  const enrichedPool = enrichModelsWithAccountPlans(
    catalog.models,
    session.record.lastAccount,
    getZrouterForbiddenSet(session.record.sessionId)
  );
  const unlockedPool = enrichedPool.filter((m) => !m.locked);
  const defaultPool = unlockedPool.length > 0 ? unlockedPool : enrichedPool.length > 0 ? enrichedPool : catalog.models;
  const defaultModelId =
    defaultPool.find((m) => m.hasTokenPlan)?.id ||
    defaultPool.find((m) => m.free)?.id ||
    defaultPool[0]?.id ||
    ZROUTER_DEFAULT_MODEL;
  const primaryModelId = safeRequested || defaultModelId;
  const candidateModels = buildZrouterCandidateModels(
    catalog,
    primaryModelId,
    session.record.lastAccount,
    session.record.sessionId
  );

  return {
    ok: true,
    ctx: {
      gatewayUrl: catalog.gatewayUrl,
      apiKey: session.record.apiKey,
      sessionId: session.record.sessionId,
      candidateModels,
      primaryModelId,
      sessionRecord: session.record,
    },
  };
}

export async function finalizeZrouterAgentSession(
  req: Request,
  ctx: ZrouterAgentSessionContext,
  usage: { model: string; resolvedModel: string; promptTokens: number; completionTokens: number },
  env?: Env
): Promise<{
  account: ZrouterAccountInfo | null;
  setCookieHeader?: string;
  sessionToken?: string | null;
}> {
  ctx.sessionRecord.usageLogs.push({
    dateKey: toDateKeyUtc(new Date()),
    model: usage.model,
    resolved: usage.resolvedModel,
    promptTokens: usage.promptTokens,
    completionTokens: usage.completionTokens,
    costUsd: 0,
  });

  void saveUsageLogs(ctx.sessionId, ctx.sessionRecord.usageLogs, env).catch(() => {});
  void fetchZrouterAccount(ctx.apiKey, 4000)
    .then((accRes) => {
      if (accRes.ok) {
        ctx.sessionRecord.lastAccount = accRes.account;
      }
    })
    .catch(() => {});

  const refreshed = await reSealSessionResponseHeaders(req, ctx.sessionRecord, env);
  return {
    account: ctx.sessionRecord.lastAccount,
    setCookieHeader: refreshed.setCookieHeader,
    sessionToken: refreshed.sessionToken,
  };
}

function normalizeToolCalls(rawToolCalls: unknown): ZrouterToolCall[] {
  if (!Array.isArray(rawToolCalls)) return [];
  const out: ZrouterToolCall[] = [];
  for (let i = 0; i < rawToolCalls.length; i++) {
    const tc = rawToolCalls[i] as any;
    const fnName = typeof tc?.function?.name === 'string' ? tc.function.name.trim() : '';
    if (!fnName) continue;
    const rawArgs = tc?.function?.arguments;
    const argsStr =
      typeof rawArgs === 'string'
        ? rawArgs
        : rawArgs && typeof rawArgs === 'object'
          ? JSON.stringify(rawArgs)
          : '{}';
    const id = typeof tc?.id === 'string' && tc.id.trim() ? tc.id.trim() : `call_${Date.now()}_${i}`;
    out.push({
      id,
      type: 'function',
      function: { name: fnName, arguments: argsStr },
    });
  }
  return out;
}

function flattenMessagesWithoutSystem(messages: ZrouterAgentMessage[]): Array<Record<string, unknown>> {
  const sysParts: string[] = [];
  const rest: Array<Record<string, unknown>> = [];
  for (const m of messages) {
    if (m.role === 'system') {
      sysParts.push(m.content);
    } else if (m.role === 'tool') {
      rest.push({
        role: 'user',
        content: `[HASIL TOOL ${m.name || m.tool_call_id}]\n${m.content}`,
      });
    } else if (m.role === 'assistant') {
      const content = m.content || (m.tool_calls?.length ? JSON.stringify(m.tool_calls) : '');
      rest.push({ role: 'assistant', content });
    } else {
      rest.push({ role: 'user', content: m.content });
    }
  }
  if (sysParts.length > 0) {
    const sysBlob = sysParts.join('\n\n');
    const firstUser = rest.find((r) => r.role === 'user');
    if (firstUser && typeof firstUser.content === 'string') {
      firstUser.content = `${sysBlob}\n\n${firstUser.content}`;
    } else {
      rest.unshift({ role: 'user', content: sysBlob });
    }
  }
  return rest;
}

export async function callZrouterAgentStep(params: {
  ctx: ZrouterAgentSessionContext;
  messages: ZrouterAgentMessage[];
  tools?: ZrouterToolDefinition[];
  toolChoice?: 'auto' | 'none';
  stream?: boolean;
  temperature?: number;
  parentSignal?: AbortSignal;
  timeoutMs?: number;
  onProgress?: (event: ZrouterProgressEvent) => void;
  preferredModelIndex?: number;
}): Promise<
  | {
      ok: true;
      content: string;
      toolCalls: ZrouterToolCall[];
      toolsUnsupported: boolean;
      model: string;
      modelName: string;
      modelIndex: number;
      fallbackFrom?: string;
      resolvedModel: string;
      promptTokens: number;
      completionTokens: number;
      elapsedMs: number;
      ttfbMs?: number;
    }
  | { ok: false; status: number; error: string; clearSessionCookie?: boolean }
> {
  const { ctx, messages, tools, toolChoice, parentSignal, onProgress } = params;
  const startIndex = Math.max(0, Math.min(params.preferredModelIndex || 0, ctx.candidateModels.length - 1));
  const useStream = Boolean(params.stream && (!tools || tools.length === 0));
  let lastError: { status: number; error: string } = {
    status: 502,
    error: 'Server zrouter.dev gagal merespons. Silakan coba lagi.',
  };

  for (let i = startIndex; i < ctx.candidateModels.length; i++) {
    if (parentSignal?.aborted) {
      return { ok: false, status: 499, error: 'Permintaan dibatalkan oleh klien.' };
    }
    const candidate = ctx.candidateModels[i];
    const startedAt = Date.now();
    const isReasoningModel = /^(?:o1|o3|o4|gpt-5|gpt-6)(?:[-.]|$)|(?:astra|thinking|reasoner|deepseek-r1|savant|claude-opus-5)/i.test(
      candidate.id
    );

    if (i > startIndex) {
      onProgress?.({
        stage: 'FALLBACK',
        level: 'warn',
        message: `Fallback otomatis: ${ctx.candidateModels[i - 1].id} → ${candidate.id}`,
        detail: lastError.error,
        meta: { model: candidate.id, fallbackFrom: ctx.primaryModelId },
      });
    } else if (useStream) {
      onProgress?.({
        stage: 'DISPATCH',
        level: 'info',
        replaceKey: 'server-dispatch',
        message: `Streaming langsung ke ${candidate.name || candidate.id}`,
        detail: `Model ID: ${candidate.id} • Gateway zrouter.dev`,
        meta: { model: candidate.id },
      });
    }

    const doFetch = async (
      includeTools: boolean,
      flattenSystem: boolean,
      includeTemp: boolean,
      streamMode: boolean
    ) => {
      if (parentSignal?.aborted) {
        const abortErr = new Error('Permintaan dibatalkan oleh klien.');
        abortErr.name = 'AbortError';
        return { err: abortErr };
      }
      const controller = new AbortController();
      const tMs = params.timeoutMs && params.timeoutMs > 0 ? params.timeoutMs : 0;
      const timer = tMs ? setTimeout(() => controller.abort(), tMs) : null;
      const onAbort = () => controller.abort();
      parentSignal?.addEventListener('abort', onAbort, { once: true });

      const payloadMessages = flattenSystem
        ? flattenMessagesWithoutSystem(messages)
        : messages.map((m) => {
            if (m.role === 'tool') {
              return { role: 'tool', tool_call_id: m.tool_call_id, ...(m.name ? { name: m.name } : {}), content: m.content };
            }
            if (m.role === 'assistant' && m.tool_calls?.length) {
              return { role: 'assistant', content: m.content ?? null, tool_calls: m.tool_calls };
            }
            return { role: m.role, content: m.content ?? '' };
          });

      const body: Record<string, unknown> = {
        model: candidate.id,
        messages: payloadMessages,
        stream: streamMode,
      };
      if (includeTools && tools && tools.length > 0 && !flattenSystem) {
        body.tools = tools;
        body.tool_choice = toolChoice || 'auto';
      }
      if (includeTemp && !isReasoningModel) {
        body.temperature = params.temperature ?? 0.35;
      }

      try {
        const res = await fetch(`${ctx.gatewayUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${ctx.apiKey}`,
            'Content-Type': 'application/json',
            Accept: streamMode ? 'text/event-stream, application/json' : 'application/json',
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (timer) clearTimeout(timer);
        parentSignal?.removeEventListener('abort', onAbort);
        return { res };
      } catch (err: any) {
        if (timer) clearTimeout(timer);
        parentSignal?.removeEventListener('abort', onAbort);
        return { err };
      }
    };

    let toolsUnsupported = false;
    let usedTools = Boolean(tools && tools.length > 0);
    const hasToolMessages = messages.some(
      (m) => m.role === 'tool' || (m.role === 'assistant' && Boolean(m.tool_calls?.length))
    );
    let out = await doFetch(usedTools, isReasoningModel && !usedTools, !isReasoningModel, useStream);

    if ('res' in out && (out.res.status === 400 || out.res.status === 422)) {
      const firstErrText = await out.res.text().catch(() => '');
      const firstErrMsg = extractUpstreamErrorMessage(firstErrText, out.res.status);
      const mentionsTools = /\b(tool|tools|tool_choice|function_call|functions)\b/i.test(firstErrMsg);
      const mentionsStream = /\bstream\b/i.test(firstErrMsg);
      const mentionsParam = /\b(temperature|system|role|unsupported|invalid\s+parameter|not\s+supported)\b/i.test(firstErrMsg);

      if ((mentionsTools && usedTools) || (hasToolMessages && /\b(tool|role|messages|content|null)\b/i.test(firstErrMsg))) {
        toolsUnsupported = true;
        usedTools = false;
        out = await doFetch(false, hasToolMessages || isReasoningModel, false, false);
      } else if (mentionsStream || mentionsParam) {
        out = await doFetch(
          usedTools,
          mentionsParam && /\b(system|role)\b/i.test(firstErrMsg) ? true : false,
          false,
          useStream && !mentionsStream
        );
      } else {
        recordZrouterModelFailure(candidate.id, 60_000);
        lastError = { status: out.res.status, error: firstErrMsg };
        continue;
      }
    }

    // Retry once on transient connection reset/timeout or 5xx during a tool round (flatten tool history to plain text)
    if (
      !parentSignal?.aborted &&
      (('err' in out) || ('res' in out && out.res.status >= 500 && hasToolMessages))
    ) {
      await new Promise((r) => setTimeout(r, 350));
      if (!parentSignal?.aborted) {
        if (hasToolMessages) {
          toolsUnsupported = true;
          usedTools = false;
          out = await doFetch(false, true, false, false);
        } else {
          out = await doFetch(usedTools, isReasoningModel && !usedTools, false, false);
        }
      }
    }

    if ('err' in out) {
      if (parentSignal?.aborted) {
        return { ok: false, status: 499, error: 'Permintaan dibatalkan oleh klien.' };
      }
      recordZrouterModelFailure(candidate.id, 30_000);
      lastError = {
        status: out.err?.name === 'AbortError' ? 504 : 502,
        error: 'Koneksi ke server zrouter.dev gagal atau timeout.',
      };
      continue;
    }

    const { res } = out;
    if (res.status === 401) {
      await deleteSessionCaches(ctx.sessionId);
      return {
        ok: false,
        status: 401,
        error: 'API key zrouter.dev tidak valid atau sudah dicabut. Silakan login ulang di Pengaturan AI.',
        clearSessionCookie: true,
      };
    }
    if (res.status === 402) {
      return {
        ok: false,
        status: 402,
        error: 'Saldo / kuota zrouter.dev tidak mencukupi. Silakan top up di zrouter.dev.',
      };
    }
    if (res.status === 403 || res.status === 404) {
      markZrouterModelForbidden(ctx.sessionId, candidate.id);
      const errText = await res.text().catch(() => '');
      lastError = { status: res.status, error: extractUpstreamErrorMessage(errText, res.status) };
      continue;
    }
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      recordZrouterModelFailure(candidate.id, res.status === 429 ? 45_000 : 60_000);
      lastError = {
        status: res.status >= 500 ? 502 : res.status,
        error: extractUpstreamErrorMessage(errText, res.status),
      };
      continue;
    }

    // Stream mode (used only for final synthesis when tools are omitted)
    if (useStream) {
      try {
        const parsed = await readStreamingCompletionResponse(res, startedAt, candidate.id, onProgress);
        let text = parsed.text.trim();
        if ((!text || isDegenerateZrouterResponse(text)) && !parentSignal?.aborted) {
          const retry = await doFetch(false, true, false, false);
          if ('res' in retry && retry.res.ok) {
            const p2 = await readStreamingCompletionResponse(retry.res, startedAt, candidate.id, onProgress);
            if (p2.text.trim() && !isDegenerateZrouterResponse(p2.text.trim())) {
              text = p2.text.trim();
              parsed.promptTokens = p2.promptTokens || parsed.promptTokens;
              parsed.completionTokens = p2.completionTokens || parsed.completionTokens;
              parsed.resolvedModel = p2.resolvedModel || parsed.resolvedModel;
            }
          }
        }
        if (!text || isDegenerateZrouterResponse(text)) {
          recordZrouterModelFailure(candidate.id, 45_000);
          lastError = { status: 502, error: parsed.streamError || 'Respons zrouter.dev kosong.' };
          continue;
        }
        const elapsedMs = Math.max(1, Date.now() - startedAt);
        recordZrouterModelSuccess(candidate.id, elapsedMs);
        return {
          ok: true,
          content: text,
          toolCalls: [],
          toolsUnsupported,
          model: candidate.id,
          modelName: candidate.name || candidate.id,
          modelIndex: i,
          ...(candidate.id !== ctx.primaryModelId ? { fallbackFrom: ctx.primaryModelId } : {}),
          resolvedModel: parsed.resolvedModel || candidate.id,
          promptTokens: parsed.promptTokens,
          completionTokens: parsed.completionTokens,
          elapsedMs,
          ttfbMs: parsed.ttfbMs,
        };
      } catch (err: any) {
        if (parentSignal?.aborted) {
          return { ok: false, status: 499, error: 'Permintaan dibatalkan oleh klien.' };
        }
        recordZrouterModelFailure(candidate.id, 30_000);
        lastError = { status: 502, error: `Stream zrouter.dev terputus: ${err?.message || 'gagal'}` };
        continue;
      }
    }

    // Non-stream JSON response (preserves structured tool_calls!)
    const rawBody = await res.text().catch(() => '');
    let data: any = null;
    try {
      data = JSON.parse(rawBody);
    } catch {
      const parsedFallback = parseSseOrJsonCompletion(rawBody, res.headers.get('content-type') || '');
      const elapsedMs = Math.max(1, Date.now() - startedAt);
      if (parsedFallback.text.trim()) {
        recordZrouterModelSuccess(candidate.id, elapsedMs);
        return {
          ok: true,
          content: parsedFallback.text.trim(),
          toolCalls: [],
          toolsUnsupported,
          model: candidate.id,
          modelName: candidate.name || candidate.id,
          modelIndex: i,
          ...(candidate.id !== ctx.primaryModelId ? { fallbackFrom: ctx.primaryModelId } : {}),
          resolvedModel: parsedFallback.resolvedModel || candidate.id,
          promptTokens: parsedFallback.promptTokens,
          completionTokens: parsedFallback.completionTokens,
          elapsedMs,
        };
      }
      lastError = { status: 502, error: 'Respons JSON zrouter.dev tidak valid.' };
      continue;
    }

    const choiceMsg = data?.choices?.[0]?.message || data?.choices?.[0] || {};
    const toolCalls = normalizeToolCalls(choiceMsg?.tool_calls);
    const rawContent = choiceMsg?.content;
    let content =
      typeof rawContent === 'string'
        ? rawContent
        : Array.isArray(rawContent)
          ? rawContent
              .map((p: any) =>
                typeof p === 'string'
                  ? p
                  : p?.type === 'thinking' || p?.type === 'reasoning'
                    ? ''
                    : typeof p?.text === 'string'
                      ? p.text
                      : ''
              )
              .join('')
          : '';
    content = stripThinkingTags(content).trim();

    if (toolCalls.length === 0) {
      const toolDrawBlock = extractChartDrawFromToolCalls(choiceMsg);
      if (toolDrawBlock && !/```(?:chart[-_ ]?draw|mfx[-_ ]?draw)/i.test(content)) {
        content = `${content}\n\n${toolDrawBlock}`.trim();
      }
    }

    if (!content && toolCalls.length === 0) {
      recordZrouterModelFailure(candidate.id, 45_000);
      lastError = { status: 502, error: 'Respons zrouter.dev kosong.' };
      continue;
    }

    const elapsedMs = Math.max(1, Date.now() - startedAt);
    recordZrouterModelSuccess(candidate.id, elapsedMs);
    return {
      ok: true,
      content,
      toolCalls,
      toolsUnsupported,
      model: candidate.id,
      modelName: candidate.name || candidate.id,
      modelIndex: i,
      ...(candidate.id !== ctx.primaryModelId ? { fallbackFrom: ctx.primaryModelId } : {}),
      resolvedModel: typeof data?.model === 'string' && data.model.trim() ? data.model.trim() : candidate.id,
      promptTokens: Number(data?.usage?.prompt_tokens ?? data?.usage?.input_tokens) || 0,
      completionTokens: Number(data?.usage?.completion_tokens ?? data?.usage?.output_tokens) || 0,
      elapsedMs,
      ttfbMs: elapsedMs,
    };
  }

  return { ok: false, status: lastError.status, error: lastError.error };
}
