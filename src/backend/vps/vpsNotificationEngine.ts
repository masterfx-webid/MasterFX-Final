import crypto from 'node:crypto';
import * as webpush from 'web-push';
import type {
  AutoSignalItem,
  NotificationCategory,
  NotificationItem,
  NotificationPreferences,
  PushSubscriptionPublic,
  PushSubscriptionRecord,
} from '../../types';
import type { VpsStorage } from './vpsStorage';
import type { SignalsChangedEvent } from './vpsSignalEngine';
import type { VpsTradeNotificationEvent } from './vpsAutoTradeEngine';
import type { CommunityMessageNotificationEvent } from '../routes/community';
import type { VpsWsServerMessage } from './vpsProtocol';
import { sanitizeVpsUserId } from './vpsProtocol';
import { handleNews } from '../routes/news';
import { handleEvents } from '../routes/events';
import { getBrokerUnitInfo } from '../../utils/brokerUnitMath';

const RETRY_BACKOFF_MS = [15_000, 60_000, 300_000, 900_000];
const QUEUE_POLL_INTERVAL_MS = 4_000;
const NEWS_POLL_INTERVAL_MS = 3 * 60_000;
const CALENDAR_POLL_INTERVAL_MS = 2 * 60_000;
const SUBSCRIPTION_CLEANUP_INTERVAL_MS = 60 * 60_000;

export interface PushSubscribeInput {
  userId: string;
  subscription: {
    endpoint: string;
    expirationTime?: number | null;
    keys: {
      p256dh: string;
      auth: string;
    };
  };
  deviceName?: string;
  userAgent?: string;
  platform?: string;
}

interface SignalSnapshot {
  status: AutoSignalItem['status'];
  isClosed: boolean;
  tp1HitAtSec?: number | null;
  tp2HitAtSec?: number | null;
  tp3HitAtSec?: number | null;
  slHitAtSec?: number | null;
  beTriggered?: boolean;
  beHitAtSec?: number | null;
  slPrice: number;
  tp1Price: number;
  tp2Price: number;
  tp3Price: number;
}

function isPrivateIpv4Address(ip: string): boolean {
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

function isPrivateHostnameOrIp(hostname: string): boolean {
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
    return isPrivateIpv4Address(h);
  }
  // Apply IPv6 private-range checks only to IPv6 address literals (never DNS hostnames like fcm.googleapis.com)
  if (h.includes(':')) {
    if (h === '::' || h === '::1' || /^(0+:){7}0*[01]$/.test(h)) {
      return true;
    }
    if (h.startsWith('::ffff:')) {
      const mapped = h.slice('::ffff:'.length);
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(mapped)) {
        return isPrivateIpv4Address(mapped);
      }
      const hexMatch = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
      if (hexMatch) {
        const hi = parseInt(hexMatch[1], 16);
        const lo = parseInt(hexMatch[2], 16);
        return isPrivateIpv4Address(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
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

export function validatePushSubscriptionInput(
  input: any
): { ok: true; endpoint: string; keys: { p256dh: string; auth: string }; expirationTime: number | null } | { ok: false; error: string } {
  const sub = input?.subscription || input;
  const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
  const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
  const auth = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

  if (!endpoint || endpoint.length > 2048) {
    return { ok: false, error: 'Push subscription endpoint tidak valid.' };
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(endpoint);
  } catch {
    return { ok: false, error: 'Format URL push endpoint tidak valid.' };
  }

  if (parsedUrl.protocol !== 'https:') {
    return { ok: false, error: 'Push subscription endpoint harus menggunakan HTTPS.' };
  }
  if (isPrivateHostnameOrIp(parsedUrl.hostname)) {
    return { ok: false, error: 'Host push endpoint privat/lokal tidak diizinkan.' };
  }
  if (!p256dh || p256dh.length < 20 || !auth || auth.length < 10) {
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

function formatPriceValue(val: number | undefined | null, decimals = 2): string {
  if (typeof val !== 'number' || !Number.isFinite(val)) return '-';
  return val.toFixed(decimals);
}

function formatJakartaTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString('id-ID', {
      timeZone: 'Asia/Jakarta',
      hour: '2-digit',
      minute: '2-digit',
    }) + ' WIB';
  } catch {
    return new Date(ms).toISOString().slice(11, 16);
  }
}

export class VpsNotificationEngine {
  private readonly storage: VpsStorage;
  private vapidPublicKey = '';
  private vapidPrivateKey = '';
  private vapidSubject = 'mailto:admin@masterfx.web.id';
  private vapidSource: 'env' | 'persisted' | 'generated' | 'unconfigured' = 'unconfigured';
  private vapidError: string | null = null;
  private pushReady = false;
  private started = false;

  private wsBroadcaster: ((userId: string, msg: VpsWsServerMessage) => void) | null = null;
  private pushSender: (
    subscription: webpush.PushSubscription,
    payload: string,
    options: webpush.RequestOptions
  ) => Promise<{ statusCode?: number }> = (sub, payload, opts) =>
    webpush.sendNotification(sub, payload, opts);
  private queueTimer: NodeJS.Timeout | null = null;
  private newsTimer: NodeJS.Timeout | null = null;
  private newsBootTimer: NodeJS.Timeout | null = null;
  private calendarTimer: NodeJS.Timeout | null = null;
  private calendarBootTimer: NodeJS.Timeout | null = null;
  private cleanupTimer: NodeJS.Timeout | null = null;

  private processingQueue = false;
  private queueDrainRequested = false;
  private queueDrainPromise: Promise<void> | null = null;
  private pollingNews = false;
  private pollingCalendar = false;

  // Per-user snapshot of signals to accurately diff new signals & lifecycle hits
  private prevSignalsByUser = new Map<string, Map<string, SignalSnapshot>>();
  private newsSeededThisRun = false;

  private readonly mode: 'remote-vps' | 'cloud-vps';

  constructor(storage: VpsStorage, mode: 'remote-vps' | 'cloud-vps' = 'remote-vps') {
    this.storage = storage;
    this.mode = mode;
    this.initVapid();
    this.seedInitialSignalSnapshots();
  }

  public setWsBroadcaster(fn: (userId: string, msg: VpsWsServerMessage) => void) {
    this.wsBroadcaster = fn;
  }

  public setPushSenderForTest(
    fn: (
      subscription: webpush.PushSubscription,
      payload: string,
      options: webpush.RequestOptions
    ) => Promise<{ statusCode?: number }>
  ) {
    this.pushSender = fn;
  }

  private initVapid() {
    const envPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
    const envPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();
    const envSubject = (process.env.VAPID_SUBJECT || '').trim();
    if (envSubject) {
      this.vapidSubject = envSubject.startsWith('mailto:') || envSubject.startsWith('https:')
        ? envSubject
        : `mailto:${envSubject}`;
    }

    if (envPublic && envPrivate) {
      this.vapidPublicKey = envPublic;
      this.vapidPrivateKey = envPrivate;
      this.vapidSource = 'env';
    } else {
      const storedRaw = this.storage.getMetaValue('vapidKeysEncrypted');
      const stored = this.storage.decryptJson<{ publicKey?: string; privateKey?: string; subject?: string }>(storedRaw);
      if (stored?.publicKey && stored?.privateKey) {
        this.vapidPublicKey = stored.publicKey;
        this.vapidPrivateKey = stored.privateKey;
        this.vapidSource = 'persisted';
        if (!envSubject && stored.subject) {
          this.vapidSubject = stored.subject;
        }
      } else {
        const generated = webpush.generateVAPIDKeys();
        this.vapidPublicKey = generated.publicKey;
        this.vapidPrivateKey = generated.privateKey;
        this.vapidSource = 'generated';
        const encrypted = JSON.stringify(
          this.storage.encryptJson({
            publicKey: this.vapidPublicKey,
            privateKey: this.vapidPrivateKey,
            subject: this.vapidSubject,
            createdAtMs: Date.now(),
          })
        );
        this.storage.setMetaValue('vapidKeysEncrypted', encrypted);
      }
    }

    try {
      webpush.setVapidDetails(this.vapidSubject, this.vapidPublicKey, this.vapidPrivateKey);
      this.pushReady = Boolean(this.vapidPublicKey && this.vapidPrivateKey);
      this.vapidError = null;
    } catch (err: any) {
      const prevErr = String(err?.message || err || 'VAPID key tidak valid');
      console.warn('[VPS-Notif] VAPID key tidak valid, membuat pasangan VAPID baru:', prevErr);
      try {
        const regenerated = webpush.generateVAPIDKeys();
        this.vapidPublicKey = regenerated.publicKey;
        this.vapidPrivateKey = regenerated.privateKey;
        this.vapidSource = 'generated';
        const encrypted = JSON.stringify(
          this.storage.encryptJson({
            publicKey: this.vapidPublicKey,
            privateKey: this.vapidPrivateKey,
            subject: this.vapidSubject,
            createdAtMs: Date.now(),
          })
        );
        this.storage.setMetaValue('vapidKeysEncrypted', encrypted);
        webpush.setVapidDetails(this.vapidSubject, this.vapidPublicKey, this.vapidPrivateKey);
        this.pushReady = true;
        this.vapidError = envPublic || envPrivate ? `VAPID env tidak valid (${prevErr}); fallback ke key otomatis.` : null;
      } catch (regenErr: any) {
        this.pushReady = false;
        this.vapidSource = 'unconfigured';
        this.vapidError = String(regenErr?.message || regenErr || prevErr);
        console.error('[VPS-Notif] Gagal menginisialisasi VAPID details:', this.vapidError);
      }
    }
  }

  private seedInitialSignalSnapshots() {
    for (const uid of this.storage.getUserIds()) {
      const snap = new Map<string, SignalSnapshot>();
      for (const sig of this.storage.getUserSignals(uid)) {
        snap.set(sig.id, this.toSnapshot(sig));
      }
      this.prevSignalsByUser.set(uid, snap);
    }
  }

  private toSnapshot(sig: AutoSignalItem): SignalSnapshot {
    return {
      status: sig.status,
      isClosed: Boolean(sig.isClosed),
      tp1HitAtSec: sig.tp1HitAtSec ?? null,
      tp2HitAtSec: sig.tp2HitAtSec ?? null,
      tp3HitAtSec: sig.tp3HitAtSec ?? null,
      slHitAtSec: sig.slHitAtSec ?? null,
      beTriggered: Boolean(sig.beTriggered),
      beHitAtSec: sig.beHitAtSec ?? null,
      slPrice: sig.slPrice,
      tp1Price: sig.tp1Price,
      tp2Price: sig.tp2Price,
      tp3Price: sig.tp3Price,
    };
  }

  public getPublicVapidKey(): string {
    return this.vapidPublicKey;
  }

  public isPushConfigured(): boolean {
    return this.pushReady;
  }

  public start() {
    if (this.started) return;
    this.started = true;

    // Drain persisted queued push jobs immediately upon boot/restart
    setTimeout(() => {
      if (this.started) void this.processQueue();
    }, 1500);

    this.queueTimer = setInterval(() => {
      void this.processQueue();
    }, QUEUE_POLL_INTERVAL_MS);

    this.calendarBootTimer = setTimeout(() => {
      if (this.started) void this.pollEconomicCalendar();
    }, 6_000);

    this.calendarTimer = setInterval(() => {
      void this.pollEconomicCalendar();
    }, CALENDAR_POLL_INTERVAL_MS);

    this.newsBootTimer = setTimeout(() => {
      if (this.started) void this.pollMarketNews();
    }, 10_000);

    this.newsTimer = setInterval(() => {
      void this.pollMarketNews();
    }, NEWS_POLL_INTERVAL_MS);

    this.cleanupTimer = setInterval(() => {
      this.storage.cleanupInactiveExpiredSubscriptions();
    }, SUBSCRIPTION_CLEANUP_INTERVAL_MS);
  }

  public stop() {
    this.started = false;
    if (this.queueTimer) clearInterval(this.queueTimer);
    if (this.newsTimer) clearInterval(this.newsTimer);
    if (this.newsBootTimer) clearTimeout(this.newsBootTimer);
    if (this.calendarTimer) clearInterval(this.calendarTimer);
    if (this.calendarBootTimer) clearTimeout(this.calendarBootTimer);
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    this.queueTimer = null;
    this.newsTimer = null;
    this.newsBootTimer = null;
    this.calendarTimer = null;
    this.calendarBootTimer = null;
    this.cleanupTimer = null;
  }

  public getEngineStats(userId?: string) {
    const uid = sanitizeVpsUserId(userId);
    const activeSubs = this.storage.getUserPushSubscriptions(uid, true);
    const allLogs = this.storage.getDeliveryLogs(uid, 50);
    const pushLogs = allLogs.filter((l) => l.channel === 'push');
    const lastPushErr = pushLogs.find((l) => l.errorMessage);
    const queue = this.storage.getQueueSummary(uid);
    return {
      pushReady: this.pushReady,
      started: this.started,
      vapidSource: this.vapidSource,
      vapidError: this.vapidError,
      activeSubscriptions: activeSubs.length,
      queuePending: queue.totalPending,
      recentDeliveryCount: allLogs.length,
      lastDeliveryAtMs: allLogs[0]?.timestampMs ?? null,
      lastPushStatus: pushLogs[0]?.status ?? null,
      lastPushError: lastPushErr?.errorMessage ?? null,
    };
  }

  public getDiagnostics(
    userId?: string,
    backendMode: 'cloud-vps' | 'remote-vps' | 'default-vps' = 'cloud-vps'
  ) {
    const uid = sanitizeVpsUserId(userId);
    const allSubs = this.storage.getUserPushSubscriptions(uid, false);
    const activeSubs = allSubs.filter((s) => s.active);
    const inactiveSubs = allSubs.filter((s) => !s.active);
    const publicDevices = allSubs.map((s) => this.storage.toPublicSubscription(s));
    const logs = this.storage.getDeliveryLogs(uid, 80);
    const pushLogs = logs.filter((l) => l.channel === 'push');
    const sentCount = pushLogs.filter((l) => l.status === 'sent').length;
    const retryCount = pushLogs.filter((l) => l.status === 'retry').length;
    const failedCount = pushLogs.filter((l) => l.status === 'failed').length;
    const expiredCount = pushLogs.filter((l) => l.status === 'expired').length;
    const lastPush = pushLogs[0] ?? null;
    const recentErrors = pushLogs
      .filter((l) => l.errorMessage)
      .slice(0, 8)
      .map((l) => ({
        timestampMs: l.timestampMs,
        subscriptionId: l.subscriptionId,
        status: l.status,
        statusCode: l.statusCode,
        attemptCount: l.attemptCount,
        errorMessage: l.errorMessage,
      }));
    const pub = this.vapidPublicKey || '';
    const pubPreview = pub.length > 20 ? `${pub.slice(0, 12)}...${pub.slice(-8)}` : pub;
    return {
      available: true,
      runtime: 'node',
      backendMode,
      dbEngine: this.storage.dbEngine,
      userId: uid,
      started: this.started,
      pushReady: this.pushReady,
      vapid: {
        configured: this.pushReady,
        source: this.vapidSource,
        subject: this.vapidSubject,
        publicKeyPreview: pubPreview,
        publicKeyLength: pub.length,
        hasEnvKeys: Boolean(
          (process.env.VAPID_PUBLIC_KEY || '').trim() &&
            (process.env.VAPID_PRIVATE_KEY || '').trim()
        ),
        error: this.vapidError,
      },
      subscriptions: {
        total: allSubs.length,
        active: activeSubs.length,
        inactive: inactiveSubs.length,
        totalVpsActive:
          this.mode === 'remote-vps'
            ? this.storage.getAllActivePushSubscriptions().length
            : activeSubs.length,
        devices: publicDevices,
      },
      queue: this.storage.getQueueSummary(uid),
      deliveries: {
        recentCount: pushLogs.length,
        sentCount,
        retryCount,
        failedCount,
        expiredCount,
        lastDeliveryAtMs: lastPush?.timestampMs ?? null,
        lastDeliveryStatus: lastPush?.status ?? null,
        lastStatusCode: lastPush?.statusCode ?? null,
        lastError: recentErrors[0]?.errorMessage ?? null,
        recentErrors,
      },
      preferences: this.storage.getNotificationPreferences(uid),
      checkedAtMs: Date.now(),
    };
  }

  public registerPushSubscription(params: PushSubscribeInput): PushSubscriptionPublic {
    const record = this.storage.upsertPushSubscription({
      userId: params.userId,
      subscription: params.subscription,
      deviceName: params.deviceName,
      userAgent: params.userAgent,
      platform: params.platform,
    });
    return this.storage.toPublicSubscription(record);
  }

  public markReadAndBroadcast(userId: string, ids?: string[], all = false): number {
    const uid = sanitizeVpsUserId(userId);
    const unreadCount = this.storage.markNotificationsRead(uid, ids, all);
    if (this.wsBroadcaster) {
      this.wsBroadcaster(uid, {
        type: 'notifications:read',
        userId: uid,
        ids,
        all,
        unreadCount,
      });
    }
    return unreadCount;
  }

  private isPreferenceAllowed(prefs: NotificationPreferences, category: NotificationCategory, subType: string): boolean {
    if (!prefs.enabled) return false;
    switch (category) {
      case 'signal':
        return prefs.signalNewAndStatus;
      case 'news':
        if (subType === 'breaking_news') return prefs.breakingNews;
        return prefs.newsArticles;
      case 'calendar':
        return prefs.economicCalendar;
      case 'community':
        return prefs.communityReplies;
      case 'order': {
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
      }
      default:
        return true;
    }
  }

  private resolveTargetPushSubscriptions(
    uid: string,
    category: NotificationCategory,
    subType: string,
    data: Record<string, any> | undefined,
    force: boolean
  ) {
    const byEndpoint = new Map<string, ReturnType<VpsStorage['getUserPushSubscriptions']>[number]>();
    const addIfAllowed = (targetUid: string) => {
      const targetPrefs = this.storage.getNotificationPreferences(targetUid);
      if (!force && !this.isPreferenceAllowed(targetPrefs, category, subType)) return;
      for (const sub of this.storage.getUserPushSubscriptions(targetUid, true)) {
        if (!sub.endpoint || byEndpoint.has(sub.endpoint)) continue;
        byEndpoint.set(sub.endpoint, sub);
      }
    };

    // 1. Always include primary user's own active subscriptions
    addIfAllowed(uid);

    // 2. For trading / VPS alerts, also route to sibling browser/PWA sessions connected to
    //    the exact same MT account (different localStorage userId UUID on the same phone/account).
    const isAccountScopedAlert =
      (category === 'signal' || category === 'order') &&
      subType !== 'test';
    if (isAccountScopedAlert) {
      const userMt = this.storage.getUserState(uid).mtCredentials;
      const accountNumber = String(data?.accountNumber || userMt?.accountNumber || '').trim();
      const serverName = String(data?.serverName || data?.server || userMt?.serverName || '').trim() || undefined;
      if (accountNumber) {
        for (const sibUid of this.storage.getUserIdsByMtAccount(accountNumber, serverName)) {
          if (sibUid === uid) continue;
          addIfAllowed(sibUid);
        }
      }

      // 3. On a dedicated single-owner remote-vps (never multi-tenant cloud-vps), if the
      //    originating session has zero active push subscriptions (e.g. scanner/auto-trade was
      //    armed from a desktop/browser tab while the Android PWA subscribed under a newer UUID),
      //    deliver to other active push subscriptions on the same private VPS whose preferences allow it.
      if (this.mode === 'remote-vps' && byEndpoint.size === 0) {
        const seenUids = new Set<string>([uid]);
        for (const sub of this.storage.getAllActivePushSubscriptions()) {
          if (seenUids.has(sub.userId)) continue;
          seenUids.add(sub.userId);
          addIfAllowed(sub.userId);
        }
      }
    }

    return Array.from(byEndpoint.values());
  }

  private buildBoundedPushPayload(params: {
    item: NotificationItem;
    tag: string;
    unreadCount: number;
    prefs: ReturnType<VpsStorage['getNotificationPreferences']>;
    subType: string;
  }): string {
    const MAX_UTF8_BYTES = 3200; // Safe margin below RFC 8291 / FCM 4096-byte encrypted limit
    const { item, tag, unreadCount, prefs, subType } = params;
    const rawData = item.data && typeof item.data === 'object' ? item.data : {};

    const compactData: Record<string, any> = {
      notificationId: item.id,
      eventId: item.eventId,
      category: item.category,
      subType: item.subType,
      deepLink: item.deepLink,
      tag,
      unreadCount,
    };
    const safeKeys = [
      'symbol',
      'symbolCode',
      'side',
      'ticket',
      'signalId',
      'accountNumber',
      'room',
      'messageId',
      'articleId',
      'strictPushOnly',
      'sound',
      'vibration',
      'priority',
    ];
    for (const k of safeKeys) {
      const v = rawData[k];
      if (typeof v === 'string') {
        compactData[k] = v.slice(0, 120);
      } else if (typeof v === 'number' || typeof v === 'boolean') {
        compactData[k] = v;
      }
    }

    const basePayload: Record<string, any> = {
      id: item.id,
      eventId: item.eventId,
      category: item.category,
      subType: item.subType,
      title: String(item.title || '').slice(0, 140),
      body: String(item.body || '').slice(0, 480),
      deepLink: String(item.deepLink || '/').slice(0, 300),
      icon: '/pwa-192x192.png',
      badge: '/notification-badge.png',
      tag,
      timestamp: item.timestampMs,
      unreadCount,
      sound: prefs.sound,
      vibration: prefs.vibration,
      priority: prefs.priority,
      requireInteraction:
        prefs.priority === 'high' &&
        (item.category === 'signal' || item.category === 'order' || subType === 'breaking_news'),
      data: compactData,
    };

    let serialized = JSON.stringify(basePayload);
    if (Buffer.byteLength(serialized, 'utf8') <= MAX_UTF8_BYTES) {
      return serialized;
    }

    // Drop optional compactData keys first if multibyte text pushed size over limit
    basePayload.data = {
      notificationId: item.id,
      eventId: item.eventId,
      category: item.category,
      subType: item.subType,
      deepLink: basePayload.deepLink,
      unreadCount,
    };
    serialized = JSON.stringify(basePayload);
    if (Buffer.byteLength(serialized, 'utf8') <= MAX_UTF8_BYTES) {
      return serialized;
    }

    // Truncate body progressively until safely under MAX_UTF8_BYTES
    let bodyStr = String(basePayload.body || '');
    while (bodyStr.length > 40 && Buffer.byteLength(serialized, 'utf8') > MAX_UTF8_BYTES) {
      bodyStr = bodyStr.slice(0, Math.floor(bodyStr.length * 0.75));
      basePayload.body = `${bodyStr.trimEnd()}…`;
      serialized = JSON.stringify(basePayload);
    }
    return serialized;
  }

  public dispatchNotification(params: {
    userId: string;
    eventId: string;
    category: NotificationCategory;
    subType: string;
    title: string;
    body: string;
    deepLink: string;
    data?: Record<string, any>;
    timestampMs?: number;
    tag?: string;
    force?: boolean;
    delayMs?: number;
  }): { inserted: boolean; queuedPushCount: number; item: NotificationItem | null; scheduledForMs: number | null } {
    const uid = sanitizeVpsUserId(params.userId);
    const prefs = this.storage.getNotificationPreferences(uid);
    const primaryAllowed = Boolean(params.force) || this.isPreferenceAllowed(prefs, params.category, params.subType);
    const activeSubs = this.resolveTargetPushSubscriptions(
      uid,
      params.category,
      params.subType,
      params.data,
      Boolean(params.force)
    );

    if (!primaryAllowed && activeSubs.length === 0) {
      return { inserted: false, queuedPushCount: 0, item: null, scheduledForMs: null };
    }

    const initialStatus = activeSubs.length > 0 && this.pushReady ? 'pending' : 'ws_only';

    const resolvedTag = params.tag || `mfx-${params.category}-${params.eventId.slice(0, 48)}`;

    const { inserted, item } = this.storage.insertNotificationIdempotent({
      eventId: params.eventId,
      userId: uid,
      category: params.category,
      subType: params.subType,
      title: params.title,
      body: params.body,
      deepLink: params.deepLink,
      data: {
        ...(params.data || {}),
        tag: resolvedTag,
        sound: prefs.sound,
        vibration: prefs.vibration,
        priority: prefs.priority,
      },
      timestampMs: params.timestampMs,
      deliveryStatus: initialStatus,
    });

    if (!inserted) {
      return { inserted: false, queuedPushCount: 0, item, scheduledForMs: null };
    }

    const unreadCount = this.storage.getUnreadNotificationCount(uid);

    // 1. Real-time WebSocket broadcast while app is open
    if (primaryAllowed && this.wsBroadcaster) {
      this.wsBroadcaster(uid, {
        type: 'notification:new',
        userId: uid,
        notification: item,
        unreadCount,
      });
    }
    this.storage.addDeliveryLog({
      notificationId: item.id,
      eventId: item.eventId,
      userId: uid,
      subscriptionId: null,
      channel: 'ws',
      status: 'sent',
      attemptCount: 1,
      statusCode: 200,
      errorMessage: null,
      timestampMs: Date.now(),
    });

    const safeDelayMs =
      typeof params.delayMs === 'number' && Number.isFinite(params.delayMs) && params.delayMs > 0
        ? Math.min(60_000, Math.floor(params.delayMs))
        : 0;
    const scheduledForMs = safeDelayMs > 0 ? Date.now() + safeDelayMs : null;

    // 2. Web Push delivery queue for background / locked Android PWA
    let queuedPushCount = 0;
    if (this.pushReady && activeSubs.length > 0) {
      const pushPayload = this.buildBoundedPushPayload({
        item,
        tag: resolvedTag,
        unreadCount,
        prefs,
        subType: params.subType,
      });

      for (const sub of activeSubs) {
        this.storage.enqueuePushDelivery({
          notificationId: item.id,
          eventId: item.eventId,
          userId: uid,
          subscriptionId: sub.id,
          payloadJson: pushPayload,
          maxAttempts: 5,
          nextAttemptAtMs: scheduledForMs ?? undefined,
        });
        queuedPushCount += 1;
      }

      if (this.started) {
        if (safeDelayMs > 0) {
          const timer = setTimeout(() => {
            if (this.started) void this.processQueue();
          }, safeDelayMs + 150);
          if (typeof timer.unref === 'function') timer.unref();
        } else {
          void this.processQueue();
        }
      }
    }

    return { inserted: true, queuedPushCount, item, scheduledForMs };
  }

  private getTargetSubscriberUserIds(): string[] {
    const ids = new Set<string>(this.storage.getUserIds());
    for (const pref of this.storage.getAllNotificationPreferences()) {
      ids.add(pref.userId);
    }
    const out: string[] = [];
    for (const uid of ids) {
      const prefs = this.storage.getNotificationPreferences(uid);
      if (prefs.enabled) out.push(uid);
    }
    return out;
  }

  public async processQueue(): Promise<void> {
    if (!this.pushReady) return;
    if (!this.queueDrainPromise && !this.storage.hasPendingQueueItems()) return;
    this.queueDrainRequested = true;
    if (this.queueDrainPromise) {
      return this.queueDrainPromise;
    }

    this.queueDrainPromise = (async () => {
      this.processingQueue = true;
      try {
        while (this.queueDrainRequested) {
          this.queueDrainRequested = false;
          const dueItems = this.storage.getDueQueueItems(Date.now(), 40);
          if (dueItems.length === 0) break;
          if (dueItems.length >= 40) {
            this.queueDrainRequested = true;
          }

          for (const job of dueItems) {
        const sub = this.storage.getSubscriptionById(job.subscriptionId);
        if (!sub || !sub.active) {
          const inactiveMsg = 'Subscription push tidak aktif';
          this.storage.updateQueueItem(job.id, { status: 'expired', lastError: inactiveMsg });
          this.storage.addDeliveryLog({
            notificationId: job.notificationId,
            eventId: job.eventId,
            userId: job.userId,
            subscriptionId: job.subscriptionId,
            channel: 'push',
            status: 'expired',
            attemptCount: job.attempts + 1,
            statusCode: 410,
            errorMessage: inactiveMsg,
            timestampMs: Date.now(),
          });
          this.syncNotificationAggregateStatus(job.userId, job.notificationId, 'expired');
          continue;
        }

        const attempt = job.attempts + 1;
        // Always send with high transport urgency so FCM wakes Android Doze mode
        // immediately for Lock Screen, Spanduk banner, and App Icon Badge updates.
        let urgency: 'high' | 'normal' | 'low' | 'very-low' = 'high';
        try {
          const parsed = JSON.parse(job.payloadJson);
          if (parsed?.urgency === 'low' || parsed?.urgency === 'very-low') {
            urgency = parsed.urgency;
          }
        } catch {
          // keep high
        }

        try {
          const topicHash = job.eventId
            ? crypto.createHash('sha256').update(job.eventId).digest('base64url').slice(0, 24)
            : undefined;
          const sendRes = await this.pushSender(sub.subscription as webpush.PushSubscription, job.payloadJson, {
            TTL: 60 * 60 * 12,
            urgency,
            timeout: 12_000,
            topic: topicHash,
          });
          this.storage.markSubscriptionSuccess(sub.id);
          this.storage.updateQueueItem(job.id, { attempts: attempt, status: 'sent', lastError: null });
          this.storage.updateNotificationDeliveryStatus(job.userId, job.notificationId, 'sent');
          const sentAtMs = Date.now();
          this.storage.addDeliveryLog({
            notificationId: job.notificationId,
            eventId: job.eventId,
            userId: job.userId,
            subscriptionId: sub.id,
            channel: 'push',
            status: 'sent',
            attemptCount: attempt,
            statusCode: sendRes?.statusCode ?? 201,
            errorMessage: null,
            timestampMs: sentAtMs,
          });
          if (sub.userId && sub.userId !== job.userId) {
            this.storage.addDeliveryLog({
              notificationId: job.notificationId,
              eventId: job.eventId,
              userId: sub.userId,
              subscriptionId: sub.id,
              channel: 'push',
              status: 'sent',
              attemptCount: attempt,
              statusCode: sendRes?.statusCode ?? 201,
              errorMessage: null,
              timestampMs: sentAtMs,
            });
          }
        } catch (err: any) {
          const statusCode = Number(err?.statusCode || 0);
          const errMsg = String(err?.body || err?.message || 'Push delivery failed').slice(0, 200);
          const isPermanentInvalid =
            statusCode === 404 ||
            statusCode === 410 ||
            ((statusCode === 400 || statusCode === 401 || statusCode === 403) &&
              /vapid|mismatch|unregistered|invalid|badjwt|notregistered|unauthorized|forbidden/i.test(errMsg));

          console.warn(
            `[VPS Push] Delivery failed uid=${job.userId} sub=${sub.id} code=${statusCode || 'ERR'} permanent=${isPermanentInvalid}: ${errMsg}`
          );

          if (isPermanentInvalid) {
            this.storage.markSubscriptionFailure(sub.id, errMsg, true);
            this.storage.updateQueueItem(job.id, {
              attempts: attempt,
              status: 'expired',
              lastError: errMsg,
            });
            this.storage.addDeliveryLog({
              notificationId: job.notificationId,
              eventId: job.eventId,
              userId: job.userId,
              subscriptionId: sub.id,
              channel: 'push',
              status: 'expired',
              attemptCount: attempt,
              statusCode,
              errorMessage: errMsg,
              timestampMs: Date.now(),
            });
            this.syncNotificationAggregateStatus(job.userId, job.notificationId, 'expired');
            continue;
          }

          this.storage.markSubscriptionFailure(sub.id, errMsg, false);

          if (attempt < job.maxAttempts) {
            let backoff = RETRY_BACKOFF_MS[Math.min(attempt - 1, RETRY_BACKOFF_MS.length - 1)];
            if (statusCode === 429 && err?.headers) {
              const rawRetryAfter = err.headers['retry-after'] || err.headers['Retry-After'];
              const retrySec = Number(rawRetryAfter);
              if (Number.isFinite(retrySec) && retrySec > 0) {
                backoff = Math.min(30 * 60_000, Math.max(backoff, Math.round(retrySec * 1000)));
              }
            }
            this.storage.updateQueueItem(job.id, {
              attempts: attempt,
              status: 'retrying',
              nextAttemptAtMs: Date.now() + backoff,
              lastError: errMsg,
            });
            this.storage.addDeliveryLog({
              notificationId: job.notificationId,
              eventId: job.eventId,
              userId: job.userId,
              subscriptionId: sub.id,
              channel: 'push',
              status: 'retry',
              attemptCount: attempt,
              statusCode: statusCode || null,
              errorMessage: errMsg,
              timestampMs: Date.now(),
            });
          } else {
            this.storage.updateQueueItem(job.id, {
              attempts: attempt,
              status: 'failed',
              lastError: errMsg,
            });
            this.storage.addDeliveryLog({
              notificationId: job.notificationId,
              eventId: job.eventId,
              userId: job.userId,
              subscriptionId: sub.id,
              channel: 'push',
              status: 'failed',
              attemptCount: attempt,
              statusCode: statusCode || null,
              errorMessage: errMsg,
              timestampMs: Date.now(),
            });
            this.syncNotificationAggregateStatus(job.userId, job.notificationId, 'failed');
          }
        }
      }
        }
      } finally {
        this.processingQueue = false;
        this.queueDrainPromise = null;
      }
    })();

    return this.queueDrainPromise;
  }

  private syncNotificationAggregateStatus(userId: string, notificationId: string, fallback: 'failed' | 'expired') {
    const existing = this.storage.getNotifications(userId, { limit: 150 }).find((n) => n.id === notificationId);
    if (!existing || existing.deliveryStatus === 'sent') return;
    this.storage.updateNotificationDeliveryStatus(userId, notificationId, fallback);
  }

  // =========================================================================
  // 1. TRADING SIGNALS
  // =========================================================================
  public handleSignalsChanged(evt: SignalsChangedEvent) {
    const uid = sanitizeVpsUserId(evt.userId);
    let prevMap = this.prevSignalsByUser.get(uid);
    if (!prevMap) {
      prevMap = new Map<string, SignalSnapshot>();
      this.prevSignalsByUser.set(uid, prevMap);
    }

    const currentIds = new Set(evt.signals.map((s) => s.id));
    const nowSec = Math.floor(Date.now() / 1000);

    for (const sig of evt.signals) {
      const prev = prevMap.get(sig.id);
      const unitInfo = getBrokerUnitInfo({
        symbol: sig.symbolCode,
        decimals: sig.decimals,
        referencePrice: sig.entryPrice,
      });
      const dec =
        typeof sig.decimals === 'number' && Number.isFinite(sig.decimals)
          ? sig.decimals
          : sig.symbolCode.includes('JPY')
            ? 3
            : /XAU|BTC|ETH|SOL|BNB|XAG|OIL|US30|NAS|USTEC|US500|DE40/i.test(sig.symbolCode)
              ? 2
              : 5;
      const unitLabel = unitInfo.pipLabel;
      const rrText = sig.rrRatio || '1:2';
      const indText = String(sig.primaryIndicator || sig.indicators?.[0] || 'SIGNAL').toUpperCase();
      const reasons = sig.reasons?.slice(0, 2).join(', ') || indText;
      const deepLink = `/?tab=signals&symbol=${encodeURIComponent(sig.symbolCode)}&signalId=${encodeURIComponent(sig.id)}`;
      const baseData = {
        signalId: sig.id,
        symbolCode: sig.symbolCode,
        timeframe: sig.timeframeLabel,
        side: sig.side,
        entryPrice: sig.entryPrice,
        slPrice: sig.slPrice,
        tp1Price: sig.tp1Price,
        tp2Price: sig.tp2Price,
        tp3Price: sig.tp3Price,
        rr: rrText,
        indicator: indText,
        status: sig.status,
      };

      if (!prev) {
        // Brand new active or recent signal (skip ancient historical closed signals on boot)
        const ageSec = nowSec - (sig.createdAtSec || nowSec);
        if (!sig.isClosed && ageSec <= 86_400) {
          this.dispatchNotification({
            userId: uid,
            eventId: `sig_new_${sig.id}`,
            category: 'signal',
            subType: 'signal_new',
            title: 'MASTERFX — NEW SIGNAL',
            body:
              `${sig.symbolCode} ${sig.timeframeLabel} • ${sig.side} @ ${formatPriceValue(sig.entryPrice, dec)}\n` +
              `SL: ${formatPriceValue(sig.slPrice, dec)} | TP1: ${formatPriceValue(sig.tp1Price, dec)} | TP2: ${formatPriceValue(sig.tp2Price, dec)} | TP3: ${formatPriceValue(sig.tp3Price, dec)}\n` +
              `R:R ${rrText} • ${indText} (${reasons})`,
            deepLink,
            data: baseData,
            timestampMs: (sig.createdAtSec || nowSec) * 1000,
            tag: `mfx-signal-${sig.id}`,
          });
        }
        prevMap.set(sig.id, this.toSnapshot(sig));
        continue;
      }

      // Transition: PENDING -> RUNNING
      if (prev.status === 'PENDING' && sig.status === 'RUNNING') {
        this.dispatchNotification({
          userId: uid,
          eventId: `sig_run_${sig.id}`,
          category: 'signal',
          subType: 'signal_running',
          title: 'MASTERFX — SIGNAL AKTIF',
          body: `${sig.symbolCode} | ${sig.timeframeLabel}\n${sig.side} @ ${formatPriceValue(sig.entryPrice, dec)} telah tereksekusi & berstatus RUNNING.`,
          deepLink,
          data: baseData,
          tag: `mfx-signal-${sig.id}`,
        });
      }

      // TP hits
      if (!prev.tp1HitAtSec && sig.tp1HitAtSec) {
        this.dispatchNotification({
          userId: uid,
          eventId: `sig_tp1_${sig.id}`,
          category: 'signal',
          subType: 'signal_win_tp1',
          title: 'MASTERFX — SIGNAL TP1 WIN',
          body: `${sig.symbolCode} | ${sig.timeframeLabel} (${sig.side})\nTP1 tersentuh @ ${formatPriceValue(sig.tp1Price, dec)} • WIN (+${sig.resultPips ?? 0} ${unitLabel}).`,
          deepLink,
          data: { ...baseData, hit: 'TP1' },
          tag: `mfx-signal-${sig.id}-tp`,
        });
      }
      if (!prev.tp2HitAtSec && sig.tp2HitAtSec) {
        this.dispatchNotification({
          userId: uid,
          eventId: `sig_tp2_${sig.id}`,
          category: 'signal',
          subType: 'signal_win_tp2',
          title: 'MASTERFX — SIGNAL TP2 WIN',
          body: `${sig.symbolCode} | ${sig.timeframeLabel} (${sig.side})\nTP2 tersentuh @ ${formatPriceValue(sig.tp2Price, dec)} • WIN (+${sig.resultPips ?? 0} ${unitLabel}).`,
          deepLink,
          data: { ...baseData, hit: 'TP2' },
          tag: `mfx-signal-${sig.id}-tp`,
        });
      }
      if (!prev.tp3HitAtSec && sig.tp3HitAtSec) {
        this.dispatchNotification({
          userId: uid,
          eventId: `sig_tp3_${sig.id}`,
          category: 'signal',
          subType: 'signal_win_tp3',
          title: 'MASTERFX — SIGNAL TP3 MAX WIN',
          body: `${sig.symbolCode} | ${sig.timeframeLabel} (${sig.side})\nTP3 tersentuh @ ${formatPriceValue(sig.tp3Price, dec)} • Full WIN (+${sig.resultPips ?? 0} ${unitLabel}).`,
          deepLink,
          data: { ...baseData, hit: 'TP3' },
          tag: `mfx-signal-${sig.id}-tp`,
        });
      }

      // Break Even (BE) Armed
      if (!prev.beTriggered && sig.beTriggered && !sig.isClosed) {
        const lockPx = sig.beLockPrice ?? sig.entryPrice;
        this.dispatchNotification({
          userId: uid,
          eventId: `sig_be_armed_${sig.id}`,
          category: 'signal',
          subType: 'signal_be_armed',
          title: 'MASTERFX — BREAK EVEN AKTIF',
          body: `${sig.symbolCode} | ${sig.timeframeLabel} (${sig.side})\nSL digeser ke Break Even @ ${formatPriceValue(lockPx, dec)}${sig.beTriggerRuleLabel ? ` (${sig.beTriggerRuleLabel})` : ''}.`,
          deepLink,
          data: { ...baseData, beLockPrice: lockPx },
          tag: `mfx-signal-${sig.id}-be`,
        });
      }

      // BE Hit / Protected Close
      if (!prev.beHitAtSec && sig.beHitAtSec && sig.closedReason === 'be') {
        const lockPx = sig.beLockPrice ?? sig.entryPrice;
        const pips = sig.resultPips ?? 0;
        const pipsTxt = pips > 0 ? `+${pips} ${unitLabel}` : `${pips} ${unitLabel}`;
        this.dispatchNotification({
          userId: uid,
          eventId: `sig_be_hit_${sig.id}`,
          category: 'signal',
          subType: 'signal_be_hit',
          title: 'MASTERFX — BREAK EVEN (BE)',
          body: `${sig.symbolCode} | ${sig.timeframeLabel} (${sig.side})\nSinyal tertutup aman di Break Even @ ${formatPriceValue(lockPx, dec)} (${pipsTxt}).`,
          deepLink,
          data: { ...baseData, hit: 'BE', beLockPrice: lockPx },
          tag: `mfx-signal-${sig.id}-be`,
        });
      }

      // SL Hit / LOSS
      if (!prev.slHitAtSec && sig.slHitAtSec) {
        this.dispatchNotification({
          userId: uid,
          eventId: `sig_sl_${sig.id}`,
          category: 'signal',
          subType: 'signal_loss',
          title: 'MASTERFX — SIGNAL LOSS (SL)',
          body: `${sig.symbolCode} | ${sig.timeframeLabel} (${sig.side})\nStop Loss tersentuh @ ${formatPriceValue(sig.slPrice, dec)} (${sig.resultPips ?? 0} ${unitLabel}).`,
          deepLink,
          data: { ...baseData, hit: 'SL' },
          tag: `mfx-signal-${sig.id}-sl`,
        });
      }

      // EXPIRED or CANCELLED without TP/SL/BE
      if (!prev.isClosed && sig.isClosed && !sig.slHitAtSec && !sig.tp1HitAtSec && !sig.beHitAtSec && sig.closedReason !== 'be') {
        const closedLabel =
          sig.closedReason === 'opposite_signal'
            ? 'DIBATALKAN (Sinyal Berlawanan)'
            : sig.closedReason === 'basket_tp'
              ? 'DITUTUP (Auto Basket TP)'
              : sig.closedReason === 'news_filter'
                ? 'DITUTUP (Filter News)'
                : sig.closedReason === 'broker_close'
                  ? 'DITUTUP (Broker)'
                  : sig.closedReason === 'manual_close'
                    ? 'DITUTUP (Manual Robot)'
                    : 'EXPIRED';
        this.dispatchNotification({
          userId: uid,
          eventId: `sig_exp_${sig.id}_${sig.closedReason || 'end'}`,
          category: 'signal',
          subType: 'signal_expired',
          title: `MASTERFX — SIGNAL ${closedLabel}`,
          body: `${sig.symbolCode} | ${sig.timeframeLabel} (${sig.side})\nSinyal ditutup (${sig.closedReason || 'expired'}).`,
          deepLink,
          data: baseData,
          tag: `mfx-signal-${sig.id}`,
        });
      }

      // SL/TP modified on active signal
      if (
        !sig.isClosed &&
        (prev.slPrice !== sig.slPrice ||
          prev.tp1Price !== sig.tp1Price ||
          prev.tp2Price !== sig.tp2Price ||
          prev.tp3Price !== sig.tp3Price)
      ) {
        this.dispatchNotification({
          userId: uid,
          eventId: `sig_mod_${sig.id}_${sig.slPrice}_${sig.tp1Price}`,
          category: 'signal',
          subType: 'signal_modified',
          title: 'MASTERFX — PERUBAHAN SINYAL',
          body: `${sig.symbolCode} | ${sig.timeframeLabel} (${sig.side})\nSL baru: ${formatPriceValue(sig.slPrice, dec)} | TP1: ${formatPriceValue(sig.tp1Price, dec)}`,
          deepLink,
          data: baseData,
          tag: `mfx-signal-${sig.id}-mod`,
        });
      }

      prevMap.set(sig.id, this.toSnapshot(sig));
    }

    // Cleanup signals removed from storage snapshot map
    for (const id of prevMap.keys()) {
      if (!currentIds.has(id)) {
        prevMap.delete(id);
      }
    }
  }

  // =========================================================================
  // 2. ORDER & AUTO TRADING (REAL BROKER MT4/MT5 DATA)
  // =========================================================================
  public handleTradeEvent(evt: VpsTradeNotificationEvent) {
    const uid = sanitizeVpsUserId(evt.userId);
    const sym = evt.symbol || 'UNKNOWN';
    const side = evt.side || '';
    const dec = sym.includes('JPY') ? 3 : sym.includes('XAU') ? 2 : 5;
    const accountLine = evt.accountNumber
      ? `Akun: #${evt.accountNumber} (${(evt.platform || 'mt5').toUpperCase()})`
      : '';
    const ticketLine = evt.ticket ? `Ticket: #${evt.ticket}` : '';
    const lotLine = evt.lots ? `Lot: ${evt.lots}` : '';
    const metaFooter = [lotLine, ticketLine, accountLine].filter(Boolean).join(' • ');
    const journalLink = '/?tab=journal';
    const vpsLink = '/?tab=signals&view=vps';

    switch (evt.type) {
      case 'order_opened':
        this.dispatchNotification({
          userId: uid,
          eventId: evt.eventId || `ord_open_${evt.ticket || Date.now()}`,
          category: 'order',
          subType: 'order_opened',
          title: 'MASTERFX — ORDER DIBUKA',
          body:
            `${sym} ${side}\n` +
            `Entry Aktual: ${formatPriceValue(evt.entryPrice, dec)}\n` +
            `SL: ${formatPriceValue(evt.stopLoss, dec)} | TP: ${formatPriceValue(evt.takeProfit, dec)}\n` +
            metaFooter,
          deepLink: journalLink,
          data: evt,
          timestampMs: evt.timestampMs,
        });
        break;

      case 'order_failed':
        this.dispatchNotification({
          userId: uid,
          eventId: evt.eventId || `ord_fail_${sym}_${Math.floor(evt.timestampMs / 30_000)}`,
          category: 'order',
          subType: 'order_failed',
          title: 'MASTERFX — ORDER GAGAL DIEKSEKUSI',
          body:
            `${sym} ${side}\n` +
            `Alasan Broker: ${evt.reason || 'Eksekusi ditolak broker'}\n` +
            metaFooter,
          deepLink: vpsLink,
          data: evt,
          timestampMs: evt.timestampMs,
        });
        break;

      case 'order_sl_tp_modified':
        this.dispatchNotification({
          userId: uid,
          eventId: evt.eventId || `ord_mod_${evt.ticket}_${evt.stopLoss ?? 'n'}_${evt.takeProfit ?? 'n'}`,
          category: 'order',
          subType: 'order_sl_tp_modified',
          title: 'MASTERFX — SL / TP DIUBAH',
          body:
            `${sym} ${side}\n` +
            `SL Baru: ${formatPriceValue(evt.stopLoss, dec)} | TP Baru: ${formatPriceValue(evt.takeProfit, dec)}\n` +
            metaFooter,
          deepLink: journalLink,
          data: evt,
          timestampMs: evt.timestampMs,
        });
        break;

      case 'order_tp_hit':
      case 'order_sl_hit':
      case 'order_closed_manual':
      case 'order_closed_auto': {
        const profitStr =
          typeof evt.profit === 'number'
            ? `${evt.profit >= 0 ? '+' : ''}${evt.profit.toFixed(2)} USD`
            : '-';
        const title =
          evt.type === 'order_tp_hit'
            ? `MASTERFX — ${evt.tpLevel || 'TP'} TERSENTUH`
            : evt.type === 'order_sl_hit'
              ? 'MASTERFX — STOP LOSS TERSENTUH'
              : evt.type === 'order_closed_manual'
                ? 'MASTERFX — ORDER CLOSED (MANUAL)'
                : 'MASTERFX — ORDER CLOSED';
        this.dispatchNotification({
          userId: uid,
          eventId: evt.eventId || `ord_close_${evt.ticket || evt.timestampMs}_${evt.type}`,
          category: 'order',
          subType: evt.type,
          title,
          body:
            `${sym} ${side}\n` +
            `Entry: ${formatPriceValue(evt.entryPrice, dec)}\n` +
            `Exit: ${formatPriceValue(evt.exitPrice, dec)}\n` +
            `Profit: ${profitStr}\n` +
            metaFooter,
          deepLink: journalLink,
          data: evt,
          timestampMs: evt.timestampMs,
        });
        break;
      }

      case 'broker_connected':
        this.dispatchNotification({
          userId: uid,
          eventId: evt.eventId || `brk_conn_${uid}_${Math.floor(evt.timestampMs / 30_000)}`,
          category: 'order',
          subType: 'broker_connected',
          title: 'MASTERFX — BROKER TERHUBUNG',
          body: `Sesi ${accountLine || 'MetaTrader'} tersambung dan siap dipantau 24/7.`,
          deepLink: vpsLink,
          data: evt,
          timestampMs: evt.timestampMs,
        });
        break;

      case 'broker_disconnected':
        this.dispatchNotification({
          userId: uid,
          eventId: evt.eventId || `brk_disc_${uid}_${Math.floor(evt.timestampMs / 60_000)}`,
          category: 'order',
          subType: 'broker_disconnected',
          title: 'MASTERFX — KONEKSI BROKER TERPUTUS',
          body: `Sesi ${accountLine || 'MetaTrader'} terputus (${evt.reason || 'reconnecting'}). VPS sedang menghubungkan ulang.`,
          deepLink: vpsLink,
          data: evt,
          timestampMs: evt.timestampMs,
        });
        break;
    }
  }

  public notifyAutoTradeStateChange(userId: string, enabled: boolean, detail?: string) {
    const uid = sanitizeVpsUserId(userId);
    const now = Date.now();
    this.dispatchNotification({
      userId: uid,
      eventId: `at_state_${uid}_${enabled ? 'on' : 'off'}_${Math.floor(now / 5000)}`,
      category: 'order',
      subType: enabled ? 'autotrade_resumed' : 'autotrade_paused',
      title: enabled ? 'MASTERFX — AUTO TRADING AKTIF' : 'MASTERFX — AUTO TRADING DIJEDA',
      body: enabled
        ? `VPS Auto Trading kembali aktif 24/7. ${detail || ''}`.trim()
        : `VPS Auto Trading dihentikan sementara (Analisis sinyal tetap berjalan). ${detail || ''}`.trim(),
      deepLink: '/?tab=signals&view=vps',
      data: { enabled },
      timestampMs: now,
    });
  }

  // =========================================================================
  // 3. MARKET NEWS (DIRECT BACKEND news.ts)
  // =========================================================================
  public async pollMarketNews(): Promise<void> {
    if (this.pollingNews || !this.started) return;
    this.pollingNews = true;
    try {
      const seenMap: Record<string, number> = this.storage.getSchedulerState('news_seen_v1') || {};
      const firstSeed = Object.keys(seenMap).length === 0 && !this.newsSeededThisRun;
      const nowSec = Math.floor(Date.now() / 1000);
      const targets = ['XAUUSD', 'EURUSD'];
      const collected = new Map<string, { item: any; sym: string }>();

      for (const sym of targets) {
        try {
          const fakeUrl = new URL(`http://127.0.0.1/api/news?symbol=${sym}&limit=20`);
          const fakeReq = new Request(fakeUrl.toString());
          const res = await handleNews(fakeReq, fakeUrl);
          if (!res.ok) continue;
          const json = (await res.json()) as { result?: any[] };
          for (const item of json?.result || []) {
            if (!item?.id) continue;
            if (!collected.has(String(item.id))) {
              collected.set(String(item.id), { item, sym });
            }
          }
        } catch {
          // continue next symbol
        }
      }

      const subscribers = this.getTargetSubscriberUserIds();
      for (const [id, { item, sym }] of collected.entries()) {
        const pubSec = typeof item.published === 'number' ? item.published : nowSec;
        const alreadySeen = Boolean(seenMap[id]);
        seenMap[id] = pubSec;

        // Avoid flooding 30+ stale headlines on very first cold database initialization
        if (firstSeed && nowSec - pubSec > 900) continue;
        if (alreadySeen) continue;

        const headline = String(item.titleId || item.title || '').trim();
        if (!headline) continue;
        const summary = String(item.previewId || item.preview || '').trim().slice(0, 180);
        const isBreaking =
          item.urgency === 1 ||
          /breaking|darurat|fed|fomc|cpi|nfp|trump|gold|emas|xau/i.test(headline) ||
          nowSec - pubSec <= 1200;
        const sentimentLabel =
          item.sentiment === 'bullish'
            ? 'Bullish / Positif'
            : item.sentiment === 'bearish'
              ? 'Bearish / Negatif'
              : 'Netral';
        const deepLink = `/?tab=news&symbol=${encodeURIComponent(sym)}&articleId=${encodeURIComponent(id)}${
          item.storyPath ? `&storyPath=${encodeURIComponent(item.storyPath)}` : ''
        }`;

        for (const uid of subscribers) {
          this.dispatchNotification({
            userId: uid,
            eventId: `news_${id}`,
            category: 'news',
            subType: isBreaking ? 'breaking_news' : 'news_article',
            title: isBreaking ? `MASTERFX — BREAKING NEWS (${sym})` : `MASTERFX — BERITA PASAR (${sym})`,
            body:
              `${headline}\n` +
              (summary && summary !== headline ? `${summary}\n` : '') +
              `Sumber: ${item.source || 'MasterFX News'} • Dampak: ${sentimentLabel} • ${formatJakartaTime(pubSec * 1000)}`,
            deepLink,
            data: {
              articleId: id,
              storyPath: item.storyPath || '',
              symbol: sym,
              source: item.source,
              sentiment: item.sentiment,
              publishedSec: pubSec,
            },
            timestampMs: pubSec * 1000,
          });
        }
      }

      // Prune seenMap entries older than 7 days
      const cutoff = nowSec - 7 * 86_400;
      const prunedSeen: Record<string, number> = {};
      for (const [k, ts] of Object.entries(seenMap)) {
        if (ts >= cutoff) prunedSeen[k] = ts;
      }
      this.storage.setSchedulerState('news_seen_v1', prunedSeen);
      this.newsSeededThisRun = true;
    } finally {
      this.pollingNews = false;
    }
  }

  // =========================================================================
  // 4. ECONOMIC CALENDAR (DIRECT BACKEND events.ts)
  // =========================================================================
  public async pollEconomicCalendar(): Promise<void> {
    if (this.pollingCalendar || !this.started) return;
    this.pollingCalendar = true;
    try {
      const nowMs = Date.now();
      const fromIso = new Date(nowMs - 6 * 3600_000).toISOString();
      const toIso = new Date(nowMs + 26 * 3600_000).toISOString();
      const fakeUrl = new URL(
        `http://127.0.0.1/api/events?from=${encodeURIComponent(fromIso)}&to=${encodeURIComponent(toIso)}&countries=US,EU,GB,JP,AU,CA,CH,NZ,CN`
      );
      const res = await handleEvents(new Request(fakeUrl.toString()), fakeUrl);
      if (!res.ok) return;
      const json = (await res.json()) as { events?: any[]; result?: any[] };
      const events = Array.isArray(json?.events) ? json.events : Array.isArray(json?.result) ? json.result : [];
      if (events.length === 0) return;
      this.evaluateCalendarEvents(events, nowMs);
    } finally {
      this.pollingCalendar = false;
    }
  }

  public evaluateCalendarEvents(events: any[], nowMs = Date.now()) {
    if (!Array.isArray(events) || events.length === 0) return;
    const sentMilestones: Record<string, number> = this.storage.getSchedulerState('cal_milestones_v1') || {};
    const subscribers = this.getTargetSubscriberUserIds();

      for (const ev of events) {
        if (!ev?.id || !ev?.timestamp) continue;
        const evId = String(ev.id);
        const evMs = Number(ev.timestamp) * 1000;
        const diffMin = (evMs - nowMs) / 60_000;
        const impactText = ev.importance >= 1 ? 'HIGH' : ev.importance === 0 ? 'MEDIUM' : 'LOW';
        const deepLink = `/?tab=calendar&eventId=${encodeURIComponent(evId)}`;
        const metricsLine = `Forecast: ${ev.forecast || '-'} | Previous: ${ev.previous || '-'}`;

        const sendReminder = (milestone: '24h' | '1h' | '15m', label: string) => {
          const mKey = `${evId}_${milestone}`;
          if (sentMilestones[mKey]) return;
          sentMilestones[mKey] = nowMs;

          for (const uid of subscribers) {
            this.dispatchNotification({
              userId: uid,
              eventId: `cal_${mKey}`,
              category: 'calendar',
              subType: `calendar_${milestone}`,
              title: 'MASTERFX — ECONOMIC EVENT',
              body:
                `${ev.title} (${ev.currency || ev.country})\n` +
                `Impact: ${impactText}\n` +
                `Event dalam ${label}.\n` +
                metricsLine,
              deepLink,
              data: {
                eventId: evId,
                currency: ev.currency,
                country: ev.country,
                impact: impactText,
                actual: ev.actual,
                forecast: ev.forecast,
                previous: ev.previous,
                milestone,
              },
              timestampMs: nowMs,
            });
          }
        };

        // 24h window: 23h50m .. 24h10m before event
        if (diffMin <= 24 * 60 + 10 && diffMin >= 23 * 60 + 40) {
          sendReminder('24h', '24 jam');
        }
        // 1h window: 55m .. 65m before event
        if (diffMin <= 65 && diffMin >= 50) {
          sendReminder('1h', '1 jam');
        }
        // 15m window: 1m .. 17m before event
        if (diffMin <= 17 && diffMin >= 1) {
          sendReminder('15m', `${Math.max(1, Math.round(diffMin))} menit`);
        }

        // Actual released result (within 6 hours after release)
        const hasActual = ev.actual !== null && ev.actual !== undefined && String(ev.actual).trim() !== '';
        const relKey = `${evId}_rel_${String(ev.actual)}`;
        if (hasActual && diffMin <= 5 && diffMin >= -360 && !sentMilestones[relKey]) {
          sentMilestones[relKey] = nowMs;
          for (const uid of subscribers) {
            this.dispatchNotification({
              userId: uid,
              eventId: `cal_${relKey}`,
              category: 'calendar',
              subType: 'calendar_release',
              title: 'MASTERFX — HASIL DATA EKONOMI',
              body:
                `${ev.title} (${ev.currency || ev.country}) • Impact: ${impactText}\n` +
                `Actual: ${ev.actual} | Forecast: ${ev.forecast || '-'} | Previous: ${ev.previous || '-'}`,
              deepLink,
              data: {
                eventId: evId,
                currency: ev.currency,
                country: ev.country,
                impact: impactText,
                actual: ev.actual,
                forecast: ev.forecast,
                previous: ev.previous,
                milestone: 'release',
              },
              timestampMs: nowMs,
            });
          }
        }
      }

      // Prune milestones older than 4 days
      const cutoff = nowMs - 4 * 86_400_000;
      const cleaned: Record<string, number> = {};
      for (const [k, ts] of Object.entries(sentMilestones)) {
        if (ts >= cutoff) cleaned[k] = ts;
      }
      this.storage.setSchedulerState('cal_milestones_v1', cleaned);
  }

  // =========================================================================
  // 5. COMMUNITY (INTEGRATED WITH routes/community.ts, NO SELF-NOTIFY)
  // =========================================================================
  public handleCommunityEvent(evt: CommunityMessageNotificationEvent) {
    const msg = evt.message;
    if (!msg || !msg.id) return;
    const room = msg.room || 'masterfx-trader-lobby';
    const senderId = String(msg.senderId || '').trim();
    const senderName = String(msg.sender || (msg.isAdmin ? 'Admin' : 'Trader')).trim();
    const text = String(msg.text || '').trim();
    const replyTargetSenderId = evt.repliedMessage?.senderId ? String(evt.repliedMessage.senderId).trim() : '';
    const replyTargetName = String(msg.replyTo?.sender || evt.repliedMessage?.sender || '').trim().toLowerCase();
    const isPublicRoom = !room.startsWith('masterfx-room-');
    const isAnnouncementsRoom = room === 'masterfx-announcements';

    const mentionMatches = Array.from(text.matchAll(/@([a-zA-Z0-9_.-]{2,40})/g)).map((m) =>
      m[1].toLowerCase()
    );

    const recentSenderIds = new Set(
      (evt.recentSenders || []).map((s) => String(s.senderId || '').trim()).filter(Boolean)
    );
    const recentSenderNames = new Set(
      (evt.recentSenders || []).map((s) => String(s.sender || '').trim().toLowerCase()).filter(Boolean)
    );

    const candidateUserIds = new Set<string>(this.storage.getUserIds());
    for (const p of this.storage.getAllNotificationPreferences()) {
      candidateUserIds.add(p.userId);
    }
    for (const sub of this.storage.getAllActivePushSubscriptions()) {
      candidateUserIds.add(sub.userId);
    }
    if (this.storage.getUserPushSubscriptions('default', true).length > 0) {
      candidateUserIds.add('default');
    }

    const subtabParam = isAnnouncementsRoom ? 'announcements' : 'public';
    const threadRootId = typeof (msg as any).threadRootId === 'string' ? String((msg as any).threadRootId).trim() : '';
    const deepLink = `/?tab=messages&subtab=${subtabParam}&room=${encodeURIComponent(room)}&msgId=${encodeURIComponent(msg.id)}${threadRootId ? `&threadRootId=${encodeURIComponent(threadRootId)}` : ''}`;
    const preview = text ? text.slice(0, 140) : msg.imageDataUrl ? '[Mengirim gambar]' : '';

    for (const uid of candidateUserIds) {
      const prefs = this.storage.getNotificationPreferences(uid);
      if (!prefs.enabled || !prefs.communityReplies) continue;

      const userCommId = (prefs.communitySenderId || '').trim();
      const userCommName = (prefs.communityName || '').trim().toLowerCase();

      // CRITICAL: Never notify the sender themselves!
      if (senderId && (uid === senderId || (userCommId && userCommId === senderId))) {
        continue;
      }

      const isDirectReply = Boolean(
        (replyTargetSenderId && (uid === replyTargetSenderId || (userCommId && userCommId === replyTargetSenderId))) ||
          (replyTargetName && userCommName && replyTargetName === userCommName)
      );

      const isMentioned = Boolean(
        (userCommName && mentionMatches.some((m) => userCommName.includes(m) || m === userCommName.replace(/\s+/g, ''))) ||
          mentionMatches.includes(uid.toLowerCase())
      );

      const isRoomParticipant = Boolean(
        (userCommId && recentSenderIds.has(userCommId)) ||
          recentSenderIds.has(uid) ||
          (userCommName && recentSenderNames.has(userCommName))
      );

      if (!isPublicRoom && !isDirectReply && !isMentioned && !isRoomParticipant) {
        continue;
      }

      const isAnnouncementComment = isAnnouncementsRoom && !msg.isAdmin;
      let subType = isAnnouncementComment
        ? 'community_announcement_comment'
        : isAnnouncementsRoom
          ? 'community_announcement'
          : 'community_message';
      let title = isAnnouncementComment
        ? 'MASTERFX — KOMENTAR PENGUMUMAN'
        : isAnnouncementsRoom
          ? 'MASTERFX — PENGUMUMAN ADMIN'
          : msg.isAdmin
            ? 'MASTERFX — PESAN ADMIN'
            : 'MASTERFX — PESAN COMMUNITY';
      let body = `${senderName}: ${preview || (isAnnouncementComment ? 'Komentar baru pada pengumuman.' : isAnnouncementsRoom ? 'Pengumuman baru dari Admin.' : 'Pesan baru di Community.')}`;

      if (isDirectReply) {
        subType = 'community_reply';
        title = isAnnouncementsRoom ? 'MASTERFX — BALASAN PENGUMUMAN' : 'MASTERFX — BALASAN COMMUNITY';
        body = `${senderName} ${isAnnouncementsRoom ? 'membalas di Pengumuman.' : 'membalas pesan Anda.'}\n${preview ? `"${preview}"` : 'Lihat balasan di Community.'}`;
      } else if (isMentioned) {
        subType = 'community_mention';
        title = 'MASTERFX — MENTION COMMUNITY';
        body = `${senderName} menyebut Anda di Community.\n${preview ? `"${preview}"` : 'Buka obrolan Community.'}`;
      } else if (msg.signal) {
        subType = 'community_signal';
        title = `MASTERFX — SIGNAL COMMUNITY (${msg.signal.symbolCode})`;
        body =
          `${senderName} • ${msg.signal.side} ${msg.signal.symbolCode} @ ${msg.signal.entry}\n` +
          `SL: ${msg.signal.sl} | TP: ${msg.signal.tp}` +
          (preview ? `\n${preview}` : '');
      }

      this.dispatchNotification({
        userId: uid,
        eventId: `comm_${msg.id}_${uid}`,
        category: 'community',
        subType,
        title,
        body,
        deepLink,
        data: {
          room,
          messageId: msg.id,
          ...(threadRootId ? { threadRootId } : {}),
          senderId,
          senderName,
          hasSignal: Boolean(msg.signal),
        },
        timestampMs: (msg.createdAt ? Date.parse(msg.createdAt) : 0) || Date.now(),
        tag: `mfx-comm-${msg.id}`,
      });
    }
  }

  public async sendTestNotification(
    userId: string,
    category: NotificationCategory = 'signal',
    options?: { delaySec?: number; strictPushOnly?: boolean }
  ) {
    const uid = sanitizeVpsUserId(userId);
    const allowedCategories: NotificationCategory[] = ['signal', 'order', 'news', 'calendar', 'community'];
    const safeCategory: NotificationCategory = allowedCategories.includes(category) ? category : 'signal';
    const delaySec =
      typeof options?.delaySec === 'number' && Number.isFinite(options.delaySec) && options.delaySec > 0
        ? Math.min(60, Math.round(options.delaySec))
        : 0;
    const strictPushOnly = options?.strictPushOnly !== false;
    const now = Date.now();
    const activeSubs = this.storage.getUserPushSubscriptions(uid, true);

    const templates: Record<NotificationCategory, { subType: string; title: string; body: string; deepLink: string }> = {
      signal: {
        subType: 'signal_new',
        title: delaySec > 0 ? `MASTERFX — TEST PUSH BACKGROUND (${delaySec}s)` : 'MASTERFX — TEST SIGNAL',
        body: 'XAUUSD | M5\nBUY @ 2650.50\nSL: 2645.50\nTP1: 2655.50\nTP2: 2660.50\nTP3: 2665.50',
        deepLink: '/?tab=signals&symbol=XAUUSD',
      },
      order: {
        subType: 'order_closed_auto',
        title: 'MASTERFX — ORDER CLOSED (TEST)',
        body: 'XAUUSD BUY\nEntry: 2650.50\nExit: 2660.50\nProfit: +10.00 USD',
        deepLink: '/?tab=journal',
      },
      news: {
        subType: 'breaking_news',
        title: 'MASTERFX — BREAKING NEWS (TEST)',
        body: 'XAUUSD Menguat Menjelang Rilis Data Inflasi AS\nSumber: MasterFX Market Desk',
        deepLink: '/?tab=news&symbol=XAUUSD',
      },
      calendar: {
        subType: 'calendar_15m',
        title: 'MASTERFX — ECONOMIC EVENT (TEST)',
        body: 'US CPI (USD)\nImpact: HIGH\nEvent dalam 15 menit.',
        deepLink: '/?tab=calendar',
      },
      community: {
        subType: 'community_reply',
        title: 'MASTERFX — COMMUNITY (TEST)',
        body: 'Trader membalas pesan Anda.\nKlik untuk melihat balasan.',
        deepLink: '/?tab=messages&room=diskusi-umum',
      },
    };
    const tpl = templates[safeCategory];
    const result = this.dispatchNotification({
      userId: uid,
      eventId: `test_${safeCategory}_${now}_${crypto.randomBytes(3).toString('hex')}`,
      category: safeCategory,
      subType: tpl.subType,
      title: tpl.title,
      body: tpl.body,
      deepLink: tpl.deepLink,
      data: { isTest: true, strictPushOnly, delaySec },
      timestampMs: now,
      force: true,
      delayMs: delaySec * 1000,
    });
    let sentPushCount = 0;
    let pushError: string | null = null;
    let deliveryDetails: Array<{
      subscriptionId: string | null;
      deviceName: string;
      status: string;
      statusCode: number | null;
      attemptCount: number;
      errorMessage: string | null;
    }> = [];

    if (!this.pushReady) {
      pushError = this.vapidError || 'VAPID Web Push belum terkonfigurasi di server.';
    } else if (activeSubs.length === 0 || result.queuedPushCount === 0) {
      pushError = 'Tidak ada push subscription aktif untuk pengguna ini. Klik Aktifkan Push terlebih dahulu di perangkat Anda.';
    } else if (delaySec === 0) {
      await this.processQueue();
      if (result.item) {
        const subNameMap = new Map(activeSubs.map((s) => [s.id, s.deviceName || 'Perangkat']));
        const logs = this.storage
          .getDeliveryLogs(uid, 120)
          .filter((l) => l.notificationId === result.item!.id && l.channel === 'push');
        sentPushCount = logs.filter((l) => l.status === 'sent').length;
        deliveryDetails = logs.map((l) => ({
          subscriptionId: l.subscriptionId,
          deviceName: (l.subscriptionId && subNameMap.get(l.subscriptionId)) || 'Perangkat',
          status: l.status,
          statusCode: l.statusCode ?? null,
          attemptCount: l.attemptCount,
          errorMessage: l.errorMessage ?? null,
        }));
        const firstErr = logs.find((l) => l.errorMessage);
        if (firstErr?.errorMessage) {
          pushError = firstErr.errorMessage;
        }
      }
    }

    return {
      ...result,
      category: safeCategory,
      delaySec,
      strictPushOnly,
      activeSubscriptions: activeSubs.length,
      sentPushCount,
      pushError,
      deliveryDetails,
    };
  }
}
