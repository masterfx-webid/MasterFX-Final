import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Candle,
  ChartSettings,
  EconomicEvent,
  NewsArticleSummary,
  SmcCalculatedOutput,
  SmcMtfSettings,
  SymbolInfo,
  TradingSessionKey,
} from '../types';
import { PenStroke } from '../components/MasterFxChart';
import { aiChatService } from '../services/aiChatService';
import {
  aiConfigService,
  DEATCODE_DEFAULT_MODEL,
  XEMARUX_DEFAULT_MODEL,
} from '../services/aiConfigService';
import {
  aiAutoMappingService,
  evaluateAutoMappingSessionStatus,
  formatSessionLabel,
  isHighImpactNewsBlockingMapping,
} from '../services/aiAutoMappingService';
import {
  AI_PLAN_STROKE_ID_PREFIX,
  buildAiChartPenStrokes,
  resolveAiCandleThemePalette,
} from '../utils/aiChartDrawingEngine';
import { getCachedCandlesInstant } from '../utils/cache';

export interface AutoMappingLiveContext {
  currentSymbol: SymbolInfo;
  livePrice: number | null;
  dayOpenPrice?: number | null;
  granularity: number;
  candles: Candle[];
  smcData?: SmcCalculatedOutput;
  smcSettings?: SmcMtfSettings;
  chartSettings?: ChartSettings;
  newsHeadlines?: NewsArticleSummary[];
  upcomingEvents?: EconomicEvent[];
  existingPenStrokes: PenStroke[];
  isDarkTheme: boolean;
  isHistoryReady: boolean;
  onApplyAiChartDrawings: (
    symbolId: string,
    strokes: PenStroke[],
    options?: { animate?: boolean; navigateToChart?: boolean }
  ) => void;
  onApplyAllChartDrawings: (
    symbolId: string,
    nextStrokes: PenStroke[],
    options?: { animateIds?: string[]; label?: string; navigateToChart?: boolean }
  ) => void;
}

export function useAutoMappingController(ctx: AutoMappingLiveContext) {
  const ctxRef = useRef<AutoMappingLiveContext>(ctx);
  ctxRef.current = ctx;

  const abortRef = useRef<AbortController | null>(null);
  const runningRef = useRef<boolean>(false);

  const [autoMappingEnabled, setAutoMappingEnabled] = useState<boolean>(
    () => aiAutoMappingService.getConfig().enabled
  );
  const [autoMappingRunning, setAutoMappingRunning] = useState<boolean>(
    () => aiAutoMappingService.getState().isRunning
  );

  useEffect(() => {
    const unsub = aiAutoMappingService.subscribe(() => {
      setAutoMappingEnabled(aiAutoMappingService.getConfig().enabled);
      setAutoMappingRunning(aiAutoMappingService.getState().isRunning);
    });
    return unsub;
  }, []);

  const executeMapping = useCallback(
    async (trigger: 'auto_interval' | 'session_start' | 'manual', triggerSession?: TradingSessionKey) => {
      if (runningRef.current) return;

      const config = aiAutoMappingService.getConfig();
      const live = ctxRef.current;
      const nowSec = Math.floor(Date.now() / 1000);
      const evalStatus = evaluateAutoMappingSessionStatus(config, nowSec);
      const sessionsForLog: TradingSessionKey[] = triggerSession
        ? Array.from(new Set([triggerSession, ...evalStatus.activeSessions]))
        : evalStatus.activeSessions;
      const targetGranularity = config.targetGranularity || live.granularity;

      const aiCfg = aiConfigService.getState();
      const resolvedProvider: 'deatcode' | 'xemarux' =
        config.provider === 'deatcode'
          ? 'deatcode'
          : config.provider === 'xemarux'
            ? 'xemarux'
            : aiCfg.provider === 'xemarux'
              ? 'xemarux'
              : 'deatcode';
      const resolvedModel =
        config.model.trim() ||
        (resolvedProvider === 'deatcode'
          ? aiCfg.deatcodeModel || DEATCODE_DEFAULT_MODEL
          : aiCfg.xemaruxModel || XEMARUX_DEFAULT_MODEL);

      const commandUsed = evalStatus.effectiveCommand;

      // Guard 1: Candles ready
      let targetCandles = live.candles;
      if (targetGranularity !== live.granularity) {
        const cached = getCachedCandlesInstant(live.currentSymbol.id, targetGranularity);
        if (Array.isArray(cached) && cached.length >= 20) {
          targetCandles = cached;
        }
      }

      if (!Array.isArray(targetCandles) || targetCandles.length < 15) {
        if (trigger === 'manual') {
          aiAutoMappingService.recordResult({
            symbolCode: live.currentSymbol.code,
            granularity: targetGranularity,
            sessions: sessionsForLog,
            trigger,
            status: 'skipped',
            provider: resolvedProvider,
            model: resolvedModel,
            drawnCount: 0,
            drawnLabels: [],
            latencyMs: 0,
            commandUsed,
            message: 'Data candle chart live belum siap. Tunggu beberapa detik lalu coba lagi.',
          });
        }
        return;
      }

      const lastCandle = targetCandles[targetCandles.length - 1];
      const livePx =
        typeof live.livePrice === 'number' && Number.isFinite(live.livePrice) && live.livePrice > 0
          ? live.livePrice
          : lastCandle.close;
      const marketSignature = `${live.currentSymbol.id}:${targetGranularity}:${lastCandle.time}:${lastCandle.close}:${lastCandle.high}:${lastCandle.low}:${livePx}`;

      // Guard 2: Auto-only checks (quota, news buffer, market move)
      if (trigger !== 'manual') {
        const runtime = aiAutoMappingService.getState();
        if (config.maxRunsPerDay > 0 && runtime.runsToday >= config.maxRunsPerDay) {
          aiAutoMappingService.recordResult({
            symbolCode: live.currentSymbol.code,
            granularity: targetGranularity,
            sessions: sessionsForLog,
            trigger,
            status: 'skipped',
            provider: resolvedProvider,
            model: resolvedModel,
            drawnCount: 0,
            drawnLabels: [],
            latencyMs: 0,
            commandUsed,
            message: `Batas maksimal ${config.maxRunsPerDay} mapping/hari tercapai.`,
          });
          return;
        }

        if (config.avoidHighImpactNews && config.newsBufferMinutes > 0) {
          const newsCheck = isHighImpactNewsBlockingMapping(
            live.upcomingEvents,
            live.currentSymbol.code,
            config.newsBufferMinutes,
            nowSec
          );
          if (newsCheck.blocked) {
            aiAutoMappingService.recordResult({
              symbolCode: live.currentSymbol.code,
              granularity: targetGranularity,
              sessions: sessionsForLog,
              trigger,
              status: 'skipped',
              provider: resolvedProvider,
              model: resolvedModel,
              drawnCount: 0,
              drawnLabels: [],
              latencyMs: 0,
              commandUsed,
              message: `Dijeda: ${newsCheck.reason}.`,
            });
            return;
          }
        }

        if (config.runOnlyOnActiveCandleMove && !aiAutoMappingService.hasMarketMoved(marketSignature)) {
          aiAutoMappingService.recordResult({
            symbolCode: live.currentSymbol.code,
            granularity: targetGranularity,
            sessions: sessionsForLog,
            trigger,
            status: 'skipped',
            provider: resolvedProvider,
            model: resolvedModel,
            drawnCount: 0,
            drawnLabels: [],
            latencyMs: 0,
            commandUsed,
            message: 'Dilewati: belum ada pergerakan candle baru.',
          });
          return;
        }
      }

      // Guard 3: Verify chosen AI provider is connected
      const isConnected =
        resolvedProvider === 'deatcode' ? aiCfg.deatcodeConnected : aiCfg.xemaruxConnected;
      if (!isConnected) {
        aiAutoMappingService.recordResult({
          symbolCode: live.currentSymbol.code,
          granularity: targetGranularity,
          sessions: sessionsForLog,
          trigger,
          status: 'error',
          provider: resolvedProvider,
          model: resolvedModel,
          drawnCount: 0,
          drawnLabels: [],
          latencyMs: 0,
          commandUsed,
          message: `Provider ${resolvedProvider === 'deatcode' ? 'Deatcode' : 'XemaruX'} belum terhubung. Buka Pengaturan AI.`,
        });
        return;
      }

      const controller = new AbortController();
      abortRef.current = controller;
      runningRef.current = true;
      const startMs = Date.now();
      const sessionText =
        sessionsForLog.length > 0
          ? sessionsForLog.map((s) => formatSessionLabel(s)).join(' + ')
          : 'Manual';

      aiAutoMappingService.setRunning(
        true,
        `Memetakan ${live.currentSymbol.code} (${sessionText}) memakai ${resolvedModel}...`
      );

      try {
        const response = await aiChatService.sendChatMessage(
          commandUsed,
          {
            currentSymbol: live.currentSymbol,
            livePrice: livePx,
            dayOpenPrice: live.dayOpenPrice,
            granularity: targetGranularity,
            candles: targetCandles,
            smcData: live.smcData,
            smcSettings: live.smcSettings,
            chartSettings: live.chartSettings,
            newsHeadlines: live.newsHeadlines,
            upcomingEvents: live.upcomingEvents,
            activeTab: 'chart',
            existingDrawings:
              config.applyMode === 'append'
                ? live.existingPenStrokes
                : live.existingPenStrokes.filter(
                    (s) => !(typeof s.id === 'string' && s.id.startsWith(AI_PLAN_STROKE_ID_PREFIX))
                  ),
          },
          [],
          controller.signal,
          {
            skipCache: true,
            providerOverride: config.provider === 'default' ? undefined : resolvedProvider,
            modelOverride: config.model.trim() || undefined,
            strictMappingMode: config.strictOnlyCommand,
          }
        );

        const latencyMs = Date.now() - startMs;
        const commands = Array.isArray(response.chartDrawings) ? response.chartDrawings : [];
        const candleTheme = resolveAiCandleThemePalette(live.chartSettings, live.isDarkTheme);
        const built = buildAiChartPenStrokes({
          symbolId: live.currentSymbol.id,
          granularity: targetGranularity,
          referencePrice: livePx,
          rawCommands: commands,
          candles: targetCandles,
          isDarkTheme: candleTheme.isDark,
          candleTheme,
          existingStrokes:
            config.applyMode === 'append'
              ? live.existingPenStrokes
              : live.existingPenStrokes.filter(
                  (s) => !(typeof s.id === 'string' && s.id.startsWith(AI_PLAN_STROKE_ID_PREFIX))
                ),
        });

        if (built.strokes.length === 0) {
          aiAutoMappingService.recordResult({
            symbolCode: live.currentSymbol.code,
            granularity: targetGranularity,
            sessions: sessionsForLog,
            trigger,
            status: 'skipped',
            provider: resolvedProvider,
            model: response.model || resolvedModel,
            drawnCount: 0,
            drawnLabels: [],
            latencyMs,
            commandUsed,
            message:
              'AI tidak menemukan zona sesuai perintah saat ini (tidak ada objek digambar).',
            marketSignature,
          });
          return;
        }

        const shouldNavigate = config.autoOpenChartOnRun;
        if (config.applyMode === 'append') {
          const suffix = Date.now().toString(36).slice(-4);
          const uniqueNewStrokes = built.strokes.map((st, idx) => ({
            ...st,
            id: `${st.id}_am_${suffix}_${idx}`,
          }));
          live.onApplyAllChartDrawings(
            live.currentSymbol.id,
            [...live.existingPenStrokes, ...uniqueNewStrokes],
            {
              animateIds: config.animateOnChart ? uniqueNewStrokes.map((s) => s.id) : [],
              label: `Auto-Mapping (${uniqueNewStrokes.length} objek)`,
              navigateToChart: shouldNavigate,
            }
          );
        } else {
          live.onApplyAiChartDrawings(live.currentSymbol.id, built.strokes, {
            animate: config.animateOnChart,
            navigateToChart: shouldNavigate,
          });
        }

        aiAutoMappingService.recordResult({
          symbolCode: live.currentSymbol.code,
          granularity: targetGranularity,
          sessions: sessionsForLog,
          trigger,
          status: 'success',
          provider: resolvedProvider,
          model: response.model || resolvedModel,
          drawnCount: built.strokes.length,
          drawnLabels: built.summaryLabels,
          latencyMs,
          commandUsed,
          message: `Berhasil menggambar ${built.strokes.length} objek di chart (${sessionText}).`,
          marketSignature,
        });
      } catch (err: unknown) {
        const latencyMs = Date.now() - startMs;
        const isAbort =
          controller.signal.aborted ||
          (err instanceof Error && err.name === 'AbortError');
        aiAutoMappingService.recordResult({
          symbolCode: live.currentSymbol.code,
          granularity: targetGranularity,
          sessions: sessionsForLog,
          trigger,
          status: isAbort ? 'skipped' : 'error',
          provider: resolvedProvider,
          model: resolvedModel,
          drawnCount: 0,
          drawnLabels: [],
          latencyMs,
          commandUsed,
          message: isAbort
            ? 'Mapping dibatalkan oleh pengguna.'
            : err instanceof Error && err.message
              ? err.message
              : 'Gagal menjalankan AI Auto-Mapping.',
        });
      } finally {
        runningRef.current = false;
        abortRef.current = null;
      }
    },
    []
  );

  // Background 1s scheduler tick (drives session clock, session-start triggers, and interval triggers)
  useEffect(() => {
    const id = window.setInterval(() => {
      const { enteredSession, intervalDue } = aiAutoMappingService.tickClock(Date.now());
      if (runningRef.current) return;
      if (enteredSession) {
        void executeMapping('session_start', enteredSession);
      } else if (intervalDue) {
        void executeMapping('auto_interval');
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [executeMapping]);

  const runAutoMappingNow = useCallback(() => {
    void executeMapping('manual');
  }, [executeMapping]);

  const cancelAutoMappingRun = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
    }
  }, []);

  return {
    autoMappingEnabled,
    autoMappingRunning,
    runAutoMappingNow,
    cancelAutoMappingRun,
  };
}
