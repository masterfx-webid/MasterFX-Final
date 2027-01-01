export const XEMARUX_CONSOLE_URL = 'https://xemarux.com';
export const XEMARUX_DEFAULT_MODEL = 'claude-sonnet-4.5';
export const ZROUTER_CONSOLE_URL = 'https://zrouter.dev';
export const ZROUTER_DEFAULT_MODEL = 'gpt-5.4';
export const AI_MODEL_READY_MESSAGE = 'Online';
export const AI_MODEL_UNREACHABLE_MESSAGE = 'Offline';

export type AiEngineProvider = 'xemarux' | 'zrouter';

/**
 * Formats a token count in Indonesian locale:
 * miliar / juta / ribu
 */
export function formatXemaruxTokens(tokens: number): string {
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

export interface XemaruxModelMeta {
  id: string;
  name: string;
  vendor: string;
  apiType: string;
  tier: string;
  priceInput: number;
  priceOutput: number;
  maxInput: number;
  maxOutput: number;
  free: boolean;
  blurb: string;
  plans?: string[];
  minPlan?: string;
}

export interface XemaruxAccountInfo {
  balanceUsd: number | null;
  rupiah: number | null;
  tokens: number | null;
  usedTokens: number | null;
  limitTokens: number | null;
  rateRp: number | null;
  plan: string;
  planType?: 'free' | 'token' | 'unlimited' | 'unknown';
  email: string;
  username: string;
  hasPaid: boolean;
  allowedModels?: string[];
  checkedAt: number;
}

export interface XemaruxUsageRow {
  model: string;
  resolved: string;
  requests: number;
  prompt_tokens: number;
  completion_tokens: number;
  cost_usd: number;
}

export interface XemaruxUsageReport {
  source: 'live' | 'session';
  note: string | null;
  since: string;
  until: string;
  rows: XemaruxUsageRow[];
  totals: {
    requests: number;
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    cost_usd: number;
  };
  checkedAt: number;
}

export interface ZrouterTokenPlanInfo {
  model: string;
  purchasedTokens: number;
  usedTokens: number;
  remainingTokens: number;
  lockedBonusTokens: number;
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
  maxInput: number;
  maxOutput: number;
  free: boolean;
  blurb: string;
  inActivePlan?: boolean;
  planTokensRemaining?: number;
  planTokensPurchased?: number;
  planTokensUsed?: number;
  planStatus?: string;
}

export interface ZrouterAccountInfo {
  balanceUsd: number | null;
  currency: string;
  tokens: number | null;
  usedTokens: number | null;
  limitTokens: number | null;
  plan: string;
  planType: 'token_plan' | 'payg' | 'hybrid' | 'free';
  tokenPlans: ZrouterTokenPlanInfo[];
  hasPaid: boolean;
  asOf: string | null;
  checkedAt: number;
}

export interface ZrouterUsageRow {
  model: string;
  resolved: string;
  requests: number;
  prompt_tokens: number;
  completion_tokens: number;
  cache_read_tokens?: number;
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
  xemaruxModel: string;
  xemaruxModels: XemaruxModelMeta[];
  xemaruxRawTotalModels: number;
  xemaruxCatalogSource: 'live' | 'cache' | 'fallback';
  xemaruxCatalogFetchedAt: number | null;
  xemaruxConnected: boolean;
  xemaruxMaskedKey: string | null;
  xemaruxAccount: XemaruxAccountInfo | null;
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
  xemaruxModel: string;
  zrouterModel: string;
} {
  const defaults = {
    provider: 'xemarux' as AiEngineProvider,
    xemaruxModel: XEMARUX_DEFAULT_MODEL,
    zrouterModel: ZROUTER_DEFAULT_MODEL,
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(UI_PREF_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const provider: AiEngineProvider = parsed?.provider === 'zrouter' ? 'zrouter' : 'xemarux';
    const loaded = {
      provider,
      xemaruxModel:
        typeof parsed?.xemaruxModel === 'string' && parsed.xemaruxModel.trim()
          ? parsed.xemaruxModel.trim()
          : XEMARUX_DEFAULT_MODEL,
      zrouterModel:
        typeof parsed?.zrouterModel === 'string' && parsed.zrouterModel.trim()
          ? parsed.zrouterModel.trim()
          : ZROUTER_DEFAULT_MODEL,
    };
    const allowedKeys = new Set(['provider', 'xemaruxModel', 'zrouterModel']);
    if (
      (parsed?.provider !== 'xemarux' && parsed?.provider !== 'zrouter') ||
      Object.keys(parsed || {}).some((key) => !allowedKeys.has(key))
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
  xemaruxModel: string;
  zrouterModel: string;
}) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      UI_PREF_STORAGE_KEY,
      JSON.stringify({
        provider: prefs.provider === 'zrouter' ? 'zrouter' : 'xemarux',
        xemaruxModel: prefs.xemaruxModel,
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
  private xemaruxSessionToken: string | null = null;
  private xemaruxCatalogPromise: Promise<XemaruxModelMeta[]> | null = null;
  private xemaruxRestorePromise: Promise<boolean> | null = null;
  private zrouterSessionToken: string | null = null;
  private zrouterCatalogPromise: Promise<ZrouterModelMeta[]> | null = null;
  private zrouterRestorePromise: Promise<boolean> | null = null;

  constructor() {
    const prefs = loadAiPrefs();
    this.state = {
      provider: prefs.provider,
      modelHealth: {},
      xemaruxModel: prefs.xemaruxModel,
      xemaruxModels: [],
      xemaruxRawTotalModels: 0,
      xemaruxCatalogSource: 'fallback',
      xemaruxCatalogFetchedAt: null,
      xemaruxConnected: false,
      xemaruxMaskedKey: null,
      xemaruxAccount: null,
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
      void this.restoreXemaruxSession();
      void this.restoreZrouterSession();
    }
  }

  public getState(): AiConfigState {
    return this.state;
  }

  public hasActiveAiSession(): boolean {
    return this.state.provider === 'zrouter'
      ? Boolean(this.state.zrouterConnected)
      : Boolean(this.state.xemaruxConnected);
  }

  public getActiveProviderAndModel(): {
    provider: AiEngineProvider;
    model: string;
    connected: boolean;
  } {
    if (this.state.provider === 'zrouter') {
      return {
        provider: 'zrouter',
        model: this.state.zrouterModel || ZROUTER_DEFAULT_MODEL,
        connected: Boolean(this.state.zrouterConnected),
      };
    }
    return {
      provider: 'xemarux',
      model: this.state.xemaruxModel || XEMARUX_DEFAULT_MODEL,
      connected: Boolean(this.state.xemaruxConnected),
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
      'X-MasterFX-AI-Provider': this.state.provider,
      'X-Xemarux-Model': this.state.xemaruxModel || XEMARUX_DEFAULT_MODEL,
      'X-Zrouter-Model': this.state.zrouterModel || ZROUTER_DEFAULT_MODEL,
      ...extra,
    };
    if (this.xemaruxSessionToken) {
      headers['X-Xemarux-Session'] = this.xemaruxSessionToken;
    }
    if (this.zrouterSessionToken) {
      headers['X-Zrouter-Session'] = this.zrouterSessionToken;
    }
    return headers;
  }

  public setProvider(provider: AiEngineProvider): AiConfigState {
    const next: AiEngineProvider = provider === 'zrouter' ? 'zrouter' : 'xemarux';
    persistAiPrefs({
      provider: next,
      xemaruxModel: this.state.xemaruxModel,
      zrouterModel: this.state.zrouterModel,
    });
    if (this.state.provider !== next) {
      this.state = { ...this.state, provider: next };
      this.emit();
    }
    if (next === 'zrouter' && !this.state.zrouterConnected) {
      void this.restoreZrouterSession();
    } else if (next === 'xemarux' && !this.state.xemaruxConnected) {
      void this.restoreXemaruxSession();
    }
    return this.state;
  }

  public setXemaruxModel(modelId: string): { ok: boolean; state: AiConfigState } {
    const clean = (modelId || '').trim() || XEMARUX_DEFAULT_MODEL;
    persistAiPrefs({
      provider: this.state.provider,
      xemaruxModel: clean,
      zrouterModel: this.state.zrouterModel,
    });
    this.state = {
      ...this.state,
      xemaruxModel: clean,
    };
    this.emit();
    return { ok: true, state: this.state };
  }

  public setZrouterModel(modelId: string): { ok: boolean; state: AiConfigState } {
    const clean = (modelId || '').trim() || ZROUTER_DEFAULT_MODEL;
    persistAiPrefs({
      provider: this.state.provider,
      xemaruxModel: this.state.xemaruxModel,
      zrouterModel: clean,
    });
    this.state = {
      ...this.state,
      zrouterModel: clean,
    };
    this.emit();
    return { ok: true, state: this.state };
  }

  public applyXemaruxSessionToken(token: string | null | undefined) {
    if (typeof token === 'string' && token.startsWith('xrx1.')) {
      this.xemaruxSessionToken = token;
    }
  }

  public applyXemaruxAccount(account: XemaruxAccountInfo | null | undefined) {
    if (!account || typeof account !== 'object') return;
    this.state = {
      ...this.state,
      xemaruxAccount: account,
    };
    this.emit();
  }

  public recordXemaruxCompletionMetadata(params: {
    model: string;
    latencyMs?: number;
    switchToModel?: boolean;
  }) {
    const modelId = (params.model || '').trim();
    if (!modelId) return;
    const nextHealth = { ...this.state.modelHealth };
    nextHealth[`xemarux:${modelId}`] = {
      status: 'ok',
      latencyMs: params.latencyMs,
      checkedAt: Date.now(),
      message: AI_MODEL_READY_MESSAGE,
    };
    this.state = {
      ...this.state,
      modelHealth: nextHealth,
      ...(params.switchToModel ? { xemaruxModel: modelId } : {}),
    };
    if (params.switchToModel) {
      persistAiPrefs({
        provider: this.state.provider,
        xemaruxModel: modelId,
        zrouterModel: this.state.zrouterModel,
      });
    }
    this.emit();
  }

  private pickNextXemaruxModel(models: XemaruxModelMeta[], current: string): string {
    if (models.length === 0) return current || XEMARUX_DEFAULT_MODEL;
    if (current && models.some((m) => m.id === current)) return current;
    const balanced = models.find((m) => m.tier === 'balanced');
    return (balanced || models[0]).id;
  }

  public async fetchXemaruxModels(forceRefresh = false): Promise<XemaruxModelMeta[]> {
    if (this.xemaruxCatalogPromise && !forceRefresh) {
      return this.xemaruxCatalogPromise;
    }
    const run = (async () => {
      try {
        const res = await fetch(`/api/ai/xemarux/models${forceRefresh ? '?refresh=true' : ''}`, {
          method: 'GET',
          headers: this.getRequestHeaders(),
          credentials: 'include',
        });
        if (res.status === 401) {
          this.xemaruxSessionToken = null;
          this.state = {
            ...this.state,
            xemaruxConnected: false,
            xemaruxMaskedKey: null,
            xemaruxAccount: null,
          };
          this.emit();
          return this.state.xemaruxModels;
        }
        if (!res.ok) return this.state.xemaruxModels;
        const data = await res.json();
        const models: XemaruxModelMeta[] = Array.isArray(data?.models) ? data.models : [];
        const rawTotal = Number(data?.rawTotalModels) || models.length;
        const nextModel = this.pickNextXemaruxModel(models, this.state.xemaruxModel);
        if (models.length > 0 && nextModel !== this.state.xemaruxModel) {
          persistAiPrefs({
            provider: this.state.provider,
            xemaruxModel: nextModel,
            zrouterModel: this.state.zrouterModel,
          });
        }
        this.state = {
          ...this.state,
          xemaruxModel: nextModel,
          xemaruxModels: models,
          xemaruxRawTotalModels: rawTotal,
          xemaruxCatalogSource:
            data?.source === 'live' ? 'live' : data?.source === 'cache' ? 'cache' : 'fallback',
          xemaruxCatalogFetchedAt: Number(data?.fetchedAt) || Date.now(),
        };
        this.emit();
        return this.state.xemaruxModels;
      } catch {
        return this.state.xemaruxModels;
      }
    })().finally(() => {
      if (this.xemaruxCatalogPromise === run) {
        this.xemaruxCatalogPromise = null;
      }
    });
    this.xemaruxCatalogPromise = run;
    return run;
  }

  public async restoreXemaruxSession(): Promise<boolean> {
    if (this.xemaruxRestorePromise) {
      return this.xemaruxRestorePromise;
    }
    const run = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const res = await fetch('/api/ai/xemarux/status', {
          method: 'GET',
          headers: this.getRequestHeaders(),
          credentials: 'include',
          signal: controller.signal,
        });
        clearTimeout(timer);
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 || data?.reason === 'invalid_key') {
          this.xemaruxSessionToken = null;
          if (this.state.xemaruxConnected) {
            this.state = {
              ...this.state,
              xemaruxConnected: false,
              xemaruxMaskedKey: null,
              xemaruxAccount: null,
              xemaruxModels: [],
              xemaruxRawTotalModels: 0,
            };
            this.emit();
          }
          return false;
        }
        if (data?.connected === true) {
          this.applyXemaruxSessionToken(data?.sessionToken);
          const hasModelList = Array.isArray(data?.models);
          const models: XemaruxModelMeta[] = hasModelList
            ? data.models
            : this.state.xemaruxModels;
          const nextModel = this.pickNextXemaruxModel(models, this.state.xemaruxModel);
          if (models.length > 0 && nextModel !== this.state.xemaruxModel) {
            persistAiPrefs({
              provider: this.state.provider,
              xemaruxModel: nextModel,
              zrouterModel: this.state.zrouterModel,
            });
          }
          this.state = {
            ...this.state,
            xemaruxConnected: true,
            xemaruxMaskedKey: data?.maskedKey || this.state.xemaruxMaskedKey || 'sk-xrx-••••',
            xemaruxAccount: data?.account || this.state.xemaruxAccount,
            xemaruxModel: nextModel,
            xemaruxModels: models,
            xemaruxRawTotalModels:
              Number(data?.rawTotalModels) ||
              (hasModelList ? models.length : this.state.xemaruxRawTotalModels),
            ...(data?.catalogSource
              ? {
                  xemaruxCatalogSource:
                    data.catalogSource === 'live'
                      ? 'live'
                      : data.catalogSource === 'cache'
                        ? 'cache'
                        : 'fallback',
                }
              : {}),
            ...(data?.catalogFetchedAt ? { xemaruxCatalogFetchedAt: Number(data.catalogFetchedAt) } : {}),
          };
          this.emit();
          if (!hasModelList) {
            void this.fetchXemaruxModels(false);
          }
          return true;
        }
        return this.state.xemaruxConnected;
      } catch {
        clearTimeout(timer);
        return this.state.xemaruxConnected;
      }
    })().finally(() => {
      if (this.xemaruxRestorePromise === run) {
        this.xemaruxRestorePromise = null;
      }
    });
    this.xemaruxRestorePromise = run;
    return run;
  }

  public async loginXemarux(apiKey: string): Promise<{
    ok: boolean;
    error?: string;
    account?: XemaruxAccountInfo | null;
    models?: XemaruxModelMeta[];
  }> {
    const cleanKey = (apiKey || '').trim();
    if (!cleanKey) {
      return { ok: false, error: 'Masukkan API key XemaruX terlebih dahulu.' };
    }
    try {
      const res = await fetch('/api/ai/xemarux/login', {
        method: 'POST',
        headers: this.getRequestHeaders(),
        credentials: 'include',
        body: JSON.stringify({ apiKey: cleanKey }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        return {
          ok: false,
          error: data?.error || data?.message || 'API key XemaruX gagal diverifikasi.',
        };
      }
      this.applyXemaruxSessionToken(data?.sessionToken);
      const account: XemaruxAccountInfo | null = data?.account || null;
      const models: XemaruxModelMeta[] = Array.isArray(data?.models) ? data.models : [];
      const nextModel = this.pickNextXemaruxModel(models, this.state.xemaruxModel);
      persistAiPrefs({
        provider: 'xemarux',
        xemaruxModel: nextModel,
        zrouterModel: this.state.zrouterModel,
      });
      this.state = {
        ...this.state,
        provider: 'xemarux',
        xemaruxConnected: true,
        xemaruxMaskedKey: typeof data?.maskedKey === 'string' ? data.maskedKey : 'sk-xrx-••••',
        xemaruxAccount: account,
        xemaruxModel: nextModel,
        xemaruxModels: models,
        xemaruxRawTotalModels: Number(data?.rawTotalModels) || models.length,
        xemaruxCatalogSource:
          data?.catalogSource === 'live' ? 'live' : data?.catalogSource === 'cache' ? 'cache' : 'fallback',
        xemaruxCatalogFetchedAt: Number(data?.catalogFetchedAt) || Date.now(),
      };
      this.emit();
      return { ok: true, account, models };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server untuk login XemaruX.' };
    }
  }

  public async refreshXemaruxStatus(): Promise<{
    ok: boolean;
    account?: XemaruxAccountInfo | null;
    error?: string;
  }> {
    try {
      const res = await fetch('/api/ai/xemarux/status', {
        method: 'GET',
        headers: this.getRequestHeaders(),
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || data?.reason === 'invalid_key') {
        this.xemaruxSessionToken = null;
        this.state = {
          ...this.state,
          xemaruxConnected: false,
          xemaruxMaskedKey: null,
          xemaruxAccount: null,
          xemaruxModels: [],
          xemaruxRawTotalModels: 0,
        };
        this.emit();
        return {
          ok: false,
          error: data?.error || data?.message || 'Sesi XemaruX berakhir. Silakan login ulang.',
        };
      }
      if (data?.connected === false) {
        return {
          ok: false,
          error: this.state.xemaruxConnected
            ? 'Sesi XemaruX tidak ditemukan. Silakan masuk kembali.'
            : 'Belum login XemaruX.',
        };
      }
      this.applyXemaruxSessionToken(data?.sessionToken);
      const account: XemaruxAccountInfo | null = data?.account || this.state.xemaruxAccount;
      const hasModelList = Array.isArray(data?.models);
      const models: XemaruxModelMeta[] = hasModelList
        ? data.models
        : this.state.xemaruxModels;
      const nextModel = this.pickNextXemaruxModel(models, this.state.xemaruxModel);
      if (models.length > 0 && nextModel !== this.state.xemaruxModel) {
        persistAiPrefs({
          provider: this.state.provider,
          xemaruxModel: nextModel,
          zrouterModel: this.state.zrouterModel,
        });
      }
      this.state = {
        ...this.state,
        xemaruxConnected: true,
        xemaruxMaskedKey: data?.maskedKey || this.state.xemaruxMaskedKey,
        xemaruxAccount: account,
        xemaruxModels: models,
        xemaruxRawTotalModels:
          Number(data?.rawTotalModels) ||
          (hasModelList ? models.length : this.state.xemaruxRawTotalModels),
        xemaruxModel: nextModel,
        ...(data?.catalogFetchedAt ? { xemaruxCatalogFetchedAt: Number(data.catalogFetchedAt) } : {}),
      };
      this.emit();
      return { ok: true, account };
    } catch {
      return { ok: false, error: 'Gagal menyegarkan status akun XemaruX sementara.' };
    }
  }

  public async fetchXemaruxUsage(
    since?: string,
    until?: string
  ): Promise<{ ok: boolean; report?: XemaruxUsageReport; error?: string }> {
    try {
      const qs = new URLSearchParams();
      if (since) qs.set('since', since);
      if (until) qs.set('until', until);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const res = await fetch(`/api/ai/xemarux/usage${suffix}`, {
        method: 'GET',
        headers: this.getRequestHeaders(),
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        return { ok: false, error: data?.error || data?.message || 'Sesi XemaruX berakhir. Silakan login ulang.' };
      }
      if (!res.ok || data?.status !== true) {
        return { ok: false, error: data?.error || data?.message || 'Gagal memuat laporan pemakaian XemaruX.' };
      }
      const report: XemaruxUsageReport = {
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
      return { ok: false, error: 'Gagal memuat laporan pemakaian XemaruX dari server.' };
    }
  }

  public async checkXemaruxModelHealth(
    modelId: string
  ): Promise<{ ok: boolean; model: string; latencyMs?: number; message: string; error?: string }> {
    const key = `xemarux:${modelId}`;
    this.setModelHealthEntry(key, {
      status: 'checking',
      message: 'Mengecek...',
      latencyMs: this.state.modelHealth[key]?.latencyMs,
      checkedAt: Date.now(),
    });
    try {
      const res = await fetch('/api/ai/xemarux/check-model', {
        method: 'POST',
        headers: this.getRequestHeaders(),
        credentials: 'include',
        body: JSON.stringify({ model: modelId }),
      });
      const data = await res.json().catch(() => ({}));
      const ok = res.ok && Boolean(data?.ok);
      const latencyMs = Number(data?.latencyMs) || undefined;
      const error =
        !ok && typeof (data?.error || data?.message) === 'string' && String(data?.error || data?.message).trim() !== AI_MODEL_UNREACHABLE_MESSAGE
          ? String(data?.error || data?.message).trim()
          : undefined;
      const message = ok ? AI_MODEL_READY_MESSAGE : AI_MODEL_UNREACHABLE_MESSAGE;
      this.setModelHealthEntry(key, {
        status: ok ? 'ok' : 'error',
        message,
        latencyMs,
        checkedAt: Date.now(),
      });
      return { ok, model: String(data?.model || modelId), latencyMs, message, error };
    } catch {
      this.setModelHealthEntry(key, {
        status: 'error',
        message: AI_MODEL_UNREACHABLE_MESSAGE,
        checkedAt: Date.now(),
      });
      return {
        ok: false,
        model: modelId,
        message: AI_MODEL_UNREACHABLE_MESSAGE,
        error: 'Gagal terhubung ke server untuk memverifikasi model.',
      };
    }
  }

  public async logoutXemarux(): Promise<void> {
    const token = this.xemaruxSessionToken;
    this.xemaruxSessionToken = null;
    persistAiPrefs({
      provider: this.state.provider,
      xemaruxModel: this.state.xemaruxModel,
      zrouterModel: this.state.zrouterModel,
    });
    this.state = {
      ...this.state,
      xemaruxConnected: false,
      xemaruxMaskedKey: null,
      xemaruxAccount: null,
      xemaruxModels: [],
      xemaruxRawTotalModels: 0,
    };
    this.emit();
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'MasterFX',
      };
      if (token) {
        headers['X-Xemarux-Session'] = token;
      }
      await fetch('/api/ai/xemarux/logout', {
        method: 'POST',
        headers,
        credentials: 'include',
      });
    } catch {
      // ignore network errors on logout
    }
  }

  public applyZrouterSessionToken(token: string | null | undefined) {
    if (typeof token === 'string' && token.startsWith('zrt1.')) {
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
        provider: this.state.provider,
        xemaruxModel: this.state.xemaruxModel,
        zrouterModel: modelId,
      });
    }
    this.emit();
  }

  private pickNextZrouterModel(models: ZrouterModelMeta[], current: string): string {
    if (models.length === 0) return current || ZROUTER_DEFAULT_MODEL;
    if (current && models.some((m) => m.id === current)) return current;
    const activePlanModel = models.find((m) => m.inActivePlan);
    if (activePlanModel) return activePlanModel.id;
    const balanced = models.find((m) => m.tier === 'balanced');
    return (balanced || models[0]).id;
  }

  public async fetchZrouterModels(forceRefresh = false): Promise<ZrouterModelMeta[]> {
    if (this.zrouterCatalogPromise && !forceRefresh) {
      return this.zrouterCatalogPromise;
    }
    const run = (async () => {
      try {
        const res = await fetch(`/api/ai/zrouter/models${forceRefresh ? '?refresh=true' : ''}`, {
          method: 'GET',
          headers: this.getRequestHeaders(),
          credentials: 'include',
        });
        if (res.status === 401) {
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
          return this.state.zrouterModels;
        }
        if (!res.ok) return this.state.zrouterModels;
        const data = await res.json();
        const models: ZrouterModelMeta[] = Array.isArray(data?.models) ? data.models : [];
        const rawTotal = Number(data?.rawTotalModels) || models.length;
        const nextModel = this.pickNextZrouterModel(models, this.state.zrouterModel);
        if (models.length > 0 && nextModel !== this.state.zrouterModel) {
          persistAiPrefs({
            provider: this.state.provider,
            xemaruxModel: this.state.xemaruxModel,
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
          ...(data?.account ? { zrouterAccount: data.account } : {}),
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
      for (let attempt = 0; attempt < 2; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12_000);
        try {
          const res = await fetch('/api/ai/zrouter/status', {
            method: 'GET',
            headers: this.getRequestHeaders(),
            credentials: 'include',
            signal: controller.signal,
          });
          clearTimeout(timer);
          const data = await res.json().catch(() => ({}));
          if (res.status === 401 || data?.reason === 'invalid_key') {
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
                provider: this.state.provider,
                xemaruxModel: this.state.xemaruxModel,
                zrouterModel: nextModel,
              });
            }
            this.state = {
              ...this.state,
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
          // Server explicitly responded with no session cookie/token
          if (res.ok && data?.connected === false) {
            return this.state.zrouterConnected;
          }
        } catch {
          clearTimeout(timer);
        }
        if (attempt === 0) {
          await new Promise((r) => setTimeout(r, 600));
        }
      }
      return this.state.zrouterConnected;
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
      return { ok: false, error: 'Masukkan API key ZRouter terlebih dahulu.' };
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
          error: data?.error || data?.message || 'API key ZRouter gagal diverifikasi.',
        };
      }
      this.applyZrouterSessionToken(data?.sessionToken);
      const account: ZrouterAccountInfo | null = data?.account || null;
      const models: ZrouterModelMeta[] = Array.isArray(data?.models) ? data.models : [];
      const nextModel = this.pickNextZrouterModel(models, this.state.zrouterModel);
      persistAiPrefs({
        provider: 'zrouter',
        xemaruxModel: this.state.xemaruxModel,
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
      return { ok: false, error: 'Gagal terhubung ke server untuk login ZRouter.' };
    }
  }

  public async refreshZrouterStatus(): Promise<{
    ok: boolean;
    account?: ZrouterAccountInfo | null;
    error?: string;
  }> {
    try {
      const res = await fetch('/api/ai/zrouter/status', {
        method: 'GET',
        headers: this.getRequestHeaders(),
        credentials: 'include',
      });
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
          error: data?.error || data?.message || 'Sesi ZRouter berakhir. Silakan login ulang.',
        };
      }
      if (data?.connected === false) {
        return {
          ok: false,
          error: this.state.zrouterConnected
            ? 'Sesi ZRouter tidak ditemukan. Silakan masuk kembali.'
            : 'Belum login ZRouter.',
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
          provider: this.state.provider,
          xemaruxModel: this.state.xemaruxModel,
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
      return { ok: false, error: 'Gagal menyegarkan status akun ZRouter sementara.' };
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
        return { ok: false, error: data?.error || data?.message || 'Sesi ZRouter berakhir. Silakan login ulang.' };
      }
      if (!res.ok || data?.status !== true) {
        return { ok: false, error: data?.error || data?.message || 'Gagal memuat laporan pemakaian ZRouter.' };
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
      return { ok: false, error: 'Gagal memuat laporan pemakaian ZRouter dari server.' };
    }
  }

  public async checkZrouterModelHealth(
    modelId: string
  ): Promise<{ ok: boolean; model: string; latencyMs?: number; message: string; error?: string }> {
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
      const error =
        !ok && typeof (data?.error || data?.message) === 'string' && String(data?.error || data?.message).trim() !== AI_MODEL_UNREACHABLE_MESSAGE
          ? String(data?.error || data?.message).trim()
          : undefined;
      const message = ok ? AI_MODEL_READY_MESSAGE : AI_MODEL_UNREACHABLE_MESSAGE;
      this.setModelHealthEntry(key, {
        status: ok ? 'ok' : 'error',
        message,
        latencyMs,
        checkedAt: Date.now(),
      });
      return { ok, model: String(data?.model || modelId), latencyMs, message, error };
    } catch {
      this.setModelHealthEntry(key, {
        status: 'error',
        message: AI_MODEL_UNREACHABLE_MESSAGE,
        checkedAt: Date.now(),
      });
      return {
        ok: false,
        model: modelId,
        message: AI_MODEL_UNREACHABLE_MESSAGE,
        error: 'Gagal terhubung ke server untuk memverifikasi model ZRouter.',
      };
    }
  }

  public async logoutZrouter(): Promise<void> {
    const token = this.zrouterSessionToken;
    this.zrouterSessionToken = null;
    persistAiPrefs({
      provider: this.state.provider,
      xemaruxModel: this.state.xemaruxModel,
      zrouterModel: this.state.zrouterModel,
    });
    this.state = {
      ...this.state,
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
