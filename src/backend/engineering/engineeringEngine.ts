/**
 * MasterFX Agentic Coding & Self-Verification Engine (Node.js only)
 * Provides Planner / Executor / Reviewer context building, structured JSON validation,
 * and an allowlisted self-verification runner (TypeScript check, build, tests).
 */

import { execFile } from 'node:child_process';
import path from 'node:path';
import type express from 'express';
import {
  classifyAiIntent,
  extractAndValidateStructuredJson,
  validateEngineeringPlan,
  validateReviewVerdict,
  buildEngineeringReasoningInstruction,
  type AiVerificationDiagnostic,
  type AiVerificationResult,
} from '../../utils/aiStructuredSchemas';
import { projectMapEngine } from './projectMapEngine';
import {
  formatMemorySummaryForPrompt,
  loadProjectMemory,
  recordProjectMemoryEntry,
  retrieveRelevantProjectContext,
} from './contextMemoryEngine';
import type { AiAgentToolStep, AiCitationSource } from '../../types/aiTrace';

type AllowedCheck = AiVerificationResult['check'];

const ALLOWED_CHECK_SPECS: Record<
  AllowedCheck,
  { cmd: string; args: string[]; label: string; timeoutMs: number }
> = {
  typecheck: {
    cmd: path.join(process.cwd(), 'node_modules', '.bin', 'tsc'),
    args: ['--noEmit'],
    label: 'tsc --noEmit',
    timeoutMs: 90_000,
  },
  build: {
    cmd: 'npm',
    args: ['run', 'build'],
    label: 'npm run build',
    timeoutMs: 120_000,
  },
  test_voice: {
    cmd: 'npm',
    args: ['test'],
    label: 'npm test',
    timeoutMs: 60_000,
  },
  test_signals: {
    cmd: 'npm',
    args: ['run', 'test:signals'],
    label: 'npm run test:signals',
    timeoutMs: 60_000,
  },
};

function parseTypeScriptDiagnostics(output: string): AiVerificationDiagnostic[] {
  const diagnostics: AiVerificationDiagnostic[] = [];
  const lines = String(output || '').split('\n');
  const re = /^([^\s:(]+)\((\d+),(\d+)\):\s+error\s+(TS\d+):\s*(.+)$/;
  for (const line of lines) {
    const m = line.trim().match(re);
    if (m) {
      diagnostics.push({
        file: m[1].replace(/\\/g, '/'),
        line: Number(m[2]),
        column: Number(m[3]),
        code: m[4],
        message: m[5].trim(),
      });
    }
  }
  return diagnostics.slice(0, 50);
}

export async function runAllowlistedVerification(
  check: AllowedCheck,
  rootDir: string = process.cwd()
): Promise<AiVerificationResult> {
  const spec = ALLOWED_CHECK_SPECS[check];
  const startedAt = Date.now();

  return new Promise<AiVerificationResult>((resolve) => {
    execFile(
      spec.cmd,
      spec.args,
      {
        cwd: path.resolve(rootDir),
        timeout: spec.timeoutMs,
        maxBuffer: 2 * 1024 * 1024,
        env: { ...process.env, CI: '1', FORCE_COLOR: '0' },
      },
      (err, stdout, stderr) => {
        const durationMs = Math.max(1, Date.now() - startedAt);
        const outStr = String(stdout || '');
        const errStr = String(stderr || '');
        const combined = `${outStr}\n${errStr}`;
        const exitCode =
          err && typeof (err as any).code === 'number'
            ? (err as any).code
            : err
              ? 1
              : 0;
        const passed = !err && exitCode === 0;
        const diagnostics = parseTypeScriptDiagnostics(combined);

        const summary = passed
          ? `${spec.label} LULUS (${Math.round(durationMs)} ms).`
          : diagnostics.length > 0
            ? `${spec.label} GAGAL: ${diagnostics.length} error TypeScript ditemukan.`
            : `${spec.label} GAGAL (exit code ${exitCode}).`;

        recordProjectMemoryEntry(
          {
            kind: 'verification',
            summary,
            files: diagnostics.slice(0, 6).map((d) => d.file),
            verified: passed,
          },
          rootDir
        );

        resolve({
          check,
          command: spec.label,
          passed,
          exitCode,
          durationMs,
          diagnostics,
          summary,
          stdoutTail: outStr.slice(-1200),
          stderrTail: errStr.slice(-1200),
        });
      }
    );
  });
}

function isAuthorizedEngineeringRequest(req: express.Request): boolean {
  const origin = String(req.headers.origin || '').trim();
  const host = String(req.headers.host || '').trim();
  const hasXemaruxSession =
    Boolean(String(req.headers['x-xemarux-session'] || '').trim()) ||
    /\bmfx_xrx_session=/.test(String(req.headers.cookie || ''));

  if (hasXemaruxSession) return true;
  if (!origin) {
    // Allow direct local/same-host server tooling checks
    return /^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(host);
  }
  try {
    const originHost = new URL(origin).host;
    return originHost === host;
  } catch {
    return false;
  }
}

export function buildCompactEngineeringContextPrompt(query: string): {
  contextText: string;
  matchedFiles: string[];
  matchedSymbols: string[];
  riskLevel: string;
} {
  const retrieval = retrieveRelevantProjectContext(query, {
    limit: 6,
    includeSnippets: true,
  });
  const topFiles = retrieval.matches.map((m) => m.relPath);
  const impact =
    topFiles.length > 0 ? projectMapEngine.analyzeImpact(topFiles.slice(0, 3)) : null;
  const memoryText = formatMemorySummaryForPrompt(process.cwd(), 4);

  const lines: string[] = [
    buildEngineeringReasoningInstruction(),
    '',
    '=== PETA PROYEK & AST INDEX (DATA AKTUAL WORKSPACE) ===',
    retrieval.mapSummary,
  ];

  if (impact) {
    lines.push(
      `Analisis Blast-Radius (${impact.targetFiles.join(', ')}): RISK=${impact.riskLevel.toUpperCase()} | Direct dependents: ${impact.directDependents.length} | Transitive: ${impact.transitiveDependents.length} | Layer: ${impact.affectedLayers.join(', ')}`
    );
  }

  if (retrieval.matches.length > 0) {
    lines.push('', '=== KONTEKS KODE RELEVAN (HYBRID RETRIEVAL) ===');
    for (const m of retrieval.matches) {
      const syms = m.matchedSymbols.length > 0 ? ` | Simbol: ${m.matchedSymbols.join(', ')}` : '';
      const deps =
        m.importedBy.length > 0 ? ` | Dipakai oleh: ${m.importedBy.slice(0, 4).join(', ')}` : '';
      const apis = m.apiRoutes.length > 0 ? ` | API: ${m.apiRoutes.slice(0, 3).join(', ')}` : '';
      lines.push(`\nFILE: ${m.relPath} (layer=${m.layer}, score=${m.score})${syms}${deps}${apis}`);
      if (m.snippet) {
        lines.push('```ts', m.snippet, '```');
      }
    }
  }

  if (memoryText) {
    lines.push('', '=== MEMORI PROYEK TERBARU ===', memoryText);
  }

  return {
    contextText: lines.join('\n').slice(0, 14_000),
    matchedFiles: topFiles,
    matchedSymbols: Array.from(
      new Set(retrieval.matches.flatMap((m) => m.matchedSymbols))
    ).slice(0, 16),
    riskLevel: impact?.riskLevel || 'low',
  };
}

/**
 * Registers safe Node-only AI Engineering Intelligence routes onto the Express app.
 * Kept outside src/backend/router.ts so Cloudflare Worker builds stay 100% pure.
 */
export function registerEngineeringRoutes(app: express.Express): void {
  // 1. Project AST Map Overview
  app.get('/api/ai/engineering/map', (req, res) => {
    if (!isAuthorizedEngineeringRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Sesi atau origin tidak diizinkan.' });
    }
    const force = req.query.refresh === '1' || req.query.refresh === 'true';
    const snap = projectMapEngine.buildOrRefresh(process.cwd(), force);
    const fileSummaries = Object.values(snap.files)
      .slice(0, 250)
      .map((f) => ({
        path: f.relPath,
        layer: f.layer,
        lines: f.lines,
        symbolCount: f.symbols.length,
        imports: f.resolvedImports,
        importedBy: f.importedBy,
        apiRoutes: [...f.apiRoutesDefined, ...f.apiCallsMade],
      }));
    return res.json({
      ok: true,
      indexedAt: snap.indexedAt,
      fileCount: snap.fileCount,
      symbolCount: snap.symbolCount,
      edgeCount: snap.edgeCount,
      layerCounts: snap.layerCounts,
      circularDependencies: snap.circularDependencies,
      apiRoutes: snap.apiRoutes.slice(0, 100),
      storageNodes: snap.storageNodes,
      files: fileSummaries,
    });
  });

  // 2. Hybrid Retrieval + Reasoning Context Package
  app.post('/api/ai/engineering/search', (req, res) => {
    if (!isAuthorizedEngineeringRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Sesi atau origin tidak diizinkan.' });
    }
    const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const limit = Number(req.body?.limit) || 6;
    if (!query) {
      return res.status(400).json({ ok: false, error: 'Parameter query diperlukan.' });
    }
    const intent = classifyAiIntent(query);
    const retrieval = retrieveRelevantProjectContext(query, {
      limit: Math.max(1, Math.min(12, limit)),
      includeSnippets: req.body?.includeSnippets !== false,
    });
    const promptPackage =
      req.body?.includePromptPackage === true
        ? buildCompactEngineeringContextPrompt(query)
        : null;

    return res.json({
      ok: true,
      intent,
      terms: retrieval.terms,
      mapSummary: retrieval.mapSummary,
      matches: retrieval.matches,
      ...(promptPackage
        ? {
            contextText: promptPackage.contextText,
            riskLevel: promptPackage.riskLevel,
          }
        : {}),
    });
  });

  // 3. Dependency Blast-Radius Impact Analysis
  app.post('/api/ai/engineering/impact', (req, res) => {
    if (!isAuthorizedEngineeringRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Sesi atau origin tidak diizinkan.' });
    }
    const rawFiles = Array.isArray(req.body?.files) ? req.body.files : [];
    const files = rawFiles.filter((f: unknown): f is string => typeof f === 'string' && f.trim().length > 0).slice(0, 20);
    if (files.length === 0) {
      return res.status(400).json({ ok: false, error: 'Parameter files (array string) diperlukan.' });
    }
    const impact = projectMapEngine.analyzeImpact(files);
    return res.json({ ok: true, impact });
  });

  // 4. Structured Planner/Reviewer Validation Endpoint
  app.post('/api/ai/engineering/validate-output', (req, res) => {
    if (!isAuthorizedEngineeringRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Sesi atau origin tidak diizinkan.' });
    }
    const schema = String(req.body?.schema || 'plan');
    const rawText = typeof req.body?.rawText === 'string' ? req.body.rawText : '';
    if (schema === 'review') {
      const checked = extractAndValidateStructuredJson(rawText, validateReviewVerdict, 'mfx-review');
      return res.json(checked);
    }
    const checked = extractAndValidateStructuredJson(rawText, validateEngineeringPlan, 'mfx-plan');
    return res.json(checked);
  });

  // 5. Persistent Project Memory (read & append, secret-scrubbed)
  app.get('/api/ai/engineering/memory', (req, res) => {
    if (!isAuthorizedEngineeringRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Sesi atau origin tidak diizinkan.' });
    }
    const store = loadProjectMemory();
    return res.json({ ok: true, updatedAt: store.updatedAt, entries: store.entries.slice(-30) });
  });

  app.post('/api/ai/engineering/memory', (req, res) => {
    if (!isAuthorizedEngineeringRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Sesi atau origin tidak diizinkan.' });
    }
    const kind = String(req.body?.kind || 'note');
    const summary = typeof req.body?.summary === 'string' ? req.body.summary.trim() : '';
    const files = Array.isArray(req.body?.files)
      ? req.body.files.filter((f: unknown): f is string => typeof f === 'string')
      : [];
    const verified = typeof req.body?.verified === 'boolean' ? req.body.verified : undefined;
    if (!['plan', 'note', 'verification', 'decision'].includes(kind) || !summary) {
      return res.status(400).json({ ok: false, error: 'Field kind dan summary wajib valid.' });
    }
    const saved = recordProjectMemoryEntry({
      kind: kind as 'plan' | 'note' | 'verification' | 'decision',
      summary,
      files,
      verified,
    });
    return res.json({ ok: true, entry: saved });
  });

  // 6. Real Allowlisted Self-Verification Runner
  app.post('/api/ai/engineering/verify', async (req, res) => {
    if (!isAuthorizedEngineeringRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Sesi atau origin tidak diizinkan.' });
    }
    const requestedRaw = Array.isArray(req.body?.checks) ? req.body.checks : ['typecheck'];
    const checks = requestedRaw
      .filter((c: unknown): c is AllowedCheck => typeof c === 'string' && c in ALLOWED_CHECK_SPECS)
      .slice(0, 4);
    if (checks.length === 0) {
      return res.status(400).json({
        ok: false,
        error: 'Parameter checks tidak valid. Pilihan: typecheck, build, test_voice, test_signals.',
      });
    }
    const results: AiVerificationResult[] = [];
    for (const check of checks) {
      const result = await runAllowlistedVerification(check);
      results.push(result);
    }
    const allPassed = results.every((r) => r.passed);
    return res.json({
      ok: true,
      allPassed,
      results,
    });
  });

  // 7. Deep RAG Research Package (AST + Dependency Graph + Project Memory with citations)
  app.post('/api/ai/engineering/research', (req, res) => {
    if (!isAuthorizedEngineeringRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Sesi atau origin tidak diizinkan.' });
    }
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 1200) : '';
    if (!query) {
      return res.status(400).json({ ok: false, error: 'Parameter query diperlukan.' });
    }
    const limit = Math.max(2, Math.min(12, Number(req.body?.limit) || 6));
    const startedAt = Date.now();
    const agentSteps: AiAgentToolStep[] = [];
    const sources: AiCitationSource[] = [];

    // Step 1: Hybrid AST + Symbol + 1-hop dependency graph retrieval
    const tAst = Date.now();
    const retrieval = retrieveRelevantProjectContext(query, {
      limit,
      includeSnippets: true,
    });
    agentSteps.push({
      tool: 'ast_hybrid_rag',
      status: retrieval.matches.length > 0 ? 'ok' : 'skipped',
      summary: `${retrieval.matches.length} file AST relevan ditemukan`,
      durationMs: Math.max(1, Date.now() - tAst),
      dataPoints: retrieval.matches.length,
    });

    retrieval.matches.forEach((m, idx) => {
      sources.push({
        id: `A${idx + 1}`,
        kind: 'ast',
        title: `${m.relPath} (${m.layer})`,
        snippet: (m.matchedSymbols.length > 0
          ? `Simbol: ${m.matchedSymbols.slice(0, 5).join(', ')}. `
          : '') + (m.snippet || '').slice(0, 180),
        score: m.score,
        ref: m.apiRoutes.length > 0 ? m.apiRoutes[0] : m.layer,
      });
    });

    // Step 2: Blast-radius dependency impact check
    const tImp = Date.now();
    const topFiles = retrieval.matches.slice(0, 3).map((m) => m.relPath);
    const impact = topFiles.length > 0 ? projectMapEngine.analyzeImpact(topFiles) : null;
    if (impact) {
      agentSteps.push({
        tool: 'blast_radius_analyzer',
        status: impact.riskLevel === 'high' ? 'warn' : 'ok',
        summary: `Risk=${impact.riskLevel.toUpperCase()} • ${impact.directDependents.length} direct / ${impact.transitiveDependents.length} transitive`,
        durationMs: Math.max(1, Date.now() - tImp),
        dataPoints: impact.directDependents.length + impact.transitiveDependents.length,
      });
    }

    // Step 3: Relevant persistent project memory (secret-scrubbed)
    const tMem = Date.now();
    const memoryStore = loadProjectMemory();
    const qTerms = new Set(retrieval.terms.map((t) => t.toLowerCase()));
    const matchedMemory = memoryStore.entries
      .filter((e) => {
        if (qTerms.size === 0) return false;
        const hay = `${e.summary} ${e.files.join(' ')}`.toLowerCase();
        for (const t of qTerms) {
          if (hay.includes(t)) return true;
        }
        return false;
      })
      .slice(-3);

    matchedMemory.forEach((m, idx) => {
      sources.push({
        id: `M${idx + 1}`,
        kind: 'memory',
        title: `Memori Proyek [${m.kind}]`,
        snippet: m.summary.slice(0, 200),
        score: m.verified === true ? 3.5 : 2.2,
        ref: m.files[0] || 'project-memory',
      });
    });
    agentSteps.push({
      tool: 'project_memory_rag',
      status: matchedMemory.length > 0 ? 'ok' : 'skipped',
      summary: `${matchedMemory.length} catatan memori relevan`,
      durationMs: Math.max(1, Date.now() - tMem),
      dataPoints: matchedMemory.length,
    });

    const promptPackage = buildCompactEngineeringContextPrompt(query);

    return res.json({
      ok: true,
      elapsedMs: Math.max(1, Date.now() - startedAt),
      sources,
      agentSteps,
      riskLevel: promptPackage.riskLevel,
      contextText: promptPackage.contextText,
      matchedFiles: promptPackage.matchedFiles,
      matchedSymbols: promptPackage.matchedSymbols,
    });
  });

  // 8. Allowlisted Read-Only Server Agentic Tool Runner
  app.post('/api/ai/engineering/tools', async (req, res) => {
    if (!isAuthorizedEngineeringRequest(req)) {
      return res.status(401).json({ ok: false, error: 'Sesi atau origin tidak diizinkan.' });
    }
    const tool = String(req.body?.tool || '').trim();
    const args = (req.body?.args && typeof req.body.args === 'object') ? req.body.args : {};
    const startedAt = Date.now();

    if (tool === 'ast_map_summary') {
      const snap = projectMapEngine.buildOrRefresh(process.cwd(), false);
      return res.json({
        ok: true,
        tool,
        durationMs: Math.max(1, Date.now() - startedAt),
        result: {
          fileCount: snap.fileCount,
          symbolCount: snap.symbolCount,
          edgeCount: snap.edgeCount,
          layerCounts: snap.layerCounts,
          circularCount: snap.circularDependencies.length,
          apiRouteCount: snap.apiRoutes.length,
        },
      });
    }

    if (tool === 'symbol_search') {
      const query = typeof args.query === 'string' ? args.query.trim().slice(0, 400) : '';
      if (!query) {
        return res.status(400).json({ ok: false, error: 'args.query diperlukan.' });
      }
      const retrieval = retrieveRelevantProjectContext(query, { limit: 6, includeSnippets: true });
      return res.json({
        ok: true,
        tool,
        durationMs: Math.max(1, Date.now() - startedAt),
        result: retrieval.matches,
      });
    }

    if (tool === 'impact_analysis') {
      const files = Array.isArray(args.files)
        ? args.files.filter((f: unknown): f is string => typeof f === 'string' && f.trim().length > 0).slice(0, 12)
        : [];
      if (files.length === 0) {
        return res.status(400).json({ ok: false, error: 'args.files diperlukan.' });
      }
      const impact = projectMapEngine.analyzeImpact(files);
      return res.json({
        ok: true,
        tool,
        durationMs: Math.max(1, Date.now() - startedAt),
        result: impact,
      });
    }

    if (tool === 'recent_memory') {
      const store = loadProjectMemory();
      return res.json({
        ok: true,
        tool,
        durationMs: Math.max(1, Date.now() - startedAt),
        result: store.entries.slice(-15),
      });
    }

    if (tool === 'verify_typecheck') {
      const result = await runAllowlistedVerification('typecheck');
      return res.json({
        ok: true,
        tool,
        durationMs: result.durationMs,
        result,
      });
    }

    return res.status(400).json({
      ok: false,
      error: 'Tool tidak diizinkan. Pilihan: ast_map_summary, symbol_search, impact_analysis, recent_memory, verify_typecheck.',
    });
  });
}
