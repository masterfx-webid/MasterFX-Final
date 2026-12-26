import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { IChartApi, ISeriesApi } from 'lightweight-charts';
import { X } from 'lucide-react';
import { BacktestCurrency, BacktestPosition, SymbolInfo } from '../types';
import { calculatePositionPnl, formatCurrencyCompact, getOpenPositionFloatingPnl } from '../services/backtestService';
import { formatPrice } from '../utils/formatters';

export interface ChartOrderDraft {
  orderId: string;
  entryPrice: number;
  takeProfit: number | null;
  stopLoss: number | null;
}

interface BacktestChartOrderOverlayProps {
  chartRef: React.RefObject<IChartApi | null>;
  seriesRef: React.RefObject<ISeriesApi<any> | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  priceScaleWidth: number;
  symbolInfo: SymbolInfo;
  livePrice: number | null;
  currency?: BacktestCurrency;
  isDarkTheme: boolean;
  isPenDrawingActive: boolean;
  isCutMode: boolean;
  orders: BacktestPosition[];
  selectedOrderId: string | null;
  draftValues: ChartOrderDraft | null;
  orderLineStyle?: 'solid' | 'dashed' | 'dotted';
  onSelectOrder?: (order: BacktestPosition) => void;
  onUpdateDraft: (updates: Partial<Omit<ChartOrderDraft, 'orderId'>>) => void;
  onCloseOrder: (order: BacktestPosition) => void;
  onDisableAutoScale?: () => void;
  isDraftEntryDraggable?: boolean;
  isNewDraftOrder?: boolean;
  priceDecimals?: number;
  bottomOffset?: number;
}

type DragTarget = 'tp' | 'sl' | 'entry';

interface VerticalLayoutItem {
  id: string;
  y: number;
  locked: boolean;
}

function resolveNonOverlappingPositions(
  items: VerticalLayoutItem[],
  minGap: number,
  minY: number,
  maxY: number
): Record<string, number> {
  const result: Record<string, number> = {};
  if (items.length === 0) return result;
  if (items.length === 1) {
    result[items[0].id] = items[0].locked
      ? items[0].y
      : Math.max(minY, Math.min(maxY, items[0].y));
    return result;
  }

  const sorted = [...items]
    .map((it) => ({
      ...it,
      y: it.locked ? it.y : Math.max(minY, Math.min(maxY, it.y)),
    }))
    .sort((a, b) => a.y - b.y);

  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < sorted.length - 1; i++) {
      const a = sorted[i];
      const b = sorted[i + 1];
      const gap = b.y - a.y;
      if (gap < minGap) {
        const needed = minGap - gap;
        if (a.locked && !b.locked) {
          b.y = Math.min(maxY, b.y + needed);
        } else if (!a.locked && b.locked) {
          a.y = Math.max(minY, a.y - needed);
        } else if (!a.locked && !b.locked) {
          a.y = Math.max(minY, a.y - needed * 0.5);
          b.y = Math.min(maxY, b.y + needed * 0.5);
        }
      }
    }
    for (let i = sorted.length - 1; i > 0; i--) {
      const a = sorted[i - 1];
      const b = sorted[i];
      const gap = b.y - a.y;
      if (gap < minGap) {
        const needed = minGap - gap;
        if (b.locked && !a.locked) {
          a.y = Math.max(minY, a.y - needed);
        } else if (!a.locked && !b.locked) {
          a.y = Math.max(minY, a.y - needed);
        }
      }
    }
  }

  for (const it of sorted) {
    result[it.id] = it.y;
  }
  return result;
}

export const BacktestChartOrderOverlay: React.FC<BacktestChartOrderOverlayProps> = React.memo(({
  chartRef,
  seriesRef,
  containerRef,
  priceScaleWidth,
  symbolInfo,
  livePrice,
  currency = 'USD',
  isDarkTheme,
  isPenDrawingActive,
  isCutMode,
  orders,
  selectedOrderId,
  draftValues,
  orderLineStyle = 'solid',
  onSelectOrder,
  onUpdateDraft,
  onCloseOrder,
  onDisableAutoScale,
  isDraftEntryDraggable = false,
  isNewDraftOrder = false,
  priceDecimals,
  bottomOffset = 0,
}) => {
  const [activeDrag, setActiveDrag] = useState<DragTarget | null>(null);

  const activeBrokerCodeUpper = (symbolInfo.brokerSymbol || symbolInfo.code).toUpperCase();
  const activeSymbolOrders = useMemo(
    () =>
      isPenDrawingActive || isCutMode
        ? []
        : orders.filter(
            (o) =>
              (o.symbolId === symbolInfo.id ||
                o.symbolCode.toUpperCase() === activeBrokerCodeUpper) &&
              (o.status === 'open' || o.status === 'pending')
          ),
    [orders, symbolInfo.id, activeBrokerCodeUpper, isPenDrawingActive, isCutMode]
  );

  const ord =
    !isPenDrawingActive &&
    !isCutMode &&
    selectedOrderId &&
    draftValues &&
    draftValues.orderId === selectedOrderId
      ? activeSymbolOrders.find((o) => o.id === selectedOrderId) || null
      : null;

  const passiveOrders = useMemo(
    () => (ord ? activeSymbolOrders.filter((o) => o.id !== ord.id) : activeSymbolOrders),
    [activeSymbolOrders, ord]
  );

  // Refs holding latest values so coordinate sync & drag run with zero React re-renders
  const ordRef = useRef<BacktestPosition | null>(ord);
  ordRef.current = ord;
  const passiveOrdersRef = useRef<BacktestPosition[]>(passiveOrders);
  passiveOrdersRef.current = passiveOrders;
  const livePriceRef = useRef<number | null>(livePrice);
  livePriceRef.current = livePrice;
  const currencyRef = useRef<BacktestCurrency>(currency);
  currencyRef.current = currency;
  const isDarkThemeRef = useRef<boolean>(isDarkTheme);
  isDarkThemeRef.current = isDarkTheme;
  const symbolInfoRef = useRef<SymbolInfo>(symbolInfo);
  symbolInfoRef.current = symbolInfo;
  const onUpdateDraftRef = useRef(onUpdateDraft);
  onUpdateDraftRef.current = onUpdateDraft;
  const onDisableAutoScaleRef = useRef(onDisableAutoScale);
  onDisableAutoScaleRef.current = onDisableAutoScale;
  const isDraftEntryDraggableRef = useRef(isDraftEntryDraggable);
  isDraftEntryDraggableRef.current = isDraftEntryDraggable;
  const isNewDraftOrderRef = useRef(isNewDraftOrder);
  isNewDraftOrderRef.current = isNewDraftOrder;
  const priceDecimalsRef = useRef<number | undefined>(priceDecimals);
  priceDecimalsRef.current = priceDecimals;
  const bottomOffsetRef = useRef<number>(bottomOffset);
  bottomOffsetRef.current = bottomOffset;
  const lastLiveEmitTsRef = useRef<number>(0);

  const liveDraftRef = useRef<{
    orderId: string;
    entryPrice: number;
    takeProfit: number | null;
    stopLoss: number | null;
  } | null>(null);

  const dragStateRef = useRef<{
    target: DragTarget;
    order: BacktestPosition;
    startY: number;
    didMove: boolean;
    pointerId: number | null;
    captureEl: HTMLElement | null;
    startedFromPlaceholder: boolean;
  } | null>(null);

  const pointerClientYRef = useRef<number | null>(null);

  // Sync liveDraftRef from props only when not actively dragging
  if (!dragStateRef.current) {
    if (ord && draftValues && draftValues.orderId === ord.id) {
      liveDraftRef.current = {
        orderId: draftValues.orderId,
        entryPrice: draftValues.entryPrice,
        takeProfit: draftValues.takeProfit,
        stopLoss: draftValues.stopLoss,
      };
    } else {
      liveDraftRef.current = null;
    }
  }

  // Direct DOM refs for 60fps positioning locked to chart coordinates
  const connectorRef = useRef<HTMLDivElement>(null);

  const entryLineRef = useRef<HTMLDivElement>(null);
  const entryLineHitRef = useRef<HTMLDivElement>(null);
  const entryDotRef = useRef<HTMLDivElement>(null);
  const entryPillRef = useRef<HTMLDivElement>(null);
  const entryPnlTextRef = useRef<HTMLSpanElement>(null);

  const tpLineRef = useRef<HTMLDivElement>(null);
  const tpDotWrapRef = useRef<HTMLDivElement>(null);
  const tpPillRef = useRef<HTMLDivElement>(null);
  const tpPnlTextRef = useRef<HTMLSpanElement>(null);
  const tpPlaceholderDotRef = useRef<HTMLDivElement>(null);
  const tpPlaceholderBtnRef = useRef<HTMLButtonElement>(null);

  const slLineRef = useRef<HTMLDivElement>(null);
  const slDotWrapRef = useRef<HTMLDivElement>(null);
  const slPillRef = useRef<HTMLDivElement>(null);
  const slPnlTextRef = useRef<HTMLSpanElement>(null);
  const slPlaceholderDotRef = useRef<HTMLDivElement>(null);
  const slPlaceholderBtnRef = useRef<HTMLButtonElement>(null);

  const entryPriceScaleBadgeRef = useRef<HTMLDivElement>(null);
  const entryPriceScaleTextRef = useRef<HTMLSpanElement>(null);
  const tpPriceScaleBadgeRef = useRef<HTMLDivElement>(null);
  const tpPriceScaleTextRef = useRef<HTMLSpanElement>(null);
  const slPriceScaleBadgeRef = useRef<HTMLDivElement>(null);
  const slPriceScaleTextRef = useRef<HTMLSpanElement>(null);

  const passiveLabelRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const passivePnlRefs = useRef<Map<string, HTMLSpanElement | null>>(new Map());
  const lastPassiveSigRef = useRef<string>('');
  const lastPassivePnlSigRef = useRef<string>('');

  const lastDomCacheRef = useRef<{
    entryY: number;
    tpY: number;
    slY: number;
    plotH: number;
    effEntry: number;
    effTp: number;
    effSl: number;
    refPx: number;
    unrealizedPnl: number | null;
    cur: BacktestCurrency;
    dec: number;
    dragTarget: string;
  }>({
    entryY: -99999,
    tpY: -99999,
    slY: -99999,
    plotH: -1,
    effEntry: -1,
    effTp: -1,
    effSl: -1,
    refPx: -1,
    unrealizedPnl: null,
    cur: 'USD',
    dec: -1,
    dragTarget: '',
  });

  const syncDomPositions = useCallback((force = false) => {
    const series = seriesRef.current;
    const container = containerRef.current;
    const activeOrd = ordRef.current;
    const draft = liveDraftRef.current;
    const passiveList = passiveOrdersRef.current;

    if (!series || !container) {
      return;
    }

    const hasSelected = Boolean(activeOrd && draft && draft.orderId === activeOrd.id);
    if (!hasSelected && passiveList.length === 0) {
      return;
    }

    const timeAxisHeight = 26;
    const bottomInset = bottomOffsetRef.current > 0 ? bottomOffsetRef.current + timeAxisHeight : timeAxisHeight;
    const plotHeight = Math.max(120, (container.clientHeight || 400) - bottomInset);
    const cur = currencyRef.current;
    const displayDecimals =
      typeof priceDecimalsRef.current === 'number' && priceDecimalsRef.current >= 0
        ? priceDecimalsRef.current
        : activeOrd?.decimals ?? symbolInfoRef.current.decimals;
    const refPrice =
      typeof livePriceRef.current === 'number' && livePriceRef.current > 0
        ? livePriceRef.current
        : symbolInfoRef.current.defaultPrice || activeOrd?.entryPrice || passiveList[0]?.entryPrice || 0;

    // Collect all left-side borderless text items (selected + passive) to guarantee zero label overlap
    const allLeftItems: VerticalLayoutItem[] = [];
    let selectedEntryY: number | null = null;
    let selectedTpY: number | null = null;
    let selectedSlY: number | null = null;
    let selectedEntryVisible = false;
    let selectedTpVisible = false;
    let selectedSlVisible = false;
    let selectedDirty = false;

    if (hasSelected && activeOrd && draft) {
      try {
        const y = series.priceToCoordinate(draft.entryPrice);
        selectedEntryY = typeof y === 'number' && Number.isFinite(y) ? y : null;
      } catch {
        selectedEntryY = null;
      }

      if (typeof draft.takeProfit === 'number' && draft.takeProfit > 0) {
        try {
          const y = series.priceToCoordinate(draft.takeProfit);
          selectedTpY = typeof y === 'number' && Number.isFinite(y) ? y : null;
        } catch {
          selectedTpY = null;
        }
      }

      if (typeof draft.stopLoss === 'number' && draft.stopLoss > 0) {
        try {
          const y = series.priceToCoordinate(draft.stopLoss);
          selectedSlY = typeof y === 'number' && Number.isFinite(y) ? y : null;
        } catch {
          selectedSlY = null;
        }
      }

      const cache = lastDomCacheRef.current;
      const nEntryY = selectedEntryY ?? -99999;
      const nTpY = selectedTpY ?? -99999;
      const nSlY = selectedSlY ?? -99999;
      const nTp = draft.takeProfit ?? -1;
      const nSl = draft.stopLoss ?? -1;

      const currentDragTarget = dragStateRef.current?.target ?? null;
      const currentDragStr = currentDragTarget ?? '';

      const activeUnrealizedPnl =
        typeof activeOrd.unrealizedPnl === 'number' && Number.isFinite(activeOrd.unrealizedPnl)
          ? activeOrd.unrealizedPnl
          : null;

      selectedDirty =
        force ||
        Math.abs(cache.entryY - nEntryY) >= 0.2 ||
        Math.abs(cache.tpY - nTpY) >= 0.2 ||
        Math.abs(cache.slY - nSlY) >= 0.2 ||
        Math.abs(cache.plotH - plotHeight) >= 0.5 ||
        cache.effEntry !== draft.entryPrice ||
        cache.effTp !== nTp ||
        cache.effSl !== nSl ||
        cache.refPx !== refPrice ||
        cache.unrealizedPnl !== activeUnrealizedPnl ||
        cache.cur !== cur ||
        cache.dec !== displayDecimals ||
        cache.dragTarget !== currentDragStr;

      const hasTp = typeof draft.takeProfit === 'number' && draft.takeProfit > 0 && selectedTpY !== null;
      const hasSl = typeof draft.stopLoss === 'number' && draft.stopLoss > 0 && selectedSlY !== null;
      selectedEntryVisible = selectedEntryY !== null && selectedEntryY >= 16 && selectedEntryY <= plotHeight - 4;
      selectedTpVisible = hasTp && selectedTpY !== null && selectedTpY >= 16 && selectedTpY <= plotHeight - 4;
      selectedSlVisible = hasSl && selectedSlY !== null && selectedSlY >= 16 && selectedSlY <= plotHeight - 4;

      if (selectedEntryVisible && selectedEntryY !== null) {
        allLeftItems.push({
          id: 'sel:entry',
          y: selectedEntryY,
          locked: currentDragTarget === 'entry',
        });
      }
      if (selectedTpVisible && selectedTpY !== null) {
        allLeftItems.push({
          id: 'sel:tp',
          y: selectedTpY,
          locked: currentDragTarget === 'tp',
        });
      }
      if (selectedSlVisible && selectedSlY !== null) {
        allLeftItems.push({
          id: 'sel:sl',
          y: selectedSlY,
          locked: currentDragTarget === 'sl',
        });
      }

      if (selectedDirty) {
        cache.entryY = nEntryY;
        cache.tpY = nTpY;
        cache.slY = nSlY;
        cache.plotH = plotHeight;
        cache.effEntry = draft.entryPrice;
        cache.effTp = nTp;
        cache.effSl = nSl;
        cache.refPx = refPrice;
        cache.unrealizedPnl = activeUnrealizedPnl;
        cache.cur = cur;
        cache.dec = displayDecimals;
        cache.dragTarget = currentDragStr;

        const isBuy = activeOrd.side === 'BUY';
        const isPending = activeOrd.status === 'pending';

        const headerSafeTopY = Math.min(104, Math.max(40, Math.round(plotHeight * 0.25)));
        const minPlaceholderY = 18;
        const maxPlaceholderY = Math.max(minPlaceholderY + 10, plotHeight - 18);

        const entryLineVisible = selectedEntryY !== null && selectedEntryY >= 0 && selectedEntryY <= plotHeight;
        const entryDotVisible = selectedEntryY !== null && selectedEntryY >= 4 && selectedEntryY <= plotHeight - 4;
        const tpLineVisible = hasTp && selectedTpY !== null && selectedTpY >= 0 && selectedTpY <= plotHeight;
        const tpDotVisible = hasTp && selectedTpY !== null && selectedTpY >= 4 && selectedTpY <= plotHeight - 4;
        const slLineVisible = hasSl && selectedSlY !== null && selectedSlY >= 0 && selectedSlY <= plotHeight;
        const slDotVisible = hasSl && selectedSlY !== null && selectedSlY >= 4 && selectedSlY <= plotHeight - 4;

        const clampedAnchorY =
          selectedEntryY !== null
            ? Math.max(16, Math.min(plotHeight - 16, selectedEntryY))
            : draft.entryPrice > refPrice
            ? 16
            : plotHeight - 16;

        const clampPlaceholderY = (rawY: number) =>
          Math.max(headerSafeTopY, Math.min(Math.max(headerSafeTopY, plotHeight - 24), rawY));

        let placeholderTpY = clampPlaceholderY(isBuy ? clampedAnchorY - 38 : clampedAnchorY + 38);
        let placeholderSlY = clampPlaceholderY(isBuy ? clampedAnchorY + 38 : clampedAnchorY - 38);

        if (entryDotVisible && selectedEntryY !== null) {
          if (Math.abs(placeholderTpY - selectedEntryY) < 30) {
            const altAbove = selectedEntryY - 34;
            const altBelow = selectedEntryY + 34;
            placeholderTpY = isBuy
              ? altAbove >= headerSafeTopY
                ? altAbove
                : clampPlaceholderY(altBelow)
              : altBelow <= plotHeight - 24
              ? clampPlaceholderY(altBelow)
              : clampPlaceholderY(altAbove);
          }
          if (Math.abs(placeholderSlY - selectedEntryY) < 30) {
            const altAbove = selectedEntryY - 34;
            const altBelow = selectedEntryY + 34;
            placeholderSlY = !isBuy
              ? altAbove >= headerSafeTopY
                ? altAbove
                : clampPlaceholderY(altBelow)
              : altBelow <= plotHeight - 24
              ? clampPlaceholderY(altBelow)
              : clampPlaceholderY(altAbove);
          }
        }

        const showTpPlaceholder = !hasTp && (entryDotVisible || selectedEntryY !== null);
        const showSlPlaceholder = !hasSl && (entryDotVisible || selectedEntryY !== null);

        const rightPlaceholderItems: VerticalLayoutItem[] = [];
        if (entryDotVisible && selectedEntryY !== null) {
          rightPlaceholderItems.push({ id: 'entry', y: selectedEntryY, locked: true });
        }
        if (tpDotVisible && selectedTpY !== null) {
          rightPlaceholderItems.push({ id: 'tp', y: selectedTpY, locked: true });
        } else if (showTpPlaceholder) {
          rightPlaceholderItems.push({ id: 'tp_ph', y: placeholderTpY, locked: false });
        }
        if (slDotVisible && selectedSlY !== null) {
          rightPlaceholderItems.push({ id: 'sl', y: selectedSlY, locked: true });
        } else if (showSlPlaceholder) {
          rightPlaceholderItems.push({ id: 'sl_ph', y: placeholderSlY, locked: false });
        }

        const resolvedRight = resolveNonOverlappingPositions(
          rightPlaceholderItems,
          24,
          minPlaceholderY,
          maxPlaceholderY
        );

        // 1. Entry Line & Dot
        if (entryLineRef.current) {
          entryLineRef.current.style.display = entryLineVisible ? 'block' : 'none';
          if (entryLineVisible) entryLineRef.current.style.top = `${selectedEntryY}px`;
        }
        if (entryLineHitRef.current) {
          const canDrag = isPending || isDraftEntryDraggableRef.current;
          entryLineHitRef.current.style.display = entryLineVisible && canDrag ? 'block' : 'none';
          if (entryLineVisible && canDrag) entryLineHitRef.current.style.top = `${selectedEntryY}px`;
        }
        if (entryDotRef.current) {
          entryDotRef.current.style.display = entryDotVisible ? 'flex' : 'none';
          if (entryDotVisible) entryDotRef.current.style.top = `${selectedEntryY}px`;
        }
        if (entryPnlTextRef.current) {
          if (isPending || isNewDraftOrderRef.current) {
            entryPnlTextRef.current.textContent = `${activeOrd.lots.toFixed(2)} lot`;
            entryPnlTextRef.current.style.color = isDarkThemeRef.current ? '#d4d4d4' : '#131722';
          } else {
            const floatingPnl = getOpenPositionFloatingPnl(activeOrd, refPrice, cur);
            entryPnlTextRef.current.textContent = formatCurrencyCompact(floatingPnl, cur, { signed: true });
            entryPnlTextRef.current.style.color =
              floatingPnl > 0
                ? isDarkThemeRef.current
                  ? '#34d399'
                  : '#047857'
                : floatingPnl < 0
                ? isDarkThemeRef.current
                  ? '#f87171'
                  : '#b91c1c'
                : isDarkThemeRef.current
                ? '#d4d4d4'
                : '#131722';
          }
        }

        // 2. TP Line, Dot & +TP Placeholder
        if (tpLineRef.current) {
          tpLineRef.current.style.display = tpLineVisible ? 'block' : 'none';
          if (tpLineVisible) tpLineRef.current.style.top = `${selectedTpY}px`;
        }
        if (tpDotWrapRef.current) {
          tpDotWrapRef.current.style.display = tpDotVisible ? 'flex' : 'none';
          if (tpDotVisible) tpDotWrapRef.current.style.top = `${selectedTpY}px`;
        }
        if (tpPnlTextRef.current) {
          if (hasTp && draft.takeProfit) {
            const tpPnl = calculatePositionPnl(
              { ...activeOrd, entryPrice: draft.entryPrice },
              draft.takeProfit,
              cur
            );
            tpPnlTextRef.current.textContent = formatCurrencyCompact(tpPnl, cur, { signed: true });
            tpPnlTextRef.current.style.color =
              tpPnl >= 0
                ? isDarkThemeRef.current
                  ? '#34d399'
                  : '#047857'
                : isDarkThemeRef.current
                ? '#f87171'
                : '#b91c1c';
          } else {
            tpPnlTextRef.current.textContent = '';
          }
        }

        const keepTpPhAliveForDrag =
          dragStateRef.current?.target === 'tp' && dragStateRef.current.startedFromPlaceholder;
        if (tpPlaceholderDotRef.current) {
          if (showTpPlaceholder) {
            tpPlaceholderDotRef.current.style.display = 'flex';
            tpPlaceholderDotRef.current.style.visibility = 'visible';
            tpPlaceholderDotRef.current.style.pointerEvents = 'auto';
            tpPlaceholderDotRef.current.style.top = `${resolvedRight.tp_ph ?? placeholderTpY}px`;
          } else if (keepTpPhAliveForDrag) {
            tpPlaceholderDotRef.current.style.display = 'flex';
            tpPlaceholderDotRef.current.style.visibility = 'hidden';
            tpPlaceholderDotRef.current.style.pointerEvents = 'none';
          } else {
            tpPlaceholderDotRef.current.style.display = 'none';
            tpPlaceholderDotRef.current.style.visibility = '';
            tpPlaceholderDotRef.current.style.pointerEvents = '';
          }
        }
        if (tpPlaceholderBtnRef.current) {
          if (showTpPlaceholder) {
            tpPlaceholderBtnRef.current.style.display = 'block';
            tpPlaceholderBtnRef.current.style.visibility = 'visible';
            tpPlaceholderBtnRef.current.style.pointerEvents = 'auto';
            tpPlaceholderBtnRef.current.style.top = `${resolvedRight.tp_ph ?? placeholderTpY}px`;
          } else if (keepTpPhAliveForDrag) {
            tpPlaceholderBtnRef.current.style.display = 'block';
            tpPlaceholderBtnRef.current.style.visibility = 'hidden';
            tpPlaceholderBtnRef.current.style.pointerEvents = 'none';
          } else {
            tpPlaceholderBtnRef.current.style.display = 'none';
            tpPlaceholderBtnRef.current.style.visibility = '';
            tpPlaceholderBtnRef.current.style.pointerEvents = '';
          }
        }

        // 3. SL Line, Dot & +SL Placeholder
        if (slLineRef.current) {
          slLineRef.current.style.display = slLineVisible ? 'block' : 'none';
          if (slLineVisible) slLineRef.current.style.top = `${selectedSlY}px`;
        }
        if (slDotWrapRef.current) {
          slDotWrapRef.current.style.display = slDotVisible ? 'flex' : 'none';
          if (slDotVisible) slDotWrapRef.current.style.top = `${selectedSlY}px`;
        }
        if (slPnlTextRef.current) {
          if (hasSl && draft.stopLoss) {
            const slPnl = calculatePositionPnl(
              { ...activeOrd, entryPrice: draft.entryPrice },
              draft.stopLoss,
              cur
            );
            slPnlTextRef.current.textContent = formatCurrencyCompact(slPnl, cur, { signed: true });
            slPnlTextRef.current.style.color =
              slPnl >= 0
                ? isDarkThemeRef.current
                  ? '#34d399'
                  : '#047857'
                : isDarkThemeRef.current
                ? '#f87171'
                : '#b91c1c';
          } else {
            slPnlTextRef.current.textContent = '';
          }
        }

        const keepSlPhAliveForDrag =
          dragStateRef.current?.target === 'sl' && dragStateRef.current.startedFromPlaceholder;
        if (slPlaceholderDotRef.current) {
          if (showSlPlaceholder) {
            slPlaceholderDotRef.current.style.display = 'flex';
            slPlaceholderDotRef.current.style.visibility = 'visible';
            slPlaceholderDotRef.current.style.pointerEvents = 'auto';
            slPlaceholderDotRef.current.style.top = `${resolvedRight.sl_ph ?? placeholderSlY}px`;
          } else if (keepSlPhAliveForDrag) {
            slPlaceholderDotRef.current.style.display = 'flex';
            slPlaceholderDotRef.current.style.visibility = 'hidden';
            slPlaceholderDotRef.current.style.pointerEvents = 'none';
          } else {
            slPlaceholderDotRef.current.style.display = 'none';
            slPlaceholderDotRef.current.style.visibility = '';
            slPlaceholderDotRef.current.style.pointerEvents = '';
          }
        }
        if (slPlaceholderBtnRef.current) {
          if (showSlPlaceholder) {
            slPlaceholderBtnRef.current.style.display = 'block';
            slPlaceholderBtnRef.current.style.visibility = 'visible';
            slPlaceholderBtnRef.current.style.pointerEvents = 'auto';
            slPlaceholderBtnRef.current.style.top = `${resolvedRight.sl_ph ?? placeholderSlY}px`;
          } else if (keepSlPhAliveForDrag) {
            slPlaceholderBtnRef.current.style.display = 'block';
            slPlaceholderBtnRef.current.style.visibility = 'hidden';
            slPlaceholderBtnRef.current.style.pointerEvents = 'none';
          } else {
            slPlaceholderBtnRef.current.style.display = 'none';
            slPlaceholderBtnRef.current.style.visibility = '';
            slPlaceholderBtnRef.current.style.pointerEvents = '';
          }
        }

        // 4. Thin Vertical Connector Line
        if (connectorRef.current) {
          if (selectedEntryY !== null) {
            const activeTpY = hasTp && selectedTpY !== null ? selectedTpY : (resolvedRight.tp_ph ?? placeholderTpY);
            const activeSlY = hasSl && selectedSlY !== null ? selectedSlY : (resolvedRight.sl_ph ?? placeholderSlY);
            const cTop = Math.max(0, Math.min(selectedEntryY, activeTpY, activeSlY));
            const cBot = Math.min(plotHeight, Math.max(selectedEntryY, activeTpY, activeSlY));
            const cHeight = Math.max(0, cBot - cTop);
            connectorRef.current.style.display = cHeight > 1 ? 'block' : 'none';
            connectorRef.current.style.top = `${cTop}px`;
            connectorRef.current.style.height = `${cHeight}px`;
          } else {
            connectorRef.current.style.display = 'none';
          }
        }

        // 5. Right Price-Scale Badges (Entry, TP, SL) locked to line coordinates at 60fps
        const priceScaleItems: VerticalLayoutItem[] = [];
        if (entryLineVisible && selectedEntryY !== null) {
          priceScaleItems.push({
            id: 'ps:entry',
            y: selectedEntryY,
            locked: currentDragTarget === 'entry' || currentDragTarget === null,
          });
        }
        if (tpLineVisible && selectedTpY !== null) {
          priceScaleItems.push({
            id: 'ps:tp',
            y: selectedTpY,
            locked: currentDragTarget === 'tp',
          });
        }
        if (slLineVisible && selectedSlY !== null) {
          priceScaleItems.push({
            id: 'ps:sl',
            y: selectedSlY,
            locked: currentDragTarget === 'sl',
          });
        }

        const resolvedPriceScale = resolveNonOverlappingPositions(
          priceScaleItems,
          20,
          10,
          Math.max(20, plotHeight - 10)
        );

        if (entryPriceScaleBadgeRef.current) {
          const showEntryBadge = entryLineVisible && selectedEntryY !== null;
          entryPriceScaleBadgeRef.current.style.display = showEntryBadge ? 'flex' : 'none';
          if (showEntryBadge && selectedEntryY !== null) {
            entryPriceScaleBadgeRef.current.style.top = `${resolvedPriceScale['ps:entry'] ?? selectedEntryY}px`;
          }
        }
        if (entryPriceScaleTextRef.current) {
          entryPriceScaleTextRef.current.textContent = formatPrice(draft.entryPrice, displayDecimals);
        }

        if (tpPriceScaleBadgeRef.current) {
          const showTpBadge = tpLineVisible && selectedTpY !== null && typeof draft.takeProfit === 'number' && draft.takeProfit > 0;
          tpPriceScaleBadgeRef.current.style.display = showTpBadge ? 'flex' : 'none';
          if (showTpBadge && selectedTpY !== null) {
            tpPriceScaleBadgeRef.current.style.top = `${resolvedPriceScale['ps:tp'] ?? selectedTpY}px`;
          }
        }
        if (tpPriceScaleTextRef.current && typeof draft.takeProfit === 'number' && draft.takeProfit > 0) {
          tpPriceScaleTextRef.current.textContent = formatPrice(draft.takeProfit, displayDecimals);
        }

        if (slPriceScaleBadgeRef.current) {
          const showSlBadge = slLineVisible && selectedSlY !== null && typeof draft.stopLoss === 'number' && draft.stopLoss > 0;
          slPriceScaleBadgeRef.current.style.display = showSlBadge ? 'flex' : 'none';
          if (showSlBadge && selectedSlY !== null) {
            slPriceScaleBadgeRef.current.style.top = `${resolvedPriceScale['ps:sl'] ?? selectedSlY}px`;
          }
        }
        if (slPriceScaleTextRef.current && typeof draft.stopLoss === 'number' && draft.stopLoss > 0) {
          slPriceScaleTextRef.current.textContent = formatPrice(draft.stopLoss, displayDecimals);
        }
      }
    }

    // Verified linear price affine for O(1) Y projection when many order lines are open
    let orderPriceAffine: { p0: number; y0: number; slope: number } | null = null;
    const anchorP1 = activeOrd?.entryPrice || passiveList[0]?.entryPrice || refPrice;
    if (anchorP1 > 0) {
      try {
        const anchorP2 = anchorP1 * 1.005 + 0.01;
        const y1 = series.priceToCoordinate(anchorP1);
        const y2 = series.priceToCoordinate(anchorP2);
        if (typeof y1 === 'number' && typeof y2 === 'number' && Number.isFinite(y1) && Number.isFinite(y2)) {
          const slope = (y2 - y1) / (anchorP2 - anchorP1);
          const pCheck = anchorP1 * 0.9963 - 0.005;
          const yCheck = series.priceToCoordinate(pCheck);
          const yPred = y1 + (pCheck - anchorP1) * slope;
          if (typeof yCheck === 'number' && Number.isFinite(yCheck) && Math.abs(yCheck - yPred) < 0.15) {
            orderPriceAffine = { p0: anchorP1, y0: y1, slope };
          }
        }
      } catch {
        orderPriceAffine = null;
      }
    }
    const fastPriceToY = (px: number): number | null => {
      if (orderPriceAffine) {
        return orderPriceAffine.y0 + (px - orderPriceAffine.p0) * orderPriceAffine.slope;
      }
      try {
        const y = series.priceToCoordinate(px);
        return typeof y === 'number' && Number.isFinite(y) ? y : null;
      } catch {
        return null;
      }
    };

    // 5. Passive Order Labels + Unified Left-Side Non-Overlapping Placement
    const passiveCoords: Array<{ key: string; y: number }> = [];
    if (passiveList.length > 0) {
      for (let pi = 0; pi < passiveList.length; pi++) {
        const pOrd = passiveList[pi];
        const entryPy = fastPriceToY(pOrd.entryPrice);
        if (entryPy !== null && entryPy >= 16 && entryPy <= plotHeight - 4) {
          const key = `${pOrd.id}:entry`;
          passiveCoords.push({ key, y: entryPy });
          allLeftItems.push({ id: key, y: entryPy, locked: false });
        } else {
          const el = passiveLabelRefs.current.get(`${pOrd.id}:entry`);
          if (el && el.style.display !== 'none') el.style.display = 'none';
        }
        if (typeof pOrd.takeProfit === 'number' && pOrd.takeProfit > 0) {
          const tpPy = fastPriceToY(pOrd.takeProfit);
          const key = `${pOrd.id}:tp`;
          if (tpPy !== null && tpPy >= 16 && tpPy <= plotHeight - 4) {
            passiveCoords.push({ key, y: tpPy });
            allLeftItems.push({ id: key, y: tpPy, locked: false });
          } else {
            const el = passiveLabelRefs.current.get(key);
            if (el && el.style.display !== 'none') el.style.display = 'none';
          }
        }
        if (typeof pOrd.stopLoss === 'number' && pOrd.stopLoss > 0) {
          const slPy = fastPriceToY(pOrd.stopLoss);
          const key = `${pOrd.id}:sl`;
          if (slPy !== null && slPy >= 16 && slPy <= plotHeight - 4) {
            passiveCoords.push({ key, y: slPy });
            allLeftItems.push({ id: key, y: slPy, locked: false });
          } else {
            const el = passiveLabelRefs.current.get(key);
            if (el && el.style.display !== 'none') el.style.display = 'none';
          }
        }
      }

      const passivePnlSig = `${refPrice}|${cur}|${passiveList.length}|${isDarkThemeRef.current ? 1 : 0}|${passiveList
        .map((p) => `${p.id}:${typeof p.unrealizedPnl === 'number' ? p.unrealizedPnl : 'n'}`)
        .join(',')}`;
      if (force || passivePnlSig !== lastPassivePnlSigRef.current) {
        lastPassivePnlSigRef.current = passivePnlSig;
        for (const pOrd of passiveList) {
          const entryPnlEl = passivePnlRefs.current.get(`${pOrd.id}:entry`);
          if (entryPnlEl) {
            if (pOrd.status === 'pending') {
              entryPnlEl.textContent = '';
            } else {
              const pnl = getOpenPositionFloatingPnl(pOrd, refPrice, cur);
              entryPnlEl.textContent = formatCurrencyCompact(pnl, cur, { signed: true });
              entryPnlEl.style.color =
                pnl > 0
                  ? isDarkThemeRef.current
                    ? '#34d399'
                    : '#047857'
                  : pnl < 0
                  ? isDarkThemeRef.current
                    ? '#f87171'
                    : '#b91c1c'
                  : isDarkThemeRef.current
                  ? '#d4d4d4'
                  : '#131722';
            }
          }
          if (typeof pOrd.takeProfit === 'number' && pOrd.takeProfit > 0) {
            const tpPnlEl = passivePnlRefs.current.get(`${pOrd.id}:tp`);
            if (tpPnlEl) {
              const tpPnl = calculatePositionPnl(pOrd, pOrd.takeProfit, cur);
              tpPnlEl.textContent = formatCurrencyCompact(tpPnl, cur, { signed: true });
              tpPnlEl.style.color =
                tpPnl >= 0
                  ? isDarkThemeRef.current
                    ? '#34d399'
                    : '#047857'
                  : isDarkThemeRef.current
                  ? '#f87171'
                  : '#b91c1c';
            }
          }
          if (typeof pOrd.stopLoss === 'number' && pOrd.stopLoss > 0) {
            const slPnlEl = passivePnlRefs.current.get(`${pOrd.id}:sl`);
            if (slPnlEl) {
              const slPnl = calculatePositionPnl(pOrd, pOrd.stopLoss, cur);
              slPnlEl.textContent = formatCurrencyCompact(slPnl, cur, { signed: true });
              slPnlEl.style.color =
                slPnl >= 0
                  ? isDarkThemeRef.current
                    ? '#34d399'
                    : '#047857'
                  : isDarkThemeRef.current
                  ? '#f87171'
                  : '#b91c1c';
            }
          }
        }
      }
    } else {
      lastPassivePnlSigRef.current = '';
    }

    const combinedLeftSig = `${plotHeight}|${allLeftItems
      .map((it) => `${it.id}:${Math.round(it.y * 2)}:${it.locked ? 1 : 0}`)
      .join(',')}`;

    if (force || selectedDirty || combinedLeftSig !== lastPassiveSigRef.current) {
      lastPassiveSigRef.current = combinedLeftSig;
      const resolvedLeft = resolveNonOverlappingPositions(
        allLeftItems,
        23,
        24,
        Math.max(28, plotHeight - 6)
      );

      if (hasSelected) {
        if (entryPillRef.current) {
          entryPillRef.current.style.display = selectedEntryVisible ? 'inline-flex' : 'none';
          if (selectedEntryVisible && selectedEntryY !== null) {
            entryPillRef.current.style.top = `${resolvedLeft['sel:entry'] ?? selectedEntryY}px`;
          }
        }
        if (tpPillRef.current) {
          tpPillRef.current.style.display = selectedTpVisible ? 'inline-flex' : 'none';
          if (selectedTpVisible && selectedTpY !== null) {
            tpPillRef.current.style.top = `${resolvedLeft['sel:tp'] ?? selectedTpY}px`;
          }
        }
        if (slPillRef.current) {
          slPillRef.current.style.display = selectedSlVisible ? 'inline-flex' : 'none';
          if (selectedSlVisible && selectedSlY !== null) {
            slPillRef.current.style.top = `${resolvedLeft['sel:sl'] ?? selectedSlY}px`;
          }
        }
      }

      for (const { key, y: rawY } of passiveCoords) {
        const labelEl = passiveLabelRefs.current.get(key);
        if (labelEl) {
          if (labelEl.style.display !== 'inline-flex') labelEl.style.display = 'inline-flex';
          const nextTop = `${resolvedLeft[key] ?? rawY}px`;
          if (labelEl.style.top !== nextTop) labelEl.style.top = nextTop;
        }
      }
    }
  }, [seriesRef, containerRef]);

  // Event-driven coordinate sync (replaces infinite 60fps idle RAF loop!).
  // Locks order lines & P&L tags cleanly during pan, pinch zoom, vertical axis drag, kinetic coast, and live ticks
  // with ZERO idle CPU usage when the chart is stationary.
  useEffect(() => {
    if (!ord && passiveOrders.length === 0) return;

    syncDomPositions(true);

    const chart = chartRef.current;
    const container = containerRef.current;
    let rafId: number | null = null;
    let settleRafId: number | null = null;

    const scheduleSync = () => {
      if (rafId !== null) return;
      rafId = requestAnimationFrame(() => {
        rafId = null;
        syncDomPositions(false);
      });
    };

    const startSettleBurst = () => {
      if (settleRafId !== null) {
        cancelAnimationFrame(settleRafId);
        settleRafId = null;
      }
      const startTs = performance.now();
      let stableFrames = 0;
      let lastAnchorY: number | null = null;
      const step = () => {
        syncDomPositions(false);
        const series = seriesRef.current;
        const samplePx =
          liveDraftRef.current?.entryPrice ??
          ordRef.current?.entryPrice ??
          passiveOrdersRef.current[0]?.entryPrice ??
          livePriceRef.current ??
          0;
        let curAnchorY: number | null = null;
        if (series && samplePx > 0) {
          try {
            const py = series.priceToCoordinate(samplePx);
            if (typeof py === 'number' && Number.isFinite(py)) curAnchorY = py;
          } catch {
            // ignore
          }
        }
        if (lastAnchorY !== null && curAnchorY !== null && Math.abs(curAnchorY - lastAnchorY) < 0.08) {
          stableFrames += 1;
        } else {
          stableFrames = 0;
        }
        lastAnchorY = curAnchorY;
        if (performance.now() - startTs < 480 && stableFrames < 4) {
          settleRafId = requestAnimationFrame(step);
        } else {
          settleRafId = null;
        }
      };
      settleRafId = requestAnimationFrame(step);
    };

    const timeScale = chart?.timeScale();
    try {
      timeScale?.subscribeVisibleLogicalRangeChange(scheduleSync);
    } catch {
      // ignore
    }

    const onContainerMove = () => scheduleSync();
    const onContainerInteractEnd = () => startSettleBurst();
    if (container) {
      container.addEventListener('pointermove', onContainerMove, { passive: true });
      container.addEventListener('touchmove', onContainerMove, { passive: true });
      container.addEventListener('wheel', onContainerInteractEnd, { passive: true });
      container.addEventListener('pointerup', onContainerInteractEnd, { passive: true });
      container.addEventListener('touchend', onContainerInteractEnd, { passive: true });
      container.addEventListener('pointercancel', onContainerInteractEnd, { passive: true });
    }

    let ro: ResizeObserver | null = null;
    if (container && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleSync);
      ro.observe(container);
    }

    return () => {
      try {
        timeScale?.unsubscribeVisibleLogicalRangeChange(scheduleSync);
      } catch {
        // ignore
      }
      if (container) {
        container.removeEventListener('pointermove', onContainerMove);
        container.removeEventListener('touchmove', onContainerMove);
        container.removeEventListener('wheel', onContainerInteractEnd);
        container.removeEventListener('pointerup', onContainerInteractEnd);
        container.removeEventListener('touchend', onContainerInteractEnd);
        container.removeEventListener('pointercancel', onContainerInteractEnd);
      }
      ro?.disconnect();
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (settleRafId !== null) cancelAnimationFrame(settleRafId);
    };
  }, [ord?.id, ord?.status, ord?.side, ord?.lots, ord?.decimals, ord?.unrealizedPnl, draftValues, passiveOrders, livePrice, priceScaleWidth, priceDecimals, bottomOffset, currency, isDarkTheme, orderLineStyle, isDraftEntryDraggable, isNewDraftOrder, syncDomPositions, chartRef, containerRef, seriesRef]);

  const emitLiveDraftUpdate = useCallback(
    (targetOrd: BacktestPosition, target: DragTarget, nextPrice: number) => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - lastLiveEmitTsRef.current < 48) return;
      lastLiveEmitTsRef.current = now;
      if (target === 'tp') {
        onUpdateDraftRef.current({ takeProfit: nextPrice });
      } else if (target === 'sl') {
        onUpdateDraftRef.current({ stopLoss: nextPrice });
      } else if (
        target === 'entry' &&
        (targetOrd.status === 'pending' || isDraftEntryDraggableRef.current)
      ) {
        onUpdateDraftRef.current({ entryPrice: nextPrice });
      }
    },
    []
  );

  const computeConstrainedPrice = useCallback(
    (targetOrd: BacktestPosition, target: DragTarget, clientY: number): number | null => {
      const series = seriesRef.current;
      const container = containerRef.current;
      if (!series || !container) return null;

      const rect = container.getBoundingClientRect();
      const bottomInset = bottomOffsetRef.current > 0 ? bottomOffsetRef.current + 26 : 26;
      const plotHeight = Math.max(120, (container.clientHeight || rect.height) - bottomInset);
      const minDragY = Math.min(12, Math.round(plotHeight * 0.1));
      const maxDragY = Math.max(24, plotHeight - 10);
      const localY = Math.max(minDragY, Math.min(maxDragY, clientY - rect.top));

      let rawPrice: number | null = null;
      try {
        const p = series.coordinateToPrice(localY);
        if (typeof p === 'number' && Number.isFinite(p) && p > 0) {
          rawPrice = p;
        }
      } catch {
        rawPrice = null;
      }
      if (rawPrice === null) return null;

      const minStep = Math.pow(10, -targetOrd.decimals);
      const draft = liveDraftRef.current;
      const curEntry =
        draft && draft.orderId === targetOrd.id ? draft.entryPrice : targetOrd.entryPrice;
      const curMarket =
        livePriceRef.current && livePriceRef.current > 0
          ? livePriceRef.current
          : symbolInfoRef.current.defaultPrice || curEntry;
      const anchor =
        targetOrd.status === 'pending' || isDraftEntryDraggableRef.current
          ? curEntry
          : curMarket;
      const isBuy = targetOrd.side === 'BUY';

      if (target === 'tp') {
        const clamped = isBuy
          ? Math.max(anchor + minStep, rawPrice)
          : Math.min(Math.max(minStep, anchor - minStep), rawPrice);
        return Number(clamped.toFixed(targetOrd.decimals));
      }

      if (target === 'sl') {
        const clamped = isBuy
          ? Math.min(Math.max(minStep, anchor - minStep), rawPrice)
          : Math.max(anchor + minStep, rawPrice);
        return Number(clamped.toFixed(targetOrd.decimals));
      }

      return Number(Math.max(minStep, rawPrice).toFixed(targetOrd.decimals));
    },
    [seriesRef, containerRef]
  );

  const releaseChartLock = useCallback(() => {
    const chart = chartRef.current;
    if (!chart) return;
    try {
      chart.applyOptions({
        handleScroll: {
          mouseWheel: true,
          pressedMouseMove: true,
          horzTouchDrag: true,
          vertTouchDrag: true,
        },
        handleScale: {
          axisPressedMouseMove: true,
          mouseWheel: true,
          pinch: true,
          axisDoubleClickReset: true,
        },
      });
    } catch {
      // ignore
    }
  }, [chartRef]);

  const getEffectiveDragClientY = useCallback(
    (targetOrd: BacktestPosition, target: DragTarget, rawClientY: number): number => {
      const container = containerRef.current;
      const series = seriesRef.current;
      if (!container || !series) return rawClientY;

      const rect = container.getBoundingClientRect();
      const bottomInset = bottomOffsetRef.current > 0 ? bottomOffsetRef.current + 26 : 26;
      const plotHeight = Math.max(120, (container.clientHeight || rect.height) - bottomInset);
      const relY = rawClientY - rect.top;
      const topTriggerY = Math.min(88, Math.max(44, Math.round(plotHeight * 0.24)));
      const bottomTriggerY = Math.max(topTriggerY + 40, plotHeight - 28);

      const isBuy = targetOrd.side === 'BUY';
      const draft = liveDraftRef.current;
      const curEntry = draft && draft.orderId === targetOrd.id ? draft.entryPrice : targetOrd.entryPrice;
      const curMarket =
        livePriceRef.current && livePriceRef.current > 0
          ? livePriceRef.current
          : symbolInfoRef.current.defaultPrice || curEntry;
      const anchor =
        targetOrd.status === 'pending' || isDraftEntryDraggableRef.current
          ? curEntry
          : curMarket;
      let anchorY: number | null = null;
      try {
        const ay = series.priceToCoordinate(anchor);
        if (typeof ay === 'number' && Number.isFinite(ay)) anchorY = ay;
      } catch {
        anchorY = null;
      }

      const canGoAboveTop =
        target === 'entry' ||
        (isBuy ? target === 'tp' : target === 'sl') ||
        (anchorY !== null && anchorY < topTriggerY);
      const canGoBelowBottom =
        target === 'entry' ||
        (isBuy ? target === 'sl' : target === 'tp') ||
        (anchorY !== null && anchorY > bottomTriggerY);

      if (relY < topTriggerY && canGoAboveTop) {
        return rect.top + topTriggerY;
      }
      if (relY > bottomTriggerY && canGoBelowBottom) {
        return rect.top + bottomTriggerY;
      }
      return rawClientY;
    },
    [containerRef, seriesRef]
  );

  // Smooth edge auto-panning while dragging SL/TP near top header or bottom edge
  useEffect(() => {
    if (!activeDrag) return;
    let rafId = 0;

    const tickPan = () => {
      const ds = dragStateRef.current;
      const clientY = pointerClientYRef.current;
      const chart = chartRef.current;
      const series = seriesRef.current;
      const container = containerRef.current;

      if (ds && clientY !== null && chart && series && container && liveDraftRef.current) {
        const rect = container.getBoundingClientRect();
        const bottomInset = bottomOffsetRef.current > 0 ? bottomOffsetRef.current + 26 : 26;
        const plotHeight = Math.max(120, (container.clientHeight || rect.height) - bottomInset);
        const relY = clientY - rect.top;
        const topTriggerY = Math.min(88, Math.max(44, Math.round(plotHeight * 0.24)));
        const bottomTriggerY = Math.max(topTriggerY + 40, plotHeight - 28);

        const isBuy = ds.order.side === 'BUY';
        const draft = liveDraftRef.current;
        const curEntry = draft.orderId === ds.order.id ? draft.entryPrice : ds.order.entryPrice;
        const curMarket =
          livePriceRef.current && livePriceRef.current > 0
            ? livePriceRef.current
            : symbolInfoRef.current.defaultPrice || curEntry;
        const anchor =
          ds.order.status === 'pending' || isDraftEntryDraggableRef.current
            ? curEntry
            : curMarket;
        let anchorY: number | null = null;
        try {
          const ay = series.priceToCoordinate(anchor);
          if (typeof ay === 'number' && Number.isFinite(ay)) anchorY = ay;
        } catch {
          anchorY = null;
        }

        const canGoAboveTop =
          ds.target === 'entry' ||
          (isBuy ? ds.target === 'tp' : ds.target === 'sl') ||
          (anchorY !== null && anchorY < topTriggerY);
        const canGoBelowBottom =
          ds.target === 'entry' ||
          (isBuy ? ds.target === 'sl' : ds.target === 'tp') ||
          (anchorY !== null && anchorY > bottomTriggerY);

        let panDirection: -1 | 0 | 1 = 0;
        let panIntensity = 0;

        if (relY < topTriggerY && canGoAboveTop) {
          panDirection = 1;
          panIntensity = Math.min(1.6, (topTriggerY - relY) / 48);
        } else if (relY > bottomTriggerY && canGoBelowBottom) {
          panDirection = -1;
          panIntensity = Math.min(1.6, (relY - bottomTriggerY) / 36);
        }

        if (panDirection !== 0) {
          try {
            const ps = chart.priceScale('right');
            let vr = ps.getVisibleRange();
            if (!vr || typeof vr.from !== 'number' || typeof vr.to !== 'number' || vr.to <= vr.from) {
              const pTop = series.coordinateToPrice(0);
              const pBot = series.coordinateToPrice(plotHeight);
              if (
                typeof pTop === 'number' &&
                typeof pBot === 'number' &&
                Number.isFinite(pTop) &&
                Number.isFinite(pBot) &&
                pTop > pBot
              ) {
                vr = { from: pBot, to: pTop };
              }
            }

            if (vr && vr.to > vr.from) {
              const span = vr.to - vr.from;
              const step = span * (0.007 + panIntensity * 0.018);
              const minStep = Math.pow(10, -ds.order.decimals);
              const nextFrom =
                panDirection > 0
                  ? vr.from + step
                  : Math.max(minStep, vr.from - step);
              const nextTo = nextFrom + span;

              ps.setAutoScale(false);
              ps.setVisibleRange({ from: nextFrom, to: nextTo });
              onDisableAutoScaleRef.current?.();

              const effectiveClientY = getEffectiveDragClientY(ds.order, ds.target, clientY);
              const updatedPrice = computeConstrainedPrice(ds.order, ds.target, effectiveClientY);
              if (updatedPrice !== null) {
                if (ds.target === 'tp') {
                  liveDraftRef.current.takeProfit = updatedPrice;
                } else if (ds.target === 'sl') {
                  liveDraftRef.current.stopLoss = updatedPrice;
                } else if (
                  ds.target === 'entry' &&
                  (ds.order.status === 'pending' || isDraftEntryDraggableRef.current)
                ) {
                  liveDraftRef.current.entryPrice = updatedPrice;
                }
                syncDomPositions(true);
                emitLiveDraftUpdate(ds.order, ds.target, updatedPrice);
              }
            }
          } catch {
            // ignore price scale range race
          }
        }
      }

      rafId = requestAnimationFrame(tickPan);
    };

    rafId = requestAnimationFrame(tickPan);
    return () => cancelAnimationFrame(rafId);
  }, [activeDrag, chartRef, seriesRef, containerRef, computeConstrainedPrice, emitLiveDraftUpdate, getEffectiveDragClientY, syncDomPositions]);

  // Window-level pointer listeners for zero-lag, never-dropped dragging (even when promoting +TP / +SL)
  useEffect(() => {
    const handleWinMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds) return;
      pointerClientYRef.current = e.clientY;
      if (Math.abs(e.clientY - ds.startY) > 2) {
        ds.didMove = true;
      }
      const effectiveClientY = getEffectiveDragClientY(ds.order, ds.target, e.clientY);
      const nextPrice = computeConstrainedPrice(ds.order, ds.target, effectiveClientY);
      if (nextPrice === null || !liveDraftRef.current) return;

      if (ds.target === 'tp') {
        liveDraftRef.current.takeProfit = nextPrice;
      } else if (ds.target === 'sl') {
        liveDraftRef.current.stopLoss = nextPrice;
      } else if (
        ds.target === 'entry' &&
        (ds.order.status === 'pending' || isDraftEntryDraggableRef.current)
      ) {
        liveDraftRef.current.entryPrice = nextPrice;
      }
      // Immediate DOM sync via rAF cache bypass — zero App/Chart React re-render
      syncDomPositions(false);
      emitLiveDraftUpdate(ds.order, ds.target, nextPrice);
    };

    const handleWinEnd = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds) return;

      if (ds.captureEl && ds.pointerId !== null) {
        try {
          if (ds.captureEl.hasPointerCapture?.(ds.pointerId)) {
            ds.captureEl.releasePointerCapture(ds.pointerId);
          }
        } catch {
          // ignore
        }
      }

      const effectiveClientY = getEffectiveDragClientY(ds.order, ds.target, e.clientY);
      const finalPrice = computeConstrainedPrice(ds.order, ds.target, effectiveClientY);
      if (finalPrice !== null && liveDraftRef.current) {
        if (ds.target === 'tp') {
          liveDraftRef.current.takeProfit = finalPrice;
        } else if (ds.target === 'sl') {
          liveDraftRef.current.stopLoss = finalPrice;
        } else if (
          ds.target === 'entry' &&
          (ds.order.status === 'pending' || isDraftEntryDraggableRef.current)
        ) {
          liveDraftRef.current.entryPrice = finalPrice;
        }
      }

      const committedDraft = liveDraftRef.current;
      dragStateRef.current = null;
      pointerClientYRef.current = null;
      setActiveDrag(null);
      releaseChartLock();
      syncDomPositions(true);

      if (committedDraft) {
        if (ds.target === 'tp') {
          onUpdateDraftRef.current({ takeProfit: committedDraft.takeProfit });
        } else if (ds.target === 'sl') {
          onUpdateDraftRef.current({ stopLoss: committedDraft.stopLoss });
        } else if (
          ds.target === 'entry' &&
          (ds.order.status === 'pending' || isDraftEntryDraggableRef.current)
        ) {
          onUpdateDraftRef.current({ entryPrice: committedDraft.entryPrice });
        }
      }
    };

    window.addEventListener('pointermove', handleWinMove, { passive: true });
    window.addEventListener('pointerup', handleWinEnd);
    window.addEventListener('pointercancel', handleWinEnd);
    return () => {
      window.removeEventListener('pointermove', handleWinMove);
      window.removeEventListener('pointerup', handleWinEnd);
      window.removeEventListener('pointercancel', handleWinEnd);
      if (dragStateRef.current) {
        dragStateRef.current = null;
        pointerClientYRef.current = null;
        releaseChartLock();
      }
    };
  }, [computeConstrainedPrice, emitLiveDraftUpdate, getEffectiveDragClientY, releaseChartLock, syncDomPositions]);

  const handleDragStart = useCallback(
    (e: React.PointerEvent<HTMLElement>, targetOrd: BacktestPosition, target: DragTarget) => {
      e.stopPropagation();
      e.preventDefault();
      try {
        chartRef.current?.applyOptions({
          handleScroll: false,
          handleScale: false,
        });
      } catch {
        // ignore
      }

      const captureEl = e.currentTarget as HTMLElement;
      try {
        captureEl.setPointerCapture?.(e.pointerId);
      } catch {
        // ignore
      }

      const startedFromPlaceholder = Boolean(
        liveDraftRef.current &&
          ((target === 'tp' && liveDraftRef.current.takeProfit === null) ||
            (target === 'sl' && liveDraftRef.current.stopLoss === null))
      );

      pointerClientYRef.current = e.clientY;
      dragStateRef.current = {
        target,
        order: targetOrd,
        startY: e.clientY,
        didMove: false,
        pointerId: e.pointerId,
        captureEl,
        startedFromPlaceholder,
      };
      setActiveDrag(target);

      // If starting from +TP or +SL placeholder, immediately initialize at pointer price via pure DOM
      if (liveDraftRef.current) {
        const initPrice = computeConstrainedPrice(targetOrd, target, e.clientY);
        if (initPrice !== null) {
          if (target === 'tp' && liveDraftRef.current.takeProfit === null) {
            liveDraftRef.current.takeProfit = initPrice;
            syncDomPositions(true);
          } else if (target === 'sl' && liveDraftRef.current.stopLoss === null) {
            liveDraftRef.current.stopLoss = initPrice;
            syncDomPositions(true);
          }
        }
      }
    },
    [chartRef, computeConstrainedPrice, syncDomPositions]
  );

  if (isPenDrawingActive || isCutMode || (!ord && passiveOrders.length === 0)) {
    return null;
  }

  const isBuy = ord?.side === 'BUY';
  const isPending = ord?.status === 'pending';
  const entryColor = isPending ? '#ea580c' : isBuy ? '#089981' : '#dc2626';
  const dividerBorderClass = isDarkTheme ? 'border-[#363a45]' : 'border-[#e5e5e5]';
  const closeBtnClass = isDarkTheme
    ? 'text-[#8a8a8a] hover:bg-[#dc2626] hover:text-white'
    : 'text-[#737373] hover:bg-[#dc2626] hover:text-white';

  const connectorRightOffset = priceScaleWidth + 14;
  const placeholderRightOffset = priceScaleWidth + 28;
  const overlayBottomInsetPx = bottomOffset > 0 ? bottomOffset + 26 : 26;

  return (
    <div
      id="backtest_chart_order_overlay"
      style={{ bottom: `${overlayBottomInsetPx}px` }}
      className={`absolute inset-x-0 top-0 ${activeDrag ? 'z-40' : 'z-22'} pointer-events-none select-none overflow-hidden`}
    >
      {/* Passive / Unselected Active Orders: Green/Red Tag + light Fintech-Chip PnL Above Thin Line */}
      {passiveOrders.map((pOrd) => {
        const pIsBuy = pOrd.side === 'BUY';
        const pIsPending = pOrd.status === 'pending';
        const pEntryColor = pIsPending ? '#ea580c' : pIsBuy ? '#089981' : '#dc2626';
        const labelText = pIsPending
          ? `${pOrd.orderType.replace('_', ' ')} ${pOrd.lots.toFixed(2)}`
          : `${pOrd.side} ${pOrd.lots.toFixed(2)}`;
        const entryKey = `${pOrd.id}:entry`;
        const tpKey = `${pOrd.id}:tp`;
        const slKey = `${pOrd.id}:sl`;
        const hasTp = typeof pOrd.takeProfit === 'number' && pOrd.takeProfit > 0;
        const hasSl = typeof pOrd.stopLoss === 'number' && pOrd.stopLoss > 0;

        return (
          <React.Fragment key={pOrd.id}>
            <button
              type="button"
              ref={(el) => {
                if (el) passiveLabelRefs.current.set(entryKey, el);
                else passiveLabelRefs.current.delete(entryKey);
              }}
              onClick={(e) => {
                e.stopPropagation();
                onSelectOrder?.(pOrd);
              }}
              onPointerDown={(e) => e.stopPropagation()}
              style={{
                display: 'none',
                left: '8px',
              }}
              title={`Ketuk untuk edit ${labelText}`}
              className="absolute -translate-y-full -mt-[3px] pointer-events-auto cursor-pointer items-stretch fintech-chip rounded-lg p-0 overflow-hidden uppercase tracking-tight leading-none select-none z-10 transition-transform active:scale-95"
            >
              <span
                style={{ backgroundColor: pEntryColor }}
                className="px-2 py-[3.5px] text-[10.5px] font-bold text-white whitespace-nowrap flex items-center"
              >
                {labelText}
              </span>
              {!pIsPending && (
                <span
                  ref={(el) => {
                    if (el) passivePnlRefs.current.set(entryKey, el);
                    else passivePnlRefs.current.delete(entryKey);
                  }}
                  className={`border-l px-2 py-[3.5px] font-mono-num text-[11px] font-extrabold normal-case tabular-nums whitespace-nowrap flex items-center ${dividerBorderClass}`}
                />
              )}
            </button>
            {hasTp && (
              <button
                type="button"
                ref={(el) => {
                  if (el) passiveLabelRefs.current.set(tpKey, el);
                  else passiveLabelRefs.current.delete(tpKey);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectOrder?.(pOrd);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  display: 'none',
                  left: '8px',
                }}
                className="absolute -translate-y-full -mt-[3px] pointer-events-auto cursor-pointer items-stretch fintech-chip rounded-md p-0 overflow-hidden uppercase tracking-tight leading-none select-none z-10 transition-transform active:scale-95"
              >
                <span className="bg-[#089981] text-white px-1.5 py-[3px] text-[10px] font-bold whitespace-nowrap flex items-center">
                  TP
                </span>
                <span
                  ref={(el) => {
                    if (el) passivePnlRefs.current.set(tpKey, el);
                    else passivePnlRefs.current.delete(tpKey);
                  }}
                  className={`border-l px-1.5 py-[3px] font-mono-num text-[10.5px] font-bold normal-case tabular-nums whitespace-nowrap flex items-center ${dividerBorderClass}`}
                />
              </button>
            )}
            {hasSl && (
              <button
                type="button"
                ref={(el) => {
                  if (el) passiveLabelRefs.current.set(slKey, el);
                  else passiveLabelRefs.current.delete(slKey);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectOrder?.(pOrd);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  display: 'none',
                  left: '8px',
                }}
                className="absolute -translate-y-full -mt-[3px] pointer-events-auto cursor-pointer items-stretch fintech-chip rounded-md p-0 overflow-hidden uppercase tracking-tight leading-none select-none z-10 transition-transform active:scale-95"
              >
                <span className="bg-[#dc2626] text-white px-1.5 py-[3px] text-[10px] font-bold whitespace-nowrap flex items-center">
                  SL
                </span>
                <span
                  ref={(el) => {
                    if (el) passivePnlRefs.current.set(slKey, el);
                    else passivePnlRefs.current.delete(slKey);
                  }}
                  className={`border-l px-1.5 py-[3px] font-mono-num text-[10.5px] font-bold normal-case tabular-nums whitespace-nowrap flex items-center ${dividerBorderClass}`}
                />
              </button>
            )}
          </React.Fragment>
        );
      })}

      {ord && draftValues && (
        <>
          {/* 1. Thin Vertical Connector Line */}
          <div
            ref={connectorRef}
            style={{
              display: 'none',
              right: `${connectorRightOffset}px`,
            }}
            className={`absolute w-[1px] -translate-x-1/2 pointer-events-none ${
              isDarkTheme ? 'bg-[#e5e5e5]/35' : 'bg-[#131722]/25'
            }`}
          />

          {/* 2. Entry Line, Hit Strip, Drag Dot & Green/Red Tag + light Label */}
          <div
            ref={entryLineRef}
            style={{
              display: 'none',
              left: 0,
              right: `${priceScaleWidth}px`,
              borderTopWidth: '1px',
              borderColor: entryColor,
              borderStyle: orderLineStyle,
              opacity: 0.85,
            }}
            className="absolute h-0 pointer-events-none"
            aria-hidden="true"
          />

          <div
            ref={entryLineHitRef}
            style={{
              display: 'none',
              left: 0,
              right: `${priceScaleWidth}px`,
            }}
            onPointerDown={(e) => handleDragStart(e, ord, 'entry')}
            title="Geser naik/turun untuk pindahkan lokasi entry"
            className="absolute h-5 -translate-y-1/2 pointer-events-auto touch-none cursor-ns-resize z-10"
          />

          <div
            ref={entryDotRef}
            style={{
              display: 'none',
              right: `${connectorRightOffset}px`,
            }}
            onPointerDown={
              isPending || isDraftEntryDraggable
                ? (e) => handleDragStart(e, ord, 'entry')
                : undefined
            }
            title={isPending || isDraftEntryDraggable ? 'Geser untuk ubah lokasi entry' : undefined}
            className={`absolute w-7 h-7 translate-x-1/2 -translate-y-1/2 items-center justify-center z-20 ${
              isPending || isDraftEntryDraggable
                ? 'pointer-events-auto touch-none cursor-ns-resize'
                : 'pointer-events-none'
            }`}
          >
            <span
              className={`w-2.5 h-2.5 rounded-full transition-transform ${
                activeDrag === 'entry' ? 'scale-125' : ''
              }`}
              style={{ backgroundColor: entryColor }}
            />
          </div>

          <div
            ref={entryPillRef}
            style={{
              display: 'none',
              left: '8px',
            }}
            onPointerDown={
              isPending || isDraftEntryDraggable
                ? (e) => handleDragStart(e, ord, 'entry')
                : (e) => e.stopPropagation()
            }
            title={
              isPending || isDraftEntryDraggable
                ? 'Geser naik/turun untuk pindahkan lokasi entry'
                : undefined
            }
            className={`absolute -translate-y-full -mt-[3px] pointer-events-auto items-stretch fintech-chip rounded-lg p-0 overflow-hidden uppercase tracking-tight leading-none select-none z-20 ${
              isPending || isDraftEntryDraggable ? 'touch-none cursor-ns-resize' : ''
            }`}
          >
            <span
              style={{ backgroundColor: entryColor }}
              className="px-2 py-[3.5px] text-[10.5px] font-bold text-white whitespace-nowrap flex items-center"
            >
              {isPending
                ? ord.orderType.replace('_', ' ')
                : isNewDraftOrder
                ? ord.side
                : `${ord.side} ${ord.lots.toFixed(2)}`}
            </span>
            <span
              ref={entryPnlTextRef}
              className={`border-l px-2 py-[3.5px] font-mono-num text-[11px] font-extrabold normal-case tabular-nums whitespace-nowrap flex items-center ${dividerBorderClass}`}
            />
            {!isNewDraftOrder && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseOrder(ord);
                }}
                onPointerDown={(e) => e.stopPropagation()}
                title={isPending ? 'Batalkan pending order' : 'Tutup order'}
                className={`px-1.5 inline-flex items-center justify-center border-l cursor-pointer transition-colors ${dividerBorderClass} ${closeBtnClass}`}
              >
                <X className="w-3 h-3 stroke-[1]" />
              </button>
            )}
          </div>

          {/* 3. TP Line, Drag Dot, Green Tag + light Label & +TP */}
          <div
            ref={tpLineRef}
            style={{
              display: 'none',
              left: 0,
              right: `${priceScaleWidth}px`,
              borderStyle: orderLineStyle,
            }}
            className="absolute border-t border-[#089981]/75 pointer-events-none"
          />

          <div
            ref={tpDotWrapRef}
            style={{
              display: 'none',
              right: `${connectorRightOffset}px`,
            }}
            onPointerDown={(e) => handleDragStart(e, ord, 'tp')}
            title="Geser untuk ubah Take Profit"
            className="absolute w-7 h-7 translate-x-1/2 -translate-y-1/2 flex items-center justify-center pointer-events-auto touch-none cursor-ns-resize z-20"
          >
            <span
              className={`w-3 h-3 rounded-full border-2 border-[#089981] bg-[#ffffff] transition-transform ${
                activeDrag === 'tp' ? 'scale-125' : ''
              }`}
            />
          </div>

          <div
            ref={tpPillRef}
            style={{
              display: 'none',
              left: '8px',
            }}
            onPointerDown={(e) => handleDragStart(e, ord, 'tp')}
            title="Geser naik/turun untuk atur Take Profit"
            className="absolute -translate-y-full -mt-[3px] pointer-events-auto touch-none cursor-ns-resize items-stretch fintech-chip rounded-md p-0 overflow-hidden uppercase tracking-tight leading-none select-none z-20"
          >
            <span className="bg-[#089981] text-white px-1.5 py-[3px] text-[10px] font-bold whitespace-nowrap flex items-center">
              TP
            </span>
            <span
              ref={tpPnlTextRef}
              className={`border-l px-1.5 py-[3px] font-mono-num text-[10.5px] font-bold normal-case tabular-nums whitespace-nowrap flex items-center ${dividerBorderClass}`}
            />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (liveDraftRef.current) {
                  liveDraftRef.current.takeProfit = null;
                  syncDomPositions(true);
                }
                onUpdateDraft({ takeProfit: null });
              }}
              onPointerDown={(e) => e.stopPropagation()}
              title="Hapus Take Profit"
              className={`px-1.5 inline-flex items-center justify-center border-l cursor-pointer transition-colors ${dividerBorderClass} ${closeBtnClass}`}
            >
              <X className="w-3 h-3 stroke-[1]" />
            </button>
          </div>

          <div
            ref={tpPlaceholderDotRef}
            style={{
              display: 'none',
              right: `${connectorRightOffset}px`,
            }}
            onPointerDown={(e) => handleDragStart(e, ord, 'tp')}
            className="absolute w-7 h-7 translate-x-1/2 -translate-y-1/2 flex items-center justify-center pointer-events-auto touch-none cursor-ns-resize z-20"
          >
            <span className="w-3 h-3 rounded-full border-2 border-[#089981] bg-[#ffffff]" />
          </div>

          <button
            ref={tpPlaceholderBtnRef}
            type="button"
            style={{
              display: 'none',
              right: `${placeholderRightOffset}px`,
            }}
            onPointerDown={(e) => handleDragStart(e, ord, 'tp')}
            title="Tarik atau ketuk untuk pasang Take Profit"
            className={`absolute -translate-y-1/2 pointer-events-auto touch-none cursor-ns-resize fintech-chip rounded-md px-2 py-[3px] text-[10px] font-mono-num font-bold uppercase tracking-tight leading-none select-none ${
              isDarkTheme ? 'text-[#34d399]' : 'text-[#047857]'
            }`}
          >
            + TP
          </button>

          {/* 4. SL Line, Drag Dot, Red Tag + light Label & +SL */}
          <div
            ref={slLineRef}
            style={{
              display: 'none',
              left: 0,
              right: `${priceScaleWidth}px`,
              borderStyle: orderLineStyle,
            }}
            className="absolute border-t border-[#dc2626]/75 pointer-events-none"
          />

          <div
            ref={slDotWrapRef}
            style={{
              display: 'none',
              right: `${connectorRightOffset}px`,
            }}
            onPointerDown={(e) => handleDragStart(e, ord, 'sl')}
            title="Geser untuk ubah Stop Loss"
            className="absolute w-7 h-7 translate-x-1/2 -translate-y-1/2 flex items-center justify-center pointer-events-auto touch-none cursor-ns-resize z-20"
          >
            <span
              className={`w-3 h-3 rounded-full border-2 border-[#dc2626] bg-[#ffffff] transition-transform ${
                activeDrag === 'sl' ? 'scale-125' : ''
              }`}
            />
          </div>

          <div
            ref={slPillRef}
            style={{
              display: 'none',
              left: '8px',
            }}
            onPointerDown={(e) => handleDragStart(e, ord, 'sl')}
            title="Geser naik/turun untuk atur Stop Loss"
            className="absolute -translate-y-full -mt-[3px] pointer-events-auto touch-none cursor-ns-resize items-stretch fintech-chip rounded-md p-0 overflow-hidden uppercase tracking-tight leading-none select-none z-20"
          >
            <span className="bg-[#dc2626] text-white px-1.5 py-[3px] text-[10px] font-bold whitespace-nowrap flex items-center">
              SL
            </span>
            <span
              ref={slPnlTextRef}
              className={`border-l px-1.5 py-[3px] font-mono-num text-[10.5px] font-bold normal-case tabular-nums whitespace-nowrap flex items-center ${dividerBorderClass}`}
            />
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (liveDraftRef.current) {
                  liveDraftRef.current.stopLoss = null;
                  syncDomPositions(true);
                }
                onUpdateDraft({ stopLoss: null });
              }}
              onPointerDown={(e) => e.stopPropagation()}
              title="Hapus Stop Loss"
              className={`px-1.5 inline-flex items-center justify-center border-l cursor-pointer transition-colors ${dividerBorderClass} ${closeBtnClass}`}
            >
              <X className="w-3 h-3 stroke-[1]" />
            </button>
          </div>

          <div
            ref={slPlaceholderDotRef}
            style={{
              display: 'none',
              right: `${connectorRightOffset}px`,
            }}
            onPointerDown={(e) => handleDragStart(e, ord, 'sl')}
            className="absolute w-7 h-7 translate-x-1/2 -translate-y-1/2 flex items-center justify-center pointer-events-auto touch-none cursor-ns-resize z-20"
          >
            <span className="w-3 h-3 rounded-full border-2 border-[#dc2626] bg-[#ffffff]" />
          </div>

          <button
            ref={slPlaceholderBtnRef}
            type="button"
            style={{
              display: 'none',
              right: `${placeholderRightOffset}px`,
            }}
            onPointerDown={(e) => handleDragStart(e, ord, 'sl')}
            title="Tarik atau ketuk untuk pasang Stop Loss"
            className={`absolute -translate-y-1/2 pointer-events-auto touch-none cursor-ns-resize fintech-chip rounded-md px-2 py-[3px] text-[10px] font-mono-num font-bold uppercase tracking-tight leading-none select-none ${
              isDarkTheme ? 'text-[#f87171]' : 'text-[#c81e1e]'
            }`}
          >
            + SL
          </button>

          {/* 5. Right Price-Scale Badges (Entry, TP, SL) aligned to price axis */}
          <div
            ref={entryPriceScaleBadgeRef}
            id="order_pricescale_entry_badge"
            style={{
              display: 'none',
              top: '0px',
              width: `${priceScaleWidth}px`,
              backgroundColor: entryColor,
            }}
            className={`absolute right-0 -translate-y-1/2 h-[19px] px-1.5 rounded-l-[5px] items-center justify-end pointer-events-none select-none font-mono-num text-[9.5px] font-extrabold tabular-nums tracking-tight text-[#ffffff] whitespace-nowrap transition-shadow ${
              activeDrag === 'entry'
                ? 'z-40 ring-1 ring-[#ffffff]/90 shadow-md border-l-[3px] border-[#ffffff]'
                : 'z-30 shadow-xs'
            }`}
          >
            <span ref={entryPriceScaleTextRef} />
          </div>

          <div
            ref={tpPriceScaleBadgeRef}
            id="order_pricescale_tp_badge"
            style={{
              display: 'none',
              top: '0px',
              width: `${priceScaleWidth}px`,
            }}
            className={`absolute right-0 -translate-y-1/2 h-[19px] px-1.5 rounded-l-[5px] bg-[#089981] items-center justify-end pointer-events-none select-none font-mono-num text-[9.5px] font-extrabold tabular-nums tracking-tight text-[#ffffff] whitespace-nowrap transition-shadow ${
              activeDrag === 'tp'
                ? 'z-40 ring-1 ring-[#ffffff]/90 shadow-md border-l-[3px] border-[#ffffff]'
                : 'z-30 shadow-xs'
            }`}
          >
            <span ref={tpPriceScaleTextRef} />
          </div>

          <div
            ref={slPriceScaleBadgeRef}
            id="order_pricescale_sl_badge"
            style={{
              display: 'none',
              top: '0px',
              width: `${priceScaleWidth}px`,
            }}
            className={`absolute right-0 -translate-y-1/2 h-[19px] px-1.5 rounded-l-[5px] bg-[#f23645] items-center justify-end pointer-events-none select-none font-mono-num text-[9.5px] font-extrabold tabular-nums tracking-tight text-[#ffffff] whitespace-nowrap transition-shadow ${
              activeDrag === 'sl'
                ? 'z-40 ring-1 ring-[#ffffff]/90 shadow-md border-l-[3px] border-[#ffffff]'
                : 'z-30 shadow-xs'
            }`}
          >
            <span ref={slPriceScaleTextRef} />
          </div>
        </>
      )}
    </div>
  );
});

BacktestChartOrderOverlay.displayName = 'BacktestChartOrderOverlay';
