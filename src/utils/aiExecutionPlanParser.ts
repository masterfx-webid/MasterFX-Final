import type { PenStroke } from '../components/MasterFxChart';

export type AiPlanLevelKind = 'entry' | 'sl' | 'tp';

export interface AiPlanLevel {
  key: string;
  kind: AiPlanLevelKind;
  label: string;
  price: number;
  color: string;
}

export interface ParsedAiExecutionPlan {
  side: 'BUY' | 'SELL' | null;
  levels: AiPlanLevel[];
}

export interface ParseAiExecutionPlanOptions {
  referencePrice: number;
  decimals: number;
  symbolCode?: string;
}

const COLOR_ENTRY = '#64748b';
const COLOR_SL = '#f23645';
const COLOR_TP = '#089981';

export const AI_PLAN_STROKE_ID_PREFIX = 'ai_plan_';

/**
 * Parse a numeric price string flexibly (supporting US `47,910.00`, ID `47.910,00`,
 * plain `47910.00`, `1.08540`, `2650,50`, etc.) using referencePrice to disambiguate
 * ambiguous 3-digit dot/comma separators.
 */
function parseFlexiblePrice(rawToken: string, referencePrice: number): number | null {
  const token = rawToken.trim().replace(/[^\d.,]/g, '');
  if (!token || !/\d/.test(token)) return null;

  const hasDot = token.includes('.');
  const hasComma = token.includes(',');

  let parsed: number = NaN;

  if (hasDot && hasComma) {
    const lastDot = token.lastIndexOf('.');
    const lastComma = token.lastIndexOf(',');
    if (lastDot > lastComma) {
      // e.g. 47,910.00 -> comma thousands, dot decimal
      parsed = Number(token.replace(/,/g, ''));
    } else {
      // e.g. 47.910,00 -> dot thousands, comma decimal
      parsed = Number(token.replace(/\./g, '').replace(',', '.'));
    }
  } else if (hasComma) {
    if (/^\d{1,3}(,\d{3})+$/.test(token)) {
      const asInt = Number(token.replace(/,/g, ''));
      const asDec = Number(token.replace(',', '.'));
      if (referencePrice > 0 && Number.isFinite(asInt) && Number.isFinite(asDec)) {
        const errInt = Math.abs(Math.log((asInt || 1e-9) / referencePrice));
        const errDec = Math.abs(Math.log((asDec || 1e-9) / referencePrice));
        parsed = errInt <= errDec ? asInt : asDec;
      } else {
        parsed = asInt;
      }
    } else {
      parsed = Number(token.replace(/,/g, '.'));
    }
  } else if (hasDot) {
    if (/^\d{1,3}(\.\d{3})+$/.test(token) && referencePrice > 0) {
      const asDec = Number(token);
      const asInt = Number(token.replace(/\./g, ''));
      if (Number.isFinite(asDec) && Number.isFinite(asInt) && asDec > 0 && asInt > 0) {
        const errDec = Math.abs(Math.log(asDec / referencePrice));
        const errInt = Math.abs(Math.log(asInt / referencePrice));
        parsed = errInt < errDec ? asInt : asDec;
      } else {
        parsed = asDec;
      }
    } else {
      parsed = Number(token);
    }
  } else {
    parsed = Number(token);
  }

  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function isValidPlanPrice(
  price: number,
  rawToken: string,
  referencePrice: number,
  decimals: number
): boolean {
  if (!Number.isFinite(price) || price <= 0) return false;

  // Reject bare small integers (e.g. "1", "2", "15", "50") on high-decimal FX pairs
  const hasDecimalOrSep = rawToken.includes('.') || rawToken.includes(',');
  if (!hasDecimalOrSep && decimals >= 2 && referencePrice > 0 && referencePrice < 20 && price < 20) {
    return false;
  }

  if (referencePrice > 0) {
    const minValid = referencePrice * 0.45;
    const maxValid = referencePrice * 2.2;
    if (price < minValid || price > maxValid) {
      return false;
    }
  }

  return true;
}

/**
 * Strip parenthetical commentary and technical indicator tokens (EMA 50, MA5, BB 15, TF M15, R:R 1:2, etc.)
 * from the value side of an execution plan bullet before extracting price numbers.
 */
function stripCommentaryAndNonPriceTokens(valuePart: string): string {
  let cleaned = valuePart;

  // Remove parenthetical remarks like "(memanfaatkan area pantulan di sekitar EMA 50 dan zona MA5 Low di 47885.76)."
  cleaned = cleaned.replace(/\([^)]*\)/g, ' ');

  // If an unclosed '(' remains after at least one digit already appeared before it, strip from '(' onward
  const openParenIdx = cleaned.indexOf('(');
  if (openParenIdx !== -1 && /\d/.test(cleaned.slice(0, openParenIdx))) {
    cleaned = cleaned.slice(0, openParenIdx);
  }

  // Strip indicator/timeframe/ratio noise that could contain numbers
  cleaned = cleaned
    .replace(/\b(?:ema|sma|ma|bb|rsi|macd|atr|stoch|adx|cci|tf|m|h|d|w)\s*\d+\b/gi, ' ')
    .replace(/\b\d+\s*(?:menit|jam|hari|minggu|detik|pips?|pip|poin|point|lot|%|persen|wib|wita|wit|utc)\b/gi, ' ')
    .replace(/\b(?:r\s*:\s*r|rr)\s*\d+(?:\.\d+)?\s*:\s*\d+(?:\.\d+)?\b/gi, ' ')
    .replace(/\b\d{1,2}\.\d{2}\s*(?:wib|wita|wit)\b/gi, ' ');

  return cleaned;
}

function extractPricesFromValueSegment(
  rawSegment: string,
  referencePrice: number,
  decimals: number
): number[] {
  const cleaned = stripCommentaryAndNonPriceTokens(rawSegment);
  // Also strip inline TP1/TP2/TP3/SL tags so digits attached to TP1/TP2 are never read as prices
  const withoutLabelDigits = cleaned.replace(/\b(?:tp|target|sl)\s*[1234]\b/gi, ' ');

  const matches = withoutLabelDigits.match(/\d+(?:[.,]\d+)*/g);
  if (!matches) return [];

  const prices: number[] = [];
  for (const tok of matches) {
    const parsed = parseFlexiblePrice(tok, referencePrice);
    if (parsed !== null && isValidPlanPrice(parsed, tok, referencePrice, decimals)) {
      if (!prices.some((p) => Math.abs(p - parsed) <= 1e-8)) {
        prices.push(parsed);
      }
    }
  }
  return prices;
}

function stripMarkdownWrappers(line: string): string {
  return line
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*\n]+)\*/g, '$1')
    .replace(/^\s*(?:[•\-\+\*]|\d+\.)\s+/, '')
    .trim();
}

function splitLineIntoClauses(rawLine: string): string[] {
  const cleaned = stripMarkdownWrappers(rawLine);
  if (!cleaned) return [];

  if (cleaned.includes('|')) {
    const parts = cleaned
      .split('|')
      .map((p) => p.trim())
      .filter(Boolean);
    const labelHits = parts.filter((p) =>
      /\b(?:entry|sl|stop\s*loss|invalidasi|tp|take\s*profit|target)\b/i.test(p)
    ).length;
    if (labelHits >= 2) {
      return parts;
    }
  }

  return [cleaned];
}

function detectSide(text: string): 'BUY' | 'SELL' | null {
  const planScopedMatch = text.match(
    /(?:rencana\s+eksekusi|setup|area\s+entry|zona\s+entry|entry)[^\n]{0,40}\b(BUY|SELL)\b/i
  );
  if (planScopedMatch) {
    return planScopedMatch[1].toUpperCase() === 'SELL' ? 'SELL' : 'BUY';
  }

  const buyTag = /\[(?:SCALP\s+|STRONG\s+)?BUY\]/i.test(text);
  const sellTag = /\[(?:SCALP\s+|STRONG\s+)?SELL\]/i.test(text);
  if (buyTag && !sellTag) return 'BUY';
  if (sellTag && !buyTag) return 'SELL';

  return null;
}

export function parseAiExecutionPlan(
  rawText: string,
  options: ParseAiExecutionPlanOptions
): ParsedAiExecutionPlan | null {
  if (!rawText || typeof rawText !== 'string') return null;

  const { referencePrice, decimals } = options;
  const normalized = rawText.replace(/\r\n/g, '\n');

  const hasExplicitPlanHeader =
    /\b(?:rencana\s+eksekusi|rencana\s+trading|setup\s+(?:eksekusi|entry|scalping|trading)|sinyal\s+scalping|area\s+entry|zona\s+entry)\b/i.test(
      normalized
    );

  const side = detectSide(normalized);

  const entryPrices: number[] = [];
  let slPrice: number | null = null;
  const tpEntries: Array<{ index: number | null; price: number }> = [];

  const rawLines = normalized.split('\n');
  for (const rawLine of rawLines) {
    // Skip existing MetaTrader ticket/account summary rows so we never misinterpret open trades as a new AI plan
    if (
      /\bTIKET\s*#|Floating\s*P\/L:|Margin\s+Level|Ekuitas\s+Akun/i.test(rawLine)
    ) {
      continue;
    }

    const clauses = splitLineIntoClauses(rawLine);
    for (const clause of clauses) {
      let labelPart = '';
      let valuePart = '';

      const colonIdx = clause.indexOf(':');
      if (colonIdx > 0 && colonIdx <= 64) {
        labelPart = clause.slice(0, colonIdx).trim();
        valuePart = clause.slice(colonIdx + 1).trim();
      } else {
        const inlineMatch = clause.match(
          /^((?:area\s+entry|zona\s+entry|entry(?:\s+(?:buy|sell|limit|stop|instant|point|area|zone))?|stop\s*loss|invalidasi|cut\s*loss|sl|target\s*take\s*profit|take\s*profit|target\s*tp|target\s*profit|tp\s*[1234]?)(?:\s*\([^)]*\))?(?:\s*[1234])?)\s+(?:di|pada|sekitar|=|->|-)\s+(.+)$/i
        );
        if (inlineMatch) {
          labelPart = inlineMatch[1].trim();
          valuePart = inlineMatch[2].trim();
        }
      }

      if (!labelPart || !valuePart) continue;
      if (/^(?:belum\s+diset|tidak\s+ada|tanpa|none|-)$/i.test(valuePart)) continue;

      const isSl = /\b(?:stop\s*loss|sl|invalidasi|cut\s*loss)\b/i.test(labelPart);
      const isTp =
        !isSl &&
        /\b(?:take\s*profit|target\s*tp|target\s*profit|tp\s*[1234]?|target\s*[1234])\b/i.test(
          labelPart
        );
      const isEntry =
        !isSl &&
        !isTp &&
        /\b(?:area\s*entry|zona\s*entry|entry\s*area|entry\s*zone|entry\s*buy|entry\s*sell|harga\s*entry|titik\s*entry|entry\s*point|entry\s*limit|entry\s*stop|entry\s*instant|reentry|entry)\b/i.test(
          labelPart
        );

      if (!isSl && !isTp && !isEntry) continue;

      if (isSl) {
        if (slPrice === null) {
          const prices = extractPricesFromValueSegment(valuePart, referencePrice, decimals);
          if (prices.length > 0) {
            slPrice = prices[0];
          }
        }
        continue;
      }

      if (isTp) {
        // Check if valuePart itself embeds multiple labeled TPs like "TP1 47980, TP2 48135"
        const inlineTpMatches = Array.from(
          stripCommentaryAndNonPriceTokens(valuePart).matchAll(
            /\b(?:tp|target)\s*([1234])\s*[:=\-]?\s*(?:di\s+)?(\d+(?:[.,]\d+)*)/gi
          )
        );
        if (inlineTpMatches.length > 0) {
          for (const m of inlineTpMatches) {
            const idxNum = Number(m[1]);
            const parsed = parseFlexiblePrice(m[2], referencePrice);
            if (
              parsed !== null &&
              isValidPlanPrice(parsed, m[2], referencePrice, decimals) &&
              !tpEntries.some((t) => Math.abs(t.price - parsed) <= 1e-8)
            ) {
              tpEntries.push({
                index: Number.isInteger(idxNum) ? idxNum : null,
                price: parsed,
              });
            }
          }
          continue;
        }

        const labelIdxMatch = labelPart.match(/\b(?:take\s*profit|tp|target)\s*([1234])\b/i);
        const explicitIdx = labelIdxMatch ? Number(labelIdxMatch[1]) : null;
        const prices = extractPricesFromValueSegment(valuePart, referencePrice, decimals);

        for (let i = 0; i < prices.length; i++) {
          const px = prices[i];
          if (!tpEntries.some((t) => Math.abs(t.price - px) <= 1e-8)) {
            tpEntries.push({
              index: prices.length === 1 ? explicitIdx : i + 1,
              price: px,
            });
          }
        }
        continue;
      }

      if (isEntry) {
        const prices = extractPricesFromValueSegment(valuePart, referencePrice, decimals);
        for (const px of prices) {
          if (entryPrices.length < 2 && !entryPrices.some((p) => Math.abs(p - px) <= 1e-8)) {
            entryPrices.push(px);
          }
        }
      }
    }
  }

  const totalExtracted =
    entryPrices.length + (slPrice !== null ? 1 : 0) + tpEntries.length;

  // Must include at least SL or TP, and enough plan evidence so casual Q&A never draws stray lines
  const hasSlOrTp = slPrice !== null || tpEntries.length > 0;
  if (!hasSlOrTp) return null;
  if (totalExtracted < 2 && !hasExplicitPlanHeader) return null;

  const levels: AiPlanLevel[] = [];

  if (entryPrices.length === 1) {
    const entryLabel =
      side === 'BUY' ? 'AI Entry Buy' : side === 'SELL' ? 'AI Entry Sell' : 'AI Entry';
    levels.push({
      key: 'entry_1',
      kind: 'entry',
      label: entryLabel,
      price: entryPrices[0],
      color: COLOR_ENTRY,
    });
  } else if (entryPrices.length >= 2) {
    const prefix =
      side === 'BUY' ? 'AI Entry Buy' : side === 'SELL' ? 'AI Entry Sell' : 'AI Entry';
    levels.push({
      key: 'entry_1',
      kind: 'entry',
      label: `${prefix} 1`,
      price: entryPrices[0],
      color: COLOR_ENTRY,
    });
    levels.push({
      key: 'entry_2',
      kind: 'entry',
      label: `${prefix} 2`,
      price: entryPrices[1],
      color: COLOR_ENTRY,
    });
  }

  if (slPrice !== null) {
    levels.push({
      key: 'sl',
      kind: 'sl',
      label: 'AI SL',
      price: slPrice,
      color: COLOR_SL,
    });
  }

  const tpList = tpEntries.slice(0, 4);
  for (let i = 0; i < tpList.length; i++) {
    const tp = tpList[i];
    const tpNum = tp.index ?? i + 1;
    const label = tpList.length === 1 && tp.index === null ? 'AI TP' : `AI TP ${tpNum}`;
    levels.push({
      key: `tp_${tpNum}_${i}`,
      kind: 'tp',
      label,
      price: tp.price,
      color: COLOR_TP,
    });
  }

  if (levels.length === 0) return null;

  return {
    side,
    levels,
  };
}

export function buildAiPlanPenStrokes(
  symbolId: string,
  plan: ParsedAiExecutionPlan
): PenStroke[] {
  return plan.levels.map((level) => ({
    id: `${AI_PLAN_STROKE_ID_PREFIX}${symbolId}_${level.key}`,
    color: level.color,
    width: 1,
    type: 'horizontal',
    toolId: 'horizontal',
    labelText: level.label,
    textColor: level.color,
    fontSize: 9.5,
    textBold: true,
    textHAlign: 'left',
    textVAlign: 'top',
    showPriceLabels: true,
    showLabel: true,
    lineStyle: 'SOLID',
    lineOpacity: 1,
    extendLeft: true,
    extendRight: true,
    points: [
      {
        x: 0,
        y: 0,
        time: null,
        price: level.price,
        logical: null,
      },
    ],
  }));
}
