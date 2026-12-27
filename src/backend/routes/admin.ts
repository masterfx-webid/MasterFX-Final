import type { Env } from '../types';
import { corsHeadersForRequest } from '../utils';
import {
  MYSQL_SCHEMA_SQL,
  getDatabaseStatus,
  loadFallbackState,
  runMysqlOperation,
  syncMysqlSchemaNow,
  testMysqlConnection,
} from '../db/mysqlClient';
import {
  countAdmins,
  createAnnouncement,
  createUserRecord,
  deleteAnnouncement,
  deleteUserRecord,
  findUserRowByEmailOrUsername,
  findUserRowById,
  getAuthenticatedUserDetailed,
  getClientIp,
  getPlatformSettings,
  isTrustedMutationRequest,
  isValidEmail,
  isValidUsername,
  listActiveSessions,
  listAnnouncements,
  listAuditLogs,
  listUsers,
  logAudit,
  revokeAllUserSessions,
  revokeSessionByPrefix,
  savePlatformSettings,
  updateAnnouncement,
  updateUserRecord,
} from '../services/authService';
import {
  ANNOUNCEMENT_LEVELS,
  USER_ROLES,
  USER_STATUSES,
  isAdminRole,
  isFullAdminRole,
  type AdminOverviewStats,
  type AnnouncementLevel,
  type AuthUser,
  type UserRole,
  type UserStatus,
} from '../../types/auth';

function adminJson(req: Request, data: unknown, status = 200): Response {
  const headers = new Headers(
    corsHeadersForRequest(req, 'application/json; charset=utf-8', {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    })
  );
  return new Response(JSON.stringify(data), { status, headers });
}

function adminError(req: Request, message: string, status = 400): Response {
  return adminJson(req, { status: 'error', message }, status);
}

async function requireAdmin(
  req: Request,
  env: Env | undefined,
  requireFull = false
): Promise<{ user: AuthUser } | Response> {
  const { auth, transientError } = await getAuthenticatedUserDetailed(req, env);
  if (!auth) {
    if (transientError) {
      return adminError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
    }
    return adminError(req, 'Akses ditolak. Silakan masuk terlebih dahulu.', 401);
  }
  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && !isTrustedMutationRequest(req, auth.source)) {
    return adminError(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  if (!isAdminRole(auth.user.role)) {
    return adminError(req, 'Akses khusus Administrator.', 403);
  }
  if (requireFull && !isFullAdminRole(auth.user.role)) {
    return adminError(req, 'Aksi ini hanya dapat dilakukan oleh Admin atau Super Admin.', 403);
  }
  return { user: auth.user };
}

// GET /api/admin/overview
export async function handleAdminOverview(req: Request, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env);
  if (gate instanceof Response) return gate;

  try {
    // Establish single connection first (single-flight on Workers, pooled on Node)
    // and execute all independent read queries in parallel.
    const [dbStatus, recentLogs, sessions, announcements, aggResult] = await Promise.all([
      getDatabaseStatus(env),
      listAuditLogs(env, { limit: 12 }),
      listActiveSessions(env),
      listAnnouncements(env, true),
      runMysqlOperation(env, async (pool) => {
        const [[totals], [roleRows], [audCntRows]] = await Promise.all([
          pool.query(`
            SELECT
              COUNT(*) AS total,
              SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_cnt,
              SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) AS suspended_cnt,
              SUM(CASE WHEN status = 'banned' THEN 1 ELSE 0 END) AS banned_cnt,
              SUM(CASE WHEN created_at >= DATE_SUB(UTC_TIMESTAMP(3), INTERVAL 7 DAY) THEN 1 ELSE 0 END) AS new_7d
            FROM mfx_users
          `),
          pool.query(`SELECT role, COUNT(*) AS cnt FROM mfx_users GROUP BY role`),
          pool.query(`SELECT COUNT(*) AS cnt FROM mfx_audit_logs`),
        ]);
        return { totals, roleRows, audCntRows };
      }),
    ]);

    const roleBreakdown: Record<UserRole, number> = {
      admin: 0,
      user: 0,
    };

    let totalUsers = 0;
    let activeUsers = 0;
    let suspendedUsers = 0;
    let bannedUsers = 0;
    let newUsers7d = 0;
    let auditLogsCount = recentLogs.length;

    if (aggResult.usedMysql) {
      const { totals, roleRows, audCntRows } = aggResult.value;
      const t = Array.isArray(totals) && totals[0] ? (totals[0] as any) : {};
      totalUsers = Number(t.total || 0);
      activeUsers = Number(t.active_cnt || 0);
      suspendedUsers = Number(t.suspended_cnt || 0);
      bannedUsers = Number(t.banned_cnt || 0);
      newUsers7d = Number(t.new_7d || 0);

      if (Array.isArray(roleRows)) {
        for (const r of roleRows as any[]) {
          if (USER_ROLES.includes(r.role)) roleBreakdown[r.role as UserRole] = Number(r.cnt || 0);
        }
      }
      if (Array.isArray(audCntRows) && audCntRows[0]) {
        auditLogsCount = Number((audCntRows[0] as any).cnt || 0);
      }
    } else {
      const state = await loadFallbackState(env);
      const sevenDaysAgo = Date.now() - 7 * 86_400_000;
      totalUsers = state.users.length;
      auditLogsCount = state.auditLogs.length;
      for (const u of state.users) {
        if (u.status === 'active') activeUsers += 1;
        else if (u.status === 'suspended') suspendedUsers += 1;
        else if (u.status === 'banned') bannedUsers += 1;
        if (new Date(u.created_at).getTime() >= sevenDaysAgo) newUsers7d += 1;
        if (USER_ROLES.includes(u.role)) roleBreakdown[u.role] += 1;
      }
    }

    const memRssMb =
      typeof process !== 'undefined' && typeof process.memoryUsage === 'function'
        ? Math.round((process.memoryUsage().rss / (1024 * 1024)) * 10) / 10
        : 0;
    const serverUptimeSec =
      typeof process !== 'undefined' && typeof process.uptime === 'function'
        ? Math.floor(process.uptime())
        : 0;

    const stats: AdminOverviewStats = {
      totalUsers,
      activeUsers,
      suspendedUsers,
      bannedUsers,
      newUsers7d,
      activeSessions: sessions.length,
      activeAnnouncements: announcements.length,
      auditLogsCount,
      roleBreakdown,
      serverUptimeSec,
      memoryRssMb: memRssMb,
      database: dbStatus,
      recentLogs,
    };

    return adminJson(req, { status: 'success', data: stats });
  } catch {
    return adminError(req, 'Koneksi database sedang dipulihkan. Silakan coba lagi sebentar.', 503);
  }
}

// GET /api/admin/users
export async function handleAdminListUsers(req: Request, url: URL, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env);
  if (gate instanceof Response) return gate;

  const data = await listUsers(env, {
    search: url.searchParams.get('search') || '',
    role: url.searchParams.get('role') || '',
    status: url.searchParams.get('status') || '',
    page: Number(url.searchParams.get('page') || 1),
    pageSize: Number(url.searchParams.get('pageSize') || 25),
  });
  return adminJson(req, { status: 'success', data });
}

// POST /api/admin/users
export async function handleAdminCreateUser(req: Request, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return adminError(req, 'Format permintaan tidak valid.', 400);
  }

  const fullName = String(body?.fullName || '').trim();
  const username = String(body?.username || '').trim();
  const email = String(body?.email || '').trim().toLowerCase();
  const password = String(body?.password || '');
  const role: UserRole = USER_ROLES.includes(body?.role) ? body.role : 'user';
  const status: UserStatus = USER_STATUSES.includes(body?.status) ? body.status : 'active';
  if (fullName.length < 2) return adminError(req, 'Nama lengkap minimal 2 karakter.', 400);
  if (!isValidUsername(username)) return adminError(req, 'Username tidak valid (3–32 karakter alfanumerik/._-).', 400);
  if (!isValidEmail(email)) return adminError(req, 'Format email tidak valid.', 400);
  if (password.length < 8) return adminError(req, 'Password minimal 8 karakter.', 400);

  if (await findUserRowByEmailOrUsername(env, email)) {
    return adminError(req, 'Email sudah terdaftar.', 409);
  }
  if (await findUserRowByEmailOrUsername(env, username)) {
    return adminError(req, 'Username sudah digunakan.', 409);
  }

  const created = await createUserRecord(env, {
    username,
    email,
    fullName,
    password,
    role,
    status,
    bio: body?.bio || null,
    emailVerified: Boolean(body?.emailVerified ?? true),
  });

  await logAudit(env, {
    actorUserId: gate.user.id,
    actorEmail: gate.user.email,
    action: 'admin.user_created',
    targetType: 'user',
    targetId: created.id,
    details: { email: created.email, role: created.role },
    ipAddress: getClientIp(req),
  });

  return adminJson(req, { status: 'success', data: { user: created } }, 201);
}

// PATCH /api/admin/users/:id
export async function handleAdminUpdateUser(req: Request, userId: string, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;

  const target = await findUserRowById(env, userId);
  if (!target) return adminError(req, 'User tidak ditemukan.', 404);

  let body: any;
  try {
    body = await req.json();
  } catch {
    return adminError(req, 'Format permintaan tidak valid.', 400);
  }

  const nextRole: UserRole | undefined =
    body?.role !== undefined && USER_ROLES.includes(body.role) ? body.role : undefined;
  const nextStatus: UserStatus | undefined =
    body?.status !== undefined && USER_STATUSES.includes(body.status) ? body.status : undefined;

  if (
    target.role === 'admin' &&
    ((nextRole && nextRole !== 'admin') || (nextStatus && nextStatus !== 'active'))
  ) {
    const activeAdmins = await countAdmins(env);
    if (activeAdmins <= 1) {
      return adminError(req, 'Tidak dapat menurunkan atau menonaktifkan Admin terakhir.', 400);
    }
  }

  const patch: Record<string, any> = {};
  if (typeof body?.fullName === 'string' && body.fullName.trim().length >= 2) {
    patch.fullName = body.fullName.trim();
  }
  if (typeof body?.username === 'string' && body.username.trim() !== target.username) {
    if (!isValidUsername(body.username.trim())) return adminError(req, 'Format username tidak valid.', 400);
    const dup = await findUserRowByEmailOrUsername(env, body.username.trim());
    if (dup && dup.id !== userId) return adminError(req, 'Username sudah digunakan.', 409);
    patch.username = body.username.trim();
  }
  if (typeof body?.email === 'string' && body.email.trim().toLowerCase() !== target.email.toLowerCase()) {
    const e = body.email.trim().toLowerCase();
    if (!isValidEmail(e)) return adminError(req, 'Format email tidak valid.', 400);
    const dup = await findUserRowByEmailOrUsername(env, e);
    if (dup && dup.id !== userId) return adminError(req, 'Email sudah digunakan.', 409);
    patch.email = e;
  }
  if (typeof body?.password === 'string' && body.password.length > 0) {
    if (body.password.length < 8) return adminError(req, 'Password baru minimal 8 karakter.', 400);
    patch.password = body.password;
  }
  if (nextRole) patch.role = nextRole;
  if (nextStatus) patch.status = nextStatus;
  if (body?.bio !== undefined) patch.bio = body.bio;
  if (body?.emailVerified !== undefined) patch.emailVerified = Boolean(body.emailVerified);

  const updated = await updateUserRecord(env, userId, patch);
  if (!updated) return adminError(req, 'Gagal memperbarui user.', 500);

  if (nextStatus === 'banned' || nextStatus === 'suspended') {
    await revokeAllUserSessions(env, userId);
  }

  await logAudit(env, {
    actorUserId: gate.user.id,
    actorEmail: gate.user.email,
    action: 'admin.user_updated',
    targetType: 'user',
    targetId: userId,
    details: {
      role: updated.role,
      status: updated.status,
      passwordReset: Boolean(patch.password),
    },
    ipAddress: getClientIp(req),
  });

  return adminJson(req, { status: 'success', data: { user: updated } });
}

// DELETE /api/admin/users/:id
export async function handleAdminDeleteUser(req: Request, userId: string, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;

  if (userId === gate.user.id) {
    return adminError(req, 'Anda tidak dapat menghapus akun Anda sendiri.', 400);
  }
  const target = await findUserRowById(env, userId);
  if (!target) return adminError(req, 'User tidak ditemukan.', 404);
  if (target.role === 'admin') {
    const activeAdmins = await countAdmins(env);
    if (activeAdmins <= 1) {
      return adminError(req, 'Tidak dapat menghapus Admin terakhir.', 400);
    }
  }

  const deleted = await deleteUserRecord(env, userId);
  if (!deleted) return adminError(req, 'User tidak ditemukan.', 404);

  await logAudit(env, {
    actorUserId: gate.user.id,
    actorEmail: gate.user.email,
    action: 'admin.user_deleted',
    targetType: 'user',
    targetId: userId,
    details: { email: target.email, username: target.username },
    ipAddress: getClientIp(req),
  });

  return adminJson(req, { status: 'success', data: { deleted: true } });
}

// POST /api/admin/users/:id/revoke-sessions
export async function handleAdminRevokeUserSessions(req: Request, userId: string, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;

  const revoked = await revokeAllUserSessions(env, userId);
  await logAudit(env, {
    actorUserId: gate.user.id,
    actorEmail: gate.user.email,
    action: 'admin.user_sessions_revoked',
    targetType: 'user',
    targetId: userId,
    details: { revokedCount: revoked },
    ipAddress: getClientIp(req),
  });
  return adminJson(req, { status: 'success', data: { revokedCount: revoked } });
}

// GET /api/admin/sessions
export async function handleAdminListSessions(req: Request, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env);
  if (gate instanceof Response) return gate;

  const sessions = await listActiveSessions(env);
  return adminJson(req, { status: 'success', data: { sessions } });
}

// POST /api/admin/sessions/revoke
export async function handleAdminRevokeSession(req: Request, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return adminError(req, 'Format permintaan tidak valid.', 400);
  }
  const prefix = String(body?.tokenPrefix || '').trim();
  const ok = await revokeSessionByPrefix(env, prefix);
  if (!ok) return adminError(req, 'Sesi tidak ditemukan atau sudah berakhir.', 404);

  await logAudit(env, {
    actorUserId: gate.user.id,
    actorEmail: gate.user.email,
    action: 'admin.session_revoked',
    targetType: 'session',
    targetId: prefix,
    ipAddress: getClientIp(req),
  });
  return adminJson(req, { status: 'success', data: { revoked: true } });
}

// GET /api/admin/settings
export async function handleAdminGetSettings(req: Request, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env);
  if (gate instanceof Response) return gate;

  const settings = await getPlatformSettings(env);
  return adminJson(req, { status: 'success', data: { settings } });
}

// PUT /api/admin/settings
export async function handleAdminUpdateSettings(req: Request, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return adminError(req, 'Format pengaturan tidak valid.', 400);
  }

  const saved = await savePlatformSettings(env, body?.settings || body, gate.user.id);
  await logAudit(env, {
    actorUserId: gate.user.id,
    actorEmail: gate.user.email,
    action: 'admin.settings_updated',
    targetType: 'settings',
    targetId: 'platform_settings',
    details: {
      maintenanceEnabled: saved.maintenance.enabled,
      allowRegistration: saved.authPolicy.allowRegistration,
    },
    ipAddress: getClientIp(req),
  });
  return adminJson(req, { status: 'success', data: { settings: saved } });
}

// Announcements CRUD
export async function handleAdminListAnnouncements(req: Request, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env);
  if (gate instanceof Response) return gate;

  const announcements = await listAnnouncements(env, false);
  return adminJson(req, { status: 'success', data: { announcements } });
}

export async function handleAdminCreateAnnouncement(req: Request, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return adminError(req, 'Format permintaan tidak valid.', 400);
  }
  const title = String(body?.title || '').trim();
  const content = String(body?.body || '').trim();
  if (!title || !content) return adminError(req, 'Judul dan isi pengumuman wajib diisi.', 400);

  const level: AnnouncementLevel = ANNOUNCEMENT_LEVELS.includes(body?.level) ? body.level : 'info';
  const targetRole =
    body?.targetRole === 'all' || USER_ROLES.includes(body?.targetRole) ? body.targetRole : 'all';

  const item = await createAnnouncement(env, {
    title,
    body: content,
    level,
    targetRole,
    isActive: Boolean(body?.isActive ?? true),
    createdBy: gate.user.email,
  });

  await logAudit(env, {
    actorUserId: gate.user.id,
    actorEmail: gate.user.email,
    action: 'admin.announcement_created',
    targetType: 'announcement',
    targetId: item.id,
    details: { title: item.title, level: item.level },
    ipAddress: getClientIp(req),
  });
  return adminJson(req, { status: 'success', data: { announcement: item } }, 201);
}

export async function handleAdminUpdateAnnouncement(req: Request, id: string, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;

  let body: any;
  try {
    body = await req.json();
  } catch {
    return adminError(req, 'Format permintaan tidak valid.', 400);
  }
  const updated = await updateAnnouncement(env, id, body || {});
  if (!updated) return adminError(req, 'Pengumuman tidak ditemukan.', 404);
  return adminJson(req, { status: 'success', data: { announcement: updated } });
}

export async function handleAdminDeleteAnnouncement(req: Request, id: string, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;

  const ok = await deleteAnnouncement(env, id);
  if (!ok) return adminError(req, 'Pengumuman tidak ditemukan.', 404);
  await logAudit(env, {
    actorUserId: gate.user.id,
    actorEmail: gate.user.email,
    action: 'admin.announcement_deleted',
    targetType: 'announcement',
    targetId: id,
    ipAddress: getClientIp(req),
  });
  return adminJson(req, { status: 'success', data: { deleted: true } });
}

// GET /api/admin/audit-logs
export async function handleAdminAuditLogs(req: Request, url: URL, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env);
  if (gate instanceof Response) return gate;

  const logs = await listAuditLogs(env, {
    search: url.searchParams.get('search') || '',
    action: url.searchParams.get('action') || '',
    limit: Number(url.searchParams.get('limit') || 100),
  });
  return adminJson(req, { status: 'success', data: { logs } });
}

// Database Status / Test / Sync / SQL Schema Export
export async function handleAdminDatabaseStatus(req: Request, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env);
  if (gate instanceof Response) return gate;

  const status = await getDatabaseStatus(env);
  return adminJson(req, { status: 'success', data: { database: status } });
}

export async function handleAdminDatabaseTest(req: Request, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;

  const status = await testMysqlConnection(env);
  await logAudit(env, {
    actorUserId: gate.user.id,
    actorEmail: gate.user.email,
    action: 'admin.database_tested',
    targetType: 'database',
    targetId: status.engine,
    details: { connected: status.connected, latencyMs: status.latencyMs },
    ipAddress: getClientIp(req),
  });
  return adminJson(req, { status: 'success', data: { database: status } });
}

export async function handleAdminDatabaseSync(req: Request, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env, true);
  if (gate instanceof Response) return gate;

  const result = await syncMysqlSchemaNow(env);
  await logAudit(env, {
    actorUserId: gate.user.id,
    actorEmail: gate.user.email,
    action: 'admin.database_schema_sync',
    targetType: 'database',
    targetId: result.status.engine,
    details: { ok: result.ok },
    ipAddress: getClientIp(req),
  });
  return adminJson(req, { status: result.ok ? 'success' : 'error', message: result.message, data: { database: result.status } }, result.ok ? 200 : 503);
}

export async function handleAdminDatabaseSchemaSql(req: Request, env?: Env): Promise<Response> {
  const gate = await requireAdmin(req, env);
  if (gate instanceof Response) return gate;

  return adminJson(req, { status: 'success', data: { sql: MYSQL_SCHEMA_SQL } });
}
