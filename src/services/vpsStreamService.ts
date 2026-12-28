import type {
  AutoSignalIndicatorSettings,
  AutoSignalItem,
  AutoSignalSlTpConfig,
  Candle,
  MtAutoTradeConfig,
  NotificationItem,
  SmcCalculatedOutput,
  SmcMtfSettings,
  VpsActiveChartConfig,
  VpsConnectionDiagnostics,
  VpsConnectionProfile,
  VpsConnectionStatus,
  VpsConnectionTierState,
  VpsDiagnosticLogEntry,
  VpsMarketSource,
  VpsSubsystemStatuses,
  VpsSyncPayload,
  VpsWorkerStatus,
} from '../types';
import type { VpsWsClientMessage, VpsWsServerMessage } from '../backend/vps/vpsProtocol';

const LS_USER_ID_KEY = 'mfx_user_id_v1';
const LS_CLIENT_CONFIG_SEQ_KEY = 'mfx_vps_client_config_seq_v1';
const WS_TAB_CHANNEL = 'mfx_vps_ws_tab_coordination_v1';

const DEFAULT_HEARTBEAT_INTERVAL_MS = 20_000;
const DEFAULT_HEARTBEAT_TIMEOUT_MS = 12_000;
const DEFAULT_MAX_MISSED_HEARTBEATS = 3;
const DEFAULT_MAX_RECONNECT_ATTEMPTS = 10;
const MAX_DIAGNOSTIC_LOGS = 60;

function readPersistedClientConfigSeq(): number {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = localStorage.getItem(LS_CLIENT_CONFIG_SEQ_KEY);
    const parsed = raw ? Number(raw) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
  } catch {
    return 0;
  }
}

function writePersistedClientConfigSeq(seq: number): void {
  if (typeof window === 'undefined' || !Number.isFinite(seq) || seq <= 0) return;
  try {
    localStorage.setItem(LS_CLIENT_CONFIG_SEQ_KEY, String(Math.round(seq)));
  } catch {
    // ignore storage quota errors
  }
}

function createTabClientId(): string {
  try {
    const bytes = new Uint8Array(6);
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    return `tab_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
  } catch {
    return `tab_${Date.now().toString(36)}_${Math.floor(Math.random() * 9999)}`;
  }
}

export type VpsStreamMode = 'remote-vps' | 'cloud-vps' | 'offline';

export interface VpsHistorySnapshotEvent {
  source: VpsMarketSource;
  symbolId: string;
  symbolCode: string;
  granularity: number;
  candles: Candle[];
  livePrice: number | null;
  prevPrice: number | null;
  dayOpenPrice: number | null;
  bid?: number | null;
  ask?: number | null;
  earlier?: boolean;
  requestId?: string;
}

export interface VpsTickEvent {
  source: VpsMarketSource;
  symbolId: string;
  symbolCode: string;
  granularity: number;
  candle: Candle;
  isNewCandle: boolean;
  livePrice: number;
  prevPrice: number | null;
  dayOpenPrice: number | null;
  bid?: number | null;
  ask?: number | null;
}

export interface VpsIndicatorEvent {
  source: VpsMarketSource;
  symbolId: string;
  granularity: number;
  smcData: SmcCalculatedOutput;
  computedAtMs: number;
  cacheHit: boolean;
}

export interface VpsSignalsEvent {
  signals: AutoSignalItem[];
  activeCount: number;
  lastScanAtMs: number | null;
  isUpdate?: boolean;
}

export type HistorySnapshotListener = (evt: VpsHistorySnapshotEvent) => void;
export type TickListener = (evt: VpsTickEvent) => void;
export type IndicatorListener = (evt: VpsIndicatorEvent) => void;
export type SignalsListener = (evt: VpsSignalsEvent) => void;
export type VpsStatusListener = (status: VpsWorkerStatus) => void;
export type NotificationNewListener = (evt: { notification: NotificationItem; unreadCount: number }) => void;
export type NotificationsReadListener = (evt: { ids?: string[]; all?: boolean; unreadCount: number }) => void;
export type ConnectionChangeListener = (
  connected: boolean,
  mode: VpsStreamMode,
  latencyMs?: number
) => void;
export type ConnectionStateListener = (state: VpsConnectionTierState, diagnostics: VpsConnectionDiagnostics) => void;
export type DiagnosticsChangeListener = (diagnostics: VpsConnectionDiagnostics) => void;

export interface VpsTerminalReadyEvent {
  terminalId: string;
  username: string;
  hostname: string;
  shell: string;
  cols: number;
  rows: number;
  pid: number;
}

export interface VpsTerminalDataEvent {
  terminalId: string;
  data: string;
}

export interface VpsTerminalExitEvent {
  terminalId: string;
  code: number | null;
  reason: string;
}

export interface VpsTerminalErrorEvent {
  terminalId?: string;
  code?: string;
  message: string;
}

export type TerminalReadyListener = (evt: VpsTerminalReadyEvent) => void;
export type TerminalDataListener = (evt: VpsTerminalDataEvent) => void;
export type TerminalExitListener = (evt: VpsTerminalExitEvent) => void;
export type TerminalErrorListener = (evt: VpsTerminalErrorEvent) => void;

export interface VpsStreamSocketLike {
  readyState: number;
  onopen: ((ev?: any) => void) | null;
  onmessage: ((ev: { data: any }) => void) | null;
  onclose: ((ev?: { code?: number; reason?: string }) => void) | null;
  onerror: ((ev?: any) => void) | null;
  send: (data: string) => void;
  close: (code?: number, reason?: string) => void;
}

export interface VpsStreamServiceOptions {
  userId?: string;
  heartbeatIntervalMs?: number;
  heartbeatTimeoutMs?: number;
  maxMissedHeartbeats?: number;
  maxReconnectAttempts?: number;
  wsUrlResolver?: () => Promise<string | null>;
  socketFactory?: (url: string) => VpsStreamSocketLike;
  nowFn?: () => number;
  randomFn?: () => number;
  disableWindowListeners?: boolean;
}

const WS_CONNECTING = 0;
const WS_OPEN = 1;

export function getOrCreateVpsUserId(): string {
  if (typeof window === 'undefined') return 'default';
  try {
    const existing = localStorage.getItem(LS_USER_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{6,64}$/.test(existing)) {
      return existing;
    }
    const bytes = new Uint8Array(8);
    if (window.crypto?.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    }
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    const nextId = `u_${hex}`;
    localStorage.setItem(LS_USER_ID_KEY, nextId);
    return nextId;
  } catch {
    return 'default';
  }
}

export class VpsStreamService {
  private readonly userId: string;
  private readonly clientId: string = createTabClientId();
  private readonly heartbeatIntervalMs: number;
  private readonly heartbeatTimeoutMs: number;
  private readonly maxMissedHeartbeats: number;
  private readonly maxReconnectAttempts: number;
  private readonly customWsUrlResolver?: () => Promise<string | null>;
  private readonly socketFactory?: (url: string) => VpsStreamSocketLike;
  private readonly nowFn: () => number;
  private readonly randomFn: () => number;

  private ws: VpsStreamSocketLike | null = null;
  private connectionState: VpsConnectionTierState = 'DISCONNECTED';
  private connected = false;
  private mode: VpsStreamMode = 'offline';
  private latencyMs: number | undefined;

  private remoteProfileProvider: (() => VpsConnectionProfile | null) | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private pongTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private resumeDebounceTimer: ReturnType<typeof setTimeout> | null = null;

  private reconnectAttempt = 0;
  private totalReconnectCount = 0;
  private isDestroyed = false;
  private hasEverConnected = false;
  private initialProbeFailed = false;
  private waitingForVisibleOnSupersede = false;

  // Heartbeat & HTTP/MT diagnostics
  private lastHeartbeatAtMs: number | null = null;
  private lastPongAtMs: number | null = null;
  private lastInboundAtMs: number | null = null;
  private lastPingSentAtMs: number | null = null;
  private awaitingPongCycle = false;
  private consecutiveMissedHeartbeats = 0;
  private disconnectReason: string | null = null;
  private wsCloseCode: number | null = null;
  private lastHttpStatus: number | null = null;
  private httpFailureCount = 0;
  private mtConnectionStatus: VpsConnectionStatus = 'disconnected';
  private vpsReachableFlag = true;
  private vpsAgentActiveFlag = false;
  private robotActiveFlag = false;
  private lastResumeCheckAtMs = 0;
  private diagnosticLogs: VpsDiagnosticLogEntry[] = [];

  // Latest subscribed chart & user strategy config
  private currentChart: VpsActiveChartConfig | null = null;
  private currentSmcSettings: SmcMtfSettings | undefined;
  private currentIndicatorConfig: AutoSignalIndicatorSettings | undefined;
  private currentSlTpConfig: AutoSignalSlTpConfig | undefined;
  private currentSignalScope: { symbolIds: string[] } | undefined;
  private currentClientConfigSeq = readPersistedClientConfigSeq();
  private configPushReady = false;
  private lastPushedStrategySig = '';
  private pendingSyncPush: VpsSyncPayload | null = null;

  private historyListeners = new Set<HistorySnapshotListener>();
  private tickListeners = new Set<TickListener>();
  private indicatorListeners = new Set<IndicatorListener>();
  private signalsListeners = new Set<SignalsListener>();
  private statusListeners = new Set<VpsStatusListener>();
  private connectionListeners = new Set<ConnectionChangeListener>();
  private stateListeners = new Set<ConnectionStateListener>();
  private diagnosticsListeners = new Set<DiagnosticsChangeListener>();
  private notificationNewListeners = new Set<NotificationNewListener>();
  private notificationsReadListeners = new Set<NotificationsReadListener>();
  private terminalReadyListeners = new Set<TerminalReadyListener>();
  private terminalDataListeners = new Set<TerminalDataListener>();
  private terminalExitListeners = new Set<TerminalExitListener>();
  private terminalErrorListeners = new Set<TerminalErrorListener>();

  private connectNonce = 0;
  private connectInFlight = false;
  private cloudModeUnavailable = false;
  private lastSignalsEvent: VpsSignalsEvent | null = null;
  private lastStatus: VpsWorkerStatus | null = null;
  private tabChannel: BroadcastChannel | null = null;

  constructor(options?: VpsStreamServiceOptions) {
    this.userId = options?.userId || getOrCreateVpsUserId();
    this.heartbeatIntervalMs = options?.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
    this.heartbeatTimeoutMs = options?.heartbeatTimeoutMs ?? DEFAULT_HEARTBEAT_TIMEOUT_MS;
    this.maxMissedHeartbeats = options?.maxMissedHeartbeats ?? DEFAULT_MAX_MISSED_HEARTBEATS;
    this.maxReconnectAttempts = options?.maxReconnectAttempts ?? DEFAULT_MAX_RECONNECT_ATTEMPTS;
    this.customWsUrlResolver = options?.wsUrlResolver;
    this.socketFactory = options?.socketFactory;
    this.nowFn = options?.nowFn ?? (() => Date.now());
    this.randomFn = options?.randomFn ?? (() => Math.random());

    if (typeof window !== 'undefined' && !options?.disableWindowListeners) {
      const onVisibilityOrOnline = (source: 'visibility' | 'online') => {
        if (this.isDestroyed) return;
        if (source === 'visibility' && typeof document !== 'undefined' && document.visibilityState !== 'visible') {
          return;
        }
        if (typeof navigator !== 'undefined' && navigator.onLine === false && source !== 'online') {
          return;
        }
        this.scheduleResumeCheck(source);
      };
      document.addEventListener('visibilitychange', () => onVisibilityOrOnline('visibility'));
      window.addEventListener('online', () => onVisibilityOrOnline('online'));
      window.addEventListener('offline', () => {
        if (this.isDestroyed) return;
        this.recordLog('warn', 'browser_offline', 'Koneksi internet perangkat/browser terputus (offline)');
        this.emitDiagnosticsOnly();
      });

      if (typeof BroadcastChannel !== 'undefined') {
        try {
          this.tabChannel = new BroadcastChannel(WS_TAB_CHANNEL);
          this.tabChannel.onmessage = (ev) => {
            const payload = ev?.data;
            if (!payload || payload.userId !== this.userId || payload.clientId === this.clientId) {
              return;
            }
            if (payload.type === 'claim_active' && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
              // Yield to the newly active foreground tab to prevent two-tab reconnect loops
              this.waitingForVisibleOnSupersede = true;
              this.pauseSocketForBackgroundTab();
            }
          };
        } catch {
          this.tabChannel = null;
        }
      }
    }
  }

  private pauseSocketForBackgroundTab() {
    this.connectNonce += 1;
    this.connectInFlight = false;
    this.stopPingLoop();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close(1000, 'Yielded to active foreground tab');
      } catch {}
    }
    this.disconnectReason = 'yielded_to_active_tab';
    this.setTierState('DISCONNECTED', 'Tab background menyerahkan koneksi WS ke tab aktif', 'info', 'tab_yielded');
  }

  private recordLog(
    level: VpsDiagnosticLogEntry['level'],
    event: string,
    message: string,
    overrides?: Partial<VpsDiagnosticLogEntry>
  ) {
    const entry: VpsDiagnosticLogEntry = {
      ts: this.nowFn(),
      level,
      event,
      state: overrides?.state ?? this.connectionState,
      disconnectReason: overrides?.disconnectReason ?? this.disconnectReason,
      wsCloseCode: overrides?.wsCloseCode ?? this.wsCloseCode,
      latencyMs: overrides?.latencyMs ?? (this.latencyMs ?? null),
      httpStatus: overrides?.httpStatus ?? this.lastHttpStatus,
      reconnectCount: overrides?.reconnectCount ?? this.totalReconnectCount,
      mtConnectionStatus: overrides?.mtConnectionStatus ?? this.mtConnectionStatus,
      message,
    };
    this.diagnosticLogs = [entry, ...this.diagnosticLogs].slice(0, MAX_DIAGNOSTIC_LOGS);
  }

  private setTierState(
    nextState: VpsConnectionTierState,
    logMessage?: string,
    level: VpsDiagnosticLogEntry['level'] = 'info',
    event?: string
  ) {
    const prevState = this.connectionState;
    const prevConnected = this.connected;
    this.connectionState = nextState;
    // Both CONNECTED and DEGRADED keep the socket live (DEGRADED must not look like a hard DISCONNECTED drop)
    this.connected = nextState === 'CONNECTED' || nextState === 'DEGRADED';

    if (logMessage && (prevState !== nextState || event)) {
      this.recordLog(level, event || `state_${nextState.toLowerCase()}`, logMessage);
    }

    if (prevState !== nextState || prevConnected !== this.connected) {
      this.emitConnectionChange();
    } else {
      this.emitDiagnosticsOnly();
    }
  }

  public getUserId(): string {
    return this.userId;
  }

  public getClientId(): string {
    return this.clientId;
  }

  public isConnected(): boolean {
    return this.connected;
  }

  public getConnectionState(): VpsConnectionTierState {
    return this.connectionState;
  }

  public hasInitialHandshakeFailed(): boolean {
    return this.initialProbeFailed && !this.hasEverConnected;
  }

  public getMode(): VpsStreamMode {
    return this.mode;
  }

  public getLatencyMs(): number | undefined {
    return this.latencyMs;
  }

  public getLastInboundAtMs(): number | null {
    return this.lastInboundAtMs;
  }

  public getLastStatus(): VpsWorkerStatus | null {
    return this.lastStatus;
  }

  public hasSignalsSnapshot(): boolean {
    return this.lastSignalsEvent !== null;
  }

  public getLastSignalsEvent(): VpsSignalsEvent | null {
    return this.lastSignalsEvent;
  }

  public getSubsystemsSnapshot(): VpsSubsystemStatuses {
    const st = this.lastStatus;
    const wsActive = this.connectionState === 'CONNECTED' || this.connectionState === 'DEGRADED';
    const vpsServerAlive = Boolean(
      wsActive || (st?.ok && this.httpFailureCount < 3) || (this.vpsReachableFlag && this.httpFailureCount < 3)
    );
    const vpsAgentActive = Boolean(
      wsActive || (st?.ok && st?.vpsProcessRunning !== false) || this.vpsAgentActiveFlag
    );
    const mtConnected = Boolean(st?.mtConnected ?? (this.mtConnectionStatus === 'connected'));
    const robotActive = Boolean(st?.autoTradeEnabled ?? this.robotActiveFlag);
    return {
      vpsServerAlive,
      vpsAgentActive,
      wsActive,
      wsState: this.connectionState,
      mtConnected,
      robotActive,
    };
  }

  public getDiagnosticsSnapshot(): VpsConnectionDiagnostics {
    return {
      state: this.connectionState,
      mode: this.mode,
      subsystems: this.getSubsystemsSnapshot(),
      disconnectReason: this.disconnectReason,
      wsCloseCode: this.wsCloseCode,
      lastHeartbeatAtMs: this.lastHeartbeatAtMs,
      lastPongAtMs: this.lastPongAtMs,
      consecutiveMissedHeartbeats: this.consecutiveMissedHeartbeats,
      latencyMs: this.latencyMs ?? null,
      reconnectCount: this.totalReconnectCount,
      maxReconnectAttempts: this.maxReconnectAttempts,
      httpStatus: this.lastHttpStatus,
      httpFailureCount: this.httpFailureCount,
      mtConnectionStatus: this.mtConnectionStatus,
      logs: [...this.diagnosticLogs],
    };
  }

  public recordHttpResult(params: {
    httpStatus: number | null;
    ok: boolean;
    isTimeout?: boolean;
    reason?: string;
  }): { httpFailureCount: number; shouldMarkUnreachable: boolean } {
    this.lastHttpStatus = params.httpStatus;
    if (params.ok) {
      const recovered = this.httpFailureCount > 0;
      this.httpFailureCount = 0;
      this.vpsReachableFlag = true;
      if (recovered) {
        this.recordLog('info', 'http_recovered', `HTTP status pulih (${params.httpStatus ?? 200})`);
        this.emitDiagnosticsOnly();
      }
      return { httpFailureCount: 0, shouldMarkUnreachable: false };
    }

    this.httpFailureCount += 1;
    const isWsAlive = this.connectionState === 'CONNECTED' || this.connectionState === 'DEGRADED';
    // Never disconnect solely because of a single (or double) HTTP timeout!
    const shouldMarkUnreachable = !isWsAlive && this.httpFailureCount >= 3;
    if (shouldMarkUnreachable) {
      this.vpsReachableFlag = false;
      this.disconnectReason = params.reason || (params.isTimeout ? 'http_timeout_3x' : 'http_unreachable_3x');
    }

    this.recordLog(
      shouldMarkUnreachable ? 'error' : 'warn',
      params.isTimeout ? 'http_timeout' : 'http_error',
      shouldMarkUnreachable
        ? `HTTP gagal ${this.httpFailureCount}x berturut-turut (status ${params.httpStatus ?? 'timeout'}) — VPS dianggap tidak terjangkau`
        : `HTTP timeout/error #${this.httpFailureCount} (status ${params.httpStatus ?? 408}) diabaikan tanpa memutus status VPS`,
      { httpStatus: params.httpStatus }
    );
    this.emitDiagnosticsOnly();
    return { httpFailureCount: this.httpFailureCount, shouldMarkUnreachable };
  }

  public updateSubsystemHints(hints: {
    vpsReachable?: boolean;
    vpsAgentActive?: boolean;
    mtConnectionStatus?: VpsConnectionStatus;
    robotActive?: boolean;
  }) {
    if (typeof hints.vpsReachable === 'boolean') this.vpsReachableFlag = hints.vpsReachable;
    if (typeof hints.vpsAgentActive === 'boolean') this.vpsAgentActiveFlag = hints.vpsAgentActive;
    if (hints.mtConnectionStatus) this.mtConnectionStatus = hints.mtConnectionStatus;
    if (typeof hints.robotActive === 'boolean') this.robotActiveFlag = hints.robotActive;
    this.emitDiagnosticsOnly();
  }

  public setRemoteProfileProvider(provider: () => VpsConnectionProfile | null) {
    this.remoteProfileProvider = provider;
  }

  public setConfigPushReady(ready: boolean) {
    this.configPushReady = ready;
  }

  public getCurrentClientConfigSeq(): number {
    return this.currentClientConfigSeq;
  }

  public adoptRemoteClientConfigSeq(remoteSeq: number): void {
    if (!Number.isFinite(remoteSeq) || remoteSeq <= 0) return;
    const rounded = Math.round(remoteSeq);
    if (rounded > this.currentClientConfigSeq) {
      this.currentClientConfigSeq = rounded;
      writePersistedClientConfigSeq(rounded);
    }
  }

  public syncCachedStrategyConfig(params: {
    indicatorConfig?: AutoSignalIndicatorSettings;
    slTpConfig?: AutoSignalSlTpConfig;
    signalScope?: { symbolIds: string[] };
    clientConfigSeq?: number;
  }): void {
    if (params.indicatorConfig) this.currentIndicatorConfig = params.indicatorConfig;
    if (params.slTpConfig) this.currentSlTpConfig = params.slTpConfig;
    if (params.signalScope) this.currentSignalScope = params.signalScope;
    if (typeof params.clientConfigSeq === 'number' && params.clientConfigSeq > this.currentClientConfigSeq) {
      this.currentClientConfigSeq = Math.round(params.clientConfigSeq);
      writePersistedClientConfigSeq(this.currentClientConfigSeq);
    }
    this.lastPushedStrategySig = JSON.stringify({
      ind: this.currentIndicatorConfig,
      sl: this.currentSlTpConfig,
      sc: this.currentSignalScope,
      seq: this.currentClientConfigSeq,
    });
  }

  public bumpClientConfigSeq(): number {
    const remoteSeq = Number(this.lastStatus?.lastClientConfigSeq || 0);
    const nextSeq = Math.max(this.currentClientConfigSeq + 1, remoteSeq + 1, this.nowFn());
    this.currentClientConfigSeq = nextSeq;
    writePersistedClientConfigSeq(nextSeq);
    return nextSeq;
  }

  public notifyRemoteProfileChanged(profile: VpsConnectionProfile | null) {
    if (typeof window === 'undefined' && !this.socketFactory) return;
    this.configPushReady = false;
    this.reconnectAttempt = 0;
    this.waitingForVisibleOnSupersede = false;
    if (profile && profile.host) {
      this.cloudModeUnavailable = false;
    }
    this.reconnect();
  }

  public scheduleResumeCheck(trigger: 'visibility' | 'online' | 'manual' = 'visibility') {
    if (this.isDestroyed) return;
    if (this.resumeDebounceTimer !== null) {
      return;
    }
    this.resumeDebounceTimer = setTimeout(() => {
      this.resumeDebounceTimer = null;
      this.runSerializedResume(trigger);
    }, 250);
  }

  private runSerializedResume(trigger: 'visibility' | 'online' | 'manual') {
    if (this.isDestroyed) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden' && trigger !== 'manual') {
      return;
    }
    const now = this.nowFn();
    if (
      trigger !== 'manual' &&
      this.connectionState !== 'DISCONNECTED' &&
      now - this.lastResumeCheckAtMs < 2000
    ) {
      return;
    }
    this.lastResumeCheckAtMs = now;

    if (this.connectionState === 'CONNECTED' && this.ws?.readyState === WS_OPEN) {
      // Already healthy: avoid tearing down or opening duplicate sockets; send a light ping probe if quiet >= 5s
      if (!this.lastHeartbeatAtMs || now - this.lastHeartbeatAtMs >= 5000) {
        this.sendHeartbeatPing();
      }
      return;
    }

    if (this.connectionState === 'DEGRADED' && this.ws?.readyState === WS_OPEN) {
      if (!this.awaitingPongCycle || !this.lastPingSentAtMs || now - this.lastPingSentAtMs >= 3000) {
        this.sendHeartbeatPing();
      }
      return;
    }

    if (this.connectionState === 'CONNECTING' || this.connectInFlight) {
      return;
    }

    const hasRemote = Boolean(this.remoteProfileProvider?.()?.host);
    if (!hasRemote && this.cloudModeUnavailable && !this.customWsUrlResolver) {
      return;
    }

    if (trigger === 'visibility' && typeof document !== 'undefined' && document.visibilityState === 'visible') {
      try {
        this.tabChannel?.postMessage({
          type: 'claim_active',
          userId: this.userId,
          clientId: this.clientId,
        });
      } catch {}
    }

    this.waitingForVisibleOnSupersede = false;
    this.reconnectAttempt = 0;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.recordLog('info', `resume_${trigger}`, `Memulihkan koneksi WS dipicu oleh ${trigger}`);
    this.connect();
  }

  private async buildWsUrlAsync(): Promise<string | null> {
    if (this.customWsUrlResolver) {
      return await this.customWsUrlResolver();
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const host = window.location.host;
    const remote = this.remoteProfileProvider ? this.remoteProfileProvider() : null;

    if (remote && remote.host && remote.agentToken) {
      try {
        const res = await fetch('/api/vps/ws-ticket', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            host: remote.host,
            agentPort: remote.agentPort || 3847,
            agentToken: remote.agentToken,
            userId: this.userId,
          }),
          signal: AbortSignal.timeout(8000),
        });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          if (data?.success && typeof data.wsTicket === 'string' && data.wsTicket) {
            const params = new URLSearchParams({
              mode: 'remote',
              wsTicket: data.wsTicket,
              userId: this.userId,
              clientId: this.clientId,
            });
            return `${proto}//${host}/api/vps/ws?${params.toString()}`;
          }
        }
      } catch {
        // Fallback cleanly if ws-ticket endpoint is unavailable
      }

      const params = new URLSearchParams({
        mode: 'remote',
        host: remote.host,
        port: String(remote.agentPort || 3847),
        token: remote.agentToken,
        userId: this.userId,
        clientId: this.clientId,
      });
      return `${proto}//${host}/api/vps/ws?${params.toString()}`;
    }

    if (this.cloudModeUnavailable) {
      return null;
    }

    try {
      const probeRes = await fetch(
        `/api/vps/cloud/status?userId=${encodeURIComponent(this.userId)}`,
        { method: 'GET', signal: AbortSignal.timeout(8000) }
      );
      if (probeRes.status === 501) {
        this.cloudModeUnavailable = true;
        return null;
      }
    } catch {
      // ignore transient network probe failures and proceed to WS attempt
    }

    const params = new URLSearchParams({
      mode: 'cloud',
      userId: this.userId,
      clientId: this.clientId,
    });
    return `${proto}//${host}/api/vps/ws?${params.toString()}`;
  }

  public connect() {
    if (typeof window === 'undefined' && !this.socketFactory) return;
    this.isDestroyed = false;

    if (
      this.connectInFlight ||
      (this.ws &&
        (this.ws.readyState === WS_OPEN || this.ws.readyState === WS_CONNECTING))
    ) {
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      this.disconnectReason = 'browser_offline';
      this.setTierState('DISCONNECTED', 'Perangkat sedang offline — menunggu jaringan pulih', 'warn', 'offline_skip_connect');
      return;
    }

    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const myNonce = ++this.connectNonce;
    this.connectInFlight = true;
    this.setTierState('CONNECTING', 'Membuka koneksi WebSocket tunggal...', 'info', 'ws_connecting');

    void this.openSocketAsync(myNonce);
  }

  private async openSocketAsync(nonce: number) {
    try {
      const wsUrl = await this.buildWsUrlAsync();
      if (this.isDestroyed || nonce !== this.connectNonce) {
        if (nonce === this.connectNonce) {
          this.connectInFlight = false;
        }
        return;
      }
      if (!wsUrl) {
        this.connectInFlight = false;
        if (!this.hasEverConnected && !this.initialProbeFailed) {
          this.initialProbeFailed = true;
        }
        this.setTierState('DISCONNECTED', 'Endpoint WebSocket VPS tidak tersedia', 'warn', 'ws_url_unavailable');
        return;
      }

      const socket: VpsStreamSocketLike = this.socketFactory
        ? this.socketFactory(wsUrl)
        : new WebSocket(wsUrl);
      this.ws = socket;

      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        try {
          this.tabChannel?.postMessage({
            type: 'claim_active',
            userId: this.userId,
            clientId: this.clientId,
          });
        } catch {}
      }

      socket.onopen = () => {
        if (this.ws !== socket || nonce !== this.connectNonce) {
          try {
            socket.close(1000, 'Stale socket superseded');
          } catch {}
          return;
        }
        this.connectInFlight = false;
        this.reconnectAttempt = 0;
        this.consecutiveMissedHeartbeats = 0;
        this.awaitingPongCycle = false;
        this.disconnectReason = null;
        this.wsCloseCode = null;
        this.lastHeartbeatAtMs = this.nowFn();
        this.lastInboundAtMs = this.lastHeartbeatAtMs;
        this.startPingLoop();

        try {
          if (this.currentChart) {
            this.send({
              type: 'subscribe',
              userId: this.userId,
              clientId: this.clientId,
              chart: this.currentChart,
              smcSettings: this.currentSmcSettings,
              ...(this.configPushReady
                ? {
                    indicatorConfig: this.currentIndicatorConfig,
                    slTpConfig: this.currentSlTpConfig,
                    signalScope: this.currentSignalScope,
                    ...(this.currentClientConfigSeq > 0
                      ? { clientConfigSeq: this.currentClientConfigSeq }
                      : {}),
                  }
                : {}),
            });
          } else {
            this.send({ type: 'request_signals', userId: this.userId });
          }
          if (this.pendingSyncPush) {
            const queued = this.pendingSyncPush;
            this.pendingSyncPush = null;
            this.pushFullConfigSync(queued);
          }
        } catch {
          // ignore initial subscribe send error
        }
      };

      socket.onmessage = (event) => {
        if (this.ws !== socket) return;
        try {
          const msg = JSON.parse(String(event.data || '')) as VpsWsServerMessage;
          this.handleMessage(msg);
        } catch {
          // ignore malformed frames
        }
      };

      socket.onclose = (ev) => {
        if (nonce === this.connectNonce) {
          this.connectInFlight = false;
        }
        if (this.ws !== socket) return;
        this.ws = null;
        this.stopPingLoop();

        const code = typeof ev?.code === 'number' ? ev.code : 1006;
        const reason = String(ev?.reason || '').trim();
        this.wsCloseCode = code;
        if (!this.disconnectReason) {
          this.disconnectReason =
            code === 4000
              ? 'superseded_by_newer_connection'
              : code === 4001
                ? 'heartbeat_timeout_3x'
                : reason || `ws_closed_${code}`;
        }

        if (!this.hasEverConnected && !this.initialProbeFailed) {
          this.initialProbeFailed = true;
        }

        if (this.isDestroyed) {
          this.mode = 'offline';
          this.setTierState('DISCONNECTED', `Koneksi ditutup (${code})`, 'info', 'ws_closed_destroyed');
          return;
        }

        if (code === 4000 && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          this.waitingForVisibleOnSupersede = true;
          this.mode = 'offline';
          this.setTierState(
            'DISCONNECTED',
            'Koneksi digantikan oleh sesi tab lain saat aplikasi di background',
            'info',
            'ws_superseded_hidden'
          );
          return;
        }

        if (this.reconnectAttempt >= this.maxReconnectAttempts) {
          this.mode = 'offline';
          this.disconnectReason = 'max_reconnect_attempts_reached';
          this.setTierState(
            'DISCONNECTED',
            `Batas reconnect tercapai (${this.maxReconnectAttempts}x) — menunggu trigger pemulihan`,
            'error',
            'ws_max_reconnect_reached'
          );
          return;
        }

        this.mode = 'offline';
        this.setTierState(
          'RECONNECTING',
          `WebSocket terputus (code ${code}${reason ? `: ${reason}` : ''}) — menjadwalkan reconnect`,
          'warn',
          'ws_closed_reconnecting'
        );
        this.scheduleReconnect(code === 4000 ? 4000 : undefined);
      };

      socket.onerror = () => {
        if (this.ws !== socket) return;
        this.recordLog('warn', 'ws_error', 'Socket error terdeteksi — menunggu close event untuk recovery');
      };
    } catch {
      if (nonce === this.connectNonce) {
        this.connectInFlight = false;
        if (this.reconnectAttempt >= this.maxReconnectAttempts) {
          this.disconnectReason = 'max_reconnect_attempts_reached';
          this.setTierState('DISCONNECTED', 'Gagal membuka socket dan mencapai batas reconnect', 'error', 'ws_open_failed_cap');
        } else {
          this.setTierState('RECONNECTING', 'Gagal inisialisasi WebSocket — menjadwalkan ulang', 'warn', 'ws_open_failed');
          this.scheduleReconnect();
        }
      }
    }
  }

  public disconnect() {
    this.isDestroyed = true;
    this.connectNonce += 1;
    this.connectInFlight = false;
    this.stopPingLoop();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.resumeDebounceTimer !== null) {
      clearTimeout(this.resumeDebounceTimer);
      this.resumeDebounceTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnect');
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.mode = 'offline';
    this.disconnectReason = 'client_disconnect';
    this.setTierState('DISCONNECTED', 'Koneksi ditutup oleh aplikasi', 'info', 'client_disconnect');
  }

  public reconnect(resetAttempts = true) {
    this.connectNonce += 1;
    this.connectInFlight = false;
    this.isDestroyed = false;
    if (resetAttempts) {
      this.reconnectAttempt = 0;
    }
    this.waitingForVisibleOnSupersede = false;
    this.stopPingLoop();
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close(1000, 'Client manual reconnect');
      } catch {
        // ignore
      }
    }
    this.mode = 'offline';
    this.disconnectReason = null;
    this.wsCloseCode = null;
    this.setTierState('RECONNECTING', 'Memulai ulang koneksi WebSocket...', 'info', 'manual_reconnect');
    this.connect();
  }

  private computeReconnectDelayMs(attemptIndex: number, minFloorMs?: number): number {
    const baseMs = this.hasEverConnected ? 1500 : 5000;
    const maxMs = this.hasEverConnected ? 30_000 : 60_000;
    const raw = Math.min(maxMs, baseMs * Math.pow(2, Math.min(attemptIndex, 5)));
    const jitterFactor = 0.75 + this.randomFn() * 0.5; // +/- 25% jitter
    const computed = Math.round(raw * jitterFactor);
    return minFloorMs ? Math.max(minFloorMs, computed) : computed;
  }

  private scheduleReconnect(minFloorMs?: number) {
    if ((typeof window === 'undefined' && !this.socketFactory) || this.reconnectTimer !== null || this.isDestroyed) {
      return;
    }
    if (this.waitingForVisibleOnSupersede) {
      return;
    }
    if (this.reconnectAttempt >= this.maxReconnectAttempts) {
      this.disconnectReason = 'max_reconnect_attempts_reached';
      this.setTierState(
        'DISCONNECTED',
        `Batas percobaan reconnect (${this.maxReconnectAttempts}x) tercapai`,
        'error',
        'reconnect_cap_reached'
      );
      return;
    }
    const delay = this.computeReconnectDelayMs(this.reconnectAttempt, minFloorMs);
    this.reconnectAttempt += 1;
    this.totalReconnectCount += 1;
    this.recordLog(
      'info',
      'reconnect_scheduled',
      `Percobaan reconnect #${this.reconnectAttempt}/${this.maxReconnectAttempts} dalam ${delay}ms`
    );
    this.emitDiagnosticsOnly();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private sendHeartbeatPing() {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return;
    const now = this.nowFn();
    this.lastHeartbeatAtMs = now;
    this.lastPingSentAtMs = now;
    this.awaitingPongCycle = true;

    this.send({ type: 'ping', ts: now, clientId: this.clientId });

    if (this.pongTimeoutTimer !== null) {
      clearTimeout(this.pongTimeoutTimer);
    }
    const cyclePingAt = now;
    this.pongTimeoutTimer = setTimeout(() => {
      this.pongTimeoutTimer = null;
      if (!this.ws || this.ws.readyState !== WS_OPEN) return;
      // If any inbound packet (pong or stream data) arrived since this ping was sent, cycle passed
      if (!this.awaitingPongCycle || (this.lastInboundAtMs && this.lastInboundAtMs >= cyclePingAt)) {
        return;
      }

      this.consecutiveMissedHeartbeats += 1;
      if (this.consecutiveMissedHeartbeats < this.maxMissedHeartbeats) {
        this.disconnectReason = `missed_heartbeat_${this.consecutiveMissedHeartbeats}`;
        this.setTierState(
          'DEGRADED',
          `Heartbeat belum dibalas (${this.consecutiveMissedHeartbeats}/${this.maxMissedHeartbeats}) — socket tetap dipertahankan`,
          'warn',
          'heartbeat_degraded'
        );
        return;
      }

      // 3 consecutive failures -> close cleanly and reconnect
      this.disconnectReason = 'heartbeat_timeout_3x';
      const staleSocket = this.ws;
      this.stopPingLoop();
      this.ws = null;
      this.mode = 'offline';
      this.setTierState(
        'RECONNECTING',
        `Heartbeat gagal ${this.consecutiveMissedHeartbeats}x berturut-turut — menutup socket untuk reconnect`,
        'error',
        'heartbeat_timeout_3x'
      );
      try {
        staleSocket.close(4001, 'Heartbeat timeout after 3 missed pings');
      } catch {
        // ignore
      }
      this.scheduleReconnect();
    }, this.heartbeatTimeoutMs);
  }

  private startPingLoop() {
    this.stopPingLoop();
    if (typeof window === 'undefined' && !this.socketFactory) return;
    this.sendHeartbeatPing();
    this.pingTimer = setInterval(() => {
      if (this.ws?.readyState === WS_OPEN) {
        this.sendHeartbeatPing();
      }
    }, this.heartbeatIntervalMs);
  }

  private stopPingLoop() {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.pongTimeoutTimer !== null) {
      clearTimeout(this.pongTimeoutTimer);
      this.pongTimeoutTimer = null;
    }
    this.awaitingPongCycle = false;
  }

  private send(msg: VpsWsClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== WS_OPEN) return false;
    try {
      this.ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  public subscribeChartAndConfig(params: {
    chart?: VpsActiveChartConfig;
    smcSettings?: SmcMtfSettings;
    indicatorConfig?: AutoSignalIndicatorSettings;
    slTpConfig?: AutoSignalSlTpConfig;
    signalScope?: { symbolIds: string[] };
    clientConfigSeq?: number;
    forceSubscribe?: boolean;
  }) {
    const chartChanged =
      Boolean(params.chart) &&
      (!this.currentChart ||
        this.currentChart.source !== params.chart!.source ||
        this.currentChart.symbolId !== params.chart!.symbolId ||
        this.currentChart.symbolCode !== params.chart!.symbolCode ||
        (this.currentChart.brokerSymbol || '') !== (params.chart!.brokerSymbol || '') ||
        (this.currentChart.mtSessionId || '') !== (params.chart!.mtSessionId || '') ||
        this.currentChart.granularity !== params.chart!.granularity);

    if (params.chart) this.currentChart = params.chart;
    if (params.smcSettings) this.currentSmcSettings = params.smcSettings;
    if (params.indicatorConfig) this.currentIndicatorConfig = params.indicatorConfig;
    if (params.slTpConfig) this.currentSlTpConfig = params.slTpConfig;
    if (params.signalScope) this.currentSignalScope = params.signalScope;
    if (typeof params.clientConfigSeq === 'number' && params.clientConfigSeq > this.currentClientConfigSeq) {
      this.currentClientConfigSeq = params.clientConfigSeq;
      writePersistedClientConfigSeq(params.clientConfigSeq);
    }

    if (!this.ws || this.ws.readyState !== WS_OPEN) {
      this.connect();
      return;
    }

    const seqPayload =
      this.currentClientConfigSeq > 0 ? { clientConfigSeq: this.currentClientConfigSeq } : {};
    const nextStrategySig = JSON.stringify({
      ind: this.currentIndicatorConfig,
      sl: this.currentSlTpConfig,
      sc: this.currentSignalScope,
      seq: this.currentClientConfigSeq,
    });
    const strategyFieldsChanged = nextStrategySig !== this.lastPushedStrategySig;

    if ((chartChanged || params.forceSubscribe) && this.currentChart) {
      if (this.configPushReady) {
        this.lastPushedStrategySig = nextStrategySig;
      }
      this.send({
        type: 'subscribe',
        userId: this.userId,
        clientId: this.clientId,
        chart: this.currentChart,
        smcSettings: this.currentSmcSettings,
        ...(this.configPushReady
          ? {
              indicatorConfig: this.currentIndicatorConfig,
              slTpConfig: this.currentSlTpConfig,
              signalScope: this.currentSignalScope,
              ...seqPayload,
            }
          : {}),
      });
    } else if ((this.configPushReady && strategyFieldsChanged) || params.chart || params.smcSettings) {
      const includeStrategy = this.configPushReady && strategyFieldsChanged;
      if (includeStrategy) {
        this.lastPushedStrategySig = nextStrategySig;
      }
      this.send({
        type: 'update_config',
        userId: this.userId,
        chart: params.chart,
        smcSettings: params.smcSettings,
        ...(includeStrategy
          ? {
              indicatorConfig: params.indicatorConfig ?? this.currentIndicatorConfig,
              slTpConfig: params.slTpConfig ?? this.currentSlTpConfig,
              signalScope: params.signalScope ?? this.currentSignalScope,
              ...seqPayload,
            }
          : {}),
      });
    }
  }

  public clearPendingSyncPush(): void {
    this.pendingSyncPush = null;
  }

  public pushFullConfigSync(payload: VpsSyncPayload): boolean {
    if (typeof payload.clientConfigSeq === 'number' && payload.clientConfigSeq > this.currentClientConfigSeq) {
      this.currentClientConfigSeq = Math.round(payload.clientConfigSeq);
      writePersistedClientConfigSeq(this.currentClientConfigSeq);
    }
    this.currentIndicatorConfig = payload.indicatorConfig;
    this.currentSlTpConfig = payload.slTpConfig;
    this.currentSignalScope = payload.signalScope;
    const seq = this.currentClientConfigSeq;
    this.lastPushedStrategySig = JSON.stringify({
      ind: this.currentIndicatorConfig,
      sl: this.currentSlTpConfig,
      sc: this.currentSignalScope,
      seq,
    });
    if (!this.ws || this.ws.readyState !== WS_OPEN) {
      this.pendingSyncPush = payload;
      this.connect();
      return false;
    }
    this.pendingSyncPush = null;
    return this.send({
      type: 'update_config',
      userId: this.userId,
      autoTradeConfig: payload.autoTradeConfig,
      indicatorConfig: payload.indicatorConfig,
      slTpConfig: payload.slTpConfig,
      signalScope: payload.signalScope,
      ...(payload.mtCredentials ? { mtCredentials: payload.mtCredentials } : {}),
      ...(payload.mtSessionId ? { mtSessionId: payload.mtSessionId } : {}),
      ...(seq > 0 ? { clientConfigSeq: seq } : {}),
      ...(payload.forceSync ? { forceSync: true } : {}),
    });
  }

  public pushAutoTradeConfig(autoTradeConfig: MtAutoTradeConfig, clientConfigSeq?: number): boolean {
    if (typeof clientConfigSeq === 'number' && clientConfigSeq > this.currentClientConfigSeq) {
      this.currentClientConfigSeq = Math.round(clientConfigSeq);
      writePersistedClientConfigSeq(this.currentClientConfigSeq);
    }
    if (!this.ws || this.ws.readyState !== WS_OPEN) {
      return false;
    }
    return this.send({
      type: 'update_config',
      userId: this.userId,
      autoTradeConfig,
      ...(this.currentClientConfigSeq > 0 ? { clientConfigSeq: this.currentClientConfigSeq } : {}),
    });
  }

  public loadMoreHistory(chart: VpsActiveChartConfig, beforeEpoch: number): boolean {
    return this.send({
      type: 'load_more_history',
      requestId: `hist_${this.nowFn()}`,
      userId: this.userId,
      chart,
      beforeEpoch,
    });
  }

  public requestSignals(): boolean {
    return this.send({
      type: 'request_signals',
      userId: this.userId,
    });
  }

  public markNotificationsRead(ids?: string[], all = false): boolean {
    return this.send({
      type: 'mark_notifications_read',
      userId: this.userId,
      ids,
      all,
    });
  }

  public openTerminal(params: {
    terminalId: string;
    ticket: string;
    cols?: number;
    rows?: number;
  }): boolean {
    return this.send({
      type: 'terminal:open',
      userId: this.userId,
      terminalId: params.terminalId,
      ticket: params.ticket,
      cols: params.cols,
      rows: params.rows,
    });
  }

  public sendTerminalInput(terminalId: string, data: string): boolean {
    return this.send({
      type: 'terminal:input',
      userId: this.userId,
      terminalId,
      data,
    });
  }

  public resizeTerminal(terminalId: string, cols: number, rows: number): boolean {
    return this.send({
      type: 'terminal:resize',
      userId: this.userId,
      terminalId,
      cols,
      rows,
    });
  }

  public closeTerminal(terminalId: string): boolean {
    return this.send({
      type: 'terminal:close',
      userId: this.userId,
      terminalId,
    });
  }

  private markInboundHeartbeat(now: number) {
    this.lastInboundAtMs = now;
    this.awaitingPongCycle = false;
    if (this.pongTimeoutTimer !== null) {
      clearTimeout(this.pongTimeoutTimer);
      this.pongTimeoutTimer = null;
    }
    const wasDegraded = this.connectionState === 'DEGRADED';
    this.consecutiveMissedHeartbeats = 0;
    this.disconnectReason = null;
    if (wasDegraded) {
      this.setTierState('CONNECTED', 'Heartbeat & stream kembali normal', 'info', 'heartbeat_recovered');
    }
  }

  private handleMessage(msg: VpsWsServerMessage) {
    if (!msg || typeof msg.type !== 'string') return;
    const now = this.nowFn();
    this.markInboundHeartbeat(now);

    switch (msg.type) {
      case 'hello': {
        this.hasEverConnected = true;
        this.initialProbeFailed = false;
        this.mode = msg.mode;
        this.vpsReachableFlag = true;
        this.vpsAgentActiveFlag = true;
        this.disconnectReason = null;
        this.lastHeartbeatAtMs = now;
        this.lastPongAtMs = now;
        this.setTierState('CONNECTED', `Terhubung ke ${msg.mode} (id=${this.clientId})`, 'info', 'ws_connected');
        break;
      }
      case 'pong': {
        this.lastPongAtMs = now;
        this.lastHeartbeatAtMs = now;
        if (typeof msg.ts === 'number') {
          this.latencyMs = Math.max(1, now - msg.ts);
        }
        if (this.connectionState !== 'CONNECTED') {
          this.setTierState('CONNECTED', `Pong diterima (${this.latencyMs ?? 1}ms)`, 'info', 'pong_recovered');
        } else {
          this.emitConnectionChange();
        }
        break;
      }
      case 'candles:snapshot': {
        const evt: VpsHistorySnapshotEvent = {
          source: msg.source,
          symbolId: msg.symbolId,
          symbolCode: msg.symbolCode,
          granularity: msg.granularity,
          candles: msg.candles,
          livePrice: msg.livePrice,
          prevPrice: msg.prevPrice,
          dayOpenPrice: msg.dayOpenPrice,
          bid: msg.bid ?? null,
          ask: msg.ask ?? null,
          earlier: msg.earlier,
          requestId: msg.requestId,
        };
        for (const cb of this.historyListeners) {
          try {
            cb(evt);
          } catch {}
        }
        break;
      }
      case 'candles:tick': {
        const evt: VpsTickEvent = {
          source: msg.source,
          symbolId: msg.symbolId,
          symbolCode: msg.symbolCode,
          granularity: msg.granularity,
          candle: msg.candle,
          isNewCandle: msg.isNewCandle,
          livePrice: msg.livePrice,
          prevPrice: msg.prevPrice,
          dayOpenPrice: msg.dayOpenPrice,
          bid: msg.bid ?? null,
          ask: msg.ask ?? null,
        };
        for (const cb of this.tickListeners) {
          try {
            cb(evt);
          } catch {}
        }
        break;
      }
      case 'indicator:update': {
        const evt: VpsIndicatorEvent = {
          source: msg.source,
          symbolId: msg.symbolId,
          granularity: msg.granularity,
          smcData: msg.smcData,
          computedAtMs: msg.computedAtMs,
          cacheHit: msg.cacheHit,
        };
        for (const cb of this.indicatorListeners) {
          try {
            cb(evt);
          } catch {}
        }
        break;
      }
      case 'signals:snapshot':
      case 'signals:update': {
        const evt: VpsSignalsEvent = {
          signals: msg.signals,
          activeCount: msg.activeCount,
          lastScanAtMs: msg.lastScanAtMs,
          isUpdate: msg.type === 'signals:update',
        };
        this.lastSignalsEvent = evt;
        for (const cb of this.signalsListeners) {
          try {
            cb(evt);
          } catch {}
        }
        break;
      }
      case 'vps:status': {
        this.lastStatus = msg.status;
        this.vpsReachableFlag = true;
        this.vpsAgentActiveFlag = Boolean(msg.status?.vpsProcessRunning ?? msg.status?.ok);
        this.mtConnectionStatus =
          msg.status?.mtSessionStatus ||
          (msg.status?.mtConnected ? 'connected' : 'disconnected');
        this.robotActiveFlag = Boolean(msg.status?.autoTradeEnabled);
        this.emitDiagnosticsOnly();
        for (const cb of this.statusListeners) {
          try {
            cb(msg.status);
          } catch {}
        }
        break;
      }
      case 'notification:new': {
        const evt = { notification: msg.notification, unreadCount: msg.unreadCount };
        for (const cb of this.notificationNewListeners) {
          try {
            cb(evt);
          } catch {}
        }
        break;
      }
      case 'notifications:read': {
        const evt = { ids: msg.ids, all: msg.all, unreadCount: msg.unreadCount };
        for (const cb of this.notificationsReadListeners) {
          try {
            cb(evt);
          } catch {}
        }
        break;
      }
      case 'terminal:ready': {
        const evt: VpsTerminalReadyEvent = {
          terminalId: msg.terminalId,
          username: msg.username,
          hostname: msg.hostname,
          shell: msg.shell,
          cols: msg.cols,
          rows: msg.rows,
          pid: msg.pid,
        };
        for (const cb of this.terminalReadyListeners) {
          try {
            cb(evt);
          } catch {}
        }
        break;
      }
      case 'terminal:data': {
        const evt: VpsTerminalDataEvent = {
          terminalId: msg.terminalId,
          data: msg.data,
        };
        for (const cb of this.terminalDataListeners) {
          try {
            cb(evt);
          } catch {}
        }
        break;
      }
      case 'terminal:exit': {
        const evt: VpsTerminalExitEvent = {
          terminalId: msg.terminalId,
          code: msg.code,
          reason: msg.reason,
        };
        for (const cb of this.terminalExitListeners) {
          try {
            cb(evt);
          } catch {}
        }
        break;
      }
      case 'terminal:error': {
        const evt: VpsTerminalErrorEvent = {
          terminalId: msg.terminalId,
          code: msg.code,
          message: msg.message,
        };
        for (const cb of this.terminalErrorListeners) {
          try {
            cb(evt);
          } catch {}
        }
        break;
      }
      case 'error':
      default:
        break;
    }
  }

  private emitDiagnosticsOnly() {
    const snapshot = this.getDiagnosticsSnapshot();
    for (const cb of this.diagnosticsListeners) {
      try {
        cb(snapshot);
      } catch {}
    }
    for (const cb of this.stateListeners) {
      try {
        cb(this.connectionState, snapshot);
      } catch {}
    }
  }

  private emitConnectionChange() {
    for (const cb of this.connectionListeners) {
      try {
        cb(this.connected, this.mode, this.latencyMs);
      } catch {}
    }
    this.emitDiagnosticsOnly();
  }

  public onHistorySnapshot(cb: HistorySnapshotListener): () => void {
    this.historyListeners.add(cb);
    return () => this.historyListeners.delete(cb);
  }

  public onTick(cb: TickListener): () => void {
    this.tickListeners.add(cb);
    return () => this.tickListeners.delete(cb);
  }

  public onIndicatorUpdate(cb: IndicatorListener): () => void {
    this.indicatorListeners.add(cb);
    return () => this.indicatorListeners.delete(cb);
  }

  public onSignalsUpdate(cb: SignalsListener): () => void {
    this.signalsListeners.add(cb);
    if (this.lastSignalsEvent) {
      try {
        cb(this.lastSignalsEvent);
      } catch {}
    }
    return () => this.signalsListeners.delete(cb);
  }

  public onVpsStatus(cb: VpsStatusListener): () => void {
    this.statusListeners.add(cb);
    if (this.lastStatus) {
      try {
        cb(this.lastStatus);
      } catch {}
    }
    return () => this.statusListeners.delete(cb);
  }

  public onConnectionChange(cb: ConnectionChangeListener): () => void {
    this.connectionListeners.add(cb);
    try {
      cb(this.connected, this.mode, this.latencyMs);
    } catch {}
    return () => this.connectionListeners.delete(cb);
  }

  public onStateChange(cb: ConnectionStateListener): () => void {
    this.stateListeners.add(cb);
    try {
      cb(this.connectionState, this.getDiagnosticsSnapshot());
    } catch {}
    return () => this.stateListeners.delete(cb);
  }

  public onDiagnosticsChange(cb: DiagnosticsChangeListener): () => void {
    this.diagnosticsListeners.add(cb);
    try {
      cb(this.getDiagnosticsSnapshot());
    } catch {}
    return () => this.diagnosticsListeners.delete(cb);
  }

  public onNotificationNew(cb: NotificationNewListener): () => void {
    this.notificationNewListeners.add(cb);
    return () => this.notificationNewListeners.delete(cb);
  }

  public onNotificationsRead(cb: NotificationsReadListener): () => void {
    this.notificationsReadListeners.add(cb);
    return () => this.notificationsReadListeners.delete(cb);
  }

  public onTerminalReady(cb: TerminalReadyListener): () => void {
    this.terminalReadyListeners.add(cb);
    return () => this.terminalReadyListeners.delete(cb);
  }

  public onTerminalData(cb: TerminalDataListener): () => void {
    this.terminalDataListeners.add(cb);
    return () => this.terminalDataListeners.delete(cb);
  }

  public onTerminalExit(cb: TerminalExitListener): () => void {
    this.terminalExitListeners.add(cb);
    return () => this.terminalExitListeners.delete(cb);
  }

  public onTerminalError(cb: TerminalErrorListener): () => void {
    this.terminalErrorListeners.add(cb);
    return () => this.terminalErrorListeners.delete(cb);
  }
}

export const vpsStreamService = new VpsStreamService();
