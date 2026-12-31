import React, { useEffect, useRef, useState } from 'react';
import type {
  AiTraceLevel,
  AiTraceRun,
  AiTraceStage,
} from '../types/aiTrace';

export interface AiTerminalSandboxProps {
  runs: AiTraceRun[];
  activeRunId?: string | null;
  symbolDisplay?: string;
  providerLabel?: string;
  modelName?: string;
  isLoading?: boolean;
  onStop?: () => void;
  onRetry?: (query: string) => void;
  onClear?: () => void;
}

const STAGE_TEXT_COLOR: Record<AiTraceStage, string> = {
  INIT: 'text-[#525252] dark:text-[#9ca3af]',
  SCAN: 'text-[#525252] dark:text-[#9ca3af]',
  RAG: 'text-[#0f766e] dark:text-[#5eead4]',
  AGENT: 'text-[#ea580c] dark:text-[#fb923c]',
  RESEARCH: 'text-[#0284c7] dark:text-[#38bdf8]',
  THINK: 'text-[#7c3aed] dark:text-[#c4b5fd]',
  CONTEXT: 'text-[#525252] dark:text-[#9ca3af]',
  SESSION: 'text-[#525252] dark:text-[#9ca3af]',
  CACHE: 'text-[#059669] dark:text-[#34d399]',
  DISPATCH: 'text-[#ea580c] dark:text-[#fb923c]',
  RETRY: 'text-[#d97706] dark:text-[#fbbf24]',
  FALLBACK: 'text-[#d97706] dark:text-[#fbbf24]',
  PARSE: 'text-[#0f766e] dark:text-[#5eead4]',
  DRAW: 'text-[#ea580c] dark:text-[#fb923c]',
  TTS: 'text-[#525252] dark:text-[#9ca3af]',
  DONE: 'text-[#059669] dark:text-[#34d399]',
  ABORT: 'text-[#d97706] dark:text-[#fbbf24]',
  ERROR: 'text-[#dc2626] dark:text-[#f87171]',
};

const LEVEL_TEXT_COLOR: Record<AiTraceLevel, string> = {
  info: 'text-[#131722] dark:text-[#e5e5e5]',
  warn: 'text-[#b45309] dark:text-[#fcd34d]',
  error: 'text-[#dc2626] dark:text-[#fca5a5]',
  success: 'text-[#047857] dark:text-[#6ee7b7]',
};

function formatTraceTime(ts: number): string {
  try {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  } catch {
    return '--:--:--';
  }
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} dtk`;
}

function formatRunStatusLabel(status: AiTraceRun['status']): string {
  switch (status) {
    case 'running':
      return 'proses';
    case 'done':
      return 'selesai';
    case 'aborted':
      return 'dijeda';
    case 'error':
      return 'gagal';
    default:
      return '';
  }
}

function runStatusColor(status: AiTraceRun['status']): string {
  switch (status) {
    case 'running':
      return 'text-[#ea580c] dark:text-[#fb923c]';
    case 'done':
      return 'text-[#059669] dark:text-[#34d399]';
    case 'aborted':
      return 'text-[#d97706] dark:text-[#fbbf24]';
    case 'error':
      return 'text-[#dc2626] dark:text-[#f87171]';
    default:
      return 'text-[#737373] dark:text-[#8a8a8a]';
  }
}

interface StreamBlock {
  kind: 'text' | 'code';
  lang?: string;
  content: string;
}

function parseStreamBlocks(raw: string): StreamBlock[] {
  if (!raw) return [];
  const blocks: StreamBlock[] = [];
  const lines = raw.split('\n');
  let inCode = false;
  let lang = '';
  let buf: string[] = [];

  const flushText = () => {
    if (buf.length === 0) return;
    const text = buf.join('\n');
    if (text.length > 0) {
      blocks.push({ kind: 'text', content: text });
    }
    buf = [];
  };

  const flushCode = () => {
    blocks.push({ kind: 'code', lang: lang || 'code', content: buf.join('\n') });
    buf = [];
    lang = '';
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!inCode) {
      if (trimmed.startsWith('```')) {
        flushText();
        inCode = true;
        lang = trimmed.slice(3).trim();
      } else {
        buf.push(line);
      }
    } else if (trimmed === '```') {
      flushCode();
      inCode = false;
    } else {
      buf.push(line);
    }
  }

  if (inCode) {
    flushCode();
  } else {
    flushText();
  }

  return blocks;
}

const BlinkingCursor: React.FC = () => (
  <span
    aria-hidden="true"
    className="inline-block w-[6px] h-[12px] align-[-2px] ml-0.5 bg-[#ea580c] dark:bg-[#fb923c] animate-pulse"
  />
);

export const AiTerminalSandbox: React.FC<AiTerminalSandboxProps> = ({
  runs,
}) => {
  const [nowTs, setNowTs] = useState<number>(() => Date.now());
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);

  const hasRunning = runs.some((r) => r.status === 'running');
  const lastRun = runs.length > 0 ? runs[runs.length - 1] : null;
  const totalEventCount = runs.reduce((acc, r) => acc + r.events.length, 0);
  const lastStreamTextLen = lastRun?.streamText?.length || 0;
  const lastStreamReasoningLen = lastRun?.streamReasoning?.length || 0;

  // Live elapsed timer while any run is actively executing
  useEffect(() => {
    if (!hasRunning) return;
    setNowTs(Date.now());
    const id = window.setInterval(() => setNowTs(Date.now()), 120);
    return () => window.clearInterval(id);
  }, [hasRunning]);

  // Track whether user scrolled up to read older terminal lines
  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    stickToBottomRef.current = distanceFromBottom < 48;
  };

  // Auto-scroll to bottom when new events or streamed characters arrive if user is near bottom
  useEffect(() => {
    if (!stickToBottomRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [
    runs.length,
    totalEventCount,
    lastRun?.status,
    lastStreamTextLen,
    lastStreamReasoningLen,
  ]);

  // Scroll to bottom on initial mount
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      aria-label="Output terminal AI"
      className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden px-3.5 sm:px-4 pt-1 pb-3 font-mono-num text-[11px] sm:text-[11.5px] leading-[1.6] text-[#131722] dark:text-[#e5e5e5] select-text"
    >
      {runs.length === 0 ? (
        <div className="h-full min-h-[140px] flex flex-col items-center justify-center text-center px-3">
          <p className="text-[11px] font-bold text-[#131722] dark:text-[#e5e5e5] mb-1">
            Terminal siap
          </p>
          <p className="text-[10.5px] font-sans text-[#737373] dark:text-[#8a8a8a] max-w-xs leading-relaxed">
            Kirim perintah di bawah untuk menampilkan proses pengetikan AI secara langsung di terminal ini.
          </p>
        </div>
      ) : (
        <div className="space-y-5 pb-1">
          {runs.map((run) => {
            const elapsedMs =
              run.status === 'running'
                ? Math.max(0, nowTs - run.startedAt)
                : typeof run.latencyMs === 'number' && run.endedAt
                  ? Math.max(run.latencyMs, run.endedAt - run.startedAt)
                  : run.endedAt
                    ? Math.max(0, run.endedAt - run.startedAt)
                    : run.latencyMs || 0;

            const hasReasoning = Boolean(run.streamReasoning && run.streamReasoning.length > 0);
            const hasStreamText = Boolean(run.streamText && run.streamText.length > 0);
            const streamBlocks = hasStreamText ? parseStreamBlocks(run.streamText || '') : [];
            const isRunning = run.status === 'running';

            return (
              <div key={run.id} className="space-y-1.5 min-w-0">
                <div className="break-words [overflow-wrap:anywhere]">
                  <span className="text-[#ea580c] dark:text-[#fb923c] font-bold mr-1.5">
                    &gt;
                  </span>
                  <span className="font-sans font-semibold text-[#131722] dark:text-[#f1f5f9]">
                    {run.query}
                  </span>
                </div>

                <div className="text-[10px] text-[#737373] dark:text-[#8a8a8a] break-words [overflow-wrap:anywhere]">
                  <span>
                    {run.symbol} · {run.timeframe} · {run.provider} · {run.model}
                  </span>
                  {typeof run.candleCount === 'number' && (
                    <span> · {run.candleCount} candle</span>
                  )}
                  {typeof run.promptChars === 'number' && (
                    <span> · {run.promptChars.toLocaleString('id-ID')} ch</span>
                  )}
                  {(run.promptTokens || run.completionTokens) ? (
                    <span>
                      {' '}
                      · {run.promptTokens || 0}/{run.completionTokens || 0} tok
                    </span>
                  ) : null}
                  {run.cognitiveMode && (
                    <span className="font-semibold text-[#7c3aed] dark:text-[#c4b5fd]">
                      {' '}
                      · {run.cognitiveMode.toUpperCase()}
                    </span>
                  )}
                  {run.ragCount && run.ragCount > 0 ? (
                    <span> · {run.ragCount} RAG</span>
                  ) : null}
                  {run.drawCount && run.drawCount > 0 ? (
                    <span> · {run.drawCount} gambar</span>
                  ) : null}
                  {run.fromCache ? (
                    <span className="text-[#059669] dark:text-[#34d399]"> · cache</span>
                  ) : null}
                  <span className={`font-semibold ${runStatusColor(run.status)}`}>
                    {' '}
                    · {formatRunStatusLabel(run.status)} ({formatDuration(elapsedMs)})
                  </span>
                </div>

                <div className="space-y-1 pt-0.5 min-w-0">
                  {run.events.map((ev) => (
                    <div
                      key={ev.id}
                      className="min-w-0 break-words [overflow-wrap:anywhere]"
                    >
                      <span className="text-[10px] text-[#737373] dark:text-[#7f8798] tabular-nums mr-2">
                        {formatTraceTime(ev.time)}
                      </span>
                      <span
                        className={`text-[10px] font-bold tracking-wide mr-2 ${
                          STAGE_TEXT_COLOR[ev.stage]
                        }`}
                      >
                        {ev.stage}
                      </span>
                      <span className={LEVEL_TEXT_COLOR[ev.level]}>
                        {ev.message}
                      </span>
                      {ev.detail && (
                        <div className="pl-2 text-[10px] text-[#525252] dark:text-[#9ca3af] leading-normal break-words [overflow-wrap:anywhere]">
                          {ev.detail}
                        </div>
                      )}
                    </div>
                  ))}

                  {run.agentSteps && run.agentSteps.length > 0 && (
                    <div className="mt-1 border-l-2 border-[#ea580c]/50 pl-2.5 py-0.5 space-y-0.5 min-w-0">
                      <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c]">
                        agent tools ({run.agentSteps.length})
                      </div>
                      {run.agentSteps.map((step, sIdx) => (
                        <div key={`${run.id}-ag-${sIdx}`} className="text-[10px] leading-snug text-[#525252] dark:text-[#cbd5e1] break-words [overflow-wrap:anywhere]">
                          <span className={step.status === 'warn' ? 'text-[#d97706] dark:text-[#fbbf24] font-semibold' : step.status === 'ok' ? 'text-[#059669] dark:text-[#34d399] font-semibold' : 'text-[#737373]'}>
                            {step.tool}
                          </span>
                          {' '}· {step.summary} ({step.durationMs} ms)
                        </div>
                      ))}
                    </div>
                  )}

                  {run.sources && run.sources.length > 0 && (
                    <div className="mt-1 border-l-2 border-[#0f766e]/50 pl-2.5 py-0.5 space-y-0.5 min-w-0">
                      <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#0f766e] dark:text-[#5eead4]">
                        rag sources ({run.sources.length})
                      </div>
                      {run.sources.slice(0, 6).map((src) => (
                        <div key={`${run.id}-src-${src.id}`} className="text-[10px] leading-snug text-[#525252] dark:text-[#94a3b8] break-words [overflow-wrap:anywhere]">
                          <span className="font-bold text-[#0f766e] dark:text-[#5eead4]">[{src.id}]</span>{' '}
                          {src.title}
                        </div>
                      ))}
                    </div>
                  )}

                  {hasReasoning && (
                    <div className="mt-1.5 border-l-2 border-[#7c3aed]/50 dark:border-[#a78bfa]/50 pl-2.5 py-0.5 space-y-0.5 min-w-0">
                      <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#7c3aed] dark:text-[#c4b5fd]">
                        thinking
                      </div>
                      <div className="text-[10.5px] italic text-[#525252] dark:text-[#94a3b8] whitespace-pre-wrap break-words [overflow-wrap:anywhere] leading-[1.55]">
                        {run.streamReasoning}
                        {isRunning && !hasStreamText && <BlinkingCursor />}
                      </div>
                    </div>
                  )}

                  {hasStreamText && (
                    <div className="mt-1.5 border-l-2 border-[#ea580c]/70 dark:border-[#fb923c]/70 pl-2.5 py-0.5 space-y-1.5 min-w-0">
                      <div className="text-[9.5px] font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c]">
                        stream
                      </div>
                      <div className="space-y-1.5 min-w-0">
                        {streamBlocks.map((block, idx) => {
                          const isLast = idx === streamBlocks.length - 1;
                          if (block.kind === 'code') {
                            return (
                              <div
                                key={`${run.id}-code-${idx}`}
                                className="rounded-lg border border-[#e5e7eb] dark:border-[#2a2f3a] bg-[#f8fafc] dark:bg-[#0f131a] overflow-hidden min-w-0"
                              >
                                <div className="px-2.5 py-1 border-b border-[#e5e7eb] dark:border-[#2a2f3a] bg-[#f1f5f9]/80 dark:bg-[#161b26] text-[9.5px] font-bold uppercase tracking-wider text-[#ea580c] dark:text-[#fb923c]">
                                  {block.lang || 'code'}
                                </div>
                                <pre className="m-0 px-2.5 py-2 text-[10.5px] leading-[1.5] text-[#0f766e] dark:text-[#5eead4] whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                                  {block.content}
                                  {isRunning && isLast && <BlinkingCursor />}
                                </pre>
                              </div>
                            );
                          }
                          return (
                            <div
                              key={`${run.id}-txt-${idx}`}
                              className="text-[11px] leading-[1.6] text-[#131722] dark:text-[#e5e5e5] whitespace-pre-wrap break-words [overflow-wrap:anywhere]"
                            >
                              {block.content}
                              {isRunning && isLast && <BlinkingCursor />}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {isRunning && !hasReasoning && !hasStreamText && (
                    <div className="pt-0.5 flex items-center text-[10.5px] text-[#ea580c] dark:text-[#fb923c]">
                      <span className="mr-1 font-bold">&gt;_</span>
                      <BlinkingCursor />
                    </div>
                  )}

                  {run.status === 'error' && run.errorMessage && (
                    <div className="text-[10.5px] text-[#dc2626] dark:text-[#f87171] pt-0.5 break-words [overflow-wrap:anywhere]">
                      Error: {run.errorMessage}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
