/**
 * MasterFX Context Intelligence & Project Memory (Node.js only)
 * Combines hybrid retrieval (exact symbol + path + BM25 lexical + 1-hop dependency graph)
 * with persistent secret-scrubbed project memory for cross-session continuity.
 */

import fs from 'node:fs';
import path from 'node:path';
import { projectMapEngine, type IndexedFileNode } from './projectMapEngine';

export interface HybridRetrievalMatch {
  relPath: string;
  score: number;
  layer: IndexedFileNode['layer'];
  matchedSymbols: string[];
  imports: string[];
  importedBy: string[];
  apiRoutes: string[];
  snippet: string;
}

export interface ProjectMemoryEntry {
  id: string;
  timestamp: number;
  kind: 'plan' | 'note' | 'verification' | 'decision';
  summary: string;
  files: string[];
  verified?: boolean;
}

interface ProjectMemoryStore {
  version: number;
  updatedAt: number;
  entries: ProjectMemoryEntry[];
}

const MEMORY_MAX_ENTRIES = 60;
const MEMORY_REL_PATH = path.join('data', 'ai-project-memory.json');

const SECRET_SCRUB_PATTERNS = [
  /sk-[a-zA-Z0-9_-]{12,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
  /Bearer\s+[A-Za-z0-9._-]{16,}/gi,
  /(?:api[_-]?key|secret|token|password)\s*[:=]\s*['"]?[^\s'",}]+/gi,
];

function scrubSecrets(input: string): string {
  let out = String(input || '');
  for (const re of SECRET_SCRUB_PATTERNS) {
    out = out.replace(re, '[REDACTED]');
  }
  return out.slice(0, 1200);
}

function tokenizeQuery(query: string): string[] {
  const stopWords = new Set([
    'yang',
    'dan',
    'atau',
    'di',
    'ke',
    'dari',
    'untuk',
    'pada',
    'dengan',
    'ini',
    'itu',
    'adalah',
    'agar',
    'buat',
    'cek',
    'perbaiki',
    'tolong',
    'bisa',
    'the',
    'and',
    'for',
    'with',
    'from',
    'that',
    'this',
    'how',
  ]);
  return Array.from(
    new Set(
      String(query || '')
        .toLowerCase()
        .replace(/[^a-z0-9_./-]+/g, ' ')
        .split(/\s+/)
        .map((t) => t.trim())
        .filter((t) => t.length >= 2 && !stopWords.has(t))
    )
  ).slice(0, 24);
}

function readFocusedSnippet(rootDir: string, relPath: string, terms: string[]): string {
  const absPath = path.resolve(rootDir, relPath);
  if (!absPath.startsWith(path.resolve(rootDir) + path.sep)) return '';
  try {
    const content = fs.readFileSync(absPath, 'utf8');
    const lines = content.split('\n');
    let bestLine = 0;
    let bestHits = -1;
    for (let i = 0; i < lines.length; i++) {
      const lower = lines[i].toLowerCase();
      let hits = 0;
      for (const t of terms) {
        if (lower.includes(t)) hits += 1;
      }
      if (hits > bestHits) {
        bestHits = hits;
        bestLine = i;
      }
    }
    const start = Math.max(0, bestLine - 4);
    const end = Math.min(lines.length, start + 18);
    return lines
      .slice(start, end)
      .map((line, idx) => `${start + idx + 1}: ${line.slice(0, 140)}`)
      .join('\n');
  } catch {
    return '';
  }
}

/**
 * Hybrid retrieval combining symbol index, path match, lexical term density,
 * and 1-hop dependency-graph neighbor boosting.
 */
export function retrieveRelevantProjectContext(
  query: string,
  options: { rootDir?: string; limit?: number; includeSnippets?: boolean } = {}
): {
  matches: HybridRetrievalMatch[];
  terms: string[];
  mapSummary: string;
} {
  const rootDir = options.rootDir || process.cwd();
  const limit = Math.max(1, Math.min(16, options.limit || 8));
  const includeSnippets = options.includeSnippets !== false;
  const snapshot = projectMapEngine.buildOrRefresh(rootDir);
  const terms = tokenizeQuery(query);
  const files = Object.values(snapshot.files);

  if (terms.length === 0) {
    return {
      matches: [],
      terms: [],
      mapSummary: projectMapEngine.summarizeForPrompt(rootDir),
    };
  }

  // Document frequency for simple IDF weighting
  const df = new Map<string, number>();
  for (const term of terms) {
    let count = 0;
    for (const f of files) {
      if (f.searchTokens.includes(term)) count += 1;
    }
    df.set(term, count);
  }

  const N = Math.max(1, files.length);
  const baseScores = new Map<string, { score: number; matchedSymbols: string[] }>();

  for (const f of files) {
    let score = 0;
    const matchedSymbols: string[] = [];
    const lowerPath = f.relPath.toLowerCase();

    for (const term of terms) {
      const docFreq = df.get(term) || 0;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));

      if (lowerPath.includes(term)) {
        score += 4.5 * idf;
      }
      for (const sym of f.symbols) {
        const lowerSym = sym.name.toLowerCase();
        if (lowerSym === term) {
          score += 7.5 * idf;
          if (!matchedSymbols.includes(sym.name)) matchedSymbols.push(sym.name);
        } else if (lowerSym.includes(term)) {
          score += 3.0 * idf;
          if (!matchedSymbols.includes(sym.name)) matchedSymbols.push(sym.name);
        }
      }
      if (f.searchTokens.includes(term)) {
        score += 1.4 * idf;
      }
    }

    if (score > 0) {
      baseScores.set(f.relPath, { score, matchedSymbols: matchedSymbols.slice(0, 8) });
    }
  }

  // 1-hop dependency-graph neighbor expansion boost
  const finalScores = new Map<string, { score: number; matchedSymbols: string[] }>();
  for (const [rel, entry] of baseScores.entries()) {
    finalScores.set(rel, { ...entry });
  }
  const topSeeds = Array.from(baseScores.entries())
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, 5);

  for (const [seedPath, seedInfo] of topSeeds) {
    const node = snapshot.files[seedPath];
    if (!node) continue;
    const boost = seedInfo.score * 0.18;
    const neighbors = [...node.resolvedImports, ...node.importedBy].slice(0, 10);
    for (const nb of neighbors) {
      if (!snapshot.files[nb]) continue;
      const cur = finalScores.get(nb);
      if (cur) {
        cur.score += boost;
      } else {
        finalScores.set(nb, { score: boost * 0.8, matchedSymbols: [] });
      }
    }
  }

  const ranked = Array.from(finalScores.entries())
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, limit);

  const matches: HybridRetrievalMatch[] = ranked.map(([relPath, info]) => {
    const node = snapshot.files[relPath];
    return {
      relPath,
      score: Number(info.score.toFixed(2)),
      layer: node.layer,
      matchedSymbols: info.matchedSymbols,
      imports: node.resolvedImports.slice(0, 8),
      importedBy: node.importedBy.slice(0, 8),
      apiRoutes: [...node.apiRoutesDefined, ...node.apiCallsMade].slice(0, 8),
      snippet: includeSnippets ? readFocusedSnippet(rootDir, relPath, terms) : '',
    };
  });

  return {
    matches,
    terms,
    mapSummary: projectMapEngine.summarizeForPrompt(rootDir),
  };
}

function getMemoryFilePath(rootDir: string): string {
  return path.join(path.resolve(rootDir), MEMORY_REL_PATH);
}

export function loadProjectMemory(rootDir: string = process.cwd()): ProjectMemoryStore {
  const filePath = getMemoryFilePath(rootDir);
  try {
    if (!fs.existsSync(filePath)) {
      return { version: 1, updatedAt: Date.now(), entries: [] };
    }
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!raw || !Array.isArray(raw.entries)) {
      return { version: 1, updatedAt: Date.now(), entries: [] };
    }
    return {
      version: 1,
      updatedAt: Number(raw.updatedAt) || Date.now(),
      entries: raw.entries.slice(-MEMORY_MAX_ENTRIES),
    };
  } catch {
    return { version: 1, updatedAt: Date.now(), entries: [] };
  }
}

export function recordProjectMemoryEntry(
  entry: Omit<ProjectMemoryEntry, 'id' | 'timestamp'>,
  rootDir: string = process.cwd()
): ProjectMemoryEntry {
  const store = loadProjectMemory(rootDir);
  const record: ProjectMemoryEntry = {
    id: `mem_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    timestamp: Date.now(),
    kind: entry.kind,
    summary: scrubSecrets(entry.summary),
    files: Array.from(
      new Set(
        (entry.files || [])
          .filter((f) => typeof f === 'string' && f.trim())
          .map((f) => f.trim().slice(0, 140))
      )
    ).slice(0, 20),
    ...(typeof entry.verified === 'boolean' ? { verified: entry.verified } : {}),
  };

  store.entries = [...store.entries.slice(-(MEMORY_MAX_ENTRIES - 1)), record];
  store.updatedAt = Date.now();

  const filePath = getMemoryFilePath(rootDir);
  const dir = path.dirname(filePath);
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
    fs.renameSync(tmp, filePath);
  } catch {
    // non-fatal if filesystem is read-only
  }

  return record;
}

export function formatMemorySummaryForPrompt(
  rootDir: string = process.cwd(),
  limit = 6
): string {
  const store = loadProjectMemory(rootDir);
  if (store.entries.length === 0) return '';
  const recent = store.entries.slice(-limit);
  return recent
    .map((e) => {
      const files = e.files.length > 0 ? ` [${e.files.slice(0, 4).join(', ')}]` : '';
      const vTag = e.verified === true ? ' (VERIFIED)' : e.verified === false ? ' (FAILED)' : '';
      return `- [${e.kind}]${vTag} ${e.summary}${files}`;
    })
    .join('\n');
}
