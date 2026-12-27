import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  NotificationCategory,
  NotificationDeliveryLog,
  NotificationItem,
  NotificationPreferences,
  PushSubscriptionPublic,
} from '../types';
import { vpsStreamService } from './vpsStreamService';
import { vpsAutoTradeService } from './vpsAutoTradeService';
import {
  ANNOUNCEMENTS_CHANNEL_ID,
  communityUnreadTracker,
  getChatProfile,
} from './ittyChatService';
import {
  getHostCapabilities,
  isRunningInHostBridgeIframe,
  requestParentPushToggle,
  subscribeHostCapabilities,
} from './serverBridgeService';

export interface PushDeliveryDetail {
  subscriptionId: string | null;
  deviceName: string;
  status: string;
  statusCode: number | null;
  attemptCount: number;
  errorMessage: string | null;
}

export interface PushTestResult {
  ok: boolean;
  category?: NotificationCategory;
  delaySec?: number;
  strictPushOnly?: boolean;
  scheduledForMs?: number | null;
  activeSubscriptions?: number;
  queuedPushCount?: number;
  sentPushCount?: number;
  pushError?: string | null;
  deliveryDetails?: PushDeliveryDetail[];
  shownInStatusBar?: boolean;
  pushReceivedBySw?: boolean;
  error?: string;
}

export interface PushDiagnosticsSnapshot {
  checkedAtMs: number;
  userId: string;
  client: {
    pushSupported: boolean;
    unsupportedReason: string | null;
    permission: NotificationPermission | 'unsupported';
    isStandalonePwa: boolean;
    isInIframe: boolean;
    isOnline: boolean;
    remoteProfileConfigured: boolean;
    remoteHostPreview: string | null;
  };
  serviceWorker: {
    supported: boolean;
    expectedUrl: string;
    registered: boolean;
    matchesExpected: boolean;
    scriptUrl: string | null;
    scope: string | null;
    state: string | null;
    controllerActive: boolean;
    pingOk: boolean;
    swMode: string | null;
    totalRegistrations: number;
    error: string | null;
  };
  subscription: {
    browserSubscribed: boolean;
    endpointPreview: string | null;
    vapidKeyMatchesServer: boolean | null;
    matchedOnServer: boolean;
    error: string | null;
  };
  backend: {
    available: boolean;
    httpStatus: number | null;
    code: string | null;
    runtime: string;
    edgeRuntime?: string;
    backendMode: 'cloud-vps' | 'remote-vps' | 'default-vps' | 'unavailable' | 'error';
    dbEngine?: string;
    started: boolean;
    pushReady: boolean;
    reason: string | null;
    remediation: string | null;
    vapid: {
      configured: boolean;
      source: string;
      subject: string;
      publicKeyPreview: string;
      publicKeyLength: number;
      hasEnvKeys: boolean;
      error: string | null;
    };
    subscriptions: {
      total: number;
      active: number;
      inactive: number;
      devices: PushSubscriptionPublic[];
    };
    queue: {
      queued: number;
      retrying: number;
      totalPending: number;
      nextAttemptAtMs: number | null;
    };
    deliveries: {
      recentCount: number;
      sentCount: number;
      retryCount: number;
      failedCount: number;
      expiredCount: number;
      lastDeliveryAtMs: number | null;
      lastDeliveryStatus: string | null;
      lastStatusCode: number | null;
      lastError: string | null;
      recentErrors: Array<{
        timestampMs: number;
        subscriptionId: string | null;
        status: string;
        statusCode: number | null;
        attemptCount: number;
        errorMessage: string | null;
      }>;
    };
  };
}

export interface NotificationStateSnapshot {
  notifications: NotificationItem[];
  unreadCount: number;
  preferences: NotificationPreferences;
  subscriptions: PushSubscriptionPublic[];
  deliveryLogs: NotificationDeliveryLog[];
  pushSupported: boolean;
  permissionState: NotificationPermission | 'unsupported';
  isPushSubscribed: boolean;
  loading: boolean;
  lastBackendStatus: number | null;
  lastBackendError: string | null;
  stats: {
    pushReady: boolean;
    started: boolean;
    vapidSource?: string;
    vapidError?: string | null;
    activeSubscriptions: number;
    queuePending?: number;
    recentDeliveryCount: number;
    lastDeliveryAtMs: number | null;
    lastPushStatus?: string | null;
    lastPushError?: string | null;
  } | null;
}

type StateListener = (state: NotificationStateSnapshot) => void;
type DeepLinkListener = (deepLink: string) => void;

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function uint8ArraysEqual(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const view = new Uint8Array(a);
  if (view.byteLength !== b.byteLength) return false;
  for (let i = 0; i < view.byteLength; i++) {
    if (view[i] !== b[i]) return false;
  }
  return true;
}

function detectDeviceName(): string {
  if (typeof navigator === 'undefined') return 'Web Browser';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) {
    const match = ua.match(/Android[^;)]*;\s*([^;)]+)/i);
    if (match?.[1]) return match[1].trim().slice(0, 48);
    return 'Android PWA';
  }
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS Safari PWA';
  if (/Windows/i.test(ua)) return 'Windows Desktop';
  if (/Mac OS/i.test(ua)) return 'macOS Desktop';
  return 'Web Browser';
}

function isCrossOriginIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function getPushUnsupportedReason(): string {
  if (typeof navigator === 'undefined') {
    return 'Lingkungan ini belum mendukung Web Push Notification API.';
  }
  const ua = navigator.userAgent || '';
  const isIos = /iPhone|iPad|iPod/i.test(ua);
  const isStandalone =
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches) ||
    Boolean((navigator as any).standalone);
  if (isIos && !isStandalone) {
    return 'Di iPhone/iPad, ketuk Share -> Tambah ke Layar Utama agar Push Notifikasi background bisa aktif.';
  }
  if (isCrossOriginIframe()) {
    return 'Preview berada di dalam iframe. Buka aplikasi PWA MasterFX langsung di Layar Utama / tab browser baru untuk mengaktifkan notifikasi.';
  }
  return 'Browser atau perangkat ini belum mendukung Web Push Notification API.';
}

async function sha256Hex(input: string): Promise<string | null> {
  try {
    if (typeof window === 'undefined' || !window.crypto?.subtle) return null;
    const encoded = new TextEncoder().encode(input);
    const digest = await window.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

async function isBrowserEndpointActiveOnServer(
  browserEndpoint: string,
  uid: string,
  subs: PushSubscriptionPublic[]
): Promise<boolean> {
  const cleanEp = browserEndpoint.trim();
  if (!cleanEp || !Array.isArray(subs) || subs.length === 0) return false;
  const activeSubs = subs.filter((s) => s.active);
  if (activeSubs.length === 0) return false;

  const [idHash, epHash] = await Promise.all([
    sha256Hex(`${uid}:${cleanEp}`),
    sha256Hex(cleanEp),
  ]);
  const expectedId = idHash ? `ps_${idHash.slice(0, 24)}` : null;

  return activeSubs.some((s) => {
    if (expectedId && s.id === expectedId) return true;
    if (epHash && s.endpointHash && s.endpointHash === epHash) return true;
    // Backwards-compatible fallback for older remote VPS agents without endpointHash
    if (s.endpointPreview) {
      if (s.endpointPreview === cleanEp) return true;
      if (s.endpointPreview.includes('...')) {
        const [prefix, suffix] = s.endpointPreview.split('...');
        if (prefix && suffix && cleanEp.startsWith(prefix) && cleanEp.endsWith(suffix)) {
          return true;
        }
      }
    }
    return false;
  });
}

function persistPushMetaToIndexedDb(meta: {
  userId: string;
  deviceName: string;
  platform: string;
  remoteTarget: { host: string; agentPort: number; agentToken: string } | null;
}) {
  if (typeof indexedDB === 'undefined') return;
  try {
    const req = indexedDB.open('masterfx_push_meta', 1);
    req.onupgradeneeded = () => {
      try {
        const db = req.result;
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta');
        }
      } catch {}
    };
    req.onsuccess = () => {
      try {
        const db = req.result;
        if (!db.objectStoreNames.contains('meta')) {
          db.close();
          return;
        }
        const tx = db.transaction('meta', 'readwrite');
        tx.objectStore('meta').put({ ...meta, updatedAtMs: Date.now() }, 'sync_meta');
        tx.oncomplete = () => {
          try { db.close(); } catch {}
        };
      } catch {}
    };
  } catch {
    // ignore indexedDB failure
  }
}

function playNotificationTone() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(784, now);
    osc.frequency.exponentialRampToValueAtTime(1046.5, now + 0.11);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 350);
  } catch {
    // ignore autoplay restriction
  }
}

class NotificationService {
  private state: NotificationStateSnapshot;
  private listeners = new Set<StateListener>();
  private deepLinkListeners = new Set<DeepLinkListener>();
  private pushReceiptListeners = new Set<(key: string) => void>();
  private receivedPushKeys = new Map<string, number>();
  private locallyShownKeys = new Map<string, number>();
  private knownNotificationIds = new Set<string>();
  private hasLoadedInitialNotifications = false;
  private initialized = false;
  private audioContextUnlocked = false;
  private lastRemoteProfileKey: string | null = null;
  private syncInFlight: Promise<void> | null = null;
  private lastSyncAttemptMs = 0;
  private lastCommunityToneMs = 0;
  private communityUnreadCount = 0;

  constructor() {
    const uid = vpsStreamService.getUserId();
    const inHostBridge = isRunningInHostBridgeIframe();
    const hostCaps = inHostBridge ? getHostCapabilities() : null;
    const pushSupported =
      inHostBridge ||
      (typeof window !== 'undefined' &&
        'serviceWorker' in navigator &&
        'PushManager' in window &&
        'Notification' in window);
    const permissionState: NotificationPermission | 'unsupported' = hostCaps
      ? hostCaps.pushPermission
      : typeof window !== 'undefined' && 'Notification' in window
        ? Notification.permission
        : 'unsupported';

    this.state = {
      notifications: [],
      unreadCount: 0,
      preferences: {
        ...DEFAULT_NOTIFICATION_PREFERENCES,
        userId: uid,
        updatedAtMs: 0,
        ...(hostCaps && hostCaps.syncedAtMs > 0 ? { enabled: hostCaps.preferencesEnabled } : {}),
      },
      subscriptions: [],
      deliveryLogs: [],
      pushSupported,
      permissionState,
      isPushSubscribed: Boolean(hostCaps?.isPushSubscribed),
      loading: false,
      lastBackendStatus: null,
      lastBackendError: null,
      stats: null,
    };

    if (inHostBridge) {
      subscribeHostCapabilities((caps) => {
        if (!caps || caps.syncedAtMs <= 0) return;
        this.updateState({
          pushSupported: true,
          permissionState: caps.pushPermission,
          isPushSubscribed: caps.isPushSubscribed,
          preferences: {
            ...this.state.preferences,
            enabled: caps.preferencesEnabled,
          },
        });
      });
    }
  }

  private getRemoteVpsTarget(): { host: string; agentPort: number; agentToken: string } | null {
    const p = vpsAutoTradeService.getSnapshot().profile;
    if (!p || !p.host || !p.agentToken) return null;
    return {
      host: p.host,
      agentPort: p.agentPort || 3847,
      agentToken: p.agentToken,
    };
  }

  private getProfileKey(): string {
    const remote = this.getRemoteVpsTarget();
    return remote ? `${remote.host}:${remote.agentPort}:${remote.agentToken.slice(0, 8)}` : 'cloud';
  }

  private async fetchVpsNotificationEndpoint(
    endpoint: string,
    options?: {
      method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
      body?: Record<string, any>;
    }
  ): Promise<Response> {
    const uid = vpsStreamService.getUserId();
    const remote = this.getRemoteVpsTarget();
    const reqMethod = options?.method || 'GET';

    if (!remote) {
      return fetch(endpoint, {
        method: reqMethod,
        ...(options?.body !== undefined
          ? {
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(options.body),
            }
          : {}),
      });
    }

    // For GET preferences (which shares path with POST update), pass VPS target cleanly in headers
    if (reqMethod === 'GET' && endpoint.startsWith('/api/notifications/preferences')) {
      return fetch(endpoint, {
        method: 'GET',
        headers: {
          'x-vps-host': remote.host,
          'x-vps-port': String(remote.agentPort),
          'x-vps-token': remote.agentToken,
          'x-vps-userid': uid,
        },
      });
    }

    // For other read endpoints, upgrade GET -> POST with remote VPS credentials in body
    // so sensitive agentToken never appears in URL query parameters
    const finalMethod = reqMethod === 'GET' ? 'POST' : reqMethod;
    const payload = {
      userId: uid,
      ...(options?.body || {}),
      host: remote.host,
      agentPort: remote.agentPort,
      agentToken: remote.agentToken,
    };

    return fetch(endpoint, {
      method: finalMethod,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  }

  private pruneTrackingMaps() {
    const cutoff = Date.now() - 10 * 60_000;
    for (const [k, ts] of this.receivedPushKeys.entries()) {
      if (ts < cutoff) this.receivedPushKeys.delete(k);
    }
    for (const [k, ts] of this.locallyShownKeys.entries()) {
      if (ts < cutoff) this.locallyShownKeys.delete(k);
    }
  }

  private markPushReceived(keys: Array<string | null | undefined>) {
    this.pruneTrackingMaps();
    const now = Date.now();
    for (const raw of keys) {
      const k = typeof raw === 'string' ? raw.trim() : '';
      if (!k) continue;
      this.receivedPushKeys.set(k, now);
      for (const cb of this.pushReceiptListeners) {
        try {
          cb(k);
        } catch {
          // ignore
        }
      }
    }
  }

  private hasReceivedPushFor(
    id?: string | null,
    eventId?: string | null,
    extraKey?: string | null
  ): boolean {
    if (id && this.receivedPushKeys.has(id)) return true;
    if (eventId && this.receivedPushKeys.has(eventId)) return true;
    if (extraKey && this.receivedPushKeys.has(extraKey)) return true;
    return false;
  }

  private hasShownLocallyFor(
    id?: string | null,
    eventId?: string | null,
    extraKey?: string | null
  ): boolean {
    if (id && this.locallyShownKeys.has(id)) return true;
    if (eventId && this.locallyShownKeys.has(eventId)) return true;
    if (extraKey && this.locallyShownKeys.has(extraKey)) return true;
    return false;
  }

  private markShownLocally(
    id?: string | null,
    eventId?: string | null,
    extraKey?: string | null
  ) {
    this.pruneTrackingMaps();
    const now = Date.now();
    if (id) this.locallyShownKeys.set(id, now);
    if (eventId) this.locallyShownKeys.set(eventId, now);
    if (extraKey) this.locallyShownKeys.set(extraKey, now);
  }

  private isCategoryAllowedByPrefs(category: NotificationCategory, subType?: string): boolean {
    const prefs = this.state.preferences;
    if (!prefs.enabled) return false;
    switch (category) {
      case 'signal':
        return prefs.signalNewAndStatus;
      case 'news':
        return subType === 'breaking_news' ? prefs.breakingNews : prefs.newsArticles;
      case 'calendar':
        return prefs.economicCalendar;
      case 'community':
        return prefs.communityReplies;
      case 'order':
        if (subType === 'order_sl_tp_modified' || subType === 'order_tp_hit' || subType === 'order_sl_hit') {
          return prefs.orderSlTp;
        }
        if (subType === 'autotrade_paused' || subType === 'autotrade_resumed') {
          return prefs.autoTrade;
        }
        if (subType === 'broker_connected' || subType === 'broker_disconnected') {
          return prefs.vpsStatus;
        }
        return prefs.orderEntry;
      default:
        return true;
    }
  }

  private async waitForSwActivation(reg: ServiceWorkerRegistration): Promise<ServiceWorkerRegistration> {
    if (reg.active) return reg;
    if (reg.waiting) {
      try {
        reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      } catch {
        // ignore
      }
    }
    const pendingSw = reg.installing || reg.waiting;
    if (pendingSw) {
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          pendingSw.removeEventListener('statechange', onState);
          resolve();
        };
        const onState = () => {
          if (pendingSw.state === 'activated' || pendingSw.state === 'redundant' || reg.active) {
            finish();
          }
        };
        pendingSw.addEventListener('statechange', onState);
        window.setTimeout(finish, 5000);
      });
    }
    if (!reg.active) {
      const readyFallback = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 5000)),
      ]);
      if (readyFallback) return readyFallback;
    }
    return reg;
  }

  private async ensureCanonicalSwRegistration(): Promise<ServiceWorkerRegistration | null> {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
    const expectedSwUrl = import.meta.env.DEV ? '/dev-sw.js?dev-sw' : '/sw.js';
    const registerOpts: RegistrationOptions = {
      scope: '/',
      type: import.meta.env.DEV ? 'module' : 'classic',
      updateViaCache: 'none',
    };

    try {
      let reg = (await navigator.serviceWorker.getRegistration('/')) ?? null;
      const activeUrl = reg?.active?.scriptURL || reg?.waiting?.scriptURL || reg?.installing?.scriptURL || '';
      const matchesExpected = activeUrl.endsWith(expectedSwUrl);
      if (!reg || !matchesExpected) {
        reg = await navigator.serviceWorker.register(expectedSwUrl, registerOpts);
      } else {
        void reg.update().catch(() => {});
      }
      return reg;
    } catch {
      return null;
    }
  }

  private async getActiveSwForDisplay(): Promise<ServiceWorkerRegistration | null> {
    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
    try {
      let reg = await this.ensureCanonicalSwRegistration();
      if (!reg) {
        reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 3000)),
        ]);
      }
      if (!reg) return null;
      reg = await this.waitForSwActivation(reg);
      return reg.active ? reg : null;
    } catch {
      return null;
    }
  }

  public async showStatusBarNotification(
    item: Pick<NotificationItem, 'id' | 'eventId' | 'category' | 'subType' | 'title' | 'body' | 'deepLink' | 'data' | 'timestampMs'>,
    opts?: { force?: boolean }
  ): Promise<boolean> {
    if (typeof window === 'undefined' || !('Notification' in window)) return false;
    if (Notification.permission !== 'granted') return false;
    if (!opts?.force && !this.isCategoryAllowedByPrefs(item.category, item.subType)) return false;
    const messageDedupKey = item.data?.messageId ? `comm_msg_${String(item.data.messageId)}` : null;
    if (
      this.hasReceivedPushFor(item.id, item.eventId, messageDedupKey) ||
      this.hasShownLocallyFor(item.id, item.eventId, messageDedupKey)
    ) {
      return true;
    }

    const title = item.title?.trim() || 'MASTERFX — UPDATE';
    const body = item.body || '';
    const category = item.category || 'signal';
    const eventId = item.eventId || item.id || '';
    const tag =
      (typeof item.data?.tag === 'string' && item.data.tag.trim()) ||
      `mfx-${category}-${(eventId || String(Date.now())).slice(0, 48)}`;
    const prefs = this.state.preferences;
    const isSilent = prefs.sound === false && prefs.vibration === false;
    const vibratePattern = isSilent || prefs.vibration === false ? undefined : [200, 100, 200];
    const dataPayload = {
      ...(item.data || {}),
      deepLink: item.deepLink || '/?source=pwa',
      notificationId: item.id,
      eventId: item.eventId,
      category,
    };

    const swOptions: NotificationOptions & Record<string, any> = {
      body,
      icon: '/pwa-192x192.png',
      badge: '/notification-badge.png',
      tag,
      dir: 'auto',
      lang: 'id',
      renotify: !isSilent,
      timestamp: typeof item.timestampMs === 'number' ? item.timestampMs : Date.now(),
      silent: isSilent,
      requireInteraction:
        prefs.priority === 'high' &&
        (category === 'signal' || category === 'order' || item.subType === 'breaking_news'),
      ...(vibratePattern ? { vibrate: vibratePattern } : {}),
      data: dataPayload,
    };

    const reg = await this.getActiveSwForDisplay();
    if (reg && typeof reg.showNotification === 'function') {
      try {
        const existing = await reg.getNotifications({ tag }).catch(() => []);
        const alreadyVisible = existing.some((n) => {
          const nd = (n as any)?.data || {};
          return (
            (item.eventId && nd.eventId === item.eventId) ||
            (item.id && nd.notificationId === item.id) ||
            (item.data?.messageId && nd.messageId === item.data.messageId)
          );
        });
        if (alreadyVisible) {
          this.markShownLocally(item.id, item.eventId, messageDedupKey);
          return true;
        }
        await reg.showNotification(title, swOptions);
        this.markShownLocally(item.id, item.eventId, messageDedupKey);
        this.syncAppBadge(Math.max(1, this.state.unreadCount));
        return true;
      } catch {
        try {
          await reg.showNotification(title, {
            body,
            icon: '/pwa-192x192.png',
            badge: '/notification-badge.png',
            tag,
            renotify: !isSilent,
            silent: isSilent,
            data: dataPayload,
          } as NotificationOptions);
          this.markShownLocally(item.id, item.eventId, messageDedupKey);
          this.syncAppBadge(Math.max(1, this.state.unreadCount));
          return true;
        } catch {
          // fall through to window Notification fallback
        }
      }
    }

    try {
      const n = new Notification(title, {
        body,
        icon: '/pwa-192x192.png',
        tag,
        data: dataPayload,
      });
      n.onclick = () => {
        try {
          window.focus();
          this.emitDeepLink(dataPayload.deepLink);
          n.close();
        } catch {}
      };
      this.markShownLocally(item.id, item.eventId, messageDedupKey);
      return true;
    } catch {
      return false;
    }
  }

  private async getReadyServiceWorkerRegistration(): Promise<ServiceWorkerRegistration> {
    if (!('serviceWorker' in navigator)) {
      throw new Error('Service Worker tidak tersedia pada browser ini.');
    }

    let reg = await this.ensureCanonicalSwRegistration();
    if (!reg) {
      const timeoutPromise = new Promise<null>((resolve) => {
        window.setTimeout(() => resolve(null), 6000);
      });
      reg = await Promise.race([navigator.serviceWorker.ready, timeoutPromise]);
    }
    if (!reg) {
      reg = (await navigator.serviceWorker.getRegistration()) ?? null;
    }
    if (reg && !reg.active) {
      reg = await this.waitForSwActivation(reg);
    }
    if (!reg || !reg.pushManager) {
      throw new Error('Service Worker PWA belum siap. Muat ulang aplikasi lalu coba lagi.');
    }
    return reg;
  }

  public init() {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;
    this.lastRemoteProfileKey = this.getProfileKey();

    // Unlock subtle Web Audio chime cleanly after first user interaction
    const unlock = () => {
      this.audioContextUnlocked = true;
      window.removeEventListener('pointerdown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });

    vpsAutoTradeService.subscribe(() => {
      const nextKey = this.getProfileKey();
      if (nextKey !== this.lastRemoteProfileKey) {
        this.lastRemoteProfileKey = nextKey;
        void this.refreshAll().then(() => {
          if (this.state.pushSupported && Notification.permission === 'granted') {
            void this.syncExistingBrowserSubscription();
          }
        });
      }
    });

    vpsStreamService.onNotificationNew(({ notification, unreadCount }) => {
      const exists = this.state.notifications.some((n) => n.id === notification.id);
      this.knownNotificationIds.add(notification.id);
      const nextList = exists
        ? this.state.notifications.map((n) => (n.id === notification.id ? notification : n))
        : [notification, ...this.state.notifications].slice(0, 200);
      this.updateState({
        notifications: nextList,
        unreadCount,
      });
      if (this.state.preferences.sound && this.audioContextUnlocked && document.visibilityState === 'visible') {
        playNotificationTone();
      }
      if (this.state.preferences.vibration && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(120);
        } catch {
          // ignore
        }
      }

      const isTestNotif = Boolean(notification.data?.isTest);
      const isStrictPushOnly = Boolean(notification.data?.strictPushOnly);
      const msgDedupKey = notification.data?.messageId ? `comm_msg_${String(notification.data.messageId)}` : null;
      if (
        !exists &&
        !isStrictPushOnly &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        (isTestNotif || this.isCategoryAllowedByPrefs(notification.category, notification.subType))
      ) {
        if (!this.state.isPushSubscribed) {
          // No server Web Push subscription on this server yet: display immediately in OS status bar via SW
          void this.showStatusBarNotification(notification, { force: isTestNotif });
        } else {
          window.setTimeout(() => {
            if (!this.hasReceivedPushFor(notification.id, notification.eventId, msgDedupKey)) {
              void this.showStatusBarNotification(notification, { force: isTestNotif });
            }
          }, 1800);
        }
      }
    });

    vpsStreamService.onNotificationsRead(({ ids, all, unreadCount }) => {
      const idSet = Array.isArray(ids) ? new Set(ids) : null;
      const nextList = this.state.notifications.map((n) => {
        if (all || (idSet && idSet.has(n.id))) {
          return { ...n, read: true };
        }
        return n;
      });
      this.updateState({ notifications: nextList, unreadCount });
    });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (event) => {
        const msg = event.data;
        if (!msg || typeof msg.type !== 'string') return;
        if (msg.type === 'MASTERFX_NOTIFICATION_CLICK' && typeof msg.deepLink === 'string') {
          this.emitDeepLink(msg.deepLink);
        } else if (msg.type === 'MASTERFX_PUSH_RECEIVED') {
          const p = msg.payload || {};
          const d = p.data || {};
          const commMsgKey = d.messageId ? `comm_msg_${String(d.messageId)}` : null;
          this.markPushReceived([p.id, p.notificationId, p.eventId, d.notificationId, d.eventId, commMsgKey]);
          void this.refreshAll();
        } else if (msg.type === 'MASTERFX_PUSH_SUBSCRIPTION_CHANGED' && msg.subscription) {
          void this.syncSubscriptionToServer(msg.subscription);
        }
      });

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (this.state.pushSupported && Notification.permission === 'granted') {
          void this.syncExistingBrowserSubscription(true);
        }
      });
    }

    vpsStreamService.onConnectionChange((connected) => {
      if (!connected) return;
      void this.refreshAll().then(() => {
        if (this.state.pushSupported && Notification.permission === 'granted') {
          void this.syncExistingBrowserSubscription();
        }
      });
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.refreshPermissionState();
        void this.refreshAll().then(() => {
          if (this.state.pushSupported && Notification.permission === 'granted') {
            void this.syncExistingBrowserSubscription();
          }
        });
      }
    });

    window.addEventListener('online', () => {
      void this.refreshAll().then(() => {
        if (this.state.pushSupported && Notification.permission === 'granted') {
          void this.syncExistingBrowserSubscription(true);
        }
      });
    });

    communityUnreadTracker.subscribe((snap) => {
      this.communityUnreadCount = snap.totalUnreadCount;
      this.syncCombinedAppBadge();
    });

    void this.syncCommunityProfileAndRefresh();
  }

  private async syncCommunityProfileAndRefresh() {
    await this.refreshAll();
    try {
      const chatProf = getChatProfile();
      if (
        chatProf.senderId &&
        (this.state.preferences.communitySenderId !== chatProf.senderId ||
          this.state.preferences.communityName !== chatProf.senderName)
      ) {
        await this.updatePreferences({
          communitySenderId: chatProf.senderId,
          communityName: chatProf.senderName,
        });
      }
    } catch {
      // ignore
    }

    // Re-sync existing browser push subscription silently if permission already granted
    if (this.state.pushSupported && Notification.permission === 'granted') {
      await this.syncExistingBrowserSubscription();
    }
  }

  public getState(): NotificationStateSnapshot {
    return this.state;
  }

  private syncAppBadge(unreadCount: number) {
    if (typeof window === 'undefined' || typeof navigator === 'undefined') return;
    const count = Number.isFinite(unreadCount) ? Math.max(0, Math.floor(unreadCount)) : 0;
    try {
      const nav = navigator as Navigator & {
        setAppBadge?: (contents?: number) => Promise<void>;
        clearAppBadge?: () => Promise<void>;
      };
      if (count > 0) {
        if (typeof nav.setAppBadge === 'function') {
          void nav.setAppBadge(count).catch(() => {
            void nav.setAppBadge?.().catch(() => {});
          });
        }
      } else if (typeof nav.clearAppBadge === 'function') {
        void nav.clearAppBadge().catch(() => {});
      }
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({
          type: 'MASTERFX_SYNC_BADGE',
          unreadCount: count,
        });
      }
    } catch {
      // ignore Badging API unsupported environments
    }
  }

  private syncCombinedAppBadge() {
    const nonCommunityUnread = this.state.notifications.filter(
      (n) => !n.read && n.category !== 'community'
    ).length;
    const communityBackendUnread = this.state.notifications.filter(
      (n) => !n.read && n.category === 'community'
    ).length;
    const totalBadge =
      nonCommunityUnread + Math.max(communityBackendUnread, this.communityUnreadCount);
    this.syncAppBadge(Math.max(this.state.unreadCount, totalBadge));
  }

  private updateState(patch: Partial<NotificationStateSnapshot>) {
    const prevUnread = this.state.unreadCount;
    this.state = { ...this.state, ...patch };
    if (
      (typeof patch.unreadCount === 'number' && patch.unreadCount !== prevUnread) ||
      Array.isArray(patch.notifications)
    ) {
      this.syncCombinedAppBadge();
    }
    for (const cb of this.listeners) {
      try {
        cb(this.state);
      } catch {
        // ignore listener error
      }
    }
  }

  public subscribe(cb: StateListener): () => void {
    this.listeners.add(cb);
    cb(this.state);
    return () => this.listeners.delete(cb);
  }

  public onDeepLink(cb: DeepLinkListener): () => void {
    this.deepLinkListeners.add(cb);
    return () => this.deepLinkListeners.delete(cb);
  }

  public emitDeepLink(deepLink: string) {
    for (const cb of this.deepLinkListeners) {
      try {
        cb(deepLink);
      } catch {
        // ignore
      }
    }
  }

  public refreshPermissionState() {
    if (isRunningInHostBridgeIframe()) {
      const caps = getHostCapabilities();
      if (caps && caps.syncedAtMs > 0) {
        this.updateState({
          pushSupported: true,
          permissionState: caps.pushPermission,
          isPushSubscribed: caps.isPushSubscribed,
          preferences: {
            ...this.state.preferences,
            enabled: caps.preferencesEnabled,
          },
        });
      }
      return;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== this.state.permissionState) {
      this.updateState({ permissionState: Notification.permission });
    }
  }

  public async refreshAll(category: string = 'all'): Promise<void> {
    const uid = vpsStreamService.getUserId();
    this.updateState({ loading: true });
    try {
      let capturedStatus: number | null = null;
      let capturedError: string | null = null;
      const readJsonWithStatus = async (p: Promise<Response>) => {
        try {
          const r = await p;
          const json = await r.json().catch(() => null);
          if (!r.ok) {
            if (capturedStatus === null) capturedStatus = r.status;
            if (!capturedError && typeof json?.error === 'string') capturedError = json.error;
            return null;
          }
          if (capturedStatus === null) capturedStatus = r.status;
          return json;
        } catch (err: any) {
          if (!capturedError) capturedError = err?.message || 'Gagal menghubungi backend notifikasi.';
          return null;
        }
      };

      const [notifRes, prefRes, subRes, logRes] = await Promise.all([
        readJsonWithStatus(
          this.fetchVpsNotificationEndpoint(
            `/api/notifications?userId=${encodeURIComponent(uid)}&category=${encodeURIComponent(category)}&limit=120`
          )
        ),
        readJsonWithStatus(
          this.fetchVpsNotificationEndpoint(
            `/api/notifications/preferences?userId=${encodeURIComponent(uid)}`
          )
        ),
        readJsonWithStatus(
          this.fetchVpsNotificationEndpoint(
            `/api/push/subscriptions?userId=${encodeURIComponent(uid)}`
          )
        ),
        readJsonWithStatus(
          this.fetchVpsNotificationEndpoint(
            `/api/notifications/logs?userId=${encodeURIComponent(uid)}&limit=60`
          )
        ),
      ]);

      const inHostBridge = isRunningInHostBridgeIframe();
      const hostCaps = inHostBridge ? getHostCapabilities() : null;
      const patch: Partial<NotificationStateSnapshot> = {
        loading: false,
        lastBackendStatus: capturedStatus,
        lastBackendError: capturedError,
        permissionState:
          inHostBridge && hostCaps && hostCaps.syncedAtMs > 0
            ? hostCaps.pushPermission
            : typeof window !== 'undefined' && 'Notification' in window
              ? Notification.permission
              : 'unsupported',
      };
      let newlyArrivedUnread: NotificationItem[] = [];
      if (notifRes?.success) {
        const fetchedList: NotificationItem[] = Array.isArray(notifRes.notifications)
          ? notifRes.notifications
          : [];
        patch.notifications = fetchedList;
        patch.unreadCount = Number(notifRes.unreadCount || 0);
        patch.stats = notifRes.stats || null;

        if (this.hasLoadedInitialNotifications) {
          const recentCutoff = Date.now() - 180_000;
          newlyArrivedUnread = fetchedList
            .filter(
              (n) =>
                !n.read &&
                !this.knownNotificationIds.has(n.id) &&
                (n.createdAtMs || n.timestampMs || 0) >= recentCutoff
            )
            .slice(0, 3);
        }
        for (const n of fetchedList) {
          this.knownNotificationIds.add(n.id);
        }
        if (this.knownNotificationIds.size > 400) {
          const latestIds = new Set(fetchedList.map((n) => n.id));
          this.knownNotificationIds = latestIds;
        }
        this.hasLoadedInitialNotifications = true;
      }
      if (prefRes?.success && prefRes.preferences) {
        patch.preferences =
          inHostBridge && hostCaps && hostCaps.syncedAtMs > 0
            ? { ...prefRes.preferences, enabled: hostCaps.preferencesEnabled }
            : prefRes.preferences;
      }
      if (inHostBridge && hostCaps && hostCaps.syncedAtMs > 0) {
        if (subRes?.success && Array.isArray(subRes.subscriptions)) {
          patch.subscriptions = subRes.subscriptions;
        }
        patch.isPushSubscribed = hostCaps.isPushSubscribed;
      } else if (subRes?.success && Array.isArray(subRes.subscriptions)) {
        patch.subscriptions = subRes.subscriptions;
        let currentDeviceMatched = false;
        if (this.state.pushSupported && patch.permissionState === 'granted') {
          try {
            const reg = await navigator.serviceWorker.getRegistration('/');
            const browserSub = await reg?.pushManager?.getSubscription();
            if (browserSub?.endpoint) {
              currentDeviceMatched = await isBrowserEndpointActiveOnServer(
                browserSub.endpoint,
                uid,
                subRes.subscriptions
              );
            }
          } catch {
            // ignore
          }
        }
        patch.isPushSubscribed = currentDeviceMatched;
      } else {
        // Never mark device as push-subscribed if the server subscription list could not be verified
        patch.isPushSubscribed = false;
      }
      if (logRes?.success && Array.isArray(logRes.logs)) {
        patch.deliveryLogs = logRes.logs;
      }

      this.updateState(patch);

      if (
        newlyArrivedUnread.length > 0 &&
        !this.state.isPushSubscribed &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        for (const item of newlyArrivedUnread) {
          const msgKey = item.data?.messageId ? `comm_msg_${String(item.data.messageId)}` : null;
          if (!this.hasReceivedPushFor(item.id, item.eventId, msgKey) && !this.hasShownLocallyFor(item.id, item.eventId, msgKey)) {
            void this.showStatusBarNotification(item);
          }
        }
      }

      const effectivePrefs = patch.preferences || this.state.preferences;
      if (
        this.state.pushSupported &&
        patch.permissionState === 'granted' &&
        effectivePrefs.enabled &&
        subRes?.success &&
        !patch.isPushSubscribed
      ) {
        void this.syncExistingBrowserSubscription();
      }
    } catch {
      this.updateState({ loading: false });
    }
  }

  private persistSwSyncMetadata(uid: string) {
    const platform = /Android/i.test(navigator.userAgent || '') ? 'android' : 'web';
    persistPushMetaToIndexedDb({
      userId: uid,
      deviceName: detectDeviceName(),
      platform,
      remoteTarget: this.getRemoteVpsTarget(),
    });
  }

  private async syncExistingBrowserSubscription(force = false): Promise<void> {
    if (!this.state.pushSupported) return;
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission !== 'granted') {
      return;
    }
    if (this.syncInFlight) {
      return this.syncInFlight;
    }
    const now = Date.now();
    if (!force && now - this.lastSyncAttemptMs < 15_000) {
      return;
    }
    this.lastSyncAttemptMs = now;

    this.syncInFlight = (async () => {
      try {
        const uid = vpsStreamService.getUserId();
        this.persistSwSyncMetadata(uid);

        const reg = await this.getReadyServiceWorkerRegistration();
        const existing = await reg.pushManager.getSubscription();
        const keyRes = await this.fetchVpsNotificationEndpoint('/api/push/vapid-public-key');
        const keyJson = await keyRes.json().catch(() => ({}));
        const publicKey = String(keyJson?.publicKey || '').trim();
        if (!keyRes.ok || !publicKey) {
          return;
        }

        if (existing) {
          const expectedKeyBytes = urlBase64ToUint8Array(publicKey);
          if (!uint8ArraysEqual(existing.options?.applicationServerKey, expectedKeyBytes)) {
            await this.enablePushNotifications(false);
            return;
          }
          const alreadyActive = await isBrowserEndpointActiveOnServer(
            existing.endpoint,
            uid,
            this.state.subscriptions
          );
          if (!alreadyActive || force) {
            await this.syncSubscriptionToServer(existing.toJSON());
          }
        } else if (Notification.permission === 'granted' && this.state.preferences.enabled) {
          await this.enablePushNotifications(false);
        }
      } catch {
        // ignore transient sync failure; next lifecycle trigger will retry
      } finally {
        this.syncInFlight = null;
      }
    })();

    return this.syncInFlight;
  }

  private async syncSubscriptionToServer(
    subJson: PushSubscriptionJSON
  ): Promise<{ ok: boolean; error?: string }> {
    const uid = vpsStreamService.getUserId();
    if (!subJson?.endpoint || !subJson?.keys?.p256dh || !subJson?.keys?.auth) {
      return { ok: false, error: 'Data push subscription browser tidak lengkap.' };
    }
    try {
      this.persistSwSyncMetadata(uid);
      const res = await this.fetchVpsNotificationEndpoint('/api/push/subscribe', {
        method: 'POST',
        body: {
          userId: uid,
          subscription: subJson,
          deviceName: detectDeviceName(),
          platform: /Android/i.test(navigator.userAgent || '') ? 'android' : 'web',
        },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        return {
          ok: false,
          error: data?.error || 'Gagal mendaftarkan perangkat ke VPS Push Engine.',
        };
      }
      await this.refreshAll();
      return { ok: true };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || 'Koneksi ke VPS terganggu saat mendaftarkan perangkat.',
      };
    }
  }

  public async enablePushNotifications(requestPrompt = true): Promise<{
    ok: boolean;
    error?: string;
    permission?: NotificationPermission | 'unsupported';
  }> {
    if (isRunningInHostBridgeIframe()) {
      if (!requestPrompt) {
        const caps = getHostCapabilities();
        const granted = Boolean(caps?.pushPermission === 'granted' && caps?.isPushSubscribed);
        if (caps) {
          this.updateState({
            pushSupported: true,
            permissionState: caps.pushPermission,
            isPushSubscribed: Boolean(caps.isPushSubscribed),
            preferences: { ...this.state.preferences, enabled: Boolean(caps.preferencesEnabled) },
          });
        }
        return {
          ok: granted,
          permission: caps?.pushPermission ?? 'default',
        };
      }

      const res = await requestParentPushToggle(true);
      this.updateState({
        pushSupported: true,
        ...(res.permission ? { permissionState: res.permission } : {}),
        ...(typeof res.isPushSubscribed === 'boolean' ? { isPushSubscribed: res.isPushSubscribed } : {}),
        ...(typeof res.preferencesEnabled === 'boolean'
          ? { preferences: { ...this.state.preferences, enabled: res.preferencesEnabled } }
          : {}),
      });
      return {
        ok: res.ok,
        error: res.error,
        permission: res.permission,
      };
    }

    if (!this.state.pushSupported) {
      return {
        ok: false,
        permission: 'unsupported',
        error: getPushUnsupportedReason(),
      };
    }

    try {
      let permission = Notification.permission;
      if (permission !== 'granted' && requestPrompt) {
        permission = await Notification.requestPermission();
      }
      this.updateState({ permissionState: permission });

      if (permission !== 'granted') {
        const inIframe = isCrossOriginIframe();
        return {
          ok: false,
          permission,
          error: inIframe
            ? 'Preview berjalan di dalam iframe sehingga browser memblokir izin notifikasi. Buka aplikasi PWA MasterFX langsung di tab baru / ikon Layar Utama HP lalu aktifkan Push.'
            : permission === 'denied'
              ? 'Izin notifikasi diblokir. Aktifkan izin Notifikasi di Pengaturan Browser / Pengaturan Aplikasi Android.'
              : 'Izin notifikasi belum diberikan.',
        };
      }

      const keyRes = await this.fetchVpsNotificationEndpoint('/api/push/vapid-public-key');
      const keyJson = await keyRes.json().catch(() => ({}));
      const publicKey = String(keyJson?.publicKey || '').trim();
      if (!keyRes.ok || !publicKey) {
        return {
          ok: false,
          error:
            typeof keyJson?.error === 'string' && keyJson.error.trim()
              ? keyJson.error.trim()
              : 'Server VPS belum menyediakan VAPID public key.',
        };
      }

      const expectedKeyBytes = urlBase64ToUint8Array(publicKey);
      const reg = await this.getReadyServiceWorkerRegistration();
      let sub = await reg.pushManager.getSubscription();
      if (sub && !uint8ArraysEqual(sub.options?.applicationServerKey, expectedKeyBytes)) {
        await sub.unsubscribe().catch(() => {});
        sub = null;
      }
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: expectedKeyBytes as unknown as BufferSource,
        });
      }

      const synced = await this.syncSubscriptionToServer(sub.toJSON());
      if (!synced.ok) {
        return {
          ok: false,
          error: synced.error || 'Gagal mendaftarkan perangkat ke Cloud VPS Push Engine.',
        };
      }

      this.updateState({ isPushSubscribed: true });
      return { ok: true, permission: 'granted' };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || 'Gagal mengaktifkan Push Notification pada perangkat ini.',
      };
    }
  }

  public async notifyIncomingCommunityMessage(msg: {
    id: string;
    room?: string;
    sender?: string;
    senderId?: string;
    isAdmin?: boolean;
    text?: string;
    imageDataUrl?: string;
    signal?: {
      symbolCode: string;
      side: string;
      entry: number;
      sl: number;
      tp: number;
    };
    createdAt?: string;
    pending?: boolean;
  }): Promise<void> {
    if (typeof window === 'undefined') return;
    if (!msg?.id || msg.pending) return;
    if (!this.isCategoryAllowedByPrefs('community', 'community_message')) return;

    const createdMs = msg.createdAt ? Date.parse(msg.createdAt) : Date.now();
    if (Number.isFinite(createdMs) && Date.now() - createdMs > 86_400_000) return;

    const dedupKey = `comm_msg_${msg.id}`;
    if (this.hasReceivedPushFor(null, null, dedupKey) || this.hasShownLocallyFor(null, null, dedupKey)) {
      return;
    }

    const nowMs = Date.now();
    if (nowMs - this.lastCommunityToneMs >= 3000) {
      this.lastCommunityToneMs = nowMs;
      if (
        this.state.preferences.sound &&
        this.audioContextUnlocked &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        playNotificationTone();
      }
      if (
        this.state.preferences.vibration &&
        typeof navigator !== 'undefined' &&
        typeof navigator.vibrate === 'function' &&
        typeof document !== 'undefined' &&
        document.visibilityState === 'visible'
      ) {
        try {
          navigator.vibrate(90);
        } catch {
          // ignore
        }
      }
    }

    if (!('Notification' in window) || Notification.permission !== 'granted') {
      this.markShownLocally(null, null, dedupKey);
      return;
    }

    const room = msg.room || 'masterfx-trader-lobby';
    const isAnnouncementsRoom = room === ANNOUNCEMENTS_CHANNEL_ID;
    const isAnnouncementComment = isAnnouncementsRoom && !msg.isAdmin;
    const subtabParam = isAnnouncementsRoom ? 'announcements' : 'public';
    const senderName = (msg.sender || (msg.isAdmin ? 'Admin' : 'Trader')).trim();
    const preview =
      (msg.text || '').trim().slice(0, 140) ||
      (msg.imageDataUrl
        ? '[Mengirim gambar]'
        : isAnnouncementComment
          ? 'Komentar baru pada pengumuman.'
          : isAnnouncementsRoom
            ? 'Pengumuman baru dari Admin.'
            : 'Pesan baru di Community.');
    const title = isAnnouncementComment
      ? 'MASTERFX — KOMENTAR PENGUMUMAN'
      : isAnnouncementsRoom
        ? 'MASTERFX — PENGUMUMAN ADMIN'
        : msg.signal
          ? `MASTERFX — SIGNAL COMMUNITY (${msg.signal.symbolCode})`
          : msg.isAdmin
            ? 'MASTERFX — PESAN ADMIN'
            : 'MASTERFX — PESAN COMMUNITY';
    const body = msg.signal
      ? `${senderName} • ${msg.signal.side} ${msg.signal.symbolCode} @ ${msg.signal.entry}\nSL: ${msg.signal.sl} | TP: ${msg.signal.tp}`
      : `${senderName}: ${preview}`;

    const item: NotificationItem = {
      id: `p2p_comm_${msg.id}`,
      eventId: `comm_${msg.id}_${vpsStreamService.getUserId()}`,
      userId: vpsStreamService.getUserId(),
      category: 'community',
      subType: isAnnouncementComment
        ? 'community_announcement_comment'
        : isAnnouncementsRoom
          ? 'community_announcement'
          : msg.signal
            ? 'community_signal'
            : 'community_message',
      title,
      body,
      deepLink: `/?tab=messages&subtab=${subtabParam}&room=${encodeURIComponent(room)}&msgId=${encodeURIComponent(msg.id)}`,
      data: {
        messageId: msg.id,
        room,
        senderId: msg.senderId,
        senderName,
        tag: `mfx-comm-${msg.id}`,
      },
      timestampMs: Number.isFinite(createdMs) ? createdMs : Date.now(),
      read: false,
      deliveryStatus: 'ws_only',
      createdAtMs: Number.isFinite(createdMs) ? createdMs : Date.now(),
    };

    const showNow = () => {
      if (this.hasReceivedPushFor(item.id, item.eventId, dedupKey) || this.hasShownLocallyFor(item.id, item.eventId, dedupKey)) {
        return;
      }
      void this.showStatusBarNotification(item);
    };

    if (!this.state.isPushSubscribed) {
      showNow();
    } else {
      window.setTimeout(showNow, 1500);
    }
  }

  public async markCommunityNotificationsRead(roomId?: string): Promise<void> {
    const matchingIds = this.state.notifications
      .filter(
        (n) =>
          !n.read &&
          n.category === 'community' &&
          (!roomId || !n.data?.room || n.data.room === roomId)
      )
      .map((n) => n.id);
    if (matchingIds.length > 0) {
      await this.markRead(matchingIds, false);
    } else {
      this.syncCombinedAppBadge();
    }
  }

  public async removeSubscription(subscriptionIdOrEndpoint: string): Promise<boolean> {
    const uid = vpsStreamService.getUserId();
    try {
      if (this.state.pushSupported) {
        const reg = await navigator.serviceWorker.getRegistration('/');
        const curSub = await reg?.pushManager?.getSubscription();
        if (
          curSub &&
          (curSub.endpoint === subscriptionIdOrEndpoint ||
            this.state.subscriptions.some(
              (s) => s.id === subscriptionIdOrEndpoint && curSub.endpoint.startsWith(s.endpointPreview.slice(0, 20))
            ))
        ) {
          await curSub.unsubscribe().catch(() => {});
        }
      }
      const res = await this.fetchVpsNotificationEndpoint('/api/push/subscribe', {
        method: 'DELETE',
        body: { userId: uid, subscriptionId: subscriptionIdOrEndpoint },
      });
      await this.refreshAll();
      return res.ok;
    } catch {
      return false;
    }
  }

  public async markRead(ids?: string[], all = false): Promise<void> {
    const uid = vpsStreamService.getUserId();
    const idSet = Array.isArray(ids) ? new Set(ids) : null;
    const optimistic = this.state.notifications.map((n) =>
      all || (idSet && idSet.has(n.id)) ? { ...n, read: true } : n
    );
    const optimisticUnread = optimistic.filter((n) => !n.read).length;
    this.updateState({ notifications: optimistic, unreadCount: optimisticUnread });

    vpsStreamService.markNotificationsRead(ids, all);
    try {
      const res = await this.fetchVpsNotificationEndpoint('/api/notifications/read', {
        method: 'POST',
        body: { userId: uid, ids, all },
      });
      const json = await res.json().catch(() => null);
      if (json?.success && typeof json.unreadCount === 'number') {
        this.updateState({ unreadCount: json.unreadCount });
      }
    } catch {
      // ignore network error; optimistic updated
    }
  }

  public async clearNotifications(category: string = 'all'): Promise<void> {
    const uid = vpsStreamService.getUserId();
    try {
      const res = await this.fetchVpsNotificationEndpoint('/api/notifications', {
        method: 'DELETE',
        body: { userId: uid, category },
      });
      if (res.ok) {
        await this.refreshAll();
      }
    } catch {
      // ignore
    }
  }

  public async updatePreferences(patch: Partial<NotificationPreferences>): Promise<NotificationPreferences> {
    const uid = vpsStreamService.getUserId();
    const optimistic: NotificationPreferences = {
      ...this.state.preferences,
      ...patch,
      userId: uid,
      updatedAtMs: Date.now(),
    };
    this.updateState({ preferences: optimistic });
    try {
      const res = await this.fetchVpsNotificationEndpoint('/api/notifications/preferences', {
        method: 'PUT',
        body: { userId: uid, preferences: optimistic },
      });
      const data = await res.json().catch(() => null);
      if (data?.success && data.preferences) {
        this.updateState({ preferences: data.preferences });
        return data.preferences;
      }
    } catch {
      // ignore
    }
    return optimistic;
  }

  private waitForPushReceipt(
    id?: string | null,
    eventId?: string | null,
    timeoutMs = 1200
  ): Promise<boolean> {
    if (this.hasReceivedPushFor(id, eventId)) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        this.pushReceiptListeners.delete(onReceipt);
        resolve(ok);
      };
      const onReceipt = (key: string) => {
        if ((id && key === id) || (eventId && key === eventId)) {
          done(true);
        }
      };
      this.pushReceiptListeners.add(onReceipt);
      window.setTimeout(() => done(this.hasReceivedPushFor(id, eventId)), timeoutMs);
    });
  }

  private async pingServiceWorker(sw: ServiceWorker | null | undefined): Promise<{ ok: boolean; swMode: string | null }> {
    if (!sw || typeof MessageChannel === 'undefined') return { ok: false, swMode: null };
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok: boolean, swMode: string | null) => {
        if (settled) return;
        settled = true;
        resolve({ ok, swMode });
      };
      try {
        const ch = new MessageChannel();
        ch.port1.onmessage = (e) => {
          const d = e?.data;
          done(Boolean(d?.ok), typeof d?.swMode === 'string' ? d.swMode : null);
        };
        sw.postMessage({ type: 'MASTERFX_SW_PING' }, [ch.port2]);
        window.setTimeout(() => done(false, null), 1200);
      } catch {
        done(false, null);
      }
    });
  }

  public async runDiagnostics(): Promise<PushDiagnosticsSnapshot> {
    const uid = vpsStreamService.getUserId();
    const remote = this.getRemoteVpsTarget();
    const expectedSwUrl = import.meta.env.DEV ? '/dev-sw.js?dev-sw' : '/sw.js';
    const isStandalonePwa =
      typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' &&
        window.matchMedia('(display-mode: standalone)').matches) ||
        Boolean((navigator as any).standalone));
    const isInIframe = isCrossOriginIframe();
    const permission: NotificationPermission | 'unsupported' =
      typeof window !== 'undefined' && 'Notification' in window
        ? Notification.permission
        : 'unsupported';

    const swInfo: PushDiagnosticsSnapshot['serviceWorker'] = {
      supported: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
      expectedUrl: expectedSwUrl,
      registered: false,
      matchesExpected: false,
      scriptUrl: null,
      scope: null,
      state: null,
      controllerActive: Boolean(
        typeof navigator !== 'undefined' && 'serviceWorker' in navigator && navigator.serviceWorker.controller
      ),
      pingOk: false,
      swMode: null,
      totalRegistrations: 0,
      error: null,
    };

    let browserSub: PushSubscription | null = null;
    const subInfo: PushDiagnosticsSnapshot['subscription'] = {
      browserSubscribed: false,
      endpointPreview: null,
      vapidKeyMatchesServer: null,
      matchedOnServer: false,
      error: null,
    };

    if (swInfo.supported) {
      try {
        const allRegs = await navigator.serviceWorker.getRegistrations().catch(() => []);
        swInfo.totalRegistrations = allRegs.length;
        const reg = (await navigator.serviceWorker.getRegistration('/')) ?? allRegs[0] ?? null;
        if (reg) {
          swInfo.registered = true;
          swInfo.scope = reg.scope || null;
          const worker = reg.active || reg.waiting || reg.installing || null;
          swInfo.scriptUrl = worker?.scriptURL || null;
          swInfo.state = worker?.state || null;
          swInfo.matchesExpected = Boolean(swInfo.scriptUrl && swInfo.scriptUrl.endsWith(expectedSwUrl));
          if (reg.active) {
            const ping = await this.pingServiceWorker(reg.active);
            swInfo.pingOk = ping.ok;
            swInfo.swMode = ping.swMode;
          }
          if (reg.pushManager) {
            try {
              browserSub = await reg.pushManager.getSubscription();
              if (browserSub?.endpoint) {
                subInfo.browserSubscribed = true;
                const ep = browserSub.endpoint;
                subInfo.endpointPreview =
                  ep.length > 48 ? `${ep.slice(0, 32)}...${ep.slice(-12)}` : ep;
              }
            } catch (subErr: any) {
              subInfo.error = subErr?.message || 'Gagal membaca push subscription browser.';
            }
          }
        }
      } catch (err: any) {
        swInfo.error = err?.message || 'Gagal membaca Service Worker.';
      }
    }

    let backend: PushDiagnosticsSnapshot['backend'] = {
      available: false,
      httpStatus: null,
      code: null,
      runtime: 'unknown',
      backendMode: 'error',
      started: false,
      pushReady: false,
      reason: 'Gagal menghubungi endpoint /api/push/diagnostics.',
      remediation: 'Periksa koneksi internet dan pastikan server backend aktif.',
      vapid: {
        configured: false,
        source: 'unconfigured',
        subject: '',
        publicKeyPreview: '',
        publicKeyLength: 0,
        hasEnvKeys: false,
        error: null,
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
        lastError: null,
        recentErrors: [],
      },
    };

    try {
      const [diagRes, keyRes] = await Promise.all([
        this.fetchVpsNotificationEndpoint(
          `/api/push/diagnostics?userId=${encodeURIComponent(uid)}`
        ).catch(() => null),
        this.fetchVpsNotificationEndpoint('/api/push/vapid-public-key').catch(() => null),
      ]);

      if (diagRes) {
        const diagJson = await diagRes.json().catch(() => null);
        if (diagRes.ok && diagJson?.diagnostics) {
          backend = {
            ...backend,
            ...diagJson.diagnostics,
            reason: diagJson.diagnostics.reason ?? null,
            remediation: diagJson.diagnostics.remediation ?? null,
            code: diagJson.diagnostics.code ?? null,
          };
        } else {
          backend.httpStatus = diagRes.status;
          backend.reason = diagJson?.error || `Endpoint diagnostik merespons HTTP ${diagRes.status}.`;
        }
      }

      if (keyRes) {
        const keyJson = await keyRes.json().catch(() => null);
        const pubKey = String(keyJson?.publicKey || '').trim();
        if (keyRes.ok && pubKey && browserSub?.options?.applicationServerKey) {
          try {
            const expectedBytes = urlBase64ToUint8Array(pubKey);
            subInfo.vapidKeyMatchesServer = uint8ArraysEqual(
              browserSub.options.applicationServerKey,
              expectedBytes
            );
          } catch {
            subInfo.vapidKeyMatchesServer = false;
          }
        }
        // Fallback when remote VPS worker is older (< v10) and lacks /api/push/diagnostics
        if (!backend.available && keyRes.ok && pubKey) {
          backend.available = true;
          backend.httpStatus = 200;
          backend.pushReady = Boolean(keyJson?.pushReady !== false);
          backend.backendMode = remote ? 'remote-vps' : 'cloud-vps';
          backend.vapid = {
            ...backend.vapid,
            configured: true,
            source: 'legacy-worker',
            publicKeyPreview: pubKey.length > 20 ? `${pubKey.slice(0, 12)}...${pubKey.slice(-8)}` : pubKey,
            publicKeyLength: pubKey.length,
          };
          backend.subscriptions = {
            total: this.state.subscriptions.length,
            active: this.state.subscriptions.filter((s) => s.active).length,
            inactive: this.state.subscriptions.filter((s) => !s.active).length,
            devices: this.state.subscriptions,
          };
        }
      }

      if (browserSub?.endpoint && backend.subscriptions.devices.length > 0) {
        subInfo.matchedOnServer = await isBrowserEndpointActiveOnServer(
          browserSub.endpoint,
          uid,
          backend.subscriptions.devices
        );
      }
    } catch (err: any) {
      backend.reason = err?.message || 'Gagal menjalankan diagnostik backend.';
    }

    return {
      checkedAtMs: Date.now(),
      userId: uid,
      client: {
        pushSupported: this.state.pushSupported,
        unsupportedReason: this.state.pushSupported ? null : getPushUnsupportedReason(),
        permission,
        isStandalonePwa,
        isInIframe,
        isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
        remoteProfileConfigured: Boolean(remote),
        remoteHostPreview: remote ? `${remote.host}:${remote.agentPort}` : null,
      },
      serviceWorker: swInfo,
      subscription: subInfo,
      backend,
    };
  }

  public async sendTestNotification(
    category: NotificationCategory = 'signal',
    options?: {
      delaySec?: number;
      strictPushOnly?: boolean;
      allowLocalFallback?: boolean;
    }
  ): Promise<PushTestResult> {
    const uid = vpsStreamService.getUserId();
    const delaySec =
      typeof options?.delaySec === 'number' && Number.isFinite(options.delaySec) && options.delaySec > 0
        ? Math.min(60, Math.round(options.delaySec))
        : 0;
    const strictPushOnly = options?.strictPushOnly !== false;
    const allowLocalFallback = options?.allowLocalFallback === true;

    try {
      if (typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission === 'default') {
          const perm = await Notification.requestPermission().catch(() => Notification.permission);
          this.updateState({ permissionState: perm });
        } else {
          this.refreshPermissionState();
        }
      }

      if (
        this.state.pushSupported &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        !this.state.isPushSubscribed
      ) {
        const regRes = await this.enablePushNotifications(false);
        if (!regRes.ok && strictPushOnly) {
          return {
            ok: false,
            category,
            delaySec,
            strictPushOnly,
            error: regRes.error || 'Perangkat belum terdaftar untuk Web Push.',
          };
        }
      }

      const dispatchTestOnce = async () => {
        const r = await this.fetchVpsNotificationEndpoint('/api/notifications/test', {
          method: 'POST',
          body: { userId: uid, category, delaySec, strictPushOnly },
        });
        const json = await r.json().catch(() => ({}));
        return { r, json };
      };

      let { r: res, json: data } = await dispatchTestOnce();
      if (!res.ok || !data?.success) {
        return {
          ok: false,
          category,
          delaySec,
          strictPushOnly,
          error: data?.error || `Server merespons HTTP ${res.status} saat mengirim Web Push uji.`,
        };
      }

      let item = (data.notification || null) as NotificationItem | null;
      let queuedPushCount = Number(data.queuedPushCount || 0);
      let sentPushCount = Number(data.sentPushCount || 0);
      let activeSubscriptions = Number(data.activeSubscriptions ?? queuedPushCount);
      let scheduledForMs = typeof data.scheduledForMs === 'number' ? data.scheduledForMs : null;
      let pushError = typeof data.pushError === 'string' ? data.pushError : null;
      let deliveryDetails: PushDeliveryDetail[] = Array.isArray(data.deliveryDetails)
        ? data.deliveryDetails
        : [];

      // Auto-repair stale/mismatched subscription once for immediate test
      if (
        delaySec === 0 &&
        this.state.pushSupported &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        ((pushError && /400|401|403|404|410|vapid|mismatch|expired|tidak aktif|unsubscribed|unregistered|p256dh/i.test(pushError)) ||
          queuedPushCount === 0)
      ) {
        const repaired = await this.enablePushNotifications(false);
        if (repaired.ok) {
          const retry = await dispatchTestOnce();
          if (retry.r.ok && retry.json?.success) {
            item = (retry.json.notification || item) as NotificationItem | null;
            queuedPushCount = Number(retry.json.queuedPushCount || 0);
            sentPushCount = Number(retry.json.sentPushCount || 0);
            activeSubscriptions = Number(retry.json.activeSubscriptions ?? queuedPushCount);
            scheduledForMs = typeof retry.json.scheduledForMs === 'number' ? retry.json.scheduledForMs : null;
            pushError = typeof retry.json.pushError === 'string' ? retry.json.pushError : null;
            deliveryDetails = Array.isArray(retry.json.deliveryDetails) ? retry.json.deliveryDetails : [];
          }
        }
      }

      let pushReceivedBySw = false;
      let shownInStatusBar = false;

      if (
        delaySec === 0 &&
        item &&
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted'
      ) {
        if (sentPushCount > 0) {
          pushReceivedBySw = await this.waitForPushReceipt(item.id, item.eventId, 7500);
          shownInStatusBar = pushReceivedBySw;
        }
        // Only fall back to local notification if explicitly requested (never mask E2E push test failures!)
        if (!pushReceivedBySw && allowLocalFallback) {
          shownInStatusBar = await this.showStatusBarNotification(item, { force: true });
        }
      }

      await this.refreshAll();
      return {
        ok: true,
        category,
        delaySec,
        strictPushOnly,
        scheduledForMs,
        activeSubscriptions,
        queuedPushCount,
        sentPushCount,
        pushError,
        deliveryDetails,
        shownInStatusBar,
        pushReceivedBySw,
      };
    } catch (err: any) {
      return {
        ok: false,
        category,
        delaySec,
        strictPushOnly,
        error: err?.message || 'Koneksi ke server push terputus.',
      };
    }
  }
}

export const notificationService = new NotificationService();
