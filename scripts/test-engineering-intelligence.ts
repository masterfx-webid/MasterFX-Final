import assert from 'node:assert/strict';
import { projectMapEngine } from '../src/backend/engineering/projectMapEngine';
import {
  recordProjectMemoryEntry,
  retrieveRelevantProjectContext,
} from '../src/backend/engineering/contextMemoryEngine';
import {
  classifyAiIntent,
  extractAndValidateStructuredJson,
  validateEngineeringPlan,
  validateReviewVerdict,
} from '../src/utils/aiStructuredSchemas';
import {
  buildPrecisionChartMapSummary,
  validateAiChartDrawings,
} from '../src/utils/aiChartMappingValidator';
import { detectModelCapabilities } from '../src/backend/routes/xemarux';
import type { Candle } from '../src/types';

console.log('1) Testing TypeScript AST Project Map Engine...');
const snap = projectMapEngine.buildOrRefresh(process.cwd(), true);
assert.ok(snap.fileCount > 20, `Expected >20 indexed files, got ${snap.fileCount}`);
assert.ok(snap.symbolCount > 100, `Expected >100 indexed AST symbols, got ${snap.symbolCount}`);
assert.ok(snap.edgeCount > 20, `Expected >20 dependency edges, got ${snap.edgeCount}`);
assert.ok(snap.files['src/backend/router.ts'], 'router.ts must be indexed');
assert.ok(snap.files['src/services/aiChatService.ts'], 'aiChatService.ts must be indexed');

const impact = projectMapEngine.analyzeImpact(['src/backend/routes/xemarux.ts']);
assert.ok(impact.directDependents.length >= 1, 'xemarux.ts should have direct dependents');
console.log(
  `   OK: ${snap.fileCount} files, ${snap.symbolCount} symbols, ${snap.edgeCount} edges, ${snap.apiRoutes.length} API routes, ${snap.circularDependencies.length} cycles`
);

console.log('2) Testing Hybrid Retrieval & Secret Scrubbing...');
const retrieval = retrieveRelevantProjectContext('xemarux streamWithXemarux fallback model');
assert.ok(retrieval.matches.length >= 1, 'Expected hybrid retrieval matches');
assert.ok(
  retrieval.matches.some((m) => m.relPath.includes('xemarux')),
  'Top retrieval matches should include xemarux.ts'
);
const mem = recordProjectMemoryEntry({
  kind: 'note',
  summary: 'Tested secret sk-router1234567890abcdef redaction',
  files: ['src/backend/routes/xemarux.ts'],
});
assert.ok(!mem.summary.includes('sk-router1234567890abcdef'), 'API key must be redacted in project memory');
console.log(`   OK: top match=${retrieval.matches[0].relPath} (score=${retrieval.matches[0].score})`);

console.log('3) Testing Intent Classifier & Structured Output Validators...');
const engIntent = classifyAiIntent('Tolong analisis dependency graph dan perbaiki bug TypeScript pada router.ts');
assert.equal(engIntent.intent, 'engineering');
assert.equal(engIntent.complexity, 'complex');
assert.equal(engIntent.requiresProjectMap, true);

const drawIntent = classifyAiIntent('Gambar zona OB dan FVG lengkap pada XAUUSD 5m');
assert.equal(drawIntent.intent, 'chart_draw');

const chatIntent = classifyAiIntent('halo');
assert.equal(chatIntent.complexity, 'simple');

const validPlanText = '```mfx-plan\n' + JSON.stringify({
  intent: 'Perbaiki routing model',
  understanding: 'Mendeteksi kapabilitas model sebelum mengirim request',
  taskDecomposition: ['Baca xemarux.ts', 'Tambahkan deteksi kapabilitas', 'Verifikasi tsc'],
  affectedFiles: [{ path: 'src/backend/routes/xemarux.ts', action: 'modify', reason: 'Model intelligence', riskLevel: 'medium' }],
  dependencies: ['src/backend/routes/aiChat.ts'],
  risks: ['Kompatibilitas gateway'],
  verificationSteps: ['tsc --noEmit'],
  confidence: 0.9,
}) + '\n```';
const planCheck = extractAndValidateStructuredJson(validPlanText, validateEngineeringPlan, 'mfx-plan');
assert.equal(planCheck.ok, true, `Plan validation failed: ${planCheck.errors.join('; ')}`);

const invalidPlanCheck = extractAndValidateStructuredJson('{"intent":"x"}', validateEngineeringPlan);
assert.equal(invalidPlanCheck.ok, false, 'Malformed plan must fail validation');

const validReview = extractAndValidateStructuredJson(
  JSON.stringify({
    approved: true,
    summary: 'Semua cek lolos',
    issues: [],
    securityChecks: ['Path traversal guard aktif'],
    compatibilityChecks: ['Cloudflare Worker kompatibel'],
    nextAction: 'finish',
  }),
  validateReviewVerdict
);
assert.equal(validReview.ok, true);
console.log('   OK: Intent classification & strict JSON schema validation passed');

console.log('4) Testing Chart Mapping Intelligence & Pre-Render Validator...');
const baseSec = 1767139200;
const mockCandles: Candle[] = Array.from({ length: 60 }, (_, i) => {
  const base = 2650 + Math.sin(i / 5) * 8 + i * 0.15;
  return {
    time: baseSec + i * 300,
    open: base - 0.5,
    high: base + 1.8,
    low: base - 1.6,
    close: base + 0.4,
    volume: 100 + i,
  };
});
const chartSummary = buildPrecisionChartMapSummary(mockCandles, 300, null, ['SMC MTF'], 2660);
assert.ok(chartSummary.includes('Total Candle: 60 bar'), 'Summary must include exact candle count');
assert.ok(chartSummary.includes('ATR(14)='), 'Summary must include ATR');

const validation = validateAiChartDrawings(
  [
    // Valid long position with inverted SL/TP (should repair!)
    { tool: 'long_position', entry: 2655, sl: 2665, tp: 2645, bar1: 50, bar2: 70, label: 'Long Setup' } as any,
    // Duplicate of same object (should deduplicate!)
    { tool: 'long_position', entry: 2655, sl: 2645, tp: 2665, bar1: 50, bar2: 70, label: 'Long Setup' } as any,
    // Absurd off-chart price (should reject!)
    { tool: 'horizontal_line', price1: 999999, label: 'Bad Line' } as any,
    // Valid box with swapped times (should repair!)
    { tool: 'rectangle', price1: 2650, price2: 2654, time1: baseSec + 50 * 300, time2: baseSec + 30 * 300, label: 'Demand' } as any,
  ],
  mockCandles,
  300,
  2656
);
assert.equal(validation.accepted.length, 2, `Expected 2 accepted objects, got ${validation.accepted.length}`);
assert.ok(validation.repairedCount >= 2, `Expected >=2 repairs, got ${validation.repairedCount}`);
assert.equal(validation.deduplicatedCount, 1, 'Expected 1 deduplicated object');
assert.equal(validation.rejectedCount, 1, 'Expected 1 rejected object');
console.log(
  `   OK: accepted=${validation.accepted.length}, repaired=${validation.repairedCount}, dedup=${validation.deduplicatedCount}, rejected=${validation.rejectedCount}`
);

console.log('5) Testing Model Intelligence Capabilities...');
const glmCaps = detectModelCapabilities('glm-5.3', 'balanced');
assert.equal(glmCaps.reasoning, true);
assert.equal(glmCaps.supportsTemperature, false);
const flashCaps = detectModelCapabilities('gpt-4o-mini', 'fast');
assert.equal(flashCaps.fast, true);
assert.equal(flashCaps.reasoning, false);
assert.equal(flashCaps.supportsTemperature, true);
console.log('   OK: Model capability detection accurate');

console.log('\nALL AI ENGINEERING INTELLIGENCE TESTS PASSED!');
