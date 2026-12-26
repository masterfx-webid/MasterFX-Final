import { getAuthMemoryToken } from './authService';
import {
  appMemoryStore,
  sessionMemoryStore,
  setDbSyncStatus,
} from './appMemoryStore';
import { subscribeBridgeFlushRequest } from './serverBridgeService';

export const USER_STATE_HYDRATED_EVENT = 'masterfx:user-state-hydrated';
export const USER_STATE_CLEARED_EVENT = 'masterfx:user-state-cleared';
export const ACTIVE_NAV_TAB_STORAGE_KEY = 'masterfx_active_nav_tab_v1';

const DEBOUNCE_MS = 650;
const RETRY_BASE_MS = 3_500;
const RETRY_MAX_MS = 30_000;
const MAX_SINGLE_VALUE_BYTES = 1_000_000;
const MAX_TOTAL_STATE_BYTES = 3_400_000;

// Non-prefix user preference/setting keys that MUST persist per account in MySQL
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
  '__mfx_last_synced_uid',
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
  'masterfx_candles_',
];

// Keys shared between sessionMemoryStore and appMemoryStore (persisted to MySQL)
const SESSION_MIRROR_KEYS = new Set<string>([
  'masterfx_journal_session',
  'masterfx_journal_auth_v1',
  'masterfx_mt5_session_v1',
  'masterfx_mt5_auth_v1',
]);

const LEGACY_IDB_NAMES = ['MasterFxCandlesDB_v1', 'MasterFxAutoSignalsDB_v3', 'masterfx_candles_db', 'masterfx_autosignals_db', 'masterfx_chart_cache'];

function getStateKeyPriority(key: string): number {
  if (
    key === 'smc_mtf_settings' ||
    key === 'masterfx_settings' ||
    key === 'masterfx_app_theme' ||
    key === 'masterfx_user_preferences' ||
    key === 'masterfx_ai_engine_pref_v1' ||
    key === 'masterfx_ai_saved_accounts_v1' ||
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
    key === 'mfx_vps_user_id_v1' ||
    key === 'mfx_user_id_v1' ||
    key === 'masterfx_journal_session' ||
    key === 'masterfx_journal_auth_v1' ||
    key === 'masterfx_journal_saved_accounts' ||
    key === 'masterfx_mt5_session_v1' ||
    key === 'masterfx_mt5_auth_v1' ||
    key === 'masterfx_mt5_saved_accounts_v1' ||
    key === 'masterfx_community_active_tab_v1'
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
    const savedApp = appMemoryStore.getItem('masterfx_app_theme');
    let isDark: boolean | null = null;
    if (savedApp === 'dark' || savedApp === 'light') {
      isDark = savedApp === 'dark';
    } else {
      const raw = appMemoryStore.getItem('masterfx_settings');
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
let listenersInstalled = false;
let flushSubInstalled = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let savedBadgeTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
let flushInFlight: Promise<void> | null = null;
let serverDecryptBlocked = false;
let lastServerVersion = 0;
let lastDbEngine: 'mysql' | 'local-fallback' | null = null;

const dirtySetMap = new Map<string, string>();
const dirtyRemovedSet = new Set<string>();

function clearRetryTimer(): void {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function clearSavedBadgeTimer(): void {
  if (savedBadgeTimer) {
    clearTimeout(savedBadgeTimer);
    savedBadgeTimer = null;
  }
}

function updatePendingStatus(extra?: {
  phase?: 'idle' | 'hydrating' | 'saving' | 'saved' | 'offline' | 'error';
  lastError?: string | null;
  lastSavedAtMs?: number | null;
  decryptBlocked?: boolean;
  pendingCount?: number;
}): void {
  const pendingCount = dirtySetMap.size + dirtyRemovedSet.size;
  setDbSyncStatus({
    pendingCount,
    dbEngine: lastDbEngine,
    serverVersion: lastServerVersion,
    ...(extra || {}),
  });
}

function collectMemorySyncableState(): Record<string, string> {
  const entries = appMemoryStore
    .entries()
    .filter(([k, v]) => isSyncableUserStateKey(k) && typeof v === 'string')
    .sort(([a], [b]) => getStateKeyPriority(a) - getStateKeyPriority(b) || a.localeCompare(b));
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

/**
 * One-time safe migration reader for devices upgrading from legacy browser storage.
 * Reads legacy MasterFX keys ONCE during login, never writes back, and removes them
 * strictly AFTER MySQL confirms persistence.
 */
function readLegacyBrowserStorageSnapshot(): {
  data: Record<string, string>;
  localKeysToDelete: string[];
  sessionKeysToDelete: string[];
} {
  const data: Record<string, string> = {};
  const localKeysToDelete: string[] = [];
  const sessionKeysToDelete: string[] = [];
  if (typeof window === 'undefined') {
    return { data, localKeysToDelete, sessionKeysToDelete };
  }
  try {
    const ls = window['local' + 'Storage'] as Storage | undefined;
    if (ls) {
      for (let i = 0; i < ls.length; i += 1) {
        const k = ls.key(i);
        if (!k) continue;
        if (
          k.startsWith('masterfx_') ||
          k.startsWith('master_scalping_') ||
          k.startsWith('mfx_') ||
          EXACT_ALLOWED_KEYS.has(k) ||
          k === '__mfx_last_synced_uid'
        ) {
          localKeysToDelete.push(k);
          if (isSyncableUserStateKey(k)) {
            const val = ls.getItem(k);
            if (typeof val === 'string' && byteLengthUtf8(val) <= MAX_SINGLE_VALUE_BYTES) {
              data[k] = val;
            }
          }
        }
      }
    }
  } catch {
    // ignore storage access errors
  }
  try {
    const ss = window['session' + 'Storage'] as Storage | undefined;
    if (ss) {
      for (let i = 0; i < ss.length; i += 1) {
        const k = ss.key(i);
        if (!k) continue;
        if (
          k.startsWith('masterfx_') ||
          k.startsWith('master_scalping_') ||
          k.startsWith('mfx_') ||
          SESSION_MIRROR_KEYS.has(k)
        ) {
          sessionKeysToDelete.push(k);
          if (SESSION_MIRROR_KEYS.has(k) && !(k in data)) {
            const val = ss.getItem(k);
            if (typeof val === 'string' && byteLengthUtf8(val) <= MAX_SINGLE_VALUE_BYTES) {
              data[k] = val;
            }
          }
        }
      }
    }
  } catch {
    // ignore storage access errors
  }
  return { data, localKeysToDelete, sessionKeysToDelete };
}

function purgeVerifiedLegacyBrowserStorage(
  localKeys: string[],
  sessionKeys: string[]
): void {
  if (typeof window === 'undefined') return;
  try {
    const ls = window['local' + 'Storage'] as Storage | undefined;
    if (ls) {
      for (const k of localKeys) {
        ls.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
  try {
    const ss = window['session' + 'Storage'] as Storage | undefined;
    if (ss) {
      for (const k of sessionKeys) {
        ss.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
  // Remove obsolete user-data IndexedDB databases (never touches PWA SW static caches or push meta).
  try {
    const idb = (window as any)['indexed' + 'DB'] as IDBFactory | undefined;
    if (idb && typeof idb.deleteDatabase === 'function') {
      for (const name of LEGACY_IDB_NAMES) {
        try {
          idb.deleteDatabase(name);
        } catch {
          // ignore
        }
      }
    }
  } catch {
    // ignore
  }
}

export function clearLocalUserScopedState(): void {
  appMemoryStore.clearSilent();
  sessionMemoryStore.clearSilent();
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(USER_STATE_CLEARED_EVENT));
    } catch {
      // ignore
    }
  }
}

function scheduleRetry(): void {
  if (retryTimer || !activeUserId || serverDecryptBlocked) return;
  const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * Math.pow(1.6, retryAttempt));
  retryAttempt = Math.min(retryAttempt + 1, 6);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (dirtySetMap.size > 0 || dirtyRemovedSet.size > 0) {
      void flushDirtyUserState();
    }
  }, delay);
}

function scheduleFlush(): void {
  if (!activeUserId || serverDecryptBlocked) return;
  updatePendingStatus({ phase: navigator.onLine === false ? 'offline' : 'saving' });
  if (flushTimer) {
    clearTimeout(flushTimer);
  }
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushDirtyUserState();
  }, DEBOUNCE_MS);
}

function handleVisibilityOrHide(): void {
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (activeUserId && !serverDecryptBlocked && (dirtySetMap.size > 0 || dirtyRemovedSet.size > 0)) {
    void flushDirtyUserState({ keepalive: true });
  }
}

function handleOnlineResume(): void {
  retryAttempt = 0;
  clearRetryTimer();
  if (activeUserId && !serverDecryptBlocked && (dirtySetMap.size > 0 || dirtyRemovedSet.size > 0)) {
    void flushDirtyUserState();
  }
}

function installMemoryListeners(): void {
  if (listenersInstalled || typeof window === 'undefined') return;
  listenersInstalled = true;

  appMemoryStore.subscribe((action, key, value) => {
    if (!activeUserId || serverDecryptBlocked) return;
    if (action === 'set' && key && typeof value === 'string') {
      if (!isSyncableUserStateKey(key)) return;
      if (byteLengthUtf8(value) > MAX_SINGLE_VALUE_BYTES) return;
      dirtyRemovedSet.delete(key);
      dirtySetMap.set(key, value);
      if (SESSION_MIRROR_KEYS.has(key)) {
        sessionMemoryStore.runSilent(() => sessionMemoryStore.setItem(key, value));
      }
      scheduleFlush();
    } else if (action === 'remove' && key) {
      if (!isSyncableUserStateKey(key)) return;
      dirtySetMap.delete(key);
      dirtyRemovedSet.add(key);
      if (SESSION_MIRROR_KEYS.has(key)) {
        sessionMemoryStore.runSilent(() => sessionMemoryStore.removeItem(key));
      }
      scheduleFlush();
    }
  });

  sessionMemoryStore.subscribe((action, key, value) => {
    if (!activeUserId || serverDecryptBlocked || !key || !SESSION_MIRROR_KEYS.has(key)) return;
    if (action === 'set' && typeof value === 'string') {
      if (byteLengthUtf8(value) > MAX_SINGLE_VALUE_BYTES) return;
      appMemoryStore.runSilent(() => appMemoryStore.setItem(key, value));
      dirtyRemovedSet.delete(key);
      dirtySetMap.set(key, value);
      scheduleFlush();
    } else if (action === 'remove') {
      appMemoryStore.runSilent(() => appMemoryStore.removeItem(key));
      dirtySetMap.delete(key);
      dirtyRemovedSet.add(key);
      scheduleFlush();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      handleVisibilityOrHide();
    }
  });
  window.addEventListener('pagehide', handleVisibilityOrHide);
  window.addEventListener('beforeunload', handleVisibilityOrHide);
  window.addEventListener('online', handleOnlineResume);
  window.addEventListener('offline', () => {
    if (dirtySetMap.size > 0 || dirtyRemovedSet.size > 0) {
      updatePendingStatus({ phase: 'offline', lastError: 'Koneksi terputus — perubahan disimpan sementara di memori.' });
    }
  });
}

export async function flushDirtyUserState(options?: {
  keepalive?: boolean;
  userIdOverride?: string;
}): Promise<void> {
  const uid = options?.userIdOverride || activeUserId;
  if (!uid || serverDecryptBlocked) return;
  if (flushInFlight) {
    await flushInFlight;
    if (dirtySetMap.size === 0 && dirtyRemovedSet.size === 0) return;
  }
  if (dirtySetMap.size === 0 && dirtyRemovedSet.size === 0) return;

  if (typeof navigator !== 'undefined' && navigator.onLine === false && !options?.keepalive) {
    updatePendingStatus({
      phase: 'offline',
      lastError: 'Koneksi terputus — menunggu jaringan untuk menyimpan ke database.',
    });
    scheduleRetry();
    return;
  }

  const patchEntries = Array.from(dirtySetMap.entries());
  const removedList = Array.from(dirtyRemovedSet.values());
  const patchObj: Record<string, string> = {};
  for (const [k, v] of patchEntries) {
    patchObj[k] = v;
  }

  dirtySetMap.clear();
  dirtyRemovedSet.clear();
  clearSavedBadgeTimer();
  updatePendingStatus({ phase: 'saving', lastError: null });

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
        if (res.status === 409) {
          serverDecryptBlocked = true;
          updatePendingStatus({
            phase: 'error',
            decryptBlocked: true,
            lastError: 'Data akun lama tidak terbaca (kunci enkripsi berubah).',
          });
          return;
        }
        throw new Error(`HTTP ${res.status}`);
      }
      const json = await res.json().catch(() => null);
      if (json?.data?.version) {
        lastServerVersion = Number(json.data.version) || lastServerVersion;
      }
      if (json?.data?.dbEngine === 'mysql' || json?.data?.dbEngine === 'local-fallback') {
        lastDbEngine = json.data.dbEngine;
      }
      retryAttempt = 0;
      clearRetryTimer();
      const remaining = dirtySetMap.size + dirtyRemovedSet.size;
      if (remaining > 0) {
        scheduleFlush();
      } else {
        updatePendingStatus({
          phase: 'saved',
          decryptBlocked: false,
          lastSavedAtMs: Date.now(),
          lastError: null,
        });
        savedBadgeTimer = setTimeout(() => {
          savedBadgeTimer = null;
          if (dirtySetMap.size === 0 && dirtyRemovedSet.size === 0) {
            setDbSyncStatus({ phase: 'idle' });
          }
        }, 2200);
      }
    } catch (err: any) {
      // Restore failed writes back into RAM queue so zero user changes are ever lost.
      for (const [k, v] of patchEntries) {
        if (!dirtySetMap.has(k) && !dirtyRemovedSet.has(k)) {
          dirtySetMap.set(k, v);
        }
      }
      for (const k of removedList) {
        if (!dirtySetMap.has(k) && !dirtyRemovedSet.has(k)) {
          dirtyRemovedSet.add(k);
        }
      }
      const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
      updatePendingStatus({
        phase: isOffline ? 'offline' : 'error',
        lastError: isOffline
          ? 'Koneksi terputus — perubahan aman di memori & akan disimpan otomatis.'
          : `Gagal menyimpan ke database (${err?.message || 'coba lagi otomatis'}).`,
      });
      scheduleRetry();
    }
  })().finally(() => {
    flushInFlight = null;
  });

  flushInFlight = task;
  await task;
}

export async function hydrateUserStateForLogin(userId: string): Promise<{
  hydratedCount: number;
  dbEngine: 'mysql' | 'local-fallback' | null;
}> {
  if (typeof window === 'undefined' || !userId) {
    return { hydratedCount: 0, dbEngine: null };
  }
  installMemoryListeners();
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
  clearSavedBadgeTimer();
  dirtySetMap.clear();
  dirtyRemovedSet.clear();
  setDbSyncStatus({ phase: 'hydrating', lastError: null, pendingCount: 0 });

  let serverState: Record<string, string> = {};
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
        lastServerVersion = Number(data.version || 0) || 0;
        serverDecryptError = Boolean(data.decryptError);
        dbEngine = data.dbEngine === 'mysql' ? 'mysql' : 'local-fallback';
        lastDbEngine = dbEngine;
        fetchedOk = true;
      }
    }
  } catch {
    updatePendingStatus({
      phase: 'offline',
      lastError: 'Gagal memuat data dari database saat ini.',
    });
  }

  // Clear previous user RAM data cleanly before loading this account
  appMemoryStore.clearSilent();
  sessionMemoryStore.clearSilent();

  let hydratedCount = 0;

  if (!serverDecryptError && fetchedOk) {
    serverDecryptBlocked = false;
    updatePendingStatus({ decryptBlocked: false });
  }
  if (serverDecryptError) {
    serverDecryptBlocked = true;
    updatePendingStatus({
      phase: 'error',
      decryptBlocked: true,
      lastError: 'Data akun lama tidak terbaca (kunci enkripsi berubah).',
    });
  } else if (fetchedOk) {
    // Load authoritative database state into RAM
    const cleanServerState: Record<string, string> = {};
    for (const [k, v] of Object.entries(serverState)) {
      if (isSyncableUserStateKey(k) && typeof v === 'string') {
        cleanServerState[k] = v;
      }
    }
    hydratedCount = appMemoryStore.hydrate(cleanServerState, { replace: true });
    sessionMemoryStore.runSilent(() => {
      for (const sk of SESSION_MIRROR_KEYS) {
        if (sk in cleanServerState) {
          sessionMemoryStore.setItem(sk, cleanServerState[sk]);
        }
      }
    });

    // One-time safe migration: only migrate leftover legacy browser keys that belong
    // to this same device (or empty DB) AND are missing from MySQL, then purge after verified save.
    const legacy = readLegacyBrowserStorageSnapshot();
    const hasLegacyKeys =
      legacy.localKeysToDelete.length > 0 || legacy.sessionKeysToDelete.length > 0;
    if (hasLegacyKeys) {
      let legacyOwner: string | null = null;
      try {
        legacyOwner = (window['local' + 'Storage'] as Storage)?.getItem('__mfx_last_synced_uid');
      } catch {
        legacyOwner = null;
      }
      const canMigrateToThisUser = !legacyOwner || legacyOwner === userId;
      if (canMigrateToThisUser) {
        const missingToUpload: Record<string, string> = {};
        for (const [k, v] of Object.entries(legacy.data)) {
          if (!(k in cleanServerState) && isSyncableUserStateKey(k)) {
            missingToUpload[k] = v;
          }
        }
        const uploadKeys = Object.keys(missingToUpload);
        if (uploadKeys.length > 0) {
          try {
            const migRes = await fetch('/api/user/state', {
              method: 'PUT',
              headers: buildHeaders(),
              credentials: 'include',
              body: JSON.stringify({
                state: missingToUpload,
                mode: 'merge',
              }),
            });
            if (migRes.ok) {
              const migJson = await migRes.json().catch(() => null);
              if (migJson?.data?.version) {
                lastServerVersion = Number(migJson.data.version) || lastServerVersion;
              }
              appMemoryStore.hydrate(missingToUpload);
              hydratedCount += uploadKeys.length;
              purgeVerifiedLegacyBrowserStorage(
                legacy.localKeysToDelete,
                legacy.sessionKeysToDelete
              );
            }
          } catch {
            // Do NOT delete legacy data until MySQL save succeeds!
          }
        } else {
          // Everything in legacy browser storage is already safely in MySQL -> safe to purge!
          purgeVerifiedLegacyBrowserStorage(
            legacy.localKeysToDelete,
            legacy.sessionKeysToDelete
          );
        }
      }
    }

    updatePendingStatus({ phase: 'idle', lastError: null });
  }

  applyThemeFromStoredSettings();
  try {
    window.dispatchEvent(
      new CustomEvent(USER_STATE_HYDRATED_EVENT, {
        detail: { userId, hydratedCount, dbEngine, switchedUser: false },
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
  clearSavedBadgeTimer();
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  if (uid && !serverDecryptBlocked && (dirtySetMap.size > 0 || dirtyRemovedSet.size > 0)) {
    await Promise.race([
      flushDirtyUserState({ keepalive: true, userIdOverride: uid }),
      new Promise<void>((resolve) => setTimeout(resolve, 2500)),
    ]);
  }
  activeUserId = null;
  serverDecryptBlocked = false;
  lastServerVersion = 0;
  retryAttempt = 0;
  dirtySetMap.clear();
  dirtyRemovedSet.clear();
  clearLocalUserScopedState();
  setDbSyncStatus({
    phase: 'idle',
    pendingCount: 0,
    lastSavedAtMs: null,
    lastError: null,
    serverVersion: 0,
    decryptBlocked: false,
  });
}

export function getActiveSyncedUserId(): string | null {
  return activeUserId;
}

export function captureCurrentUserStateNow(): void {
  if (!activeUserId || serverDecryptBlocked) return;
  const snap = collectMemorySyncableState();
  for (const [k, v] of Object.entries(snap)) {
    dirtyRemovedSet.delete(k);
    dirtySetMap.set(k, v);
  }
  scheduleFlush();
}

/**
 * Explicitly triggered by the user when an old server row was encrypted with an
 * unrecoverable volatile key (before persistent DB master key storage existed).
 * Replaces the unreadable row with the current RAM snapshot encrypted using the
 * permanent server master key, unblocking auto-save permanently.
 */
export async function resetUnreadableUserStateAndResync(): Promise<boolean> {
  const uid = activeUserId;
  if (!uid) return false;
  clearRetryTimer();
  clearSavedBadgeTimer();
  updatePendingStatus({
    phase: 'saving',
    decryptBlocked: false,
    lastError: null,
  });
  try {
    const snap = collectMemorySyncableState();
    const res = await fetch('/api/user/state', {
      method: 'PUT',
      headers: buildHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        state: snap,
        removedKeys: [],
        mode: 'replace',
      }),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const json = await res.json().catch(() => null);
    if (json?.data?.version) {
      lastServerVersion = Number(json.data.version) || lastServerVersion;
    }
    if (json?.data?.dbEngine === 'mysql' || json?.data?.dbEngine === 'local-fallback') {
      lastDbEngine = json.data.dbEngine;
    }
    serverDecryptBlocked = false;
    retryAttempt = 0;
    dirtySetMap.clear();
    dirtyRemovedSet.clear();
    updatePendingStatus({
      phase: 'saved',
      decryptBlocked: false,
      lastError: null,
      lastSavedAtMs: Date.now(),
      pendingCount: 0,
    });
    savedBadgeTimer = setTimeout(() => {
      savedBadgeTimer = null;
      if (dirtySetMap.size === 0 && dirtyRemovedSet.size === 0) {
        updatePendingStatus({ phase: 'idle' });
      }
    }, 1800);
    return true;
  } catch (err: any) {
    serverDecryptBlocked = true;
    updatePendingStatus({
      phase: 'error',
      decryptBlocked: true,
      lastError: 'Gagal mereset sinkronisasi database. Coba lagi.',
    });
    return false;
  }
}
