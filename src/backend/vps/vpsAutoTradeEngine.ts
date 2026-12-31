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
  resolveBrokerOrderMultiTpLevels,
} from '../../services/autoSignalEngine';
import {
  buildBotOrderComment,
  isBotOrderComment,
  isBrokerAutoCloseCommentOnly,
  isBrokerTradeConsistentWithSignal,
  isVerifiedVpsRobotRecord,
  matchesBotOrderComment,
  parseBotOrderComment,
  parseTradeTimeSec,
} from '../../services/botOrderMatcher';
import {
  evaluateInstitutionalEntryGuard,
  evaluateInstitutionalNewsFilter,
} from '../../services/institutionalRobotGuard';
import {
  BasketTradeInput,
  evaluateBasketTakeProfit,
  formatBasketTargetLabel,
  formatBasketValue,
} from '../../services/basketTakeProfit';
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
  closePrice?: number;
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
  lastHistoryBackfillAtMs?: number;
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
    { lastEvalAtMs: number; lastLogAtMs: number; lastCode: string; lastSpreadPrice?: number | null }
  >();
  private newsCloseCooldown = new Map<string, number>();
  private oppositeCloseCooldown = new Map<string, number>();
  private basketCloseCooldown = new Map<string, number>();

  public clearModifyCooldown(rawUserId: string): void {
    const uid = sanitizeVpsUserId(rawUserId);
    const prefix = `${uid}:`;
    for (const key of this.modifyAttemptCooldown.keys()) {
      if (key.startsWith(prefix)) {
        this.modifyAttemptCooldown.delete(key);
      }
    }
    for (const key of this.adaptiveStopDistByTicket.keys()) {
      if (key.startsWith(prefix)) {
        this.adaptiveStopDistByTicket.delete(key);
      }
    }
    const basketPrefix = `${uid}::`;
    for (const key of this.basketCloseCooldown.keys()) {
      if (key.startsWith(basketPrefix)) {
        this.basketCloseCooldown.delete(key);
      }
    }
  }
  private economicEventsCache: { events: EconomicEvent[]; fetchedAtMs: number } = {
    events: [],
    fetchedAtMs: 0,
  };
  private economicEventsInFlight: Promise<EconomicEvent[]> | null = null;
  private reconcileTimer: NodeJS.Timeout | null = null;
  private started = false;
  private lastActivityAtMs: number | null = null;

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
    }, 5_000);
    setTimeout(() => {
      if (this.started) void this.tickAllArmedUsers();
    }, 2000);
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

  private getCachedBrokerQuote(
    uid: string,
    symbol: string,
    maxAgeMs: number
  ): { bid: number; ask: number; spread: number; updatedAtMs: number } | null {
    const clean = String(symbol || '').trim();
    if (!clean) return null;
    const nowMs = Date.now();
    const direct = this.brokerQuoteCache.get(`${uid}::${clean}`);
    if (direct && nowMs - direct.updatedAtMs <= maxAgeMs) return direct;
    const prefix = `${uid}::`;
    const targetLow = clean.toLowerCase();
    for (const [k, v] of this.brokerQuoteCache.entries()) {
      if (!k.startsWith(prefix)) continue;
      if (k.slice(prefix.length).toLowerCase() === targetLow && nowMs - v.updatedAtMs <= maxAgeMs) {
        return v;
      }
    }
    return null;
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
        closePrice: Number.isFinite(Number(t.closePrice)) && Number(t.closePrice) > 0
          ? Number(t.closePrice)
          : Number.isFinite(Number(t.priceCurrent)) && Number(t.priceCurrent) > 0
            ? Number(t.priceCurrent)
            : Number.isFinite(Number(t.currentPrice)) && Number(t.currentPrice) > 0
              ? Number(t.currentPrice)
              : undefined,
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

    // Immediately persist any live open MT5 robot orders into VPS SQLite so Robot Hari Ini never misses active positions
    if (this.syncOpenRobotTradesToVps(uid, userState, rt)) {
      this.emit('userUpdated', uid);
    }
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

        const extracted = this.extractBrokerTradeFields(brokerTrade, {
          openPrice: prev.openPrice,
          profit: prev.profit,
          comment: prev.comment,
        });
        const classified = this.classifyClosedBrokerTrade({
          symbol: brokerTrade?.symbol || prev.symbol,
          openPrice: extracted.entryPrice,
          closePrice: extracted.closePrice,
          stopLoss: prev.stopLoss,
          takeProfit: prev.takeProfit,
          netProfit: extracted.netProfit ?? extracted.profit,
          comment: extracted.closeComment || prev.comment,
          side: prev.type === 'SELL' ? 'SELL' : 'BUY',
        });
        const eventType = classified.eventType;
        const note = classified.note;

        const matchedRec = userState.records.find(
          (r) => r.status === 'ordered' && r.ticket !== undefined && String(r.ticket) === ticketKey
        );
        if (matchedRec) {
          this.storage.upsertTradeRecord(uid, {
            ...matchedRec,
            status: 'closed',
            entryPrice: extracted.entryPrice && extracted.entryPrice > 0 ? extracted.entryPrice : matchedRec.entryPrice,
            closePrice: extracted.closePrice,
            netProfit: extracted.netProfit,
            profit: extracted.profit,
            commission: extracted.commission,
            swap: extracted.swap,
            openTimeMs: extracted.openTimeMs ?? matchedRec.openTimeMs,
            closedAtMs: extracted.closedAtMs ?? Date.now(),
            closeComment: extracted.closeComment ?? matchedRec.closeComment,
            closedReason: classified.closedReason,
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
          entryPrice: extracted.entryPrice && extracted.entryPrice > 0 ? extracted.entryPrice : prev.openPrice,
          exitPrice: extracted.closePrice && extracted.closePrice > 0 ? extracted.closePrice : undefined,
          profit: extracted.netProfit ?? extracted.profit,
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
    const freshQuote = this.getCachedBrokerQuote(uid, brokerSym, 25_000);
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

  public prepareForAutoTradeRearm(rawUserId: string): void {
    const uid = sanitizeVpsUserId(rawUserId);
    const rt = this.getRuntime(uid);
    rt.lastError = null;
    rt.nextReconnectAtMs = 0;
    rt.reconnectAttempts = 0;
    rt.liveCheckFailures = 0;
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
      // Poll faster (3s) when Auto Basket TP is active with open positions so floating P/L stays fresh; otherwise 10s
      const hasBasketTpWithOpenTrades =
        rt.mtOpenTrades.length > 0 &&
        userState.autoTradeConfig.enabled &&
        (['bbma', 'grid'] as AutoSignalIndicatorKey[]).some(
          (k) => getStrategyBotRules(userState.indicatorConfig, k, userState.autoTradeConfig).basketTpEnabled
        );
      const livePollIntervalMs = hasBasketTpWithOpenTrades ? 3_000 : 10_000;
      if (!options?.forceVerify && Date.now() - rt.lastSyncAtMs < livePollIntervalMs) {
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
          openTimeMs: (() => {
            const parsed = parseTradeTimeSec(openMatch.openTime)?.sec;
            return parsed && parsed > 0 ? parsed * 1000 : existingRec?.openTimeMs;
          })(),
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
        const extracted = this.extractBrokerTradeFields(closedMatch, {
          openPrice: existingRec?.entryPrice,
          comment: cleanComment,
        });
        const classified = this.classifyClosedBrokerTrade({
          symbol: closedMatch.symbol || intent.brokerSymbol,
          openPrice: extracted.entryPrice,
          closePrice: extracted.closePrice,
          stopLoss: existingRec?.stopLoss ?? null,
          takeProfit: existingRec?.takeProfit ?? null,
          netProfit: extracted.netProfit ?? extracted.profit,
          comment: extracted.closeComment || cleanComment,
          side: intent.side,
        });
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
          entryPrice: extracted.entryPrice && extracted.entryPrice > 0 ? extracted.entryPrice : existingRec?.entryPrice || 0,
          closePrice: extracted.closePrice,
          netProfit: extracted.netProfit,
          profit: extracted.profit,
          commission: extracted.commission,
          swap: extracted.swap,
          openTimeMs: extracted.openTimeMs ?? existingRec?.openTimeMs,
          stopLoss: existingRec?.stopLoss ?? null,
          takeProfit: existingRec?.takeProfit ?? null,
          closeComment: extracted.closeComment,
          closedReason: classified.closedReason,
          status: 'closed',
          note: classified.note || 'Order terisi & sudah ditutup saat pemulihan restart',
          createdAtMs: existingRec?.createdAtMs || intent.createdAtMs,
          closedAtMs: extracted.closedAtMs ?? Date.now(),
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

  private extractBrokerTradeFields(
    bt: any,
    fallback?: { openPrice?: number; profit?: number; comment?: string }
  ): {
    entryPrice?: number;
    closePrice?: number;
    netProfit?: number;
    profit?: number;
    commission?: number;
    swap?: number;
    openTimeMs?: number;
    closedAtMs?: number;
    closeComment?: string;
  } {
    const rawOpen = Number(bt?.openPrice ?? fallback?.openPrice ?? 0);
    const entryPrice = Number.isFinite(rawOpen) && rawOpen > 0 ? rawOpen : undefined;
    const rawClose = Number(bt?.closePrice ?? 0);
    const closePrice = Number.isFinite(rawClose) && rawClose > 0 ? rawClose : undefined;
    const profit =
      typeof bt?.profit === 'number' && Number.isFinite(bt.profit)
        ? bt.profit
        : typeof fallback?.profit === 'number' && Number.isFinite(fallback.profit)
          ? fallback.profit
          : undefined;
    const commission =
      typeof bt?.commission === 'number' && Number.isFinite(bt.commission) ? bt.commission : undefined;
    const swap = typeof bt?.swap === 'number' && Number.isFinite(bt.swap) ? bt.swap : undefined;
    const netProfit =
      typeof bt?.netProfit === 'number' && Number.isFinite(bt.netProfit)
        ? bt.netProfit
        : profit !== undefined
          ? Number((profit + (commission ?? 0) + (swap ?? 0)).toFixed(2))
          : undefined;
    const openSec = parseTradeTimeSec(bt?.openTime)?.sec;
    const closeSec = parseTradeTimeSec(bt?.closeTime)?.sec;
    const openTimeMs = openSec && openSec > 0 ? openSec * 1000 : undefined;
    const closedAtMs = closeSec && closeSec > 0 ? closeSec * 1000 : undefined;
    const rawComment = String(bt?.comment || fallback?.comment || '').trim();
    const closeComment = rawComment || undefined;
    return {
      entryPrice,
      closePrice,
      netProfit,
      profit,
      commission,
      swap,
      openTimeMs,
      closedAtMs,
      closeComment,
    };
  }

  private classifyClosedBrokerTrade(params: {
    symbol?: string;
    openPrice?: number;
    closePrice?: number;
    stopLoss?: number | null;
    takeProfit?: number | null;
    netProfit?: number;
    comment?: string;
    side?: 'BUY' | 'SELL';
  }): {
    eventType: VpsTradeEventType;
    closedReason: 'tp' | 'sl' | 'be' | 'manual' | 'auto';
    note: string;
  } {
    const entryPx = Number(params.openPrice || 0);
    const exitPx = Number(params.closePrice || 0);
    const tpPx = Number(params.takeProfit || 0);
    const slPx = Number(params.stopLoss || 0);
    const commentLower = String(params.comment || '').toLowerCase();
    const tol = entryPx > 0 ? entryPx * 0.0008 : 0.5;
    const fmtHitPx = (v: number | null | undefined): string => {
      const n = Number(v || 0);
      if (!Number.isFinite(n) || n <= 0) return '-';
      const symUp = String(params.symbol || '').toUpperCase();
      const dec = symUp.includes('JPY') ? 3 : /XAU|XAG|GOLD|BTC|ETH|US30|NAS|SPX/.test(symUp) ? 2 : 5;
      return String(Number(n.toFixed(dec)));
    };
    const isTpComment = /\[tp\b|tp\]|\btp\s+\d/i.test(commentLower);
    const isSlComment = /\[sl\b|sl\]|\bsl\s+\d/i.test(commentLower);
    if (isTpComment || (tpPx > 0 && exitPx > 0 && Math.abs(exitPx - tpPx) <= tol)) {
      return {
        eventType: 'order_tp_hit',
        closedReason: 'tp',
        note: `Take Profit tersentuh di broker (${fmtHitPx(exitPx || tpPx)})`,
      };
    }
    if (isSlComment || (slPx > 0 && exitPx > 0 && Math.abs(exitPx - slPx) <= tol)) {
      const net = params.netProfit;
      const isBuy = params.side !== 'SELL';
      const isBeSl =
        entryPx > 0 &&
        slPx > 0 &&
        (isBuy ? slPx >= entryPx : slPx <= entryPx);
      if (typeof net === 'number' && Number.isFinite(net)) {
        if (net > 0.5) {
          return {
            eventType: 'order_sl_hit',
            closedReason: 'auto',
            note: `Trailing SL profit tersentuh di broker (${fmtHitPx(exitPx || slPx)})`,
          };
        }
        if (Math.abs(net) <= 0.5 && isBeSl) {
          return {
            eventType: 'order_sl_hit',
            closedReason: 'be',
            note: `Break Even tersentuh di broker (${fmtHitPx(exitPx || slPx)})`,
          };
        }
        if (Math.abs(net) <= 0.05) {
          return {
            eventType: 'order_sl_hit',
            closedReason: 'be',
            note: `Break Even tersentuh di broker (${fmtHitPx(exitPx || slPx)})`,
          };
        }
        return {
          eventType: 'order_sl_hit',
          closedReason: 'sl',
          note: `Stop Loss tersentuh di broker (${fmtHitPx(exitPx || slPx)})`,
        };
      }
      if (isBeSl) {
        return {
          eventType: 'order_sl_hit',
          closedReason: 'be',
          note: `Break Even / Trailing SL tersentuh di broker (${fmtHitPx(exitPx || slPx)})`,
        };
      }
      return {
        eventType: 'order_sl_hit',
        closedReason: 'sl',
        note: `Stop Loss tersentuh di broker (${fmtHitPx(exitPx || slPx)})`,
      };
    }
    return {
      eventType: 'order_closed_manual',
      closedReason: 'manual',
      note: 'Posisi sudah tertutup di MetaTrader',
    };
  }

  private syncOpenRobotTradesToVps(
    uid: string,
    userState: PersistedUserState,
    rt: MtUserRuntime
  ): boolean {
    const accountNumber = String(userState.mtCredentials?.accountNumber || '').trim();
    if (!accountNumber || !rt.mtOpenTrades || rt.mtOpenTrades.length === 0) return false;
    const platform = userState.mtCredentials?.platform;
    const nowMs = Date.now();

    const freshState = this.storage.getUserState(uid);
    const existingByTicket = new Map<string, MtAutoTradeRecord>();
    for (const rec of freshState.records) {
      const t = rec.ticket !== undefined && rec.ticket !== null ? String(rec.ticket).trim() : '';
      if (!t || t === '0' || t.startsWith('opt_')) continue;
      const recAcc = String(rec.accountNumber || '').trim();
      if (!recAcc || recAcc !== accountNumber) continue;
      if (!existingByTicket.has(t)) {
        existingByTicket.set(t, rec);
      }
    }

    let changed = false;
    for (const openTrade of rt.mtOpenTrades) {
      const ticketStr = openTrade?.ticket !== undefined ? String(openTrade.ticket).trim() : '';
      if (!ticketStr || ticketStr === '0' || ticketStr.startsWith('opt_')) continue;
      const existingRec = existingByTicket.get(ticketStr);
      if (existingRec?.manual === true) continue;
      const openComment = String(openTrade.comment || '').trim();
      const openHasBotComment = isBotOrderComment(openComment);
      if (openComment && !openHasBotComment && !isBrokerAutoCloseCommentOnly(openComment)) continue;
      const existingIsVerifiedBot = Boolean(existingRec && isVerifiedVpsRobotRecord(existingRec));
      if (!openHasBotComment && !existingIsVerifiedBot) continue;

      const verifiedBotComment = openHasBotComment
        ? openComment
        : existingRec?.comment && isBotOrderComment(existingRec.comment)
          ? existingRec.comment
          : undefined;
      const parsedComment = parseBotOrderComment(verifiedBotComment || openComment || existingRec?.comment);
      const primaryIndicator: AutoSignalIndicatorKey =
        parsedComment?.indicatorKey || existingRec?.primaryIndicator || 'bbma';
      const openSec = parseTradeTimeSec(openTrade.openTime)?.sec;
      const openTimeMs = openSec && openSec > 0 ? openSec * 1000 : existingRec?.openTimeMs;
      const symbolCode =
        existingRec?.symbolCode || resolveCanonicalSymbolCode(openTrade.symbol) || openTrade.symbol;
      const side: 'BUY' | 'SELL' =
        String(openTrade.type || '').toUpperCase().includes('SELL') ||
        parsedComment?.side === 'SELL' ||
        existingRec?.side === 'SELL'
          ? 'SELL'
          : 'BUY';
      const sl = openTrade.stopLoss && openTrade.stopLoss > 0 ? openTrade.stopLoss : existingRec?.stopLoss ?? null;
      const tp = openTrade.takeProfit && openTrade.takeProfit > 0 ? openTrade.takeProfit : existingRec?.takeProfit ?? null;
      const profit =
        typeof openTrade.profit === 'number' && Number.isFinite(openTrade.profit)
          ? openTrade.profit
          : existingRec?.profit;
      const entryPx = Number(openTrade.openPrice || existingRec?.entryPrice || 0);
      const needsUpdate =
        !existingRec ||
        existingRec.status !== 'ordered' ||
        existingRec.openTimeMs !== openTimeMs ||
        (existingRec.entryPrice !== entryPx && entryPx > 0) ||
        existingRec.stopLoss !== sl ||
        existingRec.takeProfit !== tp ||
        existingRec.primaryIndicator !== primaryIndicator ||
        Boolean(verifiedBotComment && !isBotOrderComment(existingRec.comment));

      if (!needsUpdate) continue;

      const nextRecord: MtAutoTradeRecord = {
        signalId: existingRec?.signalId || `mt_vps_${accountNumber}_${ticketStr}`,
        accountNumber,
        platform: platform || existingRec?.platform,
        primaryIndicator,
        indicators: existingRec?.indicators?.length ? existingRec.indicators : [primaryIndicator],
        comment: verifiedBotComment || existingRec?.comment || openTrade.comment,
        symbolCode,
        brokerSymbol: openTrade.symbol || existingRec?.brokerSymbol || symbolCode,
        side,
        timeframeLabel: parsedComment?.timeframeLabel || existingRec?.timeframeLabel || 'M5',
        lots: Number(openTrade.lots || existingRec?.lots || 0),
        ticket: openTrade.ticket,
        entryPrice: entryPx,
        stopLoss: sl,
        takeProfit: tp,
        profit,
        openTimeMs,
        status: 'ordered',
        note:
          existingRec?.status === 'ordered' && existingRec?.note
            ? existingRec.note
            : `Disinkronkan dari MT5 aktif (#${ticketStr})`,
        createdAtMs: existingRec?.createdAtMs || openTimeMs || nowMs,
      };
      this.storage.upsertTradeRecord(uid, nextRecord);
      existingByTicket.set(ticketStr, nextRecord);
      changed = true;
    }
    return changed;
  }

  private async syncBrokerRobotHistoryToVps(
    uid: string,
    userState: PersistedUserState,
    rt: MtUserRuntime,
    options?: { force?: boolean }
  ): Promise<void> {
    if (!rt.mtSessionId) return;
    const accountNumber = String(userState.mtCredentials?.accountNumber || '').trim();
    if (!accountNumber) return;
    const platform = userState.mtCredentials?.platform;

    // 1) Always backfill live open robot orders first (independent of closed history API latency/errors)
    let changedCount = this.syncOpenRobotTradesToVps(uid, userState, rt) ? 1 : 0;

    const nowMs = Date.now();
    const isInitial = !rt.lastHistoryBackfillAtMs;
    if (!options?.force && !isInitial && nowMs - (rt.lastHistoryBackfillAtMs || 0) < 45_000) {
      if (changedCount > 0) this.emit('userUpdated', uid);
      return;
    }
    // Set timestamp optimistically with shorter retry window if request fails
    rt.lastHistoryBackfillAtMs = nowMs;

    try {
      const fromIso = new Date(nowMs - 90 * 86_400_000).toISOString();
      const ordersRes = await this.journalCall(
        `/api/journal/orders?sessionId=${encodeURIComponent(rt.mtSessionId)}&from=${encodeURIComponent(fromIso)}`,
        'GET'
      ).catch(() => null);
      if (!ordersRes?.success || !Array.isArray(ordersRes.trades)) {
        // Retry in 15s if transient fetch failure
        rt.lastHistoryBackfillAtMs = nowMs - (45_000 - 15_000);
        if (changedCount > 0) this.emit('userUpdated', uid);
        return;
      }

      const freshState = this.storage.getUserState(uid);
      const existingByTicket = new Map<string, MtAutoTradeRecord>();
      for (const rec of freshState.records) {
        const t = rec.ticket !== undefined && rec.ticket !== null ? String(rec.ticket).trim() : '';
        if (!t || t === '0' || t.startsWith('opt_')) continue;
        const recAcc = String(rec.accountNumber || '').trim();
        if (!recAcc || recAcc !== accountNumber) continue;
        if (!existingByTicket.has(t)) {
          existingByTicket.set(t, rec);
        }
      }

      // 2) Backfill closed MT5 robot orders into VPS SQLite with full broker P/L, close price, and close reason
      const openTicketSet = new Set(rt.mtOpenTrades.map((t) => String(t.ticket).trim()));
      for (const bt of ordersRes.trades) {
        const ticketStr = bt?.ticket !== undefined && bt?.ticket !== null ? String(bt.ticket).trim() : '';
        if (!ticketStr || ticketStr === '0' || ticketStr.startsWith('opt_')) continue;
        if (openTicketSet.has(ticketStr)) continue;
        const existingRec = existingByTicket.get(ticketStr);
        if (existingRec?.manual === true) continue;
        const rawBtComment = String(bt.comment || '').trim();
        const btHasBotComment = isBotOrderComment(rawBtComment);
        const existingIsVerifiedBot = Boolean(existingRec && isVerifiedVpsRobotRecord(existingRec));
        const existingHasBotComment = Boolean(existingRec?.comment && isBotOrderComment(existingRec.comment));
        if (
          rawBtComment &&
          !btHasBotComment &&
          !isBrokerAutoCloseCommentOnly(rawBtComment) &&
          !existingHasBotComment
        ) {
          continue;
        }
        if (!btHasBotComment && !existingIsVerifiedBot) continue;

        const verifiedBotComment = btHasBotComment
          ? rawBtComment
          : existingHasBotComment
            ? existingRec!.comment
            : undefined;
        const parsedComment = parseBotOrderComment(verifiedBotComment || bt.comment || existingRec?.comment);
        const primaryIndicator: AutoSignalIndicatorKey =
          parsedComment?.indicatorKey || existingRec?.primaryIndicator || 'bbma';
        const symbolCode =
          existingRec?.symbolCode || resolveCanonicalSymbolCode(bt.symbol) || bt.symbol;
        const side: 'BUY' | 'SELL' =
          String(bt.type || '').toUpperCase().includes('SELL') ||
          parsedComment?.side === 'SELL' ||
          existingRec?.side === 'SELL'
            ? 'SELL'
            : 'BUY';
        const extracted = this.extractBrokerTradeFields(bt, {
          openPrice: existingRec?.entryPrice,
          comment: verifiedBotComment || existingRec?.comment,
        });
        const sl = bt.stopLoss && Number(bt.stopLoss) > 0 ? Number(bt.stopLoss) : existingRec?.stopLoss ?? null;
        const tp = bt.takeProfit && Number(bt.takeProfit) > 0 ? Number(bt.takeProfit) : existingRec?.takeProfit ?? null;
        const classified = this.classifyClosedBrokerTrade({
          symbol: bt.symbol || existingRec?.brokerSymbol || symbolCode,
          openPrice: extracted.entryPrice,
          closePrice: extracted.closePrice,
          stopLoss: sl,
          takeProfit: tp,
          netProfit: extracted.netProfit ?? extracted.profit,
          comment: extracted.closeComment || verifiedBotComment || existingRec?.comment,
          side,
        });

        const nextClosedAtMs =
          extracted.closedAtMs ??
          existingRec?.closedAtMs ??
          extracted.openTimeMs ??
          existingRec?.openTimeMs ??
          nowMs;
        const nextOpenTimeMs = extracted.openTimeMs ?? existingRec?.openTimeMs;
        const nextLots = Number(bt.lots || existingRec?.lots || 0);
        const needsUpdate =
          !existingRec ||
          existingRec.status !== 'closed' ||
          (extracted.entryPrice !== undefined &&
            extracted.entryPrice > 0 &&
            existingRec.entryPrice !== extracted.entryPrice) ||
          (extracted.closePrice !== undefined && existingRec.closePrice !== extracted.closePrice) ||
          (extracted.netProfit !== undefined && existingRec.netProfit !== extracted.netProfit) ||
          (extracted.commission !== undefined && existingRec.commission !== extracted.commission) ||
          (extracted.swap !== undefined && existingRec.swap !== extracted.swap) ||
          (nextLots > 0 && existingRec.lots !== nextLots) ||
          (nextOpenTimeMs !== undefined && existingRec.openTimeMs !== nextOpenTimeMs) ||
          (extracted.closedAtMs !== undefined && existingRec.closedAtMs !== extracted.closedAtMs) ||
          existingRec.closedReason !== classified.closedReason ||
          existingRec.primaryIndicator !== primaryIndicator ||
          Boolean(verifiedBotComment && !isBotOrderComment(existingRec.comment));

        if (!needsUpdate) continue;

        const nextRecord: MtAutoTradeRecord = {
          signalId: existingRec?.signalId || `mt_vps_${accountNumber}_${ticketStr}`,
          accountNumber,
          platform: platform || existingRec?.platform,
          primaryIndicator,
          indicators: existingRec?.indicators?.length ? existingRec.indicators : [primaryIndicator],
          comment: verifiedBotComment || existingRec?.comment || extracted.closeComment,
          symbolCode,
          brokerSymbol: bt.symbol || existingRec?.brokerSymbol || symbolCode,
          side,
          timeframeLabel: parsedComment?.timeframeLabel || existingRec?.timeframeLabel || 'M5',
          lots: Number(bt.lots || existingRec?.lots || 0),
          ticket: bt.ticket,
          entryPrice: extracted.entryPrice && extracted.entryPrice > 0 ? extracted.entryPrice : existingRec?.entryPrice || 0,
          closePrice: extracted.closePrice,
          netProfit: extracted.netProfit,
          profit: extracted.profit,
          commission: extracted.commission,
          swap: extracted.swap,
          openTimeMs: nextOpenTimeMs,
          stopLoss: sl,
          takeProfit: tp,
          closeComment: extracted.closeComment,
          closedReason: classified.closedReason,
          status: 'closed',
          note: existingRec?.status === 'closed' && existingRec?.note ? existingRec.note : classified.note,
          createdAtMs: existingRec?.createdAtMs || nextOpenTimeMs || nextClosedAtMs,
          closedAtMs: nextClosedAtMs,
        };
        this.storage.upsertTradeRecord(uid, nextRecord);
        existingByTicket.set(ticketStr, nextRecord);
        changedCount += 1;
      }

      if (changedCount > 0) {
        this.emit('userUpdated', uid);
      }
    } catch {
      rt.lastHistoryBackfillAtMs = nowMs - (45_000 - 15_000);
    }
  }

  private async reconcileClosedTradesFromBroker(uid: string, userState: PersistedUserState, rt: MtUserRuntime) {
    if (!rt.mtOpenTradesVerified) return;
    const openSet = new Set(rt.mtOpenTrades.map((t) => String(t.ticket)));
    const closedRecords = userState.records.filter(
      (rec) => rec.status === 'ordered' && rec.ticket !== undefined && !openSet.has(String(rec.ticket)) && Date.now() - rec.createdAtMs > 8_000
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
      const extracted = this.extractBrokerTradeFields(brokerTrade, {
        openPrice: rec.entryPrice,
        comment: rec.comment,
      });
      const classified = this.classifyClosedBrokerTrade({
        symbol: brokerTrade?.symbol || rec.brokerSymbol || rec.symbolCode,
        openPrice: extracted.entryPrice,
        closePrice: extracted.closePrice,
        stopLoss: rec.stopLoss,
        takeProfit: rec.takeProfit,
        netProfit: extracted.netProfit ?? extracted.profit,
        comment: extracted.closeComment || rec.comment,
        side: rec.side,
      });

      this.storage.upsertTradeRecord(uid, {
        ...rec,
        status: 'closed',
        entryPrice: extracted.entryPrice && extracted.entryPrice > 0 ? extracted.entryPrice : rec.entryPrice,
        closePrice: extracted.closePrice,
        netProfit: extracted.netProfit,
        profit: extracted.profit,
        commission: extracted.commission,
        swap: extracted.swap,
        openTimeMs: extracted.openTimeMs ?? rec.openTimeMs,
        closedAtMs: extracted.closedAtMs ?? Date.now(),
        closeComment: extracted.closeComment ?? rec.closeComment,
        closedReason: classified.closedReason,
        note: classified.note,
      });
      changed = true;

      this.emitTradeEvent({
        type: classified.eventType,
        eventId: `ord_close_${uid}_${tKey}`,
        userId: uid,
        symbol: rec.symbolCode,
        brokerSymbol: brokerTrade?.symbol || rec.brokerSymbol,
        side: rec.side,
        lots: Number(brokerTrade?.lots || rec.lots),
        ticket: rec.ticket,
        entryPrice: extracted.entryPrice && extracted.entryPrice > 0 ? extracted.entryPrice : rec.entryPrice,
        exitPrice: extracted.closePrice && extracted.closePrice > 0 ? extracted.closePrice : undefined,
        profit: extracted.netProfit ?? extracted.profit,
        stopLoss: rec.stopLoss,
        takeProfit: rec.takeProfit,
        accountNumber: userState.mtCredentials?.accountNumber,
        platform: userState.mtCredentials?.platform,
        currency: rt.mtLastSummary?.currency || 'USD',
        reason: classified.note,
        timestampMs: Date.now(),
      });
    }

    if (changed) {
      rt.lastHistoryBackfillAtMs = 0;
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
      const extractedClose = this.extractBrokerTradeFields(brokerClosed, {
        openPrice: snapshotPrev?.openPrice,
        profit: typeof res.profit === 'number' ? res.profit : snapshotPrev?.profit,
        comment: snapshotPrev?.comment,
      });
      const fallbackExitPx = Number(extractedClose.closePrice || res.closePrice || res.price || 0);
      let matchedRec: MtAutoTradeRecord | undefined;

      for (const rec of userState.records) {
        if (String(rec.ticket) === key && rec.status === 'ordered') {
          matchedRec = rec;
          this.storage.upsertTradeRecord(uid, {
            ...rec,
            status: 'closed',
            entryPrice: extractedClose.entryPrice && extractedClose.entryPrice > 0 ? extractedClose.entryPrice : rec.entryPrice,
            closePrice: fallbackExitPx > 0 ? fallbackExitPx : undefined,
            netProfit: extractedClose.netProfit,
            profit: extractedClose.profit,
            commission: extractedClose.commission,
            swap: extractedClose.swap,
            openTimeMs: extractedClose.openTimeMs ?? rec.openTimeMs,
            closedAtMs: extractedClose.closedAtMs ?? Date.now(),
            closeComment: extractedClose.closeComment ?? rec.closeComment,
            closedReason: 'auto',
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
    this.storage.addLog(
      'warn',
      `Gagal Auto-Close tiket #${String(ticket)} (${reasonNote}): ${res?.error || 'respons broker tidak berhasil'}`,
      uid
    );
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

  private findMatchingLiveBrokerOrder(
    rt: MtUserRuntime,
    sig: AutoSignalItem
  ): MtOpenTradeSnapshot | null {
    if (!rt.mtOpenTrades || rt.mtOpenTrades.length === 0) return null;
    const sigCanon = resolveCanonicalSymbolCode(sig.symbolCode);
    const sigTf = String(sig.timeframeLabel || '').trim().toUpperCase();
    for (const t of rt.mtOpenTrades) {
      if (!t || t.ticket === undefined) continue;
      if (String(t.type || '').trim().toUpperCase() !== sig.side) continue;
      const comment = String(t.comment || '').trim();
      if (
        comment &&
        matchesBotOrderComment(comment, sig) &&
        isBrokerTradeConsistentWithSignal(t as JournalTrade, sig)
      ) {
        return t;
      }
      // Also prevent duplicate same-direction bot order on the exact same canonical symbol + TF + strategy
      // (protects against confirmCandleTime shifts on rescan or MFX_ vs MFXVPS_ races).
      if (comment && isBotOrderComment(comment)) {
        const parsed = parseBotOrderComment(comment);
        const tradeCanon = resolveCanonicalSymbolCode(t.symbol || '');
        const sameCanon = Boolean(sigCanon && tradeCanon && sigCanon === tradeCanon);
        const sameTf = Boolean(parsed?.timeframeLabel && sigTf && parsed.timeframeLabel === sigTf);
        const sameInd = !parsed?.indicatorKey || parsed.indicatorKey === sig.primaryIndicator;
        if (sameCanon && sameTf && sameInd) {
          // For GRID strategy, allow distinct ladder levels / candle bars to open independently
          // while still deduplicating rescans/races of the same bar.
          if (
            sig.primaryIndicator === 'grid' &&
            parsed?.isStructuredV2 &&
            typeof parsed.confirmTimeSec === 'number' &&
            parsed.confirmTimeSec > 0 &&
            Math.abs(parsed.confirmTimeSec - sig.confirmCandleTime) >= Math.max(30, sig.timeframeSec * 0.5)
          ) {
            continue;
          }
          return t;
        }
      }
    }
    return null;
  }

  private async verifyAmbiguousSendOnBroker(
    rt: MtUserRuntime,
    uid: string,
    userState: PersistedUserState,
    sig: AutoSignalItem,
    brokerSym: string,
    sentAfterMs: number,
    expectedLots?: number
  ): Promise<MtOpenTradeSnapshot | null> {
    if (!rt.mtSessionId) return null;
    try {
      const liveRes = await this.journalCall(
        `/api/journal/live?sessionId=${encodeURIComponent(rt.mtSessionId)}`,
        'GET'
      ).catch(() => null);
      if (liveRes?.success && liveRes.openTradesOk && Array.isArray(liveRes.openTrades)) {
        const norm = this.normalizeOpenTrades(liveRes.openTrades);
        this.inspectLiveOpenTradesDiff(uid, userState, rt, norm);
        const exact = this.findMatchingLiveBrokerOrder(rt, sig);
        if (exact) return exact;
        const knownTickets = new Set<string>();
        for (const rec of userState.records) {
          if (rec.ticket !== undefined && rec.ticket !== null) knownTickets.add(String(rec.ticket));
        }
        for (const oi of this.storage.getOrderIntentsForUser(uid)) {
          if (oi.status === 'sent' && oi.ticket) knownTickets.add(String(oi.ticket));
        }
        const targetCanon = resolveCanonicalSymbolCode(brokerSym || sig.symbolCode);
        const recentSameSide = norm.find((t) => {
          const tKey = String(t.ticket);
          if (knownTickets.has(tKey)) return false;
          if (String(t.type || '').toUpperCase() !== sig.side) return false;
          if (resolveCanonicalSymbolCode(t.symbol || '') !== targetCanon) return false;
          const rawComment = String(t.comment || '').trim();
          if (rawComment && !matchesBotOrderComment(rawComment, sig)) return false;
          if (
            typeof expectedLots === 'number' &&
            expectedLots > 0 &&
            Math.abs(Number(t.lots || 0) - expectedLots) >= 0.005
          ) {
            return false;
          }
          const parsedTime = parseTradeTimeSec(t.openTime);
          if (parsedTime?.hasExplicitTimezone) {
            const openMs = parsedTime.sec * 1000;
            return openMs >= sentAfterMs - 5_000 && openMs <= sentAfterMs + 30_000;
          }
          return false;
        });
        if (recentSameSide) return recentSameSide;
      }
    } catch {
      // ignore live verification failure
    }
    return null;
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

    // Institutional Entry Protection (Session Time, News Filter, HMR Guard, & Wide Spread / SL-Ratio Guard)
    // Evaluated BEFORE acquiring order intent lock or closing opposite open positions
    if (
      !invalidSl &&
      !invalidTp &&
      (stratBotRules.sessionFilterEnabled ||
        stratBotRules.newsFilterEnabled ||
        stratBotRules.hmrFilterEnabled ||
        stratBotRules.spreadFilterEnabled)
    ) {
      const mdQuote = this.marketData.getBrokerBidAsk(uid, brokerSym, 25_000);
      const freshQuote = this.getCachedBrokerQuote(uid, brokerSym, 25_000);
      const bidPx = mdQuote?.bid || freshQuote?.bid || 0;
      const askPx = mdQuote?.ask || freshQuote?.ask || 0;
      const spreadPx =
        bidPx > 0 && askPx > bidPx
          ? askPx - bidPx
          : mdQuote?.spread || freshQuote?.spread || 0;

      const economicEvents =
        stratBotRules.newsFilterEnabled || stratBotRules.hmrFilterEnabled
          ? await this.getInstitutionalEconomicEventsForGuard()
          : [];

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

      const guardDecimals =
        typeof brokerMeta?.digits === 'number' &&
        Number.isFinite(brokerMeta.digits) &&
        brokerMeta.digits >= 0 &&
        brokerMeta.digits <= 8
          ? Math.round(brokerMeta.digits)
          : syncedSig.decimals;
      const guardResult = evaluateInstitutionalEntryGuard({
        symbolCode: syncedSig.symbolCode,
        brokerSymbol: brokerSym,
        decimals: guardDecimals,
        pipSize: syncedSig.pipSize,
        timeframeLabel: syncedSig.timeframeLabel,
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
        const prevHold = this.guardHoldMap.get(holdKey);
        const shouldLogHold =
          !prevHold ||
          prevHold.lastCode !== guardResult.reasonCode ||
          nowGuardMs - prevHold.lastLogAtMs >= 60_000;
        this.guardHoldMap.set(holdKey, {
          lastEvalAtMs: nowGuardMs,
          lastLogAtMs: shouldLogHold ? nowGuardMs : prevHold.lastLogAtMs,
          lastCode: guardResult.reasonCode,
          lastSpreadPrice: spreadPx > 0 ? spreadPx : null,
        });
        if (shouldLogHold) {
          this.storage.addLog(
            'warn',
            `Order ${sig.side} ${brokerSym} (${sig.timeframeLabel}) ditahan proteksi: ${guardResult.reason || guardResult.reasonCode}`,
            uid
          );
          this.emit('userUpdated', uid);
        }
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
      this.guardHoldMap.delete(`${uid}::${sig.id}`);
    }

    // Hard live-broker deduplication guard: never send a second order if a matching bot trade is already open
    const existingLiveOrder = this.findMatchingLiveBrokerOrder(rt, syncedSig);
    if (existingLiveOrder && existingLiveOrder.ticket !== undefined) {
      const existingPx =
        existingLiveOrder.openPrice && existingLiveOrder.openPrice > 0
          ? Number(existingLiveOrder.openPrice)
          : livePx;
      this.storage.resolveOrderIntent(uid, sig.id, {
        status: 'sent',
        ticket: String(existingLiveOrder.ticket),
        errorMessage: null,
      });
      this.storage.upsertTradeRecord(uid, {
        signalId: sig.id,
        accountNumber: userState.mtCredentials?.accountNumber,
        platform: userState.mtCredentials?.platform,
        primaryIndicator: sig.primaryIndicator,
        indicators: sig.indicators,
        comment: existingLiveOrder.comment || comment,
        symbolCode: sig.symbolCode,
        brokerSymbol: existingLiveOrder.symbol || brokerSym,
        side: sig.side,
        timeframeLabel: sig.timeframeLabel,
        lots: Number(existingLiveOrder.lots || stratBotRules.lotSize),
        ticket: existingLiveOrder.ticket,
        entryPrice: existingPx,
        stopLoss: existingLiveOrder.stopLoss && existingLiveOrder.stopLoss > 0 ? existingLiveOrder.stopLoss : null,
        takeProfit: existingLiveOrder.takeProfit && existingLiveOrder.takeProfit > 0 ? existingLiveOrder.takeProfit : null,
        openTimeMs: (() => {
          const parsed = parseTradeTimeSec(existingLiveOrder.openTime)?.sec;
          return parsed && parsed > 0 ? parsed * 1000 : undefined;
        })(),
        status: 'ordered',
        note: `Disinkronkan dari posisi aktif broker (#${existingLiveOrder.ticket}) — duplikat dicegah`,
        createdAtMs: Date.now(),
      });
      this.storage.addLog(
        'info',
        `Duplikat dicegah: ${sig.side} ${existingLiveOrder.symbol || brokerSym} sudah aktif di broker (#${existingLiveOrder.ticket})`,
        uid
      );
      this.emit('userUpdated', uid);
      return;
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
      const targetTf = String(sig.timeframeLabel || '').trim().toUpperCase();
      const oppTrades = rt.mtOpenTrades.filter((t) => {
        if (resolveCanonicalSymbolCode(t.symbol) !== targetCanon) return false;
        if (t.type.toUpperCase() === sig.side) return false;
        const ownership = this.resolveOpenTradeOwnership(t, userState.records, signalsById);
        if (!ownership || ownership.indicatorKey !== sig.primaryIndicator) return false;
        if (targetTf && ownership.timeframeLabel !== targetTf) return false;
        return true;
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

    const sendStartedAtMs = Date.now();
    let res = await sendOrderOnce();

    if (!res?.success) {
      const errLow = String(res?.error || '').toLowerCase();
      const isAmbiguousTransportErr =
        /timeout|timed out|network|fetch failed|econnreset|socket hang up|aborted|502|503|504/i.test(
          errLow
        );
      if (isAmbiguousTransportErr) {
        const alreadyOpened = await this.verifyAmbiguousSendOnBroker(
          rt,
          uid,
          this.storage.getUserState(uid),
          syncedSig,
          brokerSym,
          sendStartedAtMs,
          stratBotRules.lotSize
        );
        if (alreadyOpened && alreadyOpened.ticket !== undefined) {
          res = {
            success: true,
            ticket: alreadyOpened.ticket,
            symbol: alreadyOpened.symbol || brokerSym,
            price: alreadyOpened.openPrice || livePx,
          };
          appliedSl = alreadyOpened.stopLoss && alreadyOpened.stopLoss > 0 ? alreadyOpened.stopLoss : 0;
          appliedTp = alreadyOpened.takeProfit && alreadyOpened.takeProfit > 0 ? alreadyOpened.takeProfit : 0;
        }
      }
    }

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
      const isAmbiguousTransportErr =
        /timeout|timed out|network|fetch failed|econnreset|socket hang up|aborted|502|503|504/i.test(
          errLow
        );

      if (isDeadSession) {
        const reconnected = await this.ensureMtSessionConnected(uid, {
          bypassBackoff: true,
          forceVerify: true,
        });
        if (reconnected && rt.mtSessionId) {
          const alreadyOpened = this.findMatchingLiveBrokerOrder(rt, syncedSig);
          if (alreadyOpened && alreadyOpened.ticket !== undefined) {
            res = {
              success: true,
              ticket: alreadyOpened.ticket,
              symbol: alreadyOpened.symbol || brokerSym,
              price: alreadyOpened.openPrice || livePx,
            };
          } else {
            res = await sendOrderOnce();
          }
        }
      } else if (isRateLim && !isAmbiguousTransportErr) {
        await new Promise((r) => setTimeout(r, 1500));
        res = await sendOrderOnce();
      }
    }

    let needsImmediateProtectionSync = false;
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
        const fillPx = rawRes.price && Number(rawRes.price) > 0 ? Number(rawRes.price) : livePx;
        const desiredSlFromFill =
          stopLoss > 0 && syncedSig.customSlPips && syncedSig.customSlPips > 0
            ? roundPriceDecimals(
                Math.max(minPrice, fillPx - dir * syncedSig.customSlPips * pipUnit),
                syncedSig.decimals
              )
            : stopLoss;
        const desiredTpFromFill =
          takeProfit > 0 && activeCustomTpPips && activeCustomTpPips > 0
            ? roundPriceDecimals(
                Math.max(minPrice, fillPx + dir * activeCustomTpPips * pipUnit),
                syncedSig.decimals
              )
            : takeProfit;

        let targetSl = desiredSlFromFill;
        let targetTp = desiredTpFromFill;
        let modOk = false;
        const retryDelays = [0, 350, 750, 1200];
        for (let attempt = 0; attempt < retryDelays.length; attempt++) {
          if (retryDelays[attempt] > 0) {
            await new Promise((r) => setTimeout(r, retryDelays[attempt]));
          }
          // Refresh closing quote on retries to ensure stop distance respects broker spread
          if (attempt > 0) {
            await this.ensureFreshBrokerQuotesForOpenTrades(uid, rt, [rawRes.symbol || brokerSym]);
            const q = this.brokerQuoteCache.get(`${uid}::${rawRes.symbol || brokerSym}`);
            const closingPx = isBuy ? q?.bid || fillPx : q?.ask || fillPx;
            const spread = q?.spread && q.spread > 0 ? q.spread : pipUnit * 0.5;
            const safeDist = Math.max(spread * 1.25, pipUnit * (0.5 + attempt * 0.75));
            if (targetSl > 0 && (isBuy ? targetSl >= closingPx - safeDist : targetSl <= closingPx + safeDist)) {
              targetSl = roundPriceDecimals(
                isBuy ? Math.max(minPrice, closingPx - safeDist) : closingPx + safeDist,
                syncedSig.decimals
              );
            }
            if (targetTp > 0 && (isBuy ? targetTp <= closingPx + safeDist : targetTp >= closingPx - safeDist)) {
              targetTp = roundPriceDecimals(
                isBuy ? closingPx + safeDist : Math.max(minPrice, closingPx - safeDist),
                syncedSig.decimals
              );
            }
          }
          const modRes = await this.journalCall('/api/journal/order/modify', 'POST', {
            sessionId: rt.mtSessionId,
            ticket: rawRes.ticket,
            symbol: rawRes.symbol || brokerSym,
            stopLoss: targetSl > 0 ? targetSl : 0,
            takeProfit: targetTp > 0 ? targetTp : 0,
          }).catch(() => null);
          if (modRes?.success) {
            modOk = true;
            appliedSl = targetSl;
            appliedTp = targetTp;
            break;
          }
        }
        if (!modOk) {
          appliedSl = 0;
          appliedTp = 0;
          needsImmediateProtectionSync = true;
          this.modifyAttemptCooldown.delete(`${uid}:${String(rawRes.ticket)}`);
          this.storage.addLog(
            'warn',
            `Peringatan: Order #${rawRes.ticket} (${rawRes.symbol || brokerSym}) terbuka tanpa SL/TP — proteksi akan segera dicoba ulang otomatis`,
            uid
          );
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
      openTimeMs: nowMs,
      status: 'ordered',
      note: needsImmediateProtectionSync
        ? `VPS Auto · Proteksi SL/TP menunggu sync ulang`
        : `VPS Auto · ${slLabel} · ${tpLabel}`,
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
          const connected = await this.ensureMtSessionConnected(uid);
          if (connected) {
            await this.syncBrokerRobotHistoryToVps(uid, this.storage.getUserState(uid), this.getRuntime(uid));
          }
        }
        continue;
      }

      await this.processSignalsForUser(uid, this.storage.getUserSignals(uid));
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
    if (nowMs - lastSync < 250) return;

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
      await this.autoCloseOpenTradesOnBasketTp(uid, this.storage.getUserState(uid), rt, byId);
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

  public triggerPendingOrdersOnTick(
    rawUserId: string | undefined,
    symbolCode: string,
    liveSpreadPrice?: number | null
  ): void {
    if (!this.started || this.guardHoldMap.size === 0) return;
    const targetCanon = resolveCanonicalSymbolCode(symbolCode || '');
    const candidateUids = rawUserId ? [sanitizeVpsUserId(rawUserId)] : this.storage.getUserIds();
    const nowMs = Date.now();

    for (const uid of candidateUids) {
      const prefix = `${uid}::`;
      let shouldRetry = false;
      for (const [key, entry] of this.guardHoldMap.entries()) {
        if (!key.startsWith(prefix)) continue;
        const isTransient =
          entry.lastCode === 'wide_spread' ||
          entry.lastCode === 'spread_sl_ratio' ||
          entry.lastCode === 'hmr_margin_low' ||
          entry.lastCode === 'stale_quote';
        if (!isTransient) continue;
        if (entry.lastCode === 'stale_quote') {
          shouldRetry = true;
          break;
        }
        if (
          (entry.lastCode === 'wide_spread' || entry.lastCode === 'spread_sl_ratio') &&
          typeof liveSpreadPrice === 'number' &&
          Number.isFinite(liveSpreadPrice) &&
          liveSpreadPrice > 0 &&
          typeof entry.lastSpreadPrice === 'number' &&
          entry.lastSpreadPrice > 0 &&
          liveSpreadPrice < entry.lastSpreadPrice
        ) {
          shouldRetry = true;
          break;
        }
        if (nowMs - entry.lastEvalAtMs >= 1_000) {
          shouldRetry = true;
          break;
        }
      }
      if (!shouldRetry) continue;
      const userState = this.storage.getUserState(uid);
      if (!userState.autoTradeConfig.enabled || !userState.mtCredentials?.accountNumber) continue;
      const sigs = this.storage.getUserSignals(uid);
      if (
        targetCanon &&
        !sigs.some(
          (s) =>
            !s.isClosed &&
            s.status === 'RUNNING' &&
            resolveCanonicalSymbolCode(s.symbolCode) === targetCanon
        )
      ) {
        continue;
      }
      if (this.busyUsers.has(uid)) {
        this.pendingUsers.add(uid);
        continue;
      }
      void this.processSignalsForUser(uid, sigs);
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
            retryAfterMs: 300,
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

    const buildFallbackSignalForOpenTrade = (
      rec: MtAutoTradeRecord | null,
      openTrade: MtOpenTradeSnapshot
    ): AutoSignalItem | null => {
      const openPx = Number(openTrade.openPrice || rec?.entryPrice || 0);
      if (!Number.isFinite(openPx) || openPx <= 0) return null;
      const comment = String(openTrade.comment || rec?.comment || '');
      const parsed = parseBotOrderComment(comment);
      if (!rec && !parsed) return null;
      const brokerSym = String(openTrade.symbol || rec?.brokerSymbol || rec?.symbolCode || '').trim();
      const symCode = resolveCanonicalSymbolCode(brokerSym) || brokerSym;
      const symUp = brokerSym.toUpperCase();
      const brokerMeta = this.getBrokerSymbolMetaForUser(uid, brokerSym);
      const decimals =
        typeof brokerMeta?.digits === 'number' && Number.isFinite(brokerMeta.digits) && brokerMeta.digits >= 0 && brokerMeta.digits <= 8
          ? Math.round(brokerMeta.digits)
          : symUp.includes('JPY')
            ? 3
            : /XAU|XAG|GOLD|BTC|ETH|US30|NAS|SPX/.test(symUp)
              ? 2
              : 5;
      const pipSize =
        typeof brokerMeta?.pipSize === 'number' && Number.isFinite(brokerMeta.pipSize) && brokerMeta.pipSize > 0
          ? brokerMeta.pipSize
          : undefined;
      const side: 'BUY' | 'SELL' =
        String(openTrade.type || '').toUpperCase().includes('SELL') ||
        parsed?.side === 'SELL' ||
        rec?.side === 'SELL'
          ? 'SELL'
          : 'BUY';
      const primaryIndicator: AutoSignalIndicatorKey =
        parsed?.indicatorKey === 'grid' || rec?.primaryIndicator === 'grid' ? 'grid' : 'bbma';
      const timeframeLabel = parsed?.timeframeLabel || rec?.timeframeLabel || 'M5';
      const tfMatch = /^([MDWH])(\d+)$/i.exec(timeframeLabel);
      const timeframeSec = tfMatch
        ? Math.max(60, Number(tfMatch[2]) * (tfMatch[1].toUpperCase() === 'H' ? 3600 : tfMatch[1].toUpperCase() === 'D' ? 86400 : tfMatch[1].toUpperCase() === 'W' ? 604800 : 60))
        : 300;
      const openSec =
        parseTradeTimeSec(openTrade.openTime)?.sec ??
        (rec?.openTimeMs && rec.openTimeMs > 0 ? Math.floor(rec.openTimeMs / 1000) : Math.floor(Date.now() / 1000));
      const curSl = openTrade.stopLoss && openTrade.stopLoss > 0 ? openTrade.stopLoss : rec?.stopLoss && rec.stopLoss > 0 ? rec.stopLoss : 0;
      const curTp = openTrade.takeProfit && openTrade.takeProfit > 0 ? openTrade.takeProfit : rec?.takeProfit && rec.takeProfit > 0 ? rec.takeProfit : 0;
      const stratSlTp = getStrategySlTpConfig(
        userState.indicatorConfig,
        primaryIndicator,
        userState.slTpConfig,
        symCode
      );
      const multiTp = resolveBrokerOrderMultiTpLevels({
        side,
        entryPrice: openPx,
        slPrice: curSl,
        brokerTpPrice: curTp,
        symbolCode: symCode,
        decimals,
        pipSize,
        slTpConfig: stratSlTp,
      });
      return {
        id: rec?.signalId || `mt_vps_${String(openTrade.ticket)}`,
        symbolId: `bq_broker_${brokerSym}`,
        symbolCode: symCode,
        symbolName: brokerSym,
        decimals,
        pipSize,
        timeframeSec,
        timeframeLabel,
        side,
        zoneTouchTime: openSec,
        confirmCandleTime: parsed?.confirmTimeSec ?? openSec,
        createdAtSec: openSec,
        entryPrice: openPx,
        autoSlPrice: multiTp.autoSlPrice ?? (curSl > 0 ? curSl : 0),
        autoTpPrice: multiTp.autoTpPrice ?? (curTp > 0 ? curTp : undefined),
        slPrice: curSl,
        tp1Price: multiTp.tp1Price,
        tp2Price: multiTp.tp2Price,
        tp3Price: multiTp.tp3Price,
        slEnabled: curSl > 0,
        tp1Enabled: multiTp.tp1Enabled,
        tp2Enabled: multiTp.tp2Enabled,
        tp3Enabled: multiTp.tp3Enabled,
        customSlPips: multiTp.customSlPips,
        customTp1Pips: multiTp.customTp1Pips,
        customTp2Pips: multiTp.customTp2Pips,
        customTp3Pips: multiTp.customTp3Pips,
        beEnabled: multiTp.beEnabled,
        beTriggerMode: multiTp.beTriggerMode,
        beTriggerPrice: multiTp.beTriggerPrice,
        beLockPrice: multiTp.beLockPrice,
        beOffsetPips: multiTp.beOffsetPips,
        beTriggerRuleLabel: multiTp.beTriggerRuleLabel,
        atrValue: 0,
        rrRatio: 3,
        zoneTop: openPx,
        zoneBottom: openPx,
        primaryIndicator,
        indicators: [primaryIndicator],
        zonesUsed: [],
        reasons: [],
        status: 'RUNNING',
        activatedAtSec: openSec,
        isClosed: false,
        resultPips: 0,
        resultR: 0,
        isHistoricalReconstruction: false,
        verificationMethod: 'live_tick',
        lastEvaluatedAtSec: openSec,
      };
    };

    for (const rec of [...userState.records]) {
      if (rec.status !== 'ordered' || rec.ticket === undefined) continue;
      const ticketKey = String(rec.ticket);
      const openTrade = openByTicket.get(ticketKey);
      if (!openTrade) continue;
      const comment = String(openTrade.comment || rec.comment || '');
      const sig =
        byId.get(rec.signalId) ||
        allSignals.find(
          (s) =>
            !s.isClosed &&
            comment &&
            matchesBotOrderComment(comment, s) &&
            isBrokerTradeConsistentWithSignal(openTrade, s)
        ) ||
        buildFallbackSignalForOpenTrade(rec, openTrade);
      if (!sig) continue;
      await syncCandidate(rec, openTrade, sig);
    }

    for (const openTrade of rt.mtOpenTrades) {
      const ticketKey = String(openTrade.ticket);
      if (handledTickets.has(ticketKey)) continue;
      const comment = String(openTrade.comment || '');
      if (!isBotOrderComment(comment)) continue;
      const matchedSig =
        allSignals.find(
          (s) =>
            !s.isClosed &&
            matchesBotOrderComment(comment, s) &&
            isBrokerTradeConsistentWithSignal(openTrade, s)
        ) || buildFallbackSignalForOpenTrade(null, openTrade);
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
    timeframeLabel: string;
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

    const timeframeLabel = String(
      matchedSig?.timeframeLabel ||
        matchedRec?.timeframeLabel ||
        parsedComment?.timeframeLabel ||
        ''
    )
      .trim()
      .toUpperCase();

    return {
      indicatorKey,
      record: matchedRec,
      signal: matchedSig,
      timeframeLabel,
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
      timeframeLabel: string;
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
        timeframeLabel: ownership.timeframeLabel,
        record: ownership.record,
        signal: ownership.signal,
      });
    }

    const bySymStrat = new Map<string, typeof openCandidates>();
    for (const cand of openCandidates) {
      if (closedTickets.has(cand.ticketKey) || !cand.canonSym) continue;
      const gKey = `${cand.canonSym}::${cand.indicatorKey}::${cand.timeframeLabel}`;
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

  private async autoCloseOpenTradesOnBasketTp(
    uid: string,
    userState: PersistedUserState,
    rt: MtUserRuntime,
    signalsById: Map<string, AutoSignalItem>
  ): Promise<void> {
    if (!rt.mtSessionId || rt.mtIsInvestor || !rt.mtOpenTradesVerified || rt.mtOpenTrades.length === 0) {
      return;
    }
    if (!userState.autoTradeConfig.enabled) return;

    const strategyKeys: AutoSignalIndicatorKey[] = ['bbma', 'grid'];
    const activeStrategies = strategyKeys.filter((k) => {
      const r = getStrategyBotRules(userState.indicatorConfig, k, userState.autoTradeConfig);
      return r.basketTpEnabled;
    });
    if (activeStrategies.length === 0) return;

    const groups = new Map<
      AutoSignalIndicatorKey,
      {
        trades: MtOpenTradeSnapshot[];
        inputs: BasketTradeInput[];
      }
    >();

    for (const openTrade of rt.mtOpenTrades) {
      if (!openTrade || openTrade.ticket === undefined) continue;
      const sideRaw = String(openTrade.type || '').trim().toUpperCase();
      if (sideRaw !== 'BUY' && sideRaw !== 'SELL') continue;
      const ownership = this.resolveOpenTradeOwnership(openTrade, userState.records, signalsById);
      if (!ownership) continue;
      const key = ownership.indicatorKey;
      const stratBotRules = getStrategyBotRules(
        userState.indicatorConfig,
        key,
        userState.autoTradeConfig
      );
      if (!stratBotRules.basketTpEnabled) continue;

      const sym = String(openTrade.symbol || ownership.record?.brokerSymbol || '').trim();
      const brokerMeta = this.getBrokerSymbolMetaForUser(uid, sym);
      const sig = ownership.signal;
      const mdQuote = sym ? this.marketData.getBrokerBidAsk(uid, sym, 20_000) : null;
      const freshCached = sym ? this.getCachedBrokerQuote(uid, sym, 20_000) : null;
      const bid = mdQuote?.bid || freshCached?.bid || 0;
      const ask = mdQuote?.ask || freshCached?.ask || 0;
      let closePx = sideRaw === 'BUY' ? bid || ask : ask || bid;
      if (!(closePx > 0) && openTrade.closePrice && openTrade.closePrice > 0) {
        closePx = openTrade.closePrice;
      }
      if (!(closePx > 0) && stratBotRules.basketTpMode === 'pips' && sym && rt.mtSessionId) {
        const qRes = await this.journalCall(
          `/api/journal/quotes?sessionId=${encodeURIComponent(rt.mtSessionId)}&symbols=${encodeURIComponent(sym)}`,
          'GET'
        ).catch(() => null);
        const qList = qRes?.success && Array.isArray(qRes.quotes) ? qRes.quotes : [];
        const fetchedAt = Date.now();
        for (const q of qList) {
          const qSym = String(q?.symbol || '').trim();
          const qBid = Number(q?.bid || 0);
          const qAsk = Number(q?.ask || 0);
          if (!qSym || (qBid <= 0 && qAsk <= 0)) continue;
          const rBid = qBid > 0 ? qBid : qAsk;
          const rAsk = qAsk > 0 ? qAsk : qBid;
          this.brokerQuoteCache.set(`${uid}::${qSym}`, {
            bid: rBid,
            ask: rAsk,
            spread: rAsk > rBid ? rAsk - rBid : 0,
            updatedAtMs: fetchedAt,
          });
          if (
            qSym.toLowerCase() === sym.toLowerCase() ||
            resolveCanonicalSymbolCode(qSym) === resolveCanonicalSymbolCode(sym)
          ) {
            closePx = sideRaw === 'BUY' ? rBid : rAsk;
          }
        }
      }

      let bucket = groups.get(key);
      if (!bucket) {
        bucket = { trades: [], inputs: [] };
        groups.set(key, bucket);
      }
      bucket.trades.push(openTrade);
      bucket.inputs.push({
        ticket: openTrade.ticket,
        symbol: sym || sig?.symbolCode || '',
        side: sideRaw,
        openPrice: openTrade.openPrice,
        currentClosePrice: closePx > 0 ? closePx : undefined,
        decimals:
          typeof brokerMeta?.digits === 'number' && Number.isFinite(brokerMeta.digits)
            ? brokerMeta.digits
            : sig?.decimals,
        pipSize:
          typeof brokerMeta?.pipSize === 'number' && Number.isFinite(brokerMeta.pipSize) && brokerMeta.pipSize > 0
            ? brokerMeta.pipSize
            : sig?.pipSize,
        netProfit: typeof openTrade.profit === 'number' ? openTrade.profit : undefined,
      });
    }

    const currency = rt.mtLastSummary?.currency || 'USD';
    const balance = Number(rt.mtLastSummary?.balance || 0);
    const nowMs = Date.now();

    for (const [indKey, bucket] of groups.entries()) {
      if (bucket.trades.length === 0) continue;
      const latestState = this.storage.getUserState(uid);
      if (!latestState.autoTradeConfig.enabled) break;
      const stratBotRules = getStrategyBotRules(
        latestState.indicatorConfig,
        indKey,
        latestState.autoTradeConfig
      );
      if (!stratBotRules.basketTpEnabled) continue;

      const evalRes = evaluateBasketTakeProfit({
        mode: stratBotRules.basketTpMode,
        target: stratBotRules.basketTpTarget,
        trades: bucket.inputs,
        accountBalance: balance,
        currency,
      });
      if (!evalRes.reached) continue;

      const cdKey = `${uid}::${indKey}`;
      const lastTry = this.basketCloseCooldown.get(cdKey) ?? 0;
      if (nowMs - lastTry < 5_000) continue;
      this.basketCloseCooldown.set(cdKey, nowMs);

      const curLabel = formatBasketValue(evalRes.mode, evalRes.currentValue, currency, true);
      const tgtLabel = formatBasketTargetLabel(evalRes.mode, evalRes.targetValue, currency);
      const reasonNote = `Auto Basket TP ${indKey.toUpperCase()} tercapai (${curLabel} / ${tgtLabel}, ${evalRes.orderCount} posisi)`;
      this.storage.addLog('info', reasonNote, uid);

      for (const trade of [...bucket.trades]) {
        if (!this.storage.getUserState(uid).autoTradeConfig.enabled) break;
        await this.closeMtTicket(
          uid,
          this.storage.getUserState(uid),
          rt,
          trade.ticket,
          reasonNote
        );
      }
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

      const byId = new Map<string, AutoSignalItem>(signals.map((s) => [s.id, s]));

      // Fast path (0ms overhead): dispatch newly qualified RUNNING signals FIRST before slow broker housekeeping!
      const runHousekeeping = async () => {
        const hkState = this.storage.getUserState(uid);
        await this.reconcilePendingOrderIntents(uid, hkState, rt);
        await this.reconcileClosedTradesFromBroker(uid, this.storage.getUserState(uid), rt);
        await this.syncBrokerRobotHistoryToVps(uid, this.storage.getUserState(uid), rt);

        const refreshedState = this.storage.getUserState(uid);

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

        // 1a-ii. Auto Basket Take Profit: close all BUY & SELL robot orders once accumulated profit reaches target
        await this.autoCloseOpenTradesOnBasketTp(uid, this.storage.getUserState(uid), rt, byId);

        // 1b. Auto-Close running bot orders when strategy News Filter enters an active news window
        await this.autoCloseOpenTradesOnNews(uid, this.storage.getUserState(uid), rt, byId);

        // 1c. Synchronize open MT positions SL/TP when signal SL/TP pips or enable/disable toggles change
        await this.reconcileOpenTradesSlTp(uid, this.storage.getUserState(uid), rt, byId);
      };

      // 1. Check Auto Basket TP BEFORE opening any new grid/bbma entries so a reached target closes immediately
      if (rt.mtOpenTradesVerified && rt.mtOpenTrades.length > 0) {
        await this.autoCloseOpenTradesOnBasketTp(uid, this.storage.getUserState(uid), rt, byId);
      }

      const currentUserState = this.storage.getUserState(uid);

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
        if (rec.status !== 'ordered' && rec.status !== 'pending' && rec.status !== 'closed') continue;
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
          if (lastHoldAt > 0) {
            const isTransientHold =
              !holdEntry ||
              holdEntry.lastCode === 'wide_spread' ||
              holdEntry.lastCode === 'spread_sl_ratio' ||
              holdEntry.lastCode === 'hmr_margin_low' ||
              holdEntry.lastCode === 'stale_quote';
            if (isTransientHold) {
              const brokerSymForCheck = this.resolveBrokerOrderSymbol(rt, sig.symbolCode);
              const liveMdQ = this.marketData.getBrokerBidAsk(uid, brokerSymForCheck, 25_000);
              const liveCachedQ = this.getCachedBrokerQuote(uid, brokerSymForCheck, 25_000);
              const liveSpread =
                liveMdQ?.spread ||
                liveCachedQ?.spread ||
                (liveMdQ && liveMdQ.ask >= liveMdQ.bid ? liveMdQ.ask - liveMdQ.bid : 0) ||
                (liveCachedQ && liveCachedQ.ask >= liveCachedQ.bid ? liveCachedQ.ask - liveCachedQ.bid : 0);
              const quoteRecovered =
                holdEntry?.lastCode === 'stale_quote' && Boolean(liveMdQ || liveCachedQ);
              const spreadImproved =
                (holdEntry?.lastCode === 'wide_spread' || holdEntry?.lastCode === 'spread_sl_ratio') &&
                liveSpread > 0 &&
                typeof holdEntry?.lastSpreadPrice === 'number' &&
                holdEntry.lastSpreadPrice > 0 &&
                liveSpread < holdEntry.lastSpreadPrice;
              if (!quoteRecovered && !spreadImproved && nowMs - lastHoldAt < 1_000) {
                return false;
              }
            } else if (nowMs - lastHoldAt < 5_000) {
              return false;
            }
          }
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
        const freshCachedQuote = this.getCachedBrokerQuote(uid, brokerSym, 25_000);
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
            const qEntry = {
              bid: resolvedBid,
              ask: resolvedAsk,
              spread,
              updatedAtMs: fetchedAt,
            };
            this.brokerQuoteCache.set(`${uid}::${sym}`, qEntry);
            if (
              sym.toLowerCase() === brokerSym.toLowerCase() ||
              resolveCanonicalSymbolCode(sym) === resolveCanonicalSymbolCode(sig.symbolCode)
            ) {
              if (brokerSym && brokerSym !== sym) {
                this.brokerQuoteCache.set(`${uid}::${brokerSym}`, qEntry);
              }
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
            'Data harga pasar stale atau tidak valid — menunggu quote live broker';
          const nowHoldMs = Date.now();
          const holdKey = `${uid}::${sig.id}`;
          const prevHold = this.guardHoldMap.get(holdKey);
          const shouldLogHold =
            !prevHold ||
            prevHold.lastCode !== 'stale_quote' ||
            nowHoldMs - prevHold.lastLogAtMs >= 60_000;
          this.guardHoldMap.set(holdKey, {
            lastEvalAtMs: nowHoldMs,
            lastLogAtMs: shouldLogHold ? nowHoldMs : prevHold.lastLogAtMs,
            lastCode: 'stale_quote',
            lastSpreadPrice: null,
          });
          if (shouldLogHold) {
            this.storage.setUserExecutionMeta(uid, { lastExecutionError: blockReason });
            this.storage.addLog(
              'warn',
              `Eksekusi ${sig.side} ${brokerSym} ditunda sementara (menunggu harga live): ${blockReason}`,
              uid
            );
            this.emit('userUpdated', uid);
          }
          continue;
        }
        const prevQuoteHold = this.guardHoldMap.get(`${uid}::${sig.id}`);
        if (prevQuoteHold?.lastCode === 'stale_quote') {
          this.guardHoldMap.delete(`${uid}::${sig.id}`);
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

        activeCanonSetupKeys.add(setupKey);
        await this.executeSignalForUser(uid, freshExecState, rt, latestSig, execLivePx, setupKey);
      }

      // Run housekeeping (reconcile pending/closed, opposite-close, basket TP, news close, SL/TP sync) right after urgent orders
      await runHousekeeping();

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
}
