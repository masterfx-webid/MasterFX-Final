import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  RotateCcw,
  Square,
  Terminal,
  Trash2,
  XCircle,
  AlertTriangle,
  Loader2,
  PauseCircle,
} from 'lucide-react';
import type {
  AiTraceLevel,
  AiTraceRun,
  AiTraceStage,
  AiTraceStepState,
} from '../types/aiTrace';

export interface AiTerminalSandboxProps {
  runs: AiTraceRun[];
  activeRunId: string | null;
  symbolDisplay: string;
  providerLabel: string;
  modelName: string;
  isLoading: boolean;
  onStop?: () => void;
  onRetry?: (query: string) => void;
  onClear?: () => void;
}

const STAGE_COLOR: Record<AiTraceStage, string> = {
  INIT: 'text-sky-300 bg-sky-500/15 border-sky-400/25',
  SCAN: 'text-cyan-300 bg-cyan-500/15 border-cyan-400/25',
  CONTEXT: 'text-indigo-300 bg-indigo-500/15 border-indigo-400/25',
  SESSION: 'text-violet-300 bg-violet-500/15 border-violet-400/25',
  CACHE: 'text-emerald-300 bg-emerald-500/15 border-emerald-400/25',
  DISPATCH: 'text-amber-300 bg-amber-500/15 border-amber-400/25',
  RETRY: 'text-orange-300 bg-orange-500/15 border-orange-400/25',
  FALLBACK: 'text-orange-300 bg-orange-500/15 border-orange-400/25',
  PARSE: 'text-teal-300 bg-teal-500/15 border-teal-400/25',
  DRAW: 'text-fuchsia-300 bg-fuchsia-500/15 border-fuchsia-400/25',
  TTS: 'text-lime-300 bg-lime-500/15 border-lime-400/25',
  DONE: 'text-emerald-300 bg-emerald-500/20 border-emerald-400/35',
  ABORT: 'text-amber-300 bg-amber-500/20 border-amber-400/35',
  ERROR: 'text-rose-300 bg-rose-500/20 border-rose-400/35',
};

const LEVEL_TEXT_COLOR: Record<AiTraceLevel, string> = {
  info: 'text-[#e2e8f0]',
  warn: 'text-amber-200',
  error: 'text-rose-200',
  success: 'text-emerald-200',
};

function formatTraceTime(ts: number): string {
  try {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    const ms = String(d.getMilliseconds()).padStart(3, '0');
    return `${hh}:${mm}:${ss}.${ms}`;
  } catch {
    return '--:--:--.---';
  }
}

function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0 ms';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(ms < 10_000 ? 2 : 1)} dtk`;
}

function stepClassName(state: AiTraceStepState): string {
  switch (state) {
    case 'done':
      return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
    case 'active':
      return 'border-[#ea580c]/60 bg-[#ea580c]/12 text-[#ea580c] dark:text-[#fb923c]';
    case 'error':
      return 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300';
    case 'aborted':
      return 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300';
    default:
      return 'border-[#e5e5e5] dark:border-[#2a2e39] bg-[#f7f7f7] dark:bg-[#1a1f2b] text-[#737373] dark:text-[#8a8a8a]';
  }
}

export const AiTerminalSandbox: React.FC<AiTerminalSandboxProps> = ({
  runs,
  activeRunId,
  symbolDisplay,
  providerLabel,
  modelName,
  isLoading,
  onStop,
  onRetry,
  onClear,
}) => {
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [nowTs, setNowTs] = useState<number>(() => Date.now());
  const logEndRef = useRef<HTMLDivElement | null>(null);

  const selectedRun = useMemo(() => {
    if (selectedRunId) {
      const found = runs.find((r) => r.id === selectedRunId);
      if (found) return found;
    }
    if (activeRunId) {
      const active = runs.find((r) => r.id === activeRunId);
      if (active) return active;
    }
    return runs.length > 0 ? runs[runs.length - 1] : null;
  }, [runs, selectedRunId, activeRunId]);

  // Automatically follow the newest active run when one starts
  useEffect(() => {
    if (activeRunId) {
      setSelectedRunId(activeRunId);
    }
  }, [activeRunId]);

  // Live elapsed timer while selected run is actively executing
  useEffect(() => {
    if (!selectedRun || selectedRun.status !== 'running') return;
    setNowTs(Date.now());
    const id = window.setInterval(() => setNowTs(Date.now()), 120);
    return () => window.clearInterval(id);
  }, [selectedRun?.id, selectedRun?.status]);

  // Auto-scroll terminal output to the latest event
  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'auto', block: 'end' });
  }, [selectedRun?.events.length, selectedRun?.id]);

  const elapsedMs = useMemo(() => {
    if (!selectedRun) return 0;
    if (selectedRun.status === 'running') {
      return Math.max(0, nowTs - selectedRun.startedAt);
    }
    if (typeof selectedRun.latencyMs === 'number' && selectedRun.endedAt) {
      return Math.max(selectedRun.latencyMs, selectedRun.endedAt - selectedRun.startedAt);
    }
    if (selectedRun.endedAt) {
      return Math.max(0, selectedRun.endedAt - selectedRun.startedAt);
    }
    return selectedRun.latencyMs || 0;
  }, [selectedRun, nowTs]);

  const handleCopyLog = () => {
    if (!selectedRun) return;
    const header = [
      `MasterFX AI Terminal Sandbox`,
      `Pair: ${selectedRun.symbol} (${selectedRun.timeframe})`,
      `Engine: ${selectedRun.provider.toUpperCase()} / ${selectedRun.model}`,
      `Status: ${selectedRun.status.toUpperCase()}`,
      `Prompt: "${selectedRun.query}"`,
      `Durasi: ${formatDuration(elapsedMs)}`,
      `---`,
    ];
    const lines = selectedRun.events.map(
      (ev) =>
        `[${formatTraceTime(ev.time)}] [${ev.stage}] ${ev.message}${
          ev.detail ? ` | ${ev.detail}` : ''
        }`
    );
    try {
      navigator.clipboard.writeText([...header, ...lines].join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const statusMeta = useMemo(() => {
    if (!selectedRun) {
      return {
        label: 'SIAP',
        className:
          'border-[#d4d4d4] dark:border-[#363a45] bg-[#f5f5f5] dark:bg-[#232836] text-[#525252] dark:text-[#b0b8c9]',
        icon: <Terminal className="w-3 h-3 shrink-0" />,
      };
    }
    switch (selectedRun.status) {
      case 'running':
        return {
          label: 'PROSES',
          className:
            'border-[#ea580c]/45 bg-[#ea580c]/12 text-[#ea580c] dark:text-[#fb923c]',
          icon: <Loader2 className="w-3 h-3 shrink-0 animate-spin" />,
        };
      case 'done':
        return {
          label: 'SELESAI',
          className:
            'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
          icon: <CheckCircle2 className="w-3 h-3 shrink-0" />,
        };
      case 'aborted':
        return {
          label: 'DIJEDA',
          className:
            'border-amber-500/40 bg-amber-500/12 text-amber-700 dark:text-amber-300',
          icon: <PauseCircle className="w-3 h-3 shrink-0" />,
        };
      case 'error':
        return {
          label: 'GAGAL',
          className:
            'border-rose-500/40 bg-rose-500/12 text-rose-700 dark:text-rose-300',
          icon: <XCircle className="w-3 h-3 shrink-0" />,
        };
      default:
        return {
          label: 'SIAP',
          className:
            'border-[#d4d4d4] dark:border-[#363a45] bg-[#f5f5f5] dark:bg-[#232836] text-[#525252] dark:text-[#b0b8c9]',
          icon: <Terminal className="w-3 h-3 shrink-0" />,
        };
    }
  }, [selectedRun]);

  return (
    <div className="relative flex-1 min-h-0 flex flex-col px-3 sm:px-4 pt-0.5 pb-2.5 gap-2 overflow-hidden">
      {/* Top Status & Toolbar */}
      <div className="shrink-0 flex items-center justify-between gap-1.5 flex-wrap">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`inline-flex items-center gap-1 h-6.5 px-2.5 rounded-full border text-[10px] font-mono-num font-bold tracking-wider ${statusMeta.className}`}
          >
            {statusMeta.icon}
            <span>{statusMeta.label}</span>
          </span>
          {selectedRun && (
            <span className="h-6.5 px-2 rounded-full border border-[#e5e5e5] dark:border-[#2a2e39] bg-[#f7f7f7] dark:bg-[#1a1f2b] text-[10px] font-mono-num font-bold text-[#131722] dark:text-[#e5e5e5] inline-flex items-center whitespace-nowrap">
              {formatDuration(elapsedMs)}
            </span>
          )}
          {selectedRun?.fromCache && (
            <span className="h-6.5 px-2 rounded-full border border-emerald-500/35 bg-emerald-500/10 text-[9.5px] font-mono-num font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center">
              CACHE
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isLoading && onStop && (
            <button
              type="button"
              id="btn_terminal_stop_ai"
              onClick={onStop}
              className="h-6.5 px-2.5 rounded-full border border-[#18181b] dark:border-[#f5f5f5] bg-[#18181b] dark:bg-[#f5f5f5] text-white dark:text-[#18181b] text-[9.5px] font-mono-num font-bold uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-opacity hover:opacity-90"
              title="Hentikan proses AI"
            >
              <Square className="w-2.5 h-2.5 fill-current stroke-none" />
              <span>Stop</span>
            </button>
          )}

          {!isLoading &&
            selectedRun &&
            (selectedRun.status === 'error' || selectedRun.status === 'aborted') &&
            onRetry && (
              <button
                type="button"
                id="btn_terminal_retry_ai"
                onClick={() => onRetry(selectedRun.query)}
                className="h-6.5 px-2.5 rounded-full border border-[#ea580c]/50 bg-[#ea580c]/12 text-[#ea580c] dark:text-[#fb923c] text-[9.5px] font-mono-num font-bold uppercase tracking-wider inline-flex items-center gap-1 cursor-pointer active:scale-95 hover:bg-[#ea580c]/20 transition-colors"
                title="Jalankan ulang perintah ini"
              >
                <RotateCcw className="w-2.5 h-2.5" />
                <span>Ulangi</span>
              </button>
            )}

          {selectedRun && (
            <button
              type="button"
              id="btn_terminal_copy_log"
              onClick={handleCopyLog}
              className="h-6.5 px-2 rounded-full fintech-capsule text-[#131722] dark:text-[#e5e5e5] hover:text-[#ea580c] text-[9.5px] font-mono-num font-bold inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-colors"
              title="Salin log sandbox"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
              <span className="hidden sm:inline">{copied ? 'Tersalin' : 'Salin'}</span>
            </button>
          )}

          {runs.length > 0 && onClear && (
            <button
              type="button"
              id="btn_terminal_clear_log"
              onClick={() => {
                setSelectedRunId(null);
                onClear();
              }}
              className="w-6.5 h-6.5 rounded-full fintech-capsule text-[#737373] dark:text-[#8a8a8a] hover:text-rose-500 inline-flex items-center justify-center cursor-pointer active:scale-95 transition-colors"
              title="Bersihkan log terminal"
              aria-label="Bersihkan log terminal"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Pipeline Stepper */}
      {selectedRun && (
        <div className="shrink-0 grid grid-cols-5 gap-1">
          {selectedRun.steps.map((step, idx) => (
            <div
              key={step.key}
              className={`px-1.5 py-1.5 rounded-lg border text-center transition-colors ${stepClassName(
                step.state
              )}`}
            >
              <div className="text-[8.5px] font-mono-num font-bold opacity-70 leading-none mb-0.5">
                0{idx + 1}
              </div>
              <div className="text-[9.5px] sm:text-[10px] font-mono-num font-bold truncate leading-tight flex items-center justify-center gap-0.5">
                {step.state === 'active' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse shrink-0" />
                )}
                <span className="truncate">{step.label}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Run Switcher Pills (when >1 runs recorded) */}
      {runs.length > 1 && (
        <div className="shrink-0 flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
          {[...runs].reverse().map((run, idx) => {
            const isSel = selectedRun?.id === run.id;
            const dotClass =
              run.status === 'running'
                ? 'bg-[#ea580c] animate-pulse'
                : run.status === 'done'
                  ? 'bg-emerald-500'
                  : run.status === 'error'
                    ? 'bg-rose-500'
                    : 'bg-amber-500';
            return (
              <button
                key={run.id}
                type="button"
                onClick={() => setSelectedRunId(run.id)}
                className={`h-6 px-2 rounded-md border text-[9.5px] font-mono-num font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  isSel
                    ? 'border-[#ea580c]/55 bg-[#ea580c]/12 text-[#ea580c] dark:text-[#fb923c]'
                    : 'border-[#e5e5e5] dark:border-[#2a2e39] bg-white/70 dark:bg-[#1a1f2b]/80 text-[#525252] dark:text-[#9ca3af] hover:border-[#d4d4d4]'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotClass}`} />
                <span>#{runs.length - idx}</span>
                <span className="max-w-[92px] truncate opacity-85">{run.query}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Dark Sandbox Console */}
      <div className="relative flex-1 min-h-0 flex flex-col rounded-xl border border-[#262c3a] bg-[#0f131b] text-[#e2e8f0] overflow-hidden shadow-inner">
        {/* Console Title Bar */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 border-b border-white/10 bg-[#151b26] text-[10px] font-mono-num">
          <div className="flex items-center gap-1.5 min-w-0">
            <Terminal className="w-3 h-3 text-[#fb923c] shrink-0" />
            <span className="font-bold text-[#f8fafc] truncate">
              sandbox://masterfx-ai/{(selectedRun?.symbol || symbolDisplay).toLowerCase()}
            </span>
          </div>
          <span className="text-[9.5px] text-[#94a3b8] truncate shrink-0 max-w-[45%]">
            {selectedRun ? `${selectedRun.provider} · ${selectedRun.model}` : `${providerLabel} · ${modelName}`}
          </span>
        </div>

        {/* Real Run Metrics Strip */}
        {selectedRun && (
          <div className="shrink-0 flex items-center gap-x-3 gap-y-1 flex-wrap px-3 py-1.5 border-b border-white/8 bg-[#121722] text-[9.5px] font-mono-num text-[#94a3b8]">
            <span>
              tf=<b className="text-[#e2e8f0]">{selectedRun.timeframe}</b>
            </span>
            {typeof selectedRun.candleCount === 'number' && (
              <span>
                candles=<b className="text-[#e2e8f0]">{selectedRun.candleCount}</b>
              </span>
            )}
            {typeof selectedRun.indicatorCount === 'number' && (
              <span>
                smc=<b className="text-[#e2e8f0]">{selectedRun.indicatorCount}</b>
              </span>
            )}
            {typeof selectedRun.promptChars === 'number' && (
              <span>
                prompt=<b className="text-[#e2e8f0]">{selectedRun.promptChars.toLocaleString('id-ID')}ch</b>
              </span>
            )}
            {(selectedRun.promptTokens || selectedRun.completionTokens) && (
              <span>
                tok=
                <b className="text-emerald-300">
                  {selectedRun.promptTokens || 0}/{selectedRun.completionTokens || 0}
                </b>
              </span>
            )}
            {selectedRun.drawCount && selectedRun.drawCount > 0 ? (
              <span>
                draw=<b className="text-fuchsia-300">{selectedRun.drawCount}</b>
              </span>
            ) : null}
          </div>
        )}

        {/* Log Output Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-3 py-2 space-y-1.5 font-mono-num text-[10.5px] sm:text-[11px] leading-relaxed select-text">
          {!selectedRun ? (
            <div className="h-full min-h-[160px] flex flex-col items-center justify-center text-center px-4">
              <div className="w-9 h-9 mb-2.5 rounded-lg border border-white/10 bg-white/5 flex items-center justify-center text-[#fb923c]">
                <Terminal className="w-4 h-4" />
              </div>
              <p className="text-[11px] font-bold text-[#f1f5f9] mb-1">
                Sandbox Proses AI Siap
              </p>
              <p className="text-[10.5px] text-[#94a3b8] font-sans max-w-xs leading-relaxed">
                Kirim pertanyaan di bawah untuk melihat proses kerja AI secara real-time: pemindaian candle, penyusunan prompt, dispatch model, fallback, hingga output chart & suara.
              </p>
            </div>
          ) : (
            <>
              <div className="pb-1.5 mb-1 border-b border-white/8 text-[10px] text-[#94a3b8] break-words">
                <span className="text-[#fb923c] font-bold mr-1.5">&gt;</span>
                <span className="text-[#f8fafc] font-sans font-medium">"{selectedRun.query}"</span>
              </div>

              {selectedRun.events.map((ev) => (
                <div key={ev.id} className="flex items-start gap-2 min-w-0">
                  <span className="text-[9.5px] text-[#64748b] shrink-0 tabular-nums pt-[1px]">
                    {formatTraceTime(ev.time)}
                  </span>
                  <span
                    className={`px-1.5 py-[1px] rounded border text-[9px] font-bold tracking-wide shrink-0 ${
                      STAGE_COLOR[ev.stage]
                    }`}
                  >
                    {ev.stage}
                  </span>
                  <div className="flex-1 min-w-0 break-words [overflow-wrap:anywhere]">
                    <span className={LEVEL_TEXT_COLOR[ev.level]}>{ev.message}</span>
                    {ev.detail && (
                      <div className="text-[9.5px] text-[#94a3b8] mt-0.5">{ev.detail}</div>
                    )}
                  </div>
                </div>
              ))}

              {selectedRun.status === 'running' && (
                <div className="flex items-center gap-2 pt-1 text-[#fb923c] text-[10px]">
                  <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                  <span>Menunggu respons upstream ({formatDuration(elapsedMs)})...</span>
                </div>
              )}

              {selectedRun.status === 'error' && selectedRun.errorMessage && (
                <div className="mt-2 p-2 rounded-lg border border-rose-500/35 bg-rose-500/10 flex items-start gap-2 text-rose-200 text-[10.5px]">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-400" />
                  <span className="break-words">{selectedRun.errorMessage}</span>
                </div>
              )}

              <div ref={logEndRef} />
            </>
          )}
        </div>
      </div>
    </div>
  );
};
