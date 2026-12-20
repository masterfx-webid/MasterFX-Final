import { isNodeRuntime, jsonResponse } from '../utils';
import { getCloudVpsOrchestrator, proxyToRemoteVps, resolveDefaultVpsFromEnv } from './vps';
import type { Env } from '../types';
import type { NotificationCategory } from '../../types';

function detectRuntimeLabel(): 'node' | 'cloudflare-worker' {
  if (typeof (globalThis as any).WebSocketPair !== 'undefined') {
    return 'cloudflare-worker';
  }
  return isNodeRuntime() ? 'node' : 'cloudflare-worker';
}

function unavailableResponse(env?: Env) {
  const runtime = detectRuntimeLabel();
  const hasDefaultVpsEnv = Boolean(resolveDefaultVpsFromEnv(env));
  return jsonResponse(
    {
      success: false,
      code: 'NO_PERSISTENT_PUSH_BACKEND',
      runtime,
      hasDefaultVpsEnv,
      requiresVpsConnection: true,
      error:
        runtime === 'cloudflare-worker'
          ? 'Runtime Cloudflare Workers bersifat stateless tanpa database/scheduler lokal. Hubungkan VPS Anda di menu VPS (atau konfigurasi DEFAULT_VPS_HOST & DEFAULT_VPS_TOKEN di Cloudflare Secrets) untuk mengaktifkan Web Push 24/7.'
          : 'Engine Cloud VPS belum aktif di server. Muat ulang server atau hubungkan VPS Anda di menu VPS untuk mengaktifkan Push Notifikasi 24/7.',
    },
    501,
    'no-store'
  );
}

async function readOptionalJsonBody(req: Request): Promise<Record<string, any> | null> {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') return null;
  try {
    const text = await req.text();
    if (!text || !text.trim()) return null;
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function resolveUserId(url: URL, body?: any, req?: Request): string {
  const fromBody = typeof body?.userId === 'string' ? body.userId.trim() : '';
  const fromQuery = (url.searchParams.get('userId') || '').trim();
  const fromHeader = (req?.headers.get('x-vps-userid') || '').trim();
  const raw = fromBody || fromQuery || fromHeader || 'default';
  return raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'default';
}

function hasExplicitRemoteTarget(req: Request, body?: Record<string, any> | null): boolean {
  const bodyHost = typeof body?.host === 'string' ? body.host.trim() : '';
  const profHost = typeof body?.vpsProfile?.host === 'string' ? body.vpsProfile.host.trim() : '';
  const hdrHost = (req.headers.get('x-vps-host') || '').trim();
  return Boolean(bodyHost || profHost || hdrHost);
}

function isPrivateIpv4(ip: string): boolean {
  const m = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  const c = Number(m[3]);
  const d = Number(m[4]);
  if (a > 255 || b > 255 || c > 255 || d > 255) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) {
    return isPrivateIpv4(h);
  }
  // Apply IPv6 private-range checks only to IPv6 address literals (never DNS hostnames like fcm.googleapis.com)
  if (h.includes(':')) {
    if (h === '::' || h === '::1' || /^(0+:){7}0*[01]$/.test(h)) {
      return true;
    }
    if (h.startsWith('::ffff:')) {
      const mapped = h.slice('::ffff:'.length);
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(mapped)) {
        return isPrivateIpv4(mapped);
      }
      const hexMatch = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
      if (hexMatch) {
        const hi = parseInt(hexMatch[1], 16);
        const lo = parseInt(hexMatch[2], 16);
        return isPrivateIpv4(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
      }
    }
    const firstHextet = h.split(':')[0] || '';
    if (
      /^f[cd][0-9a-f]{2}$/.test(firstHextet) ||
      /^fe[89ab][0-9a-f]$/.test(firstHextet) ||
      /^fe[cdef][0-9a-f]$/.test(firstHextet)
    ) {
      return true;
    }
  }
  return false;
}

function validateSubscriptionPayload(
  body: any
): { ok: true; endpoint: string; keys: { p256dh: string; auth: string }; expirationTime: number | null } | { ok: false; error: string } {
  const sub = body?.subscription || body;
  const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
  const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
  const auth = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

  if (!endpoint || endpoint.length > 2048) {
    return { ok: false, error: 'Push endpoint tidak valid.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(endpoint);
  } catch {
    return { ok: false, error: 'Format URL push endpoint tidak valid.' };
  }
  if (parsed.protocol !== 'https:' || isPrivateHost(parsed.hostname)) {
    return { ok: false, error: 'Push endpoint harus HTTPS publik yang valid.' };
  }
  if (p256dh.length < 20 || auth.length < 10) {
    return { ok: false, error: 'Kunci enkripsi Web Push (p256dh/auth) tidak lengkap.' };
  }
  return {
    ok: true,
    endpoint,
    keys: { p256dh, auth },
    expirationTime:
      typeof sub?.expirationTime === 'number' && Number.isFinite(sub.expirationTime)
        ? sub.expirationTime
        : null,
  };
}

export async function handlePushVapidPublicKey(req: Request, url?: URL, env?: Env): Promise<Response> {
  const reqUrl = url || new URL(req.url);
  const body = await readOptionalJsonBody(req);
  const proxied = await proxyToRemoteVps({
    req,
    url: reqUrl,
    targetPath: '/api/push/vapid-public-key',
    forwardMethod: 'GET',
    parsedBody: body,
    env,
  });
  if (proxied) return proxied;

  const orch = getCloudVpsOrchestrator();
  if (!orch) return unavailableResponse(env);
  return jsonResponse(
    {
      success: true,
      publicKey: orch.notifications.getPublicVapidKey(),
      pushReady: orch.notifications.isPushConfigured(),
      backendMode: 'cloud-vps',
    },
    200,
    'no-store'
  );
}

export async function handlePushDiagnostics(req: Request, url: URL, env?: Env): Promise<Response> {
  const body = await readOptionalJsonBody(req);
  const userId = resolveUserId(url, body, req);
  const runtime = detectRuntimeLabel();
  const explicitRemote = hasExplicitRemoteTarget(req, body);
  const defaultVps = resolveDefaultVpsFromEnv(env);

  const proxied = await proxyToRemoteVps({
    req,
    url,
    targetPath: '/api/push/diagnostics',
    forwardMethod: 'GET',
    parsedBody: body,
    env,
  });

  if (proxied) {
    const parsed = await proxied.json().catch(() => null);
    if (proxied.ok && parsed?.diagnostics) {
      return jsonResponse(
        {
          success: true,
          diagnostics: {
            ...parsed.diagnostics,
            edgeRuntime: runtime,
            backendMode: explicitRemote ? 'remote-vps' : 'default-vps',
            httpStatus: 200,
          },
        },
        200,
        'no-store'
      );
    }
    return jsonResponse(
      {
        success: true,
        diagnostics: {
          available: false,
          runtime,
          edgeRuntime: runtime,
          backendMode: explicitRemote ? 'remote-vps' : 'default-vps',
          userId,
          started: false,
          pushReady: false,
          httpStatus: proxied.status,
          code: proxied.status === 426 ? 'VPS_WORKER_OUTDATED' : 'VPS_PROXY_ERROR',
          reason: parsed?.error || `Backend VPS merespons HTTP ${proxied.status}.`,
          remediation:
            proxied.status === 426
              ? 'Hubungkan ulang VPS via SSH di menu Kelola Server VPS untuk memperbarui worker ke versi terbaru (v10).'
              : 'Pastikan layanan masterfx-autotrade aktif di VPS dan port agen (default 3847) dapat diakses.',
          vapid: {
            configured: false,
            source: 'unconfigured',
            subject: '',
            publicKeyPreview: '',
            publicKeyLength: 0,
            hasEnvKeys: false,
            error: parsed?.error || null,
          },
          subscriptions: { total: 0, active: 0, inactive: 0, devices: [] },
          queue: { queued: 0, retrying: 0, totalPending: 0, nextAttemptAtMs: null },
          deliveries: {
            recentCount: 0,
            sentCount: 0,
            retryCount: 0,
            failedCount: 0,
            expiredCount: 0,
            lastDeliveryAtMs: null,
            lastDeliveryStatus: null,
            lastStatusCode: null,
            lastError: parsed?.error || null,
            recentErrors: [],
          },
          checkedAtMs: Date.now(),
        },
      },
      200,
      'no-store'
    );
  }

  const orch = getCloudVpsOrchestrator();
  if (orch) {
    return jsonResponse(
      {
        success: true,
        diagnostics: {
          ...orch.notifications.getDiagnostics(userId, 'cloud-vps'),
          edgeRuntime: runtime,
          httpStatus: 200,
        },
      },
      200,
      'no-store'
    );
  }

  return jsonResponse(
    {
      success: true,
      diagnostics: {
        available: false,
        runtime,
        edgeRuntime: runtime,
        backendMode: 'unavailable',
        userId,
        started: false,
        pushReady: false,
        httpStatus: 501,
        code: 'NO_PERSISTENT_PUSH_BACKEND',
        hasDefaultVpsEnv: Boolean(defaultVps),
        reason:
          runtime === 'cloudflare-worker'
            ? 'Endpoint /api/push/* mengembalikan HTTP 501 karena Cloudflare Workers bersifat stateless (tidak ada VpsOrchestrator/SQLite lokal) dan belum ada VPS yang terhubung.'
            : 'Cloud VPS orchestrator tidak aktif di proses Node.js ini.',
        remediation:
          runtime === 'cloudflare-worker'
            ? 'Hubungkan VPS Linux pribadi di halaman Kelola Server VPS, atau set secret DEFAULT_VPS_HOST, DEFAULT_VPS_PORT, dan DEFAULT_VPS_TOKEN di Cloudflare Workers.'
            : 'Jalankan aplikasi melalui server Node.js (npm run dev / npm start) atau hubungkan VPS remote.',
        vapid: {
          configured: false,
          source: 'unconfigured',
          subject: '',
          publicKeyPreview: '',
          publicKeyLength: 0,
          hasEnvKeys: Boolean(env?.VAPID_PUBLIC_KEY && env?.VAPID_PRIVATE_KEY),
          error: 'Backend Web Push persisten (VPS/Node.js) belum terhubung.',
        },
        subscriptions: { total: 0, active: 0, inactive: 0, devices: [] },
        queue: { queued: 0, retrying: 0, totalPending: 0, nextAttemptAtMs: null },
        deliveries: {
          recentCount: 0,
          sentCount: 0,
          retryCount: 0,
          failedCount: 0,
          expiredCount: 0,
          lastDeliveryAtMs: null,
          lastDeliveryStatus: null,
          lastStatusCode: 501,
          lastError: 'HTTP 501 — Backend Push persisten belum terhubung.',
          recentErrors: [],
        },
        checkedAtMs: Date.now(),
      },
    },
    200,
    'no-store'
  );
}

export async function handlePushListSubscriptions(req: Request, url: URL, env?: Env): Promise<Response> {
  const body = await readOptionalJsonBody(req);
  const proxied = await proxyToRemoteVps({
    req,
    url,
    targetPath: '/api/push/subscriptions',
    forwardMethod: 'GET',
    parsedBody: body,
    env,
  });
  if (proxied) return proxied;

  const orch = getCloudVpsOrchestrator();
  if (!orch) return unavailableResponse(env);
  const userId = resolveUserId(url, body, req);
  const subs = orch.storage
    .getUserPushSubscriptions(userId, false)
    .map((s) => orch.storage.toPublicSubscription(s));
  return jsonResponse({ success: true, userId, subscriptions: subs }, 200, 'no-store');
}

export async function handlePushSubscribe(req: Request, url: URL, env?: Env): Promise<Response> {
  const body = (await readOptionalJsonBody(req)) || {};
  const validated = validateSubscriptionPayload(body);
  if (validated.ok === false) {
    return jsonResponse({ success: false, error: (validated as { ok: false; error: string }).error }, 400, 'no-store');
  }

  const proxied = await proxyToRemoteVps({
    req,
    url,
    targetPath: '/api/push/subscribe',
    forwardMethod: 'POST',
    parsedBody: body,
    env,
  });
  if (proxied) return proxied;

  const orch = getCloudVpsOrchestrator();
  if (!orch) return unavailableResponse(env);

  const userId = resolveUserId(url, body, req);
  const ua = req.headers.get('user-agent') || '';
  const sub = orch.notifications.registerPushSubscription({
    userId,
    subscription: {
      endpoint: validated.endpoint,
      expirationTime: validated.expirationTime,
      keys: validated.keys,
    },
    deviceName: typeof body.deviceName === 'string' ? body.deviceName : undefined,
    userAgent: typeof body.userAgent === 'string' ? body.userAgent : ua,
    platform: typeof body.platform === 'string' ? body.platform : /android/i.test(ua) ? 'android' : 'web',
  });

  return jsonResponse({ success: true, subscription: sub }, 200, 'no-store');
}

export async function handlePushUnsubscribe(req: Request, url: URL, env?: Env): Promise<Response> {
  const body = (await readOptionalJsonBody(req)) || {};
  const target = String(
    body.subscriptionId || body.id || body.endpoint || url.searchParams.get('id') || url.searchParams.get('endpoint') || ''
  ).trim();

  if (!target) {
    return jsonResponse({ success: false, error: 'Subscription ID atau endpoint wajib diisi.' }, 400, 'no-store');
  }

  const proxied = await proxyToRemoteVps({
    req,
    url,
    targetPath: '/api/push/subscribe',
    forwardMethod: 'DELETE',
    parsedBody: body,
    env,
  });
  if (proxied) return proxied;

  const orch = getCloudVpsOrchestrator();
  if (!orch) return unavailableResponse(env);

  const userId = resolveUserId(url, body, req);
  const removed = orch.storage.deletePushSubscription(userId, target);
  return jsonResponse({ success: true, removed }, 200, 'no-store');
}

export async function handleGetNotifications(req: Request, url: URL, env?: Env): Promise<Response> {
  const body = await readOptionalJsonBody(req);
  const proxied = await proxyToRemoteVps({
    req,
    url,
    targetPath: '/api/notifications',
    forwardMethod: 'GET',
    parsedBody: body,
    env,
  });
  if (proxied) return proxied;

  const orch = getCloudVpsOrchestrator();
  if (!orch) return unavailableResponse(env);

  const userId = resolveUserId(url, body, req);
  const category = url.searchParams.get('category') || 'all';
  const limit = Number(url.searchParams.get('limit') || 100);
  const notifications = orch.storage.getNotifications(userId, { category, limit });
  const unreadCount = orch.storage.getUnreadNotificationCount(userId);
  const stats = orch.notifications.getEngineStats(userId);

  return jsonResponse(
    {
      success: true,
      userId,
      notifications,
      unreadCount,
      stats,
    },
    200,
    'no-store'
  );
}

export async function handleMarkNotificationsRead(req: Request, url: URL, env?: Env): Promise<Response> {
  const body = ((await readOptionalJsonBody(req)) || {}) as { userId?: string; ids?: string[]; all?: boolean };
  const proxied = await proxyToRemoteVps({
    req,
    url,
    targetPath: '/api/notifications/read',
    forwardMethod: 'POST',
    parsedBody: body,
    env,
  });
  if (proxied) return proxied;

  const orch = getCloudVpsOrchestrator();
  if (!orch) return unavailableResponse(env);

  const userId = resolveUserId(url, body, req);
  const unreadCount = orch.notifications.markReadAndBroadcast(
    userId,
    Array.isArray(body.ids) ? body.ids : undefined,
    Boolean(body.all)
  );
  return jsonResponse({ success: true, userId, unreadCount }, 200, 'no-store');
}

export async function handleClearNotifications(req: Request, url: URL, env?: Env): Promise<Response> {
  const body = ((await readOptionalJsonBody(req)) || {}) as { userId?: string; category?: string };
  const proxied = await proxyToRemoteVps({
    req,
    url,
    targetPath: '/api/notifications',
    forwardMethod: 'DELETE',
    parsedBody: body,
    env,
  });
  if (proxied) return proxied;

  const orch = getCloudVpsOrchestrator();
  if (!orch) return unavailableResponse(env);

  const userId = resolveUserId(url, body, req);
  const category = typeof body.category === 'string' ? body.category : url.searchParams.get('category') || 'all';
  const unreadCount = orch.storage.clearNotifications(userId, category);
  return jsonResponse({ success: true, userId, unreadCount }, 200, 'no-store');
}

export async function handleGetNotificationPreferences(req: Request, url: URL, env?: Env): Promise<Response> {
  const body = await readOptionalJsonBody(req);
  const proxied = await proxyToRemoteVps({
    req,
    url,
    targetPath: '/api/notifications/preferences',
    forwardMethod: 'GET',
    parsedBody: body,
    env,
  });
  if (proxied) return proxied;

  const orch = getCloudVpsOrchestrator();
  if (!orch) return unavailableResponse(env);

  const userId = resolveUserId(url, body, req);
  const preferences = orch.storage.getNotificationPreferences(userId);
  return jsonResponse({ success: true, preferences }, 200, 'no-store');
}

export async function handleUpdateNotificationPreferences(req: Request, url: URL, env?: Env): Promise<Response> {
  const body = (await readOptionalJsonBody(req)) || {};
  const proxied = await proxyToRemoteVps({
    req,
    url,
    targetPath: '/api/notifications/preferences',
    forwardMethod: 'PUT',
    parsedBody: body,
    env,
  });
  if (proxied) return proxied;

  const orch = getCloudVpsOrchestrator();
  if (!orch) return unavailableResponse(env);

  const userId = resolveUserId(url, body, req);
  const preferences = orch.storage.saveNotificationPreferences(userId, body.preferences || body);
  return jsonResponse({ success: true, preferences }, 200, 'no-store');
}

export async function handleGetNotificationLogs(req: Request, url: URL, env?: Env): Promise<Response> {
  const body = await readOptionalJsonBody(req);
  const proxied = await proxyToRemoteVps({
    req,
    url,
    targetPath: '/api/notifications/logs',
    forwardMethod: 'GET',
    parsedBody: body,
    env,
  });
  if (proxied) return proxied;

  const orch = getCloudVpsOrchestrator();
  if (!orch) return unavailableResponse(env);

  const userId = resolveUserId(url, body, req);
  const limit = Number(url.searchParams.get('limit') || 80);
  const logs = orch.storage.getDeliveryLogs(userId, limit);
  const stats = orch.notifications.getEngineStats(userId);
  return jsonResponse({ success: true, userId, logs, stats }, 200, 'no-store');
}

export async function handleSendTestNotification(req: Request, url: URL, env?: Env): Promise<Response> {
  const body = ((await readOptionalJsonBody(req)) || {}) as {
    userId?: string;
    category?: NotificationCategory;
    delaySec?: number;
    strictPushOnly?: boolean;
  };
  const proxied = await proxyToRemoteVps({
    req,
    url,
    targetPath: '/api/notifications/test',
    forwardMethod: 'POST',
    parsedBody: body,
    timeoutMs: 18_000,
    env,
  });
  if (proxied) return proxied;

  const orch = getCloudVpsOrchestrator();
  if (!orch) return unavailableResponse(env);

  const userId = resolveUserId(url, body, req);
  const category = (body.category || 'signal') as NotificationCategory;
  const delaySec = typeof body.delaySec === 'number' ? body.delaySec : Number(body.delaySec || 0);
  const strictPushOnly = body.strictPushOnly !== false;
  const result = await orch.notifications.sendTestNotification(userId, category, {
    delaySec: Number.isFinite(delaySec) ? delaySec : 0,
    strictPushOnly,
  });
  return jsonResponse(
    {
      success: true,
      userId,
      category: result.category,
      delaySec: result.delaySec,
      strictPushOnly: result.strictPushOnly,
      scheduledForMs: result.scheduledForMs,
      activeSubscriptions: result.activeSubscriptions,
      notification: result.item,
      queuedPushCount: result.queuedPushCount,
      sentPushCount: result.sentPushCount,
      pushError: result.pushError,
      deliveryDetails: result.deliveryDetails,
    },
    200,
    'no-store'
  );
}
