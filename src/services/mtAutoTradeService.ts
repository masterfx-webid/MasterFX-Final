import {
  AutoSignalIndicatorKey,
  AutoSignalItem,
  DEFAULT_MT_AUTOTRADE_CONFIG,
  EconomicEvent,
  JournalTrade,
  MtAutoTradeConfig,
  MtAutoTradeRecord,
  SymbolInfo,
} from '../types';
import {
  buildBrokerSymbolInfo,
  findAnySymbol,
  resolveCanonicalSymbolCode,
} from '../constants/symbols';
import {
  applySignalSlTpConfig,
  computeAdaptiveBrokerSlippagePoints,
  computeOpenOrderSlTpSyncPatch,
  getPipMultiplier,
  getStrategyBotRules,
  getStrategySlTpConfig,
  isSignalMatchingUserConfig,
  isSignalQualifiedForAutoOrderWindow,
} from './autoSignalEngine';
import {
  buildBotOrderComment,
  buildManualOrderComment,
  isBotOrderComment,
  isBrokerTradeConsistentWithSignal,
  isManualOrderComment,
  isRecordScopedToSignalAndAccount,
  matchesBotOrderComment,
  parseBotOrderComment,
  parseTradeTimeSec,
  resolveBotOpenTradeOwnership,
} from './botOrderMatcher';
import { autoSignalService, AutoSignalServiceSnapshot } from './autoSignalService';
import { fetchEconomicEvents, getInitialEconomicEvents } from './economicCalendarService';
import {
  evaluateInstitutionalEntryGuard,
  evaluateInstitutionalNewsFilter,
  resolveSymbolInfoForGuard,
} from './institutionalRobotGuard';
import {
  buildBasketInputsFromReconciledPositions,
  evaluateBasketTakeProfit,
  formatBasketTargetLabel,
  formatBasketValue,
  getBasketCurrencyLabel,
} from './basketTakeProfit';
import { reconcileBrokerPositions } from './unifiedTradeReconciliation';
import { ReconciledPosition, TicketMappingRecord } from '../types';
import { getBrokerUnitInfo } from '../utils/brokerUnitMath';
import { journalService } from './journalService';
import { marketPriceService } from './marketPriceService';

const LS_MT_AUTOTRADE_CONFIG_KEY = 'mfx_mt_autotrade_config_v1';
const LS_MT_AUTOTRADE_RECORDS_KEY = 'mfx_mt_autotrade_records_v1';
const LS_SIGNAL_VIEW_SETTINGS_KEY = 'mfx_signal_view_settings_v2';
const DEFAULT_SIGNAL_SYMBOL_ID = 'bq_XAUUSD';
const MAX_STORED_RECORDS = 80;

export interface MtAutoTradeSnapshot {
  config: MtAutoTradeConfig;
  records: MtAutoTradeRecord[];
  isExecuting: boolean;
}

type MtAutoTradeListener = (snapshot: MtAutoTradeSnapshot) => void;
type MtNotificationListener = (message: string, tone: 'profit' | 'loss' | 'neutral') => void;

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

class MtAutoTradeService {
  private config: MtAutoTradeConfig = { ...DEFAULT_MT_AUTOTRADE_CONFIG };
  private recordsMap: Map<string, MtAutoTradeRecord> = new Map();
  private listeners: Set<MtAutoTradeListener> = new Set();
  private notificationListeners: Set<MtNotificationListener> = new Set();

  private scopedSymbolIds: string[] = [DEFAULT_SIGNAL_SYMBOL_ID];

  private processingSignalIds: Set<string> = new Set();
  private closingTicketKeys: Set<string> = new Set();
  private modifyingTicketKeys: Set<string> = new Set();
  private modifyAttemptCooldown: Map<
    string,
    { sl: number; tp: number; atMs: number; retryAfterMs: number }
  > = new Map();
  private adaptiveStopDistByTicket: Map<string, { dist: number; updatedAtMs: number }> = new Map();
  private latestSignalsSnapshot: AutoSignalServiceSnapshot | null = null;
  private isEvaluating = false;
  private pendingReevaluate = false;
  private pendingSlTpVerifyTimers: Map<string, number> = new Map();
  private quoteTickThrottleTimer: number | null = null;
  private lastSubscribedOpenSymbolsKey = '';
  private externalAutoExecutorGuard: (() => boolean) | null = null;
  private externalProtectionExecutorGuard: (() => boolean) | null = null;
  private externalPauseGuard: (() => boolean) | null = null;
  private externalReconciliationHintsProvider:
    | (() => { persistedPositions: ReconciledPosition[]; ticketAliases: TicketMappingRecord[] })
    | null = null;
  private executedBasketIdempotencyKeys = new Map<string, number>();
  private retryAttemptCounts: Map<string, number> = new Map();
  private guardHoldCooldown: Map<string, number> = new Map();
  private guardNoticeCooldown: Map<string, number> = new Map();
  private newsCloseCooldown: Map<string, number> = new Map();
  private oppositeCloseCooldown: Map<string, number> = new Map();
  private newsGuardIntervalTimer: number | null = null;
  private lastCalendarRefreshAtMs = 0;
  private calendarRefreshInFlight: Promise<EconomicEvent[]> | null = null;

  constructor() {
    this.loadFromStorage();
    this.loadInitialSignalScope();
    this.attachSubscriptions();
    autoSignalService.setProtectedSignalIdsProvider(() => {
      const ids = new Set<string>();
      for (const rec of this.recordsMap.values()) {
        if (rec.status === 'ordered') ids.add(rec.signalId);
      }
      return ids;
    });
  }

  private loadFromStorage() {
    if (typeof window === 'undefined') return;
    try {
      const rawCfg = localStorage.getItem(LS_MT_AUTOTRADE_CONFIG_KEY);
      if (rawCfg) {
        const parsed = JSON.parse(rawCfg) as Partial<MtAutoTradeConfig>;
        if (parsed && typeof parsed === 'object') {
          this.config = this.normalizeConfig(parsed);
        }
      }
      const rawRecs = localStorage.getItem(LS_MT_AUTOTRADE_RECORDS_KEY);
      if (rawRecs) {
        const parsedList = JSON.parse(rawRecs);
        if (Array.isArray(parsedList)) {
          let filteredLegacy = false;
          for (const item of parsedList.slice(0, MAX_STORED_RECORDS)) {
            if (item && typeof item.signalId === 'string' && item.signalId) {
              if (
                item.status === 'skipped' &&
                String(item.note || '').startsWith('[Filter Institusi]')
              ) {
                filteredLegacy = true;
                continue;
              }
              this.recordsMap.set(item.signalId, item as MtAutoTradeRecord);
            }
          }
          if (filteredLegacy) {
            this.persistRecords();
          }
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  private loadInitialSignalScope() {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(LS_SIGNAL_VIEW_SETTINGS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as {
        symbolFilters?: unknown;
      };
      if (Array.isArray(parsed?.symbolFilters)) {
        const valid = parsed.symbolFilters.filter(
          (id): id is string => typeof id === 'string' && id.trim().length > 0
        );
        if (valid.length > 0) {
          this.scopedSymbolIds = valid;
        }
      }
    } catch {
      // ignore
    }
  }

  private normalizeConfig(partial: Partial<MtAutoTradeConfig>): MtAutoTradeConfig {
    const lotRaw = Number(partial.lotSize);
    const lotSize =
      Number.isFinite(lotRaw) && lotRaw >= 0.01 && lotRaw <= 100
        ? Math.round(lotRaw * 100) / 100
        : this.config.lotSize;

    return {
      enabled: typeof partial.enabled === 'boolean' ? partial.enabled : this.config.enabled,
      armedAtSec:
        partial.armedAtSec === null ||
        (typeof partial.armedAtSec === 'number' && Number.isFinite(partial.armedAtSec))
          ? partial.armedAtSec
          : this.config.armedAtSec,
      lotSize,
      slEnabled:
        typeof partial.slEnabled === 'boolean' ? partial.slEnabled : this.config.slEnabled,
      autoCloseOnSignalEnd:
        typeof partial.autoCloseOnSignalEnd === 'boolean'
          ? partial.autoCloseOnSignalEnd
          : this.config.autoCloseOnSignalEnd,
      autoCloseOnOppositeSignal:
        typeof partial.autoCloseOnOppositeSignal === 'boolean'
          ? partial.autoCloseOnOppositeSignal
          : this.config.autoCloseOnOppositeSignal,
    };
  }

  private persistConfig() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(LS_MT_AUTOTRADE_CONFIG_KEY, JSON.stringify(this.config));
    } catch {
      // ignore
    }
  }

  private persistRecords() {
    if (typeof window === 'undefined') return;
    try {
      const list = this.getRecordsList().slice(0, MAX_STORED_RECORDS);
      localStorage.setItem(LS_MT_AUTOTRADE_RECORDS_KEY, JSON.stringify(list));
    } catch {
      // ignore
    }
  }

  private getRecordsList(): MtAutoTradeRecord[] {
    return Array.from(this.recordsMap.values()).sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  public getSnapshot(): MtAutoTradeSnapshot {
    return {
      config: { ...this.config },
      records: this.getRecordsList(),
      isExecuting: this.processingSignalIds.size > 0 || this.closingTicketKeys.size > 0,
    };
  }

  private emitSnapshot() {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // ignore
      }
    }
  }

  private emitNotification(message: string, tone: 'profit' | 'loss' | 'neutral') {
    for (const listener of this.notificationListeners) {
      try {
        listener(message, tone);
      } catch {
        // ignore
      }
    }
  }

  public subscribe(listener: MtAutoTradeListener): () => void {
    this.listeners.add(listener);
    try {
      listener(this.getSnapshot());
    } catch {
      // ignore
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onNotification(listener: MtNotificationListener): () => void {
    this.notificationListeners.add(listener);
    return () => {
      this.notificationListeners.delete(listener);
    };
  }

  public setExternalAutoExecutorGuard(guard: (() => boolean) | null) {
    this.externalAutoExecutorGuard = guard;
  }

  public setExternalProtectionExecutorGuard(guard: (() => boolean) | null) {
    this.externalProtectionExecutorGuard = guard;
  }

  public setExternalPauseGuard(guard: (() => boolean) | null) {
    this.externalPauseGuard = guard;
  }

  public setExternalReconciliationHintsProvider(
    provider:
      | (() => { persistedPositions: ReconciledPosition[]; ticketAliases: TicketMappingRecord[] })
      | null
  ) {
    this.externalReconciliationHintsProvider = provider;
  }

  private isExecutionPausedExternally(): boolean {
    return Boolean(this.externalPauseGuard?.());
  }

  private isProtectionDelegatedToExternal(): boolean {
    if (this.isExecutionPausedExternally()) return true;
    if (this.externalProtectionExecutorGuard) {
      return Boolean(this.externalProtectionExecutorGuard());
    }
    return Boolean(this.externalAutoExecutorGuard?.());
  }

  public hydrateFromVps(params: {
    autoTradeConfig?: Partial<MtAutoTradeConfig>;
    signalScope?: { symbolIds: string[] };
    records?: MtAutoTradeRecord[];
  }): boolean {
    let changed = false;

    if (params.autoTradeConfig) {
      const nextCfg = this.normalizeConfig({
        ...this.config,
        ...params.autoTradeConfig,
      });
      if (JSON.stringify(nextCfg) !== JSON.stringify(this.config)) {
        this.config = nextCfg;
        this.persistConfig();
        if (!this.config.enabled) {
          this.clearPendingAutoTimers();
          this.syncOpenTradeQuoteSubscriptions();
        }
        changed = true;
      }
    }

    if (params.signalScope && Array.isArray(params.signalScope.symbolIds)) {
      const cleanIds = Array.from(
        new Set(
          params.signalScope.symbolIds.filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0
          )
        )
      );
      const nextIds = cleanIds.length > 0 ? cleanIds : [DEFAULT_SIGNAL_SYMBOL_ID];
      if (nextIds.join(',') !== this.scopedSymbolIds.join(',')) {
        this.scopedSymbolIds = nextIds;
        changed = true;
      }
    }

    if (Array.isArray(params.records) && params.records.length > 0) {
      let recChanged = false;
      for (const item of params.records.slice(0, MAX_STORED_RECORDS)) {
        if (!item || typeof item.signalId !== 'string' || !item.signalId) continue;
        if (
          item.status === 'skipped' &&
          String(item.note || '').startsWith('[Filter Institusi]')
        ) {
          if (this.recordsMap.delete(item.signalId)) {
            recChanged = true;
          }
          continue;
        }
        const prev = this.recordsMap.get(item.signalId);
        if (
          !prev ||
          prev.status !== item.status ||
          prev.ticket !== item.ticket ||
          prev.note !== item.note ||
          prev.closedAtMs !== item.closedAtMs
        ) {
          this.recordsMap.set(item.signalId, item);
          recChanged = true;
        }
      }
      if (recChanged) {
        this.persistRecords();
        changed = true;
      }
    }

    if (changed) {
      this.emitSnapshot();
    }
    return changed;
  }

  public getSignalScope(): { symbolIds: string[] } {
    return {
      symbolIds: [...this.scopedSymbolIds],
    };
  }

  public setSignalScope(symbolIds: string[]) {
    const cleanIds = Array.isArray(symbolIds)
      ? Array.from(
          new Set(
            symbolIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
          )
        )
      : [];
    const nextIds = cleanIds.length > 0 ? cleanIds : [DEFAULT_SIGNAL_SYMBOL_ID];
    const changed = nextIds.join(',') !== this.scopedSymbolIds.join(',');
    this.scopedSymbolIds = [...nextIds];
    if (changed) {
      this.emitSnapshot();
      if (this.config.enabled) {
        void this.evaluateCycle();
      }
    }
  }

  public reconcileSignalScopeForTradingMode(
    tradingMode: 'backtest' | 'metatrader',
    availableSymbols: Array<{ id: string; code: string; brokerSymbol?: string; isBrokerLive?: boolean }>
  ) {
    if (!Array.isArray(availableSymbols) || availableSymbols.length === 0) {
      return;
    }
    const modeSymbols = availableSymbols.filter((s) =>
      tradingMode === 'metatrader'
        ? Boolean(s.isBrokerLive || s.id.startsWith('bq_broker_'))
        : !s.isBrokerLive && !s.id.startsWith('bq_broker_')
    );
    if (modeSymbols.length === 0) return;

    const validIds = new Set(modeSymbols.map((s) => s.id));
    const current = this.scopedSymbolIds;
    const next: string[] = [];
    const seen = new Set<string>();

    for (const id of current) {
      let mappedId: string | undefined;
      if (validIds.has(id)) {
        mappedId = id;
      } else {
        const stripped = id.replace(/^bq_broker_/i, '').replace(/^bq_/i, '');
        const matched = findAnySymbol(stripped, modeSymbols as any);
        if (matched && validIds.has(matched.id)) {
          mappedId = matched.id;
        }
      }
      if (mappedId && !seen.has(mappedId)) {
        seen.add(mappedId);
        next.push(mappedId);
      }
    }

    if (next.length === 0) {
      const fallback = findAnySymbol('XAUUSD', modeSymbols as any) || modeSymbols[0];
      if (fallback?.id) {
        next.push(fallback.id);
      }
    }

    if (next.length > 0 && next.join(',') !== current.join(',')) {
      this.setSignalScope(next);
    }
  }

  private clearPendingAutoTimers() {
    this.pendingReevaluate = false;
    if (this.quoteTickThrottleTimer !== null && typeof window !== 'undefined') {
      clearTimeout(this.quoteTickThrottleTimer);
      this.quoteTickThrottleTimer = null;
    }
    for (const tid of this.pendingSlTpVerifyTimers.values()) {
      clearTimeout(tid);
    }
    this.pendingSlTpVerifyTimers.clear();
  }

  public updateConfig(partial: Partial<MtAutoTradeConfig>) {
    const wasEnabled = this.config.enabled;
    const nextEnabled = typeof partial.enabled === 'boolean' ? partial.enabled : wasEnabled;
    const armedAtSec =
      nextEnabled && !wasEnabled
        ? Math.floor(Date.now() / 1000)
        : !nextEnabled
          ? null
          : this.config.armedAtSec ?? Math.floor(Date.now() / 1000);

    this.config = this.normalizeConfig({
      ...this.config,
      ...partial,
      armedAtSec,
    });
    if (!this.config.enabled) {
      this.clearPendingAutoTimers();
    }
    this.persistConfig();
    this.syncOpenTradeQuoteSubscriptions();
    this.emitSnapshot();

    if (this.config.enabled) {
      void this.evaluateCycle();
    }
  }

  public clearRecords() {
    this.recordsMap.clear();
    this.persistRecords();
    this.emitSnapshot();
  }

  public getRecordForSignal(signalId: string): MtAutoTradeRecord | undefined {
    return this.recordsMap.get(signalId);
  }

  public isTicketCurrentlyOpen(ticket?: string | number): boolean {
    if (ticket === undefined || ticket === null || ticket === '') return false;
    const target = String(ticket);
    return journalService.getLatestOpenTrades().some((t) => String(t.ticket) === target);
  }

  private syncOpenTradeQuoteSubscriptions() {
    if (typeof window === 'undefined') return;
    const session = journalService.getSession();
    if (!session || !this.config.enabled || this.isProtectionDelegatedToExternal()) {
      if (this.lastSubscribedOpenSymbolsKey !== '') {
        this.lastSubscribedOpenSymbolsKey = '';
        journalService.removeQuoteSubscription('mt_autotrade_be');
      }
      return;
    }

    const syms = new Set<string>();
    const openTrades = journalService.getLatestOpenTrades();
    const openTickets = new Set(openTrades.map((t) => String(t.ticket)));
    const manualTickets = new Set<string>();
    for (const rec of this.recordsMap.values()) {
      if (rec.ticket === undefined) continue;
      if (rec.manual === true || isManualOrderComment(rec.comment)) {
        manualTickets.add(String(rec.ticket));
        continue;
      }
      if (rec.status !== 'ordered') continue;
      if (!openTickets.has(String(rec.ticket))) continue;
      const sym = (rec.brokerSymbol || this.resolveBrokerOrderSymbol(rec.symbolCode)).trim();
      if (sym) syms.add(sym);
    }
    for (const t of openTrades) {
      if (manualTickets.has(String(t.ticket))) continue;
      const c = String(t.comment || '');
      if (isBotOrderComment(c) && t.symbol) {
        syms.add(String(t.symbol).trim());
      }
    }

    const nextList = Array.from(syms).sort();
    const nextKey = nextList.join(',');
    if (nextKey === this.lastSubscribedOpenSymbolsKey) return;
    this.lastSubscribedOpenSymbolsKey = nextKey;
    if (nextList.length === 0) {
      journalService.removeQuoteSubscription('mt_autotrade_be');
    } else {
      journalService.setQuoteSubscription('mt_autotrade_be', nextList);
    }
  }

  private hasActiveTrackedOpenOrders(): boolean {
    const session = journalService.getSession();
    const activeAcc = String(session?.accountNumber || '').trim();
    const activePlat = session?.platform;
    const manualTickets = new Set<string>();
    for (const rec of this.recordsMap.values()) {
      if (rec.ticket !== undefined && (rec.manual === true || isManualOrderComment(rec.comment))) {
        manualTickets.add(String(rec.ticket));
        continue;
      }
      if (
        rec.status === 'ordered' &&
        rec.ticket !== undefined &&
        activeAcc &&
        String(rec.accountNumber || '').trim() === activeAcc &&
        (!rec.platform || !activePlat || rec.platform === activePlat)
      ) {
        return true;
      }
    }
    return journalService
      .getLatestOpenTrades()
      .some((t) => !manualTickets.has(String(t.ticket)) && isBotOrderComment(t.comment));
  }

  private hasActiveGuardHoldSignals(): boolean {
    const session = journalService.getSession();
    const activeAcc = String(session?.accountNumber || '').trim();
    if (!activeAcc) return false;
    const prefix = `${activeAcc}::`;
    const nowMs = Date.now();
    for (const [key, heldAtMs] of this.guardHoldCooldown.entries()) {
      if (!key.startsWith(prefix)) continue;
      if (nowMs - heldAtMs < 6 * 3600_000) {
        return true;
      }
      this.guardHoldCooldown.delete(key);
    }
    return false;
  }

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

  private scheduleLiveTickEvaluation() {
    if (typeof window === 'undefined') return;
    if (!this.config.enabled) return;
    if (this.quoteTickThrottleTimer !== null) return;
    this.quoteTickThrottleTimer = window.setTimeout(() => {
      this.quoteTickThrottleTimer = null;
      if (!this.config.enabled) return;
      void this.evaluateCycle();
    }, 300);
  }

  private attachSubscriptions() {
    this.latestSignalsSnapshot = autoSignalService.getSnapshot();
    autoSignalService.subscribe((snap) => {
      this.latestSignalsSnapshot = snap;
      if (this.config.enabled) {
        void this.evaluateCycle();
      }
    });

    journalService.subscribeState(() => {
      this.reconcileClosedOpenTradesFromBroker();
      this.syncOpenTradeQuoteSubscriptions();
      if (this.config.enabled) {
        void this.evaluateCycle();
      } else {
        this.emitSnapshot();
      }
    });

    journalService.onLiveStream(() => {
      this.reconcileClosedOpenTradesFromBroker();
      this.syncOpenTradeQuoteSubscriptions();
      if (this.config.enabled) {
        void this.evaluateCycle();
      }
    });

    journalService.onQuoteTick(() => {
      if (
        this.config.enabled &&
        (this.hasActiveTrackedOpenOrders() || this.hasActiveGuardHoldSignals())
      ) {
        this.scheduleLiveTickEvaluation();
      }
    });

    marketPriceService.subscribe(() => {
      if (
        this.config.enabled &&
        (this.hasActiveTrackedOpenOrders() || this.hasActiveGuardHoldSignals())
      ) {
        this.scheduleLiveTickEvaluation();
      }
    });

    if (typeof window !== 'undefined' && this.newsGuardIntervalTimer === null) {
      this.newsGuardIntervalTimer = window.setInterval(() => {
        if (
          this.config.enabled &&
          !this.isProtectionDelegatedToExternal() &&
          (this.hasActiveTrackedOpenOrders() || this.hasActiveGuardHoldSignals())
        ) {
          void this.evaluateCycle();
        }
      }, 15_000);
    }
  }

  private reconcileClosedOpenTradesFromBroker() {
    const session = journalService.getSession();
    if (!session || !journalService.hasVerifiedOpenTrades(session.accountNumber)) {
      return;
    }
    const openTrades = journalService.getLatestOpenTrades();
    const openTicketSet = new Set<string>();
    for (const t of openTrades) {
      if (t.ticket !== undefined && t.ticket !== null) openTicketSet.add(String(t.ticket));
      if (t.positionTicket !== undefined && t.positionTicket !== null) {
        openTicketSet.add(String(t.positionTicket));
      }
      if (t.orderTicket !== undefined && t.orderTicket !== null) {
        openTicketSet.add(String(t.orderTicket));
      }
    }
    const hints = this.externalReconciliationHintsProvider?.();
    for (const alias of hints?.ticketAliases || []) {
      if (openTicketSet.has(String(alias.positionTicket))) {
        if (alias.orderTicket) openTicketSet.add(String(alias.orderTicket));
        if (alias.dealTicket) openTicketSet.add(String(alias.dealTicket));
      }
    }

    let changed = false;
    const activeAcc = String(session.accountNumber || '').trim();
    const activePlat = session.platform;
    for (const [sigId, rec] of this.recordsMap.entries()) {
      if (
        rec.status === 'ordered' &&
        rec.ticket !== undefined &&
        String(rec.accountNumber || '').trim() === activeAcc &&
        (!rec.platform || rec.platform === activePlat)
      ) {
        const recKeys = [rec.ticket, rec.positionTicket, rec.orderTicket]
          .filter((v) => v !== undefined && v !== null && String(v).trim() !== '')
          .map((v) => String(v));
        // Grace period 8s right after order creation to avoid premature closed marking before broker live poll settles
        if (!recKeys.some((k) => openTicketSet.has(k)) && Date.now() - rec.createdAtMs > 8000) {
          const closedAtMs = Date.now();
          this.recordsMap.set(sigId, {
            ...rec,
            status: 'closed',
            closedAtMs,
            note: 'Posisi sudah tertutup di MetaTrader',
          });
          changed = true;
          if (rec.signalId && rec.manual !== true && !isManualOrderComment(rec.comment)) {
            const sig = autoSignalService.getSnapshot().signals.find((s) => s.id === rec.signalId);
            if (sig && !sig.isClosed) {
              const liveQuote =
                marketPriceService.getVerifiedLiveQuote(sig.symbolId)?.price ??
                marketPriceService.getVerifiedLiveQuote(sig.symbolCode)?.price ??
                marketPriceService.getVerifiedLiveQuote(rec.brokerSymbol || '')?.price ??
                null;
              autoSignalService.closeSignalByExternalEvent(rec.signalId, {
                closedReason: sig.beTriggered ? 'be' : 'broker_close',
                closedAtSec: Math.floor(closedAtMs / 1000),
                closedPrice: liveQuote && liveQuote > 0 ? liveQuote : undefined,
              });
            }
          }
        }
      }
    }
    if (changed) {
      this.persistRecords();
    }
  }

  public resolveBrokerOrderSymbol(signalSymbolCode: string): string {
    const rawList = journalService.getBrokerSymbols();
    const cleanCode = (signalSymbolCode || '').trim();
    if (!rawList || rawList.length === 0) return cleanCode;

    const brokerInfos = rawList.map((item) => buildBrokerSymbolInfo(item));
    const tradableInfos = brokerInfos.filter((info) => {
      const raw = rawList.find((r) => r.symbol === info.brokerSymbol);
      return !raw || raw.tradeAllowed !== false;
    });

    const matchedTradable = findAnySymbol(cleanCode, tradableInfos);
    if (matchedTradable?.brokerSymbol) return matchedTradable.brokerSymbol;

    const matchedAny = findAnySymbol(cleanCode, brokerInfos);
    if (matchedAny?.brokerSymbol) return matchedAny.brokerSymbol;

    return cleanCode;
  }

  private getBrokerSymbolMeta(brokerSym: string, fallbackCode?: string) {
    const rawList = journalService.getBrokerSymbols();
    if (!rawList || rawList.length === 0) return null;
    const targetLow = String(brokerSym || '').trim().toLowerCase();
    const exact = rawList.find((r) => r.symbol && r.symbol.toLowerCase() === targetLow);
    if (exact) return exact;
    if (fallbackCode) {
      const fbLow = fallbackCode.trim().toLowerCase();
      return rawList.find((r) => r.symbol && r.symbol.toLowerCase() === fbLow) || null;
    }
    return null;
  }

  private matchesUserSignalScope(
    sig: AutoSignalItem,
    indConfig: AutoSignalServiceSnapshot['indicatorConfig']
  ): boolean {
    return isSignalMatchingUserConfig(sig, this.getSignalScope(), indConfig);
  }

  private isSignalQualifiedForAutoOrder(
    sig: AutoSignalItem,
    armedAtSec: number,
    nowSec: number,
    indConfig: AutoSignalServiceSnapshot['indicatorConfig']
  ): boolean {
    if (!isSignalQualifiedForAutoOrderWindow(sig, armedAtSec, nowSec)) {
      return false;
    }
    return this.matchesUserSignalScope(sig, indConfig);
  }

  private getTargetTpForSignal(sig: AutoSignalItem): number {
    if (sig.tp3Enabled !== false && sig.tp3Price > 0) {
      return roundPriceDecimals(sig.tp3Price, sig.decimals);
    }
    if (sig.tp2Enabled !== false && sig.tp2Price > 0) {
      return roundPriceDecimals(sig.tp2Price, sig.decimals);
    }
    if (sig.tp1Enabled !== false && sig.tp1Price > 0) {
      return roundPriceDecimals(sig.tp1Price, sig.decimals);
    }
    return 0;
  }

  private getTargetSlForSignal(
    sig: AutoSignalItem,
    botSlEnabled: boolean = this.config.slEnabled
  ): number {
    if (!botSlEnabled || sig.slEnabled === false || sig.slPrice <= 0) {
      return 0;
    }
    return roundPriceDecimals(sig.slPrice, sig.decimals);
  }

  private resolveCurrentLivePrice(sig: AutoSignalItem, brokerSym: string): number {
    const quotes = journalService.getLiveQuotes();
    const brokerQuote = quotes[brokerSym] || quotes[sig.symbolCode];
    if (brokerQuote) {
      const px = sig.side === 'BUY' ? brokerQuote.ask || brokerQuote.bid : brokerQuote.bid || brokerQuote.ask;
      if (Number.isFinite(px) && px > 0) return px;
    }
    const feedQuote = marketPriceService.getVerifiedLiveQuote(sig.symbolCode)?.price;
    if (typeof feedQuote === 'number' && Number.isFinite(feedQuote) && feedQuote > 0) {
      return feedQuote;
    }
    // Never fall back to historical sig.entryPrice when live feed is missing or stale
    return 0;
  }

  private resolveClosingMarketQuote(
    sig: AutoSignalItem,
    brokerSym: string,
    openTrade?: JournalTrade
  ): {
    livePx: number;
    bidPrice: number;
    askPrice: number;
    spread: number;
  } {
    const quotes = journalService.getLiveQuotes();
    const brokerQuote = quotes[brokerSym] || quotes[sig.symbolCode];
    const bidPrice =
      brokerQuote && Number.isFinite(brokerQuote.bid) && brokerQuote.bid > 0 ? brokerQuote.bid : 0;
    const askPrice =
      brokerQuote && Number.isFinite(brokerQuote.ask) && brokerQuote.ask > 0 ? brokerQuote.ask : 0;
    const spread = bidPrice > 0 && askPrice > bidPrice ? askPrice - bidPrice : 0;
    const feedQuote = marketPriceService.getVerifiedLiveQuote(sig.symbolCode)?.price;
    const tradeClosePx =
      openTrade?.closePrice && Number.isFinite(openTrade.closePrice) && openTrade.closePrice > 0
        ? openTrade.closePrice
        : 0;
    const livePx =
      (sig.side === 'BUY' ? bidPrice || askPrice : askPrice || bidPrice) ||
      (typeof feedQuote === 'number' && Number.isFinite(feedQuote) && feedQuote > 0 ? feedQuote : 0) ||
      tradeClosePx;
    return {
      livePx,
      bidPrice,
      askPrice,
      spread,
    };
  }

  private shouldSignalAutoClose(sig: AutoSignalItem): boolean {
    return Boolean(sig.isClosed && sig.closedReason !== 'opposite_signal');
  }

  private findOpenBrokerTradesForSymbol(symbolCode: string): JournalTrade[] {
    const targetCanon = resolveCanonicalSymbolCode(symbolCode);
    return journalService.getLatestOpenTrades().filter((t) => {
      const tradeCanon = resolveCanonicalSymbolCode(t.symbol);
      return tradeCanon === targetCanon;
    });
  }

  private recordOutcome(record: MtAutoTradeRecord) {
    const activeSession = journalService.getSession();
    const enriched: MtAutoTradeRecord = {
      ...record,
      accountNumber: record.accountNumber || activeSession?.accountNumber,
      platform: record.platform || activeSession?.platform,
    };
    this.recordsMap.set(enriched.signalId, enriched);
    // Keep map bounded cleanly
    if (this.recordsMap.size > MAX_STORED_RECORDS) {
      const sorted = this.getRecordsList();
      this.recordsMap.clear();
      for (const item of sorted.slice(0, MAX_STORED_RECORDS)) {
        this.recordsMap.set(item.signalId, item);
      }
    }
    this.persistRecords();
    this.emitSnapshot();
  }

  private schedulePostFillSlTpVerify(
    signalId: string,
    ticket: string | number,
    brokerSym: string,
    expectedSl: number,
    expectedTp: number
  ) {
    if (expectedSl <= 0 && expectedTp <= 0) return;
    if (typeof window === 'undefined') return;
    const key = String(ticket);
    const existingTimer = this.pendingSlTpVerifyTimers.get(key);
    if (existingTimer) clearTimeout(existingTimer);

    const tid = window.setTimeout(async () => {
      this.pendingSlTpVerifyTimers.delete(key);
      if (!this.config.enabled) return;
      const openTrade = journalService
        .getLatestOpenTrades()
        .find((t) => String(t.ticket) === key);
      if (!openTrade) return;
      const missingSl = expectedSl > 0 && (!openTrade.stopLoss || openTrade.stopLoss <= 0);
      const missingTp = expectedTp > 0 && (!openTrade.takeProfit || openTrade.takeProfit <= 0);
      if (!missingSl && !missingTp) return;

      const modRes = await journalService.modifyOrder({
        ticket,
        symbol: brokerSym,
        stopLoss: expectedSl > 0 ? expectedSl : openTrade.stopLoss || 0,
        takeProfit: expectedTp > 0 ? expectedTp : openTrade.takeProfit || 0,
      });
      if (modRes.success) {
        const rec = this.recordsMap.get(signalId);
        if (rec) {
          this.recordOutcome({
            ...rec,
            stopLoss: expectedSl > 0 ? expectedSl : rec.stopLoss,
            takeProfit: expectedTp > 0 ? expectedTp : rec.takeProfit,
          });
        }
      }
    }, 1600);

    this.pendingSlTpVerifyTimers.set(key, tid);
  }

  private async closeTicketSafely(
    ticket: string | number,
    reasonNote: string,
    closeMeta?: {
      closedReason?: NonNullable<AutoSignalItem['closedReason']>;
      signalId?: string;
      closedPrice?: number;
      closedBySignalId?: string;
    }
  ): Promise<boolean> {
    const ticketKey = String(ticket);
    if (this.closingTicketKeys.has(ticketKey)) return false;
    this.closingTicketKeys.add(ticketKey);
    this.emitSnapshot();

    try {
      const openTradeBeforeClose = journalService
        .getLatestOpenTrades()
        .find((t) => String(t.ticket) === ticketKey);
      const res = await journalService.closeOrder({ ticket });
      if (res.success) {
        const closedAtMs = Date.now();
        let matchedRec: MtAutoTradeRecord | undefined;
        for (const [, rec] of this.recordsMap.entries()) {
          if (String(rec.ticket) === ticketKey && rec.status === 'ordered') {
            matchedRec = rec;
            this.recordOutcome({
              ...rec,
              status: 'closed',
              closedAtMs,
              note: reasonNote,
            });
          }
        }
        const isManualOrder =
          matchedRec?.manual === true ||
          isManualOrderComment(matchedRec?.comment) ||
          isManualOrderComment(openTradeBeforeClose?.comment);
        const targetSignalId = closeMeta?.signalId || matchedRec?.signalId;
        if (!isManualOrder && targetSignalId && closeMeta?.closedReason) {
          const targetSig = autoSignalService.getSnapshot().signals.find((s) => s.id === targetSignalId);
          const liveFallbackPx = targetSig
            ? (marketPriceService.getVerifiedLiveQuote(targetSig.symbolId)?.price ??
               marketPriceService.getVerifiedLiveQuote(targetSig.symbolCode)?.price ??
               undefined)
            : undefined;
          const exitPxCandidate =
            closeMeta.closedPrice ??
            (typeof (res as { closePrice?: number }).closePrice === 'number'
              ? (res as { closePrice?: number }).closePrice
              : typeof (res as { price?: number }).price === 'number'
                ? (res as { price?: number }).price
                : undefined) ??
            openTradeBeforeClose?.closePrice ??
            liveFallbackPx;
          const resolvedPx =
            typeof exitPxCandidate === 'number' && Number.isFinite(exitPxCandidate) && exitPxCandidate > 0
              ? exitPxCandidate
              : undefined;
          autoSignalService.closeSignalByExternalEvent(targetSignalId, {
            closedReason: closeMeta.closedReason,
            closedAtSec: Math.floor(closedAtMs / 1000),
            closedPrice: resolvedPx,
            closedBySignalId: closeMeta.closedBySignalId,
          });
        }
        return true;
      }
      return false;
    } finally {
      this.closingTicketKeys.delete(ticketKey);
      this.emitSnapshot();
    }
  }

  public async executeSignalOrder(
    sig: AutoSignalItem,
    isManual = false
  ): Promise<{ success: boolean; error?: string; ticket?: string | number }> {
    if (this.processingSignalIds.has(sig.id)) {
      return { success: false, error: 'Order sinyal sedang diproses.' };
    }

    const session = journalService.getSession();
    const summary = journalService.getLatestSummary();
    if (!session) {
      return { success: false, error: 'Hubungkan akun MetaTrader terlebih dahulu.' };
    }
    const isConfirmedInvestor = session.tradingAccessVerified
      ? session.isInvestor === true
      : (session.isInvestor ?? summary?.isInvestor) === true;
    if (isConfirmedInvestor) {
      return {
        success: false,
        error: 'Akun MetaTrader memakai Password Investor (Read-Only). Hubungkan dengan Trading Password.',
      };
    }

    const currentSnap = autoSignalService.getSnapshot();
    if (!isManual) {
      const liveSig = currentSnap.signals.find((item) => item.id === sig.id);
      const nowSec = Math.floor(Date.now() / 1000);
      const armedAtSec = this.config.armedAtSec ?? nowSec;
      if (
        !liveSig ||
        !this.isSignalQualifiedForAutoOrder(
          liveSig,
          armedAtSec,
          nowSec,
          currentSnap.indicatorConfig
        )
      ) {
        return {
          success: false,
          error: 'Sinyal tidak lagi aktif/terkonfirmasi untuk auto-order.',
        };
      }
      sig = liveSig;
    }
    const stratSlTp = getStrategySlTpConfig(
      currentSnap.indicatorConfig,
      sig.primaryIndicator,
      currentSnap.slTpConfig,
      sig.symbolCode
    );
    const stratBotRules = getStrategyBotRules(
      currentSnap.indicatorConfig,
      sig.primaryIndicator,
      this.config
    );
    sig = applySignalSlTpConfig(sig, stratSlTp);

    this.processingSignalIds.add(sig.id);
    this.emitSnapshot();

    try {
      if (journalService.getBrokerSymbols().length === 0) {
        await Promise.race([
          journalService.fetchBrokerSymbols(false).catch(() => []),
          new Promise((resolve) => setTimeout(resolve, 2500)),
        ]);
      }
      const brokerSym = this.resolveBrokerOrderSymbol(sig.symbolCode);
      const brokerMeta = this.getBrokerSymbolMeta(brokerSym, sig.symbolCode);
      const brokerDecimals =
        typeof brokerMeta?.digits === 'number' && Number.isFinite(brokerMeta.digits) && brokerMeta.digits >= 0 && brokerMeta.digits <= 8
          ? Math.round(brokerMeta.digits)
          : sig.decimals;
      const brokerPipSize =
        typeof brokerMeta?.pipSize === 'number' && Number.isFinite(brokerMeta.pipSize) && brokerMeta.pipSize > 0
          ? brokerMeta.pipSize
          : sig.pipSize;
      if (brokerDecimals !== sig.decimals || brokerPipSize !== sig.pipSize) {
        sig = { ...sig, decimals: brokerDecimals, pipSize: brokerPipSize };
      }
      const adaptiveSlippage = computeAdaptiveBrokerSlippagePoints(brokerMeta, brokerSym);

      let livePx = this.resolveCurrentLivePrice(sig, brokerSym);
      const existingQuotes = journalService.getLiveQuotes();
      const existingBrokerQuote = existingQuotes[brokerSym] || existingQuotes[sig.symbolCode];
      const missingBidAsk =
        !existingBrokerQuote ||
        !Number.isFinite(existingBrokerQuote.bid) ||
        existingBrokerQuote.bid <= 0 ||
        !Number.isFinite(existingBrokerQuote.ask) ||
        existingBrokerQuote.ask <= 0;
      if ((livePx <= 0 || (missingBidAsk && stratBotRules.spreadFilterEnabled)) && !isManual) {
        await Promise.race([
          journalService.fetchQuotes([brokerSym, sig.symbolCode]).catch(() => []),
          new Promise((resolve) => setTimeout(resolve, 2500)),
        ]);
        livePx = this.resolveCurrentLivePrice(sig, brokerSym);
      }
      const pipUnit = getPipMultiplier(
        sig.symbolCode,
        sig.decimals,
        sig.pipSize,
        undefined,
        livePx > 0 ? livePx : sig.entryPrice
      );
      const dir = sig.side === 'BUY' ? 1 : -1;
      const minPrice = Math.pow(10, -Math.max(0, Math.min(8, Math.round(sig.decimals || 2))));
      const baseSl = this.getTargetSlForSignal(sig, stratBotRules.slEnabled);
      let stopLoss =
        baseSl > 0 && livePx > 0 && sig.customSlPips && sig.customSlPips > 0
          ? roundPriceDecimals(Math.max(minPrice, livePx - dir * sig.customSlPips * pipUnit), sig.decimals)
          : baseSl;
      const baseTp = this.getTargetTpForSignal(sig);
      const activeCustomTpPips =
        sig.tp3Enabled !== false && sig.tp3Price > 0
          ? sig.customTp3Pips
          : sig.tp2Enabled !== false && sig.tp2Price > 0
            ? sig.customTp2Pips
            : sig.tp1Enabled !== false && sig.tp1Price > 0
              ? sig.customTp1Pips
              : null;
      let takeProfit =
        baseTp > 0 && livePx > 0 && activeCustomTpPips && activeCustomTpPips > 0
          ? roundPriceDecimals(Math.max(minPrice, livePx + dir * activeCustomTpPips * pipUnit), sig.decimals)
          : baseTp;

      if (livePx <= 0 && !isManual) {
        const staleMsg = 'Dibatalkan: data harga live tidak tersedia / stale (tidak memakai harga historis)';
        this.recordOutcome({
          signalId: sig.id,
          accountNumber: session.accountNumber,
          platform: session.platform,
          primaryIndicator: sig.primaryIndicator,
          indicators: sig.indicators,
          symbolCode: sig.symbolCode,
          brokerSymbol: brokerSym,
          side: sig.side,
          timeframeLabel: sig.timeframeLabel,
          lots: stratBotRules.lotSize,
          entryPrice: 0,
          stopLoss: stopLoss > 0 ? stopLoss : null,
          takeProfit: takeProfit > 0 ? takeProfit : null,
          status: 'failed',
          note: staleMsg,
          createdAtMs: Date.now(),
          manual: false,
        });
        return { success: false, error: staleMsg };
      }

      // Validate stops direction relative to current market execution price
      if (livePx > 0) {
        const isBuy = sig.side === 'BUY';
        const invalidSl = stopLoss > 0 && (isBuy ? stopLoss >= livePx : stopLoss <= livePx);
        const invalidTp = takeProfit > 0 && (isBuy ? takeProfit <= livePx : takeProfit >= livePx);

        if (invalidSl || invalidTp) {
          if (!isManual) {
            const skipReason = invalidSl
              ? 'Dilewati: harga market sudah melewati SL sinyal'
              : 'Dilewati: harga market sudah melewati target TP sinyal';
            this.recordOutcome({
              signalId: sig.id,
              accountNumber: session.accountNumber,
              platform: session.platform,
              primaryIndicator: sig.primaryIndicator,
              indicators: sig.indicators,
              symbolCode: sig.symbolCode,
              brokerSymbol: brokerSym,
              side: sig.side,
              timeframeLabel: sig.timeframeLabel,
              lots: stratBotRules.lotSize,
              entryPrice: livePx,
              stopLoss: stopLoss > 0 ? stopLoss : null,
              takeProfit: takeProfit > 0 ? takeProfit : null,
              status: 'skipped',
              note: skipReason,
              createdAtMs: Date.now(),
              manual: false,
            });
            return { success: false, error: skipReason };
          }
          // For manual trigger if price has already passed TP1/SL, clear only the invalid side and warn or fail clearly
          if (invalidSl) stopLoss = 0;
          if (invalidTp) takeProfit = 0;
        }
      }

      if (!isManual && (!this.config.enabled || this.externalAutoExecutorGuard?.())) {
        return { success: false, error: 'Robot Auto-Trade dinonaktifkan sebelum order dikirim.' };
      }

      // Institutional Entry Protection (News Filter, HMR Guard, & Wide Spread / SL-Ratio Guard)
      // Must run BEFORE autoCloseOnOppositeSignal so active opposite positions are never closed during blocked windows
      if (
        !isManual &&
        (stratBotRules.newsFilterEnabled ||
          stratBotRules.hmrFilterEnabled ||
          stratBotRules.spreadFilterEnabled)
      ) {
        const freshQuotes = journalService.getLiveQuotes();
        const quote = freshQuotes[brokerSym] || freshQuotes[sig.symbolCode];
        const economicEvents =
          stratBotRules.newsFilterEnabled || stratBotRules.hmrFilterEnabled
            ? await this.resolveInstitutionalEventsForGuard()
            : [];
        const guardResult = evaluateInstitutionalEntryGuard({
          symbolCode: sig.symbolCode,
          brokerSymbol: brokerSym,
          decimals: sig.decimals,
          pipSize: sig.pipSize,
          timeframeLabel: sig.timeframeLabel,
          entryPrice: livePx,
          stopLoss: stopLoss > 0 ? stopLoss : null,
          bid: quote?.bid ?? brokerMeta?.bid,
          ask: quote?.ask ?? brokerMeta?.ask,
          spreadPrice:
            quote && quote.bid > 0 && quote.ask > quote.bid
              ? quote.ask - quote.bid
              : brokerMeta && (brokerMeta.bid ?? 0) > 0 && (brokerMeta.ask ?? 0) > (brokerMeta.bid ?? 0)
                ? (brokerMeta.ask ?? 0) - (brokerMeta.bid ?? 0)
                : undefined,
          spreadPoints: brokerMeta?.spread,
          session,
          summary,
          openTrades: journalService.getLatestOpenTrades(),
          economicEvents,
          rules: stratBotRules,
        });

        if (!guardResult.allowed) {
          const guardMsg = guardResult.reason || '[Filter Institusi] Eksekusi ditahan sementara.';
          const nowGuardMs = Date.now();
          this.guardHoldCooldown.set(`${session.accountNumber}::${sig.id}`, nowGuardMs);
          const staleRec = this.recordsMap.get(sig.id);
          if (
            staleRec &&
            staleRec.status === 'skipped' &&
            String(staleRec.note || '').startsWith('[Filter Institusi]')
          ) {
            this.recordsMap.delete(sig.id);
            this.persistRecords();
            this.emitSnapshot();
          }
          return { success: false, error: guardMsg };
        }
      }

      // Close opposite positions first when autoCloseOnOppositeSignal is active (strictly scoped to the same non-manual strategy)
      if (!isManual && stratBotRules.autoCloseOnOppositeSignal) {
        const signalsById = new Map<string, AutoSignalItem>(
          currentSnap.signals.map((item) => [item.id, item])
        );
        const allRecords = this.getRecordsList();
        const openOnSymbol = this.findOpenBrokerTradesForSymbol(sig.symbolCode);
        const targetTfLabel = String(sig.timeframeLabel || '').trim().toUpperCase();
        const oppositeTrades = openOnSymbol.filter((t) => {
          if (t.type.toUpperCase() === sig.side) return false;
          const ownership = this.resolveOpenTradeOwnership(
            t,
            allRecords,
            signalsById,
            session.accountNumber,
            session.platform
          );
          if (!ownership || ownership.indicatorKey !== sig.primaryIndicator) return false;
          const parsedComment = parseBotOrderComment(t.comment || '');
          const tradeTfLabel = String(
            ownership.signal?.timeframeLabel || parsedComment?.timeframeLabel || ''
          )
            .trim()
            .toUpperCase();
          if (targetTfLabel && tradeTfLabel && tradeTfLabel !== targetTfLabel) {
            return false;
          }
          return true;
        });
        for (const opp of oppositeTrades) {
          if (!this.config.enabled || this.externalAutoExecutorGuard?.()) {
            return { success: false, error: 'Robot Auto-Trade dinonaktifkan sebelum order dikirim.' };
          }
          const oppOwnership = this.resolveOpenTradeOwnership(
            opp,
            allRecords,
            signalsById,
            session.accountNumber,
            session.platform
          );
          const closedOk = await this.closeTicketSafely(
            opp.ticket,
            `Auto-close posisi berlawanan (${sig.side} ${sig.timeframeLabel})`,
            {
              closedReason: 'opposite_signal',
              signalId: oppOwnership?.signal?.id || oppOwnership?.record?.signalId,
              closedBySignalId: sig.id,
            }
          );
          if (closedOk) {
            this.emitNotification(
              `MT Auto-Close ${opp.type} ${opp.symbol} (#${opp.ticket}) — sinyal ${sig.side} baru`,
              'neutral'
            );
          }
        }
      }

      if (!isManual && (!this.config.enabled || this.externalAutoExecutorGuard?.())) {
        return { success: false, error: 'Robot Auto-Trade dinonaktifkan sebelum order dikirim.' };
      }

      // Hard live-broker deduplication guard for auto-orders (prevents duplicating MFX_ or MFXVPS_ trades)
      if (!isManual) {
        const sigCanon = resolveCanonicalSymbolCode(sig.symbolCode);
        const sigTf = String(sig.timeframeLabel || '').trim().toUpperCase();
        const existingOpen = journalService.getLatestOpenTrades().find((t) => {
          if (String(t.type || '').trim().toUpperCase() !== sig.side) return false;
          const tComment = String(t.comment || '').trim();
          if (
            tComment &&
            matchesBotOrderComment(tComment, sig) &&
            isBrokerTradeConsistentWithSignal(t, sig)
          ) {
            return true;
          }
          if (
            sig.primaryIndicator !== 'grid' &&
            tComment &&
            isBotOrderComment(tComment)
          ) {
            const parsed = parseBotOrderComment(tComment);
            const tradeCanon = resolveCanonicalSymbolCode(t.symbol || '');
            const sameCanon = Boolean(sigCanon && tradeCanon && sigCanon === tradeCanon);
            const sameTf = Boolean(parsed?.timeframeLabel && sigTf && parsed.timeframeLabel === sigTf);
            const sameInd = !parsed?.indicatorKey || parsed.indicatorKey === sig.primaryIndicator;
            return sameCanon && sameTf && sameInd;
          }
          return false;
        });
        if (existingOpen && existingOpen.ticket !== undefined) {
          this.recordOutcome({
            signalId: sig.id,
            accountNumber: session.accountNumber,
            platform: session.platform,
            primaryIndicator: sig.primaryIndicator,
            indicators: sig.indicators,
            comment: existingOpen.comment || buildBotOrderComment(sig, 'client'),
            symbolCode: sig.symbolCode,
            brokerSymbol: existingOpen.symbol || brokerSym,
            side: sig.side,
            timeframeLabel: sig.timeframeLabel,
            lots: Number(existingOpen.lots || stratBotRules.lotSize),
            ticket: existingOpen.ticket,
            entryPrice: existingOpen.openPrice && existingOpen.openPrice > 0 ? existingOpen.openPrice : livePx,
            stopLoss: existingOpen.stopLoss && existingOpen.stopLoss > 0 ? existingOpen.stopLoss : null,
            takeProfit: existingOpen.takeProfit && existingOpen.takeProfit > 0 ? existingOpen.takeProfit : null,
            status: 'ordered',
            note: `Disinkronkan dari posisi aktif broker (#${existingOpen.ticket}) — duplikat dicegah`,
            createdAtMs: Date.now(),
            manual: false,
          });
          return { success: true, ticket: existingOpen.ticket };
        }
      }

      const cleanComment = isManual
        ? buildManualOrderComment(sig)
        : buildBotOrderComment(sig, 'client');
      let appliedSl = stopLoss;
      let appliedTp = takeProfit;
      let needsProtectionRetry = false;
      let res = await journalService.sendOrder({
        symbol: brokerSym,
        operation: sig.side,
        volume: stratBotRules.lotSize,
        marketPriceHint: livePx > 0 ? livePx : undefined,
        slippage: adaptiveSlippage,
        stopLoss: stopLoss > 0 ? stopLoss : undefined,
        takeProfit: takeProfit > 0 ? takeProfit : undefined,
        comment: cleanComment,
      });

      // ECN Market Execution fallback: open market order first, then apply SL & TP via OrderModify with retries
      if (
        !res.success &&
        (stopLoss > 0 || takeProfit > 0) &&
        isEcnStopsRejectedError(res.error) &&
        (isManual || (this.config.enabled && !this.externalAutoExecutorGuard?.()))
      ) {
        const rawOrderRes = await journalService.sendOrder({
          symbol: brokerSym,
          operation: sig.side,
          volume: stratBotRules.lotSize,
          marketPriceHint: livePx > 0 ? livePx : undefined,
          slippage: adaptiveSlippage,
          comment: cleanComment,
        });
        if (rawOrderRes.success && rawOrderRes.ticket !== undefined) {
          res = rawOrderRes;
          const fillPx =
            rawOrderRes.price && Number(rawOrderRes.price) > 0 ? Number(rawOrderRes.price) : livePx;
          let targetSl =
            stopLoss > 0 && fillPx > 0 && sig.customSlPips && sig.customSlPips > 0
              ? roundPriceDecimals(Math.max(minPrice, fillPx - dir * sig.customSlPips * pipUnit), sig.decimals)
              : stopLoss;
          let targetTp =
            takeProfit > 0 && fillPx > 0 && activeCustomTpPips && activeCustomTpPips > 0
              ? roundPriceDecimals(Math.max(minPrice, fillPx + dir * activeCustomTpPips * pipUnit), sig.decimals)
              : takeProfit;
          const isBuySide = sig.side === 'BUY';
          const modSym = rawOrderRes.symbol || brokerSym;
          let modOk = false;
          const retryDelays = [0, 350, 750, 1200];
          for (let attempt = 0; attempt < retryDelays.length; attempt++) {
            if (retryDelays[attempt] > 0) {
              await new Promise((r) => setTimeout(r, retryDelays[attempt]));
              const qList = await journalService.fetchQuotes([modSym, sig.symbolCode]).catch(() => []);
              const q = qList.find((item) => item.symbol === modSym) || journalService.getLiveQuotes()[modSym];
              const closingPx = isBuySide ? q?.bid || fillPx : q?.ask || fillPx;
              const spread =
                q && q.bid > 0 && q.ask > q.bid ? q.ask - q.bid : pipUnit * 0.5;
              const safeDist = Math.max(spread * 1.25, pipUnit * (0.5 + attempt * 0.75));
              if (closingPx > 0) {
                if (targetSl > 0 && (isBuySide ? targetSl >= closingPx - safeDist : targetSl <= closingPx + safeDist)) {
                  targetSl = roundPriceDecimals(
                    isBuySide ? Math.max(minPrice, closingPx - safeDist) : closingPx + safeDist,
                    sig.decimals
                  );
                }
                if (targetTp > 0 && (isBuySide ? targetTp <= closingPx + safeDist : targetTp >= closingPx - safeDist)) {
                  targetTp = roundPriceDecimals(
                    isBuySide ? closingPx + safeDist : Math.max(minPrice, closingPx - safeDist),
                    sig.decimals
                  );
                }
              }
            }
            const modRes = await journalService.modifyOrder({
              ticket: rawOrderRes.ticket,
              symbol: modSym,
              stopLoss: targetSl > 0 ? targetSl : 0,
              takeProfit: targetTp > 0 ? targetTp : 0,
            });
            if (modRes.success) {
              modOk = true;
              appliedSl = targetSl;
              appliedTp = targetTp;
              break;
            }
          }
          if (!modOk) {
            appliedSl = 0;
            appliedTp = 0;
            needsProtectionRetry = true;
            this.emitNotification(
              `Peringatan: #${rawOrderRes.ticket} (${modSym}) terbuka tanpa SL/TP — mencoba pasang proteksi ulang`,
              'loss'
            );
          }
        } else if (!rawOrderRes.success) {
          res = rawOrderRes;
        }
      }

      if (!res.success) {
        const errMsg = res.error || 'Gagal mengirim order sinyal ke MetaTrader.';
        this.recordOutcome({
          signalId: sig.id,
          accountNumber: session.accountNumber,
          platform: session.platform,
          primaryIndicator: sig.primaryIndicator,
          indicators: sig.indicators,
          comment: cleanComment,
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
          manual: isManual,
        });
        this.emitNotification(`Gagal order MT ${sig.symbolCode}: ${errMsg}`, 'loss');
        return { success: false, error: errMsg };
      }

      const confirmedTicket =
        res.ticket !== undefined && !String(res.ticket).startsWith('opt_')
          ? res.ticket
          : undefined;
      const execPx = res.price && res.price > 0 ? res.price : livePx;
      const execSym = res.symbol || brokerSym;
      const slLabel = appliedSl > 0 ? `SL ${appliedSl.toFixed(sig.decimals)}` : 'SL Off';
      const tpLabel = appliedTp > 0 ? `TP ${appliedTp.toFixed(sig.decimals)}` : 'TP Off';

      this.recordOutcome({
        signalId: sig.id,
        accountNumber: session.accountNumber,
        platform: session.platform,
        primaryIndicator: sig.primaryIndicator,
        indicators: sig.indicators,
        comment: cleanComment,
        symbolCode: sig.symbolCode,
        brokerSymbol: execSym,
        side: sig.side,
        timeframeLabel: sig.timeframeLabel,
        lots: stratBotRules.lotSize,
        ticket: confirmedTicket,
        entryPrice: execPx,
        stopLoss: appliedSl > 0 ? appliedSl : null,
        takeProfit: appliedTp > 0 ? appliedTp : null,
        status: 'ordered',
        note: needsProtectionRetry
          ? `${isManual ? 'Order Manual' : 'Auto-Order'} · Menunggu pemasangan SL/TP ulang`
          : `${isManual ? 'Order Manual' : 'Auto-Order'} · ${slLabel} · ${tpLabel}`,
        createdAtMs: Date.now(),
        manual: isManual,
      });

      if (confirmedTicket !== undefined) {
        this.schedulePostFillSlTpVerify(sig.id, confirmedTicket, execSym, stopLoss, takeProfit);
      }

      this.emitNotification(
        `${isManual ? 'MT Order' : 'MT Auto-Order'} ${sig.side} ${stratBotRules.lotSize.toFixed(2)} lot ${execSym} (${slLabel}, ${tpLabel})`,
        'profit'
      );

      return { success: true, ticket: confirmedTicket };
    } finally {
      this.processingSignalIds.delete(sig.id);
      this.emitSnapshot();
    }
  }

  public async closeSignalOrderManually(signalId: string): Promise<{ success: boolean; error?: string }> {
    const rec = this.recordsMap.get(signalId);
    if (!rec || rec.ticket === undefined) {
      return { success: false, error: 'Tiket order MetaTrader tidak ditemukan.' };
    }
    if (!this.isTicketCurrentlyOpen(rec.ticket)) {
      const closedAtMs = Date.now();
      this.recordOutcome({
        ...rec,
        status: 'closed',
        closedAtMs,
        note: 'Posisi sudah tertutup di MetaTrader',
      });
      if (rec.signalId && rec.manual !== true && !isManualOrderComment(rec.comment)) {
        const sig = autoSignalService.getSnapshot().signals.find((s) => s.id === rec.signalId);
        if (sig && !sig.isClosed) {
          const liveQuote =
            marketPriceService.getVerifiedLiveQuote(sig.symbolId)?.price ??
            marketPriceService.getVerifiedLiveQuote(sig.symbolCode)?.price ??
            null;
          autoSignalService.closeSignalByExternalEvent(rec.signalId, {
            closedReason: 'broker_close',
            closedAtSec: Math.floor(closedAtMs / 1000),
            closedPrice: liveQuote && liveQuote > 0 ? liveQuote : undefined,
          });
        }
      }
      return { success: true };
    }
    const ok = await this.closeTicketSafely(rec.ticket, 'Ditutup manual dari Robot Trading', {
      closedReason: 'manual_close',
      signalId: rec.signalId,
    });
    if (ok) {
      this.emitNotification(`Order MT ${rec.symbolCode} (#${rec.ticket}) ditutup`, 'profit');
      return { success: true };
    }
    return { success: false, error: 'Gagal menutup posisi di MetaTrader.' };
  }

  private async reconcileOpenOrdersSlTp(
    snap: AutoSignalServiceSnapshot,
    signalsById: Map<string, AutoSignalItem>
  ): Promise<void> {
    const session = journalService.getSession();
    if (!session || !journalService.hasVerifiedOpenTrades(session.accountNumber)) {
      return;
    }
    const openTrades = journalService.getLatestOpenTrades();
    if (openTrades.length === 0) return;

    const openByTicket = new Map<string, JournalTrade>();
    for (const t of openTrades) {
      if (t && t.ticket !== undefined) {
        openByTicket.set(String(t.ticket), t);
      }
    }

    const handledTickets = new Set<string>();
    const syncCandidate = async (
      rec: MtAutoTradeRecord | null,
      openTrade: JournalTrade,
      sig: AutoSignalItem
    ) => {
      const ticketKey = String(openTrade.ticket);
      if (handledTickets.has(ticketKey)) return;
      handledTickets.add(ticketKey);
      if (this.modifyingTicketKeys.has(ticketKey) || this.closingTicketKeys.has(ticketKey)) return;

      const sym = openTrade.symbol || rec?.brokerSymbol || this.resolveBrokerOrderSymbol(sig.symbolCode);
      const quote = this.resolveClosingMarketQuote(sig, sym, openTrade);
      const brokerMeta = this.getBrokerSymbolMeta(sym, sig.symbolCode);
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
      const adaptive = this.adaptiveStopDistByTicket.get(ticketKey);
      const adaptiveDist =
        adaptive && Date.now() - adaptive.updatedAtMs < 5 * 60_000 ? adaptive.dist : 0;
      const minStopDistance = Math.max(quote.spread, pipUnit * 0.35, adaptiveDist);

      const stratSlTp = getStrategySlTpConfig(
        snap.indicatorConfig,
        sig.primaryIndicator,
        snap.slTpConfig,
        sig.symbolCode
      );
      const stratBotRules = getStrategyBotRules(
        snap.indicatorConfig,
        sig.primaryIndicator || rec?.primaryIndicator,
        this.config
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

      const prevAttempt = this.modifyAttemptCooldown.get(ticketKey);
      if (
        prevAttempt &&
        prevAttempt.sl === patch.nextSl &&
        prevAttempt.tp === patch.nextTp &&
        Date.now() - prevAttempt.atMs < prevAttempt.retryAfterMs
      ) {
        return;
      }

      this.modifyAttemptCooldown.set(ticketKey, {
        sl: patch.nextSl,
        tp: patch.nextTp,
        atMs: Date.now(),
        retryAfterMs: 12_000,
      });
      this.modifyingTicketKeys.add(ticketKey);

      try {
        const modRes = await journalService.modifyOrder({
          ticket: openTrade.ticket,
          symbol: sym,
          stopLoss: patch.nextSl,
          takeProfit: patch.nextTp,
        });
        if (modRes.success) {
          this.adaptiveStopDistByTicket.delete(ticketKey);
          this.modifyAttemptCooldown.set(ticketKey, {
            sl: patch.nextSl,
            tp: patch.nextTp,
            atMs: Date.now(),
            retryAfterMs: 20_000,
          });
          openTrade.stopLoss = patch.nextSl;
          openTrade.takeProfit = patch.nextTp;

          const dec = patch.syncedSignal.decimals;
          const slLabel = patch.nextSl > 0 ? `SL ${patch.nextSl.toFixed(dec)}` : 'SL Off';
          const tpLabel = patch.nextTp > 0 ? `TP ${patch.nextTp.toFixed(dec)}` : 'TP Off';
          if (rec) {
            this.recordOutcome({
              ...rec,
              ...(openTrade.openPrice && openTrade.openPrice > 0 ? { entryPrice: openTrade.openPrice } : {}),
              stopLoss: patch.nextSl > 0 ? patch.nextSl : null,
              takeProfit: patch.nextTp > 0 ? patch.nextTp : null,
              note: patch.beActivated
                ? `BE Aktif · ${slLabel} · ${tpLabel}`
                : `Sync SL/TP · ${slLabel} · ${tpLabel}`,
            });
          }
          this.emitNotification(
            patch.beActivated
              ? `Break Even (BE) aktif ${sig.symbolCode} (#${ticketKey}): ${slLabel}`
              : `SL/TP MT diperbarui ${sig.symbolCode} (#${ticketKey}): ${slLabel}, ${tpLabel}`,
            patch.beActivated ? 'profit' : 'neutral'
          );
        } else if (isEcnStopsRejectedError(modRes.error)) {
          const prevDist = adaptiveDist > 0 ? adaptiveDist : Math.max(quote.spread, pipUnit * 0.5);
          const nextDist = Math.min(pipUnit * 20, prevDist + Math.max(pipUnit * 1.5, quote.spread * 0.5));
          this.adaptiveStopDistByTicket.set(ticketKey, {
            dist: nextDist,
            updatedAtMs: Date.now(),
          });
          this.modifyAttemptCooldown.set(ticketKey, {
            sl: patch.nextSl,
            tp: patch.nextTp,
            atMs: Date.now(),
            retryAfterMs: 1200,
          });
        } else {
          const isFrozenErr = /10029|frozen|beku|ditahan/i.test(modRes.error || '');
          this.modifyAttemptCooldown.set(ticketKey, {
            sl: patch.nextSl,
            tp: patch.nextTp,
            atMs: Date.now(),
            retryAfterMs: isFrozenErr ? 15_000 : 8000,
          });
        }
      } finally {
        this.modifyingTicketKeys.delete(ticketKey);
      }
    };

    const activeAcc = String(session.accountNumber || '').trim();
    const activePlat = session.platform;
    const manualTickets = new Set<string>();
    for (const rec of this.getRecordsList()) {
      if (rec.ticket === undefined) continue;
      const recAcc = String(rec.accountNumber || '').trim();
      if (recAcc && recAcc !== activeAcc) continue;
      if (rec.platform && activePlat && rec.platform !== activePlat) continue;
      const ticketKey = String(rec.ticket);
      if (rec.manual === true || isManualOrderComment(rec.comment)) {
        manualTickets.add(ticketKey);
        handledTickets.add(ticketKey);
        continue;
      }
      if (rec.status !== 'ordered') continue;
      const openTrade = openByTicket.get(ticketKey);
      if (!openTrade) continue;
      if (isManualOrderComment(openTrade.comment)) {
        manualTickets.add(ticketKey);
        handledTickets.add(ticketKey);
        continue;
      }
      const sig = signalsById.get(rec.signalId);
      if (!sig) continue;
      if (
        !isRecordScopedToSignalAndAccount(rec, sig, session.accountNumber, session.platform) ||
        !isBrokerTradeConsistentWithSignal(openTrade, sig, rec)
      ) {
        continue;
      }
      await syncCandidate(rec, openTrade, sig);
    }

    // Fallback: match open trades tagged with structured bot comment even if browser recordsMap missed them
    for (const openTrade of openTrades) {
      const ticketKey = String(openTrade.ticket);
      if (handledTickets.has(ticketKey) || manualTickets.has(ticketKey)) continue;
      const comment = String(openTrade.comment || '');
      if (isManualOrderComment(comment) || !isBotOrderComment(comment)) continue;
      const matchedSig = snap.signals.find(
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
    openTrade: JournalTrade,
    records: MtAutoTradeRecord[],
    signalsById: Map<string, AutoSignalItem>,
    accountNumber: string,
    platform?: string
  ): {
    indicatorKey: AutoSignalIndicatorKey;
    record: MtAutoTradeRecord | null;
    signal?: AutoSignalItem;
  } | null {
    return resolveBotOpenTradeOwnership({
      openTrade,
      records,
      signalsById,
      accountNumber,
      platform,
    });
  }

  private async reconcileOppositeOpenOrders(
    snap: AutoSignalServiceSnapshot,
    signalsById: Map<string, AutoSignalItem>
  ): Promise<void> {
    if (!this.config.enabled || this.isProtectionDelegatedToExternal()) return;
    const session = journalService.getSession();
    if (!session || !journalService.hasVerifiedOpenTrades(session.accountNumber)) return;

    const openTrades = journalService.getLatestOpenTrades();
    if (openTrades.length === 0) return;

    const nowMs = Date.now();
    const allRecords = this.getRecordsList();
    const closedTickets = new Set<string>();
    const openCandidates: Array<{
      trade: JournalTrade;
      ticketKey: string;
      canonSym: string;
      indicatorKey: AutoSignalIndicatorKey;
      record: MtAutoTradeRecord | null;
      signal?: AutoSignalItem;
    }> = [];

    for (const openTrade of openTrades) {
      const ticketKey = String(openTrade.ticket);
      const ownership = this.resolveOpenTradeOwnership(
        openTrade,
        allRecords,
        signalsById,
        session.accountNumber,
        session.platform
      );
      if (!ownership) continue;

      const stratBotRules = getStrategyBotRules(
        snap.indicatorConfig,
        ownership.indicatorKey,
        this.config
      );
      if (!stratBotRules.autoCloseOnOppositeSignal) continue;

      if (
        ownership.signal &&
        ownership.signal.isClosed &&
        ownership.signal.closedReason === 'opposite_signal'
      ) {
        const lastTry = this.oppositeCloseCooldown.get(ticketKey) ?? 0;
        if (nowMs - lastTry < 10_000) continue;
        this.oppositeCloseCooldown.set(ticketKey, nowMs);
        const closedOk = await this.closeTicketSafely(
          openTrade.ticket,
          `Auto-close lawan sinyal (${ownership.signal.timeframeLabel})`,
          {
            closedReason: 'opposite_signal',
            signalId: ownership.signal.id,
          }
        );
        if (closedOk) {
          closedTickets.add(ticketKey);
          this.oppositeCloseCooldown.delete(ticketKey);
          this.emitNotification(
            `MT Auto-Close ${openTrade.type} ${openTrade.symbol} (#${openTrade.ticket}) — sinyal berlawanan aktif`,
            'neutral'
          );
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
      const parsedComment = parseBotOrderComment(cand.trade.comment || '');
      const tfLabel =
        String(cand.signal?.timeframeLabel || parsedComment?.timeframeLabel || '')
          .trim()
          .toUpperCase() || 'ANY';
      const gKey = `${cand.canonSym}::${tfLabel}::${cand.indicatorKey}`;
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
        if (!this.config.enabled || this.isProtectionDelegatedToExternal()) break;
        const lastTry = this.oppositeCloseCooldown.get(older.ticketKey) ?? 0;
        if (nowMs - lastTry < 10_000) continue;
        this.oppositeCloseCooldown.set(older.ticketKey, nowMs);
        const closedOk = await this.closeTicketSafely(
          older.trade.ticket,
          `Auto-close posisi berlawanan (${newestSide} lebih baru aktif)`,
          {
            closedReason: 'opposite_signal',
            signalId: older.signal?.id || older.record?.signalId,
            closedBySignalId: newest.signal?.id,
          }
        );
        if (closedOk) {
          this.oppositeCloseCooldown.delete(older.ticketKey);
          this.emitNotification(
            `MT Auto-Close ${older.trade.type} ${older.trade.symbol} (#${older.trade.ticket}) — posisi ${newestSide} lebih baru`,
            'neutral'
          );
        }
      }
    }
  }

  private async autoCloseOpenOrdersOnNews(
    snap: AutoSignalServiceSnapshot,
    signalsById: Map<string, AutoSignalItem>
  ): Promise<void> {
    if (!this.config.enabled || this.isProtectionDelegatedToExternal()) return;
    const session = journalService.getSession();
    if (!session) return;

    const openTrades = journalService.getLatestOpenTrades();
    if (openTrades.length === 0) return;

    const activeAcc = String(session.accountNumber || '').trim();
    const activePlat = session.platform;
    const openByTicket = new Map<string, JournalTrade>(
      openTrades.map((t) => [String(t.ticket), t])
    );

    const handledTickets = new Set<string>();
    const manualTickets = new Set<string>();
    const candidates: Array<{
      ticket: string | number;
      ticketKey: string;
      symbolCode: string;
      stratBotRules: ReturnType<typeof getStrategyBotRules>;
      signalId?: string;
    }> = [];

    for (const rec of this.getRecordsList()) {
      if (rec.ticket === undefined) continue;
      const ticketKey = String(rec.ticket);
      if (String(rec.accountNumber || '').trim() !== activeAcc) continue;
      if (rec.platform && rec.platform !== activePlat) continue;
      if (rec.manual === true || isManualOrderComment(rec.comment)) {
        manualTickets.add(ticketKey);
        handledTickets.add(ticketKey);
        continue;
      }
      if (rec.status !== 'ordered') continue;

      const openTrade = openByTicket.get(ticketKey);
      if (!openTrade) continue;
      if (isManualOrderComment(openTrade.comment)) {
        manualTickets.add(ticketKey);
        handledTickets.add(ticketKey);
        continue;
      }
      handledTickets.add(ticketKey);

      const sig = signalsById.get(rec.signalId);
      const parsedComment = parseBotOrderComment(rec.comment || openTrade.comment);
      const indicatorKey =
        sig?.primaryIndicator || rec.primaryIndicator || parsedComment?.indicatorKey;
      const stratBotRules = getStrategyBotRules(
        snap.indicatorConfig,
        indicatorKey,
        this.config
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
        signalId: rec.signalId,
      });
    }

    for (const openTrade of openTrades) {
      const ticketKey = String(openTrade.ticket);
      if (handledTickets.has(ticketKey) || manualTickets.has(ticketKey)) continue;
      const comment = String(openTrade.comment || '');
      if (isManualOrderComment(comment) || !isBotOrderComment(comment)) continue;

      const parsedComment = parseBotOrderComment(comment);
      const matchedSig = snap.signals.find(
        (s) =>
          !s.isClosed &&
          matchesBotOrderComment(comment, s) &&
          isBrokerTradeConsistentWithSignal(openTrade, s)
      );
      const indicatorKey = matchedSig?.primaryIndicator || parsedComment?.indicatorKey;
      const stratBotRules = getStrategyBotRules(
        snap.indicatorConfig,
        indicatorKey,
        this.config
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
        signalId: matchedSig?.id,
      });
    }

    if (candidates.length === 0) return;

    const economicEvents = await this.resolveInstitutionalEventsForGuard();
    if (!economicEvents || economicEvents.length === 0) return;

    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    for (const cand of candidates) {
      if (!this.config.enabled || this.isProtectionDelegatedToExternal()) break;
      const lastAttemptAt = this.newsCloseCooldown.get(cand.ticketKey) ?? 0;
      if (nowMs - lastAttemptAt < 15_000) continue;

      const newsCheck = evaluateInstitutionalNewsFilter({
        symbolCode: cand.symbolCode,
        economicEvents,
        rules: cand.stratBotRules,
        nowSec,
      });
      if (!newsCheck.blocked) continue;

      this.newsCloseCooldown.set(cand.ticketKey, nowMs);
      const evLabel = newsCheck.matchedEvent
        ? `${newsCheck.matchedEvent.currency || newsCheck.matchedEvent.country} ${newsCheck.matchedEvent.title}`
        : cand.symbolCode;
      const closeNote = `Auto-close Filter News: ${evLabel}`;
      const closedOk = await this.closeTicketSafely(cand.ticket, closeNote, {
        closedReason: 'news_filter',
        signalId: cand.signalId,
      });
      if (closedOk) {
        this.emitNotification(
          `MT Auto-Close ${cand.symbolCode} (#${cand.ticket}) — Filter News (${evLabel})`,
          'neutral'
        );
      }
    }
  }

  private basketCloseCooldown = new Map<string, number>();
  private lastBasketTargetSigByKey = new Map<string, string>();
  private pendingBasketCloseTickets = new Map<string, { tickets: Set<string>; reasonNote: string; curLabel: string }>();

  private async autoCloseOpenOrdersOnBasketTp(
    snap: AutoSignalServiceSnapshot,
    _signalsById: Map<string, AutoSignalItem>
  ) {
    if (!this.config.enabled || this.isProtectionDelegatedToExternal()) return;
    const session = journalService.getSession();
    const summary = journalService.getLatestSummary();
    if (!session || !journalService.hasVerifiedOpenTrades(session.accountNumber)) return;
    const openTrades = journalService.getLatestOpenTrades();
    if (openTrades.length === 0) return;

    const strategyKeys: AutoSignalIndicatorKey[] = ['bbma', 'grid'];
    const activeStrategies = strategyKeys.filter(
      (k) => getStrategyBotRules(snap.indicatorConfig, k, this.config).basketTpEnabled
    );
    if (activeStrategies.length === 0) return;

    const quotes = journalService.getLiveQuotes();
    const liveQuotes: Record<string, { bid?: number; ask?: number; last?: number }> = {};
    for (const [sym, q] of Object.entries(quotes)) {
      if (q) liveQuotes[sym] = { bid: q.bid, ask: q.ask, last: q.last };
    }
    const hints = this.externalReconciliationHintsProvider?.();
    const recon = reconcileBrokerPositions({
      openTrades,
      records: this.getRecordsList(),
      persistedPositions: hints?.persistedPositions,
      ticketMappings: hints?.ticketAliases,
      signals: snap.signals,
      liveQuotes,
      accountId: session.accountNumber,
      broker: session.brokerName || session.companyName || '',
      platform: session.platform,
      mtConnected: true,
      vpsConnected: false,
    });

    const openByTicket = new Map<string, JournalTrade>();
    for (const t of openTrades) {
      openByTicket.set(String(t.positionTicket ?? t.ticket), t);
      openByTicket.set(String(t.ticket), t);
    }

    const currency = getBasketCurrencyLabel(summary?.currency || 'USD');
    const balance = Number(summary?.balance || 0);
    const nowMs = Date.now();

    for (const indKey of activeStrategies) {
      const cdKey = `${session.accountNumber}::${indKey}`;
      if (!this.config.enabled || this.isProtectionDelegatedToExternal()) break;
      const stratBotRules = getStrategyBotRules(snap.indicatorConfig, indKey, this.config);
      if (!stratBotRules.basketTpEnabled) {
        this.pendingBasketCloseTickets.delete(cdKey);
        continue;
      }

      const basketInputs = buildBasketInputsFromReconciledPositions(recon.positions, {
        indicatorKey: indKey,
        resolveSymbolSpec: (sym) => {
          const meta = this.getBrokerSymbolMeta(sym);
          if (!meta) return undefined;
          return {
            decimals: typeof meta.digits === 'number' ? meta.digits : undefined,
            pipSize: typeof meta.pipSize === 'number' && meta.pipSize > 0 ? meta.pipSize : undefined,
          };
        },
        resolveLiveClosePrice: (sym, side) => {
          const q = quotes[sym];
          const meta = this.getBrokerSymbolMeta(sym);
          const bid = q?.bid || meta?.bid || 0;
          const ask = q?.ask || meta?.ask || 0;
          const px = side === 'BUY' ? bid || ask : ask || bid;
          return px > 0 ? px : undefined;
        },
      });

      if (basketInputs.length === 0) {
        this.pendingBasketCloseTickets.delete(cdKey);
        continue;
      }

      const unitShort = basketInputs.some(
        (inp) => getBrokerUnitInfo({ symbol: inp.symbol }).pipLabel === 'pts'
      )
        ? 'pt'
        : 'p';
      const evalRes = evaluateBasketTakeProfit({
        mode: stratBotRules.basketTpMode,
        target: stratBotRules.basketTpTarget,
        trades: basketInputs,
        accountBalance: balance,
        currency,
      });
      const targetSig = `${evalRes.mode}:${evalRes.targetValue}:${currency}`;
      if (this.lastBasketTargetSigByKey.get(cdKey) !== targetSig) {
        this.lastBasketTargetSigByKey.set(cdKey, targetSig);
        this.basketCloseCooldown.delete(cdKey);
        this.pendingBasketCloseTickets.delete(cdKey);
      }

      const bucketPositions = recon.positions.filter(
        (p) => p.positionStatus === 'open' && p.ownership === 'robot' && p.indicatorKey === indKey
      );
      const pendingLatch = this.pendingBasketCloseTickets.get(cdKey);
      let ticketsToClose: string[] = [];
      let reasonNote = '';
      let curLabel = '';

      if (pendingLatch && pendingLatch.tickets.size > 0) {
        ticketsToClose = bucketPositions
          .map((p) => p.positionTicket)
          .filter((tk) => pendingLatch.tickets.has(tk));
        if (ticketsToClose.length === 0) {
          this.pendingBasketCloseTickets.delete(cdKey);
          this.basketCloseCooldown.delete(cdKey);
          continue;
        }
        reasonNote = pendingLatch.reasonNote;
        curLabel = pendingLatch.curLabel;
      } else {
        if (!evalRes.reached) continue;
        ticketsToClose = bucketPositions.map((p) => p.positionTicket);
        curLabel = formatBasketValue(evalRes.mode, evalRes.currentValue, currency, true, unitShort);
        const tgtLabel = formatBasketTargetLabel(evalRes.mode, evalRes.targetValue, currency, unitShort);
        reasonNote = `Auto Basket TP ${indKey.toUpperCase()} tercapai (${curLabel} / ${tgtLabel}, ${evalRes.orderCount} posisi robot)`;
        this.pendingBasketCloseTickets.set(cdKey, {
          tickets: new Set(ticketsToClose),
          reasonNote,
          curLabel,
        });
      }

      const idempotencyKey = `basket_tp::${session.accountNumber}::${session.platform}::${indKey}::${[...ticketsToClose].sort().join(',')}`;
      const lastExecutedAt = this.executedBasketIdempotencyKeys.get(idempotencyKey) ?? 0;
      if (!pendingLatch && nowMs - lastExecutedAt < 20_000) {
        continue;
      }

      const lastTry = this.basketCloseCooldown.get(cdKey) ?? 0;
      if (nowMs - lastTry < 3_000) continue;
      this.basketCloseCooldown.set(cdKey, nowMs);
      this.executedBasketIdempotencyKeys.set(idempotencyKey, nowMs);

      let closedCount = 0;
      for (const tk of ticketsToClose) {
        if (!this.config.enabled || this.isProtectionDelegatedToExternal()) break;
        const trade = openByTicket.get(tk);
        if (!trade) continue;
        const posMeta = bucketPositions.find((p) => p.positionTicket === tk);
        const ok = await this.closeTicketSafely(trade.ticket, reasonNote, {
          closedReason: 'basket_tp',
          signalId: posMeta?.signalId,
        });
        if (ok) closedCount += 1;
      }

      // Verify closure directly against MT5 live positions before clearing latch
      await journalService.fetchLiveState(true).catch(() => {});
      const postOpenSet = new Set<string>();
      for (const t of journalService.getLatestOpenTrades()) {
        postOpenSet.add(String(t.positionTicket ?? t.ticket));
        postOpenSet.add(String(t.ticket));
      }
      const stillOpen = new Set(ticketsToClose.filter((tk) => postOpenSet.has(tk)));

      if (stillOpen.size === 0) {
        this.pendingBasketCloseTickets.delete(cdKey);
        this.basketCloseCooldown.delete(cdKey);
      } else {
        this.pendingBasketCloseTickets.set(cdKey, { tickets: stillOpen, reasonNote, curLabel });
      }
      if (closedCount > 0 && stillOpen.size === 0) {
        this.emitNotification(
          `Basket TP ${indKey.toUpperCase()} tercapai (${curLabel}) — ${closedCount} posisi robot ditutup & terverifikasi MT5`,
          'profit'
        );
      }
    }
  }

  private async evaluateCycle() {
    if (this.isEvaluating) {
      this.pendingReevaluate = true;
      return;
    }
    this.isEvaluating = true;

    try {
      if (this.isExecutionPausedExternally()) {
        return;
      }
      const snap = this.latestSignalsSnapshot || autoSignalService.getSnapshot();
      const session = journalService.getSession();
      const summary = journalService.getLatestSummary();
      if (!session) return;
      const isConfirmedInvestor = session.tradingAccessVerified
        ? session.isInvestor === true
        : (session.isInvestor ?? summary?.isInvestor) === true;
      if (isConfirmedInvestor) return;

      const vpsHandlesEntries = Boolean(this.externalAutoExecutorGuard?.());
      const vpsHandlesProtections = this.isProtectionDelegatedToExternal();
      // Skip completely only when the external 24/7 VPS worker is updated & synced for both entries and protections
      if (vpsHandlesEntries && vpsHandlesProtections) return;

      if (!this.config.enabled) return;

      this.syncOpenTradeQuoteSubscriptions();

      const signalsById = new Map<string, AutoSignalItem>();
      for (const sig of snap.signals) {
        signalsById.set(sig.id, sig);
      }

      const activeAcc = String(session.accountNumber || '').trim();
      const activePlat = session.platform;

      // 1. Auto-Close tracked ROBOT orders if signal reached target milestone or ended (never touch manual orders)
      if (this.config.enabled && !vpsHandlesProtections) {
        for (const rec of this.getRecordsList()) {
          if (rec.status !== 'ordered' || rec.ticket === undefined) continue;
          if (rec.manual === true || isManualOrderComment(rec.comment)) continue;
          if (String(rec.accountNumber || '').trim() !== activeAcc) continue;
          if (rec.platform && rec.platform !== activePlat) continue;
          const sig = signalsById.get(rec.signalId);
          if (!sig) continue;
          if (!isRecordScopedToSignalAndAccount(rec, sig, activeAcc, activePlat)) continue;
          const stratBotRules = getStrategyBotRules(
            snap.indicatorConfig,
            sig.primaryIndicator || rec.primaryIndicator,
            this.config
          );
          if (!stratBotRules.autoCloseOnSignalEnd || !this.shouldSignalAutoClose(sig)) {
            continue;
          }
          if (!this.isTicketCurrentlyOpen(rec.ticket)) {
            this.recordOutcome({
              ...rec,
              status: 'closed',
              closedAtMs: Date.now(),
              note: `Ditutup oleh SL/TP MetaTrader (${sig.status})`,
            });
            continue;
          }
          const closeNote = `Auto-close saat sinyal berstatus ${sig.status}`;
          const closedOk = await this.closeTicketSafely(rec.ticket, closeNote);
          if (closedOk) {
            this.emitNotification(
              `MT Auto-Close ${rec.symbolCode} (#${rec.ticket}) — sinyal ${sig.status}`,
              sig.status === 'SL' ? 'loss' : 'profit'
            );
          }
        }
      }

      if (!vpsHandlesProtections) {
        // 1a. Auto-Close open ROBOT positions whose signal closed due to opposite_signal or conflicting opposite-side positions
        await this.reconcileOppositeOpenOrders(snap, signalsById);

        // 1a-ii. Auto Basket Take Profit: close all BUY & SELL ROBOT orders once accumulated profit reaches target
        await this.autoCloseOpenOrdersOnBasketTp(snap, signalsById);

        // 1b. Auto-Close running ROBOT orders when strategy News Filter enters an active news window
        await this.autoCloseOpenOrdersOnNews(snap, signalsById);

        // 1c. Synchronize open ROBOT MT positions SL/TP (including automatic Break Even SL moves)
        await this.reconcileOpenOrdersSlTp(snap, signalsById);
      }

      // Avoid duplicate auto-order entries when external 24/7 VPS worker is handling execution
      if (vpsHandlesEntries) return;

      // 2. Auto-Order fresh confirmed RUNNING signals formed & activated after Auto-Trade was armed
      if (!this.config.enabled) return;
      const nowMs = Date.now();
      const nowSec = Math.floor(nowMs / 1000);
      const armedAtSec = this.config.armedAtSec ?? nowSec;
      const indConfig = snap.indicatorConfig;
      const buildSetupKey = (s: AutoSignalItem) =>
        `${resolveCanonicalSymbolCode(s.symbolCode)}_${s.timeframeSec}_${s.primaryIndicator || 'unknown'}_${s.side}_${s.confirmCandleTime}`;

      const activeAccountSetupKeys = new Set<string>();
      for (const rec of this.getRecordsList()) {
        if (rec.status !== 'ordered' && rec.status !== 'pending' && rec.status !== 'closed') continue;
        if (String(rec.accountNumber || '').trim() !== activeAcc) continue;
        if (rec.platform && rec.platform !== activePlat) continue;
        const matchedSig = signalsById.get(rec.signalId);
        if (matchedSig) {
          activeAccountSetupKeys.add(buildSetupKey(matchedSig));
        }
      }

      const freshCandidates = snap.signals
        .filter((sig) => {
          const existing = this.recordsMap.get(sig.id);
          if (
            existing &&
            String(existing.accountNumber || '').trim() === activeAcc &&
            (!existing.platform || existing.platform === activePlat)
          ) {
            const isLegacyHoldSkip =
              existing.status === 'skipped' &&
              String(existing.note || '').startsWith('[Filter Institusi]');
            if (existing.status !== 'failed' && !isLegacyHoldSkip) return false;
            if (!isLegacyHoldSkip) {
              const errLow = String(existing.note || '').toLowerCase();
              if (
                errLow.includes('investor') ||
                errLow.includes('read-only') ||
                /timeout|timed out|network|fetch failed|econnreset|aborted|502|503|504/i.test(errLow)
              ) {
                return false;
              }
              const retryKey = `${activeAcc}::${sig.id}`;
              const attempts = this.retryAttemptCounts.get(retryKey) ?? 1;
              if (attempts >= 3 || nowMs - existing.createdAtMs < 20_000) return false;
            }
          }
          const holdKey = `${activeAcc}::${sig.id}`;
          const lastHoldAt = this.guardHoldCooldown.get(holdKey);
          if (lastHoldAt && nowMs - lastHoldAt < 15_000) return false;
          if (this.processingSignalIds.has(sig.id)) return false;
          if (activeAccountSetupKeys.has(buildSetupKey(sig))) return false;
          return this.isSignalQualifiedForAutoOrder(sig, armedAtSec, nowSec, indConfig);
        })
        .sort((a, b) => (a.activatedAtSec ?? a.createdAtSec) - (b.activatedAtSec ?? b.createdAtSec));

      for (const sig of freshCandidates) {
        if (!this.config.enabled) break;
        const setupKey = buildSetupKey(sig);
        if (activeAccountSetupKeys.has(setupKey)) continue;
        const latestIndConfig = autoSignalService.getSnapshot().indicatorConfig;
        if (!this.isSignalQualifiedForAutoOrder(sig, armedAtSec, Math.floor(Date.now() / 1000), latestIndConfig)) {
          continue;
        }
        activeAccountSetupKeys.add(setupKey);
        const retryKey = `${activeAcc}::${sig.id}`;
        const existingRec = this.recordsMap.get(sig.id);
        if (existingRec?.status === 'failed') {
          this.retryAttemptCounts.set(retryKey, (this.retryAttemptCounts.get(retryKey) ?? 1) + 1);
        } else if (!existingRec && !this.retryAttemptCounts.has(retryKey)) {
          this.retryAttemptCounts.set(retryKey, 1);
        }
        await this.executeSignalOrder(sig, false);
      }
    } finally {
      this.isEvaluating = false;
      if (this.pendingReevaluate) {
        this.pendingReevaluate = false;
        void this.evaluateCycle();
      }
    }
  }
}

export const mtAutoTradeService = new MtAutoTradeService();
