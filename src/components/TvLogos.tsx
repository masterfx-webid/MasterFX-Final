import React from 'react';

export interface TvLogoProps {
  className?: string;
  variant?: 'full' | 'icon' | 'badge';
}

/**
 * Iconic 6-colored NBC Peacock Feather Emblem
 */
export const CnbcPeacockIcon: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 34 26"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="CNBC Peacock"
    >
      <g transform="translate(-12, -20) scale(0.38)">
        {/* Feather 1: Yellow (#FBB03B) */}
        <path
          d="M26.2 56.4C21.8 54.1 14.5 47.9 13.2 41.6C12.1 36.1 15.6 33.3 19.8 35.5C25.1 38.3 32.2 47.2 33.5 53.6C34.3 57.5 30.5 58.7 26.2 56.4Z"
          fill="#F7B500"
        />
        {/* Feather 2: Orange (#F37023) */}
        <path
          d="M33.6 47.3C30.2 43.1 26.2 33.8 28.5 27.5C30.5 22 34.6 21.6 37.5 25.2C41.2 29.8 44.5 40.8 42.6 47.1C41.4 51 37 51.6 33.6 47.3Z"
          fill="#EE6A1A"
        />
        {/* Feather 3: Red (#ED1C24) */}
        <path
          d="M44.4 43.8C43.1 38.6 43.5 27.8 48.7 23.3C53.3 19.4 57.4 21 57.7 25.7C58 31.7 54.9 42.8 50.3 47.3C47.4 50.1 45.6 48.9 44.4 43.8Z"
          fill="#E52320"
        />
        {/* Feather 4: Purple (#6F2C91) */}
        <path
          d="M57.6 47.3C53 42.8 49.9 31.7 50.2 25.7C50.5 21 54.6 19.4 59.2 23.3C64.4 27.8 64.8 38.6 63.5 43.8C62.3 48.9 60.5 50.1 57.6 47.3Z"
          fill="#6F2C91"
        />
        {/* Feather 5: Blue (#0054A6) */}
        <path
          d="M65.3 51.6C61.9 47.3 64.9 36.3 68.6 31.7C71.8 27.7 76.1 28.7 77.7 33.8C79.7 40.2 75.3 49.9 71.7 54.3C68.9 57.8 68.7 55.9 65.3 51.6Z"
          fill="#005BAB"
        />
        {/* Feather 6: Green (#00A651) */}
        <path
          d="M74.4 57.8C70.1 55.5 67.7 46.2 73.1 43.4C77.4 41.2 80.9 44 79.8 49.5C78.5 55.8 71.2 62 66.8 64.3C62.5 66.6 78.8 60.1 74.4 57.8Z"
          fill="#00A651"
        />
        {/* Peacock Body & Head facing right */}
        <path
          d="M54 50C54 47.8 55.8 46 58 46C59.3 46 60.4 46.6 61.1 47.6L64 47.6L62.2 49.4C62 50.8 61 52 59.6 52.6L60.5 61L57.5 61L58.2 53.6C55.8 53.1 54 51.7 54 50Z"
          fill="#1a1918"
        />
      </g>
    </svg>
  );
};

/**
 * Official CNBC Indonesia Logo
 */
export const CnbcOfficialLogo: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 98 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="CNBC Indonesia Logo"
    >
      <g transform="translate(0, 1) scale(0.36)">
        <path
          d="M26.2 56.4C21.8 54.1 14.5 47.9 13.2 41.6C12.1 36.1 15.6 33.3 19.8 35.5C25.1 38.3 32.2 47.2 33.5 53.6C34.3 57.5 30.5 58.7 26.2 56.4Z"
          fill="#F7B500"
        />
        <path
          d="M33.6 47.3C30.2 43.1 26.2 33.8 28.5 27.5C30.5 22 34.6 21.6 37.5 25.2C41.2 29.8 44.5 40.8 42.6 47.1C41.4 51 37 51.6 33.6 47.3Z"
          fill="#EE6A1A"
        />
        <path
          d="M44.4 43.8C43.1 38.6 43.5 27.8 48.7 23.3C53.3 19.4 57.4 21 57.7 25.7C58 31.7 54.9 42.8 50.3 47.3C47.4 50.1 45.6 48.9 44.4 43.8Z"
          fill="#E52320"
        />
        <path
          d="M57.6 47.3C53 42.8 49.9 31.7 50.2 25.7C50.5 21 54.6 19.4 59.2 23.3C64.4 27.8 64.8 38.6 63.5 43.8C62.3 48.9 60.5 50.1 57.6 47.3Z"
          fill="#6F2C91"
        />
        <path
          d="M65.3 51.6C61.9 47.3 64.9 36.3 68.6 31.7C71.8 27.7 76.1 28.7 77.7 33.8C79.7 40.2 75.3 49.9 71.7 54.3C68.9 57.8 68.7 55.9 65.3 51.6Z"
          fill="#005BAB"
        />
        <path
          d="M74.4 57.8C70.1 55.5 67.7 46.2 73.1 43.4C77.4 41.2 80.9 44 79.8 49.5C78.5 55.8 71.2 62 66.8 64.3C62.5 66.6 78.8 60.1 74.4 57.8Z"
          fill="#00A651"
        />
        <path
          d="M54 50C54 47.8 55.8 46 58 46C59.3 46 60.4 46.6 61.1 47.6L64 47.6L62.2 49.4C62 50.8 61 52 59.6 52.6L60.5 61L57.5 61L58.2 53.6C55.8 53.1 54 51.7 54 50Z"
          fill="#1a1918"
        />
      </g>
      <text
        x="33"
        y="18.5"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        fontWeight="900"
        fontSize="16"
        letterSpacing="-0.5px"
      >
        CNBC
      </text>
      <text
        x="33.5"
        y="26"
        fill="#ff4600"
        fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        fontWeight="800"
        fontSize="6"
        letterSpacing="0.6px"
      >
        INDONESIA
      </text>
    </svg>
  );
};

/**
 * Iconic Bloomberg B Monogram Icon
 */
export const BloombergIcon: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Bloomberg Monogram"
    >
      <rect width="24" height="24" rx="3.5" fill="#ff4600" />
      <path
        d="M6.5 5H13.2C15.4 5 17 6.1 17 8C17 9.3 16.1 10.3 14.8 10.7C16.5 11.1 17.5 12.3 17.5 14C17.5 16.2 15.6 17.5 13.2 17.5H6.5V5ZM10 10H12.8C13.8 10 14.4 9.4 14.4 8.5C14.4 7.6 13.8 7 12.8 7H10V10ZM10 15.5H13C14.1 15.5 14.8 14.8 14.8 13.8C14.8 12.8 14.1 12.1 13 12.1H10V15.5Z"
        fill="#FAF7EF"
      />
    </svg>
  );
};

/**
 * Official Bloomberg TV Logo
 */
export const BloombergOfficialLogo: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 94 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Bloomberg TV Logo"
    >
      <rect x="0" y="2" width="24" height="24" rx="3" fill="#ff4600" />
      <path
        d="M6.5 7H13.2C15.4 7 17 8.1 17 10C17 11.3 16.1 12.3 14.8 12.7C16.5 13.1 17.5 14.3 17.5 16C17.5 18.2 15.6 19.5 13.2 19.5H6.5V7ZM10 12H12.8C13.8 12 14.4 11.4 14.4 10.5C14.4 9.6 13.8 9 12.8 9H10V12ZM10 17.5H13C14.1 17.5 14.8 16.8 14.8 15.8C14.8 14.8 14.1 14.1 13 14.1H10V17.5Z"
        fill="#FAF7EF"
      />
      <text
        x="28"
        y="15"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        fontWeight="900"
        fontSize="12"
        letterSpacing="-0.4px"
      >
        Bloomberg
      </text>
      <rect x="28" y="17.5" width="16" height="8" rx="1.5" fill="#ff4600" />
      <text
        x="36"
        y="23.8"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        fontWeight="900"
        fontSize="6.2"
        textAnchor="middle"
        letterSpacing="0.4px"
      >
        TV
      </text>
      <text
        x="48"
        y="24"
        fill="#737067"
        fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        fontWeight="700"
        fontSize="6"
        letterSpacing="0.5px"
      >
        LIVE US
      </text>
    </svg>
  );
};

/**
 * Iconic Al Jazeera Calligraphy Teardrop Flame Emblem
 */
export const AlJazeeraIcon: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Al Jazeera Emblem"
    >
      <rect width="24" height="24" rx="3.5" fill="#f59e0b" />
      <g transform="translate(1, 0.5) scale(0.92)">
        <path
          d="M12 2C12 2 5.5 10 5.5 15.5C5.5 19.4 8.4 22 12 22C15.6 22 18.5 19.4 18.5 15.5C18.5 10 12 2 12 2Z"
          fill="#FAF7EF"
        />
        <path
          d="M12 4.5C12 4.5 7.5 11.2 7.5 15.5C7.5 18.2 9.5 20.2 12 20.2C14.5 20.2 16.5 18.2 16.5 15.5C16.5 11.2 12 4.5 12 4.5Z"
          fill="#d97706"
        />
        <path
          d="M12 7C12 7 9.2 12 9.2 15.2C9.2 17 10.4 18.5 12 18.5C13.6 18.5 14.8 17 14.8 15.2C14.8 12 12 7 12 7Z"
          fill="#FAF7EF"
        />
        <path
          d="M12 9.5C12 9.5 10.5 13 10.5 15C10.5 16 11.2 16.8 12 16.8C12.8 16.8 13.5 16 13.5 15C13.5 13 12 9.5 12 9.5Z"
          fill="#b45309"
        />
      </g>
    </svg>
  );
};

/**
 * Official Al Jazeera English TV Logo
 */
export const AlJazeeraOfficialLogo: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 114 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Al Jazeera English Logo"
    >
      <rect x="0" y="2" width="24" height="24" rx="3" fill="#d97706" />
      <g transform="translate(1, 1.5) scale(0.92)">
        <path
          d="M12 2C12 2 5.5 10 5.5 15.5C5.5 19.4 8.4 22 12 22C15.6 22 18.5 19.4 18.5 15.5C18.5 10 12 2 12 2Z"
          fill="#FAF7EF"
        />
        <path
          d="M12 4.5C12 4.5 7.5 11.2 7.5 15.5C7.5 18.2 9.5 20.2 12 20.2C14.5 20.2 16.5 18.2 16.5 15.5C16.5 11.2 12 4.5 12 4.5Z"
          fill="#d97706"
        />
        <path
          d="M12 7C12 7 9.2 12 9.2 15.2C9.2 17 10.4 18.5 12 18.5C13.6 18.5 14.8 17 14.8 15.2C14.8 12 12 7 12 7Z"
          fill="#FAF7EF"
        />
        <path
          d="M12 9.5C12 9.5 10.5 13 10.5 15C10.5 16 11.2 16.8 12 16.8C12.8 16.8 13.5 16 13.5 15C13.5 13 12 9.5 12 9.5Z"
          fill="#b45309"
        />
      </g>
      <text
        x="28"
        y="15"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        fontWeight="900"
        fontSize="11.5"
        letterSpacing="0.2px"
      >
        AL JAZEERA
      </text>
      <rect x="28" y="17.5" width="34" height="8" rx="1.5" fill="#d97706" />
      <text
        x="45"
        y="23.8"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        fontWeight="900"
        fontSize="6"
        textAnchor="middle"
        letterSpacing="0.6px"
      >
        ENGLISH
      </text>
      <text
        x="66"
        y="24"
        fill="#737067"
        fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"
        fontWeight="700"
        fontSize="6"
        letterSpacing="0.5px"
      >
        HD LIVE
      </text>
    </svg>
  );
};

/**
 * TVRI Official Logo (Televisi Republik Indonesia)
 * Distinctive Blue disc with white ring & modern TVRI lowercase typography + NASIONAL badge
 */
export const TvriOfficialLogo: React.FC<{ className?: string; region?: string }> = ({
  className = 'h-5 w-auto',
  region = 'NASIONAL',
}) => {
  return (
    <svg
      viewBox="0 0 96 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label={`TVRI ${region} Logo`}
    >
      {/* TVRI Circular Badge */}
      <circle cx="14" cy="14" r="12" fill="#003882" />
      <circle cx="14" cy="14" r="10" stroke="#FAF7EF" strokeWidth="1.5" fill="none" opacity="0.4" />
      {/* TVRI Monogram inside circle */}
      <text
        x="14"
        y="18.5"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="12.5"
        textAnchor="middle"
        letterSpacing="-0.6px"
      >
        t
      </text>
      <circle cx="18" cy="10" r="2" fill="#00a3e0" />

      {/* TVRI Wordmark */}
      <text
        x="32"
        y="15.5"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="14"
        letterSpacing="-0.5px"
      >
        tvri
      </text>

      {/* Region Badge */}
      <rect x="32" y="17.5" width="46" height="8" rx="1.5" fill="#003882" />
      <text
        x="55"
        y="23.8"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="6"
        textAnchor="middle"
        letterSpacing="0.8px"
      >
        {region.toUpperCase()}
      </text>
    </svg>
  );
};

/**
 * TVRI World Official Logo (Diplomasi & Global English)
 */
export const TvriWorldOfficialLogo: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 102 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="TVRI World Logo"
    >
      {/* Cyan Globe Disc */}
      <circle cx="14" cy="14" r="12" fill="#0284c7" />
      {/* Globe Longitude/Latitude lines */}
      <ellipse cx="14" cy="14" rx="5" ry="10" stroke="#FAF7EF" strokeWidth="1" fill="none" opacity="0.8" />
      <line x1="2" y1="14" x2="26" y2="14" stroke="#FAF7EF" strokeWidth="1" opacity="0.8" />
      <circle cx="14" cy="14" r="10" stroke="#FAF7EF" strokeWidth="1" fill="none" opacity="0.5" />

      {/* TVRI Wordmark */}
      <text
        x="32"
        y="15.5"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="13.5"
        letterSpacing="-0.4px"
      >
        tvri
      </text>

      {/* WORLD Badge */}
      <rect x="32" y="17.5" width="42" height="8" rx="1.5" fill="#0284c7" />
      <text
        x="53"
        y="23.8"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="6"
        textAnchor="middle"
        letterSpacing="0.8px"
      >
        WORLD
      </text>
    </svg>
  );
};

/**
 * Metro TV Official Logo
 * Navy Blue Shield with Gold Flying Eagle Head & bold METRO TV branding
 */
export const MetroTvOfficialLogo: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 102 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Metro TV Logo"
    >
      {/* Navy Emblem with Gold Eagle Motif */}
      <rect x="0" y="2" width="24" height="24" rx="3" fill="#0d2346" />
      {/* Eagle Head silhouette in Gold */}
      <path
        d="M5 8C8 7 13 8 16 11C18 13 20 17 21 21C18 20 15 19 13 18C11 17.5 9 17 7 18C8 16 9 14 8 12C6 11 5 10 5 8Z"
        fill="#f59e0b"
      />
      <circle cx="14.5" cy="11.5" r="1.5" fill="#0d2346" />

      {/* METRO Wordmark */}
      <text
        x="28"
        y="16"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontStyle="italic"
        fontSize="13.5"
        letterSpacing="-0.3px"
      >
        METRO
      </text>

      {/* TV Badge */}
      <rect x="74" y="5.5" width="18" height="11" rx="1.5" fill="#f59e0b" />
      <text
        x="83"
        y="14"
        fill="#0d2346"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="8"
        textAnchor="middle"
        letterSpacing="0.3px"
      >
        TV
      </text>

      <text
        x="29"
        y="24"
        fill="#737067"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="700"
        fontSize="5.8"
        letterSpacing="0.4px"
      >
        NEWS TALK 24H
      </text>
    </svg>
  );
};

/**
 * Kompas TV Official Logo
 * Red & Cyan Compass Star needle emblem with KOMPAS TV typography
 */
export const KompasTvOfficialLogo: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 106 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Kompas TV Logo"
    >
      {/* Dark Square with Compass Star Needle */}
      <rect x="0" y="2" width="24" height="24" rx="3" fill="#1e293b" />
      {/* 4-point Compass Needle (North Red, South Cyan) */}
      <polygon points="12,4 15,12 12,11 9,12" fill="#ef4444" />
      <polygon points="12,20 15,12 12,13 9,12" fill="#06b6d4" />
      <polygon points="4,12 12,9 11,12 12,15" fill="#94a3b8" />
      <polygon points="20,12 12,9 13,12 12,15" fill="#94a3b8" />
      <circle cx="12" cy="12" r="1.5" fill="#FAF7EF" />

      {/* KOMPAS Wordmark */}
      <text
        x="28"
        y="15.5"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="12.5"
        letterSpacing="-0.2px"
      >
        KOMPAS
      </text>

      {/* TV Badge */}
      <rect x="80" y="5.5" width="16" height="11" rx="1.5" fill="#ef4444" />
      <text
        x="88"
        y="14"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="7.5"
        textAnchor="middle"
      >
        TV
      </text>

      <text
        x="29"
        y="24"
        fill="#737067"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="700"
        fontSize="5.8"
        letterSpacing="0.4px"
      >
        INDEPENDEN
      </text>
    </svg>
  );
};

/**
 * AKTV (Jawa Barat) Official Logo
 */
export const AktvOfficialLogo: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 94 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="AKTV Jawa Barat Logo"
    >
      <rect x="0" y="2" width="24" height="24" rx="3" fill="#059669" />
      <path
        d="M6 19L12 6L18 19M8 15H16"
        stroke="#FAF7EF"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="12" cy="10" r="1.5" fill="#f59e0b" />

      <text
        x="28"
        y="16"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="14"
        letterSpacing="0.2px"
      >
        AKTV
      </text>

      <rect x="28" y="18" width="34" height="7.5" rx="1.5" fill="#059669" />
      <text
        x="45"
        y="24"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="800"
        fontSize="5.5"
        textAnchor="middle"
        letterSpacing="0.5px"
      >
        JAWA BARAT
      </text>
    </svg>
  );
};

/**
 * Ahsan TV Official Logo (Saluran Dakwah Islam)
 */
export const AhsanTvOfficialLogo: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 96 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Ahsan TV Logo"
    >
      <rect x="0" y="2" width="24" height="24" rx="3" fill="#0f766e" />
      {/* Crescent Moon & Star */}
      <path
        d="M15 8C11 9 9 13 10 17C11 19 13 20 15 20C12 21 8 18 8 14C8 9.5 11.5 7.5 15 8Z"
        fill="#FAF7EF"
      />
      <circle cx="15.5" cy="11" r="1.2" fill="#f59e0b" />

      <text
        x="28"
        y="15.5"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="13"
        letterSpacing="0.2px"
      >
        AHSAN
      </text>

      <rect x="70" y="5.5" width="16" height="11" rx="1.5" fill="#0f766e" />
      <text
        x="78"
        y="14"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="7.5"
        textAnchor="middle"
      >
        TV
      </text>

      <text
        x="29"
        y="24"
        fill="#737067"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="700"
        fontSize="5.8"
        letterSpacing="0.5px"
      >
        DAKWAH SUNNAH
      </text>
    </svg>
  );
};

/**
 * Banten TV Official Logo
 */
export const BantenTvOfficialLogo: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 98 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Banten TV Logo"
    >
      <rect x="0" y="2" width="24" height="24" rx="3" fill="#1d4ed8" />
      <polygon points="6,20 12,6 18,20 15,20 12,12 9,20" fill="#f97316" />
      <circle cx="12" cy="7" r="2" fill="#FAF7EF" />

      <text
        x="28"
        y="15.5"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="12.5"
        letterSpacing="-0.2px"
      >
        BANTEN
      </text>
      <rect x="74" y="5.5" width="16" height="11" rx="1.5" fill="#1d4ed8" />
      <text
        x="82"
        y="14"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="7.5"
        textAnchor="middle"
      >
        TV
      </text>

      <text
        x="29"
        y="24"
        fill="#737067"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="700"
        fontSize="5.8"
        letterSpacing="0.4px"
      >
        REGIONAL BANTEN
      </text>
    </svg>
  );
};

/**
 * DAAI TV Official Logo (Televisi Cinta Kasih)
 */
export const DaaiTvOfficialLogo: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 96 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="DAAI TV Logo"
    >
      <rect x="0" y="2" width="24" height="24" rx="3" fill="#15803d" />
      {/* Lotus Petal Motif */}
      <path
        d="M12 6C13.5 10 16 13 18 16C16 17 14 17 12 18C10 17 8 17 6 16C8 13 10.5 10 12 6Z"
        fill="#FAF7EF"
      />
      <circle cx="12" cy="14" r="2" fill="#f59e0b" />

      <text
        x="28"
        y="16"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="14"
        letterSpacing="0.2px"
      >
        DAAI
      </text>

      <rect x="68" y="5.5" width="16" height="11" rx="1.5" fill="#15803d" />
      <text
        x="76"
        y="14"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="7.5"
        textAnchor="middle"
      >
        TV
      </text>

      <text
        x="29"
        y="24"
        fill="#737067"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="700"
        fontSize="5.8"
        letterSpacing="0.4px"
      >
        CINTA KASIH
      </text>
    </svg>
  );
};

/**
 * BTV Official Logo (Berita Satu Media)
 */
export const BtvOfficialLogo: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 88 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="BTV Logo"
    >
      <rect x="0" y="2" width="24" height="24" rx="3" fill="#7c3aed" />
      <text
        x="12"
        y="19"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="16"
        textAnchor="middle"
      >
        B
      </text>

      <text
        x="28"
        y="17"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="16"
        letterSpacing="-0.2px"
      >
        BTV
      </text>

      <rect x="62" y="7" width="22" height="9" rx="1.5" fill="#7c3aed" />
      <text
        x="73"
        y="14"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="6"
        textAnchor="middle"
        letterSpacing="0.5px"
      >
        BERITA
      </text>
    </svg>
  );
};

/**
 * DW News Official Logo (Deutsche Welle Germany)
 */
export const DwOfficialLogo: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 94 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="DW News Logo"
    >
      <rect x="0" y="2" width="24" height="24" rx="3" fill="#002d62" />
      <text
        x="12"
        y="18.5"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="12"
        textAnchor="middle"
        letterSpacing="-0.5px"
      >
        DW
      </text>

      <text
        x="28"
        y="15.5"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="13"
        letterSpacing="0.2px"
      >
        DW NEWS
      </text>

      <rect x="28" y="17.5" width="38" height="8" rx="1.5" fill="#002d62" />
      <text
        x="47"
        y="23.8"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="6"
        textAnchor="middle"
        letterSpacing="0.6px"
      >
        GERMANY
      </text>
    </svg>
  );
};

/**
 * France 24 Official Logo (Paris, France)
 */
export const France24OfficialLogo: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 102 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="France 24 Logo"
    >
      <rect x="0" y="2" width="24" height="24" rx="3" fill="#002395" />
      <circle cx="12" cy="14" r="8" fill="#FAF7EF" />
      <text
        x="12"
        y="18"
        fill="#002395"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="10"
        textAnchor="middle"
      >
        24
      </text>

      <text
        x="28"
        y="15.5"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="12.5"
        letterSpacing="-0.3px"
      >
        FRANCE 24
      </text>

      <rect x="28" y="17.5" width="44" height="8" rx="1.5" fill="#002395" />
      <text
        x="50"
        y="23.8"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="6"
        textAnchor="middle"
        letterSpacing="0.6px"
      >
        ENGLISH HD
      </text>
    </svg>
  );
};

/**
 * NHK World-Japan Official Logo
 */
export const NhkWorldOfficialLogo: React.FC<{ className?: string }> = ({ className = 'h-5 w-auto' }) => {
  return (
    <svg
      viewBox="0 0 104 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="NHK World Logo"
    >
      <rect x="0" y="2" width="24" height="24" rx="3" fill="#dc2626" />
      <circle cx="12" cy="14" r="6" fill="#FAF7EF" />
      <circle cx="12" cy="14" r="4" fill="#dc2626" />

      <text
        x="28"
        y="15.5"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="13"
        letterSpacing="-0.3px"
      >
        NHK WORLD
      </text>

      <rect x="28" y="17.5" width="34" height="8" rx="1.5" fill="#dc2626" />
      <text
        x="45"
        y="23.8"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="6"
        textAnchor="middle"
        letterSpacing="0.6px"
      >
        JAPAN
      </text>
    </svg>
  );
};

/**
 * Generic Broadside Editorial Station Badge for any other channel in the catalog.
 * Guarantees crisp SVG typography, station initials, origin badge, and zero emojis!
 */
export const GenericChannelBadgeLogo: React.FC<{
  name: string;
  country?: string;
  className?: string;
}> = ({ name, country = 'TV', className = 'h-5 w-auto' }) => {
  // Extract up to 3 uppercase initials
  const cleanName = name.replace(/tv|television|channel|hd/gi, '').trim();
  const words = cleanName.split(/[\s_-]+/).filter(Boolean);
  const initials = (
    words.length >= 2
      ? words[0][0] + words[1][0]
      : (cleanName.slice(0, 3) || 'TV')
  ).toUpperCase();

  // Deterministic palette based on station name hash
  const colors = [
    { bg: '#003366', text: '#FAF7EF', border: '#004c99' },
    { bg: '#8b1e0f', text: '#FAF7EF', border: '#a82c1a' },
    { bg: '#065f46', text: '#FAF7EF', border: '#047857' },
    { bg: '#3730a3', text: '#FAF7EF', border: '#4338ca' },
    { bg: '#831843', text: '#FAF7EF', border: '#9d174d' },
    { bg: '#1e293b', text: '#FAF7EF', border: '#334155' },
    { bg: '#7c2d12', text: '#FAF7EF', border: '#9a3412' },
  ];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = (hash << 5) - hash + name.charCodeAt(i);
    hash |= 0;
  }
  const theme = colors[Math.abs(hash) % colors.length];

  return (
    <svg
      viewBox="0 0 88 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label={`${name} Logo`}
    >
      {/* Monogram Box */}
      <rect x="0" y="2" width="24" height="24" rx="3" fill={theme.bg} stroke={theme.border} strokeWidth="1" />
      <text
        x="12"
        y="18.5"
        fill={theme.text}
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="11"
        textAnchor="middle"
        letterSpacing="-0.5px"
      >
        {initials}
      </text>

      {/* Broadcaster Title (truncated) */}
      <text
        x="28"
        y="15.5"
        fill="currentColor"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="11"
        letterSpacing="-0.3px"
      >
        {name.length > 8 ? name.slice(0, 8) + '..' : name}
      </text>

      {/* Country/Category Tag */}
      <rect x="28" y="17.5" width="22" height="8" rx="1.5" fill={theme.bg} />
      <text
        x="39"
        y="23.8"
        fill="#FAF7EF"
        fontFamily="system-ui, -apple-system, sans-serif"
        fontWeight="900"
        fontSize="6"
        textAnchor="middle"
        letterSpacing="0.4px"
      >
        {(country || 'LIVE').toUpperCase()}
      </text>
    </svg>
  );
};

/**
 * Universal TV Channel Logo Component:
 * Maps any channel ID or name to its exact official vector SVG logo,
 * handling TVRI, TVRI World, TVRI Daerah, Metro TV, Kompas TV, AKTV, Ahsan TV,
 * Banten TV, DAAI TV, BTV, Bloomberg, CNBC, Al Jazeera, DW, France 24, NHK World,
 * and high-fidelity stylized badges for all 10,000+ catalog channels.
 * NO EMOJIS ARE EVER RENDERED.
 */
export const UniversalTvChannelLogo: React.FC<{
  channel: { id?: string; name?: string; country?: string };
  className?: string;
  showWordmark?: boolean;
}> = ({ channel, className = 'h-5 w-auto', showWordmark = true }) => {
  const id = (channel.id || '').toLowerCase();
  const name = (channel.name || '').toLowerCase();

  // Bloomberg
  if (id.includes('bloomberg') || name.includes('bloomberg')) {
    return showWordmark ? <BloombergOfficialLogo className={className} /> : <BloombergIcon className={className} />;
  }

  // CNBC
  if (id.includes('cnbc') || name.includes('cnbc')) {
    return showWordmark ? <CnbcOfficialLogo className={className} /> : <CnbcPeacockIcon className={className} />;
  }

  // Al Jazeera
  if (id.includes('aljazeera') || name.includes('al jazeera')) {
    return showWordmark ? <AlJazeeraOfficialLogo className={className} /> : <AlJazeeraIcon className={className} />;
  }

  // TVRI World
  if (id.includes('tvri_world') || name.includes('tvri world')) {
    return <TvriWorldOfficialLogo className={className} />;
  }

  // TVRI Regional or TVRI Nasional
  if (id.includes('tvri') || name.includes('tvri')) {
    let region = 'NASIONAL';
    if (name.includes('jogja') || name.includes('yogyakarta')) region = 'JOGJA';
    else if (name.includes('jabar') || name.includes('jawa barat')) region = 'JABAR';
    else if (name.includes('jateng') || name.includes('jawa tengah')) region = 'JATENG';
    else if (name.includes('jatim') || name.includes('jawa timur')) region = 'JATIM';
    else if (name.includes('bali')) region = 'BALI';
    else if (name.includes('aceh')) region = 'ACEH';
    else if (name.includes('sumut')) region = 'SUMUT';
    else if (name.includes('papua')) region = 'PAPUA';
    else if (name.includes('dki') || name.includes('jakarta')) region = 'DKI';
    return <TvriOfficialLogo className={className} region={region} />;
  }

  // Metro TV
  if (id.includes('metro') || name.includes('metro tv')) {
    return <MetroTvOfficialLogo className={className} />;
  }

  // Kompas TV
  if (id.includes('kompas') || name.includes('kompas tv')) {
    return <KompasTvOfficialLogo className={className} />;
  }

  // AKTV
  if (id.includes('aktv') || name.includes('aktv')) {
    return <AktvOfficialLogo className={className} />;
  }

  // Ahsan TV
  if (id.includes('ahsan') || name.includes('ahsan tv')) {
    return <AhsanTvOfficialLogo className={className} />;
  }

  // Banten TV
  if (id.includes('banten') || name.includes('banten tv')) {
    return <BantenTvOfficialLogo className={className} />;
  }

  // DAAI TV
  if (id.includes('daai') || name.includes('daai tv')) {
    return <DaaiTvOfficialLogo className={className} />;
  }

  // BTV
  if (id.includes('btv') || name === 'btv') {
    return <BtvOfficialLogo className={className} />;
  }

  // DW News
  if (id.includes('dw_') || name.includes('dw news') || name.includes('deutsche welle')) {
    return <DwOfficialLogo className={className} />;
  }

  // France 24
  if (id.includes('france24') || name.includes('france 24')) {
    return <France24OfficialLogo className={className} />;
  }

  // NHK World
  if (id.includes('nhk') || name.includes('nhk world')) {
    return <NhkWorldOfficialLogo className={className} />;
  }

  // Generic Broadcaster SVG Logo
  return (
    <GenericChannelBadgeLogo
      name={channel.name || 'TV'}
      country={channel.country || 'TV'}
      className={className}
    />
  );
};
