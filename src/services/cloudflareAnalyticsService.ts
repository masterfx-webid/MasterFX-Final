export interface CloudflareUsageData {
  ok: boolean;
  configured: boolean;
  provider: 'cloudflare-graphql';
  endpoint: string;
  dataset: 'workersInvocationsAdaptive' | 'workers+pagesFunctions' | 'httpRequests1dGroups';
  scope?: 'account' | 'script';
  scriptName?: string | null;
  plan: 'free' | 'paid';
  planName?: string;
  window: {
    periodLabel: string;
    startIso: string;
    endIso: string;
    resetsAtIso: string;
  };
  usedCount: number | null;
  workersRequests?: number | null;
  pagesFunctionsRequests?: number | null;
  includesPagesFunctions?: boolean;
  quotaLimit: number;
  remainingCount: number | null;
  usedPercent: number | null;
  remainingPercent: number | null;
  errorsCount: number | null;
  subrequestsCount: number | null;
  syncedAt: string | null;
  runtime?: 'cloudflare-worker' | 'node';
  status?: 'online' | 'down' | 'unknown';
  isDown?: boolean;
  creditExhausted?: boolean;
  warning: string | null;
}

export interface ServerStatusItem {
  serverId: 'home' | 'server-1' | 'server-2' | 'server-3' | 'server-4';
  label: string;
  status: 'online' | 'down' | 'unknown';
  isDown: boolean;
  creditExhausted: boolean;
  remainingCount: number | null;
  usedCount: number | null;
  quotaLimit: number | null;
  remainingPercent: number | null;
  reason: string;
  latencyMs: number | null;
  checkedAt: string;
  updatedAt: string;
}

export interface ServerStatusResponse {
  ok: boolean;
  dbEngine: 'mysql' | 'memory';
  dbSynced?: boolean;
  source: 'mysql-cache' | 'live-probe';
  lastDbSyncAt?: string | null;
  updatedAt: string;
  downCount: number;
  servers: ServerStatusItem[];
}

export const CLOUDFLARE_USAGE_UPDATED_EVENT = 'masterfx:cloudflare-usage-updated';
export const SERVER_STATUS_UPDATED_EVENT = 'masterfx:server-status-updated';

function buildDownUsageFallback(warning: string): CloudflareUsageData {
  const now = new Date();
  const nextUtcMidnight = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)
  );
  return {
    ok: false,
    configured: false,
    provider: 'cloudflare-graphql',
    endpoint: '',
    dataset: 'workersInvocationsAdaptive',
    plan: 'free',
    window: {
      periodLabel: 'Periode Aktif',
      startIso: now.toISOString(),
      endIso: now.toISOString(),
      resetsAtIso: nextUtcMidnight.toISOString(),
    },
    usedCount: null,
    quotaLimit: 0,
    remainingCount: 0,
    usedPercent: 100,
    remainingPercent: 0,
    errorsCount: null,
    subrequestsCount: null,
    syncedAt: now.toISOString(),
    status: 'down',
    isDown: true,
    creditExhausted: true,
    warning,
  };
}

function isRateLimitBody(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('temporarily rate limited') ||
    lower.includes('error 1027') ||
    lower.includes('daily request limit') ||
    lower.includes('exceeded the daily') ||
    lower.includes('worker exceeded') ||
    lower.includes('kredit habis')
  );
}

export function isCloudflareCreditExhausted(
  usage: CloudflareUsageData | null | undefined
): boolean {
  if (!usage) return false;
  if (usage.isDown === true || usage.status === 'down' || usage.creditExhausted === true) {
    return true;
  }
  if (!usage.configured) return false;
  if (typeof usage.remainingCount === 'number' && Number.isFinite(usage.remainingCount)) {
    if (usage.remainingCount <= 0) return true;
  }
  if (typeof usage.remainingPercent === 'number' && Number.isFinite(usage.remainingPercent)) {
    if (usage.remainingPercent <= 0) return true;
  }
  if (
    typeof usage.usedCount === 'number' &&
    Number.isFinite(usage.usedCount) &&
    typeof usage.quotaLimit === 'number' &&
    usage.quotaLimit > 0
  ) {
    return usage.usedCount >= usage.quotaLimit;
  }
  return false;
}

export async function fetchCloudflareUsage(
  forceRefresh = false,
  signal?: AbortSignal
): Promise<CloudflareUsageData> {
  const endpoint = forceRefresh
    ? `/api/cloudflare/usage?refresh=1&_t=${Date.now()}`
    : '/api/cloudflare/usage';
  const res = await fetch(endpoint, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: forceRefresh ? 'no-store' : 'default',
    signal,
  });

  if (!res.ok) {
    const raw = await res.text().catch(() => '');
    if (res.status === 429 || isRateLimitBody(raw)) {
      const downPayload = buildDownUsageFallback('Kredit habis / server sedang down.');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(CLOUDFLARE_USAGE_UPDATED_EVENT, { detail: downPayload }));
      }
      return downPayload;
    }
    throw new Error(`Gagal memuat data analitik penggunaan (HTTP ${res.status})`);
  }

  const rawText = await res.text();
  let data: CloudflareUsageData;
  try {
    data = JSON.parse(rawText) as CloudflareUsageData;
  } catch {
    if (isRateLimitBody(rawText)) {
      const downPayload = buildDownUsageFallback('Kredit habis / server sedang down.');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(CLOUDFLARE_USAGE_UPDATED_EVENT, { detail: downPayload }));
      }
      return downPayload;
    }
    throw new Error('Respons analitik penggunaan tidak valid');
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CLOUDFLARE_USAGE_UPDATED_EVENT, { detail: data }));
  }
  return data;
}

export async function fetchServerStatuses(
  forceRefresh = false,
  signal?: AbortSignal
): Promise<ServerStatusResponse> {
  const endpoint = forceRefresh
    ? `/api/servers/status?refresh=1&_t=${Date.now()}`
    : '/api/servers/status';
  const res = await fetch(endpoint, {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    signal,
  });

  if (!res.ok) {
    throw new Error(`Gagal memuat status server (HTTP ${res.status})`);
  }

  const data = (await res.json()) as ServerStatusResponse;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SERVER_STATUS_UPDATED_EVENT, { detail: data }));
  }
  return data;
}

export function isServerItemDown(item: ServerStatusItem | null | undefined): boolean {
  if (!item) return false;
  return Boolean(item.isDown || item.status === 'down' || item.creditExhausted);
}

export function pickBestOnlineServer(
  servers: ServerStatusItem[],
  excludeIds: string[] = [],
  options: { allowHome?: boolean } = {}
): ServerStatusItem | null {
  const allowHome = options.allowHome ?? true;
  const exclude = new Set(excludeIds);
  const candidates = servers.filter(
    (s) =>
      !exclude.has(s.serverId) &&
      (allowHome || s.serverId !== 'home') &&
      !isServerItemDown(s) &&
      s.status === 'online'
  );
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const remA = typeof a.remainingCount === 'number' ? a.remainingCount : -1;
    const remB = typeof b.remainingCount === 'number' ? b.remainingCount : -1;
    if (remA !== remB) return remB - remA;

    const pctA = typeof a.remainingPercent === 'number' ? a.remainingPercent : -1;
    const pctB = typeof b.remainingPercent === 'number' ? b.remainingPercent : -1;
    if (pctA !== pctB) return pctB - pctA;

    const latA = typeof a.latencyMs === 'number' ? a.latencyMs : Number.POSITIVE_INFINITY;
    const latB = typeof b.latencyMs === 'number' ? b.latencyMs : Number.POSITIVE_INFINITY;
    return latA - latB;
  });

  return candidates[0] || null;
}

export function resolveOnlineTargetServer(
  servers: ServerStatusItem[],
  currentServerId: string | null | undefined,
  options: { allowHome?: boolean } = {}
): {
  shouldSwitch: boolean;
  currentIsDown: boolean;
  target: ServerStatusItem | null;
} {
  if (!Array.isArray(servers) || servers.length === 0) {
    return { shouldSwitch: false, currentIsDown: false, target: null };
  }
  const current = currentServerId
    ? servers.find((s) => s.serverId === currentServerId)
    : undefined;
  const currentIsDown = isServerItemDown(current);

  if (current && !currentIsDown && current.status === 'online') {
    return { shouldSwitch: false, currentIsDown: false, target: current };
  }

  const best = pickBestOnlineServer(
    servers,
    currentServerId ? [currentServerId] : [],
    options
  );
  if (!best) {
    return { shouldSwitch: false, currentIsDown, target: null };
  }

  return { shouldSwitch: currentIsDown, currentIsDown, target: best };
}
