import { JournalQuote, SymbolInfo } from '../types';
import { ALL_SYMBOLS, BIQUOTE_SYMBOLS, resolveCanonicalSymbolCode } from '../constants/symbols';
import { biquoteService, BiquoteTick } from './biquoteService';
import { idleScheduler } from '../utils/idleScheduler';

export interface MarketTicker {
  symbolId: string;
  price: number;
  bid?: number;
  ask?: number;
  open24h: number;
  high24h: number;
  low24h: number;
  change24h: number; // percentage
  changeAmount: number;
  signal: 'Bullish' | 'Bearish' | 'Buy' | 'Sell';
  lastUpdated: number;
  liveLastUpdated?: number;
  verifiedLivePrice?: number;
  verifiedLiveAt?: number;
  verifiedQuoteTs?: number;
  isBrokerQuote?: boolean;
  direction?: 'up' | 'down' | 'neutral';
}

export interface VerifiedLiveQuote {
  price: number;
  updatedAt: number;
  quoteTs?: number;
  marketState?: string;
  source?: 'biquote_live';
}

type TickerListener = (tickers: Record<string, MarketTicker>) => void;
type SignalImmediateListener = (
  symbolCode: string,
  quote: VerifiedLiveQuote,
  tickers: Record<string, MarketTicker>
) => void;
type UsdIdrListener = (rate: number) => void;

const CONVERSION_CODES = [
  'USDIDR',
  'EURUSD',
  'GBPUSD',
  'USDJPY',
  'AUDUSD',
  'NZDUSD',
  'USDCAD',
  'USDCHF',
] as const;
const CONVERSION_CODES_SET = new Set<string>(CONVERSION_CODES);
const MAX_QUOTE_AGE_SECONDS = 90;
const OUTLIER_JUMP_RATIO = 0.12;

function parseQuoteTimestampMs(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  // Handle MT5 dot-date format: "2026.11.26 13:41:28" (always UTC)
  const mt5Match = trimmed.match(/^(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (mt5Match) {
    const iso = `${mt5Match[1]}-${mt5Match[2]}-${mt5Match[3]}T${mt5Match[4]}:${mt5Match[5]}:${mt5Match[6]}Z`;
    const parsed = Date.parse(iso);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }

  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function stripSymbolPrefixes(raw: string): string {
  return (raw || '')
    .replace(/^bq_broker_/i, '')
    .replace(/^bq_/i, '')
    .replace(/^broker_/i, '')
    .trim();
}

class MarketPriceService {
  private listeners: Set<TickerListener> = new Set();
  private signalImmediateListeners: Set<SignalImmediateListener> = new Set();
  private usdIdrListeners: Set<UsdIdrListener> = new Set();
  private tickers: Record<string, MarketTicker> = {};
  private liveQuotedCodes: Set<string> = new Set();
  private pendingOutliers: Map<string, { price: number; at: number }> = new Map();
  private biquotePollTimer: number | null = null;
  private notifyRafId: number | null = null;
  private lastNotifyAtMs: number = 0;
  private pendingNotify: boolean = false;
  private lastConversionFetchAt: number = 0;
  private isQuotesFetchInFlight: boolean = false;
  private directLatestFailedAt: number = 0;

  // Track the window of active visible symbols (exactly 10 pairs by default) + active chart symbol
  private activeVisibleCodes: Set<string> = new Set(
    BIQUOTE_SYMBOLS.slice(0, 10).map((s) => s.code.toUpperCase())
  );
  private watchedSignalCodes: Set<string> = new Set();
  private watchedCanonicalCodes: Set<string> = new Set();
  private activeChartCode: string = 'XAUUSD';
  private dynamicSymbols: Map<string, SymbolInfo> = new Map();
  private brokerAuthorityMode: boolean = false;
  private lastBrokerTickMeta: Map<string, { timeMsc: number; bid: number; ask: number }> = new Map();

  constructor() {
    this.initDefaultTickers();
    // 4. Arsitektur Singleton Satu Koneksi:
    // Subscribe directly to the single BiQuote SignalR connection managed by biquoteService
    biquoteService.onTick((tick) => {
      this.handleIncomingTick(tick);
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          if (this.listeners.size > 0) {
            void this.fetchActiveQuotesOnce();
          } else if (this.watchedSignalCodes.size > 0) {
            void this.fetchWatchedSignalsOnce();
          }
        }
      });
    }
    this.syncVisibleCodesWithBiquote();
    this.startBiquotePoll();
    // Immediately hydrate real-time BiQuote conversion rates (including USDIDR) on boot
    this.fetchConversionRatesOnce([...CONVERSION_CODES]).catch(() => {});
  }

  private initDefaultTickers() {
    ALL_SYMBOLS.forEach((sym) => {
      const price = sym.defaultPrice ?? 100;
      const change = sym.defaultChange ?? 0;
      // Calculate true baseline open price from daily change percentage
      const open24h = price / (1 + change / 100);
      const changeAmount = price - open24h;

      this.tickers[sym.id] = {
        symbolId: sym.id,
        price,
        open24h,
        high24h: price * (1 + Math.abs(change) * 0.003),
        low24h: price * (1 - Math.abs(change) * 0.003),
        change24h: Number(change.toFixed(2)),
        changeAmount,
        signal: change >= 0 ? 'Bullish' : 'Bearish',
        lastUpdated: Date.now(),
        direction: 'neutral',
      };
    });
  }

  public subscribe(listener: TickerListener): () => void {
    this.listeners.add(listener);
    // Emit current tickers immediately
    listener({ ...this.tickers });
    return () => {
      this.listeners.delete(listener);
    };
  }

  public subscribeSignalImmediate(listener: SignalImmediateListener): () => void {
    this.signalImmediateListeners.add(listener);
    return () => {
      this.signalImmediateListeners.delete(listener);
    };
  }

  private findBrokerTicker(symbolIdOrCode: string): MarketTicker | undefined {
    const direct = this.tickers[symbolIdOrCode];
    if (direct?.isBrokerQuote && direct.price > 0) return direct;
    const stripped = stripSymbolPrefixes(symbolIdOrCode);
    if (!stripped) return undefined;
    const exactBroker = this.tickers[`bq_broker_${stripped}`];
    if (exactBroker?.isBrokerQuote && exactBroker.price > 0) return exactBroker;
    const targetUpper = stripped.toUpperCase();
    for (const [id, ticker] of Object.entries(this.tickers)) {
      if (!id.startsWith('bq_broker_') || !ticker?.isBrokerQuote || ticker.price <= 0) continue;
      if (id.slice('bq_broker_'.length).toUpperCase() === targetUpper) {
        return ticker;
      }
    }
    return undefined;
  }

  private isSymbolCodeWatched(symbolCode: string): boolean {
    const upper = stripSymbolPrefixes(symbolCode).toUpperCase();
    if (!upper) return false;
    if (this.watchedSignalCodes.has(upper) || this.watchedCanonicalCodes.has(upper)) {
      return true;
    }
    const canon = resolveCanonicalSymbolCode(upper).toUpperCase();
    return Boolean(canon && (this.watchedSignalCodes.has(canon) || this.watchedCanonicalCodes.has(canon)));
  }

  public getTicker(symbolId: string): MarketTicker | undefined {
    if (this.tickers[symbolId]) return this.tickers[symbolId];
    const brokerMatch = this.findBrokerTicker(symbolId);
    if (brokerMatch) return brokerMatch;
    const clean = stripSymbolPrefixes(symbolId);
    return (
      this.tickers[`bq_${clean.toUpperCase()}`] ||
      this.tickers[`bq_${resolveCanonicalSymbolCode(clean).toUpperCase()}`]
    );
  }

  public hasLiveQuote(symbolId: string): boolean {
    if (this.findBrokerTicker(symbolId)) return true;
    const stripped = stripSymbolPrefixes(symbolId);
    const upper = stripped.toUpperCase();
    if (!upper) return false;
    if (this.liveQuotedCodes.has(upper)) return true;
    const canon = resolveCanonicalSymbolCode(upper).toUpperCase();
    if (canon && this.liveQuotedCodes.has(canon)) return true;
    const canonTicker = canon ? this.tickers[`bq_${canon}`] : undefined;
    return Boolean(canonTicker?.isBrokerQuote && canonTicker.price > 0);
  }

  public registerBrokerSymbols(symbols: SymbolInfo[]): void {
    if (!Array.isArray(symbols) || symbols.length === 0) return;
    let changed = false;
    const now = Date.now();
    for (const sym of symbols) {
      this.dynamicSymbols.set(sym.id, sym);
      const existing = this.tickers[sym.id];
      const canonicalCode = resolveCanonicalSymbolCode(sym.code);
      const canonicalTicker = canonicalCode ? this.tickers[`bq_${canonicalCode}`] : undefined;
      const basePrice =
        sym.defaultPrice && sym.defaultPrice > 0
          ? sym.defaultPrice
          : canonicalTicker?.price ?? 100;
      const baseOpen = canonicalTicker?.open24h && canonicalTicker.open24h > 0
        ? canonicalTicker.open24h
        : basePrice / (1 + (sym.defaultChange ?? 0) / 100);
      if (!existing) {
        this.tickers[sym.id] = {
          symbolId: sym.id,
          price: basePrice,
          open24h: baseOpen,
          high24h: Math.max(basePrice, canonicalTicker?.high24h ?? basePrice),
          low24h: Math.min(basePrice, canonicalTicker?.low24h ?? basePrice),
          change24h: canonicalTicker?.change24h ?? Number((sym.defaultChange ?? 0).toFixed(2)),
          changeAmount: basePrice - baseOpen,
          signal: (canonicalTicker?.change24h ?? sym.defaultChange ?? 0) >= 0 ? 'Bullish' : 'Bearish',
          lastUpdated: now,
          direction: 'neutral',
        };
        changed = true;
      }
    }
    if (changed) {
      this.notifyListeners();
    }
  }

  public setBrokerAuthorityMode(active: boolean): void {
    this.brokerAuthorityMode = Boolean(active);
  }

  public isBrokerAuthorityMode(): boolean {
    return this.brokerAuthorityMode;
  }

  public hasBrokerLiveQuoteForCode(symbolIdOrCode: string): boolean {
    const clean = stripSymbolPrefixes(symbolIdOrCode).toUpperCase();
    if (!clean) return false;
    const direct = this.tickers[symbolIdOrCode] || this.tickers[`bq_broker_${stripSymbolPrefixes(symbolIdOrCode)}`];
    if (direct?.isBrokerQuote && direct.price > 0) return true;
    const canon = resolveCanonicalSymbolCode(clean).toUpperCase();
    const canonTicker = canon ? this.tickers[`bq_${canon}`] : undefined;
    return Boolean(canonTicker?.isBrokerQuote && canonTicker.price > 0);
  }

  public applyBrokerTick(quote: JournalQuote, symbols: SymbolInfo[] = []): void {
    if (!quote || !quote.symbol) return;
    this.applyBrokerLiveQuotes([quote], symbols);
  }

  public applyBrokerLiveQuotes(quotes: JournalQuote[], symbols: SymbolInfo[] = []): void {
    if (!Array.isArray(quotes) || quotes.length === 0) return;
    let changed = false;
    const now = Date.now();

    for (const q of quotes) {
      if (!q || !q.symbol) continue;
      const rawCode = String(q.symbol).trim();
      if (!rawCode) continue;

      const rawBid = typeof q.bid === 'number' ? q.bid : Number(q.bid ?? 0);
      const rawAsk = typeof q.ask === 'number' ? q.ask : Number(q.ask ?? 0);
      const rawLast = typeof q.last === 'number' ? q.last : Number(q.last ?? 0);
      const validBid = Number.isFinite(rawBid) && rawBid > 0;
      const validAsk = Number.isFinite(rawAsk) && rawAsk > 0;
      const validLast = Number.isFinite(rawLast) && rawLast > 0;
      if (!validBid && !validAsk && !validLast) continue;
      if (validBid && validAsk) {
        if (rawAsk < rawBid * 0.98 || (rawAsk - rawBid) / rawBid > 0.15) continue;
      }

      const bid = validBid ? rawBid : validLast ? rawLast : rawAsk;
      const ask = validAsk ? rawAsk : validLast ? rawLast : rawBid;
      // Match MT4/MT5 OHLC bar price model (Bid-based)
      const px = bid > 0 ? bid : ask;
      if (!Number.isFinite(px) || px <= 0) continue;

      const timeMsc =
        typeof q.timeMsc === 'number' && Number.isFinite(q.timeMsc) && q.timeMsc > 1e11
          ? Math.floor(q.timeMsc)
          : typeof q.time === 'number' && Number.isFinite(q.time) && q.time > 31_536_000
          ? Math.floor((q.time > 1e11 ? q.time / 1000 : q.time) * 1000)
          : now;

      const prevMeta = this.lastBrokerTickMeta.get(rawCode);
      const brokerPriceChanged = !prevMeta || prevMeta.bid !== bid || prevMeta.ask !== ask;
      if (!q.fromSnapshot && prevMeta) {
        if (timeMsc < prevMeta.timeMsc - (brokerPriceChanged ? 5000 : 1500)) continue;
        if (!brokerPriceChanged && prevMeta.timeMsc === timeMsc) continue;
      }

      const symMeta =
        symbols.find(
          (s) =>
            s.brokerSymbol === rawCode ||
            s.code === rawCode ||
            s.brokerSymbol?.toUpperCase() === rawCode.toUpperCase() ||
            s.code.toUpperCase() === rawCode.toUpperCase()
        ) || this.dynamicSymbols.get(`bq_broker_${rawCode}`);

      const primaryBrokerId = symMeta?.id || `bq_broker_${rawCode}`;
      const existingPrimary = this.tickers[primaryBrokerId];
      if (!q.fromSnapshot && existingPrimary?.verifiedLivePrice && existingPrimary.verifiedLivePrice > 0) {
        const jumpRatio = Math.abs(px - existingPrimary.verifiedLivePrice) / existingPrimary.verifiedLivePrice;
        if (jumpRatio > OUTLIER_JUMP_RATIO) {
          const outlierKey = `broker_${rawCode.toUpperCase()}`;
          const pending = this.pendingOutliers.get(outlierKey);
          const confirmed =
            pending &&
            now - pending.at <= 5000 &&
            Math.abs(px - pending.price) / Math.max(px, pending.price) <= 0.03;
          if (!confirmed) {
            this.pendingOutliers.set(outlierKey, { price: px, at: now });
            continue;
          }
          this.pendingOutliers.delete(outlierKey);
        } else {
          this.pendingOutliers.delete(`broker_${rawCode.toUpperCase()}`);
        }
      }

      this.lastBrokerTickMeta.set(rawCode, {
        timeMsc: prevMeta ? Math.max(prevMeta.timeMsc, timeMsc) : timeMsc,
        bid,
        ask,
      });

      const targetIds = new Set<string>();
      targetIds.add(`bq_broker_${rawCode}`);
      if (symMeta) {
        targetIds.add(symMeta.id);
      }
      const canonicalCode = resolveCanonicalSymbolCode(rawCode);
      if (canonicalCode) {
        const canonSym = ALL_SYMBOLS.find((s) => s.code.toUpperCase() === canonicalCode.toUpperCase());
        if (canonSym) {
          targetIds.add(canonSym.id);
        }
      }

      let roundedForSignal = px;
      for (const targetId of targetIds) {
        const dynSym = this.dynamicSymbols.get(targetId) || ALL_SYMBOLS.find((s) => s.id === targetId);
        const decimals =
          typeof q.digits === 'number' && q.digits >= 0 && q.digits <= 8
            ? q.digits
            : dynSym?.decimals ?? symMeta?.decimals ?? 2;
        const roundedPrice = Number(px.toFixed(decimals));
        if (targetId === primaryBrokerId || targetId === `bq_broker_${rawCode}`) {
          roundedForSignal = roundedPrice;
        }
        const existing = this.tickers[targetId];
        const prevPrice = existing?.price ?? roundedPrice;
        const open24h =
          existing?.open24h &&
          existing.open24h > 0 &&
          Math.abs((roundedPrice - existing.open24h) / existing.open24h) <= 0.12
            ? existing.open24h
            : roundedPrice;
        const changeAmount = roundedPrice - open24h;
        const change24h = open24h > 0 ? Number(((changeAmount / open24h) * 100).toFixed(2)) : 0;
        const direction: 'up' | 'down' | 'neutral' =
          roundedPrice > prevPrice ? 'up' : roundedPrice < prevPrice ? 'down' : existing?.direction || 'neutral';

        this.tickers[targetId] = {
          symbolId: targetId,
          price: roundedPrice,
          bid,
          ask,
          open24h,
          high24h: existing?.high24h ? Math.max(existing.high24h, roundedPrice) : roundedPrice,
          low24h: existing?.low24h ? Math.min(existing.low24h, roundedPrice) : roundedPrice,
          change24h,
          changeAmount,
          signal: change24h >= 0 ? 'Bullish' : 'Bearish',
          lastUpdated: now,
          liveLastUpdated: now,
          verifiedLivePrice: roundedPrice,
          verifiedLiveAt: now,
          verifiedQuoteTs: timeMsc > 0 ? timeMsc : now,
          isBrokerQuote: true,
          direction,
        };
        this.liveQuotedCodes.add(rawCode.toUpperCase());
        if (canonicalCode) {
          this.liveQuotedCodes.add(canonicalCode.toUpperCase());
        }
        changed = true;
      }

      if (this.signalImmediateListeners.size > 0) {
        const rawUpper = rawCode.toUpperCase();
        const canonUpper = canonicalCode ? canonicalCode.toUpperCase() : '';
        const watched = this.isSymbolCodeWatched(rawUpper) || Boolean(canonUpper && this.isSymbolCodeWatched(canonUpper));
        if (watched && !idleScheduler.getIsInteracting()) {
          const liveQuoteSnapshot: VerifiedLiveQuote = {
            price: roundedForSignal,
            updatedAt: now,
            quoteTs: timeMsc > 0 ? timeMsc : now,
            marketState: 'open',
            source: 'biquote_live',
          };
          const tickerSnapshot = this.tickers;
          this.signalImmediateListeners.forEach((listener) => {
            try {
              listener(rawUpper, liveQuoteSnapshot, tickerSnapshot);
              if (canonUpper && canonUpper !== rawUpper) {
                listener(canonUpper, liveQuoteSnapshot, tickerSnapshot);
              }
            } catch {
              // ignore
            }
          });
        }
      }
    }

    if (changed) {
      this.notifyListeners();
    }
  }

  public clearBrokerLiveQuotes(): void {
    let changed = false;
    this.brokerAuthorityMode = false;
    this.lastBrokerTickMeta.clear();
    for (const [id, ticker] of Object.entries(this.tickers)) {
      if (id.startsWith('bq_broker_')) {
        delete this.tickers[id];
        changed = true;
      } else if (ticker.isBrokerQuote) {
        this.tickers[id] = {
          ...ticker,
          isBrokerQuote: false,
          bid: undefined,
          ask: undefined,
        };
        changed = true;
      }
    }
    this.dynamicSymbols.clear();
    if (changed) {
      this.notifyListeners();
    }
  }

  public getVerifiedLiveQuote(symbolIdOrCode: string): VerifiedLiveQuote | null {
    const stripped = stripSymbolPrefixes(symbolIdOrCode);
    const cleanCode = stripped.toUpperCase();
    if (!cleanCode) return null;
    const canonicalCode = resolveCanonicalSymbolCode(cleanCode).toUpperCase();

    const direct =
      this.findBrokerTicker(symbolIdOrCode) ||
      this.tickers[symbolIdOrCode] ||
      this.tickers[`bq_${cleanCode}`] ||
      (canonicalCode ? this.tickers[`bq_${canonicalCode}`] : undefined);

    let resolved = direct;
    if (!resolved) {
      for (const dyn of this.dynamicSymbols.values()) {
        if (
          dyn.id === symbolIdOrCode ||
          dyn.code.toUpperCase() === cleanCode ||
          dyn.brokerSymbol?.toUpperCase() === cleanCode
        ) {
          resolved = this.tickers[dyn.id];
          if (resolved) break;
        }
      }
    }
    if (!resolved) {
      const sym = ALL_SYMBOLS.find(
        (s) => s.code.toUpperCase() === cleanCode || (canonicalCode && s.code.toUpperCase() === canonicalCode)
      );
      if (sym) resolved = this.tickers[sym.id];
    }

    if (!resolved) return null;
    if (
      !resolved.isBrokerQuote &&
      !this.liveQuotedCodes.has(cleanCode) &&
      !(canonicalCode && this.liveQuotedCodes.has(canonicalCode))
    ) {
      return null;
    }

    if (
      typeof resolved.verifiedLivePrice === 'number' &&
      Number.isFinite(resolved.verifiedLivePrice) &&
      resolved.verifiedLivePrice > 0 &&
      typeof resolved.verifiedLiveAt === 'number' &&
      resolved.verifiedLiveAt > 0
    ) {
      const normalizedQuoteTs = parseQuoteTimestampMs(resolved.verifiedQuoteTs ?? resolved.verifiedLiveAt);
      return {
        price: resolved.verifiedLivePrice,
        updatedAt: resolved.verifiedLiveAt,
        quoteTs: normalizedQuoteTs ?? resolved.verifiedLiveAt,
        marketState: 'open',
        source: 'biquote_live',
      };
    }
    return null;
  }

  public subscribeUsdIdr(listener: UsdIdrListener): () => void {
    this.usdIdrListeners.add(listener);
    if (this.hasLiveQuote('bq_USDIDR')) {
      const rate = this.tickers['bq_USDIDR']?.verifiedLivePrice ?? this.tickers['bq_USDIDR']?.price;
      if (typeof rate === 'number' && rate > 0) {
        try {
          listener(rate);
        } catch {
          // ignore
        }
      }
    }
    return () => {
      this.usdIdrListeners.delete(listener);
    };
  }

  private emitUsdIdrRate(rate: number) {
    if (!Number.isFinite(rate) || rate <= 0) return;
    this.usdIdrListeners.forEach((listener) => {
      try {
        listener(rate);
      } catch {
        // ignore
      }
    });
  }

  public getAllTickers(): Record<string, MarketTicker> {
    return { ...this.tickers };
  }

  /**
   * Synchronize active symbols + core FX conversion pairs with biquoteService singleton
   */
  private syncVisibleCodesWithBiquote() {
    const combined = Array.from(
      new Set([
        ...Array.from(this.activeVisibleCodes).map((c) => resolveCanonicalSymbolCode(c)),
        ...Array.from(this.watchedSignalCodes).map((c) => resolveCanonicalSymbolCode(c)),
        resolveCanonicalSymbolCode(this.activeChartCode),
        ...CONVERSION_CODES,
      ])
    ).filter(Boolean);
    biquoteService.setAdditionalSymbols(combined);
  }

  /**
   * Set active chart symbol (ensures real-time feed never pauses for the currently charted pair)
   */
  public setActiveChartSymbol(code: string) {
    if (!code) return;
    this.activeChartCode = stripSymbolPrefixes(code).toUpperCase();
    this.syncVisibleCodesWithBiquote();
  }

  /**
   * Dynamically sets the 10 visible symbols from the PairPage viewport.
   * Only these 10 visible symbols (plus the active chart symbol) are processed and polled.
   */
  public setActiveVisibleSymbols(codes: string[]) {
    const normalized = codes
      .map((c) => stripSymbolPrefixes(c).toUpperCase())
      .filter(Boolean);

    // Default to top 10 symbols if list is empty
    const finalCodes = normalized.length > 0
      ? normalized
      : BIQUOTE_SYMBOLS.slice(0, 10).map((s) => s.code.toUpperCase());

    // Check if identical to current set
    if (this.activeVisibleCodes.size === finalCodes.length) {
      let isSame = true;
      for (const c of finalCodes) {
        if (!this.activeVisibleCodes.has(c)) {
          isSame = false;
          break;
        }
      }
      if (isSame) return;
    }

    this.activeVisibleCodes = new Set(finalCodes);
    this.syncVisibleCodesWithBiquote();

    // Immediately fetch quotes for the newly visible pairs
    this.fetchActiveQuotesOnce();
  }

  public getActiveVisibleCodes(): string[] {
    return Array.from(this.activeVisibleCodes);
  }

  public setWatchedSignalSymbols(codes: string[]) {
    const normalized = Array.from(
      new Set(
        codes
          .map((c) => stripSymbolPrefixes(c).toUpperCase())
          .filter(Boolean)
      )
    );
    if (
      this.watchedSignalCodes.size === normalized.length &&
      normalized.every((c) => this.watchedSignalCodes.has(c))
    ) {
      return;
    }
    this.watchedSignalCodes = new Set(normalized);
    this.watchedCanonicalCodes = new Set(
      normalized.map((c) => resolveCanonicalSymbolCode(c).toUpperCase()).filter(Boolean)
    );
    this.syncVisibleCodesWithBiquote();
    const canonicalForBiquote = Array.from(this.watchedCanonicalCodes).filter(
      (canon) => !this.hasBrokerLiveQuoteForCode(canon)
    );
    if (canonicalForBiquote.length > 0) {
      this.fetchQuotesForCodes(canonicalForBiquote).catch(() => {});
    }
  }

  public async fetchWatchedSignalsOnce(): Promise<void> {
    const codes = Array.from(
      new Set([
        ...Array.from(this.watchedSignalCodes).map((c) => resolveCanonicalSymbolCode(c).toUpperCase()),
        ...Array.from(this.watchedCanonicalCodes),
      ])
    ).filter(Boolean);
    if (codes.length === 0) return;
    await this.fetchQuotesForCodes(codes);
  }

  private extractVerifiedQuoteFromPayload(
    quote: any,
    code: string,
    existing?: MarketTicker
  ): { price: number; quoteTs?: number } | null {
    if (!quote || typeof quote !== 'object') return null;
    if (quote.stale === true) return null;
    if (quote.marketState === 'closed') return null;
    if (typeof quote.quoteAgeSeconds === 'number' && quote.quoteAgeSeconds > MAX_QUOTE_AGE_SECONDS) {
      return null;
    }

    const bid = typeof quote.bid === 'number' && Number.isFinite(quote.bid) ? quote.bid : 0;
    const ask = typeof quote.ask === 'number' && Number.isFinite(quote.ask) ? quote.ask : 0;
    const mid = typeof quote.mid === 'number' && Number.isFinite(quote.mid) ? quote.mid : 0;
    const last = typeof quote.last === 'number' && Number.isFinite(quote.last) ? quote.last : 0;

    if (bid > 0 && ask > 0 && (ask < bid * 0.99 || (ask - bid) / bid > 0.1)) {
      return null;
    }

    const price =
      mid > 0
        ? mid
        : bid > 0 && ask > 0
          ? (bid + ask) / 2
          : bid > 0
            ? bid
            : last > 0
              ? last
              : 0;

    if (!Number.isFinite(price) || price <= 0) return null;

    // Anti-glitch outlier confirmation: reject sudden >12% single-tick jump unless confirmed on next tick within 5s
    const prevVerified = existing?.verifiedLivePrice;
    const now = Date.now();
    if (typeof prevVerified === 'number' && prevVerified > 0) {
      const jumpRatio = Math.abs(price - prevVerified) / prevVerified;
      if (jumpRatio > OUTLIER_JUMP_RATIO) {
        const pending = this.pendingOutliers.get(code);
        const matchesPending =
          pending &&
          now - pending.at <= 5000 &&
          Math.abs(price - pending.price) / Math.max(price, pending.price) <= 0.03;
        if (!matchesPending) {
          this.pendingOutliers.set(code, { price, at: now });
          return null;
        }
      }
      this.pendingOutliers.delete(code);
    }

    const parsedQuoteTs =
      parseQuoteTimestampMs(quote.lastQuoteAt) ??
      parseQuoteTimestampMs(quote.timestamp) ??
      parseQuoteTimestampMs(quote.time);

    // BiQuote live SignalR / HTTP payloads without explicit timestamp represent real-time arrival
    const quoteTs = parsedQuoteTs ?? now;

    return { price, quoteTs };
  }

  private handleIncomingTick(tick: BiquoteTick) {
    if (!tick || !tick.symbol) return;
    const code = String(tick.symbol).toUpperCase();

    // Strictly isolate MetaTrader broker authority mode from BiQuote ticks (preserve USDIDR conversion feed)
    if (this.brokerAuthorityMode && code !== 'USDIDR') {
      return;
    }

    // Process visible pairs, watched signal pairs (including canonical alias), active chart pair, and core BiQuote conversion pairs
    if (
      !this.activeVisibleCodes.has(code) &&
      !this.isSymbolCodeWatched(code) &&
      code !== this.activeChartCode &&
      !CONVERSION_CODES_SET.has(code)
    ) {
      return;
    }

    const sym = ALL_SYMBOLS.find((s) => s.code.toUpperCase() === code);
    if (!sym) return;

    const extracted = this.extractVerifiedQuoteFromPayload(tick, code, this.tickers[sym.id]);
    if (!extracted) return;

    this.liveQuotedCodes.add(code);
    const dayDiff = typeof tick.dayDiffPercent === 'number' ? tick.dayDiffPercent : undefined;
    const open24h = dayDiff !== undefined && !isNaN(dayDiff) ? extracted.price / (1 + dayDiff / 100) : undefined;
    this.applyVerifiedLiveQuote(sym.id, sym.code, extracted.price, extracted.quoteTs, open24h);
  }

  private applyVerifiedLiveQuote(
    symbolId: string,
    symbolCode: string,
    rawPrice: number,
    quoteTs?: number,
    explicitOpen24h?: number,
    explicitDayDiff?: number,
    explicitHigh?: number,
    explicitLow?: number
  ) {
    const existing = this.tickers[symbolId];
    if (!existing) return;

    const symConfig = ALL_SYMBOLS.find((s) => s.id === symbolId);
    const decimals = symConfig?.decimals ?? 2;
    const roundedPrice = Number(rawPrice.toFixed(decimals));
    if (!Number.isFinite(roundedPrice) || roundedPrice <= 0) return;

    const cleanCode = stripSymbolPrefixes(symbolCode).toUpperCase();
    this.liveQuotedCodes.add(cleanCode);

    const oldPrice = existing.verifiedLivePrice ?? existing.price;
    const direction: 'up' | 'down' | 'neutral' =
      roundedPrice > oldPrice ? 'up' : roundedPrice < oldPrice ? 'down' : existing.direction || 'neutral';

    let open =
      explicitOpen24h && explicitOpen24h > 0
        ? explicitOpen24h
        : existing.open24h > 0
          ? existing.open24h
          : roundedPrice;

    if (open > 0 && Math.abs((roundedPrice - open) / open) > 0.08) {
      const defaultChange = symConfig?.defaultChange || 0;
      open = roundedPrice / (1 + defaultChange / 100);
    }

    const changeAmount = roundedPrice - open;
    const change24h =
      typeof explicitDayDiff === 'number' && Number.isFinite(explicitDayDiff)
        ? Number(explicitDayDiff.toFixed(2))
        : open > 0
          ? Number(((changeAmount / open) * 100).toFixed(2))
          : existing.change24h;
    const signal: 'Bullish' | 'Bearish' = change24h >= 0 ? 'Bullish' : 'Bearish';
    const now = Date.now();
    const isWatched = this.isSymbolCodeWatched(cleanCode);

    const priceChanged = existing.verifiedLivePrice !== roundedPrice;
    const quoteTsChanged =
      typeof quoteTs === 'number' && quoteTs > 0 && quoteTs !== existing.verifiedQuoteTs;
    const needsHeartbeat =
      isWatched &&
      typeof quoteTs === 'number' &&
      quoteTs > 0 &&
      (!existing.verifiedLiveAt || now - existing.verifiedLiveAt >= 900);

    this.tickers[symbolId] = {
      ...existing,
      price: roundedPrice,
      open24h: open,
      direction,
      change24h,
      changeAmount,
      high24h: explicitHigh && explicitHigh > 0 ? explicitHigh : Math.max(existing.high24h, roundedPrice),
      low24h: explicitLow && explicitLow > 0 ? explicitLow : Math.min(existing.low24h, roundedPrice),
      signal,
      lastUpdated: now,
      liveLastUpdated: now,
      verifiedLivePrice: roundedPrice,
      verifiedLiveAt: now,
      verifiedQuoteTs: typeof quoteTs === 'number' && quoteTs > 0 ? quoteTs : undefined,
    };

    if (symbolId === 'bq_USDIDR' && priceChanged) {
      this.emitUsdIdrRate(roundedPrice);
    }

    if ((priceChanged || quoteTsChanged || needsHeartbeat) && this.signalImmediateListeners.size > 0 && isWatched) {
      const liveQuoteSnapshot: VerifiedLiveQuote = {
        price: roundedPrice,
        updatedAt: now,
        quoteTs: typeof quoteTs === 'number' && quoteTs > 0 ? quoteTs : now,
        marketState: 'open',
        source: 'biquote_live',
      };
      const tickerSnapshot = { ...this.tickers };
      this.signalImmediateListeners.forEach((listener) => {
        try {
          listener(cleanCode, liveQuoteSnapshot, tickerSnapshot);
        } catch {
          // ignore
        }
      });
    }

    if (priceChanged || quoteTsChanged || needsHeartbeat) {
      this.notifyListeners();
    }
  }

  /**
   * Periodically queries Biquote latest quotes when UI or USDIDR rate listeners are active
   */
  private startBiquotePoll() {
    if (this.biquotePollTimer) clearInterval(this.biquotePollTimer);
    let lastPollTickMs = 0;

    this.biquotePollTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const now = Date.now();
      const pollIntervalMs = this.watchedSignalCodes.size > 0 ? 1500 : 3000;
      if (now - lastPollTickMs < pollIntervalMs - 80) {
        return;
      }
      lastPollTickMs = now;
      if (this.listeners.size > 0) {
        void this.fetchActiveQuotesOnce();
      } else if (this.usdIdrListeners.size > 0) {
        if (now - this.lastConversionFetchAt >= 10000) {
          void this.fetchConversionRatesOnce(['USDIDR']);
        }
      }
    }, 1500);
  }

  public async fetchConversionRatesOnce(codes: string[] = [...CONVERSION_CODES]): Promise<void> {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const cleanCodes = Array.from(
      new Set(codes.map((c) => c.replace(/^bq_/i, '').toUpperCase().trim()).filter(Boolean))
    );
    if (cleanCodes.length === 0) return;

    this.lastConversionFetchAt = Date.now();
    await this.fetchQuotesForCodes(cleanCodes);

    // Direct single-quote fallback if USDIDR was requested and still missing a live quote
    if (cleanCodes.includes('USDIDR') && !this.hasLiveQuote('bq_USDIDR')) {
      try {
        let tick: BiquoteTick | null = null;
        try {
          const res = await fetch('https://biquote.io/api/USDIDR', { signal: AbortSignal.timeout(3000) });
          if (res.ok) tick = await res.json();
        } catch {
          const resP = await fetch('/api/biquote/quote?symbol=USDIDR', { signal: AbortSignal.timeout(3000) });
          if (resP.ok) tick = await resP.json();
        }
        if (tick) {
          this.handleIncomingTick({ ...tick, symbol: tick.symbol || 'USDIDR' });
        }
      } catch {
        // ignore
      }
    }
  }

  private async fetchActiveQuotesOnce() {
    if (this.listeners.size === 0) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

    const targetCodes = Array.from(
      new Set([
        ...Array.from(this.activeVisibleCodes),
        ...Array.from(this.watchedSignalCodes),
        this.activeChartCode,
        ...CONVERSION_CODES,
      ])
    );
    if (targetCodes.length === 0) return;

    this.lastConversionFetchAt = Date.now();
    await this.fetchQuotesForCodes(targetCodes);
  }

  private async fetchQuotesForCodes(targetCodes: string[]): Promise<void> {
    if (targetCodes.length === 0 || this.isQuotesFetchInFlight) return;
    this.isQuotesFetchInFlight = true;

    try {
      const params = targetCodes.map((c) => `symbols=${encodeURIComponent(c)}`).join('&');
      const directUrl = `https://biquote.io/api/latest?${params}`;
      const proxyUrl = `/api/biquote/latest?${params}`;
      const skipDirect = this.directLatestFailedAt > 0 && Date.now() - this.directLatestFailedAt < 30_000;

      let data: Record<string, any> | null = null;
      if (!skipDirect) {
        try {
          const res = await fetch(directUrl, { signal: AbortSignal.timeout(1500), cache: 'no-store' });
          if (res.ok) {
            this.directLatestFailedAt = 0;
            data = await res.json();
          } else {
            this.directLatestFailedAt = Date.now();
          }
        } catch {
          this.directLatestFailedAt = Date.now();
        }
      }

      if (!data) {
        try {
          const resP = await fetch(proxyUrl, { signal: AbortSignal.timeout(1800), cache: 'no-store' });
          if (resP.ok) {
            data = await resP.json();
          }
        } catch {
          // ignore
        }
      }

      if (data && typeof data === 'object') {
        for (const code of targetCodes) {
          if (this.brokerAuthorityMode && code !== 'USDIDR') {
            continue;
          }
          const quote = data[code];
          if (!quote) continue;

          const sym = ALL_SYMBOLS.find((s) => s.code.toUpperCase() === code);
          if (!sym) continue;

          const extracted = this.extractVerifiedQuoteFromPayload(quote, code, this.tickers[sym.id]);
          if (!extracted) continue;

          const dayDiff = typeof quote.dayDiffPercent === 'number' && !isNaN(quote.dayDiffPercent)
            ? quote.dayDiffPercent
            : undefined;
          const open24h = dayDiff !== undefined ? extracted.price / (1 + dayDiff / 100) : undefined;
          const high = typeof quote.high === 'number' && quote.high > 0 ? quote.high : undefined;
          const low = typeof quote.low === 'number' && quote.low > 0 ? quote.low : undefined;

          this.applyVerifiedLiveQuote(
            sym.id,
            sym.code,
            extracted.price,
            extracted.quoteTs,
            open24h,
            dayDiff,
            high,
            low
          );
        }
      }
    } catch {
      // ignore
    } finally {
      this.isQuotesFetchInFlight = false;
    }
  }

  public updateSymbolDailyStats(symbolId: string, price: number, open24h: number, high24h?: number, low24h?: number) {
    const existing = this.tickers[symbolId];
    if (!existing) return;

    const symConfig = ALL_SYMBOLS.find((s) => s.id === symbolId);
    const decimals = symConfig?.decimals ?? 2;
    const hasVerified = typeof existing.verifiedLivePrice === 'number' && existing.verifiedLivePrice > 0;

    // Never let cached candle stats overwrite an already-live BiQuote price
    const effectivePrice = hasVerified
      ? existing.verifiedLivePrice!
      : Number((typeof price === 'number' && !isNaN(price) ? price : (existing.price ?? 0)).toFixed(decimals));

    const oldPrice = existing.price;
    const direction: 'up' | 'down' | 'neutral' =
      effectivePrice > oldPrice ? 'up' : effectivePrice < oldPrice ? 'down' : existing.direction || 'neutral';

    let safeOpen = open24h > 0 ? open24h : existing.open24h > 0 ? existing.open24h : effectivePrice;

    // Sanity check: prevent wild scale mismatch
    if (safeOpen > 0 && Math.abs((effectivePrice - safeOpen) / safeOpen) > 0.08) {
      const defaultChange = symConfig?.defaultChange || 0;
      safeOpen = effectivePrice / (1 + defaultChange / 100);
    }

    const changeAmount = effectivePrice - safeOpen;
    const change24h = safeOpen > 0 ? Number(((changeAmount / safeOpen) * 100).toFixed(2)) : existing.change24h;
    const signal: 'Bullish' | 'Bearish' = change24h >= 0 ? 'Bullish' : 'Bearish';

    if (
      existing.price === effectivePrice &&
      existing.open24h === safeOpen &&
      existing.change24h === change24h &&
      existing.signal === signal
    ) {
      return;
    }

    this.tickers[symbolId] = {
      ...existing,
      price: effectivePrice,
      open24h: safeOpen,
      direction,
      change24h,
      changeAmount,
      high24h: high24h ? Math.max(existing.high24h, high24h, effectivePrice) : Math.max(existing.high24h, effectivePrice),
      low24h: low24h ? Math.min(existing.low24h, low24h, effectivePrice) : Math.min(existing.low24h, effectivePrice),
      signal,
      lastUpdated: Date.now(),
    };

    this.notifyListeners();
  }

  public updateSymbolPrice(
    symbolId: string,
    newPrice: number,
    explicitOpen24h?: number,
    _isVerifiedLive = false
  ) {
    const existing = this.tickers[symbolId];
    if (!existing) return;

    // Never allow non-BiQuote chart/cache updates to overwrite a verified live quote
    if (typeof existing.verifiedLivePrice === 'number' && existing.verifiedLivePrice > 0) {
      return;
    }

    const symConfig = ALL_SYMBOLS.find((s) => s.id === symbolId);
    const decimals = symConfig?.decimals ?? 2;
    const safePrice = typeof newPrice === 'number' && !isNaN(newPrice) ? newPrice : (existing.price ?? 0);
    const roundedPrice = Number(safePrice.toFixed(decimals));
    if (!Number.isFinite(roundedPrice) || roundedPrice <= 0) return;

    const oldPrice = existing.price;
    const direction: 'up' | 'down' | 'neutral' =
      roundedPrice > oldPrice ? 'up' : roundedPrice < oldPrice ? 'down' : existing.direction || 'neutral';

    let open = (explicitOpen24h && explicitOpen24h > 0)
      ? explicitOpen24h
      : existing.open24h > 0
      ? existing.open24h
      : oldPrice;

    // Reject abnormal price scale mismatch jumps (e.g. index/crypto baseline drift)
    if (open > 0 && Math.abs((roundedPrice - open) / open) > 0.08) {
      const defaultChange = symConfig?.defaultChange || 0;
      open = roundedPrice / (1 + defaultChange / 100);
    }

    const changeAmount = roundedPrice - open;
    const change24h = open > 0 ? Number(((changeAmount / open) * 100).toFixed(2)) : existing.change24h;
    const signal: 'Bullish' | 'Bearish' = change24h >= 0 ? 'Bullish' : 'Bearish';

    if (
      existing.price === roundedPrice &&
      existing.open24h === open &&
      existing.change24h === change24h &&
      existing.signal === signal
    ) {
      return;
    }

    this.tickers[symbolId] = {
      ...existing,
      price: roundedPrice,
      open24h: open,
      direction,
      change24h,
      changeAmount,
      high24h: Math.max(existing.high24h, roundedPrice),
      low24h: Math.min(existing.low24h, roundedPrice),
      signal,
      lastUpdated: Date.now(),
    };

    this.notifyListeners();
  }

  private notifyTimerId: number | null = null;

  private flushListeners() {
    this.pendingNotify = false;
    this.lastNotifyAtMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (this.listeners.size === 0) return;
    const snapshot = { ...this.tickers };
    this.listeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch {
        // ignore callback error
      }
    });
  }

  private scheduleNotifyFlush(delayMs: number) {
    if (this.notifyTimerId !== null || this.notifyRafId !== null) return;
    if (typeof window === 'undefined') {
      this.flushListeners();
      return;
    }
    this.notifyTimerId = window.setTimeout(() => {
      this.notifyTimerId = null;
      if (!this.pendingNotify) return;
      if (idleScheduler.getIsInteracting()) {
        // Keep scrolling, tapping, and animations 100% fluid on low-RAM Android
        this.scheduleNotifyFlush(90);
        return;
      }
      this.notifyRafId = window.requestAnimationFrame(() => {
        this.notifyRafId = null;
        if (this.pendingNotify) {
          this.flushListeners();
        }
      });
    }, Math.max(0, delayMs));
  }

  private notifyListeners() {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const MIN_REACT_NOTIFY_MS = 120;
    const elapsed = now - this.lastNotifyAtMs;
    if (
      !idleScheduler.getIsInteracting() &&
      this.notifyTimerId === null &&
      this.notifyRafId === null &&
      elapsed >= MIN_REACT_NOTIFY_MS
    ) {
      this.flushListeners();
      return;
    }
    this.pendingNotify = true;
    this.scheduleNotifyFlush(
      idleScheduler.getIsInteracting() ? 90 : Math.max(16, MIN_REACT_NOTIFY_MS - elapsed)
    );
  }
}

export const marketPriceService = new MarketPriceService();
