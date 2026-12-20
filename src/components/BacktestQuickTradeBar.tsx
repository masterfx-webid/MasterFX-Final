import React, { useState } from 'react';
import { Minus, Plus, ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { BacktestCurrency, BrokerSpreadInfo, SymbolInfo, TradingAccountMode } from '../types';
import { formatCurrencyCompact } from '../services/backtestService';
import { formatPrice } from '../utils/formatters';
import { BTN_TAB_ACTIVE_FINTECH } from '../utils/buttonStyles';

interface BacktestQuickTradeBarProps {
  currentSymbol: SymbolInfo;
  livePrice: number | null;
  brokerSpread?: BrokerSpreadInfo | null;
  lots: number;
  currency?: BacktestCurrency;
  tradingMode?: TradingAccountMode;
  disabled?: boolean;
  onChangeLots: (lots: number) => void;
  onQuickBuy: () => void;
  onQuickSell: () => void;
  onOpenBacktestMenu: () => void;
  symbolOpenCount: number;
  symbolFloatingPnl: number;
  isReplayActive: boolean;
  isDarkTheme?: boolean;
  placement?: 'top' | 'bottom';
}

const LOT_PRESETS = [0.01, 0.05, 0.1, 0.25, 0.5, 1.0];

export const BacktestQuickTradeBar: React.FC<BacktestQuickTradeBarProps> = React.memo(({
  currentSymbol,
  livePrice,
  brokerSpread = null,
  lots,
  currency = 'USD' as BacktestCurrency,
  tradingMode = 'backtest',
  disabled = false,
  onChangeLots,
  onQuickBuy,
  onQuickSell,
  onOpenBacktestMenu,
  symbolOpenCount,
  symbolFloatingPnl,
  isReplayActive,
  isDarkTheme = false,
  placement = 'top',
}) => {
  const [showPresets, setShowPresets] = useState(false);
  const [lotsInput, setLotsInput] = useState<string>(() => lots.toFixed(2));
  const isEditingLotsRef = React.useRef(false);
  const lotsInputRef = React.useRef<HTMLInputElement | null>(null);
  const barRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!isEditingLotsRef.current) {
      setLotsInput(lots.toFixed(2));
    }
  }, [lots]);

  const effectivePrice = livePrice ?? currentSymbol.defaultPrice ?? 0;
  const hasBrokerSpread = Boolean(
    brokerSpread && brokerSpread.bid > 0 && brokerSpread.ask >= brokerSpread.bid
  );
  const sellPrice = hasBrokerSpread
    ? livePrice && livePrice > 0
      ? livePrice
      : brokerSpread!.bid
    : effectivePrice;
  const buyPrice = hasBrokerSpread
    ? sellPrice + Math.max(0, brokerSpread!.spreadPrice)
    : effectivePrice;
  const formattedSellPrice = sellPrice > 0 ? formatPrice(sellPrice, currentSymbol.decimals) : '—';
  const formattedBuyPrice = buyPrice > 0 ? formatPrice(buyPrice, currentSymbol.decimals) : '—';
  const spreadSummary = hasBrokerSpread && brokerSpread?.spreadFormatted
    ? ` · Spread ${brokerSpread.spreadFormatted}`
    : '';

  const commitLotsValue = (rawVal: string | number): number => {
    const parsed =
      typeof rawVal === 'number'
        ? rawVal
        : parseFloat(String(rawVal).replace(',', '.'));
    const base = Number.isFinite(parsed) && parsed > 0 ? parsed : lots || 0.01;
    const safe = Math.max(0.01, Math.min(100, Number(base.toFixed(2))));
    setLotsInput(safe.toFixed(2));
    onChangeLots(safe);
    return safe;
  };

  const stepLot = (delta: number) => {
    const parsed = parseFloat(lotsInput.replace(',', '.'));
    const current = Number.isFinite(parsed) && parsed >= 0.01
      ? Math.min(100, Number(parsed.toFixed(2)))
      : lots;
    const step = current <= 0.1 && delta < 0 ? 0.01 : current < 0.1 ? 0.01 : 0.05;
    const next = Math.max(0.01, Math.min(100, Number((current + (delta > 0 ? step : -step)).toFixed(2))));
    isEditingLotsRef.current = false;
    setLotsInput(next.toFixed(2));
    onChangeLots(next);
  };

  React.useEffect(() => {
    if (!showPresets) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowPresets(false);
        lotsInputRef.current?.blur();
      }
    };
    const onPointerDownOutside = (e: PointerEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setShowPresets(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDownOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDownOutside);
    };
  }, [showPresets]);

  const isTopPlacement = placement === 'top';

  const barCapsule = (
    <div
      ref={barRef}
      id="backtest_quick_trade_bar"
      onPointerDown={(e) => e.stopPropagation()}
      className={`pointer-events-auto relative flex items-center gap-1 sm:gap-1.5 transition-colors ${
        isTopPlacement
          ? 'h-[36px] sm:h-[32px] rounded-xl fintech-capsule px-1.5 max-w-full'
          : 'w-full max-w-4xl mx-auto h-[42px] sm:h-[38px] rounded-[18px] fintech-capsule justify-between px-2.5 sm:px-3.5'
      } ${isDarkTheme ? 'text-[#f5f2eb]' : 'text-[#121110]'}`}
    >
      {/* MT5 One-Click Execution Cluster: SELL (Bid) · LOT · BUY (Ask) */}
      <div
        className={`relative flex items-center gap-1 min-w-0 ${
          isTopPlacement ? 'flex-1 sm:flex-initial' : 'flex-1 max-w-[420px]'
        }`}
      >
        {/* SELL Button (Bid) */}
        <button
          id="btn_quick_backtest_sell"
          type="button"
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            if (isEditingLotsRef.current) {
              isEditingLotsRef.current = false;
              commitLotsValue(lotsInput);
              lotsInputRef.current?.blur();
            }
            setShowPresets(false);
            onQuickSell();
          }}
          title={`${tradingMode === 'metatrader' ? 'Order MT Jual (SELL · Bid)' : 'Simulasi Jual (SELL · Bid)'} ${lots.toFixed(2)} lot @ ${formattedSellPrice}${spreadSummary}`}
          className={`${
            isTopPlacement ? 'h-[28px] sm:h-[24px] px-1.5 sm:px-2.5 rounded-lg' : 'h-[32px] sm:h-[27px] px-2 rounded-lg'
          } flex-1 basis-0 sm:flex-initial bg-[#dc2626] hover:bg-[#b91c1c] active:scale-[0.98] disabled:opacity-60 text-[#faf7ef] flex flex-col sm:flex-row items-center justify-center gap-[1px] sm:gap-1 leading-none cursor-pointer transition-all min-w-0 whitespace-nowrap`}
        >
          <span className="inline-flex items-center gap-0.5 text-[8.5px] sm:text-[10px] font-mono-num font-black uppercase tracking-tight leading-none">
            <ArrowDownRight className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0" />
            <span>SELL</span>
          </span>
          <span
            className={`text-[9px] sm:text-[9.5px] font-mono-num font-bold tabular-nums opacity-95 truncate leading-none ${
              isTopPlacement || isReplayActive ? 'inline' : 'hidden min-[340px]:inline'
            }`}
          >
            {formattedSellPrice}
          </span>
        </button>

        {/* Centered Compact Lot Stepper with Direct Decimal Input */}
        <div
          className={`${
            isTopPlacement ? 'h-[28px] sm:h-[24px] rounded-lg' : 'h-[32px] sm:h-[27px] rounded-lg'
          } flex items-center border overflow-hidden shrink-0 focus-within:border-[#ea580c] transition-colors ${
            isDarkTheme
              ? 'bg-[#201d1a] border-[#302b26] text-[#f5f2eb]'
              : 'bg-[#f4efe4] border-[#ded6c5] text-[#121110]'
          }`}
        >
          <button
            id="btn_quick_lot_minus"
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              stepLot(-1);
            }}
            title="Kurangi Lot"
            aria-label="Kurangi Lot"
            className={`h-full w-[20px] sm:w-[22px] flex items-center justify-center cursor-pointer transition-colors ${
              isDarkTheme ? 'hover:bg-[#302b26]' : 'hover:bg-[#ede7db]'
            }`}
          >
            <Minus className="w-2.5 h-2.5" />
          </button>

          <input
            ref={lotsInputRef}
            id="input_quick_lot_value"
            type="text"
            inputMode="decimal"
            value={lotsInput}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setShowPresets(true);
            }}
            onFocus={(e) => {
              isEditingLotsRef.current = true;
              setShowPresets(true);
              const target = e.currentTarget;
              window.requestAnimationFrame(() => {
                if (document.activeElement === target) {
                  target.select();
                }
              });
            }}
            onChange={(e) => {
              const raw = e.target.value.replace(',', '.');
              if (raw === '' || /^\d*\.?\d{0,2}$/.test(raw)) {
                setLotsInput(e.target.value);
                const parsed = parseFloat(raw);
                if (Number.isFinite(parsed) && parsed >= 0.01) {
                  onChangeLots(Math.min(100, Number(parsed.toFixed(2))));
                }
              }
            }}
            onBlur={() => {
              isEditingLotsRef.current = false;
              commitLotsValue(lotsInput);
              setShowPresets(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                isEditingLotsRef.current = false;
                commitLotsValue(lotsInput);
                setShowPresets(false);
                e.currentTarget.blur();
              } else if (e.key === 'Escape') {
                isEditingLotsRef.current = false;
                setLotsInput(lots.toFixed(2));
                setShowPresets(false);
                e.currentTarget.blur();
              }
            }}
            title="Isi atau pilih ukuran Lot (0.01 - 100.00)"
            aria-label="Isi ukuran Lot"
            className="h-full w-[40px] sm:w-[44px] px-0.5 bg-transparent border-none text-[10px] sm:text-[10.5px] font-mono-num font-extrabold tabular-nums text-center focus:outline-none select-text"
          />

          <button
            id="btn_quick_lot_plus"
            type="button"
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              stepLot(1);
            }}
            title="Tambah Lot"
            aria-label="Tambah Lot"
            className={`h-full w-[20px] sm:w-[22px] flex items-center justify-center cursor-pointer transition-colors ${
              isDarkTheme ? 'hover:bg-[#302b26]' : 'hover:bg-[#ede7db]'
            }`}
          >
            <Plus className="w-2.5 h-2.5" />
          </button>
        </div>

        {/* BUY Button (Ask) */}
        <button
          id="btn_quick_backtest_buy"
          type="button"
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            if (isEditingLotsRef.current) {
              isEditingLotsRef.current = false;
              commitLotsValue(lotsInput);
              lotsInputRef.current?.blur();
            }
            setShowPresets(false);
            onQuickBuy();
          }}
          title={`${tradingMode === 'metatrader' ? 'Order MT Beli (BUY · Ask)' : 'Simulasi Beli (BUY · Ask)'} ${lots.toFixed(2)} lot @ ${formattedBuyPrice}${spreadSummary}`}
          className={`${
            isTopPlacement ? 'h-[28px] sm:h-[24px] px-1.5 sm:px-2.5 rounded-lg' : 'h-[32px] sm:h-[27px] px-2 rounded-lg'
          } flex-1 basis-0 sm:flex-initial bg-[#059669] hover:bg-[#047857] active:scale-[0.98] disabled:opacity-60 text-[#faf7ef] flex flex-col sm:flex-row items-center justify-center gap-[1px] sm:gap-1 leading-none cursor-pointer transition-all min-w-0 whitespace-nowrap`}
        >
          <span className="inline-flex items-center gap-0.5 text-[8.5px] sm:text-[10px] font-mono-num font-black uppercase tracking-tight leading-none">
            <ArrowUpRight className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0" />
            <span>BUY</span>
          </span>
          <span
            className={`text-[9px] sm:text-[9.5px] font-mono-num font-bold tabular-nums opacity-95 truncate leading-none ${
              isTopPlacement || isReplayActive ? 'inline' : 'hidden min-[340px]:inline'
            }`}
          >
            {formattedBuyPrice}
          </span>
        </button>

        {/* Lot Presets Popover (opens downward when placed at top like MT5) */}
        {showPresets && (
          <div
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            className={`absolute z-50 fintech-popover rounded-xl p-1 flex items-center gap-1 max-w-[calc(100vw-24px)] overflow-x-auto no-scrollbar ${
              isTopPlacement
                ? 'top-full left-1/2 -translate-x-1/2 mt-1.5'
                : 'bottom-full left-0 mb-1.5'
            }`}
          >
            {LOT_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  isEditingLotsRef.current = false;
                  commitLotsValue(preset);
                  setShowPresets(false);
                  lotsInputRef.current?.blur();
                }}
                className={`px-2 py-1 rounded-md border text-[10px] font-mono-num font-bold tabular-nums cursor-pointer whitespace-nowrap transition-colors bg-transparent ${
                  Math.abs(lots - preset) < 0.001
                    ? BTN_TAB_ACTIVE_FINTECH
                    : isDarkTheme
                    ? 'border-transparent text-[#f5f2eb] hover:text-[#fb923c]'
                    : 'border-transparent text-[#121110] hover:text-[#ea580c]'
                }`}
              >
                {preset.toFixed(2)}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Compact Open Position Summary Pill */}
      {symbolOpenCount > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenBacktestMenu();
          }}
          title="Lihat posisi terbuka simbol ini"
          className={`${
            isTopPlacement ? 'hidden min-[520px]:flex h-[24px] px-2' : 'hidden sm:flex h-[26px] px-2.5'
          } items-center gap-1 border rounded-lg text-[9.5px] font-mono-num font-bold tabular-nums cursor-pointer shrink-0 transition-colors whitespace-nowrap ${
            isDarkTheme
              ? 'bg-[#201d1a] hover:bg-[#302b26] border-[#302b26]'
              : 'bg-[#f4efe4] hover:bg-[#ede7db] border-[#ded6c5]'
          }`}
        >
          <span className={isDarkTheme ? 'text-[#a69e91]' : 'text-[#716d66]'}>
            {symbolOpenCount} Pos
          </span>
          <span
            className={
              symbolFloatingPnl >= 0 ? 'text-[#059669]' : 'text-[#dc2626]'
            }
          >
            {formatCurrencyCompact(symbolFloatingPnl, currency, { signed: true })}
          </span>
        </button>
      )}
    </div>
  );

  if (isTopPlacement) {
    return (
      <div
        className={`relative shrink-0 bg-transparent select-none pointer-events-none max-w-full ${
          showPresets ? 'z-50' : 'z-30'
        }`}
      >
        {barCapsule}
      </div>
    );
  }

  return (
    <div
      className={`w-full px-2.5 sm:px-4 pt-1 pb-0.5 shrink-0 bg-transparent select-none pointer-events-none relative ${
        showPresets ? 'z-50' : 'z-30'
      }`}
    >
      {barCapsule}
    </div>
  );
});

BacktestQuickTradeBar.displayName = 'BacktestQuickTradeBar';
