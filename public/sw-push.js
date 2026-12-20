/* MasterFX Service Worker Push & Deep-Link Extension */

const MASTERFX_DEFAULT_ICON = '/pwa-192x192.png';
const MASTERFX_DEFAULT_BADGE = '/notification-badge.png';
const MASTERFX_PUSH_META_DB = 'masterfx_push_meta';
const MASTERFX_PUSH_META_STORE = 'meta';
const MASTERFX_PUSH_META_KEY = 'sync_meta';

function readPushMetaFromIndexedDb() {
  return new Promise(function (resolve) {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(MASTERFX_PUSH_META_DB, 1);
      req.onupgradeneeded = function () {
        try {
          const db = req.result;
          if (!db.objectStoreNames.contains(MASTERFX_PUSH_META_STORE)) {
            db.createObjectStore(MASTERFX_PUSH_META_STORE);
          }
        } catch (e) {}
      };
      req.onsuccess = function () {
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
          getReq.onsuccess = function () {
            resolve(getReq.result || null);
          };
          getReq.onerror = function () {
            resolve(null);
          };
          tx.oncomplete = function () {
            try { db.close(); } catch (e) {}
          };
        } catch (e) {
          resolve(null);
        }
      };
      req.onerror = function () {
        resolve(null);
      };
    } catch (e) {
      resolve(null);
    }
  });
}

function decodeVapidBase64Url(publicKey) {
  const padding = '='.repeat((4 - (publicKey.length % 4)) % 4);
  const base64 = (publicKey + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

self.addEventListener('push', function (event) {
  let payload = {};
  try {
    if (event.data) {
      const text = event.data.text();
      payload = text ? JSON.parse(text) : {};
    }
  } catch (err) {
    payload = {
      title: 'MASTERFX — NOTIFIKASI',
      body: event.data ? String(event.data.text() || '') : 'Pembaruan pasar tersedia.',
    };
  }

  const title = typeof payload.title === 'string' && payload.title.trim()
    ? payload.title.trim()
    : 'MASTERFX — UPDATE';
  const body = typeof payload.body === 'string' ? payload.body : '';
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {};
  const notificationId = payload.id || payload.notificationId || data.notificationId || null;
  const eventId = payload.eventId || data.eventId || null;
  const category = payload.category || data.category || 'signal';
  const deepLink = typeof payload.deepLink === 'string' && payload.deepLink
    ? payload.deepLink
    : (typeof data.deepLink === 'string' && data.deepLink ? data.deepLink : '/?source=pwa');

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
    : (notificationId ? `mfx-${category}-${String(notificationId).slice(0, 48)}` : ('mfx_' + Date.now()));

  const tag = typeof payload.tag === 'string' && payload.tag.trim()
    ? payload.tag.trim()
    : fallbackTag;

  const options = {
    body: body,
    icon: payload.icon || MASTERFX_DEFAULT_ICON,
    badge: payload.badge || MASTERFX_DEFAULT_BADGE,
    tag: tag,
    // Chromium throws TypeError if renotify=true is passed alongside silent=true
    renotify: !isSilent && Boolean(payload.renotify !== false),
    timestamp: typeof payload.timestamp === 'number' ? payload.timestamp : Date.now(),
    silent: isSilent,
    requireInteraction: payload.priority === 'high' || payload.requireInteraction === true,
    ...(vibratePattern ? { vibrate: vibratePattern } : {}),
    data: {
      ...data,
      deepLink: deepLink,
      notificationId: notificationId,
      eventId: eventId,
      category: category,
    },
  };

  const work = (async function () {
    const notifyClients = (async function () {
      try {
        const clientList = await self.clients.matchAll({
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
                notificationId: notificationId,
                eventId: eventId,
                title: title,
                body: body,
                deepLink: deepLink,
                tag: tag,
                data: options.data,
              },
            });
          } catch (e) {
            // ignore client postMessage error
          }
        }
      } catch (e) {
        // ignore matchAll errors
      }
    })();

    const showNotif = (async function () {
      let sameEventAlreadyVisible = false;
      try {
        const existing = await self.registration.getNotifications({ tag: tag }).catch(() => []);
        sameEventAlreadyVisible = Array.isArray(existing) && existing.some(function (n) {
          const nd = n && n.data ? n.data : {};
          return Boolean(
            (eventId && nd.eventId === eventId) || (notificationId && nd.notificationId === notificationId)
          );
        });
      } catch (e) {
        sameEventAlreadyVisible = false;
      }

      // Always call showNotification() to comply with Chromium userVisibleOnly: true
      const finalOptions = sameEventAlreadyVisible
        ? { ...options, renotify: false }
        : options;
      if (sameEventAlreadyVisible && 'vibrate' in finalOptions) {
        delete finalOptions.vibrate;
      }

      try {
        await self.registration.showNotification(title, finalOptions);
      } catch (err) {
        // Fallback with minimal standard options for OEM Android browsers
        await self.registration.showNotification(title, {
          body: body,
          icon: MASTERFX_DEFAULT_ICON,
          badge: MASTERFX_DEFAULT_BADGE,
          tag: tag,
          renotify: !isSilent,
          silent: isSilent,
          data: options.data,
        });
      }
    })();

    await Promise.allSettled([notifyClients, showNotif]);
  })();

  event.waitUntil(work);
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();

  const data = event.notification.data || {};
  const rawUrl = typeof data.deepLink === 'string' && data.deepLink ? data.deepLink : '/';
  const targetUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    (async function () {
      const clientList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of clientList) {
        try {
          if (client.url && client.url.startsWith(self.location.origin)) {
            if (typeof client.focus === 'function') {
              await client.focus();
            }
            client.postMessage({
              type: 'MASTERFX_NOTIFICATION_CLICK',
              deepLink: rawUrl,
              data: data,
            });
            return;
          }
        } catch (e) {
          // continue to next client or openWindow
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});

self.addEventListener('pushsubscriptionchange', function (event) {
  event.waitUntil(
    (async function () {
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
        const userId = meta && typeof meta.userId === 'string' && meta.userId ? meta.userId : 'default';

        const oldSub = event.oldSubscription;
        let appServerKey = oldSub && oldSub.options ? oldSub.options.applicationServerKey : null;
        if (!appServerKey) {
          const keyRes = remote
            ? await fetch('/api/push/vapid-public-key', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ userId: userId, ...remote }),
              })
            : await fetch('/api/push/vapid-public-key');
          if (keyRes.ok) {
            const json = await keyRes.json();
            if (json && json.publicKey) {
              appServerKey = decodeVapidBase64Url(json.publicKey);
            }
          }
        }
        if (!appServerKey) return;

        let newSub = event.newSubscription || null;
        if (!newSub) {
          newSub = await self.registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: appServerKey,
          });
        }
        const newSubJson = newSub.toJSON();

        // Always sync directly from SW so rotated FCM tokens work even when app is completely closed
        try {
          const syncRes = await fetch('/api/push/subscribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              userId: userId,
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
                userId: userId,
                subscriptionId: oldSub.endpoint,
                ...(remote || {}),
              }),
            }).catch(function () {});
          }
        } catch (e) {
          // Will retry on next app open
        }

        const clientList = await self.clients.matchAll({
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
          } catch (e) {}
        }
      } catch (err) {
        // Silent failure: client resyncs subscription automatically on next open
      }
    })()
  );
});
