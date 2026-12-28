/**
 * MasterFX 24/7 VPS Auto-Trade Worker Bundler & Self-Contained Verifier
 *
 * Bundles `src/backend/vpsWorkerEntry.ts` into a completely self-contained
 * `dist/vps-worker.cjs` with ZERO external runtime npm dependencies (including `ws`
 * and `@microsoft/signalr`'s internal aliased `requireFunc(...)` calls).
 */

import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild';

const require = createRequire(import.meta.url);
const ROOT_DIR = process.cwd();
const ENTRY_PATH = path.join(ROOT_DIR, 'src', 'backend', 'vpsWorkerEntry.ts');
const OUT_PATH = path.join(ROOT_DIR, 'dist', 'vps-worker.cjs');
const TYPES_PATH = path.join(ROOT_DIR, 'src', 'types.ts');

// Node.js built-in module names (both bare and `node:` prefixed)
const NODE_BUILTINS = new Set([
  'assert', 'async_hooks', 'buffer', 'child_process', 'cluster', 'console',
  'constants', 'crypto', 'dgram', 'diagnostics_channel', 'dns', 'domain',
  'events', 'fs', 'http', 'http2', 'https', 'inspector', 'module', 'net',
  'os', 'path', 'perf_hooks', 'process', 'punycode', 'querystring',
  'readline', 'repl', 'sqlite', 'stream', 'string_decoder', 'sys', 'timers',
  'tls', 'trace_events', 'tty', 'url', 'util', 'v8', 'vm', 'wasi',
  'worker_threads', 'zlib',
]);

// Explicitly optional dependencies wrapped inside `try { require(...) } catch {}`
// in upstream libraries (`ws` and `debug`), never required to boot or trade.
const OPTIONAL_TRY_CATCH_MODULES = new Set([
  'bufferutil',
  'utf-8-validate',
  'supports-color',
]);

function isNodeBuiltin(modName) {
  const clean = modName.startsWith('node:') ? modName.slice(5) : modName;
  const base = clean.split('/')[0];
  return NODE_BUILTINS.has(clean) || NODE_BUILTINS.has(base);
}

async function readExpectedWorkerBuildVersion() {
  const src = await fs.readFile(TYPES_PATH, 'utf8');
  const match = src.match(/export\s+const\s+EXPECTED_VPS_WORKER_BUILD_VERSION\s*=\s*(\d+)/);
  return match ? Number(match[1]) : 0;
}

/**
 * esbuild plugin that eliminates `@microsoft/signalr`'s dynamic aliased `requireFunc(...)`
 * calls so `ws` is statically bundled and Node 22 native `fetch`/`AbortController` are used.
 */
function createSignalrSelfContainedPlugin() {
  return {
    name: 'masterfx-signalr-self-contained',
    setup(build) {
      build.onLoad(
        { filter: /[\\/]@microsoft[\\/]signalr[\\/]dist[\\/](?:cjs|esm)[\\/]HttpConnection\.js$/ },
        async (args) => {
          let contents = await fs.readFile(args.path, 'utf8');
          // Replace hidden dynamic `requireFunc("ws")` with static `require("ws")` so esbuild bundles `ws` directly
          const before = contents;
          contents = contents
            .replace(
              /const\s+requireFunc\s*=\s*typeof\s+__webpack_require__\s*===\s*"function"\s*\?\s*__non_webpack_require__\s*:\s*require\s*;\s*/g,
              ''
            )
            .replace(/requireFunc\("ws"\)/g, 'require("ws")')
            .replace(/requireFunc\("eventsource"\)/g, 'undefined');

          if (contents === before && /requireFunc\(/.test(contents)) {
            throw new Error(
              `Gagal mem-patch @microsoft/signalr HttpConnection.js: pola requireFunc berubah (${args.path})`
            );
          }
          return { contents, loader: 'js' };
        }
      );

      build.onLoad(
        { filter: /[\\/]@microsoft[\\/]signalr[\\/]dist[\\/](?:cjs|esm)[\\/]FetchHttpClient\.js$/ },
        async (args) => {
          let contents = await fs.readFile(args.path, 'utf8');
          const before = contents;
          contents = contents
            .replace(
              /if\s*\(\s*typeof\s+fetch\s*===\s*"undefined"\s*\|\|\s*Utils_1\.Platform\.isNode\s*\)\s*\{[\s\S]*?this\._fetchType\s*=\s*requireFunc\("fetch-cookie"\)\(this\._fetchType,\s*this\._jar\);\s*\}/g,
              'if (typeof fetch === "undefined") { throw new Error("Global fetch() is required in Node.js >= 20 runtime"); }'
            )
            .replace(
              /if\s*\(\s*typeof\s+AbortController\s*===\s*"undefined"\s*\)\s*\{[\s\S]*?this\._abortControllerType\s*=\s*requireFunc\("abort-controller"\);\s*\}/g,
              'if (typeof AbortController === "undefined") { throw new Error("Global AbortController is required in Node.js >= 20 runtime"); }'
            )
            .replace(/requireFunc\("tough-cookie"\)/g, '({ CookieJar: class {} })')
            .replace(/requireFunc\("node-fetch"\)/g, 'globalThis.fetch')
            .replace(/requireFunc\("fetch-cookie"\)/g, '((f) => f)')
            .replace(/requireFunc\("abort-controller"\)/g, 'globalThis.AbortController');

          if (contents === before && /requireFunc\(/.test(contents)) {
            throw new Error(
              `Gagal mem-patch @microsoft/signalr FetchHttpClient.js: pola requireFunc berubah (${args.path})`
            );
          }
          return { contents, loader: 'js' };
        }
      );
    },
  };
}

/**
 * Automated post-build bundle verification to ensure NO external npm dependency
 * (especially `ws`) can fail with MODULE_NOT_FOUND when running standalone on VPS.
 */
export function verifyVpsWorkerBundleCode(code, expectedVersion = 0) {
  const errors = [];

  if (!code || code.length < 10_000) {
    errors.push(`Ukuran bundle vps-worker.cjs terlalu kecil (${code?.length || 0} bytes).`);
  }

  if (expectedVersion > 0 && !code.includes(`MASTERFX_VPS_WORKER_BUILD_VERSION=${expectedVersion}`)) {
    errors.push(`Stamp versi worker v${expectedVersion} tidak ditemukan di bundle.`);
  }

  // 1. Fail on any leftover dynamic aliased requireFunc(...) calls
  const requireFuncMatches = code.match(/\brequireFunc\s*\(/g);
  if (requireFuncMatches && requireFuncMatches.length > 0) {
    errors.push(
      `Ditemukan ${requireFuncMatches.length} pemanggilan dynamic requireFunc(...) yang tidak ikut dibundel.`
    );
  }

  // 2. Scan all literal require("...") / require('...') calls
  const reqRe = /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;
  const externalRequired = new Set();
  let match;
  while ((match = reqRe.exec(code)) !== null) {
    const modName = match[1];
    if (isNodeBuiltin(modName)) continue;
    if (OPTIONAL_TRY_CATCH_MODULES.has(modName)) continue;
    externalRequired.add(modName);
  }

  if (externalRequired.size > 0) {
    errors.push(
      `External dependency belum terbundel di vps-worker.cjs: ${Array.from(externalRequired).sort().join(', ')}`
    );
  }

  // 3. Specifically guarantee `ws` WebSocketServer implementation is actually bundled
  if (!code.includes('WebSocketServer') || !code.includes('perMessageDeflate')) {
    errors.push('Implementasi WebSocketServer dari modul "ws" tidak terdeteksi di dalam bundle.');
  }

  // 4. Parse syntax with Node VM Script
  try {
    new vm.Script(code, { filename: 'vps-worker.cjs' });
  } catch (err) {
    errors.push(`Syntax error di vps-worker.cjs: ${err?.message || String(err)}`);
  }

  return {
    ok: errors.length === 0,
    errors,
    sizeBytes: Buffer.byteLength(code, 'utf8'),
  };
}

async function main() {
  // Confirm `ws` is installed in dependencies before bundling
  try {
    require.resolve('ws');
  } catch {
    throw new Error('Dependency "ws" belum terpasang. Jalankan npm install terlebih dahulu.');
  }

  const version = await readExpectedWorkerBuildVersion();
  await fs.mkdir(path.dirname(OUT_PATH), { recursive: true });

  const bannerLines = [
    `/* MASTERFX_VPS_WORKER_BUILD_VERSION=${version} */`,
    'if (typeof process !== "undefined" && process.env) {',
    '  if (!process.env.WS_NO_BUFFER_UTIL) process.env.WS_NO_BUFFER_UTIL = "1";',
    '  if (!process.env.WS_NO_UTF_8_VALIDATE) process.env.WS_NO_UTF_8_VALIDATE = "1";',
    '}',
  ];

  const result = await esbuild.build({
    entryPoints: [ENTRY_PATH],
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    outfile: OUT_PATH,
    banner: { js: bannerLines.join('\n') },
    plugins: [createSignalrSelfContainedPlugin()],
    logLevel: 'warning',
    metafile: true,
  });

  const code = await fs.readFile(OUT_PATH, 'utf8');
  const check = verifyVpsWorkerBundleCode(code, version);
  if (!check.ok) {
    console.error('[build-vps-worker] VERIFICATION FAILED:');
    for (const e of check.errors) {
      console.error(`  - ${e}`);
    }
    process.exit(1);
  }

  // Confirm with `node --check`
  execFileSync(process.execPath, ['--check', OUT_PATH], { stdio: 'inherit' });

  // Double-check `ws` was actually included in esbuild metafile inputs
  const bundledInputs = Object.keys(result.metafile?.inputs || {});
  const hasWsBundled = bundledInputs.some((p) => /[\\/]node_modules[\\/]ws[\\/]/.test(p));
  if (!hasWsBundled) {
    console.error('[build-vps-worker] ERROR: Paket "ws" tidak tercatat di metafile esbuild!');
    process.exit(1);
  }

  const mb = (check.sizeBytes / (1024 * 1024)).toFixed(2);
  console.log(
    `[build-vps-worker] OK · v${version} · ${mb} MB · ws bundled · 0 external deps · node --check passed`
  );
}

// Execute when run directly as a script
const isMain =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain && fsSync.existsSync(ENTRY_PATH)) {
  main().catch((err) => {
    console.error('[build-vps-worker] FATAL:', err?.message || err);
    process.exit(1);
  });
}
