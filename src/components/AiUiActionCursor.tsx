import React, { useEffect, useRef, useState } from 'react';

export interface AiTimeframeSwitchTask {
  kind?: 'timeframe';
  id: number;
  targetGranularity: number;
  targetLabel: string;
  displayLabel: string;
  isDark: boolean;
  openTimeframeModal: () => void;
  selectGranularityAndClose: (granularity: number) => void;
  onDone: () => void;
}

export interface AiToolPickTask {
  kind: 'pick_drawing_tool';
  id: number;
  toolId: string;
  toolLabel: string;
  categoryId: string;
  isDark: boolean;
  openDrawingToolsModal: () => void;
  closeDrawingToolsModal: () => void;
  onDone: () => void;
}

export interface AiToolEditTask {
  kind: 'edit_drawing_tool';
  id: number;
  strokeId: string;
  toolLabel: string;
  preferredTab?: 'style' | 'text' | 'coordinates' | 'inputs';
  isDark: boolean;
  selectStrokeOnChart?: () => void;
  newLabelText?: string;
  onApplyChanges?: () => void;
  openSettingsModal: () => void;
  confirmSettingsModal: () => void;
  onDone: () => void;
}

export type AiUiActionTask = AiTimeframeSwitchTask | AiToolPickTask | AiToolEditTask;

interface AiUiActionCursorProps {
  task: AiUiActionTask | null;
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

function getFirstVisibleHit(selectors: string[]): { rect: DOMRect; el: HTMLElement | null } | null {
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
 * of the chart canvas to press UI controls (Timeframe menu, Drawing Tools menu,
 * or Edit Alat Gambar settings modal) — with automatic pause-on-touch and resume-on-release.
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

    const clickAt = (x: number, y: number, label: string, el: HTMLElement | null, afterClick: () => void, holdMs = 240) => {
      rippleCounter++;
      setCursor({
        x,
        y,
        alpha: 1,
        label,
        clicking: true,
        rippleKey: rippleCounter,
        angleDeg: -10,
        paused: false,
      });
      pulseElement(el);
      schedule(afterClick, holdMs);
    };

    const finishWithFade = (onFinish: () => void) => {
      setCursor((prev) => (prev ? { ...prev, alpha: 0, clicking: false } : null));
      schedule(() => {
        setCursor(null);
        onFinish();
      }, 190);
    };

    const startX = window.innerWidth * 0.52;
    const startY = window.innerHeight * 0.42;

    if (task.kind === 'pick_drawing_tool') {
      const triggerHit = getFirstVisibleHit(['#btn_bottom_pen_tool']);
      const triggerX = triggerHit ? triggerHit.rect.left + triggerHit.rect.width / 2 : window.innerWidth * 0.48;
      const triggerY = triggerHit ? triggerHit.rect.top + triggerHit.rect.height / 2 : window.innerHeight - 96;
      const shortToolName = task.toolLabel.length > 18 ? `${task.toolLabel.slice(0, 17)}…` : task.toolLabel;

      // 1. Glide out of chart to the Drawing Tools button in BottomBar
      animateMove(
        startX,
        startY,
        triggerX,
        triggerY,
        460,
        'Menu Alat Gambar',
        () => {
          if (cancelled) return;
          clickAt(
            triggerX,
            triggerY,
            'Menu Alat Gambar',
            triggerHit?.el || null,
            () => {
              task.openDrawingToolsModal();

              // 2. Locate category tab button & click it so the exact tool appears
              let scrolledCat = false;
              const attemptCategory = (triesLeft: number) => {
                if (cancelled) return;
                const catSel = `#btn_draw_cat_${task.categoryId}`;
                const catEl = document.querySelector(catSel) as HTMLElement | null;
                if (catEl && !scrolledCat) {
                  scrolledCat = true;
                  try {
                    catEl.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'instant' as ScrollBehavior });
                  } catch {}
                }
                const catRect = getVisibleRect(catSel);
                if (!catRect && triesLeft > 0) {
                  schedule(() => attemptCategory(triesLeft - 1), 85);
                  return;
                }

                let scrolledTool = false;
                const locateAndClickTool = (fromX: number, fromY: number, toolTriesLeft: number) => {
                  if (cancelled) return;
                  const toolSel = `#btn_draw_tool_${task.toolId}`;
                  const toolEl = document.querySelector(toolSel) as HTMLElement | null;
                  if (toolEl && !scrolledTool) {
                    scrolledTool = true;
                    try {
                      toolEl.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' as ScrollBehavior });
                    } catch {}
                  }
                  const toolRect = getVisibleRect(toolSel);
                  if (!toolRect && toolTriesLeft > 0) {
                    schedule(() => locateAndClickTool(fromX, fromY, toolTriesLeft - 1), 85);
                    return;
                  }
                  if (!toolRect) {
                    task.closeDrawingToolsModal();
                    finishWithFade(task.onDone);
                    return;
                  }
                  const toX = toolRect.left + toolRect.width / 2;
                  const toY = toolRect.top + toolRect.height / 2;
                  animateMove(
                    fromX,
                    fromY,
                    toX,
                    toY,
                    500,
                    `Pilih ${shortToolName}`,
                    () => {
                      if (cancelled) return;
                      clickAt(
                        toX,
                        toY,
                        shortToolName,
                        toolEl,
                        () => {
                          task.closeDrawingToolsModal();
                          finishWithFade(task.onDone);
                        },
                        300
                      );
                    }
                  );
                };

                if (catRect && catEl) {
                  const cx = catRect.left + catRect.width / 2;
                  const cy = catRect.top + catRect.height / 2;
                  animateMove(
                    triggerX,
                    triggerY,
                    cx,
                    cy,
                    400,
                    'Kategori Alat',
                    () => {
                      if (cancelled) return;
                      clickAt(
                        cx,
                        cy,
                        'Kategori Alat',
                        catEl,
                        () => {
                          catEl.click();
                          schedule(() => locateAndClickTool(cx, cy, 10), 220);
                        },
                        200
                      );
                    }
                  );
                } else {
                  locateAndClickTool(triggerX, triggerY, 10);
                }
              };

              schedule(() => attemptCategory(10), 340);
            },
            180
          );
        },
        true
      );
    } else if (task.kind === 'edit_drawing_tool') {
      const shortToolName = task.toolLabel.length > 16 ? `${task.toolLabel.slice(0, 15)}…` : task.toolLabel;
      const targetTabId = task.preferredTab || 'style';

      const setTextareaValueNative = (textarea: HTMLTextAreaElement, value: string) => {
        const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
        if (setter) {
          setter.call(textarea, value);
        } else {
          textarea.value = value;
        }
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
      };

      const goToConfirm = (fromX: number, fromY: number) => {
        const okSel = '#btn_drawing_settings_ok';
        const okEl = document.querySelector(okSel) as HTMLElement | null;
        const okRect = getVisibleRect(okSel);
        if (!okRect) {
          task.onApplyChanges?.();
          task.confirmSettingsModal();
          finishWithFade(task.onDone);
          return;
        }
        const ox = okRect.left + okRect.width / 2;
        const oy = okRect.top + okRect.height / 2;
        animateMove(
          fromX,
          fromY,
          ox,
          oy,
          420,
          'Terapkan Edit',
          () => {
            if (cancelled) return;
            clickAt(
              ox,
              oy,
              'Terapkan Edit',
              okEl,
              () => {
                task.onApplyChanges?.();
                task.confirmSettingsModal();
                finishWithFade(task.onDone);
              },
              220
            );
          }
        );
      };

      const maybeTypeLabelText = (fromX: number, fromY: number) => {
        if (cancelled) return;
        if (task.newLabelText === undefined) {
          schedule(() => goToConfirm(fromX, fromY), 240);
          return;
        }
        const targetText = task.newLabelText;
        const attemptTextarea = (triesLeft: number) => {
          if (cancelled) return;
          const textSel = '#input_drawing_settings_text';
          const textEl = document.querySelector(textSel) as HTMLTextAreaElement | null;
          const textRect = getVisibleRect(textSel);
          if ((!textEl || !textRect) && triesLeft > 0) {
            schedule(() => attemptTextarea(triesLeft - 1), 85);
            return;
          }
          if (!textEl || !textRect) {
            schedule(() => goToConfirm(fromX, fromY), 220);
            return;
          }
          const ix = textRect.left + Math.min(textRect.width * 0.5, 110);
          const iy = textRect.top + textRect.height / 2;
          animateMove(
            fromX,
            fromY,
            ix,
            iy,
            380,
            'Ketik Label',
            () => {
              if (cancelled) return;
              clickAt(
                ix,
                iy,
                'Ketik Label',
                textEl,
                () => {
                  try {
                    textEl.focus();
                  } catch {}
                  setTextareaValueNative(textEl, '');
                  let charIdx = 0;
                  const typeNextChar = () => {
                    if (cancelled) return;
                    charIdx += 1;
                    setTextareaValueNative(textEl, targetText.slice(0, charIdx));
                    if (charIdx < targetText.length) {
                      schedule(typeNextChar, 45);
                    } else {
                      schedule(() => goToConfirm(ix, iy), 240);
                    }
                  };
                  if (targetText.length === 0) {
                    schedule(() => goToConfirm(ix, iy), 200);
                  } else {
                    schedule(typeNextChar, 60);
                  }
                },
                140
              );
            }
          );
        };
        attemptTextarea(8);
      };

      const attemptTab = (fromX: number, fromY: number, triesLeft: number) => {
        if (cancelled) return;
        const tabSel = `#btn_drawing_settings_tab_${targetTabId}`;
        const tabEl = document.querySelector(tabSel) as HTMLElement | null;
        const tabRect = getVisibleRect(tabSel);
        if (!tabRect && triesLeft > 0) {
          schedule(() => attemptTab(fromX, fromY, triesLeft - 1), 85);
          return;
        }
        if (tabRect && tabEl) {
          const tx = tabRect.left + tabRect.width / 2;
          const ty = tabRect.top + tabRect.height / 2;
          animateMove(
            fromX,
            fromY,
            tx,
            ty,
            400,
            `Edit ${shortToolName}`,
            () => {
              if (cancelled) return;
              clickAt(
                tx,
                ty,
                `Edit ${shortToolName}`,
                tabEl,
                () => {
                  tabEl.click();
                  schedule(() => maybeTypeLabelText(tx, ty), 220);
                },
                180
              );
            }
          );
        } else {
          maybeTypeLabelText(fromX, fromY);
        }
      };

      // 1. Select the stroke on the chart first so the real floating toolbar pops up
      if (task.selectStrokeOnChart) {
        task.selectStrokeOnChart();
        schedule(() => {
          if (cancelled) return;
          const gearSel = '#btn_drawing_toolbar_settings';
          const gearEl = document.querySelector(gearSel) as HTMLElement | null;
          const gearRect = getVisibleRect(gearSel);
          if (gearEl && gearRect) {
            const gx = gearRect.left + gearRect.width / 2;
            const gy = gearRect.top + gearRect.height / 2;
            animateMove(
              startX,
              startY,
              gx,
              gy,
              420,
              'Pengaturan Alat',
              () => {
                if (cancelled) return;
                clickAt(
                  gx,
                  gy,
                  'Pengaturan Alat',
                  gearEl,
                  () => {
                    gearEl.click();
                    schedule(() => attemptTab(gx, gy, 10), 280);
                  },
                  190
                );
              },
              true
            );
          } else {
            // Fallback for tools without the inline settings button in floating toolbar (e.g. angle snap / pitchfork)
            task.openSettingsModal();
            schedule(() => attemptTab(startX, startY, 10), 260);
          }
        }, 260);
      } else {
        task.openSettingsModal();
        schedule(() => attemptTab(startX, startY, 10), 260);
      }
    } else {
      // Default: 'timeframe' switch animation
      const triggerHit = getFirstVisibleHit(['#wheel_timeframe_selector', '#btn_header_timeframe_selector']);
      const triggerX = triggerHit ? triggerHit.rect.left + triggerHit.rect.width / 2 : window.innerWidth * 0.2;
      const triggerY = triggerHit ? triggerHit.rect.top + triggerHit.rect.height / 2 : window.innerHeight - 96;

      // 1. Glide smoothly out of chart to the timeframe button
      animateMove(
        startX,
        startY,
        triggerX,
        triggerY,
        580,
        'Menu Timeframe',
        () => {
          if (cancelled) return;
          clickAt(
            triggerX,
            triggerY,
            'Menu Timeframe',
            triggerHit?.el || null,
            () => {
              task.openTimeframeModal();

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
                  task.selectGranularityAndClose(task.targetGranularity);
                  setCursor(null);
                  task.onDone();
                  return;
                }

                const toX = targetRect.left + targetRect.width / 2;
                const toY = targetRect.top + targetRect.height / 2;

                animateMove(
                  triggerX,
                  triggerY,
                  toX,
                  toY,
                  580,
                  `Analisa ${task.targetLabel.toUpperCase()}`,
                  () => {
                    if (cancelled) return;
                    clickAt(
                      toX,
                      toY,
                      `TF ${task.targetLabel.toUpperCase()}`,
                      targetEl,
                      () => {
                        task.selectGranularityAndClose(task.targetGranularity);
                        finishWithFade(task.onDone);
                      },
                      340
                    );
                  }
                );
              };

              schedule(() => attemptLocateTarget(10), 420);
            },
            240
          );
        },
        true
      );
    }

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
      className="pointer-events-none fixed inset-0 z-[260] overflow-hidden select-none"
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
