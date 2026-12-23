import { Env, ExecutionContext } from '../types';
import { errorResponse, isCloudflareWorkerRuntime, jsonResponse } from '../utils';
import {
  getServerDomainById,
  getServerLabelById,
  resolveServerIdFromRequest,
  upsertServerStatusToDb,
} from './serverStatus';

const CLOUDFLARE_GRAPHQL_ENDPOINT = 'https://api.cloudflare.com/client/v4/graphql';
const USAGE_CACHE_TTL_MS = 30_000;
const FORCE_REFRESH_COOLDOWN_MS = 5_000;
const PLAN_CACHE_TTL_MS = 10 * 60_000;
const UPSTREAM_TIMEOUT_MS = 8_000;
const GRAPHQL_GROUP_LIMIT = 10_000;
const PAID_CHUNK_MS = 7 * 24 * 60 * 60 * 1000;
const DEFAULT_FREE_DAILY_LIMIT = 100_000;
const DEFAULT_PAID_MONTHLY_LIMIT = 10_000_000;

export interface CloudflareUsageSummary {
  ok: true;
  configured: boolean;
  provider: 'cloudflare-graphql';
  endpoint: string;
  dataset: 'workersInvocationsAdaptive' | 'workers+pagesFunctions';
  scope: 'account' | 'script';
  scriptName: string | null;
  plan: 'free' | 'paid';
  planName: string;
  window: {
    periodLabel: string;
    startIso: string;
    endIso: string;
    resetsAtIso: string;
  };
  usedCount: number | null;
  workersRequests: number | null;
  pagesFunctionsRequests: number | null;
  includesPagesFunctions: boolean;
  quotaLimit: number;
  remainingCount: number | null;
  usedPercent: number | null;
  remainingPercent: number | null;
  errorsCount: number | null;
  subrequestsCount: number | null;
  syncedAt: string | null;
  runtime: 'cloudflare-worker' | 'node';
  status?: 'online' | 'down' | 'unknown';
  isDown?: boolean;
  creditExhausted?: boolean;
  warning: string | null;
}

interface CachedUsageEntry {
  cacheKey: string;
  windowStartIso: string;
  fetchedAt: number;
  payload: CloudflareUsageSummary;
}

interface BillingPeriodOverride {
  startMs: number;
  endMs: number;
}

interface ResolvedCloudflarePlan {
  plan: 'free' | 'paid';
  quotaLimit: number;
  planName: string;
  autoDetected: boolean;
  billingPeriod: BillingPeriodOverride | null;
}

interface CachedPlanEntry {
  cacheKey: string;
  fetchedAt: number;
  resolved: ResolvedCloudflarePlan;
}

// Plain JSON in-memory caches (safe across requests inside a single Worker isolate — zero I/O handles).
let cachedUsage: CachedUsageEntry | null = null;
let cachedPlan: CachedPlanEntry | null = null;

// Node.js-only in-flight deduplication. NEVER shared across requests in Cloudflare Workers
// because Workers forbids awaiting a fetch/AbortController Promise created by another request.
let nodeInFlightFetch: { key: string; promise: Promise<CloudflareUsageSummary> } | null = null;

async function getEnvVar(name: string, env?: Env, aliases: string[] = []): Promise<string> {
  const names = [name, ...aliases];
  for (const key of names) {
    const raw = env ? env[key] : undefined;
    if (typeof raw === 'string' && raw.trim()) {
      return raw.trim();
    }
    if (raw && typeof raw === 'object' && typeof raw.get === 'function') {
      try {
        const secretVal = await raw.get();
        if (typeof secretVal === 'string' && secretVal.trim()) {
          return secretVal.trim();
        }
      } catch {
        // ignore secret store read failure
      }
    }
    try {
      if (typeof process !== 'undefined' && process.env) {
        const fromProc = process.env[key];
        if (typeof fromProc === 'string' && fromProc.trim()) return fromProc.trim();
      }
    } catch {
      // ignore in Workers runtime
    }
  }
  return '';
}

function parsePositiveInt(raw: string): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^\d]/g, '');
  if (!cleaned) return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
}

function formatRfc3339Utc(ms: number): string {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function getUsageWindow(
  plan: 'free' | 'paid',
  nowMs = Date.now(),
  billingPeriod: BillingPeriodOverride | null = null
) {
  const now = new Date(nowMs);
  if (plan === 'paid') {
    if (
      billingPeriod &&
      Number.isFinite(billingPeriod.startMs) &&
      Number.isFinite(billingPeriod.endMs) &&
      billingPeriod.endMs > billingPeriod.startMs &&
      billingPeriod.startMs <= nowMs &&
      billingPeriod.endMs > nowMs
    ) {
      const endMs = Math.min(nowMs, billingPeriod.endMs);
      return {
        periodLabel: 'Siklus Tagihan (UTC)',
        startMs: billingPeriod.startMs,
        endMs,
        startIso: formatRfc3339Utc(billingPeriod.startMs),
        endIso: formatRfc3339Utc(endMs),
        resetsAtIso: formatRfc3339Utc(billingPeriod.endMs),
        bucketKey: `paid:${formatRfc3339Utc(billingPeriod.startMs).slice(0, 10)}`,
      };
    }

    const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0);
    const nextMonth = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1, 0, 0, 0, 0);
    return {
      periodLabel: 'Periode Aktif',
      startMs: start,
      endMs: nowMs,
      startIso: formatRfc3339Utc(start),
      endIso: formatRfc3339Utc(nowMs),
      resetsAtIso: formatRfc3339Utc(nextMonth),
      bucketKey: `paid:${formatRfc3339Utc(start).slice(0, 7)}`,
    };
  }

  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0);
  const tomorrow = start + 24 * 60 * 60 * 1000;
  return {
    periodLabel: 'Periode Aktif',
    startMs: start,
    endMs: nowMs,
    startIso: formatRfc3339Utc(start),
    endIso: formatRfc3339Utc(nowMs),
    resetsAtIso: formatRfc3339Utc(tomorrow),
    bucketKey: `free:${formatRfc3339Utc(start).slice(0, 10)}`,
  };
}

function getRuntimeLabel(): 'cloudflare-worker' | 'node' {
  return isCloudflareWorkerRuntime() ? 'cloudflare-worker' : 'node';
}

function buildUnconfiguredPayload(
  plan: 'free' | 'paid',
  quotaLimit: number,
  warning: string | null = null,
  scriptName = ''
): CloudflareUsageSummary {
  const windowInfo = getUsageWindow(plan);
  return {
    ok: true,
    configured: false,
    provider: 'cloudflare-graphql',
    endpoint: CLOUDFLARE_GRAPHQL_ENDPOINT,
    dataset: 'workersInvocationsAdaptive',
    scope: scriptName ? 'script' : 'account',
    scriptName: scriptName || null,
    plan,
    planName: 'Kapasitas Operasional Sistem',
    window: {
      periodLabel: windowInfo.periodLabel,
      startIso: windowInfo.startIso,
      endIso: windowInfo.endIso,
      resetsAtIso: windowInfo.resetsAtIso,
    },
    usedCount: null,
    workersRequests: null,
    pagesFunctionsRequests: null,
    includesPagesFunctions: false,
    quotaLimit,
    remainingCount: null,
    usedPercent: null,
    remainingPercent: null,
    errorsCount: null,
    subrequestsCount: null,
    syncedAt: null,
    runtime: getRuntimeLabel(),
    status: 'unknown',
    isDown: false,
    creditExhausted: false,
    warning,
  };
}

function enrichUsageHealth(summary: CloudflareUsageSummary): CloudflareUsageSummary {
  if (!summary.configured) {
    return {
      ...summary,
      status: summary.isDown ? 'down' : 'unknown',
      isDown: Boolean(summary.isDown),
      creditExhausted: Boolean(summary.creditExhausted),
    };
  }
  const creditExhausted =
    (typeof summary.remainingCount === 'number' && summary.remainingCount <= 0) ||
    (typeof summary.remainingPercent === 'number' && summary.remainingPercent <= 0) ||
    (typeof summary.usedCount === 'number' &&
      typeof summary.quotaLimit === 'number' &&
      summary.quotaLimit > 0 &&
      summary.usedCount >= summary.quotaLimit);
  const isDown = creditExhausted;
  return {
    ...summary,
    status: isDown ? 'down' : 'online',
    isDown,
    creditExhausted,
  };
}

function computePercentages(usedCount: number, quotaLimit: number): {
  remainingCount: number;
  usedPercent: number;
  remainingPercent: number;
} {
  const safeUsed = Math.max(0, Math.round(usedCount));
  const safeLimit = Math.max(0, Math.round(quotaLimit));
  const remainingCount = Math.max(0, safeLimit - safeUsed);

  if (safeLimit <= 0) {
    return { remainingCount: 0, usedPercent: 0, remainingPercent: 0 };
  }

  if (remainingCount === 0) {
    return { remainingCount: 0, usedPercent: 100, remainingPercent: 0 };
  }

  if (safeUsed === 0) {
    return { remainingCount: safeLimit, usedPercent: 0, remainingPercent: 100 };
  }

  const rawUsedPct = Math.round((safeUsed / safeLimit) * 1000) / 10;
  // Never display 100% used / 0% remaining while credits are still > 0.
  const usedPercent = Math.min(99.9, Math.max(0.1, rawUsedPct));
  const remainingPercent = Math.round((100 - usedPercent) * 10) / 10;

  return { remainingCount, usedPercent, remainingPercent };
}

async function queryCloudflareGraphql(
  apiToken: string,
  query: string,
  variables: Record<string, any>
): Promise<any> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const res = await fetch(CLOUDFLARE_GRAPHQL_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': 'MasterFX-Worker/3.3',
      },
      body: JSON.stringify({ query, variables }),
      signal: controller.signal,
    });

    const text = await res.text();
    let json: any = null;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`Cloudflare GraphQL mengembalikan respons tidak valid (HTTP ${res.status})`);
    }

    if (!res.ok) {
      const firstErr =
        Array.isArray(json?.errors) && json.errors[0]?.message
          ? String(json.errors[0].message)
          : `HTTP ${res.status}`;
      throw new Error(`Cloudflare GraphQL error (${res.status}): ${firstErr}`);
    }

    if (Array.isArray(json?.errors) && json.errors.length > 0) {
      const firstErr = json.errors[0]?.message ? String(json.errors[0].message) : 'GraphQL query error';
      throw new Error(`Cloudflare GraphQL error: ${firstErr}`);
    }

    return json?.data ?? null;
  } finally {
    clearTimeout(timeout);
  }
}

function isSubscriptionActive(sub: any): boolean {
  const state = String(sub?.state || '').trim().toLowerCase();
  if (!state) return true;
  return state !== 'cancelled' && state !== 'canceled' && state !== 'expired' && state !== 'inactive';
}

function isWorkersPaidSubscription(sub: any): boolean {
  if (!isSubscriptionActive(sub)) return false;

  const ratePlanId = String(sub?.rate_plan?.id || '').toLowerCase();
  const ratePlanName = String(sub?.rate_plan?.public_name || '').toLowerCase();
  const productName = String(sub?.product?.name || '').toLowerCase();
  const productPublicName = String(sub?.product?.public_name || '').toLowerCase();
  const scope = String(sub?.rate_plan?.scope || '').toLowerCase();
  const price = Number(sub?.price || 0);

  if (
    ratePlanId.includes('workers_paid') ||
    ratePlanId.includes('workers_standard') ||
    ratePlanId.includes('workers_unbound') ||
    ratePlanId.includes('workers_bundled') ||
    ratePlanId.includes('workers_enterprise')
  ) {
    return true;
  }

  const combinedText = `${ratePlanId} ${ratePlanName} ${productName} ${productPublicName}`;
  const mentionsWorkers = combinedText.includes('workers') || combinedText.includes('worker');
  const isExplicitFree =
    ratePlanId === 'free' ||
    ratePlanId.includes('workers_free') ||
    (combinedText.includes('free') && price <= 0);

  if (
    mentionsWorkers &&
    !isExplicitFree &&
    (price > 0 || ratePlanId.includes('paid') || ratePlanId.includes('enterprise'))
  ) {
    return true;
  }

  if (scope === 'account' && price > 0 && (mentionsWorkers || combinedText.includes('developer'))) {
    return true;
  }

  return false;
}

function extractCustomQuotaFromSubscription(sub: any): number | null {
  const components = Array.isArray(sub?.component_values) ? sub.component_values : [];
  for (const comp of components) {
    const name = String(comp?.name || '').toLowerCase();
    const displayName = String(comp?.display_name || '').toLowerCase();
    const val = Number(comp?.value || 0);
    if (
      val >= DEFAULT_FREE_DAILY_LIMIT &&
      (name.includes('request') || displayName.includes('request') || name.includes('invocation'))
    ) {
      return Math.round(val);
    }
  }
  return null;
}

function extractBillingPeriod(sub: any): BillingPeriodOverride | null {
  const startRaw = sub?.current_period_start;
  const endRaw = sub?.current_period_end;
  if (!startRaw || !endRaw) return null;
  const startMs = Date.parse(String(startRaw));
  const endMs = Date.parse(String(endRaw));
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return null;
  }
  return { startMs, endMs };
}

async function detectLiveWorkersPlan(
  apiToken: string,
  accountId: string
): Promise<{
  plan: 'free' | 'paid';
  detectedLimit: number | null;
  planName: string;
  billingPeriod: BillingPeriodOverride | null;
} | null> {
  if (!accountId) return null;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    // Only inspect account-level Workers subscriptions (never infer Workers Paid from a CDN Zone plan).
    const res = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/subscriptions`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          Accept: 'application/json',
          'User-Agent': 'MasterFX-Worker/3.3',
        },
        signal: controller.signal,
      }
    );

    if (!res.ok) return null;

    const json: any = await res.json().catch(() => null);
    const subs = Array.isArray(json?.result) ? json.result : [];
    const paidWorkersSub = subs.find((sub: any) => isWorkersPaidSubscription(sub));
    if (paidWorkersSub) {
      return {
        plan: 'paid',
        detectedLimit: extractCustomQuotaFromSubscription(paidWorkersSub),
        planName: 'Kapasitas Operasional Sistem',
        billingPeriod: extractBillingPeriod(paidWorkersSub),
      };
    }

    return {
      plan: 'free',
      detectedLimit: null,
      planName: 'Kapasitas Operasional Sistem',
      billingPeriod: null,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function resolveCloudflarePlan(
  apiToken: string,
  accountId: string,
  rawPlan: string,
  explicitLimit: number | null,
  forceRefresh: boolean
): Promise<ResolvedCloudflarePlan> {
  const planCacheKey = `${accountId}|${rawPlan}|${explicitLimit ?? ''}`;
  if (
    !forceRefresh &&
    cachedPlan &&
    cachedPlan.cacheKey === planCacheKey &&
    Date.now() - cachedPlan.fetchedAt < PLAN_CACHE_TTL_MS
  ) {
    return cachedPlan.resolved;
  }

  let resolved: ResolvedCloudflarePlan;

  if (rawPlan === 'free') {
    resolved = {
      plan: 'free',
      quotaLimit: explicitLimit ?? DEFAULT_FREE_DAILY_LIMIT,
      planName: 'Kapasitas Operasional Sistem',
      autoDetected: false,
      billingPeriod: null,
    };
  } else if (rawPlan === 'paid') {
    // Still attempt to fetch exact billing period dates if the token permits billing read.
    const detected = await detectLiveWorkersPlan(apiToken, accountId);
    resolved = {
      plan: 'paid',
      quotaLimit: explicitLimit ?? detected?.detectedLimit ?? DEFAULT_PAID_MONTHLY_LIMIT,
      planName: 'Kapasitas Operasional Sistem',
      autoDetected: false,
      billingPeriod: detected?.plan === 'paid' ? detected.billingPeriod : null,
    };
  } else {
    const detected = await detectLiveWorkersPlan(apiToken, accountId);
    if (detected) {
      const defaultLimit = detected.plan === 'paid' ? DEFAULT_PAID_MONTHLY_LIMIT : DEFAULT_FREE_DAILY_LIMIT;
      resolved = {
        plan: detected.plan,
        quotaLimit: explicitLimit ?? detected.detectedLimit ?? defaultLimit,
        planName: detected.planName,
        autoDetected: true,
        billingPeriod: detected.billingPeriod,
      };
    } else {
      resolved = {
        plan: 'free',
        quotaLimit: explicitLimit ?? DEFAULT_FREE_DAILY_LIMIT,
        planName: 'Kapasitas Operasional Sistem',
        autoDetected: false,
        billingPeriod: null,
      };
    }
  }

  cachedPlan = { cacheKey: planCacheKey, fetchedAt: Date.now(), resolved };
  return resolved;
}

async function discoverCloudflareAccountId(apiToken: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const accRes = await fetch('https://api.cloudflare.com/client/v4/accounts?per_page=5', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        Accept: 'application/json',
        'User-Agent': 'MasterFX-Worker/3.3',
      },
      signal: controller.signal,
    }).catch(() => null);

    if (accRes && accRes.ok) {
      const accJson: any = await accRes.json().catch(() => null);
      const firstAcc = Array.isArray(accJson?.result) ? accJson.result[0] : null;
      if (firstAcc?.id) {
        return String(firstAcc.id).trim();
      }
    }
  } catch {
    // ignore discovery failure
  } finally {
    clearTimeout(timeout);
  }
  return '';
}

interface InvocationTotals {
  requests: number;
  subrequests: number;
  errors: number;
}

async function queryWorkersInvocationsRange(
  apiToken: string,
  accountId: string,
  startIso: string,
  endIso: string,
  scriptName?: string,
  useExclusiveEnd = false
): Promise<InvocationTotals> {
  const endOp = useExclusiveEnd ? 'datetime_lt' : 'datetime_leq';
  const query = scriptName
    ? `query WorkersUsageAnalytics($accountTag: String!, $datetimeStart: Time!, $datetimeEnd: Time!, $scriptName: String!) {
        viewer {
          accounts(filter: { accountTag: $accountTag }) {
            workersInvocationsAdaptive(
              limit: ${GRAPHQL_GROUP_LIMIT}
              filter: {
                scriptName: $scriptName
                datetime_geq: $datetimeStart
                ${endOp}: $datetimeEnd
              }
            ) {
              sum {
                requests
                subrequests
                errors
              }
            }
          }
        }
      }`
    : `query WorkersUsageAnalytics($accountTag: String!, $datetimeStart: Time!, $datetimeEnd: Time!) {
        viewer {
          accounts(filter: { accountTag: $accountTag }) {
            workersInvocationsAdaptive(
              limit: ${GRAPHQL_GROUP_LIMIT}
              filter: {
                datetime_geq: $datetimeStart
                ${endOp}: $datetimeEnd
              }
            ) {
              sum {
                requests
                subrequests
                errors
              }
            }
          }
        }
      }`;

  const variables: Record<string, any> = {
    accountTag: accountId,
    datetimeStart: startIso,
    datetimeEnd: endIso,
  };
  if (scriptName) {
    variables.scriptName = scriptName;
  }

  const data = await queryCloudflareGraphql(apiToken, query, variables);
  const groups = data?.viewer?.accounts?.[0]?.workersInvocationsAdaptive;
  let requests = 0;
  let subrequests = 0;
  let errors = 0;
  if (Array.isArray(groups)) {
    for (const group of groups) {
      requests += Number(group?.sum?.requests || 0) || 0;
      subrequests += Number(group?.sum?.subrequests || 0) || 0;
      errors += Number(group?.sum?.errors || 0) || 0;
    }
  }
  return { requests, subrequests, errors };
}

async function queryPagesFunctionsInvocationsRange(
  apiToken: string,
  accountId: string,
  startIso: string,
  endIso: string,
  useExclusiveEnd = false
): Promise<{ requests: number; errors: number; available: boolean }> {
  const endOp = useExclusiveEnd ? 'datetime_lt' : 'datetime_leq';
  const query = `query PagesFunctionsUsageAnalytics($accountTag: String!, $datetimeStart: Time!, $datetimeEnd: Time!) {
    viewer {
      accounts(filter: { accountTag: $accountTag }) {
        pagesFunctionsInvocationsAdaptive(
          limit: ${GRAPHQL_GROUP_LIMIT}
          filter: {
            datetime_geq: $datetimeStart
            ${endOp}: $datetimeEnd
          }
        ) {
          sum {
            requests
            errors
          }
        }
      }
    }
  }`;

  try {
    const data = await queryCloudflareGraphql(apiToken, query, {
      accountTag: accountId,
      datetimeStart: startIso,
      datetimeEnd: endIso,
    });
    const groups = data?.viewer?.accounts?.[0]?.pagesFunctionsInvocationsAdaptive;
    let requests = 0;
    let errors = 0;
    if (Array.isArray(groups)) {
      for (const group of groups) {
        requests += Number(group?.sum?.requests || 0) || 0;
        errors += Number(group?.sum?.errors || 0) || 0;
      }
    }
    return { requests, errors, available: Array.isArray(groups) };
  } catch {
    // Gracefully skip if token does not have Pages Analytics access or dataset isn't enabled.
    return { requests: 0, errors: 0, available: false };
  }
}

function isTimeRangeLimitError(err: unknown): boolean {
  const msg = String((err as any)?.message || '').toLowerCase();
  return (
    msg.includes('time range') ||
    msg.includes('range is too large') ||
    msg.includes('too wide') ||
    msg.includes('exceeds') ||
    msg.includes('maximum duration')
  );
}

function buildTimeChunks(startMs: number, endMs: number, chunkMs: number) {
  const chunks: Array<{ startIso: string; endIso: string; useExclusiveEnd: boolean }> = [];
  let cursor = startMs;
  while (cursor < endMs && chunks.length < 6) {
    const next = Math.min(endMs, cursor + chunkMs);
    chunks.push({
      startIso: formatRfc3339Utc(cursor),
      endIso: formatRfc3339Utc(next),
      useExclusiveEnd: next < endMs,
    });
    cursor = next;
  }
  if (chunks.length === 0) {
    chunks.push({
      startIso: formatRfc3339Utc(startMs),
      endIso: formatRfc3339Utc(endMs),
      useExclusiveEnd: false,
    });
  }
  return chunks;
}

async function queryWorkersInvocations(
  apiToken: string,
  accountId: string,
  windowInfo: ReturnType<typeof getUsageWindow>,
  scriptName?: string
): Promise<InvocationTotals> {
  try {
    return await queryWorkersInvocationsRange(
      apiToken,
      accountId,
      windowInfo.startIso,
      windowInfo.endIso,
      scriptName,
      false
    );
  } catch (err) {
    if (windowInfo.endMs - windowInfo.startMs > PAID_CHUNK_MS && isTimeRangeLimitError(err)) {
      const chunks = buildTimeChunks(windowInfo.startMs, windowInfo.endMs, PAID_CHUNK_MS);
      const results = await Promise.all(
        chunks.map((c) =>
          queryWorkersInvocationsRange(apiToken, accountId, c.startIso, c.endIso, scriptName, c.useExclusiveEnd)
        )
      );
      return results.reduce(
        (acc, r) => ({
          requests: acc.requests + r.requests,
          subrequests: acc.subrequests + r.subrequests,
          errors: acc.errors + r.errors,
        }),
        { requests: 0, subrequests: 0, errors: 0 }
      );
    }
    throw err;
  }
}

async function queryPagesFunctionsInvocations(
  apiToken: string,
  accountId: string,
  windowInfo: ReturnType<typeof getUsageWindow>
): Promise<{ requests: number; errors: number; available: boolean }> {
  const first = await queryPagesFunctionsInvocationsRange(
    apiToken,
    accountId,
    windowInfo.startIso,
    windowInfo.endIso,
    false
  );
  if (first.available || windowInfo.endMs - windowInfo.startMs <= PAID_CHUNK_MS) {
    return first;
  }
  const chunks = buildTimeChunks(windowInfo.startMs, windowInfo.endMs, PAID_CHUNK_MS);
  const results = await Promise.all(
    chunks.map((c) =>
      queryPagesFunctionsInvocationsRange(apiToken, accountId, c.startIso, c.endIso, c.useExclusiveEnd)
    )
  );
  const anyAvailable = results.some((r) => r.available);
  if (!anyAvailable) return { requests: 0, errors: 0, available: false };
  return results.reduce(
    (acc, r) => ({
      requests: acc.requests + r.requests,
      errors: acc.errors + r.errors,
      available: true,
    }),
    { requests: 0, errors: 0, available: true }
  );
}

interface ResolvedConfigInputs {
  apiToken: string;
  accountId: string;
  scriptName: string;
  rawPlan: string;
  explicitLimit: number | null;
  configKey: string;
}

async function readConfigInputs(env?: Env): Promise<ResolvedConfigInputs> {
  const [apiToken, accountId, scriptName, rawPlanRaw, rawLimit] = await Promise.all([
    getEnvVar('CLOUDFLARE_API_TOKEN', env, ['CF_API_TOKEN']),
    getEnvVar('CLOUDFLARE_ACCOUNT_ID', env, ['CF_ACCOUNT_ID']),
    getEnvVar('CLOUDFLARE_WORKER_NAME', env, ['CF_WORKER_NAME']),
    getEnvVar('CLOUDFLARE_PLAN_TYPE', env),
    getEnvVar('CLOUDFLARE_USAGE_LIMIT', env),
  ]);

  const rawPlan = rawPlanRaw.toLowerCase();
  const explicitLimit = parsePositiveInt(rawLimit);
  const configKey = `${accountId || 'auto'}|${scriptName || 'account'}|${rawPlan || 'auto'}|${explicitLimit ?? 'default'}`;

  return { apiToken, accountId, scriptName, rawPlan, explicitLimit, configKey };
}

async function fetchLiveCloudflareUsage(
  cfg: ResolvedConfigInputs,
  forceRefresh: boolean
): Promise<CloudflareUsageSummary> {
  const { apiToken, scriptName, rawPlan, explicitLimit } = cfg;
  let { accountId } = cfg;

  if (!apiToken) {
    const fallbackPlan: 'free' | 'paid' = rawPlan === 'paid' ? 'paid' : 'free';
    const defaultLimit = fallbackPlan === 'paid' ? DEFAULT_PAID_MONTHLY_LIMIT : DEFAULT_FREE_DAILY_LIMIT;
    return buildUnconfiguredPayload(
      fallbackPlan,
      explicitLimit ?? defaultLimit,
      'Statistik pemakaian real-time sedang dalam sinkronisasi. Seluruh layanan tetap berjalan normal.',
      scriptName
    );
  }

  if (!accountId) {
    accountId = await discoverCloudflareAccountId(apiToken);
  }

  if (!accountId) {
    const fallbackPlan: 'free' | 'paid' = rawPlan === 'paid' ? 'paid' : 'free';
    const defaultLimit = fallbackPlan === 'paid' ? DEFAULT_PAID_MONTHLY_LIMIT : DEFAULT_FREE_DAILY_LIMIT;
    return buildUnconfiguredPayload(
      fallbackPlan,
      explicitLimit ?? defaultLimit,
      'Statistik pemakaian real-time sedang dalam sinkronisasi. Seluruh layanan tetap berjalan normal.',
      scriptName
    );
  }

  const resolvedPlan = await resolveCloudflarePlan(apiToken, accountId, rawPlan, explicitLimit, forceRefresh);
  const { plan, quotaLimit, planName, billingPeriod } = resolvedPlan;
  const windowInfo = getUsageWindow(plan, Date.now(), billingPeriod);

  // Account-wide quota enforces Workers + Pages Functions combined under the same 100k/day (or 10M/mo) pool.
  const workersPromise = queryWorkersInvocations(apiToken, accountId, windowInfo, scriptName || undefined);
  const pagesPromise = scriptName
    ? Promise.resolve({ requests: 0, errors: 0, available: false })
    : queryPagesFunctionsInvocations(apiToken, accountId, windowInfo);

  const [workersRes, pagesRes] = await Promise.all([workersPromise, pagesPromise]);

  const workersRequests = Math.max(0, Math.round(workersRes.requests));
  const pagesFunctionsRequests = pagesRes.available ? Math.max(0, Math.round(pagesRes.requests)) : 0;
  const usedCount = workersRequests + pagesFunctionsRequests;
  const errorsCount = Math.max(0, Math.round(workersRes.errors + (pagesRes.available ? pagesRes.errors : 0)));
  const subrequestsCount = Math.max(0, Math.round(workersRes.subrequests));

  const { remainingCount, usedPercent, remainingPercent } = computePercentages(usedCount, quotaLimit);
  const includesPagesFunctions = !scriptName && pagesRes.available;

  const creditExhausted =
    remainingCount <= 0 ||
    remainingPercent <= 0 ||
    (quotaLimit > 0 && usedCount >= quotaLimit);
  const isDown = creditExhausted;

  return {
    ok: true,
    configured: true,
    provider: 'cloudflare-graphql',
    endpoint: CLOUDFLARE_GRAPHQL_ENDPOINT,
    dataset: includesPagesFunctions && pagesFunctionsRequests > 0 ? 'workers+pagesFunctions' : 'workersInvocationsAdaptive',
    scope: scriptName ? 'script' : 'account',
    scriptName: scriptName || null,
    plan,
    planName,
    window: {
      periodLabel: windowInfo.periodLabel,
      startIso: windowInfo.startIso,
      endIso: windowInfo.endIso,
      resetsAtIso: windowInfo.resetsAtIso,
    },
    usedCount,
    workersRequests,
    pagesFunctionsRequests: includesPagesFunctions ? pagesFunctionsRequests : null,
    includesPagesFunctions,
    quotaLimit,
    remainingCount,
    usedPercent,
    remainingPercent,
    errorsCount,
    subrequestsCount,
    syncedAt: formatRfc3339Utc(Date.now()),
    runtime: getRuntimeLabel(),
    status: isDown ? 'down' : 'online',
    isDown,
    creditExhausted,
    warning: null,
  };
}

function buildEdgeCacheRequest(url: URL, cacheKey: string, utcDayKey: string): Request {
  const keyUrl = new URL('/__mfx_cf_usage_v2', url.origin);
  keyUrl.searchParams.set('day', utcDayKey);
  keyUrl.searchParams.set('k', cacheKey);
  return new Request(keyUrl.toString(), { method: 'GET' });
}

export async function handleCloudflareUsage(
  req: Request,
  url: URL,
  env?: Env,
  ctx?: ExecutionContext
): Promise<Response> {
  const method = req.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return errorResponse('Method not allowed', 405);
  }

  const inWorkers = isCloudflareWorkerRuntime();
  const forceRefresh = url.searchParams.get('refresh') === '1' || url.searchParams.get('refresh') === 'true';
  const cfg = await readConfigInputs(env);
  const now = Date.now();
  const utcDayKey = formatRfc3339Utc(now).slice(0, 10);
  const expectedFreeStartIso = `${utcDayKey}T00:00:00Z`;

  const isSameCacheWindow =
    cachedUsage !== null &&
    cachedUsage.cacheKey === cfg.configKey &&
    cachedUsage.payload.configured &&
    (cachedUsage.payload.plan === 'paid'
      ? Date.parse(cachedUsage.payload.window.resetsAtIso) > now
      : cachedUsage.windowStartIso === expectedFreeStartIso);

  const ageMs = isSameCacheWindow && cachedUsage ? now - cachedUsage.fetchedAt : Number.POSITIVE_INFINITY;

  if (
    isSameCacheWindow &&
    cachedUsage &&
    ((!forceRefresh && ageMs < USAGE_CACHE_TTL_MS) ||
      (forceRefresh && ageMs < FORCE_REFRESH_COOLDOWN_MS))
  ) {
    const enrichedHit = enrichUsageHealth(cachedUsage.payload);
    if (enrichedHit.isDown) {
      const serverId = resolveServerIdFromRequest(req, url);
      const domain = getServerDomainById(serverId);
      const dbWrite = upsertServerStatusToDb(
        {
          serverId,
          domain,
          label: getServerLabelById(serverId),
          status: 'down',
          isDown: true,
          creditExhausted: Boolean(enrichedHit.creditExhausted),
          remainingCount: enrichedHit.remainingCount,
          usedCount: enrichedHit.usedCount,
          quotaLimit: enrichedHit.quotaLimit,
          remainingPercent: enrichedHit.remainingPercent,
          httpStatus: 200,
          reason: enrichedHit.creditExhausted ? `Limit Cloudflare Workers (${domain})` : 'Down',
          latencyMs: null,
          downUntil: enrichedHit.creditExhausted ? enrichedHit.window?.resetsAtIso || null : null,
          checkedAt: enrichedHit.syncedAt || new Date().toISOString(),
        },
        env
      );
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(dbWrite.catch(() => {}));
      } else {
        await dbWrite.catch(() => {});
      }
    }
    const hitRes = jsonResponse(
      enrichedHit,
      200,
      forceRefresh ? 'no-store' : 'public, max-age=15, s-maxage=30',
      { 'X-Cache': 'HIT' }
    );
    return method === 'HEAD'
      ? new Response(null, { status: hitRes.status, headers: hitRes.headers })
      : hitRes;
  }

  const edgeCacheReq = inWorkers ? buildEdgeCacheRequest(url, cfg.configKey, utcDayKey) : null;

  if (!forceRefresh && inWorkers && edgeCacheReq) {
    try {
      const cfCache = (globalThis as any).caches?.default;
      if (cfCache && typeof cfCache.match === 'function') {
        const edgeHit = await cfCache.match(edgeCacheReq);
        if (edgeHit) {
          const edgeJson = (await edgeHit.clone().json().catch(() => null)) as CloudflareUsageSummary | null;
          const validWindow =
            edgeJson?.configured &&
            (edgeJson.plan === 'paid'
              ? Date.parse(edgeJson.window.resetsAtIso) > now
              : edgeJson.window.startIso === expectedFreeStartIso);
          if (validWindow && edgeJson) {
            const enrichedEdge = enrichUsageHealth(edgeJson);
            if (enrichedEdge.isDown) {
              const serverId = resolveServerIdFromRequest(req, url);
              const domain = getServerDomainById(serverId);
              const dbWrite = upsertServerStatusToDb(
                {
                  serverId,
                  domain,
                  label: getServerLabelById(serverId),
                  status: 'down',
                  isDown: true,
                  creditExhausted: Boolean(enrichedEdge.creditExhausted),
                  remainingCount: enrichedEdge.remainingCount,
                  usedCount: enrichedEdge.usedCount,
                  quotaLimit: enrichedEdge.quotaLimit,
                  remainingPercent: enrichedEdge.remainingPercent,
                  httpStatus: 200,
                  reason: enrichedEdge.creditExhausted ? `Limit Cloudflare Workers (${domain})` : 'Down',
                  latencyMs: null,
                  downUntil: enrichedEdge.creditExhausted ? enrichedEdge.window?.resetsAtIso || null : null,
                  checkedAt: enrichedEdge.syncedAt || new Date().toISOString(),
                },
                env
              );
              if (ctx && typeof ctx.waitUntil === 'function') {
                ctx.waitUntil(dbWrite.catch(() => {}));
              } else {
                await dbWrite.catch(() => {});
              }
            }
            cachedUsage = {
              cacheKey: cfg.configKey,
              windowStartIso: enrichedEdge.window.startIso,
              fetchedAt: enrichedEdge.syncedAt ? Math.min(now, Date.parse(enrichedEdge.syncedAt) || now) : now,
              payload: enrichedEdge,
            };
            const hitRes = jsonResponse(enrichedEdge, 200, 'public, max-age=15, s-maxage=30', {
              'X-Cache': 'EDGE-HIT',
            });
            return method === 'HEAD'
              ? new Response(null, { status: hitRes.status, headers: hitRes.headers })
              : hitRes;
          }
        }
      }
    } catch {
      // ignore edge cache errors
    }
  }

  try {
    let payload: CloudflareUsageSummary;

    if (inWorkers) {
      // Strictly request-scoped I/O inside Cloudflare Workers (no cross-request shared promise).
      payload = await fetchLiveCloudflareUsage(cfg, forceRefresh);
    } else {
      const dedupKey = `${cfg.configKey}|${utcDayKey}`;
      if (!nodeInFlightFetch || nodeInFlightFetch.key !== dedupKey || forceRefresh) {
        const p = fetchLiveCloudflareUsage(cfg, forceRefresh).finally(() => {
          if (nodeInFlightFetch?.promise === p) {
            nodeInFlightFetch = null;
          }
        });
        nodeInFlightFetch = { key: dedupKey, promise: p };
      }
      payload = await nodeInFlightFetch.promise;
    }

    payload = enrichUsageHealth(payload);

    if (payload.configured) {
      cachedUsage = {
        cacheKey: cfg.configKey,
        windowStartIso: payload.window.startIso,
        fetchedAt: Date.now(),
        payload,
      };

      const serverId = resolveServerIdFromRequest(req, url);
      const domain = getServerDomainById(serverId);
      const dbWritePromise = upsertServerStatusToDb(
        {
          serverId,
          domain,
          label: getServerLabelById(serverId),
          status: payload.isDown ? 'down' : 'online',
          isDown: Boolean(payload.isDown),
          creditExhausted: Boolean(payload.creditExhausted),
          remainingCount: payload.remainingCount,
          usedCount: payload.usedCount,
          quotaLimit: payload.quotaLimit,
          remainingPercent: payload.remainingPercent,
          httpStatus: 200,
          reason: payload.creditExhausted ? `Limit Cloudflare Workers (${domain})` : 'Normal',
          latencyMs: null,
          downUntil: payload.creditExhausted ? payload.window?.resetsAtIso || null : null,
          checkedAt: payload.syncedAt || new Date().toISOString(),
        },
        env
      );
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(dbWritePromise.catch(() => {}));
      } else {
        await dbWritePromise.catch(() => {});
      }
    }

    const clientCacheControl = !payload.configured || forceRefresh
      ? 'no-store'
      : 'public, max-age=15, s-maxage=30';

    const res = jsonResponse(payload, 200, clientCacheControl, { 'X-Cache': 'MISS' });

    if (payload.configured && inWorkers && edgeCacheReq) {
      try {
        const cfCache = (globalThis as any).caches?.default;
        if (cfCache && typeof cfCache.put === 'function') {
          // Always store a cacheable response in caches.default even when client asked for forceRefresh (no-store).
          const edgeRes = jsonResponse(payload, 200, 'public, max-age=30, s-maxage=30', {
            'X-Cache': 'EDGE-HIT',
          });
          const putPromise = cfCache.put(edgeCacheReq, edgeRes);
          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(putPromise.catch(() => {}));
          } else {
            await putPromise;
          }
        }
      } catch {
        // ignore edge cache write failure
      }
    }

    return method === 'HEAD'
      ? new Response(null, { status: res.status, headers: res.headers })
      : res;
  } catch (err: any) {
    const plan: 'free' | 'paid' = cfg.rawPlan === 'paid' ? 'paid' : 'free';
    const defaultLimit = plan === 'paid' ? DEFAULT_PAID_MONTHLY_LIMIT : DEFAULT_FREE_DAILY_LIMIT;
    const quotaLimit = cfg.explicitLimit ?? defaultLimit;

    const errMsg = String(err?.message || '').toLowerCase();
    const isQuotaErr =
      errMsg.includes('429') ||
      errMsg.includes('1027') ||
      errMsg.includes('rate limit') ||
      errMsg.includes('quota') ||
      errMsg.includes('exceeded');
    if (isQuotaErr) {
      const serverId = resolveServerIdFromRequest(req, url);
      const domain = getServerDomainById(serverId);
      const dbWrite = upsertServerStatusToDb(
        {
          serverId,
          domain,
          label: getServerLabelById(serverId),
          status: 'down',
          isDown: true,
          creditExhausted: true,
          remainingCount: 0,
          usedCount: null,
          quotaLimit,
          remainingPercent: 0,
          httpStatus: 429,
          reason: `Limit Cloudflare Workers (${domain})`,
          latencyMs: null,
          downUntil: null,
          checkedAt: new Date().toISOString(),
        },
        env
      );
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(dbWrite.catch(() => {}));
      } else {
        await dbWrite.catch(() => {});
      }
    }

    if (isSameCacheWindow && cachedUsage) {
      const staleRes = jsonResponse(
        {
          ...cachedUsage.payload,
          warning: 'Pembaruan data pemakaian sedang tertunda sementara.',
        },
        200,
        'no-store',
        { 'X-Cache': 'STALE' }
      );
      return method === 'HEAD'
        ? new Response(null, { status: staleRes.status, headers: staleRes.headers })
        : staleRes;
    }

    const fallbackRes = jsonResponse(
      buildUnconfiguredPayload(
        plan,
        quotaLimit,
        'Statistik pemakaian real-time sedang tidak tersedia sementara.',
        cfg.scriptName
      ),
      200,
      'no-store'
    );
    return method === 'HEAD'
      ? new Response(null, { status: fallbackRes.status, headers: fallbackRes.headers })
      : fallbackRes;
  }
}
