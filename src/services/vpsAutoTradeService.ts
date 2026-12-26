import { appMemoryStore } from './appMemoryStore';
import {
  AutoSignalIndicatorSettings,
  AutoSignalItem,
  DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS,
  DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG,
  EXPECTED_VPS_WORKER_BUILD_VERSION,
  SavedVpsProfile,
  VpsConnectionProfile,
  VpsHostNetworkInfo,
  VpsMtCredentialsPayload,
  VpsSyncPayload,
  VpsWorkerStatus,
} from '../types';
import {
  collectStrategySymbolIds,
  computeUserSignalConfigHash,
  isSignalTrulyActive,
} from './autoSignalEngine';
import { autoSignalService } from './autoSignalService';
import { journalService } from './journalService';
import { marketPriceService } from './marketPriceService';
import { mtAutoTradeService } from './mtAutoTradeService';
import { getAuthMemoryToken } from './authService';
import { isRunningInHostBridgeIframe } from './serverBridgeService';
import { flushCriticalUserState, USER_STATE_HYDRATED_EVENT } from './userStateSync';
import { getOrCreateVpsUserId, vpsStreamService } from './vpsStreamService';

const LS_VPS_PROFILE_KEY = 'mfx_vps_autotrade_profile_v1';
const LS_VPS_SAVED_PROFILES_KEY = 'mfx_vps_saved_profiles_v1';
const VPS_HTTP_TIMEOUT_MS = 20_000;
const VPS_SSH_TIMEOUT_MS = 120_000;

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs = VPS_HTTP_TIMEOUT_MS
): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(input, {
      ...init,
      signal: controller.signal,
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Koneksi ke agen VPS timeout. Silakan coba lagi.');
    }
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
}

export interface VpsServiceSnapshot {
  profile: VpsConnectionProfile | null;
  savedProfiles: SavedVpsProfile[];
  status: VpsWorkerStatus | null;
  isProvisioning: boolean;
  isSyncing: boolean;
  isLoadingStatus: boolean;
  reachableExternally: boolean;
  hasHydratedFromVps: boolean;
  syncConfirmed: boolean;
  lastSyncedAtMs: number | null;
  error: string | null;
}

type VpsListener = (snapshot: VpsServiceSnapshot) => void;
type VpsNoticeListener = (message: string, tone: 'profit' | 'loss' | 'neutral') => void;

class VpsAutoTradeService {
  private profile: VpsConnectionProfile | null = null;
  private savedProfiles: SavedVpsProfile[] = [];
  private status: VpsWorkerStatus | null = null;
  private isProvisioning = false;
  private isSyncing = false;
  private isLoadingStatus = typeof window !== 'undefined';
  private hasLoadedStatusOnce = false;
  private reachableExternally = true;
  private hasHydratedFromVps = false;
  private syncConfirmed = false;
  private lastSyncedAtMs: number | null = null;
  private lastKnownVpsConfigUpdatedAtMs = 0;
  private isApplyingVpsHydration = false;
  private pendingUserConfigDirty = false;
  private localMutationSeq = 0;
  private confirmedMutationSeq = 0;
  private lastLocalMutationAtMs = 0;
  private lastSyncSignature = '';
  private lastAutoEnabledState: boolean | null = null;
  private error: string | null = null;
  private lastVpsDbError: string | null = null;
  private mysqlSyncInFlight: Promise<void> | null = null;

  private listeners: Set<VpsListener> = new Set();
  private noticeListeners: Set<VpsNoticeListener> = new Set();
  private syncTimer: number | null = null;
  private pollTimer: number | null = null;
  private inflightSyncPromise: Promise<boolean> | null = null;
  private fallbackSignalsFetchInFlight = false;
  private inflightFallbackSignalsPromise: Promise<void> | null = null;
  private lastFallbackSignalsFetchAtMs = 0;
  private lastHttpSignalsAppliedAtMs = 0;
  private hasAttemptedTelemetryFetch = false;

  constructor() {
    this.loadSavedProfiles();
    this.loadProfile();
    vpsStreamService.setRemoteProfileProvider(() => this.profile);
    autoSignalService.setVpsSignalSyncHandler((force) => this.syncSignalsFromVpsNow(force));
    autoSignalService.setVpsLiveGuardSessionProvider(() => {
      const st = this.status;
      if (!st || (!st.mtAccountNumber && !st.mtServerName)) return null;
      return {
        sessionId: '',
        accountNumber: st.mtAccountNumber || '',
        platform: st.mtPlatform === 'mt5' ? 'mt5' : 'mt4',
        brokerName: st.mtServerName || 'MetaTrader Broker',
        serverName: st.mtServerName || '',
        companyName: st.mtServerName || '',
        isInvestor: Boolean(st.mtIsInvestor),
        host: '',
        port: 443,
        connectedAt: 0,
      };
    });
    vpsStreamService.onVpsStatus((nextStatus) => {
      this.applyIncomingStatus(nextStatus, { fromWs: true });
      this.hasLoadedStatusOnce = true;
      this.isLoadingStatus = false;
      this.emit();
    });
    vpsStreamService.onConnectionChange((connected) => {
      if (connected) {
        // Hydrate from authoritative VPS state on WS connect/reconnect; never push stale browser state
        void this.refreshStatus(true);
      }
    });
    vpsStreamService.onSignalsUpdate((evt) => {
      if (this.status) {
        const nextStatus = this.reconcileStatusWithSignals(
          this.status,
          evt.signals,
          evt.activeCount,
          evt.lastScanAtMs
        );
        if (nextStatus.activeSignalCount !== this.status.activeSignalCount) {
          this.status = nextStatus;
          this.emit();
        }
      }
    });
    this.attachReactiveSync();
    if (typeof window !== 'undefined') {
      void this.refreshStatus(true);
      this.startPolling();
      window.addEventListener(USER_STATE_HYDRATED_EVENT, () => {
        this.rehydrateFromStorage();
      });
    }
  }

  private buildAuthHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'MasterFX',
    };
    if (isRunningInHostBridgeIframe()) {
      headers['X-MFX-Bridge'] = '1';
    }
    const token = getAuthMemoryToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  public getLastDbError(): string | null {
    return this.lastVpsDbError;
  }

  private async fetchVpsAccountApiWithRetry(url: string, init: RequestInit): Promise<Response> {
    const delays = [160, 380];
    let lastErr: unknown = null;
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      try {
        const res = await fetch(url, init);
        if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < delays.length) {
          await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
          continue;
        }
        return res;
      } catch (err) {
        lastErr = err;
        if (attempt < delays.length) {
          await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
          continue;
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Permintaan belum dapat diproses.');
  }

  private async persistVpsAccountToMysql(
    profile: SavedVpsProfile,
    isActive: boolean
  ): Promise<void> {
    if (typeof window === 'undefined' || !profile.host) return;
    try {
      const res = await this.fetchVpsAccountApiWithRetry('/api/vps/accounts', {
        method: 'PUT',
        headers: this.buildAuthHeaders(),
        credentials: 'include',
        cache: 'no-store',
        body: JSON.stringify({
          ...profile,
          isActive,
        }),
      });
      if (!res.ok) {
        this.lastVpsDbError = null;
        return;
      }
      this.lastVpsDbError = null;
    } catch {
      this.lastVpsDbError = null;
    }
  }

  private async setActiveVpsAccountInMysql(profileId: string | null): Promise<void> {
    if (typeof window === 'undefined') return;
    try {
      await this.fetchVpsAccountApiWithRetry('/api/vps/accounts/active', {
        method: 'POST',
        headers: this.buildAuthHeaders(),
        credentials: 'include',
        cache: 'no-store',
        body: JSON.stringify({ profileId }),
      });
      this.lastVpsDbError = null;
    } catch {
      // keep non-fatal UI state
    }
  }

  private async deleteVpsAccountFromMysql(profileId: string): Promise<void> {
    if (typeof window === 'undefined' || !profileId) return;
    try {
      await this.fetchVpsAccountApiWithRetry(`/api/vps/accounts/${encodeURIComponent(profileId)}`, {
        method: 'DELETE',
        headers: this.buildAuthHeaders(),
        credentials: 'include',
        cache: 'no-store',
      });
      this.lastVpsDbError = null;
    } catch {
      // ignore network error
    }
  }

  public syncSavedProfilesFromMysql(): Promise<void> {
    if (typeof window === 'undefined') return Promise.resolve();
    if (this.mysqlSyncInFlight) return this.mysqlSyncInFlight;
    const task = (async () => {
      try {
        const res = await this.fetchVpsAccountApiWithRetry('/api/vps/accounts', {
          method: 'GET',
          headers: this.buildAuthHeaders(),
          credentials: 'include',
          cache: 'no-store',
        });
        if (!res.ok) {
          this.lastVpsDbError = null;
          return;
        }
        const json = await res.json().catch(() => null);
        const decryptErrorCount = Number(json?.data?.decryptErrorCount || 0);
        const dbProfiles = Array.isArray(json?.data?.profiles)
          ? (json.data.profiles as SavedVpsProfile[]).filter((p) => p && p.host)
          : [];
        const dbActiveId =
          typeof json?.data?.activeProfileId === 'string' && json.data.activeProfileId.trim()
            ? json.data.activeProfileId.trim()
            : null;
        this.lastVpsDbError = null;

        // If dedicated MySQL table is empty while hydrated userState still holds VPS profiles, migrate once!
        if (dbProfiles.length === 0 && this.savedProfiles.length > 0) {
          const activeId = this.profile
            ? this.getSavedProfileId(this.profile.host, this.profile.agentPort)
            : null;
          await fetch('/api/vps/accounts/sync', {
            method: 'POST',
            headers: this.buildAuthHeaders(),
            credentials: 'include',
            cache: 'no-store',
            body: JSON.stringify({
              profiles: this.savedProfiles,
              activeProfileId: activeId,
            }),
          }).catch(() => {});
          return;
        }

        if (dbProfiles.length === 0) return;

        const prevKey = this.profile
          ? `${this.profile.host}:${this.profile.agentPort}:${this.profile.agentToken}`
          : '';

        const localById = new Map<string, SavedVpsProfile>();
        for (const localP of this.savedProfiles) {
          localById.set(localP.id, localP);
        }

        const mergedById = new Map<string, SavedVpsProfile>();
        for (const p of dbProfiles) {
          const localMatch = localById.get(p.id);
          if (!p.agentToken && localMatch?.agentToken) {
            const healed: SavedVpsProfile = { ...p, agentToken: localMatch.agentToken };
            mergedById.set(p.id, healed);
            void this.persistVpsAccountToMysql(
              healed,
              Boolean(
                this.profile &&
                  this.getSavedProfileId(this.profile.host, this.profile.agentPort) === healed.id
              )
            );
          } else {
            mergedById.set(p.id, p);
          }
        }
        for (const localP of this.savedProfiles) {
          if (!mergedById.has(localP.id)) {
            mergedById.set(localP.id, localP);
            void this.persistVpsAccountToMysql(
              localP,
              Boolean(
                this.profile &&
                  this.getSavedProfileId(this.profile.host, this.profile.agentPort) === localP.id
              )
            );
          }
        }
        this.savedProfiles = Array.from(mergedById.values()).sort(
          (a, b) => b.lastConnectedAtMs - a.lastConnectedAtMs
        );

        if (decryptErrorCount > 0 && this.savedProfiles.some((p) => !p.agentToken)) {
          this.lastVpsDbError = null;
        }

        appMemoryStore.setItemSilent(LS_VPS_SAVED_PROFILES_KEY, JSON.stringify(this.savedProfiles));

        // Restore active VPS profile only when its agentToken is readable
        if (!this.profile && dbActiveId) {
          const matched = this.savedProfiles.find((p) => p.id === dbActiveId && Boolean(p.agentToken));
          if (matched) {
            this.profile = {
              host: matched.host,
              sshPort: matched.sshPort,
              username: matched.username,
              agentPort: matched.agentPort,
              agentToken: matched.agentToken,
              label: matched.label,
              provisionedAtMs: matched.provisionedAtMs,
              lastSyncedAtMs: matched.lastSyncedAtMs,
              expiresAtMs: matched.expiresAtMs ?? null,
              billingCycleDays: matched.billingCycleDays ?? null,
              osInstalledAtMs: matched.osInstalledAtMs ?? null,
              workerFirstStartedAtMs: matched.workerFirstStartedAtMs ?? null,
              hostInfo: matched.hostInfo ?? null,
              ...(matched.shopOrderId ? { shopOrderId: matched.shopOrderId } : {}),
              ...(matched.shopOrderCode ? { shopOrderCode: matched.shopOrderCode } : {}),
              ...(matched.expiryLocked ? { expiryLocked: true } : {}),
            };
            appMemoryStore.setItemSilent(LS_VPS_PROFILE_KEY, JSON.stringify(this.profile));
          }
        } else if (this.profile) {
          // Keep authoritative expiry / shop lock metadata synchronized on the active profile
          const activeId = this.getSavedProfileId(this.profile.host, this.profile.agentPort);
          const matched = this.savedProfiles.find((p) => p.id === activeId);
          if (matched) {
            const shopLockChanged =
              Boolean(matched.expiryLocked) !== Boolean(this.profile.expiryLocked) ||
              (matched.shopOrderId || null) !== (this.profile.shopOrderId || null) ||
              (matched.expiryLocked &&
                (matched.expiresAtMs !== this.profile.expiresAtMs ||
                  matched.billingCycleDays !== this.profile.billingCycleDays));
            if (shopLockChanged) {
              this.profile = {
                ...this.profile,
                ...(matched.expiryLocked
                  ? {
                      expiresAtMs: matched.expiresAtMs ?? this.profile.expiresAtMs ?? null,
                      billingCycleDays:
                        matched.billingCycleDays ?? this.profile.billingCycleDays ?? null,
                      shopOrderId: matched.shopOrderId ?? null,
                      shopOrderCode: matched.shopOrderCode ?? null,
                      expiryLocked: true,
                    }
                  : {
                      shopOrderId: null,
                      shopOrderCode: null,
                      expiryLocked: false,
                    }),
              };
              appMemoryStore.setItemSilent(LS_VPS_PROFILE_KEY, JSON.stringify(this.profile));
            }
          }
        }

        const nextKey = this.profile
          ? `${this.profile.host}:${this.profile.agentPort}:${this.profile.agentToken}`
          : '';
        if (prevKey !== nextKey) {
          this.status = null;
          this.error = null;
          this.hasHydratedFromVps = false;
          this.syncConfirmed = false;
          this.pendingUserConfigDirty = false;
          this.lastKnownVpsConfigUpdatedAtMs = 0;
          this.lastSyncSignature = '';
          vpsStreamService.notifyRemoteProfileChanged(this.profile);
          this.emit();
          void this.refreshStatus(true);
        } else {
          this.emit();
        }
      } catch (err: any) {
        this.lastVpsDbError =
          err?.message || 'Tidak dapat terhubung ke server untuk memuat akun VPS.';
      }
    })();
    this.mysqlSyncInFlight = task;
    return task.finally(() => {
      if (this.mysqlSyncInFlight === task) {
        this.mysqlSyncInFlight = null;
      }
    });
  }

  public rehydrateFromStorage(): void {
    const prevKey = this.profile
      ? `${this.profile.host}:${this.profile.agentPort}:${this.profile.agentToken}`
      : '';
    this.profile = null;
    this.savedProfiles = [];
    this.loadSavedProfiles();
    this.loadProfile();
    const nextKey = this.profile
      ? `${this.profile.host}:${this.profile.agentPort}:${this.profile.agentToken}`
      : '';
    if (prevKey !== nextKey) {
      this.status = null;
      this.error = null;
      this.hasHydratedFromVps = false;
      this.syncConfirmed = false;
      this.pendingUserConfigDirty = false;
      this.lastKnownVpsConfigUpdatedAtMs = 0;
      this.lastSyncSignature = '';
      vpsStreamService.notifyRemoteProfileChanged(this.profile);
    }
    this.emit();
    if (typeof window !== 'undefined') {
      void this.syncSavedProfilesFromMysql();
      void this.refreshStatus(true);
    }
  }

  private reconcileStatusWithSignals(
    rawStatus: VpsWorkerStatus,
    signalsOverride?: AutoSignalItem[],
    authoritativeActiveCount?: number,
    signalsLastScanAtMs?: number | null
  ): VpsWorkerStatus {
    const indicatorConfig = autoSignalService.getIndicatorConfig();
    const hasEnabledStrategies = this.hasAnyEnabledIndicator(indicatorConfig);

    // Only recompute activeSignalCount on the client while the user has unsynced local strategy edits;
    // otherwise VPS already computes activeCount using live VPS market data & latest closed bars.
    if (
      !this.pendingUserConfigDirty &&
      (!this.hasHydratedFromVps || this.doesRemoteStrategyMatchLocal(rawStatus))
    ) {
      if (
        typeof authoritativeActiveCount === 'number' &&
        Number.isFinite(authoritativeActiveCount) &&
        authoritativeActiveCount !== rawStatus.activeSignalCount
      ) {
        const signalsNotOlderThanStatus =
          !rawStatus.lastScanAtMs ||
          (typeof signalsLastScanAtMs === 'number' &&
            Number.isFinite(signalsLastScanAtMs) &&
            signalsLastScanAtMs + 5_000 >= rawStatus.lastScanAtMs);
        if (
          authoritativeActiveCount > 0 ||
          signalsNotOlderThanStatus ||
          !hasEnabledStrategies
        ) {
          return {
            ...rawStatus,
            activeSignalCount: authoritativeActiveCount,
          };
        }
      }
      return rawStatus;
    }

    if (!hasEnabledStrategies) {
      return rawStatus.activeSignalCount === 0
        ? rawStatus
        : {
            ...rawStatus,
            activeSignalCount: 0,
          };
    }

    const wsSignalsEvt = vpsStreamService.getLastSignalsEvent();
    const signals = signalsOverride ?? (wsSignalsEvt ? wsSignalsEvt.signals : null);
    if (!signals || (signals.length === 0 && rawStatus.activeSignalCount > 0)) {
      return rawStatus;
    }

    const effectiveSignalsScanMs =
      typeof signalsLastScanAtMs === 'number' && Number.isFinite(signalsLastScanAtMs)
        ? signalsLastScanAtMs
        : wsSignalsEvt?.lastScanAtMs ?? 0;
    if (
      rawStatus.activeSignalCount > 0 &&
      rawStatus.lastScanAtMs &&
      effectiveSignalsScanMs > 0 &&
      effectiveSignalsScanMs + 5_000 < rawStatus.lastScanAtMs
    ) {
      return rawStatus;
    }

    const scope = mtAutoTradeService.getSignalScope();
    const effectiveScopeIds = collectStrategySymbolIds(indicatorConfig, {
      enabledOnly: true,
      fallbackSymbolIds: scope.symbolIds,
    });
    const nowSec = Math.floor(Date.now() / 1000);
    let activeCount = 0;

    for (const sig of signals) {
      if (sig.isClosed) continue;
      const livePrice =
        marketPriceService.getVerifiedLiveQuote(sig.symbolId)?.price ??
        marketPriceService.getVerifiedLiveQuote(sig.symbolCode)?.price ??
        null;
      if (
        isSignalTrulyActive(sig, {
          signalScope: { symbolIds: effectiveScopeIds },
          indicatorConfig,
          livePrice,
          nowSec,
        })
      ) {
        activeCount += 1;
      }
    }

    // Never downgrade remote activeSignalCount > 0 to 0 purely from cached/unverified WS signals
    // when strategies remain enabled and client lacks authoritative live VPS candle tips.
    if (activeCount === 0 && rawStatus.activeSignalCount > 0 && !signalsOverride) {
      return rawStatus;
    }

    if (activeCount === rawStatus.activeSignalCount) return rawStatus;
    return {
      ...rawStatus,
      activeSignalCount: activeCount,
    };
  }

  private normalizeRemoteStatus(raw: VpsWorkerStatus): VpsWorkerStatus {
    const mtStatus =
      raw.mtSessionStatus ??
      (raw.mtConnected ? 'connected' : 'disconnected');
    const cleanRecords = Array.isArray(raw.records)
      ? raw.records.filter(
          (r) => !(r.status === 'skipped' && String(r.note || '').startsWith('[Filter Institusi]'))
        )
      : raw.records;
    const cleanLogs = Array.isArray(raw.logs)
      ? raw.logs.filter(
          (l) =>
            !(
              String(l.message || '').includes('[Filter Institusi]') &&
              String(l.message || '').includes('ditahan')
            )
        )
      : raw.logs;
    return {
      ...raw,
      records: cleanRecords,
      logs: cleanLogs,
      vpsProcessRunning: raw.vpsProcessRunning ?? Boolean(raw.ok),
      brokerConnectionStatus: raw.brokerConnectionStatus ?? mtStatus,
      mtSessionStatus: mtStatus,
      marketFeedStatus:
        raw.marketFeedStatus ??
        (raw.engineHealth?.marketData?.status === 'running'
          ? 'live'
          : raw.engineHealth?.marketData?.status === 'degraded'
            ? 'stale'
            : 'offline'),
      lastTickAtMs: raw.lastTickAtMs ?? raw.engineHealth?.marketData?.lastActivityAtMs ?? null,
      signalScannerStatus:
        raw.signalScannerStatus ??
        (raw.engineHealth?.signalEngine?.status === 'stopped' ? 'stopped' : 'running'),
      autoTradeStatus:
        raw.autoTradeStatus ?? (raw.autoTradeEnabled ? 'enabled' : 'disabled'),
      lastSignalAtMs: raw.lastSignalAtMs ?? null,
      lastOrderAtMs: raw.lastOrderAtMs ?? null,
      lastExecutionError: raw.lastExecutionError ?? raw.lastError ?? null,
      hasPersistedConfig:
        raw.hasPersistedConfig ??
        Boolean(
          raw.mtAccountNumber ||
            raw.autoTradeEnabled ||
            (typeof raw.configUpdatedAtMs === 'number' && raw.configUpdatedAtMs > 0)
        ),
    };
  }

  private computePayloadSignature(payload: VpsSyncPayload): string {
    return JSON.stringify({
      a: payload.autoTradeConfig,
      s: payload.signalScope,
      sl: payload.slTpConfig,
      ind: payload.indicatorConfig,
      acc: payload.mtCredentials?.accountNumber,
      srv: payload.mtCredentials?.serverName,
      pw: Boolean(payload.mtCredentials?.password),
      sess: payload.mtSessionId ?? payload.mtCredentials?.sessionId ?? null,
      exp: payload.expiresAtMs ?? null,
      cyc: payload.billingCycleDays ?? null,
    });
  }

  private doesRemoteStrategyMatchLocal(remoteStatus: VpsWorkerStatus): boolean {
    const localInd = autoSignalService.getIndicatorConfig();
    const localSlTp = autoSignalService.getSlTpConfig();
    const localScope = mtAutoTradeService.getSignalScope();
    const localAutoEnabled = Boolean(mtAutoTradeService.getSnapshot().config.enabled);

    if (Boolean(remoteStatus.autoTradeEnabled) !== localAutoEnabled) {
      return false;
    }

    const remoteHash =
      remoteStatus.signalConfigHash ||
      computeUserSignalConfigHash({
        indicatorConfig: remoteStatus.indicatorConfig,
        slTpConfig: remoteStatus.slTpConfig,
        signalScope: remoteStatus.scopedSymbolIds
          ? { symbolIds: remoteStatus.scopedSymbolIds }
          : undefined,
      });
    const localScopeIds = collectStrategySymbolIds(localInd, {
      enabledOnly: true,
      fallbackSymbolIds: localScope.symbolIds,
    });
    const localHash = computeUserSignalConfigHash({
      indicatorConfig: localInd,
      slTpConfig: localSlTp,
      signalScope: { symbolIds: localScopeIds },
    });
    return remoteHash === localHash;
  }

  private hasAnyEnabledIndicator(indCfg?: AutoSignalIndicatorSettings | null): boolean {
    if (!indCfg) return false;
    return Object.values(indCfg).some((entry) => Boolean(entry && entry.enabled));
  }

  private hasCustomLocalIndicatorConfig(): boolean {
    return (
      JSON.stringify(autoSignalService.getIndicatorConfig()) !==
      JSON.stringify(DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS)
    );
  }

  private hasCustomLocalBotConfig(): boolean {
    if (this.hasCustomLocalIndicatorConfig()) return true;
    const scope = mtAutoTradeService.getSignalScope();
    if (
      Array.isArray(scope?.symbolIds) &&
      scope.symbolIds.length > 0 &&
      (scope.symbolIds.length !== 1 || scope.symbolIds[0] !== 'bq_XAUUSD')
    ) {
      return true;
    }
    const slTp = autoSignalService.getSlTpConfig();
    if (
      slTp.slEnabled !== DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.slEnabled ||
      (slTp.slPips ?? null) !== (DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.slPips ?? null) ||
      slTp.tp1Enabled !== DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.tp1Enabled ||
      (slTp.tp1Pips ?? null) !== (DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.tp1Pips ?? null) ||
      Boolean(slTp.tp2Enabled) !== Boolean(DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.tp2Enabled) ||
      (slTp.tp2Pips ?? null) !== (DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.tp2Pips ?? null) ||
      Boolean(slTp.tp3Enabled) !== Boolean(DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.tp3Enabled) ||
      (slTp.tp3Pips ?? null) !== (DEFAULT_AUTO_SIGNAL_SL_TP_CONFIG.tp3Pips ?? null)
    ) {
      return true;
    }
    return false;
  }

  public isStrategySyncedWithVps(): boolean {
    return Boolean(
      this.hasHydratedFromVps &&
        this.syncConfirmed &&
        !this.pendingUserConfigDirty &&
        this.status &&
        this.doesRemoteStrategyMatchLocal(this.status)
    );
  }

  private hydrateClientFromVpsStatus(
    remoteStatus: VpsWorkerStatus,
    options?: { allowDisableActiveIndicators?: boolean }
  ): void {
    if (typeof window === 'undefined') return;
    this.isApplyingVpsHydration = true;
    try {
      mtAutoTradeService.hydrateFromVps({
        autoTradeConfig: {
          enabled: Boolean(remoteStatus.autoTradeEnabled),
          armedAtSec: remoteStatus.armedAtSec ?? null,
        },
        signalScope:
          Array.isArray(remoteStatus.scopedSymbolIds) && remoteStatus.scopedSymbolIds.length > 0
            ? {
                symbolIds: remoteStatus.scopedSymbolIds,
              }
            : undefined,
        records: Array.isArray(remoteStatus.records) ? remoteStatus.records : undefined,
      });

      autoSignalService.hydrateFromVps({
        slTpConfig: remoteStatus.slTpConfig,
        indicatorConfig: remoteStatus.indicatorConfig,
        activeScanSymbolIds: remoteStatus.scopedSymbolIds,
        allowDisableActiveIndicators: options?.allowDisableActiveIndicators,
        remoteConfigUpdatedAtMs: remoteStatus.configUpdatedAtMs,
      });

      if (typeof remoteStatus.lastClientConfigSeq === 'number' && remoteStatus.lastClientConfigSeq > 0) {
        vpsStreamService.adoptRemoteClientConfigSeq(remoteStatus.lastClientConfigSeq);
      }

      const currentPayload = this.buildSyncPayload();
      vpsStreamService.syncCachedStrategyConfig({
        indicatorConfig: currentPayload.indicatorConfig,
        slTpConfig: currentPayload.slTpConfig,
        signalScope: currentPayload.signalScope,
        clientConfigSeq: vpsStreamService.getCurrentClientConfigSeq(),
      });
      this.lastSyncSignature = this.computePayloadSignature(currentPayload);
      this.lastAutoEnabledState = Boolean(currentPayload.autoTradeConfig.enabled);
    } finally {
      this.isApplyingVpsHydration = false;
    }
  }

  private applyIncomingStatus(
    rawStatus: VpsWorkerStatus | null,
    options?: { fromWs?: boolean }
  ): VpsWorkerStatus | null {
    if (!rawStatus) {
      this.status = null;
      return null;
    }
    const prevStatus = this.status;
    const normalized = this.normalizeRemoteStatus(rawStatus);
    if (options?.fromWs && normalized.ok) {
      this.reachableExternally = true;
      if (
        this.error &&
        /port agen vps|timeout|gagal menghubungi|terganggu|belum dapat diakses/i.test(this.error)
      ) {
        this.error = null;
      }
    }
    const baseReconciled = this.reconcileStatusWithSignals(normalized);

    const hasGeoFields = (h: VpsHostNetworkInfo | null | undefined) =>
      Boolean(h && (h.isp || h.org || h.country || h.countryCode || h.city || h.reverseDns));
    const mergedHostInfo: VpsHostNetworkInfo | null = hasGeoFields(baseReconciled.hostInfo)
      ? {
          ...(prevStatus?.hostInfo || this.profile?.hostInfo || {}),
          ...baseReconciled.hostInfo!,
        }
      : hasGeoFields(prevStatus?.hostInfo)
        ? prevStatus!.hostInfo!
        : hasGeoFields(this.profile?.hostInfo)
          ? this.profile!.hostInfo!
          : baseReconciled.hostInfo ?? prevStatus?.hostInfo ?? this.profile?.hostInfo ?? null;

    const mergedSystemTelemetry =
      baseReconciled.systemTelemetry ?? prevStatus?.systemTelemetry ?? null;
    const mergedLatencyMs =
      baseReconciled.latencyMs ??
      prevStatus?.latencyMs ??
      mergedHostInfo?.latencyMs ??
      null;
    const mergedWorkerFirstStarted =
      baseReconciled.workerFirstStartedAtMs ??
      mergedSystemTelemetry?.workerFirstStartedAtMs ??
      prevStatus?.workerFirstStartedAtMs ??
      this.profile?.workerFirstStartedAtMs ??
      null;

    const localSeq = vpsStreamService.getCurrentClientConfigSeq();
    const incomingSeq = Number(baseReconciled.lastClientConfigSeq || 0);
    const wsConfirmedPendingMutation = Boolean(
      this.hasHydratedFromVps &&
        this.pendingUserConfigDirty &&
        !this.isProvisioning &&
        baseReconciled.hasPersistedConfig &&
        localSeq > 0 &&
        incomingSeq >= localSeq &&
        this.doesRemoteStrategyMatchLocal(baseReconciled)
    );
    const preserveLocalAutoState = Boolean(
      !wsConfirmedPendingMutation &&
        (this.pendingUserConfigDirty ||
          this.isSyncing ||
          this.localMutationSeq > this.confirmedMutationSeq ||
          (localSeq > 0 && incomingSeq < localSeq) ||
          (this.lastLocalMutationAtMs > 0 && Date.now() - this.lastLocalMutationAtMs < 15_000))
    );
    const localAutoEnabled = Boolean(mtAutoTradeService.getSnapshot().config.enabled);

    const reconciled: VpsWorkerStatus = {
      ...baseReconciled,
      ...(preserveLocalAutoState
        ? {
            autoTradeEnabled: localAutoEnabled,
            autoTradeStatus: localAutoEnabled ? 'enabled' : 'disabled',
            ...(localAutoEnabled ? {} : { armedAtSec: null }),
          }
        : {}),
      ...(mergedHostInfo ? { hostInfo: mergedHostInfo } : {}),
      ...(mergedLatencyMs !== null ? { latencyMs: mergedLatencyMs } : {}),
      ...(mergedSystemTelemetry ? { systemTelemetry: mergedSystemTelemetry } : {}),
      ...(mergedWorkerFirstStarted ? { workerFirstStartedAtMs: mergedWorkerFirstStarted } : {}),
    };

    this.status = reconciled;

    if (typeof window !== 'undefined' && this.profile) {
      const nextOsInstalled =
        reconciled.systemTelemetry?.osInstalledAtMs ?? this.profile.osInstalledAtMs ?? null;
      const nextWorkerFirstStarted =
        reconciled.workerFirstStartedAtMs ??
        reconciled.systemTelemetry?.workerFirstStartedAtMs ??
        this.profile.workerFirstStartedAtMs ??
        null;
      const nextHostInfo =
        reconciled.hostInfo &&
        (reconciled.hostInfo.isp ||
          reconciled.hostInfo.org ||
          reconciled.hostInfo.country ||
          reconciled.hostInfo.ip)
          ? { ...(this.profile.hostInfo || {}), ...reconciled.hostInfo }
          : this.profile.hostInfo ?? null;
      const nextBillingCycleDays =
        this.profile.billingCycleDays ??
        (typeof reconciled.billingCycleDays === 'number' && reconciled.billingCycleDays > 0
          ? reconciled.billingCycleDays
          : null);

      const changedMeta =
        nextOsInstalled !== (this.profile.osInstalledAtMs ?? null) ||
        nextWorkerFirstStarted !== (this.profile.workerFirstStartedAtMs ?? null) ||
        nextBillingCycleDays !== (this.profile.billingCycleDays ?? null) ||
        JSON.stringify(nextHostInfo || null) !== JSON.stringify(this.profile.hostInfo || null);

      if (changedMeta) {
        this.profile = {
          ...this.profile,
          osInstalledAtMs: nextOsInstalled,
          workerFirstStartedAtMs: nextWorkerFirstStarted,
          hostInfo: nextHostInfo,
          billingCycleDays: nextBillingCycleDays,
        };
        this.saveProfile();
        this.upsertSavedProfile(this.profile, {
          mtAccountNumber: reconciled.mtAccountNumber,
          reachableExternally: this.reachableExternally,
        });
      }
    }

    if (typeof window !== 'undefined') {
      const remoteUpdatedAt = Number(baseReconciled.configUpdatedAtMs || 0);
      const remoteHasConfig = Boolean(baseReconciled.hasPersistedConfig);
      const curLocalSeq = vpsStreamService.getCurrentClientConfigSeq();
      const remoteSeq = Number(baseReconciled.lastClientConfigSeq || 0);
      const remoteIsBehindLocalSeq = curLocalSeq > 0 && remoteSeq < curLocalSeq;
      const remoteIsStrictlyNewerSeq = remoteSeq > 0 && remoteSeq > curLocalSeq;
      const withinMutationGrace =
        this.lastLocalMutationAtMs > 0 && Date.now() - this.lastLocalMutationAtMs < 15_000;
      const localIndicatorEditAt = autoSignalService.getLastLocalIndicatorEditAtMs();
      const hasPendingOrRecentLocalEdit =
        this.pendingUserConfigDirty ||
        this.localMutationSeq > this.confirmedMutationSeq ||
        Date.now() - autoSignalService.getLastLocalConfigEditAtMs() < 60_000;
      const localHasEnabled = this.hasAnyEnabledIndicator(autoSignalService.getIndicatorConfig());
      const remoteHasEnabled = this.hasAnyEnabledIndicator(baseReconciled.indicatorConfig);

      if (!this.hasHydratedFromVps) {
        const shouldPreserveLocal =
          hasPendingOrRecentLocalEdit ||
          remoteIsBehindLocalSeq ||
          (localHasEnabled && !remoteHasEnabled && !remoteIsStrictlyNewerSeq) ||
          (localHasEnabled &&
            !this.doesRemoteStrategyMatchLocal(baseReconciled) &&
            localIndicatorEditAt > remoteUpdatedAt) ||
          (!remoteHasEnabled && this.hasCustomLocalBotConfig() && !remoteHasConfig);

        if (shouldPreserveLocal) {
          // User already configured local strategy (or remote is stale/behind): preserve local edits and push to VPS
          if (Array.isArray(reconciled.records) && reconciled.records.length > 0) {
            this.isApplyingVpsHydration = true;
            try {
              mtAutoTradeService.hydrateFromVps({ records: reconciled.records });
            } finally {
              this.isApplyingVpsHydration = false;
            }
          }
          if (
            vpsStreamService.getCurrentClientConfigSeq() === 0 ||
            (localHasEnabled && !remoteHasEnabled && remoteSeq >= vpsStreamService.getCurrentClientConfigSeq())
          ) {
            vpsStreamService.bumpClientConfigSeq();
          }
          const localPayload = this.buildSyncPayload();
          vpsStreamService.syncCachedStrategyConfig({
            indicatorConfig: localPayload.indicatorConfig,
            slTpConfig: localPayload.slTpConfig,
            signalScope: localPayload.signalScope,
            clientConfigSeq: vpsStreamService.getCurrentClientConfigSeq(),
          });
          this.lastSyncSignature = this.computePayloadSignature(localPayload);
          this.lastAutoEnabledState = Boolean(localPayload.autoTradeConfig.enabled);
          this.pendingUserConfigDirty = true;
          this.syncConfirmed = false;
          this.scheduleSyncToVps(80);
        } else if (remoteHasConfig) {
          this.hydrateClientFromVpsStatus(baseReconciled, {
            allowDisableActiveIndicators: remoteIsStrictlyNewerSeq,
          });
          const activeSid = journalService.getSession()?.sessionId;
          if (!baseReconciled.mtConnected && (activeSid || journalService.getSavedCredentials()?.password)) {
            this.pendingUserConfigDirty = true;
            this.syncConfirmed = false;
            this.scheduleSyncToVps(80);
          } else {
            this.syncConfirmed = true;
            this.pendingUserConfigDirty = false;
          }
        } else {
          // Brand new VPS without persisted config yet: preserve any local custom indicators, pair scope, MT creds, session, or AutoTrade
          const localPayload = this.buildSyncPayload();
          vpsStreamService.syncCachedStrategyConfig({
            indicatorConfig: localPayload.indicatorConfig,
            slTpConfig: localPayload.slTpConfig,
            signalScope: localPayload.signalScope,
            clientConfigSeq: vpsStreamService.getCurrentClientConfigSeq(),
          });
          this.lastSyncSignature = this.computePayloadSignature(localPayload);
          this.lastAutoEnabledState = Boolean(localPayload.autoTradeConfig.enabled);
          if (
            localPayload.mtCredentials?.password ||
            localPayload.mtSessionId ||
            localPayload.autoTradeConfig.enabled ||
            this.hasCustomLocalBotConfig()
          ) {
            if (vpsStreamService.getCurrentClientConfigSeq() === 0) {
              vpsStreamService.bumpClientConfigSeq();
            }
            this.pendingUserConfigDirty = true;
            this.scheduleSyncToVps(100);
          } else {
            this.syncConfirmed = true;
          }
        }
        this.hasHydratedFromVps = true;
        this.lastKnownVpsConfigUpdatedAtMs = remoteUpdatedAt;
        vpsStreamService.setConfigPushReady(true);
      } else if (wsConfirmedPendingMutation) {
        // VPS confirmed our pending local mutation via WebSocket or status response
        this.pendingUserConfigDirty = false;
        this.confirmedMutationSeq = Math.max(this.confirmedMutationSeq, this.localMutationSeq);
        this.syncConfirmed = true;
        this.lastSyncedAtMs = Date.now();
        this.lastKnownVpsConfigUpdatedAtMs = Math.max(
          this.lastKnownVpsConfigUpdatedAtMs,
          remoteUpdatedAt
        );
        this.reachableExternally = true;
        this.error = null;
        vpsStreamService.clearPendingSyncPush();
        if (Array.isArray(reconciled.records) && reconciled.records.length > 0) {
          this.isApplyingVpsHydration = true;
          try {
            mtAutoTradeService.hydrateFromVps({ records: reconciled.records });
          } finally {
            this.isApplyingVpsHydration = false;
          }
        }
      } else if (
        !this.isSyncing &&
        !this.isProvisioning &&
        !this.pendingUserConfigDirty &&
        this.localMutationSeq === this.confirmedMutationSeq &&
        !remoteIsBehindLocalSeq &&
        remoteHasConfig &&
        remoteUpdatedAt > this.lastKnownVpsConfigUpdatedAtMs
      ) {
        if (withinMutationGrace) {
          if (!this.doesRemoteStrategyMatchLocal(baseReconciled)) {
            this.pendingUserConfigDirty = true;
            this.syncConfirmed = false;
            this.scheduleSyncToVps(100);
          }
        } else {
          if (!this.doesRemoteStrategyMatchLocal(baseReconciled)) {
            if (localHasEnabled && !remoteHasEnabled && !remoteIsStrictlyNewerSeq) {
              // Never wipe active local indicators back to OFF when server seq did not strictly advance
              this.isApplyingVpsHydration = true;
              try {
                mtAutoTradeService.hydrateFromVps({
                  autoTradeConfig: {
                    enabled: Boolean(baseReconciled.autoTradeEnabled),
                    armedAtSec: baseReconciled.armedAtSec ?? null,
                  },
                  records: Array.isArray(reconciled.records) ? reconciled.records : undefined,
                });
              } finally {
                this.isApplyingVpsHydration = false;
              }
              vpsStreamService.bumpClientConfigSeq();
              const recoveredPayload = this.buildSyncPayload();
              vpsStreamService.syncCachedStrategyConfig({
                indicatorConfig: recoveredPayload.indicatorConfig,
                slTpConfig: recoveredPayload.slTpConfig,
                signalScope: recoveredPayload.signalScope,
                clientConfigSeq: vpsStreamService.getCurrentClientConfigSeq(),
              });
              this.lastSyncSignature = this.computePayloadSignature(recoveredPayload);
              this.pendingUserConfigDirty = true;
              this.syncConfirmed = false;
              this.scheduleSyncToVps(100);
            } else {
              this.hydrateClientFromVpsStatus(baseReconciled, {
                allowDisableActiveIndicators: remoteIsStrictlyNewerSeq,
              });
            }
          } else if (Array.isArray(reconciled.records) && reconciled.records.length > 0) {
            this.isApplyingVpsHydration = true;
            try {
              mtAutoTradeService.hydrateFromVps({ records: reconciled.records });
            } finally {
              this.isApplyingVpsHydration = false;
            }
          }
          this.lastKnownVpsConfigUpdatedAtMs = remoteUpdatedAt;
          if (!this.pendingUserConfigDirty) {
            this.syncConfirmed = true;
          }
        }
      } else if (!this.isSyncing && !this.pendingUserConfigDirty && remoteHasConfig) {
        // Still merge latest broker trade records from VPS into local view cache
        if (Array.isArray(reconciled.records) && reconciled.records.length > 0) {
          this.isApplyingVpsHydration = true;
          try {
            mtAutoTradeService.hydrateFromVps({ records: reconciled.records });
          } finally {
            this.isApplyingVpsHydration = false;
          }
        }
        if (
          !remoteIsBehindLocalSeq &&
          !withinMutationGrace &&
          remoteUpdatedAt > this.lastKnownVpsConfigUpdatedAtMs
        ) {
          this.lastKnownVpsConfigUpdatedAtMs = remoteUpdatedAt;
        }

        // Recover automatically from silent split-brain when local has active strategies/edits that VPS missed
        const splitBrainMismatch =
          !this.isProvisioning &&
          !this.doesRemoteStrategyMatchLocal(baseReconciled) &&
          (this.localMutationSeq > this.confirmedMutationSeq ||
            remoteIsBehindLocalSeq ||
            (localHasEnabled && !remoteHasEnabled && !remoteIsStrictlyNewerSeq));
        if (splitBrainMismatch) {
          const targetBaseSeq = Math.max(curLocalSeq, remoteSeq);
          if (targetBaseSeq > curLocalSeq) {
            vpsStreamService.adoptRemoteClientConfigSeq(targetBaseSeq);
          }
          vpsStreamService.bumpClientConfigSeq();
          this.pendingUserConfigDirty = true;
          this.syncConfirmed = false;
          this.scheduleSyncToVps(150);
        }
      }
    }

    const needsHttpSignalsSync =
      typeof window !== 'undefined' &&
      this.reachableExternally &&
      reconciled.ok &&
      (!vpsStreamService.isConnected() ||
        !vpsStreamService.hasSignalsSnapshot() ||
        (reconciled.activeSignalCount > 0 && !autoSignalService.getHasReceivedVpsPostScanUpdate()) ||
        (typeof reconciled.lastScanAtMs === 'number' &&
          reconciled.lastScanAtMs > autoSignalService.getLastVpsScanAtMs() + 1000 &&
          (!vpsStreamService.isConnected() ||
            Date.now() - autoSignalService.getLastVpsSignalsAppliedAtMs() > 15_000)) ||
        (typeof reconciled.lastSignalAtMs === 'number' &&
          reconciled.lastSignalAtMs > autoSignalService.getLastVpsSignalsAppliedAtMs() + 1000 &&
          Date.now() - autoSignalService.getLastVpsSignalsAppliedAtMs() > 12_000));
    if (needsHttpSignalsSync) {
      void this.reconcileViaHttpSignalsIfNeeded(false);
    }
    return reconciled;
  }

  public async syncSignalsFromVpsNow(force = true): Promise<void> {
    if (typeof window === 'undefined') return;
    if (vpsStreamService.isConnected()) {
      vpsStreamService.requestSignals();
    }
    await this.reconcileViaHttpSignalsIfNeeded(force);
  }

  private async reconcileViaHttpSignalsIfNeeded(force = false): Promise<void> {
    if (typeof window === 'undefined') return;
    if (this.inflightFallbackSignalsPromise) {
      return this.inflightFallbackSignalsPromise;
    }
    const minIntervalMs = force ? 1500 : 6000;
    if (Date.now() - this.lastFallbackSignalsFetchAtMs < minIntervalMs) return;

    this.fallbackSignalsFetchInFlight = true;
    this.lastFallbackSignalsFetchAtMs = Date.now();
    const fetchStartedAtMs = Date.now();

    const run = (async () => {
      try {
        const uid = getOrCreateVpsUserId();
        let signals: AutoSignalItem[] | null = null;
        let remoteActiveCount: number | undefined;
        let remoteLastScanAtMs: number | null = null;
        if (!this.profile) {
          const res = await fetch(
            `/api/vps/cloud/signals?userId=${encodeURIComponent(uid)}`,
            { method: 'GET' }
          );
          const data = await res.json().catch(() => ({}));
          if (res.ok && data?.success && Array.isArray(data.signals)) {
            signals = data.signals as AutoSignalItem[];
            if (typeof data.activeCount === 'number' && Number.isFinite(data.activeCount)) {
              remoteActiveCount = data.activeCount;
            }
            if (typeof data.lastScanAtMs === 'number' && Number.isFinite(data.lastScanAtMs)) {
              remoteLastScanAtMs = data.lastScanAtMs;
            }
          }
        } else {
          const res = await fetch('/api/vps/signals', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              host: this.profile.host,
              agentPort: this.profile.agentPort,
              agentToken: this.profile.agentToken,
              userId: uid,
            }),
          });
          const data = await res.json().catch(() => ({}));
          const remotePayload = data?.status;
          if (res.ok && data?.success && Array.isArray(remotePayload?.signals)) {
            signals = remotePayload.signals as AutoSignalItem[];
            if (
              typeof remotePayload.activeCount === 'number' &&
              Number.isFinite(remotePayload.activeCount)
            ) {
              remoteActiveCount = remotePayload.activeCount;
            }
            if (
              typeof remotePayload.lastScanAtMs === 'number' &&
              Number.isFinite(remotePayload.lastScanAtMs)
            ) {
              remoteLastScanAtMs = remotePayload.lastScanAtMs;
            }
          }
        }

        if (signals) {
          this.lastHttpSignalsAppliedAtMs = Date.now();
          const newerWsArrivedDuringFetch =
            vpsStreamService.isConnected() &&
            autoSignalService.getLastVpsSignalsAppliedAtMs() >= fetchStartedAtMs;
          const resolvedLastScanAtMs = remoteLastScanAtMs ?? this.status?.lastScanAtMs ?? Date.now();

          if (!newerWsArrivedDuringFetch || force) {
            autoSignalService.applyVpsSignals(signals, resolvedLastScanAtMs, true);
          }

          if (this.status) {
            const nextStatus = this.reconcileStatusWithSignals(
              this.status,
              signals,
              remoteActiveCount,
              resolvedLastScanAtMs
            );
            this.status = nextStatus;
          }
          this.emit();
        }
      } catch {
        // ignore fallback errors
      } finally {
        this.fallbackSignalsFetchInFlight = false;
        this.inflightFallbackSignalsPromise = null;
      }
    })();

    this.inflightFallbackSignalsPromise = run;
    return run;
  }

  private getSavedProfileId(host: string, agentPort: number): string {
    return `${String(host || '').trim().toLowerCase()}:${Number(agentPort) || 3847}`;
  }

  private loadSavedProfiles() {
    if (typeof window === 'undefined') return;
    try {
      const raw = appMemoryStore.getItem(LS_VPS_SAVED_PROFILES_KEY);
      if (!raw) {
        this.savedProfiles = [];
        return;
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        this.savedProfiles = [];
        return;
      }
      this.savedProfiles = parsed
        .filter((item) => item && item.host)
        .map((item) => {
          const host = String(item.host).trim();
          const agentPort = Number(item.agentPort) || 3847;
          const username = String(item.username || 'root').trim() || 'root';
          return {
            id: String(item.id || this.getSavedProfileId(host, agentPort)),
            host,
            sshPort: Number(item.sshPort) || 22,
            username,
            agentPort,
            agentToken: String(item.agentToken).trim(),
            label: String(item.label || `${username}@${host}`),
            provisionedAtMs: Number(item.provisionedAtMs) || Date.now(),
            lastSyncedAtMs: item.lastSyncedAtMs ? Number(item.lastSyncedAtMs) : undefined,
            expiresAtMs:
              typeof item.expiresAtMs === 'number' &&
              Number.isFinite(item.expiresAtMs) &&
              item.expiresAtMs > 0
                ? Math.round(item.expiresAtMs)
                : null,
            billingCycleDays:
              typeof item.billingCycleDays === 'number' &&
              Number.isFinite(item.billingCycleDays) &&
              item.billingCycleDays >= 1
                ? Math.min(3650, Math.round(item.billingCycleDays))
                : null,
            osInstalledAtMs:
              typeof item.osInstalledAtMs === 'number' &&
              Number.isFinite(item.osInstalledAtMs) &&
              item.osInstalledAtMs > 0
                ? Math.round(item.osInstalledAtMs)
                : null,
            workerFirstStartedAtMs:
              typeof item.workerFirstStartedAtMs === 'number' &&
              Number.isFinite(item.workerFirstStartedAtMs) &&
              item.workerFirstStartedAtMs > 0
                ? Math.round(item.workerFirstStartedAtMs)
                : null,
            hostInfo:
              item.hostInfo && typeof item.hostInfo === 'object' ? item.hostInfo : null,
            lastConnectedAtMs: Number(item.lastConnectedAtMs) || Number(item.provisionedAtMs) || Date.now(),
            lastMtAccountNumber: item.lastMtAccountNumber ? String(item.lastMtAccountNumber) : undefined,
            reachableExternally:
              typeof item.reachableExternally === 'boolean' ? item.reachableExternally : undefined,
          };
        })
        .sort((a, b) => b.lastConnectedAtMs - a.lastConnectedAtMs);
    } catch {
      this.savedProfiles = [];
    }
  }

  private persistSavedProfiles() {
    if (typeof window === 'undefined') return;
    try {
      appMemoryStore.setItem(LS_VPS_SAVED_PROFILES_KEY, JSON.stringify(this.savedProfiles));
    } catch {
      // ignore
    }
  }

  private upsertSavedProfile(
    profile: VpsConnectionProfile,
    extra?: { mtAccountNumber?: string; touchConnectedAt?: boolean; reachableExternally?: boolean }
  ) {
    if (typeof window === 'undefined' || !profile.host || !profile.agentToken) return;
    const id = this.getSavedProfileId(profile.host, profile.agentPort);
    const nextList = [...this.savedProfiles];
    const idx = nextList.findIndex(
      (item) =>
        item.id === id ||
        (item.host.toLowerCase() === profile.host.trim().toLowerCase() &&
          item.agentPort === (Number(profile.agentPort) || 3847))
    );
    const prev = idx >= 0 ? nextList[idx] : undefined;
    const merged: SavedVpsProfile = {
      ...prev,
      ...profile,
      id,
      lastConnectedAtMs: extra?.touchConnectedAt
        ? Date.now()
        : prev?.lastConnectedAtMs || Date.now(),
      lastMtAccountNumber: extra?.mtAccountNumber || prev?.lastMtAccountNumber,
      reachableExternally:
        typeof extra?.reachableExternally === 'boolean'
          ? extra.reachableExternally
          : prev?.reachableExternally,
    };
    if (idx >= 0) {
      nextList.splice(idx, 1);
    }
    nextList.unshift(merged);
    this.savedProfiles = nextList.sort((a, b) => b.lastConnectedAtMs - a.lastConnectedAtMs);
    this.persistSavedProfiles();
    const isActive = Boolean(
      this.profile &&
        this.getSavedProfileId(this.profile.host, this.profile.agentPort) === merged.id
    );
    void this.persistVpsAccountToMysql(merged, isActive);
    flushCriticalUserState();
  }

  public removeSavedProfile(id: string): void {
    this.savedProfiles = this.savedProfiles.filter((item) => item.id !== id);
    this.persistSavedProfiles();
    void this.deleteVpsAccountFromMysql(id);
    flushCriticalUserState();
    this.emit();
  }

  private loadProfile() {
    if (typeof window === 'undefined') return;
    try {
      const raw = appMemoryStore.getItem(LS_VPS_PROFILE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<VpsConnectionProfile>;
      if (parsed && parsed.host && parsed.agentToken) {
        this.profile = {
          host: String(parsed.host),
          sshPort: Number(parsed.sshPort) || 22,
          username: String(parsed.username || 'root'),
          agentPort: Number(parsed.agentPort) || 3847,
          agentToken: String(parsed.agentToken),
          label: String(parsed.label || `${parsed.username || 'root'}@${parsed.host}`),
          provisionedAtMs: Number(parsed.provisionedAtMs) || Date.now(),
          lastSyncedAtMs: parsed.lastSyncedAtMs ? Number(parsed.lastSyncedAtMs) : undefined,
          expiresAtMs:
            typeof parsed.expiresAtMs === 'number' &&
            Number.isFinite(parsed.expiresAtMs) &&
            parsed.expiresAtMs > 0
              ? Math.round(parsed.expiresAtMs)
              : null,
          billingCycleDays:
            typeof parsed.billingCycleDays === 'number' &&
            Number.isFinite(parsed.billingCycleDays) &&
            parsed.billingCycleDays >= 1
              ? Math.min(3650, Math.round(parsed.billingCycleDays))
              : null,
          osInstalledAtMs:
            typeof parsed.osInstalledAtMs === 'number' &&
            Number.isFinite(parsed.osInstalledAtMs) &&
            parsed.osInstalledAtMs > 0
              ? Math.round(parsed.osInstalledAtMs)
              : null,
          workerFirstStartedAtMs:
            typeof parsed.workerFirstStartedAtMs === 'number' &&
            Number.isFinite(parsed.workerFirstStartedAtMs) &&
            parsed.workerFirstStartedAtMs > 0
              ? Math.round(parsed.workerFirstStartedAtMs)
              : null,
          hostInfo:
            parsed.hostInfo && typeof parsed.hostInfo === 'object' ? parsed.hostInfo : null,
        };
        const alreadySaved = this.savedProfiles.some(
          (item) => item.id === this.getSavedProfileId(this.profile!.host, this.profile!.agentPort)
        );
        if (!alreadySaved) {
          this.upsertSavedProfile(this.profile, { touchConnectedAt: true });
        }
      }
    } catch {
      this.profile = null;
    }
  }

  private saveProfile() {
    if (typeof window === 'undefined') return;
    try {
      if (this.profile) {
        appMemoryStore.setItem(LS_VPS_PROFILE_KEY, JSON.stringify(this.profile));
      } else {
        appMemoryStore.removeItem(LS_VPS_PROFILE_KEY);
      }
    } catch {
      // ignore
    }
  }

  public getSnapshot(): VpsServiceSnapshot {
    return {
      profile: this.profile ? { ...this.profile } : null,
      savedProfiles: this.savedProfiles.map((item) => ({ ...item })),
      status: this.status ? { ...this.status } : null,
      isProvisioning: this.isProvisioning,
      isSyncing: this.isSyncing,
      isLoadingStatus: this.isLoadingStatus,
      reachableExternally: this.reachableExternally,
      hasHydratedFromVps: this.hasHydratedFromVps,
      syncConfirmed: this.syncConfirmed,
      lastSyncedAtMs: this.lastSyncedAtMs,
      error: this.error,
    };
  }

  public clearError(): void {
    if (this.error === null) return;
    this.error = null;
    this.emit();
  }

  public isVpsActivelyHandlingAutoTrade(): boolean {
    if (!mtAutoTradeService.getSnapshot().config.enabled) {
      return false;
    }
    const vpsHealthy = Boolean(
      (this.reachableExternally || vpsStreamService.isConnected()) &&
        this.status?.ok &&
        this.status?.mtConnected
    );
    if (!vpsHealthy) {
      return false;
    }
    if (this.isProvisioning || this.isSyncing || this.pendingUserConfigDirty) {
      return true;
    }
    if (this.status?.autoTradeEnabled) {
      const localHasEnabled = this.hasAnyEnabledIndicator(autoSignalService.getIndicatorConfig());
      const remoteHasEnabled = this.hasAnyEnabledIndicator(this.status?.indicatorConfig);
      // If local has enabled strategies but remote worker is stuck with 0 enabled strategies after sync,
      // allow browser fallback until the VPS sync/worker state matches.
      if (localHasEnabled && !remoteHasEnabled && this.hasHydratedFromVps) {
        return false;
      }
      return true;
    }
    const hasSavedMtCreds = Boolean(journalService.getSavedCredentials()?.password);
    if (
      vpsStreamService.isConnected() &&
      mtAutoTradeService.getSnapshot().config.enabled &&
      hasSavedMtCreds
    ) {
      return true;
    }
    return false;
  }

  public isHttpSignalsAuthorityLive(): boolean {
    return Boolean(
      this.reachableExternally &&
        this.status?.ok &&
        this.status.signalScannerStatus !== 'stopped' &&
        this.lastHttpSignalsAppliedAtMs > 0 &&
        Date.now() - this.lastHttpSignalsAppliedAtMs < 45_000
    );
  }

  private emit() {
    const wsLive = vpsStreamService.isConnected();
    const httpLive = this.isHttpSignalsAuthorityLive();
    const vpsSignalsLive = wsLive || httpLive;
    autoSignalService.setVpsAuthorityActive(vpsSignalsLive);
    autoSignalService.setVpsBrokerAuthorityActive(
      Boolean(this.status?.mtConnected && vpsSignalsLive)
    );
    autoSignalService.setVpsStrategySynced(this.isStrategySyncedWithVps());
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // ignore
      }
    }
  }

  private emitNotice(message: string, tone: 'profit' | 'loss' | 'neutral') {
    for (const listener of this.noticeListeners) {
      try {
        listener(message, tone);
      } catch {
        // ignore
      }
    }
  }

  public subscribe(listener: VpsListener): () => void {
    this.listeners.add(listener);
    try {
      listener(this.getSnapshot());
    } catch {
      // ignore
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onNotification(listener: VpsNoticeListener): () => void {
    this.noticeListeners.add(listener);
    return () => {
      this.noticeListeners.delete(listener);
    };
  }

  private buildSyncPayload(): VpsSyncPayload {
    const mtSnap = mtAutoTradeService.getSnapshot();
    const scope = mtAutoTradeService.getSignalScope();
    const signalSnap = autoSignalService.getSnapshot();
    const effectiveSymbolIds = collectStrategySymbolIds(signalSnap.indicatorConfig, {
      enabledOnly: true,
      fallbackSymbolIds: scope.symbolIds,
    });
    const savedCreds = journalService.getSavedCredentials();
    const session = journalService.getSession();

    let mtCredentials: VpsMtCredentialsPayload | null = null;
    if (savedCreds && savedCreds.user) {
      mtCredentials = {
        platform: savedCreds.platform,
        accountNumber: String(savedCreds.user),
        password: savedCreds.password,
        brokerName: savedCreds.brokerName,
        serverName: savedCreds.serverName,
        host: savedCreds.host,
        port: savedCreds.port,
        ...(session?.sessionId ? { sessionId: session.sessionId } : {}),
      };
    } else if (session && session.accountNumber) {
      mtCredentials = {
        platform: session.platform,
        accountNumber: session.accountNumber,
        brokerName: session.brokerName,
        serverName: session.serverName,
        host: session.host,
        port: session.port,
        sessionId: session.sessionId,
      };
    }

    return {
      userId: getOrCreateVpsUserId(),
      autoTradeConfig: mtSnap.config,
      signalScope: { symbolIds: effectiveSymbolIds },
      slTpConfig: signalSnap.slTpConfig,
      indicatorConfig: signalSnap.indicatorConfig,
      mtCredentials,
      ...(session?.sessionId ? { mtSessionId: session.sessionId } : {}),
      expiresAtMs: this.profile?.expiresAtMs ?? null,
      billingCycleDays: this.profile?.billingCycleDays ?? null,
      clientUpdatedAtMs: Date.now(),
      clientConfigSeq: vpsStreamService.getCurrentClientConfigSeq(),
    };
  }

  private attachReactiveSync() {
    mtAutoTradeService.setExternalAutoExecutorGuard(() =>
      this.isVpsActivelyHandlingAutoTrade()
    );

    const initialPayload = this.buildSyncPayload();
    this.lastSyncSignature = this.computePayloadSignature(initialPayload);
    this.lastAutoEnabledState = Boolean(initialPayload.autoTradeConfig.enabled);

    let attaching = true;
    const scheduleIfChanged = (immediateStrategyEdit = false) => {
      if (attaching || this.isApplyingVpsHydration) {
        return;
      }
      const payload = this.buildSyncPayload();
      const prevSig = this.lastSyncSignature;
      const sig = this.computePayloadSignature(payload);
      if (sig === prevSig && !immediateStrategyEdit) return;
      if (sig === prevSig && immediateStrategyEdit && this.pendingUserConfigDirty) return;

      const enabledChanged =
        this.lastAutoEnabledState !== null &&
        this.lastAutoEnabledState !== Boolean(payload.autoTradeConfig.enabled);
      this.lastAutoEnabledState = Boolean(payload.autoTradeConfig.enabled);
      this.lastSyncSignature = sig;
      this.localMutationSeq += 1;
      this.lastLocalMutationAtMs = Date.now();
      const nextSeq = vpsStreamService.bumpClientConfigSeq();
      const updatedPayload: VpsSyncPayload = {
        ...payload,
        clientConfigSeq: nextSeq,
      };
      vpsStreamService.syncCachedStrategyConfig({
        indicatorConfig: updatedPayload.indicatorConfig,
        slTpConfig: updatedPayload.slTpConfig,
        signalScope: updatedPayload.signalScope,
        clientConfigSeq: nextSeq,
      });
      if (enabledChanged) {
        this.error = null;
        if (this.status) {
          this.status = {
            ...this.status,
            autoTradeEnabled: Boolean(updatedPayload.autoTradeConfig.enabled),
            autoTradeStatus: updatedPayload.autoTradeConfig.enabled ? 'enabled' : 'disabled',
            armedAtSec: updatedPayload.autoTradeConfig.armedAtSec ?? null,
          };
        }
      }
      this.pendingUserConfigDirty = true;
      this.syncConfirmed = false;
      this.emit();
      if (enabledChanged) {
        vpsStreamService.pushFullConfigSync(updatedPayload);
        this.scheduleSyncToVps(0);
      } else if (immediateStrategyEdit || this.hasHydratedFromVps) {
        vpsStreamService.pushFullConfigSync(updatedPayload);
        this.scheduleSyncToVps(immediateStrategyEdit ? 150 : 250);
      }
    };

    const reconcileLocalCount = () => {
      if (this.status && vpsStreamService.hasSignalsSnapshot()) {
        const evt = vpsStreamService.getLastSignalsEvent();
        const nextStatus = this.reconcileStatusWithSignals(
          this.status,
          evt?.signals,
          evt?.activeCount,
          evt?.lastScanAtMs
        );
        if (nextStatus.activeSignalCount !== this.status.activeSignalCount) {
          this.status = nextStatus;
          this.emit();
        }
      }
    };

    mtAutoTradeService.subscribe(() => {
      reconcileLocalCount();
      scheduleIfChanged(false);
    });
    autoSignalService.subscribeConfigChange(() => {
      reconcileLocalCount();
      scheduleIfChanged(true);
    });
    autoSignalService.subscribe(() => {
      reconcileLocalCount();
      scheduleIfChanged(false);
    });
    journalService.subscribeState(() => {
      scheduleIfChanged(false);
    });
    attaching = false;
  }

  private async pauseAutoTradeOnServer(): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    try {
      const uid = getOrCreateVpsUserId();
      const seq = vpsStreamService.getCurrentClientConfigSeq();
      if (!this.profile) {
        const res = await fetchWithTimeout(
          '/api/vps/cloud/pause',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ userId: uid, ...(seq > 0 ? { clientConfigSeq: seq } : {}) }),
          },
          10_000
        );
        return res.ok;
      }
      const res = await fetchWithTimeout(
        '/api/vps/pause',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            host: this.profile.host,
            agentPort: this.profile.agentPort,
            agentToken: this.profile.agentToken,
            userId: uid,
            disconnect: false,
            ...(seq > 0 ? { clientConfigSeq: seq } : {}),
          }),
        },
        10_000
      );
      return res.ok;
    } catch {
      return false;
    }
  }

  public scheduleSyncToVps(delayMs = 650) {
    if (typeof window === 'undefined') return;
    if (this.syncTimer !== null) {
      clearTimeout(this.syncTimer);
    }
    this.syncTimer = window.setTimeout(() => {
      this.syncTimer = null;
      void this.syncToVps();
    }, delayMs);
  }

  public flushPendingSync(): Promise<boolean> | null {
    if (this.syncTimer !== null && typeof window !== 'undefined') {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.inflightSyncPromise) {
      return this.inflightSyncPromise;
    }
    if (!this.pendingUserConfigDirty || this.isSyncing) {
      return null;
    }
    return this.syncToVps();
  }

  private startPolling() {
    if (typeof window === 'undefined') return;
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
    }
    this.pollTimer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (this.pendingUserConfigDirty && !this.isSyncing && !this.inflightSyncPromise) {
        void this.syncToVps();
      }
      void this.refreshStatus(true);
    }, 12_000);
  }

  private stopPolling() {
    if (this.pollTimer !== null) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  public async provisionWithSsh(params: {
    host: string;
    sshPort: number;
    username: string;
    password: string;
    agentPort?: number;
    expiresAtMs?: number | null;
    billingCycleDays?: number | null;
  }): Promise<{ success: boolean; error?: string; reachableExternally?: boolean }> {
    this.isProvisioning = true;
    this.error = null;
    this.emit();

    try {
      const syncPayload = this.buildSyncPayload();
      if (params.expiresAtMs !== undefined) {
        syncPayload.expiresAtMs =
          params.expiresAtMs && Number.isFinite(params.expiresAtMs) && params.expiresAtMs > 0
            ? Math.round(params.expiresAtMs)
            : null;
      } else if (this.profile?.expiresAtMs) {
        syncPayload.expiresAtMs = this.profile.expiresAtMs;
      } else {
        delete syncPayload.expiresAtMs;
      }
      if (params.billingCycleDays !== undefined) {
        syncPayload.billingCycleDays =
          params.billingCycleDays && Number.isFinite(params.billingCycleDays) && params.billingCycleDays >= 1
            ? Math.min(3650, Math.round(params.billingCycleDays))
            : null;
      } else if (this.profile?.billingCycleDays) {
        syncPayload.billingCycleDays = this.profile.billingCycleDays;
      } else {
        delete syncPayload.billingCycleDays;
      }
      // When provisioning a fresh VPS and MT is connected, auto-enable auto-trade if desired or preserve user toggle
      const res = await fetchWithTimeout(
        '/api/vps/provision',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            host: params.host.trim(),
            sshPort: params.sshPort,
            username: params.username.trim(),
            password: params.password,
            agentPort: params.agentPort || 3847,
            syncPayload,
          }),
        },
        VPS_SSH_TIMEOUT_MS
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.profile) {
        const errMsg = data?.error || `Gagal memasang worker di VPS (${res.status}).`;
        this.error = errMsg;
        this.emit();
        return { success: false, error: errMsg };
      }

      const returnedProfile = data.profile as VpsConnectionProfile;
      const remoteStatus = (data.status as VpsWorkerStatus) || null;
      return this.activateProvisionedProfile({
        returnedProfile,
        remoteStatus,
        reachableExternally: data.reachableExternally !== false,
        expiresAtMs: params.expiresAtMs,
        billingCycleDays: params.billingCycleDays,
        syncPayload,
      });
    } catch (err: any) {
      const errMsg = err?.message || 'Gagal menghubungi server untuk provisioning VPS.';
      this.error = errMsg;
      this.emit();
      return { success: false, error: errMsg };
    } finally {
      this.isProvisioning = false;
      this.emit();
    }
  }

  private activateProvisionedProfile(args: {
    returnedProfile: VpsConnectionProfile;
    remoteStatus: VpsWorkerStatus | null;
    reachableExternally: boolean;
    expiresAtMs?: number | null;
    billingCycleDays?: number | null;
    syncPayload: VpsSyncPayload;
  }): { success: true; reachableExternally: boolean } {
    const { returnedProfile, remoteStatus, reachableExternally, syncPayload } = args;
    const isLockedFromShop = Boolean(
      returnedProfile.expiryLocked || returnedProfile.shopOrderId
    );
    const resolvedExpiry = isLockedFromShop
      ? returnedProfile.expiresAtMs ?? args.expiresAtMs ?? remoteStatus?.expiresAtMs ?? null
      : args.expiresAtMs !== undefined
        ? args.expiresAtMs && Number.isFinite(args.expiresAtMs) && args.expiresAtMs > 0
          ? Math.round(args.expiresAtMs)
          : null
        : returnedProfile.expiresAtMs ?? remoteStatus?.expiresAtMs ?? this.profile?.expiresAtMs ?? null;
    const resolvedBillingCycleDays = isLockedFromShop
      ? returnedProfile.billingCycleDays ??
        args.billingCycleDays ??
        remoteStatus?.billingCycleDays ??
        null
      : args.billingCycleDays !== undefined
        ? args.billingCycleDays && Number.isFinite(args.billingCycleDays) && args.billingCycleDays >= 1
          ? Math.min(3650, Math.round(args.billingCycleDays))
          : null
        : returnedProfile.billingCycleDays ??
          remoteStatus?.billingCycleDays ??
          this.profile?.billingCycleDays ??
          null;

    this.profile = {
      ...returnedProfile,
      expiresAtMs: resolvedExpiry,
      billingCycleDays: resolvedBillingCycleDays,
      osInstalledAtMs:
        remoteStatus?.systemTelemetry?.osInstalledAtMs ??
        returnedProfile.osInstalledAtMs ??
        this.profile?.osInstalledAtMs ??
        null,
      workerFirstStartedAtMs:
        remoteStatus?.workerFirstStartedAtMs ??
        remoteStatus?.systemTelemetry?.workerFirstStartedAtMs ??
        returnedProfile.workerFirstStartedAtMs ??
        this.profile?.workerFirstStartedAtMs ??
        null,
      hostInfo:
        remoteStatus?.hostInfo ?? returnedProfile.hostInfo ?? this.profile?.hostInfo ?? null,
      ...(isLockedFromShop
        ? {
            shopOrderId: returnedProfile.shopOrderId ?? null,
            shopOrderCode: returnedProfile.shopOrderCode ?? null,
            expiryLocked: true,
          }
        : {}),
    };
    this.reachableExternally = reachableExternally;
    const hadPendingBeforeProvision =
      this.pendingUserConfigDirty || this.localMutationSeq > this.confirmedMutationSeq;
    this.hasHydratedFromVps = false;
    this.pendingUserConfigDirty = hadPendingBeforeProvision;
    this.applyIncomingStatus(remoteStatus);
    this.syncConfirmed = Boolean(remoteStatus?.ok) && !this.pendingUserConfigDirty;
    this.lastSyncedAtMs = Date.now();
    this.error = null;
    this.saveProfile();
    this.upsertSavedProfile(this.profile, {
      mtAccountNumber:
        remoteStatus?.mtAccountNumber || syncPayload.mtCredentials?.accountNumber,
      reachableExternally: this.reachableExternally,
      touchConnectedAt: true,
    });
    this.startPolling();
    vpsStreamService.notifyRemoteProfileChanged(this.profile);
    this.emit();

    // Automatically arm Auto-Trade if MT Master account is connected and not yet armed
    const mtCreds = syncPayload.mtCredentials;
    if (mtCreds?.password && !mtAutoTradeService.getSnapshot().config.enabled) {
      mtAutoTradeService.updateConfig({ enabled: true });
    }

    this.emitNotice(
      `VPS ${this.profile.host} terhubung — Auto-Trade siap berjalan 24/7`,
      'profit'
    );
    return {
      success: true,
      reachableExternally: this.reachableExternally,
    };
  }

  public async connectFromShopOrder(params: {
    orderId: string;
    agentPort?: number;
    password?: string;
    expiresAtMs?: number | null;
    billingCycleDays?: number | null;
  }): Promise<{
    success: boolean;
    error?: string;
    code?: string;
    reachableExternally?: boolean;
  }> {
    this.isProvisioning = true;
    this.error = null;
    this.emit();

    try {
      const syncPayload = this.buildSyncPayload();
      if (params.expiresAtMs !== undefined) {
        syncPayload.expiresAtMs =
          params.expiresAtMs && Number.isFinite(params.expiresAtMs) && params.expiresAtMs > 0
            ? Math.round(params.expiresAtMs)
            : null;
      }
      if (params.billingCycleDays !== undefined) {
        syncPayload.billingCycleDays =
          params.billingCycleDays && Number.isFinite(params.billingCycleDays) && params.billingCycleDays >= 1
            ? Math.min(3650, Math.round(params.billingCycleDays))
            : null;
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'MasterFX',
      };
      if (isRunningInHostBridgeIframe()) {
        headers['X-MFX-Bridge'] = '1';
      }
      const token = getAuthMemoryToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }

      const res = await fetchWithTimeout(
        `/api/vps-shop/orders/${encodeURIComponent(params.orderId)}/connect`,
        {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify({
            agentPort: params.agentPort,
            ...(params.password ? { password: params.password } : {}),
            syncPayload,
          }),
        },
        VPS_SSH_TIMEOUT_MS
      );

      const payload = await res.json().catch(() => ({}));
      const profile = payload?.data?.profile as VpsConnectionProfile | undefined;
      if (!res.ok || payload?.status === 'error' || !profile) {
        const errMsg = payload?.message || payload?.error || `Gagal menghubungkan VPS (${res.status}).`;
        this.error = errMsg;
        this.emit();
        return {
          success: false,
          error: errMsg,
          code: typeof payload?.code === 'string' ? payload.code : undefined,
        };
      }

      return this.activateProvisionedProfile({
        returnedProfile: profile,
        remoteStatus: (payload?.data?.status as VpsWorkerStatus) || null,
        reachableExternally: payload?.data?.reachableExternally !== false,
        expiresAtMs: params.expiresAtMs,
        billingCycleDays: params.billingCycleDays,
        syncPayload,
      });
    } catch (err: any) {
      const errMsg = err?.message || 'Gagal menghubungi server untuk menghubungkan VPS.';
      this.error = errMsg;
      this.emit();
      return { success: false, error: errMsg };
    } finally {
      this.isProvisioning = false;
      this.emit();
    }
  }

  public async connectWithToken(params: {
    host: string;
    agentPort: number;
    agentToken: string;
    sshPort?: number;
    username?: string;
    expiresAtMs?: number | null;
    billingCycleDays?: number | null;
    timeoutMs?: number;
  }): Promise<{ success: boolean; error?: string; unreachableExternally?: boolean }> {
    this.isProvisioning = true;
    this.error = null;
    this.emit();

    try {
      const candidate: VpsConnectionProfile = {
        host: params.host.trim(),
        sshPort: params.sshPort || 22,
        username: (params.username || 'root').trim(),
        agentPort: params.agentPort || 3847,
        agentToken: params.agentToken.trim(),
        label: `${(params.username || 'root').trim()}@${params.host.trim()}`,
        provisionedAtMs: Date.now(),
        expiresAtMs:
          params.expiresAtMs !== undefined
            ? params.expiresAtMs && Number.isFinite(params.expiresAtMs) && params.expiresAtMs > 0
              ? Math.round(params.expiresAtMs)
              : null
            : null,
        billingCycleDays:
          params.billingCycleDays !== undefined
            ? params.billingCycleDays &&
              Number.isFinite(params.billingCycleDays) &&
              params.billingCycleDays >= 1
              ? Math.min(3650, Math.round(params.billingCycleDays))
              : null
            : null,
      };

      const res = await fetchWithTimeout(
        '/api/vps/status',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            host: candidate.host,
            agentPort: candidate.agentPort,
            agentToken: candidate.agentToken,
            userId: getOrCreateVpsUserId(),
          }),
        },
        params.timeoutMs ?? VPS_HTTP_TIMEOUT_MS
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        const errMsg = data?.error || 'Gagal terhubung ke agen VPS.';
        const unreachableExternally =
          res.status === 502 ||
          data?.code === 'VPS_AGENT_UNREACHABLE' ||
          /belum dapat diakses dari luar|timeout|ECONNREFUSED|fetch failed/i.test(errMsg);
        this.error = errMsg;
        this.emit();
        return { success: false, error: errMsg, unreachableExternally };
      }

      const remoteStatus = data.status as VpsWorkerStatus;
      if (
        candidate.expiresAtMs == null &&
        typeof remoteStatus?.expiresAtMs === 'number' &&
        Number.isFinite(remoteStatus.expiresAtMs) &&
        remoteStatus.expiresAtMs > 0
      ) {
        candidate.expiresAtMs = Math.round(remoteStatus.expiresAtMs);
      }
      if (
        candidate.billingCycleDays == null &&
        typeof remoteStatus?.billingCycleDays === 'number' &&
        Number.isFinite(remoteStatus.billingCycleDays) &&
        remoteStatus.billingCycleDays >= 1
      ) {
        candidate.billingCycleDays = Math.min(3650, Math.round(remoteStatus.billingCycleDays));
      }
      candidate.osInstalledAtMs = remoteStatus?.systemTelemetry?.osInstalledAtMs ?? null;
      candidate.workerFirstStartedAtMs =
        remoteStatus?.workerFirstStartedAtMs ??
        remoteStatus?.systemTelemetry?.workerFirstStartedAtMs ??
        null;
      candidate.hostInfo = remoteStatus?.hostInfo ?? null;

      this.profile = candidate;
      const localHasEnabled = this.hasAnyEnabledIndicator(autoSignalService.getIndicatorConfig());
      const remoteHasEnabled = this.hasAnyEnabledIndicator(remoteStatus?.indicatorConfig);
      const hasLocalMtCreds = Boolean(
        journalService.getSavedCredentials()?.password || journalService.getSession()?.sessionId
      );
      const shouldPushLocalInstead =
        this.pendingUserConfigDirty ||
        this.localMutationSeq > this.confirmedMutationSeq ||
        (localHasEnabled && !remoteHasEnabled) ||
        (!remoteStatus?.mtConnected && hasLocalMtCreds) ||
        (!remoteStatus?.hasPersistedConfig &&
          (!remoteStatus?.mtAccountNumber || this.hasCustomLocalIndicatorConfig()));
      if (shouldPushLocalInstead && localHasEnabled && !remoteHasEnabled) {
        vpsStreamService.bumpClientConfigSeq();
      }
      this.hasHydratedFromVps = false;
      this.pendingUserConfigDirty = shouldPushLocalInstead;
      this.applyIncomingStatus(remoteStatus);
      this.reachableExternally = true;
      this.error = null;
      this.saveProfile();
      this.upsertSavedProfile(this.profile, {
        mtAccountNumber: remoteStatus?.mtAccountNumber,
        reachableExternally: true,
        touchConnectedAt: true,
      });
      this.startPolling();
      vpsStreamService.notifyRemoteProfileChanged(this.profile);
      // Push local config/credentials if local has unpushed edits, MT session needs restoring, or VPS lacks persisted config
      if (shouldPushLocalInstead || (!remoteStatus?.hasPersistedConfig && !remoteStatus?.mtAccountNumber)) {
        void this.syncToVps();
      }
      this.emit();

      this.emitNotice(`Terhubung ke agen VPS ${candidate.host}`, 'profit');
      return { success: true };
    } catch (err: any) {
      const errMsg = err?.message || 'Gagal menghubungi agen VPS.';
      const unreachableExternally =
        /timeout|abort|belum dapat diakses dari luar|ECONNREFUSED|fetch failed/i.test(errMsg);
      this.error = errMsg;
      this.emit();
      return { success: false, error: errMsg, unreachableExternally };
    } finally {
      this.isProvisioning = false;
      this.emit();
    }
  }

  public async reconnectSavedProfile(
    saved: SavedVpsProfile
  ): Promise<{ success: boolean; error?: string; unreachableExternally?: boolean }> {
    return this.connectWithToken({
      host: saved.host,
      agentPort: saved.agentPort,
      agentToken: saved.agentToken,
      sshPort: saved.sshPort,
      username: saved.username,
      expiresAtMs: saved.expiresAtMs ?? null,
      billingCycleDays: saved.billingCycleDays ?? null,
      timeoutMs: saved.reachableExternally === false ? 8000 : VPS_HTTP_TIMEOUT_MS,
    });
  }

  public async reconnectSavedProfileWithSsh(
    saved: SavedVpsProfile,
    sshPassword: string,
    agentPortOverride?: number
  ): Promise<{ success: boolean; error?: string; reachableExternally?: boolean }> {
    const nextAgentPort =
      typeof agentPortOverride === 'number' &&
      Number.isInteger(agentPortOverride) &&
      agentPortOverride >= 1024 &&
      agentPortOverride <= 65535
        ? agentPortOverride
        : saved.agentPort || 3847;
    const res = await this.provisionWithSsh({
      host: saved.host,
      sshPort: saved.sshPort || 22,
      username: saved.username || 'root',
      password: sshPassword,
      agentPort: nextAgentPort,
      expiresAtMs: saved.expiresAtMs ?? null,
      billingCycleDays: saved.billingCycleDays ?? null,
    });
    if (res.success && nextAgentPort !== saved.agentPort) {
      this.removeSavedProfile(saved.id);
    }
    return res;
  }

  public async syncToVps(options?: { force?: boolean }): Promise<boolean> {
    if (this.syncTimer !== null && typeof window !== 'undefined') {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.inflightSyncPromise) {
      return this.inflightSyncPromise;
    }

    const forceSync = Boolean(options?.force);
    const run = (async (): Promise<boolean> => {
      this.isSyncing = true;
      this.emit();
      let resyncNeeded = false;
      let startMutationSeq = this.localMutationSeq;
      let payload = this.buildSyncPayload();
      try {
        const remoteSeq = Number(this.status?.lastClientConfigSeq || 0);
        const curSeq = vpsStreamService.getCurrentClientConfigSeq();
        const needsSeqBump =
          forceSync ||
          curSeq === 0 ||
          (curSeq <= remoteSeq &&
            (this.pendingUserConfigDirty ||
              this.localMutationSeq > this.confirmedMutationSeq ||
              Boolean(this.status && !this.doesRemoteStrategyMatchLocal(this.status))));
        if (needsSeqBump) {
          if (remoteSeq > curSeq) {
            vpsStreamService.adoptRemoteClientConfigSeq(remoteSeq);
          }
          if (
            forceSync ||
            vpsStreamService.getCurrentClientConfigSeq() === 0 ||
            this.pendingUserConfigDirty ||
            this.hasCustomLocalBotConfig() ||
            mtAutoTradeService.getSnapshot().config.enabled ||
            Boolean(this.status && !this.doesRemoteStrategyMatchLocal(this.status))
          ) {
            vpsStreamService.bumpClientConfigSeq();
          }
        }
        startMutationSeq = this.localMutationSeq;
        payload = {
          ...this.buildSyncPayload(),
          ...(forceSync ? { forceSync: true } : {}),
        };
        vpsStreamService.syncCachedStrategyConfig({
          indicatorConfig: payload.indicatorConfig,
          slTpConfig: payload.slTpConfig,
          signalScope: payload.signalScope,
          clientConfigSeq: payload.clientConfigSeq,
        });
        const sentSignature = this.computePayloadSignature(payload);
        const verifyRemoteSyncAccepted = (syncedStatus: VpsWorkerStatus): boolean => {
          const strategyAccepted = this.doesRemoteStrategyMatchLocal(syncedStatus);
          if (strategyAccepted) return true;
          const workerOutdated =
            !syncedStatus.workerBuildVersion ||
            syncedStatus.workerBuildVersion < EXPECTED_VPS_WORKER_BUILD_VERSION;
          this.syncConfirmed = false;
          this.pendingUserConfigDirty = true;
          this.error = workerOutdated
            ? 'Worker VPS perlu diperbarui agar sinkronisasi strategi aktif penuh. Buka Kelola Server lalu hubungkan ulang SSH.'
            : 'Strategi VPS belum cocok dengan pengaturan lokal. Coba tekan Sinkron sekali lagi.';
          return false;
        };

        if (!this.profile) {
          const res = await fetchWithTimeout(
            '/api/vps/cloud/sync',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ payload }),
            },
            VPS_HTTP_TIMEOUT_MS
          );
          const data = await res.json().catch(() => ({}));
          if (res.ok && data?.success && data?.status) {
            const syncedStatus = data.status as VpsWorkerStatus;
            const currentSignature = this.computePayloadSignature(this.buildSyncPayload());
            const accepted = verifyRemoteSyncAccepted(syncedStatus);
            if (accepted && currentSignature === sentSignature && this.localMutationSeq === startMutationSeq) {
              this.pendingUserConfigDirty = false;
              this.confirmedMutationSeq = startMutationSeq;
            } else {
              this.pendingUserConfigDirty = true;
              resyncNeeded = true;
            }
            this.syncConfirmed = accepted && !resyncNeeded;
            this.lastSyncedAtMs = Date.now();
            this.lastKnownVpsConfigUpdatedAtMs = Number(syncedStatus.configUpdatedAtMs || Date.now());
            this.lastSyncSignature = sentSignature;
            vpsStreamService.clearPendingSyncPush();
            this.applyIncomingStatus(syncedStatus);
            if (accepted) {
              this.error = null;
            }
            return accepted;
          }
          this.syncConfirmed = false;
          if (res.status === 501 || /cloud vps engine/i.test(String(data?.error || ''))) {
            this.error = null;
          } else {
            this.error = data?.error || 'Konfirmasi sinkronisasi VPS gagal.';
          }
          return false;
        }

        // Also send over active WebSocket immediately so strategy/auto-trade toggles apply instantly
        const sentViaWs =
          vpsStreamService.isConnected() && vpsStreamService.getMode() === 'remote-vps'
            ? vpsStreamService.pushFullConfigSync(payload)
            : false;

        try {
          const res = await fetchWithTimeout(
            '/api/vps/sync',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                host: this.profile.host,
                agentPort: this.profile.agentPort,
                agentToken: this.profile.agentToken,
                userId: payload.userId,
                payload,
              }),
            },
            VPS_HTTP_TIMEOUT_MS
          );
          const data = await res.json().catch(() => ({}));
          if (res.ok && data?.success && data?.status) {
            const syncedStatus = data.status as VpsWorkerStatus;
            const currentSignature = this.computePayloadSignature(this.buildSyncPayload());
            const accepted = verifyRemoteSyncAccepted(syncedStatus);
            if (accepted && currentSignature === sentSignature && this.localMutationSeq === startMutationSeq) {
              this.pendingUserConfigDirty = false;
              this.confirmedMutationSeq = startMutationSeq;
            } else {
              this.pendingUserConfigDirty = true;
              resyncNeeded = true;
            }
            this.syncConfirmed = accepted && !resyncNeeded;
            this.lastSyncedAtMs = Date.now();
            this.lastKnownVpsConfigUpdatedAtMs = Number(syncedStatus.configUpdatedAtMs || Date.now());
            this.lastSyncSignature = sentSignature;
            vpsStreamService.clearPendingSyncPush();
            this.applyIncomingStatus(syncedStatus);
            this.reachableExternally = true;
            if (accepted) {
              this.error = null;
            }
            this.profile = { ...this.profile, lastSyncedAtMs: this.lastSyncedAtMs };
            this.saveProfile();
            this.upsertSavedProfile(this.profile, {
              mtAccountNumber: syncedStatus?.mtAccountNumber,
            });
            return accepted;
          }

          if (sentViaWs || (vpsStreamService.isConnected() && vpsStreamService.getMode() === 'remote-vps')) {
            if (!sentViaWs) {
              vpsStreamService.pushFullConfigSync(payload);
            }
            const wsConfirmed = await this.waitForWsSyncConfirmation(startMutationSeq, payload.clientConfigSeq || 0, 2500);
            if (wsConfirmed) {
              this.error = null;
              return true;
            }
            // WS is live even though HTTP proxy timed out/errored — avoid alarming false Port 3847 error
            this.syncConfirmed = false;
            this.error = null;
            return false;
          }

          this.syncConfirmed = false;
          this.error = data?.error || 'Sinkronisasi ke VPS gagal dikonfirmasi.';
          return false;
        } catch (httpErr: any) {
          if (sentViaWs || (vpsStreamService.isConnected() && vpsStreamService.getMode() === 'remote-vps')) {
            if (!sentViaWs) {
              vpsStreamService.pushFullConfigSync(payload);
            }
            const wsConfirmed = await this.waitForWsSyncConfirmation(startMutationSeq, payload.clientConfigSeq || 0, 2500);
            if (wsConfirmed) {
              this.error = null;
              return true;
            }
            this.syncConfirmed = false;
            this.error = null;
            return false;
          }
          throw httpErr;
        }
      } catch (err: any) {
        this.syncConfirmed = false;
        this.error = err?.message || 'Koneksi sinkronisasi VPS terganggu.';
        return false;
      } finally {
        this.isSyncing = false;
        this.inflightSyncPromise = null;
        this.emit();
      }
    })();

    this.inflightSyncPromise = run;
    const ok = await run;
    if (ok && this.pendingUserConfigDirty) {
      return this.syncToVps();
    }
    return ok;
  }

  private async waitForWsSyncConfirmation(
    expectedMutationSeq: number,
    expectedClientSeq: number,
    timeoutMs: number
  ): Promise<boolean> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const remoteSeq = Number(this.status?.lastClientConfigSeq || 0);
      if (
        this.status?.ok &&
        expectedClientSeq > 0 &&
        remoteSeq >= expectedClientSeq &&
        this.doesRemoteStrategyMatchLocal(this.status)
      ) {
        if (this.localMutationSeq === expectedMutationSeq) {
          this.pendingUserConfigDirty = false;
          this.confirmedMutationSeq = Math.max(this.confirmedMutationSeq, expectedMutationSeq);
          this.syncConfirmed = true;
          this.lastSyncedAtMs = Date.now();
          this.reachableExternally = true;
          this.error = null;
          vpsStreamService.clearPendingSyncPush();
          if (this.profile) {
            this.profile = { ...this.profile, lastSyncedAtMs: this.lastSyncedAtMs };
            this.saveProfile();
            this.upsertSavedProfile(this.profile, {
              mtAccountNumber: this.status?.mtAccountNumber,
            });
          }
          return true;
        }
      }
      await new Promise((resolve) => window.setTimeout(resolve, 150));
    }
    return false;
  }

  public async refreshStatus(silent = false): Promise<void> {
    const needsInitialStatus = !this.hasLoadedStatusOnce || !this.status;
    const needsInitialTelemetry = Boolean(
      this.profile && !this.status?.systemTelemetry && !this.hasAttemptedTelemetryFetch
    );
    if (!silent || needsInitialStatus || needsInitialTelemetry) {
      this.isLoadingStatus = true;
      this.emit();
    }
    try {
      if (!this.profile) {
        const res = await fetchWithTimeout(
          `/api/vps/cloud/status?userId=${encodeURIComponent(getOrCreateVpsUserId())}`,
          { method: 'GET' },
          VPS_HTTP_TIMEOUT_MS
        );
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.success && data?.status) {
          this.applyIncomingStatus(data.status as VpsWorkerStatus);
          this.error = null;
        }
        return;
      }

      this.hasAttemptedTelemetryFetch = true;
      const res = await fetchWithTimeout(
        '/api/vps/status',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            host: this.profile.host,
            agentPort: this.profile.agentPort,
            agentToken: this.profile.agentToken,
            userId: getOrCreateVpsUserId(),
          }),
        },
        VPS_HTTP_TIMEOUT_MS
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data?.status) {
        const remoteStatus = data.status as VpsWorkerStatus;
        this.applyIncomingStatus(remoteStatus);
        this.reachableExternally = true;
        this.error = null;
        if (
          this.profile &&
          this.profile.expiresAtMs == null &&
          typeof remoteStatus.expiresAtMs === 'number' &&
          Number.isFinite(remoteStatus.expiresAtMs) &&
          remoteStatus.expiresAtMs > 0
        ) {
          this.profile = {
            ...this.profile,
            expiresAtMs: Math.round(remoteStatus.expiresAtMs),
          };
          this.saveProfile();
        }
        if (this.profile) {
          this.upsertSavedProfile(this.profile, {
            mtAccountNumber: remoteStatus.mtAccountNumber,
            reachableExternally: true,
          });
        }
      } else if (
        !silent &&
        !(vpsStreamService.isConnected() && vpsStreamService.getMode() === 'remote-vps' && this.status?.ok)
      ) {
        this.error = data?.error || 'Gagal memuat status VPS.';
      }
    } catch (err: any) {
      if (
        !silent &&
        !(vpsStreamService.isConnected() && vpsStreamService.getMode() === 'remote-vps' && this.status?.ok)
      ) {
        this.error = err?.message || 'Gagal menghubungi VPS.';
      }
    } finally {
      this.hasLoadedStatusOnce = true;
      this.isLoadingStatus = false;
      this.emit();
    }
  }

  public async setVpsSchedule(params: {
    expiresAtMs: number | null;
    billingCycleDays?: number | null;
  }): Promise<void> {
    if (!this.profile) return;
    if (this.profile.expiryLocked) {
      return;
    }
    const normalizedExpiry =
      typeof params.expiresAtMs === 'number' &&
      Number.isFinite(params.expiresAtMs) &&
      params.expiresAtMs > 0
        ? Math.round(params.expiresAtMs)
        : null;
    const normalizedCycle =
      params.billingCycleDays === undefined
        ? this.profile.billingCycleDays ?? null
        : typeof params.billingCycleDays === 'number' &&
            Number.isFinite(params.billingCycleDays) &&
            params.billingCycleDays >= 1
          ? Math.min(3650, Math.round(params.billingCycleDays))
          : null;

    this.profile = {
      ...this.profile,
      expiresAtMs: normalizedExpiry,
      billingCycleDays: normalizedCycle,
    };
    this.saveProfile();
    this.upsertSavedProfile(this.profile);
    this.emit();
    if (normalizedExpiry) {
      this.emitNotice('Masa aktif VPS berhasil diperbarui', 'profit');
    } else {
      this.emitNotice('Sisa waktu VPS disesuaikan ke siklus otomatis data VPS', 'neutral');
    }
    void this.syncToVps();
  }

  public async setVpsExpiry(expiresAtMs: number | null): Promise<void> {
    return this.setVpsSchedule({ expiresAtMs });
  }

  public async upgradeRemoteWorkerWithSsh(
    sshPassword: string
  ): Promise<{ success: boolean; error?: string; reachableExternally?: boolean }> {
    if (!this.profile) {
      return { success: false, error: 'Tidak ada profil VPS aktif untuk diperbarui.' };
    }
    return this.provisionWithSsh({
      host: this.profile.host,
      sshPort: this.profile.sshPort || 22,
      username: this.profile.username || 'root',
      password: sshPassword,
      agentPort: this.profile.agentPort || 3847,
      expiresAtMs: this.profile.expiresAtMs ?? null,
      billingCycleDays: this.profile.billingCycleDays ?? null,
    });
  }

  public async clearVpsRecords(): Promise<void> {
    try {
      if (!this.profile) {
        const res = await fetch('/api/vps/cloud/clear-records', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: getOrCreateVpsUserId() }),
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.success && data?.status) {
          this.applyIncomingStatus(data.status as VpsWorkerStatus);
          this.emit();
        }
        return;
      }

      const res = await fetch('/api/vps/clear-records', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: this.profile.host,
          agentPort: this.profile.agentPort,
          agentToken: this.profile.agentToken,
          userId: getOrCreateVpsUserId(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success && data?.status) {
        this.applyIncomingStatus(data.status as VpsWorkerStatus);
        this.emit();
      }
    } catch {
      // ignore
    }
  }

  public async requestTerminalTicket(): Promise<{
    success: boolean;
    ticket?: string;
    username?: string;
    hostname?: string;
    expiresAtMs?: number;
    error?: string;
  }> {
    const cur = this.profile;
    if (!cur || !cur.host || !cur.agentToken) {
      return {
        success: false,
        error: 'Hubungkan server VPS Linux aktif terlebih dahulu sebelum membuka terminal.',
      };
    }
    try {
      const res = await fetch('/api/vps/terminal/ticket', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          host: cur.host,
          agentPort: cur.agentPort,
          agentToken: cur.agentToken,
          userId: getOrCreateVpsUserId(),
          username: cur.username,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success || !data?.ticket) {
        return {
          success: false,
          error: data?.error || `Gagal membuka sesi terminal (${res.status}).`,
        };
      }
      return {
        success: true,
        ticket: String(data.ticket),
        username: String(data.username || cur.username || 'root'),
        hostname: String(data.hostname || cur.host),
        expiresAtMs: Number(data.expiresAtMs || Date.now() + 60_000),
      };
    } catch (err: any) {
      return {
        success: false,
        error: err?.message || 'Gagal menghubungi backend untuk otorisasi terminal.',
      };
    }
  }

  public async disconnectProfile(pauseOnVps = false): Promise<void> {
    const cur = this.profile;
    this.profile = null;
    this.status = null;
    this.error = null;
    this.hasHydratedFromVps = false;
    this.hasAttemptedTelemetryFetch = false;
    this.hasLoadedStatusOnce = false;
    this.isLoadingStatus = true;
    this.syncConfirmed = false;
    this.pendingUserConfigDirty = false;
    this.lastKnownVpsConfigUpdatedAtMs = 0;
    this.saveProfile();
    void this.setActiveVpsAccountInMysql(null);
    flushCriticalUserState();
    vpsStreamService.notifyRemoteProfileChanged(null);
    this.emit();

    if (pauseOnVps && cur) {
      try {
        await fetchWithTimeout(
          '/api/vps/pause',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              host: cur.host,
              agentPort: cur.agentPort,
              agentToken: cur.agentToken,
              userId: getOrCreateVpsUserId(),
              disconnect: true,
            }),
          },
          10_000
        );
      } catch {
        // ignore
      }
    }
    void this.refreshStatus(true);
  }
}

export const vpsAutoTradeService = new VpsAutoTradeService();
