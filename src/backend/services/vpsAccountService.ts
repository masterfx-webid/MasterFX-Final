import type { Env } from '../types';
import {
  PostgresUnavailableError,
  retryWithPostgresSchema,
  resolvePostgresConfig,
  runPostgresOperation,
  runPostgresTransaction,
} from '../db/postgresClient';
import { decryptJsonPayload, encryptJsonPayload } from './userStateService';

export interface StoredVpsAccountInput {
  profileId: string;
  label?: string;
  host: string;
  sshPort?: number;
  username?: string;
  agentPort?: number;
  agentToken: string;
  isActive?: boolean;
  lastMtAccountNumber?: string;
  reachableExternally?: boolean;
  provisionedAtMs?: number;
  lastSyncedAtMs?: number;
  expiresAtMs?: number | null;
  billingCycleDays?: number | null;
  osInstalledAtMs?: number | null;
  workerFirstStartedAtMs?: number | null;
  hostInfo?: Record<string, any> | null;
  lastConnectedAtMs?: number;
  shopOrderId?: string | null;
  shopOrderCode?: string | null;
  expiryLocked?: boolean;
}

export interface StoredVpsProfileRecord {
  id: string;
  host: string;
  sshPort: number;
  username: string;
  agentPort: number;
  agentToken: string;
  label: string;
  provisionedAtMs: number;
  lastSyncedAtMs?: number;
  expiresAtMs: number | null;
  billingCycleDays: number | null;
  osInstalledAtMs: number | null;
  workerFirstStartedAtMs: number | null;
  hostInfo: Record<string, any> | null;
  lastConnectedAtMs: number;
  lastMtAccountNumber?: string;
  reachableExternally?: boolean;
  shopOrderId?: string | null;
  shopOrderCode?: string | null;
  expiryLocked?: boolean;
}

function toIsoDateTime(ms: number): string {
  const safeMs = Number.isFinite(ms) && ms > 0 ? ms : Date.now();
  return new Date(safeMs).toISOString();
}

function fromPgDateTime(val: unknown): number {
  if (!val) return Date.now();
  if (val instanceof Date) return val.getTime();
  const str = String(val).trim();
  if (!str) return Date.now();
  const parsed = Date.parse(str.includes('T') ? str : `${str.replace(' ', 'T')}Z`);
  return Number.isFinite(parsed) ? parsed : Date.now();
}

function normalizeProfileId(raw: string, host: string, agentPort: number): string {
  const clean = String(raw || '').trim().slice(0, 120);
  if (clean) return clean;
  return `${host.toLowerCase()}:${agentPort}`.slice(0, 120);
}

function makeRowId(userId: string, profileId: string): string {
  const cleanUser = userId.trim().slice(0, 48);
  const cleanProf = profileId.replace(/[^a-zA-Z0-9._:-]/g, '_').slice(0, 72);
  return `vps_${cleanUser}_${cleanProf}`.slice(0, 128);
}

function parseOptionalPosInt(val: unknown, maxVal?: number): number | null {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return null;
  const rounded = Math.round(num);
  return maxVal ? Math.min(maxVal, rounded) : rounded;
}

interface AuthoritativeShopVpsExpiry {
  orderId: string;
  orderCode: string;
  expiresAtMs: number;
  billingCycleDays: number;
}

const INACTIVE_SHOP_ORDER_STATUSES = new Set(['CANCELLED', 'EXPIRED', 'FAILED']);

function extractShopOrderExpiry(rawOrder: Record<string, any>): {
  hostKey: string;
  info: AuthoritativeShopVpsExpiry;
} | null {
  const status = String(rawOrder?.status || '').toUpperCase();
  if (INACTIVE_SHOP_ORDER_STATUSES.has(status)) return null;
  const host = String(rawOrder?.vps?.publicIp || '').trim().toLowerCase();
  if (!host) return null;
  const periodEndRaw = rawOrder?.vps?.currentPeriodEnd;
  const expiresAtMs = periodEndRaw ? Date.parse(String(periodEndRaw)) : NaN;
  if (!Number.isFinite(expiresAtMs) || expiresAtMs <= 0) return null;
  const orderId = String(rawOrder?.id || '').trim();
  if (!orderId) return null;
  const startCandidate =
    Date.parse(String(rawOrder?.vps?.readyAt || '')) ||
    Date.parse(String(rawOrder?.paidAt || '')) ||
    Date.parse(String(rawOrder?.createdAt || ''));
  const billingCycleDays =
    Number.isFinite(startCandidate) && startCandidate > 0 && expiresAtMs - startCandidate > 86_400_000
      ? Math.max(1, Math.min(3650, Math.round((expiresAtMs - startCandidate) / 86_400_000)))
      : Math.max(1, Math.min(3650, Math.round(Number(rawOrder?.periods || 1) * 30)));
  const orderCode = orderId.slice(-8).toUpperCase();
  return {
    hostKey: host,
    info: {
      orderId,
      orderCode,
      expiresAtMs: Math.round(expiresAtMs),
      billingCycleDays,
    },
  };
}

async function loadActiveShopOrdersByHost(
  env: Env | undefined,
  userId: string
): Promise<Map<string, AuthoritativeShopVpsExpiry>> {
  const map = new Map<string, AuthoritativeShopVpsExpiry>();
  if (!resolvePostgresConfig(env).configured || !userId) return map;
  try {
    const op = await runPostgresOperation(
      env,
      (pool) =>
        pool.query(
          `SELECT order_json FROM mfx_vps_shop_orders
           WHERE user_id = $1 AND status NOT IN ('CANCELLED', 'EXPIRED', 'FAILED')
           ORDER BY created_at DESC
           LIMIT 50`,
          [userId]
        ),
      { maxRetries: 1 }
    );
    if (!op.usedPostgres) return map;
    const [rows] = op.value as any;
    if (!Array.isArray(rows)) return map;
    for (const row of rows) {
      let parsed: Record<string, any> | null = null;
      try {
        parsed =
          typeof row?.order_json === 'string'
            ? JSON.parse(row.order_json)
            : row?.order_json && typeof row.order_json === 'object'
              ? row.order_json
              : null;
      } catch {
        parsed = null;
      }
      if (!parsed) continue;
      const extracted = extractShopOrderExpiry(parsed);
      if (extracted && !map.has(extracted.hostKey)) {
        map.set(extracted.hostKey, extracted.info);
      }
    }
  } catch {
    // non-fatal
  }
  return map;
}

export async function listUserVpsAccounts(
  env: Env | undefined,
  userId: string
): Promise<{
  profiles: StoredVpsProfileRecord[];
  activeProfileId: string | null;
  decryptErrorCount: number;
}> {
  if (!resolvePostgresConfig(env).configured) {
    return { profiles: [], activeProfileId: null, decryptErrorCount: 0 };
  }
  const op = await runPostgresOperation(
    env,
    (pool) =>
      pool.query(
        `SELECT
           id, profile_id, label, host, ssh_port, username, agent_port,
           credentials_ciphertext, is_active, last_mt_account_number,
           reachable_externally, meta_json, last_connected_at
         FROM mfx_vps_accounts
         WHERE user_id = $1
         ORDER BY is_active DESC, last_connected_at DESC
         LIMIT 30`,
        [userId]
      ),
    { maxRetries: 2 }
  );
  if (!op.usedPostgres) {
    throw new PostgresUnavailableError(undefined, true);
  }
  const [rows] = op.value as any;
  const shopOrdersByHost = await loadActiveShopOrdersByHost(env, userId);

  const profiles: StoredVpsProfileRecord[] = [];
  let activeProfileId: string | null = null;
  let decryptErrorCount = 0;

  if (Array.isArray(rows)) {
    for (const rawRow of rows) {
      const r = rawRow as Record<string, any>;
      const host = String(r.host || '').trim();
      const agentPort = parseOptionalPosInt(r.agent_port, 65535) || 3847;
      const profileId = normalizeProfileId(String(r.profile_id || ''), host, agentPort);
      if (!host) continue;

      const rawCiphertext = String(r.credentials_ciphertext || '');
      const dec = await decryptJsonPayload<{ agentToken?: string }>(rawCiphertext, env);
      if (dec.decryptError) {
        decryptErrorCount += 1;
      }
      const agentToken = typeof dec.data?.agentToken === 'string' ? dec.data.agentToken.trim() : '';
      if (!dec.decryptError && dec.usedSecondaryKey && agentToken && r.id) {
        const rowIdToUpgrade = String(r.id);
        void (async () => {
          try {
            const reencrypted = await encryptJsonPayload({ agentToken }, env);
            await runPostgresOperation(
              env,
              (pool) =>
                pool.query(
                  `UPDATE mfx_vps_accounts
                   SET credentials_ciphertext = $1
                   WHERE id = $2 AND credentials_ciphertext = $3`,
                  [reencrypted, rowIdToUpgrade, rawCiphertext]
                ),
              { maxRetries: 1 }
            );
          } catch {
            // non-fatal
          }
        })();
      }

      let meta: Record<string, any> = {};
      try {
        meta =
          typeof r.meta_json === 'string'
            ? JSON.parse(r.meta_json)
            : r.meta_json && typeof r.meta_json === 'object'
              ? r.meta_json
              : {};
      } catch {
        meta = {};
      }

      const lastConnectedAtMs = fromPgDateTime(r.last_connected_at);
      if (Boolean(Number(r.is_active)) && !activeProfileId) {
        activeProfileId = profileId;
      }

      const shopOrder = shopOrdersByHost.get(host.toLowerCase()) || null;
      profiles.push({
        id: profileId,
        host,
        sshPort: parseOptionalPosInt(r.ssh_port, 65535) || 22,
        username: String(r.username || 'root').trim() || 'root',
        agentPort,
        agentToken,
        label: String(r.label || `${String(r.username || 'root').trim() || 'root'}@${host}`),
        provisionedAtMs: parseOptionalPosInt(meta.provisionedAtMs) || lastConnectedAtMs,
        ...(parseOptionalPosInt(meta.lastSyncedAtMs)
          ? { lastSyncedAtMs: parseOptionalPosInt(meta.lastSyncedAtMs)! }
          : {}),
        expiresAtMs: shopOrder ? shopOrder.expiresAtMs : parseOptionalPosInt(meta.expiresAtMs),
        billingCycleDays: shopOrder
          ? shopOrder.billingCycleDays
          : parseOptionalPosInt(meta.billingCycleDays, 3650),
        osInstalledAtMs: parseOptionalPosInt(meta.osInstalledAtMs),
        workerFirstStartedAtMs: parseOptionalPosInt(meta.workerFirstStartedAtMs),
        hostInfo: meta.hostInfo && typeof meta.hostInfo === 'object' ? meta.hostInfo : null,
        lastConnectedAtMs,
        ...(r.last_mt_account_number
          ? { lastMtAccountNumber: String(r.last_mt_account_number) }
          : {}),
        ...(r.reachable_externally === 0 || r.reachable_externally === 1
          ? { reachableExternally: Boolean(Number(r.reachable_externally)) }
          : {}),
        ...(shopOrder
          ? {
              shopOrderId: shopOrder.orderId,
              shopOrderCode: shopOrder.orderCode,
              expiryLocked: true,
            }
          : {}),
      });
    }
  }

  return { profiles, activeProfileId, decryptErrorCount };
}

export async function upsertUserVpsAccount(
  env: Env | undefined,
  userId: string,
  input: StoredVpsAccountInput
): Promise<StoredVpsProfileRecord> {
  const host = String(input.host || '').trim().slice(0, 191);
  if (!host) {
    throw new Error('Host/IP VPS wajib diisi.');
  }
  const agentPort = parseOptionalPosInt(input.agentPort, 65535) || 3847;
  const sshPort = parseOptionalPosInt(input.sshPort, 65535) || 22;
  const username = String(input.username || 'root').trim().slice(0, 120) || 'root';
  const profileId = normalizeProfileId(input.profileId, host, agentPort);
  const label = String(input.label || `${username}@${host}`).trim().slice(0, 191);
  const lastConnectedAtMs =
    Number.isFinite(Number(input.lastConnectedAtMs)) && Number(input.lastConnectedAtMs) > 0
      ? Math.round(Number(input.lastConnectedAtMs))
      : Date.now();
  const isActive = input.isActive !== false;
  const cleanToken = String(input.agentToken || '').trim();
  const lastMtAccountNumber = input.lastMtAccountNumber
    ? String(input.lastMtAccountNumber).trim().slice(0, 64)
    : null;
  const reachableExternally =
    typeof input.reachableExternally === 'boolean' ? (input.reachableExternally ? 1 : 0) : null;

  const shopOrdersByHost = await loadActiveShopOrdersByHost(env, userId);
  const shopOrder = shopOrdersByHost.get(host.toLowerCase()) || null;

  const meta = {
    provisionedAtMs: parseOptionalPosInt(input.provisionedAtMs) || lastConnectedAtMs,
    lastSyncedAtMs: parseOptionalPosInt(input.lastSyncedAtMs) || undefined,
    expiresAtMs: shopOrder ? shopOrder.expiresAtMs : parseOptionalPosInt(input.expiresAtMs),
    billingCycleDays: shopOrder
      ? shopOrder.billingCycleDays
      : parseOptionalPosInt(input.billingCycleDays, 3650),
    osInstalledAtMs: parseOptionalPosInt(input.osInstalledAtMs),
    workerFirstStartedAtMs: parseOptionalPosInt(input.workerFirstStartedAtMs),
    hostInfo: input.hostInfo && typeof input.hostInfo === 'object' ? input.hostInfo : null,
    ...(shopOrder
      ? {
          shopOrderId: shopOrder.orderId,
          shopOrderCode: shopOrder.orderCode,
          expiryLocked: true,
        }
      : {}),
  };

  const rowId = makeRowId(userId, profileId);
  const encryptedCreds = await encryptJsonPayload({ agentToken: cleanToken }, env);

  await runPostgresTransaction(env, async (conn) => {
    if (isActive) {
      await conn.query(`UPDATE mfx_vps_accounts SET is_active = 0 WHERE user_id = $1`, [userId]);
    }

    let finalCiphertext = encryptedCreds;
    if (!cleanToken) {
      const [existingRows] = await conn.query(
        `SELECT credentials_ciphertext FROM mfx_vps_accounts
         WHERE user_id = $1 AND profile_id = $2 LIMIT 1`,
        [userId, profileId]
      );
      if (Array.isArray(existingRows) && existingRows[0]?.credentials_ciphertext) {
        finalCiphertext = String(existingRows[0].credentials_ciphertext);
      }
    }

    await conn.query(
      `INSERT INTO mfx_vps_accounts (
         id, user_id, profile_id, label, host, ssh_port, username, agent_port,
         credentials_ciphertext, is_active, last_mt_account_number,
         reachable_externally, meta_json, last_connected_at, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14::timestamptz, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id, profile_id) DO UPDATE SET
         label = COALESCE(NULLIF(EXCLUDED.label, ''), mfx_vps_accounts.label),
         host = EXCLUDED.host,
         ssh_port = EXCLUDED.ssh_port,
         username = EXCLUDED.username,
         agent_port = EXCLUDED.agent_port,
         credentials_ciphertext = EXCLUDED.credentials_ciphertext,
         is_active = EXCLUDED.is_active,
         last_mt_account_number = COALESCE(NULLIF(EXCLUDED.last_mt_account_number, ''), mfx_vps_accounts.last_mt_account_number),
         reachable_externally = COALESCE(EXCLUDED.reachable_externally, mfx_vps_accounts.reachable_externally),
         meta_json = EXCLUDED.meta_json,
         last_connected_at = GREATEST(mfx_vps_accounts.last_connected_at, EXCLUDED.last_connected_at),
         updated_at = CURRENT_TIMESTAMP`,
      [
        rowId,
        userId,
        profileId,
        label,
        host,
        sshPort,
        username,
        agentPort,
        finalCiphertext,
        isActive ? 1 : 0,
        lastMtAccountNumber,
        reachableExternally,
        JSON.stringify(meta),
        toIsoDateTime(lastConnectedAtMs),
      ]
    );
  });

  return {
    id: profileId,
    host,
    sshPort,
    username,
    agentPort,
    agentToken: cleanToken,
    label,
    provisionedAtMs: meta.provisionedAtMs,
    ...(meta.lastSyncedAtMs ? { lastSyncedAtMs: meta.lastSyncedAtMs } : {}),
    expiresAtMs: meta.expiresAtMs,
    billingCycleDays: meta.billingCycleDays,
    osInstalledAtMs: meta.osInstalledAtMs,
    workerFirstStartedAtMs: meta.workerFirstStartedAtMs,
    hostInfo: meta.hostInfo,
    lastConnectedAtMs,
    ...(lastMtAccountNumber ? { lastMtAccountNumber } : {}),
    ...(typeof input.reachableExternally === 'boolean'
      ? { reachableExternally: input.reachableExternally }
      : {}),
    ...(shopOrder
      ? {
          shopOrderId: shopOrder.orderId,
          shopOrderCode: shopOrder.orderCode,
          expiryLocked: true,
        }
      : {}),
  };
}

export async function setActiveVpsAccount(
  env: Env | undefined,
  userId: string,
  profileId: string | null
): Promise<boolean> {
  let updated = false;
  await runPostgresTransaction(env, async (conn) => {
    await conn.query(`UPDATE mfx_vps_accounts SET is_active = 0 WHERE user_id = $1`, [userId]);
    if (profileId && profileId.trim()) {
      const [res] = await conn.query(
        `UPDATE mfx_vps_accounts
         SET is_active = 1, last_connected_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP
         WHERE user_id = $1 AND profile_id = $2`,
        [userId, profileId.trim().slice(0, 120)]
      );
      updated = Number((res as any)?.affectedRows || 0) > 0;
    } else {
      updated = true;
    }
  });
  return updated;
}

export async function deleteUserVpsAccount(
  env: Env | undefined,
  userId: string,
  profileId: string
): Promise<boolean> {
  const cleanId = String(profileId || '').trim().slice(0, 120);
  if (!cleanId) return false;
  const [res] = await retryWithPostgresSchema<any>(env, (pool) =>
    pool.query(
      `DELETE FROM mfx_vps_accounts WHERE user_id = $1 AND profile_id = $2`,
      [userId, cleanId]
    )
  );
  return Number((res as any)?.affectedRows || 0) > 0;
}
