import { ALL_SYMBOLS, resolveCanonicalSymbolCode } from '../constants/symbols';
import { getSymbolPipInfo } from '../utils/formatters';

export type TrackedSignalSide = 'BUY' | 'SELL';
export type TrackedSignalStatus = 'pending' | 'running' | 'tp' | 'sl';
export type SignalVerificationSource = 'live_tick' | 'candle_1m';

export interface TrackedSignalPayload {
  symbolId: string;
  symbolCode: string;
  side: TrackedSignalSide;
  entry: number;
  sl: number;
  tp: number;
  slPips: number;
  tpPips: number;
  decimals: number;
  initialStatus?: 'pending' | 'running';
}

export interface TrackedSignalState {
  status: TrackedSignalStatus;
  activatedAt?: string;
  closedAt?: string;
  resultPips?: number;
  hitPrice?: number;
  verifiedBy?: SignalVerificationSource;
}

export interface SignalLiveQuoteSnapshot {
  price: number;
  quoteTs?: number;
  updatedAt?: number;
  marketState?: string;
  source?: 'biquote_live' | 'chart_live' | 'backend_live';
}

export interface SignalCandleBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export type SignalTrackerReasonCode =
  | 'already_final'
  | 'invalid_signal_or_creation_time'
  | 'market_closed'
  | 'missing_live_quote'
  | 'stale_live_quote'
  | 'invalid_quote_price'
  | 'missing_quote_timestamp'
  | 'quote_before_creation'
  | 'baseline_quote_unchanged'
  | 'duplicate_tick_same_price'
  | 'waiting_entry_touch'
  | 'price_before_activation'
  | 'price_within_sl_tp_range'
  | 'transitioned_running'
  | 'transitioned_tp'
  | 'transitioned_sl'
  | 'candle_fallback_no_bars'
  | 'candle_fallback_waiting_close'
  | 'ambiguous_candle_both_sl_tp'
  | 'candle_no_transition'
  | 'backend_sync_rejected'
  | 'waiting_session_connection';

export interface SignalDiagnosticLog {
  timestampIso: string;
  signalKey: string;
  symbolCode: string;
  side: TrackedSignalSide;
  currentStatus: TrackedSignalStatus;
  nextStatus?: TrackedSignalStatus;
  reasonCode: SignalTrackerReasonCode;
  reasonDetail: string;
  livePrice?: number;
  quoteTsIso?: string;
  source?: string;
}

export interface SignalTickEvaluationResult {
  nextState: TrackedSignalState | null;
  shouldRecordPrice: boolean;
  effectiveQuoteTs?: number;
  reasonCode: SignalTrackerReasonCode;
  reasonDetail: string;
}

export interface SignalCandleEvaluationResult {
  nextState: TrackedSignalState | null;
  reasonCode: SignalTrackerReasonCode;
  reasonDetail: string;
}

const MAX_QUOTE_AGE_MS = 90_000;
const CLOCK_SKEW_TOLERANCE_MS = 5_000;
const MAX_DIAGNOSTIC_LOGS = 200;

const diagnosticLogs: SignalDiagnosticLog[] = [];
const lastDiagnosticEmitAt = new Map<string, number>();

export function normalizeSignalSymbolCode(symbolIdOrCode: string): string {
  const stripped = (symbolIdOrCode || '')
    .replace(/^bq_broker_/i, '')
    .replace(/^bq_/i, '')
    .replace(/^broker_/i, '')
    .toUpperCase()
    .trim();
  if (!stripped) return '';
  return resolveCanonicalSymbolCode(stripped) || stripped;
}

export function getSignalPipMeta(
  symbolCode: string,
  symbolId?: string,
  referencePrice?: number
): { pipSize: number; pipLabel: 'pips' | 'pts' } {
  const cleanCode = normalizeSignalSymbolCode(symbolCode);
  const meta = ALL_SYMBOLS.find(
    (s) => (symbolId && s.id === symbolId) || s.code.toUpperCase() === cleanCode
  );
  const dec = meta?.decimals ?? 2;
  const cat = meta?.category;
  const refPx =
    typeof referencePrice === 'number' && Number.isFinite(referencePrice) && referencePrice > 0
      ? referencePrice
      : meta?.defaultPrice;
  const info = getSymbolPipInfo(dec, meta?.id || cleanCode, cat, refPx);
  return {
    pipSize: info.pipSize > 0 ? info.pipSize : 0.0001,
    pipLabel: info.pipLabel || 'pips',
  };
}

export function getSignalPipSize(
  symbolCode: string,
  symbolId?: string,
  referencePrice?: number
): number {
  return getSignalPipMeta(symbolCode, symbolId, referencePrice).pipSize;
}

export function parseQuoteTimestampMs(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  // Handle MT5 dot-date format: "2026.11.26 13:41:28" (UTC)
  const mt5Match = trimmed.match(/^(\d{4})\.(\d{2})\.(\d{2})\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (mt5Match) {
    const iso = `${mt5Match[1]}-${mt5Match[2]}-${mt5Match[3]}T${mt5Match[4]}:${mt5Match[5]}:${mt5Match[6]}Z`;
    const parsed = Date.parse(iso);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  }

  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export function signalStateRank(status?: string): number {
  if (status === 'tp' || status === 'sl') return 2;
  if (status === 'running') return 1;
  return 0;
}

export function isTerminalSignalStatus(status?: string): boolean {
  return status === 'tp' || status === 'sl';
}

export function normalizeSignalLifecycleState(raw: unknown): TrackedSignalState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const status =
    obj.status === 'tp' || obj.status === 'sl' || obj.status === 'running' || obj.status === 'pending'
      ? obj.status
      : null;
  if (!status) return undefined;
  const resultPipsRaw = Number(obj.resultPips);
  const hitPriceRaw = Number(obj.hitPrice);
  const verifiedBy =
    obj.verifiedBy === 'live_tick' || obj.verifiedBy === 'candle_1m'
      ? obj.verifiedBy
      : undefined;
  return {
    status,
    activatedAt:
      typeof obj.activatedAt === 'string' && !Number.isNaN(Date.parse(obj.activatedAt))
        ? obj.activatedAt
        : undefined,
    closedAt:
      typeof obj.closedAt === 'string' && !Number.isNaN(Date.parse(obj.closedAt))
        ? obj.closedAt
        : undefined,
    resultPips: Number.isFinite(resultPipsRaw) ? Number(resultPipsRaw.toFixed(1)) : undefined,
    hitPrice: Number.isFinite(hitPriceRaw) && hitPriceRaw > 0 ? hitPriceRaw : undefined,
    verifiedBy,
  };
}

/**
 * Merges two signal states while strictly preserving finality:
 * Once a signal reaches TP or SL, it can NEVER revert back to RUNNING or PENDING.
 */
export function mergeHigherSignalState(
  a?: TrackedSignalState,
  b?: TrackedSignalState
): TrackedSignalState | undefined {
  if (!a) return b;
  if (!b) return a;
  const ra = signalStateRank(a.status);
  const rb = signalStateRank(b.status);
  if (ra >= 2) {
    return a;
  }
  if (rb >= 2) {
    return {
      ...b,
      activatedAt: b.activatedAt || a.activatedAt,
    };
  }
  if (rb > ra) {
    return {
      ...b,
      activatedAt: b.activatedAt || a.activatedAt,
    };
  }
  if (ra > rb) {
    return {
      ...a,
      activatedAt: a.activatedAt || b.activatedAt,
    };
  }
  return {
    ...a,
    activatedAt: a.activatedAt || b.activatedAt,
    closedAt: a.closedAt || b.closedAt,
    resultPips: typeof a.resultPips === 'number' ? a.resultPips : b.resultPips,
    hitPrice: typeof a.hitPrice === 'number' ? a.hitPrice : b.hitPrice,
    verifiedBy: a.verifiedBy || b.verifiedBy,
  };
}

export function isVerifiedRunningSignalState(
  state: TrackedSignalState | undefined,
  createdAtIso?: string
): boolean {
  if (!state || state.status !== 'running') return false;
  const activatedMs = state.activatedAt ? Date.parse(state.activatedAt) : NaN;
  if (!Number.isFinite(activatedMs) || activatedMs <= 0) return false;
  if (createdAtIso) {
    const createdMs = Date.parse(createdAtIso);
    if (Number.isFinite(createdMs) && createdMs > 0) {
      return activatedMs >= createdMs - CLOCK_SKEW_TOLERANCE_MS;
    }
  }
  return true;
}

export function isVerifiedTerminalSignalState(
  state: TrackedSignalState | undefined,
  signal?: TrackedSignalPayload,
  createdAtIso?: string
): boolean {
  if (!state) return false;
  if (state.status === 'pending') return true;
  if (state.status === 'running') {
    return isVerifiedRunningSignalState(state, createdAtIso);
  }
  if (state.status !== 'tp' && state.status !== 'sl') return false;
  if (state.verifiedBy !== 'live_tick' && state.verifiedBy !== 'candle_1m') return false;
  if (typeof state.hitPrice !== 'number' || !Number.isFinite(state.hitPrice) || state.hitPrice <= 0) {
    return false;
  }
  if (typeof state.resultPips === 'number') {
    if (state.status === 'tp' && state.resultPips < 0) return false;
    if (state.status === 'sl' && state.resultPips > 0) return false;
  }
  const closedMs = state.closedAt ? Date.parse(state.closedAt) : NaN;
  const activatedMs = state.activatedAt ? Date.parse(state.activatedAt) : NaN;
  const createdMs = createdAtIso ? Date.parse(createdAtIso) : NaN;
  if (!Number.isFinite(closedMs) || !Number.isFinite(activatedMs)) {
    return false;
  }
  if (closedMs <= activatedMs) {
    return false;
  }
  if (Number.isFinite(createdMs) && (closedMs <= createdMs || activatedMs < createdMs - CLOCK_SKEW_TOLERANCE_MS)) {
    return false;
  }
  if (signal) {
    if (state.status === 'tp') {
      return signal.side === 'BUY' ? state.hitPrice >= signal.tp : state.hitPrice <= signal.tp;
    }
    return signal.side === 'BUY' ? state.hitPrice <= signal.sl : state.hitPrice >= signal.sl;
  }
  return true;
}

export function recordSignalDiagnostic(entry: Omit<SignalDiagnosticLog, 'timestampIso'>): void {
  const isTransition =
    entry.reasonCode === 'transitioned_running' ||
    entry.reasonCode === 'transitioned_tp' ||
    entry.reasonCode === 'transitioned_sl' ||
    entry.reasonCode === 'backend_sync_rejected';

  const now = Date.now();
  const dedupKey = `${entry.signalKey}|${entry.currentStatus}|${entry.reasonCode}`;
  const lastAt = lastDiagnosticEmitAt.get(dedupKey) || 0;
  // Throttle identical non-transition diagnostic logs to once per 15s per signal+reason
  if (!isTransition && now - lastAt < 15_000) {
    return;
  }
  lastDiagnosticEmitAt.set(dedupKey, now);
  if (lastDiagnosticEmitAt.size > 400) {
    const oldestKey = lastDiagnosticEmitAt.keys().next().value;
    if (oldestKey) lastDiagnosticEmitAt.delete(oldestKey);
  }

  const logItem: SignalDiagnosticLog = {
    ...entry,
    timestampIso: new Date(now).toISOString(),
  };

  diagnosticLogs.push(logItem);
  if (diagnosticLogs.length > MAX_DIAGNOSTIC_LOGS) {
    diagnosticLogs.splice(0, diagnosticLogs.length - MAX_DIAGNOSTIC_LOGS);
  }

  const pxStr = typeof entry.livePrice === 'number' ? ` price=${entry.livePrice}` : '';
  const tsStr = entry.quoteTsIso ? ` quoteTs=${entry.quoteTsIso}` : '';
  const srcStr = entry.source ? ` src=${entry.source}` : '';
  const msg = `[SignalTracker] ${entry.symbolCode} ${entry.side} (${entry.signalKey}) status=${entry.currentStatus}${
    entry.nextStatus ? `->${entry.nextStatus}` : ''
  } reason=${entry.reasonCode}${pxStr}${tsStr}${srcStr} :: ${entry.reasonDetail}`;

  if (entry.reasonCode === 'backend_sync_rejected') {
    console.warn(msg);
  } else if (isTransition) {
    console.info(msg);
  } else {
    console.debug(msg);
  }
}

export function getSignalTrackerLogs(signalKey?: string): SignalDiagnosticLog[] {
  if (!signalKey) return [...diagnosticLogs];
  return diagnosticLogs.filter((l) => l.signalKey === signalKey);
}

export function clearSignalTrackerLogs(): void {
  diagnosticLogs.length = 0;
  lastDiagnosticEmitAt.clear();
}

/**
 * Evaluates a live price snapshot against a signal's current lifecycle state.
 * Uses the exact displayed LIVE price snapshot and enforces post-creation
 * timestamp + price proof without freezing on 1-second broker timestamp truncation.
 */
export function evaluateSignalLiveTick(params: {
  signal: TrackedSignalPayload;
  currentState: TrackedSignalState;
  createdAtIso: string;
  tick: SignalLiveQuoteSnapshot | null;
  pipSize: number;
  nowMs?: number;
  baselineQuoteTs?: number;
  baselinePrice?: number;
  lastEvaluatedTickTs?: number;
  lastEvaluatedPrice?: number;
  prevPrice?: number;
  activatedTickTs?: number;
}): SignalTickEvaluationResult {
  const {
    signal,
    currentState,
    createdAtIso,
    tick,
    pipSize,
    nowMs = Date.now(),
    baselineQuoteTs,
    baselinePrice,
    lastEvaluatedTickTs,
    lastEvaluatedPrice,
    prevPrice,
    activatedTickTs,
  } = params;

  if (currentState.status === 'tp' || currentState.status === 'sl') {
    return {
      nextState: null,
      shouldRecordPrice: false,
      reasonCode: 'already_final',
      reasonDetail: `Status sudah final (${currentState.status.toUpperCase()}) dan bersifat permanen.`,
    };
  }

  const createdMs = Date.parse(createdAtIso);
  if (
    !signal ||
    !Number.isFinite(signal.entry) ||
    signal.entry <= 0 ||
    !Number.isFinite(signal.sl) ||
    signal.sl <= 0 ||
    !Number.isFinite(signal.tp) ||
    signal.tp <= 0 ||
    !Number.isFinite(createdMs) ||
    createdMs <= 0
  ) {
    return {
      nextState: null,
      shouldRecordPrice: false,
      reasonCode: 'invalid_signal_or_creation_time',
      reasonDetail: 'Payload sinyal atau timestamp pembuatan sinyal tidak valid.',
    };
  }

  if (!tick) {
    return {
      nextState: null,
      shouldRecordPrice: false,
      reasonCode: 'missing_live_quote',
      reasonDetail: 'Harga LIVE belum tersedia; menunggu feed realtime atau fallback candle 1 menit.',
    };
  }

  if (tick.marketState === 'closed') {
    return {
      nextState: null,
      shouldRecordPrice: false,
      reasonCode: 'market_closed',
      reasonDetail: 'Market sedang tutup (marketState=closed); evaluasi tick dihentikan.',
    };
  }

  if (!Number.isFinite(tick.price) || tick.price <= 0) {
    return {
      nextState: null,
      shouldRecordPrice: false,
      reasonCode: 'invalid_quote_price',
      reasonDetail: `Harga tick tidak valid (${String(tick.price)}).`,
    };
  }

  const parsedQuoteTs = parseQuoteTimestampMs(tick.quoteTs);
  const parsedUpdatedAt = parseQuoteTimestampMs(tick.updatedAt);

  if (parsedUpdatedAt && parsedUpdatedAt > 0 && nowMs - parsedUpdatedAt > MAX_QUOTE_AGE_MS) {
    return {
      nextState: null,
      shouldRecordPrice: false,
      reasonCode: 'stale_live_quote',
      reasonDetail: `Harga LIVE kedaluwarsa (${Math.round((nowMs - parsedUpdatedAt) / 1000)} dtk tanpa pembaruan).`,
    };
  }

  let effectiveQuoteTs =
    parsedQuoteTs && parsedQuoteTs > 0
      ? parsedQuoteTs
      : parsedUpdatedAt && parsedUpdatedAt > 0
        ? parsedUpdatedAt
        : 0;

  if (!Number.isFinite(effectiveQuoteTs) || effectiveQuoteTs <= 0) {
    return {
      nextState: null,
      shouldRecordPrice: false,
      reasonCode: 'missing_quote_timestamp',
      reasonDetail: 'Timestamp quote LIVE tidak tersedia untuk validasi anti-false-trigger.',
    };
  }

  // Strictly block historical quotes generated before signal creation,
  // while allowing a live feed whose updatedAt is strictly post-creation in a quiet market
  if (effectiveQuoteTs < createdMs - CLOCK_SKEW_TOLERANCE_MS) {
    if (
      parsedUpdatedAt &&
      parsedUpdatedAt >= createdMs + 1_000 &&
      effectiveQuoteTs >= createdMs - 30_000
    ) {
      effectiveQuoteTs = Math.max(effectiveQuoteTs, createdMs + 1);
    } else {
      return {
        nextState: null,
        shouldRecordPrice: false,
        effectiveQuoteTs,
        reasonCode: 'quote_before_creation',
        reasonDetail: `Timestamp quote (${new Date(effectiveQuoteTs).toISOString()}) mendahului waktu pembuatan sinyal (${createdAtIso}).`,
      };
    }
  }

  const safePip = pipSize > 0 ? pipSize : 0.0001;
  const entryTolerance = Math.max(safePip * 2.5, signal.entry * 0.0001);
  const normBaselineTs = parseQuoteTimestampMs(baselineQuoteTs);
  const normLastEvalTs = parseQuoteTimestampMs(lastEvaluatedTickTs);
  const normActivatedTickTs = parseQuoteTimestampMs(activatedTickTs);

  // Block quotes older than creation baseline, or identical pre-existing baseline snapshot
  // (unless live price has remained at entry >= 1s post-creation on an active feed)
  if (normBaselineTs && normBaselineTs > 0) {
    if (effectiveQuoteTs < normBaselineTs) {
      return {
        nextState: null,
        shouldRecordPrice: false,
        effectiveQuoteTs,
        reasonCode: 'quote_before_creation',
        reasonDetail: 'Timestamp quote lebih lama dari snapshot harga awal saat sinyal dikirim.',
      };
    }
    const isHoldingAtEntryPostCreation =
      currentState.status === 'pending' &&
      Boolean(parsedUpdatedAt && parsedUpdatedAt >= createdMs + 1_000) &&
      Math.abs(tick.price - signal.entry) <= entryTolerance;

    if (
      effectiveQuoteTs === normBaselineTs &&
      typeof baselinePrice === 'number' &&
      tick.price === baselinePrice &&
      !isHoldingAtEntryPostCreation
    ) {
      return {
        nextState: null,
        shouldRecordPrice: false,
        effectiveQuoteTs,
        reasonCode: 'baseline_quote_unchanged',
        reasonDetail: `Snapshot harga (${tick.price}) masih sama dengan baseline saat sinyal dikirim.`,
      };
    }
  } else if (
    effectiveQuoteTs <= createdMs &&
    (!parsedUpdatedAt || parsedUpdatedAt <= createdMs + 500)
  ) {
    return {
      nextState: null,
      shouldRecordPrice: false,
      effectiveQuoteTs,
      reasonCode: 'quote_before_creation',
      reasonDetail: `Menunggu tick baru setelah waktu pembuatan sinyal (${createdAtIso}).`,
    };
  }

  // Skip older ticks or exact duplicate (timestamp + price), while ALLOWING new prices inside the same 1s BiQuote bucket
  if (normLastEvalTs && normLastEvalTs > 0) {
    if (effectiveQuoteTs < normLastEvalTs) {
      return {
        nextState: null,
        shouldRecordPrice: false,
        effectiveQuoteTs,
        reasonCode: 'quote_before_creation',
        reasonDetail: 'Tick lebih lama dari tick terakhir yang sudah dievaluasi.',
      };
    }
    const allowDuplicateHoldCheck =
      currentState.status === 'pending' &&
      Boolean(parsedUpdatedAt && parsedUpdatedAt >= createdMs + 1_000) &&
      Math.abs(tick.price - signal.entry) <= entryTolerance;

    if (
      effectiveQuoteTs === normLastEvalTs &&
      typeof lastEvaluatedPrice === 'number' &&
      tick.price === lastEvaluatedPrice &&
      !allowDuplicateHoldCheck
    ) {
      return {
        nextState: null,
        shouldRecordPrice: false,
        effectiveQuoteTs,
        reasonCode: 'duplicate_tick_same_price',
        reasonDetail: `Harga ${tick.price} belum berubah pada timestamp tick yang sama.`,
      };
    }
  }

  if (currentState.status === 'pending') {
    const nearEntry = Math.abs(tick.price - signal.entry) <= entryTolerance;
    const nearBaselineEntry =
      typeof baselinePrice === 'number' &&
      Number.isFinite(baselinePrice) &&
      baselinePrice > 0 &&
      Math.abs(baselinePrice - signal.entry) <= entryTolerance;
    const crossedEntry =
      typeof prevPrice === 'number' &&
      Number.isFinite(prevPrice) &&
      prevPrice > 0 &&
      ((prevPrice <= signal.entry && tick.price >= signal.entry) ||
        (prevPrice >= signal.entry && tick.price <= signal.entry));

    if (nearEntry || crossedEntry || nearBaselineEntry) {
      const activationMs = Math.max(effectiveQuoteTs, createdMs + 1);
      return {
        nextState: {
          status: 'running',
          activatedAt: new Date(activationMs).toISOString(),
          hitPrice: tick.price,
          verifiedBy: 'live_tick',
        },
        shouldRecordPrice: true,
        effectiveQuoteTs,
        reasonCode: 'transitioned_running',
        reasonDetail: `Entry ${signal.entry} tersentuh oleh harga LIVE ${tick.price}; status berubah ke BERJALAN.`,
      };
    }

    return {
      nextState: null,
      shouldRecordPrice: true,
      effectiveQuoteTs,
      reasonCode: 'waiting_entry_touch',
      reasonDetail: `Menunggu harga LIVE ${tick.price} menyentuh entry ${signal.entry} (toleransi ±${entryTolerance.toFixed(
        Math.min(6, signal.decimals + 1)
      )}).`,
    };
  }

  // currentState.status === 'running'
  const rawActivatedMs = currentState.activatedAt ? Date.parse(currentState.activatedAt) : NaN;
  const activatedMs =
    Number.isFinite(rawActivatedMs) && rawActivatedMs > 0 ? rawActivatedMs : createdMs;

  if (effectiveQuoteTs < activatedMs - CLOCK_SKEW_TOLERANCE_MS) {
    return {
      nextState: null,
      shouldRecordPrice: false,
      effectiveQuoteTs,
      reasonCode: 'price_before_activation',
      reasonDetail: `Timestamp tick (${new Date(effectiveQuoteTs).toISOString()}) mendahului waktu aktivasi (${new Date(activatedMs).toISOString()}).`,
    };
  }
  if (normActivatedTickTs && normActivatedTickTs > 0 && effectiveQuoteTs < normActivatedTickTs) {
    return {
      nextState: null,
      shouldRecordPrice: false,
      effectiveQuoteTs,
      reasonCode: 'price_before_activation',
      reasonDetail: 'Tick lebih lama dari tick saat aktivasi sinyal.',
    };
  }

  // Strict BUY/SELL SL & TP checks
  const hitSl = signal.side === 'BUY' ? tick.price <= signal.sl : tick.price >= signal.sl;
  const hitTp = signal.side === 'BUY' ? tick.price >= signal.tp : tick.price <= signal.tp;

  const closeMs = Math.max(effectiveQuoteTs, activatedMs + 1, createdMs + 2);
  const activatedAtIso =
    currentState.activatedAt && Number.isFinite(rawActivatedMs) && rawActivatedMs > 0
      ? currentState.activatedAt
      : new Date(createdMs + 1).toISOString();

  if (hitSl) {
    const slPips = Number((Math.abs(signal.entry - signal.sl) / safePip).toFixed(1));
    return {
      nextState: {
        status: 'sl',
        activatedAt: activatedAtIso,
        closedAt: new Date(closeMs).toISOString(),
        resultPips: -slPips,
        hitPrice: tick.price,
        verifiedBy: 'live_tick',
      },
      shouldRecordPrice: true,
      effectiveQuoteTs,
      reasonCode: 'transitioned_sl',
      reasonDetail:
        signal.side === 'SELL'
          ? `SELL SL tercapai: LIVE ${tick.price} >= SL ${signal.sl}.`
          : `BUY SL tercapai: LIVE ${tick.price} <= SL ${signal.sl}.`,
    };
  }

  if (hitTp) {
    const tpPips = Number((Math.abs(signal.tp - signal.entry) / safePip).toFixed(1));
    return {
      nextState: {
        status: 'tp',
        activatedAt: activatedAtIso,
        closedAt: new Date(closeMs).toISOString(),
        resultPips: tpPips,
        hitPrice: tick.price,
        verifiedBy: 'live_tick',
      },
      shouldRecordPrice: true,
      effectiveQuoteTs,
      reasonCode: 'transitioned_tp',
      reasonDetail:
        signal.side === 'SELL'
          ? `SELL TP tercapai: LIVE ${tick.price} <= TP ${signal.tp}.`
          : `BUY TP tercapai: LIVE ${tick.price} >= TP ${signal.tp}.`,
    };
  }

  return {
    nextState: null,
    shouldRecordPrice: true,
    effectiveQuoteTs,
    reasonCode: 'price_within_sl_tp_range',
    reasonDetail: `Harga LIVE ${tick.price} masih berada di antara SL (${signal.sl}) dan TP (${signal.tp}).`,
  };
}

/**
 * Fallback / background verification using fully closed 1-minute candles
 * formed strictly after signal creation time.
 */
export function evaluateSignal1mCandles(params: {
  signal: TrackedSignalPayload;
  currentState: TrackedSignalState;
  createdAtIso: string;
  bars: SignalCandleBar[];
  evalNowSec: number;
  pipSize: number;
}): SignalCandleEvaluationResult {
  const { signal, currentState, createdAtIso, bars, evalNowSec, pipSize } = params;

  if (currentState.status === 'tp' || currentState.status === 'sl') {
    return {
      nextState: null,
      reasonCode: 'already_final',
      reasonDetail: `Status sudah final (${currentState.status.toUpperCase()}).`,
    };
  }

  const createdMs = Date.parse(createdAtIso);
  if (!Number.isFinite(createdMs) || createdMs <= 0) {
    return {
      nextState: null,
      reasonCode: 'invalid_signal_or_creation_time',
      reasonDetail: 'Timestamp pembuatan sinyal tidak valid untuk evaluasi candle 1m.',
    };
  }

  const sortedBars = bars
    .filter(
      (b) =>
        Number.isFinite(b.time) &&
        b.time > 0 &&
        Number.isFinite(b.high) &&
        Number.isFinite(b.low) &&
        b.high > 0 &&
        b.low > 0
    )
    .slice()
    .sort((a, b) => a.time - b.time);

  const createdBarOpenSec = Math.floor(createdMs / 60_000) * 60;
  const creationMinuteBar = sortedBars.find(
    (b) => b.time === createdBarOpenSec && b.time + 60 <= evalNowSec
  ) || null;
  const postCreationClosedBars = sortedBars.filter(
    (b) => b.time * 1000 > createdMs && b.time + 60 <= evalNowSec
  );

  if (postCreationClosedBars.length === 0 && !creationMinuteBar) {
    return {
      nextState: null,
      reasonCode: sortedBars.length === 0 ? 'candle_fallback_no_bars' : 'candle_fallback_waiting_close',
      reasonDetail:
        sortedBars.length === 0
          ? 'Data candle 1m kosong dari sumber historis.'
          : 'Belum ada candle 1m penuh yang selesai terbentuk setelah sinyal dibuat.',
    };
  }

  const safePip = pipSize > 0 ? pipSize : 0.0001;
  const entryTol = Math.max(safePip * 2.5, signal.entry * 0.0001);
  let simStatus: TrackedSignalStatus = currentState.status;
  let activatedAt = currentState.activatedAt;
  let activatedMs = activatedAt ? Date.parse(activatedAt) || 0 : 0;
  let closedAt = currentState.closedAt;
  let hitPrice: number | undefined;
  let sawAmbiguousBar = false;

  // Evaluate closed creation-minute bar safely:
  // - bar.close occurs at the end of the minute (strictly post-creation)
  // - full range is also valid if signal was created within the first 15s of that minute
  if (simStatus === 'pending' && creationMinuteBar) {
    const closeNearEntry =
      Number.isFinite(creationMinuteBar.close) &&
      Math.abs(creationMinuteBar.close - signal.entry) <= entryTol;
    const createdEarlyInBar = createdMs - creationMinuteBar.time * 1000 <= 15_000;
    const touchedRangeEarly =
      createdEarlyInBar &&
      creationMinuteBar.low <= signal.entry + entryTol &&
      creationMinuteBar.high >= signal.entry - entryTol;
    const closedAcrossWithinBar =
      createdEarlyInBar &&
      Number.isFinite(creationMinuteBar.open) &&
      Number.isFinite(creationMinuteBar.close) &&
      ((creationMinuteBar.open <= signal.entry && creationMinuteBar.close >= signal.entry) ||
        (creationMinuteBar.open >= signal.entry && creationMinuteBar.close <= signal.entry));

    if (closeNearEntry || touchedRangeEarly || closedAcrossWithinBar) {
      const actMs = closeNearEntry
        ? Math.max((creationMinuteBar.time + 60) * 1000 - 1, createdMs + 1)
        : createdMs + 1;
      simStatus = 'running';
      activatedAt = new Date(actMs).toISOString();
      activatedMs = actMs;
      hitPrice = closeNearEntry ? creationMinuteBar.close : signal.entry;
    }
  }

  for (let barIdx = 0; barIdx < postCreationClosedBars.length; barIdx += 1) {
    const bar = postCreationClosedBars[barIdx];
    const barOpenMs = bar.time * 1000;
    const prevBar = barIdx > 0 ? postCreationClosedBars[barIdx - 1] : creationMinuteBar;

    if (simStatus === 'pending') {
      const touchedRange =
        bar.low <= signal.entry + entryTol && bar.high >= signal.entry - entryTol;
      const gappedAcross =
        prevBar !== null &&
        ((prevBar.close <= signal.entry && bar.high >= signal.entry) ||
          (prevBar.close >= signal.entry && bar.low <= signal.entry));

      if (touchedRange || gappedAcross) {
        simStatus = 'running';
        activatedAt = new Date(Math.max(barOpenMs, createdMs + 1)).toISOString();
        activatedMs = Math.max(barOpenMs, createdMs + 1);
        hitPrice = signal.entry;
      }
      // Never trigger SL/TP on the exact same 1m candle that activated entry
      continue;
    }

    if (simStatus === 'running') {
      const effectiveActMs = activatedMs > 0 ? activatedMs : createdMs;
      if (barOpenMs <= effectiveActMs) continue;

      const hitSl = signal.side === 'BUY' ? bar.low <= signal.sl : bar.high >= signal.sl;
      const hitTp = signal.side === 'BUY' ? bar.high >= signal.tp : bar.low <= signal.tp;

      // Never guess when a single 1m candle touched both SL & TP
      if (hitSl && hitTp) {
        sawAmbiguousBar = true;
        break;
      }

      if (hitSl) {
        simStatus = 'sl';
        const closeMs = Math.max((bar.time + 60) * 1000, effectiveActMs + 1, createdMs + 2);
        closedAt = new Date(closeMs).toISOString();
        hitPrice = signal.sl;
        break;
      }

      if (hitTp) {
        simStatus = 'tp';
        const closeMs = Math.max((bar.time + 60) * 1000, effectiveActMs + 1, createdMs + 2);
        closedAt = new Date(closeMs).toISOString();
        hitPrice = signal.tp;
        break;
      }
    }
  }

  if (signalStateRank(simStatus) <= signalStateRank(currentState.status)) {
    return {
      nextState: null,
      reasonCode: sawAmbiguousBar ? 'ambiguous_candle_both_sl_tp' : 'candle_no_transition',
      reasonDetail: sawAmbiguousBar
        ? 'Candle 1m menyentuh SL dan TP bersamaan; menunggu verifikasi harga tick LIVE.'
        : 'Candle 1m tertutup setelah sinyal belum menyentuh level target berikutnya.',
    };
  }

  if (simStatus === 'running') {
    return {
      nextState: {
        status: 'running',
        activatedAt: activatedAt || new Date(createdMs + 1).toISOString(),
        hitPrice: hitPrice ?? signal.entry,
        verifiedBy: 'candle_1m',
      },
      reasonCode: 'transitioned_running',
      reasonDetail: `Candle 1m menyentuh entry ${signal.entry}; status berubah ke BERJALAN.`,
    };
  }

  const tpPips = Number((Math.abs(signal.tp - signal.entry) / safePip).toFixed(1));
  const slPips = Number((Math.abs(signal.entry - signal.sl) / safePip).toFixed(1));

  return {
    nextState: {
      status: simStatus,
      activatedAt: activatedAt || currentState.activatedAt || new Date(createdMs + 1).toISOString(),
      closedAt,
      resultPips: simStatus === 'tp' ? tpPips : -slPips,
      hitPrice: hitPrice ?? (simStatus === 'tp' ? signal.tp : signal.sl),
      verifiedBy: 'candle_1m',
    },
    reasonCode: simStatus === 'tp' ? 'transitioned_tp' : 'transitioned_sl',
    reasonDetail:
      simStatus === 'tp'
        ? `Fallback candle 1m mengonfirmasi TP tercapai (${signal.tp}).`
        : `Fallback candle 1m mengonfirmasi SL tercapai (${signal.sl}).`,
  };
}
