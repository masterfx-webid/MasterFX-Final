import { Candle } from '../types';

/**
 * Causal TradingView Heikin Ashi calculation.
 * Pure, DOM-free so it can run identically in Web Workers and main thread.
 */
export function computeHeikinAshiBars<T extends Candle>(candles: T[]): T[] {
  if (!candles || candles.length === 0) return [];

  const result: T[] = new Array(candles.length);
  let prevHaOpen = candles[0].open;
  let prevHaClose = candles[0].close;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const haClose = (c.open + c.high + c.low + c.close) / 4;
    const haOpen = i === 0 ? (c.open + c.close) / 2 : (prevHaOpen + prevHaClose) / 2;
    const haHigh = Math.max(c.high, haOpen, haClose);
    const haLow = Math.min(c.low, haOpen, haClose);

    result[i] = {
      ...c,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
    };
    prevHaOpen = haOpen;
    prevHaClose = haClose;
  }

  return result;
}
