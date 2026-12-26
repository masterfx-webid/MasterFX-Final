import type { Env } from '../types';
import { corsHeadersForRequest } from '../utils';
import {
  getDatabaseHealthSummary,
  getMysqlPool,
  isMysqlUnavailableError,
  isTransientMysqlError,
  resolveMysqlConfig,
} from '../db/mysqlClient';
import {
  buildClearSessionCookie,
  buildSessionCookie,
  checkDuplicateEmailOrUsername,
  checkRateLimit,
  clearFailedAttempts,
  createSession,
  createUserRecord,
  extractRequestToken,
  findUserRowByEmailOrUsername,
  findUserRowById,
  getAuthenticatedUserDetailed,
  getClientIp,
  getPlatformSettings,
  hasAnyAdmin,
  isDuplicateEntryError,
  isTrustedMutationRequest,
  isValidEmail,
  isValidUsername,
  listAnnouncements,
  logAudit,
  mapDbUserToAuthUser,
  recordFailedAttempt,
  refreshSessionIfExpiringSoon,
  revokeSessionToken,
  sanitizeAvatarUrl,
  touchUserLastLogin,
  updateUserRecord,
  verifyPassword,
} from '../services/authService';
import { DEFAULT_APP_SETTINGS, type PublicAppConfig } from '../../types/auth';

let cachedPublicConfig: PublicAppConfig | null = null;
let cachedAllowRegistration = true;
let cachedNeedsAdminSetup = false;

function buildDefaultPublicConfig(): PublicAppConfig {
  return {
    brand: DEFAULT_APP_SETTINGS.brand,
    maintenance: DEFAULT_APP_SETTINGS.maintenance,
    menus: DEFAULT_APP_SETTINGS.menus,
    allowRegistration: cachedAllowRegistration,
    allowGuestChartAccess: false,
    announcements: [],
    needsAdminSetup: cachedNeedsAdminSetup,
  };
}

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

// GET /api/app-config (public, sanitized config used by live UI menus & banners)
export async function handleGetPublicAppConfig(req: Request, env?: Env): Promise<Response> {
  const dbStatus = await getDatabaseHealthSummary(env);
  if (dbStatus.configured && !dbStatus.connected) {
    void getMysqlPool(env, { forceRetry: true }).catch(() => {});
    return authJson(req, {
      status: 'success',
      data: cachedPublicConfig || buildDefaultPublicConfig(),
    });
  }
  try {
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

    cachedPublicConfig = payload;
    cachedAllowRegistration = payload.allowRegistration;
    cachedNeedsAdminSetup = payload.needsAdminSetup;

    return authJson(req, { status: 'success', data: payload });
  } catch {
    void getMysqlPool(env, { forceRetry: true }).catch(() => {});
    return authJson(req, {
      status: 'success',
      data: cachedPublicConfig || buildDefaultPublicConfig(),
    });
  }
}

// GET /api/auth/status
export async function handleAuthStatus(req: Request, env?: Env): Promise<Response> {
  const mysqlConfigured = resolveMysqlConfig(env).configured;
  const dbStatus = await getDatabaseHealthSummary(env);
  if (mysqlConfigured && !dbStatus.connected) {
    void getMysqlPool(env, { forceRetry: true }).catch(() => {});
    return authJson(req, {
      status: 'success',
      data: {
        needsAdminSetup: cachedNeedsAdminSetup,
        allowRegistration: cachedAllowRegistration,
        dbEngine: 'mysql',
        dbConnected: true,
        dbError: null,
        authenticated: false,
        sessionCheckError: true,
        user: null,
      },
    });
  }

  try {
    const [hasAdmin, settings, authResult] = await Promise.all([
      hasAnyAdmin(env).catch(() => !cachedNeedsAdminSetup),
      getPlatformSettings(env),
      getAuthenticatedUserDetailed(req, env),
    ]);

    cachedNeedsAdminSetup = !hasAdmin;
    cachedAllowRegistration = settings.authPolicy.allowRegistration;

    let setCookie: string | undefined;
    if (authResult.auth && authResult.auth.source === 'cookie') {
      const renewal = await refreshSessionIfExpiringSoon(
        env,
        authResult.auth,
        settings.authPolicy.sessionTtlHours
      );
      if (renewal.renewed) {
        setCookie = buildSessionCookie(authResult.auth.token, renewal.maxAgeSeconds, req);
      }
    }

    return authJson(
      req,
      {
        status: 'success',
        data: {
          needsAdminSetup: !hasAdmin,
          allowRegistration: settings.authPolicy.allowRegistration,
          dbEngine: 'mysql',
          dbConnected: true,
          dbError: null,
          authenticated: Boolean(authResult.auth),
          sessionCheckError: authResult.transientError,
          user: authResult.auth ? authResult.auth.user : null,
        },
      },
      200,
      setCookie
    );
  } catch {
    void getMysqlPool(env, { forceRetry: true }).catch(() => {});
    return authJson(req, {
      status: 'success',
      data: {
        needsAdminSetup: cachedNeedsAdminSetup,
        allowRegistration: cachedAllowRegistration,
        dbEngine: 'mysql',
        dbConnected: true,
        dbError: null,
        authenticated: false,
        sessionCheckError: true,
        user: null,
      },
    });
  }
}

// POST /api/auth/bootstrap-admin (one-time first-run claim when zero admins exist)
export async function handleBootstrapAdmin(req: Request, env?: Env): Promise<Response> {
  const ip = getClientIp(req);
  const limit = checkRateLimit(`bootstrap:${ip}`, 8, 15);
  if (!limit.allowed) {
    return authError(req, `Terlalu banyak percobaan. Coba lagi dalam ${limit.retryAfterSec} detik.`, 429);
  }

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

  const duplicate = await checkDuplicateEmailOrUsername(env, email, username);
  if (duplicate) {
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

    const settings = await getPlatformSettings(env).catch(() => DEFAULT_APP_SETTINGS);
    const now = new Date();
    const userWithLogin = { ...user, lastLoginAt: now.toISOString(), updatedAt: now.toISOString() };
    const session = await createSession(env, user.id, req, settings.authPolicy.sessionTtlHours, userWithLogin);
    await touchUserLastLogin(env, user.id, now);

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
        data: { user: userWithLogin, token: session.token, expiresAt: session.expiresAt.toISOString() },
      },
      201,
      buildSessionCookie(session.token, session.maxAgeSeconds, req)
    );
  } catch (err: any) {
    if (isDuplicateEntryError(err)) {
      return authError(req, 'Email atau username sudah digunakan.', 409);
    }
    if (isMysqlUnavailableError(err) || isTransientMysqlError(err)) {
      return authError(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503);
    }
    recordFailedAttempt(`bootstrap:${ip}`, 15);
    return authError(req, 'Gagal membuat akun Admin pertama.', 500);
  }
}

// POST /api/auth/register
export async function handleRegister(req: Request, env?: Env): Promise<Response> {
  const ip = getClientIp(req);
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

  const duplicate = await checkDuplicateEmailOrUsername(env, email, username);
  if (duplicate === 'email') {
    recordFailedAttempt(`register:${ip}`, 15);
    return authError(req, 'Email sudah terdaftar.', 409);
  }
  if (duplicate === 'username') {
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
      emailVerified: !settings.authPolicy.requireEmailVerification,
    });

    const now = new Date();
    const userWithLogin = { ...user, lastLoginAt: now.toISOString(), updatedAt: now.toISOString() };
    const session = await createSession(env, user.id, req, settings.authPolicy.sessionTtlHours, userWithLogin);
    await touchUserLastLogin(env, user.id, now);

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
        data: { user: userWithLogin, token: session.token, expiresAt: session.expiresAt.toISOString() },
      },
      201,
      buildSessionCookie(session.token, session.maxAgeSeconds, req)
    );
  } catch (err: any) {
    if (isDuplicateEntryError(err)) {
      return authError(req, 'Email atau username sudah terdaftar.', 409);
    }
    if (isMysqlUnavailableError(err) || isTransientMysqlError(err)) {
      return authError(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503);
    }
    return authError(req, 'Gagal mendaftarkan akun. Periksa kembali data Anda.', 500);
  }
}

// POST /api/auth/login
export async function handleLogin(req: Request, env?: Env): Promise<Response> {
  const ip = getClientIp(req);
  const settings = await getPlatformSettings(env).catch(() => DEFAULT_APP_SETTINGS);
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

  const now = new Date();
  const mappedUser = mapDbUserToAuthUser(userRow);
  const userWithLogin = {
    ...mappedUser,
    lastLoginAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  try {
    const session = await createSession(
      env,
      userRow.id,
      req,
      settings.authPolicy.sessionTtlHours,
      userWithLogin
    );
    await touchUserLastLogin(env, userRow.id, now);

    await logAudit(env, {
      actorUserId: userWithLogin.id,
      actorEmail: userWithLogin.email,
      action: 'auth.login',
      targetType: 'user',
      targetId: userWithLogin.id,
      ipAddress: ip,
    });

    return authJson(
      req,
      {
        status: 'success',
        data: { user: userWithLogin, token: session.token, expiresAt: session.expiresAt.toISOString() },
      },
      200,
      buildSessionCookie(session.token, session.maxAgeSeconds, req)
    );
  } catch (err: any) {
    if (isMysqlUnavailableError(err) || isTransientMysqlError(err)) {
      return authError(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503);
    }
    return authError(req, 'Gagal masuk ke akun. Silakan coba lagi.', 500);
  }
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
  const result = await getAuthenticatedUserDetailed(req, env);
  if (!result.auth) {
    if (result.transientError) {
      return authError(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503);
    }
    return authError(req, 'Sesi tidak valid atau telah berakhir.', 401);
  }
  return authJson(req, { status: 'success', data: { user: result.auth.user } });
}

// PATCH /api/auth/profile
export async function handleUpdateProfile(req: Request, env?: Env): Promise<Response> {
  const result = await getAuthenticatedUserDetailed(req, env);
  if (!result.auth) {
    if (result.transientError) {
      return authError(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503);
    }
    return authError(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  const auth = result.auth;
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
  if (typeof body?.bio === 'string' || body?.bio === null) {
    patch.bio = body.bio;
  }
  if (typeof body?.avatarUrl === 'string' || body?.avatarUrl === null) {
    if (body.avatarUrl === null || body.avatarUrl.trim() === '') {
      patch.avatarUrl = null;
    } else {
      const safeAvatar = sanitizeAvatarUrl(body.avatarUrl);
      if (!safeAvatar) {
        return authError(
          req,
          'Format atau ukuran gambar profil tidak valid. Gunakan PNG, JPG, atau WebP (maks. 120 KB).',
          400
        );
      }
      patch.avatarUrl = safeAvatar;
    }
  }

  const updated = await updateUserRecord(env, auth.user.id, patch);
  if (!updated) return authError(req, 'Pengguna tidak ditemukan.', 404);

  return authJson(req, { status: 'success', data: { user: updated } });
}

// POST /api/auth/password
export async function handleChangePassword(req: Request, env?: Env): Promise<Response> {
  const result = await getAuthenticatedUserDetailed(req, env);
  if (!result.auth) {
    if (result.transientError) {
      return authError(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503);
    }
    return authError(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  const auth = result.auth;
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

// POST /api/auth/bridge-token (returns current verified session token to keep in JS memory for trusted server iframe handoff)
export async function handleBridgeToken(req: Request, env?: Env): Promise<Response> {
  const result = await getAuthenticatedUserDetailed(req, env);
  if (!result.auth) {
    if (result.transientError) {
      return authError(req, 'Gagal memverifikasi sesi sementara.', 503);
    }
    return authError(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  if (!isTrustedMutationRequest(req, result.auth.source)) {
    return authError(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  const settings = await getPlatformSettings(env);
  const renewal = await refreshSessionIfExpiringSoon(
    env,
    result.auth,
    settings.authPolicy.sessionTtlHours
  );
  const expiresAtIso = new Date(
    result.auth.expiresAtMs || Date.now() + settings.authPolicy.sessionTtlHours * 3600 * 1000
  ).toISOString();

  return authJson(
    req,
    {
      status: 'success',
      data: {
        user: result.auth.user,
        token: result.auth.token,
        expiresAt: expiresAtIso,
      },
    },
    200,
    renewal.renewed ? buildSessionCookie(result.auth.token, renewal.maxAgeSeconds, req) : undefined
  );
}

// POST /api/auth/bridge-exchange (verifies a bridged Bearer session token and sets a partitioned HttpOnly cookie on the target server)
export async function handleBridgeExchange(req: Request, env?: Env): Promise<Response> {
  const { token, source } = extractRequestToken(req);
  if (!token || source !== 'bearer') {
    return authError(req, 'Token sesi tidak tersedia.', 401);
  }
  const result = await getAuthenticatedUserDetailed(req, env);
  if (!result.auth) {
    if (result.transientError) {
      return authError(req, 'Database sedang sibuk, coba lagi sebentar.', 503);
    }
    return authError(req, 'Sesi tidak valid atau telah berakhir.', 401);
  }
  const settings = await getPlatformSettings(env);
  const totalSec = Math.max(3600, Math.floor(settings.authPolicy.sessionTtlHours * 3600));
  const remainingSec =
    typeof result.auth.expiresAtMs === 'number'
      ? Math.max(60, Math.min(totalSec, Math.floor((result.auth.expiresAtMs - Date.now()) / 1000)))
      : totalSec;
  const expiresAtIso = new Date(Date.now() + remainingSec * 1000).toISOString();

  return authJson(
    req,
    {
      status: 'success',
      data: {
        user: result.auth.user,
        token: result.auth.token,
        expiresAt: expiresAtIso,
      },
    },
    200,
    buildSessionCookie(result.auth.token, remainingSec, req)
  );
}
