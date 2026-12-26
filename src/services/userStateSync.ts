import { getAuthMemoryToken } from './authService';
import { appMemoryStore, sessionMemoryStore } from './appMemoryStore';
import { migrateLegacyBrowserStorageToPostgres } from './legacyStorageMigration';
import {
  isRunningInHostBridgeIframe,
  subscribeBridgeFlushRequest,
} from './serverBridgeService';

export const USER_STATE_HYDRATED_EVENT = 'masterfx:user-state-hydrated';
export const USER_STATE_SYNC_ERROR_EVENT = 'masterfx:user-state-sync-error';
export const ACTIVE_NAV_TAB_STORAGE_KEY = 'masterfx_active_nav_tab_v1';

const FAST_DEBOUNCE_MS = 180;
const DEBOUNCE_MS = 1_500;
const RETRY_BASE_MS = 400;
const RETRY_MAX_MS = 5_000;
const MAX_SINGLE_VALUE_BYTES = 1_000_000;
const MAX_TOTAL_STATE_BYTES = 3_400_000;

// Non-prefix user preference/setting keys that persist per account in PostgreSQL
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
  'chart_candles_cache_',
];

const SESSION_MIRROR_KEYS = new Set<string>([
  'masterfx_journal_session',
  'masterfx_journal_auth_v1',
]);

function getStateKeyPriority(key: string): number {
  if (
    key === 'smc_mtf_settings' ||
    key === 'masterfx_settings' ||
    key === 'masterfx_chart_settings' ||
    key === 'master_scalping_settings' ||
    key === 'masterfx_app_theme' ||
    key === 'masterfx_user_preferences' ||
    key === 'masterfx_ai_engine_pref_v1' ||
    key === 'masterfx_voice_playback_rate' ||
    key === 'masterfx_symbol_id' ||
    key === 'masterfx_last_symbol_v1' ||
    key === 'masterfx_last_symbol_info_v1' ||
    key === 'master_scalping_symbol_id' ||
    key === 'masterfx_granularity' ||
    key === 'master_scalping_granularity' ||
    key === 'masterfx_active_nav_tab_v1' ||
    key === 'masterfx_news_subtab_v1' ||
    key === 'masterfx_trading_mode_v1' ||
    key === 'market_news_lang_pref' ||
    key === 'market_news_region_pref' ||
    key === 'masterfx_calendar_impact_filter_v1' ||
    key === 'mfx_signal_view_settings_v2' ||
    key === 'mfx_signals_ui_state_v1' ||
    key === 'masterfx_autosignal_indicator_config_v7' ||
    key === 'masterfx_autosignal_indicator_edit_at_v1' ||
    key === 'masterfx_autosignal_sl_tp_config_v7' ||
    key === 'masterfx_autosignal_sl_tp_pips_v1' ||
    key === 'masterfx_autosignal_sl_tp_pair_scope_v1' ||
    key === 'masterfx_autosignal_symbols_v1' ||
    key === 'masterfx_onetap_default_v1' ||
    key === 'masterfx_community_active_tab_v1' ||
    key === 'masterfx_community_signal_states_v1' ||
    key === 'masterfx_community_dismissed_toasts_v1' ||
    key === 'masterfx_dismissed_announcements_v1' ||
    key === 'masterfx_account_subtab_v1' ||
    key === 'masterfx_admin_section_v1' ||
    key === 'masterfx_admin_revenue_days_v1' ||
    key.startsWith('masterfx_community_last_read_v1_') ||
    key.startsWith('masterfx_community_deleted_v2_') ||
    key === 'masterfx_pwa_onboarding_completed' ||
    key === 'masterfx_pwa_launched_once' ||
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
  if (isRunningInHostBridgeIframe()) {
    headers['X-MFX-Bridge'] = '1';
  }
  const token = getAuthMemoryToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

function applyThemeFromStoredSettings(): void {
  if (typeof document === 'undefined') return;
  try {
    const savedAppTheme = appMemoryStore.getItem('masterfx_app_theme');
    let isDark = false;
    if (savedAppTheme === 'dark' || savedAppTheme === 'light') {
      isDark = savedAppTheme === 'dark';
    } else {
      const savedSettings =
        appMemoryStore.getItem('masterfx_settings') ||
        appMemoryStore.getItem('master_scalping_settings');
      if (savedSettings) {
        const parsed = JSON.parse(savedSettings);
        isDark = Boolean(parsed && parsed._version >= 2 && parsed.theme === 'dark');
      }
    }
    const root = document.documentElement;
    if (isDark) {
      root.classList.remove('light');
      root.classList.add('dark');
      root.setAttribute('data-theme', 'dark');
      root.style.colorScheme = 'dark';
    } else {
      root.classList.remove('dark');
      root.classList.add('light');
      root.setAttribute('data-theme', 'light');
      root.style.colorScheme = 'light';
    }
  } catch {
    // ignore theme apply error
  }
}

function emitSyncError(message: string): void {
  // Track silently in memory for automatic background retries; never surface DB banners in UI.
  lastSyncError = message;
}

let activeUserId: string | null = null;
let lastSyncError: string | null = null;
let serverDecryptBlocked = false;
let subscriptionInstalled = false;
let flushSubInstalled = false;
let lifecycleListenersInstalled = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushTimerDelayMs = DEBOUNCE_MS;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let hydrateRetryTimer: ReturnType<typeof setTimeout> | null = null;
let retryAttempt = 0;
let inFlightPromise: Promise<boolean> | null = null;
const dirtySetMap = new Map<string, string>();
const dirtyRemovedSet = new Set<string>();

function clearHydrateRetryTimer(): void {
  if (hydrateRetryTimer) {
    clearTimeout(hydrateRetryTimer);
    hydrateRetryTimer = null;
  }
}

function clearRetryTimer(): void {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function getDesiredFlushDelayMs(): number {
  for (const k of dirtySetMap.keys()) {
    if (getStateKeyPriority(k) <= 1) return FAST_DEBOUNCE_MS;
  }
  for (const k of dirtyRemovedSet.values()) {
    if (getStateKeyPriority(k) <= 1) return FAST_DEBOUNCE_MS;
  }
  return DEBOUNCE_MS;
}

function scheduleFlush(changedKey?: string): void {
  if (!activeUserId || serverDecryptBlocked) return;
  const desiredDelay =
    changedKey && getStateKeyPriority(changedKey) <= 1
      ? FAST_DEBOUNCE_MS
      : getDesiredFlushDelayMs();
  if (flushTimer) {
    // Do not downgrade an urgent pending timer back to the slow debounce window
    if (flushTimerDelayMs <= desiredDelay && desiredDelay > FAST_DEBOUNCE_MS) {
      return;
    }
    clearTimeout(flushTimer);
  }
  flushTimerDelayMs = desiredDelay;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushTimerDelayMs = DEBOUNCE_MS;
    void flushDirtyUserState();
  }, desiredDelay);
}

function scheduleRetry(): void {
  if (!activeUserId || serverDecryptBlocked) return;
  if (retryTimer) return;
  const delay = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * Math.pow(1.6, retryAttempt));
  retryAttempt = Math.min(retryAttempt + 1, 6);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (dirtySetMap.size > 0 || dirtyRemovedSet.size > 0) {
      void flushDirtyUserState();
    }
  }, delay);
}

function installStoreSubscription(): void {
  if (subscriptionInstalled) return;
  subscriptionInstalled = true;

  appMemoryStore.subscribe((event) => {
    if (!activeUserId || serverDecryptBlocked) return;
    if (event.type === 'set') {
      if (!isSyncableUserStateKey(event.key)) return;
      if (byteLengthUtf8(event.value) > MAX_SINGLE_VALUE_BYTES) return;
      dirtyRemovedSet.delete(event.key);
      dirtySetMap.set(event.key, event.value);
      scheduleFlush(event.key);
    } else if (event.type === 'remove') {
      if (!isSyncableUserStateKey(event.key)) return;
      dirtySetMap.delete(event.key);
      dirtyRemovedSet.add(event.key);
      scheduleFlush(event.key);
    } else if (event.type === 'clear') {
      for (const k of event.keys) {
        if (isSyncableUserStateKey(k)) {
          dirtySetMap.delete(k);
          dirtyRemovedSet.add(k);
        }
      }
      scheduleFlush();
    }
  });

  sessionMemoryStore.subscribe((event) => {
    if (!activeUserId || serverDecryptBlocked) return;
    if (event.type === 'set' && SESSION_MIRROR_KEYS.has(event.key)) {
      dirtyRemovedSet.delete(event.key);
      dirtySetMap.set(event.key, event.value);
      scheduleFlush(event.key);
    } else if (event.type === 'remove' && SESSION_MIRROR_KEYS.has(event.key)) {
      dirtySetMap.delete(event.key);
      dirtyRemovedSet.add(event.key);
      scheduleFlush(event.key);
    }
  });

  if (typeof window !== 'undefined' && !lifecycleListenersInstalled) {
    lifecycleListenersInstalled = true;
    const handleVisibilityOrHide = () => {
      if (!activeUserId || (dirtySetMap.size === 0 && dirtyRemovedSet.size === 0)) return;
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      void flushDirtyUserState({ keepalive: true });
    };
    const handleOnline = () => {
      if (activeUserId && (dirtySetMap.size > 0 || dirtyRemovedSet.size > 0)) {
        retryAttempt = 0;
        clearRetryTimer();
        void flushDirtyUserState();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') handleVisibilityOrHide();
      });
    }
    window.addEventListener('pagehide', handleVisibilityOrHide);
    window.addEventListener('beforeunload', handleVisibilityOrHide);
    window.addEventListener('online', handleOnline);
  }
}

export function clearLocalUserScopedState(): void {
  const keysToDelete = appMemoryStore.keys().filter((k) => isSyncableUserStateKey(k));
  for (const k of keysToDelete) {
    appMemoryStore.removeItemSilent(k);
  }
  for (const sk of SESSION_MIRROR_KEYS) {
    sessionMemoryStore.removeItemSilent(sk);
  }
}

function collectCurrentSyncableSnapshot(): Record<string, string> {
  const raw: Array<[string, string, number]> = [];
  for (const [k, v] of appMemoryStore.entries()) {
    if (!isSyncableUserStateKey(k)) continue;
    if (byteLengthUtf8(v) > MAX_SINGLE_VALUE_BYTES) continue;
    raw.push([k, v, getStateKeyPriority(k)]);
  }
  for (const sk of SESSION_MIRROR_KEYS) {
    const sv = sessionMemoryStore.getItem(sk);
    if (typeof sv === 'string' && !appMemoryStore.getItem(sk)) {
      raw.push([sk, sv, getStateKeyPriority(sk)]);
    }
  }
  raw.sort((a, b) => a[2] - b[2]);
  const out: Record<string, string> = {};
  let total = 0;
  for (const [k, v] of raw) {
    const sz = byteLengthUtf8(k) + byteLengthUtf8(v) + 16;
    if (total + sz > MAX_TOTAL_STATE_BYTES) continue;
    out[k] = v;
    total += sz;
  }
  return out;
}

export async function flushDirtyUserState(options?: {
  keepalive?: boolean;
  userIdOverride?: string;
}): Promise<boolean> {
  const uid = options?.userIdOverride || activeUserId;
  if (!uid || serverDecryptBlocked) return false;
  if (dirtySetMap.size === 0 && dirtyRemovedSet.size === 0) return true;

  if (inFlightPromise) {
    await inFlightPromise;
    if (dirtySetMap.size === 0 && dirtyRemovedSet.size === 0) return true;
  }

  const patch: Record<string, string> = {};
  const entries = Array.from(dirtySetMap.entries()).sort(
    (a, b) => getStateKeyPriority(a[0]) - getStateKeyPriority(b[0])
  );
  for (const [k, v] of entries) {
    patch[k] = v;
  }
  const removedKeys = Array.from(dirtyRemovedSet.values());
  dirtySetMap.clear();
  dirtyRemovedSet.clear();

  const task = (async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/user/state/flush', {
        method: 'POST',
        headers: buildHeaders(),
        credentials: 'include',
        keepalive: Boolean(options?.keepalive),
        cache: 'no-store',
        body: JSON.stringify({
          state: patch,
          removedKeys,
          mode: 'merge',
        }),
      });
      if (res.ok) {
        retryAttempt = 0;
        lastSyncError = null;
        return true;
      }
      const errJson = await res.json().catch(() => null);
      const errMsg =
        errJson?.message || `Sinkronisasi tertunda (HTTP ${res.status}).`;
      emitSyncError(errMsg);
      // Restore dirty keys for retry only if still same user
      if (activeUserId === uid) {
        for (const [k, v] of Object.entries(patch)) {
          if (!dirtySetMap.has(k) && !dirtyRemovedSet.has(k)) dirtySetMap.set(k, v);
        }
        for (const rk of removedKeys) {
          if (!dirtySetMap.has(rk)) dirtyRemovedSet.add(rk);
        }
        scheduleRetry();
      }
      return false;
    } catch {
      emitSyncError('Sinkronisasi tertunda sementara.');
      if (activeUserId === uid) {
        for (const [k, v] of Object.entries(patch)) {
          if (!dirtySetMap.has(k) && !dirtyRemovedSet.has(k)) dirtySetMap.set(k, v);
        }
        for (const rk of removedKeys) {
          if (!dirtySetMap.has(rk)) dirtyRemovedSet.add(rk);
        }
        scheduleRetry();
      }
      return false;
    }
  })();

  inFlightPromise = task;
  const ok = await task;
  if (inFlightPromise === task) {
    inFlightPromise = null;
  }
  return ok;
}

export async function hydrateUserStateForLogin(userId: string): Promise<{
  hydratedCount: number;
  dbEngine: 'postgres';
  syncError?: string | null;
}> {
  if (typeof window === 'undefined' || !userId) {
    return { hydratedCount: 0, dbEngine: 'postgres', syncError: null };
  }

  installStoreSubscription();
  if (!flushSubInstalled) {
    flushSubInstalled = true;
    subscribeBridgeFlushRequest(() => {
      if (activeUserId && (dirtySetMap.size > 0 || dirtyRemovedSet.size > 0)) {
        void flushDirtyUserState({ keepalive: true });
      }
    });
  }

  const switchingUser = Boolean(activeUserId && activeUserId !== userId);
  activeUserId = userId;
  serverDecryptBlocked = false;
  lastSyncError = null;
  retryAttempt = 0;
  clearRetryTimer();
  clearHydrateRetryTimer();
  if (switchingUser) {
    dirtySetMap.clear();
    dirtyRemovedSet.clear();
    clearLocalUserScopedState();
  }

  let serverState: Record<string, string> = {};
  let serverDecryptError = false;
  let allowRecoveryWrite = false;
  let fetchedOk = false;
  const retryDelays = [200, 450, 900];

  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const res = await fetch('/api/user/state', {
        method: 'GET',
        headers: buildHeaders(),
        credentials: 'include',
        cache: 'no-store',
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.status === 'success' && json.data && typeof json.data === 'object') {
        serverState =
          json.data.state && typeof json.data.state === 'object' && !Array.isArray(json.data.state)
            ? (json.data.state as Record<string, string>)
            : {};
        serverDecryptError = Boolean(json.data.decryptError);
        allowRecoveryWrite = Boolean(json.data.allowRecoveryWrite);
        fetchedOk = true;
        break;
      }
      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt] ?? 900));
        continue;
      }
      emitSyncError(json?.message || `Sinkronisasi tertunda (HTTP ${res.status}).`);
      break;
    } catch {
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, retryDelays[attempt] ?? 900));
        continue;
      }
      emitSyncError('Sinkronisasi tertunda sementara.');
    }
  }

  let hydratedCount = 0;

  if (serverDecryptError) {
    // Only lock writes if server explicitly reports protected env-encrypted mismatch.
    // Pre-fix v1 envelopes without env secrets allow saving new changes under the persistent DB key.
    serverDecryptBlocked = !allowRecoveryWrite;
    emitSyncError('Sinkronisasi akun tertunda sementara.');
  } else if (fetchedOk) {
    // One-time safe migration of any legacy browser keys to PostgreSQL
    const migration = await migrateLegacyBrowserStorageToPostgres();
    if (migration.migratedCount > 0) {
      // Re-fetch merged state from PostgreSQL so RAM reflects exact DB truth
      try {
        const refreshed = await fetch('/api/user/state', {
          method: 'GET',
          headers: buildHeaders(),
          credentials: 'include',
          cache: 'no-store',
        });
        const rJson = await refreshed.json().catch(() => null);
        if (refreshed.ok && rJson?.status === 'success' && rJson.data?.state) {
          serverState = rJson.data.state as Record<string, string>;
        }
      } catch {
        // keep fetched serverState
      }
    }

    // Preserve any local edits the user may have made while a background retry was in flight
    const pendingDirtyKeys = new Set<string>(dirtySetMap.keys());
    const pendingRemovedKeys = new Set<string>(dirtyRemovedSet.values());

    // Load exact cloud snapshot into RAM silently (no redundant re-uploads)
    for (const k of appMemoryStore.keys()) {
      if (isSyncableUserStateKey(k) && !pendingDirtyKeys.has(k)) {
        appMemoryStore.removeItemSilent(k);
      }
    }
    for (const sk of SESSION_MIRROR_KEYS) {
      if (!pendingDirtyKeys.has(sk)) {
        sessionMemoryStore.removeItemSilent(sk);
      }
    }
    for (const [k, v] of Object.entries(serverState)) {
      if (!isSyncableUserStateKey(k) || typeof v !== 'string') continue;
      if (pendingDirtyKeys.has(k) || pendingRemovedKeys.has(k)) continue;
      appMemoryStore.setItemSilent(k, v);
      if (SESSION_MIRROR_KEYS.has(k)) {
        sessionMemoryStore.setItemSilent(skSafe(k), v);
      }
      hydratedCount += 1;
    }
  } else if (activeUserId === userId) {
    // Transient outage right during deploy/cold start: retry hydration silently so settings snap back automatically
    hydrateRetryTimer = setTimeout(() => {
      hydrateRetryTimer = null;
      if (activeUserId === userId) {
        void hydrateUserStateForLogin(userId);
      }
    }, 2_500);
  }

  applyThemeFromStoredSettings();

  try {
    window.dispatchEvent(
      new CustomEvent(USER_STATE_HYDRATED_EVENT, {
        detail: {
          userId,
          hydratedCount,
          dbEngine: 'postgres',
          switchedUser: switchingUser,
          syncError: lastSyncError,
        },
      })
    );
  } catch {
    // ignore
  }

  return { hydratedCount, dbEngine: 'postgres', syncError: lastSyncError };
}

function skSafe(key: string): string {
  return key;
}

export async function stopAndFlushUserStateOnLogout(): Promise<void> {
  const uid = activeUserId;
  clearRetryTimer();
  clearHydrateRetryTimer();
  if (uid && !serverDecryptBlocked && (dirtySetMap.size > 0 || dirtyRemovedSet.size > 0)) {
    await Promise.race([
      flushDirtyUserState({ keepalive: true, userIdOverride: uid }),
      new Promise<void>((resolve) => setTimeout(resolve, 2200)),
    ]);
  }
  activeUserId = null;
  serverDecryptBlocked = false;
  lastSyncError = null;
  retryAttempt = 0;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  dirtySetMap.clear();
  dirtyRemovedSet.clear();
  clearLocalUserScopedState();
  appMemoryStore.clearSilent();
  sessionMemoryStore.clearSilent();
}

export function getActiveSyncedUserId(): string | null {
  return activeUserId;
}

export function getLastUserStateSyncError(): string | null {
  return lastSyncError;
}

export function flushCriticalUserState(): void {
  if (!activeUserId || serverDecryptBlocked) return;
  if (dirtySetMap.size === 0 && dirtyRemovedSet.size === 0) return;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
    flushTimerDelayMs = DEBOUNCE_MS;
  }
  void flushDirtyUserState({ keepalive: true });
}

export function captureCurrentUserStateNow(): void {
  if (!activeUserId || serverDecryptBlocked) return;
  const snap = collectCurrentSyncableSnapshot();
  for (const [k, v] of Object.entries(snap)) {
    dirtyRemovedSet.delete(k);
    dirtySetMap.set(k, v);
  }
  scheduleFlush('masterfx_settings');
}
