/**
 * Persistent AI Memory Service (Client-Side)
 *
 * Stores durable user preferences, trading style notes, and explicit facts in
 * localStorage so the MasterFX AI Assistant recalls relevant context across
 * sessions. Strictly filters out credentials, API keys, tokens, and passwords.
 */

export type AiMemoryCategory = 'preference' | 'trading_style' | 'fact' | 'project_note';

export interface AiMemoryEntry {
  key: string;
  content: string;
  category: AiMemoryCategory | string;
  updatedAt: number;
}

const STORAGE_KEY = 'masterfx_ai_memory_v1';
const MAX_MEMORIES = 60;

const SECRET_RE =
  /(?:zr_[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{12,}|AIza[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{16,}|xox[baprs]-[A-Za-z0-9-]{10,}|Bearer\s+[A-Za-z0-9._-]{12,}|\b(?:api[_\s-]*key|secret[_\s-]*key|private[_\s-]*key|password|passwd|kata\s*sandi|access[_\s-]*token|refresh[_\s-]*token)\b\s*[:=]\s*\S+)/i;

function sanitizeText(raw: string, maxLen: number): string {
  return String(raw || '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[<>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function safeRead(): AiMemoryEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is AiMemoryEntry =>
          Boolean(m) &&
          typeof m.key === 'string' &&
          typeof m.content === 'string' &&
          !SECRET_RE.test(m.content)
      )
      .slice(0, MAX_MEMORIES);
  } catch {
    return [];
  }
}

function safeWrite(entries: AiMemoryEntry[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_MEMORIES)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getAllMemories(): AiMemoryEntry[] {
  return safeRead().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export function saveMemory(input: {
  key: string;
  content: string;
  category?: AiMemoryCategory | string;
}): boolean {
  const key = sanitizeText(input.key, 48).toLowerCase().replace(/\s+/g, '_');
  const content = sanitizeText(input.content, 240);
  const category = sanitizeText(input.category || 'fact', 24) || 'fact';
  if (!key || !content) return false;
  if (SECRET_RE.test(key) || SECRET_RE.test(content)) return false;

  const existing = safeRead().filter((m) => m.key !== key);
  existing.unshift({ key, content, category, updatedAt: Date.now() });
  safeWrite(existing);
  return true;
}

export function applyMemoryUpdates(
  updates?: Array<{ key: string; content: string; category?: string }>
): number {
  if (!Array.isArray(updates) || updates.length === 0) return 0;
  let saved = 0;
  for (const u of updates.slice(0, 8)) {
    if (u && typeof u.key === 'string' && typeof u.content === 'string') {
      if (saveMemory(u)) saved++;
    }
  }
  return saved;
}

export function recallRelevantMemories(query: string, limit = 6): AiMemoryEntry[] {
  const all = getAllMemories();
  if (all.length === 0) return [];
  const terms = Array.from(
    new Set(
      String(query || '')
        .toLowerCase()
        .replace(/[^a-z0-9_]+/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 3)
    )
  );
  if (terms.length === 0) return all.slice(0, limit);

  const scored = all.map((entry) => {
    const hay = `${entry.key} ${entry.category} ${entry.content}`.toLowerCase();
    let score = 0;
    for (const t of terms) {
      if (hay.includes(t)) score += 2;
    }
    if (entry.category === 'trading_style' || entry.category === 'preference') {
      score += 1;
    }
    return { entry, score };
  });

  scored.sort((a, b) => b.score - a.score || (b.entry.updatedAt || 0) - (a.entry.updatedAt || 0));
  return scored.slice(0, limit).map((s) => s.entry);
}

/**
 * Extracts explicit durable user facts/preferences from natural Indonesian/English prompts
 * (e.g. "ingat saya scalper XAUUSD di M5", "preferensi risiko saya 1% per trade").
 */
export function extractAndSaveMemoriesFromUserMessage(userMessage: string): AiMemoryEntry[] {
  const msg = String(userMessage || '').trim();
  if (msg.length < 10 || SECRET_RE.test(msg)) return [];
  const saved: AiMemoryEntry[] = [];

  const rememberMatch = msg.match(
    /(?:^|\b)(?:ingat(?:kan)?|simpan\s+(?:memori|catatan|preferensi)|remember(?:\s+that)?)\s*[:,-]?\s+(.{8,200})/i
  );
  if (rememberMatch && rememberMatch[1]) {
    const rawFact = sanitizeText(rememberMatch[1].replace(/[.!?]+$/, ''), 200);
    if (rawFact && !SECRET_RE.test(rawFact)) {
      const keySlug = rawFact
        .toLowerCase()
        .replace(/[^a-z0-9\s]+/g, '')
        .split(/\s+/)
        .slice(0, 4)
        .join('_') || 'catatan_pengguna';
      const category: AiMemoryCategory = /\b(scalp|swing|intraday|smc|ict|wyckoff|risiko|risk|rr|lot|timeframe|tf|pair|xau|eur|btc)\b/i.test(
        rawFact
      )
        ? 'trading_style'
        : 'preference';
      if (saveMemory({ key: keySlug, content: rawFact, category })) {
        saved.push({ key: keySlug, content: rawFact, category, updatedAt: Date.now() });
      }
    }
  }

  const riskMatch = msg.match(/\b(?:risiko|risk)\s+(?:saya|per\s+trade|maksimal)\s*(?:adalah|=|:)?\s*(\d+(?:[.,]\d+)?\s*%)/i);
  if (riskMatch && riskMatch[1]) {
    const content = `Risiko per trade pengguna: ${riskMatch[1]}`;
    if (saveMemory({ key: 'risiko_per_trade', content, category: 'trading_style' })) {
      saved.push({ key: 'risiko_per_trade', content, category: 'trading_style', updatedAt: Date.now() });
    }
  }

  const styleMatch = msg.match(/\b(?:saya|aku)\s+(?:adalah\s+)?(?:seorang\s+)?(scalper|day\s*trader|intraday\s*trader|swing\s*trader|position\s*trader)\b/i);
  if (styleMatch && styleMatch[1]) {
    const content = `Gaya trading pengguna: ${styleMatch[1]}`;
    if (saveMemory({ key: 'gaya_trading', content, category: 'trading_style' })) {
      saved.push({ key: 'gaya_trading', content, category: 'trading_style', updatedAt: Date.now() });
    }
  }

  return saved;
}

export function buildMemoryPromptBlock(memories: AiMemoryEntry[]): string {
  if (!Array.isArray(memories) || memories.length === 0) return '';
  return memories
    .slice(0, 8)
    .map((m) => `- [${m.category}] ${m.key}: ${m.content}`)
    .join('\n');
}

export function clearMemories(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}
