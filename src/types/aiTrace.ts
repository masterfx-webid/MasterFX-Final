export type AiTraceStage =
  | 'INIT'
  | 'SCAN'
  | 'PLAN'
  | 'THINK'
  | 'MEM'
  | 'RAG'
  | 'TOOL'
  | 'WEB'
  | 'VERIFY'
  | 'CONTEXT'
  | 'SESSION'
  | 'CACHE'
  | 'DISPATCH'
  | 'STREAM'
  | 'RETRY'
  | 'FALLBACK'
  | 'PARSE'
  | 'DRAW'
  | 'TTS'
  | 'DONE'
  | 'ABORT'
  | 'ERROR';

export type AiTraceLevel = 'info' | 'warn' | 'error' | 'success';

export type AiTraceRunStatus = 'idle' | 'running' | 'done' | 'aborted' | 'error';

export type AiTraceStepKey = 'context' | 'prompt' | 'api' | 'parse' | 'output';

export type AiTraceStepState = 'pending' | 'active' | 'done' | 'error' | 'aborted';

export interface AiTracePipelineStep {
  key: AiTraceStepKey;
  label: string;
  state: AiTraceStepState;
}

export interface AiTraceEvent {
  id: string;
  replaceKey?: string;
  time: number;
  stage: AiTraceStage;
  level: AiTraceLevel;
  message: string;
  detail?: string;
}

export interface AiTraceCallbackPayload {
  stage: AiTraceStage;
  level: AiTraceLevel;
  message: string;
  detail?: string;
  replaceKey?: string;
  meta?: {
    promptChars?: number;
    candleCount?: number;
    indicatorCount?: number;
    provider?: string;
    model?: string;
    latencyMs?: number;
    promptTokens?: number;
    completionTokens?: number;
    fallbackFrom?: string;
    fromCache?: boolean;
    toolName?: string;
    sourceCount?: number;
    iterations?: number;
  };
}

export type AiTraceCallback = (event: AiTraceCallbackPayload) => void;

export interface AiTraceRun {
  id: string;
  query: string;
  symbol: string;
  timeframe: string;
  provider: string;
  model: string;
  status: AiTraceRunStatus;
  startedAt: number;
  endedAt?: number;
  latencyMs?: number;
  promptChars?: number;
  candleCount?: number;
  indicatorCount?: number;
  promptTokens?: number;
  completionTokens?: number;
  fallbackFrom?: string;
  fromCache?: boolean;
  drawCount?: number;
  errorMessage?: string;
  steps: AiTracePipelineStep[];
  events: AiTraceEvent[];
}

export function createInitialTraceSteps(): AiTracePipelineStep[] {
  return [
    { key: 'context', label: 'Konteks', state: 'pending' },
    { key: 'prompt', label: 'Prompt', state: 'pending' },
    { key: 'api', label: 'API AI', state: 'pending' },
    { key: 'parse', label: 'Parse', state: 'pending' },
    { key: 'output', label: 'Output', state: 'pending' },
  ];
}
