import crypto from 'node:crypto';
import type { Env } from '../types';
import {
  loadFallbackState,
  resolveMysqlConfig,
  runMysqlOperation,
  saveFallbackState,
  type LocalUserRecord,
} from '../db/mysqlClient';
import {
  DEFAULT_APP_SETTINGS,
  USER_ROLES,
  USER_STATUSES,
  ANNOUNCEMENT_LEVELS,
  type AdminSessionRow,
  type AnnouncementLevel,
  type AppAnnouncement,
  type AppPlatformSettings,
  type AuditLogEntry,
  type AuthUser,
  type PublicUserProfile,
  type UserRole,
  type UserStatus,
} from '../../types/auth';

export const AUTH_COOKIE_NAME = 'mfx_session';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,32}$/;

const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const revokedTokenHashes = new Set<string>();
const MAX_REVOKED_HASHES = 5000;

// Bounded short-TTL session cache reduces bursty remote MySQL round-trips and absorbs
// sub-second network blips without keeping revoked/modified users cached.
const SESSION_CACHE_TTL_MS = 30_000;
const SESSION_CACHE_MAX = 500;
interface CachedAuthEntry {
  user: AuthUser;
  expiresAtMs?: number;
  cachedAt: number;
}
const sessionAuthCache = new Map<string, CachedAuthEntry>();

// Short-TTL read caches for hot platform config & admin bootstrap check
const SETTINGS_CACHE_TTL_MS = 15_000;
let cachedPlatformSettings: { value: AppPlatformSettings; at: number } | null = null;
const HAS_ADMIN_CACHE_TTL_MS = 20_000;
let cachedHasAnyAdmin: { value: boolean; at: number } | null = null;

function setCachedSession(tokenHash: string, user: AuthUser, expiresAtMs?: number): void {
  if (!tokenHash || user.status !== 'active') return;
  if (sessionAuthCache.size >= SESSION_CACHE_MAX) {
    const oldest = sessionAuthCache.keys().next().value;
    if (oldest) sessionAuthCache.delete(oldest);
  }
  sessionAuthCache.set(tokenHash, { user, expiresAtMs, cachedAt: Date.now() });
}

function getCachedSession(tokenHash: string, nowMs: number): CachedAuthEntry | null {
  const entry = sessionAuthCache.get(tokenHash);
  if (!entry) return null;
  if (nowMs - entry.cachedAt > SESSION_CACHE_TTL_MS) {
    sessionAuthCache.delete(tokenHash);
    return null;
  }
  if (typeof entry.expiresAtMs === 'number' && entry.expiresAtMs <= nowMs) {
    sessionAuthCache.delete(tokenHash);
    return null;
  }
  return entry;
}

function invalidateSessionCacheForUser(userId: string): void {
  for (const [k, v] of sessionAuthCache.entries()) {
    if (v.user.id === userId) {
      sessionAuthCache.delete(k);
    }
  }
}

function invalidateSessionCacheByPrefix(prefix: string): void {
  for (const k of sessionAuthCache.keys()) {
    if (k.startsWith(prefix)) {
      sessionAuthCache.delete(k);
    }
  }
}

function markTokenHashRevoked(tokenHash: string): void {
  if (!tokenHash) return;
  sessionAuthCache.delete(tokenHash);
  if (revokedTokenHashes.size >= MAX_REVOKED_HASHES) {
    const oldest = revokedTokenHashes.values().next().value;
    if (oldest) revokedTokenHashes.delete(oldest);
  }
  revokedTokenHashes.add(tokenHash);
}

function getSessionSigningSecret(env?: Env): string | null {
  const fromEnv =
    env?.AUTH_SESSION_SECRET ||
    env?.AI_SESSION_SECRET ||
    env?.JOURNAL_SESSION_SECRET ||
    env?.VPS_CREDENTIAL_SECRET ||
    '';
  if (typeof fromEnv === 'string' && fromEnv.trim().length >= 16) {
    return fromEnv.trim();
  }
  if (typeof process !== 'undefined' && process.env) {
    const fromProc =
      process.env.AUTH_SESSION_SECRET ||
      process.env.AI_SESSION_SECRET ||
      process.env.JOURNAL_SESSION_SECRET ||
      process.env.VPS_CREDENTIAL_SECRET ||
      '';
    if (typeof fromProc === 'string' && fromProc.trim().length >= 16) {
      return fromProc.trim();
    }
  }
  return null;
}

interface SignedSessionPayload {
  v: 2;
  uid: string;
  u: string;
  em: string;
  fn: string;
  r: UserRole;
  st: UserStatus;
  av: string | null;
  bio: string | null;
  ev: 0 | 1;
  exp: number;
  iat: number;
  jti: string;
}

function signSessionTokenPayload(payload: SignedSessionPayload, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(body).digest('base64url');
  return `mfx2.${body}.${sig}`;
}

function verifySignedSessionToken(
  token: string,
  secret: string | null,
  nowMs: number
): SignedSessionPayload | null {
  if (!secret || !token.startsWith('mfx2.')) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [, body, sig] = parts;
  if (!body || !sig) return null;
  try {
    const expectedSig = crypto.createHmac('sha256', secret).update(body).digest();
    const providedSig = Buffer.from(sig, 'base64url');
    if (expectedSig.length !== providedSig.length) return null;
    if (!crypto.timingSafeEqual(expectedSig, providedSig)) return null;
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<SignedSessionPayload>;
    if (
      parsed.v !== 2 ||
      typeof parsed.uid !== 'string' ||
      !parsed.uid ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= nowMs
    ) {
      return null;
    }
    return {
      v: 2,
      uid: parsed.uid,
      u: typeof parsed.u === 'string' ? parsed.u : 'trader',
      em: typeof parsed.em === 'string' ? parsed.em : '',
      fn: typeof parsed.fn === 'string' ? parsed.fn : 'Trader',
      r: parsed.r === 'admin' ? 'admin' : 'user',
      st: USER_STATUSES.includes(parsed.st as UserStatus) ? (parsed.st as UserStatus) : 'active',
      av: typeof parsed.av === 'string' ? parsed.av : null,
      bio: typeof parsed.bio === 'string' ? parsed.bio : null,
      ev: parsed.ev ? 1 : 0,
      exp: parsed.exp,
      iat: typeof parsed.iat === 'number' ? parsed.iat : nowMs,
      jti: typeof parsed.jti === 'string' ? parsed.jti : '',
    };
  } catch {
    return null;
  }
}

export function sanitizeUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed.slice(0, 512);
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 512);
    }
  } catch {
    return null;
  }
  return null;
}

const SAFE_AVATAR_DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/;
export const MAX_AVATAR_DATA_URL_LEN = 160_000;

export function sanitizeAvatarUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length <= MAX_AVATAR_DATA_URL_LEN && SAFE_AVATAR_DATA_URL_RE.test(trimmed)) {
    return trimmed;
  }
  return sanitizeUrl(trimmed);
}

export function getClientIp(req: Request): string {
  const cf = req.headers.get('cf-connecting-ip');
  if (cf) return cf.trim().slice(0, 64);
  const xff = req.headers.get('x-forwarded-for');
  if (xff) return xff.split(',')[0].trim().slice(0, 64);
  return 'unknown';
}

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email) && email.length <= 190;
}

export function isValidUsername(username: string): boolean {
  return USERNAME_RE.test(username);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex) return false;
  try {
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function toIso(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString();
  const s = String(val);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)) {
    return s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z');
  }
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function toMysqlDateTime(date: Date): string {
  return date.toISOString().slice(0, 23).replace('T', ' ');
}

export function mapDbUserToAuthUser(row: Record<string, any>): AuthUser {
  return {
    id: String(row.id),
    username: String(row.username),
    email: String(row.email),
    fullName: String(row.full_name || row.username),
    role: row.role === 'admin' ? 'admin' : 'user',
    status: USER_STATUSES.includes(row.status) ? row.status : 'active',
    avatarUrl: sanitizeAvatarUrl(row.avatar_url ? String(row.avatar_url) : null),
    bio: row.bio ? String(row.bio) : null,
    emailVerified: Boolean(Number(row.email_verified || 0)),
    lastLoginAt: toIso(row.last_login_at),
    createdAt: toIso(row.created_at) || new Date().toISOString(),
    updatedAt: toIso(row.updated_at) || new Date().toISOString(),
  };
}

function mapDbUserToPublicProfile(row: Record<string, any>): PublicUserProfile {
  const role: UserRole = row.role === 'admin' ? 'admin' : 'user';
  return {
    id: String(row.id),
    username: String(row.username || 'trader'),
    fullName: String(row.full_name || row.username || 'Trader'),
    role,
    avatarUrl: sanitizeAvatarUrl(row.avatar_url ? String(row.avatar_url) : null),
    bio: row.bio ? String(row.bio) : null,
    joinedAt: toIso(row.created_at) || new Date().toISOString(),
    messageCount: 0,
    isVerified: role === 'admin',
  };
}

export async function getPublicUserProfile(
  env: Env | undefined,
  userId: string
): Promise<PublicUserProfile | null> {
  const cleanId = String(userId || '').trim();
  if (!cleanId || cleanId.length > 64) return null;
  const res = await runMysqlOperation(env, async (pool) => {
    const [rows] = await pool.query(
      `SELECT id, username, full_name, role, status, avatar_url, bio, created_at
       FROM mfx_users
       WHERE id = ? AND status = 'active'
       LIMIT 1`,
      [cleanId]
    );
    if (Array.isArray(rows) && rows[0]) {
      return mapDbUserToPublicProfile(rows[0] as Record<string, any>);
    }
    return null;
  });
  if (res.usedMysql) return res.value;
  const state = await loadFallbackState(env);
  const found = state.users.find((u) => u.id === cleanId && u.status === 'active');
  return found ? mapDbUserToPublicProfile(found) : null;
}

export async function getPublicUserProfilesMap(
  env: Env | undefined,
  userIds: string[]
): Promise<Map<string, PublicUserProfile>> {
  const result = new Map<string, PublicUserProfile>();
  const unique = Array.from(
    new Set(userIds.map((id) => String(id || '').trim()).filter((id) => id && id.length <= 64))
  ).slice(0, 120);
  if (unique.length === 0) return result;

  const res = await runMysqlOperation(env, async (pool) => {
    const placeholders = unique.map(() => '?').join(', ');
    const [rows] = await pool.query(
      `SELECT id, username, full_name, role, avatar_url, bio, created_at
       FROM mfx_users
       WHERE id IN (${placeholders})`,
      unique
    );
    const map = new Map<string, PublicUserProfile>();
    if (Array.isArray(rows)) {
      for (const row of rows) {
        const profile = mapDbUserToPublicProfile(row as Record<string, any>);
        map.set(profile.id, profile);
      }
    }
    return map;
  });
  if (res.usedMysql) return res.value;

  const idSet = new Set(unique);
  const state = await loadFallbackState(env);
  for (const u of state.users) {
    if (idSet.has(u.id)) {
      result.set(u.id, mapDbUserToPublicProfile(u));
    }
  }
  return result;
}

export function parseCookieHeader(cookieHeader: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

export function extractRequestToken(req: Request): { token: string | null; source: 'bearer' | 'cookie' | null } {
  const authHeader = (req.headers.get('authorization') || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.length >= 20) return { token, source: 'bearer' };
  }
  const cookies = parseCookieHeader(req.headers.get('cookie'));
  const cookieToken = cookies[AUTH_COOKIE_NAME];
  if (cookieToken && cookieToken.length >= 20) {
    return { token: cookieToken, source: 'cookie' };
  }
  return { token: null, source: null };
}

export function isHttpsRequest(req?: Request): boolean {
  if (!req) return true;
  const proto = (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  if (proto === 'https') return true;
  if (proto === 'http') return false;
  const cfVisitor = req.headers.get('cf-visitor');
  if (cfVisitor) {
    try {
      const parsed = JSON.parse(cfVisitor) as { scheme?: string };
      if (parsed?.scheme === 'https') return true;
      if (parsed?.scheme === 'http') return false;
    } catch {
      // ignore malformed header
    }
  }
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

export function isCrossSiteIframeRequest(req?: Request): boolean {
  if (!req) return false;
  if (req.headers.get('x-mfx-bridge') === '1') return true;
  const dest = (req.headers.get('sec-fetch-dest') || '').trim().toLowerCase();
  const site = (req.headers.get('sec-fetch-site') || '').trim().toLowerCase();
  return dest === 'iframe' || site === 'cross-site';
}

function getCookieAttributes(req?: Request): string {
  if (!isHttpsRequest(req)) {
    return 'Path=/; HttpOnly; SameSite=Lax';
  }
  return 'Path=/; HttpOnly; Secure; SameSite=None; Partitioned';
}

export function buildSessionCookie(token: string, maxAgeSeconds: number, req?: Request): string {
  return `${AUTH_COOKIE_NAME}=${encodeURIComponent(token)}; ${getCookieAttributes(req)}; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}`;
}

export function buildClearSessionCookie(req?: Request): string {
  return `${AUTH_COOKIE_NAME}=; ${getCookieAttributes(req)}; Max-Age=0`;
}

export function checkRateLimit(key: string, maxAttempts: number, windowMinutes: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const windowMs = Math.max(1, windowMinutes) * 60_000;
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= maxAttempts) {
    return { allowed: false, retryAfterSec: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordFailedAttempt(key: string, windowMinutes: number): void {
  const now = Date.now();
  const windowMs = Math.max(1, windowMinutes) * 60_000;
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + windowMs });
  } else {
    entry.count += 1;
  }
}

export function clearFailedAttempts(key: string): void {
  loginAttempts.delete(key);
}

export async function logAudit(
  env: Env | undefined,
  entry: {
    actorUserId?: string | null;
    actorEmail?: string | null;
    action: string;
    targetType?: string | null;
    targetId?: string | null;
    details?: Record<string, unknown> | null;
    ipAddress?: string | null;
  }
): Promise<void> {
  const id = generateId('aud');
  const now = new Date();
  try {
    const res = await runMysqlOperation(
      env,
      async (pool) => {
        await pool.query(
          `INSERT INTO mfx_audit_logs (id, actor_user_id, actor_email, action, target_type, target_id, details_json, ip_address, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            id,
            entry.actorUserId || null,
            entry.actorEmail || null,
            entry.action.slice(0, 100),
            entry.targetType ? entry.targetType.slice(0, 60) : null,
            entry.targetId ? entry.targetId.slice(0, 120) : null,
            entry.details ? JSON.stringify(entry.details) : null,
            entry.ipAddress ? entry.ipAddress.slice(0, 64) : null,
            toMysqlDateTime(now),
          ]
        );
        return true;
      },
      { maxRetries: 0 }
    );
    if (res.usedMysql) return;
  } catch {
    // Non-fatal: audit logging must never break login/register/account mutations
  }
  if (resolveMysqlConfig(env).configured) {
    return;
  }
  try {
    const state = await loadFallbackState(env);
    state.auditLogs.unshift({
      id,
      actorUserId: entry.actorUserId || null,
      actorEmail: entry.actorEmail || null,
      action: entry.action.slice(0, 100),
      targetType: entry.targetType || null,
      targetId: entry.targetId || null,
      details: entry.details || null,
      ipAddress: entry.ipAddress || null,
      createdAt: now.toISOString(),
    });
    if (state.auditLogs.length > 500) {
      state.auditLogs = state.auditLogs.slice(0, 500);
    }
    await saveFallbackState(env);
  } catch {
    // Non-fatal fallback audit failure
  }
}

export async function getPlatformSettings(env?: Env): Promise<AppPlatformSettings> {
  if (cachedPlatformSettings && Date.now() - cachedPlatformSettings.at < SETTINGS_CACHE_TTL_MS) {
    return cachedPlatformSettings.value;
  }
  try {
    const res = await runMysqlOperation(env, async (pool) => {
      const [rows] = await pool.query(
        `SELECT setting_value FROM mfx_app_settings WHERE setting_key = ? LIMIT 1`,
        ['platform_settings']
      );
      if (Array.isArray(rows) && rows[0]) {
        const raw = (rows[0] as any).setting_value;
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        return mergePlatformSettings(DEFAULT_APP_SETTINGS, parsed);
      }
      return JSON.parse(JSON.stringify(DEFAULT_APP_SETTINGS)) as AppPlatformSettings;
    });
    if (res.usedMysql) {
      cachedPlatformSettings = { value: res.value, at: Date.now() };
      return res.value;
    }
  } catch {
    if (cachedPlatformSettings) return cachedPlatformSettings.value;
  }
  if (cachedPlatformSettings && resolveMysqlConfig(env).configured) {
    return cachedPlatformSettings.value;
  }
  const state = await loadFallbackState(env);
  return mergePlatformSettings(DEFAULT_APP_SETTINGS, state.settings);
}

export function mergePlatformSettings(
  base: AppPlatformSettings,
  patch: Partial<AppPlatformSettings> | Record<string, any> | null | undefined
): AppPlatformSettings {
  const src = patch || {};
  const defaultRole = 'user' as const;

  return {
    brand: {
      appName: String(src.brand?.appName ?? base.brand.appName).trim().slice(0, 60) || 'MasterFX',
      tagline: String(src.brand?.tagline ?? base.brand.tagline).trim().slice(0, 160),
      supportEmail: String(src.brand?.supportEmail ?? base.brand.supportEmail).trim().slice(0, 120),
      termsUrl: sanitizeUrl(src.brand?.termsUrl) || base.brand.termsUrl,
      privacyUrl: sanitizeUrl(src.brand?.privacyUrl) || base.brand.privacyUrl,
      announcementTickerEnabled: Boolean(
        src.brand?.announcementTickerEnabled ?? base.brand.announcementTickerEnabled
      ),
    },
    maintenance: {
      enabled: Boolean(src.maintenance?.enabled ?? base.maintenance.enabled),
      title: String(src.maintenance?.title ?? base.maintenance.title).trim().slice(0, 120),
      message: String(src.maintenance?.message ?? base.maintenance.message).trim().slice(0, 500),
      allowAdminBypass: Boolean(src.maintenance?.allowAdminBypass ?? base.maintenance.allowAdminBypass),
    },
    authPolicy: {
      allowRegistration: Boolean(src.authPolicy?.allowRegistration ?? base.authPolicy.allowRegistration),
      requireEmailVerification: Boolean(
        src.authPolicy?.requireEmailVerification ?? base.authPolicy.requireEmailVerification
      ),
      defaultRole,
      sessionTtlHours: Math.max(
        1,
        Math.min(720, Number(src.authPolicy?.sessionTtlHours ?? base.authPolicy.sessionTtlHours) || 168)
      ),
      maxLoginAttempts: Math.max(
        3,
        Math.min(30, Number(src.authPolicy?.maxLoginAttempts ?? base.authPolicy.maxLoginAttempts) || 8)
      ),
      lockoutMinutes: Math.max(
        1,
        Math.min(120, Number(src.authPolicy?.lockoutMinutes ?? base.authPolicy.lockoutMinutes) || 15)
      ),
      allowGuestChartAccess: Boolean(
        src.authPolicy?.allowGuestChartAccess ?? base.authPolicy.allowGuestChartAccess
      ),
    },
    menus: {
      chart: Boolean(src.menus?.chart ?? base.menus.chart),
      signals: Boolean(src.menus?.signals ?? base.menus.signals),
      news: Boolean(src.menus?.news ?? base.menus.news),
      calendar: Boolean(src.menus?.calendar ?? base.menus.calendar),
      tv: Boolean(src.menus?.tv ?? base.menus.tv),
      journal: Boolean(src.menus?.journal ?? base.menus.journal),
      messages: Boolean(src.menus?.messages ?? base.menus.messages),
      account: Boolean(src.menus?.account ?? base.menus.account),
      donation: Boolean(src.menus?.donation ?? base.menus.donation),
      aiAssistant: Boolean(src.menus?.aiAssistant ?? base.menus.aiAssistant),
      backtest: Boolean(src.menus?.backtest ?? base.menus.backtest),
      metatrader: Boolean(src.menus?.metatrader ?? base.menus.metatrader),
      vpsAutotrade: Boolean(src.menus?.vpsAutotrade ?? base.menus.vpsAutotrade),
      pwaInstall: Boolean(src.menus?.pwaInstall ?? base.menus.pwaInstall),
    },
  };
}

export async function savePlatformSettings(
  env: Env | undefined,
  next: AppPlatformSettings,
  updatedBy: string
): Promise<AppPlatformSettings> {
  const cleaned = mergePlatformSettings(DEFAULT_APP_SETTINGS, next);
  const res = await runMysqlOperation(env, async (pool) => {
    await pool.query(
      `INSERT INTO mfx_app_settings (setting_key, setting_value, updated_by, updated_at)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by = VALUES(updated_by), updated_at = VALUES(updated_at)`,
      ['platform_settings', JSON.stringify(cleaned), updatedBy, toMysqlDateTime(new Date())]
    );
    return cleaned;
  });
  if (res.usedMysql) {
    cachedPlatformSettings = { value: cleaned, at: Date.now() };
    return cleaned;
  }
  const state = await loadFallbackState(env);
  state.settings = cleaned;
  cachedPlatformSettings = { value: cleaned, at: Date.now() };
  await saveFallbackState(env);
  return cleaned;
}

export async function hasAnyAdmin(env?: Env): Promise<boolean> {
  if (cachedHasAnyAdmin && Date.now() - cachedHasAnyAdmin.at < HAS_ADMIN_CACHE_TTL_MS) {
    return cachedHasAnyAdmin.value;
  }
  try {
    const res = await runMysqlOperation(env, async (pool) => {
      const [rows] = await pool.query(
        `SELECT COUNT(*) AS cnt FROM mfx_users WHERE role = 'admin'`
      );
      const cnt = Array.isArray(rows) && rows[0] ? Number((rows[0] as any).cnt || 0) : 0;
      return cnt > 0;
    });
    if (res.usedMysql) {
      cachedHasAnyAdmin = { value: res.value, at: Date.now() };
      return res.value;
    }
  } catch {
    if (cachedHasAnyAdmin) return cachedHasAnyAdmin.value;
  }
  if (cachedHasAnyAdmin && resolveMysqlConfig(env).configured) {
    return cachedHasAnyAdmin.value;
  }
  const state = await loadFallbackState(env);
  return state.users.some((u) => u.role === 'admin');
}

export async function countAdmins(env?: Env): Promise<number> {
  const res = await runMysqlOperation(env, async (pool) => {
    const [rows] = await pool.query(
      `SELECT COUNT(*) AS cnt FROM mfx_users WHERE role = 'admin' AND status = 'active'`
    );
    return Array.isArray(rows) && rows[0] ? Number((rows[0] as any).cnt || 0) : 0;
  });
  if (res.usedMysql) return res.value;
  const state = await loadFallbackState(env);
  return state.users.filter((u) => u.role === 'admin' && u.status === 'active').length;
}

export async function findUserRowByEmailOrUsername(
  env: Env | undefined,
  identifier: string
): Promise<LocalUserRecord | null> {
  const normalized = identifier.trim().toLowerCase();
  const res = await runMysqlOperation(env, async (pool) => {
    const [rows] = await pool.query(
      `SELECT * FROM mfx_users WHERE LOWER(email) = ? OR LOWER(username) = ? LIMIT 1`,
      [normalized, normalized]
    );
    if (Array.isArray(rows) && rows[0]) return rows[0] as LocalUserRecord;
    return null;
  });
  if (res.usedMysql) return res.value;
  const state = await loadFallbackState(env);
  return (
    state.users.find(
      (u) => u.email.toLowerCase() === normalized || u.username.toLowerCase() === normalized
    ) || null
  );
}

export function isDuplicateEntryError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = String((err as any).code || '').toUpperCase();
  const errno = Number((err as any).errno || 0);
  const msg = String((err as any).message || '').toLowerCase();
  return code === 'ER_DUP_ENTRY' || errno === 1062 || msg.includes('duplicate entry');
}

export async function checkDuplicateEmailOrUsername(
  env: Env | undefined,
  email: string,
  username: string
): Promise<'email' | 'username' | null> {
  const normEmail = email.trim().toLowerCase();
  const normUser = username.trim().toLowerCase();
  const res = await runMysqlOperation(
    env,
    async (pool) => {
      const [rows] = await pool.query(
        `SELECT email, username FROM mfx_users WHERE LOWER(email) = ? OR LOWER(username) = ? LIMIT 1`,
        [normEmail, normUser]
      );
      if (Array.isArray(rows) && rows[0]) {
        const row = rows[0] as Record<string, any>;
        if (String(row.email || '').trim().toLowerCase() === normEmail) return 'email' as const;
        return 'username' as const;
      }
      return null;
    },
    { maxRetries: 1 }
  );
  if (res.usedMysql) return res.value;
  const state = await loadFallbackState(env);
  if (state.users.some((u) => u.email.toLowerCase() === normEmail)) return 'email';
  if (state.users.some((u) => u.username.toLowerCase() === normUser)) return 'username';
  return null;
}

export async function findUserRowById(env: Env | undefined, id: string): Promise<LocalUserRecord | null> {
  const res = await runMysqlOperation(env, async (pool) => {
    const [rows] = await pool.query(`SELECT * FROM mfx_users WHERE id = ? LIMIT 1`, [id]);
    if (Array.isArray(rows) && rows[0]) return rows[0] as LocalUserRecord;
    return null;
  });
  if (res.usedMysql) return res.value;
  const state = await loadFallbackState(env);
  return state.users.find((u) => u.id === id) || null;
}

export async function touchUserLastLogin(
  env: Env | undefined,
  userId: string,
  at: Date = new Date()
): Promise<void> {
  const tsMysql = toMysqlDateTime(at);
  try {
    const res = await runMysqlOperation(
      env,
      async (pool) => {
        await pool.query(
          `UPDATE mfx_users SET last_login_at = ?, updated_at = ? WHERE id = ?`,
          [tsMysql, tsMysql, userId]
        );
        return true;
      },
      { maxRetries: 0 }
    );
    if (res.usedMysql) return;
  } catch {
    // Non-fatal: login already succeeded and session is persisted
  }
  if (resolveMysqlConfig(env).configured) {
    return;
  }
  try {
    const state = await loadFallbackState(env);
    const idx = state.users.findIndex((u) => u.id === userId);
    if (idx !== -1) {
      state.users[idx].last_login_at = at.toISOString();
      state.users[idx].updated_at = at.toISOString();
      await saveFallbackState(env);
    }
  } catch {
    // non-fatal
  }
}

export async function createUserRecord(
  env: Env | undefined,
  input: {
    username: string;
    email: string;
    fullName: string;
    password: string;
    role: UserRole;
    status: UserStatus;
    bio?: string | null;
    avatarUrl?: string | null;
    emailVerified?: boolean;
  }
): Promise<AuthUser> {
  const now = new Date();
  const record: LocalUserRecord = {
    id: generateId('usr'),
    username: input.username.trim(),
    email: input.email.trim().toLowerCase(),
    full_name: input.fullName.trim().slice(0, 120),
    password_hash: hashPassword(input.password),
    role: input.role,
    status: input.status,
    avatar_url: sanitizeAvatarUrl(input.avatarUrl) || null,
    bio: input.bio ? input.bio.trim().slice(0, 500) : null,
    email_verified: input.emailVerified ? 1 : 0,
    last_login_at: null,
    created_at: toMysqlDateTime(now),
    updated_at: toMysqlDateTime(now),
  };

  const mapped = mapDbUserToAuthUser(record);
  const res = await runMysqlOperation(env, async (pool) => {
    await pool.query(
      `INSERT INTO mfx_users (
        id, username, email, full_name, password_hash, role, status,
        avatar_url, bio, email_verified, last_login_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.id,
        record.username,
        record.email,
        record.full_name,
        record.password_hash,
        record.role,
        record.status,
        record.avatar_url,
        record.bio,
        record.email_verified,
        null,
        record.created_at,
        record.updated_at,
      ]
    );
    return mapped;
  });
  cachedHasAnyAdmin = null;
  if (res.usedMysql) return res.value;

  const state = await loadFallbackState(env);
  state.users.unshift({
    ...record,
    created_at: now.toISOString(),
    updated_at: now.toISOString(),
  });
  await saveFallbackState(env);
  return mapped;
}

export async function updateUserRecord(
  env: Env | undefined,
  userId: string,
  patch: {
    username?: string;
    email?: string;
    fullName?: string;
    password?: string;
    role?: UserRole;
    status?: UserStatus;
    avatarUrl?: string | null;
    bio?: string | null;
    emailVerified?: boolean;
    lastLoginAt?: Date;
  }
): Promise<AuthUser | null> {
  const existing = await findUserRowById(env, userId);
  if (!existing) return null;

  const now = new Date();
  const next: LocalUserRecord = {
    ...existing,
    username: patch.username !== undefined ? patch.username.trim() : existing.username,
    email: patch.email !== undefined ? patch.email.trim().toLowerCase() : existing.email,
    full_name: patch.fullName !== undefined ? patch.fullName.trim().slice(0, 120) : existing.full_name,
    password_hash: patch.password ? hashPassword(patch.password) : existing.password_hash,
    role: patch.role ?? existing.role,
    status: patch.status ?? existing.status,
    avatar_url:
      patch.avatarUrl !== undefined ? sanitizeAvatarUrl(patch.avatarUrl) : existing.avatar_url,
    bio: patch.bio !== undefined ? (patch.bio ? patch.bio.trim().slice(0, 500) : null) : existing.bio,
    email_verified:
      patch.emailVerified !== undefined ? (patch.emailVerified ? 1 : 0) : existing.email_verified,
    last_login_at: patch.lastLoginAt ? toMysqlDateTime(patch.lastLoginAt) : existing.last_login_at,
    updated_at: toMysqlDateTime(now),
  };

  const res = await runMysqlOperation(env, async (pool) => {
    await pool.query(
      `UPDATE mfx_users SET
        username = ?, email = ?, full_name = ?, password_hash = ?, role = ?, status = ?,
        avatar_url = ?, bio = ?, email_verified = ?, last_login_at = ?, updated_at = ?
       WHERE id = ?`,
      [
        next.username,
        next.email,
        next.full_name,
        next.password_hash,
        next.role,
        next.status,
        next.avatar_url,
        next.bio,
        next.email_verified,
        next.last_login_at,
        next.updated_at,
        userId,
      ]
    );
    return mapDbUserToAuthUser(next);
  });
  invalidateSessionCacheForUser(userId);
  cachedHasAnyAdmin = null;
  if (res.usedMysql) return res.value;

  const state = await loadFallbackState(env);
  const idx = state.users.findIndex((u) => u.id === userId);
  if (idx === -1) return null;
  state.users[idx] = {
    ...next,
    last_login_at: patch.lastLoginAt ? patch.lastLoginAt.toISOString() : existing.last_login_at,
    updated_at: now.toISOString(),
  };
  await saveFallbackState(env);
  return mapDbUserToAuthUser(state.users[idx]);
}

export async function deleteUserRecord(env: Env | undefined, userId: string): Promise<boolean> {
  const res = await runMysqlOperation(env, async (pool) => {
    const [result] = await pool.query(`DELETE FROM mfx_users WHERE id = ?`, [userId]);
    return Number((result as any)?.affectedRows || 0) > 0;
  });
  invalidateSessionCacheForUser(userId);
  cachedHasAnyAdmin = null;
  if (res.usedMysql) return res.value;
  const state = await loadFallbackState(env);
  const prevLen = state.users.length;
  state.users = state.users.filter((u) => u.id !== userId);
  state.sessions = state.sessions.filter((s) => s.user_id !== userId);
  if (state.users.length !== prevLen) {
    await saveFallbackState(env);
    return true;
  }
  return false;
}

export async function createSession(
  env: Env | undefined,
  userId: string,
  req: Request,
  ttlHours: number,
  userSnapshot?: AuthUser
): Promise<{ token: string; expiresAt: Date; maxAgeSeconds: number }> {
  const now = new Date();
  const maxAgeSeconds = Math.max(3600, Math.floor(ttlHours * 3600));
  const expiresAt = new Date(now.getTime() + maxAgeSeconds * 1000);
  const signingSecret = getSessionSigningSecret(env);

  let token: string;
  if (signingSecret && userSnapshot) {
    token = signSessionTokenPayload(
      {
        v: 2,
        uid: userSnapshot.id,
        u: userSnapshot.username,
        em: userSnapshot.email,
        fn: userSnapshot.fullName,
        r: userSnapshot.role,
        st: userSnapshot.status,
        av: userSnapshot.avatarUrl,
        bio: userSnapshot.bio,
        ev: userSnapshot.emailVerified ? 1 : 0,
        exp: expiresAt.getTime(),
        iat: now.getTime(),
        jti: crypto.randomBytes(12).toString('base64url'),
      },
      signingSecret
    );
  } else {
    token = generateSessionToken();
  }

  const tokenHash = hashSessionToken(token);
  const ip = getClientIp(req);
  const userAgent = (req.headers.get('user-agent') || '').slice(0, 500) || null;

  const res = await runMysqlOperation(env, async (pool) => {
    await pool.query(
      `INSERT INTO mfx_sessions (token_hash, user_id, ip_address, user_agent, expires_at, created_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      [tokenHash, userId, ip, userAgent, toMysqlDateTime(expiresAt), toMysqlDateTime(now)]
    );
    return { token, expiresAt, maxAgeSeconds };
  });
  if (userSnapshot) {
    setCachedSession(tokenHash, userSnapshot, expiresAt.getTime());
  }
  if (res.usedMysql) return res.value;

  const state = await loadFallbackState(env);
  state.sessions.unshift({
    token_hash: tokenHash,
    user_id: userId,
    ip_address: ip,
    user_agent: userAgent,
    expires_at: expiresAt.toISOString(),
    created_at: now.toISOString(),
    revoked_at: null,
  });
  await saveFallbackState(env);
  return { token, expiresAt, maxAgeSeconds };
}

export async function revokeSessionToken(env: Env | undefined, token: string): Promise<void> {
  const tokenHash = hashSessionToken(token);
  markTokenHashRevoked(tokenHash);
  const res = await runMysqlOperation(env, async (pool) => {
    await pool.query(
      `UPDATE mfx_sessions SET revoked_at = ? WHERE token_hash = ?`,
      [toMysqlDateTime(new Date()), tokenHash]
    );
    return true;
  });
  if (res.usedMysql) return;
  const state = await loadFallbackState(env);
  const found = state.sessions.find((s) => s.token_hash === tokenHash);
  if (found) {
    found.revoked_at = new Date().toISOString();
    await saveFallbackState(env);
  }
}

export async function revokeSessionByPrefix(env: Env | undefined, prefix: string): Promise<boolean> {
  if (!prefix || prefix.length < 8) return false;
  invalidateSessionCacheByPrefix(prefix);
  const res = await runMysqlOperation(env, async (pool) => {
    const [result] = await pool.query(
      `UPDATE mfx_sessions SET revoked_at = ? WHERE token_hash LIKE ? AND revoked_at IS NULL`,
      [toMysqlDateTime(new Date()), `${prefix}%`]
    );
    return Number((result as any)?.affectedRows || 0) > 0;
  });
  if (res.usedMysql) return res.value;
  const state = await loadFallbackState(env);
  let changed = false;
  for (const s of state.sessions) {
    if (s.token_hash.startsWith(prefix) && !s.revoked_at) {
      s.revoked_at = new Date().toISOString();
      markTokenHashRevoked(s.token_hash);
      changed = true;
    }
  }
  if (changed) await saveFallbackState(env);
  return changed;
}

export async function revokeAllUserSessions(env: Env | undefined, userId: string): Promise<number> {
  invalidateSessionCacheForUser(userId);
  const res = await runMysqlOperation(env, async (pool) => {
    const [result] = await pool.query(
      `UPDATE mfx_sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL`,
      [toMysqlDateTime(new Date()), userId]
    );
    return Number((result as any)?.affectedRows || 0);
  });
  if (res.usedMysql) return res.value;
  const state = await loadFallbackState(env);
  let count = 0;
  for (const s of state.sessions) {
    if (s.user_id === userId && !s.revoked_at) {
      s.revoked_at = new Date().toISOString();
      markTokenHashRevoked(s.token_hash);
      count += 1;
    }
  }
  if (count > 0) await saveFallbackState(env);
  return count;
}

export interface AuthCheckResult {
  auth: { user: AuthUser; token: string; source: 'bearer' | 'cookie'; expiresAtMs?: number } | null;
  transientError: boolean;
}

function mapVerifiedPayloadToUser(verified: SignedSessionPayload): AuthUser {
  const createdIso = new Date(verified.iat).toISOString();
  return {
    id: verified.uid,
    username: verified.u,
    email: verified.em,
    fullName: verified.fn,
    role: verified.r,
    status: verified.st,
    avatarUrl: verified.av,
    bio: verified.bio,
    emailVerified: Boolean(verified.ev),
    lastLoginAt: createdIso,
    createdAt: createdIso,
    updatedAt: createdIso,
  };
}

export async function refreshSessionIfExpiringSoon(
  env: Env | undefined,
  auth: { user: AuthUser; token: string; source: 'bearer' | 'cookie'; expiresAtMs?: number },
  ttlHours: number
): Promise<{ renewed: boolean; maxAgeSeconds: number }> {
  const totalMs = Math.max(3600, Math.floor(ttlHours * 3600)) * 1000;
  const now = Date.now();
  const remainingMs = typeof auth.expiresAtMs === 'number' ? auth.expiresAtMs - now : totalMs;
  if (remainingMs > totalMs * 0.5) {
    return { renewed: false, maxAgeSeconds: Math.floor(totalMs / 1000) };
  }

  const maxAgeSeconds = Math.floor(totalMs / 1000);
  const newExpiresAt = new Date(now + totalMs);
  const tokenHash = hashSessionToken(auth.token);

  try {
    const res = await runMysqlOperation(
      env,
      async (pool) => {
        await pool.query(
          `UPDATE mfx_sessions SET expires_at = ? WHERE token_hash = ? AND revoked_at IS NULL`,
          [toMysqlDateTime(newExpiresAt), tokenHash]
        );
        return true;
      },
      { maxRetries: 2 }
    );
    if (res.usedMysql) {
      return { renewed: true, maxAgeSeconds };
    }
    const state = await loadFallbackState(env);
    const sess = state.sessions.find((s) => s.token_hash === tokenHash && !s.revoked_at);
    if (sess) {
      sess.expires_at = newExpiresAt.toISOString();
      await saveFallbackState(env);
      return { renewed: true, maxAgeSeconds };
    }
  } catch {
    // non-fatal renewal failure
  }
  return { renewed: false, maxAgeSeconds };
}

export async function getAuthenticatedUserDetailed(
  req: Request,
  env?: Env
): Promise<AuthCheckResult> {
  const { token, source } = extractRequestToken(req);
  if (!token || !source) return { auth: null, transientError: false };
  const tokenHash = hashSessionToken(token);
  if (revokedTokenHashes.has(tokenHash)) return { auth: null, transientError: false };
  const now = Date.now();

  // Fast path: serve recently verified active session from bounded in-memory cache
  const cached = getCachedSession(tokenHash, now);
  if (cached) {
    return {
      auth: {
        user: cached.user,
        token,
        source,
        expiresAtMs: cached.expiresAtMs,
      },
      transientError: false,
    };
  }

  const verifiedSigned = verifySignedSessionToken(token, getSessionSigningSecret(env), now);

  try {
    const dbRes = await runMysqlOperation<AuthCheckResult>(
      env,
      async (pool) => {
        const [rows] = await pool.query(
          `SELECT u.*, s.expires_at, s.revoked_at
           FROM mfx_sessions s
           INNER JOIN mfx_users u ON u.id = s.user_id
           WHERE s.token_hash = ? LIMIT 1`,
          [tokenHash]
        );
        if (Array.isArray(rows) && rows[0]) {
          const row = rows[0] as Record<string, any>;
          if (row.revoked_at) {
            markTokenHashRevoked(tokenHash);
            return { auth: null, transientError: false };
          }
          const exp = toIso(row.expires_at);
          const expMs = exp ? new Date(exp).getTime() : 0;
          if (!exp || expMs <= now) return { auth: null, transientError: false };
          if (row.status !== 'active') return { auth: null, transientError: false };
          const user = mapDbUserToAuthUser(row);
          setCachedSession(tokenHash, user, expMs);
          return {
            auth: { user, token, source, expiresAtMs: expMs },
            transientError: false,
          };
        }

        // Session row absent (e.g., created during brief fallback/isolate switch): accept valid signed token if user is active
        if (verifiedSigned && verifiedSigned.st === 'active') {
          const [userRows] = await pool.query(
            `SELECT * FROM mfx_users WHERE id = ? LIMIT 1`,
            [verifiedSigned.uid]
          );
          if (Array.isArray(userRows) && userRows[0]) {
            const uRow = userRows[0] as Record<string, any>;
            if (uRow.status !== 'active') return { auth: null, transientError: false };
            const user = mapDbUserToAuthUser(uRow);
            setCachedSession(tokenHash, user, verifiedSigned.exp);
            return {
              auth: {
                user,
                token,
                source,
                expiresAtMs: verifiedSigned.exp,
              },
              transientError: false,
            };
          }
          const user = mapVerifiedPayloadToUser(verifiedSigned);
          setCachedSession(tokenHash, user, verifiedSigned.exp);
          return {
            auth: {
              user,
              token,
              source,
              expiresAtMs: verifiedSigned.exp,
            },
            transientError: false,
          };
        }

        return { auth: null, transientError: false };
      },
      { maxRetries: 1 }
    );

    if (dbRes.usedMysql) {
      return dbRes.value;
    }
  } catch {
    // Transient MySQL query/connection error after retry — never falsely kick out a valid session
    if (verifiedSigned && verifiedSigned.st === 'active') {
      const user = mapVerifiedPayloadToUser(verifiedSigned);
      return {
        auth: { user, token, source, expiresAtMs: verifiedSigned.exp },
        transientError: false,
      };
    }
    return { auth: null, transientError: true };
  }

  let state;
  try {
    state = await loadFallbackState(env);
  } catch {
    if (verifiedSigned && verifiedSigned.st === 'active') {
      return {
        auth: { user: mapVerifiedPayloadToUser(verifiedSigned), token, source, expiresAtMs: verifiedSigned.exp },
        transientError: false,
      };
    }
    return { auth: null, transientError: true };
  }

  const sess = state.sessions.find((s) => s.token_hash === tokenHash);
  if (sess) {
    if (sess.revoked_at) return { auth: null, transientError: false };
    const expMs = new Date(sess.expires_at).getTime();
    if (!Number.isFinite(expMs) || expMs <= now) return { auth: null, transientError: false };
    const userRow = state.users.find((u) => u.id === sess.user_id);
    if (!userRow || userRow.status !== 'active') return { auth: null, transientError: false };
    const user = mapDbUserToAuthUser(userRow);
    setCachedSession(tokenHash, user, expMs);
    return {
      auth: { user, token, source, expiresAtMs: expMs },
      transientError: false,
    };
  }

  // Stateless HMAC-SHA256 fallback for Cloudflare Workers isolate switches/cold starts
  if (!verifiedSigned) {
    // If MySQL is configured but temporarily unreachable (pool === null),
    // treat missing fallback session as transient error rather than kicking the user out.
    if (resolveMysqlConfig(env).configured) {
      return { auth: null, transientError: true };
    }
    return { auth: null, transientError: false };
  }
  const existingUser = state.users.find((u) => u.id === verifiedSigned.uid);
  if (existingUser) {
    if (existingUser.status !== 'active') return { auth: null, transientError: false };
    const user = mapDbUserToAuthUser(existingUser);
    return {
      auth: { user, token, source, expiresAtMs: verifiedSigned.exp },
      transientError: false,
    };
  }
  if (verifiedSigned.st !== 'active') return { auth: null, transientError: false };
  return {
    auth: { user: mapVerifiedPayloadToUser(verifiedSigned), token, source, expiresAtMs: verifiedSigned.exp },
    transientError: false,
  };
}

export async function getAuthenticatedUser(
  req: Request,
  env?: Env
): Promise<{ user: AuthUser; token: string; source: 'bearer' | 'cookie' } | null> {
  const { auth } = await getAuthenticatedUserDetailed(req, env);
  return auth ? { user: auth.user, token: auth.token, source: auth.source } : null;
}

export async function listUsers(
  env: Env | undefined,
  params: {
    search?: string;
    role?: string;
    status?: string;
    page?: number;
    pageSize?: number;
  }
): Promise<{ users: AuthUser[]; total: number; page: number; pageSize: number }> {
  const page = Math.max(1, Number(params.page) || 1);
  const pageSize = Math.max(5, Math.min(100, Number(params.pageSize) || 25));
  const offset = (page - 1) * pageSize;
  const search = (params.search || '').trim().toLowerCase();
  const roleFilter = USER_ROLES.includes(params.role as UserRole) ? (params.role as UserRole) : '';
  const statusFilter = USER_STATUSES.includes(params.status as UserStatus) ? (params.status as UserStatus) : '';

  const res = await runMysqlOperation(env, async (pool) => {
    const where: string[] = [];
    const args: unknown[] = [];
    if (search) {
      where.push('(LOWER(username) LIKE ? OR LOWER(email) LIKE ? OR LOWER(full_name) LIKE ?)');
      const like = `%${search}%`;
      args.push(like, like, like);
    }
    if (roleFilter) {
      where.push('role = ?');
      args.push(roleFilter);
    }
    if (statusFilter) {
      where.push('status = ?');
      args.push(statusFilter);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const [countRows] = await pool.query(`SELECT COUNT(*) AS cnt FROM mfx_users ${whereSql}`, args);
    const total = Array.isArray(countRows) && countRows[0] ? Number((countRows[0] as any).cnt || 0) : 0;
    const [rows] = await pool.query(
      `SELECT * FROM mfx_users ${whereSql} ORDER BY created_at DESC LIMIT ${Math.floor(pageSize)} OFFSET ${Math.floor(offset)}`,
      args
    );
    const users = Array.isArray(rows) ? (rows as Record<string, any>[]).map(mapDbUserToAuthUser) : [];
    return { users, total, page, pageSize };
  });
  if (res.usedMysql) return res.value;

  const state = await loadFallbackState(env);
  const filtered = state.users.filter((u) => {
    if (search) {
      const hay = `${u.username} ${u.email} ${u.full_name}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    if (roleFilter && u.role !== roleFilter) return false;
    if (statusFilter && u.status !== statusFilter) return false;
    return true;
  });
  return {
    users: filtered.slice(offset, offset + pageSize).map(mapDbUserToAuthUser),
    total: filtered.length,
    page,
    pageSize,
  };
}

export async function listActiveSessions(env?: Env): Promise<AdminSessionRow[]> {
  const now = Date.now();
  const res = await runMysqlOperation(env, async (pool) => {
    const [rows] = await pool.query(
      `SELECT s.token_hash, s.user_id, s.ip_address, s.user_agent, s.expires_at, s.created_at,
              u.username, u.email, u.role
       FROM mfx_sessions s
       INNER JOIN mfx_users u ON u.id = s.user_id
       WHERE s.revoked_at IS NULL AND s.expires_at > UTC_TIMESTAMP(3)
       ORDER BY s.created_at DESC
       LIMIT 100`
    );
    return Array.isArray(rows)
      ? (rows as Record<string, any>[]).map((r) => ({
          tokenPrefix: String(r.token_hash).slice(0, 12),
          userId: String(r.user_id),
          username: String(r.username),
          email: String(r.email),
          role: r.role as UserRole,
          ipAddress: r.ip_address ? String(r.ip_address) : null,
          userAgent: r.user_agent ? String(r.user_agent) : null,
          expiresAt: toIso(r.expires_at) || new Date().toISOString(),
          createdAt: toIso(r.created_at) || new Date().toISOString(),
        }))
      : [];
  });
  if (res.usedMysql) return res.value;

  const state = await loadFallbackState(env);
  return state.sessions
    .filter((s) => !s.revoked_at && new Date(s.expires_at).getTime() > now)
    .slice(0, 100)
    .map((s) => {
      const u = state.users.find((x) => x.id === s.user_id);
      return {
        tokenPrefix: s.token_hash.slice(0, 12),
        userId: s.user_id,
        username: u?.username || 'unknown',
        email: u?.email || 'unknown',
        role: u?.role || 'user',
        ipAddress: s.ip_address,
        userAgent: s.user_agent,
        expiresAt: s.expires_at,
        createdAt: s.created_at,
      };
    });
}

export async function listAnnouncements(env: Env | undefined, onlyActive = false): Promise<AppAnnouncement[]> {
  const res = await runMysqlOperation(env, async (pool) => {
    const [rows] = await pool.query(
      onlyActive
        ? `SELECT * FROM mfx_announcements WHERE is_active = 1 ORDER BY created_at DESC LIMIT 50`
        : `SELECT * FROM mfx_announcements ORDER BY created_at DESC LIMIT 100`
    );
    return Array.isArray(rows)
      ? (rows as Record<string, any>[]).map((r) => ({
          id: String(r.id),
          title: String(r.title),
          body: String(r.body),
          level: ANNOUNCEMENT_LEVELS.includes(r.level) ? r.level : 'info',
          targetRole: (r.target_role || 'all') as 'all' | UserRole,
          isActive: Boolean(Number(r.is_active || 0)),
          createdBy: r.created_by ? String(r.created_by) : null,
          startsAt: toIso(r.starts_at),
          endsAt: toIso(r.ends_at),
          createdAt: toIso(r.created_at) || new Date().toISOString(),
          updatedAt: toIso(r.updated_at) || new Date().toISOString(),
        }))
      : [];
  });
  if (res.usedMysql) return res.value;
  const state = await loadFallbackState(env);
  return state.announcements.filter((a) => (!onlyActive ? true : a.isActive));
}

export async function createAnnouncement(
  env: Env | undefined,
  input: {
    title: string;
    body: string;
    level: AnnouncementLevel;
    targetRole: 'all' | UserRole;
    isActive: boolean;
    createdBy: string;
  }
): Promise<AppAnnouncement> {
  const now = new Date();
  const item: AppAnnouncement = {
    id: generateId('ann'),
    title: input.title.trim().slice(0, 180),
    body: input.body.trim().slice(0, 2000),
    level: ANNOUNCEMENT_LEVELS.includes(input.level) ? input.level : 'info',
    targetRole: input.targetRole === 'all' || USER_ROLES.includes(input.targetRole) ? input.targetRole : 'all',
    isActive: Boolean(input.isActive),
    createdBy: input.createdBy,
    startsAt: null,
    endsAt: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  const res = await runMysqlOperation(
    env,
    async (pool) => {
      await pool.query(
        `INSERT INTO mfx_announcements (id, title, body, level, target_role, is_active, created_by, starts_at, ends_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
        [
          item.id,
          item.title,
          item.body,
          item.level,
          item.targetRole,
          item.isActive ? 1 : 0,
          item.createdBy,
          toMysqlDateTime(now),
          toMysqlDateTime(now),
        ]
      );
      return item;
    },
    { maxRetries: 2 }
  );
  if (res.usedMysql) return res.value;
  const state = await loadFallbackState(env);
  state.announcements.unshift(item);
  await saveFallbackState(env);
  return item;
}

export async function updateAnnouncement(
  env: Env | undefined,
  id: string,
  patch: Partial<Pick<AppAnnouncement, 'title' | 'body' | 'level' | 'targetRole' | 'isActive'>>
): Promise<AppAnnouncement | null> {
  const res = await runMysqlOperation(
    env,
    async (pool) => {
      const [rows] = await pool.query(
        `SELECT * FROM mfx_announcements WHERE id = ? LIMIT 1`,
        [id]
      );
      const r = Array.isArray(rows) ? (rows[0] as Record<string, any> | undefined) : undefined;
      if (!r) return null;
      const existing: AppAnnouncement = {
        id: String(r.id),
        title: String(r.title),
        body: String(r.body),
        level: ANNOUNCEMENT_LEVELS.includes(r.level) ? r.level : 'info',
        targetRole: (r.target_role || 'all') as 'all' | UserRole,
        isActive: Boolean(Number(r.is_active || 0)),
        createdBy: r.created_by ? String(r.created_by) : null,
        startsAt: toIso(r.starts_at),
        endsAt: toIso(r.ends_at),
        createdAt: toIso(r.created_at) || new Date().toISOString(),
        updatedAt: toIso(r.updated_at) || new Date().toISOString(),
      };
      const next: AppAnnouncement = {
        ...existing,
        title: patch.title !== undefined ? patch.title.trim().slice(0, 180) : existing.title,
        body: patch.body !== undefined ? patch.body.trim().slice(0, 2000) : existing.body,
        level: patch.level && ANNOUNCEMENT_LEVELS.includes(patch.level) ? patch.level : existing.level,
        targetRole: patch.targetRole ?? existing.targetRole,
        isActive: patch.isActive !== undefined ? Boolean(patch.isActive) : existing.isActive,
        updatedAt: new Date().toISOString(),
      };
      await pool.query(
        `UPDATE mfx_announcements SET title = ?, body = ?, level = ?, target_role = ?, is_active = ?, updated_at = ? WHERE id = ?`,
        [next.title, next.body, next.level, next.targetRole, next.isActive ? 1 : 0, toMysqlDateTime(new Date()), id]
      );
      return next;
    },
    { maxRetries: 2 }
  );
  if (res.usedMysql) return res.value;
  const state = await loadFallbackState(env);
  const idx = state.announcements.findIndex((a) => a.id === id);
  if (idx === -1) return null;
  state.announcements[idx] = {
    ...state.announcements[idx],
    ...(patch.title !== undefined ? { title: patch.title.trim().slice(0, 180) } : {}),
    ...(patch.body !== undefined ? { body: patch.body.trim().slice(0, 2000) } : {}),
    ...(patch.level && ANNOUNCEMENT_LEVELS.includes(patch.level) ? { level: patch.level } : {}),
    ...(patch.targetRole !== undefined ? { targetRole: patch.targetRole } : {}),
    ...(patch.isActive !== undefined ? { isActive: Boolean(patch.isActive) } : {}),
    updatedAt: new Date().toISOString(),
  };
  await saveFallbackState(env);
  return state.announcements[idx];
}

export async function deleteAnnouncement(env: Env | undefined, id: string): Promise<boolean> {
  const res = await runMysqlOperation(
    env,
    async (pool) => {
      const [result] = await pool.query(`DELETE FROM mfx_announcements WHERE id = ?`, [id]);
      return Number((result as any)?.affectedRows || 0) > 0;
    },
    { maxRetries: 2 }
  );
  if (res.usedMysql) return res.value;
  const state = await loadFallbackState(env);
  const prev = state.announcements.length;
  state.announcements = state.announcements.filter((a) => a.id !== id);
  if (state.announcements.length !== prev) {
    await saveFallbackState(env);
    return true;
  }
  return false;
}

export async function listAuditLogs(
  env: Env | undefined,
  params: { search?: string; action?: string; limit?: number } = {}
): Promise<AuditLogEntry[]> {
  const limit = Math.max(10, Math.min(200, Number(params.limit) || 80));
  const search = (params.search || '').trim().toLowerCase();
  const action = (params.action || '').trim();

  const res = await runMysqlOperation(env, async (pool) => {
    const where: string[] = [];
    const args: unknown[] = [];
    if (action) {
      where.push('action = ?');
      args.push(action);
    }
    if (search) {
      where.push('(LOWER(actor_email) LIKE ? OR LOWER(action) LIKE ? OR LOWER(target_id) LIKE ?)');
      const like = `%${search}%`;
      args.push(like, like, like);
    }
    const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const [rows] = await pool.query(
      `SELECT * FROM mfx_audit_logs ${whereSql} ORDER BY created_at DESC LIMIT ${Math.floor(limit)}`,
      args
    );
    return Array.isArray(rows)
      ? (rows as Record<string, any>[]).map((r) => ({
          id: String(r.id),
          actorUserId: r.actor_user_id ? String(r.actor_user_id) : null,
          actorEmail: r.actor_email ? String(r.actor_email) : null,
          action: String(r.action),
          targetType: r.target_type ? String(r.target_type) : null,
          targetId: r.target_id ? String(r.target_id) : null,
          details: r.details_json
            ? typeof r.details_json === 'string'
              ? JSON.parse(r.details_json)
              : r.details_json
            : null,
          ipAddress: r.ip_address ? String(r.ip_address) : null,
          createdAt: toIso(r.created_at) || new Date().toISOString(),
        }))
      : [];
  });
  if (res.usedMysql) return res.value;

  const state = await loadFallbackState(env);
  return state.auditLogs
    .filter((l) => {
      if (action && l.action !== action) return false;
      if (search) {
        const hay = `${l.actorEmail || ''} ${l.action} ${l.targetId || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    })
    .slice(0, limit);
}

export function isTrustedMutationRequest(req: Request, authSource: 'bearer' | 'cookie' | null): boolean {
  if (authSource === 'bearer') return true;
  if (req.headers.get('x-requested-with')) return true;
  const origin = (req.headers.get('origin') || '').trim();
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const forwardedHost = (req.headers.get('x-forwarded-host') || '').split(',')[0].trim().toLowerCase();
    const host = (req.headers.get('host') || '').trim().toLowerCase();
    const urlHost = new URL(req.url).host.toLowerCase();
    return originHost === forwardedHost || originHost === host || originHost === urlHost;
  } catch {
    return false;
  }
}
