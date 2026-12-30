import { EventEmitter } from 'node:events';
import type {
  AutoSignalIndicatorKey,
  AutoSignalIndicatorSettings,
  AutoSignalItem,
  Candle,
  EconomicEvent,
  SymbolInfo,
  VpsMarketSource,
  VpsSubsystemHealth,
} from '../../types';
import {
  ALL_SYMBOLS,
  buildBrokerSymbolInfo,
  findAnySymbol,
} from '../../constants/symbols';
import {
  AUTO_SIGNAL_INDICATOR_KEYS,
  collectStrategySymbolIds,
  doesStrategyTargetSymbol,
  evaluateSignalLiveTickFast,
  evaluateSignalStatusFromCandles,
  formatSignalTimeframeLabel,
  getPreferredLowerTimeframe,
  getRequiredBbmaHtfTimeframe,
  getStrategyBotRules,
  getStrategySlTpConfig,
  getStrategySymbolId,
  isIndicatorActiveOnSymbolAndTimeframe,
  isIndicatorActiveOnTimeframe,
  isStaleUnfilledPendingSignal,
  reconcileOppositeSignalsList,
  scanTimeframeSignalsCausal,
  ScanTimeframeInput,
} from '../../services/autoSignalEngine';
import { evaluateInstitutionalEntryGuard } from '../../services/institutionalRobotGuard';
import { MarketTickEvent, VpsMarketDataEngine } from './vpsMarketDataEngine';
import { normalizeSymbolCodeForSource, normalizeVpsSource, sanitizeVpsUserId } from './vpsProtocol';
import { PersistedUserState, VpsStorage } from './vpsStorage';

const ALL_TF_SECONDS = [60, 180, 300, 900, 1800, 3600, 14400, 86400, 604800];
const SCAN_INTERVAL_MS = 1_000;
const LIVE_FORMING_SCAN_THROTTLE_MS = 1_000;

export interface SignalsChangedEvent {
  userId: string;
  signals: AutoSignalItem[];
  changed: AutoSignalItem[];
  lastScanAtMs: number;
}

interface VpsScanSignature {
  closedTipSec: number;
  closedTipOhlc: string;
  formingTipSig?: string;
  lastLiveScanAtMs?: number;
  candleLen: number;
  configKey: string;
  mtfTipKey: string;
  emptyCheckedAtMs?: number;
}

const yieldNodeEventLoop = () =>
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

export class VpsSignalEngine extends EventEmitter {
  private readonly storage: VpsStorage;
  private readonly marketData: VpsMarketDataEngine;
  private scanTimer: NodeJS.Timeout | null = null;
  private isScanning = false;
  private started = false;
  private lastScanAtMs: number | null = null;
  private lastError: string | null = null;
  private scanUsersInFlight = new Set<string>();
  private scanInFlightPromises = new Map<string, Promise<AutoSignalItem[]>>();
  private queuedScanUsers = new Map<
    string,
    { notifyAlways: boolean; prioritySeriesKeys: Set<string>; forceAll: boolean }
  >();
  private lastScanMeta = new Map<string, VpsScanSignature>();
  private symbolConfigKeyCache = new Map<string, { versionKey: string; key: string }>();
  private pendingNewCandleScanTimers = new Map<string, NodeJS.Immediate>();
  private dirtyNewCandleSeries = new Map<string, Set<string>>();
  private lastSeenSeriesClosedSig = new Map<string, string>();
  private lastSeenSeriesFormingSig = new Map<string, string>();
  private lastLiveFormingScanScheduleMs = new Map<string, number>();
  private lastScannedTfByUser = new Map<string, number>();
  private brokerSymbolMetaResolver: ((uid: string, brokerSymbol: string) => any | null) | null = null;
  private institutionalEventsResolver: (() => Promise<EconomicEvent[]>) | null = null;
  private institutionalLiveGuardResolver:
    | ((uid: string, symbolCode: string) => ScanTimeframeInput['liveGuard'] | null | undefined)
    | null = null;
  private blockedSignalIdsByUser = new Map<string, { configKey: string; ids: Set<string> }>();
  private cachedEconomicEvents: EconomicEvent[] = [];
  private diagLogCooldown = new Map<string, number>();

  constructor(storage: VpsStorage, marketData: VpsMarketDataEngine) {
    super();
    this.setMaxListeners(50);
    this.storage = storage;
    this.marketData = marketData;
  }

  public setBrokerSymbolMetaResolver(fn: (uid: string, brokerSymbol: string) => any | null) {
    this.brokerSymbolMetaResolver = fn;
  }

  public setInstitutionalEventsResolver(fn: () => Promise<EconomicEvent[]>) {
    this.institutionalEventsResolver = fn;
  }

  public setInstitutionalLiveGuardResolver(
    fn: (uid: string, symbolCode: string) => ScanTimeframeInput['liveGuard'] | null | undefined
  ) {
    this.institutionalLiveGuardResolver = fn;
  }

  private getBlockedBucket(
    uid: string,
    userState: PersistedUserState
  ): { configKey: string; ids: Set<string> } {
    const configVersionKey = `${userState.configUpdatedAtMs || 0}:${userState.updatedAtMs || 0}`;
    let bucket = this.blockedSignalIdsByUser.get(uid);
    if (!bucket || bucket.configKey !== configVersionKey) {
      bucket = { configKey: configVersionKey, ids: new Set<string>() };
      this.blockedSignalIdsByUser.set(uid, bucket);
    }
    return bucket;
  }

  private recordBlockedSignalId(
    bucket: { configKey: string; ids: Set<string> },
    signalId: string
  ) {
    if (!signalId) return;
    if (bucket.ids.size >= 500) {
      const oldest = bucket.ids.values().next().value;
      if (oldest) bucket.ids.delete(oldest);
    }
    bucket.ids.add(signalId);
  }

  private isActivationBlockedByProtection(params: {
    uid: string;
    sig: AutoSignalItem;
    symCode: string;
    userState: PersistedUserState;
    candles?: Candle[] | null;
    livePrice?: number | null;
    liveBid?: number | null;
    liveAsk?: number | null;
    economicEvents: EconomicEvent[];
    nowSec: number;
  }): { blocked: boolean; isTransient: boolean } {
    const { uid, sig, symCode, userState, livePrice, liveBid, liveAsk, economicEvents, nowSec } =
      params;
    const rules = getStrategyBotRules(
      userState.indicatorConfig,
      sig.primaryIndicator,
      userState.autoTradeConfig
    );
    if (
      !(
        rules.sessionFilterEnabled ||
        rules.newsFilterEnabled ||
        rules.hmrFilterEnabled ||
        rules.spreadFilterEnabled
      )
    ) {
      return { blocked: false, isTransient: false };
    }

    const liveGuard = this.institutionalLiveGuardResolver?.(uid, symCode);
    const resolvedBid =
      typeof liveBid === 'number' && Number.isFinite(liveBid) && liveBid > 0
        ? liveBid
        : liveGuard?.bid ?? null;
    const resolvedAsk =
      typeof liveAsk === 'number' && Number.isFinite(liveAsk) && liveAsk > 0
        ? liveAsk
        : liveGuard?.ask ?? null;
    const resolvedSpreadPrice =
      resolvedBid && resolvedAsk && resolvedAsk >= resolvedBid
        ? resolvedAsk - resolvedBid
        : liveGuard?.spreadPrice ?? null;
    const guardRes = evaluateInstitutionalEntryGuard({
      symbolCode: sig.symbolCode,
      brokerSymbol: liveGuard?.brokerSymbol,
      decimals: liveGuard?.decimals ?? sig.decimals,
      pipSize: liveGuard?.pipSize ?? sig.pipSize,
      timeframeLabel: sig.timeframeLabel,
      entryPrice:
        typeof livePrice === 'number' && Number.isFinite(livePrice) && livePrice > 0
          ? livePrice
          : sig.entryPrice,
      stopLoss: sig.slEnabled && sig.slPrice > 0 ? sig.slPrice : null,
      bid: resolvedBid,
      ask: resolvedAsk,
      spreadPrice: resolvedSpreadPrice,
      spreadPoints: liveGuard?.spreadPoints ?? null,
      session: liveGuard?.session ?? null,
      summary: liveGuard?.summary ?? null,
      openTrades: liveGuard?.openTrades,
      economicEvents,
      rules,
      nowSec,
    });
    if (guardRes.allowed) {
      return { blocked: false, isTransient: false };
    }
    const isTransient =
      guardRes.reasonCode === 'wide_spread' ||
      guardRes.reasonCode === 'spread_sl_ratio' ||
      guardRes.reasonCode === 'hmr_margin_low';
    return { blocked: true, isTransient };
  }

  private resolveDirectionalTickPrice(
    sig: AutoSignalItem,
    bid?: number | null,
    ask?: number | null,
    fallback?: number | null
  ): number | null {
    const validBid = typeof bid === 'number' && Number.isFinite(bid) && bid > 0 ? bid : 0;
    const validAsk = typeof ask === 'number' && Number.isFinite(ask) && ask > 0 ? ask : 0;
    const validFallback = typeof fallback === 'number' && Number.isFinite(fallback) && fallback > 0 ? fallback : null;
    if (!validBid && !validAsk) return validFallback;
    if (sig.status === 'PENDING') {
      return sig.side === 'BUY' ? (validAsk || validBid || validFallback) : (validBid || validAsk || validFallback);
    }
    return sig.side === 'BUY' ? (validBid || validAsk || validFallback) : (validAsk || validBid || validFallback);
  }

  public start() {
    if (this.started) return;
    this.started = true;
    // Run initial scan immediately after boot regardless of autoTradeConfig.enabled or connected browsers
    setTimeout(() => {
      if (this.started) void this.scanAllUsers();
    }, 200);

    this.scanTimer = setInterval(() => {
      void this.scanAllUsers();
    }, SCAN_INTERVAL_MS);
  }

  public stop() {
    this.started = false;
    if (this.scanTimer) {
      clearInterval(this.scanTimer);
      this.scanTimer = null;
    }
    for (const timer of this.pendingNewCandleScanTimers.values()) {
      clearImmediate(timer);
    }
    this.pendingNewCandleScanTimers.clear();
    this.dirtyNewCandleSeries.clear();
  }

  private scheduleNewCandleScan(uid: string) {
    if (!this.started || this.pendingNewCandleScanTimers.has(uid)) return;
    const timer = setImmediate(() => {
      this.pendingNewCandleScanTimers.delete(uid);
      if (this.started) {
        void this.scanUserNow(uid);
      }
    });
    this.pendingNewCandleScanTimers.set(uid, timer);
  }

  private getClosedTipInfo(
    candles: Candle[],
    tfSec: number,
    nowSec: number
  ): { time: number; ohlc: string } {
    if (!candles || candles.length < 2) return { time: 0, ohlc: '' };
    let idx = candles.length - 1;
    while (idx > 0 && candles[idx].time + tfSec > nowSec) {
      idx--;
    }
    const tip = candles[Math.max(0, idx)];
    if (!tip) return { time: 0, ohlc: '' };
    // Hash the last 3 closed bars' OHLC so any late/corrected OHLC immediately triggers re-scan
    const startIdx = Math.max(0, idx - 2);
    const parts: string[] = [];
    for (let i = startIdx; i <= idx; i++) {
      const c = candles[i];
      parts.push(`${c.time}:${c.open}|${c.high}|${c.low}|${c.close}`);
    }
    return {
      time: tip.time,
      ohlc: parts.join(';'),
    };
  }

  private setScanMeta(key: string, sig: VpsScanSignature) {
    if (this.lastScanMeta.has(key)) {
      this.lastScanMeta.delete(key);
    } else if (this.lastScanMeta.size >= 2500) {
      const oldestKey = this.lastScanMeta.keys().next().value;
      if (oldestKey) this.lastScanMeta.delete(oldestKey);
    }
    this.lastScanMeta.set(key, sig);
  }

  public invalidateUserScanMeta(rawUserId: string) {
    const uid = sanitizeVpsUserId(rawUserId);
    const prefix = `${uid}::`;
    for (const key of Array.from(this.lastScanMeta.keys())) {
      if (key.startsWith(prefix)) this.lastScanMeta.delete(key);
    }
    for (const key of Array.from(this.symbolConfigKeyCache.keys())) {
      if (key.startsWith(prefix)) this.symbolConfigKeyCache.delete(key);
    }
    for (const key of Array.from(this.diagLogCooldown.keys())) {
      if (key.startsWith(prefix)) this.diagLogCooldown.delete(key);
    }
  }

  private logDiagThrottled(
    uid: string,
    keySuffix: string,
    message: string,
    level: 'info' | 'warn' | 'error' = 'warn',
    cooldownMs = 5 * 60_000
  ) {
    const fullKey = `${uid}::${keySuffix}`;
    const nowMs = Date.now();
    const last = this.diagLogCooldown.get(fullKey) ?? 0;
    if (nowMs - last < cooldownMs) return;
    if (this.diagLogCooldown.size >= 1500) {
      const oldestKey = this.diagLogCooldown.keys().next().value;
      if (oldestKey) this.diagLogCooldown.delete(oldestKey);
    }
    this.diagLogCooldown.set(fullKey, nowMs);
    this.storage.addLog(level, message, uid);
  }

  public getIsScanning(): boolean {
    return this.isScanning;
  }

  public getLastScanAtMs(): number | null {
    return this.lastScanAtMs;
  }

  public getHealth(): VpsSubsystemHealth {
    return {
      status: !this.started ? 'stopped' : this.lastError ? 'degraded' : 'running',
      lastActivityAtMs: this.lastScanAtMs,
      detail: this.lastError
        ? `Scanner error: ${this.lastError}`
        : this.isScanning
          ? 'Sedang memindai sinyal 24/7'
          : `Scanner aktif (${this.storage.getUserIds().length} akun)`,
    };
  }

  public handleMarketTick(evt: MarketTickEvent) {
    const nowSec = Math.floor(Date.now() / 1000);
    const userIds =
      evt.source === 'broker' && evt.userId ? [evt.userId] : this.storage.getUserIds();

    for (const uid of userIds) {
      if (!this.storage.hasOpenUserSignals(uid)) continue;
      const signals = this.storage.getUserSignals(uid);
      if (signals.length === 0) continue;

      const userState = this.storage.getUserState(uid);
      const protectedSignalIds = new Set(
        userState.records.filter((r) => r.status === 'ordered').map((r) => r.signalId)
      );
      const blockedBucket = this.getBlockedBucket(uid, userState);
      const updatedList: AutoSignalItem[] = [];
      const activatedGroups = new Map<string, { symbolId: string; timeframeSec: number }>();
      let removedAny = false;
      for (const sig of signals) {
        if (sig.isClosed) continue;
        const sigSource = normalizeVpsSource(undefined, sig.symbolId);
        if (sigSource !== evt.source) continue;
        const sigCode = normalizeSymbolCodeForSource(sigSource, sig.symbolCode, sig.symbolCode);
        if (sigCode.toLowerCase() !== evt.symbolCode.toLowerCase()) continue;

        const tickPx =
          (evt.source === 'broker'
            ? this.resolveDirectionalTickPrice(sig, evt.bid, evt.ask, evt.livePrice)
            : evt.livePrice) ?? evt.livePrice;

        const sigSeries =
          evt.granularity === sig.timeframeSec
            ? null
            : this.marketData.getSeriesIfLoaded(
                sigSource,
                sigCode,
                sig.timeframeSec,
                sigSource === 'broker' ? uid : undefined
              );

        const nextSig = evaluateSignalLiveTickFast(sig, tickPx, nowSec);
        if (nextSig.status === 'PENDING' && !nextSig.isClosed) {
          const latestBarTime =
            evt.granularity === nextSig.timeframeSec
              ? evt.candle?.time ?? null
              : sigSeries && sigSeries.candles.length > 0
                ? sigSeries.candles[sigSeries.candles.length - 1].time
                : null;
          if (isStaleUnfilledPendingSignal(nextSig, tickPx, nowSec, latestBarTime)) {
            if (this.storage.deleteUserSignal(uid, sig.id)) {
              removedAny = true;
            }
            continue;
          }
        }

        if (
          sig.status === 'PENDING' &&
          nextSig.status !== 'PENDING' &&
          !nextSig.isClosed &&
          !protectedSignalIds.has(sig.id)
        ) {
          const seriesForGuard =
            sigSeries?.candles ||
            this.marketData.getSeriesIfLoaded(
              sigSource,
              sigCode,
              sig.timeframeSec,
              sigSource === 'broker' ? uid : undefined
            )?.candles;
          const actBlock = this.isActivationBlockedByProtection({
            uid,
            sig,
            symCode: sigCode,
            userState,
            candles: seriesForGuard,
            livePrice: tickPx,
            liveBid: evt.source === 'broker' ? evt.bid ?? null : null,
            liveAsk: evt.source === 'broker' ? evt.ask ?? null : null,
            economicEvents: this.cachedEconomicEvents,
            nowSec,
          });
          if (actBlock.blocked) {
            if (!actBlock.isTransient) {
              this.recordBlockedSignalId(blockedBucket, sig.id);
              if (this.storage.deleteUserSignal(uid, sig.id)) {
                removedAny = true;
              }
            }
            continue;
          }
        }

        if (
          nextSig !== sig &&
          (nextSig.status !== sig.status ||
            nextSig.isClosed !== sig.isClosed ||
            nextSig.tp1HitAtSec !== sig.tp1HitAtSec ||
            nextSig.tp2HitAtSec !== sig.tp2HitAtSec ||
            nextSig.tp3HitAtSec !== sig.tp3HitAtSec ||
            nextSig.slHitAtSec !== sig.slHitAtSec ||
            Boolean(nextSig.beTriggered) !== Boolean(sig.beTriggered) ||
            nextSig.beHitAtSec !== sig.beHitAtSec ||
            nextSig.closedReason !== sig.closedReason ||
            nextSig.activatedAtSec !== sig.activatedAtSec)
        ) {
          this.storage.upsertUserSignal(uid, sigSource, nextSig);
          updatedList.push(nextSig);
          if (sig.status === 'PENDING' && nextSig.status !== 'PENDING') {
            activatedGroups.set(`${nextSig.symbolId}_${nextSig.timeframeSec}`, {
              symbolId: nextSig.symbolId,
              timeframeSec: nextSig.timeframeSec,
            });
          }
        }
      }

      if (activatedGroups.size > 0) {
        const reconciledKeys = new Set<string>();
        for (const group of activatedGroups.values()) {
          const rKey = `${group.symbolId}::${group.timeframeSec}`;
          if (reconciledKeys.has(rKey)) continue;
          reconciledKeys.add(rKey);
          const oppClosed = this.storage.reconcileUserOppositeSignals(
            uid,
            group.symbolId,
            group.timeframeSec
          );
          for (const closedSig of oppClosed) {
            const idx = updatedList.findIndex((item) => item.id === closedSig.id);
            if (idx >= 0) updatedList[idx] = closedSig;
            else updatedList.push(closedSig);
          }
        }
      }

      if (updatedList.length > 0 || removedAny) {
        if (updatedList.length > 0) {
          this.storage.setUserExecutionMeta(uid, { lastSignalAtMs: Date.now() });
        }
        const all = this.storage.getUserSignals(uid);
        this.emit('signalsChanged', {
          userId: uid,
          signals: all,
          changed: updatedList,
          lastScanAtMs: this.lastScanAtMs || Date.now(),
        } satisfies SignalsChangedEvent);
      }
    }

    // Trigger 0ms scan whenever a new bar opens OR the series' closed-bar OHLC signature changes
    const loadedSeriesForEvt = this.marketData.getSeriesIfLoaded(
      evt.source,
      evt.symbolCode,
      evt.granularity,
      evt.source === 'broker' ? evt.userId : undefined
    );
    const closedTipForEvt =
      loadedSeriesForEvt && loadedSeriesForEvt.candles.length >= 2
        ? this.getClosedTipInfo(loadedSeriesForEvt.candles, evt.granularity, nowSec)
        : null;
    const closedSigNow = closedTipForEvt ? `${closedTipForEvt.time}#${closedTipForEvt.ohlc}` : '';
    const prevClosedSig = this.lastSeenSeriesClosedSig.get(evt.seriesKey) || '';
    const closedOhlcChanged = Boolean(closedSigNow && closedSigNow !== prevClosedSig);
    if (closedSigNow) {
      if (this.lastSeenSeriesClosedSig.size >= 2000 && !this.lastSeenSeriesClosedSig.has(evt.seriesKey)) {
        const oldest = this.lastSeenSeriesClosedSig.keys().next().value;
        if (oldest) this.lastSeenSeriesClosedSig.delete(oldest);
      }
      this.lastSeenSeriesClosedSig.set(evt.seriesKey, closedSigNow);
    }

    const tipCandleForEvt =
      loadedSeriesForEvt && loadedSeriesForEvt.candles.length > 0
        ? loadedSeriesForEvt.candles[loadedSeriesForEvt.candles.length - 1]
        : null;
    const formingSigNow = tipCandleForEvt
      ? `${tipCandleForEvt.time}#${tipCandleForEvt.high}#${tipCandleForEvt.low}#${evt.livePrice ?? tipCandleForEvt.close}`
      : '';
    const prevFormingSig = this.lastSeenSeriesFormingSig.get(evt.seriesKey) || '';
    const formingOhlcChanged = Boolean(formingSigNow && formingSigNow !== prevFormingSig);
    if (formingSigNow) {
      if (this.lastSeenSeriesFormingSig.size >= 2000 && !this.lastSeenSeriesFormingSig.has(evt.seriesKey)) {
        const oldest = this.lastSeenSeriesFormingSig.keys().next().value;
        if (oldest) this.lastSeenSeriesFormingSig.delete(oldest);
      }
      this.lastSeenSeriesFormingSig.set(evt.seriesKey, formingSigNow);
    }

    const nowTickMs = Date.now();
    const shouldTriggerLiveFormingScan = Boolean(
      formingOhlcChanged &&
        nowTickMs - (this.lastLiveFormingScanScheduleMs.get(evt.seriesKey) || 0) >=
          LIVE_FORMING_SCAN_THROTTLE_MS
    );

    if (evt.isNewCandle || closedOhlcChanged || shouldTriggerLiveFormingScan) {
      let triggeredAnyUser = false;
      for (const uid of userIds) {
        const u = this.storage.getUserState(uid);
        const matchesStrategyTf = AUTO_SIGNAL_INDICATOR_KEYS.some((key) => {
          if (
            isIndicatorActiveOnSymbolAndTimeframe(
              u.indicatorConfig,
              key,
              evt.symbolCode,
              evt.granularity,
              evt.symbolCode
            )
          ) {
            return true;
          }
          if (key === 'bbma' && u.indicatorConfig.bbma?.enabled && (u.indicatorConfig.bbma.bbmaRequireMtf ?? true)) {
            const rawBbmaTfs = Array.isArray(u.indicatorConfig.bbma.signalTimeframes)
              ? u.indicatorConfig.bbma.signalTimeframes
              : [];
            const activeBbmaTfs = rawBbmaTfs.length > 0 ? rawBbmaTfs : ALL_TF_SECONDS;
            return activeBbmaTfs.some(
              (scanTf) =>
                isIndicatorActiveOnSymbolAndTimeframe(
                  u.indicatorConfig,
                  'bbma',
                  evt.symbolCode,
                  scanTf,
                  evt.symbolCode
                ) && getRequiredBbmaHtfTimeframe(scanTf) === evt.granularity
            );
          }
          return false;
        });
        if (matchesStrategyTf) {
          triggeredAnyUser = true;
          let dirtySet = this.dirtyNewCandleSeries.get(uid);
          if (!dirtySet) {
            dirtySet = new Set();
            this.dirtyNewCandleSeries.set(uid, dirtySet);
          }
          const uidKey = evt.source === 'broker' ? uid : 'tv';
          const taskKey = `${evt.source}::${uidKey}::${evt.symbolCode}::${evt.granularity}`;
          dirtySet.add(taskKey);
          const queued = this.queuedScanUsers.get(uid);
          if (queued) {
            queued.prioritySeriesKeys.add(taskKey);
          }
          this.scheduleNewCandleScan(uid);
        }
      }
      if (triggeredAnyUser && shouldTriggerLiveFormingScan) {
        if (
          this.lastLiveFormingScanScheduleMs.size >= 2000 &&
          !this.lastLiveFormingScanScheduleMs.has(evt.seriesKey)
        ) {
          const oldest = this.lastLiveFormingScanScheduleMs.keys().next().value;
          if (oldest) this.lastLiveFormingScanScheduleMs.delete(oldest);
        }
        this.lastLiveFormingScanScheduleMs.set(evt.seriesKey, nowTickMs);
      }
    }
  }

  public async scanAllUsers(): Promise<void> {
    if (this.isScanning) return;
    this.isScanning = true;
    try {
      const userIds = this.storage.getUserIds();
      const hasNamedUsers = userIds.some((id) => id !== 'default');
      for (const uid of userIds) {
        if (!this.started) break;
        if (uid === 'default' && hasNamedUsers) {
          const def = this.storage.getUserState('default');
          if (
            !def.autoTradeConfig.enabled &&
            !def.mtCredentials?.accountNumber &&
            this.storage.getUserPushSubscriptions('default', true).length === 0
          ) {
            continue;
          }
        }
        await this.scanUserNow(uid);
      }
      this.lastScanAtMs = Date.now();
      this.lastError = null;
    } catch (err: any) {
      this.lastError = err?.message || 'Error scan sinyal 24/7';
    } finally {
      this.isScanning = false;
    }
  }

  public async scanUserNow(
    rawUserId: string,
    options?: { notifyAlways?: boolean; prioritySeriesKeys?: string[] }
  ): Promise<AutoSignalItem[]> {
    const uid = sanitizeVpsUserId(rawUserId);
    const requestNotifyAlways = Boolean(options?.notifyAlways);
    const requestPriorityKeys = Array.isArray(options?.prioritySeriesKeys)
      ? options!.prioritySeriesKeys.filter(Boolean)
      : [];
    if (requestPriorityKeys.length > 0) {
      let dirtySet = this.dirtyNewCandleSeries.get(uid);
      if (!dirtySet) {
        dirtySet = new Set();
        this.dirtyNewCandleSeries.set(uid, dirtySet);
      }
      for (const k of requestPriorityKeys) dirtySet.add(k);
    }
    if (this.scanUsersInFlight.has(uid)) {
      let prevQueued = this.queuedScanUsers.get(uid);
      if (!prevQueued) {
        prevQueued = { notifyAlways: false, prioritySeriesKeys: new Set(), forceAll: false };
        this.queuedScanUsers.set(uid, prevQueued);
      }
      prevQueued.notifyAlways = Boolean(prevQueued.notifyAlways || requestNotifyAlways);
      if (requestPriorityKeys.length > 0) {
        for (const k of requestPriorityKeys) prevQueued.prioritySeriesKeys.add(k);
      } else {
        prevQueued.forceAll = true;
      }
      const existingPromise = this.scanInFlightPromises.get(uid);
      if (existingPromise) {
        return existingPromise;
      }
      return this.storage.getUserSignals(uid);
    }

    this.scanUsersInFlight.add(uid);
    const scanPromise = (async (): Promise<AutoSignalItem[]> => {
      let notifyAlways = requestNotifyAlways;
      let latestResult: AutoSignalItem[] = this.storage.getUserSignals(uid);
      try {
        while (true) {
          const userState = this.storage.getUserState(uid);
      const resolveLiveMeta = (sig: AutoSignalItem) => {
        const sigSource = normalizeVpsSource(undefined, sig.symbolId);
        const sigCode = normalizeSymbolCodeForSource(sigSource, sig.symbolCode, sig.symbolCode);
        const baseLive = this.marketData.getLivePrice(
          sigSource,
          sigCode,
          sigSource === 'broker' ? uid : undefined
        );
        const brokerQuote =
          sigSource === 'broker' ? this.marketData.getBrokerBidAsk(uid, sigCode, 35_000) : null;
        const livePrice =
          sigSource === 'broker'
            ? this.resolveDirectionalTickPrice(sig, brokerQuote?.bid, brokerQuote?.ask, baseLive)
            : baseLive;
        const sigSeries = this.marketData.getSeriesIfLoaded(
          sigSource,
          sigCode,
          sig.timeframeSec,
          sigSource === 'broker' ? uid : undefined
        );
        const latestBarTime =
          sigSeries && sigSeries.candles.length > 0
            ? sigSeries.candles[sigSeries.candles.length - 1].time
            : null;
        return { livePrice, latestBarTime };
      };

          const activeTfs = this.getActiveTimeframesFromConfig(userState.indicatorConfig);
          if (activeTfs.length === 0) {
            const pruned = this.storage.pruneStaleAndOutOfScopeOpenSignals(uid, resolveLiveMeta, {
              pruneMismatchedClosed: true,
            });
            latestResult = pruned.all;
            if (pruned.removedIds.length > 0 || notifyAlways) {
              const scanTs = Date.now();
              this.emit('signalsChanged', {
                userId: uid,
                signals: pruned.all,
                changed: [],
                lastScanAtMs: scanTs,
              } satisfies SignalsChangedEvent);
            }
          } else {

      const rawSymbolIds = collectStrategySymbolIds(userState.indicatorConfig, {
        enabledOnly: true,
        fallbackSymbolIds:
          userState.signalScope.symbolIds.length > 0
            ? userState.signalScope.symbolIds
            : userState.activeChart?.symbolId
              ? [userState.activeChart.symbolId]
              : [],
      });

      const targetSymbols: Array<{ sym: SymbolInfo; source: VpsMarketSource; code: string }> = [];
      for (const id of Array.from(new Set(rawSymbolIds))) {
        const source = normalizeVpsSource(
          userState.activeChart?.symbolId === id ? userState.activeChart.source : undefined,
          id
        );
        if (source === 'broker') {
          const brokerSym = normalizeSymbolCodeForSource('broker', id, id);
          if (!brokerSym) continue;
          const brokerMeta = this.brokerSymbolMetaResolver?.(uid, brokerSym);
          const built = buildBrokerSymbolInfo(
            brokerMeta && brokerMeta.symbol ? { ...brokerMeta, symbol: brokerMeta.symbol } : { symbol: brokerSym }
          );
          targetSymbols.push({
            source: 'broker',
            code: brokerSym,
            sym: {
              ...built,
              id,
            },
          });
        } else {
          const found = findAnySymbol(id, ALL_SYMBOLS);
          if (found) {
            targetSymbols.push({
              source: 'tradingview',
              code: found.code.toUpperCase(),
              sym: found,
            });
          }
        }
      }

      if (targetSymbols.length === 0) {
        const fallbackSym = findAnySymbol('bq_XAUUSD', ALL_SYMBOLS)!;
        targetSymbols.push({ source: 'tradingview', code: fallbackSym.code, sym: fallbackSym });
      }

      this.marketData.registerWatchedTvSymbols(
        targetSymbols.filter((t) => t.source === 'tradingview').map((t) => t.code)
      );

      const nowSec = Math.floor(Date.now() / 1000);
      const allChanged: AutoSignalItem[] = [];
      let totalRemoved = 0;
      const protectedSignalIds = new Set(
        userState.records.filter((r) => r.status === 'ordered').map((r) => r.signalId)
      );

      const configVersionKey = `${userState.configUpdatedAtMs || 0}:${userState.updatedAtMs || 0}`;
      const blockedBucket = this.getBlockedBucket(uid, userState);

      const needsEconomicEvents = AUTO_SIGNAL_INDICATOR_KEYS.some((key) => {
        if (!userState.indicatorConfig[key]?.enabled) return false;
        const r = getStrategyBotRules(userState.indicatorConfig, key, userState.autoTradeConfig);
        return r.newsFilterEnabled || r.hmrFilterEnabled;
      });
      const userEconomicEvents =
        needsEconomicEvents && this.institutionalEventsResolver
          ? await this.institutionalEventsResolver().catch(() => [] as EconomicEvent[])
          : ([] as EconomicEvent[]);
      if (needsEconomicEvents && this.institutionalEventsResolver) {
        this.cachedEconomicEvents = userEconomicEvents;
      }

      const getSymbolConfigKey = (sym: SymbolInfo): string => {
        const cacheId = `${uid}::${sym.id}`;
        const cachedCfg = this.symbolConfigKeyCache.get(cacheId);
        if (cachedCfg && cachedCfg.versionKey === configVersionKey) {
          return cachedCfg.key;
        }
        const parts: Record<string, unknown> = {};
        for (const key of AUTO_SIGNAL_INDICATOR_KEYS) {
          const entry = userState.indicatorConfig[key];
          if (!doesStrategyTargetSymbol(getStrategySymbolId(userState.indicatorConfig, key), sym.id, sym.code)) {
            parts[key] = null;
            continue;
          }
          parts[key] = {
            ...entry,
            slTpConfig: getStrategySlTpConfig(
              userState.indicatorConfig,
              key,
              userState.slTpConfig,
              sym.code
            ),
            botRules: getStrategyBotRules(
              userState.indicatorConfig,
              key,
              userState.autoTradeConfig
            ),
          };
        }
        const serialized = JSON.stringify(parts);
        if (this.symbolConfigKeyCache.size >= 1000) {
          const oldestKey = this.symbolConfigKeyCache.keys().next().value;
          if (oldestKey) this.symbolConfigKeyCache.delete(oldestKey);
        }
        this.symbolConfigKeyCache.set(cacheId, { versionKey: configVersionKey, key: serialized });
        return serialized;
      };
      const isMultiSymbol = targetSymbols.length > 1;

      // Deduplicate and pre-load all required (source, symbolCode, timeframe) series with bounded concurrency (4)
      const preloadTasks = new Map<
        string,
        { source: VpsMarketSource; symbolCode: string; granularity: number; userId?: string; limit: number }
      >();
      const registerPreloadTask = (
        source: VpsMarketSource,
        symbolCode: string,
        granularity: number,
        limit: number
      ) => {
        const uidKey = source === 'broker' ? uid : 'tv';
        const taskKey = `${source}::${uidKey}::${symbolCode}::${granularity}`;
        const existing = preloadTasks.get(taskKey);
        if (!existing || limit > existing.limit) {
          preloadTasks.set(taskKey, {
            source,
            symbolCode,
            granularity,
            userId: source === 'broker' ? uid : undefined,
            limit,
          });
        }
      };

      const symbolActiveTfsMap = new Map<string, number[]>();
      for (const item of targetSymbols) {
        const symTfs = activeTfs.filter((tfSec) =>
          AUTO_SIGNAL_INDICATOR_KEYS.some((key) =>
            isIndicatorActiveOnSymbolAndTimeframe(
              userState.indicatorConfig,
              key,
              item.sym.id,
              tfSec,
              item.sym.code
            )
          )
        );
        symbolActiveTfsMap.set(item.sym.id, symTfs);
        for (const tfSec of symTfs) {
          const baseTvLimit = tfSec <= 300 ? 2500 : tfSec <= 3600 ? 1500 : 900;
          const gridNeeded = isIndicatorActiveOnSymbolAndTimeframe(
            userState.indicatorConfig,
            'grid',
            item.sym.id,
            tfSec,
            item.sym.code
          )
            ? Math.min(2500, Math.max(200, (userState.indicatorConfig.grid.gridLookbackBars || 48) + 80))
            : 0;
          const tvBarLimit = Math.max(baseTvLimit, gridNeeded);
          registerPreloadTask(
            item.source,
            item.code,
            tfSec,
            item.source === 'broker' ? Math.max(900, Math.min(1200, gridNeeded)) : tvBarLimit
          );
          const ltfSec = getPreferredLowerTimeframe(tfSec);
          if (ltfSec) {
            registerPreloadTask(
              item.source,
              item.code,
              ltfSec,
              item.source === 'broker' ? 1200 : 2500
            );
          }
          if (
            isIndicatorActiveOnSymbolAndTimeframe(
              userState.indicatorConfig,
              'bbma',
              item.sym.id,
              tfSec,
              item.sym.code
            ) &&
            (userState.indicatorConfig.bbma.bbmaRequireMtf ?? true)
          ) {
            const bbmaHtfSec = getRequiredBbmaHtfTimeframe(tfSec);
            if (bbmaHtfSec) {
              const bbmaHtfLimit = bbmaHtfSec <= 300 ? 1500 : 700;
              registerPreloadTask(
                item.source,
                item.code,
                bbmaHtfSec,
                item.source === 'broker' ? Math.min(1200, bbmaHtfLimit) : bbmaHtfLimit
              );
            }
          }
        }
      }

      // Snapshot only the currently dirty keys so newly arriving M3/M5/M1 dirty keys during async preload are preserved
      const liveDirtySet = this.dirtyNewCandleSeries.get(uid);
      const consumedDirtyKeys = liveDirtySet ? Array.from(liveDirtySet) : [];
      const dirtyTasksForUid = consumedDirtyKeys.length > 0 ? new Set(consumedDirtyKeys) : null;
      if (liveDirtySet) {
        for (const k of consumedDirtyKeys) {
          liveDirtySet.delete(k);
        }
        if (liveDirtySet.size === 0) {
          this.dirtyNewCandleSeries.delete(uid);
        }
      }

      const resolvedCandlesMap = new Map<string, Candle[]>();
      const taskEntries = Array.from(preloadTasks.entries());
      const CONCURRENCY = Math.min(8, Math.max(1, taskEntries.length));
      let nextTaskIdx = 0;
      await Promise.all(
        Array.from({ length: CONCURRENCY }, async () => {
          while (nextTaskIdx < taskEntries.length) {
            const [taskKey, task] = taskEntries[nextTaskIdx++];
            try {
              const forceRefreshTask = Boolean(dirtyTasksForUid?.has(taskKey));
              const s = await this.marketData.ensureSeriesLoaded({
                ...task,
                ...(forceRefreshTask ? { forceRefresh: true } : {}),
                origin: 'signal_scan',
              });
              if (s && s.candles.length > 0) {
                resolvedCandlesMap.set(taskKey, s.candles);
              }
            } catch {
              // fallback handled per-timeframe below
            }
          }
        })
      );

      for (const item of targetSymbols) {
        const uidKey = item.source === 'broker' ? uid : 'tv';
        const rawSymActiveTfs = symbolActiveTfsMap.get(item.sym.id) || [];
        // Fair round-robin TF ordering so M3/M5 are never starved behind repeated M1 triggers
        const lastTf = this.lastScannedTfByUser.get(uid);
        const symActiveTfs = [...rawSymActiveTfs].sort((a, b) => {
          const aKey = `${item.source}::${uidKey}::${item.code}::${a}`;
          const bKey = `${item.source}::${uidKey}::${item.code}::${b}`;
          const aDirty = dirtyTasksForUid?.has(aKey) ? 1 : 0;
          const bDirty = dirtyTasksForUid?.has(bKey) ? 1 : 0;
          if (aDirty !== bDirty) return bDirty - aDirty;
          if (lastTf !== undefined) {
            const aJust = a === lastTf ? 1 : 0;
            const bJust = b === lastTf ? 1 : 0;
            if (aJust !== bJust) return aJust - bJust;
          }
          return a - b;
        });
        const userConfigKey = getSymbolConfigKey(item.sym);
        for (const tfSec of symActiveTfs) {
          this.lastScannedTfByUser.set(uid, tfSec);
          try {
            const tfTaskKey = `${item.source}::${uidKey}::${item.code}::${tfSec}`;
            let tfCandles = resolvedCandlesMap.get(tfTaskKey);
            if (!tfCandles) {
              const tvBarLimit = tfSec <= 300 ? 2500 : tfSec <= 3600 ? 1500 : 900;
              const series = await this.marketData.ensureSeriesLoaded({
                source: item.source,
                symbolCode: item.code,
                granularity: tfSec,
                userId: item.source === 'broker' ? uid : undefined,
                limit: item.source === 'broker' ? 900 : tvBarLimit,
                origin: 'signal_scan',
              });
              tfCandles = series.candles;
              if (tfCandles.length > 0) {
                resolvedCandlesMap.set(tfTaskKey, tfCandles);
              }
            }
            const tfLabelDiag = formatSignalTimeframeLabel(tfSec);
            const isBbmaActiveOnTf = isIndicatorActiveOnSymbolAndTimeframe(
              userState.indicatorConfig,
              'bbma',
              item.sym.id,
              tfSec,
              item.sym.code
            );
            const isGridActiveOnTf = isIndicatorActiveOnSymbolAndTimeframe(
              userState.indicatorConfig,
              'grid',
              item.sym.id,
              tfSec,
              item.sym.code
            );
            if (tfCandles.length < 30) {
              if (isBbmaActiveOnTf || isGridActiveOnTf) {
                this.logDiagThrottled(
                  uid,
                  `short:${item.sym.id}:${tfSec}`,
                  `Data candle ${item.sym.code} ${tfLabelDiag} kurang (${tfCandles.length}/30 bar) — scan BBMA/Grid ditunda sampai riwayat candle cukup`
                );
              }
              continue;
            }
            if (isBbmaActiveOnTf && tfCandles.length < 55) {
              this.logDiagThrottled(
                uid,
                `bbma-ema:${item.sym.id}:${tfSec}`,
                `Data candle ${item.sym.code} ${tfLabelDiag} baru ${tfCandles.length} bar (<55 untuk warmup EMA50 BBMA)`
              );
            }

            const ltfSec = getPreferredLowerTimeframe(tfSec);
            let lowerTfCandles: Candle[] | undefined;
            if (ltfSec) {
              const ltfTaskKey = `${item.source}::${uidKey}::${item.code}::${ltfSec}`;
              lowerTfCandles = resolvedCandlesMap.get(ltfTaskKey);
              if (!lowerTfCandles) {
                const ltfSeries = this.marketData.getSeriesIfLoaded(
                  item.source,
                  item.code,
                  ltfSec,
                  item.source === 'broker' ? uid : undefined
                );
                if (ltfSeries && ltfSeries.candles.length > 0) {
                  lowerTfCandles = ltfSeries.candles;
                  resolvedCandlesMap.set(ltfTaskKey, lowerTfCandles);
                }
              }
            }

            const htfCandlesByTf: Record<number, Candle[]> = {};
            const mtfTipParts: string[] = [];
            if (
              isIndicatorActiveOnSymbolAndTimeframe(
                userState.indicatorConfig,
                'bbma',
                item.sym.id,
                tfSec,
                item.sym.code
              ) &&
              (userState.indicatorConfig.bbma.bbmaRequireMtf ?? true)
            ) {
              const bbmaHtfSec = getRequiredBbmaHtfTimeframe(tfSec);
              if (bbmaHtfSec) {
                const htfTaskKey = `${item.source}::${uidKey}::${item.code}::${bbmaHtfSec}`;
                let htfCandles = resolvedCandlesMap.get(htfTaskKey);
                if (!htfCandles) {
                  const htfSeries = this.marketData.getSeriesIfLoaded(
                    item.source,
                    item.code,
                    bbmaHtfSec,
                    item.source === 'broker' ? uid : undefined
                  );
                  if (htfSeries && htfSeries.candles.length > 0) {
                    htfCandles = htfSeries.candles;
                    resolvedCandlesMap.set(htfTaskKey, htfCandles);
                  } else {
                    try {
                      const bbmaHtfLimit = bbmaHtfSec <= 300 ? 1500 : 700;
                      const loaded = await this.marketData.ensureSeriesLoaded({
                        source: item.source,
                        symbolCode: item.code,
                        granularity: bbmaHtfSec,
                        userId: item.source === 'broker' ? uid : undefined,
                        limit: item.source === 'broker' ? Math.min(1200, bbmaHtfLimit) : bbmaHtfLimit,
                        origin: 'signal_scan',
                      });
                      if (loaded && loaded.candles.length > 0) {
                        htfCandles = loaded.candles;
                        resolvedCandlesMap.set(htfTaskKey, htfCandles);
                      }
                    } catch {
                      // Leave missing if upstream fetch fails temporarily
                    }
                  }
                }
                if (htfCandles && htfCandles.length > 0) {
                  htfCandlesByTf[bbmaHtfSec] = htfCandles;
                  const htfClosed = this.getClosedTipInfo(htfCandles, bbmaHtfSec, nowSec);
                  mtfTipParts.push(`bbma:${bbmaHtfSec}:${htfClosed.time}:${htfClosed.ohlc}`);
                }
              }
            }

            const latestBarTime =
              tfCandles.length > 0 ? tfCandles[tfCandles.length - 1].time : null;
            const livePx =
              this.marketData.getLivePrice(
                item.source,
                item.code,
                item.source === 'broker' ? uid : undefined
              ) ?? null;
            const brokerQuote =
              item.source === 'broker' ? this.marketData.getBrokerBidAsk(uid, item.code, 35_000) : null;

            const scanMetaKey = `${uid}::${item.sym.id}::${tfSec}`;
            const closedTipInfo = this.getClosedTipInfo(tfCandles, tfSec, nowSec);
            const closedTipSec = closedTipInfo.time;
            const closedTipOhlc = closedTipInfo.ohlc;
            const formingBarForSig = tfCandles.length > 0 ? tfCandles[tfCandles.length - 1] : null;
            const formingTipSig = formingBarForSig
              ? `${formingBarForSig.time}#${formingBarForSig.high}#${formingBarForSig.low}#${livePx ?? formingBarForSig.close}`
              : '';
            const mtfTipKey = mtfTipParts.join(',');
            const prevScanMeta = this.lastScanMeta.get(scanMetaKey);

            const existingAllForUser = this.storage.getUserSignals(uid);
            const hasStoredForSymTf = existingAllForUser.some(
              (s) => s.symbolId === item.sym.id && s.timeframeSec === tfSec
            );
            const hasAnyActiveStrategyOnTf = AUTO_SIGNAL_INDICATOR_KEYS.some((k) =>
              isIndicatorActiveOnSymbolAndTimeframe(
                userState.indicatorConfig,
                k,
                item.sym.id,
                tfSec,
                item.sym.code
              )
            );
            const nowDiagMs = Date.now();
            const isEmptyRetryDue =
              !hasStoredForSymTf &&
              hasAnyActiveStrategyOnTf &&
              tfCandles.length >= 35 &&
              (!prevScanMeta?.emptyCheckedAtMs || nowDiagMs - prevScanMeta.emptyCheckedAtMs > 15_000);
            const isLiveFormingRescanDue = Boolean(
              hasAnyActiveStrategyOnTf &&
                formingTipSig &&
                prevScanMeta &&
                prevScanMeta.formingTipSig !== formingTipSig &&
                nowDiagMs - (prevScanMeta.lastLiveScanAtMs || 0) >= LIVE_FORMING_SCAN_THROTTLE_MS
            );

            // Fast path: skip heavy scan only when closed bar, forming tip (throttled), MTF tips & config are unchanged
            if (
              prevScanMeta &&
              !isEmptyRetryDue &&
              !isLiveFormingRescanDue &&
              prevScanMeta.closedTipSec === closedTipSec &&
              prevScanMeta.closedTipOhlc === closedTipOhlc &&
              prevScanMeta.candleLen === tfCandles.length &&
              prevScanMeta.configKey === userConfigKey &&
              prevScanMeta.mtfTipKey === mtfTipKey
            ) {
              const existingSigs = existingAllForUser;
              let anyOppCheck = false;
              for (const sig of existingSigs) {
                if (sig.isClosed || sig.symbolId !== item.sym.id || sig.timeframeSec !== tfSec) {
                  continue;
                }
                const sigLivePx =
                  item.source === 'broker'
                    ? this.resolveDirectionalTickPrice(sig, brokerQuote?.bid, brokerQuote?.ask, livePx)
                    : livePx;
                const nextSig = evaluateSignalStatusFromCandles(
                  sig,
                  tfCandles,
                  lowerTfCandles,
                  sigLivePx,
                  nowSec,
                  { evaluationMode: 'live' }
                );
                if (
                  nextSig.status === 'PENDING' &&
                  !nextSig.isClosed &&
                  isStaleUnfilledPendingSignal(nextSig, sigLivePx, nowSec, latestBarTime)
                ) {
                  if (this.storage.deleteUserSignal(uid, sig.id)) {
                    totalRemoved += 1;
                  }
                  continue;
                }
                if (
                  sig.status === 'PENDING' &&
                  nextSig.status !== 'PENDING' &&
                  !nextSig.isClosed &&
                  !protectedSignalIds.has(sig.id)
                ) {
                  const actBlock = this.isActivationBlockedByProtection({
                    uid,
                    sig,
                    symCode: item.code,
                    userState,
                    candles: tfCandles,
                    livePrice: sigLivePx,
                    economicEvents: userEconomicEvents,
                    nowSec,
                  });
                  if (actBlock.blocked) {
                    if (!actBlock.isTransient) {
                      this.recordBlockedSignalId(blockedBucket, sig.id);
                      if (this.storage.deleteUserSignal(uid, sig.id)) {
                        totalRemoved += 1;
                      }
                    }
                    continue;
                  }
                }
                if (
                  nextSig !== sig &&
                  (nextSig.status !== sig.status ||
                    nextSig.isClosed !== sig.isClosed ||
                    nextSig.tp1HitAtSec !== sig.tp1HitAtSec ||
                    nextSig.tp2HitAtSec !== sig.tp2HitAtSec ||
                    nextSig.tp3HitAtSec !== sig.tp3HitAtSec ||
                    nextSig.slHitAtSec !== sig.slHitAtSec ||
                    Boolean(nextSig.beTriggered) !== Boolean(sig.beTriggered) ||
                    nextSig.beHitAtSec !== sig.beHitAtSec ||
                    nextSig.closedReason !== sig.closedReason ||
                    nextSig.activatedAtSec !== sig.activatedAtSec)
                ) {
                  this.storage.upsertUserSignal(uid, item.source, nextSig);
                  allChanged.push(nextSig);
                  if (sig.status === 'PENDING' && nextSig.status !== 'PENDING') {
                    anyOppCheck = true;
                  }
                }
              }
              if (anyOppCheck) {
                const oppClosed = this.storage.reconcileUserOppositeSignals(
                  uid,
                  item.sym.id,
                  tfSec
                );
                if (oppClosed.length > 0) {
                  allChanged.push(...oppClosed);
                }
              }
              if (isMultiSymbol) {
                await yieldNodeEventLoop();
              }
              continue;
            }

            const existingForSymTf = this.storage
              .getUserSignals(uid)
              .filter((s) => s.symbolId === item.sym.id && s.timeframeSec === tfSec)
              .map((s) => s.id);

            const liveGuardBase = this.institutionalLiveGuardResolver?.(uid, item.code) || undefined;
            const liveGuardResolved: ScanTimeframeInput['liveGuard'] = liveGuardBase
              ? liveGuardBase
              : brokerQuote
                ? {
                    bid: brokerQuote.bid,
                    ask: brokerQuote.ask,
                    spreadPrice: brokerQuote.spread,
                  }
                : undefined;

            const newlyBlockedIds: string[] = [];
            const scanned = scanTimeframeSignalsCausal({
              symbol: {
                id: item.sym.id,
                code: item.sym.code,
                name: item.sym.name,
                decimals: item.sym.decimals,
                pipSize: item.sym.pipSize,
              },
              timeframeSec: tfSec,
              timeframeLabel: formatSignalTimeframeLabel(tfSec),
              tfCandles,
              lowerTfCandles,
              htfCandlesByTf,
              slTpConfig: userState.slTpConfig,
              indicatorConfig: userState.indicatorConfig,
              botExecutionRules: userState.autoTradeConfig,
              economicEvents: userEconomicEvents,
              existingSignalIds: existingForSymTf,
              protectedSignalIds: Array.from(protectedSignalIds),
              blockedSignalIds: Array.from(blockedBucket.ids),
              blockedIdsOut: newlyBlockedIds,
              liveGuard: liveGuardResolved,
              nowSec,
              livePrice: livePx,
              evaluationMode: 'live',
            });
            for (const bId of newlyBlockedIds) {
              this.recordBlockedSignalId(blockedBucket, bId);
            }

            const evaluatedList = scanned
              .map((sig) => {
                const sigLivePx =
                  item.source === 'broker'
                    ? this.resolveDirectionalTickPrice(sig, brokerQuote?.bid, brokerQuote?.ask, livePx)
                    : livePx;
                const evaluated =
                  sigLivePx && !sig.isClosed
                    ? evaluateSignalStatusFromCandles(
                        sig,
                        tfCandles,
                        lowerTfCandles,
                        sigLivePx,
                        nowSec,
                        { evaluationMode: 'live' }
                      )
                    : sig;
                return { sig, evaluated, sigLivePx };
              })
              .filter(({ sig, evaluated, sigLivePx }) => {
                if (
                  evaluated.status === 'PENDING' &&
                  !evaluated.isClosed &&
                  isStaleUnfilledPendingSignal(evaluated, sigLivePx, nowSec, latestBarTime)
                ) {
                  return false;
                }
                if (
                  sig.status === 'PENDING' &&
                  evaluated.status !== 'PENDING' &&
                  !evaluated.isClosed &&
                  !protectedSignalIds.has(evaluated.id)
                ) {
                  const actBlock = this.isActivationBlockedByProtection({
                    uid,
                    sig: evaluated,
                    symCode: item.code,
                    userState,
                    candles: tfCandles,
                    livePrice: sigLivePx,
                    economicEvents: userEconomicEvents,
                    nowSec,
                  });
                  if (actBlock.blocked) {
                    if (!actBlock.isTransient) {
                      this.recordBlockedSignalId(blockedBucket, evaluated.id);
                    }
                    return false;
                  }
                }
                return true;
              })
              .map(({ evaluated }) => evaluated);

            const reconciledList = reconcileOppositeSignalsList(evaluatedList, {
              indicatorConfig: userState.indicatorConfig,
            }).nextSignals;

            const { changed, removedIds } = this.storage.replaceUserSignalsForSymbolTf(
              uid,
              item.sym.id,
              tfSec,
              item.source,
              reconciledList,
              {
                protectedSignalIds,
                livePrice: livePx,
                latestBarTime,
                scannedMinTimeSec: tfCandles[0]?.time,
                indicatorConfig: userState.indicatorConfig,
              }
            );
            if (reconciledList.length === 0 && (isBbmaActiveOnTf || isGridActiveOnTf)) {
              const hints: string[] = [];
              if (isBbmaActiveOnTf) {
                const bbmaCfg = userState.indicatorConfig.bbma;
                const activeFilters: string[] = [];
                if (bbmaCfg.bbmaZeroLossOnly) activeFilters.push('Filter Zero Loss EMA50');
                if (bbmaCfg.bbmaRequireMtf ?? true) activeFilters.push('Konfirmasi MTF');
                hints.push(
                  `BBMA (${activeFilters.length > 0 ? activeFilters.join(' + ') : 'tanpa filter tambahan'})`
                );
              }
              if (isGridActiveOnTf) {
                const gCfg = userState.indicatorConfig.grid;
                hints.push(
                  `Grid (Fee ${gCfg.gridFeePct ?? 0}% / Min Profit ${gCfg.gridMinProfitPct ?? 0}%)`
                );
              }
              this.logDiagThrottled(
                uid,
                `empty:${item.sym.id}:${tfSec}`,
                `Scan ${item.sym.code} ${tfLabelDiag} menghasilkan 0 sinyal dari ${tfCandles.length} candle [${hints.join('; ')}]`
              );
            }
            this.setScanMeta(scanMetaKey, {
              closedTipSec,
              closedTipOhlc,
              formingTipSig,
              lastLiveScanAtMs: Date.now(),
              candleLen: tfCandles.length,
              configKey: userConfigKey,
              mtfTipKey,
              emptyCheckedAtMs: reconciledList.length === 0 ? Date.now() : undefined,
            });
            if (changed.length > 0) {
              allChanged.push(...changed);
            }
            totalRemoved += removedIds.length;
            await yieldNodeEventLoop();
          } catch (scanErr: any) {
            const errMsg = scanErr?.message || String(scanErr);
            this.logDiagThrottled(
              uid,
              `err:${item.sym.id}:${tfSec}`,
              `Gagal scan ${item.sym.code} ${formatSignalTimeframeLabel(tfSec)}: ${errMsg}`,
              'warn',
              60_000
            );
          }
        }
      }

            const pruned = this.storage.pruneStaleAndOutOfScopeOpenSignals(uid, resolveLiveMeta, {
              pruneMismatchedClosed: true,
            });
            totalRemoved += pruned.removedIds.length;

            const scanTs = Date.now();
            this.lastScanAtMs = scanTs;
            if (allChanged.length > 0) {
              this.storage.setUserExecutionMeta(uid, { lastSignalAtMs: scanTs });
            }
            const all = this.storage.getUserSignals(uid);
            latestResult = all;

            if (allChanged.length > 0 || totalRemoved > 0 || notifyAlways) {
              this.emit('signalsChanged', {
                userId: uid,
                signals: all,
                changed: allChanged,
                lastScanAtMs: scanTs,
              } satisfies SignalsChangedEvent);
            }
          }

          const queuedNext = this.queuedScanUsers.get(uid);
          if (!queuedNext) {
            break;
          }
          this.queuedScanUsers.delete(uid);
          if (queuedNext.prioritySeriesKeys.size > 0) {
            let dirtySet = this.dirtyNewCandleSeries.get(uid);
            if (!dirtySet) {
              dirtySet = new Set();
              this.dirtyNewCandleSeries.set(uid, dirtySet);
            }
            for (const k of queuedNext.prioritySeriesKeys) dirtySet.add(k);
          }
          notifyAlways = notifyAlways || queuedNext.notifyAlways;
        }
        return latestResult;
      } finally {
        this.queuedScanUsers.delete(uid);
        this.scanUsersInFlight.delete(uid);
        this.scanInFlightPromises.delete(uid);
      }
    })();

    this.scanInFlightPromises.set(uid, scanPromise);
    return scanPromise;
  }

  public getActiveTimeframesFromConfig(indCfg: AutoSignalIndicatorSettings): number[] {
    const activeTfs = new Set<number>();
    const keys: AutoSignalIndicatorKey[] = ['bbma', 'grid'];
    for (const key of keys) {
      for (const tf of ALL_TF_SECONDS) {
        if (isIndicatorActiveOnTimeframe(indCfg, key, tf)) {
          activeTfs.add(tf);
        }
      }
    }
    return Array.from(activeTfs).sort((a, b) => a - b);
  }
}
