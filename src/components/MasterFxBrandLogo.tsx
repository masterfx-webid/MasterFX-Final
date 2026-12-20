import React from 'react';

interface MasterFxBrandLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  rounded?: 'none' | 'xs' | 'sm' | 'md' | 'lg' | 'full';
  showBg?: boolean;
  bg?: string;
  primaryColor?: string;
  accentColor?: string;
  tight?: boolean;
  variant?: 'mark' | 'horizontal';
}

export const MasterFxBrandLogo: React.FC<MasterFxBrandLogoProps> = ({
  size = 'md',
  className = '',
  rounded = 'md',
  showBg = true,
  bg = '#faf7ef',
  primaryColor = '#121110',
  accentColor = '#ea580c',
  tight = false,
  variant = 'mark',
}) => {
  const sizeMap = {
    xs: 'w-5 h-5',
    sm: 'w-6 h-6',
    md: 'w-7 h-7 sm:w-8 sm:h-8',
    lg: 'w-10 h-10',
    xl: tight ? 'w-[60px] h-[34px] sm:w-16 sm:h-[36px]' : 'w-14 h-14 sm:w-16 sm:h-16',
  };

  const roundedMap = {
    none: 'rounded-none',
    xs: 'rounded-md',
    sm: 'rounded-md',
    md: 'rounded-lg',
    lg: 'rounded-xl',
    full: 'rounded-full',
  };

  const sizeClass = sizeMap[size] || sizeMap.md;
  const roundedClass = showBg ? roundedMap[rounded] || roundedMap.md : '';
  const containerClasses = showBg
    ? `relative inline-flex items-center justify-center shrink-0 overflow-hidden border border-[#ded6c5] dark:border-[#302b26] ${sizeClass} ${roundedClass} ${className}`
    : `relative inline-flex items-center justify-center shrink-0 ${sizeClass} ${className}`;

  const markElement = (
    <div
      className={containerClasses}
      style={showBg ? { backgroundColor: bg } : undefined}
    >
      <svg
        viewBox={tight ? '68 154 376 204' : '0 0 512 512'}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full block select-none"
      >
        {/* Clean institutional warm light surface background */}
        {showBg && <rect width="512" height="512" fill={bg} />}

        <g id="mfx-brand">
          {/* 1. M Left Vertical Stem */}
          <rect x="76" y="166" width="43" height="180" fill={primaryColor} />

          {/* 2. M Center V Shape */}
          <path
            d="
              M 118 166
              L 174 232
              L 230 166
              L 230 248
              L 174 314
              L 118 248
              Z"
            fill={primaryColor}
          />

          {/* 3. F Vertical Stem (Upper section) */}
          <rect x="229" y="166" width="43" height="69" fill={primaryColor} />

          {/* 4. F Top Horizontal Bar */}
          <polygon
            points="229,166 378,166 352,208 229,208"
            fill={primaryColor}
          />

          {/* 5. F Vertical Stem (Lower section with angled cut) */}
          <polygon
            points="229,277 272,277 272,304 229,346"
            fill={primaryColor}
          />

          {/* 6. F Middle Institutional Orange Arrow Bar */}
          <polygon
            points="229,234 302,234 322,256 302,278 229,278"
            fill={accentColor}
          />

          {/* 7. Letter X (Institutional Signal Orange) */}
          <polygon
            points="
              388,166
              436,166
              387,256
              436,346
              388,346
              357,301
              326,346
              278,346
            "
            fill={accentColor}
          />
        </g>
      </svg>
    </div>
  );

  if (variant === 'horizontal') {
    return (
      <div className="inline-flex items-center gap-2.5">
        {markElement}
        <span className="font-sans font-black text-lg tracking-tight text-[#121110] dark:text-[#f5f2eb] uppercase">
          MasterFX
        </span>
      </div>
    );
  }

  return markElement;
};
