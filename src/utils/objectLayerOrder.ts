import { appMemoryStore } from '../services/appMemoryStore';
import { SmcMtfSettings } from '../types';
import { isChartMtfIndicatorActive } from './chartTimeframeUtils';

export type SmcLayerId =
  | 'ob'
  | 'fvg'
  | 'liq'
  | 'sr'
  | 'tl'
  | 'fib'
  | 'session'
  | 'vp'
  | 'obos'
  | 'kramat'
  | 'butterfly'
  | 'ocl'
  | 'daily_bias'
  | 'candle_patterns'
  | 'bbma'
  | 'ma'
  | 'rally_smc'
  | 'market_structure';

/**
 * Default TradingView-style Z-order from TOP (foreground / frontmost) to BOTTOM (background / backmost).
 */
export const DEFAULT_SMC_LAYER_ORDER_TOP_TO_BOTTOM: SmcLayerId[] = [
  'candle_patterns',
  'rally_smc',
  'market_structure',
  'bbma',
  'ma',
  'obos',
  'butterfly',
  'kramat',
  'fib',
  'tl',
  'fvg',
  'liq',
  'ob',
  'ocl',
  'daily_bias',
  'sr',
  'vp',
  'session',
];

const SMC_LAYER_SET = new Set<string>(DEFAULT_SMC_LAYER_ORDER_TOP_TO_BOTTOM);

export function normalizeSmcLayerId(raw: string): SmcLayerId | null {
  if (!raw) return null;
  const cleaned = raw.startsWith('smc:') ? raw.slice(4) : raw;
  if (cleaned === 'kz') return 'session';
  if (SMC_LAYER_SET.has(cleaned)) return cleaned as SmcLayerId;
  return null;
}

export function toSmcToken(id: SmcLayerId): string {
  return `smc:${id}`;
}

export function toStrokeToken(strokeId: string): string {
  return `stroke:${strokeId}`;
}

export function getActiveSmcLayerIds(smcSettings?: SmcMtfSettings | null): SmcLayerId[] {
  if (!smcSettings || !smcSettings.enabled) return [];
  const active: SmcLayerId[] = [];

  if (isChartMtfIndicatorActive(smcSettings, 'ob')) active.push('ob');
  if (isChartMtfIndicatorActive(smcSettings, 'fvg')) active.push('fvg');
  if (isChartMtfIndicatorActive(smcSettings, 'liq')) active.push('liq');
  if (isChartMtfIndicatorActive(smcSettings, 'sr')) active.push('sr');
  if (isChartMtfIndicatorActive(smcSettings, 'tl')) active.push('tl');
  if (isChartMtfIndicatorActive(smcSettings, 'fib')) active.push('fib');
  if (smcSettings.showSessions) active.push('session');
  if (isChartMtfIndicatorActive(smcSettings, 'vp')) active.push('vp');
  if (isChartMtfIndicatorActive(smcSettings, 'obos')) active.push('obos');
  if (isChartMtfIndicatorActive(smcSettings, 'butterfly')) active.push('butterfly');
  if (isChartMtfIndicatorActive(smcSettings, 'kramat')) active.push('kramat');
  if (isChartMtfIndicatorActive(smcSettings, 'ocl')) active.push('ocl');
  if (isChartMtfIndicatorActive(smcSettings, 'daily_bias')) active.push('daily_bias');
  if (isChartMtfIndicatorActive(smcSettings, 'candle_patterns')) active.push('candle_patterns');
  if (isChartMtfIndicatorActive(smcSettings, 'bbma')) active.push('bbma');
  if (isChartMtfIndicatorActive(smcSettings, 'ma')) active.push('ma');
  if (smcSettings.showRallySmc) active.push('rally_smc');
  if (isChartMtfIndicatorActive(smcSettings, 'market_structure')) active.push('market_structure');

  return active;
}

/**
 * Returns unified layer tokens ordered from TOP (index 0 = foreground) to BOTTOM (last index = background).
 * `strokeIds` is expected in canvas draw order (index 0 = backmost, last = frontmost), matching `penStrokes`.
 */
export function getUnifiedLayerTokens(
  storedOrder: string[] | undefined,
  activeSmcIds: SmcLayerId[],
  strokeIds: string[]
): string[] {
  const activeSmcTokens = new Set(activeSmcIds.map(toSmcToken));
  const activeStrokeTokens = new Set(strokeIds.map(toStrokeToken));

  const result: string[] = [];
  const seen = new Set<string>();

  if (Array.isArray(storedOrder)) {
    for (const raw of storedOrder) {
      if (raw.startsWith('stroke:')) {
        if (activeStrokeTokens.has(raw) && !seen.has(raw)) {
          result.push(raw);
          seen.add(raw);
        }
      } else {
        const smcId = normalizeSmcLayerId(raw);
        if (smcId) {
          const tok = toSmcToken(smcId);
          if (activeSmcTokens.has(tok) && !seen.has(tok)) {
            result.push(tok);
            seen.add(tok);
          }
        }
      }
    }
  }

  // Newly drawn strokes not yet in storedOrder sit at the very top (frontmost)
  const newStrokeTokens: string[] = [];
  for (let i = strokeIds.length - 1; i >= 0; i--) {
    const tok = toStrokeToken(strokeIds[i]);
    if (!seen.has(tok)) {
      newStrokeTokens.push(tok);
      seen.add(tok);
    }
  }
  if (newStrokeTokens.length > 0) {
    result.unshift(...newStrokeTokens);
  }

  // Newly enabled SMC indicators not yet in storedOrder follow default SMC Z-order
  // and insert right before the first existing SMC layer (or at the bottom if none exist yet).
  const newSmcTokens: string[] = [];
  for (const id of DEFAULT_SMC_LAYER_ORDER_TOP_TO_BOTTOM) {
    const tok = toSmcToken(id);
    if (activeSmcTokens.has(tok) && !seen.has(tok)) {
      newSmcTokens.push(tok);
      seen.add(tok);
    }
  }

  if (newSmcTokens.length > 0) {
    const firstExistingSmcIdx = result.findIndex((t) => t.startsWith('smc:'));
    if (firstExistingSmcIdx === -1) {
      result.push(...newSmcTokens);
    } else {
      result.splice(firstExistingSmcIdx, 0, ...newSmcTokens);
    }
  }

  return result;
}

/**
 * Merges an updated active layer order back into the persisted `storedOrder` without losing
 * order entries for drawings belonging to other symbols or temporarily disabled indicators.
 */
export function mergeStoredLayerOrder(
  prevStoredOrder: string[] | undefined,
  nextActiveTopToBottom: string[]
): string[] {
  if (!Array.isArray(prevStoredOrder) || prevStoredOrder.length === 0) {
    return [...nextActiveTopToBottom];
  }
  const activeSet = new Set(nextActiveTopToBottom);
  const result: string[] = [];
  let activeCursor = 0;

  // Replace active slots in-place when possible, and preserve inactive foreign-symbol stroke tokens
  for (const raw of prevStoredOrder) {
    const normalized = raw.startsWith('stroke:')
      ? raw
      : (() => {
          const id = normalizeSmcLayerId(raw);
          return id ? toSmcToken(id) : raw;
        })();

    if (activeSet.has(normalized)) {
      if (activeCursor < nextActiveTopToBottom.length) {
        result.push(nextActiveTopToBottom[activeCursor++]);
      }
    } else if (!result.includes(normalized)) {
      result.push(normalized);
    }
  }

  while (activeCursor < nextActiveTopToBottom.length) {
    const tok = nextActiveTopToBottom[activeCursor++];
    if (!result.includes(tok)) {
      result.push(tok);
    }
  }

  return result;
}

export function reorderTokenList(
  tokens: string[],
  fromIndex: number,
  toIndex: number
): string[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= tokens.length ||
    toIndex >= tokens.length ||
    fromIndex === toIndex
  ) {
    return tokens;
  }
  const next = [...tokens];
  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function moveTokenByDirection(
  tokens: string[],
  token: string,
  direction: 'front' | 'back' | 'forward' | 'backward'
): string[] {
  const idx = tokens.indexOf(token);
  if (idx === -1) return tokens;

  if (direction === 'front') {
    return reorderTokenList(tokens, idx, 0);
  }
  if (direction === 'back') {
    return reorderTokenList(tokens, idx, tokens.length - 1);
  }
  if (direction === 'forward') {
    return idx > 0 ? reorderTokenList(tokens, idx, idx - 1) : tokens;
  }
  return idx < tokens.length - 1 ? reorderTokenList(tokens, idx, idx + 1) : tokens;
}

/**
 * Splits a top-to-bottom unified order into back-to-front draw stacks for `smcCanvas` and `penCanvas`.
 * Any strokes positioned behind the frontmost visible SMC layer are drawn interleaved inside `smcCanvas`.
 */
export function splitRenderStacks(
  unifiedTopToBottom: string[],
  visibleSmcIds: SmcLayerId[]
): {
  smcCanvasTokens: string[];
  penCanvasStrokeIds: string[];
} {
  const visibleSmcTokenSet = new Set(visibleSmcIds.map(toSmcToken));
  const backToFront = [...unifiedTopToBottom].reverse();

  let lastVisibleSmcIdx = -1;
  for (let i = backToFront.length - 1; i >= 0; i--) {
    if (visibleSmcTokenSet.has(backToFront[i])) {
      lastVisibleSmcIdx = i;
      break;
    }
  }

  if (lastVisibleSmcIdx === -1) {
    return {
      smcCanvasTokens: [],
      penCanvasStrokeIds: backToFront
        .filter((t) => t.startsWith('stroke:'))
        .map((t) => t.slice(7)),
    };
  }

  const smcCanvasTokens = backToFront.slice(0, lastVisibleSmcIdx + 1);
  const penCanvasStrokeIds = backToFront
    .slice(lastVisibleSmcIdx + 1)
    .filter((t) => t.startsWith('stroke:'))
    .map((t) => t.slice(7));

  return { smcCanvasTokens, penCanvasStrokeIds };
}

export interface DrawingLayerGroup {
  id: string;
  name: string;
  collapsed?: boolean;
}

export type ObjectTreeNode =
  | {
      kind: 'group';
      nodeId: string; // `group:<groupId>`
      group: DrawingLayerGroup;
      strokeIds: string[];
      tokens: string[];
    }
  | {
      kind: 'stroke';
      nodeId: string; // `stroke:<strokeId>`
      strokeId: string;
      tokens: [string];
    }
  | {
      kind: 'smc';
      nodeId: string; // `smc:<smcId>`
      smcId: SmcLayerId;
      tokens: [string];
    };

export function toGroupNodeId(groupId: string): string {
  return `group:${groupId}`;
}

export function loadDrawingGroups(symbolId: string): DrawingLayerGroup[] {
  if (typeof window === 'undefined' || !symbolId) return [];
  try {
    const raw = appMemoryStore.getItem(`masterfx_pen_groups_${symbolId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((g) => g && typeof g.id === 'string' && typeof g.name === 'string')
      .map((g) => ({
        id: String(g.id),
        name: String(g.name),
        collapsed: Boolean(g.collapsed),
      }));
  } catch {
    return [];
  }
}

export function saveDrawingGroups(symbolId: string, groups: DrawingLayerGroup[]): void {
  if (typeof window === 'undefined' || !symbolId) return;
  try {
    if (groups.length === 0) {
      appMemoryStore.removeItem(`masterfx_pen_groups_${symbolId}`);
    } else {
      appMemoryStore.setItem(`masterfx_pen_groups_${symbolId}`, JSON.stringify(groups));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function buildObjectTreeNodes(
  unifiedTopToBottom: string[],
  strokeGroupMap: ReadonlyMap<string, string | null | undefined>,
  groups: DrawingLayerGroup[]
): ObjectTreeNode[] {
  const groupById = new Map<string, DrawingLayerGroup>(groups.map((g) => [g.id, g]));
  const strokesByGroup = new Map<string, string[]>();

  for (const tok of unifiedTopToBottom) {
    if (!tok.startsWith('stroke:')) continue;
    const strokeId = tok.slice(7);
    const gid = strokeGroupMap.get(strokeId);
    if (!gid) continue;
    const list = strokesByGroup.get(gid) || [];
    list.push(strokeId);
    strokesByGroup.set(gid, list);
  }

  const emittedGroups = new Set<string>();
  const nodes: ObjectTreeNode[] = [];

  for (const tok of unifiedTopToBottom) {
    if (tok.startsWith('stroke:')) {
      const strokeId = tok.slice(7);
      const gid = strokeGroupMap.get(strokeId);
      if (gid && strokesByGroup.has(gid)) {
        if (!emittedGroups.has(gid)) {
          emittedGroups.add(gid);
          const memberIds = strokesByGroup.get(gid) || [];
          const grp = groupById.get(gid) || { id: gid, name: 'Grup Gambar', collapsed: false };
          nodes.push({
            kind: 'group',
            nodeId: toGroupNodeId(gid),
            group: grp,
            strokeIds: memberIds,
            tokens: memberIds.map(toStrokeToken),
          });
        }
        continue;
      }
      nodes.push({
        kind: 'stroke',
        nodeId: tok,
        strokeId,
        tokens: [tok],
      });
    } else {
      const smcId = normalizeSmcLayerId(tok);
      if (!smcId) continue;
      nodes.push({
        kind: 'smc',
        nodeId: toSmcToken(smcId),
        smcId,
        tokens: [toSmcToken(smcId)],
      });
    }
  }

  return nodes;
}

export function flattenObjectTreeNodes(nodes: ObjectTreeNode[]): string[] {
  const result: string[] = [];
  for (const node of nodes) {
    for (const tok of node.tokens) {
      if (!result.includes(tok)) result.push(tok);
    }
  }
  return result;
}

export function moveTreeNodeByDirection(
  nodes: ObjectTreeNode[],
  nodeId: string,
  direction: 'front' | 'back' | 'forward' | 'backward'
): string[] {
  const idx = nodes.findIndex((n) => n.nodeId === nodeId);
  if (idx === -1) return flattenObjectTreeNodes(nodes);
  let targetIdx = idx;
  if (direction === 'front') targetIdx = 0;
  else if (direction === 'back') targetIdx = nodes.length - 1;
  else if (direction === 'forward') targetIdx = Math.max(0, idx - 1);
  else if (direction === 'backward') targetIdx = Math.min(nodes.length - 1, idx + 1);
  if (targetIdx === idx) return flattenObjectTreeNodes(nodes);
  const nextNodes = [...nodes];
  const [moved] = nextNodes.splice(idx, 1);
  nextNodes.splice(targetIdx, 0, moved);
  return flattenObjectTreeNodes(nextNodes);
}

export function reorderTreeNodes(
  nodes: ObjectTreeNode[],
  fromIndex: number,
  toIndex: number
): string[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= nodes.length ||
    toIndex >= nodes.length ||
    fromIndex === toIndex
  ) {
    return flattenObjectTreeNodes(nodes);
  }
  const nextNodes = [...nodes];
  const [moved] = nextNodes.splice(fromIndex, 1);
  nextNodes.splice(toIndex, 0, moved);
  return flattenObjectTreeNodes(nextNodes);
}

export function consolidateGroupedTokens(
  unifiedTopToBottom: string[],
  strokeIdsInGroup: string[]
): string[] {
  const targetTokens = strokeIdsInGroup.map(toStrokeToken);
  const targetSet = new Set(targetTokens);
  const firstIdx = unifiedTopToBottom.findIndex((t) => targetSet.has(t));
  if (firstIdx === -1) return unifiedTopToBottom;
  const orderedMembers = unifiedTopToBottom.filter((t) => targetSet.has(t));
  const remaining = unifiedTopToBottom.filter((t) => !targetSet.has(t));
  let insertAt = 0;
  for (let i = 0; i < firstIdx; i++) {
    if (!targetSet.has(unifiedTopToBottom[i])) {
      insertAt++;
    }
  }
  const next = [...remaining];
  next.splice(insertAt, 0, ...orderedMembers);
  return next;
}

