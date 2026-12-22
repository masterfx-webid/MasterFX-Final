import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChatMessage } from '../services/prexzyAiService';

const MINDMAP_STORAGE_KEY = 'masterfx_ai_mindmap_stats_v1';
const ROTATE_INTERVAL_MS = 12000;
const MAX_STORED_TOPICS = 24;
const VISIBLE_NODE_COUNT = 6;

type NodeSizeTier = 'lg' | 'md' | 'sm';

interface StoredMindMapEntry {
  key: string;
  label: string;
  query: string;
  count: number;
  lastUsed: number;
  isTemplate?: boolean;
}

interface MindMapNodeItem {
  id: string;
  key: string;
  label: string;
  query: string;
  count: number;
  score: number;
  isTopFrequent: boolean;
  sizeTier: NodeSizeTier;
}

interface TopicPreset {
  key: string;
  keywords: RegExp;
  label: (sym: string) => string;
  query: (sym: string) => string;
  baseWeight: number;
}

const TOPIC_PRESETS: TopicPreset[] = [
  {
    key: 'trend',
    keywords: /\b(tren|trend|arah|bullish|bearish|naik|turun)\b/i,
    label: (sym) => `Tren ${sym}`,
    query: (sym) => `Tren ${sym}`,
    baseWeight: 10,
  },
  {
    key: 'scalping',
    keywords: /\b(scalp|scalping|sinyal|signal|cepat|m1|m5)\b/i,
    label: () => 'Sinyal Scalping',
    query: (sym) => `Sinyal scalping ${sym}`,
    baseWeight: 9,
  },
  {
    key: 'smc',
    keywords: /\b(smc|order\s*block|\bob\b|smart\s*money|mitigasi|breaker)\b/i,
    label: () => 'SMC & OB',
    query: (sym) => `SMC & Order Block ${sym}`,
    baseWeight: 8,
  },
  {
    key: 'sr',
    keywords: /\b(support|resistance|resisten|suppor|pivot|snr|area\s*kunci)\b/i,
    label: () => 'S/R Area',
    query: (sym) => `Support & Resistance ${sym}`,
    baseWeight: 7,
  },
  {
    key: 'fvg',
    keywords: /\b(fvg|fair\s*value|imbalance|liquidity|likuiditas|sweep|inducement)\b/i,
    label: () => 'FVG & Liq',
    query: (sym) => `FVG & Likuiditas ${sym}`,
    baseWeight: 6.2,
  },
  {
    key: 'entry',
    keywords: /\b(entry|buy|sell|tp|sl|stop\s*loss|take\s*profit|setup|eksekusi|open\s*posisi)\b/i,
    label: () => 'Entry TP/SL',
    query: (sym) => `Setup entry, SL dan TP ${sym}`,
    baseWeight: 5.5,
  },
  {
    key: 'structure',
    keywords: /\b(bos|choch|mss|struktur|structure|break\s*of)\b/i,
    label: () => 'BOS & CHoCH',
    query: (sym) => `Struktur market BOS & CHoCH ${sym}`,
    baseWeight: 5,
  },
  {
    key: 'bias',
    keywords: /\b(daily\s*bias|bias|harian|sesi|london|new\s*york|asia|killzone)\b/i,
    label: () => 'Daily Bias',
    query: (sym) => `Daily bias & sesi market ${sym}`,
    baseWeight: 4.5,
  },
  {
    key: 'news',
    keywords: /\b(news|berita|kalender|nfp|cpi|fomc|powell|ekonomi|fundamental)\b/i,
    label: () => 'News',
    query: (sym) => `Dampak news ekonomi untuk ${sym}`,
    baseWeight: 4,
  },
  {
    key: 'mtf',
    keywords: /\b(mtf|multi\s*time|htf|ltf|h4|h1|d1|weekly|timeframe)\b/i,
    label: () => 'MTF',
    query: (sym) => `Analisa multi timeframe ${sym}`,
    baseWeight: 3.5,
  },
  {
    key: 'risk',
    keywords: /\b(risk|risiko|lot|money\s*management|rr|risk\s*reward|modal|drawdown)\b/i,
    label: () => 'Risk & Lot',
    query: (sym) => `Rekomendasi lot & risiko ${sym}`,
    baseWeight: 3,
  },
  {
    key: 'journal',
    keywords: /\b(jurnal|journal|winrate|evaluasi|riwayat\s*trade|performa|loss)\b/i,
    label: () => 'Jurnal',
    query: () => 'Evaluasi performa jurnal trading saya',
    baseWeight: 2.5,
  },
];

function loadMindMapStats(): Record<string, StoredMindMapEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MINDMAP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, StoredMindMapEntry>;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

function saveMindMapStats(stats: Record<string, StoredMindMapEntry>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.values(stats);
    if (entries.length > MAX_STORED_TOPICS) {
      entries.sort((a, b) => b.count * 2 + b.lastUsed / 1e12 - (a.count * 2 + a.lastUsed / 1e12));
      const trimmed: Record<string, StoredMindMapEntry> = {};
      for (const e of entries.slice(0, MAX_STORED_TOPICS)) {
        trimmed[e.key] = e;
      }
      window.localStorage.setItem(MINDMAP_STORAGE_KEY, JSON.stringify(trimmed));
      return;
    }
    window.localStorage.setItem(MINDMAP_STORAGE_KEY, JSON.stringify(stats));
  } catch {
    // ignore storage errors
  }
}

function formatCustomLabel(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').replace(/["'`?.,!]+$/g, '').trim();
  if (cleaned.length <= 18) return cleaned;
  const words = cleaned.split(' ');
  let out = '';
  for (const w of words) {
    const next = out ? `${out} ${w}` : w;
    if (next.length > 18) break;
    out = next;
  }
  return out || `${cleaned.slice(0, 16)}…`;
}

function extractTopicFromQuery(rawQuery: string, symbolCode: string): {
  key: string;
  label: string;
  query: string;
  isTemplate: boolean;
} | null {
  const cleaned = String(rawQuery || '').replace(/\s+/g, ' ').trim();
  if (cleaned.length < 3) return null;

  for (const preset of TOPIC_PRESETS) {
    if (preset.keywords.test(cleaned)) {
      return {
        key: preset.key,
        label: preset.label(symbolCode),
        query: preset.query(symbolCode),
        isTemplate: true,
      };
    }
  }

  const normalizedKey = `custom:${cleaned.toLowerCase().slice(0, 42)}`;
  return {
    key: normalizedKey,
    label: formatCustomLabel(cleaned),
    query: cleaned.length <= 90 ? cleaned : cleaned.slice(0, 90),
    isTemplate: false,
  };
}

export function recordAiMindMapCommand(rawQuery: string, symbolCode: string): void {
  const topic = extractTopicFromQuery(rawQuery, symbolCode);
  if (!topic) return;
  const stats = loadMindMapStats();
  const prev = stats[topic.key];
  stats[topic.key] = {
    key: topic.key,
    label: topic.label,
    query: topic.query,
    count: (prev?.count || 0) + 1,
    lastUsed: Date.now(),
    isTemplate: topic.isTemplate,
  };
  saveMindMapStats(stats);
}

interface TreeSegment {
  id: string;
  d: string;
  strokeWidth: number;
  level: 'trunk' | 'branch' | 'twig' | 'tendril';
  strong: boolean;
  delay: number;
  animatedFlow?: boolean;
}

interface TreeJoint {
  id: string;
  x: number;
  y: number;
  r: number;
  kind: 'head' | 'fork' | 'tip' | 'bud';
  strong: boolean;
  delay: number;
}

interface TreeGeometry {
  segments: TreeSegment[];
  joints: TreeJoint[];
}

export interface AiMindMapProps {
  symbolDisplay: string;
  messages: ChatMessage[];
  disabled?: boolean;
  isOpen?: boolean;
  updateNonce?: number;
  onSelectCommand: (query: string) => void;
  children: React.ReactNode;
}

/**
 * Slot mapping around the anime assistant's head:
 *   Left side:  [0] mid-primary (lg), [1] upper-crown (md), [2] lower-subtwig (sm)
 *   Right side: [3] upper-primary (lg), [4] mid-branch (md), [5] lower-subtwig (sm)
 * Slight left/right asymmetry gives the silhouette an organic tree-branch feel.
 */
const SLOT_DEFAULT_TIERS: NodeSizeTier[] = ['lg', 'md', 'sm', 'lg', 'md', 'sm'];

function getSizeClasses(tier: NodeSizeTier, isTopFrequent: boolean): string {
  if (tier === 'lg') {
    return isTopFrequent
      ? 'px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[10px] sm:text-[11.5px] rounded-2xl font-bold'
      : 'px-2.5 sm:px-3 py-1.5 sm:py-1.5 text-[9.5px] sm:text-[11px] rounded-2xl font-bold';
  }
  if (tier === 'md') {
    return 'px-2 sm:px-2.5 py-1 sm:py-1.5 text-[8.5px] sm:text-[10px] rounded-xl font-bold';
  }
  return 'px-1.5 sm:px-2 py-[3px] sm:py-1 text-[7.5px] sm:text-[9px] rounded-lg font-semibold';
}

function buildCurve(x1: number, y1: number, c1x: number, c1y: number, c2x: number, c2y: number, x2: number, y2: number): string {
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
}

/**
 * Organic Tree-Branch Mind Map radiating from the anime assistant's head/headset.
 * Main trunks fork into secondary branches and smaller tertiary twigs with dynamic
 * node sizing driven by command usage frequency and ranking.
 */
export const AiMindMap: React.FC<AiMindMapProps> = ({
  symbolDisplay,
  messages,
  disabled = false,
  isOpen = true,
  updateNonce = 0,
  onSelectCommand,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const avatarStageRef = useRef<HTMLDivElement | null>(null);
  const nodeRefs = useRef<Array<HTMLButtonElement | null>>([null, null, null, null, null, null]);
  const [svgSize, setSvgSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [tree, setTree] = useState<TreeGeometry>({ segments: [], joints: [] });
  const [rotationStep, setRotationStep] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [statsTick, setStatsTick] = useState<number>(0);

  useEffect(() => {
    setStatsTick((t) => t + 1);
    setRotationStep(0);
  }, [updateNonce, symbolDisplay]);

  const rankedPool = useMemo<MindMapNodeItem[]>(() => {
    const stored = loadMindMapStats();
    const sessionCounts = new Map<
      string,
      { label: string; query: string; count: number; lastUsed: number; isTemplate: boolean }
    >();

    for (const msg of messages) {
      if (msg.role !== 'user' || !msg.content) continue;
      const topic = extractTopicFromQuery(msg.content, symbolDisplay);
      if (!topic) continue;
      const ts = msg.timestamp ? new Date(msg.timestamp).getTime() : Date.now();
      const prev = sessionCounts.get(topic.key);
      sessionCounts.set(topic.key, {
        label: topic.label,
        query: topic.query,
        count: (prev?.count || 0) + 1,
        lastUsed: Math.max(prev?.lastUsed || 0, Number.isFinite(ts) ? ts : 0),
        isTemplate: topic.isTemplate,
      });
    }

    const now = Date.now();
    const presetMap = new Map(TOPIC_PRESETS.map((p) => [p.key, p]));
    const combined = new Map<
      string,
      { key: string; label: string; query: string; count: number; score: number }
    >();

    for (const p of TOPIC_PRESETS) {
      combined.set(p.key, {
        key: p.key,
        label: p.label(symbolDisplay),
        query: p.query(symbolDisplay),
        count: 0,
        score: p.baseWeight,
      });
    }

    for (const entry of Object.values(stored)) {
      const preset = presetMap.get(entry.key);
      const label = preset ? preset.label(symbolDisplay) : entry.label;
      const query = preset ? preset.query(symbolDisplay) : entry.query;
      const ageHours = Math.max(0, (now - (entry.lastUsed || 0)) / 3600000);
      const recencyBoost = Math.max(0, 6 - Math.min(6, ageHours / 4));
      const base = preset ? preset.baseWeight : 5;
      const existing = combined.get(entry.key);
      const count = Math.max(existing?.count || 0, entry.count || 0);
      combined.set(entry.key, {
        key: entry.key,
        label,
        query,
        count,
        score: base + count * 4.2 + recencyBoost,
      });
    }

    for (const [key, item] of sessionCounts.entries()) {
      const existing = combined.get(key);
      const effectiveCount = Math.max(existing?.count || 0, item.count);
      const preset = presetMap.get(key);
      const base = preset ? preset.baseWeight : 5.5;
      combined.set(key, {
        key,
        label: item.label,
        query: item.query,
        count: effectiveCount,
        score: (existing?.score || base) + item.count * 2.5 + 3,
      });
    }

    const sorted = Array.from(combined.values()).sort((a, b) => b.score - a.score);
    const maxCount = sorted.reduce((m, item) => Math.max(m, item.count), 0);

    return sorted.map((item, idx) => {
      const tier: NodeSizeTier =
        idx < 2 || (maxCount > 0 && item.count === maxCount)
          ? 'lg'
          : idx < 4
          ? 'md'
          : 'sm';
      return {
        id: `${item.key}-${idx}`,
        key: item.key,
        label: item.label,
        query: item.query,
        count: item.count,
        score: item.score,
        isTopFrequent: item.count > 0 && item.count === maxCount,
        sizeTier: tier,
      };
    });
  }, [messages, symbolDisplay, statsTick]);

  useEffect(() => {
    if (!isOpen || disabled || isPaused || rankedPool.length <= VISIBLE_NODE_COUNT) return;
    const timer = window.setInterval(() => {
      setRotationStep((prev) => prev + 1);
    }, ROTATE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [isOpen, disabled, isPaused, rankedPool.length]);

  const visibleNodes = useMemo<MindMapNodeItem[]>(() => {
    if (rankedPool.length <= VISIBLE_NODE_COUNT) {
      return rankedPool.slice(0, VISIBLE_NODE_COUNT);
    }

    // Keep top 2 anchored (grow as user repeats commands), rotate the remaining 4 twigs
    const anchoredCount = rankedPool[0].count > 0 ? (rankedPool[1]?.count > 0 ? 2 : 1) : 0;
    const anchored = rankedPool.slice(0, anchoredCount);
    const pool = rankedPool.slice(anchoredCount);
    const pickCount = VISIBLE_NODE_COUNT - anchoredCount;
    const offset = (rotationStep * 2) % Math.max(1, pool.length);

    const rotating: MindMapNodeItem[] = [];
    for (let i = 0; i < pickCount; i++) {
      rotating.push(pool[(offset + i) % pool.length]);
    }

    const picked = [...anchored, ...rotating].sort((a, b) => b.score - a.score);

    // Map into organic asymmetric tree slots:
    // Slot 0 (L-mid, lg), Slot 3 (R-top, lg), Slot 1 (L-top, md), Slot 4 (R-mid, md), Slot 2 (L-low, sm), Slot 5 (R-low, sm)
    const placed: Array<MindMapNodeItem | undefined> = new Array(VISIBLE_NODE_COUNT);
    const slotOrder = [0, 3, 1, 4, 2, 5];
    slotOrder.forEach((slotIdx, rankIdx) => {
      const node = picked[rankIdx];
      if (!node) return;
      // Blend natural slot tier with actual frequency dominance so big items look big
      const effectiveTier: NodeSizeTier =
        node.isTopFrequent || rankIdx <= 1
          ? 'lg'
          : rankIdx <= 3
          ? 'md'
          : 'sm';
      placed[slotIdx] = { ...node, sizeTier: effectiveTier };
    });

    return placed.map((n, idx) => n || { ...rankedPool[idx % rankedPool.length], sizeTier: SLOT_DEFAULT_TIERS[idx] });
  }, [rankedPool, rotationStep]);

  const recalcTree = useCallback(() => {
    const container = containerRef.current;
    const avatar = avatarStageRef.current;
    if (!container || !avatar) return;

    const cRect = container.getBoundingClientRect();
    const aRect = avatar.getBoundingClientRect();
    if (cRect.width === 0 || cRect.height === 0 || aRect.width === 0 || aRect.height === 0) return;

    const aLeft = aRect.left - cRect.left;
    const aTop = aRect.top - cRect.top;

    const getEndPoint = (idx: number, side: 'left' | 'right'): { x: number; y: number } | null => {
      const btn = nodeRefs.current[idx];
      if (!btn) return null;
      const r = btn.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return null;
      return {
        x: side === 'left' ? r.right - cRect.left + 1 : r.left - cRect.left - 1,
        y: r.top - cRect.top + r.height / 2,
      };
    };

    const segments: TreeSegment[] = [];
    const joints: TreeJoint[] = [];

    const buildSideTree = (
      side: 'left' | 'right',
      anchorX: number,
      anchorY: number,
      slots: { top: number; mid: number; low: number }
    ) => {
      const dir = side === 'left' ? -1 : 1;
      const pTop = getEndPoint(slots.top, side);
      const pMid = getEndPoint(slots.mid, side);
      const pLow = getEndPoint(slots.low, side);
      const nTop = visibleNodes[slots.top];
      const nMid = visibleNodes[slots.mid];
      const nLow = visibleNodes[slots.low];

      const hasStrong = Boolean(nTop?.isTopFrequent || nMid?.isTopFrequent || nLow?.isTopFrequent);
      const validPoints = [pTop, pMid, pLow].filter(Boolean) as Array<{ x: number; y: number }>;
      if (validPoints.length === 0) return;

      const avgEndX = validPoints.reduce((s, p) => s + p.x, 0) / validPoints.length;
      const distX = Math.abs(avgEndX - anchorX);
      const forkDist = Math.max(11, Math.min(22, distX * 0.36));
      const forkX = anchorX + dir * forkDist;
      const forkY = anchorY + (side === 'left' ? -1 : -5);

      const widthForTier = (tier: NodeSizeTier | undefined, strong: boolean) => {
        if (strong) return 2.15;
        if (tier === 'lg') return 1.85;
        if (tier === 'md') return 1.45;
        return 1.15;
      };

      // 1. Main Trunk (dahan utama) from anime headset to main fork
      segments.push({
        id: `${side}-trunk`,
        d: buildCurve(
          anchorX,
          anchorY,
          anchorX + dir * (forkDist * 0.42),
          anchorY + (side === 'left' ? -1 : -3),
          anchorX + dir * (forkDist * 0.72),
          forkY + (side === 'left' ? 3 : 2),
          forkX,
          forkY
        ),
        strokeWidth: hasStrong ? 2.55 : 2.2,
        level: 'trunk',
        strong: hasStrong,
        delay: side === 'left' ? 0 : 0.05,
        animatedFlow: true,
      });

      joints.push({
        id: `${side}-head`,
        x: anchorX,
        y: anchorY,
        r: 2.5,
        kind: 'head',
        strong: hasStrong,
        delay: side === 'left' ? 0 : 0.08,
      });
      joints.push({
        id: `${side}-fork`,
        x: forkX,
        y: forkY,
        r: 2.2,
        kind: 'fork',
        strong: hasStrong,
        delay: 0.14,
      });

      // 2. Top Crown Branch (rising sub-fork -> curved upper bough + decorative bud sprout)
      if (pTop) {
        const strong = Boolean(nTop?.isTopFrequent);
        const subForkX = forkX + dir * Math.max(4, Math.min(10, Math.abs(pTop.x - forkX) * 0.24));
        const subForkY = Math.max(pTop.y + 8, forkY - 9);

        segments.push({
          id: `${side}-top-stem`,
          d: buildCurve(
            forkX,
            forkY,
            forkX + dir * 2,
            forkY - 4,
            subForkX - dir * 1,
            subForkY + 2,
            subForkX,
            subForkY
          ),
          strokeWidth: strong ? 2.0 : 1.65,
          level: 'branch',
          strong,
          delay: 0.14,
        });
        joints.push({
          id: `${side}-top-joint`,
          x: subForkX,
          y: subForkY,
          r: 1.65,
          kind: 'fork',
          strong,
          delay: 0.2,
        });

        const spanX = pTop.x - subForkX;
        segments.push({
          id: `${side}-top-twig`,
          d: buildCurve(
            subForkX,
            subForkY,
            subForkX + spanX * 0.32,
            subForkY - 10,
            subForkX + spanX * 0.68,
            pTop.y + 3,
            pTop.x,
            pTop.y
          ),
          strokeWidth: widthForTier(nTop?.sizeTier, strong),
          level: nTop?.sizeTier === 'lg' ? 'branch' : 'twig',
          strong,
          delay: 0.2,
          animatedFlow: strong || nTop?.sizeTier === 'lg',
        });
        joints.push({
          id: `${side}-tip-top`,
          x: pTop.x,
          y: pTop.y,
          r: strong ? 2.8 : nTop?.sizeTier === 'lg' ? 2.4 : 2.1,
          kind: 'tip',
          strong,
          delay: 0.34,
        });

        // Tiny decorative crown bud sprout curling upward from top sub-fork
        const budX = subForkX + dir * 3;
        const budY = Math.max(3, subForkY - 16);
        segments.push({
          id: `${side}-bud-top`,
          d: buildCurve(subForkX, subForkY, subForkX - dir * 1.5, subForkY - 7, budX - dir * 2, budY + 4, budX, budY),
          strokeWidth: 0.95,
          level: 'tendril',
          strong: false,
          delay: 0.32,
        });
        joints.push({
          id: `${side}-bud-top-dot`,
          x: budX,
          y: budY,
          r: 1.45,
          kind: 'bud',
          strong: false,
          delay: 0.42,
        });
      }

      // 3. Middle Limb (sprouts smoothly outward from main fork)
      let midMidX = forkX + dir * 10;
      let midMidY = forkY + 6;
      if (pMid) {
        const strong = Boolean(nMid?.isTopFrequent);
        const spanX = pMid.x - forkX;
        const spanY = pMid.y - forkY;
        segments.push({
          id: `${side}-mid-limb`,
          d: buildCurve(
            forkX,
            forkY,
            forkX + spanX * 0.35,
            forkY + spanY * 0.2 + (side === 'left' ? 5 : 2),
            forkX + spanX * 0.68,
            pMid.y - 3,
            pMid.x,
            pMid.y
          ),
          strokeWidth: widthForTier(nMid?.sizeTier, strong),
          level: nMid?.sizeTier === 'lg' ? 'branch' : 'twig',
          strong,
          delay: 0.16,
          animatedFlow: strong || nMid?.sizeTier === 'lg',
        });
        joints.push({
          id: `${side}-tip-mid`,
          x: pMid.x,
          y: pMid.y,
          r: strong ? 2.8 : nMid?.sizeTier === 'lg' ? 2.4 : 2.1,
          kind: 'tip',
          strong,
          delay: 0.32,
        });
        midMidX = forkX + spanX * 0.42;
        midMidY = forkY + spanY * 0.48;
      }

      // 4. Lower Sub-Twig (forks off from the middle limb for authentic multi-level tree hierarchy)
      if (pLow) {
        const strong = Boolean(nLow?.isTopFrequent);
        const originX = pMid ? (forkX + midMidX) * 0.5 : forkX;
        const originY = pMid ? (forkY + midMidY) * 0.5 + 3 : forkY + 6;
        const kneeX = originX + dir * Math.max(4, Math.min(9, Math.abs(pLow.x - originX) * 0.26));
        const kneeY = originY + (pLow.y - originY) * 0.56;

        segments.push({
          id: `${side}-low-stem`,
          d: buildCurve(
            originX,
            originY,
            originX + dir * 2,
            originY + (kneeY - originY) * 0.5,
            kneeX - dir * 1.5,
            kneeY - 3,
            kneeX,
            kneeY
          ),
          strokeWidth: 1.4,
          level: 'twig',
          strong,
          delay: 0.22,
        });
        joints.push({
          id: `${side}-low-joint`,
          x: kneeX,
          y: kneeY,
          r: 1.5,
          kind: 'fork',
          strong,
          delay: 0.28,
        });

        const spanX = pLow.x - kneeX;
        segments.push({
          id: `${side}-low-twig`,
          d: buildCurve(
            kneeX,
            kneeY,
            kneeX + spanX * 0.34,
            kneeY + 8,
            kneeX + spanX * 0.72,
            pLow.y - 1,
            pLow.x,
            pLow.y
          ),
          strokeWidth: widthForTier(nLow?.sizeTier, strong),
          level: 'twig',
          strong,
          delay: 0.28,
          animatedFlow: strong,
        });
        joints.push({
          id: `${side}-tip-low`,
          x: pLow.x,
          y: pLow.y,
          r: strong ? 2.3 : 1.9,
          kind: 'tip',
          strong,
          delay: 0.4,
        });

        // Subtle delicate lower twig tendril
        const leafX = kneeX - dir * 2.5;
        const leafY = Math.min(cRect.height - 3, kneeY + 14);
        segments.push({
          id: `${side}-bud-low`,
          d: buildCurve(kneeX, kneeY, kneeX + dir * 1, kneeY + 6, leafX + dir * 2, leafY - 4, leafX, leafY),
          strokeWidth: 0.9,
          level: 'tendril',
          strong: false,
          delay: 0.38,
        });
        joints.push({
          id: `${side}-bud-low-dot`,
          x: leafX,
          y: leafY,
          r: 1.3,
          kind: 'bud',
          strong: false,
          delay: 0.48,
        });
      }
    };

    // Left headset temple anchor -> visual order top(1: md), mid(0: lg), low(2: sm)
    buildSideTree('left', aLeft + aRect.width * 0.27, aTop + aRect.height * 0.29, {
      top: 1,
      mid: 0,
      low: 2,
    });

    // Right headset temple anchor -> visual order top(3: lg), mid(4: md), low(5: sm)
    buildSideTree('right', aLeft + aRect.width * 0.73, aTop + aRect.height * 0.28, {
      top: 3,
      mid: 4,
      low: 5,
    });

    setSvgSize({ w: Math.round(cRect.width), h: Math.round(cRect.height) });
    setTree({ segments, joints });
  }, [visibleNodes]);

  useEffect(() => {
    const raf = requestAnimationFrame(recalcTree);
    const t1 = window.setTimeout(recalcTree, 90);
    const t2 = window.setTimeout(recalcTree, 320);
    const container = containerRef.current;
    let ro: ResizeObserver | null = null;
    if (container && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        recalcTree();
      });
      ro.observe(container);
    }
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      ro?.disconnect();
    };
  }, [recalcTree, isOpen, visibleNodes]);

  const handleNodeClick = useCallback(
    (item: MindMapNodeItem) => {
      if (disabled) return;
      onSelectCommand(item.query);
    },
    [disabled, onSelectCommand]
  );

  const renderNode = (
    slotIdx: number,
    side: 'left' | 'right',
    offsetClassName: string
  ) => {
    const item = visibleNodes[slotIdx];
    if (!item) return null;

    const sizeClasses = getSizeClasses(item.sizeTier, item.isTopFrequent);

    return (
      <div className={`flex ${side === 'left' ? 'justify-end' : 'justify-start'} ${offsetClassName}`}>
        <button
          key={slotIdx}
          ref={(el) => {
            nodeRefs.current[slotIdx] = el;
          }}
          type="button"
          disabled={disabled}
          onClick={() => handleNodeClick(item)}
          title={item.query}
          className={`group relative w-fit max-w-full font-mono leading-[1.16] transition-[colors,shadow,transform,padding] duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed enabled:active:scale-[0.94] flex items-center justify-center text-center overflow-hidden border ${sizeClasses} ${
            item.isTopFrequent
              ? 'bg-[#fff7ed] dark:bg-[#231914] border-[#ea580c]/60 dark:border-[#fb923c]/60 text-[#131722] dark:text-[#f5f5f5] enabled:hover:border-[#ea580c] dark:enabled:hover:border-[#fb923c] shadow-[0_3px_12px_rgba(234,88,12,0.16)]'
              : item.sizeTier === 'lg'
              ? 'fintech-pill-inactive border-[#d4d4d4] dark:border-[#3b404c] text-[#131722] dark:text-[#f0f0f0] enabled:hover:text-[#ea580c] dark:enabled:hover:text-[#fb923c] enabled:hover:border-[#ea580c]/55 shadow-[0_2px_8px_rgba(0,0,0,0.04)]'
              : item.sizeTier === 'md'
              ? 'fintech-pill-inactive text-[#262626] dark:text-[#e5e5e5] enabled:hover:text-[#ea580c] dark:enabled:hover:text-[#fb923c] enabled:hover:border-[#ea580c]/45'
              : 'bg-[#ffffff]/90 dark:bg-[#1b1f27]/90 border-[#e2e2e2] dark:border-[#2f3440] text-[#525252] dark:text-[#c7c7c7] enabled:hover:text-[#ea580c] dark:enabled:hover:text-[#fb923c] enabled:hover:border-[#ea580c]/40'
          }`}
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.span
              key={`${item.key}-${item.sizeTier}`}
              initial={{ opacity: 0, x: side === 'left' ? 8 : -8, scale: 0.88 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: side === 'left' ? -6 : 6, scale: 0.88 }}
              transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
              className="flex items-center justify-center gap-1 min-w-0 max-w-full"
            >
              {item.isTopFrequent && (
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full bg-[#ea580c] dark:bg-[#fb923c] shrink-0 mfx-mindmap-pulse-dot"
                />
              )}
              <span className="line-clamp-2 break-words">{item.label}</span>
            </motion.span>
          </AnimatePresence>
        </button>
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onTouchStart={() => setIsPaused(true)}
      onTouchEnd={() => setIsPaused(false)}
      aria-label={`Mind Map bercabang ${symbolDisplay} di sekeliling asisten`}
      className="relative z-10 w-full max-w-[580px] mx-auto shrink-0 select-none py-1"
    >
      {/* Dynamic Multi-Level Organic Tree Branches from the Anime Headset */}
      {svgSize.w > 0 && svgSize.h > 0 && tree.segments.length > 0 && (
        <svg
          width={svgSize.w}
          height={svgSize.h}
          viewBox={`0 0 ${svgSize.w} ${svgSize.h}`}
          className="absolute inset-0 pointer-events-none z-20 overflow-visible"
          aria-hidden="true"
        >
          {tree.segments.map((seg) => {
            const baseStroke = seg.strong
              ? 'rgba(234, 88, 12, 0.56)'
              : seg.level === 'trunk'
              ? 'rgba(120, 113, 108, 0.52)'
              : seg.level === 'branch'
              ? 'rgba(148, 163, 184, 0.52)'
              : seg.level === 'twig'
              ? 'rgba(148, 163, 184, 0.42)'
              : 'rgba(234, 88, 12, 0.32)';

            return (
              <g key={seg.id}>
                <motion.path
                  d={seg.d}
                  fill="none"
                  stroke={baseStroke}
                  strokeWidth={seg.strokeWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0, opacity: 0.2 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ duration: 0.42, delay: seg.delay, ease: [0.22, 1, 0.36, 1] }}
                />
                {seg.animatedFlow && (
                  <path
                    d={seg.d}
                    fill="none"
                    stroke={seg.strong ? '#ea580c' : 'rgba(234, 88, 12, 0.62)'}
                    strokeWidth={Math.max(1.15, seg.strokeWidth * 0.78)}
                    strokeLinecap="round"
                    strokeDasharray={seg.level === 'trunk' ? '7 18' : '9 24'}
                    className="mfx-mindmap-flow"
                    style={{ animationDelay: `${seg.delay * 1.4}s` }}
                  />
                )}
              </g>
            );
          })}

          {/* Branch Junctions, Headset Anchors, Node Tips & Organic Bud Sprouts */}
          {tree.joints.map((pt) => {
            if (pt.kind === 'head') {
              return (
                <g key={pt.id}>
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={5}
                    fill="none"
                    stroke={pt.strong ? '#ea580c' : '#fb923c'}
                    strokeWidth={1.1}
                    opacity={0.48}
                    className="mfx-mindmap-anchor-ring"
                    style={{
                      transformBox: 'fill-box',
                      transformOrigin: 'center',
                      animationDelay: `${pt.delay}s`,
                    }}
                  />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={pt.r}
                    fill={pt.strong ? '#ea580c' : '#fb923c'}
                  />
                </g>
              );
            }

            if (pt.kind === 'fork') {
              return (
                <motion.circle
                  key={pt.id}
                  cx={pt.x}
                  cy={pt.y}
                  r={pt.r}
                  fill={pt.strong ? '#ea580c' : '#94a3b8'}
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: pt.strong ? 0.92 : 0.72 }}
                  transition={{ duration: 0.25, delay: pt.delay }}
                />
              );
            }

            if (pt.kind === 'bud') {
              return (
                <motion.circle
                  key={pt.id}
                  cx={pt.x}
                  cy={pt.y}
                  r={pt.r}
                  fill="#fb923c"
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 0.65 }}
                  transition={{ duration: 0.3, delay: pt.delay }}
                  className="mfx-mindmap-bud-sway"
                  style={{
                    transformBox: 'fill-box',
                    transformOrigin: 'center',
                    animationDelay: `${pt.delay * 2}s`,
                  }}
                />
              );
            }

            return (
              <motion.circle
                key={pt.id}
                cx={pt.x}
                cy={pt.y}
                r={pt.r}
                fill={pt.strong ? '#ea580c' : '#fb923c'}
                initial={{ scale: 0, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ duration: 0.24, delay: pt.delay }}
              />
            );
          })}
        </svg>
      )}

      {/* Asymmetric Tree-Branch Stage: 3 Left Twigs — Anime Head Hub — 3 Right Twigs */}
      <div className="relative z-10 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2.5 sm:gap-x-6">
        {/* Left Tree Canopy: Upper Medium — Mid Primary Large — Lower Compact Sub-Twig */}
        <div className="flex flex-col justify-center gap-3.5 sm:gap-5 pb-3 sm:pb-6 min-w-0">
          {renderNode(1, 'left', 'pr-2 sm:pr-4 -translate-y-0.5')}
          {renderNode(0, 'left', 'pr-0.5 sm:pr-1')}
          {renderNode(2, 'left', 'pr-3 sm:pr-7 translate-y-0.5')}
        </div>

        {/* Center: Anime Assistant Character (Head acts as the Tree Root / Hub) */}
        <div
          ref={avatarStageRef}
          className="relative z-10 flex items-center justify-center shrink-0"
        >
          {children}
        </div>

        {/* Right Tree Canopy: Upper Primary Large — Mid Medium — Lower Compact Sub-Twig (slightly asymmetric) */}
        <div className="flex flex-col justify-center gap-3.5 sm:gap-5 pb-5 sm:pb-7 min-w-0">
          {renderNode(3, 'right', 'pl-0.5 sm:pl-2 -translate-y-1')}
          {renderNode(4, 'right', 'pl-2.5 sm:pl-5')}
          {renderNode(5, 'right', 'pl-1.5 sm:pl-4 translate-y-1')}
        </div>
      </div>
    </div>
  );
};
