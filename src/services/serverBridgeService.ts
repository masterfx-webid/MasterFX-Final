import {
  collectRightEdgeObstructions,
  type RightEdgeObstructionBand,
} from '../utils/rightEdgeLayout';

export type { RightEdgeObstructionBand };

export const MASTERFX_SERVERS = [
  { id: 'server-1', label: 'Server 1', host: '1mfx.my.id', url: 'https://1mfx.my.id' },
  { id: 'server-2', label: 'Server 2', host: '2mfx.my.id', url: 'https://2mfx.my.id' },
  { id: 'server-3', label: 'Server 3', host: '3mfx.my.id', url: 'https://3mfx.my.id' },
  { id: 'server-4', label: 'Server 4', host: '4mfx.my.id', url: 'https://4mfx.my.id' },
] as const;

export type MasterFxServerItem = (typeof MASTERFX_SERVERS)[number];

export interface HostBridgeCapabilities {
  hostOrigin: string;
  isStandalonePwa: boolean;
  pushPermission: NotificationPermission | 'unsupported';
  isPushSubscribed: boolean;
  preferencesEnabled: boolean;
  syncedAtMs: number;
}

export interface BrowserBridgeSnapshot {
  local: Record<string, string>;
  session: Record<string, string>;
  capabilities: HostBridgeCapabilities;
}

export interface ServerPreloadStatus {
  serverId: string;
  phase: 'loading' | 'ready' | 'timeout';
  bridgeConnected: boolean;
  syncedKeysCount: number;
}

const LS_ACTIVE_SERVER_IFRAME_KEY = 'masterfx_active_server_iframe_v1';
const SS_HOST_BRIDGE_ACTIVE_KEY = 'mfx_host_bridge_active';
const SS_HOST_BRIDGE_SERVER_KEY = 'mfx_host_bridge_server_id';
const SS_HOST_BRIDGE_ORIGIN_KEY = 'mfx_host_bridge_origin';
const SS_HOST_BRIDGE_PWA_KEY = 'mfx_host_bridge_pwa';
const SS_LATE_SYNC_RELOADED_KEY = 'mfx_bridge_late_sync_reloaded';

const SYNC_KEY_PREFIXES = ['masterfx_', 'master_scalping_', 'mfx_'];
const SYNC_EXACT_KEYS = new Set<string>(['smc_mtf_settings', 'pwa_apk_downloaded']);
const EXCLUDED_SYNC_KEYS = new Set<string>([
  LS_ACTIVE_SERVER_IFRAME_KEY,
  'mfx_session',
  'masterfx_pwa_modal_dismissed',
  'mfx_stale_js_reload',
  SS_HOST_BRIDGE_ACTIVE_KEY,
  SS_HOST_BRIDGE_SERVER_KEY,
  SS_HOST_BRIDGE_ORIGIN_KEY,
  SS_HOST_BRIDGE_PWA_KEY,
  SS_LATE_SYNC_RELOADED_KEY,
]);

export const BRIDGE_STORAGE_UPDATED_EVENT = 'mfx-bridge-storage-updated';

const CRITICAL_ACCOUNT_KEYS = new Set<string>([
  'masterfx_mt5_session_v1',
  'masterfx_mt5_auth_v1',
  'masterfx_mt5_saved_accounts_v1',
  'masterfx_trading_mode_v1',
  'mfx_vps_autotrade_profile_v1',
  'mfx_vps_saved_profiles_v1',
  'mfx_vps_user_id_v1',
  'masterfx_ai_saved_accounts_v1',
  'masterfx_ai_engine_pref_v1',
  'mfx_mt_autotrade_config_v1',
  'masterfx_autosignal_indicator_config_v7',
  'masterfx_autosignal_sl_tp_config_v7',
  'masterfx_community_active_tab_v1',
]);

const COMMUNITY_MSG_CACHE_PREFIX = 'masterfx_community_msgs_v2_';
const COMMUNITY_DELETED_MSG_PREFIX = 'masterfx_community_deleted_v2_';
const COMMUNITY_LAST_READ_PREFIX = 'masterfx_community_last_read_v1_';
const COMMUNITY_SIGNAL_STATES_KEY = 'masterfx_community_signal_states_v1';
const DEFAULT_MAX_SYNC_VALUE_LEN = 120_000;
const COMMUNITY_MSG_MAX_SYNC_VALUE_LEN = 450_000;
const MAX_BRIDGE_COMMUNITY_MESSAGES = 140;
const MAX_BRIDGE_DELETED_KEYS = 400;

export function isCommunityStorageKey(key: string): boolean {
  return key.startsWith('masterfx_community_');
}

function getBridgeSignalRank(status?: unknown): number {
  if (status === 'tp' || status === 'sl') return 2;
  if (status === 'running') return 1;
  return 0;
}

function getBridgeMessageKeys(msg: any): string[] {
  if (!msg || typeof msg !== 'object') return [];
  const keys: string[] = [];
  if (typeof msg.clientMsgId === 'string' && msg.clientMsgId.trim()) {
    keys.push(`cid:${msg.clientMsgId.trim()}`);
  }
  if (msg.id !== undefined && msg.id !== null && String(msg.id).trim()) {
    keys.push(`id:${String(msg.id).trim()}`);
  }
  return keys;
}

function getBridgeMessagePrimaryKey(msg: any): string {
  if (msg && typeof msg.clientMsgId === 'string' && msg.clientMsgId.trim()) {
    return `cid:${msg.clientMsgId.trim()}`;
  }
  return `id:${String(msg?.id ?? '')}`;
}

function pickBridgeHigherSignalState(a: any, b: any): any {
  if (!a || typeof a !== 'object') return b;
  if (!b || typeof b !== 'object') return a;
  const rankA = getBridgeSignalRank(a.status);
  const rankB = getBridgeSignalRank(b.status);
  if (rankB > rankA) return b;
  if (rankA > rankB) return a;
  if (!a.closedAt && b.closedAt) return b;
  if (!a.activatedAt && b.activatedAt) return b;
  if (a.hitPrice === undefined && b.hitPrice !== undefined) return b;
  return a;
}

function readLocalDeletedSetForChannel(channelId: string): Set<string> {
  const out = new Set<string>();
  if (typeof window === 'undefined' || !channelId) return out;
  try {
    const raw = localStorage.getItem(`${COMMUNITY_DELETED_MSG_PREFIX}${channelId}`);
    if (!raw) return out;
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {
      for (const k of arr) {
        if (typeof k === 'string' && k.trim()) out.add(k.trim());
      }
    }
  } catch {
    // ignore
  }
  return out;
}

function compactCommunityMessagesJson(rawJson: string, maxLen: number): string | null {
  if (rawJson.length <= maxLen) return rawJson;
  try {
    const parsed = JSON.parse(rawJson);
    if (!Array.isArray(parsed)) return null;
    const working = parsed.slice(-MAX_BRIDGE_COMMUNITY_MESSAGES).map((m) =>
      m && typeof m === 'object' ? { ...m } : m
    );
    // Strip oldest embedded image payloads first so text/signal history survives intact
    for (let i = 0; i < working.length; i += 1) {
      if (working[i]?.imageDataUrl) {
        working[i].imageDataUrl = undefined;
        if (!working[i].text) working[i].text = '[Gambar]';
      }
      if (i % 4 === 3 || i === working.length - 1) {
        const serialized = JSON.stringify(working);
        if (serialized.length <= maxLen) return serialized;
      }
    }
    // Last resort: keep latest messages that fit
    for (let keep = Math.min(80, working.length); keep >= 10; keep -= 10) {
      const serialized = JSON.stringify(working.slice(-keep));
      if (serialized.length <= maxLen) return serialized;
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Smart conflict-free merger for Community chat & read-cursor localStorage keys
 * so switching servers never overwrites newer messages, tombstones, signal states, or read cursors.
 */
export function mergeBridgeStorageValue(
  key: string,
  currentValue: string | null,
  incomingValue: string
): string {
  if (currentValue === null || currentValue === undefined || currentValue === incomingValue) {
    return incomingValue;
  }

  try {
    if (key.startsWith(COMMUNITY_LAST_READ_PREFIX)) {
      const curNum = Number(currentValue);
      const incNum = Number(incomingValue);
      if (Number.isFinite(curNum) && Number.isFinite(incNum)) {
        return String(Math.floor(Math.max(curNum, incNum)));
      }
      return Number.isFinite(incNum) ? String(Math.floor(incNum)) : currentValue;
    }

    if (key.startsWith(COMMUNITY_DELETED_MSG_PREFIX)) {
      const curArr = JSON.parse(currentValue);
      const incArr = JSON.parse(incomingValue);
      if (!Array.isArray(curArr) || !Array.isArray(incArr)) return incomingValue;
      const merged = new Set<string>();
      for (const item of curArr) {
        if (typeof item === 'string' && item.trim()) merged.add(item.trim());
      }
      for (const item of incArr) {
        if (typeof item === 'string' && item.trim()) merged.add(item.trim());
      }
      return JSON.stringify(Array.from(merged).slice(-MAX_BRIDGE_DELETED_KEYS));
    }

    if (key === COMMUNITY_SIGNAL_STATES_KEY) {
      const curObj = JSON.parse(currentValue);
      const incObj = JSON.parse(incomingValue);
      if (!curObj || typeof curObj !== 'object' || Array.isArray(curObj)) return incomingValue;
      if (!incObj || typeof incObj !== 'object' || Array.isArray(incObj)) return currentValue;
      const merged: Record<string, any> = { ...curObj };
      for (const [sigKey, incState] of Object.entries(incObj)) {
        merged[sigKey] = pickBridgeHigherSignalState(merged[sigKey], incState);
      }
      return JSON.stringify(merged);
    }

    if (key.startsWith(COMMUNITY_MSG_CACHE_PREFIX)) {
      const channelId = key.slice(COMMUNITY_MSG_CACHE_PREFIX.length);
      const deletedSet = readLocalDeletedSetForChannel(channelId);
      const curArr = JSON.parse(currentValue);
      const incArr = JSON.parse(incomingValue);
      if (!Array.isArray(curArr) || !Array.isArray(incArr)) return incomingValue;

      const map = new Map<string, any>();
      const addMsg = (raw: any, preferIncomingMeta: boolean) => {
        if (!raw || typeof raw !== 'object') return;
        if (raw.pending || raw.sendFailed) return;
        const mKeys = getBridgeMessageKeys(raw);
        if (mKeys.length === 0) return;
        if (mKeys.some((k) => deletedSet.has(k))) return;

        const primaryKey = getBridgeMessagePrimaryKey(raw);
        const prev = map.get(primaryKey);
        if (!prev) {
          map.set(primaryKey, raw);
          return;
        }
        const mergedSignalState = pickBridgeHigherSignalState(prev.signalState, raw.signalState);
        const base = preferIncomingMeta ? { ...prev, ...raw } : { ...raw, ...prev };
        map.set(primaryKey, {
          ...base,
          imageDataUrl: raw.imageDataUrl || prev.imageDataUrl,
          isAdmin: prev.isAdmin || raw.isAdmin ? true : undefined,
          sender: prev.isAdmin || raw.isAdmin ? 'Admin' : base.sender,
          ...(mergedSignalState ? { signalState: mergedSignalState } : {}),
        });
      };

      for (const m of curArr) addMsg(m, false);
      for (const m of incArr) addMsg(m, true);

      const merged = Array.from(map.values())
        .sort((a, b) => {
          const ta = Date.parse(String(a?.createdAt || '')) || 0;
          const tb = Date.parse(String(b?.createdAt || '')) || 0;
          if (ta !== tb) return ta - tb;
          return String(a?.id ?? '').localeCompare(String(b?.id ?? ''));
        })
        .slice(-MAX_BRIDGE_COMMUNITY_MESSAGES);

      return JSON.stringify(merged);
    }
  } catch {
    // Fall back to incoming value on parse failure
  }

  return incomingValue;
}

export function dispatchBridgeStorageUpdated(keys: string[]): void {
  if (typeof window === 'undefined' || keys.length === 0) return;
  try {
    window.dispatchEvent(
      new CustomEvent(BRIDGE_STORAGE_UPDATED_EVENT, {
        detail: { keys },
      })
    );
  } catch {
    // ignore
  }
}

export function isCriticalAccountKey(key: string): boolean {
  return CRITICAL_ACCOUNT_KEYS.has(key);
}

export function isSyncableStorageKey(key: string): boolean {
  if (!key || EXCLUDED_SYNC_KEYS.has(key)) return false;
  if (key.startsWith('mfx_host_bridge_')) return false;
  if (
    key.startsWith('candles_cache_') ||
    key.startsWith('market_news_cache_') ||
    key.startsWith('masterfx_autosignals_cache_')
  ) {
    return false;
  }
  if (SYNC_EXACT_KEYS.has(key)) return true;
  return SYNC_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export function isTrustedMasterFxOrigin(origin: string): boolean {
  if (!origin) return false;
  try {
    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'masterfx.web.id' ||
      host === 'www.masterfx.web.id' ||
      host === 'localhost' ||
      host === '127.0.0.1'
    ) {
      return true;
    }
    if (MASTERFX_SERVERS.some((srv) => srv.host === host)) {
      return true;
    }
    if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
      return true;
    }
    const storedHostOrigin =
      typeof window !== 'undefined' ? sessionStorage.getItem(SS_HOST_BRIDGE_ORIGIN_KEY) : null;
    if (storedHostOrigin && parsed.origin === storedHostOrigin) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

export function isRunningInHostBridgeIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('mfx_host_bridge') === '1') {
      sessionStorage.setItem(SS_HOST_BRIDGE_ACTIVE_KEY, '1');
      const srvParam = params.get('mfx_server');
      if (srvParam) sessionStorage.setItem(SS_HOST_BRIDGE_SERVER_KEY, srvParam);
      const originParam = params.get('mfx_host_origin');
      if (originParam) sessionStorage.setItem(SS_HOST_BRIDGE_ORIGIN_KEY, originParam);
      const pwaParam = params.get('source') === 'pwa' || params.get('mfx_pwa') === '1';
      sessionStorage.setItem(SS_HOST_BRIDGE_PWA_KEY, pwaParam ? '1' : '0');
      return true;
    }
    return sessionStorage.getItem(SS_HOST_BRIDGE_ACTIVE_KEY) === '1';
  } catch {
    return false;
  }
}

export function getHostBridgeServerId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('mfx_server') || sessionStorage.getItem(SS_HOST_BRIDGE_SERVER_KEY);
  } catch {
    return null;
  }
}

let activeIframeServerState: MasterFxServerItem | null = (() => {
  if (typeof window === 'undefined') return null;
  if (isRunningInHostBridgeIframe()) return null;
  try {
    const raw = localStorage.getItem(LS_ACTIVE_SERVER_IFRAME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { id?: string } | null;
    if (!parsed?.id) return null;
    return MASTERFX_SERVERS.find((s) => s.id === parsed.id) || null;
  } catch {
    return null;
  }
})();

const activeServerListeners = new Set<(srv: MasterFxServerItem | null) => void>();

let preloadingIframeServerState: MasterFxServerItem | null = null;
const preloadServerListeners = new Set<(srv: MasterFxServerItem | null) => void>();

let currentPreloadStatus: ServerPreloadStatus | null = null;
const preloadStatusListeners = new Set<(status: ServerPreloadStatus | null) => void>();

export function getActiveIframeServer(): MasterFxServerItem | null {
  return activeIframeServerState;
}

export function getPreloadingIframeServer(): MasterFxServerItem | null {
  return preloadingIframeServerState;
}

export function getServerPreloadStatus(serverId?: string | null): ServerPreloadStatus | null {
  if (!currentPreloadStatus) return null;
  if (serverId && currentPreloadStatus.serverId !== serverId) return null;
  return currentPreloadStatus;
}

export function setServerPreloadStatus(status: ServerPreloadStatus | null): void {
  currentPreloadStatus = status;
  preloadStatusListeners.forEach((cb) => {
    try {
      cb(currentPreloadStatus);
    } catch {
      // ignore
    }
  });
}

export function subscribeServerPreloadStatus(
  cb: (status: ServerPreloadStatus | null) => void
): () => void {
  preloadStatusListeners.add(cb);
  return () => {
    preloadStatusListeners.delete(cb);
  };
}

function notifyActiveServerListeners() {
  activeServerListeners.forEach((cb) => {
    try {
      cb(activeIframeServerState);
    } catch {
      // ignore
    }
  });
}

function notifyPreloadServerListeners() {
  preloadServerListeners.forEach((cb) => {
    try {
      cb(preloadingIframeServerState);
    } catch {
      // ignore
    }
  });
}

export const OPEN_SERVER_SWITCHER_EVENT = 'masterfx:open-server-switcher';

export function openServerSwitcherPanel(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(OPEN_SERVER_SWITCHER_EVENT));
}

export function getCurrentHostServerId():
  | 'home'
  | 'server-1'
  | 'server-2'
  | 'server-3'
  | 'server-4'
  | null {
  if (typeof window === 'undefined') return null;
  const host = window.location.hostname.toLowerCase();
  if (host === 'masterfx.web.id' || host === 'www.masterfx.web.id') {
    return 'home';
  }
  const matched = MASTERFX_SERVERS.find((s) => host === s.host.toLowerCase());
  return matched ? matched.id : null;
}

export function getCurrentBridgeServerId(): string | null {
  if (typeof window === 'undefined') return activeIframeServerState?.id ?? null;
  if (isRunningInHostBridgeIframe()) {
    try {
      const sid = sessionStorage.getItem(SS_HOST_BRIDGE_SERVER_KEY);
      if (sid && MASTERFX_SERVERS.some((s) => s.id === sid)) return sid;
    } catch {
      // ignore
    }
    const host = window.location.hostname.toLowerCase();
    const matched = MASTERFX_SERVERS.find((s) => host === s.host.toLowerCase());
    if (matched) return matched.id;
  }
  return activeIframeServerState?.id ?? null;
}

export function requestSwitchServer(server: MasterFxServerItem | null): void {
  if (typeof window === 'undefined') return;
  if (isRunningInHostBridgeIframe()) {
    notifyBridgeFlushListeners();
    try {
      const targetOrigin = getTrustedChildParentOrigin() || '*';
      if (server) {
        window.parent.postMessage(
          { type: 'MFX_BRIDGE_SWITCH_SERVER', serverId: server.id },
          targetOrigin
        );
      } else {
        window.parent.postMessage({ type: 'MFX_BRIDGE_EXIT_IFRAME' }, targetOrigin);
      }
      return;
    } catch {
      // fall through
    }
  }
  setActiveIframeServer(server);
}

export function setActiveIframeServer(server: MasterFxServerItem | null): void {
  activeIframeServerState = server;
  if (server && preloadingIframeServerState?.id === server.id) {
    preloadingIframeServerState = null;
    notifyPreloadServerListeners();
  }
  if (!server) {
    preloadingIframeServerState = null;
    setServerPreloadStatus(null);
    notifyPreloadServerListeners();
  }
  if (typeof window !== 'undefined') {
    try {
      if (server) {
        localStorage.setItem(
          LS_ACTIVE_SERVER_IFRAME_KEY,
          JSON.stringify({ id: server.id, host: server.host, selectedAtMs: Date.now() })
        );
      } else {
        localStorage.removeItem(LS_ACTIVE_SERVER_IFRAME_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
  notifyActiveServerListeners();
}

export function startPreloadingIframeServer(server: MasterFxServerItem): void {
  if (isRunningInHostBridgeIframe()) return;
  if (activeIframeServerState?.id === server.id) {
    setServerPreloadStatus({
      serverId: server.id,
      phase: 'ready',
      bridgeConnected: true,
      syncedKeysCount: 0,
    });
    return;
  }
  if (preloadingIframeServerState?.id !== server.id) {
    preloadingIframeServerState = server;
    setServerPreloadStatus({
      serverId: server.id,
      phase: 'loading',
      bridgeConnected: false,
      syncedKeysCount: 0,
    });
    notifyPreloadServerListeners();
  }
}

export function cancelPreloadingIframeServer(serverId?: string): void {
  if (!preloadingIframeServerState) return;
  if (serverId && preloadingIframeServerState.id !== serverId) return;
  preloadingIframeServerState = null;
  setServerPreloadStatus(null);
  notifyPreloadServerListeners();
}

export function subscribeActiveIframeServer(
  cb: (srv: MasterFxServerItem | null) => void
): () => void {
  activeServerListeners.add(cb);
  return () => {
    activeServerListeners.delete(cb);
  };
}

export function subscribePreloadingIframeServer(
  cb: (srv: MasterFxServerItem | null) => void
): () => void {
  preloadServerListeners.add(cb);
  return () => {
    preloadServerListeners.delete(cb);
  };
}

export function buildServerIframeUrl(
  server: MasterFxServerItem,
  isStandalonePwa: boolean
): string {
  const url = new URL(server.url);
  url.searchParams.set('mfx_host_bridge', '1');
  url.searchParams.set('mfx_server', server.id);
  if (typeof window !== 'undefined' && window.location.origin) {
    url.searchParams.set('mfx_host_origin', window.location.origin);
  }
  if (isStandalonePwa) {
    url.searchParams.set('source', 'pwa');
    url.searchParams.set('mfx_pwa', '1');
  }
  return url.toString();
}

export function detectHostStandalonePwa(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const search = window.location.search || '';
    const isUrlPwa =
      search.includes('source=pwa') ||
      search.includes('mode=standalone') ||
      search.includes('pwa=1');
    const isStandaloneMQ =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches;
    const isIosStandalone = Boolean((window.navigator as any)?.standalone);
    const isWindowControls =
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: window-controls-overlay)').matches;
    return isUrlPwa || isStandaloneMQ || isIosStandalone || isWindowControls;
  } catch {
    return false;
  }
}

export function collectBrowserBridgeSnapshot(pushStatus?: {
  permission: NotificationPermission | 'unsupported';
  isPushSubscribed: boolean;
  preferencesEnabled: boolean;
}): BrowserBridgeSnapshot {
  const local: Record<string, string> = {};
  const session: Record<string, string> = {};

  if (typeof window !== 'undefined') {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !isSyncableStorageKey(key)) continue;
        const val = localStorage.getItem(key);
        if (typeof val !== 'string') continue;
        if (key.startsWith(COMMUNITY_MSG_CACHE_PREFIX)) {
          const compacted = compactCommunityMessagesJson(val, COMMUNITY_MSG_MAX_SYNC_VALUE_LEN);
          if (compacted !== null) {
            local[key] = compacted;
          }
        } else if (val.length <= DEFAULT_MAX_SYNC_VALUE_LEN) {
          local[key] = val;
        }
      }
    } catch {
      // ignore
    }

    try {
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        if (!key || !isSyncableStorageKey(key)) continue;
        const val = sessionStorage.getItem(key);
        if (typeof val === 'string' && val.length <= 120_000) {
          session[key] = val;
        }
      }
    } catch {
      // ignore
    }
  }

  return {
    local,
    session,
    capabilities: {
      hostOrigin: typeof window !== 'undefined' ? window.location.origin : '',
      isStandalonePwa: detectHostStandalonePwa(),
      pushPermission:
        pushStatus?.permission ??
        (typeof window !== 'undefined' && 'Notification' in window
          ? Notification.permission
          : 'unsupported'),
      isPushSubscribed: Boolean(pushStatus?.isPushSubscribed),
      preferencesEnabled: Boolean(pushStatus?.preferencesEnabled),
      syncedAtMs: Date.now(),
    },
  };
}

let currentHostCapabilities: HostBridgeCapabilities | null = (() => {
  if (typeof window === 'undefined' || !isRunningInHostBridgeIframe()) return null;
  const hostOrigin = sessionStorage.getItem(SS_HOST_BRIDGE_ORIGIN_KEY) || '';
  const isPwa = sessionStorage.getItem(SS_HOST_BRIDGE_PWA_KEY) === '1';
  return {
    hostOrigin,
    isStandalonePwa: isPwa,
    pushPermission: 'default',
    isPushSubscribed: false,
    preferencesEnabled: false,
    syncedAtMs: 0,
  };
})();

const hostCapabilitiesListeners = new Set<(caps: HostBridgeCapabilities | null) => void>();

export function getHostCapabilities(): HostBridgeCapabilities | null {
  return currentHostCapabilities;
}

function setHostCapabilities(caps: HostBridgeCapabilities | null) {
  currentHostCapabilities = caps;
  if (caps && typeof window !== 'undefined') {
    try {
      if (caps.hostOrigin) sessionStorage.setItem(SS_HOST_BRIDGE_ORIGIN_KEY, caps.hostOrigin);
      sessionStorage.setItem(SS_HOST_BRIDGE_PWA_KEY, caps.isStandalonePwa ? '1' : '0');
    } catch {
      // ignore
    }
  }
  hostCapabilitiesListeners.forEach((cb) => {
    try {
      cb(currentHostCapabilities);
    } catch {
      // ignore
    }
  });
}

export function subscribeHostCapabilities(
  cb: (caps: HostBridgeCapabilities | null) => void
): () => void {
  hostCapabilitiesListeners.add(cb);
  return () => {
    hostCapabilitiesListeners.delete(cb);
  };
}

export interface HostKeyUpdatePayload {
  storage: 'local' | 'session';
  key: string;
  value: string | null;
}

const SYNC_BROADCAST_CHANNEL_NAME = 'masterfx_server_sync_v1';
const hostKeyUpdateListeners = new Set<(payload: HostKeyUpdatePayload) => void>();
let hostSyncChannel: BroadcastChannel | null = null;
let hostBridgeInstalled = false;
let isApplyingBridgeSync = false;

function getHostSyncChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!hostSyncChannel) {
    try {
      hostSyncChannel = new BroadcastChannel(SYNC_BROADCAST_CHANNEL_NAME);
    } catch {
      return null;
    }
  }
  return hostSyncChannel;
}

export function runWithBridgeSyncSuppressed<T>(fn: () => T): T {
  const prev = isApplyingBridgeSync;
  isApplyingBridgeSync = true;
  try {
    return fn();
  } finally {
    isApplyingBridgeSync = prev;
  }
}

export function postHostKeyUpdateToTabs(payload: HostKeyUpdatePayload): void {
  const ch = getHostSyncChannel();
  if (!ch) return;
  try {
    ch.postMessage({
      type: 'MFX_TAB_KEY_UPDATE',
      storage: payload.storage,
      key: payload.key,
      value: payload.value,
    });
  } catch {
    // ignore
  }
}

function notifyHostKeyUpdateListeners(payload: HostKeyUpdatePayload): void {
  hostKeyUpdateListeners.forEach((cb) => {
    try {
      cb(payload);
    } catch {
      // ignore
    }
  });
}

export function subscribeHostKeyUpdates(
  cb: (payload: HostKeyUpdatePayload) => void
): () => void {
  hostKeyUpdateListeners.add(cb);
  return () => {
    hostKeyUpdateListeners.delete(cb);
  };
}

export function installHostStorageBridge(): void {
  if (typeof window === 'undefined' || hostBridgeInstalled) return;
  if (isRunningInHostBridgeIframe()) return;
  hostBridgeInstalled = true;

  const origGetItem = Storage.prototype.getItem;
  const origSetItem = Storage.prototype.setItem;
  const origRemoveItem = Storage.prototype.removeItem;

  const emitHostUpdate = (
    storageKind: 'local' | 'session',
    key: string,
    value: string | null,
    alsoTabs = true
  ) => {
    const payload: HostKeyUpdatePayload = { storage: storageKind, key, value };
    notifyHostKeyUpdateListeners(payload);
    if (alsoTabs && storageKind === 'local') {
      postHostKeyUpdateToTabs(payload);
    }
  };

  Storage.prototype.setItem = function patchedHostSetItem(key: string, value: string) {
    const nextStr = String(value);
    const shouldCheck = !isApplyingBridgeSync && isSyncableStorageKey(key);
    const prevStr = shouldCheck ? origGetItem.call(this, key) : null;
    origSetItem.call(this, key, value);
    if (!shouldCheck || prevStr === nextStr) return;
    const storageKind: 'local' | 'session' | null =
      this === window.sessionStorage
        ? 'session'
        : this === window.localStorage
          ? 'local'
          : null;
    if (!storageKind) return;
    try {
      let outboundValue = nextStr;
      if (storageKind === 'local' && key.startsWith(COMMUNITY_MSG_CACHE_PREFIX)) {
        const compacted = compactCommunityMessagesJson(
          outboundValue,
          COMMUNITY_MSG_MAX_SYNC_VALUE_LEN
        );
        if (compacted === null) return;
        outboundValue = compacted;
      }
      emitHostUpdate(storageKind, key, outboundValue, true);
    } catch {
      // ignore
    }
  };

  Storage.prototype.removeItem = function patchedHostRemoveItem(key: string) {
    const shouldCheck = !isApplyingBridgeSync && isSyncableStorageKey(key);
    const existed = shouldCheck ? origGetItem.call(this, key) !== null : false;
    origRemoveItem.call(this, key);
    if (!shouldCheck || !existed) return;
    const storageKind: 'local' | 'session' | null =
      this === window.sessionStorage
        ? 'session'
        : this === window.localStorage
          ? 'local'
          : null;
    if (!storageKind) return;
    try {
      emitHostUpdate(storageKind, key, null, true);
    } catch {
      // ignore
    }
  };

  const applyExternalTabUpdate = (
    storageKind: 'local' | 'session',
    key: string,
    rawValue: string | null,
    writeToStorage: boolean
  ) => {
    if (!isSyncableStorageKey(key)) return;
    const storageObj =
      storageKind === 'session' ? window.sessionStorage : window.localStorage;
    let changed = false;
    let finalValue: string | null = rawValue;

    if (writeToStorage) {
      runWithBridgeSyncSuppressed(() => {
        try {
          if (rawValue === null) {
            if (storageObj.getItem(key) !== null) {
              storageObj.removeItem(key);
              changed = true;
            }
          } else {
            const prev = storageObj.getItem(key);
            const merged =
              storageKind === 'session'
                ? rawValue
                : mergeBridgeStorageValue(key, prev, rawValue);
            finalValue = merged;
            if (prev !== merged) {
              storageObj.setItem(key, merged);
              changed = true;
            }
          }
        } catch {
          // ignore
        }
      });
    } else {
      changed = true;
    }

    if (changed) {
      dispatchBridgeStorageUpdated([key]);
      notifyHostKeyUpdateListeners({ storage: storageKind, key, value: finalValue });
    }
  };

  window.addEventListener('storage', (event: StorageEvent) => {
    if (!event.key || !isSyncableStorageKey(event.key)) return;
    const storageKind: 'local' | 'session' | null =
      event.storageArea === window.sessionStorage
        ? 'session'
        : event.storageArea === window.localStorage
          ? 'local'
          : null;
    if (!storageKind) return;
    applyExternalTabUpdate(storageKind, event.key, event.newValue, false);
  });

  const ch = getHostSyncChannel();
  if (ch) {
    ch.addEventListener('message', (event: MessageEvent) => {
      const data = event.data;
      if (!data || typeof data !== 'object' || data.type !== 'MFX_TAB_KEY_UPDATE') return;
      const key = typeof data.key === 'string' ? data.key : '';
      const storageKind: 'local' | 'session' =
        data.storage === 'session' ? 'session' : 'local';
      const val =
        data.value === null || data.value === undefined ? null : String(data.value);
      applyExternalTabUpdate(storageKind, key, val, true);
    });
  }
}

function applySyncedSnapshot(
  snapshot: BrowserBridgeSnapshot,
  pushBackToParent = false
): {
  changedKeysCount: number;
  changedKeys: string[];
  criticalChanged: boolean;
} {
  let changedKeysCount = 0;
  const changedKeys: string[] = [];
  const pushBackEntries: Array<{ key: string; value: string }> = [];
  let criticalChanged = false;
  if (typeof window === 'undefined' || !snapshot) {
    return { changedKeysCount, changedKeys, criticalChanged };
  }

  isApplyingBridgeSync = true;
  try {
    if (snapshot.local && typeof snapshot.local === 'object') {
      // Apply deletion tombstones before message caches so deleted messages never resurrect during merge
      const entries = Object.entries(snapshot.local).sort(([a], [b]) => {
        const aDel = a.startsWith(COMMUNITY_DELETED_MSG_PREFIX) ? 0 : 1;
        const bDel = b.startsWith(COMMUNITY_DELETED_MSG_PREFIX) ? 0 : 1;
        return aDel - bDel;
      });

      for (const [key, value] of entries) {
        if (!isSyncableStorageKey(key) || typeof value !== 'string') continue;
        try {
          const prev = localStorage.getItem(key);
          const nextValue = mergeBridgeStorageValue(key, prev, value);
          if (prev !== nextValue) {
            localStorage.setItem(key, nextValue);
            changedKeysCount++;
            changedKeys.push(key);
            if (isCriticalAccountKey(key)) criticalChanged = true;
          }
          if (pushBackToParent && isCommunityStorageKey(key) && nextValue !== value) {
            pushBackEntries.push({ key, value: nextValue });
          }
        } catch {
          // ignore
        }
      }

      // Also push any community keys that exist only on child (not yet present on parent)
      if (pushBackToParent) {
        for (let i = 0; i < localStorage.length; i += 1) {
          const key = localStorage.key(i);
          if (!key || !isCommunityStorageKey(key) || !isSyncableStorageKey(key)) continue;
          if (key in snapshot.local) continue;
          const val = localStorage.getItem(key);
          if (typeof val !== 'string') continue;
          if (key.startsWith(COMMUNITY_MSG_CACHE_PREFIX)) {
            const compacted = compactCommunityMessagesJson(val, COMMUNITY_MSG_MAX_SYNC_VALUE_LEN);
            if (compacted !== null) pushBackEntries.push({ key, value: compacted });
          } else if (val.length <= DEFAULT_MAX_SYNC_VALUE_LEN) {
            pushBackEntries.push({ key, value: val });
          }
        }
      }
    }

    if (snapshot.session && typeof snapshot.session === 'object') {
      for (const [key, value] of Object.entries(snapshot.session)) {
        if (!isSyncableStorageKey(key) || typeof value !== 'string') continue;
        try {
          const prev = sessionStorage.getItem(key);
          if (prev !== value) {
            sessionStorage.setItem(key, value);
            changedKeysCount++;
            changedKeys.push(key);
            if (isCriticalAccountKey(key)) criticalChanged = true;
          }
        } catch {
          // ignore
        }
      }
    }

    if (snapshot.capabilities) {
      setHostCapabilities(snapshot.capabilities);
    }
  } finally {
    isApplyingBridgeSync = false;
  }

  if (pushBackToParent && pushBackEntries.length > 0 && window.parent !== window) {
    for (const item of pushBackEntries) {
      try {
        window.parent.postMessage(
          {
            type: 'MFX_BRIDGE_KEY_UPDATE',
            storage: 'local',
            key: item.key,
            value: item.value,
          },
          '*'
        );
      } catch {
        // ignore
      }
    }
  }

  if (changedKeys.length > 0) {
    dispatchBridgeStorageUpdated(changedKeys);
  }

  return { changedKeysCount, changedKeys, criticalChanged };
}

let childBridgeInstalled = false;
let handshakeResolved = false;
let verifiedParentOrigin: string | null = null;
let bridgeMemoryAuthToken: string | null = null;
const bridgeAuthTokenListeners = new Set<(token: string) => void>();
const bridgeAuthLogoutListeners = new Set<() => void>();
const bridgeFlushListeners = new Set<() => void>();

export function getTrustedChildParentOrigin(): string | null {
  if (verifiedParentOrigin && isTrustedMasterFxOrigin(verifiedParentOrigin)) {
    return verifiedParentOrigin;
  }
  if (typeof window !== 'undefined') {
    try {
      const params = new URLSearchParams(window.location.search);
      const fromUrl = params.get('mfx_host_origin');
      if (fromUrl && isTrustedMasterFxOrigin(fromUrl)) {
        verifiedParentOrigin = new URL(fromUrl).origin;
        return verifiedParentOrigin;
      }
      const fromSs = sessionStorage.getItem(SS_HOST_BRIDGE_ORIGIN_KEY);
      if (fromSs && isTrustedMasterFxOrigin(fromSs)) {
        verifiedParentOrigin = new URL(fromSs).origin;
        return verifiedParentOrigin;
      }
    } catch {
      // ignore invalid origin string
    }
  }
  return null;
}

export function setBridgeAuthTokenInMemory(token: string | null): void {
  bridgeMemoryAuthToken = token && token.length >= 20 ? token : null;
}

export function getBridgeAuthTokenInMemory(): string | null {
  return bridgeMemoryAuthToken;
}

function notifyBridgeAuthTokenListeners(token: string): void {
  if (!token || token.length < 20) return;
  bridgeMemoryAuthToken = token;
  bridgeAuthTokenListeners.forEach((cb) => {
    try {
      cb(token);
    } catch {
      // ignore
    }
  });
}

function notifyBridgeAuthLogoutListeners(): void {
  bridgeMemoryAuthToken = null;
  bridgeAuthLogoutListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore
    }
  });
}

export function notifyBridgeAuthTokenLocal(token: string): void {
  notifyBridgeAuthTokenListeners(token);
}

export function notifyBridgeAuthLogoutLocal(): void {
  notifyBridgeAuthLogoutListeners();
}

function notifyBridgeFlushListeners(): void {
  bridgeFlushListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore
    }
  });
}

export function subscribeBridgeAuthToken(cb: (token: string) => void): () => void {
  bridgeAuthTokenListeners.add(cb);
  return () => {
    bridgeAuthTokenListeners.delete(cb);
  };
}

export function subscribeBridgeAuthLogout(cb: () => void): () => void {
  bridgeAuthLogoutListeners.add(cb);
  return () => {
    bridgeAuthLogoutListeners.delete(cb);
  };
}

export function subscribeBridgeFlushRequest(cb: () => void): () => void {
  bridgeFlushListeners.add(cb);
  return () => {
    bridgeFlushListeners.delete(cb);
  };
}

export function notifyChildAuthLoginToHost(token: string): void {
  if (typeof window === 'undefined' || !token || token.length < 20) return;
  bridgeMemoryAuthToken = token;
  if (!isRunningInHostBridgeIframe()) return;
  const targetOrigin = getTrustedChildParentOrigin();
  if (!targetOrigin) return;
  try {
    window.parent.postMessage(
      {
        type: 'MFX_BRIDGE_AUTH_UPDATE',
        authToken: token,
      },
      targetOrigin
    );
  } catch {
    // ignore
  }
}

export function notifyChildAuthLogoutToHost(): void {
  bridgeMemoryAuthToken = null;
  if (typeof window === 'undefined' || !isRunningInHostBridgeIframe()) return;
  const targetOrigin = getTrustedChildParentOrigin();
  if (!targetOrigin) return;
  try {
    window.parent.postMessage(
      {
        type: 'MFX_BRIDGE_AUTH_LOGOUT',
      },
      targetOrigin
    );
  } catch {
    // ignore
  }
}

export function reportChildServerDownToHost(payload: {
  domain: string;
  httpStatus?: number | null;
  errorCode?: string | number | null;
  reason?: string;
  creditExhausted?: boolean;
}): void {
  if (typeof window === 'undefined' || !isRunningInHostBridgeIframe()) return;
  const targetOrigin = getTrustedChildParentOrigin();
  if (!targetOrigin) return;
  try {
    window.parent.postMessage(
      {
        type: 'MFX_BRIDGE_REPORT_SERVER_DOWN',
        domain: payload.domain,
        httpStatus: payload.httpStatus ?? null,
        errorCode: payload.errorCode ?? null,
        reason: payload.reason || 'Limit Cloudflare Workers',
        creditExhausted: Boolean(payload.creditExhausted),
      },
      targetOrigin
    );
  } catch {
    // ignore
  }
}

export function waitForHostBridgeHandshake(timeoutMs = 1800): Promise<boolean> {
  if (typeof window === 'undefined' || !isRunningInHostBridgeIframe()) {
    return Promise.resolve(false);
  }
  if (handshakeResolved) {
    return Promise.resolve(true);
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('message', onMsg);
      resolve(ok);
    };

    const onMsg = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      if (!event.origin || !isTrustedMasterFxOrigin(event.origin)) return;
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'MFX_BRIDGE_SYNC_STATE' && data.snapshot) {
        verifiedParentOrigin = event.origin;
        try {
          sessionStorage.setItem(SS_HOST_BRIDGE_ORIGIN_KEY, event.origin);
        } catch {
          // ignore
        }
        applySyncedSnapshot(data.snapshot as BrowserBridgeSnapshot, true);
        if (typeof data.authToken === 'string' && data.authToken.length >= 20) {
          notifyBridgeAuthTokenListeners(data.authToken);
        }
        handshakeResolved = true;
        finish(true);
      }
    };

    window.addEventListener('message', onMsg);

    try {
      const targetOrigin = getTrustedChildParentOrigin() || '*';
      window.parent.postMessage(
        {
          type: 'MFX_BRIDGE_HELLO',
          serverId: getHostBridgeServerId(),
          origin: window.location.origin,
        },
        targetOrigin
      );
    } catch {
      // ignore
    }

    window.setTimeout(() => finish(false), timeoutMs);
  });
}

const pendingPushRequests = new Map<
  string,
  (result: {
    ok: boolean;
    error?: string;
    permission?: NotificationPermission | 'unsupported';
    isPushSubscribed?: boolean;
    preferencesEnabled?: boolean;
  }) => void
>();

export function installChildStorageBridge(): void {
  if (typeof window === 'undefined' || childBridgeInstalled) return;
  if (!isRunningInHostBridgeIframe()) return;
  childBridgeInstalled = true;

  const origLocalSet = Storage.prototype.setItem;
  const origLocalRemove = Storage.prototype.removeItem;

  Storage.prototype.setItem = function patchedSetItem(key: string, value: string) {
    origLocalSet.call(this, key, value);
    if (isApplyingBridgeSync || !isSyncableStorageKey(key)) return;
    const storageKind = this === window.sessionStorage ? 'session' : this === window.localStorage ? 'local' : null;
    if (!storageKind) return;
    try {
      let outboundValue = String(value);
      if (storageKind === 'local' && key.startsWith(COMMUNITY_MSG_CACHE_PREFIX)) {
        const compacted = compactCommunityMessagesJson(
          outboundValue,
          COMMUNITY_MSG_MAX_SYNC_VALUE_LEN
        );
        if (compacted === null) return;
        outboundValue = compacted;
      }
      window.parent.postMessage(
        {
          type: 'MFX_BRIDGE_KEY_UPDATE',
          storage: storageKind,
          key,
          value: outboundValue,
        },
        '*'
      );
    } catch {
      // ignore
    }
  };

  Storage.prototype.removeItem = function patchedRemoveItem(key: string) {
    origLocalRemove.call(this, key);
    if (isApplyingBridgeSync || !isSyncableStorageKey(key)) return;
    const storageKind = this === window.sessionStorage ? 'session' : this === window.localStorage ? 'local' : null;
    if (!storageKind) return;
    try {
      window.parent.postMessage(
        {
          type: 'MFX_BRIDGE_KEY_UPDATE',
          storage: storageKind,
          key,
          value: null,
        },
        '*'
      );
    } catch {
      // ignore
    }
  };

  window.addEventListener('message', (event: MessageEvent) => {
    if (event.source !== window.parent) return;
    if (!event.origin || !isTrustedMasterFxOrigin(event.origin)) return;
    const data = event.data;
    if (!data || typeof data !== 'object') return;

    if (data.type === 'MFX_BRIDGE_SYNC_STATE' && data.snapshot) {
      verifiedParentOrigin = event.origin;
      try {
        sessionStorage.setItem(SS_HOST_BRIDGE_ORIGIN_KEY, event.origin);
      } catch {
        // ignore
      }
      const wasHandshakeResolved = handshakeResolved;
      handshakeResolved = true;
      const res = applySyncedSnapshot(data.snapshot as BrowserBridgeSnapshot, true);
      if (typeof data.authToken === 'string' && data.authToken.length >= 20) {
        notifyBridgeAuthTokenListeners(data.authToken);
      }
      // If initial boot timed out and critical accounts arrived shortly after, reload cleanly once
      if (!wasHandshakeResolved && res.criticalChanged) {
        try {
          if (!sessionStorage.getItem(SS_LATE_SYNC_RELOADED_KEY)) {
            sessionStorage.setItem(SS_LATE_SYNC_RELOADED_KEY, '1');
            window.location.reload();
          }
        } catch {
          // ignore
        }
      }
      return;
    }

    if (data.type === 'MFX_BRIDGE_AUTH_UPDATE') {
      if (typeof data.authToken === 'string' && data.authToken.length >= 20) {
        verifiedParentOrigin = event.origin;
        notifyBridgeAuthTokenListeners(data.authToken);
      }
      return;
    }

    if (data.type === 'MFX_BRIDGE_AUTH_LOGOUT') {
      notifyBridgeAuthLogoutListeners();
      return;
    }

    if (data.type === 'MFX_BRIDGE_FLUSH_REQUEST') {
      notifyBridgeFlushListeners();
      return;
    }

    if (data.type === 'MFX_BRIDGE_KEY_UPDATE') {
      const key = typeof data.key === 'string' ? data.key : '';
      if (!isSyncableStorageKey(key)) return;
      const storageObj =
        data.storage === 'session' ? window.sessionStorage : window.localStorage;
      isApplyingBridgeSync = true;
      let changed = false;
      try {
        if (data.value === null || data.value === undefined) {
          if (storageObj.getItem(key) !== null) {
            storageObj.removeItem(key);
            changed = true;
          }
        } else {
          const prev = storageObj.getItem(key);
          const nextValue =
            data.storage === 'session'
              ? String(data.value)
              : mergeBridgeStorageValue(key, prev, String(data.value));
          if (prev !== nextValue) {
            storageObj.setItem(key, nextValue);
            changed = true;
          }
        }
      } catch {
        // ignore
      } finally {
        isApplyingBridgeSync = false;
      }
      if (changed) {
        dispatchBridgeStorageUpdated([key]);
      }
      return;
    }

    if (data.type === 'MFX_BRIDGE_HOST_STATUS' && data.capabilities) {
      setHostCapabilities(data.capabilities as HostBridgeCapabilities);
      return;
    }

    if (data.type === 'MFX_BRIDGE_PRELOAD_STATUS' && data.status) {
      setServerPreloadStatus(data.status as ServerPreloadStatus);
      return;
    }

    if (data.type === 'MFX_BRIDGE_PUSH_RESULT' && typeof data.requestId === 'string') {
      const resolver = pendingPushRequests.get(data.requestId);
      if (resolver) {
        pendingPushRequests.delete(data.requestId);
        if (data.capabilities) {
          setHostCapabilities(data.capabilities as HostBridgeCapabilities);
        }
        resolver({
          ok: Boolean(data.ok),
          error: typeof data.error === 'string' ? data.error : undefined,
          permission: data.capabilities?.pushPermission,
          isPushSubscribed: data.capabilities?.isPushSubscribed,
          preferencesEnabled: data.capabilities?.preferencesEnabled,
        });
      }
    }
  });
}

export function requestParentPushToggle(enable: boolean): Promise<{
  ok: boolean;
  error?: string;
  permission?: NotificationPermission | 'unsupported';
  isPushSubscribed?: boolean;
  preferencesEnabled?: boolean;
}> {
  if (typeof window === 'undefined' || !isRunningInHostBridgeIframe()) {
    return Promise.resolve({ ok: false, error: 'Tidak terhubung ke host browser.' });
  }

  return new Promise((resolve) => {
    const requestId = `push_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const timer = window.setTimeout(() => {
      if (pendingPushRequests.has(requestId)) {
        pendingPushRequests.delete(requestId);
        resolve({
          ok: false,
          error: 'Timeout menghubungi izin Push Browser/PWA utama.',
        });
      }
    }, 12000);

    pendingPushRequests.set(requestId, (res) => {
      window.clearTimeout(timer);
      resolve(res);
    });

    try {
      window.parent.postMessage(
        {
          type: 'MFX_BRIDGE_PUSH_ACTION',
          requestId,
          enable,
        },
        '*'
      );
    } catch (err: any) {
      window.clearTimeout(timer);
      pendingPushRequests.delete(requestId);
      resolve({
        ok: false,
        error: err?.message || 'Gagal meneruskan permintaan Push ke Browser/PWA.',
      });
    }
  });
}

let originsPreconnected = false;

/**
 * Lightweight zero-CPU connection warmup (DNS + TLS preconnect) for server switcher hosts.
 */
export function preconnectServerOrigins(): void {
  if (typeof document === 'undefined' || originsPreconnected) return;
  originsPreconnected = true;
  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  for (const srv of MASTERFX_SERVERS) {
    if (srv.host === currentHost) continue;
    try {
      const dnsLink = document.createElement('link');
      dnsLink.rel = 'dns-prefetch';
      dnsLink.href = srv.url;
      document.head.appendChild(dnsLink);

      const preconnectLink = document.createElement('link');
      preconnectLink.rel = 'preconnect';
      preconnectLink.href = srv.url;
      preconnectLink.crossOrigin = 'anonymous';
      document.head.appendChild(preconnectLink);
    } catch {
      // ignore
    }
  }
}

let appReadyNotified = false;

/**
 * Signals host iframe container that React UI inside the server iframe has mounted and painted.
 */
export function notifyHostBridgeAppReady(): void {
  if (typeof window === 'undefined' || appReadyNotified) return;
  if (!isRunningInHostBridgeIframe()) return;
  appReadyNotified = true;
  try {
    window.parent.postMessage(
      {
        type: 'MFX_BRIDGE_APP_READY',
        serverId: getHostBridgeServerId(),
        origin: window.location.origin,
      },
      '*'
    );
  } catch {
    // ignore
  }
}

export function installChildRightEdgeObstacleReporter(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }
  if (!isRunningInHostBridgeIframe()) {
    return () => {};
  }

  let rafId = 0;
  let lastSerialized = '';

  const reportNow = () => {
    rafId = 0;
    const rects = collectRightEdgeObstructions(document);
    const serialized = JSON.stringify(rects);
    if (serialized === lastSerialized) return;
    lastSerialized = serialized;
    try {
      window.parent.postMessage(
        {
          type: 'MFX_BRIDGE_UI_OBSTRUCTIONS',
          serverId: getHostBridgeServerId(),
          rects,
        },
        '*'
      );
    } catch {
      // ignore
    }
  };

  const scheduleReport = () => {
    if (rafId) return;
    rafId = window.requestAnimationFrame(reportNow);
  };

  scheduleReport();

  const mutationObserver = new MutationObserver((mutations) => {
    const hasRelevantMutation = mutations.some((m) => {
      const target = m.target as Element | null;
      return !(target && (target.id === 'btn_server_iframe_edge_handle' || target.closest?.('#btn_server_iframe_edge_handle')));
    });
    if (hasRelevantMutation) {
      scheduleReport();
    }
  });

  if (document.body) {
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['style', 'class', 'aria-hidden', 'hidden'],
    });
  }

  let resizeObserver: ResizeObserver | null = null;
  if (typeof ResizeObserver !== 'undefined' && document.body) {
    resizeObserver = new ResizeObserver(() => scheduleReport());
    resizeObserver.observe(document.body);
  }

  window.addEventListener('resize', scheduleReport);
  window.addEventListener('scroll', scheduleReport, { passive: true, capture: true });
  const intervalId = window.setInterval(scheduleReport, 400);

  return () => {
    if (rafId) window.cancelAnimationFrame(rafId);
    mutationObserver.disconnect();
    resizeObserver?.disconnect();
    window.removeEventListener('resize', scheduleReport);
    window.removeEventListener('scroll', scheduleReport, true);
    window.clearInterval(intervalId);
  };
}
