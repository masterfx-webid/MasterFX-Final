/// <reference lib="es2022" />

import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  matchPrecache,
  precacheAndRoute,
  type PrecacheEntry,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';

interface SwWindowClient {
  url: string;
  focus?: () => Promise<SwWindowClient>;
  postMessage: (message: unknown) => void;
}

interface SwPushEvent extends Event {
  data: {
    text: () => string;
    json: () => any;
  } | null;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwNotificationInstance {
  data?: Record<string, any>;
  close: () => void;
}

interface SwNotificationEvent extends Event {
  notification: SwNotificationInstance;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwPushSubscriptionLike {
  endpoint: string;
  options?: {
    applicationServerKey?: ArrayBuffer | null;
  };
  toJSON: () => PushSubscriptionJSON;
}

interface SwPushSubscriptionChangeEvent extends Event {
  oldSubscription?: SwPushSubscriptionLike | null;
  newSubscription?: SwPushSubscriptionLike | null;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwGlobalScope {
  __WB_MANIFEST: Array<PrecacheEntry | string>;
  location: Location;
  skipWaiting: () => Promise<void>;
  registration: ServiceWorkerRegistration & {
    getNotifications: (filter?: { tag?: string }) => Promise<SwNotificationInstance[]>;
    showNotification: (title: string, options?: NotificationOptions & Record<string, any>) => Promise<void>;
  };
  clients: {
    matchAll: (options?: { type?: 'window' | 'worker' | 'sharedworker' | 'all'; includeUncontrolled?: boolean }) => Promise<SwWindowClient[]>;
    openWindow?: (url: string) => Promise<SwWindowClient | null>;
  };
  addEventListener: (type: string, listener: (event: any) => void) => void;
}

const sw = self as unknown as SwGlobalScope;

const MASTERFX_DEFAULT_ICON = '/pwa-192x192.png';
const MASTERFX_DEFAULT_BADGE = '/notification-badge.png';
const MASTERFX_PUSH_META_DB = 'masterfx_push_meta';
const MASTERFX_PUSH_META_STORE = 'meta';
const MASTERFX_PUSH_META_KEY = 'sync_meta';

async function syncAppBadge(preferredCount?: number): Promise<void> {
  try {
    const nav = (self as any).navigator;
    if (!nav) return;

    let activeCount = 0;
    try {
      const activeNotifs = await sw.registration.getNotifications();
      activeCount = Array.isArray(activeNotifs) ? activeNotifs.length : 0;
    } catch {
      activeCount = 0;
    }

    const numericPref =
      typeof preferredCount === 'number' && Number.isFinite(preferredCount)
        ? Math.max(0, Math.floor(preferredCount))
        : null;
    const nextCount =
      numericPref !== null ? Math.max(numericPref, activeCount) : activeCount;

    if (nextCount > 0) {
      if (typeof nav.setAppBadge === 'function') {
        await nav.setAppBadge(nextCount).catch(async () => {
          await nav.setAppBadge().catch(() => {});
        });
      }
    } else if (typeof nav.clearAppBadge === 'function') {
      await nav.clearAppBadge().catch(() => {});
    }
  } catch {
    // Badging API not supported on this browser/OS
  }
}

function readPushMetaFromIndexedDb(): Promise<Record<string, any> | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(MASTERFX_PUSH_META_DB, 1);
      req.onupgradeneeded = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(MASTERFX_PUSH_META_STORE)) {
            db.createObjectStore(MASTERFX_PUSH_META_STORE);
          }
        } catch {
          // ignore
        }
      };
      req.onsuccess = () => {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(MASTERFX_PUSH_META_STORE)) {
            db.close();
            resolve(null);
            return;
          }
          const tx = db.transaction(MASTERFX_PUSH_META_STORE, 'readonly');
          const store = tx.objectStore(MASTERFX_PUSH_META_STORE);
          const getReq = store.get(MASTERFX_PUSH_META_KEY);
          getReq.onsuccess = () => {
            resolve((getReq.result as Record<string, any>) || null);
          };
          getReq.onerror = () => {
            resolve(null);
          };
          tx.oncomplete = () => {
            try {
              db.close();
            } catch {
              // ignore
            }
          };
        } catch {
          resolve(null);
        }
      };
      req.onerror = () => {
        resolve(null);
      };
    } catch {
      resolve(null);
    }
  });
}

function decodeVapidBase64Url(publicKey: string): Uint8Array {
  const padding = '='.repeat((4 - (publicKey.length % 4)) % 4);
  const base64 = (publicKey + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

// ============================================================================
// TOP-LEVEL SYNCHRONOUS WEB PUSH & NOTIFICATION EVENT LISTENERS
// Must be registered synchronously on initial SW script evaluation so Android
// Chrome/FCM background cold-starts never drop push events when app is closed.
// ============================================================================

sw.addEventListener('push', (event: SwPushEvent) => {
  let payload: Record<string, any> = {};
  try {
    if (event.data) {
      const text = event.data.text();
      payload = text ? JSON.parse(text) : {};
    }
  } catch {
    payload = {
      title: 'MASTERFX — NOTIFIKASI',
      body: event.data ? String(event.data.text() || '') : 'Pembaruan pasar tersedia.',
    };
  }

  const title =
    typeof payload.title === 'string' && payload.title.trim()
      ? payload.title.trim()
      : 'MASTERFX — UPDATE';
  const body =
    typeof payload.body === 'string' && payload.body.trim()
      ? payload.body
      : 'Pembaruan sinyal & akun tersedia.';
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {};
  const notificationId = payload.id || payload.notificationId || data.notificationId || null;
  const eventId = payload.eventId || data.eventId || null;
  const category = payload.category || data.category || 'signal';
  const deepLink =
    typeof payload.deepLink === 'string' && payload.deepLink
      ? payload.deepLink
      : typeof data.deepLink === 'string' && data.deepLink
        ? data.deepLink
        : '/?source=pwa';

  const isSilent =
    payload.silent === true ||
    (payload.sound === false && payload.vibration === false);
  const vibratePattern = isSilent
    ? undefined
    : Array.isArray(payload.vibrate)
      ? payload.vibrate
      : payload.vibration === false
        ? undefined
        : [200, 100, 200];

  const fallbackTag = eventId
    ? `mfx-${category}-${String(eventId).slice(0, 48)}`
    : notificationId
      ? `mfx-${category}-${String(notificationId).slice(0, 48)}`
      : `mfx_${Date.now()}`;

  const tag =
    typeof payload.tag === 'string' && payload.tag.trim()
      ? payload.tag.trim()
      : fallbackTag;

  const baseDataPayload = {
    ...data,
    deepLink,
    notificationId,
    eventId,
    category,
  };

  const options: NotificationOptions & Record<string, any> = {
    body,
    icon: payload.icon || MASTERFX_DEFAULT_ICON,
    badge: payload.badge || MASTERFX_DEFAULT_BADGE,
    tag,
    dir: 'auto',
    lang: 'id',
    // Always renotify=true for non-silent alerts so Android pops a heads-up Spanduk banner
    // and wakes the Lock Screen notification card cleanly.
    renotify: !isSilent && Boolean(payload.renotify !== false),
    timestamp: typeof payload.timestamp === 'number' ? payload.timestamp : Date.now(),
    silent: isSilent,
    requireInteraction: payload.priority === 'high' || payload.requireInteraction === true,
    ...(vibratePattern ? { vibrate: vibratePattern } : {}),
    data: baseDataPayload,
  };

  const work = (async () => {
    const notifyClients = (async () => {
      try {
        const clientList = await sw.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });
        for (const client of clientList) {
          try {
            client.postMessage({
              type: 'MASTERFX_PUSH_RECEIVED',
              payload: {
                ...payload,
                id: notificationId,
                notificationId,
                eventId,
                title,
                body,
                deepLink,
                tag,
                data: baseDataPayload,
              },
            });
          } catch {
            // ignore client postMessage error
          }
        }
      } catch {
        // ignore matchAll errors
      }
    })();

    const showNotif = (async () => {
      let sameEventAlreadyVisible = false;
      try {
        const existing = await Promise.race<Notification[]>([
          sw.registration.getNotifications({ tag }).catch(() => []),
          new Promise<Notification[]>((resolve) => setTimeout(() => resolve([]), 350)),
        ]);
        sameEventAlreadyVisible =
          Array.isArray(existing) &&
          existing.some((n) => {
            const nd = n && n.data ? n.data : {};
            return Boolean(
              (eventId && nd.eventId === eventId) ||
                (notificationId && nd.notificationId === notificationId)
            );
          });
      } catch {
        sameEventAlreadyVisible = false;
      }

      // Always call showNotification() on push (Chromium userVisibleOnly requirement).
      // If foreground fallback already displayed the exact same event, update in-place
      // with renotify=false while keeping silent=isSilent so Android does not demote it
      // into the silent channel off the Lock Screen.
      const finalOptions: NotificationOptions & Record<string, any> = sameEventAlreadyVisible
        ? {
            ...options,
            renotify: false,
          }
        : options;
      if (sameEventAlreadyVisible && 'vibrate' in finalOptions) {
        delete finalOptions.vibrate;
      }

      try {
        await sw.registration.showNotification(title, finalOptions);
      } catch {
        // Fallback with minimal standard options for OEM Android browsers (ColorOS, MIUI, OneUI)
        await sw.registration.showNotification(title, {
          body,
          icon: MASTERFX_DEFAULT_ICON,
          badge: MASTERFX_DEFAULT_BADGE,
          tag,
          renotify: !isSilent,
          silent: isSilent,
          data: baseDataPayload,
        });
      }

      const preferredBadgeCount =
        typeof payload.unreadCount === 'number'
          ? payload.unreadCount
          : typeof data.unreadCount === 'number'
            ? data.unreadCount
            : undefined;
      await syncAppBadge(preferredBadgeCount);
    })();

    await Promise.allSettled([notifyClients, showNotif]);
  })();

  event.waitUntil(work);
});

sw.addEventListener('notificationclick', (event: SwNotificationEvent) => {
  event.notification.close();

  const data = event.notification.data || {};
  const rawUrl = typeof data.deepLink === 'string' && data.deepLink ? data.deepLink : '/';
  const targetUrl = new URL(rawUrl, sw.location.origin).href;

  event.waitUntil(
    (async () => {
      await syncAppBadge();
      const clientList = await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of clientList) {
        try {
          if (client.url && client.url.startsWith(sw.location.origin)) {
            if (typeof client.focus === 'function') {
              await client.focus();
            }
            client.postMessage({
              type: 'MASTERFX_NOTIFICATION_CLICK',
              deepLink: rawUrl,
              data,
            });
            return;
          }
        } catch {
          // continue to next client or openWindow
        }
      }

      if (sw.clients.openWindow) {
        await sw.clients.openWindow(targetUrl);
      }
    })()
  );
});

sw.addEventListener('pushsubscriptionchange', (event: SwPushSubscriptionChangeEvent) => {
  event.waitUntil(
    (async () => {
      try {
        const meta = await readPushMetaFromIndexedDb();
        const remote =
          meta && meta.remoteTarget && meta.remoteTarget.host && meta.remoteTarget.agentToken
            ? {
                host: meta.remoteTarget.host,
                agentPort: meta.remoteTarget.agentPort || 3847,
                agentToken: meta.remoteTarget.agentToken,
              }
            : null;
        const userId =
          meta && typeof meta.userId === 'string' && meta.userId ? meta.userId : 'default';

        const oldSub = event.oldSubscription;
        let appServerKey: ArrayBuffer | Uint8Array | null | undefined =
          oldSub && oldSub.options ? oldSub.options.applicationServerKey : null;

        if (!appServerKey) {
          const keyRes = remote
            ? await fetch('/api/push/vapid-public-key', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId, ...remote }),
              })
            : await fetch('/api/push/vapid-public-key');
          if (keyRes.ok) {
            const json = (await keyRes.json()) as { publicKey?: string };
            if (json && json.publicKey) {
              appServerKey = decodeVapidBase64Url(json.publicKey);
            }
          }
        }
        if (!appServerKey) return;

        let newSub: SwPushSubscriptionLike | PushSubscription | null = event.newSubscription || null;
        if (!newSub) {
          newSub = await sw.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: appServerKey as BufferSource,
          });
        }
        const newSubJson = newSub.toJSON();

        try {
          const syncRes = await fetch('/api/push/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId,
              subscription: newSubJson,
              deviceName: (meta && meta.deviceName) || 'Android PWA',
              platform: (meta && meta.platform) || 'android',
              ...(remote || {}),
            }),
          });
          if (syncRes.ok && oldSub && oldSub.endpoint && oldSub.endpoint !== newSubJson.endpoint) {
            await fetch('/api/push/subscribe', {
              method: 'DELETE',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                userId,
                subscriptionId: oldSub.endpoint,
                ...(remote || {}),
              }),
            }).catch(() => {});
          }
        } catch {
          // Will retry on next app open
        }

        const clientList = await sw.clients.matchAll({
          type: 'window',
          includeUncontrolled: true,
        });
        for (const client of clientList) {
          try {
            client.postMessage({
              type: 'MASTERFX_PUSH_SUBSCRIPTION_CHANGED',
              subscription: newSubJson,
              oldEndpoint: oldSub ? oldSub.endpoint : null,
            });
          } catch {
            // ignore
          }
        }
      } catch {
        // Silent failure: client resyncs subscription automatically on next open
      }
    })()
  );
});

sw.addEventListener('notificationclose', (event: SwNotificationEvent) => {
  event.waitUntil(syncAppBadge());
});

sw.addEventListener('message', (event: { data?: { type?: string; unreadCount?: number }; ports?: readonly MessagePort[] }) => {
  const msgType = event?.data?.type;
  if (msgType === 'SKIP_WAITING') {
    void sw.skipWaiting();
  } else if (msgType === 'MASTERFX_SYNC_BADGE') {
    void syncAppBadge(event?.data?.unreadCount);
  } else if (msgType === 'MASTERFX_SW_PING' && event.ports && event.ports[0]) {
    try {
      event.ports[0].postMessage({ ok: true, swMode: 'unified-inject-manifest' });
    } catch {
      // ignore
    }
  }
});

// ============================================================================
// WORKBOX LIFECYCLE, PRECACHING & RUNTIME CACHING
// ============================================================================

void sw.skipWaiting();
clientsClaim();

precacheAndRoute((self as any).__WB_MANIFEST || []);
cleanupOutdatedCaches();

if (!import.meta.env.DEV) {
  const navNetworkFirst = new NetworkFirst({
    cacheName: 'masterfx-pages-cache',
    networkTimeoutSeconds: 3,
    plugins: [
      new CacheableResponsePlugin({
        statuses: [200],
      }),
    ],
  });

  registerRoute(
    new NavigationRoute(
      async (options) => {
        try {
          const networkRes = await navNetworkFirst.handle(options);
          if (networkRes && networkRes.ok) {
            return networkRes;
          }
        } catch {
          // Offline or timeout — fall back to precached shell
        }
        const cachedShell = await matchPrecache('index.html');
        if (cachedShell) return cachedShell;
        return createHandlerBoundToURL('index.html')(options);
      },
      {
        denylist: [/^\/api\//, /^\/vps-worker\.cjs$/],
      }
    )
  );
}

registerRoute(
  /^https:\/\/fonts\.googleapis\.com\/.*/i,
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  }),
  'GET'
);

registerRoute(
  /^https:\/\/fonts\.gstatic\.com\/.*/i,
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
      new CacheableResponsePlugin({
        statuses: [0, 200],
      }),
    ],
  }),
  'GET'
);
