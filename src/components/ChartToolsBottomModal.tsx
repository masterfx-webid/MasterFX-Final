import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  ArrowUpToLine,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  Folder,
  FolderMinus,
  FolderOpen,
  FolderPlus,
  GripVertical,
  Layers,
  Lock,
  Minus,
  Pencil,
  PenLine,
  Settings,
  Square,
  Trash2,
  TrendingUp,
  Unlock,
  X,
} from 'lucide-react';
import {
  BacktestCurrency,
  BacktestPosition,
  ChartType,
  SmcMtfSettings,
  SymbolInfo,
} from '../types';
import { TIMEFRAMES } from '../constants/symbols';
import { TabType } from './SmcMtfModal';
import { PenStroke } from './MasterFxChart';
import { getDrawingToolLabel } from './DrawingToolsBottomModal';
import {
  DrawingLayerGroup,
  ObjectTreeNode,
  SmcLayerId,
  buildObjectTreeNodes,
  consolidateGroupedTokens,
  getActiveSmcLayerIds,
  getUnifiedLayerTokens,
  loadDrawingGroups,
  mergeStoredLayerOrder,
  moveTreeNodeByDirection,
  normalizeSmcLayerId,
  reorderTokenList,
  reorderTreeNodes,
  saveDrawingGroups,
  toGroupNodeId,
  toStrokeToken,
} from '../utils/objectLayerOrder';

export type ChartToolSheetMode = 'objects' | 'chart_type';

interface ChartTypeOption {
  id: ChartType;
  label: string;
  iconType: string;
}

const CHART_TYPES_LIST: ChartTypeOption[] = [
  { id: 'bar', label: 'Bar', iconType: 'bar' },
  { id: 'candle', label: 'Candle', iconType: 'candle' },
  { id: 'hollow', label: 'Candle Kosong', iconType: 'hollow' },
  { id: 'candle_volume', label: 'Candle Volume', iconType: 'candle_vol' },
  { id: 'line', label: 'Garis', iconType: 'line' },
  { id: 'line_markers', label: 'Garis Penanda', iconType: 'line_markers' },
  { id: 'step_line', label: 'Garis Bertingkat', iconType: 'step_line' },
  { id: 'area', label: 'Area', iconType: 'area' },
  { id: 'area_hlc', label: 'Area HLC', iconType: 'area_hlc' },
  { id: 'baseline', label: 'Garis Dasar', iconType: 'baseline' },
  { id: 'columns', label: 'Kolom', iconType: 'columns' },
  { id: 'high_low', label: 'High / Low', iconType: 'high_low' },
  { id: 'heikin_ashi', label: 'Heikin Ashi', iconType: 'heikin_ashi' },
  { id: 'renko', label: 'Renko', iconType: 'renko' },
  { id: 'point_figure', label: 'Poin & Figur', iconType: 'point_figure' },
];

export interface ChartToolsBottomModalProps {
  mode: ChartToolSheetMode | null;
  onClose: () => void;
  currentSymbol: SymbolInfo;
  granularity: number;
  // Chart Type & Main Series
  chartType: ChartType;
  onSelectChartType: (chartType: ChartType) => void;
  showMainSeries?: boolean;
  onToggleMainSeriesVisibility?: () => void;
  onOpenChartSettings?: () => void;
  onShowFeedback?: (text: string, tone?: 'neutral' | 'profit' | 'loss') => void;
  // SMC Object Tree (Objek)
  smcSettings: SmcMtfSettings;
  onUpdateSmcSettings: (settings: Partial<SmcMtfSettings>) => void;
  onOpenSmcModal: (tab?: TabType) => void;
  hideIndicators?: boolean;
  onSetHideIndicators?: (hidden: boolean) => void;
  hidePositionsAndOrders?: boolean;
  onSetHidePositionsAndOrders?: (hidden: boolean) => void;
  // Objek: Pen & Backtest
  penStrokes: PenStroke[];
  selectedStrokeId?: string | null;
  onSelectPenStroke?: (id: string | null) => void;
  onDuplicatePenStroke?: (id: string) => void;
  onRemovePenStroke: (id: string) => void;
  onRemoveManyPenStrokes?: (ids: string[]) => void;
  onTogglePenStrokeHidden?: (id: string) => void;
  onSetPenStrokesHidden?: (ids: string[], hidden: boolean) => void;
  onTogglePenStrokeLock?: (id: string) => void;
  onSetPenStrokesLock?: (ids: string[], locked: boolean) => void;
  onAssignPenStrokesGroup?: (ids: string[], groupId: string | null) => void;
  onSetAllPenHidden?: (hidden: boolean) => void;
  onReorderPenStrokes?: (orderedStrokeIdsBackToFront: string[]) => void;
  onOpenPenStrokeSettings?: (id: string) => void;
  onClearAllPen: () => void;
  backtestOrders: BacktestPosition[];
  backtestCurrency: BacktestCurrency;
  selectedChartOrderId?: string | null;
  onSelectChartOrder?: (order: BacktestPosition) => void;
  onCloseChartOrder?: (order: BacktestPosition) => void;
  onOpenBacktest: () => void;
  disableEscape?: boolean;
}

interface SmcLayerMeta {
  id: SmcLayerId;
  tab: TabType;
  name: string;
  onRemove: () => void;
}

export const ChartToolsBottomModal: React.FC<ChartToolsBottomModalProps> = ({
  mode,
  onClose,
  currentSymbol,
  granularity,
  chartType,
  onSelectChartType,
  showMainSeries = true,
  onToggleMainSeriesVisibility,
  onOpenChartSettings,
  onShowFeedback,
  smcSettings,
  onUpdateSmcSettings,
  onOpenSmcModal,
  hideIndicators = false,
  onSetHideIndicators,
  hidePositionsAndOrders = false,
  onSetHidePositionsAndOrders,
  penStrokes,
  selectedStrokeId = null,
  onSelectPenStroke,
  onDuplicatePenStroke,
  onRemovePenStroke,
  onRemoveManyPenStrokes,
  onTogglePenStrokeHidden,
  onSetPenStrokesHidden,
  onTogglePenStrokeLock,
  onSetPenStrokesLock,
  onAssignPenStrokesGroup,
  onSetAllPenHidden,
  onReorderPenStrokes,
  onOpenPenStrokeSettings,
  onClearAllPen,
  backtestOrders,
  selectedChartOrderId = null,
  onSelectChartOrder,
  onCloseChartOrder,
  onOpenBacktest,
  disableEscape = false,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [isRootExpanded, setIsRootExpanded] = useState<boolean>(true);
  const [isOrdersExpanded, setIsOrdersExpanded] = useState<boolean>(true);
  const [isMultiSelectMode, setIsMultiSelectMode] = useState<boolean>(false);
  const [checkedItemIds, setCheckedItemIds] = useState<string[]>([]);
  const [groups, setGroups] = useState<DrawingLayerGroup[]>(() =>
    loadDrawingGroups(currentSymbol.id)
  );
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [editingGroupName, setEditingGroupName] = useState<string>('');
  const [draggingDragKey, setDraggingDragKey] = useState<string | null>(null);
  const [dragTargetIndex, setDragTargetIndex] = useState<number | null>(null);

  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const pendingHoldRef = useRef<{
    token: string;
    pointerId: number;
    startX: number;
    startY: number;
  } | null>(null);
  const activeDragRef = useRef<{
    dragKey: string;
    scope: 'top' | { groupId: string };
    keys: string[];
    pointerId: number;
    startIndex: number;
    targetIndex: number;
  } | null>(null);
  const unifiedTokensRef = useRef<string[]>([]);
  const treeNodesRef = useRef<ObjectTreeNode[]>([]);

  useEffect(() => {
    setGroups(loadDrawingGroups(currentSymbol.id));
    setEditingGroupId(null);
    setCheckedItemIds([]);
    setIsMultiSelectMode(false);
  }, [currentSymbol.id]);

  useEffect(() => {
    if (!mode || disableEscape) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (editingGroupId) {
          setEditingGroupId(null);
          return;
        }
        if (isMultiSelectMode) {
          setIsMultiSelectMode(false);
          setCheckedItemIds([]);
          return;
        }
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, onClose, disableEscape, editingGroupId, isMultiSelectMode]);

  const activeSmcIds = useMemo(
    () => getActiveSmcLayerIds(smcSettings),
    [smcSettings]
  );

  const smcLayerMetaMap = useMemo(() => {
    const map = new Map<SmcLayerId, SmcLayerMeta>();
    map.set('ob', {
      id: 'ob',
      tab: 'ob',
      name: 'Order Block (OB)',
      onRemove: () => onUpdateSmcSettings({ showOBs: false, showBBs: false }),
    });
    map.set('fvg', {
      id: 'fvg',
      tab: 'fvg',
      name: 'Fair Value Gap (FVG)',
      onRemove: () => onUpdateSmcSettings({ show_fvg: false, show_fvg2: false }),
    });
    map.set('liq', {
      id: 'liq',
      tab: 'liq',
      name: 'Likuiditas (Liquidity)',
      onRemove: () => onUpdateSmcSettings({ showLiquidity: false }),
    });
    map.set('sr', {
      id: 'sr',
      tab: 'sr',
      name: 'Support & Resistance',
      onRemove: () => onUpdateSmcSettings({ showSR: false }),
    });
    map.set('ocl', {
      id: 'ocl',
      tab: 'ocl',
      name: 'OCL (Open Close Level)',
      onRemove: () => onUpdateSmcSettings({ showOcl: false }),
    });
    map.set('daily_bias', {
      id: 'daily_bias',
      tab: 'daily_bias',
      name: 'Daily Bias (ICT & MSNR)',
      onRemove: () => onUpdateSmcSettings({ showDailyBias: false }),
    });
    map.set('tl', {
      id: 'tl',
      tab: 'tl',
      name: 'Garis Tren (Trendlines)',
      onRemove: () => onUpdateSmcSettings({ showTrendlines: false }),
    });
    map.set('fib', {
      id: 'fib',
      tab: 'fib',
      name: 'Fibonacci ICT OTE',
      onRemove: () => onUpdateSmcSettings({ showFibInput: false, showFib2Input: false }),
    });
    map.set('session', {
      id: 'session',
      tab: 'session',
      name: 'Sesi Killzones',
      onRemove: () => onUpdateSmcSettings({ showSessions: false }),
    });
    map.set('vp', {
      id: 'vp',
      tab: 'vp',
      name: 'Volume Profile',
      onRemove: () => onUpdateSmcSettings({ showVolumeProfile: false }),
    });
    map.set('obos', {
      id: 'obos',
      tab: 'obos',
      name: 'Overbought / Oversold',
      onRemove: () => onUpdateSmcSettings({ showObOs: false }),
    });
    map.set('butterfly', {
      id: 'butterfly',
      tab: 'butterfly',
      name: 'Patterns',
      onRemove: () => onUpdateSmcSettings({ showButterfly: false }),
    });
    map.set('kramat', {
      id: 'kramat',
      tab: 'kramat',
      name: 'Area Kramat',
      onRemove: () => onUpdateSmcSettings({ showKramat: false }),
    });
    map.set('candle_patterns', {
      id: 'candle_patterns',
      tab: 'candle_patterns',
      name: 'Candle Patterns',
      onRemove: () => onUpdateSmcSettings({ showCandlePatterns: false }),
    });
    map.set('bbma', {
      id: 'bbma',
      tab: 'bbma',
      name: 'BBMA Oma Ally',
      onRemove: () => onUpdateSmcSettings({ showBbma: false }),
    });
    map.set('ma', {
      id: 'ma',
      tab: 'ma',
      name: 'Moving Average',
      onRemove: () => onUpdateSmcSettings({ showMovingAverages: false }),
    });
    map.set('rally_smc', {
      id: 'rally_smc',
      tab: 'rally_smc',
      name: 'Rally SMC Pro',
      onRemove: () => onUpdateSmcSettings({ showRallySmc: false }),
    });
    map.set('market_structure', {
      id: 'market_structure',
      tab: 'market_structure',
      name: 'Market Structure',
      onRemove: () => onUpdateSmcSettings({ showMarketStructure: false }),
    });
    return map;
  }, [onUpdateSmcSettings]);

  const hiddenSmcSet = useMemo(() => {
    const set = new Set<string>();
    for (const raw of smcSettings.hiddenLayerIds || []) {
      const normalized = normalizeSmcLayerId(raw) || raw;
      set.add(normalized);
    }
    return set;
  }, [smcSettings.hiddenLayerIds]);

  const strokeMap = useMemo(() => {
    const map = new Map<string, PenStroke>();
    for (const stroke of penStrokes) {
      map.set(stroke.id, stroke);
    }
    return map;
  }, [penStrokes]);

  const unifiedTokens = useMemo(
    () =>
      getUnifiedLayerTokens(
        smcSettings.layerOrder,
        activeSmcIds,
        penStrokes.map((s) => s.id)
      ),
    [smcSettings.layerOrder, activeSmcIds, penStrokes]
  );

  unifiedTokensRef.current = unifiedTokens;

  const strokeGroupMap = useMemo(() => {
    const map = new Map<string, string | null | undefined>();
    for (const stroke of penStrokes) {
      map.set(stroke.id, stroke.groupId);
    }
    return map;
  }, [penStrokes]);

  // Prune empty persisted groups when strokes are deleted/cleared
  useEffect(() => {
    const activeGroupIds = new Set<string>();
    for (const s of penStrokes) {
      if (s.groupId) activeGroupIds.add(s.groupId);
    }
    setGroups((prev) => {
      const next = prev.filter((g) => activeGroupIds.has(g.id));
      if (next.length !== prev.length) {
        saveDrawingGroups(currentSymbol.id, next);
        return next;
      }
      return prev;
    });
  }, [penStrokes, currentSymbol.id]);

  const treeNodes = useMemo(
    () => buildObjectTreeNodes(unifiedTokens, strokeGroupMap, groups),
    [unifiedTokens, strokeGroupMap, groups]
  );
  treeNodesRef.current = treeNodes;

  const groupNodeMap = useMemo(() => {
    const map = new Map<string, Extract<ObjectTreeNode, { kind: 'group' }>>();
    for (const node of treeNodes) {
      if (node.kind === 'group') {
        map.set(node.group.id, node);
      }
    }
    return map;
  }, [treeNodes]);

  // Two-way sync: Chart selectedStrokeId -> Object Tree highlight & auto-expand parent group + scroll into view
  useEffect(() => {
    if (mode !== 'objects') return;
    if (selectedStrokeId) {
      const tok = toStrokeToken(selectedStrokeId);
      setSelectedNodeId(tok);
      setIsRootExpanded(true);
      const st = strokeMap.get(selectedStrokeId);
      if (st?.groupId) {
        setGroups((prev) => {
          const target = prev.find((g) => g.id === st.groupId);
          if (target?.collapsed) {
            const next = prev.map((g) =>
              g.id === st.groupId ? { ...g, collapsed: false } : g
            );
            saveDrawingGroups(currentSymbol.id, next);
            return next;
          }
          return prev;
        });
      }
      requestAnimationFrame(() => {
        const el = rowRefs.current.get(tok);
        if (el) {
          el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        }
      });
    } else {
      setSelectedNodeId((prev) => (prev && prev.startsWith('stroke:') ? null : prev));
    }
  }, [mode, selectedStrokeId, strokeMap, currentSymbol.id]);

  // Two-way sync: Chart selectedChartOrderId -> Object Tree highlight
  useEffect(() => {
    if (mode !== 'objects') return;
    if (selectedChartOrderId) {
      setIsRootExpanded(true);
      setIsOrdersExpanded(true);
      setSelectedNodeId(`order:${selectedChartOrderId}`);
    } else {
      setSelectedNodeId((prev) => (prev && prev.startsWith('order:') ? null : prev));
    }
  }, [mode, selectedChartOrderId]);

  // Keep selectedNodeId & checkedItemIds valid when layers or orders change
  useEffect(() => {
    const validIds = new Set<string>(['series:main']);
    for (const tok of unifiedTokens) validIds.add(tok);
    for (const node of treeNodes) validIds.add(node.nodeId);
    for (const ord of backtestOrders) {
      if (ord.symbolId === currentSymbol.id) validIds.add(`order:${ord.id}`);
    }
    if (selectedNodeId && !validIds.has(selectedNodeId)) {
      setSelectedNodeId(null);
    }
    setCheckedItemIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [selectedNodeId, unifiedTokens, treeNodes, backtestOrders, currentSymbol.id]);

  const commitTokenOrder = useCallback(
    (nextTokensTopToBottom: string[]) => {
      const nextStored = mergeStoredLayerOrder(
        smcSettings.layerOrder,
        nextTokensTopToBottom
      );
      onUpdateSmcSettings({ layerOrder: nextStored });

      if (onReorderPenStrokes) {
        const backToFrontStrokeIds = [...nextTokensTopToBottom]
          .reverse()
          .filter((t) => t.startsWith('stroke:'))
          .map((t) => t.slice(7));
        onReorderPenStrokes(backToFrontStrokeIds);
      }
    },
    [smcSettings.layerOrder, onUpdateSmcSettings, onReorderPenStrokes]
  );

  const persistGroups = useCallback(
    (updater: (prev: DrawingLayerGroup[]) => DrawingLayerGroup[]) => {
      setGroups((prev) => {
        const next = updater(prev);
        saveDrawingGroups(currentSymbol.id, next);
        return next;
      });
    },
    [currentSymbol.id]
  );

  const handleToggleSmcLayerHidden = useCallback(
    (layerId: SmcLayerId) => {
      if (hideIndicators && onSetHideIndicators) {
        // Exit global hideIndicators mode while keeping sibling active indicators hidden so only the tapped layer turns visible
        onSetHideIndicators(false);
        const normalizedSet = new Set<string>(
          (smcSettings.hiddenLayerIds || []).map((id) => normalizeSmcLayerId(id) || id)
        );
        for (const activeId of activeSmcIds) {
          if (activeId !== layerId) {
            normalizedSet.add(activeId);
          }
        }
        normalizedSet.delete(layerId);
        onUpdateSmcSettings({ hiddenLayerIds: Array.from(normalizedSet) });
        return;
      }
      const normalizedSet = new Set<string>(
        (smcSettings.hiddenLayerIds || []).map((id) => normalizeSmcLayerId(id) || id)
      );
      if (normalizedSet.has(layerId)) {
        normalizedSet.delete(layerId);
      } else {
        normalizedSet.add(layerId);
      }
      onUpdateSmcSettings({ hiddenLayerIds: Array.from(normalizedSet) });
    },
    [hideIndicators, onSetHideIndicators, activeSmcIds, smcSettings.hiddenLayerIds, onUpdateSmcSettings]
  );

  const allActiveLayersHidden = useMemo(() => {
    const hasAnyLayer = activeSmcIds.length > 0 || penStrokes.length > 0;
    if (!hasAnyLayer) return false;
    const allSmcHidden =
      activeSmcIds.length === 0 ||
      hideIndicators ||
      activeSmcIds.every((id) => hiddenSmcSet.has(id));
    const allStrokesHidden =
      penStrokes.length === 0 || penStrokes.every((s) => Boolean(s.hidden));
    return allSmcHidden && allStrokesHidden;
  }, [activeSmcIds, hiddenSmcSet, penStrokes, hideIndicators]);

  const handleToggleAllObjectsVisibility = useCallback(() => {
    const nextHidden = !allActiveLayersHidden;
    if (penStrokes.length > 0) {
      onSetAllPenHidden?.(nextHidden);
    }
    if (!nextHidden && hideIndicators && onSetHideIndicators) {
      onSetHideIndicators(false);
    }
    if (activeSmcIds.length > 0) {
      const currentSet = new Set<string>(
        (smcSettings.hiddenLayerIds || []).map((id) => normalizeSmcLayerId(id) || id)
      );
      if (nextHidden) {
        activeSmcIds.forEach((id) => currentSet.add(id));
      } else {
        activeSmcIds.forEach((id) => currentSet.delete(id));
      }
      onUpdateSmcSettings({ hiddenLayerIds: Array.from(currentSet) });
    }
    onShowFeedback?.(
      nextHidden ? 'Semua objek & indikator disembunyikan' : 'Semua objek & indikator ditampilkan',
      'neutral'
    );
  }, [
    allActiveLayersHidden,
    penStrokes.length,
    activeSmcIds,
    hideIndicators,
    onSetHideIndicators,
    smcSettings.hiddenLayerIds,
    onSetAllPenHidden,
    onUpdateSmcSettings,
    onShowFeedback,
  ]);

  const handleCreateGroupFromStrokeIds = useCallback(
    (strokeIds: string[], customName?: string) => {
      const uniqueIds = Array.from(new Set(strokeIds)).filter((id) => strokeMap.has(id));
      if (uniqueIds.length === 0 || !onAssignPenStrokesGroup) return;

      const groupId = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const nextNumber = groups.length + 1;
      const groupName = (customName || `Grup Gambar ${nextNumber}`).trim();

      persistGroups((prev) => [...prev, { id: groupId, name: groupName, collapsed: false }]);
      onAssignPenStrokesGroup(uniqueIds, groupId);

      const consolidated = consolidateGroupedTokens(unifiedTokensRef.current, uniqueIds);
      commitTokenOrder(consolidated);

      setIsMultiSelectMode(false);
      setCheckedItemIds([]);
      setSelectedNodeId(toGroupNodeId(groupId));
      setEditingGroupId(groupId);
      setEditingGroupName(groupName);
      onShowFeedback?.(`Grup "${groupName}" dibuat (${uniqueIds.length} objek)`, 'neutral');
    },
    [
      strokeMap,
      onAssignPenStrokesGroup,
      groups.length,
      persistGroups,
      commitTokenOrder,
      onShowFeedback,
    ]
  );

  const handleUngroup = useCallback(
    (groupId: string) => {
      const grpNode = groupNodeMap.get(groupId);
      const memberIds = grpNode?.strokeIds || penStrokes.filter((s) => s.groupId === groupId).map((s) => s.id);
      if (memberIds.length > 0) {
        onAssignPenStrokesGroup?.(memberIds, null);
      }
      persistGroups((prev) => prev.filter((g) => g.id !== groupId));
      if (selectedNodeId === toGroupNodeId(groupId)) {
        setSelectedNodeId(memberIds[0] ? toStrokeToken(memberIds[0]) : null);
      }
      onShowFeedback?.('Grup dipisahkan ke lapisan utama', 'neutral');
    },
    [groupNodeMap, penStrokes, onAssignPenStrokesGroup, persistGroups, selectedNodeId, onShowFeedback]
  );

  const handleCommitRenameGroup = useCallback(() => {
    if (!editingGroupId) return;
    const trimmed = editingGroupName.trim();
    if (trimmed) {
      persistGroups((prev) =>
        prev.map((g) => (g.id === editingGroupId ? { ...g, name: trimmed } : g))
      );
    }
    setEditingGroupId(null);
    setEditingGroupName('');
  }, [editingGroupId, editingGroupName, persistGroups]);

  const handleMoveSelectedLayer = useCallback(
    (direction: 'front' | 'back' | 'forward' | 'backward') => {
      if (!selectedNodeId) return;
      // Check if selectedNodeId is a stroke inside a group -> move within group siblings first
      if (selectedNodeId.startsWith('stroke:')) {
        const sid = selectedNodeId.slice(7);
        const st = strokeMap.get(sid);
        if (st?.groupId) {
          const grpNode = groupNodeMap.get(st.groupId);
          if (grpNode && grpNode.tokens.length > 1) {
            const localIdx = grpNode.tokens.indexOf(selectedNodeId);
            if (localIdx !== -1) {
              let targetLocalIdx = localIdx;
              if (direction === 'front') targetLocalIdx = 0;
              else if (direction === 'back') targetLocalIdx = grpNode.tokens.length - 1;
              else if (direction === 'forward') targetLocalIdx = Math.max(0, localIdx - 1);
              else if (direction === 'backward') targetLocalIdx = Math.min(grpNode.tokens.length - 1, localIdx + 1);
              if (targetLocalIdx !== localIdx) {
                const reorderedGroupTokens = reorderTokenList(grpNode.tokens, localIdx, targetLocalIdx);
                const nextTokens = unifiedTokens.map((tok) => {
                  const posInGrp = grpNode.tokens.indexOf(tok);
                  return posInGrp === -1 ? tok : reorderedGroupTokens[posInGrp];
                });
                commitTokenOrder(nextTokens);
              }
              return;
            }
          }
        }
      }

      const nextTokens = moveTreeNodeByDirection(treeNodes, selectedNodeId, direction);
      if (nextTokens.join('|') !== unifiedTokens.join('|')) {
        commitTokenOrder(nextTokens);
      }
    },
    [selectedNodeId, strokeMap, groupNodeMap, unifiedTokens, treeNodes, commitTokenOrder]
  );

  const clearLongPressTimer = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    pendingHoldRef.current = null;
  }, []);

  const beginDragSession = useCallback(
    (dragKey: string, scope: 'top' | { groupId: string }, pointerId: number) => {
      let keys: string[] = [];
      if (scope === 'top') {
        keys = treeNodesRef.current.map((n) => n.nodeId);
      } else {
        const grpNode = treeNodesRef.current.find(
          (n): n is Extract<ObjectTreeNode, { kind: 'group' }> =>
            n.kind === 'group' && n.group.id === scope.groupId
        );
        keys = grpNode ? grpNode.tokens : [];
      }
      const startIndex = keys.indexOf(dragKey);
      if (startIndex === -1 || keys.length <= 1) return;

      activeDragRef.current = {
        dragKey,
        scope,
        keys,
        pointerId,
        startIndex,
        targetIndex: startIndex,
      };
      setDraggingDragKey(dragKey);
      setDragTargetIndex(startIndex);
      setSelectedNodeId(dragKey);
      if (dragKey.startsWith('stroke:')) {
        onSelectPenStroke?.(dragKey.slice(7));
      }

      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        try {
          navigator.vibrate(14);
        } catch {
          // Ignore vibrate failures
        }
      }
    },
    [onSelectPenStroke]
  );

  useEffect(() => {
    const handleWindowPointerMove = (e: PointerEvent) => {
      if (pendingHoldRef.current && e.pointerId === pendingHoldRef.current.pointerId) {
        const dx = Math.abs(e.clientX - pendingHoldRef.current.startX);
        const dy = Math.abs(e.clientY - pendingHoldRef.current.startY);
        if (dx > 8 || dy > 8) {
          clearLongPressTimer();
        }
      }

      const active = activeDragRef.current;
      if (!active || e.pointerId !== active.pointerId) return;

      if (e.cancelable) e.preventDefault();

      const keys = active.keys;
      if (keys.length <= 1) return;

      let nextIdx = keys.length - 1;
      for (let i = 0; i < keys.length; i++) {
        const el = rowRefs.current.get(keys[i]);
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        if (e.clientY < midY) {
          nextIdx = i;
          break;
        }
      }

      if (nextIdx !== active.targetIndex) {
        active.targetIndex = nextIdx;
        setDragTargetIndex(nextIdx);
      }
    };

    const finishPointerInteraction = (e: PointerEvent) => {
      if (pendingHoldRef.current && e.pointerId === pendingHoldRef.current.pointerId) {
        clearLongPressTimer();
      }

      const active = activeDragRef.current;
      if (!active || e.pointerId !== active.pointerId) return;

      const { scope, keys, startIndex, targetIndex } = active;
      activeDragRef.current = null;
      setDraggingDragKey(null);
      setDragTargetIndex(null);

      if (targetIndex !== startIndex) {
        if (scope === 'top') {
          const nextTokens = reorderTreeNodes(treeNodesRef.current, startIndex, targetIndex);
          commitTokenOrder(nextTokens);
        } else {
          const reorderedGroupTokens = reorderTokenList(keys, startIndex, targetIndex);
          const nextTokens = unifiedTokensRef.current.map((tok) => {
            const idx = keys.indexOf(tok);
            return idx === -1 ? tok : reorderedGroupTokens[idx];
          });
          commitTokenOrder(nextTokens);
        }
      }
    };

    window.addEventListener('pointermove', handleWindowPointerMove, { passive: false });
    window.addEventListener('pointerup', finishPointerInteraction);
    window.addEventListener('pointercancel', finishPointerInteraction);
    return () => {
      clearLongPressTimer();
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', finishPointerInteraction);
      window.removeEventListener('pointercancel', finishPointerInteraction);
    };
  }, [clearLongPressTimer, commitTokenOrder]);

  // Reset drag state if modal closes
  useEffect(() => {
    if (!mode) {
      clearLongPressTimer();
      activeDragRef.current = null;
      setDraggingDragKey(null);
      setDragTargetIndex(null);
      setEditingGroupId(null);
      setIsMultiSelectMode(false);
      setCheckedItemIds([]);
    }
  }, [mode, clearLongPressTimer]);

  const handleHandlePointerDown = useCallback(
    (dragKey: string, scope: 'top' | { groupId: string }, e: React.PointerEvent) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      e.stopPropagation();
      clearLongPressTimer();
      beginDragSession(dragKey, scope, e.pointerId);
    },
    [clearLongPressTimer, beginDragSession]
  );

  const handleRowPointerDown = useCallback(
    (dragKey: string, scope: 'top' | { groupId: string }, e: React.PointerEvent) => {
      if (isMultiSelectMode) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, input')) return;

      clearLongPressTimer();
      pendingHoldRef.current = {
        token: dragKey,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
      };
      longPressTimerRef.current = window.setTimeout(() => {
        const pending = pendingHoldRef.current;
        if (!pending || pending.token !== dragKey) return;
        pendingHoldRef.current = null;
        longPressTimerRef.current = null;
        beginDragSession(dragKey, scope, pending.pointerId);
      }, 200);
    },
    [isMultiSelectMode, clearLongPressTimer, beginDragSession]
  );

  const tfLabel = useMemo(
    () => TIMEFRAMES.find((t) => t.value === granularity)?.label || `${granularity}s`,
    [granularity]
  );

  const getStrokeLabel = (stroke: PenStroke): { title: string; subtitle?: string } => {
    const title = getDrawingToolLabel(stroke.toolId, stroke.type);
    if (stroke.labelText?.trim()) {
      return { title, subtitle: stroke.labelText.trim() };
    }
    if (stroke.type === 'horizontal') {
      const px = stroke.points?.[0]?.price;
      return {
        title,
        subtitle:
          typeof px === 'number' && Number.isFinite(px)
            ? px.toFixed(currentSymbol.decimals)
            : undefined,
      };
    }
    return { title };
  };

  const renderStrokeIcon = (stroke: PenStroke) => {
    const colorStyle = stroke.color ? { color: stroke.color } : undefined;
    switch (stroke.type) {
      case 'horizontal':
        return (
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={colorStyle}
            aria-hidden="true"
          >
            <line x1="3.5" y1="12" x2="10.2" y2="12" />
            <circle cx="12" cy="12" r="1.8" />
            <line x1="13.8" y1="12" x2="20.5" y2="12" />
          </svg>
        );
      case 'box':
        return <Square className="w-4 h-4" strokeWidth={1} style={colorStyle} />;
      case 'line':
      case 'arrow':
        return <TrendingUp className="w-4 h-4" strokeWidth={1} style={colorStyle} />;
      case 'fib':
        return <Minus className="w-4 h-4" strokeWidth={1} style={colorStyle} />;
      default:
        return <PenLine className="w-4 h-4" strokeWidth={1} style={colorStyle} />;
    }
  };

  const renderChartTypeIcon = (iconType: string) => {
    switch (iconType) {
      case 'bar':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <line x1="8.5" y1="5" x2="8.5" y2="19" />
            <line x1="5.5" y1="10" x2="8.5" y2="10" />
            <line x1="8.5" y1="15" x2="11.5" y2="15" />
            <line x1="15.5" y1="5" x2="15.5" y2="19" />
            <line x1="12.5" y1="14" x2="15.5" y2="14" />
            <line x1="15.5" y1="9" x2="18.5" y2="9" />
          </svg>
        );
      case 'candle':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <line x1="8.5" y1="4" x2="8.5" y2="7.5" />
            <rect x="6.5" y="7.5" width="4" height="8" rx="0.6" fill="currentColor" stroke="none" />
            <line x1="8.5" y1="15.5" x2="8.5" y2="19" />
            <line x1="15.5" y1="5" x2="15.5" y2="8.5" />
            <rect x="13.5" y="8.5" width="4" height="8" rx="0.6" fill="currentColor" stroke="none" />
            <line x1="15.5" y1="16.5" x2="15.5" y2="20" />
          </svg>
        );
      case 'hollow':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <line x1="8.5" y1="4" x2="8.5" y2="7.5" />
            <rect x="6.5" y="7.5" width="4" height="8" rx="0.6" />
            <line x1="8.5" y1="15.5" x2="8.5" y2="19" />
            <line x1="15.5" y1="5" x2="15.5" y2="8.5" />
            <rect x="13.5" y="8.5" width="4" height="8" rx="0.6" />
            <line x1="15.5" y1="16.5" x2="15.5" y2="20" />
          </svg>
        );
      case 'candle_vol':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <line x1="12" y1="3.5" x2="12" y2="6" />
            <rect x="9.5" y="6" width="5" height="6.5" rx="0.6" />
            <line x1="12" y1="12.5" x2="12" y2="14.5" />
            <rect x="5.5" y="17.5" width="3" height="3" rx="0.4" />
            <rect x="10.5" y="16" width="3" height="4.5" rx="0.4" />
            <rect x="15.5" y="17" width="3" height="3.5" rx="0.4" />
          </svg>
        );
      case 'line':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <polyline points="4,16.5 9.5,11 13.5,14 20,7.5" />
          </svg>
        );
      case 'line_markers':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <line x1="5.1" y1="15.4" x2="8.4" y2="12.1" />
            <line x1="10.7" y1="11.9" x2="12.8" y2="13.6" />
            <line x1="15.1" y1="13.4" x2="18.9" y2="9.1" />
            <circle cx="4" cy="16.5" r="1.5" />
            <circle cx="9.5" cy="11" r="1.5" />
            <circle cx="14" cy="14.5" r="1.5" />
            <circle cx="20" cy="8" r="1.5" />
          </svg>
        );
      case 'step_line':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <polyline points="4,17.5 8,17.5 8,13.5 12,13.5 12,9.5 16,9.5 16,6.5 20,6.5" />
          </svg>
        );
      case 'area':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <path d="M4 16.5L9.5 11L13.5 14L20 7V19H4V16.5Z" fill="currentColor" fillOpacity="0.14" stroke="none" />
            <polyline points="4,16.5 9.5,11 13.5,14 20,7" />
            <line x1="4" y1="19" x2="20" y2="19" strokeOpacity="0.45" />
          </svg>
        );
      case 'area_hlc':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <path d="M4 14L9.5 8.5L14 11.5L20 5.5V9.5L14 15.5L9.5 12.5L4 18Z" fill="currentColor" fillOpacity="0.14" stroke="none" />
            <polyline points="4,14 9.5,8.5 14,11.5 20,5.5" />
            <polyline points="4,18 9.5,12.5 14,15.5 20,9.5" />
          </svg>
        );
      case 'baseline':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <line x1="4" y1="12.5" x2="20" y2="12.5" strokeDasharray="1.5 2" strokeOpacity="0.6" />
            <polyline points="4,16 8,9.5 12.5,15.5 16.5,8 20,11.5" />
          </svg>
        );
      case 'columns':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <rect x="5" y="12" width="3" height="7" rx="0.5" fill="currentColor" fillOpacity="0.16" />
            <rect x="10.5" y="6" width="3" height="13" rx="0.5" fill="currentColor" fillOpacity="0.16" />
            <rect x="16" y="9.5" width="3" height="9.5" rx="0.5" fill="currentColor" fillOpacity="0.16" />
          </svg>
        );
      case 'high_low':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <line x1="8" y1="5.5" x2="8" y2="18.5" />
            <line x1="6.5" y1="5.5" x2="9.5" y2="5.5" />
            <line x1="6.5" y1="18.5" x2="9.5" y2="18.5" />
            <line x1="16" y1="7.5" x2="16" y2="16.5" />
            <line x1="14.5" y1="7.5" x2="17.5" y2="7.5" />
            <line x1="14.5" y1="16.5" x2="17.5" y2="16.5" />
          </svg>
        );
      case 'heikin_ashi':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <line x1="8.5" y1="6.5" x2="8.5" y2="10" />
            <rect x="6.5" y="10" width="4" height="6" rx="0.6" fill="currentColor" fillOpacity="0.22" />
            <line x1="8.5" y1="16" x2="8.5" y2="19" />
            <line x1="15.5" y1="4.5" x2="15.5" y2="7.5" />
            <rect x="13.5" y="7.5" width="4" height="7" rx="0.6" fill="currentColor" fillOpacity="0.22" />
            <line x1="15.5" y1="14.5" x2="15.5" y2="17.5" />
          </svg>
        );
      case 'renko':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <rect x="4.5" y="14.5" width="5" height="5" rx="0.5" />
            <rect x="9.5" y="9.5" width="5" height="5" rx="0.5" fill="currentColor" fillOpacity="0.18" />
            <rect x="14.5" y="4.5" width="5" height="5" rx="0.5" />
          </svg>
        );
      case 'point_figure':
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <path d="M6.2 6.2L9.8 9.8M9.8 6.2L6.2 9.8" />
            <path d="M6.2 14.2L9.8 17.8M9.8 14.2L6.2 17.8" />
            <circle cx="16" cy="8" r="2.1" />
            <circle cx="16" cy="16" r="2.1" />
          </svg>
        );
      default:
        return (
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="shrink-0"
            aria-hidden="true"
          >
            <line x1="12" y1="4" x2="12" y2="7.5" />
            <rect x="9.5" y="7.5" width="5" height="9" rx="0.6" />
            <line x1="12" y1="16.5" x2="12" y2="20" />
          </svg>
        );
    }
  };

  if (!mode) return null;

  const headerMeta: Record<
    ChartToolSheetMode,
    { kicker: string; title: string; icon: React.ReactNode }
  > = {
    objects: {
      kicker: `LAPISAN CHART ${currentSymbol.code}`,
      title: 'Objek',
      icon: <Layers className="w-5 h-5" strokeWidth={1} />,
    },
    chart_type: {
      kicker: 'FORMAT VISUAL GRAFIK',
      title: 'Tipe Chart',
      icon: (
        <svg
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <line x1="8.5" y1="4" x2="8.5" y2="7.5" />
          <rect x="6.5" y="7.5" width="4" height="8" rx="0.6" />
          <line x1="8.5" y1="15.5" x2="8.5" y2="19" />
          <line x1="15.5" y1="5" x2="15.5" y2="8.5" />
          <rect x="13.5" y="8.5" width="4" height="8" rx="0.6" />
          <line x1="15.5" y1="16.5" x2="15.5" y2="20" />
        </svg>
      ),
    },
  };

  const symbolBacktestOrders = backtestOrders.filter((o) => o.symbolId === currentSymbol.id);

  // Derived selection & Z-order movement capabilities
  const selectedStroke =
    selectedNodeId && selectedNodeId.startsWith('stroke:')
      ? strokeMap.get(selectedNodeId.slice(7))
      : undefined;
  const selectedGroupNode =
    selectedNodeId && selectedNodeId.startsWith('group:')
      ? groupNodeMap.get(selectedNodeId.slice(6))
      : undefined;
  const selectedOrder =
    selectedNodeId && selectedNodeId.startsWith('order:')
      ? symbolBacktestOrders.find((o) => `order:${o.id}` === selectedNodeId)
      : undefined;
  const isLayerZOrderSelected = Boolean(
    selectedNodeId &&
      (selectedNodeId.startsWith('stroke:') ||
        selectedNodeId.startsWith('smc:') ||
        selectedNodeId.startsWith('group:'))
  );

  const { canMoveUp, canMoveDown } = useMemo(() => {
    if (!selectedNodeId || !isLayerZOrderSelected) {
      return { canMoveUp: false, canMoveDown: false };
    }
    if (selectedNodeId.startsWith('stroke:')) {
      const sid = selectedNodeId.slice(7);
      const st = strokeMap.get(sid);
      if (st?.groupId) {
        const grp = groupNodeMap.get(st.groupId);
        if (grp && grp.tokens.length > 1) {
          const idx = grp.tokens.indexOf(selectedNodeId);
          return {
            canMoveUp: idx > 0,
            canMoveDown: idx !== -1 && idx < grp.tokens.length - 1,
          };
        }
      }
    }
    const idx = treeNodes.findIndex((n) => n.nodeId === selectedNodeId);
    return {
      canMoveUp: idx > 0,
      canMoveDown: idx !== -1 && idx < treeNodes.length - 1,
    };
  }, [selectedNodeId, isLayerZOrderSelected, strokeMap, groupNodeMap, treeNodes]);

  // Multi-select checked summary
  const checkedStrokeIds = useMemo(() => {
    const ids = new Set<string>();
    for (const id of checkedItemIds) {
      if (id.startsWith('stroke:')) {
        const sid = id.slice(7);
        if (strokeMap.has(sid)) ids.add(sid);
      } else if (id.startsWith('group:')) {
        const grp = groupNodeMap.get(id.slice(6));
        grp?.strokeIds.forEach((sid) => ids.add(sid));
      }
    }
    return Array.from(ids);
  }, [checkedItemIds, strokeMap, groupNodeMap]);

  const checkedSmcIds = useMemo(() => {
    const ids: SmcLayerId[] = [];
    for (const id of checkedItemIds) {
      if (id.startsWith('smc:')) {
        const smcId = normalizeSmcLayerId(id);
        if (smcId && !ids.includes(smcId)) ids.push(smcId);
      }
    }
    return ids;
  }, [checkedItemIds]);

  const toggleCheckedItem = useCallback((itemId: string) => {
    setCheckedItemIds((prev) =>
      prev.includes(itemId) ? prev.filter((x) => x !== itemId) : [...prev, itemId]
    );
  }, []);

  const hasStickyFooter =
    mode === 'objects' &&
    ((isMultiSelectMode && (checkedStrokeIds.length > 0 || checkedSmcIds.length > 0)) ||
      (!isMultiSelectMode && selectedNodeId !== null));

  const activeChartTypeLabel =
    CHART_TYPES_LIST.find((c) => c.id === chartType)?.label || 'Candle';

  return (
    <div
      id="chart_tools_bottom_modal_wrapper"
      className="fixed inset-0 z-[100] flex flex-col justify-end select-none font-['Plus_Jakarta_Sans',sans-serif]"
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        onClick={onClose}
        className="fixed inset-0 bg-[#121110]/65 cursor-pointer"
      />

      <motion.div
        id={`chart_tools_sheet_${mode}`}
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 30, stiffness: 350, mass: 0.9 }}
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 w-full max-w-xl mx-auto max-h-[85dvh] flex flex-col fintech-sheet border-t border-x sm:border-b rounded-t-2xl sm:rounded-2xl sm:mb-4 overflow-hidden"
      >
        <div className="absolute inset-0 pointer-events-none opacity-20 dark:opacity-5 editorial-ledger-lines z-0" />

        {/* Floating Split Capsule Header */}
        <header className="pointer-events-none absolute top-0 inset-x-0 z-30 px-3 sm:px-4 pt-2.5 flex items-center justify-between gap-2 fintech-floating-header select-none">
          <div className="pointer-events-auto relative h-[50px] pl-2 pr-4 py-[5px] rounded-full fintech-capsule flex items-center gap-2 min-w-0 text-left">
            <div className="w-[34px] h-[34px] flex items-center justify-center text-[#ea580c] dark:text-[#fb923c] shrink-0">
              {headerMeta[mode].icon}
            </div>
            <div className="min-w-0 text-left">
              <span className="text-[9px] font-mono-num font-bold tracking-wider text-[#ea580c] uppercase block leading-none mb-0.5 truncate">
                {headerMeta[mode].kicker}
              </span>
              <h2 className="text-[13px] sm:text-sm font-black text-[#121110] dark:text-[#f5f2eb] tracking-tight uppercase truncate leading-tight">
                {headerMeta[mode].title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="pointer-events-auto relative w-[50px] h-[50px] rounded-full flex items-center justify-center fintech-capsule hover:bg-[#ea580c] text-[#716d66] dark:text-[#a69e91] hover:text-[#faf7ef] hover:border-[#ea580c] transition-colors cursor-pointer active:scale-95 shrink-0"
          >
            <X className="w-4 h-4" strokeWidth={1} />
          </button>
        </header>

        <div
          ref={scrollContainerRef}
          className={`relative z-10 flex-1 overscroll-contain px-3.5 sm:px-4 pt-[70px] space-y-2.5 ${
            draggingDragKey ? 'overflow-hidden touch-none' : 'overflow-y-auto'
          }`}
          style={{
            paddingBottom: hasStickyFooter
              ? '14px'
              : 'max(20px, env(safe-area-inset-bottom, 20px))',
          }}
        >
          {/* 1. OBJECT TREE (TradingView Style) */}
          {mode === 'objects' && (() => {
            const totalObjects = unifiedTokens.length + symbolBacktestOrders.length;

            const renderStrokeRow = (
              stroke: PenStroke,
              token: string,
              opts: {
                inGroup?: { groupId: string; indexInGroup: number; totalInGroup: number };
                topIndex?: number;
              }
            ) => {
              const info = getStrokeLabel(stroke);
              const isSelected = selectedNodeId === token;
              const isChecked = checkedItemIds.includes(token);
              const isDraggingThis = draggingDragKey === token;
              const activeDragScope = activeDragRef.current?.scope;
              const isSameScopeDrag = opts.inGroup
                ? typeof activeDragScope === 'object' &&
                  activeDragScope.groupId === opts.inGroup.groupId
                : activeDragScope === 'top';
              const compareIdx = opts.inGroup ? opts.inGroup.indexInGroup : (opts.topIndex ?? -1);
              const dragStartIdx = activeDragRef.current?.startIndex ?? -1;
              const isDropTarget =
                draggingDragKey !== null &&
                draggingDragKey !== token &&
                isSameScopeDrag &&
                dragTargetIndex === compareIdx;

              const scopeArg: 'top' | { groupId: string } = opts.inGroup
                ? { groupId: opts.inGroup.groupId }
                : 'top';

              return (
                <div
                  key={token}
                  ref={(el) => {
                    if (el) rowRefs.current.set(token, el);
                    else rowRefs.current.delete(token);
                  }}
                  onPointerDown={(e) => handleRowPointerDown(token, scopeArg, e)}
                  onClick={() => {
                    if (draggingDragKey) return;
                    if (isMultiSelectMode) {
                      toggleCheckedItem(token);
                      return;
                    }
                    const nextSelected = selectedNodeId === token ? null : token;
                    setSelectedNodeId(nextSelected);
                    onSelectPenStroke?.(nextSelected ? stroke.id : null);
                  }}
                  className={`relative px-2 py-2 flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                    opts.inGroup ? 'pl-5' : ''
                  } ${
                    isDraggingThis
                      ? 'fintech-popover ring-2 ring-[#ea580c] z-20'
                      : isSelected
                      ? 'bg-[#ea580c]/[0.09] dark:bg-[#ea580c]/[0.14]'
                      : 'hover:bg-[#ede7db]/50 dark:hover:bg-[#f5f2eb]/[0.03]'
                  } ${
                    isDropTarget
                      ? compareIdx < dragStartIdx
                        ? 'border-t-2 border-t-[#ea580c]'
                        : 'border-b-2 border-b-[#ea580c]'
                      : ''
                  } ${stroke.hidden ? 'opacity-55' : ''}`}
                >
                  <div className="flex items-center gap-1 min-w-0 flex-1">
                    {isMultiSelectMode ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleCheckedItem(token);
                        }}
                        aria-label={`Pilih ${info.title}`}
                        className={`w-6 h-7 rounded-md flex items-center justify-center border shrink-0 transition-colors cursor-pointer ${
                          isChecked
                            ? 'bg-[#ea580c] border-[#ea580c] text-[#faf7ef]'
                            : 'border-[#ded6c5] dark:border-[#302b26] bg-[#faf7ef] dark:bg-[#201d1a] text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onPointerDown={(e) => handleHandlePointerDown(token, scopeArg, e)}
                        aria-label={`Geser lapisan ${info.title}`}
                        title="Seret untuk pindah lapisan"
                        className="w-6 h-7 flex items-center justify-center text-[#a69e91] dark:text-[#716d66] hover:text-[#ea580c] touch-none select-none cursor-grab active:cursor-grabbing shrink-0"
                      >
                        <GripVertical className="w-3.5 h-3.5" strokeWidth={1} />
                      </button>
                    )}

                    <span
                      className={`w-6 h-6 flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'text-[#ea580c] dark:text-[#fb923c]'
                          : 'text-[#121110] dark:text-[#f5f2eb]'
                      }`}
                    >
                      {renderStrokeIcon(stroke)}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1">
                        <span
                          className={`text-xs font-bold truncate ${
                            isSelected
                              ? 'text-[#ea580c] dark:text-[#fb923c]'
                              : 'text-[#121110] dark:text-[#f5f2eb]'
                          }`}
                        >
                          {info.title}
                        </span>
                        {stroke.locked && (
                          <Lock className="w-3 h-3 text-[#ea580c] shrink-0" strokeWidth={1} />
                        )}
                      </div>
                      {(info.subtitle || stroke.hidden) && (
                        <span className="text-[10px] font-mono-num text-[#716d66] dark:text-[#a69e91] block truncate">
                          {stroke.hidden ? 'Disembunyikan' : `@ ${info.subtitle}`}
                        </span>
                      )}
                    </div>
                  </div>

                  <div
                    className="flex items-center gap-0.5 shrink-0"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                  >
                    {onTogglePenStrokeHidden && (
                      <button
                        type="button"
                        onClick={() => onTogglePenStrokeHidden(stroke.id)}
                        title={stroke.hidden ? `Tampilkan ${info.title}` : `Sembunyikan ${info.title}`}
                        aria-label={stroke.hidden ? `Tampilkan ${info.title}` : `Sembunyikan ${info.title}`}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer"
                      >
                        {stroke.hidden ? (
                          <EyeOff className="w-3.5 h-3.5 text-[#ea580c]" strokeWidth={1} />
                        ) : (
                          <Eye className="w-3.5 h-3.5" strokeWidth={1} />
                        )}
                      </button>
                    )}
                    {onTogglePenStrokeLock && (
                      <button
                        type="button"
                        onClick={() => onTogglePenStrokeLock(stroke.id)}
                        title={stroke.locked ? `Buka kunci ${info.title}` : `Kunci ${info.title}`}
                        aria-label={stroke.locked ? `Buka kunci ${info.title}` : `Kunci ${info.title}`}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer"
                      >
                        {stroke.locked ? (
                          <Lock className="w-3.5 h-3.5 text-[#ea580c]" strokeWidth={1} />
                        ) : (
                          <Unlock className="w-3.5 h-3.5" strokeWidth={1} />
                        )}
                      </button>
                    )}
                    {onOpenPenStrokeSettings && (
                      <button
                        type="button"
                        onClick={() => onOpenPenStrokeSettings(stroke.id)}
                        title={`Atur ${info.title}`}
                        aria-label={`Atur ${info.title}`}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer"
                      >
                        <Settings className="w-3.5 h-3.5" strokeWidth={1} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemovePenStroke(stroke.id)}
                      title={`Hapus ${info.title}`}
                      aria-label={`Hapus ${info.title}`}
                      className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#dc2626] hover:text-[#faf7ef] transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1} />
                    </button>
                  </div>
                </div>
              );
            };

            return (
              <div className="space-y-2.5">
                {/* TradingView Object Tree Toolbar */}
                <div className="px-2.5 py-2 rounded-xl fintech-subcard flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      disabled={totalObjects === 0}
                      onClick={() => {
                        setIsMultiSelectMode((prev) => {
                          if (prev) setCheckedItemIds([]);
                          return !prev;
                        });
                      }}
                      title="Pilih beberapa objek untuk dikelompokkan, disembunyikan, atau dihapus"
                      className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold flex items-center gap-1.5 border transition-colors ${
                        totalObjects === 0
                          ? 'opacity-40 fintech-pill-inactive cursor-default'
                          : isMultiSelectMode
                          ? 'fintech-pill-active cursor-pointer'
                          : 'fintech-pill-inactive hover:border-[#ea580c] text-[#121110] dark:text-[#f5f2eb] cursor-pointer'
                      }`}
                    >
                      <CheckSquare className="w-3.5 h-3.5" strokeWidth={1} />
                      <span>{isMultiSelectMode ? 'Selesai Pilih' : 'Pilih Banyak'}</span>
                    </button>

                    {onAssignPenStrokesGroup && (
                      <button
                        type="button"
                        disabled={
                          isMultiSelectMode
                            ? checkedStrokeIds.length === 0
                            : !selectedStroke
                        }
                        onClick={() => {
                          const targetIds = isMultiSelectMode
                            ? checkedStrokeIds
                            : selectedStroke
                            ? [selectedStroke.id]
                            : [];
                          if (targetIds.length > 0) {
                            handleCreateGroupFromStrokeIds(targetIds);
                          }
                        }}
                        title="Buat folder grup gambar dari objek terpilih"
                        className={`px-2.5 py-1 rounded-lg text-[10.5px] font-bold flex items-center gap-1.5 border transition-colors ${
                          (isMultiSelectMode ? checkedStrokeIds.length > 0 : Boolean(selectedStroke))
                            ? 'fintech-pill-inactive hover:border-[#ea580c] text-[#121110] dark:text-[#f5f2eb] cursor-pointer'
                            : 'opacity-40 fintech-pill-inactive cursor-default text-[#716d66]'
                        }`}
                      >
                        <FolderPlus className="w-3.5 h-3.5" strokeWidth={1} />
                        <span>Buat Grup</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={unifiedTokens.length === 0}
                      onClick={handleToggleAllObjectsVisibility}
                      title={
                        allActiveLayersHidden
                          ? 'Tampilkan semua gambar & indikator'
                          : 'Sembunyikan semua gambar & indikator'
                      }
                      aria-label={
                        allActiveLayersHidden
                          ? 'Tampilkan semua objek'
                          : 'Sembunyikan semua objek'
                      }
                      className={`px-2 py-1 rounded-lg flex items-center gap-1 border text-[10.5px] font-bold transition-colors ${
                        unifiedTokens.length === 0
                          ? 'opacity-40 fintech-pill-inactive cursor-default'
                          : allActiveLayersHidden
                          ? 'fintech-pill-active cursor-pointer'
                          : 'fintech-pill-inactive hover:border-[#ea580c] text-[#716d66] dark:text-[#a69e91] hover:text-[#121110] dark:hover:text-[#f5f2eb] cursor-pointer'
                      }`}
                    >
                      {allActiveLayersHidden ? (
                        <EyeOff className="w-3.5 h-3.5" strokeWidth={1} />
                      ) : (
                        <Eye className="w-3.5 h-3.5" strokeWidth={1} />
                      )}
                      <span className="hidden sm:inline">
                        {allActiveLayersHidden ? 'Tampilkan' : 'Sembunyi'}
                      </span>
                    </button>

                    {unifiedTokens.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (penStrokes.length > 0) onClearAllPen();
                          persistGroups(() => []);
                          if (activeSmcIds.length > 0) {
                            onUpdateSmcSettings({
                              enabled: true,
                              showOBs: false,
                              showBBs: false,
                              showLiquidity: false,
                              show_fvg: false,
                              show_fvg2: false,
                              showFibInput: false,
                              showFib2Input: false,
                              showTrendlines: false,
                              showSR: false,
                              showOcl: false,
                              showDailyBias: false,
                              showKramat: false,
                              showVolumeProfile: false,
                              showObOs: false,
                              showButterfly: false,
                              showCandlePatterns: false,
                              showBbma: false,
                              showMovingAverages: false,
                              showSessions: false,
                              showRallySmc: false,
                              showMarketStructure: false,
                              hiddenLayerIds: [],
                            });
                          }
                          setSelectedNodeId(null);
                          setCheckedItemIds([]);
                          setIsMultiSelectMode(false);
                          onShowFeedback?.('Semua gambar & indikator di chart dibersihkan', 'neutral');
                        }}
                        title="Hapus semua gambar & matikan indikator"
                        className="px-2.5 py-1 rounded-lg fintech-pill-inactive hover:border-[#dc2626] text-[10.5px] font-bold text-[#dc2626] cursor-pointer transition-colors"
                      >
                        Bersihkan
                      </button>
                    )}
                  </div>
                </div>

                {/* Hierarchical Chart Object Tree */}
                <div className="rounded-xl fintech-subcard overflow-hidden">
                  {/* Root Node: Active Symbol / Main Price Series */}
                  <div
                    onClick={() => {
                      if (isMultiSelectMode) return;
                      setSelectedNodeId((prev) =>
                        prev === 'series:main' ? null : 'series:main'
                      );
                    }}
                    className={`px-2.5 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      selectedNodeId === 'series:main'
                        ? 'bg-[#ea580c]/[0.09] dark:bg-[#ea580c]/[0.14]'
                        : 'bg-transparent hover:bg-[#ede7db]/40 dark:hover:bg-[#f5f2eb]/[0.02]'
                    } ${!showMainSeries ? 'opacity-65' : ''}`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setIsRootExpanded((prev) => !prev);
                        }}
                        aria-label={isRootExpanded ? 'Tutup cabang chart' : 'Buka cabang chart'}
                        className="w-6 h-7 rounded-md flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:text-[#ea580c] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] transition-colors cursor-pointer shrink-0"
                      >
                        {isRootExpanded ? (
                          <ChevronDown className="w-4 h-4" strokeWidth={1} />
                        ) : (
                          <ChevronRight className="w-4 h-4" strokeWidth={1} />
                        )}
                      </button>

                      <svg
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className={`shrink-0 ${
                          selectedNodeId === 'series:main'
                            ? 'text-[#ea580c] dark:text-[#fb923c]'
                            : 'text-[#121110] dark:text-[#f5f2eb]'
                        }`}
                        aria-hidden="true"
                      >
                        <line x1="8.5" y1="4" x2="8.5" y2="7.5" />
                        <rect x="6.5" y="7.5" width="4" height="8" rx="0.6" />
                        <line x1="8.5" y1="15.5" x2="8.5" y2="19" />
                        <line x1="15.5" y1="5" x2="15.5" y2="8.5" />
                        <rect x="13.5" y="8.5" width="4" height="8" rx="0.6" />
                        <line x1="15.5" y1="16.5" x2="15.5" y2="20" />
                      </svg>

                      <div className="min-w-0 flex-1">
                        <span className="text-xs sm:text-[13px] font-black font-mono-num text-[#121110] dark:text-[#f5f2eb] block truncate">
                          {currentSymbol.code} · MASTERFX, {tfLabel}
                        </span>
                        <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] block truncate">
                          {!showMainSeries
                            ? 'Seri harga disembunyikan'
                            : `${activeChartTypeLabel} · ${totalObjects} objek`}
                        </span>
                      </div>
                    </div>

                    <div
                      className="flex items-center gap-0.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {onToggleMainSeriesVisibility && (
                        <button
                          type="button"
                          onClick={() => {
                            onToggleMainSeriesVisibility();
                            onShowFeedback?.(
                              showMainSeries
                                ? `Seri harga ${currentSymbol.code} disembunyikan`
                                : `Seri harga ${currentSymbol.code} ditampilkan`,
                              'neutral'
                            );
                          }}
                          title={
                            showMainSeries
                              ? 'Sembunyikan lilin / seri harga utama'
                              : 'Tampilkan lilin / seri harga utama'
                          }
                          aria-label={
                            showMainSeries
                              ? 'Sembunyikan seri harga utama'
                              : 'Tampilkan seri harga utama'
                          }
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer"
                        >
                          {!showMainSeries ? (
                            <EyeOff className="w-3.5 h-3.5 text-[#ea580c]" strokeWidth={1} />
                          ) : (
                            <Eye className="w-3.5 h-3.5" strokeWidth={1} />
                          )}
                        </button>
                      )}
                      {onOpenChartSettings && (
                        <button
                          type="button"
                          onClick={onOpenChartSettings}
                          title="Pengaturan simbol & tampilan seri harga"
                          aria-label="Pengaturan simbol"
                          className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer"
                        >
                          <Settings className="w-3.5 h-3.5" strokeWidth={1} />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Expanded Tree Children */}
                  {isRootExpanded && (
                    <div className="border-t border-[#121110]/10 dark:border-[#f5f2eb]/10">
                      {totalObjects === 0 ? (
                        <div className="py-8 px-4 text-center">
                          <p className="text-xs font-bold text-[#121110] dark:text-[#f5f2eb]">
                            Belum ada objek di dalam chart
                          </p>
                          <p className="text-[11px] text-[#716d66] dark:text-[#a69e91] mt-1">
                            Alat gambar, grup, indikator SMC, atau order pada {currentSymbol.code} akan tampil berurutan di pohon objek ini.
                          </p>
                        </div>
                      ) : (
                        <div className="pl-2.5 border-l-2 border-[#121110]/10 dark:border-[#f5f2eb]/10 ml-3 my-1 divide-y divide-[#121110]/8 dark:divide-[#f5f2eb]/8">
                          {/* Z-order hint */}
                          {treeNodes.length > 1 && (
                            <div className="px-2.5 py-1.5 flex items-center justify-between text-[10px] text-[#716d66] dark:text-[#a69e91]">
                              <span>
                                {draggingDragKey
                                  ? 'Geser ke atas/bawah lalu lepas untuk memindah lapisan'
                                  : 'Seret ikon pegangan atau tahan baris untuk atur urutan lapisan'}
                              </span>
                              <span className="font-mono-num uppercase text-[9px] font-bold text-[#ea580c] shrink-0 ml-2">
                                Atas = Depan
                              </span>
                            </div>
                          )}

                          {/* Unified Z-Order Nodes (Groups, Drawings, SMC Indicators) */}
                          {treeNodes.map((node, topIdx) => {
                            if (node.kind === 'group') {
                              const grp = node.group;
                              const memberStrokes = node.strokeIds
                                .map((id) => strokeMap.get(id))
                                .filter((s): s is PenStroke => Boolean(s));
                              const allHidden =
                                memberStrokes.length > 0 &&
                                memberStrokes.every((s) => Boolean(s.hidden));
                              const allLocked =
                                memberStrokes.length > 0 &&
                                memberStrokes.every((s) => Boolean(s.locked));
                              const isSelected = selectedNodeId === node.nodeId;
                              const isChecked = checkedItemIds.includes(node.nodeId);
                              const isDraggingThis = draggingDragKey === node.nodeId;
                              const isDropTarget =
                                draggingDragKey !== null &&
                                draggingDragKey !== node.nodeId &&
                                activeDragRef.current?.scope === 'top' &&
                                dragTargetIndex === topIdx;
                              const isEditingName = editingGroupId === grp.id;

                              return (
                                <div key={node.nodeId} className="bg-transparent">
                                  <div
                                    ref={(el) => {
                                      if (el) rowRefs.current.set(node.nodeId, el);
                                      else rowRefs.current.delete(node.nodeId);
                                    }}
                                    onPointerDown={(e) =>
                                      handleRowPointerDown(node.nodeId, 'top', e)
                                    }
                                    onClick={() => {
                                      if (draggingDragKey || isEditingName) return;
                                      if (isMultiSelectMode) {
                                        toggleCheckedItem(node.nodeId);
                                        return;
                                      }
                                      setSelectedNodeId((prev) =>
                                        prev === node.nodeId ? null : node.nodeId
                                      );
                                      onSelectPenStroke?.(null);
                                    }}
                                    className={`relative px-2 py-2 flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                                      isDraggingThis
                                        ? 'fintech-popover ring-2 ring-[#ea580c] z-20'
                                        : isSelected
                                        ? 'bg-[#ea580c]/[0.09] dark:bg-[#ea580c]/[0.14]'
                                        : 'hover:bg-[#ede7db]/50 dark:hover:bg-[#f5f2eb]/[0.03]'
                                    } ${
                                      isDropTarget
                                        ? topIdx < (activeDragRef.current?.startIndex ?? -1)
                                          ? 'border-t-2 border-t-[#ea580c]'
                                          : 'border-b-2 border-b-[#ea580c]'
                                        : ''
                                    } ${allHidden ? 'opacity-55' : ''}`}
                                  >
                                    <div className="flex items-center gap-1 min-w-0 flex-1">
                                      {isMultiSelectMode ? (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            toggleCheckedItem(node.nodeId);
                                          }}
                                          className={`w-6 h-7 rounded-md flex items-center justify-center border shrink-0 transition-colors cursor-pointer ${
                                            isChecked
                                              ? 'bg-[#ea580c] border-[#ea580c] text-[#faf7ef]'
                                              : 'border-[#ded6c5] dark:border-[#302b26] bg-[#faf7ef] dark:bg-[#201d1a] text-transparent'
                                          }`}
                                        >
                                          <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                                        </button>
                                      ) : (
                                        <button
                                          type="button"
                                          onPointerDown={(e) =>
                                            handleHandlePointerDown(node.nodeId, 'top', e)
                                          }
                                          aria-label={`Geser grup ${grp.name}`}
                                          title="Seret untuk pindah lapisan grup"
                                          className="w-6 h-7 flex items-center justify-center text-[#a69e91] dark:text-[#716d66] hover:text-[#ea580c] touch-none select-none cursor-grab active:cursor-grabbing shrink-0"
                                        >
                                          <GripVertical className="w-3.5 h-3.5" strokeWidth={1} />
                                        </button>
                                      )}

                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          persistGroups((prev) =>
                                            prev.map((g) =>
                                              g.id === grp.id
                                                ? { ...g, collapsed: !g.collapsed }
                                                : g
                                            )
                                          );
                                        }}
                                        aria-label={grp.collapsed ? 'Buka grup' : 'Tutup grup'}
                                        className="w-5 h-6 flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:text-[#ea580c] cursor-pointer shrink-0"
                                      >
                                        {grp.collapsed ? (
                                          <ChevronRight className="w-3.5 h-3.5" strokeWidth={1} />
                                        ) : (
                                          <ChevronDown className="w-3.5 h-3.5" strokeWidth={1} />
                                        )}
                                      </button>

                                      <span className="w-5 h-5 flex items-center justify-center text-[#ea580c] shrink-0">
                                        {grp.collapsed ? (
                                          <Folder className="w-4 h-4" strokeWidth={1} />
                                        ) : (
                                          <FolderOpen className="w-4 h-4" strokeWidth={1} />
                                        )}
                                      </span>

                                      <div className="min-w-0 flex-1">
                                        {isEditingName ? (
                                          <input
                                            type="text"
                                            autoFocus
                                            value={editingGroupName}
                                            onChange={(e) => setEditingGroupName(e.target.value)}
                                            onClick={(e) => e.stopPropagation()}
                                            onBlur={handleCommitRenameGroup}
                                            onKeyDown={(e) => {
                                              if (e.key === 'Enter') handleCommitRenameGroup();
                                              if (e.key === 'Escape') {
                                                setEditingGroupId(null);
                                                setEditingGroupName('');
                                              }
                                            }}
                                            className="w-full px-1.5 py-0.5 text-xs font-bold rounded border border-[#ea580c] bg-[#faf7ef] dark:bg-[#201d1a] text-[#121110] dark:text-[#f5f2eb] outline-none"
                                          />
                                        ) : (
                                          <>
                                            <div className="flex items-center gap-1">
                                              <span
                                                className={`text-xs font-bold truncate ${
                                                  isSelected
                                                    ? 'text-[#ea580c] dark:text-[#fb923c]'
                                                    : 'text-[#121110] dark:text-[#f5f2eb]'
                                                }`}
                                              >
                                                {grp.name}
                                              </span>
                                              <span className="text-[10px] font-mono-num text-[#716d66] dark:text-[#a69e91] shrink-0">
                                                ({memberStrokes.length})
                                              </span>
                                              {allLocked && (
                                                <Lock
                                                  className="w-3 h-3 text-[#ea580c] shrink-0"
                                                  strokeWidth={1}
                                                />
                                              )}
                                            </div>
                                            <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] block truncate">
                                              {allHidden ? 'Grup disembunyikan' : 'Folder gambar'}
                                            </span>
                                          </>
                                        )}
                                      </div>
                                    </div>

                                    <div
                                      className="flex items-center gap-0.5 shrink-0"
                                      onPointerDown={(e) => e.stopPropagation()}
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setEditingGroupId(grp.id);
                                          setEditingGroupName(grp.name);
                                        }}
                                        title={`Ubah nama ${grp.name}`}
                                        aria-label={`Ubah nama ${grp.name}`}
                                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer"
                                      >
                                        <Pencil className="w-3.5 h-3.5" strokeWidth={1} />
                                      </button>
                                      {onSetPenStrokesHidden && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onSetPenStrokesHidden(node.strokeIds, !allHidden)
                                          }
                                          title={
                                            allHidden
                                              ? `Tampilkan semua di ${grp.name}`
                                              : `Sembunyikan semua di ${grp.name}`
                                          }
                                          className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer"
                                        >
                                          {allHidden ? (
                                            <EyeOff className="w-3.5 h-3.5 text-[#ea580c]" strokeWidth={1} />
                                          ) : (
                                            <Eye className="w-3.5 h-3.5" strokeWidth={1} />
                                          )}
                                        </button>
                                      )}
                                      {onSetPenStrokesLock && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            onSetPenStrokesLock(node.strokeIds, !allLocked)
                                          }
                                          title={
                                            allLocked
                                              ? `Buka kunci semua di ${grp.name}`
                                              : `Kunci semua di ${grp.name}`
                                          }
                                          className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer"
                                        >
                                          {allLocked ? (
                                            <Lock className="w-3.5 h-3.5 text-[#ea580c]" strokeWidth={1} />
                                          ) : (
                                            <Unlock className="w-3.5 h-3.5" strokeWidth={1} />
                                          )}
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        onClick={() => handleUngroup(grp.id)}
                                        title={`Pisahkan grup ${grp.name}`}
                                        aria-label={`Pisahkan grup ${grp.name}`}
                                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer"
                                      >
                                        <FolderMinus className="w-3.5 h-3.5" strokeWidth={1} />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (onRemoveManyPenStrokes) {
                                            onRemoveManyPenStrokes(node.strokeIds);
                                          } else {
                                            node.strokeIds.forEach((sid) => onRemovePenStroke(sid));
                                          }
                                          persistGroups((prev) => prev.filter((g) => g.id !== grp.id));
                                        }}
                                        title={`Hapus grup ${grp.name} beserta isinya`}
                                        aria-label={`Hapus grup ${grp.name}`}
                                        className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#dc2626] hover:text-[#faf7ef] transition-colors cursor-pointer"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1} />
                                      </button>
                                    </div>
                                  </div>

                                  {!grp.collapsed && (
                                    <div className="border-l border-[#121110]/12 dark:border-[#f5f2eb]/12 ml-4 divide-y divide-[#121110]/6 dark:divide-[#f5f2eb]/6">
                                      {memberStrokes.map((st, memberIdx) =>
                                        renderStrokeRow(st, toStrokeToken(st.id), {
                                          inGroup: {
                                            groupId: grp.id,
                                            indexInGroup: memberIdx,
                                            totalInGroup: memberStrokes.length,
                                          },
                                        })
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            }

                            if (node.kind === 'stroke') {
                              const stroke = strokeMap.get(node.strokeId);
                              if (!stroke) return null;
                              return renderStrokeRow(stroke, node.nodeId, { topIndex: topIdx });
                            }

                            // SMC Indicator Row
                            const smcId = node.smcId;
                            const layer = smcLayerMetaMap.get(smcId);
                            if (!layer) return null;
                            const isIndivHidden = hiddenSmcSet.has(smcId);
                            const isEffectivelyHidden = hideIndicators || isIndivHidden;
                            const isSelected = selectedNodeId === node.nodeId;
                            const isChecked = checkedItemIds.includes(node.nodeId);
                            const isDraggingThis = draggingDragKey === node.nodeId;
                            const isDropTarget =
                              draggingDragKey !== null &&
                              draggingDragKey !== node.nodeId &&
                              activeDragRef.current?.scope === 'top' &&
                              dragTargetIndex === topIdx;

                            return (
                              <div
                                key={node.nodeId}
                                ref={(el) => {
                                  if (el) rowRefs.current.set(node.nodeId, el);
                                  else rowRefs.current.delete(node.nodeId);
                                }}
                                onPointerDown={(e) => handleRowPointerDown(node.nodeId, 'top', e)}
                                onClick={() => {
                                  if (draggingDragKey) return;
                                  if (isMultiSelectMode) {
                                    toggleCheckedItem(node.nodeId);
                                    return;
                                  }
                                  setSelectedNodeId((prev) =>
                                    prev === node.nodeId ? null : node.nodeId
                                  );
                                  onSelectPenStroke?.(null);
                                }}
                                className={`relative px-2 py-2.5 flex items-center justify-between gap-1.5 transition-colors cursor-pointer ${
                                  isDraggingThis
                                    ? 'fintech-popover ring-2 ring-[#ea580c] z-20'
                                    : isSelected
                                    ? 'bg-[#ea580c]/[0.09] dark:bg-[#ea580c]/[0.14]'
                                    : 'hover:bg-[#ede7db]/50 dark:hover:bg-[#f5f2eb]/[0.03]'
                                } ${
                                  isDropTarget
                                    ? topIdx < (activeDragRef.current?.startIndex ?? -1)
                                      ? 'border-t-2 border-t-[#ea580c]'
                                      : 'border-b-2 border-b-[#ea580c]'
                                    : ''
                                } ${isEffectivelyHidden ? 'opacity-55' : ''}`}
                              >
                                <div className="flex items-center gap-1 min-w-0 flex-1">
                                  {isMultiSelectMode ? (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleCheckedItem(node.nodeId);
                                      }}
                                      aria-label={`Pilih ${layer.name}`}
                                      className={`w-6 h-7 rounded-md flex items-center justify-center border shrink-0 transition-colors cursor-pointer ${
                                        isChecked
                                          ? 'bg-[#ea580c] border-[#ea580c] text-[#faf7ef]'
                                          : 'border-[#ded6c5] dark:border-[#302b26] bg-[#faf7ef] dark:bg-[#201d1a] text-transparent'
                                      }`}
                                    >
                                      <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onPointerDown={(e) =>
                                        handleHandlePointerDown(node.nodeId, 'top', e)
                                      }
                                      aria-label={`Geser lapisan ${layer.name}`}
                                      title="Seret untuk pindah lapisan"
                                      className="w-6 h-7 flex items-center justify-center text-[#a69e91] dark:text-[#716d66] hover:text-[#ea580c] touch-none select-none cursor-grab active:cursor-grabbing shrink-0"
                                    >
                                      <GripVertical className="w-3.5 h-3.5" strokeWidth={1} />
                                    </button>
                                  )}
                                  <span className="w-6 h-6 flex items-center justify-center text-[#ea580c] shrink-0">
                                    <Activity className="w-4 h-4" strokeWidth={1} />
                                  </span>
                                  <div className="min-w-0 flex-1">
                                    <span
                                      className={`text-xs font-bold block truncate ${
                                        isSelected
                                          ? 'text-[#ea580c] dark:text-[#fb923c]'
                                          : 'text-[#121110] dark:text-[#f5f2eb]'
                                      }`}
                                    >
                                      {layer.name}
                                    </span>
                                    <span className="text-[10px] text-[#716d66] dark:text-[#a69e91] block truncate">
                                      {hideIndicators
                                        ? 'Disembunyikan (Global)'
                                        : isIndivHidden
                                        ? 'Disembunyikan'
                                        : 'Indikator aktif'}
                                    </span>
                                  </div>
                                </div>

                                <div
                                  className="flex items-center gap-0.5 shrink-0"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    onClick={() => handleToggleSmcLayerHidden(smcId)}
                                    title={
                                      isEffectivelyHidden
                                        ? `Tampilkan ${layer.name}`
                                        : `Sembunyikan ${layer.name}`
                                    }
                                    aria-label={
                                      isEffectivelyHidden
                                        ? `Tampilkan ${layer.name}`
                                        : `Sembunyikan ${layer.name}`
                                    }
                                    className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer"
                                  >
                                    {isEffectivelyHidden ? (
                                      <EyeOff className="w-3.5 h-3.5 text-[#ea580c]" strokeWidth={1} />
                                    ) : (
                                      <Eye className="w-3.5 h-3.5" strokeWidth={1} />
                                    )}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onOpenSmcModal(layer.tab)}
                                    title={`Atur ${layer.name}`}
                                    aria-label={`Atur ${layer.name}`}
                                    className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer"
                                  >
                                    <Settings className="w-3.5 h-3.5" strokeWidth={1} />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={layer.onRemove}
                                    title={`Hapus ${layer.name} dari chart`}
                                    aria-label={`Hapus ${layer.name}`}
                                    className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#dc2626] hover:text-[#faf7ef] transition-colors cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}

                          {/* Orders / Trading Objects Tree Branch */}
                          {symbolBacktestOrders.length > 0 && (
                            <div className="bg-transparent">
                              <div className="px-2 py-2 flex items-center justify-between gap-2 bg-[#ede7db]/30 dark:bg-[#f5f2eb]/[0.02]">
                                <button
                                  type="button"
                                  onClick={() => setIsOrdersExpanded((prev) => !prev)}
                                  className="flex items-center gap-1.5 min-w-0 flex-1 text-left cursor-pointer"
                                >
                                  {isOrdersExpanded ? (
                                    <ChevronDown className="w-3.5 h-3.5 text-[#716d66] shrink-0" strokeWidth={1} />
                                  ) : (
                                    <ChevronRight className="w-3.5 h-3.5 text-[#716d66] shrink-0" strokeWidth={1} />
                                  )}
                                  <span className="text-[11px] font-black uppercase tracking-wider text-[#121110] dark:text-[#f5f2eb] truncate">
                                    Order & Posisi ({symbolBacktestOrders.length})
                                  </span>
                                </button>

                                <div className="flex items-center gap-0.5 shrink-0">
                                  {onSetHidePositionsAndOrders && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const next = !hidePositionsAndOrders;
                                        onSetHidePositionsAndOrders(next);
                                        onShowFeedback?.(
                                          next
                                            ? 'Order & posisi disembunyikan di chart'
                                            : 'Order & posisi ditampilkan di chart',
                                          'neutral'
                                        );
                                      }}
                                      title={
                                        hidePositionsAndOrders
                                          ? 'Tampilkan order & posisi di chart'
                                          : 'Sembunyikan order & posisi di chart'
                                      }
                                      className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] cursor-pointer"
                                    >
                                      {hidePositionsAndOrders ? (
                                        <EyeOff className="w-3.5 h-3.5 text-[#ea580c]" strokeWidth={1} />
                                      ) : (
                                        <Eye className="w-3.5 h-3.5" strokeWidth={1} />
                                      )}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onClose();
                                      onOpenBacktest();
                                    }}
                                    title="Buka Panel Backtest / Order"
                                    className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] cursor-pointer"
                                  >
                                    <Settings className="w-3.5 h-3.5" strokeWidth={1} />
                                  </button>
                                </div>
                              </div>

                              {isOrdersExpanded && (
                                <div className="divide-y divide-[#121110]/6 dark:divide-[#f5f2eb]/6 border-l border-[#121110]/12 dark:border-[#f5f2eb]/12 ml-4">
                                  {symbolBacktestOrders.map((ord) => {
                                    const ordNodeId = `order:${ord.id}`;
                                    const isSelected = selectedNodeId === ordNodeId;

                                    return (
                                      <div
                                        key={ord.id}
                                        onClick={() => {
                                          if (hidePositionsAndOrders && onSetHidePositionsAndOrders) {
                                            onSetHidePositionsAndOrders(false);
                                          }
                                          setSelectedNodeId(ordNodeId);
                                          onSelectChartOrder?.(ord);
                                        }}
                                        className={`px-2.5 py-2 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                                          isSelected
                                            ? 'bg-[#ea580c]/[0.09] dark:bg-[#ea580c]/[0.14]'
                                            : 'hover:bg-[#ede7db]/50 dark:hover:bg-[#f5f2eb]/[0.03]'
                                        } ${hidePositionsAndOrders ? 'opacity-55' : ''}`}
                                      >
                                        <div className="flex items-center gap-2 min-w-0 flex-1">
                                          <span
                                            className={`px-1.5 py-0.5 rounded-md flex items-center justify-center text-[9.5px] font-mono-num font-black shrink-0 ${
                                              ord.side === 'BUY'
                                                ? 'fintech-badge-green'
                                                : 'fintech-badge-red'
                                            }`}
                                          >
                                            {ord.side}
                                          </span>
                                          <div className="min-w-0 flex-1">
                                            <span
                                              className={`text-xs font-bold block truncate ${
                                                isSelected
                                                  ? 'text-[#ea580c] dark:text-[#fb923c]'
                                                  : 'text-[#121110] dark:text-[#f5f2eb]'
                                              }`}
                                            >
                                              {ord.lots} lot · {ord.status === 'pending' ? 'Pending' : 'Aktif'}
                                            </span>
                                            <span className="text-[10px] font-mono-num text-[#716d66] dark:text-[#a69e91] block tabular-nums truncate">
                                              @ {ord.entryPrice.toFixed(currentSymbol.decimals)}
                                              {ord.stopLoss ? ` · SL ${ord.stopLoss.toFixed(currentSymbol.decimals)}` : ''}
                                              {ord.takeProfit ? ` · TP ${ord.takeProfit.toFixed(currentSymbol.decimals)}` : ''}
                                            </span>
                                          </div>
                                        </div>

                                        <div
                                          className="flex items-center gap-0.5 shrink-0"
                                          onClick={(e) => e.stopPropagation()}
                                        >
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (hidePositionsAndOrders && onSetHidePositionsAndOrders) {
                                                onSetHidePositionsAndOrders(false);
                                              }
                                              onSelectChartOrder?.(ord);
                                              onClose();
                                            }}
                                            title="Pilih & edit SL/TP order di chart"
                                            aria-label="Edit order di chart"
                                            className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#ede7db] dark:hover:bg-[#2a2622] hover:text-[#121110] dark:hover:text-[#f5f2eb] transition-colors cursor-pointer"
                                          >
                                            <Settings className="w-3.5 h-3.5" strokeWidth={1} />
                                          </button>
                                          {onCloseChartOrder && (
                                            <button
                                              type="button"
                                              onClick={() => onCloseChartOrder(ord)}
                                              title={
                                                ord.status === 'pending'
                                                  ? 'Batalkan pending order'
                                                  : 'Tutup posisi ini'
                                              }
                                              aria-label="Tutup order"
                                              className="w-7 h-7 rounded-lg flex items-center justify-center text-[#716d66] dark:text-[#a69e91] hover:bg-[#dc2626] hover:text-[#faf7ef] transition-colors cursor-pointer"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" strokeWidth={1} />
                                            </button>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* 2. TIPE CHART */}
          {mode === 'chart_type' && (() => {
            const activeChartTypeMeta =
              CHART_TYPES_LIST.find((item) => item.id === chartType) || CHART_TYPES_LIST[1];

            return (
              <div className="space-y-3">
                <div className="px-3 py-2 rounded-xl fintech-subcard flex items-center justify-between gap-2">
                  <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#716d66] dark:text-[#a69e91]">
                    Tipe Aktif
                  </span>
                  <span className="text-[11px] font-black font-mono-num uppercase text-[#ea580c]">
                    {activeChartTypeMeta.label}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {CHART_TYPES_LIST.map((item) => {
                    const isSelected = chartType === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onSelectChartType(item.id);
                          onShowFeedback?.(`Tipe chart: ${item.label}`, 'neutral');
                          onClose();
                        }}
                        className={`min-h-[82px] px-2 py-2.5 rounded-xl flex flex-col items-center justify-center gap-1.5 border text-center transition-colors cursor-pointer fintech-subcard ${
                          isSelected
                            ? 'text-[#ea580c] dark:text-[#fb923c]'
                            : 'hover:border-[#ea580c] text-[#121110] dark:text-[#f5f2eb]'
                        }`}
                      >
                        {renderChartTypeIcon(item.iconType)}
                        <span className="text-[11px] font-bold leading-tight break-words">
                          {item.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })()}
        </div>

        {/* Sticky TradingView-Style Contextual / Bulk Footer Bar */}
        {hasStickyFooter && (
          <div
            className="relative z-10 px-3 py-2.5 border-t border-[#ded6c5] dark:border-[#302b26] bg-[#f4efe4] dark:bg-[#171513] flex items-center justify-between gap-1.5 flex-wrap shrink-0"
            style={{ paddingBottom: 'max(12px, env(safe-area-inset-bottom, 12px))' }}
          >
            {/* Multi-select bulk actions */}
            {isMultiSelectMode ? (
              <>
                <span className="text-[11px] font-bold font-mono-num text-[#ea580c] px-1">
                  {checkedStrokeIds.length + checkedSmcIds.length} dipilih
                </span>
                <div className="flex items-center gap-1 flex-wrap">
                  {checkedStrokeIds.length > 0 && onAssignPenStrokesGroup && (
                    <button
                      type="button"
                      onClick={() => handleCreateGroupFromStrokeIds(checkedStrokeIds)}
                      className="px-2 py-1.5 rounded-lg border border-[#ded6c5] dark:border-[#302b26] bg-[#faf7ef] dark:bg-[#201d1a] hover:border-[#ea580c] text-[10.5px] font-bold text-[#121110] dark:text-[#f5f2eb] flex items-center gap-1 cursor-pointer"
                    >
                      <FolderPlus className="w-3.5 h-3.5 text-[#ea580c]" strokeWidth={1} />
                      <span>Grup</span>
                    </button>
                  )}
                  {checkedStrokeIds.length > 0 && onSetPenStrokesHidden && (
                    <button
                      type="button"
                      onClick={() => {
                        const anyVisible = checkedStrokeIds.some((id) => !strokeMap.get(id)?.hidden);
                        onSetPenStrokesHidden(checkedStrokeIds, anyVisible);
                      }}
                      className="px-2 py-1.5 rounded-lg border border-[#ded6c5] dark:border-[#302b26] bg-[#faf7ef] dark:bg-[#201d1a] hover:border-[#ea580c] text-[10.5px] font-bold text-[#121110] dark:text-[#f5f2eb] flex items-center gap-1 cursor-pointer"
                    >
                      <EyeOff className="w-3.5 h-3.5" strokeWidth={1} />
                      <span>Tampil/Sembunyi</span>
                    </button>
                  )}
                  {checkedStrokeIds.length > 0 && onSetPenStrokesLock && (
                    <button
                      type="button"
                      onClick={() => {
                        const anyUnlocked = checkedStrokeIds.some((id) => !strokeMap.get(id)?.locked);
                        onSetPenStrokesLock(checkedStrokeIds, anyUnlocked);
                      }}
                      className="px-2 py-1.5 rounded-lg border border-[#ded6c5] dark:border-[#302b26] bg-[#faf7ef] dark:bg-[#201d1a] hover:border-[#ea580c] text-[10.5px] font-bold text-[#121110] dark:text-[#f5f2eb] flex items-center gap-1 cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" strokeWidth={1} />
                      <span>Kunci</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (checkedStrokeIds.length > 0) {
                        if (onRemoveManyPenStrokes) onRemoveManyPenStrokes(checkedStrokeIds);
                        else checkedStrokeIds.forEach((sid) => onRemovePenStroke(sid));
                      }
                      checkedSmcIds.forEach((smcId) => smcLayerMetaMap.get(smcId)?.onRemove());
                      setCheckedItemIds([]);
                      setIsMultiSelectMode(false);
                    }}
                    className="px-2 py-1.5 rounded-lg border border-[#dc2626]/40 bg-[#faf7ef] dark:bg-[#201d1a] hover:bg-[#dc2626] hover:text-[#faf7ef] text-[10.5px] font-bold text-[#dc2626] flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" strokeWidth={1} />
                    <span>Hapus</span>
                  </button>
                </div>
              </>
            ) : selectedNodeId === 'series:main' ? (
              <>
                <span className="text-[11px] font-bold font-mono-num text-[#121110] dark:text-[#f5f2eb] px-1">
                  {currentSymbol.code} · {activeChartTypeLabel}
                </span>
                <div className="flex items-center gap-1.5">
                  {onToggleMainSeriesVisibility && (
                    <button
                      type="button"
                      onClick={onToggleMainSeriesVisibility}
                      className="px-2.5 py-1.5 rounded-lg border border-[#ded6c5] dark:border-[#302b26] bg-[#faf7ef] dark:bg-[#201d1a] hover:border-[#ea580c] text-[10.5px] font-bold text-[#121110] dark:text-[#f5f2eb] flex items-center gap-1 cursor-pointer"
                    >
                      {showMainSeries ? (
                        <EyeOff className="w-3.5 h-3.5" strokeWidth={1} />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-[#ea580c]" strokeWidth={1} />
                      )}
                      <span>{showMainSeries ? 'Sembunyikan' : 'Tampilkan'}</span>
                    </button>
                  )}
                  {onOpenChartSettings && (
                    <button
                      type="button"
                      onClick={onOpenChartSettings}
                      className="px-2.5 py-1.5 rounded-lg border border-[#ded6c5] dark:border-[#302b26] bg-[#faf7ef] dark:bg-[#201d1a] hover:border-[#ea580c] text-[10.5px] font-bold text-[#121110] dark:text-[#f5f2eb] flex items-center gap-1 cursor-pointer"
                    >
                      <Settings className="w-3.5 h-3.5 text-[#ea580c]" strokeWidth={1} />
                      <span>Pengaturan Simbol</span>
                    </button>
                  )}
                </div>
              </>
            ) : selectedOrder ? (
              <>
                <span className="text-[11px] font-bold font-mono-num text-[#121110] dark:text-[#f5f2eb] px-1">
                  {selectedOrder.side} {selectedOrder.lots} lot @ {selectedOrder.entryPrice.toFixed(currentSymbol.decimals)}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectChartOrder?.(selectedOrder);
                      onClose();
                    }}
                    className="px-2.5 py-1.5 rounded-lg border border-[#ded6c5] dark:border-[#302b26] bg-[#faf7ef] dark:bg-[#201d1a] hover:border-[#ea580c] text-[10.5px] font-bold text-[#121110] dark:text-[#f5f2eb] flex items-center gap-1 cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5 text-[#ea580c]" strokeWidth={1} />
                    <span>Atur SL/TP di Chart</span>
                  </button>
                  {onCloseChartOrder && (
                    <button
                      type="button"
                      onClick={() => onCloseChartOrder(selectedOrder)}
                      className="px-2.5 py-1.5 rounded-lg border border-[#dc2626]/40 bg-[#faf7ef] dark:bg-[#201d1a] hover:bg-[#dc2626] hover:text-[#faf7ef] text-[10.5px] font-bold text-[#dc2626] flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" strokeWidth={1} />
                      <span>Tutup Order</span>
                    </button>
                  )}
                </div>
              </>
            ) : isLayerZOrderSelected ? (
              <>
                <div className="flex items-center gap-1 flex-wrap">
                  <button
                    type="button"
                    disabled={!canMoveUp}
                    onClick={() => handleMoveSelectedLayer('front')}
                    className={`px-2 py-1.5 rounded-lg border text-[10.5px] font-bold flex items-center gap-1 transition-colors ${
                      canMoveUp
                        ? 'bg-[#faf7ef] dark:bg-[#201d1a] border-[#ded6c5] dark:border-[#302b26] hover:border-[#ea580c] text-[#121110] dark:text-[#f5f2eb] cursor-pointer'
                        : 'opacity-40 bg-[#faf7ef] dark:bg-[#201d1a] border-[#ded6c5] dark:border-[#302b26] text-[#716d66] cursor-default'
                    }`}
                  >
                    <ArrowUpToLine className="w-3.5 h-3.5" strokeWidth={1} />
                    <span>Depan</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canMoveUp}
                    onClick={() => handleMoveSelectedLayer('forward')}
                    className={`px-2 py-1.5 rounded-lg border text-[10.5px] font-bold flex items-center gap-1 transition-colors ${
                      canMoveUp
                        ? 'bg-[#faf7ef] dark:bg-[#201d1a] border-[#ded6c5] dark:border-[#302b26] hover:border-[#ea580c] text-[#121110] dark:text-[#f5f2eb] cursor-pointer'
                        : 'opacity-40 bg-[#faf7ef] dark:bg-[#201d1a] border-[#ded6c5] dark:border-[#302b26] text-[#716d66] cursor-default'
                    }`}
                  >
                    <ArrowUp className="w-3.5 h-3.5" strokeWidth={1} />
                    <span>Naik</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canMoveDown}
                    onClick={() => handleMoveSelectedLayer('backward')}
                    className={`px-2 py-1.5 rounded-lg border text-[10.5px] font-bold flex items-center gap-1 transition-colors ${
                      canMoveDown
                        ? 'bg-[#faf7ef] dark:bg-[#201d1a] border-[#ded6c5] dark:border-[#302b26] hover:border-[#ea580c] text-[#121110] dark:text-[#f5f2eb] cursor-pointer'
                        : 'opacity-40 bg-[#faf7ef] dark:bg-[#201d1a] border-[#ded6c5] dark:border-[#302b26] text-[#716d66] cursor-default'
                    }`}
                  >
                    <ArrowDown className="w-3.5 h-3.5" strokeWidth={1} />
                    <span>Turun</span>
                  </button>
                  <button
                    type="button"
                    disabled={!canMoveDown}
                    onClick={() => handleMoveSelectedLayer('back')}
                    className={`px-2 py-1.5 rounded-lg border text-[10.5px] font-bold flex items-center gap-1 transition-colors ${
                      canMoveDown
                        ? 'bg-[#faf7ef] dark:bg-[#201d1a] border-[#ded6c5] dark:border-[#302b26] hover:border-[#ea580c] text-[#121110] dark:text-[#f5f2eb] cursor-pointer'
                        : 'opacity-40 bg-[#faf7ef] dark:bg-[#201d1a] border-[#ded6c5] dark:border-[#302b26] text-[#716d66] cursor-default'
                    }`}
                  >
                    <ArrowDownToLine className="w-3.5 h-3.5" strokeWidth={1} />
                    <span>Belakang</span>
                  </button>
                </div>

                <div className="flex items-center gap-1 flex-wrap">
                  {selectedStroke && onDuplicatePenStroke && (
                    <button
                      type="button"
                      onClick={() => onDuplicatePenStroke(selectedStroke.id)}
                      title="Duplikat objek gambar"
                      className="px-2 py-1.5 rounded-lg border border-[#ded6c5] dark:border-[#302b26] bg-[#faf7ef] dark:bg-[#201d1a] hover:border-[#ea580c] text-[10.5px] font-bold text-[#121110] dark:text-[#f5f2eb] flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" strokeWidth={1} />
                      <span className="hidden sm:inline">Duplikat</span>
                    </button>
                  )}

                  {selectedStroke && selectedStroke.groupId && onAssignPenStrokesGroup && (
                    <button
                      type="button"
                      onClick={() => onAssignPenStrokesGroup([selectedStroke.id], null)}
                      title="Keluarkan dari grup"
                      className="px-2 py-1.5 rounded-lg border border-[#ded6c5] dark:border-[#302b26] bg-[#faf7ef] dark:bg-[#201d1a] hover:border-[#ea580c] text-[10.5px] font-bold text-[#121110] dark:text-[#f5f2eb] flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <FolderMinus className="w-3.5 h-3.5" strokeWidth={1} />
                      <span>Lepas</span>
                    </button>
                  )}

                  {selectedGroupNode && (
                    <button
                      type="button"
                      onClick={() => handleUngroup(selectedGroupNode.group.id)}
                      className="px-2 py-1.5 rounded-lg border border-[#ded6c5] dark:border-[#302b26] bg-[#faf7ef] dark:bg-[#201d1a] hover:border-[#ea580c] text-[10.5px] font-bold text-[#121110] dark:text-[#f5f2eb] flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      <FolderMinus className="w-3.5 h-3.5" strokeWidth={1} />
                      <span>Pisah Grup</span>
                    </button>
                  )}

                  {selectedStroke && onTogglePenStrokeLock && (
                    <button
                      type="button"
                      onClick={() => onTogglePenStrokeLock(selectedStroke.id)}
                      className="px-2 py-1.5 rounded-lg border border-[#ded6c5] dark:border-[#302b26] bg-[#faf7ef] dark:bg-[#201d1a] hover:border-[#ea580c] text-[10.5px] font-bold text-[#121110] dark:text-[#f5f2eb] flex items-center gap-1 cursor-pointer shrink-0"
                    >
                      {selectedStroke.locked ? (
                        <>
                          <Unlock className="w-3.5 h-3.5 text-[#ea580c]" strokeWidth={1} />
                          <span>Buka</span>
                        </>
                      ) : (
                        <>
                          <Lock className="w-3.5 h-3.5" strokeWidth={1} />
                          <span>Kunci</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </>
            ) : null}
          </div>
        )}
      </motion.div>
    </div>
  );
};
