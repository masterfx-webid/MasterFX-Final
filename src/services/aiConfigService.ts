export const MASTERFX_DEFAULT_MODEL = 'gemini';
export const DEATCODE_CONSOLE_URL = 'https://console.deatcode.com';
export const DEATCODE_DEFAULT_MODEL = 'claude-sonnet-4.6';
export const RUNCOMPUTER_DASHBOARD_URL = 'https://runcomputer.id/dashboard';
export const RUNCOMPUTER_DOCS_URL = 'https://runcomputer.id/docs';
export const RUNCOMPUTER_API_BASE_URL = 'https://api.runcomputer.id/v1';
export const RUNCOMPUTER_DEFAULT_MODEL = 'deepseek-v4.1-flash-1214';
export const RUNCOMPUTER_DEFAULT_RATE_RP = 16_500;
export const AI_MODEL_READY_MESSAGE = 'Online';
export const AI_MODEL_UNREACHABLE_MESSAGE = 'Offline';

export type AiEngineProvider = 'masterfx' | 'deatcode' | 'runcomputer';

export interface RuncomputerModelMeta {
  id: string;
  name: string;
  vendor: string;
  tier: string;
  billingType: 'token' | 'image' | 'video';
  priceInput: number; // USD per 1M tokens
  priceCacheRead: number; // USD per 1M cached input tokens
  priceOutput: number; // USD per 1M tokens
  pricePerUnitUsd?: number;
  priceVerified: boolean;
  discountPct?: number;
  maxInput: number;
  maxOutput: number;
  free: boolean;
  blurb: string;
  capabilities?: string[];
}

export interface RuncomputerBalanceInfo {
  balanceUsd: number;
  mainBalanceUsd: number;
  bonusUsd: number;
  balanceIdr: number;
  rateRp: number;
  budgetLimitUsd: number | null;
  budgetUsedUsd: number | null;
  budgetRemainingUsd: number | null;
  totalSpentUsd: number | null;
  totalTokensUsed: number | null;
  totalRequests: number | null;
  plan: string;
  status: string;
  currency: string;
  expiresAt: string | null;
  checkedAt: number;
}

export interface RuncomputerUsageRow {
  model: string;
  resolved: string;
  requests: number;
  prompt_tokens: number;
  cached_tokens: number;
  completion_tokens: number;
  cost_usd: number;
}

export interface RuncomputerUsageReport {
  source: 'live' | 'session';
  note: string | null;
  since: string;
  until: string;
  rateRp: number;
  rows: RuncomputerUsageRow[];
  totals: {
    requests: number;
    prompt_tokens: number;
    cached_tokens: number;
    completion_tokens: number;
    total_tokens: number;
    cost_usd: number;
    cost_idr: number;
  };
  checkedAt: number;
}

export interface RuncomputerCostBreakdown {
  totalTokens: number;
  inputTokens: number;
  cachedTokens: number;
  freshInputTokens: number;
  outputTokens: number;
  inputCostUsd: number;
  cacheCostUsd: number;
  outputCostUsd: number;
  totalCostUsd: number;
  totalCostIdr: number;
  blendedPer1MUsd: number;
  blendedPer1MIdr: number;
}

export function formatRuncomputerTokens(tokens: number): string {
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

export function formatUsdSmart(value: number): string {
  const num = Number(value);
  if (!Number.isFinite(num) || num === 0) return '$0';
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  if (abs >= 1) return `${sign}$${abs.toFixed(2)}`;
  if (abs >= 0.01) return `${sign}$${abs.toFixed(4)}`;
  if (abs >= 0.0001) return `${sign}$${abs.toFixed(5)}`;
  return `${sign}$${abs.toFixed(6)}`;
}

export function formatIdrSmart(value: number): string {
  const num = Number(value);
  if (!Number.isFinite(num) || num === 0) return 'Rp0';
  const sign = num < 0 ? '-' : '';
  const abs = Math.abs(num);
  if (abs >= 100) return `${sign}Rp${Math.round(abs).toLocaleString('id-ID')}`;
  if (abs >= 1) return `${sign}Rp${abs.toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
  return `${sign}Rp${abs.toLocaleString('id-ID', { maximumFractionDigits: 3 })}`;
}

export function calculateRuncomputerModelCost(params: {
  priceInput: number;
  priceCacheRead?: number;
  priceOutput: number;
  totalTokens: number;
  inputSharePct: number;
  cacheSharePct: number;
  rateRp?: number;
}): RuncomputerCostBreakdown {
  const totalTokens = Math.max(0, Number(params.totalTokens) || 0);
  const inputShare = Math.min(100, Math.max(0, Number(params.inputSharePct) || 0)) / 100;
  const cacheShare = Math.min(100, Math.max(0, Number(params.cacheSharePct) || 0)) / 100;
  const rateRp =
    Number.isFinite(params.rateRp) && (params.rateRp as number) > 0
      ? (params.rateRp as number)
      : RUNCOMPUTER_DEFAULT_RATE_RP;
  const pIn = Math.max(0, Number(params.priceInput) || 0);
  const pCache =
    Number.isFinite(params.priceCacheRead) && (params.priceCacheRead as number) >= 0
      ? (params.priceCacheRead as number)
      : pIn;
  const pOut = Math.max(0, Number(params.priceOutput) || 0);

  const inputTokens = totalTokens * inputShare;
  const cachedTokens = inputTokens * cacheShare;
  const freshInputTokens = Math.max(0, inputTokens - cachedTokens);
  const outputTokens = Math.max(0, totalTokens - inputTokens);

  const inputCostUsd = (freshInputTokens / 1_000_000) * pIn;
  const cacheCostUsd = (cachedTokens / 1_000_000) * pCache;
  const outputCostUsd = (outputTokens / 1_000_000) * pOut;
  const totalCostUsd = inputCostUsd + cacheCostUsd + outputCostUsd;
  const totalCostIdr = totalCostUsd * rateRp;
  const blendedPer1MUsd = totalTokens > 0 ? (totalCostUsd / totalTokens) * 1_000_000 : 0;
  const blendedPer1MIdr = blendedPer1MUsd * rateRp;

  return {
    totalTokens,
    inputTokens,
    cachedTokens,
    freshInputTokens,
    outputTokens,
    inputCostUsd,
    cacheCostUsd,
    outputCostUsd,
    totalCostUsd,
    totalCostIdr,
    blendedPer1MUsd,
    blendedPer1MIdr,
  };
}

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
  runcomputerModel: string;
  runcomputerModels: RuncomputerModelMeta[];
  runcomputerCatalogSource: 'live' | 'cache' | 'fallback';
  runcomputerCatalogFetchedAt: number | null;
  runcomputerRateRp: number;
  runcomputerConnected: boolean;
  runcomputerMaskedKey: string | null;
  runcomputerBalance: RuncomputerBalanceInfo | null;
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
  runcomputerModel: string;
} {
  const defaults = {
    provider: 'masterfx' as AiEngineProvider,
    masterfxModel: MASTERFX_DEFAULT_MODEL,
    deatcodeModel: DEATCODE_DEFAULT_MODEL,
    runcomputerModel: RUNCOMPUTER_DEFAULT_MODEL,
  };
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(UI_PREF_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    const provider: AiEngineProvider =
      parsed?.provider === 'deatcode'
        ? 'deatcode'
        : parsed?.provider === 'runcomputer'
          ? 'runcomputer'
          : 'masterfx';
    return {
      provider,
      masterfxModel: normalizeMasterfxModelId(parsed?.masterfxModel),
      deatcodeModel:
        typeof parsed?.deatcodeModel === 'string' && parsed.deatcodeModel.trim()
          ? parsed.deatcodeModel.trim()
          : DEATCODE_DEFAULT_MODEL,
      runcomputerModel:
        typeof parsed?.runcomputerModel === 'string' && parsed.runcomputerModel.trim()
          ? parsed.runcomputerModel.trim()
          : RUNCOMPUTER_DEFAULT_MODEL,
    };
  } catch {
    return defaults;
  }
}

function persistAiPrefs(prefs: {
  provider: AiEngineProvider;
  masterfxModel: string;
  deatcodeModel: string;
  runcomputerModel: string;
}) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      UI_PREF_STORAGE_KEY,
      JSON.stringify({
        provider: prefs.provider,
        masterfxModel: prefs.masterfxModel,
        deatcodeModel: prefs.deatcodeModel,
        runcomputerModel: prefs.runcomputerModel,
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
  runcomputerModel = RUNCOMPUTER_DEFAULT_MODEL
) {
  persistAiPrefs({ provider, masterfxModel, deatcodeModel, runcomputerModel });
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
  private runcomputerSessionToken: string | null = null;
  private runcomputerCatalogPromise: Promise<RuncomputerModelMeta[]> | null = null;
  private runcomputerRestorePromise: Promise<boolean> | null = null;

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
      runcomputerModel: prefs.runcomputerModel,
      runcomputerModels: [],
      runcomputerCatalogSource: 'fallback',
      runcomputerCatalogFetchedAt: null,
      runcomputerRateRp: RUNCOMPUTER_DEFAULT_RATE_RP,
      runcomputerConnected: false,
      runcomputerMaskedKey: null,
      runcomputerBalance: null,
    };

    if (typeof window !== 'undefined') {
      void this.fetchMasterfxModels(false);
      void this.restoreDeatcodeSession();
      void this.restoreRuncomputerSession();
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
      'X-Runcomputer-Model': this.state.runcomputerModel || RUNCOMPUTER_DEFAULT_MODEL,
      ...extra,
    };
    if (this.deatcodeSessionToken) {
      headers['X-Deatcode-Session'] = this.deatcodeSessionToken;
    }
    if (this.runcomputerSessionToken) {
      headers['X-Runcomputer-Session'] = this.runcomputerSessionToken;
    }
    return headers;
  }

  public setProvider(provider: AiEngineProvider): AiConfigState {
    const nextProvider: AiEngineProvider =
      provider === 'deatcode'
        ? 'deatcode'
        : provider === 'runcomputer'
          ? 'runcomputer'
          : 'masterfx';
    persistAiPrefs({
      provider: nextProvider,
      masterfxModel: this.state.masterfxModel,
      deatcodeModel: this.state.deatcodeModel,
      runcomputerModel: this.state.runcomputerModel,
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
      this.state.runcomputerModel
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
      runcomputerModel: this.state.runcomputerModel,
    });
    this.state = {
      ...this.state,
      deatcodeModel: clean,
    };
    this.emit();
    return { ok: true, state: this.state };
  }

  public setRuncomputerModel(modelId: string): { ok: boolean; state: AiConfigState } {
    const clean = (modelId || '').trim() || RUNCOMPUTER_DEFAULT_MODEL;
    persistAiPrefs({
      provider: this.state.provider,
      masterfxModel: this.state.masterfxModel,
      deatcodeModel: this.state.deatcodeModel,
      runcomputerModel: clean,
    });
    this.state = {
      ...this.state,
      runcomputerModel: clean,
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
        runcomputerModel: this.state.runcomputerModel,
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
            runcomputerModel: this.state.runcomputerModel,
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
        runcomputerModel: this.state.runcomputerModel,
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
      runcomputerModel: this.state.runcomputerModel,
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

  public applyRuncomputerSessionToken(token: string | null | undefined) {
    if (typeof token === 'string' && token.startsWith('rc1.')) {
      this.runcomputerSessionToken = token;
    }
  }

  public applyRuncomputerBalance(balance: RuncomputerBalanceInfo | null | undefined) {
    if (!balance || typeof balance !== 'object') return;
    this.state = {
      ...this.state,
      runcomputerBalance: balance,
      ...(Number(balance.rateRp) > 0 ? { runcomputerRateRp: Number(balance.rateRp) } : {}),
    };
    this.emit();
  }

  public recordRuncomputerCompletionMetadata(params: {
    model: string;
    latencyMs?: number;
    switchToModel?: boolean;
  }) {
    const modelId = (params.model || '').trim();
    if (!modelId) return;
    const nextHealth = { ...this.state.modelHealth };
    nextHealth[`runcomputer:${modelId}`] = {
      status: 'ok',
      latencyMs: params.latencyMs,
      checkedAt: Date.now(),
      message: AI_MODEL_READY_MESSAGE,
    };
    this.state = {
      ...this.state,
      modelHealth: nextHealth,
      ...(params.switchToModel ? { runcomputerModel: modelId } : {}),
    };
    if (params.switchToModel) {
      persistAiPrefs({
        provider: this.state.provider,
        masterfxModel: this.state.masterfxModel,
        deatcodeModel: this.state.deatcodeModel,
        runcomputerModel: modelId,
      });
    }
    this.emit();
  }

  public async fetchRuncomputerModels(forceRefresh = false): Promise<RuncomputerModelMeta[]> {
    if (this.runcomputerCatalogPromise && !forceRefresh) {
      return this.runcomputerCatalogPromise;
    }
    const run = (async () => {
      try {
        const res = await fetch(
          `/api/ai/runcomputer/models${forceRefresh ? '?refresh=true' : ''}`,
          {
            method: 'GET',
            headers: this.getRequestHeaders(),
            credentials: 'include',
          }
        );
        if (!res.ok) return this.state.runcomputerModels;
        const data = await res.json();
        const models: RuncomputerModelMeta[] = Array.isArray(data?.models) ? data.models : [];
        let nextModel = this.state.runcomputerModel;
        const currentMatch = models.find((m) => m.id === nextModel);
        const isCurrentUnpricedAuto =
          currentMatch &&
          /^runcomputer\/auto$/i.test(currentMatch.id) &&
          currentMatch.priceInput === 0 &&
          currentMatch.priceOutput === 0;
        if (models.length > 0 && (!currentMatch || isCurrentUnpricedAuto)) {
          const preferred =
            models.find((m) => m.id === RUNCOMPUTER_DEFAULT_MODEL) ||
            models.find(
              (m) => m.billingType === 'token' && (m.priceInput > 0 || m.priceOutput > 0)
            ) ||
            models.find((m) => m.billingType === 'token') ||
            models[0];
          nextModel = preferred.id;
          persistAiPrefs({
            provider: this.state.provider,
            masterfxModel: this.state.masterfxModel,
            deatcodeModel: this.state.deatcodeModel,
            runcomputerModel: nextModel,
          });
        }
        this.state = {
          ...this.state,
          runcomputerModel: nextModel,
          runcomputerModels: models.length > 0 ? models : this.state.runcomputerModels,
          runcomputerCatalogSource:
            data?.source === 'live' ? 'live' : data?.source === 'cache' ? 'cache' : 'fallback',
          runcomputerCatalogFetchedAt: Number(data?.fetchedAt) || Date.now(),
          runcomputerRateRp:
            Number(data?.rateRp) > 0
              ? Number(data.rateRp)
              : this.state.runcomputerRateRp || RUNCOMPUTER_DEFAULT_RATE_RP,
        };
        this.emit();
        return this.state.runcomputerModels;
      } catch {
        return this.state.runcomputerModels;
      }
    })().finally(() => {
      if (this.runcomputerCatalogPromise === run) {
        this.runcomputerCatalogPromise = null;
      }
    });
    this.runcomputerCatalogPromise = run;
    return run;
  }

  public async fetchRuncomputerModelPrice(modelId: string): Promise<RuncomputerModelMeta | null> {
    const clean = (modelId || '').trim();
    if (!clean) return null;
    try {
      const res = await fetch(
        `/api/ai/runcomputer/model-price?model=${encodeURIComponent(clean)}`,
        {
          method: 'GET',
          headers: this.getRequestHeaders(),
          credentials: 'include',
        }
      );
      if (!res.ok) return null;
      const data = await res.json().catch(() => ({}));
      const model: RuncomputerModelMeta | null = data?.model || null;
      if (!model || !model.id) return null;
      const updated = this.state.runcomputerModels.map((m) =>
        m.id === model.id ? { ...m, ...model, priceVerified: Boolean(data?.live || model.priceVerified) } : m
      );
      if (!updated.some((m) => m.id === model.id)) {
        updated.push(model);
      }
      this.state = {
        ...this.state,
        runcomputerModels: updated,
      };
      this.emit();
      return model;
    } catch {
      return null;
    }
  }

  public async restoreRuncomputerSession(): Promise<boolean> {
    if (this.runcomputerRestorePromise) {
      return this.runcomputerRestorePromise;
    }
    const run = (async () => {
      try {
        const res = await fetch('/api/ai/runcomputer/status', {
          method: 'GET',
          headers: this.getRequestHeaders(),
          credentials: 'include',
        });
        const data = await res.json().catch(() => ({}));
        if (res.status === 401 || data?.reason === 'invalid_key') {
          this.runcomputerSessionToken = null;
          if (this.state.runcomputerConnected) {
            this.state = {
              ...this.state,
              runcomputerConnected: false,
              runcomputerMaskedKey: null,
              runcomputerBalance: null,
            };
            this.emit();
          }
          return false;
        }
        if (data?.connected === true) {
          this.applyRuncomputerSessionToken(data?.sessionToken);
          const nextBalance: RuncomputerBalanceInfo | null =
            data?.balance || this.state.runcomputerBalance;
          this.state = {
            ...this.state,
            runcomputerConnected: true,
            runcomputerMaskedKey: data?.maskedKey || this.state.runcomputerMaskedKey || 'rc_live_••••',
            runcomputerBalance: nextBalance,
            ...(nextBalance && Number(nextBalance.rateRp) > 0
              ? { runcomputerRateRp: Number(nextBalance.rateRp) }
              : {}),
          };
          this.emit();
          if (this.state.runcomputerModels.length === 0) {
            void this.fetchRuncomputerModels(false);
          }
          return true;
        }
        return this.state.runcomputerConnected;
      } catch {
        return this.state.runcomputerConnected;
      }
    })().finally(() => {
      if (this.runcomputerRestorePromise === run) {
        this.runcomputerRestorePromise = null;
      }
    });
    this.runcomputerRestorePromise = run;
    return run;
  }

  public async loginRuncomputer(apiKey: string): Promise<{
    ok: boolean;
    error?: string;
    balance?: RuncomputerBalanceInfo | null;
  }> {
    const cleanKey = (apiKey || '').trim();
    if (!cleanKey) {
      return { ok: false, error: 'Masukkan API key RunComputer terlebih dahulu.' };
    }
    try {
      const res = await fetch('/api/ai/runcomputer/login', {
        method: 'POST',
        headers: this.getRequestHeaders(),
        credentials: 'include',
        body: JSON.stringify({ apiKey: cleanKey }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        return {
          ok: false,
          error: data?.error || data?.message || 'API key RunComputer gagal diverifikasi.',
        };
      }
      this.applyRuncomputerSessionToken(data?.sessionToken);
      const balance: RuncomputerBalanceInfo | null = data?.balance || null;
      persistAiPrefs({
        provider: 'runcomputer',
        masterfxModel: this.state.masterfxModel,
        deatcodeModel: this.state.deatcodeModel,
        runcomputerModel: this.state.runcomputerModel,
      });
      this.state = {
        ...this.state,
        provider: 'runcomputer',
        runcomputerConnected: true,
        runcomputerMaskedKey: typeof data?.maskedKey === 'string' ? data.maskedKey : 'rc_live_••••',
        runcomputerBalance: balance,
        ...(balance && Number(balance.rateRp) > 0
          ? { runcomputerRateRp: Number(balance.rateRp) }
          : {}),
      };
      this.emit();
      void this.fetchRuncomputerModels(true);
      return { ok: true, balance };
    } catch {
      return { ok: false, error: 'Gagal terhubung ke server untuk login RunComputer.' };
    }
  }

  public async refreshRuncomputerBalance(): Promise<{
    ok: boolean;
    balance?: RuncomputerBalanceInfo | null;
    error?: string;
  }> {
    try {
      const res = await fetch('/api/ai/runcomputer/status', {
        method: 'GET',
        headers: this.getRequestHeaders(),
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401 || data?.reason === 'invalid_key') {
        this.runcomputerSessionToken = null;
        this.state = {
          ...this.state,
          runcomputerConnected: false,
          runcomputerMaskedKey: null,
          runcomputerBalance: null,
        };
        this.emit();
        return {
          ok: false,
          error:
            data?.error || data?.message || 'Sesi RunComputer berakhir. Silakan login ulang.',
        };
      }
      if (data?.connected === false) {
        if (!this.state.runcomputerConnected) {
          return { ok: false, error: 'Belum login RunComputer.' };
        }
        return { ok: false, error: 'Sesi RunComputer tidak ditemukan. Silakan masuk kembali.' };
      }
      this.applyRuncomputerSessionToken(data?.sessionToken);
      const balance: RuncomputerBalanceInfo | null = data?.balance || this.state.runcomputerBalance;
      this.state = {
        ...this.state,
        runcomputerConnected: true,
        runcomputerMaskedKey: data?.maskedKey || this.state.runcomputerMaskedKey,
        runcomputerBalance: balance,
        ...(balance && Number(balance.rateRp) > 0
          ? { runcomputerRateRp: Number(balance.rateRp) }
          : {}),
      };
      this.emit();
      return { ok: true, balance };
    } catch {
      return { ok: false, error: 'Gagal menyegarkan sisa saldo & token RunComputer sementara.' };
    }
  }

  public async fetchRuncomputerUsage(
    since?: string,
    until?: string
  ): Promise<{ ok: boolean; report?: RuncomputerUsageReport; error?: string }> {
    try {
      const qs = new URLSearchParams();
      if (since) qs.set('since', since);
      if (until) qs.set('until', until);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const res = await fetch(`/api/ai/runcomputer/usage${suffix}`, {
        method: 'GET',
        headers: this.getRequestHeaders(),
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        return {
          ok: false,
          error: data?.error || data?.message || 'Sesi RunComputer berakhir. Silakan login ulang.',
        };
      }
      if (!res.ok || data?.status !== true) {
        return {
          ok: false,
          error: data?.error || data?.message || 'Gagal memuat riwayat pemakaian RunComputer.',
        };
      }
      const rateRp =
        Number(data.rateRp) > 0
          ? Number(data.rateRp)
          : this.state.runcomputerRateRp || RUNCOMPUTER_DEFAULT_RATE_RP;
      const costUsd = Number(data?.totals?.cost_usd) || 0;
      const report: RuncomputerUsageReport = {
        source: data.source === 'live' ? 'live' : 'session',
        note: typeof data.note === 'string' && data.note.trim() ? data.note.trim() : null,
        since: String(data.since || since || ''),
        until: String(data.until || until || ''),
        rateRp,
        rows: Array.isArray(data.rows) ? data.rows : [],
        totals: {
          requests: Number(data?.totals?.requests) || 0,
          prompt_tokens: Number(data?.totals?.prompt_tokens) || 0,
          cached_tokens: Number(data?.totals?.cached_tokens) || 0,
          completion_tokens: Number(data?.totals?.completion_tokens) || 0,
          total_tokens: Number(data?.totals?.total_tokens) || 0,
          cost_usd: costUsd,
          cost_idr: Number(data?.totals?.cost_idr) || costUsd * rateRp,
        },
        checkedAt: Number(data.checkedAt) || Date.now(),
      };
      return { ok: true, report };
    } catch {
      return { ok: false, error: 'Gagal memuat riwayat pemakaian RunComputer dari server.' };
    }
  }

  public async logoutRuncomputer(): Promise<void> {
    const token = this.runcomputerSessionToken;
    this.runcomputerSessionToken = null;
    persistAiPrefs({
      provider: 'masterfx',
      masterfxModel: this.state.masterfxModel,
      deatcodeModel: this.state.deatcodeModel,
      runcomputerModel: this.state.runcomputerModel,
    });
    this.state = {
      ...this.state,
      provider: 'masterfx',
      runcomputerConnected: false,
      runcomputerMaskedKey: null,
      runcomputerBalance: null,
    };
    this.emit();
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'MasterFX',
      };
      if (token) {
        headers['X-Runcomputer-Session'] = token;
      }
      await fetch('/api/ai/runcomputer/logout', {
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
