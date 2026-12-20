import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowUp,
  ArrowUpToLine,
  Check,
  ChevronRight,
  Clock,
  Copy,
  EyeOff,
  GripVertical,
  Layers,
  ListTree,
  Lock,
  Magnet,
  MoreHorizontal,
  PaintBucket,
  Pencil,
  Settings,
  Trash2,
  Type,
  Unlock,
  X,
} from 'lucide-react';
import type {
  DrawingTemplateItem,
  EnginePenStroke,
  MagnetMode,
  PenLineStyle,
  StrokeControlHandle,
} from '../utils/drawingToolsEngine';
import {
  applyDrawingTemplateToStroke,
  deleteDrawingTemplate,
  getToolPointSpec,
  loadDrawingTemplates,
  normalizeAnnotationConfig,
  normalizeChannelConfig,
  normalizePitchforkConfig,
  normalizePositionToolConfig,
  resetStrokeStyleToDefault,
  saveDrawingTemplate,
  supportsAngleSnap,
} from '../utils/drawingToolsEngine';
import { getDrawingToolLabel } from './DrawingToolsBottomModal';
import { StylePickerSheet, AnchorRectLike } from './ColorPickerButton';
import { BTN_ACTIVE_FINTECH } from '../utils/buttonStyles';
import {
  DrawingTemplateMenuContent,
  SaveDrawingTemplateModal,
  TemplateGridPlusIcon,
} from './DrawingTemplateMenu';

export interface SelectionOverlayGeometry {
  handles: StrokeControlHandle[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  chartDrawWidth: number;
  chartDrawHeight: number;
}

interface DrawingSelectionOverlayProps {
  selectedStroke: EnginePenStroke | null;
  getLiveStroke?: (id: string) => EnginePenStroke | null;
  isDarkTheme: boolean;
  magnetMode: MagnetMode;
  isToolbarVisible?: boolean;
  topHudClearancePx?: number;
  bottomOverlayInset?: number;
  computeGeometry: (stroke: EnginePenStroke) => SelectionOverlayGeometry | null;
  onRegisterSyncDom: (fn: (() => void) | null) => void;
  onStartHandleDrag: (handle: StrokeControlHandle, e: React.PointerEvent<HTMLButtonElement>) => void;
  onOpenSettings: (initialTab?: 'style' | 'text' | 'coordinates' | 'visibility') => void;
  onOpenObjectTree?: () => void;
  onUpdateStroke: (updated: EnginePenStroke) => void;
  onToggleAngleSnap: (stroke: EnginePenStroke) => void;
  onCycleMagnetMode: () => void;
  onDuplicateStroke: (stroke: EnginePenStroke) => void;
  onDeleteStroke: (id: string) => void;
  onBringToFront: (id: string) => void;
  onSendToBack: (id: string) => void;
  onBringForward?: (id: string) => void;
  onSendBackward?: (id: string) => void;
}

const QUICK_WIDTHS = [1, 2, 3, 4];
const QUICK_FONT_SIZES = [8, 9, 10, 11, 12, 14, 16, 20, 24];
const QUICK_LINE_STYLES: Array<{ id: PenLineStyle; label: string; title: string }> = [
  { id: 'SOLID', label: 'Solid', title: 'Garis Solid' },
  { id: 'DASHED', label: 'Dashed', title: 'Garis Putus-putus (Dashed)' },
  { id: 'DOTTED', label: 'Dotted', title: 'Garis Titik-titik (Dotted)' },
];

interface RectBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const VIEW_EDGE_PAD = 8;
const DRAWING_CLEARANCE = 14;
const HANDLE_CLEARANCE = 18;
const UI_OBSTACLE_GAP = 10;
const TIME_SCALE_CLEARANCE = 28;

function clampNum(v: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.max(min, Math.min(max, v));
}

function rectOverlapArea(a: RectBox, b: RectBox): number {
  const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  if (ox <= 0) return 0;
  const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  if (oy <= 0) return 0;
  return ox * oy;
}

function collectChartUiObstacles(
  overlayEl: HTMLElement | null,
  chartDrawWidth: number,
  chartDrawHeight: number,
  topHudClearancePx?: number
): RectBox[] {
  if (!overlayEl || typeof document === 'undefined') return [];
  const overlayRect = overlayEl.getBoundingClientRect();
  if (overlayRect.width <= 0 || overlayRect.height <= 0) return [];

  const obstacles: RectBox[] = [];
  const pushElement = (el: Element | null, pad = UI_OBSTACLE_GAP) => {
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.width <= 1 || r.height <= 1) return;
    const box: RectBox = {
      left: r.left - overlayRect.left - pad,
      top: r.top - overlayRect.top - pad,
      right: r.right - overlayRect.left + pad,
      bottom: r.bottom - overlayRect.top + pad,
    };
    if (
      box.right > 0 &&
      box.bottom > 0 &&
      box.left < chartDrawWidth &&
      box.top < chartDrawHeight
    ) {
      obstacles.push(box);
    }
  };

  pushElement(document.getElementById('favorite_drawing_tools_bar'), UI_OBSTACLE_GAP);
  pushElement(document.getElementById('chart_drawing_top_banner'), UI_OBSTACLE_GAP);
  pushElement(document.getElementById('connection_error_banner'), UI_OBSTACLE_GAP);
  pushElement(document.getElementById('replay_bar_floating_capsule'), UI_OBSTACLE_GAP);
  pushElement(document.getElementById('cloudflare_credit_exhausted_popup'), UI_OBSTACLE_GAP);
  pushElement(document.getElementById('btn_scroll_to_realtime'), 8);
  pushElement(document.getElementById('chart_focused_autosignal_strip'), UI_OBSTACLE_GAP);

  const headerEl = document.getElementById('chart_header_overlay');
  let headerPillCount = 0;
  if (headerEl) {
    const subSelectors = [
      ':scope > div:first-child > div:first-child > *',
      ':scope > div:first-child > div:nth-child(2) > *',
      ':scope > .fintech-chip',
      '#chart_active_indicators_legend .pointer-events-auto',
    ];
    for (const sel of subSelectors) {
      try {
        const nodes = headerEl.querySelectorAll(sel);
        nodes.forEach((node) => {
          const r = node.getBoundingClientRect();
          if (r.width > 1 && r.height > 1) {
            headerPillCount++;
            pushElement(node, UI_OBSTACLE_GAP);
          }
        });
      } catch {
        // ignore invalid :scope in older environments
      }
    }
  }

  if (headerPillCount === 0 && typeof topHudClearancePx === 'number' && topHudClearancePx > 0) {
    obstacles.push({
      left: 0,
      top: 0,
      right: chartDrawWidth,
      bottom: topHudClearancePx + UI_OBSTACLE_GAP,
    });
  }

  return obstacles;
}

function computeAdaptiveToolbarRect(
  geo: SelectionOverlayGeometry,
  naturalW: number,
  popH: number,
  obstacles: RectBox[],
  bottomOverlayInset: number,
  prevAutoPos?: { left: number; top: number } | null
): { left: number; top: number; width: number; safeMinX: number; safeMaxX: number; safeMinY: number; safeMaxY: number } {
  const safeMinX = VIEW_EDGE_PAD;
  const safeMaxX = Math.max(safeMinX + 120, geo.chartDrawWidth - VIEW_EDGE_PAD);
  const safeMinY = VIEW_EDGE_PAD;
  const bottomReserved =
    (bottomOverlayInset > 0 ? bottomOverlayInset + TIME_SCALE_CLEARANCE : TIME_SCALE_CLEARANCE) +
    VIEW_EDGE_PAD;
  const safeMaxY = Math.max(safeMinY + popH + 8, geo.chartDrawHeight - bottomReserved);

  const maxFullW = Math.max(120, safeMaxX - safeMinX);
  const fullW = Math.min(maxFullW, Math.max(180, naturalW));
  const minAdaptiveW = Math.min(fullW, 184);

  const drawingBox: RectBox = {
    left: geo.bounds.minX - DRAWING_CLEARANCE,
    top: geo.bounds.minY - DRAWING_CLEARANCE,
    right: geo.bounds.maxX + DRAWING_CLEARANCE,
    bottom: geo.bounds.maxY + DRAWING_CLEARANCE,
  };

  const handleBoxes: RectBox[] = geo.handles
    .filter(
      (h) =>
        h.x >= -16 &&
        h.x <= geo.chartDrawWidth + 16 &&
        h.y >= -16 &&
        h.y <= geo.chartDrawHeight + 16
    )
    .map((h) => ({
      left: h.x - HANDLE_CLEARANCE,
      top: h.y - HANDLE_CLEARANCE,
      right: h.x + HANDLE_CLEARANCE,
      bottom: h.y + HANDLE_CLEARANCE,
    }));

  const centerX = (geo.bounds.minX + geo.bounds.maxX) / 2;
  const centerY = (geo.bounds.minY + geo.bounds.maxY) / 2;
  const idealY = clampNum(drawingBox.top - popH, safeMinY, safeMaxY - popH);

  const rawYValues: number[] = [
    drawingBox.top - popH,
    drawingBox.bottom,
    centerY - popH / 2,
    geo.bounds.minY,
    geo.bounds.maxY - popH,
    safeMinY,
    safeMaxY - popH,
  ];
  for (const obs of obstacles) {
    rawYValues.push(obs.bottom);
    rawYValues.push(obs.top - popH);
  }
  for (const hBox of handleBoxes) {
    rawYValues.push(hBox.top - popH);
    rawYValues.push(hBox.bottom);
  }

  const yCandidates: number[] = [];
  for (const rawY of rawYValues) {
    const clampedY = Math.round(clampNum(rawY, safeMinY, safeMaxY - popH));
    if (!yCandidates.some((existing) => Math.abs(existing - clampedY) < 2)) {
      yCandidates.push(clampedY);
    }
  }

  const scoreCandidate = (x: number, y: number, w: number): number => {
    const rect: RectBox = { left: x, top: y, right: x + w, bottom: y + popH };
    let uiOverlapArea = 0;
    for (const obs of obstacles) {
      uiOverlapArea += rectOverlapArea(rect, obs);
    }
    let handleOverlapArea = 0;
    for (const hBox of handleBoxes) {
      handleOverlapArea += rectOverlapArea(rect, hBox);
    }
    const drawOverlapArea = rectOverlapArea(rect, drawingBox);

    const isAbove = rect.bottom <= geo.bounds.minY + 2;
    const isBelow = rect.top >= geo.bounds.maxY - 2;
    const vertDist = isAbove
      ? Math.max(0, drawingBox.top - rect.bottom)
      : isBelow
        ? Math.max(0, rect.top - drawingBox.bottom)
        : Math.abs((rect.top + rect.bottom) / 2 - centerY) + 28;
    const horizDist = Math.abs((rect.left + rect.right) / 2 - centerX);
    const sidePenalty = isAbove ? 0 : isBelow ? 18 : 44;
    const narrowPenalty = w < fullW ? 36 + (fullW - w) * 0.25 : 0;
    // Gentle hysteresis prevents abrupt side-flipping when a clear spot remains valid
    const isClear = uiOverlapArea === 0 && handleOverlapArea === 0 && drawOverlapArea === 0;
    const continuityBonus =
      isClear && prevAutoPos && Math.hypot(x - prevAutoPos.left, y - prevAutoPos.top) < 36
        ? -14
        : 0;

    return (
      uiOverlapArea * 10000 +
      handleOverlapArea * 4000 +
      drawOverlapArea * 1500 +
      sidePenalty +
      narrowPenalty +
      vertDist * 1.6 +
      horizDist * 0.35 +
      Math.abs(y - idealY) * 0.05 +
      continuityBonus
    );
  };

  let bestLeft = clampNum(centerX - fullW / 2, safeMinX, safeMaxX - fullW);
  let bestTop = idealY;
  let bestW = fullW;
  let bestScore = Infinity;

  const evalCandidate = (rawX: number, y: number, w: number) => {
    const x = clampNum(rawX, safeMinX, safeMaxX - w);
    const score = scoreCandidate(x, y, w);
    if (score < bestScore) {
      bestScore = score;
      bestLeft = x;
      bestTop = y;
      bestW = w;
    }
  };

  for (const y of yCandidates) {
    const rowObstacles = obstacles.filter((o) => o.bottom > y && o.top < y + popH);
    const rowOverlapsDrawing = drawingBox.bottom > y && drawingBox.top < y + popH;

    // 1) Full-width candidates
    evalCandidate(centerX - fullW / 2, y, fullW);
    evalCandidate(safeMinX, y, fullW);
    evalCandidate(safeMaxX - fullW, y, fullW);
    if (rowOverlapsDrawing) {
      evalCandidate(drawingBox.right, y, fullW);
      evalCandidate(drawingBox.left - fullW, y, fullW);
    }
    for (const obs of rowObstacles) {
      evalCandidate(obs.right, y, fullW);
      evalCandidate(obs.left - fullW, y, fullW);
    }

    // 2) Adaptive side-lane candidates when horizontal obstacles pinch full width
    if (rowObstacles.length > 0 && minAdaptiveW < fullW) {
      const sorted = [...rowObstacles].sort((a, b) => a.left - b.left);
      let cursor = safeMinX;
      const freeIntervals: Array<[number, number]> = [];
      for (const obs of sorted) {
        if (obs.left > cursor) {
          freeIntervals.push([cursor, Math.min(safeMaxX, obs.left)]);
        }
        cursor = Math.max(cursor, obs.right);
      }
      if (cursor < safeMaxX) {
        freeIntervals.push([cursor, safeMaxX]);
      }

      for (const [laneStart, laneEnd] of freeIntervals) {
        const laneW = Math.floor(laneEnd - laneStart);
        if (laneW >= minAdaptiveW && laneW < fullW) {
          evalCandidate(clampNum(centerX - laneW / 2, laneStart, laneEnd - laneW), y, laneW);
          evalCandidate(laneStart, y, laneW);
          evalCandidate(laneEnd - laneW, y, laneW);
        }
      }
    }
  }

  return {
    left: Math.round(bestLeft),
    top: Math.round(bestTop),
    width: Math.round(bestW),
    safeMinX,
    safeMaxX,
    safeMinY,
    safeMaxY,
  };
}

const AddColIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <rect x="3" y="4" width="7" height="16" rx="1" />
    <line x1="16" y1="8" x2="16" y2="16" />
    <line x1="12" y1="12" x2="20" y2="12" />
  </svg>
);

const AddRowIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <rect x="4" y="3" width="16" height="7" rx="1" />
    <line x1="12" y1="13" x2="12" y2="21" />
    <line x1="8" y1="17" x2="16" y2="17" />
  </svg>
);

const AngleSnapIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M4 19h16" />
    <path d="M4 19L17 6" />
    <path d="M12.5 19a8.5 8.5 0 0 0-2.5-6" />
  </svg>
);

const LineStyleIcon: React.FC<{ styleType?: PenLineStyle; className?: string }> = ({
  styleType = 'SOLID',
  className = 'w-4 h-4',
}) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" strokeLinecap="round" className={className}>
    {styleType === 'DASHED' ? (
      <>
        <line x1="3" y1="12" x2="8" y2="12" />
        <line x1="10" y1="12" x2="15" y2="12" />
        <line x1="17" y1="12" x2="21" y2="12" />
      </>
    ) : styleType === 'DOTTED' ? (
      <>
        <circle cx="5" cy="12" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="10" cy="12" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="15" cy="12" r="1.2" fill="currentColor" stroke="none" />
        <circle cx="20" cy="12" r="1.2" fill="currentColor" stroke="none" />
      </>
    ) : (
      <line x1="3" y1="12" x2="21" y2="12" />
    )}
  </svg>
);

export const DrawingSelectionOverlay: React.FC<DrawingSelectionOverlayProps> = ({
  selectedStroke,
  getLiveStroke,
  isDarkTheme,
  magnetMode,
  isToolbarVisible = true,
  topHudClearancePx,
  bottomOverlayInset = 0,
  computeGeometry,
  onRegisterSyncDom,
  onStartHandleDrag,
  onOpenSettings,
  onOpenObjectTree,
  onUpdateStroke,
  onToggleAngleSnap,
  onCycleMagnetMode,
  onDuplicateStroke,
  onDeleteStroke,
  onBringToFront,
  onSendToBack,
  onBringForward,
  onSendBackward,
}) => {
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const handleRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const popupRef = useRef<HTMLDivElement | null>(null);
  const toolbarTrackRef = useRef<HTMLDivElement | null>(null);
  const inlinePopoverRef = useRef<HTMLDivElement | null>(null);
  const manualOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const toolbarDragRef = useRef<{
    startX: number;
    startY: number;
    origDx: number;
    origDy: number;
    baseLeft: number;
    baseTop: number;
  } | null>(null);
  const lastAutoPosRef = useRef<{ left: number; top: number; width: number }>({
    left: 8,
    top: 52,
    width: 296,
  });
  const smoothPosRef = useRef<{ left: number; top: number; width: number; initialized: boolean }>({
    left: 8,
    top: 52,
    width: 296,
    initialized: false,
  });
  const targetPosRef = useRef<{ left: number; top: number; width: number }>({
    left: 8,
    top: 52,
    width: 296,
  });
  const animRafRef = useRef<number | null>(null);
  const syncDomRef = useRef<(() => void) | null>(null);
  const prevStrokeIdRef = useRef<string | null>(null);

  const [activePopover, setActivePopover] = useState<'none' | 'template' | 'text' | 'fontSize' | 'width' | 'lineStyle'>('none');
  const [bottomPicker, setBottomPicker] = useState<
    'none' | 'color' | 'fill' | 'textColor' | 'posTextColor' | 'posTargetFill' | 'posStopFill'
  >('none');
  const [pickerAnchorRect, setPickerAnchorRect] = useState<AnchorRectLike | null>(null);
  const [showMoreSheet, setShowMoreSheet] = useState(false);
  const [moreSubView, setMoreSubView] = useState<'main' | 'template' | 'visual_order'>('main');
  const [templates, setTemplates] = useState<DrawingTemplateItem[]>(() =>
    selectedStroke ? loadDrawingTemplates(selectedStroke.toolId, selectedStroke.type) : []
  );
  const [showSaveTemplateModal, setShowSaveTemplateModal] = useState(false);

  useEffect(() => {
    setActivePopover('none');
    setBottomPicker('none');
    setShowMoreSheet(false);
    setMoreSubView('main');
    setShowSaveTemplateModal(false);
    manualOffsetRef.current = { dx: 0, dy: 0 };
  }, [selectedStroke?.id]);

  useEffect(() => {
    if (!isToolbarVisible) {
      setActivePopover('none');
      setBottomPicker('none');
      setShowMoreSheet(false);
      toolbarDragRef.current = null;
      manualOffsetRef.current = { dx: 0, dy: 0 };
    }
  }, [isToolbarVisible]);

  useEffect(() => {
    if (!selectedStroke) {
      setTemplates([]);
      return;
    }
    if (
      activePopover === 'template' ||
      showSaveTemplateModal ||
      (showMoreSheet && moreSubView === 'template')
    ) {
      setTemplates(loadDrawingTemplates(selectedStroke.toolId, selectedStroke.type));
    }
  }, [
    activePopover,
    showSaveTemplateModal,
    showMoreSheet,
    moreSubView,
    selectedStroke?.id,
    selectedStroke?.toolId,
    selectedStroke?.type,
  ]);

  const liveInitialStroke = selectedStroke
    ? (getLiveStroke?.(selectedStroke.id) || selectedStroke)
    : null;
  const initialGeo =
    liveInitialStroke && !liveInitialStroke.hidden ? computeGeometry(liveInitialStroke) : null;

  useLayoutEffect(() => {
    const applyToolbarTransform = (left: number, top: number, width: number) => {
      const pop = popupRef.current;
      if (!pop) return;
      pop.style.transform = `translate3d(${left.toFixed(2)}px, ${top.toFixed(2)}px, 0)`;
      pop.style.maxWidth = `${Math.round(width)}px`;
    };

    const stopSmoothLoop = () => {
      if (animRafRef.current !== null) {
        cancelAnimationFrame(animRafRef.current);
        animRafRef.current = null;
      }
    };

    const startSmoothLoop = () => {
      if (animRafRef.current !== null) return;
      let lastTime = performance.now();

      const tick = (now: number) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
        lastTime = now;

        const pop = popupRef.current;
        if (!pop) {
          animRafRef.current = null;
          return;
        }

        const tgt = targetPosRef.current;
        const cur = smoothPosRef.current;
        const dist = Math.hypot(tgt.left - cur.left, tgt.top - cur.top);
        const dw = Math.abs(tgt.width - cur.width);

        if (dist < 0.25 && dw < 0.4) {
          cur.left = tgt.left;
          cur.top = tgt.top;
          cur.width = tgt.width;
          applyToolbarTransform(Math.round(cur.left), Math.round(cur.top), Math.round(cur.width));
          animRafRef.current = null;
          return;
        }

        const posLambda = dist > 20 ? 15 : 24;
        const alpha = 1 - Math.exp(-posLambda * dt);
        const wAlpha = 1 - Math.exp(-16 * dt);

        cur.left += (tgt.left - cur.left) * alpha;
        cur.top += (tgt.top - cur.top) * alpha;
        cur.width += (tgt.width - cur.width) * wAlpha;

        applyToolbarTransform(cur.left, cur.top, cur.width);
        animRafRef.current = requestAnimationFrame(tick);
      };

      animRafRef.current = requestAnimationFrame(tick);
    };

    const syncDom = () => {
      if (!selectedStroke) return;
      const activeStroke = getLiveStroke?.(selectedStroke.id) || selectedStroke;
      if (!activeStroke || activeStroke.hidden) return;
      const geo = computeGeometry(activeStroke);
      if (!geo) return;

      for (const h of geo.handles) {
        const el = handleRefs.current[h.key];
        if (el) {
          const outOfBounds =
            h.x < -16 ||
            h.x > geo.chartDrawWidth + 16 ||
            h.y < -16 ||
            h.y > geo.chartDrawHeight + 16;
          el.style.display = outOfBounds ? 'none' : 'flex';
          el.style.transform = `translate3d(${Math.round(h.x)}px, ${Math.round(h.y)}px, 0) translate(-50%, -50%)`;
        }
      }

      const pop = popupRef.current;
      const track = toolbarTrackRef.current;
      if (pop) {
        if (!isToolbarVisible) {
          stopSmoothLoop();
          smoothPosRef.current.initialized = false;
          return;
        }
        const isNewStroke = prevStrokeIdRef.current !== selectedStroke.id;
        if (isNewStroke) {
          prevStrokeIdRef.current = selectedStroke.id;
          smoothPosRef.current.initialized = false;
        }

        const naturalW = Math.min(
          Math.max(180, geo.chartDrawWidth - 16),
          Math.max(180, track?.scrollWidth || pop.offsetWidth || 296)
        );
        const popH = Math.max(36, track?.offsetHeight || 40);
        const obstacles = collectChartUiObstacles(
          overlayRef.current,
          geo.chartDrawWidth,
          geo.chartDrawHeight,
          topHudClearancePx
        );
        const layout = computeAdaptiveToolbarRect(
          geo,
          naturalW,
          popH,
          obstacles,
          bottomOverlayInset,
          smoothPosRef.current.initialized ? lastAutoPosRef.current : null
        );
        lastAutoPosRef.current = {
          left: layout.left,
          top: layout.top,
          width: layout.width,
        };

        const hasManualOffset =
          manualOffsetRef.current.dx !== 0 || manualOffsetRef.current.dy !== 0;
        const dragOrigin = toolbarDragRef.current;
        const baseLeft = dragOrigin ? dragOrigin.baseLeft : layout.left;
        const baseTop = dragOrigin ? dragOrigin.baseTop : layout.top;
        const activeW = hasManualOffset ? Math.min(naturalW, layout.safeMaxX - layout.safeMinX) : layout.width;

        const left = hasManualOffset
          ? Math.round(clampNum(baseLeft + manualOffsetRef.current.dx, layout.safeMinX, layout.safeMaxX - activeW))
          : layout.left;
        const top = hasManualOffset
          ? Math.round(clampNum(baseTop + manualOffsetRef.current.dy, layout.safeMinY, layout.safeMaxY - popH))
          : layout.top;

        targetPosRef.current = { left, top, width: activeW };

        const prefersReduced =
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        if (!smoothPosRef.current.initialized || dragOrigin || prefersReduced) {
          stopSmoothLoop();
          smoothPosRef.current = { left, top, width: activeW, initialized: true };
          applyToolbarTransform(left, top, activeW);
        } else {
          const dist = Math.hypot(
            left - smoothPosRef.current.left,
            top - smoothPosRef.current.top
          );
          const dw = Math.abs(activeW - smoothPosRef.current.width);
          if (dist >= 0.25 || dw >= 0.4) {
            startSmoothLoop();
          }
        }

        const popoverEl = inlinePopoverRef.current;
        if (popoverEl) {
          const popoverW = popoverEl.offsetWidth || 240;
          const clampedPopoverGlobalX = Math.round(
            clampNum(left, layout.safeMinX, Math.max(layout.safeMinX, layout.safeMaxX - popoverW))
          );
          const relLeft = clampedPopoverGlobalX - left;
          const popoverGlobalRight = clampedPopoverGlobalX + popoverW;

          // Compute clear vertical space above and below the toolbar bar
          let topCeiling = layout.safeMinY;
          let bottomFloor = layout.safeMaxY;
          for (const obs of obstacles) {
            if (obs.right > clampedPopoverGlobalX && obs.left < popoverGlobalRight) {
              if (obs.bottom <= top + 4) {
                topCeiling = Math.max(topCeiling, obs.bottom);
              } else if (obs.top >= top + popH - 4) {
                bottomFloor = Math.min(bottomFloor, obs.top);
              }
            }
          }

          const spaceAbove = Math.max(0, top - 6 - topCeiling);
          const spaceBelow = Math.max(0, bottomFloor - (top + popH + 6));

          // Avoid opening directly onto the drawing if opposite side has adequate space
          const drawingBelowToolbar =
            geo.bounds.maxY > top + popH && geo.bounds.minY >= top + popH - 12;
          const drawingAboveToolbar =
            geo.bounds.minY < top && geo.bounds.maxY <= top + 12;

          popoverEl.style.top = 'calc(100% + 6px)';
          popoverEl.style.bottom = 'auto';
          popoverEl.style.maxHeight = 'none';
          const measuredH = Math.min(popoverEl.scrollHeight || 220, 280);

          let placeAbove = spaceBelow < measuredH && spaceAbove > spaceBelow;
          if (drawingBelowToolbar && spaceAbove >= Math.min(160, measuredH)) {
            placeAbove = true;
          } else if (drawingAboveToolbar && spaceBelow >= Math.min(160, measuredH)) {
            placeAbove = false;
          }

          const availSpace = placeAbove ? spaceAbove : spaceBelow;
          const maxH = Math.max(120, Math.floor(availSpace));
          popoverEl.style.left = `${relLeft}px`;
          popoverEl.style.maxHeight = `${maxH}px`;
          popoverEl.style.overflowY = 'auto';
          if (placeAbove) {
            popoverEl.style.top = 'auto';
            popoverEl.style.bottom = 'calc(100% + 6px)';
          } else {
            popoverEl.style.bottom = 'auto';
            popoverEl.style.top = 'calc(100% + 6px)';
          }
        }
      }
    };

    syncDomRef.current = syncDom;
    onRegisterSyncDom(syncDom);
    syncDom();
    const raf = requestAnimationFrame(syncDom);

    const handleResize = () => syncDom();
    window.addEventListener('resize', handleResize);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => syncDom());
      if (overlayRef.current) ro.observe(overlayRef.current);
      const favBar = document.getElementById('favorite_drawing_tools_bar');
      if (favBar) ro.observe(favBar);
      const headerEl = document.getElementById('chart_header_overlay');
      if (headerEl) ro.observe(headerEl);
    }

    return () => {
      cancelAnimationFrame(raf);
      stopSmoothLoop();
      window.removeEventListener('resize', handleResize);
      ro?.disconnect();
      syncDomRef.current = null;
      onRegisterSyncDom(null);
    };
  }, [
    selectedStroke,
    getLiveStroke,
    computeGeometry,
    onRegisterSyncDom,
    activePopover,
    showMoreSheet,
    isToolbarVisible,
    topHudClearancePx,
    bottomOverlayInset,
  ]);

  if (!selectedStroke || selectedStroke.hidden || !initialGeo) return null;

  const toolId = selectedStroke.toolId || '';
  const spec = getToolPointSpec(toolId, selectedStroke.type);
  const label = getDrawingToolLabel(toolId, selectedStroke.type);
  const canAngleSnap = supportsAngleSnap(toolId, selectedStroke.type);
  const magnetLabel =
    magnetMode === 'strong' ? 'Kuat' : magnetMode === 'weak' ? 'Lemah' : 'Mati';

  const isPitchforkTool = ['pitchfork', 'schiff_pitchfork', 'modified_schiff_pitchfork', 'inside_pitchfork', 'pitchfan'].includes(toolId);
  const isTableTool = toolId === 'table';
  const isAnnotationTool = [
    'text',
    'anchored_text',
    'note',
    'price_note',
    'pin',
    'table',
    'callout',
    'comment',
    'price_label',
    'signpost',
    'flag',
    'image_stamp',
  ].includes(toolId);
  const isPositionTool = toolId === 'long_position' || toolId === 'short_position';
  const positionCfg = isPositionTool ? normalizePositionToolConfig(selectedStroke.positionConfig) : null;
  const annCfg = isAnnotationTool ? normalizeAnnotationConfig(selectedStroke.annotationConfig, toolId) : null;
  const pitchforkCfg = isPitchforkTool ? normalizePitchforkConfig(selectedStroke.pitchforkConfig, toolId) : null;
  const channelCfg = toolId === 'parallel_channel' ? normalizeChannelConfig(selectedStroke.channelConfig) : null;

  const showLineColorBtn =
    !isPositionTool &&
    !['text', 'anchored_text', 'callout', 'comment', 'price_label', 'signpost', 'flag', 'image_stamp'].includes(toolId);
  const showFillColorBtn = [
    'callout',
    'comment',
    'price_label',
    'price_note',
    'note',
    'table',
    'flag',
    'signpost',
    'parallel_channel',
    'disjoint_channel',
    'flat_top_bottom',
    'rectangle',
    'rotated_rectangle',
    'circle',
    'ellipse',
    'triangle',
    'arc',
    'polyline',
    'arrow_marker',
    'time_cycles',
    'price_range',
    'date_range',
    'date_price_range',
    'xabcd',
    'cypher',
    'head_shoulders',
    'triangle_pattern',
  ].includes(toolId);
  const showTextBtn =
    !isPositionTool &&
    spec.supportsText &&
    !isPitchforkTool &&
    !['flag', 'signpost', 'image_stamp'].includes(toolId);
  const showFontSizeBtn = [
    'text',
    'anchored_text',
    'callout',
    'comment',
    'price_label',
    'price_note',
    'pin',
    'note',
    'signpost',
  ].includes(toolId);
  const showWidthBtn = !isPositionTool && !isAnnotationTool && toolId !== 'image_stamp';
  const showLineStyleBtn = !isPositionTool && spec.supportsLineStyle && !isAnnotationTool && !isPitchforkTool;
  const showAngleSnapBtn = !isPositionTool && canAngleSnap && !isPitchforkTool && !isAnnotationTool && spec.minPoints >= 2;

  const lineBarColor =
    isTableTool && annCfg
      ? annCfg.textBorderColor || '#716d66'
      : selectedStroke.color || '#716d66';

  const activeFillBarColor = (() => {
    if (isAnnotationTool && annCfg) {
      if (toolId === 'flag' || toolId === 'signpost') return selectedStroke.color || '#716d66';
      return annCfg.textBgColor || selectedStroke.fillColor || '#121110';
    }
    if (toolId === 'parallel_channel' && channelCfg) {
      return channelCfg.backgroundColor || selectedStroke.fillColor || selectedStroke.color || '#716d66';
    }
    return selectedStroke.fillColor || selectedStroke.color || '#716d66';
  })();

  const activeFillOpacity = (() => {
    if (isAnnotationTool && annCfg) return annCfg.textBgOpacity;
    if (toolId === 'parallel_channel' && channelCfg) return channelCfg.backgroundOpacity;
    return typeof selectedStroke.fillOpacity === 'number' ? selectedStroke.fillOpacity : 0.1;
  })();

  const textBarColor =
    selectedStroke.textColor ||
    (toolId === 'comment' || toolId === 'price_label' || toolId === 'price_note' ? '#faf7ef' : selectedStroke.color || '#121110');

  const currentFontSize =
    selectedStroke.fontSize ??
    (toolId === 'comment' || toolId === 'note' || toolId === 'callout' ? 10 : 9.5);

  const currentLineStyle: PenLineStyle =
    selectedStroke.fibConfig?.lineStyle || selectedStroke.lineStyle || 'SOLID';

  const applyLineStyle = (next: PenLineStyle) => {
    onUpdateStroke({
      ...selectedStroke,
      lineStyle: next,
      fibConfig: selectedStroke.fibConfig
        ? { ...selectedStroke.fibConfig, lineStyle: next }
        : selectedStroke.fibConfig,
    });
  };

  const handleAddTableColumn = () => {
    if (!annCfg) return;
    const oldCols = annCfg.tableCols;
    const oldRows = annCfg.tableRows;
    const nextCols = Math.min(8, oldCols + 1);
    if (nextCols === oldCols) return;
    const nextCells: string[] = [];
    for (let r = 0; r < oldRows; r++) {
      for (let c = 0; c < nextCols; c++) {
        nextCells.push(c < oldCols ? annCfg.tableCells[r * oldCols + c] || '' : '');
      }
    }
    onUpdateStroke({
      ...selectedStroke,
      annotationConfig: { ...annCfg, tableCols: nextCols, tableCells: nextCells },
    });
  };

  const handleAddTableRow = () => {
    if (!annCfg) return;
    const nextRows = Math.min(10, annCfg.tableRows + 1);
    if (nextRows === annCfg.tableRows) return;
    const nextCells = [...annCfg.tableCells, ...new Array(annCfg.tableCols).fill('')];
    onUpdateStroke({
      ...selectedStroke,
      annotationConfig: { ...annCfg, tableRows: nextRows, tableCells: nextCells },
    });
  };

  const handleToolbarGripPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (animRafRef.current !== null) {
      cancelAnimationFrame(animRafRef.current);
      animRafRef.current = null;
    }
    const curAuto = lastAutoPosRef.current;
    const curVis = smoothPosRef.current.initialized ? smoothPosRef.current : curAuto;
    const startDx = curVis.left - curAuto.left;
    const startDy = curVis.top - curAuto.top;
    manualOffsetRef.current = { dx: startDx, dy: startDy };
    toolbarDragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origDx: startDx,
      origDy: startDy,
      baseLeft: curAuto.left,
      baseTop: curAuto.top,
    };

    const onMove = (mv: PointerEvent) => {
      if (!toolbarDragRef.current || !popupRef.current) return;
      const pop = popupRef.current;
      const track = toolbarTrackRef.current;
      const activeStroke = getLiveStroke?.(selectedStroke.id) || selectedStroke;
      const liveGeo = computeGeometry(activeStroke) || initialGeo;
      const popW = Math.min(
        Math.max(180, liveGeo.chartDrawWidth - 16),
        Math.max(180, track?.scrollWidth || pop.offsetWidth || 296)
      );
      const popH = Math.max(36, track?.offsetHeight || 40);
      const safeMinX = VIEW_EDGE_PAD;
      const safeMaxX = Math.max(safeMinX + 120, liveGeo.chartDrawWidth - VIEW_EDGE_PAD);
      const safeMinY = VIEW_EDGE_PAD;
      const bottomReserved =
        (bottomOverlayInset > 0 ? bottomOverlayInset + TIME_SCALE_CLEARANCE : TIME_SCALE_CLEARANCE) +
        VIEW_EDGE_PAD;
      const safeMaxY = Math.max(safeMinY + popH + 8, liveGeo.chartDrawHeight - bottomReserved);

      const rawDx = toolbarDragRef.current.origDx + (mv.clientX - toolbarDragRef.current.startX);
      const rawDy = toolbarDragRef.current.origDy + (mv.clientY - toolbarDragRef.current.startY);
      const left = Math.round(clampNum(toolbarDragRef.current.baseLeft + rawDx, safeMinX, safeMaxX - popW));
      const top = Math.round(clampNum(toolbarDragRef.current.baseTop + rawDy, safeMinY, safeMaxY - popH));
      manualOffsetRef.current = {
        dx: left - toolbarDragRef.current.baseLeft,
        dy: top - toolbarDragRef.current.baseTop,
      };
      smoothPosRef.current = { left, top, width: popW, initialized: true };
      targetPosRef.current = { left, top, width: popW };
      pop.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      pop.style.maxWidth = `${popW}px`;
      syncDomRef.current?.();
    };

    const onUp = () => {
      toolbarDragRef.current = null;
      syncDomRef.current?.();
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const handleSaveTemplateByName = (name: string) => {
    const next = saveDrawingTemplate(name, selectedStroke);
    setTemplates(next);
  };

  return (
    <div
      ref={overlayRef}
      id="drawing_selection_overlay"
      className="absolute inset-0 z-[45] pointer-events-none select-none overflow-hidden"
    >
      {/* TradingView-style Hollow Control Handles */}
      {initialGeo.handles.map((h) => {
        const ringColor = h.color || selectedStroke.color || '#ea580c';
        const shapeCls = h.shape === 'square' ? 'rounded-[4px]' : 'rounded-full';
        return (
          <button
            key={h.key}
            ref={(el) => {
              handleRefs.current[h.key] = el;
            }}
            type="button"
            aria-label={`Ubah titik ${h.label || h.key}`}
            title={
              selectedStroke.locked
                ? `${label} terkunci`
                : `Geser jangkar ${h.label || 'titik'}`
            }
            onPointerDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onStartHandleDrag(h, e);
            }}
            onClick={(e) => e.stopPropagation()}
            style={{
              transform: `translate3d(${Math.round(h.x)}px, ${Math.round(h.y)}px, 0) translate(-50%, -50%)`,
            }}
            className={`absolute top-0 left-0 w-10 h-10 flex items-center justify-center pointer-events-auto touch-none bg-transparent border-0 outline-none ${
              selectedStroke.locked ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing'
            }`}
          >
            <span
              className={`w-3.5 h-3.5 ${shapeCls} border-[2px] transition-transform active:scale-125 ${
                isDarkTheme ? 'bg-[#171513]' : 'bg-[#faf7ef]'
              }`}
              style={{ borderColor: ringColor }}
            />
          </button>
        );
      })}

      {/* Floating Compact Institutional Action Toolbar */}
      <div
        ref={popupRef}
        id="drawing_floating_toolbar"
        aria-hidden={!isToolbarVisible}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        className={`absolute top-0 left-0 will-change-transform rounded-xl transition-opacity duration-150 ease-out max-w-[calc(100%-16px)] fintech-capsule ${
          isDarkTheme ? 'text-[#f5f2eb]' : 'text-[#121110]'
        } ${
          isToolbarVisible
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none'
        }`}
      >
        <div
          ref={toolbarTrackRef}
          className={`flex items-stretch h-10 overflow-x-auto no-scrollbar rounded-xl transition-transform duration-150 ease-out origin-center ${
            isToolbarVisible ? 'scale-100' : 'scale-95'
          }`}
        >
          {/* Drag Grip Handle */}
          <button
            type="button"
            title="Geser toolbar"
            aria-label="Geser toolbar"
            onPointerDown={handleToolbarGripPointerDown}
            className="px-2 flex items-center justify-center text-[#716d66] dark:text-[#a69e91] cursor-grab active:cursor-grabbing touch-none shrink-0"
          >
            <GripVertical className="w-3.5 h-3.5" />
          </button>

          {/* Template Button (⊞+) */}
          <button
            type="button"
            title="Template Gambar"
            aria-label="Template Gambar"
            onClick={() => {
              setActivePopover((prev) => (prev === 'template' ? 'none' : 'template'));
              setShowMoreSheet(false);
            }}
            className={`px-2.5 flex items-center justify-center cursor-pointer shrink-0 transition-colors bg-transparent ${
              activePopover === 'template'
                ? 'text-[#ea580c] dark:text-[#fb923c]'
                : 'hover:text-[#ea580c] dark:hover:text-[#fb923c]'
            }`}
          >
            <TemplateGridPlusIcon className="w-4 h-4" />
          </button>

          {/* Position Tool Quick Actions: T (Text Color), Target Fill Bucket, Stop Fill Bucket */}
          {isPositionTool && positionCfg && (
            <>
              <button
                type="button"
                title="Warna Teks"
                aria-label="Warna Teks Posisi"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setPickerAnchorRect({ top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
                  setActivePopover('none');
                  setShowMoreSheet(false);
                  setBottomPicker((prev) => (prev === 'posTextColor' ? 'none' : 'posTextColor'));
                }}
                className={`px-2.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer shrink-0 transition-colors bg-transparent ${
                  bottomPicker === 'posTextColor'
                    ? 'text-[#ea580c] dark:text-[#fb923c]'
                    : 'hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                }`}
              >
                <Type className="w-3.5 h-3.5" />
                <span
                  className="w-4 h-[3px] rounded-full border border-black/15 dark:border-[#f5f2eb]/15"
                  style={{ backgroundColor: positionCfg.textColor || '#faf7ef' }}
                />
              </button>

              <button
                type="button"
                title="Warna Target"
                aria-label="Warna Target"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setPickerAnchorRect({ top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
                  setActivePopover('none');
                  setShowMoreSheet(false);
                  setBottomPicker((prev) => (prev === 'posTargetFill' ? 'none' : 'posTargetFill'));
                }}
                className={`px-2.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer shrink-0 transition-colors bg-transparent ${
                  bottomPicker === 'posTargetFill'
                    ? 'text-[#ea580c] dark:text-[#fb923c]'
                    : 'hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                }`}
              >
                <PaintBucket className="w-3.5 h-3.5" />
                <span
                  className="w-4 h-[3px] rounded-full"
                  style={{ backgroundColor: positionCfg.targetFillColor }}
                />
              </button>

              <button
                type="button"
                title="Warna Stop"
                aria-label="Warna Stop"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setPickerAnchorRect({ top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
                  setActivePopover('none');
                  setShowMoreSheet(false);
                  setBottomPicker((prev) => (prev === 'posStopFill' ? 'none' : 'posStopFill'));
                }}
                className={`px-2.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer shrink-0 transition-colors bg-transparent ${
                  bottomPicker === 'posStopFill'
                    ? 'text-[#ea580c] dark:text-[#fb923c]'
                    : 'hover:text-[#ea580c] dark:hover:text-[#fb923c]'
                }`}
              >
                <PaintBucket className="w-3.5 h-3.5" />
                <span
                  className="w-4 h-[3px] rounded-full"
                  style={{ backgroundColor: positionCfg.stopFillColor }}
                />
              </button>
            </>
          )}

          {/* Fill / Background Color Button (PaintBucket + Color Bar) */}
          {showFillColorBtn && (
            <button
              type="button"
              title="Warna Latar / Isi"
              aria-label="Warna Latar"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setPickerAnchorRect({ top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
                setActivePopover('none');
                setShowMoreSheet(false);
                setBottomPicker((prev) => (prev === 'fill' ? 'none' : 'fill'));
              }}
              className={`px-2.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer shrink-0 transition-colors bg-transparent ${
                bottomPicker === 'fill'
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'hover:text-[#ea580c] dark:hover:text-[#fb923c]'
              }`}
            >
              <PaintBucket className="w-3.5 h-3.5" />
              <span
                className="w-4 h-[3px] rounded-full"
                style={{ backgroundColor: activeFillBarColor }}
              />
            </button>
          )}

          {/* Line / Border Color Button (Pencil + Color/Gradient Bar) */}
          {showLineColorBtn && (
            <button
              type="button"
              title="Warna Garis / Tepi"
              aria-label="Warna Garis"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setPickerAnchorRect({ top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
                setActivePopover('none');
                setShowMoreSheet(false);
                setBottomPicker((prev) => (prev === 'color' ? 'none' : 'color'));
              }}
              className={`px-2.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer shrink-0 transition-colors bg-transparent ${
                bottomPicker === 'color'
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'hover:text-[#ea580c] dark:hover:text-[#fb923c]'
              }`}
            >
              <Pencil className="w-3.5 h-3.5" />
              <span
                className="w-4 h-[3px] rounded-full"
                style={
                  isPitchforkTool && pitchforkCfg && !pitchforkCfg.useOneColor
                    ? {
                        background:
                          'linear-gradient(90deg, #121110 0%, #716d66 25%, #059669 50%, #ea580c 75%, #fb923c 100%)',
                      }
                    : { backgroundColor: lineBarColor }
                }
              />
            </button>
          )}

          {/* Text / Text Color Button (T + Color Bar) */}
          {showTextBtn && (
            <button
              type="button"
              title="Teks & Warna Teks"
              aria-label="Teks & Warna Teks"
              onClick={() => {
                setActivePopover((prev) => (prev === 'text' ? 'none' : 'text'));
                setShowMoreSheet(false);
              }}
              className={`px-2.5 flex flex-col items-center justify-center gap-0.5 cursor-pointer shrink-0 transition-colors bg-transparent ${
                activePopover === 'text'
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'hover:text-[#ea580c] dark:hover:text-[#fb923c]'
              }`}
            >
              <Type className="w-3.5 h-3.5" />
              <span
                className="w-4 h-[3px] rounded-full border border-black/15 dark:border-[#f5f2eb]/15"
                style={{ backgroundColor: textBarColor }}
              />
            </button>
          )}

          {/* Font Size Quick Selector (14 / 16 etc.) */}
          {showFontSizeBtn && (
            <button
              type="button"
              title="Ukuran Huruf"
              aria-label="Ukuran Huruf"
              onClick={() => {
                setActivePopover((prev) => (prev === 'fontSize' ? 'none' : 'fontSize'));
                setShowMoreSheet(false);
              }}
              className={`px-2.5 flex items-center justify-center text-[13px] font-semibold cursor-pointer min-w-[32px] shrink-0 transition-colors bg-transparent ${
                activePopover === 'fontSize'
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'hover:text-[#ea580c] dark:hover:text-[#fb923c]'
              }`}
            >
              {currentFontSize}
            </button>
          )}

          {/* Table Quick Add Column & Add Row */}
          {isTableTool && (
            <>
              <button
                type="button"
                title="Tambah Kolom"
                aria-label="Tambah Kolom"
                onClick={handleAddTableColumn}
                className="px-2.5 flex items-center justify-center hover:bg-[#ede7db] dark:hover:bg-[#201d1a] cursor-pointer shrink-0 transition-colors"
              >
                <AddColIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                title="Tambah Baris"
                aria-label="Tambah Baris"
                onClick={handleAddTableRow}
                className="px-2.5 flex items-center justify-center hover:bg-[#ede7db] dark:hover:bg-[#201d1a] cursor-pointer shrink-0 transition-colors"
              >
                <AddRowIcon className="w-4 h-4" />
              </button>
            </>
          )}

          {/* Line Thickness (1px, 2px, etc.) */}
          {showWidthBtn && (
            <button
              type="button"
              title="Ketebalan Garis"
              aria-label="Ketebalan Garis"
              onClick={() => {
                setActivePopover((prev) => (prev === 'width' ? 'none' : 'width'));
                setShowMoreSheet(false);
              }}
              className={`px-2 flex items-center justify-center text-[12px] font-mono-num font-semibold cursor-pointer min-w-[34px] shrink-0 transition-colors bg-transparent ${
                activePopover === 'width'
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'hover:text-[#ea580c] dark:hover:text-[#fb923c]'
              }`}
            >
              {`${Number(selectedStroke.width.toFixed(1))}px`}
            </button>
          )}

          {/* Line Style Popover Selector (Solid / Dashed / Dotted) */}
          {showLineStyleBtn && (
            <button
              type="button"
              title="Gaya Garis (Solid / Dashed / Dotted)"
              aria-label="Gaya Garis"
              onClick={() => {
                setActivePopover((prev) => (prev === 'lineStyle' ? 'none' : 'lineStyle'));
                setBottomPicker('none');
                setShowMoreSheet(false);
              }}
              className={`px-2 flex items-center justify-center cursor-pointer shrink-0 transition-colors bg-transparent ${
                activePopover === 'lineStyle'
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'hover:text-[#ea580c] dark:hover:text-[#fb923c]'
              }`}
            >
              <LineStyleIcon styleType={currentLineStyle} className="w-4 h-4" />
            </button>
          )}

          {/* Angle Snap (∠) */}
          {showAngleSnapBtn && (
            <button
              type="button"
              title={
                selectedStroke.angleSnap
                  ? 'Jangkar Sudut 45° Aktif (Ketuk untuk bebas)'
                  : 'Luruskan Sudut 45°'
              }
              aria-label="Luruskan Sudut 45 Derajat"
              onClick={() => onToggleAngleSnap(selectedStroke)}
              className={`px-2 flex items-center justify-center cursor-pointer transition-colors shrink-0 bg-transparent ${
                selectedStroke.angleSnap
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'hover:text-[#ea580c] dark:hover:text-[#fb923c]'
              }`}
            >
              <AngleSnapIcon className="w-4 h-4" />
            </button>
          )}

          {/* Settings Gear for Annotation tools or non-angle tools */}
          {!showAngleSnapBtn && !isPitchforkTool && (
            <button
              type="button"
              title="Pengaturan"
              aria-label="Pengaturan"
              onClick={() => {
                setActivePopover('none');
                onOpenSettings('style');
              }}
              className="px-2 flex items-center justify-center hover:bg-[#ede7db] dark:hover:bg-[#201d1a] hover:text-[#ea580c] cursor-pointer shrink-0 transition-colors"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Delete Button */}
          <button
            type="button"
            title="Hapus Gambar"
            aria-label="Hapus Gambar"
            onClick={() => onDeleteStroke(selectedStroke.id)}
            className="px-2.5 flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:text-[#dc2626] bg-transparent cursor-pointer transition-colors shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          {/* More Menu Button (•••) */}
          <button
            type="button"
            title="Menu Lainnya"
            aria-label="Menu Konteks Gambar"
            onClick={() => {
              setActivePopover('none');
              setMoreSubView('main');
              setShowMoreSheet((prev) => !prev);
            }}
            className={`px-2.5 flex items-center justify-center cursor-pointer shrink-0 transition-colors rounded-r-xl bg-transparent ${
                showMoreSheet
                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                  : 'hover:text-[#ea580c] dark:hover:text-[#fb923c]'
            }`}
          >
            <MoreHorizontal className="w-4 h-4" />
          </button>
        </div>

        {/* Inline Template Menu Popover */}
        {activePopover === 'template' && (
          <div
            ref={inlinePopoverRef}
            className="absolute left-0 w-[276px] sm:w-[292px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl fintech-popover z-20 transition-[left,max-height] duration-150 ease-out"
          >
            <DrawingTemplateMenuContent
              stroke={selectedStroke}
              toolLabel={label}
              templates={templates}
              isDarkTheme={isDarkTheme}
              onOpenSaveModal={() => {
                setActivePopover('none');
                setShowSaveTemplateModal(true);
              }}
              onApplyDefault={() => {
                onUpdateStroke(resetStrokeStyleToDefault(selectedStroke));
                setActivePopover('none');
              }}
              onApplyTemplate={(tpl) => {
                onUpdateStroke(applyDrawingTemplateToStroke(selectedStroke, tpl));
                setActivePopover('none');
              }}
              onDeleteTemplate={(tplId) =>
                setTemplates(deleteDrawingTemplate(tplId, selectedStroke.toolId, selectedStroke.type))
              }
            />
          </div>
        )}

        {/* Inline Quick Font Size Popover */}
        {activePopover === 'fontSize' && showFontSizeBtn && (
          <div
            ref={inlinePopoverRef}
            className="absolute left-0 p-2 flex items-center gap-1 flex-wrap w-[232px] max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl fintech-popover z-20 transition-[left,max-height] duration-150 ease-out"
          >
            {QUICK_FONT_SIZES.map((sz) => {
              const active = currentFontSize === sz;
              return (
                <button
                  key={sz}
                  type="button"
                  onClick={() => {
                    onUpdateStroke({ ...selectedStroke, fontSize: sz });
                    setActivePopover('none');
                  }}
                  className={`px-2.5 py-1 text-[11px] font-mono-num font-bold border rounded-lg cursor-pointer transition-colors ${
                    active
                      ? BTN_ACTIVE_FINTECH
                      : 'fintech-pill-inactive text-[#121110] dark:text-[#f5f2eb]'
                  }`}
                >
                  {sz}
                </button>
              );
            })}
          </div>
        )}

        {/* Inline Quick Thickness Selector Popover */}
        {activePopover === 'width' && (
          <div
            ref={inlinePopoverRef}
            className="absolute left-0 p-2 flex items-center gap-1 w-max max-w-[calc(100vw-24px)] rounded-xl fintech-popover z-20 transition-[left,max-height] duration-150 ease-out"
          >
            {QUICK_WIDTHS.map((w) => {
              const active = Math.abs(selectedStroke.width - w) < 0.2;
              return (
                <button
                  key={w}
                  type="button"
                  onClick={() => {
                    onUpdateStroke({
                      ...selectedStroke,
                      width: w,
                      fibConfig: selectedStroke.fibConfig
                        ? { ...selectedStroke.fibConfig, lineWidth: w }
                        : selectedStroke.fibConfig,
                    });
                    setActivePopover('none');
                  }}
                  className={`px-2.5 py-1 text-[11px] font-mono-num font-bold border rounded-lg cursor-pointer transition-colors ${
                    active
                      ? BTN_ACTIVE_FINTECH
                      : 'fintech-pill-inactive text-[#121110] dark:text-[#f5f2eb]'
                  }`}
                >
                  {w}px
                </button>
              );
            })}
          </div>
        )}

        {/* Inline Quick Line Style Selector Popover */}
        {activePopover === 'lineStyle' && showLineStyleBtn && (
          <div
            ref={inlinePopoverRef}
            className="absolute left-0 p-2 flex items-center gap-1 w-max max-w-[calc(100vw-24px)] rounded-xl fintech-popover z-20 transition-[left,max-height] duration-150 ease-out"
          >
            {QUICK_LINE_STYLES.map((st) => {
              const active = currentLineStyle === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  title={st.title}
                  aria-label={st.title}
                  onClick={() => {
                    applyLineStyle(st.id);
                    setActivePopover('none');
                  }}
                  className={`px-2.5 py-1 text-[11px] font-bold border rounded-lg cursor-pointer transition-colors flex items-center gap-1.5 ${
                    active
                      ? BTN_ACTIVE_FINTECH
                      : 'fintech-pill-inactive text-[#121110] dark:text-[#f5f2eb]'
                  }`}
                >
                  <LineStyleIcon styleType={st.id} className="w-3.5 h-3.5 shrink-0" />
                  <span>{st.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Inline Quick Text & Text Color Popover */}
        {activePopover === 'text' && showTextBtn && (
          <div
            ref={inlinePopoverRef}
            className="absolute left-0 p-2.5 space-y-2.5 w-60 max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl fintech-popover z-20 transition-[left,max-height] duration-150 ease-out"
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#716d66] dark:text-[#a69e91]">
                  Teks Label
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActivePopover('none');
                    onOpenSettings('text');
                  }}
                  className="text-[10.5px] font-bold text-[#ea580c] dark:text-[#fb923c] hover:underline cursor-pointer"
                >
                  Pengaturan Teks...
                </button>
              </div>
              <input
                type="text"
                value={selectedStroke.labelText || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (isTableTool && annCfg) {
                    const cells = [...annCfg.tableCells];
                    cells[0] = val;
                    onUpdateStroke({
                      ...selectedStroke,
                      labelText: val,
                      annotationConfig: { ...annCfg, tableCells: cells },
                    });
                  } else {
                    onUpdateStroke({ ...selectedStroke, labelText: val });
                  }
                }}
                placeholder="Tambahkan teks..."
                className={`w-full px-2.5 py-1.5 rounded-lg border text-xs font-medium focus:border-[#ea580c] focus:outline-none ${
                  isDarkTheme
                    ? 'border-[#3a342e] bg-[#201d1a] text-[#f5f2eb]'
                    : 'border-[#ded6c5] bg-[#f4efe4] text-[#121110]'
                }`}
              />
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#716d66] dark:text-[#a69e91]">
                Warna Teks
              </span>
              <button
                type="button"
                onClick={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  setPickerAnchorRect({ top: r.top, left: r.left, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
                  setActivePopover('none');
                  setBottomPicker('textColor');
                }}
                className={`h-8 px-2.5 rounded-lg border flex items-center gap-2 text-xs font-semibold cursor-pointer ${
                  isDarkTheme
                    ? 'border-[#3a342e] bg-[#201d1a] text-[#f5f2eb]'
                    : 'border-[#ded6c5] bg-[#f4efe4] text-[#121110]'
                }`}
              >
                <span
                  className="w-4 h-4 rounded-[4px] border border-black/15 dark:border-[#f5f2eb]/15 shrink-0"
                  style={{ backgroundColor: textBarColor }}
                />
                <span>Ubah Warna</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Compact Anchored Color & Style Popover */}
      <StylePickerSheet
        isOpen={bottomPicker === 'color'}
        onClose={() => setBottomPicker('none')}
        anchorRect={pickerAnchorRect}
        color={lineBarColor}
        opacity={typeof selectedStroke.lineOpacity === 'number' ? selectedStroke.lineOpacity : 1}
        width={selectedStroke.width}
        lineStyle={selectedStroke.fibConfig?.lineStyle || selectedStroke.lineStyle || 'SOLID'}
        showOpacity={true}
        showWidth={showWidthBtn}
        showLineStyle={showLineStyleBtn}
        modalTitle={`WARNA ${label.toUpperCase()}`}
        modalSubtitle="CORAK & KETEBALAN GARIS"
        onCommit={(payload) => {
          const nextOpacity = typeof payload.opacity === 'number' ? payload.opacity : selectedStroke.lineOpacity;
          const nextWidth = typeof payload.width === 'number' ? payload.width : selectedStroke.width;
          const nextStyle = payload.lineStyle ?? selectedStroke.lineStyle;
          if (isTableTool && annCfg) {
            onUpdateStroke({
              ...selectedStroke,
              color: payload.color,
              lineOpacity: nextOpacity,
              annotationConfig: { ...annCfg, textBorderColor: payload.color, lineColor: payload.color },
            });
          } else if (isPitchforkTool && pitchforkCfg) {
            onUpdateStroke({
              ...selectedStroke,
              color: payload.color,
              lineOpacity: nextOpacity,
              width: nextWidth,
              lineStyle: nextStyle,
              pitchforkConfig: {
                ...pitchforkCfg,
                useOneColor: true,
                oneColor: payload.color,
                medianColor: payload.color,
                medianWidth: nextWidth,
                ...(nextStyle ? { medianStyle: nextStyle } : {}),
              },
            });
          } else {
            onUpdateStroke({
              ...selectedStroke,
              color: payload.color,
              lineOpacity: nextOpacity,
              width: nextWidth,
              lineStyle: nextStyle,
              annotationConfig: annCfg
                ? { ...annCfg, lineColor: payload.color, textBorderColor: payload.color }
                : selectedStroke.annotationConfig,
              fibConfig: selectedStroke.fibConfig
                ? {
                    ...selectedStroke.fibConfig,
                    useOneColor: true,
                    oneColor: payload.color,
                    lineWidth: nextWidth,
                    ...(nextStyle ? { lineStyle: nextStyle } : {}),
                  }
                : selectedStroke.fibConfig,
            });
          }
        }}
      />

      <StylePickerSheet
        isOpen={bottomPicker === 'fill'}
        onClose={() => setBottomPicker('none')}
        anchorRect={pickerAnchorRect}
        color={activeFillBarColor}
        opacity={activeFillOpacity}
        showOpacity={true}
        maxOpacity={isAnnotationTool || toolId === 'arrow_marker' ? 1 : 0.85}
        modalTitle="WARNA LATAR"
        modalSubtitle="WARNA ISI & TRANSPARANSI"
        onCommit={(payload) => {
          const op = typeof payload.opacity === 'number' ? payload.opacity : activeFillOpacity;
          if (isAnnotationTool && annCfg) {
            if (toolId === 'flag' || toolId === 'signpost') {
              onUpdateStroke({ ...selectedStroke, color: payload.color, fillColor: payload.color, fillOpacity: op, fillEnabled: op > 0 });
            } else {
              onUpdateStroke({
                ...selectedStroke,
                fillColor: payload.color,
                fillOpacity: op,
                fillEnabled: op > 0,
                annotationConfig: { ...annCfg, textBgEnabled: op > 0, textBgColor: payload.color, textBgOpacity: op },
              });
            }
          } else if (toolId === 'parallel_channel' && channelCfg) {
            onUpdateStroke({
              ...selectedStroke,
              fillColor: payload.color,
              fillOpacity: op,
              fillEnabled: op > 0,
              channelConfig: { ...channelCfg, showBackground: op > 0, backgroundColor: payload.color, backgroundOpacity: op },
            });
          } else {
            onUpdateStroke({ ...selectedStroke, fillColor: payload.color, fillOpacity: op, fillEnabled: op > 0 });
          }
        }}
      />

      <StylePickerSheet
        isOpen={bottomPicker === 'textColor'}
        onClose={() => setBottomPicker('none')}
        anchorRect={pickerAnchorRect}
        color={textBarColor}
        modalTitle="WARNA TEKS"
        modalSubtitle="KUSTOMISASI WARNA TEKS"
        onCommit={(payload) => {
          onUpdateStroke({ ...selectedStroke, textColor: payload.color });
        }}
      />

      {isPositionTool && positionCfg && (
        <>
          <StylePickerSheet
            isOpen={bottomPicker === 'posTextColor'}
            onClose={() => setBottomPicker('none')}
            anchorRect={pickerAnchorRect}
            color={positionCfg.textColor}
            modalTitle="WARNA TEKS POSISI"
            modalSubtitle="WARNA LABEL STATISTIK"
            onCommit={(payload) => {
              onUpdateStroke({
                ...selectedStroke,
                positionConfig: { ...positionCfg, textColor: payload.color },
              });
            }}
          />
          <StylePickerSheet
            isOpen={bottomPicker === 'posTargetFill'}
            onClose={() => setBottomPicker('none')}
            anchorRect={pickerAnchorRect}
            color={positionCfg.targetFillColor}
            opacity={positionCfg.targetFillOpacity}
            showOpacity={true}
            maxOpacity={0.85}
            modalTitle="WARNA TARGET"
            modalSubtitle="WARNA ZONA TAKE PROFIT"
            onCommit={(payload) => {
              const op = typeof payload.opacity === 'number' ? payload.opacity : positionCfg.targetFillOpacity;
              onUpdateStroke({
                ...selectedStroke,
                positionConfig: { ...positionCfg, targetFillColor: payload.color, targetFillOpacity: op },
              });
            }}
          />
          <StylePickerSheet
            isOpen={bottomPicker === 'posStopFill'}
            onClose={() => setBottomPicker('none')}
            anchorRect={pickerAnchorRect}
            color={positionCfg.stopFillColor}
            opacity={positionCfg.stopFillOpacity}
            showOpacity={true}
            maxOpacity={0.85}
            modalTitle="WARNA STOP"
            modalSubtitle="WARNA ZONA STOP LOSS"
            onCommit={(payload) => {
              const op = typeof payload.opacity === 'number' ? payload.opacity : positionCfg.stopFillOpacity;
              onUpdateStroke({
                ...selectedStroke,
                positionConfig: { ...positionCfg, stopFillColor: payload.color, stopFillOpacity: op },
              });
            }}
          />
        </>
      )}

      {/* Portaled Bottom Action Sheet for "•••" Menu — NEVER overlaps with chart pills or navbar */}
      {showMoreSheet &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[200] flex flex-col justify-end bg-[#121110]/65 pointer-events-auto select-none font-['Plus_Jakarta_Sans',sans-serif]"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setShowMoreSheet(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`relative w-full max-w-xl mx-auto rounded-t-2xl sm:rounded-2xl sm:mb-4 border-b-0 sm:border-b fintech-sheet flex flex-col max-h-[85dvh] overflow-hidden ${
                isDarkTheme ? 'text-[#f5f2eb]' : 'text-[#121110]'
              }`}
            >
              <div className="absolute inset-0 pointer-events-none opacity-20 dark:opacity-10 editorial-ledger-lines z-0" />

              {/* Floating Split Capsule Header */}
              <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
                <div
                  className="pointer-events-auto relative h-[50px] pl-1.5 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2.5 min-w-0 text-left"
                >
                  {moreSubView === 'main' ? (
                    <div
                      className={`w-[34px] h-[34px] flex items-center justify-center shrink-0 ${
                        isDarkTheme ? 'text-[#fb923c]' : 'text-[#ea580c]'
                      }`}
                    >
                      <Settings className="w-[18px] h-[18px]" />
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setMoreSubView('main')}
                      aria-label="Kembali"
                      className="w-[38px] h-[38px] rounded-full fintech-pill-inactive text-[#ea580c] dark:text-[#fb923c] hover:bg-[#ea580c] hover:border-[#ea580c] hover:text-[#faf7ef] flex items-center justify-center transition-colors cursor-pointer active:scale-95 shrink-0"
                    >
                      <ArrowLeft className="w-4 h-4" />
                    </button>
                  )}

                  <div className="min-w-0 text-left">
                    <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] dark:text-[#fb923c] uppercase block leading-none mb-0.5 truncate">
                      {moreSubView === 'main'
                        ? 'OPSI ALAT GAMBAR'
                        : `OPSI ALAT GAMBAR · ${label.toUpperCase()}`}
                    </span>
                    <h2 className="text-[13px] sm:text-sm font-black tracking-tight uppercase truncate leading-tight">
                      {moreSubView === 'template'
                        ? 'Template Gambar'
                        : moreSubView === 'visual_order'
                          ? 'Urutan Visual'
                          : label}
                    </h2>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowMoreSheet(false)}
                  aria-label="Tutup menu opsi gambar"
                  title="Tutup"
                  className="pointer-events-auto relative w-[50px] h-[50px] rounded-full fintech-capsule text-[#716d66] dark:text-[#a69e91] hover:bg-[#ea580c] hover:border-[#ea580c] hover:text-[#faf7ef] flex items-center justify-center transition-colors cursor-pointer active:scale-95 shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </header>

              <div
                className="relative z-10 flex-1 overflow-y-auto overscroll-contain pt-[68px]"
                style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom, 16px))' }}
              >
                {moreSubView === 'main' && (
                  <div className="divide-y divide-[#ded6c5] dark:divide-[#302b26] text-[13.5px] font-medium">
                    {/* Group 1: Template, Urutan visual, Visibilitas interval, Pohon Objek */}
                    <div className="py-1.5 px-2 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setMoreSubView('template');
                        }}
                        className="w-full px-3 py-2.5 min-h-[44px] rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#ede7db] dark:hover:bg-[#201d1a] transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span className="w-5 h-5 flex items-center justify-center shrink-0 text-[#716d66] dark:text-[#a69e91]">
                            <TemplateGridPlusIcon className="w-4 h-4" />
                          </span>
                          <span className="truncate">Template</span>
                        </span>
                        <ChevronRight className="w-4 h-4 shrink-0 text-[#716d66] dark:text-[#a69e91]" />
                      </button>

                      <button
                        type="button"
                        onClick={() => setMoreSubView('visual_order')}
                        className="w-full px-3 py-2.5 min-h-[44px] rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#ede7db] dark:hover:bg-[#201d1a] transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span className="w-5 h-5 flex items-center justify-center shrink-0 text-[#716d66] dark:text-[#a69e91]">
                            <Layers className="w-4 h-4" />
                          </span>
                          <span className="truncate">Urutan visual</span>
                        </span>
                        <ChevronRight className="w-4 h-4 shrink-0 text-[#716d66] dark:text-[#a69e91]" />
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowMoreSheet(false);
                          onOpenSettings('visibility');
                        }}
                        className="w-full px-3 py-2.5 min-h-[44px] rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#ede7db] dark:hover:bg-[#201d1a] transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span className="w-5 h-5 flex items-center justify-center shrink-0 text-[#716d66] dark:text-[#a69e91]">
                            <Clock className="w-4 h-4" />
                          </span>
                          <span className="truncate">Visibilitas interval</span>
                        </span>
                        <ChevronRight className="w-4 h-4 shrink-0 text-[#716d66] dark:text-[#a69e91]" />
                      </button>

                      {onOpenObjectTree && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowMoreSheet(false);
                            onOpenObjectTree();
                          }}
                          className="w-full px-3 py-2.5 min-h-[44px] rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#ede7db] dark:hover:bg-[#201d1a] transition-colors cursor-pointer"
                        >
                          <span className="flex items-center gap-3 min-w-0">
                            <span className="w-5 h-5 flex items-center justify-center shrink-0 text-[#716d66] dark:text-[#a69e91]">
                              <ListTree className="w-4 h-4" />
                            </span>
                            <span className="truncate">Objek...</span>
                          </span>
                          <ChevronRight className="w-4 h-4 shrink-0 text-[#716d66] dark:text-[#a69e91]" />
                        </button>
                      )}
                    </div>

                    {/* Group 2: Duplikat, Magnet */}
                    <div className="py-1.5 px-2 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          setShowMoreSheet(false);
                          onDuplicateStroke(selectedStroke);
                        }}
                        className="w-full px-3 py-2.5 min-h-[44px] rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#ede7db] dark:hover:bg-[#201d1a] transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span className="w-5 h-5 flex items-center justify-center shrink-0 text-[#716d66] dark:text-[#a69e91]">
                            <Copy className="w-4 h-4" />
                          </span>
                          <span className="truncate">Duplikat</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={onCycleMagnetMode}
                        className="w-full px-3 py-2.5 min-h-[44px] rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#ede7db] dark:hover:bg-[#201d1a] transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span className="w-5 h-5 flex items-center justify-center shrink-0 text-[#716d66] dark:text-[#a69e91]">
                            <Magnet className="w-4 h-4" />
                          </span>
                          <span className="truncate">Magnet OHLC</span>
                        </span>
                        <span
                          className={`text-[11px] font-mono-num font-bold uppercase tracking-wider shrink-0 px-2 py-0.5 rounded-md ${
                            magnetMode !== 'off'
                              ? 'bg-[#ebe3d3]/92 dark:bg-[#f5f2eb]/16 text-[#ea580c] dark:text-[#fb923c] border border-[#c8beaa] dark:border-[#f5f2eb]/20'
                              : 'text-[#716d66] dark:text-[#a69e91]'
                          }`}
                        >
                          {magnetLabel}
                        </span>
                      </button>
                    </div>

                    {/* Group 3: Kunci, Sembunyikan, Hapus */}
                    <div className="py-1.5 px-2 space-y-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateStroke({ ...selectedStroke, locked: !selectedStroke.locked });
                          setShowMoreSheet(false);
                        }}
                        className="w-full px-3 py-2.5 min-h-[44px] rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#ede7db] dark:hover:bg-[#201d1a] transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-5 h-5 flex items-center justify-center shrink-0 ${
                              selectedStroke.locked
                                ? 'text-[#ea580c] dark:text-[#fb923c]'
                                : 'text-[#716d66] dark:text-[#a69e91]'
                            }`}
                          >
                            {selectedStroke.locked ? (
                              <Lock className="w-4 h-4" />
                            ) : (
                              <Unlock className="w-4 h-4" />
                            )}
                          </span>
                          <span className="truncate">
                            {selectedStroke.locked ? 'Buka Kunci' : 'Kunci'}
                          </span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onUpdateStroke({ ...selectedStroke, hidden: true });
                          setShowMoreSheet(false);
                        }}
                        className="w-full px-3 py-2.5 min-h-[44px] rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#ede7db] dark:hover:bg-[#201d1a] transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span className="w-5 h-5 flex items-center justify-center shrink-0 text-[#716d66] dark:text-[#a69e91]">
                            <EyeOff className="w-4 h-4" />
                          </span>
                          <span className="truncate">Sembunyikan</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowMoreSheet(false);
                          onDeleteStroke(selectedStroke.id);
                        }}
                        className="w-full px-3 py-2.5 min-h-[44px] rounded-lg flex items-center justify-between gap-3 text-left text-[#dc2626] hover:bg-[#dc2626]/10 transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span className="w-5 h-5 flex items-center justify-center shrink-0 text-[#dc2626]">
                            <Trash2 className="w-4 h-4" />
                          </span>
                          <span className="truncate">Hapus</span>
                        </span>
                      </button>
                    </div>

                    {/* Group 4: Pengaturan... */}
                    <div className="py-1.5 px-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowMoreSheet(false);
                          onOpenSettings('style');
                        }}
                        className="w-full px-3 py-2.5 min-h-[44px] rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#ede7db] dark:hover:bg-[#201d1a] transition-colors cursor-pointer font-semibold"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span className="w-5 h-5 flex items-center justify-center shrink-0 text-[#716d66] dark:text-[#a69e91]">
                            <Settings className="w-4 h-4" />
                          </span>
                          <span className="truncate">Pengaturan...</span>
                        </span>
                        <ChevronRight className="w-4 h-4 shrink-0 text-[#716d66] dark:text-[#a69e91]" />
                      </button>
                    </div>
                  </div>
                )}

                {moreSubView === 'template' && (
                  <DrawingTemplateMenuContent
                    stroke={selectedStroke}
                    toolLabel={label}
                    templates={templates}
                    isDarkTheme={isDarkTheme}
                    inSheet
                    onOpenSaveModal={() => {
                      setShowMoreSheet(false);
                      setShowSaveTemplateModal(true);
                    }}
                    onApplyDefault={() => {
                      onUpdateStroke(resetStrokeStyleToDefault(selectedStroke));
                      setShowMoreSheet(false);
                    }}
                    onApplyTemplate={(tpl) => {
                      onUpdateStroke(applyDrawingTemplateToStroke(selectedStroke, tpl));
                      setShowMoreSheet(false);
                    }}
                    onDeleteTemplate={(tplId) =>
                      setTemplates(
                        deleteDrawingTemplate(tplId, selectedStroke.toolId, selectedStroke.type)
                      )
                    }
                  />
                )}

                {moreSubView === 'visual_order' && (
                  <div className="py-1.5 px-2 space-y-0.5 text-[13.5px] font-medium">
                    <button
                      type="button"
                      onClick={() => {
                        onBringToFront(selectedStroke.id);
                        setShowMoreSheet(false);
                      }}
                      className="w-full px-3 py-2.5 min-h-[44px] rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#ede7db] dark:hover:bg-[#201d1a] transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="w-5 h-5 flex items-center justify-center shrink-0 text-[#716d66] dark:text-[#a69e91]">
                          <ArrowUpToLine className="w-4 h-4" />
                        </span>
                        <span className="truncate">Bawa ke Depan</span>
                      </span>
                    </button>
                    {onBringForward && (
                      <button
                        type="button"
                        onClick={() => {
                          onBringForward(selectedStroke.id);
                          setShowMoreSheet(false);
                        }}
                        className="w-full px-3 py-2.5 min-h-[44px] rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#ede7db] dark:hover:bg-[#201d1a] transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span className="w-5 h-5 flex items-center justify-center shrink-0 text-[#716d66] dark:text-[#a69e91]">
                            <ArrowUp className="w-4 h-4" />
                          </span>
                          <span className="truncate">Naikkan Selapis</span>
                        </span>
                      </button>
                    )}
                    {onSendBackward && (
                      <button
                        type="button"
                        onClick={() => {
                          onSendBackward(selectedStroke.id);
                          setShowMoreSheet(false);
                        }}
                        className="w-full px-3 py-2.5 min-h-[44px] rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#ede7db] dark:hover:bg-[#201d1a] transition-colors cursor-pointer"
                      >
                        <span className="flex items-center gap-3 min-w-0">
                          <span className="w-5 h-5 flex items-center justify-center shrink-0 text-[#716d66] dark:text-[#a69e91]">
                            <ArrowDown className="w-4 h-4" />
                          </span>
                          <span className="truncate">Turunkan Selapis</span>
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        onSendToBack(selectedStroke.id);
                        setShowMoreSheet(false);
                      }}
                      className="w-full px-3 py-2.5 min-h-[44px] rounded-lg flex items-center justify-between gap-3 text-left hover:bg-[#ede7db] dark:hover:bg-[#201d1a] transition-colors cursor-pointer"
                    >
                      <span className="flex items-center gap-3 min-w-0">
                        <span className="w-5 h-5 flex items-center justify-center shrink-0 text-[#716d66] dark:text-[#a69e91]">
                          <ArrowDownToLine className="w-4 h-4" />
                        </span>
                        <span className="truncate">Kirim ke Belakang</span>
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        )}

      <SaveDrawingTemplateModal
        isOpen={showSaveTemplateModal}
        toolLabel={label}
        existingTemplates={templates}
        isDarkTheme={isDarkTheme}
        onClose={() => setShowSaveTemplateModal(false)}
        onSave={handleSaveTemplateByName}
      />
    </div>
  );
};
