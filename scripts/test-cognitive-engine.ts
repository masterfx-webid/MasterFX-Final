import assert from 'node:assert/strict';
import { classifyAiIntent } from '../src/utils/aiStructuredSchemas';
import {
  resolveCognitiveMode,
  runCognitiveEngine,
} from '../src/utils/aiCognitiveEngine';
import type { Candle } from '../src/types';

function makeCandles(count = 60, start = 2600): Candle[] {
  const out: Candle[] = [];
  let price = start;
  const baseTs = 1760000000;
  for (let i = 0; i < count; i++) {
    const delta = i % 3 === 0 ? -1.2 : 2.5;
    const open = price;
    const close = price + delta;
    out.push({
      time: baseTs + i * 300,
      open,
      high: Math.max(open, close) + 1.8,
      low: Math.min(open, close) - 1.5,
      close,
      volume: 100,
    });
    price = close;
  }
  return out;
}

console.log('1) Testing Cognitive Mode Routing...');
assert.equal(resolveCognitiveMode('thinking', 'halo', classifyAiIntent('halo')), 'thinking');
assert.equal(resolveCognitiveMode('fast', 'analisa xauusd lengkap', classifyAiIntent('analisa xauusd lengkap')), 'fast');
assert.equal(resolveCognitiveMode('auto', 'deep research xauusd dan berita nfp minggu ini', classifyAiIntent('deep research xauusd dan berita nfp minggu ini')), 'research');
assert.equal(resolveCognitiveMode('auto', 'perbaiki bug di server.ts dan cek dependency graph', classifyAiIntent('perbaiki bug di server.ts dan cek dependency graph')), 'agent');
assert.equal(resolveCognitiveMode('auto', 'halo', classifyAiIntent('halo')), 'fast');
console.log('   OK: Mode routing accurate');

console.log('2) Testing Hybrid RAG + Agentic Tools + Conflict Detection...');
const candles = makeCandles(80, 3500);
const livePrice = candles[candles.length - 1].close;
const res = runCognitiveEngine({
  query: 'Lakukan deep research setup buy emas XAUUSD dengan analisa OB, FVG, berita CPI, dan manajemen risiko jurnal',
  requestedMode: 'research',
  classification: classifyAiIntent('Lakukan deep research setup buy emas XAUUSD dengan analisa OB, FVG, berita CPI, dan manajemen risiko jurnal'),
  symbolCode: 'XAUUSDm',
  granularitySec: 300,
  livePrice,
  candles,
  smcData: {
    marketStructure: {
      trend: 'bullish',
      lastBreakLabel: 'BOS Bull',
      lastBreakDirection: 'bullish',
      labels: [],
      breaks: [],
      eqLevels: [],
      inducements: [],
      strongHigh: null,
      weakHigh: null,
      strongLow: null,
      weakLow: null,
      lastTime: candles[50].time,
    },
    orderBlocks: [{ type: 'Bull', top: livePrice - 6, bottom: livePrice - 12, breaker: false } as any],
    fvgGaps: [{ type: 'bullish', top: livePrice - 3, bottom: livePrice - 5, mitigated: false } as any],
    liquidityLevels: [],
  } as any,
  newsHeadlines: [
    { id: 'n1', title: 'Gold rally pauses after hawkish Fed signals', preview: 'Strong dollar and hawkish hike concerns push gold drop lower', source: 'Reuters' } as any,
    { id: 'n2', title: 'DXY jump weighs on bullion', preview: 'Traders see bearish drop risk ahead of CPI', source: 'Bloomberg' } as any,
  ],
  upcomingEvents: [
    { id: 'e1', country: 'USD', title: 'CPI YoY', impactLevel: 'high', forecast: '2.7%', previous: '2.6%', time: '19:30' } as any,
    { id: 'e2', country: 'USD', title: 'FOMC Rate Decision', impactLevel: 'high', forecast: '4.50%', previous: '4.50%', time: '01:00' } as any,
  ],
  journalBalance: 1000,
  journalEquity: 1000,
  journalOpenCount: 0,
  journalClosedTrades: [
    { symbol: 'XAUUSDm', profit: -25 },
    { symbol: 'XAUUSDm', profit: -15 },
    { symbol: 'XAUUSDm', profit: -20 },
  ],
  recentMessages: [
    { role: 'user', content: 'Sebelumnya saya fokus menunggu pullback di area demand M5.' },
  ],
});

assert.equal(res.resolvedMode, 'research');
assert.equal(res.reasoningEffort, 'high');
assert.ok(res.ragSources.length >= 4, `Expected >=4 RAG sources, got ${res.ragSources.length}`);
assert.ok(res.agentSteps.length >= 4, `Expected >=4 agent tool steps, got ${res.agentSteps.length}`);
assert.ok(res.conflicts.length >= 2, `Expected conflict detection (loss streak + macro/USD), got ${res.conflicts.length}`);
assert.ok(res.promptBlock.includes('DEEP RESEARCH'));
assert.ok(res.promptBlock.includes('[scan_market_structure]'));
assert.ok(res.promptBlock.includes('[calculate_risk_matrix]'));
assert.ok(res.promptBlock.includes('[evaluate_macro_catalysts]'));
assert.ok(res.promptBlock.includes('[audit_journal_metrics]'));
console.log(`   OK: ${res.ragSources.length} RAG sources, ${res.agentSteps.length} tools, ${res.conflicts.length} conflicts detected`);

console.log('3) Testing Fast Mode Overhead...');
const fast = runCognitiveEngine({
  query: 'halo',
  requestedMode: 'fast',
  classification: classifyAiIntent('halo'),
  symbolCode: 'XAUUSDm',
  granularitySec: 300,
  livePrice,
  candles,
});
assert.equal(fast.resolvedMode, 'fast');
assert.equal(fast.reasoningEffort, 'low');
assert.equal(fast.ragSources.length, 0);
assert.equal(fast.promptBlock, '');
console.log('   OK: Fast mode stays lightweight');

console.log('ALL COGNITIVE ENGINE TESTS PASSED!');
