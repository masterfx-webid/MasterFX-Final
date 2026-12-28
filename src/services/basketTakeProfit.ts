import { BasketTakeProfitMode } from '../types';
import { getPipMultiplier } from './autoSignalEngine';

export interface BasketTradeInput {
  ticket: string | number;
  symbol: string;
  side: 'BUY' | 'SELL';
  openPrice?: number;
  currentClosePrice?: number;
  decimals?: number;
  pipSize?: number;
  /** Realized/floating net profit including commission and swap when provided by broker */
  netProfit?: number;
}

export interface BasketEvaluationResult {
  reached: boolean;
  mode: BasketTakeProfitMode;
  orderCount: number;
  buyCount: number;
  sellCount: number;
  totalNetProfit: number;
  totalPips: number;
  currentValue: number;
  targetValue: number;
  effectiveTargetCurrency: number | null;
  progressPct: number;
  missingProfitCount?: number;
}

export function getBasketCurrencyLabel(currency?: string | null): string {
  const code = String(currency || 'USD').trim().toUpperCase();
  if (!code) return 'USD';
  if (code === 'CENT' || code === 'USCENT' || code === 'USX') return 'USC';
  return code;
}

export function getBasketPresetsForMode(
  mode: BasketTakeProfitMode,
  currency?: string | null,
  unitShort: 'p' | 'pt' = 'p'
): Array<{ label: string; value: number }> {
  if (mode === 'pips') {
    return [
      { label: `10${unitShort}`, value: 10 },
      { label: `20${unitShort}`, value: 20 },
      { label: `30${unitShort}`, value: 30 },
      { label: `50${unitShort}`, value: 50 },
    ];
  }
  if (mode === 'percent') {
    return [
      { label: '0.5%', value: 0.5 },
      { label: '1%', value: 1 },
      { label: '2%', value: 2 },
      { label: '5%', value: 5 },
    ];
  }
  const cur = getBasketCurrencyLabel(currency);
  if (cur === 'IDR') {
    return [
      { label: '100k', value: 100000 },
      { label: '250k', value: 250000 },
      { label: '500k', value: 500000 },
      { label: '1jt', value: 1000000 },
    ];
  }
  if (cur === 'USC' || cur === 'EUZ') {
    return [
      { label: '100', value: 100 },
      { label: '500', value: 500 },
      { label: '1000', value: 1000 },
      { label: '5000', value: 5000 },
    ];
  }
  if (cur === 'JPY') {
    return [
      { label: '1000', value: 1000 },
      { label: '2500', value: 2500 },
      { label: '5000', value: 5000 },
      { label: '10000', value: 10000 },
    ];
  }
  return [
    { label: '10', value: 10 },
    { label: '25', value: 25 },
    { label: '50', value: 50 },
    { label: '100', value: 100 },
  ];
}

export function getDefaultBasketTarget(
  mode: BasketTakeProfitMode,
  currency?: string | null
): number {
  if (mode === 'pips') return 30;
  if (mode === 'percent') return 2;
  const cur = getBasketCurrencyLabel(currency);
  if (cur === 'IDR') return 500000;
  if (cur === 'USC' || cur === 'EUZ') return 500;
  if (cur === 'JPY') return 5000;
  return 50;
}

export function formatBasketTargetLabel(
  mode: BasketTakeProfitMode,
  target: number | null | undefined,
  currency?: string | null,
  unitShort: 'p' | 'pt' = 'p'
): string {
  const val =
    typeof target === 'number' && Number.isFinite(target) && target > 0
      ? target
      : getDefaultBasketTarget(mode, currency);
  if (mode === 'pips') {
    return `${Number(val.toFixed(1))}${unitShort}`;
  }
  if (mode === 'percent') {
    return `${Number(val.toFixed(2))}%`;
  }
  const cur = getBasketCurrencyLabel(currency);
  if (cur === 'IDR') {
    return `Rp ${Math.round(val).toLocaleString('id-ID')}`;
  }
  if (cur === 'USD') {
    return `$${Number(val.toFixed(2)).toLocaleString('en-US')}`;
  }
  return `${Number(val.toFixed(2)).toLocaleString('en-US')} ${cur}`;
}

export function formatBasketValue(
  mode: BasketTakeProfitMode,
  value: number,
  currency?: string | null,
  signed = false,
  unitShort: 'p' | 'pt' = 'p'
): string {
  const num = Number.isFinite(value) ? value : 0;
  const sign = signed ? (num > 0 ? '+' : num < 0 ? '-' : '') : num < 0 ? '-' : '';
  const abs = Math.abs(num);
  if (mode === 'pips') {
    return `${sign}${abs.toFixed(1)}${unitShort}`;
  }
  if (mode === 'percent') {
    return `${sign}${abs.toFixed(2)}%`;
  }
  const cur = getBasketCurrencyLabel(currency);
  if (cur === 'IDR') {
    return `${sign}Rp ${Math.round(abs).toLocaleString('id-ID')}`;
  }
  if (cur === 'USD') {
    return `${sign}$${abs.toFixed(2)}`;
  }
  return `${sign}${abs.toFixed(2)} ${cur}`;
}

export function calculateSignedTradePips(trade: BasketTradeInput): number {
  const openPx = Number(trade.openPrice || 0);
  const closePx = Number(trade.currentClosePrice || 0);
  if (!Number.isFinite(openPx) || openPx <= 0 || !Number.isFinite(closePx) || closePx <= 0) {
    return 0;
  }
  const decimals =
    typeof trade.decimals === 'number' && Number.isFinite(trade.decimals)
      ? Math.max(0, Math.min(10, Math.round(trade.decimals)))
      : 5;
  const pipUnit = getPipMultiplier(trade.symbol, decimals, trade.pipSize);
  if (!Number.isFinite(pipUnit) || pipUnit <= 0) return 0;
  const diff = trade.side === 'BUY' ? closePx - openPx : openPx - closePx;
  return diff / pipUnit;
}

export function evaluateBasketTakeProfit(params: {
  mode: BasketTakeProfitMode;
  target: number | null | undefined;
  trades: BasketTradeInput[];
  accountBalance?: number | null;
  currency?: string | null;
}): BasketEvaluationResult {
  const { mode, trades, accountBalance, currency } = params;
  const targetValue =
    typeof params.target === 'number' && Number.isFinite(params.target) && params.target > 0
      ? params.target
      : getDefaultBasketTarget(mode, currency);

  let buyCount = 0;
  let sellCount = 0;
  let totalNetProfit = 0;
  let totalPips = 0;
  let missingProfitCount = 0;

  for (const t of trades) {
    if (t.side === 'BUY') buyCount += 1;
    else sellCount += 1;
    if (typeof t.netProfit === 'number' && Number.isFinite(t.netProfit)) {
      totalNetProfit += t.netProfit;
    } else {
      missingProfitCount += 1;
    }
    totalPips += calculateSignedTradePips(t);
  }

  totalNetProfit = Number(totalNetProfit.toFixed(2));
  totalPips = Number(totalPips.toFixed(1));

  const bal = Number(accountBalance || 0);
  const allProfitsPresent = trades.length > 0 && missingProfitCount === 0;
  let effectiveTargetCurrency: number | null = null;
  let currentValue = totalNetProfit;
  let reached = false;

  if (mode === 'currency') {
    effectiveTargetCurrency = targetValue;
    currentValue = totalNetProfit;
    reached =
      allProfitsPresent && targetValue > 0 && totalNetProfit >= targetValue;
  } else if (mode === 'pips') {
    currentValue = totalPips;
    reached = trades.length > 0 && targetValue > 0 && totalPips >= targetValue;
  } else if (mode === 'percent') {
    effectiveTargetCurrency = bal > 0 ? Number(((bal * targetValue) / 100).toFixed(2)) : null;
    currentValue = bal > 0 ? Number(((totalNetProfit / bal) * 100).toFixed(2)) : 0;
    reached =
      allProfitsPresent &&
      bal > 0 &&
      targetValue > 0 &&
      effectiveTargetCurrency !== null &&
      totalNetProfit >= effectiveTargetCurrency;
  }

  const denom = targetValue > 0 ? targetValue : 1;
  const rawPct = Math.round((currentValue / denom) * 100);
  const progressPct = reached ? 100 : Math.max(0, Math.min(99, rawPct));

  return {
    reached,
    mode,
    orderCount: trades.length,
    buyCount,
    sellCount,
    totalNetProfit,
    totalPips,
    currentValue,
    targetValue,
    effectiveTargetCurrency,
    progressPct,
    missingProfitCount,
  };
}
