import type { Env } from '../types';
import { jsonResponse, errorResponse } from '../utils';
import {
  isPostgresUnavailableError,
  isTransientPostgresError,
  PostgresUnavailableError,
  resolvePostgresConfig,
  runPostgresOperation,
  runPostgresTransaction,
} from '../db/postgresClient';
import { getAuthenticatedUserDetailed, isTrustedMutationRequest } from '../services/authService';
import { isAdminRole } from '../../types/auth';
import { SocialLinkItem, DEFAULT_SOCIAL_LINKS } from '../../types/social';

let socialLinksCache: { items: SocialLinkItem[]; at: number } | null = null;
let inMemorySocialLinks: SocialLinkItem[] = DEFAULT_SOCIAL_LINKS.map((item) => ({ ...item }));
const CACHE_TTL_MS = 15_000;

function mapRowToSocialLink(row: Record<string, any>): SocialLinkItem {
  return {
    id: String(row.id),
    platform: (row.platform || 'other') as SocialLinkItem['platform'],
    title: String(row.title || 'Media Sosial'),
    description: String(row.description || ''),
    url: String(row.url || ''),
    isEnabled: Boolean(Number(row.is_enabled)),
    order: Number(row.sort_order ?? 0),
    badge: row.badge ? String(row.badge) : undefined,
    updatedAt: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

async function ensureAdmin(req: Request, env?: Env): Promise<Response | null> {
  const result = await getAuthenticatedUserDetailed(req, env);
  if (!result.auth) {
    if (result.transientError) {
      return errorResponse('Permintaan belum dapat diproses. Silakan coba lagi.', 503);
    }
    return errorResponse('Akses ditolak. Silakan masuk terlebih dahulu.', 401);
  }
  if (!isTrustedMutationRequest(req, result.auth.source)) {
    return errorResponse('Permintaan lintas origin tidak diizinkan.', 403);
  }
  if (!isAdminRole(result.auth.user.role)) {
    return errorResponse('Hanya administrator yang dapat mengubah daftar media sosial.', 403);
  }
  return null;
}

async function loadSocialLinks(env?: Env, skipCache = false): Promise<SocialLinkItem[]> {
  if (!resolvePostgresConfig(env).configured) {
    return inMemorySocialLinks.map((item) => ({ ...item }));
  }
  if (!skipCache && socialLinksCache && Date.now() - socialLinksCache.at < CACHE_TTL_MS) {
    return socialLinksCache.items.map((item) => ({ ...item }));
  }
  try {
    const op = await runPostgresOperation(
      env,
      (pool) =>
        pool.query(
          `SELECT id, platform, title, description, url, is_enabled, sort_order, badge, updated_at
           FROM mfx_social_links
           ORDER BY sort_order ASC, id ASC`
        ),
      { maxRetries: 2 }
    );
    if (!op.usedPostgres) {
      throw new PostgresUnavailableError(undefined, true);
    }
    const [rows] = op.value as any;
    const items = Array.isArray(rows) ? rows.map((r: any) => mapRowToSocialLink(r)) : [];
    socialLinksCache = { items, at: Date.now() };
    return items.map((item) => ({ ...item }));
  } catch (err) {
    if (socialLinksCache && (isPostgresUnavailableError(err) || isTransientPostgresError(err))) {
      return socialLinksCache.items.map((item) => ({ ...item }));
    }
    throw err;
  }
}

async function replaceAllSocialLinks(env: Env | undefined, links: SocialLinkItem[]): Promise<void> {
  if (!resolvePostgresConfig(env).configured) {
    inMemorySocialLinks = links.map((item) => ({ ...item }));
    socialLinksCache = { items: inMemorySocialLinks.map((item) => ({ ...item })), at: Date.now() };
    return;
  }
  await runPostgresTransaction(env, async (conn) => {
    await conn.query(`DELETE FROM mfx_social_links`);
    for (let i = 0; i < links.length; i += 1) {
      const item = links[i];
      await conn.query(
        `INSERT INTO mfx_social_links (id, platform, title, description, url, is_enabled, sort_order, badge, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP)`,
        [
          item.id.slice(0, 64),
          String(item.platform || 'other').slice(0, 40),
          item.title.slice(0, 120),
          String(item.description || '').slice(0, 500),
          item.url.slice(0, 500),
          item.isEnabled ? 1 : 0,
          typeof item.order === 'number' ? item.order : i + 1,
          item.badge ? String(item.badge).slice(0, 40) : null,
        ]
      );
    }
  });
  socialLinksCache = { items: links.map((item) => ({ ...item })), at: Date.now() };
}

// GET /api/social-links
export async function handleGetSocialLinks(_req: Request, env?: Env): Promise<Response> {
  try {
    const links = await loadSocialLinks(env);
    return jsonResponse({
      status: 'success',
      data: links,
      timestamp: new Date().toISOString(),
    }, 200, 'no-cache');
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errorResponse('Permintaan belum dapat diproses. Silakan coba lagi.', 503);
    }
    return errorResponse(err?.message || 'Gagal memuat media sosial.', 500);
  }
}

// PUT /api/social-links
export async function handleUpdateSocialLinks(req: Request, env?: Env): Promise<Response> {
  const denied = await ensureAdmin(req, env);
  if (denied) return denied;
  try {
    const body = await req.json();
    if (!Array.isArray(body)) {
      return errorResponse('Payload data harus berupa array link media sosial', 400);
    }
    const cleaned: SocialLinkItem[] = body.map((item: any, index: number) => ({
      id: String(item.id || `soc_${Date.now()}_${index}`).slice(0, 64),
      platform: item.platform || 'other',
      title: String(item.title || 'Media Sosial').trim().slice(0, 120),
      description: String(item.description || '').trim().slice(0, 500),
      url: String(item.url || '').trim().slice(0, 500),
      isEnabled: Boolean(item.isEnabled),
      order: typeof item.order === 'number' ? item.order : index + 1,
      badge: item.badge ? String(item.badge).trim().toUpperCase().slice(0, 40) : undefined,
      updatedAt: new Date().toISOString(),
    }));
    await replaceAllSocialLinks(env, cleaned);
    return jsonResponse({
      status: 'success',
      message: 'Daftar media sosial berhasil disimpan',
      data: cleaned,
    }, 200, 'no-cache');
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errorResponse('Permintaan belum dapat diproses. Silakan coba lagi.', 503);
    }
    return errorResponse(err?.message || 'Gagal memproses permintaan', 400);
  }
}

// POST /api/social-links
export async function handleCreateSocialLink(req: Request, env?: Env): Promise<Response> {
  const denied = await ensureAdmin(req, env);
  if (denied) return denied;
  try {
    const body = await req.json();
    const { platform, title, description, url, isEnabled, badge } = body;
    if (!title || !url) {
      return errorResponse('Judul dan URL link wajib diisi', 400);
    }
    const currentLinks = await loadSocialLinks(env, true);
    const newLink: SocialLinkItem = {
      id: `soc_${Date.now()}`,
      platform: platform || 'website',
      title: String(title).trim().slice(0, 120),
      description: String(description || '').trim().slice(0, 500),
      url: String(url).trim().slice(0, 500),
      isEnabled: isEnabled !== undefined ? Boolean(isEnabled) : true,
      order: currentLinks.length + 1,
      badge: badge ? String(badge).trim().toUpperCase().slice(0, 40) : undefined,
      updatedAt: new Date().toISOString(),
    };
    if (!resolvePostgresConfig(env).configured) {
      inMemorySocialLinks = [...inMemorySocialLinks, newLink];
      socialLinksCache = { items: inMemorySocialLinks.map((item) => ({ ...item })), at: Date.now() };
      return jsonResponse({
        status: 'success',
        message: 'Media sosial baru berhasil ditambahkan',
        data: newLink,
      }, 201, 'no-cache');
    }
    const op = await runPostgresOperation(
      env,
      (pool) =>
        pool.query(
          `INSERT INTO mfx_social_links (id, platform, title, description, url, is_enabled, sort_order, badge, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP)`,
          [
            newLink.id,
            String(newLink.platform).slice(0, 40),
            newLink.title,
            newLink.description,
            newLink.url,
            newLink.isEnabled ? 1 : 0,
            newLink.order,
            newLink.badge || null,
          ]
        ),
      { maxRetries: 2 }
    );
    if (!op.usedPostgres) {
      throw new PostgresUnavailableError(undefined, true);
    }
    socialLinksCache = null;
    return jsonResponse({
      status: 'success',
      message: 'Media sosial baru berhasil ditambahkan',
      data: newLink,
    }, 201, 'no-cache');
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errorResponse('Permintaan belum dapat diproses. Silakan coba lagi.', 503);
    }
    return errorResponse(err?.message || 'Gagal menambahkan link', 400);
  }
}

// PATCH /api/social-links/:id
export async function handlePatchSocialLink(req: Request, url: URL, env?: Env): Promise<Response> {
  const denied = await ensureAdmin(req, env);
  if (denied) return denied;
  const parts = url.pathname.split('/');
  const linkId = parts[parts.length - 1];
  if (!linkId) {
    return errorResponse('ID media sosial tidak ditemukan', 400);
  }
  try {
    const body = await req.json();
    const currentLinks = await loadSocialLinks(env, true);
    const current = currentLinks.find((l) => l.id === linkId);
    if (!current) {
      return errorResponse('Data media sosial tidak ditemukan', 404);
    }
    const updated: SocialLinkItem = {
      ...current,
      platform: body.platform !== undefined ? body.platform : current.platform,
      title: body.title !== undefined ? String(body.title).trim().slice(0, 120) : current.title,
      description: body.description !== undefined ? String(body.description).trim().slice(0, 500) : current.description,
      url: body.url !== undefined ? String(body.url).trim().slice(0, 500) : current.url,
      isEnabled: body.isEnabled !== undefined ? Boolean(body.isEnabled) : current.isEnabled,
      order: typeof body.order === 'number' ? body.order : current.order,
      badge: body.badge !== undefined ? (body.badge ? String(body.badge).trim().toUpperCase().slice(0, 40) : undefined) : current.badge,
      updatedAt: new Date().toISOString(),
    };
    if (!resolvePostgresConfig(env).configured) {
      inMemorySocialLinks = inMemorySocialLinks.map((l) => (l.id === linkId ? updated : l));
      socialLinksCache = { items: inMemorySocialLinks.map((item) => ({ ...item })), at: Date.now() };
      return jsonResponse({
        status: 'success',
        message: `Link "${updated.title}" berhasil diperbarui`,
        data: updated,
      }, 200, 'no-cache');
    }
    const op = await runPostgresOperation(
      env,
      (pool) =>
        pool.query(
          `UPDATE mfx_social_links
           SET platform = $1, title = $2, description = $3, url = $4, is_enabled = $5, sort_order = $6, badge = $7, updated_at = CURRENT_TIMESTAMP
           WHERE id = $8`,
          [
            String(updated.platform).slice(0, 40),
            updated.title,
            updated.description,
            updated.url,
            updated.isEnabled ? 1 : 0,
            updated.order,
            updated.badge || null,
            linkId,
          ]
        ),
      { maxRetries: 2 }
    );
    if (!op.usedPostgres) {
      throw new PostgresUnavailableError(undefined, true);
    }
    socialLinksCache = null;
    return jsonResponse({
      status: 'success',
      message: `Link "${updated.title}" berhasil diperbarui`,
      data: updated,
    }, 200, 'no-cache');
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errorResponse('Permintaan belum dapat diproses. Silakan coba lagi.', 503);
    }
    return errorResponse(err?.message || 'Gagal memperbarui link', 400);
  }
}

// POST /api/social-links/:id/toggle
export async function handleToggleSocialLink(req: Request, url: URL, env?: Env): Promise<Response> {
  const denied = await ensureAdmin(req, env);
  if (denied) return denied;
  const parts = url.pathname.split('/');
  const linkId = parts[parts.length - 2];
  if (!linkId) {
    return errorResponse('ID media sosial tidak valid', 400);
  }
  try {
    const currentLinks = await loadSocialLinks(env, true);
    const current = currentLinks.find((l) => l.id === linkId);
    if (!current) {
      return errorResponse('Media sosial tidak ditemukan', 404);
    }
    let nextEnabledState = !current.isEnabled;
    try {
      const body = await req.json();
      if (body && typeof body.isEnabled === 'boolean') {
        nextEnabledState = body.isEnabled;
      }
    } catch {
      // toggle default
    }
    const updated: SocialLinkItem = {
      ...current,
      isEnabled: nextEnabledState,
      updatedAt: new Date().toISOString(),
    };
    if (!resolvePostgresConfig(env).configured) {
      inMemorySocialLinks = inMemorySocialLinks.map((l) => (l.id === linkId ? updated : l));
      socialLinksCache = { items: inMemorySocialLinks.map((item) => ({ ...item })), at: Date.now() };
      return jsonResponse({
        status: 'success',
        message: `Status "${updated.title}" diubah menjadi ${nextEnabledState ? 'Aktif' : 'Nonaktif'}`,
        data: updated,
      }, 200, 'no-cache');
    }
    const op = await runPostgresOperation(
      env,
      (pool) =>
        pool.query(
          `UPDATE mfx_social_links SET is_enabled = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2`,
          [nextEnabledState ? 1 : 0, linkId]
        ),
      { maxRetries: 2 }
    );
    if (!op.usedPostgres) {
      throw new PostgresUnavailableError(undefined, true);
    }
    socialLinksCache = null;
    return jsonResponse({
      status: 'success',
      message: `Status "${updated.title}" diubah menjadi ${nextEnabledState ? 'Aktif' : 'Nonaktif'}`,
      data: updated,
    }, 200, 'no-cache');
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errorResponse('Permintaan belum dapat diproses. Silakan coba lagi.', 503);
    }
    return errorResponse(err?.message || 'Gagal memperbarui status', 400);
  }
}

// DELETE /api/social-links/:id
export async function handleDeleteSocialLink(req: Request, url: URL, env?: Env): Promise<Response> {
  const denied = await ensureAdmin(req, env);
  if (denied) return denied;
  const parts = url.pathname.split('/');
  const linkId = parts[parts.length - 1];
  if (!linkId) {
    return errorResponse('ID media sosial tidak ditemukan', 400);
  }
  try {
    if (!resolvePostgresConfig(env).configured) {
      const prevLen = inMemorySocialLinks.length;
      inMemorySocialLinks = inMemorySocialLinks.filter((l) => l.id !== linkId);
      if (inMemorySocialLinks.length === prevLen) {
        return errorResponse('Media sosial tidak ditemukan', 404);
      }
      socialLinksCache = { items: inMemorySocialLinks.map((item) => ({ ...item })), at: Date.now() };
      return jsonResponse({
        status: 'success',
        message: 'Media sosial berhasil dihapus',
      }, 200, 'no-cache');
    }
    const op = await runPostgresOperation(
      env,
      (pool) => pool.query(`DELETE FROM mfx_social_links WHERE id = $1`, [linkId]),
      { maxRetries: 2 }
    );
    if (!op.usedPostgres) {
      throw new PostgresUnavailableError(undefined, true);
    }
    const [result] = op.value as any;
    const affected = Number((result as any)?.affectedRows || 0);
    if (affected === 0) {
      return errorResponse('Media sosial tidak ditemukan', 404);
    }
    socialLinksCache = null;
    return jsonResponse({
      status: 'success',
      message: 'Media sosial berhasil dihapus',
    }, 200, 'no-cache');
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errorResponse('Permintaan belum dapat diproses. Silakan coba lagi.', 503);
    }
    return errorResponse(err?.message || 'Gagal menghapus link', 400);
  }
}

// POST /api/social-links/reset
export async function handleResetSocialLinks(req: Request, env?: Env): Promise<Response> {
  const denied = await ensureAdmin(req, env);
  if (denied) return denied;
  try {
    await replaceAllSocialLinks(env, DEFAULT_SOCIAL_LINKS);
    return jsonResponse({
      status: 'success',
      message: 'Media sosial berhasil dikembalikan ke pengaturan awal',
      data: DEFAULT_SOCIAL_LINKS,
    }, 200, 'no-cache');
  } catch (err: any) {
    if (isPostgresUnavailableError(err) || isTransientPostgresError(err)) {
      return errorResponse('Permintaan belum dapat diproses. Silakan coba lagi.', 503);
    }
    return errorResponse(err?.message || 'Gagal mereset media sosial', 400);
  }
}
