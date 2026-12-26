import type { Env } from '../types';
import {
  PostgresUnavailableError,
  retryWithPostgresSchema,
  resolvePostgresConfig,
  runPostgresOperation,
  runPostgresTransaction,
} from '../db/postgresClient';
import { decryptJsonPayload, encryptJsonPayload } from './userStateService';
import type { MetaTraderPlatform, SavedJournalAccount } from '../../types';

export interface StoredMtAccountInput {
  platform: MetaTraderPlatform;
  accountNumber: string;
  password: string;
  brokerName?: string;
  serverName?: string;
  host: string;
  port?: number;
  accessList?: string[];
  isInvestor?: boolean;
  isActive?: boolean;
  lastBalance?: number;
  lastEquity?: number;
  lastCurrency?: string;
  lastConnectedAt?: number;
}

function toIsoDateTime(ms: number): string {
  const d = new Date(Number.isFinite(ms) && ms > 0 ? ms : Date.now());
  return d.toISOString();
}

function fromPgDateTime(val: unknown): number {
  if (!val) return Date.now();
  if (val instanceof Date) return val.getTime();
  const s = String(val).trim();
  const iso = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s)
    ? s.replace(' ', 'T') + (s.endsWith('Z') ? '' : 'Z')
    : s;
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? Date.now() : ms;
}

function makeAccountRowId(userId: string, platform: MetaTraderPlatform, accountNumber: string): string {
  const cleanUser = String(userId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  const cleanAcc = String(accountNumber || '').trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
  return `${cleanUser}_${platform}_${cleanAcc}`.slice(0, 120);
}

function normalizePlatform(raw: unknown): MetaTraderPlatform {
  return String(raw || '').toLowerCase() === 'mt4' ? 'mt4' : 'mt5';
}

function normalizeAccessList(raw: unknown, fallbackHost: string): string[] {
  if (Array.isArray(raw)) {
    const cleaned = raw.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 16);
    if (cleaned.length > 0) return cleaned;
  }
  return fallbackHost ? [fallbackHost] : [];
}

export interface ListedMtAccountsResult {
  accounts: SavedJournalAccount[];
  activeAccountId: string | null;
  decryptErrorCount: number;
}

export async function listUserMetatraderAccounts(
  env: Env | undefined,
  userId: string
): Promise<ListedMtAccountsResult> {
  if (!resolvePostgresConfig(env).configured) {
    return { accounts: [], activeAccountId: null, decryptErrorCount: 0 };
  }
  const op = await runPostgresOperation(
    env,
    (pool) =>
      pool.query(
        `SELECT id, platform, account_number, credentials_ciphertext, broker_name, server_name, host, port,
                access_list_json, is_investor, is_active, last_balance, last_equity, last_currency, last_connected_at
         FROM mfx_metatrader_accounts
         WHERE user_id = $1
         ORDER BY is_active DESC, last_connected_at DESC
         LIMIT 50`,
        [userId]
      ),
    { maxRetries: 2 }
  );
  if (!op.usedPostgres) {
    throw new PostgresUnavailableError(undefined, true);
  }
  const [rows] = op.value as any;

  const accounts: SavedJournalAccount[] = [];
  let activeAccountId: string | null = null;
  let decryptErrorCount = 0;

  if (Array.isArray(rows)) {
    for (const rawRow of rows) {
      const r = rawRow as Record<string, any>;
      const platform = normalizePlatform(r.platform);
      const accountNumber = String(r.account_number || '').trim();
      const host = String(r.host || '').trim();
      if (!accountNumber || !host) continue;

      const rawCiphertext = String(r.credentials_ciphertext || '');
      const dec = await decryptJsonPayload<{ password?: string }>(rawCiphertext, env);
      if (dec.decryptError) {
        decryptErrorCount += 1;
      }
      const password = typeof dec.data?.password === 'string' ? dec.data.password : '';
      if (!dec.decryptError && dec.usedSecondaryKey && password && r.id) {
        const rowIdToUpgrade = String(r.id);
        void (async () => {
          try {
            const reencrypted = await encryptJsonPayload({ password }, env);
            await runPostgresOperation(
              env,
              (pool) =>
                pool.query(
                  `UPDATE mfx_metatrader_accounts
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
      let accessList: string[] = [];
      try {
        const parsedAl =
          typeof r.access_list_json === 'string'
            ? JSON.parse(r.access_list_json)
            : r.access_list_json;
        accessList = normalizeAccessList(parsedAl, host);
      } catch {
        accessList = host ? [host] : [];
      }

      const clientId = `${platform}_${accountNumber}`;
      if (Boolean(Number(r.is_active)) && !activeAccountId) {
        activeAccountId = clientId;
      }

      accounts.push({
        id: clientId,
        platform,
        accountNumber,
        password,
        brokerName: String(r.broker_name || ''),
        serverName: String(r.server_name || host),
        host,
        port: Number(r.port || 443) || 443,
        accessList,
        lastConnectedAt: fromPgDateTime(r.last_connected_at),
        ...(r.last_balance !== null && r.last_balance !== undefined && Number.isFinite(Number(r.last_balance))
          ? { lastBalance: Number(r.last_balance) }
          : {}),
        ...(r.last_equity !== null && r.last_equity !== undefined && Number.isFinite(Number(r.last_equity))
          ? { lastEquity: Number(r.last_equity) }
          : {}),
        ...(r.last_currency ? { lastCurrency: String(r.last_currency) } : {}),
        ...(r.is_investor === 0 || r.is_investor === 1
          ? { isInvestor: Boolean(Number(r.is_investor)) }
          : {}),
      });
    }
  }

  return { accounts, activeAccountId, decryptErrorCount };
}

export async function upsertUserMetatraderAccount(
  env: Env | undefined,
  userId: string,
  input: StoredMtAccountInput
): Promise<SavedJournalAccount> {
  const platform = normalizePlatform(input.platform);
  const accountNumber = String(input.accountNumber || '').trim().slice(0, 64);
  const host = String(input.host || '').trim().slice(0, 191);
  const serverName = String(input.serverName || host).trim().slice(0, 191);
  const brokerName = String(input.brokerName || '').trim().slice(0, 160);
  const port = Number.isFinite(Number(input.port)) && Number(input.port) > 0 ? Math.floor(Number(input.port)) : 443;
  const accessList = normalizeAccessList(input.accessList, host);
  const lastConnectedAt = Number(input.lastConnectedAt || Date.now());
  const isActive = input.isActive !== false;

  if (!accountNumber || !host) {
    throw new Error('Nomor akun dan host server MetaTrader wajib diisi.');
  }

  const rowId = makeAccountRowId(userId, platform, accountNumber);
  const encryptedCreds = await encryptJsonPayload(
    { password: String(input.password || '') },
    env
  );

  await runPostgresTransaction(env, async (conn) => {
    if (isActive) {
      await conn.query(
        `UPDATE mfx_metatrader_accounts SET is_active = 0 WHERE user_id = $1`,
        [userId]
      );
    }

    let finalCiphertext = encryptedCreds;
    if (!input.password) {
      const [existingRows] = await conn.query(
        `SELECT credentials_ciphertext FROM mfx_metatrader_accounts
         WHERE user_id = $1 AND platform = $2 AND account_number = $3 LIMIT 1`,
        [userId, platform, accountNumber]
      );
      if (Array.isArray(existingRows) && existingRows[0]?.credentials_ciphertext) {
        finalCiphertext = String(existingRows[0].credentials_ciphertext);
      }
    }

    await conn.query(
      `INSERT INTO mfx_metatrader_accounts (
         id, user_id, platform, account_number, credentials_ciphertext,
         broker_name, server_name, host, port, access_list_json,
         is_investor, is_active, last_balance, last_equity, last_currency,
         last_connected_at, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14, $15, $16::timestamptz, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id, platform, account_number) DO UPDATE SET
         credentials_ciphertext = EXCLUDED.credentials_ciphertext,
         broker_name = COALESCE(NULLIF(EXCLUDED.broker_name, ''), mfx_metatrader_accounts.broker_name),
         server_name = COALESCE(NULLIF(EXCLUDED.server_name, ''), mfx_metatrader_accounts.server_name),
         host = EXCLUDED.host,
         port = EXCLUDED.port,
         access_list_json = EXCLUDED.access_list_json,
         is_investor = COALESCE(EXCLUDED.is_investor, mfx_metatrader_accounts.is_investor),
         is_active = EXCLUDED.is_active,
         last_balance = COALESCE(EXCLUDED.last_balance, mfx_metatrader_accounts.last_balance),
         last_equity = COALESCE(EXCLUDED.last_equity, mfx_metatrader_accounts.last_equity),
         last_currency = COALESCE(NULLIF(EXCLUDED.last_currency, ''), mfx_metatrader_accounts.last_currency),
         last_connected_at = GREATEST(mfx_metatrader_accounts.last_connected_at, EXCLUDED.last_connected_at),
         updated_at = CURRENT_TIMESTAMP`,
      [
        rowId,
        userId,
        platform,
        accountNumber,
        finalCiphertext,
        brokerName,
        serverName,
        host,
        port,
        JSON.stringify(accessList),
        typeof input.isInvestor === 'boolean' ? (input.isInvestor ? 1 : 0) : null,
        isActive ? 1 : 0,
        Number.isFinite(Number(input.lastBalance)) ? Number(input.lastBalance) : null,
        Number.isFinite(Number(input.lastEquity)) ? Number(input.lastEquity) : null,
        input.lastCurrency ? String(input.lastCurrency).trim().slice(0, 16) : null,
        toIsoDateTime(lastConnectedAt),
      ]
    );
  });

  return {
    id: `${platform}_${accountNumber}`,
    platform,
    accountNumber,
    password: String(input.password || ''),
    brokerName,
    serverName,
    host,
    port,
    accessList,
    lastConnectedAt,
    ...(Number.isFinite(Number(input.lastBalance)) ? { lastBalance: Number(input.lastBalance) } : {}),
    ...(Number.isFinite(Number(input.lastEquity)) ? { lastEquity: Number(input.lastEquity) } : {}),
    ...(input.lastCurrency ? { lastCurrency: String(input.lastCurrency).trim() } : {}),
    ...(typeof input.isInvestor === 'boolean' ? { isInvestor: input.isInvestor } : {}),
  };
}

export async function deleteUserMetatraderAccount(
  env: Env | undefined,
  userId: string,
  platform: MetaTraderPlatform,
  accountNumber: string
): Promise<boolean> {
  const cleanAcc = String(accountNumber || '').trim();
  const [res] = await retryWithPostgresSchema<any>(env, (pool) =>
    pool.query(
      `DELETE FROM mfx_metatrader_accounts
       WHERE user_id = $1 AND platform = $2 AND account_number = $3`,
      [userId, normalizePlatform(platform), cleanAcc]
    )
  );
  return Number((res as any)?.affectedRows || 0) > 0;
}
