import React, { useEffect, useRef, useState } from 'react';
import { IChartApi, ITimeScaleApi } from 'lightweight-charts';
import { Candle } from '../types';
import {
  formatCrosshairDateTime,
  formatTickMark,
  getTimezoneOffsetSeconds,
} from '../utils/formatters';

export interface FloatingTimeAxisOverlayProps {
  chartRef: React.MutableRefObject<IChartApi | null>;
  containerRef: React.MutableRefObject<HTMLDivElement | null>;
  sanitizedCandlesRef: React.MutableRefObject<Candle[]>;
  candlesLength: number;
  granularity: number;
  timezone: string;
  priceScaleWidth: number;
  bottomOffset: number;
  isDarkTheme: boolean;
  chartVersion: number;
  getTimeScaleAffine: (
    timeScale: ITimeScaleApi<any> | null
  ) => { i0: number; x0: number; barSpacing: number } | null;
  syncCrosshairRef?: React.MutableRefObject<
    ((point: { x: number; time: number } | null) => void) | null
  >;
}

interface CandidateTick {
  x: number;
  time: number;
  weight: number;
  tickMarkType: number;
}

const AXIS_HEIGHT = 26;

function computeTickWeight(
  ts: number,
  prevTs: number | null,
  granularity: number,
  timezone: string
): { weight: number; tickMarkType: number } {
  const offset = getTimezoneOffsetSeconds(ts, timezone);
  const localTs = ts + offset;
  const d = new Date(localTs * 1000);

  if (prevTs !== null) {
    const prevOffset = getTimezoneOffsetSeconds(prevTs, timezone);
    const prevD = new Date((prevTs + prevOffset) * 1000);

    if (d.getUTCFullYear() !== prevD.getUTCFullYear()) {
      return { weight: 60, tickMarkType: 0 };
    }
    if (d.getUTCMonth() !== prevD.getUTCMonth()) {
      return { weight: 50, tickMarkType: 1 };
    }
    if (d.getUTCDate() !== prevD.getUTCDate()) {
      return { weight: 40, tickMarkType: 2 };
    }
  }

  const secOfDay = ((localTs % 86400) + 86400) % 86400;
  const prevSecOfDay =
    prevTs !== null
      ? (((prevTs + getTimezoneOffsetSeconds(prevTs, timezone)) % 86400) + 86400) % 86400
      : null;

  const crossesStep = (step: number): boolean => {
    if (secOfDay % step === 0) return true;
    if (prevSecOfDay === null || granularity >= step) return false;
    return Math.floor(secOfDay / step) !== Math.floor(prevSecOfDay / step);
  };

  if (granularity >= 86400) {
    // Daily+ bars: prioritize Mondays / 15th / weekly cadence
    const dayOfWeek = d.getUTCDay();
    if (dayOfWeek === 1) return { weight: 30, tickMarkType: 2 };
    if (d.getUTCDate() % 5 === 0) return { weight: 22, tickMarkType: 2 };
    return { weight: 10, tickMarkType: 2 };
  }

  if (crossesStep(28800)) return { weight: 34, tickMarkType: 3 }; // 8h
  if (crossesStep(14400)) return { weight: 32, tickMarkType: 3 }; // 4h
  if (crossesStep(7200)) return { weight: 30, tickMarkType: 3 }; // 2h
  if (crossesStep(3600)) return { weight: 28, tickMarkType: 3 }; // 1h
  if (crossesStep(1800)) return { weight: 24, tickMarkType: 3 }; // 30m
  if (crossesStep(900)) return { weight: 20, tickMarkType: 3 }; // 15m
  if (crossesStep(600)) return { weight: 16, tickMarkType: 3 }; // 10m
  if (crossesStep(300)) return { weight: 12, tickMarkType: 3 }; // 5m
  if (crossesStep(60)) return { weight: 8, tickMarkType: 3 }; // 1m

  if (granularity < 60) {
    if (crossesStep(30)) return { weight: 6, tickMarkType: 4 };
    if (crossesStep(15)) return { weight: 5, tickMarkType: 4 };
    if (crossesStep(10)) return { weight: 4, tickMarkType: 4 };
    if (crossesStep(5)) return { weight: 3, tickMarkType: 4 };
    return { weight: 1, tickMarkType: 4 };
  }

  return { weight: 2, tickMarkType: 3 };
}

export const FloatingTimeAxisOverlay: React.FC<FloatingTimeAxisOverlayProps> = React.memo(
  ({
    chartRef,
    containerRef,
    sanitizedCandlesRef,
    candlesLength,
    granularity,
    timezone,
    priceScaleWidth,
    bottomOffset,
    isDarkTheme,
    chartVersion,
    getTimeScaleAffine,
    syncCrosshairRef,
  }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const crosshairBadgeRef = useRef<HTMLDivElement | null>(null);
    const [plotWidth, setPlotWidth] = useState<number>(0);

    const propsRef = useRef({
      granularity,
      timezone,
      priceScaleWidth,
      isDarkTheme,
      bottomOffset,
    });
    propsRef.current = {
      granularity,
      timezone,
      priceScaleWidth,
      isDarkTheme,
      bottomOffset,
    };

    const drawRef = useRef<() => void>(() => {});

    drawRef.current = () => {
      const canvas = canvasRef.current;
      const chart = chartRef.current;
      const container = containerRef.current;
      if (!canvas || !chart || !container) return;

      const totalW = container.clientWidth;
      const nextPlotW = Math.max(0, Math.round(totalW - propsRef.current.priceScaleWidth));
      if (nextPlotW <= 20) return;

      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 3) : 1;
      const targetPixelW = Math.round(nextPlotW * dpr);
      const targetPixelH = Math.round(AXIS_HEIGHT * dpr);

      if (canvas.width !== targetPixelW || canvas.height !== targetPixelH) {
        canvas.width = targetPixelW;
        canvas.height = targetPixelH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, nextPlotW, AXIS_HEIGHT);

      const candles = sanitizedCandlesRef.current;
      if (!candles || candles.length === 0) {
        ctx.restore();
        return;
      }

      let timeScale: ITimeScaleApi<any> | null = null;
      try {
        timeScale = chart.timeScale();
      } catch {
        ctx.restore();
        return;
      }
      const affine = getTimeScaleAffine(timeScale);
      if (!affine || !Number.isFinite(affine.barSpacing) || affine.barSpacing <= 0) {
        ctx.restore();
        return;
      }

      const { i0, x0, barSpacing } = affine;
      const { granularity: gran, timezone: tz, isDarkTheme: dark } = propsRef.current;

      const leftLogical = Math.floor(i0 + (0 - x0) / barSpacing) - 1;
      const rightLogical = Math.ceil(i0 + (nextPlotW - x0) / barSpacing) + 1;

      // Never iterate absurdly far if barSpacing is tiny
      const span = Math.max(1, rightLogical - leftLogical);
      const stepLogical = span > 2500 ? Math.ceil(span / 1200) : 1;

      const firstTime = candles[0].time;
      const lastIdx = candles.length - 1;
      const lastTime = candles[lastIdx].time;

      const getTimeAtLogical = (idx: number): number => {
        if (idx < 0) return firstTime + idx * gran;
        if (idx <= lastIdx) return candles[idx].time;
        return lastTime + (idx - lastIdx) * gran;
      };

      const candidates: CandidateTick[] = [];
      let prevTime: number | null =
        leftLogical - stepLogical >= 0 && leftLogical - stepLogical <= lastIdx
          ? candles[leftLogical - stepLogical].time
          : getTimeAtLogical(leftLogical - stepLogical);

      for (let idx = leftLogical; idx <= rightLogical; idx += stepLogical) {
        const x = x0 + (idx - i0) * barSpacing;
        const ts = getTimeAtLogical(idx);
        if (x >= 22 && x <= nextPlotW - 22 && Number.isFinite(ts)) {
          const { weight, tickMarkType } = computeTickWeight(ts, prevTime, gran, tz);
          candidates.push({ x, time: ts, weight, tickMarkType });
        }
        prevTime = ts;
      }

      // Highest priority weight first; ties broken from right-to-left (anchored near live candle)
      candidates.sort((a, b) => {
        if (b.weight !== a.weight) return b.weight - a.weight;
        return b.x - a.x;
      });

      const textColor = dark ? '#ded6c5' : '#544d42';

      ctx.font =
        '500 10.5px "Plus Jakarta Sans", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const accepted: Array<{ x: number; halfW: number; label: string }> = [];
      const minPaddingPx = 22;

      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        const label = formatTickMark(c.time, c.tickMarkType, tz, gran);
        if (!label) continue;
        const labelW = ctx.measureText(label).width;
        const halfW = labelW / 2;

        if (c.x - halfW < 6 || c.x + halfW > nextPlotW - 6) continue;

        let collides = false;
        for (let j = 0; j < accepted.length; j++) {
          const other = accepted[j];
          if (Math.abs(c.x - other.x) < halfW + other.halfW + minPaddingPx) {
            collides = true;
            break;
          }
        }
        if (collides) continue;

        accepted.push({ x: c.x, halfW, label });
      }

      accepted.sort((a, b) => a.x - b.x);

      ctx.fillStyle = textColor;

      for (let i = 0; i < accepted.length; i++) {
        const item = accepted[i];
        const y = AXIS_HEIGHT / 2 + 1;
        ctx.fillText(item.label, item.x, y);
      }

      ctx.restore();
    };

    // Expose imperative crosshair badge updater for native crosshair move
    useEffect(() => {
      if (!syncCrosshairRef) return;
      syncCrosshairRef.current = (point: { x: number; time: number } | null) => {
        const badge = crosshairBadgeRef.current;
        if (!badge) return;
        if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.time)) {
          badge.style.display = 'none';
          return;
        }
        const { timezone: tz, granularity: gran, priceScaleWidth: pw } = propsRef.current;
        const containerW = containerRef.current?.clientWidth ?? 0;
        const maxDrawW = Math.max(0, containerW - pw);
        if (maxDrawW <= 20) {
          badge.style.display = 'none';
          return;
        }
        badge.textContent = formatCrosshairDateTime(Math.round(point.time), tz, gran < 60);
        badge.style.display = 'flex';
        const half = (badge.offsetWidth || 120) / 2 + 2;
        const clampedX = Math.max(half, Math.min(Math.max(half, maxDrawW - half), point.x));
        badge.style.left = `${Math.round(clampedX)}px`;
      };
      return () => {
        syncCrosshairRef.current = null;
      };
    }, [syncCrosshairRef, containerRef]);

    useEffect(() => {
      if (bottomOffset <= 0) return;

      const container = containerRef.current;
      const chart = chartRef.current;
      let rafId: number | null = null;

      const scheduleDraw = () => {
        if (rafId !== null) return;
        rafId = requestAnimationFrame(() => {
          rafId = null;
          drawRef.current();
        });
      };

      const updatePlotWidth = () => {
        if (!container) return;
        const nextW = Math.max(0, Math.round(container.clientWidth - priceScaleWidth));
        setPlotWidth((prev) => (prev === nextW ? prev : nextW));
        scheduleDraw();
      };

      updatePlotWidth();

      let ro: ResizeObserver | null = null;
      if (container && typeof ResizeObserver !== 'undefined') {
        ro = new ResizeObserver(updatePlotWidth);
        ro.observe(container);
      }

      const onRangeChange = () => scheduleDraw();
      if (chart) {
        try {
          chart.timeScale().subscribeVisibleLogicalRangeChange(onRangeChange);
          chart.timeScale().subscribeVisibleTimeRangeChange(onRangeChange);
        } catch {
          // ignore if chart disposed
        }
      }

      return () => {
        ro?.disconnect();
        if (chart) {
          try {
            chart.timeScale().unsubscribeVisibleLogicalRangeChange(onRangeChange);
            chart.timeScale().unsubscribeVisibleTimeRangeChange(onRangeChange);
          } catch {
            // ignore
          }
        }
        if (rafId !== null) {
          cancelAnimationFrame(rafId);
        }
      };
    }, [
      bottomOffset,
      chartRef,
      containerRef,
      priceScaleWidth,
      candlesLength,
      granularity,
      timezone,
      isDarkTheme,
      chartVersion,
    ]);

    if (bottomOffset <= 0 || plotWidth <= 20) return null;

    return (
      <div
        id="chart_floating_time_axis"
        className="absolute left-0 z-[28] h-[26px] pointer-events-none select-none overflow-hidden bg-transparent"
        style={{
          bottom: `${bottomOffset}px`,
          width: `${plotWidth}px`,
        }}
      >
        <canvas
          ref={canvasRef}
          className="block w-full h-full pointer-events-none select-none"
        />
        <div
          ref={crosshairBadgeRef}
          id="floating_native_crosshair_time_badge"
          className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-10 pointer-events-none items-center justify-center px-2 h-[22px] font-mono text-[9.5px] font-bold tracking-tight text-[#faf7ef] bg-[#121110] border border-[#f5f2eb]/20 rounded-md whitespace-nowrap select-none"
          style={{ display: 'none', left: '0px' }}
        />
      </div>
    );
  }
);

FloatingTimeAxisOverlay.displayName = 'FloatingTimeAxisOverlay';
