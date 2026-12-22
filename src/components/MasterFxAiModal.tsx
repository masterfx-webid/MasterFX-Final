import React, { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Send,
  X,
  RotateCcw,
  Copy,
  Check,
  AlertCircle,
  Volume2,
  VolumeX,
  Mic,
  MicOff,
  MessageSquare,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Settings,
} from 'lucide-react';
import { Candle, SymbolInfo, EconomicEvent, NewsArticleSummary, SmcCalculatedOutput, SmcMtfSettings } from '../types';
import { prexzyAiService, ChatMessage, AppMarketContext } from '../services/prexzyAiService';
import {
  aiConfigService,
  MASTERFX_PREXZY_MODELS,
  normalizeMasterfxModelId,
} from '../services/aiConfigService';
import { speechService } from '../services/speechService';
import { voiceRecognitionService, VoiceState } from '../services/voiceRecognitionService';
import { MasterFxBrandLogo } from './MasterFxBrandLogo';
import { AiBrandIcon } from './AiBrandIcon';
import { AnimeSingleAssistantVisualizer } from './AnimeSingleAssistantVisualizer';
import { VoiceSpeedDropdown } from './VoiceSpeedDropdown';
import { journalService } from '../services/journalService';
import { BTN_ACTIVE_FINTECH, BTN_TAB_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import { parseAiExecutionPlan, ParsedAiExecutionPlan } from '../utils/aiExecutionPlanParser';

export interface MasterFxAiModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentSymbol: SymbolInfo;
  livePrice: number | null;
  dayOpenPrice?: number | null;
  granularity: number;
  candles: Candle[];
  smcData?: SmcCalculatedOutput;
  smcSettings?: SmcMtfSettings;
  newsHeadlines?: NewsArticleSummary[];
  upcomingEvents?: EconomicEvent[];
  activeTab?: string;
  externalMessages?: ChatMessage[];
  onUpdateExternalMessages?: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  onApplyAiExecutionPlan?: (symbolId: string, plan: ParsedAiExecutionPlan) => void;
  onClearAiExecutionPlan?: (symbolId: string) => void;
  onOpenAiSettings?: () => void;
}

const ANTHROPIC_STAR_RAYS = [0, 45, 90, 135, 180, 225, 270, 315] as const;

const AnthropicThinkingIndicator: React.FC<{
  size?: 'xs' | 'sm' | 'md';
  showDots?: boolean;
  className?: string;
}> = ({ size = 'md', showDots = true, className = '' }) => {
  const starSize = size === 'xs' ? 14 : size === 'sm' ? 16 : 22;
  const dotSize = size === 'sm' ? 'w-[4.5px] h-[4.5px]' : 'w-[5px] h-[5px]';

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="AI sedang memproses"
      className={`inline-flex items-center justify-center gap-2 select-none ${className}`}
    >
      <svg
        width={starSize}
        height={starSize}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="mfx-anthropic-star shrink-0 text-[#ea580c] dark:text-[#fb923c]"
      >
        {ANTHROPIC_STAR_RAYS.map((angle, idx) => (
          <rect
            key={angle}
            x="10.85"
            y="2.2"
            width="2.3"
            height={idx % 2 === 0 ? '6.4' : '5.2'}
            rx="1.15"
            fill="currentColor"
            transform={`rotate(${angle} 12 12)`}
            className="mfx-anthropic-ray"
            style={{ animationDelay: `${idx * 110}ms` }}
          />
        ))}
        <circle cx="12" cy="12" r="2.2" fill="currentColor" opacity="0.9" />
      </svg>
      {showDots && (
        <span className="inline-flex items-center gap-[4px]" aria-hidden="true">
          <span
            className={`mfx-anthropic-dot ${dotSize} bg-[#ea580c] dark:bg-[#fb923c]`}
            style={{ animationDelay: '0ms' }}
          />
          <span
            className={`mfx-anthropic-dot ${dotSize} bg-[#ea580c] dark:bg-[#fb923c]`}
            style={{ animationDelay: '180ms' }}
          />
          <span
            className={`mfx-anthropic-dot ${dotSize} bg-[#ea580c] dark:bg-[#fb923c]`}
            style={{ animationDelay: '360ms' }}
          />
        </span>
      )}
    </div>
  );
};

export const MasterFxAiModal: React.FC<MasterFxAiModalProps> = ({
  isOpen,
  onClose,
  currentSymbol,
  livePrice,
  dayOpenPrice,
  granularity,
  candles,
  smcData,
  smcSettings,
  newsHeadlines,
  upcomingEvents,
  activeTab,
  externalMessages,
  onUpdateExternalMessages,
  onApplyAiExecutionPlan,
  onClearAiExecutionPlan,
  onOpenAiSettings,
}) => {
  const symDisplay = currentSymbol.code;
  const currentPrice = livePrice || currentSymbol.defaultPrice || 100;
  const [aiEngineCfg, setAiEngineCfg] = useState(() => aiConfigService.getState());
  useEffect(() => {
    return aiConfigService.subscribe(() => {
      setAiEngineCfg({ ...aiConfigService.getState() });
    });
  }, []);
  const masterfxCatalog =
    aiEngineCfg.masterfxModels && aiEngineCfg.masterfxModels.length > 0
      ? aiEngineCfg.masterfxModels
      : MASTERFX_PREXZY_MODELS;
  const activeMasterfxModelObj =
    masterfxCatalog.find(
      (m) => m.id === normalizeMasterfxModelId(aiEngineCfg.masterfxModel)
    ) || masterfxCatalog[0];
  const activeMasterfxModelName = activeMasterfxModelObj?.name || 'Google Gemini';
  const activeModelHealth = activeMasterfxModelObj
    ? aiEngineCfg.modelHealth[`masterfx:${activeMasterfxModelObj.id}`]
    : undefined;
  const isActiveModelOnline = activeModelHealth?.status === 'ok';
  const isActiveModelOffline = activeModelHealth?.status === 'error';

  // Track active symbol ID to detect pair switches immediately
  const lastSymbolIdRef = useRef<string>(currentSymbol.id);

  // Chat messages scoped per-symbol
  const [localMessages, setLocalMessages] = useState<ChatMessage[]>(() => {
    try {
      const symbolKey = `masterfx_ai_chat_${currentSymbol.id}`;
      const saved = sessionStorage.getItem(symbolKey) || sessionStorage.getItem(`master_scalping_ai_chat_${currentSymbol.id}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return parsed.map((m) => ({
            ...m,
            timestamp: new Date(m.timestamp),
          }));
        }
      }
    } catch {
      // ignore
    }
    return [];
  });

  const messages = externalMessages !== undefined ? externalMessages : localMessages;
  const setMessages = onUpdateExternalMessages !== undefined ? onUpdateExternalMessages : setLocalMessages;

  const traderName = 'Master';

  // View mode in the center: 'anime' for anime visualizer, 'history' for discussion transcript in center
  const [centerMode, setCenterMode] = useState<'anime' | 'history'>('anime');
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);
  const [isMicMuted, setIsMicMuted] = useState<boolean>(false);
  const [inputMessage, setInputMessage] = useState<string>('');
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const isLoadingRef = useRef<boolean>(false);
  useEffect(() => {
    isLoadingRef.current = isLoading;
  }, [isLoading]);

  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isSpeakingActive, setIsSpeakingActive] = useState<boolean>(() => speechService.isSpeaking());

  // Voice Assistant states - initialized to listening when open or speaking from speechService
  const [voiceState, setVoiceState] = useState<VoiceState>(() => {
    if (speechService.isSpeaking()) return 'speaking';
    if (isOpen) return 'listening';
    return 'listening';
  });
  const [transcribedText, setTranscribedText] = useState<string>('');
  const [currentAiSentence, setCurrentAiSentence] = useState<string>(() => speechService.getCurrentSentence());
  const [audioLevel, setAudioLevel] = useState<number>(0);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const historyContainerRef = useRef<HTMLDivElement | null>(null);
  const prevHistoryMsgCountRef = useRef<number>(0);
  const [historyScrollState, setHistoryScrollState] = useState<{ canUp: boolean; canDown: boolean }>({
    canUp: false,
    canDown: false,
  });
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const activeAbortCtrl = useRef<AbortController | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const lastScrollTime = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const isMicMutedRef = useRef<boolean>(isMicMuted);
  const startVoiceListeningRef = useRef<() => void>(() => {});

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextH = Math.min(Math.max(el.scrollHeight, 36), 120);
    el.style.height = `${nextH}px`;
  }, [inputMessage]);

  useEffect(() => {
    isMicMutedRef.current = isMicMuted;
  }, [isMicMuted]);

  // Subscribe to speech synthesis state & live subtitle captions
  useEffect(() => {
    const unsubSpeaking = speechService.subscribe((isSpeaking) => {
      setIsSpeakingActive(isSpeaking);
      if (isSpeaking) {
        setVoiceState('speaking');
        const sentence = speechService.getCurrentSentence();
        setCurrentAiSentence(sentence);
        voiceRecognitionService.setAiSpokenReference(sentence);
        // CRITICAL: Stop/pause microphone while AI is speaking through speaker
        // to guarantee the microphone NEVER records the AI's own voice!
        voiceRecognitionService.pauseForAiSpeaking();
      } else {
        voiceRecognitionService.setAiSpokenReference('');
        if (voiceStateRef.current === 'speaking' || voiceStateRef.current === 'thinking') {
          // When speech finishes, smoothly return to listening hands-free if modal is open and not muted
          if (isOpen && !isMicMutedRef.current && isMountedRef.current) {
            setTranscribedText('');
            setVoiceState('listening');
            setCurrentAiSentence('');
            // Resume microphone cleanly after acoustic dissipation buffer
            voiceRecognitionService.resumeAfterAiSpeaking();
            startVoiceListeningRef.current();
          } else {
            setVoiceState('idle');
            setCurrentAiSentence('');
          }
        }
      }
    });

    const unsubSentence = speechService.onSentence((sentence) => {
      if (isMountedRef.current) {
        setCurrentAiSentence(sentence);
        voiceRecognitionService.setAiSpokenReference(sentence);
        if (sentence && speechService.isSpeaking()) {
          setVoiceState('speaking');
        }
      }
    });

    return () => {
      unsubSpeaking();
      unsubSentence();
    };
  }, [isOpen]);

  // Cleanup on unmount - leaves speechService playing in background per user requirement
  useEffect(() => {
    return () => {
      isMountedRef.current = false;
      if (activeAbortCtrl.current) {
        try { activeAbortCtrl.current.abort(); } catch {}
      }
      // Note: Do NOT stop speechService here. Mentor Trading MasterFX remains active in background.
      voiceRecognitionService.abortListening();
      voiceRecognitionService.releaseMicrophone();
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
    };
  }, []);

  // Switch chat session immediately when currentSymbol changes
  useEffect(() => {
    if (lastSymbolIdRef.current !== currentSymbol.id) {
      lastSymbolIdRef.current = currentSymbol.id;

      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      speechService.stop();
      voiceRecognitionService.abortListening();
      if (activeAbortCtrl.current) {
        activeAbortCtrl.current.abort();
      }
      setIsLoading(false);
      setErrorNotice(null);
      setVoiceState('idle');
      setTranscribedText('');
      setCurrentAiSentence('');

      const symbolKey = `masterfx_ai_chat_${currentSymbol.id}`;
      try {
        const saved = sessionStorage.getItem(symbolKey) || sessionStorage.getItem(`master_scalping_ai_chat_${currentSymbol.id}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            setMessages(
              parsed.map((m) => ({
                ...m,
                timestamp: new Date(m.timestamp),
              }))
            );
            return;
          }
        }
      } catch {
        // ignore
      }
      setMessages([]);
    }
  }, [currentSymbol.id, setMessages]);

  // Persist session messages strictly scoped to the active symbol
  useEffect(() => {
    const symbolKey = `masterfx_ai_chat_${currentSymbol.id}`;
    try {
      if (messages.length > 0) {
        sessionStorage.setItem(symbolKey, JSON.stringify(messages.slice(-20)));
      } else {
        sessionStorage.removeItem(symbolKey);
      }
    } catch {
      // ignore
    }
  }, [messages, currentSymbol.id]);

  const updateHistoryScrollState = useCallback(() => {
    const el = historyContainerRef.current;
    if (!el) return;
    const canUp = el.scrollTop > 8;
    const canDown = el.scrollHeight - el.scrollTop - el.clientHeight > 8;
    setHistoryScrollState((prev) =>
      prev.canUp === canUp && prev.canDown === canDown ? prev : { canUp, canDown }
    );
  }, []);

  const scrollToLatestResponse = useCallback(
    (behavior: ScrollBehavior = 'auto') => {
      const el = historyContainerRef.current;
      if (!el) return;
      const items = el.querySelectorAll<HTMLElement>('[data-history-msg="true"]');
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      if (items.length === 0) {
        el.scrollTo({ top: maxScroll, behavior });
        requestAnimationFrame(updateHistoryScrollState);
        return;
      }
      const lastItem = items[items.length - 1];
      const containerRect = el.getBoundingClientRect();
      const itemRect = lastItem.getBoundingClientRect();
      const itemTop = Math.max(0, itemRect.top - containerRect.top + el.scrollTop - 8);
      // Show the whole latest response from its top if tall, or bottom-aligned if it fits
      const targetTop = Math.min(maxScroll, itemTop);
      el.scrollTo({ top: targetTop, behavior });
      requestAnimationFrame(updateHistoryScrollState);
    },
    [updateHistoryScrollState]
  );

  const handleHistoryContainerRef = useCallback(
    (node: HTMLDivElement | null) => {
      historyContainerRef.current = node;
      if (node) {
        prevHistoryMsgCountRef.current = messages.length;
        // Jump immediately upon mount (after AnimatePresence mounts the history view)
        scrollToLatestResponse('auto');
        requestAnimationFrame(() => {
          scrollToLatestResponse('auto');
        });
      }
    },
    [messages.length, scrollToLatestResponse]
  );

  const scrollHistoryStep = useCallback(
    (direction: 'up' | 'down') => {
      const el = historyContainerRef.current;
      if (!el) return;
      const containerRect = el.getBoundingClientRect();
      const items = Array.from(el.querySelectorAll('[data-history-msg="true"]')) as HTMLElement[];
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      const stops = items.map((item) =>
        Math.max(0, item.getBoundingClientRect().top - containerRect.top + el.scrollTop - 8)
      );

      if (direction === 'up') {
        const prevStop = [...stops].reverse().find((top) => top < el.scrollTop - 16);
        el.scrollTo({ top: prevStop !== undefined ? prevStop : 0, behavior: 'smooth' });
      } else {
        const nextStop = stops.find((top) => top > el.scrollTop + 16 && top <= maxScroll - 8);
        el.scrollTo({ top: nextStop !== undefined ? nextStop : maxScroll, behavior: 'smooth' });
      }
    },
    []
  );

  // Follow new messages when history is already open near the bottom
  useEffect(() => {
    if (!isOpen || centerMode !== 'history') return;
    const el = historyContainerRef.current;
    if (!el) return;

    const isNewMessage = messages.length > prevHistoryMsgCountRef.current;
    prevHistoryMsgCountRef.current = messages.length;
    const isNearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;

    if (messages.length > 0 && (isNewMessage || (isLoading && isNearBottom))) {
      const now = performance.now();
      if (now - lastScrollTime.current > 75 || isNewMessage) {
        lastScrollTime.current = now;
        scrollToLatestResponse('smooth');
      }
    } else {
      requestAnimationFrame(updateHistoryScrollState);
    }
  }, [messages, isOpen, isLoading, centerMode, scrollToLatestResponse, updateHistoryScrollState]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showResetConfirm) {
          setShowResetConfirm(false);
          return;
        }
        voiceRecognitionService.abortListening();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, showResetConfirm, onClose]);

  // Clear chat history for the active symbol
  const handleClearHistory = useCallback(() => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    speechService.stop();
    voiceRecognitionService.abortListening();
    setMessages([]);
    setErrorNotice(null);
    setVoiceState('idle');
    setTranscribedText('');
    setCurrentAiSentence('');
    try {
      const symbolKey = `masterfx_ai_chat_${currentSymbol.id}`;
      sessionStorage.removeItem(symbolKey);
      sessionStorage.removeItem(`master_scalping_ai_chat_${currentSymbol.id}`);
    } catch {
      // ignore
    }
    onClearAiExecutionPlan?.(currentSymbol.id);
  }, [currentSymbol.id, setMessages, onClearAiExecutionPlan]);

  // Copy text to clipboard
  const handleCopy = useCallback((id: string, text: string) => {
    try {
      navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // ignore
    }
  }, []);

  // Text-to-speech reading for assistant messages
  const handleSpeakText = useCallback((text: string) => {
    speechService.prime();
    if (speechService.isSpeaking()) {
      speechService.stop();
      setIsSpeakingActive(false);
      if (isOpen && !isMicMutedRef.current) {
        setTranscribedText('');
        setVoiceState('listening');
        setCurrentAiSentence('');
        voiceRecognitionService.resumeAfterAiSpeaking();
        startVoiceListeningRef.current();
      } else {
        setVoiceState('idle');
        setCurrentAiSentence('');
      }
      return;
    }
    voiceRecognitionService.pauseForAiSpeaking();
    setVoiceState('speaking');
    setIsSpeakingActive(true);
    speechService.speak(text, 'auto', () => {
      if (isOpen && !isMicMutedRef.current) {
        setTranscribedText('');
        setVoiceState('listening');
        setCurrentAiSentence('');
        voiceRecognitionService.resumeAfterAiSpeaking();
        startVoiceListeningRef.current();
      } else {
        setVoiceState('idle');
        setCurrentAiSentence('');
      }
    });
  }, [isOpen]);

  // Immediate send message with INSTANT ChatGPT-style replacement & auto speech
  const handleSendMessage = useCallback(
    async (textToSend?: string) => {
      speechService.prime();
      // Instantly abort any ongoing speech and typewriter
      speechService.stop();
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }

      const query = (textToSend !== undefined ? textToSend : inputMessage).trim();
      if (!query) return;

      // Prime audio playback synchronously on user gesture so subsequent speech is never blocked by mobile browser
      speechService.prime();

      // Immediately cancel any in-flight backend request so the new question takes over instantly
      if (activeAbortCtrl.current) {
        activeAbortCtrl.current.abort();
      }
      activeAbortCtrl.current = new AbortController();

      const userMsg: ChatMessage = {
        id: `user-${Date.now()}`,
        role: 'user',
        content: query,
        timestamp: new Date(),
      };

      const placeholderId = `assistant-${Date.now()}`;
      const placeholderAiMsg: ChatMessage = {
        id: placeholderId,
        role: 'assistant',
        content: '',
        displayedContent: '',
        isTyping: true,
        timestamp: new Date(),
        service: `Mentor Trading MasterFX (${activeMasterfxModelName})`,
      };

      // "ketika baru merespon lalu ada printah lagi maka akan langsung berganti yang baru":
      // If the last assistant message was still typing/responding, replace it directly with the new response!
      setMessages((prev) => {
        const lastIdx = prev.length - 1;
        if (lastIdx >= 0 && prev[lastIdx].role === 'assistant' && (prev[lastIdx].isTyping || isLoadingRef.current)) {
          // Drop the interrupted assistant message & its prior question so the new one takes over immediately!
          const base = prev.slice(0, Math.max(0, lastIdx - 1));
          return [...base, userMsg, placeholderAiMsg];
        }
        return [...prev, userMsg, placeholderAiMsg];
      });

      setInputMessage('');
      setIsLoading(true);
      setErrorNotice(null);
      setVoiceState('thinking');
      setCurrentAiSentence('');
      setTranscribedText(query);
      voiceRecognitionService.pauseForAiSpeaking();

      const lastCandleClose = candles && candles.length > 0 ? candles[candles.length - 1].close : null;
      const currentPrice =
        livePrice && livePrice > 0
          ? livePrice
          : lastCandleClose && lastCandleClose > 0
            ? lastCandleClose
            : currentSymbol.defaultPrice || 100;
      const journalSnapshot = journalService.getSnapshot();
      const context: AppMarketContext = {
        currentSymbol,
        livePrice: currentPrice,
        dayOpenPrice,
        granularity,
        candles,
        smcData,
        smcSettings,
        newsHeadlines,
        upcomingEvents,
        journalData: journalSnapshot,
        activeTab,
        userName: traderName,
        userFullName: traderName,
      };

      const targetSymbolId = currentSymbol.id;
      const targetSymbolDecimals = currentSymbol.decimals;
      const targetSymbolCode = currentSymbol.code;

      const reqSignal = activeAbortCtrl.current.signal;

      try {
        const response = await prexzyAiService.sendChatMessage(
          query,
          context,
          messages,
          reqSignal
        );

        if (reqSignal.aborted || lastSymbolIdRef.current !== targetSymbolId) {
          return;
        }

        const fullResponse = response.response;

        // Pre-download ALL TTS audio chunks while keeping the loading state active,
        // so playback starts smoothly with zero mid-response pauses.
        const preparedSpeech = await speechService.prepareSpeech(
          fullResponse,
          'auto',
          reqSignal
        );

        if (reqSignal.aborted || lastSymbolIdRef.current !== targetSymbolId) {
          return;
        }

        const parsedPlan = parseAiExecutionPlan(fullResponse, {
          referencePrice: currentPrice,
          decimals: targetSymbolDecimals,
          symbolCode: targetSymbolCode,
        });
        if (parsedPlan && parsedPlan.levels.length > 0) {
          onApplyAiExecutionPlan?.(targetSymbolId, parsedPlan);
        }

        const onSpeechFinish = () => {
          if (isOpen && !isMicMutedRef.current && isMountedRef.current) {
            setTranscribedText('');
            setVoiceState('listening');
            setCurrentAiSentence('');
            voiceRecognitionService.resumeAfterAiSpeaking();
            startVoiceListeningRef.current();
          } else {
            setVoiceState('idle');
            setCurrentAiSentence('');
          }
        };

        if (animFrameRef.current) {
          cancelAnimationFrame(animFrameRef.current);
          animFrameRef.current = null;
        }

        // 0ms DIRECT DATA DELIVERY: text and every audio chunk are now fully ready
        setMessages((prev) =>
          prev.map((m) =>
            m.id === placeholderId
              ? {
                  ...m,
                  content: fullResponse,
                  displayedContent: fullResponse,
                  isTyping: false,
                  service: response.service,
                  model: response.model,
                }
              : m
          )
        );
        setIsLoading(false);

        const spoken = speechService.playPrepared(preparedSpeech, onSpeechFinish);
        if (spoken) {
          setVoiceState('speaking');
        } else {
          onSpeechFinish();
        }

        // Immediate subtitle sync for anime assistant at 0ms
        const activeSentence =
          preparedSpeech?.chunks[0]?.displayText ||
          speechService.getCurrentSentence() ||
          fullResponse.split(/(?<=[.!?\n])\s+/)[0]?.trim() ||
          '';
        if (activeSentence) {
          setCurrentAiSentence(activeSentence);
        }

        setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 0);
      } catch (err: any) {
        if (err.name === 'AbortError') {
          return;
        }
        const msg = err.message || 'Gagal memproses analisa. Silakan periksa koneksi internet Anda.';
        setMessages((prev) => prev.filter((m) => m.id !== placeholderId));
        setErrorNotice(msg);
        setIsLoading(false);
        setVoiceState('error');
        setTimeout(() => {
          if (isOpen && !isMicMutedRef.current && isMountedRef.current) {
            setTranscribedText('');
            setVoiceState('listening');
            setErrorNotice(null);
            voiceRecognitionService.resumeAfterAiSpeaking();
            startVoiceListeningRef.current();
          }
        }, 1500);
      }
    },
    [
      inputMessage,
      livePrice,
      currentSymbol,
      dayOpenPrice,
      granularity,
      candles,
      smcData,
      smcSettings,
      newsHeadlines,
      upcomingEvents,
      activeTab,
      messages,
      isOpen,
      setMessages,
      traderName,
      onApplyAiExecutionPlan,
    ]
  );

  const handleSendMessageRef = useRef(handleSendMessage);
  handleSendMessageRef.current = handleSendMessage;

  const voiceStateRef = useRef(voiceState);
  useEffect(() => {
    voiceStateRef.current = voiceState;
  }, [voiceState]);

  // Start continuous, hands-free voice listening
  const startVoiceListening = useCallback(async () => {
    if (isMicMutedRef.current) return;
    if (voiceRecognitionService.isListening()) return;

    speechService.prime();
    setErrorNotice(null);
    if (!speechService.isSpeaking()) {
      setVoiceState('listening');
    }

    const started = await voiceRecognitionService.startListening({
      continuous: true,
      lang: 'id-ID',
      onStart: () => {
        if (!speechService.isSpeaking() && voiceStateRef.current !== 'thinking') {
          setVoiceState('listening');
        }
      },
      onUserBeganSpeaking: () => {
        // Instant Barge-In: The moment user speaks a new command, stop previous speech immediately!
        if (speechService.isSpeaking()) {
          speechService.stop();
          if (animFrameRef.current) {
            cancelAnimationFrame(animFrameRef.current);
            animFrameRef.current = null;
          }
          setVoiceState('listening');
        }
      },
      onInterimResult: (transcript) => {
        setTranscribedText(transcript);
        if (voiceStateRef.current !== 'thinking') {
          setVoiceState('listening');
        }
      },
      onFinalResult: (transcript) => {
        if (transcript.trim()) {
          setTranscribedText(transcript.trim());
          handleSendMessageRef.current(transcript.trim());
        }
      },
      onError: (errMsg) => {
        if (errMsg.includes('Izin mikrofon')) {
          setVoiceState('error');
          setErrorNotice(errMsg);
        }
      },
      onEnd: () => {
        // Continuous listening auto-rearms within service
      },
      onAudioLevel: (lvl) => {
        setAudioLevel(lvl);
      },
    });

    if (!started && !voiceRecognitionService.isListening()) {
      // Auto-retry once smoothly in case browser speech engine was transitioning
      setTimeout(() => {
        if (isMountedRef.current && !isMicMutedRef.current && !voiceRecognitionService.isListening()) {
          startVoiceListeningRef.current();
        }
      }, 200);
    }
  }, []);

  useEffect(() => {
    startVoiceListeningRef.current = startVoiceListening;
  }, [startVoiceListening]);

  // Immediately start voice listening hands-free when modal opens
  useEffect(() => {
    if (isOpen) {
      speechService.prime();
      // Ensure microphone detects voice immediately without requiring any button press to start
      if (isMountedRef.current && !isMicMutedRef.current) {
        if (!speechService.isSpeaking()) {
          setVoiceState('listening');
          startVoiceListening();
        } else {
          setVoiceState('speaking');
          setCurrentAiSentence(speechService.getCurrentSentence());
        }
      }
    } else {
      // Cease microphone listening when leaving menu so it doesn't capture background noise
      voiceRecognitionService.abortListening();
      setAudioLevel(0);
      // Do NOT abort in-flight responses or overwrite voiceState/currentAiSentence/centerMode.
      // This guarantees that when returning to the menu, the AI is in the exact same position and still working!
    }
  }, [isOpen, startVoiceListening]);

  // Verify active AI model when modal opens; auto-discover and switch to an Online model if Offline
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const ensureOnlineModel = async () => {
      const state = aiConfigService.getState();
      const activeId = normalizeMasterfxModelId(state.masterfxModel);
      const entry = state.modelHealth[`masterfx:${activeId}`];
      const isStale = !entry || Date.now() - entry.checkedAt > 60 * 1000;

      if (entry?.status === 'error') {
        const switched = aiConfigService.autoSwitchToOnlineModel(activeId);
        if (!switched) {
          void aiConfigService.checkAllMasterfxModels(false);
        }
        return;
      }

      if (!isStale) return;

      try {
        const res = await aiConfigService.checkModelHealth(activeId);
        if (cancelled || res.ok) return;
        const latest = aiConfigService.getState();
        const hasOnline = Object.values(latest.modelHealth).some((h) => h.status === 'ok');
        if (hasOnline) {
          aiConfigService.autoSwitchToOnlineModel(activeId);
        } else {
          void aiConfigService.checkAllMasterfxModels(false);
        }
      } catch {
        // ignore transient errors; backend failover handles live requests
      }
    };

    void ensureOnlineModel();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Toggle microphone mute manually
  const toggleMicMute = useCallback(() => {
    if (isMicMuted) {
      setIsMicMuted(false);
      startVoiceListening();
    } else {
      setIsMicMuted(true);
      voiceRecognitionService.stopListening();
      setVoiceState('idle');
    }
  }, [isMicMuted, startVoiceListening]);

  // Hologram Orb Click: Interrupt or toggle
  const handleOrbClick = useCallback(() => {
    speechService.prime();

    if (voiceState === 'listening') {
      voiceRecognitionService.stopListening();
      if (transcribedText.trim()) {
        handleSendMessage(transcribedText.trim());
      } else {
        setVoiceState('idle');
      }
    } else if (voiceState === 'speaking') {
      speechService.stop();
      if (isOpen && !isMicMutedRef.current) {
        setTranscribedText('');
        setVoiceState('listening');
        setCurrentAiSentence('');
        voiceRecognitionService.resumeAfterAiSpeaking();
        startVoiceListeningRef.current();
      } else {
        setVoiceState('idle');
        setCurrentAiSentence('');
      }
    } else if (voiceState === 'thinking') {
      if (activeAbortCtrl.current) {
        activeAbortCtrl.current.abort();
      }
      setIsLoading(false);
      setVoiceState('idle');
    } else {
      startVoiceListening();
    }
  }, [voiceState, transcribedText, handleSendMessage, startVoiceListening]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  return (
    <div
      id="masterfx_ai_overlay"
      aria-hidden={!isOpen}
      style={{ paddingBottom: 'max(10px, calc(env(safe-area-inset-bottom, 0px) + 8px))' }}
      className={`fixed inset-x-0 bottom-0 z-50 flex flex-col justify-end items-center px-2 pt-2 sm:px-4 sm:pt-4 select-none font-['Plus_Jakarta_Sans',sans-serif] transition-all duration-200 ${
        isOpen ? 'opacity-100 translate-y-0 visible pointer-events-auto' : 'opacity-0 translate-y-6 invisible pointer-events-none'
      }`}
    >
      {/* Symmetrical Unified Container - Institutional ICT/SMC Pro Theme */}
      <div
        className={`w-full max-w-lg sm:max-w-xl mx-auto h-[548px] sm:h-[588px] max-h-[85dvh] flex flex-col fintech-sheet rounded-2xl text-[#131722] dark:text-[#e5e5e5] overflow-hidden relative transition-transform duration-200 ${
          isOpen ? 'pointer-events-auto scale-100' : 'pointer-events-none scale-[0.98]'
        }`}
      >
        {/* Subtle Institutional Ledger Grid Texture */}

        {/* Ambient Smooth Linear Gradient Background (Clean Glow Only When Active) */}
        <div
          className="absolute inset-0 pointer-events-none transition-opacity duration-500 z-0"
          style={{
            background:
              centerMode === 'anime'
                ? voiceState === 'listening'
                  ? 'radial-gradient(circle at 50% 35%, rgba(234, 88, 12, 0.12) 0%, transparent 65%)'
                  : voiceState === 'speaking'
                  ? 'radial-gradient(circle at 50% 35%, rgba(5, 150, 105, 0.12) 0%, transparent 65%)'
                  : voiceState === 'thinking'
                  ? 'radial-gradient(circle at 50% 35%, rgba(217, 119, 6, 0.13) 0%, transparent 65%)'
                  : 'none'
                : 'none',
          }}
        />

        {/* ================= SPLIT-CAPSULE HEADER ================= */}
        <header className="relative z-40 shrink-0 px-2.5 sm:px-4 pt-2.5 sm:pt-3 pb-1.5 select-none">
          <div className="pointer-events-none w-full flex items-center justify-between gap-2">
            {/* Left Capsule: Concentric Brand Logo & Title */}
            <div className="pointer-events-auto h-[38px] sm:h-[44px] pl-[4px] sm:pl-[5px] pr-2.5 sm:pr-3.5 py-[4px] sm:py-[5px] rounded-full fintech-capsule flex items-center gap-1.5 sm:gap-2 min-w-0 shrink">
              <MasterFxBrandLogo size="xs" rounded="full" className="w-[30px] h-[30px] sm:w-8 sm:h-8 shrink-0" />
              <span className="text-[12px] sm:text-sm font-black font-sans tracking-tight text-[#131722] dark:text-[#e5e5e5] whitespace-nowrap leading-none truncate">
                MasterFX
              </span>
            </div>

            {/* Right Capsule: Uniform Symmetrical Controls + Hairline Divider + Concentric Close */}
            <div className="pointer-events-auto h-[38px] sm:h-[44px] p-[4px] sm:p-[5px] rounded-full fintech-capsule flex items-center gap-1 shrink-0">
              {/* Voice Playback Speed Dropdown */}
              <VoiceSpeedDropdown
                id="btn_modal_voice_speed"
                variant="modal"
                align="right"
                placement="bottom"
              />

              {/* Reset Conversation with Concise Dropdown Confirmation */}
              <div className="relative">
                <button
                  type="button"
                  id="btn_reset_ai_analysis"
                  onClick={() => setShowResetConfirm((prev) => !prev)}
                  title="Reset Diskusi Mentor Trading"
                  aria-label="Reset Diskusi"
                  className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center border transition-colors cursor-pointer select-none shrink-0 active:scale-95 ${
                    showResetConfirm
                      ? BTN_ACTIVE_FINTECH
                      : 'border-[#d4d4d4] dark:border-[#363a45] bg-[#f0f0f0]/85 dark:bg-[#2a2e39]/85 hover:bg-[#e5e5e5] dark:hover:bg-[#2a2e39] text-[#2a2e39] dark:text-[#e5e5e5] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                  }`}
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                </button>

                {/* Outside Click Dismiss Backdrop */}
                {showResetConfirm && (
                  <div
                    className="fixed inset-0 z-30"
                    onClick={() => setShowResetConfirm(false)}
                  />
                )}

                {/* Concise Dropdown Menu */}
                <AnimatePresence>
                  {showResetConfirm && (
                    <motion.div
                      initial={{ opacity: 0, y: -4, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4, scale: 0.96 }}
                      transition={{ duration: 0.12 }}
                      className="absolute right-0 top-full mt-2 w-44 sm:w-48 fintech-popover rounded-xl p-2.5 z-40 text-left select-none"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1.5 mb-2 px-0.5">
                        <RotateCcw className="w-3 h-3 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                        <span className="text-[10.5px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] tracking-tight">
                          Reset obrolan?
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          id="btn_cancel_reset_dropdown"
                          onClick={() => setShowResetConfirm(false)}
                          className="h-6.5 px-1.5 text-[9.5px] font-mono-num font-bold fintech-pill-inactive rounded-lg cursor-pointer transition-colors flex items-center justify-center active:scale-95"
                        >
                          Batal
                        </button>
                        <button
                          type="button"
                          id="btn_confirm_reset_dropdown"
                          onClick={() => {
                            handleClearHistory();
                            setShowResetConfirm(false);
                          }}
                          className={`h-6.5 px-1.5 text-[9.5px] font-mono-num font-bold ${BTN_PRIMARY_FINTECH} rounded-lg cursor-pointer transition-colors flex items-center justify-center active:scale-95`}
                        >
                          Ya, Reset
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* AI Settings Button */}
              {onOpenAiSettings && (
                <button
                  type="button"
                  id="btn_open_ai_settings"
                  onClick={() => {
                    voiceRecognitionService.abortListening();
                    onOpenAiSettings();
                  }}
                  title="Pengaturan AI"
                  aria-label="Pengaturan AI"
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full flex items-center justify-center border transition-colors cursor-pointer shrink-0 active:scale-95 border-[#d4d4d4] dark:border-[#363a45] bg-[#f0f0f0]/85 dark:bg-[#2a2e39]/85 hover:bg-[#e5e5e5] dark:hover:bg-[#2a2e39] text-[#2a2e39] dark:text-[#e5e5e5] hover:text-[#ea580c]"
                >
                  <Settings className="w-3.5 h-3.5 shrink-0" />
                </button>
              )}

              <span className="w-px h-3.5 sm:h-4 bg-[#e5e5e5] dark:bg-[#2a2e39] mx-0.5 shrink-0" aria-hidden="true" />

              {/* Close Button - Keeps speech active in background per user requirement */}
              <button
                type="button"
                id="btn_close_ai_analysis"
                onClick={() => {
                  if (activeAbortCtrl.current) {
                    try { activeAbortCtrl.current.abort(); } catch {}
                  }
                  voiceRecognitionService.abortListening();
                  onClose();
                }}
                title="Tutup Menu Analisa"
                aria-label="Tutup"
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-full border border-[#d4d4d4] dark:border-[#363a45] bg-[#f0f0f0]/85 dark:bg-[#2a2e39]/85 hover:bg-[#e5e5e5] dark:hover:bg-[#2a2e39] text-[#2a2e39] dark:text-[#e5e5e5] hover:text-[#ea580c] transition-colors cursor-pointer flex items-center justify-center shrink-0 active:scale-95"
              >
                <X className="w-3.5 h-3.5 shrink-0" />
              </button>
            </div>
          </div>
        </header>

        {/* ================= UNIFIED FULL-HEIGHT CONTENT LAYER ================= */}
        <div className="relative z-10 w-full flex-1 min-h-0 flex flex-col text-[#131722] dark:text-[#e5e5e5] overflow-hidden">
          <AnimatePresence mode="wait">
            {centerMode === 'anime' ? (
              <motion.div
                key="center-anime"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.16 }}
                className="relative flex-1 min-h-0 flex flex-col items-center justify-between pt-1 pb-2 px-2.5 sm:px-4 overflow-hidden"
              >
                {/* Symmetrical Top Sub-bar aligned flush with header capsule */}
                <div className="relative z-10 w-full flex items-center justify-between gap-2 shrink-0">
                  <button
                    type="button"
                    id="btn_active_ai_model_pill"
                    onClick={() => onOpenAiSettings?.()}
                    disabled={!onOpenAiSettings}
                    title={`${activeMasterfxModelName} • ${
                      isActiveModelOnline ? 'Online' : isActiveModelOffline ? 'Offline' : 'Mengecek'
                    }${onOpenAiSettings ? ' (Ketuk untuk ganti model)' : ''}`}
                    className={`h-7 px-2.5 sm:px-3 rounded-full fintech-chip text-[#131722] dark:text-[#e5e5e5] flex items-center gap-1.5 text-[10px] font-mono-num font-bold tracking-wide min-w-0 max-w-[65%] transition-colors ${
                      onOpenAiSettings ? 'cursor-pointer hover:border-[#ea580c]/50 active:scale-[0.98]' : 'cursor-default'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        voiceState === 'speaking'
                          ? 'bg-[#059669]'
                          : voiceState === 'listening'
                          ? 'bg-[#ea580c]'
                          : voiceState === 'thinking'
                          ? 'bg-[#d97706]'
                          : isActiveModelOnline
                          ? 'bg-[#059669]'
                          : 'bg-[#737373]'
                      }`}
                    />
                    <AiBrandIcon
                      brand={`${activeMasterfxModelObj?.id || ''} ${activeMasterfxModelObj?.name || ''} ${activeMasterfxModelObj?.provider || ''}`}
                      className="w-3.5 h-3.5 shrink-0"
                    />
                    <span className="truncate">
                      {activeMasterfxModelName}
                    </span>
                  </button>

                  {/* Riwayat Button on the right */}
                  <button
                    type="button"
                    id="btn_open_history_top"
                    onClick={() => setCenterMode('history')}
                    className="h-7 px-3 rounded-full fintech-pill-inactive text-[#ea580c] dark:text-[#fb923c] transition-colors flex items-center gap-1.5 text-[10px] font-mono-num font-bold uppercase tracking-wider cursor-pointer shrink-0"
                    title="Lihat Riwayat Diskusi Mentor Trading"
                  >
                    <MessageSquare className="w-3 h-3 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                    <span>Riwayat ({messages.length})</span>
                  </button>
                </div>

                {/* Centered Avatar & Voice Caption Block */}
                <div className="relative z-10 flex-1 w-full flex flex-col items-center justify-center gap-1.5 min-h-0 py-1">
                  {/* Central Animated Anime Character Visualizer */}
                  <div className="w-full flex flex-col items-center justify-center shrink-0">
                    <AnimeSingleAssistantVisualizer
                      voiceState={voiceState}
                      audioLevel={audioLevel}
                      currentAiSentence={currentAiSentence}
                      onClick={handleOrbClick}
                      className="w-full flex items-center justify-center cursor-pointer"
                    />
                  </div>

                  {/* Live Voice Caption & Subtitle Display (Scrolls from top safely using my-auto so first/last lines never clip) */}
                  <div className="w-full flex-1 min-h-[48px] max-h-[124px] overflow-y-auto no-scrollbar flex flex-col px-3 py-1 text-center">
                    <div className="my-auto w-full flex flex-col items-center">
                      {voiceState === 'listening' && (
                        <div className="animate-fade-in max-w-md w-full">
                          {transcribedText ? (
                            <p className="text-xs sm:text-[13px] text-[#131722] dark:text-[#e5e5e5] font-sans font-semibold leading-relaxed break-words">
                              "{transcribedText}"
                            </p>
                          ) : (
                            <p className="text-xs sm:text-sm text-[#ea580c] dark:text-[#fb923c] font-sans font-medium leading-relaxed italic">
                              Mendengarkan suara Anda... (bicara langsung tentang {symDisplay})
                            </p>
                          )}
                        </div>
                      )}
                      {voiceState === 'thinking' && (
                        <div className="flex flex-col items-center justify-center max-w-md w-full gap-2.5">
                          {transcribedText && (
                            <p className="text-xs sm:text-[13px] text-[#131722] dark:text-[#e5e5e5] font-sans font-semibold leading-relaxed break-words">
                              "{transcribedText}"
                            </p>
                          )}
                          <AnthropicThinkingIndicator size="md" />
                        </div>
                      )}
                      {voiceState === 'speaking' && (
                        <p
                          className="text-xs sm:text-[13px] text-[#131722] dark:text-[#e5e5e5] font-sans font-semibold leading-relaxed max-w-md break-words"
                          dangerouslySetInnerHTML={{
                            __html: formatMarkdownInline(currentAiSentence || 'Menyuarakan analisa pasar...'),
                          }}
                        />
                      )}
                      {voiceState === 'idle' && (
                        <p className="text-[11px] sm:text-xs text-[#737373] dark:text-[#8a8a8a] font-mono leading-relaxed max-w-md">
                          {isMicMuted
                            ? 'Mikrofon dijeda. Ketuk ikon mic di samping tombol kirim untuk menyalakan.'
                            : `Silakan bicara langsung tentang ${symDisplay} atau ketuk opsi cepat di bawah.`}
                        </p>
                      )}
                      {voiceState === 'error' && (
                        <p className="text-xs text-[#dc2626] font-sans font-medium leading-normal max-w-sm mx-auto">
                          {errorNotice || 'Izin mikrofon diperlukan untuk mendengarkan otomatis.'}
                        </p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Symmetrical 2x2 Quick 1-Tap Question Chips */}
                <div className="relative z-10 w-full max-w-md mx-auto grid grid-cols-2 gap-2 pt-1 shrink-0">
                  {[
                    `Tren ${symDisplay}`,
                    `SMC & Order Block`,
                    `Support & Resistance`,
                    `Sinyal Scalping`,
                  ].map((q, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => handleSendMessage(q)}
                      disabled={isLoading}
                      className="w-full h-8 px-2.5 rounded-xl text-[10px] sm:text-[10.5px] font-mono font-bold fintech-pill-inactive text-[#131722] dark:text-[#e5e5e5] enabled:hover:text-[#ea580c] dark:enabled:hover:text-[#fb923c] transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed enabled:active:scale-[0.98] flex items-center justify-center text-center truncate"
                    >
                      <span className="truncate">{q}</span>
                    </button>
                  ))}
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="center-history"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.16 }}
                className="relative flex-1 flex flex-col w-full min-h-0 overflow-hidden"
              >
                {/* Docked Top Sub-bar inside Center History */}
                <div className="shrink-0 z-30 px-3 sm:px-4 pt-1 pb-2 flex items-center justify-between gap-2 text-[10px] font-mono-num font-bold uppercase tracking-wider select-none">
                  <div className="flex items-center gap-1.5 px-3 h-7 rounded-full fintech-capsule text-[#131722] dark:text-[#e5e5e5] min-w-0">
                    <MessageSquare className="w-3 h-3 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                    <span className="truncate">RIWAYAT • {symDisplay} ({messages.length})</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {messages.length > 0 && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          id="btn_history_scroll_up"
                          onClick={() => scrollHistoryStep('up')}
                          disabled={!historyScrollState.canUp}
                          title="Pesan sebelumnya"
                          aria-label="Scroll ke atas"
                          className="w-7 h-7 rounded-full fintech-capsule text-[#131722] dark:text-[#e5e5e5] enabled:hover:text-[#ea580c] dark:enabled:hover:text-[#fb923c] transition-colors flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed shrink-0 enabled:active:scale-95"
                        >
                          <ArrowUp className="w-3.5 h-3.5 shrink-0" />
                        </button>
                        <button
                          type="button"
                          id="btn_history_scroll_down"
                          onClick={() => scrollHistoryStep('down')}
                          disabled={!historyScrollState.canDown}
                          title="Pesan berikutnya / paling bawah"
                          aria-label="Scroll ke bawah"
                          className="w-7 h-7 rounded-full fintech-capsule text-[#131722] dark:text-[#e5e5e5] enabled:hover:text-[#ea580c] dark:enabled:hover:text-[#fb923c] transition-colors flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed shrink-0 enabled:active:scale-95"
                        >
                          <ArrowDown className="w-3.5 h-3.5 shrink-0" />
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      id="btn_back_to_anime"
                      onClick={() => setCenterMode('anime')}
                      className="h-7 px-2.5 sm:px-3 rounded-full fintech-capsule text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] dark:hover:text-[#fb923c] transition-colors flex items-center gap-1 text-[10px] font-mono-num font-bold uppercase tracking-wider cursor-pointer shrink-0"
                      title="Kembali ke Visualizer Mentor Trading"
                    >
                      <ArrowLeft className="w-3 h-3 shrink-0" />
                      <span>Kembali</span>
                    </button>
                  </div>
                </div>

                {/* Bounded Scrollable Conversation Stream Between Sub-bar & Input Bar */}
                <div
                  ref={handleHistoryContainerRef}
                  onScroll={updateHistoryScrollState}
                  className="relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden no-scrollbar px-3 sm:px-4 pt-1 pb-3 space-y-3 font-sans text-xs sm:text-[13px] leading-relaxed"
                >
                  {messages.length === 0 ? (
                    <div className="h-full min-h-[180px] flex flex-col items-center justify-center py-8 px-4 text-center">
                      <div className="w-10 h-10 mb-2.5 rounded-xl fintech-subcard flex items-center justify-center text-[#ea580c] dark:text-[#fb923c]">
                        <MessageSquare className="w-4 h-4" />
                      </div>
                      <p className="text-xs font-mono-num font-bold uppercase text-[#131722] dark:text-[#e5e5e5] tracking-wider mb-1">
                        Belum Ada Percakapan
                      </p>
                      <p className="text-[11px] text-[#737373] dark:text-[#8a8a8a] font-sans max-w-xs leading-relaxed">
                        Bicara langsung atau ketik pertanyaan di bawah. Riwayat analisa akan tersimpan di sini.
                      </p>
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const isUser = msg.role === 'user';
                      const textToDisplay = msg.displayedContent !== undefined ? msg.displayedContent : msg.content;
                      const isTypingInitial = !isUser && msg.isTyping && (!textToDisplay || textToDisplay.trim().length === 0);
                      const timeStr = formatMessageTime(msg.timestamp);

                      if (isUser) {
                        return (
                          <div
                            key={msg.id}
                            data-history-msg="true"
                            className="flex flex-col items-end w-full group transition-all duration-150 my-1"
                          >
                            {/* Sender metadata: "Anda • 17:57" */}
                            <div className="flex items-center gap-1.5 mb-1 px-1 text-[9.5px] font-mono-num font-bold text-[#737373] dark:text-[#8a8a8a] uppercase tracking-wider">
                              <span>Anda</span>
                              {timeStr && (
                                <>
                                  <span>•</span>
                                  <span>{timeStr}</span>
                                </>
                              )}
                            </div>

                            {/* User message box - dynamically adjusts to length of text */}
                            <div className="w-fit max-w-[85%] sm:max-w-[78%] bg-[#ea580c] text-[#ffffff] border border-[#fdba74]/35 rounded-2xl rounded-tr-md px-3.5 py-2 sm:px-4 sm:py-2.5 relative">
                              <p className="text-xs sm:text-[13px] font-sans font-medium leading-relaxed break-words whitespace-pre-wrap select-text">
                                {textToDisplay}
                              </p>
                            </div>
                          </div>
                        );
                      }

                      // Assistant message box
                      const isShortReply =
                        !isTypingInitial &&
                        Boolean(textToDisplay) &&
                        textToDisplay.length < 140 &&
                        !textToDisplay.includes('\n') &&
                        !textToDisplay.includes('•') &&
                        !textToDisplay.includes('#');

                      return (
                        <div
                          key={msg.id}
                          data-history-msg="true"
                          className="flex flex-col items-start w-full group transition-all duration-150 my-1"
                        >
                          <div
                            className={`${
                              isShortReply ? 'w-fit max-w-[92%] sm:max-w-[85%]' : 'w-full'
                            } fintech-card border-l-[3.5px] border-l-[#ea580c] rounded-2xl rounded-tl-md text-[#131722] dark:text-[#e5e5e5] p-3 sm:p-4 relative transition-all`}
                          >
                            {/* Top Action Bar for Assistant Message: Speaker & Copy */}
                            <div className="flex items-center justify-between gap-3 mb-2 pb-1.5 border-b border-[#e5e5e5] dark:border-[#2a2e39] text-[10.5px]">
                              <div className="flex items-center gap-2 min-w-0">
                                {timeStr && (
                                  <span className="text-[#737373] dark:text-[#8a8a8a] font-mono-num text-[10px]">
                                    {timeStr}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                                {textToDisplay && textToDisplay.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleSpeakText(msg.content || textToDisplay)}
                                    className={`flex items-center gap-1 px-2 py-0.5 rounded-md border text-xs font-mono-num font-bold transition-all cursor-pointer ${
                                      isSpeakingActive
                                        ? BTN_ACTIVE_FINTECH
                                        : 'fintech-pill-inactive text-[#525252] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                                    }`}
                                    title={isSpeakingActive ? 'Hentikan Suara' : 'Dengarkan Analisis Suara'}
                                  >
                                    {isSpeakingActive ? (
                                      <>
                                        <VolumeX className="w-3.5 h-3.5 text-[#ffffff]" />
                                        <span className="text-[#ffffff]">Hentikan</span>
                                      </>
                                    ) : (
                                      <>
                                        <Volume2 className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
                                        <span>Dengarkan</span>
                                      </>
                                    )}
                                  </button>
                                )}
                                {!msg.isTyping && textToDisplay && textToDisplay.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(msg.id, msg.content)}
                                    className="px-2 py-0.5 rounded-md text-xs font-mono-num font-bold fintech-pill-inactive text-[#525252] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] flex items-center gap-1 cursor-pointer transition-all"
                                  >
                                    {copiedId === msg.id ? (
                                      <>
                                        <Check className="w-3.5 h-3.5 text-[#059669]" />
                                        <span className="text-[#059669] font-bold">Tersalin</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3.5 h-3.5" />
                                        <span>Salin</span>
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Content: Clean Processing Status or Markdown Blocks */}
                            {isTypingInitial ? (
                              <div className="py-1.5">
                                <AnthropicThinkingIndicator size="sm" />
                              </div>
                            ) : (
                              <div className="space-y-1.5 select-text font-sans text-xs sm:text-[13px] leading-relaxed text-[#131722] dark:text-[#e5e5e5]">
                                {parseMarkdownToBlocks(textToDisplay).map((block, bIdx, bArr) => {
                                  const isLastBlock = bIdx === bArr.length - 1;

                                  if (block.type === 'header') {
                                    return (
                                      <div
                                        key={bIdx}
                                        className="pt-2 pb-1 border-b border-[#e5e5e5] dark:border-[#2a2e39] flex items-center gap-2 mt-2.5 first:mt-0"
                                      >
                                        <span className="w-1.5 h-3 rounded-[4px] bg-[#ea580c] shrink-0" />
                                        <h4 className="font-mono-num font-black text-[11.5px] sm:text-[12px] uppercase tracking-wider text-[#131722] dark:text-[#e5e5e5]">
                                          <span dangerouslySetInnerHTML={{ __html: formatMarkdownInline(block.text) }} />
                                        </h4>
                                      </div>
                                    );
                                  }

                                  if (block.type === 'divider') {
                                    return <div key={bIdx} className="border-t border-[#e5e5e5] dark:border-[#2a2e39] my-2" />;
                                  }

                                  if (block.type === 'bullet') {
                                    return (
                                      <div key={bIdx} className="flex items-start gap-2 py-0.5 pl-0.5">
                                        <span className="text-[#ea580c] dark:text-[#fb923c] shrink-0 font-black text-xs leading-none mt-1">•</span>
                                        <div className="flex-1 leading-snug">
                                          <span dangerouslySetInnerHTML={{ __html: formatMarkdownInline(block.text) }} />
                                        </div>
                                      </div>
                                    );
                                  }

                                  return (
                                    <p key={bIdx} className="leading-relaxed py-0.5">
                                      <span dangerouslySetInnerHTML={{ __html: formatMarkdownInline(block.text) }} />
                                      {isLastBlock && msg.isTyping && (
                                        <span className="inline-block w-1.5 h-3 rounded-[4px] bg-[#ea580c] ml-0.5 align-middle" />
                                      )}
                                    </p>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* ================= DOCKED CHAT INPUT CAPSULE ================= */}
        <div
          className="relative z-30 shrink-0 px-3 sm:px-4 pt-1.5 select-none"
          style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="pointer-events-auto w-full min-h-[48px] max-h-[140px] relative flex items-end gap-2 pl-4 pr-1.5 py-1.5 rounded-[24px] fintech-capsule transition-all"
          >
            <textarea
              ref={inputRef}
              rows={1}
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Tulis pertanyaan..."
              className="flex-1 bg-transparent py-[7px] text-[#131722] dark:text-[#e5e5e5] placeholder-[#737373] dark:placeholder-[#8a8a8a] text-xs sm:text-[13px] outline-none font-medium leading-[22px] resize-none overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-words min-h-[36px] max-h-[120px]"
            />

            <div className="h-[36px] flex items-center gap-1.5 shrink-0">
              {/* If AI is speaking, allow immediate stop */}
              {(isSpeakingActive || voiceState === 'speaking') && (
                <button
                  type="button"
                  id="btn_stop_ai_speech"
                  onClick={() => {
                    speechService.stop();
                    if (isOpen && !isMicMutedRef.current) {
                      setTranscribedText('');
                      setVoiceState('listening');
                      setCurrentAiSentence('');
                      voiceRecognitionService.resumeAfterAiSpeaking();
                      startVoiceListeningRef.current();
                    } else {
                      setVoiceState('idle');
                      setCurrentAiSentence('');
                    }
                  }}
                  title="Hentikan Suara"
                  className="w-[36px] h-[36px] flex items-center justify-center rounded-full fintech-pill-inactive text-[#ea580c] dark:text-[#fb923c] cursor-pointer active:scale-95 transition-all"
                >
                  <VolumeX className="w-3.5 h-3.5 text-[#ea580c] dark:text-[#fb923c]" />
                </button>
              )}

              {/* Toggle Mic Mute / Pause beside Send */}
              <button
                type="button"
                id="btn_toggle_mic_mute"
                onClick={toggleMicMute}
                title={isMicMuted ? 'Aktifkan Mikrofon Otomatis' : 'Jeda / Bisukan Mikrofon'}
                aria-label={isMicMuted ? 'Aktifkan Mikrofon' : 'Bisukan Mikrofon'}
                className={`w-[36px] h-[36px] rounded-full flex items-center justify-center border transition-colors cursor-pointer shrink-0 active:scale-95 ${
                  isMicMuted
                    ? 'border-[#e5e5e5] dark:border-[#363a45] bg-[#f5f5f5]/90 dark:bg-[#2a2e39]/90 text-[#dc2626] dark:text-rose-400'
                    : voiceState === 'listening'
                    ? 'border-[#ea580c] bg-[#ea580c]/12 text-[#ea580c] dark:text-[#fb923c]'
                    : 'border-[#d4d4d4] dark:border-[#363a45] bg-[#f0f0f0]/85 dark:bg-[#2a2e39]/85 hover:bg-[#e5e5e5] dark:hover:bg-[#2a2e39] text-[#ea580c] dark:text-[#fb923c]'
                }`}
              >
                {isMicMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              {/* Send Button */}
              <button
                type="submit"
                disabled={isLoading || !inputMessage.trim()}
                aria-busy={isLoading}
                aria-label={isLoading ? 'Sedang menyusun respons AI' : 'Kirim Pertanyaan'}
                title={isLoading ? 'Sedang memproses...' : 'Kirim Pertanyaan'}
                className={`w-[36px] h-[36px] flex items-center justify-center rounded-full border transition-colors ${
                  isLoading
                    ? 'border-[#d4d4d4] dark:border-[#363a45] bg-[#f0f0f0] dark:bg-[#2a2e39] text-[#ea580c] dark:text-[#fb923c] cursor-wait'
                    : inputMessage.trim()
                    ? `${BTN_PRIMARY_FINTECH} cursor-pointer active:scale-95`
                    : 'border-[#d4d4d4] dark:border-[#363a45] bg-[#f0f0f0] dark:bg-[#2a2e39] text-[#737373] dark:text-[#737373] opacity-75 cursor-not-allowed'
                }`}
              >
                {isLoading ? (
                  <AnthropicThinkingIndicator size="xs" showDots={false} />
                ) : (
                  <Send className="w-3.5 h-3.5 -translate-x-[0.5px] translate-y-[0.5px]" />
                )}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

function formatMessageTime(ts?: Date | string | number): string {
  try {
    const d = ts ? new Date(ts) : new Date();
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

interface ParsedMarkdownBlock {
  type: 'header' | 'divider' | 'bullet' | 'paragraph';
  text: string;
}

function parseMarkdownToBlocks(text: string): ParsedMarkdownBlock[] {
  if (!text) return [];
  const rawLines = text.split('\n');
  const blocks: ParsedMarkdownBlock[] = [];

  for (const raw of rawLines) {
    const trimmed = raw.trim();
    if (!trimmed) continue;

    // Horizontal divider
    if (/^[-*_]{3,}$/.test(trimmed)) {
      blocks.push({ type: 'divider', text: '' });
      continue;
    }

    // Markdown Headers: # Header
    if (/^#{1,6}\s+/.test(trimmed)) {
      const headerText = trimmed.replace(/^#{1,6}\s+/, '').replace(/^\*\*|\*\*$/g, '').trim();
      if (headerText) {
        blocks.push({ type: 'header', text: headerText });
      }
      continue;
    }

    // Numbered Section Headers: e.g. "1. LEVEL RESISTANCE UTAMA..."
    if (/^(?:[^\w\s]*\s*)?(?:\*\*)?\d+\.\s+[A-Za-z0-9\s&/()+-]{3,}(?:\*\*)?:?$/.test(trimmed)) {
      const headerText = trimmed.replace(/^\*\*|\*\*$/g, '').replace(/:$/, '').trim();
      blocks.push({ type: 'header', text: headerText });
      continue;
    }

    // Bullet points: starts with bullet symbol (•, -, +, or * not followed by *) followed by whitespace
    const bulletMatch = raw.match(/^\s*([•\-\+]|\*(?!\*))\s+(.*)$/);
    if (bulletMatch) {
      const cleanBullet = bulletMatch[2].trim();
      if (cleanBullet && !/^[-*_]{2,}$/.test(cleanBullet)) {
        blocks.push({ type: 'bullet', text: cleanBullet });
        continue;
      }
    }

    // Standard paragraph
    const cleanPara = trimmed.replace(/^#{1,6}\s*/, '').trim();
    blocks.push({ type: 'paragraph', text: cleanPara });
  }

  return blocks;
}

function formatMarkdownInline(text: string): string {
  if (!text) return '';
  let formatted = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  // Signal badges
  formatted = formatted.replace(
    /\[(SCALP\s+BUY|STRONG\s+BUY|BUY|BULLISH)\]/gi,
    '<span class="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-black uppercase font-mono-num tracking-wide bg-[#e9efe2] dark:bg-[#1a241e] text-[#059669] dark:text-[#34d399] border border-[#c6d5be] dark:border-[#2a3b30]">$1</span>'
  );
  formatted = formatted.replace(
    /\[(SCALP\s+SELL|STRONG\s+SELL|SELL|BEARISH)\]/gi,
    '<span class="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-black uppercase font-mono-num tracking-wide bg-[#f5f5f5] dark:bg-[#2a2e39] text-[#dc2626] dark:text-[#f87171] border border-[#e5e5e5] dark:border-[#363a45]">$1</span>'
  );

  // Price ranges like [4143.26 - 4147.22] or numbers in brackets
  formatted = formatted.replace(
    /\[(\d{1,6}(?:\.\d{1,5})?\s*[-–]\s*\d{1,6}(?:\.\d{1,5})?)\]/g,
    '<span class="inline-flex items-center px-1.5 py-0.5 rounded-md bg-[#f0f0f0] dark:bg-[#2a2e39] font-mono-num font-bold text-[11px] border border-[#e5e5e5] dark:border-[#363a45] text-[#131722] dark:text-[#e5e5e5] tracking-tight">$1</span>'
  );

  // Backticks inline code
  formatted = formatted.replace(
    /`([^`]+)`/g,
    '<code class="font-mono-num text-[11px] bg-[#f0f0f0] dark:bg-[#2a2e39] px-1.5 py-0.5 rounded-md border border-[#e5e5e5] dark:border-[#363a45] text-[#ea580c] dark:text-[#fb923c] font-bold">$1</code>'
  );

  // Bold **text**
  formatted = formatted.replace(
    /\*\*(.+?)\*\*/g,
    '<strong class="font-bold text-[#131722] dark:text-[#e5e5e5]">$1</strong>'
  );

  // Italic *text*
  formatted = formatted.replace(
    /(?<!\*)\*(?!\*)([^\*]+?)(?<!\*)\*(?!\*)/g,
    '<em class="italic text-[#525252] dark:text-[#8a8a8a]">$1</em>'
  );

  // Clean any remaining rogue asterisks or markdown artifacts (e.g. *, **, ***)
  formatted = formatted.replace(/\*{1,3}/g, '');

  return formatted;
}

