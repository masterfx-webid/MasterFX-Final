import { connect as cfTcpConnect } from 'cloudflare:sockets';
import { routeRequest } from './backend/router';
import { runWithMysqlRequestScope } from './backend/db/mysqlClient';
import { probeAllAndPersistServerStatuses } from './backend/routes/serverStatus';
import { setCloudflareSocketConnector } from './backend/routes/vps';
import { Env, ExecutionContext } from './backend/types';

setCloudflareSocketConnector(cfTcpConnect);

// Production Web App Manifest definition
const PWA_MANIFEST = {
  id: '/',
  name: 'MasterFX',
  short_name: 'MasterFX',
  description:
    'MasterFX - Platform Analisis Finansial, SMC Chart & Riset Pasar Real-Time berkecepatan tinggi.',
  start_url: '/?source=pwa',
  display: 'standalone',
  background_color: '#f6f2e9',
  theme_color: '#f6f2e9',
  lang: 'id',
  scope: '/',
  orientation: 'any',
  categories: ['finance', 'business', 'productivity'],
  icons: [
    { src: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
    { src: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
    { src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/pwa-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/pwa-maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    const host = url.hostname.toLowerCase();

    // 0. 301 Permanent Redirect for www.masterfx.web.id to canonical masterfx.web.id
    if (host === 'www.masterfx.web.id') {
      return Response.redirect(`https://masterfx.web.id${url.pathname}${url.search}`, 301);
    }

    // 1. Health & API routes
    if (url.pathname === '/health' || url.pathname === '/healthz') {
      return new Response(
        JSON.stringify({
          status: 'ok',
          ok: true,
          success: true,
          runtime: 'cloudflare-worker',
          timestamp: new Date().toISOString(),
        }),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-cache',
          },
        }
      );
    }

    if (url.pathname.startsWith('/api/')) {
      return routeRequest(request, env, ctx);
    }

    // 2. Robots.txt with dynamic host sitemap
    if (url.pathname === '/robots.txt') {
      const baseUrl = host.includes('masterfx.web.id') ? 'https://masterfx.web.id' : url.origin;
      const robots = `# MasterFX Robots Configuration - SEO Optimized
User-agent: *
Allow: /
Allow: /chart
Allow: /news
Allow: /calendar
Allow: /live-tv
Allow: /sitemap.xml
Allow: /assets/
Allow: /public/

# Protect internal APIs and private services
Disallow: /api/
Disallow: /data/
Disallow: /healthz
Disallow: /*?token=*
Disallow: /*?session=*

Sitemap: ${baseUrl}/sitemap.xml
`;
      return new Response(robots, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'public, max-age=86400',
        },
      });
    }

    // 3. Sitemap.xml
    if (url.pathname === '/sitemap.xml' && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      try {
        const res = await env.ASSETS.fetch(new Request(new URL('/sitemap.xml', request.url).toString(), { method: 'GET' }));
        if (res.ok) {
          return new Response(res.body, {
            status: 200,
            headers: {
              'Content-Type': 'application/xml; charset=utf-8',
              'Cache-Control': 'public, max-age=3600',
            },
          });
        }
      } catch {}
    }

    // 4. Direct PWA Web App Manifest endpoint (handles both .webmanifest and .json)
    if (url.pathname === '/manifest.webmanifest' || url.pathname === '/manifest.json') {
      if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
        try {
          const manifestReq = new Request(new URL('/manifest.webmanifest', request.url).toString(), {
            method: 'GET',
            headers: request.headers,
          });
          const res = await env.ASSETS.fetch(manifestReq);
          if (res.ok) {
            const body = await res.text();
            return new Response(body, {
              status: 200,
              headers: {
                'Content-Type': 'application/manifest+json; charset=utf-8',
                'Cache-Control': 'public, max-age=3600',
                'Access-Control-Allow-Origin': '*',
              },
            });
          }
        } catch {}
      }

      // High-fidelity fallback manifest if asset fetch isn't available
      return new Response(JSON.stringify(PWA_MANIFEST), {
        status: 200,
        headers: {
          'Content-Type': 'application/manifest+json; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }

    // 5. Service Worker endpoints (/sw.js)
    if (url.pathname === '/sw.js') {
      if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
        try {
          const swReq = new Request(new URL('/sw.js', request.url).toString(), {
            method: 'GET',
            headers: request.headers,
          });
          const res = await env.ASSETS.fetch(swReq);
          if (res.ok) {
            const body = await res.arrayBuffer();
            return new Response(body, {
              status: 200,
              headers: {
                'Content-Type': 'application/javascript; charset=utf-8',
                'Service-Worker-Allowed': '/',
                'Cache-Control': 'no-cache, no-store, must-revalidate',
              },
            });
          }
        } catch {}
      }

      // Fallback service worker with push support if dist/sw.js asset is missing
      const minimalSw = `
self.addEventListener('install', (e) => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
try {
  importScripts('/sw-push.js');
} catch (err) {
  self.addEventListener('push', (event) => {
    let data = {};
    try { data = event.data ? event.data.json() : {}; } catch (_) {}
    event.waitUntil(
      self.registration.showNotification(data.title || 'MASTERFX — UPDATE', {
        body: data.body || 'Pembaruan pasar tersedia.',
        icon: '/pwa-192x192.png',
        badge: '/notification-badge.png',
        data: data.data || { deepLink: data.deepLink || '/?source=pwa' }
      })
    );
  });
}
`;
      return new Response(minimalSw.trim(), {
        status: 200,
        headers: {
          'Content-Type': 'application/javascript; charset=utf-8',
          'Service-Worker-Allowed': '/',
          'Cache-Control': 'no-cache, no-store, must-revalidate',
        },
      });
    }

    // 5b. Service Worker Push Extension (/sw-push.js)
    if (url.pathname === '/sw-push.js') {
      if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
        try {
          const swPushReq = new Request(new URL('/sw-push.js', request.url).toString(), {
            method: 'GET',
            headers: request.headers,
          });
          const res = await env.ASSETS.fetch(swPushReq);
          if (res.ok) {
            const body = await res.arrayBuffer();
            return new Response(body, {
              status: 200,
              headers: {
                'Content-Type': 'application/javascript; charset=utf-8',
                'Service-Worker-Allowed': '/',
                'Cache-Control': 'no-cache, no-store, must-revalidate',
              },
            });
          }
        } catch {}
      }
    }

    // 6. Workbox & Vite PWA registration scripts
    if (
      url.pathname === '/registerSW.js' ||
      (url.pathname.startsWith('/workbox-') && url.pathname.endsWith('.js'))
    ) {
      if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
        const scriptReq = new Request(new URL(url.pathname, request.url).toString(), {
          method: 'GET',
          headers: request.headers,
        });
        const res = await env.ASSETS.fetch(scriptReq);
        if (res.ok) {
          const body = await res.arrayBuffer();
          return new Response(body, {
            status: 200,
            headers: {
              'Content-Type': 'application/javascript; charset=utf-8',
              'Cache-Control': url.pathname.startsWith('/workbox-')
                ? 'public, max-age=31536000, immutable'
                : 'no-cache, no-store, must-revalidate',
            },
          });
        }
      }
    }

    // 7. Cloudflare Workers Static Assets handler
    if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status !== 404) {
        const contentType = assetRes.headers.get('content-type') || '';
        if (
          url.pathname.endsWith('.png') ||
          url.pathname.endsWith('.svg') ||
          url.pathname.endsWith('.ico') ||
          url.pathname.endsWith('.webp')
        ) {
          const newHeaders = new Headers(assetRes.headers);
          newHeaders.set('Access-Control-Allow-Origin', '*');
          return new Response(assetRes.body, {
            status: assetRes.status,
            statusText: assetRes.statusText,
            headers: newHeaders,
          });
        }
        if (contentType.includes('text/html')) {
          const newHeaders = new Headers(assetRes.headers);
          newHeaders.set('Cache-Control', 'no-cache, no-store, must-revalidate');
          newHeaders.set('X-Robots-Tag', 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
          return new Response(assetRes.body, {
            status: assetRes.status,
            statusText: assetRes.statusText,
            headers: newHeaders,
          });
        }
        return assetRes;
      }

      // Self-heal installed PWAs holding a stale index.html referencing an old hashed entry bundle after deploy
      if (/^\/assets\/index-[a-zA-Z0-9_-]+\.js$/.test(url.pathname)) {
        const recoveryScript = `(function(){try{var k='mfx_stale_js_reload';var now=Date.now();var last=Number(sessionStorage.getItem(k)||'0');if(!last||now-last>15000){sessionStorage.setItem(k,String(now));var tasks=[];if(typeof caches!=='undefined'&&caches.keys){tasks.push(caches.keys().then(function(keys){return Promise.all(keys.filter(function(n){return n.indexOf('precache')!==-1||n.indexOf('pages-cache')!==-1;}).map(function(n){return caches.delete(n);}));}).catch(function(){}));}if(navigator.serviceWorker&&navigator.serviceWorker.getRegistration){tasks.push(navigator.serviceWorker.getRegistration().then(function(r){return r&&r.update?r.update().catch(function(){}):null;}).catch(function(){}));}Promise.all(tasks).finally(function(){window.location.reload();});}}catch(e){window.location.reload();}})();`;
        return new Response(recoveryScript, {
          status: 200,
          headers: {
            'Content-Type': 'application/javascript; charset=utf-8',
            'Cache-Control': 'no-cache, no-store, must-revalidate',
          },
        });
      }

      // Fallback for /src/assets/images/* -> /assets/images/*
      if (url.pathname.startsWith('/src/assets/images/')) {
        const rewrittenPath = url.pathname.replace(/^\/src/, '');
        const rewriteReq = new Request(new URL(rewrittenPath, request.url), request);
        const rewriteRes = await env.ASSETS.fetch(rewriteReq);
        if (rewriteRes.ok) {
          return rewriteRes;
        }
      }

      // SPA Client-Side Routing Fallback (serve index.html for extension-less navigation URLs like /chart, /news, /calendar)
      const hasExtension = /\.[a-zA-Z0-9]+$/.test(url.pathname);
      if (!hasExtension && (request.method === 'GET' || request.method === 'HEAD')) {
        const indexReq = new Request(new URL('/index.html', request.url), request);
        const indexRes = await env.ASSETS.fetch(indexReq);
        const newHeaders = new Headers(indexRes.headers);
        newHeaders.set('Cache-Control', 'no-cache, no-store, must-revalidate');
        newHeaders.set('X-Robots-Tag', 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
        return new Response(indexRes.body, {
          status: indexRes.status,
          statusText: indexRes.statusText,
          headers: newHeaders,
        });
      }

      return assetRes;
    }

    return routeRequest(request, env, ctx);
  },

  async scheduled(_event: unknown, env: Env, ctx: ExecutionContext): Promise<void> {
    const task = runWithMysqlRequestScope(ctx, async () => {
      await probeAllAndPersistServerStatuses(env, { forceRefresh: true });
    });
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(task.catch(() => {}));
    } else {
      await task.catch(() => {});
    }
  },
};

