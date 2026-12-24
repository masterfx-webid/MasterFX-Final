/**
 * MasterFX Anime Humanoid Robot Voice Service
 * Synthesizes crisp, clear, professional Indonesian robot speech via the
 * verified Prexzy Indonesian TTS proxy (/api/tts -> prexzyapis.com/tts/tts-id)
 * with subtle Web Audio robot timbre & real-time audio-level lip-sync feedback.
 */

type SpeakingListener = (isSpeaking: boolean) => void;

interface QueuedUtterance {
  text: string;
  dedupKey?: string;
}

const MAX_CACHE_CLIPS = 24;
const DEDUP_TTL_MS = 18_000;
const FETCH_TIMEOUT_MS = 9000;

const SYMBOL_SPEECH_MAP: Record<string, string> = {
  XAUUSD: 'Gold XAUUSD',
  XAGUSD: 'Silver XAGUSD',
  EURUSD: 'Euro USD',
  GBPUSD: 'Poundsterling USD',
  USDJPY: 'USD Yen',
  AUDUSD: 'Aussie USD',
  USDCAD: 'USD Kanada',
  USDCHF: 'USD Franc',
  NZDUSD: 'Kiwi USD',
  BTCUSD: 'Bitcoin USD',
  ETHUSD: 'Ethereum USD',
  US30: 'US Tiga Puluh',
  USTEC: 'Nasdaq',
  NAS100: 'Nasdaq Seratus',
  SPX500: 'S and P Lima Ratus',
};

function cleanSymbolBase(rawSymbol: string): string {
  return String(rawSymbol || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/[MC]$/g, '')
    .slice(0, 10);
}

export function formatSymbolForSpeech(rawSymbol: string): string {
  const base = cleanSymbolBase(rawSymbol);
  if (!base) return 'instrumen';
  if (SYMBOL_SPEECH_MAP[base]) return SYMBOL_SPEECH_MAP[base];
  // Space out short forex tickers slightly so Indonesian TTS pronounces clearly
  if (/^[A-Z]{6}$/.test(base)) {
    return `${base.slice(0, 3)} ${base.slice(3, 6)}`;
  }
  return base;
}

function formatLotsForSpeech(lots?: number | null): string {
  if (typeof lots !== 'number' || !Number.isFinite(lots) || lots <= 0) return '';
  return `${lots.toFixed(2).replace('.', ' koma ')} lot`;
}

function formatPriceForSpeech(price?: number | null): string {
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return '';
  const rounded = price >= 100 ? price.toFixed(2) : price.toFixed(4);
  return rounded.replace('.', ' koma ');
}

class RobotVoiceService {
  private audioEl: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private activeAbortController: AbortController | null = null;

  private audioCtx: AudioContext | null = null;
  private mediaSource: MediaElementAudioSourceNode | null = null;
  private analyser: AnalyserNode | null = null;
  private analyserData: Uint8Array<ArrayBuffer> | null = null;
  private graphReady = false;

  private isPlayingAudio = false;
  private speaking = false;
  private processingQueue = false;
  private runId = 0;

  private queue: QueuedUtterance[] = [];
  private clipCache = new Map<string, Blob>();
  private dedupTimestamps = new Map<string, number>();
  private listeners = new Set<SpeakingListener>();

  public isSpeaking(): boolean {
    return this.speaking;
  }

  public isAudioPlayingNow(): boolean {
    return this.isPlayingAudio;
  }

  public subscribe(listener: SpeakingListener): () => void {
    this.listeners.add(listener);
    try {
      listener(this.speaking);
    } catch {
      // ignore
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitSpeaking(next: boolean): void {
    if (this.speaking === next) return;
    this.speaking = next;
    this.listeners.forEach((cb) => {
      try {
        cb(next);
      } catch {
        // ignore
      }
    });
  }

  /** Returns normalized real-time audio energy (0..1) for smooth anime lip-sync */
  public getAudioLevel(): number {
    if (!this.isPlayingAudio) return 0;
    if (!this.analyser || !this.analyserData) return 0.52;
    try {
      this.analyser.getByteTimeDomainData(this.analyserData);
      let sumSq = 0;
      const len = this.analyserData.length;
      for (let i = 0; i < len; i++) {
        const v = (this.analyserData[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / len);
      // Scale comfortably into 0..1 speaking articulation range
      return Math.min(1, Math.max(0, rms * 3.8));
    } catch {
      return 0.52;
    }
  }

  /** Unlock audio safely on user gesture (mobile Chrome/Safari/WebView friendly) */
  public unlockAudio(): void {
    if (typeof window === 'undefined') return;
    try {
      if (!this.audioEl) {
        this.audioEl = new Audio();
        this.audioEl.preload = 'auto';
        this.audioEl.crossOrigin = 'anonymous';
      }
      this.ensureWebAudioGraph();
      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => {});
      }
    } catch {
      // ignore
    }
  }

  /**
   * Builds a crystal-clear, subtle humanoid robot voice chain:
   * - Clean high-pass (155Hz) + gentle vocal presence lift (2.5kHz) for sharp clarity
   * - Subtle ring-mod blend (11% wet at 58Hz) for sleek futuristic robot timbre
   * - Zero heavy distortion or echo so every word stays crisp and professional!
   */
  private ensureWebAudioGraph(): void {
    if (this.graphReady || typeof window === 'undefined' || !this.audioEl) return;
    try {
      const AudioCtxCtor =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtxCtor) return;

      if (!this.audioCtx) {
        this.audioCtx = new AudioCtxCtor();
      }
      const ctx = this.audioCtx;
      if (!this.mediaSource) {
        this.mediaSource = ctx.createMediaElementSource(this.audioEl);
      }

      const highPass = ctx.createBiquadFilter();
      highPass.type = 'highpass';
      highPass.frequency.value = 155;

      const presence = ctx.createBiquadFilter();
      presence.type = 'peaking';
      presence.frequency.value = 2500;
      presence.Q.value = 1.2;
      presence.gain.value = 2.8;

      // Subtle dry/wet robot sheen
      const dryGain = ctx.createGain();
      dryGain.gain.value = 0.88;

      const wetGain = ctx.createGain();
      wetGain.gain.value = 0.14;

      const ringMod = ctx.createGain();
      ringMod.gain.value = 0;

      const carrier = ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.value = 58;
      carrier.connect(ringMod.gain);
      carrier.start();

      const masterGain = ctx.createGain();
      masterGain.gain.value = 1.05;

      this.analyser = ctx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.45;
      this.analyserData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

      // Wire signal path
      this.mediaSource.connect(highPass);
      highPass.connect(presence);

      presence.connect(dryGain);
      dryGain.connect(masterGain);

      presence.connect(ringMod);
      ringMod.connect(wetGain);
      wetGain.connect(masterGain);

      masterGain.connect(this.analyser);
      this.analyser.connect(ctx.destination);

      this.graphReady = true;
    } catch {
      // Gracefully fall back to direct <audio> playback
    }
  }

  private cleanupObjectUrl(): void {
    if (this.activeObjectUrl) {
      try {
        URL.revokeObjectURL(this.activeObjectUrl);
      } catch {
        // ignore
      }
      this.activeObjectUrl = null;
    }
  }

  private isDuplicate(key?: string): boolean {
    if (!key) return false;
    const now = Date.now();
    // Prune expired entries occasionally
    if (this.dedupTimestamps.size > 40) {
      for (const [k, ts] of this.dedupTimestamps.entries()) {
        if (now - ts > DEDUP_TTL_MS) this.dedupTimestamps.delete(k);
      }
    }
    const prev = this.dedupTimestamps.get(key);
    if (prev && now - prev < DEDUP_TTL_MS) return true;
    this.dedupTimestamps.set(key, now);
    return false;
  }

  private async fetchPrexzyTtsBlob(text: string, signal: AbortSignal): Promise<Blob | null> {
    const cacheKey = text.trim().toLowerCase().slice(0, 200);
    const cached = this.clipCache.get(cacheKey);
    if (cached) return cached;

    const controller = new AbortController();
    const onExternalAbort = () => controller.abort();
    signal.addEventListener('abort', onExternalAbort, { once: true });
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const resp = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, lang: 'id' }),
        signal: controller.signal,
      });

      if (!resp.ok || signal.aborted) return null;
      const contentType = resp.headers.get('content-type') || '';
      if (
        !contentType.includes('audio') &&
        !contentType.includes('mpeg') &&
        !contentType.includes('octet-stream')
      ) {
        return null;
      }

      const blob = await resp.blob();
      if (!blob || blob.size < 400 || signal.aborted) return null;

      if (this.clipCache.size >= MAX_CACHE_CLIPS) {
        const oldestKey = this.clipCache.keys().next().value;
        if (oldestKey) this.clipCache.delete(oldestKey);
      }
      this.clipCache.set(cacheKey, blob);
      return blob;
    } catch {
      return null;
    } finally {
      clearTimeout(timeoutId);
      signal.removeEventListener('abort', onExternalAbort);
    }
  }

  private playBlob(blob: Blob, currentRun: number): Promise<boolean> {
    if (this.runId !== currentRun) return Promise.resolve(false);
    this.cleanupObjectUrl();
    const url = URL.createObjectURL(blob);
    this.activeObjectUrl = url;

    if (!this.audioEl) {
      this.audioEl = new Audio();
      this.audioEl.preload = 'auto';
    }
    this.ensureWebAudioGraph();
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }

    const audio = this.audioEl;
    audio.src = url;
    audio.playbackRate = 1.02; // Slightly crisp, confident professional cadence

    return new Promise<boolean>((resolve) => {
      const finish = (ok: boolean) => {
        this.isPlayingAudio = false;
        audio.onplaying = null;
        audio.onpause = null;
        audio.onended = null;
        audio.onerror = null;
        this.cleanupObjectUrl();
        resolve(ok);
      };

      audio.onplaying = () => {
        if (this.runId === currentRun) {
          this.isPlayingAudio = true;
        }
      };
      audio.onpause = () => {
        this.isPlayingAudio = false;
      };
      audio.onended = () => finish(true);
      audio.onerror = () => finish(false);

      audio.play().catch(() => finish(false));
    });
  }

  public stop(): void {
    this.runId += 1;
    this.queue = [];
    this.isPlayingAudio = false;

    if (this.activeAbortController) {
      try {
        this.activeAbortController.abort();
      } catch {
        // ignore
      }
      this.activeAbortController = null;
    }

    if (this.audioEl) {
      try {
        this.audioEl.onplaying = null;
        this.audioEl.onpause = null;
        this.audioEl.onended = null;
        this.audioEl.onerror = null;
        this.audioEl.pause();
        this.audioEl.removeAttribute('src');
        this.audioEl.load();
      } catch {
        // ignore
      }
    }

    this.cleanupObjectUrl();
    this.processingQueue = false;
    this.emitSpeaking(false);
  }

  /**
   * Speaks a concise Indonesian robot announcement.
   * When interrupt = true (e.g. Start/Stop button click), replaces queued speech immediately.
   */
  public speak(text: string, options?: { interrupt?: boolean; dedupKey?: string }): void {
    if (typeof window === 'undefined') return;
    const cleanText = String(text || '').trim();
    if (!cleanText) return;
    if (!options?.interrupt && this.isDuplicate(options?.dedupKey)) return;

    this.unlockAudio();

    if (options?.interrupt) {
      this.stop();
    }

    // Keep queue compact so trade announcements never build a backlog
    if (this.queue.length >= 3) {
      this.queue.shift();
    }
    this.queue.push({ text: cleanText, dedupKey: options?.dedupKey });
    void this.drainQueue();
  }

  private async drainQueue(): Promise<void> {
    if (this.processingQueue) return;
    this.processingQueue = true;
    const currentRun = this.runId;

    try {
      while (this.queue.length > 0 && this.runId === currentRun) {
        const next = this.queue.shift();
        if (!next) break;

        this.emitSpeaking(true);
        const ctrl = new AbortController();
        this.activeAbortController = ctrl;
        const blob = await this.fetchPrexzyTtsBlob(next.text, ctrl.signal);
        if (this.activeAbortController === ctrl) {
          this.activeAbortController = null;
        }
        if (this.runId !== currentRun) return;

        if (blob) {
          await this.playBlob(blob, currentRun);
        }
      }
    } finally {
      if (this.runId === currentRun) {
        this.processingQueue = false;
        this.isPlayingAudio = false;
        this.emitSpeaking(false);
      }
    }
  }

  public announceBotActivated(isVps: boolean): void {
    const phrase = isVps
      ? 'Sistem robot MasterFX aktif. Mode VPS dua puluh empat jam siap mengeksekusi transaksi.'
      : 'Sistem robot MasterFX aktif. Auto-trade siap memantau dan mengeksekusi pasar.';
    this.speak(phrase, { interrupt: true });
  }

  public announceBotDeactivated(): void {
    this.speak('Sistem robot MasterFX dinonaktifkan. Eksekusi otomatis dihentikan.', {
      interrupt: true,
    });
  }

  public announceNeedMtConnection(): void {
    this.speak('Silakan hubungkan akun MetaTrader dengan trading password terlebih dahulu.', {
      interrupt: true,
    });
  }

  public announceOrderOpened(input: {
    side: 'BUY' | 'SELL' | string;
    symbol: string;
    lots?: number | null;
    price?: number | null;
    isManual?: boolean;
    ticket?: string | number;
  }): void {
    const sideWord = String(input.side || '').toUpperCase() === 'SELL' ? 'Sell' : 'Buy';
    const symWord = formatSymbolForSpeech(input.symbol);
    const lotWord = formatLotsForSpeech(input.lots);
    const pxWord = formatPriceForSpeech(input.price);
    const prefix = input.isManual ? 'Transaksi manual dieksekusi.' : 'Order bot dieksekusi.';
    const parts = [prefix, `${sideWord} ${symWord}`];
    if (lotWord) parts.push(lotWord);
    if (pxWord) parts.push(`di harga ${pxWord}`);
    const key = `open:${input.ticket ?? `${input.symbol}:${input.side}:${Math.floor(Date.now() / 5000)}`}`;
    this.speak(`${parts.join(', ')}.`, { dedupKey: key });
  }

  public announceOrderClosed(input: {
    symbol: string;
    reason?: string;
    ticket?: string | number;
  }): void {
    const symWord = formatSymbolForSpeech(input.symbol);
    const reasonLower = String(input.reason || '').toLowerCase();
    const detail = reasonLower.includes('tp') || reasonLower.includes('profit')
      ? 'Target profit tercapai.'
      : reasonLower.includes('sl') || reasonLower.includes('stop')
        ? 'Stop loss tersentuh.'
        : 'Posisi berhasil ditutup.';
    const key = `close:${input.ticket ?? input.symbol}`;
    this.speak(`Transaksi ${symWord} selesai. ${detail}`, { dedupKey: key });
  }

  public announceOrderFailed(symbol: string): void {
    const symWord = formatSymbolForSpeech(symbol);
    this.speak(`Perhatian. Eksekusi order ${symWord} gagal diproses.`, {
      dedupKey: `fail:${symbol}:${Math.floor(Date.now() / 10000)}`,
    });
  }
}

export const robotVoiceService = new RobotVoiceService();
export default robotVoiceService;
