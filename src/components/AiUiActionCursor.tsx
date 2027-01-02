import React, { useEffect, useRef, useState } from 'react';

export interface AiTimeframeSwitchTask {
  id: number;
  targetGranularity: number;
  targetLabel: string;
  displayLabel: string;
  isDark: boolean;
  openTimeframeModal: () => void;
  selectGranularityAndClose: (granularity: number) => void;
  onDone: () => void;
}

interface AiUiActionCursorProps {
  task: AiTimeframeSwitchTask | null;
}

function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function getVisibleRect(selector: string): DOMRect | null {
  if (typeof document === 'undefined') return null;
  const el = document.querySelector(selector) as HTMLElement | null;
  if (!el) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < 4 || rect.height < 4) return null;
  return rect;
}

function getTimeframeTriggerRect(): { rect: DOMRect; el: HTMLElement | null } | null {
  const selectors = ['#wheel_timeframe_selector', '#btn_header_timeframe_selector'];
  for (const sel of selectors) {
    const el = document.querySelector(sel) as HTMLElement | null;
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (rect.width >= 4 && rect.height >= 4 && rect.bottom > 0 && rect.top < window.innerHeight) {
      return { rect, el };
    }
  }
  return null;
}

/**
 * Full-viewport overlay cursor that animates the MasterFX AI pointer gliding out
 * of the chart canvas to press the timeframe trigger button, open TimeframeModal,
 * move to the requested timeframe option, click it, and return seamlessly.
 */
export const AiUiActionCursor: React.FC<AiUiActionCursorProps> = ({ task }) => {
  const [cursor, setCursor] = useState<{
    x: number;
    y: number;
    alpha: number;
    label: string;
    clicking: boolean;
    rippleKey: number;
    angleDeg: number;
  } | null>(null);

  const rafRef = useRef<number | null>(null);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const cleanup = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    };

    if (!task) {
      setCursor(null);
      return cleanup;
    }

    let cancelled = false;
    let rippleCounter = 1;

    const schedule = (fn: () => void, delayMs: number) => {
      const id = window.setTimeout(() => {
        if (!cancelled) fn();
      }, delayMs);
      timersRef.current.push(id);
    };

    const animateMove = (
      fromX: number,
      fromY: number,
      toX: number,
      toY: number,
      durationMs: number,
      label: string,
      onComplete: () => void,
      fadeIn = false
    ) => {
      const start = performance.now();
      const angleDeg =
        (Math.atan2(toY - fromY, toX - fromX) * 180) / Math.PI * 0.08 - 10;

      const step = (now: number) => {
        if (cancelled) return;
        const t = Math.min(1, (now - start) / Math.max(1, durationMs));
        const e = easeInOutCubic(t);
        setCursor({
          x: fromX + (toX - fromX) * e,
          y: fromY + (toY - fromY) * e,
          alpha: fadeIn ? Math.min(1, t * 3.2) : 1,
          label,
          clicking: false,
          rippleKey: rippleCounter,
          angleDeg,
        });
        if (t < 1) {
          rafRef.current = requestAnimationFrame(step);
        } else {
          rafRef.current = null;
          onComplete();
        }
      };
      rafRef.current = requestAnimationFrame(step);
    };

    const pulseElement = (el: HTMLElement | null) => {
      if (!el) return;
      const prevOutline = el.style.outline;
      const prevOutlineOffset = el.style.outlineOffset;
      const prevBorderRadius = el.style.borderRadius;
      el.style.outline = '2px solid #ea580c';
      el.style.outlineOffset = '2px';
      if (!prevBorderRadius) el.style.borderRadius = '12px';
      schedule(() => {
        el.style.outline = prevOutline;
        el.style.outlineOffset = prevOutlineOffset;
        el.style.borderRadius = prevBorderRadius;
      }, 340);
    };

    const startX = window.innerWidth * 0.52;
    const startY = window.innerHeight * 0.42;
    const triggerHit = getTimeframeTriggerRect();
    const triggerX = triggerHit ? triggerHit.rect.left + triggerHit.rect.width / 2 : window.innerWidth * 0.2;
    const triggerY = triggerHit ? triggerHit.rect.top + triggerHit.rect.height / 2 : window.innerHeight - 96;

    // 1. Glide out of chart to the timeframe button
    animateMove(
      startX,
      startY,
      triggerX,
      triggerY,
      540,
      'Buka Timeframe',
      () => {
        if (cancelled) return;
        // 2. Click ripple on timeframe button & actually open TimeframeModal
        rippleCounter++;
        setCursor({
          x: triggerX,
          y: triggerY,
          alpha: 1,
          label: 'Buka Timeframe',
          clicking: true,
          rippleKey: rippleCounter,
          angleDeg: -10,
        });
        pulseElement(triggerHit?.el || null);

        schedule(() => {
          task.openTimeframeModal();

          // 3. Wait for TimeframeModal spring animation to settle, then glide to target button
          const attemptLocateTarget = (triesLeft: number) => {
            if (cancelled) return;
            const targetSel = `#btn_timeframe_${task.targetLabel}`;
            const targetRect = getVisibleRect(targetSel);
            const targetEl = document.querySelector(targetSel) as HTMLElement | null;

            if (!targetRect && triesLeft > 0) {
              schedule(() => attemptLocateTarget(triesLeft - 1), 90);
              return;
            }

            if (!targetRect) {
              // Fallback: still apply the timeframe cleanly
              task.selectGranularityAndClose(task.targetGranularity);
              setCursor(null);
              task.onDone();
              return;
            }

            const toX = targetRect.left + targetRect.width / 2;
            const toY = targetRect.top + targetRect.height / 2;

            // 4. Glide across the timeframe sheet to the target TF button
            animateMove(
              triggerX,
              triggerY,
              toX,
              toY,
              520,
              `Pilih ${task.targetLabel.toUpperCase()}`,
              () => {
                if (cancelled) return;
                // 5. Click ripple + pulse on target TF option, then select & close
                rippleCounter++;
                setCursor({
                  x: toX,
                  y: toY,
                  alpha: 1,
                  label: `Pilih ${task.targetLabel.toUpperCase()}`,
                  clicking: true,
                  rippleKey: rippleCounter,
                  angleDeg: -10,
                });
                pulseElement(targetEl);

                schedule(() => {
                  task.selectGranularityAndClose(task.targetGranularity);
                  // 6. Gentle fade out right as chart switches
                  setCursor((prev) => (prev ? { ...prev, alpha: 0, clicking: false } : null));
                  schedule(() => {
                    setCursor(null);
                    task.onDone();
                  }, 210);
                }, 280);
              }
            );
          };

          schedule(() => attemptLocateTarget(8), 380);
        }, 200);
      },
      true
    );

    return cleanup;
  }, [task]);

  if (!task || !cursor) return null;

  const isDark = task.isDark;
  const accent = '#ea580c';
  const pillText = cursor.label ? `AI · ${cursor.label}` : 'AI';
  const flipLeft = cursor.x + 150 > (typeof window !== 'undefined' ? window.innerWidth : 400);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[140] overflow-hidden select-none"
    >
      <div
        style={{
          transform: `translate3d(${cursor.x}px, ${cursor.y}px, 0)`,
          opacity: cursor.alpha,
          transition: 'opacity 180ms ease-out',
        }}
        className="absolute top-0 left-0 will-change-transform"
      >
        {/* Soft outer glow halo around tip */}
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 w-12 h-12 rounded-full"
          style={{
            background: `radial-gradient(circle, ${accent}99 0%, ${accent}33 45%, rgba(0,0,0,0) 72%)`,
          }}
        />

        {/* Animated click ripple ring */}
        {cursor.clicking && (
          <span
            key={cursor.rippleKey}
            className="absolute -translate-x-1/2 -translate-y-1/2 w-11 h-11 rounded-full border-2 border-[#ea580c] animate-ping"
          />
        )}

        {/* Crisp glowing tip dot */}
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 w-2 h-2 rounded-full bg-white"
          style={{
            boxShadow: `0 0 12px ${accent}, 0 0 4px ${accent}`,
          }}
        />

        {/* Directional AI pointer arrow matching MasterFxChart canvas cursor */}
        <svg
          width="18"
          height="18"
          viewBox="0 0 16 16"
          style={{
            transform: `translate(6px, 6px) rotate(${cursor.angleDeg}deg) scale(${cursor.clicking ? 0.86 : 1})`,
            transition: 'transform 120ms ease-out',
            filter: `drop-shadow(0 0 6px ${accent}bb)`,
          }}
          className="absolute top-0 left-0"
        >
          <path
            d="M1 1 L14 6.5 L8.4 8.6 L6.2 14.5 Z"
            fill={isDark ? '#f8fafc' : '#131722'}
            stroke={accent}
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
        </svg>

        {/* Compact AI badge pill */}
        <div
          style={{
            left: flipLeft ? 'auto' : '22px',
            right: flipLeft ? '16px' : 'auto',
            top: '20px',
            borderColor: accent,
            boxShadow: `0 0 12px ${accent}55`,
          }}
          className={`absolute h-[22px] px-2.5 rounded-full border flex items-center whitespace-nowrap text-[10px] font-bold tracking-tight ${
            isDark
              ? 'bg-[#0f172a]/92 text-[#f8fafc]'
              : 'bg-white/95 text-[#131722]'
          }`}
        >
          {pillText}
        </div>
      </div>
    </div>
  );
};
