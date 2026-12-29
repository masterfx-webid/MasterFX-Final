import { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';
import {
  AutoSignalIndicatorKey,
  AutoSignalItem,
  AutoSignalZoneSummary,
  Candle,
  ChartSettings,
  DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS,
  DEFAULT_SMC_MTF_SETTINGS,
  SmcBbmaSeriesItem,
  SmcCalculatedOutput,
  SmcMtfSettings,
} from '../types';
import {
  calculateBbmaEngine,
  findFirstCandleIndexAtOrAfter,
} from '../services/smcMtfEngine';
import { computeMovingAverageValues } from '../services/movingAverageEngine';
import { snapFillRect, snapHairlineWidth, snapStrokeCoord, snapTextCoord } from './canvasResolution';
import { renderSmcOverlay, resolveChartThemePalette } from './smcCanvasRenderer';
import {
  ChartLabelRegistry,
  attachLabelRegistry,
  detachLabelRegistry,
  drawStackedFillText,
  getActiveLabelRegistry,
} from './chartLabelCollision';

function formatLevelPrice(price: number, decimals: number): string {
  const safeDec = Math.max(0, Math.min(8, decimals));
  return Number(price).toFixed(safeDec);
}

function formatSignalTfForSmcRenderer(tfSec: number): string {
  if (tfSec < 60) return `${tfSec}s`;
  if (tfSec < 3600) return `m${Math.round(tfSec / 60)}`;
  if (tfSec < 86400) return `h${Math.round(tfSec / 3600)}`;
  if (tfSec < 604800) return `d${Math.round(tfSec / 86400)}`;
  return `w${Math.round(tfSec / 604800)}`;
}

function formatTfBadgeUpper(tfSec: number): string {
  if (!Number.isFinite(tfSec) || tfSec <= 0) return '';
  if (tfSec < 60) return `${Math.round(tfSec)}S`;
  if (tfSec < 3600) return `M${Math.round(tfSec / 60)}`;
  if (tfSec < 86400) return `H${Math.round(tfSec / 3600)}`;
  if (tfSec < 604800) return `D${Math.round(tfSec / 86400)}`;
  return `W${Math.round(tfSec / 604800)}`;
}

function resampleCandlesToTf(
  candles: Candle[],
  targetTfSec: number
): { resampled: Candle[]; bucketIndexByCandle: number[] } {
  const safeTf = Math.max(1, Math.floor(targetTfSec));
  const resampled: Candle[] = [];
  const bucketIndexByCandle: number[] = new Array(candles.length);
  let lastBucketTime = -Infinity;

  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const bucketTime = Math.floor(c.time / safeTf) * safeTf;
    if (resampled.length === 0 || bucketTime !== lastBucketTime) {
      lastBucketTime = bucketTime;
      resampled.push({
        time: bucketTime,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
        volume: typeof c.volume === 'number' && Number.isFinite(c.volume) ? c.volume : 0,
      });
    } else {
      const cur = resampled[resampled.length - 1];
      if (c.high > cur.high) cur.high = c.high;
      if (c.low < cur.low) cur.low = c.low;
      cur.close = c.close;
      if (typeof c.volume === 'number' && Number.isFinite(c.volume)) {
        cur.volume = (cur.volume || 0) + c.volume;
      }
    }
    bucketIndexByCandle[i] = resampled.length - 1;
  }

  return { resampled, bucketIndexByCandle };
}

function getTimeCoordinateSafe(
  chart: IChartApi,
  candles: Candle[],
  targetTime: number,
  granularity: number
): number | null {
  if (!candles || candles.length === 0) return null;

  const timeScale = chart.timeScale();
  const gran = Math.max(1, granularity);
  const firstTime = candles[0].time;
  const lastIdx = candles.length - 1;
  const lastTime = candles[lastIdx].time;

  if (targetTime > lastTime) {
    const stepsAfter = (targetTime - lastTime) / gran;
    const futureLog = timeScale.logicalToCoordinate((lastIdx + stepsAfter) as any);
    if (typeof futureLog === 'number' && Number.isFinite(futureLog)) {
      return futureLog;
    }
    const lastCoord = timeScale.timeToCoordinate(lastTime as UTCTimestamp);
    const prevCoord =
      lastIdx >= 1 ? timeScale.timeToCoordinate(candles[lastIdx - 1].time as UTCTimestamp) : null;
    if (typeof lastCoord === 'number' && typeof prevCoord === 'number' && lastCoord > prevCoord) {
      return lastCoord + stepsAfter * (lastCoord - prevCoord);
    }
    return typeof lastCoord === 'number' && Number.isFinite(lastCoord) ? lastCoord : null;
  }

  if (targetTime < firstTime) {
    const stepsBefore = (firstTime - targetTime) / gran;
    const pastLog = timeScale.logicalToCoordinate((-stepsBefore) as any);
    if (typeof pastLog === 'number' && Number.isFinite(pastLog)) {
      return pastLog;
    }
    const firstCoord = timeScale.timeToCoordinate(firstTime as UTCTimestamp);
    const nextCoord =
      candles.length >= 2 ? timeScale.timeToCoordinate(candles[1].time as UTCTimestamp) : null;
    if (typeof firstCoord === 'number' && typeof nextCoord === 'number' && nextCoord > firstCoord) {
      return firstCoord - stepsBefore * (nextCoord - firstCoord);
    }
    return typeof firstCoord === 'number' && Number.isFinite(firstCoord) ? firstCoord : null;
  }

  const idxAfter = findFirstCandleIndexAtOrAfter(candles, targetTime);
  let idx = idxAfter;
  if (idx >= candles.length) {
    idx = lastIdx;
  } else if (idx > 0 && candles[idx].time !== targetTime) {
    const prevDiff = Math.abs(targetTime - candles[idx - 1].time);
    const nextDiff = Math.abs(candles[idx].time - targetTime);
    if (prevDiff <= nextDiff) {
      idx = idx - 1;
    }
  }

  const exactCoord = timeScale.timeToCoordinate(candles[idx].time as UTCTimestamp);
  if (typeof exactCoord === 'number' && Number.isFinite(exactCoord)) {
    return exactCoord;
  }

  const logCoord = timeScale.logicalToCoordinate(idx as any);
  return typeof logCoord === 'number' && Number.isFinite(logCoord) ? logCoord : null;
}


function renderTouchedIndicatorZonesViaExistingRenderer(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  chart: IChartApi,
  series: ISeriesApi<any>,
  candles: Candle[],
  signal: AutoSignalItem,
  granularity: number,
  isDarkTheme: boolean,
  dpr: number,
  rightMargin: number,
  options?: {
    chartSmcSettings?: SmcMtfSettings;
    chartSmcData?: SmcCalculatedOutput | null;
    chartIndicatorsVisible?: boolean;
    chartSettings?: ChartSettings;
  }
): void {
  if (!candles || candles.length === 0) return;

  const isBuy = signal.side === 'BUY';
  const fallbackTime = signal.zoneTouchTime || signal.confirmCandleTime;
  const fallbackTfStr = formatSignalTfForSmcRenderer(signal.timeframeSec);
  const zonesToDraw: AutoSignalZoneSummary[] =
    Array.isArray(signal.zonesUsed) && signal.zonesUsed.length > 0
      ? signal.zonesUsed.filter(
          (z) =>
            z &&
            Number.isFinite(z.top) &&
            Number.isFinite(z.bottom) &&
            z.top > 0 &&
            z.bottom > 0
        )
      : Number.isFinite(signal.zoneTop) &&
          Number.isFinite(signal.zoneBottom) &&
          signal.zoneTop > 0 &&
          signal.zoneBottom > 0
        ? [
            {
              indicator: (signal.primaryIndicator || 'bbma') as AutoSignalIndicatorKey,
              label: '',
              top: signal.zoneTop,
              bottom: signal.zoneBottom,
              formedAtSec: fallbackTime,
            },
          ]
        : [];

  // Always include a BBMA zone entry when the focused robot signal strategy is BBMA
  if (signal.primaryIndicator === 'bbma' && !zonesToDraw.some((z) => z.indicator === 'bbma')) {
    zonesToDraw.push({
      indicator: 'bbma',
      label: 'BBMA',
      timeframeStr: fallbackTfStr,
      top: Number.isFinite(signal.entryPrice) && signal.entryPrice > 0 ? signal.entryPrice : candles[candles.length - 1].close,
      bottom: Number.isFinite(signal.entryPrice) && signal.entryPrice > 0 ? signal.entryPrice : candles[candles.length - 1].close,
      formedAtSec: fallbackTime,
    });
  }

  if (zonesToDraw.length === 0) return;

  const chartSmc = options?.chartSmcSettings;
  const chartData = options?.chartSmcData;
  const chartVisible = Boolean(options?.chartIndicatorsVisible && chartSmc?.enabled && chartData);
  const hiddenChartSet = new Set(chartSmc?.hiddenLayerIds || []);

  const bbmaSignals: SmcBbmaSeriesItem[] = [];
  const seenBbmaTfs = new Set<string>();

  for (let i = 0; i < zonesToDraw.length; i++) {
    const z = zonesToDraw[i];
    const zoneTfStr = z.timeframeStr || fallbackTfStr;

    if (z.indicator === 'bbma') {
      const hasMatchingTfBbma = Boolean(
        chartData?.bbmaSignals?.some(
          (b) =>
            b &&
            typeof b.timeframeStr === 'string' &&
            b.timeframeStr.toLowerCase() === zoneTfStr.toLowerCase()
        )
      );
      const bbmaAlreadyDrawnOnChart =
        chartVisible &&
        chartSmc?.showBbma &&
        (chartSmc.bbmaTF1Enabled !== false || chartSmc.bbmaTF2Enabled !== false) &&
        !hiddenChartSet.has('bbma') &&
        hasMatchingTfBbma;
      if (bbmaAlreadyDrawnOnChart) continue;
      if (seenBbmaTfs.has(zoneTfStr)) continue;
      seenBbmaTfs.add(zoneTfStr);

      const sigBbmaCfg =
        signal.configSnapshot?.indicatorConfig?.bbma ??
        DEFAULT_AUTO_SIGNAL_INDICATOR_SETTINGS.bbma;
      const bbmaCfg: SmcMtfSettings = {
        ...DEFAULT_SMC_MTF_SETTINGS,
        enabled: true,
        showBbma: true,
        bbmaTimeframes: [zoneTfStr],
        bbmaTF1Enabled: true,
        bbmaTF1: zoneTfStr,
        bbmaTF2Enabled: false,
        bbmaBbPeriod: sigBbmaCfg.bbmaBbPeriod,
        bbmaBbDeviation: sigBbmaCfg.bbmaBbDeviation,
        bbmaMaFastPeriod: sigBbmaCfg.bbmaMaFastPeriod,
        bbmaMaSlowPeriod: sigBbmaCfg.bbmaMaSlowPeriod,
        bbmaEmaTrendPeriod: sigBbmaCfg.bbmaEmaTrendPeriod,
        bbmaShowBands: true,
        bbmaShowBbFill: true,
        bbmaShowMaHigh: true,
        bbmaShowMaLow: true,
        bbmaShowEma50: true,
        bbmaShowSignals: true,
        bbmaShowExtreme: sigBbmaCfg.bbmaShowExtreme,
        bbmaShowMhv: sigBbmaCfg.bbmaShowMhv,
        bbmaShowCsak: sigBbmaCfg.bbmaShowCsak,
        bbmaShowMomentum: sigBbmaCfg.bbmaShowMomentum,
        bbmaShowReentry: sigBbmaCfg.bbmaShowReentry,
        bbmaZeroLossOnly: sigBbmaCfg.bbmaZeroLossOnly,
        bbmaShowDashboard: false,
      };
      const bbmaSeriesList = calculateBbmaEngine(
        candles,
        granularity > 0 ? granularity : signal.timeframeSec,
        bbmaCfg
      );
      for (const b of bbmaSeriesList) {
        bbmaSignals.push(b);
      }
    }
  }

  if (bbmaSignals.length === 0) {
    return;
  }

  const baseStyle = chartSmc ?? DEFAULT_SMC_MTF_SETTINGS;
  const isolatedSettings: SmcMtfSettings = {
    ...baseStyle,
    enabled: true,
    hiddenLayerIds: [],
    showOBs: false,
    showBBs: false,
    showLiquidity: false,
    show_fvg: false,
    show_fvg2: false,
    showTrendlines: false,
    showFibInput: false,
    showFib2Input: false,
    showSessions: false,
    showKramat: false,
    kramatTF1Enabled: false,
    kramatTF2Enabled: false,
    showSR: false,
    srTF1Enabled: false,
    srTF2Enabled: false,
    srUseAlphaDecay: false,
    showVolumeProfile: false,
    showObOs: false,
    showButterfly: false,
    showCandlePatterns: false,
    candlePatternTF1Enabled: false,
    candlePatternTF2Enabled: false,
    candlePatternShowBoxes: false,
    showOcl: false,
    oclTF1Enabled: false,
    oclTF2Enabled: false,
    showDailyBias: false,
    dailyBiasTF1Enabled: false,
    dailyBiasTF2Enabled: false,
    dailyBiasShowAmdBoxes: false,
    dailyBiasShowAmdLabels: false,
    dailyBiasShowPdhl: false,
    dailyBiasShowMid: false,
    dailyBiasShowDashboard: false,
    showBbma: bbmaSignals.length > 0,
    bbmaTimeframes: Array.from(seenBbmaTfs),
    bbmaTF1: Array.from(seenBbmaTfs)[0] || fallbackTfStr,
    bbmaTF1Enabled: bbmaSignals.length > 0,
    bbmaTF2Enabled: false,
    bbmaTF3Enabled: false,
    bbmaShowBands: bbmaSignals.length > 0,
    bbmaShowBbFill: bbmaSignals.length > 0,
    bbmaShowMaHigh: bbmaSignals.length > 0,
    bbmaShowMaLow: bbmaSignals.length > 0,
    bbmaShowEma50: bbmaSignals.length > 0,
    bbmaShowSignals: bbmaSignals.length > 0,
    bbmaShowTpWajib: bbmaSignals.length > 0,
    bbmaShowDashboard: false,
  };

  const isolatedData: SmcCalculatedOutput = {
    orderBlocks: [],
    liquidityLevels: [],
    fvgGaps: [],
    trendlines: [],
    fibonacci: null,
    fibonacci2: null,
    supportResistanceZones: [],
    oclLevels: [],
    kramatSignals: [],
    dailyBiases: [],
    candlePatterns: [],
    bbmaSignals,
  };

  renderSmcOverlay(
    ctx,
    width,
    height,
    chart,
    series,
    candles,
    granularity,
    isolatedSettings,
    isolatedData,
    isDarkTheme,
    dpr,
    {
      skipClear: true,
      chartSettings: options?.chartSettings,
      labelRegistry: getActiveLabelRegistry(ctx),
    }
  );
}

export function renderFocusedAutoSignalOverlay(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  chart: IChartApi,
  series: ISeriesApi<any>,
  candles: Candle[],
  signal: AutoSignalItem,
  granularity: number,
  isDarkTheme: boolean,
  dpr: number,
  rightMargin: number,
  options?: {
    chartSmcSettings?: SmcMtfSettings;
    chartSmcData?: SmcCalculatedOutput | null;
    chartIndicatorsVisible?: boolean;
    chartSettings?: ChartSettings;
    labelRegistry?: ChartLabelRegistry;
  }
): void {
  if (!candles || candles.length === 0) return;
  const drawW = Math.max(0, width - rightMargin);
  if (drawW <= 20 || height <= 20) return;

  const autoSigPalette = resolveChartThemePalette(options?.chartSettings, isDarkTheme);
  const labelRegistry =
    options?.labelRegistry ??
    getActiveLabelRegistry(ctx) ??
    new ChartLabelRegistry(drawW, height, autoSigPalette.effectiveDark, autoSigPalette.canvasBg);
  labelRegistry.drawWidth = drawW;
  labelRegistry.height = height;
  labelRegistry.isDarkTheme = autoSigPalette.effectiveDark;
  const prevLabelRegistry = attachLabelRegistry(ctx, labelRegistry);
  try {

  // Render touched indicator zone(s) using the exact existing chart indicator renderer
  renderTouchedIndicatorZonesViaExistingRenderer(
    ctx,
    width,
    height,
    chart,
    series,
    candles,
    signal,
    granularity,
    isDarkTheme,
    dpr,
    rightMargin,
    options
  );

  // Render Grid Trading Bot dashed Buy/Sell order ladder lines (always visible when focused on a GRID robot signal)
  const gridSnap = signal.gridSnapshot;
  const gridLevelsToDraw =
    gridSnap && Array.isArray(gridSnap.levels) && gridSnap.levels.length >= 2
      ? gridSnap.levels
      : gridSnap &&
          Number.isFinite(gridSnap.lower) &&
          Number.isFinite(gridSnap.upper) &&
          gridSnap.lower > 0 &&
          gridSnap.upper > gridSnap.lower
        ? [
            { index: 0, price: gridSnap.lower, side: 'BUY' as const, isFilled: false },
            { index: 1, price: gridSnap.upper, side: 'SELL' as const, isFilled: false },
          ]
        : [];
  const showGridLines = signal.primaryIndicator === 'grid' && gridLevelsToDraw.length >= 2;
  if (showGridLines) {
    const lineSnap = snapHairlineWidth(0.9, dpr);
    const leftEdge = 0;
    const rightEdge = drawW;
    const dec = signal.decimals;
    const lotVal = signal.configSnapshot?.indicatorConfig?.grid?.botRules?.lotSize;
    const lotTag =
      typeof lotVal === 'number' && Number.isFinite(lotVal) && lotVal > 0
        ? ` ${lotVal.toFixed(2)}`
        : '';

    ctx.save();
    try {
      ctx.beginPath();
      ctx.rect(0, 0, drawW, height);
      ctx.clip();

      const placedLabelYs: number[] = [];
      for (let i = 0; i < gridLevelsToDraw.length; i++) {
        const lvl = gridLevelsToDraw[i];
        const yRaw = series.priceToCoordinate(lvl.price);
        if (yRaw === null || !Number.isFinite(yRaw) || yRaw < 6 || yRaw > height - 6) continue;

        const isSellLvl = lvl.side === 'SELL';
        const isBuyLvl = lvl.side === 'BUY';
        const isFilled = Boolean(lvl.isFilled);
        const strokeColor = isFilled
          ? (signal.side === 'BUY'
              ? isDarkTheme ? '#34d399' : '#059669'
              : isDarkTheme ? '#fb7185' : '#dc2626')
          : isSellLvl
            ? (isDarkTheme ? 'rgba(251, 113, 133, 0.72)' : 'rgba(220, 38, 38, 0.65)')
            : isBuyLvl
              ? (isDarkTheme ? 'rgba(52, 211, 153, 0.72)' : 'rgba(5, 150, 105, 0.65)')
              : (isDarkTheme ? 'rgba(148, 163, 184, 0.35)' : 'rgba(100, 116, 139, 0.32)');

        const sy = snapStrokeCoord(yRaw, dpr, lineSnap.physicalPx);
        ctx.beginPath();
        ctx.strokeStyle = strokeColor;
        ctx.lineWidth = isFilled ? Math.max(1.2, lineSnap.width * 1.3) : lineSnap.width;
        ctx.setLineDash(isFilled ? [] : [4, 3]);
        ctx.moveTo(leftEdge, sy);
        ctx.lineTo(rightEdge, sy);
        ctx.stroke();

        // Compact right-edge pill tag (Buy Order / Sell Order) stacked vertically without overlap
        if ((isBuyLvl || isSellLvl || isFilled) && rightEdge >= 160) {
          const tagSide = isFilled ? (signal.side === 'BUY' ? 'BUY FILLED' : 'SELL FILLED') : isSellLvl ? 'Sell Order' : 'Buy Order';
          const tagText = `${tagSide} ${lvl.price.toFixed(dec)}${lotTag ? ` ·${lotTag}` : ''}`;
          ctx.save();
          ctx.setLineDash([]);
          ctx.font = '700 9px "JetBrains Mono", monospace';
          const tw = ctx.measureText(tagText).width;
          const padX = 5;
          const pillH = 14;
          const pillW = tw + padX * 2;
          const pillX = rightEdge - pillW - 4;
          const stackedPill = labelRegistry.resolveBoxStack({
            left: pillX,
            top: yRaw - pillH / 2,
            width: pillW,
            height: pillH,
            prefer: isSellLvl ? 'above' : 'below',
            minY: 6,
            maxY: height - 6,
            gap: 2.5,
          });
          const pillY = stackedPill.top;
          placedLabelYs.push(pillY + pillH / 2);
          ctx.fillStyle = isDarkTheme ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)';
          ctx.fillRect(pillX, pillY, pillW, pillH);
          ctx.fillStyle = strokeColor;
          ctx.fillRect(pillX, pillY, 2.5, pillH);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(tagText, snapTextCoord(pillX + padX, dpr), snapTextCoord(pillY + pillH / 2, dpr));
          ctx.restore();
        }
      }
    } finally {
      ctx.restore();
    }
  }

  // Render Moving Average lines strictly from the signal's recorded snapshot/config (never inject default EMA 8/21/125 M15)
  const rawMaLinesCfg = signal.configSnapshot?.indicatorConfig?.ma?.maLines;
  const maSnapshotLineById = new Map(
    (Array.isArray(signal.maSnapshot?.lines) ? signal.maSnapshot!.lines : []).map((l) => [l.id, l])
  );
  const maLinesCfg =
    Array.isArray(rawMaLinesCfg) && rawMaLinesCfg.length > 0
      ? rawMaLinesCfg
      : Array.isArray(signal.maSnapshot?.lines) && signal.maSnapshot.lines.length > 0
        ? signal.maSnapshot.lines.map((l) => ({
            id: l.id,
            type: l.type,
            period: l.period,
            source: 'close' as const,
            timeframes: l.timeframeSec > 0 ? [l.timeframeSec] : [],
            timeframeSec: l.timeframeSec,
          }))
        : [];
  const showMaLines =
    signal.primaryIndicator === 'ma' &&
    maLinesCfg.length > 0 &&
    candles.length >= 2;
  if (showMaLines) {
    const maPalette = isDarkTheme
      ? ['#fb923c', '#38bdf8', '#a78bfa', '#34d399', '#facc15', '#fb7185']
      : ['#ea580c', '#0284c7', '#7c3aed', '#059669', '#d97706', '#e11d48'];
    const timeScale = chart.timeScale();
    const visibleRange = timeScale.getVisibleLogicalRange();
    const startIdx = visibleRange
      ? Math.max(0, Math.floor(visibleRange.from) - 2)
      : Math.max(0, candles.length - 250);
    const endIdx = visibleRange
      ? Math.min(candles.length - 1, Math.ceil(visibleRange.to) + 2)
      : candles.length - 1;
    const triggerLineId =
      signal.maSnapshot?.triggerLineId ||
      signal.configSnapshot?.indicatorConfig?.ma?.maTriggerLineId ||
      maLinesCfg[0]?.id;
    const resampledCache = new Map<number, { resampled: Candle[]; bucketIndexByCandle: number[] }>();

    ctx.save();
    try {
      ctx.beginPath();
      ctx.rect(0, 0, drawW, height);
      ctx.clip();

      const placedMaLabelYs: number[] = [];
      for (let m = 0; m < maLinesCfg.length; m++) {
        const line = maLinesCfg[m];
        if (!line) continue;
        const safePeriod = Math.max(1, Math.floor(Number(line.period) || 1));
        if (candles.length < Math.max(2, safePeriod)) continue;
        const snapLine = maSnapshotLineById.get(line.id);
        const lineTfs =
          Array.isArray(line.timeframes) && line.timeframes.length > 0
            ? line.timeframes
            : typeof line.timeframeSec === 'number' && line.timeframeSec > 0
              ? [line.timeframeSec]
              : [];
        const recordedTfSec =
          snapLine && typeof snapLine.timeframeSec === 'number' && snapLine.timeframeSec > 0
            ? snapLine.timeframeSec
            : 0;
        const targetTfSec =
          recordedTfSec > 0
            ? recordedTfSec
            : lineTfs.length === 0 || (granularity > 0 && lineTfs.includes(granularity))
              ? granularity
              : (() => {
                  const higherTfs = lineTfs.filter((tf) => tf > granularity).sort((a, b) => a - b);
                  return higherTfs.length > 0 ? higherTfs[0] : lineTfs[0];
                })();
        const matchesCurrentTf =
          targetTfSec <= 0 || granularity <= 0 || targetTfSec === granularity;
        let vals: Float64Array;
        let badgeTfLabel = '';

        if (matchesCurrentTf) {
          vals = computeMovingAverageValues(candles, line.type, safePeriod, line.source || 'close');
        } else {
          let didResample = false;
          if (targetTfSec > granularity) {
            let cached = resampledCache.get(targetTfSec);
            if (!cached) {
              cached = resampleCandlesToTf(candles, targetTfSec);
              resampledCache.set(targetTfSec, cached);
            }
            if (cached.resampled.length >= Math.max(2, safePeriod)) {
              const resampledVals = computeMovingAverageValues(
                cached.resampled,
                line.type,
                safePeriod,
                line.source || 'close'
              );
              vals = new Float64Array(candles.length);
              for (let i = 0; i < candles.length; i++) {
                vals[i] = resampledVals[cached.bucketIndexByCandle[i]];
              }
              badgeTfLabel = formatTfBadgeUpper(targetTfSec);
              didResample = true;
            } else {
              vals = computeMovingAverageValues(candles, line.type, safePeriod, line.source || 'close');
            }
          } else {
            vals = computeMovingAverageValues(candles, line.type, safePeriod, line.source || 'close');
          }
          if (!didResample && targetTfSec > 0 && targetTfSec !== granularity) {
            badgeTfLabel = '';
          }
        }

        const color = maPalette[m % maPalette.length];
        const isTrigger = line.id === triggerLineId;

        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = isTrigger ? 1.8 : 1.25;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.setLineDash([]);

        let started = false;
        let lastDrawnX = -1;
        let lastDrawnY = -1;
        for (let i = startIdx; i <= endIdx; i++) {
          const val = vals[i];
          if (!Number.isFinite(val)) {
            started = false;
            continue;
          }
          const xRaw = timeScale.logicalToCoordinate(i as any);
          const yRaw = series.priceToCoordinate(val);
          if (
            xRaw === null ||
            yRaw === null ||
            !Number.isFinite(xRaw) ||
            !Number.isFinite(yRaw)
          ) {
            started = false;
            continue;
          }
          if (!started) {
            ctx.moveTo(xRaw, yRaw);
            started = true;
          } else {
            ctx.lineTo(xRaw, yRaw);
          }
          lastDrawnX = xRaw;
          lastDrawnY = yRaw;
        }
        ctx.stroke();

        if (
          lastDrawnX > 20 &&
          lastDrawnY >= 10 &&
          lastDrawnY <= height - 10 &&
          drawW >= 160
        ) {
          const tagText = `${line.type} ${safePeriod}${badgeTfLabel ? ` ${badgeTfLabel}` : ''}${isTrigger ? ' ★' : ''}`;
          ctx.save();
          ctx.font = '700 9px "JetBrains Mono", monospace';
          const tw = ctx.measureText(tagText).width;
          const padX = 5;
          const pillH = 14;
          const pillW = tw + padX * 2;
          const pillX = Math.min(Math.max(4, drawW - pillW - 4), Math.max(4, lastDrawnX + 6));
          const stackedMa = labelRegistry.resolveBoxStack({
            left: pillX,
            top: lastDrawnY - pillH / 2,
            width: pillW,
            height: pillH,
            prefer: 'auto',
            minY: 6,
            maxY: height - 6,
            gap: 2.5,
          });
          const pillY = stackedMa.top;
          placedMaLabelYs.push(pillY + pillH / 2);
          ctx.fillStyle = isDarkTheme ? 'rgba(15, 23, 42, 0.88)' : 'rgba(255, 255, 255, 0.92)';
          ctx.fillRect(pillX, pillY, pillW, pillH);
          ctx.fillStyle = color;
          ctx.fillRect(pillX, pillY, 2.5, pillH);
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(tagText, snapTextCoord(pillX + padX, dpr), snapTextCoord(pillY + pillH / 2, dpr));
          ctx.restore();
        }
      }
    } finally {
      ctx.restore();
    }
  }

  const startXRaw = getTimeCoordinateSafe(chart, candles, signal.confirmCandleTime, granularity);
  if (startXRaw === null || !Number.isFinite(startXRaw)) return;

  const endTargetTime = signal.closedAtSec
    ? Math.max(signal.confirmCandleTime + granularity * 2, signal.closedAtSec)
    : candles[candles.length - 1].time + granularity * 10;

  let endXRaw = getTimeCoordinateSafe(chart, candles, endTargetTime, granularity);
  if (endXRaw === null || !Number.isFinite(endXRaw)) {
    endXRaw = startXRaw + 160;
  }
  if (endXRaw < startXRaw + 96) {
    endXRaw = startXRaw + 96;
  }

  // If completely offscreen horizontally, skip SL/TP setup box
  if (endXRaw < -40 || startXRaw > drawW + 40) return;

  const slEnabled = signal.slEnabled !== false;
  const tp1Enabled = signal.tp1Enabled !== false;
  const tp2Enabled = signal.tp2Enabled !== false;
  const tp3Enabled = signal.tp3Enabled !== false;
  const beEnabled =
    signal.beEnabled === true &&
    typeof signal.beTriggerPrice === 'number' &&
    Number.isFinite(signal.beTriggerPrice) &&
    signal.beTriggerPrice > 0;
  const beTriggered =
    signal.beTriggered === true &&
    typeof signal.beLockPrice === 'number' &&
    Number.isFinite(signal.beLockPrice) &&
    signal.beLockPrice > 0;

  const yEntry = series.priceToCoordinate(signal.entryPrice);
  const ySl = slEnabled ? series.priceToCoordinate(signal.slPrice) : null;
  const yTp1 = tp1Enabled ? series.priceToCoordinate(signal.tp1Price) : null;
  const yTp2 = tp2Enabled ? series.priceToCoordinate(signal.tp2Price) : null;
  const yTp3 = tp3Enabled ? series.priceToCoordinate(signal.tp3Price) : null;
  const yBeLock = beTriggered && signal.beLockPrice ? series.priceToCoordinate(signal.beLockPrice) : null;
  const yBeTrigger =
    beEnabled && !beTriggered && !signal.isClosed && signal.beTriggerPrice
      ? series.priceToCoordinate(signal.beTriggerPrice)
      : null;

  if (yEntry === null || !Number.isFinite(yEntry)) {
    return;
  }

  const outermostTpY =
    tp3Enabled && yTp3 !== null && Number.isFinite(yTp3)
      ? yTp3
      : tp2Enabled && yTp2 !== null && Number.isFinite(yTp2)
      ? yTp2
      : tp1Enabled && yTp1 !== null && Number.isFinite(yTp1)
      ? yTp1
      : null;

  const boxLeft = startXRaw;
  const boxRight = Math.max(boxLeft + 4, endXRaw);
  const boxW = boxRight - boxLeft;
  if (boxW <= 2 || boxRight < -20 || boxLeft > drawW + 20) return;

  const isBuy = signal.side === 'BUY';
  const themePalette = resolveChartThemePalette(options?.chartSettings, isDarkTheme);
  const tpFill = themePalette.tpFill;
  const tpStroke = themePalette.tpStroke;
  const subTpStroke = themePalette.subTpStroke;
  const slFill = themePalette.slFill;
  const slStroke = themePalette.slStroke;
  const entryStroke = themePalette.entryStroke;
  const beTriggerStroke = isDarkTheme ? 'rgba(251, 146, 60, 0.78)' : 'rgba(217, 119, 6, 0.84)';
  const beLockStroke = isDarkTheme ? '#34d399' : '#059669';

  ctx.save();
  try {
    ctx.beginPath();
    ctx.rect(0, 0, drawW, height);
    ctx.clip();

    const strokeSnap = snapHairlineWidth(0.8, dpr);
    const hairline = strokeSnap.width;

    // 1. TP Zone Fill (no outer border — horizontal TP/Entry lines define boundaries)
    if (outermostTpY !== null) {
      const tpTop = Math.min(yEntry, outermostTpY);
      const tpH = Math.abs(outermostTpY - yEntry);
      if (tpH >= 1) {
        const rect = snapFillRect(boxLeft, tpTop, boxW, tpH, dpr);
        ctx.fillStyle = tpFill;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      }
    }

    // 2. SL Zone Fill (when BE has moved SL to entry or profit, show locked profit band instead of old full risk box)
    if (beTriggered && yBeLock !== null && Number.isFinite(yBeLock)) {
      const beInProfitOrEntry = isBuy
        ? (signal.beLockPrice ?? signal.entryPrice) >= signal.entryPrice
        : (signal.beLockPrice ?? signal.entryPrice) <= signal.entryPrice;
      const lockTop = Math.min(yEntry, yBeLock);
      const lockH = Math.abs(yBeLock - yEntry);
      if (lockH >= 1) {
        const rect = snapFillRect(boxLeft, lockTop, boxW, lockH, dpr);
        ctx.fillStyle = beInProfitOrEntry
          ? (isDarkTheme ? 'rgba(16, 185, 129, 0.14)' : 'rgba(5, 150, 105, 0.11)')
          : slFill;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      }
    } else if (slEnabled && ySl !== null && Number.isFinite(ySl)) {
      const slTop = Math.min(yEntry, ySl);
      const slH = Math.abs(ySl - yEntry);
      if (slH >= 1) {
        const rect = snapFillRect(boxLeft, slTop, boxW, slH, dpr);
        ctx.fillStyle = slFill;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
      }
    }

    // 3. Draw horizontal SL / ENTRY / TP1-3 / BE lines symmetrically across [boxLeft, boxRight]
    const drawHorizontalLine = (
      yCoord: number | null,
      color: string,
      dashed: boolean
    ) => {
      if (yCoord === null || !Number.isFinite(yCoord)) return;
      if (yCoord < -20 || yCoord > height + 20) return;

      const sy = snapStrokeCoord(yCoord, dpr, strokeSnap.physicalPx);
      ctx.save();
      ctx.beginPath();
      ctx.strokeStyle = color;
      ctx.lineWidth = hairline;
      if (dashed) ctx.setLineDash([4, 3]);
      ctx.moveTo(boxLeft, sy);
      ctx.lineTo(boxRight, sy);
      ctx.stroke();
      ctx.restore();
    };

    const tp1IsOuter = tp1Enabled && !tp2Enabled && !tp3Enabled;
    const tp2IsOuter = tp2Enabled && !tp3Enabled;

    drawHorizontalLine(yEntry, entryStroke, false);
    if (slEnabled) {
      drawHorizontalLine(ySl, beTriggered ? (isDarkTheme ? 'rgba(251, 113, 133, 0.38)' : 'rgba(225, 29, 72, 0.35)') : slStroke, beTriggered);
    }
    if (beTriggered && yBeLock !== null) {
      drawHorizontalLine(yBeLock, beLockStroke, true);
    } else if (yBeTrigger !== null) {
      drawHorizontalLine(yBeTrigger, beTriggerStroke, true);
    }
    if (tp1Enabled) {
      drawHorizontalLine(yTp1, tp1IsOuter ? tpStroke : subTpStroke, !tp1IsOuter);
    }
    if (tp2Enabled) {
      drawHorizontalLine(yTp2, tp2IsOuter ? tpStroke : subTpStroke, !tp2IsOuter);
    }
    if (tp3Enabled) {
      drawHorizontalLine(yTp3, tpStroke, false);
    }

    // 4. Vertically stacked price labels directly on chart without overlap or drops
    const tryDrawLevelLabel = (
      yCoord: number | null,
      color: string,
      labelText: string,
      placeBelow: boolean
    ) => {
      if (boxW < 64) return;
      if (yCoord === null || !Number.isFinite(yCoord)) return;
      if (yCoord < 12 || yCoord > height - 12) return;

      const labelCenterY = placeBelow ? yCoord + 9 : yCoord - 9;
      if (labelCenterY < 8 || labelCenterY > height - 8) return;

      ctx.save();
      ctx.font = '700 9.5px "JetBrains Mono", monospace';
      ctx.fillStyle = color;
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      drawStackedFillText(ctx, labelText, boxRight - 4, labelCenterY, {
        dpr,
        prefer: placeBelow ? 'below' : 'above',
        minY: 8,
        maxY: height - 8,
        halo: 'auto',
        fontSize: 9.5,
        gap: 2.5,
        maxSteps: 14,
      });
      ctx.restore();
    };

    const dec = signal.decimals;
    const lockMatchesEntry =
      beTriggered && yBeLock !== null && Number.isFinite(yBeLock) && Math.abs(yBeLock - yEntry) < 6;

    // Prioritize active stop boundary (SL (BE) if armed, otherwise SL), outermost TP, then ENTRY
    if (beTriggered && signal.beLockPrice && !lockMatchesEntry) {
      tryDrawLevelLabel(
        yBeLock,
        beLockStroke,
        `SL (BE) ${formatLevelPrice(signal.beLockPrice, dec)}`,
        isBuy
      );
    }
    if (slEnabled && !beTriggered) {
      tryDrawLevelLabel(ySl, slStroke, `SL ${formatLevelPrice(signal.slPrice, dec)}`, isBuy);
    }
    if (tp3Enabled) {
      tryDrawLevelLabel(yTp3, tpStroke, `TP3 ${formatLevelPrice(signal.tp3Price, dec)}`, !isBuy);
    } else if (tp2Enabled) {
      tryDrawLevelLabel(yTp2, tpStroke, `TP2 ${formatLevelPrice(signal.tp2Price, dec)}`, !isBuy);
    } else if (tp1Enabled) {
      tryDrawLevelLabel(yTp1, tpStroke, `TP1 ${formatLevelPrice(signal.tp1Price, dec)}`, !isBuy);
    }

    tryDrawLevelLabel(
      yEntry,
      lockMatchesEntry ? beLockStroke : entryStroke,
      lockMatchesEntry
        ? `ENTRY · BE ${formatLevelPrice(signal.entryPrice, dec)}`
        : `ENTRY ${formatLevelPrice(signal.entryPrice, dec)}`,
      !isBuy
    );

    if (yBeTrigger !== null && signal.beTriggerPrice) {
      const beRuleTag = signal.beTriggerRuleLabel ? `BE ${signal.beTriggerRuleLabel}` : 'BE';
      tryDrawLevelLabel(
        yBeTrigger,
        beTriggerStroke,
        `${beRuleTag} ${formatLevelPrice(signal.beTriggerPrice, dec)}`,
        !isBuy
      );
    }

    if (tp1Enabled && !tp1IsOuter) {
      tryDrawLevelLabel(yTp1, subTpStroke, `TP1 ${formatLevelPrice(signal.tp1Price, dec)}`, !isBuy);
    }
    if (tp2Enabled && !tp2IsOuter) {
      tryDrawLevelLabel(yTp2, subTpStroke, `TP2 ${formatLevelPrice(signal.tp2Price, dec)}`, !isBuy);
    }

    // 5. Confirmation Candle Marker positioned cleanly outside the SL/TP zone to prevent overlap
    if (startXRaw >= 0 && startXRaw <= drawW) {
      const idx = findFirstCandleIndexAtOrAfter(candles, signal.confirmCandleTime);
      const anchorCandle = candles[Math.min(candles.length - 1, Math.max(0, idx))];
      const anchorPrice = isBuy ? anchorCandle.low : anchorCandle.high;
      const anchorYRaw = series.priceToCoordinate(anchorPrice);

      const zoneYs: number[] = [yEntry];
      if (slEnabled && ySl !== null && Number.isFinite(ySl)) zoneYs.push(ySl);
      if (outermostTpY !== null) zoneYs.push(outermostTpY);
      const zoneTop = Math.min(...zoneYs);
      const zoneBottom = Math.max(...zoneYs);

      if (anchorYRaw !== null && Number.isFinite(anchorYRaw)) {
        const markerY = isBuy
          ? Math.min(height - 20, Math.max(anchorYRaw + 14, zoneBottom + 14))
          : Math.max(20, Math.min(anchorYRaw - 14, zoneTop - 14));
        const mx = snapTextCoord(startXRaw, dpr);
        const markerColor = isBuy ? themePalette.bullInk : themePalette.bearInk;

        ctx.beginPath();
        if (isBuy) {
          ctx.moveTo(mx, markerY - 5);
          ctx.lineTo(mx - 5, markerY + 4);
          ctx.lineTo(mx + 5, markerY + 4);
        } else {
          ctx.moveTo(mx, markerY + 5);
          ctx.lineTo(mx - 5, markerY - 4);
          ctx.lineTo(mx + 5, markerY - 4);
        }
        ctx.closePath();
        ctx.fillStyle = markerColor;
        ctx.fill();

        ctx.font = '800 9px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = isBuy ? 'top' : 'bottom';
        drawStackedFillText(
          ctx,
          signal.side,
          mx,
          isBuy ? markerY + 6 : markerY - 6,
          {
            dpr,
            prefer: isBuy ? 'below' : 'above',
            halo: 'auto',
            fontSize: 9,
            gap: 2.5,
            maxSteps: 12,
          }
        );
      }
    }
  } finally {
    ctx.restore();
    detachLabelRegistry(ctx, prevLabelRegistry);
  }
  } finally {
    detachLabelRegistry(ctx, prevLabelRegistry);
  }
}
