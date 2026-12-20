import { jsonResponse, errorResponse, corsHeaders, getNodeBuiltin, isNodeRuntime } from '../utils';
import { Env } from '../types';

export interface TvHealthItem {
  id: string;
  streamUrl: string;
  fallbackUrl?: string;
  country?: string;
  category?: string;
}

// In-memory health registry
const healthStatusMap = new Map<string, { isWorking: boolean; checkedAt: number }>();

// Pre-seed known verified working channels so they are available immediately at 0ms
const KNOWN_VERIFIED_WORKING_IDS = new Set([
  'bloomberg',
  'cnbc',
  'aljazeera',
  'tvri_nasional',
  'tvri_world',
  'tvri_dki',
  'tvri_jabar',
  'tvri_jateng',
  'tvri_jatim',
  'tvri_bali',
  'tvri_jogja',
  'metrotv',
  'daai_tv',
  'btv_indonesia',
  'fame_fEk1aZZhOygCxY', // Ahsan TV
  'dw_english',
  'fame_o2PfBDwt7tySj4', // Angel TV Indonesia
  'fame_TKjF9Dh5jBDraW', // Ashiil TV
  'fame_wgCHFkD8F6PNpc', // Astha TV
  'fame_KOhwshxakg9PIS', // Banjar TV
  'fame_Oc19gUQD1UBDsM', // Banten TV
  'fame_cRaI25IFiA9iJp', // BMS TV
  'fame_lV8zHLVhKEPFpW', // BRTV
  'fame_XPSVuVs1TyQFaN', // BTV
  'fame_csTsVz553duuxV', // Caruban TV
  'fame_vd1yZSp74MjEYU', // DAAI TV
  'fame_JTbs2lIH8ln5ro', // Davika TV
  'fame_iHcfV4gwyUQYof', // Dens Food Channel
  'fame_ksjOnBMCR8R7y0', // Dhamma TV
]);

// Pre-seed known dead channels so they are immediately excluded
const KNOWN_DEAD_IDS = new Set([
  'kompastv',
  'aktv',
  'fame_vNzaBFNwp2L4XM', // AKTV
  'fame_YJjt1kMM9xV6J0', // Astro Blitar TV
  'fame_u2sCANZ3ft5IKm', // Bungo TV
  'fame_N3zJpSm2a2L4kM', // PKTV
  'france24_en',
  'nhk_world',
]);

KNOWN_VERIFIED_WORKING_IDS.forEach((id) => {
  healthStatusMap.set(id, { isWorking: true, checkedAt: Date.now() });
});

KNOWN_DEAD_IDS.forEach((id) => {
  healthStatusMap.set(id, { isWorking: false, checkedAt: Date.now() });
});

/**
 * Probes a TV channel stream URL to see if it responds with valid HTTP video stream headers.
 */
export async function probeStreamUrl(rawUrl: string): Promise<boolean> {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  let targetUrl = rawUrl.trim();

  // Known broken patterns
  if (targetUrl.includes('youtube.com/live_stream') || targetUrl.includes('youtube.com/embed/live_stream')) {
    return false;
  }

  // Resolve internal aliases
  if (targetUrl.startsWith('/api/bloomberg')) {
    targetUrl = 'https://www.bloomberg.com/media-manifest/streams/us.m3u8';
  } else if (targetUrl.startsWith('/api/aljazeera')) {
    targetUrl = 'https://live-hls-apps-aje-v3-fa.getaj.net/AJE/index.m3u8';
  }

  if (!targetUrl.startsWith('http://') && !targetUrl.startsWith('https://')) {
    return false;
  }

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2500);

    const response = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Range': 'bytes=0-1024',
        'Accept': '*/*',
        'Referer': new URL(targetUrl).origin + '/',
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    const ok = response.ok || response.status === 206 || response.status === 301 || response.status === 302;
    try {
      await response.body?.cancel();
    } catch {}
    return ok;
  } catch {
    return false;
  }
}

// Background scanner state
let isScanning = false;
let scanIndex = 0;
let allChannelsCache: any[] | null = null;

async function loadChannelsJson(req?: Request, env?: Env): Promise<any[]> {
  if (allChannelsCache && allChannelsCache.length > 0) return allChannelsCache;
  try {
    if (env?.ASSETS && typeof env.ASSETS.fetch === 'function' && req?.url) {
      const assetUrl = new URL('/tv_channels_all.json', req.url);
      const res = await env.ASSETS.fetch(new Request(assetUrl.toString(), { method: 'GET' }));
      if (res.ok) {
        allChannelsCache = await res.json();
        return allChannelsCache || [];
      }
    }
    if (isNodeRuntime()) {
      const fs = await getNodeBuiltin('fs');
      const path = await getNodeBuiltin('path');
      if (fs && path) {
        const p = path.join(process.cwd(), 'public', 'tv_channels_all.json');
        if (fs.existsSync(p)) {
          const raw = fs.readFileSync(p, 'utf8');
          allChannelsCache = JSON.parse(raw);
          return allChannelsCache || [];
        }
      }
    }
  } catch (err) {
    console.warn('[TV Health] Could not load tv_channels_all.json:', err);
  }
  return [];
}

/**
 * Background worker that continuously scans channels in non-blocking batches.
 */
export async function startBackgroundTvScanner() {
  if (!isNodeRuntime() || isScanning) return;
  isScanning = true;

  const channels = await loadChannelsJson();
  if (!channels || channels.length === 0) {
    isScanning = false;
    return;
  }

  // Priority sorting: first Indonesian channels, business channels, and featured channels
  const sortedChannels = [...channels].sort((a, b) => {
    const aPriority = (a.isFeatured ? 10 : 0) + (a.country === 'ID' ? 5 : 0) + (a.category === 'business' ? 3 : 0);
    const bPriority = (b.isFeatured ? 10 : 0) + (b.country === 'ID' ? 5 : 0) + (b.category === 'business' ? 3 : 0);
    return bPriority - aPriority;
  });

  const BATCH_SIZE = 20;

  const scanNextBatch = async () => {
    if (scanIndex >= sortedChannels.length) {
      // Loop back after 30 minutes to re-verify channels
      setTimeout(() => {
        scanIndex = 0;
        scanNextBatch();
      }, 30 * 60 * 1000);
      return;
    }

    const batch = sortedChannels.slice(scanIndex, scanIndex + BATCH_SIZE);
    scanIndex += BATCH_SIZE;

    await Promise.all(
      batch.map(async (ch: any) => {
        // Skip re-probing if verified recently within last 1 hour
        const existing = healthStatusMap.get(ch.id);
        if (existing && Date.now() - existing.checkedAt < 60 * 60 * 1000) {
          return;
        }

        const isWorking = await probeStreamUrl(ch.streamUrl || ch.fallbackUrl || '');
        healthStatusMap.set(ch.id, { isWorking, checkedAt: Date.now() });
      })
    );

    // Schedule next batch with a small delay to avoid CPU/network spikes
    setTimeout(scanNextBatch, 600);
  };

  scanNextBatch();
}

// Start scanner immediately upon module load ONLY in persistent Node.js runtime (forbidden in Cloudflare Workers global scope)
if (isNodeRuntime()) {
  startBackgroundTvScanner().catch(() => {});
}

/**
 * GET /api/tv-health
 * Returns summary of all currently verified working channels and dead channels.
 */
export async function handleTvHealth(_req: Request, _url: URL): Promise<Response> {
  const workingIds: string[] = [];
  const deadIds: string[] = [];

  healthStatusMap.forEach((val, id) => {
    if (val.isWorking) workingIds.push(id);
    else deadIds.push(id);
  });

  return jsonResponse(
    {
      status: 'ok',
      totalWorking: workingIds.length,
      totalDead: deadIds.length,
      workingIds,
      deadIds,
      updatedAt: Date.now(),
    },
    200,
    'public, max-age=10'
  );
}

/**
 * POST /api/tv-health/check-batch
 * Probes a specific list of channels on-demand.
 */
export async function handleTvHealthCheckBatch(req: Request): Promise<Response> {
  try {
    const body: any = await req.json();
    const items: TvHealthItem[] = Array.isArray(body?.items) ? body.items : [];

    if (items.length === 0) {
      return jsonResponse({ status: 'ok', results: {} }, 200);
    }

    const results: Record<string, boolean> = {};

    await Promise.all(
      items.slice(0, 50).map(async (item) => {
        const isWorking = await probeStreamUrl(item.streamUrl || item.fallbackUrl || '');
        healthStatusMap.set(item.id, { isWorking, checkedAt: Date.now() });
        results[item.id] = isWorking;
      })
    );

    return jsonResponse({ status: 'ok', results }, 200);
  } catch (err: any) {
    return errorResponse(err.message || 'Batch check failed', 400);
  }
}

/**
 * POST /api/tv-health/report-failure
 * Informs the backend that a client encountered a playback failure on a channel.
 */
export async function handleTvHealthReportFailure(req: Request): Promise<Response> {
  try {
    const body: any = await req.json();
    const channelId = body?.id || body?.channelId;
    if (channelId) {
      healthStatusMap.set(channelId, { isWorking: false, checkedAt: Date.now() });
    }
    return jsonResponse({ status: 'ok', channelId, isWorking: false }, 200);
  } catch {
    return jsonResponse({ status: 'error' }, 400);
  }
}
