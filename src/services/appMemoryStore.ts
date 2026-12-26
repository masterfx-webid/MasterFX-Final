/**
 * Centralized RAM-only key-value store for MasterFX.
 * Replaces all browser localStorage/sessionStorage persistence.
 *
 * Permanent user data lives strictly in MySQL MantaHost via /api/user/state
 * and domain backend APIs. This store provides fast synchronous access
 * in application RAM while userStateSync debounces writes to the backend.
 */

export type MemoryStoreEvent =
  | { type: 'set'; key: string; value: string; previous: string | null }
  | { type: 'remove'; key: string; previous: string | null }
  | { type: 'clear'; keys: string[] };

export type MemoryStoreListener = (event: MemoryStoreEvent) => void;

export interface MemoryStorage {
  readonly length: number;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
  key(index: number): string | null;
  keys(): string[];
  entries(): Array<[string, string]>;
  setItemSilent(key: string, value: string): void;
  removeItemSilent(key: string): void;
  clearSilent(): void;
  subscribe(listener: MemoryStoreListener): () => void;
}

function createMemoryStorage(): MemoryStorage {
  const data = new Map<string, string>();
  const listeners = new Set<MemoryStoreListener>();

  const emit = (event: MemoryStoreEvent) => {
    for (const listener of listeners) {
      try {
        listener(event);
      } catch {
        // Isolate listener failures
      }
    }
  };

  return {
    get length(): number {
      return data.size;
    },
    getItem(key: string): string | null {
      const k = String(key);
      return data.has(k) ? data.get(k)! : null;
    },
    setItem(key: string, value: string): void {
      const k = String(key);
      const v = String(value);
      const previous = data.has(k) ? data.get(k)! : null;
      data.set(k, v);
      if (previous !== v) {
        emit({ type: 'set', key: k, value: v, previous });
      }
    },
    removeItem(key: string): void {
      const k = String(key);
      if (!data.has(k)) return;
      const previous = data.get(k)!;
      data.delete(k);
      emit({ type: 'remove', key: k, previous });
    },
    clear(): void {
      if (data.size === 0) return;
      const removed = Array.from(data.keys());
      data.clear();
      emit({ type: 'clear', keys: removed });
    },
    key(index: number): string | null {
      if (index < 0 || index >= data.size) return null;
      let i = 0;
      for (const k of data.keys()) {
        if (i === index) return k;
        i += 1;
      }
      return null;
    },
    keys(): string[] {
      return Array.from(data.keys());
    },
    entries(): Array<[string, string]> {
      return Array.from(data.entries());
    },
    setItemSilent(key: string, value: string): void {
      data.set(String(key), String(value));
    },
    removeItemSilent(key: string): void {
      data.delete(String(key));
    },
    clearSilent(): void {
      data.clear();
    },
    subscribe(listener: MemoryStoreListener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

/**
 * Primary app state RAM cache synchronized to MySQL MantaHost via userStateSync.
 */
export const appMemoryStore: MemoryStorage = createMemoryStorage();

/**
 * Transient session-scoped RAM store (never persists across page reloads).
 */
export const sessionMemoryStore: MemoryStorage = createMemoryStorage();
