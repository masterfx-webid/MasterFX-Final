import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import esbuild from 'esbuild';

const require = createRequire(import.meta.url);
const ROOT = process.cwd();
const ENTRY_PATH = path.join(ROOT, 'src', 'backend', 'vpsWorkerEntry.ts');
const OUT_FILE = path.join(ROOT, 'dist', 'vps-worker.cjs');

const NODE_BUILTINS = new Set([
  'assert', 'assert/strict', 'async_hooks', 'buffer', 'child_process', 'cluster',
  'console', 'constants', 'crypto', 'dgram', 'diagnostics_channel', 'dns',
  'dns/promises', 'domain', 'events', 'fs', 'fs/promises', 'http', 'http2', 'https',
  'inspector', 'inspector/promises', 'module', 'net', 'os', 'path', 'path/posix',
  'path/win32', 'perf_hooks', 'process', 'punycode', 'querystring', 'readline',
  'readline/promises', 'repl', 'sqlite', 'stream', 'stream/consumers',
  'stream/promises', 'stream/web', 'string_decoder', 'sys', 'timers',
  'timers/promises', 'tls', 'trace_events', 'tty', 'url', 'util', 'util/types',
  'v8', 'vm', 'wasi', 'worker_threads', 'zlib',
]);

const OPTIONAL_REQUIRES = new Set([
  'bufferutil',
  'utf-8-validate',
  'supports-color',
  'kerberos',
  'node:sqlite',
  'sqlite',
]);

function isNodeBuiltin(modName) {
  return NODE_BUILTINS.has(modName.startsWith('node:') ? modName.slice(5) : modName);
}

/**
 * Patches @microsoft/signalr's webpack-evading dynamic `requireFunc(...)` calls
 * so esbuild statically bundles a single copy of `ws` and drops legacy Node < 18
 * runtime requires (eventsource, tough-cookie, fetch-cookie, node-fetch, abort-controller).
 */
function createSignalrStandalonePlugin(rootDir) {
  const rootWsEntry = require.resolve('ws', { paths: [rootDir] });

  return {
    name: 'masterfx-signalr-standalone',
    setup(build) {
      // Force all `ws` imports (including from @microsoft/signalr) to bundle the single root `ws`
      build.onResolve({ filter: /^ws$/ }, () => ({ path: rootWsEntry }));

      // Patch @microsoft/signalr HttpConnection.js so `ws` is statically required & bundled
      build.onLoad(
        { filter: /@microsoft[\\/]signalr[\\/]dist[\\/](?:cjs|esm)[\\/]HttpConnection\.js$/ },
        async (args) => {
          let src = await fs.readFile(args.path, 'utf8');
          const before = src;
          src = src.replace(
            /const\s+requireFunc\s*=[^;]+;\s*\r?\n\s*webSocketModule\s*=\s*requireFunc\(["']ws["']\);\s*\r?\n\s*eventSourceModule\s*=\s*requireFunc\(["']eventsource["']\);/,
            'webSocketModule = require("ws");\n            eventSourceModule = undefined;'
          );
          if (src === before) {
            // Fallback individual replacements in case formatting changes
            src = src.replace(/requireFunc\(["']ws["']\)/g, 'require("ws")');
            src = src.replace(/requireFunc\(["']eventsource["']\)/g, 'undefined');
          }
          return { contents: src, loader: 'js' };
        }
      );

      // Patch @microsoft/signalr FetchHttpClient.js to use native Node >= 20 fetch & AbortController
      build.onLoad(
        { filter: /@microsoft[\\/]signalr[\\/]dist[\\/](?:cjs|esm)[\\/]FetchHttpClient\.js$/ },
        async (args) => {
          let src = await fs.readFile(args.path, 'utf8');
          src = src.replace(
            /if\s*\(typeof fetch === "undefined"\s*\|\|\s*Utils_1\.Platform\.isNode\)\s*\{[\s\S]*?\}\s*else\s*\{\s*this\._fetchType = fetch\.bind\(\(0,\s*Utils_1\.getGlobalThis\)\(\)\);\s*\}/,
            'this._fetchType = fetch.bind((0, Utils_1.getGlobalThis)());'
          );
          src = src.replace(
            /if\s*\(typeof AbortController === "undefined"\)\s*\{[\s\S]*?\}\s*else\s*\{\s*this\._abortControllerType = AbortController;\s*\}/,
            'this._abortControllerType = AbortController;'
          );
          // Safety catch for any remaining ESM variant formatting
          src = src.replace(/requireFunc\(["']tough-cookie["']\)/g, '({ CookieJar: class { getCookies(_u, cb) { if (cb) cb(null, []); } } })');
          src = src.replace(/requireFunc\(["']fetch-cookie["']\)/g, '((f) => f)');
          src = src.replace(/requireFunc\(["']node-fetch["']\)/g, 'globalThis.fetch');
          src = src.replace(/requireFunc\(["']abort-controller["']\)/g, 'globalThis.AbortController');
          return { contents: src, loader: 'js' };
        }
      );
    },
  };
}

function validateBundle(code) {
  const errors = [];
  const externalRequires = new Set();
  const requireRe = /\b(?:require|requireFunc|__non_webpack_require__)\s*\(\s*(['"])([^'"]+)\1\s*\)/g;
  let match;
  while ((match = requireRe.exec(code)) !== null) {
    const modName = match[2].trim();
    if (!modName || modName.startsWith('.') || modName.startsWith('/')) continue;
    if (OPTIONAL_REQUIRES.has(modName) || isNodeBuiltin(modName)) continue;
    externalRequires.add(modName);
  }

  if (externalRequires.has('ws')) {
    errors.push('External require("ws") / requireFunc("ws") is still present in dist/vps-worker.cjs');
  }
  const others = [...externalRequires].filter((m) => m !== 'ws');
  if (others.length > 0) {
    errors.push(`Unexpected external require() calls in dist/vps-worker.cjs: ${others.sort().join(', ')}`);
  }
  if (!code.includes('WebSocketServer') || !(code.includes('node_modules/ws/lib/') || code.includes('Sec-WebSocket-Accept'))) {
    errors.push('Bundled "ws" implementation (WebSocketServer / ws/lib) not found in dist/vps-worker.cjs');
  }
  return errors;
}

async function main() {
  await fs.mkdir(path.dirname(OUT_FILE), { recursive: true });
  await esbuild.build({
    entryPoints: [ENTRY_PATH],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outfile: OUT_FILE,
    plugins: [createSignalrStandalonePlugin(ROOT)],
    logLevel: 'info',
  });

  const code = await fs.readFile(OUT_FILE, 'utf8');
  const errors = validateBundle(code);
  if (errors.length > 0) {
    console.error('[build-vps-worker] Bundle validation FAILED:');
    for (const err of errors) console.error('  -', err);
    process.exit(1);
  }

  // Verify JavaScript syntax with the current Node.js binary
  execFileSync(process.execPath, ['--check', OUT_FILE], { stdio: 'inherit' });

  console.log(
    `[build-vps-worker] OK: ${path.relative(ROOT, OUT_FILE)} (${(Buffer.byteLength(code, 'utf8') / 1024 / 1024).toFixed(2)} MiB) — "ws" bundled, zero unexpected external requires.`
  );
}

main().catch((err) => {
  console.error('[build-vps-worker] Build failed:', err?.stack || err?.message || err);
  process.exit(1);
});
