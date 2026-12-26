import type { Env } from '../types';
import { corsHeadersForRequest } from '../utils';
import { isPostgresUnavailableError, isTransientPostgresError } from '../db/postgresClient';
import { getAuthenticatedUserDetailed, isTrustedMutationRequest } from '../services/authService';
import { getUserState, migrateUserState, saveUserState } from '../services/userStateService';

function stateJson(req: Request, data: unknown, status = 200): Response {
  const headers = new Headers(
    corsHeadersForRequest(req, 'application/json; charset=utf-8', {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
    })
  );
  return new Response(JSON.stringify(data), { status, headers });
}

function stateError(req: Request, message: string, status = 400, code?: string): Response {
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

// GET /api/user/state
export async function handleGetUserState(req: Request, env?: Env): Promise<Response> {
  const result = await getAuthenticatedUserDetailed(req, env);
  if (!result.auth) {
    if (result.transientError) {
      return stateError(
        req,
        'Permintaan belum dapat diproses. Silakan coba lagi.',
        503,
        'POSTGRES_UNAVAILABLE'
      );
    }
    return stateError(req, 'Silakan masuk terlebih dahulu untuk memuat pengaturan akun.', 401);
  }
  const auth = result.auth;
  try {
    const record = await getUserState(env, auth.user.id);
    return stateJson(req, {
      status: 'success',
      data: record,
    });
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return stateError(
        req,
        'Permintaan belum dapat diproses. Silakan coba lagi.',
        503,
        'POSTGRES_UNAVAILABLE'
      );
    }
    console.error('[UserState] Failed to load user state:', err);
    return stateError(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
  }
}

// PUT / POST /api/user/state (and POST /api/user/state/flush)
export async function handleSaveUserState(req: Request, env?: Env): Promise<Response> {
  const result = await getAuthenticatedUserDetailed(req, env);
  if (!result.auth) {
    if (result.transientError) {
      return stateError(
        req,
        'Permintaan belum dapat diproses. Silakan coba lagi.',
        503,
        'POSTGRES_UNAVAILABLE'
      );
    }
    return stateError(req, 'Silakan masuk terlebih dahulu untuk menyimpan pengaturan akun.', 401);
  }
  const auth = result.auth;
  if (!isTrustedMutationRequest(req, auth.source)) {
    return stateError(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  let body: any;
  try {
    body = await req.json();
  } catch {
    return stateError(req, 'Format data state tidak valid.', 400);
  }
  const patch = body?.state && typeof body.state === 'object' && !Array.isArray(body.state)
    ? (body.state as Record<string, string>)
    : {};
  const removedKeys = Array.isArray(body?.removedKeys)
    ? body.removedKeys.filter((k: unknown): k is string => typeof k === 'string')
    : [];
  const mode = body?.mode === 'replace' ? 'replace' : 'merge';

  try {
    const saved = await saveUserState(env, auth.user.id, {
      patch,
      removedKeys,
      mode,
    });
    return stateJson(req, {
      status: 'success',
      data: {
        version: saved.version,
        updatedAt: saved.updatedAt,
        dbEngine: saved.dbEngine,
        keyCount: Object.keys(saved.state).length,
      },
    });
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return stateError(
        req,
        'Permintaan belum dapat diproses. Silakan coba lagi.',
        503,
        'POSTGRES_UNAVAILABLE'
      );
    }
    const msg = typeof err?.message === 'string' ? err.message : '';
    if (msg.includes('kunci enkripsi')) {
      return stateError(req, msg, 409);
    }
    console.error('[UserState] Failed to save user state:', err);
    return stateError(req, 'Gagal menyimpan pengaturan akun sementara.', 500);
  }
}

// POST /api/user/state/migrate (one-time verified migration of legacy browser keys into PostgreSQL)
export async function handleMigrateUserState(req: Request, env?: Env): Promise<Response> {
  const result = await getAuthenticatedUserDetailed(req, env);
  if (!result.auth) {
    if (result.transientError) {
      return stateError(
        req,
        'Permintaan belum dapat diproses. Migrasi ditunda agar data lama tetap aman.',
        503,
        'POSTGRES_UNAVAILABLE'
      );
    }
    return stateError(req, 'Silakan masuk terlebih dahulu untuk memigrasikan data lama.', 401);
  }
  const auth = result.auth;
  if (!isTrustedMutationRequest(req, auth.source)) {
    return stateError(req, 'Permintaan lintas origin tidak diizinkan.', 403);
  }
  let body: any;
  try {
    body = await req.json();
  } catch {
    return stateError(req, 'Format data migrasi tidak valid.', 400);
  }
  const legacyState =
    body?.state && typeof body.state === 'object' && !Array.isArray(body.state)
      ? (body.state as Record<string, string>)
      : null;
  if (!legacyState) {
    return stateError(req, 'Payload migrasi harus menyertakan objek state.', 400);
  }
  try {
    const migrated = await migrateUserState(env, auth.user.id, legacyState);
    return stateJson(req, {
      status: 'success',
      data: migrated,
    });
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return stateError(
        req,
        'Permintaan belum dapat diproses. Silakan coba lagi.',
        503,
        'POSTGRES_UNAVAILABLE'
      );
    }
    console.error('[UserState] Migration failed:', err);
    return stateError(req, err?.message || 'Gagal memigrasikan data lama sementara.', 500);
  }
}
