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
const MAX_RATE = 2.0;
const DEFAULT_RATE = 1.0;

/**
 * Strips markdown formatting and leading list markers for clean browser TTS playback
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

/**
 * Pure Browser Text-to-Speech Service using the Web Speech API (window.speechSynthesis).
 * Zero external TTS API calls or backend proxy dependencies.
 */
class SpeechService {
  private speaking = false;
  private currentSentence = '';
  private lastSpeechEndTime = 0;
  private playbackRate = DEFAULT_RATE;
  private runId = 0;
  private activeOnFinish: (() => void) | null = null;
  private keepAliveTimer: ReturnType<typeof setInterval> | null = null;

  private speakingListeners = new Set<SpeakingListener>();
  private sentenceListeners = new Set<SentenceListener>();
  private rateListeners = new Set<PlaybackRateListener>();

  constructor() {
    this.playbackRate = this.loadSavedPlaybackRate();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices();
        if (typeof window.speechSynthesis.addEventListener === 'function') {
          window.speechSynthesis.addEventListener('voiceschanged', () => {
            try {
              window.speechSynthesis.getVoices();
            } catch {
              // ignore
            }
          });
        }
      } catch {
        // ignore
      }
    }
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

  private clearKeepAlive(): void {
    if (this.keepAliveTimer !== null) {
      clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }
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

  private resolveLanguage(text: string, lang: string): VoiceLanguage {
    return lang === 'auto' || !lang
      ? detectTextLanguage(text)
      : lang.toLowerCase().startsWith('en')
        ? 'en'
        : 'id';
  }

  private pickVoice(lang: VoiceLanguage): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    try {
      const voices = window.speechSynthesis.getVoices() || [];
      if (voices.length === 0) return null;
      if (lang === 'en') {
        return (
          voices.find((v) => v.lang.toLowerCase() === 'en-us') ||
          voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
          null
        );
      }
      return (
        voices.find((v) => v.lang.toLowerCase() === 'id-id' && v.localService) ||
        voices.find((v) => v.lang.toLowerCase() === 'id-id') ||
        voices.find((v) => v.lang.toLowerCase().startsWith('id')) ||
        voices.find((v) => /indonesia/i.test(v.name)) ||
        null
      );
    } catch {
      return null;
    }
  }

  public isSpeaking(): boolean {
    return this.speaking;
  }

  public isAudioPlaying(): boolean {
    if (!this.speaking || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return false;
    }
    try {
      return window.speechSynthesis.speaking || this.speaking;
    } catch {
      return this.speaking;
    }
  }

  /**
   * Returns -1 while browser speech is active so visualizers animate speaking cadence
   * smoothly without needing a Web Audio MediaElementSource analyser.
   */
  public getOutputAudioLevel(): number {
    return this.isAudioPlaying() ? -1 : 0;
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
   * Pre-warms browser speechSynthesis voices inside a user gesture handler.
   */
  public prime(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.resume();
      window.speechSynthesis.getVoices();
    } catch {
      // ignore
    }
  }

  public stop(): void {
    this.runId += 1;
    this.clearKeepAlive();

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

  /**
   * Speaks text immediately using the browser's built-in SpeechSynthesis engine.
   */
  public speak(text: string, lang: string = 'auto', onFinish?: () => void): boolean {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    if (!text || !text.trim()) return false;

    this.stop();

    const resolvedLang = this.resolveLanguage(text, lang);
    const sentences = splitIntoSentences(text, resolvedLang);
    if (sentences.length === 0) return false;

    const queue: SpeechSentenceItem[] = [];
    for (const item of sentences) {
      const safeChunks =
        item.speechText.length > 180
          ? splitTextIntoSafeChunks(item.speechText, 180, resolvedLang)
          : [item.speechText];
      for (const chunk of safeChunks) {
        if (chunk.trim()) {
          queue.push({ displayText: item.displayText, speechText: chunk });
        }
      }
    }
    if (queue.length === 0) return false;

    const currentRun = this.runId;
    const preferredVoice = this.pickVoice(resolvedLang);
    const targetLang = resolvedLang === 'en' ? 'en-US' : 'id-ID';

    this.activeOnFinish = onFinish ?? null;
    this.emitSpeaking(true);
    this.emitSentence(queue[0].displayText);

    try {
      window.speechSynthesis.resume();
    } catch {
      // ignore
    }

    // Chrome/Android workaround: periodically nudge paused speechSynthesis so long reads never freeze
    this.keepAliveTimer = setInterval(() => {
      if (this.runId !== currentRun) {
        this.clearKeepAlive();
        return;
      }
      try {
        if (window.speechSynthesis.paused) {
          window.speechSynthesis.resume();
        }
      } catch {
        // ignore
      }
    }, 4000);

    const finalize = () => {
      if (this.runId !== currentRun) return;
      this.clearKeepAlive();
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
    };

    const speakAt = (idx: number) => {
      if (this.runId !== currentRun) return;
      if (idx >= queue.length) {
        finalize();
        return;
      }

      const item = queue[idx];
      this.emitSentence(item.displayText);

      let advanced = false;
      const advance = () => {
        if (advanced || this.runId !== currentRun) return;
        advanced = true;
        clearTimeout(safetyTimer);
        speakAt(idx + 1);
      };

      const safetyTimer = setTimeout(
        advance,
        Math.max(10_000, Math.round((item.speechText.length * 140) / Math.max(0.6, this.playbackRate)))
      );

      try {
        const utter = new SpeechSynthesisUtterance(item.speechText);
        utter.lang = targetLang;
        if (preferredVoice) utter.voice = preferredVoice;
        utter.rate = this.playbackRate;
        utter.pitch = 1.0;
        utter.onend = advance;
        utter.onerror = (ev) => {
          if (ev.error === 'canceled' || ev.error === 'interrupted') {
            clearTimeout(safetyTimer);
            return;
          }
          advance();
        };
        window.speechSynthesis.speak(utter);
      } catch {
        advance();
      }
    };

    speakAt(0);
    return true;
  }
}

export const speechService = new SpeechService();
export default speechService;
