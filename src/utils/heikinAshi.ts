import { Candle } from '../types';

interface HaCacheEntry {
  len: number;
  firstTime: number;
  midTime: number;
  prevTime: number;
  prevOpen: number;
  prevHigh: number;
  prevLow: number;
  prevClose: number;
  lastTime: number;
  result: Candle[];
}

const haTailCache = new Map<string, HaCacheEntry>();
const HA_CACHE_MAX = 6;

/**
 * Causal TradingView Heikin Ashi calculation with O(1) incremental live-tick update.
 * Pure, DOM-free so it can run identically in Web Workers and main thread.
 */
export function computeHeikinAshiBars<T extends Candle>(candles: T[]): T[] {
  const len = candles?.length ?? 0;
  if (len === 0) return [];

  const first = candles[0];
  const mid = candles[len >> 1];
  const prev = len > 1 ? candles[len - 2] : first;
  const last = candles[len - 1];
  const prefixKey = `${first.time}|${mid.time}:${mid.close}`;
  const cached = haTailCache.get(prefixKey);

  // Fast incremental same-bar update (live tick)
  if (
    cached &&
    cached.len === len &&
    len >= 2 &&
    cached.firstTime === first.time &&
    cached.midTime === mid.time &&
    cached.prevTime === prev.time &&
    cached.prevOpen === prev.open &&
    cached.prevHigh === prev.high &&
    cached.prevLow === prev.low &&
    cached.prevClose === prev.close &&
    cached.lastTime === last.time
  ) {
    const prevHa = cached.result[len - 2];
    const haClose = (last.open + last.high + last.low + last.close) / 4;
    const haOpen = (prevHa.open + prevHa.close) / 2;
    const haHigh = Math.max(last.high, haOpen, haClose);
    const haLow = Math.min(last.low, haOpen, haClose);
    const nextResult = cached.result.slice() as T[];
    nextResult[len - 1] = {
      ...last,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
    };
    cached.result = nextResult;
    return nextResult;
  }

  // Fast incremental 1-bar append (new candle roll)
  if (
    cached &&
    len === cached.len + 1 &&
    len >= 3 &&
    cached.firstTime === first.time &&
    cached.lastTime === prev.time
  ) {
    const nextResult = cached.result.slice() as T[];
    const priorHa = nextResult[len - 3];
    const prevHaClose = (prev.open + prev.high + prev.low + prev.close) / 4;
    const prevHaOpen = (priorHa.open + priorHa.close) / 2;
    nextResult[len - 2] = {
      ...prev,
      open: prevHaOpen,
      high: Math.max(prev.high, prevHaOpen, prevHaClose),
      low: Math.min(prev.low, prevHaOpen, prevHaClose),
      close: prevHaClose,
    };
    const haClose = (last.open + last.high + last.low + last.close) / 4;
    const haOpen = (prevHaOpen + prevHaClose) / 2;
    nextResult.push({
      ...last,
      open: haOpen,
      high: Math.max(last.high, haOpen, haClose),
      low: Math.min(last.low, haOpen, haClose),
      close: haClose,
    });
    if (haTailCache.size >= HA_CACHE_MAX) {
      const oldest = haTailCache.keys().next().value;
      if (oldest !== undefined) haTailCache.delete(oldest);
    }
    haTailCache.set(prefixKey, {
      len,
      firstTime: first.time,
      midTime: mid.time,
      prevTime: prev.time,
      prevOpen: prev.open,
      prevHigh: prev.high,
      prevLow: prev.low,
      prevClose: prev.close,
      lastTime: last.time,
      result: nextResult,
    });
    return nextResult;
  }

  const result: T[] = new Array(len);
  let prevHaOpen = first.open;
  let prevHaClose = first.close;

  for (let i = 0; i < len; i++) {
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

  if (len >= 2) {
    if (haTailCache.size >= HA_CACHE_MAX) {
      const oldest = haTailCache.keys().next().value;
      if (oldest !== undefined) haTailCache.delete(oldest);
    }
    haTailCache.set(prefixKey, {
      len,
      firstTime: first.time,
      midTime: mid.time,
      prevTime: prev.time,
      prevOpen: prev.open,
      prevHigh: prev.high,
      prevLow: prev.low,
      prevClose: prev.close,
      lastTime: last.time,
      result,
    });
  }

  return result;
}
