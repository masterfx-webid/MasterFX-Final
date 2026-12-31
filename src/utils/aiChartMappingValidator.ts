/**
 * MasterFX Precision Chart Mapping Intelligence & Pre-Render Drawing Validator
 * Uses full loaded candle history, exact Unix timestamps, SMC structures, and active indicators
 * to anchor AI drawings accurately and validate/repair every object before rendering.
 */

import type { Candle, SmcCalculatedOutput } from '../types';
import type { RawAiChartDrawingCommand } from './aiChartDrawingEngine';

export interface ChartDrawingValidationReport {
  accepted: RawAiChartDrawingCommand[];
  repairedCount: number;
  rejectedCount: number;
  deduplicatedCount: number;
  warnings: string[];
}

export interface SwingAnchorPoint {
  kind: 'high' | 'low';
  index: number;
  timeSec: number;
  price: number;
}

function toUnixSec(value: number | undefined): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return value > 1e11 ? Math.round(value / 1000) : Math.round(value);
}

function formatUtcShort(timeSec: number): string {
  try {
    const d = new Date(timeSec * 1000);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mi = String(d.getUTCMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${mi}Z`;
  } catch {
    return String(timeSec);
  }
}

function fmtPrice(p: number, ref: number): string {
  if (!Number.isFinite(p)) return '0';
  if (ref >= 1000) return p.toFixed(2);
  if (ref >= 10) return p.toFixed(3);
  return p.toFixed(5);
}

function detectSwings(candles: Candle[], lookback: number, limit: number): SwingAnchorPoint[] {
  const n = candles.length;
  if (n < lookback * 2 + 1) return [];
  const swings: SwingAnchorPoint[] = [];
  for (let i = lookback; i < n - lookback; i++) {
    const hi = candles[i].high;
    const lo = candles[i].low;
    let isHigh = true;
    let isLow = true;
    for (let j = i - lookback; j <= i + lookback; j++) {
      if (j === i) continue;
      if (candles[j].high >= hi) isHigh = false;
      if (candles[j].low <= lo) isLow = false;
      if (!isHigh && !isLow) break;
    }
    const t = toUnixSec(Number(candles[i].time)) || 0;
    if (isHigh) swings.push({ kind: 'high', index: i, timeSec: t, price: hi });
    else if (isLow) swings.push({ kind: 'low', index: i, timeSec: t, price: lo });
  }
  return swings.slice(-limit);
}

function computeAtr(candles: Candle[], period = 14): number {
  const n = candles.length;
  if (n < 2) return 0;
  const start = Math.max(1, n - period);
  let sum = 0;
  let count = 0;
  for (let i = start; i < n; i++) {
    const c = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      c.high - c.low,
      Math.abs(c.high - prevClose),
      Math.abs(c.low - prevClose)
    );
    if (Number.isFinite(tr) && tr >= 0) {
      sum += tr;
      count += 1;
    }
  }
  return count > 0 ? sum / count : 0;
}

/**
 * Computes a compact, high-precision mapping summary over the ENTIRE loaded candle history
 * with real timestamps, bar indices, multi-scale swings, volatility, and SMC structures.
 */
export function buildPrecisionChartMapSummary(
  candles: Candle[],
  granularity: number,
  smcData?: SmcCalculatedOutput | null,
  activeIndicators: string[] = [],
  livePrice?: number | null
): string {
  if (!Array.isArray(candles) || candles.length === 0) {
    return '=== PETA PRESISI CHART ===\nBelum ada data candle yang dimuat.';
  }

  const n = candles.length;
  const first = candles[0];
  const last = candles[n - 1];
  const ref = (livePrice && livePrice > 0 ? livePrice : last.close) || 1;
  const firstSec = toUnixSec(Number(first.time)) || 0;
  const lastSec = toUnixSec(Number(last.time)) || 0;

  let absHigh = -Infinity;
  let absHighIdx = 0;
  let absLow = Infinity;
  let absLowIdx = 0;
  for (let i = 0; i < n; i++) {
    if (candles[i].high > absHigh) {
      absHigh = candles[i].high;
      absHighIdx = i;
    }
    if (candles[i].low < absLow) {
      absLow = candles[i].low;
      absLowIdx = i;
    }
  }

  const atr14 = computeAtr(candles, 14);
  const macroSwings = detectSwings(candles, Math.max(4, Math.min(18, Math.floor(n / 60))), 6);
  const recentSwings = detectSwings(candles, 3, 6);

  const lines: string[] = [
    '=== PETA PRESISI RIWAYAT CANDLE & ANCHOR WAKTU ASLI ===',
    `Total Candle: ${n} bar | TF: ${granularity}s | Index aktif terakhir: bar ${n - 1} (${lastSec}, ${formatUtcShort(lastSec)})`,
    `Rentang Riwayat: bar 0 (${firstSec}, ${formatUtcShort(firstSec)}) → bar ${n - 1} (${lastSec}, ${formatUtcShort(lastSec)})`,
    `Rentang Harga Global: LOW ${fmtPrice(absLow, ref)} (bar ${absLowIdx}, t=${toUnixSec(Number(candles[absLowIdx].time)) || 0}) .. HIGH ${fmtPrice(absHigh, ref)} (bar ${absHighIdx}, t=${toUnixSec(Number(candles[absHighIdx].time)) || 0})`,
    `Harga Terakhir: O=${fmtPrice(last.open, ref)} H=${fmtPrice(last.high, ref)} L=${fmtPrice(last.low, ref)} C=${fmtPrice(last.close, ref)} | ATR(14)=${fmtPrice(atr14, ref)}`,
  ];

  if (activeIndicators.length > 0) {
    lines.push(`Indikator Aktif: ${activeIndicators.slice(0, 12).join(', ')}`);
  }

  if (macroSwings.length > 0) {
    lines.push(
      `Swing Makro: ${macroSwings
        .map((s) => `${s.kind === 'high' ? 'SH' : 'SL'} ${fmtPrice(s.price, ref)}@bar${s.index}(t=${s.timeSec})`)
        .join(' | ')}`
    );
  }
  if (recentSwings.length > 0) {
    lines.push(
      `Swing Terkini: ${recentSwings
        .map((s) => `${s.kind === 'high' ? 'SH' : 'SL'} ${fmtPrice(s.price, ref)}@bar${s.index}(t=${s.timeSec})`)
        .join(' | ')}`
    );
  }

  if (smcData) {
    const ms = smcData.marketStructure;
    if (ms) {
      const msMeta: string[] = [];
      if (ms.trend) msMeta.push(`Trend=${ms.trend}`);
      if (ms.lastBreakLabel) msMeta.push(`Break Terakhir=${ms.lastBreakLabel}${ms.lastBreakDirection ? `(${ms.lastBreakDirection})` : ''}`);
      if (ms.strongHigh?.price) msMeta.push(`StrongH=${fmtPrice(ms.strongHigh.price, ref)}`);
      if (ms.strongLow?.price) msMeta.push(`StrongL=${fmtPrice(ms.strongLow.price, ref)}`);
      if (ms.weakHigh?.price) msMeta.push(`WeakH=${fmtPrice(ms.weakHigh.price, ref)}`);
      if (ms.weakLow?.price) msMeta.push(`WeakL=${fmtPrice(ms.weakLow.price, ref)}`);
      if (msMeta.length > 0) {
        lines.push(`Market Structure: ${msMeta.join(' | ')}`);
      }
      const recentBreaks = (ms.breaks || []).slice(-6);
      if (recentBreaks.length > 0) {
        lines.push(
          `Struktur BOS/CHoCH (${ms.breaks.length} total, terbaru): ${recentBreaks
            .map((st: any) => {
              const label = st.label || st.type || st.kind || 'BREAK';
              const dir = st.direction || st.bias || '';
              const price = typeof st.price === 'number' ? fmtPrice(st.price, ref) : '';
              const t = toUnixSec(Number(st.endTime ?? st.time ?? st.startTime));
              return `${label}${dir ? `(${dir})` : ''}${price ? `@${price}` : ''}${t ? `[t=${t}]` : ''}`;
            })
            .join(' | ')}`
        );
      }
    }

    const activeObs = (smcData.orderBlocks || []).filter((ob: any) => !ob?.mitigated).slice(-6);
    if (activeObs.length > 0) {
      lines.push(
        `Order Block Aktif: ${activeObs
          .map((ob: any) => {
            const lo = Number(ob.bottom ?? ob.low ?? ob.min ?? 0);
            const hi = Number(ob.top ?? ob.high ?? ob.max ?? 0);
            const t = toUnixSec(Number(ob.startTime ?? ob.time));
            return `${ob.type || ob.direction || 'OB'} ${fmtPrice(lo, ref)}-${fmtPrice(hi, ref)}${t ? `[t=${t}]` : ''}`;
          })
          .join(' | ')}`
      );
    }

    const activeFvgs = (smcData.fvgGaps || []).filter((g: any) => !g?.mitigated && !g?.filled).slice(-6);
    if (activeFvgs.length > 0) {
      lines.push(
        `FVG/iFVG Aktif: ${activeFvgs
          .map((g: any) => {
            const lo = Number(g.bottom ?? g.low ?? 0);
            const hi = Number(g.top ?? g.high ?? 0);
            const t = toUnixSec(Number(g.startTime ?? g.time));
            const tag = g.isInverted || g.inverted || /ifvg/i.test(String(g.type || '')) ? 'iFVG' : 'FVG';
            return `${tag}(${g.direction || g.type || ''}) ${fmtPrice(lo, ref)}-${fmtPrice(hi, ref)}${t ? `[t=${t}]` : ''}`;
          })
          .join(' | ')}`
      );
    }

    const liqs = (smcData.liquidityLevels || []).slice(-6);
    if (liqs.length > 0) {
      lines.push(
        `Liquidity Levels: ${liqs
          .map((l: any) => {
            const p = Number(l.price ?? l.level ?? 0);
            const t = toUnixSec(Number(l.time ?? l.startTime));
            return `${l.type || l.label || 'LIQ'}@${fmtPrice(p, ref)}${t ? `[t=${t}]` : ''}`;
          })
          .join(' | ')}`
      );
    }
  }

  lines.push(
    'ATURAN ANCHOR: Setiap objek gambar WAJIB memakai harga dan time1/time2 (Unix detik) atau bar1/bar2 nyata dari peta di atas. Untuk proyeksi ke kanan gunakan bar2 > bar_terakhir (mis. +6 s/d +20 bar). Jangan pernah menggambar harga fiktif di luar rentang wajar.'
  );

  return lines.join('\n');
}

const VALID_MUTATION_ACTIONS = new Set(['modify', 'delete', 'clear_all']);

function isFinitePositive(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}

/**
 * Validates, repairs, and deduplicates AI chart drawing commands BEFORE passing them to the renderer.
 * Prevents NaN coordinates, absurd off-chart prices, inverted SL/TP positions, and duplicate stacked objects.
 */
export function validateAiChartDrawings(
  rawCommands: RawAiChartDrawingCommand[],
  candles: Candle[],
  granularity: number,
  referencePrice: number
): ChartDrawingValidationReport {
  const accepted: RawAiChartDrawingCommand[] = [];
  const warnings: string[] = [];
  let repairedCount = 0;
  let rejectedCount = 0;
  let deduplicatedCount = 0;

  if (!Array.isArray(rawCommands) || rawCommands.length === 0) {
    return { accepted, repairedCount, rejectedCount, deduplicatedCount, warnings };
  }

  const n = Array.isArray(candles) ? candles.length : 0;
  const lastCandle = n > 0 ? candles[n - 1] : null;
  const ref = isFinitePositive(referencePrice)
    ? referencePrice
    : lastCandle && isFinitePositive(lastCandle.close)
      ? lastCandle.close
      : 0;

  let minHist = Infinity;
  let maxHist = -Infinity;
  let firstTimeSec = 0;
  let lastTimeSec = 0;
  if (n > 0) {
    firstTimeSec = toUnixSec(Number(candles[0].time)) || 0;
    lastTimeSec = toUnixSec(Number(candles[n - 1].time)) || 0;
    for (let i = 0; i < n; i++) {
      if (candles[i].low < minHist) minHist = candles[i].low;
      if (candles[i].high > maxHist) maxHist = candles[i].high;
    }
  }

  const safeMinPrice =
    Number.isFinite(minHist) && minHist > 0
      ? Math.min(minHist * 0.55, ref > 0 ? ref * 0.45 : minHist * 0.55)
      : ref > 0
        ? ref * 0.45
        : 0;
  const safeMaxPrice =
    Number.isFinite(maxHist) && maxHist > 0
      ? Math.max(maxHist * 1.45, ref > 0 ? ref * 1.85 : maxHist * 1.45)
      : ref > 0
        ? ref * 1.85
        : Number.POSITIVE_INFINITY;

  const isPriceInBand = (p: number) =>
    Number.isFinite(p) && p > 0 && p >= safeMinPrice && p <= safeMaxPrice;

  const stepSec = Math.max(1, Number(granularity) || 300);
  const maxFutureSec = lastTimeSec > 0 ? lastTimeSec + stepSec * 120 : 0;
  const seenFingerprints = new Set<string>();

  for (let i = 0; i < rawCommands.length; i++) {
    const src = rawCommands[i];
    if (!src || typeof src !== 'object') {
      rejectedCount += 1;
      continue;
    }

    const cmd: RawAiChartDrawingCommand = { ...src };
    const action = typeof cmd.action === 'string' ? cmd.action.trim().toLowerCase() : '';
    if (action && VALID_MUTATION_ACTIONS.has(action)) {
      // Mutation commands (modify/delete/clear_all) pass through with basic price sanity check
      if (typeof cmd.price1 === 'number' && !isPriceInBand(cmd.price1)) {
        delete cmd.price1;
        repairedCount += 1;
      }
      if (typeof cmd.price2 === 'number' && !isPriceInBand(cmd.price2)) {
        delete cmd.price2;
        repairedCount += 1;
      }
      accepted.push(cmd);
      continue;
    }

    const tool = String(cmd.tool || (cmd as any).toolId || '').trim().toLowerCase();
    if (!tool) {
      rejectedCount += 1;
      warnings.push(`Objek #${i + 1} ditolak: nama tool kosong.`);
      continue;
    }

    // Validate primary prices
    const priceFields: Array<'price1' | 'price2' | 'price3' | 'entry' | 'sl' | 'tp'> = [
      'price1',
      'price2',
      'price3',
      'entry',
      'sl',
      'tp',
    ];
    let hasInvalidPrice = false;
    for (const f of priceFields) {
      const val = (cmd as any)[f];
      if (val === undefined || val === null) continue;
      const num = Number(val);
      if (!Number.isFinite(num) || !isPriceInBand(num)) {
        if (f === 'price1' || f === 'entry') {
          hasInvalidPrice = true;
        } else {
          delete (cmd as any)[f];
          repairedCount += 1;
          warnings.push(`Objek ${tool} #${i + 1}: ${f} (${val}) di luar rentang wajar, dibersihkan.`);
        }
      } else {
        (cmd as any)[f] = num;
      }
    }
    if (hasInvalidPrice) {
      rejectedCount += 1;
      warnings.push(`Objek ${tool} #${i + 1} ditolak: harga utama tidak valid / di luar skala chart.`);
      continue;
    }

    // Repair inverted SL/TP for long_position / short_position
    const isLongPos = /long_position|buy_position|long_setup/.test(tool);
    const isShortPos = /short_position|sell_position|short_setup/.test(tool);
    if (isLongPos || isShortPos) {
      const entry = Number((cmd as any).entry ?? cmd.price1);
      const sl = Number((cmd as any).sl);
      const tp = Number((cmd as any).tp ?? cmd.price2);
      if (isFinitePositive(entry)) {
        if (isLongPos) {
          if (isFinitePositive(sl) && isFinitePositive(tp) && sl > entry && tp < entry) {
            (cmd as any).sl = tp;
            (cmd as any).tp = sl;
            repairedCount += 1;
            warnings.push(`Objek ${tool} #${i + 1}: SL/TP terbalik, otomatis dikoreksi.`);
          } else if (isFinitePositive(sl) && sl >= entry) {
            rejectedCount += 1;
            warnings.push(`Objek ${tool} #${i + 1} ditolak: SL BUY harus di bawah Entry.`);
            continue;
          } else if (isFinitePositive(tp) && tp <= entry) {
            rejectedCount += 1;
            warnings.push(`Objek ${tool} #${i + 1} ditolak: TP BUY harus di atas Entry.`);
            continue;
          }
        } else if (isShortPos) {
          if (isFinitePositive(sl) && isFinitePositive(tp) && sl < entry && tp > entry) {
            (cmd as any).sl = tp;
            (cmd as any).tp = sl;
            repairedCount += 1;
            warnings.push(`Objek ${tool} #${i + 1}: SL/TP terbalik, otomatis dikoreksi.`);
          } else if (isFinitePositive(sl) && sl <= entry) {
            rejectedCount += 1;
            warnings.push(`Objek ${tool} #${i + 1} ditolak: SL SELL harus di atas Entry.`);
            continue;
          } else if (isFinitePositive(tp) && tp >= entry) {
            rejectedCount += 1;
            warnings.push(`Objek ${tool} #${i + 1} ditolak: TP SELL harus di bawah Entry.`);
            continue;
          }
        }
      }
    }

    // Validate & clamp Unix time anchors when candle history is loaded
    if (firstTimeSec > 0 && lastTimeSec > 0) {
      for (const tf of ['time1', 'time2', 'time3'] as const) {
        const rawT = (cmd as any)[tf];
        if (rawT === undefined || rawT === null) continue;
        const sec = toUnixSec(Number(rawT));
        if (!sec) {
          delete (cmd as any)[tf];
          repairedCount += 1;
          continue;
        }
        if (sec < firstTimeSec - stepSec * 5) {
          (cmd as any)[tf] = firstTimeSec;
          repairedCount += 1;
        } else if (sec > maxFutureSec) {
          (cmd as any)[tf] = maxFutureSec;
          repairedCount += 1;
        } else {
          (cmd as any)[tf] = sec;
        }
      }
    }

    // Validate & clamp bar index offsets (allow forward projection up to +80 bars)
    if (n > 0) {
      for (const bf of ['bar1', 'bar2', 'bar3'] as const) {
        const rawB = (cmd as any)[bf];
        if (rawB === undefined || rawB === null) continue;
        const bNum = Number(rawB);
        if (!Number.isFinite(bNum)) {
          delete (cmd as any)[bf];
          repairedCount += 1;
          continue;
        }
        // Negative indices mean relative to end (handled by engine); keep reasonable range
        if (bNum < -n) {
          (cmd as any)[bf] = 0;
          repairedCount += 1;
        } else if (bNum > n - 1 + 80) {
          (cmd as any)[bf] = n - 1 + 40;
          repairedCount += 1;
        }
      }
    }

    // Ensure ordered time1 <= time2 when both present on range tools
    if (
      typeof cmd.time1 === 'number' &&
      typeof cmd.time2 === 'number' &&
      cmd.time2 < cmd.time1 &&
      /rectangle|box|zone|channel|range|position|fib|ruler/.test(tool)
    ) {
      const tmp = cmd.time1;
      cmd.time1 = cmd.time2;
      cmd.time2 = tmp;
      repairedCount += 1;
    }

    // Deduplicate identical stacked drawing objects
    const roundP = (v: unknown) =>
      typeof v === 'number' && Number.isFinite(v) ? (ref >= 100 ? v.toFixed(1) : v.toFixed(4)) : '';
    const fingerprint = [
      tool,
      roundP(cmd.price1 ?? (cmd as any).entry),
      roundP(cmd.price2 ?? (cmd as any).tp),
      roundP((cmd as any).sl),
      String(cmd.time1 ?? cmd.bar1 ?? ''),
      String(cmd.label || (cmd as any).text || '').trim().toLowerCase().slice(0, 24),
    ].join('|');

    if (seenFingerprints.has(fingerprint)) {
      deduplicatedCount += 1;
      continue;
    }
    seenFingerprints.add(fingerprint);

    accepted.push(cmd);
  }

  return {
    accepted,
    repairedCount,
    rejectedCount,
    deduplicatedCount,
    warnings: warnings.slice(0, 12),
  };
}
