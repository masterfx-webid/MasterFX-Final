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
    paused?: boolean;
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
    let isPaused = false;
    let pausedAtMs = 0;
    let resumeTimerId: number | null = null;
    const activePointerIds = new Set<number>();
    let activeTouches = 0;

    // Pause-aware timer queue so step delays freeze while the user holds the screen
    const pendingTasks: Array<{
      fn: () => void;
      remainingMs: number;
      startedAtMs: number;
      timerId: number | null;
    }> = [];
    const activeMoveShifts: Array<(pausedDelta: number) => void> = [];

    const setPausedState = (nextPaused: boolean) => {
      if (cancelled || isPaused === nextPaused) return;
      isPaused = nextPaused;
      if (isPaused) {
        pausedAtMs = performance.now();
        for (const item of pendingTasks) {
          if (item.timerId !== null) {
            window.clearTimeout(item.timerId);
            item.timerId = null;
            item.remainingMs = Math.max(0, item.remainingMs - (pausedAtMs - item.startedAtMs));
          }
        }
        setCursor((prev) => (prev ? { ...prev, paused: true, clicking: false } : null));
      } else {
        const delta = Math.max(0, performance.now() - pausedAtMs);
        pausedAtMs = 0;
        for (const shift of activeMoveShifts) shift(delta);
        const now = performance.now();
        for (const item of pendingTasks) {
          if (item.timerId === null) {
            item.startedAtMs = now;
            item.timerId = window.setTimeout(() => {
              const idx = pendingTasks.indexOf(item);
              if (idx >= 0) pendingTasks.splice(idx, 1);
              if (!cancelled && !isPaused) item.fn();
            }, Math.max(0, item.remainingMs));
          }
        }
        setCursor((prev) => (prev ? { ...prev, paused: false } : null));
      }
    };

    const handleGlobalPressStart = (e: PointerEvent) => {
      activePointerIds.add(e.pointerId);
      if (resumeTimerId !== null) {
        window.clearTimeout(resumeTimerId);
        resumeTimerId = null;
      }
      setPausedState(true);
    };

    const handleGlobalPressEnd = (e: PointerEvent) => {
      activePointerIds.delete(e.pointerId);
      if (activePointerIds.size > 0 || activeTouches > 0) return;
      if (resumeTimerId !== null) window.clearTimeout(resumeTimerId);
      resumeTimerId = window.setTimeout(() => {
        resumeTimerId = null;
        if (!cancelled && activePointerIds.size === 0 && activeTouches === 0) {
          setPausedState(false);
        }
      }, 300);
    };

    const handleGlobalTouchStart = (e: TouchEvent) => {
      activeTouches = e.touches.length;
      if (resumeTimerId !== null) {
        window.clearTimeout(resumeTimerId);
        resumeTimerId = null;
      }
      setPausedState(true);
    };

    const handleGlobalTouchEnd = (e: TouchEvent) => {
      activeTouches = e.touches.length;
      if (activeTouches > 0 || activePointerIds.size > 0) return;
      if (resumeTimerId !== null) window.clearTimeout(resumeTimerId);
      resumeTimerId = window.setTimeout(() => {
        resumeTimerId = null;
        if (!cancelled && activePointerIds.size === 0 && activeTouches === 0) {
          setPausedState(false);
        }
      }, 300);
    };

    window.addEventListener('pointerdown', handleGlobalPressStart, { capture: true, passive: true });
    window.addEventListener('pointerup', handleGlobalPressEnd, { capture: true, passive: true });
    window.addEventListener('pointercancel', handleGlobalPressEnd, { capture: true, passive: true });
    window.addEventListener('touchstart', handleGlobalTouchStart, { capture: true, passive: true });
    window.addEventListener('touchend', handleGlobalTouchEnd, { capture: true, passive: true });
    window.addEventListener('touchcancel', handleGlobalTouchEnd, { capture: true, passive: true });

    const schedule = (fn: () => void, delayMs: number) => {
      const entry: {
        fn: () => void;
        remainingMs: number;
        startedAtMs: number;
        timerId: number | null;
      } = {
        fn,
        remainingMs: Math.max(0, delayMs),
        startedAtMs: performance.now(),
        timerId: null,
      };
      pendingTasks.push(entry);
      if (!isPaused) {
        entry.timerId = window.setTimeout(() => {
          const idx = pendingTasks.indexOf(entry);
          if (idx >= 0) pendingTasks.splice(idx, 1);
          if (!cancelled) entry.fn();
        }, entry.remainingMs);
        timersRef.current.push(entry.timerId);
      }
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
      let start = performance.now();
      const angleDeg =
        ((Math.atan2(toY - fromY, toX - fromX) * 180) / Math.PI) * 0.08 - 10;

      const shiftStart = (delta: number) => {
        start += delta;
      };
      activeMoveShifts.push(shiftStart);

      const step = (now: number) => {
        if (cancelled) return;
        if (isPaused) {
          rafRef.current = requestAnimationFrame(step);
          return;
        }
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
          paused: false,
        });
        if (t < 1) {
          rafRef.current = requestAnimationFrame(step);
        } else {
          rafRef.current = null;
          const idx = activeMoveShifts.indexOf(shiftStart);
          if (idx >= 0) activeMoveShifts.splice(idx, 1);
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
          paused: false,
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
                  paused: false,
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

    return () => {
      cancelled = true;
      if (resumeTimerId !== null) window.clearTimeout(resumeTimerId);
      for (const item of pendingTasks) {
        if (item.timerId !== null) window.clearTimeout(item.timerId);
      }
      pendingTasks.length = 0;
      activeMoveShifts.length = 0;
      window.removeEventListener('pointerdown', handleGlobalPressStart, { capture: true });
      window.removeEventListener('pointerup', handleGlobalPressEnd, { capture: true });
      window.removeEventListener('pointercancel', handleGlobalPressEnd, { capture: true });
      window.removeEventListener('touchstart', handleGlobalTouchStart, { capture: true });
      window.removeEventListener('touchend', handleGlobalTouchEnd, { capture: true });
      window.removeEventListener('touchcancel', handleGlobalTouchEnd, { capture: true });
      cleanup();
    };
  }, [task]);

  if (!task || !cursor) return null;

  const isDark = task.isDark;
  const accent = cursor.paused ? '#f59e0b' : '#ea580c';
  const pillText = cursor.paused ? 'AI · Dijeda' : cursor.label ? `AI · ${cursor.label}` : 'AI';
  const flipLeft = cursor.x + 150 > (typeof window !== 'undefined' ? window.innerWidth : 400);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[140] overflow-hidden select-none"
    >
      <div
        style={{
          transform: `translate3d(${cursor.x}px, ${cursor.y}px, 0)`,
          opacity: cursor.paused ? Math.max(0.55, cursor.alpha * 0.85) : cursor.alpha,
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
