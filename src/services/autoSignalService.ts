import {
  AutoSignalBbmaConfig,
  AutoSignalBotExecutionRules,
  AutoSignalGridConfig,
  AutoSignalIndicatorKey,
  AutoSignalIndicatorSettings,
  AutoSignalItem,
  AutoSignalRiskReward,
  AutoSignalSlTpConfig,
  AutoSignalStats,
  AutoSignalTimeframeProgress,
  Candle,
  DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES,
  DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS,
  DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
  EconomicEvent,
  JournalAccountSession,
  SymbolInfo,
} from '../types';
import {
  ALL_SYMBOLS,
  buildBrokerSymbolInfo,
  findAnySymbol,
  resolveCanonicalSymbolCode,
  TIMEFRAMES,
} from '../constants/symbols';
import {
  aggregateCandlesToTimeframe,
  deduplicateCollidingBarsClient,
  getMedianClosePrice,
  isCandlesMatchingGranularity,
  isPriceRatioOutlier,
  isSignalPriceContaminated,
  isWeekendClosedTimestamp,
  isWeekendMarketBreak,
  loadCandlesCache,
  loadCandlesCacheAsync,
  markCandlesVerifiedClean,
  mergeCandleArrays,
  sanitizeCrossSymbolOutlierCandles,
  saveCandlesCache,
} from '../utils/cache';
import { idleScheduler, waitUntilIdle, yieldToMainThread } from '../utils/idleScheduler';
import { mapGranularityToBiquoteInterval, BiquoteOHLCResponse, biquoteService } from './biquoteService';
import { fetchEconomicEvents, getInitialEconomicEvents } from './economicCalendarService';
import { evaluateInstitutionalEntryGuard } from './institutionalRobotGuard';
import { journalService } from './journalService';
import { marketPriceService } from './marketPriceService';
import { vpsStreamService } from './vpsStreamService';
import {
  applySignalSlTpConfig,
  AUTO_SIGNAL_INDICATOR_KEYS,
  closeSignalByExternalReason,
  collectStrategySymbolIds,
  computeAutoSignalConfigSnapshot,
  computeAutoSignalStats,
  doesStrategyTargetSymbol,
  evaluateSignalLiveTickFast,
  evaluateSignalStatusFromCandles,
  formatSignalTimeframeLabel,
  getDefaultSlTpConfigForSymbols,
  getStrategyBotRules,
  getStrategySlTpConfig,
  getStrategySymbolId,
  isExternalCloseReason,
  isIndicatorActiveOnSymbolAndTimeframe,
  isSignalMatchingUserConfig,
  isStaleUnfilledPendingSignal,
  mergePreservedSignalActivation,
  normalizeCustomPips,
  normalizeIndicatorSettings,
  normalizeSlTpConfig,
  recomputeSignalForRiskReward,
  reconcileOppositeSignalsList,
  reconcileOppositeSignalsWithCandles,
  refreshSignalPipsIfStale,
  scanTimeframeSignalsCausal,
  ScanTimeframeInput,
  trimSignalsBalanced,
} from './autoSignalEngine';
import type {
  FetchAndScanPayload,
  SignalWorkerRequest,
  SignalWorkerResponse,
} from '../workers/signalScanner.worker';

const LS_SIGNALS_KEY = 'masterfx_autosignals_cache_v3';
const LS_SL_TP_PIPS_KEY = 'masterfx_autosignal_sl_tp_pips_v1';
const LS_SL_TP_CONFIG_KEY = 'masterfx_autosignal_sl_tp_config_v7';
const LS_SL_TP_PAIR_SCOPE_KEY = 'masterfx_autosignal_sl_tp_pair_scope_v1';
const LS_INDICATOR_CONFIG_KEY = 'masterfx_autosignal_indicator_config_v7';
const LS_INDICATOR_EDIT_AT_KEY = 'masterfx_autosignal_indicator_edit_at_v1';
const LS_SELECTED_SYMBOLS_KEY = 'masterfx_autosignal_symbols_v1';
const IDB_NAME = 'MasterFxAutoSignalsDB_v3';
const IDB_VERSION = 1;
const IDB_STORE = 'signals_store';

const VALID_SIGNAL_INDICATORS = new Set<string>(['bbma', 'grid']);

function sanitizeSignalIndicators(sig: AutoSignalItem): AutoSignalItem | null {
  const rawIndicators = Array.isArray(sig.indicators) ? (sig.indicators as string[]) : [];
  const filteredIndicators = rawIndicators.filter((ind): ind is AutoSignalIndicatorKey =>
    VALID_SIGNAL_INDICATORS.has(ind)
  );
  if (filteredIndicators.length === 0) {
    return null;
  }
  const hasRemoved = filteredIndicators.length !== rawIndicators.length || !VALID_SIGNAL_INDICATORS.has(sig.primaryIndicator);
  if (!hasRemoved) return sig;

  const filteredZones = Array.isArray(sig.zonesUsed)
    ? sig.zonesUsed.filter((z) => VALID_SIGNAL_INDICATORS.has(z.indicator))
    : [];
  const filteredReasons = Array.isArray(sig.reasons)
    ? sig.reasons.filter(
        (r) => !/(Liquidity Sweep|Oversold|Overbought|OB\/OS|Lonjakan Volume|POC Volume Profile|Pola Candlestick)/i.test(r)
      )
    : [];

  return {
    ...sig,
    primaryIndicator: filteredIndicators[0],
    indicators: filteredIndicators,
    zonesUsed: filteredZones,
    reasons: filteredReasons,
  };
}

export const DEFAULT_SCAN_SYMBOL_CODES = ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'BTCUSD'];

export const ALL_SCAN_TIMEFRAMES = TIMEFRAMES.filter((t) => t.value >= 60).map((t) => ({
  value: t.value,
  label: formatSignalTimeframeLabel(t.value),
  description: t.description,
  category: t.category || 'minutes',
}));

function getPreferredLowerTimeframe(tfSec: number): number | null {
  if (tfSec <= 60) return null;
  if (tfSec <= 1800) return 60; // M3, M5, M15, M30 -> verify with M1
  if (tfSec <= 3600) return 300; // H1 -> verify with M5
  if (tfSec <= 14400) return 900; // H4 -> verify with M15
  if (tfSec <= 86400) return 3600; // D1 -> verify with H1
  return 14400; // W1 -> verify with H4
}

export interface AutoSignalServiceSnapshot {
  signals: AutoSignalItem[];
  rrRatio: AutoSignalRiskReward;
  slTpConfig: AutoSignalSlTpConfig;
  indicatorConfig: AutoSignalIndicatorSettings;
  slPips: number | null;
  tpPips: number | null;
  isScanning: boolean;
  scanningSymbolIds: string[];
  completedScanSymbolIds: string[];
  hasCompletedInitialHydration: boolean;
  scanProgress: Record<string, AutoSignalTimeframeProgress>; // keyed by `${symbolId}_${tfSec}`
  lastScanCompletedAtMs: number | null;
  activeScanSymbolIds: string[];
}

type SnapshotListener = (snapshot: AutoSignalServiceSnapshot) => void;

export type HistoryPeriodMode = 'daily' | 'weekly' | 'custom';

export interface CandleCoverageEntry {
  symbolId: string;
  timeframeSec: number;
  timeframeLabel: string;
  candleCount: number;
  firstCandleSec: number;
  lastCandleSec: number;
  fetchedAtMs: number;
  signalsFound: number;
  status: AutoSignalTimeframeProgress['status'];
}

export interface PeriodCoverageSnapshot {
  isLoading: boolean;
  completedCount: number;
  totalCount: number;
  activeLabel: string;
  entries: CandleCoverageEntry[];
  exhaustedKeys: string[];
  errorKeys: string[];
  targetStartSec: number;
  targetEndSec: number;
}

interface ScanSignature {
  closedTipSec: number;
  candleLen: number;
  slTpConfigKey: string;
  indicatorConfigKey: string;
  mtfTipKey: string;
  scannedAtMs: number;
}

class AutoSignalService {
  private signalsMap: Map<string, AutoSignalItem> = new Map();
  private openSignalsByCode: Map<string, Set<string>> = new Map();
  private sortedSignalsCache: AutoSignalItem[] | null = null;

  private rrRatio: AutoSignalRiskReward = 3;
  private slTpConfig: AutoSignalSlTpConfig = { ...DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG };
  private slTpPairScopeKey = 'XAUUSD';
  private indicatorConfig: AutoSignalIndicatorSettings = normalizeIndicatorSettings(
    DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS
  );
  private cachedSlTpSnapshot: AutoSignalSlTpConfig = { ...DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG };
  private cachedIndicatorSnapshot: AutoSignalIndicatorSettings = normalizeIndicatorSettings(
    DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS
  );
  private cachedActiveScanIdsSnapshot: string[] = [];
  private cachedScanningSymbolIdsSnapshot: string[] = [];
  private cachedCompletedScanSymbolIdsSnapshot: string[] = [];
  private cachedProgressSnapshot: Record<string, AutoSignalTimeframeProgress> = {};
  private progressDirty = true;
  private activeScanSymbolIds: string[] = [];
  private availableSymbolsMap: Map<string, SymbolInfo> = new Map();
  private activeTradingMode: 'backtest' | 'metatrader' = journalService.getTradingMode();
  private primarySymbol: SymbolInfo | null = null;
  private isScanning = false;
  private activeSymbolScanCounts: Map<string, number> = new Map();
  private watchlistScanActiveCount = 0;
  private completedScanSymbolIds: Set<string> = new Set();
  private hasReceivedVpsSignalsSnapshot = false;
  private scanProgress: Map<string, AutoSignalTimeframeProgress> = new Map();
  private lastScanCompletedAtMs: number | null = null;

  private listeners: Set<SnapshotListener> = new Set();
  private configListeners: Set<() => void> = new Set();
  private lastLocalConfigEditAtMs = 0;
  private lastLocalIndicatorEditAtMs = 0;
  private static readonly MAX_CANDLE_MEM_CACHE = 108;
  private candleMemCache: Map<string, { candles: Candle[]; fetchedAtMs: number }> = new Map();
  private inflightFetches: Map<string, Promise<Candle[]>> = new Map();
  private lastScanMeta: Map<string, ScanSignature> = new Map();
  private lastSymbolScanMeta: Map<string, { ts: number; indKey: string; slTpKey: string }> = new Map();

  private worker: Worker | null = null;
  private workerDisabled = false;
  private static readonly MAX_WORKER_SIG_CACHE = 144;
  private workerCandleSignatures: Map<string, string> = new Map();
  private pendingWorkerJobs: Map<
    string,
    { resolve: (res: SignalWorkerResponse) => void; reject: (err: Error) => void }
  > = new Map();
  private jobCounter = 0;

  private idbPromise: Promise<IDBDatabase | null> | null = null;
  private backgroundTimer: number | null = null;
  private persistTimer: number | null = null;
  private lastSignalsLsWriteAtMs = 0;
  private pendingMarkAllDirty = false;
  private notifyRafId: number | null = null;
  private notifyThrottleTimer: number | null = null;
  private isHydrated = false;
  private scanQueueRunId = 0;
  private watchlistRunId = 0;
  private activeWatchlistSize = 1;
  private rrChangeVersion = 0;
  private dirtySignalIds: Set<string> = new Set();
  private deletedSignalIds: Set<string> = new Set();
  private watchlistCursor = 0;
  private isUserInteracting = false;
  private userInteractionTimer: number | null = null;
  private pendingTickPrices: Map<string, { mid: number; bid?: number; ask?: number }> = new Map();
  private liveTickFlushTimer: number | null = null;
  private vpsAuthorityActive = false;
  private vpsBrokerAuthorityActive = false;
  private vpsStrategySynced = false;
  private hasReceivedVpsPostScanUpdate = false;
  private lastVpsSignalsAppliedAtMs = 0;
  private lastVpsScanAtMs = 0;
  private vpsSignalSyncHandler: ((force: boolean) => Promise<void>) | null = null;
  private vpsManualScanResetTimer: number | null = null;
  private blockedLiveSignalIds: Set<string> = new Set();
  private lastCalendarRefreshAtMs = 0;
  private calendarRefreshInFlight: Promise<EconomicEvent[]> | null = null;
  private protectedSignalIdsProvider: (() => Set<string>) | null = null;
  private vpsLiveGuardSessionProvider: (() => JournalAccountSession | null) | null = null;

  private hostPaused = false;

  constructor() {
    this.loadPreferencesSync();
    this.syncCachedSnapshotRefs();
    this.loadSignalsSyncFallback();
    this.setupInteractionPauseListeners();
    if (typeof window !== 'undefined') {
      const kickHydrate = () => {
        this.hydrateFromIndexedDb().catch(() => {});
      };
      setTimeout(() => {
        if ('requestIdleCallback' in window) {
          (window as any).requestIdleCallback(kickHydrate, { timeout: 1500 });
        } else {
          kickHydrate();
        }
      }, 350);
    }
    this.attachLivePriceListeners();
  }

  private syncCachedSnapshotRefs() {
    this.cachedSlTpSnapshot = { ...this.slTpConfig };
    this.cachedIndicatorSnapshot = normalizeIndicatorSettings(this.indicatorConfig);
    this.cachedActiveScanIdsSnapshot = [...this.activeScanSymbolIds];
  }

  private setScanProgressEntry(key: string, entry: AutoSignalTimeframeProgress) {
    this.scanProgress.set(key, entry);
    this.progressDirty = true;
  }

  private getCandleBounds(candles: Candle[] | undefined): {
    firstCandleSec?: number;
    lastCandleSec?: number;
  } {
    if (!candles || candles.length === 0) return {};
    const first = candles[0]?.time;
    const last = candles[candles.length - 1]?.time;
    return {
      firstCandleSec: Number.isFinite(first) && first > 0 ? first : undefined,
      lastCandleSec: Number.isFinite(last) && last > 0 ? last : undefined,
    };
  }

  private getCandleMemEntry(key: string): { candles: Candle[]; fetchedAtMs: number } | undefined {
    const existing = this.candleMemCache.get(key);
    if (!existing) return undefined;
    // Touch LRU order on read
    this.candleMemCache.delete(key);
    this.candleMemCache.set(key, existing);
    return existing;
  }

  private setCandleMemEntry(key: string, candles: Candle[], fetchedAtMs = Date.now()) {
    if (this.candleMemCache.has(key)) {
      this.candleMemCache.delete(key);
    } else {
      while (this.candleMemCache.size >= AutoSignalService.MAX_CANDLE_MEM_CACHE) {
        const oldestKey = this.candleMemCache.keys().next().value;
        if (!oldestKey) break;
        this.candleMemCache.delete(oldestKey);
      }
    }
    this.candleMemCache.set(key, { candles, fetchedAtMs });
  }

  private setupInteractionPauseListeners() {
    if (typeof window === 'undefined') return;
    const onInteract = () => {
      this.isUserInteracting = true;
      if (this.userInteractionTimer !== null) {
        clearTimeout(this.userInteractionTimer);
      }
      this.userInteractionTimer = window.setTimeout(() => {
        this.isUserInteracting = false;
        this.userInteractionTimer = null;
      }, 220);
    };
    window.addEventListener('pointerdown', onInteract, { passive: true });
    window.addEventListener('wheel', onInteract, { passive: true });
    window.addEventListener('touchmove', onInteract, { passive: true });
  }

  private async waitForCalmMainThread(): Promise<void> {
    if (typeof window === 'undefined') return;
    let attempts = 0;
    while ((this.isUserInteracting || idleScheduler.getIsInteracting()) && attempts < 15) {
      attempts++;
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    await waitUntilIdle();
  }

  private upsertSignal(sig: AutoSignalItem, markDirty = true) {
    this.signalsMap.set(sig.id, sig);
    const code = sig.symbolCode.toUpperCase();
    let openSet = this.openSignalsByCode.get(code);
    if (!sig.isClosed) {
      if (!openSet) {
        openSet = new Set();
        this.openSignalsByCode.set(code, openSet);
      }
      openSet.add(sig.id);
    } else if (openSet) {
      openSet.delete(sig.id);
    }
    this.sortedSignalsCache = null;
    if (markDirty) {
      this.dirtySignalIds.add(sig.id);
    }
  }

  private removeSignalById(id: string): boolean {
    const existing = this.signalsMap.get(id);
    if (!existing) return false;
    this.signalsMap.delete(id);
    const openSet = this.openSignalsByCode.get(existing.symbolCode.toUpperCase());
    if (openSet) openSet.delete(id);
    this.dirtySignalIds.delete(id);
    this.deletedSignalIds.add(id);
    this.sortedSignalsCache = null;
    return true;
  }

  private rebuildOpenSignalsIndex() {
    this.openSignalsByCode.clear();
    this.signalsMap.forEach((sig) => {
      if (!sig.isClosed) {
        const code = sig.symbolCode.toUpperCase();
        let set = this.openSignalsByCode.get(code);
        if (!set) {
          set = new Set();
          this.openSignalsByCode.set(code, set);
        }
        set.add(sig.id);
      }
    });
  }

  private reconcileOpenOppositeSignals(symbolId?: string, tfSec?: number): boolean {
    const scopeList: AutoSignalItem[] = [];
    this.signalsMap.forEach((sig) => {
      if (symbolId !== undefined && sig.symbolId !== symbolId) return;
      if (tfSec !== undefined && sig.timeframeSec !== tfSec) return;
      if (this.hasReceivedVpsSignalsSnapshot && this.isVpsAuthoritativeForSymbol(sig.symbolId)) {
        return;
      }
      scopeList.push(sig);
    });
    if (scopeList.length <= 1) return false;
    const { changed } = reconcileOppositeSignalsList(scopeList, {
      indicatorConfig: this.getIndicatorConfig(),
    });
    if (changed.length === 0) return false;
    for (const closedSig of changed) {
      this.upsertSignal(closedSig, true);
    }
    return true;
  }

  private doesSignalNeedRecompute(
    rawSig: AutoSignalItem,
    indCfg: AutoSignalIndicatorSettings = this.indicatorConfig
  ): boolean {
    const c = getStrategySlTpConfig(
      indCfg,
      rawSig.primaryIndicator,
      this.slTpConfig,
      rawSig.symbolCode
    );
    const snapSlTp = rawSig.configSnapshot?.slTpConfig;
    const pctMismatch =
      c.beEnabled &&
      c.beTriggerMode === 'tp_pct' &&
      snapSlTp &&
      (snapSlTp.beTriggerPct ?? 20) !== (c.beTriggerPct ?? 20);
    const pipsMismatch =
      c.beEnabled &&
      c.beTriggerMode === 'pips' &&
      snapSlTp &&
      (snapSlTp.beTriggerPips ?? null) !== (c.beTriggerPips ?? null);
    return (
      rawSig.rrRatio !== 3 ||
      (rawSig.slEnabled ?? true) !== c.slEnabled ||
      (rawSig.tp1Enabled ?? true) !== c.tp1Enabled ||
      (rawSig.tp2Enabled ?? true) !== c.tp2Enabled ||
      (rawSig.tp3Enabled ?? true) !== c.tp3Enabled ||
      (rawSig.customSlPips ?? null) !== c.slPips ||
      (rawSig.customTp1Pips ?? null) !== c.tp1Pips ||
      (rawSig.customTp2Pips ?? null) !== c.tp2Pips ||
      (rawSig.customTp3Pips ?? null) !== c.tp3Pips ||
      (rawSig.beEnabled ?? false) !== c.beEnabled ||
      (c.beEnabled &&
        ((rawSig.beTriggerMode ?? 'auto') !== c.beTriggerMode ||
          (rawSig.beOffsetPips ?? 0) !== (c.beOffsetPips ?? 0) ||
          Boolean(pctMismatch) ||
          Boolean(pipsMismatch) ||
          !(typeof rawSig.beTriggerPrice === 'number' && rawSig.beTriggerPrice > 0)))
    );
  }

  private getSlTpConfigKey(cfg: AutoSignalSlTpConfig = this.slTpConfig): string {
    return `${cfg.slEnabled ? 1 : 0}:${cfg.slPips ?? 'auto'}|${cfg.tp1Enabled ? 1 : 0}:${cfg.tp1Pips ?? 'auto'}|${cfg.tp2Enabled ? 1 : 0}:${cfg.tp2Pips ?? 'auto'}|${cfg.tp3Enabled ? 1 : 0}:${cfg.tp3Pips ?? 'auto'}|be:${cfg.beEnabled ? 1 : 0}:${cfg.beTriggerMode}:${cfg.beTriggerPct ?? (DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.beTriggerPct ?? 20)}:${cfg.beTriggerPips ?? 'auto'}:${cfg.beOffsetPips ?? 0}`;
  }

  private getStrategyDetectionPart(
    key: AutoSignalIndicatorKey,
    cfg: AutoSignalIndicatorSettings
  ): string {
    const fmtTfs = (tfs?: number[]) =>
      Array.isArray(tfs) && tfs.length > 0 ? [...new Set(tfs)].sort((a, b) => a - b).join(',') : 'all';
    const symPart = getStrategySymbolId(cfg, key);
    const botRules = getStrategyBotRules(cfg, key);
    const rulesPart = `br:${botRules.newsFilterEnabled ? 1 : 0}:${botRules.newsImpactScope}:${botRules.newsBeforeMinutes}:${botRules.newsAfterMinutes}:${botRules.hmrFilterEnabled ? 1 : 0}:${botRules.hmrGuardMode}:${botRules.spreadFilterEnabled ? 1 : 0}:${botRules.maxSpreadPips ?? 'auto'}:bt:${botRules.basketTpEnabled ? 1 : 0}:${botRules.basketTpMode}:${botRules.basketTpTarget ?? 'auto'}`;
    let corePart = '';
    switch (key) {
      case 'bbma': {
        const bbma = cfg.bbma;
        corePart = `bbma:${symPart}:${bbma.enabled ? 1 : 0}:${fmtTfs(bbma.signalTimeframes)}:${bbma.bbmaBbPeriod}:${bbma.bbmaBbDeviation}:${bbma.bbmaMaFastPeriod}:${bbma.bbmaMaSlowPeriod}:${bbma.bbmaEmaTrendPeriod}:${bbma.bbmaShowExtreme ? 1 : 0}:${bbma.bbmaShowMhv ? 1 : 0}:${bbma.bbmaShowCsak ? 1 : 0}:${bbma.bbmaShowMomentum ? 1 : 0}:${bbma.bbmaShowReentry ? 1 : 0}:${bbma.bbmaZeroLossOnly ? 1 : 0}:${(bbma.bbmaRequireMtf ?? true) ? 1 : 0}`;
        break;
      }
      case 'grid': {
        const g = cfg.grid;
        corePart = `grid:${symPart}:${g.enabled ? 1 : 0}:${fmtTfs(g.signalTimeframes)}:${g.gridSpacing}:${g.gridDirection}:${g.gridRangeMode}:${g.gridCount}:${g.gridLookbackBars}:${g.gridRangeAtrMult}:${g.gridManualUpper ?? 'auto'}:${g.gridManualLower ?? 'auto'}:${g.gridStopBelowLower ? 1 : 0}:${g.gridStopAboveUpper ? 1 : 0}:${g.gridTrailEnabled ? 1 : 0}:${g.gridAutoFlipEnabled ? 1 : 0}:${g.gridFeePct}:${g.gridMinProfitPct}:${g.gridCooldownBars}`;
        break;
      }
    }
    return `${corePart}:${rulesPart}`;
  }

  private getIndicatorConfigKey(cfg: AutoSignalIndicatorSettings = this.indicatorConfig): string {
    return [
      `bbma_grid_v23`,
      ...AUTO_SIGNAL_INDICATOR_KEYS.map((k) => this.getStrategyDetectionPart(k, cfg)),
    ].join('|');
  }

  private getSymbolDetectionConfigKey(
    symbolId: string,
    symbolCode: string,
    cfg: AutoSignalIndicatorSettings = this.indicatorConfig
  ): string {
    const parts: string[] = ['bbma_grid_sym_v21'];
    for (const k of AUTO_SIGNAL_INDICATOR_KEYS) {
      if (
        cfg[k]?.enabled &&
        doesStrategyTargetSymbol(getStrategySymbolId(cfg, k), symbolId, symbolCode)
      ) {
        parts.push(this.getStrategyDetectionPart(k, cfg));
      } else {
        parts.push(`${k}:off`);
      }
    }
    return parts.join('|');
  }

  private getSymbolSlTpKey(
    symbolId: string,
    symbolCode: string,
    cfg: AutoSignalIndicatorSettings = this.indicatorConfig,
    fallbackSlTp: AutoSignalSlTpConfig = this.slTpConfig
  ): string {
    const parts: string[] = [];
    for (const k of AUTO_SIGNAL_INDICATOR_KEYS) {
      if (
        cfg[k]?.enabled &&
        doesStrategyTargetSymbol(getStrategySymbolId(cfg, k), symbolId, symbolCode)
      ) {
        parts.push(
          `${k}:${this.getSlTpConfigKey(getStrategySlTpConfig(cfg, k, fallbackSlTp, symbolCode))}`
        );
      }
    }
    return parts.length > 0 ? parts.join('||') : this.getSlTpConfigKey(fallbackSlTp);
  }


  private getCandleArraySignature(candles: Candle[] | undefined): string {
    if (!candles || candles.length === 0) return '0_0';
    return `${candles.length}_${candles[candles.length - 1].time}`;
  }

  private recordWorkerCandleSignature(cacheKey: string, sig: string) {
    if (this.workerCandleSignatures.has(cacheKey)) {
      this.workerCandleSignatures.delete(cacheKey);
    } else if (this.workerCandleSignatures.size >= AutoSignalService.MAX_WORKER_SIG_CACHE) {
      const oldestKey = this.workerCandleSignatures.keys().next().value;
      if (oldestKey) this.workerCandleSignatures.delete(oldestKey);
    }
    this.workerCandleSignatures.set(cacheKey, sig);
  }

  private buildWorkerMtfPayload(
    symbolId: string,
    excludeTfSec: number,
    requiredMtfSecs: number[],
    ltfKey?: string
  ): {
    lowerTfCandles: Candle[] | undefined;
    htfTfKeys: Record<number, string> | undefined;
    htfCandlesByTf: Record<number, Candle[]> | undefined;
    pendingSignatures: Array<[string, string]>;
  } {
    const pendingSignatures: Array<[string, string]> = [];

    let lowerTfCandles: Candle[] | undefined;
    if (ltfKey) {
      const ltfArr = this.candleMemCache.get(ltfKey)?.candles;
      if (ltfArr && ltfArr.length > 0) {
        const sig = this.getCandleArraySignature(ltfArr);
        if (this.workerCandleSignatures.get(ltfKey) !== sig) {
          lowerTfCandles = ltfArr;
          pendingSignatures.push([ltfKey, sig]);
        }
      }
    }

    const htfTfKeys: Record<number, string> = {};
    const htfCandlesByTf: Record<number, Candle[]> = {};
    let hasHtfKeys = false;
    let hasHtfArrays = false;

    for (const mtfSec of requiredMtfSecs) {
      if (mtfSec === excludeTfSec) continue;
      const cacheKey = `${symbolId}_${mtfSec}`;
      const arr = this.candleMemCache.get(cacheKey)?.candles;
      if (!arr || arr.length === 0) continue;

      htfTfKeys[mtfSec] = cacheKey;
      hasHtfKeys = true;

      const sig = this.getCandleArraySignature(arr);
      if (this.workerCandleSignatures.get(cacheKey) !== sig) {
        htfCandlesByTf[mtfSec] = arr;
        hasHtfArrays = true;
        pendingSignatures.push([cacheKey, sig]);
      }
    }

    return {
      lowerTfCandles,
      htfTfKeys: hasHtfKeys ? htfTfKeys : undefined,
      htfCandlesByTf: hasHtfArrays ? htfCandlesByTf : undefined,
      pendingSignatures,
    };
  }

  private buildMtfTipKey(
    symbolId: string,
    excludeTfSec: number,
    requiredMtfSecs: number[],
    nowSec: number
  ): string {
    const parts: string[] = [];
    for (const mtfSec of requiredMtfSecs) {
      if (mtfSec === excludeTfSec) continue;
      const cacheKey = `${symbolId}_${mtfSec}`;
      const arr = this.candleMemCache.get(cacheKey)?.candles;
      if (!arr || arr.length === 0) {
        parts.push(`${mtfSec}:0`);
      } else {
        const closedTip = this.getClosedTipTimestamp(arr, mtfSec, nowSec);
        parts.push(`${mtfSec}:${arr.length}:${closedTip}`);
      }
    }
    return parts.join(',');
  }

  private replaceSignalsForSymbolTimeframe(
    symbolId: string,
    tfSec: number,
    nextSignals: AutoSignalItem[],
    options?: {
      scannedMinTimeSec?: number;
      indicatorConfig?: AutoSignalIndicatorSettings;
      isDeactivatedTf?: boolean;
      historyOnlyMerge?: boolean;
    }
  ) {
    const activeIndCfg = options?.indicatorConfig ?? this.getIndicatorConfig();
    const historyOnlyMerge = Boolean(options?.historyOnlyMerge);
    const activeConfigHash = computeAutoSignalConfigSnapshot({
      capturedAtSec: 0,
      timeframeSec: tfSec,
      timeframeLabel: formatSignalTimeframeLabel(tfSec),
      rrRatio: 3,
      indicatorConfig: activeIndCfg,
      slTpConfig: this.slTpConfig,
    }).configHash;
    const scannedMinTimeSec = options?.scannedMinTimeSec;

    const activeLiveAnchor =
      marketPriceService.getVerifiedLiveQuote(symbolId)?.price ??
      (nextSignals[0]?.symbolCode
        ? marketPriceService.getVerifiedLiveQuote(nextSignals[0].symbolCode)?.price
        : null) ??
      null;
    const validNextPrices = nextSignals
      .map((s) => s?.entryPrice)
      .filter((p): p is number => typeof p === 'number' && Number.isFinite(p) && p > 0)
      .sort((a, b) => a - b);
    const nextAnchor =
      activeLiveAnchor && activeLiveAnchor > 0
        ? activeLiveAnchor
        : validNextPrices.length > 0
          ? validNextPrices[Math.floor(validNextPrices.length / 2)]
          : null;
    const cleanNextSignals = nextAnchor
      ? nextSignals.filter((s) => !isSignalPriceContaminated(s.entryPrice, nextAnchor, 2.5))
      : nextSignals;
    const nextIds = new Set(cleanNextSignals.map((s) => s.id));
    const toRemove: string[] = [];
    this.signalsMap.forEach((sig, id) => {
      if (sig.symbolId !== symbolId || sig.timeframeSec !== tfSec || nextIds.has(id)) {
        return;
      }
      if (nextAnchor && isSignalPriceContaminated(sig.entryPrice, nextAnchor, 2.5)) {
        toRemove.push(id);
        return;
      }
      // When enriching history alongside an authoritative VPS feed, never touch open/live VPS signals
      if (historyOnlyMerge && !sig.isClosed) {
        return;
      }
      const isStaleOpen = !sig.isClosed;
      const isDeactivated = Boolean(options?.isDeactivatedTf);
      const isMismatchedClosedConfig =
        sig.isClosed &&
        !isSignalMatchingUserConfig(sig, undefined, activeIndCfg, { checkClosedConfig: true });
      const isReplacedInScannedWindow =
        sig.isClosed &&
        !isExternalCloseReason(sig.closedReason) &&
        scannedMinTimeSec !== undefined &&
        sig.createdAtSec >= scannedMinTimeSec;

      if (isStaleOpen || isDeactivated || isMismatchedClosedConfig || isReplacedInScannedWindow) {
        toRemove.push(id);
      }
    });
    for (const id of toRemove) {
      this.removeSignalById(id);
    }
    for (const rawSig of cleanNextSignals) {
      if (historyOnlyMerge && !rawSig.isClosed) {
        continue;
      }
      const existing = this.signalsMap.get(rawSig.id);
      if (historyOnlyMerge && existing && !existing.isClosed) {
        continue;
      }
      const sig = mergePreservedSignalActivation(existing, rawSig);
      if (existing && existing.isClosed && isExternalCloseReason(existing.closedReason)) {
        // Keep robot signals closed by protection filters, opposite signals, or broker closes immutable
        if (!sig.isClosed || !isExternalCloseReason(sig.closedReason)) {
          continue;
        }
      }
      if (existing && existing.isClosed && !sig.isClosed) {
        const incomingHash = sig.configSnapshot?.configHash ?? activeConfigHash;
        const sameSlTpAndConfig =
          (!existing.configSnapshot?.configHash || existing.configSnapshot.configHash === incomingHash) &&
          existing.slPrice === sig.slPrice &&
          existing.tp1Price === sig.tp1Price &&
          existing.tp2Price === sig.tp2Price &&
          existing.tp3Price === sig.tp3Price &&
          (existing.slEnabled ?? true) === (sig.slEnabled ?? true) &&
          (existing.tp1Enabled ?? true) === (sig.tp1Enabled ?? true) &&
          (existing.tp2Enabled ?? true) === (sig.tp2Enabled ?? true) &&
          (existing.tp3Enabled ?? true) === (sig.tp3Enabled ?? true) &&
          (existing.beEnabled ?? false) === (sig.beEnabled ?? false) &&
          (existing.beTriggerPrice ?? 0) === (sig.beTriggerPrice ?? 0) &&
          (existing.beLockPrice ?? 0) === (sig.beLockPrice ?? 0);
        if (sameSlTpAndConfig) {
          continue;
        }
      }
      if (existing && !this.hasSignalChanged(existing, sig)) {
        continue;
      }
      this.upsertSignal(sig, true);
    }
    if (!historyOnlyMerge) {
      this.reconcileOpenOppositeSignals(symbolId);
    }
  }

  private hasSignalChanged(prev: AutoSignalItem, next: AutoSignalItem): boolean {
    return (
      prev.status !== next.status ||
      prev.isClosed !== next.isClosed ||
      prev.closedAtSec !== next.closedAtSec ||
      prev.closedReason !== next.closedReason ||
      prev.closedBySignalId !== next.closedBySignalId ||
      Boolean(prev.slHitAfterTp) !== Boolean(next.slHitAfterTp) ||
      prev.slPrice !== next.slPrice ||
      prev.tp1Price !== next.tp1Price ||
      prev.tp2Price !== next.tp2Price ||
      prev.tp3Price !== next.tp3Price ||
      (prev.slEnabled ?? true) !== (next.slEnabled ?? true) ||
      (prev.tp1Enabled ?? true) !== (next.tp1Enabled ?? true) ||
      (prev.tp2Enabled ?? true) !== (next.tp2Enabled ?? true) ||
      (prev.tp3Enabled ?? true) !== (next.tp3Enabled ?? true) ||
      (prev.beEnabled ?? false) !== (next.beEnabled ?? false) ||
      (prev.beTriggerPrice ?? 0) !== (next.beTriggerPrice ?? 0) ||
      (prev.beLockPrice ?? 0) !== (next.beLockPrice ?? 0) ||
      Boolean(prev.beTriggered) !== Boolean(next.beTriggered) ||
      prev.beHitAtSec !== next.beHitAtSec ||
      (prev.customSlPips ?? null) !== (next.customSlPips ?? null) ||
      (prev.customTp1Pips ?? null) !== (next.customTp1Pips ?? null) ||
      (prev.customTp2Pips ?? null) !== (next.customTp2Pips ?? null) ||
      (prev.customTp3Pips ?? null) !== (next.customTp3Pips ?? null) ||
      prev.tp1HitAtSec !== next.tp1HitAtSec ||
      prev.tp2HitAtSec !== next.tp2HitAtSec ||
      prev.tp3HitAtSec !== next.tp3HitAtSec ||
      prev.slHitAtSec !== next.slHitAtSec ||
      prev.activatedAtSec !== next.activatedAtSec ||
      prev.configSnapshot?.configHash !== next.configSnapshot?.configHash ||
      prev.resultPips !== next.resultPips ||
      prev.resultR !== next.resultR
    );
  }

  private computeCanonicalScopeKeyFromRefs(
    refs: Array<string | { id?: string; code?: string; brokerSymbol?: string }>
  ): string {
    const codes = new Set<string>();
    for (const item of refs) {
      const raw =
        typeof item === 'string'
          ? item
          : item.brokerSymbol || item.code || item.id || '';
      const clean = resolveCanonicalSymbolCode(raw);
      if (clean) codes.add(clean);
    }
    return codes.size > 0 ? Array.from(codes).sort().join('|') : 'XAUUSD';
  }

  private loadPreferencesSync() {
    this.rrRatio = 3;
    if (typeof window === 'undefined') return;
    try {
      try {
        localStorage.removeItem(LS_SL_TP_PIPS_KEY);
        localStorage.removeItem('masterfx_autosignal_sl_tp_config_v2');
      } catch {
        // ignore
      }

      const savedSyms = localStorage.getItem(LS_SELECTED_SYMBOLS_KEY);
      if (savedSyms) {
        const parsed = JSON.parse(savedSyms);
        if (Array.isArray(parsed) && parsed.length > 0) {
          this.activeScanSymbolIds = Array.from(
            new Set(
              parsed.filter(
                (id): id is string =>
                  typeof id === 'string' &&
                  (ALL_SYMBOLS.some((s) => s.id === id) || id.startsWith('bq_broker_'))
              )
            )
          );
        }
      }
      if (this.activeScanSymbolIds.length === 0) {
        const defaultCode = DEFAULT_SCAN_SYMBOL_CODES[0] || 'XAUUSD';
        const defaultSym = ALL_SYMBOLS.find((s) => s.code.toUpperCase() === defaultCode);
        this.activeScanSymbolIds = [defaultSym ? defaultSym.id : `bq_${defaultCode}`];
      }

      let initSymbolRefs: string[] = [];
      try {
        const viewRaw = localStorage.getItem('mfx_signal_view_settings_v2');
        if (viewRaw) {
          const parsedView = JSON.parse(viewRaw) as { symbolFilters?: unknown };
          if (Array.isArray(parsedView?.symbolFilters)) {
            initSymbolRefs = parsedView.symbolFilters.filter(
              (id): id is string => typeof id === 'string' && id.trim().length > 0
            );
          }
        }
      } catch {
        // ignore
      }
      if (initSymbolRefs.length === 0) {
        try {
          const lastSymRaw = localStorage.getItem('masterfx_last_symbol_v1');
          if (lastSymRaw) {
            const parsedLast = JSON.parse(lastSymRaw) as {
              id?: string;
              code?: string;
              brokerSymbol?: string;
            };
            const ref = parsedLast?.brokerSymbol || parsedLast?.code || parsedLast?.id;
            if (ref) initSymbolRefs = [ref];
          }
        } catch {
          // ignore
        }
      }
      if (initSymbolRefs.length === 0) {
        initSymbolRefs = [...this.activeScanSymbolIds];
      }

      const initScopeKey = this.computeCanonicalScopeKeyFromRefs(initSymbolRefs);
      const initDefaults = getDefaultSlTpConfigForSymbols(initSymbolRefs);
      const savedPairScope = localStorage.getItem(LS_SL_TP_PAIR_SCOPE_KEY);

      const isUntouchedOldSlTpDefault = (raw: Partial<AutoSignalSlTpConfig> | null | undefined): boolean => {
        if (!raw || typeof raw !== 'object') return true;
        return (
          raw.slEnabled !== false &&
          (raw.slPips === undefined || raw.slPips === null) &&
          raw.tp1Enabled !== false &&
          (raw.tp1Pips === undefined || raw.tp1Pips === null) &&
          !raw.tp2Enabled &&
          (raw.tp2Pips === undefined || raw.tp2Pips === null) &&
          !raw.tp3Enabled &&
          (raw.tp3Pips === undefined || raw.tp3Pips === null) &&
          raw.beEnabled !== true &&
          (!raw.beTriggerMode || raw.beTriggerMode === 'tp_pct') &&
          (raw.beTriggerPct === undefined || raw.beTriggerPct === null || raw.beTriggerPct === 20) &&
          (raw.beTriggerPips === undefined || raw.beTriggerPips === null) &&
          (raw.beOffsetPips === undefined || raw.beOffsetPips === null || raw.beOffsetPips === 20)
        );
      };

      const savedConfig = localStorage.getItem(LS_SL_TP_CONFIG_KEY);
      let baseConfig: AutoSignalSlTpConfig;
      if (savedConfig) {
        const parsed = JSON.parse(savedConfig) as Partial<AutoSignalSlTpConfig>;
        baseConfig = normalizeSlTpConfig(parsed);
      } else {
        const legacySlTpV6 = localStorage.getItem('masterfx_autosignal_sl_tp_config_v6');
        const legacySlTpV5 = localStorage.getItem('masterfx_autosignal_sl_tp_config_v5');
        const legacySlTpV4 = localStorage.getItem('masterfx_autosignal_sl_tp_config_v4');
        const legacySlTpV3 = localStorage.getItem('masterfx_autosignal_sl_tp_config_v3');
        const legacySlTpRaw = legacySlTpV6 || legacySlTpV5 || legacySlTpV4 || legacySlTpV3;
        if (legacySlTpRaw) {
          const parsedLegacySlTp = JSON.parse(legacySlTpRaw) as Partial<AutoSignalSlTpConfig>;
          baseConfig = isUntouchedOldSlTpDefault(parsedLegacySlTp)
            ? { ...initDefaults }
            : normalizeSlTpConfig(parsedLegacySlTp);
          try {
            localStorage.setItem(LS_SL_TP_CONFIG_KEY, JSON.stringify(baseConfig));
            localStorage.removeItem('masterfx_autosignal_sl_tp_config_v6');
            localStorage.removeItem('masterfx_autosignal_sl_tp_config_v5');
            localStorage.removeItem('masterfx_autosignal_sl_tp_config_v4');
            localStorage.removeItem('masterfx_autosignal_sl_tp_config_v3');
          } catch {
            // ignore
          }
        } else {
          baseConfig = initDefaults;
        }
      }

      if (savedPairScope !== initScopeKey) {
        baseConfig = {
          ...baseConfig,
          slEnabled: initDefaults.slEnabled,
          slPips: initDefaults.slPips,
          tp1Enabled: initDefaults.tp1Enabled,
          tp1Pips: initDefaults.tp1Pips,
          tp2Enabled: initDefaults.tp2Enabled,
          tp2Pips: initDefaults.tp2Pips,
          tp3Enabled: initDefaults.tp3Enabled,
          tp3Pips: initDefaults.tp3Pips,
        };
        try {
          localStorage.setItem(LS_SL_TP_CONFIG_KEY, JSON.stringify(baseConfig));
          localStorage.setItem(LS_SL_TP_PAIR_SCOPE_KEY, initScopeKey);
        } catch {
          // ignore
        }
      }

      this.slTpConfig = baseConfig;
      this.slTpPairScopeKey = initScopeKey;

      try {
        localStorage.removeItem('masterfx_autosignal_indicator_config_v1');
        localStorage.removeItem('masterfx_autosignal_indicator_config_v2');
      } catch {
        // ignore
      }
      const legacyIndFallback = {
        symbolId: this.activeScanSymbolIds[0] || 'bq_XAUUSD',
        slTpConfig: this.slTpConfig,
        botRules: this.readLegacyBotRulesFallback(),
      };
      const savedIndConfig = localStorage.getItem(LS_INDICATOR_CONFIG_KEY);
      if (savedIndConfig) {
        const parsedInd = JSON.parse(savedIndConfig) as Partial<AutoSignalIndicatorSettings>;
        const normalized = normalizeIndicatorSettings(parsedInd, legacyIndFallback);
        this.indicatorConfig = normalized;
      } else {
        const legacyV6 = localStorage.getItem('masterfx_autosignal_indicator_config_v6');
        const legacyV5 = localStorage.getItem('masterfx_autosignal_indicator_config_v5');
        const legacyV4 = localStorage.getItem('masterfx_autosignal_indicator_config_v4');
        const legacyV3 = localStorage.getItem('masterfx_autosignal_indicator_config_v3');
        const legacyRaw = legacyV6 || legacyV5 || legacyV4 || legacyV3;
        if (legacyRaw) {
          const parsedLegacy = JSON.parse(legacyRaw) as Partial<AutoSignalIndicatorSettings>;
          const normalized = normalizeIndicatorSettings(parsedLegacy, legacyIndFallback);
          const rawBbma = parsedLegacy?.bbma;
          const hadUntouchedOldBbma = Boolean(
            rawBbma &&
              rawBbma.enabled !== true &&
              Array.isArray(rawBbma.signalTimeframes) &&
              rawBbma.signalTimeframes.length === 1 &&
              rawBbma.signalTimeframes[0] === 300 &&
              rawBbma.bbmaZeroLossOnly !== true &&
              isUntouchedOldSlTpDefault(rawBbma.slTpConfig)
          );
          if (!rawBbma || hadUntouchedOldBbma) {
            normalized.bbma = normalizeIndicatorSettings(
              DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS,
              legacyIndFallback
            ).bbma;
          }
          this.indicatorConfig = normalized;
          try {
            localStorage.setItem(LS_INDICATOR_CONFIG_KEY, JSON.stringify(normalized));
            localStorage.removeItem('masterfx_autosignal_indicator_config_v6');
            localStorage.removeItem('masterfx_autosignal_indicator_config_v5');
            localStorage.removeItem('masterfx_autosignal_indicator_config_v4');
            localStorage.removeItem('masterfx_autosignal_indicator_config_v3');
          } catch {
            // ignore
          }
        } else {
          this.indicatorConfig = normalizeIndicatorSettings(
            DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS,
            legacyIndFallback
          );
        }
      }
      const strategySyms = collectStrategySymbolIds(this.indicatorConfig, {
        enabledOnly: true,
        fallbackSymbolIds: this.activeScanSymbolIds,
      });
      if (strategySyms.length > 0) {
        this.activeScanSymbolIds = strategySyms;
      }
      const savedIndEditAtRaw = localStorage.getItem(LS_INDICATOR_EDIT_AT_KEY);
      const parsedIndEditAt = savedIndEditAtRaw ? Number(savedIndEditAtRaw) : 0;
      if (Number.isFinite(parsedIndEditAt) && parsedIndEditAt > 0) {
        this.lastLocalIndicatorEditAtMs = Math.round(parsedIndEditAt);
      } else if (this.hasAnyEnabledIndicator(this.indicatorConfig)) {
        this.lastLocalIndicatorEditAtMs = Date.now();
        try {
          localStorage.setItem(LS_INDICATOR_EDIT_AT_KEY, String(this.lastLocalIndicatorEditAtMs));
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
    if (this.activeScanSymbolIds.length === 0) {
      const defaultCode = DEFAULT_SCAN_SYMBOL_CODES[0] || 'XAUUSD';
      const defaultSym = ALL_SYMBOLS.find((s) => s.code.toUpperCase() === defaultCode);
      this.activeScanSymbolIds = [defaultSym ? defaultSym.id : `bq_${defaultCode}`];
    }
  }

  private loadSignalsSyncFallback() {
    if (typeof window === 'undefined') return;
    try {
      const raw = localStorage.getItem(LS_SIGNALS_KEY);
      if (!raw) return;
      const list = JSON.parse(raw);
      if (Array.isArray(list)) {
        const nowSec = Math.floor(Date.now() / 1000);
        const anchorBySymbol = new Map<string, number>();
        const pricesBySymbol = new Map<string, number[]>();
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          if (item?.symbolId && typeof item.entryPrice === 'number' && Number.isFinite(item.entryPrice) && item.entryPrice > 0) {
            const arr = pricesBySymbol.get(item.symbolId);
            if (arr) arr.push(item.entryPrice);
            else pricesBySymbol.set(item.symbolId, [item.entryPrice]);
          }
        }
        pricesBySymbol.forEach((arr, symId) => {
          arr.sort((a, b) => a - b);
          anchorBySymbol.set(symId, arr[Math.floor(arr.length / 2)]);
        });
        for (let i = 0; i < list.length; i++) {
          const item = list[i];
          if (item && item.id && item.symbolId && item.timeframeSec >= 60) {
            const cleaned = sanitizeSignalIndicators(item as AutoSignalItem);
            if (!cleaned) continue;
            const liveAnchor =
              marketPriceService.getVerifiedLiveQuote(cleaned.symbolId)?.price ??
              marketPriceService.getVerifiedLiveQuote(cleaned.symbolCode)?.price ??
              anchorBySymbol.get(cleaned.symbolId) ??
              null;
            if (isSignalPriceContaminated(cleaned.entryPrice, liveAnchor, 2.5)) continue;
            if (isStaleUnfilledPendingSignal(cleaned, null, nowSec)) continue;
            this.upsertSignal(cleaned, false);
          }
        }
      }
    } catch {
      // ignore
    }
  }

  private getIdb(): Promise<IDBDatabase | null> {
    if (typeof window === 'undefined' || !window.indexedDB) {
      return Promise.resolve(null);
    }
    if (!this.idbPromise) {
      this.idbPromise = new Promise((resolve) => {
        try {
          const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
          req.onupgradeneeded = (e: any) => {
            const db: IDBDatabase = e.target.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) {
              db.createObjectStore(IDB_STORE, { keyPath: 'id' });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
          req.onblocked = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }
    return this.idbPromise;
  }

  private async hydrateFromIndexedDb(): Promise<void> {
    if (this.isHydrated) return;
    this.isHydrated = true;
    const db = await this.getIdb();
    if (!db) return;

    const loaded = await new Promise<AutoSignalItem[]>((resolve) => {
      try {
        const tx = db.transaction(IDB_STORE, 'readonly');
        const store = tx.objectStore(IDB_STORE);
        const req = store.getAll();
        req.onsuccess = () => {
          resolve(Array.isArray(req.result) ? req.result : []);
        };
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });

    if (loaded.length > 0) {
      let changed = false;
      const staleIds: string[] = [];
      const nowSec = Math.floor(Date.now() / 1000);
      const idbAnchorBySymbol = new Map<string, number>();
      const idbPricesBySymbol = new Map<string, number[]>();
      for (let i = 0; i < loaded.length; i++) {
        const s = loaded[i];
        if (s?.symbolId && typeof s.entryPrice === 'number' && Number.isFinite(s.entryPrice) && s.entryPrice > 0) {
          const arr = idbPricesBySymbol.get(s.symbolId);
          if (arr) arr.push(s.entryPrice);
          else idbPricesBySymbol.set(s.symbolId, [s.entryPrice]);
        }
      }
      idbPricesBySymbol.forEach((arr, symId) => {
        arr.sort((a, b) => a - b);
        idbAnchorBySymbol.set(symId, arr[Math.floor(arr.length / 2)]);
      });
      for (let i = 0; i < loaded.length; i++) {
        const rawSig = loaded[i];
        if (!rawSig || !rawSig.id) continue;
        if (rawSig.timeframeSec < 60) {
          staleIds.push(rawSig.id);
          if (this.removeSignalById(rawSig.id)) changed = true;
          continue;
        }
        const cleaned = sanitizeSignalIndicators(rawSig);
        if (!cleaned) {
          staleIds.push(rawSig.id);
          if (this.removeSignalById(rawSig.id)) changed = true;
          continue;
        }
        const sigAnchor =
          marketPriceService.getVerifiedLiveQuote(cleaned.symbolId)?.price ??
          marketPriceService.getVerifiedLiveQuote(cleaned.symbolCode)?.price ??
          idbAnchorBySymbol.get(cleaned.symbolId) ??
          null;
        if (isSignalPriceContaminated(cleaned.entryPrice, sigAnchor, 2.5)) {
          staleIds.push(rawSig.id);
          if (this.removeSignalById(rawSig.id)) changed = true;
          continue;
        }
        const sigSlTp = getStrategySlTpConfig(
          this.indicatorConfig,
          cleaned.primaryIndicator,
          this.slTpConfig,
          cleaned.symbolCode
        );
        const needsRecompute = this.doesSignalNeedRecompute(cleaned, this.indicatorConfig);
        const liveQuotePx =
          marketPriceService.getVerifiedLiveQuote(cleaned.symbolId)?.price ??
          marketPriceService.getVerifiedLiveQuote(cleaned.symbolCode)?.price ??
          null;
        let baseSig = cleaned;
        if (needsRecompute) {
          const idbTfCandles =
            this.candleMemCache.get(`${cleaned.symbolId}_${cleaned.timeframeSec}`)?.candles ||
            loadCandlesCache(cleaned.symbolId, cleaned.timeframeSec) ||
            [];
          const idbLtfSec = getPreferredLowerTimeframe(cleaned.timeframeSec);
          const idbLtfCandles = idbLtfSec
            ? this.candleMemCache.get(`${cleaned.symbolId}_${idbLtfSec}`)?.candles ||
              loadCandlesCache(cleaned.symbolId, idbLtfSec) ||
              undefined
            : undefined;
          baseSig = recomputeSignalForRiskReward(
            cleaned,
            3,
            idbTfCandles,
            idbLtfCandles,
            liveQuotePx,
            nowSec,
            sigSlTp.slPips,
            null,
            sigSlTp,
            { includeClosed: true }
          );
        }
        const sig = refreshSignalPipsIfStale(baseSig, liveQuotePx);
        if (isStaleUnfilledPendingSignal(sig, liveQuotePx, nowSec)) {
          staleIds.push(rawSig.id);
          if (this.removeSignalById(rawSig.id)) changed = true;
          continue;
        }
        const existing = this.signalsMap.get(sig.id);
        if (
          !existing ||
          cleaned !== rawSig ||
          sig.resultPips !== rawSig.resultPips ||
          existing.resultPips !== sig.resultPips ||
          existing.status !== sig.status ||
          existing.isClosed !== sig.isClosed ||
          existing.slPrice !== sig.slPrice ||
          existing.tp1Price !== sig.tp1Price ||
          existing.tp2Price !== sig.tp2Price ||
          existing.tp3Price !== sig.tp3Price ||
          existing.rrRatio !== sig.rrRatio ||
          (existing.slEnabled ?? true) !== (sig.slEnabled ?? true) ||
          (existing.tp1Enabled ?? true) !== (sig.tp1Enabled ?? true) ||
          (existing.tp2Enabled ?? true) !== (sig.tp2Enabled ?? true) ||
          (existing.tp3Enabled ?? true) !== (sig.tp3Enabled ?? true) ||
          (existing.customSlPips ?? null) !== (sig.customSlPips ?? null) ||
          (existing.customTp1Pips ?? null) !== (sig.customTp1Pips ?? null) ||
          (existing.customTp2Pips ?? null) !== (sig.customTp2Pips ?? null) ||
          (existing.customTp3Pips ?? null) !== (sig.customTp3Pips ?? null) ||
          (existing.beEnabled ?? false) !== (sig.beEnabled ?? false) ||
          (existing.beTriggerPrice ?? 0) !== (sig.beTriggerPrice ?? 0) ||
          (existing.beLockPrice ?? 0) !== (sig.beLockPrice ?? 0) ||
          Boolean(existing.beTriggered) !== Boolean(sig.beTriggered) ||
          existing.closedReason !== sig.closedReason ||
          sig.lastEvaluatedAtSec > existing.lastEvaluatedAtSec
        ) {
          this.upsertSignal(sig, sig.resultPips !== rawSig.resultPips || sig.slPrice !== rawSig.slPrice);
          changed = true;
        }
        if (i > 0 && i % 15 === 0) {
          await waitUntilIdle();
        }
      }
      if (this.reconcileOpenOppositeSignals()) {
        changed = true;
      }
      if (staleIds.length > 0) {
        try {
          const delTx = db.transaction(IDB_STORE, 'readwrite');
          const delStore = delTx.objectStore(IDB_STORE);
          for (const staleId of staleIds) {
            delStore.delete(staleId);
          }
        } catch {
          // ignore
        }
      }
      if (this.dirtySignalIds.size > 0) {
        this.persistSignals();
      }
      if (changed) {
        this.emitSnapshot();
      }
    }
  }

  private persistSignals(markAllDirty = false) {
    if (markAllDirty) {
      this.pendingMarkAllDirty = true;
    }
    if (typeof window === 'undefined') return;
    if (this.persistTimer !== null) return;

    this.persistTimer = window.setTimeout(() => {
      this.persistTimer = null;
      const scheduleFlush = () => {
        const runFlush = () => {
          if (idleScheduler.getIsInteracting()) {
            setTimeout(scheduleFlush, 400);
            return;
          }
          const flushAll = this.pendingMarkAllDirty;
          this.pendingMarkAllDirty = false;
          const all = this.getSortedSignals();

          if (
            !idleScheduler.getIsInteracting() &&
            (flushAll || Date.now() - this.lastSignalsLsWriteAtMs >= 5000)
          ) {
            this.lastSignalsLsWriteAtMs = Date.now();
            try {
              localStorage.setItem(LS_SIGNALS_KEY, JSON.stringify(trimSignalsBalanced(all, 120)));
            } catch {
              // ignore quota errors
            }
          }

          const toWrite: AutoSignalItem[] = [];
          if (flushAll) {
            toWrite.push(...all);
            this.dirtySignalIds.clear();
          } else if (this.dirtySignalIds.size > 0) {
            for (const id of this.dirtySignalIds) {
              const item = this.signalsMap.get(id);
              if (item) toWrite.push(item);
            }
            this.dirtySignalIds.clear();
          }

          const toDelete = Array.from(this.deletedSignalIds);
          this.deletedSignalIds.clear();

          if (toWrite.length === 0 && toDelete.length === 0) return;

          this.getIdb().then((db) => {
            if (!db) return;
            try {
              const tx = db.transaction(IDB_STORE, 'readwrite');
              const store = tx.objectStore(IDB_STORE);
              for (const delId of toDelete) {
                store.delete(delId);
              }
              for (const sig of toWrite) {
                store.put(sig);
              }
            } catch {
              // ignore
            }
          });
        };

        if ('requestIdleCallback' in window) {
          (window as any).requestIdleCallback(runFlush, { timeout: 2200 });
        } else {
          setTimeout(runFlush, 0);
        }
      };

      scheduleFlush();
    }, 650);
  }

  private getWorker(): Worker | null {
    if (this.workerDisabled || typeof Worker === 'undefined') return null;
    if (this.worker) return this.worker;

    try {
      const worker = new Worker(
        new URL('../workers/signalScanner.worker.ts', import.meta.url),
        { type: 'module' }
      );
      worker.onmessage = (e: MessageEvent<SignalWorkerResponse>) => {
        const msg = e.data;
        if (!msg || !msg.jobId) return;
        const pending = this.pendingWorkerJobs.get(msg.jobId);
        if (!pending) return;
        this.pendingWorkerJobs.delete(msg.jobId);
        if (msg.type === 'ERROR') {
          pending.reject(new Error(msg.error));
        } else {
          pending.resolve(msg);
        }
      };
      worker.onerror = () => {
        this.workerDisabled = true;
        this.worker = null;
        this.workerCandleSignatures.clear();
        this.pendingWorkerJobs.forEach((p) => p.reject(new Error('Worker failed')));
        this.pendingWorkerJobs.clear();
      };
      this.worker = worker;
      return worker;
    } catch {
      this.workerDisabled = true;
      return null;
    }
  }

  private recordBlockedSignalIds(ids?: string[]) {
    if (!Array.isArray(ids) || ids.length === 0) return;
    for (const id of ids) {
      if (!id) continue;
      if (this.blockedLiveSignalIds.size >= 600) {
        const oldest = this.blockedLiveSignalIds.values().next().value;
        if (oldest) this.blockedLiveSignalIds.delete(oldest);
      }
      this.blockedLiveSignalIds.add(id);
    }
  }

  private async resolveProtectionEventsForScan(
    indCfg: AutoSignalIndicatorSettings,
    botFallback: Partial<AutoSignalBotExecutionRules> | null
  ): Promise<EconomicEvent[]> {
    const needsEvents = AUTO_SIGNAL_INDICATOR_KEYS.some((k) => {
      if (!indCfg[k]?.enabled) return false;
      const r = getStrategyBotRules(indCfg, k, botFallback);
      return r.newsFilterEnabled || r.hmrFilterEnabled;
    });
    if (!needsEvents) return [];

    const cached = getInitialEconomicEvents();
    const nowMs = Date.now();
    const hasNonBaseline = cached.some((e) => !String(e.id || '').startsWith('baseline_'));
    if (hasNonBaseline && nowMs - this.lastCalendarRefreshAtMs < 180_000) {
      return cached;
    }
    if (!this.calendarRefreshInFlight) {
      this.calendarRefreshInFlight = fetchEconomicEvents({ minImportance: -1 })
        .then((list) => {
          this.lastCalendarRefreshAtMs = Date.now();
          return list.length > 0 ? list : cached;
        })
        .catch(() => cached)
        .finally(() => {
          this.calendarRefreshInFlight = null;
        });
    }
    try {
      const fetched = await Promise.race([
        this.calendarRefreshInFlight,
        new Promise<EconomicEvent[]>((resolve) => setTimeout(() => resolve(cached), 900)),
      ]);
      return fetched.length > 0 ? fetched : cached;
    } catch {
      return cached;
    }
  }

  public setProtectedSignalIdsProvider(provider: (() => Set<string>) | null) {
    this.protectedSignalIdsProvider = provider;
  }

  public setVpsLiveGuardSessionProvider(provider: (() => JournalAccountSession | null) | null) {
    this.vpsLiveGuardSessionProvider = provider;
  }

  private resolveLiveGuardSessionFallback(): JournalAccountSession | null {
    const active = journalService.getSession();
    if (active) return active;
    const saved = journalService.getSavedCredentials();
    if (saved && (saved.brokerName || saved.serverName || saved.user !== undefined)) {
      return {
        sessionId: '',
        accountNumber: saved.user != null ? String(saved.user) : '',
        platform: saved.platform === 'mt5' ? 'mt5' : 'mt4',
        brokerName: saved.brokerName || saved.serverName || 'MetaTrader Broker',
        serverName: saved.serverName || '',
        companyName: saved.brokerName || saved.serverName || '',
        isInvestor: false,
        host: saved.host || '',
        port: saved.port || 443,
        connectedAt: 0,
      };
    }
    return this.vpsLiveGuardSessionProvider?.() ?? null;
  }

  private isActivationBlockedByProtection(
    sig: AutoSignalItem,
    livePrice?: number | null,
    nowSec = Math.floor(Date.now() / 1000)
  ): boolean {
    if (this.protectedSignalIdsProvider?.().has(sig.id)) return false;
    const indCfg = this.getIndicatorConfig();
    const rules = getStrategyBotRules(indCfg, sig.primaryIndicator, this.readLegacyBotRulesFallback());
    if (
      !(rules.newsFilterEnabled || rules.hmrFilterEnabled || rules.spreadFilterEnabled)
    ) {
      return false;
    }
    const sym =
      this.resolveKnownSymbol(sig.symbolId) ||
      buildBrokerSymbolInfo({ symbol: sig.symbolCode, digits: sig.decimals });
    const guardCtx = this.buildLiveGuardContextForSymbol(sym);
    const events = rules.newsFilterEnabled || rules.hmrFilterEnabled ? getInitialEconomicEvents() : [];
    const guardRes = evaluateInstitutionalEntryGuard({
      symbolCode: sig.symbolCode,
      brokerSymbol: guardCtx?.brokerSymbol,
      decimals: guardCtx?.decimals ?? sig.decimals,
      pipSize: guardCtx?.pipSize ?? sig.pipSize,
      timeframeLabel: sig.timeframeLabel,
      entryPrice:
        typeof livePrice === 'number' && Number.isFinite(livePrice) && livePrice > 0
          ? livePrice
          : sig.entryPrice,
      stopLoss: sig.slEnabled && sig.slPrice > 0 ? sig.slPrice : null,
      bid: guardCtx?.bid ?? null,
      ask: guardCtx?.ask ?? null,
      spreadPrice: guardCtx?.spreadPrice ?? null,
      spreadPoints: guardCtx?.spreadPoints ?? null,
      session: guardCtx?.session ?? null,
      summary: guardCtx?.summary ?? null,
      openTrades: guardCtx?.openTrades,
      economicEvents: events,
      rules,
      nowSec,
    });
    return !guardRes.allowed;
  }

  private buildLiveGuardContextForSymbol(
    symbol: SymbolInfo
  ): ScanTimeframeInput['liveGuard'] {
    const session = this.resolveLiveGuardSessionFallback();
    const summary = journalService.getLatestSummary();
    const openTrades = journalService.getLatestOpenTrades();
    const liveQuotes = journalService.getLiveQuotes();
    const brokerSymbols = journalService.getBrokerSymbols();

    const targetCode = (symbol.brokerSymbol || symbol.code || '').trim();
    const targetLower = targetCode.toLowerCase();
    const canonLower = resolveCanonicalSymbolCode(symbol.code || '').toLowerCase();

    let matchedQuote = liveQuotes[targetCode];
    if (!matchedQuote) {
      for (const [qSym, qVal] of Object.entries(liveQuotes)) {
        const qLow = qSym.toLowerCase();
        if (qLow === targetLower || resolveCanonicalSymbolCode(qSym).toLowerCase() === canonLower) {
          matchedQuote = qVal;
          break;
        }
      }
    }

    const matchedMeta = brokerSymbols.find((item) => {
      const symLow = String(item?.symbol || '').toLowerCase();
      return (
        symLow === targetLower ||
        resolveCanonicalSymbolCode(item?.symbol || '').toLowerCase() === canonLower
      );
    });

    const ticker =
      marketPriceService.getTicker(symbol.id) ||
      marketPriceService.getTicker(targetCode) ||
      marketPriceService.getTicker(symbol.code);

    const bid =
      matchedQuote && typeof matchedQuote.bid === 'number' && matchedQuote.bid > 0
        ? matchedQuote.bid
        : ticker && typeof ticker.bid === 'number' && ticker.bid > 0
          ? ticker.bid
          : null;
    const ask =
      matchedQuote && typeof matchedQuote.ask === 'number' && matchedQuote.ask > 0
        ? matchedQuote.ask
        : ticker && typeof ticker.ask === 'number' && ticker.ask > 0
          ? ticker.ask
          : null;

    const spreadPrice =
      bid && ask && ask >= bid
        ? ask - bid
        : typeof (matchedQuote as any)?.spread === 'number' && (matchedQuote as any).spread > 0
          ? Number((matchedQuote as any).spread)
          : null;

    return {
      brokerSymbol: matchedMeta?.symbol || symbol.brokerSymbol || symbol.code,
      decimals:
        typeof matchedMeta?.digits === 'number' && Number.isFinite(matchedMeta.digits)
          ? matchedMeta.digits
          : symbol.decimals,
      pipSize: symbol.pipSize,
      bid,
      ask,
      spreadPrice,
      spreadPoints:
        typeof matchedMeta?.spread === 'number' && Number.isFinite(matchedMeta.spread)
          ? matchedMeta.spread
          : null,
      session,
      summary,
      openTrades,
    };
  }

  private async runWorkerScan(
    payload: ScanTimeframeInput & { lowerTfKey?: string; htfTfKeys?: Record<number, string> },
    pendingSignatures?: Array<[string, string]>
  ): Promise<AutoSignalItem[]> {
    const runFallback = async () => {
      await waitUntilIdle();
      let hydratedLower = payload.lowerTfCandles;
      if ((!hydratedLower || hydratedLower.length === 0) && payload.lowerTfKey) {
        hydratedLower = this.candleMemCache.get(payload.lowerTfKey)?.candles;
      }
      let hydratedHtf: Record<number, Candle[]> | undefined = payload.htfCandlesByTf
        ? { ...payload.htfCandlesByTf }
        : undefined;
      if (payload.htfTfKeys) {
        for (const [tfKey, cacheKey] of Object.entries(payload.htfTfKeys)) {
          const mtfSec = Number(tfKey);
          if (!Number.isFinite(mtfSec) || mtfSec <= 0) continue;
          if (!hydratedHtf || !hydratedHtf[mtfSec]) {
            const cached = this.candleMemCache.get(cacheKey)?.candles;
            if (cached && cached.length > 0) {
              if (!hydratedHtf) hydratedHtf = {};
              hydratedHtf[mtfSec] = cached;
            }
          }
        }
      }
      const blockedIdsOut: string[] = [];
      const out = scanTimeframeSignalsCausal({
        ...payload,
        lowerTfCandles: hydratedLower,
        htfCandlesByTf: hydratedHtf,
        blockedIdsOut,
      });
      this.recordBlockedSignalIds(blockedIdsOut);
      return out;
    };

    const worker = this.getWorker();
    if (!worker) {
      return runFallback();
    }

    const jobId = `job_${++this.jobCounter}_${Date.now()}`;
    return new Promise<AutoSignalItem[]>((resolve) => {
      const timeoutId = window.setTimeout(() => {
        if (this.pendingWorkerJobs.has(jobId)) {
          this.pendingWorkerJobs.delete(jobId);
          void runFallback().then(resolve);
        }
      }, 20000);

      this.pendingWorkerJobs.set(jobId, {
        resolve: (res) => {
          clearTimeout(timeoutId);
          if (res.type === 'SCAN_RESULT') {
            this.recordBlockedSignalIds(res.blockedIds);
            resolve(res.signals);
          } else {
            void runFallback().then(resolve);
          }
        },
        reject: () => {
          clearTimeout(timeoutId);
          void runFallback().then(resolve);
        },
      });

      const req: SignalWorkerRequest = {
        type: 'SCAN_TIMEFRAME',
        jobId,
        payload,
      };
      worker.postMessage(req);
      if (pendingSignatures) {
        for (const [k, s] of pendingSignatures) {
          this.recordWorkerCandleSignature(k, s);
        }
      }
    });
  }

  private runWorkerFetchAndScan(
    payload: FetchAndScanPayload,
    pendingSignatures?: Array<[string, string]>
  ): Promise<{ signals: AutoSignalItem[]; candles: Candle[] } | null> {
    const worker = this.getWorker();
    if (!worker) return null;

    const jobId = `fscan_${++this.jobCounter}_${Date.now()}`;
    return new Promise<{ signals: AutoSignalItem[]; candles: Candle[] } | null>((resolve) => {
      const timeoutId = window.setTimeout(() => {
        if (this.pendingWorkerJobs.has(jobId)) {
          this.pendingWorkerJobs.delete(jobId);
          resolve(null);
        }
      }, 26000);

      this.pendingWorkerJobs.set(jobId, {
        resolve: (res) => {
          clearTimeout(timeoutId);
          if (res.type === 'FETCH_AND_SCAN_RESULT') {
            this.recordBlockedSignalIds(res.blockedIds);
            resolve({ signals: res.signals, candles: res.candles });
          } else {
            resolve(null);
          }
        },
        reject: () => {
          clearTimeout(timeoutId);
          resolve(null);
        },
      });

      const req: SignalWorkerRequest = {
        type: 'FETCH_AND_SCAN_TIMEFRAME',
        jobId,
        payload,
      };
      worker.postMessage(req);
      if (pendingSignatures) {
        for (const [k, s] of pendingSignatures) {
          this.recordWorkerCandleSignature(k, s);
        }
      }
    });
  }

  private runWorkerFetchCandles(
    symbolId: string,
    timeframeSec: number,
    fetchUrl: string,
    existingCached?: Candle[]
  ): Promise<Candle[] | null> {
    const worker = this.getWorker();
    if (!worker) return Promise.resolve(null);

    const key = `${symbolId}_${timeframeSec}`;
    const existingSig = existingCached ? this.getCandleArraySignature(existingCached) : '';
    const workerAlreadyHas = Boolean(
      existingCached &&
        existingCached.length > 0 &&
        this.workerCandleSignatures.get(key) === existingSig
    );

    const jobId = `fc_${++this.jobCounter}_${Date.now()}`;
    return new Promise<Candle[] | null>((resolve) => {
      const timeoutId = window.setTimeout(() => {
        if (this.pendingWorkerJobs.has(jobId)) {
          this.pendingWorkerJobs.delete(jobId);
          resolve(null);
        }
      }, 24000);

      this.pendingWorkerJobs.set(jobId, {
        resolve: (res) => {
          clearTimeout(timeoutId);
          if (res.type === 'FETCH_CANDLES_RESULT') {
            if (res.candles.length > 0) {
              this.recordWorkerCandleSignature(key, this.getCandleArraySignature(res.candles));
            }
            resolve(res.candles);
          } else {
            resolve(null);
          }
        },
        reject: () => {
          clearTimeout(timeoutId);
          resolve(null);
        },
      });

      const req: SignalWorkerRequest = {
        type: 'FETCH_CANDLES_ONLY',
        jobId,
        payload: {
          symbolId,
          timeframeSec,
          fetchUrl,
          existingCached: workerAlreadyHas ? undefined : existingCached,
        },
      };
      worker.postMessage(req);
    });
  }

  private attachLivePriceListeners() {
    const flushLiveTicks = () => {
      this.liveTickFlushTimer = null;
      if (this.pendingTickPrices.size === 0) return;

      const entries = Array.from(this.pendingTickPrices.entries());
      this.pendingTickPrices.clear();
      const nowSec = Math.floor(Date.now() / 1000);
      let anyStatusChanged = false;
      const activatedGroups = new Map<string, { symbolId: string; timeframeSec: number }>();

      for (let eIdx = 0; eIdx < entries.length; eIdx++) {
        const [cleanCode, tickQuote] = entries[eIdx];
        const openIds = this.openSignalsByCode.get(cleanCode);
        if (!openIds || openIds.size === 0) continue;

        openIds.forEach((id) => {
          const sig = this.signalsMap.get(id);
          if (!sig || sig.isClosed) {
            openIds.delete(id);
            return;
          }
          if (this.isVpsAuthoritativeForSymbol(sig.symbolId)) {
            return;
          }
          const bidPx = tickQuote.bid && tickQuote.bid > 0 ? tickQuote.bid : 0;
          const askPx = tickQuote.ask && tickQuote.ask > 0 ? tickQuote.ask : 0;
          const price =
            bidPx > 0 || askPx > 0
              ? sig.status === 'PENDING'
                ? sig.side === 'BUY'
                  ? askPx || bidPx || tickQuote.mid
                  : bidPx || askPx || tickQuote.mid
                : sig.side === 'BUY'
                  ? bidPx || askPx || tickQuote.mid
                  : askPx || bidPx || tickQuote.mid
              : tickQuote.mid;
          const updated = evaluateSignalLiveTickFast(sig, price, nowSec);
          if (isStaleUnfilledPendingSignal(updated, price, nowSec)) {
            if (this.removeSignalById(id)) {
              anyStatusChanged = true;
            }
            return;
          }
          if (
            sig.status === 'PENDING' &&
            updated.status !== 'PENDING' &&
            !updated.isClosed &&
            this.isActivationBlockedByProtection(sig, price, nowSec)
          ) {
            this.recordBlockedSignalIds([id]);
            if (this.removeSignalById(id)) {
              anyStatusChanged = true;
            }
            return;
          }
          if (
            updated !== sig &&
            (updated.status !== sig.status ||
              updated.isClosed !== sig.isClosed ||
              updated.activatedAtSec !== sig.activatedAtSec ||
              updated.tp1HitAtSec !== sig.tp1HitAtSec ||
              updated.tp2HitAtSec !== sig.tp2HitAtSec ||
              updated.tp3HitAtSec !== sig.tp3HitAtSec ||
              updated.slHitAtSec !== sig.slHitAtSec ||
              Boolean(updated.beTriggered) !== Boolean(sig.beTriggered) ||
              updated.beHitAtSec !== sig.beHitAtSec ||
              updated.closedReason !== sig.closedReason)
          ) {
            this.upsertSignal(updated, true);
            anyStatusChanged = true;
            if (sig.status === 'PENDING' && updated.status !== 'PENDING') {
              activatedGroups.set(`${updated.symbolId}_${updated.timeframeSec}`, {
                symbolId: updated.symbolId,
                timeframeSec: updated.timeframeSec,
              });
            }
          }
        });
      }

      if (activatedGroups.size > 0) {
        const reconciledSymbols = new Set<string>();
        for (const group of activatedGroups.values()) {
          if (reconciledSymbols.has(group.symbolId)) continue;
          reconciledSymbols.add(group.symbolId);
          if (this.reconcileOpenOppositeSignals(group.symbolId)) {
            anyStatusChanged = true;
          }
        }
      }

      // Only persist and emit UI snapshot when signal status / TP / SL actually transitions
      if (anyStatusChanged) {
        this.persistSignals();
        this.emitSnapshot();
      }
    };

    const handleLivePrice = (symbolCode: string, price: number, bid?: number, ask?: number) => {
      if (this.vpsAuthorityActive && this.vpsBrokerAuthorityActive) return;
      if (!Number.isFinite(price) || price <= 0) return;
      const cleanCode = symbolCode.replace(/^(bq_broker_|bq_|broker_)/i, '').toUpperCase();
      const openIds = this.openSignalsByCode.get(cleanCode);
      if (!openIds || openIds.size === 0) return;

      this.pendingTickPrices.set(cleanCode, {
        mid: price,
        ...(typeof bid === 'number' && bid > 0 ? { bid } : {}),
        ...(typeof ask === 'number' && ask > 0 ? { ask } : {}),
      });
      if (this.liveTickFlushTimer === null && typeof window !== 'undefined') {
        this.liveTickFlushTimer = window.setTimeout(flushLiveTicks, 200);
      }
    };

    biquoteService.onTick((tick) => {
      if (!tick || !tick.symbol) return;
      if (tick.source !== 'mrpc' && marketPriceService.isBrokerAuthorityMode()) {
        const cleanSym = tick.symbol.replace(/^(bq_broker_|bq_|broker_)/i, '').toUpperCase();
        if (marketPriceService.hasBrokerLiveQuoteForCode(cleanSym)) {
          return;
        }
        const openIds = this.openSignalsByCode.get(cleanSym);
        if (openIds && openIds.size > 0) {
          for (const id of openIds) {
            const sig = this.signalsMap.get(id);
            if (sig?.symbolId.startsWith('bq_broker_')) {
              return;
            }
          }
        }
      }
      const p =
        typeof tick.mid === 'number' && tick.mid > 0
          ? tick.mid
          : typeof tick.bid === 'number' && typeof tick.ask === 'number' && tick.bid > 0 && tick.ask > 0
            ? (tick.bid + tick.ask) / 2
            : tick.last;
      if (typeof p === 'number' && p > 0) {
        handleLivePrice(tick.symbol, p, tick.bid, tick.ask);
      }
    });

    marketPriceService.subscribe((tickers) => {
      this.openSignalsByCode.forEach((openIds, cleanCode) => {
        if (openIds.size === 0) return;
        const firstSigId = openIds.values().next().value as string | undefined;
        const firstSig = firstSigId ? this.signalsMap.get(firstSigId) : undefined;
        const ticker =
          (firstSig ? tickers[firstSig.symbolId] : undefined) ||
          tickers[`bq_${cleanCode}`] ||
          (firstSig ? tickers[`bq_broker_${firstSig.symbolCode}`] : undefined);
        const p = ticker?.verifiedLivePrice;
        if (typeof p === 'number' && p > 0) {
          handleLivePrice(cleanCode, p, ticker?.bid, ticker?.ask);
        }
      });
    });
  }

  public setVpsAuthorityActive(active: boolean) {
    this.vpsAuthorityActive = active;
    if (!active) {
      this.vpsBrokerAuthorityActive = false;
      this.vpsStrategySynced = false;
      this.hasReceivedVpsPostScanUpdate = false;
    }
  }

  public setVpsBrokerAuthorityActive(active: boolean) {
    this.vpsBrokerAuthorityActive = active;
  }

  public setVpsStrategySynced(synced: boolean) {
    this.vpsStrategySynced = synced;
  }

  public setVpsSignalSyncHandler(handler: ((force: boolean) => Promise<void>) | null) {
    this.vpsSignalSyncHandler = handler;
  }

  public getLastVpsSignalsAppliedAtMs(): number {
    return this.lastVpsSignalsAppliedAtMs;
  }

  public getLastVpsScanAtMs(): number {
    return this.lastVpsScanAtMs;
  }

  public getHasReceivedVpsPostScanUpdate(): boolean {
    return this.hasReceivedVpsPostScanUpdate;
  }

  public hydrateFromVps(params: {
    slTpConfig?: AutoSignalSlTpConfig;
    indicatorConfig?: AutoSignalIndicatorSettings;
    activeScanSymbolIds?: string[];
    allowDisableActiveIndicators?: boolean;
    remoteConfigUpdatedAtMs?: number;
  }): boolean {
    let changed = false;

    if (Array.isArray(params.activeScanSymbolIds) && params.activeScanSymbolIds.length > 0) {
      const cleanIds = Array.from(
        new Set(params.activeScanSymbolIds.filter((id) => typeof id === 'string' && id.trim().length > 0))
      );
      if (
        cleanIds.length > 0 &&
        (cleanIds.length !== this.activeScanSymbolIds.length ||
          cleanIds.some((id, idx) => id !== this.activeScanSymbolIds[idx]))
      ) {
        this.activeScanSymbolIds = cleanIds;
        this.cachedActiveScanIdsSnapshot = [...cleanIds];
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(LS_SELECTED_SYMBOLS_KEY, JSON.stringify(cleanIds));
          } catch {
            // ignore
          }
        }
        changed = true;
      }
    }

    const activeScopeKey = this.computeCanonicalScopeKeyFromRefs(this.activeScanSymbolIds);

    if (params.slTpConfig) {
      const nextSlTp = normalizeSlTpConfig(params.slTpConfig);
      this.slTpPairScopeKey = activeScopeKey;
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(LS_SL_TP_PAIR_SCOPE_KEY, activeScopeKey);
        } catch {
          // ignore
        }
      }
      if (this.getSlTpConfigKey(nextSlTp) !== this.getSlTpConfigKey(this.slTpConfig)) {
        this.slTpConfig = nextSlTp;
        this.cachedSlTpSnapshot = { ...nextSlTp };
        for (const [id, sig] of this.signalsMap.entries()) {
          if (sig.isClosed) continue;
          const sigSlTp = getStrategySlTpConfig(
            this.indicatorConfig,
            sig.primaryIndicator,
            nextSlTp,
            sig.symbolCode
          );
          const liveP =
            marketPriceService.getVerifiedLiveQuote(sig.symbolId)?.price ??
            marketPriceService.getVerifiedLiveQuote(sig.symbolCode)?.price ??
            null;
          const updated = refreshSignalPipsIfStale(
            applySignalSlTpConfig(sig, sigSlTp, 3),
            liveP
          );
          this.signalsMap.set(id, updated);
          this.dirtySignalIds.add(id);
        }
        this.rebuildOpenSignalsIndex();
        this.sortedSignalsCache = null;
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(LS_SL_TP_CONFIG_KEY, JSON.stringify(nextSlTp));
          } catch {
            // ignore
          }
        }
        changed = true;
      }
    }

    if (params.indicatorConfig) {
      const nextInd = normalizeIndicatorSettings(params.indicatorConfig, {
        symbolId: params.activeScanSymbolIds?.[0] || this.activeScanSymbolIds[0] || 'bq_XAUUSD',
        slTpConfig: params.slTpConfig || this.slTpConfig,
        botRules: this.readLegacyBotRulesFallback(),
      });
      const localHasEnabled = this.hasAnyEnabledIndicator(this.indicatorConfig);
      const nextHasEnabled = this.hasAnyEnabledIndicator(nextInd);
      const blockAccidentalDisable =
        localHasEnabled && !nextHasEnabled && params.allowDisableActiveIndicators !== true;

      if (!blockAccidentalDisable && JSON.stringify(nextInd) !== JSON.stringify(this.indicatorConfig)) {
        const prevInd = this.indicatorConfig;
        const scanChanged =
          this.getIndicatorConfigKey(nextInd) !== this.getIndicatorConfigKey(prevInd);
        const slTpChangedKeys = AUTO_SIGNAL_INDICATOR_KEYS.filter(
          (k) =>
            this.getSlTpConfigKey(getStrategySlTpConfig(nextInd, k, this.slTpConfig)) !==
            this.getSlTpConfigKey(getStrategySlTpConfig(prevInd, k, this.slTpConfig))
        );
        this.indicatorConfig = nextInd;
        this.cachedIndicatorSnapshot = normalizeIndicatorSettings(nextInd);
        const syncedActiveIds = collectStrategySymbolIds(nextInd, {
          enabledOnly: true,
          fallbackSymbolIds: this.activeScanSymbolIds,
        });
        if (syncedActiveIds.join(',') !== this.activeScanSymbolIds.join(',')) {
          this.activeScanSymbolIds = syncedActiveIds;
          this.cachedActiveScanIdsSnapshot = [...syncedActiveIds];
          if (typeof window !== 'undefined') {
            try {
              localStorage.setItem(LS_SELECTED_SYMBOLS_KEY, JSON.stringify(syncedActiveIds));
            } catch {
              // ignore
            }
          }
        }
        const syncedEditTs =
          typeof params.remoteConfigUpdatedAtMs === 'number' &&
          Number.isFinite(params.remoteConfigUpdatedAtMs) &&
          params.remoteConfigUpdatedAtMs > 0
            ? Math.round(params.remoteConfigUpdatedAtMs)
            : Date.now();
        this.lastLocalIndicatorEditAtMs = syncedEditTs;
        if (typeof window !== 'undefined') {
          try {
            localStorage.setItem(LS_INDICATOR_CONFIG_KEY, JSON.stringify(nextInd));
            localStorage.setItem(LS_INDICATOR_EDIT_AT_KEY, String(syncedEditTs));
          } catch {
            // ignore
          }
        }
        if (scanChanged) {
          this.lastScanMeta.clear();
          this.lastSymbolScanMeta.clear();
          this.completedScanSymbolIds.clear();
          this.syncScanningSnapshots();
          const staleOpenIds: string[] = [];
          this.signalsMap.forEach((sig, id) => {
            if (!sig.isClosed && !isSignalMatchingUserConfig(sig, undefined, nextInd)) {
              staleOpenIds.push(id);
            }
          });
          if (staleOpenIds.length > 0) {
            for (const id of staleOpenIds) {
              this.removeSignalById(id);
            }
            this.pendingMarkAllDirty = true;
            this.persistSignals();
          }
          this.sortedSignalsCache = null;
        }
        if (slTpChangedKeys.length > 0) {
          const slTpKeySet = new Set(slTpChangedKeys);
          for (const [id, sig] of this.signalsMap.entries()) {
            if (sig.isClosed || !slTpKeySet.has(sig.primaryIndicator)) continue;
            const sigSlTp = getStrategySlTpConfig(
              nextInd,
              sig.primaryIndicator,
              this.slTpConfig,
              sig.symbolCode
            );
            const liveP =
              marketPriceService.getVerifiedLiveQuote(sig.symbolId)?.price ??
              marketPriceService.getVerifiedLiveQuote(sig.symbolCode)?.price ??
              null;
            const updated = refreshSignalPipsIfStale(
              applySignalSlTpConfig(sig, sigSlTp, 3),
              liveP
            );
            this.signalsMap.set(id, updated);
            this.dirtySignalIds.add(id);
          }
          this.rebuildOpenSignalsIndex();
          this.sortedSignalsCache = null;
        }
        changed = true;
      }
    }

    if (changed) {
      this.emitSnapshot();
    }
    return changed;
  }

  public isVpsAuthoritativeForSymbol(symbolOrId: SymbolInfo | string): boolean {
    const id = typeof symbolOrId === 'string' ? symbolOrId : symbolOrId.id;
    const isBroker =
      typeof symbolOrId === 'string'
        ? id.startsWith('bq_broker_')
        : this.isBrokerSymbol(symbolOrId);
    return isBroker
      ? this.vpsAuthorityActive && this.vpsBrokerAuthorityActive
      : this.vpsAuthorityActive;
  }

  private syncScanningSnapshots() {
    this.cachedScanningSymbolIdsSnapshot = Array.from(this.activeSymbolScanCounts.keys());
    this.cachedCompletedScanSymbolIdsSnapshot = Array.from(this.completedScanSymbolIds);
    this.isScanning =
      this.activeSymbolScanCounts.size > 0 ||
      this.watchlistScanActiveCount > 0 ||
      this.vpsManualScanResetTimer !== null;
  }

  private beginSymbolScan(symbolId: string) {
    this.activeSymbolScanCounts.set(symbolId, (this.activeSymbolScanCounts.get(symbolId) || 0) + 1);
    this.syncScanningSnapshots();
  }

  private endSymbolScan(symbolId: string, markCompleted: boolean) {
    const cur = this.activeSymbolScanCounts.get(symbolId) || 0;
    if (cur <= 1) {
      this.activeSymbolScanCounts.delete(symbolId);
    } else {
      this.activeSymbolScanCounts.set(symbolId, cur - 1);
    }
    if (markCompleted) {
      this.completedScanSymbolIds.add(symbolId);
    }
    this.syncScanningSnapshots();
  }

  private clearVpsManualScanWait() {
    if (this.vpsManualScanResetTimer !== null && typeof window !== 'undefined') {
      clearTimeout(this.vpsManualScanResetTimer);
    }
    this.vpsManualScanResetTimer = null;
    this.syncScanningSnapshots();
  }

  private startVpsManualScanWait() {
    this.clearVpsManualScanWait();
    if (typeof window !== 'undefined') {
      this.vpsManualScanResetTimer = window.setTimeout(() => {
        this.vpsManualScanResetTimer = null;
        this.syncScanningSnapshots();
        this.emitSnapshot();
      }, 30_000);
    }
    this.syncScanningSnapshots();
    this.emitSnapshot();
  }

  private hasAnyEnabledIndicator(indCfg: AutoSignalIndicatorSettings = this.indicatorConfig): boolean {
    return Object.values(indCfg).some((entry) => Boolean(entry && entry.enabled));
  }

  private hasMatchingSignalsForSymbol(
    symbolId: string,
    indCfg: AutoSignalIndicatorSettings = this.indicatorConfig,
    symbolCode?: string
  ): boolean {
    const resolvedCode = symbolCode || this.resolveKnownSymbol(symbolId)?.code;
    const enabledKeys = AUTO_SIGNAL_INDICATOR_KEYS.filter(
      (k) =>
        Boolean(indCfg[k]?.enabled) &&
        doesStrategyTargetSymbol(getStrategySymbolId(indCfg, k), symbolId, resolvedCode)
    );
    if (enabledKeys.length === 0) return false;
    const matchedKeys = new Set<AutoSignalIndicatorKey>();
    for (const sig of this.signalsMap.values()) {
      if (sig.symbolId !== symbolId) continue;
      if (isSignalMatchingUserConfig(sig, undefined, indCfg, { checkClosedConfig: true })) {
        const sigInds =
          Array.isArray(sig.indicators) && sig.indicators.length > 0
            ? sig.indicators
            : [sig.primaryIndicator];
        for (const ind of sigInds) {
          if (
            indCfg[ind]?.enabled &&
            doesStrategyTargetSymbol(getStrategySymbolId(indCfg, ind), symbolId, resolvedCode)
          ) {
            matchedKeys.add(ind);
          }
        }
        if (matchedKeys.size >= enabledKeys.length) {
          return true;
        }
      }
    }
    return false;
  }

  private hasMatchingClosedHistoryForSymbol(
    symbolId: string,
    indCfg: AutoSignalIndicatorSettings = this.indicatorConfig,
    symbolCode?: string
  ): boolean {
    const resolvedCode = symbolCode || this.resolveKnownSymbol(symbolId)?.code;
    const enabledKeys = AUTO_SIGNAL_INDICATOR_KEYS.filter(
      (k) =>
        Boolean(indCfg[k]?.enabled) &&
        doesStrategyTargetSymbol(getStrategySymbolId(indCfg, k), symbolId, resolvedCode)
    );
    if (enabledKeys.length === 0) return false;
    const matchedKeys = new Set<AutoSignalIndicatorKey>();
    for (const sig of this.signalsMap.values()) {
      if (!sig.isClosed || sig.symbolId !== symbolId) continue;
      if (isSignalMatchingUserConfig(sig, undefined, indCfg, { checkClosedConfig: true })) {
        const sigInds =
          Array.isArray(sig.indicators) && sig.indicators.length > 0
            ? sig.indicators
            : [sig.primaryIndicator];
        for (const ind of sigInds) {
          if (
            indCfg[ind]?.enabled &&
            doesStrategyTargetSymbol(getStrategySymbolId(indCfg, ind), symbolId, resolvedCode)
          ) {
            matchedKeys.add(ind);
          }
        }
        if (matchedKeys.size >= enabledKeys.length) {
          return true;
        }
      }
    }
    return false;
  }

  public setTradingMode(mode: 'backtest' | 'metatrader'): void {
    this.activeTradingMode = mode;
  }

  public isSymbolAllowedForTradingMode(
    symbolId: string,
    mode: 'backtest' | 'metatrader' = this.activeTradingMode
  ): boolean {
    const isBroker = symbolId.startsWith('bq_broker_');
    return mode === 'metatrader' ? isBroker : !isBroker;
  }

  public shouldRunLocalFallbackScan(symbol: SymbolInfo): boolean {
    if (!symbol?.id || !this.isSymbolAllowedForTradingMode(symbol.id)) {
      return false;
    }
    const indCfg = this.getIndicatorConfig();
    const hasTargetingStrategy = AUTO_SIGNAL_INDICATOR_KEYS.some(
      (k) =>
        Boolean(indCfg[k]?.enabled) &&
        doesStrategyTargetSymbol(getStrategySymbolId(indCfg, k), symbol.id, symbol.code)
    );
    if (!hasTargetingStrategy) {
      return false;
    }
    if (!this.isVpsAuthoritativeForSymbol(symbol)) {
      return true;
    }
    // Always allow local Web Worker scan over downloaded candle history when VPS has not
    // returned any matching signals OR only sent open/live signals with zero closed history.
    if (!this.hasMatchingSignalsForSymbol(symbol.id, indCfg, symbol.code)) {
      return true;
    }
    if (!this.hasMatchingClosedHistoryForSymbol(symbol.id, indCfg, symbol.code)) {
      return true;
    }
    return false;
  }

  public closeSignalByExternalEvent(
    signalId: string,
    opts: {
      closedReason: NonNullable<AutoSignalItem['closedReason']>;
      closedAtSec?: number;
      closedPrice?: number | null;
      closedBySignalId?: string;
    }
  ): AutoSignalItem | null {
    const existing = this.signalsMap.get(signalId);
    if (!existing || existing.isClosed) {
      return null;
    }
    const nextSig = closeSignalByExternalReason(existing, {
      closedReason: opts.closedReason,
      closedAtSec: opts.closedAtSec ?? Math.floor(Date.now() / 1000),
      closedPrice: opts.closedPrice,
      closedBySignalId: opts.closedBySignalId,
    });
    if (nextSig === existing) return null;
    this.upsertSignal(nextSig, true);
    this.persistSignals();
    this.emitSnapshot();
    return nextSig;
  }

  public applyVpsSignals(
    vpsSignals: AutoSignalItem[],
    lastScanAtMs?: number | null,
    isPostScanUpdate = true
  ) {
    if (!Array.isArray(vpsSignals)) return;
    // Cancel any stale optimistic local SL/TP worker job so it cannot overwrite VPS state
    this.rrChangeVersion++;
    this.hasReceivedVpsSignalsSnapshot = true;
    this.lastVpsSignalsAppliedAtMs = Date.now();
    if (typeof lastScanAtMs === 'number' && Number.isFinite(lastScanAtMs) && lastScanAtMs > 0) {
      this.lastVpsScanAtMs = Math.max(this.lastVpsScanAtMs, lastScanAtMs);
    }
    if (isPostScanUpdate) {
      this.hasReceivedVpsPostScanUpdate = true;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const nextIds = new Set<string>();
    const vpsSymbolIdsPresent = new Set<string>();
    const hasBrokerSignalsFromVps = vpsSignals.some((s) => s?.symbolId?.startsWith('bq_broker_'));

    const vpsAnchorBySymbol = new Map<string, number>();
    const vpsPricesBySymbol = new Map<string, number[]>();
    for (const raw of vpsSignals) {
      if (raw?.symbolId && typeof raw.entryPrice === 'number' && Number.isFinite(raw.entryPrice) && raw.entryPrice > 0) {
        const arr = vpsPricesBySymbol.get(raw.symbolId);
        if (arr) arr.push(raw.entryPrice);
        else vpsPricesBySymbol.set(raw.symbolId, [raw.entryPrice]);
      }
    }
    vpsPricesBySymbol.forEach((arr, symId) => {
      arr.sort((a, b) => a - b);
      vpsAnchorBySymbol.set(symId, arr[Math.floor(arr.length / 2)]);
    });

    let anyUpdated = false;
    for (const raw of vpsSignals) {
      const cleaned = sanitizeSignalIndicators(raw);
      if (!cleaned) continue;
      const livePx =
        marketPriceService.getVerifiedLiveQuote(cleaned.symbolId)?.price ??
        marketPriceService.getVerifiedLiveQuote(cleaned.symbolCode)?.price ??
        null;
      const sigAnchor = livePx ?? vpsAnchorBySymbol.get(cleaned.symbolId) ?? null;
      if (isSignalPriceContaminated(cleaned.entryPrice, sigAnchor, 2.5)) continue;
      if (isStaleUnfilledPendingSignal(cleaned, livePx, nowSec)) continue;
      nextIds.add(cleaned.id);
      vpsSymbolIdsPresent.add(cleaned.symbolId);
      this.completedScanSymbolIds.add(cleaned.symbolId);
      const prev = this.signalsMap.get(cleaned.id);
      // Respect authoritative VPS live signal state over stale local opposite/filter closes;
      // only guard a short 30s window against in-flight pre-close packets after manual/broker close.
      if (
        prev &&
        prev.isClosed &&
        (prev.closedReason === 'manual_close' || prev.closedReason === 'broker_close') &&
        typeof prev.closedAtSec === 'number' &&
        nowSec - prev.closedAtSec < 30 &&
        (!cleaned.isClosed || !isExternalCloseReason(cleaned.closedReason))
      ) {
        continue;
      }
      if (!prev || this.hasSignalChanged(prev, cleaned)) {
        this.upsertSignal(cleaned, true);
        anyUpdated = true;
      }
    }

    // Never wipe valid local signals on an empty pre-scan snapshot or when VPS returned 0 signals before VPS broker authority is synced
    const shouldPruneRemovals = isPostScanUpdate || vpsSignals.length > 0;
    if (shouldPruneRemovals) {
      const activeIndCfg = this.getIndicatorConfig();
      const toRemove: string[] = [];
      this.signalsMap.forEach((val, id) => {
        if (nextIds.has(id)) return;
        const valAnchor =
          marketPriceService.getVerifiedLiveQuote(val.symbolId)?.price ??
          marketPriceService.getVerifiedLiveQuote(val.symbolCode)?.price ??
          vpsAnchorBySymbol.get(val.symbolId) ??
          null;
        if (isSignalPriceContaminated(val.entryPrice, valAnchor, 2.5)) {
          toRemove.push(id);
          return;
        }
        const isBrokerSig = val.symbolId.startsWith('bq_broker_');
        if (isBrokerSig && !this.vpsBrokerAuthorityActive && !hasBrokerSignalsFromVps) {
          return;
        }
        const matchesLocalCfg = isSignalMatchingUserConfig(val, undefined, activeIndCfg, {
          checkClosedConfig: true,
        });
        if (matchesLocalCfg && !this.vpsStrategySynced) {
          return;
        }
        const vpsReturnedSymbol = vpsSymbolIdsPresent.has(val.symbolId);
        // Never wipe valid closed historical signals matching the user's active strategy
        // just because the VPS snapshot omitted older history or only pushed live open signals.
        if (val.isClosed && matchesLocalCfg) {
          return;
        }
        if (!vpsReturnedSymbol && matchesLocalCfg) {
          return;
        }
        toRemove.push(id);
      });
      for (const id of toRemove) {
        if (this.removeSignalById(id)) {
          anyUpdated = true;
        }
      }
    }

    if (!(isPostScanUpdate || vpsSignals.length > 0) && this.reconcileOpenOppositeSignals()) {
      anyUpdated = true;
    }

    const wasScanning = this.isScanning;
    if (isPostScanUpdate || vpsSignals.length > 0) {
      this.clearVpsManualScanWait();
      const activeIndCfgForComplete = this.getIndicatorConfig();
      for (const activeId of this.activeScanSymbolIds) {
        const hasTargetingStrategy = AUTO_SIGNAL_INDICATOR_KEYS.some(
          (k) =>
            Boolean(activeIndCfgForComplete[k]?.enabled) &&
            doesStrategyTargetSymbol(
              getStrategySymbolId(activeIndCfgForComplete, k),
              activeId,
              this.resolveKnownSymbol(activeId)?.code
            )
        );
        // Only mark complete from a VPS snapshot when VPS actually supplied signals for this symbol
        // (or when no strategy targets it). Empty VPS pushes must not prematurely hide skeleton loading
        // before local candle history has been scanned.
        if (vpsSymbolIdsPresent.has(activeId) || !hasTargetingStrategy) {
          this.completedScanSymbolIds.add(activeId);
        }
      }
    }
    this.syncScanningSnapshots();
    if (lastScanAtMs) {
      this.lastScanCompletedAtMs = lastScanAtMs;
    }
    if (this.dirtySignalIds.size > 0 || this.deletedSignalIds.size > 0 || this.pendingMarkAllDirty) {
      this.persistSignals();
    }
    if (anyUpdated || isPostScanUpdate || wasScanning !== this.isScanning) {
      this.emitSnapshotThrottled();
    }
  }

  public subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public subscribeConfigChange(listener: () => void): () => void {
    this.configListeners.add(listener);
    return () => {
      this.configListeners.delete(listener);
    };
  }

  public getLastLocalConfigEditAtMs(): number {
    return Math.max(this.lastLocalConfigEditAtMs, this.lastLocalIndicatorEditAtMs);
  }

  public getLastLocalIndicatorEditAtMs(): number {
    return this.lastLocalIndicatorEditAtMs;
  }

  private notifyConfigChangeListeners(): void {
    this.lastLocalConfigEditAtMs = Date.now();
    this.configListeners.forEach((fn) => {
      try {
        fn();
      } catch {
        // ignore
      }
    });
  }

  public getSortedSignals(): AutoSignalItem[] {
    if (!this.sortedSignalsCache) {
      this.sortedSignalsCache = Array.from(this.signalsMap.values()).sort(
        (a, b) => b.createdAtSec - a.createdAtSec || a.timeframeSec - b.timeframeSec
      );
    }
    return this.sortedSignalsCache;
  }

  public getSnapshot(): AutoSignalServiceSnapshot {
    if (this.progressDirty) {
      const progressObj: Record<string, AutoSignalTimeframeProgress> = {};
      this.scanProgress.forEach((v, k) => {
        progressObj[k] = v;
      });
      this.cachedProgressSnapshot = progressObj;
      this.progressDirty = false;
    }
    return {
      signals: this.getSortedSignals(),
      rrRatio: 3,
      slTpConfig: this.cachedSlTpSnapshot,
      indicatorConfig: this.cachedIndicatorSnapshot,
      slPips: this.slTpConfig.slPips,
      tpPips: this.slTpConfig.tp1Pips,
      isScanning: this.isScanning,
      scanningSymbolIds: this.cachedScanningSymbolIdsSnapshot,
      completedScanSymbolIds: this.cachedCompletedScanSymbolIdsSnapshot,
      hasCompletedInitialHydration:
        this.isHydrated ||
        this.hasReceivedVpsSignalsSnapshot ||
        this.completedScanSymbolIds.size > 0,
      scanProgress: this.cachedProgressSnapshot,
      lastScanCompletedAtMs: this.lastScanCompletedAtMs,
      activeScanSymbolIds: this.cachedActiveScanIdsSnapshot,
    };
  }

  private emitSnapshotThrottled(delayMs?: number) {
    if (this.listeners.size === 0) return;
    if (typeof window === 'undefined') {
      this.emitSnapshot();
      return;
    }
    if (this.notifyThrottleTimer !== null) return;
    const effectiveDelay =
      delayMs ?? (this.activeWatchlistSize > 1 ? 380 : 180);
    this.notifyThrottleTimer = window.setTimeout(() => {
      this.notifyThrottleTimer = null;
      this.emitSnapshot();
    }, effectiveDelay);
  }

  private emitSnapshot() {
    if (this.notifyThrottleTimer !== null && typeof window !== 'undefined') {
      clearTimeout(this.notifyThrottleTimer);
      this.notifyThrottleTimer = null;
    }
    if (this.listeners.size === 0) return;
    if (this.notifyRafId !== null && typeof window !== 'undefined') return;
    if (typeof window !== 'undefined' && 'requestAnimationFrame' in window) {
      this.notifyRafId = window.requestAnimationFrame(() => {
        this.notifyRafId = null;
        if (this.listeners.size === 0) return;
        const snap = this.getSnapshot();
        this.listeners.forEach((fn) => {
          try {
            fn(snap);
          } catch {
            // ignore
          }
        });
      });
    } else {
      const snap = this.getSnapshot();
      this.listeners.forEach((fn) => {
        try {
          fn(snap);
        } catch {
          // ignore
        }
      });
    }
  }

  public getRiskReward(): AutoSignalRiskReward {
    return 3;
  }

  public getSlTpConfig(): AutoSignalSlTpConfig {
    return { ...this.slTpConfig };
  }

  public getSlTpPairScopeKey(): string {
    return this.slTpPairScopeKey;
  }

  public getIndicatorConfig(): AutoSignalIndicatorSettings {
    return normalizeIndicatorSettings(this.indicatorConfig);
  }

  public setIndicatorConfig(
    partial: {
      bbma?: Partial<AutoSignalBbmaConfig>;
      grid?: Partial<AutoSignalGridConfig>;
    },
    options?: { rescanSymbols?: SymbolInfo[] }
  ): void {
    const prevConfig = this.indicatorConfig;
    const nextConfig = normalizeIndicatorSettings({
      bbma: {
        ...prevConfig.bbma,
        ...(partial.bbma || {}),
      },
      grid: {
        ...prevConfig.grid,
        ...(partial.grid || {}),
      },
    });
    const prevFullJson = JSON.stringify(prevConfig);
    const nextFullJson = JSON.stringify(nextConfig);

    if (prevFullJson === nextFullJson) return;

    const prevScanKey = this.getIndicatorConfigKey(prevConfig);
    const nextScanKey = this.getIndicatorConfigKey(nextConfig);
    const scanParamsChanged = prevScanKey !== nextScanKey;

    const slTpChangedKeys = AUTO_SIGNAL_INDICATOR_KEYS.filter(
      (k) =>
        this.getSlTpConfigKey(getStrategySlTpConfig(nextConfig, k, this.slTpConfig)) !==
        this.getSlTpConfigKey(getStrategySlTpConfig(prevConfig, k, this.slTpConfig))
    );

    const affectedRescanSymbols = new Set<string>();
    if (scanParamsChanged) {
      for (const k of AUTO_SIGNAL_INDICATOR_KEYS) {
        if (this.getStrategyDetectionPart(k, prevConfig) !== this.getStrategyDetectionPart(k, nextConfig)) {
          affectedRescanSymbols.add(getStrategySymbolId(prevConfig, k));
          affectedRescanSymbols.add(getStrategySymbolId(nextConfig, k));
        }
      }
    }

    this.indicatorConfig = nextConfig;
    this.cachedIndicatorSnapshot = normalizeIndicatorSettings(nextConfig);

    const nextActiveIds = collectStrategySymbolIds(nextConfig, {
      enabledOnly: true,
      fallbackSymbolIds: this.activeScanSymbolIds,
    });
    if (nextActiveIds.join(',') !== this.activeScanSymbolIds.join(',')) {
      this.activeScanSymbolIds = nextActiveIds;
      this.cachedActiveScanIdsSnapshot = [...nextActiveIds];
      if (typeof window !== 'undefined') {
        try {
          localStorage.setItem(LS_SELECTED_SYMBOLS_KEY, JSON.stringify(nextActiveIds));
        } catch {
          // ignore
        }
      }
    }

    const editNowMs = Date.now();
    this.lastLocalIndicatorEditAtMs = editNowMs;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(LS_INDICATOR_CONFIG_KEY, nextFullJson);
        localStorage.setItem(LS_INDICATOR_EDIT_AT_KEY, String(editNowMs));
      } catch {
        // ignore
      }
    }

    if (scanParamsChanged) {
      this.blockedLiveSignalIds.clear();
      // Surgically invalidate scan cache only for symbols whose targeting strategies changed
      for (const pKey of Array.from(this.lastScanMeta.keys())) {
        const sepIdx = pKey.lastIndexOf('_');
        const symId = sepIdx > 0 ? pKey.slice(0, sepIdx) : pKey;
        const symCode = this.resolveKnownSymbol(symId)?.code || '';
        const meta = this.lastScanMeta.get(pKey);
        if (
          affectedRescanSymbols.has(symId) ||
          (meta && meta.indicatorConfigKey !== this.getSymbolDetectionConfigKey(symId, symCode, nextConfig))
        ) {
          this.lastScanMeta.delete(pKey);
        }
      }
      for (const symId of Array.from(this.lastSymbolScanMeta.keys())) {
        const symCode = this.resolveKnownSymbol(symId)?.code || '';
        const meta = this.lastSymbolScanMeta.get(symId);
        if (
          affectedRescanSymbols.has(symId) ||
          (meta && meta.indKey !== this.getSymbolDetectionConfigKey(symId, symCode, nextConfig))
        ) {
          this.lastSymbolScanMeta.delete(symId);
        }
      }
      for (const symId of Array.from(affectedRescanSymbols)) {
        if (symId) {
          this.completedScanSymbolIds.delete(symId);
        }
      }
      for (const symId of Array.from(this.completedScanSymbolIds)) {
        const symCode = this.resolveKnownSymbol(symId)?.code || '';
        const meta = this.lastSymbolScanMeta.get(symId);
        if (
          meta &&
          meta.indKey !== this.getSymbolDetectionConfigKey(symId, symCode, nextConfig)
        ) {
          this.completedScanSymbolIds.delete(symId);
        }
      }
      this.syncScanningSnapshots();

      const staleOpenIds: string[] = [];
      this.signalsMap.forEach((sig, id) => {
        if (!sig.isClosed && !isSignalMatchingUserConfig(sig, undefined, nextConfig)) {
          staleOpenIds.push(id);
        }
      });
      if (staleOpenIds.length > 0) {
        for (const id of staleOpenIds) {
          this.removeSignalById(id);
        }
        this.pendingMarkAllDirty = true;
        this.persistSignals();
      }
    }

    let slTpChangeVer: number | null = null;
    if (slTpChangedKeys.length > 0) {
      slTpChangeVer = ++this.rrChangeVersion;
      const changedSet = new Set(slTpChangedKeys);
      for (const [id, sig] of this.signalsMap.entries()) {
        if (sig.isClosed || !changedSet.has(sig.primaryIndicator)) continue;
        const sigSlTp = getStrategySlTpConfig(
          nextConfig,
          sig.primaryIndicator,
          this.slTpConfig,
          sig.symbolCode
        );
        const liveP =
          marketPriceService.getVerifiedLiveQuote(sig.symbolId)?.price ??
          marketPriceService.getVerifiedLiveQuote(sig.symbolCode)?.price ??
          null;
        const updated = refreshSignalPipsIfStale(
          applySignalSlTpConfig(sig, sigSlTp, 3),
          liveP
        );
        this.signalsMap.set(id, updated);
        this.dirtySignalIds.add(id);
      }
      this.rebuildOpenSignalsIndex();
      this.sortedSignalsCache = null;

      // Invalidate SL/TP keys only for symbols targeted by the edited strategy
      for (const k of slTpChangedKeys) {
        const targetSym = getStrategySymbolId(nextConfig, k);
        for (const pKey of Array.from(this.lastScanMeta.keys())) {
          if (pKey.startsWith(`${targetSym}_`)) {
            this.lastScanMeta.delete(pKey);
          }
        }
        this.lastSymbolScanMeta.delete(targetSym);
      }
    }

    const oppAutoCloseActivated = AUTO_SIGNAL_INDICATOR_KEYS.some(
      (k) =>
        getStrategyBotRules(nextConfig, k).autoCloseOnOppositeSignal &&
        !getStrategyBotRules(prevConfig, k).autoCloseOnOppositeSignal
    );
    if (oppAutoCloseActivated && this.reconcileOpenOppositeSignals()) {
      this.pendingMarkAllDirty = true;
      this.persistSignals();
    }

    this.notifyConfigChangeListeners();
    this.emitSnapshot();

    if (slTpChangeVer !== null) {
      void this.reevaluateAllSignals(slTpChangeVer, slTpChangedKeys);
    }

    if (scanParamsChanged && options?.rescanSymbols && options.rescanSymbols.length > 0) {
      const targetSyms = options.rescanSymbols.filter((s) =>
        AUTO_SIGNAL_INDICATOR_KEYS.some(
          (k) =>
            nextConfig[k]?.enabled &&
            doesStrategyTargetSymbol(getStrategySymbolId(nextConfig, k), s.id, s.code)
        )
      );
      if (targetSyms.length > 0) {
        void this.scanWatchlist(targetSyms, ALL_SCAN_TIMEFRAMES.map((t) => t.value), {
          forceRefresh: false,
        });
      }
    }
  }

  public reconcileIndicatorSymbolsForTradingMode(
    tradingMode: 'backtest' | 'metatrader',
    availableSymbols: SymbolInfo[]
  ): void {
    this.activeTradingMode = tradingMode;
    if (!Array.isArray(availableSymbols) || availableSymbols.length === 0) {
      return;
    }
    const modeSymbols = availableSymbols.filter((s) =>
      this.isSymbolAllowedForTradingMode(s.id, tradingMode)
    );
    if (modeSymbols.length === 0) {
      return;
    }
    const validIds = new Set(modeSymbols.map((s) => s.id));
    const current = this.indicatorConfig;
    const patch: Partial<AutoSignalIndicatorSettings> = {};
    let hasPatch = false;

    for (const key of AUTO_SIGNAL_INDICATOR_KEYS) {
      const curId = getStrategySymbolId(current, key, modeSymbols[0].id);
      let mappedId: string | undefined;

      if (this.isSymbolAllowedForTradingMode(curId, tradingMode) && validIds.has(curId)) {
        mappedId = curId;
      } else {
        const stripped = curId.replace(/^bq_broker_/i, '').replace(/^bq_/i, '');
        const matched = findAnySymbol(stripped, modeSymbols);
        if (matched && validIds.has(matched.id)) {
          mappedId = matched.id;
        } else {
          mappedId =
            (findAnySymbol('XAUUSD', modeSymbols) || modeSymbols[0])?.id;
        }
      }

      if (mappedId && mappedId !== curId) {
        (patch as any)[key] = { ...current[key], symbolId: mappedId };
        hasPatch = true;
      }
    }

    if (hasPatch) {
      this.setIndicatorConfig(patch);
    } else {
      const synced = collectStrategySymbolIds(current, {
        enabledOnly: true,
        fallbackSymbolIds: this.activeScanSymbolIds,
      });
      const resolvedIds = synced
        .map((id) => {
          if (validIds.has(id) && this.isSymbolAllowedForTradingMode(id, tradingMode)) return id;
          const stripped = id.replace(/^bq_broker_/i, '').replace(/^bq_/i, '');
          return findAnySymbol(stripped, modeSymbols)?.id || modeSymbols[0].id;
        })
        .filter((id) => this.isSymbolAllowedForTradingMode(id, tradingMode));
      const deduped = Array.from(new Set(resolvedIds));
      if (deduped.length > 0 && deduped.join(',') !== this.activeScanSymbolIds.join(',')) {
        this.setActiveScanSymbols(deduped);
      }
    }
  }

  private readLegacyBotRulesFallback(): Partial<AutoSignalBotExecutionRules> | null {
    if (typeof window === 'undefined') return null;
    try {
      const raw = localStorage.getItem('mfx_mt_autotrade_config_v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<AutoSignalBotExecutionRules> | null;
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  }

  public resetIndicatorConfig(
    indicatorKey?: AutoSignalIndicatorKey,
    rescanSymbols?: SymbolInfo[]
  ): void {
    if (indicatorKey) {
      this.setIndicatorConfig(
        {
          [indicatorKey]: {
            ...DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS[indicatorKey],
            symbolId: DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS[indicatorKey].symbolId,
            slTpConfig: { ...DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS[indicatorKey].slTpConfig },
            botRules: { ...DEFAULT_AUTO_SIGNAL_BOT_EXECUTION_RULES },
          },
        },
        { rescanSymbols }
      );
      return;
    }
    this.setIndicatorConfig(
      {
        bbma: { ...DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.bbma },
        grid: { ...DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.grid },
      },
      { rescanSymbols }
    );
  }

  public async setSlTpConfigForSymbolScope(
    scopeKey: string,
    partial: Partial<AutoSignalSlTpConfig>
  ): Promise<void> {
    const cleanScopeKey = scopeKey.trim() || 'XAUUSD';
    this.slTpPairScopeKey = cleanScopeKey;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(LS_SL_TP_PAIR_SCOPE_KEY, cleanScopeKey);
      } catch {
        // ignore
      }
    }
    await this.setSlTpConfig(partial);
  }

  public async setSlTpConfig(partial: Partial<AutoSignalSlTpConfig>): Promise<void> {
    const nextConfig = normalizeSlTpConfig({
      ...this.slTpConfig,
      ...partial,
    });
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(LS_SL_TP_PAIR_SCOPE_KEY, this.slTpPairScopeKey);
      } catch {
        // ignore
      }
    }
    if (this.getSlTpConfigKey(nextConfig) === this.getSlTpConfigKey(this.slTpConfig)) {
      return;
    }

    const changeVer = ++this.rrChangeVersion;
    this.slTpConfig = nextConfig;
    this.cachedSlTpSnapshot = { ...nextConfig };
    for (const [id, sig] of this.signalsMap.entries()) {
      if (sig.isClosed) continue;
      const sigSlTp = getStrategySlTpConfig(
        this.indicatorConfig,
        sig.primaryIndicator,
        nextConfig,
        sig.symbolCode
      );
      const liveP =
        marketPriceService.getVerifiedLiveQuote(sig.symbolId)?.price ??
        marketPriceService.getVerifiedLiveQuote(sig.symbolCode)?.price ??
        null;
      const updated = refreshSignalPipsIfStale(
        applySignalSlTpConfig(sig, sigSlTp, 3),
        liveP
      );
      this.signalsMap.set(id, updated);
      this.dirtySignalIds.add(id);
    }
    this.rebuildOpenSignalsIndex();
    this.sortedSignalsCache = null;
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(LS_SL_TP_CONFIG_KEY, JSON.stringify(nextConfig));
      } catch {
        // ignore
      }
    }
    this.notifyConfigChangeListeners();
    this.emitSnapshot();
    // Always reevaluate locally for instant UI & Order Bot feedback; if VPS is authoritative,
    // incoming VPS signal updates increment rrChangeVersion and supersede this cleanly.
    await this.reevaluateAllSignals(changeVer);
  }

  public async setSlTpPips(
    nextSlPips: number | null,
    nextTpPips: number | null
  ): Promise<void> {
    await this.setSlTpConfig({
      slPips: nextSlPips,
      tp1Pips: nextTpPips,
      tp2Pips: nextTpPips,
      tp3Pips: nextTpPips,
    });
  }

  private async reevaluateAllSignals(
    changeVer: number,
    targetIndicators?: AutoSignalIndicatorKey[]
  ): Promise<void> {
    const nextConfig = { ...this.slTpConfig };
    const activeIndCfg = this.getIndicatorConfig();
    const targetSet =
      targetIndicators && targetIndicators.length > 0 ? new Set(targetIndicators) : null;
    const nowSec = Math.floor(Date.now() / 1000);
    const allSorted = this.getSortedSignals();
    const targetSignals = targetSet
      ? allSorted.filter((s) => targetSet.has(s.primaryIndicator))
      : allSorted;

    if (targetSignals.length > 0) {
      const minCreatedByKey = new Map<string, number>();
      for (const sig of targetSignals) {
        const key = `${sig.symbolId}_${sig.timeframeSec}`;
        const prevMin = minCreatedByKey.get(key);
        if (prevMin === undefined || sig.createdAtSec < prevMin) {
          minCreatedByKey.set(key, sig.createdAtSec);
        }
      }

      const candlesByKey: Record<string, Candle[]> = {};
      const lowerCandlesByKey: Record<string, Candle[]> = {};
      const livePricesByCode: Record<string, number> = {};
      const checkedKeys = new Set<string>();
      const checkedLtfKeys = new Set<string>();

      const activeScopeSet = new Set(this.activeScanSymbolIds);
      for (let i = 0; i < targetSignals.length; i++) {
        const sig = targetSignals[i];
        const key = `${sig.symbolId}_${sig.timeframeSec}`;
        const minSignalSec = minCreatedByKey.get(key) ?? sig.createdAtSec;
        const minSec = minSignalSec - sig.timeframeSec * 2;
        const symObj = this.resolveKnownSymbol(sig.symbolId);
        const shouldBackfillFromNetwork =
          !sig.isClosed || activeScopeSet.size === 0 || activeScopeSet.has(sig.symbolId);
        if (!checkedKeys.has(key)) {
          checkedKeys.add(key);
          let cached = this.getCandleMemEntry(key)?.candles || null;
          if (!cached || cached.length <= 400) {
            const syncMem = loadCandlesCache(sig.symbolId, sig.timeframeSec);
            const idbCached =
              syncMem && syncMem.length > 400
                ? syncMem
                : await loadCandlesCacheAsync(sig.symbolId, sig.timeframeSec);
            cached =
              idbCached && idbCached.length > (syncMem?.length || 0)
                ? idbCached
                : syncMem || cached;
          }
          if (changeVer !== this.rrChangeVersion) return;
          if (
            shouldBackfillFromNetwork &&
            (!cached || cached.length === 0 || cached[0].time > minSignalSec) &&
            symObj
          ) {
            const loaded = await this.fetchCandlesForTimeframeIsolated(symObj, sig.timeframeSec, false);
            if (changeVer !== this.rrChangeVersion) return;
            if (loaded && loaded.length > 0) {
              cached = loaded;
            }
          }
          if (cached && cached.length > 0) {
            const cachedSig = this.getCandleArraySignature(cached);
            if (this.workerCandleSignatures.get(key) !== cachedSig) {
              const firstIdx = cached.findIndex((c) => c.time >= minSec);
              candlesByKey[key] = firstIdx > 0 ? cached.slice(firstIdx) : cached;
            }
          }
        }
        const ltfSec = getPreferredLowerTimeframe(sig.timeframeSec);
        if (ltfSec && !checkedLtfKeys.has(key)) {
          checkedLtfKeys.add(key);
          const ltfCacheKey = `${sig.symbolId}_${ltfSec}`;
          let ltfCached = this.getCandleMemEntry(ltfCacheKey)?.candles || null;
          if (!ltfCached || ltfCached.length <= 400) {
            const syncLtf = loadCandlesCache(sig.symbolId, ltfSec);
            const idbLtf =
              syncLtf && syncLtf.length > 400
                ? syncLtf
                : await loadCandlesCacheAsync(sig.symbolId, ltfSec);
            ltfCached =
              idbLtf && idbLtf.length > (syncLtf?.length || 0)
                ? idbLtf
                : syncLtf || ltfCached;
          }
          if (changeVer !== this.rrChangeVersion) return;
          if (shouldBackfillFromNetwork && (!ltfCached || ltfCached.length === 0) && symObj) {
            const loadedLtf = await this.fetchCandlesForTimeframeIsolated(symObj, ltfSec, false);
            if (changeVer !== this.rrChangeVersion) return;
            if (loadedLtf && loadedLtf.length > 0) {
              ltfCached = loadedLtf;
            }
          }
          if (ltfCached && ltfCached.length > 0) {
            const ltfSig = this.getCandleArraySignature(ltfCached);
            if (this.workerCandleSignatures.get(ltfCacheKey) !== ltfSig) {
              const firstIdx = ltfCached.findIndex((c) => c.time >= minSec);
              lowerCandlesByKey[key] = firstIdx > 0 ? ltfCached.slice(firstIdx) : ltfCached;
            }
          }
        }
        if (livePricesByCode[sig.symbolCode] === undefined) {
          const liveQ =
            marketPriceService.getVerifiedLiveQuote(sig.symbolId) ||
            marketPriceService.getVerifiedLiveQuote(sig.symbolCode);
          if (liveQ && liveQ.price > 0) {
            livePricesByCode[sig.symbolCode] = liveQ.price;
          }
        }
        if (i > 0 && i % 20 === 0) {
          await yieldToMainThread();
          if (changeVer !== this.rrChangeVersion) return;
        }
      }

      const worker = this.getWorker();
      if (worker) {
        const jobId = `rr_${++this.jobCounter}_${Date.now()}`;
        try {
          const updatedList = await new Promise<AutoSignalItem[]>((resolve, reject) => {
            const timeout = window.setTimeout(() => {
              this.pendingWorkerJobs.delete(jobId);
              reject(new Error('RR worker timeout'));
            }, 15000);
            this.pendingWorkerJobs.set(jobId, {
              resolve: (res) => {
                clearTimeout(timeout);
                if (res.type === 'REEVALUATE_RESULT') resolve(res.signals);
                else reject(new Error('Unexpected worker response'));
              },
              reject: (err) => {
                clearTimeout(timeout);
                reject(err);
              },
            });
            const req: SignalWorkerRequest = {
              type: 'REEVALUATE_SIGNALS_RR',
              jobId,
              signals: targetSignals,
              rrRatio: 3,
              slTpConfig: nextConfig,
              indicatorConfig: activeIndCfg,
              slPips: nextConfig.slPips,
              tpPips: null,
              candlesByKey,
              lowerCandlesByKey,
              livePricesByCode,
              nowSec,
            };
            worker.postMessage(req);
          });

          if (changeVer !== this.rrChangeVersion) return;
          const reconciled = reconcileOppositeSignalsWithCandles(
            updatedList,
            (symId, tfSec) => {
              const k = `${symId}_${tfSec}`;
              return {
                tfCandles: candlesByKey[k],
                lowerTfCandles: lowerCandlesByKey[k],
              };
            },
            { indicatorConfig: activeIndCfg }
          ).nextSignals;
          for (const s of reconciled) {
            this.upsertSignal(s, true);
          }
          this.rebuildOpenSignalsIndex();
          this.sortedSignalsCache = null;
        } catch {
          if (changeVer !== this.rrChangeVersion) return;
          await this.recomputeAllLocal(
            nextConfig,
            nowSec,
            changeVer,
            candlesByKey,
            lowerCandlesByKey,
            targetSet
          );
        }
      } else {
        await this.recomputeAllLocal(
          nextConfig,
          nowSec,
          changeVer,
          candlesByKey,
          lowerCandlesByKey,
          targetSet
        );
      }

      if (changeVer !== this.rrChangeVersion) return;
      this.persistSignals(targetSet === null);
    }

    this.emitSnapshot();
  }

  private async recomputeAllLocal(
    nextConfig: AutoSignalSlTpConfig,
    nowSec: number,
    changeVer?: number,
    candlesByKey?: Record<string, Candle[]>,
    lowerCandlesByKey?: Record<string, Candle[]>,
    targetSet?: Set<AutoSignalIndicatorKey> | null
  ) {
    const activeIndCfg = this.getIndicatorConfig();
    const entries = Array.from(this.signalsMap.entries()).filter(([, sig]) =>
      targetSet ? targetSet.has(sig.primaryIndicator) : true
    );
    const resolvedCandles: Record<string, Candle[]> = { ...(candlesByKey || {}) };
    const resolvedLowerCandles: Record<string, Candle[] | undefined> = {
      ...(lowerCandlesByKey || {}),
    };

    for (let i = 0; i < entries.length; i++) {
      if (changeVer !== undefined && changeVer !== this.rrChangeVersion) return;
      const [id, sig] = entries[i];
      const key = `${sig.symbolId}_${sig.timeframeSec}`;
      const tfCandles =
        resolvedCandles[key] ||
        this.candleMemCache.get(key)?.candles ||
        loadCandlesCache(sig.symbolId, sig.timeframeSec) ||
        [];
      if (tfCandles.length > 0 && !resolvedCandles[key]) {
        resolvedCandles[key] = tfCandles;
      }
      const ltfSec = getPreferredLowerTimeframe(sig.timeframeSec);
      const ltfCandles =
        resolvedLowerCandles[key] ??
        (ltfSec
          ? this.candleMemCache.get(`${sig.symbolId}_${ltfSec}`)?.candles ||
            loadCandlesCache(sig.symbolId, ltfSec) ||
            undefined
          : undefined);
      if (ltfCandles && ltfCandles.length > 0 && !resolvedLowerCandles[key]) {
        resolvedLowerCandles[key] = ltfCandles;
      }
      const liveP =
        marketPriceService.getVerifiedLiveQuote(sig.symbolId)?.price ??
        marketPriceService.getVerifiedLiveQuote(sig.symbolCode)?.price ??
        null;
      const sigSlTp = getStrategySlTpConfig(
        activeIndCfg,
        sig.primaryIndicator,
        nextConfig,
        sig.symbolCode
      );
      this.signalsMap.set(
        id,
        recomputeSignalForRiskReward(
          sig,
          3,
          tfCandles,
          ltfCandles,
          liveP,
          nowSec,
          sigSlTp.slPips,
          null,
          sigSlTp,
          { includeClosed: true }
        )
      );
      this.dirtySignalIds.add(id);
      if (i > 0 && i % 25 === 0) {
        await yieldToMainThread();
      }
    }
    const reconcileInput = entries
      .map(([id]) => this.signalsMap.get(id))
      .filter((s): s is AutoSignalItem => Boolean(s));
    const { changed: oppChanged } = reconcileOppositeSignalsWithCandles(
      reconcileInput,
      (symId, tfSec) => {
        const k = `${symId}_${tfSec}`;
        return {
          tfCandles: resolvedCandles[k] || this.candleMemCache.get(k)?.candles,
          lowerTfCandles: resolvedLowerCandles[k],
        };
      },
      { indicatorConfig: activeIndCfg }
    );
    for (const closedSig of oppChanged) {
      this.upsertSignal(closedSig, true);
    }
    this.rebuildOpenSignalsIndex();
    this.sortedSignalsCache = null;
  }

  private isBrokerSymbol(symbol: SymbolInfo): boolean {
    return Boolean(symbol.isBrokerLive || symbol.id.startsWith('bq_broker_'));
  }

  public setAvailableSymbols(symbols: SymbolInfo[]): void {
    this.availableSymbolsMap.clear();
    if (Array.isArray(symbols)) {
      for (const s of symbols) {
        if (s && s.id) {
          this.availableSymbolsMap.set(s.id, s);
        }
      }
    }
  }

  public updateBackgroundPrimarySymbol(primarySymbol: SymbolInfo): void {
    if (primarySymbol && primarySymbol.id) {
      this.primarySymbol = primarySymbol;
    }
  }

  private resolveKnownSymbol(symbolId: string): SymbolInfo | undefined {
    const dyn = this.availableSymbolsMap.get(symbolId);
    if (dyn) return dyn;
    const direct = ALL_SYMBOLS.find((s) => s.id === symbolId);
    if (direct) return direct;
    if (symbolId.startsWith('bq_broker_')) {
      const rawCode = symbolId.slice('bq_broker_'.length);
      const rawBroker = journalService
        .getBrokerSymbols()
        .find((b) => b.symbol === rawCode || b.symbol.toLowerCase() === rawCode.toLowerCase());
      if (rawBroker) {
        return buildBrokerSymbolInfo(rawBroker);
      }
    }
    return findAnySymbol(symbolId, Array.from(this.availableSymbolsMap.values()));
  }

  public setActiveScanSymbols(symbolIds: string[]) {
    const valid = Array.from(
      new Set(
        symbolIds.filter(
          (id) =>
            typeof id === 'string' &&
            this.isSymbolAllowedForTradingMode(id, this.activeTradingMode) &&
            (this.availableSymbolsMap.has(id) ||
              ALL_SYMBOLS.some((s) => s.id === id) ||
              id.startsWith('bq_broker_'))
        )
      )
    );
    if (valid.length === 0) return;
    if (
      valid.length === this.activeScanSymbolIds.length &&
      valid.every((id, idx) => id === this.activeScanSymbolIds[idx])
    ) {
      return;
    }
    this.activeScanSymbolIds = valid;
    this.cachedActiveScanIdsSnapshot = [...valid];
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(LS_SELECTED_SYMBOLS_KEY, JSON.stringify(valid));
      } catch {
        // ignore
      }
    }
    this.emitSnapshot();
    this.notifyConfigChangeListeners();
  }

  public getCandlesForSignalOverlay(symbolId: string, timeframeSec: number): Candle[] {
    return (
      this.getCandleMemEntry(`${symbolId}_${timeframeSec}`)?.candles ||
      loadCandlesCache(symbolId, timeframeSec) ||
      []
    );
  }

  private isCacheFreshForTimeframe(
    cached: Candle[],
    timeframeSec: number,
    nowSec: number
  ): boolean {
    if (!cached || cached.length < 36) return false;
    const lastBar = cached[cached.length - 1];
    if (!lastBar) return false;
    const ageSec = Math.max(0, nowSec - lastBar.time);
    if (ageSec <= Math.max(timeframeSec * 3, 180)) {
      return true;
    }
    // Market is closed over weekend (Fri ~21:00 UTC -> Sun ~21:00 UTC): keep cached dataset without redundant re-fetches
    if (isWeekendMarketBreak(lastBar.time, nowSec)) {
      return true;
    }
    return false;
  }

  private buildIsolatedHistoryUrl(
    symbol: SymbolInfo,
    timeframeSec: number,
    cached: Candle[] | null,
    forceRefresh: boolean
  ): { url: string; canFetchDelta: boolean } {
    const { fetchInterval } = mapGranularityToBiquoteInterval(timeframeSec);
    const minDeepThreshold = timeframeSec >= 86400 ? 350 : 2000;
    const canFetchDelta = Boolean(cached && cached.length >= minDeepThreshold && !forceRefresh);
    const lastCachedTime = cached && cached.length > 0 ? cached[cached.length - 1].time : 0;
    const queryCode = this.isBrokerSymbol(symbol)
      ? resolveCanonicalSymbolCode(symbol.brokerSymbol || symbol.code)
      : symbol.code;
    const initialLimit =
      timeframeSec <= 300
        ? 15000
        : timeframeSec <= 1800
          ? 10000
          : timeframeSec <= 14400
            ? 6500
            : 4000;
    const path = canFetchDelta
      ? `/api/tradingview/history?symbol=${encodeURIComponent(queryCode)}&interval=${fetchInterval}&start=${Math.max(1, lastCachedTime - timeframeSec * 5)}&limit=1000&granularity=${timeframeSec}`
      : `/api/tradingview/history?symbol=${encodeURIComponent(queryCode)}&interval=${fetchInterval}&limit=${initialLimit}&granularity=${timeframeSec}`;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return {
      url: origin ? `${origin}${path}` : path,
      canFetchDelta,
    };
  }

  /**
   * Independent OHLC loader per timeframe — never mutates chart state or active subscriptions.
   */
  public async fetchCandlesForTimeframeIsolated(
    symbol: SymbolInfo,
    timeframeSec: number,
    forceRefresh = false
  ): Promise<Candle[]> {
    const key = `${symbol.id}_${timeframeSec}`;
    const ttlMs = timeframeSec <= 300 ? 45_000 : timeframeSec <= 3600 ? 75_000 : 150_000;
    const mem = this.getCandleMemEntry(key);
    if (!forceRefresh && mem && mem.candles.length >= 36 && Date.now() - mem.fetchedAtMs < ttlMs) {
      return mem.candles;
    }

    const inflight = this.inflightFetches.get(key);
    if (inflight) return inflight;

    const promise = (async (): Promise<Candle[]> => {
      try {
        const nowSec = Math.floor(Date.now() / 1000);

        // For broker symbols without native M3 (MT4), derive 3m from 1m; for TradingView fetch native 3m directly (3x deeper history!)
        if (timeframeSec === 180 && this.isBrokerSymbol(symbol)) {
          const base1m = await this.fetchCandlesForTimeframeIsolated(symbol, 60, forceRefresh);
          if (base1m.length > 0) {
            await yieldToMainThread();
            const derived = deduplicateCollidingBarsClient(aggregateCandlesToTimeframe(base1m, 180), 180);
            if (derived.length >= 20) {
              this.setCandleMemEntry(key, derived);
              return derived;
            }
          }
        }

        if (timeframeSec === 604800) {
          const base1d = await this.fetchCandlesForTimeframeIsolated(symbol, 86400, forceRefresh);
          if (base1d.length >= 14) {
            await yieldToMainThread();
            const derived1w = deduplicateCollidingBarsClient(
              aggregateCandlesToTimeframe(base1d, 604800),
              604800
            );
            if (derived1w.length >= 36) {
              this.setCandleMemEntry(key, derived1w);
              return derived1w;
            }
          }
        }

        // Load existing fast memCache / deep IndexedDB cache first (never stop at a compact localStorage slice!)
        const syncMem = loadCandlesCache(symbol.id, timeframeSec);
        const idbCached =
          syncMem && syncMem.length > 400
            ? null
            : await loadCandlesCacheAsync(symbol.id, timeframeSec);
        const rawCached =
          idbCached && idbCached.length > (syncMem?.length || 0) ? idbCached : syncMem;
        const cached =
          rawCached && rawCached.length >= 60 && isCandlesMatchingGranularity(rawCached, timeframeSec)
            ? rawCached
            : null;

        const isBrokerSym = this.isBrokerSymbol(symbol);
        const minDeepThreshold = isBrokerSym
          ? 250
          : timeframeSec >= 86400
            ? 1000
            : timeframeSec >= 14400
              ? 1500
              : 2500;
        if (!forceRefresh && cached && cached.length >= minDeepThreshold && this.isCacheFreshForTimeframe(cached, timeframeSec, nowSec)) {
          this.setCandleMemEntry(key, cached);
          return cached;
        }

        // Connected MetaTrader broker feed: load authentic broker OHLC bars directly so entry/SL/TP/decimals match the account
        if (isBrokerSym) {
          const brokerCode = symbol.brokerSymbol || symbol.code;
          if (journalService.getSession() && brokerCode) {
            const brokerRaw = await journalService.fetchBrokerBars(brokerCode, timeframeSec, 1000);
            await yieldToMainThread();
            let brokerCandles = brokerRaw
              .filter(
                (c) =>
                  Number.isFinite(c.time) &&
                  c.time > 0 &&
                  Number.isFinite(c.open) &&
                  c.open > 0 &&
                  Number.isFinite(c.close) &&
                  c.close > 0
              )
              .sort((a, b) => a.time - b.time);

            if (timeframeSec > 60 && brokerCandles.length > 1) {
              if (!isCandlesMatchingGranularity(brokerCandles, timeframeSec)) {
                brokerCandles = aggregateCandlesToTimeframe(brokerCandles, timeframeSec);
              }
              brokerCandles = deduplicateCollidingBarsClient(brokerCandles, timeframeSec);
            }

            brokerCandles = sanitizeCrossSymbolOutlierCandles(brokerCandles, null, timeframeSec);
            if (brokerCandles.length > 0) {
              const freshAnchor = getMedianClosePrice(brokerCandles.slice(-Math.min(brokerCandles.length, 60)));
              const cleanCached = cached && cached.length > 0
                ? sanitizeCrossSymbolOutlierCandles(cached, freshAnchor, timeframeSec)
                : [];
              const mergedBroker =
                cleanCached.length > 0
                  ? mergeCandleArrays(cleanCached, brokerCandles, timeframeSec)
                  : brokerCandles;

              const verifiedBrokerLive =
                marketPriceService.getVerifiedLiveQuote(symbol.id) ||
                marketPriceService.getVerifiedLiveQuote(brokerCode);
              if (verifiedBrokerLive && verifiedBrokerLive.price > 0 && mergedBroker.length > 0) {
                const lastBar = mergedBroker[mergedBroker.length - 1];
                const gran = Math.max(60, timeframeSec);
                const quoteSec = Math.floor((verifiedBrokerLive.quoteTs ?? verifiedBrokerLive.updatedAt) / 1000);
                const quoteBucket = Math.floor(quoteSec / gran) * gran;
                if (
                  lastBar &&
                  lastBar.time === quoteBucket &&
                  !isPriceRatioOutlier(verifiedBrokerLive.price, lastBar.close, 2.5)
                ) {
                  mergedBroker[mergedBroker.length - 1] = {
                    ...lastBar,
                    close: verifiedBrokerLive.price,
                    high: Math.max(lastBar.high, verifiedBrokerLive.price),
                    low: Math.min(lastBar.low, verifiedBrokerLive.price),
                  };
                }
              }

              this.setCandleMemEntry(key, mergedBroker);
              saveCandlesCache(symbol.id, timeframeSec, mergedBroker, { immediate: true });
              return mergedBroker;
            }
          }
          if (cached && cached.length > 0) {
            this.setCandleMemEntry(key, cached);
            return cached;
          }
          return mem?.candles || [];
        }

        // Offload HTTP fetch, JSON.parse, sorting, aggregation, deduplication & merging to Web Worker when available
        const { url } = this.buildIsolatedHistoryUrl(symbol, timeframeSec, cached, forceRefresh);
        const workerCandles = await this.runWorkerFetchCandles(
          symbol.id,
          timeframeSec,
          url,
          cached ?? undefined
        );
        if (workerCandles && workerCandles.length > 0) {
          markCandlesVerifiedClean(workerCandles, timeframeSec);
          this.setCandleMemEntry(key, workerCandles);
          saveCandlesCache(symbol.id, timeframeSec, workerCandles, { immediate: true });
          return workerCandles;
        }

        // Main-thread fallback ONLY if Web Worker is unavailable or timed out
        const res = await fetch(url, { signal: AbortSignal.timeout(22000) });
        if (!res.ok) {
          throw new Error(`HTTP ${res.status}`);
        }
        const data: BiquoteOHLCResponse = await res.json();
        await yieldToMainThread();
        if (!data || !Array.isArray(data.bars) || data.bars.length === 0) {
          if (cached && cached.length > 0) {
            this.setCandleMemEntry(key, cached);
            return cached;
          }
          return mem?.candles || [];
        }

        let candles: Candle[] = data.bars
          .map((b) => ({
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
            (c) =>
              Number.isFinite(c.time) &&
              c.time > 0 &&
              Number.isFinite(c.close) &&
              c.close > 0
          )
          .sort((a, b) => a.time - b.time);

        await yieldToMainThread();

        if (timeframeSec > 60 && candles.length > 1) {
          if (!isCandlesMatchingGranularity(candles, timeframeSec)) {
            candles = aggregateCandlesToTimeframe(candles, timeframeSec);
          }
          candles = deduplicateCollidingBarsClient(candles, timeframeSec);
        }

        const mergedCandles =
          cached && cached.length > 0
            ? mergeCandleArrays(cached, candles, timeframeSec)
            : candles;

        if (mergedCandles.length > 0) {
          markCandlesVerifiedClean(mergedCandles, timeframeSec);
          this.setCandleMemEntry(key, mergedCandles);
          saveCandlesCache(symbol.id, timeframeSec, mergedCandles, { immediate: true });
        }
        return mergedCandles;
      } catch {
        const fallback = await loadCandlesCacheAsync(symbol.id, timeframeSec);
        if (fallback && fallback.length > 0) {
          this.setCandleMemEntry(key, fallback);
          return fallback;
        }
        return mem?.candles || [];
      } finally {
        this.inflightFetches.delete(key);
      }
    })();

    this.inflightFetches.set(key, promise);
    return promise;
  }

  private getClosedTipTimestamp(candles: Candle[], tfSec: number, nowSec: number): number {
    if (!candles || candles.length < 2) return 0;
    let idx = candles.length - 1;
    while (idx > 0 && candles[idx].time + tfSec > nowSec) {
      idx--;
    }
    return candles[Math.max(0, idx)].time;
  }

  private refreshOpenSignalsForTimeframe(
    symbolId: string,
    symbolCode: string,
    tfSec: number,
    tfCandles: Candle[],
    ltfCandles: Candle[] | undefined,
    livePrice: number | null,
    nowSec: number
  ) {
    const cleanCode = symbolCode.toUpperCase();
    const openIds = this.openSignalsByCode.get(cleanCode);
    if (!openIds || openIds.size === 0) return;

    const latestBarTime = tfCandles.length > 0 ? tfCandles[tfCandles.length - 1].time : null;
    let anyActivated = false;
    openIds.forEach((id) => {
      const sig = this.signalsMap.get(id);
      if (!sig || sig.isClosed || sig.symbolId !== symbolId || sig.timeframeSec !== tfSec) return;
      const updated = evaluateSignalStatusFromCandles(sig, tfCandles, ltfCandles, livePrice, nowSec);
      if (isStaleUnfilledPendingSignal(updated, livePrice, nowSec, latestBarTime)) {
        this.removeSignalById(id);
        return;
      }
      if (
        sig.status === 'PENDING' &&
        updated.status !== 'PENDING' &&
        !updated.isClosed &&
        this.isActivationBlockedByProtection(sig, livePrice, nowSec)
      ) {
        this.recordBlockedSignalIds([id]);
        this.removeSignalById(id);
        return;
      }
      if (
        updated.status !== sig.status ||
        updated.isClosed !== sig.isClosed ||
        updated.activatedAtSec !== sig.activatedAtSec ||
        updated.tp1HitAtSec !== sig.tp1HitAtSec ||
        updated.tp2HitAtSec !== sig.tp2HitAtSec ||
        updated.tp3HitAtSec !== sig.tp3HitAtSec ||
        updated.slHitAtSec !== sig.slHitAtSec ||
        Boolean(updated.beTriggered) !== Boolean(sig.beTriggered) ||
        updated.beHitAtSec !== sig.beHitAtSec ||
        updated.closedReason !== sig.closedReason
      ) {
        this.upsertSignal(updated, true);
        if (sig.status === 'PENDING' && updated.status !== 'PENDING') {
          anyActivated = true;
        }
      }
    });
    if (anyActivated) {
      this.reconcileOpenOppositeSignals(symbolId);
    }
  }

  /**
   * Scans a single symbol across all requested timeframes independently via Web Worker.
   */
  public async scanSymbolAcrossTimeframes(
    symbol: SymbolInfo,
    timeframesSec: number[] = ALL_SCAN_TIMEFRAMES.map((t) => t.value),
    options?: {
      forceRefresh?: boolean;
      background?: boolean;
      keepScanningFlag?: boolean;
      watchlistRunId?: number;
      isMultiPair?: boolean;
      allowLocalHistoryScan?: boolean;
    }
  ): Promise<AutoSignalItem[]> {
    const forceRefresh = Boolean(options?.forceRefresh);
    const isBackground = Boolean(options?.background);
    const keepScanningFlag = Boolean(options?.keepScanningFlag);
    const expectedWatchlistRunId = options?.watchlistRunId;
    const isMultiPair = Boolean(options?.isMultiPair);
    const isWatchlistCancelled = () =>
      expectedWatchlistRunId !== undefined && expectedWatchlistRunId !== this.watchlistRunId;

    // Avoid double browser/VPS live scanning while VPS is authoritative AND already supplying/synced,
    // while still allowing local history reconstruction over downloaded candle caches.
    const isVpsAuth = this.isVpsAuthoritativeForSymbol(symbol);
    const allowLocalHistoryScan = Boolean(options?.allowLocalHistoryScan);
    if (isVpsAuth) {
      if (!isBackground || forceRefresh) {
        const sent = vpsStreamService.requestSignals();
        if (this.vpsSignalSyncHandler && (!sent || forceRefresh)) {
          void this.vpsSignalSyncHandler(forceRefresh);
        }
        if (forceRefresh && (sent || this.vpsSignalSyncHandler) && !allowLocalHistoryScan) {
          this.startVpsManualScanWait();
        }
      }
      if (!allowLocalHistoryScan && !this.shouldRunLocalFallbackScan(symbol)) {
        return this.getSortedSignals().filter((s) => s.symbolId === symbol.id);
      }
    }
    const historyOnlyMerge =
      isVpsAuth &&
      (allowLocalHistoryScan ||
        this.hasMatchingSignalsForSymbol(symbol.id, this.getIndicatorConfig(), symbol.code));
    const validTfs = timeframesSec.filter((t) => t >= 60);
    if (validTfs.length === 0) return [];

    const startIndicatorConfig = this.getIndicatorConfig();
    const hasAnyTargetStrategy = AUTO_SIGNAL_INDICATOR_KEYS.some(
      (k) =>
        Boolean(startIndicatorConfig[k]?.enabled) &&
        doesStrategyTargetSymbol(
          getStrategySymbolId(startIndicatorConfig, k),
          symbol.id,
          symbol.code
        )
    );
    if (!hasAnyTargetStrategy) {
      for (const tfSec of validTfs) {
        const pKey = `${symbol.id}_${tfSec}`;
        this.lastScanMeta.delete(pKey);
        this.replaceSignalsForSymbolTimeframe(symbol.id, tfSec, [], {
          indicatorConfig: startIndicatorConfig,
          isDeactivatedTf: true,
        });
      }
      return [];
    }

    const startIndicatorKey = this.getSymbolDetectionConfigKey(
      symbol.id,
      symbol.code,
      startIndicatorConfig
    );
    const startSlTpConfig = { ...this.slTpConfig };
    const startSlTpKey = this.getSymbolSlTpKey(
      symbol.id,
      symbol.code,
      startIndicatorConfig,
      startSlTpConfig
    );
    const startRrVer = this.rrChangeVersion;

    // Avoid redundant immediate rescans when user switches back and forth between tabs (unless settings changed)
    if (!forceRefresh) {
      const lastMeta = this.lastSymbolScanMeta.get(symbol.id);
      if (
        lastMeta &&
        lastMeta.indKey === startIndicatorKey &&
        lastMeta.slTpKey === startSlTpKey &&
        Date.now() - lastMeta.ts < (isBackground || isMultiPair ? 45_000 : 25_000)
      ) {
        return [];
      }
    }

    const runId = ++this.scanQueueRunId;
    this.beginSymbolScan(symbol.id);

    for (const tfSec of validTfs) {
      const pKey = `${symbol.id}_${tfSec}`;
      if (!this.scanProgress.has(pKey) || forceRefresh) {
        const cachedCandles = this.candleMemCache.get(pKey)?.candles;
        this.setScanProgressEntry(pKey, {
          timeframeSec: tfSec,
          timeframeLabel: formatSignalTimeframeLabel(tfSec),
          status: 'loading',
          candleCount: cachedCandles?.length || 0,
          ...this.getCandleBounds(cachedCandles),
          signalsFound: this.scanProgress.get(pKey)?.signalsFound || 0,
        });
      }
    }
    if (!isBackground && !keepScanningFlag) {
      this.emitSnapshot();
    } else if (!isBackground) {
      this.emitSnapshotThrottled();
    }

    const collected: AutoSignalItem[] = [];
    let scanAbortedByConfigChange = false;
    let activeTfAttempted = 0;
    let usableTfCount = 0;
    try {

    // Order base timeframes first so derived/LTF candles (1m, 5m, 15m, 1h, 4h, 1d) are warm in cache & worker
    const orderedTfs = [...validTfs].sort((a, b) => {
      const priority = (tf: number) => {
        if (tf === 60) return 0;
        if (tf === 300) return 1;
        if (tf === 900) return 2;
        if (tf === 1800) return 3;
        if (tf === 3600) return 4;
        if (tf === 14400) return 5;
        if (tf === 86400) return 6;
        if (tf === 180) return 7;
        return 8;
      };
      return priority(a) - priority(b);
    });

    const scanSingleTf = async (tfSec: number) => {
      if (
        scanAbortedByConfigChange ||
        isWatchlistCancelled() ||
        this.getSymbolDetectionConfigKey(symbol.id, symbol.code, this.getIndicatorConfig()) !==
          startIndicatorKey ||
        this.rrChangeVersion !== startRrVer
      ) {
        scanAbortedByConfigChange = true;
        return;
      }
      if (isBackground && typeof document !== 'undefined' && document.visibilityState === 'hidden') {
        return;
      }
      if ((isBackground || isMultiPair) && (this.isUserInteracting || idleScheduler.getIsInteracting())) {
        await this.waitForCalmMainThread();
        if (isWatchlistCancelled()) {
          scanAbortedByConfigChange = true;
          return;
        }
      }

      const pKey = `${symbol.id}_${tfSec}`;
      const tfLabel = formatSignalTimeframeLabel(tfSec);
      const activeAtStart = AUTO_SIGNAL_INDICATOR_KEYS.some((k) =>
        isIndicatorActiveOnSymbolAndTimeframe(startIndicatorConfig, k, symbol.id, tfSec, symbol.code)
      );
      if (!activeAtStart) {
        this.lastScanMeta.delete(pKey);
        this.replaceSignalsForSymbolTimeframe(symbol.id, tfSec, [], {
          indicatorConfig: startIndicatorConfig,
          isDeactivatedTf: true,
        });
        const cachedCandles = this.candleMemCache.get(pKey)?.candles;
        this.setScanProgressEntry(pKey, {
          timeframeSec: tfSec,
          timeframeLabel: tfLabel,
          status: 'ready',
          candleCount: cachedCandles?.length || 0,
          ...this.getCandleBounds(cachedCandles),
          signalsFound: 0,
          lastScannedAtMs: Date.now(),
        });
        if (!isBackground && !isMultiPair) this.emitSnapshotThrottled();
        return;
      }
      activeTfAttempted += 1;

      const nowSec = Math.floor(Date.now() / 1000);
      const ltfSec = getPreferredLowerTimeframe(tfSec);
      const ltfKey = ltfSec ? `${symbol.id}_${ltfSec}` : undefined;
      const livePrice =
        marketPriceService.getVerifiedLiveQuote(symbol.id)?.price ??
        marketPriceService.getVerifiedLiveQuote(symbol.code)?.price ??
        null;

      try {
        // 1. Check fast memory / IndexedDB cache first
        let tfCandles: Candle[] | null = null;
        const mem = this.getCandleMemEntry(pKey);
        const ttlMs = tfSec <= 300 ? 45_000 : tfSec <= 3600 ? 75_000 : 150_000;
        if (!forceRefresh && mem && mem.candles.length >= 36 && Date.now() - mem.fetchedAtMs < ttlMs) {
          tfCandles = mem.candles;
        }

        const isBrokerSym = this.isBrokerSymbol(symbol);
        if (!tfCandles && tfSec !== 604800) {
          const syncMem = loadCandlesCache(symbol.id, tfSec);
          const idbCached =
            syncMem && syncMem.length > 400
              ? null
              : await loadCandlesCacheAsync(symbol.id, tfSec);
          const cached =
            idbCached && idbCached.length > (syncMem?.length || 0) ? idbCached : syncMem;
          if (isWatchlistCancelled()) {
            scanAbortedByConfigChange = true;
            return;
          }
          const minDeepThreshold = isBrokerSym ? 60 : tfSec >= 86400 ? 180 : 300;
          const isFreshOrReusable = Boolean(
            cached &&
              cached.length >= minDeepThreshold &&
              isCandlesMatchingGranularity(cached, tfSec) &&
              (this.isCacheFreshForTimeframe(cached, tfSec, nowSec) ||
                historyOnlyMerge ||
                (!isBackground && cached.length >= (isBrokerSym ? 120 : 500)))
          );

          if ((!forceRefresh || (historyOnlyMerge && cached && cached.length >= minDeepThreshold)) && isFreshOrReusable && cached) {
            const cleanCached = sanitizeCrossSymbolOutlierCandles(cached, livePrice, tfSec);
            if (cleanCached.length >= minDeepThreshold) {
              tfCandles = cleanCached;
              this.setCandleMemEntry(pKey, cleanCached);
            }
          } else if (!isBrokerSym && this.getWorker() && !this.inflightFetches.has(pKey)) {
            // 2. Offload BOTH network JSON parsing AND SMC causal scan to Web Worker!
            const validCached = cached && isCandlesMatchingGranularity(cached, tfSec) ? cached : null;
            const { url } = this.buildIsolatedHistoryUrl(
              symbol,
              tfSec,
              validCached,
              forceRefresh
            );
            const cachedSig = validCached ? this.getCandleArraySignature(validCached) : '';
            const workerAlreadyHasBase = Boolean(
              validCached && this.workerCandleSignatures.get(pKey) === cachedSig
            );
            const indicatorConfigSnapshot = this.getIndicatorConfig();
            const indicatorConfigKey = this.getSymbolDetectionConfigKey(
              symbol.id,
              symbol.code,
              indicatorConfigSnapshot
            );
            const tfSlTpSnapshot = { ...this.slTpConfig };
            const tfSlTpKey = this.getSymbolSlTpKey(
              symbol.id,
              symbol.code,
              indicatorConfigSnapshot,
              tfSlTpSnapshot
            );
            const tfRrVer = this.rrChangeVersion;
            const tfReqMtfSecs: number[] = [];
            const mtfTransfer = this.buildWorkerMtfPayload(symbol.id, tfSec, tfReqMtfSecs, ltfKey);
            const fallbackBotRules = this.readLegacyBotRulesFallback();
            const existingIdsForSymTf: string[] = [];
            this.signalsMap.forEach((s) => {
              if (s.symbolId === symbol.id && s.timeframeSec === tfSec) {
                existingIdsForSymTf.push(s.id);
              }
            });
            const protectionEvents = await this.resolveProtectionEventsForScan(
              indicatorConfigSnapshot,
              fallbackBotRules
            );
            const liveGuardCtx = this.buildLiveGuardContextForSymbol(symbol);
            const workerOut = await this.runWorkerFetchAndScan(
              {
                symbol: {
                  id: symbol.id,
                  code: symbol.code,
                  name: symbol.name,
                  decimals: symbol.decimals,
                  pipSize: symbol.pipSize,
                },
                timeframeSec: tfSec,
                timeframeLabel: tfLabel,
                fetchUrl: url,
                existingCached: workerAlreadyHasBase ? undefined : validCached ?? undefined,
                lowerTfKey: ltfKey,
                lowerTfCandles: mtfTransfer.lowerTfCandles,
                htfTfKeys: mtfTransfer.htfTfKeys,
                htfCandlesByTf: mtfTransfer.htfCandlesByTf,
                rrRatio: 3,
                slTpConfig: tfSlTpSnapshot,
                indicatorConfig: indicatorConfigSnapshot,
                slPips: tfSlTpSnapshot.slPips,
                tpPips: null,
                nowSec,
                livePrice,
                botExecutionRules: fallbackBotRules,
                economicEvents: protectionEvents,
                existingSignalIds: existingIdsForSymTf,
                protectedSignalIds: this.protectedSignalIdsProvider
                  ? Array.from(this.protectedSignalIdsProvider())
                  : undefined,
                blockedSignalIds: Array.from(this.blockedLiveSignalIds),
                liveGuard: liveGuardCtx,
              },
              mtfTransfer.pendingSignatures
            );

            if (workerOut) {
              if (workerOut.candles.length >= 36) {
                usableTfCount += 1;
              }
              if (workerOut.candles.length > 0) {
                markCandlesVerifiedClean(workerOut.candles, tfSec);
                this.setCandleMemEntry(pKey, workerOut.candles);
                this.recordWorkerCandleSignature(pKey, this.getCandleArraySignature(workerOut.candles));
                saveCandlesCache(symbol.id, tfSec, workerOut.candles);
              }
              if (
                isWatchlistCancelled() ||
                this.getSymbolDetectionConfigKey(
                  symbol.id,
                  symbol.code,
                  this.getIndicatorConfig()
                ) !== indicatorConfigKey ||
                this.rrChangeVersion !== tfRrVer
              ) {
                scanAbortedByConfigChange = true;
                return;
              }
              const closedTipSec = this.getClosedTipTimestamp(workerOut.candles, tfSec, nowSec);
              const mtfTipKey = this.buildMtfTipKey(symbol.id, tfSec, tfReqMtfSecs, nowSec);
              this.lastScanMeta.set(pKey, {
                closedTipSec,
                candleLen: workerOut.candles.length,
                slTpConfigKey: tfSlTpKey,
                indicatorConfigKey,
                mtfTipKey,
                scannedAtMs: Date.now(),
              });
              this.replaceSignalsForSymbolTimeframe(symbol.id, tfSec, workerOut.signals, {
                scannedMinTimeSec: workerOut.candles[0]?.time,
                indicatorConfig: indicatorConfigSnapshot,
                historyOnlyMerge,
              });
              collected.push(...workerOut.signals);
              this.setScanProgressEntry(pKey, {
                timeframeSec: tfSec,
                timeframeLabel: tfLabel,
                status: 'ready',
                candleCount: workerOut.candles.length,
                ...this.getCandleBounds(workerOut.candles),
                signalsFound: workerOut.signals.length,
                lastScannedAtMs: Date.now(),
              });
              if ((!isBackground && !isMultiPair) || workerOut.signals.length > 0) {
                this.emitSnapshotThrottled();
              }
              return;
            }
          }
        }

        // 3. Fallback / derived TF path (180s, 1w, or warm cached TF)
        if (!tfCandles) {
          tfCandles = await this.fetchCandlesForTimeframeIsolated(symbol, tfSec, forceRefresh);
        }
        if (isWatchlistCancelled()) {
          scanAbortedByConfigChange = true;
          return;
        }

        if (tfCandles.length < 36) {
          this.setScanProgressEntry(pKey, {
            timeframeSec: tfSec,
            timeframeLabel: tfLabel,
            status: 'ready',
            candleCount: tfCandles.length,
            ...this.getCandleBounds(tfCandles),
            signalsFound: 0,
            lastScannedAtMs: Date.now(),
          });
          if (!isBackground && !isMultiPair) this.emitSnapshotThrottled();
          return;
        }
        usableTfCount += 1;

        const closedTipSec = this.getClosedTipTimestamp(tfCandles, tfSec, nowSec);
        const prevMeta = this.lastScanMeta.get(pKey);
        const slTpConfigSnapshot = { ...this.slTpConfig };
        const tfRrVer = this.rrChangeVersion;
        const indicatorConfigSnapshot = this.getIndicatorConfig();
        const indicatorConfigKey = this.getSymbolDetectionConfigKey(
          symbol.id,
          symbol.code,
          indicatorConfigSnapshot
        );
        const slTpConfigKey = this.getSymbolSlTpKey(
          symbol.id,
          symbol.code,
          indicatorConfigSnapshot,
          slTpConfigSnapshot
        );
        const tfReqMtfSecs: number[] = [];
        const mtfTipKey = this.buildMtfTipKey(symbol.id, tfSec, tfReqMtfSecs, nowSec);

        // Skip expensive full SMC Worker rescan if closed candle tip, MTF tips, & configs haven't changed
        if (
          !forceRefresh &&
          prevMeta &&
          prevMeta.closedTipSec === closedTipSec &&
          prevMeta.candleLen === tfCandles.length &&
          prevMeta.slTpConfigKey === slTpConfigKey &&
          prevMeta.indicatorConfigKey === indicatorConfigKey &&
          prevMeta.mtfTipKey === mtfTipKey
        ) {
          const ltfCandles = ltfKey ? this.candleMemCache.get(ltfKey)?.candles : undefined;
          this.refreshOpenSignalsForTimeframe(
            symbol.id,
            symbol.code,
            tfSec,
            tfCandles,
            ltfCandles,
            livePrice,
            nowSec
          );
          const existingCount =
            this.scanProgress.get(pKey)?.signalsFound ?? 0;
          this.setScanProgressEntry(pKey, {
            timeframeSec: tfSec,
            timeframeLabel: tfLabel,
            status: 'ready',
            candleCount: tfCandles.length,
            ...this.getCandleBounds(tfCandles),
            signalsFound: existingCount,
            lastScannedAtMs: Date.now(),
          });
          return;
        }

        if (!isBackground && !isMultiPair) {
          this.setScanProgressEntry(pKey, {
            timeframeSec: tfSec,
            timeframeLabel: tfLabel,
            status: 'scanning',
            candleCount: tfCandles.length,
            ...this.getCandleBounds(tfCandles),
            signalsFound: this.scanProgress.get(pKey)?.signalsFound || 0,
          });
          this.emitSnapshotThrottled();
        }

        const tfSig = this.getCandleArraySignature(tfCandles);
        const mtfTransfer = this.buildWorkerMtfPayload(symbol.id, tfSec, tfReqMtfSecs, ltfKey);
        const fallbackBotRules = this.readLegacyBotRulesFallback();
        const existingIdsForSymTf: string[] = [];
        this.signalsMap.forEach((s) => {
          if (s.symbolId === symbol.id && s.timeframeSec === tfSec) {
            existingIdsForSymTf.push(s.id);
          }
        });
        const protectionEvents = await this.resolveProtectionEventsForScan(
          indicatorConfigSnapshot,
          fallbackBotRules
        );
        const liveGuardCtx = this.buildLiveGuardContextForSymbol(symbol);
        const signals = await this.runWorkerScan(
          {
            symbol: {
              id: symbol.id,
              code: symbol.code,
              name: symbol.name,
              decimals: symbol.decimals,
              pipSize: symbol.pipSize,
            },
            timeframeSec: tfSec,
            timeframeLabel: tfLabel,
            tfCandles,
            lowerTfKey: ltfKey,
            lowerTfCandles: mtfTransfer.lowerTfCandles,
            htfTfKeys: mtfTransfer.htfTfKeys,
            htfCandlesByTf: mtfTransfer.htfCandlesByTf,
            rrRatio: 3,
            slTpConfig: slTpConfigSnapshot,
            indicatorConfig: indicatorConfigSnapshot,
            slPips: slTpConfigSnapshot.slPips,
            tpPips: null,
            nowSec,
            livePrice,
            botExecutionRules: fallbackBotRules,
            economicEvents: protectionEvents,
            existingSignalIds: existingIdsForSymTf,
            protectedSignalIds: this.protectedSignalIdsProvider
              ? Array.from(this.protectedSignalIdsProvider())
              : undefined,
            blockedSignalIds: Array.from(this.blockedLiveSignalIds),
            liveGuard: liveGuardCtx,
          },
          [[pKey, tfSig], ...mtfTransfer.pendingSignatures]
        );

        if (
          isWatchlistCancelled() ||
          this.getSymbolDetectionConfigKey(
            symbol.id,
            symbol.code,
            this.getIndicatorConfig()
          ) !== indicatorConfigKey ||
          this.rrChangeVersion !== tfRrVer
        ) {
          scanAbortedByConfigChange = true;
          return;
        }

        this.lastScanMeta.set(pKey, {
          closedTipSec,
          candleLen: tfCandles.length,
          slTpConfigKey,
          indicatorConfigKey,
          mtfTipKey,
          scannedAtMs: Date.now(),
        });

        const latestCandleSec = tfCandles[tfCandles.length - 1]?.time ?? 0;
        const isStaleCachedSeries =
          !this.isCacheFreshForTimeframe(tfCandles, tfSec, nowSec) &&
          nowSec - latestCandleSec > Math.max(tfSec * 6, 600);
        let hasNewerSignalsForTf = false;
        if (isStaleCachedSeries) {
          this.signalsMap.forEach((existingSig) => {
            if (
              existingSig.symbolId === symbol.id &&
              existingSig.timeframeSec === tfSec &&
              existingSig.createdAtSec > latestCandleSec
            ) {
              hasNewerSignalsForTf = true;
            }
          });
        }
        if (!(isStaleCachedSeries && hasNewerSignalsForTf)) {
          this.replaceSignalsForSymbolTimeframe(symbol.id, tfSec, signals, {
            scannedMinTimeSec: tfCandles[0]?.time,
            indicatorConfig: indicatorConfigSnapshot,
            historyOnlyMerge,
          });
          collected.push(...signals);
        }

        this.setScanProgressEntry(pKey, {
          timeframeSec: tfSec,
          timeframeLabel: tfLabel,
          status: 'ready',
          candleCount: tfCandles.length,
          ...this.getCandleBounds(tfCandles),
          signalsFound: signals.length,
          lastScannedAtMs: Date.now(),
        });
        if ((!isBackground && !isMultiPair) || signals.length > 0) {
          this.emitSnapshotThrottled();
        }
      } catch (err: any) {
        this.setScanProgressEntry(pKey, {
          timeframeSec: tfSec,
          timeframeLabel: tfLabel,
          status: 'error',
          candleCount: 0,
          signalsFound: 0,
          error: err?.message || 'Gagal memindai timeframe',
        });
        if (!isBackground && !isMultiPair) this.emitSnapshotThrottled();
      }
    };

    // Run 1m first so derived + LTF data is warm
    if (!scanAbortedByConfigChange && orderedTfs.includes(60)) {
      await scanSingleTf(60);
    }
    const remaining = orderedTfs.filter((t) => t !== 60);

    if (!scanAbortedByConfigChange && remaining.length > 0) {
      let remIdx = 0;
      const tfConcurrency = Math.min(isBackground || isMultiPair ? 2 : 3, remaining.length);
      await Promise.all(
        Array.from({ length: tfConcurrency }, async () => {
          while (remIdx < remaining.length) {
            if (scanAbortedByConfigChange || isWatchlistCancelled()) return;
            if (this.isUserInteracting || idleScheduler.getIsInteracting()) {
              await this.waitForCalmMainThread();
              if (scanAbortedByConfigChange || isWatchlistCancelled()) return;
            }
            const tf = remaining[remIdx++];
            if (!tf) return;
            await scanSingleTf(tf);
            await yieldToMainThread();
          }
        })
      );
    }

    const hasAllActiveTfFailed = activeTfAttempted > 0 && usableTfCount === 0;

    if (!scanAbortedByConfigChange && !isWatchlistCancelled() && !hasAllActiveTfFailed) {
      this.lastSymbolScanMeta.set(symbol.id, {
        ts: Date.now(),
        indKey: startIndicatorKey,
        slTpKey: startSlTpKey,
      });
    }
    } finally {
      const completed = !scanAbortedByConfigChange && !isWatchlistCancelled() && !(activeTfAttempted > 0 && usableTfCount === 0);
      if (!completed && runId === this.scanQueueRunId) {
        for (const tfSec of validTfs) {
          const pKey = `${symbol.id}_${tfSec}`;
          const prevEntry = this.scanProgress.get(pKey);
          if (prevEntry && (prevEntry.status === 'loading' || prevEntry.status === 'scanning')) {
            this.setScanProgressEntry(pKey, {
              ...prevEntry,
              status: 'ready',
            });
          }
        }
      }
      this.endSymbolScan(symbol.id, completed);
      if (completed || runId === this.scanQueueRunId) {
        this.lastScanCompletedAtMs = Date.now();
      }
    }
    if (collected.length > 0 || this.dirtySignalIds.size > 0 || this.pendingMarkAllDirty) {
      this.persistSignals();
    }
    if (!keepScanningFlag) {
      this.emitSnapshot();
    } else if (collected.length > 0) {
      this.emitSnapshotThrottled();
    }
    return collected;
  }

  public async scanWatchlist(
    symbols: SymbolInfo[],
    timeframesSec: number[] = ALL_SCAN_TIMEFRAMES.map((t) => t.value),
    options?: { forceRefresh?: boolean; background?: boolean }
  ): Promise<void> {
    if (!symbols || symbols.length === 0) return;
    // Never pile background periodic refreshes onto an already-active scan
    if (options?.background && this.isScanning) {
      return;
    }

    const localTargets = symbols.filter((s) => this.shouldRunLocalFallbackScan(s));
    const hasVpsTargets = symbols.some((s) => this.isVpsAuthoritativeForSymbol(s));
    if (localTargets.length === 0) {
      if (!options?.background || options?.forceRefresh) {
        const sent = vpsStreamService.requestSignals();
        if (this.vpsSignalSyncHandler && (!sent || options?.forceRefresh)) {
          void this.vpsSignalSyncHandler(Boolean(options?.forceRefresh));
        }
        if (options?.forceRefresh && (sent || this.vpsSignalSyncHandler)) {
          this.startVpsManualScanWait();
        }
      }
      return;
    }
    if (hasVpsTargets && (!options?.background || options?.forceRefresh)) {
      const sent = vpsStreamService.requestSignals();
      if (this.vpsSignalSyncHandler && (!sent || options?.forceRefresh)) {
        void this.vpsSignalSyncHandler(Boolean(options?.forceRefresh));
      }
    }

    // Supersede any stale watchlist run cleanly so concurrent scans never overlap
    const myRunId = ++this.watchlistRunId;
    const isMultiPair = localTargets.length > 1;
    this.activeWatchlistSize = localTargets.length;
    this.watchlistScanActiveCount += 1;
    this.syncScanningSnapshots();
    if (!options?.background) {
      this.emitSnapshot();
    }

    try {
      for (let idx = 0; idx < localTargets.length; idx++) {
        if (myRunId !== this.watchlistRunId) break;
        const sym = localTargets[idx];
        const isSecondary = idx > 0;
        await this.scanSymbolAcrossTimeframes(sym, timeframesSec, {
          ...options,
          background: options?.background || (isSecondary && !options?.forceRefresh),
          keepScanningFlag: true,
          watchlistRunId: myRunId,
          isMultiPair,
        });
        if (myRunId !== this.watchlistRunId) break;
        if (isMultiPair && idx < localTargets.length - 1) {
          await new Promise((resolve) => setTimeout(resolve, 80));
          await this.waitForCalmMainThread();
        } else {
          await yieldToMainThread();
        }
      }
    } finally {
      this.watchlistScanActiveCount = Math.max(0, this.watchlistScanActiveCount - 1);
      if (myRunId === this.watchlistRunId) {
        this.activeWatchlistSize = 1;
        this.lastScanCompletedAtMs = Date.now();
      }
      this.syncScanningSnapshots();
      this.emitSnapshot();
    }
  }

  public setHostPaused(paused: boolean) {
    this.hostPaused = paused;
  }

  public startBackgroundScanner(primarySymbol: SymbolInfo) {
    this.primarySymbol = primarySymbol;
    const runCycle = async () => {
      if (this.hostPaused) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (this.isScanning || this.isUserInteracting || idleScheduler.getIsInteracting()) return;

      await this.waitForCalmMainThread();
      if (this.hostPaused || this.isScanning || this.isUserInteracting || idleScheduler.getIsInteracting()) return;

      const resolvedPrimary = this.primarySymbol || primarySymbol;
      const targets = [resolvedPrimary];
      for (const id of this.activeScanSymbolIds) {
        if (!targets.some((t) => t.id === id)) {
          const found = this.resolveKnownSymbol(id);
          if (found) targets.push(found);
        }
      }

      const localTargets = targets.filter((t) => this.shouldRunLocalFallbackScan(t));
      if (localTargets.length === 0) return;

      // Scan primary local symbol cooperatively in background (concurrency 1, skips unchanged TFs)
      await this.scanSymbolAcrossTimeframes(
        localTargets[0],
        ALL_SCAN_TIMEFRAMES.map((t) => t.value),
        { background: true }
      );

      // Rotate ONE secondary watchlist symbol per 60s cycle instead of saturating network/CPU all at once
      const secondary = localTargets.slice(1, 5);
      if (secondary.length > 0) {
        await this.waitForCalmMainThread();
        const nextSym = secondary[this.watchlistCursor % secondary.length];
        this.watchlistCursor = (this.watchlistCursor + 1) % secondary.length;
        await this.scanSymbolAcrossTimeframes(
          nextSym,
          [60, 300, 900, 1800, 3600, 14400, 86400],
          { background: true }
        );
      }
    };

    if (this.backgroundTimer !== null) {
      clearInterval(this.backgroundTimer);
    }
    // Let initial chart mount, WebSocket, and priority history settle cleanly before starting background scan
    window.setTimeout(() => {
      void runCycle();
    }, 8500);

    // Periodic independent refresh every 60s
    this.backgroundTimer = window.setInterval(() => {
      void runCycle();
    }, 60_000);
  }

  private static readonly WIB_OFFSET_SEC = 7 * 3600;

  private getWibDayStartEndSec(epochSec: number): { startSec: number; endSec: number; y: number; m: number; d: number } {
    const shiftedMs = (epochSec + AutoSignalService.WIB_OFFSET_SEC) * 1000;
    const wib = new Date(shiftedMs);
    const y = wib.getUTCFullYear();
    const m = wib.getUTCMonth();
    const d = wib.getUTCDate();
    const startSec = Math.floor(Date.UTC(y, m, d, 0, 0, 0, 0) / 1000) - AutoSignalService.WIB_OFFSET_SEC;
    const endSec = Math.floor(Date.UTC(y, m, d, 23, 59, 59, 999) / 1000) - AutoSignalService.WIB_OFFSET_SEC;
    return { startSec, endSec, y, m, d };
  }

  public filterTodaySignals(
    signals: AutoSignalItem[],
    nowSec: number = Math.floor(Date.now() / 1000)
  ): AutoSignalItem[] {
    const { startSec } = this.getWibDayStartEndSec(nowSec);
    return signals.filter(
      (s) =>
        s.createdAtSec >= startSec &&
        !isWeekendClosedTimestamp(s.confirmCandleTime || s.createdAtSec, s.symbolCode)
    );
  }

  public getPeriodBoundsSec(
    mode: HistoryPeriodMode,
    customStartDate?: string,
    customEndDate?: string,
    nowSec: number = Math.floor(Date.now() / 1000)
  ): { startSec: number; endSec: number } {
    const today = this.getWibDayStartEndSec(nowSec);

    if (mode === 'weekly') {
      const startSec =
        Math.floor(Date.UTC(today.y, today.m, today.d - 6, 0, 0, 0, 0) / 1000) -
        AutoSignalService.WIB_OFFSET_SEC;
      return {
        startSec,
        endSec: today.endSec,
      };
    }

    if (mode === 'custom' && (customStartDate || customEndDate)) {
      const parseWibDate = (
        raw: string | undefined,
        endOfDay: boolean
      ): { sec: number; y: number; m: number; d: number } | null => {
        if (!raw) return null;
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
        if (!match) return null;
        const y = Number(match[1]);
        const m = Number(match[2]) - 1;
        const d = Number(match[3]);
        const sec =
          Math.floor(
            (endOfDay
              ? Date.UTC(y, m, d, 23, 59, 59, 999)
              : Date.UTC(y, m, d, 0, 0, 0, 0)) / 1000
          ) - AutoSignalService.WIB_OFFSET_SEC;
        return { sec, y, m, d };
      };
      let startObj = parseWibDate(customStartDate, false) || {
        sec: today.startSec,
        y: today.y,
        m: today.m,
        d: today.d,
      };
      let endObj = parseWibDate(customEndDate, true) || {
        sec: today.endSec,
        y: today.y,
        m: today.m,
        d: today.d,
      };
      if (startObj.sec > endObj.sec) {
        const tmpStart = {
          y: endObj.y,
          m: endObj.m,
          d: endObj.d,
          sec:
            Math.floor(Date.UTC(endObj.y, endObj.m, endObj.d, 0, 0, 0, 0) / 1000) -
            AutoSignalService.WIB_OFFSET_SEC,
        };
        const tmpEnd = {
          y: startObj.y,
          m: startObj.m,
          d: startObj.d,
          sec:
            Math.floor(Date.UTC(startObj.y, startObj.m, startObj.d, 23, 59, 59, 999) / 1000) -
            AutoSignalService.WIB_OFFSET_SEC,
        };
        startObj = tmpStart;
        endObj = tmpEnd;
      }
      return {
        startSec: startObj.sec,
        endSec: endObj.sec,
      };
    }

    return {
      startSec: today.startSec,
      endSec: today.endSec,
    };
  }

  public filterSignalsByPeriod(
    signals: AutoSignalItem[],
    mode: HistoryPeriodMode,
    customStartDate?: string,
    customEndDate?: string,
    nowSec: number = Math.floor(Date.now() / 1000)
  ): AutoSignalItem[] {
    const { startSec, endSec } = this.getPeriodBoundsSec(
      mode,
      customStartDate,
      customEndDate,
      nowSec
    );
    return signals.filter(
      (s) =>
        s.createdAtSec >= startSec &&
        s.createdAtSec <= endSec &&
        !isWeekendClosedTimestamp(s.confirmCandleTime || s.createdAtSec, s.symbolCode)
    );
  }

  public getCandleCoverageForSymbols(symbolIds: string[]): CandleCoverageEntry[] {
    const allowed = new Set(symbolIds.filter(Boolean));
    const merged = new Map<string, CandleCoverageEntry>();

    this.scanProgress.forEach((prog, key) => {
      const sepIdx = key.lastIndexOf('_');
      if (sepIdx <= 0) return;
      const symbolId = key.slice(0, sepIdx);
      if (allowed.size > 0 && !allowed.has(symbolId)) return;

      const mem = this.candleMemCache.get(key);
      const memCandles = mem?.candles;
      const memBounds = this.getCandleBounds(memCandles);
      const candleCount = memCandles?.length || prog.candleCount || 0;
      const firstCandleSec = memBounds.firstCandleSec ?? prog.firstCandleSec ?? 0;
      const lastCandleSec = memBounds.lastCandleSec ?? prog.lastCandleSec ?? 0;
      const fetchedAtMs = prog.lastScannedAtMs ?? mem?.fetchedAtMs ?? 0;

      merged.set(key, {
        symbolId,
        timeframeSec: prog.timeframeSec,
        timeframeLabel: prog.timeframeLabel || formatSignalTimeframeLabel(prog.timeframeSec),
        candleCount,
        firstCandleSec,
        lastCandleSec,
        fetchedAtMs,
        signalsFound: prog.signalsFound || 0,
        status: prog.status,
      });
    });

    this.candleMemCache.forEach((mem, key) => {
      if (merged.has(key)) return;
      const sepIdx = key.lastIndexOf('_');
      if (sepIdx <= 0) return;
      const symbolId = key.slice(0, sepIdx);
      const tfSec = Number(key.slice(sepIdx + 1));
      if (!Number.isFinite(tfSec) || tfSec <= 0) return;
      if (allowed.size > 0 && !allowed.has(symbolId)) return;
      if (!mem.candles || mem.candles.length === 0) return;

      const bounds = this.getCandleBounds(mem.candles);
      merged.set(key, {
        symbolId,
        timeframeSec: tfSec,
        timeframeLabel: formatSignalTimeframeLabel(tfSec),
        candleCount: mem.candles.length,
        firstCandleSec: bounds.firstCandleSec ?? 0,
        lastCandleSec: bounds.lastCandleSec ?? 0,
        fetchedAtMs: mem.fetchedAtMs,
        signalsFound: 0,
        status: 'ready',
      });
    });

    return Array.from(merged.values()).sort((a, b) => {
      if (a.timeframeSec !== b.timeframeSec) return a.timeframeSec - b.timeframeSec;
      return a.symbolId.localeCompare(b.symbolId);
    });
  }

  private getGapBridgeStepSec(timeframeSec: number): number {
    if (timeframeSec <= 3600) return 54 * 3600;
    if (timeframeSec <= 14400) return 7 * 86400;
    if (timeframeSec <= 86400) return 14 * 86400;
    return 45 * 86400;
  }

  private async fetchOlderBarsPage(
    symbol: SymbolInfo,
    timeframeSec: number,
    endEpochSec: number,
    limit: number,
    options?: { force?: boolean; signal?: AbortSignal }
  ): Promise<Candle[]> {
    // Connected MetaTrader broker feed: paginate historical OHLC directly from MT4/MT5 account
    if (this.isBrokerSymbol(symbol)) {
      const brokerCode = symbol.brokerSymbol || symbol.code;
      if (!journalService.getSession() || !brokerCode) return [];
      try {
        const brokerRaw = await journalService.fetchBrokerBars(
          brokerCode,
          timeframeSec,
          Math.min(1000, Math.max(100, limit)),
          Math.max(1, Math.floor(endEpochSec))
        );
        let brokerCandles: Candle[] = brokerRaw
          .map((c) => ({
            time: Number(c.time),
            open: Number(c.open),
            high: Number(c.high),
            low: Number(c.low),
            close: Number(c.close),
            volume: Number(c.volume || 1),
          }))
          .filter(
            (c) =>
              Number.isFinite(c.time) &&
              c.time > 0 &&
              c.time < endEpochSec &&
              Number.isFinite(c.close) &&
              c.close > 0
          )
          .sort((a, b) => a.time - b.time);
        if (timeframeSec > 60 && brokerCandles.length > 1) {
          if (!isCandlesMatchingGranularity(brokerCandles, timeframeSec)) {
            brokerCandles = aggregateCandlesToTimeframe(brokerCandles, timeframeSec);
          }
          brokerCandles = deduplicateCollidingBarsClient(brokerCandles, timeframeSec);
        }
        return brokerCandles;
      } catch {
        return [];
      }
    }

    const { fetchInterval } = mapGranularityToBiquoteInterval(timeframeSec);
    const queryCode = resolveCanonicalSymbolCode(symbol.brokerSymbol || symbol.code);
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const forceQuery = options?.force ? '&force=1' : '';
    const path = `/api/tradingview/history?symbol=${encodeURIComponent(queryCode)}&interval=${fetchInterval}&end=${Math.max(1, Math.floor(endEpochSec))}&limit=${limit}&granularity=${timeframeSec}${forceQuery}`;
    const url = origin ? `${origin}${path}` : path;

    try {
      const timeoutMs = options?.force ? 36000 : 25000;
      const reqSignal =
        options?.signal && typeof AbortSignal !== 'undefined' && typeof (AbortSignal as any).any === 'function'
          ? (AbortSignal as any).any([options.signal, AbortSignal.timeout(timeoutMs)])
          : options?.signal || AbortSignal.timeout(timeoutMs);
      const res = await fetch(url, { signal: reqSignal });
      if (!res.ok) return [];
      const data: BiquoteOHLCResponse = await res.json();
      if (!data || !Array.isArray(data.bars) || data.bars.length === 0) return [];
      let candles: Candle[] = data.bars
        .map((b) => ({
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
          (c) =>
            Number.isFinite(c.time) &&
            c.time > 0 &&
            c.time < endEpochSec &&
            Number.isFinite(c.close) &&
            c.close > 0
        )
        .sort((a, b) => a.time - b.time);
      if (timeframeSec > 60 && candles.length > 1) {
        if (!isCandlesMatchingGranularity(candles, timeframeSec)) {
          candles = aggregateCandlesToTimeframe(candles, timeframeSec);
        }
        candles = deduplicateCollidingBarsClient(candles, timeframeSec);
      }
      return candles;
    } catch {
      return [];
    }
  }

  public async loadMoreHistoryForSymbolTimeframe(
    symbol: SymbolInfo,
    timeframeSec: number,
    options?: {
      pages?: number;
      signal?: AbortSignal;
      onProgress?: (info: {
        key: string;
        addedCount: number;
        totalCount: number;
        firstCandleSec: number;
        lastCandleSec: number;
        activeLabel: string;
      }) => void;
    }
  ): Promise<{
    key: string;
    addedCount: number;
    totalCount: number;
    firstCandleSec: number;
    lastCandleSec: number;
    attemptedGapBridge: boolean;
  }> {
    const key = `${symbol.id}_${timeframeSec}`;
    const tfLabel = formatSignalTimeframeLabel(timeframeSec);
    const isBroker = this.isBrokerSymbol(symbol);
    const pages = Math.max(1, options?.pages ?? (isBroker ? 5 : 3));
    const batchLimit = isBroker
      ? 1000
      : timeframeSec <= 60
        ? 20000
        : timeframeSec <= 300
          ? 15000
          : timeframeSec <= 1800
            ? 10000
            : timeframeSec <= 3600
              ? 8000
              : timeframeSec <= 14400
                ? 6500
                : timeframeSec <= 86400
                  ? 4000
                  : 1500;

    // 1. Hydrate deepest existing candles from memory + IndexedDB
    let merged: Candle[] = this.getCandleMemEntry(key)?.candles || [];
    const syncMem = loadCandlesCache(symbol.id, timeframeSec);
    const idbCached = await loadCandlesCacheAsync(symbol.id, timeframeSec);
    if (idbCached && idbCached.length > 0 && isCandlesMatchingGranularity(idbCached, timeframeSec)) {
      merged =
        merged.length > 0
          ? mergeCandleArrays(idbCached, merged, timeframeSec)
          : [...idbCached];
    } else if (syncMem && syncMem.length > 0 && isCandlesMatchingGranularity(syncMem, timeframeSec)) {
      merged =
        merged.length > 0
          ? mergeCandleArrays(syncMem, merged, timeframeSec)
          : [...syncMem];
    }

    const initialCount = merged.length;
    let totalAdded = 0;
    let attemptedGapBridge = false;
    let emptyStreak = 0;

    const emitState = (label: string) => {
      const bounds = this.getCandleBounds(merged);
      const prevProg = this.scanProgress.get(key);
      this.setScanProgressEntry(key, {
        timeframeSec,
        timeframeLabel: tfLabel,
        status: merged.length > 0 ? 'ready' : 'error',
        candleCount: merged.length,
        ...bounds,
        signalsFound: prevProg?.signalsFound || 0,
        lastScannedAtMs: Date.now(),
      });
      options?.onProgress?.({
        key,
        addedCount: totalAdded,
        totalCount: merged.length,
        firstCandleSec: bounds.firstCandleSec,
        lastCandleSec: bounds.lastCandleSec,
        activeLabel: label,
      });
    };

    // 2. If completely empty, pull latest authoritative bars first
    if (merged.length === 0) {
      emitState(`Memuat awal ${symbol.code} ${tfLabel}...`);
      const initialFetch = await this.fetchCandlesForTimeframeIsolated(symbol, timeframeSec, true);
      if (initialFetch.length > 0) {
        merged = [...initialFetch];
        totalAdded = merged.length;
        markCandlesVerifiedClean(merged, timeframeSec);
        this.setCandleMemEntry(key, merged, Date.now());
        saveCandlesCache(symbol.id, timeframeSec, merged);
        emitState(`Memuat ${symbol.code} ${tfLabel} (${merged.length.toLocaleString('id-ID')} candle)...`);
      }
    }

    // 3. Paginate strictly backwards with NO maximum total candle cap
    for (let page = 0; page < pages; page++) {
      if (options?.signal?.aborted) break;
      const oldestTime = merged[0]?.time || 0;
      if (oldestTime <= 0) break;

      emitState(
        `Menarik riwayat ${symbol.code} ${tfLabel} (batch ${page + 1}/${pages}, ${merged.length.toLocaleString('id-ID')} candle)...`
      );

      let older = await this.fetchOlderBarsPage(symbol, timeframeSec, oldestTime, batchLimit, {
        force: true,
        signal: options?.signal,
      });
      let nextMerged = older.length > 0 ? mergeCandleArrays(older, merged, timeframeSec) : merged;

      // If no strictly older bar returned (often a weekend/holiday market closure), step back across the closure and retry once
      if (older.length === 0 || nextMerged[0].time >= oldestTime) {
        attemptedGapBridge = true;
        const bridgeStep = this.getGapBridgeStepSec(timeframeSec);
        const bridgedEnd = Math.max(1, oldestTime - bridgeStep);
        if (bridgedEnd < oldestTime) {
          emitState(`Melewati jeda pasar ${symbol.code} ${tfLabel}...`);
          const bridgedOlder = await this.fetchOlderBarsPage(symbol, timeframeSec, bridgedEnd, batchLimit, {
            force: true,
            signal: options?.signal,
          });
          if (bridgedOlder.length > 0) {
            older = bridgedOlder;
            nextMerged = mergeCandleArrays(bridgedOlder, merged, timeframeSec);
          }
        }
      }

      if (nextMerged.length <= merged.length && (nextMerged[0]?.time ?? oldestTime) >= oldestTime) {
        emptyStreak += 1;
        if (emptyStreak >= 2) break;
        continue;
      }

      emptyStreak = 0;
      const pageAdded = Math.max(0, nextMerged.length - merged.length);
      merged = nextMerged;
      totalAdded = Math.max(0, merged.length - initialCount);

      markCandlesVerifiedClean(merged, timeframeSec);
      this.setCandleMemEntry(key, merged, Date.now());
      saveCandlesCache(symbol.id, timeframeSec, merged);
      emitState(
        `+${pageAdded.toLocaleString('id-ID')} candle ${symbol.code} ${tfLabel} (total ${merged.length.toLocaleString('id-ID')})`
      );
      this.emitSnapshotThrottled();
    }

    const finalBounds = this.getCandleBounds(merged);
    if (totalAdded > 0) {
      this.lastScanMeta.delete(key);
      this.lastSymbolScanMeta.delete(symbol.id);
      this.completedScanSymbolIds.delete(symbol.id);
      this.syncScanningSnapshots();
      emitState(`Memindai ulang sinyal ${symbol.code} ${tfLabel}...`);
      await this.scanSymbolAcrossTimeframes(symbol, [timeframeSec], {
        forceRefresh: true,
        background: false,
        allowLocalHistoryScan: true,
      });
    }
    emitState('');
    this.emitSnapshotThrottled();

    return {
      key,
      addedCount: totalAdded,
      totalCount: merged.length,
      firstCandleSec: finalBounds.firstCandleSec,
      lastCandleSec: finalBounds.lastCandleSec,
      attemptedGapBridge,
    };
  }

  public async ensurePeriodCoverageForSymbols(
    symbols: SymbolInfo[],
    targetStartSec: number,
    targetEndSec: number,
    options?: {
      forceRefresh?: boolean;
      signal?: AbortSignal;
      onProgress?: (snap: PeriodCoverageSnapshot) => void;
    }
  ): Promise<PeriodCoverageSnapshot> {
    const validSymbols = symbols.filter((s) => Boolean(s && s.id));
    const orderedTfs = [60, 180, 300, 900, 1800, 3600, 14400, 86400, 604800];
    const totalCount = validSymbols.length * orderedTfs.length;
    const targetIds = validSymbols.map((s) => s.id);
    const exhaustedKeys = new Set<string>();
    const errorKeys = new Set<string>();
    const forceRefresh = Boolean(options?.forceRefresh);
    let completedCount = 0;

    const emitProgress = (isLoading: boolean, activeLabel: string): PeriodCoverageSnapshot => {
      const snap: PeriodCoverageSnapshot = {
        isLoading,
        completedCount,
        totalCount,
        activeLabel,
        entries: this.getCandleCoverageForSymbols(targetIds),
        exhaustedKeys: Array.from(exhaustedKeys),
        errorKeys: Array.from(errorKeys),
        targetStartSec,
        targetEndSec,
      };
      options?.onProgress?.(snap);
      return snap;
    };

    if (validSymbols.length === 0) {
      return emitProgress(false, '');
    }

    // 1. Deep hydration from IndexedDB (never stop at a 300-bar localStorage cold-boot slice!)
    for (const sym of validSymbols) {
      if (options?.signal?.aborted) break;
      for (const tfSec of orderedTfs) {
        const key = `${sym.id}_${tfSec}`;
        const mem = this.getCandleMemEntry(key);
        if (mem && mem.candles.length > 400) continue;
        const syncMem = loadCandlesCache(sym.id, tfSec);
        // Always inspect IndexedDB when syncMem looks like a compact 300-bar localStorage slice
        const idbCached =
          syncMem && syncMem.length > 400
            ? null
            : await loadCandlesCacheAsync(sym.id, tfSec);
        let bestCached: Candle[] | null = null;
        if (idbCached && idbCached.length > 0 && isCandlesMatchingGranularity(idbCached, tfSec)) {
          bestCached = idbCached;
        }
        if (
          syncMem &&
          syncMem.length > 0 &&
          isCandlesMatchingGranularity(syncMem, tfSec) &&
          (!bestCached || syncMem.length > bestCached.length)
        ) {
          bestCached = syncMem;
        }
        if (bestCached && mem && mem.candles.length > 0) {
          if (bestCached.length > mem.candles.length || bestCached[0].time < mem.candles[0].time) {
            bestCached = mergeCandleArrays(bestCached, mem.candles, tfSec);
          } else {
            bestCached = mem.candles;
          }
        }
        if (bestCached && bestCached.length > 0) {
          this.setCandleMemEntry(key, bestCached, Date.now());
          const prevProg = this.scanProgress.get(key);
          this.setScanProgressEntry(key, {
            timeframeSec: tfSec,
            timeframeLabel: formatSignalTimeframeLabel(tfSec),
            status: 'ready',
            candleCount: bestCached.length,
            ...this.getCandleBounds(bestCached),
            signalsFound: prevProg?.signalsFound || 0,
            lastScannedAtMs: prevProg?.lastScannedAtMs || Date.now(),
          });
        }
      }
    }

    if (options?.signal?.aborted) {
      return emitProgress(false, '');
    }
    emitProgress(true, 'Memeriksa cache 1m – 1w...');

    // 2. Ensure every timeframe 1m -> 1w covers [targetStartSec, targetEndSec] with automatic multi-page backfill
    const getBatchLimitForTf = (tfSec: number, isBroker: boolean): number => {
      if (isBroker) return 1000;
      if (tfSec <= 60) return 20000;
      if (tfSec <= 300) return 15000;
      if (tfSec <= 1800) return 10000;
      if (tfSec <= 3600) return 8000;
      if (tfSec <= 14400) return 6500;
      if (tfSec <= 86400) return 4000;
      return 1500;
    };

    const getMinDepthForTf = (tfSec: number, isBroker: boolean): number => {
      if (isBroker) return 500;
      if (tfSec >= 604800) return 250;
      if (tfSec >= 86400) return 1000;
      if (tfSec >= 14400) return 1500;
      return 2500;
    };

    const backfillUntilCovered = async (
      sym: SymbolInfo,
      tfSec: number,
      tfLabel: string,
      key: string,
      initialCandles: Candle[],
      isBroker: boolean
    ): Promise<Candle[]> => {
      const batchLimit = getBatchLimitForTf(tfSec, isBroker);
      const maxPages = isBroker ? 15 : 6;
      let merged = [...initialCandles];

      for (let page = 0; page < maxPages; page++) {
        if (options?.signal?.aborted) break;
        const oldestTime = merged[0]?.time || 0;
        if (oldestTime <= 0 || oldestTime <= targetStartSec) break;
        emitProgress(
          true,
          `Menambah ${sym.code} ${tfLabel} (hal. ${page + 1}, ${merged.length.toLocaleString('id-ID')} candle)...`
        );
        const older = await this.fetchOlderBarsPage(sym, tfSec, oldestTime, batchLimit, {
          force: forceRefresh,
          signal: options?.signal,
        });
        let nextMerged = older.length > 0 ? mergeCandleArrays(older, merged, tfSec) : merged;
        if (older.length === 0 || nextMerged.length === 0 || nextMerged[0].time >= oldestTime) {
          const bridgeStep = this.getGapBridgeStepSec(tfSec);
          const bridgedEnd = Math.max(1, oldestTime - bridgeStep);
          const bridgedOlder =
            bridgedEnd < oldestTime
              ? await this.fetchOlderBarsPage(sym, tfSec, bridgedEnd, batchLimit, {
                  force: forceRefresh,
                  signal: options?.signal,
                })
              : [];
          if (bridgedOlder.length > 0) {
            nextMerged = mergeCandleArrays(bridgedOlder, merged, tfSec);
          }
        }
        if (nextMerged.length === 0 || nextMerged[0].time >= oldestTime) {
          exhaustedKeys.add(key);
          break;
        }
        merged = nextMerged;
        markCandlesVerifiedClean(merged, tfSec);
        this.setCandleMemEntry(key, merged, Date.now());
        this.setScanProgressEntry(key, {
          timeframeSec: tfSec,
          timeframeLabel: tfLabel,
          status: 'loading',
          candleCount: merged.length,
          ...this.getCandleBounds(merged),
          signalsFound: this.scanProgress.get(key)?.signalsFound || 0,
          lastScannedAtMs: Date.now(),
        });
        emitProgress(
          true,
          `Memuat ${sym.code} ${tfLabel} (${merged.length.toLocaleString('id-ID')} candle)...`
        );
      }
      return merged;
    };

    for (const sym of validSymbols) {
      const isBroker = this.isBrokerSymbol(sym);

      const processTf = async (tfSec: number) => {
        if (options?.signal?.aborted) return;
        const tfLabel = formatSignalTimeframeLabel(tfSec);
        const key = `${sym.id}_${tfSec}`;
        emitProgress(true, `Memuat ${sym.code} ${tfLabel}...`);

        const prevProg = this.scanProgress.get(key);
        this.setScanProgressEntry(key, {
          timeframeSec: tfSec,
          timeframeLabel: tfLabel,
          status: 'loading',
          candleCount: this.candleMemCache.get(key)?.candles.length || prevProg?.candleCount || 0,
          ...this.getCandleBounds(this.candleMemCache.get(key)?.candles),
          signalsFound: prevProg?.signalsFound || 0,
          lastScannedAtMs: prevProg?.lastScannedAtMs,
        });

        try {
          let candles: Candle[] = [];
          const existingMem = this.getCandleMemEntry(key)?.candles || [];
          const minDepth = getMinDepthForTf(tfSec, isBroker);
          const alreadyCoversTarget =
            !forceRefresh &&
            existingMem.length >= minDepth &&
            existingMem[0].time <= targetStartSec &&
            this.isCacheFreshForTimeframe(
              existingMem,
              tfSec,
              Math.floor(Date.now() / 1000)
            );

          if (alreadyCoversTarget) {
            candles = existingMem;
          } else if (tfSec === 180 && isBroker) {
            // Broker MT4/MT5: fetch native 3m if supported or aggregate from deep 1m
            candles = await this.fetchCandlesForTimeframeIsolated(sym, tfSec, forceRefresh);
            if (candles.length === 0) {
              const base1m = this.getCandleMemEntry(`${sym.id}_60`)?.candles || [];
              if (base1m.length > 0) {
                await yieldToMainThread();
                candles = deduplicateCollidingBarsClient(
                  aggregateCandlesToTimeframe(base1m, 180),
                  180
                );
              }
            }
            if (candles.length > 0 && candles[0].time > targetStartSec) {
              candles = await backfillUntilCovered(sym, tfSec, tfLabel, key, candles, true);
            }
            if (candles.length > 0) {
              markCandlesVerifiedClean(candles, tfSec);
              this.setCandleMemEntry(key, candles, Date.now());
              saveCandlesCache(sym.id, tfSec, candles, { immediate: true });
            }
          } else if (tfSec === 604800) {
            const base1d = this.getCandleMemEntry(`${sym.id}_86400`)?.candles || [];
            if (base1d.length >= 14) {
              await yieldToMainThread();
              candles = deduplicateCollidingBarsClient(
                aggregateCandlesToTimeframe(base1d, 604800),
                604800
              );
            }
            if (candles.length < minDepth || (candles.length > 0 && candles[0].time > targetStartSec)) {
              const direct1w = await this.fetchCandlesForTimeframeIsolated(sym, tfSec, forceRefresh);
              candles =
                direct1w.length > 0 && candles.length > 0
                  ? mergeCandleArrays(direct1w, candles, 604800)
                  : direct1w.length > 0
                    ? direct1w
                    : candles;
            }
            if (candles.length > 0 && candles[0].time > targetStartSec) {
              candles = await backfillUntilCovered(sym, tfSec, tfLabel, key, candles, isBroker);
            }
            if (candles.length > 0) {
              markCandlesVerifiedClean(candles, 604800);
              this.setCandleMemEntry(key, candles, Date.now());
              saveCandlesCache(sym.id, 604800, candles, { immediate: true });
            }
          } else {
            candles = await this.fetchCandlesForTimeframeIsolated(sym, tfSec, forceRefresh);
            // If native 3m came back empty on TradingView, fall back to aggregating 1m
            if (tfSec === 180 && candles.length === 0) {
              const base1m = this.getCandleMemEntry(`${sym.id}_60`)?.candles || [];
              if (base1m.length > 0) {
                await yieldToMainThread();
                candles = deduplicateCollidingBarsClient(
                  aggregateCandlesToTimeframe(base1m, 180),
                  180
                );
              }
            }
            // Merge with any deeper previously-cached history so we never regress coverage
            if (existingMem.length > 0 && candles.length > 0 && existingMem[0].time < candles[0].time) {
              candles = mergeCandleArrays(existingMem, candles, tfSec);
            }
            if (candles.length > 0 && candles[0].time > targetStartSec) {
              candles = await backfillUntilCovered(sym, tfSec, tfLabel, key, candles, isBroker);
            }
            if (candles.length > 0) {
              markCandlesVerifiedClean(candles, tfSec);
              this.setCandleMemEntry(key, candles, Date.now());
              saveCandlesCache(sym.id, tfSec, candles, { immediate: true });
            }
          }

          // Count real signals belonging to this symbol+timeframe for accurate per-row readout
          let matchedSignals = 0;
          this.signalsMap.forEach((s) => {
            if (
              s.symbolId === sym.id &&
              s.timeframeSec === tfSec &&
              s.createdAtSec >= targetStartSec &&
              s.createdAtSec <= targetEndSec
            ) {
              matchedSignals += 1;
            }
          });

          this.setScanProgressEntry(key, {
            timeframeSec: tfSec,
            timeframeLabel: tfLabel,
            status: candles.length > 0 ? 'ready' : 'error',
            candleCount: candles.length,
            ...this.getCandleBounds(candles),
            signalsFound: matchedSignals,
            lastScannedAtMs: Date.now(),
          });
          if (candles.length === 0) {
            errorKeys.add(key);
          }
        } catch {
          errorKeys.add(key);
          const fallbackCandles = this.candleMemCache.get(key)?.candles || [];
          this.setScanProgressEntry(key, {
            timeframeSec: tfSec,
            timeframeLabel: tfLabel,
            status: fallbackCandles.length > 0 ? 'ready' : 'error',
            candleCount: fallbackCandles.length,
            ...this.getCandleBounds(fallbackCandles),
            signalsFound: prevProg?.signalsFound || 0,
            lastScannedAtMs: Date.now(),
          });
        }

        completedCount += 1;
        this.emitSnapshotThrottled();
        emitProgress(completedCount < totalCount, completedCount < totalCount ? `Menyiapkan ${sym.code}...` : '');
      };

      // Download base timeframes first (1m and 1d) in parallel so derived 3m/1w reuse them cleanly,
      // then download remaining timeframes in fast parallel batches of 3.
      const baseTfs = orderedTfs.filter((tf) => tf === 60 || tf === 86400);
      const restTfs = orderedTfs.filter((tf) => tf !== 60 && tf !== 86400);
      await Promise.all(baseTfs.map((tf) => processTf(tf)));
      for (let i = 0; i < restTfs.length; i += 3) {
        if (options?.signal?.aborted) {
          return emitProgress(false, '');
        }
        await Promise.all(restTfs.slice(i, i + 3).map((tf) => processTf(tf)));
      }
    }

    if (!options?.signal?.aborted) {
      const indCfgNow = this.getIndicatorConfig();
      for (const sym of validSymbols) {
        if (options?.signal?.aborted) break;
        const activeTfsForSym = orderedTfs.filter((tfSec) =>
          AUTO_SIGNAL_INDICATOR_KEYS.some((k) =>
            isIndicatorActiveOnSymbolAndTimeframe(indCfgNow, k, sym.id, tfSec, sym.code)
          )
        );
        if (activeTfsForSym.length === 0) continue;
        const expectedIndKey = this.getSymbolDetectionConfigKey(sym.id, sym.code, indCfgNow);
        const needsScanTfs: number[] = [];
        for (const tfSec of activeTfsForSym) {
          const key = `${sym.id}_${tfSec}`;
          const memCandles = this.candleMemCache.get(key)?.candles;
          if (!memCandles || memCandles.length < 36) continue;
          const prevMeta = this.lastScanMeta.get(key);
          const hasScanMetaMatch = Boolean(
            prevMeta &&
              prevMeta.candleLen === memCandles.length &&
              prevMeta.indicatorConfigKey === expectedIndKey
          );
          if (forceRefresh || !hasScanMetaMatch || !this.completedScanSymbolIds.has(sym.id)) {
            needsScanTfs.push(tfSec);
          }
        }
        if (needsScanTfs.length > 0) {
          emitProgress(true, `Memindai history ${sym.code}...`);
          await this.scanSymbolAcrossTimeframes(sym, needsScanTfs, {
            forceRefresh: forceRefresh || needsScanTfs.some((tf) => {
              const prevMeta = this.lastScanMeta.get(`${sym.id}_${tf}`);
              const memLen = this.candleMemCache.get(`${sym.id}_${tf}`)?.candles.length || 0;
              return !prevMeta || prevMeta.candleLen !== memLen || prevMeta.indicatorConfigKey !== expectedIndKey;
            }),
            background: false,
            allowLocalHistoryScan: true,
          });
          // Re-sync per-timeframe matched signals count in scanProgress for this period window
          for (const tfSec of activeTfsForSym) {
            const key = `${sym.id}_${tfSec}`;
            const curProg = this.scanProgress.get(key);
            if (!curProg) continue;
            let matchedSignals = 0;
            this.signalsMap.forEach((s) => {
              if (
                s.symbolId === sym.id &&
                s.timeframeSec === tfSec &&
                s.createdAtSec >= targetStartSec &&
                s.createdAtSec <= targetEndSec
              ) {
                matchedSignals += 1;
              }
            });
            this.setScanProgressEntry(key, {
              ...curProg,
              signalsFound: matchedSignals,
            });
          }
          this.emitSnapshotThrottled();
        }
      }
    }

    return emitProgress(false, '');
  }

  public computeStats(signals: AutoSignalItem[]): AutoSignalStats {
    return computeAutoSignalStats(signals);
  }
}

export const autoSignalService = new AutoSignalService();
