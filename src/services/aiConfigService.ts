export const ZROUTER_CONSOLE_URL = 'https://zrouter.dev';
export const ZROUTER_WORKSPACE_URL = 'https://zrouter.dev/id/workspace';
export const ZROUTER_BILLING_URL = 'https://zrouter.dev/id/dashboard/billing';
export const ZROUTER_DEFAULT_MODEL = 'deepseek-v4.1-flash';
export const AI_MODEL_READY_MESSAGE = 'Online';
export const AI_MODEL_UNREACHABLE_MESSAGE = 'Offline';

export type AiEngineProvider = 'zrouter';

/**
 * Formats a token count in Indonesian locale:
 * miliar / juta / ribu
 */
export function formatZrouterTokens(tokens: number): string {
  const t = Number(tokens) || 0;
  const sign = t < 0 ? '−' : '';
  const abs = Math.abs(t);
  const fmt = (val: number, maxDec: number) =>
    `${sign}${val.toLocaleString('id-ID', { maximumFractionDigits: maxDec })}`;
  if (abs >= 999_500_000) return `${fmt(abs / 1_000_000_000, 2)} miliar`;
  if (abs >= 99_950_000) return `${fmt(abs / 1_000_000, 0)} juta`;
  if (abs >= 9_995_000) return `${fmt(abs / 1_000_000, 1)} juta`;
  if (abs >= 999_500) return `${fmt(abs / 1_000_000, 2)} juta`;
  if (abs >= 99_950) return `${fmt(abs / 1_000, 0)} ribu`;
  return `${sign}${Math.round(abs).toLocaleString('id-ID')}`;
}

export interface ZrouterTokenPlanInfo {
  model: string;
  purchasedTokens: number;
  usedTokens: number;
  remainingTokens: number;
  lockedBonusTokens?: number;
  switchableTokens?: number;
  status: string;
}

export interface ZrouterModelMeta {
  id: string;
  name: string;
  vendor: string;
  apiType: string;
  tier: string;
  priceInput: number;
  priceOutput: number;
  inputDiscountPct?: number;
  outputDiscountPct?: number;
  maxInput: number;
  maxOutput: number;
  free: boolean;
  blurb: string;
  rank?: number;
  hasTokenPlan?: boolean;
  remainingTokens?: number;
  locked?: boolean;
  lockReason?: string;
  supportsTokenPlan?: boolean;
  baseTokensPerUsd?: number;
  totalTokensPerUsd?: number;
  lockedBonusPerUsd?: number;
}

export interface ZrouterCatalogEntry {
  id: string;
  displayName: string;
  author: string;
  contextWindowTokens: number;
  freeEvent: boolean;
  isNew: boolean;
  priceInputUsd: number;
  priceOutputUsd: number;
  inputDiscountPct: number;
  outputDiscountPct: number;
  supportsTokenPlan: boolean;
  baseTokensPerUsd: number;
  totalTokensPerUsd: number;
  lockedBonusPerUsd: number;
}

export interface ZrouterTransactionItem {
  id?: string;
  order_id?: string;
  kind?: string;
  type?: string;
  status?: string;
  model?: string;
  amount_idr?: number;
  fee_idr?: number;
  total_idr?: number;
  usd_value_micro?: number;
  tokens?: number;
  created_at?: string;
  credited_at?: string | null;
  [key: string]: unknown;
}

export interface ZrouterSwapQuote {
  valid: boolean;
  tokensToSwap: number;
  maxSwitchableTokens: number;
  valueUsd: number;
  valueUsdMicro: number;
  estimatedTargetTokens: number;
  belowMinimum: boolean;
  error?: string;
}

export function isZrouterModelLocked(model?: ZrouterModelMeta | null): boolean {
  return Boolean(model && model.locked === true);
}

export function getSwitchablePlanTokens(plan?: ZrouterTokenPlanInfo | null): number {
  if (!plan) return 0;
  if (typeof plan.switchableTokens === 'number' && Number.isFinite(plan.switchableTokens)) {
    return Math.max(0, Math.round(plan.switchableTokens));
  }
  const remaining = Math.max(0, Math.round(Number(plan.remainingTokens) || 0));
  const lockedBonus = Math.max(0, Math.round(Number(plan.lockedBonusTokens) || 0));
  return Math.max(0, remaining - lockedBonus);
}

/**
 * Computes an estimated Token Plan swap quote per zrouter.dev rules:
 * - Only original (non-bonus) tokens can be swapped
 * - Minimum swap value is $0.10 (100,000 micro-USD)
 * - Uses live Token Plan rate ratio from GET /api/catalog
 */
export function computeZrouterSwapQuote(params: {
  fromBaseTokensPerUsd: number;
  toBaseTokensPerUsd: number;
  tokensToSwap: number;
  maxSwitchableTokens: number;
}): ZrouterSwapQuote {
  const maxSwitchableTokens = Math.max(0, Math.round(params.maxSwitchableTokens || 0));
  const tokensToSwap = Math.max(0, Math.round(params.tokensToSwap || 0));
  const fromRate = Number(params.fromBaseTokensPerUsd) || 0;
  const toRate = Number(params.toBaseTokensPerUsd) || 0;

  if (tokensToSwap <= 0) {
    return {
      valid: false,
      tokensToSwap: 0,
      maxSwitchableTokens,
      valueUsd: 0,
      valueUsdMicro: 0,
      estimatedTargetTokens: 0,
      belowMinimum: false,
    };
  }
  if (tokensToSwap > maxSwitchableTokens) {
    return {
      valid: false,
      tokensToSwap,
      maxSwitchableTokens,
      valueUsd: 0,
      valueUsdMicro: 0,
      estimatedTargetTokens: 0,
      belowMinimum: false,
      error: 'Jumlah token melebihi sisa token asli yang bisa ditukar.',
    };
  }
  if (fromRate <= 0 || toRate <= 0) {
    return {
      valid: false,
      tokensToSwap,
      maxSwitchableTokens,
      valueUsd: 0,
      valueUsdMicro: 0,
      estimatedTargetTokens: 0,
      belowMinimum: false,
      error: 'Harga tukar model belum tersedia dari katalog zrouter.dev.',
    };
  }

  const valueUsdMicro = Math.floor((tokensToSwap / fromRate) * 1_000_000);
  const valueUsd = valueUsdMicro / 1_000_000;
  const belowMinimum = valueUsdMicro < 100_000;
  const estimatedTargetTokens = Math.floor((valueUsdMicro / 1_000_000) * toRate);

  return {
    valid: !belowMinimum && estimatedTargetTokens > 0,
    tokensToSwap,
    maxSwitchableTokens,
    valueUsd,
    valueUsdMicro,
    estimatedTargetTokens,
    belowMinimum,
    ...(belowMinimum
      ? { error: 'Minimal penukaran di zrouter.dev adalah senilai $0.10.' }
      : {}),
  };
}

export interface ZrouterAccountInfo {
  balanceUsd: number | null;
  currency: string;
  tokens: number | null;
  usedTokens: number | null;
  limitTokens: number | null;
  plan: string;
  planType?: 'free' | 'token' | 'payg' | 'hybrid' | 'unknown';
  email: string;
  username: string;
  hasPaid: boolean;
  tokenPlans?: ZrouterTokenPlanInfo[];
  checkedAt: number;
}

export interface ZrouterUsageRow {
  model: string;
  resolved: string;
  requests: number;
  prompt_tokens: number;
  completion_tokens: number;
  cost_usd: number;
}

export interface ZrouterUsageReport {
  source: 'live' | 'session';
  note: string | null;
  since: string;
  until: string;
  rows: ZrouterUsageRow[];
  totals: {
    requests: number;
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    cost_usd: number;
  };
  checkedAt: number;
}

export interface ModelHealthEntry {
  status: 'checking' | 'ok' | 'error';
  message: string;
  latencyMs?: number;
  checkedAt: number;
}

const UI_PREF_STORAGE_KEY = 'masterfx_ai_engine_pref_v1';

export interface AiConfigState {
  provider: AiEngineProvider;
  modelHealth: Record<string, ModelHealthEntry>;
  zrouterModel: string;
  zrouterModels: ZrouterModelMeta[];
  zrouterRawTotalModels: number;
  zrouterCatalogSource: 'live' | 'cache' | 'fallback';
  zrouterCatalogFetchedAt: number | null;
  zrouterConnected: boolean;
  zrouterMaskedKey: string | null;
  zrouterAccount: ZrouterAccountInfo | null;
}

function loadAiPrefs(): {
  provider: AiEngineProvider;
  zrouterModel: string;
} {
  const defaults = {
    provider: 'zrouter' as AiEngineProvider,
    zrouterModel: ZROUTER_DEFAULT_MODEL,
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(UI_PREF_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const loaded = {
      provider: 'zrouter' as AiEngineProvider,
      zrouterModel:
        typeof parsed?.zrouterModel === 'string' && parsed.zrouterModel.trim()
          ? parsed.zrouterModel.trim()
          : ZROUTER_DEFAULT_MODEL,
    };
    if (
      parsed?.provider !== 'zrouter' ||
      Object.keys(parsed || {}).some((key) => key !== 'provider' && key !== 'zrouterModel')
    ) {
      persistAiPrefs(loaded);
    }
    return loaded;
  } catch {
    return defaults;
  }
}

function persistAiPrefs(prefs: {
  provider: AiEngineProvider;
  zrouterModel: string;
}) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      UI_PREF_STORAGE_KEY,
      JSON.stringify({
        provider: 'zrouter',
        zrouterModel: prefs.zrouterModel,
      })
    );
  } catch {
    // ignore storage errors
  }
}

type Listener = () => void;

class AiConfigService {
  private state: AiConfigState;
  private listeners = new Set<Listener>();
  // Opaque encrypted session token kept strictly in JS memory (never written to localStorage/sessionStorage).
  // Long-lived persistence across refreshes & Workers isolates uses the server's HttpOnly AES-256-GCM cookie.
  private zrouterSessionToken: string | null = null;
  private zrouterAuthEpoch = 0;
  private zrouterCatalogPromise: Promise<ZrouterModelMeta[]> | null = null;
  private zrouterRestorePromise: Promise<boolean> | null = null;

  constructor() {
    const prefs = loadAiPrefs();
    this.state = {
      provider: 'zrouter',
      modelHealth: {},
      zrouterModel: prefs.zrouterModel,
      zrouterModels: [],
      zrouterRawTotalModels: 0,
      zrouterCatalogSource: 'fallback',
      zrouterCatalogFetchedAt: null,
      zrouterConnected: false,
      zrouterMaskedKey: null,
      zrouterAccount: null,
    };

    if (typeof window !== 'undefined') {
      void this.restoreZrouterSession();
    }
  }

  public getState(): AiConfigState {
    return this.state;
  }

  public hasActiveAiSession(): boolean {
    return Boolean(this.state.zrouterConnected);
  }

  public getActiveProviderAndModel(): {
    provider: AiEngineProvider;
    model: string;
    connected: boolean;
  } {
    return {
      provider: 'zrouter',
      model: this.state.zrouterModel || ZROUTER_DEFAULT_MODEL,
      connected: Boolean(this.state.zrouterConnected),
    };
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // ignore subscriber errors
      }
    }
  }

  private setModelHealthEntry(key: string, entry: ModelHealthEntry) {
    this.state = {
      ...this.state,
      modelHealth: {
        ...this.state.modelHealth,
        [key]: entry,
      },
    };
    this.emit();
  }

  public getRequestHeaders(extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'MasterFX',
      'X-MasterFX-AI-Provider': 'zrouter',
      'X-Zrouter-Model': this.state.zrouterModel || ZROUTER_DEFAULT_MODEL,
      ...extra,
    };
    if (this.zrouterSessionToken) {
      headers['X-Zrouter-Session'] = this.zrouterSessionToken;
    }
    return headers;
  }

  public setProvider(_provider: AiEngineProvider): AiConfigState {
    persistAiPrefs({
      provider: 'zrouter',
      zrouterModel: this.state.zrouterModel,
    });
    if (this.state.provider !== 'zrouter') {
      this.state = { ...this.state, provider: 'zrouter' };
      this.emit();
    }
    return this.state;
  }

  public setZrouterModel(modelId: string): { ok: boolean; error?: string; state: AiConfigState } {
    const clean = (modelId || '').trim() || ZROUTER_DEFAULT_MODEL;
    const match = this.state.zrouterModels.find((m) => m.id === clean);
    if (match?.locked) {
      return {
        ok: false,
        error: match.lockReason || 'Model ini terkunci dan tidak termasuk dalam plan aktif Anda.',
        state: this.state,
      };
    }
    persistAiPrefs({
      provider: 'zrouter',
      zrouterModel: clean,
    });
    this.state = {
      ...this.state,
      zrouterModel: clean,
    };
    this.emit();
    return { ok: true, state: this.state };
  }

  public applyZrouterSessionToken(token: string | null | undefined) {
    if (typeof token === 'string' && token.startsWith('zr1.')) {
      this.zrouterSessionToken = token;
    }
  }

  public applyZrouterAccount(account: ZrouterAccountInfo | null | undefined) {
    if (!account || typeof account !== 'object') return;
    this.state = {
      ...this.state,
      zrouterAccount: account,
    };
    this.emit();
  }

  public recordZrouterCompletionMetadata(params: {
    model: string;
    latencyMs?: number;
    switchToModel?: boolean;
  }) {
    const modelId = (params.model || '').trim();
    if (!modelId) return;
    const nextHealth = { ...this.state.modelHealth };
    nextHealth[`zrouter:${modelId}`] = {
      status: 'ok',
      latencyMs: params.latencyMs,
      checkedAt: Date.now(),
      message: AI_MODEL_READY_MESSAGE,
    };
    this.state = {
      ...this.state,
      modelHealth: nextHealth,
      ...(params.switchToModel ? { zrouterModel: modelId } : {}),
    };
    if (params.switchToModel) {
      persistAiPrefs({
        provider: 'zrouter',
        zrouterModel: modelId,
      });
    }
    this.emit();
  }

  private pickNextZrouterModel(models: ZrouterModelMeta[], current: string): string {
    if (models.length === 0) return current || ZROUTER_DEFAULT_MODEL;
    const currentMatch = current ? models.find((m) => m.id === current) : undefined;
    if (currentMatch && !currentMatch.locked) return currentMatch.id;
    const withPlan = models.find((m) => m.hasTokenPlan && !m.locked);
    if (withPlan) return withPlan.id;
    const freeModel = models.find((m) => m.free && !m.locked);
    if (freeModel) return freeModel.id;
    const unlocked = models.find((m) => !m.locked);
    if (unlocked) return unlocked.id;
    const ranked = models.find((m) => typeof m.rank === 'number' && m.rank === 1);
    return (ranked || models[0]).id;
  }

  public async fetchZrouterModels(forceRefresh = false): Promise<ZrouterModelMeta[]> {
    if (this.zrouterCatalogPromise && !forceRefresh) {
      return this.zrouterCatalogPromise;
    }
    const run = (async () => {
      const startEpoch = this.zrouterAuthEpoch;
      try {
        const res = await fetch(`/api/ai/zrouter/models${forceRefresh ? '?refresh=true' : ''}`, {
          method: 'GET',
          headers: this.getRequestHeaders(),
          credentials: 'include',
        });
        if (startEpoch !== this.zrouterAuthEpoch) {
          return this.state.zrouterModels;
        }
        if (res.status === 401) {
          this.zrouterSessionToken = null;
          this.state = {
            ...this.state,
            zrouterConnected: false,
            zrouterMaskedKey: null,
            zrouterAccount: null,
          };
          this.emit();
          return this.state.zrouterModels;
        }
        if (!res.ok) return this.state.zrouterModels;
        const data = await res.json();
        const models: ZrouterModelMeta[] = Array.isArray(data?.models) ? data.models : [];
        const rawTotal = Number(data?.rawTotalModels) || models.length;
        const nextModel = this.pickNextZrouterModel(models, this.state.zrouterModel);
        if (models.length > 0 && nextModel !== this.state.zrouterModel) {
          persistAiPrefs({
            provider: 'zrouter',
            zrouterModel: nextModel,
          });
        }
        this.state = {
          ...this.state,
          zrouterModel: nextModel,
          zrouterModels: models,
          zrouterRawTotalModels: rawTotal,
          zrouterCatalogSource:
            data?.source === 'live' ? 'live' : data?.source === 'cache' ? 'cache' : 'fallback',
          zrouterCatalogFetchedAt: Number(data?.fetchedAt) || Date.now(),
        };
        this.emit();
        return this.state.zrouterModels;
      } catch {
        return this.state.zrouterModels;
      }
    })().finally(() => {
      if (this.zrouterCatalogPromise === run) {
        this.zrouterCatalogPromise = null;
      }
    });
    this.zrouterCatalogPromise = run;
    return run;
  }

  public async restoreZrouterSession(): Promise<boolean> {
    if (this.zrouterRestorePromise) {
      return this.zrouterRestorePromise;
    }
    const run = (async () => {
      const startEpoch = this.zrouterAuthEpoch;
      const hadTokenAtStart = Boolean(this.zrouterSessionToken);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const res = await fetch('/api/ai/zrouter/status', {
          method: 'GET',
          headers: this.getRequestHeaders(),
          credentials: 'include',
          signal: controller.signal,
        });
        clearTimeout(timer);
        if (startEpoch !== this.zrouterAuthEpoch) {
          return this.state.zrouterConnected;
        }
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 || data?.reason === 'invalid_key' || data?.connected === false) {
          // Never wipe a live session that was created after this restore started
          if (!hadTokenAtStart && this.zrouterSessionToken && this.state.zrouterConnected) {
            return true;
          }
          // If server says no_session purely because a cookie wasn't sent yet while we still hold an active token, keep memory session intact
          if (data?.reason === 'no_session' && this.zrouterSessionToken && this.state.zrouterConnected) {
            return true;
          }
          this.zrouterSessionToken = null;
          if (this.state.zrouterConnected) {
            this.state = {
              ...this.state,
              zrouterConnected: false,
              zrouterMaskedKey: null,
              zrouterAccount: null,
              zrouterModels: [],
              zrouterRawTotalModels: 0,
            };
            this.emit();
          }
          return false;
        }
        if (data?.connected === true) {
          this.applyZrouterSessionToken(data?.sessionToken);
          const hasModelList = Array.isArray(data?.models);
          const models: ZrouterModelMeta[] = hasModelList
            ? data.models
            : this.state.zrouterModels;
          const nextModel = this.pickNextZrouterModel(models, this.state.zrouterModel);
          if (models.length > 0 && nextModel !== this.state.zrouterModel) {
            persistAiPrefs({
              provider: 'zrouter',
              zrouterModel: nextModel,
            });
          }
          this.state = {
            ...this.state,
            provider: 'zrouter',
            zrouterConnected: true,
            zrouterMaskedKey: data?.maskedKey || this.state.zrouterMaskedKey || 'zr_••••',
            zrouterAccount: data?.account || this.state.zrouterAccount,
            zrouterModel: nextModel,
            zrouterModels: models,
            zrouterRawTotalModels:
              Number(data?.rawTotalModels) ||
              (hasModelList ? models.length : this.state.zrouterRawTotalModels),
            ...(data?.catalogSource
              ? {
                  zrouterCatalogSource:
                    data.catalogSource === 'live'
                      ? 'live'
                      : data.catalogSource === 'cache'
                        ? 'cache'
                        : 'fallback',
                }
              : {}),
            ...(data?.catalogFetchedAt ? { zrouterCatalogFetchedAt: Number(data.catalogFetchedAt) } : {}),
          };
          this.emit();
          if (!hasModelList) {
            void this.fetchZrouterModels(false);
          }
          return true;
        }
        return this.state.zrouterConnected;
      } catch {
        clearTimeout(timer);
        return this.state.zrouterConnected;
      }
    })().finally(() => {
      if (this.zrouterRestorePromise === run) {
        this.zrouterRestorePromise = null;
      }
    });
    this.zrouterRestorePromise = run;
    return run;
  }

  public async loginZrouter(apiKey: string): Promise<{
    ok: boolean;
    error?: string;
    account?: ZrouterAccountInfo | null;
    models?: ZrouterModelMeta[];
  }> {
    const cleanKey = (apiKey || '').trim();
    if (!cleanKey) {
      return { ok: false, error: 'Masukkan API key zrouter.dev (zr_...) terlebih dahulu.' };
    }
    try {
      const res = await fetch('/api/ai/zrouter/login', {
        method: 'POST',
        headers: this.getRequestHeaders(),
        credentials: 'include',
        body: JSON.stringify({ apiKey: cleanKey }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        return {
          ok: false,
          error: data?.error || data?.message || 'API key zrouter.dev gagal diverifikasi.',
        };
      }
      this.zrouterAuthEpoch += 1;
      this.applyZrouterSessionToken(data?.sessionToken);
      const account: ZrouterAccountInfo | null = data?.account || null;
      const models: ZrouterModelMeta[] = Array.isArray(data?.models) ? data.models : [];
      const nextModel = this.pickNextZrouterModel(models, this.state.zrouterModel);
      persistAiPrefs({
        provider: 'zrouter',
        zrouterModel: nextModel,
      });
      this.state = {
        ...this.state,
        provider: 'zrouter',
        zrouterConnected: true,
        zrouterMaskedKey: typeof data?.maskedKey === 'string' ? data.maskedKey : 'zr_••••',
        zrouterAccount: account,
        zrouterModel: nextModel,
        zrouterModels: models,
        zrouterRawTotalModels: Number(data?.rawTotalModels) || models.length,
        zrouterCatalogSource:
          data?.catalogSource === 'live' ? 'live' : data?.catalogSource === 'cache' ? 'cache' : 'fallback',
        zrouterCatalogFetchedAt: Number(data?.catalogFetchedAt) || Date.now(),
      };
      this.emit();
      return { ok: true, account, models };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server untuk login zrouter.dev.' };
    }
  }

  public async refreshZrouterStatus(): Promise<{
    ok: boolean;
    account?: ZrouterAccountInfo | null;
    error?: string;
  }> {
    const startEpoch = this.zrouterAuthEpoch;
    try {
      const res = await fetch('/api/ai/zrouter/status', {
        method: 'GET',
        headers: this.getRequestHeaders(),
        credentials: 'include',
      });
      if (startEpoch !== this.zrouterAuthEpoch) {
        return { ok: this.state.zrouterConnected, account: this.state.zrouterAccount };
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || data?.reason === 'invalid_key') {
        this.zrouterSessionToken = null;
        this.state = {
          ...this.state,
          zrouterConnected: false,
          zrouterMaskedKey: null,
          zrouterAccount: null,
          zrouterModels: [],
          zrouterRawTotalModels: 0,
        };
        this.emit();
        return {
          ok: false,
          error: data?.error || data?.message || 'Sesi zrouter.dev berakhir. Silakan login ulang.',
        };
      }
      if (data?.connected === false) {
        const wasConnected = this.state.zrouterConnected;
        this.zrouterSessionToken = null;
        if (wasConnected) {
          this.state = {
            ...this.state,
            zrouterConnected: false,
            zrouterMaskedKey: null,
            zrouterAccount: null,
            zrouterModels: [],
            zrouterRawTotalModels: 0,
          };
          this.emit();
        }
        return {
          ok: false,
          error: wasConnected
            ? 'Sesi zrouter.dev tidak ditemukan. Silakan masuk kembali.'
            : 'Belum login zrouter.dev.',
        };
      }
      this.applyZrouterSessionToken(data?.sessionToken);
      const account: ZrouterAccountInfo | null = data?.account || this.state.zrouterAccount;
      const hasModelList = Array.isArray(data?.models);
      const models: ZrouterModelMeta[] = hasModelList
        ? data.models
        : this.state.zrouterModels;
      const nextModel = this.pickNextZrouterModel(models, this.state.zrouterModel);
      if (models.length > 0 && nextModel !== this.state.zrouterModel) {
        persistAiPrefs({
          provider: 'zrouter',
          zrouterModel: nextModel,
        });
      }
      this.state = {
        ...this.state,
        zrouterConnected: true,
        zrouterMaskedKey: data?.maskedKey || this.state.zrouterMaskedKey,
        zrouterAccount: account,
        zrouterModels: models,
        zrouterRawTotalModels:
          Number(data?.rawTotalModels) ||
          (hasModelList ? models.length : this.state.zrouterRawTotalModels),
        zrouterModel: nextModel,
        ...(data?.catalogFetchedAt ? { zrouterCatalogFetchedAt: Number(data.catalogFetchedAt) } : {}),
      };
      this.emit();
      return { ok: true, account };
    } catch {
      return { ok: false, error: 'Gagal menyegarkan status akun zrouter.dev sementara.' };
    }
  }

  public async fetchZrouterUsage(
    since?: string,
    until?: string
  ): Promise<{ ok: boolean; report?: ZrouterUsageReport; error?: string }> {
    try {
      const qs = new URLSearchParams();
      if (since) qs.set('since', since);
      if (until) qs.set('until', until);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const res = await fetch(`/api/ai/zrouter/usage${suffix}`, {
        method: 'GET',
        headers: this.getRequestHeaders(),
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        // Do not kick the user out of an active login solely because the secondary usage endpoint returned 401.
        return {
          ok: false,
          error: data?.error || data?.message || 'Riwayat pemakaian sementara tidak dapat diakses pada sesi ini.',
        };
      }
      if (!res.ok || data?.status !== true) {
        return { ok: false, error: data?.error || data?.message || 'Gagal memuat laporan pemakaian zrouter.dev.' };
      }
      const report: ZrouterUsageReport = {
        source: data.source === 'live' ? 'live' : 'session',
        note: typeof data.note === 'string' && data.note.trim() ? data.note.trim() : null,
        since: String(data.since || since || ''),
        until: String(data.until || until || ''),
        rows: Array.isArray(data.rows) ? data.rows : [],
        totals: {
          requests: Number(data?.totals?.requests) || 0,
          prompt_tokens: Number(data?.totals?.prompt_tokens) || 0,
          completion_tokens: Number(data?.totals?.completion_tokens) || 0,
          total_tokens: Number(data?.totals?.total_tokens) || 0,
          cost_usd: Number(data?.totals?.cost_usd) || 0,
        },
        checkedAt: Number(data.checkedAt) || Date.now(),
      };
      return { ok: true, report };
    } catch {
      return { ok: false, error: 'Gagal memuat laporan pemakaian zrouter.dev dari server.' };
    }
  }

  public async fetchZrouterCatalog(forceRefresh = false): Promise<{
    ok: boolean;
    models: ZrouterCatalogEntry[];
    workspaceUrl: string;
    error?: string;
  }> {
    try {
      const res = await fetch(`/api/ai/zrouter/catalog${forceRefresh ? '?refresh=true' : ''}`, {
        method: 'GET',
        headers: this.getRequestHeaders(),
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.status !== true) {
        return {
          ok: false,
          models: [],
          workspaceUrl: ZROUTER_WORKSPACE_URL,
          error: data?.message || 'Gagal memuat katalog harga zrouter.dev.',
        };
      }
      return {
        ok: true,
        models: Array.isArray(data.models) ? data.models : [],
        workspaceUrl:
          typeof data.workspaceUrl === 'string' && data.workspaceUrl.startsWith('https://zrouter.dev')
            ? data.workspaceUrl
            : ZROUTER_WORKSPACE_URL,
      };
    } catch {
      return {
        ok: false,
        models: [],
        workspaceUrl: ZROUTER_WORKSPACE_URL,
        error: 'Gagal terhubung ke katalog harga zrouter.dev.',
      };
    }
  }

  public async fetchZrouterTransactions(limit = 20): Promise<{
    ok: boolean;
    items: ZrouterTransactionItem[];
    error?: string;
  }> {
    try {
      const safeLimit = Math.min(100, Math.max(1, Math.round(limit)));
      const res = await fetch(`/api/ai/zrouter/transactions?limit=${safeLimit}`, {
        method: 'GET',
        headers: this.getRequestHeaders(),
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        return {
          ok: false,
          items: [],
          error: data?.message || 'Riwayat transaksi sementara tidak dapat diakses pada sesi ini.',
        };
      }
      if (!res.ok || data?.status !== true) {
        return {
          ok: false,
          items: [],
          error: data?.message || 'Gagal memuat riwayat transaksi zrouter.dev.',
        };
      }
      return {
        ok: true,
        items: Array.isArray(data.items) ? data.items : [],
      };
    } catch {
      return {
        ok: false,
        items: [],
        error: 'Gagal terhubung ke riwayat transaksi zrouter.dev.',
      };
    }
  }

  public async exportZrouterData(params: {
    kind: 'usage' | 'transactions' | 'balances';
    format: 'csv' | 'json';
    since?: string;
    until?: string;
  }): Promise<{ ok: boolean; error?: string }> {
    try {
      const qs = new URLSearchParams({
        kind: params.kind,
        format: params.format,
      });
      if (params.since) qs.set('since', params.since);
      if (params.until) qs.set('until', params.until);
      const res = await fetch(`/api/ai/zrouter/export?${qs.toString()}`, {
        method: 'GET',
        headers: this.getRequestHeaders(),
        credentials: 'include',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return { ok: false, error: data?.message || 'Gagal mengekspor data zrouter.dev.' };
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `zrouter-${params.kind}.${params.format}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Gagal mengunduh ekspor data zrouter.dev.' };
    }
  }

  public async checkZrouterModelHealth(
    modelId: string
  ): Promise<{ ok: boolean; model: string; latencyMs?: number; message: string }> {
    const key = `zrouter:${modelId}`;
    this.setModelHealthEntry(key, {
      status: 'checking',
      message: 'Mengecek...',
      latencyMs: this.state.modelHealth[key]?.latencyMs,
      checkedAt: Date.now(),
    });
    try {
      const res = await fetch('/api/ai/zrouter/check-model', {
        method: 'POST',
        headers: this.getRequestHeaders(),
        credentials: 'include',
        body: JSON.stringify({ model: modelId }),
      });
      const data = await res.json().catch(() => ({}));
      const ok = res.ok && Boolean(data?.ok);
      const latencyMs = Number(data?.latencyMs) || undefined;
      const message = ok ? AI_MODEL_READY_MESSAGE : AI_MODEL_UNREACHABLE_MESSAGE;
      this.setModelHealthEntry(key, {
        status: ok ? 'ok' : 'error',
        message,
        latencyMs,
        checkedAt: Date.now(),
      });
      return { ok, model: String(data?.model || modelId), latencyMs, message };
    } catch {
      this.setModelHealthEntry(key, {
        status: 'error',
        message: AI_MODEL_UNREACHABLE_MESSAGE,
        checkedAt: Date.now(),
      });
      return { ok: false, model: modelId, message: AI_MODEL_UNREACHABLE_MESSAGE };
    }
  }

  public async logoutZrouter(): Promise<void> {
    this.zrouterAuthEpoch += 1;
    const token = this.zrouterSessionToken;
    this.zrouterSessionToken = null;
    persistAiPrefs({
      provider: 'zrouter',
      zrouterModel: this.state.zrouterModel,
    });
    this.state = {
      ...this.state,
      provider: 'zrouter',
      zrouterConnected: false,
      zrouterMaskedKey: null,
      zrouterAccount: null,
      zrouterModels: [],
      zrouterRawTotalModels: 0,
    };
    this.emit();
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'MasterFX',
      };
      if (token) {
        headers['X-Zrouter-Session'] = token;
      }
      await fetch('/api/ai/zrouter/logout', {
        method: 'POST',
        headers,
        credentials: 'include',
      });
    } catch {
      // ignore network errors on logout
    }
  }
}

export const aiConfigService = new AiConfigService();
