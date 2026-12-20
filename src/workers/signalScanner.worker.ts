import {
  AutoSignalBotExecutionRules,
  AutoSignalIndicatorSettings,
  AutoSignalItem,
  AutoSignalRiskReward,
  AutoSignalSlTpConfig,
  Candle,
  EconomicEvent,
} from '../types';
import {
  getPreferredLowerTimeframe,
  getStrategySlTpConfig,
  recomputeSignalForRiskReward,
  scanTimeframeSignalsCausal,
  ScanTimeframeInput,
  SignalScanSymbolMeta,
} from '../services/autoSignalEngine';
import {
  aggregateCandlesToTimeframe,
  deduplicateCollidingBarsClient,
  isCandlesMatchingGranularity,
  mergeCandleArrays,
} from '../utils/cache';

export interface FetchAndScanPayload {
  symbol: SignalScanSymbolMeta;
  timeframeSec: number;
  timeframeLabel: string;
  fetchUrl: string;
  existingCached?: Candle[];
  lowerTfKey?: string;
  lowerTfCandles?: Candle[];
  htfTfKeys?: Record<number, string>;
  htfCandlesByTf?: Record<number, Candle[]>;
  rrRatio?: AutoSignalRiskReward;
  slTpConfig?: AutoSignalSlTpConfig;
  indicatorConfig?: AutoSignalIndicatorSettings;
  slPips?: number | null;
  tpPips?: number | null;
  nowSec: number;
  livePrice?: number | null;
  botExecutionRules?: Partial<AutoSignalBotExecutionRules> | null;
  economicEvents?: EconomicEvent[];
  existingSignalIds?: string[];
  protectedSignalIds?: string[];
  blockedSignalIds?: string[];
  liveGuard?: ScanTimeframeInput['liveGuard'];
}

export interface FetchCandlesOnlyPayload {
  symbolId: string;
  timeframeSec: number;
  fetchUrl: string;
  existingCached?: Candle[];
}

export type SignalWorkerRequest =
  | {
      type: 'SCAN_TIMEFRAME';
      jobId: string;
      payload: ScanTimeframeInput & { lowerTfKey?: string; htfTfKeys?: Record<number, string> };
    }
  | {
      type: 'FETCH_AND_SCAN_TIMEFRAME';
      jobId: string;
      payload: FetchAndScanPayload;
    }
  | {
      type: 'FETCH_CANDLES_ONLY';
      jobId: string;
      payload: FetchCandlesOnlyPayload;
    }
  | {
      type: 'REEVALUATE_SIGNALS_RR';
      jobId: string;
      signals: AutoSignalItem[];
      rrRatio?: AutoSignalRiskReward;
      slTpConfig?: AutoSignalSlTpConfig;
      indicatorConfig?: AutoSignalIndicatorSettings;
      slPips?: number | null;
      tpPips?: number | null;
      candlesByKey: Record<string, Candle[]>;
      lowerCandlesByKey: Record<string, Candle[]>;
      livePricesByCode: Record<string, number>;
      nowSec: number;
    };

export type SignalWorkerResponse =
  | {
      type: 'SCAN_RESULT';
      jobId: string;
      symbolId: string;
      timeframeSec: number;
      signals: AutoSignalItem[];
      blockedIds?: string[];
    }
  | {
      type: 'FETCH_AND_SCAN_RESULT';
      jobId: string;
      symbolId: string;
      timeframeSec: number;
      signals: AutoSignalItem[];
      candles: Candle[];
      blockedIds?: string[];
    }
  | {
      type: 'FETCH_CANDLES_RESULT';
      jobId: string;
      symbolId: string;
      timeframeSec: number;
      candles: Candle[];
    }
  | {
      type: 'REEVALUATE_RESULT';
      jobId: string;
      signals: AutoSignalItem[];
    }
  | {
      type: 'ERROR';
      jobId: string;
      error: string;
    };

interface SignalWorkerScope {
  onmessage: ((event: MessageEvent<SignalWorkerRequest>) => void) | null;
  postMessage: (message: SignalWorkerResponse) => void;
}

const ctx: SignalWorkerScope = self as unknown as SignalWorkerScope;

// In-worker LRU cache avoids re-cloning large LTF/MTF arrays across postMessage
const WORKER_CACHE_LIMIT = 144;
const workerCandleCache = new Map<string, Candle[]>();

function setWorkerCandleCache(key: string, candles: Candle[]) {
  if (workerCandleCache.has(key)) {
    workerCandleCache.delete(key);
  } else {
    while (workerCandleCache.size >= WORKER_CACHE_LIMIT) {
      const oldestKey = workerCandleCache.keys().next().value;
      if (!oldestKey) break;
      workerCandleCache.delete(oldestKey);
    }
  }
  workerCandleCache.set(key, candles);
}

function resolveWorkerHtfCandles(
  htfCandlesByTf?: Record<number, Candle[]>,
  htfTfKeys?: Record<number, string>
): Record<number, Candle[]> | undefined {
  const merged: Record<number, Candle[]> = {};
  let hasAny = false;

  if (htfCandlesByTf) {
    for (const [tfKey, candles] of Object.entries(htfCandlesByTf)) {
      const tfSec = Number(tfKey);
      if (!Number.isFinite(tfSec) || tfSec <= 0 || !Array.isArray(candles) || candles.length === 0) {
        continue;
      }
      merged[tfSec] = candles;
      hasAny = true;
      const cacheKey = htfTfKeys?.[tfSec];
      if (cacheKey) {
        setWorkerCandleCache(cacheKey, candles);
      }
    }
  }

  if (htfTfKeys) {
    for (const [tfKey, cacheKey] of Object.entries(htfTfKeys)) {
      const tfSec = Number(tfKey);
      if (!Number.isFinite(tfSec) || tfSec <= 0 || merged[tfSec]) continue;
      const cached = workerCandleCache.get(cacheKey);
      if (cached && cached.length > 0) {
        merged[tfSec] = cached;
        hasAny = true;
      }
    }
  }

  return hasAny ? merged : undefined;
}

async function fetchAndMergeCandlesInWorker(params: {
  key: string;
  timeframeSec: number;
  fetchUrl: string;
  existingCached?: Candle[];
}): Promise<Candle[]> {
  const { key, timeframeSec, fetchUrl, existingCached } = params;
  const baseExisting =
    existingCached && existingCached.length > 0
      ? existingCached
      : workerCandleCache.get(key);
  let mergedCandles = baseExisting && baseExisting.length > 0 ? baseExisting : [];

  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 22000) : null;
    try {
      const res = await fetch(fetchUrl, controller ? { signal: controller.signal } : undefined);
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.bars) && data.bars.length > 0) {
          let candles: Candle[] = data.bars
            .map((b: any) => ({
              time:
                typeof b.epoch === 'number' && b.epoch > 0
                  ? b.epoch
                  : Math.floor(new Date(b.openTime).getTime() / 1000),
              open: Number(b.open),
              high: Number(b.high),
              low: Number(b.low),
              close: Number(b.close),
              volume: Number(b.tickVolume || b.volume || 1),
            }))
            .filter(
              (c: Candle) =>
                Number.isFinite(c.time) &&
                c.time > 0 &&
                Number.isFinite(c.close) &&
                c.close > 0
            )
            .sort((a: Candle, b: Candle) => a.time - b.time);

          if (timeframeSec > 60 && candles.length > 1) {
            if (!isCandlesMatchingGranularity(candles, timeframeSec)) {
              candles = aggregateCandlesToTimeframe(candles, timeframeSec);
            }
            candles = deduplicateCollidingBarsClient(candles, timeframeSec);
          }

          mergedCandles =
            baseExisting && baseExisting.length > 0
              ? mergeCandleArrays(baseExisting, candles, timeframeSec)
              : candles;
        }
      }
    } finally {
      if (timeoutId !== null) clearTimeout(timeoutId);
    }
  } catch {
    // Fallback gracefully to existing cached bars if network fetch failed
  }

  if (mergedCandles.length > 0) {
    setWorkerCandleCache(key, mergedCandles);
  }
  return mergedCandles;
}

async function handleFetchAndScan(payload: FetchAndScanPayload): Promise<{
  signals: AutoSignalItem[];
  candles: Candle[];
  blockedIds: string[];
}> {
  const {
    symbol,
    timeframeSec,
    timeframeLabel,
    fetchUrl,
    existingCached,
    lowerTfKey,
    lowerTfCandles,
    htfTfKeys,
    htfCandlesByTf,
    rrRatio,
    slTpConfig,
    indicatorConfig,
    slPips,
    tpPips,
    nowSec,
    livePrice,
    botExecutionRules,
    economicEvents,
    existingSignalIds,
    protectedSignalIds,
    blockedSignalIds,
    liveGuard,
  } = payload;

  const key = `${symbol.id}_${timeframeSec}`;
  const mergedCandles = await fetchAndMergeCandlesInWorker({
    key,
    timeframeSec,
    fetchUrl,
    existingCached,
  });

  if (lowerTfKey && lowerTfCandles && lowerTfCandles.length > 0) {
    setWorkerCandleCache(lowerTfKey, lowerTfCandles);
  }
  const resolvedLtf =
    lowerTfCandles && lowerTfCandles.length > 0
      ? lowerTfCandles
      : lowerTfKey
        ? workerCandleCache.get(lowerTfKey)
        : undefined;
  const resolvedHtf = resolveWorkerHtfCandles(htfCandlesByTf, htfTfKeys);
  const blockedIdsOut: string[] = [];

  const signals =
    mergedCandles.length >= 36
      ? scanTimeframeSignalsCausal({
          symbol,
          timeframeSec,
          timeframeLabel,
          tfCandles: mergedCandles,
          lowerTfCandles: resolvedLtf,
          htfCandlesByTf: resolvedHtf,
          rrRatio,
          slTpConfig,
          indicatorConfig,
          slPips,
          tpPips,
          nowSec,
          livePrice,
          botExecutionRules,
          economicEvents,
          existingSignalIds,
          protectedSignalIds,
          blockedSignalIds,
          blockedIdsOut,
          liveGuard,
        })
      : [];

  return { signals, candles: mergedCandles, blockedIds: blockedIdsOut };
}

ctx.onmessage = async (event: MessageEvent<SignalWorkerRequest>) => {
  const msg = event.data;
  if (!msg) return;

  try {
    if (msg.type === 'SCAN_TIMEFRAME') {
      const key = `${msg.payload.symbol.id}_${msg.payload.timeframeSec}`;
      if (msg.payload.tfCandles && msg.payload.tfCandles.length > 0) {
        setWorkerCandleCache(key, msg.payload.tfCandles);
      }
      if (msg.payload.lowerTfKey && msg.payload.lowerTfCandles && msg.payload.lowerTfCandles.length > 0) {
        setWorkerCandleCache(msg.payload.lowerTfKey, msg.payload.lowerTfCandles);
      }
      const resolvedLtf =
        msg.payload.lowerTfCandles && msg.payload.lowerTfCandles.length > 0
          ? msg.payload.lowerTfCandles
          : msg.payload.lowerTfKey
            ? workerCandleCache.get(msg.payload.lowerTfKey)
            : undefined;
      const resolvedHtf = resolveWorkerHtfCandles(msg.payload.htfCandlesByTf, msg.payload.htfTfKeys);
      const blockedIdsOut: string[] = [];

      const signals = scanTimeframeSignalsCausal({
        ...msg.payload,
        lowerTfCandles: resolvedLtf,
        htfCandlesByTf: resolvedHtf,
        blockedIdsOut,
      });
      const res: SignalWorkerResponse = {
        type: 'SCAN_RESULT',
        jobId: msg.jobId,
        symbolId: msg.payload.symbol.id,
        timeframeSec: msg.payload.timeframeSec,
        signals,
        blockedIds: blockedIdsOut,
      };
      ctx.postMessage(res);
      return;
    }

    if (msg.type === 'FETCH_AND_SCAN_TIMEFRAME') {
      const { signals, candles, blockedIds } = await handleFetchAndScan(msg.payload);
      const res: SignalWorkerResponse = {
        type: 'FETCH_AND_SCAN_RESULT',
        jobId: msg.jobId,
        symbolId: msg.payload.symbol.id,
        timeframeSec: msg.payload.timeframeSec,
        signals,
        candles,
        blockedIds,
      };
      ctx.postMessage(res);
      return;
    }

    if (msg.type === 'FETCH_CANDLES_ONLY') {
      const key = `${msg.payload.symbolId}_${msg.payload.timeframeSec}`;
      const candles = await fetchAndMergeCandlesInWorker({
        key,
        timeframeSec: msg.payload.timeframeSec,
        fetchUrl: msg.payload.fetchUrl,
        existingCached: msg.payload.existingCached,
      });
      const res: SignalWorkerResponse = {
        type: 'FETCH_CANDLES_RESULT',
        jobId: msg.jobId,
        symbolId: msg.payload.symbolId,
        timeframeSec: msg.payload.timeframeSec,
        candles,
      };
      ctx.postMessage(res);
      return;
    }

    if (msg.type === 'REEVALUATE_SIGNALS_RR') {
      const updated = msg.signals.map((sig) => {
        const key = `${sig.symbolId}_${sig.timeframeSec}`;
        const ltfSec = getPreferredLowerTimeframe(sig.timeframeSec);
        const ltfCacheKey = ltfSec ? `${sig.symbolId}_${ltfSec}` : '';
        const tfCandles = msg.candlesByKey[key] || workerCandleCache.get(key);
        const sigSlTpConfig = msg.indicatorConfig
          ? getStrategySlTpConfig(
              msg.indicatorConfig,
              sig.primaryIndicator,
              msg.slTpConfig ?? null,
              sig.symbolCode
            )
          : msg.slTpConfig ?? null;
        if (!tfCandles || tfCandles.length === 0) {
          return recomputeSignalForRiskReward(
            sig,
            msg.rrRatio ?? 3,
            [],
            undefined,
            msg.livePricesByCode[sig.symbolCode] ?? null,
            msg.nowSec,
            sigSlTpConfig?.slPips ?? msg.slPips ?? null,
            msg.tpPips ?? null,
            sigSlTpConfig,
            { includeClosed: true }
          );
        }
        const ltfCandles =
          msg.lowerCandlesByKey[key] ||
          (ltfCacheKey ? workerCandleCache.get(ltfCacheKey) : undefined);
        return recomputeSignalForRiskReward(
          sig,
          msg.rrRatio ?? 3,
          tfCandles,
          ltfCandles,
          msg.livePricesByCode[sig.symbolCode] ?? null,
          msg.nowSec,
          sigSlTpConfig?.slPips ?? msg.slPips ?? null,
          msg.tpPips ?? null,
          sigSlTpConfig,
          { includeClosed: true }
        );
      });
      const res: SignalWorkerResponse = {
        type: 'REEVALUATE_RESULT',
        jobId: msg.jobId,
        signals: updated,
      };
      ctx.postMessage(res);
    }
  } catch (err: any) {
    const res: SignalWorkerResponse = {
      type: 'ERROR',
      jobId: msg.jobId,
      error: err?.message || 'Signal scanner worker error',
    };
    ctx.postMessage(res);
  }
};
