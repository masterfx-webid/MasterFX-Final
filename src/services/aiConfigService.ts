export const MASTERFX_DEFAULT_MODEL = 'gemini';
export const AI_MODEL_READY_MESSAGE = 'Online';
export const AI_MODEL_UNREACHABLE_MESSAGE = 'Offline';

export interface ModelHealthEntry {
  status: 'checking' | 'ok' | 'error';
  message: string;
  latencyMs?: number;
  checkedAt: number;
}

export type MasterfxParamName = 'prompt' | 'text' | 'q';
export type MasterfxImageParamName = 'image' | 'media';
export type MasterfxModelCategory = 'featured' | 'llm' | 'chat';

export interface MasterfxPrexzyModel {
  id: string;
  name: string;
  endpoint: string;
  paramName?: MasterfxParamName;
  imageParamName?: MasterfxImageParamName;
  supportsVision?: boolean;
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
  masterfxModel: string;
  masterfxModels: MasterfxPrexzyModel[];
  masterfxCatalogMeta: MasterfxCatalogMeta;
  modelHealth: Record<string, ModelHealthEntry>;
  masterfxUsage: MasterfxUsageStats;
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

function loadMasterfxModelPref(): string {
  if (typeof window === 'undefined') return MASTERFX_DEFAULT_MODEL;
  try {
    const raw = window.localStorage.getItem(UI_PREF_STORAGE_KEY);
    if (!raw) return MASTERFX_DEFAULT_MODEL;
    const parsed = JSON.parse(raw);
    return normalizeMasterfxModelId(parsed?.masterfxModel);
  } catch {
    return MASTERFX_DEFAULT_MODEL;
  }
}

function persistMasterfxModelPref(masterfxModel: string) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      UI_PREF_STORAGE_KEY,
      JSON.stringify({ masterfxModel })
    );
  } catch {
    // ignore storage errors
  }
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

  constructor() {
    const cachedCatalog = loadMasterfxCatalogCache();
    this.state = {
      masterfxModel: loadMasterfxModelPref(),
      masterfxModels: cachedCatalog.models,
      masterfxCatalogMeta: cachedCatalog.meta,
      modelHealth: {},
      masterfxUsage: loadMasterfxUsage(),
    };

    if (typeof window !== 'undefined') {
      void this.fetchMasterfxModels(false);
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
    return {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-MasterFX-Model': this.state.masterfxModel || MASTERFX_DEFAULT_MODEL,
      ...extra,
    };
  }

  public setMasterfxModel(modelId: string): { ok: boolean; state: AiConfigState } {
    const nextModel = normalizeMasterfxModelId(modelId);
    persistMasterfxModelPref(nextModel);
    this.state = {
      ...this.state,
      masterfxModel: nextModel,
    };
    this.emit();
    return { ok: true, state: this.state };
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
            persistMasterfxCatalogCache(modelsWithFlags, meta);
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
