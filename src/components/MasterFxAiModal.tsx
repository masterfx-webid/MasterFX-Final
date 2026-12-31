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
  ArrowUp,
  ArrowDown,
  Settings,
  ChevronDown,
  Square,
  PenTool,
  Terminal,
  AudioLines,
  Plus,
  Trash2,
  RefreshCw,
  Brain,
  Search,
  Bot,
  Zap,
  Sparkles,
} from 'lucide-react';
import { Candle, SymbolInfo, EconomicEvent, NewsArticleSummary, SmcCalculatedOutput, SmcMtfSettings, ChartSettings } from '../types';
import {
  aiChatService,
  ChatMessage,
  AppMarketContext,
  humanTf,
  type AiStreamChunkPayload,
} from '../services/aiChatService';
import {
  aiConfigService,
  formatXemaruxTokens,
} from '../services/aiConfigService';
import { speechService } from '../services/speechService';
import { voiceRecognitionService, VoiceState } from '../services/voiceRecognitionService';
import { MasterFxBrandLogo } from './MasterFxBrandLogo';
import { AiBrandIcon } from './AiBrandIcon';
import { AnimeSingleAssistantVisualizer } from './AnimeSingleAssistantVisualizer';
import { AiMindMap, recordAiMindMapCommand } from './AiMindMap';
import { AiTerminalSandbox } from './AiTerminalSandbox';
import { VoiceSpeedDropdown } from './VoiceSpeedDropdown';
import { journalService } from '../services/journalService';
import { validateAiChartDrawings } from '../utils/aiChartMappingValidator';
import { AI_COGNITIVE_MODE_OPTIONS } from '../utils/aiCognitiveEngine';
import {
  createInitialTraceSteps,
  type AiCognitiveMode,
  type AiTraceCallbackPayload,
  type AiTraceEvent,
  type AiTracePipelineStep,
  type AiTraceRun,
  type AiTraceRunStatus,
  type AiTraceStage,
  type AiTraceStepKey,
  type AiTraceStepState,
} from '../types/aiTrace';
import { BTN_ACTIVE_FINTECH, BTN_TAB_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';
import {
  applyAiDrawingMutations,
  buildAiChartPenStrokes,
  hasDestructiveDrawingCommands,
  isExplicitChartEditRequest,
  parseDirectDrawingEditFromUserMessage,
  resolveAiCandleThemePalette,
  stripAiChartDrawBlocks,
} from '../utils/aiChartDrawingEngine';
import type { PenStroke } from './MasterFxChart';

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
  chartSettings?: ChartSettings;
  newsHeadlines?: NewsArticleSummary[];
  upcomingEvents?: EconomicEvent[];
  activeTab?: string;
  externalMessages?: ChatMessage[];
  onUpdateExternalMessages?: React.Dispatch<React.SetStateAction<ChatMessage[]>>;
  onApplyAiChartDrawings?: (symbolId: string, strokes: PenStroke[], options?: { animate?: boolean }) => void;
  onApplyAllChartDrawings?: (
    symbolId: string,
    nextStrokes: PenStroke[],
    options?: { animateIds?: string[]; label?: string }
  ) => void;
  onReplayAiChartDrawings?: (symbolId: string) => void;
  existingPenStrokes?: PenStroke[];
  selectedPenStrokeId?: string | null;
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
  chartSettings,
  newsHeadlines,
  upcomingEvents,
  activeTab,
  externalMessages,
  onUpdateExternalMessages,
  onApplyAiChartDrawings,
  onApplyAllChartDrawings,
  onReplayAiChartDrawings,
  existingPenStrokes = [],
  selectedPenStrokeId = null,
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
  const activeXemaruxModelObj = Array.isArray(aiEngineCfg.xemaruxModels)
    ? aiEngineCfg.xemaruxModels.find((m) => m.id === aiEngineCfg.xemaruxModel)
    : undefined;
  const activeXemaruxModelName =
    activeXemaruxModelObj?.name || aiEngineCfg.xemaruxModel || 'XemaruX AI';
  const xemaruxBalanceShort = (() => {
    const acc = aiEngineCfg.xemaruxAccount;
    if (!acc) return null;
    if (typeof acc.tokens === 'number' && Number.isFinite(acc.tokens)) {
      return `${formatXemaruxTokens(acc.tokens)} token`;
    }
    if (typeof acc.balanceUsd === 'number' && Number.isFinite(acc.balanceUsd)) {
      return `$${acc.balanceUsd.toFixed(2)}`;
    }
    if (typeof acc.rupiah === 'number' && Number.isFinite(acc.rupiah)) {
      return `Rp ${Math.round(acc.rupiah).toLocaleString('id-ID')}`;
    }
    return null;
  })();
  const xemaruxBalancePill = (() => {
    const acc = aiEngineCfg.xemaruxAccount;
    if (!acc) return null;
    if (typeof acc.tokens === 'number' && Number.isFinite(acc.tokens)) {
      return formatXemaruxTokens(acc.tokens)
        .replace(/\s*juta\b/i, ' jt')
        .replace(/\s*ribu\b/i, ' rb');
    }
    return xemaruxBalanceShort;
  })();
  const isActiveModelOnline = Boolean(aiEngineCfg.xemaruxConnected);
  const isActiveModelOffline = !isActiveModelOnline;

  // Track active symbol ID to detect pair switches immediately
  const lastSymbolIdRef = useRef<string>(currentSymbol.id);

  // Chat messages scoped per-symbol (localStorage with sessionStorage fallback for lasting memory)
  const [localMessages, setLocalMessages] = useState<ChatMessage[]>(() => {
    try {
      const symbolKey = `masterfx_ai_chat_${currentSymbol.id}`;
      const saved =
        localStorage.getItem(symbolKey) ||
        sessionStorage.getItem(symbolKey) ||
        sessionStorage.getItem(`master_scalping_ai_chat_${currentSymbol.id}`);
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

  // View mode in the center: 'anime' for assistant visualizer, 'history' for discussion transcript, 'terminal' for live AI sandbox
  const [centerMode, setCenterMode] = useState<'anime' | 'history' | 'terminal'>('anime');
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);
  const [pendingDrawingConfirm, setPendingDrawingConfirm] = useState<
    | {
        kind: 'replace_or_append';
        messageId: string;
        symbolId: string;
        newStrokes: PenStroke[];
        summaryLabels: string[];
        existingCount: number;
      }
    | {
        kind: 'confirm_delete';
        messageId: string;
        symbolId: string;
        nextStrokes: PenStroke[];
        deletedCount: number;
        summaryLabels: string[];
        animateIds: string[];
        label: string;
      }
    | null
  >(null);
  const [isMicMuted, setIsMicMuted] = useState<boolean>(true);
  const [inputMessage, setInputMessage] = useState<string>('');
  const [isModelMenuOpen, setIsModelMenuOpen] = useState<boolean>(false);
  const [isModeMenuOpen, setIsModeMenuOpen] = useState<boolean>(false);
  const [cognitiveMode, setCognitiveMode] = useState<AiCognitiveMode>(() => {
    try {
      const saved = localStorage.getItem('mfx_ai_cognitive_mode');
      if (saved === 'auto' || saved === 'fast' || saved === 'thinking' || saved === 'research' || saved === 'agent') {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return 'auto';
  });
  const [showComposerWhileSpeaking, setShowComposerWhileSpeaking] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [mindMapUpdateNonce, setMindMapUpdateNonce] = useState<number>(0);
  const [traceRuns, setTraceRuns] = useState<AiTraceRun[]>([]);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);
  const isLoadingRef = useRef<boolean>(false);
  const messagesRef = useRef<ChatMessage[]>(messages);
  useEffect(() => {
    isLoadingRef.current = isLoading;
  }, [isLoading]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const requestSeqRef = useRef<number>(0);
  const activeRunIdRef = useRef<string | null>(null);
  const errorResetTimerRef = useRef<number | null>(null);
  const shouldSkipNextCacheRef = useRef<boolean>(false);

  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isSpeakingActive, setIsSpeakingActive] = useState<boolean>(() => speechService.isSpeaking());
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);

  // Voice Assistant states - microphone stays OFF until user explicitly taps it
  const [voiceState, setVoiceState] = useState<VoiceState>(() => {
    if (speechService.isSpeaking()) return 'speaking';
    return 'idle';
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
  const modelMenuRef = useRef<HTMLDivElement>(null);
  const modeMenuRef = useRef<HTMLDivElement>(null);
  const activeAbortCtrl = useRef<AbortController | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const streamRafRef = useRef<number | null>(null);
  const streamBufferRef = useRef<{
    runId: string;
    text: string;
    reasoning: string;
    model?: string;
    fallbackFrom?: string;
    resetStream?: boolean;
  } | null>(null);
  const lastScrollTime = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const isMicMutedRef = useRef<boolean>(isMicMuted);
  const startVoiceListeningRef = useRef<() => void>(() => {});

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const nextH = Math.min(Math.max(el.scrollHeight, 26), 116);
    el.style.height = `${nextH}px`;
  }, [inputMessage]);

  useEffect(() => {
    isMicMutedRef.current = isMicMuted;
  }, [isMicMuted]);

  // Reset manual composer override once AI finishes speaking
  useEffect(() => {
    if (voiceState !== 'speaking') {
      setShowComposerWhileSpeaking(false);
    }
  }, [voiceState]);

  // Close inline AI model/mode popovers on outside click or Escape
  useEffect(() => {
    if (!isModelMenuOpen && !isModeMenuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (modelMenuRef.current && !modelMenuRef.current.contains(e.target as Node)) {
        setIsModelMenuOpen(false);
      }
      if (modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
        setIsModeMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsModelMenuOpen(false);
        setIsModeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isModelMenuOpen, isModeMenuOpen]);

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
        setSpeakingMessageId(null);
        voiceRecognitionService.setAiSpokenReference('');
        // Only transition speaking -> idle; never clobber an active 'thinking' request!
        if (voiceStateRef.current === 'speaking' && !isLoadingRef.current) {
          setVoiceState('idle');
          setCurrentAiSentence('');
          setTranscribedText('');
        }
      }
    });

    const unsubSentence = speechService.onSentence((sentence) => {
      if (isMountedRef.current) {
        setCurrentAiSentence(sentence);
        voiceRecognitionService.setAiSpokenReference(sentence);
        if (sentence && speechService.isSpeaking() && !isLoadingRef.current) {
          setVoiceState('speaking');
        }
      }
    });

    return () => {
      unsubSpeaking();
      unsubSentence();
    };
  }, [isOpen]);

  // Helper to update pipeline steps cleanly for a given trace event stage
  const applyTraceStageToSteps = useCallback(
    (
      steps: AiTracePipelineStep[],
      stage: AiTraceStage,
      finalStatus?: AiTraceRunStatus
    ): AiTracePipelineStep[] => {
      const setState = (key: AiTraceStepKey, state: AiTraceStepState) => ({ key, state });
      const updates: Partial<Record<AiTraceStepKey, AiTraceStepState>> = {};
      if (stage === 'INIT' || stage === 'SCAN' || stage === 'RAG' || stage === 'AGENT' || stage === 'RESEARCH' || stage === 'THINK') {
        updates.context = 'active';
      } else if (stage === 'CONTEXT') {
        updates.context = 'done';
        updates.prompt = 'active';
      } else if (stage === 'SESSION') {
        updates.context = 'done';
        updates.prompt = 'done';
        updates.api = 'active';
      } else if (stage === 'CACHE') {
        updates.context = 'done';
        updates.prompt = 'done';
        updates.api = 'done';
      } else if (stage === 'DISPATCH' || stage === 'RETRY' || stage === 'FALLBACK') {
        updates.context = 'done';
        updates.prompt = 'done';
        updates.api = 'active';
      } else if (stage === 'PARSE') {
        updates.context = 'done';
        updates.prompt = 'done';
        updates.api = 'done';
        updates.parse = 'active';
      } else if (stage === 'DRAW' || stage === 'TTS') {
        updates.context = 'done';
        updates.prompt = 'done';
        updates.api = 'done';
        updates.parse = 'done';
        updates.output = 'active';
      } else if (stage === 'DONE') {
        updates.context = 'done';
        updates.prompt = 'done';
        updates.api = 'done';
        updates.parse = 'done';
        updates.output = 'done';
      }

      return steps.map((step) => {
        if (finalStatus === 'aborted' && step.state === 'active') {
          return { ...step, state: 'aborted' };
        }
        if (finalStatus === 'error' && step.state === 'active') {
          return { ...step, state: 'error' };
        }
        const next = updates[step.key];
        if (!next) return step;
        const u = setState(step.key, next);
        return { ...step, state: u.state };
      });
    },
    []
  );

  const flushStreamBuffer = useCallback((onlyIfRunId?: string) => {
    if (streamRafRef.current !== null) {
      cancelAnimationFrame(streamRafRef.current);
      streamRafRef.current = null;
    }
    const buf = streamBufferRef.current;
    if (!buf) return;
    if (onlyIfRunId && buf.runId !== onlyIfRunId) return;
    streamBufferRef.current = null;
    if (!isMountedRef.current) return;
    if (!buf.text && !buf.reasoning && !buf.model && !buf.fallbackFrom && !buf.resetStream) {
      return;
    }
    setTraceRuns((prev) =>
      prev.map((run) => {
        if (run.id !== buf.runId) return run;
        const baseText = buf.resetStream ? '' : run.streamText || '';
        const baseReasoning = buf.resetStream ? '' : run.streamReasoning || '';
        return {
          ...run,
          model: buf.model || run.model,
          fallbackFrom: buf.fallbackFrom || run.fallbackFrom,
          streamText: buf.text ? baseText + buf.text : buf.resetStream ? '' : run.streamText,
          streamReasoning: buf.reasoning
            ? baseReasoning + buf.reasoning
            : buf.resetStream
              ? ''
              : run.streamReasoning,
        };
      })
    );
  }, []);

  const enqueueStreamChunk = useCallback(
    (runId: string, chunk: AiStreamChunkPayload) => {
      if (!isMountedRef.current) return;
      let buf = streamBufferRef.current;
      if (!buf || buf.runId !== runId) {
        if (buf) flushStreamBuffer();
        buf = { runId, text: '', reasoning: '' };
        streamBufferRef.current = buf;
      }
      if (chunk.type === 'model') {
        if (chunk.model) buf.model = chunk.model;
        if (chunk.fallbackFrom) {
          buf.fallbackFrom = chunk.fallbackFrom;
          buf.resetStream = true;
          buf.text = '';
          buf.reasoning = '';
        }
        flushStreamBuffer(runId);
        return;
      }
      if (chunk.type === 'reasoning' && chunk.delta) {
        buf.reasoning += chunk.delta;
      } else if (chunk.type === 'text' && chunk.delta) {
        buf.text += chunk.delta;
      } else {
        return;
      }
      if (streamRafRef.current === null) {
        streamRafRef.current = requestAnimationFrame(() => {
          streamRafRef.current = null;
          flushStreamBuffer();
        });
      }
    },
    [flushStreamBuffer]
  );

  const appendTraceEvent = useCallback(
    (
      runId: string,
      payload: AiTraceCallbackPayload,
      options?: {
        status?: AiTraceRunStatus;
        endedAt?: number;
        errorMessage?: string;
        drawCount?: number;
        fallbackStreamText?: string;
      }
    ) => {
      if (!isMountedRef.current) return;
      flushStreamBuffer(runId);
      const ev: AiTraceEvent = {
        id: `${runId}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        time: Date.now(),
        stage: payload.stage,
        level: payload.level,
        message: payload.message,
        detail: payload.detail,
      };
      setTraceRuns((prev) =>
        prev.map((run) => {
          if (run.id !== runId) return run;
          const nextStatus = options?.status || run.status;
          return {
            ...run,
            status: nextStatus,
            endedAt: options?.endedAt !== undefined ? options.endedAt : run.endedAt,
            errorMessage: options?.errorMessage !== undefined ? options.errorMessage : run.errorMessage,
            drawCount: options?.drawCount !== undefined ? options.drawCount : run.drawCount,
            provider: payload.meta?.provider || run.provider,
            model: payload.meta?.model || run.model,
            latencyMs: payload.meta?.latencyMs !== undefined ? payload.meta.latencyMs : run.latencyMs,
            promptChars: payload.meta?.promptChars !== undefined ? payload.meta.promptChars : run.promptChars,
            candleCount: payload.meta?.candleCount !== undefined ? payload.meta.candleCount : run.candleCount,
            indicatorCount:
              payload.meta?.indicatorCount !== undefined ? payload.meta.indicatorCount : run.indicatorCount,
            promptTokens: payload.meta?.promptTokens !== undefined ? payload.meta.promptTokens : run.promptTokens,
            completionTokens:
              payload.meta?.completionTokens !== undefined ? payload.meta.completionTokens : run.completionTokens,
            fallbackFrom: payload.meta?.fallbackFrom || run.fallbackFrom,
            fromCache: payload.meta?.fromCache !== undefined ? payload.meta.fromCache : run.fromCache,
            cognitiveMode: payload.meta?.cognitiveMode || run.cognitiveMode,
            ragCount: payload.meta?.ragCount !== undefined ? payload.meta.ragCount : run.ragCount,
            sources: payload.meta?.sources || run.sources,
            agentSteps: payload.meta?.agentSteps || run.agentSteps,
            streamText:
              run.streamText && run.streamText.length > 0
                ? run.streamText
                : options?.fallbackStreamText || run.streamText,
            steps: applyTraceStageToSteps(run.steps, payload.stage, options?.status),
            events: [...run.events, ev].slice(-80),
          };
        })
      );
    },
    [applyTraceStageToSteps, flushStreamBuffer]
  );

  // Single authoritative cancellation helper so UI can never stay stuck loading
  const cancelActiveRequest = useCallback(
    (reason = 'Dihentikan oleh pengguna') => {
      requestSeqRef.current += 1;
      if (errorResetTimerRef.current !== null) {
        window.clearTimeout(errorResetTimerRef.current);
        errorResetTimerRef.current = null;
      }
      if (activeAbortCtrl.current) {
        const ctrl = activeAbortCtrl.current;
        activeAbortCtrl.current = null;
        try {
          ctrl.abort();
        } catch {
          // ignore
        }
      }
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      const runningId = activeRunIdRef.current;
      if (runningId) {
        activeRunIdRef.current = null;
        setActiveRunId(null);
        appendTraceEvent(
          runningId,
          {
            stage: 'ABORT',
            level: 'warn',
            message: reason,
          },
          { status: 'aborted', endedAt: Date.now() }
        );
      }
      isLoadingRef.current = false;
      setIsLoading(false);
    },
    [appendTraceEvent]
  );

  // Cleanup on unmount - leaves speechService playing in background per user requirement
  useEffect(() => {
    return () => {
      isMountedRef.current = false;
      requestSeqRef.current += 1;
      if (errorResetTimerRef.current !== null) {
        window.clearTimeout(errorResetTimerRef.current);
        errorResetTimerRef.current = null;
      }
      if (activeAbortCtrl.current) {
        try {
          activeAbortCtrl.current.abort();
        } catch {}
        activeAbortCtrl.current = null;
      }
      // Note: Do NOT stop speechService here. Mentor Trading MasterFX remains active in background.
      voiceRecognitionService.abortListening();
      voiceRecognitionService.releaseMicrophone();
      if (animFrameRef.current) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      if (streamRafRef.current !== null) {
        cancelAnimationFrame(streamRafRef.current);
        streamRafRef.current = null;
      }
      streamBufferRef.current = null;
    };
  }, []);

  // Switch chat session immediately when currentSymbol changes
  useEffect(() => {
    if (lastSymbolIdRef.current !== currentSymbol.id) {
      lastSymbolIdRef.current = currentSymbol.id;
      cancelActiveRequest('Pair berganti');
      speechService.stop();
      voiceRecognitionService.abortListening();
      setIsSpeakingActive(false);
      setSpeakingMessageId(null);
      setErrorNotice(null);
      setVoiceState('idle');
      setTranscribedText('');
      setCurrentAiSentence('');
      setPendingDrawingConfirm(null);

      const symbolKey = `masterfx_ai_chat_${currentSymbol.id}`;
      try {
        const saved =
          localStorage.getItem(symbolKey) ||
          sessionStorage.getItem(symbolKey) ||
          sessionStorage.getItem(`master_scalping_ai_chat_${currentSymbol.id}`);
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

  // Persist messages strictly scoped to the active symbol (localStorage + sessionStorage backup)
  useEffect(() => {
    const symbolKey = `masterfx_ai_chat_${currentSymbol.id}`;
    try {
      if (messages.length > 0) {
        const serialized = JSON.stringify(messages.slice(-30));
        try {
          localStorage.setItem(symbolKey, serialized);
        } catch {
          // fallback if localStorage quota reached
        }
        sessionStorage.setItem(symbolKey, serialized);
      } else {
        localStorage.removeItem(symbolKey);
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
        cancelActiveRequest('Modal ditutup');
        setMessages((prev) =>
          prev
            .map((m) => (m.isTyping ? { ...m, isTyping: false } : m))
            .filter((m) => !(m.role === 'assistant' && !m.content && !m.displayedContent))
        );
        setVoiceState(speechService.isSpeaking() ? 'speaking' : 'idle');
        voiceRecognitionService.abortListening();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, showResetConfirm, cancelActiveRequest, setMessages, onClose]);

  // Clear chat history for the active symbol
  const handleClearHistory = useCallback(() => {
    cancelActiveRequest('Riwayat direset');
    speechService.stop();
    voiceRecognitionService.abortListening();
    setIsSpeakingActive(false);
    setSpeakingMessageId(null);
    setMessages([]);
    setErrorNotice(null);
    setVoiceState('idle');
    setTranscribedText('');
    setCurrentAiSentence('');
    setPendingDrawingConfirm(null);
    try {
      const symbolKey = `masterfx_ai_chat_${currentSymbol.id}`;
      localStorage.removeItem(symbolKey);
      sessionStorage.removeItem(symbolKey);
      sessionStorage.removeItem(`master_scalping_ai_chat_${currentSymbol.id}`);
    } catch {
      // ignore
    }
    onClearAiExecutionPlan?.(currentSymbol.id);
  }, [currentSymbol.id, cancelActiveRequest, setMessages, onClearAiExecutionPlan]);

  // Execute or cancel pending chart drawing confirmation (safe default: keep existing untouched)
  const handleConfirmPendingDrawing = useCallback(
    (action: 'append' | 'replace' | 'delete' | 'cancel') => {
      const pending = pendingDrawingConfirm;
      if (!pending) return;
      setPendingDrawingConfirm(null);

      if (action === 'cancel') {
        const cancelNote =
          pending.kind === 'confirm_delete'
            ? '\n\n_Penghapusan dibatalkan — gambar chart sebelumnya tetap tersimpan._'
            : '\n\n_Gambar chart sebelumnya tetap dipertahankan._';
        setMessages((prev) =>
          prev.map((m) =>
            m.id === pending.messageId && !m.content.includes('tetap dipertahankan') && !m.content.includes('tetap tersimpan')
              ? {
                  ...m,
                  content: `${m.content}${cancelNote}`,
                  displayedContent: `${m.displayedContent || m.content}${cancelNote}`,
                }
              : m
          )
        );
        return;
      }

      if (pending.kind === 'confirm_delete' && action === 'delete' && onApplyAllChartDrawings) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === pending.messageId
              ? {
                  ...m,
                  chartDrawCount: pending.deletedCount,
                  chartDrawLabels: pending.summaryLabels.length > 0 ? pending.summaryLabels : undefined,
                }
              : m
          )
        );
        onClose();
        window.setTimeout(() => {
          onApplyAllChartDrawings(pending.symbolId, pending.nextStrokes, {
            animateIds: pending.animateIds,
            label: pending.label,
          });
        }, 120);
        return;
      }

      if (pending.kind === 'replace_or_append') {
        if (action === 'append' && onApplyAllChartDrawings) {
          const existingIds = new Set(existingPenStrokes.map((s) => s.id));
          const stamp = Date.now();
          const uniqueNew = pending.newStrokes.map((s, idx) =>
            existingIds.has(s.id)
              ? { ...s, id: `${s.id}_add_${stamp}_${idx}` }
              : s
          );
          const merged = [...existingPenStrokes, ...uniqueNew];
          const newIds = uniqueNew.map((s) => s.id);
          setMessages((prev) =>
            prev.map((m) =>
              m.id === pending.messageId
                ? {
                    ...m,
                    chartDrawCount: uniqueNew.length,
                    chartDrawLabels: pending.summaryLabels.length > 0 ? pending.summaryLabels : undefined,
                  }
                : m
            )
          );
          onClose();
          window.setTimeout(() => {
            onApplyAllChartDrawings(pending.symbolId, merged, {
              animateIds: newIds,
              label:
                pending.summaryLabels.length > 0
                  ? `AI +${uniqueNew.length}: ${pending.summaryLabels.slice(0, 2).join(', ')}`
                  : `AI: +${uniqueNew.length} gambar baru`,
            });
          }, 120);
          return;
        }
        if (action === 'replace' && onApplyAiChartDrawings) {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === pending.messageId
                ? {
                    ...m,
                    chartDrawCount: pending.newStrokes.length,
                    chartDrawLabels: pending.summaryLabels.length > 0 ? pending.summaryLabels : undefined,
                  }
                : m
            )
          );
          onClose();
          window.setTimeout(() => {
            onApplyAiChartDrawings(pending.symbolId, pending.newStrokes, { animate: true });
          }, 120);
        }
      }
    },
    [pendingDrawingConfirm, existingPenStrokes, onApplyAllChartDrawings, onApplyAiChartDrawings, onClose, setMessages]
  );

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

  // Text-to-speech reading for assistant messages (per-bubble toggle)
  const handleSpeakText = useCallback((messageId: string, text: string) => {
    const cleanText = stripAiChartDrawBlocks(text || '').trim();
    if (!cleanText) return;
    speechService.prime();
    if (speechService.isSpeaking() && speakingMessageId === messageId) {
      speechService.stop();
      setIsSpeakingActive(false);
      setSpeakingMessageId(null);
      setVoiceState('idle');
      setCurrentAiSentence('');
      return;
    }
    isMicMutedRef.current = true;
    setIsMicMuted(true);
    voiceRecognitionService.pauseForAiSpeaking();
    setSpeakingMessageId(messageId);
    setVoiceState('speaking');
    setIsSpeakingActive(true);
    const started = speechService.speak(cleanText, 'auto', () => {
      setIsSpeakingActive(false);
      setSpeakingMessageId(null);
      setVoiceState('idle');
      setCurrentAiSentence('');
    });
    if (!started) {
      setIsSpeakingActive(false);
      setSpeakingMessageId(null);
      setVoiceState('idle');
    }
  }, [speakingMessageId]);

  // Immediate send message with monotonic request guard, clean replacement & live terminal tracing
  const handleSendMessage = useCallback(
    async (textToSend?: string, sendOpts?: { skipCache?: boolean }) => {
      const query = (textToSend !== undefined ? textToSend : inputMessage).trim();
      if (!query) return;

      speechService.prime();
      // Cancel any previous in-flight request FIRST so old listeners never clobber new state
      const wasInterrupted = Boolean(activeAbortCtrl.current || isLoadingRef.current);
      cancelActiveRequest(wasInterrupted ? 'Diganti dengan perintah baru' : 'Reset sebelum permintaan baru');

      // Stop any ongoing speech cleanly after bumping requestSeqRef
      speechService.stop();
      setIsSpeakingActive(false);
      setSpeakingMessageId(null);

      recordAiMindMapCommand(query, currentSymbol.code);
      setMindMapUpdateNonce((n) => n + 1);

      // Turn mic off cleanly once user sends a message
      isMicMutedRef.current = true;
      setIsMicMuted(true);
      voiceRecognitionService.stopListening();
      setAudioLevel(0);

      // Create fresh request ID & AbortController
      const reqId = ++requestSeqRef.current;
      const reqController = new AbortController();
      activeAbortCtrl.current = reqController;
      const reqSignal = reqController.signal;

      const targetSymbolId = currentSymbol.id;
      const targetSymbolCode = currentSymbol.code;
      const tfLabel = humanTf(undefined, granularity);
      const liveCfg = aiConfigService.getState();
      const activeProviderName = 'xemarux';
      const activeModelId = liveCfg.xemaruxModel || 'XemaruX AI';
      const activeModelDisplay = activeXemaruxModelName;

      // Create a new trace run in the Terminal Sandbox
      const runId = `run-${Date.now()}-${reqId}`;
      const newRun: AiTraceRun = {
        id: runId,
        query,
        symbol: targetSymbolCode,
        timeframe: tfLabel,
        provider: activeProviderName,
        model: activeModelId,
        status: 'running',
        startedAt: Date.now(),
        steps: applyTraceStageToSteps(createInitialTraceSteps(), 'INIT'),
        events: [
          {
            id: `${runId}-init`,
            time: Date.now(),
            stage: 'INIT',
            level: 'info',
            message: `Memulai proses AI untuk ${targetSymbolCode} (${tfLabel})`,
            detail: `Engine: ${activeProviderName.toUpperCase()} • ${activeModelDisplay}`,
          },
        ],
      };
      activeRunIdRef.current = runId;
      setActiveRunId(runId);
      setTraceRuns((prev) => [...prev.slice(-9), newRun]);

      const skipCache = Boolean(sendOpts?.skipCache || shouldSkipNextCacheRef.current || wasInterrupted);
      shouldSkipNextCacheRef.current = false;

      const isCurrent = () =>
        isMountedRef.current &&
        reqId === requestSeqRef.current &&
        !reqSignal.aborted &&
        lastSymbolIdRef.current === targetSymbolId;

      // Snapshot clean conversation history BEFORE inserting the new turn (never pass stale interrupted placeholder)
      const prevMessages = messagesRef.current;
      const cleanHistory = (() => {
        const lastIdx = prevMessages.length - 1;
        if (
          lastIdx >= 0 &&
          prevMessages[lastIdx].role === 'assistant' &&
          (prevMessages[lastIdx].isTyping || !prevMessages[lastIdx].content)
        ) {
          return prevMessages.slice(0, Math.max(0, lastIdx - 1));
        }
        return prevMessages;
      })();

      const userMsg: ChatMessage = {
        id: `user-${Date.now()}-${reqId}`,
        role: 'user',
        content: query,
        timestamp: new Date(),
      };

      const placeholderId = `assistant-${Date.now()}-${reqId}`;
      const placeholderAiMsg: ChatMessage = {
        id: placeholderId,
        role: 'assistant',
        content: '',
        displayedContent: '',
        isTyping: true,
        timestamp: new Date(),
        service: `Mentor Trading MasterFX (${activeModelDisplay})`,
      };

      // Replace interrupted turn immediately so follow-up commands take over cleanly
      setMessages((prev) => {
        const lastIdx = prev.length - 1;
        if (
          lastIdx >= 0 &&
          prev[lastIdx].role === 'assistant' &&
          (prev[lastIdx].isTyping || (!prev[lastIdx].content && !prev[lastIdx].displayedContent))
        ) {
          const base = prev.slice(0, Math.max(0, lastIdx - 1));
          return [...base, userMsg, placeholderAiMsg];
        }
        return [...prev, userMsg, placeholderAiMsg];
      });

      setInputMessage('');
      setIsModelMenuOpen(false);
      setIsModeMenuOpen(false);
      setPendingDrawingConfirm(null);
      isLoadingRef.current = true;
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
        chartSettings,
        newsHeadlines,
        upcomingEvents,
        journalData: journalSnapshot,
        activeTab,
        userName: traderName,
        userFullName: traderName,
        existingDrawings: existingPenStrokes,
        selectedDrawingId: selectedPenStrokeId,
      };

      try {
        const response = await aiChatService.sendChatMessage(
          query,
          context,
          cleanHistory,
          reqSignal,
          {
            skipCache,
            reasoningMode: cognitiveMode,
            onTrace: (payload) => {
              if (reqId === requestSeqRef.current) {
                appendTraceEvent(runId, payload);
              }
            },
            onStreamChunk: (chunk) => {
              if (reqId === requestSeqRef.current) {
                enqueueStreamChunk(runId, chunk);
              }
            },
          }
        );

        if (!isCurrent()) {
          return;
        }

        const fullResponse =
          typeof response?.response === 'string'
            ? response.response
            : String(response?.response ?? '');

        const isDarkUi =
          typeof document !== 'undefined' &&
          document.documentElement.classList.contains('dark');
        const activeCandleTheme = resolveAiCandleThemePalette(chartSettings, isDarkUi);
        const rawChartCommands = Array.isArray(response.chartDrawings)
          ? response.chartDrawings
          : [];
        const validatedChartReport =
          rawChartCommands.length > 0
            ? validateAiChartDrawings(rawChartCommands, candles, granularity, currentPrice)
            : null;
        const validatedChartCommands = validatedChartReport ? validatedChartReport.accepted : [];

        if (
          validatedChartReport &&
          (validatedChartReport.repairedCount > 0 ||
            validatedChartReport.rejectedCount > 0 ||
            validatedChartReport.deduplicatedCount > 0)
        ) {
          appendTraceEvent(runId, {
            stage: 'PARSE',
            level: validatedChartReport.rejectedCount > 0 ? 'warn' : 'info',
            message: `Validasi gambar chart: ${validatedChartCommands.length} valid`,
            detail: [
              validatedChartReport.repairedCount > 0
                ? `${validatedChartReport.repairedCount} dikoreksi`
                : '',
              validatedChartReport.deduplicatedCount > 0
                ? `${validatedChartReport.deduplicatedCount} duplikat dihapus`
                : '',
              validatedChartReport.rejectedCount > 0
                ? `${validatedChartReport.rejectedCount} ditolak`
                : '',
            ]
              .filter(Boolean)
              .join(' • '),
          });
        }

        const hasMutationCommands = Boolean(
          validatedChartCommands.some(
            (c) => c.action === 'modify' || c.action === 'delete' || c.action === 'clear_all'
          )
        );
        const directEditCommands =
          !hasMutationCommands && isExplicitChartEditRequest(query)
            ? parseDirectDrawingEditFromUserMessage(query, currentPrice)
            : [];
        const mutationCommands = hasMutationCommands
          ? validatedChartCommands
          : directEditCommands;

        let appliedDrawCount = 0;
        let appliedDrawLabels: string[] = [];
        let startPendingChartAnimation: (() => void) | null = null;
        let awaitingDrawingConfirm = false;

        if (
          mutationCommands.length > 0 &&
          existingPenStrokes.length > 0 &&
          onApplyAllChartDrawings
        ) {
          const mutResult = applyAiDrawingMutations({
            existingStrokes: existingPenStrokes,
            selectedStrokeId: selectedPenStrokeId,
            symbolId: targetSymbolId,
            candles,
            granularity,
            referencePrice: currentPrice,
            commands: mutationCommands,
            isDarkTheme: activeCandleTheme.isDark,
            candleTheme: activeCandleTheme,
          });
          if (mutResult.changed) {
            const animIds = [...mutResult.modifiedIds, ...mutResult.addedIds];
            const mutationLabel =
              mutResult.summaryLabels.length > 0
                ? `AI: ${mutResult.summaryLabels.slice(0, 2).join(', ')}`
                : 'Modifikasi Gambar oleh AI';

            // Always ask inline confirmation before deleting or clearing existing chart drawings
            if (mutResult.deletedCount > 0 && hasDestructiveDrawingCommands(mutationCommands)) {
              awaitingDrawingConfirm = true;
              setPendingDrawingConfirm({
                kind: 'confirm_delete',
                messageId: placeholderId,
                symbolId: targetSymbolId,
                nextStrokes: mutResult.nextStrokes,
                deletedCount: mutResult.deletedCount,
                summaryLabels: mutResult.summaryLabels,
                animateIds: animIds,
                label: mutationLabel,
              });
              appendTraceEvent(runId, {
                stage: 'DRAW',
                level: 'warn',
                message: `Menunggu konfirmasi hapus ${mutResult.deletedCount} gambar chart`,
                detail: mutResult.summaryLabels.slice(0, 3).join(', ') || undefined,
              });
            } else {
              // Non-destructive modify/add refinement applies safely while keeping all other drawings
              if (animIds.length > 0) {
                startPendingChartAnimation = () => {
                  onApplyAllChartDrawings(targetSymbolId, mutResult.nextStrokes, {
                    animateIds: animIds,
                    label: mutationLabel,
                  });
                };
              } else {
                onApplyAllChartDrawings(targetSymbolId, mutResult.nextStrokes, {
                  animateIds: animIds,
                  label: mutationLabel,
                });
              }
              appliedDrawCount =
                mutResult.modifiedIds.length + mutResult.addedIds.length + mutResult.deletedCount;
              appliedDrawLabels = mutResult.summaryLabels;
            }
          }
        } else if (validatedChartCommands.length > 0) {
          const chartDrawResult = buildAiChartPenStrokes({
            symbolId: targetSymbolId,
            granularity,
            referencePrice: currentPrice,
            rawCommands: validatedChartCommands,
            candles,
            isDarkTheme: activeCandleTheme.isDark,
            candleTheme: activeCandleTheme,
            existingStrokes: existingPenStrokes,
          });

          if (chartDrawResult.strokes.length > 0) {
            if (existingPenStrokes.length > 0 && onApplyAllChartDrawings) {
              // Never silently overwrite previous drawings — ask inline: Append / Replace / Cancel
              awaitingDrawingConfirm = true;
              setPendingDrawingConfirm({
                kind: 'replace_or_append',
                messageId: placeholderId,
                symbolId: targetSymbolId,
                newStrokes: chartDrawResult.strokes,
                summaryLabels: chartDrawResult.summaryLabels,
                existingCount: existingPenStrokes.length,
              });
              appendTraceEvent(runId, {
                stage: 'DRAW',
                level: 'warn',
                message: `Menunggu konfirmasi: ${chartDrawResult.strokes.length} gambar baru vs ${existingPenStrokes.length} tersimpan`,
                detail: chartDrawResult.summaryLabels.slice(0, 3).join(', ') || undefined,
              });
            } else if (onApplyAiChartDrawings) {
              startPendingChartAnimation = () => {
                onApplyAiChartDrawings(targetSymbolId, chartDrawResult.strokes, { animate: true });
              };
              appliedDrawCount = chartDrawResult.strokes.length;
              appliedDrawLabels = chartDrawResult.summaryLabels;
            }
          }
        }

        if (appliedDrawCount > 0) {
          appendTraceEvent(
            runId,
            {
              stage: 'DRAW',
              level: 'success',
              message: `Menerapkan ${appliedDrawCount} gambar chart otomatis`,
              detail: appliedDrawLabels.slice(0, 3).join(', ') || undefined,
            },
            { drawCount: appliedDrawCount }
          );
        }

        if (animFrameRef.current) {
          cancelAnimationFrame(animFrameRef.current);
          animFrameRef.current = null;
        }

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
                  chartDrawCount: appliedDrawCount > 0 ? appliedDrawCount : undefined,
                  chartDrawLabels: appliedDrawLabels.length > 0 ? appliedDrawLabels : undefined,
                  cognitiveMode: response.cognitiveMode,
                  sources: response.sources,
                  agentSteps: response.agentSteps,
                }
              : m
          )
        );

        isLoadingRef.current = false;
        setIsLoading(false);

        if (appliedDrawCount > 0 && !awaitingDrawingConfirm) {
          onClose();
          if (startPendingChartAnimation) {
            const runDraw = startPendingChartAnimation;
            window.setTimeout(() => {
              runDraw();
            }, 140);
          }
        }

        const onSpeechFinish = () => {
          if (reqId !== requestSeqRef.current || !isMountedRef.current) return;
          setIsSpeakingActive(false);
          setSpeakingMessageId(null);
          setVoiceState('idle');
          setCurrentAiSentence('');
          setTranscribedText('');
        };

        setSpeakingMessageId(placeholderId);
        const spoken = speechService.speak(fullResponse, 'auto', onSpeechFinish);
        if (spoken) {
          setIsSpeakingActive(true);
          setVoiceState('speaking');
          appendTraceEvent(runId, {
            stage: 'TTS',
            level: 'info',
            message: 'Memutar suara Mentor Trading MasterFX',
          });
        } else {
          setIsSpeakingActive(false);
          setSpeakingMessageId(null);
          onSpeechFinish();
        }

        activeRunIdRef.current = null;
        setActiveRunId(null);
        appendTraceEvent(
          runId,
          {
            stage: 'DONE',
            level: 'success',
            message: `Selesai (${response.model || activeModelId})`,
            detail: [
              response.fromCache
                ? 'Cache instan'
                : typeof response.latencyMs === 'number'
                  ? `Latensi ${response.latencyMs.toLocaleString('id-ID')} ms`
                  : '',
              `${fullResponse.length.toLocaleString('id-ID')} karakter`,
            ]
              .filter(Boolean)
              .join(' • '),
            meta: {
              model: response.model || activeModelId,
              latencyMs: response.latencyMs,
              promptTokens: response.usage?.promptTokens,
              completionTokens: response.usage?.completionTokens,
              fromCache: response.fromCache,
            },
          },
          {
            status: 'done',
            endedAt: Date.now(),
            drawCount: appliedDrawCount,
            fallbackStreamText: fullResponse || undefined,
          }
        );

        const activeSentence =
          speechService.getCurrentSentence() ||
          fullResponse.split(/(?<=[.!?\n])\s+/)[0]?.trim() ||
          '';
        if (activeSentence) {
          setCurrentAiSentence(activeSentence);
        }

        window.setTimeout(() => {
          messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
        }, 0);
      } catch (err: any) {
        if (reqId !== requestSeqRef.current || !isMountedRef.current) {
          return;
        }
        const isUserAbort = reqSignal.aborted;
        if (isUserAbort) {
          setMessages((prev) => prev.filter((m) => m.id !== placeholderId));
          return;
        }
        const isTimeout = err?.name === 'AbortError';
        const msg = isTimeout
          ? err?.message || 'Permintaan ke AI timeout. Silakan coba lagi atau ganti model.'
          : err?.message || 'Gagal memproses analisa. Silakan periksa koneksi internet Anda.';

        shouldSkipNextCacheRef.current = true;
        activeRunIdRef.current = null;
        setActiveRunId(null);
        appendTraceEvent(
          runId,
          {
            stage: 'ERROR',
            level: 'error',
            message: isTimeout ? 'Permintaan melebihi batas waktu (timeout)' : 'Gagal memproses permintaan AI',
            detail: msg,
          },
          { status: 'error', endedAt: Date.now(), errorMessage: msg }
        );

        setMessages((prev) => prev.filter((m) => m.id !== placeholderId));
        setErrorNotice(msg);
        isLoadingRef.current = false;
        setIsLoading(false);
        setVoiceState('error');

        if (errorResetTimerRef.current !== null) {
          window.clearTimeout(errorResetTimerRef.current);
        }
        errorResetTimerRef.current = window.setTimeout(() => {
          errorResetTimerRef.current = null;
          if (isMountedRef.current && reqId === requestSeqRef.current && voiceStateRef.current === 'error') {
            setVoiceState('idle');
            setErrorNotice(null);
          }
        }, 6000);
      } finally {
        if (activeAbortCtrl.current === reqController) {
          activeAbortCtrl.current = null;
        }
        if (reqId === requestSeqRef.current && isMountedRef.current) {
          if (activeRunIdRef.current === runId) {
            activeRunIdRef.current = null;
            setActiveRunId(null);
          }
          isLoadingRef.current = false;
          setIsLoading(false);
          if (voiceStateRef.current === 'thinking') {
            setVoiceState(speechService.isSpeaking() ? 'speaking' : 'idle');
          }
        }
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
      chartSettings,
      newsHeadlines,
      upcomingEvents,
      activeTab,
      activeXemaruxModelName,
      setMessages,
      traderName,
      onApplyAiChartDrawings,
      onApplyAllChartDrawings,
      existingPenStrokes,
      selectedPenStrokeId,
      onClose,
      cancelActiveRequest,
      appendTraceEvent,
      enqueueStreamChunk,
      applyTraceStageToSteps,
    ]
  );

  const handleSendMessageRef = useRef(handleSendMessage);
  handleSendMessageRef.current = handleSendMessage;

  const voiceStateRef = useRef(voiceState);
  useEffect(() => {
    voiceStateRef.current = voiceState;
  }, [voiceState]);

  // Tap-to-speak single-utterance voice dictation (never stays hot automatically)
  const startVoiceListening = useCallback(async () => {
    if (isMicMutedRef.current) return;
    if (voiceRecognitionService.isListening()) return;

    speechService.prime();
    setErrorNotice(null);
    if (speechService.isSpeaking()) {
      speechService.stop();
      setIsSpeakingActive(false);
      setCurrentAiSentence('');
    }
    setTranscribedText('');
    setVoiceState('listening');

    const started = await voiceRecognitionService.startListening({
      continuous: false,
      lang: 'id-ID',
      onStart: () => {
        if (!speechService.isSpeaking() && voiceStateRef.current !== 'thinking') {
          setVoiceState('listening');
        }
      },
      onUserBeganSpeaking: () => {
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
        const cleaned = transcript.trim();
        // Immediately deactivate microphone after capturing one spoken request
        isMicMutedRef.current = true;
        setIsMicMuted(true);
        voiceRecognitionService.stopListening();
        setAudioLevel(0);
        if (cleaned) {
          setTranscribedText(cleaned);
          handleSendMessageRef.current(cleaned);
        } else {
          setVoiceState('idle');
        }
      },
      onError: (errMsg) => {
        isMicMutedRef.current = true;
        setIsMicMuted(true);
        setAudioLevel(0);
        setVoiceState('error');
        setErrorNotice(errMsg);
      },
      onEnd: () => {
        isMicMutedRef.current = true;
        setIsMicMuted(true);
        setAudioLevel(0);
        if (voiceStateRef.current === 'listening') {
          setVoiceState('idle');
        }
      },
      onAudioLevel: (lvl) => {
        setAudioLevel(lvl);
      },
    });

    if (!started && !voiceRecognitionService.isListening()) {
      isMicMutedRef.current = true;
      setIsMicMuted(true);
      setAudioLevel(0);
      if (voiceStateRef.current === 'listening') {
        setVoiceState('idle');
      }
    }
  }, []);

  useEffect(() => {
    startVoiceListeningRef.current = startVoiceListening;
  }, [startVoiceListening]);

  // Do NOT auto-activate microphone on open; only sync speaking state and stop mic on close
  useEffect(() => {
    if (isOpen) {
      speechService.prime();
      if (speechService.isSpeaking()) {
        setVoiceState('speaking');
        setCurrentAiSentence(speechService.getCurrentSentence());
      } else if (voiceStateRef.current === 'listening') {
        setVoiceState('idle');
      }
    } else {
      isMicMutedRef.current = true;
      setIsMicMuted(true);
      setIsModelMenuOpen(false);
      voiceRecognitionService.abortListening();
      setAudioLevel(0);
      if (voiceStateRef.current === 'listening') {
        setVoiceState('idle');
      }
    }
  }, [isOpen]);

  // Verify active AI model when modal opens; auto-discover and switch to an Online model if Offline
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const ensureOnlineModel = async () => {
      const state = aiConfigService.getState();
      if (state.xemaruxConnected) {
        const lastCheck = state.xemaruxAccount?.checkedAt || 0;
        if (!lastCheck || Date.now() - lastCheck > 30 * 1000) {
          void aiConfigService.refreshXemaruxStatus();
        }
        return;
      }
      if (!cancelled) {
        void aiConfigService.restoreXemaruxSession();
      }
    };

    void ensureOnlineModel();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  // Stop active AI generation and/or speech output cleanly
  const handleStopAiOutput = useCallback(() => {
    shouldSkipNextCacheRef.current = true;
    cancelActiveRequest('Dihentikan oleh pengguna');
    speechService.stop();
    setIsSpeakingActive(false);
    setSpeakingMessageId(null);
    setCurrentAiSentence('');
    setVoiceState('idle');
    setMessages((prev) =>
      prev
        .map((m) => (m.isTyping ? { ...m, isTyping: false } : m))
        .filter((m) => !(m.role === 'assistant' && !m.content && !m.displayedContent))
    );
  }, [cancelActiveRequest, setMessages]);

  // Toggle microphone manually (push-to-talk / tap-only)
  const toggleMicMute = useCallback(() => {
    if (isMicMuted || !voiceRecognitionService.isListening()) {
      isMicMutedRef.current = false;
      setIsMicMuted(false);
      startVoiceListening();
    } else {
      isMicMutedRef.current = true;
      setIsMicMuted(true);
      voiceRecognitionService.stopListening();
      setAudioLevel(0);
      setVoiceState('idle');
    }
  }, [isMicMuted, startVoiceListening]);

  // Hologram Orb Click: Interrupt or toggle mic explicitly
  const handleOrbClick = useCallback(() => {
    speechService.prime();

    if (voiceState === 'listening') {
      isMicMutedRef.current = true;
      setIsMicMuted(true);
      voiceRecognitionService.stopListening();
      setAudioLevel(0);
      if (transcribedText.trim()) {
        handleSendMessage(transcribedText.trim());
      } else {
        setVoiceState('idle');
      }
    } else if (voiceState === 'speaking') {
      speechService.stop();
      setIsSpeakingActive(false);
      setVoiceState('idle');
      setCurrentAiSentence('');
    } else if (voiceState === 'thinking') {
      handleStopAiOutput();
    } else {
      isMicMutedRef.current = false;
      setIsMicMuted(false);
      startVoiceListening();
    }
  }, [voiceState, transcribedText, handleSendMessage, handleStopAiOutput, startVoiceListening]);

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
        <header className="relative z-40 shrink-0 px-3 sm:px-4 pt-3 pb-2 select-none">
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

              {/* Close Button - Cancels active generation cleanly while keeping speech active in background */}
              <button
                type="button"
                id="btn_close_ai_analysis"
                onClick={() => {
                  cancelActiveRequest('Modal ditutup');
                  setMessages((prev) =>
                    prev
                      .map((m) => (m.isTyping ? { ...m, isTyping: false } : m))
                      .filter((m) => !(m.role === 'assistant' && !m.content && !m.displayedContent))
                  );
                  setVoiceState(speechService.isSpeaking() ? 'speaking' : 'idle');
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

        {/* ================= TOP SEGMENTED TABS: ASISTEN | RIWAYAT | TERMINAL ================= */}
        <nav
          aria-label="Navigasi Panel AI"
          className="relative z-30 shrink-0 px-3 sm:px-4 pb-2 select-none"
        >
          <div className="grid grid-cols-3 gap-0.5 sm:gap-1 p-1 rounded-full fintech-capsule">
            <button
              type="button"
              id="tab_ai_assistant"
              onClick={() => setCenterMode('anime')}
              className={`h-7 px-1 sm:px-2 rounded-full text-[9.5px] sm:text-[10px] font-mono-num font-bold uppercase tracking-wide sm:tracking-wider flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer active:scale-[0.98] ${
                centerMode === 'anime'
                  ? BTN_TAB_ACTIVE_FINTECH
                  : 'text-[#525252] dark:text-[#9ca3af] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
              }`}
            >
              <AudioLines className="w-3 h-3 shrink-0" />
              <span className="truncate">Asisten</span>
            </button>

            <button
              type="button"
              id="tab_ai_history"
              onClick={() => setCenterMode('history')}
              className={`h-7 px-1 sm:px-2 rounded-full text-[9.5px] sm:text-[10px] font-mono-num font-bold uppercase tracking-wide sm:tracking-wider flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer active:scale-[0.98] ${
                centerMode === 'history'
                  ? BTN_TAB_ACTIVE_FINTECH
                  : 'text-[#525252] dark:text-[#9ca3af] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
              }`}
            >
              <MessageSquare className="w-3 h-3 shrink-0" />
              <span className="truncate">Riwayat ({messages.length})</span>
            </button>

            <button
              type="button"
              id="tab_ai_terminal"
              onClick={() => setCenterMode('terminal')}
              className={`h-7 px-1 sm:px-2 rounded-full text-[9.5px] sm:text-[10px] font-mono-num font-bold uppercase tracking-wide sm:tracking-wider flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer active:scale-[0.98] relative ${
                centerMode === 'terminal'
                  ? BTN_TAB_ACTIVE_FINTECH
                  : 'text-[#525252] dark:text-[#9ca3af] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
              }`}
            >
              <Terminal className="w-3 h-3 shrink-0" />
              <span className="truncate">Terminal</span>
              {isLoading ? (
                <span className="w-1.5 h-1.5 rounded-full bg-[#ea580c] animate-pulse shrink-0" />
              ) : traceRuns.length > 0 && traceRuns[traceRuns.length - 1].status === 'error' ? (
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0" />
              ) : null}
            </button>
          </div>
        </nav>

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
                className="relative flex-1 min-h-0 flex flex-col items-center justify-between pt-0.5 pb-1.5 px-2.5 sm:px-4 overflow-hidden"
              >
                {/* Compact Active Model Sub-bar */}
                <div className="relative z-10 w-full flex items-center justify-center shrink-0">
                  <button
                    type="button"
                    id="btn_active_ai_model_pill"
                    onClick={() => onOpenAiSettings?.()}
                    disabled={!onOpenAiSettings}
                    title={`${activeXemaruxModelName} • ${
                      aiEngineCfg.xemaruxConnected
                        ? xemaruxBalanceShort || 'Terhubung'
                        : 'Belum login XemaruX'
                    }${onOpenAiSettings ? ' (Ketuk untuk ganti model)' : ''}`}
                    className={`h-7 px-2.5 sm:px-3 rounded-full fintech-chip text-[#131722] dark:text-[#e5e5e5] flex items-center gap-1.5 text-[10px] font-mono-num font-bold tracking-wide min-w-0 max-w-[92%] transition-colors ${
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
                      brand={`${activeXemaruxModelObj?.id || 'xemarux'} ${activeXemaruxModelName} ${activeXemaruxModelObj?.vendor || ''}`}
                      className="w-3.5 h-3.5 shrink-0"
                    />
                    <span className="truncate min-w-0">
                      {aiEngineCfg.xemaruxConnected
                        ? activeXemaruxModelName
                        : 'XemaruX · Login'}
                    </span>
                    {aiEngineCfg.xemaruxConnected && xemaruxBalancePill && (
                      <>
                        <span aria-hidden="true" className="text-[#a3a3a3] dark:text-[#525252] shrink-0">·</span>
                        <span className="whitespace-nowrap shrink-0 text-[#ea580c] dark:text-[#fb923c]">
                          {xemaruxBalancePill}
                        </span>
                      </>
                    )}
                  </button>
                </div>

                {/* Centered Avatar with Orbiting Head-Connected Mind Map & Unrestricted Voice Caption Block */}
                <div className="relative z-10 flex-1 w-full flex flex-col items-center justify-start sm:justify-center gap-2 min-h-0 py-1 overflow-y-auto no-scrollbar">
                  <div className="my-auto w-full flex flex-col items-center gap-2">
                    <AiMindMap
                      symbolDisplay={symDisplay}
                      messages={messages}
                      disabled={isLoading}
                      isOpen={isOpen && centerMode === 'anime'}
                      updateNonce={mindMapUpdateNonce}
                      onSelectCommand={handleSendMessage}
                    >
                      <AnimeSingleAssistantVisualizer
                        voiceState={voiceState}
                        audioLevel={audioLevel}
                        currentAiSentence={currentAiSentence}
                        onClick={handleOrbClick}
                        avatarSizeClassName="w-[180px] h-[180px] sm:w-[216px] sm:h-[216px]"
                        className="flex items-center justify-center cursor-pointer"
                      />
                    </AiMindMap>

                    {/* Live Voice Caption & Subtitle Display (unrestricted height so AI response never cuts off) */}
                    <div className="w-full min-h-[40px] flex flex-col items-center px-3 pt-1 pb-2 text-center shrink-0">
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
                          <div className="shrink-0">
                            <AnthropicThinkingIndicator size="md" />
                          </div>
                        </div>
                      )}
                      {voiceState === 'speaking' && (
                        <p
                          className="text-xs sm:text-[13.5px] text-[#131722] dark:text-[#e5e5e5] font-sans font-semibold leading-relaxed max-w-md break-words whitespace-pre-wrap"
                          dangerouslySetInnerHTML={{
                            __html: formatMarkdownInline(currentAiSentence || 'Menyuarakan analisa pasar...'),
                          }}
                        />
                      )}
                      {voiceState === 'idle' && (
                        <p className="text-[11px] sm:text-xs text-[#737373] dark:text-[#8a8a8a] font-sans leading-relaxed max-w-md">
                          Ketuk ikon mikrofon untuk bicara, tulis pertanyaan di bawah, atau pilih rekomendasi di sekeliling asisten.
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
              </motion.div>
            ) : centerMode === 'terminal' ? (
              <motion.div
                key="center-terminal"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.98 }}
                transition={{ duration: 0.16 }}
                className="relative flex-1 flex flex-col w-full min-h-0 overflow-hidden"
              >
                <AiTerminalSandbox runs={traceRuns} />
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
                <div className="shrink-0 z-30 px-3 sm:px-4 pt-0.5 pb-2 flex items-center justify-between gap-2 text-[10px] font-mono-num font-bold uppercase tracking-wider select-none">
                  <div className="flex items-center gap-1.5 px-2.5 sm:px-3 h-7 rounded-full fintech-capsule text-[#131722] dark:text-[#e5e5e5] min-w-0">
                    <MessageSquare className="w-3 h-3 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                    <span className="truncate">{symDisplay}</span>
                    <span className="shrink-0 text-[#737373] dark:text-[#8a8a8a]">({messages.length})</span>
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
                      const rawDisplay = msg.displayedContent !== undefined ? msg.displayedContent : msg.content;
                      const textToDisplay = isUser ? rawDisplay : stripAiChartDrawBlocks(rawDisplay);
                      const cleanCopyText = isUser ? msg.content : stripAiChartDrawBlocks(msg.content || rawDisplay);
                      const isThisMsgSpeaking = isSpeakingActive && speakingMessageId === msg.id;
                      const isTypingInitial = !isUser && msg.isTyping && (!textToDisplay || textToDisplay.trim().length === 0);
                      const timeStr = formatMessageTime(msg.timestamp);

                      if (isUser) {
                        return (
                          <div
                            key={msg.id}
                            data-history-msg="true"
                            className="flex flex-col items-end w-full min-w-0 group transition-all duration-150 my-1"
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

                            {/* User message box - symmetrical & overflow-safe */}
                            <div className="w-fit max-w-[85%] sm:max-w-[78%] min-w-0 overflow-hidden bg-[#ea580c] text-[#ffffff] border border-[#fdba74]/35 rounded-2xl rounded-tr-md px-3.5 py-2.5 sm:px-4 relative">
                              <p className="text-xs sm:text-[13px] font-sans font-medium leading-relaxed break-words [overflow-wrap:anywhere] whitespace-pre-wrap select-text">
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
                          className="flex flex-col items-start w-full min-w-0 group transition-all duration-150 my-1"
                        >
                          <div
                            className={`${
                              isShortReply ? 'w-fit max-w-[92%] sm:max-w-[85%]' : 'w-full'
                            } min-w-0 overflow-hidden fintech-card border border-[#e5e5e5] dark:border-[#2a2e39] rounded-2xl rounded-tl-md text-[#131722] dark:text-[#e5e5e5] px-3.5 py-3 sm:px-4 sm:py-3.5 relative transition-all`}
                          >
                            {/* Top Action Bar for Assistant Message: Symmetrical Timestamp & Pill Controls */}
                            <div className="flex items-center justify-between gap-2 mb-2.5 pb-2 border-b border-[#e5e5e5] dark:border-[#2a2e39]">
                              <div className="flex items-center gap-1.5 min-w-0 shrink-0">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#ea580c] shrink-0" aria-hidden="true" />
                                {timeStr && (
                                  <span className="text-[#737373] dark:text-[#8a8a8a] font-mono-num font-semibold text-[10.5px] leading-none">
                                    {timeStr}
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap items-center justify-end gap-1.5 min-w-0 ml-auto">
                                {!msg.isTyping && (msg.chartDrawCount || 0) > 0 && onReplayAiChartDrawings && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onClose();
                                      onReplayAiChartDrawings(currentSymbol.id);
                                    }}
                                    className="h-6.5 flex items-center gap-1 px-2.5 rounded-full border text-[10.5px] font-mono-num font-bold leading-none transition-all cursor-pointer fintech-pill-inactive text-[#0d9488] dark:text-[#2dd4bf] hover:text-[#ea580c] dark:hover:text-[#fb923c] active:scale-95"
                                    title={
                                      msg.chartDrawLabels?.length
                                        ? `Lihat gambar di chart: ${msg.chartDrawLabels.join(', ')}`
                                        : 'Putar ulang animasi gambar AI di chart'
                                    }
                                  >
                                    <PenTool className="w-3 h-3 shrink-0" />
                                    <span>Chart ({msg.chartDrawCount})</span>
                                  </button>
                                )}
                                {textToDisplay && textToDisplay.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleSpeakText(msg.id, cleanCopyText)}
                                    className={`h-6.5 flex items-center gap-1 px-2.5 rounded-full border text-[10.5px] font-mono-num font-bold leading-none transition-all cursor-pointer active:scale-95 ${
                                      isThisMsgSpeaking
                                        ? BTN_ACTIVE_FINTECH
                                        : 'fintech-pill-inactive text-[#525252] dark:text-[#b3b3b3] hover:text-[#131722] dark:hover:text-[#e5e5e5]'
                                    }`}
                                    title={isThisMsgSpeaking ? 'Hentikan Suara' : 'Dengarkan Analisis Suara'}
                                  >
                                    {isThisMsgSpeaking ? (
                                      <>
                                        <VolumeX className="w-3 h-3 text-[#ffffff] shrink-0" />
                                        <span className="text-[#ffffff]">Hentikan</span>
                                      </>
                                    ) : (
                                      <>
                                        <Volume2 className="w-3 h-3 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                                        <span>Dengarkan</span>
                                      </>
                                    )}
                                  </button>
                                )}
                                {!msg.isTyping && textToDisplay && textToDisplay.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(msg.id, cleanCopyText)}
                                    className="h-6.5 px-2.5 rounded-full border text-[10.5px] font-mono-num font-bold leading-none fintech-pill-inactive text-[#525252] dark:text-[#b3b3b3] hover:text-[#131722] dark:hover:text-[#e5e5e5] flex items-center gap-1 cursor-pointer transition-all active:scale-95"
                                  >
                                    {copiedId === msg.id ? (
                                      <>
                                        <Check className="w-3 h-3 text-[#059669] shrink-0" />
                                        <span className="text-[#059669] font-bold">Tersalin</span>
                                      </>
                                    ) : (
                                      <>
                                        <Copy className="w-3 h-3 shrink-0" />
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
                              <div className="space-y-1.5 min-w-0 select-text font-sans text-xs sm:text-[13px] leading-relaxed text-[#131722] dark:text-[#e5e5e5] break-words [overflow-wrap:anywhere]">
                                {parseMarkdownToBlocks(textToDisplay).map((block, bIdx, bArr) => {
                                  const isLastBlock = bIdx === bArr.length - 1;

                                  if (block.type === 'header') {
                                    return (
                                      <div
                                        key={bIdx}
                                        className="pt-2 pb-1 border-b border-[#e5e5e5] dark:border-[#2a2e39] flex items-center gap-2 mt-2.5 first:mt-0 min-w-0"
                                      >
                                        <span className="w-1.5 h-3 rounded-[4px] bg-[#ea580c] shrink-0" />
                                        <h4 className="font-mono-num font-black text-[11.5px] sm:text-[12px] uppercase tracking-wider text-[#131722] dark:text-[#e5e5e5] min-w-0 break-words [overflow-wrap:anywhere]">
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
                                      <div key={bIdx} className="flex items-start gap-2 py-0.5 pl-0.5 min-w-0">
                                        <span className="text-[#ea580c] dark:text-[#fb923c] shrink-0 font-black text-xs leading-none mt-1.5">•</span>
                                        <div className="flex-1 min-w-0 leading-relaxed break-words [overflow-wrap:anywhere]">
                                          <span dangerouslySetInnerHTML={{ __html: formatMarkdownInline(block.text) }} />
                                        </div>
                                      </div>
                                    );
                                  }

                                  return (
                                    <p key={bIdx} className="leading-relaxed py-0.5 min-w-0 break-words [overflow-wrap:anywhere]">
                                      <span dangerouslySetInnerHTML={{ __html: formatMarkdownInline(block.text) }} />
                                      {isLastBlock && msg.isTyping && (
                                        <span className="inline-block w-1.5 h-3 rounded-[4px] bg-[#ea580c] ml-0.5 align-middle" />
                                      )}
                                    </p>
                                  );
                                })}
                              </div>
                            )}

                            {!msg.isTyping && ((msg.sources && msg.sources.length > 0) || (msg.agentSteps && msg.agentSteps.length > 0)) && (
                              <details className="mt-2 rounded-xl border border-[#e5e5e5] dark:border-[#2a2e39] bg-[#fafafa] dark:bg-[#161922] px-2.5 py-1.5 text-[10.5px]">
                                <summary className="cursor-pointer select-none font-mono-num font-bold text-[#525252] dark:text-[#b3b3b3] flex items-center gap-1.5">
                                  <span className="text-[#ea580c] dark:text-[#fb923c] uppercase">
                                    {msg.cognitiveMode || 'thinking'}
                                  </span>
                                  <span>
                                    · {msg.sources?.length || 0} sumber RAG
                                    {msg.agentSteps && msg.agentSteps.length > 0 ? ` · ${msg.agentSteps.length} alat` : ''}
                                  </span>
                                </summary>
                                <div className="mt-1.5 space-y-1 pt-1.5 border-t border-[#e5e5e5] dark:border-[#2a2e39] text-[#525252] dark:text-[#9ca3af]">
                                  {msg.agentSteps?.map((step, sIdx) => (
                                    <div key={`ag-${sIdx}`} className="font-mono-num text-[10px] break-words">
                                      <span className={step.status === 'warn' ? 'text-[#d97706] dark:text-[#fbbf24] font-semibold' : 'text-[#059669] dark:text-[#34d399] font-semibold'}>
                                        {step.tool}
                                      </span>
                                      : {step.summary}
                                    </div>
                                  ))}
                                  {msg.sources?.map((src) => (
                                    <div key={`src-${src.id}`} className="text-[10px] leading-snug break-words">
                                      <span className="font-mono-num font-bold text-[#0f766e] dark:text-[#5eead4]">[{src.id}]</span>{' '}
                                      <span className="font-semibold text-[#131722] dark:text-[#e5e5e5]">{src.title}</span>
                                      {src.ref ? ` (${src.ref})` : ''}
                                    </div>
                                  ))}
                                </div>
                              </details>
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

        {/* ================= INLINE CHART DRAWING CONFIRMATION (Always visible above composer) ================= */}
        {pendingDrawingConfirm && (
          <div className="relative z-40 shrink-0 px-3 sm:px-4 pt-2 bg-white/95 dark:bg-[#131722]/95 border-t border-[#ea580c]/30 backdrop-blur-sm">
            <div className="rounded-2xl border border-[#ea580c]/35 bg-[#fff7ed]/95 dark:bg-[#1e1b18]/95 px-3 py-2.5 flex flex-col gap-2 shadow-sm">
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11.5px] font-bold text-[#131722] dark:text-[#f5f5f5] leading-snug">
                    {pendingDrawingConfirm.kind === 'confirm_delete'
                      ? `Hapus ${pendingDrawingConfirm.deletedCount} gambar di chart?`
                      : `Ada ${pendingDrawingConfirm.existingCount} gambar tersimpan di chart`}
                  </p>
                  <p className="text-[10.5px] text-[#525252] dark:text-[#b3b3b3] leading-snug mt-0.5">
                    {pendingDrawingConfirm.kind === 'confirm_delete'
                      ? 'Pilih Pertahankan jika tidak ingin menghapus gambar sebelumnya.'
                      : `Siap menerapkan ${pendingDrawingConfirm.newStrokes.length} gambar baru. Tambahkan agar gambar lama tetap aman, atau ganti semua.`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1.5">
                {pendingDrawingConfirm.kind === 'confirm_delete' ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleConfirmPendingDrawing('cancel')}
                      className="h-7 px-3 rounded-full border border-[#d4d4d4] dark:border-[#374151] bg-white dark:bg-[#1f2937] text-[10.5px] font-bold text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/50 cursor-pointer transition-all active:scale-95"
                    >
                      Pertahankan
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirmPendingDrawing('delete')}
                      className="h-7 px-3 rounded-full bg-[#dc2626] hover:bg-[#b91c1c] text-white text-[10.5px] font-bold flex items-center gap-1 cursor-pointer transition-all active:scale-95"
                    >
                      <Trash2 className="w-3 h-3 shrink-0" />
                      <span>Konfirmasi Hapus</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => handleConfirmPendingDrawing('cancel')}
                      className="h-7 px-2.5 rounded-full border border-[#d4d4d4] dark:border-[#374151] bg-white dark:bg-[#1f2937] text-[10.5px] font-bold text-[#525252] dark:text-[#d1d5db] hover:text-[#131722] cursor-pointer transition-all active:scale-95"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirmPendingDrawing('replace')}
                      className="h-7 px-2.5 rounded-full border border-[#ea580c]/50 bg-white dark:bg-[#2a211b] text-[10.5px] font-bold text-[#ea580c] dark:text-[#fb923c] hover:bg-[#ffedd5] dark:hover:bg-[#3a2a1e] flex items-center gap-1 cursor-pointer transition-all active:scale-95"
                    >
                      <RefreshCw className="w-3 h-3 shrink-0" />
                      <span>Ganti Semua</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleConfirmPendingDrawing('append')}
                      className="h-7 px-3 rounded-full bg-[#0d9488] hover:bg-[#0f766e] text-white text-[10.5px] font-bold flex items-center gap-1 cursor-pointer transition-all active:scale-95"
                    >
                      <Plus className="w-3 h-3 shrink-0" />
                      <span>Tambahkan</span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ================= DOCKED CHAT INPUT COMPOSER (Auto-hides during AI response in anime mode) ================= */}
        <div
          className="relative z-30 shrink-0 px-3 sm:px-4 pt-2.5 border-t border-[#e5e5e5]/70 dark:border-[#2a2e39]/70 bg-white/75 dark:bg-[#131722]/75 backdrop-blur-sm select-none"
          style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
        >
          {centerMode === 'anime' && voiceState === 'speaking' && !showComposerWhileSpeaking ? (
            <div className="flex items-center justify-center gap-2.5 py-0.5">
              <button
                type="button"
                id="btn_show_ai_composer"
                onClick={() => {
                  setShowComposerWhileSpeaking(true);
                  setTimeout(() => inputRef.current?.focus(), 60);
                }}
                aria-label="Tampilkan kolom chat"
                title="Tulis pertanyaan baru"
                className="h-[40px] px-4 rounded-full fintech-capsule text-[#131722] dark:text-[#e5e5e5] hover:border-[#ea580c]/60 transition-all flex items-center gap-2 text-xs sm:text-[13px] font-semibold cursor-pointer active:scale-95"
              >
                <MessageSquare className="w-4 h-4 text-[#ea580c] dark:text-[#fb923c] shrink-0" />
                <span>Tulis Pertanyaan</span>
              </button>
              <button
                type="button"
                id="btn_stop_ai_speech"
                onClick={handleStopAiOutput}
                aria-label="Hentikan respons AI"
                title="Hentikan"
                className="w-[40px] h-[40px] flex items-center justify-center rounded-full bg-[#18181b] dark:bg-[#f5f5f5] text-white dark:text-[#18181b] hover:opacity-90 cursor-pointer shrink-0 active:scale-95 transition-all"
              >
                <span className="w-[18px] h-[18px] rounded-full border-[1.6px] border-current flex items-center justify-center">
                  <Square className="w-[7px] h-[7px] fill-current stroke-none" />
                </span>
              </button>
            </div>
          ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="pointer-events-auto w-full relative flex flex-col gap-1.5 px-3.5 sm:px-4 pt-3 pb-2.5 rounded-[24px] fintech-capsule transition-all"
          >
            {/* Row 1: Text Input */}
            <textarea
              ref={inputRef}
              rows={1}
              value={inputMessage}
              onChange={(e) => setInputMessage(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Tulis pertanyaan..."
              className="w-full bg-transparent px-0.5 text-[#131722] dark:text-[#e5e5e5] placeholder-[#737373] dark:placeholder-[#8a8a8a] text-[13px] sm:text-[13.5px] outline-none font-medium leading-[22px] resize-none overflow-y-auto overflow-x-hidden whitespace-pre-wrap break-words min-h-[26px] max-h-[116px]"
            />

            {/* Row 2: Symmetrical Toolbar (Model ▾ + Mode ▾ on left | Mic + Send/Stop on right) */}
            <div className="flex items-center justify-between gap-1.5 pt-0.5">
              {/* Left: Inline Model Switcher + Cognitive Mode Switcher */}
              <div className="flex items-center gap-0.5 min-w-0">
              <div ref={modelMenuRef} className="relative min-w-0">
                  <button
                    type="button"
                    id="btn_select_ai_model"
                    onClick={() => {
                      setIsModeMenuOpen(false);
                      setIsModelMenuOpen((open) => !open);
                    }}
                    aria-haspopup="listbox"
                    aria-expanded={isModelMenuOpen}
                    title={`Ganti model AI (aktif: ${activeXemaruxModelName})`}
                    className="h-[34px] px-2 -ml-1 rounded-full flex items-center gap-1 text-[12px] sm:text-[12.5px] font-medium text-[#525252] dark:text-[#b3b3b3] hover:text-[#131722] dark:hover:text-[#ffffff] hover:bg-[#f2f2f2] dark:hover:bg-[#2a2e39] transition-colors cursor-pointer max-w-[140px] sm:max-w-[180px]"
                  >
                    <AiBrandIcon
                      brand={`${activeXemaruxModelObj?.id || 'xemarux'} ${activeXemaruxModelName} ${activeXemaruxModelObj?.vendor || ''}`}
                      className="w-3.5 h-3.5 shrink-0"
                    />
                    <span className="truncate">{activeXemaruxModelName}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
                        isModelMenuOpen ? 'rotate-180 text-[#ea580c] dark:text-[#fb923c]' : ''
                      }`}
                    />
                  </button>

                  <AnimatePresence>
                    {isModelMenuOpen && (
                      <motion.div
                        role="listbox"
                        aria-label="Pilih model AI"
                        initial={{ opacity: 0, y: 6, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 4, scale: 0.97 }}
                        transition={{ duration: 0.14 }}
                        className="absolute bottom-[calc(100%+10px)] left-0 w-[238px] sm:w-[260px] max-h-[260px] overflow-y-auto no-scrollbar rounded-2xl fintech-card border border-[#e5e5e5] dark:border-[#363a45] shadow-xl p-1.5 z-50"
                      >
                        <div className="px-2.5 pt-1 pb-1.5 text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                          Model XemaruX AI
                        </div>
                        {(aiEngineCfg.xemaruxModels || []).length > 0 ? (
                          (aiEngineCfg.xemaruxModels || []).map((model) => {
                            const isSelected = aiEngineCfg.xemaruxModel === model.id;
                            return (
                              <button
                                key={model.id}
                                type="button"
                                role="option"
                                aria-selected={isSelected}
                                onClick={() => {
                                  aiConfigService.setXemaruxModel(model.id);
                                  setIsModelMenuOpen(false);
                                }}
                                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                                  isSelected
                                    ? 'bg-[#ea580c]/10 text-[#ea580c] dark:text-[#fb923c]'
                                    : 'hover:bg-[#f2f2f2] dark:hover:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5]'
                                }`}
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <div className="relative shrink-0 w-6 h-6 rounded-lg bg-[#f5f5f5] dark:bg-[#2a2e39] flex items-center justify-center">
                                    <AiBrandIcon
                                      brand={model.vendor || model.name || model.id}
                                      className="w-3.5 h-3.5"
                                    />
                                    <span
                                      className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ring-1 ring-white dark:ring-[#1e222d] ${
                                        aiEngineCfg.xemaruxConnected
                                          ? 'bg-[#059669]'
                                          : 'bg-[#a3a3a3] dark:bg-[#525252]'
                                      }`}
                                    />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-[12.5px] font-semibold leading-tight truncate">
                                      {model.name}
                                    </div>
                                    {model.vendor && (
                                      <div className="text-[10.5px] text-[#737373] dark:text-[#8a8a8a] leading-tight truncate">
                                        {model.vendor}
                                      </div>
                                    )}
                                  </div>
                                </div>
                                {isSelected && (
                                  <Check className="w-3.5 h-3.5 shrink-0 text-[#ea580c] dark:text-[#fb923c]" />
                                )}
                              </button>
                            );
                          })
                        ) : (
                          <div className="px-2.5 py-3 text-[11.5px] text-[#737373] dark:text-[#8a8a8a]">
                            Belum ada model. Login XemaruX di Pengaturan AI.
                          </div>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

              {/* Cognitive Mode Switcher: Auto / Cepat / Thinking / Deep Research / Agentic */}
              <div ref={modeMenuRef} className="relative shrink-0">
                <button
                  type="button"
                  id="btn_select_ai_mode"
                  onClick={() => {
                    setIsModelMenuOpen(false);
                    setIsModeMenuOpen((open) => !open);
                  }}
                  aria-haspopup="listbox"
                  aria-expanded={isModeMenuOpen}
                  title="Pilih mode penalaran AI (Thinking / Deep Research / Agentic / RAG)"
                  className={`h-[34px] px-2 rounded-full flex items-center gap-1 text-[11.5px] sm:text-[12px] font-semibold transition-colors cursor-pointer ${
                    cognitiveMode === 'auto'
                      ? 'text-[#525252] dark:text-[#b3b3b3] hover:bg-[#f2f2f2] dark:hover:bg-[#2a2e39]'
                      : 'text-[#ea580c] dark:text-[#fb923c] bg-[#ea580c]/10 hover:bg-[#ea580c]/15'
                  }`}
                >
                  {cognitiveMode === 'thinking' ? (
                    <Brain className="w-3.5 h-3.5 shrink-0" />
                  ) : cognitiveMode === 'research' ? (
                    <Search className="w-3.5 h-3.5 shrink-0" />
                  ) : cognitiveMode === 'agent' ? (
                    <Bot className="w-3.5 h-3.5 shrink-0" />
                  ) : cognitiveMode === 'fast' ? (
                    <Zap className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {AI_COGNITIVE_MODE_OPTIONS.find((o) => o.id === cognitiveMode)?.shortLabel || 'Auto'}
                  </span>
                </button>

                <AnimatePresence>
                  {isModeMenuOpen && (
                    <motion.div
                      role="listbox"
                      aria-label="Pilih mode penalaran AI"
                      initial={{ opacity: 0, y: 6, scale: 0.97 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 4, scale: 0.97 }}
                      transition={{ duration: 0.14 }}
                      className="absolute bottom-[calc(100%+10px)] left-0 w-[250px] sm:w-[270px] rounded-2xl fintech-card border border-[#e5e5e5] dark:border-[#363a45] shadow-xl p-1.5 z-50"
                    >
                      <div className="px-2.5 pt-1 pb-1.5 text-[10px] font-mono-num font-bold uppercase tracking-wider text-[#737373] dark:text-[#8a8a8a]">
                        Mode Penalaran + RAG
                      </div>
                      {AI_COGNITIVE_MODE_OPTIONS.map((opt) => {
                        const isSelected = cognitiveMode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => {
                              setCognitiveMode(opt.id);
                              try {
                                localStorage.setItem('mfx_ai_cognitive_mode', opt.id);
                              } catch {
                                // ignore storage errors
                              }
                              setIsModeMenuOpen(false);
                            }}
                            className={`w-full flex items-start justify-between gap-2 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#ea580c]/10 text-[#ea580c] dark:text-[#fb923c]'
                                : 'hover:bg-[#f2f2f2] dark:hover:bg-[#2a2e39] text-[#131722] dark:text-[#e5e5e5]'
                            }`}
                          >
                            <div className="flex items-start gap-2 min-w-0">
                              <div className="mt-0.5 shrink-0">
                                {opt.id === 'thinking' ? (
                                  <Brain className="w-3.5 h-3.5" />
                                ) : opt.id === 'research' ? (
                                  <Search className="w-3.5 h-3.5" />
                                ) : opt.id === 'agent' ? (
                                  <Bot className="w-3.5 h-3.5" />
                                ) : opt.id === 'fast' ? (
                                  <Zap className="w-3.5 h-3.5" />
                                ) : (
                                  <Sparkles className="w-3.5 h-3.5" />
                                )}
                              </div>
                              <div className="min-w-0">
                                <div className="text-[12px] font-semibold leading-tight">
                                  {opt.label}
                                </div>
                                <div className="text-[10px] text-[#737373] dark:text-[#8a8a8a] leading-snug mt-0.5">
                                  {opt.description}
                                </div>
                              </div>
                            </div>
                            {isSelected && <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />}
                          </button>
                        );
                      })}
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
              </div>

              {/* Right Group: Mic + Send/Stop */}
              <div className="flex items-center gap-1.5 shrink-0">
                {/* Tap-only Microphone Button */}
                <button
                  type="button"
                  id="btn_toggle_mic_mute"
                  onClick={toggleMicMute}
                  title={
                    !isMicMuted && voiceState === 'listening'
                      ? 'Hentikan mikrofon'
                      : 'Tekan untuk bicara'
                  }
                  aria-label={
                    !isMicMuted && voiceState === 'listening'
                      ? 'Hentikan mikrofon'
                      : 'Mulai bicara'
                  }
                  aria-pressed={!isMicMuted && voiceState === 'listening'}
                  className={`w-[36px] h-[36px] rounded-full flex items-center justify-center border transition-all cursor-pointer shrink-0 active:scale-95 ${
                    !isMicMuted && voiceState === 'listening'
                      ? 'border-[#ea580c] bg-[#ea580c]/15 text-[#ea580c] dark:text-[#fb923c] ring-2 ring-[#ea580c]/25'
                      : 'border-[#e5e5e5] dark:border-[#363a45] bg-[#f2f2f2] dark:bg-[#2a2e39] hover:bg-[#e8e8e8] dark:hover:bg-[#343947] text-[#131722] dark:text-[#e5e5e5]'
                  }`}
                >
                  <Mic
                    className={`w-[17px] h-[17px] ${
                      !isMicMuted && voiceState === 'listening' ? 'animate-pulse' : ''
                    }`}
                  />
                </button>

                {/* Primary Circular Stop / Send Button */}
                {isLoading || voiceState === 'thinking' || isSpeakingActive || voiceState === 'speaking' ? (
                  <button
                    type="button"
                    id="btn_stop_ai_speech"
                    onClick={handleStopAiOutput}
                    aria-label="Hentikan respons AI"
                    title="Hentikan"
                    className="w-[36px] h-[36px] flex items-center justify-center rounded-full bg-[#18181b] dark:bg-[#f5f5f5] text-white dark:text-[#18181b] hover:opacity-90 cursor-pointer shrink-0 active:scale-95 transition-all"
                  >
                    <span className="w-[18px] h-[18px] rounded-full border-[1.6px] border-current flex items-center justify-center">
                      <Square className="w-[7px] h-[7px] fill-current stroke-none" />
                    </span>
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!inputMessage.trim()}
                    aria-label="Kirim Pertanyaan"
                    title="Kirim Pertanyaan"
                    className={`w-[36px] h-[36px] flex items-center justify-center rounded-full border transition-all shrink-0 ${
                      inputMessage.trim()
                        ? `${BTN_PRIMARY_FINTECH} cursor-pointer active:scale-95`
                        : 'border-[#e5e5e5] dark:border-[#363a45] bg-[#f2f2f2] dark:bg-[#2a2e39] text-[#9ca3af] dark:text-[#6b7280] cursor-not-allowed'
                    }`}
                  >
                    <Send className="w-3.5 h-3.5 -translate-x-[0.5px] translate-y-[0.5px]" />
                  </button>
                )}
              </div>
            </div>
          </form>
          )}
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
  if (!text || typeof text !== 'string') return [];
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
  if (!text || typeof text !== 'string') return '';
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

