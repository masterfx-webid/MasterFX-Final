import React, { useState } from 'react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Check,
  Copy,
} from 'lucide-react';
import type {
  ChatSignalPayload,
  ChatSignalResultPayload,
  SignalLifecycleState,
} from '../services/communityChatService';

function formatNum(price: number, decimals: number): string {
  if (!Number.isFinite(price)) return '-';
  const fixed = price.toFixed(Math.max(0, Math.min(6, decimals)));
  return fixed.replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
}

function calcRiskReward(signal: ChatSignalPayload): string | null {
  const risk = Math.abs(signal.entry - signal.sl);
  const reward = Math.abs(signal.tp - signal.entry);
  if (!Number.isFinite(risk) || !Number.isFinite(reward) || risk <= 0) return null;
  const ratio = reward / risk;
  return `1:${ratio >= 10 ? ratio.toFixed(0) : ratio.toFixed(1)}`;
}

function resolveStatusMeta(
  state?: SignalLifecycleState,
  result?: ChatSignalResultPayload
): { label: string; colorClass: string } {
  const status = result?.status || state?.status || 'pending';
  if (status === 'tp') {
    return {
      label: 'Hit TP',
      colorClass: 'text-[#089981] dark:text-[#22c55e]',
    };
  }
  if (status === 'sl') {
    return {
      label: 'Hit SL',
      colorClass: 'text-[#f23645] dark:text-[#f87171]',
    };
  }
  if (status === 'running') {
    return {
      label: 'Aktif',
      colorClass: 'text-[#ea580c] dark:text-[#fb923c]',
    };
  }
  return {
    label: 'Menunggu',
    colorClass: 'text-neutral-500 dark:text-neutral-400',
  };
}

export interface TradeSetupTicketProps {
  signal: ChatSignalPayload;
  signalState?: SignalLifecycleState;
  signalResult?: ChatSignalResultPayload;
  compact?: boolean;
  onSelectSymbol?: (symbolCode: string) => void;
}

export const TradeSetupTicket: React.FC<TradeSetupTicketProps> = ({
  signal,
  signalState,
  signalResult,
  compact = false,
  onSelectSymbol,
}) => {
  const [copied, setCopied] = useState(false);
  const isBuy = signal.side === 'BUY';
  const rr = calcRiskReward(signal);
  const statusMeta = resolveStatusMeta(signalState, signalResult);

  const handleCopySetup = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const lines = [
      `MasterFX Setup — ${signal.symbolCode} ${signal.side}`,
      `Entry: ${formatNum(signal.entry, signal.decimals)}`,
      `SL: ${formatNum(signal.sl, signal.decimals)} (${signal.slPips} pips)`,
      `TP: ${formatNum(signal.tp, signal.decimals)} (${signal.tpPips} pips)`,
      ...(rr ? [`R:R ${rr}`] : []),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const pipsDelta = signalResult?.pips;

  return (
    <div
      className={`rounded-xl border border-neutral-200 dark:border-[#2a2e39] bg-neutral-50/75 dark:bg-[#1a1f2c] overflow-hidden ${
        compact ? 'text-xs' : 'text-[13px]'
      }`}
    >
      {/* Ticket Header Row */}
      <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 border-b border-neutral-200/80 dark:border-[#2a2e39]">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`inline-flex items-center gap-0.5 font-bold font-mono-num text-[11.5px] tracking-tight ${
              isBuy ? 'text-[#089981] dark:text-[#22c55e]' : 'text-[#f23645] dark:text-[#f87171]'
            }`}
          >
            {isBuy ? (
              <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <ArrowDownRight className="w-3.5 h-3.5 shrink-0" />
            )}
            {signal.side}
          </span>
          <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-600">
            ·
          </span>
          {onSelectSymbol ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSelectSymbol(signal.symbolCode);
              }}
              className="font-bold font-mono-num text-[#131722] dark:text-white hover:text-[#ea580c] transition-colors truncate cursor-pointer"
            >
              {signal.symbolCode}
            </button>
          ) : (
            <span className="font-bold font-mono-num text-[#131722] dark:text-white truncate">
              {signal.symbolCode}
            </span>
          )}
          {rr && (
            <>
              <span aria-hidden="true" className="text-neutral-300 dark:text-neutral-600 hidden sm:inline">
                ·
              </span>
              <span className="text-[11.5px] font-mono-num text-neutral-500 dark:text-neutral-400 hidden sm:inline">
                R:R {rr}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <span className={`text-[11.5px] font-semibold font-mono-num ${statusMeta.colorClass}`}>
            {statusMeta.label}
            {typeof pipsDelta === 'number' && Number.isFinite(pipsDelta)
              ? ` (${pipsDelta >= 0 ? '+' : ''}${pipsDelta.toFixed(0)}p)`
              : ''}
          </span>
          {!compact && (
            <button
              type="button"
              onClick={(e) => void handleCopySetup(e)}
              title="Salin setup"
              aria-label="Salin setup"
              className="p-1.5 -m-1 rounded-lg text-neutral-400 hover:text-[#131722] dark:hover:text-white hover:bg-neutral-200/60 dark:hover:bg-white/10 transition-colors cursor-pointer"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-[#089981]" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Price Grid */}
      <div className={`grid grid-cols-3 divide-x divide-neutral-200/70 dark:divide-[#2a2e39] font-mono-num ${compact ? 'py-2' : 'py-2.5'}`}>
        <div className="px-3">
          <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">Entry</div>
          <div className="font-bold text-[#131722] dark:text-white tabular-nums mt-0.5">
            {formatNum(signal.entry, signal.decimals)}
          </div>
        </div>
        <div className="px-3">
          <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">
            SL · {signal.slPips}p
          </div>
          <div className="font-bold text-[#f23645] dark:text-[#f87171] tabular-nums mt-0.5">
            {formatNum(signal.sl, signal.decimals)}
          </div>
        </div>
        <div className="px-3">
          <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">
            TP · {signal.tpPips}p
          </div>
          <div className="font-bold text-[#089981] dark:text-[#22c55e] tabular-nums mt-0.5">
            {formatNum(signal.tp, signal.decimals)}
          </div>
        </div>
      </div>
    </div>
  );
};
