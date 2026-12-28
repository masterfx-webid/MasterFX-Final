import http from 'node:http';
import crypto from 'node:crypto';
import type { Duplex } from 'node:stream';
import { WebSocketServer, WebSocket as WsClient } from 'ws';
import {
  EXPECTED_VPS_WORKER_BUILD_VERSION,
  type AutoSignalItem,
  type Candle,
  type DEFAULT_SMC_MTF_SETTINGS,
  type ExecutionAuthorityState,
  type SmcMtfSettings,
  type VpsActiveChartConfig,
  type VpsMtCredentialsPayload,
  type VpsSyncPayload,
  type VpsWorkerStatus,
} from '../../types';
import {
  AUTO_SIGNAL_INDICATOR_KEYS,
  collectStrategySymbolIds,
  computeUserSignalConfigHash,
  getPreferredLowerTimeframe,
  getStrategyBotRules,
  getStrategySlTpConfig,
  isSignalMatchingUserConfig,
  isSignalTrulyActive,
  normalizeIndicatorSettings,
  normalizeSlTpConfig,
} from '../../services/autoSignalEngine';

export const VPS_WORKER_BUILD_VERSION = EXPECTED_VPS_WORKER_BUILD_VERSION;
import { VpsStorage } from './vpsStorage';
import { collectVpsSystemTelemetry } from './vpsTelemetry';
import { MarketTickEvent, VpsMarketDataEngine } from './vpsMarketDataEngine';
import { VpsIndicatorEngine } from './vpsIndicatorEngine';
import { SignalsChangedEvent, VpsSignalEngine } from './vpsSignalEngine';
import { VpsAutoTradeEngine } from './vpsAutoTradeEngine';
import { VpsNotificationEngine, validatePushSubscriptionInput } from './vpsNotificationEngine';
import { VpsTerminalManager } from './vpsTerminalManager';
import { registerCommunityMessageListener } from '../routes/community';
import {
  buildMarketSeriesKey,
  normalizeSymbolCodeForSource,
  normalizeVpsSource,
  sanitizeVpsUserId,
  VpsWsClientMessage,
  VpsWsServerMessage,
} from './vpsProtocol';

interface WsClientSession {
  ws: WsClient;
  userId: string;
  initialUserId: string;
  clientId: string;
  remoteIp: string;
  chart: VpsActiveChartConfig | null;
  seriesKey: string | null;
  releaseBrokerWatch: (() => void) | null;
  lastIndicatorPushAtMs: number;
  indicatorPendingTimer: NodeJS.Timeout | null;
  pendingTickEvt: MarketTickEvent | null;
  tickFlushTimer: NodeJS.Timeout | null;
  lastTickFlushAtMs: number;
  isAlive: boolean;
  missedHeartbeats: number;
  lastHeartbeatAtMs: number;
  lastPongAtMs: number;
  disposed: boolean;
}

export class VpsOrchestrator {
  public static readonly HEARTBEAT_INTERVAL_MS = 20_000;
  public static readonly MAX_MISSED_HEARTBEATS = 3;

  public readonly mode: 'remote-vps' | 'cloud-vps';
  public readonly storage: VpsStorage;
  public readonly marketData: VpsMarketDataEngine;
  public readonly indicators: VpsIndicatorEngine;
  public readonly signals: VpsSignalEngine;
  public readonly autoTrade: VpsAutoTradeEngine;
  public readonly notifications: VpsNotificationEngine;
  public readonly terminal: VpsTerminalManager;

  private readonly startedAtMs = Date.now();
  private wss: WebSocketServer;
  private clients = new Set<WsClientSession>();
  private activeClientByUser = new Map<string, WsClientSession>();
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private unregisterCommunityListener: (() => void) | null = null;
  private started = false;
  private signalConfigHashCache = new Map<string, { versionKey: string; hash: string }>();
  private lastSyncLogByUser = new Map<string, { label: string; atMs: number }>();

  constructor(options?: {
    mode?: 'remote-vps' | 'cloud-vps';
    stateFilePath?: string;
    dataDir?: string;
  }) {
    this.mode = options?.mode || 'remote-vps';
    this.storage = new VpsStorage({
      stateFilePath: options?.stateFilePath,
      dataDir: options?.dataDir,
    });
    this.marketData = new VpsMarketDataEngine(this.storage);
    this.indicators = new VpsIndicatorEngine(this.marketData, this.storage);
    this.signals = new VpsSignalEngine(this.storage, this.marketData);
    this.autoTrade = new VpsAutoTradeEngine(this.storage, this.marketData);
    this.notifications = new VpsNotificationEngine(this.storage, this.mode);
    this.terminal = new VpsTerminalManager({ mode: this.mode, storage: this.storage });

    // Connect broker session resolver & recoverer cleanly without leaking credentials
    this.marketData.setBrokerSessionResolver((uid) => this.autoTrade.getBrokerSessionId(uid));
    this.marketData.setBrokerSessionRecoverer((uid) => this.autoTrade.recoverBrokerSession(uid));
    this.marketData.setBrokerSymbolResolver((uid, sym) =>
      this.autoTrade.resolveBrokerSymbolForUser(uid, sym)
    );
    this.signals.setBrokerSymbolMetaResolver((uid, sym) =>
      this.autoTrade.getBrokerSymbolMetaForUser(uid, sym)
    );
    this.signals.setInstitutionalEventsResolver(() =>
      this.autoTrade.getInstitutionalEconomicEventsForGuard()
    );
    this.signals.setInstitutionalLiveGuardResolver((uid, sym) =>
      this.autoTrade.getInstitutionalLiveGuardContext(uid, sym)
    );
    this.notifications.setWsBroadcaster((uid, msg) => this.broadcastToUser(uid, msg));

    this.wss = new WebSocketServer({ noServer: true, perMessageDeflate: false });
    this.bindEngineEvents();
    this.bindWsServer();
  }

  public start() {
    if (this.started) return;
    this.started = true;
    this.marketData.syncPersistentBrokerSubscriptions();
    this.marketData.start();
    this.signals.start();
    this.autoTrade.start();
    this.notifications.start();

    if (this.mode === 'cloud-vps' && !this.unregisterCommunityListener) {
      this.unregisterCommunityListener = registerCommunityMessageListener((evt) => {
        this.notifications.handleCommunityEvent(evt);
      });
    }

    this.heartbeatTimer = setInterval(() => {
      const nowMs = Date.now();
      for (const client of Array.from(this.clients)) {
        if (!client.isAlive) {
          client.missedHeartbeats += 1;
          if (client.missedHeartbeats >= VpsOrchestrator.MAX_MISSED_HEARTBEATS) {
            this.cleanupClient(client);
            try {
              client.ws.close(4001, 'Heartbeat timeout after 3 missed pings');
            } catch {
              try {
                client.ws.terminate();
              } catch {
                // ignore
              }
            }
            continue;
          }
        }
        client.isAlive = false;
        client.lastHeartbeatAtMs = nowMs;
        try {
          if (client.ws.readyState === WsClient.OPEN) {
            client.ws.ping();
          }
        } catch {
          // ignore
        }
      }
    }, VpsOrchestrator.HEARTBEAT_INTERVAL_MS);
  }

  public stop() {
    this.started = false;
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.unregisterCommunityListener) {
      this.unregisterCommunityListener();
      this.unregisterCommunityListener = null;
    }
    this.terminal.shutdown();
    this.notifications.stop();
    this.autoTrade.stop();
    this.signals.stop();
    this.marketData.stop();

    for (const client of this.clients) {
      this.cleanupClient(client);
      try {
        client.ws.close(1001, 'VPS orchestrator shutting down');
      } catch {
        // ignore
      }
    }
    this.clients.clear();
    try {
      this.wss.close();
    } catch {
      // ignore
    }
    this.storage.flushAllAndClose();
  }

  private bindEngineEvents() {
    this.marketData.on('tick', (evt: MarketTickEvent) => {
      this.signals.handleMarketTick(evt);

      if (evt.userId) {
        void this.autoTrade.syncOpenTradesOnTick(evt.userId);
      } else {
        for (const uid of this.autoTrade.getActiveOpenTradeUserIdsForSymbol(evt.symbolCode)) {
          void this.autoTrade.syncOpenTradesOnTick(uid);
        }
      }

      for (const client of this.clients) {
        if (!client.seriesKey || client.seriesKey !== evt.seriesKey) continue;
        if (evt.source === 'broker' && evt.userId !== client.userId) continue;
        this.queueTickForClient(client, evt);
      }
    });

    this.signals.on('signalsChanged', (evt: SignalsChangedEvent) => {
      this.notifications.handleSignalsChanged(evt);
      void this.autoTrade.processSignalsForUser(evt.userId, evt.signals);

      const msg: VpsWsServerMessage = {
        type: 'signals:update',
        userId: evt.userId,
        signals: evt.signals,
        activeCount: this.countActiveSignalsForUser(evt.userId, evt.signals),
        lastScanAtMs: evt.lastScanAtMs,
      };
      this.broadcastToUser(evt.userId, msg);
      this.broadcastToUser(evt.userId, {
        type: 'vps:status',
        userId: evt.userId,
        status: this.buildPublicStatus(evt.userId),
      });
    });

    this.autoTrade.on('tradeEvent', (evt) => {
      this.notifications.handleTradeEvent(evt);
    });

    this.autoTrade.on('userUpdated', (uid: string) => {
      this.broadcastToUser(uid, {
        type: 'vps:status',
        userId: uid,
        status: this.buildPublicStatus(uid),
      });
    });

    this.autoTrade.on('signalsUpdated', (uid: string) => {
      const signals = this.storage.getUserSignals(uid);
      this.broadcastToUser(uid, {
        type: 'signals:update',
        userId: uid,
        signals,
        activeCount: this.countActiveSignalsForUser(uid, signals),
        lastScanAtMs: Date.now(),
      });
      this.broadcastToUser(uid, {
        type: 'vps:status',
        userId: uid,
        status: this.buildPublicStatus(uid),
      });
    });

    this.autoTrade.on('reconnected', (uid: string) => {
      this.marketData.syncPersistentBrokerSubscriptions();
      void this.autoTrade
        .ensureMtSessionConnected(uid, { bypassBackoff: true, forceVerify: true })
        .then(() => this.signals.scanUserNow(uid, { notifyAlways: true, configChanged: true }))
        .then((scannedSignals) => {
          if (this.storage.getUserState(uid).autoTradeConfig.enabled) {
            void this.autoTrade
              .processSignalsForUser(uid, scannedSignals)
              .then(() => this.autoTrade.tickAllArmedUsers());
          }
        })
        .catch(() => {});
      this.broadcastToUser(uid, {
        type: 'vps:status',
        userId: uid,
        status: this.buildPublicStatus(uid),
      });
    });
  }

  private attachSessionToUser(rawUserId: string, session: WsClientSession) {
    const uid = sanitizeVpsUserId(rawUserId);
    if (session.disposed) return;

    const prevUid = session.userId;
    if (prevUid && prevUid !== uid && this.activeClientByUser.get(prevUid) === session) {
      this.activeClientByUser.delete(prevUid);
    }

    session.userId = uid;
    const existing = this.activeClientByUser.get(uid);
    if (existing && existing !== session) {
      this.activeClientByUser.set(uid, session);
      this.cleanupClient(existing);
      try {
        existing.ws.close(4000, 'Replaced by newer connection for user');
      } catch {
        try {
          existing.ws.terminate();
        } catch {
          // ignore
        }
      }
      return;
    }

    this.activeClientByUser.set(uid, session);
  }

  public getConnectedClientCountForUser(rawUserId: string): number {
    const uid = sanitizeVpsUserId(rawUserId);
    let count = 0;
    for (const c of this.clients) {
      if (!c.disposed && c.userId === uid) count += 1;
    }
    return count;
  }

  private bindWsServer() {
    this.wss.on('connection', (ws: WsClient, req: http.IncomingMessage) => {
      const reqUrl = new URL(req.url || '/ws', 'http://127.0.0.1');
      const initialUserId = sanitizeVpsUserId(reqUrl.searchParams.get('userId'));
      const rawClientId = String(reqUrl.searchParams.get('clientId') || '').trim().slice(0, 64);
      const clientId = rawClientId || `ws_${crypto.randomBytes(6).toString('hex')}`;
      const fwdFor = req.headers['x-forwarded-for'];
      const remoteIp =
        (typeof fwdFor === 'string' ? fwdFor.split(',')[0].trim() : '') ||
        req.socket?.remoteAddress ||
        'unknown';
      const nowMs = Date.now();

      const session: WsClientSession = {
        ws,
        userId: initialUserId,
        initialUserId,
        clientId,
        remoteIp,
        chart: null,
        seriesKey: null,
        releaseBrokerWatch: null,
        lastIndicatorPushAtMs: 0,
        indicatorPendingTimer: null,
        pendingTickEvt: null,
        tickFlushTimer: null,
        lastTickFlushAtMs: 0,
        isAlive: true,
        missedHeartbeats: 0,
        lastHeartbeatAtMs: nowMs,
        lastPongAtMs: nowMs,
        disposed: false,
      };
      this.clients.add(session);
      this.attachSessionToUser(initialUserId, session);

      this.sendWs(ws, {
        type: 'hello',
        mode: this.mode,
        userId: initialUserId,
        uptimeSec: Math.floor((Date.now() - this.startedAtMs) / 1000),
        dbEngine: this.storage.dbEngine,
        serverTimeMs: Date.now(),
        connectionId: clientId,
      });

      ws.on('pong', () => {
        const pongNow = Date.now();
        session.isAlive = true;
        session.missedHeartbeats = 0;
        session.lastPongAtMs = pongNow;
        session.lastHeartbeatAtMs = pongNow;
      });

      ws.on('message', (raw) => {
        try {
          const text = typeof raw === 'string' ? raw : raw.toString('utf8');
          const msg = JSON.parse(text) as VpsWsClientMessage;
          void this.handleWsClientMessage(session, msg);
        } catch (err: any) {
          this.sendWs(ws, { type: 'error', message: err?.message || 'Pesan WS tidak valid' });
        }
      });

      ws.on('close', () => {
        this.cleanupClient(session);
      });

      ws.on('error', () => {
        this.cleanupClient(session);
      });
    });
  }

  private cleanupClient(session: WsClientSession) {
    if (session.disposed) return;
    session.disposed = true;
    this.terminal.closeClientSessions(session, 'ws_disconnected');
    if (session.releaseBrokerWatch) {
      session.releaseBrokerWatch();
      session.releaseBrokerWatch = null;
    }
    if (session.indicatorPendingTimer) {
      clearTimeout(session.indicatorPendingTimer);
      session.indicatorPendingTimer = null;
    }
    if (session.tickFlushTimer) {
      clearTimeout(session.tickFlushTimer);
      session.tickFlushTimer = null;
    }
    this.clients.delete(session);
    if (session.userId && this.activeClientByUser.get(session.userId) === session) {
      this.activeClientByUser.delete(session.userId);
    }
  }

  private sendWs(ws: WsClient, msg: VpsWsServerMessage) {
    if (ws.readyState !== WsClient.OPEN) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // ignore send errors on closing socket
    }
  }

  public broadcastToUser(userId: string, msg: VpsWsServerMessage) {
    const uid = sanitizeVpsUserId(userId);
    for (const client of this.clients) {
      if (client.userId === uid) {
        this.sendWs(client.ws, msg);
      }
    }
  }

  private queueTickForClient(client: WsClientSession, evt: MarketTickEvent) {
    const prevPending = client.pendingTickEvt;
    // Always preserve isNewCandle = true if any tick in burst opened a new bar
    const combinedIsNewCandle = Boolean(prevPending?.isNewCandle || evt.isNewCandle);
    client.pendingTickEvt = prevPending
      ? { ...evt, isNewCandle: combinedIsNewCandle }
      : evt;

    const nowMs = Date.now();
    const elapsedSinceLastFlush = nowMs - client.lastTickFlushAtMs;

    if (combinedIsNewCandle || (!client.tickFlushTimer && elapsedSinceLastFlush >= 20)) {
      if (client.tickFlushTimer) {
        clearTimeout(client.tickFlushTimer);
        client.tickFlushTimer = null;
      }
      this.flushTickToClient(client);
      return;
    }

    if (!client.tickFlushTimer) {
      const waitMs = Math.max(4, 20 - elapsedSinceLastFlush);
      client.tickFlushTimer = setTimeout(() => {
        client.tickFlushTimer = null;
        this.flushTickToClient(client);
      }, waitMs);
    }
  }

  private flushTickToClient(client: WsClientSession) {
    const evt = client.pendingTickEvt;
    client.pendingTickEvt = null;
    if (!evt || !client.chart) return;
    client.lastTickFlushAtMs = Date.now();

    this.sendWs(client.ws, {
      type: 'candles:tick',
      source: evt.source,
      symbolId: client.chart.symbolId,
      symbolCode: evt.symbolCode,
      granularity: evt.granularity,
      candle: evt.candle,
      isNewCandle: evt.isNewCandle,
      livePrice: evt.livePrice,
      prevPrice: evt.prevPrice,
      dayOpenPrice: evt.dayOpenPrice,
      ...(typeof evt.bid === 'number' && evt.bid > 0 ? { bid: evt.bid } : {}),
      ...(typeof evt.ask === 'number' && evt.ask > 0 ? { ask: evt.ask } : {}),
      serverTimeMs: Date.now(),
    });

    this.scheduleIndicatorPushForClient(client, evt.isNewCandle);
  }

  private scheduleIndicatorPushForClient(client: WsClientSession, immediate: boolean) {
    const elapsed = Date.now() - client.lastIndicatorPushAtMs;
    if (immediate || elapsed >= 2500) {
      if (client.indicatorPendingTimer) {
        clearTimeout(client.indicatorPendingTimer);
        client.indicatorPendingTimer = null;
      }
      void this.pushIndicatorsToClient(client, false);
      return;
    }
    if (!client.indicatorPendingTimer) {
      client.indicatorPendingTimer = setTimeout(() => {
        client.indicatorPendingTimer = null;
        void this.pushIndicatorsToClient(client, false);
      }, Math.max(200, 2500 - elapsed));
    }
  }

  private async pushIndicatorsToClient(client: WsClientSession, waitForMissingHtf: boolean) {
    if (!client.chart || client.ws.readyState !== WsClient.OPEN) return;
    const chart = client.chart;
    const source = normalizeVpsSource(chart.source, chart.symbolId);
    const code = normalizeSymbolCodeForSource(source, chart.symbolCode, chart.brokerSymbol);
    const gran = Math.max(60, Math.round(Number(chart.granularity) || 300));
    const series = this.marketData.getSeriesIfLoaded(
      source,
      code,
      gran,
      source === 'broker' ? client.userId : undefined
    );
    if (!series || series.candles.length === 0) return;

    const userState = this.storage.getUserState(client.userId);
    const { output, cacheHit, computedAtMs } = await this.indicators.computeForSeries({
      source,
      symbolId: chart.symbolId,
      symbolCode: code,
      granularity: gran,
      settings: userState.smcSettings,
      candles: series.candles,
      userId: source === 'broker' ? client.userId : undefined,
      waitForMissingHtf,
    });

    client.lastIndicatorPushAtMs = Date.now();
    this.sendWs(client.ws, {
      type: 'indicator:update',
      userId: client.userId,
      source,
      symbolId: chart.symbolId,
      granularity: gran,
      smcData: output,
      computedAtMs,
      cacheHit,
    });
  }

  private async handleWsClientMessage(client: WsClientSession, msg: VpsWsClientMessage) {
    if (!msg || typeof msg.type !== 'string') return;

    const msgNow = Date.now();
    client.isAlive = true;
    client.missedHeartbeats = 0;
    client.lastPongAtMs = msgNow;
    client.lastHeartbeatAtMs = msgNow;

    if (msg.type === 'ping') {
      if (msg.clientId) {
        client.clientId = String(msg.clientId).slice(0, 64);
      }
      this.sendWs(client.ws, {
        type: 'pong',
        ts: msg.ts,
        serverTimeMs: msgNow,
      });
      return;
    }

    if (
      msg.type === 'terminal:open' ||
      msg.type === 'terminal:input' ||
      msg.type === 'terminal:resize' ||
      msg.type === 'terminal:close'
    ) {
      const requestedUid = sanitizeVpsUserId(msg.userId);
      if (requestedUid !== client.initialUserId) {
        this.storage.recordTerminalAudit({
          userId: requestedUid,
          terminalId: msg.terminalId || '',
          event: 'cross_user_denied',
          username: 'root',
          remoteIp: client.remoteIp,
          detail: `WebSocket terikat ke ${client.initialUserId}, menolak operasi terminal sebagai ${requestedUid}`,
        });
        this.sendWs(client.ws, {
          type: 'terminal:error',
          userId: client.initialUserId,
          terminalId: msg.terminalId,
          code: 'CROSS_USER_DENIED',
          message: 'Akses terminal lintas pengguna tidak diizinkan.',
        });
        return;
      }

      if (msg.type === 'terminal:open') {
        const res = this.terminal.openSession({
          userId: client.initialUserId,
          terminalId: msg.terminalId,
          ticket: msg.ticket,
          cols: msg.cols,
          rows: msg.rows,
          remoteIp: client.remoteIp,
          clientRef: client,
          onData: (chunk) => {
            this.sendWs(client.ws, {
              type: 'terminal:data',
              userId: client.initialUserId,
              terminalId: msg.terminalId,
              data: chunk,
            });
          },
          onExit: (code, reason) => {
            this.sendWs(client.ws, {
              type: 'terminal:exit',
              userId: client.initialUserId,
              terminalId: msg.terminalId,
              code,
              reason,
            });
          },
        });
        if (!res.ok) {
          const errRes = res as { ok: false; code: string; message: string };
          this.sendWs(client.ws, {
            type: 'terminal:error',
            userId: client.initialUserId,
            terminalId: msg.terminalId,
            code: errRes.code,
            message: errRes.message,
          });
          return;
        }
        this.sendWs(client.ws, {
          type: 'terminal:ready',
          userId: client.initialUserId,
          terminalId: res.terminalId,
          username: res.username,
          hostname: res.hostname,
          shell: res.shell,
          cols: res.cols,
          rows: res.rows,
          pid: res.pid,
        });
        return;
      }

      if (msg.type === 'terminal:input') {
        const res = this.terminal.writeInput({
          terminalId: msg.terminalId,
          userId: client.initialUserId,
          clientRef: client,
          data: msg.data,
        });
        if (!res.ok) {
          this.sendWs(client.ws, {
            type: 'terminal:error',
            userId: client.initialUserId,
            terminalId: msg.terminalId,
            code: res.code,
            message: res.error || 'Input terminal gagal dikirim.',
          });
        }
        return;
      }

      if (msg.type === 'terminal:resize') {
        this.terminal.resize({
          terminalId: msg.terminalId,
          userId: client.initialUserId,
          clientRef: client,
          cols: msg.cols,
          rows: msg.rows,
        });
        return;
      }

      if (msg.type === 'terminal:close') {
        this.terminal.closeSession(msg.terminalId, client.initialUserId, client, 'user_closed');
        return;
      }
      return;
    }

    const uid = sanitizeVpsUserId((msg as any).userId || client.userId);
    if (uid !== client.userId || this.activeClientByUser.get(uid) !== client) {
      this.attachSessionToUser(uid, client);
    }

    if (msg.type === 'mark_notifications_read') {
      this.notifications.markReadAndBroadcast(uid, msg.ids, Boolean(msg.all));
      return;
    }

    if (msg.type === 'request_signals') {
      this.storage.pruneStaleAndOutOfScopeOpenSignals(uid, (sig) =>
        this.resolveSignalLiveMeta(uid, sig)
      );
      const sigs = this.storage.getUserSignals(uid);
      this.sendWs(client.ws, {
        type: 'signals:snapshot',
        userId: uid,
        signals: sigs,
        activeCount: this.countActiveSignalsForUser(uid, sigs),
        lastScanAtMs: this.signals.getLastScanAtMs(),
      });
      void this.signals.scanUserNow(uid, { notifyAlways: true });
      return;
    }

    if (msg.type === 'load_more_history') {
      const source = normalizeVpsSource(msg.chart.source, msg.chart.symbolId);
      const code = normalizeSymbolCodeForSource(
        source,
        msg.chart.symbolCode,
        msg.chart.brokerSymbol
      );
      const gran = Math.max(60, Math.round(Number(msg.chart.granularity) || 300));
      const res = await this.marketData.loadEarlierCandles({
        source,
        symbolCode: code,
        granularity: gran,
        beforeEpoch: Number(msg.beforeEpoch),
        userId: source === 'broker' ? uid : undefined,
      });
      const series = this.marketData.getSeriesIfLoaded(
        source,
        code,
        gran,
        source === 'broker' ? uid : undefined
      );
      this.sendWs(client.ws, {
        type: 'candles:snapshot',
        source,
        symbolId: msg.chart.symbolId,
        symbolCode: code,
        granularity: gran,
        candles: res.olderBars,
        livePrice: series?.livePrice ?? null,
        prevPrice: series?.prevPrice ?? null,
        dayOpenPrice: series?.dayOpenPrice ?? null,
        earlier: true,
        requestId: msg.requestId,
        serverTimeMs: Date.now(),
      });
      if (res.addedCount > 0) {
        setTimeout(() => {
          void this.pushIndicatorsToClient(client, false).catch(() => {});
        }, 120);
      }
      return;
    }

    if (msg.type === 'subscribe' || msg.type === 'update_config') {
      const forceSync = msg.type === 'update_config' && Boolean(msg.forceSync);
      const incomingSeq =
        typeof msg.clientConfigSeq === 'number' && Number.isFinite(msg.clientConfigSeq) && msg.clientConfigSeq > 0
          ? Math.round(msg.clientConfigSeq)
          : 0;
      const curState = this.storage.getUserState(uid);
      const curSeq = curState.lastClientConfigSeq ?? 0;
      const hasStrategyPayload = Boolean(
        msg.autoTradeConfig || msg.indicatorConfig || msg.slTpConfig || msg.signalScope
      );
      const incomingAllDisabled = Boolean(
        msg.indicatorConfig &&
          !Object.values(msg.indicatorConfig).some((entry: any) => Boolean(entry && entry.enabled))
      );
      const serverHasEnabled = Object.values(curState.indicatorConfig || {}).some((entry: any) =>
        Boolean(entry && entry.enabled)
      );
      const isStaleStrategySeq =
        !forceSync &&
        curSeq > 0 &&
        (incomingSeq === 0 ||
          incomingSeq < curSeq ||
          (msg.type === 'subscribe' && Boolean(curState.hasUserConfig) && incomingSeq === curSeq));
      const blockSubscribeReset =
        msg.type === 'subscribe' &&
        Boolean(curState.hasUserConfig) &&
        serverHasEnabled &&
        incomingAllDisabled &&
        incomingSeq <= curSeq;

      const hasBotConfigChanges = Boolean(
        hasStrategyPayload && (forceSync || (!isStaleStrategySeq && !blockSubscribeReset))
      );
      const incomingCreds =
        msg.type === 'update_config' && msg.mtCredentials?.accountNumber ? msg.mtCredentials : null;
      const incomingSessionId =
        msg.type === 'update_config'
          ? msg.mtSessionId || msg.mtCredentials?.sessionId || msg.chart?.mtSessionId
          : msg.chart?.mtSessionId;
      const hasMeaningfulBotValues = Boolean(
        forceSync ||
          msg.autoTradeConfig?.enabled ||
          (msg.indicatorConfig &&
            Object.values(msg.indicatorConfig).some((entry: any) => Boolean(entry && entry.enabled))) ||
          (msg.signalScope?.symbolIds &&
            msg.signalScope.symbolIds.some((id) => id && id !== 'bq_XAUUSD')) ||
          incomingCreds ||
          incomingSeq > 0
      );
      const shouldMarkConfigured = Boolean(
        (hasBotConfigChanges || incomingCreds) && (msg.type === 'update_config' || hasMeaningfulBotValues)
      );
      const hasConfigChanges = Boolean(
        msg.smcSettings || msg.chart || hasBotConfigChanges || incomingCreds
      );
      let shouldRescanSignals = Boolean(
        hasBotConfigChanges && (msg.indicatorConfig || msg.slTpConfig || msg.signalScope)
      );
      let shouldRecomputeIndicators = Boolean(msg.smcSettings);
      let mtSessionChanged = false;

      let didSlTpChange = false;
      let didWsBotRulesChange = false;
      let wsAutoTradeTransition: boolean | null = null;
      let wsCredentialsChanged = false;
      let updatedAutoAccountNumber: string | undefined;
      let wsAutoTradeEnabled = Boolean(curState.autoTradeConfig.enabled);
      if (hasConfigChanges) {
        const prevState = this.storage.getUserState(uid);
        wsAutoTradeTransition = null;
        const updatedState = this.storage.updateUserState(
          uid,
          (cur) => {
            const curSavedSeq = cur.lastClientConfigSeq ?? 0;
            const curHasEnabled = Object.values(cur.indicatorConfig || {}).some((entry: any) =>
              Boolean(entry && entry.enabled)
            );
            const seqStale =
              !forceSync &&
              curSavedSeq > 0 &&
              (incomingSeq === 0 ||
                incomingSeq < curSavedSeq ||
                (msg.type === 'subscribe' && Boolean(cur.hasUserConfig) && incomingSeq === curSavedSeq));
            const subscribeResetBlocked =
              msg.type === 'subscribe' &&
              Boolean(cur.hasUserConfig) &&
              curHasEnabled &&
              incomingAllDisabled &&
              incomingSeq <= curSavedSeq;
            const acceptBotFields = Boolean(
              (forceSync || (!seqStale && !subscribeResetBlocked)) &&
                (msg.autoTradeConfig || msg.indicatorConfig || msg.slTpConfig || msg.signalScope)
            );
            let nextAutoTrade = cur.autoTradeConfig;
            if (acceptBotFields && msg.autoTradeConfig) {
              const prevEnabled = Boolean(cur.autoTradeConfig.enabled);
              const nextEnabled = Boolean(msg.autoTradeConfig.enabled);
              if (prevEnabled !== nextEnabled) {
                wsAutoTradeTransition = nextEnabled;
              }
              const prevArmedAt =
                typeof cur.autoTradeConfig.armedAtSec === 'number' &&
                Number.isFinite(cur.autoTradeConfig.armedAtSec) &&
                cur.autoTradeConfig.armedAtSec > 0
                  ? cur.autoTradeConfig.armedAtSec
                  : null;
              nextAutoTrade = {
                ...cur.autoTradeConfig,
                ...msg.autoTradeConfig,
                armedAtSec:
                  nextEnabled && !prevEnabled
                    ? Math.floor(Date.now() / 1000)
                    : !nextEnabled
                      ? null
                      : prevArmedAt ??
                        (typeof msg.autoTradeConfig.armedAtSec === 'number' &&
                        Number.isFinite(msg.autoTradeConfig.armedAtSec) &&
                        msg.autoTradeConfig.armedAtSec > 0
                          ? msg.autoTradeConfig.armedAtSec
                          : Math.floor(Date.now() / 1000)),
              };
            }
            const nextSlTp =
              acceptBotFields && msg.slTpConfig ? normalizeSlTpConfig(msg.slTpConfig) : cur.slTpConfig;
            const incomingScopeIds =
              acceptBotFields &&
              msg.signalScope &&
              Array.isArray(msg.signalScope.symbolIds) &&
              msg.signalScope.symbolIds.length > 0
                ? Array.from(
                    new Set(
                      msg.signalScope.symbolIds.filter(
                        (id): id is string => typeof id === 'string' && id.trim().length > 0
                      )
                    )
                  )
                : cur.signalScope.symbolIds;
            const nextIndicatorCfg =
              acceptBotFields && msg.indicatorConfig
                ? normalizeIndicatorSettings(msg.indicatorConfig, {
                    symbolId: incomingScopeIds[0] || cur.signalScope.symbolIds[0] || 'bq_XAUUSD',
                    slTpConfig: nextSlTp,
                    botRules: nextAutoTrade,
                  })
                : cur.indicatorConfig;
            const resolvedSymbolIds = acceptBotFields
              ? collectStrategySymbolIds(nextIndicatorCfg, {
                  enabledOnly: true,
                  fallbackSymbolIds: incomingScopeIds,
                })
              : cur.signalScope.symbolIds;

            let nextCreds = cur.mtCredentials;
            if (incomingCreds) {
              const prevCred = cur.mtCredentials;
              nextCreds = {
                platform: incomingCreds.platform === 'mt5' ? 'mt5' : 'mt4',
                accountNumber: String(incomingCreds.accountNumber).trim(),
                password:
                  incomingCreds.password ||
                  (prevCred &&
                  prevCred.accountNumber === String(incomingCreds.accountNumber).trim() &&
                  prevCred.platform === incomingCreds.platform
                    ? prevCred.password
                    : ''),
                brokerName: incomingCreds.brokerName || prevCred?.brokerName || '',
                serverName: incomingCreds.serverName || prevCred?.serverName || '',
                host: incomingCreds.host || prevCred?.host || '',
                port: incomingCreds.port || prevCred?.port || 443,
              };
              wsCredentialsChanged =
                !prevCred ||
                prevCred.accountNumber !== nextCreds.accountNumber ||
                prevCred.platform !== nextCreds.platform ||
                Boolean(incomingCreds.password && incomingCreds.password !== prevCred.password);
            }

            return {
              ...cur,
              ...(msg.smcSettings ? { smcSettings: { ...cur.smcSettings, ...msg.smcSettings } } : {}),
              ...(acceptBotFields && msg.autoTradeConfig ? { autoTradeConfig: nextAutoTrade } : {}),
              ...(acceptBotFields && msg.indicatorConfig ? { indicatorConfig: nextIndicatorCfg } : {}),
              ...(acceptBotFields && msg.slTpConfig ? { slTpConfig: nextSlTp } : {}),
              ...(acceptBotFields && (msg.indicatorConfig || msg.signalScope)
                ? {
                    signalScope: {
                      symbolIds:
                        resolvedSymbolIds.length > 0 ? resolvedSymbolIds : cur.signalScope.symbolIds,
                    },
                  }
                : {}),
              ...(incomingCreds && nextCreds ? { mtCredentials: nextCreds } : {}),
              ...(acceptBotFields && (incomingSeq > 0 || forceSync)
                ? {
                    lastClientConfigSeq: Math.max(
                      forceSync ? curSavedSeq + 1 : curSavedSeq,
                      incomingSeq
                    ),
                  }
                : {}),
              ...(msg.chart ? { activeChart: msg.chart } : {}),
            };
          },
          { markUserConfigured: shouldMarkConfigured }
        );
        wsAutoTradeEnabled = Boolean(updatedState.autoTradeConfig.enabled);
        updatedAutoAccountNumber = updatedState.mtCredentials?.accountNumber;
        didSlTpChange =
          JSON.stringify(prevState.slTpConfig) !== JSON.stringify(updatedState.slTpConfig) ||
          AUTO_SIGNAL_INDICATOR_KEYS.some(
            (key) =>
              JSON.stringify(
                getStrategySlTpConfig(prevState.indicatorConfig, key, prevState.slTpConfig)
              ) !==
              JSON.stringify(
                getStrategySlTpConfig(updatedState.indicatorConfig, key, updatedState.slTpConfig)
              )
          );
        didWsBotRulesChange = AUTO_SIGNAL_INDICATOR_KEYS.some(
          (key) =>
            JSON.stringify(
              getStrategyBotRules(prevState.indicatorConfig, key, prevState.autoTradeConfig)
            ) !==
            JSON.stringify(
              getStrategyBotRules(updatedState.indicatorConfig, key, updatedState.autoTradeConfig)
            )
        );
        if (didWsBotRulesChange) {
          shouldRescanSignals = true;
        }
        this.marketData.syncPersistentBrokerSubscriptions();
      }

      if (wsCredentialsChanged) {
        this.autoTrade.invalidateSession(uid);
      }
      if (incomingSessionId) {
        this.autoTrade.adoptExternalSession(uid, incomingSessionId, incomingCreds ?? undefined);
      }

      if (wsAutoTradeTransition !== null) {
        if (wsAutoTradeTransition) {
          this.autoTrade.prepareForAutoTradeRearm(uid);
        }
        this.notifications.notifyAutoTradeStateChange(
          uid,
          wsAutoTradeTransition,
          updatedAutoAccountNumber ? `Akun #${updatedAutoAccountNumber}` : undefined
        );
        this.storage.addLog(
          'info',
          wsAutoTradeTransition
            ? 'Auto-Trade diaktifkan melalui sinkronisasi langsung'
            : 'Auto-Trade dinonaktifkan — eksekusi order MetaTrader dihentikan',
          uid
        );
      }

      if (hasBotConfigChanges) {
        const hasScopeOrStrategyChange = Boolean(
          msg.indicatorConfig || msg.slTpConfig || msg.signalScope
        );
        const pruned = hasScopeOrStrategyChange
          ? this.storage.pruneStaleAndOutOfScopeOpenSignals(
              uid,
              (sig) => this.resolveSignalLiveMeta(uid, sig),
              { pruneMismatchedClosed: Boolean(msg.indicatorConfig || msg.signalScope) }
            )
          : { removedIds: [], all: this.storage.getUserSignals(uid) };
        const oppClosed =
          msg.indicatorConfig || msg.signalScope
            ? this.storage.reconcileUserOppositeSignals(uid)
            : [];
        const recomputed = didSlTpChange
          ? this.recomputeOpenSignalsForUser(uid)
          : { changedCount: 0, all: oppClosed.length > 0 ? this.storage.getUserSignals(uid) : pruned.all };
        if (
          msg.type === 'update_config' &&
          (pruned.removedIds.length > 0 || oppClosed.length > 0 || recomputed.changedCount > 0)
        ) {
          this.broadcastToUser(uid, {
            type: 'signals:update',
            userId: uid,
            signals: recomputed.all,
            activeCount: this.countActiveSignalsForUser(uid, recomputed.all),
            lastScanAtMs: this.signals.getLastScanAtMs() || Date.now(),
          });
        }
        if (didSlTpChange) {
          void this.recomputeUserSignalsWithLoadedSeries(uid);
        }
      }

      if (
        hasBotConfigChanges ||
        didSlTpChange ||
        didWsBotRulesChange ||
        wsCredentialsChanged ||
        forceSync
      ) {
        this.autoTrade.invalidateCachesForConfigChange(uid, { clearFailedIntents: true });
      }

      if (msg.type === 'update_config') {
        this.broadcastToUser(uid, {
          type: 'vps:status',
          userId: uid,
          status: this.buildPublicStatus(uid),
        });
        if (
          wsAutoTradeEnabled &&
          (didSlTpChange || didWsBotRulesChange || msg.autoTradeConfig || wsCredentialsChanged || incomingSessionId)
        ) {
          void this.autoTrade
            .ensureMtSessionConnected(uid, {
              bypassBackoff: true,
              forceVerify: wsAutoTradeTransition === true,
            })
            .then(() => {
              void this.autoTrade.processSignalsForUser(uid, this.storage.getUserSignals(uid));
              void this.autoTrade.tickAllArmedUsers();
            });
        }
      }

      const targetChart = msg.chart || client.chart;
      if (targetChart) {
        if (targetChart.mtSessionId && targetChart.mtSessionId !== incomingSessionId) {
          this.autoTrade.adoptExternalSession(uid, targetChart.mtSessionId);
        }
        const source = normalizeVpsSource(targetChart.source, targetChart.symbolId);
        const rawCode = normalizeSymbolCodeForSource(
          source,
          targetChart.symbolCode,
          targetChart.brokerSymbol
        );
        const code =
          source === 'broker'
            ? this.autoTrade.resolveBrokerSymbolForUser(uid, rawCode) || rawCode
            : rawCode;
        const gran = Math.max(60, Math.round(Number(targetChart.granularity) || 300));
        const nextSeriesKey = buildMarketSeriesKey(source, code, gran, uid);
        const chartChanged = client.seriesKey !== nextSeriesKey;
        mtSessionChanged = Boolean(
          targetChart.mtSessionId && client.chart?.mtSessionId !== targetChart.mtSessionId
        );
        if (mtSessionChanged) {
          shouldRescanSignals = true;
        }

        client.chart = {
          ...targetChart,
          source,
          symbolCode: code,
          granularity: gran,
        };
        client.seriesKey = nextSeriesKey;

        if (chartChanged || (source === 'broker' && !client.releaseBrokerWatch)) {
          if (client.releaseBrokerWatch) {
            client.releaseBrokerWatch();
            client.releaseBrokerWatch = null;
          }
          if (source === 'broker' && code) {
            client.releaseBrokerWatch = this.marketData.retainBrokerFeed(uid, code);
          }
          shouldRecomputeIndicators = true;
        }

        if (msg.type === 'subscribe' || chartChanged || mtSessionChanged) {
          const series = await this.marketData.ensureSeriesLoaded({
            source,
            symbolCode: code,
            granularity: gran,
            userId: source === 'broker' ? uid : undefined,
            limit: gran >= 86400 ? 1500 : 2500,
            forceRefresh: mtSessionChanged,
          });

          const snapshotCandles =
            series.candles.length > 5000 ? series.candles.slice(-5000) : series.candles;

          const snapshotQuote =
            source === 'broker' ? this.marketData.getBrokerBidAsk(uid, code, 60_000) : null;
          this.sendWs(client.ws, {
            type: 'candles:snapshot',
            source,
            symbolId: targetChart.symbolId,
            symbolCode: code,
            granularity: gran,
            candles: snapshotCandles,
            livePrice: series.livePrice,
            prevPrice: series.prevPrice,
            dayOpenPrice: series.dayOpenPrice,
            ...(snapshotQuote ? { bid: snapshotQuote.bid, ask: snapshotQuote.ask } : {}),
            serverTimeMs: Date.now(),
          });
        }
      }

      if (msg.type === 'subscribe') {
        this.storage.pruneStaleAndOutOfScopeOpenSignals(
          uid,
          (sig) => this.resolveSignalLiveMeta(uid, sig),
          { pruneMismatchedClosed: true }
        );
        const sigs = this.storage.getUserSignals(uid);
        this.sendWs(client.ws, {
          type: 'signals:snapshot',
          userId: uid,
          signals: sigs,
          activeCount: this.countActiveSignalsForUser(uid, sigs),
          lastScanAtMs: this.signals.getLastScanAtMs(),
        });
        this.sendWs(client.ws, {
          type: 'vps:status',
          userId: uid,
          status: this.buildPublicStatus(uid),
        });
        shouldRecomputeIndicators = true;
        shouldRescanSignals = true;
      }

      if (shouldRecomputeIndicators) {
        await this.pushIndicatorsToClient(client, true);
      }
      if (shouldRescanSignals) {
        const wsConfigChanged = Boolean(
          hasBotConfigChanges ||
            didSlTpChange ||
            didWsBotRulesChange ||
            wsCredentialsChanged ||
            forceSync ||
            mtSessionChanged
        );
        void this.signals
          .scanUserNow(uid, {
            notifyAlways: msg.type === 'update_config' || msg.type === 'subscribe',
            configChanged: wsConfigChanged,
          })
          .then(async (scannedSignals) => {
            if (this.storage.getUserState(uid).autoTradeConfig.enabled) {
              await this.autoTrade.ensureMtSessionConnected(uid, {
                bypassBackoff: wsConfigChanged,
              });
              await this.autoTrade.processSignalsForUser(uid, scannedSignals);
              await this.autoTrade.tickAllArmedUsers();
            }
          });
      }
    }
  }

  public verifyBearerToken(authHeader?: string): boolean {
    const expected = this.storage.getAgentToken();
    if (!expected || !authHeader) return false;
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!match) return false;
    const provided = match[1].trim();
    const a = Buffer.from(expected, 'utf8');
    const b = Buffer.from(provided, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  public handleUpgrade(req: http.IncomingMessage, socket: Duplex, head: Buffer) {
    if (this.mode === 'remote-vps') {
      const reqUrl = new URL(req.url || '/ws', 'http://127.0.0.1');
      const queryToken = reqUrl.searchParams.get('token') || '';
      const authHeader = req.headers.authorization || (queryToken ? `Bearer ${queryToken}` : '');
      if (!this.verifyBearerToken(authHeader)) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    this.wss.handleUpgrade(req, socket, head, (ws) => {
      this.wss.emit('connection', ws, req);
    });
  }

  private resolveSignalLiveMeta(
    uid: string,
    sig: AutoSignalItem
  ): { livePrice: number | null; latestBarTime: number | null } {
    const sigSource = normalizeVpsSource(undefined, sig.symbolId);
    const sigCode = normalizeSymbolCodeForSource(sigSource, sig.symbolCode, sig.symbolCode);
    const livePrice = this.marketData.getLivePrice(
      sigSource,
      sigCode,
      sigSource === 'broker' ? uid : undefined
    );
    const sigSeries = this.marketData.getSeriesIfLoaded(
      sigSource,
      sigCode,
      sig.timeframeSec,
      sigSource === 'broker' ? uid : undefined
    );
    const latestBarTime =
      sigSeries && sigSeries.candles.length > 0
        ? sigSeries.candles[sigSeries.candles.length - 1].time
        : null;
    return { livePrice, latestBarTime };
  }

  private recomputeOpenSignalsForUser(uid: string): { changedCount: number; all: AutoSignalItem[] } {
    return this.storage.recomputeOpenSignals(uid, (sig) => {
      const sigSource = normalizeVpsSource(undefined, sig.symbolId);
      const sigCode = normalizeSymbolCodeForSource(sigSource, sig.symbolCode, sig.symbolCode);
      const tfSeries = this.marketData.getSeriesIfLoaded(
        sigSource,
        sigCode,
        sig.timeframeSec,
        sigSource === 'broker' ? uid : undefined
      );
      const ltfSec = getPreferredLowerTimeframe(sig.timeframeSec);
      const ltfSeries = ltfSec
        ? this.marketData.getSeriesIfLoaded(
            sigSource,
            sigCode,
            ltfSec,
            sigSource === 'broker' ? uid : undefined
          )
        : undefined;
      const livePrice =
        this.marketData.getLivePrice(
          sigSource,
          sigCode,
          sigSource === 'broker' ? uid : undefined
        ) ?? null;
      return {
        tfCandles: tfSeries?.candles ?? [],
        lowerTfCandles: ltfSeries?.candles,
        livePrice,
      };
    });
  }

  private async recomputeUserSignalsWithLoadedSeries(uid: string): Promise<void> {
    const signals = this.storage.getUserSignals(uid);
    if (signals.length === 0) return;

    const loads: Array<Promise<unknown>> = [];
    const seenKeys = new Set<string>();
    for (const sig of signals) {
      const sigSource = normalizeVpsSource(undefined, sig.symbolId);
      const sigCode = normalizeSymbolCodeForSource(sigSource, sig.symbolCode, sig.symbolCode);
      const tfUser = sigSource === 'broker' ? uid : undefined;

      const tfKey = `${sigSource}::${sigCode}::${sig.timeframeSec}`;
      if (!seenKeys.has(tfKey)) {
        seenKeys.add(tfKey);
        if (!this.marketData.getSeriesIfLoaded(sigSource, sigCode, sig.timeframeSec, tfUser)) {
          const tvLimit = sig.timeframeSec <= 300 ? 2500 : sig.timeframeSec <= 3600 ? 1500 : 900;
          loads.push(
            this.marketData
              .ensureSeriesLoaded({
                source: sigSource,
                symbolCode: sigCode,
                granularity: sig.timeframeSec,
                userId: tfUser,
                limit: sigSource === 'broker' ? 900 : tvLimit,
              })
              .catch(() => null)
          );
        }
      }

      const ltfSec = getPreferredLowerTimeframe(sig.timeframeSec);
      if (ltfSec) {
        const ltfKey = `${sigSource}::${sigCode}::${ltfSec}`;
        if (!seenKeys.has(ltfKey)) {
          seenKeys.add(ltfKey);
          if (!this.marketData.getSeriesIfLoaded(sigSource, sigCode, ltfSec, tfUser)) {
            loads.push(
              this.marketData
                .ensureSeriesLoaded({
                  source: sigSource,
                  symbolCode: sigCode,
                  granularity: ltfSec,
                  userId: tfUser,
                  limit: sigSource === 'broker' ? 1200 : 2500,
                })
                .catch(() => null)
            );
          }
        }
      }
    }

    if (loads.length === 0) return;
    await Promise.allSettled(loads);
    const recomputed = this.recomputeOpenSignalsForUser(uid);
    if (recomputed.changedCount > 0) {
      this.broadcastToUser(uid, {
        type: 'signals:update',
        userId: uid,
        signals: recomputed.all,
        activeCount: this.countActiveSignalsForUser(uid, recomputed.all),
        lastScanAtMs: this.signals.getLastScanAtMs() || Date.now(),
      });
      this.broadcastToUser(uid, {
        type: 'vps:status',
        userId: uid,
        status: this.buildPublicStatus(uid),
      });
    }
  }

  private countActiveSignalsForUser(
    rawUserId?: string,
    signalsOverride?: AutoSignalItem[]
  ): number {
    const uid = sanitizeVpsUserId(rawUserId);
    const signals = signalsOverride ?? this.storage.getUserSignals(uid);
    const userState = this.storage.getUserState(uid);
    const nowSec = Math.floor(Date.now() / 1000);
    const countedSignalIds = new Set<string>();
    let count = 0;
    for (const sig of signals) {
      if (sig.isClosed) continue;
      const { livePrice, latestBarTime } = this.resolveSignalLiveMeta(uid, sig);
      if (
        isSignalTrulyActive(sig, {
          signalScope: userState.signalScope,
          indicatorConfig: userState.indicatorConfig,
          livePrice,
          latestBarTime,
          nowSec,
        })
      ) {
        countedSignalIds.add(sig.id);
        count += 1;
      }
    }
    const rt = this.autoTrade.getRuntime(uid);
    if (
      userState.autoTradeConfig.enabled &&
      rt.mtSessionId &&
      rt.mtOpenTradesVerified &&
      rt.mtOpenTrades.length > 0
    ) {
      const openTickets = new Set(rt.mtOpenTrades.map((t) => String(t.ticket)));
      const byId = new Map(signals.map((s) => [s.id, s]));
      for (const rec of userState.records) {
        if (rec.status !== 'ordered' || rec.ticket === undefined) continue;
        if (!openTickets.has(String(rec.ticket))) continue;
        if (countedSignalIds.has(rec.signalId)) continue;
        const sig = byId.get(rec.signalId);
        if (
          sig &&
          isSignalMatchingUserConfig(sig, userState.signalScope, userState.indicatorConfig, {
            checkClosedConfig: true,
          })
        ) {
          countedSignalIds.add(rec.signalId);
          count += 1;
        }
      }
    }
    return count;
  }

  public buildPublicStatus(rawUserId?: string): VpsWorkerStatus {
    const uid = sanitizeVpsUserId(rawUserId);
    const userState = this.storage.getUserState(uid);
    const rt = this.autoTrade.getRuntime(uid);
    const userSignals = this.storage.getUserSignals(uid);
    const activeCount = this.countActiveSignalsForUser(uid, userSignals);
    const diskCache = this.storage.getCacheMetrics();
    const mktHealth = this.marketData.getHealth();
    const feedSummary = this.marketData.getFeedStatusSummary(
      uid,
      userState.signalScope.symbolIds
    );
    const activeMtStatus = rt.mtSessionId
      ? 'connected'
      : rt.connectionStatus === 'reconnecting'
        ? 'reconnecting'
        : userState.mtCredentials
          ? 'disconnected'
          : 'disconnected';

    const autoTradeStatus: VpsWorkerStatus['autoTradeStatus'] = userState.autoTradeConfig.enabled
      ? 'enabled'
      : 'disabled';
    const signalScannerStatus: VpsWorkerStatus['signalScannerStatus'] =
      this.signals.getHealth().status === 'stopped' ? 'stopped' : 'running';

    const hashVersionKey = `${userState.configUpdatedAtMs || 0}:${userState.updatedAtMs || 0}`;
    let hashEntry = this.signalConfigHashCache.get(uid);
    if (!hashEntry || hashEntry.versionKey !== hashVersionKey) {
      hashEntry = {
        versionKey: hashVersionKey,
        hash: computeUserSignalConfigHash({
          indicatorConfig: userState.indicatorConfig,
          slTpConfig: userState.slTpConfig,
          signalScope: userState.signalScope,
        }),
      };
      this.signalConfigHashCache.set(uid, hashEntry);
    }

    const reconciliation = this.autoTrade.getLatestReconciliation(uid);
    const accId = String(userState.mtCredentials?.accountNumber || '').trim() || uid;
    const plat: 'mt4' | 'mt5' = userState.mtCredentials?.platform === 'mt4' ? 'mt4' : 'mt5';
    const lock = this.storage.getExecutionLock(accId, plat, 'auto_protection');
    const activeBrowserLock = Boolean(
      lock && lock.ownerKind === 'browser' && lock.expiresAtMs > Date.now()
    );
    const activeExecutor: ExecutionAuthorityState['activeExecutor'] = !rt.mtSessionId
      ? 'paused_disconnected'
      : activeBrowserLock
        ? 'browser'
        : 'vps';
    const executorSubState: ExecutionAuthorityState['executorSubState'] = !rt.mtSessionId
      ? 'paused_disconnected'
      : activeBrowserLock
        ? 'browser'
        : !rt.reconciledAfterReconnect
          ? 'reconciling'
          : 'live';
    const executionAuthority: ExecutionAuthorityState = {
      activeExecutor,
      executorSubState,
      vpsConfigured: true,
      vpsConnected: Boolean(rt.mtSessionId),
      browserReadOnly: activeExecutor !== 'browser',
      failoverActive: activeBrowserLock,
      reconciledAfterReconnect: rt.reconciledAfterReconnect,
      lockKey: lock?.lockKey || `${accId}:${plat}:auto_protection`,
      lockOwnerId: lock?.ownerId || `vps:${uid}`,
      fencingToken: lock?.fencingToken || 0,
      heartbeatAtMs: Date.now(),
      expiresAtMs: lock?.expiresAtMs ?? null,
      reason: !userState.autoTradeConfig.enabled
        ? 'Auto-Trade nonaktif (mode baca)'
        : !rt.mtSessionId
          ? 'VPS menunggu koneksi MT5 pulih'
          : !rt.reconciledAfterReconnect
            ? 'Menjalankan rekonsiliasi posisi pasca-reconnect'
            : activeBrowserLock
              ? 'Failover browser manual aktif'
              : 'VPS 24/7 aktif sebagai eksekutor tunggal',
    };
    const protectionExecutions = this.storage.getProtectionExecutions(
      userState.mtCredentials?.accountNumber || uid,
      25
    );

    return {
      ok: true,
      service: 'masterfx-autotrade-vps',
      userId: uid,
      uptimeSec: Math.floor((Date.now() - this.startedAtMs) / 1000),
      autoTradeEnabled: Boolean(userState.autoTradeConfig.enabled),
      armedAtSec: userState.autoTradeConfig.armedAtSec,
      lastScanAtMs: this.signals.getLastScanAtMs(),
      lastError: rt.lastError || mktHealth.error || null,
      isScanning: this.signals.getIsScanning(),
      mtConnected: Boolean(rt.mtSessionId),
      mtAccountNumber: userState.mtCredentials?.accountNumber,
      mtPlatform: userState.mtCredentials?.platform,
      mtServerName: userState.mtCredentials?.serverName || userState.mtCredentials?.brokerName,
      mtIsInvestor: rt.mtIsInvestor,
      mtBalance: rt.mtLastSummary?.balance,
      mtEquity: rt.mtLastSummary?.equity,
      mtCurrency: rt.mtLastSummary?.currency,
      mtOpenTradesCount: reconciliation.categories.brokerTotalCount,
      scopedSymbolIds: userState.signalScope.symbolIds,
      slTpConfig: userState.slTpConfig,
      indicatorConfig: userState.indicatorConfig,
      signalConfigHash: hashEntry.hash,
      workerBuildVersion: VPS_WORKER_BUILD_VERSION,
      activeSignalCount: activeCount,
      expiresAtMs: userState.expiresAtMs ?? null,
      billingCycleDays: userState.billingCycleDays ?? null,
      workerFirstStartedAtMs: this.storage.getFirstStartedAtMs(),
      systemTelemetry: collectVpsSystemTelemetry(this.storage),
      records: userState.records.slice(0, 80),
      logs: this.storage.getLogsForUser(uid, 30),
      reconciliation,
      executionAuthority,
      syncDiagnostics: reconciliation.diagnostics,
      protectionExecutions,
      dataSource: userState.activeChart?.source || 'tradingview',
      vpsProcessRunning: true,
      brokerConnectionStatus: activeMtStatus,
      mtSessionStatus: activeMtStatus,
      marketFeedStatus: feedSummary.status,
      lastTickAtMs: feedSummary.lastTickAtMs,
      signalScannerStatus,
      autoTradeStatus,
      lastSignalAtMs: userState.lastSignalAtMs ?? null,
      lastOrderAtMs: userState.lastOrderAtMs ?? null,
      lastExecutionError: userState.lastExecutionError ?? rt.lastError ?? null,
      configUpdatedAtMs: userState.configUpdatedAtMs ?? 0,
      lastClientConfigSeq: userState.lastClientConfigSeq ?? 0,
      hasPersistedConfig: Boolean(userState.hasUserConfig),
      persistentFeedSymbols: this.marketData.getPersistentFeedSymbols(),
      reconnectBackoffSec:
        rt.nextReconnectAtMs > Date.now()
          ? Math.max(1, Math.ceil((rt.nextReconnectAtMs - Date.now()) / 1000))
          : 0,
      engineHealth: {
        marketData: {
          status: mktHealth.status,
          lastActivityAtMs: mktHealth.lastActivityAtMs,
          detail: mktHealth.detail,
        },
        indicatorEngine: this.indicators.getHealth(),
        signalEngine: this.signals.getHealth(),
        autoTradeEngine: this.autoTrade.getHealth(),
      },
      cacheStats: {
        dbEngine: this.storage.dbEngine,
        cachedSeriesCount: diskCache.cachedSeriesCount,
        totalCachedBars: diskCache.totalCachedBars,
        connectedClients: this.clients.size,
        trackedUsers: this.storage.getUserIds().length,
        encryptedCredentials: true,
      },
    };
  }

  public applySyncPayload(rawUserId: string | undefined, body: Partial<VpsSyncPayload>): VpsWorkerStatus {
    const uid = sanitizeVpsUserId(body.userId || rawUserId);
    let credentialsChanged = false;
    let autoTradeTransition: boolean | null = null;

    const forceSync = Boolean(body.forceSync);
    const incomingSeq =
      typeof body.clientConfigSeq === 'number' &&
      Number.isFinite(body.clientConfigSeq) &&
      body.clientConfigSeq > 0
        ? Math.round(body.clientConfigSeq)
        : 0;
    const prevSnapshotForSync = this.storage.getUserState(uid);
    const preUpdateSeq = prevSnapshotForSync.lastClientConfigSeq ?? 0;
    const isStaleStrategySync =
      !forceSync && preUpdateSeq > 0 && (incomingSeq === 0 || incomingSeq < preUpdateSeq);
    let strategyFieldsApplied = false;

    const updated = this.storage.updateUserState(uid, (cur) => {
      const next = { ...cur };
      const curSeq = cur.lastClientConfigSeq ?? 0;
      const staleSeq = !forceSync && curSeq > 0 && (incomingSeq === 0 || incomingSeq < curSeq);
      const curHasEnabled = Object.values(cur.indicatorConfig || {}).some((entry: any) =>
        Boolean(entry && entry.enabled)
      );
      const incomingAllDisabled = Boolean(
        body.indicatorConfig &&
          !Object.values(body.indicatorConfig).some((entry: any) => Boolean(entry && entry.enabled))
      );
      const blockZeroSeqReset = Boolean(
        !forceSync &&
          cur.hasUserConfig &&
          curSeq === 0 &&
          incomingSeq === 0 &&
          curHasEnabled &&
          incomingAllDisabled
      );

      if (forceSync || (!staleSeq && !blockZeroSeqReset)) {
        if (incomingSeq > 0 || forceSync) {
          next.lastClientConfigSeq = Math.max(forceSync ? curSeq + 1 : curSeq, incomingSeq);
        }

        if (body.autoTradeConfig) {
          strategyFieldsApplied = true;
          const prevEnabled = Boolean(cur.autoTradeConfig.enabled);
          const nextEnabled = Boolean(body.autoTradeConfig.enabled);
          if (prevEnabled !== nextEnabled) {
            autoTradeTransition = nextEnabled;
          }
          const prevArmedAt =
            typeof cur.autoTradeConfig.armedAtSec === 'number' &&
            Number.isFinite(cur.autoTradeConfig.armedAtSec) &&
            cur.autoTradeConfig.armedAtSec > 0
              ? cur.autoTradeConfig.armedAtSec
              : null;
          next.autoTradeConfig = {
            ...cur.autoTradeConfig,
            ...body.autoTradeConfig,
            armedAtSec:
              nextEnabled && !prevEnabled
                ? Math.floor(Date.now() / 1000)
                : !nextEnabled
                  ? null
                  : prevArmedAt ??
                    (typeof body.autoTradeConfig.armedAtSec === 'number' &&
                    Number.isFinite(body.autoTradeConfig.armedAtSec) &&
                    body.autoTradeConfig.armedAtSec > 0
                      ? body.autoTradeConfig.armedAtSec
                      : Math.floor(Date.now() / 1000)),
          };
        }

        if (body.signalScope && Array.isArray(body.signalScope.symbolIds)) {
          strategyFieldsApplied = true;
          const cleanIds = Array.from(
            new Set(
              body.signalScope.symbolIds.filter(
                (id): id is string => typeof id === 'string' && id.trim().length > 0
              )
            )
          );
          next.signalScope = {
            symbolIds: cleanIds.length > 0 ? cleanIds : ['bq_XAUUSD'],
          };
        }

        if (body.slTpConfig) {
          strategyFieldsApplied = true;
          next.slTpConfig = normalizeSlTpConfig(body.slTpConfig);
        }

        if (body.indicatorConfig) {
          strategyFieldsApplied = true;
          next.indicatorConfig = normalizeIndicatorSettings(body.indicatorConfig, {
            symbolId: next.signalScope.symbolIds[0] || 'bq_XAUUSD',
            slTpConfig: next.slTpConfig,
            botRules: next.autoTradeConfig,
          });
        }
        if (body.indicatorConfig || body.signalScope) {
          const derivedIds = collectStrategySymbolIds(next.indicatorConfig, {
            enabledOnly: true,
            fallbackSymbolIds: next.signalScope.symbolIds,
          });
          next.signalScope = {
            symbolIds: derivedIds.length > 0 ? derivedIds : next.signalScope.symbolIds,
          };
        }
      }

      if (body.smcSettings) {
        next.smcSettings = { ...cur.smcSettings, ...body.smcSettings };
      }

      if (body.activeChart) {
        next.activeChart = body.activeChart;
      }

      if (body.mtCredentials && body.mtCredentials.accountNumber) {
        const prev = cur.mtCredentials;
        const nextCreds: VpsMtCredentialsPayload = {
          platform: body.mtCredentials.platform === 'mt5' ? 'mt5' : 'mt4',
          accountNumber: String(body.mtCredentials.accountNumber).trim(),
          password:
            body.mtCredentials.password ||
            (prev &&
            prev.accountNumber === String(body.mtCredentials.accountNumber).trim() &&
            prev.platform === body.mtCredentials.platform
              ? prev.password
              : ''),
          brokerName: body.mtCredentials.brokerName || prev?.brokerName || '',
          serverName: body.mtCredentials.serverName || prev?.serverName || '',
          host: body.mtCredentials.host || prev?.host || '',
          port: body.mtCredentials.port || prev?.port || 443,
        };
        credentialsChanged =
          !prev ||
          prev.accountNumber !== nextCreds.accountNumber ||
          prev.platform !== nextCreds.platform ||
          Boolean(body.mtCredentials.password && body.mtCredentials.password !== prev.password);
        next.mtCredentials = nextCreds;
      }

      if ('expiresAtMs' in body) {
        next.expiresAtMs =
          typeof body.expiresAtMs === 'number' &&
          Number.isFinite(body.expiresAtMs) &&
          body.expiresAtMs > 0
            ? Math.round(body.expiresAtMs)
            : null;
      }

      if ('billingCycleDays' in body) {
        const rawDays = Number(body.billingCycleDays);
        next.billingCycleDays =
          Number.isFinite(rawDays) && rawDays >= 1 && rawDays <= 3650
            ? Math.round(rawDays)
            : null;
      }

      const hasMeaningfulPayload = Boolean(
        ((forceSync || (!staleSeq && !blockZeroSeqReset)) &&
          (forceSync ||
            body.autoTradeConfig?.enabled ||
            (body.indicatorConfig &&
              Object.values(body.indicatorConfig).some((entry: any) => Boolean(entry && entry.enabled))) ||
            (body.signalScope?.symbolIds &&
              body.signalScope.symbolIds.some((id) => id && id !== 'bq_XAUUSD')) ||
            incomingSeq > 0)) ||
          (body.mtCredentials && body.mtCredentials.accountNumber)
      );
      if (hasMeaningfulPayload) {
        next.hasUserConfig = true;
      }

      return next;
    }, {
      markUserConfigured: Boolean(
        (forceSync || !isStaleStrategySync) &&
          (body.autoTradeConfig ||
            body.signalScope ||
            body.slTpConfig ||
            body.indicatorConfig ||
            body.mtCredentials?.accountNumber)
      ),
    });

    this.marketData.syncPersistentBrokerSubscriptions();

    if (credentialsChanged) {
      this.autoTrade.invalidateSession(uid);
    }

    const syncedSessionId = body.mtSessionId || body.mtCredentials?.sessionId;
    if (syncedSessionId) {
      this.autoTrade.adoptExternalSession(uid, syncedSessionId, body.mtCredentials);
    }
    if (autoTradeTransition === true) {
      this.autoTrade.prepareForAutoTradeRearm(uid);
    }

    if (
      updated.mtCredentials?.accountNumber &&
      (credentialsChanged || updated.autoTradeConfig.enabled)
    ) {
      const disarmed = this.storage.disarmOtherUsersSharingAccount(
        uid,
        updated.mtCredentials.platform === 'mt5' ? 'mt5' : 'mt4',
        updated.mtCredentials.accountNumber
      );
      for (const otherUid of disarmed) {
        this.autoTrade.invalidateSession(otherUid);
        this.storage.addLog(
          'info',
          `Auto-Trade dialihkan ke konfigurasi perangkat aktif untuk #${updated.mtCredentials.accountNumber}`,
          otherUid
        );
        this.broadcastToUser(otherUid, {
          type: 'vps:status',
          userId: otherUid,
          status: this.buildPublicStatus(otherUid),
        });
      }
    }

    const didSyncSlTpChange =
      JSON.stringify(prevSnapshotForSync.slTpConfig) !== JSON.stringify(updated.slTpConfig) ||
      AUTO_SIGNAL_INDICATOR_KEYS.some(
        (key) =>
          JSON.stringify(
            getStrategySlTpConfig(prevSnapshotForSync.indicatorConfig, key, prevSnapshotForSync.slTpConfig)
          ) !==
          JSON.stringify(
            getStrategySlTpConfig(updated.indicatorConfig, key, updated.slTpConfig)
          )
      );
    const didSyncBotRulesChange = AUTO_SIGNAL_INDICATOR_KEYS.some(
      (key) =>
        JSON.stringify(
          getStrategyBotRules(prevSnapshotForSync.indicatorConfig, key, prevSnapshotForSync.autoTradeConfig)
        ) !==
        JSON.stringify(
          getStrategyBotRules(updated.indicatorConfig, key, updated.autoTradeConfig)
        )
    );

    const stripVolatileAutoFields = (cfg: typeof prevSnapshotForSync.autoTradeConfig) => {
      const { armedAtSec: _ignoredArmedAt, ...rest } = cfg || ({} as any);
      return rest;
    };
    const configActuallyChanged =
      credentialsChanged ||
      autoTradeTransition !== null ||
      didSyncSlTpChange ||
      didSyncBotRulesChange ||
      JSON.stringify(stripVolatileAutoFields(prevSnapshotForSync.autoTradeConfig)) !==
        JSON.stringify(stripVolatileAutoFields(updated.autoTradeConfig)) ||
      JSON.stringify(prevSnapshotForSync.signalScope) !== JSON.stringify(updated.signalScope) ||
      JSON.stringify(prevSnapshotForSync.indicatorConfig) !==
        JSON.stringify(updated.indicatorConfig) ||
      JSON.stringify(prevSnapshotForSync.smcSettings) !== JSON.stringify(updated.smcSettings) ||
      (prevSnapshotForSync.expiresAtMs ?? null) !== (updated.expiresAtMs ?? null) ||
      (prevSnapshotForSync.billingCycleDays ?? null) !== (updated.billingCycleDays ?? null);

    if (!isStaleStrategySync && (body.signalScope || body.indicatorConfig || body.slTpConfig)) {
      const pruned = this.storage.pruneStaleAndOutOfScopeOpenSignals(
        uid,
        (sig) => this.resolveSignalLiveMeta(uid, sig),
        { pruneMismatchedClosed: Boolean(body.indicatorConfig || body.signalScope) }
      );
      const oppClosed =
        body.indicatorConfig || body.signalScope
          ? this.storage.reconcileUserOppositeSignals(uid)
          : [];
      const recomputed = didSyncSlTpChange
        ? this.recomputeOpenSignalsForUser(uid)
        : { changedCount: 0, all: oppClosed.length > 0 ? this.storage.getUserSignals(uid) : pruned.all };
      if (pruned.removedIds.length > 0 || oppClosed.length > 0 || recomputed.changedCount > 0) {
        this.broadcastToUser(uid, {
          type: 'signals:update',
          userId: uid,
          signals: recomputed.all,
          activeCount: this.countActiveSignalsForUser(uid, recomputed.all),
          lastScanAtMs: this.signals.getLastScanAtMs() || Date.now(),
        });
      }
      if (didSyncSlTpChange) {
        void this.recomputeUserSignalsWithLoadedSeries(uid);
      }
      if (didSyncSlTpChange || didSyncBotRulesChange || configActuallyChanged || forceSync) {
        this.autoTrade.invalidateCachesForConfigChange(uid, { clearFailedIntents: true });
      }
      if (
        (didSyncSlTpChange || didSyncBotRulesChange || configActuallyChanged || forceSync) &&
        updated.autoTradeConfig.enabled
      ) {
        void this.autoTrade.processSignalsForUser(uid, this.storage.getUserSignals(uid));
      }
    } else if (
      !isStaleStrategySync &&
      (autoTradeTransition === true || configActuallyChanged || forceSync) &&
      updated.autoTradeConfig.enabled
    ) {
      this.autoTrade.invalidateCachesForConfigChange(uid, { clearFailedIntents: true });
      void this.autoTrade.processSignalsForUser(uid, this.storage.getUserSignals(uid));
    }

    const syncLogLabel = updated.autoTradeConfig.enabled ? 'Auto Aktif' : 'Analisis 24/7';
    const prevSyncLog = this.lastSyncLogByUser.get(uid);
    const nowSyncLogMs = Date.now();
    const shouldLogSync =
      configActuallyChanged ||
      forceSync ||
      !prevSyncLog ||
      prevSyncLog.label !== syncLogLabel ||
      nowSyncLogMs - prevSyncLog.atMs >= 10 * 60_000;
    if (shouldLogSync) {
      this.lastSyncLogByUser.set(uid, { label: syncLogLabel, atMs: nowSyncLogMs });
      this.storage.addLog('info', `Sinkronisasi konfigurasi (${syncLogLabel})`, uid);
    }

    if (autoTradeTransition !== null) {
      this.notifications.notifyAutoTradeStateChange(
        uid,
        autoTradeTransition,
        updated.mtCredentials?.accountNumber ? `Akun #${updated.mtCredentials.accountNumber}` : undefined
      );
    }

    const needsMtConnect =
      updated.autoTradeConfig.enabled &&
      (autoTradeTransition === true ||
        credentialsChanged ||
        Boolean(syncedSessionId) ||
        !this.autoTrade.getRuntime(uid).mtSessionId);
    if (needsMtConnect) {
      void this.autoTrade
        .ensureMtSessionConnected(uid, {
          bypassBackoff: autoTradeTransition === true || credentialsChanged || forceSync,
          forceVerify: autoTradeTransition === true,
        })
        .then(() => {
          void this.autoTrade.processSignalsForUser(uid, this.storage.getUserSignals(uid));
          void this.autoTrade.tickAllArmedUsers();
        });
    }
    const shouldRescan =
      configActuallyChanged ||
      forceSync ||
      credentialsChanged ||
      autoTradeTransition !== null ||
      this.storage.getUserSignals(uid).length === 0;
    if (shouldRescan) {
      const hasSignalConfigSync = Boolean(body.signalScope || body.indicatorConfig || body.slTpConfig);
      const syncConfigChanged = Boolean(configActuallyChanged || forceSync || credentialsChanged);
      void this.signals
        .scanUserNow(uid, {
          notifyAlways: hasSignalConfigSync && (configActuallyChanged || forceSync),
          configChanged: syncConfigChanged,
        })
        .then(async (scannedSignals) => {
          if (this.storage.getUserState(uid).autoTradeConfig.enabled) {
            await this.autoTrade.ensureMtSessionConnected(uid, {
              bypassBackoff: syncConfigChanged,
            });
            await this.autoTrade.processSignalsForUser(uid, scannedSignals);
            await this.autoTrade.tickAllArmedUsers();
          }
        });
    }

    // Push updated indicator snapshot to connected clients of this user if SMC changed
    if (body.smcSettings) {
      for (const client of this.clients) {
        if (client.userId === uid) {
          void this.pushIndicatorsToClient(client, true);
        }
      }
    }

    const nextStatus = this.buildPublicStatus(uid);
    this.broadcastToUser(uid, {
      type: 'vps:status',
      userId: uid,
      status: nextStatus,
    });
    return nextStatus;
  }

  public async handleHttpRequest(req: http.IncomingMessage, res: http.ServerResponse) {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const urlPath = reqUrl.pathname;
    const method = (req.method || 'GET').toUpperCase();
    const queryUserId = sanitizeVpsUserId(reqUrl.searchParams.get('userId'));

    const sendJson = (statusCode: number, data: unknown) => {
      res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(data));
    };

    if (urlPath === '/health' && method === 'GET') {
      return sendJson(200, {
        ok: true,
        service: 'masterfx-autotrade-vps',
        mode: this.mode,
        dbEngine: this.storage.dbEngine,
        uptimeSec: Math.floor((Date.now() - this.startedAtMs) / 1000),
      });
    }

    if (this.mode === 'remote-vps' && !this.verifyBearerToken(req.headers.authorization)) {
      return sendJson(401, { ok: false, error: 'Token agen VPS tidak valid.' });
    }

    const readBody = (): Promise<any> =>
      new Promise((resolve, reject) => {
        const chunks: Buffer[] = [];
        let total = 0;
        req.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > 2_000_000) {
            reject(new Error('Payload terlalu besar'));
            req.destroy();
            return;
          }
          chunks.push(chunk);
        });
        req.on('end', () => {
          try {
            const txt = Buffer.concat(chunks).toString('utf8').trim();
            resolve(txt ? JSON.parse(txt) : {});
          } catch (err) {
            reject(err);
          }
        });
        req.on('error', reject);
      });

    if (urlPath === '/api/vps/status' && method === 'GET') {
      return sendJson(200, this.buildPublicStatus(queryUserId));
    }

    if (urlPath === '/api/vps/signals' && method === 'GET') {
      this.storage.pruneStaleAndOutOfScopeOpenSignals(queryUserId, (sig) =>
        this.resolveSignalLiveMeta(queryUserId, sig)
      );
      const signals = this.storage.getUserSignals(queryUserId);
      return sendJson(200, {
        ok: true,
        userId: queryUserId,
        signals,
        activeCount: this.countActiveSignalsForUser(queryUserId, signals),
        lastScanAtMs: this.signals.getLastScanAtMs(),
      });
    }

    if (urlPath === '/api/vps/candles' && method === 'GET') {
      const symbolId = reqUrl.searchParams.get('symbolId') || 'bq_XAUUSD';
      const source = normalizeVpsSource(reqUrl.searchParams.get('source'), symbolId);
      const code = normalizeSymbolCodeForSource(
        source,
        reqUrl.searchParams.get('symbolCode') || symbolId,
        reqUrl.searchParams.get('brokerSymbol') || undefined
      );
      const gran = Math.max(60, Math.round(Number(reqUrl.searchParams.get('granularity') || 300)));
      const series = await this.marketData.ensureSeriesLoaded({
        source,
        symbolCode: code,
        granularity: gran,
        userId: source === 'broker' ? queryUserId : undefined,
      });
      return sendJson(200, {
        ok: true,
        source,
        symbolId,
        symbolCode: code,
        granularity: gran,
        candles: series.candles,
        livePrice: series.livePrice,
        prevPrice: series.prevPrice,
        dayOpenPrice: series.dayOpenPrice,
      });
    }

    if (urlPath === '/api/vps/indicators' && method === 'POST') {
      try {
        const body = await readBody();
        const uid = sanitizeVpsUserId(body.userId || queryUserId);
        const symbolId = String(body.symbolId || 'bq_XAUUSD');
        const source = normalizeVpsSource(body.source, symbolId);
        const code = normalizeSymbolCodeForSource(
          source,
          body.symbolCode || symbolId,
          body.brokerSymbol
        );
        const gran = Math.max(60, Math.round(Number(body.granularity || 300)));
        const series = await this.marketData.ensureSeriesLoaded({
          source,
          symbolCode: code,
          granularity: gran,
          userId: source === 'broker' ? uid : undefined,
        });
        const userState = this.storage.getUserState(uid);
        const settings: SmcMtfSettings = body.smcSettings
          ? { ...userState.smcSettings, ...body.smcSettings }
          : userState.smcSettings;
        const result = await this.indicators.computeForSeries({
          source,
          symbolId,
          symbolCode: code,
          granularity: gran,
          settings,
          candles: series.candles,
          userId: source === 'broker' ? uid : undefined,
          waitForMissingHtf: true,
        });
        return sendJson(200, {
          ok: true,
          source,
          symbolId,
          granularity: gran,
          ...result,
        });
      } catch (err: any) {
        return sendJson(400, { ok: false, error: err?.message || 'Gagal menghitung indikator' });
      }
    }

    if (urlPath === '/api/vps/sync' && method === 'POST') {
      try {
        const body = (await readBody()) as Partial<VpsSyncPayload>;
        const status = this.applySyncPayload(queryUserId, body);
        return sendJson(200, status);
      } catch (err: any) {
        return sendJson(400, { ok: false, error: err?.message || 'Payload tidak valid' });
      }
    }

    if (urlPath === '/api/vps/pause' && method === 'POST') {
      const body = await readBody().catch(() => ({}));
      const uid = sanitizeVpsUserId(body?.userId || queryUserId);
      const incomingSeq =
        typeof body?.clientConfigSeq === 'number' &&
        Number.isFinite(body.clientConfigSeq) &&
        body.clientConfigSeq > 0
          ? Math.round(body.clientConfigSeq)
          : 0;
      if (body?.disconnect === true) {
        this.terminal.closeUserSessions(uid, 'vps_paused_or_disconnected');
      }
      const prevEnabled = Boolean(this.storage.getUserState(uid).autoTradeConfig.enabled);
      this.storage.updateUserState(
        uid,
        (cur) => ({
          ...cur,
          ...(incomingSeq > 0
            ? { lastClientConfigSeq: Math.max(cur.lastClientConfigSeq ?? 0, incomingSeq) }
            : {}),
          autoTradeConfig: {
            ...cur.autoTradeConfig,
            enabled: false,
            armedAtSec: null,
          },
        }),
        { markUserConfigured: true }
      );
      if (prevEnabled) {
        this.notifications.notifyAutoTradeStateChange(uid, false);
      }
      this.storage.addLog('info', 'Auto-Trade di VPS dijeda (Analisis & Sinyal tetap 24/7)', uid);
      const pausedStatus = this.buildPublicStatus(uid);
      this.broadcastToUser(uid, {
        type: 'vps:status',
        userId: uid,
        status: pausedStatus,
      });
      return sendJson(200, pausedStatus);
    }

    if (urlPath === '/api/vps/terminal/ticket' && method === 'POST') {
      const body = await readBody().catch(() => ({}));
      const uid = sanitizeVpsUserId(body?.userId || queryUserId);
      const fwdFor = req.headers['x-forwarded-for'];
      const remoteIp =
        (typeof fwdFor === 'string' ? fwdFor.split(',')[0].trim() : '') ||
        req.socket?.remoteAddress ||
        'unknown';
      const issued = this.terminal.issueTicket({
        userId: uid,
        remoteIp,
        requestedUsername: typeof body?.username === 'string' ? body.username : undefined,
      });
      if (!issued.ok) {
        const fail = issued as { ok: false; status: number; error: string; code: string };
        return sendJson(fail.status, {
          ok: false,
          success: false,
          code: fail.code,
          error: fail.error,
        });
      }
      return sendJson(200, {
        ok: true,
        success: true,
        userId: uid,
        ticket: issued.ticket,
        username: issued.username,
        hostname: issued.hostname,
        expiresAtMs: issued.expiresAtMs,
      });
    }

    if (urlPath === '/api/vps/terminal/audit' && method === 'GET') {
      const limit = Number(reqUrl.searchParams.get('limit') || 50);
      return sendJson(200, {
        ok: true,
        success: true,
        userId: queryUserId,
        logs: this.storage.getTerminalAuditLogs(queryUserId, limit),
        activeSessions: this.terminal.getActiveSessionCount(queryUserId),
      });
    }

    if (urlPath === '/api/vps/clear-records' && method === 'POST') {
      const body = await readBody().catch(() => ({}));
      const uid = sanitizeVpsUserId(body?.userId || queryUserId);
      this.storage.clearUserRecordsAndLogs(uid);
      return sendJson(200, this.buildPublicStatus(uid));
    }

    if (urlPath === '/api/vps/execution-authority' && method === 'GET') {
      const status = this.buildPublicStatus(queryUserId);
      const userState = this.storage.getUserState(queryUserId);
      const accId = String(userState.mtCredentials?.accountNumber || '').trim() || queryUserId;
      const plat: 'mt4' | 'mt5' = userState.mtCredentials?.platform === 'mt4' ? 'mt4' : 'mt5';
      const lock = this.storage.getExecutionLock(accId, plat, 'auto_protection');
      return sendJson(200, {
        ok: true,
        userId: queryUserId,
        executionAuthority: status.executionAuthority,
        lock,
        reconciliation: status.reconciliation,
        syncDiagnostics: status.syncDiagnostics,
        protectionExecutions: status.protectionExecutions || [],
      });
    }

    if (urlPath === '/api/vps/execution-authority' && method === 'POST') {
      const body = await readBody().catch(() => ({}));
      const uid = sanitizeVpsUserId(body?.userId || queryUserId);
      const userState = this.storage.getUserState(uid);
      const accId = String(userState.mtCredentials?.accountNumber || '').trim() || uid;
      const plat: 'mt4' | 'mt5' = userState.mtCredentials?.platform === 'mt4' ? 'mt4' : 'mt5';
      const action = String(body?.action || '').trim();
      const ownerId = String(body?.ownerId || `browser:${uid}`).trim();

      if (action === 'reconcile') {
        const verified = await this.autoTrade.ensureMtSessionConnected(uid, {
          bypassBackoff: true,
          forceVerify: true,
        });
        const reconciliation = this.autoTrade.runUnifiedReconciliation(uid, { persist: true });
        const status = this.buildPublicStatus(uid);
        this.broadcastToUser(uid, { type: 'vps:status', userId: uid, status });
        return sendJson(200, {
          ok: true,
          verified,
          reconciliation,
          executionAuthority: status.executionAuthority,
        });
      }

      if (action === 'acquire_failover') {
        const rt = this.autoTrade.getRuntime(uid);
        const resLock = this.storage.acquireExecutionLock({
          accountId: accId,
          platform: plat,
          scope: 'auto_protection',
          ownerKind: 'browser',
          ownerId,
          ttlMs: 30_000,
          reconciledAfterReconnect: rt.reconciledAfterReconnect || true,
          forceTakeover: true,
        });
        const status = this.buildPublicStatus(uid);
        this.broadcastToUser(uid, { type: 'vps:status', userId: uid, status });
        return sendJson(200, {
          ok: resLock.acquired,
          lock: resLock.lock,
          executionAuthority: status.executionAuthority,
        });
      }

      if (action === 'release_failover') {
        const released = this.storage.releaseExecutionLock(accId, plat, 'auto_protection', ownerId);
        const status = this.buildPublicStatus(uid);
        this.broadcastToUser(uid, { type: 'vps:status', userId: uid, status });
        return sendJson(200, {
          ok: true,
          released,
          executionAuthority: status.executionAuthority,
        });
      }

      return sendJson(400, { ok: false, error: 'Aksi execution-authority tidak dikenal.' });
    }

    if (urlPath === '/api/push/vapid-public-key' && method === 'GET') {
      return sendJson(200, {
        success: true,
        publicKey: this.notifications.getPublicVapidKey(),
        pushReady: this.notifications.isPushConfigured(),
      });
    }

    if (urlPath === '/api/push/diagnostics' && method === 'GET') {
      return sendJson(200, {
        success: true,
        diagnostics: this.notifications.getDiagnostics(queryUserId, this.mode),
      });
    }

    if (urlPath === '/api/push/subscriptions' && method === 'GET') {
      const subs = this.storage
        .getUserPushSubscriptions(queryUserId, false)
        .map((s) => this.storage.toPublicSubscription(s));
      return sendJson(200, { success: true, userId: queryUserId, subscriptions: subs });
    }

    if (urlPath === '/api/push/subscribe' && (method === 'POST' || method === 'PUT')) {
      const body = await readBody().catch(() => ({}));
      const uid = sanitizeVpsUserId(body?.userId || queryUserId);
      const check = validatePushSubscriptionInput(body);
      if (check.ok === false) {
        return sendJson(400, { success: false, error: (check as { ok: false; error: string }).error });
      }
      const sub = this.notifications.registerPushSubscription({
        userId: uid,
        subscription: {
          endpoint: check.endpoint,
          expirationTime: check.expirationTime,
          keys: check.keys,
        },
        deviceName: body.deviceName,
        userAgent: body.userAgent || req.headers['user-agent'],
        platform: body.platform,
      });
      return sendJson(200, { success: true, subscription: sub });
    }

    if (urlPath === '/api/push/subscribe' && method === 'DELETE') {
      const body = await readBody().catch(() => ({}));
      const uid = sanitizeVpsUserId(body?.userId || queryUserId);
      const target = String(
        body?.subscriptionId || body?.id || body?.endpoint || reqUrl.searchParams.get('id') || ''
      ).trim();
      const removed = this.storage.deletePushSubscription(uid, target);
      return sendJson(200, { success: true, removed });
    }

    if (urlPath === '/api/notifications' && method === 'GET') {
      const category = reqUrl.searchParams.get('category') || 'all';
      const limit = Number(reqUrl.searchParams.get('limit') || 100);
      return sendJson(200, {
        success: true,
        userId: queryUserId,
        notifications: this.storage.getNotifications(queryUserId, { category, limit }),
        unreadCount: this.storage.getUnreadNotificationCount(queryUserId),
        stats: this.notifications.getEngineStats(queryUserId),
      });
    }

    if (urlPath === '/api/notifications/read' && method === 'POST') {
      const body = await readBody().catch(() => ({}));
      const uid = sanitizeVpsUserId(body?.userId || queryUserId);
      const unreadCount = this.notifications.markReadAndBroadcast(
        uid,
        Array.isArray(body?.ids) ? body.ids : undefined,
        Boolean(body?.all)
      );
      return sendJson(200, { success: true, userId: uid, unreadCount });
    }

    if (urlPath === '/api/notifications' && method === 'DELETE') {
      const body = await readBody().catch(() => ({}));
      const uid = sanitizeVpsUserId(body?.userId || queryUserId);
      const cat = body?.category || reqUrl.searchParams.get('category') || 'all';
      const unreadCount = this.storage.clearNotifications(uid, cat);
      return sendJson(200, { success: true, userId: uid, unreadCount });
    }

    if (urlPath === '/api/notifications/preferences' && method === 'GET') {
      return sendJson(200, {
        success: true,
        preferences: this.storage.getNotificationPreferences(queryUserId),
      });
    }

    if (urlPath === '/api/notifications/preferences' && (method === 'PUT' || method === 'POST')) {
      const body = await readBody().catch(() => ({}));
      const uid = sanitizeVpsUserId(body?.userId || queryUserId);
      return sendJson(200, {
        success: true,
        preferences: this.storage.saveNotificationPreferences(uid, body?.preferences || body),
      });
    }

    if (urlPath === '/api/notifications/logs' && method === 'GET') {
      const limit = Number(reqUrl.searchParams.get('limit') || 80);
      return sendJson(200, {
        success: true,
        userId: queryUserId,
        logs: this.storage.getDeliveryLogs(queryUserId, limit),
        stats: this.notifications.getEngineStats(queryUserId),
      });
    }

    if (urlPath === '/api/notifications/community-event' && method === 'POST') {
      const body = await readBody().catch(() => null);
      if (!body || !body.message || !body.message.id) {
        return sendJson(400, { success: false, error: 'Payload event community tidak valid.' });
      }
      this.notifications.handleCommunityEvent({
        roomId: String(body.roomId || body.message.room || 'masterfx-trader-lobby'),
        message: body.message,
        repliedMessage: body.repliedMessage,
        recentSenders: Array.isArray(body.recentSenders) ? body.recentSenders : [],
      });
      return sendJson(200, { success: true });
    }

    if (urlPath === '/api/notifications/test' && method === 'POST') {
      const body = await readBody().catch(() => ({}));
      const uid = sanitizeVpsUserId(body?.userId || queryUserId);
      const delaySec = typeof body?.delaySec === 'number' ? body.delaySec : Number(body?.delaySec || 0);
      const strictPushOnly = body?.strictPushOnly !== false;
      const result = await this.notifications.sendTestNotification(uid, body?.category || 'signal', {
        delaySec: Number.isFinite(delaySec) ? delaySec : 0,
        strictPushOnly,
      });
      return sendJson(200, {
        success: true,
        userId: uid,
        category: result.category,
        delaySec: result.delaySec,
        strictPushOnly: result.strictPushOnly,
        scheduledForMs: result.scheduledForMs,
        activeSubscriptions: result.activeSubscriptions,
        notification: result.item,
        queuedPushCount: result.queuedPushCount,
        sentPushCount: result.sentPushCount,
        pushError: result.pushError,
        deliveryDetails: result.deliveryDetails,
      });
    }

    return sendJson(404, { ok: false, error: 'Endpoint tidak ditemukan' });
  }
}
