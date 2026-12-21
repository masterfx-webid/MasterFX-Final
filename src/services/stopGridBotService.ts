import {
  AutoSignalBotExecutionRules,
  Candle,
  DEFAULT_STOP_GRID_BOT_STRATEGY_CONFIG,
  EconomicEvent,
  JournalBrokerSymbol,
  JournalPendingOrder,
  JournalTrade,
  MetaTraderPlatform,
  StopGridBotStrategyConfig,
  StopGridOrderLogItem,
  SymbolInfo,
} from '../types';
import {
  findAnySymbol,
  resolveCanonicalSymbolCode,
} from '../constants/symbols';
import { getPipMultiplier } from './autoSignalEngine';
import { autoSignalService } from './autoSignalService';
import { parseTradeTimeSec } from './botOrderMatcher';
import { fetchEconomicEvents, getInitialEconomicEvents } from './economicCalendarService';
import {
  evaluateInstitutionalEntryGuard,
  evaluateInstitutionalNewsFilter,
  getInstitutionalSpreadBaseline,
  resolveSymbolInfoForGuard,
} from './institutionalRobotGuard';
import { journalService } from './journalService';
import { mtAutoTradeService } from './mtAutoTradeService';

const LS_STOP_GRID_CONFIG_KEY = 'mfx_stop_grid_strategy_v1';
const LS_STOP_GRID_LOGS_KEY = 'mfx_stop_grid_logs_v1';
const MAX_STOP_GRID_LOGS = 120;

export const STOP_GRID_COMMENT_PREFIX = 'MFX_SG_';

export function isStopGridOrderComment(comment: string | undefined | null): boolean {
  const raw = String(comment || '').trim().toUpperCase();
  if (!raw) return false;
  return /^(?:MFX|MFXVPS)_SG_[A-Z0-9_]+/i.test(raw);
}

export function extractStopGridCycleId(comment: string | undefined | null): string | null {
  const raw = String(comment || '').trim().toUpperCase();
  const match = /(?:MFX|MFXVPS)_SG_([A-Z0-9]+)(?:_[BS]\d+)?/i.exec(raw);
  return match ? match[1] : null;
}

function buildStopGridComment(cycleTag: string, side: 'BUY' | 'SELL', layerIdx: number): string {
  const sChar = side === 'SELL' ? 'S' : 'B';
  return `MFX_SG_${cycleTag}_${sChar}${layerIdx}`.slice(0, 31);
}

function clampNumber(val: unknown, min: number, max: number, fallback: number, decimals = 0): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.max(min, Math.min(max, n));
  if (decimals <= 0) return Math.round(clamped);
  return Number(clamped.toFixed(decimals));
}

function roundPrice(price: number, decimals: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0;
  const d = Math.max(0, Math.min(8, Math.round(decimals)));
  return Number(price.toFixed(d));
}

export function normalizeStopGridConfig(
  raw?: Partial<StopGridBotStrategyConfig> | null
): StopGridBotStrategyConfig {
  const def = DEFAULT_STOP_GRID_BOT_STRATEGY_CONFIG;
  const dirMode =
    raw?.directionMode === 'straddle' ||
    raw?.directionMode === 'buy_only' ||
    raw?.directionMode === 'sell_only'
      ? raw.directionMode
      : def.directionMode;

  const symId =
    typeof raw?.symbolId === 'string' && raw.symbolId.trim()
      ? raw.symbolId.trim()
      : def.symbolId;

  return {
    enabled: Boolean(raw?.enabled ?? def.enabled),
    symbolId: symId,
    directionMode: dirMode,
    lotSize: clampNumber(raw?.lotSize, 0.01, 100, def.lotSize, 2),
    layerCount: clampNumber(raw?.layerCount, 1, 10, def.layerCount, 0),
    startOffsetPips: clampNumber(raw?.startOffsetPips, 1, 500, def.startOffsetPips, 1),
    layerStepPips: clampNumber(raw?.layerStepPips, 1, 200, def.layerStepPips, 1),
    initialSlPips: clampNumber(raw?.initialSlPips, 0, 1000, def.initialSlPips, 1),
    takeProfitPips: clampNumber(raw?.takeProfitPips, 0, 5000, def.takeProfitPips, 1),
    breakevenEnabled: raw?.breakevenEnabled ?? def.breakevenEnabled,
    breakevenTriggerPips: clampNumber(raw?.breakevenTriggerPips, 2, 1000, def.breakevenTriggerPips, 1),
    breakevenLockPips: clampNumber(raw?.breakevenLockPips, 0, 500, def.breakevenLockPips, 1),
    trailingEnabled: raw?.trailingEnabled ?? def.trailingEnabled,
    trailingStartPips: clampNumber(raw?.trailingStartPips, 3, 2000, def.trailingStartPips, 1),
    trailingDistancePips: clampNumber(raw?.trailingDistancePips, 3, 1000, def.trailingDistancePips, 1),
    trailingStepPips: clampNumber(raw?.trailingStepPips, 1, 200, def.trailingStepPips, 1),
    cancelOppositeOnFill: raw?.cancelOppositeOnFill ?? def.cancelOppositeOnFill,
    autoRestartAfterClose: raw?.autoRestartAfterClose ?? def.autoRestartAfterClose,
    cooldownSeconds: clampNumber(raw?.cooldownSeconds, 5, 3600, def.cooldownSeconds, 0),
    newsFilterEnabled: raw?.newsFilterEnabled ?? def.newsFilterEnabled,
    newsImpactScope:
      raw?.newsImpactScope === 'medium_high' || raw?.newsImpactScope === 'high'
        ? raw.newsImpactScope
        : def.newsImpactScope,
    newsBeforeMinutes: clampNumber(raw?.newsBeforeMinutes, 5, 120, def.newsBeforeMinutes, 0),
    newsAfterMinutes: clampNumber(raw?.newsAfterMinutes, 5, 120, def.newsAfterMinutes, 0),
    hmrFilterEnabled: raw?.hmrFilterEnabled ?? def.hmrFilterEnabled,
    hmrGuardMode:
      raw?.hmrGuardMode === 'active_only' || raw?.hmrGuardMode === 'active_and_imminent'
        ? raw.hmrGuardMode
        : def.hmrGuardMode,
    spreadFilterEnabled: raw?.spreadFilterEnabled ?? def.spreadFilterEnabled,
    maxSpreadPips:
      raw?.maxSpreadPips === null || raw?.maxSpreadPips === undefined
        ? null
        : typeof raw.maxSpreadPips === 'number' && Number.isFinite(raw.maxSpreadPips) && raw.maxSpreadPips > 0
          ? clampNumber(raw.maxSpreadPips, 0.1, 500, 10, 1)
          : null,
    sidewaysFilterEnabled: raw?.sidewaysFilterEnabled ?? def.sidewaysFilterEnabled,
    sidewaysSensitivity:
      raw?.sidewaysSensitivity === 'relaxed' ||
      raw?.sidewaysSensitivity === 'strict' ||
      raw?.sidewaysSensitivity === 'balanced'
        ? raw.sidewaysSensitivity
        : def.sidewaysSensitivity,
  };
}

export function buildStopGridGuardRules(
  cfg: StopGridBotStrategyConfig
): AutoSignalBotExecutionRules {
  return {
    lotSize: cfg.lotSize,
    slEnabled: cfg.initialSlPips > 0,
    autoCloseOnSignalEnd: false,
    autoCloseOnOppositeSignal: cfg.cancelOppositeOnFill,
    newsFilterEnabled: cfg.newsFilterEnabled,
    newsImpactScope: cfg.newsImpactScope,
    newsBeforeMinutes: cfg.newsBeforeMinutes,
    newsAfterMinutes: cfg.newsAfterMinutes,
    hmrFilterEnabled: cfg.hmrFilterEnabled,
    hmrGuardMode: cfg.hmrGuardMode,
    spreadFilterEnabled: cfg.spreadFilterEnabled,
    maxSpreadPips: cfg.maxSpreadPips,
    sidewaysFilterEnabled: cfg.sidewaysFilterEnabled,
    sidewaysSensitivity: cfg.sidewaysSensitivity,
  };
}

export interface StopGridExecutedTradeItem {
  ticket: string;
  symbol: string;
  symbolCode: string;
  side: 'BUY' | 'SELL';
  lots: number;
  openPrice: number;
  closePrice: number;
  openTimeSec: number;
  closeTimeSec: number;
  netProfit: number;
  pips: number;
  comment: string;
  state: 'open' | 'closed';
  stopLoss: number;
  takeProfit: number;
}

export interface StopGridStats {
  totalClosed: number;
  totalOpen: number;
  winCount: number;
  lossCount: number;
  winRate: number;
  netPips: number;
  netProfit: number;
  grossProfitPips: number;
  grossLossPips: number;
  profitFactor: number;
  expectancyPips: number;
  peakPips: number;
  maxDrawdownPips: number;
  equityCurve: Array<{
    index: number;
    cumulativePips: number;
    deltaPips: number;
    timestampSec: number;
  }>;
}

export interface StopGridServiceSnapshot {
  config: StopGridBotStrategyConfig;
  logs: StopGridOrderLogItem[];
  isDeploying: boolean;
  isManaging: boolean;
  lastActionNote: string | null;
  lastCycleClosedAtMs: number;
  lastAutoTickAtMs: number;
}

type Listener = (snapshot: StopGridServiceSnapshot) => void;

export function resolveBrokerSymbolForStopGrid(
  configSymbolId: string,
  brokerSymbols: JournalBrokerSymbol[]
): { brokerSymbol: string; symbolCode: string; digits: number } | null {
  const cleanId = String(configSymbolId || '').trim();
  const stripped = cleanId
    .replace(/^bq_broker_/, '')
    .replace(/^bq_/, '')
    .trim();
  const canon = resolveCanonicalSymbolCode(stripped);

  if (brokerSymbols.length > 0) {
    // 1. Exact broker symbol match
    const exact = brokerSymbols.find(
      (s) => s.symbol.toUpperCase() === stripped.toUpperCase()
    );
    if (exact) {
      return {
        brokerSymbol: exact.symbol,
        symbolCode: resolveCanonicalSymbolCode(exact.symbol) || exact.symbol.toUpperCase(),
        digits: Number.isFinite(exact.digits) ? exact.digits : 2,
      };
    }
    // 2. Canonical match (prefers shorter/standard symbol names)
    const matching = brokerSymbols.filter(
      (s) => resolveCanonicalSymbolCode(s.symbol) === canon
    );
    if (matching.length > 0) {
      matching.sort((a, b) => a.symbol.length - b.symbol.length);
      const picked = matching[0];
      return {
        brokerSymbol: picked.symbol,
        symbolCode: canon || picked.symbol.toUpperCase(),
        digits: Number.isFinite(picked.digits) ? picked.digits : 2,
      };
    }
  }

  // Fallback to canonical code from symbol catalog
  const found = findAnySymbol(stripped);
  const symbolCode = found?.code || canon || stripped.toUpperCase();
  if (!symbolCode) return null;
  return {
    brokerSymbol: symbolCode,
    symbolCode,
    digits: found?.decimals ?? (symbolCode === 'XAUUSD' ? 2 : symbolCode.includes('JPY') ? 3 : 5),
  };
}

export function getLiveQuoteForBrokerSymbol(
  brokerSymbol: string,
  symbolCode: string
): { bid: number; ask: number; spreadPips: number; digits: number } | null {
  const quotes = journalService.getLiveQuotes();
  const upperBroker = brokerSymbol.toUpperCase();
  const upperCanon = symbolCode.toUpperCase();
  const matched =
    quotes[brokerSymbol] ||
    quotes[upperBroker] ||
    Object.values(quotes).find(
      (q) =>
        String(q.symbol || '').toUpperCase() === upperBroker ||
        resolveCanonicalSymbolCode(q.symbol) === upperCanon
    );
  if (!matched) return null;
  const bid = Number(matched.bid);
  const ask = Number(matched.ask);
  if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) return null;
  const found = findAnySymbol(symbolCode);
  const digits = found?.decimals ?? (symbolCode === 'XAUUSD' ? 2 : symbolCode.includes('JPY') ? 3 : 5);
  const pipSize = getPipMultiplier(symbolCode, digits, found?.pipSize, found?.category, bid);
  const spreadPips = pipSize > 0 ? Number((Math.max(0, ask - bid) / pipSize).toFixed(1)) : 0;
  return { bid, ask, spreadPips, digits };
}

class StopGridBotService {
  private config: StopGridBotStrategyConfig = { ...DEFAULT_STOP_GRID_BOT_STRATEGY_CONFIG };
  private logs: StopGridOrderLogItem[] = [];
  private listeners = new Set<Listener>();
  private isDeploying = false;
  private isManaging = false;
  private lastActionNote: string | null = null;
  private lastCycleClosedAtMs = 0;
  private lastAutoTickAtMs = 0;
  private hadActiveCycleLastTick = false;
  private tickThrottleTimer: number | null = null;
  private modifyCooldownByTicket = new Map<string, { sl: number; atMs: number }>();
  private peakPriceByTicket = new Map<string, number>();
  private lastCalendarRefreshAtMs = 0;
  private calendarRefreshInFlight: Promise<EconomicEvent[]> | null = null;

  private async resolveInstitutionalEventsForGuard(): Promise<EconomicEvent[]> {
    const cached = getInitialEconomicEvents();
    const nowMs = Date.now();
    const hasNonBaseline = cached.some((e) => !String(e.id || '').startsWith('baseline_'));
    if (hasNonBaseline && nowMs - this.lastCalendarRefreshAtMs < 180_000) {
      return cached;
    }
    if (!this.calendarRefreshInFlight) {
      this.calendarRefreshInFlight = fetchEconomicEvents({ minImportance: -1 })
        .then((list) => {
          this.lastCalendarRefreshAtMs = Date.now();
          return list.length > 0 ? list : cached;
        })
        .catch(() => cached)
        .finally(() => {
          this.calendarRefreshInFlight = null;
        });
    }
    try {
      const fetched = await Promise.race([
        this.calendarRefreshInFlight,
        new Promise<EconomicEvent[]>((resolve) => setTimeout(() => resolve(cached), 2500)),
      ]);
      return fetched.length > 0 ? fetched : cached;
    } catch {
      return cached;
    }
  }

  private async resolveSidewaysCandlesForGuard(
    symbolCode: string,
    brokerSymbol: string,
    digits: number
  ): Promise<Candle[]> {
    const primarySym: SymbolInfo =
      findAnySymbol(symbolCode) || resolveSymbolInfoForGuard(brokerSymbol || symbolCode, digits);
    // Internal momentum regime check (no user timeframe selector)
    const internalTfSec = 300;
    const nowSec = Math.floor(Date.now() / 1000);
    let bars = autoSignalService.getCandlesForSignalOverlay(primarySym.id, internalTfSec);
    if (bars.length < 30 && brokerSymbol && primarySym.id !== `bq_${brokerSymbol}`) {
      const alt = autoSignalService.getCandlesForSignalOverlay(`bq_broker_${brokerSymbol}`, internalTfSec);
      if (alt.length > bars.length) bars = alt;
    }
    const last = bars[bars.length - 1];
    const isFresh = bars.length >= 30 && last && Number.isFinite(last.time) && nowSec - last.time <= 900;
    if (!isFresh) {
      try {
        const fetched = await Promise.race([
          autoSignalService
            .fetchCandlesForTimeframeIsolated(primarySym, internalTfSec, bars.length >= 30)
            .catch(() => bars),
          new Promise<Candle[]>((resolve) => setTimeout(() => resolve(bars), 3000)),
        ]);
        if (Array.isArray(fetched) && fetched.length >= bars.length) {
          bars = fetched;
        }
      } catch {
        // fall back to cached candles
      }
    }
    return bars;
  }

  constructor() {
    this.load();
    this.attachSubscriptions();
  }

  private load() {
    if (typeof window === 'undefined') return;
    try {
      const rawCfg = localStorage.getItem(LS_STOP_GRID_CONFIG_KEY);
      if (rawCfg) {
        const parsed = JSON.parse(rawCfg) as Partial<StopGridBotStrategyConfig>;
        this.config = normalizeStopGridConfig(parsed);
      }
      const rawLogs = localStorage.getItem(LS_STOP_GRID_LOGS_KEY);
      if (rawLogs) {
        const parsedLogs = JSON.parse(rawLogs);
        if (Array.isArray(parsedLogs)) {
          this.logs = parsedLogs
            .filter(
              (item): item is StopGridOrderLogItem =>
                Boolean(item && typeof item.id === 'string' && typeof item.createdAtMs === 'number')
            )
            .slice(0, MAX_STOP_GRID_LOGS);
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  private persistConfig() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(LS_STOP_GRID_CONFIG_KEY, JSON.stringify(this.config));
    } catch {
      // ignore
    }
  }

  private persistLogs() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(
        LS_STOP_GRID_LOGS_KEY,
        JSON.stringify(this.logs.slice(0, MAX_STOP_GRID_LOGS))
      );
    } catch {
      // ignore
    }
  }

  private emit() {
    const snap = this.getSnapshot();
    this.listeners.forEach((cb) => {
      try {
        cb(snap);
      } catch {
        // ignore listener errors
      }
    });
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getSnapshot(): StopGridServiceSnapshot {
    return {
      config: { ...this.config },
      logs: this.logs.slice(0, MAX_STOP_GRID_LOGS),
      isDeploying: this.isDeploying,
      isManaging: this.isManaging,
      lastActionNote: this.lastActionNote,
      lastCycleClosedAtMs: this.lastCycleClosedAtMs,
      lastAutoTickAtMs: this.lastAutoTickAtMs,
    };
  }

  public getConfig(): StopGridBotStrategyConfig {
    return { ...this.config };
  }

  public updateConfig(partial: Partial<StopGridBotStrategyConfig>): void {
    const next = normalizeStopGridConfig({ ...this.config, ...partial });
    if (JSON.stringify(next) === JSON.stringify(this.config)) return;
    this.config = next;
    this.persistConfig();
    this.emit();
    this.scheduleEvaluate();
  }

  public resetConfig(): void {
    this.config = { ...DEFAULT_STOP_GRID_BOT_STRATEGY_CONFIG };
    this.lastActionNote = 'Konfigurasi dikembalikan ke default.';
    this.persistConfig();
    this.emit();
  }

  public setSymbol(sym: SymbolInfo): void {
    this.updateConfig({ symbolId: sym.id });
  }

  public clearLogs(): void {
    this.logs = [];
    this.persistLogs();
    this.emit();
  }

  public clearActionNote(): void {
    if (!this.lastActionNote) return;
    this.lastActionNote = null;
    this.emit();
  }

  private pushLog(entry: StopGridOrderLogItem) {
    this.logs = [entry, ...this.logs].slice(0, MAX_STOP_GRID_LOGS);
    this.persistLogs();
  }

  public getTrackedTicketsForAccount(accountNumber?: string, platform?: MetaTraderPlatform): Set<string> {
    const out = new Set<string>();
    const acc = String(accountNumber || '').trim();
    for (const log of this.logs) {
      if (log.status !== 'ordered' && log.status !== 'closed') continue;
      if (acc && log.accountNumber && log.accountNumber !== acc) continue;
      if (platform && log.platform && log.platform !== platform) continue;
      const t = String(log.ticket || '').trim();
      if (t && t !== '0' && !t.startsWith('opt_')) {
        out.add(t);
      }
    }
    return out;
  }

  public getMatchingPendingOrders(
    pendingOrders: JournalPendingOrder[],
    accountNumber?: string,
    platform?: MetaTraderPlatform
  ): JournalPendingOrder[] {
    const tracked = this.getTrackedTicketsForAccount(accountNumber, platform);
    return pendingOrders.filter(
      (p) =>
        isStopGridOrderComment(p.comment) ||
        tracked.has(String(p.ticket || '').trim())
    );
  }

  public getMatchingOpenTrades(
    openTrades: JournalTrade[],
    accountNumber?: string,
    platform?: MetaTraderPlatform
  ): JournalTrade[] {
    const tracked = this.getTrackedTicketsForAccount(accountNumber, platform);
    return openTrades.filter(
      (t) =>
        isStopGridOrderComment(t.comment) ||
        tracked.has(String(t.ticket || '').trim())
    );
  }

  public getMatchingClosedTrades(
    closedTrades: JournalTrade[],
    accountNumber?: string,
    platform?: MetaTraderPlatform
  ): StopGridExecutedTradeItem[] {
    const tracked = this.getTrackedTicketsForAccount(accountNumber, platform);
    const results: StopGridExecutedTradeItem[] = [];

    for (const t of closedTrades) {
      if (t.state !== 'closed') continue;
      const ticketStr = String(t.ticket || '').trim();
      if (!ticketStr || ticketStr === '0' || ticketStr.startsWith('opt_')) continue;
      if (!isStopGridOrderComment(t.comment) && !tracked.has(ticketStr)) continue;

      const symbolCode = resolveCanonicalSymbolCode(t.symbol) || t.symbol.toUpperCase();
      const foundSym = findAnySymbol(symbolCode);
      const symDigits =
        foundSym?.decimals ?? (symbolCode === 'XAUUSD' ? 2 : symbolCode.includes('JPY') ? 3 : 5);
      const isSell = String(t.type || '').toUpperCase().includes('SELL');
      const openPx = Number(t.openPrice || 0);
      const closePx = Number(t.closePrice || 0);
      const pipSize = getPipMultiplier(
        symbolCode,
        symDigits,
        foundSym?.pipSize,
        foundSym?.category,
        openPx || closePx || undefined
      );
      const pips =
        openPx > 0 && closePx > 0 && pipSize > 0
          ? Number((((isSell ? openPx - closePx : closePx - openPx) / pipSize)).toFixed(1))
          : 0;
      const openParsed = parseTradeTimeSec(t.openTime);
      const closeParsed = parseTradeTimeSec(t.closeTime) || openParsed;
      const openTimeSec = openParsed?.sec ?? 0;
      const closeTimeSec = closeParsed?.sec ?? openTimeSec;

      results.push({
        ticket: ticketStr,
        symbol: t.symbol,
        symbolCode,
        side: isSell ? 'SELL' : 'BUY',
        lots: Number(t.lots || 0),
        openPrice: openPx,
        closePrice: closePx,
        openTimeSec,
        closeTimeSec,
        netProfit: Number(t.netProfit ?? t.profit ?? 0),
        pips,
        comment: String(t.comment || ''),
        state: 'closed',
        stopLoss: Number(t.stopLoss || 0),
        takeProfit: Number(t.takeProfit || 0),
      });
    }

    return results.sort((a, b) => b.closeTimeSec - a.closeTimeSec);
  }

  public computeStatsFromClosedTrades(
    closedItems: StopGridExecutedTradeItem[],
    openCount = 0
  ): StopGridStats {
    if (closedItems.length === 0) {
      return {
        totalClosed: 0,
        totalOpen: openCount,
        winCount: 0,
        lossCount: 0,
        winRate: 0,
        netPips: 0,
        netProfit: 0,
        grossProfitPips: 0,
        grossLossPips: 0,
        profitFactor: 0,
        expectancyPips: 0,
        peakPips: 0,
        maxDrawdownPips: 0,
        equityCurve: [],
      };
    }

    const chronological = [...closedItems].sort((a, b) => a.closeTimeSec - b.closeTimeSec);
    let winCount = 0;
    let lossCount = 0;
    let netPips = 0;
    let netProfit = 0;
    let grossProfitPips = 0;
    let grossLossPips = 0;
    let running = 0;
    let peak = 0;
    let maxDd = 0;

    const equityCurve: StopGridStats['equityCurve'] = [
      {
        index: 0,
        cumulativePips: 0,
        deltaPips: 0,
        timestampSec: chronological[0].openTimeSec || chronological[0].closeTimeSec,
      },
    ];

    chronological.forEach((item, idx) => {
      netPips += item.pips;
      netProfit += item.netProfit;
      if (item.pips > 0 || (item.pips === 0 && item.netProfit > 0)) {
        winCount += 1;
        grossProfitPips += Math.max(0, item.pips);
      } else if (item.pips < 0 || item.netProfit < 0) {
        lossCount += 1;
        grossLossPips += Math.abs(Math.min(0, item.pips));
      }
      running = Number((running + item.pips).toFixed(2));
      if (running > peak) peak = running;
      const dd = peak - running;
      if (dd > maxDd) maxDd = dd;
      equityCurve.push({
        index: idx + 1,
        cumulativePips: running,
        deltaPips: item.pips,
        timestampSec: item.closeTimeSec,
      });
    });

    const totalClosed = chronological.length;
    const decided = winCount + lossCount;
    const winRate = decided > 0 ? Number(((winCount / decided) * 100).toFixed(1)) : 0;
    const profitFactor =
      grossLossPips > 0
        ? Number((grossProfitPips / grossLossPips).toFixed(2))
        : grossProfitPips > 0
          ? 99.9
          : 0;
    const expectancyPips = Number((netPips / totalClosed).toFixed(1));

    return {
      totalClosed,
      totalOpen: openCount,
      winCount,
      lossCount,
      winRate,
      netPips: Number(netPips.toFixed(1)),
      netProfit: Number(netProfit.toFixed(2)),
      grossProfitPips: Number(grossProfitPips.toFixed(1)),
      grossLossPips: Number(grossLossPips.toFixed(1)),
      profitFactor,
      expectancyPips,
      peakPips: Number(peak.toFixed(1)),
      maxDrawdownPips: Number(maxDd.toFixed(1)),
      equityCurve,
    };
  }

  private attachSubscriptions() {
    if (typeof window === 'undefined') return;
    journalService.onQuoteTick(() => {
      this.scheduleEvaluate();
    });
    journalService.subscribeState(() => {
      this.scheduleEvaluate();
    });
  }

  private scheduleEvaluate() {
    if (typeof window === 'undefined') return;
    if (this.tickThrottleTimer !== null) return;
    this.tickThrottleTimer = window.setTimeout(() => {
      this.tickThrottleTimer = null;
      void this.evaluateTick();
    }, 350);
  }

  private async evaluateTick(): Promise<void> {
    const session = journalService.getSession();
    if (!session || session.isInvestor) return;

    const openTrades = journalService.getLatestOpenTrades();
    const pendingOrders = journalService.getLatestPendingOrders();
    const sgOpen = this.getMatchingOpenTrades(openTrades, session.accountNumber, session.platform);
    const sgPending = this.getMatchingPendingOrders(
      pendingOrders,
      session.accountNumber,
      session.platform
    );

    const hasActiveCycle = sgOpen.length > 0 || sgPending.length > 0;
    if (this.hadActiveCycleLastTick && !hasActiveCycle) {
      this.lastCycleClosedAtMs = Date.now();
      this.peakPriceByTicket.clear();
    }
    this.hadActiveCycleLastTick = hasActiveCycle;

    this.lastAutoTickAtMs = Date.now();

    // 1. Always manage active Stop Grid open positions (Breakeven & One-Way Trailing Stop)
    // and OCO opposite cancellation whenever the strategy is enabled OR has active open positions
    if (hasActiveCycle && (this.config.enabled || sgOpen.length > 0)) {
      await this.manageActiveCycle(sgOpen, sgPending);
      return;
    }

    // 2. Auto-deploy pending stop grid ONLY when both master bot & strategy are ON
    const masterEnabled = mtAutoTradeService.getSnapshot().config.enabled;
    if (!masterEnabled || !this.config.enabled) return;
    if (this.isDeploying) return;

    // Cooldown guard after previous cycle closed
    if (this.lastCycleClosedAtMs > 0) {
      const elapsedSec = (Date.now() - this.lastCycleClosedAtMs) / 1000;
      if (elapsedSec < this.config.cooldownSeconds) return;
      if (!this.config.autoRestartAfterClose) return;
    } else if (!this.config.autoRestartAfterClose && this.logs.some((l) => l.status === 'ordered')) {
      return;
    }

    await this.deployGridInternal(false);
  }

  private async manageActiveCycle(
    sgOpen: JournalTrade[],
    sgPending: JournalPendingOrder[]
  ): Promise<void> {
    if (this.isManaging) return;
    this.isManaging = true;
    try {
      // 0. News Protection: cancel unfilled pending stop orders during active news window
      if (this.config.newsFilterEnabled && sgPending.length > 0) {
        const events = await this.resolveInstitutionalEventsForGuard();
        if (events.length > 0) {
          const rules = buildStopGridGuardRules(this.config);
          for (const p of sgPending) {
            const symCode = resolveCanonicalSymbolCode(p.symbol) || p.symbol.toUpperCase();
            const newsCheck = evaluateInstitutionalNewsFilter({
              symbolCode: symCode,
              economicEvents: events,
              rules,
            });
            if (newsCheck.blocked) {
              try {
                await journalService.closeOrder({ ticket: p.ticket, isPending: true });
                this.lastActionNote = newsCheck.reason || '[Filter Institusi] Pending grid dibatalkan saat rilis berita.';
              } catch {
                // retry on next tick
              }
            }
          }
        }
      }

      // A. OCO Cancel Opposite Pending Orders in Straddle Mode
      if (this.config.cancelOppositeOnFill && sgOpen.length > 0 && sgPending.length > 0) {
        const hasBuyOpen = sgOpen.some((t) => String(t.type || '').toUpperCase().includes('BUY'));
        const hasSellOpen = sgOpen.some((t) => String(t.type || '').toUpperCase().includes('SELL'));
        const toCancel = sgPending.filter(
          (p) => (hasBuyOpen && p.side === 'SELL') || (hasSellOpen && p.side === 'BUY')
        );
        for (const p of toCancel) {
          try {
            await journalService.closeOrder({ ticket: p.ticket, isPending: true });
          } catch {
            // retry on next tick
          }
        }
      }

      // B. One-Way Dynamic Trailing Stop & Breakeven Ratchet (matches video SL sweep behavior)
      if ((!this.config.trailingEnabled && !this.config.breakevenEnabled) || sgOpen.length === 0) {
        return;
      }

      const nowMs = Date.now();
      for (const trade of sgOpen) {
        const ticketKey = String(trade.ticket || '').trim();
        if (!ticketKey || ticketKey.startsWith('opt_')) continue;

        const symbolCode = resolveCanonicalSymbolCode(trade.symbol) || trade.symbol.toUpperCase();
        const quote = getLiveQuoteForBrokerSymbol(trade.symbol, symbolCode);
        if (!quote) continue;

        const isSell = String(trade.type || '').toUpperCase().includes('SELL');
        const openPx = Number(trade.openPrice || 0);
        if (openPx <= 0) continue;

        const foundSym = findAnySymbol(symbolCode);
        const pipSize = getPipMultiplier(
          symbolCode,
          quote.digits,
          foundSym?.pipSize,
          foundSym?.category,
          openPx
        );
        if (!Number.isFinite(pipSize) || pipSize <= 0) continue;

        const refPrice = isSell ? quote.ask : quote.bid;
        const prevPeak = this.peakPriceByTicket.get(ticketKey) ?? refPrice;
        const peakPrice = isSell ? Math.min(prevPeak, refPrice) : Math.max(prevPeak, refPrice);
        this.peakPriceByTicket.set(ticketKey, peakPrice);

        const profitPips = (isSell ? openPx - peakPrice : peakPrice - openPx) / pipSize;
        const currentSl = Number(trade.stopLoss || 0);
        let candidateSl: number | null = null;

        // Breakeven lock
        if (this.config.breakevenEnabled && profitPips >= this.config.breakevenTriggerPips) {
          const beSl = isSell
            ? openPx - this.config.breakevenLockPips * pipSize
            : openPx + this.config.breakevenLockPips * pipSize;
          candidateSl = beSl;
        }

        // Dynamic trailing ratchet behind peak price
        if (this.config.trailingEnabled && profitPips >= this.config.trailingStartPips) {
          const trailSl = isSell
            ? peakPrice + this.config.trailingDistancePips * pipSize
            : peakPrice - this.config.trailingDistancePips * pipSize;
          if (candidateSl === null) {
            candidateSl = trailSl;
          } else {
            candidateSl = isSell ? Math.min(candidateSl, trailSl) : Math.max(candidateSl, trailSl);
          }
        }

        if (candidateSl === null) continue;
        const roundedSl = roundPrice(candidateSl, quote.digits);
        if (roundedSl <= 0) continue;

        // Safety: keep SL strictly behind current market price
        const minSafeGap = 2 * pipSize;
        if (!isSell && roundedSl >= quote.bid - minSafeGap) continue;
        if (isSell && roundedSl <= quote.ask + minSafeGap) continue;

        // Strict ONE-WAY ratchet: never loosen SL!
        const minStep = this.config.trailingStepPips * pipSize;
        if (currentSl > 0) {
          if (!isSell && roundedSl <= currentSl + minStep) continue;
          if (isSell && roundedSl >= currentSl - minStep) continue;
        }

        // Per-ticket modify cooldown (avoid broker spam)
        const prevMod = this.modifyCooldownByTicket.get(ticketKey);
        if (prevMod && nowMs - prevMod.atMs < 1200 && Math.abs(prevMod.sl - roundedSl) < minStep) {
          continue;
        }

        this.modifyCooldownByTicket.set(ticketKey, { sl: roundedSl, atMs: nowMs });
        try {
          await journalService.modifyOrder({
            ticket: trade.ticket,
            symbol: trade.symbol,
            stopLoss: roundedSl,
            takeProfit: trade.takeProfit && trade.takeProfit > 0 ? trade.takeProfit : null,
          });
        } catch {
          // ignore transient broker reject
        }
      }
    } finally {
      this.isManaging = false;
    }
  }

  public async deployGridNow(): Promise<{ ok: boolean; placed: number; message: string }> {
    return this.deployGridInternal(true);
  }

  private async deployGridInternal(
    isManual: boolean
  ): Promise<{ ok: boolean; placed: number; message: string }> {
    if (this.isDeploying) {
      return { ok: false, placed: 0, message: 'Pemasangan grid sedang berlangsung.' };
    }
    const session = journalService.getSession();
    if (!session) {
      const msg = 'Akun MetaTrader belum terhubung.';
      if (isManual) this.lastActionNote = msg;
      this.emit();
      return { ok: false, placed: 0, message: msg };
    }
    if (session.isInvestor) {
      const msg = 'Gunakan Trading Password (bukan Investor) untuk memasang order.';
      if (isManual) this.lastActionNote = msg;
      this.emit();
      return { ok: false, placed: 0, message: msg };
    }

    const brokerSymbols = journalService.getBrokerSymbols();
    const resolved = resolveBrokerSymbolForStopGrid(this.config.symbolId, brokerSymbols);
    if (!resolved) {
      const msg = 'Simbol pair tidak valid untuk akun MetaTrader ini.';
      if (isManual) this.lastActionNote = msg;
      this.emit();
      return { ok: false, placed: 0, message: msg };
    }

    const quote = getLiveQuoteForBrokerSymbol(resolved.brokerSymbol, resolved.symbolCode);
    if (!quote) {
      const msg = `Harga live ${resolved.brokerSymbol} belum tersedia dari broker.`;
      if (isManual) this.lastActionNote = msg;
      this.emit();
      return { ok: false, placed: 0, message: msg };
    }

    const rules = buildStopGridGuardRules(this.config);
    const spreadBaseline = getInstitutionalSpreadBaseline(resolved.symbolCode);
    const activeMaxSpreadPips =
      this.config.maxSpreadPips !== null && this.config.maxSpreadPips > 0
        ? this.config.maxSpreadPips
        : spreadBaseline.autoMaxPips;

    if (this.config.spreadFilterEnabled && quote.spreadPips > activeMaxSpreadPips) {
      const msg = `[Filter Institusi] Spread lebar ${quote.spreadPips.toFixed(1)}p melebihi ${
        this.config.maxSpreadPips !== null ? 'batas' : 'batas auto'
      } ${activeMaxSpreadPips.toFixed(1)}p.`;
      this.lastActionNote = msg;
      this.emit();
      return { ok: false, placed: 0, message: msg };
    }

    // Full Institutional Protection Guards (News, HMR, Spread, Sideways) on auto-deploy
    if (
      !isManual &&
      (this.config.newsFilterEnabled ||
        this.config.hmrFilterEnabled ||
        this.config.spreadFilterEnabled ||
        this.config.sidewaysFilterEnabled)
    ) {
      const economicEvents =
        this.config.newsFilterEnabled || this.config.hmrFilterEnabled
          ? await this.resolveInstitutionalEventsForGuard()
          : [];
      const guardCandles = this.config.sidewaysFilterEnabled
        ? await this.resolveSidewaysCandlesForGuard(
            resolved.symbolCode,
            resolved.brokerSymbol,
            quote.digits
          )
        : undefined;
      const summary = journalService.getLatestSummary();
      const guardResult = evaluateInstitutionalEntryGuard({
        symbolCode: resolved.symbolCode,
        brokerSymbol: resolved.brokerSymbol,
        decimals: quote.digits,
        candles: guardCandles,
        entryPrice: quote.ask,
        stopLoss: null,
        bid: quote.bid,
        ask: quote.ask,
        spreadPrice: Math.max(0, quote.ask - quote.bid),
        session,
        summary,
        openTrades: journalService.getLatestOpenTrades(),
        economicEvents,
        rules,
      });
      if (!guardResult.allowed) {
        const msg = guardResult.reason || '[Filter Institusi] Pemasangan grid ditahan sementara.';
        this.lastActionNote = msg;
        this.emit();
        return { ok: false, placed: 0, message: msg };
      }
    }

    this.isDeploying = true;
    this.emit();

    const foundDeploySym = findAnySymbol(resolved.symbolCode);
    const pipSize = getPipMultiplier(
      resolved.symbolCode,
      quote.digits,
      foundDeploySym?.pipSize,
      foundDeploySym?.category,
      quote.bid
    );
    if (!Number.isFinite(pipSize) || pipSize <= 0) {
      const msg = `Ukuran pip untuk ${resolved.symbolCode} tidak valid.`;
      this.isDeploying = false;
      this.lastActionNote = msg;
      this.emit();
      return { ok: false, placed: 0, message: msg };
    }
    const cycleTag = Math.floor(Date.now() / 1000).toString(36).toUpperCase().slice(-6);
    const sides: Array<'BUY' | 'SELL'> =
      this.config.directionMode === 'straddle'
        ? ['BUY', 'SELL']
        : this.config.directionMode === 'sell_only'
          ? ['SELL']
          : ['BUY'];

    let placedCount = 0;
    let lastErr = '';

    try {
      for (const side of sides) {
        const operation = side === 'BUY' ? 'BUY_STOP' : 'SELL_STOP';
        for (let i = 1; i <= this.config.layerCount; i++) {
          const offsetPips = this.config.startOffsetPips + (i - 1) * this.config.layerStepPips;
          const entryPrice = roundPrice(
            side === 'BUY'
              ? quote.ask + offsetPips * pipSize
              : quote.bid - offsetPips * pipSize,
            quote.digits
          );
          const stopLoss =
            this.config.initialSlPips > 0
              ? roundPrice(
                  side === 'BUY'
                    ? entryPrice - this.config.initialSlPips * pipSize
                    : entryPrice + this.config.initialSlPips * pipSize,
                  quote.digits
                )
              : null;
          const takeProfit =
            this.config.takeProfitPips > 0
              ? roundPrice(
                  side === 'BUY'
                    ? entryPrice + this.config.takeProfitPips * pipSize
                    : entryPrice - this.config.takeProfitPips * pipSize,
                  quote.digits
                )
              : null;
          const comment = buildStopGridComment(cycleTag, side, i);

          const res = await journalService.sendOrder({
            symbol: resolved.brokerSymbol,
            operation,
            volume: this.config.lotSize,
            price: entryPrice,
            marketPriceHint: side === 'BUY' ? quote.ask : quote.bid,
            stopLoss,
            takeProfit,
            comment,
          });

          if (res.success) {
            placedCount += 1;
            this.pushLog({
              id: `sg_${cycleTag}_${side}_${i}_${Date.now()}`,
              cycleId: cycleTag,
              accountNumber: session.accountNumber,
              platform: session.platform,
              symbolCode: resolved.symbolCode,
              brokerSymbol: resolved.brokerSymbol,
              side,
              orderType: operation,
              layerIndex: i,
              lots: this.config.lotSize,
              price: entryPrice,
              stopLoss,
              takeProfit,
              ticket: res.ticket,
              comment,
              status: 'ordered',
              note: `${operation.replace('_', ' ')} layer ${i} dipasang di ${entryPrice}`,
              createdAtMs: Date.now(),
            });
          } else {
            lastErr = res.error || 'Ditolak broker MetaTrader';
            this.pushLog({
              id: `sg_err_${cycleTag}_${side}_${i}_${Date.now()}`,
              cycleId: cycleTag,
              accountNumber: session.accountNumber,
              platform: session.platform,
              symbolCode: resolved.symbolCode,
              brokerSymbol: resolved.brokerSymbol,
              side,
              orderType: operation,
              layerIndex: i,
              lots: this.config.lotSize,
              price: entryPrice,
              stopLoss,
              takeProfit,
              comment,
              status: 'failed',
              note: lastErr,
              createdAtMs: Date.now(),
            });
          }
        }
      }

      const message =
        placedCount > 0
          ? `${placedCount} pending order ${resolved.brokerSymbol} berhasil dipasang.`
          : `Gagal memasang pending grid: ${lastErr || 'periksa koneksi MetaTrader.'}`;
      this.lastActionNote = message;
      return { ok: placedCount > 0, placed: placedCount, message };
    } finally {
      this.isDeploying = false;
      this.emit();
    }
  }

  public async cancelAllPending(): Promise<{ cancelled: number; message: string }> {
    const session = journalService.getSession();
    if (!session) return { cancelled: 0, message: 'MetaTrader belum terhubung.' };
    const pending = this.getMatchingPendingOrders(
      journalService.getLatestPendingOrders(),
      session.accountNumber,
      session.platform
    );
    let cancelled = 0;
    for (const p of pending) {
      try {
        const res = await journalService.closeOrder({ ticket: p.ticket, isPending: true });
        if (res.success) cancelled += 1;
      } catch {
        // continue
      }
    }
    const message =
      cancelled > 0
        ? `${cancelled} pending order grid dibatalkan.`
        : 'Tidak ada pending order grid aktif.';
    this.lastActionNote = message;
    this.emit();
    return { cancelled, message };
  }

  public async closeAllOpen(): Promise<{ closed: number; message: string }> {
    const session = journalService.getSession();
    if (!session) return { closed: 0, message: 'MetaTrader belum terhubung.' };
    const opens = this.getMatchingOpenTrades(
      journalService.getLatestOpenTrades(),
      session.accountNumber,
      session.platform
    );
    let closed = 0;
    for (const t of opens) {
      try {
        const res = await journalService.closeOrder({ ticket: t.ticket, isPending: false });
        if (res.success) closed += 1;
      } catch {
        // continue
      }
    }
    const message =
      closed > 0
        ? `${closed} posisi terbuka grid berhasil ditutup.`
        : 'Tidak ada posisi terbuka grid aktif.';
    this.lastActionNote = message;
    this.emit();
    return { closed, message };
  }
}

export const stopGridBotService = new StopGridBotService();
