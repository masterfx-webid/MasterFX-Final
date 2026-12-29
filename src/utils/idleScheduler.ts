/**
 * Cooperative Non-Blocking Idle Task Scheduler
 * Runs heavy data processing, candle generation, and indicator precalculations
 * in browser idle slices without degrading frame rate (60fps/120fps fluid UI).
 */

export enum TaskPriority {
  HIGH = 0,    // Active symbol & active timeframe calculations
  NORMAL = 1,  // Secondary timeframes & active indicator calculations
  LOW = 2,     // Background pairs, news, macro radar, auxiliary caches
}

export interface ScheduledTask {
  id: string;
  priority: TaskPriority;
  execute: () => void | Promise<void>;
  name?: string;
}

class IdleTaskScheduler {
  private queue: ScheduledTask[] = [];
  private isProcessing = false;
  private isInteracting = false;
  private interactionTimeout: any = null;
  private idleCallbackId: number | null = null;
  private readonly MAX_FRAME_SLICE_MS = 6; // Max ms budget per frame slice

  private idleWaiters: Set<() => void> = new Set();

  constructor() {
    this.setupInteractionListeners();
  }

  /**
   * Listen to user touch/pointer/scroll interactions to pause heavy background work
   * during chart dragging, pinch-zooming, button taps, or momentum scrolling.
   */
  private setupInteractionListeners() {
    if (typeof window === 'undefined') return;

    const onUserInteraction = () => {
      this.isInteracting = true;
      if (this.interactionTimeout) clearTimeout(this.interactionTimeout);
      this.interactionTimeout = setTimeout(() => {
        this.isInteracting = false;
        this.scheduleNextTick();
        if (this.idleWaiters.size > 0) {
          const waiters = Array.from(this.idleWaiters);
          this.idleWaiters.clear();
          for (const fn of waiters) {
            try {
              fn();
            } catch {
              // ignore waiter error
            }
          }
        }
      }, 220);
    };

    window.addEventListener('pointerdown', onUserInteraction, { passive: true });
    window.addEventListener('touchstart', onUserInteraction, { passive: true });
    window.addEventListener('touchmove', onUserInteraction, { passive: true });
    window.addEventListener('wheel', onUserInteraction, { passive: true });
    window.addEventListener('scroll', onUserInteraction, { passive: true, capture: true });
  }

  /**
   * Register a one-shot callback invoked as soon as active scroll/touch interaction settles.
   */
  public onceIdle(cb: () => void): () => void {
    if (!this.isInteracting) {
      cb();
      return () => {};
    }
    this.idleWaiters.add(cb);
    return () => {
      this.idleWaiters.delete(cb);
    };
  }

  /**
   * Enqueue a task to be processed cooperatively during browser idle time.
   */
  public enqueue(
    id: string,
    priority: TaskPriority,
    execute: () => void | Promise<void>,
    name?: string
  ) {
    // Deduplicate existing pending task with the same ID
    const existingIdx = this.queue.findIndex((t) => t.id === id);
    if (existingIdx !== -1) {
      this.queue[existingIdx] = { id, priority, execute, name };
    } else {
      this.queue.push({ id, priority, execute, name });
    }

    this.queue.sort((a, b) => a.priority - b.priority);
    this.scheduleNextTick();
  }

  /**
   * Remove a scheduled task by ID.
   */
  public cancel(id: string) {
    this.queue = this.queue.filter((t) => t.id !== id);
  }

  /**
   * Cancel all tasks with a matching prefix.
   */
  public cancelPrefix(prefix: string) {
    this.queue = this.queue.filter((t) => !t.id.startsWith(prefix));
  }

  /**
   * Reprioritize tasks matching a condition or symbol ID to HIGH priority.
   */
  public prioritize(matcher: (task: ScheduledTask) => boolean) {
    for (const task of this.queue) {
      if (matcher(task)) {
        task.priority = TaskPriority.HIGH;
      }
    }
    this.queue.sort((a, b) => a.priority - b.priority);
    this.scheduleNextTick();
  }

  private scheduleNextTick() {
    if (this.isProcessing || this.queue.length === 0 || this.isInteracting) {
      return;
    }

    if (this.idleCallbackId !== null) {
      return;
    }

    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      this.idleCallbackId = (window as any).requestIdleCallback(
        (deadline: { didTimeout: boolean; timeRemaining: () => number }) => {
          this.idleCallbackId = null;
          this.runWorkSlice(deadline);
        },
        { timeout: 800 }
      );
    } else {
      this.idleCallbackId = (setTimeout as any)(() => {
        this.idleCallbackId = null;
        const start = performance.now();
        this.runWorkSlice({
          didTimeout: false,
          timeRemaining: () => Math.max(0, this.MAX_FRAME_SLICE_MS - (performance.now() - start)),
        });
      }, 8);
    }
  }

  public getIsInteracting(): boolean {
    return this.isInteracting;
  }

  private async runWorkSlice(deadline: { didTimeout: boolean; timeRemaining: () => number }) {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      const startTime = performance.now();

      while (this.queue.length > 0) {
        // Pause if user is interacting with UI
        if (this.isInteracting) {
          break;
        }

        // Check if slice frame budget is exhausted
        const elapsed = performance.now() - startTime;
        if (elapsed > this.MAX_FRAME_SLICE_MS || (!deadline.didTimeout && deadline.timeRemaining() < 1.5)) {
          break;
        }

        const task = this.queue.shift();
        if (task) {
          try {
            const result = task.execute();
            if (result instanceof Promise) {
              await result;
            }
          } catch {
            // Task failure silently handled to keep queue progressing
          }
        }
      }
    } finally {
      this.isProcessing = false;
      if (this.queue.length > 0) {
        this.scheduleNextTick();
      }
    }
  }
}

export const idleScheduler = new IdleTaskScheduler();

/**
 * Yield execution to the browser main thread / compositor.
 * Prevents thread blocking during long synchronous operations.
 */
export function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      (window as any).requestIdleCallback(() => resolve(), { timeout: 50 });
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/**
 * Waits until active pointer/wheel/touch interactions settle, then yields a frame/idle slice.
 */
export async function waitUntilIdle(maxWaitCycles = 12): Promise<void> {
  if (typeof window === 'undefined') return;
  let cycles = 0;
  while (idleScheduler.getIsInteracting() && cycles < maxWaitCycles) {
    cycles++;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await yieldToMainThread();
}

