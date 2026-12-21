import type {
  AutoSignalIndicatorSettings,
  AutoSignalItem,
  AutoSignalSlTpConfig,
  Candle,
  MtAutoTradeConfig,
  NotificationItem,
  SmcCalculatedOutput,
  SmcMtfSettings,
  StopGridBotStrategyConfig,
  VpsActiveChartConfig,
  VpsConnectionProfile,
  VpsMarketSource,
  VpsSyncPayload,
  VpsWorkerStatus,
} from '../types';
import type { VpsWsClientMessage, VpsWsServerMessage } from '../backend/vps/vpsProtocol';

const LS_USER_ID_KEY = 'mfx_user_id_v1';
const LS_CLIENT_CONFIG_SEQ_KEY = 'mfx_vps_client_config_seq_v1';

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

class VpsStreamService {
  private readonly userId: string = getOrCreateVpsUserId();
  private ws: WebSocket | null = null;
  private connected = false;
  private mode: VpsStreamMode = 'offline';
  private latencyMs: number | undefined;

  private remoteProfileProvider: (() => VpsConnectionProfile | null) | null = null;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectAttempt = 0;
  private isDestroyed = false;
  private hasEverConnected = false;
  private initialProbeFailed = false;

  // Latest subscribed chart & user strategy config
  private currentChart: VpsActiveChartConfig | null = null;
  private currentSmcSettings: SmcMtfSettings | undefined;
  private currentIndicatorConfig: AutoSignalIndicatorSettings | undefined;
  private currentSlTpConfig: AutoSignalSlTpConfig | undefined;
  private currentStopGridConfig: StopGridBotStrategyConfig | undefined;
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

  constructor() {
    if (typeof window !== 'undefined') {
      const onResume = () => {
        if (this.isDestroyed) return;
        const hasRemote = Boolean(this.remoteProfileProvider?.()?.host);
        if (document.visibilityState === 'visible' && !this.connected && (hasRemote || !this.cloudModeUnavailable)) {
          this.reconnectAttempt = 0;
          this.connect();
        }
      };
      document.addEventListener('visibilitychange', onResume);
      window.addEventListener('online', onResume);
    }
  }

  public getUserId(): string {
    return this.userId;
  }

  public isConnected(): boolean {
    return this.connected;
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

  public getLastStatus(): VpsWorkerStatus | null {
    return this.lastStatus;
  }

  public hasSignalsSnapshot(): boolean {
    return this.lastSignalsEvent !== null;
  }

  public getLastSignalsEvent(): VpsSignalsEvent | null {
    return this.lastSignalsEvent;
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
    stopGridConfig?: StopGridBotStrategyConfig;
    signalScope?: { symbolIds: string[] };
    clientConfigSeq?: number;
  }): void {
    if (params.indicatorConfig) this.currentIndicatorConfig = params.indicatorConfig;
    if (params.slTpConfig) this.currentSlTpConfig = params.slTpConfig;
    if (params.stopGridConfig) this.currentStopGridConfig = params.stopGridConfig;
    if (params.signalScope) this.currentSignalScope = params.signalScope;
    if (typeof params.clientConfigSeq === 'number' && params.clientConfigSeq > this.currentClientConfigSeq) {
      this.currentClientConfigSeq = Math.round(params.clientConfigSeq);
      writePersistedClientConfigSeq(this.currentClientConfigSeq);
    }
    this.lastPushedStrategySig = JSON.stringify({
      ind: this.currentIndicatorConfig,
      sl: this.currentSlTpConfig,
      sg: this.currentStopGridConfig,
      sc: this.currentSignalScope,
      seq: this.currentClientConfigSeq,
    });
  }

  public bumpClientConfigSeq(): number {
    const remoteSeq = Number(this.lastStatus?.lastClientConfigSeq || 0);
    const nextSeq = Math.max(this.currentClientConfigSeq + 1, remoteSeq + 1, Date.now());
    this.currentClientConfigSeq = nextSeq;
    writePersistedClientConfigSeq(nextSeq);
    return nextSeq;
  }

  public notifyRemoteProfileChanged(profile: VpsConnectionProfile | null) {
    if (typeof window === 'undefined') return;
    this.configPushReady = false;
    this.reconnectAttempt = 0;
    if (profile && profile.host) {
      this.cloudModeUnavailable = false;
    }
    this.reconnect();
  }

  private async buildWsUrlAsync(): Promise<string | null> {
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
    });
    return `${proto}//${host}/api/vps/ws?${params.toString()}`;
  }

  public connect() {
    if (typeof window === 'undefined') return;
    this.isDestroyed = false;

    if (
      this.connectInFlight ||
      (this.ws &&
        (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING))
    ) {
      return;
    }

    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const myNonce = ++this.connectNonce;
    this.connectInFlight = true;

    void this.openSocketAsync(myNonce);
  }

  private async openSocketAsync(nonce: number) {
    try {
      const wsUrl = await this.buildWsUrlAsync();
      if (this.isDestroyed || nonce !== this.connectNonce) {
        return;
      }
      if (!wsUrl) {
        this.connectInFlight = false;
        if (!this.hasEverConnected && !this.initialProbeFailed) {
          this.initialProbeFailed = true;
          this.emitConnectionChange();
        }
        return;
      }
      const socket = new WebSocket(wsUrl);
      this.ws = socket;
      this.connectInFlight = false;

      socket.onopen = () => {
        if (this.ws !== socket) return;
        this.reconnectAttempt = 0;
        this.startPingLoop();
        // Subscribe to active chart for display; never blindly overwrite VPS strategy/auto-trade config on reconnect
        if (this.currentChart) {
          this.send({
            type: 'subscribe',
            userId: this.userId,
            chart: this.currentChart,
            smcSettings: this.currentSmcSettings,
            ...(this.configPushReady
              ? {
                  indicatorConfig: this.currentIndicatorConfig,
                  slTpConfig: this.currentSlTpConfig,
                  ...(this.currentStopGridConfig ? { stopGridConfig: this.currentStopGridConfig } : {}),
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

      socket.onclose = () => {
        if (this.ws !== socket) return;
        this.ws = null;
        this.stopPingLoop();
        if (this.connected) {
          this.connected = false;
          this.mode = 'offline';
          this.emitConnectionChange();
        } else if (!this.hasEverConnected && !this.initialProbeFailed) {
          this.initialProbeFailed = true;
          this.emitConnectionChange();
        }
        if (!this.isDestroyed) {
          this.scheduleReconnect();
        }
      };

      socket.onerror = () => {
        // onclose handles backoff reconnect cleanly
      };
    } catch {
      if (nonce === this.connectNonce) {
        this.connectInFlight = false;
        this.scheduleReconnect();
      }
    } finally {
      if (nonce === this.connectNonce) {
        this.connectInFlight = false;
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
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    if (this.connected) {
      this.connected = false;
      this.mode = 'offline';
      this.emitConnectionChange();
    }
  }

  public reconnect() {
    this.connectNonce += 1;
    this.connectInFlight = false;
    this.stopPingLoop();
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close();
      } catch {
        // ignore
      }
    }
    this.connected = false;
    this.mode = 'offline';
    this.lastSignalsEvent = null;
    this.lastStatus = null;
    this.emitConnectionChange();
    this.connect();
  }

  private scheduleReconnect() {
    if (typeof window === 'undefined' || this.reconnectTimer !== null || this.isDestroyed) return;
    const delays = this.hasEverConnected
      ? [1000, 2000, 4000, 8000, 15000]
      : [8000, 20000, 45000, 90000, 120000];
    const delay = delays[Math.min(this.reconnectAttempt, delays.length - 1)];
    this.reconnectAttempt += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private startPingLoop() {
    this.stopPingLoop();
    if (typeof window === 'undefined') return;
    this.send({ type: 'ping', ts: Date.now() });
    this.pingTimer = window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.send({ type: 'ping', ts: Date.now() });
      }
    }, 20_000);
  }

  private stopPingLoop() {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private send(msg: VpsWsClientMessage): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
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

    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.connect();
      return;
    }

    const seqPayload =
      this.currentClientConfigSeq > 0 ? { clientConfigSeq: this.currentClientConfigSeq } : {};
    const nextStrategySig = JSON.stringify({
      ind: this.currentIndicatorConfig,
      sl: this.currentSlTpConfig,
      sg: this.currentStopGridConfig,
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
        chart: this.currentChart,
        smcSettings: this.currentSmcSettings,
        ...(this.configPushReady
          ? {
              indicatorConfig: this.currentIndicatorConfig,
              slTpConfig: this.currentSlTpConfig,
              ...(this.currentStopGridConfig ? { stopGridConfig: this.currentStopGridConfig } : {}),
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
              ...(this.currentStopGridConfig ? { stopGridConfig: this.currentStopGridConfig } : {}),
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
    if (payload.stopGridConfig) this.currentStopGridConfig = payload.stopGridConfig;
    this.currentSignalScope = payload.signalScope;
    const seq = this.currentClientConfigSeq;
    this.lastPushedStrategySig = JSON.stringify({
      ind: this.currentIndicatorConfig,
      sl: this.currentSlTpConfig,
      sg: this.currentStopGridConfig,
      sc: this.currentSignalScope,
      seq,
    });
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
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
      ...(payload.stopGridConfig ? { stopGridConfig: payload.stopGridConfig } : {}),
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
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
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
      requestId: `hist_${Date.now()}`,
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

  private handleMessage(msg: VpsWsServerMessage) {
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'hello': {
        this.connected = true;
        this.hasEverConnected = true;
        this.initialProbeFailed = false;
        this.mode = msg.mode;
        this.emitConnectionChange();
        break;
      }
      case 'pong': {
        if (typeof msg.ts === 'number') {
          this.latencyMs = Math.max(1, Date.now() - msg.ts);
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

  private emitConnectionChange() {
    for (const cb of this.connectionListeners) {
      try {
        cb(this.connected, this.mode, this.latencyMs);
      } catch {}
    }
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
