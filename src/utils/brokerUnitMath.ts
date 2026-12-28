/**
 * Authoritative MetaTrader / MetaRPC (mrpc.pro) broker symbol unit & calculation math.
 *
 * - Raw broker precision (`digits`, `point`, `tickSize`, `tickValue`, `tickValueProfit`,
 *   `tickValueLoss`, `contractSize`, `stopsLevel`, `freezeLevel`) comes strictly from the
 *   connected broker account specification.
 * - Standard display & distance unit (`pipSize`, `pointsPerPip`, `pipLabel`) maps each
 *   instrument class accurately to professional industry standards so that the same price
 *   move produces the same pip/point value regardless of whether a broker adds an extra
 *   fractional pipette digit (e.g. 2-digit vs 3-digit XAUUSD, 4-digit vs 5-digit EURUSD,
 *   2-digit vs 3-digit USDJPY, 0/1/2-digit Indices, 2-digit BTCUSD).
 * - Monetary PnL always uses broker `tickSize` & `tickValue` directly.
 */

export const BROKER_SPECS_VERSION = 4;

export interface UnitDisplayLabels {
  key: 'pips' | 'pts';
  lower: 'pips' | 'pts';
  upper: 'PIPS' | 'PTS';
  title: 'Pips' | 'Point';
  short: 'p' | 'pt';
}

/**
 * Standardized Indonesian/international display labels for a symbol's distance unit.
 * - Forex & Metals (XAUUSD, XAGUSD, XPTUSD, XPDUSD): pips
 * - Crypto, Indices, Stocks, Energies (Oil/Gas): pts (Point)
 */
export function getUnitDisplayLabels(pipLabel?: 'pips' | 'pts' | null): UnitDisplayLabels {
  if (pipLabel === 'pts') {
    return {
      key: 'pts',
      lower: 'pts',
      upper: 'PTS',
      title: 'Point',
      short: 'pt',
    };
  }
  return {
    key: 'pips',
    lower: 'pips',
    upper: 'PIPS',
    title: 'Pips',
    short: 'p',
  };
}

export interface BrokerSymbolSpecLike {
  symbol?: string;
  code?: string;
  brokerSymbol?: string;
  category?: string;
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
  bid?: number;
  ask?: number;
  defaultPrice?: number;
  referencePrice?: number;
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

export type CanonicalUnitAssetClass =
  | 'gold'
  | 'platinum_palladium'
  | 'silver'
  | 'industrial_metal'
  | 'crude_oil'
  | 'natural_gas'
  | 'dxy'
  | 'index'
  | 'crypto'
  | 'stock'
  | 'forex_jpy'
  | 'forex_large'
  | 'forex'
  | 'unknown';

const KNOWN_INDICES_RE =
  /^(US30|DJ30|WS30|DOW|USTEC|USTECH|US100|NAS100|NASDAQ|NDX|NQ100|US500|SPX500|SPX|SP500|ES500|US2000|RUT|RTY|DE30|DE40|GER30|GER40|DAX|DAX40|UK100|FTSE|FTSE100|JP225|JPN225|NIKKEI|NI225|HK50|HSI|AUS200|AU200|AX200|EU50|EUSTX50|STOXX|STOXX50|FR40|FRA40|CAC40|CN50|CHINA50|SG30|ES35|IBEX|IT40|NL25|CH20|SMI|IN50|NIFTY|TW50|TWSE|SXX|VIX)/;

const HIGH_PRICE_CRYPTO_RE =
  /^(BTC|XBT|ETH|BCH|BNB|MKR|AAVE|TAO|YFI|COMP|PAXG|WBTC|WETH)/;

const MID_PRICE_CRYPTO_RE =
  /^(SOL|LTC|AVAX|LINK|UNI|ATOM|NEAR|APT|ARB|TON|FIL|ETC|ICP|RNDR|RENDER|INJ|DOT|BCH|BSV|NEO|QNT|EGLD|ZEC|DASH|XMR|KSM|GMX|ORDI|STX|RUNE)/;

const LOW_PRICE_CRYPTO_RE =
  /^(XRP|ADA|DOGE|TRX|SHIB|PEPE|WIF|FLOKI|BONK|MATIC|POL|ALGO|XLM|HBAR|VET|EOS|SUI|OP|SEI|TIA|JUP|PYTH|FET|GRT|SAND|MANA|AXS|GALA|CHZ|CRV|LDO|SUSHI|CAKE|1INCH|ENJ|BAT|ZRX|SNX|KAVA|FTM|ONE|ZIL|IOTA|XTZ|THETA|FLOW|MINA|BLUR|MEME|BOME|NOT|DOGS|STRK|ZK|EIGEN|PNUT|KAS)/;

const LARGE_UNIT_FX_CURRENCIES = new Set([
  'HUF',
  'IDR',
  'KRW',
  'VND',
  'CLP',
  'COP',
  'TWD',
  'ISK',
  'LBP',
  'IRR',
  'LAK',
  'MMK',
  'UZS',
]);

function normalizeSymbolKeyForUnit(raw?: string | null): string {
  if (!raw) return '';
  let s = String(raw)
    .toUpperCase()
    .trim()
    .replace(/^BQ_BROKER_/i, '')
    .replace(/^BQ_/i, '')
    .replace(/^BROKER_/i, '')
    .replace(/^(FX_IDC|OANDA|BINANCE|FOREX|TVC|FX|ICEUS|CAPITALCOM|PEPPERSTONE|EXNESS|ICMARKETS):/i, '');
  // Remove common broker suffixes attached after delimiters (e.g. XAUUSD.raw, EURUSD_i, US30-cash)
  s = s.replace(/[._#+-](PRO|RAW|ECN|STD|CENT|MINI|MICRO|FX|CASH|SPOT|CFD|ZERO|PRIME|VIP|SB|M|C|I|R|P|Z)$/i, '');
  // Remove trailing broker letter suffix on standard 6-letter FX/metal pairs (e.g. XAUUSDm, EURUSDc)
  s = s.replace(/^([A-Z]{6})(?:ECN|PRO|RAW|CENT|STD|MINI|MICRO|Z|M|C|I|R|P|F|X|B)$/i, '$1');
  // Remove trailing M/C/Z on common index/oil/crypto tickers (e.g. US30m, USTECm, USOILm, BTCUSDm)
  s = s.replace(/^((?:US30|USTEC|NAS100|US100|US500|SPX500|DE30|DE40|GER30|GER40|UK100|JP225|HK50|AUS200|EU50|FR40|USOIL|UKOIL|WTI|BRENT|NGAS|DXY|USDX|BTCUSD|ETHUSD|SOLUSD|XRPUSD|ADAUSD|BNBUSD|DOGEUSD|LTCUSD|BCHUSD|DOTUSD|LINKUSD|AVAXUSD)(?:USDT|USDC)?)[MCIRPZ]$/i, '$1');
  return s.replace(/[^A-Z0-9]/g, '');
}

/**
 * Classify an instrument purely for selecting standard professional pip/point size.
 */
export function classifyBrokerUnitAssetClass(
  symbolCode?: string | null,
  category?: string | null
): CanonicalUnitAssetClass {
  const clean = normalizeSymbolKeyForUnit(symbolCode);
  const cat = String(category || '').toLowerCase().trim();

  if (clean) {
    // Gold (XAU, GOLD, XAUT, PAXG)
    if (clean.startsWith('XAU') || clean.startsWith('GOLD') || clean.startsWith('PAXG')) {
      return 'gold';
    }
    // Platinum & Palladium
    if (
      clean.startsWith('XPT') ||
      clean.startsWith('XPD') ||
      clean.includes('PLATINUM') ||
      clean.includes('PALLADIUM')
    ) {
      return 'platinum_palladium';
    }
    // Silver
    if (clean.startsWith('XAG') || clean.startsWith('SILVER')) {
      return 'silver';
    }
    // Industrial Metals
    if (
      clean.startsWith('XCU') ||
      clean.startsWith('XAL') ||
      clean.startsWith('XNI') ||
      clean.startsWith('XPB') ||
      clean.startsWith('XZN') ||
      clean.includes('COPPER') ||
      clean.includes('ALUMIN')
    ) {
      return 'industrial_metal';
    }
    // Crude Oil & Energies
    if (
      clean.includes('USOIL') ||
      clean.includes('UKOIL') ||
      clean.includes('WTI') ||
      clean.includes('BRENT') ||
      clean.startsWith('XTI') ||
      clean.startsWith('XBR') ||
      clean === 'CLUSDT' ||
      clean === 'BZUSDT' ||
      clean === 'OIL' ||
      clean.endsWith('OIL')
    ) {
      return 'crude_oil';
    }
    // Natural Gas
    if (
      clean.startsWith('XNG') ||
      clean.includes('NATGAS') ||
      clean.includes('NGAS') ||
      clean.includes('GAS')
    ) {
      return 'natural_gas';
    }
    // US Dollar Index
    if (clean === 'DXY' || clean === 'USDX' || clean === 'DX' || clean.startsWith('DXY')) {
      return 'dxy';
    }
    // Equity Indices
    if (
      cat === 'indices' ||
      cat === 'index' ||
      cat === 'indeks' ||
      KNOWN_INDICES_RE.test(clean)
    ) {
      return 'index';
    }
    // Crypto
    if (
      cat === 'crypto' ||
      cat === 'kripto' ||
      HIGH_PRICE_CRYPTO_RE.test(clean) ||
      MID_PRICE_CRYPTO_RE.test(clean) ||
      LOW_PRICE_CRYPTO_RE.test(clean) ||
      (clean.length >= 6 && (clean.endsWith('USDT') || clean.endsWith('USDC') || clean.endsWith('BUSD')))
    ) {
      return 'crypto';
    }
    // Stocks / Equities
    if (
      cat === 'stocks' ||
      cat === 'stock' ||
      cat === 'saham' ||
      cat === 'equity' ||
      cat === 'equities' ||
      /^(AAPL|TSLA|NVDA|MSFT|GOOG|GOOGL|AMZN|META|NFLX|AMD|INTC|AVGO|ORCL|CRM|ADBE|PYPL|SQ|COIN|PLTR|UBER|SHOP|SNAP|SPOT|ZM|ABNB|DIS|JPM|BAC|WFC|GS|MS|C|V|MA|KO|PEP|MCD|SBUX|NKE|WMT|COST|HD|PG|JNJ|PFE|MRNA|UNH|XOM|CVX|BA|CAT|GE|IBM|BABA|JD|NIO|TSM|ASML|SONY|SAP)$/.test(
        clean
      )
    ) {
      return 'stock';
    }
    // JPY Forex pairs
    if (clean.length === 6 && clean.endsWith('JPY')) {
      return 'forex_jpy';
    }
    // Large-unit Forex quote currencies (e.g. USDHUF, USDIDR, USDKRW)
    if (clean.length === 6 && LARGE_UNIT_FX_CURRENCIES.has(clean.slice(3, 6))) {
      return 'forex_large';
    }
    // Standard 6-letter Forex pairs
    if (
      cat === 'forex' ||
      /^(EUR|GBP|AUD|NZD|USD|CAD|CHF|JPY|SGD|HKD|NOK|SEK|DKK|PLN|CZK|ZAR|MXN|TRY|CNH|CNY|THB|MYR|PHP|BRL|RUB|INR|SAR|AED|ILS|RON|BGN|HRK)[A-Z]{3}$/.test(
        clean
      )
    ) {
      return 'forex';
    }
  }

  if (cat === 'indices' || cat === 'index' || cat === 'indeks') return 'index';
  if (cat === 'crypto' || cat === 'kripto') return 'crypto';
  if (cat === 'stocks' || cat === 'stock' || cat === 'saham' || cat === 'equity') return 'stock';
  if (cat === 'forex') return 'forex';

  return 'unknown';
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

function clampPipToBrokerStep(pipSize: number, pointSize: number, tickSize?: number | null): number {
  const minStep =
    typeof tickSize === 'number' && Number.isFinite(tickSize) && tickSize > pointSize
      ? tickSize
      : pointSize;
  const safe = Number.isFinite(pipSize) && pipSize > 0 ? pipSize : minStep;
  return Number(Math.max(safe, minStep).toPrecision(10));
}

/**
 * Derive accurate, professional standard pip/point size for any symbol & broker precision.
 * Always guarantees `pipSize >= max(pointSize, tickSize)` from the connected broker.
 *
 * Examples (identical pip value regardless of 2-digit vs 3-digit or 4-digit vs 5-digit feeds):
 * - EURUSD (5d 0.00001 / 4d 0.0001)   -> 0.0001
 * - USDJPY (3d 0.001   / 2d 0.01)     -> 0.01
 * - XAUUSD (3d 0.001   / 2d 0.01)     -> 0.1    ($0.10 move = 1 pip, $0.20 spread = 2.0 pips)
 * - XAGUSD (3d 0.001   / 2d 0.01)     -> 0.01
 * - XPTUSD / XPDUSD (2d / 3d)         -> 0.1
 * - USOIL / UKOIL (3d / 2d)           -> 0.01
 * - XNGUSD / NGAS (3d / 2d)           -> 0.01
 * - US30 / USTEC / US500 / DE40 (0-2d)-> 1.0    (pts)
 * - BTCUSD / ETHUSD / BNBUSD (2d)     -> 1.0    ($1.00 move = 1 pt)
 * - SOLUSD / LTCUSD / AVAXUSD (2d)    -> 0.1
 * - XRPUSD / ADAUSD / DOGEUSD (4-5d)  -> 0.0001
 * - Stocks (AAPL, TSLA, NVDA, 2d)     -> 0.01   (pts)
 */
export function deriveBrokerPipSize(
  digits: number,
  explicitPoint?: number | null,
  explicitTickSize?: number | null,
  symbolCode?: string | null,
  category?: string | null,
  referencePrice?: number | null
): number {
  const safeDigits = Math.max(0, Math.min(10, Math.round(Number.isFinite(digits) ? digits : 0)));
  const pointSize = deriveBrokerPointSize(safeDigits, explicitPoint);
  const assetClass = classifyBrokerUnitAssetClass(symbolCode, category);
  const clean = normalizeSymbolKeyForUnit(symbolCode);
  const refPx =
    typeof referencePrice === 'number' && Number.isFinite(referencePrice) && referencePrice > 0
      ? referencePrice
      : null;

  let base: number;
  switch (assetClass) {
    case 'gold':
    case 'platinum_palladium':
      base = 0.1;
      break;
    case 'silver':
    case 'crude_oil':
    case 'natural_gas':
    case 'dxy':
    case 'forex_jpy':
    case 'stock':
      base = 0.01;
      break;
    case 'industrial_metal':
      base = refPx !== null && refPx >= 500 ? 1 : 0.01;
      break;
    case 'index':
      base = 1;
      break;
    case 'crypto':
      if (HIGH_PRICE_CRYPTO_RE.test(clean) || (refPx !== null && refPx >= 500)) {
        base = 1;
      } else if (MID_PRICE_CRYPTO_RE.test(clean) || (refPx !== null && refPx >= 20)) {
        base = refPx !== null && refPx < 100 ? 0.01 : 0.1;
      } else if (LOW_PRICE_CRYPTO_RE.test(clean) || (refPx !== null && refPx < 20)) {
        if (safeDigits >= 6) base = 0.00001;
        else if (safeDigits >= 4) base = 0.0001;
        else if (safeDigits === 3) base = 0.001;
        else base = 0.01;
      } else {
        // Unknown crypto without referencePrice: infer cleanly from broker digits
        if (safeDigits <= 1) base = 1;
        else if (safeDigits === 2) base = 1;
        else if (safeDigits === 3) base = 0.01;
        else if (safeDigits === 4 || safeDigits === 5) base = 0.0001;
        else base = 0.00001;
      }
      break;
    case 'forex_large':
      base = safeDigits === 0 ? 1 : safeDigits === 1 ? 0.1 : 0.01;
      break;
    case 'forex':
      // Standard 4/5-digit FX = 0.0001; 2/3-digit FX (e.g. JPY/HUF crosses) = 0.01; 0/1-digit = 1/0.1
      if (safeDigits >= 4) base = 0.0001;
      else if (safeDigits >= 2) base = 0.01;
      else if (safeDigits === 1) base = 0.1;
      else base = 1;
      break;
    case 'unknown':
    default:
      if (safeDigits >= 4) base = 0.0001;
      else if (safeDigits >= 2) base = 0.01;
      else base = 1;
      break;
  }

  return clampPipToBrokerStep(base, pointSize, explicitTickSize);
}

/**
 * Infer decimal places purely from a numeric step (e.g. point = 0.001 -> 3).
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
 * Build complete unit conversion metadata from broker symbol precision + instrument class.
 */
export function getBrokerUnitInfo(spec?: BrokerSymbolSpecLike | null): BrokerUnitInfo {
  const symbolCode = spec?.brokerSymbol || spec?.symbol || spec?.code;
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
  const referencePrice =
    typeof spec?.referencePrice === 'number' && spec.referencePrice > 0
      ? spec.referencePrice
      : typeof spec?.bid === 'number' && spec.bid > 0
        ? spec.bid
        : typeof spec?.ask === 'number' && spec.ask > 0
          ? spec.ask
          : typeof spec?.defaultPrice === 'number' && spec.defaultPrice > 0
            ? spec.defaultPrice
            : undefined;

  const pipSize = deriveBrokerPipSize(
    digits,
    pointSize,
    explicitTickSize,
    symbolCode,
    spec?.category,
    referencePrice
  );
  const pointsPerPip = pointSize > 0 ? Math.max(1, Math.round(pipSize / pointSize)) : 1;
  const assetClass = classifyBrokerUnitAssetClass(symbolCode, spec?.category);
  const pipLabel: 'pips' | 'pts' =
    assetClass === 'index' ||
    assetClass === 'stock' ||
    assetClass === 'crypto' ||
    assetClass === 'crude_oil' ||
    assetClass === 'natural_gas' ||
    (pointsPerPip === 1 && digits === 0)
      ? 'pts'
      : 'pips';

  return {
    digits,
    pointSize,
    pointMultiplier: pointSize > 0 ? Number((1 / pointSize).toPrecision(10)) : 1,
    tickSize,
    pipSize,
    pipMultiplier: pipSize > 0 ? Number((1 / pipSize).toPrecision(10)) : 1,
    pointsPerPip,
    pipLabel,
    pointLabel: 'pts',
    pipDecimals: 1,
  };
}

/**
 * Rescale a stored pip distance from an old `fromPipSize` to the authoritative `toPipSize`.
 * Prevents mixing stale cached signal pips (e.g. old 0.01 gold pips) with accurate 0.1 pips.
 */
export function rescalePipsBetweenUnits(
  pips: number,
  fromPipSize?: number | null,
  toPipSize?: number | null
): number {
  if (!Number.isFinite(pips)) return 0;
  if (
    typeof fromPipSize !== 'number' ||
    !Number.isFinite(fromPipSize) ||
    fromPipSize <= 0 ||
    typeof toPipSize !== 'number' ||
    !Number.isFinite(toPipSize) ||
    toPipSize <= 0
  ) {
    return Number(pips.toFixed(1));
  }
  if (Math.abs(fromPipSize - toPipSize) <= Math.min(fromPipSize, toPipSize) * 1e-4) {
    return Number(pips.toFixed(1));
  }
  return Number(((pips * fromPipSize) / toPipSize).toFixed(1));
}

/**
 * Format a numeric unit size (e.g. 0.1, 0.01, 0.0001, 1) without floating-point noise.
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
    const refPrice =
      typeof s.referencePrice === 'number' && s.referencePrice > 0
        ? s.referencePrice
        : typeof s.bid === 'number' && s.bid > 0
          ? s.bid
          : typeof s.ask === 'number' && s.ask > 0
            ? s.ask
            : s.defaultPrice;
    const normalized: BrokerSymbolSpecLike = {
      ...s,
      symbol: rawName,
      digits,
      decimals: digits,
      point,
      tickSize,
      pipSize: deriveBrokerPipSize(digits, point, tickSize, rawName, s.category, refPrice),
      specsVersion: BROKER_SPECS_VERSION,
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
