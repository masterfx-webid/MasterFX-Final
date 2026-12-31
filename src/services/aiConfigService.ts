export const DEATCODE_CONSOLE_URL = 'https://console.deatcode.com';
export const DEATCODE_DEFAULT_MODEL = 'claude-sonnet-4.6';
export const XEMARUX_CONSOLE_URL = 'https://xemarux.com';
export const XEMARUX_DEFAULT_MODEL = 'claude-sonnet-5.5';
export const AI_MODEL_READY_MESSAGE = 'Online';
export const AI_MODEL_UNREACHABLE_MESSAGE = 'Offline';

export type AiEngineProvider = 'deatcode' | 'xemarux';

export interface DeatcodeModelMeta {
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
}

export const DEATCODE_RUPIAH_PER_MILLION_TOKENS = 3300;

/**
 * Formats a token count identically to console.deatcode.com:
 * miliar / juta / ribu (Indonesian locale)
 */
export function formatDeatcodeTokens(tokens: number): string {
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

export function calcDeatcodeTokensFromUsd(balanceUsd: number, rateRp = 1000): number {
  const safeRate = Number.isFinite(rateRp) && rateRp > 0 ? rateRp : 1000;
  return Math.max(0, Number(balanceUsd) || 0) * ((safeRate / DEATCODE_RUPIAH_PER_MILLION_TOKENS) * 1_000_000);
}

export function formatDeatcodeTokensFromUsd(balanceUsd: number, rateRp = 1000): string {
  return `${formatDeatcodeTokens(calcDeatcodeTokensFromUsd(balanceUsd, rateRp))} token`;
}

export interface DeatcodeBalanceInfo {
  balanceUsd: number;
  rupiah: number;
  tokens: number;
  rateRp: number;
  plan: string;
  hasPaid: boolean;
  checkedAt: number;
}

export interface DeatcodeTokscaleRow {
  model: string;
  resolved: string;
  requests: number;
  prompt_tokens: number;
  completion_tokens: number;
  cost_usd: number;
}

export interface DeatcodeTokscaleReport {
  source: 'live' | 'session';
  note: string | null;
  since: string;
  until: string;
  rateRp: number;
  tokensPerUsd: number;
  rows: DeatcodeTokscaleRow[];
  totals: {
    requests: number;
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    cost_usd: number;
    saldo_tokens: number;
  };
  checkedAt: number;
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
}

export interface XemaruxAccountInfo {
  balanceUsd: number | null;
  rupiah: number | null;
  tokens: number | null;
  usedTokens: number | null;
  limitTokens: number | null;
  rateRp: number | null;
  plan: string;
  email: string;
  username: string;
  hasPaid: boolean;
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
  deatcodeModel: string;
  deatcodeModels: DeatcodeModelMeta[];
  deatcodeCatalogSource: 'live' | 'cache' | 'fallback';
  deatcodeCatalogFetchedAt: number | null;
  deatcodeRateRp: number;
  deatcodeConnected: boolean;
  deatcodeMaskedKey: string | null;
  deatcodeBalance: DeatcodeBalanceInfo | null;
  xemaruxModel: string;
  xemaruxModels: XemaruxModelMeta[];
  xemaruxCatalogSource: 'live' | 'cache' | 'fallback';
  xemaruxCatalogFetchedAt: number | null;
  xemaruxConnected: boolean;
  xemaruxMaskedKey: string | null;
  xemaruxAccount: XemaruxAccountInfo | null;
}

function loadAiPrefs(): {
  provider: AiEngineProvider;
  deatcodeModel: string;
  xemaruxModel: string;
} {
  const defaults = {
    provider: 'deatcode' as AiEngineProvider,
    deatcodeModel: DEATCODE_DEFAULT_MODEL,
    xemaruxModel: XEMARUX_DEFAULT_MODEL,
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(UI_PREF_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const provider: AiEngineProvider =
      parsed?.provider === 'xemarux' ? 'xemarux' : 'deatcode';
    const loaded = {
      provider,
      deatcodeModel:
        typeof parsed?.deatcodeModel === 'string' && parsed.deatcodeModel.trim()
          ? parsed.deatcodeModel.trim()
          : DEATCODE_DEFAULT_MODEL,
      xemaruxModel:
        typeof parsed?.xemaruxModel === 'string' && parsed.xemaruxModel.trim()
          ? parsed.xemaruxModel.trim()
          : XEMARUX_DEFAULT_MODEL,
    };
    if (parsed?.provider !== 'deatcode' && parsed?.provider !== 'xemarux') {
      persistAiPrefs(loaded);
    }
    return loaded;
  } catch {
    return defaults;
  }
}

function persistAiPrefs(prefs: {
  provider: AiEngineProvider;
  deatcodeModel: string;
  xemaruxModel: string;
}) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      UI_PREF_STORAGE_KEY,
      JSON.stringify({
        provider: prefs.provider,
        deatcodeModel: prefs.deatcodeModel,
        xemaruxModel: prefs.xemaruxModel,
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
  // Opaque encrypted session tokens kept strictly in JS memory (never written to localStorage/sessionStorage).
  // Long-lived persistence across refreshes & Workers isolates uses the server's HttpOnly AES-256-GCM cookie.
  private deatcodeSessionToken: string | null = null;
  private deatcodeCatalogPromise: Promise<DeatcodeModelMeta[]> | null = null;
  private deatcodeRestorePromise: Promise<boolean> | null = null;
  private xemaruxSessionToken: string | null = null;
  private xemaruxCatalogPromise: Promise<XemaruxModelMeta[]> | null = null;
  private xemaruxRestorePromise: Promise<boolean> | null = null;

  constructor() {
    const prefs = loadAiPrefs();
    this.state = {
      provider: prefs.provider,
      modelHealth: {},
      deatcodeModel: prefs.deatcodeModel,
      deatcodeModels: [],
      deatcodeCatalogSource: 'fallback',
      deatcodeCatalogFetchedAt: null,
      deatcodeRateRp: 1000,
      deatcodeConnected: false,
      deatcodeMaskedKey: null,
      deatcodeBalance: null,
      xemaruxModel: prefs.xemaruxModel,
      xemaruxModels: [],
      xemaruxCatalogSource: 'fallback',
      xemaruxCatalogFetchedAt: null,
      xemaruxConnected: false,
      xemaruxMaskedKey: null,
      xemaruxAccount: null,
    };

    if (typeof window !== 'undefined') {
      void this.restoreDeatcodeSession();
      void this.restoreXemaruxSession();
    }
  }

  public getState(): AiConfigState {
    return this.state;
  }

  public hasActiveAiSession(): boolean {
    return Boolean(this.state.deatcodeConnected || this.state.xemaruxConnected);
  }

  public getActiveProviderAndModel(): {
    provider: AiEngineProvider;
    model: string;
    connected: boolean;
  } {
    if (this.state.provider === 'xemarux' && this.state.xemaruxConnected) {
      return {
        provider: 'xemarux',
        model: this.state.xemaruxModel || XEMARUX_DEFAULT_MODEL,
        connected: true,
      };
    }
    if (this.state.provider === 'deatcode' && this.state.deatcodeConnected) {
      return {
        provider: 'deatcode',
        model: this.state.deatcodeModel || DEATCODE_DEFAULT_MODEL,
        connected: true,
      };
    }
    if (this.state.deatcodeConnected) {
      return {
        provider: 'deatcode',
        model: this.state.deatcodeModel || DEATCODE_DEFAULT_MODEL,
        connected: true,
      };
    }
    if (this.state.xemaruxConnected) {
      return {
        provider: 'xemarux',
        model: this.state.xemaruxModel || XEMARUX_DEFAULT_MODEL,
        connected: true,
      };
    }
    return {
      provider: this.state.provider,
      model:
        this.state.provider === 'xemarux'
          ? this.state.xemaruxModel || XEMARUX_DEFAULT_MODEL
          : this.state.deatcodeModel || DEATCODE_DEFAULT_MODEL,
      connected: false,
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
    const provider: AiEngineProvider =
      this.state.provider === 'xemarux' ? 'xemarux' : 'deatcode';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'MasterFX',
      'X-MasterFX-AI-Provider': provider,
      'X-Deatcode-Model': this.state.deatcodeModel || DEATCODE_DEFAULT_MODEL,
      'X-Xemarux-Model': this.state.xemaruxModel || XEMARUX_DEFAULT_MODEL,
      ...extra,
    };
    if (this.deatcodeSessionToken) {
      headers['X-Deatcode-Session'] = this.deatcodeSessionToken;
    }
    if (this.xemaruxSessionToken) {
      headers['X-Xemarux-Session'] = this.xemaruxSessionToken;
    }
    return headers;
  }

  public setProvider(provider: AiEngineProvider): AiConfigState {
    const nextProvider: AiEngineProvider =
      provider === 'xemarux' ? 'xemarux' : 'deatcode';
    persistAiPrefs({
      provider: nextProvider,
      deatcodeModel: this.state.deatcodeModel,
      xemaruxModel: this.state.xemaruxModel,
    });
    this.state = {
      ...this.state,
      provider: nextProvider,
    };
    this.emit();
    return this.state;
  }

  public setDeatcodeModel(modelId: string): { ok: boolean; state: AiConfigState } {
    const clean = (modelId || '').trim() || DEATCODE_DEFAULT_MODEL;
    persistAiPrefs({
      provider: this.state.provider,
      deatcodeModel: clean,
      xemaruxModel: this.state.xemaruxModel,
    });
    this.state = {
      ...this.state,
      deatcodeModel: clean,
    };
    this.emit();
    return { ok: true, state: this.state };
  }

  public setXemaruxModel(modelId: string): { ok: boolean; state: AiConfigState } {
    const clean = (modelId || '').trim() || XEMARUX_DEFAULT_MODEL;
    persistAiPrefs({
      provider: this.state.provider,
      deatcodeModel: this.state.deatcodeModel,
      xemaruxModel: clean,
    });
    this.state = {
      ...this.state,
      xemaruxModel: clean,
    };
    this.emit();
    return { ok: true, state: this.state };
  }

  public applyDeatcodeSessionToken(token: string | null | undefined) {
    if (typeof token === 'string' && token.startsWith('dc1.')) {
      this.deatcodeSessionToken = token;
    }
  }

  public applyDeatcodeBalance(balance: DeatcodeBalanceInfo | null | undefined) {
    if (!balance || typeof balance !== 'object') return;
    this.state = {
      ...this.state,
      deatcodeBalance: balance,
    };
    this.emit();
  }

  public recordDeatcodeCompletionMetadata(params: {
    model: string;
    latencyMs?: number;
    switchToModel?: boolean;
  }) {
    const modelId = (params.model || '').trim();
    if (!modelId) return;
    const nextHealth = { ...this.state.modelHealth };
    nextHealth[`deatcode:${modelId}`] = {
      status: 'ok',
      latencyMs: params.latencyMs,
      checkedAt: Date.now(),
      message: AI_MODEL_READY_MESSAGE,
    };
    this.state = {
      ...this.state,
      modelHealth: nextHealth,
      ...(params.switchToModel ? { deatcodeModel: modelId } : {}),
    };
    if (params.switchToModel) {
      persistAiPrefs({
        provider: this.state.provider,
        deatcodeModel: modelId,
        xemaruxModel: this.state.xemaruxModel,
      });
    }
    this.emit();
  }

  public async fetchDeatcodeModels(forceRefresh = false): Promise<DeatcodeModelMeta[]> {
    if (this.deatcodeCatalogPromise && !forceRefresh) {
      return this.deatcodeCatalogPromise;
    }
    const run = (async () => {
      try {
        const res = await fetch(`/api/ai/deatcode/models${forceRefresh ? '?refresh=true' : ''}`, {
          method: 'GET',
          headers: this.getRequestHeaders(),
          credentials: 'include',
        });
        if (!res.ok) return this.state.deatcodeModels;
        const data = await res.json();
        const models: DeatcodeModelMeta[] = Array.isArray(data?.models) ? data.models : [];
        let nextModel = this.state.deatcodeModel;
        if (models.length > 0 && !models.some((m) => m.id === nextModel)) {
          const balanced = models.find((m) => m.tier === 'balanced');
          nextModel = (balanced || models[0]).id;
          persistAiPrefs({
            provider: this.state.provider,
            deatcodeModel: nextModel,
            xemaruxModel: this.state.xemaruxModel,
          });
        }
        this.state = {
          ...this.state,
          deatcodeModel: nextModel,
          deatcodeModels: models.length > 0 ? models : this.state.deatcodeModels,
          deatcodeCatalogSource:
            data?.source === 'live' ? 'live' : data?.source === 'cache' ? 'cache' : 'fallback',
          deatcodeCatalogFetchedAt: Number(data?.fetchedAt) || Date.now(),
          deatcodeRateRp: Number(data?.rateRp) > 0 ? Number(data.rateRp) : 1000,
        };
        this.emit();
        return this.state.deatcodeModels;
      } catch {
        return this.state.deatcodeModels;
      }
    })().finally(() => {
      if (this.deatcodeCatalogPromise === run) {
        this.deatcodeCatalogPromise = null;
      }
    });
    this.deatcodeCatalogPromise = run;
    return run;
  }

  public async restoreDeatcodeSession(): Promise<boolean> {
    if (this.deatcodeRestorePromise) {
      return this.deatcodeRestorePromise;
    }
    const run = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      try {
        const res = await fetch('/api/ai/deatcode/status', {
          method: 'GET',
          headers: this.getRequestHeaders(),
          credentials: 'include',
          signal: controller.signal,
        });
        clearTimeout(timer);
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 || data?.reason === 'invalid_key') {
          this.deatcodeSessionToken = null;
          if (this.state.deatcodeConnected) {
            this.state = {
              ...this.state,
              deatcodeConnected: false,
              deatcodeMaskedKey: null,
              deatcodeBalance: null,
            };
            this.emit();
          }
          return false;
        }
        if (data?.connected === true) {
          this.applyDeatcodeSessionToken(data?.sessionToken);
          const shouldSwitchProvider =
            this.state.provider === 'xemarux' && !this.state.xemaruxConnected;
          const nextProvider: AiEngineProvider = shouldSwitchProvider
            ? 'deatcode'
            : this.state.provider;
          if (shouldSwitchProvider) {
            persistAiPrefs({
              provider: nextProvider,
              deatcodeModel: this.state.deatcodeModel,
              xemaruxModel: this.state.xemaruxModel,
            });
          }
          this.state = {
            ...this.state,
            provider: nextProvider,
            deatcodeConnected: true,
            deatcodeMaskedKey: data?.maskedKey || this.state.deatcodeMaskedKey || 'dc_live_••••',
            deatcodeBalance: data?.balance || this.state.deatcodeBalance,
          };
          this.emit();
          if (this.state.deatcodeModels.length === 0) {
            void this.fetchDeatcodeModels(false);
          }
          return true;
        }
        return this.state.deatcodeConnected;
      } catch {
        clearTimeout(timer);
        return this.state.deatcodeConnected;
      }
    })().finally(() => {
      if (this.deatcodeRestorePromise === run) {
        this.deatcodeRestorePromise = null;
      }
    });
    this.deatcodeRestorePromise = run;
    return run;
  }

  public async loginDeatcode(apiKey: string): Promise<{
    ok: boolean;
    error?: string;
    balance?: DeatcodeBalanceInfo | null;
  }> {
    const cleanKey = (apiKey || '').trim();
    if (!cleanKey) {
      return { ok: false, error: 'Masukkan API key Deatcode terlebih dahulu.' };
    }
    try {
      const res = await fetch('/api/ai/deatcode/login', {
        method: 'POST',
        headers: this.getRequestHeaders(),
        credentials: 'include',
        body: JSON.stringify({ apiKey: cleanKey }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        return {
          ok: false,
          error: data?.error || data?.message || 'API key Deatcode gagal diverifikasi.',
        };
      }
      this.applyDeatcodeSessionToken(data?.sessionToken);
      const balance: DeatcodeBalanceInfo | null = data?.balance || null;
      persistAiPrefs({
        provider: 'deatcode',
        deatcodeModel: this.state.deatcodeModel,
        xemaruxModel: this.state.xemaruxModel,
      });
      this.state = {
        ...this.state,
        provider: 'deatcode',
        deatcodeConnected: true,
        deatcodeMaskedKey: typeof data?.maskedKey === 'string' ? data.maskedKey : 'dc_live_••••',
        deatcodeBalance: balance,
      };
      this.emit();
      void this.fetchDeatcodeModels(false);
      return { ok: true, balance };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server untuk login Deatcode.' };
    }
  }

  public async refreshDeatcodeBalance(): Promise<{
    ok: boolean;
    balance?: DeatcodeBalanceInfo | null;
    error?: string;
  }> {
    try {
      const res = await fetch('/api/ai/deatcode/status', {
        method: 'GET',
        headers: this.getRequestHeaders(),
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || data?.reason === 'invalid_key') {
        this.deatcodeSessionToken = null;
        this.state = {
          ...this.state,
          deatcodeConnected: false,
          deatcodeMaskedKey: null,
          deatcodeBalance: null,
        };
        this.emit();
        return { ok: false, error: data?.error || data?.message || 'Sesi Deatcode berakhir. Silakan login ulang.' };
      }
      if (data?.connected === false) {
        if (!this.state.deatcodeConnected) {
          return { ok: false, error: 'Belum login Deatcode.' };
        }
        return { ok: false, error: 'Sesi Deatcode tidak ditemukan. Silakan masuk kembali.' };
      }
      this.applyDeatcodeSessionToken(data?.sessionToken);
      const balance: DeatcodeBalanceInfo | null = data?.balance || this.state.deatcodeBalance;
      this.state = {
        ...this.state,
        deatcodeConnected: true,
        deatcodeMaskedKey: data?.maskedKey || this.state.deatcodeMaskedKey,
        deatcodeBalance: balance,
      };
      this.emit();
      return { ok: true, balance };
    } catch {
      return { ok: false, error: 'Gagal menyegarkan sisa token Deatcode sementara.' };
    }
  }

  public async fetchDeatcodeTokscale(
    since?: string,
    until?: string
  ): Promise<{ ok: boolean; report?: DeatcodeTokscaleReport; error?: string }> {
    try {
      const qs = new URLSearchParams();
      if (since) qs.set('since', since);
      if (until) qs.set('until', until);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const res = await fetch(`/api/ai/deatcode/tokscale${suffix}`, {
        method: 'GET',
        headers: this.getRequestHeaders(),
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        return { ok: false, error: data?.error || data?.message || 'Sesi Deatcode berakhir. Silakan login ulang.' };
      }
      if (!res.ok || data?.status !== true) {
        return { ok: false, error: data?.error || data?.message || 'Gagal memuat laporan Tokscale.' };
      }
      const report: DeatcodeTokscaleReport = {
        source: data.source === 'live' ? 'live' : 'session',
        note: typeof data.note === 'string' && data.note.trim() ? data.note.trim() : null,
        since: String(data.since || since || ''),
        until: String(data.until || until || ''),
        rateRp: Number(data.rateRp) > 0 ? Number(data.rateRp) : this.state.deatcodeRateRp || 1000,
        tokensPerUsd: Number(data.tokensPerUsd) || 0,
        rows: Array.isArray(data.rows) ? data.rows : [],
        totals: {
          requests: Number(data?.totals?.requests) || 0,
          prompt_tokens: Number(data?.totals?.prompt_tokens) || 0,
          completion_tokens: Number(data?.totals?.completion_tokens) || 0,
          total_tokens: Number(data?.totals?.total_tokens) || 0,
          cost_usd: Number(data?.totals?.cost_usd) || 0,
          saldo_tokens: Number(data?.totals?.saldo_tokens) || 0,
        },
        checkedAt: Number(data.checkedAt) || Date.now(),
      };
      return { ok: true, report };
    } catch {
      return { ok: false, error: 'Gagal memuat laporan Tokscale dari server.' };
    }
  }

  public async logoutDeatcode(): Promise<void> {
    const token = this.deatcodeSessionToken;
    this.deatcodeSessionToken = null;
    const nextProvider: AiEngineProvider = this.state.xemaruxConnected
      ? 'xemarux'
      : this.state.provider;
    persistAiPrefs({
      provider: nextProvider,
      deatcodeModel: this.state.deatcodeModel,
      xemaruxModel: this.state.xemaruxModel,
    });
    this.state = {
      ...this.state,
      provider: nextProvider,
      deatcodeConnected: false,
      deatcodeMaskedKey: null,
      deatcodeBalance: null,
    };
    this.emit();
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'MasterFX',
      };
      if (token) {
        headers['X-Deatcode-Session'] = token;
      }
      await fetch('/api/ai/deatcode/logout', {
        method: 'POST',
        headers,
        credentials: 'include',
      });
    } catch {
      // ignore network errors on logout
    }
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
        deatcodeModel: this.state.deatcodeModel,
        xemaruxModel: modelId,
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
        const nextModel = this.pickNextXemaruxModel(models, this.state.xemaruxModel);
        if (models.length > 0 && nextModel !== this.state.xemaruxModel) {
          persistAiPrefs({
            provider: this.state.provider,
            deatcodeModel: this.state.deatcodeModel,
            xemaruxModel: nextModel,
          });
        }
        this.state = {
          ...this.state,
          xemaruxModel: nextModel,
          xemaruxModels: models.length > 0 ? models : this.state.xemaruxModels,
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
            };
            this.emit();
          }
          return false;
        }
        if (data?.connected === true) {
          this.applyXemaruxSessionToken(data?.sessionToken);
          const models: XemaruxModelMeta[] = Array.isArray(data?.models) && data.models.length > 0
            ? data.models
            : this.state.xemaruxModels;
          const nextModel = this.pickNextXemaruxModel(models, this.state.xemaruxModel);
          const shouldSwitchProvider =
            this.state.provider === 'deatcode' && !this.state.deatcodeConnected;
          const nextProvider: AiEngineProvider = shouldSwitchProvider
            ? 'xemarux'
            : this.state.provider;
          if (shouldSwitchProvider) {
            persistAiPrefs({
              provider: nextProvider,
              deatcodeModel: this.state.deatcodeModel,
              xemaruxModel: nextModel,
            });
          }
          this.state = {
            ...this.state,
            provider: nextProvider,
            xemaruxConnected: true,
            xemaruxMaskedKey: data?.maskedKey || this.state.xemaruxMaskedKey || 'sk-xrx-••••',
            xemaruxAccount: data?.account || this.state.xemaruxAccount,
            xemaruxModel: nextModel,
            xemaruxModels: models,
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
          if (models.length === 0) {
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
        deatcodeModel: this.state.deatcodeModel,
        xemaruxModel: nextModel,
      });
      this.state = {
        ...this.state,
        provider: 'xemarux',
        xemaruxConnected: true,
        xemaruxMaskedKey: typeof data?.maskedKey === 'string' ? data.maskedKey : 'sk-xrx-••••',
        xemaruxAccount: account,
        xemaruxModel: nextModel,
        xemaruxModels: models.length > 0 ? models : this.state.xemaruxModels,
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
      const models: XemaruxModelMeta[] = Array.isArray(data?.models) && data.models.length > 0
        ? data.models
        : this.state.xemaruxModels;
      this.state = {
        ...this.state,
        xemaruxConnected: true,
        xemaruxMaskedKey: data?.maskedKey || this.state.xemaruxMaskedKey,
        xemaruxAccount: account,
        xemaruxModels: models,
        xemaruxModel: this.pickNextXemaruxModel(models, this.state.xemaruxModel),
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
  ): Promise<{ ok: boolean; model: string; latencyMs?: number; message: string }> {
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

  public async logoutXemarux(): Promise<void> {
    const token = this.xemaruxSessionToken;
    this.xemaruxSessionToken = null;
    const nextProvider: AiEngineProvider = this.state.deatcodeConnected
      ? 'deatcode'
      : this.state.provider;
    persistAiPrefs({
      provider: nextProvider,
      deatcodeModel: this.state.deatcodeModel,
      xemaruxModel: this.state.xemaruxModel,
    });
    this.state = {
      ...this.state,
      provider: nextProvider,
      xemaruxConnected: false,
      xemaruxMaskedKey: null,
      xemaruxAccount: null,
      xemaruxModels: [],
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
}

export const aiConfigService = new AiConfigService();
