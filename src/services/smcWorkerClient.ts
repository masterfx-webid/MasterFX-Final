import {
  Candle,
  SmcBbmaSeriesItem,
  SmcCalculatedOutput,
  SmcMovingAverageSeriesItem,
  SmcMtfSettings,
  SmcRallyOutput,
} from '../types';
import {
  calculateBbmaOnly,
  calculateCandlePatternsOnly,
  calculateMovingAveragesOnly,
  calculateRallySmcOnly,
  calculateMarketStructureOnly,
  calculateSmcMtf,
  getRelevantSmcCacheTimeframes,
  supplementDailyBiasAmd,
} from './smcMtfEngine';
import { loadCandlesCache } from '../utils/cache';
import { idleScheduler, TaskPriority } from '../utils/idleScheduler';
import type {
  SmcBbmaSeriesDelta,
  SmcMaSeriesDelta,
  SmcRallyMaSeriesDelta,
  SmcSupplementFlags,
  SmcSupplementOutput,
  SmcTailDelta,
  SmcWorkerRequest,
  SmcWorkerResponse,
} from '../workers/smcCalculator.worker';

export interface SmcCalcParams {
  candles: Candle[];
  granularity: number;
  settings: SmcMtfSettings;
  symbolId: string;
}

export interface SmcSupplementParams extends SmcCalcParams {
  flags: SmcSupplementFlags;
  existingContext?: Partial<SmcCalculatedOutput>;
}

type PendingTask =
  | {
      kind: 'full';
      jobId: number;
      params: SmcCalcParams;
      onResult: (output: SmcCalculatedOutput) => void;
    }
  | {
      kind: 'supplement';
      jobId: number;
      params: SmcSupplementParams;
      onResult: (output: SmcSupplementOutput) => void;
    };

class SmcWorkerClient {
  private worker: Worker | null = null;
  private workerDisabled = false;
  private jobCounter = 0;
  private latestIssuedFullJobId = 0;
  private latestIssuedSupplementJobId = 0;
  private activeTask: PendingTask | null = null;
  private queuedFullTask: Extract<PendingTask, { kind: 'full' }> | null = null;
  private queuedSupplementTask: Extract<PendingTask, { kind: 'supplement' }> | null = null;

  // Incremental delta tracking so live ticks don't re-clone 35k-bar arrays over postMessage
  private syncedBaseKey: string | null = null;
  private syncedLen = 0;
  private syncedFirstTime = 0;
  private syncedAnchorIdx = -1;
  private syncedAnchorTime = 0;
  private syncedHtfFingerprints = new Map<string, string>();
  private seriesSyncEpoch = 1;
  private mainBbmaCache = new Map<string, SmcBbmaSeriesItem>();
  private mainMaCache = new Map<string, Array<{ time: number; value: number }>>();
  private mainRallyMaCache = new Map<string, Array<{ time: number; value: number }>>();

  private getWorker(): Worker | null {
    if (this.workerDisabled || typeof Worker === 'undefined') return null;
    if (this.worker) return this.worker;

    try {
      const worker = new Worker(
        new URL('../workers/smcCalculator.worker.ts', import.meta.url),
        { type: 'module' }
      );
      worker.onmessage = (e: MessageEvent<SmcWorkerResponse>) => {
        this.handleWorkerMessage(e.data);
      };
      worker.onerror = () => {
        this.workerDisabled = true;
        this.worker = null;
        this.resetSyncState();
        const fallbackFull = this.queuedFullTask || (this.activeTask?.kind === 'full' ? this.activeTask : null);
        const fallbackSupp =
          this.queuedSupplementTask || (this.activeTask?.kind === 'supplement' ? this.activeTask : null);
        this.activeTask = null;
        this.queuedFullTask = null;
        this.queuedSupplementTask = null;
        if (fallbackFull && fallbackFull.jobId === this.latestIssuedFullJobId) {
          this.runMainThreadFallback(fallbackFull);
        }
        if (fallbackSupp && fallbackSupp.jobId === this.latestIssuedSupplementJobId) {
          this.runMainThreadFallback(fallbackSupp);
        }
      };
      this.worker = worker;
      return worker;
    } catch {
      this.workerDisabled = true;
      return null;
    }
  }

  private resetSyncState() {
    this.syncedBaseKey = null;
    this.syncedLen = 0;
    this.syncedFirstTime = 0;
    this.syncedAnchorIdx = -1;
    this.syncedAnchorTime = 0;
    this.syncedHtfFingerprints.clear();
    this.seriesSyncEpoch++;
    this.mainBbmaCache.clear();
    this.mainMaCache.clear();
    this.mainRallyMaCache.clear();
  }

  private isTaskLatest(task: PendingTask): boolean {
    return task.kind === 'full'
      ? task.jobId === this.latestIssuedFullJobId
      : task.jobId === this.latestIssuedSupplementJobId;
  }

  private applyBbmaDeltas(
    symbolId: string,
    granularity: number,
    target: { bbmaSignals?: SmcBbmaSeriesItem[] },
    bbmaDeltas?: SmcBbmaSeriesDelta[],
    clearIfMissing = true
  ): boolean {
    const prefix = `${symbolId}|${granularity}|`;
    if (!bbmaDeltas) {
      if (clearIfMissing) {
        for (const k of Array.from(this.mainBbmaCache.keys())) {
          if (k.startsWith(prefix)) this.mainBbmaCache.delete(k);
        }
      }
      return true;
    }

    const rebuilt: SmcBbmaSeriesItem[] = new Array(bbmaDeltas.length);
    const activeKeys = new Set<string>();

    for (let i = 0; i < bbmaDeltas.length; i++) {
      const d = bbmaDeltas[i];
      const id = d.mode === 'full' ? d.series.id : d.meta.id;
      const key = `${prefix}${id}`;
      activeKeys.add(key);

      if (d.mode === 'full') {
        this.mainBbmaCache.set(key, d.series);
        rebuilt[i] = d.series;
      } else {
        const cached = this.mainBbmaCache.get(key);
        if (!cached) return false;

        if (d.mode === 'same') {
          const item: SmcBbmaSeriesItem = { ...d.meta, points: cached.points };
          this.mainBbmaCache.set(key, item);
          rebuilt[i] = item;
        } else {
          if (cached.points.length !== d.prevLen || d.tailStart > cached.points.length) {
            return false;
          }
          const merged = cached.points.slice(0, d.tailStart);
          for (let k = 0; k < d.tailPoints.length; k++) {
            merged.push(d.tailPoints[k]);
          }
          const item: SmcBbmaSeriesItem = { ...d.meta, points: merged };
          this.mainBbmaCache.set(key, item);
          rebuilt[i] = item;
        }
      }
    }

    for (const k of Array.from(this.mainBbmaCache.keys())) {
      if (k.startsWith(prefix) && !activeKeys.has(k)) {
        this.mainBbmaCache.delete(k);
      }
    }
    if (this.mainBbmaCache.size > 24) {
      for (const k of Array.from(this.mainBbmaCache.keys())) {
        if (!k.startsWith(prefix)) {
          this.mainBbmaCache.delete(k);
          if (this.mainBbmaCache.size <= 24) break;
        }
      }
    }

    target.bbmaSignals = rebuilt;
    return true;
  }

  private applyPointDelta(
    key: string,
    delta: { mode: 'full'; points: Array<{ time: number; value: number }> } | { mode: 'same' } | { mode: 'tail'; prevLen: number; tailStart: number; tailPoints: Array<{ time: number; value: number }> },
    cache: Map<string, Array<{ time: number; value: number }>>
  ): Array<{ time: number; value: number }> | null {
    if (delta.mode === 'full') {
      cache.set(key, delta.points);
      return delta.points;
    }
    const cached = cache.get(key);
    if (!cached) return null;
    if (delta.mode === 'same') {
      return cached;
    }
    if (cached.length !== delta.prevLen || delta.tailStart > cached.length) {
      return null;
    }
    const merged = cached.slice(0, delta.tailStart);
    for (let k = 0; k < delta.tailPoints.length; k++) {
      merged.push(delta.tailPoints[k]);
    }
    cache.set(key, merged);
    return merged;
  }

  private prunePointCache(
    cache: Map<string, Array<{ time: number; value: number }>>,
    prefix: string,
    activeKeys: Set<string>,
    maxSize: number
  ) {
    for (const k of Array.from(cache.keys())) {
      if (k.startsWith(prefix) && !activeKeys.has(k)) {
        cache.delete(k);
      }
    }
    if (cache.size > maxSize) {
      for (const k of Array.from(cache.keys())) {
        if (!k.startsWith(prefix)) {
          cache.delete(k);
          if (cache.size <= maxSize) break;
        }
      }
    }
  }

  private clearPointCacheByPrefix(
    cache: Map<string, Array<{ time: number; value: number }>>,
    prefix: string
  ) {
    for (const k of Array.from(cache.keys())) {
      if (k.startsWith(prefix)) cache.delete(k);
    }
  }

  private applyMaDeltas(
    symbolId: string,
    granularity: number,
    target: { movingAverages?: SmcMovingAverageSeriesItem[] },
    maDeltas?: SmcMaSeriesDelta[],
    clearIfMissing = true
  ): boolean {
    const prefix = `${symbolId}|${granularity}|ma|`;
    if (!maDeltas) {
      if (clearIfMissing) {
        this.clearPointCacheByPrefix(this.mainMaCache, prefix);
      }
      return true;
    }

    const rebuilt: SmcMovingAverageSeriesItem[] = new Array(maDeltas.length);
    const activeKeys = new Set<string>();

    for (let i = 0; i < maDeltas.length; i++) {
      const d = maDeltas[i];
      const key = `${prefix}${d.meta.id}`;
      activeKeys.add(key);
      const pts = this.applyPointDelta(key, d, this.mainMaCache);
      if (!pts) return false;
      rebuilt[i] = { ...d.meta, points: pts };
    }

    this.prunePointCache(this.mainMaCache, prefix, activeKeys, 48);
    target.movingAverages = rebuilt;
    return true;
  }

  private applyRallyMaDeltas(
    symbolId: string,
    granularity: number,
    target: { rallySmc?: SmcRallyOutput | null },
    rallyMaDeltas?: SmcRallyMaSeriesDelta[],
    clearIfMissing = true
  ): boolean {
    const prefix = `${symbolId}|${granularity}|rally|`;
    if (!rallyMaDeltas) {
      if (clearIfMissing) {
        this.clearPointCacheByPrefix(this.mainRallyMaCache, prefix);
      }
      return true;
    }
    const rally = target.rallySmc;
    if (!rally || !Array.isArray(rally.emaSeries)) {
      return true;
    }

    const bySeriesId = new Map<string, SmcRallyMaSeriesDelta>();
    for (let i = 0; i < rallyMaDeltas.length; i++) {
      bySeriesId.set(rallyMaDeltas[i].seriesId, rallyMaDeltas[i]);
    }

    const activeKeys = new Set<string>();
    const nextEmaSeries = rally.emaSeries.map((es) => {
      const sd = bySeriesId.get(es.id);
      if (!sd) return es;
      const nextMaLines = new Array(sd.lines.length);
      for (let j = 0; j < sd.lines.length; j++) {
        const ld = sd.lines[j];
        const key = `${prefix}${es.id}|${ld.meta.id}`;
        activeKeys.add(key);
        const pts = this.applyPointDelta(key, ld, this.mainRallyMaCache);
        if (!pts) return null;
        nextMaLines[j] = { ...ld.meta, points: pts };
      }
      return {
        ...es,
        maLines: nextMaLines,
        ema1Points: nextMaLines[0]?.points ?? [],
        ema2Points: nextMaLines[1]?.points ?? [],
      };
    });

    if (nextEmaSeries.some((item) => item === null)) {
      return false;
    }

    const resolvedSeries = nextEmaSeries as NonNullable<SmcRallyOutput['emaSeries']>;
    this.prunePointCache(this.mainRallyMaCache, prefix, activeKeys, 48);
    target.rallySmc = {
      ...rally,
      emaSeries: resolvedSeries,
      ema1Points: resolvedSeries[0]?.ema1Points ?? [],
      ema2Points: resolvedSeries[0]?.ema2Points ?? [],
    };
    return true;
  }

  private requeueIfLatest(task: PendingTask) {
    if (!this.isTaskLatest(task)) return;
    if (task.kind === 'full' && !this.queuedFullTask) {
      this.queuedFullTask = task;
    } else if (task.kind === 'supplement' && !this.queuedSupplementTask) {
      this.queuedSupplementTask = task;
    }
  }

  private handleWorkerMessage(msg: SmcWorkerResponse) {
    if (!msg) return;
    const active = this.activeTask;
    this.activeTask = null;

    if (msg.type === 'NEED_FULL_SYNC' && active && active.jobId === msg.jobId) {
      // Cache mismatch or worker eviction: force full resync cleanly
      this.resetSyncState();
      this.requeueIfLatest(active);
      this.flushNext();
      return;
    }

    if (msg.type === 'SMC_RESULT' && active && active.kind === 'full' && active.jobId === msg.jobId) {
      const bbmaOk = this.applyBbmaDeltas(
        msg.symbolId,
        msg.granularity,
        msg.output,
        msg.bbmaDeltas,
        true
      );
      const maOk = bbmaOk
        ? this.applyMaDeltas(msg.symbolId, msg.granularity, msg.output, msg.maDeltas, true)
        : false;
      const rallyOk = maOk
        ? this.applyRallyMaDeltas(
            msg.symbolId,
            msg.granularity,
            msg.output,
            msg.rallyMaDeltas,
            true
          )
        : false;
      if (!bbmaOk || !maOk || !rallyOk) {
        this.resetSyncState();
        this.requeueIfLatest(active);
        this.flushNext();
        return;
      }
      if (this.isTaskLatest(active)) {
        try {
          active.onResult(msg.output);
        } catch {
          // ignore consumer unmount races
        }
      }
    } else if (
      msg.type === 'SUPPLEMENT_RESULT' &&
      active &&
      active.kind === 'supplement' &&
      active.jobId === msg.jobId
    ) {
      const bbmaOk = this.applyBbmaDeltas(
        msg.symbolId,
        msg.granularity,
        msg.output,
        msg.bbmaDeltas,
        Boolean(active.params.flags.wantBbma)
      );
      const maOk = bbmaOk
        ? this.applyMaDeltas(
            msg.symbolId,
            msg.granularity,
            msg.output,
            msg.maDeltas,
            Boolean(active.params.flags.wantMa)
          )
        : false;
      const rallyOk = maOk
        ? this.applyRallyMaDeltas(
            msg.symbolId,
            msg.granularity,
            msg.output,
            msg.rallyMaDeltas,
            Boolean(active.params.flags.wantRallySmc)
          )
        : false;
      if (!bbmaOk || !maOk || !rallyOk) {
        this.resetSyncState();
        this.requeueIfLatest(active);
        this.flushNext();
        return;
      }
      if (this.isTaskLatest(active)) {
        try {
          active.onResult(msg.output);
        } catch {
          // ignore consumer unmount races
        }
      }
    } else if (msg.type === 'SMC_ERROR' && active && active.jobId === msg.jobId) {
      if (this.isTaskLatest(active)) {
        this.runMainThreadFallback(active);
      }
    }

    this.flushNext();
  }

  private buildHtfCachesDelta(
    symbolId: string,
    granularity: number,
    settings: SmcMtfSettings
  ): Record<number, Candle[]> | undefined {
    const neededTfs = getRelevantSmcCacheTimeframes(settings, granularity);
    const delta: Record<number, Candle[]> = {};
    let hasChanges = false;

    for (let i = 0; i < neededTfs.length; i++) {
      const tfSec = neededTfs[i];
      if (tfSec === granularity) continue;
      const arr = loadCandlesCache(symbolId, tfSec);
      const fpKey = `${symbolId}_${tfSec}`;
      if (!arr || arr.length === 0) {
        if (this.syncedHtfFingerprints.has(fpKey)) {
          this.syncedHtfFingerprints.delete(fpKey);
          delta[tfSec] = [];
          hasChanges = true;
        }
        continue;
      }
      const last = arr[arr.length - 1];
      const fp = `${arr.length}:${arr[0].time}:${last.time}:${last.close}`;
      if (this.syncedHtfFingerprints.get(fpKey) !== fp) {
        this.syncedHtfFingerprints.set(fpKey, fp);
        delta[tfSec] = arr;
        hasChanges = true;
      }
    }

    return hasChanges ? delta : undefined;
  }

  private buildBasePayload(
    symbolId: string,
    granularity: number,
    candles: Candle[]
  ): { candles?: Candle[]; candleTailDelta?: SmcTailDelta } {
    const baseKey = `${symbolId}_${granularity}`;
    const len = candles.length;
    const tailOverlap = 3;

    if (
      this.syncedBaseKey === baseKey &&
      this.syncedLen >= 50 &&
      len >= this.syncedLen &&
      len - this.syncedLen <= 3 &&
      candles[0]?.time === this.syncedFirstTime &&
      this.syncedAnchorIdx >= 0 &&
      this.syncedAnchorIdx < len &&
      candles[this.syncedAnchorIdx]?.time === this.syncedAnchorTime
    ) {
      const tailStartIdx = Math.max(0, this.syncedLen - tailOverlap);
      const tailBars = candles.slice(tailStartIdx);
      const prevLen = this.syncedLen;

      this.syncedLen = len;
      const nextAnchor = Math.max(0, len - 5);
      this.syncedAnchorIdx = nextAnchor;
      this.syncedAnchorTime = candles[nextAnchor]?.time || 0;

      return {
        candleTailDelta: {
          prevLen,
          tailStartIdx,
          tailBars,
        },
      };
    }

    this.syncedBaseKey = baseKey;
    this.syncedLen = len;
    this.syncedFirstTime = candles[0]?.time || 0;
    const nextAnchor = Math.max(0, len - 5);
    this.syncedAnchorIdx = nextAnchor;
    this.syncedAnchorTime = candles[nextAnchor]?.time || 0;

    return { candles };
  }

  private takeNextQueuedTask(): PendingTask | null {
    if (this.queuedFullTask) {
      const next = this.queuedFullTask;
      this.queuedFullTask = null;
      return next;
    }
    if (this.queuedSupplementTask) {
      const next = this.queuedSupplementTask;
      this.queuedSupplementTask = null;
      return next;
    }
    return null;
  }

  private flushNext() {
    while (!this.activeTask) {
      const next = this.takeNextQueuedTask();
      if (!next) return;
      if (!this.isTaskLatest(next)) continue;

      const worker = this.getWorker();
      if (!worker) {
        this.runMainThreadFallback(next);
        continue;
      }

      this.activeTask = next;
      try {
        const { candles, granularity, settings, symbolId } = next.params;
        const basePayload = this.buildBasePayload(symbolId, granularity, candles);
        const htfCachesDelta = this.buildHtfCachesDelta(symbolId, granularity, settings);

        const req: SmcWorkerRequest =
          next.kind === 'full'
            ? {
                type: 'CALCULATE_SMC',
                jobId: next.jobId,
                syncEpoch: this.seriesSyncEpoch,
                symbolId,
                granularity,
                settings,
                ...basePayload,
                htfCachesDelta,
              }
            : {
                type: 'CALCULATE_SUPPLEMENT',
                jobId: next.jobId,
                syncEpoch: this.seriesSyncEpoch,
                symbolId,
                granularity,
                settings,
                flags: next.params.flags,
                existingContext: next.params.existingContext,
                ...basePayload,
                htfCachesDelta,
              };
        worker.postMessage(req);
      } catch {
        this.activeTask = null;
        this.resetSyncState();
        this.runMainThreadFallback(next);
      }
    }
  }

  private runMainThreadFallback(task: PendingTask) {
    const taskId = task.kind === 'full' ? 'smc_worker_fallback_calc' : 'smc_worker_fallback_supplement';
    idleScheduler.enqueue(
      taskId,
      TaskPriority.HIGH,
      () => {
        if (!this.isTaskLatest(task)) return;
        const { candles, granularity, settings, symbolId } = task.params;
        if (task.kind === 'full') {
          const output = calculateSmcMtf(candles, granularity, settings, symbolId);
          if (this.isTaskLatest(task)) {
            task.onResult(output);
          }
          return;
        }
        const out: SmcSupplementOutput = {};
        if (task.params.flags.wantCandlePatterns) {
          out.candlePatterns = calculateCandlePatternsOnly(
            candles,
            granularity,
            settings,
            symbolId,
            task.params.existingContext
          );
        }
        if (task.params.flags.wantBbma) {
          out.bbmaSignals = calculateBbmaOnly(candles, granularity, settings, symbolId);
        }
        if (task.params.flags.wantMa) {
          out.movingAverages = calculateMovingAveragesOnly(candles, granularity, settings, symbolId);
        }
        if (task.params.flags.wantRallySmc) {
          out.rallySmc = calculateRallySmcOnly(candles, granularity, settings, symbolId);
        }
        if (task.params.flags.wantMarketStructure) {
          out.marketStructure = calculateMarketStructureOnly(
            candles,
            granularity,
            settings,
            symbolId
          );
        }
        if (task.params.flags.wantDailyBiasAmd && task.params.existingContext?.dailyBiases) {
          out.dailyBiases = supplementDailyBiasAmd(
            candles,
            granularity,
            settings,
            task.params.existingContext.dailyBiases,
            symbolId
          );
        }
        if (this.isTaskLatest(task)) {
          task.onResult(out);
        }
      },
      task.kind === 'full' ? 'SMC Fallback Calc' : 'SMC Supplement Fallback'
    );
  }

  /**
   * Schedules a non-blocking SMC/MTF calculation off the main thread.
   * Uses single-slot latest-wins coalescing so rapid ticks, replay playback,
   * or settings slider drags never queue stale work or freeze the UI.
   */
  public requestCalculation(
    params: SmcCalcParams,
    onResult: (output: SmcCalculatedOutput) => void
  ): number {
    const jobId = ++this.jobCounter;
    this.latestIssuedFullJobId = jobId;
    this.queuedFullTask = { kind: 'full', jobId, params, onResult };

    if (!this.activeTask) {
      this.flushNext();
    }
    return jobId;
  }

  /**
   * Schedules partial indicator supplement calculations (BBMA, MA, Rally SMC,
   * Candle Patterns, Daily Bias AMD) off the main thread via Web Worker.
   */
  public requestSupplement(
    params: SmcSupplementParams,
    onResult: (output: SmcSupplementOutput) => void
  ): number {
    const jobId = ++this.jobCounter;
    this.latestIssuedSupplementJobId = jobId;
    this.queuedSupplementTask = { kind: 'supplement', jobId, params, onResult };

    if (!this.activeTask) {
      this.flushNext();
    }
    return jobId;
  }

  public invalidatePending() {
    this.latestIssuedFullJobId = ++this.jobCounter;
    this.queuedFullTask = null;
  }

  public invalidateSupplements() {
    this.latestIssuedSupplementJobId = ++this.jobCounter;
    this.queuedSupplementTask = null;
  }
}

export const smcWorkerClient = new SmcWorkerClient();

