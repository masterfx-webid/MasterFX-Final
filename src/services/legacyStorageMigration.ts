import { getAuthMemoryToken } from './authService';

/**
 * Isolated ONE-TIME migration utility (Requirement #7).
 *
 * Reads legacy MasterFX keys left behind in the user's browser from older
 * releases, uploads them to POST /api/user/state/migrate (MySQL MantaHost),
 * verifies server confirmation, and ONLY THEN deletes those legacy keys from
 * the browser.
 *
 * This module NEVER writes any application data back into browser storage.
 */

const LEGACY_PREFIXES = [
  'masterfx_',
  'master_scalping_',
  'mfx_',
];

const LEGACY_EXACT_KEYS = new Set<string>([
  'smc_mtf_settings',
  'market_news_lang_pref',
  'market_news_region_pref',
]);

const SKIP_EXACT_KEYS = new Set<string>([
  'mfx_session',
  'masterfx_social_links',
  'masterfx_ai_catalog_v2',
  'masterfx_prexzy_event_ai_cache_v1',
  'masterfx_tv_working_channels_v3',
  'masterfx_tv_dead_channels_v3',
  'masterfx_last_biquote_usdidr_v1',
  '__mfx_last_synced_uid',
]);

const SKIP_PREFIXES = [
  'chart_candles_cache_',
  'masterfx_community_msgs_',
  'masterfx_journal_cache_symbols',
  'market_news_cache_',
  'economic_calendar_events_',
  'mfx_article_image_',
  'biquote_',
  'mfx_host_bridge',
  'masterfx_server_iframe_',
];

function isLegacyUserKey(key: string): boolean {
  if (!key || SKIP_EXACT_KEYS.has(key)) return false;
  if (SKIP_PREFIXES.some((p) => key.startsWith(p))) return false;
  if (LEGACY_EXACT_KEYS.has(key)) return true;
  return LEGACY_PREFIXES.some((p) => key.startsWith(p));
}

function getLegacyStorageHandle(kind: 'localStorage' | 'sessionStorage'): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return (window as any)[kind] || null;
  } catch {
    return null;
  }
}

export interface LegacyMigrationResult {
  attempted: boolean;
  foundKeys: number;
  migratedCount: number;
  skippedCount: number;
  clearedLegacyKeys: number;
  error?: string | null;
}

export function scanLegacyBrowserKeys(): {
  userData: Record<string, string>;
  removableLocalKeys: string[];
  removableSessionKeys: string[];
} {
  const userData: Record<string, string> = {};
  const removableLocalKeys: string[] = [];
  const removableSessionKeys: string[] = [];

  const ls = getLegacyStorageHandle('localStorage');
  if (ls) {
    try {
      for (let i = 0; i < ls.length; i += 1) {
        const key = ls.key(i);
        if (!key) continue;
        if (isLegacyUserKey(key)) {
          const val = ls.getItem(key);
          if (typeof val === 'string') {
            userData[key] = val;
            removableLocalKeys.push(key);
          }
        } else if (
          key.startsWith('chart_candles_cache_') ||
          key.startsWith('market_news_cache_') ||
          key.startsWith('economic_calendar_events_') ||
          key.startsWith('mfx_article_image_') ||
          key === 'mfx_session' ||
          key === '__mfx_last_synced_uid'
        ) {
          removableLocalKeys.push(key);
        }
      }
    } catch {
      // ignore locked storage
    }
  }

  const ss = getLegacyStorageHandle('sessionStorage');
  if (ss) {
    try {
      for (let i = 0; i < ss.length; i += 1) {
        const key = ss.key(i);
        if (!key) continue;
        if (isLegacyUserKey(key)) {
          const val = ss.getItem(key);
          if (typeof val === 'string' && !(key in userData)) {
            userData[key] = val;
          }
          removableSessionKeys.push(key);
        }
      }
    } catch {
      // ignore locked storage
    }
  }

  return { userData, removableLocalKeys, removableSessionKeys };
}

/**
 * Uploads any legacy browser-stored user data to MySQL MantaHost and clears
 * legacy keys ONLY after the backend confirms successful database persistence.
 */
export async function migrateLegacyBrowserStorageToMysql(): Promise<LegacyMigrationResult> {
  const { userData, removableLocalKeys, removableSessionKeys } = scanLegacyBrowserKeys();
  const foundKeys = Object.keys(userData).length;

  const ls = getLegacyStorageHandle('localStorage');
  const ss = getLegacyStorageHandle('sessionStorage');

  if (foundKeys === 0) {
    let cleared = 0;
    if (ls) {
      for (const k of removableLocalKeys) {
        try {
          ls.removeItem(k);
          cleared += 1;
        } catch {}
      }
    }
    if (ss) {
      for (const k of removableSessionKeys) {
        try {
          ss.removeItem(k);
          cleared += 1;
        } catch {}
      }
    }
    return {
      attempted: false,
      foundKeys: 0,
      migratedCount: 0,
      skippedCount: 0,
      clearedLegacyKeys: cleared,
      error: null,
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'MasterFX',
  };
  const token = getAuthMemoryToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  try {
    const res = await fetch('/api/user/state/migrate', {
      method: 'POST',
      headers,
      credentials: 'include',
      cache: 'no-store',
      body: JSON.stringify({ state: userData }),
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || json?.status !== 'success') {
      return {
        attempted: true,
        foundKeys,
        migratedCount: 0,
        skippedCount: 0,
        clearedLegacyKeys: 0,
        error:
          json?.message ||
          `Migrasi ditunda karena backend MySQL MantaHost mengembalikan status ${res.status}.`,
      };
    }

    // Only clear legacy browser keys after confirmed MySQL persistence
    let cleared = 0;
    if (ls) {
      for (const k of removableLocalKeys) {
        try {
          ls.removeItem(k);
          cleared += 1;
        } catch {}
      }
    }
    if (ss) {
      for (const k of removableSessionKeys) {
        try {
          ss.removeItem(k);
          cleared += 1;
        } catch {}
      }
    }

    return {
      attempted: true,
      foundKeys,
      migratedCount: Number(json.data?.migratedCount || 0),
      skippedCount: Number(json.data?.skippedCount || 0),
      clearedLegacyKeys: cleared,
      error: null,
    };
  } catch (err: any) {
    return {
      attempted: true,
      foundKeys,
      migratedCount: 0,
      skippedCount: 0,
      clearedLegacyKeys: 0,
      error: err?.message || 'Gagal menghubungi backend untuk migrasi data lama.',
    };
  }
}
