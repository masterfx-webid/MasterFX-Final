import {
  AutoSignalIndicatorKey,
  AutoSignalItem,
  MetaTraderPlatform,
  MtAutoTradeRecord,
} from '../types';
import { resolveCanonicalSymbolCode } from '../constants/symbols';

export const INDICATOR_COMMENT_TAGS: Record<AutoSignalIndicatorKey, string> = {
  bbma: 'BB',
  grid: 'GR',
};

const TAG_TO_INDICATOR: Record<string, AutoSignalIndicatorKey> = {
  BB: 'bbma',
  GR: 'grid',
};

export interface ParsedBotOrderComment {
  prefix: 'MFX' | 'MFXVPS';
  timeframeLabel: string;
  isStructuredV2: boolean;
  confirmTimeSec?: number;
  side?: 'BUY' | 'SELL';
  indicatorKey?: AutoSignalIndicatorKey;
  legacyTail?: string;
}

export function buildBotOrderComment(
  sig: Pick<
    AutoSignalItem,
    'timeframeLabel' | 'confirmCandleTime' | 'createdAtSec' | 'side' | 'primaryIndicator'
  >,
  source: 'client' | 'vps'
): string {
  const prefix = source === 'vps' ? 'MFXVPS' : 'MFX';
  const tf = String(sig.timeframeLabel || 'M5')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 5) || 'M5';
  const epochSec = Math.max(
    1,
    Math.floor(
      typeof sig.confirmCandleTime === 'number' && sig.confirmCandleTime > 0
        ? sig.confirmCandleTime
        : sig.createdAtSec || Math.floor(Date.now() / 1000)
    )
  );
  const sideChar = sig.side === 'SELL' ? 'S' : 'B';
  const indTag = INDICATOR_COMMENT_TAGS[sig.primaryIndicator] || 'SG';
  return `${prefix}_${tf}_${epochSec}_${sideChar}_${indTag}`.slice(0, 31);
}

/**
 * Manual orders triggered from a signal card must NEVER use MFX_/MFXVPS_ prefixes
 * so no protection filter (Basket TP, News, Opposite, Signal End, BE/SL/TP sync)
 * on any device or VPS can ever misclassify them as robot-executed orders.
 */
export function buildManualOrderComment(
  sig: Pick<
    AutoSignalItem,
    'timeframeLabel' | 'confirmCandleTime' | 'createdAtSec' | 'side' | 'primaryIndicator'
  >
): string {
  const tf = String(sig.timeframeLabel || 'M5')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 5) || 'M5';
  const epochSec = Math.max(
    1,
    Math.floor(
      typeof sig.confirmCandleTime === 'number' && sig.confirmCandleTime > 0
        ? sig.confirmCandleTime
        : sig.createdAtSec || Math.floor(Date.now() / 1000)
    )
  );
  const sideChar = sig.side === 'SELL' ? 'S' : 'B';
  const indTag = INDICATOR_COMMENT_TAGS[sig.primaryIndicator] || 'SG';
  return `MFXMAN_${tf}_${epochSec}_${sideChar}_${indTag}`.slice(0, 31);
}

export function isManualOrderComment(comment: string | undefined | null): boolean {
  const raw = String(comment || '').trim();
  if (!raw) return false;
  return /^MFXMAN(?:_|\b)/i.test(raw);
}

export function parseBotOrderComment(
  comment: string | undefined | null
): ParsedBotOrderComment | null {
  const raw = String(comment || '').trim();
  if (!raw) return null;
  // Ignore manual orders and connection probe orders (e.g. MFXMAN_*, MFX_PROBE)
  if (isManualOrderComment(raw) || /^MFX_PROBE\b/i.test(raw)) return null;

  // Brokers on MT4/MT5 append "[sl 3657.668]" / "[tp ...]" / "from #1234" and truncate at 31 chars,
  // often stripping the closing "]" (e.g. "MFXVPS_M5_1765421100_S_BB[sl 36").
  const cleaned = raw
    .replace(/\s*\[[^\]]*(?:\]|$)\s*$/g, '')
    .replace(/\s+(?:from|to)\s+#\d+.*$/i, '')
    .trim();

  // Structured V2 format (tolerate optional broker prefix or truncated 1-char/missing indicator tag)
  const v2Match =
    /(MFXVPS|MFX)_([A-Z0-9]{1,6})_(\d{9,11})_([BS])(?:_([A-Z]{1,2}))?(?:$|[^A-Z0-9])/i.exec(
      cleaned
    );
  if (v2Match) {
    const prefix = v2Match[1].toUpperCase() === 'MFXVPS' ? 'MFXVPS' : 'MFX';
    const timeframeLabel = v2Match[2].toUpperCase();
    const confirmTimeSec = Number(v2Match[3]);
    const side = v2Match[4].toUpperCase() === 'S' ? 'SELL' : 'BUY';
    const rawInd = (v2Match[5] || '').toUpperCase();
    let indicatorKey: AutoSignalIndicatorKey | undefined = TAG_TO_INDICATOR[rawInd];
    if (!indicatorKey && rawInd.length === 1) {
      if (rawInd === 'B') indicatorKey = 'bbma';
      else if (rawInd === 'G') indicatorKey = 'grid';
    }
    if (Number.isFinite(confirmTimeSec) && confirmTimeSec > 0) {
      return {
        prefix,
        timeframeLabel,
        isStructuredV2: true,
        confirmTimeSec,
        side,
        indicatorKey,
      };
    }
  }

  // Legacy format: MFX_<TF>_<sig.id.slice(-12)> or MFXVPS_<TF>_<sig.id.slice(-10)>
  const legacyMatch = /(MFXVPS|MFX)_([A-Z0-9]{1,6})_(\d{4,}_(?:BUY|SELL|BU|SEL|B|S))/i.exec(cleaned);
  if (!legacyMatch) return null;
  let legacyTail = legacyMatch[3].toUpperCase();
  if (/^\d+_BU?$/i.test(legacyTail)) {
    legacyTail = legacyTail.replace(/_BU?$/i, '_BUY');
  } else if (/^\d+_SE?L?$/i.test(legacyTail)) {
    legacyTail = legacyTail.replace(/_SE?L?$/i, '_SELL');
  }

  return {
    prefix: legacyMatch[1].toUpperCase() === 'MFXVPS' ? 'MFXVPS' : 'MFX',
    timeframeLabel: legacyMatch[2].toUpperCase(),
    isStructuredV2: false,
    legacyTail,
  };
}

export function isBotOrderComment(comment: string | undefined | null): boolean {
  return parseBotOrderComment(comment) !== null;
}

export function isBrokerAutoCloseCommentOnly(comment: string | undefined | null): boolean {
  const raw = String(comment || '').trim();
  if (!raw) return true;
  // Brokers on MT4/MT5 often append/overwrite close comments with [sl ...], [tp ...], truncated "[sl 36", or "sl 3657.6"
  return /^(?:\[(?:sl|tp|so|stop\s*out|closed|close)(?:[^\]]*\]?|.*)|(?:sl|tp|so|stop\s*out)\b.*)$/i.test(
    raw
  );
}

export function parseTradeTimeSec(
  rawTime: string | number | undefined | null
): { sec: number; hasExplicitTimezone: boolean } | null {
  if (rawTime === undefined || rawTime === null || rawTime === '') return null;
  if (typeof rawTime === 'number') {
    if (!Number.isFinite(rawTime) || rawTime <= 0) return null;
    const sec = rawTime > 1e11 ? Math.floor(rawTime / 1000) : Math.floor(rawTime);
    return sec > 1_000_000_000 ? { sec, hasExplicitTimezone: true } : null;
  }

  const trimmed = String(rawTime).trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('0001-01-01') || trimmed.startsWith('1970-01-01')) return null;

  if (/^\d{9,13}$/.test(trimmed)) {
    const n = Number(trimmed);
    if (!Number.isFinite(n) || n <= 0) return null;
    const sec = n > 1e11 ? Math.floor(n / 1000) : Math.floor(n);
    return sec > 1_000_000_000 ? { sec, hasExplicitTimezone: true } : null;
  }

  const normalizedIso = /^\d{4}\.\d{2}\.\d{2}/.test(trimmed)
    ? trimmed.replace(/\./g, '-').replace(' ', 'T')
    : trimmed;
  const parsedMs = Date.parse(normalizedIso);
  if (!Number.isFinite(parsedMs) || parsedMs <= 0) return null;
  const sec = Math.floor(parsedMs / 1000);
  if (sec <= 1_000_000_000) return null;

  const hasExplicitTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalizedIso);
  return { sec, hasExplicitTimezone };
}

function doesSignalShareIndicator(
  sig: Pick<AutoSignalItem, 'primaryIndicator' | 'indicators'>,
  candidateIndicators: Array<AutoSignalIndicatorKey | undefined>
): boolean {
  const validCandidates = candidateIndicators.filter(
    (k): k is AutoSignalIndicatorKey => Boolean(k)
  );
  if (validCandidates.length === 0) return true;
  const sigSet = new Set<AutoSignalIndicatorKey>(
    sig.indicators && sig.indicators.length > 0 ? sig.indicators : [sig.primaryIndicator]
  );
  return validCandidates.some((k) => sigSet.has(k));
}

export function matchesBotOrderComment(
  comment: string | undefined | null,
  sig: AutoSignalItem
): boolean {
  const parsed = parseBotOrderComment(comment);
  if (!parsed) return false;

  const sigTf = String(sig.timeframeLabel || '').trim().toUpperCase();
  if (!sigTf || parsed.timeframeLabel !== sigTf) return false;

  if (parsed.isStructuredV2) {
    const confirmSec = Math.floor(sig.confirmCandleTime || 0);
    const createdSec = Math.floor(sig.createdAtSec || 0);
    if (confirmSec <= 0 && createdSec <= 0) return false;
    const timeMatches =
      (confirmSec > 0 && parsed.confirmTimeSec === confirmSec) ||
      (createdSec > 0 && parsed.confirmTimeSec === createdSec);
    if (!timeMatches) return false;
    if (parsed.side !== sig.side) return false;
    if (parsed.indicatorKey && !doesSignalShareIndicator(sig, [parsed.indicatorKey])) {
      return false;
    }
    return true;
  }

  if (!parsed.legacyTail) return false;
  const sigUpper = sig.id.toUpperCase();
  if (sigUpper.endsWith(parsed.legacyTail)) return true;
  const confirmSuffix =
    sig.confirmCandleTime > 0
      ? `${Math.floor(sig.confirmCandleTime)}_${sig.side}`.toUpperCase()
      : '';
  const createdSuffix =
    sig.createdAtSec > 0
      ? `${Math.floor(sig.createdAtSec)}_${sig.side}`.toUpperCase()
      : '';
  return Boolean(
    (confirmSuffix && confirmSuffix.endsWith(parsed.legacyTail)) ||
      (createdSuffix && createdSuffix.endsWith(parsed.legacyTail))
  );
}

function normalizeSymbolUpper(raw: string | undefined | null): string {
  return String(raw || '').trim().toUpperCase();
}

function isBrokerSpecificSignal(sig: Pick<AutoSignalItem, 'symbolId'>): boolean {
  return String(sig.symbolId || '').trim().startsWith('bq_broker_');
}

function doesRecordSymbolMatchSignal(
  rec: Pick<MtAutoTradeRecord, 'symbolCode' | 'brokerSymbol'>,
  sig: Pick<AutoSignalItem, 'symbolId' | 'symbolCode'>
): boolean {
  const sigSym = normalizeSymbolUpper(sig.symbolCode);
  const recSym = normalizeSymbolUpper(rec.symbolCode);
  const recBroker = normalizeSymbolUpper(rec.brokerSymbol);
  if (!sigSym) return false;

  if (isBrokerSpecificSignal(sig)) {
    // Broker-specific signal (e.g. BTCUSDm): must match the exact broker symbol ordered on MT,
    // never cross-matching sibling variants like BTCUSD or BTCUSDc.
    const targetBroker = recBroker || recSym;
    return Boolean(targetBroker && targetBroker === sigSym);
  }

  // Canonical (non-broker) signal (e.g. bq_BTCUSD): only match records created for this symbol code
  if (recSym) {
    return recSym === sigSym;
  }
  const sigCanon = resolveCanonicalSymbolCode(sigSym);
  const recCanon = resolveCanonicalSymbolCode(recBroker);
  return Boolean(sigCanon && recCanon && sigCanon === recCanon);
}

function doesBrokerTradeSymbolMatchSignal(
  tradeSymbol: string | undefined | null,
  sig: Pick<AutoSignalItem, 'symbolId' | 'symbolCode'>,
  rec?: Pick<MtAutoTradeRecord, 'symbolCode' | 'brokerSymbol'>,
  requireExactSymbolMatchWhenNoRec = false
): boolean {
  const tradeSym = normalizeSymbolUpper(tradeSymbol);
  const sigSym = normalizeSymbolUpper(sig.symbolCode);
  if (!tradeSym || !sigSym) return false;

  if (isBrokerSpecificSignal(sig)) {
    if (tradeSym !== sigSym) return false;
  }

  if (rec?.brokerSymbol) {
    return tradeSym === normalizeSymbolUpper(rec.brokerSymbol);
  }

  if (isBrokerSpecificSignal(sig)) {
    return tradeSym === sigSym;
  }

  if (tradeSym === sigSym) return true;

  if (requireExactSymbolMatchWhenNoRec && !rec) {
    return false;
  }

  // Allow canonical mapping (e.g. bq_BTCUSD -> BTCUSDm) when a matching execution record
  // explicitly mapped that symbol, or for headless backend SL/TP reconciliation without rec.
  const sigCanon = resolveCanonicalSymbolCode(sigSym);
  const tradeCanon = resolveCanonicalSymbolCode(tradeSym);
  return Boolean(sigCanon && tradeCanon && sigCanon === tradeCanon);
}

export function isRecordScopedToSignalAndAccount(
  rec: MtAutoTradeRecord | undefined,
  sig: AutoSignalItem,
  activeAccount: string,
  activePlatform?: MetaTraderPlatform
): boolean {
  if (!rec) return false;
  const cleanAcc = String(activeAccount || '').trim();
  if (!cleanAcc) return false;

  // Strictly require explicit matching accountNumber on the record so old/orphan/cross-account records never leak
  const recAcc = String(rec.accountNumber || '').trim();
  if (!recAcc || recAcc !== cleanAcc) return false;

  if (rec.platform && activePlatform && rec.platform !== activePlatform) {
    return false;
  }

  const hasVerifiedBotCommentForSig = Boolean(
    rec.comment && parseBotOrderComment(rec.comment) && matchesBotOrderComment(rec.comment, sig)
  );
  if (!doesRecordSymbolMatchSignal(rec, sig)) {
    const sigCanon = resolveCanonicalSymbolCode(sig.symbolCode);
    const recCanon = resolveCanonicalSymbolCode(rec.brokerSymbol || rec.symbolCode);
    if (
      !hasVerifiedBotCommentForSig ||
      !sigCanon ||
      !recCanon ||
      sigCanon !== recCanon
    ) {
      return false;
    }
  }

  if (rec.side !== sig.side) return false;

  if (
    rec.timeframeLabel &&
    sig.timeframeLabel &&
    rec.timeframeLabel.trim().toUpperCase() !== sig.timeframeLabel.trim().toUpperCase()
  ) {
    return false;
  }

  // Prevent cross-strategy leakage (e.g. an older FVG order matching a newer BBMA signal on the same candle)
  if (rec.primaryIndicator || (rec.indicators && rec.indicators.length > 0)) {
    if (
      !doesSignalShareIndicator(sig, [
        rec.primaryIndicator,
        ...(rec.indicators || []),
      ])
    ) {
      return false;
    }
  }

  const hasBotComment = Boolean(rec.comment && parseBotOrderComment(rec.comment));
  if (hasBotComment) {
    if (!matchesBotOrderComment(rec.comment, sig)) return false;
  } else {
    // Reject non-bot external comments and never allow comment-less records to match a different signalId
    const rawComment = String(rec.comment || '').trim();
    if (rawComment && !isBrokerAutoCloseCommentOnly(rawComment)) {
      return false;
    }
    if (rec.signalId !== sig.id) {
      return false;
    }
  }

  return true;
}

export function isBrokerTradeConsistentWithSignal(
  trade: {
    symbol?: string;
    type?: string;
    side?: string;
    openTime?: string | number;
    comment?: string;
  },
  sig: AutoSignalItem,
  rec?: MtAutoTradeRecord,
  options?: { requireExactSymbolMatchWhenNoRec?: boolean }
): boolean {
  if (
    !doesBrokerTradeSymbolMatchSignal(
      trade.symbol,
      sig,
      rec,
      Boolean(options?.requireExactSymbolMatchWhenNoRec)
    )
  ) {
    return false;
  }

  const tradeSide = String(trade.side || trade.type || '')
    .trim()
    .toUpperCase();
  if (tradeSide !== sig.side) return false;

  const rawComment = String(trade.comment || '').trim();
  let hasVerifiedBotComment = false;
  if (rawComment) {
    const parsedBot = parseBotOrderComment(rawComment);
    if (parsedBot) {
      if (!matchesBotOrderComment(rawComment, sig)) {
        return false;
      }
      hasVerifiedBotComment = true;
    } else if (!isBrokerAutoCloseCommentOnly(rawComment)) {
      // Non-empty manual/external EA comment is never a MasterFX robot order
      return false;
    }
  }

  // When the trade carries an exact matching MasterFX built-in comment (TF + 10-digit confirm epoch + Side + Indicator),
  // do not reject due to broker server timezone offsets on trade.openTime.
  if (hasVerifiedBotComment) {
    return true;
  }

  const parsedTime = parseTradeTimeSec(trade.openTime);
  if (parsedTime) {
    const anchorStartSec =
      (sig.confirmCandleTime && sig.confirmCandleTime > 0
        ? sig.confirmCandleTime
        : sig.createdAtSec) - 180;
    const maxWindowSec = Math.max(7200, (sig.timeframeSec || 300) * 48);
    const anchorEndSec =
      sig.closedAtSec && sig.closedAtSec > 0
        ? sig.closedAtSec + 300
        : Math.max(sig.createdAtSec, sig.activatedAtSec ?? sig.createdAtSec) + maxWindowSec;

    if (parsedTime.hasExplicitTimezone) {
      const recTimeMatches =
        rec &&
        typeof rec.createdAtMs === 'number' &&
        rec.createdAtMs > 0 &&
        Math.abs(parsedTime.sec - Math.floor(rec.createdAtMs / 1000)) <= 600 &&
        parsedTime.sec >= anchorStartSec - 300;
      if (
        !recTimeMatches &&
        (parsedTime.sec < anchorStartSec || parsedTime.sec > anchorEndSec)
      ) {
        return false;
      }
    } else {
      // Some mtapi.io brokers return broker-local timestamps without timezone suffix (max +-14h)
      const tzBufferSec = 14 * 3600 + 600;
      if (
        parsedTime.sec < anchorStartSec - tzBufferSec ||
        parsedTime.sec > anchorEndSec + tzBufferSec
      ) {
        return false;
      }
    }
  }

  return true;
}

export interface BotOpenTradeOwnership {
  indicatorKey: AutoSignalIndicatorKey;
  record: MtAutoTradeRecord | null;
  signal?: AutoSignalItem;
}

/**
 * Single source of truth determining whether a live broker position is owned by the
 * MasterFX trading robot (and which strategy owns it).
 *
 * Manual trade precedence (strict):
 * 1. If the trade comment is explicitly marked manual (`MFXMAN_*`), return null.
 * 2. If ANY execution record matching this ticket (and account/platform when supplied)
 *    has `manual === true`, return null.
 * 3. Only return ownership when backed by a non-manual robot record OR a valid
 *    structured/legacy `MFX_` / `MFXVPS_` bot comment.
 */
export function resolveBotOpenTradeOwnership(params: {
  openTrade: {
    ticket: string | number;
    positionTicket?: string | number;
    orderTicket?: string | number;
    dealTicket?: string | number;
    symbol?: string;
    type?: string;
    side?: string;
    openTime?: string | number;
    comment?: string;
  };
  records: MtAutoTradeRecord[];
  signalsById?: Map<string, AutoSignalItem>;
  ticketMappings?: Array<{
    orderTicket: string;
    positionTicket: string;
    signalId?: string;
    indicatorKey?: AutoSignalIndicatorKey;
    comment?: string;
  }>;
  accountNumber?: string | null;
  platform?: MetaTraderPlatform | string | null;
}): BotOpenTradeOwnership | null {
  const { openTrade, records, signalsById, ticketMappings, accountNumber, platform } = params;
  const candidateTickets = new Set<string>(
    [openTrade.positionTicket, openTrade.ticket, openTrade.orderTicket, openTrade.dealTicket]
      .map((t) => String(t ?? '').trim())
      .filter((t) => Boolean(t) && t !== '0')
  );
  if (candidateTickets.size === 0) return null;

  if (isManualOrderComment(openTrade.comment)) {
    return null;
  }

  // Expand candidate tickets using persisted orderTicket <-> positionTicket mappings
  if (Array.isArray(ticketMappings) && ticketMappings.length > 0) {
    for (const m of ticketMappings) {
      const pT = String(m.positionTicket || '').trim();
      const oT = String(m.orderTicket || '').trim();
      if ((pT && candidateTickets.has(pT)) || (oT && candidateTickets.has(oT))) {
        if (pT) candidateTickets.add(pT);
        if (oT) candidateTickets.add(oT);
      }
    }
  }

  const activeAcc = String(accountNumber || '').trim();
  const activePlat = String(platform || '').trim().toLowerCase();

  let matchedRec: MtAutoTradeRecord | null = null;
  for (const rec of records) {
    const recTickets = [rec.positionTicket, rec.orderTicket, rec.ticket, rec.dealTicket]
      .map((t) => String(t ?? '').trim())
      .filter((t) => Boolean(t) && t !== '0');
    if (recTickets.length === 0 || !recTickets.some((rt) => candidateTickets.has(rt))) continue;

    const recAcc = String(rec.accountNumber || '').trim();
    if (activeAcc && recAcc && recAcc !== activeAcc) continue;
    const recPlat = String(rec.platform || '').trim().toLowerCase();
    if (activePlat && recPlat && recPlat !== activePlat) continue;

    // Manual flag ALWAYS wins even if another record or comment exists for this ticket
    if (rec.manual === true || isManualOrderComment(rec.comment)) {
      return null;
    }

    if (rec.status === 'ordered' || !matchedRec) {
      matchedRec = rec;
    }
  }

  let mappedSignalId: string | undefined;
  let mappedIndicator: AutoSignalIndicatorKey | undefined;
  let mappedComment: string | undefined;
  if (Array.isArray(ticketMappings) && ticketMappings.length > 0) {
    for (const m of ticketMappings) {
      const pT = String(m.positionTicket || '').trim();
      const oT = String(m.orderTicket || '').trim();
      if ((pT && candidateTickets.has(pT)) || (oT && candidateTickets.has(oT))) {
        mappedSignalId = mappedSignalId || m.signalId;
        mappedIndicator = mappedIndicator || m.indicatorKey;
        mappedComment = mappedComment || m.comment;
      }
    }
  }

  const comment = String(openTrade.comment || matchedRec?.comment || mappedComment || '').trim();
  if (isManualOrderComment(comment)) {
    return null;
  }
  const parsedComment = parseBotOrderComment(comment);
  if (!matchedRec && !parsedComment && !mappedIndicator) {
    return null;
  }

  const sigLookupId = matchedRec?.signalId || mappedSignalId;
  let matchedSig = sigLookupId && signalsById ? signalsById.get(sigLookupId) : undefined;
  if (!matchedSig && parsedComment && signalsById) {
    for (const s of signalsById.values()) {
      if (
        matchesBotOrderComment(comment, s) &&
        isBrokerTradeConsistentWithSignal(openTrade, s, matchedRec ?? undefined)
      ) {
        matchedSig = s;
        break;
      }
    }
  }

  const indicatorKey =
    matchedSig?.primaryIndicator ||
    matchedRec?.primaryIndicator ||
    mappedIndicator ||
    parsedComment?.indicatorKey;
  if (!indicatorKey) return null;

  return {
    indicatorKey,
    record: matchedRec,
    signal: matchedSig,
  };
}

