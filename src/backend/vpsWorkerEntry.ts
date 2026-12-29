import http from 'node:http';
import { VpsOrchestrator } from './vps/vpsOrchestrator';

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

  server.on('error', (err: NodeJS.ErrnoException) => {
    logStructured('error', 'vps_worker_listen_failed', {
      port: PORT,
      code: err?.code,
      error: err?.message || String(err),
    });
    process.exit(1);
  });

  server.listen(PORT, '0.0.0.0', () => {
    orchestrator.start();
    orchestrator.storage.addLog(
      'info',
      `MasterFX 24/7 VPS Engine aktif di port ${PORT} (HTTP + WebSocket /ws · DB: ${orchestrator.storage.dbEngine})`,
      'system'
    );
    logStructured('info', 'vps_worker_started', {
      port: PORT,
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

try {
  startWorker();
} catch (err: any) {
  const isMissingMod = err?.code === 'MODULE_NOT_FOUND' || /Cannot find module/i.test(String(err?.message || ''));
  logStructured('error', isMissingMod ? 'vps_worker_missing_dependency' : 'vps_worker_startup_failed', {
    code: err?.code,
    error: err?.message || String(err),
    stack: err?.stack,
    hint: isMissingMod
      ? 'Bundle vps-worker.cjs kehilangan dependency runtime. Jalankan provisioning ulang dari MasterFX agar bundle terbaru diunggah.'
      : undefined,
  });
  process.exit(1);
}
