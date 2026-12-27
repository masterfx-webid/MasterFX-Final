import type { Env } from '../types';
import type { JournalSession } from '../routes/journal';

export interface NormalizedBrokerTick {
  symbol: string;
  bid: number;
  ask: number;
  last: number;
  spread?: number;
  volume?: number;
  time: number; // UTC epoch seconds
  timeMsc: number; // UTC epoch milliseconds
  provider?: 'mrpc' | 'mtapi';
  fromSnapshot?: boolean;
}

export type StreamConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'fallback'
  | 'closed';

export type DownstreamStreamEvent =
  | {
      type: 'status';
      status: StreamConnectionStatus;
      provider: 'mrpc' | 'mtapi';
      platform: 'mt4' | 'mt5';
      mtapiId: string;
      symbols: string[];
      serverTimeMs: number;
      reason?: string;
    }
  | {
      type: 'snapshot';
      quotes: NormalizedBrokerTick[];
      mtapiId: string;
      serverTimeMs: number;
    }
  | {
      type: 'tick';
      quote: NormalizedBrokerTick;
      serverTimeMs: number;
    }
  | {
      type: 'resync';
      reason: string;
      mtapiId: string;
      serverTimeMs: number;
      quotes?: NormalizedBrokerTick[];
    }
  | {
      type: 'account_state';
      summary: any | null;
      openTradesOk: boolean;
      openTrades: any[];
      pendingOrders: any[];
      isInvestor?: boolean;
      tradingAccessVerified?: boolean;
      mtapiId: string;
      serverTimeMs: number;
      source: 'mrpc_stream' | 'mrpc_event';
    }
  | {
      type: 'trade_event';
      eventName: 'OnTrade' | 'OnTradeTransaction';
      mtapiId: string;
      serverTimeMs: number;
    };

export interface UpstreamSocketLike {
  readyState: number;
  send?(data: string): void;
  close(code?: number, reason?: string): void;
  ping?(): void;
  addEventListener?(event: string, listener: (ev: any) => void): void;
  removeEventListener?(event: string, listener: (ev: any) => void): void;
  on?(event: string, listener: (...args: any[]) => void): void;
  off?(event: string, listener: (...args: any[]) => void): void;
}

export type UpstreamWebSocketFactory = (
  url: string,
  headers: Record<string, string>
) => UpstreamSocketLike;

export interface JournalTerminalAdapter {
  getSessionById: (sessionId: string) => JournalSession | undefined;
  restoreSessionWithAuth: (
    sessionId: string,
    authBase64: string,
    env?: Env
  ) => Promise<JournalSession | null>;
  renewSession: (session: JournalSession, env?: Env) => Promise<boolean>;
  ensureSymbolSelected: (
    session: JournalSession,
    symbol: string,
    env?: Env
  ) => Promise<{ ok: boolean; errCode: string; errMsg: string }>;
  fetchSnapshotQuotes: (
    session: JournalSession,
    symbols: string[],
    env?: Env
  ) => Promise<NormalizedBrokerTick[]>;
  fetchLiveSnapshot?: (
    session: JournalSession,
    env?: Env
  ) => Promise<{
    summary: any | null;
    openTradesOk: boolean;
    openTrades: any[];
    pendingOrders: any[];
    isInvestor?: boolean;
    tradingAccessVerified?: boolean;
  } | null>;
  isExpiredError: (message: string, statusCode?: number) => boolean;
  isValidBrokerSymbolName: (symbol: unknown) => symbol is string;
  getMrpcApiKey: (env?: Env) => string;
}

interface SubscriberEntry {
  clientId: string;
  symbols: Set<string>;
  emit: (event: DownstreamStreamEvent) => void;
}

interface TerminalStreamState {
  sessionId: string;
  env?: Env;
  subscribers: Map<string, SubscriberEntry>;
  desiredSymbols: string[];
  activeStreamSymbols: string[];
  upstreamWs: UpstreamSocketLike | null;
  upstreamGeneration: number;
  upstreamOpen: boolean;
  status: StreamConnectionStatus;
  statusReason?: string;
  reconnectAttempt: number;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  debounceTimer: ReturnType<typeof setTimeout> | null;
  pingTimer: ReturnType<typeof setInterval> | null;
  fallbackTimer: ReturnType<typeof setInterval> | null;
  idleDisposeTimer: ReturnType<typeof setTimeout> | null;
  lastUpstreamFrameAtMs: number;
  lastUpstreamPongAtMs: number;
  lastTickFrameAtMs: number;
  lastTickAtMs: number;
  lastTickBySymbol: Map<
    string,
    { timeMsc: number; bid: number; ask: number; last: number; updatedAtMs: number; fromSnapshot?: boolean }
  >;
  selectedReadySymbols: Set<string>;
  selectingSymbols: Set<string>;
  syncingOperation: Promise<void> | null;
  // Persistent MRPC account & trade event push streams (independent of symbol switches)
  tradeEventWs: UpstreamSocketLike | null;
  tradeEventGeneration: number;
  tradeEventOpen: boolean;
  tradeEventReconnectTimer: ReturnType<typeof setTimeout> | null;
  tradeEventReconnectAttempt: number;
  accountProfitWs: UpstreamSocketLike | null;
  accountProfitGeneration: number;
  accountProfitOpen: boolean;
  accountProfitReconnectTimer: ReturnType<typeof setTimeout> | null;
  accountProfitReconnectAttempt: number;
  accountStreamsMtapiId: string;
  lastAccountEventAtMs: number;
  lastAccountStateBroadcast: {
    summary: any | null;
    openTradesOk: boolean;
    openTrades: any[];
    pendingOrders: any[];
    isInvestor?: boolean;
    tradingAccessVerified?: boolean;
    mtapiId: string;
    serverTimeMs: number;
  } | null;
  accountRefreshInFlight: boolean;
  accountRefreshQueued: boolean;
  accountRefreshSource: 'mrpc_stream' | 'mrpc_event';
  disposed: boolean;
}

const MRPC_WS_REGIONS: Record<'de' | 'sg', Record<'mt4' | 'mt5', string>> = {
  de: {
    mt4: 'wss://mt4.mrpc.pro',
    mt5: 'wss://mt5.mrpc.pro',
  },
  sg: {
    mt4: 'wss://mt4-sg.mrpc.pro',
    mt5: 'wss://mt5-sg.mrpc.pro',
  },
};

const MAX_STREAM_SYMBOLS_PER_TERMINAL = 40;
const IDLE_DISPOSE_GRACE_MS = 1_500;
const HEARTBEAT_INTERVAL_MS = 20_000;
const STALE_SOCKET_TIMEOUT_MS = 65_000;
const FALLBACK_CHECK_INTERVAL_MS = 350;
const FALLBACK_STALE_THRESHOLD_MS = 450;
const WS_QUIET_PROBE_THRESHOLD_MS = 1_800;

function toFiniteNum(v: any, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const parsed = parseFloat(String(v ?? ''));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseMrpcTickTimestamp(raw: any): { timeSec: number; timeMsc: number } {
  const nowMs = Date.now();
  const nowSec = Math.floor(nowMs / 1000);

  const rawMscUtc = raw?.timeMSCUTC ?? raw?.timeMscUtc ?? raw?.TimeMscUtc ?? raw?.dateTimeMscUtc;
  const rawUtc = raw?.timeUTC ?? raw?.timeUtc ?? raw?.TimeUtc ?? raw?.dateTimeUtc ?? raw?.utcTime;
  const rawMsc = raw?.timeMSC ?? raw?.timeMsc ?? raw?.timeMs ?? raw?.timestampMs;
  const rawTime = raw?.time ?? raw?.Time ?? raw?.dateTime ?? raw?.timestamp;

  const parseValueMs = (val: any): number => {
    if (val === undefined || val === null || val === '') return 0;
    if (typeof val === 'number' && Number.isFinite(val)) {
      if (val <= 0) return 0;
      if (val > 1e14) return Math.floor(val / 1000); // microseconds fallback
      if (val > 1e11) return Math.floor(val); // milliseconds
      if (val > 31_536_000) return Math.floor(val * 1000); // seconds
      return 0;
    }
    if (typeof val === 'object' && val !== null && 'seconds' in val) {
      const secs = Number((val as any).seconds);
      const nanos = Number((val as any).nanos || 0);
      if (Number.isFinite(secs) && secs > 31_536_000) {
        return Math.floor(secs * 1000 + (Number.isFinite(nanos) ? nanos / 1e6 : 0));
      }
      return 0;
    }
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed || trimmed.startsWith('0001-01-01') || trimmed.startsWith('1970-01-01T00:00:00')) {
        return 0;
      }
      if (/^\d{9,16}$/.test(trimmed)) {
        return parseValueMs(Number(trimmed));
      }
      let iso = trimmed;
      if (/^\d{4}[.\-/]\d{2}[.\-/]\d{2}[\sT]\d{2}:\d{2}/.test(trimmed)) {
        iso = trimmed.replace(/^(\d{4})[.\-/](\d{2})[.\-/](\d{2})[\sT]+/, '$1-$2-$3T');
        if (!/(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(iso)) {
          iso += 'Z';
        }
      }
      const parsed = Date.parse(iso);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }
    return 0;
  };

  let ms = 0;
  let hasExplicitUtc = false;

  if (rawMscUtc !== undefined && rawMscUtc !== null && rawMscUtc !== '') {
    ms = parseValueMs(rawMscUtc);
    if (ms > 0) hasExplicitUtc = true;
  }
  if (ms <= 0 && rawUtc !== undefined && rawUtc !== null && rawUtc !== '') {
    ms = parseValueMs(rawUtc);
    if (ms > 0) hasExplicitUtc = true;
  }
  if (ms <= 0 && rawMsc !== undefined && rawMsc !== null && rawMsc !== '') {
    ms = parseValueMs(rawMsc);
  }
  if (ms <= 0 && rawTime !== undefined && rawTime !== null && rawTime !== '') {
    ms = parseValueMs(rawTime);
  }

  if (ms <= 0) {
    return { timeSec: nowSec, timeMsc: nowMs };
  }

  // If rawMsc had sub-second precision and rawUtc had exact seconds, preserve sub-second millis if aligned
  if (hasExplicitUtc && rawMsc !== undefined && rawMsc !== null) {
    const mscVal = parseValueMs(rawMsc);
    if (mscVal > 0 && Math.abs(mscVal - ms) < 2000) {
      ms = mscVal;
    }
  }

  let sec = Math.floor(ms / 1000);

  // Correct non-UTC broker server timestamps (e.g., UTC+2 / UTC+3)
  if (!hasExplicitUtc && sec > nowSec + 1200) {
    const shiftHours = Math.round((sec - nowSec) / 3600);
    if (shiftHours >= 1 && shiftHours <= 6 && sec - shiftHours * 3600 <= nowSec + 600) {
      const shiftMs = shiftHours * 3600 * 1000;
      ms -= shiftMs;
      sec -= shiftHours * 3600;
    }
  }

  // Clamp wildly skewed future timestamps so they don't poison downstream monotonicity checks
  if (ms > nowMs + 120_000) {
    ms = nowMs;
    sec = nowSec;
  }

  return { timeSec: sec, timeMsc: ms };
}

export function isSaneTickPrices(bid: number, ask: number, last: number): boolean {
  const validBid = Number.isFinite(bid) && bid > 0;
  const validAsk = Number.isFinite(ask) && ask > 0;
  const validLast = Number.isFinite(last) && last > 0;
  if (!validBid && !validAsk && !validLast) return false;
  if (validBid && validAsk) {
    if (ask < bid * 0.98) return false;
    if ((ask - bid) / bid > 0.15) return false;
  }
  return true;
}

export function buildMrpcOnSymbolTickUrl(
  platform: 'mt4' | 'mt5',
  terminalId: string,
  apiKey: string,
  symbols: string[],
  region?: 'de' | 'sg'
): string {
  const safeRegion: 'de' | 'sg' = region === 'sg' ? 'sg' : 'de';
  const u = new URL('/OnSymbolTick', MRPC_WS_REGIONS[safeRegion][platform]);
  const cleanSymbols = Array.from(
    new Set(symbols.map((sym) => String(sym || '').trim()).filter(Boolean))
  );
  if (cleanSymbols.length > 0) {
    u.searchParams.set('symbolNames', cleanSymbols.join(','));
  }
  u.searchParams.set('id', terminalId);
  if (apiKey) {
    // Official MetaRPC WS docs use lowercase `apikey` query param (headers also carry APIKey)
    u.searchParams.set('apikey', apiKey);
  }
  return u.toString();
}

export function buildMrpcEventStreamUrl(
  platform: 'mt4' | 'mt5',
  terminalId: string,
  apiKey: string,
  eventPath: '/OnTrade' | '/OnPositionProfit' | '/OnOpenedOrdersProfit' | '/OnTradeTransaction',
  region?: 'de' | 'sg',
  extraParams?: Record<string, string>
): string {
  const safeRegion: 'de' | 'sg' = region === 'sg' ? 'sg' : 'de';
  const u = new URL(eventPath, MRPC_WS_REGIONS[safeRegion][platform]);
  u.searchParams.set('id', terminalId);
  if (apiKey) {
    u.searchParams.set('apikey', apiKey);
  }
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) {
      u.searchParams.set(k, v);
    }
  }
  return u.toString();
}

export class MrpcStreamManager {
  private terminalStreams = new Map<string, TerminalStreamState>();
  private adapter: JournalTerminalAdapter | null = null;
  private wsFactory: UpstreamWebSocketFactory | null = null;
  private clientSeq = 0;

  public registerTerminalAdapter(adapter: JournalTerminalAdapter): void {
    this.adapter = adapter;
  }

  public setUpstreamWebSocketFactory(factory: UpstreamWebSocketFactory): void {
    this.wsFactory = factory;
  }

  private createUpstreamWebSocket(
    url: string,
    headers: Record<string, string>
  ): UpstreamSocketLike {
    if (this.wsFactory) {
      return this.wsFactory(url, headers);
    }
    const GlobalWs = (globalThis as any).WebSocket;
    if (!GlobalWs) {
      throw new Error('WebSocket client runtime is unavailable');
    }
    return new GlobalWs(url) as UpstreamSocketLike;
  }

  public generateClientId(prefix = 'client'): string {
    this.clientSeq += 1;
    return `${prefix}_${Date.now()}_${this.clientSeq}`;
  }

  public async resolveSession(
    sessionId: string,
    authBase64?: string,
    env?: Env
  ): Promise<JournalSession | null> {
    const cleanId = (sessionId || '').trim();
    if (!cleanId || !this.adapter) return null;
    const existing = this.adapter.getSessionById(cleanId);
    if (existing) {
      existing.lastActive = Date.now();
      return existing;
    }
    if (authBase64) {
      return await this.adapter.restoreSessionWithAuth(cleanId, authBase64, env);
    }
    return null;
  }

  public subscribeClient(params: {
    sessionId: string;
    clientId: string;
    symbols: string[];
    emit: (event: DownstreamStreamEvent) => void;
    env?: Env;
  }): () => void {
    const cleanSessionId = params.sessionId.trim();
    if (!cleanSessionId) return () => {};

    let state = this.terminalStreams.get(cleanSessionId);
    if (!state) {
      state = {
        sessionId: cleanSessionId,
        env: params.env,
        subscribers: new Map(),
        desiredSymbols: [],
        activeStreamSymbols: [],
        upstreamWs: null,
        upstreamGeneration: 0,
        upstreamOpen: false,
        status: 'idle',
        reconnectAttempt: 0,
        reconnectTimer: null,
        debounceTimer: null,
        pingTimer: null,
        fallbackTimer: null,
        idleDisposeTimer: null,
        lastUpstreamFrameAtMs: 0,
        lastUpstreamPongAtMs: 0,
        lastTickFrameAtMs: 0,
        lastTickAtMs: 0,
        lastTickBySymbol: new Map(),
        selectedReadySymbols: new Set(),
        selectingSymbols: new Set(),
        syncingOperation: null,
        tradeEventWs: null,
        tradeEventGeneration: 0,
        tradeEventOpen: false,
        tradeEventReconnectTimer: null,
        tradeEventReconnectAttempt: 0,
        accountProfitWs: null,
        accountProfitGeneration: 0,
        accountProfitOpen: false,
        accountProfitReconnectTimer: null,
        accountProfitReconnectAttempt: 0,
        accountStreamsMtapiId: '',
        lastAccountEventAtMs: 0,
        lastAccountStateBroadcast: null,
        accountRefreshInFlight: false,
        accountRefreshQueued: false,
        accountRefreshSource: 'mrpc_stream',
        disposed: false,
      };
      this.terminalStreams.set(cleanSessionId, state);
      this.startHousekeepingTimers(state);
    } else {
      if (state.idleDisposeTimer) {
        clearTimeout(state.idleDisposeTimer);
        state.idleDisposeTimer = null;
      }
      if (params.env) {
        state.env = params.env;
      }
    }

    const cleanSymbols = this.sanitizeSymbolList(params.symbols);
    state.subscribers.set(params.clientId, {
      clientId: params.clientId,
      symbols: new Set(cleanSymbols),
      emit: params.emit,
    });

    const session = this.adapter?.getSessionById(cleanSessionId);
    if (session) {
      params.emit({
        type: 'status',
        status: state.status,
        provider: session.provider,
        platform: session.platform,
        mtapiId: session.mtapiId,
        symbols: state.desiredSymbols,
        serverTimeMs: Date.now(),
        ...(state.statusReason ? { reason: state.statusReason } : {}),
      });
      if (state.lastAccountStateBroadcast && state.lastAccountStateBroadcast.mtapiId === session.mtapiId) {
        params.emit({
          type: 'account_state',
          ...state.lastAccountStateBroadcast,
          source: 'mrpc_stream',
        });
      }
      if (session.provider === 'mrpc' && session.mtapiId) {
        this.ensureAccountEventStreams(state, session);
      }
    }

    this.recomputeDesiredSymbolsAndSync(state, cleanSymbols);

    return () => {
      this.unsubscribeClient(cleanSessionId, params.clientId);
    };
  }

  public updateClientSymbols(params: {
    sessionId: string;
    clientId: string;
    symbols: string[];
  }): void {
    const state = this.terminalStreams.get(params.sessionId.trim());
    if (!state || state.disposed) return;
    const sub = state.subscribers.get(params.clientId);
    if (!sub) return;
    const cleanSymbols = this.sanitizeSymbolList(params.symbols);
    const addedSymbols = cleanSymbols.filter((s) => !sub.symbols.has(s));
    sub.symbols = new Set(cleanSymbols);
    this.recomputeDesiredSymbolsAndSync(state, addedSymbols);
  }

  public unsubscribeClient(sessionId: string, clientId: string): void {
    const cleanSessionId = sessionId.trim();
    const state = this.terminalStreams.get(cleanSessionId);
    if (!state) return;
    state.subscribers.delete(clientId);

    if (state.subscribers.size === 0) {
      // Brief grace window so transient client reconnects reuse the warm MRPC OnSymbolTick socket
      if (state.idleDisposeTimer) {
        clearTimeout(state.idleDisposeTimer);
      }
      state.idleDisposeTimer = setTimeout(() => {
        state.idleDisposeTimer = null;
        if (state.subscribers.size === 0 && this.terminalStreams.get(cleanSessionId) === state) {
          this.disposeStreamState(state);
          this.terminalStreams.delete(cleanSessionId);
        }
      }, IDLE_DISPOSE_GRACE_MS);
      return;
    }

    this.recomputeDesiredSymbolsAndSync(state, []);
  }

  public async requestResync(sessionId: string, explicitSymbols?: string[]): Promise<void> {
    const state = this.terminalStreams.get(sessionId.trim());
    if (!state || state.disposed) return;
    const session = this.adapter?.getSessionById(state.sessionId);
    if (!session) return;

    const targetSymbols =
      explicitSymbols && explicitSymbols.length > 0
        ? this.sanitizeSymbolList(explicitSymbols)
        : state.desiredSymbols;

    if (targetSymbols.length > 0) {
      await this.fetchAndEmitSnapshot(state, session, targetSymbols, 'manual_resync');
    }

    if (session.provider === 'mrpc' && !state.upstreamOpen && state.desiredSymbols.length > 0) {
      this.scheduleStreamConnect(state, 50);
    }
  }

  public onTerminalRenewed(session: JournalSession): void {
    const sessionId = session.sessionId?.trim();
    if (!sessionId) return;
    const state = this.terminalStreams.get(sessionId);
    if (!state || state.disposed) return;

    state.selectedReadySymbols.clear();
    state.lastTickBySymbol.clear();
    if (state.syncingOperation) {
      return;
    }
    this.closeUpstreamSocket(state, 'terminal_renewed');
    this.closeAccountEventSockets(state, 'terminal_renewed');
    state.activeStreamSymbols = [];

    if (session.provider === 'mrpc' && session.mtapiId && state.subscribers.size > 0) {
      this.ensureAccountEventStreams(state, session);
    }

    if (state.desiredSymbols.length > 0) {
      void this.syncSymbolsAndConnect(state, state.desiredSymbols, 'terminal_renewed');
    }
  }

  public disposeSession(sessionId: string): void {
    const cleanId = (sessionId || '').trim();
    if (!cleanId) return;
    const state = this.terminalStreams.get(cleanId);
    if (!state) return;
    this.broadcastToSubscribers(state, {
      type: 'status',
      status: 'closed',
      provider: 'mrpc',
      platform: 'mt4',
      mtapiId: '',
      symbols: [],
      serverTimeMs: Date.now(),
      reason: 'session_disconnected',
    });
    this.disposeStreamState(state);
    this.terminalStreams.delete(cleanId);
  }

  public disposeAll(): void {
    for (const state of this.terminalStreams.values()) {
      this.disposeStreamState(state);
    }
    this.terminalStreams.clear();
  }

  public getStreamDiagnostics(sessionId: string) {
    const state = this.terminalStreams.get(sessionId.trim());
    if (!state) return null;
    return {
      status: state.status,
      upstreamOpen: state.upstreamOpen,
      desiredSymbols: [...state.desiredSymbols],
      activeStreamSymbols: [...state.activeStreamSymbols],
      subscriberCount: state.subscribers.size,
      lastTickAtMs: state.lastTickAtMs,
    };
  }

  private sanitizeSymbolList(symbols: string[]): string[] {
    if (!Array.isArray(symbols)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of symbols) {
      const sym = String(raw || '').trim();
      if (!sym) continue;
      if (this.adapter && !this.adapter.isValidBrokerSymbolName(sym)) continue;
      if (!seen.has(sym)) {
        seen.add(sym);
        out.push(sym);
      }
      if (out.length >= MAX_STREAM_SYMBOLS_PER_TERMINAL) break;
    }
    return out;
  }

  private recomputeDesiredSymbolsAndSync(
    state: TerminalStreamState,
    newlyAddedByClient: string[]
  ): void {
    const unionSet = new Set<string>();
    for (const sub of state.subscribers.values()) {
      for (const s of sub.symbols) {
        unionSet.add(s);
        if (unionSet.size >= MAX_STREAM_SYMBOLS_PER_TERMINAL) break;
      }
      if (unionSet.size >= MAX_STREAM_SYMBOLS_PER_TERMINAL) break;
    }

    const prevDesired = state.desiredSymbols;
    const nextDesired = Array.from(unionSet);
    const newlyAdded = nextDesired.filter((s) => !prevDesired.includes(s));
    state.desiredSymbols = nextDesired;

    if (nextDesired.length === 0) {
      if (state.debounceTimer) {
        clearTimeout(state.debounceTimer);
        state.debounceTimer = null;
      }
      this.closeUpstreamSocket(state, 'no_symbols');
      state.activeStreamSymbols = [];
      this.updateStatus(state, 'idle');
      return;
    }

    // Immediate snapshot for newly requested symbols (including returning client re-watches)
    const snapshotTargets = Array.from(
      new Set([...newlyAdded, ...newlyAddedByClient.filter((s) => unionSet.has(s))])
    );
    const session = this.adapter?.getSessionById(state.sessionId);
    if (session && snapshotTargets.length > 0) {
      void this.ensureAndSnapshotSymbols(state, session, snapshotTargets);
    }

    // Check if active MRPC stream already covers the exact desired symbol set
    const isSameStreamSet =
      state.activeStreamSymbols.length === nextDesired.length &&
      nextDesired.every((s) => state.activeStreamSymbols.includes(s));

    if (session?.provider === 'mrpc' && isSameStreamSet && state.upstreamOpen) {
      return;
    }

    // Zero-delay stream start/update for 0ms OnSymbolTick delivery
    if (state.debounceTimer) {
      clearTimeout(state.debounceTimer);
      state.debounceTimer = null;
    }
    void this.syncSymbolsAndConnect(state, nextDesired);
  }

  private scheduleStreamConnect(state: TerminalStreamState, delayMs: number): void {
    if (state.disposed) return;
    if (state.debounceTimer) {
      clearTimeout(state.debounceTimer);
    }
    if (delayMs <= 0) {
      state.debounceTimer = null;
      if (!state.disposed && state.desiredSymbols.length > 0) {
        void this.syncSymbolsAndConnect(state, state.desiredSymbols);
      }
      return;
    }
    state.debounceTimer = setTimeout(() => {
      state.debounceTimer = null;
      if (!state.disposed && state.desiredSymbols.length > 0) {
        void this.syncSymbolsAndConnect(state, state.desiredSymbols);
      }
    }, delayMs);
  }

  private async ensureAndSnapshotSymbols(
    state: TerminalStreamState,
    session: JournalSession,
    symbols: string[]
  ): Promise<void> {
    if (!this.adapter || state.disposed || symbols.length === 0) return;

    // Ensure Market Watch selection for symbols not yet selected (dedupe concurrent calls)
    const toSelect = symbols.filter(
      (s) => !state.selectedReadySymbols.has(s) && !state.selectingSymbols.has(s)
    );
    for (let i = 0; i < toSelect.length; i += 3) {
      if (state.disposed) return;
      const chunk = toSelect.slice(i, i + 3);
      for (const s of chunk) state.selectingSymbols.add(s);
      await Promise.all(
        chunk.map(async (sym) => {
          try {
            const res = await this.adapter!.ensureSymbolSelected(session, sym, state.env).catch(
              () => ({ ok: false, errCode: '', errMsg: '' })
            );
            if (res.ok) {
              state.selectedReadySymbols.add(sym);
            }
          } finally {
            state.selectingSymbols.delete(sym);
          }
        })
      );
    }

    if (!state.disposed) {
      await this.fetchAndEmitSnapshot(state, session, symbols);
    }
  }

  private async syncSymbolsAndConnect(
    state: TerminalStreamState,
    symbols: string[],
    resyncReason?: string
  ): Promise<void> {
    if (!this.adapter || state.disposed) return;
    const session = this.adapter.getSessionById(state.sessionId);
    if (!session) return;

    if (session.provider !== 'mrpc') {
      // MTAPI has no MRPC OnSymbolTick stream; run bounded snapshot + fallback polling
      this.updateStatus(state, 'fallback', 'mtapi_polling_fallback');
      await this.fetchAndEmitSnapshot(state, session, symbols, resyncReason);
      return;
    }

    if (!session.mtapiId) {
      await this.adapter.renewSession(session, state.env);
      if (!session.mtapiId) {
        this.scheduleReconnect(state, 'missing_terminal_id');
        return;
      }
    }

    // Open OnSymbolTick WebSocket immediately (0ms) — run Market Watch selection in parallel
    // so initial live ticks are never blocked by sequential HTTP round-trips.
    const unselected = symbols.filter(
      (s) => !state.selectedReadySymbols.has(s) && !state.selectingSymbols.has(s)
    );
    if (unselected.length > 0) {
      for (const s of unselected) state.selectingSymbols.add(s);
      void (async () => {
        for (let i = 0; i < unselected.length; i += 6) {
          if (state.disposed) return;
          const chunk = unselected.slice(i, i + 6);
          await Promise.all(
            chunk.map(async (sym) => {
              try {
                const sel = await this.adapter!.ensureSymbolSelected(session, sym, state.env).catch(
                  () => ({ ok: false, errCode: '', errMsg: '' })
                );
                if (sel.ok) {
                  state.selectedReadySymbols.add(sym);
                }
              } finally {
                state.selectingSymbols.delete(sym);
              }
            })
          );
        }
      })();
    }

    if (state.disposed) return;

    if (resyncReason) {
      void this.fetchAndEmitSnapshot(state, session, symbols, resyncReason);
    }

    this.openMrpcOnSymbolTickSocket(state, session, symbols);
  }

  private openMrpcOnSymbolTickSocket(
    state: TerminalStreamState,
    session: JournalSession,
    symbols: string[]
  ): void {
    if (!this.adapter || state.disposed || symbols.length === 0 || !session.mtapiId) return;

    const apiKey = this.adapter.getMrpcApiKey(state.env);
    const streamUrl = buildMrpcOnSymbolTickUrl(
      session.platform,
      session.mtapiId,
      apiKey,
      symbols,
      session.mrpcRegion
    );
    const headers: Record<string, string> = {
      APIKey: apiKey,
      id: session.mtapiId,
    };

    const nextGeneration = ++state.upstreamGeneration;
    const previousWs = state.upstreamWs;
    state.activeStreamSymbols = [...symbols];

    this.updateStatus(
      state,
      state.reconnectAttempt > 0 ? 'reconnecting' : 'connecting'
    );

    let ws: UpstreamSocketLike;
    try {
      ws = this.createUpstreamWebSocket(streamUrl, headers);
    } catch (err: any) {
      this.scheduleReconnect(state, err?.message || 'ws_create_failed');
      return;
    }

    state.upstreamWs = ws;

    let openHandled = false;
    const connectTimeout = setTimeout(() => {
      if (!openHandled && nextGeneration === state.upstreamGeneration && !state.disposed) {
        try {
          ws.close(4000, 'connect_timeout');
        } catch {}
        this.scheduleReconnect(state, 'upstream_connect_timeout');
      }
    }, 12_000);

    const handleOpen = () => {
      openHandled = true;
      clearTimeout(connectTimeout);
      if (state.disposed || nextGeneration !== state.upstreamGeneration) {
        try {
          ws.close(1000, 'superseded');
        } catch {}
        return;
      }

      // Close previous socket only after replacement stream opened cleanly to avoid gaps
      // while strictly preventing stream accumulation (< 15 MRPC concurrent limit).
      if (previousWs && previousWs !== ws) {
        try {
          previousWs.close(1000, 'subscription_updated');
        } catch {}
      }

      const wasReconnect = state.reconnectAttempt > 0;
      state.upstreamOpen = true;
      state.reconnectAttempt = 0;
      state.lastUpstreamFrameAtMs = Date.now();
      state.lastUpstreamPongAtMs = Date.now();
      this.updateStatus(state, 'connected');

      if (wasReconnect) {
        void this.fetchAndEmitSnapshot(
          state,
          session,
          state.desiredSymbols,
          'ws_reconnected'
        );
      }
    };

    const handleMessage = (rawData: any) => {
      if (state.disposed || nextGeneration !== state.upstreamGeneration) return;
      state.lastUpstreamFrameAtMs = Date.now();
      const text = this.decodeSocketPayload(rawData);
      if (!text) return;
      this.handleMrpcFrame(state, session, text);
    };

    const handlePong = () => {
      if (nextGeneration !== state.upstreamGeneration) return;
      const now = Date.now();
      state.lastUpstreamPongAtMs = now;
      state.lastUpstreamFrameAtMs = now;
    };

    const handleCloseOrError = (reason: string) => {
      clearTimeout(connectTimeout);
      if (state.disposed || nextGeneration !== state.upstreamGeneration) {
        return;
      }
      state.upstreamOpen = false;
      if (state.upstreamWs === ws) {
        state.upstreamWs = null;
      }
      if (state.desiredSymbols.length > 0) {
        this.scheduleReconnect(state, reason);
      } else {
        this.updateStatus(state, 'idle');
      }
    };

    // Close old socket immediately if a previous one is in closing/broken state so we stay safe under 15 streams
    if (previousWs && previousWs !== ws && previousWs.readyState !== 1) {
      try {
        previousWs.close(1000, 'replacing_stale');
      } catch {}
    }

    if (typeof ws.on === 'function') {
      ws.on('open', handleOpen);
      ws.on('message', (data: any) => handleMessage(data));
      ws.on('pong', handlePong);
      ws.on('close', (code: number, reasonBuf: any) => {
        const reasonStr = reasonBuf ? String(reasonBuf) : '';
        handleCloseOrError(`ws_closed_${code}${reasonStr ? `_${reasonStr}` : ''}`);
      });
      ws.on('error', (err: any) => {
        handleCloseOrError(err?.message || 'ws_error');
      });
    } else if (typeof ws.addEventListener === 'function') {
      ws.addEventListener('open', handleOpen);
      ws.addEventListener('message', (ev: any) => handleMessage(ev?.data));
      ws.addEventListener('close', (ev: any) => {
        handleCloseOrError(`ws_closed_${ev?.code ?? 1006}`);
      });
      ws.addEventListener('error', () => {
        handleCloseOrError('ws_error');
      });
    }
  }

  private decodeSocketPayload(raw: any): string {
    if (typeof raw === 'string') return raw;
    if (raw instanceof ArrayBuffer) {
      return new TextDecoder().decode(new Uint8Array(raw));
    }
    if (ArrayBuffer.isView(raw)) {
      return new TextDecoder().decode(raw);
    }
    if (typeof Buffer !== 'undefined' && Buffer.isBuffer(raw)) {
      return raw.toString('utf8');
    }
    if (raw && typeof raw.toString === 'function') {
      return String(raw.toString('utf8'));
    }
    return '';
  }

  private handleMrpcFrame(
    state: TerminalStreamState,
    session: JournalSession,
    rawText: string
  ): void {
    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      return;
    }

    if (!parsed || typeof parsed !== 'object') return;

    // Inspect MRPC envelope errors (OnSymbolTickReply.error)
    if (parsed.error) {
      const errObj = parsed.error;
      const errCode = String(errObj?.errorCode || errObj?.code || '');
      const errMsg = String(errObj?.errorMessage || errObj?.message || errCode);
      const combined = `${errCode} ${errMsg}`.trim();

      if (combined) {
        const lower = combined.toLowerCase();
        if (lower.includes('too_many_tick_streams') || lower.includes('rate_limit')) {
          this.closeUpstreamSocket(state, 'too_many_tick_streams');
          this.scheduleReconnect(state, 'too_many_tick_streams', 5000);
          return;
        }
        if (this.adapter?.isExpiredError(combined)) {
          this.closeUpstreamSocket(state, 'terminal_expired');
          void this.handleExpiredTerminal(state, session);
          return;
        }
      }
    }

    const tickRaw =
      parsed?.data?.symbolTick ??
      parsed?.data?.SymbolTick ??
      parsed?.result?.symbolTick ??
      parsed?.symbolTick ??
      parsed?.SymbolTick ??
      parsed?.data?.tick ??
      parsed?.data?.quote ??
      parsed?.result?.tick ??
      parsed?.result?.quote ??
      parsed?.tick ??
      parsed?.quote ??
      (parsed?.data && (parsed.data.bid !== undefined || parsed.data.ask !== undefined || parsed.data.Bid !== undefined || parsed.data.Ask !== undefined)
        ? parsed.data
        : null) ??
      (parsed?.result && (parsed.result.bid !== undefined || parsed.result.ask !== undefined || parsed.result.Bid !== undefined || parsed.result.Ask !== undefined)
        ? parsed.result
        : null) ??
      (parsed?.bid !== undefined || parsed?.ask !== undefined || parsed?.Bid !== undefined || parsed?.Ask !== undefined ? parsed : null);

    if (!tickRaw || typeof tickRaw !== 'object') return;

    const rawSymbol = String(
      tickRaw.symbol ?? tickRaw.Symbol ?? tickRaw.symbolName ?? tickRaw.SymbolName ?? ''
    ).trim();
    if (!rawSymbol) return;
    if (this.adapter && !this.adapter.isValidBrokerSymbolName(rawSymbol)) return;

    // Verify symbol matches an active subscribed symbol (preserve exact broker subscription casing)
    const matchedSymbol =
      state.desiredSymbols.find((s) => s === rawSymbol) ||
      state.desiredSymbols.find((s) => s.toLowerCase() === rawSymbol.toLowerCase());
    if (!matchedSymbol) return;

    const rawBid = toFiniteNum(tickRaw.bid ?? tickRaw.Bid, 0);
    const rawAsk = toFiniteNum(tickRaw.ask ?? tickRaw.Ask, 0);
    const rawLast = toFiniteNum(tickRaw.last ?? tickRaw.Last, 0);

    if (!isSaneTickPrices(rawBid, rawAsk, rawLast)) return;

    const bid = rawBid > 0 ? rawBid : rawLast || rawAsk;
    const ask = rawAsk > 0 ? rawAsk : rawLast || rawBid;
    const last = rawLast > 0 ? rawLast : bid;

    const { timeMsc } = parseMrpcTickTimestamp(tickRaw);

    const prevTick = state.lastTickBySymbol.get(matchedSymbol);
    const priceChanged =
      !prevTick || prevTick.bid !== bid || prevTick.ask !== ask || prevTick.last !== last;

    if (prevTick && !prevTick.fromSnapshot) {
      // Only drop genuinely out-of-order stream frames (never drop because of a snapshot clock skew)
      if (timeMsc < prevTick.timeMsc - (priceChanged ? 5000 : 1500)) {
        return;
      }
      // Deduplicate identical consecutive tick frames
      if (!priceChanged && prevTick.timeMsc === timeMsc) {
        return;
      }
    }

    const nowMs = Date.now();
    const monotonicTimeMsc =
      prevTick && !prevTick.fromSnapshot ? Math.max(prevTick.timeMsc, timeMsc) : timeMsc;
    const monotonicTimeSec = Math.floor(monotonicTimeMsc / 1000);

    const volumeVal = toFiniteNum(
      tickRaw.volumeReal ?? tickRaw.VolumeReal ?? tickRaw.volume_real ?? tickRaw.volume ?? tickRaw.Volume,
      0
    );
    const spreadVal = toFiniteNum(tickRaw.spread ?? tickRaw.Spread, NaN);
    const quote: NormalizedBrokerTick = {
      symbol: matchedSymbol,
      bid,
      ask,
      last,
      ...(Number.isFinite(spreadVal) && spreadVal >= 0 ? { spread: spreadVal } : {}),
      ...(volumeVal > 0 ? { volume: volumeVal } : {}),
      time: monotonicTimeSec,
      timeMsc: monotonicTimeMsc,
      provider: session.provider,
    };

    state.lastTickFrameAtMs = nowMs;
    state.lastTickAtMs = nowMs;
    state.lastTickBySymbol.set(matchedSymbol, {
      timeMsc: monotonicTimeMsc,
      bid,
      ask,
      last,
      updatedAtMs: nowMs,
      fromSnapshot: false,
    });

    if (!session.quoteCache) {
      session.quoteCache = new Map();
    }
    session.quoteCache.set(matchedSymbol, { quote, fetchedAt: nowMs });
    session.lastActive = nowMs;

    this.broadcastToSubscribersForSymbol(state, matchedSymbol, {
      type: 'tick',
      quote,
      serverTimeMs: nowMs,
    });
  }

  private async handleExpiredTerminal(
    state: TerminalStreamState,
    session: JournalSession
  ): Promise<void> {
    if (!this.adapter || state.disposed) return;
    if (state.syncingOperation) return state.syncingOperation;

    state.syncingOperation = (async () => {
      try {
        this.updateStatus(state, 'reconnecting', 'renewing_terminal');
        const renewed = await this.adapter!.renewSession(session, state.env);
        if (state.disposed) return;
        if (renewed) {
          state.selectedReadySymbols.clear();
          state.reconnectAttempt = 0;
          await this.syncSymbolsAndConnect(state, state.desiredSymbols, 'terminal_renewed');
        } else {
          this.scheduleReconnect(state, 'terminal_renew_failed', 5000);
        }
      } finally {
        state.syncingOperation = null;
      }
    })();

    return state.syncingOperation;
  }

  private async fetchAndEmitSnapshot(
    state: TerminalStreamState,
    session: JournalSession,
    symbols: string[],
    resyncReason?: string
  ): Promise<void> {
    if (!this.adapter || state.disposed || symbols.length === 0) return;
    if (session.priorityOrderUntil && Date.now() < session.priorityOrderUntil) return;

    try {
      const rawQuotes = await this.adapter.fetchSnapshotQuotes(session, symbols, state.env);
      if (state.disposed) return;
      const nowMs = Date.now();
      const validated: NormalizedBrokerTick[] = [];

      for (const q of rawQuotes) {
        if (!q || !q.symbol) continue;
        if (!isSaneTickPrices(q.bid, q.ask, q.last)) continue;
        const matchedSymbol =
          symbols.find((s) => s === q.symbol) ||
          symbols.find((s) => s.toLowerCase() === q.symbol.toLowerCase()) ||
          q.symbol;
        const timeMsc = q.timeMsc > 0 ? q.timeMsc : q.time > 0 ? q.time * 1000 : nowMs;
        const timeSec = q.time > 0 ? q.time : Math.floor(timeMsc / 1000);
        const norm: NormalizedBrokerTick = {
          symbol: matchedSymbol,
          bid: q.bid,
          ask: q.ask,
          last: q.last,
          ...(typeof q.spread === 'number' ? { spread: q.spread } : {}),
          ...(typeof q.volume === 'number' ? { volume: q.volume } : {}),
          time: timeSec,
          timeMsc,
          provider: session.provider,
          fromSnapshot: true,
        };
        validated.push(norm);

        const prev = state.lastTickBySymbol.get(matchedSymbol);
        if (!prev || prev.fromSnapshot || timeMsc >= prev.timeMsc) {
          state.lastTickBySymbol.set(matchedSymbol, {
            timeMsc,
            bid: norm.bid,
            ask: norm.ask,
            last: norm.last,
            updatedAtMs: nowMs,
            fromSnapshot: true,
          });
        }
        if (!session.quoteCache) session.quoteCache = new Map();
        session.quoteCache.set(matchedSymbol, { quote: norm, fetchedAt: nowMs });
      }

      if (validated.length > 0) {
        state.lastTickAtMs = nowMs;
      }

      if (resyncReason) {
        this.broadcastToSubscribers(state, {
          type: 'resync',
          reason: resyncReason,
          mtapiId: session.mtapiId,
          serverTimeMs: nowMs,
          ...(validated.length > 0 ? { quotes: validated } : {}),
        });
      } else if (validated.length > 0) {
        for (const sub of state.subscribers.values()) {
          const relevant = validated.filter((q) => sub.symbols.has(q.symbol));
          if (relevant.length > 0) {
            try {
              sub.emit({
                type: 'snapshot',
                quotes: relevant,
                mtapiId: session.mtapiId,
                serverTimeMs: nowMs,
              });
            } catch {}
          }
        }
      }
    } catch {
      // keep existing state; fallback / reconnect loop will retry
    }
  }

  private scheduleReconnect(
    state: TerminalStreamState,
    reason: string,
    explicitDelayMs?: number
  ): void {
    if (state.disposed || state.desiredSymbols.length === 0) return;
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
    }
    const attempt = state.reconnectAttempt;
    state.reconnectAttempt = Math.min(attempt + 1, 8);
    const delayMs =
      explicitDelayMs ?? Math.min(5_000, Math.round(250 * Math.pow(1.5, attempt)));

    this.updateStatus(state, 'reconnecting', reason);

    state.reconnectTimer = setTimeout(() => {
      state.reconnectTimer = null;
      if (!state.disposed && state.desiredSymbols.length > 0) {
        void this.syncSymbolsAndConnect(state, state.desiredSymbols, 'reconnect');
      }
    }, delayMs);
  }

  private startHousekeepingTimers(state: TerminalStreamState): void {
    state.pingTimer = setInterval(() => {
      if (state.disposed) return;
      const nowMs = Date.now();
      if (state.upstreamOpen && state.upstreamWs && state.upstreamWs.readyState === 1) {
        try {
          if (typeof state.upstreamWs.ping === 'function') {
            state.upstreamWs.ping();
          }
        } catch {}

        const lastAlive = Math.max(state.lastUpstreamFrameAtMs, state.lastUpstreamPongAtMs);
        if (lastAlive > 0 && nowMs - lastAlive > STALE_SOCKET_TIMEOUT_MS) {
          this.closeUpstreamSocket(state, 'heartbeat_timeout');
          this.scheduleReconnect(state, 'heartbeat_timeout');
        }
      }
    }, HEARTBEAT_INTERVAL_MS);

    // Bounded REST fallback polling ONLY when upstream WS is down/stalled or provider === 'mtapi'
    state.fallbackTimer = setInterval(() => {
      if (state.disposed || state.desiredSymbols.length === 0 || !this.adapter) return;
      const session = this.adapter.getSessionById(state.sessionId);
      if (!session) return;
      if (session.priorityOrderUntil && Date.now() < session.priorityOrderUntil) return;

      const nowMs = Date.now();
      const wsHealthy =
        session.provider === 'mrpc' &&
        state.upstreamOpen &&
        state.upstreamWs?.readyState === 1;

      if (wsHealthy) {
        // Probe per-symbol when a subscribed symbol hasn't received a live tick within WS_QUIET_PROBE_THRESHOLD_MS,
        // even if ping/pong or other symbols are still active on the socket.
        const perSymbolStale = state.desiredSymbols
          .filter((sym) => {
            const prev = state.lastTickBySymbol.get(sym);
            return !prev || nowMs - prev.updatedAtMs >= WS_QUIET_PROBE_THRESHOLD_MS;
          })
          .slice(0, 6);
        if (perSymbolStale.length === 0) return;
        void this.fetchAndEmitSnapshot(state, session, perSymbolStale);
        return;
      }

      if (state.status !== 'connected' && session.provider !== 'mrpc') {
        if (state.status !== 'fallback') {
          this.updateStatus(state, 'fallback', 'polling_fallback');
        }
      }

      const staleSymbols = state.desiredSymbols
        .filter((sym) => {
          const prev = state.lastTickBySymbol.get(sym);
          return !prev || nowMs - prev.updatedAtMs >= FALLBACK_STALE_THRESHOLD_MS;
        })
        .slice(0, 6);

      if (staleSymbols.length > 0) {
        void this.fetchAndEmitSnapshot(state, session, staleSymbols);
      }
    }, FALLBACK_CHECK_INTERVAL_MS);
  }

  private ensureAccountEventStreams(
    state: TerminalStreamState,
    session: JournalSession
  ): void {
    if (!this.adapter || state.disposed || session.provider !== 'mrpc' || !session.mtapiId) return;
    if (state.subscribers.size === 0) return;

    if (state.accountStreamsMtapiId && state.accountStreamsMtapiId !== session.mtapiId) {
      this.closeAccountEventSockets(state, 'terminal_changed');
    }
    state.accountStreamsMtapiId = session.mtapiId;

    if (!state.tradeEventWs && !state.tradeEventReconnectTimer) {
      this.openMrpcAccountEventSocket(state, session, 'trade');
    }
    if (!state.accountProfitWs && !state.accountProfitReconnectTimer) {
      this.openMrpcAccountEventSocket(state, session, 'profit');
    }
  }

  private openMrpcAccountEventSocket(
    state: TerminalStreamState,
    session: JournalSession,
    kind: 'trade' | 'profit'
  ): void {
    if (!this.adapter || state.disposed || !session.mtapiId || state.subscribers.size === 0) return;

    const apiKey = this.adapter.getMrpcApiKey(state.env);
    const eventPath: '/OnTrade' | '/OnPositionProfit' | '/OnOpenedOrdersProfit' =
      kind === 'trade'
        ? '/OnTrade'
        : session.platform === 'mt5'
        ? '/OnPositionProfit'
        : '/OnOpenedOrdersProfit';
    const extraParams =
      kind === 'profit'
        ? session.platform === 'mt5'
          ? { timerPeriodMilliseconds: '250', ignoreEmptyData: 'true' }
          : { timerPeriodMilliseconds: '250' }
        : undefined;

    const url = buildMrpcEventStreamUrl(
      session.platform,
      session.mtapiId,
      apiKey,
      eventPath,
      session.mrpcRegion,
      extraParams
    );
    const headers: Record<string, string> = {
      APIKey: apiKey,
      id: session.mtapiId,
    };

    const nextGen =
      kind === 'trade' ? ++state.tradeEventGeneration : ++state.accountProfitGeneration;
    const isCurrentGen = () =>
      !state.disposed &&
      (kind === 'trade'
        ? nextGen === state.tradeEventGeneration
        : nextGen === state.accountProfitGeneration);

    let ws: UpstreamSocketLike;
    try {
      ws = this.createUpstreamWebSocket(url, headers);
    } catch {
      this.scheduleAccountEventReconnect(state, kind);
      return;
    }

    if (kind === 'trade') {
      state.tradeEventWs = ws;
    } else {
      state.accountProfitWs = ws;
    }

    const handleOpen = () => {
      if (!isCurrentGen()) {
        try {
          ws.close(1000, 'superseded');
        } catch {}
        return;
      }
      if (kind === 'trade') {
        state.tradeEventOpen = true;
        state.tradeEventReconnectAttempt = 0;
      } else {
        state.accountProfitOpen = true;
        state.accountProfitReconnectAttempt = 0;
      }
      state.lastAccountEventAtMs = Date.now();
      // Immediate authoritative account snapshot upon opening MRPC event stream
      this.triggerCoalescedAccountRefresh(state, 'mrpc_stream');
    };

    const handleMessage = (rawData: any) => {
      if (!isCurrentGen()) return;
      const nowMs = Date.now();
      state.lastAccountEventAtMs = nowMs;
      const text = this.decodeSocketPayload(rawData);
      if (!text) return;

      let parsed: any;
      try {
        parsed = JSON.parse(text);
      } catch {
        return;
      }
      if (!parsed || typeof parsed !== 'object') return;

      if (parsed.error) {
        const errCode = String(parsed.error?.errorCode || parsed.error?.code || '');
        const errMsg = String(parsed.error?.errorMessage || parsed.error?.message || errCode);
        const combined = `${errCode} ${errMsg}`.trim();
        if (combined && this.adapter?.isExpiredError(combined)) {
          this.closeAccountEventSockets(state, 'terminal_expired');
          void this.handleExpiredTerminal(state, session);
          return;
        }
        return;
      }

      if (kind === 'trade') {
        this.broadcastToSubscribers(state, {
          type: 'trade_event',
          eventName: 'OnTrade',
          mtapiId: session.mtapiId,
          serverTimeMs: nowMs,
        });
        this.triggerCoalescedAccountRefresh(state, 'mrpc_event');
      } else {
        this.triggerCoalescedAccountRefresh(state, 'mrpc_stream');
      }
    };

    const handleCloseOrError = () => {
      if (!isCurrentGen()) return;
      if (kind === 'trade') {
        state.tradeEventOpen = false;
        if (state.tradeEventWs === ws) state.tradeEventWs = null;
      } else {
        state.accountProfitOpen = false;
        if (state.accountProfitWs === ws) state.accountProfitWs = null;
      }
      if (state.subscribers.size > 0) {
        this.scheduleAccountEventReconnect(state, kind);
      }
    };

    if (typeof ws.on === 'function') {
      ws.on('open', handleOpen);
      ws.on('message', (data: any) => handleMessage(data));
      ws.on('close', handleCloseOrError);
      ws.on('error', handleCloseOrError);
    } else if (typeof ws.addEventListener === 'function') {
      ws.addEventListener('open', handleOpen);
      ws.addEventListener('message', (ev: any) => handleMessage(ev?.data));
      ws.addEventListener('close', handleCloseOrError);
      ws.addEventListener('error', handleCloseOrError);
    }
  }

  private scheduleAccountEventReconnect(
    state: TerminalStreamState,
    kind: 'trade' | 'profit'
  ): void {
    if (state.disposed || state.subscribers.size === 0) return;
    if (kind === 'trade') {
      if (state.tradeEventReconnectTimer) clearTimeout(state.tradeEventReconnectTimer);
      const attempt = state.tradeEventReconnectAttempt;
      state.tradeEventReconnectAttempt = Math.min(attempt + 1, 7);
      const delayMs = Math.min(10_000, Math.round(800 * Math.pow(1.6, attempt)));
      state.tradeEventReconnectTimer = setTimeout(() => {
        state.tradeEventReconnectTimer = null;
        const session = this.adapter?.getSessionById(state.sessionId);
        if (!state.disposed && session && session.provider === 'mrpc' && state.subscribers.size > 0) {
          this.openMrpcAccountEventSocket(state, session, 'trade');
        }
      }, delayMs);
    } else {
      if (state.accountProfitReconnectTimer) clearTimeout(state.accountProfitReconnectTimer);
      const attempt = state.accountProfitReconnectAttempt;
      state.accountProfitReconnectAttempt = Math.min(attempt + 1, 7);
      const delayMs = Math.min(10_000, Math.round(800 * Math.pow(1.6, attempt)));
      state.accountProfitReconnectTimer = setTimeout(() => {
        state.accountProfitReconnectTimer = null;
        const session = this.adapter?.getSessionById(state.sessionId);
        if (!state.disposed && session && session.provider === 'mrpc' && state.subscribers.size > 0) {
          this.openMrpcAccountEventSocket(state, session, 'profit');
        }
      }, delayMs);
    }
  }

  private triggerCoalescedAccountRefresh(
    state: TerminalStreamState,
    source: 'mrpc_stream' | 'mrpc_event'
  ): void {
    if (!this.adapter?.fetchLiveSnapshot || state.disposed || state.subscribers.size === 0) return;
    if (source === 'mrpc_event') {
      state.accountRefreshSource = 'mrpc_event';
    }
    if (state.accountRefreshInFlight) {
      state.accountRefreshQueued = true;
      return;
    }

    const session = this.adapter.getSessionById(state.sessionId);
    if (!session) return;
    if (session.priorityOrderUntil && Date.now() < session.priorityOrderUntil) return;

    state.accountRefreshInFlight = true;
    const emitSource = state.accountRefreshSource;
    state.accountRefreshSource = 'mrpc_stream';

    void (async () => {
      try {
        const snap = await this.adapter!.fetchLiveSnapshot!(session, state.env);
        if (!state.disposed && snap) {
          const serverTimeMs = Date.now();
          state.lastAccountStateBroadcast = {
            ...snap,
            mtapiId: session.mtapiId,
            serverTimeMs,
          };
          this.broadcastToSubscribers(state, {
            type: 'account_state',
            ...snap,
            mtapiId: session.mtapiId,
            serverTimeMs,
            source: emitSource,
          });
        }
      } catch {
        // ignore transient refresh failure; next MRPC event will retry cleanly
      } finally {
        state.accountRefreshInFlight = false;
        if (state.accountRefreshQueued && !state.disposed && state.subscribers.size > 0) {
          state.accountRefreshQueued = false;
          this.triggerCoalescedAccountRefresh(state, state.accountRefreshSource);
        }
      }
    })();
  }

  private closeAccountEventSockets(state: TerminalStreamState, reason: string): void {
    state.tradeEventGeneration += 1;
    state.accountProfitGeneration += 1;
    state.tradeEventOpen = false;
    state.accountProfitOpen = false;
    state.accountStreamsMtapiId = '';
    if (state.tradeEventReconnectTimer) {
      clearTimeout(state.tradeEventReconnectTimer);
      state.tradeEventReconnectTimer = null;
    }
    if (state.accountProfitReconnectTimer) {
      clearTimeout(state.accountProfitReconnectTimer);
      state.accountProfitReconnectTimer = null;
    }
    const tws = state.tradeEventWs;
    state.tradeEventWs = null;
    if (tws) {
      try {
        tws.close(1000, reason);
      } catch {}
    }
    const pws = state.accountProfitWs;
    state.accountProfitWs = null;
    if (pws) {
      try {
        pws.close(1000, reason);
      } catch {}
    }
  }

  private closeUpstreamSocket(state: TerminalStreamState, reason: string): void {
    state.upstreamGeneration += 1;
    state.upstreamOpen = false;
    const ws = state.upstreamWs;
    state.upstreamWs = null;
    if (ws) {
      try {
        ws.close(1000, reason);
      } catch {}
    }
  }

  private disposeStreamState(state: TerminalStreamState): void {
    state.disposed = true;
    if (state.reconnectTimer) {
      clearTimeout(state.reconnectTimer);
      state.reconnectTimer = null;
    }
    if (state.debounceTimer) {
      clearTimeout(state.debounceTimer);
      state.debounceTimer = null;
    }
    if (state.pingTimer) {
      clearInterval(state.pingTimer);
      state.pingTimer = null;
    }
    if (state.fallbackTimer) {
      clearInterval(state.fallbackTimer);
      state.fallbackTimer = null;
    }
    if (state.idleDisposeTimer) {
      clearTimeout(state.idleDisposeTimer);
      state.idleDisposeTimer = null;
    }
    this.closeAccountEventSockets(state, 'disposed');
    this.closeUpstreamSocket(state, 'disposed');
    state.subscribers.clear();
  }

  private updateStatus(
    state: TerminalStreamState,
    status: StreamConnectionStatus,
    reason?: string
  ): void {
    if (state.status === status && state.statusReason === reason) return;
    state.status = status;
    state.statusReason = reason;
    const session = this.adapter?.getSessionById(state.sessionId);
    this.broadcastToSubscribers(state, {
      type: 'status',
      status,
      provider: session?.provider || 'mrpc',
      platform: session?.platform || 'mt4',
      mtapiId: session?.mtapiId || '',
      symbols: state.desiredSymbols,
      serverTimeMs: Date.now(),
      ...(reason ? { reason } : {}),
    });
  }

  private broadcastToSubscribers(state: TerminalStreamState, event: DownstreamStreamEvent): void {
    for (const sub of state.subscribers.values()) {
      try {
        sub.emit(event);
      } catch {}
    }
  }

  private broadcastToSubscribersForSymbol(
    state: TerminalStreamState,
    symbol: string,
    event: DownstreamStreamEvent
  ): void {
    for (const sub of state.subscribers.values()) {
      if (sub.symbols.has(symbol)) {
        try {
          sub.emit(event);
        } catch {}
      }
    }
  }
}

export const mrpcStreamManager = new MrpcStreamManager();
