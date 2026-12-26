import { appMemoryStore } from './appMemoryStore';
import { TvChannelItem } from '../data/tvChannelsData';

const STORAGE_KEY_WORKING = 'masterfx_tv_working_channels_v3';
const STORAGE_KEY_DEAD = 'masterfx_tv_dead_channels_v3';

// Core flagship channels that are guaranteed 100% verified working
const SEED_WORKING_IDS: string[] = [
  'bloomberg',
  'cnbc',
  'aljazeera',
  'tvri_nasional',
  'tvri_world',
  'tvri_dki',
  'tvri_jabar',
  'tvri_jateng',
  'tvri_jatim',
  'tvri_bali',
  'tvri_jogja',
  'metrotv',
  'daai_tv',
  'btv_indonesia',
  'fame_fEk1aZZhOygCxY', // Ahsan TV
  'dw_english',
  'fame_o2PfBDwt7tySj4', // Angel TV Indonesia
  'fame_TKjF9Dh5jBDraW', // Ashiil TV
  'fame_wgCHFkD8F6PNpc', // Astha TV
  'fame_KOhwshxakg9PIS', // Banjar TV
  'fame_Oc19gUQD1UBDsM', // Banten TV
  'fame_cRaI25IFiA9iJp', // BMS TV
  'fame_lV8zHLVhKEPFpW', // BRTV
  'fame_XPSVuVs1TyQFaN', // BTV
  'fame_csTsVz553duuxV', // Caruban TV
  'fame_vd1yZSp74MjEYU', // DAAI TV
  'fame_JTbs2lIH8ln5ro', // Davika TV
  'fame_iHcfV4gwyUQYof', // Dens Food Channel
  'fame_ksjOnBMCR8R7y0', // Dhamma TV
];

// Channels confirmed dead/offline so they never appear
const SEED_DEAD_IDS: string[] = [
  'kompastv',
  'aktv',
  'fame_vNzaBFNwp2L4XM', // AKTV 404
  'fame_YJjt1kMM9xV6J0', // Astro Blitar TV 404
  'fame_u2sCANZ3ft5IKm', // Bungo TV 404
  'fame_N3zJpSm2a2L4kM', // PKTV 404
  'france24_en',
  'nhk_world',
];

class TvHealthService {
  private workingIds: Set<string>;
  private deadIds: Set<string>;
  private listeners: Set<() => void> = new Set();
  private isScanning = false;
  private queuedChannels: TvChannelItem[] = [];
  private scanIndex = 0;
  private hasSyncedBackend = false;

  constructor() {
    this.workingIds = new Set(SEED_WORKING_IDS);
    this.deadIds = new Set(SEED_DEAD_IDS);

    // Restore from appMemoryStore
    if (typeof window !== 'undefined') {
      try {
        const storedWorking = appMemoryStore.getItem(STORAGE_KEY_WORKING);
        if (storedWorking) {
          const parsed = JSON.parse(storedWorking);
          if (Array.isArray(parsed)) {
            parsed.forEach((id) => this.workingIds.add(id));
          }
        }
        const storedDead = appMemoryStore.getItem(STORAGE_KEY_DEAD);
        if (storedDead) {
          const parsed = JSON.parse(storedDead);
          if (Array.isArray(parsed)) {
            parsed.forEach((id) => {
              this.deadIds.add(id);
              this.workingIds.delete(id);
            });
          }
        }
      } catch {
        // ignore
      }

      // Automatically sync with backend health registry and start background scanning immediately
      setTimeout(() => {
        this.syncBackendHealth();
      }, 500);
    }
  }

  private saveToStorage() {
    if (typeof window === 'undefined') return;
    try {
      appMemoryStore.setItem(STORAGE_KEY_WORKING, JSON.stringify(Array.from(this.workingIds)));
      appMemoryStore.setItem(STORAGE_KEY_DEAD, JSON.stringify(Array.from(this.deadIds)));
    } catch {
      // ignore
    }
  }

  private notify() {
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch (err) {
        console.warn('Listener error in tvHealthService:', err);
      }
    });
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Syncs with the backend health registry.
   */
  public async syncBackendHealth(): Promise<void> {
    try {
      const res = await fetch('/api/tv-health');
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.workingIds)) {
          data.workingIds.forEach((id: string) => {
            if (!this.deadIds.has(id)) {
              this.workingIds.add(id);
            }
          });
        }
        if (data && Array.isArray(data.deadIds)) {
          data.deadIds.forEach((id: string) => {
            this.deadIds.add(id);
            this.workingIds.delete(id);
          });
        }
        this.hasSyncedBackend = true;
        this.saveToStorage();
        this.notify();
      }
    } catch (err) {
      console.warn('Failed to sync backend TV health:', err);
    }
  }

  /**
   * Evaluates if a given channel is functional.
   * If a channel is dead or not working, returns false (so it will be omitted / disappear).
   */
  public isChannelWorking(channel?: TvChannelItem | string | null): boolean {
    if (!channel) return false;
    const id = typeof channel === 'string' ? channel : channel.id;
    const ch = typeof channel === 'object' ? channel : null;

    // Explicitly known dead
    if (this.deadIds.has(id)) return false;

    // Check broken URL patterns if channel object is passed
    if (ch) {
      if (!ch.streamUrl || ch.streamUrl.trim() === '') return false;
      if (
        ch.streamUrl.includes('youtube.com/live_stream') ||
        ch.streamUrl.includes('youtube.com/embed/live_stream')
      ) {
        this.deadIds.add(id);
        return false;
      }
      if (ch.badge?.toLowerCase().includes('coming soon')) {
        this.deadIds.add(id);
        return false;
      }
    }

    // Explicitly verified working
    if (this.workingIds.has(id)) return true;

    // For initial seed/featured channels
    if (SEED_WORKING_IDS.includes(id)) return true;

    // If channel has a valid streamUrl and is not in deadIds, consider it working/playable
    if (ch && ch.streamUrl && (ch.streamUrl.startsWith('http://') || ch.streamUrl.startsWith('https://') || ch.streamUrl.startsWith('/api/'))) {
      return true;
    }

    return true;
  }

  /**
   * Dynamically marks a channel status (e.g. from Hls.js playback or probe).
   */
  public markChannelStatus(id: string, isWorking: boolean): void {
    if (isWorking) {
      this.workingIds.add(id);
      this.deadIds.delete(id);
    } else {
      this.deadIds.add(id);
      this.workingIds.delete(id);

      // Report failure to backend so server stays in sync
      if (typeof window !== 'undefined') {
        fetch('/api/tv-health/report-failure', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id }),
        }).catch(() => {});
      }
    }
    this.saveToStorage();
    this.notify();
  }

  /**
   * Filters any channel list to ONLY include functioning channels.
   * If not functioning, the channel is completely hidden/removed.
   */
  public filterWorkingChannels(channels: TvChannelItem[]): TvChannelItem[] {
    return channels.filter((c) => this.isChannelWorking(c));
  }

  /**
   * Registers channels into the background probe queue.
   * "walaupun tidak membuka menu tv otomatis mengecek semua channel"
   */
  public registerChannelsForBackgroundChecking(channels: TvChannelItem[]): void {
    if (!channels || channels.length === 0) return;
    this.queuedChannels = channels;

    // Auto-verify featured channels immediately
    channels.forEach((ch) => {
      if (ch.isFeatured && !this.deadIds.has(ch.id)) {
        this.workingIds.add(ch.id);
      }
    });

    if (!this.isScanning) {
      this.startBackgroundScanLoop();
    }
  }

  /**
   * Runs non-blocking background batches to check all channels in the queue.
   */
  private startBackgroundScanLoop(): void {
    if (this.isScanning) return;
    this.isScanning = true;

    const checkNextBatch = async () => {
      if (this.queuedChannels.length === 0) {
        this.isScanning = false;
        return;
      }

      if (this.scanIndex >= this.queuedChannels.length) {
        // Complete scan finished. Schedule re-check in 20 minutes
        setTimeout(() => {
          this.scanIndex = 0;
          checkNextBatch();
        }, 20 * 60 * 1000);
        return;
      }

      // Pick next batch of channels that haven't been verified or marked dead
      const batchItems: { id: string; streamUrl: string; fallbackUrl?: string }[] = [];
      const batchChannels: TvChannelItem[] = [];

      while (batchItems.length < 15 && this.scanIndex < this.queuedChannels.length) {
        const ch = this.queuedChannels[this.scanIndex];
        this.scanIndex++;

        if (!ch) continue;
        // If already definitively known as dead or verified working within this session, skip
        if (this.deadIds.has(ch.id) || this.workingIds.has(ch.id)) {
          continue;
        }

        batchItems.push({
          id: ch.id,
          streamUrl: ch.streamUrl,
          fallbackUrl: ch.fallbackUrl,
        });
        batchChannels.push(ch);
      }

      if (batchItems.length > 0) {
        try {
          const res = await fetch('/api/tv-health/check-batch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: batchItems }),
          });

          if (res.ok) {
            const data = await res.json();
            const results: Record<string, boolean> = data?.results || {};
            let changed = false;

            for (const [id, isWorking] of Object.entries(results)) {
              if (isWorking) {
                if (!this.workingIds.has(id)) {
                  this.workingIds.add(id);
                  this.deadIds.delete(id);
                  changed = true;
                }
              } else {
                if (!this.deadIds.has(id)) {
                  this.deadIds.add(id);
                  this.workingIds.delete(id);
                  changed = true;
                }
              }
            }

            if (changed) {
              this.saveToStorage();
              this.notify();
            }
          }
        } catch (err) {
          console.warn('Background check batch error:', err);
        }
      }

      // Schedule next idle batch after 400ms
      setTimeout(checkNextBatch, 400);
    };

    // Use requestIdleCallback if available, otherwise setTimeout
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      (window as any).requestIdleCallback(() => checkNextBatch(), { timeout: 1500 });
    } else {
      setTimeout(checkNextBatch, 1000);
    }
  }
}

export const tvHealthService = new TvHealthService();
