import { getAuthMemoryToken } from './authService';
import { vpsAutoTradeService } from './vpsAutoTradeService';
import type { VpsConnectionProfile } from '../types';
import {
  VPS_LLM_MODEL_CATALOG,
  type VpsLlmChatMessage,
  type VpsLlmModelSpec,
  type VpsLlmStatus,
} from '../types/vpsLlm';

export interface VpsLlmServiceSnapshot {
  vpsConnected: boolean;
  vpsHost: string | null;
  vpsLabel: string | null;
  vpsReachable: boolean;
  status: VpsLlmStatus | null;
  models: VpsLlmModelSpec[];
  isLoading: boolean;
  isActing: boolean;
  activeAction: 'install' | 'start' | 'stop' | 'restart' | 'select' | null;
  error: string | null;
  needsWorkerUpdate: boolean;
  lastUpdatedAtMs: number;
}

type Listener = (snap: VpsLlmServiceSnapshot) => void;

function extractApiErrorString(data: any, fallback: string): string {
  const err = data?.error;
  if (typeof err === 'string' && err.trim()) return err.trim();
  if (err && typeof err === 'object') {
    if (typeof err.message === 'string' && err.message.trim()) return err.message.trim();
    if (typeof err.detail === 'string' && err.detail.trim()) return err.detail.trim();
  }
  if (typeof data?.message === 'string' && data.message.trim()) return data.message.trim();
  return fallback;
}

class VpsLlmService {
  private listeners = new Set<Listener>();
  private profile: VpsConnectionProfile | null = null;
  private vpsReachable = false;
  private status: VpsLlmStatus | null = null;
  private isLoading = false;
  private isActing = false;
  private activeAction: VpsLlmServiceSnapshot['activeAction'] = null;
  private error: string | null = null;
  private needsWorkerUpdate = false;
  private lastUpdatedAtMs = 0;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private pollRefCount = 0;
  private initialized = false;
  private lastVpsKey = '';

  private init() {
    if (this.initialized) return;
    this.initialized = true;

    const applyVpsSnapshot = (vpsSnap: ReturnType<typeof vpsAutoTradeService.getSnapshot>) => {
      const nextProfile = vpsSnap.profile || null;
      const nextKey = nextProfile
        ? `${nextProfile.host}:${nextProfile.agentPort}:${nextProfile.agentToken.slice(0, 8)}`
        : '';
      this.profile = nextProfile;
      this.vpsReachable = Boolean(vpsSnap.reachableExternally);

      if (nextKey !== this.lastVpsKey) {
        this.lastVpsKey = nextKey;
        this.status = null;
        this.error = null;
        this.needsWorkerUpdate = false;
        this.lastUpdatedAtMs = 0;
        if (nextProfile && this.pollRefCount > 0) {
          void this.refreshStatus();
        }
      }
      this.emit();
    };

    applyVpsSnapshot(vpsAutoTradeService.getSnapshot());
    vpsAutoTradeService.subscribe(applyVpsSnapshot);
  }

  public getSnapshot(): VpsLlmServiceSnapshot {
    this.init();
    return {
      vpsConnected: Boolean(this.profile?.host && this.profile?.agentToken),
      vpsHost: this.profile?.host || null,
      vpsLabel: this.profile?.label || this.profile?.host || null,
      vpsReachable: this.vpsReachable,
      status: this.status ? { ...this.status } : null,
      models: [...VPS_LLM_MODEL_CATALOG],
      isLoading: this.isLoading,
      isActing: this.isActing,
      activeAction: this.activeAction,
      error: this.error,
      needsWorkerUpdate: this.needsWorkerUpdate,
      lastUpdatedAtMs: this.lastUpdatedAtMs,
    };
  }

  private emit() {
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(snap);
      } catch {
        // ignore
      }
    }
  }

  public subscribe(listener: Listener): () => void {
    this.init();
    this.listeners.add(listener);
    try {
      listener(this.getSnapshot());
    } catch {
      // ignore
    }
    return () => {
      this.listeners.delete(listener);
    };
  }

  public startPolling(): () => void {
    this.init();
    this.pollRefCount += 1;
    if (this.pollRefCount === 1) {
      void this.refreshStatus();
      this.scheduleNextPoll();
    }
    return () => {
      this.pollRefCount = Math.max(0, this.pollRefCount - 1);
      if (this.pollRefCount === 0 && this.pollTimer) {
        clearTimeout(this.pollTimer);
        this.pollTimer = null;
      }
    };
  }

  private scheduleNextPoll() {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.pollRefCount <= 0) return;

    const busy =
      this.status?.serviceState === 'installing' ||
      this.status?.serviceState === 'starting' ||
      this.status?.installJob?.status === 'running';
    const intervalMs = busy ? 2000 : this.profile ? 8000 : 15000;

    this.pollTimer = setTimeout(() => {
      if (this.pollRefCount <= 0) return;
      if (this.profile?.host && this.profile?.agentToken) {
        void this.refreshStatus(true).finally(() => this.scheduleNextPoll());
      } else {
        this.scheduleNextPoll();
      }
    }, intervalMs);
  }

  public buildHeaders(extra: Record<string, string> = {}): Record<string, string> {
    this.init();
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'X-Requested-With': 'MasterFX',
      ...extra,
    };
    const token = getAuthMemoryToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (this.profile?.host) {
      headers['x-vps-host'] = this.profile.host;
      headers['x-vps-port'] = String(this.profile.agentPort || 3847);
      headers['x-vps-token'] = this.profile.agentToken;
    }
    return headers;
  }

  public clearError() {
    this.error = null;
    this.emit();
  }

  public async refreshStatus(silent = false): Promise<VpsLlmStatus | null> {
    this.init();
    if (!this.profile?.host || !this.profile?.agentToken) {
      this.status = null;
      this.isLoading = false;
      this.emit();
      return null;
    }

    if (!silent) {
      this.isLoading = true;
      this.emit();
    }

    try {
      const res = await fetch('/api/vps/llm/status', {
        method: 'GET',
        headers: this.buildHeaders(),
        credentials: 'include',
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 426) {
        this.needsWorkerUpdate = true;
        this.error = extractApiErrorString(data, 'Worker VPS perlu diperbarui agar mendukung LLM Lokal.');
        this.isLoading = false;
        this.emit();
        return null;
      }

      if (!res.ok) {
        this.needsWorkerUpdate = false;
        this.error = extractApiErrorString(
          data,
          res.status === 401
            ? 'Silakan login kembali untuk mengakses LLM VPS.'
            : `Gagal memeriksa status LLM VPS (HTTP ${res.status}).`
        );
        this.isLoading = false;
        this.emit();
        return null;
      }

      this.needsWorkerUpdate = false;
      this.error = null;
      this.status = data as VpsLlmStatus;
      this.lastUpdatedAtMs = Date.now();
      this.isLoading = false;
      this.emit();
      if (this.pollRefCount > 0) this.scheduleNextPoll();
      return this.status;
    } catch {
      if (!silent) {
        this.error = 'Tidak dapat terhubung ke server untuk memeriksa LLM VPS.';
      }
      this.isLoading = false;
      this.emit();
      return null;
    }
  }

  private async runControlAction(
    action: NonNullable<VpsLlmServiceSnapshot['activeAction']>,
    endpoint: string,
    payload: Record<string, any> = {}
  ): Promise<{ ok: boolean; error?: string; status?: VpsLlmStatus | null }> {
    this.init();
    if (!this.profile?.host || !this.profile?.agentToken) {
      const msg = 'Belum ada VPS aktif yang terhubung. Hubungkan VPS terlebih dahulu.';
      this.error = msg;
      this.emit();
      return { ok: false, error: msg };
    }

    this.isActing = true;
    this.activeAction = action;
    this.error = null;
    this.emit();

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: this.buildHeaders(),
        credentials: 'include',
        body: JSON.stringify({
          host: this.profile.host,
          agentPort: this.profile.agentPort,
          agentToken: this.profile.agentToken,
          ...payload,
        }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 426) {
        this.needsWorkerUpdate = true;
      }
      if (!res.ok) {
        const msg = extractApiErrorString(data, `Operasi ${action} gagal (HTTP ${res.status}).`);
        this.error = msg;
        this.isActing = false;
        this.activeAction = null;
        this.emit();
        return { ok: false, error: msg };
      }

      if (data?.status && typeof data.status === 'object' && 'hardware' in data.status) {
        this.status = data.status as VpsLlmStatus;
      } else if (data && typeof data === 'object' && 'hardware' in data) {
        this.status = data as VpsLlmStatus;
      }
      this.lastUpdatedAtMs = Date.now();
      this.needsWorkerUpdate = false;
      this.isActing = false;
      this.activeAction = null;
      this.emit();
      if (this.pollRefCount > 0) this.scheduleNextPoll();
      return { ok: true, status: this.status };
    } catch {
      const msg = 'Koneksi ke VPS terputus saat menjalankan perintah LLM.';
      this.error = msg;
      this.isActing = false;
      this.activeAction = null;
      this.emit();
      return { ok: false, error: msg };
    }
  }

  public install(modelId?: string) {
    return this.runControlAction('install', '/api/vps/llm/install', {
      ...(modelId ? { modelId } : {}),
      autoStart: true,
    });
  }

  public start() {
    return this.runControlAction('start', '/api/vps/llm/start');
  }

  public stop() {
    return this.runControlAction('stop', '/api/vps/llm/stop');
  }

  public restart() {
    return this.runControlAction('restart', '/api/vps/llm/restart');
  }

  public selectModel(modelId: string, autoInstall = true) {
    return this.runControlAction('select', '/api/vps/llm/select-model', {
      modelId,
      autoInstall,
      autoRestart: true,
    });
  }

  /**
   * OpenAI-compatible streaming chat completions against the user's private loopback llama-server
   * proxied through MasterFX backend + authenticated VPS agent.
   */
  public async streamChat(params: {
    messages: VpsLlmChatMessage[];
    temperature?: number;
    maxTokens?: number;
    signal?: AbortSignal;
    onToken?: (delta: string, accumulated: string) => void;
  }): Promise<{ text: string; model: string }> {
    this.init();
    if (!this.profile?.host || !this.profile?.agentToken) {
      throw new Error(
        'Belum ada VPS Linux aktif yang terhubung. Hubungkan VPS di menu Kelola Server VPS.'
      );
    }

    const res = await fetch('/api/vps/llm/chat', {
      method: 'POST',
      headers: this.buildHeaders({
        Accept: 'text/event-stream, application/json',
      }),
      credentials: 'include',
      body: JSON.stringify({
        host: this.profile.host,
        agentPort: this.profile.agentPort,
        agentToken: this.profile.agentToken,
        messages: params.messages,
        stream: true,
        temperature: params.temperature ?? 0.5,
        max_tokens: params.maxTokens ?? 768,
      }),
      signal: params.signal,
    });

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      if (res.status === 426) {
        this.needsWorkerUpdate = true;
        this.emit();
      }
      throw new Error(
        extractApiErrorString(
          data,
          res.status === 401
            ? 'Silakan login kembali untuk menggunakan LLM VPS.'
            : res.status === 503
              ? 'LLM Lokal di VPS sedang tidak aktif. Buka Pengaturan AI > LLM VPS lalu klik Start.'
              : `LLM VPS gagal merespons (HTTP ${res.status}).`
        )
      );
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/event-stream') || !res.body) {
      const data = await res.json().catch(() => ({}));
      const fullText = String(
        data?.choices?.[0]?.message?.content || data?.response || ''
      ).trim();
      if (fullText) {
        params.onToken?.(fullText, fullText);
      }
      return {
        text: fullText,
        model: String(data?.model || this.status?.activeModelId || 'local-llm'),
      };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';
    let accumulated = '';
    let resolvedModel = this.status?.activeModelId || 'local-llm';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line || !line.startsWith('data:')) continue;
          const payload = line.slice(5).trim();
          if (!payload || payload === '[DONE]') continue;
          try {
            const parsed = JSON.parse(payload);
            if (typeof parsed?.model === 'string' && parsed.model) {
              resolvedModel = parsed.model;
            }
            const delta = parsed?.choices?.[0]?.delta?.content;
            if (typeof delta === 'string' && delta.length > 0) {
              accumulated += delta;
              params.onToken?.(delta, accumulated);
            }
          } catch {
            // ignore malformed SSE chunk
          }
        }
      }
    } finally {
      reader.releaseLock();
    }

    return {
      text: accumulated.trim(),
      model: resolvedModel,
    };
  }
}

export const vpsLlmService = new VpsLlmService();
