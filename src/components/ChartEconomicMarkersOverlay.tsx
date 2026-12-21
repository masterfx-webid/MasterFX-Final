import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { IChartApi, UTCTimestamp } from 'lightweight-charts';
import { Candle, CalendarImpactFilter, EconomicEvent, SymbolInfo } from '../types';
import { matchesImpactFilter, matchesPair } from '../services/economicCalendarService';
import { CountryFlagIcon } from './CountryFlagIcon';

export interface PositionedChartEvent {
  event: EconomicEvent;
  x: number;
}

export interface ChartEconomicMarkerCluster {
  key: string;
  x: number;
  events: EconomicEvent[];
}

/**
 * Pure helper to group nearby positioned economic events into non-overlapping chart markers.
 */
export function clusterChartEconomicEvents(
  items: PositionedChartEvent[],
  plotWidth: number,
  clusterDistancePx: number = 28
): ChartEconomicMarkerCluster[] {
  if (!items || items.length === 0 || plotWidth <= 32) return [];

  // Keep a generous offscreen buffer before clustering so markers do not jump
  // or shift their cluster midpoint when sibling events cross the viewport edge.
  const sorted = [...items]
    .filter((it) => Number.isFinite(it.x) && it.x >= -150 && it.x <= plotWidth + 150)
    .sort((a, b) => a.x - b.x || a.event.timestamp - b.event.timestamp);

  if (sorted.length === 0) return [];

  const groups: Array<{ sumX: number; anchorX: number; events: EconomicEvent[] }> = [];

  for (const item of sorted) {
    const last = groups[groups.length - 1];
    if (last && Math.abs(item.x - last.anchorX) <= clusterDistancePx) {
      last.events.push(item.event);
      last.sumX += item.x;
    } else {
      groups.push({
        sumX: item.x,
        anchorX: item.x,
        events: [item.event],
      });
    }
  }

  return groups
    .map((g) => {
      const avgX = g.sumX / g.events.length;
      const orderedEvents = [...g.events].sort((a, b) => a.timestamp - b.timestamp);
      return {
        key: orderedEvents.map((e) => e.id).join('|'),
        x: avgX,
        events: orderedEvents,
      };
    })
    .filter((c) => c.x >= -18 && c.x <= plotWidth + 18);
}

interface ChartEconomicMarkersOverlayProps {
  chartRef: React.RefObject<IChartApi | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  candles: Candle[];
  sanitizedCandlesRef?: React.RefObject<Array<{ time: number }>>;
  chartVersion?: number;
  recomputeRef?: React.MutableRefObject<(() => void) | null>;
  granularity: number;
  priceScaleWidth: number;
  symbolInfo: SymbolInfo;
  events: EconomicEvent[];
  impactFilter: CalendarImpactFilter;
  isDarkTheme: boolean;
  isHidden?: boolean;
  selectedMarkerKey?: string | null;
  showVerticalLine?: boolean;
  verticalLineStyle?: 'dotted' | 'dashed' | 'solid';
  verticalLineColor?: string;
  bottomOffset?: number;
  onSelectCluster: (events: EconomicEvent[], markerKey: string) => void;
}

export const ChartEconomicMarkersOverlay: React.FC<ChartEconomicMarkersOverlayProps> = React.memo(
  ({
    chartRef,
    containerRef,
    candles,
    sanitizedCandlesRef,
    chartVersion = 0,
    recomputeRef,
    granularity,
    priceScaleWidth,
    symbolInfo,
    events,
    impactFilter,
    isDarkTheme,
    isHidden = false,
    selectedMarkerKey = null,
    showVerticalLine = true,
    verticalLineStyle = 'dotted',
    verticalLineColor = '#ea580c',
    bottomOffset = 0,
    onSelectCluster,
  }) => {
    const [clusters, setClusters] = useState<ChartEconomicMarkerCluster[]>([]);
    const [plotWidth, setPlotWidth] = useState<number>(0);

    const filteredEvents = useMemo(() => {
      if (!events || events.length === 0) return [];
      return events.filter(
        (ev) =>
          matchesPair(ev, symbolInfo.code) &&
          matchesImpactFilter(ev, impactFilter) &&
          Number.isFinite(ev.timestamp)
      );
    }, [events, symbolInfo.code, impactFilter]);

    const filteredEventsRef = useRef(filteredEvents);
    filteredEventsRef.current = filteredEvents;
    const candlesRef = useRef(candles);
    candlesRef.current = candles;
    const granularityRef = useRef(granularity);
    granularityRef.current = granularity;
    const priceScaleWidthRef = useRef(priceScaleWidth);
    priceScaleWidthRef.current = priceScaleWidth;
    const isHiddenRef = useRef(isHidden);
    isHiddenRef.current = isHidden;

    const rafIdRef = useRef<number | null>(null);

    const recomputeClusters = useCallback(() => {
      const container = containerRef.current;
      const chart = chartRef.current;
      const sanitized = sanitizedCandlesRef?.current;
      const activeCandles =
        sanitized && sanitized.length > 0 ? sanitized : candlesRef.current;
      const evs = filteredEventsRef.current;

      if (
        !container ||
        !chart ||
        isHiddenRef.current ||
        !activeCandles ||
        activeCandles.length === 0 ||
        evs.length === 0
      ) {
        setClusters((prev) => (prev.length === 0 ? prev : []));
        return;
      }

      const totalW = container.clientWidth || 0;
      const nextPlotWidth = Math.max(0, totalW - (priceScaleWidthRef.current || 74));
      setPlotWidth((prev) => (prev === nextPlotWidth ? prev : nextPlotWidth));

      if (nextPlotWidth <= 36) {
        setClusters((prev) => (prev.length === 0 ? prev : []));
        return;
      }

      try {
        const timeScale = chart.timeScale();
        const gran = Math.max(1, granularityRef.current || 300);

        // Compute affine linear projection once per frame so pan/zoom doesn't call options() or timeToCoordinate() per event
        let affineI0: number | null = null;
        let affineX0 = 0;
        let barSpacing = 8;
        try {
          const vr = (timeScale as any).getVisibleLogicalRange?.();
          if (vr && typeof vr.from === 'number' && typeof vr.to === 'number' && vr.to - vr.from >= 1) {
            const i0 = Math.floor(vr.from + (vr.to - vr.from) * 0.2);
            const i1 = Math.floor(vr.from + (vr.to - vr.from) * 0.8);
            if (i1 > i0) {
              const x0 = timeScale.logicalToCoordinate(i0 as any);
              const x1 = timeScale.logicalToCoordinate(i1 as any);
              if (typeof x0 === 'number' && Number.isFinite(x0) && typeof x1 === 'number' && Number.isFinite(x1)) {
                const bs = (x1 - x0) / (i1 - i0);
                if (Math.abs(bs) > 0.05) {
                  affineI0 = i0;
                  affineX0 = x0;
                  barSpacing = bs;
                }
              }
            }
          }
        } catch {
          // fallback below
        }

        const getCoordAtIndex = (idx: number): number | null => {
          if (affineI0 !== null) {
            return affineX0 + (idx - affineI0) * barSpacing;
          }
          const c = activeCandles[idx];
          if (!c) return null;
          const logical = timeScale.logicalToCoordinate(idx as any);
          if (typeof logical === 'number' && Number.isFinite(logical)) return logical;
          const direct = timeScale.timeToCoordinate(c.time as UTCTimestamp);
          if (typeof direct === 'number' && Number.isFinite(direct)) return direct;
          return null;
        };

        if (affineI0 === null) {
          barSpacing = Number((timeScale.options() as any)?.barSpacing) || 8;
          if (activeCandles.length >= 2) {
            const lastIdx = activeCandles.length - 1;
            const x1 = getCoordAtIndex(lastIdx);
            const x0 = getCoordAtIndex(lastIdx - 1);
            if (x1 !== null && x0 !== null && Math.abs(x1 - x0) > 0.05) {
              barSpacing = Math.abs(x1 - x0);
            }
          }
        }

        const firstCandle = activeCandles[0];
        const lastCandle = activeCandles[activeCandles.length - 1];
        const positioned: PositionedChartEvent[] = [];

        for (let i = 0; i < evs.length; i++) {
          const ev = evs[i];
          const ts = ev.timestamp;
          let x: number | null = null;

          if (ts < firstCandle.time) {
            const diffBars = (firstCandle.time - ts) / gran;
            if (diffBars <= 48) {
              const firstX = getCoordAtIndex(0);
              if (firstX !== null) {
                x = firstX - diffBars * barSpacing;
              }
            }
          } else if (ts > lastCandle.time) {
            const diffBars = (ts - lastCandle.time) / gran;
            // Project upcoming events into future right-margin whitespace
            if (diffBars <= 500) {
              const lastX = getCoordAtIndex(activeCandles.length - 1);
              if (lastX !== null) {
                x = lastX + diffBars * barSpacing;
              }
            }
          } else {
            // Binary search largest candle with time <= ts
            let lo = 0;
            let hi = activeCandles.length - 1;
            let bestIdx = 0;
            while (lo <= hi) {
              const mid = (lo + hi) >> 1;
              if (activeCandles[mid].time <= ts) {
                bestIdx = mid;
                lo = mid + 1;
              } else {
                hi = mid - 1;
              }
            }

            const c1 = activeCandles[bestIdx];
            const x1 = getCoordAtIndex(bestIdx);
            if (x1 !== null) {
              if (c1.time === ts || bestIdx >= activeCandles.length - 1) {
                x = x1;
              } else {
                const c2 = activeCandles[bestIdx + 1];
                const dt = c2.time - c1.time;
                if (dt > 0 && dt <= Math.max(gran * 2, 7200)) {
                  const x2 = getCoordAtIndex(bestIdx + 1);
                  if (x2 !== null) {
                    const frac = Math.max(0, Math.min(1, (ts - c1.time) / dt));
                    x = x1 + frac * (x2 - x1);
                  } else {
                    x = x1;
                  }
                } else {
                  x = x1;
                }
              }
            }
          }

          if (x !== null && Number.isFinite(x) && x >= -150 && x <= nextPlotWidth + 150) {
            positioned.push({ event: ev, x });
          }
        }

        const nextClusters = clusterChartEconomicEvents(positioned, nextPlotWidth, 28);
        setClusters((prev) => {
          if (
            prev.length === nextClusters.length &&
            prev.every(
              (p, idx) =>
                p.key === nextClusters[idx].key &&
                Math.abs(p.x - nextClusters[idx].x) < 0.08
            )
          ) {
            return prev;
          }
          return nextClusters;
        });
      } catch {
        // Ignore transient chart disposal states
      }
    }, [chartRef, containerRef, sanitizedCandlesRef]);

    const scheduleRecompute = useCallback(() => {
      if (rafIdRef.current !== null) return;
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        recomputeClusters();
      });
    }, [recomputeClusters]);

    // Expose recompute trigger directly to parent chart scroll/resize/data handlers
    useEffect(() => {
      if (!recomputeRef) return;
      recomputeRef.current = scheduleRecompute;
      return () => {
        if (recomputeRef.current === scheduleRecompute) {
          recomputeRef.current = null;
        }
      };
    }, [recomputeRef, scheduleRecompute]);

    useEffect(() => {
      recomputeClusters();
    }, [
      recomputeClusters,
      filteredEvents,
      candles,
      granularity,
      priceScaleWidth,
      isHidden,
      chartVersion,
    ]);

    useEffect(() => {
      const chart = chartRef.current;
      const container = containerRef.current;
      if (!chart || !container) return;

      const timeScale = chart.timeScale();
      const handleRangeChange = () => scheduleRecompute();
      try {
        timeScale.subscribeVisibleLogicalRangeChange(handleRangeChange);
        timeScale.subscribeVisibleTimeRangeChange(handleRangeChange);
      } catch {
        // ignore if chart already disposed
      }

      let resizeObserver: ResizeObserver | null = null;
      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => scheduleRecompute());
        resizeObserver.observe(container);
      }

      // Immediately sync once subscribed
      scheduleRecompute();

      return () => {
        try {
          timeScale.unsubscribeVisibleLogicalRangeChange(handleRangeChange);
          timeScale.unsubscribeVisibleTimeRangeChange(handleRangeChange);
        } catch {
          // ignore if chart already disposed
        }
        resizeObserver?.disconnect();
        if (rafIdRef.current !== null) {
          cancelAnimationFrame(rafIdRef.current);
          rafIdRef.current = null;
        }
      };
    }, [chartRef, containerRef, scheduleRecompute, chartVersion]);

    if (isHidden || clusters.length === 0 || plotWidth <= 36) {
      return null;
    }

    return (
      <div
        id="chart_economic_markers_layer"
        className="absolute top-0 left-0 bottom-0 pointer-events-none overflow-hidden z-[26] select-none"
        style={{ width: `${plotWidth}px` }}
      >
        {clusters.map((cluster) => {
          const isCluster = cluster.events.length > 1;
          const firstEvent = cluster.events[0];
          const isSelected = selectedMarkerKey === cluster.key;
          const markerBottom = bottomOffset > 0 ? bottomOffset + 30 : 30;
          const verticalLineBottom = markerBottom + 22;
          const titleText = isCluster
            ? `${cluster.events.length} Rilis Ekonomi (${firstEvent.currency})`
            : `${firstEvent.currency}: ${firstEvent.title}`;

          return (
            <React.Fragment key={cluster.key}>
              {showVerticalLine && (
                <div
                  aria-hidden="true"
                  className="absolute top-0 w-0 pointer-events-none -translate-x-1/2"
                  style={{
                    left: `${cluster.x}px`,
                    bottom: `${verticalLineBottom}px`,
                    borderLeftWidth: isSelected ? '1.5px' : '1px',
                    borderLeftStyle: verticalLineStyle,
                    borderLeftColor: verticalLineColor,
                    opacity: isSelected ? 0.92 : 0.52,
                  }}
                />
              )}
              <button
                type="button"
                data-chart-event-marker={cluster.key}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectCluster(cluster.events, cluster.key);
                }}
                title={titleText}
                aria-label={titleText}
                style={{
                  left: `${cluster.x}px`,
                  bottom: `${markerBottom}px`,
                }}
                className={`pointer-events-auto absolute -translate-x-1/2 h-[22px] min-w-[24px] px-1 rounded-md flex items-center justify-center cursor-pointer transition-colors active:scale-90 fintech-chip ${
                  isSelected
                    ? 'text-[#ea580c] dark:text-[#fb923c]'
                    : ''
                }`}
              >
                {isCluster ? (
                  <span className="font-mono-num text-[11px] font-black leading-none">
                    {cluster.events.length}
                  </span>
                ) : (
                  <CountryFlagIcon country={firstEvent.country} size={13} className="border-0" />
                )}
              </button>
            </React.Fragment>
          );
        })}
      </div>
    );
  }
);

ChartEconomicMarkersOverlay.displayName = 'ChartEconomicMarkersOverlay';
