export type AiTraceStage =
  | 'INIT'
  | 'CONTEXT'
  | 'SCAN'
  | 'RAG'
  | 'AGENT'
  | 'RESEARCH'
  | 'THINK'
  | 'SESSION'
  | 'CACHE'
  | 'DISPATCH'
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

export type AiCognitiveMode = 'auto' | 'fast' | 'thinking' | 'research' | 'agent';

export interface AiCitationSource {
  id: string;
  kind: 'playbook' | 'news' | 'calendar' | 'journal' | 'memory' | 'ast' | 'chart';
  title: string;
  snippet: string;
  score: number;
  ref?: string;
}

export interface AiAgentToolStep {
  tool: string;
  status: 'ok' | 'skipped' | 'warn';
  summary: string;
  durationMs: number;
  dataPoints?: number;
}

export interface AiTracePipelineStep {
  key: AiTraceStepKey;
  label: string;
  state: AiTraceStepState;
}

export interface AiTraceEvent {
  id: string;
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
    cognitiveMode?: Exclude<AiCognitiveMode, 'auto'>;
    ragCount?: number;
    sources?: AiCitationSource[];
    agentSteps?: AiAgentToolStep[];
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
  cognitiveMode?: Exclude<AiCognitiveMode, 'auto'>;
  ragCount?: number;
  sources?: AiCitationSource[];
  agentSteps?: AiAgentToolStep[];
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
  streamText?: string;
  streamReasoning?: string;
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
