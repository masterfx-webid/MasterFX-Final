/**
 * MasterFX Pure In-Memory State Store (RAM Only)
 *
 * Replaces browser localStorage/sessionStorage/IndexedDB for ALL user data.
 * MySQL (mantahost.com) via /api/user/state is the ONLY permanent storage.
 * Zero data is ever written to window.localStorage, window.sessionStorage, or IndexedDB.
 */

export type DbSyncPhase = 'idle' | 'hydrating' | 'saving' | 'saved' | 'offline' | 'error';

export interface DbSyncStatus {
  phase: DbSyncPhase;
  pendingCount: number;
  lastSavedAtMs: number | null;
  lastError: string | null;
  dbEngine: 'mysql' | 'local-fallback' | null;
  serverVersion: number;
  decryptBlocked?: boolean;
}

type ChangeAction = 'set' | 'remove' | 'clear';
export type StoreChangeListener = (action: ChangeAction, key?: string, value?: string) => void;
type SyncStatusListener = (status: DbSyncStatus) => void;

class MemoryKeyValueStore {
  private readonly data = new Map<string, string>();
  private readonly listeners = new Set<StoreChangeListener>();
  private suppressNotify = false;

  get length(): number {
    return this.data.size;
  }

  getItem(key: string): string | null {
    const val = this.data.get(String(key));
    return val === undefined ? null : val;
  }

  setItem(key: string, value: string): void {
    const k = String(key);
    const v = String(value);
    const prev = this.data.get(k);
    if (prev === v) return;
    this.data.set(k, v);
    if (!this.suppressNotify) {
      this.emit('set', k, v);
    }
  }

  removeItem(key: string): void {
    const k = String(key);
    if (!this.data.delete(k)) return;
    if (!this.suppressNotify) {
      this.emit('remove', k);
    }
  }

  key(index: number): string | null {
    if (!Number.isInteger(index) || index < 0 || index >= this.data.size) return null;
    let i = 0;
    for (const k of this.data.keys()) {
      if (i === index) return k;
      i += 1;
    }
    return null;
  }

  keys(): string[] {
    return Array.from(this.data.keys());
  }

  entries(): Array<[string, string]> {
    return Array.from(this.data.entries());
  }

  snapshot(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [k, v] of this.data.entries()) {
      out[k] = v;
    }
    return out;
  }

  clear(): void {
    if (this.data.size === 0) return;
    this.data.clear();
    if (!this.suppressNotify) {
      this.emit('clear');
    }
  }

  /**
   * Silent bulk operations used strictly during DB hydration or logout wipe
   * so restored DB values are never echoed back as dirty writes.
   */
  runSilent(fn: () => void): void {
    const prev = this.suppressNotify;
    this.suppressNotify = true;
    try {
      fn();
    } finally {
      this.suppressNotify = prev;
    }
  }

  hydrate(entries: Record<string, string>, options?: { replace?: boolean }): number {
    let count = 0;
    this.runSilent(() => {
      if (options?.replace) {
        this.data.clear();
      }
      for (const [k, v] of Object.entries(entries)) {
        if (typeof v === 'string') {
          this.data.set(k, v);
          count += 1;
        }
      }
    });
    return count;
  }

  clearSilent(): void {
    this.runSilent(() => {
      this.data.clear();
    });
  }

  subscribe(listener: StoreChangeListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(action: ChangeAction, key?: string, value?: string): void {
    for (const listener of this.listeners) {
      try {
        listener(action, key, value);
      } catch {
        // isolate subscriber errors
      }
    }
  }
}

export const appMemoryStore = new MemoryKeyValueStore();
export const sessionMemoryStore = new MemoryKeyValueStore();

let currentSyncStatus: DbSyncStatus = {
  phase: 'idle',
  pendingCount: 0,
  lastSavedAtMs: null,
  lastError: null,
  dbEngine: null,
  serverVersion: 0,
  decryptBlocked: false,
};

const syncStatusListeners = new Set<SyncStatusListener>();

export function getDbSyncStatus(): DbSyncStatus {
  return currentSyncStatus;
}

export function setDbSyncStatus(patch: Partial<DbSyncStatus>): void {
  currentSyncStatus = { ...currentSyncStatus, ...patch };
  for (const listener of syncStatusListeners) {
    try {
      listener(currentSyncStatus);
    } catch {
      // ignore subscriber error
    }
  }
}

export function subscribeDbSyncStatus(listener: SyncStatusListener): () => void {
  syncStatusListeners.add(listener);
  listener(currentSyncStatus);
  return () => {
    syncStatusListeners.delete(listener);
  };
}
