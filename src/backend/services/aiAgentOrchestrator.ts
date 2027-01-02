/**
 * MasterFX Agentic AI Orchestrator
 *
 * Implements multi-step reasoning, intent classification, dynamic planning,
 * tool orchestration (Read-Only Project RAG, Persistent Memory, Safe
 * Arithmetic Verification), native + fallback function calling, and
 * post-synthesis self-verification on top of the existing zrouter.dev session
 * & gateway.
 *
 * Security safeguards:
 * - Memory writes strictly reject/redact API keys, tokens, and passwords.
 * - No eval, new Function, or shell execution is used anywhere.
 */

import type { Env } from '../types';
import {
  callZrouterAgentStep,
  finalizeZrouterAgentSession,
  prepareZrouterAgentSession,
  type ZrouterAgentMessage,
  type ZrouterProgressEvent,
  type ZrouterToolCall,
  type ZrouterToolDefinition,
} from '../routes/zrouter';
function normalizeSymbolTerm(symbol?: string): string {
  const raw = String(symbol || '').trim().toUpperCase();
  if (!raw) return '';
  return raw
    .replace(/(?:[._-](?:C|M|R|I|PRO|RAW|STD|ECN|MICRO|CENT|MINI|ZERO))$/i, '')
    .replace(/[^A-Z0-9]/g, '');
}
import {
  listProjectFiles,
  readProjectFile,
  searchProjectRag,
} from './projectRagService';
import { evaluateSafeExpression } from './safeMath';

export type AgentMode = 'auto' | 'deep' | 'off';

export type AgentIntent =
  | 'greeting'
  | 'chart_draw'
  | 'chart_edit'
  | 'quick_qa'
  | 'math_calc'
  | 'market_analysis'
  | 'coding_debug'
  | 'project_rag'
  | 'general_analysis';

export interface AgentMemoryEntry {
  key: string;
  content: string;
  category: string;
}

export interface AgentIntentPlan {
  intent: AgentIntent;
  complexity: 'simple' | 'standard' | 'complex';
  needsProjectRag: boolean;
  needsCodeVerify: boolean;
  needsMemory: boolean;
  planSteps: string[];
}

export interface AgentMetaResult {
  mode: AgentMode;
  intent: AgentIntent;
  planSteps: string[];
  toolsUsed: string[];
  iterations: number;
  verified: boolean;
  verificationNotes?: string[];
  memoryUpdates: AgentMemoryEntry[];
}

const SECRET_VALUE_RE =
  /(?:zr_[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|Bearer\s+[A-Za-z0-9._-]{12,}|\b(?:api[_\s-]*key|secret[_\s-]*key|private[_\s-]*key|password|passwd|kata\s*sandi|access[_\s-]*token|refresh[_\s-]*token)\b\s*[:=]\s*\S+)/i;

function isSecretBearing(text: string): boolean {
  return SECRET_VALUE_RE.test(String(text || ''));
}

function sanitizeMemoryText(raw: string, maxLen = 280): string {
  return String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[<>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Classifies the user's request intent and decides whether to use the fast
 * single-shot path or the multi-step agentic tool orchestration loop.
 */
export function classifyAgentIntent(
  userMessage: string,
  symbol?: string,
  requestedMode: AgentMode = 'auto'
): AgentIntentPlan {
  const msg = String(userMessage || '').trim();
  const sym = normalizeSymbolTerm(symbol);

  if (
    requestedMode !== 'deep' &&
    /^(halo|hai|hi|hello|hey|p|yo|pagi|siang|sore|malam|tes|test|ok|oke|siap|mantap|bagus|sip|makasih|terima kasih|thanks|thank you|assalamualaikum|permisi)\b[!.,?\s]*$/i.test(
      msg
    )
  ) {
    return {
      intent: 'greeting',
      complexity: 'simple',
      needsProjectRag: false,
      needsCodeVerify: false,
      needsMemory: false,
      planSteps: ['Menjawab sapaan secara langsung'],
    };
  }

  const wantsProjectRag =
    /\b(file\s+proyek|kode\s+proyek|codebase|repositori|repository|src\/|api\/|scripts\/|functions\/|package\.json|tsconfig|index\.html|server\.ts|struktur\s+proyek|dokumentasi\s+proyek|baca\s+file|cek\s+file|periksa\s+file|analisis\s+kode|analisa\s+kode|di\s+file\s+mana|fungsi\s+di|komponen\s+di|route\s+di|arsitektur\s+masterfx|fitur\s+masterfx)\b/i.test(
      msg
    ) || /\.(?:ts|tsx|js|jsx|json|md|html|css|sql)\b/i.test(msg);

  const wantsCoding =
    /\b(debug|debugging|perbaiki\s+(?:bug|error|kode|script|fungsi)|fix\s+(?:bug|error|code)|tulis\s+kode|buat(?:kan)?\s+(?:kode|script|fungsi|komponen|indikator|pine\s*script|mql[45]|python|typescript|javascript|regex|sql)|refactor|optimasi\s+kode|stack\s*trace|syntax\s*error|type\s*error|reference\s*error|unit\s*test)\b/i.test(
      msg
    );

  const wantsCalc =
    /\b(hitung|kalkulasi|calculate|calc|berapa\s+(?:lot|pip|pips|risk|reward|rr|margin|profit|loss|persen|hasil|total|rata-rata)|risk[\s/:]*reward|position\s*siz(?:e|ing))\b/i.test(
      msg
    ) && /\d/.test(msg);

  const wantsChartEdit =
    /^(?:tolong\s+)?(?:ubah|ganti|geser|pindah|pindahkan|perbesar|perkecil|hapus|bersihkan|clear|reset|warnai|resize|move|edit|recolor|undo|redo)\b/i.test(
      msg
    ) && !wantsProjectRag && !wantsCoding;

  const wantsPureDraw =
    /^(?:tolong\s+|coba\s+)?(?:gambar|gambarkan|buatkan\s+gambar|draw)\s+(?!.*(analisis|analisa|strategy|strategi|smc|ict|wyckoff|elliott|fib|harmonic|supply|demand|fvg|bos|choch|order\s*block|liq|struktur|trend|support|resistance|mapping|petakan|setup))/i.test(
      msg
    );

  const wantsMarket =
    /\b(analisis|analisa|mapping|petakan|setup|entry|stop\s*loss|take\s*profit|sinyal|signal|outlook|forecast|prediksi|trend|struktur|smc|ict|fvg|ifvg|order\s*block|liquidity|wyckoff|elliott|fibonacci|harmonic|support|resistance|scalping|intraday|swing|berita|news|cpi|nfp|fomc|fed|inflasi|suku\s*bunga|dxy|emas|gold|xau|eurusd|gbpusd|usdjpy|btcusd|crypto|forex|harga|candle|timeframe)\b/i.test(
      msg
    );

  const wantsRemember = /\b(ingat|remember|simpan\s+(?:preferensi|catatan|memori|data\s+saya)|mulai\s+sekarang|favorit\s+saya|gaya\s+trading\s+saya)\b/i.test(
    msg
  );

  if (wantsChartEdit) {
    return {
      intent: 'chart_edit',
      complexity: 'simple',
      needsProjectRag: false,
      needsCodeVerify: false,
      needsMemory: wantsRemember,
      planSteps: ['Menerapkan perubahan gambar langsung pada chart'],
    };
  }

  if (wantsPureDraw && !wantsMarket) {
    return {
      intent: 'chart_draw',
      complexity: 'simple',
      needsProjectRag: false,
      needsCodeVerify: false,
      needsMemory: wantsRemember,
      planSteps: ['Menyusun koordinat gambar sesuai perintah'],
    };
  }

  if (wantsProjectRag) {
    return {
      intent: 'project_rag',
      complexity: 'complex',
      needsProjectRag: true,
      needsCodeVerify: true,
      needsMemory: true,
      planSteps: [
        'Memindai indeks kode & dokumentasi MasterFX',
        'Membaca bagian file yang relevan',
        'Menyusun solusi berdasarkan kode aktual',
      ],
    };
  }

  if (wantsCoding) {
    return {
      intent: 'coding_debug',
      complexity: 'complex',
      needsProjectRag: /\b(masterfx|aplikasi\s+ini|proyek\s+ini|di\s+sini|fitur\s+ini)\b/i.test(msg),
      needsCodeVerify: true,
      needsMemory: true,
      planSteps: [
        'Menganalisis kebutuhan kode & akar masalah',
        'Menyusun solusi yang aman dan bersih',
        'Memverifikasi sintaks blok kode',
      ],
    };
  }

  if (wantsCalc && !wantsMarket) {
    return {
      intent: 'math_calc',
      complexity: 'standard',
      needsProjectRag: false,
      needsCodeVerify: false,
      needsMemory: wantsRemember,
      planSteps: [
        'Mengekstrak parameter angka dari perintah',
        'Menghitung secara presisi',
        'Menyusun hasil beserta rincian',
      ],
    };
  }

  if (wantsMarket) {
    return {
      intent: 'market_analysis',
      complexity: msg.length > 140 || /\b(bandingkan|compare|detail|lengkap|mendalam)\b/i.test(msg)
        ? 'complex'
        : 'standard',
      needsProjectRag: false,
      needsCodeVerify: false,
      needsMemory: true,
      planSteps: [
        `Membaca konteks & data pasar${sym ? ` ${sym}` : ''}`,
        ...(wantsCalc ? ['Menghitung risiko & rasio RR'] : []),
        'Menyusun analisa terstruktur',
      ],
    };
  }

  if (msg.length < 18 && !wantsRemember && !/\d/.test(msg)) {
    return {
      intent: 'quick_qa',
      complexity: 'simple',
      needsProjectRag: false,
      needsCodeVerify: false,
      needsMemory: false,
      planSteps: ['Menjawab pertanyaan secara ringkas'],
    };
  }

  return {
    intent: 'general_analysis',
    complexity: msg.length > 100 ? 'complex' : 'standard',
    needsProjectRag: false,
    needsCodeVerify: false,
    needsMemory: true,
    planSteps: [
      'Memahami maksud pertanyaan',
      'Menyusun jawaban yang akurat & terstruktur',
    ],
  };
}

// ---------- OpenAI-Compatible Tool Declarations ----------

const AGENT_TOOLS: ZrouterToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'project_search',
      description: 'Mencari kode, simbol, konfigurasi, atau dokumentasi di dalam repositori MasterFX (read-only).',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Kata kunci, nama fungsi, komponen, atau teks.' },
          pathPrefix: { type: 'string', description: 'Opsional prefix folder seperti src/backend atau src/services.' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'project_read_file',
      description: 'Membaca rentang baris file proyek MasterFX yang diizinkan (read-only).',
      parameters: {
        type: 'object',
        properties: {
          filePath: { type: 'string', description: 'Path relatif file dari root proyek, mis. src/backend/routes/aiChat.ts.' },
          startLine: { type: 'number', description: 'Baris awal (1-based).' },
          endLine: { type: 'number', description: 'Baris akhir.' },
        },
        required: ['filePath'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'project_list_files',
      description: 'Melihat daftar file yang tersedia di indeks proyek MasterFX.',
      parameters: {
        type: 'object',
        properties: {
          directory: { type: 'string', description: 'Opsional prefix direktori seperti src/components atau api.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'memory_recall',
      description: 'Mengambil kembali memori/preferensi pengguna yang tersimpan di sesi ini.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Kata kunci pencarian memori.' },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'memory_save',
      description: 'Menyimpan fakta atau preferensi penting pengguna untuk diingat lintas sesi (jangan simpan API key/password/secret).',
      parameters: {
        type: 'object',
        properties: {
          key: { type: 'string', description: 'Label singkat unik, mis. gaya_trading atau timeframe_favorit.' },
          content: { type: 'string', description: 'Isi preferensi/fakta ringkas.' },
          category: { type: 'string', enum: ['preference', 'trading_style', 'fact', 'project_note'] },
        },
        required: ['key', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'calculate',
      description: 'Menghitung ekspresi matematika, risk:reward, persentase, pip value, atau position size secara presisi.',
      parameters: {
        type: 'object',
        properties: {
          expression: { type: 'string', description: 'Ekspresi matematika, mis. (3590 - 3575) / (3575 - 3570) atau pow(1.02, 12).' },
          label: { type: 'string', description: 'Opsional keterangan perhitungan.' },
        },
        required: ['expression'],
      },
    },
  },
];

function selectToolsForPlan(plan: AgentIntentPlan): ZrouterToolDefinition[] {
  const allowed = new Set<string>(['calculate', 'memory_recall', 'memory_save']);
  if (plan.needsProjectRag || plan.intent === 'project_rag' || plan.intent === 'coding_debug') {
    allowed.add('project_search');
    allowed.add('project_read_file');
    allowed.add('project_list_files');
  }
  return AGENT_TOOLS.filter((t) => allowed.has(t.function.name));
}

function buildReActFallbackGuide(tools: ZrouterToolDefinition[]): string {
  const list = tools
    .map((t) => `- ${t.function.name}(${Object.keys((t.function.parameters as any)?.properties || {}).join(', ')}): ${t.function.description}`)
    .join('\n');
  return [
    'Jika Anda membutuhkan data tambahan sebelum menjawab, keluarkan SATU atau lebih blok berikut (lalu berhenti menunggu hasil tool):',
    '<tool_call>{"name":"nama_tool","arguments":{...}}</tool_call>',
    'Tool yang tersedia:',
    list,
    'Jika data sudah cukup, langsung tulis jawaban akhir lengkap dalam bahasa Indonesia yang profesional.',
  ].join('\n');
}

function extractFallbackToolCalls(text: string): ZrouterToolCall[] {
  const calls: ZrouterToolCall[] = [];
  const regex = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = regex.exec(text)) !== null && idx < 4) {
    try {
      const parsed = JSON.parse(match[1]);
      const name = typeof parsed?.name === 'string' ? parsed.name.trim() : '';
      if (!name) continue;
      const argsObj = parsed?.arguments && typeof parsed.arguments === 'object' ? parsed.arguments : {};
      calls.push({
        id: `fallback_${Date.now()}_${idx++}`,
        type: 'function',
        function: { name, arguments: JSON.stringify(argsObj) },
      });
    } catch {
      // ignore malformed fallback block
    }
  }
  return calls;
}

function stripFallbackToolCallTags(text: string): string {
  return String(text || '').replace(/<tool_call>[\s\S]*?<\/tool_call>/gi, '').trim();
}

function safeJsonParse(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

// ---------- Self-Verification Pass ----------

function verifyCodeBalance(text: string): { ok: boolean; notes: string[] } {
  const notes: string[] = [];
  const fenceMatches = text.match(/```/g) || [];
  if (fenceMatches.length % 2 !== 0) {
    notes.push('Blok kode markdown belum tertutup sempurna');
  }
  const codeBlockRe = /```(?:js|javascript|ts|typescript|tsx|jsx|json|pine|mql[45]|css|python)?\n([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  let checkedBlocks = 0;
  while ((m = codeBlockRe.exec(text)) !== null) {
    checkedBlocks++;
    const body = m[1];
    let braces = 0;
    let parens = 0;
    let inSingle = false;
    let inDouble = false;
    let inTemplate = false;
    let escaped = false;
    for (let i = 0; i < body.length; i++) {
      const ch = body[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (!inDouble && !inTemplate && ch === "'") inSingle = !inSingle;
      else if (!inSingle && !inTemplate && ch === '"') inDouble = !inDouble;
      else if (!inSingle && !inDouble && ch === '`') inTemplate = !inTemplate;
      if (inSingle || inDouble || inTemplate) continue;
      if (ch === '{') braces++;
      else if (ch === '}') braces--;
      else if (ch === '(') parens++;
      else if (ch === ')') parens--;
    }
    if (braces !== 0) notes.push(`Blok kode #${checkedBlocks}: kurung kurawal tidak seimbang`);
    if (parens !== 0) notes.push(`Blok kode #${checkedBlocks}: tanda kurung tidak seimbang`);
  }
  return { ok: notes.length === 0, notes };
}

// ---------- Main Orchestrator ----------

export interface AgentOrchestratorResult {
  ok: true;
  text: string;
  model: string;
  modelName: string;
  fallbackFrom?: string;
  elapsedMs: number;
  ttfbMs?: number;
  promptTokens: number;
  completionTokens: number;
  account: unknown;
  setCookieHeader?: string;
  sessionToken?: string | null;
  agentMeta: AgentMetaResult;
}

export interface AgentOrchestratorFailure {
  ok: false;
  status: number;
  error: string;
  setCookieHeader?: string;
}

export async function runAgenticAiChat(
  req: Request,
  params: {
    prompt: string;
    userMessage: string;
    symbol?: string;
    agentMode?: AgentMode;
    requestedModel?: string;
    memoryContext?: string;
    memories?: AgentMemoryEntry[];
    env?: Env;
    signal?: AbortSignal;
    onProgress?: (event: ZrouterProgressEvent) => void;
  }
): Promise<AgentOrchestratorResult | AgentOrchestratorFailure> {
  const startedAt = Date.now();
  const mode: AgentMode = params.agentMode || 'auto';
  const symbolClean = normalizeSymbolTerm(params.symbol);
  const rawUserMsg = (params.userMessage || params.prompt.slice(0, 400)).trim();
  const onProgress = params.onProgress;

  // Step 1: Classify intent & build execution plan
  const plan = classifyAgentIntent(rawUserMsg, params.symbol, mode);
  onProgress?.({
    stage: 'PLAN',
    level: 'info',
    message: `Rencana (${plan.intent.replace(/_/g, ' ')}): ${plan.planSteps.length} langkah`,
    detail: plan.planSteps.join(' → '),
  });

  // Step 2: Prepare ZRouter session & candidate model chain
  const prep = await prepareZrouterAgentSession(req, params.requestedModel, {
    env: params.env,
    onProgress,
  });
  if (!prep.ok) {
    const prepErr = prep as { ok: false; status: number; error: string; setCookieHeader?: string };
    return {
      ok: false,
      status: prepErr.status,
      error: prepErr.error,
      setCookieHeader: prepErr.setCookieHeader,
    };
  }
  const ctx = prep.ctx;

  // Step 3: Inject recalled persistent memories (secret-filtered)
  const incomingMemories: AgentMemoryEntry[] = Array.isArray(params.memories)
    ? params.memories
        .filter((m) => m && typeof m.key === 'string' && typeof m.content === 'string' && !isSecretBearing(m.content))
        .slice(0, 12)
        .map((m) => ({
          key: sanitizeMemoryText(m.key, 48),
          content: sanitizeMemoryText(m.content, 240),
          category: sanitizeMemoryText(m.category || 'fact', 24),
        }))
    : [];

  const safeMemoryContext =
    params.memoryContext && !isSecretBearing(params.memoryContext)
      ? params.memoryContext.slice(0, 1800).trim()
      : incomingMemories.length > 0
        ? incomingMemories.map((m) => `- [${m.category}] ${m.key}: ${m.content}`).join('\n')
        : '';

  if (safeMemoryContext && plan.needsMemory) {
    onProgress?.({
      stage: 'MEM',
      level: 'info',
      message: `Memuat ${incomingMemories.length || 'konteks'} memori pengguna`,
      detail: incomingMemories.slice(0, 3).map((m) => m.key).join(', ') || undefined,
    });
  }

  const systemPromptLines = [
    'Anda adalah Asisten AI & Mentor Trading Profesional MasterFX dengan kapabilitas multi-step reasoning, analisis file proyek (read-only), kalkulasi presisi, dan memori.',
    'PRINSIP UTAMA:',
    '- Jawab dalam Bahasa Indonesia yang jernih, cerdas, profesional, terstruktur, dan langsung ke inti.',
    '- Jangan pernah mengarang URL, angka harga, atau isi file yang tidak Anda baca dari data/tool.',
    '- Saat menganalisis kode proyek, sebutkan nama file & rentang baris (mis. src/backend/routes/aiChat.ts:28-160).',
    '- Untuk perhitungan numerik, risk:reward, lot, atau persentase, gunakan tool calculate bila tersedia agar 100% akurat.',
    '- Jika pengguna meminta menggambar/mengedit chart, tetap patuhi kontrak blok ```chart-draw dari prompt.',
    '- Jangan pernah meminta, menyimpan, atau mengulang API key, token, atau kata sandi pengguna.',
  ];
  if (safeMemoryContext) {
    systemPromptLines.push('', 'MEMORI PENGGUNA YANG RELEVAN:', safeMemoryContext);
  }
  const agentSystemPrompt = systemPromptLines.join('\n');

  const memoryUpdates: AgentMemoryEntry[] = [];
  const toolsUsed: string[] = [];
  let totalPromptTokens = 0;
  let totalCompletionTokens = 0;
  let lastModel = ctx.primaryModelId;
  let lastModelName = ctx.candidateModels[0]?.name || ctx.primaryModelId;
  let lastResolvedModel = ctx.primaryModelId;
  let lastFallbackFrom: string | undefined;
  let lastTtfbMs: number | undefined;
  let preferredModelIndex = 0;

  // ---------- FAST SINGLE-SHOT PATH (API Optimization) ----------
  if (plan.complexity === 'simple' && !plan.needsProjectRag) {
    onProgress?.({
      stage: 'THINK',
      level: 'info',
      message: 'Menyusun jawaban langsung...',
    });
    const fastRes = await callZrouterAgentStep({
      ctx,
      messages: [
        { role: 'system', content: agentSystemPrompt },
        { role: 'user', content: params.prompt.trim() },
      ],
      stream: true,
      parentSignal: params.signal,
      onProgress,
    });
    if (!fastRes.ok) {
      const fastErr = fastRes as { ok: false; status: number; error: string };
      return { ok: false, status: fastErr.status, error: fastErr.error };
    }
    const finalized = await finalizeZrouterAgentSession(
      req,
      ctx,
      {
        model: fastRes.model,
        resolvedModel: fastRes.resolvedModel,
        promptTokens: fastRes.promptTokens,
        completionTokens: fastRes.completionTokens,
      },
      params.env
    );
    return {
      ok: true,
      text: fastRes.content,
      model: fastRes.model,
      modelName: fastRes.modelName,
      fallbackFrom: fastRes.fallbackFrom,
      elapsedMs: Date.now() - startedAt,
      ttfbMs: fastRes.ttfbMs,
      promptTokens: fastRes.promptTokens,
      completionTokens: fastRes.completionTokens,
      account: finalized.account,
      setCookieHeader: finalized.setCookieHeader,
      sessionToken: finalized.sessionToken,
      agentMeta: {
        mode,
        intent: plan.intent,
        planSteps: plan.planSteps,
        toolsUsed: [],
        iterations: 1,
        verified: true,
        memoryUpdates: [],
      },
    };
  }

  // ---------- PRE-GATHER CONTEXT FOR HIGH-VALUE INTENTS ----------
  const preContextBlocks: string[] = [];

  if (plan.needsProjectRag) {
    toolsUsed.push('project_search');
    onProgress?.({
      stage: 'RAG',
      level: 'info',
      replaceKey: 'agent-rag',
      message: 'Mencari dokumentasi & kode relevan di proyek MasterFX...',
      meta: { toolName: 'project_search' },
    });
    const ragRes = await searchProjectRag(rawUserMsg, undefined, 5).catch(() => null);
    if (ragRes && ragRes.ok && ragRes.chunks.length > 0) {
      const ragText = ragRes.chunks
        .map(
          (c, i) =>
            `${i + 1}. ${c.filePath}:${c.startLine}-${c.endLine} (score ${c.score})\n${c.snippet.slice(0, 1200)}`
        )
        .join('\n\n');
      preContextBlocks.push(`POTONGAN KODE & DOKUMENTASI PROYEK (READ-ONLY RAG):\n${ragText}`);
      onProgress?.({
        stage: 'RAG',
        level: 'success',
        replaceKey: 'agent-rag',
        message: `RAG menemukan ${ragRes.chunks.length} potongan relevan dari ${ragRes.totalFiles} file`,
        detail: Array.from(new Set(ragRes.chunks.map((c) => c.filePath))).slice(0, 4).join(', '),
        meta: { toolName: 'project_search', sourceCount: ragRes.chunks.length },
      });
    } else {
      onProgress?.({
        stage: 'RAG',
        level: 'warn',
        replaceKey: 'agent-rag',
        message: 'Tidak ada kecocokan langsung di pencarian awal RAG',
        detail: 'Agent dapat memakai project_list_files / project_read_file jika diperlukan',
      });
    }
  }

  // ---------- TOOL EXECUTOR ----------
  const executeSingleTool = async (call: ZrouterToolCall): Promise<string> => {
    const name = call.function.name;
    const args = safeJsonParse(call.function.arguments);
    if (!toolsUsed.includes(name)) toolsUsed.push(name);

    try {

      if (name === 'project_search') {
        const q = String(args.query || '').trim();
        const prefix = typeof args.pathPrefix === 'string' ? args.pathPrefix : undefined;
        onProgress?.({
          stage: 'RAG',
          level: 'info',
          message: `project_search("${q.slice(0, 48)}")`,
          meta: { toolName: 'project_search' },
        });
        const res = await searchProjectRag(q, prefix, 6);
        if (!res.ok) return JSON.stringify(res);
        return res.chunks.length > 0
          ? res.chunks
              .map((c) => `${c.filePath}:${c.startLine}-${c.endLine}\n${c.snippet.slice(0, 1200)}`)
              .join('\n---\n')
          : 'Tidak ada potongan file yang cocok.';
      }

      if (name === 'project_read_file') {
        const fp = String(args.filePath || '').trim();
        const sLine = Number(args.startLine) || 1;
        const eLine = Number(args.endLine) || sLine + 140;
        onProgress?.({
          stage: 'RAG',
          level: 'info',
          message: `project_read_file(${fp}:${sLine}-${eLine})`,
          meta: { toolName: 'project_read_file' },
        });
        const res = await readProjectFile(fp, sLine, eLine);
        if (!res.ok) return JSON.stringify(res);
        return `FILE: ${res.filePath} (baris ${res.startLine}-${res.endLine} dari ${res.totalLines})\n${res.content}`;
      }

      if (name === 'project_list_files') {
        const dir = typeof args.directory === 'string' ? args.directory : undefined;
        onProgress?.({
          stage: 'RAG',
          level: 'info',
          message: `project_list_files(${dir || '.'})`,
          meta: { toolName: 'project_list_files' },
        });
        const res = await listProjectFiles(dir);
        return JSON.stringify(res);
      }

      if (name === 'memory_recall') {
        const q = String(args.query || '').toLowerCase();
        const matches = incomingMemories.filter(
          (m) => !q || m.key.toLowerCase().includes(q) || m.content.toLowerCase().includes(q)
        );
        onProgress?.({
          stage: 'MEM',
          level: 'info',
          message: `memory_recall: ${matches.length} entri cocok`,
          meta: { toolName: 'memory_recall' },
        });
        return JSON.stringify(matches);
      }

      if (name === 'memory_save') {
        const key = sanitizeMemoryText(String(args.key || ''), 48);
        const content = sanitizeMemoryText(String(args.content || ''), 240);
        const category = sanitizeMemoryText(String(args.category || 'fact'), 24);
        if (!key || !content) {
          return JSON.stringify({ ok: false, error: 'key dan content wajib diisi.' });
        }
        if (isSecretBearing(key) || isSecretBearing(content)) {
          return JSON.stringify({ ok: false, error: 'Konten rahasia (API key/token/password) tidak boleh disimpan di memori.' });
        }
        memoryUpdates.push({ key, content, category });
        onProgress?.({
          stage: 'MEM',
          level: 'success',
          message: `Menyimpan memori: ${key}`,
          detail: content.slice(0, 80),
          meta: { toolName: 'memory_save' },
        });
        return JSON.stringify({ ok: true, saved: { key, category } });
      }

      if (name === 'calculate') {
        const expr = String(args.expression || '').trim();
        const label = typeof args.label === 'string' ? args.label : '';
        const out = evaluateSafeExpression(expr);
        onProgress?.({
          stage: 'TOOL',
          level: out.ok ? 'success' : 'warn',
          message: `calculate(${expr.slice(0, 48)})`,
          detail: out.ok ? `= ${(out as { ok: true; value: number }).value}` : (out as { ok: false; error: string }).error,
          meta: { toolName: 'calculate' },
        });
        return JSON.stringify(out.ok ? { ok: true, label, expression: expr, value: out.value } : out);
      }

      return JSON.stringify({ ok: false, error: `Tool tidak dikenal: ${name}` });
    } catch (err: any) {
      return JSON.stringify({ ok: false, error: `Gagal menjalankan ${name}: ${err?.message || 'error'}` });
    }
  };

  // ---------- MULTI-STEP AGENTIC LOOP ----------
  const tools = selectToolsForPlan(plan);
  const maxToolRounds = plan.complexity === 'complex' ? 4 : 2;
  const userContent =
    preContextBlocks.length > 0
      ? `${params.prompt.trim()}\n\n${preContextBlocks.join('\n\n')}`
      : params.prompt.trim();

  const messages: ZrouterAgentMessage[] = [
    { role: 'system', content: agentSystemPrompt },
    { role: 'user', content: userContent },
  ];

  let nativeToolsEnabled = true;
  let finalText = '';
  let iterations = 0;

  for (let round = 1; round <= maxToolRounds; round++) {
    if (params.signal?.aborted) {
      return { ok: false, status: 499, error: 'Permintaan dibatalkan oleh klien.' };
    }
    iterations++;
    onProgress?.({
      stage: 'THINK',
      level: 'info',
      replaceKey: 'agent-think',
      message: round === 1 ? 'Menganalisis & menentukan langkah tool...' : `Penalaran tahap ${round}/${maxToolRounds}...`,
      meta: { iterations: round },
    });

    const stepMessages: ZrouterAgentMessage[] =
      !nativeToolsEnabled && round === 1
        ? [
            { role: 'system', content: `${agentSystemPrompt}\n\n${buildReActFallbackGuide(tools)}` },
            { role: 'user', content: userContent },
          ]
        : messages;

    const step = await callZrouterAgentStep({
      ctx,
      messages: stepMessages,
      tools: nativeToolsEnabled ? tools : undefined,
      toolChoice: nativeToolsEnabled ? 'auto' : undefined,
      stream: false,
      parentSignal: params.signal,
      preferredModelIndex,
      onProgress,
    });

    if (!step.ok) {
      const stepErr = step as { ok: false; status: number; error: string };
      if (preContextBlocks.length > 0 && !params.signal?.aborted) {
        onProgress?.({
          stage: 'FALLBACK',
          level: 'warn',
          message: 'Menyusun jawaban langsung dari konteks yang terkumpul...',
        });
        break;
      }
      return { ok: false, status: stepErr.status, error: stepErr.error };
    }

    preferredModelIndex = step.modelIndex;
    lastModel = step.model;
    lastModelName = step.modelName;
    lastResolvedModel = step.resolvedModel;
    lastFallbackFrom = step.fallbackFrom || lastFallbackFrom;
    lastTtfbMs = lastTtfbMs ?? step.ttfbMs;
    totalPromptTokens += step.promptTokens;
    totalCompletionTokens += step.completionTokens;

    if (step.toolsUnsupported && nativeToolsEnabled) {
      nativeToolsEnabled = false;
    }

    const activeCalls =
      step.toolCalls.length > 0
        ? step.toolCalls
        : extractFallbackToolCalls(step.content);

    if (activeCalls.length === 0) {
      finalText = stripFallbackToolCallTags(step.content).trim();
      break;
    }

    // Record assistant tool-call turn
    if (step.toolCalls.length > 0 && nativeToolsEnabled) {
      messages.push({ role: 'assistant', content: step.content || null, tool_calls: step.toolCalls });
    } else {
      messages.push({ role: 'assistant', content: step.content });
    }

    // Execute requested tools concurrently
    const toolOutputs = await Promise.all(
      activeCalls.slice(0, 4).map(async (tc) => ({
        tc,
        output: await executeSingleTool(tc),
      }))
    );

    for (const { tc, output } of toolOutputs) {
      if (nativeToolsEnabled && step.toolCalls.length > 0) {
        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          name: tc.function.name,
          content: output.slice(0, 3400),
        });
      } else {
        messages.push({
          role: 'user',
          content: `[HASIL TOOL ${tc.function.name}]\n${output.slice(0, 3400)}`,
        });
      }
    }
  }

  // Final streamed synthesis if the loop exhausted tool rounds or recovered from a tool-round disconnect
  if (!finalText) {
    iterations++;
    const synthMessages: ZrouterAgentMessage[] = [
      { role: 'system', content: agentSystemPrompt },
      {
        role: 'user',
        content: [
          params.prompt.trim(),
          preContextBlocks.join('\n\n'),
          'Susun jawaban akhir lengkap, cerdas, akurat, dan terstruktur berdasarkan konteks dan data di atas.',
        ]
          .filter(Boolean)
          .join('\n\n'),
      },
    ];
    let synth = await callZrouterAgentStep({
      ctx,
      messages: synthMessages,
      stream: true,
      parentSignal: params.signal,
      preferredModelIndex,
      onProgress,
    });
    if (!synth.ok && !params.signal?.aborted) {
      synth = await callZrouterAgentStep({
        ctx,
        messages: synthMessages,
        stream: false,
        parentSignal: params.signal,
        preferredModelIndex: 0,
        onProgress,
      });
    }
    if (!synth.ok) {
      const synthErr = synth as { ok: false; status: number; error: string };
      return { ok: false, status: synthErr.status, error: synthErr.error };
    }
    finalText = stripFallbackToolCallTags(synth.content).trim();
    lastModel = synth.model;
    lastModelName = synth.modelName;
    lastResolvedModel = synth.resolvedModel;
    lastFallbackFrom = synth.fallbackFrom || lastFallbackFrom;
    totalPromptTokens += synth.promptTokens;
    totalCompletionTokens += synth.completionTokens;
    lastTtfbMs = lastTtfbMs ?? synth.ttfbMs;
  }

  // ---------- SELF-VERIFICATION PASS ----------
  const verificationNotes: string[] = [];

  if (plan.needsCodeVerify || /```/.test(finalText)) {
    const codeCheck = verifyCodeBalance(finalText);
    if (!codeCheck.ok) {
      verificationNotes.push(...codeCheck.notes);
    }
  }

  const verified = verificationNotes.length === 0;
  onProgress?.({
    stage: 'VERIFY',
    level: verified ? 'success' : 'warn',
    message: verified ? 'Jawaban siap ditampilkan' : 'Pemeriksaan selesai dengan catatan',
    detail: verificationNotes.join(' • ') || undefined,
    meta: { iterations },
  });

  const finalized = await finalizeZrouterAgentSession(
    req,
    ctx,
    {
      model: lastModel,
      resolvedModel: lastResolvedModel,
      promptTokens: totalPromptTokens,
      completionTokens: totalCompletionTokens,
    },
    params.env
  );

  return {
    ok: true,
    text: finalText,
    model: lastModel,
    modelName: lastModelName,
    fallbackFrom: lastFallbackFrom,
    elapsedMs: Math.max(1, Date.now() - startedAt),
    ttfbMs: lastTtfbMs,
    promptTokens: totalPromptTokens,
    completionTokens: totalCompletionTokens,
    account: finalized.account,
    setCookieHeader: finalized.setCookieHeader,
    sessionToken: finalized.sessionToken,
    agentMeta: {
      mode,
      intent: plan.intent,
      planSteps: plan.planSteps,
      toolsUsed,
      iterations,
      verified,
      ...(verificationNotes.length > 0 ? { verificationNotes } : {}),
      memoryUpdates,
    },
  };
}
