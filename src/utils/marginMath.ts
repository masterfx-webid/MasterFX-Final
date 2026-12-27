import { BacktestCurrency } from '../types';
import { findCanonicalSymbolForBroker, findSymbolById, resolveCanonicalSymbolCode } from '../constants/symbols';
import { getActiveBrokerSymbolSpec } from './brokerUnitMath';

const DEFAULT_USD_IDR_RATE = 16800;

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

export function normalizeBacktestCurrency(currency?: string | null): BacktestCurrency {
  if (currency === 'IDR' || currency === 'CENT' || currency === 'USD') {
    return currency;
  }
  return 'USD';
}

export function roundCurrencyAmount(value: number, currency: BacktestCurrency = 'USD'): number {
  if (!Number.isFinite(value)) return 0;
  const decimals = normalizeBacktestCurrency(currency) === 'IDR' ? 0 : 2;
  if (decimals === 0) return Math.round(value);
  return Number(value.toFixed(decimals));
}

function getCurrencyMultiplierPure(currency: BacktestCurrency = 'USD', usdIdrRate?: number): number {
  const cur = normalizeBacktestCurrency(currency);
  if (cur === 'CENT') return 100;
  if (cur === 'IDR') {
    return typeof usdIdrRate === 'number' && Number.isFinite(usdIdrRate) && usdIdrRate >= 1000
      ? usdIdrRate
      : DEFAULT_USD_IDR_RATE;
  }
  return 1;
}

function getPositionPnlMultiplierPure(currency: BacktestCurrency = 'USD', usdIdrRate?: number): number {
  const cur = normalizeBacktestCurrency(currency);
  const lotMult = cur === 'CENT' ? 0.01 : 1;
  return lotMult * getCurrencyMultiplierPure(cur, usdIdrRate);
}

function getCurrencyUsdRatePure(currency: string, usdIdrRate?: number): number {
  const c = (currency || 'USD').toUpperCase();
  if (c === 'USD' || c === 'USDT' || c === 'USDC' || c === 'BUSD' || c === 'DAI') return 1;
  if (c === 'IDR') {
    const rate =
      typeof usdIdrRate === 'number' && Number.isFinite(usdIdrRate) && usdIdrRate >= 1000
        ? usdIdrRate
        : DEFAULT_USD_IDR_RATE;
    return 1 / rate;
  }
  if (FALLBACK_DIRECT_USD_RATES[c]) return FALLBACK_DIRECT_USD_RATES[c];
  if (FALLBACK_INVERSE_USD_RATES[c]) return 1 / FALLBACK_INVERSE_USD_RATES[c];
  return 1;
}

function getSymbolMarginSpec(
  symbolCode: string,
  referencePrice = 100,
  usdIdrRate?: number
): { contractSize: number; quoteConversion: (price: number) => number } {
  const rawUpper = (symbolCode || 'XAUUSD').replace(/^bq_broker_/i, '').replace(/^bq_/i, '').toUpperCase();
  const brokerSpec = getActiveBrokerSymbolSpec(symbolCode) || getActiveBrokerSymbolSpec(rawUpper);
  if (brokerSpec && typeof brokerSpec.contractSize === 'number' && brokerSpec.contractSize > 0) {
    const marginCur = (brokerSpec.currencyMargin || brokerSpec.currencyBase || 'USD').toUpperCase();
    return {
      contractSize: brokerSpec.contractSize,
      quoteConversion: () => getCurrencyUsdRatePure(marginCur, usdIdrRate),
    };
  }
  const code = resolveCanonicalSymbolCode(rawUpper) || rawUpper;
  const symMeta = findSymbolById(`bq_${code}`) || findCanonicalSymbolForBroker(rawUpper);

  if (code.startsWith('XAU') || code.startsWith('XAUT') || code.startsWith('PAXG')) {
    const rawQuote = code.startsWith('XAUT') || code.startsWith('PAXG')
      ? code.slice(4) || 'USD'
      : code.slice(3) || 'USD';
    const quote = rawQuote === 'USDT' || rawQuote === 'USDC' ? 'USD' : rawQuote;
    return { contractSize: 100, quoteConversion: () => getCurrencyUsdRatePure(quote, usdIdrRate) };
  }
  if (code.startsWith('XAG')) {
    const rawQuote = code.slice(3) || 'USD';
    const quote = rawQuote === 'USDT' || rawQuote === 'USDC' ? 'USD' : rawQuote;
    return { contractSize: 5000, quoteConversion: () => getCurrencyUsdRatePure(quote, usdIdrRate) };
  }
  if (code.startsWith('XPT') || code.startsWith('XPD')) {
    const rawQuote = code.slice(3) || 'USD';
    const quote = rawQuote === 'USDT' || rawQuote === 'USDC' ? 'USD' : rawQuote;
    return { contractSize: 100, quoteConversion: () => getCurrencyUsdRatePure(quote, usdIdrRate) };
  }
  if (code === 'XCUUSD' || code === 'XALUSD' || code === 'XNIUSD' || code === 'XPBUSD' || code === 'XZNUSD') {
    return { contractSize: 1, quoteConversion: () => 1 };
  }
  if (code === 'COPPERUSDT' || code.includes('OIL') || code === 'CLUSDT' || code === 'BZUSDT') {
    return { contractSize: 1000, quoteConversion: () => 1 };
  }
  if (code.includes('GAS') || code === 'XNGUSD' || code === 'NGAS') {
    return { contractSize: 10000, quoteConversion: () => 1 };
  }
  if (code === 'US30_X10') return { contractSize: 10, quoteConversion: () => 1 };
  if (code === 'US500_X100' || code === 'USTEC_X100') return { contractSize: 100, quoteConversion: () => 1 };
  if (
    /^(USTEC|NAS100|US30|US500|SPX500|US2000|DE30|GER40|DE40|FR40|FRA40|ESTX50|STOXX50|EU50|NETH25|SWI20|UK100|AUS200|JP225|JPN225|HK50|HSTECH|CHINA50|CHINA_H|TAIEX|VIX|DXY|USDINDEX)/.test(
      code
    )
  ) {
    const conv =
      /^(DE30|GER40|DE40|FR40|FRA40|ESTX50|STOXX50|EU50|NETH25)/.test(code)
        ? () => getCurrencyUsdRatePure('EUR', usdIdrRate)
        : code.startsWith('UK100')
        ? () => getCurrencyUsdRatePure('GBP', usdIdrRate)
        : code.startsWith('SWI20')
        ? () => getCurrencyUsdRatePure('CHF', usdIdrRate)
        : code.startsWith('AUS200')
        ? () => getCurrencyUsdRatePure('AUD', usdIdrRate)
        : code.startsWith('JP225') || code.startsWith('JPN225')
        ? () => getCurrencyUsdRatePure('JPY', usdIdrRate)
        : code.startsWith('HK50') || code.startsWith('HSTECH') || code.startsWith('CHINA_H')
        ? () => getCurrencyUsdRatePure('HKD', usdIdrRate)
        : () => 1;
    return { contractSize: 1, quoteConversion: conv };
  }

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
    const quoteToUsd = getCurrencyUsdRatePure(q, usdIdrRate);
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
    return { contractSize, quoteConversion: () => getCurrencyUsdRatePure(q, usdIdrRate) };
  }

  const cleanFx = code.slice(0, 6);
  const base = cleanFx.slice(0, 3);
  const quote = cleanFx.slice(3, 6) || 'USD';
  if (quote === 'USD') return { contractSize: 100000, quoteConversion: () => 1 };
  if (base === 'USD') return { contractSize: 100000, quoteConversion: (px: number) => (px > 0 ? 1 / px : 1) };
  return { contractSize: 100000, quoteConversion: () => getCurrencyUsdRatePure(quote, usdIdrRate) };
}

export function calculateOrderRequiredMargin(
  symbolCode: string,
  lots: number,
  price: number,
  leverage: number,
  currency: BacktestCurrency = 'USD',
  usdIdrRate?: number
): number {
  const cur = normalizeBacktestCurrency(currency);
  const mult = getPositionPnlMultiplierPure(cur, usdIdrRate);
  const lev = Math.max(1, leverage || 1000);
  const safeLots = Math.max(0.01, Math.min(100, Number((lots || 0.01).toFixed(2))));
  const safePrice = Number.isFinite(price) && price > 0 ? price : 100;
  const spec = getSymbolMarginSpec(symbolCode, safePrice, usdIdrRate);
  const notionalStdUsd = safePrice * safeLots * spec.contractSize * spec.quoteConversion(safePrice);
  return roundCurrencyAmount((notionalStdUsd / lev) * mult, cur);
}
