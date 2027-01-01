import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  createChart,
  CandlestickSeries,
  IChartApi,
  ISeriesApi,
  IPriceLine,
  UTCTimestamp,
  ColorType,
  CrosshairMode,
  LineStyle,
} from 'lightweight-charts';
import { ArrowDownRight, ArrowUpRight, Minus, RefreshCw } from 'lucide-react';
import { FeedExtractedSetup, FeedKeyLevel, FeedWindowBar } from '../types/feedMapping';
import { RawAiChartDrawingCommand, RawAiSandboxShapeCommand } from '../utils/aiChartDrawingEngine';
import {
  fetchIsolatedLiveBars,
  fetchIsolatedLiveQuote,
  resolveFeedSymbolInfo,
} from '../services/feedMappingService';
import { PairIcon } from './PairIcon';
import { formatPrice } from '../utils/formatters';

interface FeedMappingLiveChartProps {
  symbolCode: string;
  decimals: number;
  granularity: number;
  timeframeLabel: string;
  maxBarsWindow?: number;
  bias: 'bullish' | 'bearish' | 'neutral';
  rawCommands?: RawAiChartDrawingCommand[];
  setup?: FeedExtractedSetup | null;
  keyLevels?: FeedKeyLevel[];
  height?: number;
  interactive?: boolean;
  isDarkTheme?: boolean;
  onLivePriceUpdate?: (price: number) => void;
  className?: string;
}

type OverlayShape =
  | {
      id: string;
      type: 'box';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
      fillColor: string;
      fillOpacity: number;
      showBorder: boolean;
      midline?: boolean;
      label?: string;
      textColor?: string;
    }
  | {
      id: string;
      type: 'hline';
      x1: number;
      x2: number;
      y1: number;
      color: string;
      dashed: boolean;
      width: number;
      label?: string;
      labelAlign?: 'left' | 'center' | 'right';
    }
  | {
      id: string;
      type: 'line';
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      color: string;
      dashed: boolean;
      width: number;
      arrowEnd?: boolean;
      label?: string;
    }
  | {
      id: string;
      type: 'polyline';
      points: Array<{ x: number; y: number }>;
      closed?: boolean;
      color: string;
      fillColor?: string;
      fillOpacity?: number;
      dashed?: boolean;
      width: number;
      showBorder?: boolean;
      arrowEnd?: boolean;
    }
  | {
      id: string;
      type: 'circle';
      cx: number;
      cy: number;
      rx: number;
      ry: number;
      color: string;
      fillColor: string;
      fillOpacity: number;
      showBorder: boolean;
    }
  | {
      id: string;
      type: 'text';
      x: number;
      y: number;
      label: string;
      color: string;
      fontSize: number;
      vAlign?: 'top' | 'middle' | 'bottom';
      hAlign?: 'left' | 'center' | 'right';
    };

function normalizeHex(raw?: string): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^#[0-9a-f]{3,8}$/i.test(trimmed)) return trimmed;
  if (/^rgba?\(/i.test(trimmed)) return trimmed;
  return null;
}

function getToneHex(tone?: string, explicitColor?: string): string {
  const valid = normalizeHex(explicitColor);
  if (valid) return valid;
  switch ((tone || '').toLowerCase()) {
    case 'bull':
      return '#089981';
    case 'bear':
      return '#f23645';
    case 'gold':
      return '#ea580c';
    case 'violet':
      return '#6366f1';
    default:
      return '#3b82f6';
  }
}

function normalizeEpochSec(t?: number): number | undefined {
  if (typeof t !== 'number' || !Number.isFinite(t) || t <= 0) return undefined;
  return t > 1e12 ? Math.floor(t / 1000) : Math.floor(t);
}

const FIB_RATIOS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

export const FeedMappingLiveChart: React.FC<FeedMappingLiveChartProps> = React.memo(({
  symbolCode,
  decimals,
  granularity,
  timeframeLabel,
  bias,
  rawCommands = [],
  setup = null,
  keyLevels = [],
  height = 228,
  interactive = false,
  isDarkTheme = false,
  onLivePriceUpdate,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const barsRef = useRef<FeedWindowBar[]>([]);
  const recomputeRef = useRef<() => void>(() => {});
  const onLivePriceUpdateRef = useRef(onLivePriceUpdate);
  onLivePriceUpdateRef.current = onLivePriceUpdate;

  const [bars, setBars] = useState<FeedWindowBar[]>([]);
  const [livePrice, setLivePrice] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [overlayShapes, setOverlayShapes] = useState<OverlayShape[]>([]);
  const [dims, setDims] = useState<{ w: number; h: number }>({ w: 0, h: height });

  const symbolInfo = useMemo(() => resolveFeedSymbolInfo(symbolCode), [symbolCode]);

  // Compute earliest anchor from rawCommands so charts auto-fetch & display the entire mapping span (zero artificial cap)
  const mappingHistoryHint = useMemo(() => {
    let earliestTimeSec: number | null = null;
    let earliestNegBar = -65;

    const inspectPoint = (t?: number, b?: number) => {
      const sec = normalizeEpochSec(t);
      if (sec !== undefined) {
        earliestTimeSec = earliestTimeSec === null ? sec : Math.min(earliestTimeSec, sec);
      }
      if (typeof b === 'number' && Number.isFinite(b) && b < 0) {
        earliestNegBar = Math.min(earliestNegBar, Math.floor(b));
      }
    };

    if (Array.isArray(rawCommands)) {
      for (const cmd of rawCommands) {
        inspectPoint(cmd.time1, cmd.bar1);
        inspectPoint(cmd.time2, cmd.bar2);
        if (Array.isArray(cmd.pts)) {
          for (const pt of cmd.pts) inspectPoint(pt?.time, pt?.bar);
        }
        if (Array.isArray(cmd.shapes)) {
          for (const sh of cmd.shapes) {
            inspectPoint(sh.time, sh.bar);
            inspectPoint(sh.time1, sh.bar1);
            inspectPoint(sh.time2, sh.bar2);
            if (Array.isArray(sh.pts)) {
              for (const pt of sh.pts) inspectPoint(pt?.time, pt?.bar);
            }
          }
        }
      }
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const barsFromTime =
      earliestTimeSec !== null
        ? Math.ceil(Math.max(0, nowSec - earliestTimeSec) / Math.max(60, granularity)) + 15
        : 0;
    const barsFromOffset = Math.abs(earliestNegBar) + 18;
    const fetchLimit = Math.max(120, Math.min(1000, Math.max(barsFromTime, barsFromOffset, 180)));

    return { earliestTimeSec, earliestNegBar, fetchLimit };
  }, [granularity, rawCommands]);

  const applyAutoVisibleRange = useCallback(
    (chart: IChartApi, loadedBars: FeedWindowBar[]) => {
      if (loadedBars.length === 0) return;
      let startIdx = Math.max(0, loadedBars.length - 75);

      if (mappingHistoryHint.earliestTimeSec !== null) {
        const idxByTime = loadedBars.findIndex((b) => b.time >= mappingHistoryHint.earliestTimeSec!);
        if (idxByTime >= 0) {
          startIdx = Math.min(startIdx, Math.max(0, idxByTime - 6));
        }
      }
      if (mappingHistoryHint.earliestNegBar < 0) {
        const idxByBar = loadedBars.length - 1 + mappingHistoryHint.earliestNegBar - 6;
        startIdx = Math.min(startIdx, Math.max(0, idxByBar));
      }

      if (startIdx <= 2) {
        chart.timeScale().fitContent();
      } else {
        chart.timeScale().setVisibleLogicalRange({
          from: startIdx,
          to: loadedBars.length - 1 + 6,
        });
      }
    },
    [mappingHistoryHint]
  );

  const safeMarkerId = useMemo(
    () => `mfx-arr-${symbolCode.replace(/[^a-zA-Z0-9]/g, '')}-${height}`,
    [height, symbolCode]
  );

  // Sync native lightweight-charts price lines for setup Entry/SL/TP
  const syncPriceLines = useCallback(() => {
    const series = seriesRef.current;
    if (!series) return;
    for (const pl of priceLinesRef.current) {
      try {
        series.removePriceLine(pl);
      } catch {
        // ignore already removed line
      }
    }
    priceLinesRef.current = [];
    if (!setup) return;

    const addLine = (price: number, color: string, title: string, style: LineStyle, lineWidth: 1 | 2) => {
      if (!Number.isFinite(price) || price <= 0) return;
      try {
        const line = series.createPriceLine({
          price,
          color,
          lineWidth,
          lineStyle: style,
          axisLabelVisible: true,
          title,
        });
        priceLinesRef.current.push(line);
      } catch {
        // ignore invalid price line
      }
    };

    addLine(
      setup.entryPrice,
      '#ea580c',
      setup.orderType.replace('_', ' '),
      LineStyle.Solid,
      1
    );
    if (setup.stopLoss) {
      addLine(setup.stopLoss, '#f23645', 'SL', LineStyle.Dashed, 1);
    }
    if (setup.takeProfit) {
      addLine(setup.takeProfit, '#089981', 'TP1', LineStyle.Dashed, 1);
    }
    if (setup.takeProfit2) {
      addLine(setup.takeProfit2, '#059669', 'TP2', LineStyle.Dotted, 1);
    }
  }, [setup]);

  const recomputeOverlay = useCallback(() => {
    const chart = chartRef.current;
    const series = seriesRef.current;
    const curBars = barsRef.current;
    const el = containerRef.current;
    if (!chart || !series || !el || curBars.length === 0) {
      setOverlayShapes([]);
      return;
    }

    const width = el.clientWidth;
    const plotHeight = el.clientHeight;
    if (width <= 0 || plotHeight <= 0) return;
    setDims((prev) => (prev.w === width && prev.h === plotHeight ? prev : { w: width, h: plotHeight }));

    const plotRight = Math.max(80, width - 58);
    const timeScale = chart.timeScale();
    const firstBar = curBars[0];
    const lastBar = curBars[curBars.length - 1];
    const minPrice = Math.min(...curBars.map((b) => b.low));
    const maxPrice = Math.max(...curBars.map((b) => b.high));
    const priceSpan = Math.max(maxPrice - minPrice, Math.abs(lastBar.close) * 0.002 || 1);

    const resolveCoordX = (time?: number, barIdx?: number, fallbackRatio = 0.5): number => {
      const sec = normalizeEpochSec(time);
      if (sec !== undefined) {
        const direct = timeScale.timeToCoordinate(sec as UTCTimestamp);
        if (direct !== null && Number.isFinite(direct)) {
          return Math.max(4, Math.min(plotRight, direct));
        }
        // Linear interpolation / clamping within bounded bars
        if (sec <= firstBar.time) {
          const c = timeScale.timeToCoordinate(firstBar.time as UTCTimestamp);
          return c !== null && Number.isFinite(c) ? Math.max(4, c) : 8;
        }
        if (sec >= lastBar.time) {
          const c = timeScale.timeToCoordinate(lastBar.time as UTCTimestamp);
          const extraBars = Math.min(8, Math.max(0, (sec - lastBar.time) / Math.max(60, granularity)));
          const barW = curBars.length > 1 ? Math.max(2, (plotRight - 16) / curBars.length) : 4;
          return Math.min(plotRight, (c !== null && Number.isFinite(c) ? c : plotRight - 24) + extraBars * barW);
        }
        // Nearest bar inside window
        let nearestIdx = 0;
        let bestDiff = Infinity;
        for (let k = 0; k < curBars.length; k++) {
          const d = Math.abs(curBars[k].time - sec);
          if (d < bestDiff) {
            bestDiff = d;
            nearestIdx = k;
          }
        }
        const c = timeScale.timeToCoordinate(curBars[nearestIdx].time as UTCTimestamp);
        if (c !== null && Number.isFinite(c)) return Math.max(4, Math.min(plotRight, c));
      }
      if (typeof barIdx === 'number' && Number.isFinite(barIdx)) {
        // Negative indices are relative from the latest candle (e.g. -25 = 25 bars ago, 0 = latest)
        const rawIdx =
          barIdx <= 0
            ? curBars.length - 1 + Math.round(barIdx)
            : Math.round(barIdx) < curBars.length
              ? Math.round(barIdx)
              : curBars.length - 1;
        const clamped = Math.max(0, Math.min(curBars.length - 1, rawIdx));
        const baseCoord = timeScale.timeToCoordinate(curBars[clamped].time as UTCTimestamp);
        if (baseCoord !== null && Number.isFinite(baseCoord)) {
          if (barIdx > 0 && barIdx >= 1 && rawIdx === curBars.length - 1) {
            const barW = curBars.length > 1 ? Math.max(2, (plotRight - 16) / curBars.length) : 4;
            return Math.min(plotRight, baseCoord + Math.min(10, barIdx) * barW);
          }
          return Math.max(4, Math.min(plotRight, baseCoord));
        }
      }
      return Math.max(4, Math.min(plotRight, plotRight * fallbackRatio));
    };

    const resolveCoordY = (price: number): number | null => {
      if (!Number.isFinite(price) || price <= 0) return null;
      if (price < minPrice - priceSpan * 2 || price > maxPrice + priceSpan * 2) return null;
      const y = series.priceToCoordinate(price);
      if (y === null || !Number.isFinite(y)) return null;
      return Math.max(6, Math.min(plotHeight - 24, y));
    };

    const shapes: OverlayShape[] = [];
    const seenHlines = new Set<string>();

    const addHline = (
      id: string,
      price: number,
      color: string,
      label?: string,
      dashed = true,
      x1 = 4,
      x2 = plotRight,
      widthPx = 1.15,
      labelAlign: 'left' | 'center' | 'right' = 'left'
    ) => {
      if (!Number.isFinite(price) || price <= 0) return;
      const key = `${price.toFixed(decimals)}:${Math.round(x1 / 12)}:${Math.round(x2 / 12)}`;
      if (seenHlines.has(key)) return;
      const y = resolveCoordY(price);
      if (y === null) return;
      seenHlines.add(key);
      shapes.push({
        id,
        type: 'hline',
        x1: Math.min(x1, x2),
        x2: Math.max(Math.min(x1, x2) + 12, Math.max(x1, x2)),
        y1: y,
        color,
        dashed,
        width: widthPx,
        label,
        labelAlign,
      });
    };

    const pushSandboxShape = (sh: RawAiSandboxShapeCommand, idPrefix: string, fallbackColor: string, fallbackFill: string) => {
      const kind = String(sh.kind || '').toLowerCase();
      const strokeColor = normalizeHex(sh.color) || fallbackColor;
      const fillColor = normalizeHex(sh.fillColor) || fallbackFill || strokeColor;
      const opacity = typeof sh.fillOpacity === 'number' && Number.isFinite(sh.fillOpacity)
        ? Math.max(0.06, Math.min(0.85, sh.fillOpacity))
        : 0.16;
      const widthPx = typeof sh.width === 'number' ? Math.max(0.8, Math.min(3.5, sh.width)) : 1.2;
      const dashed = sh.style === 'dashed' || sh.style === 'dotted';
      const pts = Array.isArray(sh.pts) ? sh.pts : [];

      if (kind === 'zone' || kind === 'rect' || kind === 'box' || kind === 'rectangle') {
        const p1 = Number(sh.price1 ?? sh.price ?? pts[0]?.price ?? 0);
        const p2 = Number(sh.price2 ?? pts[1]?.price ?? (p1 ? p1 + priceSpan * 0.06 : 0));
        const y1 = resolveCoordY(p1);
        const y2 = resolveCoordY(p2);
        if (y1 === null || y2 === null) return;
        const x1 =
          sh.time1 !== undefined || sh.bar1 !== undefined || pts[0]
            ? resolveCoordX(sh.time1 ?? pts[0]?.time, sh.bar1 ?? pts[0]?.bar, 0.25)
            : plotRight * 0.25;
        const x2 =
          sh.extendRight === true
            ? plotRight
            : sh.time2 !== undefined || sh.bar2 !== undefined || pts[1]
              ? resolveCoordX(sh.time2 ?? pts[1]?.time, sh.bar2 ?? pts[1]?.bar, 0.92)
              : plotRight;
        shapes.push({
          id: `${idPrefix}_box`,
          type: 'box',
          x1: Math.min(x1, x2),
          y1: Math.min(y1, y2),
          x2: Math.max(Math.min(x1, x2) + 22, Math.max(x1, x2)),
          y2: Math.max(Math.min(y1, y2) + 8, Math.max(y1, y2)),
          color: strokeColor,
          fillColor,
          fillOpacity: opacity,
          showBorder: sh.showBorder !== false,
          midline: Boolean(sh.midline),
          label: sh.label ? String(sh.label).slice(0, 28) : undefined,
          textColor: normalizeHex(sh.textColor) || strokeColor,
        });
        return;
      }

      if (kind === 'level' || kind === 'hline') {
        const px = Number(sh.price ?? sh.price1 ?? pts[0]?.price ?? 0);
        if (px <= 0) return;
        const hasTwoX =
          pts.length >= 2 ||
          sh.time1 !== undefined ||
          sh.bar1 !== undefined ||
          sh.time2 !== undefined ||
          sh.bar2 !== undefined;
        const x1 = hasTwoX ? resolveCoordX(sh.time1 ?? pts[0]?.time, sh.bar1 ?? pts[0]?.bar, 0.1) : 4;
        const x2 =
          sh.extendRight === false && hasTwoX
            ? resolveCoordX(sh.time2 ?? pts[pts.length - 1]?.time, sh.bar2 ?? pts[pts.length - 1]?.bar, 0.92)
            : plotRight;
        addHline(
          `${idPrefix}_lv`,
          px,
          strokeColor,
          sh.label ? String(sh.label).slice(0, 24) : undefined,
          dashed,
          x1,
          x2,
          widthPx,
          sh.labelAlign || 'left'
        );
        return;
      }

      if (kind === 'line' || kind === 'segment' || kind === 'ray' || kind === 'arrow') {
        const p1 = Number(sh.price1 ?? pts[0]?.price ?? 0);
        const p2 = Number(sh.price2 ?? pts[pts.length - 1]?.price ?? p1);
        const y1 = resolveCoordY(p1);
        const y2 = resolveCoordY(p2);
        if (y1 === null || y2 === null) return;
        const x1 = resolveCoordX(sh.time1 ?? pts[0]?.time, sh.bar1 ?? pts[0]?.bar, 0.35);
        const x2 = resolveCoordX(sh.time2 ?? pts[pts.length - 1]?.time, sh.bar2 ?? pts[pts.length - 1]?.bar, 0.9);
        shapes.push({
          id: `${idPrefix}_ln`,
          type: 'line',
          x1,
          y1,
          x2,
          y2,
          color: strokeColor,
          dashed,
          width: widthPx,
          arrowEnd: kind === 'arrow' || Boolean(sh.arrowEnd),
          label: sh.label ? String(sh.label).slice(0, 20) : undefined,
        });
        return;
      }

      if (kind === 'polyline' || kind === 'path' || kind === 'polygon') {
        if (pts.length < 2) return;
        const mapped = pts
          .map((pt, pIdx) => {
            const y = resolveCoordY(Number(pt?.price));
            if (y === null) return null;
            const x = resolveCoordX(
              pt?.time,
              pt?.bar,
              pts.length > 1 ? 0.1 + (pIdx / (pts.length - 1)) * 0.8 : 0.5
            );
            return { x, y };
          })
          .filter((p): p is { x: number; y: number } => p !== null);
        if (mapped.length < 2) return;
        shapes.push({
          id: `${idPrefix}_pl`,
          type: 'polyline',
          points: mapped,
          closed: kind === 'polygon',
          color: strokeColor,
          fillColor: kind === 'polygon' ? fillColor : undefined,
          fillOpacity: kind === 'polygon' ? opacity : undefined,
          dashed,
          width: widthPx,
          showBorder: sh.showBorder !== false,
          arrowEnd: Boolean(sh.arrowEnd),
        });
        return;
      }

      if (kind === 'circle' || kind === 'ellipse') {
        const p1 = Number(sh.price1 ?? sh.price ?? pts[0]?.price ?? 0);
        const p2 = Number(sh.price2 ?? pts[1]?.price ?? p1 + priceSpan * 0.05);
        const y1 = resolveCoordY(p1);
        const y2 = resolveCoordY(p2);
        if (y1 === null || y2 === null) return;
        const x1 = resolveCoordX(sh.time1 ?? pts[0]?.time, sh.bar1 ?? pts[0]?.bar, 0.5);
        const x2 = resolveCoordX(sh.time2 ?? pts[1]?.time, sh.bar2 ?? pts[1]?.bar, 0.6);
        const cx = kind === 'circle' ? x1 : (x1 + x2) / 2;
        const cy = kind === 'circle' ? y1 : (y1 + y2) / 2;
        const rx = Math.max(4, kind === 'circle' ? Math.abs(x2 - x1) : Math.abs(x2 - x1) / 2);
        const ry = Math.max(4, kind === 'circle' ? Math.abs(y2 - y1) : Math.abs(y2 - y1) / 2);
        shapes.push({
          id: `${idPrefix}_ce`,
          type: 'circle',
          cx,
          cy,
          rx,
          ry,
          color: strokeColor,
          fillColor,
          fillOpacity: opacity,
          showBorder: sh.showBorder !== false,
        });
        return;
      }

      if (kind === 'text' || kind === 'label' || kind === 'callout') {
        const lbl = String(sh.label || '').trim().slice(0, 22);
        if (!lbl) return;
        const px = Number(sh.price ?? sh.price1 ?? pts[0]?.price ?? 0);
        const y = resolveCoordY(px);
        if (y === null) return;
        const x = resolveCoordX(sh.time ?? sh.time1 ?? pts[0]?.time, sh.bar ?? sh.bar1 ?? pts[0]?.bar, 0.5);
        shapes.push({
          id: `${idPrefix}_tx`,
          type: 'text',
          x: Math.max(8, Math.min(plotRight - 8, x)),
          y,
          label: lbl,
          color: normalizeHex(sh.textColor) || strokeColor,
          fontSize: typeof sh.fontSize === 'number' ? Math.max(8, Math.min(11, sh.fontSize)) : 9,
          vAlign: sh.labelVAlign || 'top',
          hAlign: sh.labelAlign || 'center',
        });
      }
    };

    const addPositionBox = (
      idPrefix: string,
      side: 'long' | 'short',
      entry: number,
      sl: number | null | undefined,
      tp: number | null | undefined,
      x1: number,
      x2: number
    ) => {
      const yEntry = resolveCoordY(entry);
      if (yEntry === null) return;
      const boxX1 = Math.min(x1, x2);
      const boxX2 = Math.max(boxX1 + 42, Math.max(x1, x2));
      if (tp && tp > 0) {
        const yTp = resolveCoordY(tp);
        if (yTp !== null) {
          shapes.push({
            id: `${idPrefix}_tp`,
            type: 'box',
            x1: boxX1,
            y1: Math.min(yEntry, yTp),
            x2: boxX2,
            y2: Math.max(Math.min(yEntry, yTp) + 8, Math.max(yEntry, yTp)),
            color: '#089981',
            fillColor: '#089981',
            fillOpacity: 0.16,
            showBorder: true,
            label: `${side === 'long' ? 'TP' : 'TP'} ${formatPrice(tp, decimals)}`,
            textColor: '#089981',
          });
        }
      }
      if (sl && sl > 0) {
        const ySl = resolveCoordY(sl);
        if (ySl !== null) {
          shapes.push({
            id: `${idPrefix}_sl`,
            type: 'box',
            x1: boxX1,
            y1: Math.min(yEntry, ySl),
            x2: boxX2,
            y2: Math.max(Math.min(yEntry, ySl) + 8, Math.max(yEntry, ySl)),
            color: '#f23645',
            fillColor: '#f23645',
            fillOpacity: 0.16,
            showBorder: true,
            label: `SL ${formatPrice(sl, decimals)}`,
            textColor: '#f23645',
          });
        }
      }
    };

    // 1. Parse ALL AI chart-draw commands (including nested ai_sandbox shapes!)
    let hasPositionBox = false;
    if (Array.isArray(rawCommands)) {
      rawCommands.slice(0, 32).forEach((cmd, i) => {
        if (cmd.action && cmd.action !== 'add') return;
        const tool = String(cmd.tool || '').toLowerCase();
        const color = getToneHex(cmd.tone, cmd.color);
        const fillColor = getToneHex(cmd.tone, cmd.fillColor || cmd.color);
        const label = String(cmd.label || '').slice(0, 28);

        // 1a. Declarative ai_sandbox with nested shapes[]
        if (tool === 'ai_sandbox' && Array.isArray(cmd.shapes)) {
          cmd.shapes.slice(0, 50).forEach((sh, j) => {
            pushSandboxShape(sh, `sb_${i}_${j}`, color, fillColor);
          });
          return;
        }

        // 1b. Long / Short Position risk-reward box
        if (tool === 'long_position' || tool === 'short_position') {
          const entry = Number(cmd.entry ?? cmd.price ?? cmd.price1 ?? 0);
          if (entry > 0) {
            const x1 = resolveCoordX(cmd.time1 ?? cmd.pts?.[0]?.time, cmd.bar1 ?? -18, 0.58);
            const x2 = resolveCoordX(cmd.time2 ?? cmd.pts?.[1]?.time, cmd.bar2 ?? 0, 0.96);
            addPositionBox(
              `pos_${i}`,
              tool === 'long_position' ? 'long' : 'short',
              entry,
              cmd.sl ?? null,
              cmd.tp ?? null,
              x1,
              Math.max(x2, plotRight - 6)
            );
            hasPositionBox = true;
          }
          return;
        }

        // 1c. Fibonacci Retracement
        if (tool.includes('fib')) {
          const p1 = Number(cmd.price1 ?? cmd.pts?.[0]?.price ?? 0);
          const p2 = Number(cmd.price2 ?? cmd.pts?.[1]?.price ?? 0);
          if (p1 > 0 && p2 > 0 && Math.abs(p1 - p2) > 0) {
            const x1 = resolveCoordX(cmd.time1 ?? cmd.pts?.[0]?.time, cmd.bar1 ?? -35, 0.28);
            const x2 = plotRight;
            FIB_RATIOS.forEach((ratio, rIdx) => {
              const lvlPrice = p1 + (p2 - p1) * ratio;
              const isGolden = ratio === 0.5 || ratio === 0.618;
              addHline(
                `fib_${i}_${rIdx}`,
                lvlPrice,
                isGolden ? '#ea580c' : color,
                `${ratio.toFixed(3)} (${formatPrice(lvlPrice, decimals)})`,
                !isGolden,
                x1,
                x2,
                isGolden ? 1.2 : 0.9,
                'right'
              );
            });
          }
          return;
        }

        // 1d. Zones / Rectangles / Order Blocks / FVG
        if (
          tool.includes('rectangle') ||
          tool.includes('zone') ||
          tool.includes('box') ||
          tool.includes('order_block') ||
          tool.includes('fvg')
        ) {
          const p1 = Number(cmd.price1 ?? cmd.price ?? cmd.pts?.[0]?.price ?? 0);
          const p2 = Number(cmd.price2 ?? cmd.pts?.[1]?.price ?? (p1 ? p1 + priceSpan * 0.07 : 0));
          const y1 = resolveCoordY(p1);
          const y2 = resolveCoordY(p2);
          if (y1 !== null && y2 !== null) {
            const x1 =
              cmd.pts?.[0] || cmd.time1 !== undefined || cmd.bar1 !== undefined
                ? resolveCoordX(cmd.time1 ?? cmd.pts?.[0]?.time, cmd.bar1 ?? cmd.pts?.[0]?.bar, 0.22)
                : plotRight * 0.22;
            const x2 =
              cmd.extendRight === true
                ? plotRight
                : cmd.pts?.[1] || cmd.time2 !== undefined || cmd.bar2 !== undefined
                  ? resolveCoordX(cmd.time2 ?? cmd.pts?.[1]?.time, cmd.bar2 ?? cmd.pts?.[1]?.bar, 0.96)
                  : plotRight;
            shapes.push({
              id: `cmd_box_${i}`,
              type: 'box',
              x1: Math.min(x1, x2),
              y1: Math.min(y1, y2),
              x2: Math.max(Math.min(x1, x2) + 26, Math.max(x1, x2)),
              y2: Math.max(Math.min(y1, y2) + 8, Math.max(y1, y2)),
              color,
              fillColor,
              fillOpacity:
                typeof cmd.fillOpacity === 'number'
                  ? Math.max(0.08, Math.min(0.4, cmd.fillOpacity))
                  : 0.14,
              showBorder: cmd.showBorder !== false,
              midline: tool.includes('fvg') || tool.includes('order_block'),
              label: label || undefined,
              textColor: color,
            });
          }
          return;
        }

        // 1e. Horizontal lines / rays / S&R
        if (
          tool.includes('horizontal') ||
          tool.includes('hline') ||
          tool.includes('ray') ||
          tool === 'support' ||
          tool === 'resistance'
        ) {
          const px = Number(cmd.price ?? cmd.price1 ?? cmd.pts?.[0]?.price ?? 0);
          if (px > 0) {
            const x1 =
              cmd.time1 !== undefined || cmd.bar1 !== undefined || cmd.pts?.[0]
                ? resolveCoordX(cmd.time1 ?? cmd.pts?.[0]?.time, cmd.bar1 ?? cmd.pts?.[0]?.bar, 0.05)
                : 4;
            addHline(
              `cmd_hl_${i}`,
              px,
              color,
              label || formatPrice(px, decimals),
              cmd.style !== 'solid',
              tool.includes('horizontal_ray') ? x1 : 4,
              plotRight,
              1.15,
              'left'
            );
          }
          return;
        }

        // 1f. Multi-point path / polyline
        if ((tool.includes('polyline') || tool.includes('path')) && Array.isArray(cmd.pts) && cmd.pts.length >= 2) {
          const mapped = cmd.pts
            .map((pt, pIdx) => {
              const y = resolveCoordY(Number(pt?.price));
              if (y === null) return null;
              const x = resolveCoordX(
                pt?.time,
                pt?.bar,
                cmd.pts!.length > 1 ? 0.12 + (pIdx / (cmd.pts!.length - 1)) * 0.8 : 0.5
              );
              return { x, y };
            })
            .filter((p): p is { x: number; y: number } => p !== null);
          if (mapped.length >= 2) {
            shapes.push({
              id: `cmd_pl_${i}`,
              type: 'polyline',
              points: mapped,
              color,
              dashed: cmd.style === 'dashed',
              width: typeof cmd.width === 'number' ? Math.max(1, Math.min(3, cmd.width)) : 1.6,
              arrowEnd: true,
            });
          }
          return;
        }

        // 1g. Trendline / Arrow / Line
        if (tool.includes('trend') || tool.includes('arrow') || tool.includes('line')) {
          const pts = Array.isArray(cmd.pts) ? cmd.pts : [];
          const p1 = Number(cmd.price1 ?? pts[0]?.price ?? 0);
          const p2 = Number(cmd.price2 ?? pts[pts.length - 1]?.price ?? 0);
          const y1 = resolveCoordY(p1);
          const y2 = resolveCoordY(p2);
          if (y1 !== null && y2 !== null) {
            const x1 = resolveCoordX(cmd.time1 ?? pts[0]?.time, cmd.bar1 ?? pts[0]?.bar ?? -24, 0.4);
            const x2 = resolveCoordX(cmd.time2 ?? pts[pts.length - 1]?.time, cmd.bar2 ?? pts[pts.length - 1]?.bar ?? 0, 0.94);
            shapes.push({
              id: `cmd_tr_${i}`,
              type: 'line',
              x1,
              y1,
              x2,
              y2,
              color,
              dashed: cmd.style === 'dashed',
              width: typeof cmd.width === 'number' ? Math.max(1, Math.min(3, cmd.width)) : 1.6,
              arrowEnd: tool.includes('arrow'),
              label: label || undefined,
            });
          }
          return;
        }

        // 1h. Text / Note / Callout
        if (tool.includes('text') || tool.includes('note') || tool.includes('callout')) {
          if (!label) return;
          const px = Number(cmd.price ?? cmd.price1 ?? cmd.pts?.[0]?.price ?? 0);
          const y = resolveCoordY(px);
          if (y === null) return;
          const x = resolveCoordX(cmd.time1 ?? cmd.pts?.[0]?.time, cmd.bar1 ?? cmd.pts?.[0]?.bar ?? -12, 0.65);
          shapes.push({
            id: `cmd_tx_${i}`,
            type: 'text',
            x: Math.max(8, Math.min(plotRight - 8, x)),
            y,
            label: label.slice(0, 22),
            color,
            fontSize: 9,
            vAlign: cmd.vAlign || 'top',
            hAlign: cmd.hAlign || 'center',
          });
        }
      });
    }

    // 2. If trade setup exists and AI didn't already draw a position box, draw a crisp mini R:R zone on the right
    if (setup && !hasPositionBox && (setup.stopLoss || setup.takeProfit)) {
      addPositionBox(
        'setup_rr',
        setup.side === 'BUY' ? 'long' : 'short',
        setup.entryPrice,
        setup.stopLoss,
        setup.takeProfit,
        Math.max(plotRight * 0.62, plotRight - 96),
        plotRight - 2
      );
    }

    // 3. Fallback key levels if very few shapes are visible in the current price window
    if (shapes.length < 2 && Array.isArray(keyLevels) && keyLevels.length > 0) {
      keyLevels.slice(0, 6).forEach((lvl, i) => {
        const col =
          lvl.kind === 'resistance' || lvl.kind === 'sl'
            ? '#f23645'
            : lvl.kind === 'support' || lvl.kind === 'tp'
              ? '#089981'
              : lvl.kind === 'entry'
                ? '#ea580c'
                : '#3b82f6';
        addHline(
          `lvl_${i}`,
          lvl.price,
          col,
          `${lvl.label} ${formatPrice(lvl.price, decimals)}`,
          lvl.kind !== 'entry',
          4,
          plotRight,
          1.1,
          'left'
        );
      });
    }

    // 4. Clean directional projection arrow fallback if zero AI commands were parsed
    if (shapes.length === 0 && setup && setup.takeProfit) {
      const y1 = resolveCoordY(setup.entryPrice);
      const y2 = resolveCoordY(setup.takeProfit);
      if (y1 !== null && y2 !== null) {
        shapes.push({
          id: 'setup_proj',
          type: 'line',
          x1: Math.max(20, plotRight - 72),
          y1,
          x2: plotRight - 8,
          y2,
          color: setup.side === 'BUY' ? '#089981' : '#f23645',
          dashed: true,
          width: 1.8,
          arrowEnd: true,
        });
      }
    }

    setOverlayShapes(shapes.slice(0, 60));
  }, [decimals, granularity, keyLevels, rawCommands, setup]);

  recomputeRef.current = recomputeOverlay;

  // Create isolated lightweight-charts instance (never recreated just because overlay props update)
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const bg = isDarkTheme ? '#131722' : '#ffffff';
    const textCol = isDarkTheme ? '#9ca3af' : '#6b7280';
    const gridCol = isDarkTheme ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.05)';
    const borderCol = isDarkTheme ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';

    const chart = createChart(el, {
      width: el.clientWidth || 320,
      height,
      layout: {
        background: { type: ColorType.Solid, color: bg },
        textColor: textCol,
        fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
        fontSize: 10,
      },
      grid: {
        vertLines: { color: gridCol, style: LineStyle.Dotted },
        horzLines: { color: gridCol, style: LineStyle.Dotted },
      },
      rightPriceScale: {
        borderColor: borderCol,
        scaleMargins: { top: 0.14, bottom: 0.2 },
      },
      timeScale: {
        borderColor: borderCol,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
      },
      crosshair: {
        mode: interactive ? CrosshairMode.Normal : CrosshairMode.Hidden,
      },
      handleScroll: interactive
        ? { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false }
        : false,
      handleScale: interactive
        ? { axisPressedMouseMove: true, mouseWheel: true, pinch: true }
        : false,
    });

    const series = chart.addSeries(CandlestickSeries, {
      upColor: '#089981',
      downColor: '#f23645',
      borderVisible: true,
      wickUpColor: '#089981',
      wickDownColor: '#f23645',
      borderUpColor: '#089981',
      borderDownColor: '#f23645',
      priceFormat: {
        type: 'price',
        precision: Math.max(0, Math.min(6, decimals)),
        minMove: Number((1 / Math.pow(10, Math.max(0, Math.min(6, decimals)))).toFixed(Math.max(0, Math.min(6, decimals)))),
      },
    });

    chartRef.current = chart;
    seriesRef.current = series;

    // Immediately populate if bars already fetched
    if (barsRef.current.length > 0) {
      series.setData(
        barsRef.current.map((b) => ({
          time: b.time as UTCTimestamp,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        }))
      );
      chart.timeScale().fitContent();
      window.requestAnimationFrame(() => recomputeRef.current());
    }

    const handleVisibleChange = () => {
      recomputeRef.current();
    };
    chart.timeScale().subscribeVisibleLogicalRangeChange(handleVisibleChange);

    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect || rect.width <= 0) return;
      chart.applyOptions({ width: Math.floor(rect.width), height });
      recomputeRef.current();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(handleVisibleChange);
      priceLinesRef.current = [];
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [decimals, height, interactive, isDarkTheme]);

  // Fetch full candle history needed to display the entire AI mapping strategy (no artificial limit)
  const loadWindowBars = useCallback(async () => {
    setErrorMsg(null);
    try {
      const fetched = await fetchIsolatedLiveBars(
        symbolCode,
        granularity,
        mappingHistoryHint.fetchLimit
      );
      if (fetched.length === 0) {
        setErrorMsg('Data candle belum tersedia');
        setLoading(false);
        return;
      }
      barsRef.current = fetched;
      setBars(fetched);
      const last = fetched[fetched.length - 1];
      setLivePrice(last.close);
      onLivePriceUpdateRef.current?.(last.close);
      if (seriesRef.current && chartRef.current) {
        seriesRef.current.setData(
          fetched.map((b) => ({
            time: b.time as UTCTimestamp,
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
          }))
        );
        applyAutoVisibleRange(chartRef.current, fetched);
        syncPriceLines();
        window.requestAnimationFrame(() => recomputeRef.current());
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Gagal memuat chart live');
    } finally {
      setLoading(false);
    }
  }, [applyAutoVisibleRange, granularity, mappingHistoryHint.fetchLimit, symbolCode, syncPriceLines]);

  useEffect(() => {
    setLoading(true);
    void loadWindowBars();
  }, [loadWindowBars]);

  // Keep native price lines synced whenever setup changes
  useEffect(() => {
    if (bars.length > 0) {
      syncPriceLines();
    }
  }, [bars.length, syncPriceLines]);

  // Poll live price tick independently without affecting main Chart tab
  useEffect(() => {
    let active = true;
    const pollQuote = async () => {
      if (!active || document.hidden || barsRef.current.length === 0) return;
      const q = await fetchIsolatedLiveQuote(symbolCode);
      if (!active || !q || !seriesRef.current) return;
      const cur = barsRef.current;
      const last = { ...cur[cur.length - 1] };
      const nextClose = q.price;
      const nowBucket = Math.floor(Date.now() / 1000 / granularity) * granularity;

      if (nowBucket > last.time && nowBucket - last.time <= granularity * 3) {
        const newBar: FeedWindowBar = {
          time: nowBucket,
          open: nextClose,
          high: nextClose,
          low: nextClose,
          close: nextClose,
        };
        const updated = [...cur, newBar];
        barsRef.current = updated;
        seriesRef.current.update({
          time: newBar.time as UTCTimestamp,
          open: newBar.open,
          high: newBar.high,
          low: newBar.low,
          close: newBar.close,
        });
      } else {
        last.close = nextClose;
        if (nextClose > last.high) last.high = nextClose;
        if (nextClose < last.low) last.low = nextClose;
        cur[cur.length - 1] = last;
        seriesRef.current.update({
          time: last.time as UTCTimestamp,
          open: last.open,
          high: last.high,
          low: last.low,
          close: last.close,
        });
      }
      setLivePrice(nextClose);
      onLivePriceUpdateRef.current?.(nextClose);
      recomputeRef.current();
    };

    const timer = window.setInterval(() => {
      void pollQuote();
    }, interactive ? 4000 : 7500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [granularity, interactive, symbolCode]);

  // Re-draw overlay whenever commands/setup/bars update
  useEffect(() => {
    if (bars.length > 0) {
      window.requestAnimationFrame(() => recomputeOverlay());
    }
  }, [bars.length, recomputeOverlay]);

  const biasConfig =
    bias === 'bullish'
      ? { Icon: ArrowUpRight, bg: 'bg-[#089981]', label: 'Bullish' }
      : bias === 'bearish'
        ? { Icon: ArrowDownRight, bg: 'bg-[#f23645]', label: 'Bearish' }
        : { Icon: Minus, bg: 'bg-[#6b7280]', label: 'Netral' };
  const BiasIcon = biasConfig.Icon;

  return (
    <div
      className={`relative isolate w-full overflow-hidden rounded-xl border border-[#e5e7eb] dark:border-[#2a2e39] bg-[#ffffff] dark:bg-[#131722] select-none ${className}`}
      style={{ height }}
    >
      {/* Isolated lightweight-charts canvas (strictly z-0 so SVG & badges render cleanly on top) */}
      <div
        ref={containerRef}
        className="relative z-0 w-full h-full"
        style={{ isolation: 'isolate' }}
      />

      {/* Synchronized AI mapping overlay (zones, levels, projections, sandbox shapes) */}
      {overlayShapes.length > 0 && dims.w > 0 && (
        <svg
          className="pointer-events-none absolute inset-0 z-10 w-full h-full"
          width={dims.w}
          height={dims.h}
          viewBox={`0 0 ${dims.w} ${dims.h}`}
          aria-hidden="true"
        >
          <defs>
            <marker
              id={safeMarkerId}
              viewBox="0 0 8 8"
              refX="6"
              refY="4"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1 L 7 4 L 0 7 z" fill="context-stroke" />
            </marker>
          </defs>

          {overlayShapes.map((sh) => {
            if (sh.type === 'box') {
              const bw = Math.max(4, sh.x2 - sh.x1);
              const bh = Math.max(4, sh.y2 - sh.y1);
              return (
                <g key={sh.id}>
                  <rect
                    x={sh.x1}
                    y={sh.y1}
                    width={bw}
                    height={bh}
                    fill={sh.fillColor}
                    fillOpacity={sh.fillOpacity}
                    stroke={sh.showBorder ? sh.color : 'none'}
                    strokeOpacity={0.7}
                    strokeWidth={1}
                    rx={2}
                  />
                  {sh.midline && bh >= 10 && (
                    <line
                      x1={sh.x1}
                      y1={sh.y1 + bh / 2}
                      x2={sh.x2}
                      y2={sh.y1 + bh / 2}
                      stroke={sh.color}
                      strokeOpacity={0.55}
                      strokeWidth={0.9}
                      strokeDasharray="3 3"
                    />
                  )}
                  {sh.label && bh >= 12 && bw >= 32 && (
                    <text
                      x={sh.x1 + 5}
                      y={sh.y1 + 11}
                      fill={sh.textColor || sh.color}
                      fontSize={9}
                      fontWeight={700}
                      fontFamily='"Plus Jakarta Sans", sans-serif'
                    >
                      {sh.label}
                    </text>
                  )}
                </g>
              );
            }

            if (sh.type === 'hline') {
              const textAnchor =
                sh.labelAlign === 'center' ? 'middle' : sh.labelAlign === 'right' ? 'end' : 'start';
              const textX =
                sh.labelAlign === 'center'
                  ? (sh.x1 + sh.x2) / 2
                  : sh.labelAlign === 'right'
                    ? sh.x2 - 4
                    : sh.x1 + 4;
              return (
                <g key={sh.id}>
                  <line
                    x1={sh.x1}
                    y1={sh.y1}
                    x2={sh.x2}
                    y2={sh.y1}
                    stroke={sh.color}
                    strokeWidth={sh.width}
                    strokeOpacity={0.9}
                    strokeDasharray={sh.dashed ? '4 3' : undefined}
                  />
                  {sh.label && (
                    <text
                      x={textX}
                      y={Math.max(11, sh.y1 - 3)}
                      textAnchor={textAnchor}
                      fill={sh.color}
                      fontSize={8.5}
                      fontWeight={700}
                      fontFamily='"JetBrains Mono", monospace'
                    >
                      {sh.label}
                    </text>
                  )}
                </g>
              );
            }

            if (sh.type === 'line') {
              return (
                <g key={sh.id}>
                  <line
                    x1={sh.x1}
                    y1={sh.y1}
                    x2={sh.x2}
                    y2={sh.y2}
                    stroke={sh.color}
                    strokeWidth={sh.width}
                    strokeOpacity={0.92}
                    strokeDasharray={sh.dashed ? '4 3' : undefined}
                    markerEnd={sh.arrowEnd ? `url(#${safeMarkerId})` : undefined}
                  />
                  {sh.label && (
                    <text
                      x={(sh.x1 + sh.x2) / 2}
                      y={Math.max(11, (sh.y1 + sh.y2) / 2 - 4)}
                      textAnchor="middle"
                      fill={sh.color}
                      fontSize={8.5}
                      fontWeight={700}
                      fontFamily='"Plus Jakarta Sans", sans-serif'
                    >
                      {sh.label}
                    </text>
                  )}
                </g>
              );
            }

            if (sh.type === 'polyline') {
              const ptsStr = sh.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
              return (
                <g key={sh.id}>
                  {sh.closed ? (
                    <polygon
                      points={ptsStr}
                      fill={sh.fillColor || sh.color}
                      fillOpacity={sh.fillOpacity ?? 0.16}
                      stroke={sh.showBorder === false ? 'none' : sh.color}
                      strokeWidth={sh.width}
                      strokeDasharray={sh.dashed ? '4 3' : undefined}
                    />
                  ) : (
                    <polyline
                      points={ptsStr}
                      fill="none"
                      stroke={sh.color}
                      strokeWidth={sh.width}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeDasharray={sh.dashed ? '4 3' : undefined}
                      markerEnd={sh.arrowEnd ? `url(#${safeMarkerId})` : undefined}
                    />
                  )}
                </g>
              );
            }

            if (sh.type === 'circle') {
              return (
                <ellipse
                  key={sh.id}
                  cx={sh.cx}
                  cy={sh.cy}
                  rx={sh.rx}
                  ry={sh.ry}
                  fill={sh.fillColor}
                  fillOpacity={sh.fillOpacity}
                  stroke={sh.showBorder ? sh.color : 'none'}
                  strokeWidth={1.1}
                />
              );
            }

            if (sh.type === 'text') {
              const anchor =
                sh.hAlign === 'left' ? 'start' : sh.hAlign === 'right' ? 'end' : 'middle';
              const dy = sh.vAlign === 'bottom' ? 11 : sh.vAlign === 'middle' ? 3 : -5;
              return (
                <text
                  key={sh.id}
                  x={sh.x}
                  y={Math.max(11, Math.min(dims.h - 26, sh.y + dy))}
                  textAnchor={anchor}
                  fill={sh.color}
                  fontSize={sh.fontSize}
                  fontWeight={800}
                  fontFamily='"Plus Jakarta Sans", sans-serif'
                >
                  {sh.label}
                </text>
              );
            }

            return null;
          })}
        </svg>
      )}

      {/* Top-left subtle live window tag */}
      <div className="pointer-events-none absolute top-2 left-2 z-20 flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#131722]/78 text-white text-[10px] font-mono-num font-semibold backdrop-blur-sm">
        <span className="w-1.5 h-1.5 rounded-full bg-[#10b981]" />
        <span>LIVE · {timeframeLabel}</span>
        {livePrice !== null && (
          <>
            <span className="text-white/50">·</span>
            <span>{formatPrice(livePrice, decimals)}</span>
          </>
        )}
      </div>

      {/* Bottom-left pair & directional bias badges matching TradingView feed card */}
      <div className="pointer-events-none absolute bottom-7 left-2 z-20 flex items-center gap-1.5">
        <div className="inline-flex items-center gap-1.5 h-7 pl-1.5 pr-2.5 rounded-full bg-white/95 dark:bg-[#1e222d]/95 border border-[#e5e7eb] dark:border-[#363c4e] shadow-sm">
          <PairIcon symbol={symbolInfo} size="xs" variant="single" className="shrink-0" />
          <span className="text-[11px] font-extrabold font-mono-num text-[#131722] dark:text-[#e5e5e5] leading-none">
            {symbolCode}
          </span>
        </div>
        <div
          className={`w-7 h-7 rounded-full ${biasConfig.bg} text-white inline-flex items-center justify-center shadow-sm`}
          title={biasConfig.label}
        >
          <BiasIcon className="w-4 h-4" />
        </div>
      </div>

      {/* Loading / Error overlay */}
      {loading && (
        <div className="absolute inset-0 z-30 bg-[#ffffff]/80 dark:bg-[#131722]/80 flex items-center justify-center gap-2 text-xs font-semibold text-[#737373] dark:text-[#9ca3af]">
          <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#ea580c]" />
          <span>Memuat chart live {symbolCode}...</span>
        </div>
      )}
      {!loading && errorMsg && (
        <div className="absolute inset-0 z-30 bg-[#f8f8f8] dark:bg-[#1a1e29] flex flex-col items-center justify-center gap-2 px-4 text-center">
          <span className="text-xs font-semibold text-[#737373] dark:text-[#9ca3af]">{errorMsg}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setLoading(true);
              void loadWindowBars();
            }}
            className="px-3 py-1.5 rounded-lg bg-[#ea580c] text-white text-[11px] font-bold cursor-pointer"
          >
            Muat Ulang
          </button>
        </div>
      )}
    </div>
  );
});

FeedMappingLiveChart.displayName = 'FeedMappingLiveChart';
