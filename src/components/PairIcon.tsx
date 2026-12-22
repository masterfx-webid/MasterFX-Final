import React from 'react';
import { SymbolInfo } from '../types';
import { resolveCanonicalSymbolCode } from '../constants/symbols';

interface PairIconProps {
  symbol: SymbolInfo | string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  customSize?: number;
  className?: string;
  variant?: 'dual' | 'single';
}

/**
 * MasterFX — Premium Financial Editorial Collage Pair Tokens
 * Visual Style: Archival Ivory Paper, Deep Ink Lithography, and Vermilion Orange Accents.
 */
export const PairIcon: React.FC<PairIconProps> = ({
  symbol,
  size = 'md',
  customSize,
  className = '',
  variant = 'dual',
}) => {
  const rawCode = typeof symbol === 'string' ? symbol : (symbol?.code || symbol?.id || 'XAUUSD');
  const cleanedRaw = (rawCode || 'XAUUSD').replace(/^bq_broker_/i, '').replace(/^bq_/i, '').replace(/^(frx|cry)/i, '');
  const resolvedCanon = resolveCanonicalSymbolCode(cleanedRaw);
  const symbolCode = (resolvedCanon || cleanedRaw.toUpperCase()).trim();

  const sizePx = customSize || (size === 'xs' ? 14 : size === 'sm' ? 18 : size === 'lg' ? 36 : 24);
  const singleTokenSize = variant === 'single' ? sizePx : Math.round(sizePx * 0.72);

  // Parse Base and Quote symbols
  let baseSymbol = 'XAU';
  let quoteSymbol = 'USD';

  if (symbolCode.startsWith('XAU')) {
    baseSymbol = 'XAU';
    quoteSymbol = symbolCode.slice(3, 6) || 'USD';
  } else if (symbolCode.startsWith('XAG')) {
    baseSymbol = 'XAG';
    quoteSymbol = symbolCode.slice(3, 6) || 'USD';
  } else if (symbolCode.startsWith('BTC')) {
    baseSymbol = 'BTC';
    quoteSymbol = symbolCode.slice(3, 6) || 'USD';
  } else if (symbolCode.startsWith('ETH')) {
    baseSymbol = 'ETH';
    quoteSymbol = symbolCode.slice(3, 6) || 'USD';
  } else if (symbolCode.includes('USTECH') || symbolCode.includes('USTEC') || symbolCode.includes('NDX') || symbolCode.includes('US100') || symbolCode.includes('TECH')) {
    baseSymbol = 'USTECH';
    quoteSymbol = 'USD';
  } else if (symbolCode.length >= 6) {
    baseSymbol = symbolCode.slice(0, 3);
    quoteSymbol = symbolCode.slice(3, 6);
  } else {
    baseSymbol = symbolCode;
    quoteSymbol = 'USD';
  }

  // 1. Gold (XAU): Architectural Engraved Gold Ingot with Vermilion Sun Accent & Ivory Base
  const renderGoldToken = () => (
    <svg viewBox="0 0 36 36" className="w-full h-full" fill="none">
      {/* Ivory Paper Base */}
      <circle cx="18" cy="18" r="17.2" fill="#ffffff" stroke="#131722" strokeWidth="1.2" />
      {/* Fine Concentric Ledger Ring */}
      <circle cx="18" cy="18" r="14.5" stroke="#131722" strokeWidth="0.5" strokeDasharray="1.5 1" opacity="0.4" />
      {/* Vermilion Sun Accent Circle */}
      <circle cx="24" cy="12" r="5" fill="#ea580c" />
      {/* Stacked Architectural Gold Bullion Bars in Crisp Ink Engraving */}
      {/* Base Ingot */}
      <polygon points="8,23 28,23 25,19 11,19" fill="#131722" />
      <polygon points="11,19 25,19 23,17 13,17" fill="#ffffff" stroke="#131722" strokeWidth="0.7" />
      {/* Top Ingot */}
      <polygon points="12,17 24,17 22,13 14,13" fill="#131722" />
      <polygon points="14,13 22,13 20.5,11 15.5,11" fill="#ffffff" stroke="#131722" strokeWidth="0.7" />
      {/* Engraved Typography 'Au 79' */}
      <text x="18" y="29" textAnchor="middle" fill="#131722" fontSize="5" fontFamily="'Plus Jakarta Sans', system-ui, sans-serif" fontWeight="800" letterSpacing="0.5">
        Au 999.9
      </text>
    </svg>
  );

  // 2. Silver (XAG): Archival Monochrome Bullion with Vermilion Registry Mark
  const renderSilverToken = () => (
    <svg viewBox="0 0 36 36" className="w-full h-full" fill="none">
      <circle cx="18" cy="18" r="17.2" fill="#ffffff" stroke="#131722" strokeWidth="1.2" />
      <circle cx="18" cy="18" r="14.5" stroke="#131722" strokeWidth="0.5" strokeDasharray="1.5 1" opacity="0.4" />
      {/* Offset Vermilion Square Stamp */}
      <rect x="22" y="8" width="5.5" height="5.5" fill="#ea580c" />
      {/* Silver Ingot Geometric Profile */}
      <polygon points="9,22 27,22 24.5,16 11.5,16" fill="#131722" />
      <polygon points="11.5,16 24.5,16 23,13.5 13,13.5" fill="#f0f0f0" stroke="#131722" strokeWidth="0.7" />
      {/* Micro-Hatch lines */}
      <line x1="14" y1="18.5" x2="22" y2="18.5" stroke="#ffffff" strokeWidth="0.6" strokeDasharray="1 1" />
      <text x="18" y="28.5" textAnchor="middle" fill="#131722" fontSize="5" fontFamily="'Plus Jakarta Sans', system-ui, sans-serif" fontWeight="800">
        Ag · 47
      </text>
    </svg>
  );

  // 3. Bitcoin (BTC): High-Contrast Lithograph '₿' with Vermilion Wedge
  const renderBtcToken = () => (
    <svg viewBox="0 0 36 36" className="w-full h-full" fill="none">
      <circle cx="18" cy="18" r="17.2" fill="#ffffff" stroke="#131722" strokeWidth="1.2" />
      {/* Vermilion Architectural Wedge */}
      <path d="M18 18 L32 10 A14.5 14.5 0 0 1 32 26 Z" fill="#ea580c" opacity="0.9" />
      <circle cx="18" cy="18" r="14.5" stroke="#131722" strokeWidth="0.5" strokeDasharray="1.5 1" opacity="0.4" />
      {/* Ink Engraved Bitcoin Glyph */}
      <text x="17" y="24" textAnchor="middle" fill="#131722" fontSize="18" fontFamily="'Plus Jakarta Sans', system-ui, sans-serif" fontWeight="800">
        ₿
      </text>
      <circle cx="9" cy="11" r="1.5" fill="#ea580c" />
    </svg>
  );

  // 4. Ethereum (ETH): Bold Isometric Octahedron with Vermilion Facet
  const renderEthToken = () => (
    <svg viewBox="0 0 36 36" className="w-full h-full" fill="none">
      <circle cx="18" cy="18" r="17.2" fill="#ffffff" stroke="#131722" strokeWidth="1.2" />
      <circle cx="18" cy="18" r="14.5" stroke="#131722" strokeWidth="0.5" strokeDasharray="1.5 1" opacity="0.4" />
      {/* Upper Pyramids */}
      <polygon points="18,6 18,18 26,14" fill="#ea580c" />
      <polygon points="18,6 10,14 18,18" fill="#131722" />
      {/* Lower Pyramids */}
      <polygon points="18,20 18,29 26,16" fill="#131722" opacity="0.8" />
      <polygon points="18,20 10,16 18,29" fill="#131722" />
      {/* Fine Geometric Hairlines */}
      <line x1="6" y1="18" x2="30" y2="18" stroke="#131722" strokeWidth="0.4" strokeDasharray="1 1" opacity="0.5" />
    </svg>
  );

  // 5. US Tech (NDX/USTECH): Bauhaus Architectural Grid with Vermilion Ray
  const renderTechToken = () => (
    <svg viewBox="0 0 36 36" className="w-full h-full" fill="none">
      <circle cx="18" cy="18" r="17.2" fill="#ffffff" stroke="#131722" strokeWidth="1.2" />
      <circle cx="18" cy="18" r="14.5" stroke="#131722" strokeWidth="0.5" strokeDasharray="1.5 1" opacity="0.4" />
      {/* Architectural Coordinate Matrix */}
      <rect x="11" y="11" width="14" height="14" fill="#131722" />
      <path d="M11 25 L17 19 L21 21 L27 12" stroke="#ea580c" strokeWidth="1.8" strokeLinecap="square" />
      <circle cx="27" cy="12" r="2" fill="#ea580c" />
      <text x="18" y="20.5" textAnchor="middle" fill="#ffffff" fontSize="5.5" fontFamily="'Plus Jakarta Sans', system-ui, sans-serif" fontWeight="800">
        NDX
      </text>
    </svg>
  );

  // 6. Archival Currency Seals (USD, EUR, GBP, JPY, CHF, AUD, CAD, NZD)
  const renderCurrencyToken = (code: string) => {
    switch (code) {
      case 'USD':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
            <circle cx="12" cy="12" r="11.2" fill="#ffffff" stroke="#131722" strokeWidth="1" />
            <circle cx="12" cy="12" r="9.5" stroke="#131722" strokeWidth="0.4" strokeDasharray="1 0.8" opacity="0.5" />
            {/* Vermilion Stamp Arc */}
            <path d="M12 2.5 A9.5 9.5 0 0 1 21.5 12" stroke="#ea580c" strokeWidth="1.6" />
            <text x="12" y="16.5" textAnchor="middle" fill="#131722" fontSize="13" fontFamily="'Plus Jakarta Sans', system-ui, sans-serif" fontWeight="800">
              $
            </text>
            <circle cx="6" cy="7" r="1" fill="#ea580c" />
          </svg>
        );
      case 'EUR':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
            <circle cx="12" cy="12" r="11.2" fill="#ffffff" stroke="#131722" strokeWidth="1" />
            <circle cx="12" cy="12" r="9.5" stroke="#131722" strokeWidth="0.4" strokeDasharray="1 0.8" opacity="0.5" />
            {/* Vermilion Center Dot */}
            <circle cx="12" cy="12" r="2.2" fill="#ea580c" />
            <text x="12" y="16.5" textAnchor="middle" fill="#131722" fontSize="12" fontFamily="'Plus Jakarta Sans', system-ui, sans-serif" fontWeight="800">
              €
            </text>
          </svg>
        );
      case 'GBP':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
            <circle cx="12" cy="12" r="11.2" fill="#ffffff" stroke="#131722" strokeWidth="1" />
            <circle cx="12" cy="12" r="9.5" stroke="#131722" strokeWidth="0.4" strokeDasharray="1 0.8" opacity="0.5" />
            {/* Vermilion Crown Accent */}
            <polygon points="8.5,7 15.5,7 13.5,9.5 10.5,9.5" fill="#ea580c" />
            <text x="12" y="17" textAnchor="middle" fill="#131722" fontSize="13" fontFamily="'Plus Jakarta Sans', system-ui, sans-serif" fontWeight="800">
              £
            </text>
          </svg>
        );
      case 'JPY':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
            <circle cx="12" cy="12" r="11.2" fill="#ffffff" stroke="#131722" strokeWidth="1" />
            <circle cx="12" cy="12" r="9.5" stroke="#131722" strokeWidth="0.4" strokeDasharray="1 0.8" opacity="0.5" />
            {/* Vermilion Hinomaru Sun */}
            <circle cx="12" cy="12" r="5" fill="#ea580c" />
            <text x="12" y="16" textAnchor="middle" fill="#ffffff" fontSize="11" fontFamily="'Plus Jakarta Sans', system-ui, sans-serif" fontWeight="800">
              ¥
            </text>
          </svg>
        );
      case 'CHF':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
            <circle cx="12" cy="12" r="11.2" fill="#ffffff" stroke="#131722" strokeWidth="1" />
            {/* Swiss Cross in Ink & Vermilion */}
            <rect x="5.5" y="5.5" width="13" height="13" fill="#131722" />
            <rect x="10.5" y="8" width="3" height="8" fill="#ffffff" />
            <rect x="8" y="10.5" width="8" height="3" fill="#ffffff" />
            <circle cx="19" cy="5" r="1.5" fill="#ea580c" />
          </svg>
        );
      case 'AUD':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
            <circle cx="12" cy="12" r="11.2" fill="#ffffff" stroke="#131722" strokeWidth="1" />
            <circle cx="12" cy="12" r="9.5" stroke="#131722" strokeWidth="0.4" strokeDasharray="1 0.8" opacity="0.5" />
            <path d="M7 17 L17 7" stroke="#ea580c" strokeWidth="1.2" />
            <text x="12" y="15" textAnchor="middle" fill="#131722" fontSize="8.5" fontFamily="'Plus Jakarta Sans', system-ui, sans-serif" fontWeight="800">
              A$
            </text>
          </svg>
        );
      case 'CAD':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
            <circle cx="12" cy="12" r="11.2" fill="#ffffff" stroke="#131722" strokeWidth="1" />
            <circle cx="12" cy="12" r="9.5" stroke="#131722" strokeWidth="0.4" strokeDasharray="1 0.8" opacity="0.5" />
            <circle cx="12" cy="6.5" r="2" fill="#ea580c" />
            <text x="12" y="16" textAnchor="middle" fill="#131722" fontSize="8.5" fontFamily="'Plus Jakarta Sans', system-ui, sans-serif" fontWeight="800">
              C$
            </text>
          </svg>
        );
      case 'NZD':
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
            <circle cx="12" cy="12" r="11.2" fill="#ffffff" stroke="#131722" strokeWidth="1" />
            <circle cx="12" cy="12" r="9.5" stroke="#131722" strokeWidth="0.4" strokeDasharray="1 0.8" opacity="0.5" />
            <circle cx="17" cy="7" r="1.5" fill="#ea580c" />
            <text x="12" y="15.5" textAnchor="middle" fill="#131722" fontSize="8" fontFamily="'Plus Jakarta Sans', system-ui, sans-serif" fontWeight="800">
              NZ$
            </text>
          </svg>
        );
      default:
        return (
          <svg viewBox="0 0 24 24" className="w-full h-full" fill="none">
            <circle cx="12" cy="12" r="11.2" fill="#ffffff" stroke="#131722" strokeWidth="1" />
            <circle cx="17.5" cy="6.5" r="1.5" fill="#ea580c" />
            <text x="12" y="15.5" textAnchor="middle" fill="#131722" fontSize="7.5" fontFamily="'Plus Jakarta Sans', system-ui, sans-serif" fontWeight="800">
              {code.slice(0, 3)}
            </text>
          </svg>
        );
    }
  };

  // Helper to render the Base Asset token
  const renderBaseToken = (code: string) => {
    switch (code) {
      case 'XAU':
        return renderGoldToken();
      case 'XAG':
        return renderSilverToken();
      case 'BTC':
        return renderBtcToken();
      case 'ETH':
        return renderEthToken();
      case 'USTECH':
      case 'USTECH100':
      case 'NDX':
      case 'US100':
      case 'OTC_NDX':
        return renderTechToken();
      default:
        return renderCurrencyToken(code);
    }
  };

  // Single Token mode
  if (variant === 'single') {
    return (
      <div
        className={`relative rounded-full overflow-hidden shrink-0 ${className}`}
        style={{ width: sizePx, height: sizePx }}
      >
        {renderBaseToken(baseSymbol)}
      </div>
    );
  }

  // Dual Overlapping Token Mode (High-contrast Financial Broadsheet Standard)
  return (
    <div
      className={`relative shrink-0 select-none ${className}`}
      style={{ width: sizePx, height: sizePx }}
    >
      {/* Base Token (Left & Top) */}
      <div
        className="absolute left-0 top-0 rounded-full overflow-hidden border border-[#ffffff] z-10"
        style={{ width: singleTokenSize, height: singleTokenSize }}
      >
        {renderBaseToken(baseSymbol)}
      </div>

      {/* Quote Token (Right & Bottom) with clean crisp border separation */}
      <div
        className="absolute right-0 bottom-0 rounded-full overflow-hidden border border-[#ffffff] z-20"
        style={{ width: singleTokenSize, height: singleTokenSize }}
      >
        {renderCurrencyToken(quoteSymbol)}
      </div>
    </div>
  );
};
