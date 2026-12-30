export const MASTERFX_DEFAULT_MODEL = 'gemini';
export const DEATCODE_CONSOLE_URL = 'https://console.deatcode.com';
export const DEATCODE_DEFAULT_MODEL = 'claude-sonnet-4.6';
export const XEMARUX_CONSOLE_URL = 'https://xemarux.com';
export const XEMARUX_DEFAULT_MODEL = 'claude-sonnet-5.5';
export const AI_MODEL_READY_MESSAGE = 'Online';
export const AI_MODEL_UNREACHABLE_MESSAGE = 'Offline';

export type AiEngineProvider = 'masterfx' | 'deatcode' | 'xemarux';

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

export type MasterfxParamName = 'prompt' | 'text' | 'q';
export type MasterfxModelCategory = 'featured' | 'llm' | 'chat';

export interface MasterfxPrexzyModel {
  id: string;
  name: string;
  endpoint: string;
  paramName?: MasterfxParamName;
  supportsGet?: boolean;
  provider: string;
  tier: string;
  description: string;
  category?: MasterfxModelCategory;
  featured?: boolean;
  isNew?: boolean;
}

export interface MasterfxCatalogMeta {
  source: 'live' | 'cache' | 'fallback';
  fetchedAt: number | null;
  totalRawAiEndpoints: number;
  excludedNonChatCount: number;
  addedIds: string[];
  removedIds: string[];
  removedNames: string[];
}

export const MASTERFX_PREXZY_MODELS: MasterfxPrexzyModel[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    endpoint: '/ai/gemini',
    paramName: 'prompt',
    supportsGet: true,
    provider: 'MasterFX · Google',
    tier: 'Utama',
    description: 'Model default MasterFX AI. Akurat untuk analisa chart multi-timeframe, SMC, dan makro.',
    category: 'featured',
    featured: true,
  },
  {
    id: 'chatpro',
    name: 'Swift AI Chat',
    endpoint: '/ai/chatpro',
    paramName: 'prompt',
    supportsGet: true,
    provider: 'MasterFX · Swift',
    tier: 'Cepat',
    description: 'Respons sangat cepat dengan penalaran presisi untuk setup entry, SL, dan TP.',
    category: 'featured',
    featured: true,
  },
  {
    id: 'powerbrain',
    name: 'PowerBrain AI',
    endpoint: '/ai/powerbrain',
    paramName: 'prompt',
    supportsGet: true,
    provider: 'MasterFX · PowerBrain',
    tier: 'Analitis',
    description: 'Pembahasan strategi SMC, order block, likuiditas, dan struktur pasar mendalam.',
    category: 'featured',
    featured: true,
  },
  {
    id: 'aiw3',
    name: 'AIW3 Chat',
    endpoint: '/ai/aiw3',
    paramName: 'prompt',
    supportsGet: true,
    provider: 'MasterFX · AIW3',
    tier: 'Seimbang',
    description: 'Penalaran trading multi-konteks dengan format penjelasan terstruktur.',
    category: 'featured',
    featured: true,
  },
  {
    id: 'concise',
    name: 'Concise AI',
    endpoint: '/ai/concise',
    paramName: 'prompt',
    supportsGet: false,
    provider: 'MasterFX · Concise',
    tier: 'Ringkas',
    description: 'Jawaban padat, langsung ke poin setup entry, invalidasi, dan target profit.',
    category: 'featured',
    featured: true,
  },
  {
    id: 'openindex',
    name: 'OpenIndex AI',
    endpoint: '/ai/openindex',
    paramName: 'prompt',
    supportsGet: true,
    provider: 'MasterFX · OpenIndex',
    tier: 'Riset',
    description: 'Ideal untuk rangkuman konteks pasar, berita global, dan indikator teknikal.',
    category: 'featured',
    featured: true,
  },
  {
    id: 'ark',
    name: 'Ark AI',
    endpoint: '/ai/ark',
    paramName: 'prompt',
    supportsGet: true,
    provider: 'MasterFX · Ark',
    tier: 'Terstruktur',
    description: 'Menyusun rencana eksekusi trading dan manajemen risiko secara sistematis.',
    category: 'featured',
    featured: true,
  },
  {
    id: 'ai-seek',
    name: 'AI Seek',
    endpoint: '/ai/ai-seek',
    paramName: 'prompt',
    supportsGet: true,
    provider: 'MasterFX · Seek',
    tier: 'Kontekstual',
    description: 'Analisis korelasi data ekonomi AS, sentimen berita, dan arah instrumen utama.',
    category: 'featured',
    featured: true,
  },
];

const MASTERFX_MODEL_ALIASES: Record<string, string> = {
  'jemini-ai': 'jemini',
  'gemini-flash': 'gemini',
  'chatbot-ai': 'chatbotai',
  'ai-chatpro': 'chatpro',
  'aiw3-chat': 'aiw3',
  'concise-ai': 'concise',
  'openindex-ai': 'openindex',
  'powerbrain-ai': 'powerbrain',
  'ark-ai': 'ark',
  aiseek: 'ai-seek',
};

const VALID_MASTERFX_SLUG_REGEX = /^[a-z0-9][a-z0-9._-]{0,80}$/;

export function normalizeMasterfxModelId(raw?: string | null): string {
  const key = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!key) return MASTERFX_DEFAULT_MODEL;
  if (MASTERFX_MODEL_ALIASES[key]) return MASTERFX_MODEL_ALIASES[key];
  if (VALID_MASTERFX_SLUG_REGEX.test(key)) return key;
  return MASTERFX_DEFAULT_MODEL;
}

const UI_PREF_STORAGE_KEY = 'masterfx_ai_engine_pref_v1';
const MASTERFX_USAGE_STORAGE_KEY = 'masterfx_ai_masterfx_usage_v1';
const MASTERFX_CATALOG_STORAGE_KEY = 'masterfx_ai_catalog_v2';

export interface MasterfxUsageStats {
  requests: number;
  lastModel?: string;
  lastUsedAt?: number;
  byModel: Record<string, number>;
}

export interface AiConfigState {
  provider: AiEngineProvider;
  masterfxModel: string;
  masterfxModels: MasterfxPrexzyModel[];
  masterfxCatalogMeta: MasterfxCatalogMeta;
  modelHealth: Record<string, ModelHealthEntry>;
  masterfxUsage: MasterfxUsageStats;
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

function sanitizeMasterfxModelDisplay(m: MasterfxPrexzyModel): MasterfxPrexzyModel {
  const provider =
    String(m.provider || '')
      .replace(/^Prexzy\s*·/i, 'MasterFX ·')
      .replace(/^MasterFX\s*·\s*LLM$/i, 'MasterFX · AI Pro')
      .trim() || 'MasterFX · AI Chat';
  const rawTier = String(m.tier || '').trim();
  const tier = !rawTier || /^llm$/i.test(rawTier) ? '' : rawTier;
  const description = String(m.description || '')
    .replace(/\s*Tersinkron otomatis\s*\(param:\s*[^)]+\)\.?/gi, ' Terintegrasi dengan MasterFX AI.')
    .replace(/\s*dari katalog Prexzy APIs\.?/gi, ' terintegrasi langsung dengan MasterFX AI.')
    .replace(/\bPrexzy\b/gi, 'MasterFX')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return { ...m, provider, tier, description };
}

function loadMasterfxUsage(): MasterfxUsageStats {
  const empty: MasterfxUsageStats = { requests: 0, byModel: {} };
  if (typeof window === 'undefined') return empty;
  try {
    const raw = window.localStorage.getItem(MASTERFX_USAGE_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw);
    return {
      requests: Math.max(0, Number(parsed?.requests) || 0),
      lastModel: typeof parsed?.lastModel === 'string' ? parsed.lastModel : undefined,
      lastUsedAt: Number(parsed?.lastUsedAt) || undefined,
      byModel:
        parsed?.byModel && typeof parsed.byModel === 'object' ? { ...parsed.byModel } : {},
    };
  } catch {
    return empty;
  }
}

function persistMasterfxUsage(usage: MasterfxUsageStats) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MASTERFX_USAGE_STORAGE_KEY, JSON.stringify(usage));
  } catch {
    // ignore storage errors
  }
}

function loadMasterfxCatalogCache(): {
  models: MasterfxPrexzyModel[];
  meta: MasterfxCatalogMeta;
} {
  const defaultMeta: MasterfxCatalogMeta = {
    source: 'fallback',
    fetchedAt: null,
    totalRawAiEndpoints: MASTERFX_PREXZY_MODELS.length,
    excludedNonChatCount: 0,
    addedIds: [],
    removedIds: [],
    removedNames: [],
  };
  if (typeof window === 'undefined') {
    return { models: MASTERFX_PREXZY_MODELS, meta: defaultMeta };
  }
  try {
    const raw = window.localStorage.getItem(MASTERFX_CATALOG_STORAGE_KEY);
    if (!raw) return { models: MASTERFX_PREXZY_MODELS, meta: defaultMeta };
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed?.models)
      ? parsed.models
          .filter(
            (m: any) =>
              m &&
              typeof m.id === 'string' &&
              typeof m.name === 'string' &&
              typeof m.endpoint === 'string' &&
              m.endpoint.startsWith('/ai/')
          )
          .map(sanitizeMasterfxModelDisplay)
      : [];
    if (list.length === 0) {
      return { models: MASTERFX_PREXZY_MODELS, meta: defaultMeta };
    }
    return {
      models: list,
      meta: {
        source: parsed?.source === 'live' ? 'cache' : 'fallback',
        fetchedAt: Number(parsed?.fetchedAt) || null,
        totalRawAiEndpoints: Number(parsed?.totalRawAiEndpoints) || list.length,
        excludedNonChatCount: Number(parsed?.excludedNonChatCount) || 0,
        addedIds: [],
        removedIds: [],
        removedNames: [],
      },
    };
  } catch {
    return { models: MASTERFX_PREXZY_MODELS, meta: defaultMeta };
  }
}

function persistMasterfxCatalogCache(
  models: MasterfxPrexzyModel[],
  meta: MasterfxCatalogMeta
) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      MASTERFX_CATALOG_STORAGE_KEY,
      JSON.stringify({
        models: models.map(({ isNew: _isNew, ...rest }) => rest),
        source: meta.source === 'fallback' ? 'fallback' : 'live',
        fetchedAt: meta.fetchedAt || Date.now(),
        totalRawAiEndpoints: meta.totalRawAiEndpoints,
        excludedNonChatCount: meta.excludedNonChatCount,
      })
    );
  } catch {
    // ignore storage errors
  }
}

function loadAiPrefs(): {
  provider: AiEngineProvider;
  masterfxModel: string;
  deatcodeModel: string;
  xemaruxModel: string;
} {
  const defaults = {
    provider: 'masterfx' as AiEngineProvider,
    masterfxModel: MASTERFX_DEFAULT_MODEL,
    deatcodeModel: DEATCODE_DEFAULT_MODEL,
    xemaruxModel: XEMARUX_DEFAULT_MODEL,
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(UI_PREF_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const provider: AiEngineProvider =
      parsed?.provider === 'deatcode'
        ? 'deatcode'
        : parsed?.provider === 'xemarux'
          ? 'xemarux'
          : 'masterfx';
    return {
      provider,
      masterfxModel: normalizeMasterfxModelId(parsed?.masterfxModel),
      deatcodeModel:
        typeof parsed?.deatcodeModel === 'string' && parsed.deatcodeModel.trim()
          ? parsed.deatcodeModel.trim()
          : DEATCODE_DEFAULT_MODEL,
      xemaruxModel:
        typeof parsed?.xemaruxModel === 'string' && parsed.xemaruxModel.trim()
          ? parsed.xemaruxModel.trim()
          : XEMARUX_DEFAULT_MODEL,
    };
  } catch {
    return defaults;
  }
}

function persistAiPrefs(prefs: {
  provider: AiEngineProvider;
  masterfxModel: string;
  deatcodeModel: string;
  xemaruxModel?: string;
}) {
  if (typeof window === 'undefined') return;
  try {
    let prevXemaruxModel = XEMARUX_DEFAULT_MODEL;
    if (!prefs.xemaruxModel) {
      const prevRaw = window.localStorage.getItem(UI_PREF_STORAGE_KEY);
      if (prevRaw) {
        const prevParsed = JSON.parse(prevRaw);
        if (typeof prevParsed?.xemaruxModel === 'string' && prevParsed.xemaruxModel.trim()) {
          prevXemaruxModel = prevParsed.xemaruxModel.trim();
        }
      }
    }
    window.localStorage.setItem(
      UI_PREF_STORAGE_KEY,
      JSON.stringify({
        provider: prefs.provider,
        masterfxModel: prefs.masterfxModel,
        deatcodeModel: prefs.deatcodeModel,
        xemaruxModel: prefs.xemaruxModel || prevXemaruxModel,
      })
    );
  } catch {
    // ignore storage errors
  }
}

function persistMasterfxModelPref(
  masterfxModel: string,
  provider: AiEngineProvider = 'masterfx',
  deatcodeModel = DEATCODE_DEFAULT_MODEL,
  xemaruxModel?: string
) {
  persistAiPrefs({ provider, masterfxModel, deatcodeModel, xemaruxModel });
}

type Listener = () => void;

class AiConfigService {
  private state: AiConfigState;
  private listeners = new Set<Listener>();
  private masterfxCatalogPromise: Promise<{
    models: MasterfxPrexzyModel[];
    meta: MasterfxCatalogMeta;
    fallbackFromRemovedModel: string | null;
  }> | null = null;
  private modelCheckSeqMap = new Map<string, number>();
  private bulkCheckInFlight: Promise<void> | null = null;
  // Opaque encrypted session tokens kept strictly in JS memory (never written to localStorage/sessionStorage).
  // Long-lived persistence across refreshes & Workers isolates uses the server's HttpOnly AES-256-GCM cookie.
  private deatcodeSessionToken: string | null = null;
  private deatcodeCatalogPromise: Promise<DeatcodeModelMeta[]> | null = null;
  private deatcodeRestorePromise: Promise<boolean> | null = null;
  private xemaruxSessionToken: string | null = null;
  private xemaruxCatalogPromise: Promise<XemaruxModelMeta[]> | null = null;
  private xemaruxRestorePromise: Promise<boolean> | null = null;

  constructor() {
    const cachedCatalog = loadMasterfxCatalogCache();
    const prefs = loadAiPrefs();
    this.state = {
      provider: prefs.provider,
      masterfxModel: prefs.masterfxModel,
      masterfxModels: cachedCatalog.models,
      masterfxCatalogMeta: cachedCatalog.meta,
      modelHealth: {},
      masterfxUsage: loadMasterfxUsage(),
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
      void this.fetchMasterfxModels(false);
      void this.restoreDeatcodeSession();
      void this.restoreXemaruxSession();
    }
  }

  public getState(): AiConfigState {
    return this.state;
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

  public getRequestHeaders(extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'MasterFX',
      'X-MasterFX-AI-Provider': this.state.provider || 'masterfx',
      'X-MasterFX-Model': this.state.masterfxModel || MASTERFX_DEFAULT_MODEL,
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
      provider === 'deatcode'
        ? 'deatcode'
        : provider === 'xemarux'
          ? 'xemarux'
          : 'masterfx';
    persistAiPrefs({
      provider: nextProvider,
      masterfxModel: this.state.masterfxModel,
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

  public setMasterfxModel(modelId: string): { ok: boolean; state: AiConfigState } {
    const nextModel = normalizeMasterfxModelId(modelId);
    persistMasterfxModelPref(
      nextModel,
      this.state.provider,
      this.state.deatcodeModel,
      this.state.xemaruxModel
    );
    this.state = {
      ...this.state,
      masterfxModel: nextModel,
    };
    this.emit();
    return { ok: true, state: this.state };
  }

  public setDeatcodeModel(modelId: string): { ok: boolean; state: AiConfigState } {
    const clean = (modelId || '').trim() || DEATCODE_DEFAULT_MODEL;
    persistAiPrefs({
      provider: this.state.provider,
      masterfxModel: this.state.masterfxModel,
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
      masterfxModel: this.state.masterfxModel,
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
        masterfxModel: this.state.masterfxModel,
        deatcodeModel: modelId,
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
            masterfxModel: this.state.masterfxModel,
            deatcodeModel: nextModel,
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
      try {
        const res = await fetch('/api/ai/deatcode/status', {
          method: 'GET',
          headers: this.getRequestHeaders(),
          credentials: 'include',
        });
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
          this.state = {
            ...this.state,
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
        // Keep current connected state intact across transient network errors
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
        masterfxModel: this.state.masterfxModel,
        deatcodeModel: this.state.deatcodeModel,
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
      // Only log out when server confirms explicit invalid/revoked key or missing session without warning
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
    persistAiPrefs({
      provider: 'masterfx',
      masterfxModel: this.state.masterfxModel,
      deatcodeModel: this.state.deatcodeModel,
    });
    this.state = {
      ...this.state,
      provider: 'masterfx',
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
        masterfxModel: this.state.masterfxModel,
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
            masterfxModel: this.state.masterfxModel,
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
      try {
        const res = await fetch('/api/ai/xemarux/status', {
          method: 'GET',
          headers: this.getRequestHeaders(),
          credentials: 'include',
        });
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
          this.state = {
            ...this.state,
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
        masterfxModel: this.state.masterfxModel,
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
    persistAiPrefs({
      provider: 'masterfx',
      masterfxModel: this.state.masterfxModel,
      deatcodeModel: this.state.deatcodeModel,
      xemaruxModel: this.state.xemaruxModel,
    });
    this.state = {
      ...this.state,
      provider: 'masterfx',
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

  private pickBestOnlineModel(excludeId?: string): MasterfxPrexzyModel | null {
    const catalog =
      this.state.masterfxModels && this.state.masterfxModels.length > 0
        ? this.state.masterfxModels
        : MASTERFX_PREXZY_MODELS;
    const onlineCandidates = catalog.filter((m) => {
      if (excludeId && m.id === excludeId) return false;
      return this.state.modelHealth[`masterfx:${m.id}`]?.status === 'ok';
    });
    if (onlineCandidates.length === 0) return null;

    onlineCandidates.sort((a, b) => {
      const latA = this.state.modelHealth[`masterfx:${a.id}`]?.latencyMs ?? Number.POSITIVE_INFINITY;
      const latB = this.state.modelHealth[`masterfx:${b.id}`]?.latencyMs ?? Number.POSITIVE_INFINITY;
      const finiteA = Number.isFinite(latA);
      const finiteB = Number.isFinite(latB);
      if (finiteA && finiteB && Math.abs(latA - latB) > 500) {
        return latA - latB;
      }
      if (Boolean(a.featured) !== Boolean(b.featured)) {
        return a.featured ? -1 : 1;
      }
      if (finiteA !== finiteB) {
        return finiteA ? -1 : 1;
      }
      return latA - latB;
    });

    return onlineCandidates[0];
  }

  public autoSwitchToOnlineModel(offlineModelId?: string): MasterfxPrexzyModel | null {
    const activeId = normalizeMasterfxModelId(this.state.masterfxModel);
    const normalizedOffline = offlineModelId ? normalizeMasterfxModelId(offlineModelId) : undefined;
    if (normalizedOffline && activeId !== normalizedOffline) {
      return null;
    }

    const activeHealth = this.state.modelHealth[`masterfx:${activeId}`];
    if (activeHealth?.status === 'ok' && !normalizedOffline) {
      return null;
    }

    const best = this.pickBestOnlineModel(activeId);
    if (!best) return null;

    this.setMasterfxModel(best.id);
    return best;
  }

  public recordCompletionMetadata(payload: {
    model?: string;
    cached?: boolean;
    switchToModel?: boolean;
  }) {
    const mName = normalizeMasterfxModelId(payload.model || this.state.masterfxModel);
    const shouldSwitch =
      Boolean(payload.switchToModel) &&
      mName !== normalizeMasterfxModelId(this.state.masterfxModel);

    if (shouldSwitch) {
      persistMasterfxModelPref(mName);
    }

    if (payload.cached) {
      if (shouldSwitch) {
        this.state = {
          ...this.state,
          masterfxModel: mName,
        };
        this.emit();
      }
      return;
    }

    const nextMasterfxUsage: MasterfxUsageStats = {
      requests: this.state.masterfxUsage.requests + 1,
      lastModel: mName,
      lastUsedAt: Date.now(),
      byModel: {
        ...this.state.masterfxUsage.byModel,
        [mName]: (this.state.masterfxUsage.byModel[mName] || 0) + 1,
      },
    };
    persistMasterfxUsage(nextMasterfxUsage);
    this.state = {
      ...this.state,
      masterfxModel: shouldSwitch ? mName : this.state.masterfxModel,
      masterfxUsage: nextMasterfxUsage,
      modelHealth: {
        ...this.state.modelHealth,
        [`masterfx:${mName}`]: {
          status: 'ok',
          message: AI_MODEL_READY_MESSAGE,
          latencyMs: this.state.modelHealth[`masterfx:${mName}`]?.latencyMs,
          checkedAt: Date.now(),
        },
      },
    };
    this.emit();
  }

  public async fetchMasterfxModels(forceRefresh = false): Promise<{
    models: MasterfxPrexzyModel[];
    meta: MasterfxCatalogMeta;
    fallbackFromRemovedModel: string | null;
  }> {
    if (this.masterfxCatalogPromise && !forceRefresh) {
      return this.masterfxCatalogPromise;
    }

    const prevModels = this.state.masterfxModels || MASTERFX_PREXZY_MODELS;
    const prevNameById = new Map(prevModels.map((m) => [m.id, m.name]));
    const hadPreviousLiveList =
      this.state.masterfxCatalogMeta.source !== 'fallback' && prevModels.length > 0;

    const run = (async () => {
      try {
        const qs = new URLSearchParams();
        if (forceRefresh) qs.set('refresh', 'true');
        if (hadPreviousLiveList) {
          qs.set('knownIds', prevModels.map((m) => m.id).join(','));
        }
        const suffix = qs.toString() ? `?${qs.toString()}` : '';
        const res = await fetch(`/api/ai/masterfx-models${suffix}`, {
          method: 'GET',
          headers: this.getRequestHeaders(),
        });

        if (res.ok) {
          const data = await res.json();
          const rawModels: MasterfxPrexzyModel[] = Array.isArray(data?.models)
            ? data.models
                .filter(
                  (m: any) =>
                    m &&
                    typeof m.id === 'string' &&
                    typeof m.name === 'string' &&
                    typeof m.endpoint === 'string' &&
                    m.endpoint.startsWith('/ai/')
                )
                .map(sanitizeMasterfxModelDisplay)
            : [];

          if (rawModels.length > 0) {
            const source: MasterfxCatalogMeta['source'] =
              data?.source === 'live'
                ? 'live'
                : data?.source === 'cache'
                  ? 'cache'
                  : 'fallback';

            // Never wipe a previously synced live/cached Prexzy catalog with the 8-model fallback list
            if (source === 'fallback' && hadPreviousLiveList) {
              return {
                models: this.state.masterfxModels,
                meta: this.state.masterfxCatalogMeta,
                fallbackFromRemovedModel: null,
              };
            }

            const currentIds = new Set(rawModels.map((m) => m.id));
            const addedIds: string[] =
              hadPreviousLiveList && source !== 'fallback'
                ? rawModels.filter((m) => !prevNameById.has(m.id)).map((m) => m.id)
                : Array.isArray(data?.addedIds)
                  ? data.addedIds.filter((id: unknown) => typeof id === 'string')
                  : [];

            const removedIds: string[] =
              hadPreviousLiveList && source !== 'fallback'
                ? prevModels.filter((m) => !currentIds.has(m.id)).map((m) => m.id)
                : Array.isArray(data?.removedIds)
                  ? data.removedIds.filter((id: unknown) => typeof id === 'string')
                  : [];

            const removedNames: string[] = removedIds.map(
              (id) => prevNameById.get(id) || id
            );

            const addedSet = new Set(addedIds);
            const modelsWithFlags = rawModels.map((m) => ({
              ...m,
              isNew: Boolean(m.isNew || addedSet.has(m.id)) || undefined,
            }));

            const meta: MasterfxCatalogMeta = {
              source,
              fetchedAt: Number(data?.fetchedAt) || Date.now(),
              totalRawAiEndpoints: Number(data?.totalRawAiEndpoints) || modelsWithFlags.length,
              excludedNonChatCount: Number(data?.excludedNonChatCount) || 0,
              addedIds,
              removedIds,
              removedNames,
            };

            const nextHealth = { ...this.state.modelHealth };
            for (const removedId of removedIds) {
              delete nextHealth[`masterfx:${removedId}`];
            }

            let nextMasterfxModel = this.state.masterfxModel || MASTERFX_DEFAULT_MODEL;
            let fallbackFromRemovedModel: string | null = null;
            if (source !== 'fallback' && !currentIds.has(nextMasterfxModel)) {
              fallbackFromRemovedModel = prevNameById.get(nextMasterfxModel) || nextMasterfxModel;
              const onlineCandidate = modelsWithFlags.find(
                (m) => nextHealth[`masterfx:${m.id}`]?.status === 'ok'
              );
              nextMasterfxModel = onlineCandidate
                ? onlineCandidate.id
                : currentIds.has(MASTERFX_DEFAULT_MODEL)
                  ? MASTERFX_DEFAULT_MODEL
                  : modelsWithFlags[0].id;
              persistMasterfxModelPref(nextMasterfxModel);
            }

            this.state = {
              ...this.state,
              masterfxModel: nextMasterfxModel,
              masterfxModels: modelsWithFlags,
              masterfxCatalogMeta: meta,
              modelHealth: nextHealth,
            };
            if (source !== 'fallback') {
              persistMasterfxCatalogCache(modelsWithFlags, meta);
            }
            this.emit();

            return {
              models: modelsWithFlags,
              meta,
              fallbackFromRemovedModel,
            };
          }
        }
      } catch {
        // Keep current cached/fallback list
      }
      return {
        models: this.state.masterfxModels,
        meta: this.state.masterfxCatalogMeta,
        fallbackFromRemovedModel: null,
      };
    })().finally(() => {
      if (this.masterfxCatalogPromise === run) {
        this.masterfxCatalogPromise = null;
      }
    });

    this.masterfxCatalogPromise = run;
    return run;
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

  public async checkModelHealth(
    modelId: string,
    signal?: AbortSignal
  ): Promise<{
    ok: boolean;
    model: string;
    latencyMs?: number;
    message: string;
  }> {
    const key = `masterfx:${modelId}`;
    const seq = (this.modelCheckSeqMap.get(key) || 0) + 1;
    this.modelCheckSeqMap.set(key, seq);

    this.setModelHealthEntry(key, {
      status: 'checking',
      message: 'Mengecek...',
      latencyMs: this.state.modelHealth[key]?.latencyMs,
      checkedAt: Date.now(),
    });

    try {
      const res = await fetch('/api/ai/check-model', {
        method: 'POST',
        headers: this.getRequestHeaders(),
        body: JSON.stringify({ model: modelId }),
        signal,
      });
      const data = await res.json().catch(() => ({}));
      if (data?.removed) {
        void this.fetchMasterfxModels(true);
      }
      const ok = res.ok && Boolean(data?.ok);
      const latencyMs = Number(data?.latencyMs) || undefined;
      const message = ok ? AI_MODEL_READY_MESSAGE : AI_MODEL_UNREACHABLE_MESSAGE;

      if (this.modelCheckSeqMap.get(key) === seq) {
        this.setModelHealthEntry(key, {
          status: ok ? 'ok' : 'error',
          message,
          latencyMs,
          checkedAt: Date.now(),
        });
        if (!ok) {
          this.autoSwitchToOnlineModel(modelId);
        }
      }

      return {
        ok,
        model: String(data?.model || modelId),
        latencyMs,
        message,
      };
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw err;
      }
      if (this.modelCheckSeqMap.get(key) === seq) {
        this.setModelHealthEntry(key, {
          status: 'error',
          message: AI_MODEL_UNREACHABLE_MESSAGE,
          checkedAt: Date.now(),
        });
        this.autoSwitchToOnlineModel(modelId);
      }
      return {
        ok: false,
        model: modelId,
        message: AI_MODEL_UNREACHABLE_MESSAGE,
      };
    }
  }

  public async checkAllMasterfxModels(force = false, targetIds?: string[]): Promise<void> {
    if (this.bulkCheckInFlight) {
      await this.bulkCheckInFlight;
      return;
    }

    const catalog =
      this.state.masterfxModels && this.state.masterfxModels.length > 0
        ? this.state.masterfxModels
        : MASTERFX_PREXZY_MODELS;
    const allowedSet = targetIds && targetIds.length > 0 ? new Set(targetIds) : null;

    const now = Date.now();
    const STALE_MS = 60 * 1000;
    const targets = catalog.filter((m) => {
      if (allowedSet && !allowedSet.has(m.id)) return false;
      if (force) return true;
      const entry = this.state.modelHealth[`masterfx:${m.id}`];
      if (!entry) return true;
      if (entry.status === 'checking') return false;
      return now - entry.checkedAt > STALE_MS;
    });

    if (targets.length === 0) return;

    const CONCURRENCY = 6;
    const queue = [...targets];

    const run = (async () => {
      let sawRemovedModel = false;
      const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, async () => {
        while (queue.length > 0) {
          const item = queue.shift();
          if (!item) break;
          const healthKey = `masterfx:${item.id}`;
          this.setModelHealthEntry(healthKey, {
            status: 'checking',
            message: 'Mengecek...',
            latencyMs: this.state.modelHealth[healthKey]?.latencyMs,
            checkedAt: Date.now(),
          });
          try {
            const res = await fetch('/api/ai/check-model', {
              method: 'POST',
              headers: this.getRequestHeaders(),
              body: JSON.stringify({ model: item.id }),
            });
            const data = await res.json().catch(() => ({}));
            if (data?.removed) {
              sawRemovedModel = true;
            }
            const ok = res.ok && Boolean(data?.ok);
            const latencyMs = Number(data?.latencyMs) || undefined;
            this.setModelHealthEntry(healthKey, {
              status: ok ? 'ok' : 'error',
              message: ok ? AI_MODEL_READY_MESSAGE : AI_MODEL_UNREACHABLE_MESSAGE,
              latencyMs,
              checkedAt: Date.now(),
            });
            const activeId = normalizeMasterfxModelId(this.state.masterfxModel);
            if (this.state.modelHealth[`masterfx:${activeId}`]?.status === 'error') {
              this.autoSwitchToOnlineModel(activeId);
            }
          } catch {
            this.setModelHealthEntry(healthKey, {
              status: 'error',
              message: AI_MODEL_UNREACHABLE_MESSAGE,
              checkedAt: Date.now(),
            });
            const activeId = normalizeMasterfxModelId(this.state.masterfxModel);
            if (this.state.modelHealth[`masterfx:${activeId}`]?.status === 'error') {
              this.autoSwitchToOnlineModel(activeId);
            }
          }
        }
      });
      await Promise.allSettled(workers);
      const finalActiveId = normalizeMasterfxModelId(this.state.masterfxModel);
      if (this.state.modelHealth[`masterfx:${finalActiveId}`]?.status === 'error') {
        this.autoSwitchToOnlineModel(finalActiveId);
      }
      if (sawRemovedModel) {
        void this.fetchMasterfxModels(true);
      }
    })().finally(() => {
      this.bulkCheckInFlight = null;
    });

    this.bulkCheckInFlight = run;
    await run;
  }
}

export const aiConfigService = new AiConfigService();
