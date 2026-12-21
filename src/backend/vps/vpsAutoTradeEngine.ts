import { EventEmitter } from 'node:events';
import type {
  AutoSignalIndicatorKey,
  AutoSignalItem,
  Candle,
  EconomicEvent,
  JournalAccountSession,
  JournalAccountSummary,
  JournalTrade,
  MtAutoTradeRecord,
  VpsSubsystemHealth,
} from '../../types';
import {
  buildBrokerSymbolInfo,
  findAnySymbol,
  resolveCanonicalSymbolCode,
} from '../../constants/symbols';
import {
  applySignalSlTpConfig,
  computeAdaptiveBrokerSlippagePoints,
  computeOpenOrderSlTpSyncPatch,
  getPipMultiplier,
  getStrategyBotRules,
  getStrategySlTpConfig,
  isSignalMatchingUserConfig,
  isSignalQualifiedForAutoOrderWindow,
} from '../../services/autoSignalEngine';
import {
  buildBotOrderComment,
  isBotOrderComment,
  isBrokerAutoCloseCommentOnly,
  isBrokerTradeConsistentWithSignal,
  matchesBotOrderComment,
  parseBotOrderComment,
  parseTradeTimeSec,
} from '../../services/botOrderMatcher';
import {
  evaluateInstitutionalEntryGuard,
  evaluateInstitutionalNewsFilter,
} from '../../services/institutionalRobotGuard';
import {
  buildStopGridComment,
  buildStopGridGuardRules,
  isStopGridOrderComment,
  normalizeStopGridConfig,
} from '../../services/stopGridUtils';
import { handleEvents } from '../routes/events';
import {
  findActiveJournalSession,
  handleJournalConnect,
  handleJournalLive,
  handleJournalOrderClose,
  handleJournalOrderModify,
  handleJournalOrders,
  handleJournalOrderSend,
  handleJournalQuotes,
  handleJournalRenew,
  handleJournalSymbols,
} from '../routes/journal';
import { VpsMarketDataEngine } from './vpsMarketDataEngine';
import { normalizeSymbolCodeForSource, normalizeVpsSource, sanitizeVpsUserId } from './vpsProtocol';
import { PersistedUserState, VpsStorage } from './vpsStorage';

export interface MtOpenTradeSnapshot {
  ticket: string | number;
  symbol: string;
  type: string;
  lots?: number;
  openPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  profit?: number;
  comment?: string;
  openTime?: string | number;
}

export interface MtUserRuntime {
  mtSessionId: string;
  mtIsInvestor?: boolean;
  mtBrokerSymbols: any[];
  mtLastSymbolsFetchAtMs: number;
  mtLastSummary: {
    balance?: number;
    equity?: number;
    currency?: string;
    leverage?: number;
    margin?: number;
    freeMargin?: number;
    companyName?: string;
  } | null;
  mtOpenTrades: MtOpenTradeSnapshot[];
  prevOpenTradesMap: Map<string, MtOpenTradeSnapshot>;
  mtOpenTradesVerified: boolean;
  mtPendingTickets: Set<string>;
  mtPendingOrdersVerified: boolean;
  wasMtConnected: boolean;
  lastError: string | null;
  lastSyncAtMs: number;
  reconnectAttempts: number;
  nextReconnectAtMs: number;
  liveCheckFailures: number;
  lastConnectedLogAtMs: number;
  connectionStatus: 'connected' | 'disconnected' | 'reconnecting';
  mtBrokerSymbolsRef?: any[];
  mtBrokerInfosCache?: any[];
  mtBrokerTradableCache?: any[];
  mtResolvedSymbolCache?: Map<string, string>;
}

export type JournalCaller = (
  pathname: string,
  method: 'GET' | 'POST',
  body?: unknown
) => Promise<any>;

export type VpsTradeEventType =
  | 'order_opened'
  | 'order_failed'
  | 'order_sl_tp_modified'
  | 'order_tp_hit'
  | 'order_sl_hit'
  | 'order_closed_manual'
  | 'order_closed_auto'
  | 'broker_disconnected'
  | 'broker_connected';

export interface VpsTradeNotificationEvent {
  type: VpsTradeEventType;
  eventId: string;
  userId: string;
  symbol: string;
  brokerSymbol?: string;
  side?: 'BUY' | 'SELL';
  lots?: number;
  ticket?: string | number;
  entryPrice?: number;
  exitPrice?: number;
  profit?: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  tpLevel?: 'TP1' | 'TP2' | 'TP3';
  accountNumber?: string;
  platform?: string;
  currency?: string;
  reason?: string;
  timestampMs: number;
}

function roundPriceDecimals(price: number, decimals: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  const d = Math.max(0, Math.min(8, Math.round(decimals)));
  return Number(price.toFixed(d));
}

function isEcnStopsRejectedError(errorText?: string): boolean {
  const lower = (errorText || '').toLowerCase();
  return (
    lower.includes('invalid stops') ||
    lower.includes('invalid s/l') ||
    lower.includes('invalid t/p') ||
    lower.includes('10016') ||
    lower.includes('130') ||
    lower.includes('market execution')
  );
}

async function callInternalJournal(
  pathname: string,
  method: 'GET' | 'POST',
  body?: unknown
): Promise<any> {
  const urlStr = `http://127.0.0.1${pathname}`;
  const req = new Request(urlStr, {
    method,
    headers: method === 'POST' ? { 'Content-Type': 'application/json' } : {},
    body: method === 'POST' && body !== undefined ? JSON.stringify(body) : undefined,
  });
  const url = new URL(urlStr);

  let res: Response;
  if (pathname.startsWith('/api/journal/connect')) {
    res = await handleJournalConnect(req);
  } else if (pathname.startsWith('/api/journal/renew')) {
    res = await handleJournalRenew(req);
  } else if (pathname.startsWith('/api/journal/live')) {
    res = await handleJournalLive(req, url);
  } else if (pathname.startsWith('/api/journal/orders')) {
    res = await handleJournalOrders(req, url);
  } else if (pathname.startsWith('/api/journal/symbols')) {
    res = await handleJournalSymbols(req, url);
  } else if (pathname.startsWith('/api/journal/quotes')) {
    res = await handleJournalQuotes(req, url);
  } else if (pathname.startsWith('/api/journal/order/send')) {
    res = await handleJournalOrderSend(req);
  } else if (pathname.startsWith('/api/journal/order/modify')) {
    res = await handleJournalOrderModify(req);
  } else if (pathname.startsWith('/api/journal/order/close')) {
    res = await handleJournalOrderClose(req);
  } else {
    throw new Error(`Unknown internal route: ${pathname}`);
  }
  return await res.json();
}

export class VpsAutoTradeEngine extends EventEmitter {
  private readonly storage: VpsStorage;
  private readonly marketData: VpsMarketDataEngine;
  private readonly journalCall: JournalCaller;
  private runtimes = new Map<string, MtUserRuntime>();
  private connectInFlight = new Map<string, Promise<boolean>>();
  private busyUsers = new Set<string>();
  private pendingUsers = new Set<string>();
  private modifyAttemptCooldown = new Map<
    string,
    { sl: number; tp: number; atMs: number; retryAfterMs: number }
  >();
  private adaptiveStopDistByTicket = new Map<string, { dist: number; updatedAtMs: number }>();
  private brokerQuoteCache = new Map<
    string,
    { bid: number; ask: number; spread: number; updatedAtMs: number }
  >();
  private lastQuoteFetchAtByUser = new Map<string, number>();
  private lastTickSyncAtByUser = new Map<string, number>();
  private guardHoldMap = new Map<
    string,
    { lastEvalAtMs: number; lastLogAtMs: number; lastCode: string }
  >();
  private newsCloseCooldown = new Map<string, number>();
  private oppositeCloseCooldown = new Map<string, number>();
  private economicEventsCache: { events: EconomicEvent[]; fetchedAtMs: number } = {
    events: [],
    fetchedAtMs: 0,
  };
  private economicEventsInFlight: Promise<EconomicEvent[]> | null = null;
  private reconcileTimer: NodeJS.Timeout | null = null;
  private started = false;
  private lastActivityAtMs: number | null = null;
  private stopGridBusyUsers = new Set<string>();
  private stopGridPendingForceUsers = new Set<string>();
  private stopGridLastSyncAtByUser = new Map<string, number>();
  private stopGridLastCycleClosedAtByUser = new Map<string, number>();
  private stopGridHadActiveCycleByUser = new Map<string, boolean>();
  private stopGridLastEnabledByUser = new Map<string, boolean>();
  private stopGridActiveCountsByUser = new Map<string, { openCount: number; pendingCount: number }>();
  private stopGridPeakPricesByUser = new Map<string, Map<string, number>>();
  private stopGridModifyCooldownByTicket = new Map<string, { sl: number; atMs: number }>();
  private stopGridGuardLogCooldownByUser = new Map<string, { code: string; atMs: number }>();
  private stopGridStatusLogCooldownByUser = new Map<string, { code: string; atMs: number }>();
  private stopGridLastDeployAttemptByUser = new Map<string, number>();

  constructor(
    storage: VpsStorage,
    marketData: VpsMarketDataEngine,
    options?: { journalCaller?: JournalCaller }
  ) {
    super();
    this.setMaxListeners(50);
    this.storage = storage;
    this.marketData = marketData;
    this.journalCall = options?.journalCaller || callInternalJournal;
  }

  public start() {
    if (this.started) return;
    this.started = true;
    this.reconcileTimer = setInterval(() => {
      void this.tickAllArmedUsers();
    }, 25_000);
    setTimeout(() => {
      if (this.started) void this.tickAllArmedUsers();
    }, 2500);
  }

  public stop() {
    this.started = false;
    if (this.reconcileTimer) {
      clearInterval(this.reconcileTimer);
      this.reconcileTimer = null;
    }
  }

  public getRuntime(rawUserId?: string): MtUserRuntime {
    const uid = sanitizeVpsUserId(rawUserId);
    let rt = this.runtimes.get(uid);
    if (!rt) {
      rt = {
        mtSessionId: '',
        mtIsInvestor: undefined,
        mtBrokerSymbols: [],
        mtLastSymbolsFetchAtMs: 0,
        mtLastSummary: null,
        mtOpenTrades: [],
        prevOpenTradesMap: new Map(),
        mtOpenTradesVerified: false,
        mtPendingTickets: new Set(),
        mtPendingOrdersVerified: false,
        wasMtConnected: false,
        lastError: null,
        lastSyncAtMs: 0,
        reconnectAttempts: 0,
        nextReconnectAtMs: 0,
        liveCheckFailures: 0,
        lastConnectedLogAtMs: 0,
        connectionStatus: 'disconnected',
      };
      this.runtimes.set(uid, rt);
    }
    return rt;
  }

  public invalidateSession(rawUserId?: string) {
    const uid = sanitizeVpsUserId(rawUserId);
    this.runtimes.delete(uid);
    this.connectInFlight.delete(uid);
  }

  public adoptExternalSession(
    rawUserId: string,
    sessionId?: string,
    hint?: {
      platform?: string;
      accountNumber?: string;
      brokerName?: string;
      serverName?: string;
      host?: string;
      port?: number;
    }
  ): boolean {
    const uid = sanitizeVpsUserId(rawUserId);
    const rt = this.getRuntime(uid);
    const userState = this.storage.getUserState(uid);
    const cleanSid = typeof sessionId === 'string' ? sessionId.trim() : '';

    if (this.journalCall === callInternalJournal) {
      const liveSession = findActiveJournalSession({
        sessionId: cleanSid || rt.mtSessionId || undefined,
        platform: hint?.platform || userState.mtCredentials?.platform,
        accountNumber: hint?.accountNumber || userState.mtCredentials?.accountNumber,
      });
      if (!liveSession) {
        return Boolean(rt.mtSessionId);
      }

      const changed = rt.mtSessionId !== liveSession.sessionId;
      rt.mtSessionId = liveSession.sessionId;
      rt.connectionStatus = 'connected';
      rt.wasMtConnected = true;
      rt.mtIsInvestor =
        liveSession.session.isInvestor === true && liveSession.session.tradingProbeDone
          ? true
          : liveSession.session.isInvestor === false
            ? false
            : undefined;
      rt.lastError = null;
      rt.reconnectAttempts = 0;
      rt.nextReconnectAtMs = 0;
      rt.liveCheckFailures = 0;
      rt.lastSyncAtMs = Date.now();
      if (liveSession.session.symbolCache?.symbols?.length) {
        rt.mtBrokerSymbols = liveSession.session.symbolCache.symbols;
        rt.mtLastSymbolsFetchAtMs = liveSession.session.symbolCache.fetchedAt || Date.now();
      } else if (changed || rt.mtBrokerSymbols.length === 0) {
        void this.ensureBrokerSymbolsLoaded(rt, false);
      }
      if (changed) {
        this.emit('reconnected', uid);
        this.emit('userUpdated', uid);
      }
      return true;
    }

    if (cleanSid) {
      const changed = rt.mtSessionId !== cleanSid;
      rt.mtSessionId = cleanSid;
      rt.connectionStatus = 'connected';
      rt.wasMtConnected = true;
      rt.lastError = null;
      rt.reconnectAttempts = 0;
      rt.nextReconnectAtMs = 0;
      rt.liveCheckFailures = 0;
      rt.lastSyncAtMs = Date.now();
      if (changed) {
        void this.ensureBrokerSymbolsLoaded(rt, false);
        this.emit('reconnected', uid);
        this.emit('userUpdated', uid);
      }
      return true;
    }
    return Boolean(rt.mtSessionId);
  }

  public resolveBrokerSymbolForUser(rawUserId: string, requestedCode: string): string {
    const uid = sanitizeVpsUserId(rawUserId);
    const rt = this.getRuntime(uid);
    if (rt.mtBrokerSymbols.length === 0 && this.journalCall === callInternalJournal) {
      const userState = this.storage.getUserState(uid);
      const liveSession = findActiveJournalSession({
        sessionId: rt.mtSessionId || undefined,
        platform: userState.mtCredentials?.platform,
        accountNumber: userState.mtCredentials?.accountNumber,
      });
      if (liveSession?.session?.symbolCache?.symbols?.length) {
        rt.mtBrokerSymbols = liveSession.session.symbolCache.symbols;
      }
    }
    return this.resolveBrokerOrderSymbol(rt, requestedCode);
  }

  public getBrokerSymbolMetaForUser(rawUserId: string, requestedCode: string): any | null {
    const uid = sanitizeVpsUserId(rawUserId);
    const rt = this.getRuntime(uid);
    const brokerSym = this.resolveBrokerSymbolForUser(uid, requestedCode);
    if (!rt.mtBrokerSymbols || rt.mtBrokerSymbols.length === 0) return null;
    const exact = rt.mtBrokerSymbols.find(
      (item) =>
        item?.symbol &&
        (item.symbol === brokerSym || item.symbol.toLowerCase() === brokerSym.toLowerCase())
    );
    if (exact) return exact;
    const reqLow = String(requestedCode || '').trim().toLowerCase();
    return (
      rt.mtBrokerSymbols.find(
        (item) => item?.symbol && item.symbol.toLowerCase() === reqLow
      ) || null
    );
  }

  private emitTradeEvent(evt: VpsTradeNotificationEvent) {
    this.emit('tradeEvent', evt);
  }

  private normalizeOpenTrades(rawList: any[]): MtOpenTradeSnapshot[] {
    return rawList
      .filter((t) => t && t.ticket !== undefined && t.ticket !== null)
      .map((t) => ({
        ticket: t.ticket,
        symbol: String(t.symbol || ''),
        type: String(t.type || '').toUpperCase(),
        lots: Number.isFinite(Number(t.lots)) ? Number(t.lots) : undefined,
        openPrice: Number.isFinite(Number(t.openPrice)) ? Number(t.openPrice) : undefined,
        stopLoss: Number.isFinite(Number(t.stopLoss)) ? Number(t.stopLoss) : 0,
        takeProfit: Number.isFinite(Number(t.takeProfit)) ? Number(t.takeProfit) : 0,
        profit: Number.isFinite(Number(t.netProfit))
          ? Number(t.netProfit)
          : Number.isFinite(Number(t.profit))
            ? Number(t.profit)
            : undefined,
        comment: typeof t.comment === 'string' ? t.comment : undefined,
        openTime: t.openTime ?? undefined,
      }));
  }

  private inspectLiveOpenTradesDiff(
    uid: string,
    userState: PersistedUserState,
    rt: MtUserRuntime,
    nextOpen: MtOpenTradeSnapshot[]
  ) {
    const wasVerified = rt.mtOpenTradesVerified;
    const nextMap = new Map<string, MtOpenTradeSnapshot>();
    for (const t of nextOpen) {
      nextMap.set(String(t.ticket), t);
    }

    if (wasVerified) {
      const knownOrderTickets = new Set<string>();
      for (const rec of userState.records) {
        if (rec.ticket !== undefined && rec.ticket !== null) {
          knownOrderTickets.add(String(rec.ticket));
        }
      }

      for (const [ticketKey, cur] of nextMap.entries()) {
        const prev = rt.prevOpenTradesMap.get(ticketKey);
        if (!prev) {
          // Newly appeared live broker position (e.g. manual MT4/MT5 order or external EA)
          if (!knownOrderTickets.has(ticketKey)) {
            this.emitTradeEvent({
              type: 'order_opened',
              eventId: `ord_open_${uid}_${ticketKey}`,
              userId: uid,
              symbol: resolveCanonicalSymbolCode(cur.symbol) || cur.symbol,
              brokerSymbol: cur.symbol,
              side: cur.type === 'SELL' ? 'SELL' : 'BUY',
              lots: cur.lots,
              ticket: cur.ticket,
              entryPrice: cur.openPrice,
              stopLoss: cur.stopLoss && cur.stopLoss > 0 ? cur.stopLoss : null,
              takeProfit: cur.takeProfit && cur.takeProfit > 0 ? cur.takeProfit : null,
              accountNumber: userState.mtCredentials?.accountNumber,
              platform: userState.mtCredentials?.platform,
              currency: rt.mtLastSummary?.currency || 'USD',
              reason: 'Posisi baru terbuka di MetaTrader',
              timestampMs: Date.now(),
            });
          }
          continue;
        }
        const prevSl = Number(prev.stopLoss || 0);
        const curSl = Number(cur.stopLoss || 0);
        const prevTp = Number(prev.takeProfit || 0);
        const curTp = Number(cur.takeProfit || 0);
        if (Math.abs(prevSl - curSl) > 1e-6 || Math.abs(prevTp - curTp) > 1e-6) {
          this.emitTradeEvent({
            type: 'order_sl_tp_modified',
            eventId: `ord_mod_${uid}_${ticketKey}_${curSl}_${curTp}`,
            userId: uid,
            symbol: resolveCanonicalSymbolCode(cur.symbol) || cur.symbol,
            brokerSymbol: cur.symbol,
            side: cur.type === 'SELL' ? 'SELL' : 'BUY',
            lots: cur.lots,
            ticket: cur.ticket,
            entryPrice: cur.openPrice,
            stopLoss: curSl > 0 ? curSl : null,
            takeProfit: curTp > 0 ? curTp : null,
            accountNumber: userState.mtCredentials?.accountNumber,
            platform: userState.mtCredentials?.platform,
            currency: rt.mtLastSummary?.currency || 'USD',
            timestampMs: Date.now(),
          });
        }
      }

      const disappeared: MtOpenTradeSnapshot[] = [];
      for (const [ticketKey, prev] of rt.prevOpenTradesMap.entries()) {
        if (!nextMap.has(ticketKey)) {
          disappeared.push(prev);
        }
      }
      if (disappeared.length > 0) {
        void this.reconcileDisappearedOpenTrades(uid, rt, disappeared);
      }
    }

    rt.mtOpenTrades = nextOpen;
    rt.prevOpenTradesMap = nextMap;
    rt.mtOpenTradesVerified = true;
  }

  private async reconcileDisappearedOpenTrades(
    uid: string,
    rt: MtUserRuntime,
    disappeared: MtOpenTradeSnapshot[]
  ): Promise<void> {
    if (!rt.mtSessionId || disappeared.length === 0) return;
    try {
      const userState = this.storage.getUserState(uid);
      const trackedOrderedTickets = new Set(
        userState.records
          .filter((r) => r.status === 'ordered' && r.ticket !== undefined)
          .map((r) => String(r.ticket))
      );
      // If Auto-Trade is active, reconcileClosedTradesFromBroker handles tracked ordered tickets
      const targets = userState.autoTradeConfig.enabled
        ? disappeared.filter((t) => !trackedOrderedTickets.has(String(t.ticket)))
        : disappeared;
      if (targets.length === 0) return;

      const fromIso = new Date(Date.now() - 3 * 86_400_000).toISOString();
      const ordersRes = await this.journalCall(
        `/api/journal/orders?sessionId=${encodeURIComponent(rt.mtSessionId)}&from=${encodeURIComponent(fromIso)}`,
        'GET'
      ).catch(() => null);
      const brokerClosedList: any[] =
        ordersRes?.success && Array.isArray(ordersRes.trades) ? ordersRes.trades : [];
      const byTicket = new Map<string, any>();
      for (const bt of brokerClosedList) {
        if (bt && bt.ticket !== undefined) byTicket.set(String(bt.ticket), bt);
      }

      for (const prev of targets) {
        const ticketKey = String(prev.ticket);
        const brokerTrade = byTicket.get(ticketKey);
        if (!brokerTrade && brokerClosedList.length === 0) continue;

        const entryPx = Number(brokerTrade?.openPrice || prev.openPrice || 0);
        const exitPx = Number(brokerTrade?.closePrice || 0);
        const profitVal =
          typeof brokerTrade?.netProfit === 'number'
            ? brokerTrade.netProfit
            : typeof brokerTrade?.profit === 'number'
              ? brokerTrade.profit
              : prev.profit;
        const commentLower = String(brokerTrade?.comment || prev.comment || '').toLowerCase();
        const tol = entryPx > 0 ? entryPx * 0.0008 : 0.5;

        let eventType: VpsTradeEventType = 'order_closed_manual';
        let note = 'Posisi tertutup di MetaTrader';
        const fmtHitPx = (v: number | null | undefined): string => {
          const n = Number(v || 0);
          if (!Number.isFinite(n) || n <= 0) return '-';
          const symUp = String(brokerTrade?.symbol || prev.symbol || '').toUpperCase();
          const dec = symUp.includes('JPY') ? 3 : /XAU|XAG|GOLD|BTC|ETH|US30|NAS|SPX/.test(symUp) ? 2 : 5;
          return String(Number(n.toFixed(dec)));
        };
        if (
          commentLower.includes('[tp') ||
          commentLower.includes('tp]') ||
          (prev.takeProfit && prev.takeProfit > 0 && exitPx > 0 && Math.abs(exitPx - prev.takeProfit) <= tol)
        ) {
          eventType = 'order_tp_hit';
          note = `Take Profit tersentuh di broker (${fmtHitPx(exitPx || prev.takeProfit)})`;
        } else if (
          commentLower.includes('[sl') ||
          commentLower.includes('sl]') ||
          (prev.stopLoss && prev.stopLoss > 0 && exitPx > 0 && Math.abs(exitPx - prev.stopLoss) <= tol)
        ) {
          eventType = 'order_sl_hit';
          note = `Stop Loss tersentuh di broker (${fmtHitPx(exitPx || prev.stopLoss)})`;
        }

        const matchedRec = userState.records.find(
          (r) => r.status === 'ordered' && r.ticket !== undefined && String(r.ticket) === ticketKey
        );
        if (matchedRec) {
          this.storage.upsertTradeRecord(uid, {
            ...matchedRec,
            status: 'closed',
            closedAtMs: Date.now(),
            note,
          });
        }

        this.emitTradeEvent({
          type: eventType,
          eventId: `ord_close_${uid}_${ticketKey}`,
          userId: uid,
          symbol: resolveCanonicalSymbolCode(brokerTrade?.symbol || prev.symbol) || prev.symbol,
          brokerSymbol: brokerTrade?.symbol || prev.symbol,
          side: prev.type === 'SELL' ? 'SELL' : 'BUY',
          lots: Number(brokerTrade?.lots || prev.lots || 0),
          ticket: prev.ticket,
          entryPrice: entryPx > 0 ? entryPx : prev.openPrice,
          exitPrice: exitPx > 0 ? exitPx : undefined,
          profit: profitVal,
          stopLoss: prev.stopLoss && prev.stopLoss > 0 ? prev.stopLoss : null,
          takeProfit: prev.takeProfit && prev.takeProfit > 0 ? prev.takeProfit : null,
          accountNumber: userState.mtCredentials?.accountNumber,
          platform: userState.mtCredentials?.platform,
          currency: rt.mtLastSummary?.currency || 'USD',
          reason: note,
          timestampMs: Date.now(),
        });
      }
    } catch {
      // ignore transient reconciliation errors
    }
  }

  public getHealth(): VpsSubsystemHealth {
    let connectedCount = 0;
    let armedCount = 0;
    let firstErr: string | null = null;
    for (const uid of this.storage.getUserIds()) {
      const u = this.storage.getUserState(uid);
      if (u.autoTradeConfig.enabled) armedCount += 1;
      const rt = this.runtimes.get(uid);
      if (rt?.mtSessionId) connectedCount += 1;
      if (!firstErr && rt?.lastError) firstErr = rt.lastError;
    }
    return {
      status: !this.started ? 'stopped' : firstErr ? 'degraded' : 'running',
      lastActivityAtMs: this.lastActivityAtMs,
      detail: firstErr
        ? `${armedCount} Auto-Trade aktif · Error: ${firstErr}`
        : `${armedCount} Auto-Trade aktif · ${connectedCount} sesi MT terhubung`,
    };
  }

  public async getBrokerSessionId(rawUserId: string): Promise<string | null> {
    const uid = sanitizeVpsUserId(rawUserId);
    const rt = this.getRuntime(uid);
    if (rt.mtSessionId) {
      return rt.mtSessionId;
    }
    const userState = this.storage.getUserState(uid);
    if (this.journalCall === callInternalJournal) {
      const liveSession = findActiveJournalSession({
        platform: userState.mtCredentials?.platform,
        accountNumber: userState.mtCredentials?.accountNumber,
      });
      if (liveSession) {
        this.adoptExternalSession(uid, liveSession.sessionId);
        return liveSession.sessionId;
      }
    }
    if (!userState.mtCredentials?.accountNumber || !userState.mtCredentials?.password) {
      return null;
    }
    const ok = await this.ensureMtSessionConnected(uid);
    if (!ok) return null;
    return this.getRuntime(uid).mtSessionId || null;
  }

  public async recoverBrokerSession(rawUserId: string): Promise<string | null> {
    const uid = sanitizeVpsUserId(rawUserId);
    const userState = this.storage.getUserState(uid);
    if (this.journalCall === callInternalJournal) {
      const liveSession = findActiveJournalSession({
        sessionId: this.getRuntime(uid).mtSessionId || undefined,
        platform: userState.mtCredentials?.platform,
        accountNumber: userState.mtCredentials?.accountNumber,
      });
      if (liveSession) {
        this.adoptExternalSession(uid, liveSession.sessionId);
        return liveSession.sessionId;
      }
    }
    if (!userState.mtCredentials?.accountNumber || !userState.mtCredentials?.password) {
      return this.getRuntime(uid).mtSessionId || null;
    }
    const ok = await this.ensureMtSessionConnected(uid, {
      bypassBackoff: true,
      forceVerify: true,
    });
    if (!ok) return null;
    return this.getRuntime(uid).mtSessionId || null;
  }

  private async ensureBrokerSymbolsLoaded(rt: MtUserRuntime, force = false): Promise<void> {
    if (!rt.mtSessionId) return;
    if (!force && rt.mtBrokerSymbols.length > 0) return;
    const now = Date.now();
    if (!force && now - (rt.mtLastSymbolsFetchAtMs || 0) < 15_000) return;
    rt.mtLastSymbolsFetchAtMs = now;
    const symRes = await this.journalCall(
      `/api/journal/symbols?sessionId=${encodeURIComponent(rt.mtSessionId)}`,
      'GET'
    ).catch(() => null);
    if (symRes?.success && Array.isArray(symRes.symbols) && symRes.symbols.length > 0) {
      rt.mtBrokerSymbols = symRes.symbols;
    }
  }

  private scheduleMtReconnectBackoff(rt: MtUserRuntime): number {
    rt.reconnectAttempts += 1;
    const delayMs = Math.min(300_000, 5000 * Math.pow(2, Math.min(rt.reconnectAttempts - 1, 6)));
    rt.nextReconnectAtMs = Date.now() + delayMs;
    rt.connectionStatus = 'reconnecting';
    return delayMs;
  }

  private applyLiveSummarySafely(
    rt: MtUserRuntime,
    nextSummary:
      | {
          balance?: number;
          equity?: number;
          currency?: string;
          leverage?: number;
          margin?: number;
          freeMargin?: number;
          companyName?: string;
        }
      | null
      | undefined,
    openTradesCount: number
  ) {
    if (!nextSummary) return;
    const bal = Number(nextSummary.balance || 0);
    const eq = Number(nextSummary.equity || 0);
    const prevBal = Number(rt.mtLastSummary?.balance || 0);
    if (bal <= 0 && eq <= 0 && (openTradesCount > 0 || prevBal > 0)) {
      return;
    }
    rt.mtLastSummary = {
      balance: nextSummary.balance,
      equity: nextSummary.equity,
      currency: nextSummary.currency || rt.mtLastSummary?.currency,
      leverage:
        typeof nextSummary.leverage === 'number' && Number.isFinite(nextSummary.leverage) && nextSummary.leverage > 0
          ? nextSummary.leverage
          : rt.mtLastSummary?.leverage,
      margin:
        typeof nextSummary.margin === 'number' && Number.isFinite(nextSummary.margin)
          ? nextSummary.margin
          : rt.mtLastSummary?.margin,
      freeMargin:
        typeof nextSummary.freeMargin === 'number' && Number.isFinite(nextSummary.freeMargin)
          ? nextSummary.freeMargin
          : rt.mtLastSummary?.freeMargin,
      companyName: nextSummary.companyName || rt.mtLastSummary?.companyName,
    };
  }

  private async getInstitutionalEconomicEvents(): Promise<EconomicEvent[]> {
    const nowMs = Date.now();
    if (
      this.economicEventsCache.events.length > 0 &&
      nowMs - this.economicEventsCache.fetchedAtMs < 180_000
    ) {
      return this.economicEventsCache.events;
    }
    if (!this.economicEventsInFlight) {
      this.economicEventsInFlight = (async () => {
        try {
          const now = new Date();
          const fromIso = new Date(
            Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1, 0, 0, 0)
          ).toISOString();
          const toIso = new Date(
            Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 4, 23, 59, 59, 999)
          ).toISOString();
          const params = new URLSearchParams({
            from: fromIso,
            to: toIso,
            countries: 'US,EU,DE,FR,GB,JP,AU,CA,CH,NZ',
            min_importance: '-1',
          });
          const url = new URL(`http://127.0.0.1/api/events?${params.toString()}`);
          const res = await handleEvents(new Request(url.toString(), { method: 'GET' }), url);
          const data: any = await res.json().catch(() => null);
          const raw = Array.isArray(data?.result)
            ? data.result
            : Array.isArray(data?.events)
              ? data.events
              : Array.isArray(data?.data)
                ? data.data
                : [];
          if (raw.length > 0) {
            const parsed: EconomicEvent[] = raw
              .filter((ev: any) => ev && typeof ev.timestamp === 'number')
              .map((ev: any) => ({
                ...ev,
                impactLevel:
                  ev.importance >= 1 ? 'high' : ev.importance === 0 ? 'medium' : 'low',
              }));
            this.economicEventsCache = { events: parsed, fetchedAtMs: Date.now() };
            return parsed;
          }
        } catch {
          // keep stale cache
        }
        return this.economicEventsCache.events;
      })().finally(() => {
        this.economicEventsInFlight = null;
      });
    }
    try {
      return await Promise.race([
        this.economicEventsInFlight,
        new Promise<EconomicEvent[]>((resolve) =>
          setTimeout(() => resolve(this.economicEventsCache.events), 3500)
        ),
      ]);
    } catch {
      return this.economicEventsCache.events;
    }
  }

  public async getInstitutionalEconomicEventsForGuard(): Promise<EconomicEvent[]> {
    try {
      return await Promise.race([
        this.getInstitutionalEconomicEvents(),
        new Promise<EconomicEvent[]>((resolve) =>
          setTimeout(() => resolve(this.economicEventsCache.events), 2000)
        ),
      ]);
    } catch {
      return this.economicEventsCache.events;
    }
  }

  public getInstitutionalLiveGuardContext(
    rawUserId: string,
    requestedCode: string
  ): {
    brokerSymbol?: string;
    decimals?: number;
    pipSize?: number;
    bid?: number | null;
    ask?: number | null;
    spreadPrice?: number | null;
    spreadPoints?: number | null;
    session?: JournalAccountSession | null;
    summary?: JournalAccountSummary | null;
    openTrades?: JournalTrade[];
  } {
    const uid = sanitizeVpsUserId(rawUserId);
    const rt = this.getRuntime(uid);
    const userState = this.storage.getUserState(uid);
    const brokerSym = this.resolveBrokerSymbolForUser(uid, requestedCode) || requestedCode;
    const brokerMeta = this.getBrokerSymbolMetaForUser(uid, brokerSym);
    const mdQuote = this.marketData.getBrokerBidAsk(uid, brokerSym, 25_000);
    const cachedQuote = this.brokerQuoteCache.get(`${uid}::${brokerSym}`);
    const freshQuote =
      cachedQuote && Date.now() - cachedQuote.updatedAtMs <= 25_000 ? cachedQuote : null;
    const bid = mdQuote?.bid || freshQuote?.bid || null;
    const ask = mdQuote?.ask || freshQuote?.ask || null;
    const spreadPrice =
      bid && ask && ask >= bid
        ? ask - bid
        : mdQuote?.spread || freshQuote?.spread || null;

    let sessionId = rt.mtSessionId;
    if (!sessionId && this.journalCall === callInternalJournal) {
      const liveSession = findActiveJournalSession({
        platform: userState.mtCredentials?.platform,
        accountNumber: userState.mtCredentials?.accountNumber,
      });
      if (liveSession) {
        sessionId = liveSession.sessionId;
      }
    }

    const hasBrokerCredsMeta = Boolean(
      userState.mtCredentials?.accountNumber ||
        userState.mtCredentials?.brokerName ||
        userState.mtCredentials?.serverName ||
        rt.mtLastSummary?.companyName
    );
    const sessionObj: JournalAccountSession | null =
      sessionId || hasBrokerCredsMeta
        ? {
            sessionId: sessionId || '',
            accountNumber: userState.mtCredentials?.accountNumber || uid,
            platform: userState.mtCredentials?.platform === 'mt5' ? 'mt5' : 'mt4',
            brokerName:
              userState.mtCredentials?.brokerName ||
              rt.mtLastSummary?.companyName ||
              'MetaTrader Broker',
            serverName: userState.mtCredentials?.serverName || '',
            companyName: rt.mtLastSummary?.companyName || userState.mtCredentials?.brokerName || '',
            isInvestor: Boolean(rt.mtIsInvestor),
            host: userState.mtCredentials?.host || '',
            port: userState.mtCredentials?.port || 443,
            connectedAt: Date.now(),
          }
        : null;

    const summaryObj: JournalAccountSummary | null = rt.mtLastSummary
      ? {
          balance: Number(rt.mtLastSummary.balance || 0),
          equity: Number(rt.mtLastSummary.equity || 0),
          currency: rt.mtLastSummary.currency || 'USD',
          freeMargin: Number(rt.mtLastSummary.freeMargin ?? rt.mtLastSummary.equity ?? 0),
          margin: Number(rt.mtLastSummary.margin || 0),
          marginLevel: 0,
          profit: 0,
          leverage: Number(rt.mtLastSummary.leverage || 100),
          credit: 0,
          companyName: rt.mtLastSummary.companyName,
        }
      : null;

    const openTradesForGuard: JournalTrade[] = rt.mtOpenTrades.map((t) => ({
      ticket: t.ticket,
      symbol: t.symbol,
      type: t.type,
      lots: Number(t.lots || 0),
      openPrice: Number(t.openPrice || 0),
      closePrice: 0,
      openTime: String(t.openTime || ''),
      closeTime: '',
      stopLoss: t.stopLoss,
      takeProfit: t.takeProfit,
      profit: Number(t.profit || 0),
      commission: 0,
      swap: 0,
      netProfit: Number(t.profit || 0),
      comment: t.comment,
      state: 'open',
    }));

    return {
      brokerSymbol: brokerSym,
      decimals:
        typeof brokerMeta?.digits === 'number' && Number.isFinite(brokerMeta.digits)
          ? brokerMeta.digits
          : undefined,
      bid,
      ask,
      spreadPrice,
      spreadPoints:
        typeof brokerMeta?.spread === 'number' && Number.isFinite(brokerMeta.spread)
          ? brokerMeta.spread
          : null,
      session: sessionObj,
      summary: summaryObj,
      openTrades: openTradesForGuard,
    };
  }

  public resetStopGridCycleStateForUser(rawUserId: string): void {
    const uid = sanitizeVpsUserId(rawUserId);
    this.stopGridLastCycleClosedAtByUser.delete(uid);
    this.stopGridLastDeployAttemptByUser.delete(uid);
    this.stopGridGuardLogCooldownByUser.delete(uid);
    this.stopGridStatusLogCooldownByUser.delete(uid);
  }

  private logStopGridStatusThrottled(
    uid: string,
    code: string,
    level: 'info' | 'warn' | 'error',
    message: string,
    cooldownMs = 120_000
  ): boolean {
    const nowMs = Date.now();
    const prev = this.stopGridStatusLogCooldownByUser.get(uid);
    if (prev && prev.code === code && nowMs - prev.atMs < cooldownMs) {
      return false;
    }
    this.stopGridStatusLogCooldownByUser.set(uid, { code, atMs: nowMs });
    this.storage.addLog(level, message, uid);
    return true;
  }

  private syncRuntimePendingOrders(rt: MtUserRuntime, rawPending: unknown): any[] {
    const list = Array.isArray(rawPending) ? rawPending : [];
    const nextTickets = new Set<string>();
    for (const p of list) {
      if (p && (p as any).ticket !== undefined && (p as any).ticket !== null) {
        const tk = String((p as any).ticket).trim();
        if (tk) nextTickets.add(tk);
      }
    }
    rt.mtPendingTickets = nextTickets;
    rt.mtPendingOrdersVerified = Array.isArray(rawPending);
    return list;
  }

  public prepareForAutoTradeRearm(rawUserId: string): void {
    const uid = sanitizeVpsUserId(rawUserId);
    const rt = this.getRuntime(uid);
    rt.lastError = null;
    rt.nextReconnectAtMs = 0;
    rt.reconnectAttempts = 0;
    rt.liveCheckFailures = 0;
    this.resetStopGridCycleStateForUser(uid);
    const userState = this.storage.getUserState(uid);
    if (userState.lastExecutionError) {
      this.storage.setUserExecutionMeta(uid, { lastExecutionError: null });
    }
  }

  public async ensureMtSessionConnected(
    rawUserId: string,
    options?: { bypassBackoff?: boolean; forceVerify?: boolean }
  ): Promise<boolean> {
    const uid = sanitizeVpsUserId(rawUserId);
    const existing = this.connectInFlight.get(uid);
    if (existing) {
      return existing;
    }
    const task = this.ensureMtSessionConnectedInternal(uid, options).finally(() => {
      if (this.connectInFlight.get(uid) === task) {
        this.connectInFlight.delete(uid);
      }
    });
    this.connectInFlight.set(uid, task);
    return task;
  }

  private async ensureMtSessionConnectedInternal(
    uid: string,
    options?: { bypassBackoff?: boolean; forceVerify?: boolean }
  ): Promise<boolean> {
    const userState = this.storage.getUserState(uid);
    const creds = userState.mtCredentials;
    const rt = this.getRuntime(uid);

    if (!rt.mtSessionId && this.journalCall === callInternalJournal) {
      const liveSession = findActiveJournalSession({
        platform: creds?.platform,
        accountNumber: creds?.accountNumber,
      });
      if (liveSession) {
        this.adoptExternalSession(uid, liveSession.sessionId);
      }
    }

    if (!rt.mtSessionId && (!creds || !creds.accountNumber || !creds.password)) {
      rt.connectionStatus = 'disconnected';
      return false;
    }

    if (rt.mtSessionId) {
      // Avoid hammering /api/journal/live faster than once per 10s unless explicitly forced
      if (!options?.forceVerify && Date.now() - rt.lastSyncAtMs < 10_000) {
        if (rt.mtBrokerSymbols.length === 0) {
          await this.ensureBrokerSymbolsLoaded(rt, false);
        }
        rt.connectionStatus = 'connected';
        return true;
      }
      let sessionExpiredOrDead = false;
      try {
        const liveData = await this.journalCall(
          `/api/journal/live?sessionId=${encodeURIComponent(rt.mtSessionId)}`,
          'GET'
        );
        if (liveData?.success) {
          rt.lastSyncAtMs = Date.now();
          rt.connectionStatus = 'connected';
          rt.reconnectAttempts = 0;
          rt.nextReconnectAtMs = 0;
          rt.liveCheckFailures = 0;
          if (typeof liveData.isInvestor === 'boolean') {
            rt.mtIsInvestor = liveData.isInvestor;
          } else if (!liveData.tradingAccessVerified) {
            rt.mtIsInvestor = undefined;
          }
          const liveOpenCount = Array.isArray(liveData.openTrades)
            ? liveData.openTrades.length
            : rt.mtOpenTrades.length;
          this.applyLiveSummarySafely(rt, liveData.summary, liveOpenCount);
          if (Array.isArray(liveData.pendingOrders)) {
            this.syncRuntimePendingOrders(rt, liveData.pendingOrders);
          }
          if (liveData.openTradesOk && Array.isArray(liveData.openTrades)) {
            this.inspectLiveOpenTradesDiff(
              uid,
              userState,
              rt,
              this.normalizeOpenTrades(liveData.openTrades)
            );
          }
          if (rt.mtBrokerSymbols.length === 0) {
            await this.ensureBrokerSymbolsLoaded(rt, false);
          }
          return true;
        }
        const errText = String(liveData?.error || '');
        if (/session|sesi tidak ditemukan|expired|not found|unauth|invalid|terputus/i.test(errText)) {
          sessionExpiredOrDead = true;
        }
      } catch {
        // transient network failure handled below
      }

      rt.liveCheckFailures += 1;
      if (!sessionExpiredOrDead && rt.liveCheckFailures < 4) {
        rt.lastSyncAtMs = Date.now();
        rt.connectionStatus = 'connected';
        return true;
      }

      if (creds?.accountNumber && creds?.password) {
        // Attempt in-place /api/journal/renew BEFORE tearing down session and clearing rt.mtSessionId
        try {
          const renewRes = await this.journalCall('/api/journal/renew', 'POST', {
            sessionId: rt.mtSessionId,
            platform: creds.platform || 'mt4',
            user: creds.accountNumber,
            password: creds.password,
            brokerName: creds.brokerName || 'MetaTrader Broker',
            serverName: creds.serverName || creds.host || '',
            host: creds.host || creds.serverName || '',
            port: creds.port || 443,
          }).catch(() => null);

        if (renewRes?.success && renewRes.sessionId) {
          rt.mtSessionId = String(renewRes.sessionId);
          rt.connectionStatus = 'connected';
          rt.reconnectAttempts = 0;
          rt.nextReconnectAtMs = 0;
          rt.liveCheckFailures = 0;
          rt.lastError = null;
          rt.lastSyncAtMs = Date.now();
          rt.wasMtConnected = true;
          const prevExecErr = String(userState.lastExecutionError || '').toLowerCase();
          if (
            prevExecErr.includes('client with id') ||
            prevExecErr.includes('sesi koneksi metatrader kedaluwarsa') ||
            prevExecErr.includes('session not found') ||
            prevExecErr.includes('rate limit')
          ) {
            this.storage.setUserExecutionMeta(uid, { lastExecutionError: null });
          }
          this.emit('userUpdated', uid);
          return true;
        }
      } catch {
        // fall through to full reconnect
      }
      }

      if (rt.wasMtConnected) {
        rt.wasMtConnected = false;
        this.emitTradeEvent({
          type: 'broker_disconnected',
          eventId: `brk_disc_${uid}_${Math.floor(Date.now() / 60_000)}`,
          userId: uid,
          symbol: userState.activeChart?.symbolCode || 'BROKER',
          accountNumber: creds?.accountNumber,
          platform: creds?.platform,
          reason: 'Sesi broker terputus, mencoba menyambung ulang...',
          timestampMs: Date.now(),
        });
      }
      rt.mtSessionId = '';
      rt.liveCheckFailures = 0;
      rt.connectionStatus = 'reconnecting';
    }

    if (!creds || !creds.accountNumber || !creds.password) {
      rt.connectionStatus = 'disconnected';
      return false;
    }

    if (!options?.bypassBackoff && rt.nextReconnectAtMs > Date.now()) {
      return false;
    }

    if (this.journalCall === callInternalJournal) {
      const reusedSession = findActiveJournalSession({
        platform: creds.platform,
        accountNumber: creds.accountNumber,
      });
      if (reusedSession) {
        this.adoptExternalSession(uid, reusedSession.sessionId);
        return true;
      }
    }

    try {
      const res = await this.journalCall('/api/journal/connect', 'POST', {
        platform: creds.platform || 'mt4',
        user: creds.accountNumber,
        password: creds.password,
        brokerName: creds.brokerName || 'MetaTrader Broker',
        serverName: creds.serverName || creds.host || '',
        host: creds.host || creds.serverName || '',
        port: creds.port || 443,
      });

      if (res?.success && res.sessionId) {
        const reconnected = !rt.wasMtConnected;
        const now = Date.now();
        rt.mtSessionId = String(res.sessionId);
        rt.wasMtConnected = true;
        rt.connectionStatus = 'connected';
        rt.reconnectAttempts = 0;
        rt.nextReconnectAtMs = 0;
        rt.liveCheckFailures = 0;
        rt.mtIsInvestor = typeof res.account?.isInvestor === 'boolean' ? res.account.isInvestor : undefined;
        rt.lastError = null;
        rt.lastSyncAtMs = now;
        rt.mtLastSymbolsFetchAtMs = now;
        this.lastActivityAtMs = now;
        if (reconnected) {
          rt.lastConnectedLogAtMs = now;
          this.storage.addLog(
            'info',
            `Terhubung ke ${creds.platform.toUpperCase()} #${creds.accountNumber}`,
            uid
          );
        }

        const [symRes, liveRes] = await Promise.all([
          this.journalCall(
            `/api/journal/symbols?sessionId=${encodeURIComponent(rt.mtSessionId)}`,
            'GET'
          ).catch(() => null),
          this.journalCall(
            `/api/journal/live?sessionId=${encodeURIComponent(rt.mtSessionId)}`,
            'GET'
          ).catch(() => null),
        ]);
        if (symRes?.success && Array.isArray(symRes.symbols)) {
          rt.mtBrokerSymbols = symRes.symbols;
        }
        if (liveRes?.success) {
          if (typeof liveRes.isInvestor === 'boolean') {
            rt.mtIsInvestor = liveRes.isInvestor;
          } else if (!liveRes.tradingAccessVerified && typeof res.account?.isInvestor !== 'boolean') {
            rt.mtIsInvestor = undefined;
          }
          const liveOpenCount = Array.isArray(liveRes.openTrades)
            ? liveRes.openTrades.length
            : rt.mtOpenTrades.length;
          this.applyLiveSummarySafely(rt, liveRes.summary, liveOpenCount);
          if (Array.isArray(liveRes.pendingOrders)) {
            this.syncRuntimePendingOrders(rt, liveRes.pendingOrders);
          }
          if (liveRes.openTradesOk && Array.isArray(liveRes.openTrades)) {
            this.inspectLiveOpenTradesDiff(
              uid,
              userState,
              rt,
              this.normalizeOpenTrades(liveRes.openTrades)
            );
          }
        }
        if (reconnected) {
          this.emitTradeEvent({
            type: 'broker_connected',
            eventId: `brk_conn_${uid}_${Math.floor(Date.now() / 60_000)}`,
            userId: uid,
            symbol: userState.activeChart?.symbolCode || 'BROKER',
            accountNumber: creds.accountNumber,
            platform: creds.platform,
            currency: rt.mtLastSummary?.currency || 'USD',
            reason: `Terhubung ke ${creds.platform.toUpperCase()} #${creds.accountNumber}`,
            timestampMs: Date.now(),
          });
          this.emit('reconnected', uid);
        }
        this.emit('userUpdated', uid);
        return true;
      }

      const delayMs = this.scheduleMtReconnectBackoff(rt);
      rt.lastError = res?.error || 'Gagal menghubungkan ke akun MetaTrader.';
      this.storage.addLog(
        'error',
        `${rt.lastError} (retry dalam ${Math.round(delayMs / 1000)} dtk)`,
        uid
      );
      this.emit('userUpdated', uid);
      return false;
    } catch (err: any) {
      const delayMs = this.scheduleMtReconnectBackoff(rt);
      rt.lastError = err?.message || 'Error koneksi MetaTrader';
      this.storage.addLog(
        'error',
        `${rt.lastError} (retry dalam ${Math.round(delayMs / 1000)} dtk)`,
        uid
      );
      this.emit('userUpdated', uid);
      return false;
    }
  }

  private resolveBrokerOrderSymbol(rt: MtUserRuntime, signalSymbolCode: string): string {
    const cleanCode = (signalSymbolCode || '').trim();
    if (!rt.mtBrokerSymbols || rt.mtBrokerSymbols.length === 0) return cleanCode;
    if (rt.mtBrokerSymbolsRef !== rt.mtBrokerSymbols || !rt.mtBrokerInfosCache || !rt.mtBrokerTradableCache) {
      rt.mtBrokerSymbolsRef = rt.mtBrokerSymbols;
      const rawMap = new Map<string, any>();
      const brokerInfos = rt.mtBrokerSymbols.map((item) => {
        if (item?.symbol) rawMap.set(item.symbol, item);
        return buildBrokerSymbolInfo(item);
      });
      rt.mtBrokerInfosCache = brokerInfos;
      rt.mtBrokerTradableCache = brokerInfos.filter((info) => {
        const raw = rawMap.get(info.brokerSymbol);
        return !raw || raw.tradeAllowed !== false;
      });
      rt.mtResolvedSymbolCache = new Map();
    }
    const cache = rt.mtResolvedSymbolCache!;
    const cached = cache.get(cleanCode);
    if (cached !== undefined) return cached;

    const matchedTradable = findAnySymbol(cleanCode, rt.mtBrokerTradableCache);
    const resolved =
      matchedTradable?.brokerSymbol ||
      findAnySymbol(cleanCode, rt.mtBrokerInfosCache)?.brokerSymbol ||
      cleanCode;
    if (cache.size >= 500) {
      cache.clear();
    }
    cache.set(cleanCode, resolved);
    return resolved;
  }

  private async fetchBrokerClosedTradeByTicket(
    rt: MtUserRuntime,
    ticket: string | number
  ): Promise<any | null> {
    if (!rt.mtSessionId) return null;
    try {
      const fromIso = new Date(Date.now() - 3 * 86_400_000).toISOString();
      const ordersRes = await this.journalCall(
        `/api/journal/orders?sessionId=${encodeURIComponent(rt.mtSessionId)}&from=${encodeURIComponent(fromIso)}`,
        'GET'
      ).catch(() => null);
      if (!ordersRes?.success || !Array.isArray(ordersRes.trades)) return null;
      const key = String(ticket);
      return ordersRes.trades.find((t: any) => String(t.ticket) === key) || null;
    } catch {
      return null;
    }
  }

  private async reconcilePendingOrderIntents(uid: string, userState: PersistedUserState, rt: MtUserRuntime) {
    const pendingIntents = this.storage.getPendingOrderIntents(uid);
    if (pendingIntents.length === 0 || !rt.mtOpenTradesVerified) return;

    let brokerClosedList: any[] = [];
    if (rt.mtSessionId) {
      const fromIso = new Date(Date.now() - 3 * 86_400_000).toISOString();
      const ordersRes = await this.journalCall(
        `/api/journal/orders?sessionId=${encodeURIComponent(rt.mtSessionId)}&from=${encodeURIComponent(fromIso)}`,
        'GET'
      ).catch(() => null);
      if (ordersRes?.success && Array.isArray(ordersRes.trades)) {
        brokerClosedList = ordersRes.trades;
      }
    }

    const knownTickets = new Set<string>();
    for (const rec of userState.records) {
      if (rec.ticket !== undefined && rec.ticket !== null) {
        knownTickets.add(String(rec.ticket));
      }
    }
    for (const oi of this.storage.getOrderIntentsForUser(uid)) {
      if (oi.status === 'sent' && oi.ticket) {
        knownTickets.add(String(oi.ticket));
      }
    }

    const signalsById = new Map<string, AutoSignalItem>(
      this.storage.getUserSignals(uid).map((s) => [s.id, s])
    );

    const matchesStrictFallbackTrade = (
      t: {
        symbol?: string;
        type?: string;
        lots?: number;
        openTime?: string | number;
        comment?: string;
      },
      intent: (typeof pendingIntents)[number],
      allowBrokerCloseCommentOnly: boolean
    ): boolean => {
      const rawComment = String(t.comment || '').trim();
      // Never hijack manual trades or orders carrying an explicit non-matching comment
      if (rawComment) {
        if (!allowBrokerCloseCommentOnly || !isBrokerAutoCloseCommentOnly(rawComment)) {
          return false;
        }
      }
      if (resolveCanonicalSymbolCode(t.symbol || '') !== resolveCanonicalSymbolCode(intent.brokerSymbol)) {
        return false;
      }
      if (String(t.type || '').toUpperCase() !== intent.side) {
        return false;
      }
      if (Math.abs(Number(t.lots || intent.lots) - intent.lots) >= 0.005) {
        return false;
      }
      const parsedOpen = parseTradeTimeSec(t.openTime);
      if (!parsedOpen || !parsedOpen.hasExplicitTimezone) {
        return false;
      }
      const openMs = parsedOpen.sec * 1000;
      // Tight execution window around intent creation so prior/later manual trades can never match
      return openMs >= intent.createdAtMs - 15_000 && openMs <= intent.createdAtMs + 45_000;
    };

    let changed = false;
    for (const intent of pendingIntents) {
      const cleanComment = intent.comment ? intent.comment.trim() : '';
      const intentSig = signalsById.get(intent.signalId);
      const parsedIntentComment = parseBotOrderComment(cleanComment);
      const existingRec = userState.records.find((r) => r.signalId === intent.signalId);
      const primaryIndicator =
        existingRec?.primaryIndicator ||
        intentSig?.primaryIndicator ||
        parsedIntentComment?.indicatorKey;
      const indicators =
        existingRec?.indicators ||
        intentSig?.indicators ||
        (primaryIndicator ? [primaryIndicator] : undefined);

      const matchesIntentComment = (tComment?: string): boolean => {
        const c = String(tComment || '').trim();
        if (!c) return false;
        if (cleanComment && (c === cleanComment || c.startsWith(`${cleanComment}[`) || c.startsWith(`${cleanComment} [`))) {
          return true;
        }
        return Boolean(intentSig && matchesBotOrderComment(c, intentSig));
      };

      const openMatch =
        rt.mtOpenTrades.find(
          (t) =>
            matchesIntentComment(t.comment) &&
            resolveCanonicalSymbolCode(t.symbol) === resolveCanonicalSymbolCode(intent.brokerSymbol) &&
            t.type.toUpperCase() === intent.side
        ) ||
        rt.mtOpenTrades.find(
          (t) =>
            !knownTickets.has(String(t.ticket)) &&
            matchesStrictFallbackTrade(t, intent, false)
        );

      if (openMatch) {
        const ticketStr = String(openMatch.ticket);
        knownTickets.add(ticketStr);
        this.storage.resolveOrderIntent(uid, intent.signalId, { status: 'sent', ticket: ticketStr });
        this.storage.upsertTradeRecord(uid, {
          signalId: intent.signalId,
          accountNumber: userState.mtCredentials?.accountNumber,
          platform: userState.mtCredentials?.platform,
          primaryIndicator,
          indicators,
          comment: cleanComment || openMatch.comment || (intentSig ? buildBotOrderComment(intentSig, 'vps') : ''),
          symbolCode: existingRec?.symbolCode || resolveCanonicalSymbolCode(intent.brokerSymbol) || intent.brokerSymbol,
          brokerSymbol: openMatch.symbol || intent.brokerSymbol,
          side: intent.side,
          timeframeLabel: existingRec?.timeframeLabel || intentSig?.timeframeLabel || parsedIntentComment?.timeframeLabel || '',
          lots: Number(openMatch.lots || intent.lots),
          ticket: openMatch.ticket,
          entryPrice: Number(openMatch.openPrice || existingRec?.entryPrice || 0),
          stopLoss: openMatch.stopLoss && openMatch.stopLoss > 0 ? openMatch.stopLoss : existingRec?.stopLoss ?? null,
          takeProfit: openMatch.takeProfit && openMatch.takeProfit > 0 ? openMatch.takeProfit : existingRec?.takeProfit ?? null,
          status: 'ordered',
          note: 'Order aktif dipulihkan pasca restart (idempotent)',
          createdAtMs: existingRec?.createdAtMs || intent.createdAtMs,
        });
        this.storage.setUserExecutionMeta(uid, { lastOrderAtMs: Date.now(), lastExecutionError: null });
        this.storage.addLog('info', `Rekonsiliasi restart: tiket #${ticketStr} sudah aktif di broker`, uid);
        changed = true;
        continue;
      }

      const closedMatch =
        brokerClosedList.find(
          (t) =>
            t?.ticket !== undefined &&
            matchesIntentComment(t?.comment) &&
            resolveCanonicalSymbolCode(t.symbol) === resolveCanonicalSymbolCode(intent.brokerSymbol) &&
            String(t.type || '').toUpperCase() === intent.side
        ) ||
        brokerClosedList.find(
          (t) =>
            t?.ticket !== undefined &&
            !knownTickets.has(String(t.ticket)) &&
            matchesStrictFallbackTrade(t, intent, true)
        );
      if (closedMatch) {
        const ticketStr = String(closedMatch.ticket);
        knownTickets.add(ticketStr);
        this.storage.resolveOrderIntent(uid, intent.signalId, { status: 'sent', ticket: ticketStr });
        this.storage.upsertTradeRecord(uid, {
          signalId: intent.signalId,
          accountNumber: userState.mtCredentials?.accountNumber,
          platform: userState.mtCredentials?.platform,
          primaryIndicator,
          indicators,
          comment: cleanComment || closedMatch.comment || (intentSig ? buildBotOrderComment(intentSig, 'vps') : ''),
          symbolCode: existingRec?.symbolCode || resolveCanonicalSymbolCode(intent.brokerSymbol) || intent.brokerSymbol,
          brokerSymbol: closedMatch.symbol || intent.brokerSymbol,
          side: intent.side,
          timeframeLabel: existingRec?.timeframeLabel || intentSig?.timeframeLabel || parsedIntentComment?.timeframeLabel || '',
          lots: Number(closedMatch.lots || intent.lots),
          ticket: closedMatch.ticket,
          entryPrice: Number(closedMatch.openPrice || existingRec?.entryPrice || 0),
          stopLoss: existingRec?.stopLoss ?? null,
          takeProfit: existingRec?.takeProfit ?? null,
          status: 'closed',
          note: 'Order terisi & sudah ditutup saat pemulihan restart',
          createdAtMs: existingRec?.createdAtMs || intent.createdAtMs,
          closedAtMs: Date.now(),
        });
        changed = true;
        continue;
      }

      // Expired in-flight intent from an abrupt crash before reaching broker: fail safely to guarantee zero duplicate resend
      if (Date.now() - intent.createdAtMs > 15_000) {
        const note = 'Eksekusi terhenti saat restart sebelum konfirmasi broker';
        this.storage.resolveOrderIntent(uid, intent.signalId, { status: 'failed', errorMessage: note });
        const existingRec = userState.records.find((r) => r.signalId === intent.signalId);
        this.storage.upsertTradeRecord(uid, {
          signalId: intent.signalId,
          symbolCode: existingRec?.symbolCode || resolveCanonicalSymbolCode(intent.brokerSymbol) || intent.brokerSymbol,
          brokerSymbol: intent.brokerSymbol,
          side: intent.side,
          timeframeLabel: existingRec?.timeframeLabel || '',
          lots: intent.lots,
          entryPrice: existingRec?.entryPrice || 0,
          stopLoss: existingRec?.stopLoss ?? null,
          takeProfit: existingRec?.takeProfit ?? null,
          status: 'failed',
          note,
          createdAtMs: existingRec?.createdAtMs || intent.createdAtMs,
        });
        changed = true;
      }
    }

    if (changed) {
      this.emit('userUpdated', uid);
    }
  }

  private async reconcileClosedTradesFromBroker(uid: string, userState: PersistedUserState, rt: MtUserRuntime) {
    if (!rt.mtOpenTradesVerified) return;
    const openSet = new Set(rt.mtOpenTrades.map((t) => String(t.ticket)));
    const pendingSet = rt.mtPendingTickets || new Set<string>();
    const closedRecords = userState.records.filter(
      (rec) =>
        rec.status === 'ordered' &&
        rec.ticket !== undefined &&
        !openSet.has(String(rec.ticket)) &&
        !pendingSet.has(String(rec.ticket)) &&
        !(isStopGridOrderComment(rec.comment) && !rt.mtPendingOrdersVerified) &&
        Date.now() - rec.createdAtMs > 8_000
    );
    if (closedRecords.length === 0) return;

    const fromIso = new Date(Date.now() - 3 * 86_400_000).toISOString();
    const ordersRes = rt.mtSessionId
      ? await this.journalCall(
          `/api/journal/orders?sessionId=${encodeURIComponent(rt.mtSessionId)}&from=${encodeURIComponent(fromIso)}`,
          'GET'
        ).catch(() => null)
      : null;
    const brokerClosedList: any[] = ordersRes?.success && Array.isArray(ordersRes.trades) ? ordersRes.trades : [];
    const byTicket = new Map<string, any>();
    for (const t of brokerClosedList) {
      if (t && t.ticket !== undefined) byTicket.set(String(t.ticket), t);
    }

    let changed = false;
    for (const rec of closedRecords) {
      const tKey = String(rec.ticket);
      const brokerTrade = byTicket.get(tKey);
      const entryPx = Number(brokerTrade?.openPrice || rec.entryPrice || 0);
      const exitPx = Number(brokerTrade?.closePrice || 0);
      const profitVal =
        typeof brokerTrade?.netProfit === 'number'
          ? brokerTrade.netProfit
          : typeof brokerTrade?.profit === 'number'
            ? brokerTrade.profit
            : undefined;
      const commentLower = String(brokerTrade?.comment || '').toLowerCase();
      const tol = entryPx > 0 ? entryPx * 0.0008 : 0.5;

      let eventType: VpsTradeEventType = 'order_closed_manual';
      let note = 'Posisi sudah tertutup di MetaTrader';
      const fmtHitPx = (v: number | null | undefined): string => {
        const n = Number(v || 0);
        if (!Number.isFinite(n) || n <= 0) return '-';
        const symUp = String(brokerTrade?.symbol || rec.brokerSymbol || rec.symbolCode || '').toUpperCase();
        const dec = symUp.includes('JPY') ? 3 : /XAU|XAG|GOLD|BTC|ETH|US30|NAS|SPX/.test(symUp) ? 2 : 5;
        return String(Number(n.toFixed(dec)));
      };
      if (
        commentLower.includes('[tp') ||
        commentLower.includes('tp]') ||
        (rec.takeProfit && exitPx > 0 && Math.abs(exitPx - rec.takeProfit) <= tol)
      ) {
        eventType = 'order_tp_hit';
        note = `Take Profit tersentuh di broker (${fmtHitPx(exitPx || rec.takeProfit)})`;
      } else if (
        commentLower.includes('[sl') ||
        commentLower.includes('sl]') ||
        (rec.stopLoss && exitPx > 0 && Math.abs(exitPx - rec.stopLoss) <= tol)
      ) {
        eventType = 'order_sl_hit';
        note = `Stop Loss tersentuh di broker (${fmtHitPx(exitPx || rec.stopLoss)})`;
      }

      this.storage.upsertTradeRecord(uid, {
        ...rec,
        status: 'closed',
        closedAtMs: Date.now(),
        note,
      });
      changed = true;

      this.emitTradeEvent({
        type: eventType,
        eventId: `ord_close_${uid}_${tKey}`,
        userId: uid,
        symbol: rec.symbolCode,
        brokerSymbol: brokerTrade?.symbol || rec.brokerSymbol,
        side: rec.side,
        lots: Number(brokerTrade?.lots || rec.lots),
        ticket: rec.ticket,
        entryPrice: entryPx > 0 ? entryPx : rec.entryPrice,
        exitPrice: exitPx > 0 ? exitPx : undefined,
        profit: profitVal,
        stopLoss: rec.stopLoss,
        takeProfit: rec.takeProfit,
        accountNumber: userState.mtCredentials?.accountNumber,
        platform: userState.mtCredentials?.platform,
        currency: rt.mtLastSummary?.currency || 'USD',
        reason: note,
        timestampMs: Date.now(),
      });
    }

    if (changed) {
      this.emit('userUpdated', uid);
    }
  }

  private async closeMtTicket(
    uid: string,
    userState: PersistedUserState,
    rt: MtUserRuntime,
    ticket: string | number,
    reasonNote: string
  ): Promise<boolean> {
    if (!rt.mtSessionId) return false;
    const res = await this.journalCall('/api/journal/order/close', 'POST', {
      sessionId: rt.mtSessionId,
      ticket,
    }).catch(() => null);

    if (res?.success) {
      rt.mtIsInvestor = false;
      const key = String(ticket);
      const brokerClosed = await this.fetchBrokerClosedTradeByTicket(rt, ticket);
      const snapshotPrev = rt.prevOpenTradesMap.get(key);
      let matchedRec: MtAutoTradeRecord | undefined;

      for (const rec of userState.records) {
        if (String(rec.ticket) === key && rec.status === 'ordered') {
          matchedRec = rec;
          this.storage.upsertTradeRecord(uid, {
            ...rec,
            status: 'closed',
            closedAtMs: Date.now(),
            note: reasonNote,
          });
        }
      }
      rt.mtOpenTrades = rt.mtOpenTrades.filter((t) => String(t.ticket) !== key);
      rt.prevOpenTradesMap.delete(key);
      this.storage.addLog('info', `Auto-Close tiket #${key}: ${reasonNote}`, uid);

      const entryPrice = Number(brokerClosed?.openPrice || matchedRec?.entryPrice || snapshotPrev?.openPrice || 0);
      const exitPrice = Number(brokerClosed?.closePrice || res.closePrice || res.price || 0);
      const profit =
        typeof brokerClosed?.netProfit === 'number'
          ? brokerClosed.netProfit
          : typeof brokerClosed?.profit === 'number'
            ? brokerClosed.profit
            : typeof res.profit === 'number'
              ? res.profit
              : snapshotPrev?.profit;

      this.emitTradeEvent({
        type: 'order_closed_auto',
        eventId: `ord_autoclose_${uid}_${key}`,
        userId: uid,
        symbol: matchedRec?.symbolCode || resolveCanonicalSymbolCode(snapshotPrev?.symbol || '') || snapshotPrev?.symbol || 'SYMBOL',
        brokerSymbol: brokerClosed?.symbol || matchedRec?.brokerSymbol || snapshotPrev?.symbol,
        side: matchedRec?.side || (snapshotPrev?.type === 'SELL' ? 'SELL' : 'BUY'),
        lots: Number(brokerClosed?.lots || matchedRec?.lots || snapshotPrev?.lots || 0) || undefined,
        ticket,
        entryPrice: entryPrice > 0 ? entryPrice : undefined,
        exitPrice: exitPrice > 0 ? exitPrice : undefined,
        profit: typeof profit === 'number' && Number.isFinite(profit) ? profit : undefined,
        stopLoss: matchedRec?.stopLoss ?? snapshotPrev?.stopLoss ?? null,
        takeProfit: matchedRec?.takeProfit ?? snapshotPrev?.takeProfit ?? null,
        accountNumber: userState.mtCredentials?.accountNumber,
        platform: userState.mtCredentials?.platform,
        currency: rt.mtLastSummary?.currency || 'USD',
        reason: reasonNote,
        timestampMs: Date.now(),
      });

      this.emit('userUpdated', uid);
      return true;
    }
    return false;
  }

  private getTargetTpForSignal(sig: AutoSignalItem): number {
    if (sig.tp3Enabled !== false && sig.tp3Price > 0) return roundPriceDecimals(sig.tp3Price, sig.decimals);
    if (sig.tp2Enabled !== false && sig.tp2Price > 0) return roundPriceDecimals(sig.tp2Price, sig.decimals);
    if (sig.tp1Enabled !== false && sig.tp1Price > 0) return roundPriceDecimals(sig.tp1Price, sig.decimals);
    return 0;
  }

  private getTargetSlForSignal(
    userState: PersistedUserState,
    sig: AutoSignalItem,
    stratSlEnabled?: boolean
  ): number {
    const slEnabled =
      typeof stratSlEnabled === 'boolean'
        ? stratSlEnabled
        : getStrategyBotRules(
            userState.indicatorConfig,
            sig.primaryIndicator,
            userState.autoTradeConfig
          ).slEnabled;
    if (!slEnabled || sig.slEnabled === false || sig.slPrice <= 0) {
      return 0;
    }
    return roundPriceDecimals(sig.slPrice, sig.decimals);
  }

  private async executeSignalForUser(
    uid: string,
    userState: PersistedUserState,
    rt: MtUserRuntime,
    sig: AutoSignalItem,
    livePx: number,
    setupKey: string
  ) {
    if (!rt.mtSessionId || rt.mtIsInvestor) return;
    if (!Number.isFinite(livePx) || livePx <= 0) return;
    if (sig.isClosed || sig.status !== 'RUNNING' || !sig.activatedAtSec) return;
    if (!this.matchesUserSignalScope(userState, sig)) return;
    const cfg = userState.autoTradeConfig;
    const stratSlTp = getStrategySlTpConfig(
      userState.indicatorConfig,
      sig.primaryIndicator,
      userState.slTpConfig,
      sig.symbolCode
    );
    const stratBotRules = getStrategyBotRules(
      userState.indicatorConfig,
      sig.primaryIndicator,
      cfg
    );
    const syncedSigBase = applySignalSlTpConfig(sig, stratSlTp);
    if (rt.mtBrokerSymbols.length === 0) {
      await this.ensureBrokerSymbolsLoaded(rt, false);
    }
    if (!this.storage.getUserState(uid).autoTradeConfig.enabled) {
      return;
    }
    const brokerSym = this.resolveBrokerOrderSymbol(rt, syncedSigBase.symbolCode);
    const brokerMeta = this.getBrokerSymbolMetaForUser(uid, brokerSym);
    const brokerDecimals =
      typeof brokerMeta?.digits === 'number' && Number.isFinite(brokerMeta.digits) && brokerMeta.digits >= 0 && brokerMeta.digits <= 8
        ? Math.round(brokerMeta.digits)
        : syncedSigBase.decimals;
    const brokerPipSize =
      typeof brokerMeta?.pipSize === 'number' && Number.isFinite(brokerMeta.pipSize) && brokerMeta.pipSize > 0
        ? brokerMeta.pipSize
        : syncedSigBase.pipSize;
    const syncedSig =
      brokerDecimals !== syncedSigBase.decimals || brokerPipSize !== syncedSigBase.pipSize
        ? { ...syncedSigBase, decimals: brokerDecimals, pipSize: brokerPipSize }
        : syncedSigBase;
    const adaptiveSlippage = computeAdaptiveBrokerSlippagePoints(brokerMeta, brokerSym);

    const pipUnit = getPipMultiplier(
      syncedSig.symbolCode,
      syncedSig.decimals,
      syncedSig.pipSize,
      undefined,
      livePx
    );
    const dir = syncedSig.side === 'BUY' ? 1 : -1;
    const minPrice = Math.pow(10, -Math.max(0, Math.min(8, Math.round(syncedSig.decimals || 2))));
    const baseSl = this.getTargetSlForSignal(userState, syncedSig, stratBotRules.slEnabled);
    const stopLoss =
      baseSl > 0 && syncedSig.customSlPips && syncedSig.customSlPips > 0
        ? roundPriceDecimals(Math.max(minPrice, livePx - dir * syncedSig.customSlPips * pipUnit), syncedSig.decimals)
        : baseSl;
    const baseTp = this.getTargetTpForSignal(syncedSig);
    const activeCustomTpPips =
      syncedSig.tp3Enabled !== false && syncedSig.tp3Price > 0
        ? syncedSig.customTp3Pips
        : syncedSig.tp2Enabled !== false && syncedSig.tp2Price > 0
          ? syncedSig.customTp2Pips
          : syncedSig.tp1Enabled !== false && syncedSig.tp1Price > 0
            ? syncedSig.customTp1Pips
            : null;
    const takeProfit =
      baseTp > 0 && activeCustomTpPips && activeCustomTpPips > 0
        ? roundPriceDecimals(Math.max(minPrice, livePx + dir * activeCustomTpPips * pipUnit), syncedSig.decimals)
        : baseTp;

    const isBuy = syncedSig.side === 'BUY';
    const invalidSl = stopLoss > 0 && (isBuy ? stopLoss >= livePx : stopLoss <= livePx);
    const invalidTp = takeProfit > 0 && (isBuy ? takeProfit <= livePx : takeProfit >= livePx);
    const comment = buildBotOrderComment(syncedSig, 'vps');

    // Institutional Entry Protection (News Filter, HMR Guard, Wide Spread / SL-Ratio Guard, & Sideways Market Filter)
    // Evaluated BEFORE acquiring order intent lock or closing opposite open positions
    if (
      !invalidSl &&
      !invalidTp &&
      (stratBotRules.newsFilterEnabled ||
        stratBotRules.hmrFilterEnabled ||
        stratBotRules.spreadFilterEnabled ||
        stratBotRules.sidewaysFilterEnabled)
    ) {
      const mdQuote = this.marketData.getBrokerBidAsk(uid, brokerSym, 25_000);
      const cachedQuote = this.brokerQuoteCache.get(`${uid}::${brokerSym}`);
      const freshQuote =
        cachedQuote && Date.now() - cachedQuote.updatedAtMs <= 25_000 ? cachedQuote : null;
      const bidPx = mdQuote?.bid || freshQuote?.bid || 0;
      const askPx = mdQuote?.ask || freshQuote?.ask || 0;
      const spreadPx =
        bidPx > 0 && askPx > bidPx
          ? askPx - bidPx
          : mdQuote?.spread || freshQuote?.spread || 0;

      const economicEvents =
        stratBotRules.newsFilterEnabled || stratBotRules.hmrFilterEnabled
          ? await this.getInstitutionalEconomicEvents()
          : [];

      let guardCandles: Candle[] | undefined;
      if (stratBotRules.sidewaysFilterEnabled) {
        const candleSource = normalizeVpsSource(undefined, syncedSig.symbolId);
        const candleCleanCode = normalizeSymbolCodeForSource(
          candleSource,
          syncedSig.symbolCode,
          syncedSig.symbolCode
        );
        const candleTfUser = candleSource === 'broker' ? uid : undefined;
        let candleSeries = this.marketData.getSeriesIfLoaded(
          candleSource,
          candleCleanCode,
          syncedSig.timeframeSec,
          candleTfUser
        );
        const needsPartialRefresh = Boolean(
          candleSeries && candleSeries.candles.length >= 20 && candleSeries.candles.length < 30
        );
        candleSeries =
          (await this.marketData
            .ensureSeriesLoaded({
              source: candleSource,
              symbolCode: candleCleanCode,
              granularity: syncedSig.timeframeSec,
              userId: candleTfUser,
              forceRefresh: needsPartialRefresh,
            })
            .catch(() => undefined)) || candleSeries;

        if (candleSource === 'broker' && (!candleSeries || candleSeries.candles.length < 30)) {
          const tvCleanCode = normalizeSymbolCodeForSource(
            'tradingview',
            syncedSig.symbolCode,
            syncedSig.symbolCode
          );
          let tvSeries = this.marketData.getSeriesIfLoaded(
            'tradingview',
            tvCleanCode,
            syncedSig.timeframeSec
          );
          tvSeries =
            (await this.marketData
              .ensureSeriesLoaded({
                source: 'tradingview',
                symbolCode: tvCleanCode,
                granularity: syncedSig.timeframeSec,
                forceRefresh: Boolean(
                  tvSeries && tvSeries.candles.length >= 20 && tvSeries.candles.length < 30
                ),
              })
              .catch(() => undefined)) || tvSeries;
          if (tvSeries && tvSeries.candles.length > (candleSeries?.candles.length ?? 0)) {
            candleSeries = tvSeries;
          }
        }
        guardCandles = candleSeries?.candles;
      }

      const sessionObj: JournalAccountSession = {
        sessionId: rt.mtSessionId,
        accountNumber: userState.mtCredentials?.accountNumber || uid,
        platform: userState.mtCredentials?.platform === 'mt5' ? 'mt5' : 'mt4',
        brokerName: userState.mtCredentials?.brokerName || 'MetaTrader Broker',
        serverName: userState.mtCredentials?.serverName || '',
        companyName: rt.mtLastSummary?.companyName || userState.mtCredentials?.brokerName || '',
        isInvestor: Boolean(rt.mtIsInvestor),
        host: userState.mtCredentials?.host || '',
        port: userState.mtCredentials?.port || 443,
        connectedAt: Date.now(),
      };
      const summaryObj: JournalAccountSummary | null = rt.mtLastSummary
        ? {
            balance: Number(rt.mtLastSummary.balance || 0),
            equity: Number(rt.mtLastSummary.equity || 0),
            currency: rt.mtLastSummary.currency || 'USD',
            freeMargin: Number(rt.mtLastSummary.freeMargin ?? rt.mtLastSummary.equity ?? 0),
            margin: Number(rt.mtLastSummary.margin || 0),
            marginLevel: 0,
            profit: 0,
            leverage: Number(rt.mtLastSummary.leverage || 100),
            credit: 0,
            companyName: rt.mtLastSummary.companyName,
          }
        : null;
      const openTradesForGuard: JournalTrade[] = rt.mtOpenTrades.map((t) => ({
        ticket: t.ticket,
        symbol: t.symbol,
        type: t.type,
        lots: Number(t.lots || 0),
        openPrice: Number(t.openPrice || 0),
        closePrice: 0,
        openTime: String(t.openTime || ''),
        closeTime: '',
        stopLoss: t.stopLoss,
        takeProfit: t.takeProfit,
        profit: Number(t.profit || 0),
        commission: 0,
        swap: 0,
        netProfit: Number(t.profit || 0),
        comment: t.comment,
        state: 'open',
      }));

      const guardResult = evaluateInstitutionalEntryGuard({
        symbolCode: syncedSig.symbolCode,
        brokerSymbol: brokerSym,
        decimals: syncedSig.decimals,
        pipSize: syncedSig.pipSize,
        timeframeLabel: syncedSig.timeframeLabel,
        candles: guardCandles,
        entryPrice: livePx,
        stopLoss: stopLoss > 0 ? stopLoss : null,
        bid: bidPx,
        ask: askPx,
        spreadPrice: spreadPx,
        spreadPoints: brokerMeta?.spread,
        session: sessionObj,
        summary: summaryObj,
        openTrades: openTradesForGuard,
        economicEvents,
        rules: stratBotRules,
      });

      if (!guardResult.allowed) {
        const nowGuardMs = Date.now();
        const holdKey = `${uid}::${sig.id}`;
        this.guardHoldMap.set(holdKey, {
          lastEvalAtMs: nowGuardMs,
          lastLogAtMs: nowGuardMs,
          lastCode: guardResult.reasonCode,
        });
        const existingRec = userState.records.find((r) => r.signalId === sig.id);
        if (
          existingRec &&
          existingRec.status === 'skipped' &&
          String(existingRec.note || '').startsWith('[Filter Institusi]')
        ) {
          this.storage.deleteTradeRecord(uid, sig.id);
          this.emit('userUpdated', uid);
        }
        return;
      }
    }

    const lock = this.storage.acquireOrderIntentLock({
      userId: uid,
      signalId: sig.id,
      setupKey,
      comment,
      brokerSymbol: brokerSym,
      side: sig.side,
      lots: stratBotRules.lotSize,
    });
    if (!lock.acquired) {
      return;
    }

    if (invalidSl || invalidTp) {
      const reason = invalidSl
        ? 'Dilewati: harga market melewati SL sinyal'
        : 'Dilewati: harga market melewati target TP sinyal';
      this.storage.resolveOrderIntent(uid, sig.id, { status: 'failed', errorMessage: reason });
      this.storage.upsertTradeRecord(uid, {
        signalId: sig.id,
        accountNumber: userState.mtCredentials?.accountNumber,
        platform: userState.mtCredentials?.platform,
        primaryIndicator: sig.primaryIndicator,
        indicators: sig.indicators,
        comment,
        symbolCode: sig.symbolCode,
        brokerSymbol: brokerSym,
        side: sig.side,
        timeframeLabel: sig.timeframeLabel,
        lots: stratBotRules.lotSize,
        entryPrice: livePx,
        stopLoss: stopLoss > 0 ? stopLoss : null,
        takeProfit: takeProfit > 0 ? takeProfit : null,
        status: 'skipped',
        note: reason,
        createdAtMs: Date.now(),
      });
      this.emit('userUpdated', uid);
      return;
    }

    const targetCanon = resolveCanonicalSymbolCode(sig.symbolCode);
    if (stratBotRules.autoCloseOnOppositeSignal) {
      const allSignals = this.storage.getUserSignals(uid);
      const signalsById = new Map<string, AutoSignalItem>(allSignals.map((s) => [s.id, s]));
      const oppTrades = rt.mtOpenTrades.filter((t) => {
        if (resolveCanonicalSymbolCode(t.symbol) !== targetCanon) return false;
        if (t.type.toUpperCase() === sig.side) return false;
        const ownership = this.resolveOpenTradeOwnership(t, userState.records, signalsById);
        return Boolean(ownership && ownership.indicatorKey === sig.primaryIndicator);
      });
      for (const opp of oppTrades) {
        if (!this.storage.getUserState(uid).autoTradeConfig.enabled) {
          this.storage.resolveOrderIntent(uid, sig.id, {
            status: 'failed',
            errorMessage: 'Robot Auto-Trade dinonaktifkan sebelum order dikirim',
          });
          return;
        }
        await this.closeMtTicket(
          uid,
          this.storage.getUserState(uid),
          rt,
          opp.ticket,
          `Auto-close lawan sinyal ${sig.side} ${sig.timeframeLabel}`
        );
      }
    }

    if (!this.storage.getUserState(uid).autoTradeConfig.enabled) {
      this.storage.resolveOrderIntent(uid, sig.id, {
        status: 'failed',
        errorMessage: 'Robot Auto-Trade dinonaktifkan sebelum order dikirim',
      });
      return;
    }

    // Persist in-flight pending record BEFORE sending network order so restart recovers cleanly
    this.storage.upsertTradeRecord(uid, {
      signalId: sig.id,
      accountNumber: userState.mtCredentials?.accountNumber,
      platform: userState.mtCredentials?.platform,
      primaryIndicator: sig.primaryIndicator,
      indicators: sig.indicators,
      comment,
      symbolCode: sig.symbolCode,
      brokerSymbol: brokerSym,
      side: sig.side,
      timeframeLabel: sig.timeframeLabel,
      lots: stratBotRules.lotSize,
      entryPrice: livePx,
      stopLoss: stopLoss > 0 ? stopLoss : null,
      takeProfit: takeProfit > 0 ? takeProfit : null,
      status: 'pending',
      note: 'Mengirim order ke MetaTrader...',
      createdAtMs: Date.now(),
    });

    let appliedSl = stopLoss;
    let appliedTp = takeProfit;
    const sendOrderOnce = () => {
      if (!this.storage.getUserState(uid).autoTradeConfig.enabled) {
        return Promise.resolve({
          success: false,
          error: 'Robot Auto-Trade dinonaktifkan sebelum order dikirim',
        });
      }
      return this.journalCall('/api/journal/order/send', 'POST', {
        sessionId: rt.mtSessionId,
        symbol: brokerSym,
        operation: sig.side,
        volume: stratBotRules.lotSize,
        marketPriceHint: livePx,
        slippage: adaptiveSlippage,
        ...(stopLoss > 0 ? { stopLoss } : {}),
        ...(takeProfit > 0 ? { takeProfit } : {}),
        comment,
      }).catch((err: any) => ({ success: false, error: err?.message }));
    };

    let res = await sendOrderOnce();

    if (!res?.success) {
      const errLow = String(res?.error || '').toLowerCase();
      const isDeadSession =
        Boolean(res?.sessionExpired) ||
        (errLow.includes('client with id') && errLow.includes('not found')) ||
        errLow.includes('client not found') ||
        errLow.includes('session not found') ||
        errLow.includes('kedaluwarsa');
      const isRateLim =
        Boolean(res?.rateLimited) ||
        errLow.includes('rate limit') ||
        errLow.includes('rate_limit') ||
        errLow.includes('too many requests');

      if (isDeadSession) {
        const reconnected = await this.ensureMtSessionConnected(uid, {
          bypassBackoff: true,
          forceVerify: true,
        });
        if (reconnected && rt.mtSessionId) {
          res = await sendOrderOnce();
        }
      } else if (isRateLim) {
        await new Promise((r) => setTimeout(r, 1500));
        res = await sendOrderOnce();
      }
    }

    if (
      !res?.success &&
      (stopLoss > 0 || takeProfit > 0) &&
      isEcnStopsRejectedError(res?.error) &&
      this.storage.getUserState(uid).autoTradeConfig.enabled
    ) {
      const rawRes = await this.journalCall('/api/journal/order/send', 'POST', {
        sessionId: rt.mtSessionId,
        symbol: brokerSym,
        operation: sig.side,
        volume: stratBotRules.lotSize,
        marketPriceHint: livePx,
        slippage: adaptiveSlippage,
        comment,
      }).catch(() => null);
      if (rawRes?.success && rawRes.ticket !== undefined) {
        res = rawRes;
        let modRes = await this.journalCall('/api/journal/order/modify', 'POST', {
          sessionId: rt.mtSessionId,
          ticket: rawRes.ticket,
          symbol: rawRes.symbol || brokerSym,
          stopLoss: stopLoss > 0 ? stopLoss : 0,
          takeProfit: takeProfit > 0 ? takeProfit : 0,
        }).catch(() => null);
        if (!modRes?.success) {
          await new Promise((r) => setTimeout(r, 500));
          modRes = await this.journalCall('/api/journal/order/modify', 'POST', {
            sessionId: rt.mtSessionId,
            ticket: rawRes.ticket,
            symbol: rawRes.symbol || brokerSym,
            stopLoss: stopLoss > 0 ? stopLoss : 0,
            takeProfit: takeProfit > 0 ? takeProfit : 0,
          }).catch(() => null);
        }
        if (!modRes?.success) {
          appliedSl = 0;
          appliedTp = 0;
        }
      } else if (rawRes && !rawRes.success) {
        res = rawRes;
      }
    }

    if (!res?.success) {
      const errMsg = res?.error || 'Gagal mengirim order VPS ke MetaTrader';
      if (res?.isReadOnlyInvestor) rt.mtIsInvestor = true;
      this.storage.resolveOrderIntent(uid, sig.id, { status: 'failed', errorMessage: errMsg });
      this.storage.setUserExecutionMeta(uid, { lastExecutionError: errMsg });
      this.storage.upsertTradeRecord(uid, {
        signalId: sig.id,
        accountNumber: userState.mtCredentials?.accountNumber,
        platform: userState.mtCredentials?.platform,
        primaryIndicator: sig.primaryIndicator,
        indicators: sig.indicators,
        comment,
        symbolCode: sig.symbolCode,
        brokerSymbol: brokerSym,
        side: sig.side,
        timeframeLabel: sig.timeframeLabel,
        lots: stratBotRules.lotSize,
        entryPrice: livePx,
        stopLoss: stopLoss > 0 ? stopLoss : null,
        takeProfit: takeProfit > 0 ? takeProfit : null,
        status: 'failed',
        note: errMsg,
        createdAtMs: Date.now(),
      });
      this.storage.addLog('error', `Gagal order ${sig.side} ${brokerSym}: ${errMsg}`, uid);
      this.emitTradeEvent({
        type: 'order_failed',
        eventId: `ord_fail_${uid}_${sig.id}_${Math.floor(Date.now() / 10_000)}`,
        userId: uid,
        symbol: sig.symbolCode,
        brokerSymbol: brokerSym,
        side: sig.side,
        lots: stratBotRules.lotSize,
        entryPrice: livePx,
        stopLoss: stopLoss > 0 ? stopLoss : null,
        takeProfit: takeProfit > 0 ? takeProfit : null,
        accountNumber: userState.mtCredentials?.accountNumber,
        platform: userState.mtCredentials?.platform,
        currency: rt.mtLastSummary?.currency || 'USD',
        reason: errMsg,
        timestampMs: Date.now(),
      });
      this.emit('userUpdated', uid);
      return;
    }

    rt.mtIsInvestor = false;
    const execPx = res.price && res.price > 0 ? Number(res.price) : livePx;
    const execSym = res.symbol || brokerSym;
    const slLabel = appliedSl > 0 ? `SL ${appliedSl.toFixed(syncedSig.decimals)}` : 'SL Off';
    const tpLabel = appliedTp > 0 ? `TP ${appliedTp.toFixed(syncedSig.decimals)}` : 'TP Off';
    const nowMs = Date.now();

    this.storage.resolveOrderIntent(uid, sig.id, {
      status: 'sent',
      ticket: res.ticket !== undefined ? String(res.ticket) : null,
      errorMessage: null,
    });
    this.storage.setUserExecutionMeta(uid, { lastOrderAtMs: nowMs, lastExecutionError: null });
    this.storage.upsertTradeRecord(uid, {
      signalId: sig.id,
      accountNumber: userState.mtCredentials?.accountNumber,
      platform: userState.mtCredentials?.platform,
      primaryIndicator: sig.primaryIndicator,
      indicators: sig.indicators,
      comment,
      symbolCode: sig.symbolCode,
      brokerSymbol: execSym,
      side: sig.side,
      timeframeLabel: sig.timeframeLabel,
      lots: stratBotRules.lotSize,
      ticket: res.ticket,
      entryPrice: execPx,
      stopLoss: appliedSl > 0 ? appliedSl : null,
      takeProfit: appliedTp > 0 ? appliedTp : null,
      status: 'ordered',
      note: `VPS Auto · ${slLabel} · ${tpLabel}`,
      createdAtMs: nowMs,
    });
    const newOpenSnap: MtOpenTradeSnapshot = {
      ticket: res.ticket,
      symbol: execSym,
      type: sig.side,
      lots: stratBotRules.lotSize,
      openPrice: execPx,
      stopLoss: appliedSl > 0 ? appliedSl : 0,
      takeProfit: appliedTp > 0 ? appliedTp : 0,
      comment,
    };
    rt.mtOpenTrades.push(newOpenSnap);
    if (res.ticket !== undefined) {
      rt.prevOpenTradesMap.set(String(res.ticket), newOpenSnap);
    }
    this.lastActivityAtMs = nowMs;
    this.storage.addLog(
      'info',
      `Auto-Order ${sig.side} ${stratBotRules.lotSize.toFixed(2)} lot ${execSym} (#${res.ticket}) · ${slLabel} · ${tpLabel}`,
      uid
    );
    this.emitTradeEvent({
      type: 'order_opened',
      eventId: `ord_open_${uid}_${res.ticket ?? sig.id}`,
      userId: uid,
      symbol: sig.symbolCode,
      brokerSymbol: execSym,
      side: sig.side,
      lots: stratBotRules.lotSize,
      ticket: res.ticket,
      entryPrice: execPx,
      stopLoss: appliedSl > 0 ? appliedSl : null,
      takeProfit: appliedTp > 0 ? appliedTp : null,
      accountNumber: userState.mtCredentials?.accountNumber,
      platform: userState.mtCredentials?.platform,
      currency: rt.mtLastSummary?.currency || 'USD',
      reason: `Order dibuka oleh VPS Auto Trade (${sig.timeframeLabel})`,
      timestampMs: nowMs,
    });
    this.emit('userUpdated', uid);
  }

  private matchesUserSignalScope(userState: PersistedUserState, sig: AutoSignalItem): boolean {
    return isSignalMatchingUserConfig(sig, userState.signalScope, userState.indicatorConfig);
  }

  private isSignalQualifiedForAutoOrder(
    userState: PersistedUserState,
    sig: AutoSignalItem,
    armedAtSec: number,
    nowSec: number
  ): boolean {
    if (!isSignalQualifiedForAutoOrderWindow(sig, armedAtSec, nowSec)) {
      return false;
    }
    return this.matchesUserSignalScope(userState, sig);
  }

  public async tickAllArmedUsers(): Promise<void> {
    for (const uid of this.storage.getUserIds()) {
      const userState = this.storage.getUserState(uid);
      const hasCreds = Boolean(userState.mtCredentials?.accountNumber && userState.mtCredentials?.password);
      if (!hasCreds) continue;

      if (!userState.autoTradeConfig.enabled) {
        // Keep broker MT4/MT5 session alive & self-healing while Auto-Trade is stopped, without sending automated orders/modifies
        if (!this.busyUsers.has(uid)) {
          await this.ensureMtSessionConnected(uid);
        }
        const sgCfg = normalizeStopGridConfig(userState.stopGridConfig);
        const rt = this.runtimes.get(uid);
        const hasOpenSg = Boolean(rt?.mtOpenTrades.some((t) => isStopGridOrderComment(t.comment)));
        if (sgCfg.enabled || hasOpenSg) {
          await this.syncStopGridOnTick(uid);
        }
        continue;
      }

      await this.processSignalsForUser(uid, this.storage.getUserSignals(uid));
      await this.syncStopGridOnTick(uid);
    }
  }

  public getActiveOpenTradeUserIdsForSymbol(symbolCode?: string): string[] {
    const out: string[] = [];
    const targetCanon = symbolCode ? resolveCanonicalSymbolCode(symbolCode) : '';
    for (const [uid, rt] of this.runtimes.entries()) {
      if (!rt.mtSessionId || rt.mtIsInvestor || !rt.mtOpenTradesVerified || rt.mtOpenTrades.length === 0) {
        continue;
      }
      if (targetCanon) {
        const matches = rt.mtOpenTrades.some(
          (t) => resolveCanonicalSymbolCode(t.symbol || '') === targetCanon
        );
        if (!matches) continue;
      }
      out.push(uid);
    }
    return out;
  }

  public async syncOpenTradesOnTick(rawUserId: string): Promise<void> {
    if (!this.started) return;
    const uid = sanitizeVpsUserId(rawUserId);
    if (this.busyUsers.has(uid)) return;

    const rt = this.runtimes.get(uid);
    if (!rt || !rt.mtSessionId || rt.mtIsInvestor || !rt.mtOpenTradesVerified || rt.mtOpenTrades.length === 0) {
      return;
    }

    const nowMs = Date.now();
    const lastSync = this.lastTickSyncAtByUser.get(uid) || 0;
    if (nowMs - lastSync < 1200) return;

    const userState = this.storage.getUserState(uid);
    if (!userState.autoTradeConfig.enabled) return;
    const hasOpenTracked =
      userState.records.some((r) => r.status === 'ordered' && r.ticket !== undefined) ||
      rt.mtOpenTrades.some((t) => isBotOrderComment(t.comment));
    if (!hasOpenTracked) return;

    this.lastTickSyncAtByUser.set(uid, nowMs);
    this.busyUsers.add(uid);
    try {
      const signals = this.storage.getUserSignals(uid);
      const byId = new Map<string, AutoSignalItem>(signals.map((s) => [s.id, s]));
      await this.reconcileOppositeOpenTrades(uid, this.storage.getUserState(uid), rt, byId);
      await this.autoCloseOpenTradesOnNews(uid, this.storage.getUserState(uid), rt, byId);
      await this.reconcileOpenTradesSlTp(uid, this.storage.getUserState(uid), rt, byId);
    } catch {
      // ignore transient tick sync errors
    } finally {
      this.busyUsers.delete(uid);
      if (this.pendingUsers.has(uid)) {
        this.pendingUsers.delete(uid);
        setImmediate(() => {
          const latestSignals = this.storage.getUserSignals(uid);
          void this.processSignalsForUser(uid, latestSignals);
        });
      }
    }
  }

  private async ensureFreshBrokerQuotesForOpenTrades(
    uid: string,
    rt: MtUserRuntime,
    openSymbols: string[]
  ): Promise<void> {
    if (!rt.mtSessionId || openSymbols.length === 0) return;
    const nowMs = Date.now();
    const staleSymbols = openSymbols.filter((sym) => {
      const mdQuote = this.marketData.getBrokerBidAsk(uid, sym, 2500);
      if (mdQuote) return false;
      const cached = this.brokerQuoteCache.get(`${uid}::${sym}`);
      return !cached || nowMs - cached.updatedAtMs > 2500;
    });
    if (staleSymbols.length === 0) return;

    const lastFetch = this.lastQuoteFetchAtByUser.get(uid) || 0;
    if (nowMs - lastFetch < 1800) return;
    this.lastQuoteFetchAtByUser.set(uid, nowMs);

    const qRes = await this.journalCall(
      `/api/journal/quotes?sessionId=${encodeURIComponent(rt.mtSessionId)}&symbols=${encodeURIComponent(
        staleSymbols.slice(0, 12).join(',')
      )}`,
      'GET'
    ).catch(() => null);
    const list = qRes?.success && Array.isArray(qRes.quotes) ? qRes.quotes : [];
    const fetchedAt = Date.now();
    for (const q of list) {
      const sym = String(q?.symbol || '').trim();
      const bid = Number(q?.bid || 0);
      const ask = Number(q?.ask || 0);
      if (!sym || (bid <= 0 && ask <= 0)) continue;
      const resolvedBid = bid > 0 ? bid : ask;
      const resolvedAsk = ask > 0 ? ask : bid;
      const spread = resolvedBid > 0 && resolvedAsk > resolvedBid ? resolvedAsk - resolvedBid : 0;
      this.brokerQuoteCache.set(`${uid}::${sym}`, {
        bid: resolvedBid,
        ask: resolvedAsk,
        spread,
        updatedAtMs: fetchedAt,
      });
    }
  }

  private resolveClosingQuoteForOpenTrade(
    uid: string,
    openTrade: MtOpenTradeSnapshot,
    sig: AutoSignalItem
  ): { livePx: number; bidPrice: number; askPrice: number; spread: number } {
    const brokerSym = String(openTrade.symbol || '').trim();
    const mdQuote = brokerSym ? this.marketData.getBrokerBidAsk(uid, brokerSym, 20_000) : null;
    const cachedQuote = brokerSym ? this.brokerQuoteCache.get(`${uid}::${brokerSym}`) : undefined;
    const cachedValid =
      cachedQuote && Date.now() - cachedQuote.updatedAtMs <= 20_000 ? cachedQuote : null;

    const bidPrice = mdQuote?.bid || cachedValid?.bid || 0;
    const askPrice = mdQuote?.ask || cachedValid?.ask || 0;
    const spread =
      bidPrice > 0 && askPrice > bidPrice
        ? askPrice - bidPrice
        : mdQuote?.spread || cachedValid?.spread || 0;

    const source = normalizeVpsSource(undefined, sig.symbolId);
    const cleanCode = normalizeSymbolCodeForSource(source, sig.symbolCode, sig.symbolCode);
    const verifiedLive = this.marketData.getVerifiedLivePrice(
      source,
      cleanCode,
      source === 'broker' ? uid : undefined,
      35_000
    );
    const feedLivePx =
      (verifiedLive.ok && verifiedLive.price ? verifiedLive.price : 0) ||
      this.marketData.getLivePrice(source, cleanCode, source === 'broker' ? uid : undefined) ||
      0;

    const isBuy = sig.side === 'BUY';
    const livePx = (isBuy ? bidPrice || askPrice : askPrice || bidPrice) || feedLivePx;
    return {
      livePx,
      bidPrice,
      askPrice,
      spread,
    };
  }

  private async reconcileOpenTradesSlTp(
    uid: string,
    userState: PersistedUserState,
    rt: MtUserRuntime,
    byId: Map<string, AutoSignalItem>
  ): Promise<void> {
    if (!rt.mtSessionId || rt.mtIsInvestor || !rt.mtOpenTradesVerified) return;
    if (rt.mtOpenTrades.length === 0) return;

    const openByTicket = new Map<string, MtOpenTradeSnapshot>();
    const openSymbols = new Set<string>();
    for (const t of rt.mtOpenTrades) {
      if (t && t.ticket !== undefined) {
        openByTicket.set(String(t.ticket), t);
        if (t.symbol) openSymbols.add(String(t.symbol).trim());
      }
    }

    await this.ensureFreshBrokerQuotesForOpenTrades(uid, rt, Array.from(openSymbols));

    const allSignals = this.storage.getUserSignals(uid);
    const handledTickets = new Set<string>();

    const syncCandidate = async (
      rec: MtAutoTradeRecord | null,
      openTrade: MtOpenTradeSnapshot,
      sig: AutoSignalItem
    ) => {
      const ticketKey = String(openTrade.ticket);
      if (handledTickets.has(ticketKey)) return;
      handledTickets.add(ticketKey);

      const sym = openTrade.symbol || rec?.brokerSymbol || this.resolveBrokerOrderSymbol(rt, sig.symbolCode);
      const quote = this.resolveClosingQuoteForOpenTrade(uid, openTrade, sig);
      const brokerMeta = this.getBrokerSymbolMetaForUser(uid, sym);
      const brokerDecimals =
        typeof brokerMeta?.digits === 'number' && Number.isFinite(brokerMeta.digits) && brokerMeta.digits >= 0 && brokerMeta.digits <= 8
          ? Math.round(brokerMeta.digits)
          : sig.decimals;
      const brokerPipSize =
        typeof brokerMeta?.pipSize === 'number' && Number.isFinite(brokerMeta.pipSize) && brokerMeta.pipSize > 0
          ? brokerMeta.pipSize
          : sig.pipSize;
      const pipUnit = getPipMultiplier(
        sig.symbolCode,
        brokerDecimals,
        brokerPipSize,
        undefined,
        openTrade.openPrice && openTrade.openPrice > 0 ? openTrade.openPrice : sig.entryPrice
      );
      const adaptiveKey = `${uid}:${ticketKey}`;
      const adaptive = this.adaptiveStopDistByTicket.get(adaptiveKey);
      const adaptiveDist =
        adaptive && Date.now() - adaptive.updatedAtMs < 5 * 60_000 ? adaptive.dist : 0;
      const minStopDistance = Math.max(quote.spread, pipUnit * 0.35, adaptiveDist);

      const stratSlTp = getStrategySlTpConfig(
        userState.indicatorConfig,
        sig.primaryIndicator,
        userState.slTpConfig,
        sig.symbolCode
      );
      const stratBotRules = getStrategyBotRules(
        userState.indicatorConfig,
        sig.primaryIndicator || rec?.primaryIndicator,
        userState.autoTradeConfig
      );
      const patch = computeOpenOrderSlTpSyncPatch({
        signal: sig,
        slTpConfig: stratSlTp,
        autoTradeSlEnabled: stratBotRules.slEnabled,
        currentBrokerSl: openTrade.stopLoss,
        currentBrokerTp: openTrade.takeProfit,
        livePrice: quote.livePx,
        bidPrice: quote.bidPrice > 0 ? quote.bidPrice : undefined,
        askPrice: quote.askPrice > 0 ? quote.askPrice : undefined,
        minStopDistance,
        brokerOpenPrice: openTrade.openPrice,
        brokerDecimals,
        brokerPipSize,
      });
      if (!patch.shouldModify) return;

      const cooldownKey = `${uid}:${ticketKey}`;
      const prevAttempt = this.modifyAttemptCooldown.get(cooldownKey);
      if (
        prevAttempt &&
        prevAttempt.sl === patch.nextSl &&
        prevAttempt.tp === patch.nextTp &&
        Date.now() - prevAttempt.atMs < prevAttempt.retryAfterMs
      ) {
        return;
      }
      this.modifyAttemptCooldown.set(cooldownKey, {
        sl: patch.nextSl,
        tp: patch.nextTp,
        atMs: Date.now(),
        retryAfterMs: 12_000,
      });

      const modRes = await this.journalCall('/api/journal/order/modify', 'POST', {
        sessionId: rt.mtSessionId,
        ticket: openTrade.ticket,
        symbol: sym,
        stopLoss: patch.nextSl,
        takeProfit: patch.nextTp,
      }).catch(() => null);

      if (modRes?.success) {
        rt.mtIsInvestor = false;
        this.adaptiveStopDistByTicket.delete(adaptiveKey);
        this.modifyAttemptCooldown.set(cooldownKey, {
          sl: patch.nextSl,
          tp: patch.nextTp,
          atMs: Date.now(),
          retryAfterMs: 20_000,
        });
        openTrade.stopLoss = patch.nextSl;
        openTrade.takeProfit = patch.nextTp;
        rt.prevOpenTradesMap.set(ticketKey, { ...openTrade });

        const dec = patch.syncedSignal.decimals;
        const slLabel = patch.nextSl > 0 ? `SL ${patch.nextSl.toFixed(dec)}` : 'SL Off';
        const tpLabel = patch.nextTp > 0 ? `TP ${patch.nextTp.toFixed(dec)}` : 'TP Off';
        const nowMs = Date.now();

        if (rec) {
          this.storage.upsertTradeRecord(uid, {
            ...rec,
            ...(openTrade.openPrice && openTrade.openPrice > 0 ? { entryPrice: openTrade.openPrice } : {}),
            stopLoss: patch.nextSl > 0 ? patch.nextSl : null,
            takeProfit: patch.nextTp > 0 ? patch.nextTp : null,
            note: patch.beActivated
              ? `VPS BE Aktif · ${slLabel} · ${tpLabel}`
              : `VPS Sync · ${slLabel} · ${tpLabel}`,
          });
        }
        this.storage.addLog(
          'info',
          patch.beActivated
            ? `[BE Aktif] #${ticketKey} (${sym}): ${slLabel} · ${tpLabel}`
            : `Sync SL/TP #${ticketKey} (${sym}): ${slLabel} · ${tpLabel}`,
          uid
        );
        this.emitTradeEvent({
          type: 'order_sl_tp_modified',
          eventId: `ord_mod_${uid}_${ticketKey}_${patch.nextSl}_${patch.nextTp}`,
          userId: uid,
          symbol: sig.symbolCode,
          brokerSymbol: sym,
          side: sig.side,
          lots: Number(openTrade.lots || rec?.lots || stratBotRules.lotSize),
          ticket: openTrade.ticket,
          entryPrice: Number(openTrade.openPrice || rec?.entryPrice || 0),
          stopLoss: patch.nextSl > 0 ? patch.nextSl : null,
          takeProfit: patch.nextTp > 0 ? patch.nextTp : null,
          accountNumber: userState.mtCredentials?.accountNumber,
          platform: userState.mtCredentials?.platform,
          currency: rt.mtLastSummary?.currency || 'USD',
          reason: patch.beActivated
            ? `Break Even (BE) otomatis geser SL ke ${slLabel}`
            : `Target SL/TP disesuaikan otomatis (${slLabel}, ${tpLabel})`,
          timestampMs: nowMs,
        });
        this.emit('userUpdated', uid);
      } else if (modRes?.error) {
        if (modRes?.isReadOnlyInvestor) {
          rt.mtIsInvestor = true;
        }
        const errText = String(modRes.error || '');
        const isFrozenErr = /10029|frozen|beku|ditahan/i.test(errText);
        if (isEcnStopsRejectedError(errText)) {
          const prevDist = adaptiveDist > 0 ? adaptiveDist : Math.max(quote.spread, pipUnit * 0.5);
          const nextDist = Math.min(pipUnit * 20, prevDist + Math.max(pipUnit * 1.5, quote.spread * 0.5));
          this.adaptiveStopDistByTicket.set(adaptiveKey, {
            dist: nextDist,
            updatedAtMs: Date.now(),
          });
          this.modifyAttemptCooldown.set(cooldownKey, {
            sl: patch.nextSl,
            tp: patch.nextTp,
            atMs: Date.now(),
            retryAfterMs: 1200,
          });
        } else {
          this.modifyAttemptCooldown.set(cooldownKey, {
            sl: patch.nextSl,
            tp: patch.nextTp,
            atMs: Date.now(),
            retryAfterMs: isFrozenErr ? 15_000 : 8000,
          });
        }
        this.storage.addLog(
          'warn',
          `Gagal sync SL/TP #${ticketKey}: ${modRes.error}`,
          uid
        );
      }
    };

    for (const rec of [...userState.records]) {
      if (rec.status !== 'ordered' || rec.ticket === undefined) continue;
      const ticketKey = String(rec.ticket);
      const openTrade = openByTicket.get(ticketKey);
      if (!openTrade) continue;
      const sig = byId.get(rec.signalId);
      if (!sig) continue;
      await syncCandidate(rec, openTrade, sig);
    }

    for (const openTrade of rt.mtOpenTrades) {
      const ticketKey = String(openTrade.ticket);
      if (handledTickets.has(ticketKey)) continue;
      const comment = String(openTrade.comment || '');
      if (!isBotOrderComment(comment)) continue;
      const matchedSig = allSignals.find(
        (s) =>
          !s.isClosed &&
          matchesBotOrderComment(comment, s) &&
          isBrokerTradeConsistentWithSignal(openTrade, s)
      );
      if (matchedSig) {
        await syncCandidate(null, openTrade, matchedSig);
      }
    }
  }

  private resolveOpenTradeOwnership(
    openTrade: MtOpenTradeSnapshot,
    records: MtAutoTradeRecord[],
    signalsById: Map<string, AutoSignalItem>
  ): {
    indicatorKey: AutoSignalIndicatorKey;
    record: MtAutoTradeRecord | null;
    signal?: AutoSignalItem;
  } | null {
    const ticketKey = String(openTrade.ticket);
    let matchedRec: MtAutoTradeRecord | null = null;
    for (const rec of records) {
      if (rec.ticket === undefined || String(rec.ticket) !== ticketKey) continue;
      if (rec.manual) return null;
      if (rec.status === 'ordered' || !matchedRec) {
        matchedRec = rec;
      }
    }

    const comment = String(openTrade.comment || matchedRec?.comment || '');
    const parsedComment = parseBotOrderComment(comment);
    if (!matchedRec && !isBotOrderComment(comment)) {
      return null;
    }

    let matchedSig = matchedRec ? signalsById.get(matchedRec.signalId) : undefined;
    if (!matchedSig && isBotOrderComment(comment)) {
      for (const s of signalsById.values()) {
        if (
          matchesBotOrderComment(comment, s) &&
          isBrokerTradeConsistentWithSignal(openTrade as JournalTrade, s, matchedRec ?? undefined)
        ) {
          matchedSig = s;
          break;
        }
      }
    }

    const indicatorKey =
      matchedSig?.primaryIndicator ||
      matchedRec?.primaryIndicator ||
      parsedComment?.indicatorKey;
    if (!indicatorKey) return null;

    return {
      indicatorKey,
      record: matchedRec,
      signal: matchedSig,
    };
  }

  private async reconcileOppositeOpenTrades(
    uid: string,
    userState: PersistedUserState,
    rt: MtUserRuntime,
    signalsById: Map<string, AutoSignalItem>
  ): Promise<void> {
    if (!userState.autoTradeConfig.enabled || !rt.mtSessionId || rt.mtIsInvestor) return;
    if (!rt.mtOpenTradesVerified || rt.mtOpenTrades.length === 0) return;

    const nowMs = Date.now();
    const closedTickets = new Set<string>();
    const openCandidates: Array<{
      trade: MtOpenTradeSnapshot;
      ticketKey: string;
      canonSym: string;
      indicatorKey: AutoSignalIndicatorKey;
      record: MtAutoTradeRecord | null;
      signal?: AutoSignalItem;
    }> = [];

    for (const openTrade of [...rt.mtOpenTrades]) {
      const ticketKey = String(openTrade.ticket);
      const ownership = this.resolveOpenTradeOwnership(openTrade, userState.records, signalsById);
      if (!ownership) continue;

      const stratBotRules = getStrategyBotRules(
        userState.indicatorConfig,
        ownership.indicatorKey,
        userState.autoTradeConfig
      );
      if (!stratBotRules.autoCloseOnOppositeSignal) continue;

      if (
        ownership.signal &&
        ownership.signal.isClosed &&
        ownership.signal.closedReason === 'opposite_signal'
      ) {
        const cdKey = `${uid}::${ticketKey}`;
        const lastTry = this.oppositeCloseCooldown.get(cdKey) ?? 0;
        if (nowMs - lastTry < 10_000) continue;
        this.oppositeCloseCooldown.set(cdKey, nowMs);
        const closedOk = await this.closeMtTicket(
          uid,
          this.storage.getUserState(uid),
          rt,
          openTrade.ticket,
          `Auto-close lawan sinyal (${ownership.signal.timeframeLabel})`
        );
        if (closedOk) {
          closedTickets.add(ticketKey);
          this.oppositeCloseCooldown.delete(cdKey);
        }
        continue;
      }

      openCandidates.push({
        trade: openTrade,
        ticketKey,
        canonSym: resolveCanonicalSymbolCode(openTrade.symbol || ''),
        indicatorKey: ownership.indicatorKey,
        record: ownership.record,
        signal: ownership.signal,
      });
    }

    const bySymStrat = new Map<string, typeof openCandidates>();
    for (const cand of openCandidates) {
      if (closedTickets.has(cand.ticketKey) || !cand.canonSym) continue;
      const gKey = `${cand.canonSym}::${cand.indicatorKey}`;
      let arr = bySymStrat.get(gKey);
      if (!arr) {
        arr = [];
        bySymStrat.set(gKey, arr);
      }
      arr.push(cand);
    }

    for (const group of bySymStrat.values()) {
      if (group.length <= 1) continue;
      const hasBuy = group.some((c) => c.trade.type.toUpperCase() === 'BUY');
      const hasSell = group.some((c) => c.trade.type.toUpperCase() === 'SELL');
      if (!hasBuy || !hasSell) continue;

      const getOpenTsMs = (c: (typeof group)[number]) => {
        if (c.record?.createdAtMs) return c.record.createdAtMs;
        if (c.signal?.activatedAtSec) return c.signal.activatedAtSec * 1000;
        const parsedSec = parseTradeTimeSec(c.trade.openTime);
        if (parsedSec?.sec) return parsedSec.sec * 1000;
        if (c.signal?.createdAtSec) return c.signal.createdAtSec * 1000;
        return Number(c.trade.ticket) || 0;
      };

      const sorted = [...group].sort(
        (a, b) =>
          getOpenTsMs(b) - getOpenTsMs(a) ||
          (Number(b.trade.ticket) || 0) - (Number(a.trade.ticket) || 0)
      );
      const newest = sorted[0];
      const newestSide = newest.trade.type.toUpperCase();

      for (const older of sorted.slice(1)) {
        if (older.trade.type.toUpperCase() === newestSide) continue;
        if (!this.storage.getUserState(uid).autoTradeConfig.enabled) break;
        const cdKey = `${uid}::${older.ticketKey}`;
        const lastTry = this.oppositeCloseCooldown.get(cdKey) ?? 0;
        if (nowMs - lastTry < 10_000) continue;
        this.oppositeCloseCooldown.set(cdKey, nowMs);
        const closedOk = await this.closeMtTicket(
          uid,
          this.storage.getUserState(uid),
          rt,
          older.trade.ticket,
          `Auto-close posisi berlawanan (${newestSide} lebih baru aktif)`
        );
        if (closedOk) {
          this.oppositeCloseCooldown.delete(cdKey);
        }
      }
    }
  }

  private async autoCloseOpenTradesOnNews(
    uid: string,
    userState: PersistedUserState,
    rt: MtUserRuntime,
    signalsById: Map<string, AutoSignalItem>
  ): Promise<void> {
    if (!userState.autoTradeConfig.enabled || !rt.mtSessionId || rt.mtIsInvestor) return;
    if (!rt.mtOpenTradesVerified || rt.mtOpenTrades.length === 0) return;

    const openByTicket = new Map<string, MtOpenTradeSnapshot>(
      rt.mtOpenTrades.map((t) => [String(t.ticket), t])
    );

    const handledTickets = new Set<string>();
    const manualTickets = new Set<string>();
    const candidates: Array<{
      ticket: string | number;
      ticketKey: string;
      symbolCode: string;
      stratBotRules: ReturnType<typeof getStrategyBotRules>;
    }> = [];

    for (const rec of userState.records) {
      if (rec.ticket === undefined) continue;
      const ticketKey = String(rec.ticket);
      if (rec.manual) {
        manualTickets.add(ticketKey);
        handledTickets.add(ticketKey);
        continue;
      }
      if (rec.status !== 'ordered') continue;

      const openTrade = openByTicket.get(ticketKey);
      if (!openTrade) continue;
      handledTickets.add(ticketKey);

      const sig = signalsById.get(rec.signalId);
      const parsedComment = parseBotOrderComment(rec.comment || openTrade.comment);
      const indicatorKey =
        sig?.primaryIndicator || rec.primaryIndicator || parsedComment?.indicatorKey;
      const stratBotRules = getStrategyBotRules(
        userState.indicatorConfig,
        indicatorKey,
        userState.autoTradeConfig
      );
      if (!stratBotRules.newsFilterEnabled) continue;

      const symbolCode =
        rec.symbolCode ||
        sig?.symbolCode ||
        resolveCanonicalSymbolCode(openTrade.symbol || '') ||
        openTrade.symbol;
      candidates.push({
        ticket: rec.ticket,
        ticketKey,
        symbolCode,
        stratBotRules,
      });
    }

    for (const openTrade of rt.mtOpenTrades) {
      const ticketKey = String(openTrade.ticket);
      if (handledTickets.has(ticketKey) || manualTickets.has(ticketKey)) continue;
      const comment = String(openTrade.comment || '');
      if (!isBotOrderComment(comment)) continue;

      const parsedComment = parseBotOrderComment(comment);
      let matchedSig: AutoSignalItem | undefined;
      for (const s of signalsById.values()) {
        if (
          !s.isClosed &&
          matchesBotOrderComment(comment, s) &&
          isBrokerTradeConsistentWithSignal(openTrade as JournalTrade, s)
        ) {
          matchedSig = s;
          break;
        }
      }
      const indicatorKey = matchedSig?.primaryIndicator || parsedComment?.indicatorKey;
      const stratBotRules = getStrategyBotRules(
        userState.indicatorConfig,
        indicatorKey,
        userState.autoTradeConfig
      );
      if (!stratBotRules.newsFilterEnabled) continue;

      const symbolCode =
        matchedSig?.symbolCode ||
        resolveCanonicalSymbolCode(openTrade.symbol || '') ||
        openTrade.symbol;
      candidates.push({
        ticket: openTrade.ticket,
        ticketKey,
        symbolCode,
        stratBotRules,
      });
    }

    if (candidates.length === 0) return;

    const economicEvents = await this.getInstitutionalEconomicEvents();
    if (!economicEvents || economicEvents.length === 0) return;

    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    for (const cand of candidates) {
      if (!this.storage.getUserState(uid).autoTradeConfig.enabled) break;
      const cdKey = `${uid}::${cand.ticketKey}`;
      const lastTry = this.newsCloseCooldown.get(cdKey) ?? 0;
      if (nowMs - lastTry < 15_000) continue;

      const newsCheck = evaluateInstitutionalNewsFilter({
        symbolCode: cand.symbolCode,
        economicEvents,
        rules: cand.stratBotRules,
        nowSec,
      });
      if (!newsCheck.blocked) continue;

      this.newsCloseCooldown.set(cdKey, nowMs);
      const evLabel = newsCheck.matchedEvent
        ? `${newsCheck.matchedEvent.currency || newsCheck.matchedEvent.country} ${newsCheck.matchedEvent.title}`
        : cand.symbolCode;
      await this.closeMtTicket(
        uid,
        this.storage.getUserState(uid),
        rt,
        cand.ticket,
        `Auto-close Filter News: ${evLabel}`
      );
    }
  }

  public async processSignalsForUser(rawUserId: string, signals: AutoSignalItem[]): Promise<void> {
    const uid = sanitizeVpsUserId(rawUserId);
    if (this.busyUsers.has(uid)) {
      this.pendingUsers.add(uid);
      return;
    }
    const userState = this.storage.getUserState(uid);
    if (!userState.autoTradeConfig.enabled || !userState.mtCredentials?.accountNumber) {
      return;
    }

    this.busyUsers.add(uid);
    try {
      const armedAgeSec = userState.autoTradeConfig.armedAtSec
        ? Math.floor(Date.now() / 1000) - userState.autoTradeConfig.armedAtSec
        : null;
      const recentlyArmed = armedAgeSec !== null && armedAgeSec >= -5 && armedAgeSec <= 60;
      const connected = await this.ensureMtSessionConnected(
        uid,
        recentlyArmed ? { bypassBackoff: true } : undefined
      );
      const rt = this.getRuntime(uid);
      if (!connected || rt.mtIsInvestor) return;

      await this.reconcilePendingOrderIntents(uid, userState, rt);
      await this.reconcileClosedTradesFromBroker(uid, this.storage.getUserState(uid), rt);

      const currentUserState = this.storage.getUserState(uid);
      const refreshedState = currentUserState;
      const byId = new Map<string, AutoSignalItem>(signals.map((s) => [s.id, s]));

      // 1. Auto-Close open tracked positions when signal hits TP/SL or ends (excluding opposite-signal closure which is governed by autoCloseOnOppositeSignal)
      for (const rec of [...refreshedState.records]) {
        if (rec.status !== 'ordered' || rec.ticket === undefined) continue;
        const sig = byId.get(rec.signalId);
        if (!sig || !sig.isClosed || sig.closedReason === 'opposite_signal') continue;
        const stratBotRules = getStrategyBotRules(
          refreshedState.indicatorConfig,
          sig.primaryIndicator || rec.primaryIndicator,
          refreshedState.autoTradeConfig
        );
        if (!stratBotRules.autoCloseOnSignalEnd) continue;
        await this.closeMtTicket(
          uid,
          refreshedState,
          rt,
          rec.ticket,
          `Auto-close saat sinyal berstatus ${sig.status}`
        );
      }

      // 1a. Auto-Close open positions whose signal ended due to opposite_signal or that conflict opposite-side within the same strategy
      await this.reconcileOppositeOpenTrades(uid, this.storage.getUserState(uid), rt, byId);

      // 1b. Auto-Close running bot orders when strategy News Filter enters an active news window
      await this.autoCloseOpenTradesOnNews(uid, this.storage.getUserState(uid), rt, byId);

      // 1c. Synchronize open MT positions SL/TP when signal SL/TP pips or enable/disable toggles change
      await this.reconcileOpenTradesSlTp(uid, this.storage.getUserState(uid), rt, byId);

      // 2. Auto-Order fresh live signals activated after VPS Auto-Trade was armed
      const nowMs = Date.now();
      const nowSec = Math.floor(nowMs / 1000);
      const armedAtSec = currentUserState.autoTradeConfig.armedAtSec ?? nowSec;
      const buildSetupKey = (s: AutoSignalItem) =>
        `${resolveCanonicalSymbolCode(s.symbolCode)}_${s.timeframeSec}_${s.primaryIndicator || 'unknown'}_${s.side}_${s.confirmCandleTime}`;

      const recordBySignalId = new Map(currentUserState.records.map((r) => [r.signalId, r]));
      const intentsForUser = this.storage.getOrderIntentsForUser(uid);
      const intentBySignalId = new Map(intentsForUser.map((i) => [i.signalId, i]));

      const activeCanonSetupKeys = new Set<string>();
      for (const intent of intentsForUser) {
        if (
          intent.status !== 'failed' ||
          !this.storage.canRetryOrderIntent(uid, intent.signalId, intent.setupKey, nowMs)
        ) {
          activeCanonSetupKeys.add(intent.setupKey);
        }
      }
      for (const rec of currentUserState.records) {
        if (rec.status !== 'ordered' && rec.status !== 'pending') continue;
        const sig = byId.get(rec.signalId);
        if (sig) {
          activeCanonSetupKeys.add(buildSetupKey(sig));
        }
      }

      const candidates = signals
        .filter((sig) => {
          const setupKey = buildSetupKey(sig);
          const rec = recordBySignalId.get(sig.id);
          const isLegacyHoldSkip =
            rec?.status === 'skipped' &&
            String(rec.note || '').startsWith('[Filter Institusi]');
          if (rec && rec.status !== 'failed' && !isLegacyHoldSkip) return false;
          const holdEntry = this.guardHoldMap.get(`${uid}::${sig.id}`);
          const lastHoldAt = Math.max(
            isLegacyHoldSkip && rec ? rec.createdAtMs || 0 : 0,
            holdEntry?.lastEvalAtMs || 0
          );
          if (lastHoldAt > 0 && nowMs - lastHoldAt < 15_000) return false;
          const intent = intentBySignalId.get(sig.id);
          if (intent && !this.storage.canRetryOrderIntent(uid, sig.id, setupKey, nowMs)) {
            return false;
          }
          if (rec?.status === 'failed' && !intent) {
            // Allow bounded retry for failed records when cooldown elapsed
            if (nowMs - rec.createdAtMs < 20_000) return false;
          }
          return this.isSignalQualifiedForAutoOrder(currentUserState, sig, armedAtSec, nowSec);
        })
        .sort((a, b) => {
          const aTime = a.activatedAtSec ?? a.createdAtSec;
          const bTime = b.activatedAtSec ?? b.createdAtSec;
          if (aTime !== bTime) return aTime - bTime;
          const aBroker = a.symbolId.startsWith('bq_broker_') ? 0 : 1;
          const bBroker = b.symbolId.startsWith('bq_broker_') ? 0 : 1;
          return aBroker - bBroker;
        });

      for (const sig of candidates) {
        const latestState = this.storage.getUserState(uid);
        if (!latestState.autoTradeConfig.enabled) break;
        const setupKey = buildSetupKey(sig);
        if (activeCanonSetupKeys.has(setupKey)) {
          continue;
        }
        activeCanonSetupKeys.add(setupKey);

        if (rt.mtBrokerSymbols.length === 0) {
          await this.ensureBrokerSymbolsLoaded(rt, false);
        }
        const brokerSym = this.resolveBrokerOrderSymbol(rt, sig.symbolCode);
        const source = normalizeVpsSource(undefined, sig.symbolId);
        const cleanCode = normalizeSymbolCodeForSource(source, sig.symbolCode, sig.symbolCode);
        const verifiedLive = this.marketData.getVerifiedLivePrice(
          source,
          cleanCode,
          source === 'broker' ? uid : undefined,
          35_000
        );
        const mdBrokerQuote = this.marketData.getBrokerBidAsk(uid, brokerSym, 25_000);
        const cachedQuote = this.brokerQuoteCache.get(`${uid}::${brokerSym}`);
        const freshCachedQuote =
          cachedQuote && Date.now() - cachedQuote.updatedAtMs <= 25_000 ? cachedQuote : null;
        const sideBrokerPx = mdBrokerQuote
          ? sig.side === 'BUY'
            ? mdBrokerQuote.ask || mdBrokerQuote.bid
            : mdBrokerQuote.bid || mdBrokerQuote.ask
          : freshCachedQuote
            ? sig.side === 'BUY'
              ? freshCachedQuote.ask || freshCachedQuote.bid
              : freshCachedQuote.bid || freshCachedQuote.ask
            : 0;

        let execLivePx =
          sideBrokerPx > 0
            ? sideBrokerPx
            : verifiedLive.ok && !verifiedLive.isStale && verifiedLive.price && verifiedLive.price > 0
              ? verifiedLive.price
              : 0;

        const stratRulesForQuote = getStrategyBotRules(
          latestState.indicatorConfig,
          sig.primaryIndicator,
          latestState.autoTradeConfig
        );
        const missingSpreadTelemetry = !mdBrokerQuote && !freshCachedQuote;

        // Fetch live quote on-demand from connected MT terminal before giving up on stale market feed or missing spread telemetry
        if (((!execLivePx || execLivePx <= 0) || (missingSpreadTelemetry && stratRulesForQuote.spreadFilterEnabled)) && rt.mtSessionId) {
          const reqSyms = Array.from(new Set([brokerSym, cleanCode].filter(Boolean)));
          const qRes = await this.journalCall(
            `/api/journal/quotes?sessionId=${encodeURIComponent(rt.mtSessionId)}&symbols=${encodeURIComponent(
              reqSyms.join(',')
            )}`,
            'GET'
          ).catch(() => null);
          const qList = qRes?.success && Array.isArray(qRes.quotes) ? qRes.quotes : [];
          const fetchedAt = Date.now();
          for (const q of qList) {
            const sym = String(q?.symbol || '').trim();
            const bid = Number(q?.bid || 0);
            const ask = Number(q?.ask || 0);
            if (!sym || (bid <= 0 && ask <= 0)) continue;
            const resolvedBid = bid > 0 ? bid : ask;
            const resolvedAsk = ask > 0 ? ask : bid;
            const spread =
              resolvedBid > 0 && resolvedAsk > resolvedBid ? resolvedAsk - resolvedBid : 0;
            this.brokerQuoteCache.set(`${uid}::${sym}`, {
              bid: resolvedBid,
              ask: resolvedAsk,
              spread,
              updatedAtMs: fetchedAt,
            });
            if (
              sym.toLowerCase() === brokerSym.toLowerCase() ||
              resolveCanonicalSymbolCode(sym) === resolveCanonicalSymbolCode(sig.symbolCode)
            ) {
              const px = sig.side === 'BUY' ? resolvedAsk : resolvedBid;
              if (Number.isFinite(px) && px > 0) {
                execLivePx = px;
              }
            }
          }
        }

        if (!execLivePx || !Number.isFinite(execLivePx) || execLivePx <= 0) {
          const blockReason =
            verifiedLive.reason ||
            'Data harga pasar stale atau tidak valid — eksekusi order dibatalkan demi keamanan';
          const comment = buildBotOrderComment(sig, 'vps');
          const staleBotRules = getStrategyBotRules(
            latestState.indicatorConfig,
            sig.primaryIndicator,
            latestState.autoTradeConfig
          );
          const lock = this.storage.acquireOrderIntentLock({
            userId: uid,
            signalId: sig.id,
            setupKey,
            comment,
            brokerSymbol: brokerSym,
            side: sig.side,
            lots: staleBotRules.lotSize,
          });
          if (lock.acquired) {
            this.storage.resolveOrderIntent(uid, sig.id, { status: 'failed', errorMessage: blockReason });
            this.storage.setUserExecutionMeta(uid, { lastExecutionError: blockReason });
            this.storage.upsertTradeRecord(uid, {
              signalId: sig.id,
              accountNumber: latestState.mtCredentials?.accountNumber,
              platform: latestState.mtCredentials?.platform,
              primaryIndicator: sig.primaryIndicator,
              indicators: sig.indicators,
              comment,
              symbolCode: sig.symbolCode,
              brokerSymbol: brokerSym,
              side: sig.side,
              timeframeLabel: sig.timeframeLabel,
              lots: staleBotRules.lotSize,
              entryPrice: verifiedLive.price || 0,
              stopLoss: null,
              takeProfit: null,
              status: 'failed',
              note: `Dibatalkan (Data Stale): ${blockReason}`,
              createdAtMs: Date.now(),
            });
            this.storage.addLog(
              'warn',
              `Eksekusi ${sig.side} ${brokerSym} dibatalkan (data stale): ${blockReason}`,
              uid
            );
            this.emitTradeEvent({
              type: 'order_failed',
              eventId: `ord_stale_${uid}_${sig.id}`,
              userId: uid,
              symbol: sig.symbolCode,
              brokerSymbol: brokerSym,
              side: sig.side,
              lots: staleBotRules.lotSize,
              entryPrice: verifiedLive.price || 0,
              accountNumber: latestState.mtCredentials?.accountNumber,
              platform: latestState.mtCredentials?.platform,
              currency: rt.mtLastSummary?.currency || 'USD',
              reason: blockReason,
              timestampMs: Date.now(),
            });
            this.emit('userUpdated', uid);
          }
          continue;
        }

        const latestSig = this.storage.getUserSignalById(uid, sig.id);
        const freshExecState = this.storage.getUserState(uid);
        if (!freshExecState.autoTradeConfig.enabled) break;
        const execArmedAt = freshExecState.autoTradeConfig.armedAtSec ?? armedAtSec;
        const execNowSec = Math.floor(Date.now() / 1000);
        if (
          !latestSig ||
          !this.isSignalQualifiedForAutoOrder(freshExecState, latestSig, execArmedAt, execNowSec)
        ) {
          continue;
        }

        await this.executeSignalForUser(uid, freshExecState, rt, latestSig, execLivePx, setupKey);
      }
      rt.lastError = null;
    } catch (err: any) {
      const rt = this.getRuntime(uid);
      rt.lastError = err?.message || 'Error loop Auto-Trade VPS';
      this.storage.setUserExecutionMeta(uid, { lastExecutionError: rt.lastError });
      this.storage.addLog('error', rt.lastError, uid);
    } finally {
      this.busyUsers.delete(uid);
      if (this.pendingUsers.has(uid)) {
        this.pendingUsers.delete(uid);
        setImmediate(() => {
          const latestSignals = this.storage.getUserSignals(uid);
          void this.processSignalsForUser(uid, latestSignals);
        });
      }
    }
  }

  public getStopGridCountsForUser(rawUserId: string): { openCount: number; pendingCount: number } {
    const uid = sanitizeVpsUserId(rawUserId);
    const cached = this.stopGridActiveCountsByUser.get(uid);
    if (cached) return cached;
    const rt = this.runtimes.get(uid);
    const openCount = rt
      ? rt.mtOpenTrades.filter((t) => isStopGridOrderComment(t.comment)).length
      : 0;
    return { openCount, pendingCount: 0 };
  }

  private async fetchQuoteForStopGrid(
    uid: string,
    rt: MtUserRuntime,
    brokerSymbol: string,
    symbolCode: string,
    digits: number
  ): Promise<{ bid: number; ask: number; spreadPips: number; digits: number } | null> {
    const found = findAnySymbol(symbolCode);
    const mdQuote = this.marketData.getBrokerBidAsk(uid, brokerSymbol, 20_000);
    if (mdQuote && mdQuote.bid > 0 && mdQuote.ask > 0) {
      const pipSize = getPipMultiplier(symbolCode, digits, found?.pipSize, found?.category, mdQuote.bid);
      const spreadPips = pipSize > 0 ? Math.max(0, (mdQuote.ask - mdQuote.bid) / pipSize) : 0;
      return { bid: mdQuote.bid, ask: mdQuote.ask, spreadPips, digits };
    }
    const qRes = await this.journalCall(
      `/api/journal/quotes?sessionId=${encodeURIComponent(rt.mtSessionId)}&symbols=${encodeURIComponent(brokerSymbol)}`,
      'GET'
    ).catch(() => null);
    const qList = qRes?.success && Array.isArray(qRes.quotes) ? qRes.quotes : [];
    for (const q of qList) {
      const sym = String(q?.symbol || '').trim();
      if (!sym) continue;
      const bid = Number(q?.bid || 0);
      const ask = Number(q?.ask || 0);
      if (bid <= 0 && ask <= 0) continue;
      if (
        sym.toLowerCase() === brokerSymbol.toLowerCase() ||
        resolveCanonicalSymbolCode(sym) === resolveCanonicalSymbolCode(symbolCode)
      ) {
        const resolvedBid = bid > 0 ? bid : ask;
        const resolvedAsk = ask > 0 ? ask : bid;
        const resolvedDigits =
          typeof q?.digits === 'number' && Number.isFinite(q.digits) && q.digits >= 0
            ? q.digits
            : digits;
        const pipSize = getPipMultiplier(
          symbolCode,
          resolvedDigits,
          found?.pipSize,
          found?.category,
          resolvedBid
        );
        const spreadPips = pipSize > 0 ? Math.max(0, (resolvedAsk - resolvedBid) / pipSize) : 0;
        return { bid: resolvedBid, ask: resolvedAsk, spreadPips, digits: resolvedDigits };
      }
    }
    return null;
  }

  public async syncStopGridOnTick(
    rawUserId: string,
    options?: { force?: boolean }
  ): Promise<void> {
    if (!this.started) return;
    const uid = sanitizeVpsUserId(rawUserId);
    if (this.stopGridBusyUsers.has(uid)) {
      if (options?.force) {
        this.stopGridPendingForceUsers.add(uid);
      }
      return;
    }

    const userState = this.storage.getUserState(uid);
    const sgCfg = normalizeStopGridConfig(userState.stopGridConfig);
    const prevEnabled = this.stopGridLastEnabledByUser.get(uid);
    this.stopGridLastEnabledByUser.set(uid, sgCfg.enabled);
    if (prevEnabled === false && sgCfg.enabled) {
      this.resetStopGridCycleStateForUser(uid);
      this.storage.addLog(
        'info',
        '[Stop Grid] Strategi aktif di VPS — menyiapkan evaluasi order otomatis.',
        uid
      );
      this.emit('userUpdated', uid);
    }

    const existingRt = this.runtimes.get(uid);
    const hasKnownSgOpen = Boolean(
      existingRt?.mtOpenTrades.some((t) => isStopGridOrderComment(t.comment))
    );
    if (!sgCfg.enabled && !hasKnownSgOpen) {
      this.stopGridActiveCountsByUser.set(uid, { openCount: 0, pendingCount: 0 });
      return;
    }

    const hasCreds = Boolean(
      userState.mtCredentials?.accountNumber && userState.mtCredentials?.password
    );
    if (!existingRt?.mtSessionId && !hasCreds) {
      if (sgCfg.enabled && userState.autoTradeConfig.enabled) {
        if (
          this.logStopGridStatusThrottled(
            uid,
            'no_mt_creds',
            'warn',
            '[Stop Grid] Menunggu akun MetaTrader terhubung di VPS.'
          )
        ) {
          this.emit('userUpdated', uid);
        }
      }
      return;
    }

    if (sgCfg.enabled && !userState.autoTradeConfig.enabled && !hasKnownSgOpen) {
      if (
        this.logStopGridStatusThrottled(
          uid,
          'master_off',
          'info',
          '[Stop Grid] Strategi aktif, menunggu tombol Robot Auto-Trade utama dinyalakan.'
        )
      ) {
        this.emit('userUpdated', uid);
      }
      return;
    }

    const nowMs = Date.now();
    const lastSync = this.stopGridLastSyncAtByUser.get(uid) || 0;
    if (!options?.force && nowMs - lastSync < 2000) return;

    this.stopGridBusyUsers.add(uid);
    this.stopGridLastSyncAtByUser.set(uid, nowMs);

    try {
      // Self-heal & reconnect MT4/MT5 session on VPS (matching BBMA processSignalsForUser)
      const armedAgeSec = userState.autoTradeConfig.armedAtSec
        ? Math.floor(Date.now() / 1000) - userState.autoTradeConfig.armedAtSec
        : null;
      const recentlyArmed =
        Boolean(options?.force) ||
        (armedAgeSec !== null && armedAgeSec >= -5 && armedAgeSec <= 60);
      const connected = await this.ensureMtSessionConnected(
        uid,
        recentlyArmed ? { bypassBackoff: true } : undefined
      );
      const rt = this.getRuntime(uid);
      if (!connected || !rt.mtSessionId) {
        if (sgCfg.enabled && userState.autoTradeConfig.enabled) {
          if (
            this.logStopGridStatusThrottled(
              uid,
              'mt_disconnected',
              'warn',
              '[Stop Grid] Koneksi MetaTrader di VPS terputus — mencoba hubungkan ulang.'
            )
          ) {
            this.emit('userUpdated', uid);
          }
        }
        return;
      }
      if (rt.mtIsInvestor) {
        if (
          this.logStopGridStatusThrottled(
            uid,
            'investor_pw',
            'warn',
            '[Stop Grid] Akun menggunakan Investor Password (read-only) — tidak bisa pasang order.'
          )
        ) {
          this.emit('userUpdated', uid);
        }
        return;
      }

      let liveRes = await this.journalCall(
        `/api/journal/live?sessionId=${encodeURIComponent(rt.mtSessionId)}`,
        'GET'
      ).catch(() => null);
      if (!liveRes?.success || !liveRes.openTradesOk) {
        const errText = String(liveRes?.error || '');
        const isExpired =
          Boolean(liveRes?.sessionExpired) ||
          /session|sesi tidak ditemukan|expired|not found|unauth|invalid|terputus/i.test(errText);
        if (isExpired) {
          const reconnected = await this.ensureMtSessionConnected(uid, {
            bypassBackoff: true,
            forceVerify: true,
          });
          if (reconnected && rt.mtSessionId) {
            liveRes = await this.journalCall(
              `/api/journal/live?sessionId=${encodeURIComponent(rt.mtSessionId)}`,
              'GET'
            ).catch(() => null);
          }
        }
        if (!liveRes?.success || !liveRes.openTradesOk) {
          if (
            this.logStopGridStatusThrottled(
              uid,
              'live_unavailable',
              'warn',
              `[Stop Grid] Gagal membaca posisi live MetaTrader: ${errText || 'respons tidak lengkap'}`
            )
          ) {
            this.emit('userUpdated', uid);
          }
          return;
        }
      }

      const openTrades = Array.isArray(liveRes.openTrades)
        ? this.normalizeOpenTrades(liveRes.openTrades)
        : rt.mtOpenTrades;
      const pendingOrders = this.syncRuntimePendingOrders(rt, liveRes.pendingOrders);
      rt.mtOpenTrades = openTrades;
      rt.mtOpenTradesVerified = true;

      const sgOpen = openTrades.filter((t) => isStopGridOrderComment(t.comment));
      const sgPending = pendingOrders.filter((p) => isStopGridOrderComment(p?.comment));

      const prevCounts = this.stopGridActiveCountsByUser.get(uid);
      this.stopGridActiveCountsByUser.set(uid, {
        openCount: sgOpen.length,
        pendingCount: sgPending.length,
      });
      let changed =
        !prevCounts ||
        prevCounts.openCount !== sgOpen.length ||
        prevCounts.pendingCount !== sgPending.length;

      const hasActiveCycle = sgOpen.length > 0 || sgPending.length > 0;
      const hadActive = Boolean(this.stopGridHadActiveCycleByUser.get(uid));
      if (hadActive && !hasActiveCycle) {
        this.stopGridLastCycleClosedAtByUser.set(uid, Date.now());
        this.stopGridPeakPricesByUser.delete(uid);
        this.storage.addLog(
          'info',
          '[Stop Grid] Siklus selesai (0 open / 0 pending) — siap evaluasi ulang.',
          uid
        );
        changed = true;
      }
      this.stopGridHadActiveCycleByUser.set(uid, hasActiveCycle);

      // 1. Manage active Stop Grid cycle: News cancel, OCO cancel opposite, Breakeven & One-Way Trailing
      if (hasActiveCycle && (sgCfg.enabled || sgOpen.length > 0)) {
        const rules = buildStopGridGuardRules(sgCfg);

        if (sgCfg.newsFilterEnabled && sgPending.length > 0) {
          const events = await this.getInstitutionalEconomicEventsForGuard();
          if (events.length > 0) {
            for (const p of sgPending) {
              const pSym = String(p?.symbol || '');
              const symCode = resolveCanonicalSymbolCode(pSym) || pSym.toUpperCase();
              const newsCheck = evaluateInstitutionalNewsFilter({
                symbolCode: symCode,
                economicEvents: events,
                rules,
              });
              if (newsCheck.blocked) {
                const closeRes = await this.journalCall('/api/journal/order/close', 'POST', {
                  sessionId: rt.mtSessionId,
                  ticket: p.ticket,
                  isPending: true,
                }).catch(() => null);
                if (closeRes?.success) {
                  this.storage.addLog(
                    'warn',
                    `[Stop Grid] Pending #${p.ticket} (${pSym}) dibatalkan karena filter berita.`,
                    uid
                  );
                  changed = true;
                }
              }
            }
          }
        }

        if (sgCfg.cancelOppositeOnFill && sgOpen.length > 0 && sgPending.length > 0) {
          const hasBuyOpen = sgOpen.some((t) => String(t.type || '').toUpperCase().includes('BUY'));
          const hasSellOpen = sgOpen.some((t) => String(t.type || '').toUpperCase().includes('SELL'));
          const toCancel = sgPending.filter((p) => {
            const pSide = String(p?.side || p?.type || '').toUpperCase();
            return (hasBuyOpen && pSide.includes('SELL')) || (hasSellOpen && pSide.includes('BUY'));
          });
          for (const p of toCancel) {
            const closeRes = await this.journalCall('/api/journal/order/close', 'POST', {
              sessionId: rt.mtSessionId,
              ticket: p.ticket,
              isPending: true,
            }).catch(() => null);
            if (closeRes?.success) {
              this.storage.addLog(
                'info',
                `[Stop Grid] OCO batalkan pending #${p.ticket} (${p.symbol}) sisi berlawanan.`,
                uid
              );
              changed = true;
            }
          }
        }

        if ((sgCfg.trailingEnabled || sgCfg.breakevenEnabled) && sgOpen.length > 0) {
          const modNowMs = Date.now();
          for (const trade of sgOpen) {
            const ticketKey = String(trade.ticket || '').trim();
            if (!ticketKey || ticketKey.startsWith('opt_')) continue;
            const symCode = resolveCanonicalSymbolCode(trade.symbol) || trade.symbol.toUpperCase();
            const foundSym = findAnySymbol(symCode);
            const meta = this.getBrokerSymbolMetaForUser(uid, trade.symbol);
            const digits =
              typeof meta?.digits === 'number' && Number.isFinite(meta.digits)
                ? meta.digits
                : foundSym?.decimals ?? 2;
            const quote = await this.fetchQuoteForStopGrid(uid, rt, trade.symbol, symCode, digits);
            if (!quote) continue;

            const isSell = String(trade.type || '').toUpperCase().includes('SELL');
            const openPx = Number(trade.openPrice || 0);
            if (openPx <= 0) continue;
            const pipSize = getPipMultiplier(
              symCode,
              quote.digits,
              foundSym?.pipSize,
              foundSym?.category,
              openPx
            );
            if (!Number.isFinite(pipSize) || pipSize <= 0) continue;

            let userPeakMap = this.stopGridPeakPricesByUser.get(uid);
            if (!userPeakMap) {
              userPeakMap = new Map<string, number>();
              this.stopGridPeakPricesByUser.set(uid, userPeakMap);
            }
            const refPrice = isSell ? quote.ask : quote.bid;
            const prevPeak = userPeakMap.get(ticketKey) ?? refPrice;
            const peakPrice = isSell ? Math.min(prevPeak, refPrice) : Math.max(prevPeak, refPrice);
            userPeakMap.set(ticketKey, peakPrice);

            const profitPips = (isSell ? openPx - peakPrice : peakPrice - openPx) / pipSize;
            const currentSl = Number(trade.stopLoss || 0);
            let candidateSl: number | null = null;

            if (sgCfg.breakevenEnabled && profitPips >= sgCfg.breakevenTriggerPips) {
              candidateSl = isSell
                ? openPx - sgCfg.breakevenLockPips * pipSize
                : openPx + sgCfg.breakevenLockPips * pipSize;
            }
            if (sgCfg.trailingEnabled && profitPips >= sgCfg.trailingStartPips) {
              const trailSl = isSell
                ? peakPrice + sgCfg.trailingDistancePips * pipSize
                : peakPrice - sgCfg.trailingDistancePips * pipSize;
              candidateSl =
                candidateSl === null
                  ? trailSl
                  : isSell
                    ? Math.min(candidateSl, trailSl)
                    : Math.max(candidateSl, trailSl);
            }
            if (candidateSl === null) continue;
            const roundedSl = roundPriceDecimals(candidateSl, quote.digits);
            if (roundedSl <= 0) continue;

            const minSafeGap = 2 * pipSize;
            if (!isSell && roundedSl >= quote.bid - minSafeGap) continue;
            if (isSell && roundedSl <= quote.ask + minSafeGap) continue;

            const minStep = sgCfg.trailingStepPips * pipSize;
            if (currentSl > 0) {
              if (!isSell && roundedSl <= currentSl + minStep) continue;
              if (isSell && roundedSl >= currentSl - minStep) continue;
            }

            const prevMod = this.stopGridModifyCooldownByTicket.get(ticketKey);
            if (
              prevMod &&
              modNowMs - prevMod.atMs < 1500 &&
              Math.abs(prevMod.sl - roundedSl) < minStep
            ) {
              continue;
            }
            this.stopGridModifyCooldownByTicket.set(ticketKey, { sl: roundedSl, atMs: modNowMs });
            const modRes = await this.journalCall('/api/journal/order/modify', 'POST', {
              sessionId: rt.mtSessionId,
              ticket: trade.ticket,
              symbol: trade.symbol,
              stopLoss: roundedSl,
              takeProfit: trade.takeProfit && trade.takeProfit > 0 ? trade.takeProfit : null,
            }).catch(() => null);
            if (modRes?.success) {
              this.storage.addLog(
                'info',
                `[Stop Grid] Trailing SL #${trade.ticket} (${trade.symbol}): ${roundedSl}`,
                uid
              );
              changed = true;
            }
          }
        }

        if (changed) this.emit('userUpdated', uid);
        return;
      }

      // 2. Auto-deploy pending stop grid when both Master Auto-Trade & Stop Grid are enabled
      const freshState = this.storage.getUserState(uid);
      if (!freshState.autoTradeConfig.enabled || !sgCfg.enabled) {
        if (changed) this.emit('userUpdated', uid);
        return;
      }

      const deployNowMs = Date.now();
      const lastAttemptMs = this.stopGridLastDeployAttemptByUser.get(uid) || 0;
      if (!options?.force && deployNowMs - lastAttemptMs < 15_000) {
        if (changed) this.emit('userUpdated', uid);
        return;
      }

      const lastClosedAtMs = this.stopGridLastCycleClosedAtByUser.get(uid) || 0;
      if (lastClosedAtMs > 0) {
        const elapsedSec = (deployNowMs - lastClosedAtMs) / 1000;
        if (elapsedSec < sgCfg.cooldownSeconds) {
          if (changed) this.emit('userUpdated', uid);
          return;
        }
        if (!sgCfg.autoRestartAfterClose) {
          if (
            this.logStopGridStatusThrottled(
              uid,
              'auto_restart_off',
              'info',
              '[Stop Grid] Siklus sebelumnya selesai & Auto Restart nonaktif — aktifkan Auto Restart atau tekan Pasang ulang untuk siklus baru.'
            )
          ) {
            changed = true;
          }
          if (changed) this.emit('userUpdated', uid);
          return;
        }
      }

      const requestedRaw = sgCfg.symbolId.replace(/^bq_broker_/i, '').replace(/^bq_/i, '').trim();
      const symbolCode = resolveCanonicalSymbolCode(requestedRaw) || requestedRaw.toUpperCase();
      const brokerSymbol = this.resolveBrokerSymbolForUser(uid, requestedRaw) || requestedRaw;
      const foundSym = findAnySymbol(symbolCode);
      const meta = this.getBrokerSymbolMetaForUser(uid, brokerSymbol);
      const digits =
        typeof meta?.digits === 'number' && Number.isFinite(meta.digits)
          ? meta.digits
          : foundSym?.decimals ?? 2;

      const quote = await this.fetchQuoteForStopGrid(uid, rt, brokerSymbol, symbolCode, digits);
      if (!quote) {
        this.stopGridLastDeployAttemptByUser.set(uid, deployNowMs);
        if (
          this.logStopGridStatusThrottled(
            uid,
            `no_quote_${brokerSymbol}`,
            'warn',
            `[Stop Grid] Harga live ${brokerSymbol} belum tersedia di VPS — mencoba ulang.`
          )
        ) {
          this.emit('userUpdated', uid);
        }
        return;
      }

      const rules = buildStopGridGuardRules(sgCfg);
      if (
        sgCfg.newsFilterEnabled ||
        sgCfg.hmrFilterEnabled ||
        sgCfg.spreadFilterEnabled ||
        sgCfg.sidewaysFilterEnabled
      ) {
        const economicEvents =
          sgCfg.newsFilterEnabled || sgCfg.hmrFilterEnabled
            ? await this.getInstitutionalEconomicEventsForGuard()
            : [];
        let guardCandles: Candle[] | undefined;
        if (sgCfg.sidewaysFilterEnabled) {
          const tvClean = normalizeSymbolCodeForSource('tradingview', symbolCode, symbolCode);
          let series = this.marketData.getSeriesIfLoaded('tradingview', tvClean, 300);
          if (!series || series.candles.length < 30) {
            series =
              (await this.marketData
                .ensureSeriesLoaded({
                  source: 'tradingview',
                  symbolCode: tvClean,
                  granularity: 300,
                })
                .catch(() => undefined)) || series;
          }
          guardCandles = series?.candles;
        }
        const sessionObj: JournalAccountSession = {
          sessionId: rt.mtSessionId,
          platform: userState.mtCredentials?.platform === 'mt4' ? 'mt4' : 'mt5',
          accountNumber: userState.mtCredentials?.accountNumber || '',
          brokerName: userState.mtCredentials?.brokerName || '',
          serverName: userState.mtCredentials?.serverName || '',
          companyName: rt.mtLastSummary?.companyName || userState.mtCredentials?.brokerName || '',
          isInvestor: Boolean(rt.mtIsInvestor),
          host: userState.mtCredentials?.host || '',
          port: userState.mtCredentials?.port || 443,
          connectedAt: Date.now(),
        };
        const summaryObj: JournalAccountSummary | null = rt.mtLastSummary
          ? {
              balance: Number(rt.mtLastSummary.balance || 0),
              equity: Number(rt.mtLastSummary.equity || 0),
              currency: rt.mtLastSummary.currency || 'USD',
              freeMargin: Number(rt.mtLastSummary.freeMargin ?? rt.mtLastSummary.equity ?? 0),
              margin: Number(rt.mtLastSummary.margin || 0),
              marginLevel: 0,
              profit: 0,
              leverage: Number(rt.mtLastSummary.leverage || 100),
              credit: 0,
              companyName: rt.mtLastSummary.companyName,
            }
          : null;
        const openTradesForGuard: JournalTrade[] = openTrades.map((t) => ({
          ticket: t.ticket,
          symbol: t.symbol,
          type: t.type,
          lots: Number(t.lots || 0),
          openPrice: Number(t.openPrice || 0),
          closePrice: 0,
          openTime: String(t.openTime || ''),
          closeTime: '',
          stopLoss: t.stopLoss,
          takeProfit: t.takeProfit,
          profit: Number(t.profit || 0),
          commission: 0,
          swap: 0,
          netProfit: Number(t.profit || 0),
          comment: t.comment,
          state: 'open',
        }));
        const guardResult = evaluateInstitutionalEntryGuard({
          symbolCode,
          brokerSymbol,
          decimals: quote.digits,
          candles: guardCandles,
          entryPrice: quote.ask,
          stopLoss: null,
          bid: quote.bid,
          ask: quote.ask,
          spreadPrice: Math.max(0, quote.ask - quote.bid),
          spreadPoints: meta?.spread,
          session: sessionObj,
          summary: summaryObj,
          openTrades: openTradesForGuard,
          economicEvents,
          rules,
        });
        if (!guardResult.allowed) {
          this.stopGridLastDeployAttemptByUser.set(uid, deployNowMs);
          const guardCode = String(guardResult.reasonCode || 'guard');
          const prevGuardLog = this.stopGridGuardLogCooldownByUser.get(uid);
          if (!prevGuardLog || prevGuardLog.code !== guardCode || deployNowMs - prevGuardLog.atMs > 120_000) {
            this.stopGridGuardLogCooldownByUser.set(uid, { code: guardCode, atMs: deployNowMs });
            this.storage.addLog(
              'info',
              `[Stop Grid] Menunggu filter ${guardResult.reason || guardCode}`,
              uid
            );
            this.emit('userUpdated', uid);
          }
          return;
        }
      }

      const pipSize = getPipMultiplier(
        symbolCode,
        quote.digits,
        foundSym?.pipSize,
        foundSym?.category,
        quote.bid
      );
      if (!Number.isFinite(pipSize) || pipSize <= 0) return;

      this.stopGridLastDeployAttemptByUser.set(uid, deployNowMs);
      const cycleTag = Math.floor(deployNowMs / 1000).toString(36).toUpperCase().slice(-6);
      const sides: Array<'BUY' | 'SELL'> =
        sgCfg.directionMode === 'straddle'
          ? ['BUY', 'SELL']
          : sgCfg.directionMode === 'sell_only'
            ? ['SELL']
            : ['BUY'];

      let placedCount = 0;
      let lastErr = '';
      for (const side of sides) {
        const operation = side === 'BUY' ? 'BUY_STOP' : 'SELL_STOP';
        for (let i = 1; i <= sgCfg.layerCount; i++) {
          const offsetPips = sgCfg.startOffsetPips + (i - 1) * sgCfg.layerStepPips;
          const entryPrice = roundPriceDecimals(
            side === 'BUY' ? quote.ask + offsetPips * pipSize : quote.bid - offsetPips * pipSize,
            quote.digits
          );
          const stopLoss =
            sgCfg.initialSlPips > 0
              ? roundPriceDecimals(
                  side === 'BUY'
                    ? entryPrice - sgCfg.initialSlPips * pipSize
                    : entryPrice + sgCfg.initialSlPips * pipSize,
                  quote.digits
                )
              : null;
          const takeProfit =
            sgCfg.takeProfitPips > 0
              ? roundPriceDecimals(
                  side === 'BUY'
                    ? entryPrice + sgCfg.takeProfitPips * pipSize
                    : entryPrice - sgCfg.takeProfitPips * pipSize,
                  quote.digits
                )
              : null;
          const comment = buildStopGridComment(cycleTag, side, i, 'vps');
          const sendPendingOnce = () => {
            if (!this.storage.getUserState(uid).autoTradeConfig.enabled) {
              return Promise.resolve({
                success: false,
                error: 'Robot Auto-Trade dinonaktifkan sebelum order dikirim',
              });
            }
            return this.journalCall('/api/journal/order/send', 'POST', {
              sessionId: rt.mtSessionId,
              symbol: brokerSymbol,
              operation,
              volume: sgCfg.lotSize,
              price: entryPrice,
              marketPriceHint: side === 'BUY' ? quote.ask : quote.bid,
              stopLoss: stopLoss ?? undefined,
              takeProfit: takeProfit ?? undefined,
              comment,
            }).catch((err: any) => ({ success: false, error: err?.message || 'Error order VPS' }));
          };

          let res = await sendPendingOnce();
          if (!res?.success) {
            const errLow = String(res?.error || '').toLowerCase();
            const isDeadSession =
              Boolean(res?.sessionExpired) ||
              (errLow.includes('client with id') && errLow.includes('not found')) ||
              errLow.includes('client not found') ||
              errLow.includes('session not found') ||
              errLow.includes('kedaluwarsa');
            const isRateLim =
              Boolean(res?.rateLimited) ||
              errLow.includes('rate limit') ||
              errLow.includes('rate_limit') ||
              errLow.includes('too many requests');
            if (isDeadSession) {
              const reconnected = await this.ensureMtSessionConnected(uid, {
                bypassBackoff: true,
                forceVerify: true,
              });
              if (reconnected && rt.mtSessionId) {
                res = await sendPendingOnce();
              }
            } else if (isRateLim) {
              await new Promise((r) => setTimeout(r, 1500));
              res = await sendPendingOnce();
            }
          }

          if (
            !res?.success &&
            (stopLoss || takeProfit) &&
            isEcnStopsRejectedError(res?.error) &&
            this.storage.getUserState(uid).autoTradeConfig.enabled
          ) {
            const rawRes = await this.journalCall('/api/journal/order/send', 'POST', {
              sessionId: rt.mtSessionId,
              symbol: brokerSymbol,
              operation,
              volume: sgCfg.lotSize,
              price: entryPrice,
              marketPriceHint: side === 'BUY' ? quote.ask : quote.bid,
              comment,
            }).catch(() => null);
            if (rawRes?.success && rawRes.ticket !== undefined) {
              res = rawRes;
              await this.journalCall('/api/journal/order/modify', 'POST', {
                sessionId: rt.mtSessionId,
                ticket: rawRes.ticket,
                symbol: rawRes.symbol || brokerSymbol,
                stopLoss: stopLoss ?? 0,
                takeProfit: takeProfit ?? 0,
              }).catch(() => null);
            }
          }

          const sigId = `sg_${cycleTag}_${side}_${i}`;
          if (res?.success) {
            placedCount += 1;
            if (res.ticket !== undefined) {
              rt.mtPendingTickets.add(String(res.ticket));
            }
            this.storage.upsertTradeRecord(uid, {
              signalId: sigId,
              accountNumber: userState.mtCredentials?.accountNumber,
              platform: userState.mtCredentials?.platform,
              comment,
              symbolCode,
              brokerSymbol,
              side,
              timeframeLabel: 'GRID',
              lots: sgCfg.lotSize,
              ticket: res.ticket,
              entryPrice,
              stopLoss,
              takeProfit,
              status: 'ordered',
              note: `${operation.replace('_', ' ')} layer ${i} dipasang VPS di ${entryPrice}`,
              createdAtMs: Date.now(),
            });
          } else {
            lastErr = res?.error || 'Ditolak broker MetaTrader';
            this.storage.upsertTradeRecord(uid, {
              signalId: sigId,
              accountNumber: userState.mtCredentials?.accountNumber,
              platform: userState.mtCredentials?.platform,
              comment,
              symbolCode,
              brokerSymbol,
              side,
              timeframeLabel: 'GRID',
              lots: sgCfg.lotSize,
              entryPrice,
              stopLoss,
              takeProfit,
              status: 'failed',
              note: lastErr,
              createdAtMs: Date.now(),
            });
          }
        }
      }

      if (placedCount > 0) {
        rt.mtPendingOrdersVerified = true;
        this.stopGridActiveCountsByUser.set(uid, { openCount: 0, pendingCount: placedCount });
        this.stopGridHadActiveCycleByUser.set(uid, true);
        this.storage.setUserExecutionMeta(uid, { lastOrderAtMs: Date.now() });
        this.storage.addLog(
          'info',
          `[Stop Grid] ${placedCount} pending order ${brokerSymbol} dipasang VPS (siklus ${cycleTag}).`,
          uid
        );
      } else if (lastErr) {
        this.storage.addLog(
          'warn',
          `[Stop Grid] Gagal pasang pending ${brokerSymbol}: ${lastErr}`,
          uid
        );
      }
      this.emit('userUpdated', uid);
    } catch (err: any) {
      this.storage.addLog(
        'error',
        `[Stop Grid] Error VPS: ${err?.message || 'Unknown error'}`,
        uid
      );
    } finally {
      this.stopGridBusyUsers.delete(uid);
      if (this.stopGridPendingForceUsers.delete(uid)) {
        setTimeout(() => {
          void this.syncStopGridOnTick(uid, { force: true });
        }, 250);
      }
    }
  }
}
