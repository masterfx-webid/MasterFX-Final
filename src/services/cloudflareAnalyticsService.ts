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
  warning: string | null;
}

export const CLOUDFLARE_USAGE_UPDATED_EVENT = 'masterfx:cloudflare-usage-updated';

export function isCloudflareCreditExhausted(
  usage: CloudflareUsageData | null | undefined
): boolean {
  if (!usage || !usage.configured) return false;
  if (typeof usage.remainingCount === 'number' && Number.isFinite(usage.remainingCount)) {
    return usage.remainingCount <= 0;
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
    throw new Error(`Gagal memuat data analitik penggunaan (HTTP ${res.status})`);
  }

  const data = (await res.json()) as CloudflareUsageData;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CLOUDFLARE_USAGE_UPDATED_EVENT, { detail: data }));
  }
  return data;
}
