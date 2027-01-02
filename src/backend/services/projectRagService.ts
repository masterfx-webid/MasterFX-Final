/**
 * Read-only Project Codebase & Documentation RAG Service
 *
 * Allows MasterFX AI Agent to explore, search, and read source files & docs
 * strictly inside the workspace root with hard security boundaries:
 * - Dynamic node:fs/promises + node:path imports keep Worker/Vite builds clean.
 * - Strict path.resolve + trailing path.sep confinement inside workspace root.
 * - Allowlist of safe source/doc roots and extensions only.
 * - Explicit denylist for secrets (.env*, *.key, *.pem, *.sqlite*, data/, .git/, node_modules/, dist/).
 */

export interface ProjectRagChunk {
  filePath: string;
  startLine: number;
  endLine: number;
  score: number;
  snippet: string;
}

export interface ProjectFileReadResult {
  ok: true;
  filePath: string;
  totalLines: number;
  startLine: number;
  endLine: number;
  content: string;
}

interface NodeFsBridge {
  fs: {
    readdir: (dir: string, opts: { withFileTypes: true }) => Promise<Array<{ name: string; isDirectory: () => boolean; isFile: () => boolean }>>;
    readFile: (file: string, enc: 'utf8') => Promise<string>;
    stat: (file: string) => Promise<{ size: number; isFile: () => boolean; isDirectory: () => boolean }>;
  };
  path: {
    resolve: (...parts: string[]) => string;
    relative: (from: string, to: string) => string;
    join: (...parts: string[]) => string;
    extname: (p: string) => string;
    basename: (p: string) => string;
    sep: string;
  };
  rootDir: string;
}

let cachedBridge: NodeFsBridge | null | undefined;

async function getNodeFsBridge(): Promise<NodeFsBridge | null> {
  if (cachedBridge !== undefined) return cachedBridge;
  try {
    const fsName = 'node:fs/promises';
    const pathName = 'node:path';
    const proc: any = (globalThis as any).process;
    if (!proc || typeof proc.cwd !== 'function') {
      cachedBridge = null;
      return null;
    }
    const fsMod = await import(/* @vite-ignore */ fsName);
    const pathMod = await import(/* @vite-ignore */ pathName);
    if (!fsMod?.readdir || !fsMod?.readFile || !pathMod?.resolve) {
      cachedBridge = null;
      return null;
    }
    cachedBridge = {
      fs: fsMod,
      path: pathMod,
      rootDir: pathMod.resolve(proc.cwd()),
    };
    return cachedBridge;
  } catch {
    cachedBridge = null;
    return null;
  }
}

const ALLOWED_ROOT_DIRS = new Set(['src', 'api', 'scripts', 'docs', 'functions']);
const ALLOWED_ROOT_FILES = new Set([
  'package.json',
  'metadata.json',
  'index.html',
  'server.ts',
  'tsconfig.json',
  'vite.config.ts',
  'README.md',
]);
const ALLOWED_EXTENSIONS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.html',
  '.css',
  '.txt',
]);
const BLOCKED_DIR_NAMES = new Set([
  'node_modules',
  'dist',
  '.git',
  'data',
  '.aistudio',
  'coverage',
  '.next',
  '.cache',
]);
const BLOCKED_FILE_RE =
  /(^\.env|\.key$|\.pem$|\.cert$|\.p12$|\.sqlite|\.db$|\.wal$|\.shm$|\.lock$|package-lock\.json$|\.map$|\.wasm$|\.png$|\.jpg$|\.jpeg$|\.webp$|\.ico$|\.svg$)/i;

const MAX_FILE_BYTES = 180_000;
const MAX_INDEXED_FILES = 260;
const CHUNK_LINES = 65;
const CHUNK_OVERLAP = 12;
const INDEX_TTL_MS = 60_000;

interface IndexedChunk {
  filePath: string;
  startLine: number;
  endLine: number;
  text: string;
  lowerText: string;
  lowerPath: string;
}

let cachedIndex: { builtAt: number; filesCount: number; chunks: IndexedChunk[] } | null = null;

function normalizeRelPath(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .replace(/\/+/g, '/');
}

function isAllowedRelativePath(relPath: string): boolean {
  const clean = normalizeRelPath(relPath);
  if (!clean || clean.includes('..') || clean.includes('\0')) return false;
  const parts = clean.split('/').filter(Boolean);
  if (parts.length === 0) return false;
  if (parts.some((p) => BLOCKED_DIR_NAMES.has(p.toLowerCase()))) return false;
  const baseName = parts[parts.length - 1];
  if (BLOCKED_FILE_RE.test(baseName)) return false;

  if (parts.length === 1) {
    return ALLOWED_ROOT_FILES.has(baseName) || ALLOWED_ROOT_DIRS.has(baseName);
  }
  if (!ALLOWED_ROOT_DIRS.has(parts[0])) return false;
  const dotIdx = baseName.lastIndexOf('.');
  if (dotIdx >= 0) {
    const ext = baseName.slice(dotIdx).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) return false;
  }
  return true;
}

function resolveConfinedPath(bridge: NodeFsBridge, rawRelPath: string): { absPath: string; relPath: string } | null {
  const rel = normalizeRelPath(rawRelPath);
  if (!isAllowedRelativePath(rel)) return null;
  const absPath = bridge.path.resolve(bridge.rootDir, rel);
  const rootPrefix = bridge.rootDir.endsWith(bridge.path.sep)
    ? bridge.rootDir
    : bridge.rootDir + bridge.path.sep;
  if (!absPath.startsWith(rootPrefix)) return null;
  return { absPath, relPath: rel };
}

function redactPotentialSecrets(content: string): string {
  return content
    .replace(/\b(zr_[A-Za-z0-9_-]{16,}|sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{20,}|ghp_[A-Za-z0-9]{20,})\b/g, '[REDACTED_SECRET]');
}

async function collectAllowedFiles(bridge: NodeFsBridge): Promise<string[]> {
  const collected: string[] = [];

  for (const rootFile of ALLOWED_ROOT_FILES) {
    const resolved = resolveConfinedPath(bridge, rootFile);
    if (!resolved) continue;
    try {
      const st = await bridge.fs.stat(resolved.absPath);
      if (st.isFile() && st.size <= MAX_FILE_BYTES) {
        collected.push(resolved.relPath);
      }
    } catch {
      // ignore missing optional root file
    }
  }

  const walk = async (relDir: string, depth: number) => {
    if (depth > 5 || collected.length >= MAX_INDEXED_FILES) return;
    const resolved = resolveConfinedPath(bridge, relDir);
    if (!resolved) return;
    let entries: Array<{ name: string; isDirectory: () => boolean; isFile: () => boolean }>;
    try {
      entries = await bridge.fs.readdir(resolved.absPath, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (collected.length >= MAX_INDEXED_FILES) break;
      const name = entry.name;
      if (!name || name.startsWith('.') || BLOCKED_DIR_NAMES.has(name.toLowerCase())) continue;
      const childRel = normalizeRelPath(`${relDir}/${name}`);
      if (entry.isDirectory()) {
        await walk(childRel, depth + 1);
      } else if (entry.isFile()) {
        if (BLOCKED_FILE_RE.test(name)) continue;
        const ext = bridge.path.extname(name).toLowerCase();
        if (!ALLOWED_EXTENSIONS.has(ext)) continue;
        collected.push(childRel);
      }
    }
  };

  for (const dir of ALLOWED_ROOT_DIRS) {
    await walk(dir, 0);
  }

  return collected;
}

async function ensureRagIndex(): Promise<{ filesCount: number; chunks: IndexedChunk[] } | null> {
  const bridge = await getNodeFsBridge();
  if (!bridge) return null;

  if (cachedIndex && Date.now() - cachedIndex.builtAt < INDEX_TTL_MS) {
    return { filesCount: cachedIndex.filesCount, chunks: cachedIndex.chunks };
  }

  const files = await collectAllowedFiles(bridge);
  const chunks: IndexedChunk[] = [];

  for (const relPath of files) {
    const resolved = resolveConfinedPath(bridge, relPath);
    if (!resolved) continue;
    try {
      const st = await bridge.fs.stat(resolved.absPath);
      if (!st.isFile() || st.size > MAX_FILE_BYTES) continue;
      const raw = await bridge.fs.readFile(resolved.absPath, 'utf8');
      const lines = redactPotentialSecrets(raw).split(/\r?\n/);
      if (lines.length === 0) continue;

      const step = Math.max(1, CHUNK_LINES - CHUNK_OVERLAP);
      for (let start = 0; start < lines.length; start += step) {
        const end = Math.min(lines.length, start + CHUNK_LINES);
        const text = lines.slice(start, end).join('\n');
        chunks.push({
          filePath: relPath,
          startLine: start + 1,
          endLine: end,
          text,
          lowerText: text.toLowerCase(),
          lowerPath: relPath.toLowerCase(),
        });
        if (end >= lines.length) break;
      }
    } catch {
      // skip unreadable files
    }
  }

  cachedIndex = {
    builtAt: Date.now(),
    filesCount: files.length,
    chunks,
  };
  return { filesCount: files.length, chunks };
}

export async function listProjectFiles(
  directory?: string
): Promise<{ ok: true; directory: string; files: string[]; totalIndexed: number } | { ok: false; error: string }> {
  const bridge = await getNodeFsBridge();
  if (!bridge) {
    return { ok: false, error: 'Akses file proyek tidak tersedia di runtime ini.' };
  }
  const index = await ensureRagIndex();
  if (!index) {
    return { ok: false, error: 'Indeks proyek gagal dibangun.' };
  }

  const prefix = normalizeRelPath(directory || '').toLowerCase();
  const uniqueFiles = Array.from(new Set(index.chunks.map((c) => c.filePath))).sort();
  const filtered = prefix
    ? uniqueFiles.filter((f) => f.toLowerCase().startsWith(prefix))
    : uniqueFiles;

  return {
    ok: true,
    directory: prefix || '.',
    files: filtered.slice(0, 100),
    totalIndexed: uniqueFiles.length,
  };
}

export async function readProjectFile(
  rawFilePath: string,
  startLine = 1,
  endLine = 180
): Promise<ProjectFileReadResult | { ok: false; error: string }> {
  const bridge = await getNodeFsBridge();
  if (!bridge) {
    return { ok: false, error: 'Pembacaan file proyek tidak tersedia di runtime ini.' };
  }
  const resolved = resolveConfinedPath(bridge, rawFilePath);
  if (!resolved) {
    return { ok: false, error: 'Path file ditolak atau di luar direktori proyek yang diizinkan.' };
  }

  try {
    const st = await bridge.fs.stat(resolved.absPath);
    if (!st.isFile()) {
      return { ok: false, error: 'Target bukan file reguler.' };
    }
    if (st.size > MAX_FILE_BYTES) {
      return { ok: false, error: `File terlalu besar untuk dibaca penuh (${st.size} byte).` };
    }
    const raw = redactPotentialSecrets(await bridge.fs.readFile(resolved.absPath, 'utf8'));
    const lines = raw.split(/\r?\n/);
    const safeStart = Math.max(1, Math.min(lines.length, Math.floor(Number(startLine) || 1)));
    const safeEnd = Math.max(safeStart, Math.min(lines.length, safeStart + 200, Math.floor(Number(endLine) || safeStart + 160)));
    const slice = lines
      .slice(safeStart - 1, safeEnd)
      .map((line, i) => `${safeStart + i}: ${line}`)
      .join('\n');

    return {
      ok: true,
      filePath: resolved.relPath,
      totalLines: lines.length,
      startLine: safeStart,
      endLine: safeEnd,
      content: slice.slice(0, 10_000),
    };
  } catch {
    return { ok: false, error: `File tidak ditemukan: ${resolved.relPath}` };
  }
}

function tokenizeQuery(query: string): string[] {
  return Array.from(
    new Set(
      String(query || '')
        .toLowerCase()
        .replace(/[^a-z0-9_./-]+/g, ' ')
        .split(/\s+/)
        .filter((t) => t.length >= 2)
    )
  ).slice(0, 12);
}

export async function searchProjectRag(
  query: string,
  pathPrefix?: string,
  limit = 6
): Promise<{ ok: true; query: string; totalFiles: number; chunks: ProjectRagChunk[] } | { ok: false; error: string }> {
  const index = await ensureRagIndex();
  if (!index) {
    return { ok: false, error: 'Indeks RAG proyek tidak tersedia di runtime ini.' };
  }

  const terms = tokenizeQuery(query);
  if (terms.length === 0) {
    return { ok: false, error: 'Query pencarian proyek kosong.' };
  }

  const prefix = normalizeRelPath(pathPrefix || '').toLowerCase();
  const candidates = prefix
    ? index.chunks.filter((c) => c.lowerPath.startsWith(prefix))
    : index.chunks;

  const scored: ProjectRagChunk[] = [];
  for (const ch of candidates) {
    let score = 0;
    for (const term of terms) {
      if (ch.lowerPath.includes(term)) score += 6;
      const matches = ch.lowerText.split(term).length - 1;
      if (matches > 0) {
        // Diminishing returns per repeated term (BM25-inspired saturation)
        score += Math.min(8, Math.log2(1 + matches) * 3.5);
      }
    }
    if (ch.lowerText.includes(String(query || '').trim().toLowerCase())) {
      score += 5;
    }
    if (score > 0) {
      scored.push({
        filePath: ch.filePath,
        startLine: ch.startLine,
        endLine: ch.endLine,
        score: Number(score.toFixed(2)),
        snippet: ch.text.slice(0, 1100),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);

  // Encourage file diversity (max 2 chunks per file)
  const picked: ProjectRagChunk[] = [];
  const perFile = new Map<string, number>();
  const maxItems = Math.max(1, Math.min(10, Math.floor(Number(limit) || 6)));
  for (const item of scored) {
    if (picked.length >= maxItems) break;
    const count = perFile.get(item.filePath) || 0;
    if (count >= 2) continue;
    perFile.set(item.filePath, count + 1);
    picked.push(item);
  }

  return {
    ok: true,
    query,
    totalFiles: index.filesCount,
    chunks: picked,
  };
}
