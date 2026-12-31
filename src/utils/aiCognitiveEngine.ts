/**
 * MasterFX Professional AI Cognitive Engine (Pure TypeScript — Browser, Node, Worker safe)
 * Implements ChatGPT-class Thinking + Deep Research + Agentic AI + Hybrid RAG.
 */

import type {
  AiAgentToolStep,
  AiCitationSource,
  AiCognitiveMode,
} from '../types/aiTrace';
import type { AiIntentClassification } from './aiStructuredSchemas';
import type { Candle, EconomicEvent, NewsArticleSummary, SmcCalculatedOutput } from '../types';

export type ResolvedCognitiveMode = Exclude<AiCognitiveMode, 'auto'>;

export interface CognitiveModeOption {
  id: AiCognitiveMode;
  label: string;
  shortLabel: string;
  description: string;
  effort?: 'low' | 'medium' | 'high';
}

export const AI_COGNITIVE_MODE_OPTIONS: CognitiveModeOption[] = [
  {
    id: 'auto',
    label: 'Auto',
    shortLabel: 'Auto',
    description: 'Pilih mode otomatis sesuai kompleksitas pertanyaan',
  },
  {
    id: 'fast',
    label: 'Cepat',
    shortLabel: 'Cepat',
    description: 'Jawaban instan ringkas tanpa penalaran panjang',
    effort: 'low',
  },
  {
    id: 'thinking',
    label: 'Thinking',
    shortLabel: 'Think',
    description: 'Penalaran mendalam multi-langkah & evaluasi mandiri',
    effort: 'high',
  },
  {
    id: 'research',
    label: 'Deep Research',
    shortLabel: 'Riset',
    description: 'Riset lintas sumber (Chart, Berita, Kalender, Jurnal, RAG) dengan sitasi',
    effort: 'high',
  },
  {
    id: 'agent',
    label: 'Agentic AI',
    shortLabel: 'Agent',
    description: 'Planner → Tool Executor → Critic/Verifier berbasis alat analisis nyata',
    effort: 'high',
  },
];

export interface CognitiveRagDocument {
  id: string;
  kind: AiCitationSource['kind'];
  title: string;
  text: string;
  tags?: string[];
  ref?: string;
  recencyWeight?: number; // 0..1
}

export interface AgenticJournalTrade {
  symbol?: string;
  side?: string;
  profit?: number;
  lots?: number;
  closedAt?: number | string;
  status?: string;
}

export interface CognitiveRunInput {
  query: string;
  requestedMode: AiCognitiveMode;
  classification: AiIntentClassification;
  symbolCode: string;
  granularitySec: number;
  livePrice: number;
  candles: Candle[];
  smcData?: SmcCalculatedOutput | null;
  newsHeadlines?: NewsArticleSummary[];
  upcomingEvents?: EconomicEvent[];
  journalBalance?: number;
  journalEquity?: number;
  journalOpenCount?: number;
  journalClosedTrades?: AgenticJournalTrade[];
  recentMessages?: Array<{ role: string; content: string }>;
  externalAstSources?: AiCitationSource[];
}

export interface CognitiveResearchOutput {
  resolvedMode: ResolvedCognitiveMode;
  reasoningEffort: 'low' | 'medium' | 'high';
  ragSources: AiCitationSource[];
  agentSteps: AiAgentToolStep[];
  evidenceSummary: string;
  conflicts: string[];
  confluences: string[];
  promptBlock: string;
  toolFacts: Record<string, unknown>;
}

/**
 * Curated MasterFX Domain Playbook for Hybrid RAG retrieval.
 * Concise, actionable, grounded in institutional SMC/ICT/Macro/Risk principles.
 */
const MASTERFX_PLAYBOOK_DOCS: CognitiveRagDocument[] = [
  {
    id: 'kb-smc-structure',
    kind: 'playbook',
    title: 'SMC: BOS vs CHoCH & Bias Struktur',
    tags: ['bos', 'choch', 'smc', 'struktur', 'trend', 'tren', 'swing', 'bullish', 'bearish'],
    text: 'BOS (Break of Structure) adalah penembusan swing high/low searah tren utama dengan close body valid, menandakan kelanjutan tren. CHoCH (Change of Character) adalah penembusan swing pengaman terakhir berlawanan arah tren, menjadi sinyal awal transisi arah. Jangan menganggap sumbu (wick sweep) sebagai BOS valid sebelum ada candle close melewati struktur.',
  },
  {
    id: 'kb-ob-fvg',
    kind: 'playbook',
    title: 'Order Block (OB), FVG & Inversion FVG (iFVG)',
    tags: ['ob', 'order', 'block', 'fvg', 'ifvg', 'imbalance', 'zona', 'demand', 'supply', 'entry'],
    text: 'Order Block valid adalah candle berlawanan arah terakhir sebelum pergerakan impulsif (displacement) yang meninggalkan FVG dan menembus struktur (BOS/CHoCH). FVG terisi penuh dan ditembus dengan displacement berbalik fungsi menjadi iFVG (Inversion FVG). Prioritaskan OB/FVG yang masih fresh (belum termitigasi), berada di area Discount untuk Buy atau Premium untuk Sell.',
  },
  {
    id: 'kb-liquidity-pd',
    kind: 'playbook',
    title: 'Likuiditas (BSL/SSL), EQH/EQL & Premium/Discount',
    tags: ['likuiditas', 'liquidity', 'bsl', 'ssl', 'eqh', 'eql', 'sweep', 'premium', 'discount', 'eq', '50%'],
    text: 'Equal Highs (EQH) dan Equal Lows (EQL) menyimpan tumpukan stop order (BSL di atas high, SSL di bawah low). Setup probabilitas tinggi terjadi setelah Liquidity Sweep diikuti displacement dan CHoCH di LTF. Ukur Equilibrium 50% dari active dealing range: zona di atas 50% adalah Premium (fokus distribusi/Sell), di bawah 50% adalah Discount (fokus akumulasi/Buy).',
  },
  {
    id: 'kb-mtf-confluence',
    kind: 'playbook',
    title: 'Konfluensi Multi-Timeframe (HTF → MTF → LTF)',
    tags: ['mtf', 'htf', 'ltf', 'timeframe', 'konfluensi', 'confluence', 'h1', 'h4', 'd1', 'm15', 'm5', 'm1'],
    text: 'Gunakan HTF (H4/D1) untuk arah bias dan batas likuiditas utama, MTF (M15/H1) untuk zona POI (OB/FVG/SnR), dan LTF (M1/M5) untuk konfirmasi eksekusi (sweep + CHoCH + displacement). Jika bias HTF berlawanan dengan LTF, perlakukan setup LTF sebagai counter-trend dengan target lebih pendek dan risiko lebih kecil.',
  },
  {
    id: 'kb-xauusd-macro',
    kind: 'playbook',
    title: 'Fundamental XAUUSD (Gold): DXY, Yield US10Y & The Fed',
    tags: ['xau', 'xauusd', 'gold', 'emas', 'dxy', 'usd', 'yield', 'fed', 'fomc', 'cpi', 'nfp', 'inflasi', 'suku', 'bunga'],
    text: 'Emas (XAUUSD) cenderung berkorelasi negatif terhadap DXY (indeks dolar AS) dan imbal hasil obligasi US10Y riil. Data AS lebih kuat dari konsensus (NFP tinggi, CPI panas, hawkish Fed) umumnya menekan XAUUSD turun; data lemah/dovish atau ketegangan geopolitik mendorong XAUUSD naik. Hindari membuka posisi besar tepat 5-15 menit sebelum rilis high-impact tanpa buffer volatilitas.',
  },
  {
    id: 'kb-risk-management',
    kind: 'playbook',
    title: 'Manajemen Risiko, R:R & Position Sizing',
    tags: ['risiko', 'risk', 'rr', 'reward', 'sl', 'tp', 'stop', 'loss', 'lot', 'margin', 'drawdown', 'sizing', 'equity', 'balance'],
    text: 'Risiko ideal per transaksi adalah 0.5%–1.5% dari equity akun. Letakkan Stop Loss (SL) di luar titik invalidasi struktur (bukan angka acak) ditambah buffer spread/ATR. Targetkan minimal Risk:Reward 1:2 untuk swing atau 1:1.5 dengan winrate stabil untuk scalping. Jika mengalami 2-3 loss beruntun, turunkan lot menjadi setengah dan evaluasi apakah kondisi pasar sedang choppy atau news-driven.',
  },
  {
    id: 'kb-journal-review',
    kind: 'playbook',
    title: 'Audit Jurnal Trading & Perbaikan Performa',
    tags: ['jurnal', 'journal', 'winrate', 'profit', 'factor', 'evaluasi', 'performa', 'kesalahan', 'psikologi', 'overtrade'],
    text: 'Gunakan Profit Factor (gross profit / gross loss), expectancy per trade, dan rasio avg win vs avg loss untuk menilai kualitas sistem, bukan hanya winrate. Perhatikan pola kesalahan berulang seperti entry sebelum konfirmasi, menggeser SL menjauh, overtrading pasca loss (revenge trade), atau trading di sesi likuiditas rendah.',
  },
  {
    id: 'kb-chart-drawing',
    kind: 'playbook',
    title: 'Disiplin Mapping & Anotasi Chart Presisi',
    tags: ['gambar', 'mapping', 'plot', 'marking', 'zona', 'box', 'garis', 'label', 'chart', 'tumpuk'],
    text: 'Saat memetakan chart, selalu kaitkan anchor waktu (time1/bar1) ke candle struktur asli, bukan titik melayang. Bedakan warna Demand/Bullish vs Supply/Bearish secara konsisten, jaga label singkat dan jelas tanpa menumpuk, batasi maksimal zona paling relevan (fresh/terdekat), dan sertakan level invalidasi (SL) serta target likuiditas (TP).',
  },
  {
    id: 'kb-engineering-discipline',
    kind: 'playbook',
    title: 'Rekayasa Kode Aman: Planner → Executor → Reviewer',
    tags: ['kode', 'code', 'bug', 'error', 'fix', 'api', 'server', 'typescript', 'build', 'refactor', 'arsitektur', 'ast'],
    text: 'Setiap perubahan kode profesional wajib memetakan file terdampak dan dependensi (blast radius) sebelum menulis perubahan, menjaga kompatibilitas antara frontend Vite, backend Node Express, dan Cloudflare Workers, memvalidasi seluruh input di sisi server, menyembunyikan rahasia/API key dari client, lalu memverifikasi hasil dengan tsc --noEmit dan npm run build.',
  },
];

const SYNONYM_MAP: Record<string, string[]> = {
  emas: ['xauusd', 'gold', 'xau'],
  gold: ['xauusd', 'emas', 'xau'],
  xau: ['xauusd', 'gold', 'emas'],
  beli: ['buy', 'long', 'demand', 'discount'],
  buy: ['beli', 'long', 'demand', 'discount'],
  jual: ['sell', 'short', 'supply', 'premium'],
  sell: ['jual', 'short', 'supply', 'premium'],
  berita: ['news', 'macro', 'fundamental', 'kalender', 'nfp', 'cpi', 'fomc'],
  news: ['berita', 'macro', 'fundamental', 'kalender'],
  risiko: ['risk', 'rr', 'sl', 'lot', 'drawdown', 'sizing'],
  risk: ['risiko', 'rr', 'sl', 'lot', 'drawdown'],
  jurnal: ['journal', 'winrate', 'pnl', 'profit', 'performa'],
  tren: ['trend', 'bos', 'choch', 'struktur', 'bias'],
  analisa: ['analisis', 'mapping', 'smc', 'struktur', 'setup'],
  analisis: ['analisa', 'mapping', 'smc', 'struktur', 'setup'],
  riset: ['research', 'bukti', 'sumber', 'konfluensi', 'fundamental'],
  bug: ['error', 'fix', 'kode', 'debug', 'server'],
  error: ['bug', 'fix', 'kode', 'debug'],
};

const STOP_WORDS = new Set([
  'yang', 'dan', 'atau', 'di', 'ke', 'dari', 'untuk', 'pada', 'dengan', 'ini', 'itu',
  'adalah', 'agar', 'buat', 'cek', 'tolong', 'bisa', 'apa', 'bagaimana', 'kenapa',
  'dong', 'sih', 'kak', 'master', 'saya', 'aku', 'kita', 'kamu', 'the', 'and', 'for',
  'with', 'from', 'that', 'this', 'how', 'why', 'what', 'can', 'will', 'are', 'is',
]);

function normalizeText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9%._:/+-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(raw: string, expandSynonyms = false): string[] {
  const base = normalizeText(raw)
    .split(' ')
    .map((t) => t.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, ''))
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));

  if (!expandSynonyms) return Array.from(new Set(base)).slice(0, 48);

  const expanded = new Set<string>(base);
  for (const t of base) {
    const syns = SYNONYM_MAP[t];
    if (syns) {
      for (const s of syns) expanded.add(s);
    }
  }
  return Array.from(expanded).slice(0, 64);
}

function buildTrigramVector(text: string): Map<string, number> {
  const clean = normalizeText(text).replace(/\s+/g, ' ');
  const vec = new Map<string, number>();
  if (clean.length < 3) return vec;
  const maxLen = Math.min(clean.length - 2, 320);
  for (let i = 0; i < maxLen; i++) {
    const g = clean.slice(i, i + 3);
    vec.set(g, (vec.get(g) || 0) + 1);
  }
  return vec;
}

function cosineSimilarity(a: Map<string, number>, b: Map<string, number>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [k, v] of a.entries()) {
    normA += v * v;
    const bv = b.get(k);
    if (bv) dot += v * bv;
  }
  for (const v of b.values()) {
    normB += v * v;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Determines the effective cognitive mode based on user selection and prompt intent.
 */
export function resolveCognitiveMode(
  requested: AiCognitiveMode | undefined,
  query: string,
  classification: AiIntentClassification
): ResolvedCognitiveMode {
  const mode = requested || 'auto';
  if (mode !== 'auto') return mode;

  const q = String(query || '').toLowerCase();
  if (/\b(?:deep\s*research|riset\s*mendalam|riset\s*lengkap|investigasi|bandingkan\s+secara\s+lengkap|laporan\s+riset)\b/.test(q)) {
    return 'research';
  }
  if (/\b(?:agent|agentic|audit\s+lengkap|cek\s+menyeluruh|rencana\s+eksekusi|planner|reviewer|root\s+cause)\b/.test(q)) {
    return 'agent';
  }
  if (classification.intent === 'engineering') return 'agent';
  if (classification.intent === 'news_calendar' && classification.complexity !== 'simple') return 'research';
  if (classification.intent === 'chart_draw' || classification.intent === 'chart_analysis') return 'thinking';
  if (classification.complexity === 'complex') return 'thinking';
  if (classification.complexity === 'simple') return 'fast';
  return 'thinking';
}

export function getReasoningEffortForMode(
  mode: ResolvedCognitiveMode,
  complexity: AiIntentClassification['complexity']
): 'low' | 'medium' | 'high' {
  if (mode === 'fast') return 'low';
  if (mode === 'thinking' || mode === 'research' || mode === 'agent') return 'high';
  return complexity === 'complex' ? 'high' : complexity === 'moderate' ? 'medium' : 'low';
}

/**
 * Builds dynamic RAG documents from live app state (news, calendar, journal, chat memory).
 */
export function buildDynamicRagDocuments(input: CognitiveRunInput): CognitiveRagDocument[] {
  const docs: CognitiveRagDocument[] = [...MASTERFX_PLAYBOOK_DOCS];

  // Live news articles
  const news = Array.isArray(input.newsHeadlines) ? input.newsHeadlines.slice(0, 12) : [];
  for (let i = 0; i < news.length; i++) {
    const n = news[i];
    const title = String(n.titleId || n.title || '').trim();
    const preview = String(n.previewId || n.preview || '').trim();
    if (!title) continue;
    docs.push({
      id: `news-${i}`,
      kind: 'news',
      title: title.slice(0, 110),
      text: `${title}. ${preview}`.slice(0, 320),
      tags: ['news', 'berita', 'fundamental', input.symbolCode.toLowerCase()],
      ref: n.source || n.publishedIso || (n.published ? new Date(n.published * 1000).toISOString().slice(0, 10) : 'Berita Pasar'),
      recencyWeight: Math.max(0.2, 1 - i * 0.06),
    });
  }

  // Economic calendar events
  const events = Array.isArray(input.upcomingEvents) ? input.upcomingEvents.slice(0, 20) : [];
  for (let i = 0; i < events.length; i++) {
    const ev = events[i];
    const title = String(ev.title || '').trim();
    if (!title) continue;
    const impact = String(ev.impactLevel || '').toUpperCase();
    const detail = [
      ev.country ? `Negara: ${ev.country}` : '',
      impact ? `Impact: ${impact}` : '',
      ev.actual !== undefined && ev.actual !== null && String(ev.actual) !== '' ? `Aktual: ${ev.actual}` : '',
      ev.forecast !== undefined && ev.forecast !== null && String(ev.forecast) !== '' ? `Forecast: ${ev.forecast}` : '',
      ev.previous !== undefined && ev.previous !== null && String(ev.previous) !== '' ? `Sebelumnya: ${ev.previous}` : '',
    ]
      .filter(Boolean)
      .join(' | ');
    docs.push({
      id: `cal-${i}`,
      kind: 'calendar',
      title: `${ev.country || 'MACRO'}: ${title}`.slice(0, 110),
      text: `${title}. ${detail}`.slice(0, 320),
      tags: ['kalender', 'calendar', 'macro', (ev.country || '').toLowerCase(), impact.toLowerCase()],
      ref: ev.time || 'Kalender Ekonomi',
      recencyWeight: impact === 'HIGH' ? 1 : impact === 'MEDIUM' ? 0.7 : 0.45,
    });
  }

  // Journal summary + recent trades
  const closed = Array.isArray(input.journalClosedTrades) ? input.journalClosedTrades : [];
  if (closed.length > 0 || (input.journalBalance || 0) > 0) {
    const total = closed.length;
    const wins = closed.filter((t) => (Number(t.profit) || 0) > 0).length;
    const net = closed.reduce((acc, t) => acc + (Number(t.profit) || 0), 0);
    const wr = total > 0 ? ((wins / total) * 100).toFixed(1) : '0';
    docs.push({
      id: 'journal-summary',
      kind: 'journal',
      title: `Ringkasan Jurnal Akun (${total} trade)`,
      text: `Saldo: ${input.journalBalance ?? 0}, Equity: ${input.journalEquity ?? 0}, Posisi terbuka: ${input.journalOpenCount ?? 0}, Winrate: ${wr}% (${wins}/${total}), Net PnL: ${net.toFixed(2)}.`,
      tags: ['jurnal', 'journal', 'winrate', 'pnl', 'equity', 'balance', 'risiko'],
      ref: 'Jurnal MasterFX',
      recencyWeight: 0.95,
    });

    const pairTrades = closed.filter((t) =>
      String(t.symbol || '').toUpperCase().includes(input.symbolCode.toUpperCase().replace(/M$/i, ''))
    );
    if (pairTrades.length > 0) {
      const pWins = pairTrades.filter((t) => (Number(t.profit) || 0) > 0).length;
      const pNet = pairTrades.reduce((acc, t) => acc + (Number(t.profit) || 0), 0);
      docs.push({
        id: 'journal-pair',
        kind: 'journal',
        title: `Performa Jurnal ${input.symbolCode} (${pairTrades.length} trade)`,
        text: `Histori ${input.symbolCode}: ${pairTrades.length} trade, Winrate ${((pWins / pairTrades.length) * 100).toFixed(1)}%, Net PnL ${pNet.toFixed(2)}.`,
        tags: ['jurnal', input.symbolCode.toLowerCase(), 'winrate', 'performa'],
        ref: `Histori ${input.symbolCode}`,
        recencyWeight: 1,
      });
    }
  }

  // Recent conversation memory (compact factual turns)
  const msgs = Array.isArray(input.recentMessages) ? input.recentMessages.slice(-8) : [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    const clean = String(m.content || '').replace(/```[\s\S]*?```/g, '[blok data]').trim();
    if (clean.length < 24) continue;
    docs.push({
      id: `mem-${i}`,
      kind: 'memory',
      title: `Memori Sesi (${m.role === 'user' ? 'Trader' : 'Mentor'})`,
      text: clean.slice(0, 260),
      tags: ['memori', 'sebelumnya', 'konteks'],
      ref: 'Percakapan Terakhir',
      recencyWeight: Math.max(0.3, 0.4 + (i / Math.max(1, msgs.length)) * 0.55),
    });
  }

  return docs;
}

/**
 * Pure-TS Hybrid RAG Retriever combining:
 * 1) BM25-style IDF lexical matching with synonym expansion
 * 2) Character trigram cosine similarity (resilient to Indonesian morphology/typos)
 * 3) Recency/authority boost & source diversity cap
 */
export function retrieveHybridRagChunks(
  query: string,
  docs: CognitiveRagDocument[],
  options: { limit?: number; preferredKinds?: AiCitationSource['kind'][] } = {}
): AiCitationSource[] {
  const limit = Math.max(1, Math.min(16, options.limit || 7));
  const qTokens = tokenize(query, true);
  const qVec = buildTrigramVector(query);
  const N = Math.max(1, docs.length);

  // Precompute document frequencies
  const docTokenSets = docs.map((d) => new Set(tokenize(`${d.title} ${d.text} ${(d.tags || []).join(' ')}`, false)));
  const df = new Map<string, number>();
  for (const t of qTokens) {
    let count = 0;
    for (const s of docTokenSets) {
      if (s.has(t)) count += 1;
    }
    df.set(t, count);
  }

  const scored: Array<{ doc: CognitiveRagDocument; score: number }> = [];
  for (let i = 0; i < docs.length; i++) {
    const doc = docs[i];
    const tokenSet = docTokenSets[i];
    const titleLower = doc.title.toLowerCase();
    const tagsSet = new Set((doc.tags || []).map((x) => x.toLowerCase()));

    let lexical = 0;
    for (const t of qTokens) {
      const freq = df.get(t) || 0;
      const idf = Math.log(1 + (N - freq + 0.5) / (freq + 0.5));
      if (tagsSet.has(t)) lexical += 2.6 * idf;
      if (titleLower.includes(t)) lexical += 2.1 * idf;
      if (tokenSet.has(t)) lexical += 1.2 * idf;
    }

    const triSim = cosineSimilarity(qVec, buildTrigramVector(`${doc.title} ${doc.text}`));
    const recencyBoost = (doc.recencyWeight ?? 0.6) * 0.65;
    const preferredBoost = options.preferredKinds?.includes(doc.kind) ? 0.9 : 0;

    const total = lexical + triSim * 4.2 + recencyBoost + preferredBoost;
    if (total > 0.65) {
      scored.push({ doc, score: total });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  // Ensure diverse citation sources across kinds
  const kindCounts = new Map<string, number>();
  const picked: CognitiveRagDocument[] = [];
  const pickedScores: number[] = [];
  const maxPerKind = limit >= 8 ? 3 : 2;

  for (const item of scored) {
    if (picked.length >= limit) break;
    const kc = kindCounts.get(item.doc.kind) || 0;
    if (kc >= maxPerKind && scored.length > limit) continue;
    picked.push(item.doc);
    pickedScores.push(item.score);
    kindCounts.set(item.doc.kind, kc + 1);
  }

  // Assign crisp citation IDs: K=Playbook, N=News, E=Calendar, J=Journal, M=Memory, A=AST, C=Chart
  const prefixByKind: Record<AiCitationSource['kind'], string> = {
    playbook: 'K',
    news: 'N',
    calendar: 'E',
    journal: 'J',
    memory: 'M',
    ast: 'A',
    chart: 'C',
  };
  const runningIdx = new Map<string, number>();

  return picked.map((doc, idx) => {
    const pfx = prefixByKind[doc.kind] || 'S';
    const nextN = (runningIdx.get(pfx) || 0) + 1;
    runningIdx.set(pfx, nextN);
    return {
      id: `${pfx}${nextN}`,
      kind: doc.kind,
      title: doc.title,
      snippet: doc.text.slice(0, 220),
      score: Number(pickedScores[idx].toFixed(2)),
      ref: doc.ref,
    };
  });
}

function calcAtr(candles: Candle[], period = 14): number {
  if (!candles || candles.length < 2) return 0;
  const start = Math.max(1, candles.length - period);
  let sum = 0;
  let count = 0;
  for (let i = start; i < candles.length; i++) {
    const c = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - prev.close),
      Math.abs(c.low - prev.close)
    );
    if (Number.isFinite(tr)) {
      sum += tr;
      count += 1;
    }
  }
  return count > 0 ? sum / count : 0;
}

/**
 * Executes real deterministic quantitative Agentic tools against live MasterFX state.
 * Guarantees mathematical accuracy before the LLM synthesizes its plan/report.
 */
export function executeClientAgenticTools(input: CognitiveRunInput): {
  steps: AiAgentToolStep[];
  facts: Record<string, unknown>;
  confluences: string[];
  conflicts: string[];
  summaryLines: string[];
} {
  const steps: AiAgentToolStep[] = [];
  const facts: Record<string, unknown> = {};
  const confluences: string[] = [];
  const conflicts: string[] = [];
  const summaryLines: string[] = [];

  let techBias: 'bullish' | 'bearish' | 'neutral' = 'neutral';
  let macroBias: 'bullish' | 'bearish' | 'neutral' = 'neutral';

  // Tool 1: scan_market_structure
  const t1 = Date.now();
  const candles = Array.isArray(input.candles) ? input.candles : [];
  if (candles.length >= 10 && input.livePrice > 0) {
    const recent = candles.slice(-120);
    let swingHigh = -Infinity;
    let swingLow = Infinity;
    for (const c of recent) {
      if (c.high > swingHigh) swingHigh = c.high;
      if (c.low < swingLow) swingLow = c.low;
    }
    const range = Math.max(1e-6, swingHigh - swingLow);
    const eq = (swingHigh + swingLow) / 2;
    const posPct = Math.max(0, Math.min(100, ((input.livePrice - swingLow) / range) * 100));
    const zoneLabel = posPct > 55 ? 'Premium' : posPct < 45 ? 'Discount' : 'Equilibrium';
    const atr = calcAtr(candles, 14);

    const smc = input.smcData;
    const ms = smc?.marketStructure || null;
    const freshObs = (smc?.orderBlocks || []).filter((ob) => !ob.breaker);
    const freshBullObs = freshObs.filter((ob) => ob.type === 'Bull');
    const freshBearObs = freshObs.filter((ob) => ob.type === 'Bear');
    const freshFvgs = (smc?.fvgGaps || []).filter((f) => !f.mitigated);

    if (ms) {
      const trendStr = String(ms.lastBreakDirection || ms.trend || '').toLowerCase();
      if (trendStr.includes('bull')) techBias = 'bullish';
      else if (trendStr.includes('bear')) techBias = 'bearish';
    } else if (recent.length >= 20) {
      const firstClose = recent[recent.length - 20].close;
      const lastClose = recent[recent.length - 1].close;
      techBias = lastClose > firstClose * 1.0005 ? 'bullish' : lastClose < firstClose * 0.9995 ? 'bearish' : 'neutral';
    }

    facts.structure = {
      swingHigh: Number(swingHigh.toFixed(4)),
      swingLow: Number(swingLow.toFixed(4)),
      eq: Number(eq.toFixed(4)),
      rangePercent: Number(posPct.toFixed(1)),
      zone: zoneLabel,
      atr14: Number(atr.toFixed(4)),
      techBias,
      freshBullObCount: freshBullObs.length,
      freshBearObCount: freshBearObs.length,
      freshFvgCount: freshFvgs.length,
      lastStructure: ms?.lastBreakLabel || 'none',
    };

    summaryLines.push(
      `[scan_market_structure] Bias=${techBias.toUpperCase()} | Range120=[${swingLow.toFixed(3)}..${swingHigh.toFixed(3)}] | EQ=${eq.toFixed(3)} | Posisi=${posPct.toFixed(1)}% (${zoneLabel}) | ATR(14)=${atr.toFixed(3)} | Fresh OB=${freshBullObs.length}B/${freshBearObs.length}S | Fresh FVG=${freshFvgs.length}`
    );

    if (techBias === 'bullish' && zoneLabel === 'Discount') {
      confluences.push(`Struktur Bullish selaras dengan harga di area Discount (${posPct.toFixed(0)}%).`);
    } else if (techBias === 'bearish' && zoneLabel === 'Premium') {
      confluences.push(`Struktur Bearish selaras dengan harga di area Premium (${posPct.toFixed(0)}%).`);
    } else if (techBias === 'bullish' && zoneLabel === 'Premium') {
      conflicts.push(`Bias Bullish tetapi harga sudah di area Premium (${posPct.toFixed(0)}%) — rawan pullback sebelum lanjut naik.`);
    } else if (techBias === 'bearish' && zoneLabel === 'Discount') {
      conflicts.push(`Bias Bearish tetapi harga sudah di area Discount (${posPct.toFixed(0)}%) — rawan pantulan korektif.`);
    }

    steps.push({
      tool: 'scan_market_structure',
      status: 'ok',
      summary: `${techBias.toUpperCase()} • ${zoneLabel} (${posPct.toFixed(0)}%) • ATR ${atr.toFixed(3)}`,
      durationMs: Math.max(1, Date.now() - t1),
      dataPoints: recent.length,
    });
  } else {
    steps.push({
      tool: 'scan_market_structure',
      status: 'skipped',
      summary: 'Data candle belum cukup',
      durationMs: Math.max(1, Date.now() - t1),
    });
  }

  // Tool 2: calculate_risk_matrix
  const t2 = Date.now();
  const atrVal = Number((facts.structure as any)?.atr14 || 0);
  if (atrVal > 0 && input.livePrice > 0) {
    const slDist = atrVal * 1.5;
    const tp1Dist = slDist * 1.5;
    const tp2Dist = slDist * 2.5;
    const balance = Number(input.journalEquity || input.journalBalance || 0);
    const risk1Pct = balance > 0 ? Number((balance * 0.01).toFixed(2)) : null;

    facts.riskMatrix = {
      slBuffer15Atr: Number(slDist.toFixed(4)),
      tp1_rr15: Number(tp1Dist.toFixed(4)),
      tp2_rr25: Number(tp2Dist.toFixed(4)),
      risk1PctUsd: risk1Pct,
    };

    summaryLines.push(
      `[calculate_risk_matrix] SL Buffer (1.5x ATR)=±${slDist.toFixed(3)} | TP1(1.5R)=±${tp1Dist.toFixed(3)} | TP2(2.5R)=±${tp2Dist.toFixed(3)}${risk1Pct !== null ? ` | Risiko 1% Equity=$${risk1Pct}` : ''}`
    );

    steps.push({
      tool: 'calculate_risk_matrix',
      status: 'ok',
      summary: `SL ±${slDist.toFixed(3)} • R:R 1.5/2.5${risk1Pct !== null ? ` • 1%=$${risk1Pct}` : ''}`,
      durationMs: Math.max(1, Date.now() - t2),
      dataPoints: 4,
    });
  }

  // Tool 3: evaluate_macro_catalysts
  const t3 = Date.now();
  const events = Array.isArray(input.upcomingEvents) ? input.upcomingEvents : [];
  const highImpact = events.filter((e) => String(e.impactLevel || '').toUpperCase() === 'HIGH');
  const usHigh = highImpact.filter((e) => String(e.country || '').toUpperCase() === 'USD' || String(e.country || '').toUpperCase() === 'US');
  const news = Array.isArray(input.newsHeadlines) ? input.newsHeadlines.slice(0, 10) : [];
  let bullNews = 0;
  let bearNews = 0;
  for (const n of news) {
    const txt = `${n.titleId || n.title || ''} ${n.previewId || n.preview || ''}`.toLowerCase();
    if (/(rally|surge|naik|menguat|bullish|soar|dovish|cut rate|geopolit|tension|war)/.test(txt)) bullNews += 1;
    if (/(drop|fall|turun|melemah|bearish|plunge|hawkish|hike|strong dollar|dxy jump)/.test(txt)) bearNews += 1;
  }
  if (bullNews > bearNews + 1) macroBias = 'bullish';
  else if (bearNews > bullNews + 1) macroBias = 'bearish';

  if (highImpact.length > 0 || news.length > 0) {
    facts.macro = {
      highImpactCount: highImpact.length,
      usHighCount: usHigh.length,
      newsCount: news.length,
      bullishHeadlineHits: bullNews,
      bearishHeadlineHits: bearNews,
      macroBias,
    };
    summaryLines.push(
      `[evaluate_macro_catalysts] Event High-Impact=${highImpact.length} (USD=${usHigh.length}) | Berita=${news.length} (BullHits=${bullNews}, BearHits=${bearNews}, Bias=${macroBias.toUpperCase()})`
    );

    if (usHigh.length >= 2) {
      conflicts.push(`Ada ${usHigh.length} katalis USD High-Impact — waspadai lonjakan spread & false breakout.`);
    }
    if (techBias !== 'neutral' && macroBias !== 'neutral') {
      if (techBias === macroBias) {
        confluences.push(`Teknikal (${techBias}) dan sentimen berita (${macroBias}) searah.`);
      } else {
        conflicts.push(`Konflik sinyal: Teknikal=${techBias} namun sentimen berita cenderung ${macroBias}.`);
      }
    }

    steps.push({
      tool: 'evaluate_macro_catalysts',
      status: highImpact.length >= 2 ? 'warn' : 'ok',
      summary: `${highImpact.length} High-Impact • ${news.length} berita (${macroBias.toUpperCase()})`,
      durationMs: Math.max(1, Date.now() - t3),
      dataPoints: highImpact.length + news.length,
    });
  }

  // Tool 4: audit_journal_metrics
  const t4 = Date.now();
  const closed = Array.isArray(input.journalClosedTrades) ? input.journalClosedTrades : [];
  if (closed.length > 0) {
    const wins = closed.filter((t) => (Number(t.profit) || 0) > 0);
    const losses = closed.filter((t) => (Number(t.profit) || 0) < 0);
    const grossWin = wins.reduce((acc, t) => acc + (Number(t.profit) || 0), 0);
    const grossLoss = Math.abs(losses.reduce((acc, t) => acc + (Number(t.profit) || 0), 0));
    const pf = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 9.99 : 0;
    const wr = (wins.length / closed.length) * 100;
    let lossStreak = 0;
    for (let i = closed.length - 1; i >= 0; i--) {
      if ((Number(closed[i].profit) || 0) < 0) lossStreak += 1;
      else break;
    }

    facts.journal = {
      totalTrades: closed.length,
      winratePct: Number(wr.toFixed(1)),
      profitFactor: Number(pf.toFixed(2)),
      grossWin: Number(grossWin.toFixed(2)),
      grossLoss: Number(grossLoss.toFixed(2)),
      currentLossStreak: lossStreak,
    };
    summaryLines.push(
      `[audit_journal_metrics] Trades=${closed.length} | Winrate=${wr.toFixed(1)}% | PF=${pf.toFixed(2)} | LossStreak=${lossStreak}`
    );

    if (lossStreak >= 3) {
      conflicts.push(`Terdeteksi ${lossStreak} loss beruntun pada jurnal — disarankan turunkan ukuran risiko (lot).`);
    } else if (pf >= 1.5 && wr >= 45) {
      confluences.push(`Performa jurnal sehat (PF=${pf.toFixed(2)}, Winrate=${wr.toFixed(1)}%).`);
    }

    steps.push({
      tool: 'audit_journal_metrics',
      status: lossStreak >= 3 ? 'warn' : 'ok',
      summary: `WR ${wr.toFixed(0)}% • PF ${pf.toFixed(2)}${lossStreak >= 2 ? ` • ${lossStreak} loss streak` : ''}`,
      durationMs: Math.max(1, Date.now() - t4),
      dataPoints: closed.length,
    });
  }

  return { steps, facts, confluences, conflicts, summaryLines };
}

/**
 * Full cognitive pipeline combining:
 * Thinking + Deep Research + Agentic AI + Hybrid RAG.
 */
export function runCognitiveEngine(input: CognitiveRunInput): CognitiveResearchOutput {
  const resolvedMode = resolveCognitiveMode(input.requestedMode, input.query, input.classification);
  const reasoningEffort = getReasoningEffortForMode(resolvedMode, input.classification.complexity);

  // Fast mode stays ultra-lightweight (tiny RAG only, no heavy tool/research block)
  if (resolvedMode === 'fast') {
    return {
      resolvedMode,
      reasoningEffort,
      ragSources: [],
      agentSteps: [],
      evidenceSummary: 'Mode Cepat aktif — respons langsung.',
      conflicts: [],
      confluences: [],
      promptBlock: '',
      toolFacts: {},
    };
  }

  // 1) Hybrid RAG retrieval across Playbook + live News + Calendar + Journal + Memory
  const docs = buildDynamicRagDocuments(input);
  const preferredKinds: AiCitationSource['kind'][] =
    input.classification.intent === 'news_calendar'
      ? ['calendar', 'news']
      : input.classification.intent === 'journal'
        ? ['journal', 'playbook']
        : input.classification.intent === 'engineering'
          ? ['ast', 'playbook', 'memory']
          : ['playbook', 'news', 'calendar'];

  const ragLimit = resolvedMode === 'research' ? 10 : resolvedMode === 'agent' ? 8 : 5;
  const localRag = retrieveHybridRagChunks(input.query, docs, {
    limit: ragLimit,
    preferredKinds,
  });

  // Merge external AST codebase citations if available (e.g. from Node backend)
  const extSources = Array.isArray(input.externalAstSources) ? input.externalAstSources : [];
  const mergedSources: AiCitationSource[] = [...extSources, ...localRag].slice(0, resolvedMode === 'research' ? 14 : 10);

  // 2) Real quantitative Agentic tools (always run in research/agent, and for chart/journal in thinking)
  const shouldRunTools =
    resolvedMode === 'agent' ||
    resolvedMode === 'research' ||
    input.classification.intent === 'chart_analysis' ||
    input.classification.intent === 'chart_draw' ||
    input.classification.intent === 'journal';

  const toolResult = shouldRunTools
    ? executeClientAgenticTools(input)
    : { steps: [], facts: {}, confluences: [], conflicts: [], summaryLines: [] };

  // 3) Assemble crisp mode-specific cognitive protocol block
  const lines: string[] = [];

  if (resolvedMode === 'thinking') {
    lines.push('=== PROTOKOL COGNITIVE: DEEP THINKING (MULTI-STEP REASONING) ===');
    lines.push('Lakukan penalaran internal yang disiplin sebelum menjawab:');
    lines.push('1. Pahami maksud inti pengguna & bedakan fakta data real-time vs asumsi.');
    lines.push('2. Pecah masalah menjadi sub-pertanyaan dan uji minimal 2 hipotesis/skenario (utama & alternatif/invalidasi).');
    lines.push('3. Evaluasi risiko, jebakan likuiditas, atau bias yang mungkin terlewat (self-critique).');
    lines.push('4. Verifikasi konsistensi angka (harga, level SL/TP, R:R, tanggal/jam) sebelum menulis jawaban final.');
    lines.push('5. Sajikan kesimpulan tajam, terstruktur, dan langsung bisa dieksekusi.');
  } else if (resolvedMode === 'research') {
    lines.push('=== PROTOKOL COGNITIVE: DEEP RESEARCH (MULTI-SOURCE SYNTHESIS & CITATIONS) ===');
    lines.push('Bertindak seperti analis riset institusional:');
    lines.push('1. Gabungkan seluruh bukti dari struktur candle, multi-timeframe, berita, kalender ekonomi, jurnal akun, dan Knowledge Base RAG.');
    lines.push('2. Wajib pisahkan bagian: Ringkasan Eksekutif • Bukti & Sitasi • Konfluensi vs Konflik • Skenario Bull/Bear & Invalidasi • Kesimpulan & Tingkat Keyakinan.');
    lines.push('3. Gunakan tag sitasi inline (mis. [K1], [N1], [E1], [J1], [A1]) saat merujuk sumber RAG di bawah.');
    lines.push('4. Jangan pernah mengarang berita, angka rilis, atau sumber yang tidak ada dalam bukti.');
  } else if (resolvedMode === 'agent') {
    lines.push('=== PROTOKOL COGNITIVE: AGENTIC AI (PLANNER • TOOL EXECUTOR • CRITIC) ===');
    lines.push('Ikuti siklus agen profesional berbasis hasil eksekusi alat nyata di bawah:');
    lines.push('1. PLANNER: Tetapkan tujuan, langkah eksekusi terurut, dan data yang diverifikasi.');
    lines.push('2. EXECUTOR: Manfaatkan seluruh angka terukur dari hasil Tool Execution (jangan hitung ulang secara asal).');
    lines.push('3. CRITIC / VERIFIER: Periksa konflik data, kelemahan skenario, dan syarat invalidasi sebelum mengeluarkan keputusan final.');
    lines.push('4. Hasilkan rencana tindakan konkret yang terukur (atau blok chart-draw / mfx-plan bila relevan).');
  }

  if (toolResult.summaryLines.length > 0) {
    lines.push('', '--- HASIL EKSEKUSI ALAT AGENTIC (DATA TERUKUR AKTUAL) ---');
    lines.push(...toolResult.summaryLines);
  }

  if (toolResult.confluences.length > 0 || toolResult.conflicts.length > 0) {
    lines.push('', '--- MATRIKS KONFLUENSI & KONFLIK ---');
    for (const c of toolResult.confluences) lines.push(`✓ Konfluensi: ${c}`);
    for (const x of toolResult.conflicts) lines.push(`⚠ Konflik/Risiko: ${x}`);
  }

  if (mergedSources.length > 0) {
    lines.push('', '--- SUMBER HYBRID RAG TERRELEVAN (SITASI) ---');
    for (const s of mergedSources) {
      const refTag = s.ref ? ` (${s.ref})` : '';
      lines.push(`[${s.id}] ${s.title}${refTag}: ${s.snippet}`);
    }
  }

  const evidenceSummary = [
    `Mode=${resolvedMode.toUpperCase()}`,
    `${mergedSources.length} sumber RAG`,
    toolResult.steps.length > 0 ? `${toolResult.steps.length} alat dieksekusi` : '',
    toolResult.conflicts.length > 0 ? `${toolResult.conflicts.length} konflik terdeteksi` : '',
  ]
    .filter(Boolean)
    .join(' • ');

  return {
    resolvedMode,
    reasoningEffort,
    ragSources: mergedSources,
    agentSteps: toolResult.steps,
    evidenceSummary,
    conflicts: toolResult.conflicts,
    confluences: toolResult.confluences,
    promptBlock: lines.join('\n'),
    toolFacts: toolResult.facts,
  };
}
