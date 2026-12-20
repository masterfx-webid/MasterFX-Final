import React from 'react';
import { motion } from 'motion/react';
import { BacktestCurrency } from '../types';
import {
  formatCurrencyCompact,
  normalizeBacktestCurrency,
  roundCurrencyAmount,
} from '../services/backtestService';
import { MasterFxBrandLogo } from './MasterFxBrandLogo';

interface BacktestHeaderButtonProps {
  balance: number;
  pnl: number;
  currency?: BacktestCurrency;
  hasOpenPositions: boolean;
  openCount: number;
  pendingCount: number;
  onClick: () => void;
  isDarkTheme?: boolean;
}

function formatCompactForCornerButton(
  value: number,
  currency: BacktestCurrency,
  signed = false
): string {
  const cur = normalizeBacktestCurrency(currency);
  const rounded = roundCurrencyAmount(value, cur);
  const abs = Math.abs(rounded);
  const sign = signed
    ? rounded > 0
      ? '+'
      : rounded < 0
      ? '-'
      : ''
    : rounded < 0
    ? '-'
    : '';

  const formatScaled = (n: number, suffix: string) => {
    const fixed = n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2);
    const clean = fixed.replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1');
    return `${clean}${suffix}`;
  };

  if (cur === 'IDR') {
    if (abs >= 1_000_000_000_000) return `${sign}Rp${formatScaled(abs / 1_000_000_000_000, 'T')}`;
    if (abs >= 1_000_000_000) return `${sign}Rp${formatScaled(abs / 1_000_000_000, 'M')}`;
    if (abs >= 1_000_000) return `${sign}Rp${formatScaled(abs / 1_000_000, 'jt')}`;
    if (abs >= 100_000) return `${sign}Rp${formatScaled(abs / 1_000, 'rb')}`;
    return formatCurrencyCompact(rounded, cur, { signed });
  }

  if (cur === 'CENT') {
    if (abs >= 1_000_000_000_000) return `${sign}${formatScaled(abs / 1_000_000_000_000, 'T')}¢`;
    if (abs >= 1_000_000_000) return `${sign}${formatScaled(abs / 1_000_000_000, 'B')}¢`;
    if (abs >= 1_000_000) return `${sign}${formatScaled(abs / 1_000_000, 'M')}¢`;
    if (abs >= 100_000) return `${sign}${formatScaled(abs / 1_000, 'K')}¢`;
    return formatCurrencyCompact(rounded, cur, { signed });
  }

  // USD
  if (abs >= 1_000_000_000_000) return `${sign}$${formatScaled(abs / 1_000_000_000_000, 'T')}`;
  if (abs >= 1_000_000_000) return `${sign}$${formatScaled(abs / 1_000_000_000, 'B')}`;
  if (abs >= 1_000_000) return `${sign}$${formatScaled(abs / 1_000_000, 'M')}`;
  if (abs >= 100_000) return `${sign}$${formatScaled(abs / 1_000, 'K')}`;
  return formatCurrencyCompact(rounded, cur, { signed });
}

export const BacktestHeaderButton: React.FC<BacktestHeaderButtonProps> = React.memo(({
  balance,
  pnl,
  currency = 'USD' as BacktestCurrency,
  hasOpenPositions,
  openCount,
  pendingCount,
  onClick,
  isDarkTheme = false,
}) => {
  const fullBalance = formatCurrencyCompact(balance, currency);
  const fullPnl = formatCurrencyCompact(pnl, currency, { signed: true });
  const displayBalance = formatCompactForCornerButton(balance, currency, false);
  const displayPnl = formatCompactForCornerButton(pnl, currency, true);

  const pnlColorClass =
    pnl > 0
      ? 'text-[#089981]'
      : pnl < 0
      ? 'text-[#f23645]'
      : isDarkTheme
      ? 'text-[#a69e91]'
      : 'text-[#716d66]';

  const totalActive = openCount + pendingCount;
  const mutedLabelClass = isDarkTheme ? 'text-[#a69e91]' : 'text-[#716d66]';
  const dividerClass = isDarkTheme ? 'bg-[#302b26]' : 'bg-[#ded6c5]';

  return (
    <motion.button
      id="btn_header_backtest_menu"
      type="button"
      whileTap={{ scale: 0.96 }}
      onClick={onClick}
      title={`Saldo: ${fullBalance} | ${hasOpenPositions ? 'Floating' : 'Realized'} PnL: ${fullPnl} — Buka Menu Akun`}
      aria-label="Buka Menu Akun"
      className={`absolute top-0 right-0 z-35 origin-top-right pointer-events-auto select-none cursor-pointer w-[142px] h-[142px] sm:w-[156px] sm:h-[156px] rounded-bl-full overflow-hidden flex flex-col items-stretch justify-start pl-[30px] pr-2.5 pt-2.5 sm:pl-[34px] sm:pr-3 sm:pt-3 transition-all group ${
        isDarkTheme ? 'text-[#f5f2eb]' : 'text-[#121110]'
      }`}
      style={{
        WebkitTapHighlightColor: 'transparent',
      }}
    >
      {/* Quarter-circle SVG surface matching CornerArcMenu */}
      <svg
        viewBox="0 0 144 144"
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <radialGradient
            id="backtestCornerGradient"
            cx="144"
            cy="0"
            r="142"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="40%" stopColor={isDarkTheme ? '#1c1a17' : '#faf7ef'} stopOpacity={isDarkTheme ? '0.78' : '0.82'} />
            <stop offset="88%" stopColor={isDarkTheme ? '#171513' : '#f4efe4'} stopOpacity={isDarkTheme ? '0.72' : '0.76'} />
            <stop offset="100%" stopColor={isDarkTheme ? '#0f0e0d' : '#ede7db'} stopOpacity={isDarkTheme ? '0.68' : '0.72'} />
          </radialGradient>
        </defs>

        {/* Quarter-circle filled sector anchored to top-right (144, 0) */}
        <path
          d="M 144 0 L 0.75 0 A 143.25 143.25 0 0 0 144 143.25 Z"
          fill="url(#backtestCornerGradient)"
          stroke={isDarkTheme ? 'rgba(245,242,235,0.18)' : 'rgba(222,214,197,0.95)'}
          strokeWidth="1"
          className="transition-colors group-hover:stroke-[#ea580c]"
        />

        {/* Delicate decorative dashed concentric arc */}
        <path
          d="M 11 0 A 133 133 0 0 0 144 133"
          fill="none"
          stroke="#ea580c"
          strokeWidth="1"
          strokeDasharray="4 4"
          className="opacity-45"
        />
      </svg>

      {/* Symmetrical Centered Stack inside the Quarter-Circle */}
      <div className="relative z-10 w-full flex flex-col items-center text-center">
        {/* Top Row: MasterFX Symbol + BACKTEST + Active Badge */}
        <div className="flex items-center justify-center gap-1 whitespace-nowrap leading-none">
          <MasterFxBrandLogo
            size="xs"
            rounded="sm"
            className="w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0"
          />
          <span className="text-[10px] sm:text-[11px] font-mono-num font-black uppercase tracking-wider group-hover:text-[#ea580c] transition-colors">
            Akun
          </span>
          {totalActive > 0 && (
            <span className="min-w-[15px] h-[15px] px-1 rounded-full bg-[#ea580c] text-[#faf7ef] text-[8.5px] sm:text-[9px] font-mono-num font-black inline-flex items-center justify-center leading-none tabular-nums">
              {totalActive}
            </span>
          )}
        </div>

        {/* Subtle Symmetrical Divider */}
        <div className={`w-16 sm:w-20 h-px my-1.5 ${dividerClass}`} />

        {/* Saldo Block */}
        <div className="flex flex-col items-center font-mono-num tabular-nums leading-none mb-1.5 sm:mb-2">
          <span className={`text-[8px] sm:text-[8.5px] font-bold uppercase tracking-widest mb-0.5 ${mutedLabelClass}`}>
            Saldo
          </span>
          <span
            className={`text-[12px] sm:text-[13px] font-black whitespace-nowrap tracking-tight ${
              isDarkTheme ? 'text-[#f5f2eb]' : 'text-[#121110]'
            }`}
          >
            {displayBalance}
          </span>
        </div>

        {/* PnL Block */}
        <div className="flex flex-col items-center font-mono-num tabular-nums leading-none">
          <span className={`text-[8px] sm:text-[8.5px] font-bold uppercase tracking-widest mb-0.5 ${mutedLabelClass}`}>
            PnL
          </span>
          <span className={`text-[12px] sm:text-[13px] font-black whitespace-nowrap tracking-tight ${pnlColorClass}`}>
            {displayPnl}
          </span>
        </div>
      </div>
    </motion.button>
  );
});

BacktestHeaderButton.displayName = 'BacktestHeaderButton';
