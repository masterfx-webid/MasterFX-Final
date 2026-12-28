import {
  BacktestAccountState,
  BacktestCurrency,
  BacktestOffsetUnit,
  BacktestOrderType,
  BacktestPosition,
  BacktestTransaction,
  SymbolInfo,
} from '../types';
import { findSymbolById, findCanonicalSymbolForBroker, resolveCanonicalSymbolCode } from '../constants/symbols';
import {
  BrokerSymbolSpecLike,
  calculateBrokerPnlFromTicks,
  deriveBrokerPipSize,
  getActiveBrokerSymbolSpec,
  getBrokerUnitInfo,
} from '../utils/brokerUnitMath';
import { marketPriceService } from './marketPriceService';

const BACKTEST_STORAGE_KEY = 'masterfx_backtest_account_v1';
const LAST_USDIDR_CACHE_KEY = 'masterfx_last_biquote_usdidr_v1';
const DEFAULT_INITIAL_BALANCE = 1000.0;
const DEFAULT_USD_IDR_RATE = 16800;

export function getUsdToIdrRate(): number {
  const tickerPrice = marketPriceService.getTicker('bq_USDIDR')?.price;
  const hasLive = marketPriceService.hasLiveQuote('bq_USDIDR');

  if (hasLive && typeof tickerPrice === 'number' && Number.isFinite(tickerPrice) && tickerPrice >= 1000) {
    if (typeof window !== 'undefined') {
      try {
        const cached = localStorage.getItem(LAST_USDIDR_CACHE_KEY);
        if (cached !== String(tickerPrice)) {
          localStorage.setItem(LAST_USDIDR_CACHE_KEY, String(tickerPrice));
        }
      } catch {
        // ignore storage errors
      }
    }
    return tickerPrice;
  }

  if (typeof window !== 'undefined') {
    try {
      const cachedRaw = localStorage.getItem(LAST_USDIDR_CACHE_KEY);
      const cachedVal = cachedRaw ? Number(cachedRaw) : NaN;
      if (Number.isFinite(cachedVal) && cachedVal >= 1000) {
        return cachedVal;
      }
    } catch {
      // ignore storage errors
    }
  }

  if (typeof tickerPrice === 'number' && Number.isFinite(tickerPrice) && tickerPrice >= 1000) {
    return tickerPrice;
  }
  return DEFAULT_USD_IDR_RATE;
}

export async function refreshLiveUsdIdrRate(): Promise<number> {
  await marketPriceService.fetchConversionRatesOnce(['USDIDR']);
  return getUsdToIdrRate();
}

export function normalizeBacktestCurrency(currency?: string | null): BacktestCurrency {
  if (currency === 'IDR' || currency === 'CENT' || currency === 'USD') {
    return currency;
  }
  return 'USD';
}

export function getCurrencyMultiplier(currency: BacktestCurrency = 'USD'): number {
  const cur = normalizeBacktestCurrency(currency);
  if (cur === 'CENT') return 100;
  if (cur === 'IDR') return getUsdToIdrRate();
  return 1;
}

/**
 * Broker lot contract scaling factor relative to 1 Standard Lot:
 * - USD & IDR Standard/Pro accounts: 1 lot = 1 Standard Lot (e.g. 100,000 FX / 100 oz Gold)
 * - CENT (USC) Standard Cent account (Exness -c): 1 cent lot = 0.01 Standard Lot (e.g. 1,000 FX / 1 oz Gold)
 */
export function getLotContractMultiplier(currency: BacktestCurrency = 'USD'): number {
  const cur = normalizeBacktestCurrency(currency);
  return cur === 'CENT' ? 0.01 : 1;
}

/**
 * Combined multiplier from (1 standard-lot USD PnL/Margin) to account currency PnL/Margin:
 * - USD: 1 * 1 = 1
 * - CENT: 0.01 (cent contract size) * 100 (USD -> USC) = 1
 * - IDR: 1 (standard contract size) * live USDIDR
 */
export function getPositionPnlMultiplier(currency: BacktestCurrency = 'USD'): number {
  return getLotContractMultiplier(currency) * getCurrencyMultiplier(currency);
}

export function getCurrencyDecimals(currency: BacktestCurrency = 'USD'): number {
  return normalizeBacktestCurrency(currency) === 'IDR' ? 0 : 2;
}

export function roundCurrencyAmount(value: number, currency: BacktestCurrency = 'USD'): number {
  if (!Number.isFinite(value)) return 0;
  const decimals = getCurrencyDecimals(currency);
  if (decimals === 0) return Math.round(value);
  return Number(value.toFixed(decimals));
}

export function formatCurrencyNumber(
  value: number,
  currency: BacktestCurrency = 'USD',
  options?: { signed?: boolean; abs?: boolean }
): string {
  const cur = normalizeBacktestCurrency(currency);
  const decimals = getCurrencyDecimals(cur);
  const rounded = roundCurrencyAmount(value, cur);
  const absStr = Math.abs(rounded).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  if (options?.abs) return absStr;
  if (options?.signed) {
    if (rounded > 0) return `+${absStr}`;
    if (rounded < 0) return `-${absStr}`;
    return absStr;
  }
  return rounded < 0 ? `-${absStr}` : absStr;
}

export function formatCurrencyWithCode(
  value: number,
  currency: BacktestCurrency = 'USD',
  options?: { signed?: boolean }
): string {
  const cur = normalizeBacktestCurrency(currency);
  return `${formatCurrencyNumber(value, cur, { signed: options?.signed })} ${cur}`;
}

export function formatCurrencyCompact(
  value: number,
  currency: BacktestCurrency = 'USD',
  options?: { signed?: boolean }
): string {
  const cur = normalizeBacktestCurrency(currency);
  const rounded = roundCurrencyAmount(value, cur);
  const absStr = formatCurrencyNumber(rounded, cur, { abs: true });
  const sign = options?.signed
    ? rounded > 0
      ? '+'
      : rounded < 0
      ? '-'
      : ''
    : rounded < 0
    ? '-'
    : '';

  if (cur === 'IDR') {
    return `${sign}Rp${absStr}`;
  }
  if (cur === 'CENT') {
    return `${sign}${absStr}¢`;
  }
  return `${sign}$${absStr}`;
}

export interface BacktestExecutionEvent {
  type: 'pending_triggered' | 'tp_hit' | 'sl_hit' | 'stop_out' | 'pending_cancelled_margin';
  position: BacktestPosition;
  price: number;
  pnl?: number;
}

export interface SymbolSpec {
  contractSize: number;
  pipSize: number;
  pointSize?: number;
  tickSize?: number;
  tickValue?: number;
  tickValueProfit?: number;
  tickValueLoss?: number;
  brokerSpec?: BrokerSymbolSpecLike;
  quoteConversion: (price: number) => number;
}

const FALLBACK_DIRECT_USD_RATES: Record<string, number> = {
  EUR: 1.12,
  GBP: 1.32,
  AUD: 0.69,
  NZD: 0.56,
  XAU: 4195,
  XAG: 60.8,
};

const FALLBACK_INVERSE_USD_RATES: Record<string, number> = {
  JPY: 158,
  CAD: 1.42,
  CHF: 0.83,
  HKD: 7.78,
  SGD: 1.34,
  CNH: 7.25,
  CNY: 7.25,
  THB: 34.0,
  ZAR: 18.0,
  SEK: 10.5,
  NOK: 10.8,
  DKK: 6.7,
  PLN: 3.9,
  MXN: 20.0,
  TRY: 35.0,
  HUF: 360.0,
  CZK: 23.0,
  KRW: 1400.0,
  TWD: 32.0,
  INR: 85.0,
  ILS: 3.6,
};

const CRYPTO_BASE_CODES = new Set([
  'BTC', 'ETH', 'SOL', 'XRP', 'BNB', 'ADA', 'DOGE', 'AVAX', 'LINK', 'LTC',
  'BCH', 'SUI', 'DOT', 'NEAR', '1INCH', 'AAVE', 'ALGO', 'ANKR', 'API3', 'APT',
  'ARB', 'AR', 'ATOM', 'AXS', 'BAT', 'BONK', 'CAKE', 'CELO', 'CHZ', 'COMP',
  'CRV', 'DASH', 'DYDX', 'ENJ', 'ENS', 'ETC', 'FIL', 'GALA', 'GMX', 'HBAR',
  'HT', 'HYPE', 'IOST', 'JASMY', 'KSM', 'MANA', 'MATIC', 'ONE', 'PAXG', 'PEPE',
  'QNT', 'ROSE', 'SHIB', 'SNX', 'TAO', 'THETA', 'UNI', 'VET', 'XAUT', 'XLM',
  'XTZ', 'YFI', 'ZEC', 'ZIL',
]);

const KNOWN_QUOTE_SUFFIXES_3 = [
  'USD', 'EUR', 'GBP', 'AUD', 'NZD', 'JPY', 'CAD', 'CHF', 'IDR',
  'SGD', 'HKD', 'CNH', 'CNY', 'THB', 'ZAR', 'KRW', 'XAU', 'XAG',
];

function getCurrencyUsdRate(currency: string): number {
  const c = (currency || 'USD').toUpperCase();
  if (c === 'USD' || c === 'USDT' || c === 'USDC' || c === 'BUSD' || c === 'DAI') return 1;
  if (c === 'IDR') {
    const idrRate = getUsdToIdrRate();
    return idrRate > 0 ? 1 / idrRate : 1 / DEFAULT_USD_IDR_RATE;
  }

  const directTicker = marketPriceService.getTicker(`bq_${c}USD`)?.price;
  if (typeof directTicker === 'number' && directTicker > 0) {
    return directTicker;
  }

  const inverseTicker = marketPriceService.getTicker(`bq_USD${c}`)?.price;
  if (typeof inverseTicker === 'number' && inverseTicker > 0) {
    return 1 / inverseTicker;
  }

  if (FALLBACK_DIRECT_USD_RATES[c]) {
    return FALLBACK_DIRECT_USD_RATES[c];
  }
  if (FALLBACK_INVERSE_USD_RATES[c]) {
    return 1 / FALLBACK_INVERSE_USD_RATES[c];
  }
  return 1;
}

export function getSymbolSpec(symbolCode: string, referencePrice = 100): SymbolSpec {
  const rawUpper = (symbolCode || 'XAUUSD').replace(/^bq_broker_/i, '').replace(/^bq_/i, '').toUpperCase();
  const brokerSpec = getActiveBrokerSymbolSpec(symbolCode) || getActiveBrokerSymbolSpec(rawUpper);
  const code = resolveCanonicalSymbolCode(rawUpper) || rawUpper;
  const symMeta = findSymbolById(`bq_${code}`) || findCanonicalSymbolForBroker(rawUpper);
  const unitInfo = brokerSpec
    ? getBrokerUnitInfo({
        ...brokerSpec,
        symbol: brokerSpec.symbol || code || rawUpper,
        category: brokerSpec.category ?? symMeta?.category,
        referencePrice: referencePrice > 0 ? referencePrice : brokerSpec.bid ?? brokerSpec.ask,
      })
    : getBrokerUnitInfo({
        symbol: code || rawUpper,
        category: symMeta?.category,
        digits: symMeta?.decimals ?? 5,
        point: symMeta?.point,
        tickSize: symMeta?.tickSize,
        referencePrice: referencePrice > 0 ? referencePrice : symMeta?.defaultPrice,
      });
  const unifiedPipSize =
    unitInfo.pipSize > 0
      ? unitInfo.pipSize
      : deriveBrokerPipSize(
          symMeta?.decimals ?? 5,
          symMeta?.point,
          symMeta?.tickSize,
          code || rawUpper,
          symMeta?.category,
          referencePrice > 0 ? referencePrice : symMeta?.defaultPrice
        );

  if (brokerSpec && typeof brokerSpec.contractSize === 'number' && brokerSpec.contractSize > 0) {
    const profitCurrency = (brokerSpec.currencyProfit || 'USD').toUpperCase();
    return {
      contractSize: brokerSpec.contractSize,
      pipSize: unifiedPipSize,
      pointSize: unitInfo.pointSize,
      tickSize: unitInfo.tickSize,
      tickValue: brokerSpec.tickValue,
      tickValueProfit: brokerSpec.tickValueProfit,
      tickValueLoss: brokerSpec.tickValueLoss,
      brokerSpec,
      quoteConversion: () => getCurrencyUsdRate(profitCurrency),
    };
  }

  // Precious Metals (Exness standard: XAU 100 oz, XAG 5,000 oz, XPT/XPD 100 oz)
  if (code.startsWith('XAU') || code.startsWith('XAUT') || code.startsWith('PAXG')) {
    const rawQuote = code.startsWith('XAUT')
      ? code.slice(4) || 'USD'
      : code.startsWith('PAXG')
        ? code.slice(4) || 'USD'
        : code.slice(3) || 'USD';
    const quote = rawQuote === 'USDT' || rawQuote === 'USDC' ? 'USD' : rawQuote;
    return {
      contractSize: 100,
      pipSize: unifiedPipSize,
      quoteConversion: () => getCurrencyUsdRate(quote),
    };
  }
  if (code.startsWith('XAG')) {
    const rawQuote = code.slice(3) || 'USD';
    const quote = rawQuote === 'USDT' || rawQuote === 'USDC' ? 'USD' : rawQuote;
    return {
      contractSize: 5000,
      pipSize: unifiedPipSize,
      quoteConversion: () => getCurrencyUsdRate(quote),
    };
  }
  if (code.startsWith('XPT') || code.startsWith('XPD')) {
    const rawQuote = code.slice(3) || 'USD';
    const quote = rawQuote === 'USDT' || rawQuote === 'USDC' ? 'USD' : rawQuote;
    return {
      contractSize: 100,
      pipSize: unifiedPipSize,
      quoteConversion: () => getCurrencyUsdRate(quote),
    };
  }

  // Industrial Metals (Exness LME metals: 1 tonne per standard lot)
  if (
    code === 'XCUUSD' ||
    code === 'XALUSD' ||
    code === 'XNIUSD' ||
    code === 'XPBUSD' ||
    code === 'XZNUSD'
  ) {
    return {
      contractSize: 1,
      pipSize: unifiedPipSize,
      quoteConversion: () => 1,
    };
  }

  // Oil & Energies (Exness official: USOIL & UKOIL = 1,000 BBL; XNGUSD = 10,000 MMBtu)
  if (code === 'COPPERUSDT') {
    return {
      contractSize: 1000,
      pipSize: unifiedPipSize,
      quoteConversion: () => 1,
    };
  }
  if (code.includes('OIL') || code === 'CLUSDT' || code === 'BZUSDT') {
    return {
      contractSize: 1000,
      pipSize: unifiedPipSize,
      quoteConversion: () => 1,
    };
  }
  if (code.includes('GAS') || code === 'XNGUSD' || code === 'NGAS') {
    return {
      contractSize: 10000,
      pipSize: unifiedPipSize,
      quoteConversion: () => 1,
    };
  }

  // Indices (Exness official: 1 contract per standard lot; _X10 = 10; _X100 = 100)
  if (code === 'US30_X10') {
    return { contractSize: 10, pipSize: unifiedPipSize, quoteConversion: () => 1 };
  }
  if (code === 'US500_X100' || code === 'USTEC_X100') {
    return { contractSize: 100, pipSize: unifiedPipSize, quoteConversion: () => 1 };
  }
  if (
    code === 'USTEC' ||
    code === 'NAS100' ||
    code === 'US30' ||
    code === 'US500' ||
    code === 'SPX500' ||
    code === 'US2000' ||
    code === 'DE30' ||
    code === 'GER40' ||
    code === 'FR40' ||
    code === 'FRA40' ||
    code === 'ESTX50' ||
    code === 'STOXX50' ||
    code === 'NETH25' ||
    code === 'SWI20' ||
    code === 'UK100' ||
    code === 'AUS200' ||
    code === 'JP225' ||
    code === 'JPN225' ||
    code === 'HK50' ||
    code === 'HSTECH' ||
    code === 'CHINA50' ||
    code === 'CHINA_H' ||
    code === 'TAIEX' ||
    code === 'VIX' ||
    code === 'DXY' ||
    code === 'USDINDEX'
  ) {
    const conv =
      code === 'DE30' ||
      code === 'GER40' ||
      code === 'FR40' ||
      code === 'FRA40' ||
      code === 'ESTX50' ||
      code === 'STOXX50' ||
      code === 'NETH25'
        ? () => getCurrencyUsdRate('EUR')
        : code === 'UK100'
        ? () => getCurrencyUsdRate('GBP')
        : code === 'SWI20'
        ? () => getCurrencyUsdRate('CHF')
        : code === 'AUS200'
        ? () => getCurrencyUsdRate('AUD')
        : code === 'JP225' || code === 'JPN225'
        ? () => getCurrencyUsdRate('JPY')
        : code === 'HK50' || code === 'HSTECH' || code === 'CHINA_H'
        ? () => getCurrencyUsdRate('HKD')
        : () => 1;
    return {
      contractSize: 1,
      pipSize: unifiedPipSize,
      quoteConversion: conv,
    };
  }

  // Crypto (Exness standard: BTC/ETH/BCH/BNB = 1 coin; altcoins scaled by USD unit value; quote converted to USD)
  let cryptoQuote = '';
  let cryptoBase = '';
  if (code.endsWith('USDT') || code.endsWith('USDC')) {
    cryptoQuote = 'USD';
    cryptoBase = code.slice(0, -4);
  } else {
    for (const q of KNOWN_QUOTE_SUFFIXES_3) {
      if (code.length > q.length && code.endsWith(q)) {
        const candidateBase = code.slice(0, -q.length);
        if (CRYPTO_BASE_CODES.has(candidateBase) || symMeta?.category === 'Crypto') {
          cryptoBase = candidateBase;
          cryptoQuote = q;
          break;
        }
      }
    }
  }

  if (cryptoBase || symMeta?.category === 'Crypto') {
    const q = cryptoQuote || 'USD';
    const quoteToUsd = getCurrencyUsdRate(q);
    const refUsd = referencePrice * quoteToUsd;
    const isOneCoin =
      cryptoBase === 'BTC' ||
      cryptoBase === 'ETH' ||
      cryptoBase === 'BCH' ||
      cryptoBase === 'BNB' ||
      cryptoBase === 'AAVE';
    const contractSize = isOneCoin
      ? 1
      : refUsd >= 50
      ? 1
      : refUsd >= 5
      ? 10
      : refUsd >= 0.5
      ? 100
      : refUsd >= 0.05
      ? 1000
      : refUsd >= 0.005
      ? 10000
      : 100000;
    return {
      contractSize,
      pipSize: unifiedPipSize,
      quoteConversion: () => getCurrencyUsdRate(q),
    };
  }

  // Standard Forex Pairs (6 chars e.g. EURUSD, USDJPY, EURGBP, USDIDR)
  const cleanFx = code.slice(0, 6);
  const base = cleanFx.slice(0, 3);
  const quote = cleanFx.slice(3, 6) || 'USD';

  if (quote === 'USD') {
    return {
      contractSize: 100000,
      pipSize: unifiedPipSize,
      quoteConversion: () => 1,
    };
  }
  if (base === 'USD') {
    return {
      contractSize: 100000,
      pipSize: unifiedPipSize,
      quoteConversion: (px: number) => (px > 0 ? 1 / px : 1),
    };
  }
  return {
    contractSize: 100000,
    pipSize: unifiedPipSize,
    quoteConversion: () => getCurrencyUsdRate(quote),
  };
}

export function calculatePositionPnl(
  pos: Pick<BacktestPosition, 'symbolCode' | 'side' | 'lots' | 'entryPrice'>,
  exitPrice: number,
  currency: BacktestCurrency = 'USD'
): number {
  if (!Number.isFinite(exitPrice) || !Number.isFinite(pos.entryPrice) || !Number.isFinite(pos.lots)) {
    return 0;
  }
  const spec = getSymbolSpec(pos.symbolCode, pos.entryPrice);
  const dir = pos.side === 'BUY' ? 1 : -1;
  const priceDiff = (exitPrice - pos.entryPrice) * dir;
  const tickPnl = calculateBrokerPnlFromTicks({
    priceDiff,
    lots: pos.lots,
    spec: spec.brokerSpec,
  });
  const usdStdPnl =
    tickPnl !== null
      ? tickPnl
      : priceDiff * pos.lots * spec.contractSize * spec.quoteConversion(exitPrice);
  const converted = usdStdPnl * getPositionPnlMultiplier(currency);
  return roundCurrencyAmount(converted, currency);
}

export function calculatePipsBetween(
  symbolCode: string,
  entryPrice: number,
  targetPrice: number,
  side: 'BUY' | 'SELL'
): number {
  const spec = getSymbolSpec(symbolCode, entryPrice);
  const dir = side === 'BUY' ? 1 : -1;
  const diff = (targetPrice - entryPrice) * dir;
  return Number((diff / spec.pipSize).toFixed(1));
}

export function resolveTargetPriceFromOffset(
  symbolCode: string,
  entryPrice: number,
  side: 'BUY' | 'SELL',
  lots: number,
  balance: number,
  unit: BacktestOffsetUnit,
  rawValue: number,
  isTakeProfit: boolean,
  decimals: number,
  currency: BacktestCurrency = 'USD'
): number | null {
  if (!Number.isFinite(rawValue)) return null;
  const spec = getSymbolSpec(symbolCode, entryPrice);
  const dir = side === 'BUY' ? 1 : -1;
  const targetDir = isTakeProfit ? 1 : -1;

  if (unit === 'price') {
    if (rawValue <= 0) return null;
    return Number(rawValue.toFixed(decimals));
  }

  if (unit === 'pips') {
    const absPips = Math.abs(rawValue);
    const signedPriceDelta = absPips * spec.pipSize * dir * targetDir;
    const price = entryPrice + signedPriceDelta;
    return price > 0 ? Number(price.toFixed(decimals)) : null;
  }

  if (unit === 'usd') {
    const mult = getPositionPnlMultiplier(currency);
    const absStdUsd = Math.abs(rawValue) / (mult > 0 ? mult : 1);
    const usdPerPriceUnit = lots * spec.contractSize * spec.quoteConversion(entryPrice);
    if (usdPerPriceUnit <= 0) return null;
    const priceDelta = absStdUsd / usdPerPriceUnit;
    const price = entryPrice + priceDelta * dir * targetDir;
    return price > 0 ? Number(price.toFixed(decimals)) : null;
  }

  if (unit === 'percent') {
    const absPct = Math.abs(rawValue);
    const targetAccountMoney = (Math.max(1, balance) * absPct) / 100;
    const mult = getPositionPnlMultiplier(currency);
    const targetStdUsd = targetAccountMoney / (mult > 0 ? mult : 1);
    const usdPerPriceUnit = lots * spec.contractSize * spec.quoteConversion(entryPrice);
    if (usdPerPriceUnit <= 0) return null;
    const priceDelta = targetStdUsd / usdPerPriceUnit;
    const price = entryPrice + priceDelta * dir * targetDir;
    return price > 0 ? Number(price.toFixed(decimals)) : null;
  }

  return null;
}

export function formatOffsetDisplayValue(
  symbolCode: string,
  entryPrice: number,
  targetPrice: number | null | undefined,
  side: 'BUY' | 'SELL',
  lots: number,
  balance: number,
  unit: BacktestOffsetUnit,
  decimals: number,
  currency: BacktestCurrency = 'USD'
): string {
  if (targetPrice === null || targetPrice === undefined || !Number.isFinite(targetPrice) || targetPrice <= 0) {
    return '';
  }
  if (unit === 'price') {
    return targetPrice.toFixed(decimals);
  }
  if (unit === 'pips') {
    return String(calculatePipsBetween(symbolCode, entryPrice, targetPrice, side));
  }
  if (unit === 'usd') {
    return String(calculatePositionPnl({ symbolCode, side, lots, entryPrice }, targetPrice, currency));
  }
  if (unit === 'percent') {
    const money = calculatePositionPnl({ symbolCode, side, lots, entryPrice }, targetPrice, currency);
    const pct = balance > 0 ? (money / balance) * 100 : 0;
    return pct.toFixed(2);
  }
  return targetPrice.toFixed(decimals);
}

function resolveSafePositionPrice(
  pos: Pick<BacktestPosition, 'symbolId' | 'entryPrice' | 'isReplayTrade'>,
  activeSymbolId: string,
  activeLivePrice: number | null,
  options?: { isReplayEvaluation?: boolean }
): { price: number; hasReliablePrice: boolean } {
  if (
    options?.isReplayEvaluation !== undefined &&
    Boolean(pos.isReplayTrade) !== options.isReplayEvaluation
  ) {
    return { price: pos.entryPrice, hasReliablePrice: false };
  }
  if (
    pos.symbolId === activeSymbolId &&
    typeof activeLivePrice === 'number' &&
    Number.isFinite(activeLivePrice) &&
    activeLivePrice > 0
  ) {
    return { price: activeLivePrice, hasReliablePrice: true };
  }
  if (marketPriceService.hasLiveQuote(pos.symbolId)) {
    const ticker = marketPriceService.getTicker(pos.symbolId);
    if (ticker && typeof ticker.price === 'number' && Number.isFinite(ticker.price) && ticker.price > 0) {
      return { price: ticker.price, hasReliablePrice: true };
    }
  }
  return { price: pos.entryPrice, hasReliablePrice: false };
}

export function getBacktestLivePrice(
  symbolId: string,
  activeSymbolId: string,
  activeLivePrice: number | null,
  fallbackPrice?: number
): number {
  if (
    symbolId === activeSymbolId &&
    typeof activeLivePrice === 'number' &&
    Number.isFinite(activeLivePrice) &&
    activeLivePrice > 0
  ) {
    return activeLivePrice;
  }
  if (marketPriceService.hasLiveQuote(symbolId)) {
    const ticker = marketPriceService.getTicker(symbolId);
    if (ticker && typeof ticker.price === 'number' && Number.isFinite(ticker.price) && ticker.price > 0) {
      return ticker.price;
    }
  }
  if (typeof fallbackPrice === 'number' && Number.isFinite(fallbackPrice) && fallbackPrice > 0) {
    return fallbackPrice;
  }
  const ticker = marketPriceService.getTicker(symbolId);
  if (ticker && typeof ticker.price === 'number' && Number.isFinite(ticker.price) && ticker.price > 0) {
    return ticker.price;
  }
  const sym = findSymbolById(symbolId) || findCanonicalSymbolForBroker(symbolId);
  return sym?.defaultPrice ?? 100;
}

export function createDefaultBacktestAccount(): BacktestAccountState {
  return {
    accountNumber: '416582636',
    accountLabel: 'Standard',
    currency: 'USD',
    balance: DEFAULT_INITIAL_BALANCE,
    initialBalance: DEFAULT_INITIAL_BALANCE,
    leverage: 1000,
    defaultLots: 0.1,
    oneTapTrading: true,
    showQuickTradeBar: false,
    nextTicket: 1,
    openPositions: [],
    pendingOrders: [],
    closedTrades: [],
    transactions: [],
  };
}

const ONE_TAP_DEFAULT_MIGRATION_KEY = 'masterfx_onetap_default_v1';

export function loadBacktestAccount(): BacktestAccountState {
  if (typeof window === 'undefined') return createDefaultBacktestAccount();
  try {
    const raw = localStorage.getItem(BACKTEST_STORAGE_KEY);
    if (!raw) return createDefaultBacktestAccount();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.balance !== 'number') {
      return createDefaultBacktestAccount();
    }
    let openPositions: BacktestPosition[] = Array.isArray(parsed.openPositions) ? parsed.openPositions : [];
    let pendingOrders: BacktestPosition[] = Array.isArray(parsed.pendingOrders) ? parsed.pendingOrders : [];
    let closedTrades: BacktestPosition[] = Array.isArray(parsed.closedTrades) ? parsed.closedTrades : [];

    const allOrders = [...openPositions, ...pendingOrders, ...closedTrades];
    const hasLegacyTickets =
      (typeof parsed.nextTicket === 'number' && parsed.nextTicket >= 100000) ||
      allOrders.some((o) => typeof o?.ticket !== 'number' || !Number.isFinite(o.ticket) || o.ticket >= 100000 || o.ticket < 1);

    let nextTicket =
      typeof parsed.nextTicket === 'number' && Number.isFinite(parsed.nextTicket) && parsed.nextTicket >= 1
        ? Math.floor(parsed.nextTicket)
        : 1;

    if (hasLegacyTickets) {
      const sorted = [...allOrders].sort((a, b) => {
        const tDiff = (a.openTime || 0) - (b.openTime || 0);
        if (tDiff !== 0) return tDiff;
        const ticketDiff = (a.ticket || 0) - (b.ticket || 0);
        if (ticketDiff !== 0) return ticketDiff;
        return (a.closeTime || 0) - (b.closeTime || 0);
      });
      const ticketMap = new Map<BacktestPosition, number>();
      sorted.forEach((order, idx) => {
        ticketMap.set(order, idx + 1);
      });
      openPositions = openPositions.map((o) => ({ ...o, ticket: ticketMap.get(o) ?? o.ticket }));
      pendingOrders = pendingOrders.map((o) => ({ ...o, ticket: ticketMap.get(o) ?? o.ticket }));
      closedTrades = closedTrades.map((o) => ({ ...o, ticket: ticketMap.get(o) ?? o.ticket }));
      nextTicket = sorted.length + 1;
    } else {
      const maxExisting = allOrders.reduce(
        (max, o) => (typeof o?.ticket === 'number' && o.ticket > max ? o.ticket : max),
        0
      );
      nextTicket = Math.max(1, maxExisting + 1, nextTicket);
    }

    let resolvedOneTap = parsed.oneTapTrading !== undefined ? Boolean(parsed.oneTapTrading) : true;
    try {
      if (!localStorage.getItem(ONE_TAP_DEFAULT_MIGRATION_KEY)) {
        resolvedOneTap = true;
        localStorage.setItem(ONE_TAP_DEFAULT_MIGRATION_KEY, '1');
      }
    } catch {
      // ignore
    }

    const normalizedCurrency = normalizeBacktestCurrency(parsed.currency);
    return {
      ...createDefaultBacktestAccount(),
      ...parsed,
      currency: normalizedCurrency,
      balance: Math.max(0, roundCurrencyAmount(parsed.balance, normalizedCurrency)),
      oneTapTrading: resolvedOneTap,
      showQuickTradeBar: Boolean(parsed.showQuickTradeBar),
      nextTicket,
      openPositions,
      pendingOrders,
      closedTrades,
      transactions: Array.isArray(parsed.transactions) ? parsed.transactions : [],
    };
  } catch {
    return createDefaultBacktestAccount();
  }
}

export function saveBacktestAccount(account: BacktestAccountState): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(BACKTEST_STORAGE_KEY, JSON.stringify(account));
  } catch {
    // ignore storage quota errors
  }
}

export function switchAccountCurrency(
  account: BacktestAccountState,
  targetCurrency: BacktestCurrency
): BacktestAccountState {
  const prevCur = normalizeBacktestCurrency(account.currency);
  const nextCur = normalizeBacktestCurrency(targetCurrency);
  if (prevCur === nextCur) {
    return account.currency === nextCur ? account : { ...account, currency: nextCur };
  }

  const prevMult = getCurrencyMultiplier(prevCur);
  const nextMult = getCurrencyMultiplier(nextCur);
  const ratio = prevMult > 0 ? nextMult / prevMult : 1;

  return {
    ...account,
    currency: nextCur,
    balance: roundCurrencyAmount(account.balance * ratio, nextCur),
    initialBalance: roundCurrencyAmount(account.initialBalance * ratio, nextCur),
    closedTrades: account.closedTrades.map((tr) => ({
      ...tr,
      realizedPnl:
        typeof tr.realizedPnl === 'number'
          ? roundCurrencyAmount(tr.realizedPnl * ratio, nextCur)
          : tr.realizedPnl,
    })),
    transactions: account.transactions.map((tx) => ({
      ...tx,
      amount: roundCurrencyAmount(tx.amount * ratio, nextCur),
      balanceAfter: roundCurrencyAmount(tx.balanceAfter * ratio, nextCur),
    })),
  };
}

export function calculateTotalFloatingPnl(
  account: BacktestAccountState,
  activeSymbolId: string,
  activeLivePrice: number | null
): number {
  const cur = normalizeBacktestCurrency(account.currency);
  let total = 0;
  for (const pos of account.openPositions) {
    const { price: px } = resolveSafePositionPrice(pos, activeSymbolId, activeLivePrice);
    total += calculatePositionPnl(pos, px, cur);
  }
  return roundCurrencyAmount(total, cur);
}

export function calculateOrderRequiredMargin(
  symbolCode: string,
  lots: number,
  price: number,
  leverage: number,
  currency: BacktestCurrency = 'USD'
): number {
  const cur = normalizeBacktestCurrency(currency);
  const mult = getPositionPnlMultiplier(cur);
  const lev = Math.max(1, leverage || 1000);
  const safeLots = Math.max(0.01, Math.min(100, Number((lots || 0.01).toFixed(2))));
  const safePrice = Number.isFinite(price) && price > 0 ? price : 100;
  const spec = getSymbolSpec(symbolCode, safePrice);
  const notionalStdUsd = safePrice * safeLots * spec.contractSize * spec.quoteConversion(safePrice);
  return roundCurrencyAmount((notionalStdUsd / lev) * mult, cur);
}

export function calculateUsedMargin(account: BacktestAccountState): number {
  const cur = normalizeBacktestCurrency(account.currency);
  let margin = 0;
  const lev = Math.max(1, account.leverage || 1000);
  for (const pos of account.openPositions) {
    margin += calculateOrderRequiredMargin(pos.symbolCode, pos.lots, pos.entryPrice, lev, cur);
  }
  return roundCurrencyAmount(margin, cur);
}

export function calculateAccountMarginSnapshot(
  account: BacktestAccountState,
  activeSymbolId: string,
  activeLivePrice: number | null
): {
  currency: BacktestCurrency;
  balance: number;
  floatingPnl: number;
  equity: number;
  usedMargin: number;
  freeMargin: number;
  marginLevel: number;
} {
  const currency = normalizeBacktestCurrency(account.currency);
  const balance = Math.max(0, roundCurrencyAmount(account.balance, currency));
  const floatingPnl = calculateTotalFloatingPnl(account, activeSymbolId, activeLivePrice);
  const equity = roundCurrencyAmount(balance + floatingPnl, currency);
  const usedMargin = calculateUsedMargin(account);
  const freeMargin = Math.max(0, roundCurrencyAmount(equity - usedMargin, currency));
  const marginLevel = usedMargin > 0 ? (equity / usedMargin) * 100 : Infinity;
  return {
    currency,
    balance,
    floatingPnl,
    equity,
    usedMargin,
    freeMargin,
    marginLevel,
  };
}

export function validateOrderMargin(
  account: BacktestAccountState,
  symbolCode: string,
  lots: number,
  orderPrice: number,
  activeSymbolId: string,
  activeLivePrice: number | null
): {
  allowed: boolean;
  requiredMargin: number;
  freeMargin: number;
  equity: number;
  balance: number;
  reason?: 'zero_balance' | 'insufficient_margin';
} {
  const snapshot = calculateAccountMarginSnapshot(account, activeSymbolId, activeLivePrice);
  const requiredMargin = calculateOrderRequiredMargin(
    symbolCode,
    lots,
    orderPrice,
    account.leverage,
    snapshot.currency
  );

  if (snapshot.balance <= 0 || snapshot.equity <= 0) {
    return {
      allowed: false,
      requiredMargin,
      freeMargin: snapshot.freeMargin,
      equity: snapshot.equity,
      balance: snapshot.balance,
      reason: 'zero_balance',
    };
  }

  if (snapshot.freeMargin < requiredMargin) {
    return {
      allowed: false,
      requiredMargin,
      freeMargin: snapshot.freeMargin,
      equity: snapshot.equity,
      balance: snapshot.balance,
      reason: 'insufficient_margin',
    };
  }

  return {
    allowed: true,
    requiredMargin,
    freeMargin: snapshot.freeMargin,
    equity: snapshot.equity,
    balance: snapshot.balance,
  };
}

export function placeMarketOrder(
  account: BacktestAccountState,
  symbol: SymbolInfo,
  side: 'BUY' | 'SELL',
  lots: number,
  entryPrice: number,
  timestampSec: number,
  options?: {
    stopLoss?: number | null;
    takeProfit?: number | null;
    isReplayTrade?: boolean;
  }
): BacktestAccountState {
  const safeLots = Math.max(0.01, Math.min(100, Number(lots.toFixed(2))));
  const marginCheck = validateOrderMargin(
    account,
    symbol.code,
    safeLots,
    entryPrice,
    symbol.id,
    entryPrice
  );
  if (!marginCheck.allowed) {
    return account;
  }

  const ticket = account.nextTicket;
  const newPos: BacktestPosition = {
    id: `bt_${ticket}_${Date.now()}`,
    ticket,
    symbolId: symbol.id,
    symbolCode: symbol.code,
    symbolName: symbol.name,
    decimals: symbol.decimals,
    side,
    orderType: side,
    lots: safeLots,
    entryPrice: Number(entryPrice.toFixed(symbol.decimals)),
    openTime: timestampSec,
    stopLoss: options?.stopLoss ?? null,
    takeProfit: options?.takeProfit ?? null,
    status: 'open',
    isReplayTrade: options?.isReplayTrade ?? false,
  };

  return {
    ...account,
    nextTicket: ticket + 1,
    openPositions: [newPos, ...account.openPositions],
  };
}

export function placePendingOrder(
  account: BacktestAccountState,
  symbol: SymbolInfo,
  orderType: Exclude<BacktestOrderType, 'BUY' | 'SELL'>,
  lots: number,
  triggerPrice: number,
  timestampSec: number,
  options?: {
    stopLoss?: number | null;
    takeProfit?: number | null;
    isReplayTrade?: boolean;
  }
): BacktestAccountState {
  const safeLots = Math.max(0.01, Math.min(100, Number(lots.toFixed(2))));
  const ticket = account.nextTicket;
  const side: 'BUY' | 'SELL' =
    orderType === 'BUY_LIMIT' || orderType === 'BUY_STOP' ? 'BUY' : 'SELL';

  const newOrder: BacktestPosition = {
    id: `bt_${ticket}_${Date.now()}`,
    ticket,
    symbolId: symbol.id,
    symbolCode: symbol.code,
    symbolName: symbol.name,
    decimals: symbol.decimals,
    side,
    orderType,
    lots: safeLots,
    entryPrice: Number(triggerPrice.toFixed(symbol.decimals)),
    openTime: timestampSec,
    stopLoss: options?.stopLoss ?? null,
    takeProfit: options?.takeProfit ?? null,
    status: 'pending',
    isReplayTrade: options?.isReplayTrade ?? false,
  };

  return {
    ...account,
    nextTicket: ticket + 1,
    pendingOrders: [newOrder, ...account.pendingOrders],
  };
}

export function modifyOrderSlTp(
  account: BacktestAccountState,
  positionId: string,
  updates: {
    stopLoss?: number | null;
    takeProfit?: number | null;
    entryPrice?: number;
  }
): BacktestAccountState {
  return {
    ...account,
    openPositions: account.openPositions.map((pos) =>
      pos.id === positionId
        ? {
            ...pos,
            stopLoss: updates.stopLoss !== undefined ? updates.stopLoss : pos.stopLoss,
            takeProfit: updates.takeProfit !== undefined ? updates.takeProfit : pos.takeProfit,
          }
        : pos
    ),
    pendingOrders: account.pendingOrders.map((ord) =>
      ord.id === positionId
        ? {
            ...ord,
            entryPrice: updates.entryPrice !== undefined ? updates.entryPrice : ord.entryPrice,
            stopLoss: updates.stopLoss !== undefined ? updates.stopLoss : ord.stopLoss,
            takeProfit: updates.takeProfit !== undefined ? updates.takeProfit : ord.takeProfit,
          }
        : ord
    ),
  };
}

export function closePositionPartial(
  account: BacktestAccountState,
  positionId: string,
  closeLots: number,
  closePrice: number,
  closeTimeSec: number,
  reason: 'manual' | 'tp' | 'sl' | 'partial' | 'close_by' | 'stop_out' = 'manual'
): BacktestAccountState {
  const target = account.openPositions.find((p) => p.id === positionId);
  if (!target) return account;

  const cur = normalizeBacktestCurrency(account.currency);
  const actualCloseLots = Math.max(0.01, Math.min(target.lots, Number(closeLots.toFixed(2))));
  const remainingLots = Number((target.lots - actualCloseLots).toFixed(2));
  const rawRealized = calculatePositionPnl({ ...target, lots: actualCloseLots }, closePrice, cur);
  const safeBalance = Math.max(0, roundCurrencyAmount(account.balance, cur));
  const realized =
    safeBalance + rawRealized < 0 ? roundCurrencyAmount(-safeBalance, cur) : rawRealized;

  const closedEntry: BacktestPosition = {
    ...target,
    id: remainingLots > 0.0001 ? `${target.id}_p_${Date.now()}` : target.id,
    lots: actualCloseLots,
    status: 'closed',
    closePrice: Number(closePrice.toFixed(target.decimals)),
    closeTime: closeTimeSec,
    realizedPnl: realized,
    closeReason: remainingLots > 0.0001 ? 'partial' : reason,
  };

  const nextOpen =
    remainingLots > 0.0001
      ? account.openPositions.map((p) => (p.id === positionId ? { ...p, lots: remainingLots } : p))
      : account.openPositions.filter((p) => p.id !== positionId);

  return {
    ...account,
    balance: Math.max(0, roundCurrencyAmount(safeBalance + realized, cur)),
    openPositions: nextOpen,
    closedTrades: [closedEntry, ...account.closedTrades],
  };
}

export function closeByOppositeOrder(
  account: BacktestAccountState,
  primaryId: string,
  oppositeId: string,
  currentPrice: number,
  closeTimeSec: number
): BacktestAccountState {
  const primary = account.openPositions.find((p) => p.id === primaryId);
  const opposite = account.openPositions.find((p) => p.id === oppositeId);
  if (!primary || !opposite || primary.symbolId !== opposite.symbolId || primary.side === opposite.side) {
    return account;
  }

  const cur = normalizeBacktestCurrency(account.currency);
  const matchedLots = Number(Math.min(primary.lots, opposite.lots).toFixed(2));
  const pnl1 = calculatePositionPnl({ ...primary, lots: matchedLots }, currentPrice, cur);
  const pnl2 = calculatePositionPnl({ ...opposite, lots: matchedLots }, currentPrice, cur);
  const rawTotalNet = roundCurrencyAmount(pnl1 + pnl2, cur);
  const safeBalance = Math.max(0, roundCurrencyAmount(account.balance, cur));
  const nextBalance = Math.max(0, roundCurrencyAmount(safeBalance + rawTotalNet, cur));

  const closed1: BacktestPosition = {
    ...primary,
    id: primary.lots > matchedLots ? `${primary.id}_cb1_${Date.now()}` : primary.id,
    lots: matchedLots,
    status: 'closed',
    closePrice: Number(currentPrice.toFixed(primary.decimals)),
    closeTime: closeTimeSec,
    realizedPnl: pnl1,
    closeReason: 'close_by',
  };

  const closed2: BacktestPosition = {
    ...opposite,
    id: opposite.lots > matchedLots ? `${opposite.id}_cb2_${Date.now()}` : opposite.id,
    lots: matchedLots,
    status: 'closed',
    closePrice: Number(currentPrice.toFixed(opposite.decimals)),
    closeTime: closeTimeSec,
    realizedPnl: pnl2,
    closeReason: 'close_by',
  };

  const nextOpen: BacktestPosition[] = [];
  for (const pos of account.openPositions) {
    if (pos.id === primary.id) {
      const rem = Number((pos.lots - matchedLots).toFixed(2));
      if (rem >= 0.01) nextOpen.push({ ...pos, lots: rem });
    } else if (pos.id === opposite.id) {
      const rem = Number((pos.lots - matchedLots).toFixed(2));
      if (rem >= 0.01) nextOpen.push({ ...pos, lots: rem });
    } else {
      nextOpen.push(pos);
    }
  }

  return {
    ...account,
    balance: nextBalance,
    openPositions: nextOpen,
    closedTrades: [closed1, closed2, ...account.closedTrades],
  };
}

export function closeAllPositions(
  account: BacktestAccountState,
  activeSymbolId: string,
  activeLivePrice: number | null,
  closeTimeSec: number
): BacktestAccountState {
  if (account.openPositions.length === 0) return account;
  const cur = normalizeBacktestCurrency(account.currency);
  const prepared = account.openPositions.map((pos) => {
    const { price: px } = resolveSafePositionPrice(pos, activeSymbolId, activeLivePrice);
    const rawPnl = calculatePositionPnl(pos, px, cur);
    return { pos, px, rawPnl };
  });

  // Negative Balance Protection: credit winning positions first, then absorb losses down to 0
  let runningBalance = Math.max(0, roundCurrencyAmount(account.balance, cur));
  const winners = prepared.filter((item) => item.rawPnl >= 0);
  const losers = prepared
    .filter((item) => item.rawPnl < 0)
    .sort((a, b) => a.rawPnl - b.rawPnl);

  const newClosed: BacktestPosition[] = [];
  for (const { pos, px, rawPnl } of [...winners, ...losers]) {
    const realized =
      rawPnl >= 0
        ? rawPnl
        : Math.max(rawPnl, roundCurrencyAmount(-runningBalance, cur));
    runningBalance = Math.max(0, roundCurrencyAmount(runningBalance + realized, cur));
    newClosed.push({
      ...pos,
      status: 'closed',
      closePrice: Number(px.toFixed(pos.decimals)),
      closeTime: closeTimeSec,
      realizedPnl: realized,
      closeReason: 'manual',
    });
  }

  return {
    ...account,
    balance: runningBalance,
    openPositions: [],
    closedTrades: [...newClosed, ...account.closedTrades],
  };
}

export function cancelPendingOrder(
  account: BacktestAccountState,
  orderId: string
): BacktestAccountState {
  return {
    ...account,
    pendingOrders: account.pendingOrders.filter((o) => o.id !== orderId),
  };
}

export function depositFunds(
  account: BacktestAccountState,
  amount: number
): BacktestAccountState {
  if (!Number.isFinite(amount) || amount <= 0) return account;
  const cur = normalizeBacktestCurrency(account.currency);
  const roundedAmt = roundCurrencyAmount(amount, cur);
  if (roundedAmt <= 0) return account;
  const nextBalance = roundCurrencyAmount(account.balance + roundedAmt, cur);
  const tx: BacktestTransaction = {
    id: `tx_dep_${Date.now()}`,
    type: 'deposit',
    amount: roundedAmt,
    balanceAfter: nextBalance,
    timestamp: Math.floor(Date.now() / 1000),
  };
  return {
    ...account,
    balance: nextBalance,
    transactions: [tx, ...account.transactions],
  };
}

export function withdrawFunds(
  account: BacktestAccountState,
  amount: number
): BacktestAccountState {
  if (!Number.isFinite(amount) || amount <= 0) return account;
  const cur = normalizeBacktestCurrency(account.currency);
  const capped = roundCurrencyAmount(Math.min(amount, Math.max(0, account.balance)), cur);
  if (capped <= 0) return account;
  const nextBalance = roundCurrencyAmount(account.balance - capped, cur);
  const tx: BacktestTransaction = {
    id: `tx_wd_${Date.now()}`,
    type: 'withdraw',
    amount: capped,
    balanceAfter: nextBalance,
    timestamp: Math.floor(Date.now() / 1000),
  };
  return {
    ...account,
    balance: nextBalance,
    transactions: [tx, ...account.transactions],
  };
}

export function resetBacktestAccount(
  account: BacktestAccountState,
  startingBalance = DEFAULT_INITIAL_BALANCE
): BacktestAccountState {
  const cur = normalizeBacktestCurrency(account.currency);
  const minBal = cur === 'IDR' ? 1 : 0.01;
  const fallbackBal = cur === 'IDR' ? 10000000 : cur === 'CENT' ? 10000 : DEFAULT_INITIAL_BALANCE;
  const parsed = Number.isFinite(startingBalance) && startingBalance > 0 ? startingBalance : fallbackBal;
  const safeStart = Math.max(minBal, roundCurrencyAmount(parsed, cur));
  return {
    ...createDefaultBacktestAccount(),
    accountNumber: account.accountNumber,
    currency: cur,
    leverage: account.leverage,
    defaultLots: account.defaultLots,
    oneTapTrading: Boolean(account.oneTapTrading),
    showQuickTradeBar: Boolean(account.showQuickTradeBar),
    nextTicket: 1,
    balance: safeStart,
    initialBalance: safeStart,
    transactions: [
      {
        id: `tx_reset_${Date.now()}`,
        type: 'reset',
        amount: safeStart,
        balanceAfter: safeStart,
        timestamp: Math.floor(Date.now() / 1000),
      },
    ],
  };
}

/**
 * Evaluates pending order triggers, open position SL/TP, and Exness 0% Margin Call / Stop-Out
 * against a price range [low, high] and barClose.
 * Works seamlessly for both Replay candle stepping and real-time market ticks!
 */
export function evaluateOrdersAgainstBar(
  account: BacktestAccountState,
  symbolId: string,
  barLow: number,
  barHigh: number,
  barClose: number,
  barTimeSec: number,
  options?: { isReplayEvaluation?: boolean }
): { nextAccount: BacktestAccountState; events: BacktestExecutionEvent[] } {
  if (
    (account.pendingOrders.length === 0 && account.openPositions.length === 0) ||
    !Number.isFinite(barLow) ||
    !Number.isFinite(barHigh) ||
    !Number.isFinite(barClose) ||
    barClose <= 0
  ) {
    return { nextAccount: account, events: [] };
  }

  const cur = normalizeBacktestCurrency(account.currency);
  let changed = false;
  const events: BacktestExecutionEvent[] = [];
  const nextOpen = [...account.openPositions];
  const nextPending: BacktestPosition[] = [];

  // 1. Check pending orders for trigger (with free margin validation at trigger time)
  for (const ord of account.pendingOrders) {
    if (ord.symbolId !== symbolId) {
      nextPending.push(ord);
      continue;
    }

    let triggered = false;
    if (ord.orderType === 'BUY_LIMIT' && barLow <= ord.entryPrice) triggered = true;
    else if (ord.orderType === 'SELL_LIMIT' && barHigh >= ord.entryPrice) triggered = true;
    else if (ord.orderType === 'BUY_STOP' && barHigh >= ord.entryPrice) triggered = true;
    else if (ord.orderType === 'SELL_STOP' && barLow <= ord.entryPrice) triggered = true;

    if (triggered) {
      changed = true;
      const snapshotState: BacktestAccountState = {
        ...account,
        openPositions: nextOpen,
      };
      const marginCheck = validateOrderMargin(
        snapshotState,
        ord.symbolCode,
        ord.lots,
        ord.entryPrice,
        symbolId,
        ord.entryPrice
      );

      if (!marginCheck.allowed) {
        events.push({
          type: 'pending_cancelled_margin',
          position: ord,
          price: ord.entryPrice,
        });
      } else {
        const activated: BacktestPosition = {
          ...ord,
          status: 'open',
          orderType: ord.side,
          openTime: barTimeSec,
          ...(options?.isReplayEvaluation ? { isReplayTrade: true } : {}),
        };
        nextOpen.unshift(activated);
        events.push({
          type: 'pending_triggered',
          position: activated,
          price: ord.entryPrice,
        });
      }
    } else {
      nextPending.push(ord);
    }
  }

  // 2. Check open positions for SL / TP hit
  let remainingOpen: BacktestPosition[] = [];
  const newlyClosed: BacktestPosition[] = [];
  let runningBalance = Math.max(0, roundCurrencyAmount(account.balance, cur));

  for (const pos of nextOpen) {
    const modeMismatch =
      options?.isReplayEvaluation !== undefined &&
      Boolean(pos.isReplayTrade) !== options.isReplayEvaluation;
    if (pos.symbolId !== symbolId || modeMismatch) {
      remainingOpen.push(pos);
      continue;
    }

    const sl = pos.stopLoss;
    const tp = pos.takeProfit;
    let hitReason: 'sl' | 'tp' | null = null;
    let closePrice = barClose;

    if (pos.side === 'BUY') {
      const slHit = typeof sl === 'number' && sl > 0 && barLow <= sl;
      const tpHit = typeof tp === 'number' && tp > 0 && barHigh >= tp;
      if (slHit) {
        hitReason = 'sl';
        closePrice = sl!;
      } else if (tpHit) {
        hitReason = 'tp';
        closePrice = tp!;
      }
    } else {
      const slHit = typeof sl === 'number' && sl > 0 && barHigh >= sl;
      const tpHit = typeof tp === 'number' && tp > 0 && barLow <= tp;
      if (slHit) {
        hitReason = 'sl';
        closePrice = sl!;
      } else if (tpHit) {
        hitReason = 'tp';
        closePrice = tp!;
      }
    }

    if (hitReason) {
      changed = true;
      const rawRealized = calculatePositionPnl(pos, closePrice, cur);
      // Negative Balance Protection on SL hit
      const realized =
        rawRealized < 0 && runningBalance + rawRealized < 0
          ? roundCurrencyAmount(-runningBalance, cur)
          : rawRealized;
      runningBalance = Math.max(0, roundCurrencyAmount(runningBalance + realized, cur));

      const closedPos: BacktestPosition = {
        ...pos,
        status: 'closed',
        closePrice: Number(closePrice.toFixed(pos.decimals)),
        closeTime: barTimeSec,
        realizedPnl: realized,
        closeReason: hitReason,
      };
      newlyClosed.push(closedPos);
      events.push({
        type: hitReason === 'tp' ? 'tp_hit' : 'sl_hit',
        position: closedPos,
        price: closePrice,
        pnl: realized,
      });
    } else {
      remainingOpen.push(pos);
    }
  }

  // 3. Margin Call / Stop-Out Check (Exness Stop-Out = 0%, i.e., Equity <= 0)
  // Only evaluate positions with a genuine live price (or matching replay bar) — NEVER trigger
  // stop-out using hardcoded defaultPrice (e.g. BTCUSD 82779.68) or cross-symbol stale prices.
  const eligiblePositions = remainingOpen.filter((pos) => {
    const resolved = resolveSafePositionPrice(pos, symbolId, barClose, options);
    return resolved.hasReliablePrice;
  });
  if (eligiblePositions.length > 0 && eligiblePositions.some((p) => p.symbolId === symbolId)) {
    const computeEquityAtSymbolPrice = (symPrice: number): number => {
      let floating = 0;
      for (const pos of eligiblePositions) {
        const { price: px } = resolveSafePositionPrice(pos, symbolId, symPrice, options);
        floating += calculatePositionPnl(pos, px, cur);
      }
      return roundCurrencyAmount(runningBalance + floating, cur);
    };

    let stopOutSymbolPrice = barClose;
    let triggerStopOut = computeEquityAtSymbolPrice(barClose) <= 0;

    // Also check intra-bar adverse extremes during Replay / candle evaluation
    if (!triggerStopOut && barLow < barHigh && eligiblePositions.some((p) => p.symbolId === symbolId)) {
      const eqAtLow = computeEquityAtSymbolPrice(barLow);
      const eqAtHigh = computeEquityAtSymbolPrice(barHigh);
      if (eqAtLow <= 0 || eqAtHigh <= 0) {
        triggerStopOut = true;
        stopOutSymbolPrice = eqAtLow <= eqAtHigh ? barLow : barHigh;
      }
    }

    if (triggerStopOut) {
      changed = true;
      const eligibleIds = new Set(eligiblePositions.map((p) => p.id));
      const untouchedOpen = remainingOpen.filter((p) => !eligibleIds.has(p.id));
      const prepared = eligiblePositions.map((pos) => {
        const { price: px } = resolveSafePositionPrice(pos, symbolId, stopOutSymbolPrice, options);
        const rawPnl = calculatePositionPnl(pos, px, cur);
        return { pos, px, rawPnl };
      });

      // Exness convention + Negative Balance Protection:
      // Credit any profitable hedged legs first, then liquidate losing positions
      // starting from largest loss until balance reaches 0.
      const winners = prepared.filter((item) => item.rawPnl >= 0);
      const losers = prepared
        .filter((item) => item.rawPnl < 0)
        .sort((a, b) => a.rawPnl - b.rawPnl);

      const stopOutClosed: BacktestPosition[] = [];
      for (const { pos, px, rawPnl } of [...winners, ...losers]) {
        const realized =
          rawPnl >= 0
            ? rawPnl
            : Math.max(rawPnl, roundCurrencyAmount(-runningBalance, cur));
        runningBalance = Math.max(0, roundCurrencyAmount(runningBalance + realized, cur));

        const closedPos: BacktestPosition = {
          ...pos,
          status: 'closed',
          closePrice: Number(px.toFixed(pos.decimals)),
          closeTime: barTimeSec,
          realizedPnl: realized,
          closeReason: 'stop_out',
        };
        stopOutClosed.push(closedPos);
        events.push({
          type: 'stop_out',
          position: closedPos,
          price: px,
          pnl: realized,
        });
      }

      newlyClosed.unshift(...stopOutClosed);
      remainingOpen = untouchedOpen;
    }
  }

  if (!changed) {
    return { nextAccount: account, events: [] };
  }

  return {
    nextAccount: {
      ...account,
      balance: Math.max(0, runningBalance),
      openPositions: remainingOpen,
      pendingOrders: nextPending,
      closedTrades: [...newlyClosed, ...account.closedTrades],
    },
    events,
  };
}
