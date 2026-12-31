import {
  DEFAULT_TRADING_SESSION_WINDOWS,
  EconomicEvent,
  TradingSessionKey,
} from '../types';
import {
  TRADING_SESSION_META,
  WIB_OFFSET_SECONDS,
  formatMinutesAsHHMM,
  getWibMinutesOfDay,
  isMinuteWithinSessionWindow,
  normalizeSessionTimeString,
} from './institutionalRobotGuard';
import { matchesPair } from './economicCalendarService';

export type AutoMappingProviderChoice = 'default' | 'deatcode' | 'xemarux';
export type AutoMappingApplyMode = 'replace_ai' | 'append';

export interface AutoMappingSessionConfig {
  enabled: boolean;
  start: string; // HH:MM WIB
  end: string; // HH:MM WIB
  intervalMinutes: number; // 1..240
  customCommand: string; // Optional override for this session
}

export interface AutoMappingConfig {
  enabled: boolean;
  provider: AutoMappingProviderChoice;
  model: string; // Empty string = follow active model for chosen provider
  commandPrompt: string;
  strictOnlyCommand: boolean;
  applyMode: AutoMappingApplyMode;
  animateOnChart: boolean;
  autoOpenChartOnRun: boolean;
  runOnSessionStart: boolean;
  runOnlyOnActiveCandleMove: boolean;
  avoidHighImpactNews: boolean;
  newsBufferMinutes: number; // 5..120
  maxRunsPerDay: number; // 0 = unlimited, else 1..200
  targetGranularity: number | null; // null = follow active chart timeframe
  sessions: Record<TradingSessionKey, AutoMappingSessionConfig>;
}

export interface AutoMappingLogEntry {
  id: string;
  timestamp: number;
  wibTime: string;
  symbolCode: string;
  granularity: number;
  sessions: TradingSessionKey[];
  trigger: 'auto_interval' | 'session_start' | 'manual';
  status: 'success' | 'skipped' | 'error';
  provider: string;
  model: string;
  drawnCount: number;
  drawnLabels: string[];
  latencyMs: number;
  commandUsed: string;
  message: string;
}

export interface AutoMappingRuntimeState {
  isRunning: boolean;
  currentWibTime: string;
  activeSessions: TradingSessionKey[];
  primarySession: TradingSessionKey | null;
  effectiveIntervalMinutes: number | null;
  lastRunAt: number | null;
  nextRunAt: number | null;
  runsToday: number;
  runsTodayDate: string;
  lastError: string | null;
  lastStatusMessage: string | null;
  lastDrawnCount: number;
  lastDrawnLabels: string[];
  history: AutoMappingLogEntry[];
}

export interface AutoMappingCommandPreset {
  id: string;
  label: string;
  prompt: string;
}

export const AUTO_MAPPING_PRESETS: ReadonlyArray<AutoMappingCommandPreset> = [
  {
    id: 'supply_demand',
    label: 'Supply & Demand',
    prompt:
      'Tandai hanya zona Supply dan Demand yang masih fresh dan belum termitigasi beserta label singkat (misal "Supply Fresh", "Demand Fresh"). Jangan gambar indikator/alat lain selain zona Supply dan Demand.',
  },
  {
    id: 'smc_clean',
    label: 'SMC Lengkap',
    prompt:
      'Petakan struktur SMC bersih pada chart: titik BOS/CHoCH utama, Order Block belum termitigasi, dan FVG fresh terdekat saja. Jaga label singkat & rapi.',
  },
  {
    id: 'liquidity',
    label: 'Liquidity & Sweep',
    prompt:
      'Tandai hanya level likuiditas kunci: BSL, SSL, EQH/EQL, serta area sweep terbaru beserta label singkat.',
  },
  {
    id: 'snr',
    label: 'Support & Resistance',
    prompt:
      'Tandai hanya garis horizontal Support dan Resistance utama yang paling sering diuji harga beserta 1 trendline struktur dominan.',
  },
  {
    id: 'fvg_ifvg',
    label: 'FVG & IFVG',
    prompt:
      'Tandai hanya zona Fair Value Gap (FVG) dan Inverse FVG (IFVG) yang aktif/fresh beserta label singkat arah dan timeframe.',
  },
  {
    id: 'fib_ote',
    label: 'Fibonacci OTE',
    prompt:
      'Tarik hanya 1 Fibonacci Retracement pada swing leg aktif terbaru dan tandai zona OTE (0.618–0.786).',
  },
  {
    id: 'setup_rr',
    label: 'Setup Entry R:R',
    prompt:
      'Gambar hanya 1 setup R:R terkuat (long_position atau short_position) beserta 1 zona entry asalnya dan invalidasi SL/TP yang jelas.',
  },
];

const CONFIG_STORAGE_KEY = 'masterfx_ai_auto_mapping_config_v1';
const STATE_STORAGE_KEY = 'masterfx_ai_auto_mapping_state_v1';
const MAX_HISTORY_ENTRIES = 25;

export function getWibDateString(nowSec: number = Math.floor(Date.now() / 1000)): string {
  const shiftedMs = (Math.floor(nowSec) + WIB_OFFSET_SECONDS) * 1000;
  const d = new Date(shiftedMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getWibTimeString(nowSec: number = Math.floor(Date.now() / 1000)): string {
  return formatMinutesAsHHMM(getWibMinutesOfDay(nowSec));
}

export function createDefaultAutoMappingConfig(): AutoMappingConfig {
  return {
    enabled: false,
    provider: 'default',
    model: '',
    commandPrompt: AUTO_MAPPING_PRESETS[0].prompt,
    strictOnlyCommand: true,
    applyMode: 'replace_ai',
    animateOnChart: true,
    autoOpenChartOnRun: false,
    runOnSessionStart: true,
    runOnlyOnActiveCandleMove: true,
    avoidHighImpactNews: true,
    newsBufferMinutes: 15,
    maxRunsPerDay: 24,
    targetGranularity: null,
    sessions: {
      asia: {
        enabled: false,
        start: DEFAULT_TRADING_SESSION_WINDOWS.asia.start,
        end: DEFAULT_TRADING_SESSION_WINDOWS.asia.end,
        intervalMinutes: 60,
        customCommand: '',
      },
      london: {
        enabled: true,
        start: DEFAULT_TRADING_SESSION_WINDOWS.london.start,
        end: DEFAULT_TRADING_SESSION_WINDOWS.london.end,
        intervalMinutes: 15,
        customCommand: '',
      },
      new_york: {
        enabled: true,
        start: DEFAULT_TRADING_SESSION_WINDOWS.new_york.start,
        end: DEFAULT_TRADING_SESSION_WINDOWS.new_york.end,
        intervalMinutes: 10,
        customCommand: '',
      },
    },
  };
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeSessionConfig(
  key: TradingSessionKey,
  raw: unknown
): AutoMappingSessionConfig {
  const defaults = createDefaultAutoMappingConfig().sessions[key];
  if (!raw || typeof raw !== 'object') return { ...defaults };
  const obj = raw as Record<string, unknown>;
  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : defaults.enabled,
    start: normalizeSessionTimeString(obj.start, defaults.start),
    end: normalizeSessionTimeString(obj.end, defaults.end),
    intervalMinutes: clampInt(obj.intervalMinutes, 1, 240, defaults.intervalMinutes),
    customCommand: typeof obj.customCommand === 'string' ? obj.customCommand.slice(0, 600) : '',
  };
}

function normalizeConfig(raw: unknown): AutoMappingConfig {
  const defaults = createDefaultAutoMappingConfig();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  const provider: AutoMappingProviderChoice =
    obj.provider === 'deatcode' || obj.provider === 'xemarux' ? obj.provider : 'default';
  const applyMode: AutoMappingApplyMode = obj.applyMode === 'append' ? 'append' : 'replace_ai';
  const targetGranularityRaw = Number(obj.targetGranularity);
  const targetGranularity =
    Number.isFinite(targetGranularityRaw) && targetGranularityRaw >= 60
      ? Math.round(targetGranularityRaw)
      : null;
  const sessionsObj = (obj.sessions && typeof obj.sessions === 'object'
    ? obj.sessions
    : {}) as Record<string, unknown>;

  return {
    enabled: typeof obj.enabled === 'boolean' ? obj.enabled : defaults.enabled,
    provider,
    model: typeof obj.model === 'string' ? obj.model.trim() : '',
    commandPrompt:
      typeof obj.commandPrompt === 'string' && obj.commandPrompt.trim()
        ? obj.commandPrompt.slice(0, 1200)
        : defaults.commandPrompt,
    strictOnlyCommand:
      typeof obj.strictOnlyCommand === 'boolean' ? obj.strictOnlyCommand : defaults.strictOnlyCommand,
    applyMode,
    animateOnChart:
      typeof obj.animateOnChart === 'boolean' ? obj.animateOnChart : defaults.animateOnChart,
    autoOpenChartOnRun:
      typeof obj.autoOpenChartOnRun === 'boolean'
        ? obj.autoOpenChartOnRun
        : defaults.autoOpenChartOnRun,
    runOnSessionStart:
      typeof obj.runOnSessionStart === 'boolean'
        ? obj.runOnSessionStart
        : defaults.runOnSessionStart,
    runOnlyOnActiveCandleMove:
      typeof obj.runOnlyOnActiveCandleMove === 'boolean'
        ? obj.runOnlyOnActiveCandleMove
        : defaults.runOnlyOnActiveCandleMove,
    avoidHighImpactNews:
      typeof obj.avoidHighImpactNews === 'boolean'
        ? obj.avoidHighImpactNews
        : defaults.avoidHighImpactNews,
    newsBufferMinutes: clampInt(obj.newsBufferMinutes, 0, 120, defaults.newsBufferMinutes),
    maxRunsPerDay: clampInt(obj.maxRunsPerDay, 0, 200, defaults.maxRunsPerDay),
    targetGranularity,
    sessions: {
      asia: normalizeSessionConfig('asia', sessionsObj.asia),
      london: normalizeSessionConfig('london', sessionsObj.london),
      new_york: normalizeSessionConfig('new_york', sessionsObj.new_york),
    },
  };
}

export function evaluateAutoMappingSessionStatus(
  config: AutoMappingConfig,
  nowSec: number = Math.floor(Date.now() / 1000)
): {
  currentWibTime: string;
  activeSessions: TradingSessionKey[];
  primarySession: TradingSessionKey | null;
  effectiveIntervalMinutes: number | null;
  effectiveCommand: string;
} {
  const currentMin = getWibMinutesOfDay(nowSec);
  const currentWibTime = formatMinutesAsHHMM(currentMin);
  const activeSessions: TradingSessionKey[] = [];
  let primarySession: TradingSessionKey | null = null;
  let effectiveIntervalMinutes: number | null = null;

  for (const meta of TRADING_SESSION_META) {
    const sc = config.sessions[meta.key];
    if (!sc?.enabled) continue;
    if (isMinuteWithinSessionWindow(currentMin, sc.start, sc.end)) {
      activeSessions.push(meta.key);
      if (effectiveIntervalMinutes === null || sc.intervalMinutes < effectiveIntervalMinutes) {
        effectiveIntervalMinutes = sc.intervalMinutes;
        primarySession = meta.key;
      }
    }
  }

  const sessionOverride =
    primarySession && config.sessions[primarySession]?.customCommand?.trim()
      ? config.sessions[primarySession].customCommand.trim()
      : '';
  const effectiveCommand = sessionOverride || config.commandPrompt.trim() || AUTO_MAPPING_PRESETS[0].prompt;

  return {
    currentWibTime,
    activeSessions,
    primarySession,
    effectiveIntervalMinutes,
    effectiveCommand,
  };
}

export function formatSessionLabel(key: TradingSessionKey): string {
  return TRADING_SESSION_META.find((m) => m.key === key)?.label || key;
}

export function formatSessionShortLabel(key: TradingSessionKey): string {
  return TRADING_SESSION_META.find((m) => m.key === key)?.shortLabel || key;
}

export function isHighImpactNewsBlockingMapping(
  events: EconomicEvent[] | undefined,
  symbolCode: string,
  bufferMinutes: number,
  nowSec: number = Math.floor(Date.now() / 1000)
): { blocked: boolean; reason?: string } {
  if (!Array.isArray(events) || events.length === 0 || bufferMinutes <= 0) {
    return { blocked: false };
  }
  const bufferSec = bufferMinutes * 60;
  for (const ev of events) {
    if (!ev || ev.impactLevel !== 'high') continue;
    if (!matchesPair(ev, symbolCode)) continue;
    const evTimeSec =
      typeof ev.timestamp === 'number' && Number.isFinite(ev.timestamp)
        ? ev.timestamp > 1e12
          ? Math.floor(ev.timestamp / 1000)
          : Math.floor(ev.timestamp)
        : 0;
    if (!evTimeSec) continue;
    const delta = evTimeSec - nowSec;
    if (Math.abs(delta) <= bufferSec) {
      const mins = Math.round(Math.abs(delta) / 60);
      return {
        blocked: true,
        reason:
          delta >= 0
            ? `News High-Impact "${ev.title}" (${mins} mnt lagi)`
            : `Pasca News High-Impact "${ev.title}" (${mins} mnt lalu)`,
      };
    }
  }
  return { blocked: false };
}

function loadConfig(): AutoMappingConfig {
  if (typeof window === 'undefined') return createDefaultAutoMappingConfig();
  try {
    const raw = window.localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return createDefaultAutoMappingConfig();
    return normalizeConfig(JSON.parse(raw));
  } catch {
    return createDefaultAutoMappingConfig();
  }
}

function persistConfig(config: AutoMappingConfig) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore storage errors
  }
}

function loadRuntimePersisted(): Partial<AutoMappingRuntimeState> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STATE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const today = getWibDateString();
    return {
      lastRunAt: typeof parsed?.lastRunAt === 'number' ? parsed.lastRunAt : null,
      runsToday: parsed?.runsTodayDate === today ? Number(parsed?.runsToday) || 0 : 0,
      runsTodayDate: today,
      lastDrawnCount: Number(parsed?.lastDrawnCount) || 0,
      lastDrawnLabels: Array.isArray(parsed?.lastDrawnLabels)
        ? parsed.lastDrawnLabels.filter((x: unknown): x is string => typeof x === 'string').slice(0, 12)
        : [],
      history: Array.isArray(parsed?.history) ? parsed.history.slice(0, MAX_HISTORY_ENTRIES) : [],
    };
  } catch {
    return {};
  }
}

function persistRuntimeState(state: AutoMappingRuntimeState) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      STATE_STORAGE_KEY,
      JSON.stringify({
        lastRunAt: state.lastRunAt,
        runsToday: state.runsToday,
        runsTodayDate: state.runsTodayDate,
        lastDrawnCount: state.lastDrawnCount,
        lastDrawnLabels: state.lastDrawnLabels,
        history: state.history.slice(0, MAX_HISTORY_ENTRIES),
      })
    );
  } catch {
    // ignore storage errors
  }
}

type Listener = () => void;

class AiAutoMappingService {
  private config: AutoMappingConfig;
  private state: AutoMappingRuntimeState;
  private listeners = new Set<Listener>();
  private lastMarketSignature: string | null = null;
  private seenSessionSnapshot = new Set<TradingSessionKey>();
  private sessionBaselineInitialized = false;

  constructor() {
    this.config = loadConfig();
    const persisted = loadRuntimePersisted();
    const nowSec = Math.floor(Date.now() / 1000);
    const evalStatus = evaluateAutoMappingSessionStatus(this.config, nowSec);
    this.state = {
      isRunning: false,
      currentWibTime: evalStatus.currentWibTime,
      activeSessions: evalStatus.activeSessions,
      primarySession: evalStatus.primarySession,
      effectiveIntervalMinutes: evalStatus.effectiveIntervalMinutes,
      lastRunAt: persisted.lastRunAt ?? null,
      nextRunAt: null,
      runsToday: persisted.runsToday ?? 0,
      runsTodayDate: persisted.runsTodayDate ?? getWibDateString(nowSec),
      lastError: null,
      lastStatusMessage: null,
      lastDrawnCount: persisted.lastDrawnCount ?? 0,
      lastDrawnLabels: persisted.lastDrawnLabels ?? [],
      history: persisted.history ?? [],
    };
    this.recomputeNextRunAt(Date.now());
  }

  public getConfig(): AutoMappingConfig {
    return this.config;
  }

  public getState(): AutoMappingRuntimeState {
    return this.state;
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // ignore subscriber errors
      }
    }
  }

  private recomputeNextRunAt(nowMs: number) {
    if (!this.config.enabled || !this.state.effectiveIntervalMinutes) {
      this.state.nextRunAt = null;
      return;
    }
    const intervalMs = this.state.effectiveIntervalMinutes * 60_000;
    if (!this.state.lastRunAt) {
      this.state.nextRunAt = nowMs + Math.min(intervalMs, 15_000);
    } else {
      const candidate = this.state.lastRunAt + intervalMs;
      this.state.nextRunAt = candidate > nowMs ? candidate : nowMs + 5_000;
    }
  }

  public updateConfig(patch: Partial<AutoMappingConfig>): AutoMappingConfig {
    const next = normalizeConfig({
      ...this.config,
      ...patch,
      sessions: patch.sessions ? { ...this.config.sessions, ...patch.sessions } : this.config.sessions,
    });
    const wasEnabled = this.config.enabled;
    this.config = next;
    persistConfig(next);
    const nowMs = Date.now();
    const evalStatus = evaluateAutoMappingSessionStatus(next, Math.floor(nowMs / 1000));
    this.state = {
      ...this.state,
      currentWibTime: evalStatus.currentWibTime,
      activeSessions: evalStatus.activeSessions,
      primarySession: evalStatus.primarySession,
      effectiveIntervalMinutes: evalStatus.effectiveIntervalMinutes,
      lastError: next.enabled ? this.state.lastError : null,
    };
    if (!wasEnabled && next.enabled && evalStatus.activeSessions.length > 0 && evalStatus.effectiveIntervalMinutes) {
      // Schedule first run cleanly soon after enabling
      this.state.nextRunAt = nowMs + 5_000;
    } else {
      this.recomputeNextRunAt(nowMs);
    }
    this.emit();
    return this.config;
  }

  public updateSession(
    sessionKey: TradingSessionKey,
    patch: Partial<AutoMappingSessionConfig>
  ): AutoMappingConfig {
    return this.updateConfig({
      sessions: {
        ...this.config.sessions,
        [sessionKey]: {
          ...this.config.sessions[sessionKey],
          ...patch,
        },
      },
    });
  }

  public resetConfig(): AutoMappingConfig {
    this.config = createDefaultAutoMappingConfig();
    persistConfig(this.config);
    const evalStatus = evaluateAutoMappingSessionStatus(this.config);
    this.state = {
      ...this.state,
      currentWibTime: evalStatus.currentWibTime,
      activeSessions: evalStatus.activeSessions,
      primarySession: evalStatus.primarySession,
      effectiveIntervalMinutes: evalStatus.effectiveIntervalMinutes,
      nextRunAt: null,
      lastError: null,
      lastStatusMessage: 'Pengaturan dikembalikan ke default.',
    };
    this.emit();
    return this.config;
  }

  public tickClock(nowMs: number = Date.now()): {
    enteredSession: TradingSessionKey | null;
    intervalDue: boolean;
  } {
    const nowSec = Math.floor(nowMs / 1000);
    const today = getWibDateString(nowSec);
    const evalStatus = evaluateAutoMappingSessionStatus(this.config, nowSec);

    let enteredSession: TradingSessionKey | null = null;
    if (!this.sessionBaselineInitialized) {
      this.seenSessionSnapshot = new Set(evalStatus.activeSessions);
      this.sessionBaselineInitialized = true;
    } else {
      for (const s of evalStatus.activeSessions) {
        if (!this.seenSessionSnapshot.has(s)) {
          enteredSession = s;
          break;
        }
      }
      this.seenSessionSnapshot = new Set(evalStatus.activeSessions);
    }

    const runsToday = this.state.runsTodayDate === today ? this.state.runsToday : 0;
    let nextRunAt = this.state.nextRunAt;
    if (!this.config.enabled || !evalStatus.effectiveIntervalMinutes) {
      nextRunAt = null;
    } else if (!nextRunAt) {
      const intervalMs = evalStatus.effectiveIntervalMinutes * 60_000;
      nextRunAt = this.state.lastRunAt
        ? Math.max(nowMs + 5_000, this.state.lastRunAt + intervalMs)
        : nowMs + Math.min(intervalMs, 15_000);
    }

    const changed =
      this.state.currentWibTime !== evalStatus.currentWibTime ||
      this.state.primarySession !== evalStatus.primarySession ||
      this.state.effectiveIntervalMinutes !== evalStatus.effectiveIntervalMinutes ||
      this.state.runsTodayDate !== today ||
      this.state.nextRunAt !== nextRunAt ||
      this.state.activeSessions.join(',') !== evalStatus.activeSessions.join(',');

    if (changed) {
      this.state = {
        ...this.state,
        currentWibTime: evalStatus.currentWibTime,
        activeSessions: evalStatus.activeSessions,
        primarySession: evalStatus.primarySession,
        effectiveIntervalMinutes: evalStatus.effectiveIntervalMinutes,
        runsToday,
        runsTodayDate: today,
        nextRunAt,
      };
      this.emit();
    }

    const intervalDue = Boolean(
      this.config.enabled &&
        !this.state.isRunning &&
        evalStatus.activeSessions.length > 0 &&
        evalStatus.effectiveIntervalMinutes &&
        nextRunAt !== null &&
        nowMs >= nextRunAt
    );

    return {
      enteredSession: this.config.enabled && this.config.runOnSessionStart ? enteredSession : null,
      intervalDue,
    };
  }

  public setRunning(running: boolean, statusMessage?: string | null) {
    this.state = {
      ...this.state,
      isRunning: running,
      ...(statusMessage !== undefined ? { lastStatusMessage: statusMessage } : {}),
    };
    this.emit();
  }

  public hasMarketMoved(signature: string): boolean {
    if (!signature) return true;
    if (this.lastMarketSignature === signature) return false;
    return true;
  }

  public recordResult(params: {
    symbolCode: string;
    granularity: number;
    sessions: TradingSessionKey[];
    trigger: 'auto_interval' | 'session_start' | 'manual';
    status: 'success' | 'skipped' | 'error';
    provider: string;
    model: string;
    drawnCount: number;
    drawnLabels: string[];
    latencyMs: number;
    commandUsed: string;
    message: string;
    marketSignature?: string;
  }) {
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const today = getWibDateString(nowSec);
    const entry: AutoMappingLogEntry = {
      id: `map_${nowMs.toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowMs,
      wibTime: getWibTimeString(nowSec),
      symbolCode: params.symbolCode,
      granularity: params.granularity,
      sessions: params.sessions,
      trigger: params.trigger,
      status: params.status,
      provider: params.provider,
      model: params.model,
      drawnCount: params.drawnCount,
      drawnLabels: params.drawnLabels.slice(0, 12),
      latencyMs: params.latencyMs,
      commandUsed: params.commandUsed.slice(0, 240),
      message: params.message,
    };

    const nextRunsToday =
      params.status === 'success'
        ? (this.state.runsTodayDate === today ? this.state.runsToday : 0) + 1
        : this.state.runsTodayDate === today
          ? this.state.runsToday
          : 0;

    if (params.status === 'success' && params.marketSignature) {
      this.lastMarketSignature = params.marketSignature;
    }

    const intervalMs = this.state.effectiveIntervalMinutes
      ? this.state.effectiveIntervalMinutes * 60_000
      : null;

    this.state = {
      ...this.state,
      isRunning: false,
      lastRunAt: params.status === 'success' ? nowMs : this.state.lastRunAt,
      nextRunAt:
        this.config.enabled && intervalMs
          ? nowMs + (params.status === 'error' ? Math.min(intervalMs, 180_000) : intervalMs)
          : null,
      runsToday: nextRunsToday,
      runsTodayDate: today,
      lastError: params.status === 'error' ? params.message : null,
      lastStatusMessage: params.message,
      lastDrawnCount: params.status === 'success' ? params.drawnCount : this.state.lastDrawnCount,
      lastDrawnLabels:
        params.status === 'success' ? params.drawnLabels.slice(0, 12) : this.state.lastDrawnLabels,
      history: [entry, ...this.state.history].slice(0, MAX_HISTORY_ENTRIES),
    };
    persistRuntimeState(this.state);
    this.emit();
  }

  public clearHistory() {
    this.state = {
      ...this.state,
      history: [],
    };
    persistRuntimeState(this.state);
    this.emit();
  }
}

export const aiAutoMappingService = new AiAutoMappingService();
