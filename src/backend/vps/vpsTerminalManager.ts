import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { ChildProcess, execFileSync, spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import type { Writable } from 'node:stream';
import { VpsStorage } from './vpsStorage';
import { sanitizeVpsUserId } from './vpsProtocol';

const DEFAULT_IDLE_TIMEOUT_MS = 15 * 60_000; // 15 menit idle timeout
const DEFAULT_MAX_LIFETIME_MS = 2 * 60 * 60_000; // 2 jam maksimum sesi
const TICKET_TTL_MS = 60_000; // 60 detik single-use ticket
const MAX_CONCURRENT_PER_USER = 2;
const MAX_OPENS_PER_MINUTE = 8;
const MAX_TICKETS_PER_MINUTE = 15;
const MAX_INPUT_CHUNK_CHARS = 16_384;
const MAX_INPUT_BYTES_PER_SEC = 131_072;

const SAFE_TERMINAL_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

const PYTHON_PTY_SHIM = `
import fcntl, os, pty, selectors, signal, struct, sys, termios, time

cols = max(20, min(400, int(sys.argv[1]) if len(sys.argv) > 1 else 80))
rows = max(5, min(200, int(sys.argv[2]) if len(sys.argv) > 2 else 24))
shell = sys.argv[3] if len(sys.argv) > 3 and os.path.exists(sys.argv[3]) else "/bin/bash"
if not os.path.exists(shell):
    shell = "/bin/sh"
ctrl_fd = int(sys.argv[4]) if len(sys.argv) > 4 else -1

def set_winsize(fd, r, c):
    try:
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", r, c, 0, 0))
    except Exception:
        pass

pid, master_fd = pty.fork()
if pid == 0:
    os.environ["TERM"] = "xterm-256color"
    os.environ["COLORTERM"] = "truecolor"
    if not os.environ.get("LANG"):
        os.environ["LANG"] = "C.UTF-8"
    os.environ["SHELL"] = shell
    home = os.path.expanduser("~")
    if home and os.path.isdir(home):
        os.environ["HOME"] = home
        try:
            os.chdir(home)
        except Exception:
            pass
    set_winsize(0, rows, cols)
    os.execvp(shell, [shell, "-il"])
    os._exit(127)

set_winsize(master_fd, rows, cols)
os.set_blocking(master_fd, False)
os.set_blocking(0, False)
if ctrl_fd >= 0:
    try:
        os.set_blocking(ctrl_fd, False)
    except Exception:
        ctrl_fd = -1

def cleanup_child(_signum=None, _frame=None):
    for sig in (signal.SIGHUP, signal.SIGTERM):
        try:
            os.killpg(pid, sig)
        except Exception:
            try:
                os.kill(pid, sig)
            except Exception:
                pass
    sys.exit(0)

signal.signal(signal.SIGTERM, cleanup_child)
signal.signal(signal.SIGHUP, cleanup_child)

sel = selectors.DefaultSelector()
sel.register(master_fd, selectors.EVENT_READ, "pty")
sel.register(0, selectors.EVENT_READ, "stdin")
if ctrl_fd >= 0:
    sel.register(ctrl_fd, selectors.EVENT_READ, "ctrl")

ctrl_buf = b""
stdin_open = True
running = True

while running:
    try:
        events = sel.select(timeout=0.5)
    except InterruptedError:
        continue
    for key, _ in events:
        tag = key.data
        if tag == "pty":
            try:
                data = os.read(master_fd, 16384)
            except OSError:
                data = b""
            if not data:
                running = False
                break
            offset = 0
            while offset < len(data):
                try:
                    written = os.write(1, data[offset:])
                    offset += written
                except BlockingIOError:
                    time.sleep(0.002)
                except OSError:
                    running = False
                    break
        elif tag == "stdin":
            try:
                chunk = os.read(0, 16384)
            except OSError:
                chunk = b""
            if not chunk:
                if stdin_open:
                    stdin_open = False
                    try:
                        sel.unregister(0)
                    except Exception:
                        pass
                continue
            offset = 0
            while offset < len(chunk):
                try:
                    w = os.write(master_fd, chunk[offset:])
                    offset += w
                except BlockingIOError:
                    time.sleep(0.002)
                except OSError:
                    running = False
                    break
        elif tag == "ctrl":
            try:
                cchunk = os.read(ctrl_fd, 1024)
            except OSError:
                cchunk = b""
            if not cchunk:
                try:
                    sel.unregister(ctrl_fd)
                except Exception:
                    pass
                ctrl_fd = -1
                continue
            ctrl_buf += cchunk
            while b"\\n" in ctrl_buf:
                line, ctrl_buf = ctrl_buf.split(b"\\n", 1)
                parts = line.decode("utf-8", "ignore").strip().split(",")
                if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
                    nr = max(5, min(200, int(parts[0])))
                    nc = max(20, min(400, int(parts[1])))
                    set_winsize(master_fd, nr, nc)
                    try:
                        os.killpg(pid, signal.SIGWINCH)
                    except Exception:
                        pass
    if not running:
        break
    try:
        wpid, status = os.waitpid(pid, os.WNOHANG)
        if wpid == pid:
            running = False
    except ChildProcessError:
        running = False

try:
    os.close(master_fd)
except Exception:
    pass

code = 0
try:
    _, status = os.waitpid(pid, 0)
    code = os.waitstatus_to_exitcode(status) if hasattr(os, "waitstatus_to_exitcode") else (status >> 8)
except ChildProcessError:
    pass
sys.exit(code if isinstance(code, int) else 0)
`.trim();

interface PendingTicket {
  ticket: string;
  userId: string;
  username: string;
  remoteIp: string;
  expiresAtMs: number;
}

interface ActivePtySession {
  terminalId: string;
  userId: string;
  clientRef: object;
  username: string;
  hostname: string;
  shell: string;
  cols: number;
  rows: number;
  remoteIp: string;
  child: ChildProcess;
  ctrlPipe: Writable | null;
  stdoutDecoder: StringDecoder;
  stderrDecoder: StringDecoder;
  pendingOut: string;
  flushTimer: NodeJS.Timeout | null;
  createdAtMs: number;
  lastActivityAtMs: number;
  inputWindowStartMs: number;
  inputBytesInWindow: number;
  closingReason: string | null;
  closed: boolean;
  onData: (chunk: string) => void;
  onExit: (code: number | null, reason: string) => void;
}

export class VpsTerminalManager {
  private readonly mode: 'remote-vps' | 'cloud-vps';
  private readonly storage: VpsStorage;
  private readonly idleTimeoutMs: number;
  private readonly maxLifetimeMs: number;

  private tickets = new Map<string, PendingTicket>();
  private sessions = new Map<string, ActivePtySession>();
  private ticketRateMap = new Map<string, number[]>();
  private openRateMap = new Map<string, number[]>();
  private watchdogTimer: NodeJS.Timeout | null = null;
  private cachedPythonBin: string | null | undefined = undefined;

  constructor(options: {
    mode: 'remote-vps' | 'cloud-vps';
    storage: VpsStorage;
    idleTimeoutMs?: number;
    maxLifetimeMs?: number;
  }) {
    this.mode = options.mode;
    this.storage = options.storage;
    this.idleTimeoutMs = Math.max(30_000, options.idleTimeoutMs ?? DEFAULT_IDLE_TIMEOUT_MS);
    this.maxLifetimeMs = Math.max(60_000, options.maxLifetimeMs ?? DEFAULT_MAX_LIFETIME_MS);

    this.watchdogTimer = setInterval(() => {
      this.sweepExpiredAndIdle();
    }, 15_000);
    if (typeof this.watchdogTimer.unref === 'function') {
      this.watchdogTimer.unref();
    }
  }

  private resolveLinuxShell(): string {
    for (const candidate of ['/bin/bash', '/usr/bin/bash', '/bin/sh']) {
      try {
        if (fs.existsSync(candidate)) return candidate;
      } catch {
        // ignore
      }
    }
    return '/bin/sh';
  }

  private resolvePython3(): string | null {
    if (this.cachedPythonBin !== undefined) return this.cachedPythonBin;
    for (const candidate of ['/usr/bin/python3', '/usr/local/bin/python3', 'python3']) {
      try {
        execFileSync(candidate, ['--version'], { stdio: 'ignore', timeout: 2500 });
        this.cachedPythonBin = candidate;
        return candidate;
      } catch {
        // try next
      }
    }
    this.cachedPythonBin = null;
    return null;
  }

  private resolveOsUsername(): string {
    try {
      const info = os.userInfo();
      if (info?.username) return info.username;
    } catch {
      // ignore
    }
    return process.env.USER || 'root';
  }

  private resolveHostname(): string {
    try {
      return os.hostname() || 'masterfx-vps';
    } catch {
      return 'masterfx-vps';
    }
  }

  private checkSlidingWindowRate(
    map: Map<string, number[]>,
    key: string,
    maxCount: number,
    windowMs = 60_000
  ): boolean {
    const now = Date.now();
    const list = (map.get(key) || []).filter((ts) => now - ts < windowMs);
    if (list.length >= maxCount) {
      map.set(key, list);
      return false;
    }
    list.push(now);
    map.set(key, list);
    return true;
  }

  public issueTicket(params: {
    userId: string;
    remoteIp?: string;
    requestedUsername?: string;
  }):
    | {
        ok: true;
        ticket: string;
        username: string;
        hostname: string;
        expiresAtMs: number;
      }
    | { ok: false; status: number; error: string; code: string } {
    if (this.mode !== 'remote-vps') {
      return {
        ok: false,
        status: 403,
        code: 'REMOTE_VPS_REQUIRED',
        error: 'Terminal hanya tersedia untuk VPS Linux pribadi yang terdaftar dan aktif.',
      };
    }

    const uid = sanitizeVpsUserId(params.userId);
    const remoteIp = String(params.remoteIp || 'unknown').slice(0, 80);
    const osUsername = this.resolveOsUsername();
    const hostname = this.resolveHostname();

    if (!this.checkSlidingWindowRate(this.ticketRateMap, uid, MAX_TICKETS_PER_MINUTE, 60_000)) {
      this.storage.recordTerminalAudit({
        userId: uid,
        terminalId: '',
        event: 'rate_limited',
        username: osUsername,
        remoteIp,
        detail: 'Batas permintaan tiket terminal per menit terlampaui',
      });
      return {
        ok: false,
        status: 429,
        code: 'RATE_LIMITED',
        error: 'Terlalu banyak permintaan sesi terminal. Coba lagi sebentar.',
      };
    }

    const now = Date.now();
    for (const [key, item] of this.tickets.entries()) {
      if (item.expiresAtMs <= now) this.tickets.delete(key);
    }

    const ticket = crypto.randomBytes(32).toString('hex');
    const expiresAtMs = now + TICKET_TTL_MS;
    this.tickets.set(ticket, {
      ticket,
      userId: uid,
      username: osUsername,
      remoteIp,
      expiresAtMs,
    });

    this.storage.recordTerminalAudit({
      userId: uid,
      terminalId: '',
      event: 'ticket_issued',
      username: osUsername,
      remoteIp,
      detail: `Tiket terminal diterbitkan (${osUsername}@${hostname})`,
    });

    return {
      ok: true,
      ticket,
      username: osUsername,
      hostname,
      expiresAtMs,
    };
  }

  public openSession(params: {
    userId: string;
    terminalId: string;
    ticket: string;
    cols?: number;
    rows?: number;
    remoteIp?: string;
    clientRef: object;
    onData: (chunk: string) => void;
    onExit: (code: number | null, reason: string) => void;
  }):
    | {
        ok: true;
        terminalId: string;
        username: string;
        hostname: string;
        shell: string;
        cols: number;
        rows: number;
        pid: number;
      }
    | { ok: false; code: string; message: string } {
    const uid = sanitizeVpsUserId(params.userId);
    const remoteIp = String(params.remoteIp || 'unknown').slice(0, 80);
    const osUsername = this.resolveOsUsername();
    const hostname = this.resolveHostname();

    if (this.mode !== 'remote-vps') {
      return {
        ok: false,
        code: 'REMOTE_VPS_REQUIRED',
        message: 'Terminal hanya tersedia untuk VPS Linux pribadi yang terdaftar dan aktif.',
      };
    }

    const terminalId = String(params.terminalId || '').trim();
    if (!SAFE_TERMINAL_ID_RE.test(terminalId)) {
      return {
        ok: false,
        code: 'INVALID_TERMINAL_ID',
        message: 'ID sesi terminal tidak valid.',
      };
    }

    const ticketRaw = String(params.ticket || '').trim();
    const ticketEntry = ticketRaw ? this.tickets.get(ticketRaw) : undefined;
    if (!ticketEntry || ticketEntry.expiresAtMs <= Date.now()) {
      if (ticketEntry) this.tickets.delete(ticketRaw);
      this.storage.recordTerminalAudit({
        userId: uid,
        terminalId,
        event: 'auth_failed',
        username: osUsername,
        remoteIp,
        detail: 'Tiket terminal tidak valid atau sudah kedaluwarsa',
      });
      return {
        ok: false,
        code: 'AUTH_INVALID_TICKET',
        message: 'Tiket otorisasi terminal tidak valid atau kedaluwarsa. Silakan Reconnect.',
      };
    }

    if (ticketEntry.userId !== uid) {
      this.storage.recordTerminalAudit({
        userId: uid,
        terminalId,
        event: 'cross_user_denied',
        username: osUsername,
        remoteIp,
        detail: `Penolakan akses lintas pengguna (pemilik tiket: ${ticketEntry.userId})`,
      });
      return {
        ok: false,
        code: 'CROSS_USER_DENIED',
        message: 'Akses terminal lintas pengguna tidak diizinkan.',
      };
    }

    // Consume single-use ticket immediately
    this.tickets.delete(ticketRaw);

    const existingSame = this.sessions.get(terminalId);
    if (existingSame) {
      if (existingSame.userId !== uid) {
        this.storage.recordTerminalAudit({
          userId: uid,
          terminalId,
          event: 'cross_user_denied',
          username: osUsername,
          remoteIp,
          detail: 'Percobaan mengambil alih terminalId milik pengguna lain ditolak',
        });
        return {
          ok: false,
          code: 'CROSS_USER_DENIED',
          message: 'Sesi terminal dimiliki oleh pengguna lain.',
        };
      }
      this.terminateSession(existingSame, 'replaced');
    }

    if (!this.checkSlidingWindowRate(this.openRateMap, uid, MAX_OPENS_PER_MINUTE, 60_000)) {
      this.storage.recordTerminalAudit({
        userId: uid,
        terminalId,
        event: 'rate_limited',
        username: osUsername,
        remoteIp,
        detail: 'Batas pembukaan sesi terminal per menit terlampaui',
      });
      return {
        ok: false,
        code: 'RATE_LIMITED',
        message: 'Terlalu sering membuka terminal. Tunggu beberapa detik lalu coba lagi.',
      };
    }

    const userSessions = Array.from(this.sessions.values()).filter(
      (s) => s.userId === uid && !s.closed
    );
    if (userSessions.length >= MAX_CONCURRENT_PER_USER) {
      // Close oldest session for this same user to prevent stale tab accumulation while respecting max limit
      userSessions.sort((a, b) => a.createdAtMs - b.createdAtMs);
      this.terminateSession(userSessions[0], 'session_limit_replaced');
    }

    const cols = Math.max(20, Math.min(400, Math.round(Number(params.cols) || 80)));
    const rows = Math.max(5, Math.min(200, Math.round(Number(params.rows) || 24)));
    const shell = this.resolveLinuxShell();
    const pythonBin = this.resolvePython3();

    let child: ChildProcess;
    let ctrlPipe: Writable | null = null;
    try {
      if (pythonBin) {
        child = spawn(
          pythonBin,
          ['-u', '-c', PYTHON_PTY_SHIM, String(cols), String(rows), shell, '3'],
          {
            stdio: ['pipe', 'pipe', 'pipe', 'pipe'],
            env: {
              ...process.env,
              TERM: 'xterm-256color',
              COLORTERM: 'truecolor',
              SHELL: shell,
              COLUMNS: String(cols),
              LINES: String(rows),
            },
          }
        );
        const fd3 = child.stdio?.[3];
        if (fd3 && typeof (fd3 as Writable).write === 'function') {
          ctrlPipe = fd3 as Writable;
        }
      } else {
        child = spawn('script', ['-qf', '/dev/null', '-c', `${shell} -il`], {
          stdio: ['pipe', 'pipe', 'pipe'],
          env: {
            ...process.env,
            TERM: 'xterm-256color',
            COLORTERM: 'truecolor',
            SHELL: shell,
            COLUMNS: String(cols),
            LINES: String(rows),
          },
        });
      }
    } catch (err: any) {
      return {
        ok: false,
        code: 'PTY_SPAWN_FAILED',
        message: `Gagal membuka Linux PTY di VPS: ${err?.message || 'spawn error'}`,
      };
    }

    const now = Date.now();
    const session: ActivePtySession = {
      terminalId,
      userId: uid,
      clientRef: params.clientRef,
      username: osUsername,
      hostname,
      shell,
      cols,
      rows,
      remoteIp,
      child,
      ctrlPipe,
      stdoutDecoder: new StringDecoder('utf8'),
      stderrDecoder: new StringDecoder('utf8'),
      pendingOut: '',
      flushTimer: null,
      createdAtMs: now,
      lastActivityAtMs: now,
      inputWindowStartMs: now,
      inputBytesInWindow: 0,
      closingReason: null,
      closed: false,
      onData: params.onData,
      onExit: params.onExit,
    };

    this.sessions.set(terminalId, session);

    const queueOutput = (text: string) => {
      if (!text || session.closed) return;
      session.pendingOut += text;
      if (session.pendingOut.length >= 4096) {
        this.flushSessionOutput(session);
        return;
      }
      if (!session.flushTimer) {
        session.flushTimer = setTimeout(() => {
          session.flushTimer = null;
          this.flushSessionOutput(session);
        }, 8);
      }
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      queueOutput(session.stdoutDecoder.write(chunk));
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      queueOutput(session.stderrDecoder.write(chunk));
    });

    child.on('exit', (code, signal) => {
      if (session.closed) return;
      const tailOut = session.stdoutDecoder.end() + session.stderrDecoder.end();
      if (tailOut) session.pendingOut += tailOut;
      this.flushSessionOutput(session);
      session.closed = true;
      if (session.flushTimer) {
        clearTimeout(session.flushTimer);
        session.flushTimer = null;
      }
      this.sessions.delete(terminalId);
      const reason = session.closingReason || (signal ? `signal_${signal}` : 'shell_exit');
      this.storage.recordTerminalAudit({
        userId: session.userId,
        terminalId: session.terminalId,
        event: reason === 'idle_timeout' || reason === 'max_lifetime_timeout' ? 'timeout' : 'session_closed',
        username: session.username,
        remoteIp: session.remoteIp,
        detail: `Sesi terminal berakhir (${reason}, code=${code ?? 'null'}, durasi=${Math.round((Date.now() - session.createdAtMs) / 1000)}s)`,
      });
      this.storage.addLog(
        'info',
        `Sesi Terminal VPS ditutup (${session.username}@${session.hostname} · ${reason})`,
        session.userId
      );
      session.onExit(code, reason);
    });

    child.on('error', (err) => {
      if (session.closed) return;
      session.closingReason = err?.message || 'pty_error';
      this.terminateSession(session, session.closingReason);
    });

    this.storage.recordTerminalAudit({
      userId: uid,
      terminalId,
      event: 'session_opened',
      username: osUsername,
      remoteIp,
      detail: `Sesi Linux PTY dibuka (${osUsername}@${hostname}, ${cols}x${rows}, shell=${shell}, pid=${child.pid ?? 0})`,
    });
    this.storage.addLog(
      'info',
      `Sesi Terminal VPS dibuka (${osUsername}@${hostname} · PTY ${cols}x${rows})`,
      uid
    );

    return {
      ok: true,
      terminalId,
      username: osUsername,
      hostname,
      shell,
      cols,
      rows,
      pid: child.pid ?? 0,
    };
  }

  private flushSessionOutput(session: ActivePtySession) {
    if (!session.pendingOut) return;
    const payload = session.pendingOut;
    session.pendingOut = '';
    try {
      session.onData(payload);
    } catch {
      // ignore closed callback
    }
  }

  public writeInput(params: {
    terminalId: string;
    userId: string;
    clientRef: object;
    data: string;
  }): { ok: boolean; error?: string; code?: string } {
    const uid = sanitizeVpsUserId(params.userId);
    const session = this.sessions.get(params.terminalId);
    if (!session || session.closed) {
      return { ok: false, code: 'SESSION_NOT_FOUND', error: 'Sesi terminal tidak aktif.' };
    }
    if (session.userId !== uid || session.clientRef !== params.clientRef) {
      this.storage.recordTerminalAudit({
        userId: uid,
        terminalId: params.terminalId,
        event: 'cross_user_denied',
        username: session.username,
        remoteIp: session.remoteIp,
        detail: 'Input terminal lintas pengguna/koneksi ditolak',
      });
      return { ok: false, code: 'CROSS_USER_DENIED', error: 'Akses terminal ditolak.' };
    }

    if (typeof params.data !== 'string' || params.data.length === 0) {
      return { ok: true };
    }
    if (params.data.length > MAX_INPUT_CHUNK_CHARS) {
      return { ok: false, code: 'INPUT_TOO_LARGE', error: 'Ukuran input terminal melebihi batas.' };
    }

    const now = Date.now();
    if (now - session.inputWindowStartMs >= 1000) {
      session.inputWindowStartMs = now;
      session.inputBytesInWindow = 0;
    }
    session.inputBytesInWindow += Buffer.byteLength(params.data, 'utf8');
    if (session.inputBytesInWindow > MAX_INPUT_BYTES_PER_SEC) {
      this.storage.recordTerminalAudit({
        userId: uid,
        terminalId: params.terminalId,
        event: 'rate_limited',
        username: session.username,
        remoteIp: session.remoteIp,
        detail: 'Rate limit input terminal per detik terlampaui',
      });
      return { ok: false, code: 'RATE_LIMITED', error: 'Kecepatan input terminal terlalu tinggi.' };
    }

    session.lastActivityAtMs = now;
    try {
      if (session.child.stdin && !session.child.stdin.destroyed) {
        session.child.stdin.write(params.data, 'utf8');
      }
      return { ok: true };
    } catch (err: any) {
      return { ok: false, code: 'WRITE_FAILED', error: err?.message || 'Gagal menulis ke PTY.' };
    }
  }

  public resize(params: {
    terminalId: string;
    userId: string;
    clientRef: object;
    cols: number;
    rows: number;
  }): { ok: boolean; error?: string } {
    const uid = sanitizeVpsUserId(params.userId);
    const session = this.sessions.get(params.terminalId);
    if (!session || session.closed) {
      return { ok: false, error: 'Sesi terminal tidak aktif.' };
    }
    if (session.userId !== uid || session.clientRef !== params.clientRef) {
      return { ok: false, error: 'Akses resize terminal ditolak.' };
    }
    const cols = Math.max(20, Math.min(400, Math.round(Number(params.cols) || 80)));
    const rows = Math.max(5, Math.min(200, Math.round(Number(params.rows) || 24)));
    session.cols = cols;
    session.rows = rows;
    session.lastActivityAtMs = Date.now();

    if (session.ctrlPipe && !session.ctrlPipe.destroyed) {
      try {
        session.ctrlPipe.write(`${rows},${cols}\n`);
      } catch {
        // ignore pipe errors on teardown
      }
    }
    return { ok: true };
  }

  public closeSession(terminalId: string, userId: string, clientRef: object, reason = 'user_closed'): boolean {
    const uid = sanitizeVpsUserId(userId);
    const session = this.sessions.get(terminalId);
    if (!session) return false;
    if (session.userId !== uid || session.clientRef !== clientRef) {
      return false;
    }
    this.terminateSession(session, reason);
    return true;
  }

  public closeClientSessions(clientRef: object, reason = 'ws_disconnected'): number {
    let closedCount = 0;
    for (const session of Array.from(this.sessions.values())) {
      if (session.clientRef === clientRef) {
        this.terminateSession(session, reason);
        closedCount += 1;
      }
    }
    return closedCount;
  }

  public closeUserSessions(userId: string, reason = 'vps_access_revoked'): number {
    const uid = sanitizeVpsUserId(userId);
    let closedCount = 0;
    for (const session of Array.from(this.sessions.values())) {
      if (session.userId === uid) {
        this.terminateSession(session, reason);
        closedCount += 1;
      }
    }
    for (const [k, ticket] of this.tickets.entries()) {
      if (ticket.userId === uid) {
        this.tickets.delete(k);
      }
    }
    return closedCount;
  }

  private terminateSession(session: ActivePtySession, reason: string) {
    if (session.closed) return;
    session.closingReason = reason;
    if (session.flushTimer) {
      clearTimeout(session.flushTimer);
      session.flushTimer = null;
    }
    try {
      if (session.ctrlPipe && !session.ctrlPipe.destroyed) {
        session.ctrlPipe.end();
      }
    } catch {}
    try {
      if (session.child.stdin && !session.child.stdin.destroyed) {
        session.child.stdin.end();
      }
    } catch {}
    try {
      session.child.kill('SIGTERM');
      const pid = session.child.pid;
      setTimeout(() => {
        try {
          if (pid && !session.closed) {
            process.kill(pid, 'SIGKILL');
          }
        } catch {}
      }, 1200).unref();
    } catch {}
  }

  private sweepExpiredAndIdle() {
    const now = Date.now();
    for (const [key, ticket] of this.tickets.entries()) {
      if (ticket.expiresAtMs <= now) {
        this.tickets.delete(key);
      }
    }
    for (const session of Array.from(this.sessions.values())) {
      if (session.closed) continue;
      if (now - session.lastActivityAtMs >= this.idleTimeoutMs) {
        this.terminateSession(session, 'idle_timeout');
      } else if (now - session.createdAtMs >= this.maxLifetimeMs) {
        this.terminateSession(session, 'max_lifetime_timeout');
      }
    }
  }

  public getActiveSessionCount(userId?: string): number {
    if (!userId) return this.sessions.size;
    const uid = sanitizeVpsUserId(userId);
    let count = 0;
    for (const s of this.sessions.values()) {
      if (s.userId === uid && !s.closed) count += 1;
    }
    return count;
  }

  public shutdown() {
    if (this.watchdogTimer) {
      clearInterval(this.watchdogTimer);
      this.watchdogTimer = null;
    }
    for (const session of Array.from(this.sessions.values())) {
      this.terminateSession(session, 'worker_shutdown');
    }
    this.tickets.clear();
  }
}
