import {
  isRunningInHostBridgeIframe,
  MASTERFX_SERVERS,
  reportChildServerDownToHost,
} from './serverBridgeService';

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
  domain?: string;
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
  downUntil?: string | null;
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
    lower.includes('code":1027') ||
    lower.includes('error 1101') ||
    lower.includes('error 1102') ||
    lower.includes('daily request limit') ||
    lower.includes('exceeded the daily') ||
    lower.includes('exceeded resource') ||
    lower.includes('exceeded cpu') ||
    lower.includes('worker threw exception') ||
    lower.includes('worker exceeded') ||
    lower.includes('quota exceeded') ||
    lower.includes('kredit habis')
  );
}

function extractCloudflareErrorCode(text: string): string | null {
  const match = text.match(/\b(?:error\s*|code["']?\s*:\s*)(1027|1101|1102)\b/i);
  return match ? match[1] : null;
}

const REPORT_ENDPOINT_ORIGINS = [
  'https://masterfx.web.id',
  ...MASTERFX_SERVERS.map((s) => s.url),
];

const reportCooldownByDomain = new Map<string, number>();
let rawFetchRef: typeof window.fetch | null = null;
let fetchObserverInstalled = false;

function normalizeClientDomain(raw: string | null | undefined): string {
  const cleaned = String(raw || '').trim().toLowerCase().replace(/^www\./, '');
  if (!cleaned) return '';
  try {
    if (cleaned.includes('://')) {
      return new URL(cleaned).hostname.toLowerCase().replace(/^www\./, '');
    }
  } catch {
    return '';
  }
  return cleaned.split('/')[0].split(':')[0];
}

function isKnownMasterFxDomain(domain: string): boolean {
  if (!domain) return false;
  if (domain === 'masterfx.web.id') return true;
  return MASTERFX_SERVERS.some((s) => s.host.toLowerCase() === domain);
}

export interface ReportServerLimitPayload {
  domain: string;
  httpStatus?: number | null;
  errorCode?: string | number | null;
  reason?: string;
  creditExhausted?: boolean;
  viaHostRelay?: boolean;
}

export async function reportServerLimitDown(
  payload: ReportServerLimitPayload
): Promise<ServerStatusResponse | null> {
  if (typeof window === 'undefined') return null;
  const domain = normalizeClientDomain(payload.domain || window.location.hostname);
  if (!domain || !isKnownMasterFxDomain(domain)) return null;

  const now = Date.now();
  const prevMs = reportCooldownByDomain.get(domain) || 0;
  if (now - prevMs < 15_000) return null;
  reportCooldownByDomain.set(domain, now);

  const creditExhausted = payload.creditExhausted !== false;
  const reason =
    payload.reason ||
    (creditExhausted
      ? `Limit Cloudflare Workers (${domain})`
      : `Server down (${domain})`);

  // If running inside a bridged iframe and this report is for the iframe's own domain,
  // relay immediately to the healthy parent host so it can persist to DB even if this Worker is blocked.
  if (
    !payload.viaHostRelay &&
    isRunningInHostBridgeIframe() &&
    domain === normalizeClientDomain(window.location.hostname)
  ) {
    reportChildServerDownToHost({
      domain,
      httpStatus: payload.httpStatus ?? null,
      errorCode: payload.errorCode ?? null,
      reason,
      creditExhausted,
    });
  }

  // Immediately update local UI if the failing domain is the current domain
  if (domain === normalizeClientDomain(window.location.hostname) && creditExhausted) {
    const downPayload = buildDownUsageFallback(
      `Limit Cloudflare Workers pada ${domain}. Silakan pindah ke server lain yang Online.`
    );
    window.dispatchEvent(new CustomEvent(CLOUDFLARE_USAGE_UPDATED_EVENT, { detail: downPayload }));
  }

  const doFetch = rawFetchRef || window.fetch.bind(window);
  const bodyJson = JSON.stringify({
    domain,
    httpStatus: payload.httpStatus ?? null,
    errorCode: payload.errorCode ?? null,
    reason,
    creditExhausted,
  });

  // Try same-origin first unless we already know the current domain itself is blocked by Workers
  const currentDomain = normalizeClientDomain(window.location.hostname);
  const candidateUrls: string[] = [];
  if (domain !== currentDomain || payload.httpStatus !== 429) {
    candidateUrls.push('/api/servers/status/report');
  }
  for (const origin of REPORT_ENDPOINT_ORIGINS) {
    const originHost = normalizeClientDomain(origin);
    if (!originHost || originHost === domain) continue;
    candidateUrls.push(`${origin}/api/servers/status/report`);
  }
  if (domain === currentDomain && payload.httpStatus === 429) {
    candidateUrls.push('/api/servers/status/report');
  }

  for (const targetUrl of candidateUrls) {
    try {
      const res = await doFetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: bodyJson,
        cache: 'no-store',
      });
      if (!res.ok) continue;
      const data = (await res.json().catch(() => null)) as ServerStatusResponse | null;
      if (data && Array.isArray(data.servers)) {
        window.dispatchEvent(new CustomEvent(SERVER_STATUS_UPDATED_EVENT, { detail: data }));
        return data;
      }
    } catch {
      // Try next healthy server origin
    }
  }

  return null;
}

export function installCloudflareLimitFetchObserver(): void {
  if (typeof window === 'undefined' || fetchObserverInstalled) return;
  if (typeof window.fetch !== 'function') return;
  fetchObserverInstalled = true;
  const originalFetch = window.fetch.bind(window);
  rawFetchRef = originalFetch;

  const observedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const response = await originalFetch(input, init);
    try {
      const rawUrl =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const parsed = new URL(rawUrl, window.location.origin);
      const isSameOriginApi =
        parsed.origin === window.location.origin &&
        parsed.pathname.startsWith('/api/') &&
        !parsed.pathname.startsWith('/api/servers/status/report');

      if (isSameOriginApi) {
        const currentDomain = normalizeClientDomain(window.location.hostname);
        if (response.status === 429) {
          void response
            .clone()
            .text()
            .then((text) => {
              const code = extractCloudflareErrorCode(text);
              void reportServerLimitDown({
                domain: currentDomain,
                httpStatus: 429,
                errorCode: code,
                reason: code
                  ? `Limit Cloudflare Workers Error ${code} (${currentDomain})`
                  : `Limit Cloudflare Workers HTTP 429 (${currentDomain})`,
                creditExhausted: true,
              });
            })
            .catch(() => {
              void reportServerLimitDown({
                domain: currentDomain,
                httpStatus: 429,
                reason: `Limit Cloudflare Workers HTTP 429 (${currentDomain})`,
                creditExhausted: true,
              });
            });
        } else if (response.status >= 500 || response.status === 403 || response.status === 530) {
          void response
            .clone()
            .text()
            .then((text) => {
              if (!isRateLimitBody(text)) return;
              const code = extractCloudflareErrorCode(text);
              void reportServerLimitDown({
                domain: currentDomain,
                httpStatus: response.status,
                errorCode: code,
                reason: code
                  ? `Limit Cloudflare Workers Error ${code} (${currentDomain})`
                  : `Limit Cloudflare Workers (${currentDomain})`,
                creditExhausted: true,
              });
            })
            .catch(() => {});
        }
      }
    } catch {
      // Never break normal fetches
    }
    return response;
  };

  try {
    const desc = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (desc?.writable) {
      window.fetch = observedFetch;
    } else if (!desc || desc.configurable) {
      Object.defineProperty(window, 'fetch', {
        value: observedFetch,
        configurable: true,
        writable: true,
      });
    }
    // If fetch is a non-configurable getter-only property (e.g., sandboxed iframes),
    // skip patching silently — direct reporting in fetchCloudflareUsage/fetchServerStatuses remains active.
  } catch {
    // Never fail bootstrap because of a read-only global fetch descriptor
  }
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
      const domain = typeof window !== 'undefined' ? window.location.hostname : '';
      const code = extractCloudflareErrorCode(raw);
      void reportServerLimitDown({
        domain,
        httpStatus: res.status,
        errorCode: code,
        reason: code
          ? `Limit Cloudflare Workers Error ${code} (${domain})`
          : `Limit Cloudflare Workers (${domain})`,
        creditExhausted: true,
      });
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
      const domain = typeof window !== 'undefined' ? window.location.hostname : '';
      const code = extractCloudflareErrorCode(rawText);
      void reportServerLimitDown({
        domain,
        httpStatus: res.status,
        errorCode: code,
        reason: code
          ? `Limit Cloudflare Workers Error ${code} (${domain})`
          : `Limit Cloudflare Workers (${domain})`,
        creditExhausted: true,
      });
      const downPayload = buildDownUsageFallback('Kredit habis / server sedang down.');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(CLOUDFLARE_USAGE_UPDATED_EVENT, { detail: downPayload }));
      }
      return downPayload;
    }
    throw new Error('Respons analitik penggunaan tidak valid');
  }

  if (isCloudflareCreditExhausted(data) && typeof window !== 'undefined') {
    void reportServerLimitDown({
      domain: window.location.hostname,
      httpStatus: 200,
      reason: `Limit Cloudflare Workers (${window.location.hostname})`,
      creditExhausted: true,
    });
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
    const raw = await res.text().catch(() => '');
    if (res.status === 429 || isRateLimitBody(raw)) {
      const domain = typeof window !== 'undefined' ? window.location.hostname : '';
      const code = extractCloudflareErrorCode(raw);
      void reportServerLimitDown({
        domain,
        httpStatus: res.status,
        errorCode: code,
        reason: code
          ? `Limit Cloudflare Workers Error ${code} (${domain})`
          : `Limit Cloudflare Workers (${domain})`,
        creditExhausted: true,
      });
    }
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

export function isServerLockedDownUntilReset(
  item: ServerStatusItem | null | undefined,
  nowMs = Date.now()
): boolean {
  if (!item || !isServerItemDown(item) || !item.creditExhausted || !item.downUntil) {
    return false;
  }
  const untilMs = Date.parse(item.downUntil);
  return Number.isFinite(untilMs) && untilMs > nowMs;
}

function getItemTimestampMs(item: ServerStatusItem | null | undefined): number {
  if (!item) return 0;
  const upd = Date.parse(item.updatedAt || '');
  const chk = Date.parse(item.checkedAt || '');
  const max = Math.max(Number.isFinite(upd) ? upd : 0, Number.isFinite(chk) ? chk : 0);
  return max;
}

/**
 * Merges incoming server status rows monotonically:
 * - Never lets a credit-exhausted DOWN server flip back to ONLINE before its daily reset (downUntil).
 * - Never lets an older snapshot overwrite a newer snapshot for the same serverId.
 */
export function mergeServerStatusMap(
  prevMap: Record<string, ServerStatusItem>,
  incomingItems: ServerStatusItem[],
  nowMs = Date.now()
): Record<string, ServerStatusItem> {
  const next: Record<string, ServerStatusItem> = { ...prevMap };
  for (const inc of incomingItems) {
    if (!inc || !inc.serverId) continue;
    const prev = next[inc.serverId];
    if (!prev) {
      next[inc.serverId] = inc;
      continue;
    }

    const prevLocked = isServerLockedDownUntilReset(prev, nowMs);
    const incLocked = isServerLockedDownUntilReset(inc, nowMs);
    if (prevLocked && !incLocked) {
      // Keep server locked DOWN until the daily reset countdown finishes
      next[inc.serverId] = prev;
      continue;
    }

    const prevTs = getItemTimestampMs(prev);
    const incTs = getItemTimestampMs(inc);
    if (incLocked && !prevLocked) {
      // Lock DOWN takes effect immediately
      next[inc.serverId] = inc;
      continue;
    }

    if (incTs < prevTs) {
      // Ignore stale out-of-order response
      continue;
    }

    next[inc.serverId] = inc;
  }
  return next;
}

export function getLatestServerSyncIso(
  map: Record<string, ServerStatusItem>,
  fallbackIso?: string | null
): string | null {
  let maxMs = 0;
  for (const item of Object.values(map)) {
    const ms = getItemTimestampMs(item);
    if (ms > maxMs) maxMs = ms;
  }
  if (fallbackIso) {
    const fbMs = Date.parse(fallbackIso);
    if (Number.isFinite(fbMs) && fbMs > maxMs) {
      maxMs = fbMs;
    }
  }
  return maxMs > 0 ? new Date(maxMs).toISOString() : fallbackIso || null;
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
