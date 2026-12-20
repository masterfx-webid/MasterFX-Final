import type { SmcMtfSettings } from '../types';
import type { PenStroke } from '../components/MasterFxChart';

export const MAX_CHART_HISTORY_STEPS = 80;
const MERGE_WINDOW_MS = 650;

export interface ChartUndoRedoState {
  enableUndo: boolean;
  enableRedo: boolean;
  undoText: string;
  originalUndoText: string;
  redoText: string;
  originalRedoText: string;
}

export interface ChartHistoryEntry {
  id: string;
  label: string;
  originalLabel: string;
  kind: 'strokes' | 'indicators' | 'both';
  beforeStrokes?: PenStroke[];
  afterStrokes?: PenStroke[];
  beforeSmc?: SmcMtfSettings;
  afterSmc?: SmcMtfSettings;
  mergeKey?: string;
  timestamp: number;
}

export interface ChartHistoryStack {
  past: ChartHistoryEntry[];
  future: ChartHistoryEntry[];
}

export const EMPTY_CHART_HISTORY_STACK: ChartHistoryStack = {
  past: [],
  future: [],
};

export function createEmptyHistoryStack(): ChartHistoryStack {
  return { past: [], future: [] };
}

function cloneValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = cloneValue(v);
  }
  return out as T;
}

/**
 * Fast structured clone for PenStroke that copies all nested mutable config objects
 * and point arrays while keeping immutable large strings (such as imageDataUrl)
 * shared by reference for low memory overhead.
 */
export function cloneStroke(stroke: PenStroke): PenStroke {
  return cloneValue(stroke);
}

export function cloneStrokes(strokes: PenStroke[]): PenStroke[] {
  return strokes.map(cloneStroke);
}

export function cloneSmcSettings(settings: SmcMtfSettings): SmcMtfSettings {
  return {
    ...settings,
    ...(Array.isArray(settings.layerOrder) ? { layerOrder: [...settings.layerOrder] } : {}),
    ...(Array.isArray(settings.hiddenLayerIds)
      ? { hiddenLayerIds: [...settings.hiddenLayerIds] }
      : {}),
  };
}

function normalizeStrokeForCompare(stroke: PenStroke): unknown {
  return {
    ...stroke,
    points: Array.isArray(stroke.points)
      ? stroke.points.map((p) => ({
          x: Math.round(p.x * 100) / 100,
          y: Math.round(p.y * 100) / 100,
          time: p.time ?? null,
          price: typeof p.price === 'number' ? p.price : null,
        }))
      : [],
  };
}

export function areStrokesEqual(a: PenStroke[], b: PenStroke[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i]) continue;
    try {
      if (
        JSON.stringify(normalizeStrokeForCompare(a[i])) !==
        JSON.stringify(normalizeStrokeForCompare(b[i]))
      ) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

export function areSmcSettingsEqual(a: SmcMtfSettings, b: SmcMtfSettings): boolean {
  if (a === b) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

export function pushChartHistoryEntry(
  stack: ChartHistoryStack,
  entry: Omit<ChartHistoryEntry, 'id' | 'timestamp'> & { timestamp?: number }
): ChartHistoryStack {
  const now = entry.timestamp ?? Date.now();
  const fullEntry: ChartHistoryEntry = {
    ...entry,
    id: `hist_${now}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: now,
  };

  const prevPast = stack.past;
  const last = prevPast.length > 0 ? prevPast[prevPast.length - 1] : null;

  // Coalesce rapid consecutive edits with the same mergeKey (e.g., inline text typing)
  if (
    last &&
    fullEntry.mergeKey &&
    last.mergeKey === fullEntry.mergeKey &&
    now - last.timestamp <= MERGE_WINDOW_MS &&
    last.kind === fullEntry.kind
  ) {
    const merged: ChartHistoryEntry = {
      ...last,
      label: fullEntry.label,
      originalLabel: fullEntry.originalLabel,
      afterStrokes: fullEntry.afterStrokes ?? last.afterStrokes,
      afterSmc: fullEntry.afterSmc ?? last.afterSmc,
      timestamp: now,
    };
    return {
      past: [...prevPast.slice(0, -1), merged],
      future: [],
    };
  }

  const nextPast = [...prevPast, fullEntry];
  if (nextPast.length > MAX_CHART_HISTORY_STEPS) {
    nextPast.splice(0, nextPast.length - MAX_CHART_HISTORY_STEPS);
  }
  // Per TradingView behavior: any new mutating action clears the redo stack
  return {
    past: nextPast,
    future: [],
  };
}

export function buildUndoRedoState(stack: ChartHistoryStack): ChartUndoRedoState {
  const lastPast = stack.past.length > 0 ? stack.past[stack.past.length - 1] : null;
  const lastFuture = stack.future.length > 0 ? stack.future[stack.future.length - 1] : null;
  return {
    enableUndo: lastPast !== null,
    enableRedo: lastFuture !== null,
    undoText: lastPast ? lastPast.label : '',
    originalUndoText: lastPast ? lastPast.originalLabel : '',
    redoText: lastFuture ? lastFuture.label : '',
    originalRedoText: lastFuture ? lastFuture.originalLabel : '',
  };
}

const INDICATOR_TOGGLE_LABELS: Array<{
  key: keyof SmcMtfSettings;
  idName: string;
  enName: string;
}> = [
  { key: 'showOBs', idName: 'Order Block', enName: 'Order Blocks' },
  { key: 'showBBs', idName: 'Breaker Block', enName: 'Breaker Blocks' },
  { key: 'showLiquidity', idName: 'Liquidity', enName: 'Liquidity' },
  { key: 'show_fvg', idName: 'FVG', enName: 'FVG' },
  { key: 'show_fvg2', idName: 'FVG TF2', enName: 'FVG TF2' },
  { key: 'showFibInput', idName: 'Fibonacci', enName: 'Fibonacci' },
  { key: 'showFib2Input', idName: 'Fibonacci TF2', enName: 'Fibonacci TF2' },
  { key: 'showTrendlines', idName: 'Trendline SMC', enName: 'SMC Trendlines' },
  { key: 'showSR', idName: 'Support & Resistance', enName: 'Support & Resistance' },
  { key: 'showOcl', idName: 'OCL', enName: 'OCL' },
  { key: 'showDailyBias', idName: 'Daily Bias', enName: 'Daily Bias' },
  { key: 'showKramat', idName: 'Kramat Flow', enName: 'Kramat Flow' },
  { key: 'showVolumeProfile', idName: 'Volume Profile', enName: 'Volume Profile' },
  { key: 'showObOs', idName: 'OB/OS', enName: 'OB/OS' },
  { key: 'showButterfly', idName: 'Butterfly', enName: 'Butterfly' },
  { key: 'showCandlePatterns', idName: 'Candle Patterns', enName: 'Candle Patterns' },
  { key: 'showBbma', idName: 'BBMA', enName: 'BBMA' },
  { key: 'showMovingAverages', idName: 'Moving Averages', enName: 'Moving Averages' },
  { key: 'showSessions', idName: 'Sesi Market', enName: 'Market Sessions' },
  { key: 'showRallySmc', idName: 'Rally SMC', enName: 'Rally SMC' },
  { key: 'showMarketStructure', idName: 'Market Structure', enName: 'Market Structure' },
];

export function describeSmcSettingsChange(
  prev: SmcMtfSettings,
  next: SmcMtfSettings
): { label: string; originalLabel: string; mergeKey?: string } {
  const changedKeys = Array.from(
    new Set([...Object.keys(prev), ...Object.keys(next)])
  ).filter((k) => {
    const pv = (prev as unknown as Record<string, unknown>)[k];
    const nv = (next as unknown as Record<string, unknown>)[k];
    if (pv === nv) return false;
    try {
      return JSON.stringify(pv) !== JSON.stringify(nv);
    } catch {
      return true;
    }
  });

  if (changedKeys.length === 1 && changedKeys[0] === 'enabled') {
    return next.enabled
      ? { label: 'Aktifkan Indikator', originalLabel: 'Show Indicators' }
      : { label: 'Nonaktifkan Indikator', originalLabel: 'Hide Indicators' };
  }

  if (changedKeys.length === 1 && changedKeys[0] === 'layerOrder') {
    return { label: 'Ubah Urutan Layer', originalLabel: 'Reorder Layers' };
  }

  if (changedKeys.length === 1 && changedKeys[0] === 'hiddenLayerIds') {
    const prevLen = prev.hiddenLayerIds?.length ?? 0;
    const nextLen = next.hiddenLayerIds?.length ?? 0;
    if (nextLen > prevLen) {
      return { label: 'Sembunyikan Layer', originalLabel: 'Hide Layer' };
    }
    if (nextLen < prevLen) {
      return { label: 'Tampilkan Layer', originalLabel: 'Show Layer' };
    }
    return { label: 'Ubah Visibilitas Layer', originalLabel: 'Toggle Layer Visibility' };
  }

  const changedToggles = INDICATOR_TOGGLE_LABELS.filter((item) =>
    changedKeys.includes(item.key)
  );
  if (changedToggles.length === 1 && changedKeys.length <= 2) {
    const item = changedToggles[0];
    const turnedOn = Boolean(next[item.key]);
    return turnedOn
      ? { label: `Tampilkan ${item.idName}`, originalLabel: `Add ${item.enName}` }
      : { label: `Sembunyikan ${item.idName}`, originalLabel: `Remove ${item.enName}` };
  }

  return {
    label: 'Ubah Pengaturan Indikator',
    originalLabel: 'Change Indicator Settings',
    mergeKey: changedKeys.length <= 2 ? `smc:${changedKeys.sort().join(',')}` : undefined,
  };
}
