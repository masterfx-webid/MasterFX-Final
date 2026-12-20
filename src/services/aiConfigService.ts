export type AiEngineType = 'masterfx' | 'deatcode';

export const DEATCODE_CONSOLE_BASE = 'https://console.deatcode.com';
export const DEATCODE_DASHBOARD_URL = 'https://console.deatcode.com/dashboard';
export const DEATCODE_DEFAULT_MODEL = 'gemini-4-hydrogen';
export const DEATCODE_DEFAULT_GATEWAY = 'https://copilot.api-github.com/v1';
export const DEATCODE_TOKENS_PER_UNIT = (1000 / 3300) * 1_000_000;

export const MASTERFX_DEFAULT_MODEL = 'gemini';
export const AI_MODEL_READY_MESSAGE = 'Siap Menemani';
export const AI_MODEL_UNREACHABLE_MESSAGE = 'AI Tidak Bisa Di Hubungi';

export interface ModelHealthEntry {
  status: 'checking' | 'ok' | 'error';
  message: string;
  latencyMs?: number;
  checkedAt: number;
}

export interface MasterfxPrexzyModel {
  id: string;
  name: string;
  endpoint: string;
  provider: string;
  tier: string;
  description: string;
}

export const MASTERFX_PREXZY_MODELS: MasterfxPrexzyModel[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    endpoint: '/ai/gemini',
    provider: 'MasterFX · Google',
    tier: 'Utama',
    description: 'Model default MasterFX AI. Akurat untuk analisa chart multi-timeframe, SMC, dan makro.',
  },
  {
    id: 'chatpro',
    name: 'Swift AI Chat',
    endpoint: '/ai/chatpro',
    provider: 'MasterFX · Swift',
    tier: 'Cepat',
    description: 'Respons sangat cepat dengan penalaran presisi untuk setup entry, SL, dan TP.',
  },
  {
    id: 'powerbrain',
    name: 'PowerBrain AI',
    endpoint: '/ai/powerbrain',
    provider: 'MasterFX · PowerBrain',
    tier: 'Analitis',
    description: 'Pembahasan strategi SMC, order block, likuiditas, dan struktur pasar mendalam.',
  },
  {
    id: 'aiw3',
    name: 'AIW3 Chat',
    endpoint: '/ai/aiw3',
    provider: 'MasterFX · AIW3',
    tier: 'Seimbang',
    description: 'Penalaran trading multi-konteks dengan format penjelasan terstruktur.',
  },
  {
    id: 'concise',
    name: 'Concise AI',
    endpoint: '/ai/concise',
    provider: 'MasterFX · Concise',
    tier: 'Ringkas',
    description: 'Jawaban padat, langsung ke poin setup entry, invalidasi, dan target profit.',
  },
  {
    id: 'openindex',
    name: 'OpenIndex AI',
    endpoint: '/ai/openindex',
    provider: 'MasterFX · OpenIndex',
    tier: 'Riset',
    description: 'Ideal untuk rangkuman konteks pasar, berita global, dan indikator teknikal.',
  },
  {
    id: 'ark',
    name: 'Ark AI',
    endpoint: '/ai/ark',
    provider: 'MasterFX · Ark',
    tier: 'Terstruktur',
    description: 'Menyusun rencana eksekusi trading dan manajemen risiko secara sistematis.',
  },
  {
    id: 'ai-seek',
    name: 'AI Seek',
    endpoint: '/ai/ai-seek',
    provider: 'MasterFX · Seek',
    tier: 'Kontekstual',
    description: 'Analisis korelasi data ekonomi AS, sentimen berita, dan arah instrumen utama.',
  },
];

const VALID_MASTERFX_MODEL_IDS = new Set(MASTERFX_PREXZY_MODELS.map((m) => m.id));

export function normalizeMasterfxModelId(raw?: string | null): string {
  const key = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!key) return MASTERFX_DEFAULT_MODEL;
  if (key === 'jemini' || key === 'jemini-ai' || key === 'gemini-flash') return 'gemini';
  if (key === 'chatbotai' || key === 'chatbot-ai' || key === 'ai-chatpro') return 'chatpro';
  if (key === 'aiw3-chat') return 'aiw3';
  if (key === 'concise-ai') return 'concise';
  if (key === 'openindex-ai') return 'openindex';
  if (key === 'powerbrain-ai') return 'powerbrain';
  if (key === 'ark-ai') return 'ark';
  if (key === 'aiseek') return 'ai-seek';
  return VALID_MASTERFX_MODEL_IDS.has(key) ? key : MASTERFX_DEFAULT_MODEL;
}

const SAVED_PROFILES_STORAGE_KEY = 'masterfx_ai_saved_accounts_v1';
const UI_PREF_STORAGE_KEY = 'masterfx_ai_engine_pref_v1';
const TOKSCALE_LEDGER_STORAGE_KEY = 'masterfx_ai_tokscale_ledger_v1';
const MASTERFX_USAGE_STORAGE_KEY = 'masterfx_ai_masterfx_usage_v1';
const KREDIT_CACHE_STORAGE_KEY = 'masterfx_ai_kredit_v1';

export interface DeatcodeModelInfo {
  id: string;
  name: string;
  vendor: string;
  api_type?: string;
  tier: string;
  max_input?: number;
  max_output?: number;
  price_input?: number;
  price_output?: number;
  price_cache_read?: number;
  multiplier?: number;
  free?: boolean;
}

export interface AiLocalModelUsage {
  model: string;
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

export interface AiLocalUsageStats {
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  lastUsedAt?: number;
  byModel?: AiLocalModelUsage[];
}

export interface DeatcodeApiKeyItem {
  id: string | number;
  name: string;
  keyPrefix: string;
  revoked: boolean;
  dailyLimitUsd: number;
  monthlyLimitUsd: number;
  createdAt: string | null;
}

export interface DeatcodeTopupItem {
  id: string | number;
  refId: string;
  amountUsd: number;
  bonusUsd: number;
  status: string;
  createdAt: string | null;
}

export interface DeatcodeUsageLogItem {
  id: string | number;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  createdAt: string | null;
}

export interface DeatcodeDailyUsagePoint {
  dateKey: string;
  costUsd: number;
  textTokens: number;
  requests: number;
}

export interface DeatcodeTokscaleRow {
  model: string;
  resolved: string | null;
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
}

export interface DeatcodeDashboardData {
  user: {
    name: string | null;
    email: string | null;
  };
  balanceUsd: number;
  balanceIdr: number;
  remainingTokens: number;
  spentUsd: number;
  spentTokens: number;
  promptTokens: number;
  completionTokens: number;
  totalProcessedTokens: number;
  hasPaid: boolean;
  keys: DeatcodeApiKeyItem[];
  topups?: DeatcodeTopupItem[];
  usageLogs?: DeatcodeUsageLogItem[];
  usageSummary?: {
    totalCreditUsd: number;
    totalUsageUsd: number;
    totalActivities: number;
    thirtyDayCostUsd: number;
    thirtyDayTextTokens: number;
    dailySeries: DeatcodeDailyUsagePoint[];
  };
  tokscale?: {
    since: string;
    until: string;
    rows: DeatcodeTokscaleRow[];
  };
  gatewayBaseUrl?: string;
  gatewayUrl?: string;
  fetchedAt: number;
}

export interface SavedAiProfile {
  id: string;
  label: string;
  email: string | null;
  maskedApiKey: string | null;
  hasConsoleAuth: boolean;
  gatewayUrl: string;
  selectedModel: string;
  connectedAt: number;
  sealedProfile: string;
}

export interface PersistedTokscaleBucket {
  keyId: string;
  dateYmd: string;
  model: string;
  resolved: string;
  requests: number;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  costUsd: number;
  updatedAt: number;
}

export interface MasterfxUsageStats {
  requests: number;
  lastModel: string;
  lastUsedAt: number | null;
  byModel: Record<string, number>;
}

export interface DeatcodeKreditInfo {
  balanceUsd: number;
  balanceIdr: number;
  remainingTokens: number;
  rupiahPerUsd: number;
  hasPaid: boolean;
  plan: string;
  fetchedAt: number;
}

export interface AiConfigState {
  initialized: boolean;
  authenticated: boolean;
  activeEngine: AiEngineType;
  selectedModel: string;
  masterfxModel: string;
  hasApiKey: boolean;
  maskedApiKey: string | null;
  hasConsoleAuth: boolean;
  user: {
    name: string | null;
    email: string | null;
  };
  gatewayUrl: string;
  connectedAt: number | null;
  lowBalanceWarning: boolean;
  kredit: DeatcodeKreditInfo | null;
  localUsage: AiLocalUsageStats;
  masterfxUsage: MasterfxUsageStats;
  tokscaleLedger: PersistedTokscaleBucket[];
  consoleLinked: boolean;
  consoleExpired: boolean;
  rateRp: number;
  models: DeatcodeModelInfo[];
  dashboard: DeatcodeDashboardData | null;
  savedProfiles: SavedAiProfile[];
  modelHealth: Record<string, ModelHealthEntry>;
}

export function formatDeatcodeTokens(tokens: number): string {
  const t = Number(tokens) || 0;
  const sign = t < 0 ? '−' : '';
  const r = Math.abs(t);
  const fmt = (div: number, maxFrac: number, unit: string) =>
    `${sign}${(r / div).toLocaleString('id-ID', { maximumFractionDigits: maxFrac })} ${unit} token`;

  if (r >= 999_500_000) return fmt(1_000_000_000, 2, 'miliar');
  if (r >= 99_950_000) return fmt(1_000_000, 0, 'juta');
  if (r >= 9_995_000) return fmt(1_000_000, 1, 'juta');
  if (r >= 999_500) return fmt(1_000_000, 2, 'juta');
  if (r >= 99_950) return fmt(1_000, 0, 'ribu');
  return `${sign}${Math.round(r).toLocaleString('id-ID')} token`;
}

export function formatDeatcodeUsdAsTokens(usd: number): string {
  return formatDeatcodeTokens((Number(usd) || 0) * DEATCODE_TOKENS_PER_UNIT);
}

export function formatDeatcodeModelName(modelId = ''): string {
  return modelId
    .replace(/^deatcode-/, '')
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function formatIdrCurrency(amount: number): string {
  return `Rp ${Math.max(0, Math.round(Number(amount) || 0)).toLocaleString('id-ID')}`;
}

export function estimateModelUsdPerRequest(
  model?: DeatcodeModelInfo | null,
  avgPromptTokens = 1200,
  avgCompletionTokens = 600
): number {
  if (!model || model.free) return 0;
  const pIn = Number(model.price_input) || 0.34;
  const pOut = Number(model.price_output) || 46.08;
  return (pIn * avgPromptTokens + pOut * avgCompletionTokens) / 1_000_000;
}

export function estimateLocalUsageUsd(
  localUsage: AiLocalUsageStats,
  models: DeatcodeModelInfo[]
): number {
  const byModel = localUsage?.byModel || [];
  if (byModel.length > 0) {
    let sum = 0;
    for (const entry of byModel) {
      const m = models.find((item) => item.id === entry.model);
      if (m?.free) continue;
      const pIn = Number(m?.price_input) || 0.34;
      const pOut = Number(m?.price_output) || 46.08;
      sum += (pIn * entry.promptTokens + pOut * entry.completionTokens) / 1_000_000;
    }
    return sum;
  }
  return (0.34 * (localUsage.promptTokens || 0) + 46.08 * (localUsage.completionTokens || 0)) / 1_000_000;
}

function loadSavedProfiles(): SavedAiProfile[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(SAVED_PROFILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item: any) =>
        item &&
        typeof item.id === 'string' &&
        typeof item.sealedProfile === 'string' &&
        item.sealedProfile.startsWith('v1.')
    );
  } catch {
    return [];
  }
}

function persistSavedProfiles(list: SavedAiProfile[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(SAVED_PROFILES_STORAGE_KEY, JSON.stringify(list.slice(0, 6)));
  } catch {
    // ignore storage quota errors
  }
}

function toUtcYmdNow(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function loadTokscaleLedger(): PersistedTokscaleBucket[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(TOKSCALE_LEDGER_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((b: any) => b && typeof b.model === 'string' && typeof b.dateYmd === 'string')
      .map((b: any) => ({
        keyId: String(b.keyId || 'deatcode'),
        dateYmd: String(b.dateYmd),
        model: String(b.model),
        resolved: String(b.resolved || b.model),
        requests: Number(b.requests) || 0,
        promptTokens: Number(b.promptTokens) || 0,
        completionTokens: Number(b.completionTokens) || 0,
        totalTokens: Number(b.totalTokens) || 0,
        costUsd: Number(b.costUsd) || 0,
        updatedAt: Number(b.updatedAt) || Date.now(),
      }));
  } catch {
    return [];
  }
}

function persistTokscaleLedger(list: PersistedTokscaleBucket[]) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TOKSCALE_LEDGER_STORAGE_KEY, JSON.stringify(list.slice(-300)));
  } catch {
    // ignore quota errors
  }
}

function loadMasterfxUsage(): MasterfxUsageStats {
  if (typeof window === 'undefined') {
    return { requests: 0, lastModel: MASTERFX_DEFAULT_MODEL, lastUsedAt: null, byModel: {} };
  }
  try {
    const raw = window.localStorage.getItem(MASTERFX_USAGE_STORAGE_KEY);
    if (!raw) return { requests: 0, lastModel: MASTERFX_DEFAULT_MODEL, lastUsedAt: null, byModel: {} };
    const parsed = JSON.parse(raw);
    return {
      requests: Number(parsed?.requests) || 0,
      lastModel: normalizeMasterfxModelId(parsed?.lastModel),
      lastUsedAt: Number(parsed?.lastUsedAt) || null,
      byModel: parsed?.byModel && typeof parsed.byModel === 'object' ? parsed.byModel : {},
    };
  } catch {
    return { requests: 0, lastModel: MASTERFX_DEFAULT_MODEL, lastUsedAt: null, byModel: {} };
  }
}

function persistMasterfxUsage(stats: MasterfxUsageStats) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(MASTERFX_USAGE_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // ignore
  }
}

function loadCachedKredit(keyId?: string | null): DeatcodeKreditInfo | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(KREDIT_CACHE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.balanceUsd !== 'number') return null;
    if (keyId && parsed.keyId && parsed.keyId !== keyId) return null;
    return {
      balanceUsd: Number(parsed.balanceUsd) || 0,
      balanceIdr: Number(parsed.balanceIdr) || 0,
      remainingTokens: Number(parsed.remainingTokens) || 0,
      rupiahPerUsd: Number(parsed.rupiahPerUsd) || 1000,
      hasPaid: Boolean(parsed.hasPaid),
      plan: String(parsed.plan || ''),
      fetchedAt: Number(parsed.fetchedAt) || Date.now(),
    };
  } catch {
    return null;
  }
}

function persistCachedKredit(kredit: DeatcodeKreditInfo | null, keyId?: string | null) {
  if (typeof window === 'undefined') return;
  try {
    if (!kredit) {
      window.localStorage.removeItem(KREDIT_CACHE_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(
      KREDIT_CACHE_STORAGE_KEY,
      JSON.stringify({ ...kredit, keyId: keyId || 'deatcode' })
    );
  } catch {
    // ignore
  }
}

function aggregateLocalUsageFromLedger(
  ledger: PersistedTokscaleBucket[],
  maskedApiKey: string | null,
  serverUsage?: AiLocalUsageStats | null
): AiLocalUsageStats {
  const keyId = maskedApiKey || 'deatcode';
  const relevant = ledger.filter((b) => !maskedApiKey || b.keyId === keyId || b.keyId === 'deatcode');
  const byModelMap = new Map<string, AiLocalModelUsage>();
  let requests = 0;
  let promptTokens = 0;
  let completionTokens = 0;
  let totalTokens = 0;
  let lastUsedAt = 0;

  for (const b of relevant) {
    requests += b.requests;
    promptTokens += b.promptTokens;
    completionTokens += b.completionTokens;
    totalTokens += b.totalTokens;
    if (b.updatedAt > lastUsedAt) lastUsedAt = b.updatedAt;
    const prev = byModelMap.get(b.model) || {
      model: b.model,
      requests: 0,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
    };
    prev.requests += b.requests;
    prev.promptTokens += b.promptTokens;
    prev.completionTokens += b.completionTokens;
    prev.totalTokens += b.totalTokens;
    byModelMap.set(b.model, prev);
  }

  const srvReq = Number(serverUsage?.requests) || 0;
  const srvTot = Number(serverUsage?.totalTokens) || 0;
  if (srvReq > requests || srvTot > totalTokens) {
    return {
      requests: Math.max(requests, srvReq),
      promptTokens: Math.max(promptTokens, Number(serverUsage?.promptTokens) || 0),
      completionTokens: Math.max(completionTokens, Number(serverUsage?.completionTokens) || 0),
      totalTokens: Math.max(totalTokens, srvTot),
      lastUsedAt: Math.max(lastUsedAt, Number(serverUsage?.lastUsedAt) || 0) || undefined,
      byModel:
        (serverUsage?.byModel?.length || 0) >= byModelMap.size
          ? serverUsage?.byModel
          : Array.from(byModelMap.values()),
    };
  }

  return {
    requests,
    promptTokens,
    completionTokens,
    totalTokens,
    lastUsedAt: lastUsedAt || undefined,
    byModel: Array.from(byModelMap.values()),
  };
}

function loadUiPref(): { activeEngine: AiEngineType; selectedModel: string; masterfxModel: string } {
  if (typeof window === 'undefined') {
    return {
      activeEngine: 'masterfx',
      selectedModel: DEATCODE_DEFAULT_MODEL,
      masterfxModel: MASTERFX_DEFAULT_MODEL,
    };
  }
  try {
    const raw = window.localStorage.getItem(UI_PREF_STORAGE_KEY);
    if (!raw) {
      return {
        activeEngine: 'masterfx',
        selectedModel: DEATCODE_DEFAULT_MODEL,
        masterfxModel: MASTERFX_DEFAULT_MODEL,
      };
    }
    const parsed = JSON.parse(raw);
    return {
      activeEngine: parsed?.activeEngine === 'deatcode' ? 'deatcode' : 'masterfx',
      selectedModel:
        typeof parsed?.selectedModel === 'string' && parsed.selectedModel.trim()
          ? parsed.selectedModel.trim()
          : DEATCODE_DEFAULT_MODEL,
      masterfxModel: normalizeMasterfxModelId(parsed?.masterfxModel),
    };
  } catch {
    return {
      activeEngine: 'masterfx',
      selectedModel: DEATCODE_DEFAULT_MODEL,
      masterfxModel: MASTERFX_DEFAULT_MODEL,
    };
  }
}

function persistUiPref(activeEngine: AiEngineType, selectedModel: string, masterfxModel: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      UI_PREF_STORAGE_KEY,
      JSON.stringify({ activeEngine, selectedModel, masterfxModel })
    );
  } catch {
    // ignore
  }
}

class AiConfigService {
  // Held strictly in RAM for iframe cookie-blocked fallback (never persisted raw to storage)
  private memorySessionToken: string | null = null;
  private listeners = new Set<() => void>();
  private state: AiConfigState;
  private sessionFetchPromise: Promise<void> | null = null;

  constructor() {
    const pref = loadUiPref();
    const tokscaleLedger = loadTokscaleLedger();
    const masterfxUsage = loadMasterfxUsage();
    this.state = {
      initialized: false,
      authenticated: false,
      activeEngine: pref.activeEngine,
      selectedModel: pref.selectedModel,
      masterfxModel: pref.masterfxModel,
      hasApiKey: false,
      maskedApiKey: null,
      hasConsoleAuth: false,
      user: { name: null, email: null },
      gatewayUrl: DEATCODE_DEFAULT_GATEWAY,
      connectedAt: null,
      lowBalanceWarning: false,
      kredit: loadCachedKredit(null),
      localUsage: aggregateLocalUsageFromLedger(tokscaleLedger, null, null),
      masterfxUsage,
      tokscaleLedger,
      consoleLinked: false,
      consoleExpired: false,
      rateRp: 1000,
      models: [],
      dashboard: null,
      savedProfiles: loadSavedProfiles(),
      modelHealth: {},
    };

    if (typeof window !== 'undefined') {
      void this.refreshSession();
    }
  }

  public getState(): AiConfigState {
    return this.state;
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    for (const fn of this.listeners) {
      try {
        fn();
      } catch {
        // ignore listener failure
      }
    }
  }

  public getRequestHeaders(extra: Record<string, string> = {}): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'MasterFX',
      'X-AI-Engine-Preference': this.state.activeEngine,
      'X-MasterFX-Model': this.state.masterfxModel || MASTERFX_DEFAULT_MODEL,
      ...extra,
    };
    if (this.memorySessionToken) {
      headers['X-AI-Session'] = this.memorySessionToken;
    }
    return headers;
  }

  private applyServerPayload(
    data: any,
    sealedProfileOverride?: string,
    options?: { fromSessionRefresh?: boolean }
  ) {
    if (typeof data?.sessionToken === 'string' && data.sessionToken.trim()) {
      this.memorySessionToken = data.sessionToken.trim();
    }

    const authenticated = Boolean(data?.authenticated);
    const hasApiKey = Boolean(data?.hasApiKey);
    const hasServerSession = Boolean(data?.hasSession) || authenticated;

    const shouldKeepLocalPreference = Boolean(options?.fromSessionRefresh && !hasServerSession);

    const activeEngine: AiEngineType = shouldKeepLocalPreference
      ? this.state.activeEngine === 'deatcode' && hasApiKey
        ? 'deatcode'
        : 'masterfx'
      : data?.activeEngine === 'deatcode' && hasApiKey
      ? 'deatcode'
      : 'masterfx';

    const selectedModel = shouldKeepLocalPreference
      ? this.state.selectedModel || DEATCODE_DEFAULT_MODEL
      : typeof data?.selectedModel === 'string' && data.selectedModel.trim()
      ? data.selectedModel.trim()
      : this.state.selectedModel || DEATCODE_DEFAULT_MODEL;

    const masterfxModel = shouldKeepLocalPreference
      ? normalizeMasterfxModelId(this.state.masterfxModel)
      : typeof data?.masterfxModel === 'string' && data.masterfxModel.trim()
      ? normalizeMasterfxModelId(data.masterfxModel)
      : normalizeMasterfxModelId(this.state.masterfxModel);

    persistUiPref(activeEngine, selectedModel, masterfxModel);

    let nextSaved = this.state.savedProfiles;
    const sealedProfile =
      sealedProfileOverride ||
      (typeof data?.sealedProfile === 'string' ? data.sealedProfile.trim() : '');

    if (authenticated && sealedProfile && sealedProfile.startsWith('v1.')) {
      const email = data?.user?.email || null;
      const masked = data?.maskedApiKey || null;
      const profileId = email ? `email:${email.toLowerCase()}` : `key:${masked || 'deatcode'}`;
      const label = data?.user?.name || email || masked || 'DeatCode AI Gateway';
      const entry: SavedAiProfile = {
        id: profileId,
        label,
        email,
        maskedApiKey: masked,
        hasConsoleAuth: Boolean(data?.hasConsoleAuth),
        gatewayUrl: data?.gatewayUrl || DEATCODE_DEFAULT_GATEWAY,
        selectedModel,
        connectedAt: Number(data?.connectedAt) || Date.now(),
        sealedProfile,
      };
      nextSaved = [entry, ...nextSaved.filter((p) => p.id !== profileId)].slice(0, 6);
      persistSavedProfiles(nextSaved);
    }

    const nextMaskedKey: string | null = data?.maskedApiKey || null;
    const mergedLocalUsage = aggregateLocalUsageFromLedger(
      this.state.tokscaleLedger,
      nextMaskedKey,
      data?.localUsage || this.state.localUsage
    );

    let nextKredit: DeatcodeKreditInfo | null = hasApiKey
      ? this.state.kredit || loadCachedKredit(nextMaskedKey)
      : null;
    if (data?.kredit && typeof data.kredit.balanceUsd === 'number') {
      nextKredit = {
        balanceUsd: Number(data.kredit.balanceUsd) || 0,
        balanceIdr: Number(data.kredit.balanceIdr) || 0,
        remainingTokens: Number(data.kredit.remainingTokens) || 0,
        rupiahPerUsd: Number(data.kredit.rupiahPerUsd) || 1000,
        hasPaid: Boolean(data.kredit.hasPaid),
        plan: String(data.kredit.plan || ''),
        fetchedAt: Number(data.kredit.fetchedAt) || Date.now(),
      };
      persistCachedKredit(nextKredit, nextMaskedKey);
    } else if (!hasApiKey) {
      persistCachedKredit(null);
    }

    this.state = {
      ...this.state,
      initialized: true,
      authenticated,
      activeEngine,
      selectedModel,
      masterfxModel,
      hasApiKey,
      maskedApiKey: nextMaskedKey,
      hasConsoleAuth: Boolean(data?.hasConsoleAuth),
      user: {
        name: data?.user?.name || null,
        email: data?.user?.email || null,
      },
      gatewayUrl: data?.gatewayUrl || DEATCODE_DEFAULT_GATEWAY,
      connectedAt: data?.connectedAt || null,
      lowBalanceWarning: Boolean(data?.lowBalanceWarning),
      kredit: nextKredit,
      localUsage: mergedLocalUsage,
      consoleLinked:
        typeof data?.consoleLinked === 'boolean' ? data.consoleLinked : this.state.consoleLinked,
      consoleExpired:
        typeof data?.consoleExpired === 'boolean' ? data.consoleExpired : this.state.consoleExpired,
      rateRp: typeof data?.rateRp === 'number' ? data.rateRp : this.state.rateRp,
      dashboard: data?.dashboard !== undefined ? data.dashboard : this.state.dashboard,
      savedProfiles: nextSaved,
    };

    this.emit();
  }

  public recordCompletionMetadata(payload: {
    engine?: AiEngineType;
    model?: string;
    resolvedModel?: string;
    costUsd?: number;
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
    kredit?: DeatcodeKreditInfo | null;
    localUsage?: AiLocalUsageStats;
    sessionToken?: string;
    cached?: boolean;
  }) {
    if (typeof payload.sessionToken === 'string' && payload.sessionToken.trim()) {
      this.memorySessionToken = payload.sessionToken.trim();
    }

    let nextLedger = this.state.tokscaleLedger;
    let nextMasterfxUsage = this.state.masterfxUsage;

    if (!payload.cached) {
      if (payload.engine === 'masterfx') {
        const mName = normalizeMasterfxModelId(payload.model || this.state.masterfxModel);
        nextMasterfxUsage = {
          requests: this.state.masterfxUsage.requests + 1,
          lastModel: mName,
          lastUsedAt: Date.now(),
          byModel: {
            ...this.state.masterfxUsage.byModel,
            [mName]: (this.state.masterfxUsage.byModel[mName] || 0) + 1,
          },
        };
        persistMasterfxUsage(nextMasterfxUsage);
        // A real successful reply confirms this model is currently reachable
        this.state = {
          ...this.state,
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
      } else if (payload.engine === 'deatcode' || payload.usage || payload.localUsage) {
        const pTok = Number(payload.usage?.prompt_tokens) || 0;
        const cTok = Number(payload.usage?.completion_tokens) || 0;
        const tTok = Number(payload.usage?.total_tokens) || pTok + cTok;
        const modelId = payload.model || this.state.selectedModel || DEATCODE_DEFAULT_MODEL;
        const resolvedId = payload.resolvedModel || modelId;

        if (tTok > 0 || payload.usage) {
          const modelMeta =
            this.state.models.find((m) => m.id === modelId) ||
            this.state.models.find((m) => m.id === resolvedId);
          const computedUsd =
            typeof payload.costUsd === 'number' && Number.isFinite(payload.costUsd)
              ? payload.costUsd
              : modelMeta?.free
              ? 0
              : ((Number(modelMeta?.price_input) || 0.34) * pTok +
                  (Number(modelMeta?.price_output) || 46.08) * cTok) /
                1_000_000;

          const dateYmd = toUtcYmdNow();
          const keyId = this.state.maskedApiKey || 'deatcode';
          const updated = [...nextLedger];
          const idx = updated.findIndex(
            (b) => b.keyId === keyId && b.dateYmd === dateYmd && b.model === modelId && b.resolved === resolvedId
          );
          if (idx >= 0) {
            updated[idx] = {
              ...updated[idx],
              requests: updated[idx].requests + 1,
              promptTokens: updated[idx].promptTokens + pTok,
              completionTokens: updated[idx].completionTokens + cTok,
              totalTokens: updated[idx].totalTokens + tTok,
              costUsd: updated[idx].costUsd + computedUsd,
              updatedAt: Date.now(),
            };
          } else {
            updated.push({
              keyId,
              dateYmd,
              model: modelId,
              resolved: resolvedId,
              requests: 1,
              promptTokens: pTok,
              completionTokens: cTok,
              totalTokens: tTok,
              costUsd: computedUsd,
              updatedAt: Date.now(),
            });
          }
          nextLedger = updated;
          persistTokscaleLedger(nextLedger);
        }
      }
    }

    const mergedLocalUsage = aggregateLocalUsageFromLedger(
      nextLedger,
      this.state.maskedApiKey,
      payload.localUsage || this.state.localUsage
    );

    let nextKredit = this.state.kredit;
    if (payload.kredit && typeof payload.kredit.balanceUsd === 'number') {
      nextKredit = payload.kredit;
      persistCachedKredit(nextKredit, this.state.maskedApiKey);
    }

    this.state = {
      ...this.state,
      tokscaleLedger: nextLedger,
      masterfxUsage: nextMasterfxUsage,
      kredit: nextKredit,
      localUsage: mergedLocalUsage,
    };
    this.emit();
  }

  public getTokscaleReport(sinceYmd?: string, untilYmd?: string): {
    rows: DeatcodeTokscaleRow[];
    totals: {
      requests: number;
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      costUsd: number;
    };
  } {
    const keyId = this.state.maskedApiKey || 'deatcode';
    const byKey = this.state.tokscaleLedger.filter((b) => {
      if (this.state.maskedApiKey && b.keyId !== keyId && b.keyId !== 'deatcode') return false;
      if (sinceYmd && b.dateYmd < sinceYmd) return false;
      if (untilYmd && b.dateYmd > untilYmd) return false;
      return true;
    });

    const grouped = new Map<string, DeatcodeTokscaleRow>();
    for (const b of byKey) {
      const k = `${b.model}::${b.resolved}`;
      const cur = grouped.get(k) || {
        model: b.model,
        resolved: b.resolved,
        requests: 0,
        promptTokens: 0,
        completionTokens: 0,
        totalTokens: 0,
        costUsd: 0,
      };
      cur.requests += b.requests;
      cur.promptTokens += b.promptTokens;
      cur.completionTokens += b.completionTokens;
      cur.totalTokens += b.totalTokens;
      cur.costUsd += b.costUsd;
      grouped.set(k, cur);
    }

    // Fallback to server session byModel if persisted ledger is empty for this key
    if (grouped.size === 0 && (this.state.localUsage.byModel?.length || 0) > 0) {
      for (const m of this.state.localUsage.byModel || []) {
        const meta = this.state.models.find((item) => item.id === m.model);
        const estCost = meta?.free
          ? 0
          : ((Number(meta?.price_input) || 0.34) * m.promptTokens +
              (Number(meta?.price_output) || 46.08) * m.completionTokens) /
            1_000_000;
        grouped.set(`${m.model}::${m.model}`, {
          model: m.model,
          resolved: m.model,
          requests: m.requests,
          promptTokens: m.promptTokens,
          completionTokens: m.completionTokens,
          totalTokens: m.totalTokens,
          costUsd: estCost,
        });
      }
    }

    const rows = Array.from(grouped.values()).sort((a, b) => b.totalTokens - a.totalTokens);
    const totals = rows.reduce(
      (acc, r) => {
        acc.requests += r.requests;
        acc.promptTokens += r.promptTokens;
        acc.completionTokens += r.completionTokens;
        acc.totalTokens += r.totalTokens;
        acc.costUsd += r.costUsd;
        return acc;
      },
      { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0, costUsd: 0 }
    );
    return { rows, totals };
  }

  public async refreshSession(): Promise<AiConfigState> {
    if (this.sessionFetchPromise) {
      await this.sessionFetchPromise;
      return this.state;
    }

    this.sessionFetchPromise = (async () => {
      try {
        const res = await fetch('/api/ai/session', {
          method: 'GET',
          credentials: 'include',
          headers: this.getRequestHeaders(),
        });
        if (res.ok) {
          const data = await res.json();
          this.applyServerPayload(data, undefined, { fromSessionRefresh: true });
        } else {
          this.state = { ...this.state, initialized: true };
          this.emit();
        }
      } catch {
        this.state = { ...this.state, initialized: true };
        this.emit();
      } finally {
        this.sessionFetchPromise = null;
      }
    })();

    await this.sessionFetchPromise;
    return this.state;
  }

  public async fetchModels(forceRefresh = false): Promise<DeatcodeModelInfo[]> {
    try {
      const url = forceRefresh ? '/api/ai/models?refresh=true' : '/api/ai/models';
      const res = await fetch(url, {
        method: 'GET',
        credentials: 'include',
        headers: this.getRequestHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        const models = Array.isArray(data?.models) ? data.models : [];
        this.state = {
          ...this.state,
          gatewayUrl: data?.gateway_url || this.state.gatewayUrl,
          rateRp: Number(data?.rate_rp) || this.state.rateRp,
          models,
        };
        this.emit();
        return models;
      }
    } catch {
      // ignore network error
    }
    return this.state.models;
  }

  public async fetchDashboard(): Promise<{
    ok: boolean;
    error?: string;
    state: AiConfigState;
  }> {
    try {
      const res = await fetch('/api/ai/dashboard', {
        method: 'GET',
        credentials: 'include',
        headers: this.getRequestHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          ok: false,
          error: data?.message || 'Gagal memuat dashboard DeatCode.',
          state: this.state,
        };
      }
      this.applyServerPayload(data);
      return { ok: true, state: this.state };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || 'Gagal menghubungi server DeatCode.',
        state: this.state,
      };
    }
  }

  public async fetchTokscale(
    since: string,
    until: string
  ): Promise<{
    ok: boolean;
    rows: DeatcodeTokscaleRow[];
    error?: string;
  }> {
    try {
      const qs = `?since=${encodeURIComponent(since)}&until=${encodeURIComponent(until)}`;
      const res = await fetch(`/api/ai/tokscale${qs}`, {
        method: 'GET',
        credentials: 'include',
        headers: this.getRequestHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.status === 'error') {
        return {
          ok: false,
          rows: [],
          error: data?.message || 'Gagal memuat data perhitungan Tokscale.',
        };
      }
      const rows: DeatcodeTokscaleRow[] = Array.isArray(data?.rows) ? data.rows : [];
      if (this.state.dashboard) {
        this.state = {
          ...this.state,
          dashboard: {
            ...this.state.dashboard,
            tokscale: { since, until, rows },
          },
        };
        this.emit();
      }
      return { ok: true, rows };
    } catch (err: any) {
      return {
        ok: false,
        rows: [],
        error: err?.message || 'Gagal menghubungi server Tokscale.',
      };
    }
  }

  public async connectWithApiKey(
    apiKey: string,
    selectedModel?: string
  ): Promise<{ ok: boolean; error?: string; state: AiConfigState }> {
    try {
      const res = await fetch('/api/ai/connect', {
        method: 'POST',
        credentials: 'include',
        headers: this.getRequestHeaders(),
        body: JSON.stringify({
          apiKey: apiKey.trim(),
          selectedModel: selectedModel || this.state.selectedModel,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.status === 'error') {
        return {
          ok: false,
          error: data?.message || 'Gagal menghubungkan API Key DeatCode.',
          state: this.state,
        };
      }
      this.applyServerPayload(data);
      if (!this.state.kredit || this.state.hasConsoleAuth) {
        await this.fetchDashboard();
      }
      return { ok: true, state: this.state };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || 'Terjadi gangguan jaringan saat memverifikasi API Key.',
        state: this.state,
      };
    }
  }

  public async connectWithCredentials(params: {
    apiKey?: string;
    email?: string;
    password?: string;
    selectedModel?: string;
  }): Promise<{ ok: boolean; error?: string; state: AiConfigState }> {
    try {
      const res = await fetch('/api/ai/connect', {
        method: 'POST',
        credentials: 'include',
        headers: this.getRequestHeaders(),
        body: JSON.stringify({
          ...(params.apiKey?.trim() ? { apiKey: params.apiKey.trim() } : {}),
          ...(params.email?.trim() ? { email: params.email.trim() } : {}),
          ...(params.password ? { password: params.password } : {}),
          selectedModel: params.selectedModel || this.state.selectedModel,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.status === 'error') {
        return {
          ok: false,
          error: data?.message || 'Gagal menghubungkan kredensial DeatCode.',
          state: this.state,
        };
      }
      this.applyServerPayload(data);
      if (this.state.hasConsoleAuth) {
        await this.fetchDashboard();
      }
      return { ok: true, state: this.state };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || 'Gagal terhubung ke Console DeatCode.',
        state: this.state,
      };
    }
  }

  public async connectWithConsole(
    email: string,
    password: string,
    selectedModel?: string
  ): Promise<{ ok: boolean; error?: string; state: AiConfigState }> {
    return this.connectWithCredentials({ email, password, selectedModel });
  }

  public async testConnection(): Promise<{
    ok: boolean;
    lowBalance?: boolean;
    latencyMs?: number;
    message?: string;
    error?: string;
  }> {
    try {
      const res = await fetch('/api/ai/test', {
        method: 'POST',
        credentials: 'include',
        headers: this.getRequestHeaders(),
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (data?.authenticated !== undefined) {
        this.applyServerPayload(data);
      }
      if (!res.ok || !data?.ok) {
        return {
          ok: false,
          lowBalance: Boolean(data?.lowBalance),
          latencyMs: Number(data?.latencyMs) || undefined,
          error: data?.message || 'Uji koneksi ke Gateway DeatCode gagal.',
        };
      }
      return {
        ok: true,
        lowBalance: Boolean(data?.lowBalance),
        latencyMs: Number(data?.latencyMs) || undefined,
        message: data?.message || 'Koneksi Gateway DeatCode OK.',
      };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || 'Gagal menguji koneksi DeatCode.',
      };
    }
  }

  private modelCheckSeqMap = new Map<string, number>();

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
    engine: AiEngineType,
    modelId: string,
    signal?: AbortSignal
  ): Promise<{
    ok: boolean;
    engine: AiEngineType;
    model: string;
    latencyMs?: number;
    message: string;
  }> {
    const key = `${engine}:${modelId}`;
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
        credentials: 'include',
        headers: this.getRequestHeaders(),
        body: JSON.stringify({ engine, model: modelId }),
        signal,
      });
      const data = await res.json().catch(() => ({}));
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
      }

      return {
        ok,
        engine,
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
      }
      return {
        ok: false,
        engine,
        model: modelId,
        message: AI_MODEL_UNREACHABLE_MESSAGE,
      };
    }
  }

  private bulkCheckInFlight: Promise<void> | null = null;

  public async checkAllMasterfxModels(force = false): Promise<void> {
    if (this.bulkCheckInFlight) {
      await this.bulkCheckInFlight;
      return;
    }

    const now = Date.now();
    const STALE_MS = 45 * 1000;
    const targets = MASTERFX_PREXZY_MODELS.filter((m) => {
      if (force) return true;
      const entry = this.state.modelHealth[`masterfx:${m.id}`];
      if (!entry) return true;
      if (entry.status === 'checking') return false;
      return now - entry.checkedAt > STALE_MS;
    });

    if (targets.length === 0) return;

    // Mark all target models as checking immediately in one atomic render so UI feels unified & symmetrical
    const nextHealth = { ...this.state.modelHealth };
    for (const m of targets) {
      const k = `masterfx:${m.id}`;
      nextHealth[k] = {
        status: 'checking',
        message: 'Mengecek...',
        latencyMs: nextHealth[k]?.latencyMs,
        checkedAt: now,
      };
    }
    this.state = { ...this.state, modelHealth: nextHealth };
    this.emit();

    const run = Promise.allSettled(
      targets.map((m) => this.checkModelHealth('masterfx', m.id))
    ).then(() => {
      this.bulkCheckInFlight = null;
    });

    this.bulkCheckInFlight = run;
    await run;
  }

  public async reconnectSaved(
    profile: SavedAiProfile
  ): Promise<{ ok: boolean; error?: string; state: AiConfigState }> {
    try {
      const res = await fetch('/api/ai/connect', {
        method: 'POST',
        credentials: 'include',
        headers: this.getRequestHeaders(),
        body: JSON.stringify({
          sealedToken: profile.sealedProfile,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.status === 'error') {
        return {
          ok: false,
          error: data?.message || 'Gagal masuk ulang menggunakan akun tersimpan.',
          state: this.state,
        };
      }
      this.applyServerPayload(data);
      if (!this.state.kredit || this.state.hasConsoleAuth) {
        await this.fetchDashboard();
      }
      return { ok: true, state: this.state };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || 'Gagal terhubung ulang.',
        state: this.state,
      };
    }
  }

  public async provisionApiKey(): Promise<{ ok: boolean; error?: string; state: AiConfigState }> {
    try {
      const res = await fetch('/api/ai/provision-key', {
        method: 'POST',
        credentials: 'include',
        headers: this.getRequestHeaders(),
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.status === 'error') {
        return {
          ok: false,
          error: data?.message || 'Gagal membuat API Key otomatis di DeatCode.',
          state: this.state,
        };
      }
      this.applyServerPayload(data);
      await this.fetchDashboard();
      return { ok: true, state: this.state };
    } catch (err: any) {
      return {
        ok: false,
        error: err?.message || 'Gagal membuat API Key.',
        state: this.state,
      };
    }
  }

  public async setEngineAndModel(
    activeEngine: AiEngineType,
    selectedModel?: string,
    masterfxModel?: string
  ): Promise<{ ok: boolean; error?: string; state: AiConfigState }> {
    const nextModel = selectedModel || this.state.selectedModel || DEATCODE_DEFAULT_MODEL;
    const nextMasterfxModel = normalizeMasterfxModelId(
      masterfxModel ?? this.state.masterfxModel
    );
    const nextEngine: AiEngineType =
      activeEngine === 'deatcode' && this.state.hasApiKey ? 'deatcode' : 'masterfx';

    if (activeEngine === 'deatcode' && !this.state.hasApiKey) {
      return {
        ok: false,
        error: 'Hubungkan API Key DeatCode (dc_live_...) terlebih dahulu sebelum mengaktifkan DeatCode AI.',
        state: this.state,
      };
    }

    // Persist locally and update UI state immediately so switching models is instantaneous
    persistUiPref(nextEngine, nextModel, nextMasterfxModel);
    this.state = {
      ...this.state,
      activeEngine: nextEngine,
      selectedModel: nextModel,
      masterfxModel: nextMasterfxModel,
    };
    this.emit();

    try {
      const res = await fetch('/api/ai/preferences', {
        method: 'POST',
        credentials: 'include',
        headers: this.getRequestHeaders({
          'X-AI-Engine-Preference': nextEngine,
          'X-MasterFX-Model': nextMasterfxModel,
        }),
        body: JSON.stringify({
          activeEngine: nextEngine,
          selectedModel: nextModel,
          masterfxModel: nextMasterfxModel,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data?.status === 'error') {
        if (nextEngine === 'masterfx') {
          return { ok: true, state: this.state };
        }
        return {
          ok: false,
          error: data?.message || 'Gagal mengganti AI Engine.',
          state: this.state,
        };
      }
      this.applyServerPayload(data);
      return { ok: true, state: this.state };
    } catch (err: any) {
      if (nextEngine === 'masterfx') {
        return { ok: true, state: this.state };
      }
      return {
        ok: false,
        error: err?.message || 'Gagal menyimpan preferensi AI.',
        state: this.state,
      };
    }
  }

  public async disconnect(): Promise<void> {
    try {
      await fetch('/api/ai/disconnect', {
        method: 'POST',
        credentials: 'include',
        headers: this.getRequestHeaders(),
      });
    } catch {
      // ignore
    }
    this.memorySessionToken = null;
    persistUiPref('masterfx', this.state.selectedModel, this.state.masterfxModel);
    persistCachedKredit(null);
    this.state = {
      ...this.state,
      authenticated: false,
      activeEngine: 'masterfx',
      hasApiKey: false,
      maskedApiKey: null,
      hasConsoleAuth: false,
      user: { name: null, email: null },
      connectedAt: null,
      lowBalanceWarning: false,
      kredit: null,
      localUsage: { requests: 0, promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      consoleLinked: false,
      consoleExpired: false,
      dashboard: null,
    };
    this.emit();
  }

  public removeSavedProfile(id: string) {
    const next = this.state.savedProfiles.filter((p) => p.id !== id);
    persistSavedProfiles(next);
    this.state = {
      ...this.state,
      savedProfiles: next,
    };
    this.emit();
  }
}

export const aiConfigService = new AiConfigService();
