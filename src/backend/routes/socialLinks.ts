import { jsonResponse, errorResponse, getNodeBuiltin, isNodeRuntime } from '../utils';
import { SocialLinkItem, DEFAULT_SOCIAL_LINKS } from '../../types/social';
import staticSocialLinks from '../../../data/social_links.json';

let socialLinksMemoryStore: SocialLinkItem[] | null = null;

function getSeedSocialLinks(): SocialLinkItem[] {
  return Array.isArray(staticSocialLinks) && staticSocialLinks.length > 0
    ? (staticSocialLinks as SocialLinkItem[])
    : DEFAULT_SOCIAL_LINKS;
}

async function loadSocialLinks(): Promise<SocialLinkItem[]> {
  if (socialLinksMemoryStore && socialLinksMemoryStore.length > 0) {
    return socialLinksMemoryStore.map((item) => ({ ...item }));
  }

  const fallbackLinks = getSeedSocialLinks();

  if (isNodeRuntime()) {
    try {
      const fs = await getNodeBuiltin('fs');
      const path = await getNodeBuiltin('path');
      if (fs && path) {
        const dataDir = path.join(process.cwd(), 'data');
        const socialLinksFile = path.join(dataDir, 'social_links.json');

        if (!fs.existsSync(dataDir)) {
          try {
            fs.mkdirSync(dataDir, { recursive: true });
          } catch {}
        }

        if (!fs.existsSync(socialLinksFile)) {
          try {
            fs.writeFileSync(socialLinksFile, JSON.stringify(fallbackLinks, null, 2), 'utf-8');
          } catch {}
          socialLinksMemoryStore = fallbackLinks.map((item) => ({ ...item }));
          return socialLinksMemoryStore.map((item) => ({ ...item }));
        }

        const raw = fs.readFileSync(socialLinksFile, 'utf-8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          socialLinksMemoryStore = parsed;
          return parsed.map((item: SocialLinkItem) => ({ ...item }));
        }
      }
    } catch (err) {
      console.warn('[SocialLinks] Error reading social links file, fallback to defaults:', err);
    }
  }

  socialLinksMemoryStore = fallbackLinks.map((item) => ({ ...item }));
  return socialLinksMemoryStore.map((item) => ({ ...item }));
}

async function saveSocialLinks(links: SocialLinkItem[]): Promise<boolean> {
  socialLinksMemoryStore = links.map((item) => ({ ...item }));

  if (!isNodeRuntime()) {
    return true;
  }

  try {
    const fs = await getNodeBuiltin('fs');
    const path = await getNodeBuiltin('path');
    if (fs && path && typeof fs.writeFileSync === 'function') {
      const dataDir = path.join(process.cwd(), 'data');
      const socialLinksFile = path.join(dataDir, 'social_links.json');
      if (typeof fs.existsSync === 'function' && !fs.existsSync(dataDir)) {
        try {
          fs.mkdirSync(dataDir, { recursive: true });
        } catch {}
      }
      fs.writeFileSync(socialLinksFile, JSON.stringify(links, null, 2), 'utf-8');
    }
    return true;
  } catch (err) {
    console.error('[SocialLinks] Error writing social links file:', err);
    return false;
  }
}

// GET /api/social-links
export async function handleGetSocialLinks(_req: Request): Promise<Response> {
  const links: SocialLinkItem[] = await loadSocialLinks();
  const sorted = [...links].sort((a, b) => (a.order || 0) - (b.order || 0));

  return jsonResponse({
    status: 'success',
    data: sorted,
    timestamp: new Date().toISOString(),
  }, 200, 'no-cache');
}

// PUT /api/social-links
export async function handleUpdateSocialLinks(req: Request): Promise<Response> {
  try {
    const body = await req.json();
    if (!Array.isArray(body)) {
      return errorResponse('Payload data harus berupa array link media sosial', 400);
    }

    const cleaned: SocialLinkItem[] = body.map((item: any, index: number) => ({
      id: String(item.id || `soc_${Date.now()}_${index}`),
      platform: item.platform || 'other',
      title: String(item.title || 'Media Sosial').trim(),
      description: String(item.description || '').trim(),
      url: String(item.url || '').trim(),
      isEnabled: Boolean(item.isEnabled),
      order: typeof item.order === 'number' ? item.order : index + 1,
      badge: item.badge ? String(item.badge).trim().toUpperCase() : undefined,
      updatedAt: new Date().toISOString(),
    }));

    const saved = await saveSocialLinks(cleaned);
    if (!saved) {
      return errorResponse('Gagal menyimpan perubahan ke file sistem', 500);
    }

    return jsonResponse({
      status: 'success',
      message: 'Daftar media sosial berhasil disimpan',
      data: cleaned,
    }, 200, 'no-cache');
  } catch (err: any) {
    return errorResponse(err.message || 'Gagal memproses permintaan', 400);
  }
}

// POST /api/social-links
export async function handleCreateSocialLink(req: Request): Promise<Response> {
  try {
    const body = await req.json();
    const { platform, title, description, url, isEnabled, badge } = body;

    if (!title || !url) {
      return errorResponse('Judul dan URL link wajib diisi', 400);
    }

    const currentLinks = await loadSocialLinks();
    const newLink: SocialLinkItem = {
      id: `soc_${Date.now()}`,
      platform: platform || 'website',
      title: String(title).trim(),
      description: String(description || '').trim(),
      url: String(url).trim(),
      isEnabled: isEnabled !== undefined ? Boolean(isEnabled) : true,
      order: currentLinks.length + 1,
      badge: badge ? String(badge).trim().toUpperCase() : undefined,
      updatedAt: new Date().toISOString(),
    };

    currentLinks.push(newLink);
    await saveSocialLinks(currentLinks);

    return jsonResponse({
      status: 'success',
      message: 'Media sosial baru berhasil ditambahkan',
      data: newLink,
    }, 201, 'no-cache');
  } catch (err: any) {
    return errorResponse(err.message || 'Gagal menambahkan link', 400);
  }
}

// PATCH /api/social-links/:id
export async function handlePatchSocialLink(req: Request, url: URL): Promise<Response> {
  const parts = url.pathname.split('/');
  const linkId = parts[parts.length - 1];

  if (!linkId) {
    return errorResponse('ID media sosial tidak ditemukan', 400);
  }

  try {
    const body = await req.json();
    const currentLinks = await loadSocialLinks();
    const index = currentLinks.findIndex((l) => l.id === linkId);

    if (index === -1) {
      return errorResponse('Data media sosial tidak ditemukan', 404);
    }

    const current = currentLinks[index];
    const updated: SocialLinkItem = {
      ...current,
      platform: body.platform !== undefined ? body.platform : current.platform,
      title: body.title !== undefined ? String(body.title).trim() : current.title,
      description: body.description !== undefined ? String(body.description).trim() : current.description,
      url: body.url !== undefined ? String(body.url).trim() : current.url,
      isEnabled: body.isEnabled !== undefined ? Boolean(body.isEnabled) : current.isEnabled,
      order: typeof body.order === 'number' ? body.order : current.order,
      badge: body.badge !== undefined ? (body.badge ? String(body.badge).trim().toUpperCase() : undefined) : current.badge,
      updatedAt: new Date().toISOString(),
    };

    currentLinks[index] = updated;
    await saveSocialLinks(currentLinks);

    return jsonResponse({
      status: 'success',
      message: `Link "${updated.title}" berhasil diperbarui`,
      data: updated,
    }, 200, 'no-cache');
  } catch (err: any) {
    return errorResponse(err.message || 'Gagal memperbarui link', 400);
  }
}

// POST /api/social-links/:id/toggle
export async function handleToggleSocialLink(req: Request, url: URL): Promise<Response> {
  const parts = url.pathname.split('/');
  const linkId = parts[parts.length - 2];

  if (!linkId) {
    return errorResponse('ID media sosial tidak valid', 400);
  }

  const currentLinks = await loadSocialLinks();
  const index = currentLinks.findIndex((l) => l.id === linkId);

  if (index === -1) {
    return errorResponse('Media sosial tidak ditemukan', 404);
  }

  let nextEnabledState = !currentLinks[index].isEnabled;
  try {
    const body = await req.json();
    if (body && typeof body.isEnabled === 'boolean') {
      nextEnabledState = body.isEnabled;
    }
  } catch {
    // toggle default
  }

  currentLinks[index].isEnabled = nextEnabledState;
  currentLinks[index].updatedAt = new Date().toISOString();
  await saveSocialLinks(currentLinks);

  return jsonResponse({
    status: 'success',
    message: `Status "${currentLinks[index].title}" diubah menjadi ${nextEnabledState ? 'Aktif' : 'Nonaktif'}`,
    data: currentLinks[index],
  }, 200, 'no-cache');
}

// DELETE /api/social-links/:id
export async function handleDeleteSocialLink(_req: Request, url: URL): Promise<Response> {
  const parts = url.pathname.split('/');
  const linkId = parts[parts.length - 1];

  if (!linkId) {
    return errorResponse('ID media sosial tidak ditemukan', 400);
  }

  const currentLinks = await loadSocialLinks();
  const filtered = currentLinks.filter((l) => l.id !== linkId);

  if (filtered.length === currentLinks.length) {
    return errorResponse('Media sosial tidak ditemukan', 404);
  }

  await saveSocialLinks(filtered);

  return jsonResponse({
    status: 'success',
    message: 'Media sosial berhasil dihapus',
  }, 200, 'no-cache');
}

// POST /api/social-links/reset
export async function handleResetSocialLinks(_req: Request): Promise<Response> {
  await saveSocialLinks(DEFAULT_SOCIAL_LINKS);

  return jsonResponse({
    status: 'success',
    message: 'Media sosial berhasil dikembalikan ke pengaturan awal',
    data: DEFAULT_SOCIAL_LINKS,
  }, 200, 'no-cache');
}

