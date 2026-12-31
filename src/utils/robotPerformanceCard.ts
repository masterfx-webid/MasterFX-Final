import QRCode from 'qrcode';
import { AutoSignalIndicatorKey, AutoSignalItem } from '../types';

export type PerformanceCardFormat = 'story' | 'feed';
export type PerformanceCardTheme = 'light' | 'obsidian';
export type PerformanceCardPeriod = 'today' | 'week' | 'all';

export interface PerformanceOrderMeta {
  ticket: string;
  brokerSymbol: string;
  lots: number;
  netProfit?: number;
  openPrice: number;
  closePrice?: number;
  openTimeSec: number;
  closeTimeSec?: number;
  orderState: 'active' | 'pending' | 'closed';
  platform?: string;
}

export interface RobotPerformanceCardInput {
  signals: AutoSignalItem[];
  metaBySignalId: Map<string, PerformanceOrderMeta>;
  period: PerformanceCardPeriod;
  format: PerformanceCardFormat;
  theme: PerformanceCardTheme;
  hideMonetary: boolean;
  primarySymbol: string;
  activeStrategyTags: string[];
  timeframeText: string;
  lotText: string;
  platformLabel?: string | null;
  currency?: string;
  accountBalance?: number | null;
  accountEquity?: number | null;
  isVpsActive?: boolean;
  generatedAt?: Date;
}

export interface PerformanceStrategyBreakdown {
  key: AutoSignalIndicatorKey;
  label: string;
  trades: number;
  wins: number;
  losses: number;
  be: number;
  winRate: number;
  netPips: number;
  netMoney: number;
  hasMoney: boolean;
}

export interface ComputedPerformanceMetrics {
  filteredSignals: AutoSignalItem[];
  totalTrades: number;
  closedTrades: number;
  openTrades: number;
  wins: number;
  losses: number;
  beCount: number;
  winRate: number;
  netPips: number;
  netMoney: number;
  hasMoneyData: boolean;
  moneyTradeCount: number;
  profitFactor: number | null;
  isProfitFactorInfinite: boolean;
  maxDrawdownMoney: number;
  maxDrawdownPips: number;
  floatingMoney: number;
  floatingPips: number;
  hasFloatingMoney: boolean;
  returnPct: number | null;
  avgPipsPerTrade: number;
  bestTradePips: number;
  bestTradeMoney: number;
  hasBestMoney: boolean;
  equitySeries: Array<{ ts: number; value: number; pips: number; money: number }>;
  useMoneyCurve: boolean;
  strategyBreakdown: PerformanceStrategyBreakdown[];
  periodLabel: string;
  dateRangeLabel: string;
}

const INDICATOR_DISPLAY_NAMES: Record<AutoSignalIndicatorKey, string> = {
  bbma: 'BBMA',
  grid: 'GRID',
};

const ID_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function formatNumberId(value: number, decimals: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(safe);
}

function getCurrencySymbol(currency: string): string {
  const code = String(currency || 'USD').trim().toUpperCase();
  if (code === 'USD') return '$';
  if (code === 'USC') return '¢';
  if (code === 'EUR') return '€';
  if (code === 'GBP') return '£';
  if (code === 'JPY') return '¥';
  if (code === 'IDR') return 'Rp';
  return `${code} `;
}

export function formatCardMoney(
  value: number,
  currency: string = 'USD',
  withSign: boolean = true
): string {
  const safe = Number.isFinite(value) ? value : 0;
  const sym = getCurrencySymbol(currency);
  const code = String(currency || 'USD').trim().toUpperCase();
  const decimals = code === 'IDR' || code === 'JPY' ? 0 : 2;
  const sign = withSign ? (safe > 0 ? '+' : safe < 0 ? '-' : '') : safe < 0 ? '-' : '';
  return `${sign}${sym}${formatNumberId(Math.abs(safe), decimals)}`;
}

export function formatCardPips(value: number, decimals: number = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  const sign = safe > 0 ? '+' : safe < 0 ? '-' : '';
  return `${sign}${formatNumberId(Math.abs(safe), decimals)}`;
}

function formatDateId(date: Date): string {
  return `${date.getDate()} ${ID_MONTHS[date.getMonth()]} ${date.getFullYear()}`;
}

function formatTimestampFull(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  const ss = String(date.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}:${ss}`;
}

function getPeriodBoundsSec(
  period: PerformanceCardPeriod,
  nowDate: Date
): { startSec: number; endSec: number; label: string; dateRangeLabel: string } {
  const end = new Date(
    nowDate.getFullYear(),
    nowDate.getMonth(),
    nowDate.getDate(),
    23,
    59,
    59,
    999
  );
  if (period === 'today') {
    const start = new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate(),
      0,
      0,
      0,
      0
    );
    return {
      startSec: Math.floor(start.getTime() / 1000),
      endSec: Math.floor(end.getTime() / 1000),
      label: 'Hari Ini',
      dateRangeLabel: formatDateId(nowDate),
    };
  }
  if (period === 'week') {
    const start = new Date(
      nowDate.getFullYear(),
      nowDate.getMonth(),
      nowDate.getDate() - 6,
      0,
      0,
      0,
      0
    );
    return {
      startSec: Math.floor(start.getTime() / 1000),
      endSec: Math.floor(end.getTime() / 1000),
      label: '7 Hari',
      dateRangeLabel: `${start.getDate()} ${ID_MONTHS[start.getMonth()]} – ${formatDateId(nowDate)}`,
    };
  }
  return {
    startSec: 0,
    endSec: Math.floor(end.getTime() / 1000) + 86400,
    label: 'Semua Riwayat',
    dateRangeLabel: `Hingga ${formatDateId(nowDate)}`,
  };
}

function isSignalWin(sig: AutoSignalItem, money?: number): 'win' | 'loss' | 'be' | 'open' {
  if (!sig.isClosed) return 'open';
  // Always prioritize realized MetaTrader net profit (includes commission & swap)
  if (typeof money === 'number' && Number.isFinite(money)) {
    if (money > 0.01) return 'win';
    if (money < -0.01) return 'loss';
    return 'be';
  }
  const pips = Number.isFinite(sig.resultPips) ? sig.resultPips : 0;
  if (pips > 0.1) return 'win';
  if (pips < -0.1) return 'loss';
  if (sig.closedReason === 'be') return 'be';
  if (sig.status === 'TP1' || sig.status === 'TP2' || sig.status === 'TP3') return 'win';
  if (sig.status === 'SL') return 'loss';
  return 'be';
}

export function computeRobotPerformanceMetrics(
  signals: AutoSignalItem[],
  metaBySignalId: Map<string, PerformanceOrderMeta>,
  period: PerformanceCardPeriod,
  accountBalance: number | null | undefined,
  hideMonetary: boolean,
  nowDate: Date = new Date()
): ComputedPerformanceMetrics {
  const bounds = getPeriodBoundsSec(period, nowDate);
  const filteredSignals = signals.filter((sig) => {
    if (period === 'all') return true;
    if (period === 'today' && !sig.isClosed) return true;
    const dateRef =
      sig.isClosed && sig.closedAtSec && sig.closedAtSec > 0
        ? sig.closedAtSec
        : sig.createdAtSec && sig.createdAtSec > 0
          ? sig.createdAtSec
          : sig.closedAtSec && sig.closedAtSec > 0
            ? sig.closedAtSec
            : 0;
    return dateRef >= bounds.startSec && dateRef <= bounds.endSec;
  });

  const closedChronological: AutoSignalItem[] = [];
  let openTrades = 0;
  let floatingMoney = 0;
  let floatingPips = 0;
  let floatingMoneyCount = 0;

  for (const sig of filteredSignals) {
    if (sig.isClosed) {
      closedChronological.push(sig);
    } else {
      openTrades += 1;
      const meta = metaBySignalId.get(sig.id);
      if (meta?.orderState === 'active') {
        if (typeof meta.netProfit === 'number' && Number.isFinite(meta.netProfit)) {
          floatingMoney += meta.netProfit;
          floatingMoneyCount += 1;
        }
        if (Number.isFinite(sig.resultPips)) {
          floatingPips += sig.resultPips;
        }
      }
    }
  }

  closedChronological.sort((a, b) => {
    const ta = a.closedAtSec ?? a.createdAtSec;
    const tb = b.closedAtSec ?? b.createdAtSec;
    if (ta !== tb) return ta - tb;
    return a.createdAtSec - b.createdAtSec;
  });

  const closedTrades = closedChronological.length;
  let wins = 0;
  let losses = 0;
  let beCount = 0;
  let netPips = 0;
  let netMoney = 0;
  let moneyTradeCount = 0;
  let grossWinMoney = 0;
  let grossLossMoney = 0;
  let grossWinPips = 0;
  let grossLossPips = 0;
  let bestTradePips = -Infinity;
  let bestTradeMoney = -Infinity;
  let hasBestMoney = false;

  let runningMoney = 0;
  let peakMoney = 0;
  let maxDrawdownMoney = 0;

  let runningPips = 0;
  let peakPips = 0;
  let maxDrawdownPips = 0;

  const equitySeries: ComputedPerformanceMetrics['equitySeries'] = [];
  const strategyMap = new Map<AutoSignalIndicatorKey, PerformanceStrategyBreakdown>();

  if (closedChronological.length > 0) {
    equitySeries.push({
      ts: closedChronological[0].createdAtSec,
      value: 0,
      pips: 0,
      money: 0,
    });
  }

  for (const sig of closedChronological) {
    const meta = metaBySignalId.get(sig.id);
    const hasMoney = typeof meta?.netProfit === 'number' && Number.isFinite(meta.netProfit);
    const money = hasMoney ? (meta!.netProfit as number) : 0;
    const pips = Number.isFinite(sig.resultPips) ? sig.resultPips : 0;

    const outcome = isSignalWin(sig, hasMoney ? money : undefined);
    if (outcome === 'win') wins += 1;
    else if (outcome === 'loss') losses += 1;
    else if (outcome === 'be') beCount += 1;

    netPips += pips;
    if (pips > 0) grossWinPips += pips;
    else if (pips < 0) grossLossPips += Math.abs(pips);

    if (hasMoney) {
      moneyTradeCount += 1;
      netMoney += money;
      if (money > 0) grossWinMoney += money;
      else if (money < 0) grossLossMoney += Math.abs(money);
      if (money > bestTradeMoney) {
        bestTradeMoney = money;
        hasBestMoney = true;
      }
    }
    if (pips > bestTradePips) bestTradePips = pips;

    runningMoney += money;
    if (runningMoney > peakMoney) peakMoney = runningMoney;
    const ddMoney = peakMoney - runningMoney;
    if (ddMoney > maxDrawdownMoney) maxDrawdownMoney = ddMoney;

    runningPips += pips;
    if (runningPips > peakPips) peakPips = runningPips;
    const ddPips = peakPips - runningPips;
    if (ddPips > maxDrawdownPips) maxDrawdownPips = ddPips;

    equitySeries.push({
      ts: sig.closedAtSec ?? sig.createdAtSec,
      value: 0,
      pips: Number(runningPips.toFixed(1)),
      money: Number(runningMoney.toFixed(2)),
    });

    const stratKey: AutoSignalIndicatorKey = sig.primaryIndicator === 'grid' ? 'grid' : 'bbma';
    let strat = strategyMap.get(stratKey);
    if (!strat) {
      strat = {
        key: stratKey,
        label: INDICATOR_DISPLAY_NAMES[stratKey] || String(stratKey).toUpperCase(),
        trades: 0,
        wins: 0,
        losses: 0,
        be: 0,
        winRate: 0,
        netPips: 0,
        netMoney: 0,
        hasMoney: false,
      };
      strategyMap.set(stratKey, strat);
    }
    strat.trades += 1;
    if (outcome === 'win') strat.wins += 1;
    else if (outcome === 'loss') strat.losses += 1;
    else if (outcome === 'be') strat.be += 1;
    strat.netPips += pips;
    if (hasMoney) {
      strat.netMoney += money;
      strat.hasMoney = true;
    }
  }

  const hasMoneyData = moneyTradeCount > 0;
  const useMoneyCurve = hasMoneyData && !hideMonetary;

  for (const pt of equitySeries) {
    pt.value = useMoneyCurve ? pt.money : pt.pips;
  }

  const resolvedCount = wins + losses;
  const winRate = resolvedCount > 0 ? Number(((wins / resolvedCount) * 100).toFixed(1)) : 0;

  let profitFactor: number | null = null;
  let isProfitFactorInfinite = false;
  if (useMoneyCurve) {
    if (grossLossMoney > 0.001) {
      profitFactor = Number((grossWinMoney / grossLossMoney).toFixed(2));
    } else if (grossWinMoney > 0.001) {
      isProfitFactorInfinite = true;
    } else {
      profitFactor = 0;
    }
  } else {
    if (grossLossPips > 0.01) {
      profitFactor = Number((grossWinPips / grossLossPips).toFixed(2));
    } else if (grossWinPips > 0.01) {
      isProfitFactorInfinite = true;
    } else {
      profitFactor = 0;
    }
  }

  const strategyBreakdown = Array.from(strategyMap.values())
    .map((s) => {
      const r = s.wins + s.losses;
      return {
        ...s,
        netPips: Number(s.netPips.toFixed(1)),
        netMoney: Number(s.netMoney.toFixed(2)),
        winRate: r > 0 ? Number(((s.wins / r) * 100).toFixed(1)) : 0,
      };
    })
    .sort((a, b) => (useMoneyCurve ? b.netMoney - a.netMoney : b.netPips - a.netPips));

  // Real ROI % strictly against implied starting balance (never divide by ending balance when startingBalance <= 0)
  let returnPct: number | null = null;
  if (
    hasMoneyData &&
    closedTrades > 0 &&
    typeof accountBalance === 'number' &&
    Number.isFinite(accountBalance) &&
    accountBalance > 0
  ) {
    const startingBalance = accountBalance - netMoney;
    if (startingBalance > 0.01) {
      returnPct = Number(((netMoney / startingBalance) * 100).toFixed(2));
    }
  }

  const avgPipsPerTrade =
    closedTrades > 0 ? Number((netPips / closedTrades).toFixed(1)) : 0;

  let dateRangeLabel = bounds.dateRangeLabel;
  if (period === 'all' && closedChronological.length > 0) {
    const firstTs =
      closedChronological[0].closedAtSec ?? closedChronological[0].createdAtSec;
    const lastClosed = closedChronological[closedChronological.length - 1];
    const lastTs = lastClosed.closedAtSec ?? lastClosed.createdAtSec;
    const firstStr = formatDateId(new Date(firstTs * 1000));
    const lastStr = formatDateId(new Date(lastTs * 1000));
    dateRangeLabel = firstStr === lastStr ? firstStr : `${firstStr} – ${lastStr}`;
  }

  return {
    filteredSignals,
    totalTrades: filteredSignals.length,
    closedTrades,
    openTrades,
    wins,
    losses,
    beCount,
    winRate,
    netPips: Number(netPips.toFixed(1)),
    netMoney: Number(netMoney.toFixed(2)),
    hasMoneyData,
    moneyTradeCount,
    profitFactor,
    isProfitFactorInfinite,
    maxDrawdownMoney: Number(maxDrawdownMoney.toFixed(2)),
    maxDrawdownPips: Number(maxDrawdownPips.toFixed(1)),
    floatingMoney: Number(floatingMoney.toFixed(2)),
    floatingPips: Number(floatingPips.toFixed(1)),
    hasFloatingMoney: floatingMoneyCount > 0,
    returnPct,
    avgPipsPerTrade,
    bestTradePips: bestTradePips === -Infinity ? 0 : Number(bestTradePips.toFixed(1)),
    bestTradeMoney: bestTradeMoney === -Infinity ? 0 : Number(bestTradeMoney.toFixed(2)),
    hasBestMoney,
    equitySeries,
    useMoneyCurve,
    strategyBreakdown,
    periodLabel: bounds.label,
    dateRangeLabel,
  };
}

let cachedLogoPromise: Promise<HTMLImageElement | null> | null = null;
const cachedMascotPromises = new Map<string, Promise<HTMLImageElement | null>>();

export function loadMasterFxLogoImage(): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined') return Promise.resolve(null);
  if (cachedLogoPromise) return cachedLogoPromise;

  cachedLogoPromise = new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => {
      cachedLogoPromise = null;
      resolve(null);
    };
    img.src = '/assets/images/mfx_logo_transparent.png';
  });
  return cachedLogoPromise;
}

export function loadMasterFxMascotImage(src: string): Promise<HTMLImageElement | null> {
  if (typeof Image === 'undefined' || !src) return Promise.resolve(null);
  const existing = cachedMascotPromises.get(src);
  if (existing) return existing;

  const promise = new Promise<HTMLImageElement | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => {
      cachedMascotPromises.delete(src);
      resolve(null);
    };
    img.src = src;
  });
  cachedMascotPromises.set(src, promise);
  return promise;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 3 && ctx.measureText(`${out}…`).width > maxWidth) {
    out = out.slice(0, -1);
  }
  return `${out}…`;
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  fill: string
) {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / 4) * i - Math.PI / 2;
    const px = cx + Math.cos(angle) * r;
    const py = cy + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();
}

function drawStylizedCandle(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  bodyW: number,
  bodyH: number,
  wickTop: number,
  wickBottom: number,
  color: string,
  wickColor: string
) {
  ctx.save();
  ctx.strokeStyle = wickColor;
  ctx.lineWidth = Math.max(3, Math.round(bodyW * 0.14));
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx, cy - bodyH / 2 - wickTop);
  ctx.lineTo(cx, cy + bodyH / 2 + wickBottom);
  ctx.stroke();

  drawRoundedRect(ctx, cx - bodyW / 2, cy - bodyH / 2, bodyW, bodyH, 5);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawProfitStarBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  isPositive: boolean,
  accentColor: string,
  label: string
) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(isPositive ? 0.14 : -0.1);

  // Outer warm golden star (echoing the reference mascot's golden profit star)
  const spikes = 5;
  const outerR = radius;
  const innerR = radius * 0.54;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / spikes) * i - Math.PI / 2;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  const grad = ctx.createLinearGradient(-outerR, -outerR, outerR, outerR);
  if (isPositive) {
    grad.addColorStop(0, '#ffe866');
    grad.addColorStop(0.55, '#fbbf24');
    grad.addColorStop(1, '#ea580c');
  } else {
    grad.addColorStop(0, '#fda4af');
    grad.addColorStop(1, '#e11d48');
  }
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = isPositive ? '#fef3c7' : '#ffe4e6';
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Symbol inside star
  ctx.font = `900 ${Math.round(radius * 0.62)}px "Plus Jakarta Sans", sans-serif`;
  ctx.fillStyle = '#131722';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, 4);

  ctx.restore();
  void accentColor;
}

function drawQrCode(
  ctx: CanvasRenderingContext2D,
  url: string,
  x: number,
  y: number,
  size: number,
  fgColor: string,
  bgColor: string
) {
  try {
    const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
    const modules = qr.modules;
    const count = modules.size;
    const quiet = 0;
    const cellSize = size / (count + quiet * 2);

    ctx.fillStyle = bgColor;
    ctx.fillRect(x, y, size, size);

    ctx.fillStyle = fgColor;
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (modules.get(row, col)) {
          const rx = x + (col + quiet) * cellSize;
          const ry = y + (row + quiet) * cellSize;
          ctx.fillRect(
            Math.floor(rx),
            Math.floor(ry),
            Math.ceil(cellSize),
            Math.ceil(cellSize)
          );
        }
      }
    }
  } catch (err) {
    console.warn('QR generation failed:', err);
  }
}

interface CardPalette {
  topBg: string;
  topBgEnd: string;
  headline: string;
  label: string;
  value: string;
  subText: string;
  divider: string;
  profit: string;
  profitBadgeText: string;
  loss: string;
  lossBadgeText: string;
  accent: string;
  candleColor: string;
  candleWick: string;
  sparkColor: string;
  footerBg: string;
  footerTitle: string;
  footerSub: string;
  footerTime: string;
  logoBg: string;
  qrFg: string;
  curveLine: string;
}

function getPalette(theme: PerformanceCardTheme): CardPalette {
  if (theme === 'light') {
    return {
      topBg: '#f3f5f8',
      topBgEnd: '#e6ebf2',
      headline: '#11121a',
      label: '#5c667a',
      value: '#11121a',
      subText: '#64748b',
      divider: 'rgba(17, 18, 26, 0.08)',
      profit: '#059669',
      profitBadgeText: '#ffffff',
      loss: '#e11d48',
      lossBadgeText: '#ffffff',
      accent: '#ea580c',
      candleColor: '#131722',
      candleWick: 'rgba(19, 23, 34, 0.45)',
      sparkColor: '#ea580c',
      footerBg: '#ffffff',
      footerTitle: '#131722',
      footerSub: '#4b5563',
      footerTime: '#9ca3af',
      logoBg: '#089981',
      qrFg: '#11121a',
      curveLine: '#059669',
    };
  }
  return {
    topBg: '#12131c',
    topBgEnd: '#191b28',
    headline: '#ffffff',
    label: '#a5adbe',
    value: '#ffffff',
    subText: '#8f98ac',
    divider: 'rgba(255, 255, 255, 0.09)',
    profit: '#00e699',
    profitBadgeText: '#0b1914',
    loss: '#ff4d6d',
    lossBadgeText: '#2b0910',
    accent: '#fb923c',
    candleColor: '#ffffff',
    candleWick: 'rgba(255, 255, 255, 0.72)',
    sparkColor: '#fb923c',
    footerBg: '#ffffff',
    footerTitle: '#1e202b',
    footerSub: '#4f5565',
    footerTime: '#9aa0ae',
    logoBg: '#089981',
    qrFg: '#12131c',
    curveLine: '#00e699',
  };
}

function drawMiniEquitySparkline(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  series: ComputedPerformanceMetrics['equitySeries'],
  color: string,
  fillRgba: string
) {
  if (series.length < 2) return;
  const vals = series.map((p) => p.value);
  let minVal = Math.min(...vals);
  let maxVal = Math.max(...vals);
  if (Math.abs(maxVal - minVal) < 0.001) {
    minVal -= 1;
    maxVal += 1;
  }
  const toX = (i: number) => x + (i / (series.length - 1)) * w;
  const toY = (v: number) => y + ((maxVal - v) / (maxVal - minVal)) * h;

  ctx.save();
  const grad = ctx.createLinearGradient(0, y, 0, y + h);
  grad.addColorStop(0, fillRgba);
  grad.addColorStop(1, 'rgba(0,0,0,0)');

  ctx.beginPath();
  ctx.moveTo(toX(0), y + h);
  for (let i = 0; i < series.length; i++) {
    ctx.lineTo(toX(i), toY(series[i].value));
  }
  ctx.lineTo(toX(series.length - 1), y + h);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(toX(0), toY(series[0].value));
  for (let i = 1; i < series.length; i++) {
    ctx.lineTo(toX(i), toY(series[i].value));
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.stroke();

  const last = series[series.length - 1];
  ctx.beginPath();
  ctx.arc(toX(series.length - 1), toY(last.value), 6, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

export function renderRobotPerformanceCardCanvas(
  input: RobotPerformanceCardInput,
  logoImage: HTMLImageElement | null,
  mascotImage: HTMLImageElement | null = null
): HTMLCanvasElement {
  const isStory = input.format === 'story';
  const W = 1080;
  const H = isStory ? 1920 : 1350;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  const palette = getPalette(input.theme);
  const currency = String(input.currency || 'USD').toUpperCase();
  const nowDate = input.generatedAt || new Date();

  const metrics = computeRobotPerformanceMetrics(
    input.signals,
    input.metaBySignalId,
    input.period,
    input.accountBalance,
    input.hideMonetary,
    nowDate
  );

  // Determine hero metric (prefer % ROI when balance + money exist and visible)
  const showMonetary = metrics.hasMoneyData && !input.hideMonetary;
  const hasRoi = showMonetary && metrics.returnPct !== null;
  const heroIsPositive = hasRoi
    ? (metrics.returnPct as number) >= 0
    : showMonetary
      ? metrics.netMoney >= 0
      : metrics.netPips >= 0;

  const heroColor = heroIsPositive ? palette.profit : palette.loss;
  const heroBadgeTextColor = heroIsPositive ? palette.profitBadgeText : palette.lossBadgeText;

  // --- 1. TOP DARK/LIGHT BACKGROUND GRADIENT ---
  const bgGrad = ctx.createLinearGradient(0, 0, 0, H * 0.85);
  bgGrad.addColorStop(0, palette.topBg);
  bgGrad.addColorStop(1, palette.topBgEnd);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle ambient glow behind mascot region (restrained, domain-authentic)
  const mascotGlowY = isStory ? 1230 : 885;
  const glow = ctx.createRadialGradient(W * 0.5, mascotGlowY, 30, W * 0.5, mascotGlowY, 440);
  if (input.theme === 'obsidian') {
    glow.addColorStop(0, heroIsPositive ? 'rgba(0, 230, 153, 0.14)' : 'rgba(255, 77, 109, 0.13)');
    glow.addColorStop(0.55, 'rgba(234, 88, 12, 0.06)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  } else {
    glow.addColorStop(0, heroIsPositive ? 'rgba(8, 153, 129, 0.12)' : 'rgba(225, 29, 72, 0.1)');
    glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  }
  ctx.fillStyle = glow;
  ctx.fillRect(0, mascotGlowY - 460, W, 920);

  const padX = 76;
  let y = isStory ? 104 : 68;

  // --- 2. BOLD 2-LINE EDITORIAL HEADLINE ---
  const hasTopSparkline = metrics.equitySeries.length >= 2;
  const sparkW = isStory ? 230 : 210;
  const sparkGap = 36;
  const maxHeadlineW = hasTopSparkline ? W - padX * 2 - sparkW - sparkGap : W - padX * 2;
  const headlineLine1 =
    input.period === 'today'
      ? 'PERFORMA HARI INI'
      : input.period === 'week'
        ? 'PERFORMA 7 HARI'
        : 'TOTAL PERFORMA';
  const headlineLine2 = 'MASTERFX AUTO-TRADE';

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = isStory
    ? '800 48px "Plus Jakarta Sans", sans-serif'
    : '800 44px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = palette.headline;
  ctx.fillText(fitText(ctx, headlineLine1, maxHeadlineW), padX, y);
  y += isStory ? 62 : 54;
  ctx.fillText(fitText(ctx, headlineLine2, maxHeadlineW), padX, y);
  y += isStory ? 102 : 76;

  // --- 3. GIANT HERO % ROI / PROFIT / PIPS + BADGE ---
  let heroMainText: string;
  let heroBadgeLabel: string;
  if (hasRoi) {
    const r = metrics.returnPct as number;
    heroMainText = `${r > 0 ? '+' : ''}${formatNumberId(r, 2)}%`;
    heroBadgeLabel = 'ROI';
  } else if (showMonetary) {
    heroMainText = formatCardMoney(metrics.netMoney, currency, true);
    heroBadgeLabel = currency;
  } else {
    heroMainText = `${formatCardPips(metrics.netPips, 1)}`;
    heroBadgeLabel = 'PIPS';
  }

  const heroFontSize = isStory ? 128 : 104;
  ctx.font = `800 ${heroFontSize}px "Plus Jakarta Sans", sans-serif`;
  const maxHeroNumW = W - padX * 2 - 180;
  let actualFontSize = heroFontSize;
  while (actualFontSize > 66 && ctx.measureText(heroMainText).width > maxHeroNumW) {
    actualFontSize -= 6;
    ctx.font = `800 ${actualFontSize}px "Plus Jakarta Sans", sans-serif`;
  }
  ctx.fillStyle = heroColor;
  ctx.textBaseline = 'alphabetic';
  const heroBaselineY = y + actualFontSize * 0.88;
  ctx.fillText(heroMainText, padX, heroBaselineY);

  // Solid compact badge beside giant percentage (exact reference aesthetic!)
  const heroTextW = ctx.measureText(heroMainText).width;
  const badgeFontSize = isStory ? 34 : 28;
  ctx.font = `800 ${badgeFontSize}px "Plus Jakarta Sans", sans-serif`;
  const badgeTextW = ctx.measureText(heroBadgeLabel).width;
  const badgePadX = isStory ? 26 : 20;
  const badgeW = badgeTextW + badgePadX * 2;
  const badgeH = isStory ? 60 : 50;
  const badgeX = Math.min(padX + heroTextW + 26, W - padX - badgeW);
  const badgeY = heroBaselineY - badgeH + (isStory ? 2 : 0);

  drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 14);
  ctx.fillStyle = heroColor;
  ctx.fill();

  ctx.fillStyle = heroBadgeTextColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(heroBadgeLabel, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1);

  y = heroBaselineY + (isStory ? 62 : 42);

  // --- 4. CLEAN KEY-VALUE STATS BLOCK (matching reference's BTCUSDT / Entry / Current grid) ---
  const labelColW = 310;
  const valueX = padX + labelColW;
  const rowGap = isStory ? 60 : 44;

  const hasBalance =
    !input.hideMonetary &&
    typeof input.accountBalance === 'number' &&
    Number.isFinite(input.accountBalance) &&
    input.accountBalance > 0;

  const statsRows: Array<{ label: string; value: string; valueColor?: string }> = [];

  if (hasBalance) {
    const balanceText = `${formatCardMoney(input.accountBalance as number, currency, false)} ${currency}`;
    statsRows.push({
      label: 'Total Saldo',
      value: balanceText,
    });
  } else if (input.hideMonetary) {
    statsRows.push({
      label: 'Total Saldo',
      value: '•••••••',
      valueColor: palette.subText,
    });
  }

  if (showMonetary) {
    statsRows.push({
      label: input.period === 'today' ? 'Profit Hari Ini' : 'Total Profit',
      value: `${formatCardMoney(metrics.netMoney, currency, true)} (${formatCardPips(metrics.netPips, 1)}p)`,
      valueColor: metrics.netMoney >= 0 ? palette.profit : palette.loss,
    });
  } else {
    statsRows.push({
      label: input.period === 'today' ? 'Pips Hari Ini' : 'Total Pips',
      value: `${formatCardPips(metrics.netPips, 1)} pips`,
      valueColor: metrics.netPips >= 0 ? palette.profit : palette.loss,
    });
  }

  const pairLabel = input.primarySymbol || 'MT Live';
  const stratLabel =
    input.activeStrategyTags.length > 0 ? input.activeStrategyTags.join(' · ') : 'Auto-Trade';
  statsRows.push({
    label: pairLabel,
    value: stratLabel,
  });

  const wrText =
    metrics.wins + metrics.losses > 0
      ? `${formatNumberId(metrics.winRate, 1)}% (${metrics.wins}W / ${metrics.losses}L)`
      : '--';
  statsRows.push({
    label: 'Win Rate',
    value: wrText,
  });

  const tradeText =
    metrics.openTrades > 0
      ? `${metrics.totalTrades} (${metrics.closedTrades} closed · ${metrics.openTrades} open)`
      : `${metrics.totalTrades} transaksi`;
  statsRows.push({
    label: 'Total Order',
    value: tradeText,
  });

  const pfText = metrics.isProfitFactorInfinite
    ? '∞'
    : metrics.closedTrades > 0 && metrics.profitFactor !== null
      ? formatNumberId(metrics.profitFactor, 2)
      : '--';
  const ddText = showMonetary
    ? metrics.maxDrawdownMoney > 0
      ? `-${formatCardMoney(metrics.maxDrawdownMoney, currency, false)}`
      : formatCardMoney(0, currency, false)
    : metrics.maxDrawdownPips > 0
      ? `-${formatNumberId(metrics.maxDrawdownPips, 1)}p`
      : '0,0p';
  statsRows.push({
    label: 'PF / Max DD',
    value: `${pfText}  ·  ${ddText}`,
  });

  ctx.textBaseline = 'middle';
  statsRows.forEach((row, idx) => {
    const ry = y + idx * rowGap;
    if (idx > 0) {
      ctx.strokeStyle = palette.divider;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(padX, ry - rowGap / 2);
      ctx.lineTo(W - padX, ry - rowGap / 2);
      ctx.stroke();
    }

    ctx.textAlign = 'left';
    ctx.font = isStory
      ? '500 28px "Plus Jakarta Sans", sans-serif'
      : '500 23px "Plus Jakarta Sans", sans-serif';
    ctx.fillStyle = palette.label;
    ctx.fillText(fitText(ctx, row.label, labelColW - 20), padX, ry);

    ctx.textAlign = 'right';
    ctx.font = isStory
      ? '700 31px "JetBrains Mono", monospace'
      : '700 25px "JetBrains Mono", monospace';
    ctx.fillStyle = row.valueColor || palette.value;
    ctx.fillText(fitText(ctx, row.value, W - padX * 2 - labelColW + 24), W - padX, ry);
  });
  void valueX;

  // Real mini equity sparkline in the top-right opposite the headline (unobstructed!)
  if (hasTopSparkline) {
    const sparkH = isStory ? 74 : 58;
    const sparkX = W - padX - sparkW;
    const sparkY = isStory ? 112 : 74;
    drawMiniEquitySparkline(
      ctx,
      sparkX,
      sparkY,
      sparkW,
      sparkH,
      metrics.equitySeries,
      heroColor,
      heroIsPositive
        ? input.theme === 'obsidian'
          ? 'rgba(0, 230, 153, 0.22)'
          : 'rgba(5, 150, 105, 0.16)'
        : input.theme === 'obsidian'
          ? 'rgba(255, 77, 109, 0.2)'
          : 'rgba(225, 29, 72, 0.15)'
    );
  }

  const waveCenterY = isStory ? 1480 : 1052;
  const waveEdgeY = isStory ? 1560 : 1112;
  const waveApexY = waveEdgeY * 0.5 + (waveCenterY - (isStory ? 120 : 88)) * 0.5;
  const centerX = W * 0.5;

  // --- 5. FLOATING CANDLESTICKS, SPARKLES & FULL-BODY FLYING MASTERFX ROBOT ---
  const mascotDrawH = isStory ? 540 : 378;
  const hoverGapAboveArc = isStory ? 46 : 30;
  const mascotBottomY = waveApexY - hoverGapAboveArc;
  const mascotMidY = mascotBottomY - mascotDrawH * 0.52;

  // Balanced left & right candlesticks framing the flying robot symmetrically
  drawStylizedCandle(
    ctx,
    centerX - (isStory ? 335 : 315),
    mascotMidY + (isStory ? 28 : 22),
    isStory ? 30 : 24,
    isStory ? 102 : 76,
    isStory ? 40 : 30,
    isStory ? 36 : 26,
    palette.candleColor,
    palette.candleWick
  );
  drawStylizedCandle(
    ctx,
    centerX - (isStory ? 260 : 238),
    mascotMidY - (isStory ? 145 : 105),
    isStory ? 24 : 20,
    isStory ? 68 : 50,
    isStory ? 42 : 30,
    isStory ? 46 : 34,
    palette.candleColor,
    palette.candleWick
  );
  drawStylizedCandle(
    ctx,
    centerX + (isStory ? 335 : 315),
    mascotMidY + (isStory ? 38 : 26),
    isStory ? 30 : 24,
    isStory ? 94 : 70,
    isStory ? 38 : 28,
    isStory ? 32 : 24,
    palette.candleColor,
    palette.candleWick
  );

  // Subtle four-point sparkle stars symmetrically around the flight zone
  drawFourPointStar(ctx, centerX - (isStory ? 195 : 170), mascotBottomY - mascotDrawH - (isStory ? 10 : 6), 12, 3.5, palette.candleColor);
  drawFourPointStar(ctx, centerX + (isStory ? 195 : 170), mascotBottomY - mascotDrawH - (isStory ? 10 : 6), 12, 3.5, palette.sparkColor);
  drawFourPointStar(ctx, centerX + (isStory ? 380 : 350), mascotMidY - (isStory ? 120 : 88), 11, 3, palette.candleColor);
  drawFourPointStar(ctx, centerX - (isStory ? 380 : 350), mascotMidY - (isStory ? 115 : 85), 9, 2.5, palette.sparkColor);

  // Soft hover thruster glow & ground shadow right below the boots (sells mid-air flight!)
  const shadowY = waveApexY - (isStory ? 14 : 10);
  const shadowRx = isStory ? 108 : 78;
  const shadowRy = isStory ? 13 : 9;
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(centerX, shadowY, shadowRx, shadowRy, 0, 0, Math.PI * 2);
  const shadowGrad = ctx.createRadialGradient(centerX, shadowY, 4, centerX, shadowY, shadowRx);
  if (input.theme === 'obsidian') {
    shadowGrad.addColorStop(0, 'rgba(251, 146, 60, 0.34)');
    shadowGrad.addColorStop(0.55, 'rgba(0, 230, 153, 0.12)');
    shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  } else {
    shadowGrad.addColorStop(0, 'rgba(17, 18, 26, 0.16)');
    shadowGrad.addColorStop(0.6, 'rgba(234, 88, 12, 0.09)');
    shadowGrad.addColorStop(1, 'rgba(17, 18, 26, 0)');
  }
  ctx.fillStyle = shadowGrad;
  ctx.fill();
  ctx.restore();

  // Draw the full-body flying MasterFX Robot Mascot dead-center above the horizon arc
  const mascotCenterX = centerX;
  if (mascotImage && mascotImage.naturalWidth > 0) {
    const aspect = mascotImage.naturalWidth / mascotImage.naturalHeight;
    const drawW = mascotDrawH * aspect;
    ctx.drawImage(
      mascotImage,
      mascotCenterX - drawW / 2,
      mascotBottomY - mascotDrawH,
      drawW,
      mascotDrawH
    );
  } else {
    // Clean vector helmet fallback if mascot fails to load
    const r = isStory ? 120 : 88;
    ctx.save();
    ctx.beginPath();
    ctx.arc(mascotCenterX, mascotBottomY - r * 1.1, r, 0, Math.PI * 2);
    ctx.fillStyle = '#f8f5ef';
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#1f2430';
    ctx.stroke();

    drawRoundedRect(
      ctx,
      mascotCenterX - r * 0.65,
      mascotBottomY - r * 1.45,
      r * 1.3,
      r * 0.8,
      r * 0.28
    );
    ctx.fillStyle = '#1f2430';
    ctx.fill();
    ctx.restore();
  }

  // Golden star badge floating cleanly near the robot's upper right (clear of helmet & hand)
  drawProfitStarBadge(
    ctx,
    mascotCenterX + (isStory ? 268 : 202),
    mascotBottomY - mascotDrawH * (isStory ? 0.72 : 0.74),
    isStory ? 66 : 48,
    heroIsPositive,
    palette.accent,
    heroIsPositive ? '$' : '!'
  );

  // --- 6. SWEEPING CURVED WHITE FOOTER WAVE ---
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(0, waveEdgeY);
  ctx.quadraticCurveTo(W * 0.5, waveCenterY - (isStory ? 120 : 88), W, waveEdgeY);
  ctx.lineTo(W, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fillStyle = palette.footerBg;
  ctx.fill();
  ctx.restore();

  // --- 7. WHITE FOOTER BRANDING + REAL QR CODE ---
  const footerCenterY = isStory ? waveEdgeY + (H - waveEdgeY) * 0.54 : waveEdgeY + (H - waveEdgeY) * 0.52;
  const logoBoxSize = isStory ? 128 : 100;
  const logoX = padX;
  const logoY = footerCenterY - logoBoxSize / 2;

  drawRoundedRect(ctx, logoX, logoY, logoBoxSize, logoBoxSize, isStory ? 28 : 22);
  ctx.fillStyle = '#f4f6f8';
  ctx.fill();
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  if (logoImage && logoImage.naturalWidth > 0) {
    const innerPad = 12;
    const drawW = logoBoxSize - innerPad * 2;
    const drawH = (logoImage.naturalHeight / logoImage.naturalWidth) * drawW;
    ctx.drawImage(
      logoImage,
      logoX + innerPad,
      logoY + (logoBoxSize - drawH) / 2,
      drawW,
      drawH
    );
  } else {
    ctx.font = `900 ${Math.round(logoBoxSize * 0.34)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('MFX', logoX + logoBoxSize / 2, logoY + logoBoxSize / 2 + 2);
  }

  // Brand name, description, and timestamp
  const brandTextX = logoX + logoBoxSize + 30;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = isStory
    ? '800 44px "Plus Jakarta Sans", sans-serif'
    : '800 36px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = palette.footerTitle;
  ctx.fillText('MasterFX', brandTextX, logoY + (isStory ? 2 : -4));

  ctx.font = isStory
    ? '500 22px "Plus Jakarta Sans", sans-serif'
    : '500 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = palette.footerSub;
  const subLine1 = input.isVpsActive
    ? 'Robot AI Trading VPS 24/7'
    : 'Platform AI Robot Trading &';
  const subLine2 = input.isVpsActive
    ? 'Analisis SMC Institusi'
    : 'Smart Money Concepts (SMC)';
  ctx.fillText(subLine1, brandTextX, logoY + (isStory ? 56 : 42));
  ctx.fillText(subLine2, brandTextX, logoY + (isStory ? 84 : 65));

  ctx.font = isStory
    ? '500 19px "JetBrains Mono", monospace'
    : '500 16px "JetBrains Mono", monospace';
  ctx.fillStyle = palette.footerTime;
  const metaFoot = [
    formatTimestampFull(nowDate),
    input.platformLabel ? input.platformLabel.toUpperCase() : '',
  ]
    .filter(Boolean)
    .join(' · ');
  ctx.fillText(metaFoot, brandTextX, logoY + (isStory ? 116 : 92));

  // Real scannable QR code on the bottom right
  const qrSize = isStory ? 156 : 124;
  const qrX = W - padX - qrSize;
  const qrY = footerCenterY - qrSize / 2 - (isStory ? 14 : 10);
  drawQrCode(ctx, 'https://masterfx.web.id', qrX, qrY, qrSize, palette.qrFg, palette.footerBg);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = isStory
    ? '700 20px "JetBrains Mono", monospace'
    : '700 16px "JetBrains Mono", monospace';
  ctx.fillStyle = palette.footerSub;
  ctx.fillText('masterfx.web.id', qrX + qrSize / 2, qrY + qrSize + 8);

  return canvas;
}

export function getRobotPerformanceFilename(
  symbol: string,
  period: PerformanceCardPeriod,
  format: PerformanceCardFormat
): string {
  const safeSym = String(symbol || 'ROBOT').replace(/[^a-zA-Z0-9_-]/g, '');
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(
    d.getDate()
  ).padStart(2, '0')}`;
  return `MasterFX_Robot_${safeSym}_${period}_${format}_${ymd}.png`;
}
