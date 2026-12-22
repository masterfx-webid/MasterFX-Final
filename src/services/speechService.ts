import {
  detectTextLanguage,
  normalizeForSpeech,
  splitTextIntoSafeChunks,
  VoiceLanguage,
} from '../utils/voiceTextNormalizer';

export interface SpeechSentenceItem {
  displayText: string;
  speechText: string;
}

type SpeakingListener = (isSpeaking: boolean) => void;
type SentenceListener = (sentence: string) => void;
type PlaybackRateListener = (rate: number) => void;

const STORAGE_KEY_PLAYBACK_RATE = 'masterfx_voice_playback_rate';
const MIN_RATE = 0.5;
const MAX_RATE = 2.5;
const DEFAULT_RATE = 1.0;

/**
 * Strips markdown formatting and leading list markers for clean TTS speech synthesis
 * while avoiding splits inside numbered lists ("1. ...") or decimal numbers ("4089.66").
 */
export function splitIntoSentences(rawText: string, lang: VoiceLanguage = 'id'): SpeechSentenceItem[] {
  if (!rawText || typeof rawText !== 'string') return [];

  const cleaned = rawText
    .replace(/\r\n/g, '\n')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .trim();

  if (!cleaned) return [];

  const lines = cleaned
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const items: SpeechSentenceItem[] = [];

  for (const line of lines) {
    // Strip leading numbered list marker (e.g., "1. ", "2) ") or bullet marker ("- ", "• ", "* ")
    const strippedLine = line
      .replace(/^\s*(?:\d{1,3}[.)]|[-•*▪▸►])\s+/, '')
      .trim();

    if (!strippedLine) continue;

    // Protect decimals (e.g., 4089.66) and common abbreviations before splitting on sentence punctuation
    const placeholder = '\u0000';
    const protectedText = strippedLine
      .replace(/(\d)\.(\d)/g, `$1${placeholder}$2`)
      .replace(/\b(No|Dr|Mr|Mrs|Ms|Prof|Rp|vs|dll|dsb|dst|dkk|e\.g|i\.e)\./gi, `$1${placeholder}`);

    const rawParts = protectedText
      .split(/(?<=[.!?])\s+/)
      .map((part) => part.replace(new RegExp(placeholder, 'g'), '.').trim())
      .filter(Boolean);

    for (const part of rawParts) {
      const normalized = normalizeForSpeech(part, lang).trim();
      if (!normalized) continue;
      items.push({
        displayText: part,
        speechText: normalized,
      });
    }
  }

  return items;
}

export interface PreparedSpeechChunk {
  displayText: string;
  speechText: string;
  blob: Blob | null;
}

export interface PreparedSpeechHandle {
  lang: VoiceLanguage;
  sentences: SpeechSentenceItem[];
  chunks: PreparedSpeechChunk[];
}

const PREFETCH_CONCURRENCY = 2;
const CHUNK_FETCH_TIMEOUT_MS = 10000;
const CHUNK_MAX_RETRIES = 3;

class SpeechService {
  private speaking = false;
  private currentSentence = '';
  private lastSpeechEndTime = 0;
  private playbackRate = DEFAULT_RATE;
  private runId = 0;

  private audioEl: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private activeAbortController: AbortController | null = null;
  private activeOnFinish: (() => void) | null = null;

  private speakingListeners = new Set<SpeakingListener>();
  private sentenceListeners = new Set<SentenceListener>();
  private rateListeners = new Set<PlaybackRateListener>();

  constructor() {
    this.playbackRate = this.loadSavedPlaybackRate();
  }

  private loadSavedPlaybackRate(): number {
    if (typeof window === 'undefined') return DEFAULT_RATE;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY_PLAYBACK_RATE);
      if (raw) {
        const parsed = parseFloat(raw);
        if (Number.isFinite(parsed) && parsed >= MIN_RATE && parsed <= MAX_RATE) {
          return parsed;
        }
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_RATE;
  }

  private emitSpeaking(next: boolean): void {
    if (this.speaking === next) return;
    this.speaking = next;
    if (!next) {
      this.lastSpeechEndTime = Date.now();
    }
    this.speakingListeners.forEach((cb) => {
      try {
        cb(next);
      } catch {
        // ignore listener error
      }
    });
  }

  private emitSentence(sentence: string): void {
    if (this.currentSentence === sentence) return;
    this.currentSentence = sentence;
    this.sentenceListeners.forEach((cb) => {
      try {
        cb(sentence);
      } catch {
        // ignore listener error
      }
    });
  }

  private emitPlaybackRate(rate: number): void {
    this.rateListeners.forEach((cb) => {
      try {
        cb(rate);
      } catch {
        // ignore listener error
      }
    });
  }

  private cleanupAudioUrl(): void {
    if (this.activeObjectUrl) {
      try {
        URL.revokeObjectURL(this.activeObjectUrl);
      } catch {
        // ignore
      }
      this.activeObjectUrl = null;
    }
  }

  public isSpeaking(): boolean {
    return this.speaking;
  }

  public getCurrentSentence(): string {
    return this.currentSentence;
  }

  public getLastSpeechEndTime(): number {
    return this.lastSpeechEndTime;
  }

  public getPlaybackRate(): number {
    return this.playbackRate;
  }

  public setPlaybackRate(rate: number): void {
    if (!Number.isFinite(rate)) return;
    const clamped = Math.min(MAX_RATE, Math.max(MIN_RATE, Math.round(rate * 100) / 100));
    this.playbackRate = clamped;
    if (this.audioEl) {
      try {
        this.audioEl.playbackRate = clamped;
      } catch {
        // ignore
      }
    }
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY_PLAYBACK_RATE, String(clamped));
      } catch {
        // ignore
      }
    }
    this.emitPlaybackRate(clamped);
  }

  public onPlaybackRateChange(listener: PlaybackRateListener): () => void {
    this.rateListeners.add(listener);
    return () => {
      this.rateListeners.delete(listener);
    };
  }

  public subscribe(listener: SpeakingListener): () => void {
    this.speakingListeners.add(listener);
    return () => {
      this.speakingListeners.delete(listener);
    };
  }

  public onSentence(listener: SentenceListener): () => void {
    this.sentenceListeners.add(listener);
    return () => {
      this.sentenceListeners.delete(listener);
    };
  }

  /**
   * Unlocks audio playback inside a user gesture handler for mobile/iframe browsers.
   */
  public prime(): void {
    if (typeof window === 'undefined') return;
    try {
      if (!this.audioEl) {
        this.audioEl = new Audio();
        this.audioEl.preload = 'auto';
        this.audioEl.playbackRate = this.playbackRate;
      }
    } catch {
      // ignore
    }
  }

  public stop(): void {
    this.runId += 1;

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
        this.audioEl.onended = null;
        this.audioEl.onerror = null;
        this.audioEl.pause();
        this.audioEl.removeAttribute('src');
        this.audioEl.load();
      } catch {
        // ignore
      }
    }

    this.cleanupAudioUrl();

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }

    this.activeOnFinish = null;
    this.emitSentence('');
    this.emitSpeaking(false);
  }

  private resolveLanguage(text: string, lang: string): VoiceLanguage {
    return lang === 'auto' || !lang
      ? detectTextLanguage(text)
      : (lang.toLowerCase().startsWith('en') ? 'en' : 'id');
  }

  private async fetchChunkBlob(
    chunkText: string,
    _lang: VoiceLanguage,
    signal: AbortSignal
  ): Promise<Blob | null> {
    for (let attempt = 0; attempt < CHUNK_MAX_RETRIES; attempt++) {
      if (signal.aborted) return null;

      if (attempt > 0) {
        const abortedDuringWait = await new Promise<boolean>((resolve) => {
          const waitId = setTimeout(() => {
            signal.removeEventListener('abort', onWaitAbort);
            resolve(false);
          }, attempt * 350);
          const onWaitAbort = () => {
            clearTimeout(waitId);
            resolve(true);
          };
          signal.addEventListener('abort', onWaitAbort, { once: true });
        });
        if (abortedDuringWait || signal.aborted) return null;
      }

      const controller = new AbortController();
      const onExternalAbort = () => controller.abort();
      signal.addEventListener('abort', onExternalAbort, { once: true });
      const timeoutId = setTimeout(() => controller.abort(), CHUNK_FETCH_TIMEOUT_MS);

      try {
        const resp = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: chunkText, lang: 'id' }),
          signal: controller.signal,
        });

        if (signal.aborted || controller.signal.aborted) return null;
        if (!resp.ok) continue;

        const contentType = resp.headers.get('content-type') || '';
        if (
          !contentType.includes('audio') &&
          !contentType.includes('mpeg') &&
          !contentType.includes('octet-stream')
        ) {
          continue;
        }

        const blob = await resp.blob();
        if (signal.aborted || controller.signal.aborted) return null;
        if (blob && blob.size >= 400) {
          return blob;
        }
      } catch {
        if (signal.aborted) return null;
      } finally {
        clearTimeout(timeoutId);
        signal.removeEventListener('abort', onExternalAbort);
      }
    }
    return null;
  }

  /**
   * Downloads every TTS audio chunk upfront (bounded parallel pool) so playback can start
   * immediately with zero pauses between chunks once loading completes.
   */
  public async prepareSpeech(
    text: string,
    lang: string = 'auto',
    externalSignal?: AbortSignal
  ): Promise<PreparedSpeechHandle | null> {
    if (typeof window === 'undefined') return null;
    if (!text || !text.trim()) return null;
    if (externalSignal?.aborted) return null;

    const resolvedLang = this.resolveLanguage(text, lang);
    const sentences = splitIntoSentences(text, resolvedLang);
    if (sentences.length === 0) return null;

    const tasks: Array<{ displayText: string; speechText: string }> = [];
    for (const item of sentences) {
      const safeChunks =
        item.speechText.length > 150
          ? splitTextIntoSafeChunks(item.speechText, 150, resolvedLang)
          : [item.speechText];
      for (const chunk of safeChunks) {
        if (chunk.trim()) {
          tasks.push({ displayText: item.displayText, speechText: chunk });
        }
      }
    }
    if (tasks.length === 0) return null;

    const internalCtrl = new AbortController();
    const onExternalAbort = () => internalCtrl.abort();
    if (externalSignal) {
      if (externalSignal.aborted) return null;
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
    this.activeAbortController = internalCtrl;

    const preparedChunks: PreparedSpeechChunk[] = new Array(tasks.length);
    let nextIndex = 0;

    const runWorker = async () => {
      while (nextIndex < tasks.length && !internalCtrl.signal.aborted) {
        const idx = nextIndex++;
        const task = tasks[idx];
        const blob = await this.fetchChunkBlob(task.speechText, resolvedLang, internalCtrl.signal);
        preparedChunks[idx] = {
          displayText: task.displayText,
          speechText: task.speechText,
          blob,
        };
      }
    };

    try {
      const workerCount = Math.min(PREFETCH_CONCURRENCY, tasks.length);
      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    } finally {
      if (externalSignal) {
        externalSignal.removeEventListener('abort', onExternalAbort);
      }
      if (this.activeAbortController === internalCtrl) {
        this.activeAbortController = null;
      }
    }

    if (internalCtrl.signal.aborted || externalSignal?.aborted) {
      return null;
    }

    return {
      lang: resolvedLang,
      sentences,
      chunks: preparedChunks.filter(Boolean),
    };
  }

  /**
   * Plays a fully prefetched PreparedSpeechHandle continuously with zero download gaps.
   * Uses strictly one single TTS engine (/api/tts) so the voice never changes mid-response.
   */
  public playPrepared(prepared: PreparedSpeechHandle | null, onFinish?: () => void): boolean {
    if (typeof window === 'undefined') return false;
    if (!prepared || prepared.chunks.length === 0) return false;
    const playableChunks = prepared.chunks.filter((c) => c.blob !== null);
    if (playableChunks.length === 0) return false;

    this.stop();

    const currentRun = this.runId;
    this.activeOnFinish = onFinish ?? null;
    this.emitSpeaking(true);
    this.emitSentence(playableChunks[0].displayText);

    void this.playPreparedQueue(playableChunks, currentRun);
    return true;
  }

  public speak(text: string, lang: string = 'auto', onFinish?: () => void): boolean {
    if (typeof window === 'undefined') return false;
    if (!text || !text.trim()) return false;

    this.stop();

    const resolvedLang = this.resolveLanguage(text, lang);
    const sentences = splitIntoSentences(text, resolvedLang);
    if (sentences.length === 0) return false;

    const currentRun = this.runId;
    this.activeOnFinish = onFinish ?? null;
    this.emitSpeaking(true);
    this.emitSentence(sentences[0].displayText);

    void (async () => {
      const prepared = await this.prepareSpeech(text, resolvedLang);
      if (this.runId !== currentRun) return;
      const playableChunks = prepared ? prepared.chunks.filter((c) => c.blob !== null) : [];
      if (playableChunks.length > 0) {
        await this.playPreparedQueue(playableChunks, currentRun);
      } else {
        const finishCb = this.activeOnFinish;
        this.activeOnFinish = null;
        this.emitSentence('');
        this.emitSpeaking(false);
        if (finishCb) {
          try {
            finishCb();
          } catch {
            // ignore
          }
        }
      }
    })();

    return true;
  }

  private async playPreparedQueue(
    chunks: PreparedSpeechChunk[],
    currentRun: number
  ): Promise<void> {
    try {
      for (const chunk of chunks) {
        if (this.runId !== currentRun) return;
        if (!chunk.blob) continue;
        this.emitSentence(chunk.displayText);

        await this.playAudioBlob(chunk.blob, currentRun);
      }
    } finally {
      if (this.runId === currentRun) {
        const finishCb = this.activeOnFinish;
        this.activeOnFinish = null;
        this.emitSentence('');
        this.emitSpeaking(false);
        if (finishCb) {
          try {
            finishCb();
          } catch {
            // ignore
          }
        }
      }
    }
  }

  private async playAudioBlob(blob: Blob, currentRun: number): Promise<boolean> {
    if (this.runId !== currentRun) return true;
    try {
      this.cleanupAudioUrl();
      const url = URL.createObjectURL(blob);
      this.activeObjectUrl = url;

      if (!this.audioEl) {
        this.audioEl = new Audio();
      }

      const audio = this.audioEl;
      audio.src = url;
      audio.playbackRate = this.playbackRate;

      return await new Promise<boolean>((resolve) => {
        const done = (ok: boolean) => {
          audio.onended = null;
          audio.onerror = null;
          this.cleanupAudioUrl();
          resolve(ok);
        };
        audio.onended = () => done(true);
        audio.onerror = () => done(false);
        audio.play().catch(() => done(false));
      });
    } catch {
      this.cleanupAudioUrl();
      return false;
    }
  }

}

export const speechService = new SpeechService();
export default speechService;
