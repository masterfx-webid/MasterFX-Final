import type {
  Candle,
  SmcCalculatedOutput,
  SmcMtfSettings,
  VpsMarketSource,
  VpsSubsystemHealth,
} from '../../types';
import {
  calculateSmcMtf,
  getRelevantSmcCacheTimeframes,
  parseTimeframeToSeconds,
} from '../../services/smcMtfEngine';
import {
  isChartMtfIndicatorActive,
  resolveIndicatorTimeframes,
} from '../../utils/chartTimeframeUtils';
import { VpsMarketDataEngine } from './vpsMarketDataEngine';
import { buildMarketSeriesKey } from './vpsProtocol';
import type { VpsStorage } from './vpsStorage';

interface CachedIndicatorEntry {
  cacheKey: string;
  output: SmcCalculatedOutput;
  computedAtMs: number;
}

const MAX_INDICATOR_CACHE_ENTRIES = 64;

export class VpsIndicatorEngine {
  private readonly marketData: VpsMarketDataEngine;
  private readonly storage?: VpsStorage;
  private cache = new Map<string, CachedIndicatorEntry>();
  private cacheHits = 0;
  private cacheMisses = 0;
  private lastComputedAtMs: number | null = null;
  private lastError: string | null = null;
  private lastPersistedBarBySeries = new Map<string, { barTime: number; persistedAtMs: number }>();

  constructor(marketData: VpsMarketDataEngine, storage?: VpsStorage) {
    this.marketData = marketData;
    this.storage = storage;
  }

  public getStats(): { cacheHits: number; cacheMisses: number; lruSize: number } {
    return {
      cacheHits: this.cacheHits,
      cacheMisses: this.cacheMisses,
      lruSize: this.cache.size,
    };
  }

  public getHealth(): VpsSubsystemHealth {
    return {
      status: this.lastError ? 'degraded' : 'running',
      lastActivityAtMs: this.lastComputedAtMs,
      detail: this.lastError
        ? `SMC/ICT LRU error: ${this.lastError}`
        : `SMC/ICT LRU: ${this.cache.size} entri (${this.cacheHits} hit / ${this.cacheMisses} miss)`,
    };
  }

  private buildHtfMap(
    source: VpsMarketSource,
    symbolCode: string,
    granularity: number,
    settings: SmcMtfSettings,
    userId?: string
  ): { htfCaches: Record<number, Candle[]>; htfSig: string; missingTfs: number[] } {
    const neededTfs = getRelevantSmcCacheTimeframes(settings, granularity);
    const htfCaches: Record<number, Candle[]> = {};
    const sigParts: string[] = [];
    const missingTfs: number[] = [];

    for (const tfSec of neededTfs) {
      if (tfSec === granularity) continue;
      const series = this.marketData.getSeriesIfLoaded(source, symbolCode, tfSec, userId);
      if (series && series.candles.length >= 10) {
        htfCaches[tfSec] = series.candles;
        const last = series.candles[series.candles.length - 1];
        sigParts.push(`${tfSec}:${series.candles.length}:${last.time}:${last.close}`);
      } else {
        missingTfs.push(tfSec);
      }
    }

    return {
      htfCaches,
      htfSig: sigParts.join(','),
      missingTfs,
    };
  }

  public async computeForSeries(params: {
    source: VpsMarketSource;
    symbolId: string;
    symbolCode: string;
    granularity: number;
    settings: SmcMtfSettings;
    candles: Candle[];
    userId?: string;
    waitForMissingHtf?: boolean;
  }): Promise<{ output: SmcCalculatedOutput; cacheHit: boolean; computedAtMs: number }> {
    const { source, symbolId, symbolCode, granularity, settings, candles, userId, waitForMissingHtf } =
      params;

    if (!candles || candles.length === 0) {
      const empty = calculateSmcMtf([], granularity, settings, symbolId);
      return { output: empty, cacheHit: false, computedAtMs: Date.now() };
    }

    let { htfCaches, htfSig, missingTfs } = this.buildHtfMap(
      source,
      symbolCode,
      granularity,
      settings,
      userId
    );

    if (missingTfs.length > 0) {
      const fetchMissing = Promise.allSettled(
        missingTfs.slice(0, 4).map((tfSec) =>
          this.marketData.ensureSeriesLoaded({
            source,
            symbolCode,
            granularity: tfSec,
            userId,
            limit: tfSec >= 86400 ? 600 : 1200,
          })
        )
      );
      if (waitForMissingHtf) {
        await fetchMissing;
      } else {
        await Promise.race([
          fetchMissing,
          new Promise<void>((resolve) => setTimeout(resolve, 1500)),
        ]);
      }
      const refreshed = this.buildHtfMap(source, symbolCode, granularity, settings, userId);
      htfCaches = refreshed.htfCaches;
      htfSig = refreshed.htfSig;
    }

    const seriesKey = buildMarketSeriesKey(source, symbolCode, granularity, userId);
    const first = candles[0];
    const last = candles[candles.length - 1];
    const settingsHash = JSON.stringify(settings);
    const fullKey = `v2|${seriesKey}|${candles.length}|${first.time}|${last.time}|${last.high}|${last.low}|${last.close}|${htfSig}|${settingsHash}`;

    const requiresCandlePatterns = isChartMtfIndicatorActive(settings, 'candle_patterns', {
      ignoreMasterEnabled: true,
    });
    const requiresDailyBiasAmd = isChartMtfIndicatorActive(settings, 'daily_bias', {
      ignoreMasterEnabled: true,
    });
    const requiresBbma = isChartMtfIndicatorActive(settings, 'bbma', {
      ignoreMasterEnabled: true,
    });
    const requiresMovingAverages = isChartMtfIndicatorActive(settings, 'ma', {
      ignoreMasterEnabled: true,
    });
    const requiresRallySmc = Boolean(settings.showRallySmc);
    const requiresMarketStructure = isChartMtfIndicatorActive(settings, 'market_structure', {
      ignoreMasterEnabled: true,
    });
    const hasComputableBbmaTf =
      requiresBbma &&
      candles.length >= 10 &&
      resolveIndicatorTimeframes(settings, 'bbma').some((tf) => {
        const tfSec = parseTimeframeToSeconds(tf, granularity);
        return tfSec <= granularity || candles.length * Math.max(60, granularity) >= tfSec * 4;
      });
    const isCacheComplete = (output: SmcCalculatedOutput | undefined): boolean =>
      Boolean(output) &&
      (!requiresCandlePatterns || output!.candlePatterns !== undefined) &&
      (!requiresBbma ||
        (Array.isArray(output!.bbmaSignals) &&
          (!hasComputableBbmaTf || output!.bbmaSignals.length > 0))) &&
      (!requiresMovingAverages || output!.movingAverages !== undefined) &&
      (!requiresRallySmc || candles.length < 5 || Boolean(output!.rallySmc)) &&
      (!requiresMarketStructure || candles.length < 10 || Boolean(output!.marketStructure)) &&
      (!requiresDailyBiasAmd ||
        !output!.dailyBiases?.length ||
        output!.dailyBiases.some((d) => d.amdBoxes !== undefined || d.amdPhase !== undefined));

    const cached = this.cache.get(fullKey);
    if (cached && isCacheComplete(cached.output)) {
      // Touch LRU
      this.cache.delete(fullKey);
      this.cache.set(fullKey, cached);
      this.cacheHits += 1;
      return {
        output: cached.output,
        cacheHit: true,
        computedAtMs: cached.computedAtMs,
      };
    }

    const persisted = this.storage?.getPersistedIndicator(fullKey);
    if (persisted && isCacheComplete(persisted.output)) {
      if (this.cache.size >= MAX_INDICATOR_CACHE_ENTRIES) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey) this.cache.delete(oldestKey);
      }
      this.cache.set(fullKey, {
        cacheKey: fullKey,
        output: persisted.output,
        computedAtMs: persisted.computedAtMs,
      });
      this.cacheHits += 1;
      this.lastComputedAtMs = persisted.computedAtMs;
      return {
        output: persisted.output,
        cacheHit: true,
        computedAtMs: persisted.computedAtMs,
      };
    }

    this.cacheMisses += 1;
    try {
      const output = calculateSmcMtf(candles, granularity, settings, symbolId, htfCaches);
      const computedAtMs = Date.now();
      this.lastComputedAtMs = computedAtMs;
      this.lastError = null;

      if (this.cache.size >= MAX_INDICATOR_CACHE_ENTRIES) {
        const oldestKey = this.cache.keys().next().value;
        if (oldestKey) this.cache.delete(oldestKey);
      }
      this.cache.set(fullKey, {
        cacheKey: fullKey,
        output,
        computedAtMs,
      });
      const persistKey = `${seriesKey}::${userId || 'system'}`;
      const prevPersist = this.lastPersistedBarBySeries.get(persistKey);
      if (
        !prevPersist ||
        prevPersist.barTime !== last.time ||
        computedAtMs - prevPersist.persistedAtMs >= 30_000
      ) {
        this.lastPersistedBarBySeries.set(persistKey, {
          barTime: last.time,
          persistedAtMs: computedAtMs,
        });
        this.storage?.savePersistedIndicator(
          fullKey,
          seriesKey,
          userId || 'system',
          output,
          computedAtMs
        );
      }

      return { output, cacheHit: false, computedAtMs };
    } catch (err: any) {
      this.lastError = err?.message || 'Error kalkulasi indikator SMC';
      throw err;
    }
  }
}
