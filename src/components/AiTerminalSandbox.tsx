import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { AiTraceEvent, AiTraceRun } from '../types/aiTrace';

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

interface CleanWorkLine {
  id: string;
  text: string;
  detail?: string;
  tone: 'normal' | 'accent' | 'done' | 'warn' | 'error';
}

const SKIP_STAGES = new Set(['SESSION', 'CACHE', 'INIT']);

function cleanMessageText(raw: string): string {
  return String(raw || '')
    .replace(/\s*\([^)]*(?:karakter|char|ms|gpt|deepseek|agnes|claude|gemini|zrouter)[^)]*\)/gi, '')
    .replace(/\b(?:bypass cache|streaming live|mode agentic[^•]*|gateway zrouter\.dev|engine:\s*\S+)/gi, '')
    .replace(/^(?:Rencana\s*\([^)]+\):\s*\d+\s*langkah)/i, 'Menyusun langkah analisa')
    .replace(/^Menghubungkan ke ZRouter.*$/i, 'Memproses permintaan dengan AI')
    .replace(/^Streaming langsung ke .*$/i, 'Menjalankan penalaran AI')
    .replace(/^Memvalidasi respons\s*&\s*perintah gambar chart$/i, 'Menyiapkan jawaban dan gambar chart')
    .replace(/^project_search\((.+)\)$/i, 'Mencari referensi kode $1')
    .replace(/^project_read_file\((.+)\)$/i, 'Membaca file $1')
    .replace(/^project_list_files\((.+)\)$/i, 'Memeriksa daftar file proyek')
    .replace(/^calculate\((.+)\)$/i, 'Menghitung $1')
    .replace(/^memory_recall.*$/i, 'Mengingat preferensi Anda')
    .replace(/^memory_save.*$/i, 'Menyimpan catatan penting')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function cleanDetailText(stage: AiTraceEvent['stage'], raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = String(raw).trim();
  if (!trimmed) return undefined;
  if (stage === 'DISPATCH' || stage === 'CONTEXT' || stage === 'SESSION' || stage === 'CACHE' || stage === 'INIT') {
    return undefined;
  }
  if (/^\d+\s*ms$/i.test(trimmed) || /token\s+\d+|ttfb|histori\s+\d+/i.test(trimmed)) {
    return undefined;
  }
  if (/^model id:/i.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

function buildCleanLines(run: AiTraceRun): CleanWorkLine[] {
  const lines: CleanWorkLine[] = [];
  const seen = new Set<string>();

  for (const ev of run.events) {
    if (SKIP_STAGES.has(ev.stage) && ev.level === 'info') continue;
    const text = cleanMessageText(ev.message);
    if (!text) continue;
    const dedupeKey = `${ev.stage}:${text.toLowerCase()}`;
    if (seen.has(dedupeKey) && !ev.replaceKey) continue;
    seen.add(dedupeKey);

    const detail = cleanDetailText(ev.stage, ev.detail);
    let tone: CleanWorkLine['tone'] = 'normal';
    if (ev.level === 'error' || ev.stage === 'ERROR') tone = 'error';
    else if (ev.level === 'warn' || ev.stage === 'RETRY' || ev.stage === 'FALLBACK' || ev.stage === 'ABORT') tone = 'warn';
    else if (ev.level === 'success' || ev.stage === 'DONE' || ev.stage === 'VERIFY') tone = 'done';
    else if (ev.stage === 'THINK' || ev.stage === 'PLAN' || ev.stage === 'DRAW' || ev.stage === 'STREAM') tone = 'accent';

    lines.push({
      id: ev.id,
      text,
      detail,
      tone,
    });
  }

  return lines;
}

function activeLabelForRun(run: AiTraceRun): string {
  const last = run.events.length > 0 ? run.events[run.events.length - 1] : null;
  if (!last) return 'AI sedang menyiapkan analisa';
  switch (last.stage) {
    case 'SCAN':
      return 'AI sedang membaca data chart';
    case 'PLAN':
      return 'AI sedang menyusun langkah analisa';
    case 'THINK':
      return 'AI sedang berpikir';
    case 'MEM':
      return 'AI sedang mengingat preferensi';
    case 'RAG':
      return 'AI sedang membaca file proyek';
    case 'TOOL':
      return 'AI sedang menghitung & memproses';
    case 'STREAM':
      return 'AI sedang menulis jawaban';
    case 'DRAW':
      return 'AI sedang menggambar di chart';
    case 'PARSE':
    case 'VERIFY':
      return 'AI sedang merapikan hasil';
    case 'RETRY':
    case 'FALLBACK':
      return 'AI sedang menyesuaikan proses';
    default:
      return 'AI sedang bekerja';
  }
}

const TypedLine: React.FC<{
  line: CleanWorkLine;
  animate: boolean;
  onTypingProgress?: () => void;
}> = ({ line, animate, onTypingProgress }) => {
  const fullText = line.detail ? `${line.text}\n${line.detail}` : line.text;
  const [visibleLen, setVisibleLen] = useState<number>(() => (animate ? 0 : fullText.length));

  useEffect(() => {
    if (!animate) {
      setVisibleLen(fullText.length);
      return;
    }
    if (visibleLen >= fullText.length) return;
    const step = fullText.length > 100 ? 4 : fullText.length > 55 ? 3 : 2;
    const timer = window.setTimeout(() => {
      setVisibleLen((prev) => Math.min(fullText.length, prev + step));
      onTypingProgress?.();
    }, 18);
    return () => window.clearTimeout(timer);
  }, [animate, fullText.length, onTypingProgress, visibleLen]);

  // Keep instant sync if the same replaceKey updates to a longer string
  useEffect(() => {
    if (!animate) {
      setVisibleLen(fullText.length);
    }
  }, [animate, fullText]);

  const isTyping = animate && visibleLen < fullText.length;
  const shown = fullText.slice(0, visibleLen);
  const newlineIdx = shown.indexOf('\n');
  const mainShown = newlineIdx >= 0 ? shown.slice(0, newlineIdx) : shown;
  const detailShown = newlineIdx >= 0 ? shown.slice(newlineIdx + 1) : '';

  const prefixColor =
    line.tone === 'error'
      ? 'text-[#dc2626] dark:text-[#f87171]'
      : line.tone === 'warn'
        ? 'text-[#d97706] dark:text-[#fbbf24]'
        : line.tone === 'done'
          ? 'text-[#059669] dark:text-[#34d399]'
          : line.tone === 'accent'
            ? 'text-[#ea580c] dark:text-[#fb923c]'
            : 'text-[#737373] dark:text-[#8a8a8a]';

  const textColor =
    line.tone === 'error'
      ? 'text-[#dc2626] dark:text-[#fca5a5]'
      : line.tone === 'warn'
        ? 'text-[#b45309] dark:text-[#fcd34d]'
        : 'text-[#131722] dark:text-[#e5e5e5]';

  const prefix =
    line.tone === 'done' ? '✓' : line.tone === 'error' ? '!' : line.tone === 'warn' ? '•' : '›';

  return (
    <div className="min-w-0 break-words [overflow-wrap:anywhere] leading-[1.65]">
      <div className="flex items-start gap-2">
        <span className={`shrink-0 font-bold select-none ${prefixColor}`}>{prefix}</span>
        <div className="min-w-0 flex-1">
          <span className={textColor}>{mainShown}</span>
          {isTyping && !detailShown && (
            <span className="inline-block w-[6px] h-[12px] ml-0.5 align-middle bg-[#ea580c] dark:bg-[#fb923c] animate-pulse" />
          )}
          {detailShown && (
            <div className="text-[11px] text-[#737373] dark:text-[#9ca3af] mt-0.5 leading-relaxed">
              {detailShown}
              {isTyping && (
                <span className="inline-block w-[6px] h-[11px] ml-0.5 align-middle bg-[#ea580c] dark:bg-[#fb923c] animate-pulse" />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export const AiTerminalSandbox: React.FC<AiTerminalSandboxProps> = ({ runs }) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const stickToBottomRef = useRef(true);
  const mountedRunIdsRef = useRef<Set<string>>(new Set(runs.filter((r) => r.status !== 'running').map((r) => r.id)));
  const [dotCount, setDotCount] = useState(1);

  const hasRunning = runs.some((r) => r.status === 'running');

  const processedRuns = useMemo(
    () =>
      runs.map((run) => ({
        run,
        lines: buildCleanLines(run),
        animateLines: run.status === 'running' || !mountedRunIdsRef.current.has(run.id),
      })),
    [runs]
  );

  // Subtle animated dots for active typing indicator
  useEffect(() => {
    if (!hasRunning) return;
    const id = window.setInterval(() => {
      setDotCount((prev) => (prev % 3) + 1);
    }, 420);
    return () => window.clearInterval(id);
  }, [hasRunning]);

  const scrollToBottomIfNeeded = () => {
    if (!stickToBottomRef.current) return;
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  };

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };

  useEffect(() => {
    scrollToBottomIfNeeded();
  }, [processedRuns.length, runs]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  const dots = '.'.repeat(dotCount);

  return (
    <div
      ref={scrollRef}
      onScroll={handleScroll}
      aria-label="Proses kerja AI"
      className="flex-1 min-h-0 w-full overflow-y-auto overflow-x-hidden px-3.5 sm:px-4 pt-2 pb-4 font-mono-num text-[11.5px] sm:text-[12px] text-[#131722] dark:text-[#e5e5e5] select-text"
    >
      {processedRuns.length === 0 ? (
        <div className="h-full min-h-[140px] flex flex-col items-center justify-center text-center px-4">
          <p className="text-[12px] font-sans font-semibold text-[#131722] dark:text-[#e5e5e5] mb-1">
            AI siap bekerja
          </p>
          <p className="text-[11px] font-sans text-[#737373] dark:text-[#8a8a8a] max-w-xs leading-relaxed">
            Saat Anda mengirim perintah, proses berpikir dan langkah kerja AI akan tampil di sini secara langsung.
          </p>
        </div>
      ) : (
        <div className="space-y-5 pb-1">
          {processedRuns.map(({ run, lines, animateLines }) => (
            <div key={run.id} className="space-y-2 min-w-0">
              <div className="break-words [overflow-wrap:anywhere] flex items-start gap-2">
                <span className="shrink-0 text-[#ea580c] dark:text-[#fb923c] font-bold">&gt;</span>
                <span className="font-sans font-semibold text-[#131722] dark:text-[#f1f5f9] leading-snug">
                  {run.query}
                </span>
              </div>

              <div className="space-y-1.5 pl-1 min-w-0">
                {lines.map((line) => (
                  <TypedLine
                    key={line.id}
                    line={line}
                    animate={animateLines && run.status === 'running'}
                    onTypingProgress={scrollToBottomIfNeeded}
                  />
                ))}

                {run.status === 'running' && (
                  <div className="flex items-center gap-2 pt-0.5 text-[11.5px] text-[#525252] dark:text-[#a1a1aa]">
                    <span className="inline-block w-[6px] h-[13px] bg-[#ea580c] dark:bg-[#fb923c] animate-pulse shrink-0" />
                    <span className="font-sans">
                      {activeLabelForRun(run)}
                      <span className="inline-block w-4 text-left">{dots}</span>
                    </span>
                  </div>
                )}

                {run.status === 'done' && (
                  <div className="flex items-center gap-2 pt-0.5 text-[11px] text-[#059669] dark:text-[#34d399]">
                    <span className="font-bold">✓</span>
                    <span className="font-sans">
                      Selesai{run.drawCount && run.drawCount > 0 ? ` · ${run.drawCount} gambar diterapkan` : ''}
                    </span>
                  </div>
                )}

                {run.status === 'aborted' && (
                  <div className="flex items-center gap-2 pt-0.5 text-[11px] text-[#d97706] dark:text-[#fbbf24]">
                    <span className="font-bold">•</span>
                    <span className="font-sans">Dihentikan</span>
                  </div>
                )}

                {run.status === 'error' && run.errorMessage && (
                  <div className="flex items-start gap-2 pt-0.5 text-[11px] text-[#dc2626] dark:text-[#f87171] break-words [overflow-wrap:anywhere]">
                    <span className="font-bold shrink-0">!</span>
                    <span className="font-sans">{run.errorMessage}</span>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
