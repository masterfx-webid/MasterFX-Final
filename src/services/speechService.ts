import {
  detectTextLanguage,
  normalizeForSpeech,
  splitTextIntoSafeChunks,
  VoiceLanguage,
} from '../utils/voiceTextNormalizer';

import { DEFAULT_TTS_VOICE_ID, resolveTtsVoice } from '../constants/ttsVoices';

export interface SpeechSentenceItem {
  displayText: string;
  speechText: string;
}

export interface VoiceTelemetry {
  level: number;
  bass: number;
  mid: number;
  high: number;
  pitchTilt: number;
  isRealAudio: boolean;
}

const ZERO_TELEMETRY: VoiceTelemetry = {
  level: 0,
  bass: 0,
  mid: 0,
  high: 0,
  pitchTilt: 0,
  isRealAudio: false,
};

type SpeakingListener = (isSpeaking: boolean) => void;
type SentenceListener = (sentence: string) => void;
type PlaybackRateListener = (rate: number) => void;
type VoiceIdListener = (voiceId: string) => void;
type TelemetryListener = (telemetry: VoiceTelemetry) => void;

const STORAGE_KEY_PLAYBACK_RATE = 'masterfx_voice_playback_rate';
const STORAGE_KEY_VOICE_ID = 'masterfx_ai_voice_id';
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

class SpeechService {
  private speaking = false;
  private currentSentence = '';
  private lastSpeechEndTime = 0;
  private playbackRate = DEFAULT_RATE;
  private voiceId = DEFAULT_TTS_VOICE_ID;
  private runId = 0;

  private audioEl: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private activeAbortController: AbortController | null = null;
  private activeOnFinish: (() => void) | null = null;

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private mediaSourceConnected = false;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private telemetryRafId: number | null = null;
  private telemetry: VoiceTelemetry = { ...ZERO_TELEMETRY };

  private speakingListeners = new Set<SpeakingListener>();
  private sentenceListeners = new Set<SentenceListener>();
  private rateListeners = new Set<PlaybackRateListener>();
  private voiceListeners = new Set<VoiceIdListener>();
  private telemetryListeners = new Set<TelemetryListener>();

  constructor() {
    this.playbackRate = this.loadSavedPlaybackRate();
    this.voiceId = this.loadSavedVoiceId();
  }

  private loadSavedVoiceId(): string {
    if (typeof window === 'undefined') return DEFAULT_TTS_VOICE_ID;
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY_VOICE_ID);
      if (raw) {
        return resolveTtsVoice(raw).id;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_TTS_VOICE_ID;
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

  public getVoiceId(): string {
    return this.voiceId;
  }

  public setVoiceId(nextVoiceId: string): void {
    const resolved = resolveTtsVoice(nextVoiceId).id;
    this.voiceId = resolved;
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY_VOICE_ID, resolved);
      } catch {
        // ignore storage errors
      }
    }
    this.voiceListeners.forEach((cb) => {
      try {
        cb(resolved);
      } catch {
        // ignore listener error
      }
    });
  }

  public onVoiceChange(listener: VoiceIdListener): () => void {
    this.voiceListeners.add(listener);
    return () => {
      this.voiceListeners.delete(listener);
    };
  }

  public getTelemetry(): VoiceTelemetry {
    return this.telemetry;
  }

  public onTelemetry(listener: TelemetryListener): () => void {
    this.telemetryListeners.add(listener);
    return () => {
      this.telemetryListeners.delete(listener);
    };
  }

  private emitTelemetry(next: VoiceTelemetry): void {
    this.telemetry = next;
    this.telemetryListeners.forEach((cb) => {
      try {
        cb(next);
      } catch {
        // ignore listener error
      }
    });
  }

  private ensureAnalyserConnected(audio: HTMLAudioElement): void {
    if (typeof window === 'undefined' || this.mediaSourceConnected) return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtx();
      }
      if (!this.analyser) {
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 128;
        this.analyser.smoothingTimeConstant = 0.62;
        this.freqBins = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));
      }
      const source = this.audioCtx.createMediaElementSource(audio);
      source.connect(this.analyser);
      this.analyser.connect(this.audioCtx.destination);
      this.mediaSourceConnected = true;
    } catch {
      // Safe fallback if browser restricts MediaElementSource
    }
  }

  private startTelemetryLoop(): void {
    if (typeof window === 'undefined' || this.telemetryRafId !== null) return;
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
    const tick = () => {
      if (!this.speaking) {
        this.stopTelemetryLoop();
        return;
      }
      if (this.analyser && this.freqBins && this.audioEl && !this.audioEl.paused) {
        this.analyser.getByteFrequencyData(this.freqBins);
        const n = this.freqBins.length;
        let bassSum = 0;
        let midSum = 0;
        let highSum = 0;
        const bassEnd = Math.max(2, Math.floor(n * 0.16));
        const midEnd = Math.max(bassEnd + 2, Math.floor(n * 0.52));
        for (let i = 0; i < n; i++) {
          const v = this.freqBins[i] / 255;
          if (i < bassEnd) bassSum += v;
          else if (i < midEnd) midSum += v;
          else highSum += v;
        }
        const bass = Math.min(1, bassSum / bassEnd);
        const mid = Math.min(1, midSum / Math.max(1, midEnd - bassEnd));
        const high = Math.min(1, highSum / Math.max(1, n - midEnd));
        const level = Math.min(1, bass * 0.35 + mid * 0.5 + high * 0.15);
        const pitchTilt = Math.max(-1, Math.min(1, (high + mid * 0.35) - (bass * 0.9)));
        this.emitTelemetry({ level, bass, mid, high, pitchTilt, isRealAudio: true });
      }
      this.telemetryRafId = window.requestAnimationFrame(tick);
    };
    this.telemetryRafId = window.requestAnimationFrame(tick);
  }

  private stopTelemetryLoop(): void {
    if (typeof window !== 'undefined' && this.telemetryRafId !== null) {
      window.cancelAnimationFrame(this.telemetryRafId);
      this.telemetryRafId = null;
    }
    if (this.telemetry.level !== 0 || this.telemetry.isRealAudio) {
      this.emitTelemetry({ ...ZERO_TELEMETRY });
    }
  }

  public previewVoice(voiceId: string, sampleText?: string, onFinish?: () => void): boolean {
    if (typeof window === 'undefined') return false;
    const resolved = resolveTtsVoice(voiceId);
    const text =
      sampleText ||
      (resolved.id === 'tts-id'
        ? 'Halo, saya mentor trading MasterFX Anda. Siap menganalisa pasar hari ini.'
        : 'Halo, ini contoh karakter suara mentor trading MasterFX Anda.');
    this.stop();
    const currentRun = this.runId;
    this.activeOnFinish = onFinish ?? null;
    this.emitSpeaking(true);
    this.emitSentence(text);
    void (async () => {
      try {
        const ok = await this.playViaTtsApi(text, 'id', currentRun, resolved.id);
        if (this.runId !== currentRun) return;
        if (!ok) {
          await this.playViaBrowserSynthesis(text, 'id', currentRun);
        }
      } finally {
        if (this.runId === currentRun) {
          const cb = this.activeOnFinish;
          this.activeOnFinish = null;
          this.emitSentence('');
          this.emitSpeaking(false);
          cb?.();
        }
      }
    })();
    return true;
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

    this.stopTelemetryLoop();
    this.activeOnFinish = null;
    this.emitSentence('');
    this.emitSpeaking(false);
  }

  public speak(text: string, lang: string = 'auto', onFinish?: () => void): boolean {
    if (typeof window === 'undefined') return false;
    if (!text || !text.trim()) return false;

    this.stop();

    const resolvedLang: VoiceLanguage =
      lang === 'auto' || !lang
        ? detectTextLanguage(text)
        : (lang.toLowerCase().startsWith('en') ? 'en' : 'id');

    const sentences = splitIntoSentences(text, resolvedLang);
    if (sentences.length === 0) return false;

    const currentRun = this.runId;
    this.activeOnFinish = onFinish ?? null;
    this.emitSpeaking(true);
    this.emitSentence(sentences[0].displayText);

    void this.playQueue(sentences, resolvedLang, currentRun);
    return true;
  }

  private async playQueue(
    sentences: SpeechSentenceItem[],
    lang: VoiceLanguage,
    currentRun: number
  ): Promise<void> {
    try {
      for (const item of sentences) {
        if (this.runId !== currentRun) return;
        this.emitSentence(item.displayText);

        const chunks =
          item.speechText.length > 150
            ? splitTextIntoSafeChunks(item.speechText, 150, lang)
            : [item.speechText];

        for (const chunk of chunks) {
          if (this.runId !== currentRun) return;
          const playedViaProxy = await this.playViaTtsApi(chunk, lang, currentRun);
          if (this.runId !== currentRun) return;
          if (!playedViaProxy) {
            await this.playViaBrowserSynthesis(chunk, lang, currentRun);
          }
        }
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

  private async playViaTtsApi(
    chunkText: string,
    lang: VoiceLanguage,
    currentRun: number,
    overrideVoiceId?: string
  ): Promise<boolean> {
    const controller = new AbortController();
    this.activeAbortController = controller;
    const targetVoiceId = overrideVoiceId || this.voiceId || DEFAULT_TTS_VOICE_ID;

    try {
      const resp = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: chunkText, lang, voice: targetVoiceId }),
        signal: controller.signal,
      });

      if (this.runId !== currentRun) return true;
      if (!resp.ok) return false;

      const contentType = resp.headers.get('content-type') || '';
      if (!contentType.includes('audio') && !contentType.includes('mpeg') && !contentType.includes('octet-stream')) {
        return false;
      }

      const blob = await resp.blob();
      if (this.runId !== currentRun) return true;
      if (!blob || blob.size < 400) return false;

      this.cleanupAudioUrl();
      const url = URL.createObjectURL(blob);
      this.activeObjectUrl = url;

      if (!this.audioEl) {
        this.audioEl = new Audio();
      }

      const audio = this.audioEl;
      audio.src = url;
      audio.playbackRate = this.playbackRate;
      this.ensureAnalyserConnected(audio);

      return await new Promise<boolean>((resolve) => {
        const done = (ok: boolean) => {
          audio.onended = null;
          audio.onerror = null;
          this.stopTelemetryLoop();
          this.cleanupAudioUrl();
          resolve(ok);
        };
        audio.onended = () => done(true);
        audio.onerror = () => done(false);
        audio.play().then(() => {
          if (this.runId === currentRun) {
            this.startTelemetryLoop();
          }
        }).catch(() => done(false));
      });
    } catch {
      return false;
    } finally {
      if (this.activeAbortController === controller) {
        this.activeAbortController = null;
      }
    }
  }

  private async playViaBrowserSynthesis(
    chunkText: string,
    lang: VoiceLanguage,
    currentRun: number
  ): Promise<void> {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    await new Promise<void>((resolve) => {
      try {
        const utterance = new SpeechSynthesisUtterance(chunkText);
        utterance.lang = lang === 'en' ? 'en-US' : 'id-ID';
        utterance.rate = this.playbackRate;
        utterance.onend = () => resolve();
        utterance.onerror = () => resolve();
        if (this.runId !== currentRun) {
          resolve();
          return;
        }
        window.speechSynthesis.speak(utterance);
      } catch {
        resolve();
      }
    });
  }
}

export const speechService = new SpeechService();
export default speechService;
