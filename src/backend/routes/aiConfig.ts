import { jsonResponse, getCorsHeaders } from '../utils';

export const PREXZY_BASE_URL = 'https://prexzyapis.com';
export const PREXZY_ENDPOINTS_URL = `${PREXZY_BASE_URL}/endpoints`;
export const MASTERFX_DEFAULT_MODEL = 'gemini';

export type MasterfxParamName = 'prompt' | 'text' | 'q';
export type MasterfxModelCategory = 'featured' | 'llm' | 'chat';

export interface MasterfxEndpointMeta {
  id: string;
  name: string;
  endpoint: string;
  baseUrl: string;
  paramName: MasterfxParamName;
  supportsGet: boolean;
  provider: string;
  tier: string;
  description: string;
  category: MasterfxModelCategory;
  featured: boolean;
  isNew?: boolean;
  prexzyDesc?: string;
}

export interface MasterfxCatalogSnapshot {
  models: MasterfxEndpointMeta[];
  fetchedAt: number;
  source: 'live' | 'cache' | 'fallback';
  totalRawAiEndpoints: number;
  excludedNonChatCount: number;
  addedIds: string[];
  removedIds: string[];
  removedNames: string[];
}

export const MASTERFX_FEATURED_ENDPOINTS: MasterfxEndpointMeta[] = [
  {
    id: 'gemini',
    name: 'Google Gemini',
    endpoint: '/ai/gemini',
    baseUrl: `${PREXZY_BASE_URL}/ai/gemini`,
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
    baseUrl: `${PREXZY_BASE_URL}/ai/chatpro`,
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
    baseUrl: `${PREXZY_BASE_URL}/ai/powerbrain`,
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
    baseUrl: `${PREXZY_BASE_URL}/ai/aiw3`,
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
    baseUrl: `${PREXZY_BASE_URL}/ai/concise`,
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
    baseUrl: `${PREXZY_BASE_URL}/ai/openindex`,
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
    baseUrl: `${PREXZY_BASE_URL}/ai/ark`,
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
    baseUrl: `${PREXZY_BASE_URL}/ai/ai-seek`,
    paramName: 'prompt',
    supportsGet: true,
    provider: 'MasterFX · Seek',
    tier: 'Kontekstual',
    description: 'Analisis korelasi data ekonomi AS, sentimen berita, dan arah instrumen utama.',
    category: 'featured',
    featured: true,
  },
];

// Backward-compatible export pointing to the baseline featured catalog
export const MASTERFX_ENDPOINT_CATALOG: MasterfxEndpointMeta[] = MASTERFX_FEATURED_ENDPOINTS;

const FEATURED_BY_ID = new Map<string, MasterfxEndpointMeta>(
  MASTERFX_FEATURED_ENDPOINTS.map((m) => [m.id, m])
);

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

export const VALID_MASTERFX_MODELS = new Set<string>(MASTERFX_FEATURED_ENDPOINTS.map((m) => m.id));

const NON_CHAT_PREXZY_PATHS = new Set<string>([
  '/ai/aiwriter-models',
  '/ai/roleplay-characters',
  '/ai/shopping-search',
  '/ai/visual-search',
  '/ai/product-identify',
  '/ai/product-insights',
  '/ai/product-chat',
  '/ai/dream',
  '/ai/convertcode',
  '/ai/detectbugs',
  '/ai/explaincode',
  '/ai/prompttocode',
  '/ai/aimelody',
  '/ai/flippedchat',
  '/ai/aitoolbox',
  '/ai/artly',
  '/ai/easyai',
  '/ai/ezimgeditor',
  '/ai/fotor',
  '/ai/genimage',
  '/ai/chatpro-image',
  '/ai/toonme',
  '/ai/zimage',
  '/ai/animekill',
  '/ai/cartoon',
  '/ai/imgtoimg',
  '/ai/hapgeta-video',
  '/ai/photoflux-video',
  '/ai/advanced',
  '/ai/quick',
  '/ai/roleplay',
]);

const LLM_MODEL_REGEX =
  /gpt|chatgpt|gemini|jemini|deepseek|gemma|qwen|qwq|glm|zhipu|mistral|mixtral|codestral|nemotron|minimax|minicpm|openbmb|mimo|step|laguna|claude|anthropic|llama|grok|sonnet|opus|haiku/i;

function inferPrexzyProviderAndTier(
  id: string,
  name: string,
  desc: string
): { provider: string; tier: string; category: MasterfxModelCategory } {
  const combined = `${id} ${name} ${desc}`;
  if (/deepseek/i.test(combined)) {
    return { provider: 'MasterFX · DeepSeek', tier: 'Penalaran', category: 'llm' };
  }
  if (/claude|anthropic|sonnet|opus|haiku/i.test(combined)) {
    return { provider: 'MasterFX · Anthropic', tier: 'Analitis', category: 'llm' };
  }
  if (/gemma|gemini|jemini/i.test(combined)) {
    return { provider: 'MasterFX · Google', tier: 'Cerdas', category: 'llm' };
  }
  if (/gpt|chatgpt|\bo[134][-_ ]/i.test(combined)) {
    return { provider: 'MasterFX · OpenAI', tier: 'Populer', category: 'llm' };
  }
  if (/qwen|qwq/i.test(combined)) {
    return { provider: 'MasterFX · Qwen', tier: 'Multimodal', category: 'llm' };
  }
  if (/glm|zhipu|chatglm/i.test(combined)) {
    return { provider: 'MasterFX · Zhipu GLM', tier: 'Cepat', category: 'llm' };
  }
  if (/mistral|mixtral|codestral/i.test(combined)) {
    return { provider: 'MasterFX · Mistral', tier: 'Flagship', category: 'llm' };
  }
  if (/nemotron|nvidia/i.test(combined)) {
    return { provider: 'MasterFX · NVIDIA', tier: 'Penalaran', category: 'llm' };
  }
  if (/minimax/i.test(combined)) {
    return { provider: 'MasterFX · MiniMax', tier: 'Cepat', category: 'llm' };
  }
  if (/minicpm|openbmb/i.test(combined)) {
    return { provider: 'MasterFX · OpenBMB', tier: 'Ringkas', category: 'llm' };
  }
  if (/mimo/i.test(combined)) {
    return { provider: 'MasterFX · Xiaomi', tier: 'Cepat', category: 'llm' };
  }
  if (/step-\d|step\s+\d|stepfun/i.test(combined)) {
    return { provider: 'MasterFX · StepFun', tier: 'Pratinjau', category: 'llm' };
  }
  if (/laguna/i.test(combined)) {
    return { provider: 'MasterFX · Laguna', tier: 'Ringkas', category: 'llm' };
  }
  if (/llama/i.test(combined)) {
    return { provider: 'MasterFX · Meta', tier: 'Terbuka', category: 'llm' };
  }
  if (/grok/i.test(combined)) {
    return { provider: 'MasterFX · xAI', tier: 'Cepat', category: 'llm' };
  }
  if (LLM_MODEL_REGEX.test(combined)) {
    return { provider: 'MasterFX · AI Pro', tier: 'Cerdas', category: 'llm' };
  }
  return { provider: 'MasterFX · AI Chat', tier: 'Chat AI', category: 'chat' };
}

function cleanPrexzyLabel(raw: string): string {
  return String(raw || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildPrexzyDescription(name: string, rawDesc: string): string {
  const cleanDesc = String(rawDesc || '').trim();
  if (cleanDesc && cleanDesc.toLowerCase() !== 'ai chat') {
    const normalized = cleanDesc.replace(/[.!?]+$/, '');
    return `${normalized}. Terintegrasi dengan MasterFX AI.`;
  }
  return `Model chat ${name} terintegrasi langsung dengan MasterFX AI.`;
}

export function normalizeMasterfxModelId(raw?: string | null): string {
  const key = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!key) return MASTERFX_DEFAULT_MODEL;
  if (MASTERFX_MODEL_ALIASES[key]) return MASTERFX_MODEL_ALIASES[key];
  if (VALID_MASTERFX_MODELS.has(key) || VALID_MASTERFX_SLUG_REGEX.test(key)) {
    return key;
  }
  return MASTERFX_DEFAULT_MODEL;
}

export const AI_MODEL_READY_MESSAGE = 'Online';
export const AI_MODEL_UNREACHABLE_MESSAGE = 'Offline';

export const MASTERFX_INVALID_RESPONSE_REGEX =
  /rate\s*limit|too\s*many\s*requests|quota\s*exceeded|ip\s*limit|ip\s*blocked|bad\s*gateway|502\s*bad\s*gateway|daily\s*usage\s*limit|could\s*not\s*extract\s*response|failed\s*to\s*get\s*response|experiencing\s*technical\s*difficulties|content\s*safety\s*screening\s*is\s*temporarily\s*unavailable|all\s*model\s*providers\s*are\s*rate-limited|service\s*is\s*temporarily\s*unavailable|please\s*try\s*again\s*in\s*a\s*moment|tidak\s*dapat\s*memberikan\s*analisis\s*pasar\s*keuangan|belum\s*memiliki\s*data\s*harga\s*real-time|tidak\s*memiliki\s*data\s*harga\s*real-time|tidak\s*memberikan\s*sinyal\s*entry\s*otomatis|\bAIW3claw\b/i;

export function isDegenerateAiResponse(
  raw: string,
  options: { isProbe?: boolean } = {}
): boolean {
  const text = (raw || '').trim();
  if (!text) return true;
  if (/^(?:null|undefined|nan|true|false|error|failed|none|n\/a|\[\]|\{\})$/i.test(text)) {
    return true;
  }
  const letters = text.match(/\p{L}/gu) || [];
  if (letters.length === 0) return true;
  if (options.isProbe) {
    return letters.length < 2;
  }
  if (text.length < 8) return true;
  if (letters.length < 5) return true;
  return false;
}

export function extractPrexzyResponseText(
  rawBody: string,
  epId?: string,
  options: { isProbe?: boolean } = {}
): string | null {
  if (!rawBody || typeof rawBody !== 'string') return null;
  if (MASTERFX_INVALID_RESPONSE_REGEX.test(rawBody)) return null;

  const extractFromUnknown = (val: unknown): string | null => {
    if (typeof val === 'string') {
      const t = val.trim();
      return t.length > 0 ? t : null;
    }
    if (Array.isArray(val)) {
      const joined = val.filter((v) => typeof v === 'string').join('').trim();
      return joined.length > 0 ? joined : null;
    }
    if (val && typeof val === 'object') {
      const obj = val as Record<string, unknown>;
      if (obj.status === false) return null;
      for (const k of ['response', 'text', 'result', 'reply', 'answer', 'message', 'content', 'output']) {
        if (k in obj) {
          const found = extractFromUnknown(obj[k]);
          if (found) return found;
        }
      }
      if (Array.isArray(obj.chunks)) {
        const joined = obj.chunks.filter((v) => typeof v === 'string').join('').trim();
        if (joined.length > 0) return joined;
      }
    }
    return null;
  };

  try {
    const data = JSON.parse(rawBody);
    if (data?.status === false) return null;
    const chunksText = Array.isArray(data?.chunks)
      ? data.chunks.filter((v: unknown) => typeof v === 'string').join('').trim()
      : null;
    let text =
      extractFromUnknown(data?.response) ||
      extractFromUnknown(data?.result) ||
      extractFromUnknown(data?.reply) ||
      extractFromUnknown(data?.answer) ||
      extractFromUnknown(data?.output) ||
      extractFromUnknown(data?.content) ||
      (chunksText && chunksText.length > 0 ? chunksText : null) ||
      extractFromUnknown(data?.data);

    if (epId === 'aiw3' && typeof text === 'string' && text.includes('\n---\n')) {
      text = text.split('\n---\n').slice(1).join('\n').trim();
    }
    if (
      text &&
      !isDegenerateAiResponse(text, options) &&
      !MASTERFX_INVALID_RESPONSE_REGEX.test(text) &&
      !text.includes('<html') &&
      !text.includes('<!DOCTYPE')
    ) {
      return text.trim();
    }
  } catch {
    const trimmedRaw = rawBody.trim();
    if (
      trimmedRaw.length > 10 &&
      !isDegenerateAiResponse(trimmedRaw, options) &&
      !trimmedRaw.includes('<html') &&
      !trimmedRaw.includes('<!DOCTYPE')
    ) {
      return trimmedRaw;
    }
  }
  return null;
}

let cachedMasterfxCatalog: MasterfxCatalogSnapshot | null = null;
let lastKnownPrexzyModelsById = new Map<string, string>(
  MASTERFX_FEATURED_ENDPOINTS.map((m) => [m.id, m.name])
);
const MASTERFX_CATALOG_TTL_MS = 5 * 60 * 1000;
let masterfxFetchInFlight: Promise<MasterfxCatalogSnapshot> | null = null;

function parsePrexzyAiEndpoints(rawJson: any): {
  models: MasterfxEndpointMeta[];
  totalRawAiEndpoints: number;
  excludedNonChatCount: number;
} {
  const categories = Array.isArray(rawJson?.endpoints) ? rawJson.endpoints : [];
  const aiCat = categories.find(
    (c: any) => c && typeof c.name === 'string' && /artificial intelligence|^ai$/i.test(c.name.trim())
  );
  const items = Array.isArray(aiCat?.items) ? aiCat.items : [];
  const totalRawAiEndpoints = items.length;

  const seenIds = new Set<string>();
  const discovered: MasterfxEndpointMeta[] = [];
  let excludedNonChatCount = 0;

  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    const firstEntry = Object.entries(item)[0];
    if (!firstEntry) continue;
    const [rawLabel, rawMeta] = firstEntry;
    const meta = rawMeta as Record<string, any> | null;
    const rawPath = typeof meta?.path === 'string' ? meta.path.trim() : '';
    if (!rawPath.startsWith('/ai/')) {
      excludedNonChatCount += 1;
      continue;
    }

    const qIdx = rawPath.indexOf('?');
    const cleanPath = qIdx >= 0 ? rawPath.slice(0, qIdx) : rawPath;
    const qs = qIdx >= 0 ? rawPath.slice(qIdx + 1) : '';
    const slug = cleanPath.slice('/ai/'.length).trim().toLowerCase();
    if (!slug || !VALID_MASTERFX_SLUG_REGEX.test(slug) || seenIds.has(slug)) {
      excludedNonChatCount += 1;
      continue;
    }

    const desc = typeof meta?.desc === 'string' ? meta.desc.trim() : '';
    const name = cleanPrexzyLabel(rawLabel) || slug;
    const queryParts = qs.split('&').filter(Boolean);
    const requiredParams: string[] = [];
    const allParams: string[] = [];

    for (const part of queryParts) {
      const keyPart = part.split('=')[0] || '';
      const isOptional = keyPart.endsWith('?');
      const cleanKey = keyPart.replace(/\?+$/, '').trim();
      if (!cleanKey) continue;
      allParams.push(cleanKey);
      if (!isOptional) {
        requiredParams.push(cleanKey);
      }
    }

    const paramName: MasterfxParamName | undefined = allParams.includes('prompt')
      ? 'prompt'
      : allParams.includes('text')
        ? 'text'
        : allParams.includes('q')
          ? 'q'
          : undefined;

    const hasOnlyPromptRequired =
      requiredParams.length === 0 || (requiredParams.length === 1 && requiredParams[0] === paramName);

    const isExplicitlyNonChat = NON_CHAT_PREXZY_PATHS.has(cleanPath.toLowerCase());
    const looksLikeNonChatTool =
      /generate image|text to image|image to (?:video|anime|image)|text and image to video|lyrics and song|story generation|short stories|roleplay|product (?:chat|identif|insight|search)|shopping search|convert code|bug fixes|code explanations|code generation|dream interpretation|available ai models|character search|writing and image tools/i.test(
        `${desc} ${name}`
      ) && !LLM_MODEL_REGEX.test(`${desc} ${name}`);

    if (!paramName || !hasOnlyPromptRequired || isExplicitlyNonChat || looksLikeNonChatTool) {
      excludedNonChatCount += 1;
      continue;
    }

    seenIds.add(slug);

    const featuredMeta = FEATURED_BY_ID.get(slug);
    if (featuredMeta) {
      discovered.push({
        ...featuredMeta,
        endpoint: cleanPath,
        baseUrl: `${PREXZY_BASE_URL}${cleanPath}`,
        paramName,
        prexzyDesc: desc,
      });
      continue;
    }

    const { provider, tier, category } = inferPrexzyProviderAndTier(slug, name, desc);
    discovered.push({
      id: slug,
      name,
      endpoint: cleanPath,
      baseUrl: `${PREXZY_BASE_URL}${cleanPath}`,
      paramName,
      supportsGet: true,
      provider,
      tier,
      description: buildPrexzyDescription(name, desc),
      category,
      featured: false,
      prexzyDesc: desc,
    });
  }

  // Sort: featured (original order) -> major vendor models (alpha) -> general chat models (alpha)
  const featuredOrder = new Map(MASTERFX_FEATURED_ENDPOINTS.map((m, i) => [m.id, i]));
  const catRank = (c: MasterfxModelCategory) => (c === 'featured' ? 0 : c === 'llm' ? 1 : 2);
  discovered.sort((a, b) => {
    const rankDiff = catRank(a.category) - catRank(b.category);
    if (rankDiff !== 0) return rankDiff;
    if (a.category === 'featured') {
      return (featuredOrder.get(a.id) ?? 99) - (featuredOrder.get(b.id) ?? 99);
    }
    return a.name.localeCompare(b.name);
  });

  return { models: discovered, totalRawAiEndpoints, excludedNonChatCount };
}

const MASTERFX_CATALOG_EDGE_CACHE_URL = 'https://edge-cache.masterfx.internal/prexzy/catalog-v1';

function getMasterfxEdgeCache(): Cache | null {
  try {
    const c = (globalThis as any).caches?.default;
    if (c && typeof c.match === 'function' && typeof c.put === 'function') {
      return c as Cache;
    }
  } catch {
    // ignore
  }
  return null;
}

async function saveMasterfxCatalogToEdge(snapshot: MasterfxCatalogSnapshot): Promise<void> {
  const cache = getMasterfxEdgeCache();
  if (!cache || snapshot.source !== 'live' || snapshot.models.length === 0) return;
  try {
    await cache.put(
      new Request(MASTERFX_CATALOG_EDGE_CACHE_URL, { method: 'GET' }),
      new Response(JSON.stringify(snapshot), {
        status: 200,
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=604800',
        },
      })
    );
  } catch {
    // ignore edge cache errors
  }
}

async function loadMasterfxCatalogFromEdge(): Promise<MasterfxCatalogSnapshot | null> {
  const cache = getMasterfxEdgeCache();
  if (!cache) return null;
  try {
    const match = await cache.match(new Request(MASTERFX_CATALOG_EDGE_CACHE_URL, { method: 'GET' }));
    if (!match) return null;
    const data = (await match.json().catch(() => null)) as MasterfxCatalogSnapshot | null;
    if (!data || !Array.isArray(data.models) || data.models.length === 0) return null;
    return {
      ...data,
      source: 'cache',
    };
  } catch {
    return null;
  }
}

export async function fetchMasterfxPrexzyCatalog(
  forceRefresh = false
): Promise<MasterfxCatalogSnapshot> {
  if (
    !forceRefresh &&
    cachedMasterfxCatalog &&
    Date.now() - cachedMasterfxCatalog.fetchedAt < MASTERFX_CATALOG_TTL_MS
  ) {
    return {
      ...cachedMasterfxCatalog,
      source: 'cache',
    };
  }

  if (masterfxFetchInFlight && !forceRefresh) {
    return masterfxFetchInFlight;
  }

  const doFetch = (async (): Promise<MasterfxCatalogSnapshot> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), attempt === 0 ? 8000 : 10000);
        const res = await fetch(PREXZY_ENDPOINTS_URL, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'User-Agent': 'MasterFX-Gateway/1.0',
          },
          signal: controller.signal,
        });
        clearTimeout(timer);

        if (res.ok) {
          const rawJson = await res.json();
          const parsed = parsePrexzyAiEndpoints(rawJson);
          if (parsed.models.length > 0) {
            const prevMap = lastKnownPrexzyModelsById;
            const isFirstLiveSync = !cachedMasterfxCatalog;
            const nextIds = new Set(parsed.models.map((m) => m.id));

            const addedIds = isFirstLiveSync
              ? []
              : parsed.models.filter((m) => !prevMap.has(m.id)).map((m) => m.id);
            const removedIds: string[] = [];
            const removedNames: string[] = [];
            if (!isFirstLiveSync) {
              for (const [oldId, oldName] of prevMap.entries()) {
                if (!nextIds.has(oldId)) {
                  removedIds.push(oldId);
                  removedNames.push(oldName);
                }
              }
            }

            const addedSet = new Set(addedIds);
            const modelsWithFlags = parsed.models.map((m) =>
              addedSet.has(m.id) ? { ...m, isNew: true } : m
            );

            VALID_MASTERFX_MODELS.clear();
            lastKnownPrexzyModelsById = new Map();
            for (const m of modelsWithFlags) {
              VALID_MASTERFX_MODELS.add(m.id);
              lastKnownPrexzyModelsById.set(m.id, m.name);
            }

            cachedMasterfxCatalog = {
              models: modelsWithFlags,
              fetchedAt: Date.now(),
              source: 'live',
              totalRawAiEndpoints: parsed.totalRawAiEndpoints,
              excludedNonChatCount: parsed.excludedNonChatCount,
              addedIds,
              removedIds,
              removedNames,
            };
            void saveMasterfxCatalogToEdge(cachedMasterfxCatalog);
            return cachedMasterfxCatalog;
          }
        }
        // Do not retry on client errors; retry once on 5xx / 523 / transient errors
        if (res.status >= 400 && res.status < 500) {
          break;
        }
      } catch {
        // Retry once on transient network/timeout error
      }
    }

    if (cachedMasterfxCatalog) {
      return {
        ...cachedMasterfxCatalog,
        source: 'cache',
      };
    }

    const edgeCached = await loadMasterfxCatalogFromEdge();
    if (edgeCached) {
      cachedMasterfxCatalog = edgeCached;
      VALID_MASTERFX_MODELS.clear();
      lastKnownPrexzyModelsById = new Map();
      for (const m of edgeCached.models) {
        VALID_MASTERFX_MODELS.add(m.id);
        lastKnownPrexzyModelsById.set(m.id, m.name);
      }
      return edgeCached;
    }

    return {
      models: MASTERFX_FEATURED_ENDPOINTS,
      fetchedAt: Date.now(),
      source: 'fallback',
      totalRawAiEndpoints: MASTERFX_FEATURED_ENDPOINTS.length,
      excludedNonChatCount: 0,
      addedIds: [],
      removedIds: [],
      removedNames: [],
    };
  })();

  masterfxFetchInFlight = doFetch.finally(() => {
    if (masterfxFetchInFlight === doFetch) {
      masterfxFetchInFlight = null;
    }
  });
  return masterfxFetchInFlight;
}

const masterfxCooldownUntil = new Map<string, number>();
const masterfxLastLatencyMs = new Map<string, number>();
const MASTERFX_COOLDOWN_MS = 45 * 1000;

export function recordMasterfxEndpointSuccess(id: string, latencyMs: number) {
  masterfxCooldownUntil.delete(id);
  if (Number.isFinite(latencyMs) && latencyMs > 0) {
    const prev = masterfxLastLatencyMs.get(id);
    masterfxLastLatencyMs.set(id, prev ? Math.round(prev * 0.4 + latencyMs * 0.6) : Math.round(latencyMs));
  }
}

export function recordMasterfxEndpointFailure(id: string, cooldownMs = MASTERFX_COOLDOWN_MS) {
  masterfxCooldownUntil.set(id, Date.now() + cooldownMs);
}

export function isMasterfxEndpointCoolingDown(id: string, nowMs = Date.now()): boolean {
  return (masterfxCooldownUntil.get(id) || 0) > nowMs;
}

export function getMasterfxEndpointLatency(id: string): number {
  return masterfxLastLatencyMs.get(id) ?? Number.POSITIVE_INFINITY;
}

function optionsPreflight(): Response {
  return new Response(null, {
    status: 204,
    headers: getCorsHeaders('text/plain; charset=utf-8'),
  });
}

export async function handleMasterfxModels(req: Request, url: URL): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight();
  const force = url.searchParams.get('refresh') === 'true';
  const catalog = await fetchMasterfxPrexzyCatalog(force);

  const knownIdsRaw = url.searchParams.get('knownIds');
  let addedIds = catalog.addedIds;
  let removedIds = catalog.removedIds;
  let removedNames = catalog.removedNames;
  let models = catalog.models;

  if (knownIdsRaw && catalog.source !== 'fallback') {
    const knownIds = knownIdsRaw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((s) => VALID_MASTERFX_SLUG_REGEX.test(s));
    if (knownIds.length > 0) {
      const knownSet = new Set(knownIds);
      const currentSet = new Set(catalog.models.map((m) => m.id));
      addedIds = catalog.models.filter((m) => !knownSet.has(m.id)).map((m) => m.id);
      removedIds = knownIds.filter((id) => !currentSet.has(id));
      removedNames = removedIds;
      const addedSet = new Set(addedIds);
      models = catalog.models.map((m) => ({
        ...m,
        isNew: addedSet.has(m.id) || undefined,
      }));
    }
  }

  return jsonResponse(
    {
      status: true,
      source: catalog.source,
      fetchedAt: catalog.fetchedAt,
      totalModels: models.length,
      totalRawAiEndpoints: catalog.totalRawAiEndpoints,
      excludedNonChatCount: catalog.excludedNonChatCount,
      addedIds,
      removedIds,
      removedNames,
      models: models.map((m) => ({
        id: m.id,
        name: m.name,
        endpoint: m.endpoint,
        paramName: m.paramName,
        supportsGet: m.supportsGet,
        provider: m.provider,
        tier: m.tier,
        description: m.description,
        category: m.category,
        featured: m.featured,
        ...(m.isNew ? { isNew: true } : {}),
      })),
    },
    200,
    'no-cache, no-store, must-revalidate'
  );
}

export async function handleAiCheckModel(req: Request, _url: URL): Promise<Response> {
  if (req.method === 'OPTIONS') return optionsPreflight();

  let requestedModel = '';
  try {
    const body = await req.json();
    requestedModel = typeof body?.model === 'string' ? body.model.trim() : '';
  } catch {
    // defaults applied below
  }

  const catalog = await fetchMasterfxPrexzyCatalog(false);
  const targetId = normalizeMasterfxModelId(requestedModel || MASTERFX_DEFAULT_MODEL);
  const ep = catalog.models.find((c) => c.id === targetId);
  if (!ep) {
    return jsonResponse(
      {
        status: false,
        ok: false,
        removed: true,
        model: targetId,
        modelName: targetId,
        latencyMs: 0,
        message: AI_MODEL_UNREACHABLE_MESSAGE,
        error: 'Model sudah tidak tersedia.',
      },
      200,
      'no-cache, no-store, must-revalidate'
    );
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 7000);
  const abortHandler = () => controller.abort();
  req.signal?.addEventListener('abort', abortHandler, { once: true });

  const probeParam = ep.paramName || 'prompt';
  const probePrompt = 'Balas singkat: ok';

  const runProbeRequest = async (method: 'POST' | 'GET'): Promise<Response> => {
    const targetUrl =
      method === 'GET'
        ? `${ep.baseUrl}?${encodeURIComponent(probeParam)}=${encodeURIComponent(probePrompt)}`
        : ep.baseUrl;
    return fetch(targetUrl, {
      method,
      headers:
        method === 'POST'
          ? { 'Content-Type': 'application/json', Accept: 'application/json' }
          : { Accept: 'application/json' },
      body: method === 'POST' ? JSON.stringify({ [probeParam]: probePrompt }) : undefined,
      signal: controller.signal,
    });
  };

  try {
    const primaryMethod: 'POST' | 'GET' = probeParam === 'prompt' ? 'POST' : 'GET';
    let resp = await runProbeRequest(primaryMethod);
    if (!resp.ok && (resp.status === 400 || resp.status === 404 || resp.status === 405)) {
      const altMethod: 'POST' | 'GET' = primaryMethod === 'POST' ? 'GET' : 'POST';
      if (altMethod === 'POST' || ep.supportsGet) {
        resp = await runProbeRequest(altMethod);
      }
    }

    clearTimeout(timeoutId);
    req.signal?.removeEventListener('abort', abortHandler);
    const latencyMs = Math.max(1, Date.now() - startedAt);

    if (!resp.ok) {
      recordMasterfxEndpointFailure(ep.id, resp.status >= 500 ? 60 * 1000 : 30 * 1000);
      return jsonResponse(
        {
          status: false,
          ok: false,
          model: ep.id,
          modelName: ep.name,
          latencyMs,
          message: AI_MODEL_UNREACHABLE_MESSAGE,
        },
        200,
        'no-cache, no-store, must-revalidate'
      );
    }

    const rawBody = await resp.text().catch(() => '');
    const extracted = extractPrexzyResponseText(rawBody, ep.id, { isProbe: true });
    const isOk = Boolean(extracted && extracted.length > 0);

    if (isOk) {
      recordMasterfxEndpointSuccess(ep.id, latencyMs);
    } else {
      recordMasterfxEndpointFailure(ep.id, 45 * 1000);
    }

    return jsonResponse(
      {
        status: isOk,
        ok: isOk,
        model: ep.id,
        modelName: ep.name,
        latencyMs,
        message: isOk ? AI_MODEL_READY_MESSAGE : AI_MODEL_UNREACHABLE_MESSAGE,
      },
      200,
      'no-cache, no-store, must-revalidate'
    );
  } catch {
    clearTimeout(timeoutId);
    req.signal?.removeEventListener('abort', abortHandler);
    const latencyMs = Math.max(1, Date.now() - startedAt);
    recordMasterfxEndpointFailure(ep.id, 60 * 1000);
    return jsonResponse(
      {
        status: false,
        ok: false,
        model: ep.id,
        modelName: ep.name,
        latencyMs,
        message: AI_MODEL_UNREACHABLE_MESSAGE,
      },
      200,
      'no-cache, no-store, must-revalidate'
    );
  }
}
