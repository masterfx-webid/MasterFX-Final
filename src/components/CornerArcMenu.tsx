import React, { useState, useEffect, useRef, useCallback } from 'react';
import { NavigationTab } from '../types';
import { speechService } from '../services/speechService';
import {
  Calendar,
  Newspaper,
  Tv,
  BarChart2,
  BookOpen,
  MessageCircle,
} from 'lucide-react';

export interface CornerArcMenuProps {
  activeTab: NavigationTab;
  onSelectTab: (tab: NavigationTab) => void;
  isAutoScale?: boolean;
  isLogScale?: boolean;
  onToggleAutoScale?: () => void;
  onToggleLogScale?: () => void;
}

interface ArcItem {
  id: string;
  tab: NavigationTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
}

// Menu items arranged in order matching the curved ribbon
const ARC_ITEMS: ArcItem[] = [
  { id: 'tv', tab: 'tv', label: 'TV', icon: Tv, title: 'Live TV Finansial' },
  { id: 'news', tab: 'news', label: 'BERITA', icon: Newspaper, title: 'Berita Pasar' },
  { id: 'journal', tab: 'journal', label: 'JURNAL', icon: BookOpen, title: 'MasterFX Jurnal Trading' },
  { id: 'messages', tab: 'messages', label: 'CHAT', icon: MessageCircle, title: 'Chat & Sinyal Trader' },
  { id: 'calendar', tab: 'calendar', label: 'KALENDER', icon: Calendar, title: 'Kalender Ekonomi' },
  { id: 'chart', tab: 'chart', label: 'CHART', icon: BarChart2, title: 'Grafik Interaktif' },
];

// Geometry dimensions - Enlarged for touch ergonomics, clarity, and distinct visibility
const CONTAINER_SIZE = 188;
const R_OUTER = 174;
const R_INNER = 84;
const R_MID = 129;

const ITEM_COUNT = ARC_ITEMS.length;
const STEP_DEG = 23.0; // Angular spacing per item
const AUTO_SPEED = 0.055; // Gentle rotation speed in deg/frame (~3.3 deg/sec)
const IDLE_RESUME_DELAY_MS = 1400; // Delay before resuming auto-rotation after touch/scroll

export const CornerArcMenu: React.FC<CornerArcMenuProps> = React.memo(({
  activeTab,
  onSelectTab,
  isAutoScale = true,
  isLogScale = false,
  onToggleAutoScale,
  onToggleLogScale,
}) => {
  // Angle offset in degrees: initial angle positions TV near bottom-left and Kalender near top-right
  const [angle, setAngle] = useState<number>(-4);
  const angleRef = useRef<number>(-4);

  // Reactive theme tracking for dynamic SVG gradient & label styles
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof document !== 'undefined') {
      return document.documentElement.classList.contains('dark');
    }
    return false;
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const checkDark = () => {
      setIsDark(document.documentElement.classList.contains('dark'));
    };
    checkDark();
    const observer = new MutationObserver(checkDark);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    return () => observer.disconnect();
  }, []);

  // Interaction tracking refs
  const containerRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef<boolean>(false);
  const dragDistanceRef = useRef<number>(0);
  const lastPointerAngleRef = useRef<number>(0);
  const lastPointerTimeRef = useRef<number>(0);
  const velocityRef = useRef<number>(0);

  // Auto-rotation control
  const isAutoRotatingRef = useRef<boolean>(true);
  const isHoveredRef = useRef<boolean>(false);
  const idleTimerRef = useRef<number | null>(null);

  const triggerHaptic = useCallback(() => {
    try {
      if (typeof window !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate(8);
      }
    } catch {
      // ignore
    }
  }, []);

  const pauseAutoRotation = useCallback(() => {
    isAutoRotatingRef.current = false;
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const scheduleResumeAutoRotation = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = window.setTimeout(() => {
      isAutoRotatingRef.current = true;
      idleTimerRef.current = null;
    }, IDLE_RESUME_DELAY_MS);
  }, []);

  // Compute angle in degrees from pointer (clientX, clientY) relative to bottom-right corner (cx, cy)
  const getAngleFromClient = useCallback((clientX: number, clientY: number): number => {
    if (!containerRef.current) return 0;
    const rect = containerRef.current.getBoundingClientRect();
    const cx = rect.right;
    const cy = rect.bottom;
    const dx = cx - clientX; // positive towards left
    const dy = cy - clientY; // positive towards top
    const rad = Math.atan2(dy, dx);
    return (rad * 180) / Math.PI;
  }, []);

  // Pointer drag event handlers
  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    isDraggingRef.current = true;
    dragDistanceRef.current = 0;
    velocityRef.current = 0;
    lastPointerAngleRef.current = getAngleFromClient(e.clientX, e.clientY);
    lastPointerTimeRef.current = performance.now();
    pauseAutoRotation();

    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  }, [getAngleFromClient, pauseAutoRotation]);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;
    const currentAngle = getAngleFromClient(e.clientX, e.clientY);
    let delta = currentAngle - lastPointerAngleRef.current;

    // Normalizing boundary jumps across +/- 180 degrees
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;

    dragDistanceRef.current += Math.abs(delta);
    angleRef.current += delta;
    setAngle(angleRef.current);

    const now = performance.now();
    const dt = Math.max(1, now - lastPointerTimeRef.current);
    const instantVel = (delta / dt) * 16.6; // normalized velocity
    // Smooth velocity with low-pass filter to reject touch sensor release noise
    velocityRef.current = velocityRef.current * 0.3 + instantVel * 0.7;
    velocityRef.current = Math.max(-3.5, Math.min(3.5, velocityRef.current));
    lastPointerAngleRef.current = currentAngle;
    lastPointerTimeRef.current = now;
  }, [getAngleFromClient]);

  const handlePointerUp = useCallback((e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;

    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    scheduleResumeAutoRotation();
  }, [scheduleResumeAutoRotation]);

  // Mouse wheel scroll handler
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    e.stopPropagation();

    // Wheel delta converts directly to angular rotation
    const delta = (e.deltaY || e.deltaX) * 0.04;
    angleRef.current += delta;
    setAngle(angleRef.current);

    pauseAutoRotation();
    scheduleResumeAutoRotation();
  }, [pauseAutoRotation, scheduleResumeAutoRotation]);

  // Animation frame loop: Inertial coasting and automatic rotation when idle
  useEffect(() => {
    let animId: number;
    let lastFrameTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(32, now - lastFrameTime);
      lastFrameTime = now;

      if (!isDraggingRef.current) {
        let changed = false;

        // 1. Inertial coasting after release
        if (Math.abs(velocityRef.current) > 0.015) {
          angleRef.current += velocityRef.current;
          velocityRef.current *= 0.92; // smooth decay
          changed = true;
        } else {
          velocityRef.current = 0;
        }

        // 2. Continuous idle auto-rotation
        if (isAutoRotatingRef.current && !isHoveredRef.current) {
          const autoStep = (AUTO_SPEED * dt) / 16.6;
          angleRef.current += autoStep;
          changed = true;
        }

        if (changed) {
          setAngle(angleRef.current);
        }
      }

      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animId);
  }, []);

  const handleItemClick = (e: React.MouseEvent, item: ArcItem) => {
    e.stopPropagation();
    // Do not trigger if this was a drag gesture (> 3.5 deg movement)
    if (dragDistanceRef.current > 3.5) {
      return;
    }
    triggerHaptic();
    // Note: Do NOT stop speechService here. Mentor Trading MasterFX remains active in background.

    onSelectTab(item.tab);
  };

  // Determine which items and dividers are visible along the active angular arc [2 deg, 88 deg]
  const currentAngle = angle;
  const kMin = Math.floor((-16 - currentAngle) / STEP_DEG);
  const kMax = Math.ceil((106 - currentAngle) / STEP_DEG);

  const visibleElements: Array<{
    uniqueKey: number;
    item: ArcItem;
    deg: number;
    x: number;
    y: number;
    opacity: number;
    scale: number;
    isActive: boolean;
  }> = [];

  for (let k = kMin; k <= kMax; k++) {
    // Menu item at angle k * STEP_DEG + currentAngle
    const deg = k * STEP_DEG + currentAngle;
    if (deg >= 2 && deg <= 88) {
      const itemIndex = ((k % ITEM_COUNT) + ITEM_COUNT) % ITEM_COUNT;
      const item = ARC_ITEMS[itemIndex];

      // Coordinate from center (CONTAINER_SIZE, CONTAINER_SIZE)
      const rad = (deg * Math.PI) / 180;
      const x = CONTAINER_SIZE - R_MID * Math.cos(rad);
      const y = CONTAINER_SIZE - R_MID * Math.sin(rad);

      // Smooth fade at the edges of the visible arc
      let opacity = 1.0;
      if (deg < 12) {
        opacity = Math.max(0, (deg - 2) / 10);
      } else if (deg > 78) {
        opacity = Math.max(0, (88 - deg) / 10);
      }

      const scale = 0.88 + 0.12 * opacity;

      const isCurrentTabActive = item.tab === activeTab;

      visibleElements.push({
        uniqueKey: k,
        item,
        deg,
        x,
        y,
        opacity,
        scale,
        isActive: isCurrentTabActive,
      });
    }
  }

  return (
    <div
      ref={containerRef}
      id="corner_arc_menu_dock"
      className="fixed bottom-0 right-0 z-40 pointer-events-none select-none font-['Plus_Jakarta_Sans',sans-serif] w-[188px] h-[188px] overflow-visible"
    >
      {/* 
        Interactive SVG Curved Ribbon Track
        Captures touch/pointer drag and wheel scroll.
        Passes through any clicks inside the cutout or outside the ribbon to the underlying chart!
      */}
      <svg
        className="absolute inset-0 w-[188px] h-[188px] pointer-events-none overflow-visible"
        onWheel={handleWheel}
      >
        <defs>
          <radialGradient
            id="arcRibbonGradient"
            cx="188"
            cy="188"
            r="174"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="42%" stopColor={isDark ? '#1e222d' : '#ffffff'} stopOpacity={isDark ? '0.78' : '0.82'} />
            <stop offset="90%" stopColor={isDark ? '#1e222d' : '#f0f0f0'} stopOpacity={isDark ? '0.72' : '0.76'} />
            <stop offset="100%" stopColor={isDark ? '#131722' : '#f0f0f0'} stopOpacity={isDark ? '0.68' : '0.72'} />
          </radialGradient>
        </defs>

        {/*
          Curved Ribbon Path (Annular quarter-ring from 0 to 90 deg)
        */}
        <path
          d="M 14 188 A 174 174 0 0 1 188 14 L 188 104 A 84 84 0 0 0 104 188 Z"
          fill="url(#arcRibbonGradient)"
          stroke={isDark ? 'rgba(209,212,220,0.18)' : 'rgba(224,227,235,0.95)'}
          strokeWidth="1"
          className="pointer-events-auto cursor-grab active:cursor-grabbing transition-opacity"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onMouseEnter={() => {
            isHoveredRef.current = true;
          }}
          onMouseLeave={() => {
            isHoveredRef.current = false;
            scheduleResumeAutoRotation();
          }}
        />

        {/* Delicate decorative dashed concentric arc lines */}
        <path
          d="M 26 188 A 162 162 0 0 1 188 26"
          fill="none"
          stroke="#ea580c"
          strokeWidth="1"
          strokeDasharray="4 4"
          className="opacity-40 pointer-events-none"
        />
        <path
          d="M 94 188 A 94 94 0 0 1 188 94"
          fill="none"
          stroke="#ea580c"
          strokeWidth="1"
          strokeDasharray="4 4"
          className="opacity-25 pointer-events-none"
        />
      </svg>

      {/* 
        Dynamically Positioned Menu Items along Center Radius (R = 129px)
        No white circular frame disc behind icons!
        Icons and bold labels render cleanly on the dial ribbon with enlarged size.
      */}
      <div
        className="absolute inset-0 pointer-events-none transform-gpu overflow-visible"
        onWheel={handleWheel}
      >
        {visibleElements.map(({ uniqueKey, item, x, y, opacity, scale, isActive }) => {
          const Icon = item.icon;

          return (
            <div
              key={uniqueKey}
              style={{
                transform: `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`,
                opacity,
                willChange: 'transform, opacity',
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
              }}
              className="absolute top-0 left-0 pointer-events-auto flex flex-col items-center justify-center cursor-pointer group p-1.5 select-none"
              onClick={(e) => handleItemClick(e, item)}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              onMouseEnter={() => {
                isHoveredRef.current = true;
              }}
              onMouseLeave={() => {
                isHoveredRef.current = false;
                scheduleResumeAutoRotation();
              }}
              title={item.title}
            >
              {/* Icon sitting directly on the ribbon without any white disc background */}
              <div className="relative flex items-center justify-center active:scale-95 transition-transform duration-75">
                <Icon
                  className={`w-6 h-6 sm:w-6.5 sm:h-6.5 transition-colors ${
                    isActive
                      ? 'text-[#ea580c] dark:text-[#fb923c] scale-110'
                      : isDark
                        ? 'text-[#ea580c] group-hover:text-[#e5e5e5]'
                        : 'text-[#ea580c] group-hover:text-[#131722]'
                  }`}
                />
              </div>

              {/* Bold Monospace Label */}
              <span
                style={{
                  textRendering: 'geometricPrecision',
                  WebkitFontSmoothing: 'antialiased',
                }}
                className={`text-[10px] sm:text-[10.5px] font-mono-num font-black uppercase mt-1 tracking-wider block leading-tight text-center whitespace-nowrap transition-colors ${
                  isActive
                    ? 'text-[#ea580c] dark:text-[#fb923c] font-black'
                    : isDark
                      ? 'text-[#e5e5e5] group-hover:text-[#fb923c]'
                      : 'text-[#131722] group-hover:text-[#ea580c]'
                }`}
              >
                {item.label}
              </span>

              {/* Active Pip Indicator */}
              {isActive && (
                <span className="w-1.5 h-1.5 rounded-full bg-[#ea580c] dark:bg-[#fb923c] mt-0.5" />
              )}
            </div>
          );
        })}
      </div>

      {/*
        Scale Controls (A & L: Auto & Log)
      */}
      {activeTab === 'chart' && onToggleAutoScale && onToggleLogScale && (
        <div
          id="scale_controls_corner_hole"
          className="absolute bottom-0 right-0 w-[84px] h-[84px] pointer-events-auto z-40 select-none overflow-hidden outline-none focus:outline-none border-none ring-0 [outline:none]"
          style={{
            WebkitTapHighlightColor: 'transparent',
            outline: 'none',
          }}
        >
          <svg
            className="w-full h-full overflow-visible outline-none focus:outline-none border-none [outline:none]"
            viewBox="0 0 84 84"
            style={{
              width: '84px',
              height: '84px',
              outline: 'none',
              WebkitTapHighlightColor: 'transparent',
            }}
          >
            <defs>
              <radialGradient id="wedgeBgInactive" cx="84" cy="84" r="84" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor={isDark ? '#2a2e39' : '#ffffff'} />
                <stop offset="60%" stopColor={isDark ? '#1e222d' : '#f0f0f0'} />
                <stop offset="100%" stopColor={isDark ? '#131722' : '#f0f0f0'} />
              </radialGradient>
              <radialGradient id="wedgeBgActive" cx="84" cy="84" r="84" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#ea580c" />
                <stop offset="100%" stopColor="#ea580c" />
              </radialGradient>
            </defs>

            {/* Wedge A: Auto Scale */}
            <g
              id="btn_toggle_autoscale"
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                triggerHaptic();
                onToggleAutoScale();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchEnd={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  triggerHaptic();
                  onToggleAutoScale();
                }
              }}
              className="cursor-pointer group outline-none focus:outline-none focus:ring-0 focus-visible:outline-none [outline:none]"
              style={{
                outline: 'none',
                WebkitTapHighlightColor: 'transparent',
              }}
              title="Auto Scale (A) - Skala Harga Otomatis"
              aria-label="Toggle Auto Scale"
              aria-pressed={isAutoScale}
            >
              <path
                d="M 84 84 L 0 84 A 84 84 0 0 1 24.6 24.6 Z"
                fill={isAutoScale ? 'url(#wedgeBgActive)' : 'url(#wedgeBgInactive)'}
                stroke={isDark ? '#2a2e39' : '#e5e5e5'}
                strokeWidth="0.75"
                style={{ outline: 'none' }}
                className="transition-all duration-150 group-hover:brightness-95 group-active:brightness-90 outline-none"
              />
              <text
                x="38"
                y="58"
                textAnchor="middle"
                dominantBaseline="central"
                fill={isAutoScale ? '#ffffff' : (isDark ? '#d4d4d4' : '#131722')}
                className="font-mono text-[14px] font-black pointer-events-none select-none tracking-tight transition-colors"
              >
                A
              </text>
              <text
                x="38"
                y="71"
                textAnchor="middle"
                dominantBaseline="central"
                fill={isAutoScale ? '#ffffff' : (isDark ? '#8a8a8a' : '#737373')}
                fillOpacity={isAutoScale ? 0.95 : 0.85}
                className="font-mono-num text-[8px] font-extrabold pointer-events-none select-none tracking-wider uppercase transition-colors"
              >
                AUTO
              </text>
              {isAutoScale && (
                <circle cx="16" cy="74" r="2" fill="#ffffff" className="pointer-events-none" />
              )}
            </g>

            {/* Wedge L: Log Scale */}
            <g
              id="btn_toggle_logscale"
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                triggerHaptic();
                onToggleLogScale();
              }}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={(e) => e.stopPropagation()}
              onTouchEnd={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  triggerHaptic();
                  onToggleLogScale();
                }
              }}
              className="cursor-pointer group outline-none focus:outline-none focus:ring-0 focus-visible:outline-none [outline:none]"
              style={{
                outline: 'none',
                WebkitTapHighlightColor: 'transparent',
              }}
              title="Logarithmic Scale (L) - Skala Harga Logaritmik"
              aria-label="Toggle Logarithmic Scale"
              aria-pressed={isLogScale}
            >
              <path
                d="M 84 84 L 24.6 24.6 A 84 84 0 0 1 84 0 Z"
                fill={isLogScale ? 'url(#wedgeBgActive)' : 'url(#wedgeBgInactive)'}
                stroke={isDark ? '#2a2e39' : '#e5e5e5'}
                strokeWidth="0.75"
                style={{ outline: 'none' }}
                className="transition-all duration-150 group-hover:brightness-95 group-active:brightness-90 outline-none"
              />
              <text
                x="63"
                y="33"
                textAnchor="middle"
                dominantBaseline="central"
                fill={isLogScale ? '#ffffff' : (isDark ? '#d4d4d4' : '#131722')}
                className="font-mono text-[14px] font-black pointer-events-none select-none tracking-tight transition-colors"
              >
                L
              </text>
              <text
                x="63"
                y="46"
                textAnchor="middle"
                dominantBaseline="central"
                fill={isLogScale ? '#ffffff' : (isDark ? '#8a8a8a' : '#737373')}
                fillOpacity={isLogScale ? 0.95 : 0.85}
                className="font-mono-num text-[8px] font-extrabold pointer-events-none select-none tracking-wider uppercase transition-colors"
              >
                LOG
              </text>
              {isLogScale && (
                <circle cx="74" cy="16" r="2" fill="#ffffff" className="pointer-events-none" />
              )}
            </g>
          </svg>
        </div>
      )}
    </div>
  );
});

CornerArcMenu.displayName = 'CornerArcMenu';
