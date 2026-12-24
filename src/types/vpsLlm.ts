export type VpsLlmServiceState =
  | 'not_installed'
  | 'installing'
  | 'stopped'
  | 'starting'
  | 'running'
  | 'error';

export type VpsLlmCapacityTier = 'minimal' | 'entry' | 'standard' | 'pro';

export type VpsLlmModelCompatibility = 'recommended' | 'compatible' | 'tight' | 'too_large';

export interface VpsLlmModelSpec {
  id: string;
  name: string;
  vendor: string;
  parameters: string;
  quantization: string;
  tier: VpsLlmCapacityTier;
  fileName: string;
  downloadUrl: string;
  sizeMb: number;
  ramRequiredMb: number;
  diskRequiredMb: number;
  recommendedCtx: number;
  description: string;
}

export const VPS_LLM_DEFAULT_BIND_HOST = '127.0.0.1';
export const VPS_LLM_DEFAULT_BIND_PORT = 8089;
export const VPS_LLM_SYSTEMD_UNIT = 'masterfx-llm.service';

export const VPS_LLM_MODEL_CATALOG: readonly VpsLlmModelSpec[] = [
  {
    id: 'qwen2.5-0.5b-instruct-q4_k_m',
    name: 'Qwen 2.5 0.5B Instruct',
    vendor: 'Qwen',
    parameters: '0.5B',
    quantization: 'Q4_K_M',
    tier: 'minimal',
    fileName: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/qwen2.5-0.5b-instruct-q4_k_m.gguf',
    sizeMb: 491,
    ramRequiredMb: 850,
    diskRequiredMb: 1200,
    recommendedCtx: 2048,
    description: 'Sangat ringan untuk VPS trading RAM kecil (1–2 GB). Respon cepat tanpa membebani robot.',
  },
  {
    id: 'llama-3.2-1b-instruct-q4_k_m',
    name: 'Llama 3.2 1B Instruct',
    vendor: 'Meta',
    parameters: '1B',
    quantization: 'Q4_K_M',
    tier: 'entry',
    fileName: 'Llama-3.2-1B-Instruct-Q4_K_M.gguf',
    downloadUrl:
      'https://huggingface.co/bartowski/Llama-3.2-1B-Instruct-GGUF/resolve/main/Llama-3.2-1B-Instruct-Q4_K_M.gguf',
    sizeMb: 808,
    ramRequiredMb: 1350,
    diskRequiredMb: 1800,
    recommendedCtx: 2048,
    description: 'Ringan dan efisien untuk VPS 2–3 GB RAM. Cocok untuk ringkasan pasar dan tanya jawab cepat.',
  },
  {
    id: 'qwen2.5-1.5b-instruct-q4_k_m',
    name: 'Qwen 2.5 1.5B Instruct',
    vendor: 'Qwen',
    parameters: '1.5B',
    quantization: 'Q4_K_M',
    tier: 'entry',
    fileName: 'qwen2.5-1.5b-instruct-q4_k_m.gguf',
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf',
    sizeMb: 1117,
    ramRequiredMb: 1750,
    diskRequiredMb: 2200,
    recommendedCtx: 3072,
    description: 'Keseimbangan terbaik bahasa Indonesia & kecepatan untuk VPS 3–4 GB RAM.',
  },
  {
    id: 'llama-3.2-3b-instruct-q4_k_m',
    name: 'Llama 3.2 3B Instruct',
    vendor: 'Meta',
    parameters: '3B',
    quantization: 'Q4_K_M',
    tier: 'standard',
    fileName: 'Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    downloadUrl:
      'https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    sizeMb: 2019,
    ramRequiredMb: 2900,
    diskRequiredMb: 3500,
    recommendedCtx: 4096,
    description: 'Penalaran lebih tajam untuk VPS 4–6 GB RAM sambil tetap menjaga ruang aman robot trading.',
  },
  {
    id: 'qwen2.5-3b-instruct-q4_k_m',
    name: 'Qwen 2.5 3B Instruct',
    vendor: 'Qwen',
    parameters: '3B',
    quantization: 'Q4_K_M',
    tier: 'standard',
    fileName: 'qwen2.5-3b-instruct-q4_k_m.gguf',
    downloadUrl:
      'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf',
    sizeMb: 2104,
    ramRequiredMb: 3050,
    diskRequiredMb: 3600,
    recommendedCtx: 4096,
    description: 'Sangat kuat untuk instruksi terstruktur & bahasa Indonesia di VPS 4–6 GB RAM.',
  },
  {
    id: 'qwen2.5-7b-instruct-q4_k_m',
    name: 'Qwen 2.5 7B Instruct',
    vendor: 'Qwen',
    parameters: '7B',
    quantization: 'Q4_K_M',
    tier: 'pro',
    fileName: 'Qwen2.5-7B-Instruct-Q4_K_M.gguf',
    downloadUrl:
      'https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF/resolve/main/Qwen2.5-7B-Instruct-Q4_K_M.gguf',
    sizeMb: 4683,
    ramRequiredMb: 6200,
    diskRequiredMb: 7500,
    recommendedCtx: 4096,
    description: 'Analisis mendalam kualitas tinggi khusus VPS berkapasitas besar (8 GB+ RAM).',
  },
];

export function getVpsLlmModelById(modelId?: string | null): VpsLlmModelSpec | null {
  if (!modelId || typeof modelId !== 'string') return null;
  const trimmed = modelId.trim();
  return VPS_LLM_MODEL_CATALOG.find((m) => m.id === trimmed) || null;
}

export interface VpsLlmHardwareReport {
  hostname: string;
  osName: string;
  platform: string;
  arch: string;
  cpuCores: number;
  cpuModel: string | null;
  cpuUsagePct: number;
  ramTotalMb: number;
  ramUsedMb: number;
  ramAvailableMb: number;
  swapTotalMb: number;
  swapFreeMb: number;
  diskTotalMb: number | null;
  diskFreeMb: number | null;
  reservedForRobotMb: number;
  llmBudgetMb: number;
  recommendedCtx: number;
  recommendedThreads: number;
  recommendedModelId: string;
  swapRecommended: boolean;
  capacityTier: VpsLlmCapacityTier;
}

export interface VpsLlmInstallJobState {
  status: 'idle' | 'running' | 'completed' | 'failed';
  step: string;
  message: string;
  progressPct: number;
  downloadedBytes: number;
  totalBytes: number;
  modelId: string | null;
  startedAtMs: number | null;
  updatedAtMs: number;
  error: string | null;
}

export interface VpsLlmInstalledModelInfo {
  id: string;
  name: string;
  fileName: string;
  sizeMb: number;
  path: string;
}

export interface VpsLlmStatus {
  ok: boolean;
  supported: boolean;
  unsupportedReason: string | null;
  ownerUserId: string | null;
  engineInstalled: boolean;
  engineVersion: string | null;
  enginePath: string | null;
  serviceState: VpsLlmServiceState;
  systemdEnabled: boolean;
  systemdActive: boolean;
  systemdSubState: string;
  systemdUnitName: string;
  autoRestart247: boolean;
  bindHost: string;
  bindPort: number;
  publicPortExposed: boolean;
  apiKeyConfigured: boolean;
  activeModelId: string | null;
  activeModelName: string | null;
  installedModelIds: string[];
  installedModels: VpsLlmInstalledModelInfo[];
  memoryMaxMb: number | null;
  cpuQuotaPct: number | null;
  oomScoreAdjust: number;
  ctxSize: number;
  threads: number;
  hardware: VpsLlmHardwareReport;
  installJob: VpsLlmInstallJobState | null;
  lastError: string | null;
  recentLogs: string[];
  collectedAtMs: number;
  workerBuildVersion?: number;
}

export interface VpsLlmChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * Reserves sufficient RAM for Linux OS, MasterFX trading worker, and MT4/MT5 bridges
 * so local LLM inference never disrupts automated trading execution.
 */
export function computeVpsLlmBudget(params: {
  ramTotalMb: number;
  ramAvailableMb: number;
  swapTotalMb: number;
  cpuCores: number;
}): {
  reservedForRobotMb: number;
  llmBudgetMb: number;
  recommendedCtx: number;
  recommendedThreads: number;
  swapRecommended: boolean;
  capacityTier: VpsLlmCapacityTier;
} {
  const total = Math.max(256, Math.round(params.ramTotalMb));
  const swap = Math.max(0, Math.round(params.swapTotalMb));
  const cores = Math.max(1, Math.round(params.cpuCores));

  // Reserve headroom for OS + MasterFX trading worker + broker/MT bridge
  const reservedForRobotMb =
    total <= 1536
      ? Math.max(480, Math.round(total * 0.42))
      : total <= 3072
        ? Math.max(850, Math.round(total * 0.36))
        : total <= 6144
          ? Math.max(1250, Math.round(total * 0.28))
          : Math.max(1800, Math.round(total * 0.22));

  // Effective safe RAM ceiling for llama-server (include up to 50% of swap on tight boxes, capped)
  const swapAllowanceMb = Math.min(2048, Math.round(swap * 0.4));
  const rawBudget = Math.max(0, total - reservedForRobotMb);
  const llmBudgetMb = Math.max(512, rawBudget + (total <= 2560 ? Math.round(swapAllowanceMb * 0.6) : 0));

  let capacityTier: VpsLlmCapacityTier = 'minimal';
  if (llmBudgetMb >= 6500) capacityTier = 'pro';
  else if (llmBudgetMb >= 3100) capacityTier = 'standard';
  else if (llmBudgetMb >= 1450) capacityTier = 'entry';

  const recommendedCtx =
    llmBudgetMb >= 5000 ? 4096 : llmBudgetMb >= 2500 ? 3072 : llmBudgetMb >= 1400 ? 2048 : 1536;

  // Leave at least 1 CPU core free for trading worker on multi-core VPS
  const recommendedThreads = cores <= 1 ? 1 : cores === 2 ? 1 : Math.min(6, cores - 1);
  const swapRecommended = total <= 3072 && swap < 1024;

  return {
    reservedForRobotMb,
    llmBudgetMb,
    recommendedCtx,
    recommendedThreads,
    swapRecommended,
    capacityTier,
  };
}

export function evaluateModelCompatibility(
  model: VpsLlmModelSpec,
  hardware: Pick<VpsLlmHardwareReport, 'llmBudgetMb' | 'diskFreeMb' | 'recommendedModelId'>
): {
  status: VpsLlmModelCompatibility;
  reason: string;
} {
  if (hardware.diskFreeMb !== null && hardware.diskFreeMb < model.diskRequiredMb) {
    return {
      status: 'too_large',
      reason: `Ruang disk tidak cukup (butuh ${(model.diskRequiredMb / 1024).toFixed(1)} GB kosong).`,
    };
  }
  if (hardware.llmBudgetMb < model.ramRequiredMb * 0.8) {
    return {
      status: 'too_large',
      reason: `RAM aman untuk AI hanya ${(hardware.llmBudgetMb / 1024).toFixed(1)} GB (butuh ~${(model.ramRequiredMb / 1024).toFixed(1)} GB).`,
    };
  }
  if (hardware.recommendedModelId === model.id) {
    return {
      status: 'recommended',
      reason: 'Paling seimbang dengan kapasitas VPS Anda dan aman untuk robot trading.',
    };
  }
  if (hardware.llmBudgetMb < model.ramRequiredMb) {
    return {
      status: 'tight',
      reason: 'Cukup ketat; gunakan konteks lebih kecil atau aktifkan swap agar robot tetap lancar.',
    };
  }
  return {
    status: 'compatible',
    reason: 'Sesuai dengan kapasitas VPS Anda.',
  };
}

export function recommendModelForHardware(params: {
  llmBudgetMb: number;
  diskFreeMb: number | null;
}): VpsLlmModelSpec {
  const ordered = [...VPS_LLM_MODEL_CATALOG].reverse();
  for (const model of ordered) {
    const diskOk = params.diskFreeMb === null || params.diskFreeMb >= model.diskRequiredMb;
    if (diskOk && params.llmBudgetMb >= model.ramRequiredMb) {
      return model;
    }
  }
  return VPS_LLM_MODEL_CATALOG[0];
}
