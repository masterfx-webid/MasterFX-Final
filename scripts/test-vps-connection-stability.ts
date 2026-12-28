import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocket as NodeWebSocket } from 'ws';
import type { AutoSignalItem, JournalTrade, MtAutoTradeRecord } from '../src/types';
import {
  DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS,
  DEFAULT_MT_AUTOTRADE_CONFIG,
} from '../src/types';
import { buildBotOrderComment } from '../src/services/botOrderMatcher';
import { VpsStreamService, type VpsStreamSocketLike } from '../src/services/vpsStreamService';
import { VpsOrchestrator } from '../src/backend/vps/vpsOrchestrator';
import { VpsStorage } from '../src/backend/vps/vpsStorage';
import { VpsMarketDataEngine } from '../src/backend/vps/vpsMarketDataEngine';
import { VpsAutoTradeEngine } from '../src/backend/vps/vpsAutoTradeEngine';

interface ScheduledTimer {
  id: number;
  atMs: number;
  intervalMs: number | null;
  fn: (...args: any[]) => void;
  cleared: boolean;
}

class VirtualClock {
  public nowMs = 1_798_500_000_000;
  private nextId = 1;
  private timers = new Map<number, ScheduledTimer>();
  private origSetTimeout = globalThis.setTimeout;
  private origClearTimeout = globalThis.clearTimeout;
  private origSetInterval = globalThis.setInterval;
  private origClearInterval = globalThis.clearInterval;

  public install() {
    globalThis.setTimeout = ((fn: any, ms = 0, ...args: any[]) => {
      const id = this.nextId++;
      this.timers.set(id, {
        id,
        atMs: this.nowMs + Math.max(0, Number(ms) || 0),
        intervalMs: null,
        fn: () => fn(...args),
        cleared: false,
      });
      return id as any;
    }) as any;

    globalThis.clearTimeout = ((id: any) => {
      const t = this.timers.get(Number(id));
      if (t) {
        t.cleared = true;
        this.timers.delete(Number(id));
      }
    }) as any;

    globalThis.setInterval = ((fn: any, ms = 0, ...args: any[]) => {
      const id = this.nextId++;
      const step = Math.max(1, Number(ms) || 1);
      this.timers.set(id, {
        id,
        atMs: this.nowMs + step,
        intervalMs: step,
        fn: () => fn(...args),
        cleared: false,
      });
      return id as any;
    }) as any;

    globalThis.clearInterval = ((id: any) => {
      const t = this.timers.get(Number(id));
      if (t) {
        t.cleared = true;
        this.timers.delete(Number(id));
      }
    }) as any;
  }

  public uninstall() {
    globalThis.setTimeout = this.origSetTimeout;
    globalThis.clearTimeout = this.origClearTimeout;
    globalThis.setInterval = this.origSetInterval;
    globalThis.clearInterval = this.origClearInterval;
    this.timers.clear();
  }

  public async advanceBy(ms: number) {
    const target = this.nowMs + Math.max(0, ms);
    const flushMicrotasks = async () => {
      for (let i = 0; i < 12; i++) {
        await Promise.resolve();
      }
    };
    await flushMicrotasks();
    let safety = 0;
    while (safety < 20_000) {
      safety += 1;
      let nextTimer: ScheduledTimer | null = null;
      for (const timer of this.timers.values()) {
        if (timer.cleared || timer.atMs > target) continue;
        if (!nextTimer || timer.atMs < nextTimer.atMs) {
          nextTimer = timer;
        }
      }
      if (!nextTimer) break;
      this.nowMs = nextTimer.atMs;
      if (nextTimer.intervalMs !== null) {
        nextTimer.atMs = this.nowMs + nextTimer.intervalMs;
      } else {
        this.timers.delete(nextTimer.id);
      }
      nextTimer.fn();
      await flushMicrotasks();
    }
    this.nowMs = target;
  }
}

class MockSocket implements VpsStreamSocketLike {
  public readyState = 0; // CONNECTING
  public onopen: ((ev?: any) => void) | null = null;
  public onmessage: ((ev: { data: any }) => void) | null = null;
  public onclose: ((ev?: { code?: number; reason?: string }) => void) | null = null;
  public onerror: ((ev?: any) => void) | null = null;
  public sentMessages: any[] = [];
  public closeArgs: { code?: number; reason?: string } | null = null;

  constructor(
    public readonly url: string,
    private readonly onSendHook?: (socket: MockSocket, parsed: any) => void
  ) {}

  public open() {
    if (this.readyState !== 0) return;
    this.readyState = 1;
    this.onopen?.({});
  }

  public emitServerMessage(payload: any) {
    if (this.readyState !== 1) return;
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  public send(data: string) {
    const parsed = JSON.parse(data);
    this.sentMessages.push(parsed);
    this.onSendHook?.(this, parsed);
  }

  public close(code = 1000, reason = '') {
    if (this.readyState === 3) return;
    this.closeArgs = { code, reason };
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

function makeSignal(overrides: Partial<AutoSignalItem>): AutoSignalItem {
  return {
    id: overrides.id || 'sig_stab_1',
    symbolId: overrides.symbolId || 'bq_broker_XAUUSDm',
    symbolCode: overrides.symbolCode || 'XAUUSDm',
    decimals: 3,
    timeframeSec: 60,
    timeframeLabel: 'M1',
    side: 'BUY',
    entryPrice: 3585.0,
    slPrice: 3580.0,
    tp1Price: 3592.0,
    tp2Price: 3600.0,
    tp3Price: 3610.0,
    slPips: 50,
    tp1Pips: 70,
    tp2Pips: 150,
    tp3Pips: 250,
    status: 'RUNNING',
    highestTp: 0,
    isClosed: false,
    createdAtSec: 1798500000,
    confirmCandleTime: 1798500000,
    hitAtSec: null,
    pipsResult: 0,
    indicators: ['bbma'],
    primaryIndicator: 'bbma',
    reasons: ['BBMA Reentry BUY'],
    beEnabled: true,
    beTriggerMode: 'tp_pct',
    beTriggerPct: 20,
    beOffsetPips: 0,
    beTriggered: false,
    ...overrides,
  } as AutoSignalItem;
}

function makeRecord(overrides: Partial<MtAutoTradeRecord>): MtAutoTradeRecord {
  return {
    signalId: overrides.signalId || 'sig_stab_1',
    primaryIndicator: overrides.primaryIndicator || 'bbma',
    symbolCode: overrides.symbolCode || 'XAUUSDm',
    brokerSymbol: overrides.brokerSymbol || 'XAUUSDm',
    timeframeLabel: overrides.timeframeLabel || 'M1',
    side: overrides.side || 'BUY',
    lots: overrides.lots ?? 0.1,
    entryPrice: overrides.entryPrice ?? 3585.0,
    stopLoss: overrides.stopLoss ?? 3580.0,
    takeProfit: overrides.takeProfit ?? 3610.0,
    status: 'ordered',
    ticket: overrides.ticket ?? 8001,
    positionTicket: overrides.positionTicket ?? 8001,
    accountNumber: '4114619872',
    platform: 'mt5',
    comment: overrides.comment,
    note: 'Stability test order',
    createdAtMs: Date.now() - 120_000,
    ...overrides,
  };
}

async function testRealBackendOrchestrator() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mfx-ws-orch-'));
  let capturedHeartbeatFn: (() => void) | null = null;
  const origSetInterval = globalThis.setInterval;
  let orchestrator: VpsOrchestrator | null = null;
  let server: http.Server | null = null;

  try {
    globalThis.setInterval = ((fn: any, ms: any, ...args: any[]) => {
      if (Number(ms) === VpsOrchestrator.HEARTBEAT_INTERVAL_MS) {
        capturedHeartbeatFn = () => fn(...args);
      }
      return origSetInterval(fn, ms, ...args);
    }) as any;

    orchestrator = new VpsOrchestrator({
      mode: 'cloud-vps',
      stateFilePath: path.join(tmpDir, 'state.json'),
      dataDir: path.join(tmpDir, 'data'),
    });
    orchestrator.start();
    globalThis.setInterval = origSetInterval;

    assert.ok(capturedHeartbeatFn, 'Orchestrator must register 20s heartbeat timer');
    assert.equal(VpsOrchestrator.HEARTBEAT_INTERVAL_MS, 20_000, 'Backend heartbeat interval must be 20s');
    assert.equal(VpsOrchestrator.MAX_MISSED_HEARTBEATS, 3, 'Backend must tolerate 2 missed pings and close on 3rd');

    server = http.createServer((_req, res) => {
      res.statusCode = 404;
      res.end();
    });
    server.on('upgrade', (req, socket, head) => {
      orchestrator!.handleUpgrade(req, socket, head);
    });

    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    const port = addr.port;
    const uid = 'u_single_conn_user';

    // 1. First client connects (autoPong disabled on ws1 later to test 3-strike timeout)
    const ws1ClosePromise = new Promise<{ code: number; reason: string }>((resolve) => {
      const ws1 = new NodeWebSocket(`ws://127.0.0.1:${port}/ws?userId=${uid}&clientId=tab_old`);
      ws1.on('close', (code, reasonBuf) => {
        resolve({ code, reason: reasonBuf.toString('utf8') });
      });
      ws1.once('open', () => {
        // Connect second client with the same userId -> older MUST close with 4000
        const ws2 = new NodeWebSocket(`ws://127.0.0.1:${port}/ws?userId=${uid}&clientId=tab_new`);
        ws2.once('open', () => {
          ws2.send(JSON.stringify({ type: 'ping', ts: Date.now(), clientId: 'tab_new' }));
        });
        ws2.on('message', (raw) => {
          const msg = JSON.parse(raw.toString());
          if (msg.type === 'pong') {
            assert.equal(
              orchestrator!.getConnectedClientCountForUser(uid),
              1,
              'Single WebSocket connection per user enforced'
            );
            ws2.close(1000, 'done');
          }
        });
      });
    });

    const ws1Closed = await ws1ClosePromise;
    assert.equal(ws1Closed.code, 4000, 'Older user WS connection must be replaced with close code 4000');

    // 2. Test 3-strike heartbeat tolerance on backend without auto-pong
    const silentClosePromise = new Promise<{ code: number; reason: string }>((resolve) => {
      const wsSilent = new NodeWebSocket(
        `ws://127.0.0.1:${port}/ws?userId=${uid}_hb&clientId=tab_silent`,
        { autoPong: false }
      );
      let closedEarly = false;
      wsSilent.on('close', (code, reasonBuf) => {
        closedEarly = true;
        resolve({ code, reason: reasonBuf.toString('utf8') });
      });
      wsSilent.once('open', () => {
        // Tick 1: marks isAlive=false (missedHeartbeats still 0)
        capturedHeartbeatFn!();
        assert.equal(closedEarly, false, 'Backend must NOT drop on first ping');
        // Tick 2: missedHeartbeats=1 (< 3)
        capturedHeartbeatFn!();
        assert.equal(closedEarly, false, 'Backend must tolerate 1 missed heartbeat');
        // Tick 3: missedHeartbeats=2 (< 3)
        capturedHeartbeatFn!();
        assert.equal(closedEarly, false, 'Backend must tolerate 2 consecutive missed heartbeats');
        // Tick 4: missedHeartbeats=3 -> closes cleanly with 4001
        capturedHeartbeatFn!();
      });
    });

    const silentClosed = await silentClosePromise;
    assert.equal(silentClosed.code, 4001, 'Backend closes client with 4001 only after 3 consecutive missed heartbeats');
    console.log('[PASS] Scenario 1: Real VpsOrchestrator single-connection lock (4000) & 3-strike 20s heartbeat (4001)');
  } finally {
    globalThis.setInterval = origSetInterval;
    try {
      server?.closeAllConnections?.();
      server?.close();
    } catch {}
    try {
      orchestrator?.stop();
    } catch {}
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

async function test35MinuteSimulatedClientStability() {
  const clock = new VirtualClock();
  clock.install();

  try {
    let sockets: MockSocket[] = [];
    let autoRespondMode: 'normal' | 'drop_pongs' | 'fail_connect' = 'normal';

    const service = new VpsStreamService({
      userId: 'u_sim_35min',
      heartbeatIntervalMs: 20_000,
      heartbeatTimeoutMs: 12_000,
      maxMissedHeartbeats: 3,
      maxReconnectAttempts: 10,
      nowFn: () => clock.nowMs,
      randomFn: () => 0.5, // zero jitter skew so exact bounds testable
      disableWindowListeners: true,
      wsUrlResolver: async () => 'wss://mock.vps.local/api/vps/ws?mode=remote&userId=u_sim_35min',
      socketFactory: (url) => {
        const s = new MockSocket(url, (sock, parsed) => {
          if (parsed.type === 'ping' && autoRespondMode === 'normal') {
            setTimeout(() => {
              sock.emitServerMessage({
                type: 'pong',
                ts: parsed.ts,
                serverTimeMs: clock.nowMs,
              });
            }, 35);
          }
          if (parsed.type === 'request_signals') {
            setTimeout(() => {
              sock.emitServerMessage({
                type: 'vps:status',
                userId: 'u_sim_35min',
                status: {
                  ok: true,
                  vpsProcessRunning: true,
                  mtConnected: true,
                  mtSessionStatus: 'connected',
                  autoTradeEnabled: true,
                },
              });
            }, 15);
          }
        });
        sockets.push(s);

        setTimeout(() => {
          if (autoRespondMode === 'fail_connect') {
            s.close(1006, 'Simulated mobile internet off');
          } else {
            s.open();
            s.emitServerMessage({
              type: 'hello',
              mode: 'remote-vps',
              userId: 'u_sim_35min',
              uptimeSec: 1200,
              dbEngine: 'sqlite',
              serverTimeMs: clock.nowMs,
            });
          }
        }, 50);

        return s;
      },
    });

    // A. Concurrent triggers must create strictly 1 socket
    service.connect();
    service.connect();
    service.scheduleResumeCheck('visibility');
    service.scheduleResumeCheck('online');
    await clock.advanceBy(300);
    assert.equal(sockets.length, 1, 'Serialized connect/visibility/online triggers must open only 1 socket');
    assert.equal(service.getConnectionState(), 'CONNECTED');
    assert.equal(service.getDiagnosticsSnapshot().latencyMs, 35);

    // B. Run 35 simulated minutes (105 x 20s heartbeat ticks = 2,100,000ms) with clean cadence + periodic drops
    for (let tick = 1; tick <= 105; tick++) {
      if (tick === 20) {
        // Simulate 1 dropped heartbeat -> enters DEGRADED without closing socket!
        autoRespondMode = 'drop_pongs';
        await clock.advanceBy(32_000); // next ping (+20s) + 12s pong timeout -> missed #1
        assert.equal(
          service.getConnectionState(),
          'DEGRADED',
          'Single missed heartbeat must transition to DEGRADED, never DISCONNECTED'
        );
        assert.equal(service.isConnected(), true, 'DEGRADED must keep logical stream connected');
        // Recover on next heartbeat
        autoRespondMode = 'normal';
        await clock.advanceBy(8_000); // hits +40s cycle -> pong arrives -> recovers
        assert.equal(service.getConnectionState(), 'CONNECTED', 'Must recover smoothly from DEGRADED to CONNECTED');
        continue;
      }

      if (tick === 50) {
        // Simulate 2 consecutive missed heartbeats -> still DEGRADED, NOT disconnected
        autoRespondMode = 'drop_pongs';
        await clock.advanceBy(52_000); // +20s ping #1 (+32s #1), +40s ping #2 (+52s #2)
        assert.equal(
          service.getConnectionState(),
          'DEGRADED',
          '2 consecutive missed heartbeats remain DEGRADED'
        );
        assert.equal(
          service.getDiagnosticsSnapshot().consecutiveMissedHeartbeats,
          2,
          'Must track exactly 2 consecutive missed heartbeats before closing'
        );
        assert.equal(service.isConnected(), true);
        autoRespondMode = 'normal';
        await clock.advanceBy(8_000); // +60s ping #3 answered -> recovers
        assert.equal(service.getConnectionState(), 'CONNECTED');
        continue;
      }

      if (tick === 80) {
        // Simulate 3 consecutive missed heartbeats -> close 4001 -> RECONNECTING -> clean reconnect
        const prevReconnects = service.getDiagnosticsSnapshot().reconnectCount;
        autoRespondMode = 'drop_pongs';
        await clock.advanceBy(72_500); // +20s/#1(+32s), +40s/#2(+52s), +60s/#3(+72s) -> 3x missed!
        assert.equal(
          service.getDiagnosticsSnapshot().disconnectReason,
          'heartbeat_timeout_3x',
          '3 consecutive failures trigger heartbeat_timeout_3x'
        );
        autoRespondMode = 'normal';
        await clock.advanceBy(7_500); // reconnect timer (1.5s) + hello (50ms) fires -> CONNECTED
        assert.equal(service.getConnectionState(), 'CONNECTED', 'Reconnects cleanly after 3x heartbeat timeout');
        assert.equal(
          service.getDiagnosticsSnapshot().reconnectCount,
          prevReconnects + 1,
          'Reconnect count increments cleanly without loop'
        );
        continue;
      }

      await clock.advanceBy(20_000);
    }

    assert.equal(service.getConnectionState(), 'CONNECTED', 'Remains CONNECTED across 35+ simulated minutes');

    // C. HTTP timeout resilience: 1x and 2x timeouts NEVER mark unreachable
    const r1 = service.recordHttpResult({ httpStatus: 408, ok: false, isTimeout: true });
    assert.equal(r1.shouldMarkUnreachable, false, 'Single HTTP timeout must NEVER mark VPS unreachable');
    assert.equal(service.getSubsystemsSnapshot().vpsServerAlive, true);

    const r2 = service.recordHttpResult({ httpStatus: 504, ok: false, isTimeout: true });
    assert.equal(r2.shouldMarkUnreachable, false, 'Two HTTP timeouts must still not falsely kill active WS');

    // Restore HTTP 200 -> counter resets
    const okRes = service.recordHttpResult({ httpStatus: 200, ok: true });
    assert.equal(okRes.httpFailureCount, 0);

    // D. Exponential backoff + max reconnect cap -> DISCONNECTED -> recovery on online
    autoRespondMode = 'fail_connect';
    const currentSock = sockets[sockets.length - 1];
    currentSock.close(1006, 'Mobile data lost');

    // Advance enough simulated time for all 10 exponential backoff attempts:
    // 1.5 + 3 + 6 + 12 + 24 + 30*5 = ~196.5s -> advance 250_000ms
    await clock.advanceBy(250_000);
    const capDiag = service.getDiagnosticsSnapshot();
    assert.equal(service.getConnectionState(), 'DISCONNECTED', 'Stops cleanly at DISCONNECTED after max attempts');
    assert.equal(capDiag.disconnectReason, 'max_reconnect_attempts_reached');
    assert.equal(capDiag.wsCloseCode, 1006);

    // While WS is offline, 3 consecutive HTTP failures mark unreachable
    assert.equal(service.recordHttpResult({ httpStatus: 408, ok: false, isTimeout: true }).shouldMarkUnreachable, false);
    assert.equal(service.recordHttpResult({ httpStatus: 408, ok: false, isTimeout: true }).shouldMarkUnreachable, false);
    assert.equal(service.recordHttpResult({ httpStatus: 408, ok: false, isTimeout: true }).shouldMarkUnreachable, true);

    // Mobile internet comes back -> serialized resume check recovers smoothly
    autoRespondMode = 'normal';
    service.recordHttpResult({ httpStatus: 200, ok: true });
    service.scheduleResumeCheck('online');
    service.scheduleResumeCheck('visibility');
    await clock.advanceBy(500);
    assert.equal(service.getConnectionState(), 'CONNECTED', 'Recovers to CONNECTED when internet returns');

    // E. Separated subsystems & diagnostic logs verification
    const subs = service.getSubsystemsSnapshot();
    assert.equal(typeof subs.vpsServerAlive, 'boolean');
    assert.equal(typeof subs.vpsAgentActive, 'boolean');
    assert.equal(typeof subs.wsActive, 'boolean');
    assert.equal(typeof subs.mtConnected, 'boolean');
    assert.equal(typeof subs.robotActive, 'boolean');

    const finalDiag = service.getDiagnosticsSnapshot();
    assert.ok(finalDiag.lastHeartbeatAtMs !== null);
    assert.ok(finalDiag.lastPongAtMs !== null);
    assert.ok(finalDiag.logs.length >= 5, 'Diagnostic logs populated with events');

    service.disconnect();
    console.log(
      `[PASS] Scenario 2: 35+ min virtual stability simulation (DEGRADED/CONNECTED, 3x heartbeat failure, HTTP timeouts, backoff cap ${capDiag.reconnectCount} -> recovery)`
    );
  } finally {
    clock.uninstall();
  }
}

async function testBackendContinuityAndPostReconnectGate() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mfx-stab-engine-'));
  let storage: VpsStorage | null = null;
  let marketData: VpsMarketDataEngine | null = null;
  let engine: VpsAutoTradeEngine | null = null;

  try {
    storage = new VpsStorage({
      stateFilePath: path.join(tmpDir, 'state.json'),
      dataDir: path.join(tmpDir, 'data'),
    });
    marketData = new VpsMarketDataEngine(storage);

    const uid = 'u_continuity_4114619872';
    const sig = makeSignal({ id: 'sig_cont_1', createdAtSec: Math.floor(Date.now() / 1000) - 60 });
    const rec = makeRecord({
      signalId: sig.id,
      ticket: 9101,
      positionTicket: 9101,
      comment: buildBotOrderComment(sig, 'vps'),
    });

    let allowLiveOk = false;
    let closeCalls = 0;
    let orderSendCalls = 0;

    const mockOpenTrades: JournalTrade[] = [
      {
        ticket: 9101,
        positionTicket: 9101,
        symbol: 'XAUUSDm',
        type: 'BUY',
        lots: 0.1,
        openPrice: 3585.0,
        closePrice: 3592.0,
        currentPrice: 3592.0,
        openTime: '2026-12-28T22:00:00Z',
        closeTime: '',
        stopLoss: 3580.0,
        takeProfit: 3610.0,
        profit: 70.0,
        commission: 0,
        swap: 0,
        netProfit: 70.0,
        comment: buildBotOrderComment(sig, 'vps'),
        state: 'open',
      },
    ];

    const cfg = structuredClone(DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS);
    cfg.bbma.enabled = true;
    cfg.bbma.botRules = {
      ...cfg.bbma.botRules!,
      basketTpEnabled: true,
      basketTpMode: 'pips',
      basketTpTarget: 50,
    };

    storage.updateUserState(uid, (cur) => ({
      ...cur,
      autoTradeConfig: {
        ...DEFAULT_MT_AUTOTRADE_CONFIG,
        enabled: true,
      },
      indicatorConfig: cfg,
      mtCredentials: {
        platform: 'mt5',
        accountNumber: '4114619872',
        password: 'dummy-test-password',
        brokerName: 'Exness Technologies Ltd',
        serverName: 'Exness-MT5Trial6',
        host: 'Exness-MT5Trial6',
        port: 443,
      },
      records: [rec],
    }));
    storage.upsertUserSignal(uid, 'broker', sig);

    engine = new VpsAutoTradeEngine(storage, marketData, {
      journalCaller: async (pathname) => {
        if (pathname.startsWith('/api/journal/live')) {
          if (!allowLiveOk) {
            return { success: false, openTradesOk: false, error: 'Temporary MT5 timeout' };
          }
          return {
            success: true,
            openTradesOk: true,
            tradingAccessVerified: true,
            isInvestor: false,
            summary: { balance: 1500, equity: 1570, currency: 'USD', leverage: 2000, freeMargin: 1500 },
            openTrades: mockOpenTrades,
            pendingOrders: [],
          };
        }
        if (pathname.startsWith('/api/journal/symbols')) {
          return {
            success: true,
            symbols: [
              {
                symbol: 'XAUUSDm',
                code: 'XAUUSDm',
                decimals: 3,
                point: 0.001,
                tickSize: 0.001,
                pipSize: 0.1,
                tradeContractSize: 100,
                digits: 3,
              },
            ],
          };
        }
        if (pathname.startsWith('/api/journal/quotes')) {
          return { success: true, quotes: [{ symbol: 'XAUUSDm', bid: 3592.0, ask: 3592.2 }] };
        }
        if (pathname.startsWith('/api/journal/orders')) {
          return { success: true, trades: [] };
        }
        if (pathname.startsWith('/api/journal/order/close')) {
          closeCalls += 1;
          return { success: true, ticket: '9101' };
        }
        if (pathname.startsWith('/api/journal/order/send')) {
          orderSendCalls += 1;
          return { success: true, ticket: 9102 };
        }
        return { success: true };
      },
    });

    // Browser WS offline -> backend autoTradeConfig MUST remain enabled
    assert.equal(storage.getUserState(uid).autoTradeConfig.enabled, true, 'Auto-trade stays enabled offline');

    // Adopt MT5 reconnect session -> reconciledAfterReconnect MUST start false
    engine.adoptExternalSession(uid, 'sess_stab_1', {
      accountNumber: '4114619872',
      platform: 'mt5',
      serverName: 'Exness-MT5Trial6',
      brokerName: 'Exness Technologies Ltd',
    });
    assert.equal(engine.getRuntime(uid).reconciledAfterReconnect, false);

    // While live openTrades check is failing, reconciliation gate MUST stay locked and block protection!
    const failedRecon = await engine.performPostReconnectReconciliation(uid);
    assert.equal(failedRecon, false, 'Reconciliation returns false if MT5 openTrades failed');
    assert.equal(engine.getRuntime(uid).reconciledAfterReconnect, false, 'Gate stays locked on failed live sync');

    engine.start();
    await engine.syncOpenTradesOnTick(uid);
    assert.equal(closeCalls, 0, 'Zero protection execution while post-reconnect reconciliation is incomplete');

    // Restore live MT5 data -> reconciliation succeeds -> gate unlocks cleanly -> zero duplicate opens
    allowLiveOk = true;
    const okRecon = await engine.performPostReconnectReconciliation(uid);
    assert.equal(okRecon, true);
    assert.equal(engine.getRuntime(uid).reconciledAfterReconnect, true);

    await engine.processSignalsForUser(uid, [sig]);
    assert.equal(orderSendCalls, 0, 'Zero duplicate orders placed for already-open signal sig_cont_1');

    // Now tick protection resumes cleanly and executes verified Basket TP close
    await engine.syncOpenTradesOnTick(uid);
    assert.equal(closeCalls, 1, 'Protection resumes after post-reconnect reconciliation succeeds');

    console.log(
      '[PASS] Scenario 3: VPS Auto-Trade persists while offline, locks protection until post-reconnect MT5 reconciliation succeeds, zero duplicate orders'
    );
  } finally {
    try {
      engine?.stop();
    } catch {}
    try {
      marketData?.stop?.();
    } catch {}
    try {
      storage?.flushAllAndClose();
    } catch {}
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
}

async function main() {
  await testRealBackendOrchestrator();
  await test35MinuteSimulatedClientStability();
  await testBackendContinuityAndPostReconnectGate();
  console.log('\nALL VPS CONNECTION STABILITY & 35-MINUTE SIMULATION TESTS PASSED!');
  process.exit(0);
}

main().catch((err) => {
  console.error('STABILITY TEST SUITE FAILED:', err);
  process.exit(1);
});
