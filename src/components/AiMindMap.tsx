import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { ChatMessage } from '../services/aiChatService';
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
  isPrimary: boolean;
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
        label: 'Batas swing yang bertahan',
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
        label: 'Waktu aman hindari news',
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
  {
    key: 'robot_setup',
    keywords: /\b(robot|bot|bbma|vps|ssh|terminal|metatrader|mt4|mt5|filter\s*hmr|filter\s*spread|filter\s*news|break\s*even|auto[\s-]*trade|setting\s*aplikasi|pengaturan\s*bot)\b/i,
    baseWeight: 6.2,
    recommendations: (sym) => [
      {
        key: 'rec-bot-safe',
        label: 'Setting aman Robot BBMA',
        query: `Rekomendasikan setting aman Robot BBMA Oma Ally untuk ${sym} (lot, SL/TP, Break Even, dan filter)`,
        priority: 'high',
      },
      {
        key: 'rec-bot-filter',
        label: 'Atur 3 Filter Proteksi',
        query: 'Bagaimana cara mengatur Filter News, Filter HMR Broker, dan Filter Spread di menu Robot?',
        priority: 'normal',
      },
      {
        key: 'rec-bot-vps',
        label: 'Panduan VPS 24/7',
        query: 'Bagaimana cara menghubungkan Cloud VPS 24/7 di pengaturan Robot MasterFX?',
        priority: 'low',
      },
    ],
  },
];

const CHIT_CHAT_REGEX =
  /^(halo+|hai+|hi+|hello+|p+|tes+|test|oke+|ok+|okay|siap+|sip+|baik|mantap|keren|bagus|terima\s*kasih|makasih|thanks?|thank\s*you|sama\s*sama|maaf|ganti\s*topik|kita\s*ganti\s*topik|lanjut|ya+|iya+|gak|tidak|nggak|hmm+|oh+|wah+)\b/i;
const PERSONAL_BANTER_REGEX =
  /\b(kangen|sehat|makan|tidur|pacar|cinta|sayang|bosan|ngantuk|lucu|siapa\s*kamu|nama\s*kamu|umur\s*kamu|ganti\s*topik|bisa\s*curhat|apa\s*kabar|lagi\s*apa|gabut|hebat\s*kamu)\b/i;

function isCasualMessage(text: string): boolean {
  const cleaned = text.replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.length < 3) return true;
  if (PERSONAL_BANTER_REGEX.test(cleaned)) return true;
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
  if (total === 1 || index === 0) return 'lg';
  if (priority === 'high' && index < 2) return 'lg';
  if (priority === 'low' && total >= 4) return 'sm';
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
    isPrimary: idx === 0,
    source: 'synthesized',
    sizeTier: assignSizeTier(d.priority, idx, defaults.length),
  }));
}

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

  const topicCount = detectedInSession.size;
  let targetCount = 4;

  if (lastIsCasual && tradingUserCount === 0) {
    targetCount = /\b(siap|ok|oke|baik|makasih|terima\s*kasih)\b/i.test(lastUserMsg) ? 2 : 3;
  } else if (lastIsCasual && casualCount >= 2) {
    targetCount = 3;
  } else if (topicCount === 0) {
    targetCount = 3;
  } else if (topicCount === 1) {
    targetCount = /\b(siap|ok|oke|baik|paham|mengerti)\b/i.test(lastUserMsg) ? 1 : 3;
  } else if (topicCount === 2) {
    targetCount = 5;
  } else if (topicCount === 3) {
    targetCount = 6;
  } else {
    targetCount = 7;
  }

  const rankedPools = [...TOPIC_POOLS]
    .map((pool) => ({
      pool,
      score: (scores.get(pool.key) || 0) + (detectedInSession.has(pool.key) ? 6 : 0) + pool.baseWeight * 0.25,
    }))
    .sort((a, b) => b.score - a.score);

  const picks: Array<{ key: string; label: string; query: string; priority: NodePriority }> = [];
  const usedKeys = new Set<string>();
  const usedLabels = new Set<string>();

  if (lastIsCasual && tradingUserCount === 0) {
    const starterPool = buildStarterRecommendations(sym);
    for (const s of starterPool.slice(0, targetCount)) {
      picks.push({ key: s.key, label: s.label, query: s.query, priority: s.priority });
      usedKeys.add(s.key);
      usedLabels.add(s.label.toLowerCase());
    }
  } else {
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
    // Keep only #1 as primary highlighted pill so the floating constellation looks refined
    priority: idx === 0 ? 'high' : item.priority === 'high' ? 'normal' : item.priority,
    isPrimary: idx === 0,
    source: 'synthesized',
    sizeTier: assignSizeTier(item.priority, idx, arr.length),
  }));
}

function parseAiRecommendationsJson(
  rawText: string,
  recentUserTexts: string[]
): Array<{ label: string; query: string; priority: NodePriority }> | null {
  if (!rawText || typeof rawText !== 'string') return null;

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
  return {
    left: [nodes[2], nodes[1], nodes[5]],
    crown: nodes[0],
    right: [nodes[3], nodes[4], nodes[6]],
  };
}

function getSizeClasses(tier: NodeSizeTier, isPrimary: boolean): string {
  if (isPrimary) {
    return 'px-3 sm:px-3.5 py-1.5 sm:py-2 text-[9.5px] sm:text-[11px] font-semibold rounded-2xl';
  }
  if (tier === 'lg') {
    return 'px-2.5 sm:px-3 py-1.5 text-[9.5px] sm:text-[10.5px] font-semibold rounded-2xl';
  }
  if (tier === 'md') {
    return 'px-2.5 sm:px-3 py-1 sm:py-1.5 text-[8.5px] sm:text-[10px] font-medium rounded-xl';
  }
  return 'px-2 sm:px-2.5 py-1 text-[8px] sm:text-[9.5px] font-medium rounded-xl';
}

const FLOAT_CLASSES = [
  'mfx-mindmap-float-a',
  'mfx-mindmap-float-b',
  'mfx-mindmap-float-c',
  'mfx-mindmap-float-d',
] as const;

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
 * Floating Adaptive AI Recommendations around the hero anime assistant.
 * Clean line-free constellation: new options emerge from far behind the assistant
 * into the foreground, then gently bob up and down smoothly.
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
  const [statsTick, setStatsTick] = useState<number>(0);
  const [aiRecsState, setAiRecsState] = useState<{
    fingerprint: string;
    items: RecommendationCandidate[];
  } | null>(null);

  useEffect(() => {
    setStatsTick((t) => t + 1);
  }, [updateNonce, symbolDisplay]);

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

  const synthesizedNodes = useMemo(
    () => synthesizeRecommendations(completedMessages, symbolDisplay),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [completedMessages, symbolDisplay, statsTick]
  );

  useEffect(() => {
    if (!isOpen || disabled) return;
    if (completedMessages.length < 2) {
      setAiRecsState(null);
      return;
    }

    const lastAssistant = [...completedMessages].reverse().find((m) => m.role === 'assistant');
    if (!lastAssistant) return;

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
          isPrimary: idx === 0,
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

        const active = aiConfigService.getActiveProviderAndModel();
        if (!active.connected) return;

        const timeoutId = window.setTimeout(() => controller.abort(), AI_FETCH_TIMEOUT_MS);
        const resp = await fetch('/api/ai/chat', {
          method: 'POST',
          credentials: 'include',
          headers: aiConfigService.getRequestHeaders({ 'X-MasterFX-AI-Provider': active.provider }),
          body: JSON.stringify({
            prompt,
            symbol: symbolDisplay,
            userMessage: `mindmap_recs_${completedMessages.length}`,
            analysisType: 'mindmap',
            aiProvider: active.provider,
            xemaruxModel: active.provider === 'xemarux' ? active.model : undefined,
            zrouterModel: active.provider === 'zrouter' ? active.model : undefined,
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
            isPrimary: idx === 0,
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
    floatIdx: number,
    wrapperClassName = ''
  ) => {
    const sizeClasses = getSizeClasses(item.sizeTier, item.isPrimary);
    const alignClass =
      side === 'left' ? 'justify-end' : side === 'right' ? 'justify-start' : 'justify-center';
    const floatClass = FLOAT_CLASSES[floatIdx % FLOAT_CLASSES.length];

    // Deep-background -> foreground emergence vector pulled from behind the anime assistant
    const originX = side === 'left' ? 78 : side === 'right' ? -78 : 0;
    const originY = side === 'crown' ? 74 : 18 + (floatIdx % 2 === 0 ? -8 : 10);
    const exitX = side === 'left' ? 48 : side === 'right' ? -48 : 0;
    const exitY = side === 'crown' ? 42 : 10;

    return (
      <div
        key={item.id}
        className={`flex ${alignClass} ${wrapperClassName} min-w-0`}
        style={{ perspective: '900px' }}
      >
        <motion.div
          initial={{
            opacity: 0,
            scale: 0.22,
            x: originX,
            y: originY,
            zIndex: 1,
            filter: 'blur(8px)',
          }}
          animate={{
            opacity: 1,
            scale: 1,
            x: 0,
            y: 0,
            zIndex: 12,
            filter: 'blur(0px)',
          }}
          exit={{
            opacity: 0,
            scale: 0.34,
            x: exitX,
            y: exitY,
            zIndex: 1,
            filter: 'blur(5px)',
            transition: { duration: 0.34, ease: [0.4, 0, 1, 1] },
          }}
          transition={{
            duration: 0.72,
            delay: Math.min(0.36, floatIdx * 0.065),
            ease: [0.16, 1, 0.3, 1],
            filter: { duration: 0.56, delay: Math.min(0.36, floatIdx * 0.065) },
            zIndex: { delay: Math.min(0.36, floatIdx * 0.065) + 0.14 },
          }}
          className="relative max-w-full"
        >
          {/* Continuous GPU-composited smooth up/down float wrapper */}
          <div
            className={floatClass}
            style={{ animationDelay: `${-(floatIdx * 1.15)}s` }}
          >
            <button
              type="button"
              disabled={disabled}
              onClick={() => handleNodeClick(item)}
              title={item.query}
              className={`group relative w-fit max-w-full font-sans text-center leading-[1.24] whitespace-normal break-words transition-[colors,shadow,transform,border-color] duration-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed enabled:hover:scale-[1.04] enabled:active:scale-[0.94] flex items-center justify-center gap-1.5 border backdrop-blur-md ${sizeClasses} ${
                item.isPrimary
                  ? 'bg-[#fff9f5]/95 dark:bg-[#231914]/95 border-[#ea580c]/45 dark:border-[#fb923c]/45 text-[#131722] dark:text-[#f5f5f5] enabled:hover:border-[#ea580c] dark:enabled:hover:border-[#fb923c] shadow-[0_8px_24px_rgba(234,88,12,0.14)]'
                  : 'bg-[#ffffff]/92 dark:bg-[#1c2029]/92 border-black/[0.08] dark:border-white/[0.11] text-[#222631] dark:text-[#e5e7eb] enabled:hover:text-[#ea580c] dark:enabled:hover:text-[#fb923c] enabled:hover:border-[#ea580c]/40 shadow-[0_6px_20px_rgba(15,23,42,0.06)] dark:shadow-[0_6px_20px_rgba(0,0,0,0.3)]'
              }`}
            >
              {item.isPrimary && (
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full bg-[#ea580c] dark:bg-[#fb923c] shrink-0 mfx-mindmap-pulse-dot"
                />
              )}
              <span className="min-w-0 whitespace-normal break-words">{item.label}</span>
            </button>
          </div>
        </motion.div>
      </div>
    );
  };

  return (
    <div
      aria-label={`Rekomendasi AI untuk ${symbolDisplay}`}
      className="relative z-10 w-full max-w-[600px] mx-auto shrink-0 select-none py-1"
    >
      {/* Optional Top Crown Recommendation (appears smoothly from behind the head when 5 or 7 items are active) */}
      <AnimatePresence initial={false}>
        {layout.crown && (
          <div
            key={layout.crown.id}
            className="relative w-full flex justify-center -mb-1 sm:-mb-2 px-6 pointer-events-none"
          >
            <div className="pointer-events-auto max-w-[210px] sm:max-w-[270px]">
              {renderNode(layout.crown, 'crown', 0)}
            </div>
          </div>
        )}
      </AnimatePresence>

      {/* Hero Floating Constellation Stage (No branch lines — pure depth-animated floating chips around the anime assistant) */}
      <div className="relative w-full flex items-center justify-center min-h-[188px] sm:min-h-[228px]">
        {/* Center: Hero Anime Assistant Character */}
        <div className="relative z-[5] flex items-center justify-center shrink-0">
          {children}
        </div>

        {/* Left Floating Recommendations */}
        {layout.left.length > 0 && (
          <div className="pointer-events-none absolute left-0 top-1 bottom-[14%] sm:bottom-[16%] flex flex-col justify-center gap-3 sm:gap-4.5 w-[112px] min-[400px]:w-[124px] sm:w-[178px]">
            <AnimatePresence initial={false}>
              {layout.left.map((item, idx) =>
                renderNode(
                  item,
                  'left',
                  idx + 1,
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

        {/* Right Floating Recommendations */}
        {layout.right.length > 0 && (
          <div className="pointer-events-none absolute right-0 top-1 bottom-[14%] sm:bottom-[16%] flex flex-col justify-center gap-3 sm:gap-4.5 w-[112px] min-[400px]:w-[124px] sm:w-[178px]">
            <AnimatePresence initial={false}>
              {layout.right.map((item, idx) =>
                renderNode(
                  item,
                  'right',
                  idx + 4,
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
