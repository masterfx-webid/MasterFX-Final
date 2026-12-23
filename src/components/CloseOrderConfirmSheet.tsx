import React from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { X, XCircle } from 'lucide-react';
import {
  BacktestAccountState,
  BacktestPosition,
  SymbolInfo,
} from '../types';
import {
  calculatePositionPnl,
  formatCurrencyWithCode,
  getBacktestLivePrice,
  normalizeBacktestCurrency,
} from '../services/backtestService';
import { formatPrice } from '../utils/formatters';
import { PairIcon } from './PairIcon';

export type CloseOrderConfirmPayload =
  | { kind: 'all' }
  | { kind: 'single_close'; order: BacktestPosition; lots: number }
  | { kind: 'close_by'; order: BacktestPosition; oppositeOrder: BacktestPosition }
  | { kind: 'cancel_pending'; order: BacktestPosition };

interface CloseOrderConfirmSheetProps {
  payload: CloseOrderConfirmPayload | null;
  account: BacktestAccountState;
  currentSymbol: SymbolInfo;
  activeLivePrice: number | null;
  isMtConnected: boolean;
  floatingPnl: number;
  isDarkTheme: boolean;
  onCancel: () => void;
  onConfirm: (payload: CloseOrderConfirmPayload) => Promise<void> | void;
}

function formatSymbolCodeDisplay(code: string): string {
  const raw = (code || '').trim();
  if (!raw) return '';
  if (/^[A-Z]{6}$/.test(raw)) return `${raw.slice(0, 3)}/${raw.slice(3, 6)}`;
  if (/^[A-Z0-9]+USDT$/.test(raw) && raw.length > 4) return `${raw.slice(0, -4)}/USDT`;
  return raw;
}

export const CloseOrderConfirmSheet: React.FC<CloseOrderConfirmSheetProps> = ({
  payload,
  account,
  currentSymbol,
  activeLivePrice,
  isMtConnected,
  floatingPnl,
  isDarkTheme,
  onCancel,
  onConfirm,
}) => {
  if (typeof document === 'undefined') return null;

  const accountCurrency = normalizeBacktestCurrency(account.currency);
  const formatMoneySigned = (val: number) =>
    formatCurrencyWithCode(val, accountCurrency, { signed: true });

  const textPrimary = isDarkTheme ? 'text-[#e5e5e5]' : 'text-[#131722]';
  const textMuted = isDarkTheme ? 'text-[#8a8a8a]' : 'text-[#737373]';
  const subtleBg = isDarkTheme ? 'bg-[#1e222d]' : 'bg-[#f0f0f0]';
  const borderCol = isDarkTheme ? 'border-[#2a2e39]' : 'border-[#e5e5e5]';

  const shouldShow = (() => {
    if (!payload) return false;
    if (payload.kind === 'all') return account.openPositions.length > 0;
    return true;
  })();

  const renderContent = () => {
    if (!payload) return null;

    if (payload.kind === 'all') {
      const totalLots = account.openPositions.reduce((sum, p) => sum + p.lots, 0);
      const isSingle = account.openPositions.length === 1;
      return {
        eyebrow: 'KONFIRMASI PENUTUPAN',
        title: isSingle ? 'TUTUP POSISI' : 'TUTUP SEMUA POSISI',
        confirmLabel: isSingle ? 'Tutup Order' : 'Tutup Semua',
        body: (
          <div className={`rounded-2xl border p-3.5 space-y-2 ${subtleBg} ${borderCol}`}>
            <div className="flex items-center justify-between text-xs">
              <span className={textMuted}>Jumlah Posisi Terbuka</span>
              <span className="font-mono-num font-extrabold">
                {account.openPositions.length} order ({totalLots.toFixed(2)} lot)
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className={textMuted}>Estimasi Total P/L</span>
              <span
                className={`font-mono-num font-black tabular-nums ${
                  floatingPnl > 0
                    ? 'text-[#089981]'
                    : floatingPnl < 0
                    ? 'text-[#f23645]'
                    : textPrimary
                }`}
              >
                {formatMoneySigned(floatingPnl)}
              </span>
            </div>
            <p className={`text-[11px] leading-relaxed pt-1.5 border-t border-dashed ${borderCol} ${textMuted}`}>
              {isSingle
                ? 'Posisi yang sedang berjalan akan langsung ditutup pada harga pasar saat ini.'
                : 'Semua posisi yang sedang berjalan akan langsung ditutup pada harga pasar saat ini.'}
            </p>
          </div>
        ),
      };
    }

    if (payload.kind === 'cancel_pending') {
      const liveOrd =
        account.pendingOrders.find((o) => o.id === payload.order.id) || payload.order;
      const livePx = getBacktestLivePrice(liveOrd.symbolId, currentSymbol.id, activeLivePrice);
      const isBuy = liveOrd.side === 'BUY';
      const typeLabel = liveOrd.orderType.replace('_', ' ');

      return {
        eyebrow: 'KONFIRMASI PEMBATALAN',
        title: 'BATALKAN PENDING ORDER',
        confirmLabel: 'Batalkan Order',
        body: (
          <div className={`rounded-2xl border p-3.5 space-y-2.5 ${subtleBg} ${borderCol}`}>
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-dashed border-[#e5e5e5] dark:border-[#2a2e39]">
              <div className="flex items-center gap-2.5 min-w-0">
                <PairIcon symbol={liveOrd.symbolCode} size="md" variant="dual" />
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-black tracking-tight truncate">
                    {formatSymbolCodeDisplay(liveOrd.symbolCode)}
                  </div>
                  <div className="text-[11px] font-medium">
                    <span className={isBuy ? 'text-[#089981] font-bold' : 'text-[#f23645] font-bold'}>
                      {typeLabel} {liveOrd.lots.toFixed(2)} lot
                    </span>
                  </div>
                </div>
              </div>
              <span className={`text-[10.5px] font-mono-num font-bold ${textMuted}`}>
                #{liveOrd.ticket}
              </span>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className={textMuted}>Harga Target</span>
              <span className="font-mono-num font-bold tabular-nums">
                {formatPrice(liveOrd.entryPrice, liveOrd.decimals)}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className={textMuted}>Harga Pasar Saat Ini</span>
              <span className="font-mono-num font-bold tabular-nums">
                {formatPrice(livePx, liveOrd.decimals)}
              </span>
            </div>

            <p className={`text-[11px] leading-relaxed pt-1.5 border-t border-dashed ${borderCol} ${textMuted}`}>
              Pending order yang dipilih akan dibatalkan dan tidak akan tereksekusi.
            </p>
          </div>
        ),
      };
    }

    if (payload.kind === 'close_by') {
      const liveOrd =
        account.openPositions.find((p) => p.id === payload.order.id) || payload.order;
      const liveOpp =
        account.openPositions.find((p) => p.id === payload.oppositeOrder.id) ||
        payload.oppositeOrder;
      const livePx = getBacktestLivePrice(liveOrd.symbolId, currentSymbol.id, activeLivePrice);
      const estPnl =
        isMtConnected && typeof liveOrd.unrealizedPnl === 'number'
          ? liveOrd.unrealizedPnl
          : calculatePositionPnl(liveOrd, livePx, accountCurrency);

      return {
        eyebrow: 'KONFIRMASI PENUTUPAN',
        title: 'TUTUP BERLAWANAN',
        confirmLabel: 'Tutup Order',
        body: (
          <div className={`rounded-2xl border p-3.5 space-y-2.5 ${subtleBg} ${borderCol}`}>
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-dashed border-[#e5e5e5] dark:border-[#2a2e39]">
              <div className="flex items-center gap-2.5 min-w-0">
                <PairIcon symbol={liveOrd.symbolCode} size="md" variant="dual" />
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-black tracking-tight truncate">
                    {formatSymbolCodeDisplay(liveOrd.symbolCode)}
                  </div>
                  <div className="text-[11px] font-medium truncate">
                    #{liveOrd.ticket} ({liveOrd.side} {liveOrd.lots.toFixed(2)}) ↔ #{liveOpp.ticket} ({liveOpp.side} {liveOpp.lots.toFixed(2)})
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs">
              <span className={textMuted}>Estimasi P/L</span>
              <span
                className={`font-mono-num font-black tabular-nums ${
                  estPnl > 0 ? 'text-[#089981]' : estPnl < 0 ? 'text-[#f23645]' : textPrimary
                }`}
              >
                {formatMoneySigned(estPnl)}
              </span>
            </div>

            <p className={`text-[11px] leading-relaxed pt-1.5 border-t border-dashed ${borderCol} ${textMuted}`}>
              Kedua order berlawanan ini akan saling menutup secara langsung.
            </p>
          </div>
        ),
      };
    }

    // single_close (full or partial)
    const liveOrd =
      account.openPositions.find((p) => p.id === payload.order.id) || payload.order;
    const livePx = getBacktestLivePrice(liveOrd.symbolId, currentSymbol.id, activeLivePrice);
    const fullPnl =
      isMtConnected && typeof liveOrd.unrealizedPnl === 'number'
        ? liveOrd.unrealizedPnl
        : calculatePositionPnl(liveOrd, livePx, accountCurrency);
    const closeRatio =
      liveOrd.lots > 0 ? Math.max(0, Math.min(1, payload.lots / liveOrd.lots)) : 1;
    const estPnl = fullPnl * closeRatio;
    const isBuy = liveOrd.side === 'BUY';
    const isPartial = payload.lots < liveOrd.lots - 0.001;

    return {
      eyebrow: 'KONFIRMASI PENUTUPAN',
      title: isPartial ? 'TUTUP SEBAGIAN POSISI' : 'TUTUP ORDER',
      confirmLabel: isPartial ? `Tutup ${payload.lots.toFixed(2)} Lot` : 'Tutup Order',
      body: (
        <div className={`rounded-2xl border p-3.5 space-y-2.5 ${subtleBg} ${borderCol}`}>
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-dashed border-[#e5e5e5] dark:border-[#2a2e39]">
            <div className="flex items-center gap-2.5 min-w-0">
              <PairIcon symbol={liveOrd.symbolCode} size="md" variant="dual" />
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-black tracking-tight truncate">
                  {formatSymbolCodeDisplay(liveOrd.symbolCode)}
                </div>
                <div className="text-[11px] font-medium">
                  <span className={isBuy ? 'text-[#089981] font-bold' : 'text-[#f23645] font-bold'}>
                    {isBuy ? 'Beli' : 'Jual'} {payload.lots.toFixed(2)} lot
                  </span>
                  {isPartial && (
                    <span className={`ml-1 ${textMuted}`}>
                      (dari {liveOrd.lots.toFixed(2)} lot)
                    </span>
                  )}
                </div>
              </div>
            </div>
            <span className={`text-[10.5px] font-mono-num font-bold ${textMuted}`}>
              #{liveOrd.ticket}
            </span>
          </div>

          <div className="flex items-center justify-between text-xs">
            <span className={textMuted}>Harga Entry</span>
            <span className="font-mono-num font-bold tabular-nums">
              {formatPrice(liveOrd.entryPrice, liveOrd.decimals)}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className={textMuted}>Harga Saat Ini</span>
            <span className="font-mono-num font-bold tabular-nums">
              {formatPrice(livePx, liveOrd.decimals)}
            </span>
          </div>
          <div className="flex items-center justify-between text-xs">
            <span className={textMuted}>Estimasi P/L</span>
            <span
              className={`font-mono-num font-black tabular-nums ${
                estPnl > 0 ? 'text-[#089981]' : estPnl < 0 ? 'text-[#f23645]' : textPrimary
              }`}
            >
              {formatMoneySigned(estPnl)}
            </span>
          </div>
          {isPartial && (
            <div className="flex items-center justify-between text-xs">
              <span className={textMuted}>Sisa Posisi Terbuka</span>
              <span className="font-mono-num font-bold tabular-nums">
                {Math.max(0, Math.round((liveOrd.lots - payload.lots) * 10000) / 10000).toFixed(2)} lot
              </span>
            </div>
          )}

          <p className={`text-[11px] leading-relaxed pt-1.5 border-t border-dashed ${borderCol} ${textMuted}`}>
            {isPartial
              ? `Sebanyak ${payload.lots.toFixed(2)} lot dari posisi ini akan ditutup pada harga pasar saat ini.`
              : 'Posisi yang sedang berjalan akan langsung ditutup pada harga pasar saat ini.'}
          </p>
        </div>
      ),
    };
  };

  const viewData = shouldShow ? renderContent() : null;

  return createPortal(
    <AnimatePresence>
      {shouldShow && viewData && payload && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className={`fixed inset-0 z-[115] flex items-end justify-center bg-[#131722]/65 ${textPrimary} select-none font-['Plus_Jakarta_Sans',sans-serif]`}
          onClick={onCancel}
        >
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', damping: 32, stiffness: 360 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-2xl rounded-t-[16px] fintech-sheet overflow-hidden"
          >

            {/* Floating Split-Capsule Header */}
            <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 fintech-floating-header select-none">
              <div className="pointer-events-none flex items-center justify-between gap-2">
                <div className="pointer-events-auto relative h-[50px] pl-3.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
                  <div className="min-w-0 text-left">
                    <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                      {viewData.eyebrow}
                    </span>
                    <h3 className="text-[13px] sm:text-sm font-black font-sans tracking-tight uppercase truncate leading-tight">
                      {viewData.title}
                    </h3>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onCancel}
                  title="Tutup"
                  aria-label="Tutup"
                  className={`pointer-events-auto relative w-[50px] h-[50px] rounded-full fintech-capsule flex items-center justify-center cursor-pointer transition-colors hover:bg-[#ea580c] hover:text-[#ffffff] hover:border-[#ea580c] shrink-0 ${textMuted}`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </header>

            <div className="relative z-10 px-3.5 sm:px-4 pt-[70px] pb-[82px]">
              {viewData.body}
            </div>

            <footer
              className="pointer-events-none absolute bottom-0 inset-x-0 z-30 px-3 sm:px-4 pt-2 fintech-floating-footer select-none"
              style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
            >
              <div className="pointer-events-none flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={onCancel}
                  className="pointer-events-auto relative h-[48px] sm:h-[50px] px-5 fintech-capsule hover:bg-[#e6e6e6] dark:hover:bg-[#2a2e39] hover:border-[#d4d4d4] dark:hover:border-[#404040] text-[#525252] dark:text-[#8a8a8a] hover:text-[#131722] dark:hover:text-[#e5e5e5] font-semibold text-[11px] sm:text-xs tracking-wider uppercase transition-colors cursor-pointer rounded-full active:scale-[0.98] font-mono-num whitespace-nowrap shrink-0"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void onConfirm(payload)}
                  className="pointer-events-auto relative h-[48px] sm:h-[50px] px-5 rounded-full bg-[#f23645] hover:bg-[#d92d3b] active:scale-[0.98] text-[#ffffff] text-[11px] sm:text-xs font-mono-num font-black uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shrink-0"
                >
                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{viewData.confirmLabel}</span>
                </button>
              </div>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
};
