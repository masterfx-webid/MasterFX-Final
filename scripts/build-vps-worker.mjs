import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import esbuild from 'esbuild';

export function patchSignalrSource(source, filePath) {
  let out = source;
  const isHttpConn = /HttpConnection\.(js|cjs|mjs)$/i.test(filePath);
  const isFetchClient = /FetchHttpClient\.(js|cjs|mjs)$/i.test(filePath);

  if (isHttpConn || out.includes('requireFunc("ws")') || out.includes("requireFunc('ws')")) {
    out = out.replace(
      /webSocketModule\s*=\s*requireFunc\(\s*['"]ws['"]\s*\)\s*;/g,
      'webSocketModule = require("ws");'
    );
    out = out.replace(
      /eventSourceModule\s*=\s*requireFunc\(\s*['"]eventsource['"]\s*\)\s*;/g,
      'try { eventSourceModule = requireFunc("eventsource"); } catch { eventSourceModule = typeof globalThis !== "undefined" ? globalThis.EventSource : undefined; }'
    );
  }

  if (
    isFetchClient ||
    out.includes('requireFunc("tough-cookie")') ||
    out.includes("requireFunc('tough-cookie')")
  ) {
    out = out.replace(
      /this\._jar\s*=\s*new\s*\(\s*requireFunc\(\s*['"]tough-cookie['"]\s*\)\s*\)\.CookieJar\(\)\s*;/g,
      'try { this._jar = new (requireFunc("tough-cookie")).CookieJar(); } catch { this._jar = undefined; }'
    );
    out = out.replace(
      /this\._fetchType\s*=\s*requireFunc\(\s*['"]fetch-cookie['"]\s*\)\(this\._fetchType,\s*this\._jar\)\s*;/g,
      'if (this._jar) { try { this._fetchType = requireFunc("fetch-cookie")(this._fetchType, this._jar); } catch {} }'
    );
    out = out.replace(
      /this\._fetchType\s*=\s*requireFunc\(\s*['"]node-fetch['"]\s*\)\s*;/g,
      'try { this._fetchType = requireFunc("node-fetch"); } catch { this._fetchType = typeof globalThis !== "undefined" && typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : undefined; }'
    );
    out = out.replace(
      /this\._abortControllerType\s*=\s*requireFunc\(\s*['"]abort-controller['"]\s*\)\s*;/g,
      'try { this._abortControllerType = requireFunc("abort-controller"); } catch { this._abortControllerType = typeof globalThis !== "undefined" ? globalThis.AbortController : undefined; }'
    );
  }

  return out;
}

export function createSignalrStandalonePlugin() {
  return {
    name: 'masterfx-signalr-standalone',
    setup(build) {
      build.onLoad({ filter: /[\\/]@microsoft[\\/]signalr[\\/].*\.(js|cjs|mjs)$/ }, async (args) => {
        const raw = await fs.readFile(args.path, 'utf8');
        const patched = patchSignalrSource(raw, args.path);
        if (patched === raw) return null;
        return {
          contents: patched,
          loader: 'js',
        };
      });
    },
  };
}

export async function buildVpsWorkerBundle(options = {}) {
  const cwd = options.cwd || process.cwd();
  const entryPath = path.join(cwd, 'src', 'backend', 'vpsWorkerEntry.ts');
  const outPath = options.outfile || path.join(cwd, 'dist', 'vps-worker.cjs');
  const gzPath = `${outPath}.gz`;

  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await esbuild.build({
    entryPoints: [entryPath],
    bundle: true,
    minify: true,
    platform: 'node',
    format: 'cjs',
    outfile: outPath,
    logLevel: options.logLevel || 'warning',
    plugins: [createSignalrStandalonePlugin()],
  });

  const rawBuf = await fs.readFile(outPath);
  const bundled = rawBuf.toString('utf8');
  const hasUnguardedWs = /requireFunc\(\s*['"]ws['"]\s*\)/.test(bundled);
  const hasGuardedCookie =
    !bundled.includes('requireFunc("tough-cookie")') ||
    /try\s*\{\s*this\._jar\s*=\s*new\s*\(\s*requireFunc\(\s*['"]tough-cookie['"]\s*\)\s*\)/.test(
      bundled
    );
  const hasGuardedEventSource =
    !bundled.includes('requireFunc("eventsource")') ||
    /try\s*\{\s*eventSourceModule\s*=\s*requireFunc\(\s*['"]eventsource['"]\s*\)/.test(bundled);
  if (hasUnguardedWs || !hasGuardedCookie || !hasGuardedEventSource) {
    throw new Error(
      'dist/vps-worker.cjs masih mengandung dynamic requireFunc() SignalR yang tidak aman.'
    );
  }

  const gzBuf = zlib.gzipSync(rawBuf, { level: 6 });
  await fs.writeFile(gzPath, gzBuf);
  return outPath;
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);

if (isDirectRun) {
  buildVpsWorkerBundle({ logLevel: 'info' })
    .then(async (outPath) => {
      const [rawStat, gzStat] = await Promise.all([
        fs.stat(outPath),
        fs.stat(`${outPath}.gz`),
      ]);
      console.log(
        `[build-vps-worker] Built standalone worker: ${outPath} (${Math.round(rawStat.size / 1024)} KB raw, ${Math.round(gzStat.size / 1024)} KB gzip)`
      );
    })
    .catch((err) => {
      console.error('[build-vps-worker] Failed:', err);
      process.exit(1);
    });
}
