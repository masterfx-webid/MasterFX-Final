/**
 * TradingView WebSocket (wss://data.tradingview.com/socket.io/websocket) Historical Candle Service
 *
 * Connects directly to TradingView's official datafeed WebSocket protocol:
 * - Framing: ~m~<length>~m~<json>
 * - Methods: set_auth_token, chart_create_session, resolve_symbol, create_series, request_more_data
 * - Heartbeats: ~h~<counter>
 *
 * Provides ALL historical OHLCV candle bars available from TradingView WebSocket
 * without arbitrary caps (e.g. 5,000 / 1,000 / 300 limits).
 */

import { isCloudflareWorkerRuntime, isNodeRuntime } from '../utils';
import { resolveCanonicalSymbolCode } from '../../constants/symbols';

export interface TradingViewCandleBar {
  epoch: number;
  openTime: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  tickVolume: number;
  source: 'tradingview-ws';
  isOpen?: boolean;
}

// Master memory cache that accumulates bars over time per symbol & resolution
const tvGlobalBarsCache = new Map<string, Map<number, TradingViewCandleBar>>();
const tvLastFetchTime = new Map<string, number>();
const tvExhaustedEndMap = new Map<string, { permanent: boolean; atMs: number }>();
const SOFT_EXHAUST_TTL_MS = 10_000;
const tvKeyQueues = new Map<string, Promise<any>>();
const CACHE_FRESH_MS = 1500; // 1.5s fresh cache for near-realtime candle updates

interface TvCursorSession {
  cacheKey: string;
  tvSymbol: string;
  tvResolution: string;
  ws: any;
  csId: string;
  isReady: boolean;
  closed: boolean;
  earliestEpoch: number;
  idleTimer: any;
  activeHandler: ((msg: any) => void) | null;
  activeCloseHandler: ((err?: any) => void) | null;
}

const tvCursorSessions = new Map<string, TvCursorSession>();

function isTvWsOpen(ws: any, isReady: boolean): boolean {
  return Boolean(
    ws &&
      (ws.readyState === 1 ||
        ws.readyState === (globalThis as any).WebSocket?.OPEN ||
        (isCloudflareWorkerRuntime() && isReady && ws.readyState === undefined))
  );
}

function closeCursorSession(cacheKey: string) {
  const sess = tvCursorSessions.get(cacheKey);
  if (!sess) return;
  tvCursorSessions.delete(cacheKey);
  sess.closed = true;
  if (sess.idleTimer) {
    clearTimeout(sess.idleTimer);
    sess.idleTimer = null;
  }
  if (sess.ws) {
    try {
      sess.ws.close();
    } catch {}
    sess.ws = null;
  }
}

function touchCursorIdleTimer(sess: TvCursorSession) {
  if (sess.idleTimer) {
    clearTimeout(sess.idleTimer);
  }
  // Keep cursor alive for 90s on Node so consecutive left scrolls reuse the exact WS cursor without re-downloading newer bars
  sess.idleTimer = setTimeout(() => {
    closeCursorSession(sess.cacheKey);
  }, 90_000);
}

function formatTvMessage(method: string, params: any[]): string {
  const json = JSON.stringify({ m: method, p: params });
  return `~m~${json.length}~m~${json}`;
}

function parseTvMessages(rawStr: string): string[] {
  const msgs: string[] = [];
  const regex = /~m~(\d+)~m~/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(rawStr)) !== null) {
    const len = parseInt(match[1], 10);
    const start = match.index + match[0].length;
    msgs.push(rawStr.slice(start, start + len));
  }
  return msgs;
}

// Verified working symbol cache that remembers which TV exchange:symbol pair worked for each base code
const verifiedSymbolCache = new Map<string, string>();

export function getTradingViewSymbolCandidates(symbolCode: string): string[] {
  const rawClean = (symbolCode || 'XAUUSD')
    .replace(/^bq_(?:broker_)?/i, '')
    .replace(/^broker_/i, '')
    .toUpperCase()
    .trim();

  if (rawClean.includes(':')) {
    return [rawClean];
  }

  const canonical = resolveCanonicalSymbolCode(rawClean).toUpperCase();
  const clean = canonical || rawClean;

  const cached = verifiedSymbolCache.get(clean) || verifiedSymbolCache.get(rawClean);
  const candidates: string[] = [];
  if (cached) {
    candidates.push(cached);
  }

  // 1. COMMODITIES
  if (clean === 'XAUUSD' || clean === 'XAUUSDT' || clean === 'GOLD') {
    candidates.push('OANDA:XAUUSD', 'BINANCE:XAUUSDT', 'TVC:GOLD');
  } else if (clean === 'XAGUSD' || clean === 'XAGUSDT' || clean === 'SILVER') {
    candidates.push('OANDA:XAGUSD', 'BINANCE:XAGUSDT', 'TVC:SILVER');
  } else if (clean === 'USOIL' || clean === 'WTI' || clean === 'CLUSDT') {
    candidates.push('TVC:USOIL', 'NYMEX:CL1!', 'CAPITALCOM:USOIL', 'OANDA:WTICOUSD');
  } else if (clean === 'UKOIL' || clean === 'BRENT' || clean === 'BZUSDT') {
    candidates.push('TVC:UKOIL', 'BATS:BNO', 'CAPITALCOM:UKOIL', 'OANDA:BCOUSD');
  } else if (clean === 'NATGASUSDT' || clean === 'NGAS' || clean === 'XNGUSD') {
    candidates.push('OANDA:NATGASUSD', 'PEPPERSTONE:NATGAS', 'NYMEX:NG1!', 'CAPITALCOM:NATGAS');
  } else if (clean === 'COPPERUSDT' || clean === 'XCUUSD') {
    candidates.push('CAPITALCOM:COPPER', 'COMEX:HG1!', 'OANDA:XCUUSD', 'PEPPERSTONE:COPPER');
  } else if (clean === 'XPTUSD' || clean === 'XPTUSDT' || clean === 'PLATINUM') {
    candidates.push('OANDA:XPTUSD', 'TVC:PLATINUM', 'NYMEX:PL1!');
  } else if (clean === 'XPDUSD' || clean === 'XPDUSDT' || clean === 'PALLADIUM') {
    candidates.push('OANDA:XPDUSD', 'TVC:PALLADIUM', 'NYMEX:PA1!');
  } else if (clean === 'XALUSD') {
    candidates.push('CAPITALCOM:ALUMINIUM', 'LME:AL1!');
  } else if (clean === 'XNIUSD') {
    candidates.push('CAPITALCOM:NICKEL', 'LME:NI1!');
  } else if (clean === 'XPBUSD') {
    candidates.push('CAPITALCOM:LEAD', 'LME:PB1!');
  } else if (clean === 'XZNUSD') {
    candidates.push('CAPITALCOM:ZINC', 'LME:ZN1!');
  } else if (clean.startsWith('XAU') || clean.startsWith('XAG')) {
    candidates.push(`OANDA:${clean}`, `FX:${clean}`);
  }

  // 2. INDICES
  else if (clean === 'USTEC' || clean === 'USTEC_X100' || clean === 'NAS100' || clean === 'NDX') {
    candidates.push('NASDAQ:NDX', 'OANDA:NAS100USD', 'CAPITALCOM:US100', 'INDEX:NDX');
  } else if (clean === 'US30' || clean === 'US30_X10' || clean === 'DJI') {
    candidates.push('DJ:DJI', 'OANDA:US30USD', 'CAPITALCOM:US30');
  } else if (clean === 'US500' || clean === 'US500_X100' || clean === 'SPX500' || clean === 'SPX') {
    candidates.push('SP:SPX', 'OANDA:SPX500USD', 'CAPITALCOM:US500');
  } else if (clean === 'DE30' || clean === 'GER40' || clean === 'DAX') {
    candidates.push('INDEX:DAX', 'OANDA:DE30EUR', 'CAPITALCOM:DE40');
  } else if (clean === 'UK100' || clean === 'FTSE') {
    candidates.push('INDEX:FTSE', 'OANDA:UK100GBP', 'CAPITALCOM:UK100');
  } else if (clean === 'JP225' || clean === 'JPN225' || clean === 'NKY') {
    candidates.push('INDEX:NKY', 'OANDA:JP225USD', 'CAPITALCOM:JP225');
  } else if (clean === 'AUS200') {
    candidates.push('INDEX:AS51', 'OANDA:AU200AUD', 'CAPITALCOM:AU200');
  } else if (clean === 'DXY' || clean === 'USDINDEX' || clean === 'USDX') {
    candidates.push('TVC:DXY', 'CAPITALCOM:DXY');
  } else if (clean === 'VIX') {
    candidates.push('CBOE:VIX', 'TVC:VIX');
  } else if (clean === 'CHINA_H' || clean === 'CHINA50') {
    candidates.push('INDEX:XIN9I', 'CAPITALCOM:CHINA50', 'PEPPERSTONE:CHINA50');
  } else if (clean === 'ESTX50' || clean === 'STOXX50') {
    candidates.push('INDEX:SX5E', 'OANDA:EU50EUR', 'CAPITALCOM:EU50');
  } else if (clean === 'FR40' || clean === 'FRA40') {
    candidates.push('INDEX:CAC40', 'OANDA:FR40EUR', 'CAPITALCOM:FR40');
  } else if (clean === 'HK50' || clean === 'HSTECH') {
    candidates.push('INDEX:HSI', 'OANDA:HK50HKD', 'CAPITALCOM:HK50');
  } else if (clean === 'NETH25') {
    candidates.push('INDEX:AEX', 'OANDA:NL25EUR', 'CAPITALCOM:NL25');
  } else if (clean === 'SWI20') {
    candidates.push('INDEX:SMI', 'OANDA:CH20CHF');
  } else if (clean === 'TAIEX') {
    candidates.push('TWSE:TAIEX');
  } else if (clean === 'US2000') {
    candidates.push('INDEX:RUT', 'OANDA:US2000USD');
  }

  // 3. CRYPTO PAIRS
  else if (clean.endsWith('USDT')) {
    candidates.push(`BINANCE:${clean}`, `OKX:${clean}`, `BYBIT:${clean}`);
    const base = clean.replace(/USDT$/, '');
    candidates.push(`COINBASE:${base}USD`, `BITSTAMP:${base}USD`);
    if (base.startsWith('1000')) {
      const unscaled = base.substring(4) + 'USDT';
      candidates.push(`BINANCE:${unscaled}`, `BYBIT:${clean}`);
    }
  } else if (clean.endsWith('USD') && !['EURUSD', 'GBPUSD', 'AUDUSD', 'NZDUSD'].includes(clean)) {
    candidates.push(
      `BITSTAMP:${clean}`,
      `COINBASE:${clean}`,
      `BINANCE:${clean.replace(/USD$/, 'USDT')}`,
      `OKX:${clean.replace(/USD$/, 'USDT')}`,
      `FX:${clean}`,
      `OANDA:${clean}`
    );
  } else if (clean.startsWith('BTC')) {
    candidates.push(`BINANCE:${clean}`, `BITSTAMP:${clean}`, `COINBASE:${clean}`);
  }

  // 4. FOREX PAIRS
  else {
    const fxPairs = [
      'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD', 'USDCAD', 'USDCHF', 'NZDUSD',
      'EURGBP', 'EURJPY', 'GBPJPY', 'AUDJPY', 'CADJPY', 'CHFJPY',
      'EURAUD', 'EURCAD', 'EURCHF', 'EURNZD',
      'GBPAUD', 'GBPCAD', 'GBPCHF', 'GBPNZD',
      'AUDCAD', 'AUDCHF', 'AUDNZD',
      'CADCHF', 'NZDCAD', 'NZDCHF', 'NZDJPY',
      'USDZAR', 'EURTRY', 'USDTRY', 'USDMXN', 'USDSEK', 'USDNOK', 'USDSGD',
      'USDHKD', 'EURPLN', 'USDPLN', 'EURSEK', 'EURNOK'
    ];
    if (fxPairs.includes(clean) || clean.length === 6) {
      candidates.push(`FX:${clean}`, `OANDA:${clean}`, `FX_IDC:${clean}`);
    } else {
      candidates.push(`OANDA:${clean}`, `FX:${clean}`, `BINANCE:${clean}`, `TVC:${clean}`);
    }
  }

  return Array.from(new Set(candidates));
}

export function mapToTradingViewSymbol(symbolCode: string): string {
  const candidates = getTradingViewSymbolCandidates(symbolCode);
  return candidates[0] || 'OANDA:XAUUSD';
}

export function mapToTradingViewResolution(interval: string, granularitySec?: number): string {
  const gran = granularitySec !== undefined && granularitySec > 0 ? granularitySec : 0;

  if (gran > 0) {
    if (gran === 604800) return '1W';
    if (gran === 2592000) return '1M';
    if (gran === 86400) return '1D';
    if (gran === 14400) return '240';
    if (gran === 7200) return '120';
    if (gran === 3600) return '60';
    if (gran === 1800) return '30';
    if (gran === 900) return '15';
    if (gran === 300) return '5';
    if (gran === 180) return '3';
    if (gran <= 60) return '1';
  }

  switch (interval.toLowerCase()) {
    case '1m': return '1';
    case '3m': return '3';
    case '5m': return '5';
    case '15m': return '15';
    case '30m': return '30';
    case '1h': return '60';
    case '2h': return '120';
    case '4h': return '240';
    case '1d': case 'd': return '1D';
    case '1w': case 'w': return '1W';
    case '1m_month': case 'm': return '1M';
    default: return '5';
  }
}

async function createTradingViewSocket(): Promise<{ ws: any; isReady: boolean }> {
  const origin = 'https://www.tradingview.com';
  const userAgent =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';

  const wsUrls = [
    'https://data.tradingview.com/socket.io/websocket?from=chart%2F&date_format=iso',
    'https://widget-data.tradingview.com/socket.io/websocket?from=chart%2F&date_format=iso',
    'https://prodata.tradingview.com/socket.io/websocket?from=chart%2F&date_format=iso',
  ];

  const inWorkers = isCloudflareWorkerRuntime();
  const isNodeEnv = isNodeRuntime();

  // 1. Cloudflare Workers native outbound WebSocket via fetch with Upgrade: websocket
  if ((inWorkers || !isNodeEnv) && typeof fetch === 'function') {
    for (const url of wsUrls) {
      try {
        const resp = await fetch(url, {
          headers: {
            Upgrade: 'websocket',
            Origin: origin,
            'User-Agent': userAgent,
            'Accept-Language': 'en-US,en;q=0.9',
          },
          signal: AbortSignal.timeout(6000),
        });
        const cfWs = (resp as any).webSocket;
        if (cfWs && typeof cfWs.accept === 'function') {
          cfWs.accept();
          return { ws: cfWs, isReady: true };
        }
        try {
          await resp.body?.cancel();
        } catch {}
      } catch {
        // Fall through to next URL
      }
    }
  }

  // 2. Node.js WebSocket with custom headers (strictly skipped on Cloudflare Workers)
  if (typeof WebSocket !== 'undefined') {
    for (const rawUrl of wsUrls) {
      const wsUrl = rawUrl.replace(/^http/, 'ws');
      try {
        if (isNodeEnv && !inWorkers) {
          const ws = new (WebSocket as any)(wsUrl, {
            headers: {
              Origin: origin,
              'User-Agent': userAgent,
            },
          });
          return { ws, isReady: ws.readyState === 1 };
        } else {
          const ws = new WebSocket(wsUrl);
          return { ws, isReady: ws.readyState === 1 };
        }
      } catch {
        // Try next
      }
    }
  }

  throw new Error('No compatible WebSocket implementation found in current runtime');
}

async function ensureTvCursorSession(
  cacheKey: string,
  tvSymbol: string,
  tvResolution: string,
  initialBarCount: number,
  masterMap: Map<number, TradingViewCandleBar>
): Promise<TvCursorSession> {
  const existing = tvCursorSessions.get(cacheKey);
  if (existing && !existing.closed && isTvWsOpen(existing.ws, existing.isReady)) {
    touchCursorIdleTimer(existing);
    return existing;
  }
  closeCursorSession(cacheKey);

  const conn = await createTradingViewSocket();
  const ws = conn.ws;
  const csId = 'cs_' + Math.random().toString(36).substring(2, 12);

  const sess: TvCursorSession = {
    cacheKey,
    tvSymbol,
    tvResolution,
    ws,
    csId,
    isReady: conn.isReady,
    closed: false,
    earliestEpoch: Infinity,
    idleTimer: null,
    activeHandler: null,
    activeCloseHandler: null,
  };

  for (const ep of masterMap.keys()) {
    if (ep < sess.earliestEpoch) sess.earliestEpoch = ep;
  }

  const onMessage = (event: any) => {
    const raw = typeof event?.data === 'string' ? event.data : String(event?.data || '');
    if (!raw) return;

    // TradingView Ping/Heartbeat protocol (keeps cursor socket alive across left scrolls!)
    if (raw.includes('~h~')) {
      if (isTvWsOpen(ws, sess.isReady)) {
        try {
          ws.send(raw);
        } catch {}
      }
      return;
    }

    const messages = parseTvMessages(raw);
    for (const msg of messages) {
      try {
        const parsed = JSON.parse(msg);
        if (parsed.m === 'timescale_update' || parsed.m === 'du') {
          const seriesData = parsed.p?.[1]?.sds_1;
          if (seriesData?.s && Array.isArray(seriesData.s)) {
            let earliestAdded = Infinity;
            for (const item of seriesData.s) {
              const v = item.v;
              if (Array.isArray(v) && v.length >= 5) {
                const epoch = Number(v[0]);
                const o = Number(v[1]);
                const h = Number(v[2]);
                const l = Number(v[3]);
                const c = Number(v[4]);
                const vol = Number(v[5] || 0);
                if (!isNaN(epoch) && epoch > 0 && !isNaN(c)) {
                  masterMap.set(epoch, {
                    epoch,
                    openTime: new Date(epoch * 1000).toISOString(),
                    open: o,
                    high: h,
                    low: l,
                    close: c,
                    volume: vol,
                    tickVolume: vol > 0 ? vol : 1,
                    source: 'tradingview-ws',
                  });
                  if (epoch < earliestAdded) earliestAdded = epoch;
                }
              }
            }
            if (earliestAdded < sess.earliestEpoch) {
              sess.earliestEpoch = earliestAdded;
            }
          }
        }
        sess.activeHandler?.(parsed);
      } catch {
        // ignore non-json
      }
    }
  };

  const handleCloseOrErr = (err?: any) => {
    sess.closed = true;
    if (tvCursorSessions.get(cacheKey) === sess) {
      tvCursorSessions.delete(cacheKey);
    }
    if (sess.idleTimer) {
      clearTimeout(sess.idleTimer);
      sess.idleTimer = null;
    }
    sess.activeCloseHandler?.(err);
  };

  if (typeof ws.addEventListener === 'function') {
    ws.addEventListener('message', onMessage);
    ws.addEventListener('error', handleCloseOrErr);
    ws.addEventListener('close', () => handleCloseOrErr());
  } else {
    ws.onmessage = onMessage;
    ws.onerror = handleCloseOrErr;
    ws.onclose = () => handleCloseOrErr();
  }

  await new Promise<void>((resolve, reject) => {
    if (sess.isReady || isTvWsOpen(ws, sess.isReady)) {
      resolve();
      return;
    }
    const openTimeout = setTimeout(() => {
      reject(new Error(`Timeout opening TradingView socket for ${tvSymbol}`));
    }, 6000);
    const onOpen = () => {
      clearTimeout(openTimeout);
      sess.isReady = true;
      resolve();
    };
    const onEarlyClose = () => {
      clearTimeout(openTimeout);
      reject(new Error(`TradingView socket closed during handshake for ${tvSymbol}`));
    };
    if (typeof ws.addEventListener === 'function') {
      ws.addEventListener('open', onOpen, { once: true });
      ws.addEventListener('error', onEarlyClose, { once: true });
    } else {
      const prevErr = ws.onerror;
      ws.onopen = onOpen;
      ws.onerror = (e: any) => {
        onEarlyClose();
        if (typeof prevErr === 'function') prevErr(e);
      };
    }
  });

  ws.send(formatTvMessage('set_auth_token', ['unauthorized_user_token']));
  ws.send(formatTvMessage('chart_create_session', [csId, '']));
  const symDef = `={"symbol":"${tvSymbol}","adjustment":"splits"}`;
  ws.send(formatTvMessage('resolve_symbol', [csId, 'sds_sym_1', symDef]));
  ws.send(formatTvMessage('create_series', [csId, 'sds_1', 's1', 'sds_sym_1', tvResolution, initialBarCount]));

  if (!isCloudflareWorkerRuntime() && isNodeRuntime()) {
    tvCursorSessions.set(cacheKey, sess);
    touchCursorIdleTimer(sess);
  }
  return sess;
}

/**
 * Fetches candle bars for a single TradingView symbol string (e.g. OANDA:XAUUSD).
 * Cache-first: already loaded bars are NEVER re-downloaded; scrolling left uses request_more_data
 * on a persistent cursor WebSocket until targetLimit older bars arrive or TradingView hits start of history.
 */
export async function fetchCandlesForSingleTvSymbol(
  tvSymbol: string,
  interval: string = '5m',
  limit?: number,
  endEpoch?: number,
  granularitySec?: number,
  force: boolean = false
): Promise<TradingViewCandleBar[]> {
  const requestedLimit = typeof limit === 'number' && limit > 0 ? limit : 50000;
  const targetLimit = Math.max(10, Math.floor(requestedLimit));
  const tvResolution = mapToTradingViewResolution(interval, granularitySec);
  const cacheKey = `${tvSymbol}_${tvResolution}`;

  const runSerialized = async (): Promise<TradingViewCandleBar[]> => {
    let masterMap = tvGlobalBarsCache.get(cacheKey);
    if (!masterMap) {
      masterMap = new Map<number, TradingViewCandleBar>();
      tvGlobalBarsCache.set(cacheKey, masterMap);
    }

    if (force) {
      tvExhaustedEndMap.delete(cacheKey);
    }

    const lastFetch = tvLastFetchTime.get(cacheKey) || 0;
    const isFresh = Date.now() - lastFetch < CACHE_FRESH_MS;
    const exhaustMeta = tvExhaustedEndMap.get(cacheKey);
    const isExhausted = Boolean(
      !force &&
        exhaustMeta &&
        (exhaustMeta.permanent
          ? Date.now() - exhaustMeta.atMs < 60_000
          : Date.now() - exhaustMeta.atMs < SOFT_EXHAUST_TTL_MS)
    );
    if (exhaustMeta && !isExhausted) {
      tvExhaustedEndMap.delete(cacheKey);
    }

    const getCachedSlice = (): { slice: TradingViewCandleBar[]; olderCount: number; earliest: number } => {
      const sorted = Array.from(masterMap!.values()).sort((a, b) => a.epoch - b.epoch);
      const earliest = sorted.length > 0 ? sorted[0].epoch : Infinity;
      if (endEpoch && endEpoch > 0) {
        const older = sorted.filter((b) => b.epoch < endEpoch);
        return { slice: older.slice(-targetLimit), olderCount: older.length, earliest };
      }
      return { slice: sorted.slice(-targetLimit), olderCount: sorted.length, earliest };
    };

    // 1. Cache-first return for historical scroll requests when enough older bars are already cached (or history reached end)
    if (endEpoch && endEpoch > 0 && masterMap.size > 0) {
      const cachedRes = getCachedSlice();
      const sufficientCachedOlder = cachedRes.olderCount >= Math.min(targetLimit, 3000);
      if ((!force && sufficientCachedOlder) || isExhausted) {
        return cachedRes.slice;
      }
    } else if (!endEpoch && !force && masterMap.size > 0 && isFresh && masterMap.size >= Math.min(targetLimit, 1000)) {
      const cachedRes = getCachedSlice();
      if (cachedRes.slice.length > 0) {
        return cachedRes.slice;
      }
    }

    if (!endEpoch && !isFresh && tvCursorSessions.has(cacheKey)) {
      closeCursorSession(cacheKey);
    }

    const hadOpenCursor = Boolean(
      endEpoch &&
        endEpoch > 0 &&
        tvCursorSessions.get(cacheKey) &&
        !tvCursorSessions.get(cacheKey)!.closed &&
        isTvWsOpen(tvCursorSessions.get(cacheKey)!.ws, tvCursorSessions.get(cacheKey)!.isReady)
    );

    const cachedBeforeCount = endEpoch && endEpoch > 0 ? getCachedSlice().olderCount : masterMap.size;
    // If opening a brand new socket when cache already holds older data, ask past existing cache depth so we reach earlier bars cleanly
    const initialRequestCount =
      endEpoch && endEpoch > 0
        ? Math.max(15000, masterMap.size + Math.min(targetLimit, 10000))
        : Math.max(targetLimit, 15000);

    const sess = await ensureTvCursorSession(
      cacheKey,
      tvSymbol,
      tvResolution,
      initialRequestCount,
      masterMap
    );

    const desiredOlderPerStep =
      endEpoch && endEpoch > 0 ? Math.min(targetLimit, 10000) : targetLimit;

    await new Promise<void>((resolve, reject) => {
      let done = false;
      let idleDebounce: any = null;
      let hardTimeout: any = null;
      let batchesWithoutOlderProgress = 0;
      let prevMapSize = masterMap!.size;
      let prevEarliest = getCachedSlice().earliest;

      const countOlderStrictlyBelowEnd = () => {
        if (!endEpoch || endEpoch <= 0) return masterMap!.size;
        let cnt = 0;
        for (const ep of masterMap!.keys()) {
          if (ep < endEpoch) cnt++;
        }
        return cnt;
      };

      const finish = (err?: Error) => {
        if (done) return;
        done = true;
        sess.activeHandler = null;
        sess.activeCloseHandler = null;
        if (idleDebounce) clearTimeout(idleDebounce);
        if (hardTimeout) clearTimeout(hardTimeout);
        if (isCloudflareWorkerRuntime() || !isNodeRuntime()) {
          closeCursorSession(cacheKey);
        } else {
          touchCursorIdleTimer(sess);
        }
        if (err && masterMap!.size === 0) {
          reject(err);
        } else {
          resolve();
        }
      };

      hardTimeout = setTimeout(() => {
        if (masterMap!.size > 0) finish();
        else finish(new Error(`Timeout loading TradingView history for ${tvSymbol}`));
      }, force ? 35000 : 22000);

      const triggerRequestMore = () => {
        if (done || sess.closed || !isTvWsOpen(sess.ws, sess.isReady)) {
          finish();
          return;
        }
        const curOlder = countOlderStrictlyBelowEnd();
        const remainingNeeded =
          endEpoch && endEpoch > 0
            ? Math.max(1000, Math.min(10000, desiredOlderPerStep - (curOlder - cachedBeforeCount)))
            : Math.min(10000, Math.max(2000, targetLimit - curOlder));

        try {
          sess.ws.send(formatTvMessage('request_more_data', [sess.csId, 'sds_1', remainingNeeded]));
        } catch {
          finish();
          return;
        }

        if (idleDebounce) clearTimeout(idleDebounce);
        idleDebounce = setTimeout(() => {
          finish();
        }, force ? 3000 : 2200);
      };

      sess.activeCloseHandler = (err?: any) => {
        finish(err instanceof Error ? err : new Error('TradingView socket closed'));
      };

      sess.activeHandler = (parsed: any) => {
        if (done) return;
        if (parsed.m === 'symbol_error') {
          closeCursorSession(cacheKey);
          finish(new Error(`TradingView symbol error: ${JSON.stringify(parsed.p)}`));
          return;
        }
        if (parsed.m === 'timescale_update') {
          if (idleDebounce) clearTimeout(idleDebounce);
          idleDebounce = setTimeout(() => {
            const olderNow = countOlderStrictlyBelowEnd();
            const gainedEnough =
              endEpoch && endEpoch > 0
                ? olderNow >= desiredOlderPerStep || olderNow - cachedBeforeCount >= desiredOlderPerStep
                : olderNow >= desiredOlderPerStep;
            if (gainedEnough) {
              finish();
            }
          }, 450);
          return;
        }
        if (parsed.m === 'series_completed') {
          const info = parsed.p?.[4] || {};
          const dataCompleted = info.data_completed;
          if (dataCompleted === 'end') {
            tvExhaustedEndMap.set(cacheKey, { permanent: false, atMs: Date.now() });
            finish();
            return;
          }

          const curSorted = Array.from(masterMap!.values()).sort((a, b) => a.epoch - b.epoch);
          const curEarliest = curSorted.length > 0 ? curSorted[0].epoch : Infinity;
          const madeOlderProgress =
            masterMap!.size > prevMapSize || curEarliest < prevEarliest;
          prevMapSize = masterMap!.size;
          prevEarliest = curEarliest;

          const olderNow = countOlderStrictlyBelowEnd();
          const satisfied =
            endEpoch && endEpoch > 0
              ? olderNow - cachedBeforeCount >= desiredOlderPerStep ||
                (olderNow >= desiredOlderPerStep && olderNow > cachedBeforeCount)
              : olderNow >= targetLimit;

          if (satisfied || dataCompleted === 'limit') {
            if (dataCompleted === 'limit' && !madeOlderProgress) {
              batchesWithoutOlderProgress++;
            }
            if (satisfied || batchesWithoutOlderProgress >= 2) {
              if (!satisfied && dataCompleted === 'limit') {
                tvExhaustedEndMap.set(cacheKey, { permanent: false, atMs: Date.now() });
              }
              finish();
              return;
            }
          }

          if (!madeOlderProgress) {
            batchesWithoutOlderProgress++;
            if (batchesWithoutOlderProgress >= 3) {
              tvExhaustedEndMap.set(cacheKey, { permanent: false, atMs: Date.now() });
              finish();
              return;
            }
          } else {
            batchesWithoutOlderProgress = 0;
          }

          triggerRequestMore();
        }
      };

      // If reusing an already-positioned cursor socket, immediately issue request_more_data!
      if (hadOpenCursor) {
        triggerRequestMore();
      }
    });

    tvLastFetchTime.set(cacheKey, Date.now());
    return getCachedSlice().slice;
  };

  // Serialize calls per symbol+resolution so rapid scroll events never spawn duplicate sockets
  const prevQueue = tvKeyQueues.get(cacheKey) || Promise.resolve();
  const nextPromise = prevQueue.catch(() => {}).then(runSerialized);
  tvKeyQueues.set(cacheKey, nextPromise);
  try {
    return await nextPromise;
  } finally {
    if (tvKeyQueues.get(cacheKey) === nextPromise) {
      tvKeyQueues.delete(cacheKey);
    }
  }
}

/**
 * Fetches all available candle bars from TradingView WebSocket.
 * Automatically tries all candidate exchanges/symbols for any given pair code
 * until valid data is returned, providing deep historical candles for ALL pairs.
 */
export async function fetchTradingViewCandles(
  symbolCode: string = 'XAUUSD',
  interval: string = '5m',
  limit?: number,
  endEpoch?: number,
  granularitySec?: number,
  force: boolean = false
): Promise<TradingViewCandleBar[]> {
  const clean = (symbolCode || 'XAUUSD').replace(/^bq_/, '').toUpperCase();
  const candidates = getTradingViewSymbolCandidates(symbolCode);
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    for (const tvSymbol of candidates) {
      try {
        const bars = await fetchCandlesForSingleTvSymbol(
          tvSymbol,
          interval,
          limit,
          endEpoch,
          granularitySec,
          force
        );
        if (bars && bars.length > 0) {
          verifiedSymbolCache.set(clean, tvSymbol);
          return bars;
        }
      } catch (err: any) {
        lastError = err;
        if (verifiedSymbolCache.get(clean) === tvSymbol) {
          verifiedSymbolCache.delete(clean);
        }
        continue;
      }
    }
    if (attempt === 0) {
      await new Promise((r) => setTimeout(r, 350));
    }
  }

  throw lastError || new Error(`No historical data found from TradingView WebSocket for ${symbolCode}`);
}
