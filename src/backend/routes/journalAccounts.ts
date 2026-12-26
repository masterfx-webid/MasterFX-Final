import type { Env } from '../types';
import { corsHeadersForRequest } from '../utils';
import { isPostgresUnavailableError, isTransientPostgresError } from '../db/postgresClient';
import { getAuthenticatedUserDetailed, isTrustedMutationRequest } from '../services/authService';
import {
  deleteUserMetatraderAccount,
  listUserMetatraderAccounts,
  upsertUserMetatraderAccount,
  type StoredMtAccountInput,
} from '../services/metatraderAccountService';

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

// GET /api/journal/accounts
export async function handleListMtAccounts(req: Request, env?: Env): Promise<Response> {
  const authRes = await getAuthenticatedUserDetailed(req, env);
  if (!authRes.auth) {
    if (authRes.transientError) {
      return errRes(
        req,
        'Permintaan belum dapat diproses. Silakan coba lagi.',
        503,
        'POSTGRES_UNAVAILABLE'
      );
    }
    return errRes(req, 'Silakan masuk terlebih dahulu.', 401);
  }
  try {
    const data = await listUserMetatraderAccounts(env, authRes.auth.user.id);
    return jsonRes(req, { status: 'success', data });
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errRes(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
    }
    return errRes(req, err?.message || 'Gagal memuat akun MetaTrader dari database.', 500);
  }
}

// PUT / POST /api/journal/accounts
export async function handleUpsertMtAccount(req: Request, env?: Env): Promise<Response> {
  const authRes = await getAuthenticatedUserDetailed(req, env);
  if (!authRes.auth) {
    if (authRes.transientError) {
      return errRes(
        req,
        'Permintaan belum dapat diproses. Silakan coba lagi.',
        503,
        'POSTGRES_UNAVAILABLE'
      );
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
    return errRes(req, 'Format data akun MetaTrader tidak valid.', 400);
  }
  const accountNumber = String(body?.accountNumber || body?.user || '').trim();
  const host = String(body?.host || body?.serverName || '').trim();
  if (!accountNumber || !host) {
    return errRes(req, 'Nomor akun dan server broker wajib diisi.', 400);
  }
  const input: StoredMtAccountInput = {
    platform: body?.platform === 'mt4' ? 'mt4' : 'mt5',
    accountNumber,
    password: String(body?.password || ''),
    brokerName: String(body?.brokerName || ''),
    serverName: String(body?.serverName || host),
    host,
    port: Number(body?.port || 443) || 443,
    accessList: Array.isArray(body?.accessList) ? body.accessList : [host],
    ...(typeof body?.isInvestor === 'boolean' ? { isInvestor: body.isInvestor } : {}),
    isActive: body?.isActive !== false,
    ...(Number.isFinite(Number(body?.lastBalance)) ? { lastBalance: Number(body.lastBalance) } : {}),
    ...(Number.isFinite(Number(body?.lastEquity)) ? { lastEquity: Number(body.lastEquity) } : {}),
    ...(body?.lastCurrency ? { lastCurrency: String(body.lastCurrency) } : {}),
    lastConnectedAt: Number(body?.lastConnectedAt || Date.now()),
  };
  try {
    const saved = await upsertUserMetatraderAccount(env, authRes.auth.user.id, input);
    return jsonRes(req, { status: 'success', data: { account: saved } });
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errRes(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
    }
    return errRes(req, err?.message || 'Gagal menyimpan akun MetaTrader ke PostgreSQL.', 500);
  }
}

// POST /api/journal/accounts/sync
export async function handleSyncMtAccounts(req: Request, env?: Env): Promise<Response> {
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
    return errRes(req, 'Format payload sinkronisasi tidak valid.', 400);
  }
  const items = Array.isArray(body?.accounts) ? body.accounts : [];
  try {
    let syncedCount = 0;
    for (const item of items.slice(0, 30)) {
      const accNum = String(item?.accountNumber || item?.user || '').trim();
      const host = String(item?.host || item?.serverName || '').trim();
      if (!accNum || !host) continue;
      await upsertUserMetatraderAccount(env, authRes.auth.user.id, {
        platform: item?.platform === 'mt4' ? 'mt4' : 'mt5',
        accountNumber: accNum,
        password: String(item?.password || ''),
        brokerName: String(item?.brokerName || ''),
        serverName: String(item?.serverName || host),
        host,
        port: Number(item?.port || 443) || 443,
        accessList: Array.isArray(item?.accessList) ? item.accessList : [host],
        ...(typeof item?.isInvestor === 'boolean' ? { isInvestor: item.isInvestor } : {}),
        isActive: Boolean(item?.isActive),
        ...(Number.isFinite(Number(item?.lastBalance)) ? { lastBalance: Number(item.lastBalance) } : {}),
        ...(Number.isFinite(Number(item?.lastEquity)) ? { lastEquity: Number(item.lastEquity) } : {}),
        ...(item?.lastCurrency ? { lastCurrency: String(item.lastCurrency) } : {}),
        lastConnectedAt: Number(item?.lastConnectedAt || Date.now()),
      });
      syncedCount += 1;
    }
    const data = await listUserMetatraderAccounts(env, authRes.auth.user.id);
    return jsonRes(req, { status: 'success', data: { ...data, syncedCount } });
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errRes(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
    }
    return errRes(req, err?.message || 'Gagal menyinkronkan akun MetaTrader.', 500);
  }
}

// DELETE /api/journal/accounts/:platform/:accountNumber
export async function handleDeleteMtAccount(
  req: Request,
  platform: string,
  accountNumber: string,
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
    const deleted = await deleteUserMetatraderAccount(
      env,
      authRes.auth.user.id,
      platform === 'mt4' ? 'mt4' : 'mt5',
      accountNumber
    );
    return jsonRes(req, { status: 'success', data: { deleted } });
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errRes(req, 'Permintaan belum dapat diproses. Silakan coba lagi.', 503, 'POSTGRES_UNAVAILABLE');
    }
    return errRes(req, err?.message || 'Gagal menghapus akun MetaTrader dari PostgreSQL.', 500);
  }
}
