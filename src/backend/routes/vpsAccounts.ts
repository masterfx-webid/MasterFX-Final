import type { Env } from '../types';
import { corsHeadersForRequest } from '../utils';
import { getAuthenticatedUserDetailed, isTrustedMutationRequest } from '../services/authService';
import { isPostgresUnavailableError, isTransientPostgresError } from '../db/postgresClient';
import {
  deleteUserVpsAccount,
  listUserVpsAccounts,
  setActiveVpsAccount,
  StoredVpsAccountInput,
  upsertUserVpsAccount,
} from '../services/vpsAccountService';

function jsonRes(req: Request, data: unknown, status = 200): Response {
  const headers = new Headers(
    corsHeadersForRequest(req, 'application/json; charset=utf-8', {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    })
  );
  return new Response(JSON.stringify(data), { status, headers });
}

function errRes(req: Request, message: string, status = 400, code?: string): Response {
  const headers = new Headers(
    corsHeadersForRequest(req, 'application/json; charset=utf-8', {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      ...(status === 503 ? { 'Retry-After': '1' } : {}),
    })
  );
  return new Response(
    JSON.stringify({ status: 'error', message, ...(code ? { code } : {}) }),
    { status, headers }
  );
}

function mapVpsAccountInput(raw: any, forceActive?: boolean): StoredVpsAccountInput | null {
  const host = String(raw?.host || '').trim();
  if (!host) return null;
  const agentPort = Number(raw?.agentPort) || 3847;
  const profileId = String(raw?.id || raw?.profileId || `${host.toLowerCase()}:${agentPort}`).trim();
  return {
    profileId,
    label: String(raw?.label || `${raw?.username || 'root'}@${host}`),
    host,
    sshPort: Number(raw?.sshPort) || 22,
    username: String(raw?.username || 'root'),
    agentPort,
    agentToken: String(raw?.agentToken || '').trim(),
    isActive: typeof forceActive === 'boolean' ? forceActive : raw?.isActive !== false,
    ...(raw?.lastMtAccountNumber
      ? { lastMtAccountNumber: String(raw.lastMtAccountNumber) }
      : {}),
    ...(typeof raw?.reachableExternally === 'boolean'
      ? { reachableExternally: raw.reachableExternally }
      : {}),
    ...(Number.isFinite(Number(raw?.provisionedAtMs))
      ? { provisionedAtMs: Number(raw.provisionedAtMs) }
      : {}),
    ...(Number.isFinite(Number(raw?.lastSyncedAtMs))
      ? { lastSyncedAtMs: Number(raw.lastSyncedAtMs) }
      : {}),
    expiresAtMs:
      typeof raw?.expiresAtMs === 'number' && Number.isFinite(raw.expiresAtMs) && raw.expiresAtMs > 0
        ? Math.round(raw.expiresAtMs)
        : null,
    billingCycleDays:
      typeof raw?.billingCycleDays === 'number' &&
      Number.isFinite(raw.billingCycleDays) &&
      raw.billingCycleDays >= 1
        ? Math.min(3650, Math.round(raw.billingCycleDays))
        : null,
    osInstalledAtMs:
      typeof raw?.osInstalledAtMs === 'number' &&
      Number.isFinite(raw.osInstalledAtMs) &&
      raw.osInstalledAtMs > 0
        ? Math.round(raw.osInstalledAtMs)
        : null,
    workerFirstStartedAtMs:
      typeof raw?.workerFirstStartedAtMs === 'number' &&
      Number.isFinite(raw.workerFirstStartedAtMs) &&
      raw.workerFirstStartedAtMs > 0
        ? Math.round(raw.workerFirstStartedAtMs)
        : null,
    hostInfo: raw?.hostInfo && typeof raw.hostInfo === 'object' ? raw.hostInfo : null,
    lastConnectedAtMs: Number(raw?.lastConnectedAtMs || Date.now()),
  };
}

// GET /api/vps/accounts
export async function handleListVpsAccounts(req: Request, env?: Env): Promise<Response> {
  const authRes = await getAuthenticatedUserDetailed(req, env);
  if (!authRes.auth) {
    if (authRes.transientError) {
      return errRes(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
    }
    return errRes(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  try {
    const data = await listUserVpsAccounts(env, authRes.auth.user.id);
    return jsonRes(req, { status: 'success', data });
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errRes(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
    }
    return errRes(req, err?.message || 'Gagal memuat akun VPS dari database.', 500);
  }
}

// PUT / POST /api/vps/accounts
export async function handleUpsertVpsAccount(req: Request, env?: Env): Promise<Response> {
  const authRes = await getAuthenticatedUserDetailed(req, env);
  if (!authRes.auth) {
    if (authRes.transientError) {
      return errRes(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
    }
    return errRes(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  if (!isTrustedMutationRequest(req, authRes.auth.source)) {
    return errRes(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  let body: any;
  try {
    body = await req.json();
  } catch {
    return errRes(req, 'Format data akun VPS tidak valid.', 400);
  }
  const input = mapVpsAccountInput(body);
  if (!input) {
    return errRes(req, 'Host/IP VPS wajib diisi.', 400);
  }
  try {
    const profile = await upsertUserVpsAccount(env, authRes.auth.user.id, input);
    return jsonRes(req, { status: 'success', data: { profile } });
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errRes(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
    }
    return errRes(req, err?.message || 'Gagal menyimpan akun VPS ke PostgreSQL.', 500);
  }
}

// POST /api/vps/accounts/sync
export async function handleSyncVpsAccounts(req: Request, env?: Env): Promise<Response> {
  const authRes = await getAuthenticatedUserDetailed(req, env);
  if (!authRes.auth) {
    if (authRes.transientError) {
      return errRes(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
    }
    return errRes(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  if (!isTrustedMutationRequest(req, authRes.auth.source)) {
    return errRes(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  let body: any;
  try {
    body = await req.json();
  } catch {
    return errRes(req, 'Format payload sinkronisasi akun VPS tidak valid.', 400);
  }
  const items = Array.isArray(body?.profiles) ? body.profiles : [];
  const activeProfileId =
    typeof body?.activeProfileId === 'string' && body.activeProfileId.trim()
      ? body.activeProfileId.trim()
      : null;
  try {
    let syncedCount = 0;
    for (const item of items.slice(0, 30)) {
      const host = String(item?.host || '').trim();
      const agentPort = Number(item?.agentPort) || 3847;
      const itemId = String(item?.id || item?.profileId || `${host.toLowerCase()}:${agentPort}`).trim();
      const input = mapVpsAccountInput(
        item,
        activeProfileId ? itemId === activeProfileId : Boolean(item?.isActive)
      );
      if (!input) continue;
      await upsertUserVpsAccount(env, authRes.auth.user.id, input);
      syncedCount += 1;
    }
    const data = await listUserVpsAccounts(env, authRes.auth.user.id);
    return jsonRes(req, { status: 'success', data: { ...data, syncedCount } });
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errRes(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
    }
    return errRes(req, err?.message || 'Gagal menyinkronkan akun VPS.', 500);
  }
}

// POST /api/vps/accounts/active
export async function handleSetActiveVpsAccount(req: Request, env?: Env): Promise<Response> {
  const authRes = await getAuthenticatedUserDetailed(req, env);
  if (!authRes.auth) {
    if (authRes.transientError) {
      return errRes(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
    }
    return errRes(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  if (!isTrustedMutationRequest(req, authRes.auth.source)) {
    return errRes(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  let body: any;
  try {
    body = await req.json();
  } catch {
    body = {};
  }
  const profileId =
    typeof body?.profileId === 'string' && body.profileId.trim() ? body.profileId.trim() : null;
  try {
    const updated = await setActiveVpsAccount(env, authRes.auth.user.id, profileId);
    return jsonRes(req, { status: 'success', data: { updated, activeProfileId: profileId } });
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errRes(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
    }
    return errRes(req, err?.message || 'Gagal memperbarui VPS aktif di database.', 500);
  }
}

// DELETE /api/vps/accounts/:profileId
export async function handleDeleteVpsAccount(
  req: Request,
  profileId: string,
  env?: Env
): Promise<Response> {
  const authRes = await getAuthenticatedUserDetailed(req, env);
  if (!authRes.auth) {
    if (authRes.transientError) {
      return errRes(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
    }
    return errRes(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  if (!isTrustedMutationRequest(req, authRes.auth.source)) {
    return errRes(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  try {
    const deleted = await deleteUserVpsAccount(env, authRes.auth.user.id, profileId);
    return jsonRes(req, { status: 'success', data: { deleted } });
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errRes(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
    }
    return errRes(req, err?.message || 'Gagal menghapus akun VPS dari PostgreSQL.', 500);
  }
}
