import { jsonResponse, errorResponse } from '../utils';
import { fetchTradingViewCandles } from '../services/tradingViewService';

export function intervalToGranularitySeconds(interval: string): number {
  switch (interval.toLowerCase()) {
    case '1m': return 60;
    case '3m': return 180;
    case '5m': return 300;
    case '15m': return 900;
    case '30m': return 1800;
    case '1h': return 3600;
    case '4h': return 14400;
    case '1d': case 'd': return 86400;
    case '1w': case 'w': return 604800;
    default: return 300;
  }
}

export function getBackendTimeframeBucket(epochSec: number, gran: number): number {
  if (gran === 604800) {
    // 1970-01-01 was Thursday; 1970-01-05 (345600s) is the first Monday 00:00:00 UTC
    const MONDAY_OFFSET = 345600;
    return Math.floor((epochSec - MONDAY_OFFSET) / 604800) * 604800 + MONDAY_OFFSET;
  }
  return Math.floor(epochSec / gran) * gran;
}

function getMedianBarStepSec(bars: any[]): number {
  if (!bars || bars.length < 2) return 0;
  const steps: number[] = [];
  const sampleCount = Math.min(bars.length - 1, 30);
  for (let i = 1; i <= sampleCount; i++) {
    const t0 = bars[i - 1].epoch || Math.floor(new Date(bars[i - 1].openTime).getTime() / 1000);
    const t1 = bars[i].epoch || Math.floor(new Date(bars[i].openTime).getTime() / 1000);
    const diff = t1 - t0;
    if (diff > 0 && diff <= 86400 * 35) {
      steps.push(diff);
    }
  }
  if (steps.length === 0) return 0;
  steps.sort((a, b) => a - b);
  return steps[Math.floor(steps.length / 2)];
}

export function aggregateBarsToGranularity(bars: any[], targetGranSec: number): any[] {
  if (!bars || bars.length === 0) return [];
  const gran = Math.max(1, targetGranSec);
  const sorted = bars.slice().sort((a, b) => {
    const ta = a.epoch || Math.floor(new Date(a.openTime).getTime() / 1000);
    const tb = b.epoch || Math.floor(new Date(b.openTime).getTime() / 1000);
    return ta - tb;
  });

  const map = new Map<number, any>();
  for (const b of sorted) {
    const timeSec = b.epoch || Math.floor(new Date(b.openTime).getTime() / 1000);
    if (isNaN(timeSec) || timeSec <= 0) continue;
    const bucket = getBackendTimeframeBucket(timeSec, gran);
    const o = Number(b.open);
    const h = Number(b.high);
    const l = Number(b.low);
    const c = Number(b.close);
    const v = Number(b.volume || b.tickVolume || 0);

    const existing = map.get(bucket);
    if (!existing) {
      map.set(bucket, {
        openTime: new Date(bucket * 1000).toISOString(),
        epoch: bucket,
        open: o,
        high: h,
        low: l,
        close: c,
        volume: v,
        tickVolume: Number(b.tickVolume || 1),
        isOpen: Boolean(b.isOpen),
      });
    } else {
      if (h > existing.high) existing.high = h;
      if (l < existing.low) existing.low = l;
      existing.close = c;
      existing.volume += v;
      existing.tickVolume += Number(b.tickVolume || 1);
      if (b.isOpen) existing.isOpen = true;
    }
  }

  return Array.from(map.values()).sort((a, b) => a.epoch - b.epoch);
}

export function deduplicateCollidingBars(bars: any[], targetGranSec: number): any[] {
  if (!bars || bars.length < 2 || targetGranSec <= 60) return bars || [];
  const minInterval = targetGranSec * 0.70;
  const result: any[] = [];

  for (let i = 0; i < bars.length; i++) {
    const cur = bars[i];
    const curTime = cur.epoch !== undefined ? Number(cur.epoch) : Math.floor(new Date(cur.openTime).getTime() / 1000);
    if (isNaN(curTime) || curTime <= 0) continue;

    if (result.length === 0) {
      result.push({ ...cur, epoch: curTime, openTime: cur.openTime || new Date(curTime * 1000).toISOString() });
      continue;
    }

    const prev = result[result.length - 1];
    const prevTime = prev.epoch !== undefined ? Number(prev.epoch) : Math.floor(new Date(prev.openTime).getTime() / 1000);
    const diff = curTime - prevTime;

    if (diff < minInterval) {
      // Collision detected! Merge into single bar
      prev.high = Math.max(Number(prev.high), Number(cur.high));
      prev.low = Math.min(Number(prev.low), Number(cur.low));
      prev.close = Number(cur.close);
      prev.volume = (Number(prev.volume) || 0) + (Number(cur.volume) || 0);
      prev.tickVolume = (Number(prev.tickVolume) || 1) + (Number(cur.tickVolume) || 1);
      // Retain the newer/latest time of the collision period
      prev.epoch = curTime;
      prev.openTime = cur.openTime || new Date(curTime * 1000).toISOString();
      if (cur.isOpen) prev.isOpen = true;
    } else {
      result.push({ ...cur, epoch: curTime, openTime: cur.openTime || new Date(curTime * 1000).toISOString() });
    }
  }

  return result;
}

const tvHistoryCache = new Map<string, { timestamp: number; payload: any }>();

async function buildTradingViewHistoryPayload(url: URL) {
  const symbol = (url.searchParams.get('symbol') || 'XAUUSD').replace(/^bq_/, '').toUpperCase();
  const interval = url.searchParams.get('interval') || '5m';
  const rawLimit = url.searchParams.get('limit');
  const limit = rawLimit ? Math.max(50, Math.floor(Number(rawLimit)) || 50000) : 50000;
  const gran = Number(url.searchParams.get('granularity')) || intervalToGranularitySeconds(interval);
  const endParam = url.searchParams.get('end') || url.searchParams.get('to');
  const startParam = url.searchParams.get('start') || url.searchParams.get('from');
  const forceParam = url.searchParams.get('force');
  const force = forceParam === '1' || forceParam === 'true';

  const cacheKey = `${symbol}_${interval}_${gran}_${limit}_${startParam || '0'}_${endParam || 'latest'}`;
  const cached = !force ? tvHistoryCache.get(cacheKey) : undefined;
  if (cached && Date.now() - cached.timestamp < 3000) {
    return cached.payload;
  }

  let startEpochNum: number | undefined;
  if (startParam) {
    startEpochNum = Number(startParam);
    if (isNaN(startEpochNum)) startEpochNum = Math.floor(new Date(startParam).getTime() / 1000);
    if (isNaN(startEpochNum) || startEpochNum <= 0) startEpochNum = undefined;
  }

  let endEpochNum: number | undefined;
  if (endParam) {
    endEpochNum = Number(endParam);
    if (isNaN(endEpochNum) && typeof endParam === 'string') {
      endEpochNum = Math.floor(new Date(endParam).getTime() / 1000);
    }
    if (isNaN(endEpochNum) || endEpochNum <= 0) endEpochNum = undefined;
  }

  let bars = await fetchTradingViewCandles(symbol, interval, limit, endEpochNum, gran, force);

  if (gran >= 86400 && bars.length > 0) {
    const step = getMedianBarStepSec(bars);
    if (step > 0 && step < gran * 0.7) {
      bars = aggregateBarsToGranularity(bars, gran);
    }
    bars = bars.map((b) => {
      const dayRounded = Math.round(b.epoch / 86400) * 86400;
      const normEpoch = gran >= 604800 ? getBackendTimeframeBucket(dayRounded, gran) : dayRounded;
      return {
        ...b,
        epoch: normEpoch,
        openTime: new Date(normEpoch * 1000).toISOString(),
      };
    });
    bars = deduplicateCollidingBars(bars, gran);
  } else if (gran > 60 && bars.length > 1) {
    const step = getMedianBarStepSec(bars);
    if (step > 0 && step < gran * 0.7) {
      bars = aggregateBarsToGranularity(bars, gran);
    }
    bars = deduplicateCollidingBars(bars, gran);
  }

  if (endEpochNum !== undefined) {
    bars = bars.filter((b) => {
      const ep = b.epoch || Math.floor(new Date(b.openTime).getTime() / 1000);
      return ep < endEpochNum!;
    });
  }

  if (startEpochNum !== undefined) {
    bars = bars.filter((b) => {
      const ep = b.epoch || Math.floor(new Date(b.openTime).getTime() / 1000);
      return ep >= startEpochNum!;
    });
  }

  if (bars.length > limit) {
    bars = bars.slice(-limit);
  }

  if (!startParam && !endParam && bars.length === 0) {
    throw new Error(`TradingView WebSocket returned 0 historical bars for ${symbol} (${interval})`);
  }

  const payload = {
    symbol,
    interval,
    bars,
    count: bars.length,
    serverTimeMs: Date.now(),
    source: 'tradingview-ws',
    endpoint: 'wss://data.tradingview.com/socket.io/websocket',
  };

  if (bars.length > 0) {
    tvHistoryCache.set(cacheKey, { timestamp: Date.now(), payload });
  }
  return payload;
}

export async function handleBiquoteOhlc(_req: Request, url: URL): Promise<Response> {
  try {
    const payload = await buildTradingViewHistoryPayload(url);
    return jsonResponse(payload, 200, 'public, max-age=3');
  } catch (err: any) {
    return errorResponse(err?.message || 'Failed to fetch TradingView OHLC history', 500);
  }
}

export async function handleTradingViewHistory(_req: Request, url: URL): Promise<Response> {
  try {
    const payload = await buildTradingViewHistoryPayload(url);
    return jsonResponse(payload, 200, 'public, max-age=10');
  } catch (err: any) {
    return errorResponse(err?.message || 'Failed to fetch TradingView WebSocket (wss://data.tradingview.com/socket.io/websocket) history', 500);
  }
}

export async function handleBiquoteQuote(req: Request, url: URL): Promise<Response> {
  try {
    const symbol = (url.searchParams.get('symbol') || 'XAUUSD').replace(/^bq_/, '').toUpperCase();
    const targetUrl = `https://biquote.io/api/${encodeURIComponent(symbol)}`;
    const response = await fetch(targetUrl, {
      headers: { 'User-Agent': 'MasterFX/1.0' },
      signal: AbortSignal.timeout(5000),
    });

    if (!response.ok) {
      return errorResponse(`Biquote returned status ${response.status}`, response.status);
    }

    const data = await response.json();
    return jsonResponse(data, 200, 'no-cache, no-store, must-revalidate, max-age=0');
  } catch (err: any) {
    return errorResponse(err?.message || 'Failed to fetch Biquote quote', 500);
  }
}

export async function handleBiquoteLatest(req: Request, url: URL): Promise<Response> {
  try {
    const rawSymbols = url.searchParams.getAll('symbols');
    let symbolList: string[] = [];
    if (rawSymbols.length > 0) {
      symbolList = rawSymbols.flatMap((s) => s.split(',')).map((s) => s.trim().replace(/^bq_/, '').toUpperCase()).filter(Boolean);
    } else {
      symbolList = ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'BTCUSD'];
    }

    const params = new URLSearchParams();
    for (const s of symbolList) {
      params.append('symbols', s);
    }

    const targetUrl = `https://biquote.io/api/latest?${params.toString()}`;
    const response = await fetch(targetUrl, {
      headers: { 'User-Agent': 'MasterFX/1.0' },
      signal: AbortSignal.timeout(6000),
    });

    if (!response.ok) {
      return jsonResponse({}, 200);
    }

    const data = await response.json();
    return jsonResponse(data, 200, 'no-cache, no-store, must-revalidate, max-age=0');
  } catch (err: any) {
    return errorResponse(err?.message || 'Failed to fetch Biquote latest', 500);
  }
}

export async function handleBiquoteSymbols(_req?: Request, _url?: URL): Promise<Response> {
  try {
    const targetUrl = 'https://biquote.io/api/symbols';
    const response = await fetch(targetUrl, {
      headers: { 'User-Agent': 'MasterFX/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      return jsonResponse([], 200);
    }
    const data = await response.json();
    return jsonResponse(data, 200, 'public, max-age=3600');
  } catch (err: any) {
    return errorResponse(err?.message || 'Failed to fetch Biquote symbols', 500);
  }
}
