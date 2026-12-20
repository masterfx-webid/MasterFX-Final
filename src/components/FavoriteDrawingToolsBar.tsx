import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { GripHorizontal, GripVertical } from 'lucide-react';
import {
  DRAWING_FAVORITES_SYNC_EVENT,
  DrawingToolItem,
  FAVORITE_BAR_ORIENTATION_STORAGE_KEY,
  FavoriteToolbarOrientation,
  loadFavoriteBarOrientation,
  renderDrawingToolIcon,
} from './DrawingToolsBottomModal';
import { BTN_ACTIVE_FINTECH } from '../utils/buttonStyles';

interface FavoriteDrawingToolsBarProps {
  favoriteTools: DrawingToolItem[];
  activeToolId: string;
  isPenMode: boolean;
  isDarkTheme: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  priceScaleWidth: number;
  bottomOverlayInset?: number;
  topClearancePx?: number;
  onSelectTool: (tool: DrawingToolItem) => void;
  onDisablePenMode: () => void;
}

const POSITION_STORAGE_KEY = 'masterfx_favorite_drawing_bar_pos_v1';
const TIME_SCALE_CLEARANCE_PX = 36;
const TOP_HUD_CLEARANCE_PX = 66;

interface ToolbarPosition {
  x: number;
  y: number;
}

function loadSavedPosition(): ToolbarPosition | null {
  try {
    const raw = localStorage.getItem(POSITION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.x === 'number' &&
      Number.isFinite(parsed.x) &&
      typeof parsed.y === 'number' &&
      Number.isFinite(parsed.y)
    ) {
      return { x: parsed.x, y: parsed.y };
    }
    return null;
  } catch {
    return null;
  }
}

function savePosition(pos: ToolbarPosition): void {
  try {
    localStorage.setItem(POSITION_STORAGE_KEY, JSON.stringify(pos));
  } catch {}
}

export const FavoriteDrawingToolsBar: React.FC<FavoriteDrawingToolsBarProps> = ({
  favoriteTools,
  activeToolId,
  isPenMode,
  isDarkTheme,
  containerRef,
  priceScaleWidth,
  bottomOverlayInset = 0,
  topClearancePx,
  onSelectTool,
  onDisablePenMode,
}) => {
  const barRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<ToolbarPosition | null>(() => loadSavedPosition());
  const [orientation, setOrientation] = useState<FavoriteToolbarOrientation>(() =>
    loadFavoriteBarOrientation()
  );

  const isVertical = orientation === 'vertical';
  const bottomScaleBoundary =
    (bottomOverlayInset > 0 ? bottomOverlayInset : 0) + TIME_SCALE_CLEARANCE_PX;
  const effectiveTopClearance = Math.max(TOP_HUD_CLEARANCE_PX, topClearancePx ?? 0);

  const clampPosition = useCallback(
    (rawX: number, rawY: number): ToolbarPosition => {
      const container = containerRef.current;
      const bar = barRef.current;
      const containerW = container?.clientWidth || window.innerWidth || 360;
      const containerH = container?.clientHeight || window.innerHeight || 480;
      const fallbackW = isVertical ? 48 : 210;
      const fallbackH = isVertical ? 210 : 48;
      const barW = bar?.offsetWidth || fallbackW;
      const barH = bar?.offsetHeight || fallbackH;
      const safeRightMargin = Math.max(priceScaleWidth, 64) + 8;

      const minX = 8;
      const maxX = Math.max(minX, containerW - safeRightMargin - barW);
      // Hard ceiling on maxY so bottom edge of toolbar NEVER penetrates the bottom time scale
      const hardBottomLimitY = Math.max(8, containerH - bottomScaleBoundary - barH);
      const minY = Math.min(effectiveTopClearance, hardBottomLimitY);
      const maxY = Math.max(minY, hardBottomLimitY);

      return {
        x: Math.round(Math.min(maxX, Math.max(minX, rawX))),
        y: Math.round(Math.min(maxY, Math.max(minY, rawY))),
      };
    },
    [bottomScaleBoundary, containerRef, effectiveTopClearance, isVertical, priceScaleWidth]
  );

  const hasCustomPosition = Boolean(position);

  useEffect(() => {
    const syncOrientation = () => {
      setOrientation(loadFavoriteBarOrientation());
    };
    const handleStorage = (e: StorageEvent) => {
      if (e.key === FAVORITE_BAR_ORIENTATION_STORAGE_KEY) {
        syncOrientation();
      }
    };
    window.addEventListener(DRAWING_FAVORITES_SYNC_EVENT, syncOrientation);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(DRAWING_FAVORITES_SYNC_EVENT, syncOrientation);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  // Re-clamp immediately after orientation or layout dimension changes without visual flicker
  useLayoutEffect(() => {
    if (!hasCustomPosition) return;
    setPosition((prev) => {
      if (!prev) return prev;
      const clamped = clampPosition(prev.x, prev.y);
      if (clamped.x === prev.x && clamped.y === prev.y) return prev;
      savePosition(clamped);
      return clamped;
    });
  }, [clampPosition, orientation, favoriteTools.length, priceScaleWidth, bottomScaleBoundary, hasCustomPosition]);

  // Keep custom position strictly above the bottom time scale and inside visible chart plot area
  useEffect(() => {
    if (!hasCustomPosition) return;
    const handleClamp = () => {
      setPosition((prev) => {
        if (!prev) return prev;
        const clamped = clampPosition(prev.x, prev.y);
        if (clamped.x === prev.x && clamped.y === prev.y) return prev;
        savePosition(clamped);
        return clamped;
      });
    };

    handleClamp();
    const rafId = requestAnimationFrame(handleClamp);
    window.addEventListener('resize', handleClamp);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => handleClamp());
      if (containerRef.current) ro.observe(containerRef.current);
      if (barRef.current) ro.observe(barRef.current);
    }

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', handleClamp);
      ro?.disconnect();
    };
  }, [clampPosition, containerRef, orientation, favoriteTools.length, priceScaleWidth, bottomScaleBoundary, hasCustomPosition]);

  const handleGripPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    e.preventDefault();

    const container = containerRef.current;
    const bar = barRef.current;
    if (!container || !bar) return;

    const containerRect = container.getBoundingClientRect();
    const barRect = bar.getBoundingClientRect();
    const initialX = barRect.left - containerRect.left;
    const initialY = barRect.top - containerRect.top;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const pointerId = e.pointerId;
    let latestPos = clampPosition(initialX, initialY);

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const nextX = initialX + (ev.clientX - startClientX);
      const nextY = initialY + (ev.clientY - startClientY);
      latestPos = clampPosition(nextX, nextY);
      setPosition(latestPos);
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      savePosition(latestPos);
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  if (favoriteTools.length === 0) return null;

  const containerW = containerRef.current?.clientWidth;
  const containerH = containerRef.current?.clientHeight;
  const maxBarWidthStyle = containerW
    ? `${Math.max(isVertical ? 56 : 140, containerW - Math.max(priceScaleWidth, 64) - 16)}px`
    : `calc(100% - ${Math.max(priceScaleWidth, 64) + 16}px)`;
  const maxBarHeightStyle = containerH
    ? `${Math.max(120, containerH - effectiveTopClearance - bottomScaleBoundary)}px`
    : `calc(100% - ${effectiveTopClearance + bottomScaleBoundary}px)`;

  const clampedPosition = position ? clampPosition(position.x, position.y) : null;

  return (
    <div
      ref={barRef}
      id="favorite_drawing_tools_bar"
      data-orientation={orientation}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      style={{
        ...(clampedPosition
          ? { left: `${clampedPosition.x}px`, top: `${clampedPosition.y}px` }
          : { left: '8px', bottom: `${bottomScaleBoundary}px` }),
        maxWidth: maxBarWidthStyle,
        ...(isVertical ? { maxHeight: maxBarHeightStyle } : {}),
      }}
      className={`absolute z-[38] p-1.5 fintech-capsule rounded-2xl flex items-center gap-1 select-none pointer-events-auto overflow-hidden ${
        isVertical ? 'flex-col' : 'flex-row'
      }`}
    >
      <div className="absolute inset-0 pointer-events-none opacity-25 dark:opacity-10 editorial-halftone z-0" />

      {/* Drag Grip Handle */}
      <div
        role="button"
        tabIndex={0}
        aria-label="Geser toolbar favorit"
        title="Geser posisi toolbar favorit"
        onPointerDown={handleGripPointerDown}
        className={`relative z-10 shrink-0 rounded-lg fintech-pill-inactive flex items-center justify-center touch-none cursor-grab active:cursor-grabbing transition-colors ${
          isVertical ? 'w-[34px] h-[22px]' : 'h-[34px] w-[22px]'
        }`}
      >
        {isVertical ? (
          <GripHorizontal className="w-3.5 h-3.5" strokeWidth={1} />
        ) : (
          <GripVertical className="w-3.5 h-3.5" strokeWidth={1} />
        )}
      </div>

      {/* Favorite Tool Quick-Tap Buttons */}
      <div
        className={`relative z-10 flex items-center gap-1 no-scrollbar ${
          isVertical
            ? 'flex-col overflow-y-auto overflow-x-hidden min-h-0'
            : 'flex-row overflow-x-auto overflow-y-hidden min-w-0'
        }`}
      >
        {favoriteTools.map((tool) => {
          const isSelected = isPenMode && activeToolId === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              id={`btn_fav_bar_tool_${tool.id}`}
              onClick={() => {
                if (isSelected) {
                  onDisablePenMode();
                } else {
                  onSelectTool(tool);
                }
              }}
              title={
                isSelected
                  ? `${tool.label} (Aktif — ketuk untuk batal)`
                  : tool.label
              }
              aria-label={tool.label}
              aria-pressed={isSelected}
              style={
                {
                  '--tool-bg': isSelected
                    ? isDarkTheme
                      ? '#181614'
                      : '#faf7ef'
                    : isDarkTheme
                    ? '#201d1a'
                    : '#f4efe4',
                } as React.CSSProperties
              }
              className={`h-[34px] w-[34px] shrink-0 rounded-lg border flex items-center justify-center cursor-pointer transition-colors active:scale-95 ${
                isSelected
                  ? BTN_ACTIVE_FINTECH
                  : 'fintech-pill-inactive'
              }`}
            >
              {renderDrawingToolIcon(tool.id)}
            </button>
          );
        })}
      </div>
    </div>
  );
};
