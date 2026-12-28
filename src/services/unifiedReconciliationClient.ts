import { useEffect, useState } from 'react';
import {
  AutoSignalItem,
  ExecutionAuthorityState,
  JournalTrade,
  MetaTraderPlatform,
  MtAutoTradeRecord,
  ReconciledPosition,
  SyncDiagnostics,
  TicketMappingRecord,
  UnifiedReconciliationSnapshot,
  VpsConnectionDiagnostics,
  VpsConnectionTierState,
  VpsSubsystemStatuses,
} from '../types';
import { autoSignalService } from './autoSignalService';
import { journalService } from './journalService';
import { mtAutoTradeService } from './mtAutoTradeService';
import { reconcileBrokerPositions } from './unifiedTradeReconciliation';
import { vpsAutoTradeService } from './vpsAutoTradeService';
import { vpsStreamService } from './vpsStreamService';

function mergeClientAndVpsRecords(
  localRecords: MtAutoTradeRecord[],
  vpsRecords?: MtAutoTradeRecord[]
): MtAutoTradeRecord[] {
  const byKey = new Map<string, MtAutoTradeRecord>();
  const makeKey = (r: MtAutoTradeRecord) =>
    `${String(r.accountNumber || '').trim()}::${String(r.signalId || r.ticket || r.createdAtMs)}`;

  for (const r of vpsRecords || []) {
    if (!r) continue;
    byKey.set(makeKey(r), r);
  }
  for (const r of localRecords) {
    if (!r) continue;
    const key = makeKey(r);
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, r);
      continue;
    }
    // Prefer whichever record has richer ticket identity or more recent status
    const existingRank = existing.status === 'closed' ? 3 : existing.status === 'ordered' ? 2 : 1;
    const nextRank = r.status === 'closed' ? 3 : r.status === 'ordered' ? 2 : 1;
    const merged: MtAutoTradeRecord =
      nextRank >= existingRank
        ? {
            ...existing,
            ...r,
            positionTicket: r.positionTicket ?? existing.positionTicket,
            orderTicket: r.orderTicket ?? existing.orderTicket,
            dealTicket: r.dealTicket ?? existing.dealTicket,
            ticket: r.ticket ?? existing.ticket,
          }
        : {
            ...r,
            ...existing,
            positionTicket: existing.positionTicket ?? r.positionTicket,
            orderTicket: existing.orderTicket ?? r.orderTicket,
            dealTicket: existing.dealTicket ?? r.dealTicket,
            ticket: existing.ticket ?? r.ticket,
          };
    byKey.set(key, merged);
  }
  return Array.from(byKey.values());
}

export function getUnifiedReconciliationSnapshot(): UnifiedReconciliationSnapshot {
  const session = journalService.getSession();
  const mtSnap = mtAutoTradeService.getSnapshot();
  const vpsSnap = vpsAutoTradeService.getSnapshot();
  const signalsSnap = autoSignalService.getSnapshot();
  const vpsStatus = vpsSnap.status;
  const authority = vpsAutoTradeService.getExecutionAuthorityState();
  const wsConnected = vpsStreamService.isConnected();

  const sessionAcc = String(session?.accountNumber || '').trim();
  const vpsAcc = String(vpsStatus?.mtAccountNumber || '').trim();
  const activeAccountId = sessionAcc || vpsAcc || 'default';
  const activePlatform: MetaTraderPlatform =
    session?.platform || (vpsStatus?.mtPlatform === 'mt4' ? 'mt4' : 'mt5');
  const activeBroker =
    session?.brokerName ||
    session?.companyName ||
    vpsStatus?.mtServerName ||
    '';

  const hasBrowserVerifiedTrades = Boolean(
    session && journalService.hasVerifiedOpenTrades(session.accountNumber)
  );
  const browserOpenTrades = hasBrowserVerifiedTrades
    ? journalService.getLatestOpenTrades()
    : [];
  const vpsRecon = vpsStatus?.reconciliation;

  // If browser doesn't have an active verified MT session yet, mirror open positions from VPS reconciliation
  const effectiveOpenTrades: JournalTrade[] = hasBrowserVerifiedTrades
    ? browserOpenTrades
    : vpsRecon && vpsStatus?.mtConnected
      ? vpsRecon.positions
          .filter((p) => p.positionStatus === 'open')
          .map((p) => ({
            ticket: p.positionTicket,
            positionTicket: p.positionTicket,
            orderTicket: p.orderTicket,
            dealTicket: p.dealTicket,
            symbol: p.symbol,
            type: p.direction,
            lots: p.lot,
            openPrice: p.entryPrice,
            closePrice: p.currentPrice,
            currentPrice: p.currentPrice,
            openTime: p.openTime || '',
            closeTime: '',
            stopLoss: p.sl,
            takeProfit: p.tp,
            profit: p.floatingProfit,
            commission: p.commission,
            swap: p.swap,
            netProfit: p.netProfit,
            comment: p.comment,
            state: 'open',
            broker: p.broker || activeBroker,
            platform: p.platform || activePlatform,
            accountNumber: p.accountId || activeAccountId,
          }))
      : [];

  const mergedRecords = mergeClientAndVpsRecords(
    mtSnap.records,
    vpsStatus?.records
  );
  const persistedPositions: ReconciledPosition[] = vpsRecon?.positions || [];
  const ticketMappings: TicketMappingRecord[] = vpsRecon?.ticketAliases || [];

  const liveQuotesRaw = journalService.getLiveQuotes();
  const liveQuotes: Record<string, { bid?: number; ask?: number; last?: number }> = {};
  for (const [sym, q] of Object.entries(liveQuotesRaw)) {
    if (q) {
      liveQuotes[sym] = { bid: q.bid, ask: q.ask, last: q.last };
    }
  }

  const signalsList: AutoSignalItem[] = signalsSnap.signals;
  const quoteStatus = journalService.getQuoteStreamStatus();
  const effectiveWsConnected =
    wsConnected || (hasBrowserVerifiedTrades && quoteStatus === 'connected');

  const connectionDiagnostics = vpsStreamService.getDiagnosticsSnapshot();
  const subsystems = vpsAutoTradeService.getSubsystemsSnapshot();
  const snapshot = reconcileBrokerPositions({
    openTrades: effectiveOpenTrades,
    records: mergedRecords,
    persistedPositions,
    ticketMappings,
    signals: signalsList,
    liveQuotes,
    accountId: activeAccountId,
    broker: activeBroker,
    platform: activePlatform,
    authority,
    wsConnected: effectiveWsConnected,
    wsLastMessageAtMs: vpsStreamService.getLastInboundAtMs(),
    connectionState: connectionDiagnostics.state,
    subsystems,
    connectionDiagnostics,
    mtConnected: Boolean(session || vpsStatus?.mtConnected),
    vpsConnected: Boolean(
      (vpsSnap.profile || vpsStatus?.vpsProcessRunning) &&
        vpsAutoTradeService.isVpsReachableAndLive()
    ),
    syncAtMs: Math.max(
      vpsRecon?.lastSyncAtMs || 0,
      hasBrowserVerifiedTrades ? Date.now() : 0
    ) || Date.now(),
  });

  return snapshot;
}

export interface UnifiedTradingStateView {
  reconciliation: UnifiedReconciliationSnapshot;
  authority: ExecutionAuthorityState;
  diagnostics: SyncDiagnostics;
  vpsSnapshot: ReturnType<typeof vpsAutoTradeService.getSnapshot>;
  vpsWsConnected: boolean;
  vpsConnectionState: VpsConnectionTierState;
  subsystems: VpsSubsystemStatuses;
  connectionDiagnostics: VpsConnectionDiagnostics;
  quoteStreamStatus: ReturnType<typeof journalService.getQuoteStreamStatus>;
}

function buildUnifiedTradingStateView(): UnifiedTradingStateView {
  const reconciliation = getUnifiedReconciliationSnapshot();
  const authority = vpsAutoTradeService.getExecutionAuthorityState();
  const vpsSnapshot = vpsAutoTradeService.getSnapshot();
  const connectionDiagnostics = vpsStreamService.getDiagnosticsSnapshot();
  const subsystems = vpsAutoTradeService.getSubsystemsSnapshot();
  return {
    reconciliation,
    authority,
    diagnostics: reconciliation.diagnostics,
    vpsSnapshot,
    vpsWsConnected: vpsStreamService.isConnected(),
    vpsConnectionState: connectionDiagnostics.state,
    subsystems,
    connectionDiagnostics,
    quoteStreamStatus: journalService.getQuoteStreamStatus(),
  };
}

export function useUnifiedTradingState(): UnifiedTradingStateView {
  const [state, setState] = useState<UnifiedTradingStateView>(() =>
    buildUnifiedTradingStateView()
  );

  useEffect(() => {
    let rafId: number | null = null;
    const scheduleRefresh = () => {
      if (rafId !== null) return;
      rafId = window.setTimeout(() => {
        rafId = null;
        setState(buildUnifiedTradingStateView());
      }, 60);
    };

    const unsubJournalState = journalService.subscribeState(scheduleRefresh);
    const unsubJournalLive = journalService.onLiveStream(scheduleRefresh);
    const unsubJournalQuote = journalService.onQuoteTick(scheduleRefresh);
    const unsubSignals = autoSignalService.subscribe(scheduleRefresh);
    const unsubMt = mtAutoTradeService.subscribe(scheduleRefresh);
    const unsubVps = vpsAutoTradeService.subscribe(scheduleRefresh);
    const unsubVpsWs = vpsStreamService.onConnectionChange(scheduleRefresh);
    const unsubVpsDiag = vpsStreamService.onDiagnosticsChange(scheduleRefresh);

    scheduleRefresh();

    return () => {
      if (rafId !== null) window.clearTimeout(rafId);
      unsubJournalState();
      unsubJournalLive();
      unsubJournalQuote();
      unsubSignals();
      unsubMt();
      unsubVps();
      unsubVpsWs();
      unsubVpsDiag();
    };
  }, []);

  return state;
}
