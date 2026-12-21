import {
  AutoSignalBotExecutionRules,
  DEFAULT_STOP_GRID_BOT_STRATEGY_CONFIG,
  StopGridBotStrategyConfig,
} from '../types';

export const STOP_GRID_COMMENT_PREFIX = 'MFX_SG_';

export function isStopGridOrderComment(comment: string | undefined | null): boolean {
  const raw = String(comment || '').trim().toUpperCase();
  if (!raw) return false;
  return /^(?:MFX|MFXVPS)_SG_[A-Z0-9_]+/i.test(raw);
}

export function extractStopGridCycleId(comment: string | undefined | null): string | null {
  const raw = String(comment || '').trim().toUpperCase();
  const match = /(?:MFX|MFXVPS)_SG_([A-Z0-9]+)(?:_[BS]\d+)?/i.exec(raw);
  return match ? match[1] : null;
}

export function buildStopGridComment(
  cycleTag: string,
  side: 'BUY' | 'SELL',
  layerIdx: number,
  source: 'local' | 'vps' = 'local'
): string {
  const prefix = source === 'vps' ? 'MFXVPS_SG' : 'MFX_SG';
  const sChar = side === 'SELL' ? 'S' : 'B';
  return `${prefix}_${cycleTag}_${sChar}${layerIdx}`.slice(0, 31);
}

function clampNumber(
  val: unknown,
  min: number,
  max: number,
  fallback: number,
  decimals = 0
): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  const clamped = Math.max(min, Math.min(max, n));
  if (decimals <= 0) return Math.round(clamped);
  return Number(clamped.toFixed(decimals));
}

export function normalizeStopGridConfig(
  raw?: Partial<StopGridBotStrategyConfig> | null
): StopGridBotStrategyConfig {
  const def = DEFAULT_STOP_GRID_BOT_STRATEGY_CONFIG;
  const dirMode =
    raw?.directionMode === 'straddle' ||
    raw?.directionMode === 'buy_only' ||
    raw?.directionMode === 'sell_only'
      ? raw.directionMode
      : def.directionMode;

  const symId =
    typeof raw?.symbolId === 'string' && raw.symbolId.trim()
      ? raw.symbolId.trim()
      : def.symbolId;

  return {
    enabled: Boolean(raw?.enabled ?? def.enabled),
    symbolId: symId,
    directionMode: dirMode,
    lotSize: clampNumber(raw?.lotSize, 0.01, 100, def.lotSize, 2),
    layerCount: clampNumber(raw?.layerCount, 1, 10, def.layerCount, 0),
    startOffsetPips: clampNumber(raw?.startOffsetPips, 1, 500, def.startOffsetPips, 1),
    layerStepPips: clampNumber(raw?.layerStepPips, 1, 200, def.layerStepPips, 1),
    initialSlPips: clampNumber(raw?.initialSlPips, 0, 1000, def.initialSlPips, 1),
    takeProfitPips: clampNumber(raw?.takeProfitPips, 0, 5000, def.takeProfitPips, 1),
    breakevenEnabled: raw?.breakevenEnabled ?? def.breakevenEnabled,
    breakevenTriggerPips: clampNumber(raw?.breakevenTriggerPips, 2, 1000, def.breakevenTriggerPips, 1),
    breakevenLockPips: clampNumber(raw?.breakevenLockPips, 0, 500, def.breakevenLockPips, 1),
    trailingEnabled: raw?.trailingEnabled ?? def.trailingEnabled,
    trailingStartPips: clampNumber(raw?.trailingStartPips, 3, 2000, def.trailingStartPips, 1),
    trailingDistancePips: clampNumber(raw?.trailingDistancePips, 3, 1000, def.trailingDistancePips, 1),
    trailingStepPips: clampNumber(raw?.trailingStepPips, 1, 200, def.trailingStepPips, 1),
    cancelOppositeOnFill: raw?.cancelOppositeOnFill ?? def.cancelOppositeOnFill,
    autoRestartAfterClose: raw?.autoRestartAfterClose ?? def.autoRestartAfterClose,
    cooldownSeconds: clampNumber(raw?.cooldownSeconds, 5, 3600, def.cooldownSeconds, 0),
    newsFilterEnabled: raw?.newsFilterEnabled ?? def.newsFilterEnabled,
    newsImpactScope:
      raw?.newsImpactScope === 'medium_high' || raw?.newsImpactScope === 'high'
        ? raw.newsImpactScope
        : def.newsImpactScope,
    newsBeforeMinutes: clampNumber(raw?.newsBeforeMinutes, 5, 120, def.newsBeforeMinutes, 0),
    newsAfterMinutes: clampNumber(raw?.newsAfterMinutes, 5, 120, def.newsAfterMinutes, 0),
    hmrFilterEnabled: raw?.hmrFilterEnabled ?? def.hmrFilterEnabled,
    hmrGuardMode:
      raw?.hmrGuardMode === 'active_only' || raw?.hmrGuardMode === 'active_and_imminent'
        ? raw.hmrGuardMode
        : def.hmrGuardMode,
    spreadFilterEnabled: raw?.spreadFilterEnabled ?? def.spreadFilterEnabled,
    maxSpreadPips:
      raw?.maxSpreadPips === null || raw?.maxSpreadPips === undefined
        ? null
        : typeof raw.maxSpreadPips === 'number' &&
            Number.isFinite(raw.maxSpreadPips) &&
            raw.maxSpreadPips > 0
          ? clampNumber(raw.maxSpreadPips, 0.1, 500, 10, 1)
          : null,
    sidewaysFilterEnabled: raw?.sidewaysFilterEnabled ?? def.sidewaysFilterEnabled,
    sidewaysSensitivity:
      raw?.sidewaysSensitivity === 'relaxed' ||
      raw?.sidewaysSensitivity === 'strict' ||
      raw?.sidewaysSensitivity === 'balanced'
        ? raw.sidewaysSensitivity
        : def.sidewaysSensitivity,
  };
}

export function buildStopGridGuardRules(
  cfg: StopGridBotStrategyConfig
): AutoSignalBotExecutionRules {
  return {
    lotSize: cfg.lotSize,
    slEnabled: cfg.initialSlPips > 0,
    autoCloseOnSignalEnd: false,
    autoCloseOnOppositeSignal: cfg.cancelOppositeOnFill,
    newsFilterEnabled: cfg.newsFilterEnabled,
    newsImpactScope: cfg.newsImpactScope,
    newsBeforeMinutes: cfg.newsBeforeMinutes,
    newsAfterMinutes: cfg.newsAfterMinutes,
    hmrFilterEnabled: cfg.hmrFilterEnabled,
    hmrGuardMode: cfg.hmrGuardMode,
    spreadFilterEnabled: cfg.spreadFilterEnabled,
    maxSpreadPips: cfg.maxSpreadPips,
    sidewaysFilterEnabled: cfg.sidewaysFilterEnabled,
    sidewaysSensitivity: cfg.sidewaysSensitivity,
  };
}
