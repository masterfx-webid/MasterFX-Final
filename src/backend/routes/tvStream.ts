import { errorResponse, corsHeaders } from '../utils';

export async function handleTvStream(req: Request, url: URL): Promise<Response> {
  try {
    const targetUrl = url.searchParams.get('url');
    if (!targetUrl || !targetUrl.startsWith('http')) {
      return errorResponse('Valid HTTP/HTTPS URL required', 400);
    }

    const parsedUrl = new URL(targetUrl);
    const upstreamOrigin = parsedUrl.origin;

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 9000);
    const upstream = await fetch(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Referer': `${upstreamOrigin}/`,
        'Origin': upstreamOrigin,
        'Accept': '*/*',
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (!upstream.ok) {
      return new Response(`Upstream returned ${upstream.status}`, {
        status: upstream.status,
        headers: corsHeaders(),
      });
    }

    const upstreamContentType = upstream.headers.get('content-type') || '';
    const isM3U8 = targetUrl.includes('.m3u8') || upstreamContentType.includes('mpegurl') || upstreamContentType.includes('application/x-mpegurl');

    if (isM3U8) {
      const rawText = await upstream.text();
      if (rawText.startsWith('#EXTM3U') || rawText.includes('#EXT-X-')) {
        const lines = rawText.split(/\r?\n/);
        const rewritten = lines.map((line) => {
          const trimmed = line.trim();
          if (!trimmed) return line;
          if (trimmed.startsWith('#')) {
            if (trimmed.includes('URI="')) {
              return trimmed.replace(/URI="([^"]+)"/g, (_, uriMatch) => {
                try {
                  const absUri = new URL(uriMatch, targetUrl).href;
                  return `URI="/api/tv-stream?url=${encodeURIComponent(absUri)}"`;
                } catch {
                  return _;
                }
              });
            }
            return line;
          }
          try {
            const absUrl = new URL(trimmed, targetUrl).href;
            return `/api/tv-stream?url=${encodeURIComponent(absUrl)}`;
          } catch {
            return line;
          }
        });

        return new Response(rewritten.join('\n'), {
          headers: {
            ...corsHeaders(),
            'Content-Type': 'application/vnd.apple.mpegurl',
            'Cache-Control': 'no-cache, no-store, must-revalidate',
          },
        });
      }
    }

    let contentType = upstreamContentType || 'application/octet-stream';
    let cacheControl = 'public, max-age=10';
    if (targetUrl.includes('.ts') || upstreamContentType.includes('video/MP2T')) {
      contentType = 'video/MP2T';
      cacheControl = 'public, max-age=15';
    }

    const arrayBuffer = await upstream.arrayBuffer();
    return new Response(arrayBuffer, {
      headers: {
        ...corsHeaders(),
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
      },
    });
  } catch (err: any) {
    return errorResponse(err.message || 'Stream proxy failed', 502);
  }
}

export async function handleBloombergManifest(req: Request, url: URL): Promise<Response> {
  try {
    const upstreamUrl = 'https://www.bloomberg.com/media-manifest/streams/us.m3u8';
    const response = await fetch(upstreamUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': '*/*',
      },
    });
    if (!response.ok) {
      return new Response('Failed to fetch Bloomberg stream manifest', { status: response.status, headers: corsHeaders() });
    }
    const manifest = await response.text();
    return new Response(manifest, {
      headers: {
        ...corsHeaders(),
        'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
        'Cache-Control': 'public, max-age=15',
      },
    });
  } catch (err: any) {
    return errorResponse(err.message || 'Manifest error', 500);
  }
}

export async function handleAlJazeeraManifest(req: Request, url: URL): Promise<Response> {
  try {
    const upstreamUrl = 'https://live-hls-apps-aje-v3-fa.getaj.net/AJE/index.m3u8';
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 6000);
    const response = await fetch(upstreamUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': '*/*',
      },
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (!response.ok) {
      return new Response('Failed to fetch Al Jazeera stream manifest', { status: response.status, headers: corsHeaders() });
    }
    let manifest = await response.text();
    manifest = manifest.replace(/([0-9]+\.m3u8)/g, 'https://live-hls-apps-aje-v3-fa.getaj.net/AJE/$1');
    return new Response(manifest, {
      headers: {
        ...corsHeaders(),
        'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8',
        'Cache-Control': 'public, max-age=10',
      },
    });
  } catch (err: any) {
    return errorResponse(err.message || 'Manifest error', 500);
  }
}
