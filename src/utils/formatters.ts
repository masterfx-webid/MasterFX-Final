import {
  getActiveBrokerSymbolSpec,
  getBrokerUnitInfo,
} from './brokerUnitMath';

export function formatPrice(price: number | null | undefined, decimals: number = 2): string {
  if (price === undefined || price === null) return '0,00';
  const num = typeof price === 'number' ? price : Number(price);
  if (isNaN(num)) return '0,00';
  
  const safeDecimals = typeof decimals === 'number' && !isNaN(decimals) && decimals >= 0 ? Math.min(Math.floor(decimals), 10) : 2;

  // Format with dot for thousands and comma for decimal like screenshot: 4.401,225
  const parts = num.toFixed(safeDecimals).split('.');
  const intPart = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const decPart = parts[1];
  
  return decPart !== undefined ? `${intPart},${decPart}` : intPart;
}

// Cache for IANA timezone offsets
const tzOffsetCache = new Map<string, number>();

/**
 * Calculates the exact timezone offset in seconds relative to UTC for a given timestamp.
 * Defaults to Asia/Jakarta (WIB: UTC+7 = 25,200s).
 */
export function getTimezoneOffsetSeconds(timestampSec: number = Math.floor(Date.now() / 1000), timeZone: string = 'Asia/Jakarta'): number {
  const tz = timeZone || 'Asia/Jakarta';
  if (tz === 'Asia/Jakarta' || tz === 'WIB') return 7 * 3600; // UTC+7 (WIB)
  if (tz === 'UTC' || tz === 'GMT') return 0; // UTC+0
  if (tz === 'Asia/Makassar' || tz === 'WITA' || tz === 'Asia/Singapore' || tz === 'SGT') return 8 * 3600; // UTC+8
  if (tz === 'Asia/Jayapura' || tz === 'WIT' || tz === 'Asia/Tokyo' || tz === 'JST') return 9 * 3600; // UTC+9

  // For arbitrary or daylight-saving timezones (America/New_York, Europe/London, etc.):
  const blockHour = Math.floor((timestampSec || Math.floor(Date.now() / 1000)) / 43200);
  const cacheKey = `${tz}_${blockHour}`;
  if (tzOffsetCache.has(cacheKey)) {
    return tzOffsetCache.get(cacheKey)!;
  }

  try {
    const date = new Date((timestampSec || Math.floor(Date.now() / 1000)) * 1000);
    const utcDate = new Date(date.toLocaleString('en-US', { timeZone: 'UTC' }));
    const tzDate = new Date(date.toLocaleString('en-US', { timeZone: tz }));
    const diffSec = Math.round((tzDate.getTime() - utcDate.getTime()) / 1000);
    tzOffsetCache.set(cacheKey, diffSec);
    return diffSec;
  } catch {
    return 7 * 3600; // Safe fallback to Jakarta UTC+7
  }
}

export function formatTimeAxis(timestamp: number, granularity: number, timezone: string = 'Asia/Jakarta'): string {
  if (typeof timestamp !== 'number' || isNaN(timestamp)) return '';
  const offset = getTimezoneOffsetSeconds(timestamp, timezone);
  const date = new Date((timestamp + offset) * 1000);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agst', 'Sep', 'Okt', 'Nov', 'Des'];
  
  if (granularity < 60) {
    // Ultra-fast seconds timeframes (1s - 30s) -> HH:mm:ss
    const hours = date.getUTCHours().toString().padStart(2, '0');
    const minutes = date.getUTCMinutes().toString().padStart(2, '0');
    const seconds = date.getUTCSeconds().toString().padStart(2, '0');
    return `${hours}:${minutes}:${seconds}`;
  } else if (granularity < 86400) {
    // Intraday (1m to 8h) -> HH:mm (e.g., 10:00, 11:00, 12:00, 13:00)
    const hours = date.getUTCHours().toString().padStart(2, '0');
    const minutes = date.getUTCMinutes().toString().padStart(2, '0');
    
    // If granularity is 1h, 2h, 4h, 8h and midnight (00:00), show date
    if (granularity >= 3600 && hours === '00' && minutes === '00') {
      const day = date.getUTCDate();
      const month = months[date.getUTCMonth()];
      return `${day} ${month}`;
    }
    
    return `${hours}:${minutes}`;
  } else {
    // Daily -> DD MMM
    const day = date.getUTCDate();
    const month = months[date.getUTCMonth()];
    return `${day} ${month}`;
  }
}

// Tick mark formatter for lightweight-charts time scale
export function formatTickMark(
  timestamp: number,
  tickMarkType: number,
  timezone: string = 'Asia/Jakarta',
  granularity: number = 60
): string {
  if (typeof timestamp !== 'number' || isNaN(timestamp)) return '';
  const offset = getTimezoneOffsetSeconds(timestamp, timezone);
  const date = new Date((timestamp + offset) * 1000);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agst', 'Sep', 'Okt', 'Nov', 'Des'];

  const year = date.getUTCFullYear();
  const month = months[date.getUTCMonth()];
  const day = date.getUTCDate();
  const hours = date.getUTCHours().toString().padStart(2, '0');
  const minutes = date.getUTCMinutes().toString().padStart(2, '0');
  const seconds = date.getUTCSeconds().toString().padStart(2, '0');

  // TickMarkType:
  // 0: Year, 1: Month, 2: DayOfMonth, 3: Time, 4: TimeWithSeconds
  switch (tickMarkType) {
    case 0:
      return `${year}`;
    case 1:
      return `${month} '${year.toString().slice(-2)}`;
    case 2:
      return `${day} ${month}`;
    case 3:
      if (granularity < 60) {
        return `${hours}:${minutes}:${seconds}`;
      }
      if (hours === '00' && minutes === '00' && granularity >= 3600) {
        return `${day} ${month}`;
      }
      return `${hours}:${minutes}`;
    case 4:
      return `${hours}:${minutes}:${seconds}`;
    default:
      if (granularity < 60) {
        return `${hours}:${minutes}:${seconds}`;
      }
      if (granularity < 86400) {
        return `${hours}:${minutes}`;
      }
      return `${day} ${month}`;
  }
}

// Crosshair Date-Time format matching standard: "Rab 2 Sep '26  14:01" or with seconds
export function formatCrosshairDateTime(
  timestamp: number,
  timezone: string = 'Asia/Jakarta',
  showSeconds: boolean = false
): string {
  if (typeof timestamp !== 'number' || isNaN(timestamp)) return '';
  const offset = getTimezoneOffsetSeconds(timestamp, timezone);
  const date = new Date((timestamp + offset) * 1000);
  const days = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agst', 'Sep', 'Okt', 'Nov', 'Des'];
  
  const dayName = days[date.getUTCDay()];
  const dayNum = date.getUTCDate();
  const monthName = months[date.getUTCMonth()];
  const yearShort = date.getUTCFullYear().toString().slice(-2);
  const hours = date.getUTCHours().toString().padStart(2, '0');
  const minutes = date.getUTCMinutes().toString().padStart(2, '0');
  const seconds = date.getUTCSeconds().toString().padStart(2, '0');

  const secStr = showSeconds ? `:${seconds}` : '';
  return `${dayName} ${dayNum} ${monthName} '${yearShort}  ${hours}:${minutes}${secStr}`;
}

export function formatFullDateTime(timestamp: number, timezone: string = 'Asia/Jakarta'): string {
  if (typeof timestamp !== 'number' || isNaN(timestamp)) return '';
  const offset = getTimezoneOffsetSeconds(timestamp, timezone);
  const date = new Date((timestamp + offset) * 1000);
  const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  
  const year = date.getUTCFullYear();
  const month = months[date.getUTCMonth()];
  const day = date.getUTCDate().toString().padStart(2, '0');
  const hours = date.getUTCHours().toString().padStart(2, '0');
  const minutes = date.getUTCMinutes().toString().padStart(2, '0');
  const seconds = date.getUTCSeconds().toString().padStart(2, '0');
  return `${day} ${month} ${year} ${hours}:${minutes}:${seconds}`;
}

export function formatCountdown(secondsRemaining: number): string {
  if (secondsRemaining <= 0 || isNaN(secondsRemaining)) return '00:00';
  const totalSec = Math.max(0, Math.floor(secondsRemaining));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (days > 0) {
    return `${days}d ${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}`;
  }
  if (hours > 0) {
    return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

export function hexToRgba(hex: string, alpha: number = 1): string {
  if (!hex || typeof hex !== 'string') return `rgba(20, 20, 19, ${alpha})`;
  
  let cleanHex = hex.trim().replace('#', '');
  if (cleanHex.length === 3) {
    cleanHex = cleanHex.split('').map((char) => char + char).join('');
  }
  
  if (cleanHex.length === 6) {
    const r = parseInt(cleanHex.substring(0, 2), 16);
    const g = parseInt(cleanHex.substring(2, 4), 16);
    const b = parseInt(cleanHex.substring(4, 6), 16);
    if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
  }
  
  if (hex.startsWith('rgb')) {
    return hex;
  }
  
  return `rgba(20, 20, 19, ${alpha})`;
}

export interface PipUnitInfo {
  pipSize: number;
  pipMultiplier: number;
  pointSize: number;
  pointMultiplier: number;
  pipLabel: 'pips' | 'pts';
  pointLabel: string;
  pipDecimals: number;
}

/**
 * Resolve pip/point unit strictly from the connected broker symbol specification
 * (digits, point, tickSize) via mrpc.pro, with zero hardcoded symbol-name tables.
 */
export function resolveBrokerPipUnitInfo(
  decimals: number = 2,
  symbolCodeOrId?: string,
  explicit?: { point?: number; tickSize?: number; pipSize?: number; category?: string; referencePrice?: number }
): PipUnitInfo {
  const brokerSpec = symbolCodeOrId ? getActiveBrokerSymbolSpec(symbolCodeOrId) : undefined;
  const info = getBrokerUnitInfo({
    symbol: brokerSpec?.symbol || symbolCodeOrId,
    brokerSymbol: brokerSpec?.symbol || symbolCodeOrId,
    category: explicit?.category ?? brokerSpec?.category,
    digits: brokerSpec?.digits ?? decimals,
    point: explicit?.point ?? brokerSpec?.point,
    tickSize: explicit?.tickSize ?? brokerSpec?.tickSize,
    referencePrice: explicit?.referencePrice ?? brokerSpec?.referencePrice ?? brokerSpec?.bid ?? brokerSpec?.ask,
  });
  return {
    pipSize: info.pipSize,
    pipMultiplier: info.pipMultiplier,
    pointSize: info.pointSize,
    pointMultiplier: info.pointMultiplier,
    pipLabel: info.pipLabel,
    pointLabel: info.pointLabel,
    pipDecimals: info.pipDecimals,
  };
}

/**
 * Format pip difference with sign and appropriate precision using broker symbol specs.
 * e.g. formatPipDifference(0.00245, 5, 'EURUSDm') -> "+24,5 pips"
 */
export function formatPipDifference(
  priceDifference: number,
  decimals: number = 2,
  symbolCodeOrId?: string,
  category?: string,
  options?: {
    showSign?: boolean;
    showUnit?: boolean;
    referencePrice?: number;
    point?: number;
    tickSize?: number;
    pipSize?: number;
  }
): string {
  const pipInfo = resolveBrokerPipUnitInfo(decimals, symbolCodeOrId, {
    point: options?.point,
    tickSize: options?.tickSize,
    category,
    referencePrice: options?.referencePrice,
  });
  const pips = priceDifference * pipInfo.pipMultiplier;
  const roundedPips = Math.round(pips * 10) / 10;

  const sign = options?.showSign !== false && roundedPips > 0 ? '+' : '';
  const numStr = formatPrice(roundedPips, pipInfo.pipDecimals);
  const unit = options?.showUnit !== false ? ` ${pipInfo.pipLabel}` : '';

  return `${sign}${numStr}${unit}`;
}

/**
 * Calculate precise numerical pips between two prices using broker symbol specs.
 */
export function calculatePipDistance(
  priceA: number,
  priceB: number,
  decimals: number = 2,
  symbolCodeOrId?: string,
  category?: string,
  referencePrice?: number,
  explicit?: { point?: number; tickSize?: number; pipSize?: number; category?: string; referencePrice?: number }
): { pips: number; formatted: string; label: string } {
  const pipInfo = resolveBrokerPipUnitInfo(decimals, symbolCodeOrId, {
    point: explicit?.point,
    tickSize: explicit?.tickSize,
    category: explicit?.category ?? category,
    referencePrice: explicit?.referencePrice ?? referencePrice ?? Math.max(priceA || 0, priceB || 0),
  });
  const diff = Math.abs(priceA - priceB);
  const pips = Math.round(diff * pipInfo.pipMultiplier * 10) / 10;
  return {
    pips,
    formatted: `${formatPrice(pips, pipInfo.pipDecimals)} ${pipInfo.pipLabel}`,
    label: pipInfo.pipLabel,
  };
}

/**
 * Format timestamp into full Indonesian date and time:
 * e.g. "Update: Senin 12 April 2020 13:00" or "Update: Kamis 15 Oktober 2026 10:25 WIB"
 */
export function formatIndonesianFullDateTime(timestamp?: number | Date | string | null, includeWib: boolean = true): string {
  if (!timestamp) return 'Update: Baru Saja';
  const date = typeof timestamp === 'number' ? new Date(timestamp) : typeof timestamp === 'string' ? new Date(timestamp) : timestamp;
  if (isNaN(date.getTime())) return 'Update: Baru Saja';

  const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const MONTHS = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  try {
    const parts = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);

    let weekday = '';
    let day = '';
    let month = '';
    let year = '';
    let hour = '';
    let minute = '';

    for (const p of parts) {
      if (p.type === 'weekday') weekday = p.value;
      else if (p.type === 'day') day = p.value;
      else if (p.type === 'month') month = p.value;
      else if (p.type === 'year') year = p.value;
      else if (p.type === 'hour') hour = p.value;
      else if (p.type === 'minute') minute = p.value;
    }

    const capWeekday = weekday.charAt(0).toUpperCase() + weekday.slice(1);
    const capMonth = month.charAt(0).toUpperCase() + month.slice(1);

    return `Update: ${capWeekday} ${day} ${capMonth} ${year} ${hour}:${minute}${includeWib ? ' WIB' : ''}`;
  } catch {
    const dayName = DAYS[date.getDay()];
    const day = date.getDate();
    const monthName = MONTHS[date.getMonth()];
    const year = date.getFullYear();
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    return `Update: ${dayName} ${day} ${monthName} ${year} ${hours}:${minutes}${includeWib ? ' WIB' : ''}`;
  }
}

/**
 * Sanitizes macro and event descriptions, stripping unicode escape remnants (\u003ci>, \u003c/i>, etc.),
 * unparsed HTML tags (<i>, </i>, <b>, <span>, etc.), unwanted markdown artifacts, and aberrant punctuation spacing.
 */
export function cleanMacroDescription(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  let text = raw;

  // 1. Decode Unicode escapes multiple passes (e.g., \\u003c, \u003c, u003c, %3C, etc.)
  text = text
    .replace(/\\+u003c/gi, '<')
    .replace(/\\+u003e/gi, '>')
    .replace(/\\+u0026/gi, '&')
    .replace(/\\+u0022/gi, '"')
    .replace(/\\+u0027/gi, "'")
    .replace(/\\+u00a0/gi, ' ')
    .replace(/(?:\\)?u003c/gi, '<')
    .replace(/(?:\\)?u003e/gi, '>');

  // 2. Decode standard HTML entities
  text = text
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');

  // 3. Strip all HTML tags like <i>, </i>, <b>, </b>, <span>, etc.
  text = text.replace(/<\/?[a-zA-Z0-9]+(?:\s+[^>]*)?>/gi, '');
  text = text.replace(/<[^>]*>/g, '');

  // 4. Remove leftover markdown fences / headers
  text = text
    .replace(/```[a-zA-Z]*\n?/g, '')
    .replace(/```/g, '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/#{1,6}/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/`/g, '');

  // 5. Fix punctuation spacing (e.g. "safe haven ," -> "safe haven,")
  text = text.replace(/\s+([.,;:!?])/g, '$1');

  // 6. Clean doubled spaces & leading/trailing whitespace
  text = text
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return text;
}

/**
 * Detects if a given CSS color (hex, rgb, rgba, or named) is light (luminance > 0.55).
 * Used for dynamic high-contrast text and border rendering on chart badges and axis channels.
 */
export function isColorLight(colorStr?: string): boolean {
  if (!colorStr) return false;
  const str = colorStr.trim().toLowerCase();
  if (str === 'transparent') return false;
  if (str === '#ffffff' || str === '#ffffff' || str === '#f0f3fa') return true;
  if (str === 'black' || str === '#000' || str === '#000000') return false;

  if (str.startsWith('rgba') || str.startsWith('rgb')) {
    const parts = str.match(/[\d.]+/g);
    if (parts && parts.length >= 3) {
      const r = parseFloat(parts[0]);
      const g = parseFloat(parts[1]);
      const b = parseFloat(parts[2]);
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      return lum > 0.55;
    }
  }

  if (str.startsWith('#')) {
    let hex = str.slice(1);
    if (hex.length === 3) {
      hex = hex.split('').map((c) => c + c).join('');
    }
    if (hex.length >= 6) {
      const r = parseInt(hex.substring(0, 2), 16) || 0;
      const g = parseInt(hex.substring(2, 4), 16) || 0;
      const b = parseInt(hex.substring(4, 6), 16) || 0;
      const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
      return lum > 0.55;
    }
  }

  return false;
}


