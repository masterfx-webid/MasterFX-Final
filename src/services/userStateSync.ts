import { getAuthMemoryToken } from './authService';
import {
  isRunningInHostBridgeIframe,
  subscribeBridgeFlushRequest,
} from './serverBridgeService';

export const USER_STATE_HYDRATED_EVENT = 'masterfx:user-state-hydrated';
export const ACTIVE_NAV_TAB_STORAGE_KEY = 'masterfx_active_nav_tab_v1';

const LAST_SYNCED_USER_KEY = '__mfx_last_synced_uid';
const DEBOUNCE_MS = 950;
const MAX_SINGLE_VALUE_BYTES = 700_000;
const MAX_TOTAL_STATE_BYTES = 1_750_000;

const BLOCKED_KEY_EXACT = new Set<string>([
  'mfx_session',
  'masterfx_social_links',
  'masterfx_ai_catalog_v2',
  'masterfx_prexzy_event_ai_cache_v1',
  'masterfx_tv_working_channels_v3',
  'masterfx_tv_dead_channels_v3',
  'masterfx_last_biquote_usdidr_v1',
  'masterfx_pwa_installed',
  'masterfx_pwa_modal_dismissed',
  'masterfx_push_meta',
  'mfx_bridge_late_sync_reloaded',
  LAST_SYNCED_USER_KEY,
]);

const BLOCKED_KEY_PREFIXES = [
  'masterfx_community_msgs_',
  'masterfx_journal_cache_symbols',
  'market_news_cache_',
  'economic_calendar_events_',
  'mfx_article_image_',
  'biquote_',
  'mfx_host_bridge',
  'masterfx_server_iframe_',
];

// Keys that journalService checks in sessionStorage first before localStorage
const SESSION_MIRROR_KEYS = new Set<string>([
  'masterfx_journal_session',
  'masterfx_journal_auth_v1',
]);

export function isSyncableUserStateKey(rawKey: string): boolean {
  const key = (rawKey || '').trim();
  if (!key || key.length > 120) return false;
  if (BLOCKED_KEY_EXACT.has(key)) return false;
  if (BLOCKED_KEY_PREFIXES.some((p) => key.startsWith(p))) return false;
  return (
    key.startsWith('masterfx_') ||
    key.startsWith('master_scalping_') ||
    key.startsWith('mfx_')
  );
}

function byteLengthUtf8(str: string): number {
  try {
    return new TextEncoder().encode(str).byteLength;
  } catch {
    return str.length;
  }
}

function buildHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'MasterFX',
  };
  const token = getAuthMemoryToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

function applyThemeFromStoredSettings(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  try {
    const raw =
      originalLocalGetItem?.call(window.localStorage, 'masterfx_settings') ??
      window.localStorage.getItem('masterfx_settings');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    const theme = parsed?.theme;
    const root = document.documentElement;
    if (theme === 'dark' || theme === 'black') {
      root.classList.remove('light');
      root.classList.add('dark');
      root.setAttribute('data-theme', theme === 'black' ? 'black' : 'dark');
      root.style.colorScheme = 'dark';
      document.body.style.backgroundColor = theme === 'black' ? '#000000' : '#131722';
      document.body.style.color = '#e5e5e5';
    } else if (theme) {
      root.classList.remove('dark');
      root.classList.add('light');
      root.setAttribute('data-theme', 'light');
      root.style.colorScheme = 'light';
      document.body.style.backgroundColor = '#ffffff';
      document.body.style.color = '#131722';
    }
  } catch {
    // ignore invalid JSON
  }
}

let activeUserId: string | null = null;
let installed = false;
let flushSubInstalled = false;
let suppressCapture = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushInFlight: Promise<void> | null = null;
const dirtySetMap = new Map<string, string>();
const dirtyRemovedSet = new Set<string>();

let originalLocalGetItem: ((key: string) => string | null) | null = null;
let originalLocalSetItem: ((key: string, value: string) => void) | null = null;
let originalLocalRemoveItem: ((key: string) => void) | null = null;
let originalSessionSetItem: ((key: string, value: string) => void) | null = null;
let originalSessionRemoveItem: ((key: string) => void) | null = null;

function collectLocalSyncableState(): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof window === 'undefined') return out;
  let totalBytes = 0;

  try {
    const ls = window.localStorage;
    for (let i = 0; i < ls.length; i += 1) {
      const k = ls.key(i);
      if (!k || !isSyncableUserStateKey(k)) continue;
      const v = originalLocalGetItem ? originalLocalGetItem.call(ls, k) : ls.getItem(k);
      if (typeof v !== 'string') continue;
      const len = byteLengthUtf8(v);
      if (len > MAX_SINGLE_VALUE_BYTES) continue;
      if (totalBytes + len > MAX_TOTAL_STATE_BYTES) continue;
      out[k] = v;
      totalBytes += len;
    }

    // Also include mirrored session keys if present only in sessionStorage
    for (const sk of SESSION_MIRROR_KEYS) {
      if (sk in out) continue;
      const sv = window.sessionStorage.getItem(sk);
      if (typeof sv === 'string') {
        const len = byteLengthUtf8(sv);
        if (len <= MAX_SINGLE_VALUE_BYTES && totalBytes + len <= MAX_TOTAL_STATE_BYTES) {
          out[sk] = sv;
          totalBytes += len;
        }
      }
    }
  } catch {
    // ignore storage errors
  }

  return out;
}

export function clearLocalUserScopedState(): void {
  if (typeof window === 'undefined') return;
  const prevSuppress = suppressCapture;
  suppressCapture = true;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && isSyncableUserStateKey(k)) {
        toRemove.push(k);
      }
    }
    for (const k of toRemove) {
      if (originalLocalRemoveItem) {
        originalLocalRemoveItem.call(window.localStorage, k);
      } else {
        window.localStorage.removeItem(k);
      }
    }
    for (const sk of SESSION_MIRROR_KEYS) {
      if (originalSessionRemoveItem) {
        originalSessionRemoveItem.call(window.sessionStorage, sk);
      } else {
        window.sessionStorage.removeItem(sk);
      }
    }
    if (originalLocalRemoveItem) {
      originalLocalRemoveItem.call(window.localStorage, LAST_SYNCED_USER_KEY);
    } else {
      window.localStorage.removeItem(LAST_SYNCED_USER_KEY);
    }
  } catch {
    // ignore
  } finally {
    suppressCapture = prevSuppress;
  }
}

function scheduleFlush(): void {
  if (!activeUserId) return;
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushDirtyUserState();
  }, DEBOUNCE_MS);
}

export async function flushDirtyUserState(options?: {
  keepalive?: boolean;
  userIdOverride?: string;
}): Promise<void> {
  const targetUserId = options?.userIdOverride || activeUserId;
  if (!targetUserId || typeof window === 'undefined') return;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }

  if (dirtySetMap.size === 0 && dirtyRemovedSet.size === 0) {
    if (flushInFlight) await flushInFlight;
    return;
  }

  const patchObj: Record<string, string> = {};
  for (const [k, v] of dirtySetMap.entries()) {
    patchObj[k] = v;
  }
  const removedList = Array.from(dirtyRemovedSet);
  dirtySetMap.clear();
  dirtyRemovedSet.clear();

  const task = (async () => {
    try {
      const res = await fetch('/api/user/state', {
        method: 'PUT',
        headers: buildHeaders(),
        credentials: 'include',
        keepalive: Boolean(options?.keepalive),
        body: JSON.stringify({
          state: patchObj,
          removedKeys: removedList,
          mode: 'merge',
        }),
      });
      if (!res.ok) {
        // Put back so the next flush retries cleanly (if still same user)
        if (activeUserId === targetUserId && res.status !== 401 && res.status !== 403) {
          for (const [k, v] of Object.entries(patchObj)) {
            if (!dirtySetMap.has(k) && !dirtyRemovedSet.has(k)) {
              dirtySetMap.set(k, v);
            }
          }
          for (const rk of removedList) {
            if (!dirtySetMap.has(rk)) {
              dirtyRemovedSet.add(rk);
            }
          }
        }
      }
    } catch {
      if (activeUserId === targetUserId) {
        for (const [k, v] of Object.entries(patchObj)) {
          if (!dirtySetMap.has(k) && !dirtyRemovedSet.has(k)) {
            dirtySetMap.set(k, v);
          }
        }
        for (const rk of removedList) {
          if (!dirtySetMap.has(rk)) {
            dirtyRemovedSet.add(rk);
          }
        }
      }
    }
  })();

  flushInFlight = task;
  try {
    await task;
  } finally {
    if (flushInFlight === task) flushInFlight = null;
  }
}

function handleVisibilityOrHide(): void {
  if (dirtySetMap.size > 0 || dirtyRemovedSet.size > 0) {
    void flushDirtyUserState({ keepalive: true });
  }
}

function installStorageInterceptor(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  try {
    const lsProto = Object.getPrototypeOf(window.localStorage);
    const ssProto = Object.getPrototypeOf(window.sessionStorage);

    originalLocalGetItem = lsProto.getItem;
    originalLocalSetItem = lsProto.setItem;
    originalLocalRemoveItem = lsProto.removeItem;
    originalSessionSetItem = ssProto.setItem;
    originalSessionRemoveItem = ssProto.removeItem;

    window.localStorage.setItem = function (key: string, value: string): void {
      const strVal = String(value);
      originalLocalSetItem!.call(window.localStorage, key, strVal);
      if (!suppressCapture && activeUserId && isSyncableUserStateKey(key)) {
        if (byteLengthUtf8(strVal) <= MAX_SINGLE_VALUE_BYTES) {
          dirtyRemovedSet.delete(key);
          dirtySetMap.set(key, strVal);
          scheduleFlush();
        }
      }
    };

    window.localStorage.removeItem = function (key: string): void {
      originalLocalRemoveItem!.call(window.localStorage, key);
      if (!suppressCapture && activeUserId && isSyncableUserStateKey(key)) {
        dirtySetMap.delete(key);
        dirtyRemovedSet.add(key);
        scheduleFlush();
      }
    };

    window.sessionStorage.setItem = function (key: string, value: string): void {
      const strVal = String(value);
      originalSessionSetItem!.call(window.sessionStorage, key, strVal);
      if (!suppressCapture && activeUserId && SESSION_MIRROR_KEYS.has(key)) {
        if (byteLengthUtf8(strVal) <= MAX_SINGLE_VALUE_BYTES) {
          dirtyRemovedSet.delete(key);
          dirtySetMap.set(key, strVal);
          scheduleFlush();
        }
      }
    };

    window.sessionStorage.removeItem = function (key: string): void {
      originalSessionRemoveItem!.call(window.sessionStorage, key);
      if (!suppressCapture && activeUserId && SESSION_MIRROR_KEYS.has(key)) {
        dirtySetMap.delete(key);
        dirtyRemovedSet.add(key);
        scheduleFlush();
      }
    };

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        handleVisibilityOrHide();
      }
    });
    window.addEventListener('pagehide', handleVisibilityOrHide);
    window.addEventListener('beforeunload', handleVisibilityOrHide);
  } catch {
    // ignore environments with locked Storage prototypes
  }
}

export async function hydrateUserStateForLogin(userId: string): Promise<{
  hydratedCount: number;
  dbEngine: 'mysql' | 'local-fallback' | null;
}> {
  if (typeof window === 'undefined' || !userId) {
    return { hydratedCount: 0, dbEngine: null };
  }

  installStorageInterceptor();
  if (!flushSubInstalled) {
    flushSubInstalled = true;
    subscribeBridgeFlushRequest(() => {
      handleVisibilityOrHide();
    });
  }
  activeUserId = userId;
  dirtySetMap.clear();
  dirtyRemovedSet.clear();

  let serverState: Record<string, string> = {};
  let serverVersion = 0;
  let dbEngine: 'mysql' | 'local-fallback' | null = null;
  let fetchedOk = false;

  try {
    const res = await fetch('/api/user/state', {
      method: 'GET',
      headers: buildHeaders(),
      credentials: 'include',
      cache: 'no-store',
    });
    if (res.ok) {
      const json = await res.json().catch(() => null);
      const data = json?.data;
      if (data && typeof data === 'object') {
        serverState =
          data.state && typeof data.state === 'object' && !Array.isArray(data.state)
            ? (data.state as Record<string, string>)
            : {};
        serverVersion = Number(data.version || 0) || 0;
        dbEngine = data.dbEngine === 'mysql' ? 'mysql' : 'local-fallback';
        fetchedOk = true;
      }
    }
  } catch {
    // keep local state if offline / transient error
  }

  const prevUid =
    originalLocalGetItem?.call(window.localStorage, LAST_SYNCED_USER_KEY) ??
    window.localStorage.getItem(LAST_SYNCED_USER_KEY);
  const switchingUser = Boolean(prevUid && prevUid !== userId);

  let hydratedCount = 0;

  if (fetchedOk) {
    const serverKeys = Object.keys(serverState);
    if (serverKeys.length > 0 || serverVersion > 0) {
      // Wipe previous user's state on account switch or when server holds authoritative state
      if (switchingUser || serverKeys.length > 0) {
        suppressCapture = true;
        try {
          if (switchingUser) {
            clearLocalUserScopedState();
          }
          // Replace local user-scoped keys with exact cloud snapshot (unless inside a bridged server
          // iframe switching for the same user, where fresh unsaved keys from the previous server take precedence)
          const preserveBridgedKeys = !switchingUser && isRunningInHostBridgeIframe();
          const existingLocalKeys: string[] = [];
          for (let i = 0; i < window.localStorage.length; i += 1) {
            const k = window.localStorage.key(i);
            if (k && isSyncableUserStateKey(k)) existingLocalKeys.push(k);
          }
          if (!preserveBridgedKeys) {
            for (const k of existingLocalKeys) {
              if (!(k in serverState)) {
                if (originalLocalRemoveItem) {
                  originalLocalRemoveItem.call(window.localStorage, k);
                } else {
                  window.localStorage.removeItem(k);
                }
              }
            }
          }
          for (const [k, v] of Object.entries(serverState)) {
            if (!isSyncableUserStateKey(k) || typeof v !== 'string') continue;
            if (originalLocalSetItem) {
              originalLocalSetItem.call(window.localStorage, k, v);
            } else {
              window.localStorage.setItem(k, v);
            }
            if (SESSION_MIRROR_KEYS.has(k)) {
              if (originalSessionSetItem) {
                originalSessionSetItem.call(window.sessionStorage, k, v);
              } else {
                window.sessionStorage.setItem(k, v);
              }
            }
            hydratedCount += 1;
          }
          // Clear stale sessionStorage mirror keys if absent from server snapshot
          for (const sk of SESSION_MIRROR_KEYS) {
            if (!(sk in serverState)) {
              if (originalSessionRemoveItem) {
                originalSessionRemoveItem.call(window.sessionStorage, sk);
              } else {
                window.sessionStorage.removeItem(sk);
              }
            }
          }
        } finally {
          suppressCapture = false;
        }
      }
    } else if (!switchingUser) {
      // First time this user uses cloud sync: back up existing local state immediately to Mantahost MySQL
      const localSnapshot = collectLocalSyncableState();
      if (Object.keys(localSnapshot).length > 0) {
        try {
          await fetch('/api/user/state', {
            method: 'PUT',
            headers: buildHeaders(),
            credentials: 'include',
            body: JSON.stringify({
              state: localSnapshot,
              mode: 'replace',
            }),
          });
          hydratedCount = Object.keys(localSnapshot).length;
        } catch {
          // will retry on next change
        }
      }
    } else {
      // Different user with empty server state: wipe previous user's local data
      clearLocalUserScopedState();
    }
  } else if (switchingUser) {
    clearLocalUserScopedState();
  }

  suppressCapture = true;
  try {
    if (originalLocalSetItem) {
      originalLocalSetItem.call(window.localStorage, LAST_SYNCED_USER_KEY, userId);
    } else {
      window.localStorage.setItem(LAST_SYNCED_USER_KEY, userId);
    }
  } catch {
    // ignore
  } finally {
    suppressCapture = false;
  }

  applyThemeFromStoredSettings();

  try {
    window.dispatchEvent(
      new CustomEvent(USER_STATE_HYDRATED_EVENT, {
        detail: { userId, hydratedCount, dbEngine },
      })
    );
  } catch {
    // ignore
  }

  return { hydratedCount, dbEngine };
}

export async function stopAndFlushUserStateOnLogout(): Promise<void> {
  const uid = activeUserId;
  if (uid) {
    await Promise.race([
      flushDirtyUserState({ keepalive: true, userIdOverride: uid }),
      new Promise<void>((resolve) => setTimeout(resolve, 1800)),
    ]);
  }
  activeUserId = null;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  dirtySetMap.clear();
  dirtyRemovedSet.clear();
  clearLocalUserScopedState();
}

export function getActiveSyncedUserId(): string | null {
  return activeUserId;
}

export function captureCurrentUserStateNow(): void {
  if (!activeUserId) return;
  const snap = collectLocalSyncableState();
  for (const [k, v] of Object.entries(snap)) {
    dirtyRemovedSet.delete(k);
    dirtySetMap.set(k, v);
  }
  scheduleFlush();
}
