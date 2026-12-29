import { NewsArticleSummary, NewsArticleDetail } from '../types';
import {
  fetchNewsHeadlines,
  fetchArticleDetail,
  getInitialNews,
  isTodayArticle,
  NewsRegion,
} from './newsService';
import { idleScheduler } from '../utils/idleScheduler';

import { resolveCanonicalSymbolCode } from '../constants/symbols';

interface PreloadQueueItem {
  id?: string;
  storyPath: string;
  symbol: string;
  priority: number;
}

class NewsPreloaderService {
  private isPreloading: boolean = false;
  private preloadedHeadlines: Map<string, NewsArticleSummary[]> = new Map();
  private preloadedDetails: Map<string, NewsArticleDetail> = new Map();
  private queue: PreloadQueueItem[] = [];
  private inFlightPaths: Set<string> = new Set();
  private completedPaths: Set<string> = new Set();
  private listeners: Set<() => void> = new Set();
  private updateListeners: Set<(symbol?: string) => void> = new Set();
  private isIdleLoopRunning: boolean = false;
  private currentActiveSymbol: string = 'XAUUSD';
  private autoUpdateTimer: any = null;
  private inFlightHeadlineCounts: Map<string, number> = new Map();
  private loadedHeadlineSymbols: Set<string> = new Set();
  private isPaused: boolean = false;
  private currentRegion: NewsRegion = 'all';

  private makeKey(symbol: string, region: NewsRegion = 'all'): string {
    return `${symbol}::${region}`;
  }

  constructor() {
    // Seed instant initial pre-cached headlines for active saved symbol if available
    try {
      let initSym = 'XAUUSD';
      if (typeof localStorage !== 'undefined') {
        const savedSymId = localStorage.getItem('masterfx_symbol_id') || localStorage.getItem('master_scalping_symbol_id');
        if (savedSymId) {
          initSym = resolveCanonicalSymbolCode(savedSymId) || savedSymId.replace(/^bq_(?:broker_)?/i, '');
        }
      }
      if (typeof localStorage !== 'undefined') {
        const savedRegion = localStorage.getItem('market_news_region_pref');
        if (savedRegion === 'id' || savedRegion === 'us' || savedRegion === 'all') {
          this.currentRegion = savedRegion;
        }
      }
      this.currentActiveSymbol = initSym;
      const initial = getInitialNews(initSym);
      if (initial && initial.length > 0 && this.currentRegion !== 'us') {
        this.preloadedHeadlines.set(this.makeKey(initSym, this.currentRegion), initial);
      }
    } catch {
      // ignore
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('masterfx-day-changed', () => {
        this.preloadedHeadlines.clear();
        this.preloadedDetails.clear();
        this.completedPaths.clear();
        this.queue = [];
        this.preloadCategory(this.currentActiveSymbol || 'XAUUSD', 20);
      });
    }
  }

  /**
   * Starts non-blocking preloading of news headlines and all article details
   * upon application startup. Runs during browser idle time so main thread
   * and chart 60fps rendering remain completely unaffected.
   */
  public setPaused(paused: boolean) {
    this.isPaused = paused;
    if (!paused && this.queue.length > 0 && !this.isIdleLoopRunning) {
      this.startQueueConsumer();
    }
  }

  public startPreload(symbol: string = 'XAUUSD') {
    this.currentActiveSymbol = symbol;
    this.isPaused = false;

    if (this.isPreloading) {
      this.preloadCategory(symbol, 15);
      return;
    }

    this.isPreloading = true;

    // Preload headlines for current symbol only (avoid 4 extra categories on startup)
    this.scheduleIdle(() => {
      if (this.isPaused) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (idleScheduler.getIsInteracting()) return;
      this.preloadCategory(symbol, 15);
    });

    // Relax background refresh to 3 minutes so it never competes with chart/UI
    if (this.autoUpdateTimer) {
      clearInterval(this.autoUpdateTimer);
    }
    this.autoUpdateTimer = setInterval(() => {
      if (this.isPaused) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (idleScheduler.getIsInteracting()) return;
      this.preloadCategory(this.currentActiveSymbol || 'XAUUSD', 12);
    }, 180_000);
  }

  private async preloadCategory(sym: string, priority: number, region?: NewsRegion) {
    const targetRegion: NewsRegion = region || this.currentRegion || 'all';
    const key = this.makeKey(sym, targetRegion);
    this.inFlightHeadlineCounts.set(key, (this.inFlightHeadlineCounts.get(key) || 0) + 1);
    this.notifyListeners(sym);
    try {
      const headlines = await fetchNewsHeadlines(sym, '', 30, targetRegion);
      if (headlines && headlines.length > 0) {
        this.preloadedHeadlines.set(key, headlines);
        // Full article details are fetched on demand when a user opens an article
        // instead of downloading all 50 articles in the background.
      }
      this.loadedHeadlineSymbols.add(key);
    } catch (err) {
      console.warn('[NewsPreloader] Failed category fetch:', sym, err);
    } finally {
      const nextCount = Math.max(0, (this.inFlightHeadlineCounts.get(key) || 1) - 1);
      if (nextCount === 0) {
        this.inFlightHeadlineCounts.delete(key);
      } else {
        this.inFlightHeadlineCounts.set(key, nextCount);
      }
      this.notifyListeners(sym);
    }
  }

  /**
   * Non-blocking queue consumer using requestIdleCallback / micro-delays
   * Processes one article at a time with pauses between requests.
   */
  private startQueueConsumer() {
    if (this.isIdleLoopRunning) return;
    this.isIdleLoopRunning = true;

    const processNext = () => {
      if (this.queue.length === 0 || this.isPaused) {
        this.isIdleLoopRunning = false;
        return;
      }

      if (
        (typeof document !== 'undefined' && document.visibilityState === 'hidden') ||
        idleScheduler.getIsInteracting()
      ) {
        setTimeout(() => this.scheduleIdle(processNext), 500);
        return;
      }

      const task = this.queue.shift();
      if (!task || this.completedPaths.has(task.storyPath) || this.inFlightPaths.has(task.storyPath)) {
        this.scheduleIdle(processNext);
        return;
      }

      this.inFlightPaths.add(task.storyPath);

      fetchArticleDetail(task.storyPath, task.symbol, task.id)
        .then((detail) => {
          if (detail && detail.paragraphs && detail.paragraphs.length > 0) {
            this.preloadedDetails.set(task.storyPath, detail);
            this.completedPaths.add(task.storyPath);
            this.notifyListeners(task.symbol);
          }
        })
        .catch(() => {
          // ignore silent network errors
        })
        .finally(() => {
          this.inFlightPaths.delete(task.storyPath);
          // Pace article downloads cooperatively so chart/UI rendering stays featherweight
          setTimeout(() => {
            this.scheduleIdle(processNext);
          }, 250);
        });
    };

    this.scheduleIdle(processNext);
  }

  private scheduleIdle(callback: () => void) {
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      (window as any).requestIdleCallback(callback, { timeout: 200 });
    } else {
      setTimeout(callback, 20);
    }
  }

  public getCachedArticle(storyPath: string): NewsArticleDetail | null {
    if (!storyPath) return null;
    return this.preloadedDetails.get(storyPath) || null;
  }

  public getPreloadedArticleDetail(storyPath: string): NewsArticleDetail | null {
    return this.getCachedArticle(storyPath);
  }

  public getHeadlines(symbol: string = 'XAUUSD', region?: NewsRegion): NewsArticleSummary[] {
    const targetRegion: NewsRegion = region || this.currentRegion || 'all';
    const key = this.makeKey(symbol, targetRegion);
    const list = this.preloadedHeadlines.get(key) || (targetRegion === 'id' ? getInitialNews(symbol) : []);
    return list ? list.filter((item) => isTodayArticle(item.published)) : [];
  }

  public getPreloadedHeadlines(symbol: string = 'XAUUSD', region?: NewsRegion): NewsArticleSummary[] | null {
    const list = this.getHeadlines(symbol, region);
    return list.length > 0 ? list : null;
  }

  public isLoadingHeadlines(symbol: string = 'XAUUSD', region?: NewsRegion): boolean {
    const targetRegion: NewsRegion = region || this.currentRegion || 'all';
    return (this.inFlightHeadlineCounts.get(this.makeKey(symbol, targetRegion)) || 0) > 0;
  }

  public hasLoadedHeadlines(symbol: string = 'XAUUSD', region?: NewsRegion): boolean {
    const targetRegion: NewsRegion = region || this.currentRegion || 'all';
    return this.loadedHeadlineSymbols.has(this.makeKey(symbol, targetRegion));
  }

  public async preloadHeadlines(symbol: string = 'XAUUSD', region?: NewsRegion): Promise<NewsArticleSummary[]> {
    const targetRegion: NewsRegion = region || this.currentRegion || 'all';
    this.currentRegion = targetRegion;
    const key = this.makeKey(symbol, targetRegion);
    this.inFlightHeadlineCounts.set(key, (this.inFlightHeadlineCounts.get(key) || 0) + 1);
    this.notifyListeners(symbol);
    try {
      const headlines = await fetchNewsHeadlines(symbol, '', 30, targetRegion);
      if (headlines && headlines.length > 0) {
        this.preloadedHeadlines.set(key, headlines);
        this.loadedHeadlineSymbols.add(key);
        return headlines;
      }
      this.loadedHeadlineSymbols.add(key);
    } catch {
      // return existing
    } finally {
      const nextCount = Math.max(0, (this.inFlightHeadlineCounts.get(key) || 1) - 1);
      if (nextCount === 0) {
        this.inFlightHeadlineCounts.delete(key);
      } else {
        this.inFlightHeadlineCounts.set(key, nextCount);
      }
      this.notifyListeners(symbol);
    }
    return this.getHeadlines(symbol, targetRegion);
  }

  public onNewsUpdate(callback: (symbol: string, articles: NewsArticleSummary[]) => void): () => void {
    const fn = (symUpdated?: string) => {
      if (symUpdated) {
        callback(symUpdated, this.getHeadlines(symUpdated, this.currentRegion));
      }
    };
    this.updateListeners.add(fn);
    return () => {
      this.updateListeners.delete(fn);
    };
  }

  public hasArticle(storyPath: string): boolean {
    return this.preloadedDetails.has(storyPath);
  }

  public setArticleDetail(storyPath: string, detail: NewsArticleDetail) {
    if (!storyPath || !detail) return;
    this.preloadedDetails.set(storyPath, detail);
    this.completedPaths.add(storyPath);
    this.notifyListeners();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(sym?: string) {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // ignore
      }
    }
    for (const updateListener of this.updateListeners) {
      try {
        updateListener(sym);
      } catch {
        // ignore
      }
    }
  }
}

export const newsPreloader = new NewsPreloaderService();
