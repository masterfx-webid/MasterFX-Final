import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type {
  AutoSignalItem,
  JournalTrade,
  MtAutoTradeRecord,
  ReconciledPosition,
} from '../src/types';
import {
  DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS,
  DEFAULT_MT_AUTOTRADE_CONFIG,
} from '../src/types';
import { reconcileBrokerPositions } from '../src/services/unifiedTradeReconciliation';
import {
  buildBasketInputsFromReconciledPositions,
  evaluateBasketTakeProfit,
} from '../src/services/basketTakeProfit';
import { buildBotOrderComment } from '../src/services/botOrderMatcher';
import { VpsStorage } from '../src/backend/vps/vpsStorage';
import { VpsMarketDataEngine } from '../src/backend/vps/vpsMarketDataEngine';
import { VpsAutoTradeEngine } from '../src/backend/vps/vpsAutoTradeEngine';

function makeSignal(overrides: Partial<AutoSignalItem>): AutoSignalItem {
  return {
    id: overrides.id || 'sig_bbma_1',
    symbolId: overrides.symbolId || 'bq_broker_XAUUSDm',
    symbolCode: overrides.symbolCode || 'XAUUSDm',
    decimals: overrides.decimals ?? 3,
    timeframeSec: overrides.timeframeSec ?? 60,
    timeframeLabel: overrides.timeframeLabel || 'M1',
    side: overrides.side || 'BUY',
    entryPrice: overrides.entryPrice ?? 3587.044,
    slPrice: overrides.slPrice ?? 3582.0,
    tp1Price: overrides.tp1Price ?? 3595.0,
    tp2Price: overrides.tp2Price ?? 3605.0,
    tp3Price: overrides.tp3Price ?? 3615.0,
    slPips: 50,
    tp1Pips: 80,
    tp2Pips: 180,
    tp3Pips: 280,
    status: overrides.status || 'RUNNING',
    highestTp: 0,
    isClosed: false,
    createdAtSec: overrides.createdAtSec ?? 1798490000,
    confirmCandleTime: overrides.confirmCandleTime ?? 1798490000,
    hitAtSec: null,
    pipsResult: 0,
    indicators: overrides.indicators || ['bbma'],
    primaryIndicator: overrides.primaryIndicator || 'bbma',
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
    signalId: overrides.signalId || 'sig_bbma_1',
    primaryIndicator: overrides.primaryIndicator || 'bbma',
    symbolCode: overrides.symbolCode || 'XAUUSDm',
    brokerSymbol: overrides.brokerSymbol || 'XAUUSDm',
    timeframeLabel: overrides.timeframeLabel || 'M1',
    side: overrides.side || 'BUY',
    lots: overrides.lots ?? 0.1,
    entryPrice: overrides.entryPrice ?? 3587.044,
    stopLoss: overrides.stopLoss ?? 3582.0,
    takeProfit: overrides.takeProfit ?? 3624.75,
    status: overrides.status || 'ordered',
    ticket: overrides.ticket,
    positionTicket: overrides.positionTicket,
    orderTicket: overrides.orderTicket,
    dealTicket: overrides.dealTicket,
    accountNumber: overrides.accountNumber || '414619872',
    platform: overrides.platform || 'mt5',
    comment: overrides.comment,
    note: overrides.note ?? 'Order robot test',
    createdAtMs: overrides.createdAtMs ?? Date.now() - 60_000,
    ...overrides,
  };
}

async function runAllTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mfx-recon-test-'));
  let storage: VpsStorage | null = null;
  let marketData: VpsMarketDataEngine | null = null;
  let engine: VpsAutoTradeEngine | null = null;

  try {
    storage = new VpsStorage({
      stateFilePath: path.join(tmpDir, 'state.json'),
      dataDir: path.join(tmpDir, 'data'),
    });
    marketData = new VpsMarketDataEngine(storage);

    const uid = 'test_user_414619872';
    const accountId = '414619872';
    const broker = 'Exness Technologies Ltd';
    const platform = 'mt5';

    // =========================================================================
    // TEST A: 2 Posisi BUY Terbuka dari Robot (1 tanpa komentar + ticket transisi)
    // =========================================================================
    const sig1 = makeSignal({
      id: 'sig_bbma_buy_1',
      timeframeLabel: 'M1',
      entryPrice: 3587.044,
      createdAtSec: 1798494000,
      confirmCandleTime: 1798494000,
    });
    const sig2 = makeSignal({
      id: 'sig_bbma_buy_2',
      timeframeLabel: 'M5',
      timeframeSec: 300,
      entryPrice: 3591.46,
      createdAtSec: 1798494300,
      confirmCandleTime: 1798494300,
    });

    const rec1 = makeRecord({
      signalId: sig1.id,
      ticket: 5696532678,
      positionTicket: 5696532678,
      entryPrice: 3587.044,
      comment: buildBotOrderComment(sig1, 'vps'),
    });
    // Position 2 had orderTicket 5696285000 when sent, broker assigned positionTicket 5696285481 & stripped comment!
    const rec2 = makeRecord({
      signalId: sig2.id,
      ticket: 5696285000,
      orderTicket: 5696285000,
      entryPrice: 3591.46,
      comment: '',
    });

    const mtOpenTestA: JournalTrade[] = [
      {
        ticket: 5696532678,
        positionTicket: 5696532678,
        symbol: 'XAUUSDm',
        type: 'BUY',
        lots: 0.1,
        openPrice: 3587.044,
        closePrice: 3591.692,
        currentPrice: 3591.692,
        openTime: '2026-12-28T22:00:00Z',
        closeTime: '',
        stopLoss: 3582.942,
        takeProfit: 3624.75,
        profit: 46.48,
        commission: 0,
        swap: 0,
        netProfit: 46.48,
        comment: buildBotOrderComment(sig1, 'vps'),
        state: 'open',
      },
      {
        ticket: 5696285481,
        positionTicket: 5696285481,
        orderTicket: 5696285000,
        dealTicket: 5696285499,
        symbol: 'XAUUSDm',
        type: 'BUY',
        lots: 0.1,
        openPrice: 3591.46,
        closePrice: 3591.692,
        currentPrice: 3591.692,
        openTime: '2026-12-28T22:05:00Z',
        closeTime: '',
        stopLoss: 3585.0,
        takeProfit: 3624.75,
        profit: 2.32,
        commission: 0,
        swap: 0,
        netProfit: 2.32,
        comment: '', // broker stripped/altered comment!
        state: 'open',
      },
    ];

    const reconA = reconcileBrokerPositions({
      openTrades: mtOpenTestA,
      records: [rec1, rec2],
      signals: [sig1, sig2],
      liveQuotes: { XAUUSDm: { bid: 3591.692, ask: 3591.95 } },
      accountId,
      broker,
      platform,
      wsConnected: true,
      mtConnected: true,
      vpsConnected: true,
      syncAtMs: Date.now(),
    });

    assert.equal(reconA.categories.brokerTotalCount, 2, 'Test A: Total MT5 must be 2');
    assert.equal(reconA.categories.robotCount, 2, 'Test A: Robot MasterFX must be 2');
    assert.equal(reconA.categories.manualCount, 0, 'Test A: Manual must be 0');
    assert.equal(reconA.perStrategyCounts.bbma?.total, 2, 'Test A: BBMA subset must be 2');
    assert.equal(reconA.diagnostics.duplicateCount, 0, 'Test A: Zero duplicates');

    const basketInputsA = buildBasketInputsFromReconciledPositions(reconA.positions, {
      indicatorKey: 'bbma',
    });
    const basketEvalA = evaluateBasketTakeProfit({
      mode: 'pips',
      target: 50,
      trades: basketInputsA,
      accountBalance: 1311.67,
      currency: 'USD',
    });
    assert.equal(basketEvalA.orderCount, 2, 'Test A: Auto Basket TP must count 2 robot positions');
    assert.equal(basketEvalA.buyCount, 2, 'Test A: Auto Basket TP must show 2 BUY');
    assert.equal(basketEvalA.sellCount, 0, 'Test A: Auto Basket TP must show 0 SELL');
    assert.ok(basketEvalA.totalPips > 40, `Test A: Expected > +40 pips combined, got ${basketEvalA.totalPips}`);
    console.log('[PASS] Test A: 2 robot BUY positions (including empty comment + ticket transition) reconciled across UI/Basket/VPS');

    // =========================================================================
    // TEST B: Posisi Robot (2) + Posisi Manual (1)
    // =========================================================================
    const manualTrade: JournalTrade = {
      ticket: 5696999001,
      positionTicket: 5696999001,
      symbol: 'XAUUSDm',
      type: 'SELL',
      lots: 0.2,
      openPrice: 3592.0,
      closePrice: 3591.95,
      currentPrice: 3591.95,
      openTime: '2026-12-28T22:08:00Z',
      closeTime: '',
      profit: 1.0,
      commission: 0,
      swap: 0,
      netProfit: 1.0,
      comment: 'MFXMAN|XAUUSDm',
      state: 'open',
    };
    const reconB = reconcileBrokerPositions({
      openTrades: [...mtOpenTestA, manualTrade],
      records: [rec1, rec2],
      signals: [sig1, sig2],
      liveQuotes: { XAUUSDm: { bid: 3591.692, ask: 3591.95 } },
      accountId,
      broker,
      platform,
      wsConnected: true,
      mtConnected: true,
      vpsConnected: true,
      syncAtMs: Date.now(),
    });
    assert.equal(reconB.categories.brokerTotalCount, 3, 'Test B: Total MT5 must be 3');
    assert.equal(reconB.categories.robotCount, 2, 'Test B: Robot MasterFX must be 2');
    assert.equal(reconB.categories.manualCount, 1, 'Test B: Manual must be 1');
    assert.equal(
      Object.values(reconB.perStrategyCounts).reduce((a, b) => a + (b?.total || 0), 0),
      reconB.categories.robotCount,
      'Test B: Strategy counts must be strict subset of robotCount'
    );
    console.log('[PASS] Test B: 2 Robot + 1 Manual separated cleanly (Total 3 = Robot 2 + Manual 1)');

    // =========================================================================
    // TEST C: Multiple Strategi Aktif (BBMA 2 + Grid 1 = Robot 3, no additive error)
    // =========================================================================
    const sigGrid = makeSignal({
      id: 'sig_grid_1',
      primaryIndicator: 'grid',
      indicators: ['grid'],
      timeframeLabel: 'M15',
      timeframeSec: 900,
      entryPrice: 3590.0,
      createdAtSec: 1798494400,
      confirmCandleTime: 1798494400,
    });
    const recGrid = makeRecord({
      signalId: sigGrid.id,
      primaryIndicator: 'grid',
      ticket: 5696888111,
      positionTicket: 5696888111,
      entryPrice: 3590.0,
      comment: buildBotOrderComment(sigGrid, 'vps'),
    });
    const gridTrade: JournalTrade = {
      ticket: 5696888111,
      positionTicket: 5696888111,
      symbol: 'XAUUSDm',
      type: 'BUY',
      lots: 0.05,
      openPrice: 3590.0,
      closePrice: 3591.692,
      currentPrice: 3591.692,
      openTime: '2026-12-28T22:07:00Z',
      closeTime: '',
      profit: 8.46,
      commission: 0,
      swap: 0,
      netProfit: 8.46,
      comment: buildBotOrderComment(sigGrid, 'vps'),
      state: 'open',
    };
    const reconC = reconcileBrokerPositions({
      openTrades: [...mtOpenTestA, gridTrade],
      records: [rec1, rec2, recGrid],
      signals: [sig1, sig2, sigGrid],
      accountId,
      broker,
      platform,
      wsConnected: true,
      mtConnected: true,
      vpsConnected: true,
      syncAtMs: Date.now(),
    });
    assert.equal(reconC.categories.brokerTotalCount, 3, 'Test C: Total MT5 must be 3');
    assert.equal(reconC.categories.robotCount, 3, 'Test C: Robot MasterFX must be 3');
    assert.equal(reconC.perStrategyCounts.bbma?.total, 2, 'Test C: BBMA subset must be 2');
    assert.equal(reconC.perStrategyCounts.grid?.total, 1, 'Test C: Grid subset must be 1');
    assert.equal(
      (reconC.perStrategyCounts.bbma?.total || 0) + (reconC.perStrategyCounts.grid?.total || 0),
      reconC.categories.robotCount,
      'Test C: Strategy subset sum equals Robot total'
    );
    console.log('[PASS] Test C: Multi-strategy positions (BBMA 2 + Grid 1) sum strictly within Robot = 3');

    // =========================================================================
    // TEST D: Penutupan Manual dari MT5 -> Hapus dari Aktif, Simpan Riwayat DB
    // =========================================================================
    const openOnlyPositionsA = reconA.positions.filter((p) => p.positionStatus === 'open');
    storage.upsertReconciledPositions(uid, accountId, platform, openOnlyPositionsA, Date.now());
    assert.equal(
      storage.getReconciledPositions(uid, { accountId, platform, status: 'open' }).length,
      2,
      'Test D: DB starts with 2 open reconciled positions'
    );

    // Position 2 closed manually on MT5 -> only position 1 remains open
    const reconDAfterClose = reconcileBrokerPositions({
      openTrades: [mtOpenTestA[0]],
      records: [rec1, rec2],
      persistedPositions: storage.getReconciledPositions(uid, { accountId, platform, status: 'all' }),
      signals: [sig1, sig2],
      accountId,
      broker,
      platform,
      wsConnected: true,
      mtConnected: true,
      vpsConnected: true,
      syncAtMs: Date.now() + 1000,
    });
    assert.equal(reconDAfterClose.categories.robotCount, 1, 'Test D: Active robot count drops to 1');
    assert.ok(
      reconDAfterClose.staleRecordSignalIds.includes(sig2.id),
      'Test D: Stale closed record identified'
    );

    const openAfterClose = reconDAfterClose.positions.filter((p) => p.positionStatus === 'open');
    const upsertRes = storage.upsertReconciledPositions(
      uid,
      accountId,
      platform,
      openAfterClose,
      Date.now() + 1000
    );
    assert.equal(upsertRes.closedCount, 1, 'Test D: Storage marks 1 missing position closed');
    assert.equal(
      storage.getReconciledPositions(uid, { accountId, platform, status: 'open' }).length,
      1,
      'Test D: Only 1 open position remains in DB'
    );
    assert.equal(
      storage.getReconciledPositions(uid, { accountId, platform, status: 'closed' }).length,
      1,
      'Test D: Closed transaction history preserved in DB'
    );
    console.log('[PASS] Test D: Manual MT5 close detected, removed from active list, history preserved in SQLite');

    // =========================================================================
    // TEST E: VPS Terputus & Tersambung Kembali + Distributed Lock + No Duplicate
    // =========================================================================
    const lockVps = storage.acquireExecutionLock({
      accountId,
      platform,
      scope: 'auto_protection',
      ownerKind: 'vps',
      ownerId: `vps:${uid}`,
      ttlMs: 30_000,
      reconciledAfterReconnect: false,
      forceTakeover: true,
    });
    assert.equal(lockVps.acquired, true, 'Test E: VPS acquires lock');
    // Browser attempt while VPS holds active lock must be rejected!
    const lockBrowserWhileVps = storage.acquireExecutionLock({
      accountId,
      platform,
      scope: 'auto_protection',
      ownerKind: 'browser',
      ownerId: 'browser:tab1',
      ttlMs: 30_000,
      forceTakeover: false,
    });
    assert.equal(
      lockBrowserWhileVps.acquired,
      false,
      'Test E: Browser cannot steal active VPS lock silently'
    );

    // Build real VpsAutoTradeEngine with mocked MT5 broker endpoint to verify reconnect reconciliation & Basket TP closure!
    let mockOpenTrades: any[] = [
      {
        ticket: 7001,
        positionTicket: 7001,
        symbol: 'XAUUSDm',
        type: 'BUY',
        lots: 0.1,
        openPrice: 3580.0,
        stopLoss: 3570.0,
        takeProfit: 3630.0,
        profit: 40.0,
        netProfit: 40.0,
        comment: buildBotOrderComment(sig1, 'vps'),
        openTime: '2026-12-28T22:00:00Z',
      },
      {
        ticket: 7002,
        positionTicket: 7002,
        orderTicket: 6999,
        symbol: 'XAUUSDm',
        type: 'BUY',
        lots: 0.1,
        openPrice: 3582.0,
        stopLoss: 3570.0,
        takeProfit: 3630.0,
        profit: 20.0,
        netProfit: 20.0,
        comment: '', // no comment, relies on ticket mapping / record
        openTime: '2026-12-28T22:02:00Z',
      },
      {
        ticket: 7999,
        positionTicket: 7999,
        symbol: 'XAUUSDm',
        type: 'BUY',
        lots: 0.5,
        openPrice: 3580.0,
        profit: 200.0,
        netProfit: 200.0,
        comment: 'MFXMAN|XAUUSDm',
        openTime: '2026-12-28T22:03:00Z',
      },
    ];
    const closeCalls: string[] = [];
    let liveCallCount = 0;

    const mockJournalCall = async (pathname: string, _method: 'GET' | 'POST', body?: any) => {
      if (pathname.startsWith('/api/journal/live')) {
        liveCallCount += 1;
        return {
          success: true,
          openTradesOk: true,
          tradingAccessVerified: true,
          isInvestor: false,
          summary: { balance: 1500, equity: 1760, currency: 'USD', leverage: 2000, freeMargin: 1600 },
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
        return {
          success: true,
          quotes: [{ symbol: 'XAUUSDm', bid: 3584.0, ask: 3584.2 }],
        };
      }
      if (pathname.startsWith('/api/journal/orders')) {
        return { success: true, trades: [] };
      }
      if (pathname.startsWith('/api/journal/order/close')) {
        const ticket = String(body?.ticket || '');
        closeCalls.push(ticket);
        mockOpenTrades = mockOpenTrades.filter((t) => String(t.ticket) !== ticket);
        return { success: true, ticket };
      }
      return { success: true };
    };

    const userCfg = structuredClone(DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS);
    userCfg.bbma.enabled = true;
    userCfg.bbma.botRules = {
      ...userCfg.bbma.botRules!,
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
      indicatorConfig: userCfg,
      mtCredentials: {
        platform: 'mt5',
        accountNumber: accountId,
        password: 'dummy-test-password',
        brokerName: broker,
        serverName: 'Exness-MT5Trial6',
        host: 'Exness-MT5Trial6',
        port: 443,
      },
      records: [
        makeRecord({ signalId: sig1.id, ticket: 7001, positionTicket: 7001, comment: buildBotOrderComment(sig1, 'vps') }),
        makeRecord({ signalId: sig2.id, ticket: 6999, orderTicket: 6999, comment: '' }),
      ],
    }));
    storage.upsertUserSignal(uid, 'broker', sig1);
    storage.upsertUserSignal(uid, 'broker', sig2);

    engine = new VpsAutoTradeEngine(storage, marketData, { journalCaller: mockJournalCall });
    // Simulate VPS reconnect: adopt session -> reconciledAfterReconnect starts false!
    engine.adoptExternalSession(uid, 'sess-reconnect-1', {
      accountNumber: accountId,
      platform: 'mt5',
      serverName: 'Exness-MT5Trial6',
      brokerName: broker,
    });
    const rtBefore = engine.getRuntime(uid);
    assert.equal(
      rtBefore.reconciledAfterReconnect,
      false,
      'Test E: Reconnect must start with reconciledAfterReconnect = false'
    );

    // Before reconnect reconciliation completes, tick protection must NOT run!
    await engine.syncOpenTradesOnTick(uid);
    assert.equal(closeCalls.length, 0, 'Test E: Zero protection execution before post-reconnect reconciliation');

    // Run reconnect verification & reconciliation
    await engine.ensureMtSessionConnected(uid, { bypassBackoff: true, forceVerify: true });
    const rtAfter = engine.getRuntime(uid);
    assert.equal(
      rtAfter.reconciledAfterReconnect,
      true,
      'Test E: Reconnect must set reconciledAfterReconnect = true after full MT5 sync'
    );
    assert.ok(liveCallCount >= 1, 'Test E: /api/journal/live queried during reconnect reconciliation');
    assert.equal(
      rtAfter.lastReconciliation?.categories.robotCount,
      2,
      'Test E: Engine recognizes both robot trades after reconnect'
    );
    assert.equal(
      rtAfter.lastReconciliation?.categories.manualCount,
      1,
      'Test E: Engine keeps manual trade separate after reconnect'
    );
    console.log('[PASS] Test E: VPS disconnect/reconnect enforces distributed lock & mandatory pre-protection reconciliation');

    // =========================================================================
    // TEST F: Mixed-Lot Normalization + Auto Basket TP Closes ONLY Robot + Verified + Idempotent
    // =========================================================================
    // Mixed-lot normalization unit check:
    // Trade 1: 0.10 lot, +40 pips; Trade 2: 0.30 lot, 0 pips
    // Unweighted raw sum = +40 pips, weightedAvgPips = +10.0 pips, volume-normalized totalPips = +20.0 pips (< 30 target!)
    const mixedEval = evaluateBasketTakeProfit({
      mode: 'pips',
      target: 30,
      trades: [
        { ticket: 'm1', symbol: 'XAUUSDm', side: 'BUY', openPrice: 3580.0, currentClosePrice: 3584.0, lots: 0.1, pipSize: 0.1, decimals: 3 },
        { ticket: 'm2', symbol: 'XAUUSDm', side: 'BUY', openPrice: 3584.0, currentClosePrice: 3584.0, lots: 0.3, pipSize: 0.1, decimals: 3 },
      ],
      accountBalance: 1500,
      currency: 'USD',
    });
    assert.equal(mixedEval.hasMixedLots, true, 'Test F: Detects mixed lots');
    assert.ok(
      Math.abs(mixedEval.weightedAvgPips - 10) < 0.2,
      `Test F: Volume-weighted avg pips must be ~10.0, got ${mixedEval.weightedAvgPips}`
    );
    assert.ok(
      Math.abs(mixedEval.totalPips - 20) < 0.2 && mixedEval.totalPips < mixedEval.rawTotalPips,
      `Test F: Volume-normalized basket pips must be ~20.0 (< raw ${mixedEval.rawTotalPips}), got ${mixedEval.totalPips}`
    );
    assert.equal(mixedEval.reached, false, 'Test F: Must NOT trigger premature target on unweighted pip sum');

    // Now test live engine Auto Basket TP hit on 7001 (+40p) + 7002 (+20p) = +60p >= 50p!
    engine.start(); // enable started flag so syncOpenTradesOnTick runs
    await engine.syncOpenTradesOnTick(uid);

    assert.deepEqual(
      closeCalls.sort(),
      ['7001', '7002'],
      'Test F: Auto Basket TP must close ONLY robot tickets 7001 & 7002, never manual 7999'
    );
    assert.equal(mockOpenTrades.length, 1, 'Test F: Manual trade 7999 remains open on MT5');
    assert.equal(String(mockOpenTrades[0].ticket), '7999', 'Test F: Remaining MT5 trade is manual 7999');

    const protHistory = storage.getProtectionExecutions(accountId);
    assert.equal(protHistory.length, 1, 'Test F: Protection execution history persisted');
    assert.equal(
      protHistory[0].status,
      'verified_closed',
      'Test F: Broker /OpenedOrders confirmed closure before marking verified_closed'
    );

    // Calling tick again must NEVER produce duplicate close calls (idempotency + verified closed)
    await engine.syncOpenTradesOnTick(uid);
    assert.equal(closeCalls.length, 2, 'Test F: Zero duplicate close execution on subsequent ticks');
    console.log('[PASS] Test F: Volume-normalized Auto Basket TP closes ONLY robot positions, verifies MT5, logs history, prevents duplicate close');

    // =========================================================================
    // TEST G: WebSocket Terputus -> Deteksi Status + Tidak False Freshness + Resync on Reconnect
    // =========================================================================
    const reconWsDown = reconcileBrokerPositions({
      openTrades: mtOpenTestA,
      records: [rec1, rec2],
      ticketMappings: reconA.ticketAliases,
      signals: [sig1, sig2],
      accountId,
      broker,
      platform,
      wsConnected: false,
      mtConnected: true,
      vpsConnected: true,
      syncAtMs: Date.now(),
    });
    assert.equal(
      reconWsDown.diagnostics.wsConnected,
      false,
      'Test G: Diagnostics detects disconnected WebSocket'
    );
    assert.ok(
      reconWsDown.diagnostics.discrepancyReasons.some((r) => /WebSocket/i.test(r)),
      'Test G: Discrepancy warning alerts about WebSocket disconnect instead of stale false freshness'
    );

    const reconWsRestored = reconcileBrokerPositions({
      openTrades: mtOpenTestA,
      records: [rec1, rec2],
      ticketMappings: reconA.ticketAliases,
      signals: [sig1, sig2],
      accountId,
      broker,
      platform,
      wsConnected: true,
      mtConnected: true,
      vpsConnected: true,
      syncAtMs: Date.now() + 500,
    });
    assert.equal(
      reconWsRestored.diagnostics.wsConnected,
      true,
      'Test G: Diagnostics updates to connected after WebSocket resync'
    );
    assert.equal(
      reconWsRestored.diagnostics.discrepancyReasons.length,
      0,
      'Test G: Zero discrepancy warnings after clean WS reconnect resync'
    );
    console.log('[PASS] Test G: WebSocket disconnect detected cleanly and cleared upon reconnect resync');

    console.log('\nALL MANDATORY TESTS (A, B, C, D, E, F, G) PASSED!');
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

runAllTests().catch((err) => {
  console.error('TEST SUITE FAILED:', err);
  process.exit(1);
});
