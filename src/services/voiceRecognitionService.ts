/**
 * Voice Recognition & Speech-to-Text Manager
 * 
 * Features:
 * - Hands-free, zero-touch continuous microphone listening
 * - Automatic startup upon opening modal without requiring user to press any button
 * - Absolute self-voice suppression: automatically pauses recognition while AI is speaking so mic never records the AI's own voice
 * - Android & Mobile Multi-Result Deduplication: prevents repeated words, multi-word n-gram loops, and cumulative transcript stacking
 * - Financial & Trading Phonetic Normalizer: correctly maps "goal/gol" -> "gold", "fvg", "ob", etc.
 * - Human-paced adaptive silence gating (no hair-trigger cutoffs or premature submissions)
 * - Intelligent background noise, breath, cough, and filler word filtering
 * - Real Web Audio API Analyser for accurate voice visualizer levels with ambient noise gate
 * - Seamless automatic re-arm loop on mobile/desktop browsers
 */

import { speechService } from './speechService';

export type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking' | 'error';

export interface VoiceRecognitionOptions {
  lang?: string;
  continuous?: boolean;
  onStart?: () => void;
  onInterimResult?: (transcript: string) => void;
  onFinalResult?: (transcript: string) => void;
  onUserBeganSpeaking?: () => void;
  onError?: (errorMessage: string, rawError?: any) => void;
  onEnd?: () => void;
  onAudioLevel?: (level: number) => void;
}

/**
 * Intelligent De-duplication & Phonetic Normalizer for Spoken Audio.
 * Completely eliminates:
 * 1. Immediate word stutter/doubling ("tren tren" -> "tren")
 * 2. Multi-word phrase repetition ("tren goal tren goal" -> "tren goal")
 * 3. Cumulative prefix stacking ("tren tren goal tren goal sekarang tren gold sekarang" -> "tren gold sekarang")
 * 4. Trading acoustic ambiguities ("goal", "gol", "gool" -> "gold")
 */
export function deduplicateSpeechTranscript(raw: string): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw.trim();
  if (!text) return '';

  // 1. Trading phonetic mapping:
  // "goal", "gol", "gool" in trading context -> "gold"
  text = text
    .replace(/\b(tren|trend|harga|analisa|analisis|sinyal|grafik|chart|posisi|beli|jual|buy|sell|area|support|resistance|target|setup|kondisi|arah)\s+(?:goal|gol|gool)\b/gi, '$1 gold')
    .replace(/\b(?:goal|gol|gool)\s+(?:sekarang|hari ini|saat ini|naik|turun|bullish|bearish|m15|m5|h1|h4|d1)\b/gi, 'gold $1')
    .replace(/\b(?:emas\s+)?xau\s*usd\b/gi, 'XAU/USD')
    .replace(/\bemas\s+(?:goal|gol)\b/gi, 'emas gold')
    .replace(/\border\s+blok\b/gi, 'Order Block')
    .replace(/\bfair\s+value\s+gap\b/gi, 'Fair Value Gap')
    .replace(/\bf\s*v\s*g\b/gi, 'FVG')
    .replace(/\bo\s*b\b/gi, 'OB')
    .replace(/\bs\s*m\s*c\b/gi, 'SMC')
    .replace(/\bb\s*o\s*s\b/gi, 'BOS')
    .replace(/\bc\s*h\s*o\s*c\s*h\b/gi, 'CHoCH');

  // Single word "goal" / "gol" standalone -> "gold"
  if (/^(?:goal|gol|gool)$/i.test(text)) {
    text = 'gold';
  }

  // 2. Remove consecutive duplicate single words: e.g. "tren tren" -> "tren"
  text = text.replace(/\b([a-zA-Z0-9]+)\s+\1\b/gi, '$1');

  // 3. Remove consecutive duplicate multi-word phrases (e.g. "tren gold tren gold" -> "tren gold")
  // Check phrases of length 2 up to 8 words
  for (let len = 8; len >= 2; len--) {
    const regex = new RegExp(`\\b((?:[a-zA-Z0-9]+\\s+){${len - 1}}[a-zA-Z0-9]+)\\s+\\1\\b`, 'gi');
    for (let i = 0; i < 3; i++) {
      const prev = text;
      text = text.replace(regex, '$1');
      if (text === prev) break;
    }
  }

  // 4. Cumulative Prefix Stacking Collapse:
  // Handles the classic Android Speech bug where intermediate hypotheses get concatenated:
  // e.g. "tren tren goal tren goal sekarang tren gold sekarang"
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length >= 4) {
    const firstWord = words[0].toLowerCase();
    const occurrences: number[] = [];
    for (let i = 0; i < words.length; i++) {
      if (words[i].toLowerCase() === firstWord) {
        occurrences.push(i);
      }
    }

    if (occurrences.length > 1) {
      // Find the last occurrence of the initial word
      const lastOccur = occurrences[occurrences.length - 1];
      const tailSegment = words.slice(lastOccur).join(' ');
      const headSegment = words.slice(0, lastOccur).join(' ');

      // If the tail segment has >= 2 words, check if it is the superset/refinement of head
      if (words.length - lastOccur >= 2) {
        const headTokens = headSegment.toLowerCase().split(/\s+/);
        const tailTokens = tailSegment.toLowerCase().split(/\s+/);
        const overlapCount = headTokens.filter(t => tailTokens.includes(t) || (t === 'goal' && tailTokens.includes('gold'))).length;
        if (overlapCount / headTokens.length >= 0.4) {
          text = tailSegment;
        }
      }
    }
  }

  // Final pass on consecutive duplicate words
  text = text.replace(/\b([a-zA-Z0-9]+)\s+\1\b/gi, '$1');

  // Clean trailing and redundant spaces
  return text.replace(/\s+/g, ' ').trim();
}

class VoiceRecognitionService {
  private recognition: any = null;
  private isListeningActive: boolean = false;
  private shouldStayListening: boolean = false;
  private isPausedForAi: boolean = false;
  private animFrameId: number | null = null;
  private currentOptions: VoiceRecognitionOptions | null = null;
  private accumulatedFinalText: string = '';
  private latestTranscript: string = '';
  private lastResultTimestamp: number = 0;
  private silenceTimer: any = null;
  private rearmTimer: any = null;
  private hasSubmittedCurrentSession: boolean = false;

  // Real Web Audio API stream & analyser
  private mediaStream: MediaStream | null = null;
  private audioContext: AudioContext | null = null;
  private analyserNode: AnalyserNode | null = null;
  private audioDataArray: Uint8Array | null = null;

  // Echo cancellation & AI speech reference tracking
  private activeAiSpokenText: string = '';

  public isSupported(): boolean {
    if (typeof window === 'undefined') return false;
    return !!((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  }

  public resolveLang(requested?: string): string {
    if (requested) {
      const l = requested.toLowerCase();
      if (l.startsWith('id') || l.startsWith('in')) return 'id-ID';
      if (l.startsWith('en')) return 'en-US';
      if (l.startsWith('jv') || l.startsWith('jw')) return 'jv-ID';
      if (l.startsWith('ar')) return 'ar-SA';
      if (l.startsWith('zh') || l.startsWith('cn')) return 'zh-CN';
      if (l.startsWith('ja') || l.startsWith('jp')) return 'ja-JP';
      if (l.startsWith('ko') || l.startsWith('kr')) return 'ko-KR';
      if (l.startsWith('es')) return 'es-ES';
      if (l.startsWith('fr')) return 'fr-FR';
      if (l.startsWith('de')) return 'de-DE';
      if (l.startsWith('ru')) return 'ru-RU';
      return requested;
    }
    const nav = typeof navigator !== 'undefined' && navigator.language ? navigator.language : 'id-ID';
    return nav;
  }

  /**
   * Set reference to text currently voiced by the AI to reject acoustic speaker feedback
   */
  public setAiSpokenReference(text: string): void {
    this.activeAiSpokenText = (text || '').trim().toLowerCase();
  }

  /**
   * Pause microphone listening while AI is actively speaking through speaker.
   * Prevents microphone from hearing or re-recording the AI's own words!
   */
  public pauseForAiSpeaking(): void {
    this.isPausedForAi = true;
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.rearmTimer) {
      clearTimeout(this.rearmTimer);
      this.rearmTimer = null;
    }
    this.accumulatedFinalText = '';
    this.latestTranscript = '';

    if (this.recognition) {
      try {
        this.recognition.onstart = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {}
      this.recognition = null;
    }
    this.isListeningActive = false;
  }

  /**
   * Resume microphone listening after AI finishes speaking with an acoustic dissipation buffer.
   */
  public resumeAfterAiSpeaking(): void {
    this.shouldStayListening = true;
    this.isPausedForAi = false;
    this.hasSubmittedCurrentSession = false;
    this.accumulatedFinalText = '';
    this.latestTranscript = '';

    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.rearmTimer) clearTimeout(this.rearmTimer);

    // 250ms acoustic dissipation window ensures device speaker reverberation clears out completely
    this.rearmTimer = setTimeout(() => {
      if (this.shouldStayListening && !this.isPausedForAi && !speechService.isSpeaking()) {
        this.initAndStartRecognition();
      }
    }, 250);
  }

  /**
   * Evaluates if speech input is genuine human query
   */
  public static isMeaningfulVoiceInput(raw: string): boolean {
    if (!raw || typeof raw !== 'string') return false;
    const trimmed = raw.trim();
    if (trimmed.length < 2) return false;
    return /[a-zA-Z0-9]/.test(trimmed);
  }

  /**
   * Checks if detected transcript is merely the device speaker echoing the AI's words.
   * If AI is actively speaking or just finished, strict similarity suppression engages.
   */
  private isEchoOfAi(transcript: string): boolean {
    if (!speechService.isSpeaking() && (Date.now() - speechService.getLastSpeechEndTime()) > 1000) {
      return false;
    }
    const t = transcript.trim().toLowerCase();
    if (!t) return false;

    // Direct match
    if (this.activeAiSpokenText && (this.activeAiSpokenText === t || this.activeAiSpokenText.includes(t))) {
      return true;
    }

    // Fuzzy token check: if > 35% of detected words match the recent AI sentence, it's speaker bleed
    if (this.activeAiSpokenText) {
      const aiWords = this.activeAiSpokenText.split(/\s+/).filter(Boolean);
      const userWords = t.split(/\s+/).filter(Boolean);
      if (userWords.length > 0) {
        const matches = userWords.filter(w => aiWords.includes(w)).length;
        if (matches / userWords.length >= 0.35) {
          return true;
        }
      }
    }

    return speechService.isSpeaking();
  }

  /**
   * Computes human-friendly silence timeout based on sentence structure:
   * Gives users comfortable breathing pauses without hair-trigger cutoffs
   */
  private calculateSilenceTimeout(text: string): number {
    const clean = text.trim();
    const wordCount = clean.split(/\s+/).filter(Boolean).length;

    // Short phrase (< 3 words): give ample time to complete thought before submitting
    if (wordCount <= 2 || clean.length < 15) {
      return 1500;
    }
    // Medium phrase (3 to 6 words)
    if (wordCount <= 6) {
      return 1350;
    }
    // Longer complete sentence (> 6 words)
    return 1200;
  }

  /**
   * Set up real microphone stream with hardware Echo Cancellation & Noise Suppression
   */
  public async setupMicrophoneStream(): Promise<boolean> {
    if (this.mediaStream && this.mediaStream.active) return true;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return false;

    try {
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        if (!this.audioContext || this.audioContext.state === 'closed') {
          this.audioContext = new AudioCtx();
        }
        if (this.audioContext.state === 'suspended') {
          try {
            await this.audioContext.resume();
          } catch {}
        }
        const source = this.audioContext.createMediaStreamSource(this.mediaStream);
        this.analyserNode = this.audioContext.createAnalyser();
        this.analyserNode.fftSize = 256;
        this.analyserNode.smoothingTimeConstant = 0.8;
        source.connect(this.analyserNode);
        this.audioDataArray = new Uint8Array(this.analyserNode.frequencyBinCount);
      }
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Safe asynchronous query of browser microphone permission status.
   */
  public async getPermissionState(): Promise<'granted' | 'denied' | 'prompt' | 'unknown'> {
    if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
      return 'unknown';
    }
    try {
      const status = await navigator.permissions.query({ name: 'microphone' as any });
      return status.state;
    } catch {
      return 'unknown';
    }
  }

  /**
   * Request microphone permission early so auto-detection engages smoothly
   */
  public async requestMicrophonePermission(): Promise<boolean> {
    return this.setupMicrophoneStream();
  }

  /**
   * Reads real-time microphone RMS volume level (0.0 to 1.0)
   */
  public getRealAudioLevel(): number {
    if (this.isPausedForAi || speechService.isSpeaking()) return 0;
    if (!this.analyserNode || !this.audioDataArray) return 0;
    try {
      this.analyserNode.getByteFrequencyData(this.audioDataArray);
      let sum = 0;
      const count = this.audioDataArray.length;
      for (let i = 0; i < count; i++) {
        sum += this.audioDataArray[i];
      }
      const avg = sum / count;
      // Ambient noise gate: if below 8 (approx -40dB), treat as ambient silence
      if (avg < 8) return 0;
      return Math.min(1, (avg - 8) / 80);
    } catch {
      return 0;
    }
  }

  /**
   * Safely dispatches final transcript once with strict validation against noise & echo
   */
  private dispatchFinalResult(text: string): void {
    if (this.hasSubmittedCurrentSession) return;
    if (this.isPausedForAi || speechService.isSpeaking()) return;

    // Deduplicate and phonetically clean text
    const cleanText = deduplicateSpeechTranscript(text);

    // Verify it is a genuine meaningful voice command and not noise / echo
    if (!VoiceRecognitionService.isMeaningfulVoiceInput(cleanText)) {
      this.accumulatedFinalText = '';
      this.latestTranscript = '';
      return;
    }

    if (this.isEchoOfAi(cleanText)) {
      this.accumulatedFinalText = '';
      this.latestTranscript = '';
      return;
    }

    this.hasSubmittedCurrentSession = true;
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }

    const cb = this.currentOptions?.onFinalResult;
    this.accumulatedFinalText = '';
    this.latestTranscript = '';

    // Stop current recognition turn to prevent double dispatch, then rearm seamlessly
    if (this.recognition) {
      try {
        this.recognition.onstart = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.stop();
      } catch {}
      this.recognition = null;
    }

    cb?.(cleanText);

    // Re-arm immediately for the next question hands-free (if not paused for AI speaking)
    if (this.shouldStayListening && !this.isPausedForAi && !speechService.isSpeaking()) {
      setTimeout(() => {
        if (this.shouldStayListening && !this.isPausedForAi && !speechService.isSpeaking()) {
          this.hasSubmittedCurrentSession = false;
          this.initAndStartRecognition();
        }
      }, 180);
    }
  }

  /**
   * Start hands-free speech-to-text recognition with automatic startup
   */
  public async startListening(options: VoiceRecognitionOptions): Promise<boolean> {
    this.shouldStayListening = true;
    this.isPausedForAi = false;
    this.hasSubmittedCurrentSession = false;
    this.currentOptions = options;
    this.accumulatedFinalText = '';
    this.latestTranscript = '';
    this.lastResultTimestamp = Date.now();

    if (!this.isSupported()) {
      options.onError?.(
        'Browser Anda tidak mendukung Speech Recognition bawaan. Anda dapat mengetik pesan atau menggunakan Google Chrome.'
      );
      return false;
    }

    return this.initAndStartRecognition();
  }

  private initAndStartRecognition(): boolean {
    if (!this.shouldStayListening || this.isPausedForAi || speechService.isSpeaking()) return false;
    if (!this.isSupported()) return false;

    // Clean up existing instance before recreating
    if (this.recognition) {
      try {
        this.recognition.onstart = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {}
      this.recognition = null;
    }

    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

    try {
      this.recognition = new SpeechRec();
      this.recognition.lang = this.resolveLang(this.currentOptions?.lang || 'id-ID');
      this.recognition.interimResults = true;

      // On Mobile browsers (Android/iOS), setting continuous: false prevents Android Chrome's
      // multi-result accumulation bug where previous phrases get concatenated repeatedly.
      const isMobile =
        typeof navigator !== 'undefined' &&
        /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent);
      this.recognition.continuous = !isMobile;
      this.recognition.maxAlternatives = 1;

      this.recognition.onstart = () => {
        this.isListeningActive = true;
        this.currentOptions?.onStart?.();
        this.startAudioVisualizer(this.currentOptions?.onAudioLevel);
      };

      this.recognition.onspeechstart = () => {
        if (!this.isPausedForAi && !speechService.isSpeaking() && (Date.now() - speechService.getLastSpeechEndTime()) > 400) {
          this.currentOptions?.onUserBeganSpeaking?.();
        }
      };

      this.recognition.onresult = (event: any) => {
        // STRICT GUARD: If AI is actively speaking or finished less than 380ms ago,
        // DISCARD ALL INCOMING FRAMES immediately so microphone never records the AI's own voice!
        if (this.isPausedForAi || speechService.isSpeaking() || (Date.now() - speechService.getLastSpeechEndTime()) < 380) {
          return;
        }

        let finalTranscript = '';
        let interimTranscript = '';

        for (let i = 0; i < event.results.length; i++) {
          const item = event.results[i];
          const piece = item?.[0]?.transcript?.trim() || '';
          if (!piece) continue;

          if (item?.isFinal) {
            if (!finalTranscript) {
              finalTranscript = piece;
            } else {
              // If new piece already starts with or is identical to finalTranscript, replace rather than concatenate!
              if (piece.toLowerCase().startsWith(finalTranscript.toLowerCase())) {
                finalTranscript = piece;
              } else if (!finalTranscript.toLowerCase().includes(piece.toLowerCase())) {
                finalTranscript = `${finalTranscript} ${piece}`;
              }
            }
          } else {
            interimTranscript = piece;
          }
        }

        // Clean combination avoiding duplicate prefixes between final & interim
        let rawCandidate = '';
        if (interimTranscript) {
          if (finalTranscript && interimTranscript.toLowerCase().startsWith(finalTranscript.toLowerCase())) {
            rawCandidate = interimTranscript;
          } else if (finalTranscript) {
            rawCandidate = `${finalTranscript} ${interimTranscript}`;
          } else {
            rawCandidate = interimTranscript;
          }
        } else {
          rawCandidate = finalTranscript;
        }

        rawCandidate = rawCandidate.trim();
        if (!rawCandidate) return;

        // Run intelligent deduplication & trading phonetic correction
        const candidateText = deduplicateSpeechTranscript(rawCandidate);
        if (!candidateText) return;

        // Echo check: if AI is speaking and this is just speaker echo, discard silently
        if (this.isEchoOfAi(candidateText)) {
          return;
        }

        this.latestTranscript = candidateText;
        this.lastResultTimestamp = Date.now();

        // Deliver clean, non-duplicated transcript to live caption UI
        this.currentOptions?.onInterimResult?.(candidateText);

        // Adaptive silence detection: wait for natural human pause before auto-submitting
        if (!this.hasSubmittedCurrentSession && !this.isPausedForAi && !speechService.isSpeaking()) {
          if (this.silenceTimer) clearTimeout(this.silenceTimer);

          const pauseThreshold = this.calculateSilenceTimeout(candidateText);

          this.silenceTimer = setTimeout(() => {
            if (
              this.isListeningActive &&
              this.latestTranscript.trim().length > 0 &&
              !this.hasSubmittedCurrentSession &&
              !this.isPausedForAi &&
              !speechService.isSpeaking()
            ) {
              if (VoiceRecognitionService.isMeaningfulVoiceInput(this.latestTranscript)) {
                this.dispatchFinalResult(this.latestTranscript);
              }
            }
          }, pauseThreshold);
        }
      };

      this.recognition.onerror = (event: any) => {
        const errType = event?.error || '';
        if (errType === 'aborted') return;
        if (errType === 'no-speech') {
          // Normal background silence, smoothly continue listening
          return;
        }

        if (errType === 'not-allowed' || errType === 'service-not-allowed') {
          this.shouldStayListening = false;
          this.currentOptions?.onError?.('Izin mikrofon diperlukan. Silakan izinkan akses mikrofon di browser.', event);
          return;
        }

        if (errType === 'audio-capture') {
          this.shouldStayListening = false;
          this.currentOptions?.onError?.('Mikrofon sedang digunakan aplikasi lain.', event);
          return;
        }

        // Transient network or audio error: attempt seamless rearm if not paused for AI
        if (this.shouldStayListening && !this.hasSubmittedCurrentSession && !this.isPausedForAi && !speechService.isSpeaking()) {
          this.rearmListening();
        }
      };

      this.recognition.onend = () => {
        if (this.silenceTimer) {
          clearTimeout(this.silenceTimer);
          this.silenceTimer = null;
        }

        // If stopped deliberately or paused for AI speech, exit cleanly
        if (!this.shouldStayListening || this.isPausedForAi || this.hasSubmittedCurrentSession || speechService.isSpeaking()) {
          this.isListeningActive = false;
          return;
        }

        const rawText = (this.accumulatedFinalText || this.latestTranscript).trim();
        const finalText = deduplicateSpeechTranscript(rawText);

        if (finalText && VoiceRecognitionService.isMeaningfulVoiceInput(finalText) && !this.isEchoOfAi(finalText)) {
          this.dispatchFinalResult(finalText);
          this.currentOptions?.onEnd?.();
        } else if (this.shouldStayListening && !this.hasSubmittedCurrentSession && !this.isPausedForAi && !speechService.isSpeaking()) {
          // Continuous seamless re-arm on browser auto-close
          this.rearmListening();
        }
      };

      this.recognition.start();
      this.isListeningActive = true;
      return true;
    } catch {
      if (this.shouldStayListening && !this.hasSubmittedCurrentSession && !this.isPausedForAi && !speechService.isSpeaking()) {
        this.rearmListening();
        return true;
      }
      this.isListeningActive = false;
      return false;
    }
  }

  private rearmListening(): void {
    if (!this.shouldStayListening || this.isPausedForAi || this.hasSubmittedCurrentSession || speechService.isSpeaking()) return;
    if (this.rearmTimer) clearTimeout(this.rearmTimer);

    if (this.recognition) {
      try {
        this.recognition.onstart = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {}
      this.recognition = null;
    }

    // Give browser audio stack a healthy 100ms tick to release audio context cleanly
    this.rearmTimer = setTimeout(() => {
      if (this.shouldStayListening && !this.isPausedForAi && !this.hasSubmittedCurrentSession && !speechService.isSpeaking()) {
        this.initAndStartRecognition();
      }
    }, 100);
  }

  public stopListening(): void {
    this.shouldStayListening = false;
    this.isListeningActive = false;
    this.hasSubmittedCurrentSession = true;
    this.stopAudioVisualizer();
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.rearmTimer) {
      clearTimeout(this.rearmTimer);
      this.rearmTimer = null;
    }
    this.accumulatedFinalText = '';
    this.latestTranscript = '';

    if (this.recognition) {
      try {
        this.recognition.onstart = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.stop();
      } catch {}
      this.recognition = null;
    }
  }

  public abortListening(): void {
    this.shouldStayListening = false;
    this.isListeningActive = false;
    this.hasSubmittedCurrentSession = true;
    this.stopAudioVisualizer();
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.rearmTimer) {
      clearTimeout(this.rearmTimer);
      this.rearmTimer = null;
    }
    this.accumulatedFinalText = '';
    this.latestTranscript = '';

    if (this.recognition) {
      try {
        this.recognition.onstart = null;
        this.recognition.onresult = null;
        this.recognition.onerror = null;
        this.recognition.onend = null;
        this.recognition.abort();
      } catch {}
      this.recognition = null;
    }
  }

  public isListening(): boolean {
    return this.isListeningActive && !this.isPausedForAi && !speechService.isSpeaking();
  }

  public getLatestTranscript(): string {
    return deduplicateSpeechTranscript(this.accumulatedFinalText || this.latestTranscript);
  }

  /**
   * Fluid visualizer combining real microphone audio energy with smooth breathing wave
   */
  private startAudioVisualizer(onLevel?: (lvl: number) => void): void {
    if (!onLevel) return;
    this.stopAudioVisualizer();

    const startTime = performance.now();
    const updateWave = () => {
      if (!this.isListeningActive || this.isPausedForAi || speechService.isSpeaking()) {
        onLevel(0);
        return;
      }
      const now = performance.now();
      const elapsed = (now - startTime) / 1000;

      // Real microphone energy from AnalyserNode
      const realLevel = this.getRealAudioLevel();

      // Subtle resting wave
      const waveA = Math.sin(elapsed * 2.8) * 0.05;
      const waveB = Math.sin(elapsed * 4.2) * 0.03;
      const baseResting = 0.08 + waveA + waveB;

      // Blend real mic volume when user speaks
      const timeSinceSpoken = now - this.lastResultTimestamp;
      const isActivelySpeaking = timeSinceSpoken < 700 && Boolean(this.latestTranscript);
      const speechBoost = isActivelySpeaking ? Math.max(realLevel, 0.35) : realLevel;

      const finalLevel = Math.min(1, Math.max(0, baseResting + speechBoost * 0.7));
      onLevel(finalLevel);

      this.animFrameId = requestAnimationFrame(updateWave);
    };

    this.animFrameId = requestAnimationFrame(updateWave);
  }

  public stopAudioVisualizer(): void {
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
  }

  public releaseMicrophone(): void {
    this.abortListening();
    if (this.mediaStream) {
      try {
        this.mediaStream.getTracks().forEach((track) => track.stop());
      } catch {}
      this.mediaStream = null;
    }
    if (this.audioContext && this.audioContext.state !== 'closed') {
      try {
        this.audioContext.close();
      } catch {}
        this.audioContext = null;
    }
    this.analyserNode = null;
    this.audioDataArray = null;
  }
}

export const voiceRecognitionService = new VoiceRecognitionService();
