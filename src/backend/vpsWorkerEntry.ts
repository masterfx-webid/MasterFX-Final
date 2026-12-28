// Ensure bundled `ws` uses pure-JS masking & native Node UTF-8 validation (no missing optional native addons on VPS)
if (!process.env.WS_NO_BUFFER_UTIL) process.env.WS_NO_BUFFER_UTIL = '1';
if (!process.env.WS_NO_UTF_8_VALIDATE) process.env.WS_NO_UTF_8_VALIDATE = '1';

import http from 'node:http';
import WsWebSocket from 'ws';
import { VpsOrchestrator, VPS_WORKER_BUILD_VERSION } from './vps/vpsOrchestrator';

if (typeof (globalThis as any).WebSocket === 'undefined') {
  (globalThis as any).WebSocket = WsWebSocket;
}

const PORT = Math.max(1024, Math.min(65535, Number(process.env.PORT || 3847) || 3847));
const STATE_FILE = process.env.VPS_STATE_FILE || '/opt/masterfx-autotrade/state.json';

function logStructured(level: 'info' | 'warn' | 'error', event: string, extra?: Record<string, unknown>) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    service: 'masterfx-autotrade',
    event,
    ...(extra || {}),
  };
  const line = JSON.stringify(entry);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

function startWorker() {
  const orchestrator = new VpsOrchestrator({
    mode: 'remote-vps',
    stateFilePath: STATE_FILE,
  });

  if (!orchestrator.storage.getAgentToken() && process.env.VPS_AGENT_TOKEN) {
    orchestrator.storage.setAgentToken(process.env.VPS_AGENT_TOKEN);
  }

  // Clear obsolete "Cannot find module 'ws'" execution error left by older unbundled workers
  // without touching accounts, configs, records, history, or DB.
  try {
    for (const uid of orchestrator.storage.getUserIds()) {
      const st = orchestrator.storage.getUserState(uid);
      const errText = String(st.lastExecutionError || '');
      if (/cannot find module\s+['"](?:ws|eventsource|tough-cookie|fetch-cookie|node-fetch|abort-controller)['"]/i.test(errText)) {
        orchestrator.storage.setUserExecutionMeta(uid, { lastExecutionError: null });
      }
    }
  } catch {
    // ignore cleanup error
  }

  const server = http.createServer((req, res) => {
    void orchestrator.handleHttpRequest(req, res).catch((err: any) => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: false, error: err?.message || 'Internal VPS Error' }));
      }
    });
  });

  server.on('upgrade', (req, socket, head) => {
    const pathname = (req.url || '/').split('?')[0];
    if (pathname === '/ws' || pathname === '/api/vps/ws') {
      orchestrator.handleUpgrade(req, socket, head);
      return;
    }
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
  });

  server.listen(PORT, '0.0.0.0', () => {
    orchestrator.start();
    orchestrator.storage.addLog(
      'info',
      `MasterFX 24/7 VPS Engine v${VPS_WORKER_BUILD_VERSION} aktif di port ${PORT} (HTTP + WebSocket /ws · DB: ${orchestrator.storage.dbEngine})`,
      'system'
    );
    logStructured('info', 'vps_worker_started', {
      port: PORT,
      workerBuildVersion: VPS_WORKER_BUILD_VERSION,
      dbEngine: orchestrator.storage.dbEngine,
      stateFile: STATE_FILE,
    });
  });

  let shuttingDown = false;
  const shutdown = (reason = 'signal') => {
    if (shuttingDown) return;
    shuttingDown = true;
    logStructured('info', 'vps_worker_stopping', { reason });
    orchestrator.stop();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2500).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason: any) => {
    const msg = reason?.message || String(reason);
    logStructured('error', 'unhandled_rejection', { error: msg });
    try {
      orchestrator.storage.addLog('error', `Unhandled rejection: ${msg.slice(0, 180)}`, 'system');
    } catch {}
  });
  process.on('uncaughtException', (err: Error) => {
    logStructured('error', 'uncaught_exception', { error: err?.message, stack: err?.stack });
    try {
      orchestrator.storage.addLog('error', `Uncaught exception: ${err?.message?.slice(0, 180)}`, 'system');
      orchestrator.storage.flushStateJsonSync();
      orchestrator.storage.flushCandlesSync();
    } catch {}
    setTimeout(() => process.exit(1), 500).unref();
  });
}

startWorker();
