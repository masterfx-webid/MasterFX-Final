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

const CRYPTO_BASE_TYPICAL_PRICES: Record<string, number> = {
  '1INCH': 0.25,
  AAVE: 173,
  ADA: 0.45,
  ALGO: 0.2,
  ANKR: 0.015,
  API3: 1.2,
  APT: 6.0,
  ARB: 0.5,
  AR: 15.0,
  ATOM: 5.0,
  AVAX: 18.0,
  AXS: 4.5,
  BAT: 0.18,
  BCH: 450,
  BNB: 600,
  BONK: 0.000018,
  CAKE: 2.0,
  CELO: 0.5,
  CHZ: 0.06,
  COMP: 42,
  CRV: 0.45,
  DASH: 25,
  DOGE: 0.16,
  DOT: 4.5,
  DYDX: 1.2,
  ENJ: 0.12,
  ENS: 6.3,
  ETC: 8.3,
  FIL: 3.0,
  GALA: 0.02,
  GMX: 8.5,
  HBAR: 0.14,
  HT: 0.5,
  HYPE: 37,
  IOST: 0.005,
  JASMY: 0.02,
  KSM: 5.0,
  LINK: 14.0,
  LTC: 80,
  MANA: 0.28,
  MATIC: 0.35,
  NEAR: 3.5,
  ONE: 0.015,
  PEPE: 0.000009,
  QNT: 85,
  ROSE: 0.05,
  SHIB: 0.000014,
  SNX: 1.5,
  SOL: 130,
  SUI: 2.5,
  TAO: 350,
  THETA: 1.0,
  UNI: 7.5,
  VET: 0.025,
  XLM: 0.25,
  XRP: 1.4,
  XTZ: 0.7,
  YFI: 6000,
  ZEC: 1200,
  ZIL: 0.015,
};

function extractCryptoBase(code: string): string | null {
  for (const suffix of ['USDT', 'USDC', 'USD', 'BTC', 'KRW', 'THB', 'XAG', 'XAU']) {
    if (code.length > suffix.length && code.endsWith(suffix)) {
      const candidate = code.slice(0, -suffix.length);
      if (candidate === 'BTC' || candidate === 'ETH' || candidate in CRYPTO_BASE_TYPICAL_PRICES) {
        return candidate;
      }
    }
  }
  return null;
}

/**
 * Standardized institutional / BiQuote.io pip & point calculation unit per pair
 */
export function getSymbolPipInfo(
  decimals: number = 2,
  symbolCodeOrId?: string,
  category?: string,
  referencePrice?: number
): PipUnitInfo {
  const rawClean = (symbolCodeOrId || '')
    .replace(/^bq_broker_/i, '')
    .replace(/^bq_/i, '')
    .replace(/^broker_/i, '')
    .toUpperCase()
    .trim();
  const code = rawClean
    .replace(/[._#+-](PRO|RAW|ECN|STD|CENT|MINI|MICRO|FX|CASH|SPOT|CFD|PR|PM|VIP|STD2|M|C|I|R|E|S|Z|B|A|P|K|X|H)$/i, '')
    .replace(/^([A-Z]{6})(?:M|C|I|R|E|S|Z|B|K|P|X|H|PRO|ECN|RAW|CENT|STD|MINI|MICRO)$/, '$1')
    .replace(/^([A-Z0-9]{4,9})(M|C|I|R|E|P)$/, '$1');
  const cat = (category || '').toLowerCase();
  const refPx =
    typeof referencePrice === 'number' && Number.isFinite(referencePrice) && referencePrice > 0
      ? referencePrice
      : undefined;

  // 1. Precious Metals (XAU, XAUT, PAXG, XAG, XPT, XPD) & Industrial Metals (XCU, XNI, XAL, XPB, XZN)
  if (
    code.startsWith('XAU') ||
    code.startsWith('XAUT') ||
    code.startsWith('PAXG') ||
    code.includes('GOLD')
  ) {
    if (code === 'XAUJPY') {
      return {
        pipSize: 1.0,
        pipMultiplier: 1,
        pointSize: 0.1,
        pointMultiplier: 10,
        pipLabel: 'pips',
        pointLabel: 'pts',
        pipDecimals: 1,
      };
    }
    return {
      pipSize: 0.1,
      pipMultiplier: 10,
      pointSize: 0.01,
      pointMultiplier: 100,
      pipLabel: 'pips',
      pointLabel: 'pts',
      pipDecimals: 1,
    };
  }

  if (code.startsWith('XAG') || code.includes('SILVER')) {
    if (code === 'XAGJPY') {
      return {
        pipSize: 1.0,
        pipMultiplier: 1,
        pointSize: 0.1,
        pointMultiplier: 10,
        pipLabel: 'pips',
        pointLabel: 'pts',
        pipDecimals: 1,
      };
    }
    return {
      pipSize: 0.01,
      pipMultiplier: 100,
      pointSize: 0.001,
      pointMultiplier: 1000,
      pipLabel: 'pips',
      pointLabel: 'pts',
      pipDecimals: 1,
    };
  }

  if (
    code.startsWith('XPT') ||
    code.startsWith('XPD') ||
    code === 'XCUUSD' ||
    code === 'XNIUSD' ||
    code === 'XALUSD' ||
    code === 'XPBUSD' ||
    code === 'XZNUSD'
  ) {
    return {
      pipSize: 0.1,
      pipMultiplier: 10,
      pointSize: 0.01,
      pointMultiplier: 100,
      pipLabel: 'pips',
      pointLabel: 'pts',
      pipDecimals: 1,
    };
  }

  // 2. Energies (Oil: 0.01; Natural Gas & Copper Futures: 0.001)
  if (code.includes('OIL') || code === 'CLUSDT' || code === 'BZUSDT') {
    return {
      pipSize: 0.01,
      pipMultiplier: 100,
      pointSize: 0.001,
      pointMultiplier: 1000,
      pipLabel: 'pips',
      pointLabel: 'pts',
      pipDecimals: 1,
    };
  }

  if (
    code.includes('GAS') ||
    code === 'XNGUSD' ||
    code === 'NGAS' ||
    code === 'COPPERUSDT'
  ) {
    return {
      pipSize: 0.001,
      pipMultiplier: 1000,
      pointSize: 0.0001,
      pointMultiplier: 10000,
      pipLabel: 'pips',
      pointLabel: 'pts',
      pipDecimals: 1,
    };
  }

  // 3. Dollar Index & Volatility Indices (DXY, USDINDEX, VIX) -> 0.01
  if (code === 'DXY' || code === 'USDINDEX' || code === 'VIX') {
    return {
      pipSize: 0.01,
      pipMultiplier: 100,
      pointSize: 0.001,
      pointMultiplier: 1000,
      pipLabel: 'pts',
      pointLabel: 'pts',
      pipDecimals: 1,
    };
  }

  // 4. Stock Indices (USTEC, US30, US500, DE30, GER40, UK100, JP225, HK50, AUS200, etc.) -> 1.0 pt
  if (
    cat === 'indices' ||
    code.startsWith('USTEC') ||
    code.startsWith('US30') ||
    code.startsWith('US500') ||
    code === 'US2000' ||
    code === 'NAS100' ||
    code === 'SPX500' ||
    code === 'DE30' ||
    code === 'GER40' ||
    code === 'UK100' ||
    code === 'JP225' ||
    code === 'JPN225' ||
    code === 'AUS200' ||
    code === 'FR40' ||
    code === 'FRA40' ||
    code === 'HK50' ||
    code === 'HSTECH' ||
    code === 'STOXX50' ||
    code === 'ESTX50' ||
    code === 'NETH25' ||
    code === 'SWI20' ||
    code === 'TAIEX' ||
    code === 'CHINA50' ||
    code === 'CHINA_H' ||
    code.includes('NDX') ||
    code.includes('SPX') ||
    code.includes('DOW') ||
    code.includes('DAX')
  ) {
    return {
      pipSize: 1.0,
      pipMultiplier: 1,
      pointSize: 0.1,
      pointMultiplier: 10,
      pipLabel: 'pts',
      pointLabel: 'pts',
      pipDecimals: 1,
    };
  }

  // 5. Crypto Pairs (BiQuote MT5 24/7 across 0..8 decimals, including mislabeled tokens)
  const detectedCryptoBase = extractCryptoBase(code);
  if (
    cat === 'crypto' ||
    detectedCryptoBase !== null ||
    code.endsWith('USDT') ||
    code.endsWith('USDC') ||
    code.startsWith('BTC') ||
    code.startsWith('ETH')
  ) {
    if (code === 'BTCXAU') {
      return {
        pipSize: 0.01,
        pipMultiplier: 100,
        pointSize: 0.001,
        pointMultiplier: 1000,
        pipLabel: 'pts',
        pointLabel: 'pts',
        pipDecimals: 1,
      };
    }
    if (code === 'ETHBTC') {
      return {
        pipSize: 0.0001,
        pipMultiplier: 10000,
        pointSize: 0.00001,
        pointMultiplier: 100000,
        pipLabel: 'pts',
        pointLabel: 'pts',
        pipDecimals: 1,
      };
    }
    if (code.startsWith('BTC') || code.startsWith('ETH') || decimals === 0) {
      return {
        pipSize: 1.0,
        pipMultiplier: 1,
        pointSize: 0.1,
        pointMultiplier: 10,
        pipLabel: 'pts',
        pointLabel: 'pts',
        pipDecimals: 1,
      };
    }

    const effectivePx =
      refPx !== undefined && !(decimals === 5 && refPx === 100)
        ? refPx
        : detectedCryptoBase
          ? CRYPTO_BASE_TYPICAL_PRICES[detectedCryptoBase]
          : undefined;

    let cryptoPip = 0.01;
    if (decimals >= 8) {
      cryptoPip = 0.0000001;
    } else if (decimals === 7) {
      cryptoPip = 0.000001;
    } else if (decimals === 6) {
      cryptoPip = 0.00001;
    } else if (decimals === 5) {
      if (effectivePx !== undefined) {
        cryptoPip =
          effectivePx >= 1000
            ? 1.0
            : effectivePx >= 100
              ? 0.1
              : effectivePx >= 10
                ? 0.01
                : effectivePx >= 1
                  ? 0.001
                  : effectivePx >= 0.05
                    ? 0.0001
                    : 0.00001;
      } else {
        cryptoPip = 0.0001;
      }
    } else if (decimals === 4) {
      if (effectivePx !== undefined) {
        cryptoPip =
          effectivePx >= 100
            ? 0.1
            : effectivePx >= 10
              ? 0.01
              : effectivePx >= 1
                ? 0.001
                : 0.0001;
      } else {
        cryptoPip = 0.0001;
      }
    } else if (decimals === 3) {
      if (effectivePx !== undefined) {
        cryptoPip = effectivePx >= 100 ? 0.1 : effectivePx >= 10 ? 0.01 : 0.001;
      } else {
        cryptoPip = 0.001;
      }
    } else if (decimals === 2) {
      if (effectivePx !== undefined) {
        cryptoPip = effectivePx >= 1000 ? 1.0 : effectivePx >= 100 ? 0.1 : 0.01;
      } else {
        cryptoPip = 0.01;
      }
    } else if (decimals === 1) {
      cryptoPip = 0.1;
    }

    return {
      pipSize: cryptoPip,
      pipMultiplier: Math.round(1 / cryptoPip),
      pointSize: Number((cryptoPip / 10).toPrecision(10)),
      pointMultiplier: Math.round(10 / cryptoPip),
      pipLabel: 'pts',
      pointLabel: 'pts',
      pipDecimals: 1,
    };
  }

  // 6. Forex JPY Pairs (USDJPY, EURJPY, GBPJPY, AUDJPY, CADJPY, NZDJPY, CHFJPY, etc.)
  if (code.includes('JPY')) {
    return {
      pipSize: 0.01,
      pipMultiplier: 100,
      pointSize: 0.001,
      pointMultiplier: 1000,
      pipLabel: 'pips',
      pointLabel: 'pts',
      pipDecimals: 1,
    };
  }

  // 7. Forex High-Unit Exotic Quotes (>=1,000 per USD -> 1.0; 30..999 per USD -> 0.01)
  if (
    code.endsWith('IDR') ||
    code.endsWith('VND') ||
    code.endsWith('KRW') ||
    code.endsWith('COP') ||
    code.endsWith('ARS') ||
    code.endsWith('NGN') ||
    code.endsWith('IQD') ||
    code.endsWith('UZS') ||
    code.endsWith('LBP')
  ) {
    return {
      pipSize: 1.0,
      pipMultiplier: 1,
      pointSize: 0.1,
      pointMultiplier: 10,
      pipLabel: 'pips',
      pointLabel: 'pts',
      pipDecimals: 1,
    };
  }

  if (
    code.endsWith('HUF') ||
    code.endsWith('CLP') ||
    code.endsWith('ISK') ||
    code.endsWith('THB') ||
    code.endsWith('TWD') ||
    code.endsWith('AMD') ||
    code.endsWith('AOA') ||
    code.endsWith('BDT') ||
    code.endsWith('DZD') ||
    code.endsWith('INR') ||
    code.endsWith('KES') ||
    code.endsWith('KZT') ||
    code.endsWith('LKR') ||
    code.endsWith('NPR') ||
    code.endsWith('PKR') ||
    code.endsWith('SYP') ||
    code.endsWith('VUV') ||
    code.endsWith('XOF') ||
    code.endsWith('KGS') ||
    code.endsWith('RUB') ||
    code.endsWith('RUR')
  ) {
    return {
      pipSize: 0.01,
      pipMultiplier: 100,
      pointSize: 0.001,
      pointMultiplier: 1000,
      pipLabel: 'pips',
      pointLabel: 'pts',
      pipDecimals: 1,
    };
  }

  // 8. Standard Forex Major / Minor / Cross pairs (EURUSD, GBPUSD, AUDUSD, NZDUSD, USDCAD, USDCHF, EURGBP, etc.)
  if (decimals >= 4 || cat === 'forex') {
    return {
      pipSize: 0.0001,
      pipMultiplier: 10000,
      pointSize: 0.00001,
      pointMultiplier: 100000,
      pipLabel: 'pips',
      pointLabel: 'pts',
      pipDecimals: 1,
    };
  }

  if (decimals === 3) {
    return {
      pipSize: 0.01,
      pipMultiplier: 100,
      pointSize: 0.001,
      pointMultiplier: 1000,
      pipLabel: 'pips',
      pointLabel: 'pts',
      pipDecimals: 1,
    };
  }

  if (decimals === 2) {
    return {
      pipSize: 0.1,
      pipMultiplier: 10,
      pointSize: 0.01,
      pointMultiplier: 100,
      pipLabel: 'pips',
      pointLabel: 'pts',
      pipDecimals: 1,
    };
  }

  return {
    pipSize: 1.0,
    pipMultiplier: 1,
    pointSize: 0.1,
    pointMultiplier: 10,
    pipLabel: 'pts',
    pointLabel: 'pts',
    pipDecimals: 1,
  };
}

/**
 * Format pip difference with sign and appropriate precision
 * e.g. formatPipDifference(0.00245, 5, 'EURUSD') -> "+24,5 pips"
 */
export function formatPipDifference(
  priceDifference: number,
  decimals: number = 2,
  symbolCodeOrId?: string,
  category?: string,
  options?: { showSign?: boolean; showUnit?: boolean; referencePrice?: number }
): string {
  const pipInfo = getSymbolPipInfo(decimals, symbolCodeOrId, category, options?.referencePrice);
  const pips = priceDifference * pipInfo.pipMultiplier;
  const roundedPips = Math.round(pips * 10) / 10;

  const sign = options?.showSign !== false && roundedPips > 0 ? '+' : '';
  const numStr = formatPrice(roundedPips, pipInfo.pipDecimals);
  const unit = options?.showUnit !== false ? ` ${pipInfo.pipLabel}` : '';

  return `${sign}${numStr}${unit}`;
}

/**
 * Calculate precise numerical pips between two prices
 */
export function calculatePipDistance(
  priceA: number,
  priceB: number,
  decimals: number = 2,
  symbolCodeOrId?: string,
  category?: string,
  referencePrice?: number
): { pips: number; formatted: string; label: string } {
  const refPx =
    typeof referencePrice === 'number' && Number.isFinite(referencePrice) && referencePrice > 0
      ? referencePrice
      : priceA > 0
        ? priceA
        : priceB > 0
          ? priceB
          : undefined;
  const pipInfo = getSymbolPipInfo(decimals, symbolCodeOrId, category, refPx);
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
  if (str === '#faf7ef' || str === '#f6f2e9' || str === '#f4efe4') return true;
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


