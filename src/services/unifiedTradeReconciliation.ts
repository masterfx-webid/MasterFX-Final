import { resolveCanonicalSymbolCode } from '../constants/symbols';
import {
  AutoSignalIndicatorKey,
  AutoSignalItem,
  ExecutionAuthorityState,
  JournalTrade,
  MetaTraderPlatform,
  MtAutoTradeRecord,
  PositionOwnershipSource,
  PositionOwnershipType,
  ReconciledPosition,
  SyncDiagnostics,
  TicketMappingRecord,
  UnifiedReconciliationSnapshot,
  VpsConnectionDiagnostics,
  VpsConnectionTierState,
  VpsOrderIntent,
  VpsSubsystemStatuses,
} from '../types';
import {
  isBrokerAutoCloseCommentOnly,
  isManualOrderComment,
  matchesBotOrderComment,
  parseBotOrderComment,
  parseTradeTimeSec,
} from './botOrderMatcher';

export interface UnifiedReconciliationInput {
  accountId: string;
  broker?: string;
  platform: MetaTraderPlatform;
  openTrades: JournalTrade[];
  records: MtAutoTradeRecord[];
  orderIntents?: VpsOrderIntent[];
  signals?: AutoSignalItem[];
  persistedPositions?: ReconciledPosition[];
  ticketMappings?: TicketMappingRecord[];
  liveQuotes?: Record<string, { bid?: number; ask?: number; last?: number }>;
  authority?: ExecutionAuthorityState;
  wsConnected?: boolean;
  wsLastMessageAtMs?: number | null;
  connectionState?: VpsConnectionTierState;
  subsystems?: VpsSubsystemStatuses;
  connectionDiagnostics?: VpsConnectionDiagnostics | null;
  mtConnected?: boolean;
  vpsConnected?: boolean;
  syncAtMs?: number;
  version?: number;
}

function normalizeTicketStr(val: string | number | undefined | null): string {
  const s = String(val ?? '').trim();
  if (!s || s === '0' || s === 'undefined' || s === 'null') return '';
  return s;
}

function normalizeTradeSymbolKey(raw: string | undefined | null): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  return resolveCanonicalSymbolCode(s).toUpperCase();
}

function areTradeSymbolsEquivalent(a: string | undefined | null, b: string | undefined | null): boolean {
  const rawA = String(a || '').trim().toUpperCase();
  const rawB = String(b || '').trim().toUpperCase();
  if (!rawA || !rawB) return false;
  if (rawA === rawB) return true;
  return normalizeTradeSymbolKey(rawA) === normalizeTradeSymbolKey(rawB);
}

function isCommentExplicitManualOrNonBot(comment: string | undefined | null): 'manual' | 'unknown_ea' | 'empty' {
  const raw = String(comment || '').trim();
  if (!raw) return 'empty';
  if (isManualOrderComment(raw)) return 'manual';
  if (/^(?:manual|webtrader|mobile|android|ios|desktop)\b/i.test(raw)) return 'manual';
  if (isBrokerAutoCloseCommentOnly(raw)) return 'empty';
  return 'unknown_ea';
}

function resolveCurrentPriceForTrade(
  trade: JournalTrade,
  direction: 'BUY' | 'SELL',
  liveQuotes?: Record<string, { bid?: number; ask?: number; last?: number }>
): number {
  const direct =
    typeof trade.currentPrice === 'number' && Number.isFinite(trade.currentPrice) && trade.currentPrice > 0
      ? trade.currentPrice
      : 0;
  if (direct > 0) return direct;

  if (liveQuotes) {
    const q =
      liveQuotes[trade.symbol] ||
      Object.entries(liveQuotes).find(([sym]) => areTradeSymbolsEquivalent(sym, trade.symbol))?.[1];
    if (q) {
      const qPx = direction === 'BUY' ? q.bid || q.last || q.ask || 0 : q.ask || q.last || q.bid || 0;
      if (typeof qPx === 'number' && Number.isFinite(qPx) && qPx > 0) {
        return qPx;
      }
    }
  }

  const closeFallback =
    typeof trade.closePrice === 'number' && Number.isFinite(trade.closePrice) && trade.closePrice > 0
      ? trade.closePrice
      : 0;
  return closeFallback > 0 ? closeFallback : Number(trade.openPrice || 0);
}

function resolveTradePrimaryTickets(trade: JournalTrade): {
  positionTicket: string;
  orderTicket?: string;
  dealTicket?: string;
  allTickets: string[];
} {
  const positionTicket = normalizeTicketStr(trade.positionTicket) || normalizeTicketStr(trade.ticket);
  const orderTicket = normalizeTicketStr(trade.orderTicket) || undefined;
  const dealTicket = normalizeTicketStr(trade.dealTicket) || undefined;
  const all = Array.from(
    new Set(
      [positionTicket, normalizeTicketStr(trade.ticket), orderTicket, dealTicket].filter(Boolean)
    )
  );
  return {
    positionTicket: positionTicket || normalizeTicketStr(trade.ticket) || 'unknown',
    orderTicket,
    dealTicket,
    allTickets: all,
  };
}

function isRecordScopedTo(
  rec: Pick<MtAutoTradeRecord, 'accountNumber' | 'platform'>,
  accountId: string,
  platform: MetaTraderPlatform
): boolean {
  const rAcc = String(rec.accountNumber || '').trim();
  if (accountId && rAcc && rAcc !== accountId) return false;
  const rPlat = String(rec.platform || '').trim().toLowerCase();
  if (platform && rPlat && rPlat !== platform) return false;
  return true;
}

export function reconcileBrokerPositions(
  input: UnifiedReconciliationInput
): UnifiedReconciliationSnapshot {
  const syncAtMs = input.syncAtMs ?? Date.now();
  const accountId = String(input.accountId || '').trim();
  const platform: MetaTraderPlatform = input.platform === 'mt4' ? 'mt4' : 'mt5';
  const broker = String(input.broker || '').trim();
  const rawOpenTrades = Array.isArray(input.openTrades) ? input.openTrades : [];
  const signals = Array.isArray(input.signals) ? input.signals : [];
  const records = (Array.isArray(input.records) ? input.records : []).filter((r) =>
    isRecordScopedTo(r, accountId, platform)
  );
  const orderIntents = Array.isArray(input.orderIntents) ? input.orderIntents : [];
  const persistedPositions = (Array.isArray(input.persistedPositions) ? input.persistedPositions : []).filter(
    (p) => (!accountId || !p.accountId || p.accountId === accountId) && p.platform === platform
  );
  const ticketMappings = (Array.isArray(input.ticketMappings) ? input.ticketMappings : []).filter(
    (m) => (!accountId || !m.accountId || m.accountId === accountId) && m.platform === platform
  );

  const signalsById = new Map<string, AutoSignalItem>();
  for (const sig of signals) {
    if (sig?.id) signalsById.set(sig.id, sig);
  }

  // Index mappings by both orderTicket and positionTicket
  const mappingByAnyTicket = new Map<string, TicketMappingRecord>();
  for (const m of ticketMappings) {
    const pT = normalizeTicketStr(m.positionTicket);
    const oT = normalizeTicketStr(m.orderTicket);
    if (pT && !mappingByAnyTicket.has(pT)) mappingByAnyTicket.set(pT, m);
    if (oT && !mappingByAnyTicket.has(oT)) mappingByAnyTicket.set(oT, m);
  }

  const persistedByPosTicket = new Map<string, ReconciledPosition>();
  for (const p of persistedPositions) {
    const pT = normalizeTicketStr(p.positionTicket || p.ticket);
    if (pT && !persistedByPosTicket.has(pT)) {
      persistedByPosTicket.set(pT, p);
    }
  }

  // 1. Deduplicate broker open positions strictly by canonical positionTicket
  const dedupedOpen = new Map<
    string,
    {
      trade: JournalTrade;
      tickets: ReturnType<typeof resolveTradePrimaryTickets>;
      duplicateTickets: string[];
    }
  >();
  let duplicateCount = 0;

  for (const trade of rawOpenTrades) {
    const sideRaw = String(trade.type || '').trim().toUpperCase();
    if (sideRaw !== 'BUY' && sideRaw !== 'SELL') continue;
    const tickets = resolveTradePrimaryTickets(trade);
    if (!tickets.positionTicket || tickets.positionTicket === 'unknown') continue;

    const existing = dedupedOpen.get(tickets.positionTicket);
    if (existing) {
      duplicateCount += 1;
      existing.duplicateTickets.push(tickets.positionTicket);
      // Prefer the entry with richer ticket/comment/profit info
      const prevScore =
        (existing.trade.comment ? 2 : 0) +
        (existing.trade.orderTicket ? 1 : 0) +
        (existing.trade.currentPrice ? 1 : 0);
      const nextScore =
        (trade.comment ? 2 : 0) + (trade.orderTicket ? 1 : 0) + (trade.currentPrice ? 1 : 0);
      if (nextScore > prevScore) {
        existing.trade = trade;
        existing.tickets = tickets;
      }
      continue;
    }

    dedupedOpen.set(tickets.positionTicket, {
      trade,
      tickets,
      duplicateTickets: [],
    });
  }

  // Track which DB records / intents have already been claimed so 1 record never claims 2 separate positions accidentally
  const claimedSignalIds = new Set<string>();
  const claimedRecordTickets = new Set<string>();
  const generatedAliases: TicketMappingRecord[] = [];
  const positions: ReconciledPosition[] = [];
  let unsyncedCount = 0;
  let newlyRecoveredAliasCount = 0;

  const findRecordByTickets = (ticketList: string[]): { rec: MtAutoTradeRecord | null; byAlias: boolean } => {
    const expanded = new Set<string>(ticketList);
    let byAlias = false;
    for (const t of ticketList) {
      const m = mappingByAnyTicket.get(t);
      if (m) {
        if (m.positionTicket) expanded.add(m.positionTicket);
        if (m.orderTicket) expanded.add(m.orderTicket);
        if (m.dealTicket) expanded.add(m.dealTicket);
        byAlias = true;
      }
    }

    let best: MtAutoTradeRecord | null = null;
    for (const rec of records) {
      const recTickets = [
        normalizeTicketStr(rec.positionTicket),
        normalizeTicketStr(rec.orderTicket),
        normalizeTicketStr(rec.ticket),
        normalizeTicketStr(rec.dealTicket),
      ].filter(Boolean);
      if (recTickets.some((rt) => expanded.has(rt))) {
        if (rec.manual === true || isManualOrderComment(rec.comment)) {
          return { rec, byAlias };
        }
        if (rec.status === 'ordered' || !best) {
          best = rec;
        }
      }
    }
    return { rec: best, byAlias };
  };

  const findIntentByTickets = (ticketList: string[]): VpsOrderIntent | null => {
    const set = new Set(ticketList);
    for (const intent of orderIntents) {
      const t = normalizeTicketStr(intent.ticket);
      if (t && set.has(t)) return intent;
    }
    return null;
  };

  // First pass: deterministic resolution (manual flag, ticket/alias/persisted, DB record, orderIntent, bot comment)
  const unresolvedForHeuristic: Array<{
    trade: JournalTrade;
    tickets: ReturnType<typeof resolveTradePrimaryTickets>;
    duplicateTickets: string[];
  }> = [];

  for (const item of dedupedOpen.values()) {
    const { trade, tickets, duplicateTickets } = item;
    const direction: 'BUY' | 'SELL' =
      String(trade.type || '').trim().toUpperCase() === 'SELL' ? 'SELL' : 'BUY';
    const currentPrice = resolveCurrentPriceForTrade(trade, direction, input.liveQuotes);
    const floatingProfit = Number(trade.profit ?? 0);
    const commission = Number(trade.commission ?? 0);
    const swap = Number(trade.swap ?? 0);
    const netProfit =
      typeof trade.netProfit === 'number' && Number.isFinite(trade.netProfit)
        ? trade.netProfit
        : floatingProfit + commission + swap;

    const { rec: matchedRec, byAlias } = findRecordByTickets(tickets.allTickets);
    const matchedIntent = findIntentByTickets(tickets.allTickets);
    const persisted = persistedByPosTicket.get(tickets.positionTicket);
    const mapping = tickets.allTickets.map((t) => mappingByAnyTicket.get(t)).find(Boolean);

    // Layer 0: Explicit manual precedence
    if (
      isManualOrderComment(trade.comment) ||
      matchedRec?.manual === true ||
      isManualOrderComment(matchedRec?.comment)
    ) {
      positions.push({
        positionTicket: tickets.positionTicket,
        orderTicket: tickets.orderTicket || mapping?.orderTicket,
        dealTicket: tickets.dealTicket || mapping?.dealTicket,
        ticket: tickets.positionTicket,
        accountId,
        broker: String(trade.broker || broker),
        platform,
        symbol: trade.symbol,
        direction,
        lot: Math.abs(Number(trade.lots || 0)),
        entryPrice: Number(trade.openPrice || 0),
        currentPrice,
        sl: Number(trade.stopLoss || 0),
        tp: Number(trade.takeProfit || 0),
        floatingProfit,
        commission,
        swap,
        netProfit,
        positionStatus: 'open',
        ownership: 'manual',
        ownershipSource: 'manual_comment',
        comment: trade.comment || '',
        vpsOwnership: false,
        isDuplicate: duplicateTickets.length > 0,
        ...(duplicateTickets.length > 0 ? { duplicateTickets } : {}),
        openTime: trade.openTime,
        lastSyncAtMs: syncAtMs,
      });
      continue;
    }

    // Layer 1 & 2: Ticket mapping, persisted reconciled position, DB record, orderIntent
    const directComment = String(
      trade.comment || matchedRec?.comment || matchedIntent?.comment || mapping?.comment || persisted?.comment || ''
    ).trim();
    const parsedComment = parseBotOrderComment(directComment);

    const matchedSignalId =
      matchedRec?.signalId ||
      matchedIntent?.signalId ||
      mapping?.signalId ||
      (persisted?.ownership === 'robot' ? persisted.signalId : undefined) ||
      (() => {
        if (!parsedComment) return undefined;
        for (const sig of signals) {
          if (matchesBotOrderComment(directComment, sig) && areTradeSymbolsEquivalent(trade.symbol, sig.symbolCode)) {
            return sig.id;
          }
        }
        return undefined;
      })();

    const matchedSignal = matchedSignalId ? signalsById.get(matchedSignalId) : undefined;
    const resolvedIndicator: AutoSignalIndicatorKey | undefined =
      matchedRec?.primaryIndicator ||
      matchedIntent?.primaryIndicator ||
      matchedSignal?.primaryIndicator ||
      mapping?.indicatorKey ||
      (persisted?.ownership === 'robot' ? persisted.indicatorKey : undefined) ||
      parsedComment?.indicatorKey;

    const isMatchedRobotByIdOrComment = Boolean(
      (matchedRec && matchedRec.status !== 'skipped') ||
        (matchedIntent && matchedIntent.status !== 'failed') ||
        (persisted && persisted.ownership === 'robot') ||
        mapping ||
        parsedComment
    );

    if (isMatchedRobotByIdOrComment && resolvedIndicator) {
      let ownershipSource: PositionOwnershipSource = 'db_record';
      if (persisted && persisted.ownership === 'robot' && !matchedRec) {
        ownershipSource = 'position_ticket';
      } else if (mapping || byAlias) {
        ownershipSource = 'ticket_mapping';
      } else if (matchedRec) {
        ownershipSource =
          tickets.orderTicket &&
          normalizeTicketStr(matchedRec.ticket) === tickets.orderTicket &&
          tickets.positionTicket !== tickets.orderTicket
            ? 'order_ticket_alias'
            : 'db_record';
      } else if (matchedIntent) {
        ownershipSource = 'order_intent';
      } else if (parsedComment) {
        ownershipSource = parsedComment.isStructuredV2 ? 'comment_v2' : 'comment_legacy';
      }

      if (matchedSignalId) claimedSignalIds.add(matchedSignalId);
      for (const tk of tickets.allTickets) claimedRecordTickets.add(tk);

      if (!matchedRec && (parsedComment || matchedIntent)) {
        unsyncedCount += 1;
      }

      const resolvedOrderTicket =
        tickets.orderTicket ||
        normalizeTicketStr(matchedRec?.orderTicket) ||
        normalizeTicketStr(matchedRec?.ticket) ||
        mapping?.orderTicket ||
        undefined;

      if (resolvedOrderTicket && resolvedOrderTicket !== tickets.positionTicket) {
        if (!mapping || mapping.positionTicket !== tickets.positionTicket) {
          newlyRecoveredAliasCount += 1;
        }
        generatedAliases.push({
          accountId,
          platform,
          orderTicket: resolvedOrderTicket,
          positionTicket: tickets.positionTicket,
          dealTicket: tickets.dealTicket,
          signalId: matchedSignalId,
          strategyId: resolvedIndicator,
          indicatorKey: resolvedIndicator,
          comment: directComment,
          updatedAtMs: syncAtMs,
        });
      }

      positions.push({
        positionTicket: tickets.positionTicket,
        orderTicket: resolvedOrderTicket,
        dealTicket: tickets.dealTicket || mapping?.dealTicket,
        ticket: tickets.positionTicket,
        accountId,
        broker: String(trade.broker || broker),
        platform,
        symbol: trade.symbol,
        direction,
        lot: Math.abs(Number(trade.lots || 0)),
        entryPrice: Number(trade.openPrice || 0),
        currentPrice,
        sl: Number(trade.stopLoss || 0),
        tp: Number(trade.takeProfit || 0),
        floatingProfit,
        commission,
        swap,
        netProfit,
        positionStatus: 'open',
        ownership: 'robot',
        ownershipSource,
        strategyId: resolvedIndicator,
        indicatorKey: resolvedIndicator,
        signalId: matchedSignalId,
        comment: directComment,
        vpsOwnership: Boolean(
          matchedRec?.vpsOwnership ??
            matchedIntent ??
            parsedComment?.prefix === 'MFXVPS' ??
            persisted?.vpsOwnership
        ),
        isDuplicate: duplicateTickets.length > 0,
        ...(duplicateTickets.length > 0 ? { duplicateTickets } : {}),
        openTime: trade.openTime,
        lastSyncAtMs: syncAtMs,
      });
      continue;
    }

    // Defer to Layer 4 heuristic fill matching (handles blank or broker-modified comments + ticket transitions!)
    unresolvedForHeuristic.push(item);
  }

  // Layer 4: Heuristic fill match for positions whose comment was stripped/truncated by broker AND whose positionTicket != OrderSend orderTicket
  const candidateUnclaimedRecords = records.filter(
    (r) =>
      !r.manual &&
      !isManualOrderComment(r.comment) &&
      (r.status === 'ordered' || r.status === 'pending') &&
      !claimedSignalIds.has(r.signalId) &&
      !claimedRecordTickets.has(normalizeTicketStr(r.positionTicket)) &&
      !claimedRecordTickets.has(normalizeTicketStr(r.ticket))
  );
  const candidateUnclaimedIntents = orderIntents.filter(
    (i) => i.status === 'sent' && !claimedSignalIds.has(i.signalId)
  );

  for (const item of unresolvedForHeuristic) {
    const { trade, tickets, duplicateTickets } = item;
    const direction: 'BUY' | 'SELL' =
      String(trade.type || '').trim().toUpperCase() === 'SELL' ? 'SELL' : 'BUY';
    const currentPrice = resolveCurrentPriceForTrade(trade, direction, input.liveQuotes);
    const floatingProfit = Number(trade.profit ?? 0);
    const commission = Number(trade.commission ?? 0);
    const swap = Number(trade.swap ?? 0);
    const netProfit =
      typeof trade.netProfit === 'number' && Number.isFinite(trade.netProfit)
        ? trade.netProfit
        : floatingProfit + commission + swap;

    const commentKind = isCommentExplicitManualOrNonBot(trade.comment);
    const tradeLot = Math.abs(Number(trade.lots || 0));
    const tradeEntry = Number(trade.openPrice || 0);
    const parsedOpenTime = parseTradeTimeSec(trade.openTime);

    let heuristicMatchedRec: MtAutoTradeRecord | null = null;
    if (commentKind === 'empty') {
      const matchingRecs = candidateUnclaimedRecords.filter((rec) => {
        if (claimedSignalIds.has(rec.signalId)) return false;
        if (rec.side !== direction) return false;
        if (!areTradeSymbolsEquivalent(trade.symbol, rec.brokerSymbol || rec.symbolCode)) return false;
        if (Math.abs(Number(rec.lots || 0) - tradeLot) > 0.0011) return false;
        if (rec.entryPrice > 0 && tradeEntry > 0) {
          const pctDiff = Math.abs(rec.entryPrice - tradeEntry) / rec.entryPrice;
          if (pctDiff > 0.008) return false;
        }
        if (parsedOpenTime && rec.createdAtMs > 0) {
          const recSec = Math.floor(rec.createdAtMs / 1000);
          const maxDeltaSec = parsedOpenTime.hasExplicitTimezone ? 900 : 14.5 * 3600;
          if (Math.abs(parsedOpenTime.sec - recSec) > maxDeltaSec) return false;
        }
        return true;
      });
      if (matchingRecs.length > 0) {
        // Pick closest entry price / nearest timestamp
        matchingRecs.sort((a, b) => {
          const diffA = a.entryPrice > 0 && tradeEntry > 0 ? Math.abs(a.entryPrice - tradeEntry) : 0;
          const diffB = b.entryPrice > 0 && tradeEntry > 0 ? Math.abs(b.entryPrice - tradeEntry) : 0;
          return diffA - diffB;
        });
        heuristicMatchedRec = matchingRecs[0];
      }
    }

    let heuristicMatchedIntent: VpsOrderIntent | null = null;
    if (!heuristicMatchedRec && commentKind === 'empty') {
      const matchingIntents = candidateUnclaimedIntents.filter((intent) => {
        if (claimedSignalIds.has(intent.signalId)) return false;
        if (intent.side !== direction) return false;
        if (!areTradeSymbolsEquivalent(trade.symbol, intent.brokerSymbol)) return false;
        if (Math.abs(Number(intent.lots || 0) - tradeLot) > 0.0011) return false;
        return Boolean(intent.primaryIndicator);
      });
      if (matchingIntents.length === 1) {
        heuristicMatchedIntent = matchingIntents[0];
      }
    }

    const heuristicIndicator =
      heuristicMatchedRec?.primaryIndicator ||
      heuristicMatchedIntent?.primaryIndicator ||
      (heuristicMatchedRec?.signalId ? signalsById.get(heuristicMatchedRec.signalId)?.primaryIndicator : undefined);

    if ((heuristicMatchedRec || heuristicMatchedIntent) && heuristicIndicator) {
      const sigId = heuristicMatchedRec?.signalId || heuristicMatchedIntent?.signalId;
      if (sigId) claimedSignalIds.add(sigId);
      const orderT =
        tickets.orderTicket ||
        normalizeTicketStr(heuristicMatchedRec?.orderTicket) ||
        normalizeTicketStr(heuristicMatchedRec?.ticket) ||
        normalizeTicketStr(heuristicMatchedIntent?.ticket) ||
        undefined;

      if (orderT && orderT !== tickets.positionTicket) {
        newlyRecoveredAliasCount += 1;
        generatedAliases.push({
          accountId,
          platform,
          orderTicket: orderT,
          positionTicket: tickets.positionTicket,
          dealTicket: tickets.dealTicket,
          signalId: sigId,
          strategyId: heuristicIndicator,
          indicatorKey: heuristicIndicator,
          comment: heuristicMatchedRec?.comment || heuristicMatchedIntent?.comment || trade.comment || '',
          updatedAtMs: syncAtMs,
        });
      }

      positions.push({
        positionTicket: tickets.positionTicket,
        orderTicket: orderT,
        dealTicket: tickets.dealTicket,
        ticket: tickets.positionTicket,
        accountId,
        broker: String(trade.broker || broker),
        platform,
        symbol: trade.symbol,
        direction,
        lot: tradeLot,
        entryPrice: tradeEntry,
        currentPrice,
        sl: Number(trade.stopLoss || 0),
        tp: Number(trade.takeProfit || 0),
        floatingProfit,
        commission,
        swap,
        netProfit,
        positionStatus: 'open',
        ownership: 'robot',
        ownershipSource: 'heuristic_fill',
        strategyId: heuristicIndicator,
        indicatorKey: heuristicIndicator,
        signalId: sigId,
        comment: trade.comment || heuristicMatchedRec?.comment || '',
        vpsOwnership: Boolean(heuristicMatchedRec?.vpsOwnership ?? heuristicMatchedIntent),
        isDuplicate: duplicateTickets.length > 0,
        ...(duplicateTickets.length > 0 ? { duplicateTickets } : {}),
        openTime: trade.openTime,
        lastSyncAtMs: syncAtMs,
      });
      continue;
    }

    // Layer 5: Manual vs Unidentified
    const parsedBotAny = parseBotOrderComment(trade.comment);
    const isUnmappedBotOrUnknownEa =
      Boolean(parsedBotAny) || commentKind === 'unknown_ea';
    const ownership: PositionOwnershipType = isUnmappedBotOrUnknownEa ? 'unidentified' : 'manual';
    const ownershipSource: PositionOwnershipSource =
      ownership === 'manual' ? 'manual_comment' : 'unmatched';

    positions.push({
      positionTicket: tickets.positionTicket,
      orderTicket: tickets.orderTicket,
      dealTicket: tickets.dealTicket,
      ticket: tickets.positionTicket,
      accountId,
      broker: String(trade.broker || broker),
      platform,
      symbol: trade.symbol,
      direction,
      lot: tradeLot,
      entryPrice: tradeEntry,
      currentPrice,
      sl: Number(trade.stopLoss || 0),
      tp: Number(trade.takeProfit || 0),
      floatingProfit,
      commission,
      swap,
      netProfit,
      positionStatus: 'open',
      ownership,
      ownershipSource,
      comment: trade.comment || '',
      vpsOwnership: false,
      isDuplicate: duplicateTickets.length > 0,
      ...(duplicateTickets.length > 0 ? { duplicateTickets } : {}),
      openTime: trade.openTime,
      lastSyncAtMs: syncAtMs,
    });
  }

  // Detect stale ordered records whose position no longer exists in open broker positions
  const openTicketSet = new Set<string>();
  for (const pos of positions) {
    openTicketSet.add(pos.positionTicket);
    if (pos.orderTicket) openTicketSet.add(pos.orderTicket);
    if (pos.dealTicket) openTicketSet.add(pos.dealTicket);
  }
  const staleRecordSignalIds: string[] = [];
  for (const rec of records) {
    if (rec.status !== 'ordered') continue;
    if (claimedSignalIds.has(rec.signalId)) continue;
    const recTickets = [
      normalizeTicketStr(rec.positionTicket),
      normalizeTicketStr(rec.orderTicket),
      normalizeTicketStr(rec.ticket),
      normalizeTicketStr(rec.dealTicket),
    ].filter(Boolean);
    const stillOpen = recTickets.some((rt) => openTicketSet.has(rt));
    if (!stillOpen) {
      staleRecordSignalIds.push(rec.signalId);
    }
  }

  // Compute strict mutually exclusive category totals & strict subset per-strategy breakdown
  let robotCount = 0;
  let manualCount = 0;
  let unidentifiedCount = 0;
  let robotBuyCount = 0;
  let robotSellCount = 0;
  const perStrategyCounts: Partial<
    Record<AutoSignalIndicatorKey, { total: number; buy: number; sell: number; lots: number }>
  > = {};

  for (const pos of positions) {
    if (pos.ownership === 'robot') {
      robotCount += 1;
      if (pos.direction === 'BUY') robotBuyCount += 1;
      else robotSellCount += 1;

      if (pos.indicatorKey) {
        const bucket = perStrategyCounts[pos.indicatorKey] || {
          total: 0,
          buy: 0,
          sell: 0,
          lots: 0,
        };
        bucket.total += 1;
        if (pos.direction === 'BUY') bucket.buy += 1;
        else bucket.sell += 1;
        bucket.lots = Math.round((bucket.lots + pos.lot) * 10000) / 10000;
        perStrategyCounts[pos.indicatorKey] = bucket;
      }
    } else if (pos.ownership === 'manual') {
      manualCount += 1;
    } else {
      unidentifiedCount += 1;
    }
  }

  const brokerTotalCount = positions.length;
  const discrepancyReasons: string[] = [];
  if (duplicateCount > 0) {
    discrepancyReasons.push(`${duplicateCount} duplikat tiket posisi terdeteksi dan digabung.`);
  }
  if (staleRecordSignalIds.length > 0) {
    discrepancyReasons.push(
      `${staleRecordSignalIds.length} catatan order robot sudah ditutup di broker (menunggu sinkron status).`
    );
  }
  if (unidentifiedCount > 0) {
    discrepancyReasons.push(
      `${unidentifiedCount} posisi MT5 belum teridentifikasi pemilik strateginya.`
    );
  }
  if (unsyncedCount > 0) {
    discrepancyReasons.push(
      `${unsyncedCount} posisi robot dikenali dari broker tanpa catatan DB lokal.`
    );
  }
  if (newlyRecoveredAliasCount > 0) {
    discrepancyReasons.push(
      `${newlyRecoveredAliasCount} mapping tiket order -> position MT5 dipulihkan.`
    );
  }
  if (
    input.wsConnected === false &&
    (!input.connectionState ||
      input.connectionState === 'RECONNECTING' ||
      input.connectionState === 'DISCONNECTED')
  ) {
    discrepancyReasons.push(
      'WebSocket real-time terputus — data menunggu resync otomatis saat koneksi pulih.'
    );
  }

  const diagnostics: SyncDiagnostics = {
    brokerTotalCount,
    robotCount,
    manualCount,
    unidentifiedCount,
    duplicateCount,
    staleRecordCount: staleRecordSignalIds.length,
    unsyncedCount,
    perStrategyCounts,
    discrepancyReasons,
    lastSyncAtMs: syncAtMs,
    wsConnected: input.wsConnected,
    wsLastMessageAtMs: input.wsLastMessageAtMs ?? null,
    mtConnected: input.mtConnected ?? true,
    vpsConnected: Boolean(input.vpsConnected),
    activeExecutor: input.authority?.activeExecutor ?? (input.vpsConnected ? 'vps' : 'browser'),
    lockOwner: input.authority?.lockOwnerId ?? null,
    lockHeartbeatAtMs: input.authority?.heartbeatAtMs ?? null,
    reconciledAfterReconnect: input.authority?.reconciledAfterReconnect ?? true,
    ...(input.connectionState ? { connectionState: input.connectionState } : {}),
    ...(input.subsystems ? { subsystems: input.subsystems } : {}),
    ...(input.connectionDiagnostics ? { connectionDiagnostics: input.connectionDiagnostics } : {}),
  };

  return {
    accountId,
    broker,
    platform,
    positions,
    staleRecordSignalIds,
    ticketAliases: generatedAliases,
    categories: {
      brokerTotalCount,
      robotCount,
      manualCount,
      unidentifiedCount,
      robotBuyCount,
      robotSellCount,
    },
    perStrategyCounts,
    diagnostics,
    authority: input.authority,
    lastSyncAtMs: syncAtMs,
    version: input.version ?? 1,
  };
}
