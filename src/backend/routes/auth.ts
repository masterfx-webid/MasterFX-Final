import type { Env } from '../types';
import { corsHeadersForRequest } from '../utils';
import { getDatabaseStatus, getLastMysqlError, getMysqlPool, isMysqlConfigured } from '../db/mysqlClient';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  checkRateLimit,
  clearFailedAttempts,
  createSession,
  createUserRecord,
  extractRequestToken,
  findUserRowByEmailOrUsername,
  findUserRowById,
  getAuthenticatedUser,
  getClientIp,
  getPlatformSettings,
  hasAnyAdmin,
  isTrustedMutationRequest,
  isValidEmail,
  isValidUsername,
  listAnnouncements,
  logAudit,
  mapDbUserToAuthUser,
  recordFailedAttempt,
  revokeSessionToken,
  updateUserRecord,
  verifyPassword,
} from '../services/authService';
import type { PublicAppConfig } from '../../types/auth';

function authJson(req: Request, data: unknown, status = 200, setCookie?: string): Response {
  const headers = new Headers(
    corsHeadersForRequest(req, 'application/json; charset=utf-8', {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    })
  );
  if (setCookie) headers.set('Set-Cookie', setCookie);
  return new Response(JSON.stringify(data), { status, headers });
}

function authError(req: Request, message: string, status = 400): Response {
  return authJson(req, { status: 'error', message }, status);
}

async function ensureMysqlIfConfigured(req: Request, env?: Env): Promise<Response | null> {
  if (!isMysqlConfigured(env)) return null;
  const pool = await getMysqlPool(env);
  if (pool) return null;
  const detail = getLastMysqlError() || 'Koneksi MySQL tidak dapat dibuka.';
  console.error(`[Auth] MySQL configured but unavailable: ${detail}`);
  return authError(
    req,
    `Database MySQL sedang tidak terhubung (${detail}). Pastikan Remote MySQL aktif dan variabel MYSQL_* benar.`,
    503
  );
}

// GET /api/app-config (public, sanitized config used by live UI menus & banners)
export async function handleGetPublicAppConfig(req: Request, env?: Env): Promise<Response> {
  const [settings, announcements, needsAdmin] = await Promise.all([
    getPlatformSettings(env),
    listAnnouncements(env, true),
    hasAnyAdmin(env).then((has) => !has),
  ]);

  const payload: PublicAppConfig = {
    brand: settings.brand,
    maintenance: settings.maintenance,
    menus: settings.menus,
    allowRegistration: settings.authPolicy.allowRegistration,
    allowGuestChartAccess: settings.authPolicy.allowGuestChartAccess,
    announcements,
    needsAdminSetup: needsAdmin,
  };

  return authJson(req, { status: 'success', data: payload });
}

// GET /api/auth/status
export async function handleAuthStatus(req: Request, env?: Env): Promise<Response> {
  const [hasAdmin, settings, dbStatus, auth] = await Promise.all([
    hasAnyAdmin(env),
    getPlatformSettings(env),
    getDatabaseStatus(env),
    getAuthenticatedUser(req, env),
  ]);

  return authJson(req, {
    status: 'success',
    data: {
      needsAdminSetup: !hasAdmin,
      allowRegistration: settings.authPolicy.allowRegistration,
      dbEngine: dbStatus.engine,
      dbConnected: dbStatus.connected,
      authenticated: Boolean(auth),
      user: auth ? auth.user : null,
    },
  });
}

// POST /api/auth/bootstrap-admin (one-time first-run claim when zero admins exist)
export async function handleBootstrapAdmin(req: Request, env?: Env): Promise<Response> {
  const ip = getClientIp(req);
  const limit = checkRateLimit(`bootstrap:${ip}`, 8, 15);
  if (!limit.allowed) {
    return authError(req, `Terlalu banyak percobaan. Coba lagi dalam ${limit.retryAfterSec} detik.`, 429);
  }

  const dbErrorRes = await ensureMysqlIfConfigured(req, env);
  if (dbErrorRes) return dbErrorRes;

  const alreadyHasAdmin = await hasAnyAdmin(env);
  if (alreadyHasAdmin) {
    return authError(req, 'Akun Admin sudah dibuat sebelumnya. Silakan masuk melalui halaman Login.', 409);
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return authError(req, 'Format permintaan tidak valid.', 400);
  }

  const fullName = String(body?.fullName || '').trim();
  const username = String(body?.username || '').trim();
  const email = String(body?.email || '').trim().toLowerCase();
  const password = String(body?.password || '');

  if (fullName.length < 2 || fullName.length > 120) {
    return authError(req, 'Nama lengkap minimal 2 karakter.', 400);
  }
  if (!isValidUsername(username)) {
    return authError(req, 'Username 3–32 karakter (huruf, angka, titik, strip, atau underscore).', 400);
  }
  if (!isValidEmail(email)) {
    return authError(req, 'Format email tidak valid.', 400);
  }
  if (password.length < 8 || password.length > 128) {
    return authError(req, 'Password minimal 8 karakter.', 400);
  }

  const existing = (await findUserRowByEmailOrUsername(env, email)) || (await findUserRowByEmailOrUsername(env, username));
  if (existing) {
    return authError(req, 'Email atau username sudah digunakan.', 409);
  }

  try {
    const user = await createUserRecord(env, {
      username,
      email,
      fullName,
      password,
      role: 'admin',
      status: 'active',
      emailVerified: true,
    });

    const settings = await getPlatformSettings(env);
    const session = await createSession(env, user.id, req, settings.authPolicy.sessionTtlHours, user);
    await updateUserRecord(env, user.id, { lastLoginAt: new Date() });

    await logAudit(env, {
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'admin.bootstrap_created',
      targetType: 'user',
      targetId: user.id,
      details: { username: user.username, role: user.role },
      ipAddress: ip,
    });

    return authJson(
      req,
      {
        status: 'success',
        data: { user, token: session.token, expiresAt: session.expiresAt.toISOString() },
      },
      201,
      buildSessionCookie(session.token, session.maxAgeSeconds, req)
    );
  } catch (err: any) {
    recordFailedAttempt(`bootstrap:${ip}`, 15);
    console.error('[Auth] bootstrap-admin failed:', err?.code || err?.message || err);
    return authError(req, 'Gagal membuat akun Admin pertama.', 500);
  }
}

// POST /api/auth/register
export async function handleRegister(req: Request, env?: Env): Promise<Response> {
  const ip = getClientIp(req);
  const dbErrorRes = await ensureMysqlIfConfigured(req, env);
  if (dbErrorRes) return dbErrorRes;

  const settings = await getPlatformSettings(env);
  if (!settings.authPolicy.allowRegistration) {
    return authError(req, 'Pendaftaran akun baru sedang ditutup oleh administrator.', 403);
  }

  const limit = checkRateLimit(`register:${ip}`, 10, 15);
  if (!limit.allowed) {
    return authError(req, `Terlalu banyak percobaan daftar. Coba lagi dalam ${limit.retryAfterSec} detik.`, 429);
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return authError(req, 'Format permintaan tidak valid.', 400);
  }

  const fullName = String(body?.fullName || '').trim();
  const username = String(body?.username || '').trim();
  const email = String(body?.email || '').trim().toLowerCase();
  const password = String(body?.password || '');
  const phone = body?.phone ? String(body.phone).trim().slice(0, 40) : null;
  const country = body?.country ? String(body.country).trim().slice(0, 80) : null;

  if (fullName.length < 2 || fullName.length > 120) {
    return authError(req, 'Nama lengkap minimal 2 karakter.', 400);
  }
  if (!isValidUsername(username)) {
    return authError(req, 'Username 3–32 karakter (huruf, angka, titik, strip, atau underscore).', 400);
  }
  if (!isValidEmail(email)) {
    return authError(req, 'Format email tidak valid.', 400);
  }
  if (password.length < 8 || password.length > 128) {
    return authError(req, 'Password minimal 8 karakter.', 400);
  }

  const dupEmail = await findUserRowByEmailOrUsername(env, email);
  if (dupEmail) {
    recordFailedAttempt(`register:${ip}`, 15);
    return authError(req, 'Email sudah terdaftar.', 409);
  }
  const dupUsername = await findUserRowByEmailOrUsername(env, username);
  if (dupUsername) {
    recordFailedAttempt(`register:${ip}`, 15);
    return authError(req, 'Username sudah digunakan.', 409);
  }

  try {
    // Public registration never accepts client-supplied role
    const user = await createUserRecord(env, {
      username,
      email,
      fullName,
      password,
      role: settings.authPolicy.defaultRole,
      status: 'active',
      phone,
      country,
      emailVerified: !settings.authPolicy.requireEmailVerification,
    });

    const session = await createSession(env, user.id, req, settings.authPolicy.sessionTtlHours, user);
    await updateUserRecord(env, user.id, { lastLoginAt: new Date() });

    await logAudit(env, {
      actorUserId: user.id,
      actorEmail: user.email,
      action: 'auth.register',
      targetType: 'user',
      targetId: user.id,
      details: { username: user.username, role: user.role },
      ipAddress: ip,
    });

    return authJson(
      req,
      {
        status: 'success',
        data: { user, token: session.token, expiresAt: session.expiresAt.toISOString() },
      },
      201,
      buildSessionCookie(session.token, session.maxAgeSeconds, req)
    );
  } catch (err: any) {
    console.error('[Auth] register failed:', err?.code || err?.message || err);
    return authError(req, 'Gagal mendaftarkan akun. Periksa kembali data Anda.', 500);
  }
}

// POST /api/auth/login
export async function handleLogin(req: Request, env?: Env): Promise<Response> {
  const ip = getClientIp(req);
  const dbErrorRes = await ensureMysqlIfConfigured(req, env);
  if (dbErrorRes) return dbErrorRes;

  const settings = await getPlatformSettings(env);
  const maxAttempts = settings.authPolicy.maxLoginAttempts;
  const lockoutMinutes = settings.authPolicy.lockoutMinutes;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return authError(req, 'Format permintaan tidak valid.', 400);
  }

  const identifier = String(body?.identifier || body?.email || body?.username || '').trim().toLowerCase();
  const password = String(body?.password || '');

  if (!identifier || !password) {
    return authError(req, 'Email/username dan password wajib diisi.', 400);
  }

  const rateKey = `login:${ip}:${identifier}`;
  const limit = checkRateLimit(rateKey, maxAttempts, lockoutMinutes);
  if (!limit.allowed) {
    return authError(req, `Akun sementara dikunci karena terlalu banyak percobaan. Coba lagi dalam ${limit.retryAfterSec} detik.`, 429);
  }

  const userRow = await findUserRowByEmailOrUsername(env, identifier);
  if (!userRow || !verifyPassword(password, userRow.password_hash)) {
    recordFailedAttempt(rateKey, lockoutMinutes);
    return authError(req, 'Email/username atau password salah.', 401);
  }

  if (userRow.status === 'banned') {
    return authError(req, 'Akun Anda telah diblokir permanen oleh administrator.', 403);
  }
  if (userRow.status === 'suspended') {
    return authError(req, 'Akun Anda sedang ditangguhkan sementara. Hubungi administrator.', 403);
  }

  clearFailedAttempts(rateKey);

  const mappedUser = mapDbUserToAuthUser(userRow);
  const session = await createSession(env, userRow.id, req, settings.authPolicy.sessionTtlHours, mappedUser);
  const updated = (await updateUserRecord(env, userRow.id, { lastLoginAt: new Date() })) || mappedUser;

  await logAudit(env, {
    actorUserId: updated.id,
    actorEmail: updated.email,
    action: 'auth.login',
    targetType: 'user',
    targetId: updated.id,
    ipAddress: ip,
  });

  return authJson(
    req,
    {
      status: 'success',
      data: { user: updated, token: session.token, expiresAt: session.expiresAt.toISOString() },
    },
    200,
    buildSessionCookie(session.token, session.maxAgeSeconds, req)
  );
}

// POST /api/auth/logout
export async function handleLogout(req: Request, env?: Env): Promise<Response> {
  const { token, source } = extractRequestToken(req);
  if (!isTrustedMutationRequest(req, source)) {
    return authError(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  if (token) {
    await revokeSessionToken(env, token);
  }
  return authJson(req, { status: 'success', data: { ok: true } }, 200, buildClearSessionCookie(req));
}

// GET /api/auth/me
export async function handleAuthMe(req: Request, env?: Env): Promise<Response> {
  const auth = await getAuthenticatedUser(req, env);
  if (!auth) {
    return authError(req, 'Sesi tidak valid atau telah berakhir.', 401);
  }
  return authJson(req, { status: 'success', data: { user: auth.user } });
}

// PATCH /api/auth/profile
export async function handleUpdateProfile(req: Request, env?: Env): Promise<Response> {
  const auth = await getAuthenticatedUser(req, env);
  if (!auth) {
    return authError(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  if (!isTrustedMutationRequest(req, auth.source)) {
    return authError(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return authError(req, 'Format permintaan tidak valid.', 400);
  }

  const patch: Record<string, any> = {};
  if (typeof body?.fullName === 'string') {
    const clean = body.fullName.trim();
    if (clean.length < 2 || clean.length > 120) {
      return authError(req, 'Nama lengkap harus 2–120 karakter.', 400);
    }
    patch.fullName = clean;
  }
  if (typeof body?.phone === 'string' || body?.phone === null) {
    patch.phone = body.phone;
  }
  if (typeof body?.country === 'string' || body?.country === null) {
    patch.country = body.country;
  }
  if (typeof body?.bio === 'string' || body?.bio === null) {
    patch.bio = body.bio;
  }
  if (typeof body?.avatarUrl === 'string' || body?.avatarUrl === null) {
    patch.avatarUrl = body.avatarUrl;
  }

  const updated = await updateUserRecord(env, auth.user.id, patch);
  if (!updated) return authError(req, 'Pengguna tidak ditemukan.', 404);

  return authJson(req, { status: 'success', data: { user: updated } });
}

// POST /api/auth/password
export async function handleChangePassword(req: Request, env?: Env): Promise<Response> {
  const auth = await getAuthenticatedUser(req, env);
  if (!auth) {
    return authError(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  if (!isTrustedMutationRequest(req, auth.source)) {
    return authError(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return authError(req, 'Format permintaan tidak valid.', 400);
  }

  const currentPassword = String(body?.currentPassword || '');
  const newPassword = String(body?.newPassword || '');

  if (!currentPassword || !newPassword) {
    return authError(req, 'Password lama dan baru wajib diisi.', 400);
  }
  if (newPassword.length < 8 || newPassword.length > 128) {
    return authError(req, 'Password baru minimal 8 karakter.', 400);
  }

  const row = await findUserRowById(env, auth.user.id);
  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    return authError(req, 'Password lama tidak sesuai.', 400);
  }

  await updateUserRecord(env, auth.user.id, { password: newPassword });
  await logAudit(env, {
    actorUserId: auth.user.id,
    actorEmail: auth.user.email,
    action: 'auth.password_changed',
    targetType: 'user',
    targetId: auth.user.id,
    ipAddress: getClientIp(req),
  });

  return authJson(req, { status: 'success', data: { ok: true } });
}
