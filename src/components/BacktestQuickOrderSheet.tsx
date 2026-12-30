import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { ChevronDown, ChevronUp, Minus, Plus, X } from 'lucide-react';
import {
  BacktestAccountState,
  BacktestCurrency,
  BacktestOrderType,
  BrokerHmrStatus,
  BrokerSpreadInfo,
  JournalAccountSummary,
  SymbolInfo,
  TradingAccountMode,
} from '../types';
import {
  calculateOrderRequiredMargin,
  calculateTotalFloatingPnl,
  calculateUsedMargin,
  formatCurrencyCompact,
  formatCurrencyWithCode,
  getBacktestLivePrice,
  getSymbolSpec,
  normalizeBacktestCurrency,
  roundCurrencyAmount,
} from '../services/backtestService';
import { formatPrice } from '../utils/formatters';
import { PairIcon } from './PairIcon';
import { BTN_ACTIVE_FINTECH, BTN_PRIMARY_FINTECH } from '../utils/buttonStyles';

export interface QuickOrderChartDraft {
  side: 'BUY' | 'SELL';
  orderMode: 'market' | 'pending';
  pendingType: Exclude<BacktestOrderType, 'BUY' | 'SELL'>;
  entryPrice: number;
  lots: number;
  takeProfit: number | null;
  stopLoss: number | null;
}

type SheetSnap = 'compact' | 'half' | 'expanded';

interface BacktestQuickOrderSheetProps {
  draft: QuickOrderChartDraft;
  account: BacktestAccountState;
  symbolInfo: SymbolInfo;
  livePrice: number | null;
  brokerSpread?: BrokerSpreadInfo | null;
  brokerHmr?: BrokerHmrStatus | null;
  onOpenHmrModal?: () => void;
  isDarkTheme?: boolean;
  tradingMode?: TradingAccountMode;
  journalSummary?: JournalAccountSummary | null;
  isInvestor?: boolean;
  onUpdateDraft: (updates: Partial<QuickOrderChartDraft>) => void;
  onChangeDefaultLots: (lots: number) => void;
  onPlaceMarketOrder: (
    symbol: SymbolInfo,
    side: 'BUY' | 'SELL',
    lots: number,
    sl?: number | null,
    tp?: number | null
  ) => Promise<boolean> | boolean;
  onPlacePendingOrder: (
    symbol: SymbolInfo,
    orderType: Exclude<BacktestOrderType, 'BUY' | 'SELL'>,
    lots: number,
    triggerPrice: number,
    sl?: number | null,
    tp?: number | null
  ) => Promise<boolean> | boolean;
  onClose: () => void;
}

function formatSymbolCodeDisplay(code: string): string {
  const raw = (code || '').trim();
  if (!raw) return '';
  if (/^[A-Z]{6}$/.test(raw)) return `${raw.slice(0, 3)}/${raw.slice(3, 6)}`;
  if (/^[A-Z0-9]+USDT$/.test(raw) && raw.length > 4) return `${raw.slice(0, -4)}/USDT`;
  return raw;
}

export const BacktestQuickOrderSheet: React.FC<BacktestQuickOrderSheetProps> = ({
  draft,
  account,
  symbolInfo,
  livePrice,
  brokerSpread = null,
  brokerHmr = null,
  onOpenHmrModal,
  isDarkTheme = false,
  tradingMode = 'backtest',
  journalSummary = null,
  isInvestor = false,
  onUpdateDraft,
  onChangeDefaultLots,
  onPlaceMarketOrder,
  onPlacePendingOrder,
  onClose,
}) => {
  const isMtMode = tradingMode === 'metatrader';
  const accountCurrency: BacktestCurrency = normalizeBacktestCurrency(account.currency);
  const [snap, setSnap] = useState<SheetSnap>('half');

  const currentMarketPrice = getBacktestLivePrice(symbolInfo.id, symbolInfo.id, livePrice);
  const hasSpread = Boolean(brokerSpread && brokerSpread.bid > 0 && brokerSpread.ask >= brokerSpread.bid);
  const sellMarketPrice = hasSpread
    ? currentMarketPrice > 0
      ? currentMarketPrice
      : brokerSpread!.bid
    : currentMarketPrice;
  const buyMarketPrice = hasSpread
    ? sellMarketPrice + Math.max(0, brokerSpread!.spreadPrice)
    : currentMarketPrice;
  const sideMarketPrice = draft.side === 'BUY' ? buyMarketPrice : sellMarketPrice;

  const [lotsInput, setLotsInput] = useState<string>(() => draft.lots.toFixed(2));
  const [triggerInput, setTriggerInput] = useState<string>(() =>
    draft.entryPrice.toFixed(symbolInfo.decimals)
  );
  const [tpInput, setTpInput] = useState<string>(() =>
    draft.takeProfit !== null ? draft.takeProfit.toFixed(symbolInfo.decimals) : ''
  );
  const [slInput, setSlInput] = useState<string>(() =>
    draft.stopLoss !== null ? draft.stopLoss.toFixed(symbolInfo.decimals) : ''
  );

  const lastEmittedRef = useRef<{
    entryPrice: number;
    takeProfit: number | null;
    stopLoss: number | null;
    lots: number;
  }>({
    entryPrice: draft.entryPrice,
    takeProfit: draft.takeProfit,
    stopLoss: draft.stopLoss,
    lots: draft.lots,
  });

  // Sync external chart drag updates into text inputs
  useEffect(() => {
    if (draft.entryPrice !== lastEmittedRef.current.entryPrice) {
      lastEmittedRef.current.entryPrice = draft.entryPrice;
      setTriggerInput(draft.entryPrice.toFixed(symbolInfo.decimals));
    }
  }, [draft.entryPrice, symbolInfo.decimals]);

  useEffect(() => {
    if (draft.takeProfit !== lastEmittedRef.current.takeProfit) {
      lastEmittedRef.current.takeProfit = draft.takeProfit;
      setTpInput(
        draft.takeProfit !== null ? draft.takeProfit.toFixed(symbolInfo.decimals) : ''
      );
    }
  }, [draft.takeProfit, symbolInfo.decimals]);

  useEffect(() => {
    if (draft.stopLoss !== lastEmittedRef.current.stopLoss) {
      lastEmittedRef.current.stopLoss = draft.stopLoss;
      setSlInput(
        draft.stopLoss !== null ? draft.stopLoss.toFixed(symbolInfo.decimals) : ''
      );
    }
  }, [draft.stopLoss, symbolInfo.decimals]);

  useEffect(() => {
    if (draft.lots !== lastEmittedRef.current.lots) {
      lastEmittedRef.current.lots = draft.lots;
      setLotsInput(draft.lots.toFixed(2));
    }
  }, [draft.lots]);

  // Account metrics (identical authoritative MT source as BacktestModal & Jurnal)
  const calculatedFloatingPnl = useMemo(
    () => calculateTotalFloatingPnl(account, symbolInfo.id, livePrice),
    [account, symbolInfo.id, livePrice]
  );
  const floatingPnl =
    isMtMode && journalSummary && typeof journalSummary.profit === 'number'
      ? roundCurrencyAmount(journalSummary.profit, accountCurrency)
      : calculatedFloatingPnl;
  const equity =
    isMtMode && journalSummary && typeof journalSummary.equity === 'number'
      ? Math.max(0, roundCurrencyAmount(journalSummary.equity, accountCurrency))
      : Math.max(0, roundCurrencyAmount(account.balance + floatingPnl, accountCurrency));
  const calculatedUsedMargin = useMemo(() => calculateUsedMargin(account), [account]);
  const usedMargin =
    isMtMode && journalSummary && typeof journalSummary.margin === 'number'
      ? Math.max(0, roundCurrencyAmount(journalSummary.margin, accountCurrency))
      : calculatedUsedMargin;
  const freeMargin =
    isMtMode && journalSummary && typeof journalSummary.freeMargin === 'number'
      ? Math.max(0, roundCurrencyAmount(journalSummary.freeMargin, accountCurrency))
      : Math.max(0, roundCurrencyAmount(equity - usedMargin, accountCurrency));

  // Swipe-up / Swipe-down gesture to resize between compact <-> half <-> expanded
  const bodyScrollRef = useRef<HTMLDivElement>(null);
  const swipeStateRef = useRef<{
    startY: number;
    startX: number;
    didSwipe: boolean;
    fromScrollBody: boolean;
  } | null>(null);
  const suppressHandleClickRef = useRef(false);

  useEffect(() => {
    const handleMove = (e: PointerEvent) => {
      const st = swipeStateRef.current;
      if (!st || st.didSwipe) return;
      const dy = e.clientY - st.startY;
      const dx = e.clientX - st.startX;
      if (Math.abs(dy) >= 22 && Math.abs(dy) > Math.abs(dx)) {
        if (st.fromScrollBody && bodyScrollRef.current) {
          const el = bodyScrollRef.current;
          const atTop = el.scrollTop <= 1;
          const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
          if (dy > 0 && !atTop) {
            // User is scrolling up inside body content — don't collapse sheet
            swipeStateRef.current = null;
            return;
          }
          if (dy < 0 && !atBottom) {
            // User is scrolling down inside body content — don't expand sheet
            swipeStateRef.current = null;
            return;
          }
        }
        st.didSwipe = true;
        suppressHandleClickRef.current = true;
        if (dy < 0) {
          // Swipe UP -> expand
          setSnap((prev) => (prev === 'compact' ? 'half' : 'expanded'));
        } else {
          // Swipe DOWN -> collapse
          setSnap((prev) => (prev === 'expanded' ? 'half' : 'compact'));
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
    (
      e: React.PointerEvent<HTMLElement>,
      options: { ignoreInteractive?: boolean; fromScrollBody?: boolean } = {}
    ) => {
      const { ignoreInteractive = true, fromScrollBody = false } = options;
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
        fromScrollBody,
      };
    },
    []
  );

  const handleToggleSnap = useCallback(() => {
    if (suppressHandleClickRef.current) {
      suppressHandleClickRef.current = false;
      return;
    }
    setSnap((prev) => {
      if (prev === 'compact') return 'half';
      if (prev === 'half') return 'expanded';
      return 'half';
    });
  }, []);

  const commitLots = useCallback(
    (nextLots: number) => {
      const safe = Math.max(0.01, Math.min(100, Number(nextLots.toFixed(2))));
      lastEmittedRef.current.lots = safe;
      setLotsInput(safe.toFixed(2));
      onUpdateDraft({ lots: safe });
      onChangeDefaultLots(safe);
    },
    [onUpdateDraft, onChangeDefaultLots]
  );

  const commitTrigger = useCallback(
    (rawStr: string) => {
      setTriggerInput(rawStr);
      const parsed = parseFloat(rawStr.replace(',', '.'));
      if (Number.isFinite(parsed) && parsed > 0) {
        const rounded = Number(parsed.toFixed(symbolInfo.decimals));
        lastEmittedRef.current.entryPrice = rounded;
        onUpdateDraft({ entryPrice: rounded });
      }
    },
    [symbolInfo.decimals, onUpdateDraft]
  );

  const commitTp = useCallback(
    (rawStr: string) => {
      setTpInput(rawStr);
      if (rawStr.trim() === '') {
        lastEmittedRef.current.takeProfit = null;
        onUpdateDraft({ takeProfit: null });
        return;
      }
      const parsed = parseFloat(rawStr.replace(',', '.'));
      if (Number.isFinite(parsed) && parsed > 0) {
        const rounded = Number(parsed.toFixed(symbolInfo.decimals));
        lastEmittedRef.current.takeProfit = rounded;
        onUpdateDraft({ takeProfit: rounded });
      }
    },
    [symbolInfo.decimals, onUpdateDraft]
  );

  const commitSl = useCallback(
    (rawStr: string) => {
      setSlInput(rawStr);
      if (rawStr.trim() === '') {
        lastEmittedRef.current.stopLoss = null;
        onUpdateDraft({ stopLoss: null });
        return;
      }
      const parsed = parseFloat(rawStr.replace(',', '.'));
      if (Number.isFinite(parsed) && parsed > 0) {
        const rounded = Number(parsed.toFixed(symbolInfo.decimals));
        lastEmittedRef.current.stopLoss = rounded;
        onUpdateDraft({ stopLoss: rounded });
      }
    },
    [symbolInfo.decimals, onUpdateDraft]
  );

  // Theme tokens (light & Orange / Warm Obsidian Dark)
  const surfaceBg = isDarkTheme ? 'bg-[#131722]' : 'bg-[#ffffff]';
  const cardBg = isDarkTheme ? 'bg-[#1e222d]' : 'bg-[#ffffff]';
  const subtleBg = isDarkTheme ? 'bg-[#2a2e39]' : 'bg-[#f0f0f0]';
  const borderCol = isDarkTheme ? 'border-[#2a2e39]' : 'border-[#e5e5e5]';
  const textPrimary = isDarkTheme ? 'text-[#e5e5e5]' : 'text-[#131722]';
  const textMuted = isDarkTheme ? 'text-[#8a8a8a]' : 'text-[#737373]';

  const parsedLots = parseFloat(lotsInput.replace(',', '.'));
  const previewLots = Math.max(
    0.01,
    Math.min(100, Number((Number.isFinite(parsedLots) ? parsedLots : draft.lots).toFixed(2)))
  );
  const parsedTrigger = parseFloat(triggerInput.replace(',', '.'));
  const previewPx =
    draft.orderMode === 'pending' && Number.isFinite(parsedTrigger) && parsedTrigger > 0
      ? parsedTrigger
      : currentMarketPrice;

  const effectiveCalcLeverage =
    isMtMode &&
    brokerHmr &&
    brokerHmr.isHmrWindowNow &&
    brokerHmr.isAccountAffected
      ? brokerHmr.effectiveLeverage
      : account.leverage;
  const estMargin = calculateOrderRequiredMargin(
    symbolInfo.code,
    previewLots,
    previewPx,
    effectiveCalcLeverage,
    accountCurrency
  );
  const hmrPreviewMargin =
    isMtMode && brokerHmr && brokerHmr.isAccountAffected && !brokerHmr.isHmrWindowNow
      ? calculateOrderRequiredMargin(
          symbolInfo.code,
          previewLots,
          previewPx,
          brokerHmr.hmrCapLeverage,
          accountCurrency
        )
      : null;
  const insufficient = account.balance <= 0 || equity <= 0 || freeMargin < estMargin;

  const heightClass =
    snap === 'compact'
      ? 'h-auto'
      : snap === 'half'
      ? 'h-[48dvh] min-h-[300px] max-h-[440px]'
      : 'h-[76dvh] max-h-[680px]';

  const sanitizeTargetsForSide = (side: 'BUY' | 'SELL', entryPx: number) => {
    const rawTp = parseFloat(tpInput.replace(',', '.'));
    const rawSl = parseFloat(slInput.replace(',', '.'));
    let tp: number | null = Number.isFinite(rawTp) && rawTp > 0 ? rawTp : null;
    let sl: number | null = Number.isFinite(rawSl) && rawSl > 0 ? rawSl : null;
    if (side === 'BUY') {
      if (tp !== null && tp <= entryPx) tp = null;
      if (sl !== null && sl >= entryPx) sl = null;
    } else {
      if (tp !== null && tp >= entryPx) tp = null;
      if (sl !== null && sl <= entryPx) sl = null;
    }
    return { tp, sl };
  };

  return (
    <div
      id="backtest_quick_order_sheet"
      className={`relative w-full max-w-2xl lg:max-w-3xl mx-auto rounded-t-[16px] border-t border-x fintech-sheet flex flex-col select-none transition-[height,max-height] duration-200 ease-out overflow-hidden ${heightClass} ${textPrimary}`}
    >
      {/* Subtle Institutional Micro-Grid */}

      {/* Top Header Zone: Swipe Handle + Split-Capsule Header (non-overlapping flex header) */}
      <div
        className={`shrink-0 relative z-20 pb-2.5 border-b select-none ${
          isDarkTheme ? 'border-[#2a2e39]/70 bg-[#131722]' : 'border-[#e5e5e5]/70 bg-[#ffffff]'
        }`}
      >
        {/* Top Swipe Handle */}
        <div
          onPointerDown={(e) => startSwipeGesture(e, { ignoreInteractive: false })}
          onClick={handleToggleSnap}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleToggleSnap();
            }
          }}
          aria-label={
            snap === 'expanded'
              ? 'Geser ke bawah untuk ringkas panel order'
              : 'Geser ke atas untuk edit volume lot, SL, dan TP'
          }
          className="pointer-events-auto w-full flex flex-col items-center justify-center pt-2 pb-1 cursor-grab active:cursor-grabbing touch-none group"
        >
          <span
            className={`w-10 h-1 rounded-full transition-colors ${
              isDarkTheme
                ? 'bg-[#363a45] group-hover:bg-[#ea580c]'
                : 'bg-[#e5e5e5] group-hover:bg-[#ea580c]'
            }`}
          />
          <span
            className={`mt-1 flex items-center gap-1 text-[9.5px] font-mono-num font-bold uppercase tracking-wider ${textMuted}`}
          >
            {snap === 'expanded' ? (
              <>
                <ChevronDown className="w-3 h-3 text-[#ea580c]" />
                <span>Geser ke bawah untuk setengah layar</span>
              </>
            ) : snap === 'compact' ? (
              <>
                <ChevronUp className="w-3 h-3 text-[#ea580c]" />
                <span>Geser ke atas untuk edit Lot, SL &amp; TP</span>
              </>
            ) : (
              <>
                <ChevronUp className="w-3 h-3 text-[#ea580c]" />
                <span>Geser atas/bawah · Tarik garis entry di chart</span>
              </>
            )}
          </span>
        </div>

        {/* Split-Capsule Header */}
        <header
          onPointerDown={(e) => startSwipeGesture(e, { ignoreInteractive: true })}
          className="px-3 sm:px-4 pt-0.5 flex items-center justify-between gap-2 touch-none"
        >
          <div className="pointer-events-auto relative h-[48px] pl-3.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                {isMtMode
                  ? isInvestor
                    ? 'AKUN METATRADER · READ-ONLY'
                    : 'AKUN METATRADER'
                  : 'SIMULASI ORDER'}
              </span>
              <h2 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase truncate leading-tight">
                ENTRY TRADING
              </h2>
            </div>
          </div>

          <div className="pointer-events-auto relative h-[48px] p-[4px] pl-3.5 rounded-full fintech-capsule flex items-center gap-1.5 shrink-0">
            <div className="text-[11px] font-bold font-mono-num tabular-nums whitespace-nowrap">
              {formatCurrencyCompact(account.balance, accountCurrency)}
            </div>
            <button
              type="button"
              onClick={onClose}
              title="Tutup"
              aria-label="Tutup"
              className={`w-[38px] h-[38px] rounded-full border flex items-center justify-center cursor-pointer transition-colors hover:bg-[#ea580c] hover:text-[#ffffff] hover:border-[#ea580c] shrink-0 ${subtleBg} ${borderCol} ${textMuted}`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>
      </div>

      {/* Scrollable Editor Body (hidden only in compact mode so chart has maximum room) */}
      {snap !== 'compact' && (
        <div
          ref={bodyScrollRef}
          onPointerDown={(e) =>
            startSwipeGesture(e, { ignoreInteractive: true, fromScrollBody: true })
          }
          className="relative z-10 flex-1 min-h-0 overflow-y-auto no-scrollbar overscroll-contain px-3.5 sm:px-4 py-3 space-y-3.5"
        >
          {/* Symbol Card */}
          <div className={`w-full rounded-xl border p-3 flex items-center justify-between ${cardBg} ${borderCol}`}>
            <div className="flex items-center gap-2.5">
              <PairIcon symbol={symbolInfo} size="md" variant="dual" />
              <div className="text-left">
                <div className="text-sm font-black">{formatSymbolCodeDisplay(symbolInfo.code)}</div>
                <div className={`text-[11px] ${textMuted}`}>
                  {symbolInfo.nameId || symbolInfo.name}
                </div>
              </div>
            </div>
            <div className="text-right font-mono-num tabular-nums">
              {hasSpread && brokerSpread ? (
                <>
                  <div className="text-xs sm:text-sm font-black">
                    <span className="text-[#f23645]">{formatPrice(sellMarketPrice, symbolInfo.decimals)}</span>
                    <span className={`mx-1 ${textMuted}`}>/</span>
                    <span className="text-[#089981]">{formatPrice(buyMarketPrice, symbolInfo.decimals)}</span>
                  </div>
                  <div className="text-[10px] font-bold text-[#ea580c]">
                    Spread {brokerSpread.spreadFormatted}
                  </div>
                </>
              ) : (
                <div className="text-sm font-black">
                  {formatPrice(currentMarketPrice, symbolInfo.decimals)}
                </div>
              )}
            </div>
          </div>

          {/* Order Mode Tabs */}
          <div className={`grid grid-cols-2 p-1 rounded-full border ${subtleBg} ${borderCol}`}>
            <button
              type="button"
              onClick={() => {
                lastEmittedRef.current.entryPrice = sideMarketPrice;
                setTriggerInput(sideMarketPrice.toFixed(symbolInfo.decimals));
                onUpdateDraft({
                  orderMode: 'market',
                  entryPrice: sideMarketPrice,
                });
              }}
              className={`py-2 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                draft.orderMode === 'market' ? BTN_ACTIVE_FINTECH : textMuted
              }`}
            >
              Eksekusi Pasar
            </button>
            <button
              type="button"
              onClick={() => {
                const nextPendingType: Exclude<BacktestOrderType, 'BUY' | 'SELL'> =
                  draft.side === 'BUY'
                    ? draft.pendingType.startsWith('BUY_')
                      ? draft.pendingType
                      : 'BUY_LIMIT'
                    : draft.pendingType.startsWith('SELL_')
                    ? draft.pendingType
                    : 'SELL_LIMIT';
                onUpdateDraft({
                  orderMode: 'pending',
                  pendingType: nextPendingType,
                  entryPrice: draft.entryPrice > 0 ? draft.entryPrice : currentMarketPrice,
                });
              }}
              className={`py-2 rounded-full text-xs font-bold cursor-pointer transition-colors ${
                draft.orderMode === 'pending' ? BTN_ACTIVE_FINTECH : textMuted
              }`}
            >
              Pending Order
            </button>
          </div>

          {/* Pending Order Type Selector & Trigger Price */}
          {draft.orderMode === 'pending' && (
            <div className="space-y-2">
              <label className={`text-xs font-bold ${textMuted}`}>Tipe Pending Order</label>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'BUY_LIMIT', label: 'Buy Limit', isBuy: true },
                    { id: 'SELL_LIMIT', label: 'Sell Limit', isBuy: false },
                    { id: 'BUY_STOP', label: 'Buy Stop', isBuy: true },
                    { id: 'SELL_STOP', label: 'Sell Stop', isBuy: false },
                  ] as const
                ).map((pt) => (
                  <button
                    key={pt.id}
                    type="button"
                    onClick={() =>
                      onUpdateDraft({
                        pendingType: pt.id,
                        side: pt.isBuy ? 'BUY' : 'SELL',
                      })
                    }
                    className={`py-2 px-3 rounded-xl border text-xs font-bold cursor-pointer transition-colors ${
                      draft.pendingType === pt.id
                        ? pt.isBuy
                          ? 'bg-[#089981] text-[#ffffff] border-[#089981]'
                          : 'bg-[#f23645] text-[#ffffff] border-[#f23645]'
                        : `${cardBg} ${borderCol} ${textPrimary}`
                    }`}
                  >
                    {pt.label}
                  </button>
                ))}
              </div>

              <div className="space-y-1 pt-1">
                <label className={`text-xs font-bold ${textMuted}`}>Harga Trigger</label>
                <div className={`flex items-center rounded-xl border overflow-hidden ${cardBg} ${borderCol}`}>
                  <button
                    type="button"
                    onClick={() => {
                      const cur = parseFloat(triggerInput) || currentMarketPrice;
                      const spec = getSymbolSpec(symbolInfo.code, cur);
                      const next = Math.max(spec.pipSize, cur - spec.pipSize * 10);
                      commitTrigger(next.toFixed(symbolInfo.decimals));
                    }}
                    className="w-10 h-10 flex items-center justify-center cursor-pointer hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] transition-colors"
                  >
                    <Minus className="w-4 h-4" />
                  </button>
                  <input
                    type="number"
                    step="any"
                    value={triggerInput}
                    onChange={(e) => commitTrigger(e.target.value)}
                    onBlur={() => {
                      const p = parseFloat(triggerInput);
                      if (Number.isFinite(p) && p > 0) {
                        setTriggerInput(p.toFixed(symbolInfo.decimals));
                      } else {
                        setTriggerInput(draft.entryPrice.toFixed(symbolInfo.decimals));
                      }
                    }}
                    className="flex-1 bg-transparent text-center font-mono-num text-sm font-bold focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const cur = parseFloat(triggerInput) || currentMarketPrice;
                      const spec = getSymbolSpec(symbolInfo.code, cur);
                      const next = cur + spec.pipSize * 10;
                      commitTrigger(next.toFixed(symbolInfo.decimals));
                    }}
                    className="w-10 h-10 flex items-center justify-center cursor-pointer hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Volume (Lot) */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className={`text-xs font-bold ${textMuted}`}>Volume (Lot)</label>
              <span className={`text-[11px] font-mono-num ${textMuted}`}>0.01 – 100.00 lot</span>
            </div>
            <div className={`flex items-center rounded-xl border overflow-hidden ${cardBg} ${borderCol}`}>
              <button
                type="button"
                onClick={() => {
                  const step = draft.lots <= 0.1 ? 0.01 : 0.05;
                  commitLots(Math.max(0.01, draft.lots - step));
                }}
                className="w-11 h-10 flex items-center justify-center cursor-pointer hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] transition-colors"
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                type="text"
                inputMode="decimal"
                value={lotsInput}
                onChange={(e) => {
                  const raw = e.target.value.replace(',', '.');
                  if (raw === '' || /^\d*\.?\d{0,2}$/.test(raw)) {
                    setLotsInput(e.target.value);
                    const v = parseFloat(raw);
                    if (Number.isFinite(v) && v >= 0.01) {
                      const safe = Math.min(100, Number(v.toFixed(2)));
                      lastEmittedRef.current.lots = safe;
                      onUpdateDraft({ lots: safe });
                      onChangeDefaultLots(safe);
                    }
                  }
                }}
                onBlur={() => {
                  const parsed = parseFloat(lotsInput.replace(',', '.'));
                  const safe = Number.isFinite(parsed) ? parsed : draft.lots || 0.1;
                  commitLots(safe);
                }}
                className="flex-1 bg-transparent text-center font-mono-num text-sm font-black focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  const step = draft.lots < 0.1 ? 0.01 : 0.05;
                  commitLots(Math.min(100, draft.lots + step));
                }}
                className="w-11 h-10 flex items-center justify-center cursor-pointer hover:bg-[#f0f0f0] dark:hover:bg-[#2a2e39] transition-colors"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <div className="flex gap-1.5">
              {[0.01, 0.05, 0.1, 0.25, 0.5, 1.0].map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => commitLots(l)}
                  className={`flex-1 py-1 rounded-full border text-[11px] font-mono-num font-bold cursor-pointer transition-colors ${
                    Math.abs(draft.lots - l) < 0.001
                      ? BTN_ACTIVE_FINTECH
                      : `${cardBg} ${borderCol} ${textMuted} hover:border-[#ea580c]/50`
                  }`}
                >
                  {l.toFixed(2)}
                </button>
              ))}
            </div>
          </div>

          {/* Optional TP & SL */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className={`text-xs font-bold ${textMuted}`}>Batas Untung (TP)</label>
                {tpInput && (
                  <button
                    type="button"
                    onClick={() => commitTp('')}
                    className="text-[11px] text-[#ea580c] font-bold cursor-pointer hover:underline"
                  >
                    Hapus
                  </button>
                )}
              </div>
              <input
                type="number"
                step="any"
                placeholder="Opsional"
                value={tpInput}
                onChange={(e) => commitTp(e.target.value)}
                className={`w-full px-3 py-2 rounded-xl border font-mono-num text-xs font-bold focus:outline-none focus:border-[#089981] ${cardBg} ${borderCol}`}
              />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className={`text-xs font-bold ${textMuted}`}>Batas Rugi (SL)</label>
                {slInput && (
                  <button
                    type="button"
                    onClick={() => commitSl('')}
                    className="text-[11px] text-[#ea580c] font-bold cursor-pointer hover:underline"
                  >
                    Hapus
                  </button>
                )}
              </div>
              <input
                type="number"
                step="any"
                placeholder="Opsional"
                value={slInput}
                onChange={(e) => commitSl(e.target.value)}
                className={`w-full px-3 py-2 rounded-xl border font-mono-num text-xs font-bold focus:outline-none focus:border-[#f23645] ${cardBg} ${borderCol}`}
              />
            </div>
          </div>
        </div>
      )}

      {/* Compact inline summary strip when collapsed */}
      {snap === 'compact' && (
        <div
          onPointerDown={(e) => startSwipeGesture(e, { ignoreInteractive: true })}
          className="relative z-10 px-3.5 sm:px-4 py-2.5 touch-none"
        >
          <div className={`rounded-2xl border px-3 py-2.5 flex items-center justify-between gap-2 text-[11px] font-mono-num tabular-nums ${cardBg} ${borderCol}`}>
            <div className="flex items-center gap-2 min-w-0">
              <PairIcon symbol={symbolInfo} size="sm" variant="dual" />
              <span className="font-black">{formatSymbolCodeDisplay(symbolInfo.code)}</span>
              <span className={textMuted}>·</span>
              <span className="font-bold">{previewLots.toFixed(2)} lot</span>
              {draft.orderMode === 'pending' && (
                <span className="text-[#ea580c] font-bold truncate">
                  @ {formatPrice(previewPx, symbolInfo.decimals)}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setSnap('half')}
              className="text-[10.5px] font-bold text-[#ea580c] hover:underline shrink-0 cursor-pointer"
            >
              Edit Lot / SL / TP
            </button>
          </div>
        </div>
      )}

      {/* Non-overlapping Bottom Submit Action Footer */}
      <footer
        onPointerDown={(e) => startSwipeGesture(e, { ignoreInteractive: true })}
        className={`shrink-0 relative z-20 px-3 sm:px-4 pt-2.5 border-t select-none touch-none ${
          isDarkTheme ? 'border-[#2a2e39]/80 bg-[#131722]' : 'border-[#e5e5e5]/80 bg-[#ffffff]'
        }`}
        style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
      >
        <div className="space-y-1.5">
          {/* Floating Margin Capsule Strip */}
          <div className="pointer-events-auto px-3.5 py-1.5 rounded-full fintech-capsule flex items-center justify-between gap-2 text-[10.5px] font-mono-num tabular-nums">
            <span className={textMuted}>
              {isMtMode && brokerHmr?.isHmrWindowNow && brokerHmr.isAccountAffected
                ? `Margin HMR (1:${effectiveCalcLeverage}): `
                : 'Margin: '}
              <strong className={insufficient ? 'text-[#f23645]' : textPrimary}>
                {formatCurrencyWithCode(estMargin, accountCurrency)}
              </strong>
            </span>
            <span className={insufficient ? 'text-[#f23645] font-bold' : textMuted}>
              {account.balance <= 0 || equity <= 0
                ? 'Saldo habis (0)'
                : `Bebas: ${formatCurrencyWithCode(freeMargin, accountCurrency)}`}
            </span>
          </div>

          {isMtMode &&
            brokerHmr &&
            brokerHmr.isAccountAffected &&
            (brokerHmr.severity === 'active' || brokerHmr.severity === 'imminent') && (
              <button
                type="button"
                onClick={() => onOpenHmrModal?.()}
                className={`pointer-events-auto w-full px-3 py-1 rounded-full border text-[10px] font-mono-num font-bold flex items-center justify-between gap-2 cursor-pointer transition-opacity hover:opacity-90 ${
                  brokerHmr.severity === 'active'
                    ? 'fintech-badge-red'
                    : 'fintech-badge-amber'
                }`}
              >
                <span className="truncate">
                  {brokerHmr.severity === 'active'
                    ? `HMR ${brokerHmr.profile.displayName} Aktif (${brokerHmr.marginMultiplier}×)`
                    : `HMR ${brokerHmr.profile.displayName} dalam ${brokerHmr.countdownLabel}`}
                </span>
                <span className="shrink-0 tabular-nums">
                  {hmrPreviewMargin !== null
                    ? `Est. HMR: ${formatCurrencyWithCode(hmrPreviewMargin, accountCurrency)}`
                    : `Maks 1:${brokerHmr.effectiveLeverage}`}
                </span>
              </button>
            )}

          {draft.orderMode === 'market' ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={async () => {
                  const { tp, sl } = sanitizeTargetsForSide('SELL', sellMarketPrice);
                  const ok = await onPlaceMarketOrder(symbolInfo, 'SELL', previewLots, sl, tp);
                  if (ok) onClose();
                }}
                className="pointer-events-auto h-[46px] sm:h-[48px] px-3 rounded-full bg-[#f23645] hover:bg-[#d92d3b] active:scale-[0.98] text-[#ffffff] font-mono-num font-black text-xs uppercase tracking-wider tabular-nums flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-all"
              >
                <span>SELL</span>
                <span>{formatPrice(sellMarketPrice, symbolInfo.decimals)}</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  const { tp, sl } = sanitizeTargetsForSide('BUY', buyMarketPrice);
                  const ok = await onPlaceMarketOrder(symbolInfo, 'BUY', previewLots, sl, tp);
                  if (ok) onClose();
                }}
                className="pointer-events-auto h-[46px] sm:h-[48px] px-3 rounded-full bg-[#089981] hover:bg-[#07826e] active:scale-[0.98] text-[#ffffff] font-mono-num font-black text-xs uppercase tracking-wider tabular-nums flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-all"
              >
                <span>BUY</span>
                <span>{formatPrice(buyMarketPrice, symbolInfo.decimals)}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={async () => {
                const trig = Number.isFinite(parsedTrigger) && parsedTrigger > 0 ? parsedTrigger : draft.entryPrice;
                if (!Number.isFinite(trig) || trig <= 0) return;
                const pendingSide: 'BUY' | 'SELL' =
                  draft.pendingType === 'BUY_LIMIT' || draft.pendingType === 'BUY_STOP' ? 'BUY' : 'SELL';
                const { tp, sl } = sanitizeTargetsForSide(pendingSide, trig);
                const ok = await onPlacePendingOrder(
                  symbolInfo,
                  draft.pendingType,
                  previewLots,
                  trig,
                  sl,
                  tp
                );
                if (ok) onClose();
              }}
              className={`pointer-events-auto w-full h-[46px] sm:h-[48px] px-4 rounded-full ${BTN_PRIMARY_FINTECH} active:scale-[0.98] font-mono-num font-black text-xs uppercase tracking-wider tabular-nums flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer transition-all`}
            >
              <span>Pasang {draft.pendingType.replace('_', ' ')}</span>
              <span>{formatPrice(previewPx, symbolInfo.decimals)}</span>
            </button>
          )}
        </div>
      </footer>
    </div>
  );
};
