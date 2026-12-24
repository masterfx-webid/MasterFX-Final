import { getAuthMemoryToken } from './authService';
import {
  isRunningInHostBridgeIframe,
  subscribeBridgeFlushRequest,
} from './serverBridgeService';
import { idleScheduler } from '../utils/idleScheduler';

export const USER_STATE_HYDRATED_EVENT = 'masterfx:user-state-hydrated';
export const ACTIVE_NAV_TAB_STORAGE_KEY = 'masterfx_active_nav_tab_v1';

const LAST_SYNCED_USER_KEY = '__mfx_last_synced_uid';
const DEBOUNCE_MS = 2_500;
const RETRY_BASE_MS = 4_000;
const RETRY_MAX_MS = 30_000;
const MAX_SINGLE_VALUE_BYTES = 1_000_000;
const MAX_TOTAL_STATE_BYTES = 3_400_000;

// Non-prefix user preference/setting keys that MUST persist per account across devices
const EXACT_ALLOWED_KEYS = new Set<string>([
  'smc_mtf_settings',
  'market_news_lang_pref',
  'market_news_region_pref',
]);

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

// Lower priority = uploaded & preserved FIRST when enforcing total byte budget
function getStateKeyPriority(key: string): number {
  if (
    key === 'smc_mtf_settings' ||
    key === 'masterfx_settings' ||
    key === 'masterfx_app_theme' ||
    key === 'masterfx_user_preferences' ||
    key === 'masterfx_ai_engine_pref_v1' ||
    key === 'masterfx_voice_playback_rate' ||
    key === 'masterfx_symbol_id' ||
    key === 'masterfx_last_symbol_info_v1' ||
    key === 'masterfx_granularity' ||
    key === 'masterfx_active_nav_tab_v1' ||
    key === 'masterfx_trading_mode_v1' ||
    key === 'market_news_lang_pref' ||
    key === 'market_news_region_pref' ||
    key === 'masterfx_calendar_impact_filter_v1' ||
    key === 'mfx_signal_view_settings_v2' ||
    key === 'masterfx_autosignal_indicator_config_v7' ||
    key === 'masterfx_autosignal_indicator_edit_at_v1' ||
    key === 'masterfx_autosignal_sl_tp_config_v7' ||
    key === 'masterfx_autosignal_sl_tp_pair_scope_v1' ||
    key === 'masterfx_autosignal_symbols_v1' ||
    key === 'mfx_mt_autotrade_config_v1' ||
    key === 'mfx_vps_autotrade_profile_v1' ||
    key === 'mfx_vps_saved_profiles_v1' ||
    key === 'mfx_vps_client_config_seq_v1' ||
    key === 'mfx_user_id_v1' ||
    key === 'masterfx_journal_session' ||
    key === 'masterfx_journal_auth_v1' ||
    key === 'masterfx_journal_saved_accounts'
  ) {
    return 0;
  }
  if (
    key.startsWith('masterfx_ai_chat_') ||
    key.startsWith('master_scalping_ai_chat_') ||
    key.startsWith('masterfx_ai_mindmap_') ||
    key === 'masterfx_ai_masterfx_usage_v1' ||
    key === 'mfx_mt_autotrade_records_v1' ||
    key === 'masterfx_backtest_account_v1' ||
    key.startsWith('masterfx_drawing_') ||
    key.startsWith('masterfx_pen_') ||
    key === 'masterfx_custom_swatches_v1' ||
    key === 'masterfx_favorite_drawing_bar_pos_v1' ||
    key === 'masterfx_show_favorite_tools_on_chart_v1' ||
    key === 'masterfx_favorite_drawing_bar_orient_v1' ||
    key === 'masterfx_stay_in_drawing_mode' ||
    key === 'masterfx_tv_active_channel_id' ||
    key === 'masterfx_news_active_day'
  ) {
    return 1;
  }
  if (
    key === 'masterfx_autosignals_cache_v3' ||
    key.startsWith('masterfx_journal_cache_summary') ||
    key.startsWith('masterfx_journal_cache_trades')
  ) {
    return 3;
  }
  return 2;
}

export function isSyncableUserStateKey(rawKey: string): boolean {
  const key = (rawKey || '').trim();
  if (!key || key.length > 120) return false;
  if (BLOCKED_KEY_EXACT.has(key)) return false;
  if (BLOCKED_KEY_PREFIXES.some((p) => key.startsWith(p))) return false;
  if (EXACT_ALLOWED_KEYS.has(key)) return true;
  return (
    key.startsWith('masterfx_') ||
    key.startsWith('master_scalping_') ||
    key.startsWith('mfx_')
  );
}

function byteLengthUtf8(str: string): number {
  if (str.length > MAX_SINGLE_VALUE_BYTES) return str.length;
  // Fast upper-bound skip avoids allocating a TextEncoder buffer for typical strings
  if (str.length * 3 <= MAX_SINGLE_VALUE_BYTES) return str.length;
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
    const savedApp =
      originalLocalGetItem?.call(window.localStorage, 'masterfx_app_theme') ??
      window.localStorage.getItem('masterfx_app_theme');
    let isDark: boolean | null = null;
    if (savedApp === 'dark' || savedApp === 'light') {
      isDark = savedApp === 'dark';
    } else {
      const raw =
        originalLocalGetItem?.call(window.localStorage, 'masterfx_settings') ??
        window.localStorage.getItem('masterfx_settings');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.theme) isDark = parsed.theme === 'dark';
      }
    }
    if (isDark === null) return;
    const root = document.documentElement;
    if (isDark) {
      root.classList.remove('light');
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
      root.style.colorScheme = 'dark';
      document.body.style.backgroundColor = '#131722';
      document.body.style.color = '#e5e5e5';
    } else {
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
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
let flushInFlight: Promise<void> | null = null;
let serverDecryptBlocked = false;
const dirtySetMap = new Map<string, string>();
const dirtyRemovedSet = new Set<string>();

let originalLocalGetItem: ((key: string) => string | null) | null = null;
let originalLocalSetItem: ((key: string, value: string) => void) | null = null;
let originalLocalRemoveItem: ((key: string) => void) | null = null;
let originalSessionGetItem: ((key: string) => string | null) | null = null;
let originalSessionSetItem: ((key: string, value: string) => void) | null = null;
let originalSessionRemoveItem: ((key: string) => void) | null = null;

function rawLocalGet(key: string): string | null {
  return originalLocalGetItem
    ? originalLocalGetItem.call(window.localStorage, key)
    : window.localStorage.getItem(key);
}

function rawLocalSet(key: string, value: string): void {
  const prev = rawLocalGet(key);
  if (prev === value) return;
  if (originalLocalSetItem) {
    originalLocalSetItem.call(window.localStorage, key, value);
  } else {
    window.localStorage.setItem(key, value);
  }
}

function rawLocalRemove(key: string): void {
  if (rawLocalGet(key) === null) return;
  if (originalLocalRemoveItem) {
    originalLocalRemoveItem.call(window.localStorage, key);
  } else {
    window.localStorage.removeItem(key);
  }
}

function rawSessionGet(key: string): string | null {
  return originalSessionGetItem
    ? originalSessionGetItem.call(window.sessionStorage, key)
    : window.sessionStorage.getItem(key);
}

function rawSessionSet(key: string, value: string): void {
  const prev = rawSessionGet(key);
  if (prev === value) return;
  if (originalSessionSetItem) {
    originalSessionSetItem.call(window.sessionStorage, key, value);
  } else {
    window.sessionStorage.setItem(key, value);
  }
}

function rawSessionRemove(key: string): void {
  if (rawSessionGet(key) === null) return;
  if (originalSessionRemoveItem) {
    originalSessionRemoveItem.call(window.sessionStorage, key);
  } else {
    window.sessionStorage.removeItem(key);
  }
}

function collectLocalSyncableState(): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof window === 'undefined') return out;
  const candidates: Array<[string, string]> = [];

  try {
    const ls = window.localStorage;
    for (let i = 0; i < ls.length; i += 1) {
      const k = ls.key(i);
      if (!k || !isSyncableUserStateKey(k)) continue;
      const v = rawLocalGet(k);
      if (typeof v !== 'string') continue;
      candidates.push([k, v]);
    }

    const seenKeys = new Set(candidates.map(([k]) => k));
    // Also include mirrored session keys if present only in sessionStorage
    for (const sk of SESSION_MIRROR_KEYS) {
      if (seenKeys.has(sk)) continue;
      const sv = rawSessionGet(sk);
      if (typeof sv === 'string') {
        candidates.push([sk, sv]);
      }
    }
  } catch {
    // ignore storage errors
  }

  // Sort by priority so critical settings & user histories are NEVER dropped by large caches
  candidates.sort(([a], [b]) => {
    const pa = getStateKeyPriority(a);
    const pb = getStateKeyPriority(b);
    if (pa !== pb) return pa - pb;
    return a.localeCompare(b);
  });

  let totalBytes = 0;
  for (const [k, v] of candidates) {
    const len = byteLengthUtf8(v);
    if (len > MAX_SINGLE_VALUE_BYTES) continue;
    if (totalBytes + len > MAX_TOTAL_STATE_BYTES) continue;
    out[k] = v;
    totalBytes += len;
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
      rawLocalRemove(k);
    }
    for (const sk of SESSION_MIRROR_KEYS) {
      rawSessionRemove(sk);
    }
    // Also clear legacy sessionStorage AI chat entries on logout / account switch
    const legacyAiKeys: string[] = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i);
      if (
        k &&
        (k.startsWith('masterfx_ai_chat_') || k.startsWith('master_scalping_ai_chat_'))
      ) {
        legacyAiKeys.push(k);
      }
    }
    for (const k of legacyAiKeys) {
      rawSessionRemove(k);
    }
    rawLocalRemove(LAST_SYNCED_USER_KEY);
  } catch {
    // ignore
  } finally {
    suppressCapture = prevSuppress;
  }
}

function clearRetryTimer(): void {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function scheduleRetry(): void {
  if (!activeUserId || serverDecryptBlocked) return;
  if (dirtySetMap.size === 0 && dirtyRemovedSet.size === 0) return;
  if (retryTimer) return;
  const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * Math.pow(1.6, Math.min(retryAttempt, 5)));
  retryAttempt += 1;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (dirtySetMap.size > 0 || dirtyRemovedSet.size > 0) {
      void flushDirtyUserState();
    }
  }, delay);
}

function scheduleFlush(delayMs = DEBOUNCE_MS): void {
  if (!activeUserId || serverDecryptBlocked) return;
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (idleScheduler.getIsInteracting()) {
      scheduleFlush(600);
      return;
    }
    void flushDirtyUserState();
  }, delayMs);
}

function buildPriorityPatchPayload(map: Map<string, string>): Record<string, string> {
  const entries = Array.from(map.entries()).sort(([a], [b]) => {
    const pa = getStateKeyPriority(a);
    const pb = getStateKeyPriority(b);
    if (pa !== pb) return pa - pb;
    return a.localeCompare(b);
  });
  const out: Record<string, string> = {};
  let totalBytes = 0;
  for (const [k, v] of entries) {
    const len = byteLengthUtf8(v);
    if (len > MAX_SINGLE_VALUE_BYTES) continue;
    if (totalBytes + len > MAX_TOTAL_STATE_BYTES) continue;
    out[k] = v;
    totalBytes += len;
  }
  return out;
}

export async function flushDirtyUserState(options?: {
  keepalive?: boolean;
  userIdOverride?: string;
}): Promise<void> {
  const targetUserId = options?.userIdOverride || activeUserId;
  if (!targetUserId || serverDecryptBlocked || typeof window === 'undefined') return;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }

  if (dirtySetMap.size === 0 && dirtyRemovedSet.size === 0) {
    if (flushInFlight) await flushInFlight;
    return;
  }

  // Wait for any in-flight flush first so updates strictly apply in order
  if (flushInFlight && !options?.keepalive) {
    await flushInFlight;
    if (dirtySetMap.size === 0 && dirtyRemovedSet.size === 0) return;
  }

  const patchObj = buildPriorityPatchPayload(dirtySetMap);
  const removedList = Array.from(dirtyRemovedSet);
  dirtySetMap.clear();
  dirtyRemovedSet.clear();

  if (Object.keys(patchObj).length === 0 && removedList.length === 0) return;

  const task = (async () => {
    let shouldRetry = false;
    try {
      const payloadJson = JSON.stringify({
        state: patchObj,
        removedKeys: removedList,
        mode: 'merge',
      });
      const res = await fetch('/api/user/state', {
        method: 'PUT',
        headers: buildHeaders(),
        credentials: 'include',
        // Browser keepalive rejects payloads > 64KB, so only enable keepalive when payload is small
        keepalive: Boolean(options?.keepalive) && byteLengthUtf8(payloadJson) < 60_000,
        body: payloadJson,
      });
      if (res.ok) {
        retryAttempt = 0;
        clearRetryTimer();
      } else if (res.status === 409) {
        serverDecryptBlocked = true;
      } else if (res.status !== 401 && res.status !== 403) {
        shouldRetry = true;
      }
    } catch {
      shouldRetry = true;
    }

    if (shouldRetry && activeUserId === targetUserId) {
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
      scheduleRetry();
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

function handleOnlineResume(): void {
  if (dirtySetMap.size > 0 || dirtyRemovedSet.size > 0) {
    retryAttempt = 0;
    clearRetryTimer();
    void flushDirtyUserState();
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
    originalSessionGetItem = ssProto.getItem;
    originalSessionSetItem = ssProto.setItem;
    originalSessionRemoveItem = ssProto.removeItem;

    window.localStorage.setItem = function (key: string, value: string): void {
      const strVal = String(value);
      const prevVal =
        !suppressCapture && activeUserId && isSyncableUserStateKey(key)
          ? rawLocalGet(key)
          : undefined;
      originalLocalSetItem!.call(window.localStorage, key, strVal);
      if (
        !suppressCapture &&
        activeUserId &&
        isSyncableUserStateKey(key) &&
        prevVal !== strVal
      ) {
        if (byteLengthUtf8(strVal) <= MAX_SINGLE_VALUE_BYTES) {
          dirtyRemovedSet.delete(key);
          dirtySetMap.set(key, strVal);
          scheduleFlush();
        }
      }
    };

    window.localStorage.removeItem = function (key: string): void {
      const existed =
        !suppressCapture && activeUserId && isSyncableUserStateKey(key)
          ? rawLocalGet(key) !== null
          : false;
      originalLocalRemoveItem!.call(window.localStorage, key);
      if (
        !suppressCapture &&
        activeUserId &&
        isSyncableUserStateKey(key) &&
        existed
      ) {
        dirtySetMap.delete(key);
        dirtyRemovedSet.add(key);
        scheduleFlush();
      }
    };

    window.sessionStorage.setItem = function (key: string, value: string): void {
      const strVal = String(value);
      const prevVal =
        !suppressCapture && activeUserId && SESSION_MIRROR_KEYS.has(key)
          ? rawSessionGet(key)
          : undefined;
      originalSessionSetItem!.call(window.sessionStorage, key, strVal);
      if (
        !suppressCapture &&
        activeUserId &&
        SESSION_MIRROR_KEYS.has(key) &&
        prevVal !== strVal
      ) {
        if (byteLengthUtf8(strVal) <= MAX_SINGLE_VALUE_BYTES) {
          dirtyRemovedSet.delete(key);
          dirtySetMap.set(key, strVal);
          scheduleFlush();
        }
      }
    };

    window.sessionStorage.removeItem = function (key: string): void {
      const existed =
        !suppressCapture && activeUserId && SESSION_MIRROR_KEYS.has(key)
          ? rawSessionGet(key) !== null
          : false;
      originalSessionRemoveItem!.call(window.sessionStorage, key);
      if (
        !suppressCapture &&
        activeUserId &&
        SESSION_MIRROR_KEYS.has(key) &&
        existed
      ) {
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
    window.addEventListener('online', handleOnlineResume);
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
  serverDecryptBlocked = false;
  retryAttempt = 0;
  clearRetryTimer();
  dirtySetMap.clear();
  dirtyRemovedSet.clear();

  let serverState: Record<string, string> = {};
  let serverVersion = 0;
  let serverDecryptError = false;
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
        serverDecryptError = Boolean(data.decryptError);
        dbEngine = data.dbEngine === 'mysql' ? 'mysql' : 'local-fallback';
        fetchedOk = true;
      }
    }
  } catch {
    // keep local state if offline / transient error
  }

  const prevUid = rawLocalGet(LAST_SYNCED_USER_KEY);
  const switchingUser = Boolean(prevUid && prevUid !== userId);
  const isFreshDevice = !prevUid;

  let hydratedCount = 0;

  if (serverDecryptError) {
    // Do NOT destroy local or server state if server key mismatch happened
    serverDecryptBlocked = true;
  } else if (fetchedOk) {
    const serverKeys = Object.keys(serverState);
    if (serverKeys.length > 0 || serverVersion > 0) {
      const localOnlyToUpload: Record<string, string> = {};

      suppressCapture = true;
      try {
        if (switchingUser) {
          clearLocalUserScopedState();
        }

        const existingLocalSnapshot = !switchingUser ? collectLocalSyncableState() : {};
        const preserveMissingLocalKeys =
          !switchingUser && (isRunningInHostBridgeIframe() || !isFreshDevice);

        // Only wipe missing local keys on account switch or true fresh-device hydration
        if (!preserveMissingLocalKeys) {
          for (const k of Object.keys(existingLocalSnapshot)) {
            if (!(k in serverState)) {
              rawLocalRemove(k);
            }
          }
        } else {
          // Back up any local-only keys that were previously unsynced (e.g. smc_mtf_settings,
          // market_news_lang_pref, masterfx_ai_chat_*, or offline changes) into the DB
          for (const [k, v] of Object.entries(existingLocalSnapshot)) {
            if (!(k in serverState) && isSyncableUserStateKey(k)) {
              localOnlyToUpload[k] = v;
            }
          }
        }

        // Apply exact cloud snapshot for keys present on server
        for (const [k, v] of Object.entries(serverState)) {
          if (!isSyncableUserStateKey(k) || typeof v !== 'string') continue;
          rawLocalSet(k, v);
          if (SESSION_MIRROR_KEYS.has(k)) {
            rawSessionSet(k, v);
          }
          hydratedCount += 1;
        }

        // Clear stale sessionStorage mirror keys if absent from server snapshot (when not preserving)
        if (!preserveMissingLocalKeys) {
          for (const sk of SESSION_MIRROR_KEYS) {
            if (!(sk in serverState)) {
              rawSessionRemove(sk);
            }
          }
        }
      } finally {
        suppressCapture = false;
      }

      // Migrate/backup previously unsynced same-user local keys up to the database immediately
      const uploadEntries = Object.entries(localOnlyToUpload);
      if (uploadEntries.length > 0) {
        for (const [k, v] of uploadEntries) {
          dirtyRemovedSet.delete(k);
          dirtySetMap.set(k, v);
        }
        void flushDirtyUserState();
      }
    } else if (!switchingUser) {
      // First time this user uses cloud sync: back up existing local state immediately to DB
      const localSnapshot = collectLocalSyncableState();
      if (Object.keys(localSnapshot).length > 0) {
        try {
          const uploadRes = await fetch('/api/user/state', {
            method: 'PUT',
            headers: buildHeaders(),
            credentials: 'include',
            body: JSON.stringify({
              state: localSnapshot,
              mode: 'replace',
            }),
          });
          if (uploadRes.ok) {
            hydratedCount = Object.keys(localSnapshot).length;
          } else {
            for (const [k, v] of Object.entries(localSnapshot)) {
              dirtySetMap.set(k, v);
            }
            scheduleRetry();
          }
        } catch {
          for (const [k, v] of Object.entries(localSnapshot)) {
            dirtySetMap.set(k, v);
          }
          scheduleRetry();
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
    rawLocalSet(LAST_SYNCED_USER_KEY, userId);
  } catch {
    // ignore
  } finally {
    suppressCapture = false;
  }

  applyThemeFromStoredSettings();

  try {
    window.dispatchEvent(
      new CustomEvent(USER_STATE_HYDRATED_EVENT, {
        detail: { userId, hydratedCount, dbEngine, switchedUser: switchingUser },
      })
    );
  } catch {
    // ignore
  }

  return { hydratedCount, dbEngine };
}

export async function stopAndFlushUserStateOnLogout(): Promise<void> {
  const uid = activeUserId;
  clearRetryTimer();
  if (uid && !serverDecryptBlocked) {
    await Promise.race([
      flushDirtyUserState({ keepalive: true, userIdOverride: uid }),
      new Promise<void>((resolve) => setTimeout(resolve, 2200)),
    ]);
  }
  activeUserId = null;
  serverDecryptBlocked = false;
  retryAttempt = 0;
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
  if (!activeUserId || serverDecryptBlocked) return;
  const snap = collectLocalSyncableState();
  for (const [k, v] of Object.entries(snap)) {
    dirtyRemovedSet.delete(k);
    dirtySetMap.set(k, v);
  }
  scheduleFlush();
}
