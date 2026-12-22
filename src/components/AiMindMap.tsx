import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChatMessage } from '../services/prexzyAiService';
import { aiConfigService } from '../services/aiConfigService';

const MINDMAP_STORAGE_KEY = 'masterfx_ai_mindmap_topics_v2';
const MINDMAP_AI_CACHE_KEY = 'masterfx_ai_mindmap_recs_v2';
const MAX_STORED_TOPICS = 20;
const AI_DEBOUNCE_MS = 550;
const AI_FETCH_TIMEOUT_MS = 10000;
const AI_CACHE_TTL_MS = 1000 * 60 * 10;

type NodeSizeTier = 'lg' | 'md' | 'sm';
type NodePriority = 'high' | 'normal' | 'low';

interface StoredTopicStat {
  key: string;
  count: number;
  lastUsed: number;
}

interface RecommendationCandidate {
  id: string;
  key: string;
  label: string;
  query: string;
  priority: NodePriority;
  source: 'ai' | 'synthesized';
  sizeTier: NodeSizeTier;
}

interface CachedAiRecs {
  fingerprint: string;
  timestamp: number;
  items: Array<{ label: string; query: string; priority: NodePriority }>;
}

interface TopicRecommendationPool {
  key: string;
  keywords: RegExp;
  baseWeight: number;
  recommendations: (sym: string) => Array<{
    key: string;
    label: string;
    query: string;
    priority: NodePriority;
  }>;
}

/**
 * Actionable AI-recommended follow-up prompts keyed by conversation theme.
 * Notice every item is a helpful NEXT analytical step from the AI — never a raw echo of user chat.
 */
const TOPIC_POOLS: TopicRecommendationPool[] = [
  {
    key: 'scalping',
    keywords: /\b(scalp|scalping|sinyal|signal|m1|m5|cepat|intraday)\b/i,
    baseWeight: 10,
    recommendations: (sym) => [
      {
        key: 'rec-scalp-invalid',
        label: 'Cek batas invalidasi SL',
        query: `Di mana batas invalidasi SL terbaik untuk scalping ${sym}?`,
        priority: 'high',
      },
      {
        key: 'rec-scalp-confirm',
        label: 'Validasi konfirmasi M5',
        query: `Apa konfirmasi entry M5 untuk scalping ${sym} saat ini?`,
        priority: 'normal',
      },
      {
        key: 'rec-scalp-tp',
        label: 'Target TP terdekat',
        query: `Tentukan target TP realistis terdekat untuk scalping ${sym}`,
        priority: 'normal',
      },
      {
        key: 'rec-scalp-spread',
        label: 'Cek risiko volatilitas',
        query: `Apakah kondisi spread dan volatilitas ${sym} aman untuk scalping?`,
        priority: 'low',
      },
    ],
  },
  {
    key: 'trend',
    keywords: /\b(tren|trend|arah|bullish|bearish|naik|turun|momentum|downtrend|uptrend)\b/i,
    baseWeight: 9.5,
    recommendations: (sym) => [
      {
        key: 'rec-trend-htf',
        label: `Konfirmasi arah H4 ${sym}`,
        query: `Konfirmasi tren besar H4 dan D1 untuk ${sym} saat ini`,
        priority: 'high',
      },
      {
        key: 'rec-trend-pullback',
        label: 'Cari area pullback sehat',
        query: `Di mana zona pullback terbaik searah tren ${sym}?`,
        priority: 'normal',
      },
      {
        key: 'rec-trend-reversal',
        label: 'Sinyal awal pembalikan',
        query: `Apa tanda awal jika tren ${sym} mulai berbalik arah?`,
        priority: 'low',
      },
    ],
  },
  {
    key: 'smc',
    keywords: /\b(smc|order\s*block|\bob\b|smart\s*money|mitigasi|breaker|supply|demand)\b/i,
    baseWeight: 9,
    recommendations: (sym) => [
      {
        key: 'rec-smc-ob',
        label: 'Validasi Order Block segar',
        query: `Mana Order Block paling valid dan belum termitigasi pada ${sym}?`,
        priority: 'high',
      },
      {
        key: 'rec-smc-sweep',
        label: 'Cek sapuan likuiditas',
        query: `Apakah sudah ada liquidity sweep terbaru di ${sym}?`,
        priority: 'normal',
      },
      {
        key: 'rec-smc-choch',
        label: 'Pantau sinyal CHoCH',
        query: `Apakah struktur ${sym} sudah membentuk CHoCH yang valid?`,
        priority: 'low',
      },
    ],
  },
  {
    key: 'fvg',
    keywords: /\b(fvg|fair\s*value|imbalance|liquidity|likuiditas|sweep|inducement|eqh|eql)\b/i,
    baseWeight: 8.2,
    recommendations: (sym) => [
      {
        key: 'rec-fvg-zone',
        label: 'Zona mitigasi FVG',
        query: `Tunjukkan zona FVG utama yang berpotensi diisi ${sym}`,
        priority: 'high',
      },
      {
        key: 'rec-fvg-liq',
        label: 'Target likuiditas berikutnya',
        query: `Di mana kantong likuiditas terdekat yang dituju ${sym}?`,
        priority: 'normal',
      },
    ],
  },
  {
    key: 'entry',
    keywords: /\b(entry|buy|sell|tp|sl|stop\s*loss|take\s*profit|setup|eksekusi|open\s*posisi|limit)\b/i,
    baseWeight: 8.5,
    recommendations: (sym) => [
      {
        key: 'rec-entry-rr',
        label: 'Hitung rasio Risk-Reward',
        query: `Berapa rasio Risk-Reward ideal untuk setup ${sym} sekarang?`,
        priority: 'high',
      },
      {
        key: 'rec-entry-plan',
        label: 'Skenario cadangan jika gagal',
        query: `Buat rencana cadangan jika skenario ${sym} terkena invalidasi`,
        priority: 'normal',
      },
      {
        key: 'rec-entry-lot',
        label: 'Atur ukuran lot aman',
        query: `Rekomendasikan ukuran lot aman dengan risiko 1% untuk ${sym}`,
        priority: 'low',
      },
    ],
  },
  {
    key: 'sr',
    keywords: /\b(support|resistance|resisten|suppor|pivot|snr|area\s*kunci|breakout|pantulan)\b/i,
    baseWeight: 7.5,
    recommendations: (sym) => [
      {
        key: 'rec-sr-key',
        label: 'Level kunci harian',
        query: `Sebutkan level support dan resistance terkuat ${sym} hari ini`,
        priority: 'high',
      },
      {
        key: 'rec-sr-break',
        label: 'Uji potensi breakout',
        query: `Apakah ${sym} berpeluang breakout atau mantul di area kunci?`,
        priority: 'normal',
      },
    ],
  },
  {
    key: 'structure',
    keywords: /\b(bos|choch|mss|struktur|structure|break\s*of|swing)\b/i,
    baseWeight: 7.2,
    recommendations: (sym) => [
      {
        key: 'rec-struct-map',
        label: 'Peta struktur terbaru',
        query: `Jelaskan peta struktur BOS dan CHoCH terbaru pada ${sym}`,
        priority: 'high',
      },
      {
        key: 'rec-struct-hold',
        label: 'Batas swing yang wajib bertahan',
        query: `Level swing mana yang harus bertahan agar bias ${sym} tidak batal?`,
        priority: 'normal',
      },
    ],
  },
  {
    key: 'bias',
    keywords: /\b(daily\s*bias|bias|harian|sesi|london|new\s*york|asia|killzone)\b/i,
    baseWeight: 7,
    recommendations: (sym) => [
      {
        key: 'rec-bias-session',
        label: 'Peluang sesi aktif',
        query: `Bagaimana proyeksi pergerakan ${sym} di sesi London dan New York?`,
        priority: 'high',
      },
      {
        key: 'rec-bias-eq',
        label: 'Area Equilibrium harian',
        query: `Tentukan area premium dan discount harian untuk ${sym}`,
        priority: 'normal',
      },
    ],
  },
  {
    key: 'news',
    keywords: /\b(news|berita|kalender|nfp|cpi|fomc|powell|ekonomi|fundamental|usd|dxy|suku\s*bunga)\b/i,
    baseWeight: 6.8,
    recommendations: (sym) => [
      {
        key: 'rec-news-impact',
        label: `Dampak news ke ${sym}`,
        query: `Apa dampak berita ekonomi terdekat terhadap pergerakan ${sym}?`,
        priority: 'high',
      },
      {
        key: 'rec-news-safe',
        label: 'Waktu aman hindari volatilitas',
        query: `Kapan jam rawan news yang sebaiknya dihindari untuk ${sym}?`,
        priority: 'normal',
      },
    ],
  },
  {
    key: 'risk',
    keywords: /\b(risk|risiko|lot|money\s*management|rr|modal|drawdown|jangan\s*trading|overtrade|disiplin)\b/i,
    baseWeight: 6.5,
    recommendations: (sym) => [
      {
        key: 'rec-risk-check',
        label: 'Checklist disiplin trading',
        query: `Berikan checklist disiplin dan manajemen risiko sebelum entry ${sym}`,
        priority: 'high',
      },
      {
        key: 'rec-risk-stop',
        label: 'Batas rugi harian ideal',
        query: 'Bagaimana aturan batas rugi harian dan kapan harus berhenti trading?',
        priority: 'low',
      },
    ],
  },
  {
    key: 'journal',
    keywords: /\b(jurnal|journal|winrate|evaluasi|riwayat\s*trade|performa|loss|profit)\b/i,
    baseWeight: 6,
    recommendations: () => [
      {
        key: 'rec-journal-eval',
        label: 'Evaluasi performa jurnal',
        query: 'Evaluasi performa dan pola kesalahan utama di jurnal trading saya',
        priority: 'high',
      },
      {
        key: 'rec-journal-improve',
        label: 'Saran tingkatkan winrate',
        query: 'Apa saran praktis untuk meningkatkan konsistensi winrate saya?',
        priority: 'normal',
      },
    ],
  },
];

// Casual greetings, acknowledgments, banter, or off-topic chat (never echoed or ranked as trading topics)
const CHIT_CHAT_REGEX =
  /^(halo+|hai+|hi+|hello+|p+|tes+|test|oke+|ok+|okay|siap+|sip+|baik|mantap|keren|bagus|terima\s*kasih|makasih|thanks?|thank\s*you|sama\s*sama|maaf|ganti\s*topik|kita\s*ganti\s*topik|lanjut|ya+|iya+|gak|tidak|nggak|hmm+|oh+|wah+)\b/i;
const PERSONAL_BANTER_REGEX =
  /\b(kangen|sehat|makan|tidur|pacar|cinta|sayang|bosan|ngantuk|lucu|siapa\s*kamu|nama\s*kamu|umur\s*kamu|ganti\s*topik|bisa\s*curhat|apa\s*kabar|lagi\s*apa|gabut|hebat\s*kamu)\b/i;

function isCasualMessage(text: string): boolean {
  const cleaned = text.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length < 3) return true;
  if (PERSONAL_BANTER_REGEX.test(cleaned)) return true;
  // Short ack / greeting with no trading keywords
  const hasTradingKeyword = TOPIC_POOLS.some((p) => p.keywords.test(cleaned));
  if (!hasTradingKeyword && (CHIT_CHAT_REGEX.test(cleaned) || cleaned.split(' ').length <= 3)) {
    return true;
  }
  return false;
}

function loadTopicStats(): Record<string, StoredTopicStat> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MINDMAP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed as Record<string, StoredTopicStat>;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

function saveTopicStats(stats: Record<string, StoredTopicStat>): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Object.values(stats);
    if (entries.length > MAX_STORED_TOPICS) {
      entries.sort((a, b) => b.count * 2 + b.lastUsed / 1e12 - (a.count * 2 + a.lastUsed / 1e12));
      const trimmed: Record<string, StoredTopicStat> = {};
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

function loadCachedAiRecs(): Record<string, CachedAiRecs> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(MINDMAP_AI_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, CachedAiRecs>) : {};
  } catch {
    return {};
  }
}

function saveCachedAiRecs(cache: Record<string, CachedAiRecs>): void {
  if (typeof window === 'undefined') return;
  try {
    const keys = Object.keys(cache);
    if (keys.length > 12) {
      keys
        .sort((a, b) => (cache[b]?.timestamp || 0) - (cache[a]?.timestamp || 0))
        .slice(12)
        .forEach((k) => delete cache[k]);
    }
    window.localStorage.setItem(MINDMAP_AI_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // ignore storage errors
  }
}

function detectMatchingTopics(text: string): string[] {
  const cleaned = String(text || '').trim();
  if (!cleaned) return [];
  const matches: string[] = [];
  for (const pool of TOPIC_POOLS) {
    if (pool.keywords.test(cleaned)) {
      matches.push(pool.key);
    }
  }
  return matches;
}

/**
 * Records recognized trading themes (never raw user banter/greetings)
 * so AI recommendations gradually reflect what the user discusses most often.
 */
export function recordAiMindMapCommand(rawQuery: string, _symbolCode: string): void {
  const cleaned = String(rawQuery || '').replace(/\s+/g, ' ').trim();
  if (!cleaned || isCasualMessage(cleaned)) return;
  const matchedKeys = detectMatchingTopics(cleaned);
  if (matchedKeys.length === 0) return;

  const stats = loadTopicStats();
  const now = Date.now();
  for (const key of matchedKeys) {
    const prev = stats[key];
    stats[key] = {
      key,
      count: (prev?.count || 0) + 1,
      lastUsed: now,
    };
  }
  saveTopicStats(stats);
}

function assignSizeTier(priority: NodePriority, index: number, total: number): NodeSizeTier {
  if (total === 1) return 'lg';
  if (priority === 'high' && index < 2) return 'lg';
  if (priority === 'low' && total >= 4) return 'sm';
  if (index === 0) return 'lg';
  if (total >= 6 && index >= total - 2) return 'sm';
  return 'md';
}

function buildStarterRecommendations(sym: string): RecommendationCandidate[] {
  const defaults = [
    {
      key: 'starter-bias',
      label: `Bias & tren ${sym}`,
      query: `Analisa bias dan tren utama ${sym} saat ini`,
      priority: 'high' as NodePriority,
    },
    {
      key: 'starter-setup',
      label: 'Peluang entry terbaik',
      query: `Apakah ada setup entry terbaik untuk ${sym} sekarang?`,
      priority: 'normal' as NodePriority,
    },
    {
      key: 'starter-smc',
      label: 'Zona kunci SMC',
      query: `Tunjukkan Order Block dan area kunci SMC pada ${sym}`,
      priority: 'normal' as NodePriority,
    },
    {
      key: 'starter-news',
      label: 'Cek risiko berita',
      query: `Apakah ada berita ekonomi berdampak ke ${sym} hari ini?`,
      priority: 'low' as NodePriority,
    },
  ];
  return defaults.map((d, idx) => ({
    id: d.key,
    ...d,
    source: 'synthesized',
    sizeTier: assignSizeTier(d.priority, idx, defaults.length),
  }));
}

/**
 * Instant, domain-intelligent recommendation synthesis from conversation themes.
 * Naturally varies total branch count (1 to 7) based on conversation richness and intent.
 */
function synthesizeRecommendations(
  messages: ChatMessage[],
  sym: string
): RecommendationCandidate[] {
  if (!messages || messages.length === 0) {
    return buildStarterRecommendations(sym);
  }

  const stored = loadTopicStats();
  const scores = new Map<string, number>();

  for (const [key, stat] of Object.entries(stored)) {
    const ageHours = Math.max(0, (Date.now() - (stat.lastUsed || 0)) / 3600000);
    const recency = Math.max(0, 4 - Math.min(4, ageHours / 6));
    scores.set(key, (stat.count || 0) * 3.2 + recency);
  }

  // Analyze recent conversation (both user questions AND assistant replies)
  const recentMessages = messages.slice(-14);
  const detectedInSession = new Set<string>();
  let casualCount = 0;
  let tradingUserCount = 0;

  for (let i = 0; i < recentMessages.length; i++) {
    const msg = recentMessages[i];
    if (!msg?.content) continue;
    const recencyWeight = 1 + (i / Math.max(1, recentMessages.length)) * 1.4;
    const hits = detectMatchingTopics(msg.content);

    if (msg.role === 'user') {
      if (isCasualMessage(msg.content)) {
        casualCount += 1;
      } else if (hits.length > 0) {
        tradingUserCount += 1;
      }
    }

    for (const key of hits) {
      detectedInSession.add(key);
      const roleFactor = msg.role === 'user' ? 3.5 : 1.5;
      scores.set(key, (scores.get(key) || 0) + roleFactor * recencyWeight);
    }
  }

  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const lastIsCasual = lastUserMsg ? isCasualMessage(lastUserMsg) : false;

  // Decide a natural branch count (1 to 7) rather than always forcing 6!
  const topicCount = detectedInSession.size;
  let targetCount = 4;

  if (lastIsCasual && tradingUserCount === 0) {
    // Pure casual banter / greeting — offer just 2 or 3 crisp pivots back to trading
    targetCount = /\b(siap|ok|oke|baik|makasih|terima\s*kasih)\b/i.test(lastUserMsg) ? 2 : 3;
  } else if (lastIsCasual && casualCount >= 2) {
    // User is taking a light detour after prior trading talk — calm 3 focused suggestions
    targetCount = 3;
  } else if (topicCount === 0) {
    targetCount = 3;
  } else if (topicCount === 1) {
    // Single focused theme — 3 crisp follow-ups (or 1 when just acknowledging)
    targetCount = /\b(siap|ok|oke|baik|paham|mengerti)\b/i.test(lastUserMsg) ? 1 : 3;
  } else if (topicCount === 2) {
    targetCount = 5;
  } else if (topicCount === 3) {
    targetCount = 6;
  } else {
    // Rich multi-topic technical conversation — expand to full 7-branch crown!
    targetCount = 7;
  }

  // Rank topic pools by conversation frequency & recency
  const rankedPools = [...TOPIC_POOLS]
    .map((pool) => ({
      pool,
      score: (scores.get(pool.key) || 0) + (detectedInSession.has(pool.key) ? 6 : 0) + pool.baseWeight * 0.25,
    }))
    .sort((a, b) => b.score - a.score);

  const picks: Array<{ key: string; label: string; query: string; priority: NodePriority }> = [];
  const usedKeys = new Set<string>();
  const usedLabels = new Set<string>();

  // If pure banter, lead with fresh inviting market pivots
  if (lastIsCasual && tradingUserCount === 0) {
    const starterPool = buildStarterRecommendations(sym);
    for (const s of starterPool.slice(0, targetCount)) {
      picks.push({ key: s.key, label: s.label, query: s.query, priority: s.priority });
      usedKeys.add(s.key);
      usedLabels.add(s.label.toLowerCase());
    }
  } else {
    // Interleave top recommendation from each active topic first, then deepen the top theme
    for (let pass = 0; pass < 3 && picks.length < targetCount; pass++) {
      for (const { pool } of rankedPools) {
        if (picks.length >= targetCount) break;
        const recs = pool.recommendations(sym);
        const rec = recs[pass];
        if (!rec || usedKeys.has(rec.key) || usedLabels.has(rec.label.toLowerCase())) continue;
        picks.push(rec);
        usedKeys.add(rec.key);
        usedLabels.add(rec.label.toLowerCase());
      }
    }
  }

  return picks.slice(0, targetCount).map((item, idx, arr) => ({
    id: item.key,
    key: item.key,
    label: item.label,
    query: item.query,
    priority: item.priority,
    source: 'synthesized',
    sizeTier: assignSizeTier(item.priority, idx, arr.length),
  }));
}

function parseAiRecommendationsJson(
  rawText: string,
  recentUserTexts: string[]
): Array<{ label: string; query: string; priority: NodePriority }> | null {
  if (!rawText || typeof rawText !== 'string') return null;

  // Extract JSON array safely even if wrapped in markdown fences
  const fencedMatch = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : rawText.trim();
  const startIdx = candidate.indexOf('[');
  const endIdx = candidate.lastIndexOf(']');
  if (startIdx === -1 || endIdx <= startIdx) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate.slice(startIdx, endIdx + 1));
  } catch {
    return null;
  }

  if (!Array.isArray(parsed) || parsed.length === 0) return null;

  const userEchoSet = new Set(recentUserTexts.map((t) => t.toLowerCase().trim()));
  const seenLabels = new Set<string>();
  const clean: Array<{ label: string; query: string; priority: NodePriority }> = [];

  for (const row of parsed) {
    if (!row || typeof row !== 'object') continue;
    const obj = row as Record<string, unknown>;
    const rawLabel = typeof obj.label === 'string' ? obj.label : typeof obj.title === 'string' ? obj.title : '';
    const rawQuery = typeof obj.query === 'string' ? obj.query : typeof obj.prompt === 'string' ? obj.prompt : rawLabel;
    const label = rawLabel.replace(/^["'`•\-*\d.\s]+|["'`]+$/g, '').replace(/\s+/g, ' ').trim();
    const query = rawQuery.replace(/^["'`]+|["'`]+$/g, '').replace(/\s+/g, ' ').trim();

    if (label.length < 4 || label.length > 44) continue;
    if (query.length < 6 || query.length > 140) continue;
    if (isCasualMessage(label)) continue;
    if (userEchoSet.has(label.toLowerCase()) || userEchoSet.has(query.toLowerCase())) continue;
    if (seenLabels.has(label.toLowerCase())) continue;

    const rawPrio = typeof obj.priority === 'string' ? obj.priority.toLowerCase() : 'normal';
    const priority: NodePriority =
      rawPrio === 'high' || rawPrio === 'utama' ? 'high' : rawPrio === 'low' || rawPrio === 'rendah' ? 'low' : 'normal';

    seenLabels.add(label.toLowerCase());
    clean.push({ label, query, priority });
    if (clean.length >= 7) break;
  }

  return clean.length > 0 ? clean : null;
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

interface SlotLayout {
  left: RecommendationCandidate[];
  crown: RecommendationCandidate | null;
  right: RecommendationCandidate[];
}

function distributeSlots(nodes: RecommendationCandidate[]): SlotLayout {
  const n = nodes.length;
  if (n === 0) return { left: [], crown: null, right: [] };
  if (n === 1) return { left: [], crown: null, right: [nodes[0]] };
  if (n === 2) return { left: [nodes[0]], crown: null, right: [nodes[1]] };
  if (n === 3) return { left: [nodes[0], nodes[2]], crown: null, right: [nodes[1]] };
  if (n === 4) return { left: [nodes[0], nodes[2]], crown: null, right: [nodes[1], nodes[3]] };
  if (n === 5) return { left: [nodes[1], nodes[3]], crown: nodes[0], right: [nodes[2], nodes[4]] };
  if (n === 6) return { left: [nodes[1], nodes[0], nodes[4]], crown: null, right: [nodes[2], nodes[3], nodes[5]] };
  // 7 branches: 3 left, 1 top crown sprig above head, 3 right!
  return {
    left: [nodes[2], nodes[1], nodes[5]],
    crown: nodes[0],
    right: [nodes[3], nodes[4], nodes[6]],
  };
}

function getSizeClasses(tier: NodeSizeTier, isPrimary: boolean): string {
  if (tier === 'lg') {
    return isPrimary
      ? 'px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-[9.5px] sm:text-[11px] font-semibold rounded-2xl'
      : 'px-2.5 sm:px-3 py-1.5 text-[9.5px] sm:text-[10.5px] font-semibold rounded-2xl';
  }
  if (tier === 'md') {
    return 'px-2 sm:px-2.5 py-1 sm:py-1.5 text-[8.5px] sm:text-[10px] font-medium rounded-xl';
  }
  return 'px-2 sm:px-2.5 py-1 text-[8px] sm:text-[9.5px] font-medium rounded-xl';
}

function buildCurve(
  x1: number,
  y1: number,
  c1x: number,
  c1y: number,
  c2x: number,
  c2y: number,
  x2: number,
  y2: number
): string {
  return `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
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
 * Professional Adaptive AI Mind Map radiating like organic tree branches around the anime head.
 * Displays AI-recommended next commands (NOT raw echoed user input), dynamically varies branch
 * count from 1 to 7 based on conversation context, and wraps longer labels cleanly without clipping.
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
  const nodeRefs = useRef<Map<string, HTMLButtonElement | null>>(new Map());
  const [svgSize, setSvgSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [tree, setTree] = useState<TreeGeometry>({ segments: [], joints: [] });
  const [statsTick, setStatsTick] = useState<number>(0);
  const [aiRecsState, setAiRecsState] = useState<{
    fingerprint: string;
    items: RecommendationCandidate[];
  } | null>(null);

  useEffect(() => {
    setStatsTick((t) => t + 1);
  }, [updateNonce, symbolDisplay]);

  // Build compact fingerprint of completed conversation messages
  const completedMessages = useMemo(
    () => messages.filter((m) => !m.isTyping && m.content && m.content.trim().length > 0),
    [messages]
  );

  const conversationFingerprint = useMemo(() => {
    if (completedMessages.length === 0) return `${symbolDisplay}:empty`;
    const tail = completedMessages
      .slice(-6)
      .map((m) => `${m.role[0]}:${m.content.slice(0, 48)}`)
      .join('|');
    return `${symbolDisplay}:${completedMessages.length}:${tail}`;
  }, [completedMessages, symbolDisplay]);

  // Instant zero-lag smart recommendations synthesized from conversation themes
  const synthesizedNodes = useMemo(
    () => synthesizeRecommendations(completedMessages, symbolDisplay),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [completedMessages, symbolDisplay, statsTick]
  );

  // Silent background call to active AI to generate contextual follow-up recommendations (1 to 7)
  useEffect(() => {
    if (!isOpen || disabled) return;
    if (completedMessages.length < 2) {
      setAiRecsState(null);
      return;
    }

    const lastAssistant = [...completedMessages].reverse().find((m) => m.role === 'assistant');
    if (!lastAssistant) return;

    // Check persistent cache first
    const cache = loadCachedAiRecs();
    const cached = cache[symbolDisplay];
    if (
      cached &&
      cached.fingerprint === conversationFingerprint &&
      Date.now() - cached.timestamp < AI_CACHE_TTL_MS &&
      cached.items.length > 0
    ) {
      setAiRecsState({
        fingerprint: conversationFingerprint,
        items: cached.items.map((it, idx, arr) => ({
          id: `ai-${idx}-${it.label.slice(0, 12)}`,
          key: `ai-${it.label.toLowerCase().replace(/\s+/g, '-')}`,
          label: it.label,
          query: it.query,
          priority: it.priority,
          source: 'ai',
          sizeTier: assignSizeTier(it.priority, idx, arr.length),
        })),
      });
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const recentTranscript = completedMessages
          .slice(-8)
          .map((m) => `${m.role === 'user' ? 'User' : 'AI'}: ${m.content.replace(/\s+/g, ' ').slice(0, 180)}`)
          .join('\n');

        const prompt = [
          `Kamu adalah mesin rekomendasi perintah lanjutan profesional untuk asisten trading MasterFX (simbol aktif: ${symbolDisplay}).`,
          `Tugas: Buat rekomendasi perintah/pertanyaan lanjutan yang BISA DIKLIK pengguna berdasarkan konteks & topik yang sering dibahas di percakapan berikut.`,
          `Aturan wajib:`,
          `1. JANGAN mengulang atau menyalin pesan mentah user (terutama sapaan/candaan seperti "siap", "halo", "kangen", "sehat", "ganti topik").`,
          `2. Pilih jumlah rekomendasi secara NATURAL antara 1 sampai 7 item sesuai konteks (JANGAN selalu 6! Misal 1-2 jika obrolan santai/selesai, 3-5 jika fokus 1 topik, 6-7 jika diskusi mendalam multi-topik).`,
          `3. Setiap item memiliki: "label" (singkat profesional 2-5 kata, bahasa Indonesia natural), "query" (kalimat perintah lengkap ke AI tentang ${symbolDisplay}), "priority" ("high" | "normal" | "low").`,
          `4. Jawab HANYA dengan JSON array valid tanpa penjelasan tambahan.`,
          ``,
          `Percakapan terakhir:`,
          recentTranscript,
        ].join('\n');

        const timeoutId = window.setTimeout(() => controller.abort(), AI_FETCH_TIMEOUT_MS);
        const resp = await fetch('/api/prexzy/ask', {
          method: 'POST',
          headers: aiConfigService.getRequestHeaders(),
          body: JSON.stringify({
            prompt,
            symbol: symbolDisplay,
            userMessage: `mindmap_recs_${completedMessages.length}`,
            analysisType: 'mindmap',
          }),
          signal: controller.signal,
        });
        window.clearTimeout(timeoutId);

        if (!resp.ok || controller.signal.aborted) return;
        const data = await resp.json();
        const rawText = typeof data?.response === 'string' ? data.response : '';
        const recentUserTexts = completedMessages
          .filter((m) => m.role === 'user')
          .slice(-8)
          .map((m) => m.content);
        const parsed = parseAiRecommendationsJson(rawText, recentUserTexts);
        if (!parsed || controller.signal.aborted) return;

        const nextCache = loadCachedAiRecs();
        nextCache[symbolDisplay] = {
          fingerprint: conversationFingerprint,
          timestamp: Date.now(),
          items: parsed,
        };
        saveCachedAiRecs(nextCache);

        setAiRecsState({
          fingerprint: conversationFingerprint,
          items: parsed.map((it, idx, arr) => ({
            id: `ai-${idx}-${it.label.slice(0, 12)}`,
            key: `ai-${it.label.toLowerCase().replace(/\s+/g, '-')}`,
            label: it.label,
            query: it.query,
            priority: it.priority,
            source: 'ai',
            sizeTier: assignSizeTier(it.priority, idx, arr.length),
          })),
        });
      } catch {
        // Silently retain synthesized recommendations if network/AI is unavailable
      }
    }, AI_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, disabled, completedMessages, symbolDisplay, conversationFingerprint]);

  const activeNodes = useMemo<RecommendationCandidate[]>(() => {
    if (aiRecsState && aiRecsState.fingerprint === conversationFingerprint && aiRecsState.items.length > 0) {
      return aiRecsState.items;
    }
    return synthesizedNodes;
  }, [aiRecsState, conversationFingerprint, synthesizedNodes]);

  const layout = useMemo(() => distributeSlots(activeNodes), [activeNodes]);

  const recalcTree = useCallback(() => {
    const container = containerRef.current;
    const avatar = avatarStageRef.current;
    if (!container || !avatar) return;

    const cRect = container.getBoundingClientRect();
    const aRect = avatar.getBoundingClientRect();
    if (cRect.width === 0 || cRect.height === 0 || aRect.width === 0 || aRect.height === 0) return;

    const aLeft = aRect.left - cRect.left;
    const aTop = aRect.top - cRect.top;

    const getEndPoint = (id: string, side: 'left' | 'right' | 'crown'): { x: number; y: number } | null => {
      const btn = nodeRefs.current.get(id);
      if (!btn) return null;
      const r = btn.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return null;
      if (side === 'crown') {
        return {
          x: r.left - cRect.left + r.width / 2,
          y: r.bottom - cRect.top + 1,
        };
      }
      return {
        x: side === 'left' ? r.right - cRect.left + 1 : r.left - cRect.left - 1,
        y: r.top - cRect.top + r.height / 2,
      };
    };

    const segments: TreeSegment[] = [];
    const joints: TreeJoint[] = [];

    const widthForTier = (tier: NodeSizeTier, strong: boolean) => {
      if (strong) return 2.1;
      if (tier === 'lg') return 1.8;
      if (tier === 'md') return 1.45;
      return 1.15;
    };

    const buildSideBranchGroup = (side: 'left' | 'right', items: RecommendationCandidate[]) => {
      if (items.length === 0) return;
      const dir = side === 'left' ? -1 : 1;
      const anchorX = aLeft + aRect.width * (side === 'left' ? 0.27 : 0.73);
      const anchorY = aTop + aRect.height * (side === 'left' ? 0.29 : 0.28);

      const resolved = items
        .map((item) => ({ item, pt: getEndPoint(item.id, side) }))
        .filter((x): x is { item: RecommendationCandidate; pt: { x: number; y: number } } => Boolean(x.pt));

      if (resolved.length === 0) return;
      const hasStrong = resolved.some((r) => r.item.priority === 'high');

      // Case: single node on this side -> one crisp graceful curved stem directly from headset
      if (resolved.length === 1) {
        const { item, pt } = resolved[0];
        const strong = item.priority === 'high';
        const spanX = pt.x - anchorX;
        segments.push({
          id: `${side}-single`,
          d: buildCurve(
            anchorX,
            anchorY,
            anchorX + spanX * 0.38,
            anchorY + (side === 'left' ? -4 : -6),
            anchorX + spanX * 0.72,
            pt.y + 2,
            pt.x,
            pt.y
          ),
          strokeWidth: widthForTier(item.sizeTier, strong),
          level: 'trunk',
          strong,
          delay: side === 'left' ? 0 : 0.05,
          animatedFlow: true,
        });
        joints.push({ id: `${side}-head`, x: anchorX, y: anchorY, r: 2.5, kind: 'head', strong, delay: 0 });
        joints.push({ id: `${side}-tip-0`, x: pt.x, y: pt.y, r: strong ? 2.8 : 2.3, kind: 'tip', strong, delay: 0.28 });

        // Subtle organic micro-bud sprouting off the stem
        const budOriginX = anchorX + spanX * 0.48;
        const budOriginY = (anchorY + pt.y) * 0.5 - 2;
        const budX = budOriginX + dir * 4;
        const budY = Math.max(4, budOriginY - 14);
        segments.push({
          id: `${side}-single-bud`,
          d: buildCurve(budOriginX, budOriginY, budOriginX - dir * 1, budOriginY - 6, budX - dir * 2, budY + 4, budX, budY),
          strokeWidth: 0.9,
          level: 'tendril',
          strong: false,
          delay: 0.24,
        });
        joints.push({ id: `${side}-single-bud-dot`, x: budX, y: budY, r: 1.35, kind: 'bud', strong: false, delay: 0.34 });
        return;
      }

      // 2 or 3 nodes on this side -> real trunk + fork + tapering branches!
      const avgEndX = resolved.reduce((s, r) => s + r.pt.x, 0) / resolved.length;
      const distX = Math.abs(avgEndX - anchorX);
      const forkDist = Math.max(10, Math.min(20, distX * 0.36));
      const forkX = anchorX + dir * forkDist;
      const forkY = anchorY + (side === 'left' ? -1 : -4);

      // Trunk from headset to main fork
      segments.push({
        id: `${side}-trunk`,
        d: buildCurve(
          anchorX,
          anchorY,
          anchorX + dir * (forkDist * 0.42),
          anchorY - 2,
          anchorX + dir * (forkDist * 0.72),
          forkY + 2,
          forkX,
          forkY
        ),
        strokeWidth: hasStrong ? 2.45 : 2.1,
        level: 'trunk',
        strong: hasStrong,
        delay: side === 'left' ? 0 : 0.05,
        animatedFlow: true,
      });
      joints.push({ id: `${side}-head`, x: anchorX, y: anchorY, r: 2.5, kind: 'head', strong: hasStrong, delay: 0 });
      joints.push({ id: `${side}-fork`, x: forkX, y: forkY, r: 2.1, kind: 'fork', strong: hasStrong, delay: 0.14 });

      if (resolved.length === 2) {
        const [top, low] = resolved;
        // Upper curved bough
        const topStrong = top.item.priority === 'high';
        segments.push({
          id: `${side}-b2-top`,
          d: buildCurve(
            forkX,
            forkY,
            forkX + (top.pt.x - forkX) * 0.35,
            forkY - 12,
            forkX + (top.pt.x - forkX) * 0.7,
            top.pt.y + 3,
            top.pt.x,
            top.pt.y
          ),
          strokeWidth: widthForTier(top.item.sizeTier, topStrong),
          level: 'branch',
          strong: topStrong,
          delay: 0.14,
          animatedFlow: topStrong || top.item.sizeTier === 'lg',
        });
        joints.push({ id: `${side}-tip-t`, x: top.pt.x, y: top.pt.y, r: topStrong ? 2.7 : 2.2, kind: 'tip', strong: topStrong, delay: 0.32 });

        // Lower curved limb
        const lowStrong = low.item.priority === 'high';
        segments.push({
          id: `${side}-b2-low`,
          d: buildCurve(
            forkX,
            forkY,
            forkX + (low.pt.x - forkX) * 0.32,
            forkY + 12,
            forkX + (low.pt.x - forkX) * 0.68,
            low.pt.y - 2,
            low.pt.x,
            low.pt.y
          ),
          strokeWidth: widthForTier(low.item.sizeTier, lowStrong),
          level: 'twig',
          strong: lowStrong,
          delay: 0.18,
          animatedFlow: lowStrong,
        });
        joints.push({ id: `${side}-tip-l`, x: low.pt.x, y: low.pt.y, r: lowStrong ? 2.5 : 2.0, kind: 'tip', strong: lowStrong, delay: 0.36 });

        // Small organic bud sprout from main fork
        const budX = forkX + dir * 2;
        const budY = Math.max(4, forkY - 16);
        segments.push({
          id: `${side}-b2-bud`,
          d: buildCurve(forkX, forkY, forkX - dir * 2, forkY - 7, budX - dir * 1, budY + 4, budX, budY),
          strokeWidth: 0.9,
          level: 'tendril',
          strong: false,
          delay: 0.28,
        });
        joints.push({ id: `${side}-b2-bud-dot`, x: budX, y: budY, r: 1.35, kind: 'bud', strong: false, delay: 0.38 });
        return;
      }

      // 3 nodes: Top bough (sub-fork) + Middle limb + Lower sub-twig sprouting off middle limb
      const [top, mid, low] = resolved;

      // Top crown bough
      const topStrong = top.item.priority === 'high';
      const subForkX = forkX + dir * Math.max(4, Math.min(9, Math.abs(top.pt.x - forkX) * 0.24));
      const subForkY = Math.max(top.pt.y + 8, forkY - 9);
      segments.push({
        id: `${side}-top-stem`,
        d: buildCurve(forkX, forkY, forkX + dir * 2, forkY - 4, subForkX - dir * 1, subForkY + 2, subForkX, subForkY),
        strokeWidth: topStrong ? 2.0 : 1.6,
        level: 'branch',
        strong: topStrong,
        delay: 0.14,
      });
      joints.push({ id: `${side}-top-joint`, x: subForkX, y: subForkY, r: 1.6, kind: 'fork', strong: topStrong, delay: 0.2 });
      segments.push({
        id: `${side}-top-twig`,
        d: buildCurve(
          subForkX,
          subForkY,
          subForkX + (top.pt.x - subForkX) * 0.32,
          subForkY - 10,
          subForkX + (top.pt.x - subForkX) * 0.68,
          top.pt.y + 3,
          top.pt.x,
          top.pt.y
        ),
        strokeWidth: widthForTier(top.item.sizeTier, topStrong),
        level: top.item.sizeTier === 'lg' ? 'branch' : 'twig',
        strong: topStrong,
        delay: 0.2,
        animatedFlow: topStrong || top.item.sizeTier === 'lg',
      });
      joints.push({ id: `${side}-tip-top`, x: top.pt.x, y: top.pt.y, r: topStrong ? 2.7 : 2.1, kind: 'tip', strong: topStrong, delay: 0.34 });

      // Crown tendril sprout
      const tBudX = subForkX + dir * 3;
      const tBudY = Math.max(3, subForkY - 15);
      segments.push({
        id: `${side}-bud-top`,
        d: buildCurve(subForkX, subForkY, subForkX - dir * 1.5, subForkY - 6, tBudX - dir * 2, tBudY + 3, tBudX, tBudY),
        strokeWidth: 0.9,
        level: 'tendril',
        strong: false,
        delay: 0.3,
      });
      joints.push({ id: `${side}-bud-top-dot`, x: tBudX, y: tBudY, r: 1.35, kind: 'bud', strong: false, delay: 0.4 });

      // Middle limb
      const midStrong = mid.item.priority === 'high';
      const midSpanX = mid.pt.x - forkX;
      const midSpanY = mid.pt.y - forkY;
      segments.push({
        id: `${side}-mid-limb`,
        d: buildCurve(
          forkX,
          forkY,
          forkX + midSpanX * 0.35,
          forkY + midSpanY * 0.2 + 3,
          forkX + midSpanX * 0.68,
          mid.pt.y - 2,
          mid.pt.x,
          mid.pt.y
        ),
        strokeWidth: widthForTier(mid.item.sizeTier, midStrong),
        level: mid.item.sizeTier === 'lg' ? 'branch' : 'twig',
        strong: midStrong,
        delay: 0.16,
        animatedFlow: midStrong || mid.item.sizeTier === 'lg',
      });
      joints.push({ id: `${side}-tip-mid`, x: mid.pt.x, y: mid.pt.y, r: midStrong ? 2.7 : 2.2, kind: 'tip', strong: midStrong, delay: 0.32 });

      // Lower sub-twig sprouting off the middle limb
      const lowStrong = low.item.priority === 'high';
      const originX = forkX + midSpanX * 0.22;
      const originY = forkY + midSpanY * 0.26 + 3;
      const kneeX = originX + dir * Math.max(4, Math.min(9, Math.abs(low.pt.x - originX) * 0.28));
      const kneeY = originY + (low.pt.y - originY) * 0.56;
      segments.push({
        id: `${side}-low-stem`,
        d: buildCurve(originX, originY, originX + dir * 2, originY + (kneeY - originY) * 0.5, kneeX - dir * 1.5, kneeY - 3, kneeX, kneeY),
        strokeWidth: 1.35,
        level: 'twig',
        strong: lowStrong,
        delay: 0.22,
      });
      joints.push({ id: `${side}-low-joint`, x: kneeX, y: kneeY, r: 1.45, kind: 'fork', strong: lowStrong, delay: 0.28 });
      segments.push({
        id: `${side}-low-twig`,
        d: buildCurve(
          kneeX,
          kneeY,
          kneeX + (low.pt.x - kneeX) * 0.34,
          kneeY + 8,
          kneeX + (low.pt.x - kneeX) * 0.72,
          low.pt.y - 1,
          low.pt.x,
          low.pt.y
        ),
        strokeWidth: widthForTier(low.item.sizeTier, lowStrong),
        level: 'twig',
        strong: lowStrong,
        delay: 0.28,
        animatedFlow: lowStrong,
      });
      joints.push({ id: `${side}-tip-low`, x: low.pt.x, y: low.pt.y, r: lowStrong ? 2.3 : 1.9, kind: 'tip', strong: lowStrong, delay: 0.4 });

      // Lower decorative tendril
      const lBudX = kneeX - dir * 2.5;
      const lBudY = Math.min(cRect.height - 3, kneeY + 13);
      segments.push({
        id: `${side}-bud-low`,
        d: buildCurve(kneeX, kneeY, kneeX + dir * 1, kneeY + 5, lBudX + dir * 2, lBudY - 3, lBudX, lBudY),
        strokeWidth: 0.85,
        level: 'tendril',
        strong: false,
        delay: 0.36,
      });
      joints.push({ id: `${side}-bud-low-dot`, x: lBudX, y: lBudY, r: 1.25, kind: 'bud', strong: false, delay: 0.46 });
    };

    buildSideBranchGroup('left', layout.left);
    buildSideBranchGroup('right', layout.right);

    // Optional Top Crown Branch (for 5-branch or 7-branch organic tree layouts!)
    if (layout.crown) {
      const pt = getEndPoint(layout.crown.id, 'crown');
      if (pt) {
        const strong = layout.crown.priority === 'high';
        const crownAnchorX = aLeft + aRect.width * 0.5;
        const crownAnchorY = aTop + aRect.height * 0.08;
        segments.push({
          id: 'crown-stem',
          d: buildCurve(
            crownAnchorX,
            crownAnchorY,
            crownAnchorX - 4,
            (crownAnchorY + pt.y) * 0.55,
            pt.x + 3,
            (crownAnchorY + pt.y) * 0.42,
            pt.x,
            pt.y
          ),
          strokeWidth: strong ? 2.05 : 1.65,
          level: 'trunk',
          strong,
          delay: 0.08,
          animatedFlow: true,
        });
        joints.push({
          id: 'crown-head',
          x: crownAnchorX,
          y: crownAnchorY,
          r: 2.3,
          kind: 'head',
          strong,
          delay: 0.08,
        });
        joints.push({
          id: 'crown-tip',
          x: pt.x,
          y: pt.y,
          r: strong ? 2.7 : 2.2,
          kind: 'tip',
          strong,
          delay: 0.28,
        });
      }
    }

    setSvgSize({ w: Math.round(cRect.width), h: Math.round(cRect.height) });
    setTree({ segments, joints });
  }, [layout]);

  useEffect(() => {
    const raf = requestAnimationFrame(recalcTree);
    const t1 = window.setTimeout(recalcTree, 90);
    const t2 = window.setTimeout(recalcTree, 300);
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
  }, [recalcTree, isOpen, activeNodes]);

  const handleNodeClick = useCallback(
    (item: RecommendationCandidate) => {
      if (disabled) return;
      onSelectCommand(item.query);
    },
    [disabled, onSelectCommand]
  );

  const renderNode = (
    item: RecommendationCandidate,
    side: 'left' | 'right' | 'crown',
    wrapperClassName = ''
  ) => {
    const isPrimary = item.priority === 'high';
    const sizeClasses = getSizeClasses(item.sizeTier, isPrimary);
    const alignClass =
      side === 'left' ? 'justify-end' : side === 'right' ? 'justify-start' : 'justify-center';

    return (
      <div key={item.id} className={`flex ${alignClass} ${wrapperClassName} min-w-0`}>
        <motion.button
          ref={(el) => {
            nodeRefs.current.set(item.id, el);
          }}
          type="button"
          disabled={disabled}
          onClick={() => handleNodeClick(item)}
          title={item.query}
          initial={{ opacity: 0, scale: 0.86, x: side === 'left' ? 8 : side === 'right' ? -8 : 0, y: side === 'crown' ? 8 : 0 }}
          animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
          exit={{ opacity: 0, scale: 0.86 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className={`group relative w-fit max-w-full font-sans text-center leading-[1.22] whitespace-normal break-words transition-[colors,shadow,transform] duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed enabled:active:scale-[0.95] flex items-center justify-center gap-1.5 border ${sizeClasses} ${
            isPrimary
              ? 'bg-[#fff9f5] dark:bg-[#231914] border-[#ea580c]/45 dark:border-[#fb923c]/45 text-[#131722] dark:text-[#f5f5f5] enabled:hover:border-[#ea580c] dark:enabled:hover:border-[#fb923c] shadow-[0_3px_14px_rgba(234,88,12,0.12)]'
              : item.sizeTier === 'lg'
              ? 'bg-[#ffffff] dark:bg-[#1f232c] border-black/[0.12] dark:border-white/[0.15] text-[#131722] dark:text-[#f0f0f0] enabled:hover:text-[#ea580c] dark:enabled:hover:text-[#fb923c] enabled:hover:border-[#ea580c]/50 shadow-[0_2px_10px_rgba(0,0,0,0.04)]'
              : 'bg-[#ffffff]/95 dark:bg-[#1b1f27]/95 border-black/[0.08] dark:border-white/[0.1] text-[#333742] dark:text-[#d4d7dd] enabled:hover:text-[#ea580c] dark:enabled:hover:text-[#fb923c] enabled:hover:border-[#ea580c]/40 shadow-[0_1px_6px_rgba(0,0,0,0.03)]'
          }`}
        >
          {isPrimary && (
            <span
              aria-hidden="true"
              className="w-1.5 h-1.5 rounded-full bg-[#ea580c] dark:bg-[#fb923c] shrink-0 mfx-mindmap-pulse-dot"
            />
          )}
          <span className="min-w-0 whitespace-normal break-words">{item.label}</span>
        </motion.button>
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      aria-label={`Rekomendasi Mind Map AI untuk ${symbolDisplay}`}
      className="relative z-10 w-full max-w-[600px] mx-auto shrink-0 select-none py-1"
    >
      {/* Dynamic Multi-Level Organic Tree Branches (supports 1 to 7 recommendations) */}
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
              ? 'rgba(234, 88, 12, 0.54)'
              : seg.level === 'trunk'
              ? 'rgba(120, 113, 108, 0.48)'
              : seg.level === 'branch'
              ? 'rgba(148, 163, 184, 0.48)'
              : seg.level === 'twig'
              ? 'rgba(148, 163, 184, 0.38)'
              : 'rgba(234, 88, 12, 0.30)';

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
                    stroke={seg.strong ? '#ea580c' : 'rgba(234, 88, 12, 0.58)'}
                    strokeWidth={Math.max(1.1, seg.strokeWidth * 0.76)}
                    strokeLinecap="round"
                    strokeDasharray={seg.level === 'trunk' ? '7 18' : '9 24'}
                    className="mfx-mindmap-flow"
                    style={{ animationDelay: `${seg.delay * 1.4}s` }}
                  />
                )}
              </g>
            );
          })}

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
                    opacity={0.46}
                    className="mfx-mindmap-anchor-ring"
                    style={{
                      transformBox: 'fill-box',
                      transformOrigin: 'center',
                      animationDelay: `${pt.delay}s`,
                    }}
                  />
                  <circle cx={pt.x} cy={pt.y} r={pt.r} fill={pt.strong ? '#ea580c' : '#fb923c'} />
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
                  animate={{ scale: 1, opacity: pt.strong ? 0.9 : 0.7 }}
                  transition={{ duration: 0.24, delay: pt.delay }}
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
                  animate={{ scale: 1, opacity: 0.6 }}
                  transition={{ duration: 0.28, delay: pt.delay }}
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
                transition={{ duration: 0.22, delay: pt.delay }}
              />
            );
          })}
        </svg>
      )}

      {/* Optional Top Crown Recommendation (appears naturally when 5 or 7 recommendations are active) */}
      <AnimatePresence mode="popLayout">
        {layout.crown && (
          <div className="relative z-10 w-full flex justify-center -mb-1 sm:-mb-2 px-6 pointer-events-none">
            <div className="pointer-events-auto max-w-[200px] sm:max-w-[260px]">
              {renderNode(layout.crown, 'crown')}
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* Hero Orbit Stage: Full-size centered anime assistant with Mind Map branches floating around her head */}
      <div className="relative z-10 w-full flex items-center justify-center min-h-[184px] sm:min-h-[224px]">
        {/* Center: Hero Anime Assistant Character (large & clear, full tap target) */}
        <div ref={avatarStageRef} className="relative z-0 flex items-center justify-center shrink-0">
          {children}
        </div>

        {/* Left Tree Branches Overlay (positioned strictly along the outer left edge beside her head) */}
        {layout.left.length > 0 && (
          <div className="pointer-events-none absolute left-0 top-1 bottom-[14%] sm:bottom-[16%] z-10 flex flex-col justify-center gap-2.5 sm:gap-4 w-[108px] min-[400px]:w-[118px] sm:w-[172px]">
            <AnimatePresence mode="popLayout">
              {layout.left.map((item, idx) =>
                renderNode(
                  item,
                  'left',
                  `pointer-events-auto ${
                    layout.left.length === 3
                      ? idx === 0
                        ? 'pr-0.5 sm:pr-2'
                        : idx === 1
                        ? 'pr-0'
                        : 'pr-1.5 sm:pr-4'
                      : layout.left.length === 2
                      ? idx === 0
                        ? 'pr-0'
                        : 'pr-1.5 sm:pr-3'
                      : ''
                  }`
                )
              )}
            </AnimatePresence>
          </div>
        )}

        {/* Right Tree Branches Overlay (positioned strictly along the outer right edge beside her head) */}
        {layout.right.length > 0 && (
          <div className="pointer-events-none absolute right-0 top-1 bottom-[14%] sm:bottom-[16%] z-10 flex flex-col justify-center gap-2.5 sm:gap-4 w-[108px] min-[400px]:w-[118px] sm:w-[172px]">
            <AnimatePresence mode="popLayout">
              {layout.right.map((item, idx) =>
                renderNode(
                  item,
                  'right',
                  `pointer-events-auto ${
                    layout.right.length === 3
                      ? idx === 0
                        ? 'pl-0.5 sm:pl-2'
                        : idx === 1
                        ? 'pl-1.5 sm:pl-4'
                        : 'pl-1 sm:pl-3'
                      : layout.right.length === 2
                      ? idx === 0
                        ? 'pl-0'
                        : 'pl-1.5 sm:pl-3'
                      : ''
                  }`
                )
              )}
            </AnimatePresence>
          </div>
        )}
      </div>
    </div>
  );
};
