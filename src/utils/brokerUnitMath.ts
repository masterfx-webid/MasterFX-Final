/**
 * Authoritative MetaTrader / MetaRPC (mrpc.pro) broker symbol unit & calculation math.
 * Purely derived from connected broker account specifications (digits, point, tickSize,
 * tickValue, tickValueProfit, tickValueLoss, contractSize, stopsLevel, freezeLevel).
 * Zero hardcoded symbol-name tables or built-in pair price guesses.
 */

export const BROKER_SPECS_VERSION = 2;

export interface BrokerSymbolSpecLike {
  symbol?: string;
  code?: string;
  brokerSymbol?: string;
  digits?: number;
  decimals?: number;
  point?: number;
  tickSize?: number;
  tickValue?: number;
  tickValueProfit?: number;
  tickValueLoss?: number;
  contractSize?: number;
  stopsLevel?: number;
  freezeLevel?: number;
  spread?: number;
  minVolume?: number;
  maxVolume?: number;
  volumeStep?: number;
  currencyBase?: string;
  currencyProfit?: string;
  currencyMargin?: string;
  pipSize?: number;
  specsVersion?: number;
}

export interface BrokerUnitInfo {
  digits: number;
  pointSize: number;
  pointMultiplier: number;
  tickSize: number;
  pipSize: number;
  pipMultiplier: number;
  pointsPerPip: number;
  pipLabel: 'pips' | 'pts';
  pointLabel: 'pts';
  pipDecimals: number;
}

/**
 * Derive exact point size from broker's explicit `point` field (from mrpc.pro),
 * or mathematical inverse of broker's `digits` (10^-digits).
 */
export function deriveBrokerPointSize(digits: number, explicitPoint?: number | null): number {
  if (typeof explicitPoint === 'number' && Number.isFinite(explicitPoint) && explicitPoint > 0) {
    return explicitPoint;
  }
  const safeDigits = Math.max(0, Math.min(10, Math.round(Number.isFinite(digits) ? digits : 0)));
  return Number(Math.pow(10, -safeDigits).toPrecision(10));
}

/**
 * Derive broker-aligned pip size purely from the broker's `digits`, `point`, and optional `tickSize`.
 * Follows MetaTrader fractional-pipette convention across all asset classes:
 * - digits 0 or 4: 1 pip = 1 × point (e.g. 4-digit FX = 0.0001, 0-digit = 1)
 * - digits 1, 2, 3, 5, 6+: 1 pip = 10 × point
 *   - 5 digits (EURUSDm): point 0.00001 -> pip 0.0001
 *   - 3 digits (XAUUSDm, XAGUSDm, USOILm, USDJPYm): point 0.001 -> pip 0.01
 *   - 2 digits (BTCUSDm, ETHUSDm, USTECm, 2-digit XAUUSD): point 0.01 -> pip 0.1
 *   - 1 digit  (US30m / indices): point 0.1 -> pip 1.0
 * If broker's `tickSize` is strictly larger than derived pipSize (e.g. 0.25 futures step), tickSize is used.
 */
export function deriveBrokerPipSize(
  digits: number,
  explicitPoint?: number | null,
  explicitTickSize?: number | null
): number {
  const safeDigits = Math.max(0, Math.min(10, Math.round(Number.isFinite(digits) ? digits : 0)));
  const pointSize = deriveBrokerPointSize(safeDigits, explicitPoint);
  const pointsPerPip = safeDigits === 0 || safeDigits === 4 ? 1 : 10;
  const base = Number((pointSize * pointsPerPip).toPrecision(10));
  if (
    typeof explicitTickSize === 'number' &&
    Number.isFinite(explicitTickSize) &&
    explicitTickSize > base
  ) {
    return explicitTickSize;
  }
  return base;
}

/**
 * Infer decimal places purely from a numeric step (e.g. point = 0.001 -> 3) or sample price.
 * Never guesses by symbol name.
 */
export function inferDigitsFromPoint(point?: number | null, fallbackDigits = 5): number {
  if (typeof point === 'number' && Number.isFinite(point) && point > 0) {
    if (point >= 1) return 0;
    const raw = -Math.log10(point);
    const rounded = Math.round(raw);
    if (Math.abs(raw - rounded) < 1e-6) {
      return Math.max(0, Math.min(10, rounded));
    }
    const str = point.toFixed(10).replace(/0+$/, '');
    const dotIdx = str.indexOf('.');
    return dotIdx >= 0 ? Math.min(10, str.length - dotIdx - 1) : 0;
  }
  return Math.max(0, Math.min(10, Math.round(Number.isFinite(fallbackDigits) ? fallbackDigits : 5)));
}

/**
 * Build complete unit conversion metadata purely from a broker symbol specification.
 */
export function getBrokerUnitInfo(spec?: BrokerSymbolSpecLike | null): BrokerUnitInfo {
  const rawDigits =
    typeof spec?.digits === 'number' && Number.isFinite(spec.digits)
      ? spec.digits
      : typeof spec?.decimals === 'number' && Number.isFinite(spec.decimals)
        ? spec.decimals
        : undefined;
  const explicitPoint =
    typeof spec?.point === 'number' && Number.isFinite(spec.point) && spec.point > 0
      ? spec.point
      : undefined;
  const explicitTickSize =
    typeof spec?.tickSize === 'number' && Number.isFinite(spec.tickSize) && spec.tickSize > 0
      ? spec.tickSize
      : undefined;

  const digits =
    rawDigits !== undefined
      ? Math.max(0, Math.min(10, Math.round(rawDigits)))
      : inferDigitsFromPoint(explicitPoint ?? explicitTickSize, 5);

  const pointSize = deriveBrokerPointSize(digits, explicitPoint);
  const tickSize = explicitTickSize ?? pointSize;
  const pipSize = deriveBrokerPipSize(digits, pointSize, explicitTickSize);
  const pointsPerPip = pointSize > 0 ? Math.max(1, Math.round(pipSize / pointSize)) : 1;

  return {
    digits,
    pointSize,
    pointMultiplier: pointSize > 0 ? Math.round(1 / pointSize) : 1,
    tickSize,
    pipSize,
    pipMultiplier: pipSize > 0 ? Number((1 / pipSize).toPrecision(10)) : 1,
    pointsPerPip,
    pipLabel: pointsPerPip === 1 && digits === 0 ? 'pts' : 'pips',
    pointLabel: 'pts',
    pipDecimals: 1,
  };
}

/**
 * Format a numeric unit size (e.g. 0.01, 0.0001, 1.0) without floating-point noise.
 */
export function formatBrokerStepSize(step: number): string {
  if (!Number.isFinite(step) || step <= 0) return '0';
  if (step >= 1) {
    return Number.isInteger(step) ? String(step) : step.toFixed(1);
  }
  const log = Math.round(-Math.log10(step));
  if (Math.abs(step - Math.pow(10, -log)) < step * 1e-4) {
    return step.toFixed(Math.min(10, Math.max(1, log)));
  }
  return step.toFixed(10).replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * Compute monetary PnL using MetaTrader / mrpc.pro authoritative tick values.
 * Returns null if broker symbol does not expose tickSize & tickValue.
 */
export function calculateBrokerPnlFromTicks(params: {
  priceDiff: number;
  lots: number;
  spec?: BrokerSymbolSpecLike | null;
}): number | null {
  const { priceDiff, lots, spec } = params;
  if (!spec || !Number.isFinite(priceDiff) || !Number.isFinite(lots) || lots <= 0) return null;
  const tickSize =
    typeof spec.tickSize === 'number' && Number.isFinite(spec.tickSize) && spec.tickSize > 0
      ? spec.tickSize
      : typeof spec.point === 'number' && Number.isFinite(spec.point) && spec.point > 0
        ? spec.point
        : 0;
  const tv =
    priceDiff >= 0
      ? (typeof spec.tickValueProfit === 'number' && spec.tickValueProfit > 0
          ? spec.tickValueProfit
          : spec.tickValue)
      : (typeof spec.tickValueLoss === 'number' && spec.tickValueLoss > 0
          ? spec.tickValueLoss
          : spec.tickValue);
  if (!tickSize || typeof tv !== 'number' || !Number.isFinite(tv) || tv <= 0) {
    return null;
  }
  return (priceDiff / tickSize) * tv * lots;
}

// ---------------------------------------------------------------------------
// Global in-memory active broker symbol spec registry
// Synced automatically by journalService whenever a broker account connects,
// updates symbols, restores cache, or disconnects.
// ---------------------------------------------------------------------------

const activeSpecsExact = new Map<string, BrokerSymbolSpecLike>();
const activeSpecsLower = new Map<string, BrokerSymbolSpecLike>();

function stripKnownSymbolPrefixes(raw: string): string {
  return String(raw || '')
    .replace(/^bq_broker_/i, '')
    .replace(/^bq_/i, '')
    .replace(/^broker_/i, '')
    .trim();
}

export function setActiveBrokerSymbolSpecs(symbols: BrokerSymbolSpecLike[]): void {
  activeSpecsExact.clear();
  activeSpecsLower.clear();
  if (!Array.isArray(symbols)) return;
  for (const s of symbols) {
    if (!s) continue;
    const rawName = String(s.symbol || s.brokerSymbol || s.code || '').trim();
    if (!rawName) continue;
    const digits =
      typeof s.digits === 'number' && Number.isFinite(s.digits)
        ? Math.max(0, Math.min(10, Math.round(s.digits)))
        : typeof s.decimals === 'number' && Number.isFinite(s.decimals)
          ? Math.max(0, Math.min(10, Math.round(s.decimals)))
          : inferDigitsFromPoint(s.point ?? s.tickSize, 5);
    const point = deriveBrokerPointSize(digits, s.point);
    const tickSize =
      typeof s.tickSize === 'number' && Number.isFinite(s.tickSize) && s.tickSize > 0
        ? s.tickSize
        : point;
    const normalized: BrokerSymbolSpecLike = {
      ...s,
      symbol: rawName,
      digits,
      decimals: digits,
      point,
      tickSize,
      pipSize: deriveBrokerPipSize(digits, point, tickSize),
    };
    activeSpecsExact.set(rawName, normalized);
    activeSpecsLower.set(rawName.toLowerCase(), normalized);
  }
}

export function clearActiveBrokerSymbolSpecs(): void {
  activeSpecsExact.clear();
  activeSpecsLower.clear();
}

export function getActiveBrokerSymbolSpec(symbolOrId?: string | null): BrokerSymbolSpecLike | undefined {
  if (!symbolOrId || activeSpecsExact.size === 0) return undefined;
  const trimmed = String(symbolOrId).trim();
  if (!trimmed) return undefined;

  const exact = activeSpecsExact.get(trimmed);
  if (exact) return exact;

  const stripped = stripKnownSymbolPrefixes(trimmed);
  const exactStripped = activeSpecsExact.get(stripped);
  if (exactStripped) return exactStripped;

  const lower = stripped.toLowerCase();
  const exactLower = activeSpecsLower.get(lower);
  if (exactLower) return exactLower;

  // Match broker suffix variant (e.g. XAUUSD -> XAUUSDm, XAUUSDc, XAUUSD.raw) when exact name absent
  for (const [keyLower, spec] of activeSpecsLower.entries()) {
    if (keyLower.startsWith(lower) && keyLower.length <= lower.length + 5) {
      return spec;
    }
  }
  return undefined;
}
