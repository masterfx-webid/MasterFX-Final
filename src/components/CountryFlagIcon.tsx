import React from 'react';

interface CountryFlagIconProps {
  country?: string | null;
  size?: number;
  className?: string;
}

/**
 * Crisp rectangular vector country flags matching MasterFX's editorial grid.
 * Renders consistently across Android WebView, iOS Safari, and Desktop browsers.
 */
export const CountryFlagIcon: React.FC<CountryFlagIconProps> = React.memo(({
  country,
  size = 14,
  className = '',
}) => {
  const code = (country || 'US').toUpperCase().trim();
  const width = Math.round(size * 1.35);
  const height = size;

  const renderSvg = () => {
    switch (code) {
      case 'US':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect width="24" height="16" fill="#faf7ef" />
            <rect y="0" width="24" height="2" fill="#b91c1c" />
            <rect y="4" width="24" height="2" fill="#b91c1c" />
            <rect y="8" width="24" height="2" fill="#b91c1c" />
            <rect y="12" width="24" height="2" fill="#b91c1c" />
            <rect y="14.5" width="24" height="1.5" fill="#b91c1c" />
            <rect width="11" height="9" fill="#1d3a6e" />
            <circle cx="2.5" cy="2.2" r="0.7" fill="#faf7ef" />
            <circle cx="5.5" cy="2.2" r="0.7" fill="#faf7ef" />
            <circle cx="8.5" cy="2.2" r="0.7" fill="#faf7ef" />
            <circle cx="4" cy="4.5" r="0.7" fill="#faf7ef" />
            <circle cx="7" cy="4.5" r="0.7" fill="#faf7ef" />
            <circle cx="2.5" cy="6.8" r="0.7" fill="#faf7ef" />
            <circle cx="5.5" cy="6.8" r="0.7" fill="#faf7ef" />
            <circle cx="8.5" cy="6.8" r="0.7" fill="#faf7ef" />
          </svg>
        );
      case 'EU':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect width="24" height="16" fill="#003399" />
            <circle cx="12" cy="3.5" r="0.8" fill="#ffcc00" />
            <circle cx="15.5" cy="4.7" r="0.8" fill="#ffcc00" />
            <circle cx="16.7" cy="8" r="0.8" fill="#ffcc00" />
            <circle cx="15.5" cy="11.3" r="0.8" fill="#ffcc00" />
            <circle cx="12" cy="12.5" r="0.8" fill="#ffcc00" />
            <circle cx="8.5" cy="11.3" r="0.8" fill="#ffcc00" />
            <circle cx="7.3" cy="8" r="0.8" fill="#ffcc00" />
            <circle cx="8.5" cy="4.7" r="0.8" fill="#ffcc00" />
          </svg>
        );
      case 'DE':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect y="0" width="24" height="5.34" fill="#121110" />
            <rect y="5.33" width="24" height="5.34" fill="#dc2626" />
            <rect y="10.66" width="24" height="5.34" fill="#eab308" />
          </svg>
        );
      case 'FR':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect x="0" width="8" height="16" fill="#1d4ed8" />
            <rect x="8" width="8" height="16" fill="#faf7ef" />
            <rect x="16" width="8" height="16" fill="#dc2626" />
          </svg>
        );
      case 'IT':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect x="0" width="8" height="16" fill="#15803d" />
            <rect x="8" width="8" height="16" fill="#faf7ef" />
            <rect x="16" width="8" height="16" fill="#dc2626" />
          </svg>
        );
      case 'ES':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect width="24" height="16" fill="#b91c1c" />
            <rect y="4" width="24" height="8" fill="#facc15" />
            <rect x="5" y="6" width="2.5" height="4" fill="#b91c1c" />
          </svg>
        );
      case 'GB':
      case 'UK':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect width="24" height="16" fill="#012169" />
            <path d="M0 0 L24 16 M24 0 L0 16" stroke="#faf7ef" strokeWidth="2.8" />
            <path d="M0 0 L24 16 M24 0 L0 16" stroke="#c8102e" strokeWidth="1.4" />
            <rect x="9.5" width="5" height="16" fill="#faf7ef" />
            <rect y="5.5" width="24" height="5" fill="#faf7ef" />
            <rect x="10.5" width="3" height="16" fill="#c8102e" />
            <rect y="6.5" width="24" height="3" fill="#c8102e" />
          </svg>
        );
      case 'JP':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect width="24" height="16" fill="#faf7ef" />
            <circle cx="12" cy="8" r="4.5" fill="#bc002d" />
          </svg>
        );
      case 'AU':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect width="24" height="16" fill="#00008b" />
            <rect width="11" height="8" fill="#012169" />
            <path d="M0 0 L11 8 M11 0 L0 8" stroke="#faf7ef" strokeWidth="1.6" />
            <rect x="4.5" width="2" height="8" fill="#faf7ef" />
            <rect y="3" width="11" height="2" fill="#faf7ef" />
            <rect x="4.9" width="1.2" height="8" fill="#c8102e" />
            <rect y="3.4" width="11" height="1.2" fill="#c8102e" />
            <circle cx="5.5" cy="12" r="1.4" fill="#faf7ef" />
            <circle cx="18" cy="4.5" r="0.9" fill="#faf7ef" />
            <circle cx="20.5" cy="8" r="0.9" fill="#faf7ef" />
            <circle cx="16.5" cy="9.5" r="0.9" fill="#faf7ef" />
            <circle cx="18" cy="12.5" r="1" fill="#faf7ef" />
          </svg>
        );
      case 'NZ':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect width="24" height="16" fill="#00247d" />
            <rect width="11" height="8" fill="#012169" />
            <path d="M0 0 L11 8 M11 0 L0 8" stroke="#faf7ef" strokeWidth="1.5" />
            <rect x="4.5" width="2" height="8" fill="#faf7ef" />
            <rect y="3" width="11" height="2" fill="#faf7ef" />
            <rect x="4.9" width="1.2" height="8" fill="#cc142b" />
            <rect y="3.4" width="11" height="1.2" fill="#cc142b" />
            <circle cx="17.5" cy="4" r="1" fill="#cc142b" stroke="#faf7ef" strokeWidth="0.4" />
            <circle cx="20" cy="7.5" r="1" fill="#cc142b" stroke="#faf7ef" strokeWidth="0.4" />
            <circle cx="15.5" cy="8.5" r="0.9" fill="#cc142b" stroke="#faf7ef" strokeWidth="0.4" />
            <circle cx="17.5" cy="12.5" r="1.1" fill="#cc142b" stroke="#faf7ef" strokeWidth="0.4" />
          </svg>
        );
      case 'CA':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect width="24" height="16" fill="#faf7ef" />
            <rect x="0" width="6" height="16" fill="#d80621" />
            <rect x="18" width="6" height="16" fill="#d80621" />
            <polygon points="12,3.5 13,6.2 15.5,5.8 14,8 15.5,9.5 12.8,9.5 12.8,12.5 11.2,12.5 11.2,9.5 8.5,9.5 10,8 8.5,5.8 11,6.2" fill="#d80621" />
          </svg>
        );
      case 'CH':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect width="24" height="16" fill="#da291c" />
            <rect x="10.2" y="3.5" width="3.6" height="9" fill="#faf7ef" />
            <rect x="7.5" y="6.2" width="9" height="3.6" fill="#faf7ef" />
          </svg>
        );
      case 'CN':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect width="24" height="16" fill="#de2910" />
            <polygon points="4.5,2.5 5.2,4.5 7.2,4.5 5.6,5.8 6.2,7.8 4.5,6.6 2.8,7.8 3.4,5.8 1.8,4.5 3.8,4.5" fill="#ffde00" />
            <circle cx="9" cy="2.6" r="0.6" fill="#ffde00" />
            <circle cx="10.4" cy="4.4" r="0.6" fill="#ffde00" />
            <circle cx="10.4" cy="6.6" r="0.6" fill="#ffde00" />
            <circle cx="9" cy="8.2" r="0.6" fill="#ffde00" />
          </svg>
        );
      case 'ID':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect y="0" width="24" height="8" fill="#dc2626" />
            <rect y="8" width="24" height="8" fill="#faf7ef" />
          </svg>
        );
      case 'SG':
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect y="0" width="24" height="8" fill="#ef3340" />
            <rect y="8" width="24" height="8" fill="#faf7ef" />
            <circle cx="5.2" cy="4" r="2.3" fill="#faf7ef" />
            <circle cx="6.2" cy="4" r="2.1" fill="#ef3340" />
          </svg>
        );
      default:
        return (
          <svg viewBox="0 0 24 16" className="w-full h-full block" aria-hidden="true">
            <rect width="24" height="16" fill="#e5e0d4" />
            <text
              x="12"
              y="10.8"
              textAnchor="middle"
              fill="#121110"
              fontSize="7.5"
              fontFamily="monospace"
              fontWeight="800"
            >
              {code.slice(0, 2)}
            </text>
          </svg>
        );
    }
  };

  return (
    <span
      className={`inline-block shrink-0 overflow-hidden border border-[#d6cfc2] dark:border-[#2e3545] leading-none ${className}`}
      style={{ width: `${width}px`, height: `${height}px` }}
      aria-label={code}
    >
      {renderSvg()}
    </span>
  );
});

CountryFlagIcon.displayName = 'CountryFlagIcon';
