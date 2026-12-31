/**
 * MasterFX AI Structured Reasoning & Engineering Schemas
 * Pure TypeScript (zero Node/browser-specific deps) shared by frontend, Node server, and Workers.
 */

export type AiTaskIntent =
  | 'engineering'
  | 'chart_draw'
  | 'chart_analysis'
  | 'news_calendar'
  | 'journal'
  | 'general_chat';

export type AiTaskComplexity = 'simple' | 'moderate' | 'complex';

export interface AiIntentClassification {
  intent: AiTaskIntent;
  complexity: AiTaskComplexity;
  requiresReasoning: boolean;
  requiresProjectMap: boolean;
  requiresVerification: boolean;
  reasons: string[];
}

export interface AiEngineeringFileChange {
  path: string;
  action: 'read' | 'modify' | 'create' | 'delete';
  reason: string;
  riskLevel?: 'low' | 'medium' | 'high';
}

export interface AiEngineeringPlan {
  intent: string;
  understanding: string;
  taskDecomposition: string[];
  affectedFiles: AiEngineeringFileChange[];
  dependencies: string[];
  risks: string[];
  verificationSteps: string[];
  selfReflection?: string;
  confidence: number;
}

export interface AiExecutionReport {
  step: string;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
  summary: string;
  filesTouched: string[];
  diffNotes?: string[];
}

export interface AiReviewVerdict {
  approved: boolean;
  summary: string;
  issues: Array<{
    severity: 'info' | 'warning' | 'error';
    file?: string;
    message: string;
    suggestion?: string;
  }>;
  securityChecks: string[];
  compatibilityChecks: string[];
  nextAction: 'finish' | 'fix_and_reverify' | 'replan';
}

export interface AiVerificationDiagnostic {
  file: string;
  line: number;
  column: number;
  code: string;
  message: string;
}

export interface AiVerificationResult {
  check: 'typecheck' | 'build' | 'test_voice' | 'test_signals';
  command: string;
  passed: boolean;
  exitCode: number;
  durationMs: number;
  diagnostics: AiVerificationDiagnostic[];
  summary: string;
  stdoutTail: string;
  stderrTail: string;
}

export interface AiSchemaValidationResult<T> {
  ok: boolean;
  value?: T;
  errors: string[];
}

/**
 * Canonical JSON Schema specs shared with the LLM when requesting structured outputs.
 */
export const AI_ENGINEERING_PLAN_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'intent',
    'understanding',
    'taskDecomposition',
    'affectedFiles',
    'dependencies',
    'risks',
    'verificationSteps',
    'confidence',
  ],
  properties: {
    intent: { type: 'string', minLength: 3 },
    understanding: { type: 'string', minLength: 10 },
    taskDecomposition: {
      type: 'array',
      minItems: 1,
      items: { type: 'string' },
    },
    affectedFiles: {
      type: 'array',
      items: {
        type: 'object',
        required: ['path', 'action', 'reason'],
        properties: {
          path: { type: 'string' },
          action: { type: 'string', enum: ['read', 'modify', 'create', 'delete'] },
          reason: { type: 'string' },
          riskLevel: { type: 'string', enum: ['low', 'medium', 'high'] },
        },
      },
    },
    dependencies: { type: 'array', items: { type: 'string' } },
    risks: { type: 'array', items: { type: 'string' } },
    verificationSteps: { type: 'array', items: { type: 'string' } },
    selfReflection: { type: 'string' },
    confidence: { type: 'number', minimum: 0, maximum: 1 },
  },
} as const;

export const AI_REVIEW_VERDICT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'approved',
    'summary',
    'issues',
    'securityChecks',
    'compatibilityChecks',
    'nextAction',
  ],
  properties: {
    approved: { type: 'boolean' },
    summary: { type: 'string' },
    issues: {
      type: 'array',
      items: {
        type: 'object',
        required: ['severity', 'message'],
        properties: {
          severity: { type: 'string', enum: ['info', 'warning', 'error'] },
          file: { type: 'string' },
          message: { type: 'string' },
          suggestion: { type: 'string' },
        },
      },
    },
    securityChecks: { type: 'array', items: { type: 'string' } },
    compatibilityChecks: { type: 'array', items: { type: 'string' } },
    nextAction: { type: 'string', enum: ['finish', 'fix_and_reverify', 'replan'] },
  },
} as const;

const ENGINEERING_INTENT_PATTERN =
  /\b(?:kode|code|coding|bug|debug|error|fix|perbaiki\s+(?:kode|bug|error|api|server|route|file|komponen|fungsi|build|typescript|ts)|refactor|arsitektur|architecture|ast|symbol|dependency|dependensi|peta\s+kode|project\s+map|struktur\s+proyek|typescript|compiler|tsc|lint|build|compile|vite|esbuild|server\.ts|router\.ts|endpoint|api|database|sqlite|mysql|schema|json\s+schema|planner|executor|reviewer|unit\s+test|testing|verifikasi|audit\s+kode|review\s+kode|file\s+terdampak|fungsi\s+apa|di\s+mana\s+kode|bagaimana\s+alur\s+data)\b/i;

const CHART_DRAW_INTENT_PATTERN =
  /\b(?:gambar|gambarkan|lukis|tandai|marking|mark|plot|tarik\s+(?:garis|zona|trendline|fib)|gambar\s+(?:ob|fvg|bos|choch|sn[rp]|support|resistance|entry|sl|tp|long|short)|hapus\s+gambar|geser\s+gambar|ubah\s+gambar|rapikan\s+gambar|draw|zone|order\s*block|ifvg|fvg|liquidity)\b/i;

const CHART_ANALYSIS_INTENT_PATTERN =
  /\b(?:analisa|analisis|mapping|struktur\s+pasar|trend|tren|snr|smc|bos|choch|fvg|ifvg|ob|order\s*block|liquidity|entry|setup|scalp|swing|buy|sell|long|short|tp|sl|risk\s*reward|rr|candle|ohlc|xau|eurusd|gbpusd|btc|usd|gold|emas|indikator|ema|rsi|macd|atr)\b/i;

const NEWS_INTENT_PATTERN =
  /\b(?:berita|news|kalender|calendar|ekonomi|economic|nfp|cpi|fomc|fed|powell|suku\s+bunga|rilis\s+data|jadwal|high\s+impact)\b/i;

const JOURNAL_INTENT_PATTERN =
  /\b(?:jurnal|journal|winrate|win\s*rate|pnl|profit|loss|equity|balance|saldo|margin|drawdown|riwayat\s+trade|order\s+aktif|posisi\s+aktif|mt4|mt5)\b/i;

const VERIFICATION_REQUEST_PATTERN =
  /\b(?:verifikasi|verify|cek\s+build|test|pengujian|tsc|typecheck|lint|compile|validasi\s+kode|jalankan\s+test)\b/i;

const COMPLEX_SIGNAL_PATTERN =
  /\b(?:arsitektur|architecture|refactor|multi[- ]step|seluruh\s+(?:proyek|source|code|kode|aplikasi)|dependency\s+graph|ast|integrasi|migrasi|debug|root\s+cause|penyebab|kenapa\s+.*error|bandingkan|optimasi|keamanan|security|audit|mapping|full|lengkap|semua\s+indikator|rencana|plan|review)\b/i;

const SIMPLE_GREETING_PATTERN =
  /^(?:halo|hai|hi|hello|hey|p|tes|test|cek|ok|oke|makasih|terima\s+kasih|siapa\s+kamu|apa\s+kabar|selamat\s+(?:pagi|siang|sore|malam))[!.,?\s]*$/i;

/**
 * Classifies user intent, task complexity, and required intelligence subsystems.
 */
export function classifyAiIntent(rawQuery: string): AiIntentClassification {
  const q = String(rawQuery || '').trim();
  const reasons: string[] = [];

  if (!q || SIMPLE_GREETING_PATTERN.test(q) || q.length <= 12) {
    return {
      intent: 'general_chat',
      complexity: 'simple',
      requiresReasoning: false,
      requiresProjectMap: false,
      requiresVerification: false,
      reasons: ['Percakapan ringan atau sapaan singkat'],
    };
  }

  const hasEngineering = ENGINEERING_INTENT_PATTERN.test(q);
  const hasChartDraw = CHART_DRAW_INTENT_PATTERN.test(q);
  const hasChartAnalysis = CHART_ANALYSIS_INTENT_PATTERN.test(q);
  const hasNews = NEWS_INTENT_PATTERN.test(q);
  const hasJournal = JOURNAL_INTENT_PATTERN.test(q);
  const wantsVerify = VERIFICATION_REQUEST_PATTERN.test(q);
  const hasComplexSignal = COMPLEX_SIGNAL_PATTERN.test(q);
  const wordCount = q.split(/\s+/).filter(Boolean).length;

  let intent: AiTaskIntent = 'general_chat';
  if (hasEngineering && !(hasChartDraw && !/\b(?:file|kode|code|ts|tsx|engine|bug|function|api|build)\b/i.test(q))) {
    intent = 'engineering';
    reasons.push('Instruksi terkait engineering/source code/debugging/arsitektur');
  } else if (hasChartDraw) {
    intent = 'chart_draw';
    reasons.push('Instruksi menggambar atau memodifikasi objek pada chart');
  } else if (hasChartAnalysis) {
    intent = 'chart_analysis';
    reasons.push('Instruksi analisa teknikal/SMC/struktur pasar');
  } else if (hasJournal) {
    intent = 'journal';
    reasons.push('Instruksi terkait jurnal atau performa trading');
  } else if (hasNews) {
    intent = 'news_calendar';
    reasons.push('Instruksi terkait berita atau kalender ekonomi');
  } else {
    reasons.push('Pertanyaan umum trading atau aplikasi');
  }

  let complexity: AiTaskComplexity = 'moderate';
  if (
    intent === 'engineering' ||
    hasComplexSignal ||
    wordCount >= 28 ||
    (hasChartDraw && hasChartAnalysis)
  ) {
    complexity = 'complex';
    reasons.push('Membutuhkan penalaran multi-langkah & verifikasi terstruktur');
  } else if (wordCount <= 8 && !hasChartDraw && intent !== 'chart_analysis') {
    complexity = 'simple';
  }

  const requiresReasoning = complexity === 'complex' || intent === 'engineering' || intent === 'chart_draw';
  const requiresProjectMap = intent === 'engineering' || wantsVerify;
  const requiresVerification = wantsVerify || intent === 'engineering';

  return {
    intent,
    complexity,
    requiresReasoning,
    requiresProjectMap,
    requiresVerification,
    reasons,
  };
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((item) => typeof item === 'string');
}

export function validateEngineeringPlan(raw: unknown): AiSchemaValidationResult<AiEngineeringPlan> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['Plan harus berupa objek JSON.'] };
  }
  const obj = raw as Record<string, unknown>;

  if (typeof obj.intent !== 'string' || obj.intent.trim().length < 3) {
    errors.push('Field "intent" wajib berupa string minimal 3 karakter.');
  }
  if (typeof obj.understanding !== 'string' || obj.understanding.trim().length < 10) {
    errors.push('Field "understanding" wajib berupa string minimal 10 karakter.');
  }
  if (!isStringArray(obj.taskDecomposition) || obj.taskDecomposition.length === 0) {
    errors.push('Field "taskDecomposition" wajib array string tidak kosong.');
  }
  if (!Array.isArray(obj.affectedFiles)) {
    errors.push('Field "affectedFiles" wajib berupa array.');
  } else {
    obj.affectedFiles.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object') {
        errors.push(`affectedFiles[${idx}] harus objek.`);
        return;
      }
      const f = entry as Record<string, unknown>;
      if (typeof f.path !== 'string' || !f.path.trim()) {
        errors.push(`affectedFiles[${idx}].path wajib diisi.`);
      }
      if (!['read', 'modify', 'create', 'delete'].includes(String(f.action || ''))) {
        errors.push(`affectedFiles[${idx}].action harus salah satu: read|modify|create|delete.`);
      }
      if (typeof f.reason !== 'string' || !f.reason.trim()) {
        errors.push(`affectedFiles[${idx}].reason wajib diisi.`);
      }
      if (f.riskLevel !== undefined && !['low', 'medium', 'high'].includes(String(f.riskLevel))) {
        errors.push(`affectedFiles[${idx}].riskLevel tidak valid.`);
      }
    });
  }
  if (!isStringArray(obj.dependencies)) {
    errors.push('Field "dependencies" wajib berupa array string.');
  }
  if (!isStringArray(obj.risks)) {
    errors.push('Field "risks" wajib berupa array string.');
  }
  if (!isStringArray(obj.verificationSteps)) {
    errors.push('Field "verificationSteps" wajib berupa array string.');
  }
  if (typeof obj.confidence !== 'number' || !Number.isFinite(obj.confidence) || obj.confidence < 0 || obj.confidence > 1) {
    errors.push('Field "confidence" wajib berupa angka 0..1.');
  }
  if (obj.selfReflection !== undefined && typeof obj.selfReflection !== 'string') {
    errors.push('Field "selfReflection" jika ada wajib berupa string.');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value: obj as unknown as AiEngineeringPlan, errors: [] };
}

export function validateReviewVerdict(raw: unknown): AiSchemaValidationResult<AiReviewVerdict> {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['Review verdict harus berupa objek JSON.'] };
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.approved !== 'boolean') {
    errors.push('Field "approved" wajib boolean.');
  }
  if (typeof obj.summary !== 'string' || !obj.summary.trim()) {
    errors.push('Field "summary" wajib string tidak kosong.');
  }
  if (!Array.isArray(obj.issues)) {
    errors.push('Field "issues" wajib array.');
  } else {
    obj.issues.forEach((entry, idx) => {
      if (!entry || typeof entry !== 'object') {
        errors.push(`issues[${idx}] harus objek.`);
        return;
      }
      const iss = entry as Record<string, unknown>;
      if (!['info', 'warning', 'error'].includes(String(iss.severity || ''))) {
        errors.push(`issues[${idx}].severity harus info|warning|error.`);
      }
      if (typeof iss.message !== 'string' || !iss.message.trim()) {
        errors.push(`issues[${idx}].message wajib diisi.`);
      }
    });
  }
  if (!isStringArray(obj.securityChecks)) {
    errors.push('Field "securityChecks" wajib array string.');
  }
  if (!isStringArray(obj.compatibilityChecks)) {
    errors.push('Field "compatibilityChecks" wajib array string.');
  }
  if (!['finish', 'fix_and_reverify', 'replan'].includes(String(obj.nextAction || ''))) {
    errors.push('Field "nextAction" harus finish|fix_and_reverify|replan.');
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, value: obj as unknown as AiReviewVerdict, errors: [] };
}

/**
 * Extracts and validates a JSON object from fenced markdown or raw model output.
 */
export function extractAndValidateStructuredJson<T>(
  rawText: string,
  validator: (parsed: unknown) => AiSchemaValidationResult<T>,
  preferredFenceLang?: string
): AiSchemaValidationResult<T> {
  const source = String(rawText || '').trim();
  if (!source) {
    return { ok: false, errors: ['Output kosong.'] };
  }

  const candidates: string[] = [];
  if (preferredFenceLang) {
    const langRe = new RegExp(`\`\`\`${preferredFenceLang}\\s*([\\s\\S]*?)\`\`\``, 'gi');
    let m: RegExpExecArray | null;
    while ((m = langRe.exec(source)) !== null) {
      if (m[1]?.trim()) candidates.push(m[1].trim());
    }
  }
  const jsonFenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  let fm: RegExpExecArray | null;
  while ((fm = jsonFenceRe.exec(source)) !== null) {
    const body = (fm[1] || '').trim();
    if (body.startsWith('{') || body.startsWith('[')) {
      candidates.push(body);
    }
  }
  const firstBrace = source.indexOf('{');
  const lastBrace = source.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    candidates.push(source.slice(firstBrace, lastBrace + 1));
  }

  let lastErrors: string[] = ['Tidak ditemukan objek JSON valid dalam respons.'];
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      const checked = validator(parsed);
      if (checked.ok) return checked;
      lastErrors = checked.errors;
    } catch (err: any) {
      lastErrors = [`JSON tidak valid: ${err?.message || 'parse error'}`];
    }
  }
  return { ok: false, errors: lastErrors };
}

/**
 * Builds structured Planner -> Executor -> Reviewer instruction block for engineering tasks.
 */
export function buildEngineeringReasoningInstruction(): string {
  return [
    '=== MODE: AI ENGINEERING ASSISTANT PROFESIONAL (PLANNER • EXECUTOR • REVIEWER) ===',
    'Ikuti protokol rekayasa perangkat lunak berikut secara disiplin:',
    '1. DEEP UNDERSTANDING: Pahami maksud instruksi, batasan kompatibilitas, dan tujuan bisnis sebelum menyarankan perubahan.',
    '2. TASK DECOMPOSITION & PLANNER: Pecah masalah menjadi langkah terurut. Sebutkan file terdampak (berdasarkan peta AST & dependensi nyata yang diberikan), risiko regresi, dan dependensi antar-modul.',
    '3. SELF-REFLECTION: Periksa apakah rencana menduplikasi utilitas yang sudah ada, merusak kompatibilitas Cloudflare Worker / browser Vite, atau menyentuh keamanan (path traversal, secret, input validation).',
    '4. VERIFICATION DISCIPLINE: Jangan PERNAH mengklaim build/TypeScript/test berhasil kecuali hasil verifikasi aktual berstatus passed=true ada di konteks.',
    '5. STRUCTURED OUTPUT: Bila menyusun rencana perubahan kode, sertakan blok ```mfx-plan JSON valid sesuai skema berikut (hanya bila relevan dengan permintaan teknis):',
    '```json',
    JSON.stringify({
      intent: 'ringkasan tujuan',
      understanding: 'pemahaman masalah secara akurat',
      taskDecomposition: ['langkah 1', 'langkah 2'],
      affectedFiles: [{ path: 'src/...', action: 'modify', reason: 'alasan', riskLevel: 'low' }],
      dependencies: ['modul terkait'],
      risks: ['risiko kompatibilitas / regresi'],
      verificationSteps: ['tsc --noEmit', 'npm run build'],
      selfReflection: 'evaluasi apakah ada pendekatan lebih minimal & aman',
      confidence: 0.85,
    }),
    '```',
    'Jawab dalam Bahasa Indonesia yang jernih, terstruktur, langsung ke inti, dan tetap pertahankan keakuratan nama file/simbol/baris dari peta kode yang disediakan.',
  ].join('\n');
}
