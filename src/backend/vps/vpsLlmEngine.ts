import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import {
  computeVpsLlmBudget,
  getVpsLlmModelById,
  recommendModelForHardware,
  VPS_LLM_DEFAULT_BIND_HOST,
  VPS_LLM_DEFAULT_BIND_PORT,
  VPS_LLM_MODEL_CATALOG,
  VPS_LLM_SYSTEMD_UNIT,
  type VpsLlmChatMessage,
  type VpsLlmHardwareReport,
  type VpsLlmInstalledModelInfo,
  type VpsLlmInstallJobState,
  type VpsLlmModelSpec,
  type VpsLlmServiceState,
  type VpsLlmStatus,
} from '../../types/vpsLlm';
import { collectVpsSystemTelemetry } from './vpsTelemetry';
import type { VpsStorage } from './vpsStorage';

const execFileAsync = promisify(execFile);

interface PersistedLlmConfig {
  ownerUserId: string | null;
  activeModelId: string | null;
  bindPort: number;
  ctxSize: number | null;
  threads: number | null;
  engineVersion: string | null;
  updatedAtMs: number;
}

const DEFAULT_PERSISTED_CONFIG: PersistedLlmConfig = {
  ownerUserId: null,
  activeModelId: null,
  bindPort: VPS_LLM_DEFAULT_BIND_PORT,
  ctxSize: null,
  threads: null,
  engineVersion: null,
  updatedAtMs: 0,
};

function formatBytesToMb(bytes: number): number {
  return Math.max(0, Math.round(bytes / (1024 * 1024)));
}

function isSafeFilename(name: string): boolean {
  return /^[a-zA-Z0-9._-]+\.gguf$/i.test(name) && !name.includes('..');
}

function parseSystemdShow(output: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of output.split(/\r?\n/)) {
    const idx = line.indexOf('=');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    if (key) result[key] = val;
  }
  return result;
}

export class VpsLlmEngine {
  private readonly mode: 'remote-vps' | 'cloud-vps';
  private readonly storage: VpsStorage;
  private readonly baseDir: string;
  private readonly binDir: string;
  private readonly modelsDir: string;
  private readonly configPath: string;
  private readonly envPath: string;
  private readonly apiKeyPath: string;
  private readonly unitPath = `/etc/systemd/system/${VPS_LLM_SYSTEMD_UNIT}`;
  private readonly serverBinPath: string;

  private config: PersistedLlmConfig;
  private installJob: VpsLlmInstallJobState | null = null;
  private installInFlight = false;
  private lastError: string | null = null;
  private lastJournalProbeAtMs = 0;
  private recentLogs: string[] = [];
  private statusListeners = new Set<(status: VpsLlmStatus) => void>();

  constructor(storage: VpsStorage, mode: 'remote-vps' | 'cloud-vps') {
    this.storage = storage;
    this.mode = mode;
    this.baseDir = path.join(storage.getDataDir(), 'llm');
    this.binDir = path.join(this.baseDir, 'bin');
    this.modelsDir = path.join(this.baseDir, 'models');
    this.configPath = path.join(this.baseDir, 'config.json');
    this.envPath = path.join(this.baseDir, 'llm.env');
    this.apiKeyPath = path.join(this.baseDir, 'api.key');
    this.serverBinPath = path.join(this.binDir, 'llama-server');
    this.config = this.loadConfig();
  }

  public onStatusChange(listener: (status: VpsLlmStatus) => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private pushLog(line: string): void {
    const ts = new Date().toISOString().slice(11, 19);
    const entry = `[${ts}] ${line}`;
    this.recentLogs.push(entry);
    if (this.recentLogs.length > 60) {
      this.recentLogs = this.recentLogs.slice(-60);
    }
    this.storage.addLog('info', `[LLM] ${line}`, this.config.ownerUserId || undefined);
  }

  private loadConfig(): PersistedLlmConfig {
    try {
      if (!fs.existsSync(this.configPath)) {
        return { ...DEFAULT_PERSISTED_CONFIG };
      }
      const parsed = JSON.parse(fs.readFileSync(this.configPath, 'utf8')) as Partial<PersistedLlmConfig>;
      const portNum = Number(parsed.bindPort);
      return {
        ownerUserId: typeof parsed.ownerUserId === 'string' && parsed.ownerUserId.trim() ? parsed.ownerUserId.trim() : null,
        activeModelId:
          typeof parsed.activeModelId === 'string' && getVpsLlmModelById(parsed.activeModelId)
            ? parsed.activeModelId
            : null,
        bindPort:
          Number.isInteger(portNum) && portNum >= 1024 && portNum <= 65535
            ? portNum
            : VPS_LLM_DEFAULT_BIND_PORT,
        ctxSize:
          typeof parsed.ctxSize === 'number' && parsed.ctxSize >= 512 && parsed.ctxSize <= 16384
            ? Math.round(parsed.ctxSize)
            : null,
        threads:
          typeof parsed.threads === 'number' && parsed.threads >= 1 && parsed.threads <= 64
            ? Math.round(parsed.threads)
            : null,
        engineVersion: typeof parsed.engineVersion === 'string' ? parsed.engineVersion : null,
        updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : 0,
      };
    } catch {
      return { ...DEFAULT_PERSISTED_CONFIG };
    }
  }

  private async saveConfig(): Promise<void> {
    await fsp.mkdir(this.baseDir, { recursive: true, mode: 0o700 });
    this.config.updatedAtMs = Date.now();
    const tmp = `${this.configPath}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(this.config, null, 2), { mode: 0o600 });
    await fsp.rename(tmp, this.configPath);
  }

  private verifyOwner(userId: string): { ok: true } | { ok: false; status: number; error: string } {
    if (!userId || !userId.trim()) {
      return { ok: false, status: 401, error: 'Identitas pengguna tidak valid.' };
    }
    const cleanUid = userId.trim();
    if (!this.config.ownerUserId) {
      return { ok: true };
    }
    if (this.config.ownerUserId !== cleanUid) {
      return {
        ok: false,
        status: 403,
        error: 'Akses ditolak: layanan LLM lokal di VPS ini terikat ke akun pengguna lain.',
      };
    }
    return { ok: true };
  }

  private async bindOwnerIfUnset(userId: string): Promise<void> {
    if (!this.config.ownerUserId && userId && userId.trim()) {
      this.config.ownerUserId = userId.trim();
      await this.saveConfig();
    }
  }

  private readApiKey(): string | null {
    try {
      if (!fs.existsSync(this.envPath)) return null;
      const content = fs.readFileSync(this.envPath, 'utf8');
      const m = /^LLAMA_API_KEY=([A-Za-z0-9_-]+)$/m.exec(content);
      return m ? m[1] : null;
    } catch {
      return null;
    }
  }

  private async ensureApiKey(): Promise<string> {
    let key = this.readApiKey();
    if (!key || key.length < 32) {
      await fsp.mkdir(this.baseDir, { recursive: true, mode: 0o700 });
      key = crypto.randomBytes(32).toString('hex');
      const content = `LLAMA_API_KEY=${key}\n`;
      await fsp.writeFile(this.envPath, content, { mode: 0o600 });
      try {
        await fsp.chmod(this.envPath, 0o600);
      } catch {
        // ignore chmod failures on non-POSIX
      }
    }
    // Keep a raw key file (chmod 0600) in sync for llama-server --api-key-file
    await fsp.mkdir(this.baseDir, { recursive: true, mode: 0o700 });
    await fsp.writeFile(this.apiKeyPath, `${key}\n`, { mode: 0o600 });
    try {
      await fsp.chmod(this.apiKeyPath, 0o600);
    } catch {
      // ignore chmod failures on non-POSIX
    }
    return key;
  }

  private redactSecret(text: string): string {
    const key = this.readApiKey();
    let out = String(text || '');
    if (key && key.length >= 16) {
      out = out.split(key).join('[REDACTED]');
    }
    return out.replace(/\b[a-f0-9]{48,}\b/gi, '[REDACTED]');
  }

  private async ensureLinuxRuntimeDeps(errorText: string): Promise<boolean> {
    if (process.platform !== 'linux') return false;
    const isRoot = typeof process.getuid === 'function' ? process.getuid() === 0 : false;
    const hasSudo = !isRoot && (await this.commandExists('sudo'));
    if (!isRoot && !hasSudo) return false;

    const runPkg = async (cmd: string, args: string[], timeoutMs = 120_000) => {
      const execCmd = isRoot ? cmd : 'sudo';
      const execArgs = isRoot ? args : ['-n', cmd, ...args];
      await execFileAsync(execCmd, execArgs, {
        timeout: timeoutMs,
        maxBuffer: 4 * 1024 * 1024,
        env: { ...process.env, LC_ALL: 'C', DEBIAN_FRONTEND: 'noninteractive' },
      });
    };

    const lower = String(errorText || '').toLowerCase();
    const wantsGomp = lower.includes('libgomp') || lower.includes('shared libraries');
    const wantsCurl = lower.includes('libcurl');
    const wantsStdCpp = lower.includes('libstdc++');
    const wantsAtomic = lower.includes('libatomic');
    const wantsSsl = lower.includes('libssl') || lower.includes('libcrypto');

    try {
      if (await this.commandExists('apt-get')) {
        const pkgs: string[][] = [];
        if (wantsGomp) pkgs.push(['libgomp1']);
        if (wantsCurl) pkgs.push(['libcurl4t64', 'libcurl4']);
        if (wantsStdCpp) pkgs.push(['libstdc++6']);
        if (wantsAtomic) pkgs.push(['libatomic1']);
        if (wantsSsl) pkgs.push(['libssl3t64', 'libssl3']);
        if (pkgs.length === 0) pkgs.push(['libgomp1']);

        this.pushLog('Memasang library sistem Linux yang dibutuhkan llama.cpp (libgomp1)...');
        await runPkg('apt-get', ['update', '-qq'], 90_000).catch(() => {});

        let installedAny = false;
        for (const candidates of pkgs) {
          for (const pkg of candidates) {
            try {
              await runPkg('apt-get', ['install', '-y', '-qq', '--no-install-recommends', pkg], 120_000);
              this.pushLog(`Library ${pkg} berhasil dipasang.`);
              installedAny = true;
              break;
            } catch {
              // try fallback package name (e.g. libcurl4t64 -> libcurl4)
            }
          }
        }
        await runPkg('ldconfig', [], 15_000).catch(() => {});
        return installedAny;
      }

      if (await this.commandExists('dnf')) {
        const pkgs = ['libgomp', ...(wantsCurl ? ['libcurl'] : []), ...(wantsStdCpp ? ['libstdc++'] : [])];
        this.pushLog(`Memasang library sistem Linux (${pkgs.join(', ')})...`);
        await runPkg('dnf', ['install', '-y', ...pkgs], 120_000);
        return true;
      }

      if (await this.commandExists('yum')) {
        const pkgs = ['libgomp', ...(wantsCurl ? ['libcurl'] : []), ...(wantsStdCpp ? ['libstdc++'] : [])];
        this.pushLog(`Memasang library sistem Linux (${pkgs.join(', ')})...`);
        await runPkg('yum', ['install', '-y', ...pkgs], 120_000);
        return true;
      }

      if (await this.commandExists('apk')) {
        const pkgs = ['libgomp', ...(wantsCurl ? ['libcurl'] : []), ...(wantsStdCpp ? ['libstdc++'] : [])];
        this.pushLog(`Memasang library sistem Linux (${pkgs.join(', ')})...`);
        await runPkg('apk', ['add', '--no-cache', ...pkgs], 120_000);
        return true;
      }
    } catch (err: any) {
      this.pushLog(`Gagal memasang library sistem otomatis: ${this.redactSecret(err?.message || '')}`);
    }

    return false;
  }

  private async probeServerFlags(binaryPath: string, allowAutoInstall = true): Promise<{
    hasApiKeyFile: boolean;
    hasApiKey: boolean;
    hasNoUi: boolean;
    hasNoWebui: boolean;
    hasAlias: boolean;
    hasParallel: boolean;
    hasBatchSize: boolean;
    hasUbatchSize: boolean;
  }> {
    let helpText = '';
    try {
      const res = await execFileAsync(binaryPath, ['--help'], {
        timeout: 10_000,
        maxBuffer: 2 * 1024 * 1024,
        env: {
          ...process.env,
          LC_ALL: 'C',
          LD_LIBRARY_PATH: process.env.LD_LIBRARY_PATH
            ? `${this.binDir}:${process.env.LD_LIBRARY_PATH}`
            : this.binDir,
        },
      });
      helpText = `${res.stdout || ''}\n${res.stderr || ''}`;
    } catch (err: any) {
      const out = `${err?.stdout || ''}\n${err?.stderr || ''}`.trim();
      // Some llama.cpp builds exit with code 0/1 on --help while still printing flags
      if (out.includes('--host') || out.includes('--port') || out.includes('-m ')) {
        helpText = out;
      } else {
        const cleaned = this.redactSecret(out || err?.message || 'Binary llama-server gagal dijalankan.');
        if (cleaned.toLowerCase().includes('error while loading shared libraries')) {
          if (allowAutoInstall) {
            const fixed = await this.ensureLinuxRuntimeDeps(cleaned);
            if (fixed) {
              return this.probeServerFlags(binaryPath, false);
            }
          }
          throw new Error(
            `Library sistem Linux belum lengkap untuk llama.cpp: ${cleaned} (Jalankan di VPS: apt update && apt install -y libgomp1)`
          );
        }
        throw new Error(`Binary llama-server tidak dapat dijalankan di VPS ini: ${cleaned.slice(0, 260)}`);
      }
    }

    return {
      hasApiKeyFile: /--api-key-file\b/.test(helpText),
      hasApiKey: /--api-key\b/.test(helpText),
      hasNoUi: /--no-ui\b/.test(helpText),
      hasNoWebui: /--no-webui\b/.test(helpText),
      hasAlias: /--alias\b/.test(helpText),
      hasParallel: /--parallel\b/.test(helpText),
      hasBatchSize: /(?:^|\s)-b,\s|--batch-size\b/.test(helpText),
      hasUbatchSize: /(?:^|\s)-ub,\s|--ubatch-size\b/.test(helpText),
    };
  }

  private async captureServiceFailureReason(onlyIfFailed = false): Promise<string | null> {
    if (process.platform !== 'linux') return null;
    let result = '';
    let exitStatus = '';
    let subState = '';

    try {
      const { stdout } = await this.runCmd(
        'systemctl',
        ['show', VPS_LLM_SYSTEMD_UNIT, '-p', 'ActiveState,SubState,Result,ExecMainStatus'],
        5_000
      );
      const parsed = parseSystemdShow(stdout);
      result = parsed.Result || '';
      exitStatus = parsed.ExecMainStatus || '';
      subState = parsed.SubState || '';
    } catch {
      // ignore
    }

    if (
      onlyIfFailed &&
      subState !== 'failed' &&
      subState !== 'auto-restart' &&
      (result === '' || result === 'success') &&
      (exitStatus === '' || exitStatus === '0')
    ) {
      return null;
    }

    if (result === 'oom-kill') {
      return 'Layanan LLM dihentikan kernel karena memori VPS penuh (OOM). Gunakan model 0.5B atau tambah swap 1–2 GB agar stabil.';
    }

    let tailLine = '';
    try {
      const { stdout } = await this.runCmd(
        'journalctl',
        ['-u', VPS_LLM_SYSTEMD_UNIT, '-n', '20', '--no-pager', '-o', 'cat'],
        6_000
      );
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(
          (l) =>
            Boolean(l) &&
            !l.startsWith('Started ') &&
            !l.startsWith('Stopping ') &&
            !l.startsWith('Stopped ') &&
            !l.startsWith('Scheduled restart')
        );
      const errorCandidate = [...lines]
        .reverse()
        .find((l) =>
          /(error|failed|invalid|unknown|cannot|oom|killed|missing|not found|denied|segfault|abort|address already in use|exit-code|status=)/i.test(
            l
          )
        );
      tailLine = errorCandidate || lines[lines.length - 1] || '';
    } catch {
      // ignore journalctl errors
    }

    if (tailLine) {
      const clean = this.redactSecret(tailLine).slice(0, 280);
      if (exitStatus && exitStatus !== '0' && !clean.includes(`status=${exitStatus}`)) {
        return `llama-server berhenti (exit ${exitStatus}): ${clean}`;
      }
      return clean;
    }

    if (subState === 'failed' || (exitStatus && exitStatus !== '0')) {
      return `Layanan masterfx-llm berhenti (${result || subState || 'error'}, exit ${exitStatus || '-'}).`;
    }

    return null;
  }

  public getHardwareReport(): VpsLlmHardwareReport {
    const tel = collectVpsSystemTelemetry(this.storage);
    const ramTotalMb = formatBytesToMb(tel.ramTotalBytes);
    const ramUsedMb = formatBytesToMb(tel.ramUsedBytes);
    const ramAvailableMb = formatBytesToMb(tel.ramFreeBytes);
    const swapTotalMb = formatBytesToMb(tel.swapTotalBytes || 0);
    const swapFreeMb = formatBytesToMb(tel.swapFreeBytes || 0);
    const diskTotalMb = tel.diskTotalBytes !== null ? formatBytesToMb(tel.diskTotalBytes) : null;
    const diskFreeMb = tel.diskFreeBytes !== null ? formatBytesToMb(tel.diskFreeBytes) : null;

    const budget = computeVpsLlmBudget({
      ramTotalMb,
      ramAvailableMb,
      swapTotalMb,
      cpuCores: tel.cpuCores,
    });
    const rec = recommendModelForHardware({
      llmBudgetMb: budget.llmBudgetMb,
      diskFreeMb,
    });

    return {
      hostname: tel.hostname,
      osName: tel.osName,
      platform: tel.platform,
      arch: tel.arch,
      cpuCores: tel.cpuCores,
      cpuModel: tel.cpuModel ?? null,
      cpuUsagePct: tel.cpuUsagePct,
      ramTotalMb,
      ramUsedMb,
      ramAvailableMb,
      swapTotalMb,
      swapFreeMb,
      diskTotalMb,
      diskFreeMb,
      reservedForRobotMb: budget.reservedForRobotMb,
      llmBudgetMb: budget.llmBudgetMb,
      recommendedCtx: budget.recommendedCtx,
      recommendedThreads: budget.recommendedThreads,
      recommendedModelId: rec.id,
      swapRecommended: budget.swapRecommended,
      capacityTier: budget.capacityTier,
    };
  }

  private async runCmd(
    file: string,
    args: string[],
    timeoutMs = 30_000
  ): Promise<{ stdout: string; stderr: string }> {
    const res = await execFileAsync(file, args, {
      timeout: timeoutMs,
      maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, LC_ALL: 'C' },
    });
    return {
      stdout: String(res.stdout || ''),
      stderr: String(res.stderr || ''),
    };
  }

  private async commandExists(cmd: string): Promise<boolean> {
    try {
      await this.runCmd('which', [cmd], 5_000);
      return true;
    } catch {
      return false;
    }
  }

  private checkSupport(): { supported: boolean; reason: string | null } {
    if (this.mode !== 'remote-vps') {
      return {
        supported: false,
        reason: 'LLM Lokal hanya berjalan di VPS Linux pribadi yang terhubung via SSH.',
      };
    }
    if (process.platform !== 'linux') {
      return {
        supported: false,
        reason: `Sistem operasi VPS harus Linux (terdeteksi: ${process.platform}).`,
      };
    }
    if (!['x64', 'arm64'].includes(process.arch)) {
      return {
        supported: false,
        reason: `Arsitektur CPU belum didukung otomatis (${process.arch}).`,
      };
    }
    return { supported: true, reason: null };
  }

  private async getSystemdState(): Promise<{
    available: boolean;
    unitExists: boolean;
    enabled: boolean;
    active: boolean;
    subState: string;
  }> {
    if (process.platform !== 'linux') {
      return { available: false, unitExists: false, enabled: false, active: false, subState: 'unsupported' };
    }
    const unitExists = fs.existsSync(this.unitPath);
    if (!(await this.commandExists('systemctl'))) {
      return { available: false, unitExists, enabled: false, active: false, subState: 'no-systemd' };
    }
    if (!unitExists) {
      return { available: true, unitExists: false, enabled: false, active: false, subState: 'not-installed' };
    }

    let enabled = false;
    let active = false;
    let subState = 'inactive';

    try {
      const { stdout } = await this.runCmd('systemctl', ['is-enabled', VPS_LLM_SYSTEMD_UNIT], 5_000);
      enabled = stdout.trim() === 'enabled';
    } catch {
      enabled = false;
    }

    try {
      const { stdout } = await this.runCmd(
        'systemctl',
        ['show', VPS_LLM_SYSTEMD_UNIT, '-p', 'ActiveState,SubState'],
        5_000
      );
      const parsed = parseSystemdShow(stdout);
      active = parsed.ActiveState === 'active';
      subState = parsed.SubState || parsed.ActiveState || 'inactive';
    } catch {
      active = false;
      subState = 'unknown';
    }

    return { available: true, unitExists: true, enabled, active, subState };
  }

  private listInstalledModels(): VpsLlmInstalledModelInfo[] {
    const out: VpsLlmInstalledModelInfo[] = [];
    if (!fs.existsSync(this.modelsDir)) return out;
    for (const spec of VPS_LLM_MODEL_CATALOG) {
      if (!isSafeFilename(spec.fileName)) continue;
      const fullPath = path.join(this.modelsDir, spec.fileName);
      try {
        const st = fs.statSync(fullPath);
        if (st.isFile() && st.size > 10 * 1024 * 1024) {
          out.push({
            id: spec.id,
            name: spec.name,
            fileName: spec.fileName,
            sizeMb: formatBytesToMb(st.size),
            path: fullPath,
          });
        }
      } catch {
        // ignore missing
      }
    }
    return out;
  }

  private findLlamaServerBinary(): string | null {
    if (fs.existsSync(this.serverBinPath)) {
      return this.serverBinPath;
    }
    // Check nested bin path if archive extracted to subdirectory
    const candidates = [
      path.join(this.binDir, 'build', 'bin', 'llama-server'),
      '/usr/local/bin/llama-server',
    ];
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
    }
    return null;
  }

  private async probeLocalHealth(timeoutMs = 2000): Promise<boolean> {
    return new Promise((resolve) => {
      const req = http.request(
        {
          hostname: VPS_LLM_DEFAULT_BIND_HOST,
          port: this.config.bindPort,
          path: '/health',
          method: 'GET',
          timeout: timeoutMs,
        },
        (res) => {
          res.resume();
          resolve(res.statusCode === 200);
        }
      );
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.end();
    });
  }

  public async getStatus(userId: string): Promise<{ ok: true; status: VpsLlmStatus } | { ok: false; statusCode: number; error: string }> {
    const ownerCheck = this.verifyOwner(userId);
    if (ownerCheck.ok === false) {
      const fail = ownerCheck as { ok: false; status: number; error: string };
      return { ok: false, statusCode: fail.status, error: fail.error };
    }

    const support = this.checkSupport();
    const hardware = this.getHardwareReport();
    const binaryPath = this.findLlamaServerBinary();
    const engineInstalled = Boolean(binaryPath);
    const installedModels = this.listInstalledModels();
    const activeModel =
      (this.config.activeModelId ? getVpsLlmModelById(this.config.activeModelId) : null) ||
      (installedModels.length > 0 ? getVpsLlmModelById(installedModels[0].id) : null);

    const sd = await this.getSystemdState();
    let serviceState: VpsLlmServiceState = 'not_installed';
    if (this.installInFlight) {
      serviceState = 'installing';
    } else if (!engineInstalled || installedModels.length === 0) {
      serviceState = this.installJob?.status === 'failed' ? 'error' : 'not_installed';
    } else if (sd.active) {
      const healthy = await this.probeLocalHealth(1500);
      serviceState = healthy ? 'running' : 'starting';
    } else if (sd.subState === 'failed' || sd.subState === 'auto-restart') {
      serviceState = 'error';
    } else {
      serviceState = 'stopped';
    }

    // Lazily pull the latest journalctl failure reason when stopped/failed and no error is cached
    if (
      engineInstalled &&
      installedModels.length > 0 &&
      !this.installInFlight &&
      !sd.active &&
      sd.unitExists &&
      (sd.subState === 'failed' || sd.subState === 'auto-restart' || !this.lastError) &&
      Date.now() - this.lastJournalProbeAtMs > 15_000
    ) {
      this.lastJournalProbeAtMs = Date.now();
      const reason = await this.captureServiceFailureReason(true);
      if (reason) {
        this.lastError = reason;
        if (serviceState === 'stopped' && sd.subState === 'failed') {
          serviceState = 'error';
        }
      }
    }

    const ctxSize = this.config.ctxSize || activeModel?.recommendedCtx || hardware.recommendedCtx;
    const clampedCtx = Math.min(ctxSize, hardware.recommendedCtx);
    const threads = this.config.threads || hardware.recommendedThreads;

    const status: VpsLlmStatus = {
      ok: true,
      supported: support.supported,
      unsupportedReason: support.reason,
      ownerUserId: this.config.ownerUserId,
      engineInstalled,
      engineVersion: this.config.engineVersion,
      enginePath: binaryPath,
      serviceState,
      systemdEnabled: sd.enabled,
      systemdActive: sd.active,
      systemdSubState: sd.subState,
      systemdUnitName: VPS_LLM_SYSTEMD_UNIT,
      autoRestart247: sd.enabled && sd.active,
      bindHost: VPS_LLM_DEFAULT_BIND_HOST,
      bindPort: this.config.bindPort,
      publicPortExposed: false,
      apiKeyConfigured: Boolean(this.readApiKey()),
      activeModelId: activeModel?.id || null,
      activeModelName: activeModel?.name || null,
      installedModelIds: installedModels.map((m) => m.id),
      installedModels,
      memoryMaxMb: hardware.llmBudgetMb,
      cpuQuotaPct: hardware.cpuCores <= 1 ? 85 : Math.min(85, Math.round((threads / hardware.cpuCores) * 100)),
      oomScoreAdjust: 500,
      ctxSize: clampedCtx,
      threads,
      hardware,
      installJob: this.installJob ? { ...this.installJob } : null,
      lastError: this.lastError || this.installJob?.error || null,
      recentLogs: [...this.recentLogs.slice(-20)],
      collectedAtMs: Date.now(),
    };

    return { ok: true, status };
  }

  private async emitStatusUpdate(userId: string): Promise<void> {
    if (this.statusListeners.size === 0) return;
    const res = await this.getStatus(userId).catch(() => null);
    if (!res || !res.ok) return;
    for (const listener of this.statusListeners) {
      try {
        listener(res.status);
      } catch {
        // ignore
      }
    }
  }

  private setJobProgress(patch: Partial<VpsLlmInstallJobState>, userId: string): void {
    const now = Date.now();
    if (!this.installJob) {
      this.installJob = {
        status: 'running',
        step: 'init',
        message: 'Menyiapkan instalasi...',
        progressPct: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        modelId: null,
        startedAtMs: now,
        updatedAtMs: now,
        error: null,
      };
    }
    this.installJob = {
      ...this.installJob,
      ...patch,
      updatedAtMs: now,
    };
    void this.emitStatusUpdate(userId);
  }

  private async downloadFileWithProgress(params: {
    url: string;
    destPath: string;
    onProgress: (downloaded: number, total: number) => void;
    timeoutMs?: number;
  }): Promise<void> {
    await fsp.mkdir(path.dirname(params.destPath), { recursive: true });
    const tmpPath = `${params.destPath}.part`;

    // Follow Hugging Face / GitHub redirects safely via fetch streaming
    const res = await fetch(params.url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': 'MasterFX-VPS-LLM/1.0',
      },
      signal: params.timeoutMs ? AbortSignal.timeout(params.timeoutMs) : undefined,
    });

    if (!res.ok || !res.body) {
      throw new Error(`Unduhan gagal (HTTP ${res.status}): ${params.url}`);
    }

    const total = Number(res.headers.get('content-length') || 0);
    let downloaded = 0;
    let lastEmitAt = 0;

    const writer = fs.createWriteStream(tmpPath, { mode: 0o644 });
    const reader = res.body.getReader();

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          downloaded += value.byteLength;
          if (!writer.write(value)) {
            await new Promise<void>((resolve) => writer.once('drain', resolve));
          }
          const now = Date.now();
          if (now - lastEmitAt > 600) {
            lastEmitAt = now;
            params.onProgress(downloaded, total);
          }
        }
      }
      await new Promise<void>((resolve, reject) => {
        writer.end(() => resolve());
        writer.on('error', reject);
      });
      params.onProgress(downloaded, total || downloaded);
      await fsp.rename(tmpPath, params.destPath);
    } catch (err) {
      try {
        writer.destroy();
      } catch {
        // ignore
      }
      await fsp.unlink(tmpPath).catch(() => {});
      throw err;
    }
  }

  private async resolveLlamaCppReleaseAsset(): Promise<{ url: string; version: string; assetName: string }> {
    const isArm = process.arch === 'arm64';
    const archNeedle = isArm ? 'arm64' : 'x64';
    const exactCpuAssetRe = new RegExp(`^llama-[^/]+-bin-ubuntu-${archNeedle}\\.(tar\\.gz|zip)$`, 'i');

    const pickCpuAsset = (
      assets: Array<{ name?: string; browser_download_url?: string }>
    ): { name: string; browser_download_url: string } | null => {
      const exact = assets.find(
        (a) =>
          typeof a.name === 'string' &&
          typeof a.browser_download_url === 'string' &&
          exactCpuAssetRe.test(a.name)
      );
      if (exact?.name && exact.browser_download_url) {
        return { name: exact.name, browser_download_url: exact.browser_download_url };
      }

      const fallback = assets.find((a) => {
        const n = String(a.name || '').toLowerCase();
        return (
          typeof a.browser_download_url === 'string' &&
          !n.startsWith('cudart-') &&
          (n.endsWith('.tar.gz') || n.endsWith('.zip')) &&
          n.includes('ubuntu') &&
          n.includes(archNeedle) &&
          !n.includes('cuda') &&
          !n.includes('vulkan') &&
          !n.includes('rocm') &&
          !n.includes('sycl') &&
          !n.includes('opencl') &&
          !n.includes('openvino') &&
          !n.includes('zdnn') &&
          !n.includes('s390x') &&
          !n.includes('snapdragon') &&
          !n.includes('xcframework')
        );
      });
      if (fallback?.name && fallback.browser_download_url) {
        return { name: fallback.name, browser_download_url: fallback.browser_download_url };
      }
      return null;
    };

    const res = await fetch('https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=15', {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'MasterFX-VPS-LLM/1.0',
      },
      signal: AbortSignal.timeout(20_000),
    });

    if (!res.ok) {
      throw new Error(`Tidak dapat mengambil info rilis llama.cpp dari GitHub (HTTP ${res.status}).`);
    }

    const list = (await res.json()) as Array<{
      tag_name?: string;
      draft?: boolean;
      assets?: Array<{ name?: string; browser_download_url?: string }>;
    }>;

    const releases = Array.isArray(list) ? list.filter((r) => !r.draft) : [];
    for (const rel of releases) {
      const assets = Array.isArray(rel.assets) ? rel.assets : [];
      const match = pickCpuAsset(assets);
      if (match) {
        const version = String(rel.tag_name || 'latest');
        return {
          url: match.browser_download_url,
          version,
          assetName: match.name,
        };
      }
    }

    throw new Error(
      `Binary prebuilt llama.cpp untuk Linux ${archNeedle} tidak ditemukan pada 15 rilis terbaru GitHub.`
    );
  }

  private async ensureLlamaServerInstalled(userId: string): Promise<string> {
    const existing = this.findLlamaServerBinary();
    if (existing) {
      this.pushLog(`Mesin llama.cpp sudah terpasang di ${existing}`);
      return existing;
    }

    await fsp.mkdir(this.binDir, { recursive: true, mode: 0o755 });
    this.setJobProgress(
      {
        step: 'engine_lookup',
        message: 'Mencari rilis resmi llama.cpp untuk Linux...',
        progressPct: 8,
      },
      userId
    );

    const release = await this.resolveLlamaCppReleaseAsset();
    const archivePath = path.join(this.baseDir, release.assetName);

    this.pushLog(`Mengunduh llama.cpp ${release.version} (${release.assetName})...`);
    this.setJobProgress(
      {
        step: 'engine_download',
        message: `Mengunduh llama.cpp ${release.version}...`,
        progressPct: 12,
        downloadedBytes: 0,
        totalBytes: 0,
      },
      userId
    );

    await this.downloadFileWithProgress({
      url: release.url,
      destPath: archivePath,
      timeoutMs: 5 * 60_000,
      onProgress: (dl, total) => {
        const pct = total > 0 ? 12 + Math.round((dl / total) * 18) : 20;
        this.setJobProgress(
          {
            step: 'engine_download',
            message: `Mengunduh llama.cpp ${release.version} (${formatBytesToMb(dl)} MB)...`,
            progressPct: Math.min(30, pct),
            downloadedBytes: dl,
            totalBytes: total,
          },
          userId
        );
      },
    });

    this.setJobProgress(
      {
        step: 'engine_extract',
        message: 'Mengekstrak binary llama.cpp...',
        progressPct: 32,
      },
      userId
    );

    const extractDir = path.join(this.baseDir, 'extract_tmp');
    await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => {});
    await fsp.mkdir(extractDir, { recursive: true });

    try {
      if (release.assetName.toLowerCase().endsWith('.zip')) {
        await this.runCmd('unzip', ['-o', archivePath, '-d', extractDir], 120_000);
      } else {
        await this.runCmd('tar', ['-xzf', archivePath, '-C', extractDir], 120_000);
      }

      // Locate llama-server and shared libraries (.so*) inside extracted folder
      const findFilesRecursive = async (dir: string): Promise<string[]> => {
        const entries = await fsp.readdir(dir, { withFileTypes: true });
        const files: string[] = [];
        for (const e of entries) {
          const full = path.join(dir, e.name);
          if (e.isDirectory()) {
            files.push(...(await findFilesRecursive(full)));
          } else if (e.isFile()) {
            files.push(full);
          }
        }
        return files;
      };

      const extracted = await findFilesRecursive(extractDir);
      const binFile = extracted.find((f) => path.basename(f) === 'llama-server');
      if (!binFile) {
        throw new Error('File llama-server tidak ditemukan di dalam arsip rilis.');
      }

      const binParentDir = path.dirname(binFile);
      const siblingFiles = await fsp.readdir(binParentDir);
      for (const name of siblingFiles) {
        const src = path.join(binParentDir, name);
        const st = await fsp.lstat(src);
        if (st.isFile() || st.isSymbolicLink()) {
          const dst = path.join(this.binDir, name);
          await fsp.rm(dst, { force: true }).catch(() => {});
          if (st.isSymbolicLink()) {
            const target = await fsp.readlink(src);
            await fsp.symlink(target, dst);
          } else {
            await fsp.copyFile(src, dst);
          }
        }
      }

      await fsp.chmod(this.serverBinPath, 0o755);
      this.config.engineVersion = release.version;
      await this.saveConfig();
      this.pushLog(`llama.cpp ${release.version} berhasil dipasang.`);
      return this.serverBinPath;
    } finally {
      await fsp.rm(extractDir, { recursive: true, force: true }).catch(() => {});
      await fsp.unlink(archivePath).catch(() => {});
    }
  }

  private async ensureModelDownloaded(model: VpsLlmModelSpec, userId: string): Promise<string> {
    if (!isSafeFilename(model.fileName)) {
      throw new Error('Nama file model tidak valid.');
    }
    await fsp.mkdir(this.modelsDir, { recursive: true, mode: 0o755 });
    const destPath = path.join(this.modelsDir, model.fileName);

    if (fs.existsSync(destPath)) {
      const st = fs.statSync(destPath);
      if (st.isFile() && st.size > 10 * 1024 * 1024) {
        this.pushLog(`Model ${model.name} sudah tersedia di disk (${formatBytesToMb(st.size)} MB).`);
        return destPath;
      }
    }

    const hw = this.getHardwareReport();
    if (hw.diskFreeMb !== null && hw.diskFreeMb < model.diskRequiredMb) {
      throw new Error(
        `Ruang disk VPS tidak cukup untuk ${model.name}. Tersedia ${(hw.diskFreeMb / 1024).toFixed(1)} GB, disarankan minimal ${(model.diskRequiredMb / 1024).toFixed(1)} GB.`
      );
    }

    this.pushLog(`Mengunduh model ${model.name} (~${model.sizeMb} MB)...`);
    this.setJobProgress(
      {
        step: 'model_download',
        message: `Mengunduh ${model.name} (~${model.sizeMb} MB)...`,
        progressPct: 35,
        downloadedBytes: 0,
        totalBytes: model.sizeMb * 1024 * 1024,
        modelId: model.id,
      },
      userId
    );

    await this.downloadFileWithProgress({
      url: model.downloadUrl,
      destPath,
      timeoutMs: 30 * 60_000,
      onProgress: (dl, total) => {
        const denom = total > 0 ? total : model.sizeMb * 1024 * 1024;
        const ratio = Math.min(1, dl / Math.max(1, denom));
        const pct = 35 + Math.round(ratio * 53);
        this.setJobProgress(
          {
            step: 'model_download',
            message: `Mengunduh ${model.name}: ${formatBytesToMb(dl)} / ${formatBytesToMb(denom)} MB`,
            progressPct: Math.min(88, pct),
            downloadedBytes: dl,
            totalBytes: denom,
            modelId: model.id,
          },
          userId
        );
      },
    });

    this.pushLog(`Model ${model.name} selesai diunduh.`);
    return destPath;
  }

  private async writeSystemdUnit(params: {
    binaryPath: string;
    modelPath: string;
    model: VpsLlmModelSpec;
    hardware: VpsLlmHardwareReport;
  }): Promise<void> {
    await this.ensureApiKey();
    const flags = await this.probeServerFlags(params.binaryPath);

    const rawCtxSize = Math.min(
      this.config.ctxSize || params.model.recommendedCtx,
      params.hardware.recommendedCtx
    );
    const isVeryLowRam = params.hardware.ramTotalMb <= 1280;
    const ctxSize = isVeryLowRam ? Math.min(rawCtxSize, 1024) : rawCtxSize;
    const threads = Math.min(
      this.config.threads || params.hardware.recommendedThreads,
      Math.max(1, params.hardware.cpuCores)
    );
    const memMaxMb = Math.max(640, params.hardware.llmBudgetMb);
    const memHighMb = Math.max(512, Math.round(memMaxMb * 0.9));
    const cpuQuotaPct =
      params.hardware.cpuCores <= 1
        ? 85
        : Math.min(85, Math.round((threads / params.hardware.cpuCores) * 100));

    const execArgs: string[] = [
      params.binaryPath,
      '-m',
      params.modelPath,
      '--host',
      VPS_LLM_DEFAULT_BIND_HOST,
      '--port',
      String(this.config.bindPort),
    ];

    if (flags.hasApiKeyFile) {
      execArgs.push('--api-key-file', this.apiKeyPath);
    } else if (flags.hasApiKey) {
      execArgs.push('--api-key', '${LLAMA_API_KEY}');
    }

    execArgs.push('-c', String(ctxSize));
    if (isVeryLowRam) {
      if (flags.hasBatchSize) execArgs.push('-b', '256');
      if (flags.hasUbatchSize) execArgs.push('-ub', '128');
    }
    execArgs.push('-t', String(threads));
    if (flags.hasParallel) execArgs.push('--parallel', '1');
    if (flags.hasAlias) execArgs.push('--alias', params.model.id);
    if (flags.hasNoUi) {
      execArgs.push('--no-ui');
    } else if (flags.hasNoWebui) {
      execArgs.push('--no-webui');
    }

    // Strictly bind to 127.0.0.1 with API key loaded from chmod 0600 key/env file.
    // Never open AI port in ufw/firewall. Apply Nice=10, OOMScoreAdjust=500, and MemoryMax
    // so Linux kernel always prioritizes masterfx-autotrade trading robot.
    const unitLines = [
      '[Unit]',
      'Description=MasterFX Local LLM Engine (llama.cpp - loopback protected)',
      'After=network-online.target',
      'Wants=network-online.target',
      '',
      '[Service]',
      'Type=simple',
      `WorkingDirectory=${this.baseDir}`,
      `Environment=LD_LIBRARY_PATH=${this.binDir}`,
      ...(!flags.hasApiKeyFile && flags.hasApiKey ? [`EnvironmentFile=${this.envPath}`] : []),
      `ExecStart=${execArgs.join(' ')}`,
      'TimeoutStartSec=90',
      'Restart=always',
      'RestartSec=5',
      'Nice=10',
      'OOMScoreAdjust=500',
      `MemoryHigh=${memHighMb}M`,
      `MemoryMax=${memMaxMb}M`,
      `CPUQuota=${cpuQuotaPct}%`,
      'NoNewPrivileges=true',
      'PrivateTmp=true',
      'StandardOutput=journal',
      'StandardError=journal',
      'SyslogIdentifier=masterfx-llm',
      '',
      '[Install]',
      'WantedBy=multi-user.target',
      '',
    ];

    await fsp.writeFile(this.unitPath, unitLines.join('\n'), { mode: 0o644 });
    await this.runCmd('systemctl', ['daemon-reload'], 20_000);
    await this.runCmd('systemctl', ['enable', VPS_LLM_SYSTEMD_UNIT], 15_000);
    this.pushLog(
      `Konfigurasi systemd 24/7 tersimpan (${params.model.name}, loopback 127.0.0.1:${this.config.bindPort}, MemoryMax=${memMaxMb}M, CPUQuota=${cpuQuotaPct}%).`
    );
  }

  public startInstallJob(params: {
    userId: string;
    modelId?: string;
    autoStart?: boolean;
  }): { ok: true; status: 'started'; modelId: string } | { ok: false; statusCode: number; error: string } {
    const ownerCheck = this.verifyOwner(params.userId);
    if (ownerCheck.ok === false) {
      const fail = ownerCheck as { ok: false; status: number; error: string };
      return { ok: false, statusCode: fail.status, error: fail.error };
    }
    const support = this.checkSupport();
    if (!support.supported) {
      return { ok: false, statusCode: 400, error: support.reason || 'VPS tidak didukung.' };
    }
    if (this.installInFlight) {
      return {
        ok: false,
        statusCode: 409,
        error: 'Proses instalasi LLM sedang berjalan di VPS ini.',
      };
    }

    const hw = this.getHardwareReport();
    const chosenModel =
      (params.modelId ? getVpsLlmModelById(params.modelId) : null) ||
      getVpsLlmModelById(hw.recommendedModelId) ||
      VPS_LLM_MODEL_CATALOG[0];

    if (params.modelId && !getVpsLlmModelById(params.modelId)) {
      return {
        ok: false,
        statusCode: 400,
        error: 'ID model tidak ada di katalog resmi MasterFX.',
      };
    }

    this.installInFlight = true;
    this.lastError = null;
    this.installJob = {
      status: 'running',
      step: 'init',
      message: `Memulai instalasi ${chosenModel.name}...`,
      progressPct: 3,
      downloadedBytes: 0,
      totalBytes: 0,
      modelId: chosenModel.id,
      startedAtMs: Date.now(),
      updatedAtMs: Date.now(),
      error: null,
    };

    void (async () => {
      try {
        await this.bindOwnerIfUnset(params.userId);
        const binaryPath = await this.ensureLlamaServerInstalled(params.userId);
        const modelPath = await this.ensureModelDownloaded(chosenModel, params.userId);

        this.setJobProgress(
          {
            step: 'systemd_setup',
            message: 'Menyiapkan layanan systemd 24/7 & keamanan loopback...',
            progressPct: 90,
            modelId: chosenModel.id,
          },
          params.userId
        );

        const freshHw = this.getHardwareReport();
        this.config.activeModelId = chosenModel.id;
        this.config.ctxSize = Math.min(chosenModel.recommendedCtx, freshHw.recommendedCtx);
        this.config.threads = freshHw.recommendedThreads;
        await this.saveConfig();

        await this.writeSystemdUnit({
          binaryPath,
          modelPath,
          model: chosenModel,
          hardware: freshHw,
        });

        if (params.autoStart !== false) {
          this.setJobProgress(
            {
              step: 'starting_service',
              message: 'Menjalankan layanan LLM di latar belakang...',
              progressPct: 95,
              modelId: chosenModel.id,
            },
            params.userId
          );
          await this.runCmd('systemctl', ['restart', VPS_LLM_SYSTEMD_UNIT], 30_000);
          const healthy = await this.waitForHealth(30_000);
          if (!healthy) {
            const sdAfter = await this.getSystemdState();
            if (!sdAfter.active || sdAfter.subState === 'failed' || sdAfter.subState === 'auto-restart') {
              const reason =
                (await this.captureServiceFailureReason()) ||
                'Layanan masterfx-llm gagal tetap aktif setelah instalasi.';
              throw new Error(reason);
            }
          }
        }

        this.lastError = null;
        this.setJobProgress(
          {
            status: 'completed',
            step: 'done',
            message: `${chosenModel.name} siap digunakan 24/7 di VPS.`,
            progressPct: 100,
            modelId: chosenModel.id,
            error: null,
          },
          params.userId
        );
        this.pushLog(`Instalasi selesai: ${chosenModel.name} aktif 24/7.`);
      } catch (err: any) {
        const msg = err?.message || 'Instalasi LLM lokal gagal.';
        this.lastError = msg;
        this.pushLog(`ERROR: ${msg}`);
        this.setJobProgress(
          {
            status: 'failed',
            step: 'error',
            message: msg,
            error: msg,
          },
          params.userId
        );
      } finally {
        this.installInFlight = false;
        void this.emitStatusUpdate(params.userId);
      }
    })();

    return { ok: true, status: 'started', modelId: chosenModel.id };
  }

  private async waitForHealth(maxWaitMs: number): Promise<boolean> {
    const start = Date.now();
    while (Date.now() - start < maxWaitMs) {
      if (await this.probeLocalHealth(1500)) {
        return true;
      }
      await new Promise((r) => setTimeout(r, 1200));
    }
    return false;
  }

  public async startService(userId: string): Promise<{ ok: true; status: VpsLlmStatus } | { ok: false; statusCode: number; error: string }> {
    const ownerCheck = this.verifyOwner(userId);
    if (ownerCheck.ok === false) {
      const fail = ownerCheck as { ok: false; status: number; error: string };
      return { ok: false, statusCode: fail.status, error: fail.error };
    }
    const support = this.checkSupport();
    if (!support.supported) return { ok: false, statusCode: 400, error: support.reason || 'VPS tidak didukung.' };
    if (this.installInFlight) return { ok: false, statusCode: 409, error: 'Tunggu instalasi selesai terlebih dahulu.' };

    const binaryPath = this.findLlamaServerBinary();
    if (!binaryPath) {
      return { ok: false, statusCode: 400, error: 'llama.cpp belum terpasang. Klik Install terlebih dahulu.' };
    }
    const installed = this.listInstalledModels();
    if (installed.length === 0) {
      return { ok: false, statusCode: 400, error: 'Belum ada model GGUF terpasang. Klik Install terlebih dahulu.' };
    }
    const model =
      (this.config.activeModelId ? getVpsLlmModelById(this.config.activeModelId) : null) ||
      getVpsLlmModelById(installed[0].id)!;
    const modelPath = path.join(this.modelsDir, model.fileName);

    try {
      await this.bindOwnerIfUnset(userId);
      await this.writeSystemdUnit({
        binaryPath,
        modelPath,
        model,
        hardware: this.getHardwareReport(),
      });
      await this.runCmd('systemctl', ['start', VPS_LLM_SYSTEMD_UNIT], 30_000);
      this.lastError = null;
      this.lastJournalProbeAtMs = 0;
      if (this.installJob?.status === 'failed') this.installJob = null;
      this.pushLog(`Layanan LLM dijalankan (${model.name}).`);
      const healthy = await this.waitForHealth(25_000);
      if (!healthy) {
        const sdAfter = await this.getSystemdState();
        if (!sdAfter.active || sdAfter.subState === 'failed' || sdAfter.subState === 'auto-restart') {
          const reason =
            (await this.captureServiceFailureReason()) ||
            'Layanan masterfx-llm berhenti saat dijalankan.';
          this.lastError = reason;
          this.pushLog(`ERROR start: ${reason}`);
          return { ok: false, statusCode: 500, error: reason };
        }
      }
      const next = await this.getStatus(userId);
      if (next.ok) return next;
      const failNext = next as { ok: false; statusCode: number; error: string };
      return { ok: false, statusCode: failNext.statusCode, error: failNext.error };
    } catch (err: any) {
      this.lastError = err?.message || 'Gagal menjalankan layanan LLM.';
      this.pushLog(`ERROR start: ${this.lastError}`);
      return { ok: false, statusCode: 500, error: this.lastError! };
    }
  }

  public async stopService(userId: string): Promise<{ ok: true; status: VpsLlmStatus } | { ok: false; statusCode: number; error: string }> {
    const ownerCheck = this.verifyOwner(userId);
    if (ownerCheck.ok === false) {
      const fail = ownerCheck as { ok: false; status: number; error: string };
      return { ok: false, statusCode: fail.status, error: fail.error };
    }
    const support = this.checkSupport();
    if (!support.supported) return { ok: false, statusCode: 400, error: support.reason || 'VPS tidak didukung.' };

    try {
      if (fs.existsSync(this.unitPath)) {
        await this.runCmd('systemctl', ['stop', VPS_LLM_SYSTEMD_UNIT], 20_000);
      }
      this.lastError = null;
      this.pushLog('Layanan LLM dihentikan sementara (RAM dilepas untuk VPS).');
      const next = await this.getStatus(userId);
      if (next.ok) return next;
      const failNext = next as { ok: false; statusCode: number; error: string };
      return { ok: false, statusCode: failNext.statusCode, error: failNext.error };
    } catch (err: any) {
      this.lastError = err?.message || 'Gagal menghentikan layanan LLM.';
      return { ok: false, statusCode: 500, error: this.lastError! };
    }
  }

  public async restartService(userId: string): Promise<{ ok: true; status: VpsLlmStatus } | { ok: false; statusCode: number; error: string }> {
    const ownerCheck = this.verifyOwner(userId);
    if (ownerCheck.ok === false) {
      const fail = ownerCheck as { ok: false; status: number; error: string };
      return { ok: false, statusCode: fail.status, error: fail.error };
    }
    const support = this.checkSupport();
    if (!support.supported) return { ok: false, statusCode: 400, error: support.reason || 'VPS tidak didukung.' };
    if (this.installInFlight) return { ok: false, statusCode: 409, error: 'Tunggu instalasi selesai terlebih dahulu.' };

    try {
      const binaryPath = this.findLlamaServerBinary();
      const installed = this.listInstalledModels();
      const model =
        (this.config.activeModelId ? getVpsLlmModelById(this.config.activeModelId) : null) ||
        (installed.length > 0 ? getVpsLlmModelById(installed[0].id) : null);
      if (!fs.existsSync(this.unitPath) || (binaryPath && model)) {
        if (binaryPath && model) {
          await this.writeSystemdUnit({
            binaryPath,
            modelPath: path.join(this.modelsDir, model.fileName),
            model,
            hardware: this.getHardwareReport(),
          });
        } else {
          return this.startService(userId);
        }
      }
      await this.runCmd('systemctl', ['restart', VPS_LLM_SYSTEMD_UNIT], 30_000);
      this.lastError = null;
      this.lastJournalProbeAtMs = 0;
      if (this.installJob?.status === 'failed') this.installJob = null;
      this.pushLog('Layanan LLM di-restart.');
      const healthy = await this.waitForHealth(25_000);
      if (!healthy) {
        const sdAfter = await this.getSystemdState();
        if (!sdAfter.active || sdAfter.subState === 'failed' || sdAfter.subState === 'auto-restart') {
          const reason =
            (await this.captureServiceFailureReason()) ||
            'Layanan masterfx-llm berhenti setelah restart.';
          this.lastError = reason;
          this.pushLog(`ERROR restart: ${reason}`);
          return { ok: false, statusCode: 500, error: reason };
        }
      }
      const next = await this.getStatus(userId);
      if (next.ok) return next;
      const failNext = next as { ok: false; statusCode: number; error: string };
      return { ok: false, statusCode: failNext.statusCode, error: failNext.error };
    } catch (err: any) {
      this.lastError = err?.message || 'Gagal me-restart layanan LLM.';
      this.pushLog(`ERROR restart: ${this.lastError}`);
      return { ok: false, statusCode: 500, error: this.lastError! };
    }
  }

  public async selectModel(params: {
    userId: string;
    modelId: string;
    autoInstall?: boolean;
    autoRestart?: boolean;
  }): Promise<
    | { ok: true; mode: 'switched' | 'installing'; status: VpsLlmStatus }
    | { ok: false; statusCode: number; error: string }
  > {
    const ownerCheck = this.verifyOwner(params.userId);
    if (ownerCheck.ok === false) {
      const fail = ownerCheck as { ok: false; status: number; error: string };
      return { ok: false, statusCode: fail.status, error: fail.error };
    }
    const support = this.checkSupport();
    if (!support.supported) return { ok: false, statusCode: 400, error: support.reason || 'VPS tidak didukung.' };

    const model = getVpsLlmModelById(params.modelId);
    if (!model) {
      return { ok: false, statusCode: 400, error: 'Model tidak valid atau tidak ada di katalog.' };
    }

    const modelPath = path.join(this.modelsDir, model.fileName);
    const binaryPath = this.findLlamaServerBinary();

    if (!fs.existsSync(modelPath) || !binaryPath) {
      if (params.autoInstall === false) {
        return {
          ok: false,
          statusCode: 404,
          error: `Model ${model.name} belum terpasang di VPS. Klik Install untuk mengunduh otomatis.`,
        };
      }
      const started = this.startInstallJob({
        userId: params.userId,
        modelId: model.id,
        autoStart: params.autoRestart !== false,
      });
      if (started.ok === false) {
        const failStart = started as { ok: false; statusCode: number; error: string };
        return { ok: false, statusCode: failStart.statusCode, error: failStart.error };
      }
      const next = await this.getStatus(params.userId);
      if (next.ok === false) {
        const failNext = next as { ok: false; statusCode: number; error: string };
        return { ok: false, statusCode: failNext.statusCode, error: failNext.error };
      }
      return { ok: true, mode: 'installing', status: next.status };
    }

    try {
      await this.bindOwnerIfUnset(params.userId);
      const hw = this.getHardwareReport();
      this.config.activeModelId = model.id;
      this.config.ctxSize = Math.min(model.recommendedCtx, hw.recommendedCtx);
      this.config.threads = hw.recommendedThreads;
      await this.saveConfig();

      await this.writeSystemdUnit({
        binaryPath,
        modelPath,
        model,
        hardware: hw,
      });

      if (params.autoRestart !== false) {
        await this.runCmd('systemctl', ['restart', VPS_LLM_SYSTEMD_UNIT], 30_000);
        this.lastError = null;
        this.lastJournalProbeAtMs = 0;
        if (this.installJob?.status === 'failed') this.installJob = null;
        const healthy = await this.waitForHealth(25_000);
        if (!healthy) {
          const sdAfter = await this.getSystemdState();
          if (!sdAfter.active || sdAfter.subState === 'failed' || sdAfter.subState === 'auto-restart') {
            const reason =
              (await this.captureServiceFailureReason()) ||
              'Layanan masterfx-llm berhenti saat memuat model.';
            this.lastError = reason;
            this.pushLog(`ERROR selectModel: ${reason}`);
            return { ok: false, statusCode: 500, error: reason };
          }
        }
      }

      this.pushLog(`Model aktif diganti ke ${model.name}.`);
      const next = await this.getStatus(params.userId);
      if (next.ok === false) {
        const failNext = next as { ok: false; statusCode: number; error: string };
        return { ok: false, statusCode: failNext.statusCode, error: failNext.error };
      }
      return { ok: true, mode: 'switched', status: next.status };
    } catch (err: any) {
      this.lastError = err?.message || 'Gagal mengganti model aktif.';
      this.pushLog(`ERROR selectModel: ${this.lastError}`);
      return { ok: false, statusCode: 500, error: this.lastError! };
    }
  }

  /**
   * OpenAI-compatible proxy to local loopback llama-server (`127.0.0.1:<port>/v1/chat/completions`).
   * Supports both SSE streaming (`stream: true`) and standard JSON responses.
   */
  public async proxyChatCompletions(params: {
    userId: string;
    body: {
      messages?: VpsLlmChatMessage[];
      prompt?: string;
      model?: string;
      stream?: boolean;
      temperature?: number;
      max_tokens?: number;
    };
    res: http.ServerResponse;
    req: http.IncomingMessage;
  }): Promise<void> {
    const sendJsonErr = (code: number, error: string) => {
      if (params.res.headersSent) return;
      params.res.writeHead(code, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      params.res.end(JSON.stringify({ ok: false, error }));
    };

    const ownerCheck = this.verifyOwner(params.userId);
    if (ownerCheck.ok === false) {
      const fail = ownerCheck as { ok: false; status: number; error: string };
      return sendJsonErr(fail.status, fail.error);
    }

    const apiKey = this.readApiKey();
    if (!apiKey) {
      return sendJsonErr(
        400,
        'LLM Lokal di VPS belum terkonfigurasi. Buka Pengaturan AI > LLM VPS lalu klik Install.'
      );
    }

    const healthy = await this.probeLocalHealth(1800);
    if (!healthy) {
      return sendJsonErr(
        503,
        'Layanan LLM Lokal di VPS sedang tidak aktif atau masih memuat model. Pastikan status Running.'
      );
    }

    const rawMessages: VpsLlmChatMessage[] =
      Array.isArray(params.body?.messages) && params.body.messages.length > 0
        ? params.body.messages
            .filter(
              (m) =>
                m &&
                (m.role === 'system' || m.role === 'user' || m.role === 'assistant') &&
                typeof m.content === 'string'
            )
            .slice(-16)
            .map((m) => ({
              role: m.role,
              content: m.content.slice(0, 12_000),
            }))
        : typeof params.body?.prompt === 'string' && params.body.prompt.trim()
          ? [{ role: 'user', content: params.body.prompt.trim().slice(0, 12_000) }]
          : [];

    if (rawMessages.length === 0) {
      return sendJsonErr(400, 'Parameter messages atau prompt wajib diisi.');
    }

    const stream = Boolean(params.body?.stream);
    const temperature =
      typeof params.body?.temperature === 'number' && Number.isFinite(params.body.temperature)
        ? Math.max(0, Math.min(1.5, params.body.temperature))
        : 0.5;
    const maxTokens =
      typeof params.body?.max_tokens === 'number' && Number.isFinite(params.body.max_tokens)
        ? Math.max(64, Math.min(2048, Math.round(params.body.max_tokens)))
        : 768;

    const payload = JSON.stringify({
      model: this.config.activeModelId || 'local-llm',
      messages: rawMessages,
      stream,
      cache_prompt: true,
      temperature,
      max_tokens: maxTokens,
    });

    await new Promise<void>((resolve) => {
      const upstreamReq = http.request(
        {
          hostname: VPS_LLM_DEFAULT_BIND_HOST,
          port: this.config.bindPort,
          path: '/v1/chat/completions',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload),
            Authorization: `Bearer ${apiKey}`,
            Accept: stream ? 'text/event-stream' : 'application/json',
          },
          timeout: 120_000,
        },
        (upstreamRes) => {
          const statusCode = upstreamRes.statusCode || 502;
          if (stream && statusCode >= 200 && statusCode < 300) {
            params.res.socket?.setNoDelay?.(true);
            params.res.writeHead(200, {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache, no-transform',
              Connection: 'keep-alive',
              'X-Accel-Buffering': 'no',
            });
            params.res.flushHeaders?.();
            upstreamRes.on('data', (chunk) => {
              if (!params.res.writableEnded) {
                params.res.write(chunk);
              }
            });
            upstreamRes.on('end', () => {
              if (!params.res.writableEnded) {
                params.res.end();
              }
              resolve();
            });
            upstreamRes.on('error', () => {
              if (!params.res.writableEnded) {
                params.res.end();
              }
              resolve();
            });
          } else {
            const chunks: Buffer[] = [];
            upstreamRes.on('data', (c: Buffer) => chunks.push(c));
            upstreamRes.on('end', () => {
              const rawText = Buffer.concat(chunks).toString('utf8');
              if (!params.res.headersSent) {
                params.res.writeHead(statusCode, {
                  'Content-Type': 'application/json; charset=utf-8',
                  'Cache-Control': 'no-store',
                });
              }
              if (!params.res.writableEnded) {
                params.res.end(rawText);
              }
              resolve();
            });
          }
        }
      );

      const onClientClose = () => {
        if (params.res.writableEnded) return;
        try {
          upstreamReq.destroy();
        } catch {
          // ignore
        }
        resolve();
      };
      params.res.once('close', onClientClose);

      upstreamReq.on('error', (err) => {
        sendJsonErr(502, `Gagal terhubung ke llama-server lokal: ${err.message}`);
        resolve();
      });
      upstreamReq.on('timeout', () => {
        upstreamReq.destroy();
        sendJsonErr(504, 'Waktu inferensi LLM lokal habis (timeout).');
        resolve();
      });

      upstreamReq.write(payload);
      upstreamReq.end();
    });
  }
}
