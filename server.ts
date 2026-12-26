// Clean up rogue global __dirname = '.' injected by container runner before importing vite
if (typeof (globalThis as any).__dirname === 'string' && (globalThis as any).__dirname === '.') {
  delete (globalThis as any).__dirname;
}
if (typeof (global as any).__dirname === 'string' && (global as any).__dirname === '.') {
  delete (global as any).__dirname;
}

import 'dotenv/config';
import express from 'express';
import path from 'path';
import type { ViteDevServer } from 'vite';
import { WebSocketServer, WebSocket as WsClient } from 'ws';
import type { Env } from './src/backend/types';
import type { VpsOrchestrator } from './src/backend/vps/vpsOrchestrator';

async function expressToWebRequest(req: express.Request, signal?: AbortSignal): Promise<Request> {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  const protocol = forwardedProto === 'https' || forwardedProto === 'http'
    ? forwardedProto
    : (req.protocol || 'http');
  const host = req.get('host') || '127.0.0.1:3000';
  const fullUrl = `${protocol}://${host}${req.originalUrl || req.url}`;

  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (value) {
      if (Array.isArray(value)) {
        value.forEach((v) => headers.append(key, v));
      } else {
        headers.set(key, value);
      }
    }
  }

  const method = req.method.toUpperCase();
  let body: any = null;
  if (method !== 'GET' && method !== 'HEAD') {
    if (Buffer.isBuffer(req.body)) {
      body = req.body;
    } else if (req.body) {
      body = typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    }
  }

  return new Request(fullUrl, {
    method,
    headers,
    body,
    signal,
  });
}

async function sendWebResponseToExpress(webRes: Response, expressRes: express.Response) {
  expressRes.status(webRes.status);
  const setCookies = typeof (webRes.headers as any).getSetCookie === 'function'
    ? (webRes.headers as any).getSetCookie() as string[]
    : [];
  webRes.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (
      lower === 'transfer-encoding' ||
      lower === 'connection' ||
      lower === 'keep-alive' ||
      lower === 'content-encoding' ||
      lower === 'content-length' ||
      (lower === 'set-cookie' && setCookies.length > 0)
    ) {
      return;
    }
    expressRes.setHeader(key, value);
  });
  if (setCookies.length > 0) {
    expressRes.setHeader('Set-Cookie', setCookies);
  }

  const contentType = webRes.headers.get('content-type') || '';
  if (contentType.includes('text/event-stream') && webRes.body) {
    expressRes.setHeader('Cache-Control', 'no-cache, no-transform');
    expressRes.setHeader('X-Accel-Buffering', 'no');
    if (typeof expressRes.flushHeaders === 'function') {
      expressRes.flushHeaders();
    }
    const reader = webRes.body.getReader();
    const onClose = () => {
      reader.cancel().catch(() => {});
    };
    expressRes.on('close', onClose);
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0 && !expressRes.writableEnded) {
          expressRes.write(Buffer.from(value));
        }
      }
    } catch {
      // client closed or stream aborted
    } finally {
      expressRes.off('close', onClose);
      if (!expressRes.writableEnded) {
        expressRes.end();
      }
    }
    return;
  }

  if (
    contentType.includes('json') ||
    contentType.includes('text') ||
    contentType.includes('xml') ||
    contentType.includes('mpegurl')
  ) {
    const text = await webRes.text();
    return expressRes.send(text);
  }

  const arrayBuffer = await webRes.arrayBuffer();
  return expressRes.send(Buffer.from(arrayBuffer));
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  
  // Port 3000 strictly required in development by AI Studio preview environment
  let PORT = 3000;
  if (process.env.NODE_ENV === 'production' && process.env.PORT) {
    const parsed = parseInt(process.env.PORT, 10);
    if (!isNaN(parsed) && parsed > 0) PORT = parsed;
  }
  const portArgIndex = process.argv.findIndex((arg) => arg === '--port' || arg === '-p');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    const parsed = parseInt(process.argv[portArgIndex + 1], 10);
    if (!isNaN(parsed) && parsed > 0) PORT = parsed;
  }
  const portArgEq = process.argv.find((arg) => arg.startsWith('--port='));
  if (portArgEq) {
    const parsed = parseInt(portArgEq.split('=')[1], 10);
    if (!isNaN(parsed) && parsed > 0) PORT = parsed;
  }

  let HOST = process.env.HOST || '0.0.0.0';
  const hostArgIndex = process.argv.findIndex((arg) => arg === '--host' || arg === '-h');
  if (hostArgIndex !== -1 && process.argv[hostArgIndex + 1]) {
    HOST = process.argv[hostArgIndex + 1];
  }
  const hostArgEq = process.argv.find((arg) => arg.startsWith('--host='));
  if (hostArgEq) {
    HOST = hostArgEq.split('=')[1] || HOST;
  }

  // Preserve raw bytes on PayQRIS webhook for HMAC-SHA256 X-Signature verification
  app.use('/api/payqris/webhook', express.raw({ type: '*/*', limit: '64kb' }));
  app.use(express.json({ limit: '6mb' }));

  // Health check endpoint
  app.get(['/healthz', '/health'], (_req, res) => {
    res.status(200).json({ status: 'ok', ok: true, success: true });
  });

  // Environment object populated from process.env
  const env: Env = {
    AI_SESSION_SECRET: process.env.AI_SESSION_SECRET,
    JOURNAL_SESSION_SECRET: process.env.JOURNAL_SESSION_SECRET,
    VPS_CREDENTIAL_SECRET: process.env.VPS_CREDENTIAL_SECRET,
    APP_URL: process.env.APP_URL,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    MRPC_API_KEY: process.env.MRPC_API_KEY,
    PAYQRIS_API_KEY: process.env.PAYQRIS_API_KEY,
    PAYQRIS_WEBHOOK_SECRET: process.env.PAYQRIS_WEBHOOK_SECRET,
    TOKENKODING_API_KEY: process.env.TOKENKODING_API_KEY,
    CLOUDFLARE_API_TOKEN: process.env.CLOUDFLARE_API_TOKEN,
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID,
    CLOUDFLARE_ZONE_ID: process.env.CLOUDFLARE_ZONE_ID,
    CLOUDFLARE_WORKER_NAME: process.env.CLOUDFLARE_WORKER_NAME,
    CLOUDFLARE_PLAN_TYPE: process.env.CLOUDFLARE_PLAN_TYPE,
    CLOUDFLARE_USAGE_LIMIT: process.env.CLOUDFLARE_USAGE_LIMIT,
    CLOUDFLARE_R2_ACCESS_KEY_ID: process.env.CLOUDFLARE_R2_ACCESS_KEY_ID,
    CLOUDFLARE_R2_SECRET_ACCESS_KEY: process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY,
    CLOUDFLARE_R2_ENDPOINT: process.env.CLOUDFLARE_R2_ENDPOINT,
    VAPID_PUBLIC_KEY: process.env.VAPID_PUBLIC_KEY,
    VAPID_PRIVATE_KEY: process.env.VAPID_PRIVATE_KEY,
    VAPID_SUBJECT: process.env.VAPID_SUBJECT,
    DEFAULT_VPS_HOST: process.env.DEFAULT_VPS_HOST,
    DEFAULT_VPS_PORT: process.env.DEFAULT_VPS_PORT,
    DEFAULT_VPS_TOKEN: process.env.DEFAULT_VPS_TOKEN,
    MYSQL_URL: process.env.MYSQL_URL,
    DATABASE_URL: process.env.DATABASE_URL,
    MYSQL_HOST: process.env.MYSQL_HOST,
    MYSQL_PORT: process.env.MYSQL_PORT,
    MYSQL_DATABASE: process.env.MYSQL_DATABASE,
    MYSQL_USER: process.env.MYSQL_USER,
    MYSQL_PASSWORD: process.env.MYSQL_PASSWORD,
    MYSQL_SSL: process.env.MYSQL_SSL,
    MYSQL_CA_CERT: process.env.MYSQL_CA_CERT,
  };

  // 301 Permanent Redirect for www.masterfx.web.id to canonical masterfx.web.id
  app.use((req, res, next) => {
    const host = (req.get('host') || '').toLowerCase();
    if (host.startsWith('www.masterfx.web.id')) {
      return res.redirect(301, `https://masterfx.web.id${req.originalUrl || req.url}`);
    }
    next();
  });

  // Explicit SEO indexing headers for search engine crawlers (Googlebot, Bingbot, etc.)
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api/')) {
      res.setHeader('X-Robots-Tag', 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1');
    }
    next();
  });

  // Serve robots.txt with dynamic host detection and optimal caching
  app.get('/robots.txt', (req, res) => {
    const host = (req.get('host') || '').toLowerCase();
    const isMasterFx = host.includes('masterfx.web.id');
    const baseUrl = isMasterFx ? 'https://masterfx.web.id' : `https://${host || 'masterfx.web.id'}`;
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
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(robots);
  });

  // Serve sitemap.xml with proper XML content-type and caching
  app.get('/sitemap.xml', (_req, res) => {
    const sitemapPath = path.join(process.cwd(), 'public', 'sitemap.xml');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(sitemapPath);
  });

  // PWA Web App Manifest endpoint
  app.get(['/manifest.webmanifest', '/manifest.json'], (_req, res) => {
    const manifestPath = path.join(process.cwd(), 'public', 'manifest.webmanifest');
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.sendFile(manifestPath);
  });

  // PWA Service Worker & Push Extension endpoints
  app.get('/sw-push.js', (_req, res) => {
    const pushSwPath = path.join(process.cwd(), 'public', 'sw-push.js');
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(pushSwPath);
  });

  app.get('/sw.js', (_req, res, next) => {
    if (process.env.NODE_ENV !== 'production') {
      return res.status(404).type('text/plain').send('Dev mode uses /dev-sw.js?dev-sw');
    }
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Service-Worker-Allowed', '/');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    const distSw = path.join(process.cwd(), 'dist', 'sw.js');
    res.sendFile(distSw, (err) => {
      if (err) next();
    });
  });

  interface LoadedBackend {
    routeRequest: typeof import('./src/backend/router').routeRequest;
    mrpcStreamManager: typeof import('./src/backend/services/mrpcStreamManager').mrpcStreamManager;
    consumeVpsWsTicket: typeof import('./src/backend/routes/vps').consumeVpsWsTicket;
    validatePublicTargetHost: typeof import('./src/backend/routes/vps').validatePublicTargetHost;
    isHttpsAgentTarget: typeof import('./src/backend/routes/vps').isHttpsAgentTarget;
    isValidAgentPortForHost: typeof import('./src/backend/routes/vps').isValidAgentPortForHost;
    verifyVpsShopConsoleTicket: typeof import('./src/backend/routes/vpsShop').verifyVpsShopConsoleTicket;
    stopCommunityDaemon: typeof import('./src/backend/routes/community').stopCommunitySignalTrackerDaemon;
    registerCommunityRoomListener: typeof import('./src/backend/routes/community').registerCommunityRoomListener;
    sanitizeCommunityRoomId: typeof import('./src/backend/routes/community').sanitizeCommunityRoomId;
    cloudVps: VpsOrchestrator;
  }

  let backendPromise: Promise<LoadedBackend> | null = null;
  let backendInstance: LoadedBackend | null = null;
  let daemonStartTimer: NodeJS.Timeout | null = null;

  const getBackend = (): Promise<LoadedBackend> => {
    if (!backendPromise) {
      backendPromise = (async () => {
        const [routerMod, communityMod, vpsRouteMod, vpsShopMod, orchestratorMod, mrpcMod] = await Promise.all([
          import('./src/backend/router'),
          import('./src/backend/routes/community'),
          import('./src/backend/routes/vps'),
          import('./src/backend/routes/vpsShop'),
          import('./src/backend/vps/vpsOrchestrator'),
          import('./src/backend/services/mrpcStreamManager'),
        ]);

        const cloudVps = new orchestratorMod.VpsOrchestrator({
          mode: 'cloud-vps',
          stateFilePath: path.join(process.cwd(), 'data', 'cloud-vps-state.json'),
          dataDir: path.join(process.cwd(), 'data', 'cloud-vps'),
        });
        vpsRouteMod.setCloudVpsOrchestrator(cloudVps);

        mrpcMod.mrpcStreamManager.setUpstreamWebSocketFactory((url, headers) => {
          return new WsClient(url, {
            headers,
            handshakeTimeout: 10_000,
            perMessageDeflate: false,
          }) as any;
        });

        communityMod.startCommunitySignalTrackerDaemon();
        cloudVps.start();
        console.log(`[Cloud VPS Engine] 24/7 Market/Indicator/Signal/AutoTrade active (DB=${cloudVps.storage.dbEngine})`);

        const loaded: LoadedBackend = {
          routeRequest: routerMod.routeRequest,
          mrpcStreamManager: mrpcMod.mrpcStreamManager,
          consumeVpsWsTicket: vpsRouteMod.consumeVpsWsTicket,
          validatePublicTargetHost: vpsRouteMod.validatePublicTargetHost,
          isHttpsAgentTarget: vpsRouteMod.isHttpsAgentTarget,
          isValidAgentPortForHost: vpsRouteMod.isValidAgentPortForHost,
          verifyVpsShopConsoleTicket: vpsShopMod.verifyVpsShopConsoleTicket,
          stopCommunityDaemon: communityMod.stopCommunitySignalTrackerDaemon,
          registerCommunityRoomListener: communityMod.registerCommunityRoomListener,
          sanitizeCommunityRoomId: communityMod.sanitizeCommunityRoomId,
          cloudVps,
        };
        backendInstance = loaded;
        return loaded;
      })().catch((err) => {
        backendPromise = null;
        console.error('[Backend Initialization Error]', err);
        throw err;
      });
    }
    return backendPromise;
  };

  // Route all /api/* requests through the Cloudflare-compatible backend router (including /api/vps/ws-ticket)
  app.all('/api/*', async (req, res) => {
    const controller = new AbortController();
    const onResClose = () => {
      if (!res.writableEnded) {
        controller.abort();
      }
    };
    res.on('close', onResClose);
    try {
      const { routeRequest } = await getBackend();
      const webReq = await expressToWebRequest(req, controller.signal);
      const webRes = await routeRequest(webReq, env);
      await sendWebResponseToExpress(webRes, res);
    } catch (err: any) {
      if (!controller.signal.aborted) {
        console.error('[Backend Router Error]', err);
        if (!res.headersSent) {
          res.status(500).json({ error: err.message || 'Internal Server Error' });
        }
      }
    } finally {
      res.off('close', onResClose);
    }
  });

  // Vite middleware for development vs static build in production
  let vitePromise: Promise<ViteDevServer> | null = null;
  const getVite = (): Promise<ViteDevServer> => {
    if (!vitePromise) {
      vitePromise = (async () => {
        if (typeof (globalThis as any).__dirname === 'string' && (globalThis as any).__dirname === '.') {
          delete (globalThis as any).__dirname;
        }
        const { createServer: createViteServer } = await import('vite');
        return createViteServer({
          server: { middlewareMode: true, hmr: false, ws: false, allowedHosts: true, watch: null },
          appType: 'spa',
        });
      })().catch((err) => {
        vitePromise = null;
        console.error('[Vite Server] Failed to initialize:', err);
        throw err;
      });
    }
    return vitePromise;
  };

  if (process.env.NODE_ENV !== 'production') {
    app.use(async (req, res, next) => {
      try {
        const vite = await getVite();
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const remoteProxyWss = new WebSocketServer({ noServer: true });
  const journalQuoteWss = new WebSocketServer({ noServer: true });
  const communityWss = new WebSocketServer({ noServer: true });
  const communityRoomClients = new Map<string, Set<WsClient>>();
  let communityUnsubscribe: (() => void) | null = null;

  const broadcastCommunityPresence = (roomId: string) => {
    const clients = communityRoomClients.get(roomId);
    const count = clients ? clients.size : 0;
    if (!clients || count === 0) return;
    const payload = JSON.stringify({ type: 'presence', room: roomId, onlineCount: count });
    for (const ws of clients) {
      if (ws.readyState === WsClient.OPEN) {
        try {
          ws.send(payload);
        } catch {}
      }
    }
  };

  const ensureCommunityBroadcastBridge = (backend: LoadedBackend) => {
    if (communityUnsubscribe) return;
    communityUnsubscribe = backend.registerCommunityRoomListener((evt) => {
      const clients = communityRoomClients.get(evt.room);
      if (!clients || clients.size === 0) return;
      const payload = JSON.stringify(evt);
      for (const ws of clients) {
        if (ws.readyState === WsClient.OPEN) {
          try {
            ws.send(payload);
          } catch {}
        }
      }
    });
  };

  const server = app.listen(PORT, HOST, () => {
    console.log(`[Trading Server] Running on http://${HOST}:${PORT}`);
    // Initialize Vite first without competing CPU/SQLite load; warm up background daemons after Vite is ready
    const bootWarmup = async () => {
      if (process.env.NODE_ENV !== 'production') {
        await getVite().catch(() => {});
      }
      daemonStartTimer = setTimeout(() => {
        daemonStartTimer = null;
        void getBackend().catch(() => {});
      }, 2000);
      daemonStartTimer.unref?.();
    };
    setImmediate(() => {
      void bootWarmup();
    });
  });

  server.on('upgrade', (req, socket, head) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const consoleMatch = reqUrl.pathname.match(/^\/api\/vps-shop\/orders\/([^/]+)\/console$/);
    if (
      reqUrl.pathname !== '/api/vps/ws' &&
      reqUrl.pathname !== '/api/journal/ws' &&
      reqUrl.pathname !== '/api/community/ws' &&
      !consoleMatch
    ) {
      socket.destroy();
      return;
    }

    const originHeader = req.headers.origin;
    if (originHeader) {
      try {
        const originHostname = new URL(originHeader).hostname.toLowerCase();
        const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '');
        const expectedHostname = forwardedHost.split(',')[0].trim().split(':')[0].toLowerCase();
        const isLocalOrigin =
          (originHostname === 'localhost' || originHostname === '127.0.0.1') &&
          (!expectedHostname || expectedHostname === 'localhost' || expectedHostname === '127.0.0.1' || expectedHostname === '0.0.0.0');
        if (expectedHostname && originHostname !== expectedHostname && !isLocalOrigin) {
          socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
          socket.destroy();
          return;
        }
      } catch {
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    void getBackend()
      .then((backend) => {
        if (socket.destroyed) return;

        if (consoleMatch) {
          const orderId = decodeURIComponent(consoleMatch[1]);
          const ticket = reqUrl.searchParams.get('ticket') || '';
          const payload = backend.verifyVpsShopConsoleTicket(ticket, orderId, env);
          if (!payload) {
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
          }
          remoteProxyWss.handleUpgrade(req, socket, head, (clientWs) => {
            const upstreamUrl = `wss://api.tokenkoding.id${payload.upstreamPath}`;
            const upstreamWs = new WsClient(upstreamUrl, {
              handshakeTimeout: 10_000,
              perMessageDeflate: false,
            });
            const pendingMsgs: Array<{ data: any; isBinary: boolean }> = [];
            let upstreamReady = false;

            upstreamWs.on('open', () => {
              upstreamReady = true;
              while (pendingMsgs.length > 0 && upstreamWs.readyState === WsClient.OPEN) {
                const next = pendingMsgs.shift();
                if (next) upstreamWs.send(next.data, { binary: next.isBinary });
              }
            });

            upstreamWs.on('message', (data, isBinary) => {
              if (clientWs.readyState === WsClient.OPEN) {
                clientWs.send(isBinary ? data : data.toString('utf8'));
              }
            });

            clientWs.on('message', (data, isBinary) => {
              if (upstreamReady && upstreamWs.readyState === WsClient.OPEN) {
                upstreamWs.send(isBinary ? data : data.toString('utf8'), { binary: isBinary });
              } else if (pendingMsgs.length < 32) {
                pendingMsgs.push({ data: isBinary ? data : data.toString('utf8'), isBinary });
              }
            });

            const closeBoth = () => {
              try {
                if (upstreamWs.readyState === WsClient.OPEN || upstreamWs.readyState === WsClient.CONNECTING) {
                  upstreamWs.close();
                }
              } catch {}
              try {
                if (clientWs.readyState === WsClient.OPEN) {
                  clientWs.close();
                }
              } catch {}
            };

            upstreamWs.on('close', closeBoth);
            upstreamWs.on('error', closeBoth);
            clientWs.on('close', closeBoth);
            clientWs.on('error', closeBoth);
          });
          return;
        }

        if (reqUrl.pathname === '/api/community/ws') {
          ensureCommunityBroadcastBridge(backend);
          const roomId = backend.sanitizeCommunityRoomId(reqUrl.searchParams.get('room'));
          communityWss.handleUpgrade(req, socket, head, (clientWs) => {
            let roomSet = communityRoomClients.get(roomId);
            if (!roomSet) {
              roomSet = new Set();
              communityRoomClients.set(roomId, roomSet);
            }
            roomSet.add(clientWs);

            try {
              clientWs.send(
                JSON.stringify({
                  type: 'connected',
                  room: roomId,
                  onlineCount: roomSet.size,
                  serverTimeMs: Date.now(),
                })
              );
            } catch {}
            broadcastCommunityPresence(roomId);

            clientWs.on('message', (data, isBinary) => {
              if (isBinary) return;
              try {
                const msg = JSON.parse(data.toString('utf8'));
                if (msg && msg.type === 'ping' && clientWs.readyState === WsClient.OPEN) {
                  clientWs.send(JSON.stringify({ type: 'pong', ts: msg.ts, serverTimeMs: Date.now() }));
                }
              } catch {}
            });

            const cleanup = () => {
              const currentSet = communityRoomClients.get(roomId);
              if (currentSet) {
                currentSet.delete(clientWs);
                if (currentSet.size === 0) {
                  communityRoomClients.delete(roomId);
                } else {
                  broadcastCommunityPresence(roomId);
                }
              }
            };
            clientWs.on('close', cleanup);
            clientWs.on('error', cleanup);
          });
          return;
        }

        if (reqUrl.pathname === '/api/journal/ws') {
          const sessionId = (reqUrl.searchParams.get('sessionId') || '').trim();
          if (!sessionId) {
            socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
            socket.destroy();
            return;
          }

          const initialSymbols = (reqUrl.searchParams.get('symbols') || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);

          journalQuoteWss.handleUpgrade(req, socket, head, (clientWs) => {
            const clientId = backend.mrpcStreamManager.generateClientId('ws');
            let unsubscribe: (() => void) | null = null;
            let currentSymbols = initialSymbols;
            let closed = false;

            const sendJson = (payload: any) => {
              if (closed || clientWs.readyState !== WsClient.OPEN) return;
              try {
                clientWs.send(JSON.stringify(payload));
              } catch {}
            };

            const ensureSubscribed = async (symbols: string[], authBase64?: string) => {
              if (closed) return;
              const resolved = await backend.mrpcStreamManager.resolveSession(sessionId, authBase64, env);
              if (closed) return;
              if (!resolved) {
                sendJson({
                  type: 'status',
                  status: 'closed',
                  provider: 'mrpc',
                  platform: 'mt4',
                  mtapiId: '',
                  symbols: [],
                  serverTimeMs: Date.now(),
                  reason: 'session_not_found',
                });
                return;
              }
              if (!unsubscribe) {
                unsubscribe = backend.mrpcStreamManager.subscribeClient({
                  sessionId,
                  clientId,
                  symbols,
                  env,
                  emit: sendJson,
                });
              } else {
                backend.mrpcStreamManager.updateClientSymbols({
                  sessionId,
                  clientId,
                  symbols,
                });
              }
            };

            void ensureSubscribed(initialSymbols);

            clientWs.on('message', (data, isBinary) => {
              if (closed || isBinary) return;
              let msg: any = null;
              try {
                msg = JSON.parse(data.toString('utf8'));
              } catch {
                return;
              }
              if (!msg || typeof msg !== 'object') return;

              if (msg.type === 'ping') {
                sendJson({ type: 'pong', ts: msg.ts, serverTimeMs: Date.now() });
                return;
              }

              if (msg.type === 'subscribe') {
                const nextSyms = Array.isArray(msg.symbols)
                  ? msg.symbols.map((s: any) => String(s || '').trim()).filter(Boolean)
                  : currentSymbols;
                currentSymbols = nextSyms;
                const authStr = typeof msg.auth === 'string' ? msg.auth : undefined;
                void ensureSubscribed(nextSyms, authStr);
                return;
              }

              if (msg.type === 'resync') {
                const reqSyms = Array.isArray(msg.symbols)
                  ? msg.symbols.map((s: any) => String(s || '').trim()).filter(Boolean)
                  : undefined;
                void backend.mrpcStreamManager.requestResync(sessionId, reqSyms);
              }
            });

            const cleanup = () => {
              if (closed) return;
              closed = true;
              if (unsubscribe) {
                unsubscribe();
                unsubscribe = null;
              }
            };

            clientWs.on('close', cleanup);
            clientWs.on('error', cleanup);
          });
          return;
        }

        const mode = reqUrl.searchParams.get('mode') || 'cloud';
        if (mode !== 'remote') {
          backend.cloudVps.handleUpgrade(req, socket, head);
          return;
        }

        const userId = (reqUrl.searchParams.get('userId') || 'default').trim() || 'default';
        const wsTicket = (reqUrl.searchParams.get('wsTicket') || '').trim();

        const resolveRemoteTarget = async (): Promise<
          | { ok: true; host: string; port: number; token: string }
          | { ok: false; statusLine: string }
        > => {
          if (wsTicket) {
            const entry = await backend.consumeVpsWsTicket(wsTicket, userId, env);
            if (!entry) {
              return { ok: false, statusLine: 'HTTP/1.1 401 Unauthorized\r\n\r\n' };
            }
            return { ok: true, host: entry.host, port: entry.port, token: entry.token };
          }
          const rawHost = reqUrl.searchParams.get('host') || '';
          const port = Number(reqUrl.searchParams.get('port') || 3847);
          const token = reqUrl.searchParams.get('token') || '';
          if (!token) {
            return { ok: false, statusLine: 'HTTP/1.1 400 Bad Request\r\n\r\n' };
          }
          const check = await backend.validatePublicTargetHost(rawHost);
          if (!check.ok) {
            return { ok: false, statusLine: 'HTTP/1.1 403 Forbidden\r\n\r\n' };
          }
          if (!backend.isValidAgentPortForHost(check.host, port)) {
            return { ok: false, statusLine: 'HTTP/1.1 400 Bad Request\r\n\r\n' };
          }
          return { ok: true, host: check.host, port, token };
        };

        void resolveRemoteTarget()
          .then((target) => {
            if (socket.destroyed) return;
            if ('statusLine' in target) {
              socket.write(target.statusLine);
              socket.destroy();
              return;
            }
            const resolvedPort = target.port;
            const resolvedToken = target.token;
            const check = { ok: true, host: target.host };
            remoteProxyWss.handleUpgrade(req, socket, head, (clientWs) => {
              const useWss = backend.isHttpsAgentTarget(check.host, resolvedPort);
              const upstreamUrl = useWss
                ? `wss://${check.host}/ws?userId=${encodeURIComponent(userId)}`
                : `ws://${check.host.includes(':') ? `[${check.host}]` : check.host}:${resolvedPort}/ws?userId=${encodeURIComponent(userId)}`;
              const upstreamWs = new WsClient(upstreamUrl, {
                headers: { Authorization: `Bearer ${resolvedToken}` },
                handshakeTimeout: 10_000,
              });
              const pendingClientMsgs: string[] = [];
              let upstreamReady = false;

              upstreamWs.on('open', () => {
                upstreamReady = true;
                while (pendingClientMsgs.length > 0 && upstreamWs.readyState === WsClient.OPEN) {
                  const m = pendingClientMsgs.shift();
                  if (m !== undefined) upstreamWs.send(m);
                }
              });

              upstreamWs.on('message', (data, isBinary) => {
                if (clientWs.readyState === WsClient.OPEN) {
                  clientWs.send(isBinary ? data : data.toString('utf8'));
                }
              });

              clientWs.on('message', (data, isBinary) => {
                const payload = isBinary ? data : data.toString('utf8');
                if (upstreamReady && upstreamWs.readyState === WsClient.OPEN) {
                  upstreamWs.send(payload);
                } else if (typeof payload === 'string' && pendingClientMsgs.length < 32) {
                  pendingClientMsgs.push(payload);
                }
              });

              const closeBoth = () => {
                try {
                  if (upstreamWs.readyState === WsClient.OPEN || upstreamWs.readyState === WsClient.CONNECTING) {
                    upstreamWs.close();
                  }
                } catch {}
                try {
                  if (clientWs.readyState === WsClient.OPEN) {
                    clientWs.close();
                  }
                } catch {}
              };

              upstreamWs.on('close', closeBoth);
              upstreamWs.on('error', closeBoth);
              clientWs.on('close', closeBoth);
              clientWs.on('error', closeBoth);
            });
          })
          .catch(() => {
            socket.destroy();
          });
      })
      .catch(() => {
        if (!socket.destroyed) {
          socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
          socket.destroy();
        }
      });
  });

  let listenRetries = 0;
  server.on('error', (err: any) => {
    if (err?.code === 'EADDRINUSE' && listenRetries < 5) {
      listenRetries += 1;
      console.warn(`[Trading Server] Port ${PORT} busy, retrying (${listenRetries}/5)...`);
      setTimeout(() => {
        try {
          server.close();
          server.listen(PORT, HOST);
        } catch {
          process.exit(1);
        }
      }, 350);
      return;
    }
    console.error('[Trading Server] Listen error:', err);
    process.exit(1);
  });

  let stopping = false;
  const gracefulStop = () => {
    if (stopping) return;
    stopping = true;
    if (daemonStartTimer) {
      clearTimeout(daemonStartTimer);
      daemonStartTimer = null;
    }
    if (backendInstance) {
      try {
        backendInstance.stopCommunityDaemon();
      } catch {}
      try {
        backendInstance.mrpcStreamManager.disposeAll();
      } catch {}
      try {
        backendInstance.cloudVps.stop();
      } catch {}
    }
    if (communityUnsubscribe) {
      try {
        communityUnsubscribe();
      } catch {}
      communityUnsubscribe = null;
    }
    try {
      communityWss.close();
    } catch {}
    try {
      remoteProxyWss.close();
    } catch {}
    try {
      journalQuoteWss.close();
    } catch {}
    const forceExitTimer = setTimeout(() => process.exit(0), 1000);
    forceExitTimer.unref?.();
    try {
      (server as any).closeIdleConnections?.();
    } catch {}
    server.close(() => {
      clearTimeout(forceExitTimer);
      process.exit(0);
    });
    try {
      (server as any).closeAllConnections?.();
    } catch {}
  };
  process.once('SIGINT', gracefulStop);
  process.once('SIGTERM', gracefulStop);
}

startServer().catch((err) => {
  console.error('[Trading Server] Failed to start:', err);
  process.exit(1);
});
