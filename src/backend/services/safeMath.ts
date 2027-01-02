/**
 * Safe recursive-descent arithmetic evaluator for AI agent calculations.
 * Avoids eval() and new Function() completely.
 */

type Token =
  | { type: 'num'; value: number }
  | { type: 'op'; value: string }
  | { type: 'ident'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'comma' };

const MAX_EXPR_LEN = 240;
const MAX_DEPTH = 24;

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    if ('+-*/%^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dotCount = 0;
      while (i < expr.length && /[0-9.]/.test(expr[i])) {
        if (expr[i] === '.') dotCount++;
        if (dotCount > 1) throw new Error('Angka tidak valid.');
        numStr += expr[i++];
      }
      const value = Number(numStr);
      if (!Number.isFinite(value)) throw new Error('Angka di luar batas.');
      tokens.push({ type: 'num', value });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let ident = '';
      while (i < expr.length && /[a-zA-Z0-9_]/.test(expr[i])) {
        ident += expr[i++];
      }
      tokens.push({ type: 'ident', value: ident.toLowerCase() });
      continue;
    }
    throw new Error(`Karakter tidak didukung: "${ch}"`);
  }
  return tokens;
}

export function evaluateSafeExpression(rawExpr: string): { ok: true; value: number } | { ok: false; error: string } {
  const cleaned = String(rawExpr || '').trim();
  if (!cleaned) return { ok: false, error: 'Ekspresi kosong.' };
  if (cleaned.length > MAX_EXPR_LEN) {
    return { ok: false, error: 'Ekspresi terlalu panjang.' };
  }

  let tokens: Token[];
  try {
    tokens = tokenize(cleaned);
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal membaca ekspresi.' };
  }
  if (tokens.length === 0) return { ok: false, error: 'Ekspresi kosong.' };

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (depth: number): number => {
    if (depth > MAX_DEPTH) throw new Error('Ekspresi terlalu dalam.');
    let left = parseTerm(depth + 1);
    while (peek()?.type === 'op' && ((peek() as any).value === '+' || (peek() as any).value === '-')) {
      const op = (consume() as { type: 'op'; value: string }).value;
      const right = parseTerm(depth + 1);
      left = op === '+' ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (depth: number): number => {
    if (depth > MAX_DEPTH) throw new Error('Ekspresi terlalu dalam.');
    let left = parsePower(depth + 1);
    while (
      peek()?.type === 'op' &&
      ((peek() as any).value === '*' || (peek() as any).value === '/' || (peek() as any).value === '%')
    ) {
      const op = (consume() as { type: 'op'; value: string }).value;
      const right = parsePower(depth + 1);
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('Pembagian dengan nol.');
        left /= right;
      } else {
        if (right === 0) throw new Error('Modulo dengan nol.');
        left %= right;
      }
    }
    return left;
  };

  const parsePower = (depth: number): number => {
    if (depth > MAX_DEPTH) throw new Error('Ekspresi terlalu dalam.');
    const base = parseUnary(depth + 1);
    if (peek()?.type === 'op' && (peek() as any).value === '^') {
      consume();
      const exp = parsePower(depth + 1);
      const res = Math.pow(base, exp);
      if (!Number.isFinite(res)) throw new Error('Hasil pangkat tidak valid.');
      return res;
    }
    return base;
  };

  const parseUnary = (depth: number): number => {
    if (depth > MAX_DEPTH) throw new Error('Ekspresi terlalu dalam.');
    if (peek()?.type === 'op' && ((peek() as any).value === '+' || (peek() as any).value === '-')) {
      const op = (consume() as { type: 'op'; value: string }).value;
      const val = parseUnary(depth + 1);
      return op === '-' ? -val : val;
    }
    return parsePrimary(depth + 1);
  };

  const applyFunc = (name: string, args: number[]): number => {
    switch (name) {
      case 'abs':
        if (args.length !== 1) throw new Error('abs membutuhkan 1 argumen.');
        return Math.abs(args[0]);
      case 'sqrt':
        if (args.length !== 1 || args[0] < 0) throw new Error('sqrt membutuhkan 1 angka >= 0.');
        return Math.sqrt(args[0]);
      case 'floor':
        if (args.length !== 1) throw new Error('floor membutuhkan 1 argumen.');
        return Math.floor(args[0]);
      case 'ceil':
        if (args.length !== 1) throw new Error('ceil membutuhkan 1 argumen.');
        return Math.ceil(args[0]);
      case 'round': {
        if (args.length === 1) return Math.round(args[0]);
        if (args.length === 2) {
          const factor = Math.pow(10, Math.min(8, Math.max(0, Math.trunc(args[1]))));
          return Math.round(args[0] * factor) / factor;
        }
        throw new Error('round membutuhkan 1–2 argumen.');
      }
      case 'min':
        if (args.length < 1) throw new Error('min membutuhkan minimal 1 argumen.');
        return Math.min(...args);
      case 'max':
        if (args.length < 1) throw new Error('max membutuhkan minimal 1 argumen.');
        return Math.max(...args);
      case 'pow':
        if (args.length !== 2) throw new Error('pow membutuhkan 2 argumen.');
        return Math.pow(args[0], args[1]);
      case 'log':
        if (args.length !== 1 || args[0] <= 0) throw new Error('log membutuhkan angka > 0.');
        return Math.log(args[0]);
      default:
        throw new Error(`Fungsi tidak dikenal: "${name}"`);
    }
  };

  const parsePrimary = (depth: number): number => {
    if (depth > MAX_DEPTH) throw new Error('Ekspresi terlalu dalam.');
    const tok = peek();
    if (!tok) throw new Error('Ekspresi tidak lengkap.');
    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    if (tok.type === 'ident') {
      consume();
      if (tok.value === 'pi') return Math.PI;
      if (tok.value === 'e') return Math.E;
      if (peek()?.type !== 'lparen') {
        throw new Error(`Simbol tidak dikenal: "${tok.value}"`);
      }
      consume(); // '('
      const args: number[] = [];
      if (peek()?.type !== 'rparen') {
        while (true) {
          args.push(parseExpr(depth + 1));
          if (peek()?.type === 'comma') {
            consume();
            continue;
          }
          break;
        }
      }
      if (peek()?.type !== 'rparen') throw new Error('Tanda kurung tutup hilang.');
      consume(); // ')'
      return applyFunc(tok.value, args);
    }
    if (tok.type === 'lparen') {
      consume();
      const val = parseExpr(depth + 1);
      if (peek()?.type !== 'rparen') throw new Error('Tanda kurung tutup hilang.');
      consume();
      return val;
    }
    throw new Error('Token ekspresi tidak valid.');
  };

  try {
    const value = parseExpr(0);
    if (pos !== tokens.length) {
      return { ok: false, error: 'Terdapat token sisa yang tidak valid.' };
    }
    if (!Number.isFinite(value)) {
      return { ok: false, error: 'Hasil perhitungan bukan angka valid.' };
    }
    return { ok: true, value };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Gagal menghitung ekspresi.' };
  }
}
