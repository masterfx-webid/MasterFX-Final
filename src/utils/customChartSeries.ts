import {
  CustomData,
  CustomSeriesOptions,
  CustomSeriesPricePlotValues,
  CustomSeriesWhitespaceData,
  ICustomSeriesPaneRenderer,
  ICustomSeriesPaneView,
  PaneRendererCustomData,
  PriceToCoordinateConverter,
  Time,
  UTCTimestamp,
  customSeriesDefaultOptions,
} from 'lightweight-charts';
import { CanvasRenderingTarget2D } from 'fancy-canvas';

/* ============================================================================
 * 1. HLC AREA (Area HLC - High / Low / Close Area)
 *    TradingView spec:
 *    - Upper shaded fill between High and Close (bullish accent tint)
 *    - Lower shaded fill between Close and Low (bearish accent tint)
 *    - Crisp High line, Low line, and bold Close line
 * ========================================================================== */

export interface HlcAreaData extends CustomData<UTCTimestamp> {
  high: number;
  low: number;
  close: number;
}

export interface HlcAreaSeriesOptions extends CustomSeriesOptions {
  highLineColor: string;
  lowLineColor: string;
  closeLineColor: string;
  upperFillColor: string;
  lowerFillColor: string;
  lineWidth: number;
}

class HlcAreaRenderer implements ICustomSeriesPaneRenderer {
  private _data: PaneRendererCustomData<UTCTimestamp, HlcAreaData> | null = null;
  private _options: HlcAreaSeriesOptions | null = null;

  update(data: PaneRendererCustomData<UTCTimestamp, HlcAreaData>, options: HlcAreaSeriesOptions): void {
    this._data = data;
    this._options = options;
  }

  draw(target: CanvasRenderingTarget2D, priceConverter: PriceToCoordinateConverter): void {
    const data = this._data;
    const options = this._options;
    if (!data || !options || !data.visibleRange || data.bars.length === 0) return;

    const from = Math.max(0, data.visibleRange.from - 1);
    const to = Math.min(data.bars.length, data.visibleRange.to + 1);
    if (to - from < 1) return;

    const points: Array<{ x: number; yHigh: number; yLow: number; yClose: number }> = [];
    for (let i = from; i < to; i++) {
      const bar = data.bars[i];
      const d = bar.originalData;
      if (!d || typeof d.high !== 'number' || typeof d.low !== 'number' || typeof d.close !== 'number') {
        continue;
      }
      const yHigh = priceConverter(d.high);
      const yLow = priceConverter(d.low);
      const yClose = priceConverter(d.close);
      if (yHigh === null || yLow === null || yClose === null) continue;
      points.push({ x: bar.x, yHigh, yLow, yClose });
    }

    if (points.length === 0) return;

    target.useMediaCoordinateSpace(({ context: ctx }) => {
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      if (points.length >= 2) {
        // Fill High -> Close upper band
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].yHigh);
        for (let i = 1; i < points.length; i++) {
          ctx.lineTo(points[i].x, points[i].yHigh);
        }
        for (let i = points.length - 1; i >= 0; i--) {
          ctx.lineTo(points[i].x, points[i].yClose);
        }
        ctx.closePath();
        ctx.fillStyle = options.upperFillColor;
        ctx.fill();

        // Fill Close -> Low lower band
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].yClose);
        for (let i = 1; i < points.length; i++) {
          ctx.lineTo(points[i].x, points[i].yClose);
        }
        for (let i = points.length - 1; i >= 0; i--) {
          ctx.lineTo(points[i].x, points[i].yLow);
        }
        ctx.closePath();
        ctx.fillStyle = options.lowerFillColor;
        ctx.fill();

        // High bound line
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].yHigh);
        for (let i = 1; i < points.length; i++) {
          ctx.lineTo(points[i].x, points[i].yHigh);
        }
        ctx.strokeStyle = options.highLineColor;
        ctx.lineWidth = Math.max(1, options.lineWidth * 0.75);
        ctx.stroke();

        // Low bound line
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].yLow);
        for (let i = 1; i < points.length; i++) {
          ctx.lineTo(points[i].x, points[i].yLow);
        }
        ctx.strokeStyle = options.lowLineColor;
        ctx.lineWidth = Math.max(1, options.lineWidth * 0.75);
        ctx.stroke();

        // Primary Close line
        ctx.beginPath();
        ctx.moveTo(points[0].x, points[0].yClose);
        for (let i = 1; i < points.length; i++) {
          ctx.lineTo(points[i].x, points[i].yClose);
        }
        ctx.strokeStyle = options.closeLineColor;
        ctx.lineWidth = Math.max(1.5, options.lineWidth);
        ctx.stroke();
      } else {
        const p = points[0];
        ctx.strokeStyle = options.closeLineColor;
        ctx.lineWidth = Math.max(1.5, options.lineWidth);
        ctx.beginPath();
        ctx.moveTo(p.x, p.yHigh);
        ctx.lineTo(p.x, p.yLow);
        ctx.stroke();
      }

      ctx.restore();
    });
  }
}

export class HlcAreaCustomSeries implements ICustomSeriesPaneView<UTCTimestamp, HlcAreaData, HlcAreaSeriesOptions> {
  private _renderer = new HlcAreaRenderer();

  renderer(): ICustomSeriesPaneRenderer {
    return this._renderer;
  }

  update(data: PaneRendererCustomData<UTCTimestamp, HlcAreaData>, seriesOptions: HlcAreaSeriesOptions): void {
    this._renderer.update(data, seriesOptions);
  }

  priceValueBuilder(plotRow: HlcAreaData): CustomSeriesPricePlotValues {
    return [plotRow.high, plotRow.low, plotRow.close];
  }

  isWhitespace(data: HlcAreaData | CustomSeriesWhitespaceData<UTCTimestamp>): data is CustomSeriesWhitespaceData<UTCTimestamp> {
    return (data as HlcAreaData).close === undefined;
  }

  defaultOptions(): HlcAreaSeriesOptions {
    return {
      ...customSeriesDefaultOptions,
      highLineColor: '#089981',
      lowLineColor: '#f23645',
      closeLineColor: '#121110',
      upperFillColor: 'rgba(8, 153, 129, 0.22)',
      lowerFillColor: 'rgba(242, 54, 69, 0.16)',
      lineWidth: 2,
    };
  }
}

/* ============================================================================
 * 2. HIGH / LOW (High-Low Range Bars)
 *    TradingView spec:
 *    - Vertical capsule/range bars spanning strictly from Low to High
 *    - No open/close horizontal ticks
 * ========================================================================== */

export interface HighLowData extends CustomData<UTCTimestamp> {
  high: number;
  low: number;
  close: number;
  fillColor?: string;
  borderColor?: string;
}

export interface HighLowSeriesOptions extends CustomSeriesOptions {
  upColor: string;
  downColor: string;
  borderVisible: boolean;
}

class HighLowRenderer implements ICustomSeriesPaneRenderer {
  private _data: PaneRendererCustomData<UTCTimestamp, HighLowData> | null = null;
  private _options: HighLowSeriesOptions | null = null;

  update(data: PaneRendererCustomData<UTCTimestamp, HighLowData>, options: HighLowSeriesOptions): void {
    this._data = data;
    this._options = options;
  }

  draw(target: CanvasRenderingTarget2D, priceConverter: PriceToCoordinateConverter): void {
    const data = this._data;
    const options = this._options;
    if (!data || !options || !data.visibleRange || data.bars.length === 0) return;

    const from = Math.max(0, data.visibleRange.from);
    const to = Math.min(data.bars.length, data.visibleRange.to);
    const barW = Math.max(2, Math.min(20, Math.round(data.barSpacing * 0.62)));

    target.useMediaCoordinateSpace(({ context: ctx }) => {
      ctx.save();
      for (let i = from; i < to; i++) {
        const bar = data.bars[i];
        const d = bar.originalData;
        if (!d || typeof d.high !== 'number' || typeof d.low !== 'number') continue;
        const yHigh = priceConverter(d.high);
        const yLow = priceConverter(d.low);
        if (yHigh === null || yLow === null) continue;

        const top = Math.min(yHigh, yLow);
        const height = Math.max(2, Math.abs(yLow - yHigh));
        const xLeft = Math.round(bar.x - barW / 2);
        const fill = d.fillColor || options.upColor;
        const border = d.borderColor || fill;

        ctx.fillStyle = fill;
        ctx.fillRect(xLeft, top, barW, height);

        if (options.borderVisible && barW >= 3) {
          ctx.strokeStyle = border;
          ctx.lineWidth = 1;
          ctx.strokeRect(xLeft + 0.5, top + 0.5, Math.max(1, barW - 1), Math.max(1, height - 1));
        }
      }
      ctx.restore();
    });
  }
}

export class HighLowCustomSeries implements ICustomSeriesPaneView<UTCTimestamp, HighLowData, HighLowSeriesOptions> {
  private _renderer = new HighLowRenderer();

  renderer(): ICustomSeriesPaneRenderer {
    return this._renderer;
  }

  update(data: PaneRendererCustomData<UTCTimestamp, HighLowData>, seriesOptions: HighLowSeriesOptions): void {
    this._renderer.update(data, seriesOptions);
  }

  priceValueBuilder(plotRow: HighLowData): CustomSeriesPricePlotValues {
    return [plotRow.high, plotRow.low, plotRow.close];
  }

  isWhitespace(data: HighLowData | CustomSeriesWhitespaceData<UTCTimestamp>): data is CustomSeriesWhitespaceData<UTCTimestamp> {
    return (data as HighLowData).high === undefined;
  }

  defaultOptions(): HighLowSeriesOptions {
    return {
      ...customSeriesDefaultOptions,
      upColor: '#089981',
      downColor: '#f23645',
      borderVisible: true,
    };
  }
}

/* ============================================================================
 * 3. COLUMNS (Kolom)
 *    TradingView spec:
 *    - Vertical solid columns anchored cleanly to the chart floor
 *    - Does NOT stretch the price scale down to 0
 *    - Colored green/red by bar direction
 * ========================================================================== */

export interface ColumnsData extends CustomData<UTCTimestamp> {
  value: number;
  columnColor?: string;
}

export interface ColumnsSeriesOptions extends CustomSeriesOptions {
  upColor: string;
  downColor: string;
}

class ColumnsRenderer implements ICustomSeriesPaneRenderer {
  private _data: PaneRendererCustomData<UTCTimestamp, ColumnsData> | null = null;
  private _options: ColumnsSeriesOptions | null = null;

  update(data: PaneRendererCustomData<UTCTimestamp, ColumnsData>, options: ColumnsSeriesOptions): void {
    this._data = data;
    this._options = options;
  }

  draw(target: CanvasRenderingTarget2D, priceConverter: PriceToCoordinateConverter): void {
    const data = this._data;
    const options = this._options;
    if (!data || !options || !data.visibleRange || data.bars.length === 0) return;

    const from = Math.max(0, data.visibleRange.from);
    const to = Math.min(data.bars.length, data.visibleRange.to);
    const colW = Math.max(1.5, Math.floor(data.barSpacing * 0.72));

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      ctx.save();
      const floorY = mediaSize.height;
      for (let i = from; i < to; i++) {
        const bar = data.bars[i];
        const d = bar.originalData;
        if (!d || typeof d.value !== 'number') continue;
        const yTop = priceConverter(d.value);
        if (yTop === null) continue;

        const barH = Math.max(1, floorY - yTop);
        const xLeft = Math.round(bar.x - colW / 2);
        const fill = d.columnColor || options.upColor;

        ctx.fillStyle = fill;
        ctx.globalAlpha = 0.86;
        ctx.fillRect(xLeft, yTop, colW, barH);

        // Crisp 1.5px top cap so exact closing price level is razor-sharp
        ctx.globalAlpha = 1;
        ctx.fillRect(xLeft, yTop, colW, 1.5);
      }
      ctx.restore();
    });
  }
}

export class ColumnsCustomSeries implements ICustomSeriesPaneView<UTCTimestamp, ColumnsData, ColumnsSeriesOptions> {
  private _renderer = new ColumnsRenderer();

  renderer(): ICustomSeriesPaneRenderer {
    return this._renderer;
  }

  update(data: PaneRendererCustomData<UTCTimestamp, ColumnsData>, seriesOptions: ColumnsSeriesOptions): void {
    this._renderer.update(data, seriesOptions);
  }

  priceValueBuilder(plotRow: ColumnsData): CustomSeriesPricePlotValues {
    return [plotRow.value];
  }

  isWhitespace(data: ColumnsData | CustomSeriesWhitespaceData<UTCTimestamp>): data is CustomSeriesWhitespaceData<UTCTimestamp> {
    return (data as ColumnsData).value === undefined;
  }

  defaultOptions(): ColumnsSeriesOptions {
    return {
      ...customSeriesDefaultOptions,
      upColor: '#089981',
      downColor: '#f23645',
    };
  }
}

/* ============================================================================
 * 4. VOLUME CANDLES (Candle Volume)
 *    TradingView spec:
 *    - Candlesticks whose horizontal body width scales proportionally with volume
 *    - Centered 1px high/low wick
 * ========================================================================== */

export interface VolumeCandleData extends CustomData<UTCTimestamp> {
  open: number;
  high: number;
  low: number;
  close: number;
  volumeRatio: number; // Normalized 0.22 .. 1.0
  bodyColor: string;
  borderColor: string;
  wickColor: string;
}

export interface VolumeCandleSeriesOptions extends CustomSeriesOptions {
  showBorders: boolean;
  showWicks: boolean;
}

class VolumeCandleRenderer implements ICustomSeriesPaneRenderer {
  private _data: PaneRendererCustomData<UTCTimestamp, VolumeCandleData> | null = null;
  private _options: VolumeCandleSeriesOptions | null = null;

  update(data: PaneRendererCustomData<UTCTimestamp, VolumeCandleData>, options: VolumeCandleSeriesOptions): void {
    this._data = data;
    this._options = options;
  }

  draw(target: CanvasRenderingTarget2D, priceConverter: PriceToCoordinateConverter): void {
    const data = this._data;
    const options = this._options;
    if (!data || !options || !data.visibleRange || data.bars.length === 0) return;

    const from = Math.max(0, data.visibleRange.from);
    const to = Math.min(data.bars.length, data.visibleRange.to);
    const maxBodyW = Math.max(3, data.barSpacing * 0.92);

    target.useMediaCoordinateSpace(({ context: ctx }) => {
      ctx.save();
      for (let i = from; i < to; i++) {
        const bar = data.bars[i];
        const d = bar.originalData;
        if (!d || typeof d.close !== 'number') continue;

        const yOpen = priceConverter(d.open);
        const yClose = priceConverter(d.close);
        const yHigh = priceConverter(d.high);
        const yLow = priceConverter(d.low);
        if (yOpen === null || yClose === null || yHigh === null || yLow === null) continue;

        const cx = Math.round(bar.x) + 0.5;
        const ratio = Math.max(0.2, Math.min(1, d.volumeRatio || 0.5));
        const bodyW = Math.max(1.5, Math.round(maxBodyW * ratio));
        const xLeft = Math.round(bar.x - bodyW / 2);

        const bodyTop = Math.min(yOpen, yClose);
        const bodyBottom = Math.max(yOpen, yClose);
        const bodyH = Math.max(1, bodyBottom - bodyTop);

        // Draw center wick
        if (options.showWicks) {
          ctx.strokeStyle = d.wickColor;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cx, Math.min(yHigh, bodyTop));
          ctx.lineTo(cx, bodyTop);
          ctx.moveTo(cx, bodyBottom);
          ctx.lineTo(cx, Math.max(yLow, bodyBottom));
          ctx.stroke();
        }

        // Draw proportional-width body
        if (d.bodyColor && d.bodyColor !== 'transparent') {
          ctx.fillStyle = d.bodyColor;
          ctx.fillRect(xLeft, bodyTop, bodyW, bodyH);
        }

        if (options.showBorders && bodyW >= 2) {
          ctx.strokeStyle = d.borderColor;
          ctx.lineWidth = 1;
          ctx.strokeRect(xLeft + 0.5, bodyTop + 0.5, Math.max(1, bodyW - 1), Math.max(1, bodyH - 1));
        }
      }
      ctx.restore();
    });
  }
}

export class VolumeCandleCustomSeries
  implements ICustomSeriesPaneView<UTCTimestamp, VolumeCandleData, VolumeCandleSeriesOptions>
{
  private _renderer = new VolumeCandleRenderer();

  renderer(): ICustomSeriesPaneRenderer {
    return this._renderer;
  }

  update(data: PaneRendererCustomData<UTCTimestamp, VolumeCandleData>, seriesOptions: VolumeCandleSeriesOptions): void {
    this._renderer.update(data, seriesOptions);
  }

  priceValueBuilder(plotRow: VolumeCandleData): CustomSeriesPricePlotValues {
    return [plotRow.high, plotRow.low, plotRow.close];
  }

  isWhitespace(
    data: VolumeCandleData | CustomSeriesWhitespaceData<UTCTimestamp>
  ): data is CustomSeriesWhitespaceData<UTCTimestamp> {
    return (data as VolumeCandleData).close === undefined;
  }

  defaultOptions(): VolumeCandleSeriesOptions {
    return {
      ...customSeriesDefaultOptions,
      showBorders: true,
      showWicks: true,
    };
  }
}

/* ============================================================================
 * 5. POINT & FIGURE (Poin & Figur)
 *    TradingView spec:
 *    - Columns of stacked 'X' (rising prices) and 'O' (falling prices)
 *    - Zero candle bodies or wicks; pure box-stacked glyphs
 * ========================================================================== */

export interface PointFigureData extends CustomData<UTCTimestamp> {
  open: number;
  high: number;
  low: number;
  close: number;
  boxSize: number;
  direction: 'up' | 'down';
}

export interface PointFigureSeriesOptions extends CustomSeriesOptions {
  upColor: string;
  downColor: string;
}

class PointFigureRenderer implements ICustomSeriesPaneRenderer {
  private _data: PaneRendererCustomData<UTCTimestamp, PointFigureData> | null = null;
  private _options: PointFigureSeriesOptions | null = null;

  update(data: PaneRendererCustomData<UTCTimestamp, PointFigureData>, options: PointFigureSeriesOptions): void {
    this._data = data;
    this._options = options;
  }

  draw(target: CanvasRenderingTarget2D, priceConverter: PriceToCoordinateConverter): void {
    const data = this._data;
    const options = this._options;
    if (!data || !options || !data.visibleRange || data.bars.length === 0) return;

    const from = Math.max(0, data.visibleRange.from);
    const to = Math.min(data.bars.length, data.visibleRange.to);

    target.useMediaCoordinateSpace(({ context: ctx }) => {
      ctx.save();
      ctx.lineCap = 'round';

      for (let i = from; i < to; i++) {
        const bar = data.bars[i];
        const d = bar.originalData;
        if (!d || typeof d.high !== 'number' || typeof d.low !== 'number') continue;

        const yTop = priceConverter(d.high);
        const yBottom = priceConverter(d.low);
        if (yTop === null || yBottom === null) continue;

        const boxSize = d.boxSize > 0 ? d.boxSize : Math.max(1e-9, d.high - d.low);
        const boxCount = Math.max(1, Math.min(80, Math.round((d.high - d.low) / boxSize)));
        const totalH = Math.max(2, Math.abs(yBottom - yTop));
        const cellH = totalH / boxCount;
        const symbolSize = Math.max(2, Math.min(cellH * 0.78, data.barSpacing * 0.76));
        const r = symbolSize * 0.5;
        const isUp = d.direction === 'up';
        const color = isUp ? options.upColor : options.downColor;

        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = Math.max(1.2, Math.min(2.2, symbolSize * 0.22));

        // If zoomed way out so individual glyphs are sub-2.5px, draw a crisp range column
        if (cellH < 3 || symbolSize < 2.5) {
          const w = Math.max(1.5, Math.min(4, data.barSpacing * 0.6));
          ctx.fillRect(Math.round(bar.x - w / 2), Math.min(yTop, yBottom), w, totalH);
          continue;
        }

        const startY = Math.min(yTop, yBottom);
        for (let b = 0; b < boxCount; b++) {
          const cy = startY + (b + 0.5) * cellH;
          if (isUp) {
            // Draw crisp 'X'
            ctx.beginPath();
            ctx.moveTo(bar.x - r, cy - r);
            ctx.lineTo(bar.x + r, cy + r);
            ctx.moveTo(bar.x - r, cy + r);
            ctx.lineTo(bar.x + r, cy - r);
            ctx.stroke();
          } else {
            // Draw crisp 'O'
            ctx.beginPath();
            ctx.arc(bar.x, cy, r, 0, Math.PI * 2);
            ctx.stroke();
          }
        }
      }

      ctx.restore();
    });
  }
}

export class PointFigureCustomSeries
  implements ICustomSeriesPaneView<UTCTimestamp, PointFigureData, PointFigureSeriesOptions>
{
  private _renderer = new PointFigureRenderer();

  renderer(): ICustomSeriesPaneRenderer {
    return this._renderer;
  }

  update(data: PaneRendererCustomData<UTCTimestamp, PointFigureData>, seriesOptions: PointFigureSeriesOptions): void {
    this._renderer.update(data, seriesOptions);
  }

  priceValueBuilder(plotRow: PointFigureData): CustomSeriesPricePlotValues {
    return [plotRow.high, plotRow.low, plotRow.close];
  }

  isWhitespace(
    data: PointFigureData | CustomSeriesWhitespaceData<UTCTimestamp>
  ): data is CustomSeriesWhitespaceData<UTCTimestamp> {
    return (data as PointFigureData).high === undefined;
  }

  defaultOptions(): PointFigureSeriesOptions {
    return {
      ...customSeriesDefaultOptions,
      upColor: '#089981',
      downColor: '#f23645',
    };
  }
}
