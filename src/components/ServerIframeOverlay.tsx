import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import {
  CheckCircle2,
  Home,
  Loader2,
  RefreshCw,
  Server,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  buildServerIframeUrl,
  cancelPreloadingIframeServer,
  collectBrowserBridgeSnapshot,
  detectHostStandalonePwa,
  dispatchBridgeStorageUpdated,
  getBridgeAuthTokenInMemory,
  installHostStorageBridge,
  isCriticalAccountKey,
  isSyncableStorageKey,
  isTrustedMasterFxOrigin,
  MASTERFX_SERVERS,
  MasterFxServerItem,
  mergeBridgeStorageValue,
  notifyBridgeAuthLogoutLocal,
  notifyBridgeAuthTokenLocal,
  OPEN_SERVER_SWITCHER_EVENT,
  postHostKeyUpdateToTabs,
  preconnectServerOrigins,
  RightEdgeObstructionBand,
  runWithBridgeSyncSuppressed,
  ServerPreloadStatus,
  setActiveIframeServer,
  setServerPreloadStatus,
  startPreloadingIframeServer,
  subscribeHostKeyUpdates,
  subscribeServerPreloadStatus,
} from '../services/serverBridgeService';
import { authApi, getAuthMemoryToken } from '../services/authService';
import { flushDirtyUserState } from '../services/userStateSync';
import { notificationService } from '../services/notificationService';
import {
  fetchServerStatuses,
  reportServerLimitDown,
  SERVER_STATUS_UPDATED_EVENT,
  type ServerStatusItem,
  type ServerStatusResponse,
} from '../services/cloudflareAnalyticsService';
import { MasterFxBrandLogo } from './MasterFxBrandLogo';

const NO_BLUR_STYLE: React.CSSProperties = {
  backdropFilter: 'none',
  WebkitBackdropFilter: 'none',
};

const PAINT_SETTLE_FALLBACK_MS = 650;
const SWITCH_TIMEOUT_MS = 9500;

interface ServerIframeOverlayProps {
  activeServer: MasterFxServerItem | null;
  preloadServer: MasterFxServerItem | null;
}

interface ServerFrameStatus {
  isAppReady: boolean;
  loadTimedOut: boolean;
  syncedKeysCount: number;
}

interface ServerIframeInstanceProps {
  server: MasterFxServerItem;
  visible: boolean;
  hasActiveSibling: boolean;
  reloadNonce: number;
  onReloadRequest: (serverId: string) => void;
  onExitToHost: () => void;
  onForceOpenServer: (nextServer: MasterFxServerItem) => void;
  onClosePanel: () => void;
  onReadyStateChange: (serverId: string, ready: boolean) => void;
  onFrameStatusChange: (serverId: string, status: ServerFrameStatus) => void;
  onIframeObstructionsChange: (serverId: string, bands: RightEdgeObstructionBand[]) => void;
  onRelayKeyUpdate?: (
    sourceServerId: string,
    payload: { storage: 'local' | 'session'; key: string; value: string | null }
  ) => void;
  onRelayAuthUpdate?: (sourceServerId: string, token: string) => void;
  onRelayAuthLogout?: (sourceServerId: string) => void;
  registerContentWindow?: (serverId: string, win: Window | null) => void;
}

const ServerIframeInstance: React.FC<ServerIframeInstanceProps> = ({
  server,
  visible,
  hasActiveSibling,
  reloadNonce,
  onReloadRequest,
  onExitToHost,
  onForceOpenServer,
  onClosePanel,
  onReadyStateChange,
  onFrameStatusChange,
  onIframeObstructionsChange,
  onRelayKeyUpdate,
  onRelayAuthUpdate,
  onRelayAuthLogout,
  registerContentWindow,
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const hadCriticalUpdateRef = useRef<boolean>(false);
  const paintFallbackTimerRef = useRef<number | null>(null);

  const [isLoaded, setIsLoaded] = useState<boolean>(false);
  const [isAppReady, setIsAppReady] = useState<boolean>(false);
  const [isBridgeConnected, setIsBridgeConnected] = useState<boolean>(false);
  const [loadTimedOut, setLoadTimedOut] = useState<boolean>(false);
  const [syncedKeysCount, setSyncedKeysCount] = useState<number>(0);

  const isBridgeConnectedRef = useRef<boolean>(false);
  const cachedSnapRef = useRef<{
    snapshot: ReturnType<typeof collectBrowserBridgeSnapshot>;
    count: number;
    ts: number;
  } | null>(null);

  const isStandalonePwa = useMemo(() => detectHostStandalonePwa(), []);
  const serverOrigin = useMemo(() => {
    try {
      return new URL(server.url).origin;
    } catch {
      return '';
    }
  }, [server.url]);

  const iframeSrc = useMemo(() => {
    const base = buildServerIframeUrl(server, isStandalonePwa);
    if (reloadNonce === 0) return base;
    const u = new URL(base);
    u.searchParams.set('_r', String(reloadNonce));
    return u.toString();
  }, [server, isStandalonePwa, reloadNonce]);

  const clearPaintTimer = useCallback(() => {
    if (paintFallbackTimerRef.current !== null) {
      window.clearTimeout(paintFallbackTimerRef.current);
      paintFallbackTimerRef.current = null;
    }
  }, []);

  const markAppReady = useCallback(() => {
    clearPaintTimer();
    setIsLoaded(true);
    setIsAppReady(true);
    setLoadTimedOut(false);
    onReadyStateChange(server.id, true);
  }, [clearPaintTimer, onReadyStateChange, server.id]);

  const schedulePaintFallback = useCallback(() => {
    clearPaintTimer();
    paintFallbackTimerRef.current = window.setTimeout(() => {
      paintFallbackTimerRef.current = null;
      markAppReady();
    }, PAINT_SETTLE_FALLBACK_MS);
  }, [clearPaintTimer, markAppReady]);

  const buildCurrentSnapshot = useCallback((forceFresh = false) => {
    const now = Date.now();
    if (!forceFresh && cachedSnapRef.current && now - cachedSnapRef.current.ts < 1500) {
      return cachedSnapRef.current;
    }
    const notifState = notificationService.getState();
    const snapshot = collectBrowserBridgeSnapshot({
      permission: notifState.permissionState,
      isPushSubscribed: notifState.isPushSubscribed,
      preferencesEnabled: notifState.preferences.enabled,
    });
    const count = Object.keys(snapshot.local).length + Object.keys(snapshot.session).length;
    const entry = { snapshot, count, ts: now };
    cachedSnapRef.current = entry;
    setSyncedKeysCount((prev) => (prev === count ? prev : count));
    return entry;
  }, []);

  const postSnapshotToIframe = useCallback(
    async (forceFresh = false, explicitOrigin?: string) => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      const targetOrigin =
        explicitOrigin && isTrustedMasterFxOrigin(explicitOrigin)
          ? explicitOrigin
          : serverOrigin && isTrustedMasterFxOrigin(serverOrigin)
            ? serverOrigin
            : '';
      if (!targetOrigin) return;

      let authToken = getAuthMemoryToken() || getBridgeAuthTokenInMemory();
      if (!authToken) {
        try {
          const bridge = await authApi.getBridgeToken();
          authToken = bridge.token || null;
        } catch {
          // User may not be logged in yet (e.g., AuthGate fallback)
          authToken = null;
        }
      }

      const { snapshot } = buildCurrentSnapshot(forceFresh);
      try {
        win.postMessage(
          {
            type: 'MFX_BRIDGE_SYNC_STATE',
            snapshot,
            ...(authToken ? { authToken } : {}),
          },
          targetOrigin
        );
      } catch {
        // ignore
      }
    },
    [buildCurrentSnapshot, serverOrigin]
  );

  // Re-sync the latest Home state & auth session whenever a warm/preloaded iframe becomes visible
  const prevVisibleRef = useRef<boolean>(visible);
  useEffect(() => {
    const becameVisible = visible && !prevVisibleRef.current;
    prevVisibleRef.current = visible;
    if (becameVisible && isBridgeConnectedRef.current) {
      cachedSnapRef.current = null;
      void flushDirtyUserState({ keepalive: true });
      void postSnapshotToIframe(true, serverOrigin);
    }
  }, [visible, postSnapshotToIframe, serverOrigin]);

  const handleExit = useCallback(() => {
    onClosePanel();
    onExitToHost();
    if (hadCriticalUpdateRef.current) {
      hadCriticalUpdateRef.current = false;
      window.location.reload();
    }
  }, [onClosePanel, onExitToHost]);

  // Report live frame status up to overlay container
  useEffect(() => {
    onFrameStatusChange(server.id, {
      isAppReady,
      loadTimedOut,
      syncedKeysCount,
    });
  }, [server.id, isAppReady, loadTimedOut, syncedKeysCount, onFrameStatusChange]);

  // Report live preload/ready status only after app UI inside iframe has actually painted
  useEffect(() => {
    if (visible) return;
    setServerPreloadStatus({
      serverId: server.id,
      phase: isAppReady ? 'ready' : loadTimedOut ? 'timeout' : 'loading',
      bridgeConnected: isBridgeConnected,
      syncedKeysCount,
    });
  }, [visible, server.id, isAppReady, loadTimedOut, isBridgeConnected, syncedKeysCount]);

  // Reset loading state whenever server or reloadNonce changes
  useEffect(() => {
    clearPaintTimer();
    isBridgeConnectedRef.current = false;
    cachedSnapRef.current = null;
    setIsLoaded(false);
    setIsAppReady(false);
    setIsBridgeConnected(false);
    setLoadTimedOut(false);
    onReadyStateChange(server.id, false);
    onIframeObstructionsChange(server.id, []);
    const rafId = window.requestAnimationFrame(() => {
      buildCurrentSnapshot(true);
    });

    const timer = window.setTimeout(() => {
      setLoadTimedOut((prev) => (prev ? prev : true));
    }, 12000);

    return () => {
      window.cancelAnimationFrame(rafId);
      clearPaintTimer();
      window.clearTimeout(timer);
    };
  }, [
    server.id,
    reloadNonce,
    buildCurrentSnapshot,
    clearPaintTimer,
    onReadyStateChange,
    onIframeObstructionsChange,
  ]);

  useEffect(() => {
    return () => {
      onReadyStateChange(server.id, false);
      onIframeObstructionsChange(server.id, []);
    };
  }, [server.id, onReadyStateChange, onIframeObstructionsChange]);

  // Register contentWindow for active frame status forwarding
  useEffect(() => {
    registerContentWindow?.(server.id, iframeRef.current?.contentWindow ?? null);
    return () => {
      registerContentWindow?.(server.id, null);
    };
  }, [server.id, reloadNonce, isLoaded, registerContentWindow]);

  // Listen to bridge messages from this server iframe
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const iframeWin = iframeRef.current?.contentWindow;
      if (!iframeWin || event.source !== iframeWin) return;
      if (event.origin && !isTrustedMasterFxOrigin(event.origin)) return;

      const data = event.data;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'MFX_BRIDGE_HELLO') {
        isBridgeConnectedRef.current = true;
        setIsLoaded(true);
        setIsBridgeConnected(true);
        setLoadTimedOut(false);
        const replyOrigin =
          event.origin && event.origin === serverOrigin && isTrustedMasterFxOrigin(event.origin)
            ? event.origin
            : undefined;
        void postSnapshotToIframe(true, replyOrigin);
        schedulePaintFallback();
        return;
      }

      if (data.type === 'MFX_BRIDGE_AUTH_UPDATE') {
        if (
          event.origin &&
          event.origin === serverOrigin &&
          isTrustedMasterFxOrigin(event.origin) &&
          typeof data.authToken === 'string' &&
          data.authToken.length >= 20
        ) {
          onRelayAuthUpdate?.(server.id, data.authToken);
        }
        return;
      }

      if (data.type === 'MFX_BRIDGE_AUTH_LOGOUT') {
        if (event.origin && event.origin === serverOrigin && isTrustedMasterFxOrigin(event.origin)) {
          onRelayAuthLogout?.(server.id);
        }
        return;
      }

      if (data.type === 'MFX_BRIDGE_REPORT_SERVER_DOWN') {
        if (event.origin && event.origin === serverOrigin && isTrustedMasterFxOrigin(event.origin)) {
          void reportServerLimitDown({
            domain: server.host,
            httpStatus: typeof data.httpStatus === 'number' ? data.httpStatus : 429,
            errorCode: data.errorCode ?? null,
            reason: typeof data.reason === 'string' ? data.reason : `Limit Cloudflare Workers (${server.host})`,
            creditExhausted: data.creditExhausted !== false,
            viaHostRelay: true,
          });
        }
        return;
      }

      if (data.type === 'MFX_BRIDGE_APP_READY') {
        isBridgeConnectedRef.current = true;
        setIsBridgeConnected(true);
        markAppReady();
        return;
      }

      if (data.type === 'MFX_BRIDGE_UI_OBSTRUCTIONS' && Array.isArray(data.rects)) {
        const offsetY = iframeRef.current?.getBoundingClientRect().top ?? 0;
        const bands: RightEdgeObstructionBand[] = [];
        for (const item of data.rects) {
          if (!item || typeof item !== 'object') continue;
          const top = Number(item.top);
          const bottom = Number(item.bottom);
          if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom <= top) continue;
          bands.push({
            top: top + offsetY,
            bottom: bottom + offsetY,
            priority: item.priority === 'soft' ? 'soft' : 'hard',
          });
        }
        onIframeObstructionsChange(server.id, bands);
        return;
      }

      if (data.type === 'MFX_BRIDGE_KEY_UPDATE') {
        const key = typeof data.key === 'string' ? data.key : '';
        if (!isSyncableStorageKey(key)) return;
        const storageKind: 'local' | 'session' =
          data.storage === 'session' ? 'session' : 'local';
        const storageObj =
          storageKind === 'session' ? window.sessionStorage : window.localStorage;
        try {
          let nextRelayValue: string | null = null;
          let changed = false;
          runWithBridgeSyncSuppressed(() => {
            if (data.value === null || data.value === undefined) {
              if (storageObj.getItem(key) !== null) {
                storageObj.removeItem(key);
                changed = true;
              }
              nextRelayValue = null;
            } else {
              const prev = storageObj.getItem(key);
              const rawIncoming = String(data.value);
              const merged =
                storageKind === 'session'
                  ? rawIncoming
                  : mergeBridgeStorageValue(key, prev, rawIncoming);
              if (prev !== merged) {
                storageObj.setItem(key, merged);
                changed = true;
              }
              nextRelayValue = merged;
            }
          });
          cachedSnapRef.current = null;
          if (changed) {
            dispatchBridgeStorageUpdated([key]);
            if (isCriticalAccountKey(key)) {
              hadCriticalUpdateRef.current = true;
            }
            onRelayKeyUpdate?.(server.id, {
              storage: storageKind,
              key,
              value: nextRelayValue,
            });
          }
        } catch {
          // ignore
        }
        return;
      }

      if (data.type === 'MFX_BRIDGE_PRELOAD_SERVER') {
        const targetId = typeof data.serverId === 'string' ? data.serverId : '';
        const matched = MASTERFX_SERVERS.find((s) => s.id === targetId);
        if (matched) {
          startPreloadingIframeServer(matched);
        }
        return;
      }

      if (data.type === 'MFX_BRIDGE_CANCEL_PRELOAD') {
        const targetId = typeof data.serverId === 'string' ? data.serverId : undefined;
        cancelPreloadingIframeServer(targetId);
        return;
      }

      if (data.type === 'MFX_BRIDGE_SWITCH_SERVER') {
        const targetId = typeof data.serverId === 'string' ? data.serverId : '';
        const matched = MASTERFX_SERVERS.find((s) => s.id === targetId);
        if (matched) {
          onClosePanel();
          onForceOpenServer(matched);
        }
        return;
      }

      if (data.type === 'MFX_BRIDGE_EXIT_IFRAME') {
        handleExit();
        return;
      }

      if (data.type === 'MFX_BRIDGE_PUSH_ACTION' && typeof data.requestId === 'string') {
        const reqId = data.requestId;
        const wantEnable = Boolean(data.enable);
        void (async () => {
          let ok = false;
          let error: string | undefined;
          try {
            if (wantEnable) {
              const res = await notificationService.enablePushNotifications(true);
              ok = res.ok;
              error = res.error;
              if (res.ok && !notificationService.getState().preferences.enabled) {
                await notificationService.updatePreferences({ enabled: true });
              }
            } else {
              await notificationService.updatePreferences({ enabled: false });
              ok = true;
            }
          } catch (err: any) {
            ok = false;
            error = err?.message || 'Gagal mengatur Push Notifikasi di Browser/PWA.';
          }

          const latestSnap = buildCurrentSnapshot();
          try {
            iframeWin.postMessage(
              {
                type: 'MFX_BRIDGE_PUSH_RESULT',
                requestId: reqId,
                ok,
                error,
                capabilities: latestSnap.snapshot.capabilities,
              },
              '*'
            );
          } catch {
            // ignore
          }
        })();
      }
    };

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [
    buildCurrentSnapshot,
    handleExit,
    markAppReady,
    onClosePanel,
    onForceOpenServer,
    onIframeObstructionsChange,
    onRelayAuthLogout,
    onRelayAuthUpdate,
    onRelayKeyUpdate,
    postSnapshotToIframe,
    schedulePaintFallback,
    server.id,
    serverOrigin,
  ]);

  // Keep iframe synced if host push state updates
  useEffect(() => {
    const unsub = notificationService.subscribe(() => {
      const win = iframeRef.current?.contentWindow;
      if (!win) return;
      const { snapshot } = buildCurrentSnapshot();
      try {
        win.postMessage(
          {
            type: 'MFX_BRIDGE_HOST_STATUS',
            capabilities: snapshot.capabilities,
          },
          '*'
        );
      } catch {
        // ignore
      }
    });
    return unsub;
  }, [buildCurrentSnapshot]);

  // Compositor-friendly z-index & smooth opacity crossfade:
  // - Active frame sits at z-[9999] opacity-100
  // - Background/preloading frame sits at z-[9998] (if sibling active) or z-[110]
  //   with opacity-0 pointer-events-none so the browser renders and paints it before reveal
  const containerClassName = visible
    ? "fixed inset-0 z-[9999] flex flex-col bg-[#ffffff] dark:bg-[#131722] text-[#131722] dark:text-[#e5e5e5] font-['Plus_Jakarta_Sans',sans-serif] select-none opacity-100 transition-opacity duration-200"
    : hasActiveSibling
      ? 'fixed inset-0 z-[9998] flex flex-col opacity-0 pointer-events-none select-none transition-opacity duration-200'
      : 'fixed inset-0 z-[110] flex flex-col opacity-0 pointer-events-none select-none transition-opacity duration-200';

  return (
    <div
      id={visible ? 'masterfx_server_iframe_host' : `masterfx_server_iframe_preload_${server.id}`}
      aria-hidden={!visible}
      className={containerClassName}
    >
      {/* Full-Screen Server Iframe */}
      <iframe
        ref={iframeRef}
        key={`${server.id}:${reloadNonce}`}
        src={iframeSrc}
        title={`MasterFX ${server.label}`}
        onLoad={() => {
          setIsLoaded(true);
          setLoadTimedOut(false);
          if (!isBridgeConnectedRef.current) {
            void postSnapshotToIframe(false, serverOrigin);
            window.setTimeout(() => {
              if (!isBridgeConnectedRef.current) {
                void postSnapshotToIframe(false, serverOrigin);
              }
            }, 350);
          }
          schedulePaintFallback();
          registerContentWindow?.(server.id, iframeRef.current?.contentWindow ?? null);
        }}
        allow="clipboard-read; clipboard-write; fullscreen; autoplay; geolocation"
        className="w-full h-full flex-1 border-0 block bg-[#ffffff] dark:bg-[#131722]"
      />

      {/* Initial Connecting Overlay (shown only if user forced entry before background render finished) */}
      {visible && (
        <AnimatePresence>
          {!isAppReady && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="absolute inset-0 z-20 flex items-center justify-center p-5 bg-[#ffffff] dark:bg-[#131722]"
            >
              <div className="w-full max-w-sm rounded-3xl fintech-card p-5 text-center space-y-4">
                <div className="flex flex-col items-center gap-2.5">
                  <div className="relative w-14 h-14 rounded-2xl fintech-subcard flex items-center justify-center">
                    <MasterFxBrandLogo size="md" rounded="none" showBg={false} tight />
                    {!loadTimedOut && (
                      <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#ea580c] text-[#ffffff] flex items-center justify-center">
                        <Loader2 className="w-3 h-3 animate-spin" />
                      </span>
                    )}
                  </div>

                  <div>
                    <span className="text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c] block">
                      {loadTimedOut ? 'KONEKSI SERVER LAMBAT' : 'MEMUAT SERVER'}
                    </span>
                    <h2 className="text-base font-black tracking-tight text-[#131722] dark:text-[#e5e5e5] mt-0.5">
                      {server.label}
                    </h2>
                  </div>
                </div>

                <div className="rounded-2xl fintech-subcard px-3.5 py-2.5 text-[11px] text-[#737373] dark:text-[#8a8a8a] leading-relaxed flex items-center justify-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>
                    {loadTimedOut
                      ? 'Server belum merespons. Anda dapat mencoba ulang atau kembali ke Home.'
                      : `Menyiapkan tampilan & akun (${syncedKeysCount} item)...`}
                  </span>
                </div>

                {loadTimedOut && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={handleExit}
                      className="h-10 rounded-full fintech-pill-inactive text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-colors"
                    >
                      <Home className="w-3.5 h-3.5" />
                      <span>Home</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setLoadTimedOut(false);
                        setIsLoaded(false);
                        setIsAppReady(false);
                        onReadyStateChange(server.id, false);
                        onReloadRequest(server.id);
                      }}
                      className="h-10 rounded-full fintech-pill-active text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-colors"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Muat Ulang</span>
                    </button>
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      )}
    </div>
  );
};

export const ServerIframeOverlay: React.FC<ServerIframeOverlayProps> = ({
  activeServer,
  preloadServer,
}) => {
  const frameWindowsRef = useRef<Map<string, Window | null>>(new Map());
  const readyMapRef = useRef<Record<string, boolean>>({});
  const [readyVersion, setReadyVersion] = useState<number>(0);

  const [isPanelOpen, setIsPanelOpen] = useState<boolean>(false);
  const [reloadNonceMap, setReloadNonceMap] = useState<Record<string, number>>({});
  const [frameStatusMap, setFrameStatusMap] = useState<Record<string, ServerFrameStatus>>({});
  const [, setIframeObstructionsMap] = useState<
    Record<string, RightEdgeObstructionBand[]>
  >({});

  const [serverStatusMap, setServerStatusMap] = useState<Record<string, ServerStatusItem>>({});

  // Allow Profile menu or alerts to open the server switcher drawer without any floating edge handle
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOpen = () => setIsPanelOpen(true);
    window.addEventListener(OPEN_SERVER_SWITCHER_EVENT, handleOpen);
    return () => window.removeEventListener(OPEN_SERVER_SWITCHER_EVENT, handleOpen);
  }, []);

  // Load real-time server status from DB whenever the switcher drawer opens
  useEffect(() => {
    if (!isPanelOpen) return;
    let active = true;
    const apply = (items: ServerStatusItem[]) => {
      if (!active) return;
      const next: Record<string, ServerStatusItem> = {};
      for (const item of items) next[item.serverId] = item;
      setServerStatusMap(next);
    };
    void fetchServerStatuses(false)
      .then((res) => {
        if (Array.isArray(res?.servers)) apply(res.servers);
      })
      .catch(() => {});

    const onUpdated = (evt: Event) => {
      const detail = (evt as CustomEvent<ServerStatusResponse>)?.detail;
      if (detail && Array.isArray(detail.servers)) apply(detail.servers);
    };
    window.addEventListener(SERVER_STATUS_UPDATED_EVENT, onUpdated);
    return () => {
      active = false;
      window.removeEventListener(SERVER_STATUS_UPDATED_EVENT, onUpdated);
    };
  }, [isPanelOpen]);

  // Bounded warm pool (max 1 recently active inactive server while in server mode, 0 when on Home)
  const [warmInactiveServer, setWarmInactiveServer] = useState<MasterFxServerItem | null>(null);
  const prevActiveServerRef = useRef<MasterFxServerItem | null>(activeServer);

  // Target server queued for smooth background preload before switching from drawer
  const [pendingSwitchServer, setPendingSwitchServer] = useState<MasterFxServerItem | null>(null);

  useEffect(() => {
    const prev = prevActiveServerRef.current;
    if (!activeServer) {
      // Returned to Home: release background iframe so Home performance stays zero-overhead
      setWarmInactiveServer(null);
      setPendingSwitchServer(null);
      readyMapRef.current = {};
      if (prev) {
        setIsPanelOpen(false);
      }
    } else if (prev && prev.id !== activeServer.id) {
      // Ask the leaving server iframe to flush any pending unsaved state immediately
      const prevWin = frameWindowsRef.current.get(prev.id);
      if (prevWin) {
        try {
          prevWin.postMessage({ type: 'MFX_BRIDGE_FLUSH_REQUEST' }, new URL(prev.url).origin);
        } catch {
          // ignore
        }
      }
      setWarmInactiveServer(prev);
      setPendingSwitchServer((cur) => (cur?.id === activeServer.id ? null : cur));
      setIsPanelOpen(false);
    } else if (!prev && activeServer) {
      setIsPanelOpen(false);
    } else if (warmInactiveServer?.id === activeServer.id) {
      setWarmInactiveServer(null);
    }
    prevActiveServerRef.current = activeServer;
  }, [activeServer, warmInactiveServer?.id]);

  // Preconnect origins when drawer opens (zero CPU cost)
  useEffect(() => {
    if (isPanelOpen) {
      preconnectServerOrigins();
    }
  }, [isPanelOpen]);

  const registerContentWindow = useCallback((serverId: string, win: Window | null) => {
    if (win) {
      frameWindowsRef.current.set(serverId, win);
    } else {
      frameWindowsRef.current.delete(serverId);
    }
  }, []);

  const handleRelayKeyUpdate = useCallback(
    (
      sourceServerId: string,
      payload: { storage: 'local' | 'session'; key: string; value: string | null }
    ) => {
      frameWindowsRef.current.forEach((win, targetServerId) => {
        if (!win || targetServerId === sourceServerId) return;
        try {
          win.postMessage(
            {
              type: 'MFX_BRIDGE_KEY_UPDATE',
              storage: payload.storage,
              key: payload.key,
              value: payload.value,
            },
            '*'
          );
        } catch {
          // ignore
        }
      });
      if (payload.storage === 'local') {
        postHostKeyUpdateToTabs(payload);
      }
    },
    []
  );

  const handleRelayAuthUpdate = useCallback((sourceServerId: string, token: string) => {
    notifyBridgeAuthTokenLocal(token);
    frameWindowsRef.current.forEach((win, targetServerId) => {
      if (!win || targetServerId === sourceServerId) return;
      const targetSrv = MASTERFX_SERVERS.find((s) => s.id === targetServerId);
      if (!targetSrv) return;
      try {
        win.postMessage(
          { type: 'MFX_BRIDGE_AUTH_UPDATE', authToken: token },
          new URL(targetSrv.url).origin
        );
      } catch {
        // ignore
      }
    });
  }, []);

  const handleRelayAuthLogout = useCallback((sourceServerId: string) => {
    notifyBridgeAuthLogoutLocal();
    frameWindowsRef.current.forEach((win, targetServerId) => {
      if (!win || targetServerId === sourceServerId) return;
      const targetSrv = MASTERFX_SERVERS.find((s) => s.id === targetServerId);
      if (!targetSrv) return;
      try {
        win.postMessage({ type: 'MFX_BRIDGE_AUTH_LOGOUT' }, new URL(targetSrv.url).origin);
      } catch {
        // ignore
      }
    });
  }, []);

  // Sync changes made directly on Home (or another same-origin tab) to all mounted server iframes
  useEffect(() => {
    installHostStorageBridge();
    return subscribeHostKeyUpdates((payload) => {
      frameWindowsRef.current.forEach((win) => {
        if (!win) return;
        try {
          win.postMessage(
            {
              type: 'MFX_BRIDGE_KEY_UPDATE',
              storage: payload.storage,
              key: payload.key,
              value: payload.value,
            },
            '*'
          );
        } catch {
          // ignore
        }
      });
    });
  }, []);

  const handleReadyStateChange = useCallback((serverId: string, ready: boolean) => {
    if (Boolean(readyMapRef.current[serverId]) === ready) return;
    readyMapRef.current = { ...readyMapRef.current, [serverId]: ready };
    setReadyVersion((v) => v + 1);
  }, []);

  const handleFrameStatusChange = useCallback((serverId: string, status: ServerFrameStatus) => {
    setFrameStatusMap((prev) => {
      const cur = prev[serverId];
      if (
        cur &&
        cur.isAppReady === status.isAppReady &&
        cur.loadTimedOut === status.loadTimedOut &&
        cur.syncedKeysCount === status.syncedKeysCount
      ) {
        return prev;
      }
      return { ...prev, [serverId]: status };
    });
  }, []);

  const handleIframeObstructionsChange = useCallback(
    (serverId: string, bands: RightEdgeObstructionBand[]) => {
      setIframeObstructionsMap((prev) => {
        const cur = prev[serverId];
        if (
          cur &&
          cur.length === bands.length &&
          cur.every(
            (b, idx) =>
              b.top === bands[idx].top &&
              b.bottom === bands[idx].bottom &&
              b.priority === bands[idx].priority
          )
        ) {
          return prev;
        }
        return { ...prev, [serverId]: bands };
      });
    },
    []
  );

  // Auto-commit smooth switch the instant the background target finishes painting
  useEffect(() => {
    if (!pendingSwitchServer) return;
    if (readyMapRef.current[pendingSwitchServer.id]) {
      const target = pendingSwitchServer;
      setPendingSwitchServer(null);
      setIsPanelOpen(false);
      setActiveIframeServer(target);
      return;
    }
    const timeoutId = window.setTimeout(() => {
      setPendingSwitchServer((cur) => {
        if (cur && cur.id === pendingSwitchServer.id) {
          setIsPanelOpen(false);
          setActiveIframeServer(cur);
          return null;
        }
        return cur;
      });
    }, SWITCH_TIMEOUT_MS);
    return () => window.clearTimeout(timeoutId);
  }, [pendingSwitchServer, readyVersion]);

  // Forward preload status to currently visible child server iframe
  useEffect(() => {
    if (!activeServer) return;
    return subscribeServerPreloadStatus((status: ServerPreloadStatus | null) => {
      if (!status) return;
      const activeWin = frameWindowsRef.current.get(activeServer.id);
      if (!activeWin) return;
      try {
        activeWin.postMessage(
          {
            type: 'MFX_BRIDGE_PRELOAD_STATUS',
            status,
          },
          '*'
        );
      } catch {
        // ignore
      }
    });
  }, [activeServer]);

  const handleExitToHost = useCallback(() => {
    setIsPanelOpen(false);
    setPendingSwitchServer(null);
    setWarmInactiveServer(null);
    setActiveIframeServer(null);
  }, []);

  const handleRequestSwitchServer = useCallback((nextServer: MasterFxServerItem) => {
    // Flush dirty host state and ensure in-memory bridge token is ready before switching
    void flushDirtyUserState({ keepalive: true });
    if (!getAuthMemoryToken()) {
      void authApi.getBridgeToken().catch(() => {});
    }
    if (readyMapRef.current[nextServer.id]) {
      setIsPanelOpen(false);
      setPendingSwitchServer(null);
      setActiveIframeServer(nextServer);
      return;
    }
    setPendingSwitchServer(nextServer);
    startPreloadingIframeServer(nextServer);
  }, []);

  const handleForceOpenServer = useCallback((nextServer: MasterFxServerItem) => {
    void flushDirtyUserState({ keepalive: true });
    if (!getAuthMemoryToken()) {
      void authApi.getBridgeToken().catch(() => {});
    }
    setIsPanelOpen(false);
    setPendingSwitchServer(null);
    setActiveIframeServer(nextServer);
  }, []);

  const handleCancelPendingSwitch = useCallback(() => {
    setPendingSwitchServer((cur) => {
      if (cur) {
        cancelPreloadingIframeServer(cur.id);
      }
      return null;
    });
  }, []);

  const handleClosePanel = useCallback(() => {
    setIsPanelOpen(false);
  }, []);

  const handleReloadServerById = useCallback(
    (serverId: string) => {
      handleReadyStateChange(serverId, false);
      setReloadNonceMap((prev) => ({
        ...prev,
        [serverId]: (prev[serverId] || 0) + 1,
      }));
    },
    [handleReadyStateChange]
  );

  const handleReloadCurrent = useCallback(() => {
    setIsPanelOpen(false);
    handleCancelPendingSwitch();
    if (activeServer) {
      handleReloadServerById(activeServer.id);
      return;
    }
    window.location.reload();
  }, [activeServer, handleCancelPendingSwitch, handleReloadServerById]);

  const handleSelectServerFromPanel = useCallback(
    (nextServer: MasterFxServerItem) => {
      if (activeServer && nextServer.id === activeServer.id) {
        setIsPanelOpen(false);
        handleCancelPendingSwitch();
        handleReloadServerById(activeServer.id);
        return;
      }

      const isAlreadyPreparing =
        pendingSwitchServer?.id === nextServer.id ||
        (!activeServer && preloadServer?.id === nextServer.id);

      if (isAlreadyPreparing) {
        setIsPanelOpen(false);
        handleForceOpenServer(nextServer);
        return;
      }

      handleRequestSwitchServer(nextServer);
    },
    [
      activeServer,
      handleCancelPendingSwitch,
      handleForceOpenServer,
      handleReloadServerById,
      handleRequestSwitchServer,
      pendingSwitchServer?.id,
      preloadServer?.id,
    ]
  );

  // ESC closes quick server switcher drawer
  useEffect(() => {
    if (!isPanelOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsPanelOpen(false);
        handleCancelPendingSwitch();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPanelOpen, handleCancelPendingSwitch]);

  const frames = useMemo(() => {
    const list: Array<{ server: MasterFxServerItem; visible: boolean }> = [];
    const seen = new Set<string>();

    if (activeServer) {
      list.push({ server: activeServer, visible: true });
      seen.add(activeServer.id);
    }

    if (preloadServer && !seen.has(preloadServer.id)) {
      list.push({ server: preloadServer, visible: false });
      seen.add(preloadServer.id);
    }

    if (pendingSwitchServer && !seen.has(pendingSwitchServer.id)) {
      list.push({ server: pendingSwitchServer, visible: false });
      seen.add(pendingSwitchServer.id);
    }

    // Keep at most 1 recently used inactive server warm (only when no third preload server is occupying the slot)
    if (activeServer && warmInactiveServer && !seen.has(warmInactiveServer.id) && list.length < 2) {
      list.push({ server: warmInactiveServer, visible: false });
      seen.add(warmInactiveServer.id);
    }

    return list;
  }, [activeServer, preloadServer, pendingSwitchServer, warmInactiveServer]);

  if (typeof document === 'undefined') return null;

  const hasActiveSibling = Boolean(activeServer);
  const activeStatus = activeServer ? frameStatusMap[activeServer.id] : undefined;
  const activeSyncedKeysCount = activeStatus?.syncedKeysCount ?? 0;

  const pendingTargetServer = pendingSwitchServer || (!activeServer ? preloadServer : null);
  const pendingTargetLabel = pendingTargetServer?.label ?? null;

  const activeLabel = activeServer ? activeServer.label : 'HOME (UTAMA)';

  return createPortal(
    <>
      {/* Background / Active Server Iframe Instances */}
      {frames.map((item) => (
        <ServerIframeInstance
          key={item.server.id}
          server={item.server}
          visible={item.visible}
          hasActiveSibling={hasActiveSibling}
          reloadNonce={reloadNonceMap[item.server.id] || 0}
          onReloadRequest={handleReloadServerById}
          onExitToHost={handleExitToHost}
          onForceOpenServer={handleForceOpenServer}
          onClosePanel={handleClosePanel}
          onReadyStateChange={handleReadyStateChange}
          onFrameStatusChange={handleFrameStatusChange}
          onIframeObstructionsChange={handleIframeObstructionsChange}
          onRelayKeyUpdate={handleRelayKeyUpdate}
          onRelayAuthUpdate={handleRelayAuthUpdate}
          onRelayAuthLogout={handleRelayAuthLogout}
          registerContentWindow={registerContentWindow}
        />
      ))}

      {/* Quick Server Switcher Bottom Sheet (opened from Profile menu) */}
      <AnimatePresence>
        {isPanelOpen && (
          <div
            id="server_iframe_drawer_wrapper"
            role="dialog"
            aria-modal="true"
            aria-labelledby="server_iframe_drawer_title"
            className="fixed inset-0 z-[10005] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
          >
            {/* Backdrop Overlay */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => {
                setIsPanelOpen(false);
                handleCancelPendingSwitch();
              }}
              className="fixed inset-0 bg-[#131722]/55 cursor-pointer"
            />

            {/* Sliding Bottom Sheet Drawer */}
            <motion.div
              id="server_iframe_drawer_container"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 360, mass: 0.9 }}
              onClick={(e) => e.stopPropagation()}
              className="relative w-full max-w-xl md:max-w-2xl mx-auto fintech-sheet border-t border-x sm:border-b flex flex-col rounded-t-3xl sm:rounded-3xl sm:mb-4 overflow-hidden z-10"
            >
              {/* Subtle Institutional Micro-Grid */}

              {/* Floating Split-Capsule Header Bar */}
              <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
                <div
                  className="pointer-events-auto relative h-[52px] pl-3 pr-5 py-[5px] rounded-full fintech-capsule flex items-center gap-3 min-w-0 text-left"
                  style={NO_BLUR_STYLE}
                >
                  <div className="w-[26px] h-[26px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
                    <Server className="w-5 h-5" strokeWidth={1.35} />
                  </div>
                  <div className="min-w-0 text-left">
                    <span className="text-[9.5px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                      NODE SERVER AKTIF
                    </span>
                    <h3
                      id="server_iframe_drawer_title"
                      className="text-[14px] sm:text-[15px] font-black font-sans text-[#131722] dark:text-[#e5e5e5] tracking-tight uppercase truncate leading-tight"
                    >
                      {activeLabel}
                    </h3>
                  </div>
                </div>

                <div className="pointer-events-auto flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleReloadCurrent}
                    style={NO_BLUR_STYLE}
                    aria-label="Muat ulang server"
                    title="Muat Ulang Server"
                    className="relative w-[50px] h-[50px] rounded-full flex items-center justify-center fintech-capsule hover:border-[#ea580c] text-[#404040] dark:text-[#e5e5e5] hover:text-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
                  >
                    <RefreshCw className="w-4 h-4" strokeWidth={1.4} />
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setIsPanelOpen(false);
                      handleCancelPendingSwitch();
                    }}
                    style={NO_BLUR_STYLE}
                    aria-label="Tutup panel server"
                    title="Tutup Panel Server"
                    className="relative w-[50px] h-[50px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#737373] dark:text-[#8a8a8a] hover:text-[#ffffff] hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
                  >
                    <X className="w-4 h-4" strokeWidth={1.4} />
                  </button>
                </div>
              </header>

              {/* Sheet Body (with clearance for floating footer capsules) */}
              <div
                className="relative z-10 px-3.5 sm:px-4 pt-[76px] space-y-3"
                style={{ paddingBottom: 'calc(72px + max(12px, env(safe-area-inset-bottom, 12px)))' }}
              >
                {/* Home Sync Banner */}
                <div className="rounded-2xl fintech-subcard px-3.5 py-3 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {pendingTargetLabel ? (
                      <Loader2 className="w-4 h-4 text-[#ea580c] animate-spin shrink-0" />
                    ) : (
                      <CheckCircle2
                        className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                        strokeWidth={1.75}
                      />
                    )}
                    <span className="font-semibold text-[#131722] dark:text-[#e5e5e5] truncate">
                      {pendingTargetLabel
                        ? `Menyiapkan ${pendingTargetLabel} di latar belakang...`
                        : activeServer
                          ? 'Terhubung ke Home'
                          : 'Server Utama Aktif'}
                    </span>
                  </div>
                  <span className="font-mono-num text-[11.5px] font-medium text-[#737373] dark:text-[#8a8a8a] shrink-0">
                    {activeServer ? `${activeSyncedKeysCount} data` : 'Siap'}
                  </span>
                </div>

                {/* Clean 2x2 Server Grid */}
                <div className="grid grid-cols-2 gap-2.5">
                  {MASTERFX_SERVERS.map((srv) => {
                    const active = activeServer?.id === srv.id;
                    const isPreparing =
                      pendingSwitchServer?.id === srv.id ||
                      (!activeServer && preloadServer?.id === srv.id);
                    const st = serverStatusMap[srv.id];
                    const isDown = Boolean(
                      st && (st.isDown || st.status === 'down' || st.creditExhausted)
                    );
                    const isOnline = !isDown && st?.status === 'online';

                    return (
                      <button
                        key={srv.id}
                        type="button"
                        title={
                          isPreparing
                            ? `Menyiapkan ${srv.label}... ketuk lagi untuk langsung buka`
                            : isDown
                              ? `${srv.label} (Down)`
                              : `Pilih ${srv.label}`
                        }
                        aria-label={isDown ? `${srv.label} Down` : srv.label}
                        aria-pressed={active || isPreparing}
                        onClick={() => handleSelectServerFromPanel(srv)}
                        className={`h-[64px] px-3 rounded-2xl border flex flex-col items-center justify-center gap-1 transition-colors select-none cursor-pointer active:scale-[0.98] ${
                          active
                            ? isDown
                              ? 'border-red-500 bg-red-500/15 text-[#131722] dark:text-white'
                              : 'fintech-pill-active'
                            : isDown
                              ? 'border-red-500/45 bg-red-500/5 hover:border-red-500 text-[#131722] dark:text-[#e5e5e5]'
                              : isPreparing
                                ? 'bg-[#ea580c]/10 border-[#ea580c] text-[#ea580c] dark:text-[#fb923c]'
                                : 'fintech-subcard hover:border-[#ea580c] text-[#131722] dark:text-[#e5e5e5]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-1.5 text-[13.5px] font-bold tracking-tight whitespace-nowrap leading-none">
                          {isPreparing && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                          <span>{srv.label}</span>
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-semibold leading-none ${
                            isDown
                              ? 'text-red-600 dark:text-red-400'
                              : isOnline
                                ? active
                                  ? 'opacity-90'
                                  : 'text-emerald-600 dark:text-emerald-400'
                                : 'opacity-65'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              isDown
                                ? 'bg-red-500'
                                : isOnline
                                  ? active
                                    ? 'bg-current'
                                    : 'bg-emerald-500'
                                  : 'bg-neutral-400'
                            }`}
                            aria-hidden="true"
                          />
                          <span>{isDown ? 'Down' : isOnline ? 'Online' : 'Memeriksa...'}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Floating Split-Capsule Footer Actions */}
              <footer
                className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-4 pt-2 fintech-floating-footer select-none"
                style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
              >
                <div className="pointer-events-none flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleReloadCurrent}
                    className="pointer-events-auto relative h-[48px] sm:h-[50px] px-5 fintech-capsule hover:bg-[#e6e6e6] dark:hover:bg-[#2a2e39] hover:border-[#d4d4d4] dark:hover:border-[#404040] text-[#525252] dark:text-[#e5e5e5] hover:text-[#131722] dark:hover:text-[#e5e5e5] font-semibold text-[11px] sm:text-xs tracking-wider uppercase transition-colors cursor-pointer rounded-full active:scale-[0.98] font-mono-num whitespace-nowrap shrink-0 flex items-center justify-center gap-2"
                  >
                    <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Muat Ulang</span>
                  </button>

                  <button
                    type="button"
                    onClick={activeServer ? handleExitToHost : () => setIsPanelOpen(false)}
                    className="pointer-events-auto relative h-[48px] sm:h-[50px] px-5 sm:px-6 rounded-full bg-[#131722] dark:bg-[#ffffff] border border-[#131722] dark:border-[#ffffff] text-[#ffffff] dark:text-[#131722] font-bold text-[11px] sm:text-xs tracking-wider uppercase flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] transition-all font-mono-num whitespace-nowrap shrink-0"
                  >
                    <Home className="w-3.5 h-3.5" strokeWidth={1.75} />
                    <span>Home</span>
                  </button>
                </div>
              </footer>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>,
    document.body
  );
};
