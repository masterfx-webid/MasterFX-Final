/**
 * MasterFX Project Mapping Intelligence (Node.js only)
 * Parses the entire workspace using the real TypeScript Compiler API (AST)
 * to build an incremental Symbol Index, Dependency Graph, API/DB Data-Flow Map,
 * circular dependency report, and blast-radius impact analyzer.
 */

import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export type SymbolKind =
  | 'function'
  | 'component'
  | 'hook'
  | 'class'
  | 'interface'
  | 'type'
  | 'enum'
  | 'const';

export interface IndexedSymbol {
  name: string;
  kind: SymbolKind;
  line: number;
  exported: boolean;
  signature?: string;
}

export interface IndexedFileNode {
  relPath: string;
  mtimeMs: number;
  bytes: number;
  lines: number;
  layer: 'frontend' | 'backend' | 'shared' | 'script' | 'server' | 'worker';
  symbols: IndexedSymbol[];
  imports: string[];
  resolvedImports: string[];
  importedBy: string[];
  apiRoutesDefined: string[];
  apiCallsMade: string[];
  storageTouches: string[];
  searchTokens: string;
}

export interface ProjectMapSnapshot {
  rootDir: string;
  indexedAt: number;
  fileCount: number;
  symbolCount: number;
  edgeCount: number;
  circularDependencies: string[][];
  apiRoutes: Array<{ route: string; file: string; callers: string[] }>;
  storageNodes: Array<{ target: string; files: string[] }>;
  layerCounts: Record<string, number>;
  files: Record<string, IndexedFileNode>;
}

export interface ImpactAnalysisResult {
  targetFiles: string[];
  directDependents: string[];
  transitiveDependents: string[];
  affectedApiRoutes: string[];
  affectedLayers: string[];
  riskLevel: 'low' | 'medium' | 'high' | 'critical';
  riskReasons: string[];
}

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.mjs', '.cjs']);
const SCAN_ROOTS = ['src', 'api', 'functions', 'scripts', 'server.ts'];
const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  'public',
  '.next',
  'coverage',
  'data',
  '.aistudio',
]);
const SECRET_FILE_PATTERN =
  /(?:^\.env(?:\.|$)|\.master\.key$|\.pem$|\.key$|\.sqlite(?:-wal|-shm)?$|credentials|secret)/i;

const RESOLVE_SUFFIXES = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '/index.ts',
  '/index.tsx',
  '/index.js',
];

function isSafeSourceFile(rootDir: string, absPath: string): boolean {
  const normalizedRoot = path.resolve(rootDir);
  const normalizedTarget = path.resolve(absPath);
  if (
    normalizedTarget !== normalizedRoot &&
    !normalizedTarget.startsWith(normalizedRoot + path.sep)
  ) {
    return false;
  }
  const base = path.basename(normalizedTarget);
  if (SECRET_FILE_PATTERN.test(base)) return false;
  const ext = path.extname(normalizedTarget).toLowerCase();
  return SOURCE_EXTENSIONS.has(ext);
}

function classifyLayer(relPath: string): IndexedFileNode['layer'] {
  if (relPath === 'server.ts') return 'server';
  if (relPath.startsWith('src/backend/') || relPath.startsWith('api/') || relPath.startsWith('functions/')) {
    return 'backend';
  }
  if (relPath.startsWith('src/workers/')) return 'worker';
  if (relPath.startsWith('scripts/')) return 'script';
  if (
    relPath.startsWith('src/components/') ||
    relPath.startsWith('src/hooks/') ||
    relPath.startsWith('src/services/') ||
    relPath === 'src/App.tsx' ||
    relPath === 'src/main.tsx'
  ) {
    return 'frontend';
  }
  return 'shared';
}

function collectSourceFiles(rootDir: string): string[] {
  const results: string[] = [];

  const walk = (absDir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.env') continue;
      if (IGNORED_DIRS.has(entry.name)) continue;
      const full = path.join(absDir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && isSafeSourceFile(rootDir, full)) {
        results.push(full);
      }
    }
  };

  for (const item of SCAN_ROOTS) {
    const full = path.join(rootDir, item);
    if (!fs.existsSync(full)) continue;
    const stat = fs.statSync(full);
    if (stat.isDirectory()) walk(full);
    else if (stat.isFile() && isSafeSourceFile(rootDir, full)) results.push(full);
  }

  return results;
}

function resolveLocalImport(
  rootDir: string,
  fromRelPath: string,
  specifier: string,
  knownFiles: Set<string>
): string | null {
  if (!specifier.startsWith('.')) return null;
  const fromDir = path.dirname(path.join(rootDir, fromRelPath));
  const rawBase = path.resolve(fromDir, specifier);
  const relBase = path.relative(rootDir, rawBase).split(path.sep).join('/');

  for (const suffix of RESOLVE_SUFFIXES) {
    const candidate = relBase + suffix;
    if (knownFiles.has(candidate)) return candidate;
  }
  return null;
}

function hasExportModifier(node: ts.Node): boolean {
  const mods = ts.canHaveModifiers(node) ? ts.getModifiers(node) : undefined;
  return Boolean(mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
}

function getLineNumber(sf: ts.SourceFile, pos: number): number {
  return sf.getLineAndCharacterOfPosition(pos).line + 1;
}

function compactSignature(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 120);
}

function parseSingleFile(rootDir: string, absPath: string, stat: fs.Stats): IndexedFileNode | null {
  if (stat.size > 1_200_000) return null;
  let content = '';
  try {
    content = fs.readFileSync(absPath, 'utf8');
  } catch {
    return null;
  }

  const relPath = path.relative(rootDir, absPath).split(path.sep).join('/');
  const scriptKind = relPath.endsWith('.tsx')
    ? ts.ScriptKind.TSX
    : relPath.endsWith('.js') || relPath.endsWith('.mjs') || relPath.endsWith('.cjs')
      ? ts.ScriptKind.JS
      : ts.ScriptKind.TS;

  const sf = ts.createSourceFile(relPath, content, ts.ScriptTarget.Latest, true, scriptKind);
  const symbols: IndexedSymbol[] = [];
  const imports = new Set<string>();
  const apiRoutesDefined = new Set<string>();
  const apiCallsMade = new Set<string>();
  const storageTouches = new Set<string>();

  const visit = (node: ts.Node) => {
    // Imports & re-exports
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      imports.add(node.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      imports.add(node.moduleSpecifier.text);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length === 1 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      imports.add(node.arguments[0].text);
    }

    // Functions
    if (ts.isFunctionDeclaration(node) && node.name) {
      const name = node.name.text;
      const isHook = /^use[A-Z]/.test(name);
      const isComp = /^[A-Z]/.test(name) && relPath.endsWith('.tsx');
      const params = node.parameters.map((p) => p.name.getText(sf)).join(', ');
      symbols.push({
        name,
        kind: isHook ? 'hook' : isComp ? 'component' : 'function',
        line: getLineNumber(sf, node.getStart(sf)),
        exported: hasExportModifier(node),
        signature: compactSignature(`${name}(${params})`),
      });
    } else if (ts.isClassDeclaration(node) && node.name) {
      symbols.push({
        name: node.name.text,
        kind: 'class',
        line: getLineNumber(sf, node.getStart(sf)),
        exported: hasExportModifier(node),
      });
    } else if (ts.isInterfaceDeclaration(node)) {
      symbols.push({
        name: node.name.text,
        kind: 'interface',
        line: getLineNumber(sf, node.getStart(sf)),
        exported: hasExportModifier(node),
      });
    } else if (ts.isTypeAliasDeclaration(node)) {
      symbols.push({
        name: node.name.text,
        kind: 'type',
        line: getLineNumber(sf, node.getStart(sf)),
        exported: hasExportModifier(node),
      });
    } else if (ts.isEnumDeclaration(node)) {
      symbols.push({
        name: node.name.text,
        kind: 'enum',
        line: getLineNumber(sf, node.getStart(sf)),
        exported: hasExportModifier(node),
      });
    } else if (ts.isVariableStatement(node)) {
      const exported = hasExportModifier(node);
      for (const decl of node.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        const name = decl.name.text;
        const init = decl.initializer;
        let kind: SymbolKind = 'const';
        let sig: string | undefined;
        if (init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init))) {
          kind = /^use[A-Z]/.test(name)
            ? 'hook'
            : /^[A-Z]/.test(name) && relPath.endsWith('.tsx')
              ? 'component'
              : 'function';
          const params = init.parameters.map((p) => p.name.getText(sf)).join(', ');
          sig = compactSignature(`${name}(${params})`);
        } else if (
          init &&
          ts.isCallExpression(init) &&
          /^(?:React\.)?(?:memo|forwardRef)$/.test(init.expression.getText(sf))
        ) {
          kind = 'component';
        }
        if (exported || kind !== 'const') {
          symbols.push({
            name,
            kind,
            line: getLineNumber(sf, decl.getStart(sf)),
            exported,
            signature: sig,
          });
        }
      }
    }

    // String literal scan for /api/* routes & storage targets
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const val = node.text.trim();
      if (val.startsWith('/api/') && val.length < 80 && !val.includes(' ')) {
        const isBackendRouter =
          relPath === 'src/backend/router.ts' ||
          relPath === 'server.ts' ||
          relPath.startsWith('api/');
        if (isBackendRouter) {
          apiRoutesDefined.add(val.split('?')[0]);
        } else {
          apiCallsMade.add(val.split('?')[0]);
        }
      }
    }

    // Storage / DB touches
    if (ts.isIdentifier(node)) {
      const t = node.text;
      if (
        t === 'localStorage' ||
        t === 'sessionStorage' ||
        t === 'indexedDB' ||
        t === 'betterSqlite3' ||
        t === 'mysqlPool'
      ) {
        storageTouches.add(t);
      }
    } else if (ts.isPropertyAccessExpression(node)) {
      const prop = node.name.text;
      if (prop === 'readFileSync' || prop === 'writeFileSync' || prop === 'prepare') {
        storageTouches.add(prop === 'prepare' ? 'sqlite' : 'filesystem');
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sf);

  if (/\bsqlite\b|\.sqlite/i.test(content)) storageTouches.add('sqlite');
  if (/\bmysql\b/i.test(content) && relPath.startsWith('src/backend/')) storageTouches.add('mysql');
  if (/ai-project-memory\.json/i.test(content)) storageTouches.add('project-memory');

  const lines = content.split('\n').length;
  const searchTokens = [
    relPath.toLowerCase(),
    ...symbols.map((s) => s.name.toLowerCase()),
    ...Array.from(apiRoutesDefined).map((r) => r.toLowerCase()),
    ...Array.from(apiCallsMade).map((r) => r.toLowerCase()),
    ...Array.from(storageTouches).map((s) => s.toLowerCase()),
  ].join(' ');

  return {
    relPath,
    mtimeMs: stat.mtimeMs,
    bytes: stat.size,
    lines,
    layer: classifyLayer(relPath),
    symbols: symbols.slice(0, 120),
    imports: Array.from(imports),
    resolvedImports: [],
    importedBy: [],
    apiRoutesDefined: Array.from(apiRoutesDefined),
    apiCallsMade: Array.from(apiCallsMade),
    storageTouches: Array.from(storageTouches),
    searchTokens,
  };
}

function detectCircularDependencies(files: Record<string, IndexedFileNode>): string[][] {
  const cycles: string[][] = [];
  const seenKey = new Set<string>();
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];

  const dfs = (node: string) => {
    if (cycles.length >= 12) return;
    visiting.add(node);
    stack.push(node);
    const deps = files[node]?.resolvedImports || [];
    for (const dep of deps) {
      if (!files[dep]) continue;
      if (visiting.has(dep)) {
        const idx = stack.indexOf(dep);
        if (idx !== -1) {
          const cycle = stack.slice(idx).concat(dep);
          const canon = [...cycle.slice(0, -1)].sort().join('|');
          if (!seenKey.has(canon)) {
            seenKey.add(canon);
            cycles.push(cycle);
          }
        }
      } else if (!visited.has(dep)) {
        dfs(dep);
      }
    }
    stack.pop();
    visiting.delete(node);
    visited.add(node);
  };

  for (const rel of Object.keys(files)) {
    if (!visited.has(rel)) dfs(rel);
  }
  return cycles;
}

class ProjectMapIndexer {
  private cacheByRoot = new Map<
    string,
    { snapshot: ProjectMapSnapshot; fileCache: Map<string, IndexedFileNode> }
  >();

  public buildOrRefresh(rootDir: string = process.cwd(), force = false): ProjectMapSnapshot {
    const absRoot = path.resolve(rootDir);
    const existing = this.cacheByRoot.get(absRoot);
    if (!force && existing && Date.now() - existing.snapshot.indexedAt < 15_000) {
      return existing.snapshot;
    }

    const fileCache = existing ? existing.fileCache : new Map<string, IndexedFileNode>();
    const absFiles = collectSourceFiles(absRoot);
    const activeRelSet = new Set<string>();
    const files: Record<string, IndexedFileNode> = {};

    for (const absPath of absFiles) {
      const relPath = path.relative(absRoot, absPath).split(path.sep).join('/');
      activeRelSet.add(relPath);
      let stat: fs.Stats;
      try {
        stat = fs.statSync(absPath);
      } catch {
        continue;
      }
      const prev = fileCache.get(relPath);
      if (!force && prev && prev.mtimeMs === stat.mtimeMs && prev.bytes === stat.size) {
        files[relPath] = {
          ...prev,
          resolvedImports: [],
          importedBy: [],
        };
      } else {
        const parsed = parseSingleFile(absRoot, absPath, stat);
        if (parsed) {
          fileCache.set(relPath, parsed);
          files[relPath] = { ...parsed, resolvedImports: [], importedBy: [] };
        }
      }
    }

    for (const cachedRel of Array.from(fileCache.keys())) {
      if (!activeRelSet.has(cachedRel)) {
        fileCache.delete(cachedRel);
      }
    }

    // Build dependency graph edges
    let edgeCount = 0;
    let symbolCount = 0;
    const layerCounts: Record<string, number> = {};
    const routeDefMap = new Map<string, string>();
    const routeCallersMap = new Map<string, Set<string>>();
    const storageMap = new Map<string, Set<string>>();

    const allRelPaths = Object.keys(files);
    for (const rel of allRelPaths) {
      const node = files[rel];
      symbolCount += node.symbols.length;
      layerCounts[node.layer] = (layerCounts[node.layer] || 0) + 1;

      const resolvedSet = new Set<string>();
      for (const spec of node.imports) {
        const resolved = resolveLocalImport(absRoot, rel, spec, activeRelSet);
        if (resolved && resolved !== rel) {
          resolvedSet.add(resolved);
        }
      }
      node.resolvedImports = Array.from(resolvedSet);
      edgeCount += node.resolvedImports.length;
      for (const target of node.resolvedImports) {
        if (files[target]) {
          files[target].importedBy.push(rel);
        }
      }

      for (const route of node.apiRoutesDefined) {
        if (!routeDefMap.has(route)) routeDefMap.set(route, rel);
      }
      for (const call of node.apiCallsMade) {
        if (!routeCallersMap.has(call)) routeCallersMap.set(call, new Set());
        routeCallersMap.get(call)!.add(rel);
      }
      for (const st of node.storageTouches) {
        if (!storageMap.has(st)) storageMap.set(st, new Set());
        storageMap.get(st)!.add(rel);
      }
    }

    const apiRoutes = Array.from(new Set([...routeDefMap.keys(), ...routeCallersMap.keys()]))
      .sort()
      .map((route) => ({
        route,
        file: routeDefMap.get(route) || 'dynamic',
        callers: Array.from(routeCallersMap.get(route) || []).sort(),
      }));

    const storageNodes = Array.from(storageMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([target, set]) => ({ target, files: Array.from(set).sort() }));

    const snapshot: ProjectMapSnapshot = {
      rootDir: absRoot,
      indexedAt: Date.now(),
      fileCount: allRelPaths.length,
      symbolCount,
      edgeCount,
      circularDependencies: detectCircularDependencies(files),
      apiRoutes,
      storageNodes,
      layerCounts,
      files,
    };

    this.cacheByRoot.set(absRoot, { snapshot, fileCache });
    return snapshot;
  }

  public analyzeImpact(
    targetRelPaths: string[],
    rootDir: string = process.cwd()
  ): ImpactAnalysisResult {
    const map = this.buildOrRefresh(rootDir);
    const normalizedTargets = targetRelPaths
      .map((p) => p.replace(/^\/+/, '').split(path.sep).join('/'))
      .filter((p) => Boolean(map.files[p]));

    const targetSet = new Set(normalizedTargets);
    const directSet = new Set<string>();
    const transitiveSet = new Set<string>();
    const layers = new Set<string>();
    const affectedRoutes = new Set<string>();

    for (const target of normalizedTargets) {
      const node = map.files[target];
      layers.add(node.layer);
      for (const r of node.apiRoutesDefined) affectedRoutes.add(r);
      for (const r of node.apiCallsMade) affectedRoutes.add(r);
      for (const dep of node.importedBy) {
        if (!targetSet.has(dep)) directSet.add(dep);
      }
    }

    const queue = Array.from(directSet);
    while (queue.length > 0 && transitiveSet.size < 80) {
      const cur = queue.shift()!;
      if (transitiveSet.has(cur) || targetSet.has(cur)) continue;
      transitiveSet.add(cur);
      const node = map.files[cur];
      if (!node) continue;
      layers.add(node.layer);
      for (const dep of node.importedBy) {
        if (!targetSet.has(dep) && !transitiveSet.has(dep)) {
          queue.push(dep);
        }
      }
    }

    const riskReasons: string[] = [];
    const totalBlast = directSet.size + transitiveSet.size;
    let riskLevel: ImpactAnalysisResult['riskLevel'] = 'low';

    if (
      normalizedTargets.some(
        (p) =>
          p === 'server.ts' ||
          p === 'src/backend/router.ts' ||
          p === 'src/App.tsx' ||
          p === 'src/types.ts'
      )
    ) {
      riskLevel = 'critical';
      riskReasons.push('Menyentuh entry point atau kontrak tipe inti aplikasi.');
    } else if (totalBlast >= 15 || affectedRoutes.size >= 4) {
      riskLevel = 'high';
      riskReasons.push(`Blast radius luas (${totalBlast} file terdampak, ${affectedRoutes.size} endpoint API).`);
    } else if (totalBlast >= 5 || layers.size >= 2) {
      riskLevel = 'medium';
      riskReasons.push(`Perubahan lintas ${layers.size} layer (${totalBlast} file terdampak).`);
    } else {
      riskReasons.push('Perubahan terlokalisasi dengan blast radius kecil.');
    }

    return {
      targetFiles: normalizedTargets,
      directDependents: Array.from(directSet).sort(),
      transitiveDependents: Array.from(transitiveSet).sort(),
      affectedApiRoutes: Array.from(affectedRoutes).sort(),
      affectedLayers: Array.from(layers).sort(),
      riskLevel,
      riskReasons,
    };
  }

  public summarizeForPrompt(rootDir: string = process.cwd()): string {
    const snap = this.buildOrRefresh(rootDir);
    const layerText = Object.entries(snap.layerCounts)
      .map(([k, v]) => `${k}:${v}`)
      .join(', ');
    const topRoutes = snap.apiRoutes
      .slice(0, 14)
      .map((r) => `${r.route} (${r.file})`)
      .join(', ');
    const storageText = snap.storageNodes
      .map((s) => `${s.target}(${s.files.length})`)
      .join(', ');

    return [
      `Total Workspace: ${snap.fileCount} file | ${snap.symbolCount} simbol AST | ${snap.edgeCount} relasi import | ${snap.circularDependencies.length} circular dep`,
      `Distribusi Layer: ${layerText}`,
      topRoutes ? `API Endpoints: ${topRoutes}` : '',
      storageText ? `Penyimpanan/Data: ${storageText}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  }
}

export const projectMapEngine = new ProjectMapIndexer();
