import { appMemoryStore } from './appMemoryStore';
import { SocialLinkItem, DEFAULT_SOCIAL_LINKS } from '../types/social';

const STORAGE_KEY_SOCIAL = 'masterfx_social_links';

type SocialListener = (links: SocialLinkItem[]) => void;

class SocialLinksService {
  private links: SocialLinkItem[] = [];
  private listeners: Set<SocialListener> = new Set();
  private isLoadedFromApi = false;

  constructor() {
    this.links = this.loadFromStorage();
    if (typeof window !== 'undefined') {
      setTimeout(() => {
        this.fetchSocialLinks().catch(() => {});
      }, 50);

      // Periodic refresh
      setInterval(() => {
        this.fetchSocialLinks().catch(() => {});
      }, 30000);

      window.addEventListener('focus', () => {
        this.fetchSocialLinks().catch(() => {});
      });
      window.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          this.fetchSocialLinks().catch(() => {});
        }
      });
    }
  }

  private loadFromStorage(): SocialLinkItem[] {
    if (typeof window === 'undefined') return DEFAULT_SOCIAL_LINKS;
    try {
      const raw = appMemoryStore.getItem(STORAGE_KEY_SOCIAL);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch (e) {
      console.warn('[SocialLinksService] Error parsing local storage:', e);
    }
    return DEFAULT_SOCIAL_LINKS;
  }

  private saveToStorage(links: SocialLinkItem[]) {
    if (typeof window === 'undefined') return;
    try {
      appMemoryStore.setItem(STORAGE_KEY_SOCIAL, JSON.stringify(links));
    } catch {
      // ignore storage quota errors
    }
  }

  private notify() {
    this.saveToStorage(this.links);
    for (const listener of this.listeners) {
      try {
        listener([...this.links]);
      } catch (err) {
        console.error('[SocialLinksService] Listener error:', err);
      }
    }
  }

  public getLinks(): SocialLinkItem[] {
    return [...this.links];
  }

  public getActiveLinks(): SocialLinkItem[] {
    return this.links.filter((l) => Boolean(l.isEnabled));
  }

  public subscribe(listener: SocialListener): () => void {
    this.listeners.add(listener);
    listener([...this.links]);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private async fetchSocialWithRetry(url: string, init: RequestInit = {}): Promise<Response> {
    const delays = [160, 380];
    let lastErr: unknown = null;
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      try {
        const res = await fetch(url, init);
        if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < delays.length) {
          await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
          continue;
        }
        return res;
      } catch (err) {
        lastErr = err;
        if (attempt < delays.length) {
          await new Promise((resolve) => setTimeout(resolve, delays[attempt]));
          continue;
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('Permintaan belum dapat diproses.');
  }

  public async fetchSocialLinks(): Promise<SocialLinkItem[]> {
    try {
      const res = await this.fetchSocialWithRetry('/api/social-links', {
        method: 'GET',
        cache: 'no-store',
      });
      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (data?.status === 'success' && Array.isArray(data.data)) {
          this.links = data.data;
          this.isLoadedFromApi = true;
          this.notify();
          return this.links;
        }
      }
    } catch {
      // keep cached social links silently on transient blips
    }
    return this.links;
  }

  public async toggleSocialLink(id: string, isEnabled?: boolean): Promise<SocialLinkItem> {
    const item = this.links.find((l) => l.id === id);
    if (!item) {
      throw new Error('Media sosial tidak ditemukan');
    }

    const nextState = isEnabled !== undefined ? isEnabled : !item.isEnabled;

    // Optimistic update
    this.links = this.links.map((l) => (l.id === id ? { ...l, isEnabled: nextState, updatedAt: new Date().toISOString() } : l));
    this.notify();

    try {
      const res = await this.fetchSocialWithRetry(`/api/social-links/${id}/toggle`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ isEnabled: nextState }),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Gagal mengubah status di server');
      }

      const json = await res.json();
      if (json.status === 'success' && json.data) {
        this.links = this.links.map((l) => (l.id === id ? json.data : l));
        this.notify();
        return json.data;
      }
    } catch (err: any) {
      // Revert if failed
      this.links = this.links.map((l) => (l.id === id ? { ...l, isEnabled: item.isEnabled } : l));
      this.notify();
      throw err;
    }

    return item;
  }

  public async updateSocialLink(id: string, updates: Partial<SocialLinkItem>): Promise<SocialLinkItem> {
    const item = this.links.find((l) => l.id === id);
    if (!item) {
      throw new Error('Media sosial tidak ditemukan');
    }

    const updatedItem: SocialLinkItem = {
      ...item,
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    // Optimistic update
    this.links = this.links.map((l) => (l.id === id ? updatedItem : l));
    this.notify();

    try {
      const res = await this.fetchSocialWithRetry(`/api/social-links/${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(updates),
      });

      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || 'Gagal memperbarui link di server');
      }

      const json = await res.json();
      if (json.status === 'success' && json.data) {
        this.links = this.links.map((l) => (l.id === id ? json.data : l));
        this.notify();
        return json.data;
      }
    } catch (err: any) {
      // Revert if failed
      this.links = this.links.map((l) => (l.id === id ? item : l));
      this.notify();
      throw err;
    }

    return updatedItem;
  }

  public async createSocialLink(item: Omit<SocialLinkItem, 'id'>): Promise<SocialLinkItem> {
    const res = await fetch('/api/social-links', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(item),
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || 'Gagal membuat media sosial baru');
    }

    const json = await res.json();
    if (json.status === 'success' && json.data) {
      this.links.push(json.data);
      this.notify();
      return json.data;
    }
    throw new Error('Respon tidak valid');
  }

  public async deleteSocialLink(id: string): Promise<void> {
    const res = await this.fetchSocialWithRetry(`/api/social-links/${id}`, {
      method: 'DELETE',
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || 'Gagal menghapus media sosial');
    }

    this.links = this.links.filter((l) => l.id !== id);
    this.notify();
  }

  public async resetToDefaults(): Promise<SocialLinkItem[]> {
    const res = await this.fetchSocialWithRetry('/api/social-links/reset', {
      method: 'POST',
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      throw new Error(errJson.error || 'Gagal mengembalikan ke default');
    }

    const json = await res.json();
    if (json.status === 'success' && Array.isArray(json.data)) {
      this.links = json.data;
      this.notify();
      return this.links;
    }

    this.links = DEFAULT_SOCIAL_LINKS;
    this.notify();
    return this.links;
  }
}

export const socialLinksService = new SocialLinksService();
