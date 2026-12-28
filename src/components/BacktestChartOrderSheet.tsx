import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Check, ChevronDown, ChevronUp, Minus, Plus, XCircle } from 'lucide-react';
import { BacktestCurrency, BacktestOffsetUnit, BacktestPosition, SymbolInfo } from '../types';
import {
  calculatePipsBetween,
  calculatePositionPnl,
  formatCurrencyCompact,
  formatCurrencyWithCode,
  formatOffsetDisplayValue,
  getSymbolSpec,
  resolveTargetPriceFromOffset,
  roundCurrencyAmount,
} from '../services/backtestService';
import { formatPrice } from '../utils/formatters';
import { PairIcon } from './PairIcon';
import { ChartOrderDraft } from './BacktestChartOrderOverlay';
import { BacktestOffsetUnitSelect } from './BacktestOffsetUnitSelect';
import { getBrokerUnitInfo } from '../utils/brokerUnitMath';
import { BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

interface BacktestChartOrderSheetProps {
  order: BacktestPosition;
  draft: ChartOrderDraft;
  symbolInfo: SymbolInfo;
  livePrice: number | null;
  balance?: number;
  currency?: BacktestCurrency;
  isDarkTheme?: boolean;
  onUpdateDraft?: (updates: Partial<Omit<ChartOrderDraft, 'orderId'>>) => void;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
  onCloseOrder: () => Promise<void> | void;
}

function formatSymbolCodeDisplay(code: string): string {
  const raw = (code || '').trim();
  if (!raw) return '';
  if (/^[A-Z]{6}$/.test(raw)) return `${raw.slice(0, 3)}/${raw.slice(3, 6)}`;
  if (/^[A-Z0-9]+USDT$/.test(raw) && raw.length > 4) return `${raw.slice(0, -4)}/USDT`;
  return raw;
}

function formatOrderDateTime(epoch: number): string {
  const ms = epoch > 1e12 ? epoch : epoch * 1000;
  const d = new Date(ms);
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy}, ${hh}:${min}:${ss}`;
}

export const BacktestChartOrderSheet: React.FC<BacktestChartOrderSheetProps> = ({
  order,
  draft,
  symbolInfo,
  livePrice,
  balance = 1000,
  currency = 'USD' as BacktestCurrency,
  isDarkTheme = false,
  onUpdateDraft,
  onCancel,
  onConfirm,
  onCloseOrder,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);

  const [entryInput, setEntryInput] = useState<string>(() =>
    draft.entryPrice.toFixed(order.decimals)
  );
  const [tpUnit, setTpUnit] = useState<BacktestOffsetUnit>('price');
  const [slUnit, setSlUnit] = useState<BacktestOffsetUnit>('price');
  const [tpInput, setTpInput] = useState<string>(() =>
    draft.takeProfit !== null
      ? formatOffsetDisplayValue(
          order.symbolCode,
          draft.entryPrice,
          draft.takeProfit,
          order.side,
          order.lots,
          balance,
          'price',
          order.decimals,
          currency
        )
      : ''
  );
  const [slInput, setSlInput] = useState<string>(() =>
    draft.stopLoss !== null
      ? formatOffsetDisplayValue(
          order.symbolCode,
          draft.entryPrice,
          draft.stopLoss,
          order.side,
          order.lots,
          balance,
          'price',
          order.decimals,
          currency
        )
      : ''
  );

  // Track values emitted from sheet inputs so external chart-drag updates still sync cleanly
  const lastEmittedRef = useRef<{
    orderId: string;
    entryPrice: number;
    takeProfit: number | null;
    stopLoss: number | null;
  }>({
    orderId: draft.orderId,
    entryPrice: draft.entryPrice,
    takeProfit: draft.takeProfit,
    stopLoss: draft.stopLoss,
  });

  // Reset expanded/units only when selecting a different order
  useEffect(() => {
    setIsExpanded(false);
    setTpUnit('price');
    setSlUnit('price');
    setEntryInput(draft.entryPrice.toFixed(order.decimals));
    setTpInput(
      draft.takeProfit !== null ? draft.takeProfit.toFixed(order.decimals) : ''
    );
    setSlInput(
      draft.stopLoss !== null ? draft.stopLoss.toFixed(order.decimals) : ''
    );
    lastEmittedRef.current = {
      orderId: draft.orderId,
      entryPrice: draft.entryPrice,
      takeProfit: draft.takeProfit,
      stopLoss: draft.stopLoss,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);

  // Sync external draft.entryPrice changes (e.g. dragging pending entry line on chart)
  useEffect(() => {
    if (draft.entryPrice !== lastEmittedRef.current.entryPrice) {
      lastEmittedRef.current.entryPrice = draft.entryPrice;
      setEntryInput(draft.entryPrice.toFixed(order.decimals));
    }
  }, [draft.entryPrice, order.decimals]);

  // Sync external draft.takeProfit changes (e.g. dragging TP handle on chart)
  useEffect(() => {
    if (draft.takeProfit !== lastEmittedRef.current.takeProfit) {
      lastEmittedRef.current.takeProfit = draft.takeProfit;
      setTpInput(
        draft.takeProfit !== null
          ? formatOffsetDisplayValue(
              order.symbolCode,
              draft.entryPrice,
              draft.takeProfit,
              order.side,
              order.lots,
              balance,
              tpUnit,
              order.decimals,
              currency
            )
          : ''
      );
    }
  }, [
    draft.takeProfit,
    draft.entryPrice,
    order.symbolCode,
    order.side,
    order.lots,
    order.decimals,
    balance,
    tpUnit,
    currency,
  ]);

  // Sync external draft.stopLoss changes (e.g. dragging SL handle on chart)
  useEffect(() => {
    if (draft.stopLoss !== lastEmittedRef.current.stopLoss) {
      lastEmittedRef.current.stopLoss = draft.stopLoss;
      setSlInput(
        draft.stopLoss !== null
          ? formatOffsetDisplayValue(
              order.symbolCode,
              draft.entryPrice,
              draft.stopLoss,
              order.side,
              order.lots,
              balance,
              slUnit,
              order.decimals,
              currency
            )
          : ''
      );
    }
  }, [
    draft.stopLoss,
    draft.entryPrice,
    order.symbolCode,
    order.side,
    order.lots,
    order.decimals,
    balance,
    slUnit,
    currency,
  ]);

  const refPrice =
    typeof livePrice === 'number' && livePrice > 0
      ? livePrice
      : symbolInfo.defaultPrice || order.entryPrice;

  const isBuy = order.side === 'BUY';
  const isPending = order.status === 'pending';
  const anchorPrice = isPending ? draft.entryPrice : refPrice;
  const spec = getSymbolSpec(order.symbolCode, draft.entryPrice);

  const floatingPnl = !isPending ? calculatePositionPnl(order, refPrice, currency) : 0;

  const tpPnl =
    typeof draft.takeProfit === 'number' && draft.takeProfit > 0
      ? calculatePositionPnl({ ...order, entryPrice: draft.entryPrice }, draft.takeProfit, currency)
      : null;
  const slPnl =
    typeof draft.stopLoss === 'number' && draft.stopLoss > 0
      ? calculatePositionPnl({ ...order, entryPrice: draft.entryPrice }, draft.stopLoss, currency)
      : null;

  const tpPips =
    typeof draft.takeProfit === 'number' && draft.takeProfit > 0
      ? calculatePipsBetween(order.symbolCode, draft.entryPrice, draft.takeProfit, order.side)
      : null;
  const slPips =
    typeof draft.stopLoss === 'number' && draft.stopLoss > 0
      ? calculatePipsBetween(order.symbolCode, draft.entryPrice, draft.stopLoss, order.side)
      : null;

  const tpBalancePct =
    tpPnl !== null && balance > 0 ? (tpPnl / balance) * 100 : null;
  const slBalancePct =
    slPnl !== null && balance > 0 ? (slPnl / balance) * 100 : null;

  // Emit entry price update from input/stepper
  const commitEntryValue = useCallback(
    (rawStr: string) => {
      setEntryInput(rawStr);
      const parsed = parseFloat(rawStr);
      if (Number.isFinite(parsed) && parsed > 0) {
        const rounded = Number(parsed.toFixed(order.decimals));
        lastEmittedRef.current.entryPrice = rounded;
        onUpdateDraft?.({ entryPrice: rounded });
      }
    },
    [order.decimals, onUpdateDraft]
  );

  const handleStepEntry = useCallback(
    (delta: number) => {
      const base = parseFloat(entryInput) || draft.entryPrice;
      const step = spec.pipSize * 10;
      const next = Math.max(spec.pipSize, Number((base + delta * step).toFixed(order.decimals)));
      const nextStr = next.toFixed(order.decimals);
      setEntryInput(nextStr);
      lastEmittedRef.current.entryPrice = next;
      onUpdateDraft?.({ entryPrice: next });
    },
    [entryInput, draft.entryPrice, spec.pipSize, order.decimals, onUpdateDraft]
  );

  // Emit TP/SL update from input/stepper
  const commitTargetInput = useCallback(
    (rawStr: string, unit: BacktestOffsetUnit, isTp: boolean) => {
      if (isTp) {
        setTpInput(rawStr);
      } else {
        setSlInput(rawStr);
      }

      if (rawStr.trim() === '') {
        if (isTp) {
          lastEmittedRef.current.takeProfit = null;
          onUpdateDraft?.({ takeProfit: null });
        } else {
          lastEmittedRef.current.stopLoss = null;
          onUpdateDraft?.({ stopLoss: null });
        }
        return;
      }

      const parsed = parseFloat(rawStr);
      if (!Number.isFinite(parsed)) return;

      const resolved = resolveTargetPriceFromOffset(
        order.symbolCode,
        draft.entryPrice,
        order.side,
        order.lots,
        balance,
        unit,
        parsed,
        isTp,
        order.decimals,
        currency
      );

      if (resolved !== null && resolved > 0) {
        if (isTp) {
          lastEmittedRef.current.takeProfit = resolved;
          onUpdateDraft?.({ takeProfit: resolved });
        } else {
          lastEmittedRef.current.stopLoss = resolved;
          onUpdateDraft?.({ stopLoss: resolved });
        }
      }
    },
    [
      order.symbolCode,
      order.side,
      order.lots,
      order.decimals,
      draft.entryPrice,
      balance,
      currency,
      onUpdateDraft,
    ]
  );

  const handleStepTarget = useCallback(
    (delta: number, unit: BacktestOffsetUnit, isTp: boolean) => {
      const currentStr = isTp ? tpInput : slInput;
      let nextStr = currentStr;

      if (unit === 'price') {
        const step = spec.pipSize * 10;
        if (currentStr.trim() === '') {
          const defaultDir = isTp ? (isBuy ? 1 : -1) : isBuy ? -1 : 1;
          const initialPrice = Math.max(
            spec.pipSize,
            anchorPrice + defaultDir * spec.pipSize * 50
          );
          nextStr = initialPrice.toFixed(order.decimals);
        } else {
          const base = parseFloat(currentStr) || anchorPrice;
          const next = Math.max(spec.pipSize, base + delta * step);
          nextStr = next.toFixed(order.decimals);
        }
      } else if (unit === 'pips') {
        const base =
          currentStr.trim() === ''
            ? isTp
              ? 40
              : -40
            : parseFloat(currentStr) || 0;
        const nextPips =
          currentStr.trim() === ''
            ? base
            : Number((base + delta * 10).toFixed(1));
        nextStr = String(nextPips);
      } else if (unit === 'usd') {
        const moneyStep =
          currency === 'IDR' ? 50000 : currency === 'CENT' ? 500 : 5;
        const defaultBase =
          currency === 'IDR' ? 100000 : currency === 'CENT' ? 1000 : 10;
        const base =
          currentStr.trim() === ''
            ? isTp
              ? defaultBase
              : -defaultBase
            : parseFloat(currentStr) || (isTp ? defaultBase : -defaultBase);
        const nextMoney =
          currentStr.trim() === ''
            ? base
            : roundCurrencyAmount(base + delta * moneyStep, currency);
        nextStr = String(nextMoney);
      } else {
        const base =
          currentStr.trim() === ''
            ? isTp
              ? 2
              : -2
            : parseFloat(currentStr) || (isTp ? 2 : -2);
        const nextPct =
          currentStr.trim() === '' ? base : Number((base + delta * 0.5).toFixed(2));
        nextStr = String(nextPct);
      }

      commitTargetInput(nextStr, unit, isTp);
    },
    [
      tpInput,
      slInput,
      spec.pipSize,
      isBuy,
      anchorPrice,
      order.decimals,
      currency,
      commitTargetInput,
    ]
  );

  const handleUnitChange = useCallback(
    (nextUnit: BacktestOffsetUnit, isTp: boolean) => {
      const currentTarget = isTp ? draft.takeProfit : draft.stopLoss;
      const formatted =
        currentTarget !== null && currentTarget > 0
          ? formatOffsetDisplayValue(
              order.symbolCode,
              draft.entryPrice,
              currentTarget,
              order.side,
              order.lots,
              balance,
              nextUnit,
              order.decimals,
              currency
            )
          : '';
      if (isTp) {
        setTpUnit(nextUnit);
        setTpInput(formatted);
      } else {
        setSlUnit(nextUnit);
        setSlInput(formatted);
      }
    },
    [
      draft.takeProfit,
      draft.stopLoss,
      draft.entryPrice,
      order.symbolCode,
      order.side,
      order.lots,
      order.decimals,
      balance,
      currency,
    ]
  );

  // Swipe-up / Swipe-down gesture state for expanding confirmation box into SL/TP editor
  const swipeStateRef = useRef<{
    startY: number;
    startX: number;
    didSwipe: boolean;
  } | null>(null);
  const suppressHandleClickRef = useRef(false);

  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      const st = swipeStateRef.current;
      if (!st || st.didSwipe) return;
      const dy = e.clientY - st.startY;
      const dx = e.clientX - st.startX;
      if (Math.abs(dy) >= 20 && Math.abs(dy) > Math.abs(dx)) {
        st.didSwipe = true;
        suppressHandleClickRef.current = true;
        if (dy < 0) {
          setIsExpanded(true);
        } else {
          setIsExpanded(false);
        }
      }
    };

    const handleEnd = () => {
      const hadSwipe = Boolean(swipeStateRef.current?.didSwipe);
      swipeStateRef.current = null;
      if (hadSwipe) {
        setTimeout(() => {
          suppressHandleClickRef.current = false;
        }, 80);
      }
    };

    window.addEventListener('pointermove', handleMove, { passive: true });
    window.addEventListener('pointerup', handleEnd);
    window.addEventListener('pointercancel', handleEnd);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleEnd);
      window.removeEventListener('pointercancel', handleEnd);
    };
  }, []);

  const startSwipeGesture = useCallback(
    (e: React.PointerEvent<HTMLElement>, ignoreInteractive = true) => {
      if (ignoreInteractive) {
        const target = e.target as HTMLElement | null;
        if (target && target.closest('button, input, select, a, label')) {
          return;
        }
      }
      suppressHandleClickRef.current = false;
      swipeStateRef.current = {
        startY: e.clientY,
        startX: e.clientX,
        didSwipe: false,
      };
    },
    []
  );

  const textPrimary = isDarkTheme ? 'text-[#e5e5e5]' : 'text-[#131722]';
  const cardBg = isDarkTheme ? 'bg-[#1e222d]' : 'bg-[#ffffff]';
  const subtleBg = isDarkTheme
    ? 'bg-[#2a2e39] hover:bg-[#2a2e39] text-[#e5e5e5]'
    : 'bg-[#f0f0f0] hover:bg-[#e5e5e5] text-[#131722]';
  const borderCol = isDarkTheme ? 'border-[#2a2e39]' : 'border-[#e5e5e5]';
  const textMuted = isDarkTheme ? 'text-[#8a8a8a]' : 'text-[#737373]';

  return (
    <div
      id="backtest_chart_order_sheet"
      className={`relative w-full max-w-2xl lg:max-w-3xl mx-auto rounded-t-[16px] border-t border-x border-b-0 fintech-sheet select-none transition-colors overflow-hidden ${textPrimary}`}
    >
      {/* Subtle Institutional Micro-Grid */}

      {/* Top Floating Drag Handle + Split-Capsule Header */}
      <div className="relative z-20 px-3 sm:px-4 pt-1.5 pb-2">
        <div
          onPointerDown={(e) => startSwipeGesture(e, false)}
          onClick={() => {
            if (suppressHandleClickRef.current) {
              suppressHandleClickRef.current = false;
              return;
            }
            setIsExpanded((prev) => !prev);
          }}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setIsExpanded((prev) => !prev);
            }
          }}
          aria-expanded={isExpanded}
          aria-label={
            isExpanded
              ? 'Geser ke bawah untuk ringkas panel konfirmasi'
              : 'Geser ke atas untuk edit SL dan TP'
          }
          className="w-full flex flex-col items-center justify-center py-1 mb-1.5 cursor-grab active:cursor-grabbing touch-none group"
        >
          <span
            className={`w-10 h-1 rounded-full transition-colors ${
              isDarkTheme
                ? 'bg-[#363a45] group-hover:bg-[#ea580c]'
                : 'bg-[#e5e5e5] group-hover:bg-[#ea580c]'
            }`}
          />
          <span className={`mt-1 flex items-center gap-1 text-[9.5px] font-mono-num font-bold uppercase tracking-wider ${textMuted}`}>
            {isExpanded ? (
              <>
                <ChevronDown className="w-3 h-3 text-[#ea580c]" />
                <span>Geser ke bawah untuk ringkas</span>
              </>
            ) : (
              <>
                <ChevronUp className="w-3 h-3 text-[#ea580c]" />
                <span>Geser ke atas untuk edit SL / TP</span>
              </>
            )}
          </span>
        </div>

        {/* Floating Split-Capsule Header Row */}
        <header
          onPointerDown={(e) => startSwipeGesture(e, true)}
          className="pointer-events-none flex items-center justify-between gap-2 touch-none"
        >
          <div className="pointer-events-auto relative h-[46px] sm:h-[48px] pl-3.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold uppercase tracking-wider text-[#ea580c] block leading-none mb-0.5 truncate">
                ATUR ORDER &amp; SL / TP
              </span>
              <div className="text-[12.5px] sm:text-sm font-mono-num font-black tracking-tight leading-tight truncate">
                TIKET #{order.ticket}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              void onCloseOrder();
            }}
            className="pointer-events-auto relative h-[46px] sm:h-[48px] px-3.5 rounded-full fintech-capsule text-[10.5px] sm:text-[11px] font-mono-num font-bold uppercase tracking-wide flex items-center gap-1.5 cursor-pointer transition-colors text-[#f23645] hover:bg-[#f23645] hover:text-[#ffffff] hover:border-[#f23645] active:scale-95 shrink-0"
          >
            <XCircle className="w-3.5 h-3.5 shrink-0" />
            <span>{isPending ? 'Batalkan Order' : 'Tutup Order'}</span>
          </button>
        </header>
      </div>

      {/* Content Area with bottom clearance for floating footer pills */}
      <div className="relative z-10 px-3.5 sm:px-4 pb-[76px]">
        {/* Order Summary Card (always visible; swipeable upwards when collapsed) */}
        <div
          onPointerDown={(e) => startSwipeGesture(e, true)}
          className={`rounded-2xl border p-2.5 sm:p-3 ${!isExpanded ? 'touch-none' : ''} ${cardBg} ${borderCol}`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <PairIcon symbol={order.symbolCode} size="md" variant="dual" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs sm:text-sm font-black tracking-tight">
                    {formatSymbolCodeDisplay(order.symbolCode)}
                  </span>
                  {draft.takeProfit !== null && (
                    <span
                      className={`text-[9.5px] font-mono-num font-bold px-1.5 py-0.5 rounded-md border ${borderCol} text-[#089981]`}
                    >
                      TP
                    </span>
                  )}
                  {draft.stopLoss !== null && (
                    <span
                      className={`text-[9.5px] font-mono-num font-bold px-1.5 py-0.5 rounded-md border ${borderCol} text-[#f23645]`}
                    >
                      SL
                    </span>
                  )}
                </div>
                <div className="text-[11px] font-medium mt-0.5 truncate">
                  <span className={isBuy ? 'text-[#089981] font-bold' : 'text-[#f23645] font-bold'}>
                    {isPending
                      ? order.orderType.replace('_', ' ')
                      : isBuy
                      ? 'Beli'
                      : 'Jual'}{' '}
                    {order.lots.toFixed(2)} lot
                  </span>{' '}
                  <span className={textMuted}>
                    pada {formatPrice(draft.entryPrice, order.decimals)}
                  </span>
                </div>
              </div>
            </div>

            <div className="text-right font-mono-num tabular-nums shrink-0">
              {!isPending ? (
                <div
                  className={`text-xs sm:text-sm font-black ${
                    floatingPnl > 0
                      ? 'text-[#089981]'
                      : floatingPnl < 0
                      ? 'text-[#f23645]'
                      : ''
                  }`}
                >
                  {formatCurrencyWithCode(floatingPnl, currency, { signed: true })}
                </div>
              ) : (
                <div className={`text-xs font-bold ${textMuted}`}>Pending</div>
              )}
              <div className={`text-[11px] mt-0.5 ${textMuted}`}>
                {formatPrice(refPrice, order.decimals)}
              </div>
            </div>
          </div>

          {/* Compact SL / TP Summary Row when collapsed */}
          {!isExpanded && (
            <div
              className={`mt-2 pt-2 border-t border-dashed flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] font-mono-num tabular-nums ${
                isDarkTheme ? 'border-[#2a2e39]' : 'border-[#e5e5e5]'
              }`}
            >
              <span>
                <span className={textMuted}>Batas Rugi (SL): </span>
                <strong className="text-[#f23645]">
                  {draft.stopLoss ? formatPrice(draft.stopLoss, order.decimals) : '—'}
                </strong>
                {slPnl !== null && (
                  <span className={`ml-1 ${slPnl >= 0 ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                    ({formatCurrencyCompact(slPnl, currency, { signed: true })})
                  </span>
                )}
              </span>
              <span>
                <span className={textMuted}>Batas Untung (TP): </span>
                <strong className="text-[#089981]">
                  {draft.takeProfit ? formatPrice(draft.takeProfit, order.decimals) : '—'}
                </strong>
                {tpPnl !== null && (
                  <span className={`ml-1 ${tpPnl >= 0 ? 'text-[#089981]' : 'text-[#f23645]'}`}>
                    ({formatCurrencyCompact(tpPnl, currency, { signed: true })})
                  </span>
                )}
              </span>
            </div>
          )}
        </div>

        {/* Expandable SL / TP & Trigger Price Editor (Swipe up to reveal) */}
        <AnimatePresence initial={false}>
          {isExpanded && (
            <motion.div
              key="expanded_sl_tp_editor"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="overflow-hidden"
            >
              <div className="max-h-[46dvh] overflow-y-auto no-scrollbar pt-2.5 pb-1 space-y-3 pr-0.5">
                {/* Timestamp Row */}
                <div className="flex items-center justify-between text-[11px] px-0.5">
                  <span className={textMuted}>Waktu</span>
                  <span className="font-mono-num font-bold tabular-nums">
                    {formatOrderDateTime(order.openTime)}
                  </span>
                </div>

                {/* Pending Trigger Price Stepper (only for pending orders) */}
                {isPending && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className={`font-semibold ${textMuted}`}>Harga Trigger</span>
                      <span className={`text-[11px] font-mono-num ${textMuted}`}>
                        Pasar {formatPrice(refPrice, order.decimals)}
                      </span>
                    </div>
                    <div className={`flex items-center rounded-xl border overflow-hidden h-10 ${cardBg} ${borderCol}`}>
                      <button
                        type="button"
                        onClick={() => handleStepEntry(-1)}
                        aria-label="Kurangi harga trigger"
                        className={`w-10 h-full flex items-center justify-center border-r cursor-pointer transition-colors ${borderCol} hover:text-[#ea580c]`}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        step="any"
                        inputMode="decimal"
                        value={entryInput}
                        onChange={(e) => commitEntryValue(e.target.value)}
                        onBlur={() => {
                          const p = parseFloat(entryInput);
                          if (Number.isFinite(p) && p > 0) {
                            setEntryInput(p.toFixed(order.decimals));
                          } else {
                            setEntryInput(draft.entryPrice.toFixed(order.decimals));
                          }
                        }}
                        className="flex-1 min-w-0 bg-transparent text-center font-mono-num text-xs sm:text-sm font-bold focus:outline-none tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => handleStepEntry(1)}
                        aria-label="Tambah harga trigger"
                        className={`w-10 h-full flex items-center justify-center border-l cursor-pointer transition-colors ${borderCol} hover:text-[#ea580c]`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Batas Untung (Take Profit) Editor */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#089981]">
                      Batas Untung (TP)
                    </span>
                    <button
                      type="button"
                      onClick={() => commitTargetInput('', tpUnit, true)}
                      className="text-[11px] font-semibold text-[#ea580c] hover:underline cursor-pointer"
                    >
                      Hapus
                    </button>
                  </div>
                  <div className={`grid grid-cols-12 rounded-xl border overflow-hidden h-10 ${cardBg} ${borderCol}`}>
                    <div className={`col-span-8 flex items-center border-r ${borderCol}`}>
                      <button
                        type="button"
                        onClick={() => handleStepTarget(-1, tpUnit, true)}
                        aria-label="Kurangi batas untung"
                        className="w-9 h-full flex items-center justify-center cursor-pointer hover:text-[#089981] shrink-0"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        step="any"
                        inputMode="decimal"
                        placeholder="Belum diatur"
                        value={tpInput}
                        onChange={(e) => commitTargetInput(e.target.value, tpUnit, true)}
                        className="w-full min-w-0 bg-transparent text-center font-mono-num text-xs font-bold focus:outline-none tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => handleStepTarget(1, tpUnit, true)}
                        aria-label="Tambah batas untung"
                        className="w-9 h-full flex items-center justify-center cursor-pointer hover:text-[#089981] shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="col-span-4 h-full">
                      <BacktestOffsetUnitSelect
                        value={tpUnit}
                        currency={currency}
                        onChange={(unit) => handleUnitChange(unit, true)}
                        isDarkTheme={isDarkTheme}
                        ariaLabel="Satuan batas untung"
                        pipUnitLabel={getBrokerUnitInfo({ symbol: order.symbolCode, decimals: order.decimals, category: symbolInfo?.category, referencePrice: order.entryPrice }).pipLabel}
                      />
                    </div>
                  </div>
                  {draft.takeProfit !== null && tpPnl !== null && (
                    <div className={`text-[11px] font-mono-num tabular-nums ${textMuted}`}>
                      {formatCurrencyWithCode(tpPnl, currency, { signed: true })} |{' '}
                      {(tpBalancePct ?? 0).toFixed(2)} % | {tpPips}{' '}
                      {getBrokerUnitInfo({ symbol: order.symbolCode, decimals: order.decimals, category: symbolInfo?.category, referencePrice: order.entryPrice }).pipLabel}
                      {tpUnit !== 'price' && (
                        <span className="ml-1.5 text-[#089981]">
                          ({formatPrice(draft.takeProfit, order.decimals)})
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Batas Rugi (Stop Loss) Editor */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#f23645]">
                      Batas Rugi (SL)
                    </span>
                    <button
                      type="button"
                      onClick={() => commitTargetInput('', slUnit, false)}
                      className="text-[11px] font-semibold text-[#ea580c] hover:underline cursor-pointer"
                    >
                      Hapus
                    </button>
                  </div>
                  <div className={`grid grid-cols-12 rounded-xl border overflow-hidden h-10 ${cardBg} ${borderCol}`}>
                    <div className={`col-span-8 flex items-center border-r ${borderCol}`}>
                      <button
                        type="button"
                        onClick={() => handleStepTarget(-1, slUnit, false)}
                        aria-label="Kurangi batas rugi"
                        className="w-9 h-full flex items-center justify-center cursor-pointer hover:text-[#f23645] shrink-0"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <input
                        type="number"
                        step="any"
                        inputMode="decimal"
                        placeholder="Belum diatur"
                        value={slInput}
                        onChange={(e) => commitTargetInput(e.target.value, slUnit, false)}
                        className="w-full min-w-0 bg-transparent text-center font-mono-num text-xs font-bold focus:outline-none tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => handleStepTarget(1, slUnit, false)}
                        aria-label="Tambah batas rugi"
                        className="w-9 h-full flex items-center justify-center cursor-pointer hover:text-[#f23645] shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="col-span-4 h-full">
                      <BacktestOffsetUnitSelect
                        value={slUnit}
                        currency={currency}
                        onChange={(unit) => handleUnitChange(unit, false)}
                        isDarkTheme={isDarkTheme}
                        ariaLabel="Satuan batas rugi"
                        pipUnitLabel={getBrokerUnitInfo({ symbol: order.symbolCode, decimals: order.decimals, category: symbolInfo?.category, referencePrice: order.entryPrice }).pipLabel}
                      />
                    </div>
                  </div>
                  {draft.stopLoss !== null && slPnl !== null && (
                    <div className={`text-[11px] font-mono-num tabular-nums ${textMuted}`}>
                      {formatCurrencyWithCode(slPnl, currency, { signed: true })} |{' '}
                      {(slBalancePct ?? 0).toFixed(2)} % | {slPips}{' '}
                      {getBrokerUnitInfo({ symbol: order.symbolCode, decimals: order.decimals, category: symbolInfo?.category, referencePrice: order.entryPrice }).pipLabel}
                      {slUnit !== 'price' && (
                        <span className="ml-1.5 text-[#f23645]">
                          ({formatPrice(draft.stopLoss, order.decimals)})
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Floating Split-Capsule Action Buttons: Batal | Konfirmasi */}
      <footer
        className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-4 pt-2 fintech-floating-footer select-none"
        style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
      >
        <div className="pointer-events-none flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="pointer-events-auto relative h-[46px] sm:h-[48px] px-5 fintech-capsule hover:bg-[#e6e6e6] dark:hover:bg-[#2a2e39] hover:border-[#d4d4d4] dark:hover:border-[#404040] text-[#525252] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] font-semibold text-[11px] sm:text-xs tracking-wider uppercase transition-colors cursor-pointer rounded-full active:scale-[0.98] font-mono-num whitespace-nowrap shrink-0"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => {
              void onConfirm();
            }}
            className={`pointer-events-auto relative h-[46px] sm:h-[48px] px-5 sm:px-6 ${BTN_PRIMARY_FINTECH} active:scale-[0.98] font-bold text-[11px] sm:text-xs tracking-wider uppercase flex items-center justify-center gap-1.5 transition-all cursor-pointer rounded-full font-mono-num whitespace-nowrap shrink-0`}
          >
            <Check className="w-3.5 h-3.5 stroke-[1] shrink-0" />
            <span>Konfirmasi</span>
          </button>
        </div>
      </footer>
    </div>
  );
};
