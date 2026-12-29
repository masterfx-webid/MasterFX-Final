/**
 * Shared validator for the standalone `vps-worker.cjs` CommonJS bundle.
 * Pure JS/TS (no Node-only imports) so it can run safely in Node.js,
 * build scripts, and Cloudflare Workers.
 */

export const VPS_WORKER_NODE_BUILTINS = new Set([
  'assert',
  'assert/strict',
  'async_hooks',
  'buffer',
  'child_process',
  'cluster',
  'console',
  'constants',
  'crypto',
  'dgram',
  'diagnostics_channel',
  'dns',
  'dns/promises',
  'domain',
  'events',
  'fs',
  'fs/promises',
  'http',
  'http2',
  'https',
  'inspector',
  'inspector/promises',
  'module',
  'net',
  'os',
  'path',
  'path/posix',
  'path/win32',
  'perf_hooks',
  'process',
  'punycode',
  'querystring',
  'readline',
  'readline/promises',
  'repl',
  'sqlite',
  'stream',
  'stream/consumers',
  'stream/promises',
  'stream/web',
  'string_decoder',
  'sys',
  'timers',
  'timers/promises',
  'tls',
  'trace_events',
  'tty',
  'url',
  'util',
  'util/types',
  'v8',
  'vm',
  'wasi',
  'worker_threads',
  'zlib',
]);

/**
 * Truly optional runtime requires wrapped in try/catch by bundled dependencies.
 * These are NOT required for the worker to start or run WebSocket/SignalR/MT5.
 */
export const VPS_WORKER_OPTIONAL_REQUIRES = new Set([
  'bufferutil',
  'utf-8-validate',
  'supports-color',
  'kerberos',
  'node:sqlite',
  'sqlite',
]);

const SAFE_NPM_PACKAGE_RE = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

export interface VpsBundleValidationResult {
  ok: boolean;
  errors: string[];
  externalRequires: string[];
  optionalRequires: string[];
  hasBundledWs: boolean;
  hasWebSocketServer: boolean;
}

function normalizeModuleName(raw: string): string {
  return raw.trim();
}

function isNodeBuiltin(modName: string): boolean {
  if (modName.startsWith('node:')) {
    return VPS_WORKER_NODE_BUILTINS.has(modName.slice('node:'.length));
  }
  return VPS_WORKER_NODE_BUILTINS.has(modName);
}

function extractBasePackageName(modName: string): string {
  if (modName.startsWith('@')) {
    const parts = modName.split('/');
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : modName;
  }
  return modName.split('/')[0];
}

export function isSafeNpmPackageName(pkgName: string): boolean {
  return SAFE_NPM_PACKAGE_RE.test(pkgName);
}

export function validateVpsWorkerBundleCode(code: string): VpsBundleValidationResult {
  const errors: string[] = [];
  const externalSet = new Set<string>();
  const optionalSet = new Set<string>();

  const trimmedStart = code.slice(0, 128).trimStart().toLowerCase();
  if (code.length < 10_000 || trimmedStart.startsWith('<!doctype') || trimmedStart.startsWith('<html')) {
    return {
      ok: false,
      errors: ['Bundle vps-worker.cjs kosong, terlalu kecil, atau bukan file JavaScript yang valid.'],
      externalRequires: [],
      optionalRequires: [],
      hasBundledWs: false,
      hasWebSocketServer: false,
    };
  }

  // Detect static require("..."), aliased requireFunc("..."), and __non_webpack_require__("...")
  const requireRe = /\b(?:require|requireFunc|__non_webpack_require__)\s*\(\s*(['"])([^'"]+)\1\s*\)/g;
  let match: RegExpExecArray | null;
  while ((match = requireRe.exec(code)) !== null) {
    const modName = normalizeModuleName(match[2]);
    if (!modName || modName.startsWith('.') || modName.startsWith('/')) continue;
    if (VPS_WORKER_OPTIONAL_REQUIRES.has(modName)) {
      optionalSet.add(modName);
      continue;
    }
    if (isNodeBuiltin(modName)) {
      continue;
    }
    externalSet.add(modName);
  }

  const externalRequires = Array.from(externalSet).sort();
  const optionalRequires = Array.from(optionalSet).sort();

  const hasWebSocketServer = code.includes('WebSocketServer');
  const hasBundledWs =
    code.includes('node_modules/ws/lib/') ||
    code.includes('Sec-WebSocket-Accept');

  if (externalSet.has('ws')) {
    errors.push(
      'Modul "ws" masih menjadi require() eksternal di dalam bundle vps-worker.cjs (akan menyebabkan error "Cannot find module \'ws\'" di VPS).'
    );
  }

  const otherExternals = externalRequires.filter((m) => m !== 'ws');
  if (otherExternals.length > 0) {
    errors.push(
      `Bundle vps-worker.cjs masih memiliki require() eksternal yang tidak dibundel: ${otherExternals.join(', ')}.`
    );
  }

  if (!hasWebSocketServer || !hasBundledWs) {
    errors.push(
      'Implementasi modul "ws" (WebSocketServer / ws/lib) tidak ditemukan di dalam bundle vps-worker.cjs.'
    );
  }

  return {
    ok: errors.length === 0,
    errors,
    externalRequires,
    optionalRequires,
    hasBundledWs,
    hasWebSocketServer,
  };
}

export function getInstallableExternalPackages(externalRequires: string[]): string[] {
  const pkgs = new Set<string>();
  for (const modName of externalRequires) {
    if (isNodeBuiltin(modName) || VPS_WORKER_OPTIONAL_REQUIRES.has(modName)) continue;
    const pkg = extractBasePackageName(modName);
    if (isSafeNpmPackageName(pkg)) {
      pkgs.add(pkg);
    }
  }
  return Array.from(pkgs).sort();
}
