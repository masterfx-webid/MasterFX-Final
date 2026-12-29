import {
  AutoSignalItem,
  DEFAULT_MT_AUTOTRADE_CONFIG,
  MtAutoTradeConfig,
  MtAutoTradeRecord,
} from '../types';
import { buildBrokerSymbolInfo, findAnySymbol } from '../constants/symbols';
import {
  applySignalSlTpConfig,
  computeAdaptiveBrokerSlippagePoints,
  getPipMultiplier,
  getStrategyBotRules,
  getStrategySlTpConfig,
} from './autoSignalEngine';
import { buildBotOrderComment } from './botOrderMatcher';
import { autoSignalService } from './autoSignalService';
import { journalService } from './journalService';

const LS_MT_AUTOTRADE_CONFIG_KEY = 'mfx_mt_autotrade_config_v1';
const LEGACY_LS_MT_AUTOTRADE_RECORDS_KEY = 'mfx_mt_autotrade_records_v1';
const LS_SIGNAL_VIEW_SETTINGS_KEY = 'mfx_signal_view_settings_v2';
const DEFAULT_SIGNAL_SYMBOL_ID = 'bq_XAUUSD';
const MAX_IN_MEMORY_RECORDS = 120;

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

/**
 * Holds robot auto-trade configuration and signal scope synchronized with the VPS,
 * plus an in-memory cache of VPS-hydrated MetaTrader execution records and manual
 * order/close helpers. Automatic robot execution runs exclusively on the VPS.
 */
class MtAutoTradeService {
  private config: MtAutoTradeConfig = { ...DEFAULT_MT_AUTOTRADE_CONFIG };
  private recordsMap: Map<string, MtAutoTradeRecord> = new Map();
  private listeners: Set<MtAutoTradeListener> = new Set();
  private notificationListeners: Set<MtNotificationListener> = new Set();
  private scopedSymbolIds: string[] = [DEFAULT_SIGNAL_SYMBOL_ID];
  private processingSignalIds: Set<string> = new Set();
  private closingTicketKeys: Set<string> = new Set();

  constructor() {
    this.loadFromStorage();
    this.loadInitialSignalScope();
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
      // Remove legacy local browser robot execution history so only VPS/MetaTrader data is used.
      localStorage.removeItem(LEGACY_LS_MT_AUTOTRADE_RECORDS_KEY);

      const rawCfg = localStorage.getItem(LS_MT_AUTOTRADE_CONFIG_KEY);
      if (rawCfg) {
        const parsed = JSON.parse(rawCfg) as Partial<MtAutoTradeConfig>;
        if (parsed && typeof parsed === 'object') {
          this.config = this.normalizeConfig(parsed);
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
      const parsed = JSON.parse(raw) as { symbolFilters?: unknown };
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

    if (Array.isArray(params.records)) {
      const nextMap = new Map<string, MtAutoTradeRecord>();
      for (const item of params.records.slice(0, MAX_IN_MEMORY_RECORDS)) {
        if (!item || typeof item.signalId !== 'string' || !item.signalId) continue;
        if (
          item.status === 'skipped' &&
          String(item.note || '').startsWith('[Filter Institusi]')
        ) {
          continue;
        }
        nextMap.set(item.signalId, item);
      }
      let recChanged = nextMap.size !== this.recordsMap.size;
      if (!recChanged) {
        for (const [k, item] of nextMap.entries()) {
          const prev = this.recordsMap.get(k);
          if (
            !prev ||
            prev.status !== item.status ||
            prev.ticket !== item.ticket ||
            prev.note !== item.note ||
            prev.closedAtMs !== item.closedAtMs
          ) {
            recChanged = true;
            break;
          }
        }
      }
      if (recChanged) {
        this.recordsMap = nextMap;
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
    this.persistConfig();
    this.emitSnapshot();
  }

  public clearRecords() {
    this.recordsMap.clear();
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(LEGACY_LS_MT_AUTOTRADE_RECORDS_KEY);
      } catch {
        // ignore
      }
    }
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
    return 0;
  }

  private async closeTicketSafely(ticket: string | number): Promise<boolean> {
    const ticketKey = String(ticket);
    if (this.closingTicketKeys.has(ticketKey)) return false;
    this.closingTicketKeys.add(ticketKey);
    this.emitSnapshot();

    try {
      const res = await journalService.closeOrder({ ticket });
      if (res.success) {
        for (const [sigId, rec] of this.recordsMap.entries()) {
          if (String(rec.ticket) === ticketKey && rec.status === 'ordered') {
            this.recordsMap.set(sigId, {
              ...rec,
              status: 'closed',
              closedAtMs: Date.now(),
              note: 'Ditutup manual dari Robot Trading',
            });
          }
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
    sig: AutoSignalItem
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
        typeof brokerMeta?.digits === 'number' &&
        Number.isFinite(brokerMeta.digits) &&
        brokerMeta.digits >= 0 &&
        brokerMeta.digits <= 8
          ? Math.round(brokerMeta.digits)
          : sig.decimals;
      const brokerPipSize =
        typeof brokerMeta?.pipSize === 'number' &&
        Number.isFinite(brokerMeta.pipSize) &&
        brokerMeta.pipSize > 0
          ? brokerMeta.pipSize
          : sig.pipSize;
      if (brokerDecimals !== sig.decimals || brokerPipSize !== sig.pipSize) {
        sig = { ...sig, decimals: brokerDecimals, pipSize: brokerPipSize };
      }
      const adaptiveSlippage = computeAdaptiveBrokerSlippagePoints(brokerMeta, brokerSym);
      const livePx = this.resolveCurrentLivePrice(sig, brokerSym);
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

      if (livePx > 0) {
        const isBuy = sig.side === 'BUY';
        if (stopLoss > 0 && (isBuy ? stopLoss >= livePx : stopLoss <= livePx)) stopLoss = 0;
        if (takeProfit > 0 && (isBuy ? takeProfit <= livePx : takeProfit >= livePx)) takeProfit = 0;
      }

      const cleanComment = buildBotOrderComment(sig, 'vps');
      let appliedSl = stopLoss;
      let appliedTp = takeProfit;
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

      if (!res.success && (stopLoss > 0 || takeProfit > 0) && isEcnStopsRejectedError(res.error)) {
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
          const modRes = await journalService.modifyOrder({
            ticket: rawOrderRes.ticket,
            symbol: rawOrderRes.symbol || brokerSym,
            stopLoss: stopLoss > 0 ? stopLoss : 0,
            takeProfit: takeProfit > 0 ? takeProfit : 0,
          });
          if (!modRes.success) {
            appliedSl = 0;
            appliedTp = 0;
          }
        } else if (!rawOrderRes.success) {
          res = rawOrderRes;
        }
      }

      if (!res.success) {
        const errMsg = res.error || 'Gagal mengirim order ke MetaTrader.';
        this.emitNotification(`Gagal order MT ${sig.symbolCode}: ${errMsg}`, 'loss');
        return { success: false, error: errMsg };
      }

      const confirmedTicket =
        res.ticket !== undefined && !String(res.ticket).startsWith('opt_')
          ? res.ticket
          : undefined;
      const execSym = res.symbol || brokerSym;
      const slLabel = appliedSl > 0 ? `SL ${appliedSl.toFixed(sig.decimals)}` : 'SL Off';
      const tpLabel = appliedTp > 0 ? `TP ${appliedTp.toFixed(sig.decimals)}` : 'TP Off';
      this.emitNotification(
        `MT Order ${sig.side} ${stratBotRules.lotSize.toFixed(2)} lot ${execSym} (${slLabel}, ${tpLabel})`,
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
      this.recordsMap.set(signalId, {
        ...rec,
        status: 'closed',
        closedAtMs: Date.now(),
        note: 'Posisi sudah tertutup di MetaTrader',
      });
      this.emitSnapshot();
      return { success: true };
    }
    const ok = await this.closeTicketSafely(rec.ticket);
    if (ok) {
      this.emitNotification(`Order MT ${rec.symbolCode} (#${rec.ticket}) ditutup`, 'profit');
      return { success: true };
    }
    return { success: false, error: 'Gagal menutup posisi di MetaTrader.' };
  }
}

export const mtAutoTradeService = new MtAutoTradeService();
